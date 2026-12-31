// Members: Gents / Ladies sections, search, registration, renewal, payments
const MEM = { section: null, filter: 'all', q: '', rows: [], plans: null, f: { plan: '', dateKind: 'join', from: '', to: '', code: '', receipt: '', fee: '', pt: '', sort: 'name' }, extra: {}, receiptIds: null, showFilters: false, recent: { kind: '', days: 7 }, renewals: null };

const canWrite = () => isBossRole(ME.role) || ME.role === 'front_desk';
// fees and receipts: the administrator, managers and receptionists can correct them (077); everyone but the administrator gives a reason and the administrator and managers are told
const canEditFee = () => canWrite();
const isOwner = () => isBossRole(ME.role);
// everything a member still owes (all memberships, once 014 is run)
const owedOf = s => Math.max(Number(s?.total_owed) || 0, Number(s?.balance) || 0);   // owner or manager: discounts, approvals, plans
// A full name has at least two words (first and last name)
const singleName = n => (n || '').trim().split(/\s+/).filter(Boolean).length < 2;
// Under a name box: warn while typing; on save, a one-word name is stopped unless ticked as really one name
function wireFullName(form, input) {
  if (!input) return () => true;
  input.insertAdjacentHTML('afterend', `<div class="name-warn" hidden><span>⚠ Write the full name (first and last name).</span>
    <label class="check small"><input type="checkbox" class="one-name-ok"> This person really has only one name</label></div>`);
  const box = input.nextElementSibling;
  const upd = () => { box.hidden = !input.value.trim() || !singleName(input.value); input.classList.toggle('f-check', !box.hidden); };
  input.addEventListener('input', upd); input.addEventListener('blur', upd); upd();
  return () => !singleName(input.value) || box.querySelector('.one-name-ok').checked;
}
const mySections = () => (ME.role === 'front_desk' && ME.section) ? [ME.section] : ['gents', 'ladies'];

async function loadPlans(force = false) {
  if (MEM.plans && !force) return MEM.plans;
  const { data, error } = await sb.from('plans').select('*').eq('active', true).order('price');
  if (error) throw error;
  return (MEM.plans = data || []);
}

// =====================================================================
// List screen
// =====================================================================
VIEWS.members = {
  title: 'Members',
  async render(el) {
    const secs = mySections();
    if (!secs.includes(MEM.section)) {
      let saved = null; try { saved = sessionStorage.getItem('gg-sec'); } catch (_) {}
      MEM.section = secs.includes(saved) ? saved : secs[0];
    }
    el.innerHTML = `
      <div class="mem-top">
        ${secs.length > 1
          ? `<div class="seg" role="tablist" aria-label="Section">${secs.map(s => `
              <button role="tab" data-sec="${s}" aria-selected="${s === MEM.section}">${SECTION_LABEL[s]} <span class="seg-n" id="n-${s}"></span></button>`).join('')}</div>`
          : `<span class="sec-badge sec-${MEM.section}">${SECTION_LABEL[MEM.section]} section</span>`}
        ${canWrite() ? `<div class="mem-actions">
          ${typeof dayPassBtn === 'function' ? dayPassBtn('mem-pass') : ''}
          <button class="btn btn-ghost mem-scan" id="scan-form">
          <svg viewBox="0 0 24 24" aria-hidden="true" class="ic"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <span>Scan <span class="hide-sm">paper </span>form</span></button>
          ${isBossRole(ME.role) ? `<button class="btn btn-ghost mem-imp" id="imp-open" title="Add many members at once from an Excel sheet">
          <svg viewBox="0 0 24 24" aria-hidden="true" class="ic"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6 M8 13l4 5 M12 13l-4 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span>Import <span class="hide-sm">from </span>Excel</span></button>` : ''}
          <button class="btn btn-primary mem-reg" id="new-reg">＋ New <span class="hide-sm">registration</span><span class="show-sm">member</span></button>
        </div>` : ''}
      </div>
      <div id="scan-hint"></div>
      <div class="mem-tools">
        <div class="mem-search-row">
          <input type="search" id="mem-q" placeholder="Search anything: name, phone, plan, receipt, finger ID…" value="${esc(MEM.q)}" aria-label="Search members">
          <button class="btn btn-ghost" id="mf-toggle" aria-expanded="${MEM.showFilters}">Filters <span class="seg-n" id="mf-count"></span></button>
        </div>
        <div class="mem-recent" id="mem-recent"></div>
        <div class="chips" id="mem-chips" role="group" aria-label="Status"></div>
        <div class="mem-filters" id="mem-filters" ${MEM.showFilters ? '' : 'hidden'}>
          <label>Plan<select id="mf-plan"><option value="">Any plan</option></select></label>
          <label>Membership no.<input id="mf-code" inputmode="numeric" placeholder="e.g. 12 or GG-0012" value="${esc(MEM.f.code)}"></label>
          <label>Receipt no.<input id="mf-receipt" inputmode="numeric" placeholder="Paper or app receipt" value="${esc(MEM.f.receipt)}"></label>
          <label>Fees<select id="mf-fee"><option value="">Any</option><option value="owes" ${MEM.f.fee === 'owes' ? 'selected' : ''}>Owes money</option><option value="paid" ${MEM.f.fee === 'paid' ? 'selected' : ''}>Fully paid</option></select></label>
          <label>Personal training<select id="mf-pt"><option value="">Any</option></select></label>
          <label>Date<select id="mf-dkind">
            <option value="join" ${MEM.f.dateKind === 'join' ? 'selected' : ''}>Joined</option>
            <option value="start" ${MEM.f.dateKind === 'start' ? 'selected' : ''}>Membership started</option>
            <option value="end" ${MEM.f.dateKind === 'end' ? 'selected' : ''}>Membership ends</option>
            <option value="receipt" ${MEM.f.dateKind === 'receipt' ? 'selected' : ''}>Receipt date</option></select></label>
          <div class="mf-dates"><label>From<input type="date" id="mf-from" value="${MEM.f.from}"></label><label>To<input type="date" id="mf-to" value="${MEM.f.to}"></label></div>
          <label>Sort by<select id="mf-sort">
            ${[['name', 'Name A–Z'], ['code', 'Membership no.'], ['newest', 'Newest first'], ['ending', 'Ending soonest'], ['owed', 'Owes most']].map(([k, l]) => `<option value="${k}" ${MEM.f.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <div class="mf-actions"><button class="btn btn-ghost sm" id="mf-clear">Clear filters</button><button class="btn btn-ghost sm" id="mf-csv">Download list (Excel)</button></div>
        </div>
      </div>
      <div class="panel list-panel" id="mem-list"><div class="charging"><span></span></div></div>`;

    el.querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => {
      MEM.section = b.dataset.sec; try { sessionStorage.setItem('gg-sec', MEM.section); } catch (_) {}
      el.querySelectorAll('[data-sec]').forEach(x => x.setAttribute('aria-selected', x === b));
      if (typeof redrawDayPassBtns === 'function') redrawDayPassBtns();
      loadMembers();
    }));
    $('new-reg')?.addEventListener('click', () => openRegistration());
    $('scan-form')?.addEventListener('click', openScan);
    $('imp-open')?.addEventListener('click', () => openImport());
    if (isBossRole(ME.role)) sb.from('paper_scans').select('id', { count: 'exact', head: true }).eq('status', 'to_check').then(({ count }) => {
      if (count && $('scan-hint')) {
        $('scan-hint').innerHTML = `<button class="hint hint-link btn-reset" id="scan-queue"><strong>${count} paper form${count === 1 ? '' : 's'} sent to you to check</strong><span>Check now →</span></button>`;
        $('scan-queue').addEventListener('click', openScanQueue);
      }
    });
    $('mem-q').addEventListener('input', debounce(e => { MEM.q = e.target.value; drawList(); searchAppReceipts(); }, 150));
    $('mf-toggle').addEventListener('click', e => { MEM.showFilters = !MEM.showFilters; $('mem-filters').hidden = !MEM.showFilters; e.currentTarget.setAttribute('aria-expanded', MEM.showFilters); });
    const setF = (k, v) => { MEM.f[k] = v; drawList(); };
    $('mf-plan').addEventListener('change', e => setF('plan', e.target.value));
    $('mf-code').addEventListener('input', debounce(e => setF('code', e.target.value.trim()), 200));
    $('mf-receipt').addEventListener('input', debounce(e => { MEM.f.receipt = e.target.value.trim(); findReceipt(); }, 300));
    $('mf-fee').addEventListener('change', e => setF('fee', e.target.value));
    $('mf-pt').addEventListener('change', e => setF('pt', e.target.value));
    $('mf-dkind').addEventListener('change', e => setF('dateKind', e.target.value));
    $('mf-from').addEventListener('change', e => setF('from', e.target.value));
    $('mf-to').addEventListener('change', e => setF('to', e.target.value));
    $('mf-sort').addEventListener('change', e => { MEM.colSort = null; setF('sort', e.target.value); });
    $('mf-clear').addEventListener('click', () => {
      MEM.f = { plan: '', dateKind: 'join', from: '', to: '', code: '', receipt: '', fee: '', pt: '', sort: 'name' }; MEM.receiptIds = null; MEM.filter = 'all'; MEM.q = ''; MEM.recent.kind = '';
      route(true);
    });
    $('mf-csv').addEventListener('click', () => {
      const rows = filteredMembers();
      downloadCSV(`members-${MEM.section}-${todayISO()}.csv`, [
        ['S.No.', 'Membership no.', 'Name', 'Phone', 'Section', 'Plan', 'Start', 'End', 'Status', 'Owes', 'Joined', 'Gym receipt no.', 'Personal training', 'Trainer', 'Giants Plus until'],
        ...rows.map((r, i) => [i + 1, r.member_code || '', r.full_name, r.phone || '', SECTION_LABEL[r.section] || '', r.plan_name || '', r.start_date || '', r.end_date || '',
          { active: 'Active', expiring_soon: 'Ending soon', expired: 'Expired', pending: 'Awaiting approval', no_plan: 'No plan', removed: 'Removed', rejected: 'Rejected' }[r.status] || r.status,
          owedOf(r) || '', r.join_date || '', MEM.extra[r.member_id]?.paper_receipt_no || '', onPT(r) ? 'Yes' : '', onPT(r) ? ptTrainer(r) : '', plusTill(r)])]);
    });
    await loadMembers();
  },
};

// Giants Plus: who has PAID days running today (the free offer doesn't count, or everyone would be marked).
// Left out: switched off since paying (085), or hidden for the member or their group (084)
async function loadPlusPaid() {
  const t = todayISO(), sec = MEM.section, no = () => ({});
  const [pd, st, g] = await Promise.all([
    sb.from('member_plus').select('member_id, end_date, created_at').lte('start_date', t).gte('end_date', t).then(r => r, no),
    sb.from('members').select('id, plus_blocked, plus_off_at').eq('section', sec).or('plus_blocked.eq.true,plus_off_at.not.is.null').then(r => r, no),
    sb.from('gyms').select('plus_block').eq('id', ME.gym.id).single().then(r => r, no)]);
  const out = {}, stop = Object.fromEntries((st?.data || []).map(x => [x.id, x])), grp = g?.data?.plus_block;
  if (grp !== 'all' && grp !== sec) (pd?.data || []).forEach(x => {
    const k = stop[x.member_id];
    if (k && (k.plus_blocked || (k.plus_off_at && new Date(x.created_at) <= new Date(k.plus_off_at)))) return;
    if (!out[x.member_id] || x.end_date > out[x.member_id]) out[x.member_id] = x.end_date;
  });
  return out;
}
const plusTill = r => r.status === 'removed' ? '' : MEM.plusPaid?.[r.member_id] || '';

// Personal training: on or off, and with which trainer
async function loadStaffNames() {
  if (MEM.staffNames) return;
  const { data } = await sb.from('staff').select('id, full_name');
  if (data) MEM.staffNames = Object.fromEntries(data.map(x => [x.id, x.full_name]));
}
const onPT = r => !!MEM.extra?.[r.member_id]?.pt_active;
const ptTrainer = r => { const t = MEM.extra?.[r.member_id]?.pt_trainer; return t ? MEM.staffNames?.[t] || '' : ''; };
function fillPtFilter() {
  const el = $('mf-pt'); if (!el) return;
  const pt = MEM.rows.filter(r => onPT(r) && r.status !== 'removed'), ids = [...new Set(pt.map(r => MEM.extra[r.member_id].pt_trainer).filter(Boolean))];
  const opts = [['', 'Any'], ['yes', 'On personal training'], ...ids.map(id => [id, `With ${MEM.staffNames?.[id] || 'a trainer'}`]).sort((a, b) => a[1].localeCompare(b[1])),
    ...(pt.some(r => !MEM.extra[r.member_id].pt_trainer) ? [['none', 'No trainer chosen yet']] : []), ['no', 'Not on personal training']];
  if (!opts.some(o => o[0] === MEM.f.pt)) MEM.f.pt = '';
  el.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}" ${v === MEM.f.pt ? 'selected' : ''}>${esc(l)}</option>`).join('');
}
const ptMatch = (r, v) => !v || (v === 'yes' ? onPT(r) : v === 'no' ? !onPT(r) : onPT(r) && (v === 'none' ? !MEM.extra[r.member_id].pt_trainer : MEM.extra[r.member_id].pt_trainer === v));

async function loadMembers() {
  const list = $('mem-list'); if (!list) return;
  list.innerHTML = '<div class="charging"><span></span></div>';
  const [rows, counts] = await Promise.all([
    sb.from('member_status').select('*').eq('section', MEM.section).order('full_name').limit(2000),
    Promise.all(mySections().map(s => sb.from('member_status').select('member_id', { count: 'exact', head: true }).eq('section', s).neq('status', 'rejected'))),
  ]);
  if (rows.error) { list.innerHTML = `<p class="empty">${esc(errText(rows.error))}</p>`; return; }
  MEM.rows = (rows.data || []).filter(r => !isSelfId(r.member_id));   // 076: the administrator's private workout profile stays out
  // gym receipt no. / date for the filters (once 021 is run)
  MEM.extra = {};
  const [ex, fp] = await Promise.all([
    sb.from('members').select('id, paper_receipt_no, paper_receipt_date, bio_id, emergency_contact_name, emergency_contact_phone, notes, pt_active, pt_trainer').eq('section', MEM.section)
      .then(r => r.error ? sb.from('members').select('id, paper_receipt_no, paper_receipt_date, bio_id, emergency_contact_name, emergency_contact_phone, notes').eq('section', MEM.section) : r)
      .then(r => r.error ? sb.from('members').select('id, paper_receipt_no, paper_receipt_date').eq('section', MEM.section) : r),
    sb.rpc('bio_fp_status').then(r => r, () => ({}))]);
  if (!ex.error) (ex.data || []).forEach(x => { MEM.extra[x.id] = x; });
  MEM.fp = fp?.data || null;   // what the fingerprint machine last reported
  [MEM.plusPaid] = await Promise.all([loadPlusPaid().catch(() => ({})), loadStaffNames()]);
  // latest app receipt for each member in this list
  MEM.lastRc = {};
  const ids = MEM.rows.map(r => r.member_id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await sb.from('payments').select('member_id, receipt_no, paid_at').in('member_id', ids.slice(i, i + 200)).order('paid_at', { ascending: false });
    (data || []).forEach(x => { if (!MEM.lastRc[x.member_id]) MEM.lastRc[x.member_id] = x; });
  }
  if (isOwner()) {   // removed members (hidden from the normal lists) so they can be restored or deleted
    const { data: gone } = await sb.from('members').select('id, full_name, member_code, phone, section').eq('section', MEM.section).eq('active', false).order('full_name');
    MEM.rows.push(...(gone || []).filter(g => !isOnlineId(g.id)).map(g => ({ member_id: g.id, full_name: g.full_name, member_code: g.member_code, phone: g.phone, section: g.section, status: 'removed', balance: 0 })));
  }
  mySections().forEach((s, i) => { const n = $(`n-${s}`); if (n) n.textContent = counts[i].count == null ? '' : Math.max(0, counts[i].count - (TEST_SEC[s] || 0)); });
  const ps = $('mf-plan');
  if (ps) { const names = [...new Set(MEM.rows.map(r => r.plan_name).filter(Boolean))].sort(); ps.innerHTML = '<option value="">Any plan</option>' + names.map(n => `<option ${MEM.f.plan === n ? 'selected' : ''}>${esc(n)}</option>`).join(''); }
  fillPtFilter();
  if (MEM.f.receipt) await findReceipt(true);
  if (MEM.recent.kind === 'renewed') { MEM.renewals = null; return loadRenewals(); }
  drawList();
}

// Edit details: the member's most recent scanned paper form / receipt beside the form, with zoom
async function showLastScan(body, memberId) {
  const box = body.querySelector('#ed-photo'); if (!box) return;
  const { data } = await sb.from('paper_scans').select('id, image_path, kind, created_at').eq('member_id', memberId).order('created_at', { ascending: false }).limit(5);
  if (!data?.length || !box.isConnected) return;
  const urls = await Promise.all(data.map(x => sb.storage.from('paper-forms').createSignedUrl(x.image_path, 3600).then(r => r.data?.signedUrl || '', () => '')));
  const list = data.map((x, i) => ({ ...x, url: urls[i] })).filter(x => x.url);
  if (!list.length || !box.isConnected) return;
  const label = x => `${x.kind === 'membership_form' ? 'Membership form' : 'Receipt'} · scanned ${fmtDay(String(x.created_at).slice(0, 10))}`;
  const draw = i => {
    const x = list[i];
    box.innerHTML = `
      <div class="ed-photo-head"><b>${i === 0 ? 'Last scanned' : 'Earlier scan'}</b> <span class="muted small">${label(x)}</span>
        ${list.length > 1 ? `<span class="ed-photo-nav"><button type="button" class="btn btn-ghost sm" data-sp="${i + 1}" ${i + 1 >= list.length ? 'disabled' : ''}>Older</button><button type="button" class="btn btn-ghost sm" data-sp="${i - 1}" ${i === 0 ? 'disabled' : ''}>Newer</button></span>` : ''}</div>
      <div class="zoom-frame" tabindex="0" aria-label="Scanned paper. Pinch, scroll or use the buttons to zoom; drag to move.">
        <img src="${esc(x.url)}" alt="${label(x)}" draggable="false">
        <div class="zoom-tools">
          <button type="button" data-z="out" aria-label="Zoom out">−</button><span id="sc-zlevel">100%</span><button type="button" data-z="in" aria-label="Zoom in">+</button>
          <button type="button" data-z="fit" aria-label="Fit the whole page">Fit</button><button type="button" data-z="hide" class="z-hide" aria-label="Make the photo smaller">▲</button>
        </div>
      </div>
      <a class="muted small" href="${esc(x.url)}" target="_blank" rel="noopener">Open full size</a>`;
    makeZoomable(box.querySelector('.zoom-frame'));
    box.querySelectorAll('[data-sp]').forEach(b => b.addEventListener('click', () => draw(Number(b.dataset.sp))));
  };
  box.hidden = false;
  body.querySelector('#ed-wrap').classList.add('with-photo');
  $('modal')?.querySelector('.modal')?.classList.add('xwide');
  draw(0);
}

// A name-only member is complete once they have a phone number and a plan
async function maybeComplete(memberId) {
  const [{ data: m }, { count }] = await Promise.all([
    sb.from('members').select('phone, details_pending').eq('id', memberId).maybeSingle(),
    sb.from('subscriptions').select('id', { count: 'exact', head: true }).eq('member_id', memberId),
  ]);
  if (m?.details_pending && m.phone && count) await sb.from('members').update({ details_pending: false }).eq('id', memberId);
}

// Most recent receipt: the app's latest payment receipt, and the gym's paper receipt number if one was typed.
// The ⇅ button in the column heading swaps which one is on top (remembered on this device).
function rcAppFirst() { try { return localStorage.getItem('gg-rc-order') === 'app'; } catch { return false; } }
function toggleRcOrder(e) {
  e?.stopPropagation();
  try { localStorage.setItem('gg-rc-order', rcAppFirst() ? 'gym' : 'app'); } catch {}
  drawList();
}
function rcHeadHTML() {
  const app = rcAppFirst();
  return `<span class="rc-head">Last receipt<button type="button" class="rc-swap ${app ? 'flip' : ''}" onclick="toggleRcOrder(event)"
    title="Swap: show ${app ? 'gym' : 'app'} receipt no. on top" aria-label="Swap which receipt number is on top">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg>
  </button><small>${app ? 'App no. on top' : 'Gym no. on top'}</small></span>`;
}
function lastRcText(r) {
  const a = MEM.lastRc?.[r.member_id], g = MEM.extra?.[r.member_id]?.paper_receipt_no;
  const parts = [g ? `Gym No. ${esc(g)}` : '', a ? `App No. ${a.receipt_no}` : ''];
  if (rcAppFirst()) parts.reverse();
  return parts.filter(Boolean).join(' · ');
}
// "Already a member?" box (registration and scan): each match's last receipt, as on the member's card
async function prevReceipts(ids) {
  const out = {};
  await Promise.all(ids.map(async id => {
    const [{ data: m }, { data: p }] = await Promise.all([
      sb.from('members').select('paper_receipt_no, paper_receipt_date').eq('id', id).maybeSingle(),
      sb.from('payments').select('receipt_no, paid_at').eq('member_id', id).order('paid_at', { ascending: false }).limit(1)]);
    const a = p?.[0], g = m?.paper_receipt_no;
    const gym = g ? `<b>Gym No. ${esc(g)}</b>${m.paper_receipt_date ? ` · ${fmtDay(m.paper_receipt_date)}` : ''}` : '';
    const app = a ? `${g ? 'App' : '<b>App'} No. ${esc(String(a.receipt_no))}${g ? '' : '</b>'} · ${fmtDay(a.paid_at)}` : '';
    out[id] = `<span class="prev-rc">Last receipt: ${[gym, app].filter(Boolean).join('<br>') || 'none yet'}</span>`;
  }));
  return out;
}
function lastRcCell(r) {
  const a = MEM.lastRc?.[r.member_id], g = MEM.extra?.[r.member_id]?.paper_receipt_no;
  if (!a && !g) return '<span class="muted">—</span>';
  const day = a ? `<span class="muted small">${new Date(a.paid_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>` : '';
  const gymL = g ? `Gym No. ${esc(g)}` : '', appL = a ? `App No. ${a.receipt_no}` : '';
  const [top, bottom] = rcAppFirst() ? [appL, gymL] : [gymL, appL];
  const lines = [];
  if (top) lines.push(`<b>${top}</b>`);
  if (bottom) lines.push(top ? `<span class="muted small">${bottom}</span>` : `<b>${bottom}</b>`);
  if (day) lines.push(day);
  return lines.join('<br>');
}

// Search box: receipt no. typed as 2818, "R 2818", "rcpt 2818" or "no. 2818"
const rcQuery = q => { const t = rcStrip(q); return /^[a-z]*-?\d/i.test(t) ? t : q.trim().toLowerCase(); };
const rcStrip = q => q.replace(/^\s*(?:(?:app|gym)\s*)?(?:(?:receipt|rcpt|rec|r)\.?\s*(?:no\.?|#)?|no\.?|#)?\s*[-:#]?\s*/i, '').trim().toLowerCase();
function rcMatch(r, q) {
  const n = rcQuery(q); if (!n) return false;
  const only = /^\s*app/i.test(q) ? 'app' : /^\s*gym/i.test(q) ? 'gym' : '';
  const paper = (MEM.extra?.[r.member_id]?.paper_receipt_no || '').toLowerCase().trim();
  if (paper && paper === n) return only !== 'app';
  if (only === 'gym') return false;
  if (/^\d+$/.test(n) && String(MEM.lastRc?.[r.member_id]?.receipt_no ?? '') === n) return true;
  return !!MEM.qRcIds?.has(r.member_id) && MEM.qRcFor === n;
}
// older app receipts (not just the latest one on the list)
async function searchAppReceipts() {
  const n = rcQuery(MEM.q || '');
  if (!/^\d{1,9}$/.test(n)) { MEM.qRcIds = null; MEM.qRcFor = ''; return; }
  if (MEM.qRcFor === n) return;
  const { data } = await sb.from('payments').select('member_id').eq('receipt_no', Number(n));
  if (rcQuery(MEM.q || '') !== n) return;   // typing moved on
  MEM.qRcIds = new Set((data || []).map(x => x.member_id)); MEM.qRcFor = n;
  if (MEM.qRcIds.size) drawList();
}

// Receipt no.: the gym's paper receipt (on the member) or the app's receipt number (on a payment)
async function findReceipt(quiet) {
  const q = MEM.f.receipt.replace(/^no\.?\s*/i, '').trim();
  MEM.receiptIds = null;
  if (q) {
    const ids = new Set(Object.values(MEM.extra).filter(x => (x.paper_receipt_no || '').toLowerCase() === q.toLowerCase()).map(x => x.id));
    if (/^\d+$/.test(q)) {
      const { data } = await sb.from('payments').select('member_id').eq('receipt_no', Number(q));
      (data || []).forEach(x => ids.add(x.member_id));
    }
    MEM.receiptIds = ids;
  }
  if (!quiet) drawList();
}

// ---------- Search: everything shown about a member ----------
const STATUS_WORDS = { active: 'active', expiring_soon: 'ending soon expiring', expired: 'expired', pending: 'pending awaiting approval', no_plan: 'no plan', removed: 'removed', rejected: 'rejected' };
const digitsOf = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('0092')) d = d.slice(2); if (d.startsWith('92') && d.length === 12) d = '0' + d.slice(2); return d; };
function searchText(r) {
  const x = MEM.extra?.[r.member_id] || {};
  return [r.full_name, r.member_code, r.plan_name, STATUS_WORDS[r.status], owedOf(r) > 0 ? 'fee due owes balance' : '',
    r.details_pending ? 'needs details' : '', x.emergency_contact_name, x.notes, x.pt_active ? 'pt personal training trainer ' + (MEM.staffNames?.[x.pt_trainer] || '') : '',
    r.gender].filter(Boolean).join(' ').toLowerCase();
}
// one word or number of the search: does this member match it?
function wordMatch(r, w, hay) {
  if (!/^\d+$/.test(w)) return hay.includes(w);
  {
    const x = MEM.extra?.[r.member_id] || {}, n = Number(w);
    if (Number((r.member_code || '').replace(/\D/g, '')) === n) return true;      // member no.
    if (x.bio_id != null && Number(x.bio_id) === n) return true;                    // finger ID
    if (rcMatch(r, w)) return true;                                                 // gym / app receipt
    const d = digitsOf(w);
    if (d.length >= 3 && (digitsOf(r.phone).includes(d) || digitsOf(x.emergency_contact_phone).includes(d))) return true;
  }
  return false;
}
function searchMatch(r, q) {
  if (!q) return true;
  if (rcMatch(r, q)) return true;                                                   // "R.No 2818", "App No 101"…
  const fm = q.match(/^(?:finger|fp|bio|machine)\s*(?:id|no\.?)?\s*[:#-]?\s*(\d+)$/i);
  if (fm) { const b = MEM.extra?.[r.member_id]?.bio_id; return b != null && Number(b) === Number(fm[1]); }
  const qd = digitsOf(q);
  if (/^[\d\s+()-]+$/.test(q) && qd.length >= 7) return digitsOf(r.phone).includes(qd) || digitsOf(MEM.extra?.[r.member_id]?.emergency_contact_phone).includes(qd);
  const hay = searchText(r);
  if (/\D/.test(q.replace(/\s/g, '')) && hay.includes(q)) return true;
  return q.split(/\s+/).filter(Boolean).every(w => wordMatch(r, w, hay));
}

function filteredMembers() {
  const fn = (FILTERS.find(f => f[0] === MEM.filter) || FILTERS[0])[2];
  const q = MEM.q.trim().toLowerCase(), qd = q.replace(/\D/g, ''), F = MEM.f;
  const code = F.code.toLowerCase().replace(/\s/g, ''), codeNum = code.replace(/\D/g, '');
  const dateOf = r => ({ join: r.join_date || (r.created_at || '').slice(0, 10), start: r.start_date, end: r.end_date, receipt: MEM.extra[r.member_id]?.paper_receipt_date }[F.dateKind] || '');
  const rows = MEM.rows.filter(fn).filter(r => searchMatch(r, q)
    && (!F.plan || r.plan_name === F.plan)
    && (!code || (r.member_code || '').toLowerCase() === code || (codeNum && Number((r.member_code || '').replace(/\D/g, '')) === Number(codeNum)))
    && (!MEM.receiptIds || MEM.receiptIds.has(r.member_id))
    && (!F.fee || (F.fee === 'owes' ? owedOf(r) > 0 : owedOf(r) <= 0))
    && ptMatch(r, F.pt)
    && (!F.from || (dateOf(r) && dateOf(r) >= F.from))
    && (!F.to || (dateOf(r) && dateOf(r) <= F.to))
    && (!MEM.recent.kind || (MEM.recent.kind === 'added' ? addedOn(r) >= recentFrom() : renewedOn(r) >= recentFrom())));
  const num = r => Number((r.member_code || '').replace(/\D/g, '')) || 0;
  const sorters = {
    name: (a, b) => a.full_name.localeCompare(b.full_name),
    code: (a, b) => num(a) - num(b),
    newest: (a, b) => (b.join_date || b.created_at || '').localeCompare(a.join_date || a.created_at || '') || num(b) - num(a),
    ending: (a, b) => (a.end_date || '9999').localeCompare(b.end_date || '9999'),
    owed: (a, b) => owedOf(b) - owedOf(a),
  };
  rows.sort(sorters[F.sort] || sorters.name);
  // Recent: newest first
  if (MEM.recent.kind === 'added') rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  if (MEM.recent.kind === 'renewed') rows.sort((a, b) => renewedOn(b).localeCompare(renewedOn(a)) || String(MEM.renewals[b.member_id]?.at || '').localeCompare(String(MEM.renewals[a.member_id]?.at || '')));
  // A column heading tapped in the list overrides the sort in Filters
  const C = MEM.colSort;
  if (C && C.key !== 'sno') {
    const rank = { pending: 0, expiring_soon: 1, active: 2, expired: 3, no_plan: 4, removed: 5, rejected: 6 };
    const rcNo = r => Number(MEM.extra?.[r.member_id]?.paper_receipt_no?.replace?.(/\D/g, '') || 0) || Number(MEM.lastRc?.[r.member_id]?.receipt_no || 0);
    const cmp = {
      name: (a, b) => a.full_name.localeCompare(b.full_name),
      phone: (a, b) => (a.phone || '~').localeCompare(b.phone || '~'),
      plan: (a, b) => (a.plan_name || '~').localeCompare(b.plan_name || '~'),
      ends: (a, b) => (a.end_date || '9999').localeCompare(b.end_date || '9999'),
      status: (a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || (a.days_left ?? 0) - (b.days_left ?? 0),
      due: (a, b) => (Number(a.balance) || 0) - (Number(b.balance) || 0),
      receipt: (a, b) => rcNo(a) - rcNo(b),
      bio: (a, b) => (bioOf(a) ?? 1e9) - (bioOf(b) ?? 1e9),
      code: (a, b) => num(a) - num(b),
    }[C.key];
    if (cmp) rows.sort((a, b) => (C.dir === 'desc' ? -1 : 1) * cmp(a, b) || a.full_name.localeCompare(b.full_name));
  }
  if (C && C.key === 'sno' && C.dir === 'desc') rows.reverse();
  return rows;
}
// Fingerprint machine ID (members 11 and up) and whether the finger is on the machine
const bioOf = r => { const v = MEM.extra?.[r.member_id]?.bio_id; return v == null ? null : Number(v); };
function bioCell(r) {
  const id = bioOf(r);
  if (id == null) return '<span class="muted">—</span>';
  const F = MEM.fp, fp = F?.fp?.[String(id)], off = (F?.off || []).includes(id);
  const note = !F?.fp ? '' : fp == null ? '<span class="bio-st muted">Not on machine yet</span>'
    : off ? '<span class="bio-st warn">Switched off</span>'
    : fp > 0 ? '<span class="bio-st ok">Finger added</span>' : fp === 0 ? '<span class="bio-st warn">Finger not scanned</span>' : '';
  return `<b class="bio-no">${id}</b>${note}`;
}
// Tap a heading: A→Z, tap again: Z→A
function sortHead(key, label, cls = '') {
  const C = MEM.colSort, on = C && C.key === key;
  return `<th class="${cls} sortable ${on ? 'sorted' : ''}" data-sort="${key}" aria-sort="${on ? (C.dir === 'asc' ? 'ascending' : 'descending') : 'none'}" tabindex="0" role="button" title="Sort by ${label.replace(/<[^>]+>/g, '')}">
    ${label}<span class="sort-ic" aria-hidden="true">${on ? (C.dir === 'asc' ? '▲' : '▼') : '⇅'}</span></th>`;
}

const FILTERS = [
  ['all', 'All', r => r.status !== 'rejected' && r.status !== 'removed'],
  ['active', 'Active', r => r.status === 'active' || r.status === 'expiring_soon'],
  ['expiring', 'Ending soon', r => r.status === 'expiring_soon'],
  ['expired', 'Expired', r => r.status === 'expired' || r.status === 'no_plan'],
  ['due', 'Fee due', r => Number(r.balance) > 0 && r.status !== 'rejected'],
  ['pt', 'Personal training', r => onPT(r) && r.status !== 'removed' && r.status !== 'rejected'],
  ['plus', 'Giants Plus', r => !!plusTill(r) && r.status !== 'rejected'],
  ['pending', 'Awaiting approval', r => r.status === 'pending'],
  ['incomplete', 'Needs details', r => r.details_pending && r.status !== 'removed'],
  ['onename', 'Full name missing', r => singleName(r.full_name) && r.status !== 'removed'],
  ['removed', 'Removed', r => r.status === 'removed'],
];

// ---------- Recently added / recently renewed ----------
const RECENT_DAYS = [[1, 'Today'], [7, '7 days'], [30, '30 days']];
const recentFrom = () => { const d = MEM.recent.days; return d === 1 ? todayISO() : addDaysISO(todayISO(), -(d - 1)); };
const recDay = ts => { if (!ts) return ''; const d = new Date(ts); return isNaN(d) ? String(ts).slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addedOn = r => recDay(r.created_at);
const renewedOn = r => MEM.renewals?.[r.member_id]?.date || '';
function drawRecent() {
  const el = $('mem-recent'); if (!el) return;
  const R = MEM.recent, on = !!R.kind;
  el.innerHTML = `<div class="rec-bar ${on ? 'on' : ''}">
      <button type="button" class="rec-switch" role="switch" aria-checked="${on}" id="rec-sw"><span class="rec-knob"></span></button>
      <span class="rec-lbl">Recent</span>
      <div class="rec-seg" role="radiogroup" aria-label="Show recent">
        ${[['added', 'Added'], ['renewed', 'Renewed']].map(([k, l]) => `<button type="button" class="${R.kind === k ? 'on' : ''}" data-rk="${k}" aria-pressed="${R.kind === k}">${l}</button>`).join('')}
      </div>
      ${on ? `<div class="rec-seg rec-days" role="radiogroup" aria-label="How recent">${RECENT_DAYS.map(([d, l]) => `<button type="button" class="${R.days === d ? 'on' : ''}" data-rd="${d}">${l}</button>`).join('')}</div>` : ''}
    </div>`;
  el.querySelector('#rec-sw').addEventListener('click', () => setRecent(on ? '' : (R.last || 'added')));
  el.querySelectorAll('[data-rk]').forEach(b => b.addEventListener('click', () => setRecent(R.kind === b.dataset.rk ? '' : b.dataset.rk)));
  el.querySelectorAll('[data-rd]').forEach(b => b.addEventListener('click', () => { R.days = Number(b.dataset.rd); if (R.kind === 'renewed') loadRenewals(); else drawList(); }));
}
function setRecent(kind) {
  MEM.recent.kind = kind; if (kind) MEM.recent.last = kind;
  if (kind) MEM.filter = 'all';
  if (kind === 'renewed') loadRenewals(); else drawList();
}
// A renewal = any membership after the member's first one. Date: when it was entered in the app
// (for memberships brought in from the paper register: the day it started).
async function loadRenewals() {
  const from = recentFrom(), since = new Date(from + 'T00:00:00').toISOString();
  const list = $('mem-list'); if (list && !MEM.renewals) list.innerHTML = '<div class="charging"><span></span></div>';
  const ids = new Set(MEM.rows.map(r => r.member_id));
  const sel = 'id, member_id, start_date, created_at, imported, cancelled, plans(name)';
  let cand = await sb.from('subscriptions').select(sel).or(`created_at.gte.${since},start_date.gte.${from}`).eq('cancelled', false).limit(3000);
  if (cand.error && /imported/.test(cand.error.message)) cand = await sb.from('subscriptions').select(sel.replace(' imported,', '')).or(`created_at.gte.${since},start_date.gte.${from}`).eq('cancelled', false).limit(3000);
  const recent = (cand.data || []).filter(x => ids.has(x.member_id));
  const who = [...new Set(recent.map(x => x.member_id))];
  const all = [];
  for (let i = 0; i < who.length; i += 150) {
    const { data } = await sb.from('subscriptions').select('id, member_id, start_date, created_at').in('member_id', who.slice(i, i + 150)).eq('cancelled', false);
    all.push(...(data || []));
  }
  const first = {};
  all.forEach(x => { const f = first[x.member_id]; if (!f || x.start_date < f.start_date || (x.start_date === f.start_date && x.created_at < f.created_at)) first[x.member_id] = x; });
  const out = {};
  recent.forEach(x => {
    if (first[x.member_id]?.id === x.id) return;                    // their first membership: not a renewal
    const day = x.imported ? x.start_date : recDay(x.created_at);
    if (!day || day < from || day > todayISO()) return;
    if (!out[x.member_id] || day > out[x.member_id].date) out[x.member_id] = { date: day, plan: x.plans?.name || '', at: x.imported ? '' : x.created_at };
  });
  MEM.renewals = out; MEM.renewFor = from;
  drawList();
}
function recentNote(r) {
  const R = MEM.recent; if (!R.kind) return '';
  if (R.kind === 'added') {
    const t = r.created_at ? new Date(r.created_at) : null;
    return `<span class="rec-tag">Added ${addedOn(r) === todayISO() ? 'today' : fmtDay(addedOn(r))}${t && !isNaN(t) ? ', ' + t.toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' }) : ''}</span>`;
  }
  const x = MEM.renewals?.[r.member_id]; if (!x) return '';
  return `<span class="rec-tag rec-ren">Renewed ${x.date === todayISO() ? 'today' : fmtDay(x.date)}${x.plan ? ' · ' + esc(x.plan) : ''}</span>`;
}

function drawList() {
  const list = $('mem-list'); if (!list) return;
  drawRecent();
  const inRecent = r => !MEM.recent.kind || (MEM.recent.kind === 'added' ? addedOn(r) >= recentFrom() : renewedOn(r) >= recentFrom());
  const counts = Object.fromEntries(FILTERS.map(([id, , fn]) => [id, MEM.rows.filter(r => fn(r) && inRecent(r) && (id === 'removed' || !isTestId(r.member_id))).length]));
  $('mem-chips').innerHTML = FILTERS.filter(([id]) => (id !== 'plus' || ME.role !== 'trainer') && (id !== 'pending' || counts.pending) && (id !== 'removed' || counts.removed) && (id !== 'incomplete' || counts.incomplete) && (id !== 'onename' || counts.onename)).map(([id, label]) =>
    `<button class="chip ${MEM.filter === id ? 'on' : ''} ${id === 'pending' ? 'chip-blue' : ''} ${id === 'incomplete' || id === 'onename' ? 'chip-warn' : ''}" data-f="${id}">${label} <b>${counts[id]}</b></button>`).join('');
  $('mem-chips').querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { MEM.filter = b.dataset.f; drawList(); }));

  const rows = filteredMembers();
  const nF = ['plan', 'code', 'receipt', 'fee', 'pt', 'from', 'to'].filter(k => MEM.f[k]).length;
  if ($('mf-count')) $('mf-count').textContent = nF || '';
  if (!rows.length) {
    list.innerHTML = MEM.rows.length
      ? MEM.recent.kind ? `<p class="empty">No ${SECTION_LABEL[MEM.section].toLowerCase()} members ${MEM.recent.kind === 'added' ? 'added' : 'renewed'} ${MEM.recent.days === 1 ? 'today' : 'in the last ' + MEM.recent.days + ' days'}.</p>`
      : MEM.filter === 'pt' && !MEM.rows.some(r => onPT(r)) ? `<p class="empty">No ${SECTION_LABEL[MEM.section].toLowerCase()} members are on personal training yet. The administrator switches it on from the member’s card.</p>`
      : MEM.filter === 'plus' && !MEM.rows.some(r => plusTill(r)) ? `<p class="empty">No ${SECTION_LABEL[MEM.section].toLowerCase()} members have paid for Giants Plus yet. Free use isn’t counted here.</p>`
      : `<p class="empty">No members match.${nF ? ' <button class="link-btn" onclick="document.getElementById(\'mf-clear\').click()">Clear filters</button>' : ''}</p>`
      : `<div class="empty-big"><strong>No ${SECTION_LABEL[MEM.section].toLowerCase()} members yet</strong>
           <span class="muted">${canWrite() ? 'Tap “New registration” to add the first one.' : ''}</span></div>`;
    return;
  }
  list.innerHTML = `
    <p class="mem-count muted small">${rows.length} member${rows.length === 1 ? '' : 's'}${rows.length !== MEM.rows.filter(r => r.status !== 'removed').length || nF ? ' shown' : ''}<span class="rc-phone">${rcHeadHTML()}</span></p>
    <div class="sort-strip" role="group" aria-label="Sort">${[['name', 'Name'], ['ends', 'Ends'], ['status', 'Status'], ['due', 'Due'], ['code', 'Member no.'], ['bio', 'Finger ID']].map(([k, l]) => { const on = MEM.colSort?.key === k;
      return `<button type="button" class="chip ${on ? 'on' : ''}" data-sort="${k}">${l}${on ? (MEM.colSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>`; }).join('')}</div>
    <table class="table mem-table">
      <thead><tr>${sortHead('sno', 'S.No.', 'sno')}${sortHead('name', `Member<span class="rc-sm">${rcHeadHTML()}</span>`)}${sortHead('phone', 'Phone', 'hide-sm')}${sortHead('plan', 'Plan', 'hide-sm')}${sortHead('ends', 'Ends')}${sortHead('status', 'Status')}${sortHead('due', 'Due', 'num')}${sortHead('receipt', rcHeadHTML(), 'hide-sm rc-col')}${sortHead('bio', 'Finger ID', 'bio-col')}</tr></thead>
      <tbody>${rows.map((r, i) => `
        <tr class="row-link" tabindex="0" data-id="${r.member_id}" style="--i:${Math.min(i, 20)}">
          <td class="sno muted">${i + 1}</td>
          <td><div class="who"><span class="sno-in">${i + 1}.</span><span class="avatar sec-${r.section}">${esc(initials(r.full_name))}${plusTill(r) ? `<span class="gp-badge" role="img" aria-label="Giants Plus" title="Giants Plus until ${fmtDay(plusTill(r))}">G+</span>` : ''}</span>
              <span><strong${plusTill(r) ? ' class="gp-name"' : ''}>${esc(r.full_name)}</strong>${isTestId(r.member_id) ? ' ' + testPill(r.member_id) : ''}${singleName(r.full_name) && r.status !== 'removed' ? ' <span class="pill pill-yellow tiny" title="Only one name: add the full name">Full name?</span>' : ''}<br><span class="muted small">${esc(r.member_code || '')}${lastRcText(r) ? `<span class="rc-in"> · ${lastRcText(r)}</span>` : ''}${bioOf(r) != null ? `<span class="bio-in"> · Finger ID ${bioOf(r)}</span>` : ''}</span>${onPT(r) ? `<span class="pt-tag">Personal training${ptTrainer(r) ? ` · ${esc(ptTrainer(r))}` : ''}</span>` : ''}${recentNote(r)}</span></div></td>
          <td class="hide-sm">${esc(r.phone || '—')}</td>
          <td class="hide-sm">${esc(r.plan_name || '—')}</td>
          <td class="nowrap">${fmtDay(r.end_date)}</td>
          <td>${r.details_pending ? '<span class="pill pill-yellow">Needs details</span>' : statusPill(r.status, r.days_left)}</td>
          <td class="num nowrap">${Number(r.balance) > 0 ? `<span class="due">${money(r.balance)}</span>` : '<span class="muted">—</span>'}</td>
          <td class="hide-sm rc-col">${lastRcCell(r)}</td>
          <td class="bio-col">${bioCell(r)}</td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  list.querySelectorAll('th[data-sort], .sort-strip [data-sort]').forEach(th => {
    const go = e => {
      if (e.target.closest('.rc-swap')) return;
      const k = th.dataset.sort, C = MEM.colSort;
      MEM.colSort = C && C.key === k ? { key: k, dir: C.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: k === 'due' ? 'desc' : 'asc' };
      drawList();
    };
    th.addEventListener('click', go);
    th.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
  });
  list.querySelectorAll('.row-link').forEach(tr => {
    tr.addEventListener('click', () => openMember(tr.dataset.id));
    tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMember(tr.dataset.id); } });
  });
}

// =====================================================================
// Member details
// =====================================================================
async function openMember(id) {
  openModal({ title: 'Member', body: '<div class="charging"><span></span></div>', wide: true, onClose: loadMembers });
  const [m, st, subs, pays, inv] = await Promise.all([
    sb.from('members').select('*').eq('id', id).single(),
    sb.from('member_status').select('*').eq('member_id', id).maybeSingle(),
    sb.from('subscriptions').select('*, plans(name, duration_days, duration_months)').eq('member_id', id).eq('cancelled', false).order('end_date', { ascending: false }),
    sb.from('payments').select('*').eq('member_id', id).order('paid_at', { ascending: false }).limit(50),
    sb.from('whatsapp_messages').select('sent_at').eq('member_id', id).ilike('body', '%chat.whatsapp.com%').order('sent_at', { ascending: false }).limit(1),
  ]);
  const { data: waiver } = await sb.from('admission_waivers').select('*').eq('member_id', id).eq('status', 'requested').limit(1).maybeSingle();
  const lk = await sb.from('locker_uses').select('start_date, paid_until, lockers(number, rent)').eq('member_id', id).is('ended_at', null);
  const lockAll = lk.error ? [] : (lk.data || []).sort((x, y) => (x.paid_until || '0').localeCompare(y.paid_until || '0')), lockU = lockAll[0];
  const invitedAt = inv?.data?.[0]?.sent_at;
  if (m.error) { setModal('Member', `<p class="error">${esc(errText(m.error))}</p>`); return; }
  if (m.data.is_online && ME.role !== 'trainer' && typeof openOnline === 'function') return openOnline(id);   // 101
  const mem = m.data, s = st.data || {}, owner = isOwner();
  const age = mem.date_of_birth ? Math.floor((Date.now() - new Date(mem.date_of_birth)) / 3.15576e10) : null;
  // the two numbers the desk asks for most: fingerprint machine ID and the last receipt (red once the plan has ended)
  const lastPay = (pays.data || [])[0];
  const stK = s.status === 'expired' || s.status === 'no_plan' ? 'bad' : s.status === 'expiring_soon' ? 'warn' : s.status === 'active' ? 'ok' : '';
  const fpN = mem.bio_id == null ? null : (MEM.fp?.fp || {})[String(mem.bio_id)], fpOff = mem.bio_id != null && (MEM.fp?.off || []).includes(Number(mem.bio_id));
  if (mem.pt_active) await loadStaffNames();
  const ptName = mem.pt_trainer ? MEM.staffNames?.[mem.pt_trainer] || 'Trainer chosen' : '';
  const idsHTML = `<div class="mem-ids${!!lockU !== !!mem.pt_active ? ' three' : ''}">
      <div class="mem-id-tile fp ${mem.bio_id == null ? 'none' : ''}">
        <span class="mem-id-l">Fingerprint ID</span>
        <b>${mem.bio_id == null ? '—' : mem.bio_id}</b>
        <span class="mem-id-s">${mem.bio_id == null ? 'No machine ID yet' : !MEM.fp?.fp ? 'On the machine' : fpOff ? 'Switched off on the machine' : fpN == null ? 'Not on the machine yet' : fpN > 0 ? `Finger added${fpN > 1 ? ` (${fpN})` : ''}` : 'Finger not scanned'}</span>
      </div>
      <div class="mem-id-tile rc ${stK}">
        <span class="mem-id-l">Last receipt</span>
        <b>${mem.paper_receipt_no ? esc(mem.paper_receipt_no) : lastPay ? esc(String(lastPay.receipt_no)) : '—'}</b>
        <span class="mem-id-s">${mem.paper_receipt_no ? `Gym receipt${mem.paper_receipt_date ? ` · ${fmtDay(mem.paper_receipt_date)}` : ''}${lastPay ? ` · app no. ${lastPay.receipt_no}` : ''}` : lastPay ? `App receipt · ${fmtDay(lastPay.paid_at)}` : 'No receipt yet'}</span>
        <span class="mem-id-st">${s.status === 'expired' ? `Expired${s.end_date ? ` ${fmtDay(s.end_date)}` : ''}` : s.status === 'no_plan' ? 'No plan' : s.status === 'expiring_soon' ? `Ends ${s.end_date ? fmtDay(s.end_date) : 'soon'}` : s.status === 'active' ? `Valid till ${s.end_date ? fmtDay(s.end_date) : ''}` : ''}</span>
      </div>
      ${lockU ? (() => { const t = todayISO(), pu = lockU.paid_until, k = !pu ? (Number(lockU.lockers?.rent) > 0 ? 'bad' : 'ok') : pu < t ? 'bad' : pu <= addDaysISO(t, 3) ? 'warn' : 'ok';
        return `<div class="mem-id-tile rc lk ${k}">
        <span class="mem-id-l">Locker</span>
        <b>${esc(lockU.lockers?.number || '?')}</b>
        <span class="mem-id-s">${fmtDay(lockU.start_date)} → ${pu ? fmtDay(pu) : 'no end date'}</span>
        <span class="mem-id-st">${!pu ? (k === 'bad' ? 'Fee not paid' : 'Free locker') : pu < t ? `Fee overdue since ${fmtDay(pu)}` : `Paid till ${fmtDay(pu)}`}</span>
        ${lockAll.length > 1 ? `<span class="mem-id-s">Also ${lockAll.slice(1).map(x => esc(x.lockers?.number || '?')).join(', ')}</span>` : ''}
      </div>`; })() : ''}
      ${mem.pt_active ? `<div class="mem-id-tile pt">
        <span class="mem-id-l">Personal training</span>
        <b>${ptName ? esc(ptName) : 'On'}</b>
        <span class="mem-id-s">${ptName ? 'Personal trainer' : 'No trainer chosen yet'}</span>
      </div>` : ''}
    </div>`;

  const body = setModal(esc(mem.full_name), `
    <div class="mem-head">
      <span class="avatar big sec-${mem.section}">${esc(initials(mem.full_name))}</span>
      <div>
        <div class="muted">${esc(mem.member_code || '')} · ${SECTION_LABEL[mem.section]}${mem.active ? '' : ' · <span class="due">Removed</span>'}</div>
        <div class="mem-status">${statusPill(s.status || 'no_plan', s.days_left)}
          ${owedOf(s) > 0 ? `<span class="pill pill-red">Due ${money(owedOf(s))}${s.balance_due_date ? ` · by ${fmtDay(s.balance_due_date)}` : ''}</span>` : ''}</div>
      </div>
    </div>
    ${idsHTML}
    ${mem.is_test || (isBossRole(ME.role) && 'is_test' in mem) ? `<div class="test-bar ${mem.is_test ? 'on' : ''}">
        <span><strong>Test member</strong><br><span class="muted small">${mem.is_test
          ? 'Everything done with this member works as usual but is left out of all totals: today’s cash, Close my day, statements, Analysis and member counts.'
          : 'For dummy accounts: switch on to leave this member’s payments, sales and check-ins out of all totals.'}</span></span>
        ${isBossRole(ME.role) ? `<label class="switch"><input type="checkbox" id="m-test" ${mem.is_test ? 'checked' : ''}><span class="track"></span></label>` : ''}
      </div>` : ''}

    ${mem.registration_status === 'pending' && owner ? `
      <div class="hint approve-box">
        <span><strong>New registration awaiting your approval.</strong></span>
        <span class="btn-row"><button class="btn btn-primary" id="m-approve">Approve</button><button class="btn btn-ghost" id="m-reject">Reject</button></span>
      </div>` : ''}

    ${singleName(mem.full_name) && mem.active ? `<div class="approve-bar details-bar">
        <span><strong>Only one name</strong><br><span class="muted small">Add the member’s full name (first and last name).</span></span>
        ${ME.role === 'owner' || canFix(mem) ? '<span class="btn-row"><button class="btn btn-primary" id="m-fullname">Add full name</button></span>' : '<span class="muted small">The administrator can change it.</span>'}
      </div>` : ''}
    ${mem.details_pending ? `<div class="approve-bar details-bar">
        <span><strong>Details still to fill in</strong><br><span class="muted small">Missing: ${[!mem.phone && 'phone', !s.subscription_id && 'membership plan', !mem.date_of_birth && 'date of birth', !mem.emergency_contact_phone && 'emergency contact'].filter(Boolean).join(', ') || 'nothing important'}. Use <b>Edit details</b> and <b>Add a plan</b>.</span></span>
        <span class="btn-row">${ME.role === 'owner' ? '<button class="btn btn-primary" id="m-fill">Fill in details</button><button class="btn btn-ghost" id="m-complete">Mark complete</button>' : canFix(mem) ? '<button class="btn btn-primary" id="m-fill">Fill in details</button>' : '<span class="muted small">The administrator fills these in.</span>'}</span>
      </div>` : ''}
    ${waiver ? `<div class="approve-bar waiver-bar">
        <span><strong>Admission fee switch-off asked</strong> · ${money(waiver.amount)}${waiver.reason ? ` · “${esc(waiver.reason)}”` : ''}<br>
          <span class="muted small">by ${esc((STAFF_NAMES || {})[waiver.requested_by] || 'staff')}, ${new Date(waiver.requested_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}. Until approved it stays in what they owe.</span></span>
        ${ME.role === 'owner' ? `<span class="btn-row"><button class="btn btn-primary" data-waive="${waiver.id}:1">Switch it off</button><button class="btn btn-ghost" data-waive="${waiver.id}:0">Keep the fee</button></span>` : ''}
      </div>` : ''}
    ${canWrite() && mem.registration_status !== 'rejected' ? `
    <div class="btn-row wrap">
      <button class="btn btn-primary" id="m-renew">${s.subscription_id ? 'Renew / new plan' : 'Add a plan'}</button>
      ${owedOf(s) > 0 ? `<button class="btn btn-ghost" id="m-pay">Collect ${money(owedOf(s))}</button>` : ''}
      ${memberWaHref(s, mem) ? `<a class="btn btn-ghost wa" href="${esc(memberWaHref(s, mem))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
      ${communityInviteHref(mem) ? `<a class="btn btn-ghost wa" id="m-invite" href="${esc(communityInviteHref(mem))}" target="_blank" rel="noopener">${invitedAt ? 'Invite again' : 'Community invite'}</a>` : ''}
      ${ME.role === 'owner' ? '<button class="btn btn-ghost" id="m-edit">Edit details</button>' : canFix(mem) ? '<button class="btn btn-ghost" id="m-edit">Fix name / details</button>' : ''}
      ${ME.role === 'owner' && 'pt_active' in mem ? `<button class="btn btn-ghost ${mem.pt_active ? 'pt-on' : ''}" id="m-pt">${mem.pt_active ? '✓ Personal training' : 'Personal training'}</button>` : ''}
      ${mem.is_online === false && mem.active && !mem.is_test && !mem.is_self && mem.registration_status === 'approved' && ['expired', 'no_plan'].includes(s.status) ? '<button class="btn btn-ghost" id="m-online">Move to online coaching</button>' : ''}
    </div>` : ''}
    ${ME.role === 'trainer' && mem.pt_active ? '<div class="btn-row"><button class="btn btn-primary" id="m-wk">Workout plan</button></div>' : ''}
    ${owner ? `<div class="btn-row wrap mem-danger">
      ${mem.active ? `<button class="btn btn-ghost danger" id="m-remove">Remove member</button>` : `<button class="btn btn-primary" id="m-restore">Restore member</button>`}
      ${ME.role === 'owner' ? `<button class="btn btn-ghost danger" id="m-delete">Delete for good…</button>` : ''}
    </div>` : ''}

    <dl class="facts">
      <div><dt>Phone</dt><dd>${mem.phone ? `<a href="tel:${esc(mem.phone)}">${esc(mem.phone)}</a>` : '—'}</dd></div>
      <div><dt>Date of birth</dt><dd>${mem.date_of_birth ? `${fmtDay(mem.date_of_birth)} (${age})` : '—'}</dd></div>
      <div><dt>Joined</dt><dd>${fmtDay(mem.join_date)}</dd></div>
      ${mem.paper_receipt_no || mem.paper_receipt_date ? `<div><dt>Gym receipt</dt><dd>${mem.paper_receipt_no ? 'No. ' + esc(mem.paper_receipt_no) : ''}${mem.paper_receipt_date ? `${mem.paper_receipt_no ? ' · ' : ''}${fmtDay(mem.paper_receipt_date)}` : ''}</dd></div>` : ''}
      <div><dt>WhatsApp community</dt><dd>${invitedAt ? `Invited ${new Date(invitedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : '<span class="muted">Not invited yet</span>'}</dd></div>
      <div><dt>Emergency contact</dt><dd>${esc([mem.emergency_contact_name, mem.emergency_contact_phone].filter(Boolean).join(' · ') || '—')}</dd></div>
      ${mem.father_name ? `<div><dt>Father's name</dt><dd>${esc(mem.father_name)}</dd></div>` : ''}
      ${mem.cnic ? `<div><dt>CNIC</dt><dd>${esc(mem.cnic)}</dd></div>` : ''}
      ${mem.address ? `<div class="full"><dt>Address</dt><dd>${esc(mem.address)}</dd></div>` : ''}
      ${mem.notes ? `<div class="full"><dt>Notes</dt><dd>${esc(mem.notes)}</dd></div>` : ''}
    </dl>

    <h3 class="sub-h">Plans</h3>
    ${(subs.data || []).length ? `<ul class="hist">${subs.data.map(x => `
      <li><span><strong>${esc(x.plans?.name || 'Plan')}</strong><br><span class="muted small">${fmtDay(x.start_date)} – ${fmtDay(x.end_date)}</span></span>
          <span class="hist-right"><span class="num">${money(Number(x.price) + Number(x.admission_fee || 0))}</span>
          ${canEditFee() ? `<button class="btn btn-ghost sm" data-dates="${x.id}">Edit fee / dates</button>` : ''}</span></li>`).join('')}</ul>`
      : '<p class="muted">No plans yet.</p>'}

    <h3 class="sub-h">Payments</h3>
    ${pays.error ? '' : (pays.data || []).length ? `<ul class="hist">${pays.data.map(p => { const ps = (subs.data || []).find(x => x.id === p.subscription_id); return `
      <li><span><strong>${money(p.amount)}</strong> <span class="muted">${METHOD_LABEL[p.method] || p.method}</span>${ps ? ` <span class="muted small">· ${esc(ps.plans?.name || 'Plan')}</span>` : (subs.data || []).length && !p.subscription_id ? ` <span class="pay-unlinked small">Not counted towards a plan${canEditFee() ? ': tap Edit' : ''}</span>` : ''}<br>
          <span class="muted small">${new Date(p.paid_at).toLocaleString('en-GB', p.time_unknown ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}${p.note ? ' · ' + esc(p.note) : ''}</span></span>
          <span class="hist-right"><span class="muted small">No. ${esc(p.receipt_no)}</span><button class="btn btn-ghost sm" data-payrc="${p.id}" title="See or print this receipt as it is now">Receipt</button>${canWrite() && mem.phone && waTo(mem.phone, 'x') ? `<button class="btn btn-ghost sm wa" data-paysend="${p.id}" title="Send this receipt on WhatsApp">Send</button>` : ''}${canEditFee() ? `<button class="btn btn-ghost sm" data-payedit="${p.id}">Edit</button><button class="btn btn-ghost sm danger" data-paydel="${p.id}">Delete</button>` : ''}</span></li>`; }).join('')}</ul>`
      : '<p class="muted">No payments yet.</p>'}
  `);

  body.querySelector('#m-renew')?.addEventListener('click', () => openRenewal(mem, s));
  body.querySelector('#m-online')?.addEventListener('click', () => onlineFromMember(mem));
  body.querySelectorAll('[data-dates]').forEach(b => b.addEventListener('click', () => changeDates(mem, (subs.data || []).find(x => x.id === b.dataset.dates))));
  body.querySelectorAll('[data-paysend]').forEach(b => b.addEventListener('click', () => {
    const p = (pays.data || []).find(x => x.id === b.dataset.paysend), sub = (subs.data || []).find(x => x.id === p.subscription_id);
    sendReceiptWA({ full_name: mem.full_name, member_code: mem.member_code, receipt_no: p.receipt_no, amount: p.amount, method: p.method,
      plan_name: sub?.plans?.name, start_date: sub?.start_date, end_date: sub?.end_date }, mem.phone);
  }));
  body.querySelectorAll('[data-payedit]').forEach(b => b.addEventListener('click', () => editPayment(mem, (pays.data || []).find(x => x.id === b.dataset.payedit), subs.data || [])));
  body.querySelectorAll('[data-paydel]').forEach(b => b.addEventListener('click', () => deletePayment(mem, (pays.data || []).find(x => x.id === b.dataset.paydel), subs.data || [], pays.data || [])));
  body.querySelector('#m-test')?.addEventListener('change', async e => {
    const on = e.target.checked; e.target.disabled = true;
    const { error } = await sb.rpc('set_member_test', { p_member: mem.id, p_test: on });
    if (error) { e.target.checked = !on; e.target.disabled = false; return toast(isSetupErr(error) ? 'Run 065_test_members.sql in Supabase first' : errText(error), 'bad'); }
    await loadTestIds();
    toast(on ? `${mem.full_name} is a test member: left out of all totals` : `${mem.full_name} counts in the totals again`, 'good');
    openMember(mem.id);
  });
  body.querySelectorAll('[data-payrc]').forEach(b => b.addEventListener('click', () => paymentReceipt(mem, (pays.data || []).find(x => x.id === b.dataset.payrc), subs.data || [], pays.data || [])));
  if (mem.is_self) { body.querySelectorAll('.mem-actions .danger, .mapp-box').forEach(x => x.remove()); }
  else if (typeof memberAppBlock === 'function') memberAppBlock(mem, body).catch(() => {});
  if (typeof memberLockerBlock === 'function') memberLockerBlock(mem, body).catch(() => {});
  if (typeof memberBioBlock === 'function') memberBioBlock(mem, body).catch(() => {});
  if (typeof memberPlusBlock === 'function') memberPlusBlock(mem, body).catch(() => {});
  if (typeof memberNutriBlock === 'function') memberNutriBlock(mem, body).catch(() => {});
  if (typeof memberLiftsBlock === 'function') memberLiftsBlock(mem, body).catch(() => {});
  if (typeof memberHomeBlock === 'function') memberHomeBlock(mem, body).catch(() => {});
  memberScansHTML(mem.id).then(html => { if (html && $('modal') && body.isConnected) body.insertAdjacentHTML('beforeend', html); }).catch(() => {});
  body.querySelector('#m-pay')?.addEventListener('click', () => openCollect(mem, s));
  body.querySelector('#m-edit')?.addEventListener('click', () => openEdit(mem));
  body.querySelector('#m-pt')?.addEventListener('click', () => openPtSettings(mem, () => openMember(mem.id)));
  body.querySelector('#m-wk')?.addEventListener('click', () => { closeModal(); WK.tab = 'members'; WK.editing = null; location.hash === '#workouts' ? route(true) : (location.hash = '#workouts'); });
  body.querySelector('#m-invite')?.addEventListener('click', () => { logCommunityInvite(mem); setTimeout(() => openMember(mem.id), 1500); });
  const setStatus = async (status, btn) => busy(btn, 'Saving…', async () => {
    const { error } = await sb.from('members').update({ registration_status: status }).eq('id', mem.id);
    if (error) return toast(errText(error), 'bad');
    toast(status === 'approved' ? 'Registration approved' : 'Registration rejected', status === 'approved' ? 'good' : '');
    openMember(mem.id);
  });
  body.querySelector('#m-approve')?.addEventListener('click', e => setStatus('approved', e.currentTarget));
  body.querySelector('#m-reject')?.addEventListener('click', e => setStatus('rejected', e.currentTarget));
  const setActive = async (active, btn) => {
    if (!active && !confirmInline(btn, 'Tap again to remove')) return;
    await busy(btn, 'Saving…', async () => {
      const { error } = await sb.from('members').update({ active }).eq('id', mem.id);
      if (error) return toast(errText(error), 'bad');
      toast(active ? 'Member restored' : 'Member removed. Find them under the “Removed” filter to restore.'); active ? openMember(mem.id) : closeModal();
    });
  };
  body.querySelector('#m-remove')?.addEventListener('click', e => setActive(false, e.currentTarget));
  body.querySelector('#m-delete')?.addEventListener('click', () => deleteMemberForm(mem));
  body.querySelector('#m-fill')?.addEventListener('click', () => openEdit(mem));
  body.querySelector('#m-fullname')?.addEventListener('click', () => { openEdit(mem); setTimeout(() => { const i = document.querySelector('#ed-form [name=full_name], #fx-form [name=full_name]'); i?.focus(); i?.select(); }, 50); });
  body.querySelector('#m-complete')?.addEventListener('click', e => busy(e.currentTarget, '…', async () => {
    const { error } = await sb.from('members').update({ details_pending: false }).eq('id', mem.id);
    if (error) return toast(errText(error), 'bad');
    toast('Marked complete', 'good'); openMember(mem.id);
  }));
  body.querySelectorAll('[data-waive]').forEach(b => b.addEventListener('click', () => decideWaiver(b, () => openMember(mem.id))));
  body.querySelector('#m-restore')?.addEventListener('click', e => setActive(true, e.currentTarget));
}

// Change a membership's dates and fee (administrator, managers, receptionists; others give a reason)
const FEE_WHY = () => ME.role === 'owner' ? '' : `<label>Reason *<input name="why" maxlength="120" required placeholder="e.g. Fee was Rs 3,500, typed 3,000"></label>
      <p class="muted small">The administrator and managers are told about this change.</p>`;
function changeDates(mem, sub, back) {
  if (!sub) return;
  const plan = sub.plans || {}, hasLen = plan.duration_days || plan.duration_months, owner = ME.role === 'owner';
  const body = setModal(`Edit fee / dates · ${esc(sub.plans?.name || 'Plan')}`, `
    <form id="dt-form" class="form" novalidate>
      <p class="muted" style="margin-top:0">${esc(mem.full_name)} · now ${fmtDay(sub.start_date)} – ${fmtDay(sub.end_date)}</p>
      <div class="grid2">
        <label>Start date<input type="date" name="start" value="${sub.start_date}" required></label>
        <label>End date<input type="date" name="end" value="${sub.end_date}"></label>
      </div>
      <p class="muted small">The end date moves with the start date by the plan’s length. You can also set it yourself (e.g. to give extra days).</p>
      <div class="grid2">
        <label>Plan fee (Rs)<input type="number" name="price" min="0" step="1" value="${Number(sub.price)}" inputmode="numeric"></label>
        <label>Admission fee (Rs)<input type="number" name="adm" min="0" step="1" value="${Number(sub.admission_fee || 0)}" inputmode="numeric"></label>
      </div><p class="muted small" id="dt-total"></p>
      ${FEE_WHY()}
      <p class="error" id="dt-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="dt-back">Back</button><button class="btn btn-primary" id="dt-save">Save</button></div>
    </form>`);
  const f = body.querySelector('#dt-form');
  f.start.addEventListener('change', () => { if (hasLen && f.start.value) f.end.value = planEnd(plan, f.start.value); });
  const tot = () => { body.querySelector('#dt-total').textContent = `Total for this membership: ${money(Number(f.price.value || 0) + Number(f.adm.value || 0))} (was ${money(Number(sub.price) + Number(sub.admission_fee || 0))}). What the member owes changes with it.`; };
  f.price.addEventListener('input', tot); f.adm.addEventListener('input', tot); tot();
  body.querySelector('#dt-back').addEventListener('click', () => back ? back() : openMember(mem.id));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#dt-err'); err.hidden = true;
    const bad = t => { err.textContent = t; err.hidden = false; };
    if (!f.start.value || !f.end.value) return bad('Choose the dates.');
    if (f.end.value < f.start.value) return bad('The end date is before the start date.');
    const why = f.why ? f.why.value.trim() : '';
    if (f.why && !why) { f.why.focus(); return bad('Write the reason for the change.'); }
    await busy(body.querySelector('#dt-save'), 'Saving…', async () => {
      const price = Math.max(0, Number(f.price.value || 0)), adm = Math.max(0, Number(f.adm.value || 0));
      let { data, error } = await sb.rpc('edit_fee', { p_sub: sub.id, p_start: f.start.value, p_end: f.end.value, p_price: price, p_adm: adm, p_reason: why });
      if (error && isSetupErr(error) && owner) {   // 077 not run yet: the administrator can still save the old way
        ({ error } = await sb.from('subscriptions').update({ start_date: f.start.value, end_date: f.end.value, price, admission_fee: adm }).eq('id', sub.id));
      }
      if (error) return bad(isSetupErr(error) ? 'Run 077_desk_fee_edits.sql in Supabase first.' : errText(error));
      toast(data?.summary ? `Saved: ${data.summary}` : 'Membership updated', 'good'); back ? back() : openMember(mem.id);
    });
  });
}

// Correct a payment: amount, mode, date, plan, received by (the change is written into the receipt's note and the edit log)
function editPayment(mem, p, subs = [], back) {
  if (!p) return;
  // which plan this payment counts towards: a payment taken before the plan was added has none
  const guess = !p.subscription_id && subs.length ? (subs.find(x => x.start_date <= new Date(p.paid_at).toLocaleDateString('en-CA') && x.end_date >= new Date(p.paid_at).toLocaleDateString('en-CA')) || subs[0]) : null;
  const subSel = subs.length ? `<label>Counts towards plan
        <select name="sub"><option value="">No plan</option>${subs.map(x => `<option value="${x.id}" ${x.id === (p.subscription_id || guess?.id) ? 'selected' : ''}>${esc(x.plans?.name || 'Plan')} · ${fmtDay(x.start_date)} – ${fmtDay(x.end_date)} · ${money(Number(x.price) + Number(x.admission_fee || 0))}</option>`).join('')}</select></label>
      ${guess ? `<p class="small warn-text" style="margin-top:-.3rem">This payment isn’t counted towards any plan yet, so the plan still shows it as owed. Saving counts it towards <b>${esc(guess.plans?.name || 'the plan')}</b>.</p>` : ''}` : '';
  const methods = ['cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card'];
  const body = setModal(`Edit payment · receipt ${esc(p.receipt_no)}`, `
    <form id="pe-form" class="form" novalidate>
      <p class="muted" style="margin-top:0">${esc(mem.full_name)} · ${money(p.amount)} by ${METHOD_LABEL[p.method]} on ${new Date(p.paid_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
      <div class="grid2">
        <label>Amount (Rs)<input type="number" name="amount" min="1" step="1" value="${Number(p.amount)}" inputmode="numeric"></label>
        <div><span class="lbl">Mode of payment</span><div class="chips tight">${methods.map(m => `<label class="chip"><input type="radio" name="method" value="${m}" ${m === p.method ? 'checked' : ''}>${METHOD_LABEL[m]}</label>`).join('')}</div></div>
      </div>
      ${subSel}
      <label>Date paid<input type="date" name="paid_on" value="${new Date(p.paid_at).toLocaleDateString('en-CA')}" max="${todayISO()}"></label>
      ${recvByHTML().replace('<select name="recv_by" class="recv-select">', `<select name="recv_by" class="recv-select" data-current="${p.received_by || ''}">`)}
      <label>Reason ${ME.role === 'owner' ? '<span class="muted small">(kept with the receipt)</span>' : '*'}<input name="why" maxlength="120" ${ME.role === 'owner' ? '' : 'required'} placeholder="e.g. Typed 5000 instead of 500"></label>
      ${ME.role === 'owner' ? '' : '<p class="muted small">The administrator and managers are told about this change.</p>'}
      <p class="muted small">What the member owes, Payments, statements and Analysis all update. A day already closed keeps its counted cash.</p>
      <p class="error" id="pe-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="pe-back">Back</button><button class="btn btn-primary" id="pe-save">Save payment</button></div>
    </form>`);
  const f = body.querySelector('#pe-form');
  body.querySelector('#pe-back').addEventListener('click', () => back ? back() : openMember(mem.id));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#pe-err'); err.hidden = true;
    const amt = Number(f.amount.value || 0), method = f.querySelector('[name=method]:checked').value;
    if (amt <= 0) { err.textContent = 'Enter the amount.'; err.hidden = false; return; }
    const recv = f.recv_by?.value || p.received_by;
    const day0 = new Date(p.paid_at).toLocaleDateString('en-CA'), day = f.paid_on.value || day0;
    if (day > todayISO()) { err.textContent = 'The date can’t be in the future.'; err.hidden = false; return; }
    const sub = f.sub ? (f.sub.value || null) : (p.subscription_id || null), subTo = subs.find(x => x.id === sub);
    if (amt === Number(p.amount) && method === p.method && recv === p.received_by && day === day0 && sub === (p.subscription_id || null)) return back ? back() : openMember(mem.id);
    if (ME.role !== 'owner' && !f.why.value.trim()) { f.why.focus(); err.textContent = 'Write the reason for the change.'; err.hidden = false; return; }
    const what = [amt !== Number(p.amount) ? `${money(p.amount)} → ${money(amt)}` : '', method !== p.method ? `${METHOD_LABEL[p.method]} → ${METHOD_LABEL[method]}` : '',
      recv !== p.received_by ? `received by ${f.recv_by.selectedOptions[0].textContent.replace(/\s*\(.*\)$/, '')}` : '',
      day !== day0 ? `date ${fmtDay(day0)} → ${fmtDay(day)}` : '',
      sub !== (p.subscription_id || null) ? (subTo ? `counted towards ${subTo.plans?.name || 'plan'}` : 'no plan') : ''].filter(Boolean).join(', ');
    const note = [p.note, `Edited ${new Date().toLocaleDateString('en-GB')}: ${what}${f.why.value.trim() ? ` (${f.why.value.trim()})` : ''}`].filter(Boolean).join(' · ');
    await busy(body.querySelector('#pe-save'), 'Saving…', async () => {
      const upd = { amount: amt, method, note, received_by: recv, subscription_id: sub };
      if (method !== p.method && method !== 'cash') { upd.verified_at = null; }
      if (day !== day0) { upd.paid_at = new Date(`${day}T12:00:00`).toISOString(); upd.time_unknown = true; }
      let { data, error } = await sb.rpc('edit_payment', { p_payment: p.id, p_amount: amt, p_method: method, p_paid_on: day, p_recv: recv || null, p_sub: sub, p_reason: f.why.value.trim() });
      if (!error && data) Object.assign(upd, { note: data.note, paid_at: data.paid_at, verified_at: data.verified_at });
      if (error && isSetupErr(error) && ME.role === 'owner') {   // 077 not run yet: the administrator can still save the old way
        ({ error } = await sb.from('payments').update(upd).eq('id', p.id));
        if (error && /verified_at|time_unknown/i.test(error.message)) { delete upd.verified_at; delete upd.time_unknown; ({ error } = await sb.from('payments').update(upd).eq('id', p.id)); }
      }
      if (error) { err.textContent = isSetupErr(error) ? 'Run 077_desk_fee_edits.sql in Supabase first.' : errText(error); err.hidden = false; return; }
      toast(`Payment updated: ${what}`, 'good');
      paymentReceipt(mem, Object.assign({}, p, upd), subs, null);   // show the corrected receipt straight away
    });
  });
}

// Delete a payment that never happened. The administrator's delete is immediate; anyone else asks (015).
// It leaves every total but stays under Payments -> Cancelled, with who deleted it and why.
async function deletePayment(mem, p, subs, pays) {
  if (!p) return;
  const owner = ME.role === 'owner', sub = subs.find(x => x.id === p.subscription_id), other = sub && pays.some(x => x.id !== p.id && x.subscription_id === sub.id);
  const plan = sub ? `${esc(sub.plans?.name || 'Plan')}, ${fmtDay(sub.start_date)} to ${fmtDay(sub.end_date)}` : '';
  const body = setModal(owner ? 'Delete payment' : 'Ask to delete a payment', `
    <form id="pd-form" class="form" novalidate>
      <p style="margin-top:0"><b>${money(p.amount)}</b> by ${METHOD_LABEL[p.method] || p.method}, ${fmtDay(p.paid_at)}<br><span class="muted">${esc(mem.full_name)}, receipt ${esc(String(p.receipt_no))}</span></p>
      ${owner && sub && !other ? `<div class="pd-plan" role="radiogroup" aria-label="What about the plan?"><span class="lbl">And the plan? <span class="muted small">${plan}</span></span>
        <label class="check"><input type="radio" name="plan" value="keep" checked><span><b>Keep the plan</b><br><span class="muted small">They still have to pay: ${money(p.amount)} shows as owed.</span></span></label>
        <label class="check"><input type="radio" name="plan" value="drop"><span><b>Remove the plan too</b><br><span class="muted small">They didn’t join or renew: nothing is owed, and their earlier plan counts again.</span></span></label></div>`
        : `<p class="muted small">${owner ? '' : 'The administrator is asked to approve. Until then the payment stays. '}${sub ? `Once deleted, ${money(p.amount)} shows as owed on ${plan}.` : 'It isn’t counted towards any plan.'}</p>`}
      <label>Why is it wrong? *<input name="why" maxlength="170" required placeholder="e.g. Member did not pay, entered by mistake"></label>
      <p class="muted small">It is taken out of Payments, statements and Analysis, and kept under Payments, Cancelled. A day already closed keeps its counted cash.</p>
      <p class="error" id="pd-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="pd-back">Back</button><button class="btn btn-primary danger-fill" id="pd-go">${owner ? 'Delete payment' : 'Ask to delete'}</button></div>
    </form>`);
  const f = body.querySelector('#pd-form'), bad = t => { const e = body.querySelector('#pd-err'); e.textContent = t; e.hidden = false; };
  f.why.addEventListener('input', () => { body.querySelector('#pd-err').hidden = true; });
  body.querySelector('#pd-back').addEventListener('click', () => openMember(mem.id));
  f.addEventListener('submit', async e => {
    e.preventDefault(); const why = f.why.value.trim(), drop = f.querySelector('[name=plan]:checked')?.value === 'drop';
    if (!why) { f.why.focus(); return bad('Write why this payment is wrong.'); }
    await busy(body.querySelector('#pd-go'), 'Deleting…', async () => {
      const { data, error } = await sb.rpc('request_cancel', { p_payment: p.id, p_reason: why + (drop ? ' (plan removed too)' : '') });
      if (error) return bad(isSetupErr(error) ? 'Run 015_payments.sql in Supabase first.' : errText(error));
      if (data?.status !== 'approved') { toast('Sent to the administrator to approve', 'good'); return openMember(mem.id); }
      const r = drop ? await sb.from('subscriptions').update({ cancelled: true }).eq('id', sub.id).select('id') : null;
      if (r && (r.error || !r.data?.length)) toast(`The payment is deleted, but the plan couldn’t be removed: ${r.error ? errText(r.error) : 'please try again'}`, 'bad');
      else toast(drop ? 'Payment and plan removed' : 'Payment deleted', 'good');
      openMember(mem.id);
    });
  });
}

// The receipt for one payment as it is now (after any edit): plan, fee, what was paid up to then, balance
async function paymentReceipt(mem, p, subs, pays) {
  if (!p) return;
  if (!pays) pays = (await sb.from('payments').select('*').eq('member_id', mem.id)).data || [];
  pays = pays.map(x => x.id === p.id ? p : x);
  const sub = subs.find(x => x.id === p.subscription_id);
  let paidTotal = Number(p.amount), balance = 0;
  if (sub) {
    paidTotal = pays.filter(x => x.subscription_id === sub.id && new Date(x.paid_at) <= new Date(p.paid_at)).reduce((t, x) => t + Number(x.amount), 0);
    balance = Math.max(0, Number(sub.price) + Number(sub.admission_fee || 0) - paidTotal);
  }
  const recvName = p.received_by ? ((await sb.from('staff').select('full_name').eq('id', p.received_by).maybeSingle()).data?.full_name) : '';
  const r = { kind: 'payment', edited: /Edited \d/.test(p.note || ''), paid_before: sub ? paidTotal - Number(p.amount) : 0, receipt_no: p.receipt_no, issued_at: p.paid_at, member_id: mem.id, full_name: mem.full_name, member_code: mem.member_code, section: mem.section,
    plan_name: sub?.plans?.name || (sub ? 'Plan' : ''), start_date: sub?.start_date, end_date: sub?.end_date,
    price: sub?.price, discount: sub?.discount, admission_fee: sub?.admission_fee, paper_no: p.paper_receipt_no,
    method: p.method, amount: p.amount, paid: p.amount, balance, due_by: balance > 0 ? sub?.balance_due_date : null, received_by_name: recvName, note: p.note };
  showReceipt(r, 'Receipt', mem.phone);
}

// Administrator: delete a member and all their records for good
async function deleteMemberForm(mem) {
  const { data: pays } = await sb.from('payments').select('amount').eq('member_id', mem.id);
  const n = (pays || []).length, amt = (pays || []).reduce((t, p) => t + Number(p.amount), 0);
  const body = setModal('Delete for good', `
    <form id="del-form" class="form" novalidate>
      <p><b>${esc(mem.full_name)}</b> ${esc(mem.member_code || '')} will be deleted with their memberships, check-ins, health form and reminders${n ? `, and <b class="due">${n} payment${n === 1 ? '' : 's'} (${money(amt)})</b>, which will no longer count in Payments, statements or Analysis` : ''}. This can’t be undone.</p>
      <p class="muted small">To only hide them (and keep the money records), use <b>Remove member</b> instead. They can be restored any time.</p>
      <label>Type <b>DELETE</b> to confirm<input name="confirm" autocomplete="off" autocapitalize="characters" placeholder="DELETE"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="del-back">Back</button><button class="btn btn-primary danger-fill" id="del-go" disabled>Delete for good</button></div>
    </form>`);
  const f = body.querySelector('#del-form');
  f.confirm.addEventListener('input', () => { $('del-go').disabled = f.confirm.value.trim().toUpperCase() !== 'DELETE'; });
  f.confirm.focus();
  body.querySelector('#del-back').addEventListener('click', () => openMember(mem.id));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if ($('del-go').disabled) return;
    await busy($('del-go'), 'Deleting…', async () => {
      const { error } = await sb.rpc('delete_member', { p_member: mem.id, p_confirm: f.confirm.value });
      if (error) return toast(/function|schema cache/i.test(error.message) ? 'Run 019_delete_member.sql in Supabase first.' : errText(error), 'bad');
      closeModal(); toast(`${mem.full_name} deleted`, 'good'); loadMembers();
    });
  });
}

// Two-tap confirm without a browser dialog
function confirmInline(btn, label) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; const old = btn.textContent; btn.textContent = label;
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = old; }, 3000);
  return false;
}

// =====================================================================
// Shared form parts: plan picker, fees, payment
// =====================================================================
// Plans offered for a member of this section: that section's plans and "both" plans,
// or every plan when the administrator lets receptionists see both sections' plans
function plansFor(section, plans = MEM.plans || []) {
  if (ME.gymRow?.desk_sees_all_plans) return plans;
  return plans.filter(p => !p.section || p.section === section);
}
const planSecTag = p => p.section ? `<span class="sec-txt sec-${p.section}"> · ${SECTION_LABEL[p.section]}</span>` : '';
// Re-draw the plan cards when the section changes on a form
function wirePlanSection(form, getSection) {
  form.querySelectorAll('[name=section]').forEach(r => r.addEventListener('change', () => {
    const box = form.querySelector('.plan-box'); if (!box) return;
    const list = plansFor(getSection()), cur = form.querySelector('[name=plan]:checked')?.value;
    box.innerHTML = planPickerHTML(list, list.some(p => p.id === cur) ? cur : list[0]?.id);
    form.dispatchEvent(new Event('change'));
  }));
}
function planPickerHTML(plans, selected) {
  if (!plans.length) return `<div class="hint">No membership plans yet. ${isOwner() ? 'Add them under <a href="#plans" data-close>Plans &amp; Fees</a>.' : 'Ask the administrator or manager to add plans.'}</div>`;
  return `<div class="plan-pick" role="radiogroup" aria-label="Plan">${plans.map(p => `
    <label class="plan-card"><input type="radio" name="plan" value="${p.id}" ${p.id === selected ? 'checked' : ''}>
      <span><strong>${esc(p.name)}</strong><span class="muted small">${planLength(p)}${p.includes_pt ? ' · with trainer' : ''}${ME.gymRow?.desk_sees_all_plans ? planSecTag(p) : ''}</span></span>
      <b>${money(p.price)}</b></label>`).join('')}</div>`;
}

function paymentHTML({ discount = false, kind = true, method = true } = {}) {
  const boss = isOwner();
  return `
    ${discount ? `<div class="disc-row"><span class="lbl">Discount</span>
      <div class="chips tight" role="radiogroup" aria-label="Discount">${[0, 100, 200, 300].map(d => `
        <label class="chip"><input type="radio" name="disc" value="${d}" ${d === 0 ? 'checked' : ''}>${d ? 'Rs ' + d : 'None'}</label>`).join('')}
        <label class="chip"><input type="radio" name="disc" value="other">Other</label></div>
      <input name="disc_other" type="number" min="0" step="1" inputmode="numeric" placeholder="Discount in Rs" class="disc-other" hidden>
      ${isBossRole(ME.role) ? '' : '<p class="muted small disc-note" hidden>The administrator and the manager are told about any other amount.</p>'}
    </div>` : ''}
    ${kind ? `<div class="pay-kind"><span class="lbl">Paying</span>
      <div class="seg" role="radiogroup" aria-label="Paying"><button type="button" data-paykind="full" aria-selected="true">Full amount</button><button type="button" data-paykind="part" aria-selected="false">Part now, rest later</button></div>
    </div>` : ''}
    <div class="grid2">
      <label>Amount received<input name="amount" type="number" min="0" step="1" inputmode="numeric"></label>
      ${method ? `<div><span class="lbl">Method</span>${methodChipsHTML()}</div>` : ''}
    </div>
    <label class="due-by" hidden>Rest to be paid by <span class="muted small">(optional: shows in Fees Due)</span><input name="due_by" type="date" min="${todayISO()}" value="${addDaysISO(todayISO(), 7)}"></label>
    ${recvByHTML()}
    <p class="bal-line" id="bal-line"></p>`;
}
// Who took the money: the administrator can choose any staff member; everyone else is shown as themselves
function recvByHTML() {
  if (ME.role !== 'owner') return `<p class="recv-me muted small">Received by <b>${esc(ME.name || 'you')}</b></p>`;
  setTimeout(fillRecvSelects, 0);
  return `<label class="recv-by">Received by <span class="muted small">(who took the money / made the receipt)</span>
    <select name="recv_by" class="recv-select"><option value="${ME.user.id}">${esc(ME.name || 'Me')} (me)</option></select></label>`;
}
let RECV_STAFF = null;
async function fillRecvSelects() {
  const sels = [...document.querySelectorAll('select.recv-select:not([data-filled])')]; if (!sels.length) return;
  if (!RECV_STAFF) {
    const { data } = await sb.from('staff').select('id, full_name, role, section, active').eq('active', true).order('full_name');
    RECV_STAFF = (data || []).filter(x => x.id !== ME.user.id && x.role !== 'worker' && x.role !== 'phone' && x.has_login !== false);
  }
  sels.forEach(sel => {
    sel.dataset.filled = '1';
    const cur = sel.dataset.current;
    RECV_STAFF.forEach(x => sel.insertAdjacentHTML('beforeend', `<option value="${x.id}">${esc(x.full_name)} (${ROLE_LABELS[x.role]}${x.section ? ' · ' + SECTION_LABEL[x.section] : ''})</option>`));
    if (cur) sel.value = cur;
  });
}
const recvName = form => { const sel = form.elements.recv_by; return sel && sel.value !== ME.user.id ? sel.selectedOptions[0].textContent.replace(/\s*\(.*\)$/, '') : null; };
const recvChosen = form => (ME.role === 'owner' && form.elements.recv_by?.value) || ME.user.id;
// After register / renew (which record the person logged in): put the chosen person on the receipt
async function applyRecv(form, receiptNo) {
  const who = recvChosen(form);
  if (who === ME.user.id || !receiptNo) return;
  const { error } = await sb.from('payments').update({ received_by: who }).eq('receipt_no', receiptNo);
  if (error) toast('Saved, but “received by” didn’t change: ' + errText(error), 'bad');
}

function methodChipsHTML() {
  return `<div class="chips tight" role="radiogroup" aria-label="Mode of payment">${['cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card'].map((m, i) => `
    <label class="chip"><input type="radio" name="method" value="${m}" ${i === 0 ? 'checked' : ''}>${METHOD_LABEL[m]}</label>`).join('')}</div>`;
}
// discount chosen in the form (Rs)
function formDiscount(form) {
  const v = form.querySelector('[name=disc]:checked')?.value || '0';
  return v === 'other' ? Math.max(0, Number(form.elements.disc_other?.value || 0)) : Number(v);
}

// Keeps end date, totals and balance up to date as the form changes
function wireFees(form, { admission = 0, startFixed = null } = {}) {
  const owner = isOwner();
  const get = n => form.elements[n];
  let part = false;
  const setPart = on => {
    part = on;
    form.querySelectorAll('[data-paykind]').forEach(b => b.setAttribute('aria-selected', (b.dataset.paykind === 'part') === on));
    const dueBy = form.querySelector('.due-by'); if (dueBy) dueBy.hidden = !on;
    if (on) { get('amount').value = ''; get('amount').focus(); }
    update();
  };
  form.querySelectorAll('[data-paykind]').forEach(b => b.addEventListener('click', () => setPart(b.dataset.paykind === 'part')));
  let curTotal = 0;
  get('amount')?.addEventListener('input', () => {
    part = Number(get('amount').value || 0) !== curTotal;   // typing a different amount means part payment
    form.querySelectorAll('[data-paykind]').forEach(b => b.setAttribute('aria-selected', (b.dataset.paykind === 'part') === part));
    const d = form.querySelector('.due-by'); if (d) d.hidden = !part;
    update();
  });
  form.addEventListener('change', e => {      // on the form: the switch is drawn again when the section changes
    if (e.target.name !== 'waive_adm') return;
    const more = form.querySelector('.waive-more'); if (more) { more.hidden = !e.target.checked; if (e.target.checked) form.elements.waive_reason?.focus(); }
    const a = get('admission'); if (a && owner && ME.role === 'owner') { a.disabled = e.target.checked; }
    update();
  });
  form.querySelectorAll('[name=disc]').forEach(r => r.addEventListener('change', () => {
    const o = get('disc_other'); if (o) { o.hidden = r.value !== 'other' || !r.checked; if (!o.hidden) o.focus(); }
    const dn = form.querySelector('.disc-note'); if (dn && o) dn.hidden = o.hidden;
  }));

  function update() {
    const plan = (MEM.plans || []).find(p => p.id === form.querySelector('[name=plan]:checked')?.value);
    const start = get('start')?.value || startFixed || todayISO();
    const out = form.querySelector('#fees');
    if (!plan) { out.innerHTML = ''; form.querySelector('#bal-line').textContent = ''; return; }
    if (!owner) { if (get('price')) get('price').value = plan.price; }
    else if (get('price') && (!get('price').dataset.touched)) get('price').value = plan.price;
    const price = Number(get('price')?.value || plan.price);
    const disc = Math.min(formDiscount(form), price);
    const admFull = Number(get('admission')?.value ?? (typeof admission === 'function' ? admission() : admission)) || 0;
    const waive = waiveOn(form), admin = ME.role === 'owner';
    const adm = waive && admin ? 0 : admFull;              // administrator: off straight away
    const pendingAdm = waive && !admin ? admFull : 0;      // others: stays owed until approved
    const total = price - disc + adm; curTotal = total - pendingAdm;
    out.innerHTML = `
      <div class="fee-row"><span>Ends</span><b>${fmtDay(get('end')?.value || planEnd(plan, start))}</b></div>
      <div class="fee-row"><span>Plan fee</span><b>${money(price)}</b></div>
      ${disc ? `<div class="fee-row disc"><span>Discount</span><b>− ${money(disc)}</b></div>` : ''}
      ${pendingAdm ? `<div class="fee-row"><span>Admission fee <span class="muted small">(switch-off asked)</span></span><b>${money(pendingAdm)}</b></div>`
        : waive && admFull ? `<div class="fee-row disc"><span>Admission fee</span><b><s>${money(admFull)}</s> Off</b></div>`
        : adm ? `<div class="fee-row"><span>Admission fee</span><b>${money(adm)}</b></div>` : ''}
      <div class="fee-row total"><span>Total</span><b>${money(total)}</b></div>`;
    if (!part && get('amount')) get('amount').value = total - pendingAdm;
    const paid = Number(get('amount')?.value || 0);
    const left = total - paid - pendingAdm;
    form.querySelector('#bal-line').innerHTML = paid > total ? `<span class="due">More than the total. Check the amount.</span>`
      : (left > 0 ? `Paying ${money(paid)} now · <b class="due">${money(left)} left to pay</b>${part && get('due_by')?.value ? ` by ${fmtDay(get('due_by').value)}` : ''}` : '✓ Paid in full')
        + (pendingAdm ? `<br><span class="muted small">+ ${money(pendingAdm)} admission fee waits for the administrator’s OK</span>` : '');
  }
  form.addEventListener('change', update);
  form.addEventListener('input', e => { if (['price', 'admission', 'disc_other', 'due_by'].includes(e.target.name)) { if (e.target.name !== 'due_by' && e.target.name !== 'disc_other') e.target.dataset.touched = 1; update(); } });
  update();
  return update;
}

// Administrator: approve / decline an admission fee switch-off
async function decideWaiver(btn, after) {
  const [id, ok] = btn.dataset.waive.split(':');
  await busy(btn, '…', async () => {
    const { error } = await sb.rpc('decide_waiver', { p_id: id, p_approve: ok === '1', p_note: null });
    if (error) return toast(errText(error), 'bad');
    toast(ok === '1' ? 'Admission fee switched off' : 'Admission fee kept', 'good'); after?.();
  });
}
async function openWaivers() {
  const body = openModal({ title: 'Admission fee switch-offs', body: '<div class="charging"><span></span></div>', onClose: () => { if (currentView === 'dashboard') route(true); } });
  await staffNames().catch(() => {});
  const { data, error } = await sb.from('admission_waivers').select('*, members(full_name, member_code, section)').eq('status', 'requested').order('requested_at');
  if (error) return setModal('Admission fee switch-offs', `<p class="error">${esc(errText(error))}</p>`);
  const b = setModal('Admission fee switch-offs', data.length ? `<div class="cx-list">${data.map(w => `
    <article class="cx-card requested">
      <div class="cx-top"><b>${esc(w.members?.full_name || '')} <span class="muted small">${memCode(w.members?.member_code, w.member_id)} · ${SECTION_LABEL[w.section] || ''}</span></b><b>${money(w.amount)}</b></div>
      ${w.reason ? `<p class="cx-reason">“${esc(w.reason)}”</p>` : ''}
      <p class="muted small">Asked by ${esc(STAFF_NAMES?.[w.requested_by] || 'staff')}, ${new Date(w.requested_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
      <div class="btn-row"><button class="btn btn-primary sm" data-waive="${w.id}:1">Switch it off</button><button class="btn btn-ghost sm" data-waive="${w.id}:0">Keep the fee</button><button class="btn btn-ghost sm" data-openm="${w.member_id}">Open member</button></div>
    </article>`).join('')}</div>` : '<p class="empty">Nothing waiting.</p>');
  b.querySelectorAll('[data-waive]').forEach(x => x.addEventListener('click', () => decideWaiver(x, openWaivers)));
  b.querySelectorAll('[data-openm]').forEach(x => x.addEventListener('click', () => openMember(x.dataset.openm)));
}

// Duration: From / To dates. They follow the receipt date and the plan, but anyone can change them
// (membership started earlier, or booked in advance).
function periodHTML(start, flagHTML = '') {
  return `<div class="period">
    <span class="lbl">Duration ${flagHTML}<span class="muted small" id="md-len"></span></span>
    <div class="grid2 period-dates">
      <label>From<input name="start" type="date" value="${start}"></label>
      <label>To<input name="end" type="date"></label>
    </div>
    <p class="muted small period-note" id="md-period-note"></p>
  </div>`;
}
// Membership details: name and contact copy what's typed above; the duration follows the plan and dates
function wireMdMirror(form) {
  const q = sel => form.querySelector(sel);
  const plan = () => (MEM.plans || []).find(p => p.id === form.querySelector('[name=plan]:checked')?.value);
  const len = (a, b) => { const d = Math.round((new Date(b) - new Date(a)) / 864e5) + 1; return d >= 28 && d % 30 < 4 && d < 400 ? `${Math.round(d / 30)} month${Math.round(d / 30) === 1 ? '' : 's'} (${d} days)` : `${d} day${d === 1 ? '' : 's'}`; };
  const mirror = e => {
    const t = e?.target?.name;
    if (q('#md-name')) q('#md-name').value = titleCase(form.full_name.value.trim());
    if (q('#md-phone')) q('#md-phone').value = form.phone.value.trim();
    const st = form.start, en = form.end, rd = form.receipt_date; if (!st) return;
    if (t === 'start') st.dataset.touched = '1';
    if (t === 'end') en.dataset.touched = '1';
    if (t === 'receipt_date' && rd.value && !st.dataset.touched) st.value = rd.value;   // starts on the receipt date unless changed
    const pl = plan();
    if (pl && st.value && (!en.dataset.touched || t === 'plan' || t === 'start')) { en.value = planEnd(pl, st.value); if (t === 'plan' || t === 'start') delete en.dataset.touched; }
    if (en.value && st.value && en.value < st.value) en.setCustomValidity('Ends before it starts'); else en.setCustomValidity('');
    if (q('#md-len')) q('#md-len').textContent = st.value && en.value && en.value >= st.value ? `· ${len(st.value, en.value)}` : '';
    const note = q('#md-period-note'), today = todayISO(), rdv = rd?.value || today;
    if (note) note.textContent = !st.value ? '' : st.value > rdv ? `Advance booking: starts ${fmtDay(st.value)}.` : st.value < rdv ? `Started before the receipt date (${fmtDay(rdv)}).` : '';
  };
  form.addEventListener('input', mirror); form.addEventListener('change', mirror); mirror({ target: { name: 'plan' } });
}
// After registering: if the end date was changed by hand, save it on the membership
async function saveCustomEnd(memberId, form, result) {
  const end = form.end?.value;
  if (!end || !result?.end_date || end === result.end_date) return;
  const { error } = await sb.from('subscriptions').update({ end_date: end }).eq('member_id', memberId).eq('start_date', result.start_date);
  if (!error) result.end_date = end;
}

// Renewing: receptionists and trainers must type the paper receipt no., unless the administrator switched it off
const paperMust = () => !isBossRole(ME.role) && ME.gymRow?.renew_paper_required !== false;

// Gym's own paper receipt number: its own column (021) or, before that is run, in the notes
// Old paper receipt typed in later: date its payment on the receipt date (024_receipt_dates.sql)
async function moveToReceiptDate(memberId, date) {
  if (!date) return;
  const { error } = await sb.rpc('set_receipt_date', { p_member: memberId, p_date: date });
  if (error && !/function|schema cache/i.test(error.message)) console.warn('receipt date', error.message);
}
// Photo of the gym's paper receipt, kept with the member (paper-forms bucket, 009_paper_forms.sql)
async function keepPaperReceipt(mem, file, info = {}) {
  let blob = file;
  try { if (typeof prepareImage === 'function') blob = (await prepareImage(file)).blob || file; } catch (_) {}
  const path = `${ME.gym.id}/${crypto.randomUUID ? crypto.randomUUID() : Date.now()}.jpg`;
  const up = await sb.storage.from('paper-forms').upload(path, blob, { contentType: 'image/jpeg' });
  if (up.error) throw new Error(/bucket|not found/i.test(up.error.message) ? 'Photo storage isn’t set up yet (run 009_paper_forms.sql).' : up.error.message);
  const v = x => ({ value: x == null ? '' : String(x), flag: 'ok' });
  const { error } = await sb.from('paper_scans').insert({
    kind: 'receipt', image_path: path, status: 'done', section: mem.section || null, member_id: mem.id, created_by: ME.user.id,
    note: info.note || 'Renewal', fields: { receipt_no: v(info.paperNo), app_receipt: v(info.appNo), plan: v(info.plan), start: v(info.start), end: v(info.end) },
  });
  if (error) { await sb.storage.from('paper-forms').remove([path]).catch(() => {}); throw error; }
}

async function savePaperNo(memberId, no, notes, date, appReceipt) {
  if (date && date < todayISO()) await moveToReceiptDate(memberId, date);
  // the gym receipt no. from a renewal / payment (057): allowed for whoever takes the payment
  if (no) {
    const { error: e1 } = await sb.rpc('set_paper_receipt', { p_member: memberId, p_no: no, p_date: date || null, p_app_receipt: appReceipt || null });
    if (!e1) return;
    if (!/set_paper_receipt|schema cache|function/i.test(e1.message)) { toast(`The gym receipt no. wasn’t saved: ${errText(e1)}`, 'bad'); return; }
  }
  const upd = { ...(no ? { paper_receipt_no: no } : {}), ...(date && date !== todayISO() ? { paper_receipt_date: date } : {}) };
  if (!Object.keys(upd).length) return;
  let { error } = await sb.from('members').update(upd).eq('id', memberId);
  if (error && /paper_receipt_date/i.test(error.message) && no) ({ error } = await sb.from('members').update({ paper_receipt_no: no }).eq('id', memberId));
  if (error && /Only the administrator/i.test(error.message)) { toast('The new gym receipt no. wasn’t saved. Ask the administrator to run 057_renewal_receipt_no.sql in Supabase.', 'bad'); return; }
  if (error && /column|schema cache/i.test(error.message)) {
    const extra = [no ? `Gym receipt no. ${no}` : '', date && date !== todayISO() ? `receipt date ${fmtDay(date)}` : ''].filter(Boolean).join(', ');
    if (extra) await sb.from('members').update({ notes: [notes, extra].filter(Boolean).join(' · ') }).eq('id', memberId);
  }
}

// The admission fee of a section (098); before that file is run there is one fee for both
const admissionFor = sec => Number((sec === 'ladies' ? ME.gymRow?.admission_fee_ladies : null) ?? ME.gymRow?.admission_fee ?? 0);
const formSection = form => form.querySelector('[name=section]:checked, [name=section][type=hidden]').value;
// Changing the section on a registration form brings that section's fee, unless another one was typed
function wireAdmission(form, update) {
  form.querySelectorAll('[name=section][type=radio]').forEach(r => r.addEventListener('change', () => {
    const fee = admissionFor(formSection(form)), a = form.elements.admission, slot = form.querySelector('.adm-slot'), on = waiveOn(form), why = form.elements.waive_reason?.value || '';
    if (a && !a.dataset.touched) a.value = fee;
    if (slot) { slot.innerHTML = waiveAdmHTML(fee); const w = form.elements.waive_adm; if (on && w) { w.checked = true; if (form.elements.waive_reason) { form.elements.waive_reason.value = why; slot.querySelector('.waive-more').hidden = false; } } else if (a) a.disabled = false; }
    update();
  }));
}
// "No admission fee" switch for the registration forms
function waiveAdmHTML(admission) {
  if (!admission) return '';
  const admin = ME.role === 'owner';
  return `<div class="waive-box">
    <label class="switch waive-switch"><input type="checkbox" name="waive_adm"><span class="track"></span>
      <span>No admission fee <span class="muted small">(${money(admission)})</span></span></label>
    ${admin ? '' : `<div class="waive-more" hidden>
      <p class="muted small">The administrator has to approve this. Until then the ${money(admission)} stays owed; once approved it is removed.</p>
      <label>Why? <span class="muted small">(helps the administrator decide)</span><input name="waive_reason" maxlength="160" placeholder="e.g. Old member coming back, family of a member, offer"></label>
    </div>`}
  </div>`;
}
const waiveOn = form => !!form.elements.waive_adm?.checked;
// After registering: send the reason with the request
async function sendWaiverReason(memberId, reason) {
  if (!reason) return;
  const { data } = await sb.from('admission_waivers').select('id').eq('member_id', memberId).eq('status', 'requested').limit(1).maybeSingle();
  if (data) await sb.rpc('waiver_reason', { p_id: data.id, p_reason: reason });
}

// Call register / renew; works before 014_part_payment_discount.sql is run (without discount and pay-by date)
async function rpcFees(name, args) {
  let r = await sb.rpc(name, args);
  if (r.error && /100, 200 or 300/.test(r.error.message)) return { error: { message: 'Other discounts aren’t switched on yet: the administrator needs to run 058_other_discount.sql in Supabase. Until then, choose Rs 100, 200 or 300.' } };
  if (r.error && /function|p_waive|schema cache/i.test(r.error.message) && args.p_waive_admission) {
    return { error: { message: 'To switch off the admission fee, run 020_admission_waiver.sql in Supabase first.' } };
  }
  if (r.error && /function|p_discount|p_due_by|schema cache/i.test(r.error.message) && (args.p_discount != null || args.p_due_by != null)) {
    const { p_discount, p_due_by, p_waive_admission, ...rest } = args;
    if (p_discount) return { error: { message: 'To give discounts here, run 014_part_payment_discount.sql in Supabase first.' } };
    r = await sb.rpc(name, rest);
  }
  return r;
}
function feeArgs(form, total) {
  const paid = Number(form.elements.amount?.value || 0);
  return { p_discount: formDiscount(form) || 0, p_due_by: paid < total && !form.querySelector('.due-by')?.hidden ? (form.elements.due_by?.value || null) : null };
}

// =====================================================================
// New registration
// =====================================================================
async function openRegistration() {
  const secs = mySections();
  const sec = secs.includes(MEM.section) ? MEM.section : secs[0];
  openModal({ title: 'New registration', body: '<div class="charging"><span></span></div>', wide: true, onClose: loadMembers });
  let plans = [];
  try { plans = await loadPlans(true); } catch (e) { setModal(null, `<p class="error">${esc(errText(e))}</p>`); return; }
  const admission = admissionFor(sec);
  const owner = isOwner();

  const body = setModal('New registration', `
    <form id="reg-form" class="form" novalidate autocomplete="off">
      ${secs.length > 1 ? `
        <div class="seg seg-full" role="radiogroup" aria-label="Section">${secs.map(s => `
          <label><input type="radio" name="section" value="${s}" ${s === sec ? 'checked' : ''}><span>${SECTION_LABEL[s]}</span></label>`).join('')}</div>`
        : `<input type="hidden" name="section" value="${sec}"><span class="sec-badge sec-${sec}">${SECTION_LABEL[sec]} section</span>`}

      ${ME.role === 'owner' ? `<label class="switch name-only"><input type="checkbox" name="name_only"><span class="track"></span>
        <span>Only the name for now <span class="muted small">(fill in phone, plan and the rest later; it shows under Needs attention)</span></span></label>` : ''}
      <div class="grid2">
        <label>Full name *<input name="full_name" required autocapitalize="words" placeholder="e.g. Ali Raza"></label>
        <label class="reg-rest">Phone *<input name="phone" type="tel" inputmode="tel" required placeholder="03xx xxxxxxx"></label>
      </div>
      <div id="prev-box" aria-live="polite"></div>

      <div class="grid3 reg-rest">
        <label>Date of birth<input name="dob" type="date" max="${todayISO()}"></label>
        <label>Emergency contact<input name="em_name" placeholder="Name"></label>
        <label>Emergency phone<input name="em_phone" type="tel" inputmode="tel"></label>
      </div>

      <details class="health reg-rest">
        <summary>Health form <span class="muted small">Private: only the administrator, manager and the member's trainer can see it</span></summary>
        <div class="grid2">
          <label>Blood pressure<input name="bp" placeholder="e.g. 120/80"></label>
          <label>Medications<input name="meds"></label>
          <label>Medical conditions<textarea name="conditions" rows="2" placeholder="Diabetes, asthma, heart problems…"></textarea></label>
          <label>Injuries / surgeries<textarea name="injuries" rows="2" placeholder="Back pain, knee surgery…"></textarea></label>
        </div>
      </details>

      <div class="reg-rest">
      <section class="md-card">
        <h3 class="sub-h">Membership details</h3>
        <div class="grid2">
          <label>Gym receipt no. <span class="muted small">(on the paper receipt)</span><input name="paper_no" inputmode="numeric" maxlength="20" placeholder="e.g. 1234"></label>
          <label>Receipt date<input name="receipt_date" type="date" value="${todayISO()}" max="${todayISO()}"></label>
          <label>Name<input id="md-name" readonly tabindex="-1" placeholder="from the details above"></label>
          <label>Contact<input id="md-phone" readonly tabindex="-1" placeholder="from the details above"></label>
        </div>
        <span class="lbl">Membership plan</span>
        <div class="plan-box">${planPickerHTML(plansFor(sec, plans), plansFor(sec, plans)[0]?.id)}</div>
        ${plans.length ? `${periodHTML(todayISO())}
          <span class="lbl">Mode of payment</span>${methodChipsHTML()}` : ''}
      </section>
      ${plans.length ? `
      <div class="grid2 fee-grid">
        <div>
          ${owner ? `<div class="grid2 tight">
            <label>Plan fee<input name="price" type="number" min="0" step="1"></label>
            <label>Admission fee<input name="admission" type="number" min="0" step="1" value="${admission}"></label></div>` : ''}
          <div class="adm-slot">${waiveAdmHTML(admission)}</div>
        </div>
        <div class="fees" id="fees"></div>
      </div>
      <h3 class="sub-h">Payment</h3>
      ${paymentHTML({ discount: true, method: false })}` : '<div id="fees"></div><p id="bal-line"></p>'}
      </div>

      <label>Notes<textarea name="notes" rows="2" placeholder="Anything the gym should know"></textarea></label>
      ${ME.gymRow?.require_approval && !owner ? '<p class="hint small">The administrator or manager will approve this registration before it becomes active.</p>' : ''}
      <p class="error" id="reg-err" role="alert" hidden></p>
      <div class="btn-row end">
        <button type="button" class="btn btn-ghost" data-close>Cancel</button>
        <button type="submit" class="btn btn-primary" id="reg-save">Register member</button>
      </div>
    </form>`);

  const form = body.querySelector('#reg-form');
  if (plans.length) wireAdmission(form, wireFees(form, { admission: () => admissionFor(formSection(form)) }));
  const fullNameOk = wireFullName(form, form.full_name);
  const nameOnly = () => !!form.elements.name_only?.checked;
  form.elements.name_only?.addEventListener('change', () => {
    form.querySelectorAll('.reg-rest').forEach(x => { x.hidden = nameOnly(); });
    body.querySelector('#reg-save').textContent = nameOnly() ? 'Save name' : 'Register member';
    form.full_name.focus();
  });
  const regTotal = () => {
    const pl = (MEM.plans || []).find(p => p.id === form.querySelector('[name=plan]:checked')?.value); if (!pl) return 0;
    const price = Number(form.elements.price?.value || pl.price);
    return price - Math.min(formDiscount(form), price) + (waiveOn(form) && ME.role === 'owner' ? 0 : (Number(form.elements.admission?.value ?? admissionFor(formSection(form))) || 0));
  };
  wirePlanSection(form, () => form.querySelector('[name=section]:checked, [name=section][type=hidden]').value);
  wireMdMirror(form);

  // ---- Previous member lookup (same section) ----
  const prevBox = body.querySelector('#prev-box');
  let lookTurn = 0;
  const lookup = debounce(async () => {
    const turn = ++lookTurn;
    const name = form.full_name.value.trim().replace(/[,()%*\\]/g, ' ').trim();
    const digits = form.phone.value.replace(/\D/g, '');
    const section = form.querySelector('[name=section]:checked, [name=section][type=hidden]').value;
    const ors = [];
    if (name.length >= 3) ors.push(`full_name.ilike.%${name}%`);
    if (digits.length >= 4) ors.push(`phone.ilike.%${digits.slice(-7)}%`);
    if (!ors.length) { prevBox.innerHTML = ''; return; }
    const { data } = await sb.from('members').select('id, full_name, member_code, phone, active, registration_status')
      .eq('section', section).or(ors.join(',')).limit(5);
    if (!data?.length) { prevBox.innerHTML = ''; return; }
    const [{ data: st }, rcs] = await Promise.all([
      sb.from('member_status').select('member_id, status, days_left, plan_name, end_date').in('member_id', data.map(d => d.id)),
      prevReceipts(data.map(d => d.id)).catch(() => ({}))]);
    if (turn !== lookTurn) return;   // they typed more meanwhile
    const stMap = Object.fromEntries((st || []).map(x => [x.member_id, x]));
    const samePhone = digits.length >= 10 && data.find(d => (d.phone || '').endsWith(digits.slice(-10)));
    prevBox.innerHTML = `
      <div class="prev ${samePhone ? 'strong' : ''}">
        <strong>${samePhone ? `This phone number already belongs to ${esc(samePhone.full_name)}` : 'Already a member? Found in your records:'}</strong>
        <ul>${data.map(d => {
          const x = stMap[d.id];
          return `<li>
            <span><b>${esc(d.full_name)}</b> <span class="muted small">${memCode(d.member_code, d.id)} · ${esc(d.phone || '')}</span><br>
              <span class="small">${x ? `${statusPill(x.status, x.days_left)} ${x.plan_name ? `${esc(x.plan_name)}, ends ${fmtDay(x.end_date)}` : ''}` : '<span class="muted">Removed member</span>'}</span>${rcs[d.id] || ''}</span>
            <button type="button" class="btn btn-ghost sm" data-renew="${d.id}">Renew this member</button></li>`; }).join('')}</ul>
      </div>`;
    prevBox.querySelectorAll('[data-renew]').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.renew;
      const [{ data: mem }, { data: s }] = await Promise.all([
        sb.from('members').select('*').eq('id', id).single(),
        sb.from('member_status').select('*').eq('member_id', id).maybeSingle()]);
      openRenewal(mem, s || {});
    }));
  }, 300);
  form.full_name.addEventListener('input', lookup);
  form.phone.addEventListener('input', lookup);
  form.querySelectorAll('[name=section]').forEach(r => r.addEventListener('change', lookup));
  form.full_name.addEventListener('blur', () => { form.full_name.value = titleCase(form.full_name.value.trim().replace(/\s+/g, ' ')); });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#reg-err'); err.hidden = true;
    const f = form.elements;
    const fail = msg => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); };
    if (!f.full_name.value.trim()) return fail('Enter the member’s name.');
    if (!fullNameOk()) { f.full_name.focus(); return fail('Write the member’s full name (first and last name), or tick “only one name”.'); }
    if (nameOnly()) {
      await busy(body.querySelector('#reg-save'), 'Saving…', async () => {
        const { data, error } = await sb.rpc('register_member', { p_full_name: titleCase(f.full_name.value.trim()), p_phone: null,
          p_section: form.querySelector('[name=section]:checked, [name=section][type=hidden]').value });
        if (error) return fail(/phone/i.test(error.message) ? 'To save just a name, run 022_name_only_registration.sql in Supabase first.' : errText(error));
        closeModal(); toast(`${data.full_name} saved (${data.member_code}). Fill in the rest from Needs attention.`, 'good'); loadMembers();
      });
      return;
    }
    if (f.phone.value.replace(/\D/g, '').length < 10) return fail('Enter a full phone number (e.g. 0300 1234567).');
    const plan = form.querySelector('[name=plan]:checked')?.value || null;
    if (plans.length && !plan) return fail('Choose a membership plan.');

    await busy(body.querySelector('#reg-save'), 'Saving…', async () => {
      const args = {
        p_full_name: titleCase(f.full_name.value.trim()), p_phone: f.phone.value.trim(),
        p_section: form.querySelector('[name=section]:checked, [name=section][type=hidden]').value,
        p_date_of_birth: f.dob.value || null,
        p_emergency_name: f.em_name.value || null, p_emergency_phone: f.em_phone.value || null, p_notes: f.notes.value || null,
        p_blood_pressure: f.bp.value || null, p_conditions: f.conditions.value || null,
        p_injuries: f.injuries.value || null, p_medications: f.meds.value || null,
        p_plan: plan, p_start: f.start?.value || null,
        p_price: owner && f.price ? Number(f.price.value) : null,
        p_admission: owner && f.admission && !f.admission.disabled ? Number(f.admission.value) : null,
        p_amount: f.amount ? Number(f.amount.value || 0) : 0,
        ...(waiveOn(form) ? { p_waive_admission: true } : {}),
        p_method: form.querySelector('[name=method]:checked')?.value || 'cash',
      };
      if (plan) Object.assign(args, feeArgs(form, regTotal()));
      if (args.p_amount > regTotal() && plan) return fail('The amount received is more than the total.');
      const { data, error } = await rpcFees('register_member', args);
      if (error) return fail(errText(error));
      if (data.waiver === 'requested') await sendWaiverReason(data.member_id, f.waive_reason?.value.trim());
      await saveCustomEnd(data.member_id, form, data);
      await applyRecv(form, data.receipt_no);
      const paperNo = f.paper_no.value.trim();
      if (paperNo || f.receipt_date?.value) await savePaperNo(data.member_id, paperNo, args.p_notes, f.receipt_date?.value, data.receipt_no);
      showReceipt({ ...data, kind: 'register', paper_no: paperNo || null, receipt_date: f.receipt_date?.value || null, received_by_name: recvName(form) }, 'Member registered', args.p_phone);
    });
  });
}


// ---------- Send a receipt to the member's WhatsApp (040_receipt_links.sql gives each receipt a private link) ----------
async function receiptLink(no) {
  if (!no) return null;
  const { data, error } = await sb.rpc('receipt_token', { p_receipt: Number(no) });
  if (error || !data) return null;
  const u = new URL('receipt.html', location.href); u.hash = ''; u.search = ''; u.searchParams.set('r', data);
  return u.href;
}
function receiptWaText(r, link) {
  const d = x => x ? fmtDay(x) : '';
  const first = String(r.full_name || '').split(' ')[0];
  return [`Assalam-o-Alaikum ${first}!`,
    r.kind === 'renew' ? `Your ${ME.gym?.name || 'Giants Gym'} membership has been renewed.` : r.kind === 'register' ? `Welcome to ${ME.gym?.name || 'Giants Gym'}! You're registered.` : `Thank you for your payment to ${ME.gym?.name || 'Giants Gym'}.`,
    '',
    `Receipt No. ${r.receipt_no || r.no || ''}${r.member_code ? ` · ${r.member_code}` : ''}`,
    r.plan_name ? `Plan: ${r.plan_name}${r.start_date ? ` (${d(r.start_date)} – ${d(r.end_date)})` : ''}` : '',
    r.paid != null || r.amount != null ? `Paid: ${money(r.paid ?? r.amount)}${r.method ? ` (${METHOD_LABEL[r.method] || r.method})` : ''}` : '',
    Number(r.balance) > 0 ? `Balance due: ${money(r.balance)}${r.due_by ? ` by ${d(r.due_by)}` : ''}` : '',
    link ? `\nYour receipt: ${link}` : '',
    '', 'Thank you for training with us 💪'].filter((x, i, a) => x !== '' || (a[i - 1] !== '' && i > 0)).join('\n').replace(/\n{3,}/g, '\n\n');
}
// Opens the member's WhatsApp chat with the receipt message (tab opened first so phones don't block it)
async function sendReceiptWA(r, phone) {
  const w = waBizOn() ? null : window.open('', '_blank');   // Business opens the app instead of a tab
  const link = await receiptLink(r.receipt_no || r.no);
  const href = waTo(phone, receiptWaText(r, link));
  if (!href) { w?.close(); return toast('This phone number cannot be used on WhatsApp', 'bad'); }
  if (w) w.location.href = href; else location.href = waUrl(href);
  if (!link) toast('Sent without the receipt link. Run 040_receipt_links.sql in Supabase to include it.', 'bad');
}

function showReceipt(r, title, phone) {
  const mem = { ...r, phone };
  const invite = communityInviteHref(mem);
  const b = setModal(`${title} <span class="tick">✓</span>`, `
    ${receiptHTML(r)}
    ${phone && r.receipt_no && waTo(phone, 'x') ? `<a class="btn wa-go no-print rc-send" id="rc-wa" href="${esc(waTo(phone, receiptWaText(r, null)))}" target="_blank" rel="noopener">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.1.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3Z"/></svg>
      Send receipt on WhatsApp</a>` : ''}
    ${invite ? `<a class="btn wa-go community-btn no-print" id="rc-invite" href="${esc(invite)}" target="_blank" rel="noopener">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.1.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3Z"/></svg>
      Invite to WhatsApp community</a>` : ''}
    <div class="btn-row end no-print">
      <button class="btn btn-ghost" id="rc-open">Open member</button>
      <button class="btn btn-ghost" id="rc-print">Print receipt</button>
      <button class="btn btn-primary" data-close>Done</button>
    </div>`);
  b.querySelector('#rc-print').addEventListener('click', () => window.print());
  b.querySelector('#rc-invite')?.addEventListener('click', e => {
    logCommunityInvite(mem); e.currentTarget.classList.add('done'); e.currentTarget.lastChild.textContent = ' Community invite opened ✓';
  });
  b.querySelector('#rc-open').addEventListener('click', () => openMember(r.member_id));
  const waBtn = b.querySelector('#rc-wa');
  if (waBtn) {
    receiptLink(r.receipt_no).then(link => { if (link) waBtn.href = waTo(phone, receiptWaText(r, link)); });
    waBtn.addEventListener('click', () => { waBtn.classList.add('done'); waBtn.lastChild.textContent = ' Receipt sent on WhatsApp ✓'; });
  }
  toast(`${r.full_name} · ${r.member_code}`, 'good');
  if ($('mem-list')) loadMembers();   // the list shows the new receipt numbers straight away
}

// =====================================================================
// Renewal (returning or continuing member)
// =====================================================================
async function openRenewal(mem, s) {
  if (!$('modal')) openModal({ title: 'Renew', body: '', wide: true, onClose: loadMembers });
  let plans = [];
  try { plans = await loadPlans(true); } catch (e) { setModal(null, `<p class="error">${esc(errText(e))}</p>`); return; }
  const owner = isOwner(), join = !!mem.is_online, adm = join ? admissionFor(mem.section) : 0;   // join: an online client (101) becomes a gym member
  const running = s.end_date && s.days_left >= 0;
  const start = running ? addDaysISO(s.end_date, 1) : todayISO();
  const offered = plansFor(mem.section, plans);
  const current = offered.find(p => p.name === s.plan_name)?.id || offered[0]?.id;

  const body = setModal(`${join ? 'Move to gym membership' : 'Renew'} · ${esc(mem.full_name)}`, `
    <form id="ren-form" class="form" novalidate>
      <div class="mem-mini"><span class="avatar sec-${mem.section}">${esc(initials(mem.full_name))}</span>
        <span><strong>${esc(mem.full_name)}</strong> <span class="muted">${memCode(mem.member_code, mem.id)}</span><br>
        <span class="small">${s.plan_name ? `Last plan: ${esc(s.plan_name)}, ${running ? 'ends' : 'ended'} ${fmtDay(s.end_date)}` : 'No plan yet'}</span>
        ${owedOf(s) > 0 ? `<br><span class="small due">Still owed from before: ${money(owedOf(s))} (collect it separately)</span>` : ''}</span></div>
      ${join ? '<p class="hint small">They get a gym member number and a fingerprint ID. Their plans, progress and app login stay. Days left on the online package carry on as Giants Plus.</p>' : ''}
      <div class="plan-box">${planPickerHTML(offered, current)}</div>
      ${plans.length ? `
      <div class="grid2 fee-grid">
        <div>
          <label>Start date<input name="start" type="date" value="${start}"></label>
          ${join && owner ? `<label>Admission fee<input name="admission" type="number" min="0" step="1" value="${adm}"></label>` : ''}
          ${running ? `<p class="muted small">Starts the day after the current plan ends, so no days are lost.</p>` : ''}
          ${owner ? `<label>Plan fee<input name="price" type="number" min="0" step="1"></label>` : ''}
        </div>
        <div class="fees" id="fees"></div>
      </div>
      <h3 class="sub-h">Payment</h3>
      ${paymentHTML({ discount: true })}
      <h3 class="sub-h">Paper receipt ${paperMust() ? '<span class="req-tag">Required</span>' : '<span class="muted small">(optional)</span>'}</h3>
      <div class="grid2 ren-paper">
        <label>Gym receipt no. <span class="muted small">(on the paper receipt)</span><input name="paper_no" inputmode="numeric" maxlength="20" placeholder="e.g. 1234" ${paperMust() ? 'required aria-required="true"' : ''}></label>
        <div class="ren-photo">
          <span class="lbl">Photo of the paper receipt</span>
          <div class="ren-photo-row">
            <label class="btn btn-ghost ren-photo-btn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg><span>Take or choose photo</span>
              <input type="file" name="paper_photo" accept="image/*" capture="environment" hidden></label>
            <span class="ren-photo-prev" hidden><img alt="Paper receipt"><button type="button" class="icon-btn sm" id="ren-photo-x" aria-label="Remove photo">✕</button></span>
          </div>
          <p class="muted small" style="margin:.3rem 0 0">Kept on the member’s page under “Paper forms &amp; receipts”.</p>
        </div>
      </div>` : ''}
      <p class="error" id="ren-err" role="alert" hidden></p>
      <div class="btn-row end">
        <button type="button" class="btn btn-ghost" data-close>Cancel</button>
        <button type="submit" class="btn btn-primary" id="ren-save" ${plans.length ? '' : 'disabled'}>${join ? 'Make them a gym member' : 'Renew membership'}</button>
      </div>
    </form>`);
  const form = body.querySelector('#ren-form');
  if (plans.length) wireFees(form, { admission: adm });
  // paper receipt photo: preview, change or remove
  let paperFile = null;
  const prev = body.querySelector('.ren-photo-prev'), pbtn = body.querySelector('.ren-photo-btn span');
  form.paper_no?.addEventListener('input', () => form.paper_no.classList.remove('invalid'));
  form.paper_photo?.addEventListener('change', () => {
    const f = form.paper_photo.files?.[0]; if (!f) return;
    if (!/^image\//.test(f.type)) { toast('Choose a photo', 'bad'); form.paper_photo.value = ''; return; }
    paperFile = f; prev.querySelector('img').src = URL.createObjectURL(f); prev.hidden = false; pbtn.textContent = 'Change photo';
  });
  body.querySelector('#ren-photo-x')?.addEventListener('click', () => { paperFile = null; form.paper_photo.value = ''; prev.hidden = true; pbtn.textContent = 'Take or choose photo'; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#ren-err'); err.hidden = true;
    const plan = form.querySelector('[name=plan]:checked')?.value;
    if (!plan) { err.textContent = 'Choose a plan.'; err.hidden = false; return; }
    const pl = (MEM.plans || []).find(p => p.id === plan);
    const price = Number(form.price?.value || pl?.price || 0), total = price - Math.min(formDiscount(form), price) + (join ? Number(form.elements.admission?.value ?? adm) || 0 : 0);
    if (Number(form.amount.value || 0) > total) { err.textContent = 'The amount received is more than the fee.'; err.hidden = false; return; }
    if (paperMust() && form.paper_no && !form.paper_no.value.trim()) {
      err.textContent = 'Enter the gym receipt no. from the paper receipt.'; err.hidden = false;
      form.paper_no.focus(); form.paper_no.classList.add('invalid'); return;
    }
    await busy(body.querySelector('#ren-save'), 'Saving…', async () => {
      const { data, error } = await rpcFees(join ? 'online_join_gym' : 'renew_member', {
        ...(join && owner && { p_admission: Number(form.elements.admission?.value) || 0 }),
        p_member: mem.id, p_plan: plan, p_start: form.start.value || null,
        p_price: owner && form.price ? Number(form.price.value) : null,
        p_amount: Number(form.amount.value || 0), p_method: form.querySelector('[name=method]:checked')?.value || 'cash',
        ...feeArgs(form, total),
      });
      if (error) { err.textContent = errText(error); err.hidden = false; return; }
      await applyRecv(form, data.receipt_no);
      const paperNo = form.paper_no?.value.trim();
      if (paperNo) await savePaperNo(mem.id, paperNo, mem.notes, null, data.receipt_no);
      if (paperFile) await keepPaperReceipt(mem, paperFile, { paperNo, appNo: data.receipt_no, plan: pl?.name, start: data.start_date || form.start.value, end: data.end_date })
        .catch(e2 => toast(`Renewed, but the receipt photo wasn’t saved: ${errText(e2)}`, 'bad'));
      await maybeComplete(mem.id);
      if (join) loadTestIds();
      showReceipt({ ...data, kind: join ? 'register' : 'renew', paper_no: paperNo || null, received_by_name: recvName(form) }, join ? 'Now a gym member' : 'Membership renewed', mem.phone);
    });
  });
}

// =====================================================================
// Collect an unpaid balance
// =====================================================================
function openCollect(mem, s) {
  const body = setModal(`Collect payment · ${esc(mem.full_name)}`, `
    <form id="pay-form" class="form" novalidate>
      ${Number(s.total_owed) > Number(s.balance)
        ? `<p>Total still owed: <b class="due">${money(s.total_owed)}</b> <span class="muted small">(${money(s.balance)} on ${esc(s.plan_name || 'the current plan')}, the rest from earlier memberships; the oldest is paid off first)</span></p>`
        : `<p>Balance due on <strong>${esc(s.plan_name || 'current plan')}</strong>: <b class="due">${money(s.balance)}</b></p>`}
      ${s.balance_due_date ? `<p class="muted small">They said they'd pay by ${fmtDay(s.balance_due_date)}.</p>` : ''}
      ${paymentHTML({ kind: false })}
      <p class="error" id="pay-err" role="alert" hidden></p>
      <div class="btn-row end">
        <button type="button" class="btn btn-ghost" id="pay-back">Back</button>
        <button type="submit" class="btn btn-primary" id="pay-save">Save payment</button>
      </div>
    </form>`);
  const form = body.querySelector('#pay-form');
  const owed = Math.max(Number(s.total_owed) || 0, Number(s.balance) || 0);
  form.amount.value = owed;
  const line = body.querySelector('#bal-line');
  const showLeft = () => { const a = Number(form.amount.value || 0); line.innerHTML = a > owed ? '<span class="due">More than what is owed. Check the amount.</span>' : a < owed ? `<b class="due">${money(owed - a)}</b> will still be owed` : '✓ Clears everything owed'; };
  form.amount.addEventListener('input', showLeft); showLeft();
  body.querySelector('#pay-back').addEventListener('click', () => openMember(mem.id));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const amt = Number(form.amount.value || 0), err = body.querySelector('#pay-err');
    if (amt <= 0) { err.textContent = 'Enter the amount received.'; err.hidden = false; return; }
    if (amt > owed) { err.textContent = 'That is more than what is owed.'; err.hidden = false; return; }
    await busy(body.querySelector('#pay-save'), 'Saving…', async () => {
      // pay off the oldest unpaid membership first
      let parts = [{ sub: s.subscription_id, amt }];
      if (Number(s.total_owed) > Number(s.balance)) {
        const [{ data: subs }, { data: pays }] = await Promise.all([
          sb.from('subscriptions').select('id, price, admission_fee, start_date, cancelled').eq('member_id', mem.id).order('start_date'),
          sb.from('payments').select('subscription_id, amount').eq('member_id', mem.id)]);
        const paid = {}; (pays || []).forEach(p => { paid[p.subscription_id] = (paid[p.subscription_id] || 0) + Number(p.amount); });
        let left = amt; parts = [];
        for (const x of (subs || []).filter(x => !x.cancelled)) {
          const due = Number(x.price) + Number(x.admission_fee) - (paid[x.id] || 0);
          if (due > 0 && left > 0) { const take = Math.min(due, left); parts.push({ sub: x.id, amt: take }); left -= take; }
        }
        if (left > 0) parts.push({ sub: s.subscription_id, amt: left });
      }
      const method = form.querySelector('[name=method]:checked').value, nos = [];
      for (const pt of parts) {
        const { data, error } = await sb.from('payments').insert({
          gym_id: mem.gym_id, member_id: mem.id, subscription_id: pt.sub, amount: pt.amt,
          method, received_by: recvChosen(form), note: 'Balance payment',
        }).select().single();
        if (error) { err.textContent = errText(error); err.hidden = false; return; }
        nos.push(data.receipt_no);
      }
      toast(`${money(amt)} received · Receipt ${nos.join(', ')}`, 'good');
      openMember(mem.id);
    });
  });
}

// =====================================================================
// Edit member details
// =====================================================================
// Receptionists / managers: fix only what's flagged (one-word name) or still empty (025_desk_fix_details.sql)
const FIX_FIELDS = [
  ['phone', 'Phone', 'tel'], ['father_name', "Father's name", 'text'], ['cnic', 'CNIC', 'text'], ['date_of_birth', 'Date of birth', 'date'],
  ['address', 'Address', 'text'], ['emergency_contact_name', 'Emergency contact', 'text'], ['emergency_contact_phone', 'Emergency phone', 'tel'],
];
function fixableOf(mem) {
  return { name: singleName(mem.full_name), fields: FIX_FIELDS.filter(([k]) => !String(mem[k] || '').trim()) };
}
function canFix(mem) { return canWrite() && ME.role !== 'owner'; }   // the name can always be corrected (060); empty details filled in (025)
function openFixDetails(mem) {
  const fx = fixableOf(mem);
  const body = setModal(`Fix details · ${esc(mem.full_name)}`, `
    <form id="fx-form" class="form" novalidate autocomplete="off">
      <label>Full name * <span class="muted small">(correct the spelling if needed${fx.name ? ': first and last name' : ''})</span><input name="full_name" value="${esc(mem.full_name)}" required maxlength="80" autocapitalize="words"></label>
      <p class="muted small" style="margin-top:-.3rem">The administrator is told when a name is changed.</p>
      ${fx.fields.length ? '<p class="muted small" style="margin:.6rem 0 0">You can also add what’s missing. Anything already filled in can be changed only by the administrator.</p>' : '<p class="muted small" style="margin:.6rem 0 0">Other details are filled in; only the administrator can change them.</p>'}
      ${fx.fields.length ? `<div class="grid2">${fx.fields.map(([k, l, t]) => `<label>${l}<input name="${k}" type="${t}" ${t === 'date' ? `max="${todayISO()}"` : ''} ${k === 'cnic' ? 'inputmode="numeric" placeholder="xxxxx-xxxxxxx-x"' : ''}></label>`).join('')}</div>` : ''}
      <p class="error" id="fx-err" role="alert" hidden></p>
      <div class="btn-row end">
        <button type="button" class="btn btn-ghost" id="fx-back">Back</button>
        <button type="submit" class="btn btn-primary" id="fx-save">Save</button>
      </div>
    </form>`);
  const form = body.querySelector('#fx-form');
  body.querySelector('#fx-back').addEventListener('click', () => openMember(mem.id));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#fx-err'); err.hidden = true;
    const f = form.elements, upd = {};
    const n = titleCase(f.full_name.value.trim().replace(/\s+/g, ' '));
    let newName = null;
    if (n !== mem.full_name) {
      if (n.length < 3) { err.textContent = 'Write the member’s name.'; err.hidden = false; f.full_name.focus(); return; }
      if (fx.name && singleName(n)) { err.textContent = 'Write the full name: first and last name.'; err.hidden = false; return; }
      newName = n;
    }
    fx.fields.forEach(([k]) => { const v = f[k].value.trim(); if (v) upd[k] = ['father_name', 'emergency_contact_name'].includes(k) ? titleCase(v) : v; });
    if (!Object.keys(upd).length && !newName) return openMember(mem.id);
    await busy(body.querySelector('#fx-save'), 'Saving…', async () => {
      if (newName) {
        let { error: ne } = await sb.rpc('member_fix_name', { p_member: mem.id, p_name: newName });
        if (ne && /member_fix_name|schema cache|function/i.test(ne.message)) {
          if (fx.name) upd.full_name = newName;   // a one-word name can still be completed without 060
          else { err.textContent = 'To correct names, ask the administrator to run 060_desk_name_fix.sql in Supabase.'; err.hidden = false; return; }
        } else if (ne) { err.textContent = errText(ne); err.hidden = false; return; }
      }
      const { error } = Object.keys(upd).length ? await sb.from('members').update(upd).eq('id', mem.id) : {};
      if (error) {
        err.textContent = /administrator/i.test(error.message) ? 'Not saved. Ask the administrator to run 025_desk_fix_details.sql in Supabase.' : errText(error);
        err.hidden = false; return;
      }
      await maybeComplete(mem.id);
      toast('Details saved', 'good'); openMember(mem.id);
    });
  });
}

function openEdit(mem) {
  if (ME.role !== 'owner') return canFix(mem) ? openFixDetails(mem) : toast('Only the administrator can change a member’s details after registering.', 'bad');
  const owner = true;
  const body = setModal(`Edit · ${esc(mem.full_name)}`, `
    <div class="edit-wrap" id="ed-wrap">
    <div class="scan-photo" id="ed-photo" hidden></div>
    <form id="ed-form" class="form" novalidate autocomplete="off">
      <h3 class="sub-h" style="margin-top:0">Member</h3>
      <div class="grid2">
        <label>Full name *<input name="full_name" value="${esc(mem.full_name)}" required></label>
        <label>Phone<input name="phone" type="tel" value="${esc(mem.phone || '')}"></label>
        <label>Father's name<input name="father_name" value="${esc(mem.father_name || '')}"></label>
        <label>CNIC<input name="cnic" inputmode="numeric" placeholder="xxxxx-xxxxxxx-x" value="${esc(mem.cnic || '')}"></label>
        <label>Date of birth<input name="dob" type="date" value="${esc(mem.date_of_birth || '')}"></label>
        <label>Section<select name="section">${['gents', 'ladies'].map(s => `<option value="${s}" ${s === mem.section ? 'selected' : ''}>${SECTION_LABEL[s]}</option>`).join('')}</select></label>
        <label>Emergency contact<input name="em_name" value="${esc(mem.emergency_contact_name || '')}"></label>
        <label>Emergency phone<input name="em_phone" type="tel" value="${esc(mem.emergency_contact_phone || '')}"></label>
      </div>
      <label>Address<input name="address" value="${esc(mem.address || '')}"></label>
      <h3 class="sub-h">Registration</h3>
      <div class="grid2">
        <label>Gym receipt no.<input name="paper_no" inputmode="numeric" value="${esc(mem.paper_receipt_no || '')}" placeholder="from the paper receipt"></label>
        <label>Receipt date<input name="paper_date" type="date" value="${esc(mem.paper_receipt_date || '')}" max="${todayISO()}"></label>
        <label>Membership no.<input name="code" value="${esc(mem.member_code || '')}"></label>
        <label>Joined on<input name="join" type="date" value="${esc(mem.join_date || '')}"></label>
      </div>
      <label>Notes<textarea name="notes" rows="2">${esc(mem.notes || '')}</textarea></label>
      <p class="muted small">Plan dates and fees: use <b>Edit fee / dates</b> on the plan. Payments: <b>Edit</b> on the payment.</p>
      <p class="error" id="ed-err" role="alert" hidden></p>
      <div class="btn-row end">
        <button type="button" class="btn btn-ghost" id="ed-back">Back</button>
        <button type="submit" class="btn btn-primary" id="ed-save">Save changes</button>
      </div>
    </form>
    </div>`);
  const form = body.querySelector('#ed-form');
  const fullNameOk = wireFullName(form, form.full_name);
  showLastScan(body, mem.id);
  body.querySelector('#ed-back').addEventListener('click', () => openMember(mem.id));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#ed-err'); err.hidden = true;
    const f = form.elements;
    if (!f.full_name.value.trim()) { err.textContent = 'Enter a name.'; err.hidden = false; return; }
    if (!fullNameOk()) { err.textContent = 'Write the full name (first and last name), or tick “only one name”.'; err.hidden = false; return; }
    const upd = {
      full_name: titleCase(f.full_name.value.trim()), phone: f.phone.value.trim() || null, date_of_birth: f.dob.value || null,
      emergency_contact_name: f.em_name.value.trim() || null, emergency_contact_phone: f.em_phone.value.trim() || null, notes: f.notes.value.trim() || null,
      father_name: titleCase(f.father_name.value.trim()) || null, cnic: f.cnic.value.trim() || null, address: f.address.value.trim() || null,
      paper_receipt_no: f.paper_no.value.trim() || null, paper_receipt_date: f.paper_date.value || null,
    };
    if (f.join.value && f.join.value !== mem.join_date) upd.join_date = f.join.value;
    const code = f.code.value.trim().toUpperCase();
    if (!code) { err.textContent = 'The membership no. can’t be empty.'; err.hidden = false; return; }
    if (code !== mem.member_code) upd.member_code = code;
    if (f.section.value !== mem.section) { upd.section = f.section.value; upd.gender = f.section.value === 'ladies' ? 'female' : 'male'; }
    await busy(body.querySelector('#ed-save'), 'Saving…', async () => {
      let { error } = await sb.from('members').update(upd).eq('id', mem.id);
      if (error && /paper_receipt|column|schema cache/i.test(error.message)) {
        const { paper_receipt_no, paper_receipt_date, ...rest } = upd;
        ({ error } = await sb.from('members').update(rest).eq('id', mem.id));
        if (!error && (paper_receipt_no || paper_receipt_date)) toast('Saved. To keep the gym receipt no., run 021_paper_receipt_no.sql in Supabase.', 'bad');
      }
      if (error) { err.textContent = /duplicate|unique/i.test(error.message) ? 'That membership no. is already used by another member.' : errText(error); err.hidden = false; return; }
      if ((f.paper_date.value || '') !== (mem.paper_receipt_date || '')) await moveToReceiptDate(mem.id, f.paper_date.value || todayISO());
      await maybeComplete(mem.id);
      toast('Details saved', 'good'); openMember(mem.id);
    });
  });
}
