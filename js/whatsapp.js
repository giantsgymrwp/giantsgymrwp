// WhatsApp: message a group of members or chosen members, one by one through WhatsApp
const W = { mode: 'group', f: { section: '', status: 'expiring', plan: '', days: '' }, picked: new Map(), all: [], body: '', sent: new Set(), campaign: null, tpl: 'renew' };

// Pakistani mobile numbers -> 923xxxxxxxxx
function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0092')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('03')) d = '92' + d.slice(1);
  else if (d.length === 10 && d.startsWith('3')) d = '92' + d;
  return /^923\d{9}$/.test(d) ? d : (d.length >= 11 && d.length <= 15 && !d.startsWith('0') ? d : null);
}
const waHref = (num, text) => `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
// A phone number as typed → WhatsApp chat link with the message (null if the number isn't usable)
const waTo = (phone, text) => { const n = waNumber(phone); return n ? waHref(n, text) : null; };

const WA_TEMPLATES = [
  ['fee', 'Fee reminder', `Assalam-o-Alaikum {name},

A reminder from {gym}: your {plan} fee of {fee} is due on {end_date}. Please pay at the front desk so your training carries on without a break.

Thank you! 💪
{gym}`],
  ['renew', 'Renewal reminder', `Assalam-o-Alaikum {name},

Your {plan} membership at {gym} ends on {end_date}. Renew at the front desk to keep training without a break.

See you at the gym! 💪
{gym}`],
  ['expired', 'Come back', `Assalam-o-Alaikum {name},

We've missed you at {gym}! Your membership ended on {end_date}. Come back and renew at the front desk, and pick up where you left off.

{gym}`],
  ['due', 'Fee due', `Assalam-o-Alaikum {name},

A friendly reminder that {due} is still due on your {gym} membership. Please clear it at the front desk on your next visit.

Thank you!
{gym}`],
  ['welcome', 'Welcome', `Assalam-o-Alaikum {name},

Welcome to {gym}! Your member number is {code} and your {plan} membership runs until {end_date}.

Our trainers are here to help you get started. See you on the floor! 💪
{gym}`],
  ['timing', 'Timing change', `Assalam-o-Alaikum {name},

Please note: {gym} timings are changing from [date]. New timings: [timings].

{gym}`],
  ['closed', 'Gym closed', `Assalam-o-Alaikum {name},

{gym} will be closed on [date] for [reason]. We reopen on [date].

{gym}`],
  ['community', 'Community invite', `Assalam-o-Alaikum {name},

Welcome to {gym}! 💪 Join our official WhatsApp community for gym timings, offers and announcements:
{community}

{gym}`],
  ['eid', 'Eid greetings', `Eid Mubarak {name}! 🌙

Wishing you and your family a blessed Eid from all of us at {gym}.`],
  ['offer', 'Offer', `Assalam-o-Alaikum {name},

Special offer at {gym}: [offer details]. Valid until [date].

Visit the front desk to join. {gym}`],
];

const WA_URDU = {
  fee: ['فیس یاد دہانی', `السلام علیکم {name}،

{gym} کی طرف سے یاد دہانی: آپ کی {plan} کی فیس {fee} مورخہ {end_date} کو واجب الادا ہے۔ ٹریننگ بغیر وقفے کے جاری رکھنے کے لیے براہِ کرم فرنٹ ڈیسک پر فیس جمع کروا دیں۔

شکریہ! 💪
{gym}`],
  renew: ['رینیو یاد دہانی', `السلام علیکم {name}،

{gym} میں آپ کی {plan} ممبرشپ {end_date} کو ختم ہو رہی ہے۔ بغیر وقفے کے ٹریننگ جاری رکھنے کے لیے فرنٹ ڈیسک پر رینیو کروا لیں۔

جم میں ملتے ہیں! 💪
{gym}`],
  expired: ['واپس آئیں', `السلام علیکم {name}،

ہمیں {gym} میں آپ کی کمی محسوس ہو رہی ہے! آپ کی ممبرشپ {end_date} کو ختم ہو گئی تھی۔ واپس آئیں، فرنٹ ڈیسک پر رینیو کروائیں اور وہیں سے شروع کریں جہاں چھوڑا تھا۔

{gym}`],
  due: ['فیس باقی', `السلام علیکم {name}،

یاد دہانی: آپ کی {gym} ممبرشپ کے {due} ابھی باقی ہیں۔ براہِ کرم اپنی اگلی آمد پر فرنٹ ڈیسک پر ادا کر دیں۔

شکریہ!
{gym}`],
  welcome: ['خوش آمدید', `السلام علیکم {name}،

{gym} میں خوش آمدید! آپ کا ممبر نمبر {code} ہے اور آپ کی {plan} ممبرشپ {end_date} تک ہے۔

ہمارے ٹرینرز شروعات میں آپ کی مدد کے لیے موجود ہیں۔ جم میں ملتے ہیں! 💪
{gym}`],
  timing: ['اوقات میں تبدیلی', `السلام علیکم {name}،

براہِ کرم نوٹ فرمائیں: [تاریخ] سے {gym} کے اوقات تبدیل ہو رہے ہیں۔ نئے اوقات: [اوقات]۔

{gym}`],
  closed: ['جم بند', `السلام علیکم {name}،

{gym} [تاریخ] کو [وجہ] کی وجہ سے بند رہے گا۔ ہم [تاریخ] کو دوبارہ کھلیں گے۔

{gym}`],
  community: ['کمیونٹی دعوت', `السلام علیکم {name}،

{gym} میں خوش آمدید! 💪 جم کے اوقات، آفرز اور اعلانات کے لیے ہماری آفیشل واٹس ایپ کمیونٹی میں شامل ہوں:
{community}

{gym}`],
  eid: ['عید مبارک', `عید مبارک {name}! 🌙

{gym} کی پوری ٹیم کی طرف سے آپ اور آپ کے اہلِ خانہ کو عید کی دلی مبارکباد۔`],
  offer: ['آفر', `السلام علیکم {name}،

{gym} میں خصوصی آفر: [آفر کی تفصیل]۔ یہ آفر [تاریخ] تک ہے۔

شامل ہونے کے لیے فرنٹ ڈیسک پر تشریف لائیں۔ {gym}`],
};

// Template text in the chosen language
const tplText = k => W.lang === 'ur' ? WA_URDU[k][1] : WA_TEMPLATES.find(t => t[0] === k)[2];
const tplLabel = (k, en) => W.lang === 'ur' ? WA_URDU[k][0] : en;
const isTemplate = body => WA_TEMPLATES.some(t => t[2] === body) || Object.values(WA_URDU).some(u => u[1] === body);
try { W.lang = localStorage.getItem('gg-wa-lang') === 'ur' ? 'ur' : 'en'; } catch (_) { W.lang = 'en'; }

function waFill(body, m) {
  return String(body)
    .replace(/\{name\}/g, (m.full_name || '').split(' ')[0] || (W.lang === 'ur' ? 'صاحب' : 'there'))
    .replace(/\{code\}/g, m.member_code || '')
    .replace(/\{plan\}/g, m.plan_name || (W.lang === 'ur' ? 'جم' : 'gym'))
    .replace(/\{end_date\}/g, m.end_date ? fmtDay(m.end_date) : (W.lang === 'ur' ? '[تاریخ]' : '[date]'))
    .replace(/\{due\}/g, money(m.balance || 0))
    .replace(/\{fee\}/g, (m.fee || (typeof planPrice === 'function' && FEES.plans.length && m.plan_name ? planPrice(m) + Math.max(0, Number(m.balance) || 0) : 0)) ? money(m.fee || planPrice(m) + Math.max(0, Number(m.balance) || 0)) : (W.lang === 'ur' ? '[رقم]' : '[amount]'))
    .replace(/\{community\}/g, communityUrl())
    .replace(/\{gym\}/g, ME.gym?.name || 'Giants Gym');
}

const WA_GROUPS = [
  ['expiring', 'Ending in the next 7 days', m => m.status === 'expiring_soon'],
  ['expired', 'Expired (last 60 days)', m => m.status === 'expired' && m.days_left >= -60],
  ['expired_all', 'Expired (any time)', m => m.status === 'expired' || m.status === 'no_plan'],
  ['due', 'Fee due', m => Number(m.balance) > 0 && m.status !== 'rejected'],
  ['active', 'All active members', m => m.status === 'active' || m.status === 'expiring_soon'],
  ['new', 'Joined in the last 30 days', m => m.status !== 'rejected' && m.join_date && m.join_date >= addDaysISO(todayISO(), -30)],
  ['everyone', 'Everyone', m => m.status !== 'rejected'],
];
const TPL_FOR_GROUP = { expiring: 'renew', expired: 'expired', expired_all: 'expired', due: 'due', new: 'community' };

function waRecipients() {
  const g = WA_GROUPS.find(x => x[0] === W.f.status) || WA_GROUPS[0];
  const list = W.mode === 'pick' ? [...W.picked.values()]
    : W.all.filter(m => g[2](m) && (!W.f.section || m.section === W.f.section) && (!W.f.plan || m.plan_name === W.f.plan));
  const byNum = new Map(), noNumber = [];
  for (const m of list) {
    const n = waNumber(m.phone);
    if (!n) { noNumber.push(m); continue; }
    if (byNum.has(n)) byNum.get(n).also.push(m); else byNum.set(n, { num: n, m, also: [] });
  }
  return { list, rows: [...byNum.values()], noNumber };
}

VIEWS.whatsapp = {
  title: 'WhatsApp',
  async render(el) {
    const { data, error } = await sb.from('member_status').select('*').order('full_name').limit(5000);
    if (error) { el.innerHTML = `<p class="error">${esc(errText(error))}</p>`; return; }
    W.all = (data || []).filter(m => !isSelfId(m.member_id));
    if (!FEES.plans.length) { const { data: pl } = await sb.from('plans').select('id, name, price, section, active'); FEES.plans = pl || []; }
    for (const [id] of W.picked) { const fresh = W.all.find(x => x.member_id === id); fresh ? W.picked.set(id, fresh) : W.picked.delete(id); }
    if (!W.body) W.body = tplText(W.tpl);
    const plans = [...new Set(W.all.map(m => m.plan_name).filter(Boolean))].sort();
    const secs = mySections();
    el.innerHTML = `
      <div class="wa-grid">
        <div class="wa-left">
          <div class="seg" role="tablist" aria-label="Who gets it">
            <button role="tab" data-mode="group" aria-selected="${W.mode === 'group'}">A group</button>
            <button role="tab" data-mode="pick" aria-selected="${W.mode === 'pick'}">Choose members</button>
          </div>
          <div class="panel" id="wa-who">
            ${W.mode === 'group' ? `
              <label>Who<select id="wf-status">${WA_GROUPS.map(([k, l]) => `<option value="${k}" ${W.f.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
              ${secs.length > 1 ? `<label>Section<select id="wf-sec"><option value="">Gents and Ladies</option>${secs.map(s => `<option value="${s}" ${W.f.section === s ? 'selected' : ''}>${SECTION_LABEL[s]} only</option>`).join('')}</select></label>` : `<p class="muted small">${SECTION_LABEL[secs[0]]} section members</p>`}
              ${plans.length ? `<label>Plan<select id="wf-plan"><option value="">Any plan</option>${plans.map(p => `<option ${W.f.plan === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>` : ''}`
            : `<input type="search" id="wp-search" placeholder="Search name, phone or member no." aria-label="Search members">
               <ul class="hist wp-results" id="wp-results"></ul><div class="chips" id="wp-chips"></div>`}
          </div>
          <div class="panel wa-count" id="wa-count"></div>
          <div id="wa-history"></div>
        </div>
        <div class="wa-right">
          <div class="panel">
            <div class="panel-head"><h2>Message</h2>
              <div class="seg seg-sm" role="radiogroup" aria-label="Language">
                <button data-lang="en" aria-selected="${W.lang === 'en'}">English</button>
                <button data-lang="ur" aria-selected="${W.lang === 'ur'}" class="urdu-btn">اردو</button></div></div>
            <div class="chips tpl-chips ${W.lang === 'ur' ? 'urdu' : ''}" id="wa-tpl">${WA_TEMPLATES.map(([k, l]) => `<button class="chip ${W.tpl === k ? 'on' : ''}" data-tpl="${k}">${tplLabel(k, l)}</button>`).join('')}</div>
            <label>Write or edit the message. <span class="muted small"><b>{name}</b> = first name, <b>{plan}</b>, <b>{end_date}</b>, <b>{due}</b>, <b>{code}</b> = member no., <b>{community}</b> = community link, <b>{gym}</b></span>
              <textarea id="wa-body" rows="9" ${W.lang === 'ur' ? 'dir="rtl" class="urdu"' : ''}>${esc(W.body)}</textarea></label>
            <h3 class="sub-h">Preview</h3>
            <div class="wa-bubble ${W.lang === 'ur' ? 'urdu' : ''}" id="wa-preview" ${W.lang === 'ur' ? 'dir="rtl"' : ''}></div>
          </div>
          <div class="panel" id="wa-send"></div>
        </div>
      </div>`;
    el.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { W.mode = b.dataset.mode; resetSending(); route(true); }));
    el.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => {
      if (W.sent.size && !confirmInline(b, 'Tap again: new message')) return;
      W.tpl = b.dataset.tpl; W.body = tplText(W.tpl);
      $('wa-body').value = W.body; resetSending();
      el.querySelectorAll('[data-tpl]').forEach(x => x.classList.toggle('on', x === b));
      drawWaAll();
    }));
    $('wa-body').addEventListener('input', e => { W.body = e.target.value; drawWaPreview(); drawWaSend(); });
    el.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => {
      if (W.lang === b.dataset.lang) return;
      const edited = !isTemplate(W.body);
      if (edited && !confirmInline(b, b.dataset.lang === 'ur' ? 'دوبارہ دبائیں' : 'Tap again')) return;
      W.lang = b.dataset.lang; try { localStorage.setItem('gg-wa-lang', W.lang); } catch (_) {}
      W.body = tplText(W.tpl); resetSending(); route(true);
    }));
    if (W.mode === 'group') {
      const upd = () => {
        const prev = W.f.status;
        W.f = { status: $('wf-status').value, section: $('wf-sec')?.value || '', plan: $('wf-plan')?.value || '' };
        // Switching group picks the matching template, unless the message was edited
        if (W.f.status !== prev && TPL_FOR_GROUP[W.f.status] && isTemplate(W.body)) {
          W.tpl = TPL_FOR_GROUP[W.f.status]; W.body = tplText(W.tpl); $('wa-body').value = W.body;
          el.querySelectorAll('[data-tpl]').forEach(x => x.classList.toggle('on', x.dataset.tpl === W.tpl));
        }
        resetSending(); drawWaAll();
      };
      el.querySelectorAll('#wa-who select').forEach(s => s.addEventListener('change', upd));
    } else wirePicker();
    drawWaAll(); drawWaHistory();
  },
};

function resetSending() { W.sent = new Set(); W.campaign = null; }
function drawWaAll() { drawWaCount(); drawWaPreview(); drawWaSend(); }

function wirePicker() {
  const drawChips = () => {
    $('wp-chips').innerHTML = W.picked.size ? [...W.picked.values()].map(m => `<span class="pick-chip">${esc(m.full_name)} <button data-unpick="${m.member_id}" aria-label="Remove ${esc(m.full_name)}">×</button></span>`).join('')
      : '<p class="muted small">No one chosen yet. Search above and tap Add.</p>';
    $('wp-chips').querySelectorAll('[data-unpick]').forEach(b => b.addEventListener('click', () => { W.picked.delete(b.dataset.unpick); drawChips(); search(); drawWaAll(); }));
  };
  const search = () => {
    const q = $('wp-search').value.trim().toLowerCase(), digits = q.replace(/\D/g, '');
    if (!q) { $('wp-results').innerHTML = ''; return; }
    const hits = W.all.filter(m => m.full_name.toLowerCase().includes(q) || (m.member_code || '').toLowerCase().includes(q)
      || (digits.length >= 3 && (m.phone || '').includes(digits))).slice(0, 12);
    $('wp-results').innerHTML = hits.length ? hits.map(m => `<li><span><strong>${esc(m.full_name)}</strong><br><span class="muted small">${memCode(m.member_code, m.id)}${m.phone ? ' · ' + esc(m.phone) : ' · no phone'}</span></span>
      ${W.picked.has(m.member_id) ? '<span class="pill pill-green">Added</span>' : `<button class="btn btn-ghost sm" data-pick="${m.member_id}">Add</button>`}</li>`).join('') : '<li class="muted">No match.</li>';
    $('wp-results').querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => {
      const m = W.all.find(x => x.member_id === b.dataset.pick); W.picked.set(m.member_id, m); resetSending(); search(); drawChips(); drawWaAll();
    }));
  };
  $('wp-search').addEventListener('input', debounce(search, 150));
  drawChips();
}

function drawWaCount() {
  const { list, rows, noNumber } = waRecipients();
  $('wa-count').innerHTML = list.length
    ? `<span class="wa-n">${rows.length}</span> WhatsApp number${rows.length === 1 ? '' : 's'}<br><span class="muted small">${list.length} member${list.length === 1 ? '' : 's'} selected${noNumber.length ? `, ${noNumber.length} without a valid mobile number` : ''}${list.length - noNumber.length > rows.length ? '; some share a number, so they get one message' : ''}.</span>`
    : `<span class="muted">${W.mode === 'group' ? 'No members in this group.' : 'Choose at least one member.'}</span>`;
}
function drawWaPreview() {
  const { rows } = waRecipients();
  const sample = rows[0]?.m || { full_name: 'Ali Raza', member_code: 'GG-0001', plan_name: 'Monthly', end_date: addDaysISO(todayISO(), 5), balance: 1000 };
  $('wa-preview').textContent = waFill(W.body, sample);
}
function drawWaSend() {
  const box = $('wa-send'); if (!box) return;
  const { rows } = waRecipients(), body = W.body.trim();
  if (!rows.length || !body) { box.innerHTML = `<h2>Send</h2><p class="muted">${!body ? 'Write a message first.' : 'Choose who gets it.'}</p>`; return; }
  const left = rows.filter(r => !W.sent.has(r.num)), next = left[0];
  box.innerHTML = `
    <h2>Send</h2>
    <p class="muted small">WhatsApp opens with the message ready for each member. Tap send in WhatsApp, come back here, and tap the button again for the next one.</p>
    <div class="btn-row wrap">
      ${next ? `<a class="btn btn-primary wa-go" id="wa-next" href="${esc(waHref(next.num, waFill(W.body, next.m)))}" target="_blank" rel="noopener">Send to next: ${esc(next.m.full_name)}</a>`
        : `<span class="pill pill-green">All ${rows.length} sent</span>`}
      <span class="muted">${W.sent.size} of ${rows.length} sent</span>
      ${W.sent.size ? '<button class="btn btn-ghost sm" id="wa-new">Start a new message</button>' : ''}
    </div>
    ${rows.length > 40 ? '<p class="muted small">Large group: WhatsApp may restrict numbers that send many identical messages to people who haven’t saved the gym’s number. For big announcements, a broadcast list is safer (see below).</p>' : ''}
    <ul class="hist wa-list">${rows.map(r => `<li>
      <span><strong>${esc(r.m.full_name)}</strong>${r.also.length ? ` <span class="muted small">+ ${r.also.map(a => esc(a.full_name)).join(', ')}</span>` : ''}<br>
        <span class="muted small">${memCode(r.m.member_code, r.m.id || r.m.member_id)} · +${r.num}${r.m.end_date ? ' · ends ' + fmtDay(r.m.end_date) : ''}${Number(r.m.balance) > 0 ? ' · due ' + money(r.m.balance) : ''}</span></span>
      ${W.sent.has(r.num) ? '<span class="pill pill-green">Sent</span>' : `<a class="btn btn-ghost sm wa" href="${esc(waHref(r.num, waFill(W.body, r.m)))}" target="_blank" rel="noopener" data-num="${r.num}">Send</a>`}</li>`).join('')}</ul>
    <h3 class="sub-h">Broadcast list instead</h3>
    <p class="muted small">Save these numbers to the gym phone, make a WhatsApp broadcast list with them, and paste the message once. Only members who have saved the gym's number receive broadcast messages.</p>
    <div class="btn-row wrap"><button class="btn btn-ghost sm" id="wa-vcf">Download contacts</button><button class="btn btn-ghost sm" id="wa-copy">Copy message</button></div>`;
  const markSent = num => {
    const r = rows.find(x => x.num === num); if (!r) return;
    W.sent.add(num);
    if (!W.campaign) W.campaign = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    sb.from('whatsapp_messages').insert({ campaign_id: W.campaign, member_id: r.m.member_id, phone: num, body: waFill(W.body, r.m), sent_by: ME.user.id })
      .then(({ error }) => { if (!error) drawWaHistory(); });
    setTimeout(() => { drawWaSend(); }, 0);
  };
  $('wa-next')?.addEventListener('click', () => markSent(next.num));
  box.querySelectorAll('[data-num]').forEach(a => a.addEventListener('click', () => markSent(a.dataset.num)));
  $('wa-new')?.addEventListener('click', e => { if (confirmInline(e.currentTarget, 'Tap again to clear')) { resetSending(); drawWaSend(); } });
  $('wa-vcf').addEventListener('click', () => {
    const vcf = rows.map(r => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:${r.m.full_name.replace(/[\r\n;,]/g, ' ')} (${r.m.member_code || 'Member'})\r\nTEL;TYPE=CELL:+${r.num}\r\nEND:VCARD`).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([vcf], { type: 'text/vcard' })); a.download = 'giants-gym-members.vcf';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $('wa-copy').addEventListener('click', async () => {
    const text = waFill(W.body.replace(/[ \t]*\{name\}/g, '').replace(/\{code\}|\{plan\}|\{end_date\}|\{due\}/g, ''), {})
      .replace(/Assalam-o-Alaikum ,/, 'Assalam-o-Alaikum,').replace(/علیکم ،/, 'علیکم،');
    try { await navigator.clipboard.writeText(text); toast('Message copied', 'good'); }
    catch (_) { toast('Couldn’t copy. Select the message text and copy it.', 'bad'); }
  });
}

async function drawWaHistory() {
  const box = $('wa-history'); if (!box) return;
  const { data, error } = await sb.from('whatsapp_messages').select('campaign_id, body, sent_at').order('sent_at', { ascending: false }).limit(500);
  if (error || !data?.length) { box.innerHTML = ''; return; }
  const groups = new Map();
  for (const m of data) { if (!groups.has(m.campaign_id)) groups.set(m.campaign_id, { first: m, n: 0 }); groups.get(m.campaign_id).n++; }
  box.innerHTML = `<div class="panel"><h2>Recently sent</h2><ul class="hist">${[...groups.values()].slice(0, 8).map(g => `<li><span>
    <strong>${new Date(g.first.sent_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</strong> · ${g.n} member${g.n === 1 ? '' : 's'}<br>
    <span class="muted small" dir="auto">${esc(g.first.body.replace(/^(Assalam-o-Alaikum|Eid Mubarak|السلام علیکم|عید مبارک)[^\n]*\n*/, '').slice(0, 80))}…</span></span></li>`).join('')}</ul></div>`;
}

// The gym's WhatsApp community link (Settings, or the default in config.js)
const communityUrl = () => (ME.gymRow?.whatsapp_community_url || GG_CONFIG.COMMUNITY_URL || '').trim();

// Invite one member to the community: opens WhatsApp and logs the invite
function communityInviteHref(mem) {
  const num = waNumber(mem.phone); if (!num || !communityUrl()) return null;
  return waHref(num, waFill(tplText('community'), mem));
}
function logCommunityInvite(mem) {
  const num = waNumber(mem.phone); if (!num) return;
  sb.from('whatsapp_messages').insert({ campaign_id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    member_id: mem.member_id || mem.id, phone: num, body: waFill(tplText('community'), mem), sent_by: ME.user.id }).then(() => {});
}

// One member: open WhatsApp with a ready message (used on the member page)
function memberWaHref(s, mem) {
  const num = waNumber(mem.phone); if (!num) return null;
  const k = Number(s.balance) > 0 ? 'due' : s.status === 'expired' || s.status === 'no_plan' ? 'expired' : 'renew';
  const m = { ...s, full_name: mem.full_name, member_code: mem.member_code };
  return waHref(num, waFill(tplText(k), m));
}
