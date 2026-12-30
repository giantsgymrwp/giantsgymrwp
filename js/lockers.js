/* Lockers (070): give a locker to a member, take the monthly fee (a sale in Payments), key back.
   Receptionists see their own section; the administrator and manager also add and edit lockers. */

const LOCK = { sec: '', filter: 'all', q: '', list: [], uses: [], ok: true };
const LOCK_SETUP = '<div class="hint">Lockers need <b>070_lockers.sql</b> run in Supabase (SQL Editor). Then reload the app.</div>';
const LOCK_ST = { free: ['Free', 'lk-free'], used: ['In use', 'lk-used'], staff: ['Staff', 'lk-staff'], soon: ['Fee due soon', 'lk-soon'], due: ['Fee overdue', 'lk-due'], out: ['Out of order', 'lk-out'] };
const lockDesk = () => ME.role === 'front_desk' && ME.section;
const lockUse = l => LOCK.uses.find(u => u.locker_id === l.id);
const lockShort = n => { const w = String(n || '').split(' ').filter(Boolean); return /^(dr|mr|mrs|ms|miss)\.?$/i.test(w[0] || '') ? w.slice(0, 2).join(' ') : (w[0] || ''); };
const lockHolder = u => u ? (u.members?.full_name || u.holder_name || 'Someone') : '';
function lockState(l) {
  if (l.out_of_order) return 'out';
  const u = lockUse(l); if (!u) return 'free';
  if (u.staff_id) return 'staff';
  if (!u.paid_until) return Number(l.rent) > 0 ? 'due' : 'used';
  const t = todayISO();
  if (u.paid_until < t) return 'due';
  const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  return u.paid_until <= soon ? 'soon' : 'used';
}
const lockSort = (a, b) => (a.section || '').localeCompare(b.section || '') || a.number.localeCompare(b.number, undefined, { numeric: true });

async function lockLoad() {
  const [l, u] = await Promise.all([
    sb.from('lockers').select('*').eq('active', true),
    sb.from('locker_uses').select('*, members(id, full_name, member_code, phone, section)').is('ended_at', null),
  ]);
  LOCK.ok = !(l.error && isSetupErr(l.error));
  if (l.error) { LOCK.list = []; LOCK.uses = []; if (LOCK.ok) toast(errText(l.error), 'bad'); return; }
  LOCK.list = (l.data || []).sort(lockSort);
  LOCK.uses = u.data || [];
}

VIEWS.lockers = {
  title: 'Lockers',
  async render(el) {
    el.innerHTML = '<div class="charging"><span></span></div>';
    await lockLoad();
    if (currentView !== 'lockers') return;
    if (!LOCK.ok) { el.innerHTML = LOCK_SETUP; return; }
    const boss = isBossRole(ME.role);
    if (lockDesk()) LOCK.sec = '';
    el.innerHTML = `
      <div class="lk-page">
        <div class="inv-head">
          <p class="muted">Tap a locker to give it to a member, take the monthly fee or get the key back. Fees show in Payments with a receipt.</p>
          <div class="btn-row">${boss ? `${LOCK.list.length ? '<button class="btn btn-ghost" id="lk-manage">Manage lockers</button>' : ''}<button class="btn btn-primary" id="lk-add">＋ Add lockers</button>` : ''}</div>
        </div>
        <div class="inv-tiles lk-tiles" id="lk-tiles"></div>
        <div class="lk-bar">
          ${!lockDesk() ? `<div class="seg" role="tablist" aria-label="Section">${[['', 'Both'], ['gents', 'Gents'], ['ladies', 'Ladies']].map(([k, t]) => `<button role="tab" data-lsec="${k}" aria-selected="${LOCK.sec === k}">${t}</button>`).join('')}</div>` : ''}
          <input type="search" id="lk-q" placeholder="Locker no. or member" value="${esc(LOCK.q)}" aria-label="Find a locker or member">
        </div>
        <div class="lk-legend">${Object.entries(LOCK_ST).map(([k, [t, c]]) => `<button type="button" class="lk-key ${c}" data-lf="${k}" aria-pressed="${LOCK.filter === k}"><i></i>${t}</button>`).join('')}
          ${LOCK.filter !== 'all' ? '<button type="button" class="link-btn" data-lf="all">Show all</button>' : ''}</div>
        <div id="lk-grid"></div>
      </div>`;
    $('lk-add')?.addEventListener('click', () => lockAddRange());
    $('lk-manage')?.addEventListener('click', lockManage);
    el.querySelectorAll('[data-lsec]').forEach(b => b.addEventListener('click', () => { LOCK.sec = b.dataset.lsec; route(true); }));
    el.querySelectorAll('[data-lf]').forEach(b => b.addEventListener('click', () => { LOCK.filter = LOCK.filter === b.dataset.lf ? 'all' : b.dataset.lf; route(true); }));
    $('lk-q').addEventListener('input', debounce(e => { LOCK.q = e.target.value.trim(); lockDraw(); }, 150));
    lockDraw();
  },
};

function lockDraw() {
  const inSec = LOCK.list.filter(l => !LOCK.sec || !l.section || l.section === LOCK.sec);
  const n = k => inSec.filter(l => lockState(l) === k).length;
  const used = inSec.filter(l => lockUse(l)).length;
  $('lk-tiles').innerHTML = `
    <div class="inv-tile"><b>${inSec.length}</b><span>lockers</span></div>
    <button type="button" class="inv-tile" data-lt="used"><b>${used}</b><span>in use${n('staff') ? ` · ${n('staff')} staff` : ''}</span></button>
    <button type="button" class="inv-tile" data-lt="free"><b>${n('free')}</b><span>free</span></button>
    <button type="button" class="inv-tile ${n('due') ? 'warn' : ''}" data-lt="due"><b>${n('due')}</b><span>fee overdue${n('soon') ? ` · ${n('soon')} due soon` : ''}</span></button>`;
  $('lk-tiles').querySelectorAll('[data-lt]').forEach(b => b.addEventListener('click', () => { LOCK.filter = b.dataset.lt; route(true); }));
  const q = LOCK.q.toLowerCase();
  const list = inSec.filter(l => {
    const st = lockState(l);
    if (LOCK.filter === 'used' ? !lockUse(l) : LOCK.filter !== 'all' && st !== LOCK.filter) return false;
    if (!q) return true;
    const u = lockUse(l);
    return l.number.toLowerCase().includes(q) || lockHolder(u).toLowerCase().includes(q) || (u?.members?.member_code || '').toLowerCase().includes(q);
  });
  const grid = $('lk-grid');
  if (!LOCK.list.length) {
    if (isBossRole(ME.role)) {
      grid.innerHTML = `<div class="lk-start">
        <h3>Add your lockers</h3>
        <p class="muted">Add them once with their numbers and monthly fee. Then tap a locker to give it to a member or staff.</p>
        <div class="lk-presets">
          <button type="button" class="lk-preset" data-preset="both"><b>1 to 24 · shared</b><span>One set of lockers used by gents and ladies</span></button>
          <button type="button" class="lk-preset" data-preset="split"><b>Gents and Ladies separately</b><span>e.g. G1 to G12 and L1 to L12</span></button>
        </div>
        <button type="button" class="link-btn" data-preset="custom">Other numbers…</button>
      </div>`;
      grid.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => lockAddRange(b.dataset.preset)));
      return;
    }
    grid.innerHTML = `<div class="empty">${isBossRole(ME.role) ? 'No lockers yet. Use <b>＋ Add lockers</b> to add them, for example 1 to 40 for Gents with the monthly fee.'
      : lockDesk() ? `No lockers in the <b>${SECTION_LABEL[ME.section]}</b> section yet. The administrator adds them in Lockers → <b>＋ Add lockers</b>, choosing <b>${SECTION_LABEL[ME.section]}</b> or <b>Both sections</b>.`
      : 'No lockers yet. Ask the administrator to add them.'}</div>`;
    return;
  }
  const groups = {};
  list.forEach(l => (groups[l.section || ''] = groups[l.section || ''] || []).push(l));
  grid.innerHTML = Object.keys(groups).length ? Object.entries(groups).map(([sec, ls]) => `
    ${!LOCK.sec && !lockDesk() ? `<h3 class="sub-h">${sec ? SECTION_LABEL[sec] : 'Both sections'} <span class="muted small">${ls.length}</span></h3>` : ''}
    <div class="lk-grid">${ls.map(l => { const st = lockState(l), u = lockUse(l);
      return `<button type="button" class="lk-tile ${LOCK_ST[st][1]}" data-lk="${l.id}" aria-label="Locker ${esc(l.number)}: ${LOCK_ST[st][0]}${u ? ', ' + esc(lockHolder(u)) : ''}">
        <b>${esc(l.number)}</b>
        <span class="lk-who">${u ? esc(lockShort(lockHolder(u))) : st === 'out' ? 'Out of order' : money(l.rent) + '/mo'}</span>
        ${u?.staff_id ? '<span class="lk-till">Staff</span>' : u ? `<span class="lk-till">${u.paid_until ? (st === 'due' ? 'Due since ' : 'Till ') + fmtDay(u.paid_until) : Number(l.rent) > 0 ? 'Fee not paid' : 'Free locker'}</span>` : ''}
      </button>`; }).join('')}</div>`).join('') : '<p class="empty">No locker matches.</p>';
  grid.querySelectorAll('[data-lk]').forEach(b => b.addEventListener('click', () => lockSheet(LOCK.list.find(l => l.id === b.dataset.lk))));
}

async function lockRefresh() {
  if (currentView === 'lockers') { await lockLoad(); lockDraw(); }
}

/* ---------- one locker ---------- */
function lockSheet(l) {
  const u = lockUse(l), st = lockState(l), boss = isBossRole(ME.role);
  const body = openModal({ title: `Locker ${esc(l.number)}`, body: `
    <div class="lk-sheet">
      <div class="lk-sheet-top"><span class="lk-tile ${LOCK_ST[st][1]} big"><b>${esc(l.number)}</b></span>
        <div><span class="pill">${LOCK_ST[st][0]}</span><br><span class="muted small">${l.section ? SECTION_LABEL[l.section] : 'Both sections'} · fee ${money(l.rent)} a month${l.note ? ' · ' + esc(l.note) : ''}</span></div></div>
      ${u ? `<dl class="facts">
        <div><dt>Given to</dt><dd>${u.staff_id ? `${esc(u.holder_name || 'Staff')} <span class="pill">Staff</span>` : u.members ? `<button type="button" class="link-btn" id="lk-mem">${esc(u.members.full_name)}</button> <span class="muted small">${memCode(u.members.member_code, u.member_id)}</span>` : esc(u.holder_name || '—')}</dd></div>
        <div><dt>Since</dt><dd>${fmtDay(u.start_date)}</dd></div>
        <div><dt>Fee paid till</dt><dd class="${st === 'due' ? 'due' : ''}">${u.staff_id ? 'Staff locker · no fee' : u.paid_until ? fmtDay(u.paid_until) : Number(l.rent) > 0 ? 'Not paid' : 'Free locker'}</dd></div>
        ${Number(u.deposit) ? `<div><dt>Key deposit</dt><dd>${money(u.deposit)}</dd></div>` : ''}
        ${u.note ? `<div class="full"><dt>Note</dt><dd>${esc(u.note)}</dd></div>` : ''}
      </dl>` : ''}
      <div class="btn-row wrap">
        ${u ? `${u.staff_id ? '' : '<button class="btn btn-primary" id="lk-renew">Take fee</button>'}<button class="btn btn-ghost" id="lk-move">Move to another locker</button><button class="btn btn-ghost danger" id="lk-free">Key back: free locker</button>`
            : st === 'out' ? '' : '<button class="btn btn-primary" id="lk-give">Give this locker</button>'}
        ${boss ? '<button class="btn btn-ghost" id="lk-edit">Edit locker</button>' : ''}
      </div>
    </div>` });
  body.querySelector('#lk-give')?.addEventListener('click', () => lockAssign({ locker: l }));
  body.querySelector('#lk-renew')?.addEventListener('click', () => lockRenew(u, l));
  body.querySelector('#lk-free')?.addEventListener('click', () => lockRelease(u, l));
  body.querySelector('#lk-move')?.addEventListener('click', () => lockMove(u, l));
  body.querySelector('#lk-edit')?.addEventListener('click', () => lockEdit(l));
  body.querySelector('#lk-mem')?.addEventListener('click', () => { closeModal(); openMember(u.member_id); });
}

const LOCK_MONTHS = [1, 2, 3, 6, 12];
const lockMethodsHTML = () => `<div><span class="lbl">Paid by</span><div class="chips tight">${['cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card'].map((m, k) => `<label class="chip"><input type="radio" name="method" value="${m}" ${k === 0 ? 'checked' : ''}>${METHOD_LABEL[m]}</label>`).join('')}</div></div>
  <label class="lk-ref" hidden>Transaction ID<input name="ref" maxlength="60"></label>`;
const lockMonthsHTML = (sel = 1, from = null) => `<div><span class="lbl">How long</span><div class="chips tight">${LOCK_MONTHS.map(n => `<label class="chip"><input type="radio" name="months" value="${n}" ${n === sel ? 'checked' : ''}>${n} mo</label>`).join('')}<label class="chip"><input type="radio" name="months" value="c">Custom dates</label></div></div>
  <div class="grid2 lk-dates" hidden>${from === null ? `<label>From<input type="date" name="start" value="${todayISO()}"></label>` : `<label>From<input type="date" value="${from}" disabled></label>`}<label>To<input type="date" name="until"></label></div>
  <p class="muted small lk-period"></p>`;
// list fee for the chosen period: monthly fee × months, or × days ÷ 30 for chosen dates
function lockPeriod(f, rent, from) {
  const custom = f.months.value === 'c', start = custom ? (f.start?.value || from || todayISO()) : (from || todayISO());
  if (!custom) { const mo = Number(f.months.value || 1), e = new Date(start); e.setMonth(e.getMonth() + mo); e.setDate(e.getDate() - 1);
    return { mo, until: null, end: e.toISOString().slice(0, 10), list: rent * mo, start }; }
  const until = f.until.value; if (!until) return { mo: 1, until: null, end: null, list: 0, start, need: true };
  const days = Math.round((new Date(until) - new Date(start)) / 864e5) + 1;
  return { mo: 1, until, end: until, days, list: days > 0 ? Math.round(rent * days / 30) : 0, start };
}
function lockFeeWire(f, rentOf, onChange, from = null) {
  const amt = f.amount, note = f.querySelector('.lk-fee-note');
  const upd = () => {
    const r = rentOf(), pd = lockPeriod(f, r, from), list = pd.list;
    f.querySelector('.lk-dates').hidden = f.months.value !== 'c';
    const per = f.querySelector('.lk-period');
    if (per) per.textContent = pd.need ? 'Choose the last day.' : pd.end ? `Locker from ${fmtDay(pd.start)} to ${fmtDay(pd.end)}${pd.days ? ` (${pd.days} day${pd.days === 1 ? '' : 's'})` : ''}` : '';
    if (!amt.dataset.touched) amt.value = list || '';
    const diff = amt.value !== '' && Number(amt.value) !== list && list > 0;
    note.hidden = !diff;
    note.textContent = diff ? `List fee is ${money(list)}.${isBossRole(ME.role) ? '' : ' The administrator and manager will be told.'}` : '';
    onChange && onChange();
  };
  f.querySelectorAll('[name=months]').forEach(x => x.addEventListener('change', () => { delete amt.dataset.touched; upd(); }));
  f.querySelectorAll('[name=start], [name=until]').forEach(x => x.addEventListener('change', () => { delete amt.dataset.touched; upd(); }));
  amt.addEventListener('input', () => { amt.dataset.touched = '1'; upd(); });
  f.querySelectorAll('[name=method]').forEach(r => r.addEventListener('change', () => { f.querySelector('.lk-ref').hidden = f.method.value === 'cash'; }));
  upd();
  return upd;
}
function lockReceipt(sale) {
  if (!sale) return;
  openReceipt({ t: 'sale', id: sale.id, no: 'S' + sale.receipt_no, at: sale.sold_at, amount: Number(sale.amount), method: sale.method, by: sale.received_by,
    who: sale.description, section: sale.section, what: SALE_KINDS.locker, kind: 'locker', ref: sale.txn_ref, raw: sale });
}

/* ---------- give a locker (from the locker, or from the member card) ---------- */
async function lockAssign({ locker = null, member = null, after = null } = {}) {
  if (!LOCK.list.length) await lockLoad();
  if (!LOCK.ok) return toast('Run 070_lockers.sql in Supabase first', 'bad');
  const sec = member?.section || null;
  const free = LOCK.list.filter(l => !l.out_of_order && !lockUse(l) && (!sec || !l.section || l.section === sec) && (!lockDesk() || !l.section || l.section === ME.section));
  if (!locker && !free.length) return toast(LOCK.list.length ? 'No free locker in this section' : 'No lockers yet. The administrator adds them in Lockers.', 'bad');
  let mem = member;
  const body = openModal({ title: locker ? `Give locker ${esc(locker.number)}` : `Locker for ${esc(member.full_name)}`, body: `
    <form id="lk-form" class="form" novalidate autocomplete="off">
      ${locker ? '' : `<label>Locker<select name="locker">${free.map(l => `<option value="${l.id}">${esc(l.number)}${l.section ? '' : ' (both)'} · ${money(l.rent)}/month</option>`).join('')}</select></label>`}
      ${member ? `<p class="muted small" style="margin:0">For <b>${esc(member.full_name)}</b> ${memCode(member.member_code, member.id)}</p>` : `
      <div class="seg lk-for" role="radiogroup" aria-label="Give to"><button type="button" data-for="member" aria-selected="true">Member</button><button type="button" data-for="staff" aria-selected="false">Staff</button></div>
      <label class="lk-staff-pick" hidden>Staff member<select name="staff"><option value="">Loading…</option></select></label>
      <label class="lk-mem-pick">Member
        <span class="shop-buyer"><input name="who" id="lk-who" maxlength="80" placeholder="Type a member’s name or no."><span id="lk-mem-pill"></span></span>
        <span class="shop-buyer-list" id="lk-mlist"></span></label>`}
      <p class="muted small lk-staff-note" hidden>Staff lockers are free: no fee and no receipt.</p>
      <div class="lk-fee-part">
      ${lockMonthsHTML(1)}
      <div class="grid2">
        <label>Fee <span class="muted small">(Rs)</span><input name="amount" type="number" min="0" step="1" inputmode="numeric"></label>
        <label>Key deposit <span class="muted small">(Rs, given back later; optional)</span><input name="deposit" type="number" min="0" step="1" inputmode="numeric" placeholder="0"></label>
      </div>
      <p class="small lk-fee-note shop-price-note" hidden></p>
      ${lockMethodsHTML()}
      ${recvByHTML()}
      </div>
      <label>Note <span class="muted small">(optional)</span><input name="note" maxlength="200"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="lk-save">Give locker &amp; get receipt</button></div>
    </form>` });
  const f = body.querySelector('#lk-form');
  const cur = () => locker || LOCK.list.find(l => l.id === f.locker.value);
  const upd = lockFeeWire(f, () => Number(cur()?.rent || 0));
  f.locker?.addEventListener('change', () => { delete f.amount.dataset.touched; upd(); });
  let forStaff = false;
  if (!member) {
    body.querySelectorAll('[data-for]').forEach(bt => bt.addEventListener('click', async () => {
      forStaff = bt.dataset.for === 'staff';
      body.querySelectorAll('[data-for]').forEach(x => x.setAttribute('aria-selected', String(x === bt)));
      body.querySelector('.lk-staff-pick').hidden = !forStaff; body.querySelector('.lk-mem-pick').hidden = forStaff;
      body.querySelector('.lk-fee-part').hidden = forStaff; body.querySelector('.lk-staff-note').hidden = !forStaff;
      $('lk-save').textContent = forStaff ? 'Give locker' : 'Give locker & get receipt';
      if (forStaff && f.staff.options[0]?.value === '') {
        const { data, error } = await sb.rpc('locker_staff_list');
        if (error) { f.staff.innerHTML = '<option value="">Run 071_locker_staff.sql in Supabase</option>'; return; }
        const has = new Set(LOCK.uses.filter(u => u.staff_id).map(u => u.staff_id));
        f.staff.innerHTML = '<option value="">Choose…</option>' + (data || []).map(x => `<option value="${x.id}">${esc(x.full_name)}${x.id === ME.user.id ? ' (me)' : ''} · ${esc(ROLE_LABELS[x.role] || x.role)}${has.has(x.id) ? ' · has a locker' : ''}</option>`).join('');
        if ((data || []).some(x => x.id === ME.user.id) && !has.has(ME.user.id) && isBossRole(ME.role)) f.staff.value = ME.user.id;
      }
    }));
    const mbox = $('lk-mlist'), pill = () => { $('lk-mem-pill').innerHTML = mem ? `<span class="pill">${esc(mem.member_code || 'Member')}</span>` : ''; };
    $('lk-who').addEventListener('input', debounce(async e => {
      mem = null; pill();
      const q = e.target.value.trim().replace(/[%,()]/g, '');
      if (q.length < 2) { mbox.innerHTML = ''; return; }
      let r = sb.from('members').select('id, full_name, member_code, section, phone').eq('active', true).or(`full_name.ilike.%${q}%,member_code.ilike.%${q}%`).order('full_name').limit(6);
      const s2 = lockDesk() ? ME.section : cur()?.section; if (s2) r = r.eq('section', s2);
      const { data } = await r;
      mbox.innerHTML = (data || []).filter(m => !isOnlineId(m.id)).map(m => `<button type="button" data-m="${m.id}"><span class="sec-dot sec-${m.section}"></span>${esc(m.full_name)} <span class="muted small">${esc(m.member_code || '')}</span>${LOCK.uses.some(u => u.member_id === m.id) ? ' <span class="pill">has a locker</span>' : ''}</button>`).join('') || '<span class="muted small">No member found</span>';
      mbox.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => { mem = data.find(x => x.id === b.dataset.m); $('lk-who').value = mem.full_name; mbox.innerHTML = ''; pill(); }));
    }, 250));
  }
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const l = cur(); if (!l) return toast('Choose a locker', 'bad');
    if (forStaff) {
      if (!f.staff.value) return toast('Choose the staff member', 'bad');
      return busy($('lk-save'), 'Saving…', async () => {
        const { error } = await sb.rpc('locker_assign', { p_locker: l.id, p_staff: f.staff.value, p_note: f.note.value.trim() || null });
        if (error) return toast(isSetupErr(error) || /p_staff/.test(error.message || '') ? 'Run 071_locker_staff.sql in Supabase first' : errText(error), 'bad');
        toast(`Locker ${l.number} given to ${f.staff.selectedOptions[0].text.split(' · ')[0].replace(' (me)', '')}`, 'good');
        closeModal(); await lockLoad(); lockRefresh();
      });
    }
    if (!mem) return toast('Choose the member from the list', 'bad');
    await busy($('lk-save'), 'Saving…', async () => {
      const pd = lockPeriod(f, Number(l.rent));
      if (pd.need || (pd.until && pd.days < 1)) return toast('Choose a last day after the first day', 'bad');
      const { data, error } = await sb.rpc('locker_assign', { p_locker: l.id, p_member: mem.id, p_months: pd.mo, p_start: f.months.value === 'c' ? pd.start : null, p_until: pd.until, p_amount: f.amount.value === '' ? null : Number(f.amount.value),
        p_method: f.method.value, p_ref: f.ref.value.trim() || null, p_deposit: Number(f.deposit.value || 0), p_note: f.note.value.trim() || null, p_recv: f.recv_by?.value || ME.user.id });
      if (error) return toast(isSetupErr(error) || /p_until|p_start|function/i.test(error.message || '') ? 'Run 075_locker_dates.sql in Supabase first' : errText(error), 'bad');
      toast(`Locker ${l.number} given to ${mem.full_name}`, 'good');
      await lockLoad(); lockRefresh();
      if (data.sale) lockReceipt(data.sale); else { closeModal(); after && after(); }
    });
  });
}

function lockRenew(u, l, after) {
  const from = u.paid_until && u.paid_until >= todayISO() ? `after ${fmtDay(u.paid_until)}` : 'from today';
  const rfrom = u.paid_until && u.paid_until >= addDaysISO(todayISO(), -1) ? addDaysISO(u.paid_until, 1) : todayISO();
  const body = openModal({ title: `Locker ${esc(l.number)}: take fee`, body: `
    <form id="lk-rform" class="form" novalidate>
      <p class="muted small" style="margin:0"><b>${esc(lockHolder(u))}</b> · paid till ${u.paid_until ? fmtDay(u.paid_until) : '—'}. New months count ${from}.</p>
      ${lockMonthsHTML(1, rfrom)}
      <label>Fee <span class="muted small">(Rs)</span><input name="amount" type="number" min="0" step="1" inputmode="numeric"></label>
      <p class="small lk-fee-note shop-price-note" hidden></p>
      ${lockMethodsHTML()}
      ${recvByHTML()}
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="lk-rsave">Take fee &amp; get receipt</button></div>
    </form>` });
  const f = body.querySelector('#lk-rform');
  lockFeeWire(f, () => Number(l.rent), null, rfrom);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const pd = lockPeriod(f, Number(l.rent), rfrom);
    if (pd.need || (pd.until && pd.days < 1)) return toast(`Choose a last day after ${fmtDay(addDaysISO(rfrom, -1))}`, 'bad');
    if (f.amount.value === '' || Number(f.amount.value) <= 0) return toast('Enter the fee', 'bad');
    await busy($('lk-rsave'), 'Saving…', async () => {
      const { data, error } = await sb.rpc('locker_renew', { p_use: u.id, p_months: pd.mo, p_until: pd.until, p_amount: Number(f.amount.value),
        p_method: f.method.value, p_ref: f.ref.value.trim() || null, p_recv: f.recv_by?.value || ME.user.id });
      if (error) return toast(errText(error), 'bad');
      toast(`Locker ${l.number}: paid till ${fmtDay(data.use.paid_until)}`, 'good');
      await lockLoad(); lockRefresh(); lockReceipt(data.sale);
    });
  });
}

function lockRelease(u, l, after) {
  const body = openModal({ title: `Free locker ${esc(l.number)}`, body: `
    <form id="lk-fform" class="form" novalidate>
      <p style="margin:0">Take the key back from <b>${esc(lockHolder(u))}</b>? The locker becomes free.</p>
      ${Number(u.deposit) ? `<label class="check"><input type="checkbox" name="dep" checked> Key deposit of ${money(u.deposit)} given back</label>` : ''}
      <label>Note <span class="muted small">(optional)</span><input name="note" maxlength="200" placeholder="e.g. key returned, lock changed"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="lk-fsave">Free locker</button></div>
    </form>` });
  const f = body.querySelector('#lk-fform');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('lk-fsave'), 'Saving…', async () => {
      const { error } = await sb.rpc('locker_release', { p_use: u.id, p_note: f.note.value.trim() || null, p_deposit_back: f.dep ? f.dep.checked : null });
      if (error) return toast(errText(error), 'bad');
      toast(`Locker ${l.number} is free`, 'good');
      closeModal(); await lockLoad(); lockRefresh(); after && after();
    });
  });
}

function lockMove(u, l) {
  const free = LOCK.list.filter(x => x.id !== l.id && !x.out_of_order && !lockUse(x) && (!l.section || !x.section || x.section === l.section));
  if (!free.length) return toast('No other free locker', 'bad');
  const body = openModal({ title: `Move from locker ${esc(l.number)}`, body: `
    <form id="lk-mform" class="form" novalidate>
      <p class="muted small" style="margin:0">${esc(lockHolder(u))} keeps the same paid-till date.</p>
      <label>New locker<select name="to">${free.map(x => `<option value="${x.id}">${esc(x.number)} · ${money(x.rent)}/month</option>`).join('')}</select></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="lk-msave">Move</button></div>
    </form>` });
  const f = body.querySelector('#lk-mform');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('lk-msave'), 'Moving…', async () => {
      const { error } = await sb.rpc('locker_move', { p_use: u.id, p_to: f.to.value });
      if (error) return toast(errText(error), 'bad');
      toast(`Moved to locker ${LOCK.list.find(x => x.id === f.to.value)?.number}`, 'good');
      closeModal(); await lockLoad(); lockRefresh();
    });
  });
}

/* ---------- add / edit (administrator, manager) ---------- */
function lockSecSelect(v) {
  return `<select name="section"><option value="gents" ${v === 'gents' ? 'selected' : ''}>Gents</option><option value="ladies" ${v === 'ladies' ? 'selected' : ''}>Ladies</option><option value="" ${!v ? 'selected' : ''}>Both sections</option></select>`;
}
function lockAddRange(preset = 'custom') {
  const split = preset === 'split';
  const body = openModal({ title: 'Add lockers', body: `
    <form id="lk-aform" class="form" novalidate>
      <p class="muted small" style="margin:0">Adds numbered lockers in one go. Numbers already there are skipped. You can change any locker later in <b>Manage lockers</b>.</p>
      <fieldset class="lk-set"><legend>${split ? 'Gents lockers' : 'Lockers'}</legend>
        <div class="grid2"><label>From<input name="from" type="number" min="0" step="1" value="1" required></label><label>To<input name="to" type="number" min="0" step="1" value="${split ? 12 : 24}" required></label></div>
        <div class="grid2"><label>Section${lockSecSelect(split ? 'gents' : '')}</label><label>Letters before the number <span class="muted small">(optional)</span><input name="prefix" maxlength="4" value="${split ? 'G' : ''}" placeholder="e.g. G → G1, G2"></label></div>
      </fieldset>
      ${split ? `<fieldset class="lk-set"><legend>Ladies lockers</legend>
        <div class="grid2"><label>From<input name="from2" type="number" min="0" step="1" value="1"></label><label>To<input name="to2" type="number" min="0" step="1" value="12"></label></div>
        <label>Letters before the number<input name="prefix2" maxlength="4" value="L"></label>
      </fieldset>` : ''}
      <label>Monthly fee <span class="muted small">(Rs, the same for all; change single lockers later)</span><input name="rent" type="number" min="0" step="1" inputmode="numeric" required></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="lk-asave">Add lockers</button></div>
    </form>` });
  const f = body.querySelector('#lk-aform');
  f.rent.focus();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (f.rent.value === '') return toast('Enter the monthly fee', 'bad');
    await busy($('lk-asave'), 'Adding…', async () => {
      const runs = [{ from: f.from.value, to: f.to.value, sec: f.section.value || null, pre: f.prefix.value.trim() }];
      if (split && f.to2.value !== '') runs.push({ from: f.from2.value, to: f.to2.value, sec: 'ladies', pre: f.prefix2.value.trim() });
      let n = 0;
      for (const r of runs) {
        const { data, error } = await sb.rpc('locker_add_range', { p_from: Number(r.from), p_to: Number(r.to), p_section: r.sec, p_rent: Number(f.rent.value), p_prefix: r.pre });
        if (error) return toast(isSetupErr(error) ? 'Run 070_lockers.sql in Supabase first' : errText(error), 'bad');
        n += data || 0;
      }
      toast(n ? `${n} locker${n === 1 ? '' : 's'} added` : 'Those lockers are already there', n ? 'good' : '');
      closeModal(); route(true);
    });
  });
}

/* ---------- Manage: change many lockers at once ---------- */
function lockManage() {
  const rows = LOCK.list.slice().sort(lockSort);
  const body = openModal({ title: 'Manage lockers', wide: true, body: `
    <div class="lk-man">
      <div class="lk-man-all">
        <span class="muted small">For the ticked lockers:</span>
        <label>Section<select id="lkm-sec"><option value="-">No change</option><option value="">Both sections</option><option value="gents">Gents</option><option value="ladies">Ladies</option></select></label>
        <label>Monthly fee<input id="lkm-fee" type="number" min="0" step="1" placeholder="No change"></label>
        <button type="button" class="btn btn-ghost sm" id="lkm-apply">Apply</button>
        <button type="button" class="btn btn-ghost sm danger" id="lkm-del">Remove ticked</button>
      </div>
      <div class="table-wrap"><table class="table lk-man-t">
        <thead><tr><th><input type="checkbox" id="lkm-allck" aria-label="Tick all"></th><th>Number</th><th>Section</th><th class="num">Fee / month</th><th>Out of order</th><th>Now</th></tr></thead>
        <tbody>${rows.map(l => { const u = lockUse(l); return `<tr data-id="${l.id}">
          <td><input type="checkbox" class="lkm-ck" aria-label="Tick locker ${esc(l.number)}"></td>
          <td><input class="lkm-num" maxlength="12" value="${esc(l.number)}" aria-label="Number"></td>
          <td><select class="lkm-sec" aria-label="Section"><option value="" ${!l.section ? 'selected' : ''}>Both</option><option value="gents" ${l.section === 'gents' ? 'selected' : ''}>Gents</option><option value="ladies" ${l.section === 'ladies' ? 'selected' : ''}>Ladies</option></select></td>
          <td class="num"><input class="lkm-fee" type="number" min="0" step="1" value="${Number(l.rent)}" aria-label="Monthly fee"></td>
          <td><input type="checkbox" class="lkm-out" ${l.out_of_order ? 'checked' : ''} aria-label="Out of order"></td>
          <td class="small ${u ? '' : 'muted'}">${u ? esc(lockHolder(u)) : 'Free'}</td></tr>`; }).join('')}</tbody></table></div>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="lkm-more">＋ Add more</button><button type="button" class="btn btn-ghost" data-close>Close</button><button type="button" class="btn btn-primary" id="lkm-save">Save changes</button></div>
    </div>` });
  const ticked = () => [...body.querySelectorAll('tbody tr')].filter(tr => tr.querySelector('.lkm-ck').checked);
  body.querySelector('#lkm-allck').addEventListener('change', e => body.querySelectorAll('.lkm-ck').forEach(c => { c.checked = e.target.checked; }));
  body.querySelector('#lkm-apply').addEventListener('click', () => {
    const tr = ticked(); if (!tr.length) return toast('Tick the lockers first', 'bad');
    const sec = body.querySelector('#lkm-sec').value, fee = body.querySelector('#lkm-fee').value;
    tr.forEach(r => { if (sec !== '-') r.querySelector('.lkm-sec').value = sec; if (fee !== '') r.querySelector('.lkm-fee').value = fee; r.classList.add('changed'); });
    toast(`Changed ${tr.length} locker${tr.length === 1 ? '' : 's'}. Tap Save changes.`);
  });
  body.querySelectorAll('tbody input, tbody select').forEach(i => i.addEventListener('change', () => i.closest('tr').classList.add('changed')));
  body.querySelector('#lkm-more').addEventListener('click', () => lockAddRange());
  body.querySelector('#lkm-del').addEventListener('click', async e => {
    const tr = ticked(); if (!tr.length) return toast('Tick the lockers to remove', 'bad');
    const busyOnes = tr.filter(r => lockUse(LOCK.list.find(l => l.id === r.dataset.id)));
    if (busyOnes.length) return toast(`${busyOnes.length} of them ${busyOnes.length === 1 ? 'is' : 'are'} in use. Free ${busyOnes.length === 1 ? 'it' : 'them'} first (key back).`, 'bad');
    if (!confirmInline(e.currentTarget, `Remove ${tr.length}?`)) return;
    await busy(e.currentTarget, 'Removing…', async () => {
      for (const r of tr) {
        const l = LOCK.list.find(x => x.id === r.dataset.id);
        const { error } = await sb.rpc('locker_save', { p_id: l.id, p_number: l.number, p_section: l.section, p_rent: Number(l.rent), p_note: l.note, p_out: l.out_of_order, p_active: false });
        if (error) return toast(`${l.number}: ${errText(error)}`, 'bad');
      }
      toast(`${tr.length} locker${tr.length === 1 ? '' : 's'} removed`, 'good'); closeModal(); route(true);
    });
  });
  body.querySelector('#lkm-save').addEventListener('click', e => busy(e.currentTarget, 'Saving…', async () => {
    const ch = [...body.querySelectorAll('tbody tr.changed')];
    if (!ch.length) return toast('Nothing changed');
    for (const r of ch) {
      const l = LOCK.list.find(x => x.id === r.dataset.id), num = r.querySelector('.lkm-num').value.trim();
      if (!num) return toast('A locker number is empty', 'bad');
      const { error } = await sb.rpc('locker_save', { p_id: l.id, p_number: num, p_section: r.querySelector('.lkm-sec').value || null,
        p_rent: Number(r.querySelector('.lkm-fee').value || 0), p_note: l.note, p_out: r.querySelector('.lkm-out').checked, p_active: true });
      if (error) return toast(`${l.number}: ${errText(error)}`, 'bad');
    }
    toast(`${ch.length} locker${ch.length === 1 ? '' : 's'} saved`, 'good'); closeModal(); route(true);
  }));
}
function lockEdit(l) {
  const inUse = !!lockUse(l);
  const body = openModal({ title: `Edit locker ${esc(l.number)}`, body: `
    <form id="lk-eform" class="form" novalidate>
      <div class="grid2"><label>Number<input name="number" maxlength="12" value="${esc(l.number)}" required></label><label>Section${lockSecSelect(l.section)}</label></div>
      <label>Monthly fee <span class="muted small">(Rs)</span><input name="rent" type="number" min="0" step="1" value="${Number(l.rent)}" required></label>
      <label>Note <span class="muted small">(optional)</span><input name="note" maxlength="120" value="${esc(l.note || '')}" placeholder="e.g. big locker, top row"></label>
      <label class="check"><input type="checkbox" name="out" ${l.out_of_order ? 'checked' : ''}> Out of order (can’t be given)</label>
      <div class="btn-row end">${inUse ? '' : '<button type="button" class="btn btn-ghost danger" id="lk-del">Remove locker</button>'}<button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="lk-esave">Save</button></div>
    </form>` });
  const f = body.querySelector('#lk-eform');
  const save = async active => {
    const { error } = await sb.rpc('locker_save', { p_id: l.id, p_number: f.number.value.trim(), p_section: f.section.value || null, p_rent: Number(f.rent.value || 0),
      p_note: f.note.value.trim() || null, p_out: f.out.checked, p_active: active });
    if (error) return toast(errText(error), 'bad');
    toast(active ? 'Locker saved' : `Locker ${l.number} removed`, 'good'); closeModal(); route(true);
  };
  f.addEventListener('submit', e => { e.preventDefault(); busy($('lk-esave'), 'Saving…', () => save(true)); });
  body.querySelector('#lk-del')?.addEventListener('click', e => { if (confirmInline(e.currentTarget, 'Remove for good?')) save(false); });
}

/* ---------- member card: Locker switch ---------- */
async function memberLockerBlock(mem, body) {
  const desk = ME.role === 'front_desk' && (!ME.section || !mem.section || ME.section === mem.section);
  if ((!isBossRole(ME.role) && !desk) || !mem.active) return;
  const { data, error } = await sb.from('locker_uses').select('*, lockers(*)').eq('member_id', mem.id).is('ended_at', null);
  if (!body.isConnected) return;
  if (error) return;                                  // lockers not set up yet: show nothing
  const u = (data || [])[0], l = u?.lockers;
  const box = document.createElement('div');
  box.className = 'mapp-box lk-box';
  const t = todayISO(), due = u && Number(l?.rent) > 0 && (!u.paid_until || u.paid_until < t);
  box.innerHTML = `
    <span><strong>Locker</strong> ${u ? `<span class="pill ${due ? 'pill-red' : 'pill-green'}">No. ${esc(l.number)}</span>` : ''}<br>
      <span class="muted small">${u ? (u.paid_until ? `${due ? 'Fee overdue since' : 'Fee paid till'} ${fmtDay(u.paid_until)}` : 'Fee not paid') + ` · ${money(l.rent)} a month${(data || []).length > 1 ? ` · also ${data.slice(1).map(x => x.lockers.number).join(', ')}` : ''}` : 'Switch on to give this member a locker and take the monthly fee.'}</span></span>
    <span class="btn-row">${u ? '<button class="btn btn-ghost sm" id="lk-m-fee">Take fee</button>' : ''}
      <label class="switch" title="${u ? 'Switch off: key back, locker free' : 'Give a locker'}"><input type="checkbox" id="lk-m-on" ${u ? 'checked' : ''} aria-label="Locker"><span class="track"></span></label></span>`;
  const facts = body.querySelector('dl.facts');
  facts ? facts.before(box) : body.append(box);
  const back = () => openMember(mem.id);
  box.querySelector('#lk-m-fee')?.addEventListener('click', async () => { await lockLoad(); lockRenew(u, l, back); });
  box.querySelector('#lk-m-on').addEventListener('change', async e => {
    e.target.checked = !!u;                           // the form decides; the card redraws after
    await lockLoad();
    if (u) lockRelease(u, l, back); else lockAssign({ member: mem, after: back });
  });
}
