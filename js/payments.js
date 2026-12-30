// Payments: today's cash book and closing the day, every receipt, online-payment checks,
// cancelled receipts, other income, expenses and the monthly statement.
const PAY = { tab: 'today', period: 'today', from: null, to: null, method: '', sec: '', staff: '', q: '', onlineShow: 'todo', setupNeeded: false };

const SALE_KINDS = { personal_training: 'Personal training', supplement: 'Supplements / shakes', day_pass: 'Day pass', locker: 'Locker', merchandise: 'Gym merchandise', other: 'Other', member_plus: 'Giants Plus', online_coaching: 'Online coaching', shop: 'Shop' };
const EXP_CATS = { rent: 'Rent', electricity: 'Electricity', gas: 'Gas', water: 'Water', internet: 'Internet / phone', equipment: 'Equipment', repairs: 'Repairs',
  cleaning: 'Cleaning', supplies: 'Desk supplies', stock: 'Stock for sale', marketing: 'Marketing', staff_food: 'Staff tea / food', other: 'Other' };
const PAY_NOTE = { Registration: 'Registration', Renewal: 'Renewal', 'Balance payment': 'Balance' };
const PAY_SETUP = '<div class="hint">This part needs <b>015_payments.sql</b> run in Supabase (SQL Editor). Then reload the app.</div>';
const isSetupErr = e => e && /relation|does not exist|schema cache|function|column/i.test(e.message || '');

const PAY_TABS = () => [
  ['today', 'Today'], ['receipts', 'Receipts'], ['online', 'Online check'], ['cancels', 'Cancelled'],
  ['income', 'Other income'], ['expenses', 'Expenses'], ...(isBossRole(ME.role) ? [['statement', 'Monthly statement']] : []),
];

// local-day bounds as ISO timestamps
const dayStart = d => new Date(`${d}T00:00:00`).toISOString();
const dayEnd = d => new Date(`${addDaysISO(d, 1)}T00:00:00`).toISOString();
const monthStart = (d = todayISO()) => d.slice(0, 8) + '01';
const tsShort = ts => new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const tsTime = ts => new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const isOnline = m => m && m !== 'cash';
// Old paper receipts typed in later have a date but no real time
const rcDay = ts => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const rcWhen = r => r.notime ? rcDay(r.at) : tsShort(r.at);
const rcClock = r => r.notime ? rcDay(r.at) : tsTime(r.at);

VIEWS.payments = {
  title: 'Payments',
  async render(el) {
    const tabs = PAY_TABS();
    if (!tabs.some(t => t[0] === PAY.tab)) PAY.tab = 'today';
    el.innerHTML = `
      <div class="pay-page">
        <div class="seg seg-scroll pay-tabs" role="tablist" aria-label="Payments">${tabs.map(([k, l]) => `<button role="tab" data-pt="${k}" aria-selected="${PAY.tab === k}">${l}<span class="seg-n" id="pt-${k}"></span></button>`).join('')}</div>
        <div id="pay-body"><div class="charging"><span></span></div></div>
      </div>`;
    el.querySelectorAll('[data-pt]').forEach(b => b.addEventListener('click', () => { PAY.tab = b.dataset.pt; route(true); }));
    el.querySelector(`[data-pt="${PAY.tab}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' });
    payBadges();
    const body = $('pay-body');
    const fn = { today: payToday, receipts: payReceipts, online: payOnline, cancels: payCancels, income: payIncome, expenses: payExpenses, statement: payStatement }[PAY.tab];
    try { await fn(body); } catch (e) { body.innerHTML = isSetupErr(e) ? PAY_SETUP : `<p class="error">${esc(errText(e))}</p>`; }
  },
};

// Counts on the tabs and the menu (bosses: things waiting for them)
async function payBadges() {
  const boss = isBossRole(ME.role);
  const since = new Date(Date.now() - 45 * 864e5).toISOString();
  const [c, o, s] = await Promise.all([
    sb.from('payment_cancels').select('id', { count: 'exact', head: true }).eq('status', 'requested'),
    boss ? sb.from('payments').select('id', { count: 'exact', head: true }).neq('method', 'cash').is('verified_at', null).gte('paid_at', since) : { count: 0 },
    boss ? sb.from('sales').select('id', { count: 'exact', head: true }).neq('method', 'cash').is('verified_at', null).gte('sold_at', since) : { count: 0 },
  ]);
  const set = (k, n) => { const e = $('pt-' + k); if (e) e.textContent = n ? n : ''; };
  set('cancels', c.error ? 0 : c.count); set('online', (o.error ? 0 : o.count) + (s.error ? 0 : s.count));
  const a = document.querySelector('.nav-item[data-view="payments"]');
  if (a) {
    a.querySelector('.nav-badge')?.remove();
    const n = boss ? (c.error ? 0 : c.count) + (o.error ? 0 : o.count) + (s.error ? 0 : s.count) : 0;
    if (n) a.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="Waiting for you">${n}</span>`);
  }
}

// Load money rows between two ISO times (fees + other income + expenses)
async function payLoad(fromISO, toISO, { withExpenses = true } = {}) {
  const pays = await anaAll(() => sb.from('payments').select('*, members(full_name, member_code, section, phone)').gte('paid_at', fromISO).lt('paid_at', toISO).order('paid_at', { ascending: false }));
  const sales = await sb.from('sales').select('*').gte('sold_at', fromISO).lt('sold_at', toISO).order('sold_at', { ascending: false });
  const d0 = new Date(fromISO).toLocaleDateString('en-CA'), d1 = new Date(toISO).toLocaleDateString('en-CA');
  const exps = withExpenses ? await sb.from('expenses').select('*').gte('spent_on', d0).lt('spent_on', d1 > d0 ? d1 : addDaysISO(d0, 1)).order('spent_on', { ascending: false }) : { data: [] };
  PAY.setupNeeded = !!(sales.error || exps.error);
  const rows = [
    ...pays.map(p => ({ t: 'fee', id: p.id, no: p.receipt_no, at: p.paid_at, amount: Number(p.amount), method: p.method, by: p.received_by,
      who: p.members?.full_name || 'Member', code: p.members?.member_code, section: p.members?.section, phone: p.members?.phone, member_id: p.member_id,
      what: PAY_NOTE[(p.note || '').split(' · ')[0]] || (p.note || '').split(' · ')[0] || 'Fee', ref: p.txn_ref, proof: p.proof_path, verified: p.verified_at, notime: !!p.time_unknown, raw: p })),
    ...(sales.data || []).map(s => ({ t: 'sale', id: s.id, no: 'S' + s.receipt_no, at: s.sold_at, amount: Number(s.amount), method: s.method, by: s.received_by,
      who: s.description || SALE_KINDS[s.kind], section: s.section, what: SALE_KINDS[s.kind], kind: s.kind, ref: s.txn_ref, proof: s.proof_path, verified: s.verified_at, phone: s.visitor_phone, raw: s })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  // test members (065): left out of every total here
  const test = rows.filter(r => isTestId(r.member_id || r.raw?.member_id));
  PAY.testLeftOut = test.length;
  return { rows: test.length ? rows.filter(r => !test.includes(r)) : rows, expenses: exps.data || [] };
}

function sumBy(list, key, val = r => r.amount) { const o = {}; list.forEach(r => { const k = typeof key === 'function' ? key(r) : r[key]; o[k] = (o[k] || 0) + val(r); }); return o; }
const nameOf = id => id === ME.user.id ? 'You' : (STAFF_NAMES || {})[id] || 'Staff';

/* ======================= Today: cash book + closing the day ======================= */
async function payToday(body) {
  const boss = isBossRole(ME.role), t = todayISO();
  await staffNames().catch(() => {});
  const { rows, expenses } = await payLoad(dayStart(t), dayEnd(t));
  const allMine = boss ? rows : rows.filter(r => r.by === ME.user.id || (r.section && r.section === ME.section));
  const allExp = boss ? expenses : expenses.filter(e => e.created_by === ME.user.id);
  // administrator / manager: Gents and Ladies apart (PAY.sec is shared with the Receipts filter)
  const sec = boss ? PAY.sec : '';
  const mine = sec ? allMine.filter(r => r.section === sec) : allMine;
  const exp = sec ? allExp.filter(e => e.section === sec) : allExp;
  const secName = sec ? ` · ${SECTION_LABEL[sec]}` : '';
  const bySec = sumBy(allMine, r => r.section || 'none');
  const total = mine.reduce((s, r) => s + r.amount, 0), cash = mine.filter(r => r.method === 'cash').reduce((s, r) => s + r.amount, 0);
  const other = mine.filter(r => r.t === 'sale').reduce((s, r) => s + r.amount, 0), out = exp.reduce((s, e) => s + Number(e.amount), 0);
  const byMethod = sumBy(mine, 'method'), byStaff = sumBy(mine, r => r.by);
  PAY_DRILL = { all: { title: `Collected today${secName}`, rows: mine }, cash: { title: `Cash today${secName}`, rows: mine.filter(r => r.method === 'cash') },
    online: { title: `Online today${secName}`, rows: mine.filter(r => r.method !== 'cash') }, exp: { title: `Expenses today${secName}`, exps: exp } };
  Object.keys(bySec).forEach(k => { PAY_DRILL['sec:' + k] = { title: `${SECTION_LABEL[k] || 'No section (other income)'} today`, rows: allMine.filter(r => (r.section || 'none') === k) }; });
  Object.keys(byMethod).forEach(k => { PAY_DRILL['m:' + k] = { title: `${METHOD_LABEL[k] || k} today${secName}`, rows: mine.filter(r => r.method === k) }; });
  Object.keys(byStaff).forEach(k => { PAY_DRILL['s:' + k] = { title: `Taken by ${nameOf(k)} today${secName}`, rows: mine.filter(r => r.by === k) }; });
  body.innerHTML = `
    ${PAY.setupNeeded ? PAY_SETUP : ''}
    ${PAY.testLeftOut ? `<p class="muted small test-note">${PAY.testLeftOut} receipt${PAY.testLeftOut === 1 ? '' : 's'} of test members left out of these totals.</p>` : ''}
    <div class="pay-quick">${dayPassBtn()}<button type="button" class="btn btn-ghost" data-shopsell>Sell item</button><span class="muted small" id="dp-today"></span>
      ${boss ? `<div class="seg pay-sec" role="radiogroup" aria-label="Section">${[['', 'Both'], ['gents', 'Gents'], ['ladies', 'Ladies']].map(([k, l]) => `<button type="button" data-psec="${k}" aria-selected="${sec === k}">${l}${k ? ` <small>${money(bySec[k] || 0)}</small>` : ''}</button>`).join('')}</div>` : ''}</div>
    ${boss && !sec && allMine.length ? `<div class="sec-split">${['gents', 'ladies'].map(k => { const l = allMine.filter(r => r.section === k), c = l.filter(r => r.method === 'cash').reduce((t, r) => t + r.amount, 0), t = l.reduce((a, r) => a + r.amount, 0);
      return `<button type="button" class="sec-card sec-${k}" data-drill="sec:${k}"><span class="sec-card-h"><span class="sec-dot sec-${k}"></span>${SECTION_LABEL[k]}</span><b>${money(t)}</b><span class="muted small">${l.length} receipt${l.length === 1 ? '' : 's'} · cash ${money(c)} · online ${money(t - c)}</span></button>`; }).join('')}
      ${bySec.none ? `<button type="button" class="sec-card" data-drill="sec:none"><span class="sec-card-h">No section</span><b>${money(bySec.none)}</b><span class="muted small">other income not tied to Gents or Ladies</span></button>` : ''}</div>` : ''}
    <div class="stats pay-stats">
      ${payStat(`Collected today${secName}`, money(total), `${mine.length} receipt${mine.length === 1 ? '' : 's'}`, 'tone-yellow', 'all')}
      ${payStat('Cash', money(cash), 'should be in the drawer', '', 'cash')}
      ${payStat('Online', money(total - cash), 'JazzCash · Easypaisa · bank · card', '', 'online')}
      ${payStat('Expenses', money(out), `${exp.length} today`, out ? 'tone-red' : '', 'exp')}
    </div>
    <div class="pay-grid">
      <section class="panel" id="close-box"><h2>Close my day</h2><p class="muted">Loading…</p></section>
      <section class="panel">
        <h2>Today by method${secName}</h2>
        ${Object.keys(byMethod).length ? hbarsPay(Object.entries(byMethod).map(([k, v]) => [METHOD_LABEL[k] || k, v, 'm:' + k]), total) : '<p class="empty">Nothing collected yet today.</p>'}
        ${boss && Object.keys(byStaff).length ? `<h3 class="sub-h">By staff</h3>${hbarsPay(Object.entries(byStaff).map(([k, v]) => [nameOf(k), v, 's:' + k]), total)}` : ''}
        ${other ? `<p class="muted small">Includes ${money(other)} other income.</p>` : ''}
      </section>
    </div>
    <section class="panel">
      <div class="panel-head"><h2>Today’s receipts${secName}</h2><button class="btn btn-ghost sm" data-goto="receipts">All receipts</button></div>
      ${mine.length ? receiptTable(mine.slice(0, 12), { compact: true }) : '<p class="empty">No receipts yet today.</p>'}
    </section>
    <section class="panel" id="closings-box"><h2>${boss ? 'Day closings' : 'My day closings'}</h2><p class="muted">Loading…</p></section>`;
  body.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => { PAY.tab = b.dataset.goto; PAY.period = 'today'; route(true); }));
  wireReceiptRows(body); wireDrills(body); refreshDayPassCount();
  body.querySelector('[data-shopsell]')?.addEventListener('click', () => shopSell());
  body.querySelectorAll('[data-psec]').forEach(b => b.addEventListener('click', () => { PAY.sec = b.dataset.psec; route(true); }));
  drawCloseBox($('close-box'));
  drawClosings($('closings-box'));
}
// A tile or bar can carry a "drill" key: tapping it lists the receipts / expenses that make up the figure
let PAY_DRILL = {};
const payStat = (label, value, sub, tone = '', drill = '') => drill
  ? `<button type="button" class="stat stat-btn ${tone}" data-drill="${drill}" title="See what this is made of"><span class="stat-label">${label}</span><span class="stat-value">${value}</span><span class="stat-sub">${sub}</span><span class="stat-go" aria-hidden="true">See list</span></button>`
  : `<div class="stat ${tone}"><span class="stat-label">${label}</span><span class="stat-value">${value}</span><span class="stat-sub">${sub}</span></div>`;
function hbarsPay(items, total) {
  const max = Math.max(...items.map(i => i[1]), 1);
  return `<div class="pb">${items.sort((a, b) => b[1] - a[1]).map(([l, v, drill]) => drill
    ? `<button type="button" class="pb-row pb-btn" data-drill="${drill}" title="See what this is made of"><span class="pb-l">${esc(l)}</span><span class="pb-bar"><i style="width:${Math.max(3, v / max * 100)}%"></i></span><b>${money(v)}</b></button>`
    : `<div class="pb-row"><span class="pb-l">${esc(l)}</span><span class="pb-bar"><i style="width:${Math.max(3, v / max * 100)}%"></i></span><b>${money(v)}</b></div>`).join('')}</div>`;
}
function wireDrills(box) {
  box.querySelectorAll('[data-drill]').forEach(b => b.addEventListener('click', () => { const d = PAY_DRILL[b.dataset.drill]; if (d) payDrill(d); }));
}
function payDrill({ title, rows, exps }) {
  const list = rows || [], ex = exps || [];
  const total = list.reduce((t, r) => t + r.amount, 0) + ex.reduce((t, x) => t + Number(x.amount), 0);
  const body = openModal({ title, wide: true, body: `
    <p class="drill-sum"><b>${money(total)}</b> <span class="muted">from ${list.length + ex.length} ${ex.length && !list.length ? `expense${ex.length === 1 ? '' : 's'}` : `receipt${list.length + ex.length === 1 ? '' : 's'}`}</span></p>
    ${list.length ? receiptTable(list) : ''}
    ${ex.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Paid from</th><th>Added by</th><th class="num">Amount</th></tr></thead><tbody>
      ${ex.map(x => `<tr><td>${fmtDay(x.spent_on)}</td><td>${EXP_CATS[x.category] || x.category}</td><td>${esc(x.note || '')}</td><td>${x.from_drawer ? 'Desk cash' : 'Owner / bank'}</td><td>${esc(nameOf(x.created_by))}</td><td class="num"><b>${money(x.amount)}</b></td></tr>`).join('')}
    </tbody></table></div>` : ''}
    ${!list.length && !ex.length ? '<p class="empty">Nothing here.</p>' : ''}
    <div class="btn-row end"><button class="btn btn-primary" data-close>Done</button></div>` });
  wireReceiptRows(body);
}

async function drawCloseBox(box) {
  const { data: s, error } = await sb.rpc('shift_summary');
  if (error) { box.innerHTML = `<h2>Close my day</h2>${isSetupErr(error) ? PAY_SETUP : `<p class="error">${esc(errText(error))}</p>`}`; return; }
  const cin = Number(s.cash_fees) + Number(s.cash_sales), cout = Number(s.cash_out);
  const opening0 = s.last_handover != null && s.last_closed && s.last_closed.slice(0, 10) === todayISO() ? Math.max(0, Number(s.last_handover)) : 0;
  box.innerHTML = `
    <h2>Close my day</h2>
    <p class="muted small" style="margin-top:0">Since ${s.last_closed ? `your last closing at ${tsTime(s.last_closed)}` : 'the start of today'}. Count the cash in the drawer and enter it; the app works out what should be there.</p>
    <form id="close-form" class="form" novalidate>
      <div class="cb">
        <label class="cb-row"><span>Cash in the drawer at the start</span><input name="opening" type="number" min="0" step="1" value="${opening0}" inputmode="numeric"></label>
        <div class="cb-row"><span>+ Cash fees taken</span><b>${money(s.cash_fees)}</b></div>
        ${Number(s.cash_sales) ? `<div class="cb-row"><span>+ Cash other income</span><b>${money(s.cash_sales)}</b></div>` : ''}
        ${cout ? `<div class="cb-row"><span>− Expenses paid from the drawer</span><b>${money(cout)}</b></div>` : ''}
        <div class="cb-row cb-total"><span>Should be in the drawer</span><b id="cb-exp"></b></div>
        <div class="cb-row muted"><span>Online (not in the drawer)</span><span>${money(s.online_in)}</span></div>
        <div class="cb-row muted"><span>Receipts</span><span>${s.receipts}</span></div>
      </div>
      <div class="grid2">
        <label>Cash I counted *<input name="counted" type="number" min="0" step="1" inputmode="numeric" required></label>
        <label>Handed over <span class="muted small">(optional)</span><input name="handed" placeholder="to admin / bank" type="number" min="0" step="1" inputmode="numeric"></label>
      </div>
      <p class="cb-diff" id="cb-diff"></p>
      <label>Note <span class="muted small">(optional)</span><input name="note" maxlength="200" placeholder="e.g. Rs 100 short, gave change from my pocket"></label>
      <div class="btn-row end"><button class="btn btn-primary" id="close-save">Close my day</button></div>
    </form>`;
  const f = box.querySelector('#close-form');
  const upd = () => {
    const exp = Number(f.opening.value || 0) + cin - cout; $('cb-exp').textContent = money(exp);
    const c = f.counted.value === '' ? null : Number(f.counted.value), d = c == null ? null : c - exp;
    $('cb-diff').innerHTML = d == null ? '' : d === 0 ? '<span class="ok">✓ Matches exactly</span>' : d < 0 ? `<span class="due">Short by ${money(-d)}</span>` : `<span class="extra">Extra ${money(d)}</span>`;
    if (c != null && f.handed.dataset.touched !== '1') f.handed.value = '';
  };
  f.addEventListener('input', e => { if (e.target.name === 'handed') e.target.dataset.touched = '1'; upd(); }); upd();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (f.counted.value === '') return toast('Count the cash and enter it first', 'bad');
    await busy($('close-save'), 'Closing…', async () => {
      const { data, error } = await sb.rpc('close_shift', { p_counted: Number(f.counted.value), p_opening: Number(f.opening.value || 0),
        p_handed: f.handed.value === '' ? null : Number(f.handed.value), p_note: f.note.value.trim() || null });
      if (error) return toast(errText(error), 'bad');
      const d = Number(data.difference);
      toast(d === 0 ? 'Day closed. Cash matches ✓' : d < 0 ? `Day closed. Cash short by ${money(-d)}` : `Day closed. Extra cash ${money(d)}`, d === 0 ? 'good' : 'bad');
      route(true);
    });
  });
}

async function drawClosings(box) {
  const boss = isBossRole(ME.role);
  const { data, error } = await sb.from('shift_closings').select('*').order('closed_at', { ascending: false }).limit(boss ? 30 : 10);
  if (error) { box.remove(); return; }
  box.innerHTML = `<h2>${boss ? 'Day closings' : 'My day closings'}</h2>` + (data.length ? `
    <div class="table-wrap"><table class="table closings"><thead><tr><th>Closed</th>${boss ? '<th>By</th>' : ''}<th>Expected</th><th>Counted</th><th>Difference</th><th>Online</th><th>Handed over</th>${boss ? '<th></th>' : ''}</tr></thead>
    <tbody>${data.map(c => { const d = Number(c.difference); return `<tr>
      <td>${tsShort(c.closed_at)}${c.note ? `<br><span class="muted small">${esc(c.note)}</span>` : ''}</td>${boss ? `<td>${esc(nameOf(c.staff_id))}${c.section ? ` <span class="muted small">${SECTION_LABEL[c.section]}</span>` : ''}</td>` : ''}
      <td>${money(c.cash_expected)}</td><td>${money(c.cash_counted)}</td>
      <td class="${d < 0 ? 'due' : d > 0 ? 'extra' : 'ok'}">${d === 0 ? '✓ 0' : (d > 0 ? '+' : '−') + money(Math.abs(d))}</td>
      <td>${money(c.online_in)}</td><td>${c.handed_over != null ? money(c.handed_over) : '–'}</td>
      ${boss ? `<td>${c.checked_at ? `<span class="muted small">Checked ✓</span>` : `<button class="btn btn-ghost sm" data-check="${c.id}">Mark checked</button>`}</td>` : ''}
    </tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">No days closed yet.</p>');
  box.querySelectorAll('[data-check]').forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const { error } = await sb.from('shift_closings').update({ checked_by: ME.user.id, checked_at: new Date().toISOString() }).eq('id', b.dataset.check);
    if (error) return toast(errText(error), 'bad');
    b.replaceWith(Object.assign(document.createElement('span'), { className: 'muted small', textContent: 'Checked ✓' }));
  })));
}

/* ======================= Receipts ======================= */
const PERIODS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['custom', 'Dates…']];
function periodRange() {
  const t = todayISO();
  switch (PAY.period) {
    case 'yesterday': return [addDaysISO(t, -1), t];
    case '7': return [addDaysISO(t, -6), addDaysISO(t, 1)];
    case 'month': return [monthStart(t), addDaysISO(t, 1)];
    case 'lastmonth': { const lm = monthStart(addDaysISO(monthStart(t), -1)); return [lm, monthStart(t)]; }
    case 'custom': return [PAY.from || t, addDaysISO(PAY.to || t, 1)];
    default: return [t, addDaysISO(t, 1)];
  }
}

async function payReceipts(body) {
  const boss = isBossRole(ME.role);
  await staffNames().catch(() => {});
  body.innerHTML = `
    <div class="pay-filters">
      <div class="chips tight">${PERIODS.map(([k, l]) => `<button class="chip ${PAY.period === k ? 'on' : ''}" data-per="${k}">${l}</button>`).join('')}</div>
      <div class="pay-filter-row">
        ${PAY.period === 'custom' ? `<label>From<input type="date" id="rf-from" value="${PAY.from || todayISO()}"></label><label>To<input type="date" id="rf-to" value="${PAY.to || todayISO()}"></label>` : ''}
        <label>Method<select id="rf-method"><option value="">All</option>${Object.entries(METHOD_LABEL).filter(([k]) => k !== 'other').map(([k, l]) => `<option value="${k}" ${PAY.method === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${boss ? `<label>Section<select id="rf-sec"><option value="">Both</option><option value="gents" ${PAY.sec === 'gents' ? 'selected' : ''}>Gents</option><option value="ladies" ${PAY.sec === 'ladies' ? 'selected' : ''}>Ladies</option></select></label>
        <label>Taken by<select id="rf-staff"><option value="">Anyone</option>${Object.entries(STAFF_NAMES || {}).map(([id, n]) => `<option value="${id}" ${PAY.staff === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
        <label class="grow">Search<input type="search" id="rf-q" placeholder="Name, code or receipt no." value="${esc(PAY.q)}"></label>
      </div>
    </div>
    <div id="rc-sum" class="fee-sum"></div>
    <div id="rc-list"><div class="charging"><span></span></div></div>`;
  body.querySelectorAll('[data-per]').forEach(b => b.addEventListener('click', () => { PAY.period = b.dataset.per; route(true); }));
  const re = () => drawReceiptList();
  $('rf-from')?.addEventListener('change', e => { PAY.from = e.target.value; re(); });
  $('rf-to')?.addEventListener('change', e => { PAY.to = e.target.value; re(); });
  $('rf-method').addEventListener('change', e => { PAY.method = e.target.value; re(); });
  $('rf-sec')?.addEventListener('change', e => { PAY.sec = e.target.value; re(); });
  $('rf-staff')?.addEventListener('change', e => { PAY.staff = e.target.value; re(); });
  $('rf-q').addEventListener('input', debounce(e => { PAY.q = e.target.value.trim(); re(); }, 250));
  await drawReceiptList();
}

let RC_ROWS = [];
async function drawReceiptList() {
  const [a, b] = periodRange();
  const { rows } = await payLoad(dayStart(a), dayStart(b), { withExpenses: false });
  const q = PAY.q.toLowerCase().replace(/^s(?=\d)/, '');
  RC_ROWS = rows.filter(r => (!PAY.method || r.method === PAY.method) && (!PAY.sec || r.section === PAY.sec) && (!PAY.staff || r.by === PAY.staff)
    && (!q || String(r.no).toLowerCase().replace(/^s/, '') === q || (r.who || '').toLowerCase().includes(q) || (r.code || '').toLowerCase().includes(q)));
  const total = RC_ROWS.reduce((s, r) => s + r.amount, 0), byM = sumBy(RC_ROWS, 'method');
  $('rc-sum').innerHTML = RC_ROWS.length ? `<span class="fee-total">${RC_ROWS.length} receipt${RC_ROWS.length === 1 ? '' : 's'} · <b>${money(total)}</b></span>
    ${Object.entries(byM).map(([k, v]) => `<span>${METHOD_LABEL[k]} ${money(v)}</span>`).join('')}
    <button class="btn btn-ghost sm" id="rc-csv">Download (Excel)</button>` : '';
  $('rc-csv')?.addEventListener('click', () => downloadCSV(`receipts-${a}-to-${addDaysISO(b, -1)}.csv`,
    [['Receipt', 'Date', 'Time', 'Member / item', 'Code', 'Section', 'For', 'Method', 'Transaction ID', 'Verified', 'Amount', 'Taken by'],
     ...RC_ROWS.map(r => [r.no, new Date(r.at).toLocaleDateString('en-GB'), r.notime ? '' : tsTime(r.at), r.who, r.code || '', SECTION_LABEL[r.section] || '', r.what, METHOD_LABEL[r.method], r.ref || '', r.verified ? 'Yes' : '', r.amount, nameOf(r.by)])]));
  const box = $('rc-list');
  box.innerHTML = RC_ROWS.length ? receiptTable(RC_ROWS) : `<div class="empty-big"><strong>No receipts${PAY.q || PAY.method || PAY.sec || PAY.staff ? ' match' : ' in this period'}</strong></div>`;
  wireReceiptRows(box);
}

function receiptTable(list, { compact = false } = {}) {
  RC_ROWS = Array.from(new Map([...RC_ROWS, ...list].map(r => [r.t + r.id, r])).values());
  return `<div class="table-wrap"><table class="table rc-table ${compact ? 'compact' : ''}"><thead><tr><th>No.</th><th>Time</th><th>Member / item</th><th>For</th><th>Method</th><th class="num">Amount</th>${compact ? '' : '<th>Taken by</th>'}<th></th></tr></thead>
    <tbody>${list.map(r => `<tr>
      <td class="muted">${r.no}</td>
      <td>${compact ? rcClock(r) : rcWhen(r)}</td>
      <td><b>${esc(r.who)}</b>${r.code ? ` <span class="muted small">${memCode(r.code, r.member_id)}</span>` : ''}${r.section ? ` <span class="sec-dot sec-${r.section}" title="${SECTION_LABEL[r.section]}"></span>` : ''}</td>
      <td>${esc(r.what)}</td>
      <td>${METHOD_LABEL[r.method]}${isOnline(r.method) ? (r.verified ? ' <span class="pill pill-green" title="Verified">✓</span>' : ' <span class="pill" title="Not verified yet">?</span>') : ''}</td>
      <td class="num"><b>${money(r.amount)}</b></td>${compact ? '' : `<td>${esc(nameOf(r.by))}</td>`}
      <td class="rc-acts"><button class="btn btn-ghost sm" data-rc="${r.t}:${r.id}">Open</button></td>
    </tr>`).join('')}</tbody></table></div>`;
}
function wireReceiptRows(box) {
  box.querySelectorAll('[data-rc]').forEach(b => b.addEventListener('click', () => {
    const [t, id] = b.dataset.rc.split(':'); const r = RC_ROWS.find(x => x.t === t && x.id === id); if (r) openReceipt(r);
  }));
}

// One receipt: print, WhatsApp, add transaction ID, ask to cancel
async function openReceipt(r) {
  const body = openModal({ title: `Receipt ${r.no}`, body: '<div class="charging"><span></span></div>', onClose: () => { if (currentView === 'payments') route(true); } });
  let owed = null, plan = null;
  if (r.t === 'fee') {
    const { data: st } = await sb.from('member_status').select('total_owed, balance, plan_name, end_date').eq('member_id', r.member_id).maybeSingle();
    if (st) { owed = Math.max(Number(st.total_owed) || 0, Number(st.balance) || 0); plan = st; }
  }
  const { data: pend } = r.t === 'fee' ? await sb.from('payment_cancels').select('id, status, reason').eq('payment_id', r.id).eq('status', 'requested').maybeSingle() : { data: null };
  const canProof = isBossRole(ME.role) || (r.by === ME.user.id && Date.now() - new Date(r.at) < 3 * 864e5);
  const proofUrl = r.proof ? (await sb.storage.from('paper-forms').createSignedUrl(r.proof, 600)).data?.signedUrl : null;
  let text = `${ME.gym?.name || 'Giants Gym'} · Receipt ${r.no}\n${r.who}${r.code ? ' (' + r.code + ')' : ''}\n${r.what}${plan?.plan_name && r.t === 'fee' ? ' · ' + plan.plan_name : ''}\nPaid ${money(r.amount)} by ${METHOD_LABEL[r.method]} on ${rcWhen(r)}${owed ? `\nStill owed: ${money(owed)}` : ''}\nThank you! 💪\nTimings, WhatsApp & directions: ${new URL('gym.html', location.href).href.split('#')[0]}`;
  const num = r.phone ? waNumber(r.phone) : null;
  const rcLink = r.t === 'fee' && num && typeof receiptLink === 'function' ? await receiptLink(r.no) : null;
  if (rcLink) text = text.replace(/\nTimings, WhatsApp & directions: .*$/, `\nYour receipt: ${rcLink}`);
  setModal(`Receipt ${r.no}`, `
    <div class="receipt print-area" id="receipt">
      <div class="rc-head"><img src="assets/giants-gym-logo.jpg" alt=""><div><strong>${esc(ME.gym?.name || 'Giants Gym')}</strong><span>Payment receipt</span></div>
        <div class="rc-no">No. ${esc(r.no)}<span>${new Date(r.at).toLocaleDateString('en-GB')}${r.notime ? '' : ' ' + tsTime(r.at)}</span></div></div>
      <dl class="rc-rows">
        <div><dt>${r.t === 'fee' ? 'Member' : 'Item'}</dt><dd>${esc(r.who)} ${r.code ? `<span class="muted">${memCode(r.code, r.member_id)}</span>` : ''}</dd></div>
        ${r.section ? `<div><dt>Section</dt><dd>${SECTION_LABEL[r.section]}</dd></div>` : ''}
        <div><dt>For</dt><dd>${esc(r.what)}${r.t === 'fee' && plan?.plan_name ? ` · ${esc(plan.plan_name)}` : ''}</dd></div>
        <div><dt>Method</dt><dd>${METHOD_LABEL[r.method]}${r.ref ? ` · ${esc(r.ref)}` : ''}</dd></div>
        <div class="rc-total"><dt>Paid</dt><dd>${money(r.amount)}</dd></div>
        ${owed ? `<div class="rc-due"><dt>Still owed</dt><dd>${money(owed)}</dd></div>` : ''}
      </dl>
      ${typeof receiptQR === 'function' ? receiptQR() : ''}
      <p class="rc-foot">Received by ${esc(nameOf(r.by) === 'You' ? ME.name || '' : nameOf(r.by))} · Thank you for training with us</p>
    </div>
    ${pend ? `<p class="hint small no-print">A cancel request is waiting: “${esc(pend.reason)}”.</p>` : ''}
    ${isOnline(r.method) ? `<div class="no-print rc-online">
      <h3 class="sub-h">${METHOD_LABEL[r.method]} details</h3>
      ${r.verified ? `<p class="ok">✓ Verified ${tsShort(r.verified)}</p>` : '<p class="muted small">Not verified yet. The administrator ticks it once the money shows in the account.</p>'}
      ${proofUrl ? `<a href="${esc(proofUrl)}" target="_blank" rel="noopener"><img class="proof-img" src="${esc(proofUrl)}" alt="Payment screenshot"></a>` : ''}
      ${canProof ? `<div class="grid2"><label>Transaction ID<input id="rc-ref" value="${esc(r.ref || '')}" placeholder="e.g. 0123456789"></label>
        <label>Screenshot<input id="rc-proof" type="file" accept="image/*"></label></div>
        <div class="btn-row"><button class="btn btn-ghost sm" id="rc-save-ref">Save details</button>${isBossRole(ME.role) && !r.verified ? '<button class="btn btn-primary sm" id="rc-verify">Mark verified</button>' : ''}</div>` : ''}
    </div>` : ''}
    <div class="btn-row end no-print">
      ${r.t === 'fee' && !pend ? '<button class="btn btn-ghost danger" id="rc-cancel">Delete this payment…</button>' : ''}
      ${r.t === 'fee' && typeof canEditFee === 'function' && canEditFee() ? '<button class="btn btn-ghost" id="rc-edit">Edit receipt</button>' : ''}
      ${r.t === 'sale' && (ME.role === 'owner' || (r.by === ME.user.id && Date.now() - new Date(r.at) < 12 * 36e5)) ? '<button class="btn btn-ghost danger" id="rc-del">Delete</button>' : ''}
      ${num ? `<a class="btn wa" href="${esc(waHref(num, text))}" target="_blank" rel="noopener">Send on WhatsApp</a>` : ''}
      <button class="btn btn-ghost" onclick="window.print()">Print</button>
      <button class="btn btn-primary" data-close>Done</button>
    </div>`);
  const tbl = r.t === 'fee' ? 'payments' : 'sales';
  $('rc-save-ref')?.addEventListener('click', e => busy(e.currentTarget, 'Saving…', async () => {
    let path = null;
    const file = $('rc-proof').files[0];
    if (file) { path = await uploadPhoto(file, 'pay'); if (!path) return; }
    const ref = $('rc-ref').value.trim();
    const { error } = tbl === 'payments' ? await sb.rpc('set_payment_proof', { p_payment: r.id, p_ref: ref, p_proof: path })
      : await sb.from('sales').update({ txn_ref: ref || null, ...(path ? { proof_path: path } : {}) }).eq('id', r.id);
    if (error) return toast(isSetupErr(error) ? 'Run 015_payments.sql in Supabase first.' : errText(error), 'bad');
    r.ref = ref || r.ref; if (path) r.proof = path; toast('Saved', 'good'); openReceipt(r);
  }));
  $('rc-verify')?.addEventListener('click', e => busy(e.currentTarget, '…', async () => {
    const { error } = await sb.from(tbl).update({ verified_at: new Date().toISOString(), verified_by: ME.user.id }).eq('id', r.id);
    if (error) return toast(errText(error), 'bad');
    r.verified = new Date().toISOString(); toast('Verified ✓', 'good'); openReceipt(r); payBadges();
  }));
  $('rc-del')?.addEventListener('click', e => { if (!confirmInline(e.currentTarget, 'Tap again to delete')) return; busy(e.currentTarget, '…', async () => {
    const { error } = await sb.from('sales').delete().eq('id', r.id);
    if (error) return toast(errText(error), 'bad');
    toast('Deleted'); closeModal();
  }); });
  $('rc-cancel')?.addEventListener('click', () => cancelForm(r));
  $('rc-edit')?.addEventListener('click', e => busy(e.currentTarget, '…', async () => {
    const [m, pay, subs] = await Promise.all([sb.from('members').select('*').eq('id', r.member_id).single(),
      sb.from('payments').select('*').eq('id', r.id).single(),
      sb.from('subscriptions').select('*, plans(name, duration_days, duration_months)').eq('member_id', r.member_id).order('start_date', { ascending: false })]);
    if (m.error || pay.error) return toast(errText(m.error || pay.error), 'bad');
    editPayment(m.data, pay.data, subs.data || [], () => openReceipt(r));
  }));
}

function cancelForm(r) {
  const owner = ME.role === 'owner';
  const body = setModal(`Cancel receipt ${r.no}`, `
    <form id="cx-form" class="form" novalidate>
      <p>${esc(r.who)} · <b>${money(r.amount)}</b> · ${METHOD_LABEL[r.method]} · ${rcWhen(r)}</p>
      <p class="muted small">${owner ? 'The receipt will be cancelled and the amount will show as owed again. It stays in the Cancelled list.' : 'The administrator will be asked to approve. Until then the receipt stays as it is.'}</p>
      <label>Why is it wrong? *<input name="reason" maxlength="200" placeholder="e.g. Entered for the wrong member / typed 5000 instead of 500" required></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="cx-back">Back</button><button class="btn btn-primary" id="cx-save">${owner ? 'Cancel receipt' : 'Ask to cancel'}</button></div>
    </form>`);
  body.querySelector('#cx-back').addEventListener('click', () => openReceipt(r));
  body.querySelector('#cx-form').addEventListener('submit', async e => {
    e.preventDefault();
    const reason = e.target.elements.reason.value.trim(); if (!reason) return toast('Write the reason', 'bad');
    await busy($('cx-save'), '…', async () => {
      const { data, error } = await sb.rpc('request_cancel', { p_payment: r.id, p_reason: reason });
      if (error) return toast(isSetupErr(error) ? 'Run 015_payments.sql in Supabase first.' : errText(error), 'bad');
      toast(data.status === 'approved' ? 'Receipt cancelled' : 'Sent to the administrator to approve', 'good'); closeModal();
    });
  });
}

/* ======================= Online check ======================= */
async function payOnline(body) {
  const boss = isBossRole(ME.role);
  await staffNames().catch(() => {});
  const since = addDaysISO(todayISO(), -45);
  const { rows } = await payLoad(dayStart(since), dayEnd(todayISO()), { withExpenses: false });
  let list = rows.filter(r => isOnline(r.method));
  if (!boss) list = list.filter(r => r.by === ME.user.id || r.section === ME.section);
  const todo = list.filter(r => !r.verified), done = list.filter(r => r.verified);
  const show = PAY.onlineShow === 'done' ? done : todo;
  body.innerHTML = `
    <p class="muted">JazzCash, Easypaisa, bank and card payments from the last 45 days. Add the transaction ID or a screenshot${boss ? ', then tick <b>Verified</b> once you see the money in your account' : '; the administrator then checks it in the account'}.</p>
    <div class="seg"><button data-os="todo" aria-selected="${PAY.onlineShow !== 'done'}">To check (${todo.length})</button><button data-os="done" aria-selected="${PAY.onlineShow === 'done'}">Verified (${done.length})</button></div>
    ${PAY.onlineShow !== 'done' && todo.length ? `<p class="fee-sum"><span class="fee-total">${money(todo.reduce((s, r) => s + r.amount, 0))} not verified yet</span>${Object.entries(sumBy(todo, 'method')).map(([k, v]) => `<span>${METHOD_LABEL[k]} ${money(v)}</span>`).join('')}</p>` : ''}
    <div class="online-list">${show.length ? show.map(r => `
      <article class="online-card ${r.ref || r.proof ? '' : 'noref'}">
        <div><b>${money(r.amount)}</b> · ${METHOD_LABEL[r.method]} <span class="muted small">· receipt ${r.no}</span><br>
          <span>${esc(r.who)}</span> <span class="muted small">${rcWhen(r)} · by ${esc(nameOf(r.by))}</span><br>
          ${r.ref ? `<span class="small">Transaction ID: <b>${esc(r.ref)}</b></span>` : '<span class="small due">No transaction ID</span>'}${r.proof ? ' <span class="small">· screenshot ✓</span>' : ''}
          ${r.verified ? `<br><span class="small ok">✓ Verified ${tsShort(r.verified)}</span>` : ''}</div>
        <div class="btn-row"><button class="btn btn-ghost sm" data-rc="${r.t}:${r.id}">${r.ref || !boss ? 'Open' : 'Add details'}</button>
          ${boss && !r.verified ? `<button class="btn btn-primary sm" data-ver="${r.t}:${r.id}">Verified ✓</button>` : ''}</div>
      </article>`).join('') : `<div class="empty-big"><strong>${PAY.onlineShow === 'done' ? 'Nothing verified yet' : 'All online payments are checked'}</strong></div>`}</div>`;
  RC_ROWS = list;
  body.querySelectorAll('[data-os]').forEach(b => b.addEventListener('click', () => { PAY.onlineShow = b.dataset.os; route(true); }));
  wireReceiptRows(body);
  body.querySelectorAll('[data-ver]').forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const [t, id] = b.dataset.ver.split(':');
    const { error } = await sb.from(t === 'fee' ? 'payments' : 'sales').update({ verified_at: new Date().toISOString(), verified_by: ME.user.id }).eq('id', id);
    if (error) return toast(isSetupErr(error) ? 'Run 015_payments.sql in Supabase first.' : errText(error), 'bad');
    b.closest('.online-card').classList.add('gone'); setTimeout(() => route(true), 250);
  })));
}

/* ======================= Cancelled receipts ======================= */
async function payCancels(body) {
  const boss = isBossRole(ME.role);
  await staffNames().catch(() => {});
  const { data, error } = await sb.from('payment_cancels').select('*').order('requested_at', { ascending: false }).limit(100);
  if (error) { body.innerHTML = isSetupErr(error) ? PAY_SETUP : `<p class="error">${esc(errText(error))}</p>`; return; }
  const waiting = data.filter(c => c.status === 'requested'), done = data.filter(c => c.status !== 'requested');
  const canDecide = c => ME.role === 'owner' || (ME.role === 'manager' && c.requested_by !== ME.user.id);
  const card = c => `<article class="cx-card ${c.status}">
    <div class="cx-top"><b>Receipt ${c.receipt_no} · ${money(c.amount)}</b><span class="pill ${c.status === 'approved' ? 'pill-red' : c.status === 'declined' ? '' : 'pill-yellow'}">${{ requested: 'Waiting', approved: 'Cancelled', declined: 'Kept' }[c.status]}</span></div>
    <p>${esc(c.member_name || '')}${c.section ? ` · ${SECTION_LABEL[c.section]}` : ''} · ${METHOD_LABEL[c.method] || ''} · paid ${c.paid_at ? tsShort(c.paid_at) : ''}</p>
    <p class="cx-reason">“${esc(c.reason)}” <span class="muted small">— ${esc(nameOf(c.requested_by))}, ${tsShort(c.requested_at)}</span></p>
    ${c.decided_at ? `<p class="muted small">${c.status === 'approved' ? 'Cancelled' : 'Kept'} by ${esc(nameOf(c.decided_by))}, ${tsShort(c.decided_at)}${c.decision_note ? ` · ${esc(c.decision_note)}` : ''}</p>` : ''}
    ${c.status === 'requested' && boss && canDecide(c) ? `<div class="btn-row"><input class="cx-note" data-note="${c.id}" placeholder="Note (optional)"><button class="btn btn-ghost sm" data-dec="${c.id}:0">Keep receipt</button><button class="btn btn-primary sm danger-fill" data-dec="${c.id}:1">Approve cancel</button></div>`
      : c.status === 'requested' && boss ? '<p class="muted small">You asked for this one, so the administrator decides it.</p>' : ''}
  </article>`;
  body.innerHTML = `
    <p class="muted">A wrong receipt is never deleted quietly: someone asks with a reason, ${boss ? 'you approve' : 'the administrator approves'}, and it stays listed here. Open a receipt from <b>Receipts</b> to ask.</p>
    <h3 class="sub-h">Waiting (${waiting.length})</h3>
    ${waiting.length ? `<div class="cx-list">${waiting.map(card).join('')}</div>` : '<p class="empty">Nothing waiting.</p>'}
    <h3 class="sub-h">History</h3>
    ${done.length ? `<div class="cx-list">${done.map(card).join('')}</div>` : '<p class="empty">No cancelled receipts.</p>'}`;
  body.querySelectorAll('[data-dec]').forEach(b => b.addEventListener('click', () => {
    const [id, ok] = b.dataset.dec.split(':');
    if (ok === '1' && !confirmInline(b, 'Tap again to cancel it')) return;
    busy(b, '…', async () => {
      const { error } = await sb.rpc('decide_cancel', { p_id: id, p_approve: ok === '1', p_note: body.querySelector(`[data-note="${id}"]`)?.value || null });
      if (error) return toast(errText(error), 'bad');
      toast(ok === '1' ? 'Receipt cancelled. The amount shows as owed again.' : 'Receipt kept', 'good'); route(true);
    });
  }));
}

/* ======================= Other income ======================= */
async function payIncome(body) {
  const boss = isBossRole(ME.role);
  await staffNames().catch(() => {});
  const from = monthStart();
  const { data, error } = await sb.from('sales').select('*').gte('sold_at', dayStart(from)).order('sold_at', { ascending: false });
  if (error) { body.innerHTML = isSetupErr(error) ? PAY_SETUP : `<p class="error">${esc(errText(error))}</p>`; return; }
  const total = data.reduce((s, r) => s + Number(r.amount), 0), byK = sumBy(data, 'kind', r => Number(r.amount));
  body.innerHTML = `
    <div class="pay-grid">
      <section class="panel">
        <h2>Add other income</h2>
        <form id="inc-form" class="form" novalidate autocomplete="off">
          <div class="chips tight" role="radiogroup" aria-label="Type">${Object.entries(SALE_KINDS).filter(([k]) => !['member_plus', 'shop', 'online_coaching'].includes(k)).map(([k, l], i) => `<label class="chip"><input type="radio" name="kind" value="${k}" ${i === 0 ? 'checked' : ''}>${l}</label>`).join('')}</div>
          <label>Details <span class="muted small">(who / what)</span><input name="desc" maxlength="120" placeholder="e.g. PT with Coach Ali · Usman Tariq, 12 sessions"></label>
          <div class="grid2">
            <label>Amount *<input name="amount" type="number" min="1" step="1" inputmode="numeric"></label>
            ${boss ? `<label>Section<select name="section"><option value="">Both / none</option><option value="gents">Gents</option><option value="ladies">Ladies</option></select></label>` : '<span></span>'}
          </div>
          <div><span class="lbl">Method</span><div class="chips tight">${['cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card'].map((m, i) => `<label class="chip"><input type="radio" name="method" value="${m}" ${i === 0 ? 'checked' : ''}>${METHOD_LABEL[m]}</label>`).join('')}</div></div>
          <label class="inc-ref" hidden>Transaction ID<input name="ref" maxlength="60"></label>
          ${recvByHTML()}
          <div class="btn-row end"><button class="btn btn-primary" id="inc-save">Save &amp; get receipt</button></div>
        </form>
      </section>
      <section class="panel">
        <h2>This month</h2>
        <p class="big-num">${money(total)}</p>
        ${Object.keys(byK).length ? hbarsPay(Object.entries(byK).map(([k, v]) => [SALE_KINDS[k], v, 'k:' + k]), total) : '<p class="empty">Nothing yet this month.</p>'}
      </section>
    </div>
    <section class="panel"><h2>Recent</h2>
      ${data.length ? receiptTable(data.slice(0, 40).map(s => ({ t: 'sale', id: s.id, no: 'S' + s.receipt_no, at: s.sold_at, amount: Number(s.amount), method: s.method, by: s.received_by,
        who: s.description || SALE_KINDS[s.kind], section: s.section, what: SALE_KINDS[s.kind], ref: s.txn_ref, proof: s.proof_path, verified: s.verified_at, raw: s }))) : '<p class="empty">No other income recorded this month.</p>'}
    </section>`;
  const saleRow = s => ({ t: 'sale', id: s.id, no: 'S' + s.receipt_no, at: s.sold_at, amount: Number(s.amount), method: s.method, by: s.received_by,
    who: s.description || SALE_KINDS[s.kind], section: s.section, what: SALE_KINDS[s.kind], ref: s.txn_ref, proof: s.proof_path, verified: s.verified_at, raw: s });
  PAY_DRILL = {}; Object.keys(byK).forEach(k => { PAY_DRILL['k:' + k] = { title: `${SALE_KINDS[k]} this month`, rows: data.filter(x => x.kind === k).map(saleRow) }; });
  wireDrills(body);
  const f = $('inc-form');
  f.querySelectorAll('[name=method]').forEach(r => r.addEventListener('change', () => { f.querySelector('.inc-ref').hidden = f.method.value === 'cash'; }));
  wireReceiptRows(body);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const amt = Number(f.amount.value || 0); if (amt <= 0) return toast('Enter the amount', 'bad');
    await busy($('inc-save'), 'Saving…', async () => {
      const { data: s, error } = await sb.from('sales').insert({ kind: f.kind.value, description: f.desc.value.trim() || null, amount: amt, method: f.method.value,
        section: boss ? (f.section.value || null) : (ME.section || null), txn_ref: f.ref.value.trim() || null, received_by: ME.user.id }).select().single();
      if (error) return toast(errText(error), 'bad');
      if (recvChosen(f) !== ME.user.id) { await sb.from('sales').update({ received_by: recvChosen(f) }).eq('id', s.id); s.received_by = recvChosen(f); }
      toast(`Saved · receipt S${s.receipt_no}`, 'good');
      openReceipt({ t: 'sale', id: s.id, no: 'S' + s.receipt_no, at: s.sold_at, amount: Number(s.amount), method: s.method, by: s.received_by,
        who: s.description || SALE_KINDS[s.kind], section: s.section, what: SALE_KINDS[s.kind], ref: s.txn_ref, raw: s });
    });
  });
}

/* ======================= Expenses ======================= */
async function payExpenses(body) {
  const boss = isBossRole(ME.role);
  await staffNames().catch(() => {});
  const from = monthStart();
  // Receptionists see only the expenses they entered; managers and the administrator see everyone's
  let q = sb.from('expenses').select('*').gte('spent_on', addDaysISO(from, -31));
  if (!boss) q = q.eq('created_by', ME.user.id);
  const { data, error } = await q.order('spent_on', { ascending: false }).order('created_at', { ascending: false });
  if (error) { body.innerHTML = isSetupErr(error) ? PAY_SETUP : `<p class="error">${esc(errText(error))}</p>`; return; }
  const month = data.filter(x => x.spent_on >= from), total = month.reduce((s, x) => s + Number(x.amount), 0);
  const byC = sumBy(month, 'category', x => Number(x.amount));
  body.innerHTML = `
    <div class="pay-grid">
      <section class="panel">
        <h2>Add an expense</h2>
        <form id="exp-form" class="form" novalidate autocomplete="off">
          <div class="chips tight" role="radiogroup" aria-label="Category">${Object.entries(EXP_CATS).map(([k, l]) => `<label class="chip"><input type="radio" name="cat" value="${k}" ${k === 'cleaning' ? 'checked' : ''}>${l}</label>`).join('')}</div>
          <div class="grid2">
            <label>Amount *<input name="amount" type="number" min="1" step="1" inputmode="numeric"></label>
            <label>Date<input name="on" type="date" value="${todayISO()}" max="${todayISO()}"></label>
          </div>
          <div><span class="lbl">Paid from</span><div class="seg" role="radiogroup"><button type="button" data-from="drawer" aria-selected="true">Desk cash drawer</button><button type="button" data-from="other" aria-selected="false">${boss ? 'Owner / bank' : 'Not from the drawer'}</button></div></div>
          <label>Note<input name="note" maxlength="160" placeholder="e.g. Phenyl and mops / LESCO bill November"></label>
          <label>Photo of the bill <span class="muted small">(optional)</span><input name="bill" type="file" accept="image/*"></label>
          <p class="muted small">Salaries are counted from Staff → Attendance &amp; pay, so don’t add them here.</p>
          <div class="btn-row end"><button class="btn btn-primary" id="exp-save">Save expense</button></div>
        </form>
      </section>
      <section class="panel">
        <h2>${boss ? 'This month' : 'My expenses this month'}</h2>
        <p class="big-num due">${money(total)}</p>
        ${Object.keys(byC).length ? hbarsPay(Object.entries(byC).map(([k, v]) => [EXP_CATS[k] || k, v, 'c:' + k]), total) : '<p class="empty">No expenses yet this month.</p>'}
      </section>
    </div>
    <section class="panel"><h2>${boss ? 'Recent expenses' : 'Expenses I added'}</h2>
      ${data.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Paid from</th>${boss ? '<th>Added by</th>' : ''}<th class="num">Amount</th><th></th></tr></thead><tbody>
        ${data.slice(0, 60).map(x => `<tr><td>${fmtDay(x.spent_on)}</td><td>${EXP_CATS[x.category] || x.category}</td><td>${esc(x.note || '')}${x.bill_path ? ` <button class="link-btn" data-bill="${esc(x.bill_path)}">bill</button>` : ''}</td>
          <td>${x.from_drawer ? 'Desk cash' : (boss ? 'Owner / bank' : 'Other')}</td>${boss ? `<td>${esc(nameOf(x.created_by))}</td>` : ''}<td class="num"><b>${money(x.amount)}</b></td>
          <td>${ME.role === 'owner' || (x.created_by === ME.user.id && Date.now() - new Date(x.created_at) < 12 * 36e5) ? `<button class="btn btn-ghost sm danger" data-del="${x.id}">Delete</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="empty">Nothing yet.</p>'}
    </section>`;
  PAY_DRILL = {}; Object.keys(byC).forEach(k => { PAY_DRILL['c:' + k] = { title: `${EXP_CATS[k] || k} this month`, exps: month.filter(x => x.category === k) }; });
  wireDrills(body);
  const f = $('exp-form'); let drawer = true;
  f.querySelectorAll('[data-from]').forEach(b => b.addEventListener('click', () => { drawer = b.dataset.from === 'drawer'; f.querySelectorAll('[data-from]').forEach(x => x.setAttribute('aria-selected', x === b)); }));
  body.querySelectorAll('[data-bill]').forEach(b => b.addEventListener('click', async () => {
    const { data: u } = await sb.storage.from('paper-forms').createSignedUrl(b.dataset.bill, 600); if (u?.signedUrl) window.open(u.signedUrl, '_blank');
  }));
  body.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { if (!confirmInline(b, 'Tap again')) return; busy(b, '…', async () => {
    const { error } = await sb.from('expenses').delete().eq('id', b.dataset.del);
    if (error) return toast(errText(error), 'bad'); toast('Expense deleted'); route(true);
  }); }));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const amt = Number(f.amount.value || 0); if (amt <= 0) return toast('Enter the amount', 'bad');
    if (f.cat.value === 'other' && !f.note.value.trim()) return toast('Write what it was for', 'bad');
    await busy($('exp-save'), 'Saving…', async () => {
      let bill = null; if (f.bill.files[0]) { bill = await uploadPhoto(f.bill.files[0], 'bills'); if (!bill) return; }
      const { error } = await sb.from('expenses').insert({ category: f.cat.value, amount: amt, spent_on: f.on.value || todayISO(), from_drawer: drawer, method: 'cash',
        note: f.note.value.trim() || null, bill_path: bill, section: ME.section || null, created_by: ME.user.id });
      if (error) return toast(errText(error), 'bad');
      toast(`Expense saved · ${money(amt)}`, 'good'); route(true);
    });
  });
}

/* ======================= Monthly statement ======================= */
async function payStatement(body) {
  const owner = ME.role === 'owner';
  PAY.month = PAY.month || todayISO().slice(0, 7);
  const from = PAY.month + '-01', to = monthStart(addDaysISO(from, 32));
  const [{ rows }, exps, cancels, payroll] = await Promise.all([
    payLoad(dayStart(from), dayStart(to), { withExpenses: false }),
    sb.from('expenses').select('*').gte('spent_on', from).lt('spent_on', to),
    sb.from('payment_cancels').select('amount, status').eq('status', 'approved').gte('decided_at', dayStart(from)).lt('decided_at', dayStart(to)),
    owner ? sb.from('staff_pay').select('monthly_salary') : { data: null },
  ]);
  const fees = rows.filter(r => r.t === 'fee'), sales = rows.filter(r => r.t === 'sale'), ex = exps.data || [];
  const feeTot = fees.reduce((s, r) => s + r.amount, 0), saleTot = sales.reduce((s, r) => s + r.amount, 0), income = feeTot + saleTot;
  const expTot = ex.reduce((s, x) => s + Number(x.amount), 0);
  const salaries = owner && payroll.data ? payroll.data.reduce((s, x) => s + Number(x.monthly_salary || 0), 0) : null;
  const profit = income - expTot - (salaries || 0);
  const byFor = sumBy(fees, 'what'), byKind = sumBy(sales, 'what'), byMethod = sumBy(rows, 'method'), bySec = sumBy(fees, r => r.section || 'none');
  const byCat = sumBy(ex, 'category', x => Number(x.amount));
  const line = (l, v, cls = '') => `<div class="st-row ${cls}"><span>${l}</span><b>${money(v)}</b></div>`;
  const months = [...Array(12)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return d.toLocaleDateString('en-CA').slice(0, 7); });
  const mName = m => new Date(m + '-01T00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  body.innerHTML = `
    <div class="st-head no-print">
      <label>Month<select id="st-month">${months.map(m => `<option value="${m}" ${m === PAY.month ? 'selected' : ''}>${mName(m)}</option>`).join('')}</select></label>
      <div class="btn-row"><button class="btn btn-ghost" id="st-csv">Download (Excel)</button><button class="btn btn-primary" onclick="window.print()">Print</button></div>
    </div>
    <div class="statement print-area">
      <div class="rc-head"><img src="assets/giants-gym-logo.jpg" alt=""><div><strong>${esc(ME.gym?.name || 'Giants Gym')}</strong><span>Monthly statement · ${mName(PAY.month)}</span></div>
        <div class="rc-no">${PAY.month === todayISO().slice(0, 7) ? 'So far this month' : ''}<span>Printed ${new Date().toLocaleDateString('en-GB')}</span></div></div>
      <div class="st-grid">
        <section><h3>Income</h3>
          ${Object.entries(byFor).map(([k, v]) => line(`Membership fees · ${k}`, v)).join('') || line('Membership fees', 0)}
          ${Object.entries(byKind).map(([k, v]) => line(k, v)).join('')}
          ${line('Total income', income, 'st-total')}
          <p class="st-sub">By method: ${Object.entries(byMethod).map(([k, v]) => `${METHOD_LABEL[k]} ${money(v)}`).join(' · ') || '–'}</p>
          <p class="st-sub">By section: ${['gents', 'ladies'].filter(s => bySec[s]).map(s => `${SECTION_LABEL[s]} ${money(bySec[s])}`).join(' · ') || '–'}</p>
          ${(cancels.data || []).length ? `<p class="st-sub">${cancels.data.length} receipt${cancels.data.length === 1 ? '' : 's'} cancelled (${money(cancels.data.reduce((s, c) => s + Number(c.amount), 0))}), not counted above.</p>` : ''}
        </section>
        <section><h3>Spending</h3>
          ${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => line(EXP_CATS[k] || k, v)).join('') || '<p class="muted small">No expenses entered.</p>'}
          ${salaries != null ? line('Salaries (monthly pay set in Staff)', salaries) : '<p class="muted small">Salaries: only the administrator sees these.</p>'}
          ${line('Total spending', expTot + (salaries || 0), 'st-total')}
        </section>
      </div>
      <div class="st-profit ${profit < 0 ? 'neg' : ''}"><span>${profit < 0 ? 'Loss' : 'Profit'}${salaries == null ? ' before salaries' : ''}</span><b>${money(Math.abs(profit))}</b></div>
      <p class="st-sub">Income is money actually received in the month. Fees still owed by members are not included until they are paid.</p>
    </div>`;
  $('st-month').addEventListener('change', e => { PAY.month = e.target.value; route(true); });
  $('st-csv').addEventListener('click', () => downloadCSV(`statement-${PAY.month}.csv`, [
    ['Giants Gym statement', mName(PAY.month)], [],
    ['Income', 'Amount'], ...Object.entries(byFor).map(([k, v]) => ['Membership fees · ' + k, v]), ...Object.entries(byKind).map(([k, v]) => [k, v]), ['Total income', income], [],
    ['Spending', 'Amount'], ...Object.entries(byCat).map(([k, v]) => [EXP_CATS[k] || k, v]), ...(salaries != null ? [['Salaries', salaries]] : []), ['Total spending', expTot + (salaries || 0)], [],
    [profit < 0 ? 'Loss' : 'Profit', Math.abs(profit)], [],
    ['Receipts'], ['Receipt', 'Date', 'Member / item', 'For', 'Method', 'Amount', 'Taken by'],
    ...rows.map(r => [r.no, new Date(r.at).toLocaleDateString('en-GB'), r.who, r.what, METHOD_LABEL[r.method], r.amount, nameOf(r.by)]), [],
    ['Expenses'], ['Date', 'Category', 'Note', 'Amount'], ...ex.map(x => [x.spent_on, EXP_CATS[x.category] || x.category, x.note || '', Number(x.amount)]),
  ]));
}

/* ---------- helpers ---------- */
function downloadCSV(name, rows) {
  const csv = '﻿' + rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: name });
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
async function uploadPhoto(file, folder) {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file isn’t a photo.')); i.src = url; });
    const s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); URL.revokeObjectURL(url);
    const path = `${ME.gym.id}/${folder}/${crypto.randomUUID ? crypto.randomUUID() : Date.now()}.jpg`;
    const { error } = await sb.storage.from('paper-forms').upload(path, blob, { contentType: 'image/jpeg' });
    if (error) { toast('Photo didn’t upload: ' + errText(error), 'bad'); return null; }
    return path;
  } catch (e) { toast(errText(e), 'bad'); return null; }
}

/* ======================= Day pass (quick sale from the big yellow button) ======================= */
// Gents and Ladies each have their own day pass price (026_day_pass_sections.sql).
// Receptionists sell for their own section; the administrator / manager pick one (remembered).
function dayPassPrice(sec = dayPassSec()) {
  const g = ME.gymRow || {};
  const v = sec === 'ladies' && g.day_pass_price_ladies != null ? g.day_pass_price_ladies : g.day_pass_price;
  return Number(v || 0);
}
// the day pass prices for a section: Regular first, then the other prices set in Plans & Fees
function dayPassTypes(sec = dayPassSec()) {
  const reg = dayPassPrice(sec), more = (ME.gymRow?.day_pass_types || []).filter(t => t && t.price > 0 && (t.section === 'both' || t.section === sec));
  return [...(reg || !more.length ? [{ id: 'regular', name: 'Regular', price: reg }] : []), ...more];
}
function dayPassSec() {
  if (!isBossRole(ME.role)) return ME.section === 'ladies' ? 'ladies' : 'gents';
  // On the Members page it follows the Gents / Ladies tab
  if (typeof currentView !== 'undefined' && currentView === 'members' && typeof MEM !== 'undefined' && MEM.section) return MEM.section;
  try { const v = localStorage.getItem('gg-dp-sec'); if (v === 'gents' || v === 'ladies') return v; } catch (_) {}
  return (typeof MEM !== 'undefined' && MEM.section) || 'gents';
}
function setDayPassSec(sec) { try { localStorage.setItem('gg-dp-sec', sec); } catch (_) {} }
function dayPassBtn(extra = '', sec = dayPassSec()) {
  const price = dayPassPrice(sec), boss = isBossRole(ME.role);
  return `<button type="button" class="btn daypass-btn ${extra}" data-daypass>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a3 3 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a3 3 0 0 0 0-6Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M14 5v14" stroke="currentColor" stroke-width="2" stroke-dasharray="2 2.5"/></svg>
    <span>Day pass${boss || extra.includes('static') ? `<small class="dp-sec">${SECTION_LABEL[sec]}</small>` : ''}${price ? ` <b>${money(price)}</b>` : ''}</span></button>`;
}
function redrawDayPassBtns() {
  document.querySelectorAll('[data-daypass]').forEach(b => {
    const extra = [...b.classList].filter(c => !['btn', 'daypass-btn'].includes(c)).join(' ');
    b.outerHTML = dayPassBtn(extra);
  });
}
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-daypass]')) return;
  // fetch the current prices first, so a price changed on another login shows straight away
  const { data } = await sb.from('gyms').select('*').eq('id', ME.gym.id).maybeSingle().then(r => r, () => ({}));
  if (data) {
    const changed = data.day_pass_price !== ME.gymRow?.day_pass_price || data.day_pass_price_ladies !== ME.gymRow?.day_pass_price_ladies;
    ['day_pass_price', 'day_pass_price_ladies', 'day_pass_types'].forEach(k => { if (k in data) ME.gymRow[k] = data[k]; });
    if (changed) redrawDayPassBtns();
  }
  openDayPass();
});

function openDayPass() {
  const boss = isBossRole(ME.role);
  let sec = dayPassSec(), types = dayPassTypes(sec), type = types[0], price = type.price;
  const body = openModal({ title: 'Day pass', body: `
    <form id="dp-form" class="form daypass-form" novalidate autocomplete="off">
      <div class="dp-head">
        <div class="dp-ticket">${dayPassBtn('static', sec).replace('data-daypass', '')}</div>
        <p class="muted small">For a visitor training just for today. Saved in Payments → Other income${price ? '' : boss ? '. Set the usual price in Plans & Fees' : ''}.</p>
      </div>
      ${boss ? `<div class="seg dp-seg" role="radiogroup" aria-label="Section">${['gents', 'ladies'].map(s2 => `<label><input type="radio" name="sec" value="${s2}" ${s2 === sec ? 'checked' : ''}><span>${SECTION_LABEL[s2]} <small>${dayPassPrice(s2) ? money(dayPassPrice(s2)) : 'no price'}</small></span></label>`).join('')}</div>`
        : `<input type="hidden" name="sec" value="${sec}">`}
      <div class="dp-typebox"${types.length > 1 ? '' : ' hidden'}><span class="lbl">Day pass</span><div class="chips tight dp-type-chips" role="radiogroup" aria-label="Day pass price">${dpTypeChips(types, type.id)}</div></div>
      <div class="grid2">
        <label>Visitor’s name<input name="name" maxlength="80" placeholder="e.g. Ali Raza"></label>
        <label>Phone <span class="muted small">(for a WhatsApp receipt)</span><input name="phone" type="tel" maxlength="20" placeholder="0300 1234567"></label>
      </div>
      <div class="grid2">
        ${boss ? '' : `<div><span class="lbl">Section</span><p style="margin:.3rem 0">${SECTION_LABEL[sec]}</p></div>`}
        <div><span class="lbl">How many people</span><div class="qty"><button type="button" data-q="-1" aria-label="Fewer">−</button><input name="qty" type="number" min="1" max="20" value="1" inputmode="numeric"><button type="button" data-q="1" aria-label="More">+</button></div></div>
      </div>
      <label>Amount *<input name="amount" type="number" min="1" step="1" inputmode="numeric" value="${price || ''}" ${!boss && price ? 'readonly' : ''}>
        <span class="muted small dp-per" ${!boss && price ? '' : 'hidden'}>${money(price)} per person (set by the administrator)</span></label>
      <div><span class="lbl">Method</span><div class="chips tight">${['cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card'].map((m, i) => `<label class="chip"><input type="radio" name="method" value="${m}" ${i === 0 ? 'checked' : ''}>${METHOD_LABEL[m]}</label>`).join('')}</div></div>
      <label class="dp-ref" hidden>Transaction ID<input name="ref" maxlength="60"></label>
      ${recvByHTML()}
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="dp-save">Save day pass</button></div>
    </form>` });
  const f = body.querySelector('#dp-form');
  const setQty = q => { q = Math.max(1, Math.min(20, q || 1)); f.qty.value = q; if (price) f.amount.value = price * q; };
  // a day pass type is picked: its price fills in (fixed for receptionists)
  const pickType = id => {
    type = types.find(t => t.id === id) || types[0]; price = type.price;
    f.querySelectorAll('.dp-type-chips input').forEach(i => { i.checked = i.value === type.id; });
    f.amount.readOnly = !boss && !!price;
    const per = f.querySelector('.dp-per'); per.hidden = boss || !price; per.textContent = `${money(price)} per person (set by the administrator)`;
    if (price) setQty(Number(f.qty.value)); else f.amount.value = '';
    const tb = f.querySelector('.dp-ticket b'); if (tb && price) tb.textContent = money(price);
  };
  const wireTypes = () => f.querySelectorAll('.dp-type-chips input').forEach(i => i.addEventListener('change', () => pickType(i.value)));
  wireTypes();
  // Administrator / manager: switch between Gents and Ladies
  f.querySelectorAll('.dp-seg input').forEach(r => r.addEventListener('change', () => {
    sec = r.value; setDayPassSec(sec); types = dayPassTypes(sec);
    f.querySelector('.dp-ticket').innerHTML = dayPassBtn('static', sec).replace('data-daypass', '');
    f.querySelector('.dp-typebox').hidden = types.length < 2;
    f.querySelector('.dp-type-chips').innerHTML = dpTypeChips(types, types[0].id); wireTypes();
    pickType(types[0].id);
    redrawDayPassBtns();
  }));
  body.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => setQty(Number(f.qty.value) + Number(b.dataset.q))));
  f.qty.addEventListener('input', () => setQty(Number(f.qty.value)));
  f.querySelectorAll('[name=method]').forEach(r => r.addEventListener('change', () => { f.querySelector('.dp-ref').hidden = f.method.value === 'cash'; }));
  f.name.addEventListener('blur', () => { f.name.value = titleCase(f.name.value.trim()); });
  f.name.focus();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const amt = Number(f.amount.value || 0), qty = Number(f.qty.value || 1), name = f.name.value.trim(), phone = f.phone.value.trim();
    if (amt <= 0) return toast('Enter the amount', 'bad');
    await busy($('dp-save'), 'Saving…', async () => {
      const row = { kind: 'day_pass', description: `Day pass${type && type.id !== 'regular' ? ` (${type.name})` : ''}${qty > 1 ? ' ×' + qty : ''}${name ? ' · ' + name : ''}`, amount: amt, method: f.method.value,
        section: sec, txn_ref: f.ref.value.trim() || null, received_by: ME.user.id, visitor_name: name || null, visitor_phone: phone || null };
      let { data: s, error } = await sb.from('sales').insert(row).select().single();
      if (error && /visitor_/i.test(error.message)) { delete row.visitor_name; delete row.visitor_phone; ({ data: s, error } = await sb.from('sales').insert(row).select().single()); }
      if (error) return toast(isSetupErr(error) ? 'Run 015_payments.sql in Supabase first.' : errText(error), 'bad');
      if (recvChosen(f) !== ME.user.id) { await sb.from('sales').update({ received_by: recvChosen(f) }).eq('id', s.id); s.received_by = recvChosen(f); }
      toast(`Day pass saved · receipt S${s.receipt_no}`, 'good');
      openReceipt({ t: 'sale', id: s.id, no: 'S' + s.receipt_no, at: s.sold_at, amount: Number(s.amount), method: s.method, by: s.received_by,
        who: s.description, section: s.section, what: SALE_KINDS.day_pass, ref: s.txn_ref, phone: phone || null, raw: s });
      refreshDayPassCount();
    });
  });
}

function dpTypeChips(types, on) {
  return types.map(t => `<label class="chip dp-tchip"><input type="radio" name="dptype" value="${esc(t.id)}" ${t.id === on ? 'checked' : ''}>${esc(t.name)}${t.price ? ` <b>${money(t.price)}</b>` : ''}</label>`).join('');
}

// "3 sold today" under the dashboard button
async function refreshDayPassCount() {
  const el = $('dp-today'); if (!el) return;
  let q = sb.from('sales').select('amount, description, section').eq('kind', 'day_pass').gte('sold_at', dayStart(todayISO()));
  if (!isBossRole(ME.role)) q = q.eq('received_by', ME.user.id);
  const { data, error } = await q;
  if (error) { el.textContent = ''; return; }
  const cnt = list => list.reduce((t, x) => t + (Number((x.description || '').match(/×(\d+)/)?.[1]) || 1), 0);
  const n = cnt(data);
  const split = isBossRole(ME.role) && n ? ` (Gents ${cnt(data.filter(x => x.section !== 'ladies'))} · Ladies ${cnt(data.filter(x => x.section === 'ladies'))})` : '';
  el.textContent = n ? `${n} day pass${n === 1 ? '' : 'es'} today${split} · ${money(data.reduce((t, x) => t + Number(x.amount), 0))}` : 'None sold today yet';
}
