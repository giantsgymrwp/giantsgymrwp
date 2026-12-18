// Members > Import from Excel (050_member_import.sql). Reads .xlsx / .csv in the browser (no add-ons),
// checks every row on the server without saving, shows a preview, then imports.
const IMP = { rows: [], heads: [], mapped: {}, result: null, show: 'all', file: '' };

// ---------- columns we recognise (by heading) ----------
const IMP_COLS = {
  name: ['name', 'fullname', 'membername', 'customername', 'clientname', 'naam', 'membersname'],
  phone: ['phone', 'mobile', 'mobileno', 'mobilenumber', 'phoneno', 'phonenumber', 'contact', 'contactno', 'contactnumber', 'cell', 'cellno', 'whatsapp', 'whatsappno', 'number'],
  gender: ['gender', 'sex'],
  section: ['section', 'gentsladies'],
  plan: ['plan', 'package', 'membership', 'membershiptype', 'plantype', 'planname', 'duration', 'feetype'],
  start: ['start', 'startdate', 'from', 'fromdate', 'feedate', 'paiddate', 'lastpaid', 'lastpaiddate', 'lastfeedate', 'paymentdate'],
  end: ['end', 'enddate', 'to', 'todate', 'expiry', 'expirydate', 'expires', 'validtill', 'validupto', 'validuntil', 'renewaldate', 'nextrenewal', 'duedate', 'nextfeedate', 'nextdue'],
  due: ['feeowed', 'due', 'dues', 'balance', 'remaining', 'pending', 'feedue', 'amountdue', 'arrears', 'balancefee', 'remainingfee'],
  receipt: ['receiptno', 'receiptnumber', 'rno', 'receipt', 'recno', 'slipno', 'paperreceiptno', 'gymreceiptno'],
  code: ['memberno', 'membernumber', 'memberid', 'membercode', 'cardno', 'cardnumber', 'card', 'code', 'regno', 'registrationno', 'id'],
  joined: ['joined', 'joiningdate', 'joindate', 'admissiondate', 'dateofjoining', 'registrationdate', 'regdate', 'dateofadmission'],
  dob: ['dob', 'dateofbirth', 'birthdate', 'birthday'],
  emergency_name: ['emergencycontact', 'emergencyname', 'emergencycontactname', 'guardian'],
  emergency_phone: ['emergencyphone', 'emergencyno', 'emergencynumber', 'emergencycontactphone'],
  notes: ['notes', 'note', 'remarks', 'remark', 'comment', 'comments'],
};
const IMP_LABEL = { name: 'Name', phone: 'Phone', gender: 'Gender', section: 'Section', plan: 'Plan', start: 'Start date', end: 'End date', due: 'Fee owed', code: 'Member no', receipt: 'Receipt no', joined: 'Joining date', dob: 'Date of birth', emergency_name: 'Emergency contact', emergency_phone: 'Emergency phone', notes: 'Notes' };
const IMP_DATES = ['start', 'end', 'joined', 'dob'];
const impKey = h => String(h || '').toLowerCase().replace(/[^a-z]/g, '');

// ---------- tiny .xlsx reader (zip + XML) using the browser's own unzip ----------
async function impUnzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), files = {};
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This isn’t an Excel (.xlsx) file');
  let p = dv.getUint32(eocd + 16, true);
  const n = dv.getUint16(eocd + 10, true);
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    files[name] = { method, csize, off };
    p += 46 + nl + el + cl;
  }
  const read = async name => {
    const f = files[name]; if (!f) return null;
    const lnl = dv.getUint16(f.off + 26, true), lel = dv.getUint16(f.off + 28, true);
    const data = u8.subarray(f.off + 30 + lnl + lel, f.off + 30 + lnl + lel + f.csize);
    if (f.method === 0) return new TextDecoder().decode(data);
    if (!('DecompressionStream' in window)) throw new Error('This browser can’t open Excel files. Save the sheet as CSV and choose that, or update the browser.');
    const out = new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
    return new TextDecoder().decode(await out.arrayBuffer());
  };
  return { files, read };
}
async function impReadXlsx(buf) {
  const z = await impUnzip(buf), X = s => new DOMParser().parseFromString(s, 'application/xml');
  const wb = X(await z.read('xl/workbook.xml'));
  const sheet = wb.getElementsByTagName('sheet')[0]; if (!sheet) throw new Error('The workbook has no sheets');
  const rid = sheet.getAttribute('r:id') || sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  let target = 'worksheets/sheet1.xml';
  const rels = await z.read('xl/_rels/workbook.xml.rels');
  if (rels) { const rel = [...X(rels).getElementsByTagName('Relationship')].find(r => r.getAttribute('Id') === rid); if (rel) target = rel.getAttribute('Target').replace(/^\/?xl\//, ''); }
  const ssx = await z.read('xl/sharedStrings.xml');
  const shared = ssx ? [...X(ssx).getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const sx = X(await z.read('xl/' + target.replace(/^\//, '')));
  const colOf = ref => { let c = 0; for (const ch of ref.replace(/\d+$/, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
  const rows = [];
  for (const row of sx.getElementsByTagName('row')) {
    const out = [];
    for (const c of row.getElementsByTagName('c')) {
      const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent;
      let val = t === 's' ? shared[Number(v)] : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(x => x.textContent).join('') : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v;
      if (val != null && t !== 's' && t !== 'inlineStr' && t !== 'str' && t !== 'b' && val !== '' && !isNaN(val)) val = Number(val);
      out[colOf(c.getAttribute('r') || '')] = val;
    }
    rows[Number(row.getAttribute('r') || rows.length + 1) - 1] = out;
  }
  return rows.filter(Boolean);
}
function impReadCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
// dates: Excel day numbers, or text written day/month/year (as in Pakistan)
function impDate(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') { if (v < 1000 || v > 80000) return String(v); const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return d.toISOString().slice(0, 10); }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) { let [, d, mo, y] = m; if (Number(mo) > 12 && Number(d) <= 12) [d, mo] = [mo, d]; if (y.length === 2) y = '20' + y; return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`; }
  m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})[\s,-]+(\d{2,4})$/);
  if (m) { const t = Date.parse(`${m[2]} ${m[1]} ${m[3].length === 2 ? '20' + m[3] : m[3]}`); if (!isNaN(t)) return new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
  const t = Date.parse(s); if (!isNaN(t)) return new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  return s;   // the server says it can't be read
}
function impToRows(grid) {
  // heading row: the first row in the top 10 that has a Name column
  let h = grid.slice(0, 10).findIndex(r => (r || []).some(c => IMP_COLS.name.includes(impKey(c))));
  if (h < 0) throw new Error('No “Name” column found. The first row should have headings like Name, Phone, Plan, End date.');
  const heads = grid[h].map(c => String(c ?? '').trim()), mapped = {};
  heads.forEach((c, i) => { const k = impKey(c); if (!k) return; const f = Object.keys(IMP_COLS).find(f => IMP_COLS[f].includes(k) && !(f in mapped)); if (f) mapped[f] = i; });
  const rows = grid.slice(h + 1).map(r => {
    const o = {}; Object.entries(mapped).forEach(([f, i]) => { const v = (r || [])[i]; o[f] = IMP_DATES.includes(f) ? impDate(v) : v == null ? '' : String(v).trim(); });
    if (o.phone && /^\d+(\.0+)?$/.test(o.phone)) o.phone = o.phone.replace(/\.0+$/, '');
    return o;
  }).filter(o => Object.values(o).some(v => v !== '' && v != null));
  return { heads, mapped, rows };
}

// ---------- the import screen ----------
function openImport() {
  Object.assign(IMP, { rows: [], result: null, show: 'all', file: '' });
  const secs = typeof mySections === 'function' ? mySections() : ['gents', 'ladies'];
  const body = openModal({ title: 'Import members from Excel', wide: true, onClose: () => { if (IMP.done) { IMP.done = false; route(true); } }, body: `
    <div class="imp-step" id="imp-1">
      <ol class="imp-how">
        <li><a class="btn btn-ghost sm" href="assets/members-import-template.xlsx" download="Giants Gym members import.xlsx">Download the template</a> and fill it, or use your own sheet: columns like <i>Name, Mobile, Plan, Expiry, Balance</i> are recognised.</li>
        <li>Choose the file below. Nothing is saved until you check the preview and press <b>Import</b>.</li>
      </ol>
      <label class="imp-drop" id="imp-drop"><input type="file" id="imp-file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden>
        <b>Choose an Excel file</b><span class="muted small">.xlsx or .csv · up to 2,000 members</span></label>
      ${secs.length > 1 ? `<label class="imp-sec">Rows without gender or section are
        <select id="imp-sec"><option value="">not imported (marked as a problem)</option>${secs.map(s => `<option value="${s}">${SECTION_LABEL[s]}</option>`).join('')}</select></label>` : `<input type="hidden" id="imp-sec" value="${secs[0] || ''}">`}
    </div>
    <div id="imp-2" hidden></div>` });
  const file = body.querySelector('#imp-file'), drop = body.querySelector('#imp-drop');
  ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove('over')));
  drop.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) impLoad(e.dataTransfer.files[0], body); });
  file.addEventListener('change', () => file.files[0] && impLoad(file.files[0], body));
}

async function impLoad(f, body) {
  const two = body.querySelector('#imp-2');
  two.hidden = false; two.innerHTML = '<p class="muted">Reading the file…</p>';
  try {
    const grid = /\.csv$/i.test(f.name) || f.type === 'text/csv' ? impReadCsv(await f.text()) : await impReadXlsx(await f.arrayBuffer());
    const { heads, mapped, rows } = impToRows(grid);
    if (!rows.length) throw new Error('The sheet has headings but no members under them');
    if (rows.length > 2000) throw new Error(`The sheet has ${rows.length} rows. Import up to 2,000 at a time: split it into two files.`);
    Object.assign(IMP, { rows, heads, mapped, file: f.name });
  } catch (e) { two.innerHTML = `<p class="error">${esc(e.message || String(e))}</p>`; return; }
  const ignored = IMP.heads.filter((h, i) => h && !Object.values(IMP.mapped).includes(i));
  two.innerHTML = `<div class="imp-map"><p><b>${esc(IMP.file)}</b>: ${IMP.rows.length} row${IMP.rows.length === 1 ? '' : 's'}</p>
    <p class="small">Using: ${Object.entries(IMP.mapped).map(([k, i]) => `<span class="pill">${esc(IMP.heads[i])} → ${IMP_LABEL[k]}</span>`).join(' ')}</p>
    ${ignored.length ? `<p class="muted small">Not used: ${ignored.map(esc).join(', ')}</p>` : ''}</div>
    <p class="muted" id="imp-checking">Checking every row…</p>`;
  await impRun(body, true);
}

async function impRun(body, dry) {
  const two = body.querySelector('#imp-2'), sec = body.querySelector('#imp-sec')?.value || null;
  const all = { ok: 0, skipped: 0, errors: 0, rows: [] };
  for (let i = 0; i < IMP.rows.length; i += 500) {
    const part = IMP.rows.slice(i, i + 500);
    const { data, error } = await sb.rpc('import_members', { p_rows: part, p_dry: dry, p_section: sec });
    if (error) { two.querySelector('#imp-checking')?.remove(); two.insertAdjacentHTML('beforeend', `<p class="error">${esc(/import_members|schema cache/i.test(error.message) ? 'Run 050_member_import.sql in Supabase first.' : errText(error))}</p>`); return; }
    all.ok += data.ok; all.skipped += data.skipped; all.errors += data.errors;
    all.rows.push(...data.rows.map(r => ({ ...r, row: r.row + i })));
  }
  IMP.result = all;
  if (!dry) { IMP.done = true; return impDone(body, all); }
  impPreview(body);
}

function impPreview(body) {
  const R = IMP.result, warn = R.rows.filter(r => r.status === 'warn').length, ready = R.ok - warn;
  const two = body.querySelector('#imp-2');
  const vis = R.rows.filter(r => IMP.show === 'all' || r.status === IMP.show);
  const pill = s => ({ ok: '<span class="pill pill-green">Ready</span>', warn: '<span class="pill pill-yellow">Check</span>', skip: '<span class="pill">Skipped</span>', error: '<span class="pill pill-red">Problem</span>' }[s]);
  two.querySelector('#imp-res')?.remove(); two.querySelector('#imp-checking')?.remove();
  two.insertAdjacentHTML('beforeend', `<div id="imp-res">
    <div class="stats imp-stats">
      <div class="stat"><span class="stat-label">Ready</span><span class="stat-value">${ready}</span></div>
      <div class="stat"><span class="stat-label">Ready, please check</span><span class="stat-value">${warn}</span></div>
      <div class="stat"><span class="stat-label">Already members</span><span class="stat-value">${R.skipped}</span><span class="stat-note">skipped</span></div>
      <div class="stat ${R.errors ? 'tone-bad' : ''}"><span class="stat-label">Problems</span><span class="stat-value">${R.errors}</span><span class="stat-note">not imported</span></div>
    </div>
    <div class="chips">${[['all', 'All'], ['warn', 'Please check'], ['error', 'Problems'], ['skip', 'Skipped']].map(([k, l]) => `<button class="chip ${IMP.show === k ? 'on' : ''}" data-is="${k}">${l}</button>`).join('')}</div>
    <div class="table-wrap imp-table"><table class="table compact"><thead><tr><th>Row</th><th>Name</th><th>Section</th><th>Plan</th><th>Ends</th><th class="num">Owed</th><th>Status</th></tr></thead><tbody>
      ${vis.slice(0, 400).map(r => `<tr class="imp-${r.status}"><td class="muted">${r.row}</td><td><b>${esc(r.name || '—')}</b>${r.code ? ` <span class="muted small">${esc(r.code)}</span>` : ''}
          <div class="imp-sub small muted">${[r.section ? SECTION_LABEL[r.section] : '', r.plan, r.end ? 'ends ' + fmtDay(r.end) : '', Number(r.due) ? money(r.due) + ' owed' : ''].filter(Boolean).map(esc).join(', ')}</div></td>
        <td>${r.section ? SECTION_LABEL[r.section] : ''}</td><td>${esc(r.plan || (r.status === 'ok' || r.status === 'warn' ? 'No plan' : ''))}</td><td class="nowrap">${r.end ? fmtDay(r.end) : ''}</td>
        <td class="num">${Number(r.due) ? money(r.due) : ''}</td><td>${pill(r.status)}${r.note ? `<div class="small imp-note">${esc(r.note)}</div>` : ''}</td></tr>`).join('')}
    </tbody></table>${vis.length > 400 ? `<p class="muted small">Showing 400 of ${vis.length}.</p>` : ''}</div>
    <div class="btn-row end imp-go">
      ${R.errors ? '<button class="btn btn-ghost" id="imp-fix">Download problem rows</button>' : ''}
      <button class="btn btn-ghost" id="imp-again">Choose another file</button>
      <button class="btn btn-primary" id="imp-do" ${R.ok ? '' : 'disabled'}>Import ${R.ok} member${R.ok === 1 ? '' : 's'}</button>
    </div>
    ${R.errors ? '<p class="muted small" style="text-align:right">Rows with problems are left out. Fix them in the downloaded file and import it again.</p>' : ''}
  </div>`);
  two.querySelectorAll('[data-is]').forEach(b => b.addEventListener('click', () => { IMP.show = b.dataset.is; impPreview(body); }));
  two.querySelector('#imp-again').addEventListener('click', () => { body.querySelector('#imp-file').value = ''; body.querySelector('#imp-file').click(); });
  two.querySelector('#imp-fix')?.addEventListener('click', () => impProblemsCsv());
  two.querySelector('#imp-do').addEventListener('click', async e => {
    const btn = e.currentTarget;
    await busy(btn, 'Importing…', () => impRun(body, false));
  });
}

function impDone(body, R) {
  const two = body.querySelector('#imp-2');
  body.querySelector('#imp-1').hidden = true;
  two.innerHTML = `<div class="imp-done">
    <p class="imp-big">✓ ${R.ok} member${R.ok === 1 ? '' : 's'} added</p>
    <p class="muted">${R.skipped ? `${R.skipped} already in the app (skipped). ` : ''}${R.errors ? `${R.errors} row${R.errors === 1 ? '' : 's'} with problems not imported. ` : ''}Their plans and end dates are in, and only fees still owed show as due. Each new member also gets a fingerprint Machine ID.</p>
    <div class="btn-row end">${R.errors ? '<button class="btn btn-ghost" id="imp-fix2">Download problem rows</button>' : ''}<button class="btn btn-primary" data-close>See members</button></div></div>`;
  two.querySelector('#imp-fix2')?.addEventListener('click', () => impProblemsCsv());
  toast(`${R.ok} members imported`, 'good');
}

// the rows that couldn't be imported, with the reason, to fix and import again
function impProblemsCsv() {
  const bad = IMP.result.rows.filter(r => r.status === 'error');
  const cols = Object.keys(IMP.mapped);
  const q = v => /[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? '');
  const csv = [[...cols.map(c => IMP_LABEL[c]), 'Problem'].map(q).join(','),
    ...bad.map(r => [...cols.map(c => IMP.rows[r.row - 1]?.[c] ?? ''), r.note].map(q).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
  a.download = 'Members to fix.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
