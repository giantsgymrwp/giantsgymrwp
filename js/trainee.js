// Trainers: only the members the administrator gave them, and no money anywhere (029_trainer_privacy.sql)
const TR = { q: '' };
const TR_SETUP = '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Ask the medical supervisor to run <b>029_trainer_privacy.sql</b> in Supabase.</p></div>';

async function myTrainees() {
  const { data, error } = await sb.rpc('my_trainees');
  if (error) throw error;
  const ids = data.map(m => m.member_id);
  const { data: plans } = ids.length ? await sb.from('workout_plans').select('id, member_id, status, name, updated_at').in('member_id', ids).neq('status', 'archived').order('updated_at', { ascending: false }) : { data: [] };
  data.forEach(m => { m.plan = (plans || []).find(p => p.member_id === m.member_id) || null; });
  return data;
}

// Members screen for a trainer
const _membersRender = VIEWS.members.render;
VIEWS.members.render = function (el) { return ME.role === 'trainer' ? renderTrainees(el) : _membersRender.call(this, el); };

async function renderTrainees(el) {
  let list;
  try { list = await myTrainees(); } catch (e) { el.innerHTML = /my_trainees|function|schema cache/i.test(e.message || '') ? TR_SETUP : `<p class="error">${esc(errText(e))}</p>`; return; }
  TR.list = list;
  el.innerHTML = `
    <section class="panel tr-find">
      <h2>Ask for a member</h2>
      <p class="muted small">Search members of your section and ask for them to be put on personal training with you. You can start their workout plan straight away; the medical supervisor approves both.</p>
      <input type="search" id="tr-find" placeholder="Type a name or member no." autocomplete="off">
      <div id="tr-found"></div>
    </section>
    <div class="tr-head"><div><h2 style="margin:0">My members <span class="muted">${list.length}</span></h2>
      <p class="muted small" style="margin:.2rem 0 0">Members given to you for personal training, and the ones you’ve asked for.</p></div>
      ${list.length > 6 ? '<input type="search" id="tr-q" placeholder="Search my members">' : ''}</div>
    <div id="tr-list"></div>`;
  $('tr-find').addEventListener('input', debounce(() => trFind(), 250));
  const draw = () => {
    const q = TR.q.toLowerCase();
    const rows = list.filter(m => !q || m.full_name.toLowerCase().includes(q) || (m.member_code || '').toLowerCase().includes(q));
    $('tr-list').innerHTML = rows.length ? `<div class="wk-list">${rows.map(m => `
      <button class="wk-card" data-tm="${m.member_id}">
        <span class="wk-av sec-${m.section || 'gents'}">${esc(initials(m.full_name))}</span>
        <span class="wk-main"><strong>${esc(m.full_name)}</strong>
          <span class="muted small">${memCode(m.member_code, m.member_id)} · ${SECTION_LABEL[m.section] || ''}${m.plan_name ? ' · ' + esc(m.plan_name) : ''}</span>
          <span class="muted small">${m.plan ? `Workout plan: <span class="${WK_STATUS[m.plan.status][1]} tiny">${WK_STATUS[m.plan.status][0]}</span>` : 'No workout plan yet'}</span></span>
        ${m.requested ? '<span class="pill pill-yellow">Asked · waiting for approval</span>' : statusPill(m.status, m.days_left)}
      </button>`).join('')}</div>`
      : `<div class="empty-big"><strong>${list.length ? 'No member matches' : 'No members given to you yet'}</strong>${list.length ? '' : '<span class="muted">The medical supervisor assigns members to you under Personal training.</span>'}</div>`;
    $('tr-list').querySelectorAll('[data-tm]').forEach(b => b.addEventListener('click', () => openMember(b.dataset.tm)));
  };
  $('tr-q')?.addEventListener('input', debounce(e => { TR.q = e.target.value.trim(); draw(); }, 150));
  draw();
}

// A trainer opening a member: their details without any money
const _openMember = openMember;
openMember = function (id) { return ME.role === 'trainer' ? openTrainee(id) : _openMember(id); };

async function openTrainee(id) {
  const list = TR.list || await myTrainees().catch(() => []);
  const m = list.find(x => x.member_id === id);
  if (!m) return toast('This member isn’t one of yours.', 'bad');
  const [hs, att] = await Promise.all([
    sb.from('health_screening').select('blood_pressure, conditions, injuries, medications').eq('member_id', id).maybeSingle().then(r => r, () => ({ data: null })),
    sb.from('attendance').select('checked_in_at').eq('member_id', id).order('checked_in_at', { ascending: false }).limit(8).then(r => r, () => ({ data: [] })),
  ]);
  const H = hs.data || {}, A = att.data || [];
  const age = m.date_of_birth ? Math.floor((Date.now() - new Date(m.date_of_birth)) / (365.25 * 864e5)) : null;
  const wa = m.phone && typeof waNumber === 'function' && waNumber(m.phone) ? `https://wa.me/${waNumber(m.phone)}` : null;
  const body = openModal({ title: esc(m.full_name), body: `
    <div class="tr-detail">
      ${m.requested ? '<div class="hint small">You’ve asked for this member. You can make their workout plan now; the medical supervisor approves the request and the plan together.</div>' : ''}
      <div class="hr-facts">
        <div><span>Member no.</span><b>${esc(m.member_code || '—')}</b></div><div><span>Section</span><b>${SECTION_LABEL[m.section] || '—'}</b></div>
        <div><span>Phone</span><b>${esc(m.phone || '—')}</b></div><div><span>Age</span><b>${age ?? '—'}</b></div>
        <div><span>Membership</span><b>${esc(m.plan_name || 'No plan')}</b></div>
        <div><span>Until</span><b>${m.end_date ? fmtDay(m.end_date) : '—'} ${statusPill(m.status, m.days_left)}</b></div>
      </div>
      <section class="tr-health"><h3>Health form</h3>
        ${H.conditions || H.injuries || H.medications || H.blood_pressure ? `<dl class="tr-dl">
          ${H.conditions ? `<dt>Conditions</dt><dd>${esc(H.conditions)}</dd>` : ''}${H.injuries ? `<dt>Injuries</dt><dd>${esc(H.injuries)}</dd>` : ''}
          ${H.medications ? `<dt>Medicines</dt><dd>${esc(H.medications)}</dd>` : ''}${H.blood_pressure ? `<dt>Blood pressure</dt><dd>${esc(H.blood_pressure)}</dd>` : ''}</dl>`
          : '<p class="muted small">Nothing written on the health form.</p>'}
      </section>
      <section><h3>Workout plan</h3>
        ${m.plan ? `<p>${esc(m.plan.name)} · <span class="${WK_STATUS[m.plan.status][1]}">${WK_STATUS[m.plan.status][0]}</span></p>` : '<p class="muted small">No plan yet.</p>'}
      </section>
      <section><h3>Recent check-ins</h3>
        ${A.length ? `<p class="small">${A.map(a => new Date(a.checked_in_at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })).join(' · ')}</p>` : '<p class="muted small">No check-ins recorded.</p>'}
      </section>
      <div class="btn-row wrap">
        ${m.plan ? `<button class="btn btn-primary" id="tr-plan">Open workout plan</button>` : `<button class="btn btn-primary" id="tr-new">Make a workout plan</button>`}
        ${wa ? `<a class="btn btn-ghost wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        ${m.phone ? `<a class="btn btn-ghost" href="tel:${esc(m.phone)}">Call</a>` : ''}
        ${m.requested ? '<button class="btn btn-ghost danger" id="tr-withdraw">Withdraw request</button>' : ''}
      </div>
    </div>` });
  if (typeof memberHomeBlock === 'function') memberHomeBlock({ id: m.member_id, full_name: m.full_name, active: true }, body.querySelector('.tr-detail')).catch(() => {});
  body.querySelector('#tr-plan')?.addEventListener('click', () => { closeModal(); openPlan(m.plan.id); });
  body.querySelector('#tr-withdraw')?.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Withdraw?')) return;
    const { error } = await sb.from('pt_requests').update({ status: 'withdrawn' }).eq('member_id', m.member_id).eq('trainer_id', ME.user.id).eq('status', 'requested');
    if (error) return toast(errText(error), 'bad');
    closeModal(); toast('Request withdrawn'); TR.list = null; route(true);
  });
  body.querySelector('#tr-new')?.addEventListener('click', () => templatePicker({ id: m.member_id, full_name: m.full_name, section: m.section, pt_active: true, pt_trainer: ME.user.id }));
}

// Trainer's home page: their members and plans, no money
async function renderTrainerDashboard() {
  let list = [];
  try { list = await myTrainees(); } catch (_) {}
  if ($('content').dataset.view !== 'dashboard') return;
  const now = new Date(), hour = now.getHours(), greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const st = k => list.filter(m => m.plan?.status === k);
  const noPlan = list.filter(m => !m.plan), ending = list.filter(m => m.status === 'expiring_soon');
  const card = (label, v, note, href, tone = '', on = '') => `<a class="stat stat-link ${tone}" href="${href}" ${on ? `onclick="${on}"` : ''}><span class="stat-label">${label}</span><span class="stat-value" data-count="${v}">0</span>${note ? `<span class="stat-note">${note}</span>` : ''}</a>`;
  const att = [];
  if (st('changes').length) att.push([`${st('changes').length} plan${st('changes').length === 1 ? '' : 's'} sent back by the medical supervisor: make the changes`, '#workouts', "WK.tab='plans';WK.status='changes';WK.editing=null"]);
  if (noPlan.length) att.push([`${noPlan.length} member${noPlan.length === 1 ? ' has' : 's have'} no workout plan yet: ${noPlan.slice(0, 3).map(m => m.full_name).join(', ')}${noPlan.length > 3 ? ' +' + (noPlan.length - 3) : ''}`, '#members', '']);
  if (st('draft').length) att.push([`${st('draft').length} draft plan${st('draft').length === 1 ? '' : 's'} not sent for approval yet`, '#workouts', "WK.tab='plans';WK.status='draft';WK.editing=null"]);
  if (ending.length) att.push([`${ending.length} of your members’ memberships end this week`, '#members', '']);
  $('content').innerHTML = `
    <div class="home-head"><h2 class="home-greet">${greet}, ${esc(ME.name.split(' ').slice(0, 2).join(' '))}</h2>
      <p class="muted">${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
    <div id="home-att"></div>
    <div class="stats">
      ${card('My members', list.length, 'personal training', '#members')}
      ${card('Plans approved', st('approved').length, 'in use', '#workouts', '', "WK.tab='plans';WK.status='approved';WK.editing=null")}
      ${card('Waiting for approval', st('submitted').length, 'with the medical supervisor', '#workouts', st('submitted').length ? 'tone-yellow' : '', "WK.tab='plans';WK.status='submitted';WK.editing=null")}
      ${card('Sent back', st('changes').length, 'to change', '#workouts', st('changes').length ? 'tone-red' : '', "WK.tab='plans';WK.status='changes';WK.editing=null")}
    </div>
    <div class="home-grid">
      <div class="home-col">
        <section class="panel"><h2>Needs attention</h2>
          ${att.length ? `<ul class="att-list">${att.map(([txt, href, on]) => `<li><a href="${href}" onclick="${on}"><span>${esc(txt)}</span><span aria-hidden="true">→</span></a></li>`).join('')}</ul>` : '<p class="empty">All clear. Nothing waiting.</p>'}
        </section>
      </div>
      <div class="home-col"><section class="panel" id="h-tasks"><h2>My tasks</h2><p class="muted">Loading…</p></section></div>
    </div>`;
  stagger($('content')); animateCounts($('content'));
  if ($('home-att') && typeof myAttendanceCard === 'function') myAttendanceCard($('home-att'));
  if ($('h-tasks')) drawHomeTasks($('h-tasks'));
}

// Search members of my section and ask for them
async function trFind() {
  const q = $('tr-find').value.trim(), box = $('tr-found');
  if (q.length < 2) { box.innerHTML = ''; return; }
  const { data, error } = await sb.rpc('pt_search', { q });
  if (error) { box.innerHTML = `<p class="small error">${/pt_search|function|schema cache/i.test(error.message) ? 'Ask the medical supervisor to run 030_pt_requests.sql in Supabase.' : esc(errText(error))}</p>`; return; }
  box.innerHTML = data.length ? `<ul class="tr-found">${data.map(m => `<li>
      <span><span class="sec-dot sec-${m.section}"></span> <b>${esc(m.full_name)}</b> <span class="muted small">${memCode(m.member_code, m.id)}</span>
        ${m.has_trainer ? '<span class="muted small"> · has another trainer</span>' : ''}</span>
      ${m.mine ? '<span class="pill pill-green">Yours</span>' : m.requested ? '<span class="pill pill-yellow">Asked</span>'
        : `<button class="btn btn-primary sm" data-ask="${m.member_id}">Ask for personal training</button>`}
    </li>`).join('')}</ul>` : '<p class="muted small">No member found in your section.</p>';
  box.querySelectorAll('[data-ask]').forEach(b => b.addEventListener('click', () => trAsk(data.find(x => x.member_id === b.dataset.ask))));
}
function trAsk(m) {
  const body = openModal({ title: `Ask for ${esc(m.full_name)}`, body: `
    <form id="ask-form" class="form" novalidate>
      <p class="muted" style="margin-top:0">The medical supervisor gets your request. Meanwhile you can make their workout plan and send it for approval.</p>
      ${m.has_trainer ? '<p class="hint small">This member already has another trainer. If approved, they move to you.</p>' : ''}
      <label>Note <span class="muted small">(optional)</span><textarea name="note" rows="2" maxlength="300" placeholder="e.g. Wants fat loss, spoke to me at the gym"></textarea></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ask-go">Send request</button></div>
    </form>` });
  body.querySelector('#ask-form').addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('ask-go'), 'Sending…', async () => {
      const { error } = await sb.from('pt_requests').insert({ member_id: m.member_id, note: e.target.note.value.trim() || null });
      if (error) return toast(/duplicate|unique/i.test(error.message) ? 'You’ve already asked for this member.' : errText(error), 'bad');
      closeModal(); toast(`Request sent for ${m.full_name}`, 'good'); TR.list = null; route(true);
    });
  });
}
