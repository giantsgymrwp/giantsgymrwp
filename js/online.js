// Online clients (101_online_clients.sql): people who train with us from the members app without a gym membership.
// Kept apart from gym members: own list, own packages and payments, own card. "Move to gym membership" makes them a member.
const ONL = { f: 'all', q: '', list: [], packs: [] };
const ONL_SETUP = '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Run <b>101_online_clients.sql</b> in Supabase, then reload the app.</p></div>';
const onlSetupErr = e => /online_(list|packages|state)|schema cache/i.test(e?.message || '');
const ONL_MONTHS = [1, 3, 6, 12];
const onlDays = r => r.state?.last_until ? Math.round((new Date(r.state.last_until + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 864e5) : null;
const onlStatus = r => !r.active ? 'removed' : r.state?.on ? (onlDays(r) <= 7 ? 'ending' : 'active') : r.state?.last_until ? (onlDays(r) >= 0 ? 'active' : 'ended') : 'new';
const ONL_PILL = { active: ['Active', 'pill-green'], ending: ['Ending soon', 'pill-amber'], ended: ['Ended', 'pill-red'], new: ['Not paid yet', 'pill-yellow'], none: ['No package', ''], removed: ['Removed', ''] };
function onlPill(r) { const k = r.test && onlStatus(r) === 'new' ? 'none' : onlStatus(r), [l, c] = ONL_PILL[k], d = onlDays(r); return `<span class="pill ${c}">${k === 'active' || k === 'ending' ? `${d} day${d === 1 ? '' : 's'} left` : l}</span>`; }
const onlHasCoach = r => !(r.state?.no || []).includes('coach');
// what still has to happen before the client can train
function onlTodo(r) {
  if (!r.active) return [];
  return [!r.health && 'health form', !r.test && onlStatus(r) === 'new' && 'payment', !r.login && 'app login', onlHasCoach(r) && !r.trainer_id && 'trainer', !r.plan ? 'workout plan' : r.plan !== 'approved' && { submitted: 'plan approval', changes: 'plan changes', draft: 'plan to be finished' }[r.plan]].filter(Boolean);
}
async function onlLoad(id) {
  const [l, p] = await Promise.all([sb.rpc('online_list', id ? { p_member: id } : {}), sb.from('online_packages').select('*').order('sort')]);
  if (l.error || p.error) throw l.error || p.error;
  ONL.packs = p.data || [];
  return l.data || [];
}

VIEWS.online = {
  title: 'Online clients',
  async render(el) {
    try { ONL.list = await onlLoad(); } catch (e) { el.innerHTML = onlSetupErr(e) ? ONL_SETUP : `<p class="error">${esc(errText(e))}</p>`; return; }
    const boss = isBossRole(ME.role), unpriced = ONL.packs.filter(p => p.active && p.price == null);
    el.innerHTML = `
      <div class="onl-head"><p class="muted">People who train with us from the app, without a gym membership. They are not counted in gym members, fees due or check-ins.</p>
        ${canWrite() ? `<span class="btn-row">${boss ? '<button class="btn btn-ghost" id="onl-test">Test client</button>' : ''}<button class="btn btn-primary" id="onl-add">+ Add online client</button></span>` : ''}</div>
      ${unpriced.length ? `<p class="hint small">${unpriced.map(p => `<b>${esc(p.name)}</b>`).join(', ')} ${unpriced.length === 1 ? 'has' : 'have'} no price yet. ${boss ? 'Until you set it, only you or a manager can add a package, typing the amount yourself.' : 'The administrator has to set it before you can take a payment.'}</p>` : ''}
      <div class="wk-filters"><input type="search" id="onl-q" placeholder="Search name, number or phone" value="${esc(ONL.q)}" aria-label="Search online clients"><div class="chips" id="onl-chips"></div></div>
      <div id="onl-list"></div>
      <section class="panel onl-packs"><div class="panel-head"><h2>Packages</h2></div>
        <div class="onl-pgrid">${ONL.packs.map(p => `<div class="onl-pack ${p.active ? '' : 'off'}"><strong>${esc(p.name)}</strong><span class="onl-price">${p.price == null ? 'Price not set' : `${money(p.price)} <small>a month</small>`}</span>
          <span class="muted small">${esc(p.about || '')}</span>${p.active ? '' : '<span class="muted small">Not offered now</span>'}${boss ? `<button class="btn btn-ghost sm" data-pack="${p.key}">${p.price == null ? 'Set price' : 'Edit'}</button>` : ''}</div>`).join('')}</div></section>`;
    $('onl-add')?.addEventListener('click', () => onlineAdd());
    $('onl-test')?.addEventListener('click', () => onlineTest());
    $('onl-q').addEventListener('input', e => { ONL.q = e.target.value; onlDraw(); });
    el.querySelectorAll('[data-pack]').forEach(b => b.addEventListener('click', () => onlPackForm(ONL.packs.find(p => p.key === b.dataset.pack))));
    onlDraw();
  },
};
function onlDraw() {
  const n = k => ONL.list.filter(r => !r.test && (k === 'all' ? r.active : onlStatus(r) === k)).length;
  const F = [['all', 'All'], ['active', 'Active'], ['ending', 'Ending soon'], ['new', 'Not paid yet'], ['ended', 'Ended'], ['removed', 'Removed']].filter(([k]) => k === 'all' || ONL.list.some(r => onlStatus(r) === k) || ONL.f === k);
  $('onl-chips').innerHTML = F.map(([k, l]) => `<button class="chip ${ONL.f === k ? 'on' : ''}" data-of="${k}">${l} <b>${n(k)}</b></button>`).join('');
  $('onl-chips').querySelectorAll('[data-of]').forEach(b => b.addEventListener('click', () => { ONL.f = b.dataset.of; onlDraw(); }));
  const q = ONL.q.trim().toLowerCase(), qd = q.replace(/\D/g, '');
  const list = ONL.list.filter(r => (ONL.f === 'all' ? r.active : onlStatus(r) === ONL.f) && (!q || `${r.name} ${r.code}`.toLowerCase().includes(q) || (qd.length >= 3 && (r.phone || '').replace(/\D/g, '').includes(qd))));
  $('onl-list').innerHTML = list.length ? `<div class="wk-list">${list.map(r => { const todo = onlTodo(r); return `
    <button class="wk-card" data-onl="${r.id}"><span class="wk-av sec-${r.section}">${esc(initials(r.name))}</span>
      <span class="wk-main"><strong>${esc(r.name)}</strong>${r.test ? ' <span class="pill pill-test">Test</span>' : ''}
        <span class="muted small">${esc(r.code || '')} · ${SECTION_LABEL[r.section] || ''} · ${esc(r.state?.name || '')}${r.trainer ? ` · trainer ${esc(r.trainer)}` : ''}</span>
        ${r.request ? '<span class="small onl-ask">Asked for a package: see Requests</span>' : todo.length ? `<span class="small onl-todo">Still needed: ${todo.join(', ')}</span>` : ''}</span>
      ${onlPill(r)}</button>${r.active && !r.login && !r.test && r.phone && canLogin(r) ? `<button type="button" class="btn btn-ghost sm wa onl-send" data-osend="${r.id}">Send ${esc(r.name.split(' ')[0])} the app login</button>` : ''}`; }).join('')}</div>`
    : `<div class="empty-big"><strong>${ONL.list.length ? 'Nobody here' : 'No online clients yet'}</strong><span class="muted">${ONL.list.length ? '' : 'Add the first one with “Add online client”.'}</span></div>`;
  $('onl-list').querySelectorAll('[data-osend]').forEach(b => b.addEventListener('click', () => { const r = ONL.list.find(x => x.id === b.dataset.osend);
    sendLogin({ id: r.id, full_name: r.name, phone: r.phone, member_code: r.code, section: r.section, is_online: true }, false, b, onlRefresh); }));
  $('onl-list').querySelectorAll('[data-onl]').forEach(b => b.addEventListener('click', () => openOnline(b.dataset.onl)));
}
const onlRefresh = () => { if (typeof currentView !== 'undefined' && currentView === 'online') route(true); };

// ---------- one client's card ----------
async function openOnline(id) {
  if ($('modal')) setModal('Online client', '<div class="charging"><span></span></div>'); else openModal({ title: 'Online client', body: '<div class="charging"><span></span></div>', wide: true, onClose: onlRefresh });
  let r, mem, subs, H;
  try {
    const [l, m, s, h] = await Promise.all([onlLoad(id), sb.from('members').select('*').eq('id', id).single(),
      sb.from('online_subs').select('*').eq('member_id', id).order('start_date', { ascending: false }),
      isBossRole(ME.role) ? sb.from('health_screening').select('blood_pressure, conditions, injuries, medications').eq('member_id', id).maybeSingle() : {}]);
    if (m.error) throw m.error; r = l[0]; mem = m.data; subs = s.data || []; H = h?.data; if (!r) throw new Error('Client not found');
  } catch (e) { setModal('Online client', `<p class="error">${esc(errText(e))}</p>`); return; }
  const owner = ME.role === 'owner', boss = isBossRole(ME.role), todo = onlTodo(r), st = r.state, pk = Object.fromEntries(ONL.packs.map(p => [p.key, p.name]));
  const play = mem.is_test && !subs.some(s => Number(s.amount) > 0);   // a pretend client: packages switch freely. Someone who has paid keeps the normal card
  const wa = mem.phone && !/^0399/.test(mem.phone) && waTo(mem.phone, `Assalam-o-Alaikum ${mem.full_name.split(' ')[0]}, this is ${ME.gym?.name || 'Giants Gym'}. `);
  const body = setModal(esc(mem.full_name), `
    <div class="mem-head"><span class="avatar big sec-${mem.section}">${esc(initials(mem.full_name))}</span>
      <div><div class="muted">${esc(mem.member_code || '')} · Online client · ${SECTION_LABEL[mem.section]}</div><div class="mem-status">${onlPill(r)}</div></div></div>
    <div class="mem-ids">
      <div class="mem-id-tile rc ${{ active: 'ok', ending: 'warn', ended: 'bad' }[onlStatus(r)] || ''}"><span class="mem-id-l">Package</span><b class="onl-t">${esc(st.name)}</b>
        <span class="mem-id-st">${st.on || onlStatus(r) === 'active' ? `${play ? 'Free' : 'Paid'} until ${fmtDay(st.last_until)}` : st.last_until ? `Ended ${fmtDay(st.last_until)}` : play ? 'No package' : 'Not paid yet'}</span></div>
      <div class="mem-id-tile pt"><span class="mem-id-l">Trainer</span><b class="onl-t">${r.trainer ? esc(r.trainer) : onlHasCoach(r) ? 'Not chosen' : 'None'}</b>
        <span class="mem-id-s">${onlHasCoach(r) ? 'Makes the plan and answers messages' : 'This package has no trainer'}</span></div></div>
    ${mem.is_test || boss ? `<div class="test-bar ${mem.is_test ? 'on' : ''}"><span><strong>Test client</strong><br><span class="muted small">${mem.is_test
        ? 'Everything works as usual, but their payments are left out of all totals and they are not counted.' : 'For trying things out: switch on to leave this client’s payments out of all totals.'}</span></span>
        ${boss ? `<label class="switch"><input type="checkbox" id="on-test" aria-label="Test client" ${mem.is_test ? 'checked' : ''}><span class="track"></span></label>` : ''}</div>` : ''}
    ${play && mem.active && boss ? `<div class="onl-try"><span class="lbl">See the app with</span><div class="onl-tryg" role="group" aria-label="Package to see">${[...ONL.packs.filter(p => p.active).map(p => [p.key, p.name]), ...(owner ? [['', 'No package (locked)']] : [])]
        .map(([k, l]) => `<button type="button" data-try="${k}" aria-pressed="${st.on ? st.package === k : !k}">${esc(l)}</button>`).join('')}</div><p class="muted small">Free, with no payment or receipt. After switching, close the member app and open it again.</p></div>` : ''}
    ${mem.active && todo.length ? `<div class="approve-bar details-bar"><span><strong>Still needed</strong><br><span class="muted small">${todo.join(', ').replace(/^./, c => c.toUpperCase())}</span></span></div>` : ''}
    ${mem.active ? `<div class="btn-row wrap">
      ${canWrite() && !play ? `<button class="btn btn-primary" id="on-sell">${st.last_until ? 'Renew / change package' : 'Take payment'}</button>` : ''}
      ${owner ? `<button class="btn btn-ghost" id="on-tr">${r.trainer ? 'Change trainer' : 'Choose trainer'}</button>` : ''}
      ${owner && r.plan !== 'approved' ? `<button class="btn btn-ghost" id="on-plan">${r.plan ? 'Open plans' : 'Make workout plan'}</button>` : ''}
      ${wa ? `<a class="btn btn-ghost wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
      ${canWrite() ? '<button class="btn btn-ghost" id="on-edit">Edit details</button><button class="btn btn-ghost" id="on-join">Move to gym membership</button>' : ''}</div>` : ''}
    <dl class="facts">
      <div><dt>Phone</dt><dd>${mem.phone ? `<a href="tel:${esc(mem.phone)}">${esc(mem.phone)}</a>` : '—'}</dd></div>
      <div><dt>Date of birth</dt><dd>${mem.date_of_birth ? fmtDay(mem.date_of_birth) : '—'}</dd></div>
      <div><dt>Joined</dt><dd>${fmtDay(mem.join_date)}</dd></div>
      <div><dt>Health form</dt><dd>${r.health ? 'Filled in' : '<span class="due">Missing</span>'}</dd></div>
      ${mem.notes ? `<div class="full"><dt>Goal / notes</dt><dd>${esc(mem.notes)}</dd></div>` : ''}
      ${H ? `<div class="full"><dt>Health</dt><dd>${[['', H.conditions], ['Injuries: ', H.injuries], ['Medicines: ', H.medications], ['Blood pressure: ', H.blood_pressure]].filter(x => x[1]).map(x => x[0] + esc(x[1])).join('<br>') || '—'}</dd></div>` : ''}
    </dl>
    ${play ? '' : `<h3 class="sub-h">Packages</h3>
    ${subs.length ? `<ul class="hist">${subs.map(s => `<li><span><strong>${esc(pk[s.package] || s.package)}</strong><br><span class="muted small">${fmtDay(s.start_date)} – ${fmtDay(s.end_date)}</span></span>
      <span class="hist-right"><span class="num">${Number(s.amount) ? money(s.amount) : 'Free'}</span>${owner ? `<button class="btn btn-ghost sm danger" data-subdel="${s.id}">Remove</button>` : ''}</span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}`}
    ${boss ? `<div class="btn-row wrap mem-danger">${mem.active ? '<button class="btn btn-ghost danger" id="on-off">Remove client</button>' : '<button class="btn btn-primary" id="on-back">Restore client</button>'}</div>` : ''}`);
  if (typeof memberAppBlock === 'function') memberAppBlock(mem, body).catch(() => {});
  if (typeof memberLiftsBlock === 'function') memberLiftsBlock(mem, body).catch(() => {});
  if (typeof memberHomeBlock === 'function') memberHomeBlock(mem, body).catch(() => {});
  body.querySelector('#on-sell')?.addEventListener('click', () => onlineSell(mem, st));
  body.querySelector('#on-tr')?.addEventListener('click', () => onlTrainerForm(mem));
  body.querySelector('#on-plan')?.addEventListener('click', () => { if (!r.plan) return templatePicker(mem); closeModal(); WK.tab = 'plans'; WK.status = 'all'; WK.q = mem.full_name.toLowerCase(); WK.editing = null; location.hash = '#workouts'; });
  body.querySelector('#on-edit')?.addEventListener('click', () => openEdit(mem));
  body.querySelector('#on-join')?.addEventListener('click', () => openRenewal(mem, {}));
  body.querySelectorAll('[data-subdel]').forEach(b => b.addEventListener('click', async () => {
    if (!confirmInline(b, 'Remove it and its receipt?')) return;
    const { error } = await sb.rpc('online_remove', { p_id: b.dataset.subdel });
    if (error) return toast(errText(error), 'bad'); toast('Package removed', 'good'); openOnline(id);
  }));
  // test client: change the package at once, free; "No package" takes them all out
  body.querySelectorAll('[data-try]').forEach(b => b.addEventListener('click', () => { if (b.getAttribute('aria-pressed') === 'true') return; busy(b, 'Switching…', async () => {
    const k = b.dataset.try; let error = null;
    if (k) ({ error } = await sb.rpc('online_sell', { p_member: id, p_package: k, p_months: 3, p_amount: 0, p_method: 'other', p_now: true }));
    else for (const s of subs) { ({ error } = await sb.rpc('online_remove', { p_id: s.id })); if (error) break; }
    if (error) return toast(errText(error), 'bad');
    toast(k ? `Now on ${pk[k]}. Reopen the member app to see it.` : 'No package now. Reopen the member app to see it locked.', 'good'); openOnline(id);
  }); }));
  body.querySelector('#on-test')?.addEventListener('change', async e => {
    const on = e.target.checked; e.target.disabled = true;
    const { error } = await sb.rpc('set_member_test', { p_member: id, p_test: on });
    if (error) { e.target.checked = !on; e.target.disabled = false; return toast(errText(error), 'bad'); }
    await loadTestIds(); toast(on ? 'Test client: left out of all totals' : 'Counts in the totals again', 'good'); openOnline(id);
  });
  const setActive = async on => { const { error } = await sb.from('members').update({ active: on }).eq('id', id); if (error) return toast(errText(error), 'bad'); toast(on ? 'Client restored' : 'Client removed. You can restore them from the Removed list.', 'good'); if (on) openOnline(id); else closeModal(); };
  body.querySelector('#on-off')?.addEventListener('click', e => { if (confirmInline(e.currentTarget, 'Remove? Their app stops working')) setActive(false); });
  body.querySelector('#on-back')?.addEventListener('click', () => setActive(true));
}

// ---------- add a client ----------
const onlPackPicker = (sel, name = 'package') => `<div class="onl-pick" role="radiogroup" aria-label="Package">${ONL.packs.filter(p => p.active || p.key === sel).map(p => `<label class="check plus-b"><input type="radio" name="${name}" value="${p.key}" ${p.key === sel ? 'checked' : ''}>
  <span><b>${esc(p.name)}</b> <span class="small">${p.price == null ? '' : `${money(p.price)} a month`}</span><br><span class="muted small">${esc(p.about || '')}</span></span></label>`).join('')}</div>`;
async function onlineAdd() {
  const secs = ME.section ? [ME.section] : ['gents', 'ladies'], trainers = ME.role === 'owner' ? await trainersFor(null) : [];
  const first = (ONL.packs.find(p => p.active && p.key === 'coach') || ONL.packs.find(p => p.active) || {}).key;
  const body = openModal({ title: 'Add online client', wide: true, onClose: onlRefresh, body: `
    <form id="onl-form" class="form" novalidate>
      <div class="grid2"><label>Full name<input name="name" maxlength="80" autocomplete="off"></label>
        <label>Mobile number <span class="muted small">(they sign in with it)</span><input name="phone" inputmode="tel" maxlength="20" placeholder="0300 1234567" autocomplete="off"></label></div>
      ${secs.length > 1 ? `<div><span class="lbl">Section</span><div class="seg">${secs.map((s, i) => `<label><input type="radio" name="section" value="${s}" ${i ? '' : 'checked'}><span>${SECTION_LABEL[s]}</span></label>`).join('')}</div></div>` : `<input type="hidden" name="section" value="${secs[0]}">`}
      <span class="lbl">Package</span>${onlPackPicker(first)}
      <div class="grid2"><label>Date of birth <span class="muted small">(optional)</span><input name="dob" type="date" max="${todayISO()}"></label>
        ${trainers.length ? `<label>Trainer<select name="trainer"><option value="">Choose later</option>${trainers.map(t => `<option value="${t.id}">${esc(t.full_name)} (${ROLE_LABELS[t.role]}${t.section ? ' · ' + SECTION_LABEL[t.section] : ''})</option>`).join('')}</select></label>` : ''}</div>
      <label>Goal<textarea name="goal" rows="2" maxlength="500" placeholder="e.g. Lose 8 kg, trains at home, 4 days a week, has dumbbells"></textarea></label>
      <h3 class="sub-h">Health</h3>
      <label class="check"><input type="checkbox" name="fine"> No health problems, injuries or regular medicines</label>
      <div id="onl-health"><label>Health problems<textarea name="conditions" rows="2" maxlength="500" placeholder="e.g. Blood pressure, sugar, asthma, heart, pregnancy"></textarea></label>
        <div class="grid2"><label>Injuries or pain<input name="injuries" maxlength="300"></label><label>Medicines<input name="medications" maxlength="300"></label></div>
        <label>Blood pressure <span class="muted small">(if known)</span><input name="bp" maxlength="20" placeholder="120/80"></label></div>
      <p class="muted small">The medical supervisor reads this before approving their plan.</p>
      <p class="error" role="alert" id="onl-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="onl-save">Add client</button></div>
    </form>` });
  const f = body.querySelector('#onl-form'), err = t => { const e = body.querySelector('#onl-err'); e.textContent = t; e.hidden = !t; if (t) e.scrollIntoView({ block: 'center' }); };
  f.fine.addEventListener('change', () => { body.querySelector('#onl-health').hidden = f.fine.checked; });
  f.addEventListener('submit', async e => {
    e.preventDefault(); err('');
    const v = k => f.elements[k]?.value.trim() || null, fine = f.fine.checked, any = v('conditions') || v('injuries') || v('medications');
    if (!v('name')) return err('Enter their name.');
    if ((v('phone') || '').replace(/\D/g, '').length < 10) return err('Enter their mobile number.');
    if (!f.package.value) return err('Choose a package.');
    if (!fine && !any) return err('Fill in the health part, or tick “No health problems”.');
    await busy(body.querySelector('#onl-save'), 'Saving…', async () => {
      const { data, error } = await sb.rpc('online_register', { p_name: v('name'), p_phone: v('phone'), p_section: f.section.value, p_package: f.package.value, p_dob: v('dob'), p_goal: v('goal'),
        p_conditions: fine ? 'None reported' : v('conditions') || 'None reported', ...(fine ? {} : { p_injuries: v('injuries'), p_medications: v('medications'), p_bp: v('bp') }), p_trainer: v('trainer') });
      if (error) return err(onlSetupErr(error) ? 'Run 101_online_clients.sql in Supabase first.' : errText(error));
      toast(`${data.name} added as ${data.code}. Next: take the payment and send the app login.`, 'good'); loadTestIds(); openOnline(data.id);
    });
  });
}

// ---------- a test client, ready to sign in (administrator / manager) ----------
// The number starts with 0399, which no Pakistani network uses, so nothing can reach a real person.
function onlineTest() {
  const have = ONL.list.filter(r => r.test && r.active);
  const body = openModal({ title: 'Test client', onClose: onlRefresh, body: `<form id="ont2-form" class="form" novalidate>
    <p class="muted small" style="margin-top:0">A pretend client for seeing the app the way an online client does. It gets a login and a free package, which you can switch on its card at any time. No payments, and it is left out of all totals.</p>
    ${have.length ? `<div class="hint small">You already have: ${have.map(r => `<button type="button" class="linkish" data-tc="${r.id}">${esc(r.name)}</button> (${SECTION_LABEL[r.section]}, ${esc(r.state?.name || '')})`).join(', ')}</div>` : ''}
    <div><span class="lbl">Section</span><div class="seg">${['gents', 'ladies'].map((s, i) => `<label><input type="radio" name="section" value="${s}" ${i ? '' : 'checked'}><span>${SECTION_LABEL[s]}</span></label>`).join('')}</div></div>
    <span class="lbl">Package</span>${onlPackPicker((ONL.packs.find(p => p.active && p.key === 'doctor') || ONL.packs.find(p => p.active) || {}).key)}
    <p class="error" role="alert" id="ont2-err" hidden></p>
    <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ont2-go">Make test client</button></div></form>` });
  body.querySelectorAll('[data-tc]').forEach(b => b.addEventListener('click', () => openOnline(b.dataset.tc)));
  body.querySelector('#ont2-form').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, err = t => { const x = body.querySelector('#ont2-err'); x.textContent = t; x.hidden = !t; };
    if (!f.package.value) return err('Choose a package.');
    await busy(body.querySelector('#ont2-go'), 'Making it…', async () => {
      err('');
      const { data: used } = await sb.from('members').select('phone').ilike('phone', '0399%');
      const nos = (used || []).map(x => Number(String(x.phone).replace(/\D/g, '').slice(4)) || 0), phone = '0399' + String(Math.max(100, ...nos) + 1).padStart(7, '0'), sec = f.section.value;
      const { data: c, error } = await sb.rpc('online_register', { p_name: `Test ${SECTION_LABEL[sec]} Client`, p_phone: phone, p_section: sec, p_package: f.package.value, p_goal: 'Test client', p_conditions: 'None reported' });
      if (error) return err(errText(error));
      const t = await sb.rpc('set_member_test', { p_member: c.id, p_test: true });
      if (t.error) { toast('Made, but not marked as a test yet: use the switch on the card. ' + errText(t.error), 'bad'); return openOnline(c.id); }
      const s = await sb.rpc('online_sell', { p_member: c.id, p_package: f.package.value, p_months: 3, p_amount: 0, p_method: 'other' });
      if (s.error) toast('The package was not added: ' + errText(s.error), 'bad');
      await loadTestIds(); closeModal();
      memberPinForm({ id: c.id, full_name: c.name, phone, is_test: true }, false, () => openOnline(c.id));
    });
  });
}

// ---------- take a payment ----------
function onlineSell(mem, st, opts = {}) {
  const boss = isBossRole(ME.role), running = st.last_until && st.last_until >= todayISO();
  const body = openModal({ title: `Package · ${esc(mem.full_name)}`, body: `
    <form id="ons-form" class="form" novalidate>
      ${onlPackPicker(opts.package || st.package)}
      <div><span class="lbl">How many months</span><div class="seg">${ONL_MONTHS.map(m => `<label><input type="radio" name="months" value="${m}" ${m === (opts.months || 1) ? "checked" : ""}><span>${m}</span></label>`).join('')}</div></div>
      <div class="grid2"><label>Amount (Rs)<input name="amount" type="number" inputmode="numeric" min="0" step="50" ${boss ? '' : 'readonly'}></label>
        <label>Paid by<select name="method">${Object.entries(METHOD_LABEL).map(([k, l]) => `<option value="${k}" ${k === (opts.method || 'jazzcash') ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <label>Transaction ID <span class="muted small">(JazzCash / Easypaisa / bank)</span><input name="txn" maxlength="60" value="${esc(opts.txn || '')}"></label>
      <label class="check" id="ons-now" hidden><input type="checkbox" name="now"> <span>Start today. The current package stops and its days left are lost.</span></label>
      <p class="muted small" id="ons-when"></p><p class="error" role="alert" id="ons-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ons-go">Save payment</button></div>
    </form>` });
  const f = body.querySelector('#ons-form'), pack = () => ONL.packs.find(p => p.key === f.package.value) || {};
  const sync = price => {
    const m = Number(f.months.value), p = pack(), other = running && p.key !== st.package;
    if (price) f.amount.value = p.price == null ? '' : Number(p.price) * m;
    body.querySelector('#ons-now').hidden = !other; if (!other) f.now.checked = false;
    const s = running && !f.now.checked ? addDaysISO(st.last_until, 1) : todayISO();
    body.querySelector('#ons-when').textContent = `Runs ${fmtDay(s)} – ${fmtDay(addDaysISO(addMonthsISO(s, m), -1))}. Shows in Other income as Online coaching.`;
    const none = !boss && p.price == null, e = body.querySelector('#ons-err'); e.hidden = !none; e.textContent = none ? `The price of ${p.name} isn’t set yet. Ask the administrator.` : ''; body.querySelector('#ons-go').disabled = none;
  };
  f.addEventListener('change', e => sync(['package', 'months'].includes(e.target.name))); sync(true);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (f.amount.value === '' || Number(f.amount.value) < 0) return toast('Enter the amount', 'bad');
    await busy(body.querySelector('#ons-go'), 'Saving…', async () => {
      const { data, error } = await sb.rpc('online_sell', { p_member: mem.id, p_package: f.package.value, p_months: Number(f.months.value), p_amount: Number(f.amount.value), p_method: f.method.value, p_txn: f.txn.value.trim() || null, p_now: f.now.checked });
      if (error) { const x = body.querySelector('#ons-err'); x.textContent = errText(error); x.hidden = false; return; }
      if (opts.requestId) await sb.rpc('member_request_handle', { p_id: opts.requestId, p_status: 'done', p_reply: `${data.name} is on until ${fmtDay(data.end)}. Thank you!` });
      closeModal(); toast(`${data.name} until ${fmtDay(data.end)}${data.receipt_no ? ` · receipt S${data.receipt_no}` : ''}`, 'good');
      opts.done ? opts.done() : openOnline(mem.id);
    });
  });
}

async function onlTrainerForm(mem) {
  const T = await trainersFor(null);
  const body = openModal({ title: `Trainer · ${esc(mem.full_name)}`, body: `<form id="ont-form" class="form" novalidate>
    <p class="muted small" style="margin-top:0">${esc(mem.full_name)} is in the ${SECTION_LABEL[mem.section]} section. The trainer you choose sees their phone number, health form, plans and messages.</p>
    <label>Trainer<select name="t"><option value="">No trainer</option>${T.map(t => `<option value="${t.id}" ${t.id === mem.pt_trainer ? 'selected' : ''}>${esc(t.full_name)} (${ROLE_LABELS[t.role]}${t.section ? ' · ' + SECTION_LABEL[t.section] : ''})</option>`).join('')}</select></label>
    <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ont-go">Save</button></div></form>` });
  body.querySelector('#ont-form').addEventListener('submit', async e => {
    e.preventDefault();
    await busy(body.querySelector('#ont-go'), 'Saving…', async () => {
      const { error } = await sb.rpc('online_set_trainer', { p_member: mem.id, p_trainer: e.target.t.value || null });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Trainer saved', 'good'); openOnline(mem.id);
    });
  });
}

function onlPackForm(p) {
  const body = openModal({ title: `Package · ${esc(p.name)}`, body: `<form id="onp-form" class="form" novalidate>
    <label>Name<input name="name" maxlength="40" value="${esc(p.name)}"></label>
    <label>What the client reads<textarea name="about" rows="2" maxlength="200">${esc(p.about || '')}</textarea></label>
    <label>Price per month (Rs) <span class="muted small">(leave empty until you decide)</span><input name="price" type="number" inputmode="numeric" min="0" step="50" value="${p.price ?? ''}"></label>
    <label class="switch"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}><span class="track"></span><span><strong>Offer this package</strong></span></label>
    <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="onp-go">Save</button></div></form>` });
  body.querySelector('#onp-form').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target;
    if (f.name.value.trim().length < 2) return toast('Enter a name', 'bad');
    await busy(body.querySelector('#onp-go'), 'Saving…', async () => {
      const { error } = await sb.rpc('online_package_save', { p_key: p.key, p_name: f.elements.name.value.trim(), p_about: f.about.value.trim() || null, p_price: f.price.value === '' ? null : Number(f.price.value), p_active: f.active.checked });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Package saved', 'good'); route(true);
    });
  });
}

// ---------- a past gym member trains online from now on ----------
async function onlineFromMember(mem) {
  if (!ONL.packs.length) { const { data } = await sb.from('online_packages').select('*').order('sort'); ONL.packs = data || []; }
  const body = openModal({ title: `Move to online coaching · ${esc(mem.full_name)}`, body: `<form id="onm-form" class="form" novalidate>
    <p class="muted small" style="margin-top:0">They leave the gym members list and their fingerprint ID is taken off the machine. Their number, history, plans and app login stay. You can move them back when they rejoin the gym.</p>
    ${onlPackPicker('coach')}
    <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="onm-go">Move to online coaching</button></div></form>` });
  body.querySelector('#onm-form').addEventListener('submit', async e => {
    e.preventDefault();
    await busy(body.querySelector('#onm-go'), 'Moving…', async () => {
      const { error } = await sb.rpc('online_from_member', { p_member: mem.id, p_package: e.target.package.value });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast(`${mem.full_name} is now an online client`, 'good'); loadTestIds(); openOnline(mem.id);
    });
  });
}
