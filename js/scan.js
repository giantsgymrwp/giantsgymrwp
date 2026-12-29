// Scanning paper receipts and membership forms.
// The photo is read in the browser (free text recognition, same as the clinic app).
// Handwriting is often only partly readable, so every field is shown next to the photo
// with a flag: ok (green), check (yellow) or missing. Staff correct it, register the member,
// or send it to the administrator to check. The photo is kept and attached to the member.

const SCAN = { ocrUrl: 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js', bucket: 'paper-forms' };
// The gym's own numbers are printed on every form: never mistake them for the member's phone
const GYM_PRINTED_NUMBERS = ['03175653328', '03195039656', '03175770372'];

function loadScriptOnce(src) {
  return new Promise((ok, no) => {
    if ([...document.scripts].some(s => s.src === src)) return ok();
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load the reading tools. Check the internet connection.'));
    document.head.appendChild(s);
  });
}

// ---------- Image: shrink for upload, clean up for reading ----------
async function prepareImage(file) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file isn’t a photo the app can open.')); i.src = url; });
  const fit = (max) => { const s = Math.min(1, max / Math.max(img.width, img.height)); return [Math.round(img.width * s), Math.round(img.height * s)]; };
  // copy to keep (jpeg, max 1600px)
  const [w1, h1] = fit(1600), keep = document.createElement('canvas'); keep.width = w1; keep.height = h1;
  keep.getContext('2d').drawImage(img, 0, 0, w1, h1);
  const blob = await new Promise(r => keep.toBlob(r, 'image/jpeg', 0.82));
  // copy to read (larger, grey, stronger contrast)
  const [w2, h2] = fit(2200), read = document.createElement('canvas'); read.width = w2; read.height = h2;
  const ctx = read.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0, w2, h2);
  const px = ctx.getImageData(0, 0, w2, h2), d = px.data;
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = g; if (g < lo) lo = g; if (g > hi) hi = g; }
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const g = Math.min(255, Math.max(0, ((d[i] - lo) / span) * 255 * 1.1 - 10)); d[i] = d[i + 1] = d[i + 2] = g; }
  ctx.putImageData(px, 0, 0);
  URL.revokeObjectURL(url);
  return { blob, readCanvas: read, previewUrl: URL.createObjectURL(blob) };
}

// ---------- Reading the text and finding the fields ----------
const LABELS = [
  ['form_no', /\b(?:s\s*\.?\s*no|form\s*no)\b\s*[.:;]?/gi],
  ['father_name', /\bfather'?s?\s*name\b\s*[.:;]?/gi],
  ['emergency', /\bemergency\s*contact\b\s*[.:;]?/gi],
  ['membership', /\bmembership\s*type\b\s*[.:;]?/gi],
  ['total', /\btotal\s*amount\b\s*[.:;]?/gi],
  ['name', /\bname\b\s*[.:;]?/gi],
  ['phone', /\b(?:contact|phone|cell|mobile)\b\s*[.:;]?/gi],
  ['dob', /\bd\s*\.?\s*o\s*\.?\s*b\b\s*\.?\s*[:;]?|\b[dp]\s*\.?\s*[o0]\s*\.?\s*[bs8]\s*\.?\s*[:;]/gi],   // "DOB" is often misread as "pos:" or "D0B"
  ['cnic', /\bc\s*n+\s*i\s*c\b\s*[.:;]?/gi],
  ['address', /\baddress\b\s*[.:;]?/gi],
  ['duration', /\bduration\b\s*[.:;]?/gi],
  ['date', /\bdate\b\s*[.:;]?/gi],
  ['_stop', /\b(?:gender|mode\s*of\s*payment|admission\s*fee|fitness\s*class(?:\s*fee)?|locker\s*fee|diet\s*plan|cardio|suppl[ie]ments|personal\s*training|fine|monthly|quarterly|biannually|yearly|cash|bank|easypaisa|jazzcash|signature|receipt|membership\s*form|contact\s*details|owner|disclaimer|for\s*online\s*payments.*)\b/gi],
];

function findLabels(text) {
  const hits = [];
  for (const [key, re] of LABELS) { re.lastIndex = 0; let m; while ((m = re.exec(text))) hits.push({ key, start: m.index, end: m.index + m[0].length }); }
  hits.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const out = [];
  for (const h of hits) if (!out.some(o => h.start < o.end && h.end > o.start)) out.push(h);   // drop overlaps ("name" inside "father's name")
  return out.sort((a, b) => a.start - b.start);
}
const cleanVal = s => String(s || '').replace(/[_|~—–]{2,}|\.{3,}/g, ' ').replace(/^[\s:;.,_\-|]+|[\s:;,_\-|]+$/g, '').replace(/\s+/g, ' ').trim();

function wordsConf(line, value) {
  const toks = value.toLowerCase().split(/\s+/).filter(Boolean);
  const ws = (line.words || []).filter(w => toks.includes(String(w.text).toLowerCase().replace(/^[:;.,]+|[:;.,]+$/g, '')));
  if (!ws.length) return Math.round(line.confidence || 0);
  return Math.round(ws.reduce((t, w) => t + w.confidence, 0) / ws.length);
}

function parseForm(data) {
  const lines = (data.lines || []).map(l => ({ text: String(l.text || '').replace(/\n/g, ' '), confidence: l.confidence, words: l.words || [] }));
  const raw = lines.map(l => l.text).join('\n');
  const found = {};
  lines.forEach((line, i) => {
    const labels = findLabels(line.text);
    labels.forEach((lab, j) => {
      if (lab.key === '_stop') return;
      let value = cleanVal(line.text.slice(lab.end, labels[j + 1] ? labels[j + 1].start : undefined));
      let conf = value ? wordsConf(line, value) : 0;
      // handwriting sometimes lands on its own line just below the label: take what comes before that line's first label
      if (!value && lines[i + 1] && j === labels.length - 1) {
        const nx = lines[i + 1], first = findLabels(nx.text)[0];
        const cand = cleanVal(first ? nx.text.slice(0, first.start) : nx.text);
        if (cand) { value = cand; conf = wordsConf(nx, cand); }
      }
      if (value && !found[lab.key]) found[lab.key] = { value, conf };
    });
  });
  const kind = /membership\s*form/i.test(raw) ? 'membership_form' : /receipt/i.test(raw) ? 'receipt' : 'other';
  return { fields: tidyFields(found, raw), kind, raw };
}

function parseDate(s) {
  const m = String(s || '').match(/(\d{1,2})\s*[\/\-.\s]\s*(\d{1,2})\s*[\/\-.\s]\s*(\d{2,4})/);
  if (!m) return null;
  let [, d, mo, y] = m.map(Number); if (y < 100) y += y > 40 ? 1900 : 2000;
  if (mo > 12 && d <= 12) [d, mo] = [mo, d];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || y < 1930 || y > 2100) return null;
  return dt.toISOString().slice(0, 10);
}
const fmtPhone = d => d.length === 11 ? `${d.slice(0, 4)} ${d.slice(4)}` : d;

function tidyFields(f, raw) {
  const F = {}, set = (k, value, ok) => { F[k] = { value: value ?? '', flag: value ? (ok ? 'ok' : 'check') : 'missing' }; };
  const text = (k, min = 3) => {
    const v = f[k] ? titleCase(f[k].value.replace(/[^A-Za-z .'-]/g, ' ').replace(/\s+/g, ' ').trim()) : '';
    set(k, v, v.length >= min && f[k].conf >= 75);
  };
  text('name'); text('father_name');
  // phone: the labelled value, otherwise any mobile number on the page that isn't the gym's own
  const digits = s => String(s || '').replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/\D/g, '');
  let ph = f.phone ? digits(f.phone.value) : '';
  if (ph.length === 10 && ph.startsWith('3')) ph = '0' + ph;
  if (!/^03\d{9}$/.test(ph)) {
    const any = (raw.match(/0?3\d{2}[\s\-]?\d{3}[\s\-]?\d{4}/g) || []).map(digits).map(x => x.length === 10 ? '0' + x : x)
      .filter(x => /^03\d{9}$/.test(x) && !GYM_PRINTED_NUMBERS.includes(x));
    if (any.length) { ph = any[0]; set('phone', fmtPhone(ph), false); }
    else set('phone', ph, false);
  } else set('phone', fmtPhone(ph), (f.phone?.conf || 0) >= 60 && !GYM_PRINTED_NUMBERS.includes(ph));
  if (f.emergency) { const e = digits(f.emergency.value); const isNum = e.length >= 10; set('emergency', isNum ? fmtPhone(e.length === 10 ? '0' + e : e) : titleCase(f.emergency.value), f.emergency.conf >= 75); } else set('emergency', '');
  let cn = f.cnic ? digits(f.cnic.value) : '';
  if (cn.length !== 13) { const m = raw.match(/\b\d{5}\s*-?\s*\d{7}\s*-?\s*\d\b/); if (m) { cn = digits(m[0]); f.cnic = { value: m[0], conf: 0 }; } }
  set('cnic', cn.length === 13 ? `${cn.slice(0, 5)}-${cn.slice(5, 12)}-${cn.slice(12)}` : cn, cn.length === 13 && (f.cnic?.conf || 0) >= 60);
  const dob = f.dob ? parseDate(f.dob.value) : null; set('dob', dob || '', !!dob && f.dob.conf >= 60);
  const dt = f.date ? parseDate(f.date.value) : null; set('date', dt || '', !!dt && f.date.conf >= 60);
  set('address', f.address ? f.address.value : '', false);
  const tot = f.total ? digits(f.total.value) : ''; set('total', tot ? String(Number(tot)) : '', !!tot && f.total.conf >= 70);
  set('form_no', f.form_no ? digits(f.form_no.value) || f.form_no.value : '', !!f.form_no && f.form_no.conf >= 70);
  set('duration', f.duration ? f.duration.value : (f.membership ? f.membership.value : ''), false);
  return F;
}

// Guess the plan from what's written under Duration / Membership type
function guessPlan(text, plans) {
  const t = String(text || '').toLowerCase();
  let months = null;
  if (/year|12/.test(t)) months = 12; else if (/bi|half|6/.test(t)) months = 6; else if (/quarter|3/.test(t)) months = 3; else if (/month|1\b/.test(t)) months = 1;
  const pt = /pt|personal|trainer/.test(t);
  const byMonths = plans.filter(p => months && (p.duration_months === months || (!p.duration_months && Math.round(p.duration_days / 30) === months)));
  return (byMonths.find(p => !!p.includes_pt === pt) || byMonths[0] || null)?.id || null;
}

// =====================================================================
// Screens
// =====================================================================
function openScan() {
  const body = openModal({ title: 'Scan paper form', wide: true, onClose: () => route(true), body: `
    <div class="scan-start">
      <p>Take a photo of a filled <b>receipt</b> or <b>membership form</b>. The app reads what it can; you check it against the photo.</p>
      <ul class="tips"><li>Lay the form flat, in good light, with no shadow</li><li>Fit the whole form in the photo, straight on</li><li>Handwriting in capital letters reads best</li></ul>
      <div class="btn-row wrap">
        <label class="btn btn-primary file-btn">Take photo<input type="file" accept="image/*" capture="environment" id="sc-cam" hidden></label>
        <label class="btn btn-ghost file-btn">Choose from gallery<input type="file" accept="image/*" id="sc-file" hidden></label>
      </div>
    </div>` });
  const go = e => { const f = e.target.files?.[0]; if (f) readScan(f); };
  body.querySelector('#sc-cam').addEventListener('change', go);
  body.querySelector('#sc-file').addEventListener('change', go);
}

async function readScan(file) {
  setModal('Reading the form…', `<div class="scan-progress"><div class="charging"><span></span></div><p class="muted" id="sc-step">Preparing the photo…</p></div>`);
  const step = t => { const s = $('sc-step'); if (s) s.textContent = t; };
  let img;
  try { img = await prepareImage(file); } catch (e) { return setModal('Scan paper form', `<p class="error">${esc(e.message)}</p>`); }
  let parsed = { fields: {}, kind: 'other', raw: '' };
  try {
    step('Loading the reading tools (first time takes a moment)…');
    await loadScriptOnce(SCAN.ocrUrl);
    const { data } = await Tesseract.recognize(img.readCanvas, 'eng', {
      logger: m => { if (m.status === 'recognizing text') step(`Reading… ${Math.round(m.progress * 100)}%`); },
    });
    parsed = parseForm(data);
  } catch (e) {
    console.error(e);
    toast('The text couldn’t be read automatically. Fill in the fields from the photo.', 'bad');
  }
  showScanForm({ img, parsed });
}

// The review form: photo on one side, fields with flags on the other
async function showScanForm({ img, parsed, scan = null }) {
  let plans = [];
  try { plans = await loadPlans(true); } catch (_) {}
  const F = parsed.fields || {};
  const v = k => F[k]?.value || '';
  const flag = k => { const fl = F[k]?.flag || 'missing'; return `<span class="flag flag-${fl}">${fl === 'ok' ? 'Read ✓' : fl === 'check' ? 'Check' : 'Not read'}</span>`; };
  const secs = mySections();
  const sec = F.section?.value && secs.includes(F.section.value) ? F.section.value : (secs.includes(MEM.section) ? MEM.section : secs[0]);
  const planId = F.plan?.value || guessPlan(v('duration'), plansFor(sec, plans));
  const boss = isBossRole(ME.role);
  const emIsNum = /\d{7}/.test(v('emergency'));
  const kindLabel = { receipt: 'Receipt', membership_form: 'Membership form', other: 'Paper form' }[parsed.kind] || 'Paper form';

  const body = setModal(`${scan ? 'Check paper form' : 'Scanned ' + kindLabel.toLowerCase()}`, `
    <div class="scan-grid">
      <div class="scan-photo">
        <div class="zoom-frame" id="sc-frame" tabindex="0" aria-label="Photo of the paper form. Pinch, scroll or use the buttons to zoom; drag to move.">
          <img src="${esc(img.previewUrl)}" alt="Photo of the paper form" id="sc-img" draggable="false">
          <div class="zoom-tools">
            <button type="button" data-z="out" aria-label="Zoom out">−</button>
            <span id="sc-zlevel">100%</span>
            <button type="button" data-z="in" aria-label="Zoom in">+</button>
            <button type="button" data-z="fit" aria-label="Fit the whole page">Fit</button>
            <button type="button" data-z="hide" class="z-hide" aria-label="Make the photo smaller">▲</button>
          </div>
        </div>
        <p class="muted small">Zoom with two fingers, the + button or the mouse wheel, and drag to move. The photo stays here while you type. ${parsed.raw ? '' : 'The text couldn’t be read; fill in from the photo.'}</p>
        ${scan?.note ? `<div class="hint small"><b>Note from ${esc(scan.by || 'staff')}:</b> ${esc(scan.note)}</div>` : ''}
      </div>
      <form id="sc-form" class="form scan-form" novalidate autocomplete="off">
        <p class="muted small legend"><span class="flag flag-ok">Read ✓</span> looks right <span class="flag flag-check">Check</span> compare with the photo <span class="flag flag-missing">Not read</span> type it in</p>
        ${secs.length > 1 ? `<div class="seg seg-full" role="radiogroup" aria-label="Section">${secs.map(s => `<label><input type="radio" name="section" value="${s}" ${s === sec ? 'checked' : ''}><span>${SECTION_LABEL[s]}</span></label>`).join('')}</div>`
          : `<input type="hidden" name="section" value="${sec}"><span class="sec-badge sec-${sec}">${SECTION_LABEL[sec]} section</span>`}
        <div class="grid2">
          <label>Full name * ${flag('name')}<input name="full_name" value="${esc(v('name'))}" class="f-${F.name?.flag || 'missing'}"></label>
          <label>Phone * ${flag('phone')}<input name="phone" type="tel" inputmode="tel" value="${esc(v('phone'))}" class="f-${F.phone?.flag || 'missing'}"></label>
          <label>Father's name ${flag('father_name')}<input name="father_name" value="${esc(v('father_name'))}" class="f-${F.father_name?.flag || 'missing'}"></label>
          <label>CNIC ${flag('cnic')}<input name="cnic" inputmode="numeric" placeholder="xxxxx-xxxxxxx-x" value="${esc(v('cnic'))}" class="f-${F.cnic?.flag || 'missing'}"></label>
          <label>Date of birth ${flag('dob')}<input name="dob" type="date" value="${esc(v('dob'))}" max="${todayISO()}" class="f-${F.dob?.flag || 'missing'}"></label>
          <label>Emergency contact ${flag('emergency')}<input name="emergency" value="${esc(v('emergency'))}" placeholder="Name or phone" class="f-${F.emergency?.flag || 'missing'}"></label>
        </div>
        <label>Address ${flag('address')}<input name="address" value="${esc(v('address'))}" class="f-${F.address?.flag || 'missing'}"></label>
        <div id="sc-prev" aria-live="polite"></div>

        <section class="md-card">
          <h3 class="sub-h">Membership details</h3>
          <div class="grid2">
            <label>Gym receipt no. ${flag('form_no')}<input name="form_no" inputmode="numeric" value="${esc(v('form_no'))}" class="f-${F.form_no?.flag || 'missing'}"></label>
            <label>Receipt date ${flag('date')}<input name="receipt_date" type="date" value="${esc(v('date') || todayISO())}" max="${todayISO()}" class="f-${F.date?.flag || 'missing'}"></label>
            <label>Name<input id="md-name" readonly tabindex="-1" placeholder="from the details above"></label>
            <label>Contact<input id="md-phone" readonly tabindex="-1" placeholder="from the details above"></label>
          </div>
          <span class="lbl">Membership plan ${v('duration') ? `<span class="muted small">· written on the form: “${esc(v('duration'))}”</span>` : ''}</span>
          <div class="plan-box">${planPickerHTML(plansFor(sec, plans), planId)}</div>
          ${plans.length ? `${periodHTML(v('date') || todayISO())}
            <span class="lbl">Mode of payment</span>${methodChipsHTML()}` : ''}
        </section>
        ${plans.length ? `<div class="grid2 fee-grid">
          <div>
            ${boss ? `<div class="grid2 tight"><label>Plan fee<input name="price" type="number" min="0" step="1"></label>
              <label>Admission fee<input name="admission" type="number" min="0" step="1" value="${admissionFor(sec)}"></label></div>` : ''}
            <div class="adm-slot">${waiveAdmHTML(admissionFor(sec))}</div>
          </div>
          <div class="fees" id="fees"></div>
        </div>
        <h3 class="sub-h">Payment ${v('total') ? `<span class="muted small">· total on paper: ${money(v('total'))}</span>` : ''}</h3>
        ${paymentHTML({ discount: true, method: false })}` : '<div id="fees"></div><p id="bal-line"></p>'}
        <label>Notes<input name="notes" value="${esc(F.notes?.value || '')}"></label>
        <div class="send-check" id="sc-note-box" hidden>
          <label>What should the administrator check?<textarea name="note" rows="2" placeholder="e.g. can't read the phone number, plan not ticked"></textarea></label>
        </div>
        <p class="error" id="sc-err" role="alert" hidden></p>
        <div class="btn-row end">
          <button type="button" class="btn btn-ghost danger" id="sc-discard" style="margin-right:auto">Discard</button>
          ${boss ? '' : '<button type="button" class="btn btn-ghost" id="sc-send">Send to administrator to check</button>'}
          <button type="submit" class="btn btn-primary" id="sc-save">Register member</button>
        </div>
      </form>
    </div>`);
  $('modal').querySelector('.modal').classList.add('xwide');
  const form = body.querySelector('#sc-form');
  wirePlanSection(form, () => form.querySelector('[name=section]:checked, [name=section][type=hidden]').value);
  wireMdMirror(form);
  const fullNameOk = wireFullName(form, form.full_name);
  makeZoomable(body.querySelector('#sc-frame'));
  if (plans.length) {
    wireAdmission(form, wireFees(form, { admission: () => admissionFor(formSection(form)) }));
    if (v('total') && form.amount) { form.amount.value = Number(v('total')); form.amount.dispatchEvent(new Event('input')); }
  }
  // Edited fields stop being "check"
  form.addEventListener('input', e => { if (e.target.className?.startsWith?.('f-')) { e.target.className = 'f-ok'; e.target.closest('label')?.querySelector('.flag')?.replaceWith(Object.assign(document.createElement('span'), { className: 'flag flag-ok', textContent: 'Edited ✓' })); } });
  form.full_name.addEventListener('blur', () => { form.full_name.value = titleCase(form.full_name.value.trim()); });

  // Already a member? (same check as normal registration)
  const prevBox = body.querySelector('#sc-prev');
  let lookTurn = 0;
  const lookup = debounce(async () => {
    const turn = ++lookTurn;
    const name = form.full_name.value.trim().replace(/[,()%*\\]/g, ' ').trim(), dg = form.phone.value.replace(/\D/g, '');
    const section = form.querySelector('[name=section]:checked, [name=section][type=hidden]').value;
    const ors = []; if (name.length >= 3) ors.push(`full_name.ilike.%${name}%`); if (dg.length >= 7) ors.push(`phone.ilike.%${dg.slice(-7)}%`);
    if (!ors.length) { prevBox.innerHTML = ''; return; }
    const { data } = await sb.from('members').select('id, full_name, member_code, phone').eq('section', section).or(ors.join(',')).limit(4);
    const rcs = data?.length ? await prevReceipts(data.map(d => d.id)).catch(() => ({})) : {};
    if (turn !== lookTurn) return;
    prevBox.innerHTML = data?.length ? `<div class="prev"><strong>Already a member? Found in your records:</strong><ul>${data.map(d => `<li>
      <span><b>${esc(d.full_name)}</b> <span class="muted small">${memCode(d.member_code, d.id)} · ${esc(d.phone || '')}</span>${rcs[d.id] || ''}</span>
      <button type="button" class="btn btn-ghost sm" data-renew="${d.id}">Renew this member</button></li>`).join('')}</ul></div>` : '';
    prevBox.querySelectorAll('[data-renew]').forEach(b => b.addEventListener('click', async () => {
      const [{ data: mem }, { data: s }] = await Promise.all([sb.from('members').select('*').eq('id', b.dataset.renew).single(), sb.from('member_status').select('*').eq('member_id', b.dataset.renew).maybeSingle()]);
      await busy(b, 'Saving photo…', () => keepScan({ img, parsed, scan, form, status: 'done', member_id: mem.id }));
      openRenewal(mem, s || {});
    }));
  }, 300);
  form.full_name.addEventListener('input', lookup); form.phone.addEventListener('input', lookup); lookup();

  const err = body.querySelector('#sc-err');
  const fail = m => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); };

  body.querySelector('#sc-discard').addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Tap again to discard')) return;
    if (scan?.id) await sb.from('paper_scans').update({ status: 'discarded' }).eq('id', scan.id);
    toast('Scan discarded'); closeModal();
  });
  body.querySelector('#sc-send')?.addEventListener('click', async e => {
    const box = body.querySelector('#sc-note-box');
    if (box.hidden) { box.hidden = false; form.note.focus(); e.currentTarget.textContent = 'Send now'; return; }
    await busy(e.currentTarget, 'Sending…', async () => {
      try { await keepScan({ img, parsed, scan, form, status: 'to_check' }); }
      catch (x) { return fail(errText(x)); }
      toast('Sent to the administrator to check', 'good'); closeModal();
    });
  });

  form.addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    const f = form.elements;
    if (!f.full_name.value.trim()) return fail('Enter the member’s name (read it from the photo).');
    if (!fullNameOk()) { f.full_name.focus(); return fail('Write the member’s full name (first and last name), or tick “only one name”.'); }
    if (f.phone.value.replace(/\D/g, '').length < 10) return fail('Enter a full phone number (e.g. 0300 1234567). If you can’t read it, send it to the administrator to check.');
    const plan = form.querySelector('[name=plan]:checked')?.value || null;
    if (plans.length && !plan) return fail('Choose the membership plan that’s ticked on the form.');
    const em = f.emergency.value.trim(), emNum = /\d{7}/.test(em);
    await busy(body.querySelector('#sc-save'), 'Saving…', async () => {
      const pl = (MEM.plans || []).find(p => p.id === plan), price = Number(f.price?.value || pl?.price || 0);
      const total = price - Math.min(formDiscount(form), price) + (waiveOn(form) && ME.role === 'owner' ? 0 : (Number(f.admission?.value ?? admissionFor(formSection(form))) || 0));
      const { data, error } = await rpcFees('register_member', {
        ...(plan ? feeArgs(form, total) : {}),
        p_full_name: titleCase(f.full_name.value.trim()), p_phone: f.phone.value.trim(),
        p_section: form.querySelector('[name=section]:checked, [name=section][type=hidden]').value,
        p_date_of_birth: f.dob.value || null,
        p_emergency_name: emNum ? null : (em || null), p_emergency_phone: emNum ? em : null,
        p_notes: [f.notes.value.trim(), f.form_no.value.trim() ? `Paper ${parsed.kind === 'membership_form' ? 'form' : 'receipt'} no. ${f.form_no.value.trim()}` : ''].filter(Boolean).join(' · ') || null,
        p_plan: plan, p_start: f.start?.value || null,
        p_price: boss && f.price ? Number(f.price.value) : null, p_admission: boss && f.admission && !f.admission.disabled ? Number(f.admission.value) : null,
        ...(waiveOn(form) ? { p_waive_admission: true } : {}),
        p_amount: f.amount ? Number(f.amount.value || 0) : 0, p_method: form.querySelector('[name=method]:checked')?.value || 'cash',
      });
      if (error) return fail(errText(error));
      if (data.waiver === 'requested') await sendWaiverReason(data.member_id, f.waive_reason?.value.trim());
      await saveCustomEnd(data.member_id, form, data);
      await applyRecv(form, data.receipt_no);
      if (f.form_no.value.trim() || f.receipt_date?.value) await savePaperNo(data.member_id, f.form_no.value.trim(), null, f.receipt_date?.value);
      const extra = { father_name: titleCase(f.father_name.value.trim()) || null, cnic: f.cnic.value.trim() || null, address: f.address.value.trim() || null };
      if (extra.father_name || extra.cnic || extra.address) {
        const { error: e2 } = await sb.from('members').update(extra).eq('id', data.member_id);
        if (e2 && !/column/i.test(e2.message)) toast('Saved, but father’s name / CNIC / address didn’t save: ' + errText(e2), 'bad');
      }
      try { await keepScan({ img, parsed, scan, form, status: 'done', member_id: data.member_id }); }
      catch (x) { toast('Member saved, but the photo couldn’t be kept: ' + errText(x), 'bad'); }
      showReceipt({ ...data, kind: 'register', received_by_name: recvName(form) }, 'Member registered', f.phone.value.trim());
    });
  });
}

// What's on the form now, so the administrator sees the same thing
function formFields(form, parsed) {
  const f = form.elements, out = {};
  const keep = (k, val) => { const was = parsed.fields?.[k]?.flag; out[k] = { value: val || '', flag: val ? (was === 'ok' ? 'ok' : 'check') : 'missing' }; };
  keep('name', f.full_name.value.trim()); keep('phone', f.phone.value.trim()); keep('father_name', f.father_name.value.trim());
  keep('cnic', f.cnic.value.trim()); keep('dob', f.dob.value); keep('emergency', f.emergency.value.trim()); keep('address', f.address.value.trim());
  keep('date', f.receipt_date?.value || f.start?.value || ''); keep('form_no', f.form_no.value.trim()); keep('duration', parsed.fields?.duration?.value || '');
  keep('total', f.amount?.value || parsed.fields?.total?.value || '');
  out.section = { value: form.querySelector('[name=section]:checked, [name=section][type=hidden]').value };
  out.plan = { value: form.querySelector('[name=plan]:checked')?.value || '' };
  out.notes = { value: f.notes.value.trim() };
  return out;
}

// Upload the photo (once) and save or update the scan record
async function keepScan({ img, parsed, scan, form, status, member_id = null }) {
  let path = scan?.image_path;
  if (!path) {
    path = `${ME.gym.id}/${(crypto.randomUUID ? crypto.randomUUID() : Date.now())}.jpg`;
    const { error } = await sb.storage.from(SCAN.bucket).upload(path, img.blob, { contentType: 'image/jpeg' });
    if (error) throw new Error(/bucket|not found/i.test(error.message) ? 'Photo storage isn’t set up yet (run 009_paper_forms.sql).' : error.message);
  }
  const fields = formFields(form, parsed);
  const row = { kind: parsed.kind, image_path: path, fields, raw_text: parsed.raw || null, status, section: fields.section.value,
    member_id, note: form.note?.value.trim() || scan?.note || null };
  const { error } = scan?.id ? await sb.from('paper_scans').update(row).eq('id', scan.id)
    : await sb.from('paper_scans').insert({ ...row, created_by: ME.user.id });
  if (error) throw error;
}

// =====================================================================
// Administrator: paper forms waiting to be checked
// =====================================================================
async function openScanQueue() {
  openModal({ title: 'Paper forms to check', wide: true, body: '<div class="charging"><span></span></div>', onClose: () => route(true) });
  const { data, error } = await sb.from('paper_scans').select('*').eq('status', 'to_check').order('created_at');
  if (error) return setModal(null, `<p class="error">${esc(errText(error))}</p>`);
  if (!data.length) return setModal('Paper forms to check', '<p class="empty">Nothing waiting. All checked.</p>');
  const staffNames = Object.fromEntries(((await sb.from('staff').select('id, full_name')).data || []).map(s => [s.id, s.full_name]));
  const urls = await Promise.all(data.map(s => sb.storage.from(SCAN.bucket).createSignedUrl(s.image_path, 3600).then(r => r.data?.signedUrl || '')));
  const body = setModal(`Paper forms to check (${data.length})`, `<ul class="hist scan-queue">${data.map((s, i) => `<li>
    <span class="who">${urls[i] ? `<img src="${esc(urls[i])}" alt="" class="scan-thumb">` : ''}
      <span><strong>${esc(s.fields?.name?.value || 'Name not read')}</strong> <span class="muted small">${esc(s.fields?.phone?.value || '')}</span><br>
      <span class="small">${SECTION_LABEL[s.section] || ''} · sent by ${esc(staffNames[s.created_by] || 'staff')} · ${new Date(s.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
      ${s.note ? `<br><span class="muted small">“${esc(s.note)}”</span>` : ''}</span></span>
    <button class="btn btn-primary sm" data-open="${i}">Check</button></li>`).join('')}</ul>`);
  body.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
    const s = data[+b.dataset.open];
    showScanForm({ img: { previewUrl: urls[+b.dataset.open], blob: null }, parsed: { fields: s.fields || {}, kind: s.kind, raw: s.raw_text || '' },
      scan: { ...s, by: staffNames[s.created_by] } });
  }));
}

// Paper forms attached to a member (shown on the member page)
async function memberScansHTML(memberId) {
  const { data } = await sb.from('paper_scans').select('id, image_path, kind, created_at, fields, note').eq('member_id', memberId).order('created_at', { ascending: false });
  if (!data?.length) return '';
  const urls = await Promise.all(data.map(s => sb.storage.from(SCAN.bucket).createSignedUrl(s.image_path, 3600).then(r => r.data?.signedUrl || '')));
  const label = s => s.kind === 'membership_form' ? 'Membership form'
    : `${s.note === 'Renewal' ? 'Renewal receipt' : 'Receipt'}${s.fields?.receipt_no?.value ? ' no. ' + esc(s.fields.receipt_no.value) : ''}`;
  return `<h3 class="sub-h">Paper forms &amp; receipts</h3><div class="scan-strip">${data.map((s, i) => urls[i] ? `<a href="${esc(urls[i])}" target="_blank" rel="noopener" class="scan-card">
    <img src="${esc(urls[i])}" alt="Paper ${s.kind === 'membership_form' ? 'membership form' : 'receipt'}"><span class="small">${label(s)} · ${fmtDay(String(s.created_at).slice(0, 10))}</span></a>` : '').join('')}</div>`;
}


// Zoom and pan a photo inside its frame (pinch, wheel, drag, buttons) without covering the form
function makeZoomable(frame) {
  if (!frame) return;
  const img = frame.querySelector('img'), lvl = frame.querySelector('#sc-zlevel');
  let z = 1, x = 0, y = 0;                 // zoom and offset in pixels
  const pts = new Map(); let pinch = null, drag = null;
  const clamp = () => {
    const fw = frame.clientWidth, fh = frame.clientHeight, iw = img.offsetWidth * z, ih = img.offsetHeight * z;
    x = iw <= fw ? (fw - iw) / 2 : Math.min(0, Math.max(fw - iw, x));
    y = ih <= fh ? (fh - ih) / 2 : Math.min(0, Math.max(fh - ih, y));
  };
  // size the picture to fit the frame (no empty bands), so zooming and dragging stay on the page itself
  const base = () => { const nw = img.naturalWidth || 1, nh = img.naturalHeight || 1, k = Math.min(frame.clientWidth / nw, frame.clientHeight / nh);
    img.style.width = Math.round(nw * k) + 'px'; img.style.height = Math.round(nh * k) + 'px'; };
  const apply = (anim) => { base(); clamp(); img.style.transition = anim ? 'transform .2s ease' : 'none'; img.style.transform = `translate(${x}px, ${y}px) scale(${z})`; if (lvl) lvl.textContent = Math.round(z * 100) + '%'; frame.classList.toggle('is-zoomed', z > 1.01); };
  // zoom keeping the point (cx, cy) in the frame still
  const zoomAt = (nz, cx, cy, anim) => { nz = Math.min(6, Math.max(1, nz)); x = cx - (cx - x) * nz / z; y = cy - (cy - y) * nz / z; z = nz; apply(anim); };
  const centre = () => [frame.clientWidth / 2, frame.clientHeight / 2];
  const rel = e => { const r = frame.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const fit = () => { z = 1; x = 0; y = 0; apply(true); };
  if (img.complete) apply(); else img.addEventListener('load', () => apply());
  addEventListener('resize', () => apply());

  frame.querySelectorAll('[data-z]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const k = b.dataset.z;
    if (k === 'in') zoomAt(z * 1.5, ...centre(), true);
    else if (k === 'out') zoomAt(z / 1.5, ...centre(), true);
    else if (k === 'fit') fit();
    else if (k === 'hide') { frame.classList.toggle('small'); b.textContent = frame.classList.contains('small') ? '▼' : '▲'; b.setAttribute('aria-label', frame.classList.contains('small') ? 'Make the photo bigger' : 'Make the photo smaller'); setTimeout(() => apply(), 260); }
  }));
  frame.addEventListener('wheel', e => { e.preventDefault(); zoomAt(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), ...rel(e)); }, { passive: false });
  frame.addEventListener('dblclick', e => { if (e.target.closest('.zoom-tools')) return; z > 1.01 ? fit() : zoomAt(2.5, ...rel(e), true); });
  frame.addEventListener('pointerdown', e => {
    if (e.target.closest('.zoom-tools')) return;
    frame.setPointerCapture(e.pointerId); pts.set(e.pointerId, rel(e));
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; drag = null; }
    else if (pts.size === 1) drag = { p: rel(e), x, y, t: Date.now(), moved: false };
  });
  frame.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, rel(e));
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomAt(pinch.z * d / pinch.d, pinch.mid[0], pinch.mid[1]);
    } else if (drag) {
      const p = rel(e), dx = p[0] - drag.p[0], dy = p[1] - drag.p[1];
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      x = drag.x + dx; y = drag.y + dy; apply();
    }
  });
  const up = e => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (drag && !drag.moved && pts.size === 0 && Date.now() - drag.t < 250 && z <= 1.01) zoomAt(2.5, ...drag.p, true);   // a tap zooms in
    if (pts.size === 1) { const p = [...pts.values()][0]; drag = { p, x, y, t: Date.now(), moved: true }; } else if (!pts.size) drag = null;
  };
  frame.addEventListener('pointerup', up); frame.addEventListener('pointercancel', up);
  frame.addEventListener('keydown', e => {
    const step = 40;
    if (e.key === '+' || e.key === '=') zoomAt(z * 1.5, ...centre(), true);
    else if (e.key === '-') zoomAt(z / 1.5, ...centre(), true);
    else if (e.key === '0') fit();
    else if (e.key.startsWith('Arrow')) { x += e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0; y += e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0; apply(true); }
    else return;
    e.preventDefault();
  });
}
