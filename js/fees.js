// Fees Due: who has a fee coming up or overdue, and reminding them on WhatsApp
// (the gym version of the clinic's Follow-ups tab)
const FEES = { tab: null, q: '', sec: '', rows: [], plans: [], rem: {}, ok: true, tasks: {}, taskOk: true, hidden: {}, hideOk: false, showHidden: false };

const FEE_TABS = [
  ['overdue', 'Overdue', 'Membership ended, not renewed yet (last 60 days)'],
  ['today', 'Due today', 'Membership ends today'],
  ['week', 'Next 7 days', 'Membership ends in the next 7 days'],
  ['month', '8–30 days', 'Membership ends in 8 to 30 days'],
  ['balance', 'Unpaid balance', 'Paid part of the fee; the rest is still owed'],
];

function feeGroup(m, t) {
  if (!m.end_date || m.status === 'pending' || m.status === 'rejected') return null;
  const d = m.days_left;
  if (d < 0 && d >= -60) return 'overdue';
  if (d === 0) return 'today';
  if (d >= 1 && d <= 7) return 'week';
  if (d >= 8 && d <= 30) return 'month';
  return null;
}
// what this member should pay: the renewal fee of their plan, plus anything still owed
function planPrice(m) {
  const p = FEES.plans.find(x => x.name === m.plan_name && (!x.section || !m.section || x.section === m.section)) || FEES.plans.find(x => x.name === m.plan_name);
  return p ? Number(p.price) : 0;
}
const feeOwed = m => Math.max(Number(m.total_owed) || 0, Number(m.balance) || 0);
function feeAmount(m, tab) {
  const bal = feeOwed(m);
  return tab === 'balance' ? bal : planPrice(m) + bal;
}

VIEWS.fees = {
  title: 'Fees Due',
  async render(el) {
    const boss = isBossRole(ME.role);
    el.innerHTML = `
      <div class="fees-page">
        <div class="fees-head">
          <p class="muted">Members whose fee is coming up or overdue. Send a WhatsApp reminder, note a call, or renew right here.</p>
          <div class="fees-tools">
            ${boss ? `<div class="seg" role="tablist" aria-label="Section"><button data-fsec="" aria-selected="${!FEES.sec}">Both</button><button data-fsec="gents" aria-selected="${FEES.sec === 'gents'}">Gents</button><button data-fsec="ladies" aria-selected="${FEES.sec === 'ladies'}">Ladies</button></div>` : ''}
            <input type="search" id="fee-q" placeholder="Search name, code or phone" value="${esc(FEES.q)}" aria-label="Search">
          </div>
        </div>
        <div class="fee-tabs" id="fee-tabs" role="tablist"></div>
        <div id="fee-sum" class="fee-sum"></div>
        <div id="fee-list"><div class="charging"><span></span></div></div>
      </div>`;
    el.querySelectorAll('[data-fsec]').forEach(b => b.addEventListener('click', () => {
      FEES.sec = b.dataset.fsec; el.querySelectorAll('[data-fsec]').forEach(x => x.setAttribute('aria-selected', x === b)); drawFees();
    }));
    $('fee-q').addEventListener('input', debounce(e => { FEES.q = e.target.value.trim(); drawFees(); }, 200));
    await loadFees();
    if (currentView === 'fees') drawFees();
  },
};

async function loadFees() {
  const since = addDaysISO(todayISO(), -75);
  const [rows, plans, rem] = await Promise.all([
    anaAll(() => sb.from('member_status').select('*').order('end_date')).catch(e => ({ error: e })),
    sb.from('plans').select('id, name, price, section, active'),
    sb.from('fee_reminders').select('*').gte('sent_at', since).order('sent_at', { ascending: false }),
  ]);
  FEES.rows = (Array.isArray(rows) ? rows : []).filter(m => !isTestId(m.member_id));   // test members (065) aren't chased for fees
  FEES.plans = plans.data || [];
  const hid = await sb.from('fee_due_hidden').select('*');   // taken off Fees Due (079)
  FEES.hideOk = !hid.error; FEES.hidden = {};
  (hid.data || []).forEach(h => { FEES.hidden[h.member_id] = h; });
  FEES.ok = !rem.error;
  FEES.rem = {};
  (rem.data || []).forEach(r => { (FEES.rem[r.member_id] = FEES.rem[r.member_id] || []).push(r); });
  if (!STAFF_NAMES) await staffNames().catch(() => {});
  // open "remind this member" tasks (074)
  const tk = await sb.from('tasks').select('id, member_id, assigned_to, due_date, stage, created_at').eq('status', 'open').eq('kind', 'fee');
  FEES.taskOk = !tk.error; FEES.tasks = {};
  (tk.data || []).forEach(k => { if (k.member_id) (FEES.tasks[k.member_id] = FEES.tasks[k.member_id] || []).push(k); });
}

// taken off Fees Due for this membership end (a renewal brings them back)
const isFeeHidden = m => FEES.hidden[m.member_id] && FEES.hidden[m.member_id].end_date === m.end_date;
function feeLists() {
  const t = todayISO(), q = FEES.q.toLowerCase(), digits = FEES.q.replace(/\D/g, '');
  const match = m => (!FEES.sec || m.section === FEES.sec) && (!q || (m.full_name || '').toLowerCase().includes(q)
    || (m.member_code || '').toLowerCase().includes(q) || (digits.length >= 3 && String(m.phone || '').replace(/\D/g, '').includes(digits)));
  const out = Object.fromEntries(FEE_TABS.map(([k]) => [k, []]));
  FEES.rows.filter(match).forEach(m => {
    if (isFeeHidden(m)) return;
    const g = feeGroup(m, t); if (g) out[g].push(m);
    if (feeOwed(m) > 0 && m.status !== 'rejected' && m.status !== 'pending') out.balance.push(m);
  });
  out.overdue.sort((a, b) => b.days_left - a.days_left);            // most recently ended first
  // pay-by date passed first, then soonest pay-by date, then biggest amount
  out.balance.sort((a, b) => (a.balance_due_date || '9999').localeCompare(b.balance_due_date || '9999') || feeOwed(b) - feeOwed(a));
  return out;
}

function drawFees() {
  const box = $('fee-list'); if (!box) return;
  const lists = feeLists();
  if (!FEES.tab) FEES.tab = ['overdue', 'today', 'week', 'balance', 'month'].find(k => lists[k].length) || 'week';
  $('fee-tabs').innerHTML = FEE_TABS.map(([k, label]) => `<button role="tab" data-ft="${k}" aria-selected="${FEES.tab === k}" class="ft-${k}">
      <span>${label}</span><b>${lists[k].length}</b></button>`).join('');
  $('fee-tabs').querySelectorAll('[data-ft]').forEach(b => b.addEventListener('click', () => { FEES.tab = b.dataset.ft; drawFees(); }));
  const list = lists[FEES.tab], tab = FEE_TABS.find(x => x[0] === FEES.tab);
  const total = list.reduce((s, m) => s + feeAmount(m, FEES.tab), 0);
  const reminded = list.filter(m => lastReminder(m)).length;
  $('fee-sum').innerHTML = list.length ? `<span>${tab[2]}</span>
      <span class="fee-total">${list.length} member${list.length === 1 ? '' : 's'} · about <b>${money(total)}</b></span>
      <span class="${reminded === list.length ? 'ok' : ''}">${reminded} of ${list.length} reminded${FEES.tab === 'overdue' || FEES.tab === 'balance' ? ' in the last 7 days' : ''}</span>
      ${list.some(m => waNumber(m.phone)) ? `<a class="btn btn-ghost sm" href="#whatsapp" id="fee-bulk">Message all in WhatsApp</a>` : ''}
      ${isBossRole(ME.role) && FEES.taskOk ? `<button type="button" class="btn btn-ghost sm" id="fee-assign-all">Assign all to staff</button>` : ''}` : '';
  $('fee-assign-all')?.addEventListener('click', () => feeAssign(list));
  $('fee-bulk')?.addEventListener('click', () => {
    W.mode = 'group'; W.f.status = { overdue: 'expired', today: 'expiring', week: 'expiring', month: 'active', balance: 'due' }[FEES.tab];
    W.f.section = FEES.sec || ''; W.tpl = FEES.tab === 'balance' ? 'due' : 'fee'; W.body = tplText(W.tpl);
  });
  box.innerHTML = (!FEES.ok ? '<p class="hint small">To keep a record of reminders (who reminded whom, and when), run <b>013_fee_reminders.sql</b> in Supabase. WhatsApp reminders still work without it.</p>' : '')
    + (list.length ? `<div class="fee-cards">${list.map((m, i) => feeCard(m, i)).join('')}</div>`
      : `<div class="empty-big"><strong>${FEES.q ? 'No one matches your search' : { overdue: 'No overdue renewals', today: 'No memberships end today', week: 'No memberships end in the next 7 days', month: 'Nothing due in 8–30 days', balance: 'No unpaid balances' }[FEES.tab]}</strong><p class="muted">Nice work.</p></div>`);
  // taken off Fees Due: a quiet line to see them and put them back
  const hidden = FEES.rows.filter(m => isFeeHidden(m) && (!FEES.sec || m.section === FEES.sec));
  if (hidden.length) {
    box.insertAdjacentHTML('beforeend', `<section class="fee-hidden"><button type="button" class="link-btn" id="fee-hid-tog">${hidden.length} taken off Fees Due · ${FEES.showHidden ? 'Hide' : 'Show'}</button>
      ${FEES.showHidden ? `<ul class="hist">${hidden.map(m => { const h = FEES.hidden[m.member_id]; return `<li><span><strong>${esc(m.full_name)}</strong> <span class="muted small">${memCode(m.member_code, m.member_id)}</span><br>
        <span class="muted small">Membership ended ${fmtDay(m.end_date)}${h.reason ? ` · “${esc(h.reason)}”` : ''} · by ${esc(nameOf(h.hidden_by))}, ${fmtDay(new Date(h.hidden_at).toLocaleDateString('en-CA'))}</span></span>
        <span class="hist-right">${canEditFee() ? `<button class="btn btn-ghost sm" data-funhide="${m.member_id}">Put back</button>` : ''}</span></li>`; }).join('')}</ul>` : ''}</section>`);
    $('fee-hid-tog').addEventListener('click', () => { FEES.showHidden = !FEES.showHidden; drawFees(); });
    box.querySelectorAll('[data-funhide]').forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
      const { error } = await sb.rpc('fee_due_remove', { p_member: b.dataset.funhide, p_mode: 'unhide' });
      if (error) return toast(errText(error), 'bad');
      delete FEES.hidden[b.dataset.funhide]; toast('Back on Fees Due', 'good'); drawFees();
    })));
  }
  wireFeeCards(box);
}

// The latest reminder that still counts (for overdue / balances: within 7 days; otherwise since the due date came close)
function lastReminder(m) {
  const list = FEES.rem[m.member_id] || []; if (!list.length) return null;
  const r = list[0], age = (Date.now() - new Date(r.sent_at)) / 864e5;
  if ((FEES.tab === 'overdue' || FEES.tab === 'balance') && age > 7) return null;
  if (m.end_date && r.due_date && r.due_date !== m.end_date && FEES.tab !== 'balance') return null;
  return r;
}

function feeMessageKey(m) { return FEES.tab === 'balance' ? 'due' : 'fee'; }
function feeMessage(m) {
  const fee = planPrice(m), bal = feeOwed(m);
  return waFill(tplText(feeMessageKey(m)), { ...m, fee: fee + bal, balance: bal });
}

function feeCard(m, i = 0) {
  const t = todayISO(), d = m.days_left, tab = FEES.tab, amt = feeAmount(m, tab), num = waNumber(m.phone);
  const badge = tab === 'balance' ? (m.balance_due_date && m.balance_due_date < t ? `<span class="pill pill-red">Pay-by date passed</span>`
      : m.balance_due_date ? `<span class="pill pill-yellow">Pay by ${fmtDay(m.balance_due_date)}</span>` : `<span class="pill pill-red">${money(feeOwed(m))} owed</span>`)
    : d < 0 ? `<span class="pill pill-red">${-d} day${d === -1 ? '' : 's'} overdue</span>`
    : d === 0 ? '<span class="pill pill-yellow">Due today</span>'
    : `<span class="pill">${d === 1 ? 'Tomorrow' : `In ${d} days`}</span>`;
  const r = lastReminder(m), all = FEES.rem[m.member_id] || [];
  const promise = all.find(x => x.promise_date && x.promise_date >= addDaysISO(t, -3));
  const by = id => id === ME.user.id ? 'you' : (STAFF_NAMES || {})[id] || 'staff';
  const when = ts => new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const howWord = { whatsapp: 'WhatsApp reminder sent', call: 'Called', note: 'Note' };
  return `<article class="fee-card ${r ? 'reminded' : ''}" data-m="${m.member_id}" style="--i:${Math.min(i, 12)}">
    <div class="fee-top">
      <div class="fee-who"><b>${esc(m.full_name)}</b><span class="muted small">${memCode(m.member_code, m.member_id)} · <span class="sec-badge sec-${m.section}">${SECTION_LABEL[m.section] || ''}</span></span></div>
      ${badge}
    </div>
    <div class="fee-facts">
      <span><span class="muted">Plan</span> ${esc(m.plan_name || '–')}</span>
      <span><span class="muted">${d < 0 ? 'Ended' : 'Ends'}</span> ${m.end_date ? fmtDay(m.end_date) : '–'}</span>
      <span><span class="muted">${tab === 'balance' ? 'Still owed' : 'Fee'}</span> <b class="${tab === 'balance' ? 'due' : ''}">${amt ? money(amt) : '–'}</b>${tab !== 'balance' && feeOwed(m) > 0 ? ` <span class="muted small">(incl. ${money(feeOwed(m))} owed)</span>` : ''}</span>
      <span><span class="muted">Phone</span> ${m.phone ? `<a href="tel:${esc(m.phone)}">${esc(m.phone)}</a>` : 'none'}</span>
    </div>
    ${tab === 'balance' && Number(m.discount) ? `<p class="muted small" style="margin:0">Got a ${money(m.discount)} discount</p>` : ''}
    ${tab === 'balance' && m.balance_due_date && !promise ? `<p class="fee-promise">Said at the desk they'll pay the rest by <b>${fmtDay(m.balance_due_date)}</b>${m.balance_due_date < t ? ' <span class="due">(passed)</span>' : ''}</p>` : ''}
    ${promise ? `<p class="fee-promise">Said they'll pay on <b>${fmtDay(promise.promise_date)}</b>${promise.promise_date < t ? ' <span class="due">(passed)</span>' : ''}</p>` : ''}
    ${r ? `<p class="fee-last">✓ ${howWord[r.how]} ${when(r.sent_at)} by ${esc(by(r.sent_by))}${r.note ? ` · “${esc(r.note)}”` : ''}</p>` : ''}
    ${(FEES.tasks[m.member_id] || []).map(k => `<p class="fee-task">📋 Assigned to <b>${esc(k.assigned_to === ME.user.id ? 'you' : (STAFF_NAMES || {})[k.assigned_to] || 'staff')}</b> · due ${taskDue(k.due_date)}${k.stage && TASK_STAGE?.[k.stage] ? ` · ${TASK_STAGE[k.stage][0]}` : ''}</p>`).join('')}
    <div class="fee-actions">
      ${num ? `<a class="btn wa sm" href="${esc(waHref(num, feeMessage(m)))}" target="_blank" rel="noopener" data-wa="${m.member_id}">${r ? 'Remind again' : 'WhatsApp reminder'}</a>`
            : '<span class="muted small">No WhatsApp number</span>'}
      <button class="btn btn-ghost sm" data-note="${m.member_id}">Called / note</button>
      ${isBossRole(ME.role) && FEES.taskOk ? `<button class="btn btn-ghost sm" data-assign="${m.member_id}">${(FEES.tasks[m.member_id] || []).length ? 'Assign again' : 'Assign to staff'}</button>` : ''}
      ${tab === 'balance' ? `<button class="btn btn-primary sm" data-collect="${m.member_id}">Collect</button>` : `<button class="btn btn-primary sm" data-renew="${m.member_id}">Renew</button>`}
      <button class="btn btn-ghost sm" data-open="${m.member_id}">Open</button>
      ${typeof canEditFee === 'function' && canEditFee() ? `<button class="btn btn-ghost sm" data-fremove="${m.member_id}">Remove…</button>` : ''}
    </div>
  </article>`;
}

async function logFeeReminder(m, row) {
  const rec = { member_id: m.member_id, due_date: m.end_date, sent_by: ME.user.id, ...row };
  const { data, error } = await sb.from('fee_reminders').insert(rec).select().single();
  const saved = error ? { ...rec, id: 'local' + Date.now(), sent_at: new Date().toISOString() } : data;
  (FEES.rem[m.member_id] = FEES.rem[m.member_id] || []).unshift(saved);
  return !error;
}

function wireFeeCards(box) {
  const find = id => FEES.rows.find(x => x.member_id === id);
  box.querySelectorAll('[data-wa]').forEach(a => a.addEventListener('click', () => {
    const m = find(a.dataset.wa);
    logFeeReminder(m, { how: 'whatsapp' }).then(drawFees);
    const num = waNumber(m.phone);
    sb.from('whatsapp_messages').insert({ campaign_id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), member_id: m.member_id, phone: num, body: feeMessage(m), sent_by: ME.user.id }).then(() => {});
  }));
  box.querySelectorAll('[data-note]').forEach(b => b.addEventListener('click', () => feeNoteForm(find(b.dataset.note))));
  box.querySelectorAll('[data-assign]').forEach(b => b.addEventListener('click', () => feeAssign([find(b.dataset.assign)])));
  box.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openMember(b.dataset.open)));
  const withMember = async (id, fn) => {
    const s = find(id);
    openModal({ title: 'Loading…', body: '<div class="charging"><span></span></div>', wide: true, onClose: async () => { await loadFees(); drawFees(); } });
    const { data: mem, error } = await sb.from('members').select('*').eq('id', id).single();
    if (error) return setModal('Couldn’t open', `<p class="error">${esc(errText(error))}</p>`);
    fn(mem, s);
  };
  box.querySelectorAll('[data-renew]').forEach(b => b.addEventListener('click', () => withMember(b.dataset.renew, openRenewal)));
  box.querySelectorAll('[data-collect]').forEach(b => b.addEventListener('click', () => withMember(b.dataset.collect, openCollect)));
  box.querySelectorAll('[data-fremove]').forEach(b => b.addEventListener('click', () => feeRemove(find(b.dataset.fremove), FEES.tab)));
}

// "Remove…": the member is on Fees Due by mistake. Say why, and the app fixes the cause (079_fee_due_remove.sql)
async function feeRemove(m, tab) {
  const owed = feeOwed(m), owner = ME.role === 'owner', bal = tab === 'balance';
  const body = openModal({ title: `Remove from Fees Due · ${esc(m.full_name)}`, body: '<div class="charging"><span></span></div>', onClose: async () => { await loadFees(); drawFees(); } });
  // payments that don't count towards any plan: often the reason a balance shows
  const { data: loose } = bal ? await sb.from('payments').select('id, amount, method, paid_at, receipt_no, time_unknown').eq('member_id', m.member_id).is('subscription_id', null).order('paid_at', { ascending: false }).limit(10) : { data: [] };
  const opts = bal ? [
    ['paid', 'They already paid', `Enter the payment on the day it was paid${owed ? ` (${money(owed)} owed)` : ''}.`],
    ...((loose || []).length ? [['link', 'The payment is already entered', 'It was saved without a plan, so it isn’t counted. Count it towards the plan.']] : []),
    ['nothing_owed', 'Nothing is owed: the fee was entered wrong', `The fee is lowered so ${money(owed)} is no longer owed.`],
  ] : [
    ['renewed', 'They already renewed', 'Enter the renewal and set its start date (it can be earlier than today). To put the payment on the day they paid, tap Edit on that payment afterwards.'],
    ['dates', 'The end date is wrong', 'Correct the membership dates.'],
    ['hide', 'Not renewing, or on the list by mistake', 'Take them off Fees Due. They come back if they renew later.'],
  ];
  const methods = ['cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card'];
  setModal(`Remove from Fees Due · ${esc(m.full_name)}`, `
    <form id="fr-form" class="form" novalidate>
      <p class="muted" style="margin-top:0">${memCode(m.member_code, m.member_id)} · ${esc(m.plan_name || 'Plan')} · ${bal ? `${money(owed)} owed` : `ended ${fmtDay(m.end_date)}`}</p>
      <div class="fr-opts" role="radiogroup" aria-label="Why">${opts.map(([k, l, h], i) => `<label class="fr-opt"><input type="radio" name="mode" value="${k}" ${i ? '' : 'checked'}><span><b>${l}</b><small>${h}</small></span></label>`).join('')}</div>
      <div data-for="paid">
        <div class="grid2">
          <label>Amount (Rs)<input name="amount" type="number" min="1" step="1" inputmode="numeric" value="${owed || ''}"></label>
          <label>Date paid<input name="date" type="date" value="${todayISO()}" max="${todayISO()}"></label>
        </div>
        <div><span class="lbl">Mode of payment</span><div class="chips tight">${methods.map((k, i) => `<label class="chip"><input type="radio" name="method" value="${k}" ${i ? '' : 'checked'}>${METHOD_LABEL[k]}</label>`).join('')}</div></div>
        <label>Gym receipt no. <span class="muted small">(optional, from the paper receipt)</span><input name="paper" inputmode="numeric" maxlength="20"></label>
      </div>
      <div data-for="link">${(loose || []).map((p, i) => `<label class="fr-opt"><input type="radio" name="pay" value="${p.id}" ${i ? '' : 'checked'}><span><b>${money(p.amount)} · ${METHOD_LABEL[p.method] || p.method}</b><small>Receipt ${p.receipt_no} · ${fmtDay(new Date(p.paid_at).toLocaleDateString('en-CA'))}</small></span></label>`).join('')}</div>
      <label data-for="paid link nothing_owed hide">Reason ${owner ? '<span class="muted small">(optional)</span>' : '*'}<input name="why" maxlength="120" placeholder="e.g. Paid cash on 10 Dec, wasn’t entered"></label>
      ${owner ? '' : '<p class="muted small" data-for="paid link nothing_owed hide">The administrator and managers are told about this.</p>'}
      ${FEES.hideOk ? '' : '<p class="hint small">This needs <b>079_fee_due_remove.sql</b> run in Supabase.</p>'}
      <p class="error" id="fr-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="fr-go">Continue</button></div>
    </form>`);
  const f = $('fr-form'), mode = () => f.querySelector('[name=mode]:checked').value;
  const show = () => { const k = mode(); f.querySelectorAll('[data-for]').forEach(x => { x.hidden = !x.dataset.for.split(' ').includes(k); });
    $('fr-go').textContent = { paid: 'Save payment', link: 'Count it', nothing_owed: 'Lower the fee', hide: 'Take off Fees Due', renewed: 'Open renewal', dates: 'Edit dates' }[k]; };
  f.addEventListener('change', show); show();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const k = mode(), err = $('fr-err'), why = f.why.value.trim(); err.hidden = true;
    const bad = t => { err.textContent = t; err.hidden = false; };
    if (k === 'renewed' || k === 'dates') {
      const { data: mem, error } = await sb.from('members').select('*').eq('id', m.member_id).single();
      if (error) return bad(errText(error));
      if (k === 'renewed') return openRenewal(mem, m);
      const { data: sub } = await sb.from('subscriptions').select('*, plans(name, duration_days, duration_months)').eq('id', m.subscription_id).single();
      return changeDates(mem, sub, async () => { closeModal(); });
    }
    if (!owner && !why) { f.why.focus(); return bad('Write the reason.'); }
    const args = { p_member: m.member_id, p_mode: k, p_reason: why };
    if (k === 'paid') {
      const amt = Number(f.amount.value || 0); if (amt <= 0) return bad('Enter the amount.');
      if (!f.date.value || f.date.value > todayISO()) return bad('Choose the date it was paid (today or earlier).');
      Object.assign(args, { p_amount: amt, p_method: f.querySelector('[name=method]:checked').value, p_date: f.date.value, p_paper: f.paper.value.trim() || null });
    }
    if (k === 'link') args.p_payment = f.querySelector('[name=pay]:checked')?.value;
    await busy($('fr-go'), 'Saving…', async () => {
      const { data, error } = await sb.rpc('fee_due_remove', args);
      if (error) return bad(isSetupErr(error) ? 'Run 079_fee_due_remove.sql in Supabase first.' : errText(error));
      toast(data?.summary || 'Done', 'good'); closeModal();
    });
  });
}

function feeNoteForm(m) {
  const body = openModal({ title: `Note · ${esc(m.full_name)}`, body: `
    <form id="fn-form" class="form" novalidate>
      <div class="seg" role="radiogroup" aria-label="What happened"><button type="button" data-how="call" aria-selected="true">Called</button><button type="button" data-how="note" aria-selected="false">Note</button></div>
      <label>What did they say? <span class="muted small">(optional)</span><input name="note" maxlength="200" placeholder="e.g. Will pay on Friday"></label>
      <label>They'll pay on <span class="muted small">(optional)</span><input type="date" name="promise" min="${todayISO()}"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="fn-save">Save</button></div>
    </form>` });
  let how = 'call';
  body.querySelectorAll('[data-how]').forEach(b => b.addEventListener('click', () => { how = b.dataset.how; body.querySelectorAll('[data-how]').forEach(x => x.setAttribute('aria-selected', x === b)); }));
  body.querySelector('#fn-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target.elements;
    if (how === 'note' && !f.note.value.trim()) return toast('Write the note first', 'bad');
    await busy($('fn-save'), 'Saving…', async () => {
      const ok = await logFeeReminder(m, { how, note: f.note.value.trim() || null, promise_date: f.promise.value || null });
      if (!ok && FEES.ok) return toast('Couldn’t save the note. Try again.', 'bad');
      closeModal(); toast(ok ? 'Saved' : 'Noted on this device only. Run 013_fee_reminders.sql to keep notes.', ok ? 'good' : ''); drawFees();
    });
  });
}

// For the dashboard and the menu badge
function feeCounts(rows) {
  const out = { overdue: 0, today: 0, week: 0, balance: 0, weekAmt: 0 };
  rows.forEach(m => {
    const g = feeGroup(m); if (g && g in out) out[g]++;
    if (g === 'today' || g === 'week') out.weekAmt += planPrice(m);
    if (feeOwed(m) > 0 && m.status !== 'rejected' && m.status !== 'pending') out.balance++;
  });
  return out;
}

/* ---------- Assign the reminder to a staff member (a task; closes by itself when they pay) ---------- */
function feeTaskRow(m, tab, due, note, urgent) {
  const amt = feeAmount(m, tab), d = m.days_left;
  const when = tab === 'balance' ? `${money(feeOwed(m))} still owed${m.balance_due_date ? `, said they'd pay by ${fmtDay(m.balance_due_date)}` : ''}`
    : d < 0 ? `membership ended ${fmtDay(m.end_date)} (${-d} day${d === -1 ? '' : 's'} ago)` : d === 0 ? 'membership ends today' : `membership ends ${fmtDay(m.end_date)}`;
  return {
    title: `Remind ${m.full_name}${m.member_code ? ' (' + m.member_code + ')' : ''}: fee ${money(amt)}`,
    details: [`${m.plan_name ? m.plan_name + ' · ' : ''}${when}`, m.phone ? `Phone ${m.phone}` : 'No phone saved', note].filter(Boolean).join(' · ')
      + '. Send the WhatsApp reminder or call, then renew / collect at the desk.',
    member_id: m.member_id, kind: 'fee', due_date: due, urgent, created_by: ME.user.id, status: 'open',
  };
}
async function feeAssign(list) {
  list = (list || []).filter(Boolean);
  if (!list.length) return;
  const people = TASKS.people && TASKS.people.length ? TASKS.people : (TASKS.people = await taskPeople());
  const secs = [...new Set(list.map(m => m.section))];
  const pick = people.find(p => p.role === 'front_desk' && secs.length === 1 && p.section === secs[0]) || people.find(p => p.role === 'front_desk') || people[0];
  const tab = FEES.tab, one = list.length === 1;
  const body = openModal({ title: one ? `Assign reminder · ${esc(list[0].full_name)}` : `Assign ${list.length} reminders`, body: `
    <form id="fa-form" class="form" novalidate>
      <p class="muted small" style="margin:0">${one ? `${esc(list[0].full_name)} · ${money(feeAmount(list[0], tab))}` : `${list.length} members · about ${money(list.reduce((t, m) => t + feeAmount(m, tab), 0))}`}. Becomes a task for the staff member; it closes by itself when the member pays.</p>
      <label>Give to<select name="who">${people.map(p => `<option value="${p.id}" ${p.id === pick?.id ? 'selected' : ''}>${esc(p.full_name)} (${p.id === ME.user.id ? 'me' : ROLE_LABELS[p.role]}${p.section ? ' · ' + SECTION_LABEL[p.section] : ''})</option>`).join('')}</select></label>
      <div class="grid2"><label>Remind by<input type="date" name="due" value="${todayISO()}" min="${todayISO()}"></label><label class="check urgent-check"><input type="checkbox" name="urgent"> Urgent</label></div>
      <label>Note for them <span class="muted small">(optional)</span><input name="note" maxlength="160" placeholder="e.g. Offer Rs 200 off if he renews this week"></label>
      <label class="check"><input type="checkbox" name="wa" ${localStorage.getItem('gg-task-wa') === '0' ? '' : 'checked'}> Also send it to them on WhatsApp</label>
      ${one ? '' : `<details class="fa-list"><summary class="small">Who is in this list</summary><ul class="small">${list.map(m => `<li>${esc(m.full_name)} · ${money(feeAmount(m, tab))}</li>`).join('')}</ul></details>`}
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="fa-save">Assign</button></div>
    </form>` });
  const f = body.querySelector('#fa-form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const person = people.find(p => p.id === f.who.value);
    const rows = list.map(m => ({ ...feeTaskRow(m, tab, f.due.value || todayISO(), f.note.value.trim(), f.urgent.checked), assigned_to: person.id }));
    // open WhatsApp now, while the tap still counts (phones block pop-ups opened later)
    try { localStorage.setItem('gg-task-wa', f.wa.checked ? '1' : '0'); } catch (_) {}
    const wantWa = f.wa.checked && person.id !== ME.user.id, waOk = wantWa && waNumber(person.phone), waWin = waOk && !waBizOn() ? window.open('', '_blank') : null;
    await busy($('fa-save'), 'Assigning…', async () => {
      const { error } = await sb.from('tasks').insert(rows);
      if (error) { waWin?.close(); return toast(isSetupErr(error) ? 'Run 074_fee_tasks.sql in Supabase first' : errText(error), 'bad'); }
      const text = taskWaText(person, rows);
      if (waWin) waWin.location.href = waTo(person.phone, text);
      else if (waOk) location.href = waUrl(waTo(person.phone, text));
      toast(`${rows.length === 1 ? 'Reminder' : rows.length + ' reminders'} given to ${person.full_name}${wantWa && !waOk ? '. No WhatsApp number saved for them: add it in Staff → Today → Phone' : ''}`, wantWa && !waOk ? 'bad' : 'good');
      closeModal(); await loadFees(); drawFees(); updateTaskBadge?.();
    });
  });
}
