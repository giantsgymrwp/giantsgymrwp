// A member's card beside a chat (096): on a computer it stands next to the messages; on a phone it folds under the chat's header.
// It is read only and shows what this person's role may see; "Open full card" goes to the real one.
// el: the chat, side: beside the list on a computer. Returns { show(member, open), id }
function memPeek(host, el, side, full) {
  let box = null, now = null, turn = 0;
  const shut = () => { box?.remove(); box = null; now = null; host.classList.remove('has-mp'); };
  const fold = on => { if (!box || side) return; box.classList.toggle('mini', on); box.querySelector('.mp-top')?.setAttribute('aria-expanded', !on); };
  // the keyboard needs the room: fold the card while writing
  el.querySelector('.ch-bar textarea')?.addEventListener('focus', () => fold(true));
  el.querySelector('.ch-am')?.addEventListener('click', () => fold(true));
  const head = (m, s) => `<header><button type="button" class="mp-top" ${side ? 'disabled' : `aria-expanded="${!box?.classList.contains('mini')}"`}><span class="avatar sec-${esc(m.section || '')}">${esc(initials(m.name))}</span>
      <span class="mp-nm"><b>${esc(m.name)}</b><small>${s ? statusPill(s.status || 'no_plan', s.days_left) : esc([m.code, SECTION_LABEL[m.section]].filter(Boolean).join(', '))}</small></span>${side ? '' : `<i class="mp-ch">${chIc('down')}</i>`}</button>
      <button type="button" class="mp-x" aria-label="Close member card">${chIc('x')}</button></header>`;
  const wire = () => { box.querySelector('.mp-x').addEventListener('click', shut); if (!side) box.querySelector('.mp-top').addEventListener('click', () => fold(!box.classList.contains('mini'))); };
  async function show(m, open = true) {
    if (!m?.id || !el.isConnected) return;
    if (now === m.id && box) return open ? fold(false) : undefined;
    const me = ++turn; now = m.id;
    if (!box) { box = document.createElement('aside'); box.setAttribute('aria-label', 'Member card'); if (side) host.appendChild(box); else el.querySelector('.ch-scroll').before(box); host.classList.add('has-mp'); }
    box.className = `mp ${side ? '' : 'dock'} ${!side && !open ? 'mini' : ''}`;
    box.innerHTML = `${head(m)}<div class="mp-in"><div class="charging"><span></span></div></div>`; wire();
    const r = await mpLoad(m.id).catch(e => ({ error: e }));
    if (me !== turn || !box) return;
    if (r.error) { box.querySelector('.mp-in').innerHTML = `<p class="muted">${esc(r.error.message === 'none' ? 'You can’t open this member’s card. It may belong to the other section or another trainer.' : errText(r.error))}</p>`; return; }
    box.innerHTML = head({ id: m.id, name: r.name, code: r.code, section: r.section }, r.st) + `<div class="mp-in">${r.html}<button type="button" class="btn btn-primary btn-block" data-mp-full>Open full card</button></div>`; wire();
    box.querySelector('[data-mp-full]').addEventListener('click', () => full(m.id));
  }
  return { show, get id() { return box ? now : null; } };
}
const mpRows = L => `<dl class="mp-dl">${L.filter(x => x && x[1]).map(([k, v, c]) => `<div class="${c || ''}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
const mpHealth = h => { const L = h ? [['Conditions', h.conditions], ['Injuries', h.injuries], ['Medicines', h.medications], ['Blood pressure', h.blood_pressure]].filter(x => x[1]) : []; return L.length ? `<h4>Health form</h4>${mpRows(L.map(([k, v]) => [k, esc(v)]))}` : ''; };
async function mpLoad(id) {
  const quiet = q => q.then(r => r.error ? { data: null } : r, () => ({ data: null }));
  const health = () => quiet(sb.from('health_screening').select('blood_pressure, conditions, injuries, medications').eq('member_id', id).maybeSingle());
  const visits = quiet(sb.from('attendance').select('checked_in_at').eq('member_id', id).order('checked_in_at', { ascending: false }).limit(1));
  const seen = v => v.data?.[0] ? fmtDay(v.data[0].checked_in_at) : 'No check-in recorded';
  const tel = p => p ? `<a href="tel:${esc(p)}">${esc(p)}</a>` : '';
  if (ME.role === 'trainer') {      // their own members, and never any money
    const [L, h, v] = await Promise.all([myTrainees(), health(), visits]); TR.list = L; const m = L.find(x => x.member_id === id); if (!m) throw { message: 'none' };
    return { name: m.full_name, code: m.member_code, section: m.section, st: m, html: mpRows([['Member no.', esc(m.member_code || '')], ['Phone', tel(m.phone)], ['Membership', esc(m.plan_name || 'No plan')], ['Until', m.end_date ? fmtDay(m.end_date) : ''], ['Last visit', seen(v)], ['Workout plan', m.plan ? `${esc(m.plan.name)}, ${esc(WK_STATUS[m.plan.status]?.[0] || '')}` : 'No plan yet']]) + mpHealth(h.data) };
  }
  const [a, b, sub, pay, lk, v, h] = await Promise.all([
    sb.from('members').select('*').eq('id', id).maybeSingle(), quiet(sb.from('member_status').select('*').eq('member_id', id).maybeSingle()),
    quiet(sb.from('subscriptions').select('start_date, end_date, plans(name)').eq('member_id', id).eq('cancelled', false).order('end_date', { ascending: false }).limit(1)),
    quiet(sb.from('payments').select('amount, paid_at, receipt_no').eq('member_id', id).order('paid_at', { ascending: false }).limit(1)),
    quiet(sb.from('locker_uses').select('paid_until, lockers(number)').eq('member_id', id).is('ended_at', null)), visits, isBossRole(ME.role) ? health() : { data: null }]);
  if (a.error) throw a.error; const m = a.data, s = b.data || {}; if (!m) throw { message: 'none' };
  if (m.pt_active) await loadStaffNames();
  const owed = owedOf(s), u = sub.data?.[0], p = pay.data?.[0], L = lk.data || [];
  return { name: m.full_name, code: m.member_code, section: m.section, st: s, html: `${m.active === false ? '<p class="due">Removed member</p>' : ''}${mpRows([
    owed > 0 && ['Owes', `${money(owed)}${s.balance_due_date ? `, by ${fmtDay(s.balance_due_date)}` : ''}`, 'mp-due'],
    ['Member no.', esc(m.member_code || '')], ['Phone', tel(m.phone)], ['Plan', u ? `${esc(u.plans?.name || 'Plan')}<small>${fmtDay(u.start_date)} to ${fmtDay(u.end_date)}</small>` : 'No plan'],
    ['Last payment', p ? `${money(p.amount)}<small>${fmtDay(p.paid_at)}, receipt ${esc(String(m.paper_receipt_no || p.receipt_no || ''))}</small>` : 'None yet'], ['Last visit', seen(v)],
    L.length && ['Locker', L.map(x => `${esc(x.lockers?.number || '?')}${x.paid_until ? `<small>paid till ${fmtDay(x.paid_until)}</small>` : ''}`).join(' ')],
    m.pt_active && ['Personal trainer', esc(MEM.staffNames?.[m.pt_trainer] || 'No trainer chosen yet')], ['Fingerprint ID', m.bio_id == null ? '' : esc(String(m.bio_id))], ['Joined', m.join_date ? fmtDay(m.join_date) : ''], ['Notes', esc(m.notes || '')]])}${mpHealth(h.data)}` };
}

/* ---------- choosing a member to attach, inside the chat ---------- */
function memAttach(el, pick) {
  const btn = el.querySelector('.ch-am'), bar = el.querySelector('.ch-bar'); if (!btn) return;
  let box = null; const shut = () => { box?.remove(); box = null; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', () => {
    if (box) return shut();
    box = document.createElement('div'); box.className = 'ch-find'; btn.setAttribute('aria-expanded', 'true');
    box.innerHTML = `<header><b>Attach a member</b><button type="button" class="ch-qx" aria-label="Close">${chIc('x')}</button></header><input type="search" placeholder="Name, phone or member no." aria-label="Find a member" autocomplete="off"><div class="ch-found"></div><p class="muted small">Everyone in this chat sees the name. The card opens only for staff who may see this member.</p>`;
    (el.querySelector('.ch-about') || bar).before(box); const q = box.querySelector('input'), out = box.querySelector('.ch-found'); q.focus();
    box.querySelector('.ch-qx').addEventListener('click', shut); box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); btn.focus(); } });
    let n = 0;
    q.addEventListener('input', debounce(async () => {
      const t = q.value.trim().replace(/[%,()]/g, ''), me = ++n; if (t.length < 2) { out.innerHTML = ''; return; }
      const { data, error } = await sb.from('members').select('id, full_name, member_code, section').eq('active', true).eq('is_self', false).or(`full_name.ilike.%${t}%,phone.ilike.%${t}%,member_code.ilike.%${t}%`).order('full_name').limit(12).then(r => r, e => ({ error: e }));
      if (me !== n || !box) return;
      out.innerHTML = error ? `<p class="error">${esc(errText(error))}</p>` : data.length ? data.map((m, i) => `<button type="button" class="ms-item" data-i="${i}"><span class="sec-dot sec-${m.section}"></span><b>${esc(m.full_name)}</b> <span class="muted small">${esc(m.member_code || '')}</span></button>`).join('') : `<p class="muted small">${ME.role === 'trainer' ? 'None of your members match.' : 'No member found.'}</p>`;
      out.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => { const m = data[b.dataset.i]; shut(); pick({ id: m.id, name: m.full_name, code: m.member_code, section: m.section, can: true }); }));
    }, 250));
  });
}
