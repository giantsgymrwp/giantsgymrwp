// Workout Plans: trainers design plans for personal-training members; nothing reaches a member
// until the administrator approves it (supabase/027_workout_plans.sql).
const WK = { tab: null, status: 'all', ex: null, editing: null, q: '' };
const WK_SETUP = '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Workout plans need <b>027_workout_plans.sql</b> run in Supabase (SQL Editor). Then reload the app.</p></div>';
const WK_STATUS = {
  draft: ['Draft', 'pill'], submitted: ['Waiting for approval', 'pill pill-yellow'], changes: ['Sent back', 'pill pill-red'],
  approved: ['Approved', 'pill pill-green'], archived: ['Old version', 'pill'],
};
const WK_GOALS = ['General fitness', 'Muscle gain', 'Fat loss', 'Strength', 'Low-impact / rehab'];
const WK_LEVELS = ['beginner', 'intermediate', 'advanced'];
const WK_ACCESS = [['workout', 'Workout plan'], ['diet', 'Diet plan'], ['progress', 'Progress'], ['log', 'Log own workouts']];
const isWkSetupErr = e => /workout_plans|status|pt_active|app_access|review_plan|relation|column|schema cache|function/i.test(e?.message || '');
const mySec = () => ME.staff?.section || ME.section || null;
const realName = id => (STAFF_NAMES || {})[id] || (id === ME.user.id ? ME.name : '') || '';

/* ---------------- standard templates ----------------
   [exercise, sets, reps, rest seconds]; sets and effort are adjusted for the level picked */
const WK_TEMPLATES = [
  { id: 'fb', name: 'Full Body A/B', split: 'Full body (A/B, alternate)', goal: 'General fitness', perWeek: 3, note: 'Alternate A and B: e.g. Mon A, Wed B, Fri A, then Mon B …', days: [
    ['Full Body A', [['Goblet squat', 3, '10-12', 90], ['Dumbbell bench press', 3, '10-12', 90], ['Lat pulldown', 3, '10-12', 90], ['Dumbbell Romanian deadlift', 3, '10-12', 90], ['Dumbbell shoulder press', 2, '10-12', 75], ['Plank', 3, '30 s', 45]]],
    ['Full Body B', [['Leg press', 3, '10-12', 90], ['Seated cable row', 3, '10-12', 90], ['Incline dumbbell press', 3, '10-12', 90], ['Glute bridge', 3, '12-15', 60], ['Face pull', 2, '12-15', 60], ['Dead bug', 3, '8 each side', 45]]],
  ] },
  { id: 'ul', name: 'Upper / Lower', split: 'Upper / Lower', goal: 'Muscle gain', perWeek: 4, days: [
    ['Upper A', [['Dumbbell bench press', 3, '8-10', 120], ['Seated cable row', 3, '8-10', 120], ['Dumbbell shoulder press', 3, '10-12', 90], ['Lat pulldown', 3, '10-12', 90], ['Dumbbell curl', 2, '10-12', 60], ['Triceps pushdown', 2, '10-12', 60]]],
    ['Lower A', [['Back squat', 3, '6-8', 150], ['Romanian deadlift', 3, '8-10', 120], ['Leg extension', 2, '12-15', 75], ['Lying leg curl', 2, '10-12', 75], ['Standing calf raise', 3, '12-15', 60], ['Plank', 3, '40 s', 45]]],
    ['Upper B', [['Incline dumbbell press', 3, '8-10', 120], ['One-arm dumbbell row', 3, '8-10', 90], ['Machine chest press', 2, '10-12', 90], ['Lateral raise', 3, '12-15', 60], ['Face pull', 2, '12-15', 60], ['Hammer curl', 2, '10-12', 60]]],
    ['Lower B', [['Leg press', 3, '10-12', 120], ['Hip thrust', 3, '8-10', 120], ['Bulgarian split squat', 2, '8-10 each', 90], ['Seated leg curl', 2, '10-12', 75], ['Seated calf raise', 3, '12-15', 60], ['Pallof press', 2, '10 each side', 45]]],
  ] },
  { id: 'ppl', name: 'Push / Pull / Legs', split: 'Push / Pull / Legs', goal: 'Muscle gain', perWeek: 6, note: 'Run the three days twice a week, or once a week (3 days) for less time.', days: [
    ['Push', [['Barbell bench press', 3, '6-8', 150], ['Incline dumbbell press', 3, '8-10', 120], ['Dumbbell shoulder press', 3, '8-10', 90], ['Cable fly', 2, '12-15', 60], ['Lateral raise', 3, '12-15', 60], ['Triceps pushdown', 3, '10-12', 60]]],
    ['Pull', [['Lat pulldown', 3, '8-10', 120], ['Barbell row', 3, '8-10', 120], ['Seated cable row', 2, '10-12', 90], ['Face pull', 3, '12-15', 60], ['Barbell curl', 3, '10-12', 60], ['Hammer curl', 2, '10-12', 60]]],
    ['Legs', [['Back squat', 3, '6-8', 150], ['Romanian deadlift', 3, '8-10', 120], ['Leg press', 3, '10-12', 120], ['Lying leg curl', 3, '10-12', 75], ['Standing calf raise', 4, '10-15', 60], ['Hanging knee raise', 3, '10-12', 45]]],
    ['Push 2', [['Machine chest press', 3, '8-10', 120], ['Barbell overhead press', 3, '6-8', 120], ['Dips', 3, '8-12', 90], ['Pec deck', 2, '12-15', 60], ['Cable lateral raise', 3, '12-15', 60], ['Overhead triceps extension', 3, '10-12', 60]]],
    ['Pull 2', [['Pull-up', 3, '6-10', 120], ['Chest-supported dumbbell row', 3, '8-10', 90], ['Straight-arm pulldown', 2, '12-15', 60], ['Rear delt fly', 3, '12-15', 60], ['Cable curl', 3, '10-12', 60], ['Back extension', 2, '12-15', 60]]],
    ['Legs 2', [['Hack squat', 3, '8-10', 150], ['Hip thrust', 3, '8-10', 120], ['Walking lunge', 2, '10 each', 90], ['Seated leg curl', 3, '10-12', 75], ['Seated calf raise', 4, '12-15', 60], ['Cable crunch', 3, '12-15', 45]]],
  ] },
  { id: 'bro', name: 'Body-part split', split: 'Chest / Back / Shoulders / Legs / Arms', goal: 'Muscle gain', perWeek: 5, level: 'intermediate', days: [
    ['Chest', [['Barbell bench press', 4, '6-10', 150], ['Incline dumbbell press', 3, '8-10', 120], ['Machine chest press', 3, '10-12', 90], ['Cable fly', 3, '12-15', 60], ['Push-up', 2, 'max', 60]]],
    ['Back', [['Lat pulldown', 4, '8-10', 120], ['Barbell row', 3, '8-10', 120], ['Seated cable row', 3, '10-12', 90], ['Straight-arm pulldown', 3, '12-15', 60], ['Back extension', 3, '12-15', 60]]],
    ['Shoulders', [['Dumbbell shoulder press', 4, '8-10', 120], ['Lateral raise', 4, '12-15', 60], ['Rear delt fly', 3, '12-15', 60], ['Face pull', 3, '12-15', 60], ['Cable lateral raise', 2, '15', 45]]],
    ['Legs', [['Back squat', 4, '6-10', 150], ['Leg press', 3, '10-12', 120], ['Romanian deadlift', 3, '8-10', 120], ['Leg extension', 3, '12-15', 60], ['Lying leg curl', 3, '10-12', 60], ['Standing calf raise', 4, '12-15', 60]]],
    ['Arms & core', [['Barbell curl', 3, '8-12', 75], ['Close-grip bench press', 3, '8-10', 90], ['Hammer curl', 3, '10-12', 60], ['Triceps pushdown', 3, '10-12', 60], ['Hanging knee raise', 3, '10-15', 45], ['Plank', 3, '45 s', 45]]],
  ] },
  { id: 'lower', name: 'Lower-body focus', split: 'Lower / Upper / Lower / Upper', goal: 'General fitness', perWeek: 4, note: 'Popular with the Ladies section: legs and glutes twice, upper body twice.', days: [
    ['Lower: glutes', [['Hip thrust', 4, '8-12', 120], ['Dumbbell Romanian deadlift', 3, '10-12', 90], ['Bulgarian split squat', 3, '10 each', 90], ['Cable kickback', 3, '12-15 each', 60], ['Hip abduction machine', 3, '15-20', 60]]],
    ['Upper', [['Lat pulldown', 3, '10-12', 90], ['Dumbbell bench press', 3, '10-12', 90], ['Seated cable row', 3, '10-12', 90], ['Lateral raise', 3, '12-15', 60], ['Triceps pushdown', 2, '12-15', 60], ['Dead bug', 3, '8 each side', 45]]],
    ['Lower: legs', [['Goblet squat', 3, '10-12', 90], ['Leg press', 3, '10-12', 90], ['Lying leg curl', 3, '10-12', 75], ['Step-up', 3, '10 each', 75], ['Standing calf raise', 3, '15', 60], ['Glute bridge', 3, '15', 60]]],
    ['Upper & core', [['Assisted pull-up', 3, '8-10', 90], ['Machine shoulder press', 3, '10-12', 90], ['Chest-supported dumbbell row', 3, '10-12', 90], ['Face pull', 3, '15', 60], ['Side plank', 3, '30 s each', 45], ['Farmer carry', 3, '30 m', 60]]],
  ] },
  { id: 'h0', home: true, name: 'Home: no equipment', split: 'Full body at home', goal: 'General fitness', perWeek: 3, note: 'Done at home. Swap an exercise if there is no space or it hurts.', days: [
    ['Home A', [['Bodyweight squat', 3, '12', 45], ['Knee push-up', 3, '8-12', 45], ['Glute bridge', 3, '15', 45], ['Backpack row', 3, '12', 45], ['Dead bug', 3, '8 each side', 40]]],
    ['Home B', [['Reverse lunge', 3, '8 each', 45], ['Table push-up', 3, '8-12', 45], ['Hip hinge', 3, '15', 40], ['Face-down Y raise', 3, '10', 40], ['Side plank', 3, '20 s each', 40]]],
    ['Home C', [['Split squat', 3, '8 each', 45], ['Backpack row', 3, '12', 45], ['Single-leg glute bridge', 3, '8 each', 45], ['Standing cross crunch', 3, '10 each', 30], ['Plank', 3, '30 s', 40]]],
  ] },
  { id: 'h1', home: true, name: 'Home: dumbbells', split: 'Full body at home', goal: 'Muscle gain', perWeek: 3, note: 'Needs one pair of dumbbells.', days: [
    ['Dumbbells A', [['Goblet squat', 3, '10-12', 75], ['Dumbbell floor press', 3, '10-12', 75], ['One-arm dumbbell row', 3, '10 each', 60], ['Lateral raise', 3, '12', 45], ['Plank', 3, '30 s', 45]]],
    ['Dumbbells B', [['Dumbbell Romanian deadlift', 3, '10-12', 75], ['Standing dumbbell press', 3, '10', 75], ['Reverse lunge', 3, '8 each', 60], ['Dumbbell curl', 3, '12', 45], ['Dead bug', 3, '8 each side', 45]]],
  ] },
  { id: 'h2', home: true, name: 'Home: lower body and core', split: 'Lower body / Core at home', goal: 'General fitness', perWeek: 3, note: 'No jumping and no equipment.', days: [
    ['Glutes', [['Glute bridge', 3, '15', 40], ['Donkey kick', 3, '12 each', 30], ['Fire hydrant', 3, '12 each', 30], ['Split squat', 3, '8 each', 45], ['Dead bug', 3, '8 each side', 40]]],
    ['Legs', [['Bodyweight squat', 3, '12', 45], ['Reverse lunge', 3, '8 each', 45], ['Wall sit', 3, '30 s', 45], ['Bodyweight calf raise', 3, '15', 30], ['Heel taps', 3, '12 each', 40]]],
    ['Hips and core', [['Single-leg glute bridge', 3, '8 each', 45], ['Side-lying leg raise', 3, '12 each', 30], ['Hip hinge', 3, '15', 40], ['Side plank', 3, '20 s each', 40], ['Plank', 3, '25 s', 40]]],
  ] },
  { id: 'fat', name: 'Fat loss / conditioning', split: 'Full-body circuits + cardio', goal: 'Fat loss', perWeek: 3, note: 'Move between exercises with little rest; finish with the cardio.', days: [
    ['Circuit A', [['Goblet squat', 3, '12-15', 30], ['Push-up', 3, '8-12', 30], ['Seated cable row', 3, '12-15', 30], ['Kettlebell swing', 3, '15', 30], ['Plank', 3, '30 s', 60], ['Treadmill walk (incline)', 1, '20 min', 0]]],
    ['Circuit B', [['Leg press', 3, '12-15', 30], ['Lat pulldown', 3, '12-15', 30], ['Dumbbell shoulder press', 3, '12', 30], ['Step-up', 3, '10 each', 30], ['Dead bug', 3, '10 each side', 60], ['Exercise bike', 1, '20 min', 0]]],
    ['Circuit C', [['Walking lunge', 3, '10 each', 30], ['Machine chest press', 3, '12-15', 30], ['One-arm dumbbell row', 3, '12 each', 30], ['Battle ropes', 3, '30 s', 30], ['Farmer carry', 3, '30 m', 60], ['Cross trainer', 1, '20 min', 0]]],
  ] },
];
const WK_EFFORT = { beginner: ['6-7', 0], intermediate: ['7-8', 1], advanced: ['8-9', 1] };   // RPE, extra sets on main lifts

/* ---------------- screen ---------------- */
VIEWS.workouts = {
  title: 'Workout Plans',
  async render(el) {
    if (WK.editing) return drawPlanEditor(el, WK.editing);
    const owner = ME.role === 'owner';
    if (!WK.tab) WK.tab = owner ? 'review' : 'plans';
    await staffNames().catch(() => {});
    const { data: plans, error } = await sb.from('workout_plans')
      .select('id, member_id, name, status, version, parent_id, goal, level, created_by, submitted_at, reviewed_at, review_note, updated_at, members(full_name, member_code, section)')
      .order('updated_at', { ascending: false }).limit(500);
    if (error) { el.innerHTML = isWkSetupErr(error) ? WK_SETUP : `<p class="error">${esc(errText(error))}</p>`; return; }
    WK.plans = plans;
    const toReview = plans.filter(p => p.status === 'submitted');
    if (owner) { const r = await sb.from('pt_requests').select('id, member_id, trainer_id, note, created_at, members(full_name, member_code, section, pt_trainer)').eq('status', 'requested').order('created_at'); WK.reqs = r.error ? [] : r.data; }
    wkBadge(owner ? toReview.length + (WK.reqs?.length || 0) : plans.filter(p => p.status === 'changes' && p.created_by === ME.user.id).length);
    const nRev = toReview.length + (owner ? WK.reqs?.length || 0 : 0);
    const tabs = [...(owner ? [['review', `To approve${nRev ? ` <b class="tab-n">${nRev}</b>` : ''}`]] : []),
      ['plans', owner ? 'All plans' : 'Plans'], ['home', 'Home programs'], ['members', 'PT members'], ['exercises', 'Exercises']];
    el.innerHTML = `
      <div class="wk-top">
        <div class="seg seg-scroll wk-tabs" role="tablist">${tabs.map(([k, l]) => `<button data-wt="${k}" aria-selected="${WK.tab === k}">${l}</button>`).join('')}</div>
        <button class="btn btn-primary" id="wk-new">+ New plan</button>
      </div>
      <div id="wk-body"></div>`;
    el.querySelectorAll('[data-wt]').forEach(b => b.addEventListener('click', () => { WK.tab = b.dataset.wt; route(true); }));
    $('wk-new').addEventListener('click', () => newPlanPicker());
    const body = $('wk-body');
    if (WK.tab === 'review') {
      body.innerHTML = '<div id="pt-req"></div><div id="wk-rev"></div>';
      drawPlanList($('wk-rev'), toReview, WK.reqs?.length ? 'No plans waiting.' : 'Nothing waiting for you. Plans trainers send appear here.');
      drawPtRequests($('pt-req'));
      homeToReview(body);
    }
    else if (WK.tab === 'plans') drawPlansTab(body, plans);
    else if (WK.tab === 'home') await drawHomePrograms(body);
    else if (WK.tab === 'members') await drawPtMembers(body);
    else await drawExercises(body);
  },
};

function wkBadge(n) {
  const a = document.querySelector('#nav [data-view="workouts"]'); if (!a) return;
  a.querySelector('.nav-badge')?.remove();
  if (n) a.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="${ME.role === 'owner' ? 'Plans to approve' : 'Plans sent back'}">${n}</span>`);
}
async function wkBadgeRefresh() {
  if (!['owner', 'trainer', 'manager'].includes(ME.role)) return;
  let q = sb.from('workout_plans').select('id', { count: 'exact', head: true });
  q = ME.role === 'owner' ? q.eq('status', 'submitted') : q.eq('status', 'changes').eq('created_by', ME.user.id);
  const [{ count, error }, r] = await Promise.all([q, ME.role === 'owner' ? sb.from('pt_requests').select('id', { count: 'exact', head: true }).eq('status', 'requested') : Promise.resolve({ count: 0 })]);
  if (!error) wkBadge((count || 0) + (r.error ? 0 : r.count || 0));
}

// Administrator: trainers asking for members
function drawPtRequests(box) {
  const list = WK.reqs || [];
  if (!list.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<section class="panel pt-reqs"><h2>Personal training requests <span class="muted">${list.length}</span></h2>
    <ul class="hr-list">${list.map(r => { const plan = (WK.plans || []).find(p => p.member_id === r.member_id && p.created_by === r.trainer_id && p.status !== 'archived'); return `<li>
      <span><b>${esc(r.members?.full_name || 'Member')}</b> <span class="muted small">${memCode(r.members?.member_code, r.member_id)} · ${SECTION_LABEL[r.members?.section] || ''}</span><br>
        <span class="small">${esc(realName(r.trainer_id) || 'Trainer')} asks${r.members?.pt_trainer && r.members.pt_trainer !== r.trainer_id ? ` <span class="muted">(now with ${esc(realName(r.members.pt_trainer))})</span>` : ''}${r.note ? ` · “${esc(r.note)}”` : ''}</span>
        ${plan ? `<br><span class="muted small">Plan: ${esc(plan.name)} · ${WK_STATUS[plan.status][0]}</span>` : ''}</span>
      <span class="muted small">${notifAgoSafe(r.created_at)}</span>
      <span class="btn-row">${plan ? `<button class="btn btn-ghost sm" data-plan="${plan.id}">Plan</button>` : ''}<button class="btn btn-ghost sm danger" data-ptr="${r.id}:0">Decline</button><button class="btn btn-primary sm" data-ptr="${r.id}:1">Approve</button></span>
    </li>`; }).join('')}</ul>
    <p class="muted small">Approving puts the member on personal training with that trainer. Approving their plan does this too.</p></section>`;
  box.querySelectorAll('[data-plan]').forEach(b => b.addEventListener('click', () => openPlan(b.dataset.plan)));
  box.querySelectorAll('[data-ptr]').forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const [id, ok] = b.dataset.ptr.split(':');
    let note = null;
    if (ok === '0') { note = prompt('Reason (optional, the trainer sees it):') ; if (note === null) return; }
    const { error } = await sb.rpc('pt_decide', { p_id: id, p_approve: ok === '1', p_note: note || null });
    if (error) return toast(errText(error), 'bad');
    toast(ok === '1' ? 'Personal training approved' : 'Request declined', ok === '1' ? 'good' : ''); route(true);
  })));
}

function drawPlansTab(body, plans) {
  const F = [['all', 'All'], ['draft', 'Drafts'], ['submitted', 'Waiting'], ['changes', 'Sent back'], ['approved', 'Approved'], ['archived', 'Old versions']];
  const list = plans.filter(p => (WK.status === 'all' ? p.status !== 'archived' : p.status === WK.status)
    && (!WK.q || (p.members?.full_name || '').toLowerCase().includes(WK.q) || (p.name || '').toLowerCase().includes(WK.q)));
  body.innerHTML = `
    <div class="wk-filters">
      <input type="search" id="wk-q" placeholder="Search member or plan" value="${esc(WK.q)}">
      <div class="chips">${F.map(([k, l]) => `<button class="chip ${WK.status === k ? 'on' : ''}" data-ws="${k}">${l} <b>${k === "all" ? plans.filter(p => p.status !== "archived").length : plans.filter(p => p.status === k).length}</b></button>`).join('')}</div>
    </div>
    <div id="wk-list"></div>`;
  body.querySelectorAll('[data-ws]').forEach(b => b.addEventListener('click', () => { WK.status = b.dataset.ws; drawPlansTab(body, plans); }));
  $('wk-q').addEventListener('input', debounce(e => { WK.q = e.target.value.trim().toLowerCase(); drawPlansTab(body, plans); $('wk-q').focus(); const v = $('wk-q').value; $('wk-q').setSelectionRange(v.length, v.length); }, 250));
  drawPlanList($('wk-list'), list, plans.length ? 'No plans match.' : 'No plans yet. Tap “New plan” to make the first one.');
}

function drawPlanList(box, list, empty) {
  if (!list.length) { box.innerHTML = `<div class="empty-big"><strong>${empty}</strong></div>`; return; }
  box.innerHTML = `<div class="wk-list">${list.map(p => `
    <button class="wk-card" data-plan="${p.id}">
      <span class="wk-av sec-${p.members?.section || 'gents'}">${esc(initials(p.members?.full_name || '?'))}</span>
      <span class="wk-main"><strong>${esc(p.members?.full_name || 'Member')}</strong>
        <span class="muted small">${esc(p.name)}${p.version > 1 ? ` · v${p.version}` : ''}${p.goal ? ' · ' + esc(p.goal) : ''}</span>
        <span class="muted small">${p.status === 'submitted' ? 'Sent ' + notifAgoSafe(p.submitted_at) : 'Updated ' + notifAgoSafe(p.updated_at)} · by ${esc(nameOf(p.created_by))}</span>
        ${p.status === 'changes' && p.review_note ? `<span class="wk-note small">“${esc(p.review_note)}”</span>` : ''}</span>
      <span class="${WK_STATUS[p.status]?.[1] || 'pill'}">${WK_STATUS[p.status]?.[0] || p.status}</span>
    </button>`).join('')}</div>`;
  box.querySelectorAll('[data-plan]').forEach(b => b.addEventListener('click', () => openPlan(b.dataset.plan)));
}
const notifAgoSafe = ts => ts ? (typeof notifAgo === 'function' ? notifAgo(ts) : fmtDay(ts.slice(0, 10))) : '';

function openPlan(id) { WK.editing = id; if (currentView !== 'workouts') location.hash = '#workouts'; else route(true); }

/* ---------------- PT members ---------------- */
async function ptMembers() {
  const { data, error } = await sb.from('members').select('id, full_name, member_code, section, phone, pt_active, pt_trainer, app_access, active')
    .eq('pt_active', true).eq('active', true).order('full_name');
  if (error) throw error;
  const mine = ME.role === 'trainer' && mySec() ? data.filter(m => m.section === mySec() || m.pt_trainer === ME.user.id) : data;
  return mine;
}
async function drawPtMembers(body) {
  let list;
  try { list = await ptMembers(); } catch (e) { body.innerHTML = isWkSetupErr(e) ? WK_SETUP : `<p class="error">${esc(errText(e))}</p>`; return; }
  const owner = ME.role === 'owner';
  const latest = id => (WK.plans || []).filter(p => p.member_id === id && p.status !== 'archived')[0];
  body.innerHTML = `
    <p class="muted">${owner ? 'Members with personal training. Switch it on for a member here or from their page in Members; you also choose their trainer and what they can see in their login.'
      : 'Members the medical supervisor has put on personal training. Make a plan and send it for approval.'}</p>
    ${owner ? '<div class="btn-row" style="margin-bottom:.8rem"><button class="btn btn-ghost" id="pt-add">+ Add a member to personal training</button></div>' : ''}
    ${list.length ? `<div class="wk-list">${list.map(m => { const p = latest(m.id); return `
      <div class="wk-card as-div">
        <span class="wk-av sec-${m.section || 'gents'}">${esc(initials(m.full_name))}</span>
        <span class="wk-main"><strong>${esc(m.full_name)}</strong>
          <span class="muted small">${memCode(m.member_code, m.id)} · ${SECTION_LABEL[m.section] || ''}${m.pt_trainer ? ' · trainer ' + esc(nameOf(m.pt_trainer)) : ''}</span>
          <span class="muted small">${p ? `${esc(p.name)} · <span class="${WK_STATUS[p.status][1]} tiny">${WK_STATUS[p.status][0]}</span>` : 'No plan yet'}</span></span>
        <span class="btn-row">
          ${p ? `<button class="btn btn-ghost sm" data-plan="${p.id}">Open plan</button>` : `<button class="btn btn-primary sm" data-newfor="${m.id}">New plan</button>`}
          ${owner ? `<button class="btn btn-ghost sm" data-pt="${m.id}">Settings</button>` : ''}
        </span>
      </div>`; }).join('')}</div>` : `<div class="empty-big"><strong>No members on personal training yet</strong>${owner ? '' : '<span class="muted">The medical supervisor switches it on for a member.</span>'}</div>`}`;
  body.querySelectorAll('[data-plan]').forEach(b => b.addEventListener('click', () => openPlan(b.dataset.plan)));
  body.querySelectorAll('[data-newfor]').forEach(b => b.addEventListener('click', () => { const m = list.find(x => x.id === b.dataset.newfor); templatePicker(m); }));
  body.querySelectorAll('[data-pt]').forEach(b => b.addEventListener('click', () => openPtSettings(list.find(x => x.id === b.dataset.pt), () => route(true))));
  $('pt-add')?.addEventListener('click', () => memberSearch('Add to personal training', m => openPtSettings(m, () => route(true), true)));
}

// Search any member (administrator: to switch PT on; everyone: to start a plan)
function memberSearch(title, pick, onlyPt = false) {
  const body = openModal({ title, body: `
    <input type="search" id="ms-q" placeholder="Type a name, phone or member no." autocomplete="off">
    <div id="ms-list" class="ms-list"><p class="muted small">Start typing…</p></div>` });
  const run = debounce(async () => {
    const q = $('ms-q').value.trim(); const box = $('ms-list');
    if (q.length < 2) { box.innerHTML = '<p class="muted small">Start typing…</p>'; return; }
    let r = sb.from('members').select('id, full_name, member_code, section, phone, pt_active, pt_trainer, app_access').eq('active', true)
      .or(`full_name.ilike.%${q.replace(/[%,()]/g, '')}%,phone.ilike.%${q.replace(/[%,()]/g, '')}%,member_code.ilike.%${q.replace(/[%,()]/g, '')}%`).order('full_name').limit(20);
    if (onlyPt) r = r.eq('pt_active', true);
    if (ME.role === 'trainer' && mySec()) r = r.eq('section', mySec());
    const { data, error } = await r;
    if (error) { box.innerHTML = `<p class="error">${esc(errText(error))}</p>`; return; }
    box.innerHTML = data.length ? data.map(m => `<button class="ms-item" data-m="${m.id}"><span class="sec-dot sec-${m.section}"></span><b>${esc(m.full_name)}</b> <span class="muted small">${esc(m.member_code || '')}${m.pt_active ? ' · PT' : ''}</span></button>`).join('')
      : `<p class="muted small">No ${onlyPt ? 'personal-training ' : ''}member found.${onlyPt && ME.role !== 'owner' ? ' Ask the medical supervisor to switch personal training on for them.' : ''}</p>`;
    box.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => pick(data.find(x => x.id === b.dataset.m))));
  }, 250);
  $('ms-q').addEventListener('input', run);
}

async function trainersFor(section) {
  const { data } = await sb.from('staff').select('id, full_name, role, section, active').eq('active', true).in('role', ['trainer', 'owner', 'manager']).order('full_name');
  return (data || []).filter(s => s.role !== 'trainer' || !s.section || !section || s.section === section);
}
// Administrator: personal training on/off, trainer, and what the member sees in their login
async function openPtSettings(m, done, fresh = false) {
  if (ME.role !== 'owner') return toast('Only the medical supervisor switches personal training on.', 'bad');
  const trainers = await trainersFor(m.section);
  const acc = m.app_access || {};
  const on = fresh ? true : !!m.pt_active;
  const body = openModal({ title: `Personal training · ${esc(m.full_name)}`, body: `
    <form id="pt-form" class="form" novalidate>
      <label class="switch"><input type="checkbox" name="pt" ${on ? 'checked' : ''}><span class="track"></span>
        <span><strong>Personal training</strong><br><span class="muted small">Trainers can make workout plans for this member (you approve them).</span></span></label>
      <label>Trainer <span class="muted small">(only this trainer sees the member)</span><select name="trainer"><option value="">No trainer yet</option>
        ${trainers.map((t, i) => `<option value="${t.id}" ${t.id === m.pt_trainer || (!m.pt_trainer && fresh && t.role === 'trainer' && !trainers.slice(0, i).some(x => x.role === 'trainer')) ? 'selected' : ''}>${esc(t.full_name)} (${ROLE_LABELS[t.role]}${t.section ? ' · ' + SECTION_LABEL[t.section] : ''})</option>`).join('')}</select></label>
      <fieldset class="pt-access"><legend>The member can see in their login</legend>
        ${WK_ACCESS.map(([k, l]) => `<label class="check"><input type="checkbox" name="acc_${k}" ${acc[k] ?? (fresh && k === 'workout') ? 'checked' : ''}> ${l}</label>`).join('')}
        <p class="muted small">Only approved plans are ever shown. Member logins come in a later step; these switches are kept ready.</p>
      </fieldset>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="pt-save">Save</button></div>
    </form>` });
  body.querySelector('#pt-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target.elements;
    const upd = { pt_active: f.pt.checked, pt_trainer: f.trainer.value || null, app_access: Object.fromEntries(WK_ACCESS.map(([k]) => [k, f['acc_' + k].checked])) };
    await busy($('pt-save'), 'Saving…', async () => {
      const { error } = await sb.from('members').update(upd).eq('id', m.id);
      if (error) return toast(isWkSetupErr(error) ? 'Run 027_workout_plans.sql in Supabase first.' : errText(error), 'bad');
      Object.assign(m, upd); closeModal();
      toast(upd.pt_active ? `Personal training on for ${m.full_name}` : `Personal training off for ${m.full_name}`, 'good');
      done?.(m);
    });
  });
}

/* ---------------- new plan ---------------- */
function newPlanPicker() {
  memberSearch('New plan · pick the member', m => templatePicker(m), ME.role !== 'owner');
}
async function templatePicker(m) {
  if (!m.pt_active && ME.role !== 'owner') return toast('Personal training isn’t switched on for this member. Ask the medical supervisor.', 'bad');
  const ex = await loadExercises().catch(() => []), hasHome = ex.some(x => x.name === 'Bodyweight squat');   // 102
  const TPL = WK_TEMPLATES.filter(t => !t.home || hasHome).sort((a, b) => m.is_online ? !!b.home - !!a.home : 0);
  const body = openModal({ wide: true, title: `New plan · ${esc(m.full_name)}`, body: `
    <form id="tp-form" class="form" novalidate>
      ${!m.pt_active ? '<p class="hint small">Personal training is off for this member. Making a plan switches it on.</p>' : ''}
      <div class="grid2">
        <div><span class="lbl">Level</span><div class="seg tp-level">${WK_LEVELS.map((l, i) => `<label><input type="radio" name="level" value="${l}" ${i === 0 ? 'checked' : ''}><span>${titleCase(l)}</span></label>`).join('')}</div></div>
        <label>Goal<select name="goal">${WK_GOALS.map(g => `<option>${g}</option>`).join('')}</select></label>
      </div>
      <span class="lbl">Start from</span>
      <div class="tp-grid">
        ${TPL.map((t, i) => `<label class="tp-card"><input type="radio" name="tpl" value="${t.id}" ${i === 0 ? 'checked' : ''}>
          <span><strong>${t.name}</strong><span class="muted small">${t.perWeek} days a week · ${t.days.length} workout${t.days.length > 1 ? 's' : ''}</span><span class="muted small">${t.days.map(d => d[0]).join(' · ')}</span></span></label>`).join('')}
        <label class="tp-card"><input type="radio" name="tpl" value="blank"><span><strong>Blank plan</strong><span class="muted small">Build it yourself</span></span></label>
      </div>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="tp-go">Create draft</button></div>
    </form>` });
  const f = body.querySelector('#tp-form');
  f.querySelectorAll('[name=tpl]').forEach(r => r.addEventListener('change', () => { const t = WK_TEMPLATES.find(x => x.id === r.value); if (t) f.goal.value = t.goal; }));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('tp-go'), 'Creating…', async () => {
      if (!m.pt_active && ME.role === 'owner') {
        const { error } = await sb.from('members').update({ pt_active: true, app_access: { ...(m.app_access || {}), workout: true } }).eq('id', m.id);
        if (error) return toast(isWkSetupErr(error) ? 'Run 027_workout_plans.sql in Supabase first.' : errText(error), 'bad');
      }
      const id = await createFromTemplate(m, f.tpl.value, f.level.value, f.goal.value);
      if (id) { closeModal(); openPlan(id); }
    });
  });
}
async function loadExercises() {
  if (WK.ex) return WK.ex;
  const { data, error } = await sb.from('exercises').select('id, gym_id, name, muscle_group, equipment, category, level, tags, active').order('name');
  if (error) throw error;
  WK.ex = data.filter(x => x.active !== false);
  return WK.ex;
}
async function createFromTemplate(m, tplId, level, goal) {
  const ex = await loadExercises();
  const t = WK_TEMPLATES.find(x => x.id === tplId);
  const byName = n => ex.find(x => x.name.toLowerCase() === n.toLowerCase());
  const [rpe, extra] = WK_EFFORT[level] || WK_EFFORT.beginner;
  const days = t ? t.days.slice(0, 7) : [['Day 1', []]];
  const row = { member_id: m.id, name: t ? t.name : 'Workout plan', goal, level, split: t?.split || null, days_per_week: t?.perWeek || 3, weeks: 8,
    day_names: days.map(d => d[0]), notes: t?.note || null, start_date: todayISO(), trainer_id: m.pt_trainer || (ME.role === 'trainer' ? ME.user.id : null), active: false };
  if (ME.role === 'trainer') row.trainer_id = ME.user.id;
  const { data: plan, error } = await sb.from('workout_plans').insert(row).select().single();
  if (error) { toast(isWkSetupErr(error) ? 'Run 027_workout_plans.sql in Supabase first.' : /row-level|policy/i.test(error.message) ? 'You can only make plans for personal-training members of your section.' : errText(error), 'bad'); return null; }
  const items = [];
  days.forEach(([, list], di) => list.forEach(([n, sets, reps, rest], i) => {
    const x = byName(n); if (!x) return;
    const isMain = i < 2 && x.category === 'strength';
    items.push({ plan_id: plan.id, day_number: di + 1, exercise_id: x.id, sets: Math.max(1, sets + (isMain ? extra : 0) - (level === 'beginner' && sets > 3 ? 1 : 0)), reps: String(reps),
      rpe: x.category === 'cardio' ? null : rpe, rest_seconds: rest || null, sort_order: i });
  }));
  if (items.length) {
    const { error: e2 } = await sb.from('workout_plan_items').insert(items);
    if (e2) toast(errText(e2), 'bad');
  }
  return plan.id;
}

/* ---------------- the plan (editor / review / view) ---------------- */
async function drawPlanEditor(el, id) {
  const [{ data: p, error }, { data: items }] = await Promise.all([
    sb.from('workout_plans').select('*, members(full_name, member_code, section, phone, date_of_birth, pt_trainer)').eq('id', id).maybeSingle(),
    sb.from('workout_plan_items').select('*').eq('plan_id', id).order('day_number').order('sort_order'),
  ]);
  if (error || !p) { WK.editing = null; el.innerHTML = error && isWkSetupErr(error) ? WK_SETUP : '<div class="empty-big"><strong>Plan not found</strong></div>'; return; }
  await Promise.all([loadExercises(), staffNames().catch(() => {})]);
  const owner = ME.role === 'owner';
  if (ME.role === 'trainer' && p.status === 'submitted') {
    el.innerHTML = `<div class="wk-ed"><div class="wk-ed-head"><button class="btn btn-ghost sm" id="wk-back">← Plans</button>
        <div class="wk-ed-title"><h2>${esc(p.members?.full_name || 'Member')} <span class="pill pill-yellow">Waiting for approval</span></h2>
        <span class="muted small">${esc(p.name)} · version ${p.version} · sent ${p.submitted_at ? fmtDay(p.submitted_at.slice(0, 10)) : ''}</span></div></div>
      <div class="panel narrow wk-locked"><h2>With the medical supervisor</h2><p class="muted">You can see this plan again once it’s approved, or if it’s sent back to you for changes.</p></div></div>`;
    $('wk-back').addEventListener('click', () => { WK.editing = null; route(true); });
    return;
  }
  const editable = ['draft', 'changes'].includes(p.status) || (owner && p.status === 'submitted');
  const S = { p, days: (p.day_names?.length ? p.day_names : ['Day 1']).map((n, i) => ({ name: n, items: (items || []).filter(x => x.day_number === i + 1) })), day: 0, dirty: false };
  if (!S.days.length) S.days = [{ name: 'Day 1', items: [] }];
  // items on days beyond the names list
  (items || []).filter(x => x.day_number > S.days.length).forEach(x => { while (S.days.length < x.day_number) S.days.push({ name: 'Day ' + (S.days.length + 1), items: [] }); S.days[x.day_number - 1].items.push(x); });
  WK.S = S;
  const exName = eid => WK.ex.find(x => x.id === eid)?.name || 'Exercise';
  const st = WK_STATUS[p.status] || ['', 'pill'];
  const approvedTag = p.status === 'approved' ? `<p class="wk-signed">✓ Reviewed and approved by <b>${esc(realName(p.reviewed_by) || 'the medical supervisor')}</b> (medical supervisor)${p.reviewed_at ? ', ' + fmtDay(p.reviewed_at.slice(0, 10)) : ''}</p>` : '';
  el.innerHTML = `
    <div class="wk-ed ${p.status === 'approved' ? '' : 'is-draft'}" data-status="${p.status}">
      <div class="wk-ed-head">
        <button class="btn btn-ghost sm" id="wk-back">← Plans</button>
        <div class="wk-ed-title"><h2>${esc(p.members?.full_name || 'Member')} <span class="${st[1]}">${st[0]}</span></h2>
          <span class="muted small">${memCode(p.members?.member_code, p.member_id)} · ${SECTION_LABEL[p.members?.section] || ''} · version ${p.version} · made by ${esc(nameOf(p.created_by))}</span></div>
      </div>
      ${p.status !== 'approved' ? `<div class="wk-draftbar">DRAFT · not approved · not to be shared with the member</div>` : approvedTag}
      ${p.review_note && p.status !== 'approved' ? `<div class="hint wk-review-note"><b>${p.status === 'changes' ? 'Sent back' : 'Note'} by ${esc(realName(p.reviewed_by) || 'the medical supervisor')}:</b> ${esc(p.review_note)}</div>` : ''}
      ${p.status === 'approved' && p.review_note ? `<div class="hint small"><b>Medical supervisor’s note:</b> ${esc(p.review_note)}</div>` : ''}
      <section class="panel wk-meta">
        ${editable ? `
        <div class="grid3">
          <label>Plan name<input name="name" value="${esc(p.name)}" maxlength="80"></label>
          <label>Goal<select name="goal">${WK_GOALS.map(g => `<option ${g === p.goal ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
          <label>Level<select name="level">${WK_LEVELS.map(l => `<option value="${l}" ${l === p.level ? 'selected' : ''}>${titleCase(l)}</option>`).join('')}</select></label>
          <label>Days a week<input name="per" type="number" min="1" max="7" value="${p.days_per_week || S.days.length}"></label>
          <label>Weeks<input name="weeks" type="number" min="1" max="52" value="${p.weeks || 8}"></label>
          <label>Start<input name="start" type="date" value="${p.start_date || todayISO()}"></label>
        </div>
        <label>Precautions / medical notes <span class="muted small">(what to avoid, pain, BP …)</span><textarea name="prec" rows="2">${esc(p.precautions || '')}</textarea></label>
        <label>Notes for the member<textarea name="notes" rows="2">${esc(p.notes || '')}</textarea></label>`
        : `<div class="wk-facts">
            <div><span>Plan</span><b>${esc(p.name)}</b></div><div><span>Goal</span><b>${esc(p.goal || '–')}</b></div><div><span>Level</span><b>${esc(titleCase(p.level || '–'))}</b></div>
            <div><span>Days a week</span><b>${p.days_per_week || S.days.length}</b></div><div><span>Weeks</span><b>${p.weeks || '–'}</b></div><div><span>Start</span><b>${p.start_date ? fmtDay(p.start_date) : '–'}</b></div>
          </div>
          ${p.precautions ? `<div class="wk-prec"><b>Precautions:</b> ${esc(p.precautions)}</div>` : ''}
          ${p.notes ? `<p class="muted">${esc(p.notes)}</p>` : ''}`}
      </section>
      <div class="wk-days" id="wk-days"></div>
      <div class="wk-actions" id="wk-actions"></div>
    </div>`;
  $('wk-back').addEventListener('click', () => { if (S.dirty && !confirm('Leave without saving the changes?')) return; WK.editing = null; route(true); });
  if (editable) el.querySelectorAll('.wk-meta input, .wk-meta select, .wk-meta textarea').forEach(i => i.addEventListener('input', () => { S.dirty = true; }));
  drawDays(editable, exName);
  drawPlanActions(p, editable);
  document.body.classList.toggle('wk-printing-draft', p.status !== 'approved');
  wkBadgeRefresh().catch(() => {});
}

function drawDays(editable, exName) {
  const S = WK.S, box = $('wk-days');
  const d = S.days[S.day] || S.days[0];
  box.innerHTML = `
    <div class="wk-daytabs">${S.days.map((x, i) => `<button class="wk-daytab ${i === S.day ? 'on' : ''}" data-day="${i}"><small>Day ${i + 1}</small>${esc(x.name || 'Day ' + (i + 1))}<span class="muted small">${x.items.length} ex.</span></button>`).join('')}
      ${editable && S.days.length < 7 ? '<button class="wk-daytab add" id="wk-addday">+ Day</button>' : ''}</div>
    <section class="panel wk-day">
      ${editable ? `<div class="wk-day-head"><label>Workout name<input id="wk-dayname" value="${esc(d.name)}" maxlength="40"></label>
        ${S.days.length > 1 ? '<button class="btn btn-ghost sm danger" id="wk-delday">Remove this day</button>' : ''}</div>` : `<h3>${esc(d.name)}</h3>`}
      ${d.items.length ? `<div class="wk-table">
        <div class="wk-row wk-hrow"><span>#</span><span>Exercise</span><span>Sets</span><span>Reps</span><span>RPE</span><span>Rest</span><span>Tempo</span><span>Note</span>${editable ? '<span></span>' : ''}</div>
        ${d.items.map((it, i) => editable ? `
        <div class="wk-row" data-i="${i}">
          <span class="wk-n">${i + 1}</span>
          <span class="wk-ex"><input list="wk-exlist" data-f="ex" value="${esc(exName(it.exercise_id))}" aria-label="Exercise"></span>
          <span data-l="Sets"><input data-f="sets" type="number" min="1" max="20" value="${it.sets ?? ''}" aria-label="Sets" inputmode="numeric"></span>
          <span data-l="Reps"><input data-f="reps" value="${esc(it.reps || '')}" aria-label="Reps" maxlength="20"></span>
          <span data-l="RPE"><input data-f="rpe" value="${esc(it.rpe || '')}" aria-label="RPE" maxlength="8"></span>
          <span data-l="Rest (s)"><input data-f="rest" type="number" min="0" step="15" value="${it.rest_seconds ?? ''}" aria-label="Rest seconds" inputmode="numeric"></span>
          <span data-l="Tempo"><input data-f="tempo" value="${esc(it.tempo || '')}" aria-label="Tempo" maxlength="12" placeholder="–"></span>
          <span class="wk-note-in"><input data-f="notes" value="${esc(it.notes || '')}" aria-label="Note" maxlength="120" placeholder="Note (optional)"></span>
          <span class="wk-row-btns"><button class="icon-btn sm" data-mv="-1" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="icon-btn sm" data-mv="1" aria-label="Move down" ${i === d.items.length - 1 ? 'disabled' : ''}>↓</button><button class="icon-btn sm danger" data-del aria-label="Remove">✕</button></span>
        </div>` : `
        <div class="wk-row ro">
          <span class="wk-n">${i + 1}</span><span class="wk-ex"><b>${esc(exName(it.exercise_id))}</b></span>
          <span data-l="Sets">${it.sets ?? '–'}</span><span data-l="Reps">${esc(it.reps || '–')}</span><span data-l="RPE">${esc(it.rpe || '–')}</span>
          <span data-l="Rest">${it.rest_seconds != null ? restText(it.rest_seconds) : '–'}</span><span data-l="Tempo">${esc(it.tempo || '–')}</span><span class="wk-note-in">${esc(it.notes || '')}</span>
        </div>`).join('')}
      </div>` : '<p class="empty">No exercises on this day yet.</p>'}
      ${editable ? `<div class="wk-add"><input list="wk-exlist" id="wk-addex" placeholder="Add an exercise: type to search (e.g. squat, row, plank)" autocomplete="off"><button class="btn btn-ghost" id="wk-addbtn">Add</button></div>
        <datalist id="wk-exlist">${WK.ex.map(x => `<option value="${esc(x.name)}">${esc(x.muscle_group || '')} · ${esc(x.equipment || '')}</option>`).join('')}</datalist>` : ''}
    </section>`;
  box.querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => { readDay(editable); S.day = Number(b.dataset.day); drawDays(editable, exName); }));
  if (!editable) return;
  $('wk-addday')?.addEventListener('click', () => { readDay(true); S.days.push({ name: 'Day ' + (S.days.length + 1), items: [] }); S.day = S.days.length - 1; S.dirty = true; drawDays(true, exName); });
  $('wk-delday')?.addEventListener('click', e => { if (d.items.length && !confirmInline(e.currentTarget, 'Remove day?')) return; S.days.splice(S.day, 1); S.day = Math.max(0, S.day - 1); S.dirty = true; drawDays(true, exName); });
  $('wk-dayname').addEventListener('input', e => { d.name = e.target.value; S.dirty = true; box.querySelector(`.wk-daytab[data-day="${S.day}"]`).childNodes[1].textContent = e.target.value || 'Day ' + (S.day + 1); });
  box.querySelectorAll('.wk-row[data-i] input').forEach(i => i.addEventListener('input', () => { S.dirty = true; }));
  box.querySelectorAll('.wk-row[data-i]').forEach(r => {
    const i = Number(r.dataset.i);
    r.querySelectorAll('[data-mv]').forEach(b => b.addEventListener('click', () => { readDay(true); const j = i + Number(b.dataset.mv); [d.items[i], d.items[j]] = [d.items[j], d.items[i]]; S.dirty = true; drawDays(true, exName); }));
    r.querySelector('[data-del]').addEventListener('click', () => { readDay(true); d.items.splice(i, 1); S.dirty = true; drawDays(true, exName); });
  });
  const add = () => {
    const v = $('wk-addex').value.trim(); if (!v) return;
    const x = WK.ex.find(e => e.name.toLowerCase() === v.toLowerCase()) || WK.ex.find(e => e.name.toLowerCase().includes(v.toLowerCase()));
    if (!x) return toast('Not in the exercise list. Add it in Exercises first.', 'bad');
    readDay(true);
    const lvl = $('content').querySelector('[name=level]')?.value || WK.S.p.level || 'beginner';
    d.items.push({ exercise_id: x.id, sets: 3, reps: x.category === 'cardio' ? '10 min' : x.category === 'core' && /plank|carry|hold/i.test(x.name) ? '30 s' : '10-12', rpe: x.category === 'cardio' ? null : (WK_EFFORT[lvl] || WK_EFFORT.beginner)[0], rest_seconds: x.category === 'cardio' ? null : 90 });
    S.dirty = true; drawDays(true, exName);
    setTimeout(() => $('wk-addex')?.focus(), 30);
  };
  $('wk-addbtn').addEventListener('click', add);
  $('wk-addex').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  $('wk-addex').addEventListener('change', () => { if (WK.ex.some(e => e.name === $('wk-addex').value)) add(); });
}
const restText = s => s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} s`;

// Read the visible day's rows back into the state
function readDay(editable) {
  if (!editable) return;
  const S = WK.S, d = S.days[S.day]; if (!d) return;
  document.querySelectorAll('#wk-days .wk-row[data-i]').forEach(r => {
    const it = d.items[Number(r.dataset.i)]; if (!it) return;
    const g = f => r.querySelector(`[data-f="${f}"]`)?.value.trim();
    const x = WK.ex.find(e => e.name.toLowerCase() === (g('ex') || '').toLowerCase());
    if (x) it.exercise_id = x.id;
    it.sets = g('sets') ? Number(g('sets')) : null; it.reps = g('reps') || null; it.rpe = g('rpe') || null;
    it.rest_seconds = g('rest') !== '' && g('rest') != null ? Number(g('rest')) : null; it.tempo = g('tempo') || null; it.notes = g('notes') || null;
  });
  const n = $('wk-dayname'); if (n) d.name = n.value.trim() || 'Day ' + (S.day + 1);
}

async function savePlan() {
  const S = WK.S, p = S.p; readDay(true);
  const m = $('content').querySelector('.wk-meta');
  const v = k => m.querySelector(`[name=${k}]`)?.value;
  const bad = S.days.flatMap(d => d.items).find(it => !WK.ex.some(e => e.id === it.exercise_id));
  if (bad) { toast('One exercise isn’t in the list. Pick it from the suggestions.', 'bad'); return false; }
  const upd = { name: (v('name') || '').trim() || 'Workout plan', goal: v('goal'), level: v('level'), days_per_week: Number(v('per')) || S.days.length, weeks: Number(v('weeks')) || null,
    start_date: v('start') || todayISO(), precautions: (v('prec') || '').trim() || null, notes: (v('notes') || '').trim() || null, day_names: S.days.map((d, i) => d.name || 'Day ' + (i + 1)) };
  const { error } = await sb.from('workout_plans').update(upd).eq('id', p.id);
  if (error) { toast(errText(error), 'bad'); return false; }
  const { error: e1 } = await sb.from('workout_plan_items').delete().eq('plan_id', p.id);
  if (e1) { toast(errText(e1), 'bad'); return false; }
  const rows = S.days.flatMap((d, di) => d.items.map((it, i) => ({ plan_id: p.id, day_number: di + 1, exercise_id: it.exercise_id, sets: it.sets || null, reps: it.reps || null,
    rpe: it.rpe || null, rest_seconds: it.rest_seconds ?? null, tempo: it.tempo || null, notes: it.notes || null, sort_order: i })));
  if (rows.length) { const { error: e2 } = await sb.from('workout_plan_items').insert(rows); if (e2) { toast(errText(e2), 'bad'); return false; } }
  Object.assign(p, upd); S.dirty = false;
  return true;
}

function drawPlanActions(p, editable) {
  const owner = ME.role === 'owner', box = $('wk-actions');
  const mine = p.created_by === ME.user.id;
  const btns = [];
  if (editable) btns.push('<button class="btn btn-ghost" id="wa-save">Save draft</button>');
  if (['draft', 'changes'].includes(p.status) && !owner) btns.push('<button class="btn btn-primary" id="wa-send">Send for approval</button>');
  if (owner && ['draft', 'changes', 'submitted'].includes(p.status)) {
    if (p.status === 'submitted') btns.push('<button class="btn btn-ghost danger" id="wa-return">Send back</button>');
    btns.push('<button class="btn btn-primary" id="wa-approve">Approve</button>');
  }
  if (p.status === 'approved') btns.push('<button class="btn btn-primary" id="wa-pdf">Download / print PDF</button>', p.members?.phone ? '<button class="btn btn-ghost wa" id="wa-wa">WhatsApp</button>' : '', '<button class="btn btn-ghost" id="wa-ver">Make changes (new version)</button>');
  if ((owner || mine) && ['draft', 'changes'].includes(p.status)) btns.push('<button class="btn btn-ghost danger" id="wa-del">Delete draft</button>');
  box.innerHTML = `${p.status === 'submitted' && !owner ? '<p class="muted small">Waiting for the medical supervisor.</p>' : ''}
    ${['draft', 'changes'].includes(p.status) && !owner ? '<p class="muted small">Drafts can’t be printed, downloaded or shared. Send it for approval; once approved you can give it to the member.</p>' : ''}
    <div class="btn-row wrap end">${btns.join('')}</div>`;
  $('wa-save')?.addEventListener('click', e => busy(e.currentTarget, 'Saving…', async () => { if (await savePlan()) toast('Draft saved', 'good'); }));
  $('wa-send')?.addEventListener('click', e => busy(e.currentTarget, 'Sending…', async () => {
    if (!(await savePlan())) return;
    if (!WK.S.days.some(d => d.items.length)) return toast('Add some exercises first.', 'bad');
    const { error } = await sb.from('workout_plans').update({ status: 'submitted' }).eq('id', p.id);
    if (error) return toast(errText(error), 'bad');
    toast('Sent to the medical supervisor for approval', 'good'); WK.editing = null; route(true);
  }));
  $('wa-back')?.addEventListener('click', e => busy(e.currentTarget, 'Taking back…', async () => {
    const { error } = await sb.from('workout_plans').update({ status: 'draft' }).eq('id', p.id);
    if (error) return toast(errText(error), 'bad');
    route(true);
  }));
  $('wa-approve')?.addEventListener('click', () => reviewForm(p, true));
  $('wa-return')?.addEventListener('click', () => reviewForm(p, false));
  $('wa-pdf')?.addEventListener('click', () => printPlan(p));
  $('wa-wa')?.addEventListener('click', () => sharePlanWa(p));
  $('wa-ver')?.addEventListener('click', e => busy(e.currentTarget, 'Opening…', async () => {
    const { data, error } = await sb.rpc('new_plan_version', { p_plan: p.id });
    if (error) return toast(errText(error), 'bad');
    toast('New version made. The member keeps the approved plan until you approve this one.', 'good');
    openPlan(data);
  }));
  $('wa-del')?.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Delete draft?')) return;
    const { error } = await sb.from('workout_plans').delete().eq('id', p.id);
    if (error) return toast(errText(error), 'bad');
    toast('Draft deleted'); WK.editing = null; route(true);
  });
}

function reviewForm(p, approve) {
  const body = openModal({ title: approve ? 'Approve plan' : 'Send back to the trainer', body: `
    <form id="rv-form" class="form" novalidate>
      <p class="muted" style="margin-top:0">${esc(p.members?.full_name || '')} · ${esc(p.name)}${p.version > 1 ? ' · version ' + p.version : ''}</p>
      <label>${approve ? 'Note <span class="muted small">(optional, shown on the plan)</span>' : 'What needs changing *'}<textarea name="note" rows="3" maxlength="400" placeholder="${approve ? 'e.g. Keep RPE at 6 for the first two weeks' : 'e.g. Swap back squat for goblet squat (knee); add a warm-up'}"></textarea></label>
      ${approve ? `<p class="muted small">Approving locks the plan and replaces the member’s current plan. The trainer can then print or share it.${(WK.reqs || []).some(r => r.member_id === p.member_id && r.trainer_id === p.created_by) ? ` <b>It also puts ${esc(p.members?.full_name || 'the member')} on personal training with ${esc(realName(p.created_by) || 'the trainer')}.</b>` : ''}</p>` : ''}
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn ${approve ? 'btn-primary' : 'btn-ghost danger'}" id="rv-go">${approve ? 'Approve' : 'Send back'}</button></div>
    </form>` });
  body.querySelector('#rv-form').addEventListener('submit', async e => {
    e.preventDefault();
    const note = e.target.note.value.trim();
    if (!approve && !note) return toast('Write what needs changing', 'bad');
    await busy($('rv-go'), approve ? 'Approving…' : 'Sending…', async () => {
      if (WK.S?.dirty || ['draft', 'changes', 'submitted'].includes(p.status)) { if (!(await savePlan())) return; }
      const { error } = await sb.rpc('review_plan', { p_plan: p.id, p_approve: approve, p_note: note || null });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast(approve ? 'Plan approved' : 'Sent back to the trainer', 'good');
      route(true);
    });
  });
}

/* ---------------- approved plan: PDF and WhatsApp ---------------- */
// the look shared by the printed workout plan and the printed diet plan
const PRINT_CSS = `
    @page { size: A4; margin: 12mm 11mm 14mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font: 11.5px/1.45 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #15161a; margin: 0; background: #fff; }
    .wrap { max-width: 190mm; margin: 0 auto; padding: 4px 0 0; }
    .hero { position: relative; overflow: hidden; border-radius: 14px; background: #0d0d0f; color: #fff; padding: 18px 22px; display: flex; align-items: center; gap: 16px; }
    .hero::after { content: ''; position: absolute; right: -40px; top: 0; bottom: 0; width: 220px; background: repeating-linear-gradient(115deg, #ffd400 0 14px, transparent 14px 30px); opacity: .9; clip-path: polygon(30% 0, 100% 0, 100% 100%, 0 100%); }
    .logo { width: 64px; height: 64px; border-radius: 50%; object-fit: cover; border: 3px solid #ffd400; background: #000; flex: none; position: relative; z-index: 1; }
    .hero h1 { margin: 0; font-size: 24px; letter-spacing: .04em; text-transform: uppercase; } .hero h1 b { color: #ffd400; }
    .hero .sub { color: #c9c9cf; font-size: 12px; letter-spacing: .16em; text-transform: uppercase; margin-top: 2px; }
    .hero .who { position: relative; z-index: 1; margin-left: auto; text-align: right; background: rgba(13,13,15,.92); padding: 8px 12px; border-radius: 10px; }
    .hero .who b { display: block; font-size: 16px; } .hero .who span { color: #ffd400; font-weight: 700; font-size: 11px; letter-spacing: .08em; }
    .seal { position: absolute; z-index: 2; right: 170px; top: 50%; transform: translateY(-50%) rotate(-12deg); border: 2.5px solid #2fd27a; color: #2fd27a; border-radius: 10px; padding: 4px 10px; font-weight: 900; letter-spacing: .14em; font-size: 13px; text-align: center; line-height: 1.15; background: rgba(13,13,15,.85); }
    .seal small { display: block; font-size: 8.5px; letter-spacing: .06em; font-weight: 700; }
    .facts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0 10px; }
    .fact { border: 1px solid #e6e6ea; border-radius: 10px; padding: 7px 10px; background: #fafafb; } .fact span { display: block; font-size: 9.5px; text-transform: uppercase; letter-spacing: .08em; color: #7a7b83; } .fact b { font-size: 12.5px; }
    .fact.goal { background: #fff8d1; border-color: #f2d24a; }
    .week { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 12px; }
    .week span { border-radius: 99px; padding: 4px 11px; background: #15161a; color: #fff; font-weight: 700; font-size: 10.5px; } .week span i { font-style: normal; color: #ffd400; margin-right: 5px; }
    .box { border-radius: 10px; padding: 9px 12px; margin: 0 0 10px; }
    .prec { background: #fff4e0; border: 1.5px solid #f0a000; } .prec b:first-child { color: #b86e00; }
    .note { background: #f4f6ff; border: 1px solid #d5dbff; }
    .day { break-inside: avoid; page-break-inside: avoid; border: 1px solid #e3e3e8; border-radius: 12px; overflow: hidden; margin: 0 0 10px; }
    .day-h { display: flex; align-items: center; gap: 10px; background: #15161a; color: #fff; padding: 8px 12px; }
    .day-h .n { background: #ffd400; color: #15161a; font-weight: 900; border-radius: 8px; padding: 3px 9px; font-size: 12px; }
    .day-h b { font-size: 14px; letter-spacing: .02em; } .day-h .c { margin-left: auto; color: #b9bac1; font-size: 10.5px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th { background: #f3f3f5; color: #5d5e66; font-size: 9.5px; text-transform: uppercase; letter-spacing: .07em; text-align: left; padding: 6px 8px; }
    td { padding: 5px 8px; border-top: 1px solid #eeeef1; vertical-align: middle; }
    td.rs { white-space: nowrap; }
    tr:nth-child(even) td { background: #fbfbfc; }
    td.i { color: #9a9ba3; font-weight: 700; text-align: center; } td.ex b { display: block; font-size: 11.5px; line-height: 1.25; } td.ex small { color: #8a8b93; }
    td.sr { font-weight: 800; font-size: 13px; white-space: nowrap; } td.sr small { font-weight: 600; color: #8a8b93; font-size: 10px; }
    .rpe { display: inline-block; min-width: 34px; text-align: center; border-radius: 6px; padding: 2px 6px; font-weight: 800; font-size: 11px; background: #e8f7ee; color: #157a43; }
    .rpe.m { background: #fff3cc; color: #8a6100; } .rpe.h { background: #ffe1e1; color: #b42323; }
    td.log { border-left: 1px dashed #d4d4da; color: #c3c3c9; font-size: 9px; }
    .guide { display: grid; grid-template-columns: 1.4fr 1fr; gap: 10px; margin: 6px 0 12px; break-inside: avoid; }
    .guide .g { border: 1px solid #e6e6ea; border-radius: 10px; padding: 9px 12px; } .guide h4 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .08em; }
    .scale { display: grid; grid-template-columns: repeat(10, 1fr); gap: 2px; margin-bottom: 4px; } .scale i { height: 8px; border-radius: 2px; }
    .scale-l { display: flex; justify-content: space-between; font-size: 9.5px; color: #6c6d75; }
    .stop { color: #b42323; font-weight: 700; }
    .sign { display: grid; grid-template-columns: 1.25fr 1fr; gap: 14px; border-top: 3px solid #ffd400; padding-top: 10px; margin-top: 6px; }
    .sup b.nm { font-size: 14px; display: block; } .sup .tt { color: #b88a00; font-weight: 800; text-transform: uppercase; letter-spacing: .1em; font-size: 9.5px; display: block; margin-bottom: 3px; }
    .creds { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; } .creds span { border: 1px solid #e0e0e6; border-radius: 99px; padding: 2px 8px; font-size: 10px; font-weight: 600; background: #fafafb; }
    .clinic { font-size: 10.5px; color: #55565e; } .clinic b { color: #15161a; }
    .sigline { align-self: end; text-align: center; } .sigline .ln { border-bottom: 1.5px solid #15161a; min-height: 34px; margin-bottom: 4px; font-family: 'Brush Script MT', cursive; font-size: 22px; color: #1b3a8a; display: flex; align-items: flex-end; justify-content: center; }
    .sigline .ln { min-height: 24mm; }
    .sigline .ln img { flex: none; display: block; height: 22mm; width: auto; max-width: 68mm; object-fit: contain; margin-bottom: -2.5mm; image-rendering: -webkit-optimize-contrast; }
    .clogo { height: 44px; width: auto; flex: none; } .sup { display: flex; gap: 12px; align-items: flex-start; } .sup > div { min-width: 0; }
    .closing { break-inside: avoid; page-break-inside: avoid; }
    .consult { margin-top: 10px; display: flex; align-items: center; gap: 10px; border-radius: 10px; padding: 7px 12px; background: linear-gradient(90deg, #0d0d0f, #23242a); color: #fff; break-inside: avoid; }
    .consult .ic { flex: none; width: 26px; height: 26px; font-size: 14px !important; border-radius: 50%; background: #ffd400; color: #15161a; display: grid; place-items: center; font-size: 17px; font-weight: 900; }
    .consult b.ph { color: #ffd400; font-size: 14px; letter-spacing: .03em; white-space: nowrap; } .consult small { color: #b9bac1; display: block; }
    .sigline small { color: #6c6d75; }
    .foot { margin-top: 8px; display: flex; justify-content: space-between; gap: 10px; color: #8a8b93; font-size: 9.5px; border-top: 1px solid #eee; padding-top: 6px; }
    .small-note { color: #6c6d75; font-size: 10px; margin: 4px 0 10px; }
    .plusbox { display: flex; align-items: center; gap: 14px; border-radius: 12px; border: 2px solid #ffd400; background: #0d0d0f; color: #fff; padding: 10px 14px; margin: 8px 0 12px; break-inside: avoid; }
    .plusbox .w { flex: none; font-weight: 900; font-size: 13px; line-height: 1; text-transform: uppercase; } .plusbox .w b { display: block; font-size: 26px; color: #ffd400; margin-top: 2px; }
    .plusbox .t { flex: 1; font-size: 11px; line-height: 1.45; } .plusbox .t b { font-size: 13px; display: block; } .plusbox .t i { font-style: normal; color: #ffd400; font-weight: 800; white-space: nowrap; }
    .plusbox .q { flex: none; text-align: center; font-size: 8.5px; } .plusbox .q img { display: block; width: 62px; height: 62px; background: #fff; border-radius: 6px; padding: 3px; margin: 0 auto 2px; }
`;
// Urdu needs taller lines, no letter spacing and slightly bigger text
const PRINT_CSS_UR = `
    body { font-family: 'GG Urdu', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; } .hero .sub, .seal { letter-spacing: 0; text-transform: none; }
    .hero .sub { font-size: 14px; line-height: 2; } .seal { line-height: 1.9; padding: 0 12px 4px; } .seal small { letter-spacing: 0; line-height: 1.7; }
    .ur { font-size: 12.5px; line-height: 2.05; } .ur .fact { padding: 3px 10px 5px; } .ur .fact span { font-size: 10.5px; letter-spacing: 0; line-height: 1.8; } .ur .fact b { font-size: 13px; line-height: 1.9; }
    .ur .day-h { padding: 5px 12px 4px; } .ur .un { margin-left: .2em; } .ur .day-h b { font-size: 15px; letter-spacing: 0; } .ur .day-h .c { margin-left: 0; margin-right: auto; font-size: 11px; }
    .ur .box { padding: 4px 12px 7px; } .ur .small-note { font-size: 11px; line-height: 2.05; } .ur .plusbox { line-height: 2; } .ur .plusbox .t { font-size: 11.5px; line-height: 2.05; } .ur .plusbox .t b { font-size: 13.5px; } .ur .plusbox .q { font-size: 9px; }
    .urt { line-height: 2; } .sigline small { line-height: 2; }
`;
const printFact = (k, v) => `<div class="fact"><span>${k}</span><b>${v || '–'}</b></div>`;
// Giants Plus on the printed plan: how to log it and talk to the trainer in the app (nothing for members it is hidden from)
function printPlus(plus, kind, ur) {
  const g = ME.gymRow || {}; if (!plus || plus.blocked) return '';
  const keys = kind === 'diet' ? ['nutrition', 'diet'] : ['lifts'], extra = keys.some(k => plus[k]) || plus.coach; if (!extra) return '';
  const words = String(plus.name || 'Giants Plus').split(' '), big = words.pop(), price = Number(plus.price || 0);
  const url = typeof MEMBER_APP_URL === 'function' ? MEMBER_APP_URL() : '', what = kind === 'diet' ? 'Tick off each meal and see your calories and protein add up' : 'Log your weights for every set and watch your best lifts grow';
  const qr = window.GymQR && url ? `<div class="q"><img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(GymQR.svg(url, 'M'))}">${ur ? 'ممبر ایپ' : 'Member app'}</div>` : '';
  if (ur) return `<div class="plusbox"><div class="w" dir="ltr">${esc(words.join(' '))}<b>${esc(big)}+</b></div><div class="t"><b>${plus.on ? 'یہ پلان اپنی ایپ میں استعمال کریں' : 'یہ پلان اپنی ایپ میں فالو کریں'}</b>ہر کھانے پر نشان لگائیں اور اپنی کیلوریز اور پروٹین دیکھیں۔ ${plus.coach ? 'کسی بھی وقت اپنے ٹرینر سے میسج پر پوچھیں۔ ' : ''}
    ${plus.on ? '' : `${price ? `<i>${price.toLocaleString('en-US')} روپے ماہانہ۔</i> ` : ''}ممبر ایپ میں یا ریسپشن پر سبسکرائب کریں۔`}</div>${qr}</div>`;
  return `<div class="plusbox"><div class="w">${esc(words.join(' '))}<b>${esc(big)}+</b></div><div class="t"><b>${plus.on ? 'Use this plan in your app' : 'Follow this plan in your app'}</b>${what}. ${plus.coach ? 'Ask your trainer about it by message, any time. ' : ''}
    ${plus.on ? '' : `<i>${price ? `${money(price)} a month. ` : ''}</i>Subscribe in the member app or at reception.`}</div>${qr}</div>`;
}
// p: the plan row; o: { title, sub, css }; body: what goes between the header and the signature
function printShell(p, o, body, plus, kind) {
  const G = ME.gymRow || {}, sup = typeof supervisorOf === 'function' ? supervisorOf(G) : { name: 'Dr Hammad', title: 'Medical supervisor', credentials: '' };
  const creds = String(sup.credentials || '').split(/\n|·/).map(x => x.trim()).filter(Boolean);
  const logo = new URL('assets/giants-gym-logo.jpg', location.href).href;
  const clinicLogo = sup.clinic_logo !== false ? new URL('assets/clinic-logo.png', location.href).href : '';
  const sig = WK.sigPrint || (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(sup.signature || '') ? sup.signature : '');
  const consult = sup.consult_phone || sup.clinic_phone || '';
  const approvedOn = p.reviewed_at ? fmtDay(p.reviewed_at.slice(0, 10)) : '';
  const ur = o.lang === 'ur';
  return `<!DOCTYPE html><html ${ur ? 'lang="ur"' : ''}><head><meta charset="utf-8"><title>${esc(p.members?.full_name || '')} · ${esc(o.title)} · ${esc(ME.gym?.name || 'Giants Gym')}</title>
  <style>${ur ? `@font-face { font-family: 'GG Urdu'; font-weight: 400; src: url('${new URL('assets/fonts/nastaliq-400.woff2', location.href).href}'); unicode-range: U+0600-06FF, U+0750-077F, U+FB50-FDFF, U+FE70-FEFF; } @font-face { font-family: 'GG Urdu'; font-weight: 700; src: url('${new URL('assets/fonts/nastaliq-700.woff2', location.href).href}'); unicode-range: U+0600-06FF, U+0750-077F, U+FB50-FDFF, U+FE70-FEFF; }` : ''}${PRINT_CSS}${ur ? PRINT_CSS_UR : ''}${o.css || ''}</style></head><body><div class="wrap">
  <header class="hero">
    <img class="logo" src="${esc(logo)}" alt="">
    <div><h1>${esc((ME.gym?.name || 'Giants Gym').replace(/^(\S+)/, '<b>$1</b>')).replace(/&lt;(\/?)b&gt;/g, '<$1b>')}</h1><div class="sub">${o.sub}</div></div>
    <div class="seal">${ur ? 'منظور شدہ' : 'APPROVED'}<small dir="${ur ? 'rtl' : 'ltr'}">${ur && p.reviewed_at ? urDay(p.reviewed_at) : esc(approvedOn)}</small></div>
    <div class="who"><b>${esc(p.members?.full_name || '')}</b><span>${esc(p.members?.member_code || '')}${p.members?.section ? ' · ' + esc(SECTION_LABEL[p.members.section] || '') : ''}</span></div>
  </header>
  ${ur ? '<div class="ur" dir="rtl">' : ''}${body}
  ${printPlus(plus, kind, ur)}${ur ? '</div>' : ''}
  <div class="closing"><div class="sign">
    <div class="sup">${clinicLogo ? `<img class="clogo" src="${esc(clinicLogo)}" alt="">` : ''}<div>
      <b class="nm">${esc(sup.name || realName(p.reviewed_by) || '')}</b>
      <span class="tt">${esc(sup.title || 'Medical supervisor')}</span>
      ${creds.length ? `<div class="clinic">${creds.map(esc).join(' · ')}</div>` : ''}
      ${sup.clinic ? `<div class="clinic"><b>${esc(sup.clinic)}</b></div>` : ''}</div></div>
    <div class="sigline"><div class="ln">${sig ? `<img src="${sig}" alt="Signature">` : esc(sup.name || '')}</div><small ${ur ? 'dir="rtl"' : ''}>${ur ? `منظوری کی تاریخ: ${p.reviewed_at ? urDay(p.reviewed_at) : ''}` : `Approved${approvedOn ? ' ' + approvedOn : ''}`}</small></div>
  </div>
  ${consult ? `<div class="consult"><span class="ic">✚</span><div ${ur ? 'dir="rtl" class="urt"' : ''}>${ur ? `فوری مشورے کے لیے رابطہ کریں: <b dir="ltr">${esc(sup.name || '')}</b> <b class="ph" dir="ltr">${esc(consult)}</b>` : `For a quick consultation, contact <b>${esc(sup.name || 'the medical supervisor')}</b> at <b class="ph">${esc(consult)}</b>`}</div></div>` : ''}
  <div class="foot"><span>${esc(ME.gym?.name || 'Giants Gym')}${G.address ? ' · ' + esc(G.address) : ''}${G.phone ? ' · ' + esc(G.phone) : ''}</span><span>Plan ${esc(String(p.id).slice(0, 8).toUpperCase())} · v${p.version} · printed ${fmtDay(todayISO())}</span></div></div>
  </div><script>window.onload=()=>document.fonts.ready.then(()=>setTimeout(()=>window.print(),400))<\/script></body></html>`;
}
// open the print window first (pop-up blockers), then fill it
async function openPrint(memberId, html) {
  const w = window.open('', '_blank');
  if (!w) return toast('Allow pop-ups for this site to download the PDF.', 'bad');
  w.document.write('<p style="font:14px sans-serif;padding:2rem">Preparing the plan…</p>');
  const [sig, plus] = await Promise.all([crispSignature(supervisorOf?.(ME.gymRow)?.signature).catch(() => null), sb.rpc('plus_state', { p_member: memberId }).then(r => r.data, () => null)]);
  WK.sigPrint = sig;
  w.document.open(); w.document.write(html(plus)); w.document.close();
}
function planHTMLForPrint(p, plus) {
  const S = WK.S, X = id => WK.ex.find(x => x.id === id) || {};
  const end = p.start_date && p.weeks ? addDaysISO(p.start_date, p.weeks * 7 - 1) : null;
  const nEx = S.days.reduce((t, d) => t + d.items.length, 0);
  return printShell(p, { title: p.name, sub: 'Personal training programme' }, `<div class="facts">
    ${printFact('Programme', esc(p.name) + (p.version > 1 ? ` <small>(v${p.version})</small>` : ''))}
    <div class="fact goal"><span>Goal</span><b>${esc(p.goal || '–')}</b></div>
    ${printFact('Level', esc(titleCase(p.level || '–')))}${printFact('Days a week', p.days_per_week || S.days.length)}
    ${printFact('Starts', p.start_date ? fmtDay(p.start_date) : '')}${printFact('Ends', end ? fmtDay(end) : '')}${printFact('Length', p.weeks ? p.weeks + ' weeks' : '')}${printFact('Exercises', nEx)}
  </div>
  <div class="week">${S.days.map((d, i) => `<span><i>${i + 1}</i>${esc(d.name)}</span>`).join('')}</div>
  ${p.precautions ? `<div class="box prec"><b>⚕ Medical precautions:</b> ${esc(p.precautions)}</div>` : ''}
  ${p.notes ? `<div class="box note">${esc(p.notes)}</div>` : ''}
  ${S.days.map((d, i) => `<section class="day">
    <div class="day-h"><span class="n">DAY ${i + 1}</span><b>${esc(d.name)}</b><span class="c">${d.items.length} exercise${d.items.length === 1 ? '' : 's'}</span></div>
    <table><colgroup><col style="width:26px"><col><col style="width:78px"><col style="width:52px"><col style="width:58px"><col style="width:48px"><col style="width:23%"><col style="width:52px"></colgroup>
      <thead><tr><th>#</th><th>Exercise</th><th>Sets × reps</th><th>Effort</th><th>Rest</th><th>Tempo</th><th>Coaching note</th><th>Log</th></tr></thead>
      <tbody>${d.items.map((it, j) => { const x = X(it.exercise_id), r = parseFloat(it.rpe); return `<tr>
        <td class="i">${j + 1}</td><td class="ex"><b>${esc(x.name || 'Exercise')}</b><small>${esc([x.muscle_group, x.equipment].filter(Boolean).join(' · '))}</small></td>
        <td class="sr">${it.sets ?? ''} <small>×</small> ${esc(it.reps || '')}</td>
        <td>${it.rpe ? `<span class="rpe ${r >= 8 ? 'h' : r >= 7 ? 'm' : ''}">${esc(it.rpe)}</span>` : '–'}</td>
        <td class="rs">${it.rest_seconds != null ? (it.rest_seconds >= 60 ? `${Math.floor(it.rest_seconds / 60)}:${String(it.rest_seconds % 60).padStart(2, '0')}` : it.rest_seconds + ' s') : '–'}</td><td>${esc(it.tempo || '–')}</td><td>${esc(it.notes || '')}</td><td class="log">kg</td></tr>`; }).join('')}</tbody></table>
  </section>`).join('')}
  <div class="guide">
    <div class="g"><h4>Effort (RPE) guide</h4>
      <div class="scale">${['#c9f0d8', '#b2ead0', '#9be2b9', '#7fd7a2', '#5fca88', '#ffe28a', '#ffd04d', '#ffb347', '#ff8a5c', '#ff5a5a'].map(c => `<i style="background:${c}"></i>`).join('')}</div>
      <div class="scale-l"><span>1 · very easy</span><span>6 · 4+ reps left</span><span>8 · 2 reps left</span><span>10 · max</span></div>
      <p style="margin:6px 0 0">Tempo 3-1-1 = 3 s down, 1 s pause, 1 s up. Write the weight you used in <b>Log</b>.</p></div>
    <div class="g"><h4>Stop and tell your trainer if you feel</h4>
      <p style="margin:0" class="stop">Chest pain or tightness · dizziness or faintness · unusual breathlessness · sharp or shooting joint pain · palpitations</p></div>
  </div>`, plus, 'workout');
}
async function printPlan(p) {
  if (p.status !== 'approved') return toast('Only approved plans can be printed.', 'bad');
  openPrint(p.member_id, plus => planHTMLForPrint(p, plus));
}
// Make the signature print sharp: trim the empty edges, darken faint strokes to one deep ink colour,
// and keep it at high resolution so it isn't squashed or blurred on paper
async function crispSignature(src) {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(src || '')) return null;
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const up = Math.max(1, Math.min(3, 360 / img.height));
  const w = Math.round(img.width * up), h = Math.round(img.height * up);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h), px = d.data;
  let opaque = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 250) opaque++;
  const onPaper = opaque > w * h * 0.9;   // a photo with a white background rather than a see-through image
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const i = (y * w + xx) * 4, lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    let a = onPaper ? Math.max(0, (215 - lum) / 150) : (px[i + 3] / 255) * Math.min(1, (255 - lum) / 120 + 0.35);
    a = Math.min(1, a * 1.7); if (a < 0.12) a = 0;
    px[i] = 12; px[i + 1] = 28; px[i + 2] = 92; px[i + 3] = Math.round(a * 255);
    if (a > 0.3) { if (xx < minX) minX = xx; if (xx > maxX) maxX = xx; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX < 0) return src;
  x.putImageData(d, 0, 0);
  const pad = Math.round(4 * up), sx = Math.max(0, minX - pad), sy = Math.max(0, minY - pad);
  const cw = Math.min(w - sx, maxX - minX + pad * 2), ch = Math.min(h - sy, maxY - minY + pad * 2);
  const o = document.createElement('canvas'); o.width = cw; o.height = ch;
  const ox = o.getContext('2d'), t = Math.max(0.6, up * 0.45);   // a touch bolder so thin pen lines stay legible on paper
  [[0, 0], [t, 0], [0, t], [t, t]].forEach(([dx, dy]) => ox.drawImage(c, sx, sy, cw, ch, dx, dy, cw, ch));
  return o.toDataURL('image/png');
}
function sharePlanWa(p) {
  if (p.status !== 'approved') return;
  const exName = id => WK.ex.find(x => x.id === id)?.name || 'Exercise';
  const text = `${ME.gym?.name || 'Giants Gym'} · Your workout plan\n${p.name}${p.goal ? ' (' + p.goal + ')' : ''}\n\n` +
    WK.S.days.map((d, i) => `*Day ${i + 1}: ${d.name}*\n` + d.items.map((it, j) => `${j + 1}. ${exName(it.exercise_id)}: ${it.sets || ''}×${it.reps || ''}${it.rpe ? ' @RPE ' + it.rpe : ''}${it.rest_seconds ? ', rest ' + restText(it.rest_seconds) : ''}`).join('\n')).join('\n\n') +
    `${p.precautions ? '\n\n⚠️ ' + p.precautions : ''}\n\nApproved by ${realName(p.reviewed_by) || 'the medical supervisor'}, medical supervisor. Ask your trainer for the PDF.`;
  const phone = (p.members?.phone || '').replace(/\D/g, '').replace(/^0/, '92');
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

/* ---------------- exercises ---------------- */
const EX_LOAD = { kg: 'Kilos', plate: 'Plate number', body: 'Reps only', time: 'Minutes' };
const exDefaultLoad = x => (x.category || '').toLowerCase() === 'cardio' ? 'time' : ['machine', 'cable'].includes((x.equipment || '').toLowerCase()) ? 'plate'
  : ['bodyweight', 'band', 'bench', 'ropes'].includes((x.equipment || '').toLowerCase()) ? 'body' : 'kg';
async function drawExercises(body) {
  let ex;
  try { WK.ex = null; ex = await loadExercises(); } catch (e) { body.innerHTML = isWkSetupErr(e) ? WK_SETUP : `<p class="error">${esc(errText(e))}</p>`; return; }
  // key points and how it's logged in the member app (055_workout_log.sql)
  const [ec, en] = await Promise.all([sb.from('exercises').select('id, cues, load_type'), sb.from('exercise_notes').select('exercise_id, cues, load_type')]);
  const has055 = !ec.error && !en.error, notes = {};
  if (has055) {
    (ec.data || []).forEach(r => { notes[r.id] = { cues: r.cues || [], load: r.load_type }; });
    (en.data || []).forEach(r => { notes[r.exercise_id] = { cues: r.cues || [], load: r.load_type, own: true }; });
  }
  const canEdit = has055 && ['owner', 'manager'].includes(ME.role);
  const loadOf = x => notes[x.id]?.load || exDefaultLoad(x);
  const groups = [...new Set(ex.map(x => x.muscle_group || 'Other'))];
  body.innerHTML = `
    <div class="wk-filters"><input type="search" id="ex-q" placeholder="Search exercises"><button class="btn btn-ghost" id="ex-add">+ Add exercise</button></div>
    <p class="muted small">${ex.length} exercises. The standard list is shared; ones you add are for this gym only.</p>
    <div id="ex-list" class="ex-groups"></div>`;
  const draw = () => {
    const q = $('ex-q').value.trim().toLowerCase();
    $('ex-list').innerHTML = groups.map(g => {
      const list = ex.filter(x => (x.muscle_group || 'Other') === g && (!q || x.name.toLowerCase().includes(q) || (x.equipment || '').toLowerCase().includes(q)));
      return list.length ? `<section class="panel ex-group"><h3>${esc(g)} <span class="muted small">${list.length}</span></h3>${list.map(x => `
        <${canEdit ? `button type="button" data-exn="${x.id}"` : 'div'} class="ex-row ${canEdit ? 'ex-edit' : ''}"><b>${esc(x.name)}</b><span class="muted small">${esc(x.equipment || '')}${x.category ? ' · ' + esc(x.category) : ''}${x.level ? ' · ' + esc(x.level) : ''}${x.gym_id ? ' · added here' : ''}${has055 ? ` · logged by ${EX_LOAD[loadOf(x)].toLowerCase()}` : ''}</span>
          ${has055 && notes[x.id]?.cues?.length ? `<span class="small ex-cues">${notes[x.id].cues.map(esc).join(' · ')}</span>` : ''}</${canEdit ? 'button' : 'div'}>`).join('')}</section>` : '';
    }).join('') || '<p class="empty">No exercises match.</p>';
  };
  $('ex-q').addEventListener('input', debounce(draw, 150)); draw();
  if (canEdit) $('ex-list').addEventListener('click', ev => {
    const b = ev.target.closest('[data-exn]'); if (!b) return;
    const x = ex.find(e => e.id === b.dataset.exn), n = notes[x.id] || { cues: [] }, cur = loadOf(x);
    const m = openModal({ title: esc(x.name), body: `
      <form id="exn" class="form" novalidate>
        <p class="muted small">Members see these in the app's exercise library, under the video.</p>
        ${[0, 1, 2].map(i => `<label>Key point ${i + 1}<input name="c${i}" maxlength="80" value="${esc(n.cues[i] || '')}" placeholder="${['e.g. Feet flat, hips down', 'e.g. Elbows about 45°', 'e.g. Lower slowly'][i]}"></label>`).join('')}
        <label>Members log it by<select name="load">${Object.entries(EX_LOAD).map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${l}${k === exDefaultLoad(x) ? ' (usual for this equipment)' : ''}</option>`).join('')}</select></label>
        <p class="muted small">Plate number is for machines with a pin in the weight stack. Choose Kilos when the weights are put on by hand, like many leg press machines.</p>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="exn-save">Save</button></div>
      </form>` });
    m.querySelector('#exn').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target.elements, cues = [0, 1, 2].map(i => f['c' + i].value.trim()).filter(Boolean);
      await busy($('exn-save'), 'Saving…', async () => {
        const { error } = await sb.rpc('exercise_note_save', { p_exercise: x.id, p_cues: cues, p_load: f.load.value });
        if (error) return toast(errText(error), 'bad');
        closeModal(); toast('Saved. Members see it straight away.', 'good'); drawExercises(body);
      });
    });
  });
  $('ex-add').addEventListener('click', () => {
    const b = openModal({ title: 'Add an exercise', body: `
      <form id="exf" class="form" novalidate>
        <label>Name *<input name="name" maxlength="60" placeholder="e.g. Landmine press"></label>
        <div class="grid2">
          <label>Muscle group<input name="mg" list="ex-mg" placeholder="e.g. Chest"><datalist id="ex-mg">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist></label>
          <label>Equipment<input name="eq" placeholder="e.g. Barbell"></label>
          <label>Type<select name="cat"><option>strength</option><option>cardio</option><option>core</option><option>mobility</option><option>rehab</option></select></label>
          <label>Level<select name="lvl">${WK_LEVELS.map(l => `<option>${l}</option>`).join('')}</select></label>
        </div>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="exf-save">Add</button></div>
      </form>` });
    b.querySelector('#exf').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target.elements, name = titleCase(f.name.value.trim());
      if (!name) return toast('Write the exercise name', 'bad');
      if (ex.some(x => x.name.toLowerCase() === name.toLowerCase())) return toast('That exercise is already in the list', 'bad');
      await busy($('exf-save'), 'Adding…', async () => {
        const { error } = await sb.from('exercises').insert({ gym_id: ME.gym.id, name, muscle_group: titleCase(f.mg.value.trim()) || null, equipment: titleCase(f.eq.value.trim()) || null, category: f.cat.value, level: f.lvl.value });
        if (error) return toast(errText(error), 'bad');
        closeModal(); toast('Exercise added', 'good'); WK.ex = null; drawExercises(body);
      });
    });
  });
}

/* ---------- on the member card: their workout log from the member app (055) ---------- */
const lgLoad = { kg: 'kg', plate: 'plate', body: 'body', time: 'time' };
const lgSet = (ld, l) => ld === 'time' ? `${Number(l.minutes)} min` : ld === 'body' ? `${l.reps} reps` : ld === 'plate' ? `Plate ${l.plate} × ${l.reps}` : `${Number(l.weight_kg)} kg × ${l.reps}`;
const lgLd = l => l.plate != null ? 'plate' : l.minutes != null ? 'time' : l.weight_kg != null ? 'kg' : 'body';
async function memberLiftsBlock(mem, body) {
  if (!['owner', 'manager', 'trainer'].includes(ME.role) || !mem.active) return;
  const since = addDaysISO(todayISO(), -90);
  const { data, error } = await sb.from('workout_logs').select('logged_on, set_number, reps, weight_kg, plate, minutes, exercise_id, exercises(name)')
    .eq('member_id', mem.id).gte('logged_on', since).order('logged_on', { ascending: false }).order('set_number').limit(2000);
  if (error || !body.isConnected || !(data || []).length) return;
  // what the member said after the first set (112)
  const { data: fl } = await sb.from('workout_feel').select('exercise_id, logged_on, feel, felt, place').eq('member_id', mem.id).gte('logged_on', since).then(r => r, () => ({}));
  if (!body.isConnected) return;
  const feel = (id, d) => (fl || []).find(f => f.exercise_id === id && f.logged_on === d), FL = { easy: 'too easy', right: 'just right', hard: 'too hard' };
  const feelTxt = f => !f ? '' : `<span class="lf-said ${f.felt === 'pain' ? 'bad' : ''}">${[FL[f.feel], f.felt === 'pain' ? 'it hurt' : f.felt === 'other' ? `felt it in: ${esc((f.place || '').toLowerCase())}` : f.felt === 'unsure' ? 'not sure where they felt it' : f.felt === 'target' ? 'felt the right muscle' : ''].filter(Boolean).join(', ')}</span>`;
  const sore = (fl || []).filter(f => f.felt === 'pain' && f.logged_on >= addDaysISO(todayISO(), -14));
  const days = [...new Set(data.map(l => l.logged_on))];
  const d30 = days.filter(d => d >= addDaysISO(todayISO(), -30)).length;
  const box = document.createElement('div');
  box.className = 'mapp-box lf-mem';
  box.innerHTML = `<span><strong>Workout log</strong><br><span class="muted small">${d30} workout${d30 === 1 ? '' : 's'} in the last 30 days · last on ${fmtDay(days[0])}</span>${sore.length ? `<br><span class="lf-said bad">Said “it hurt” ${sore.length === 1 ? 'once' : `${sore.length} times`} in the last 14 days</span>` : ''}</span>
    <span class="btn-row"><button class="btn btn-ghost sm" id="lf-open">Open log</button></span>`;
  const anchor = body.querySelector('.nu-mem') || body.querySelector('.plus-mem') || body.querySelector('.bio-mem') || body.querySelector('dl.facts');
  anchor ? anchor.before(box) : body.append(box);
  box.querySelector('#lf-open').addEventListener('click', () => {
    const byEx = {};
    data.forEach(l => { const k = l.exercise_id; (byEx[k] = byEx[k] || { name: l.exercises?.name || 'Exercise', ld: lgLd(l), rows: [] }).rows.push(l); });
    const val = (ld, l) => ld === 'plate' ? l.plate : ld === 'kg' ? Number(l.weight_kg) : ld === 'time' ? Number(l.minutes) : l.reps;
    const bests = Object.values(byEx).map(x => { const b = x.rows.filter(l => lgLd(l) === x.ld).reduce((a, l) => val(x.ld, l) > val(x.ld, a) ? l : a, x.rows[0]); return { name: x.name, ld: x.ld, b }; })
      .sort((a, b) => a.name.localeCompare(b.name));
    openModal({ title: `${esc(mem.full_name)} · workout log`, wide: true, body: `
      <h3>Best lifts <span class="muted small">last 90 days</span></h3>
      <div class="table-wrap"><table class="table compact"><thead><tr><th>Exercise</th><th>Best</th><th>On</th></tr></thead><tbody>
        ${bests.map(x => `<tr><td>${esc(x.name)}</td><td><b>${esc(lgSet(x.ld, x.b))}</b></td><td>${fmtDay(x.b.logged_on)}</td></tr>`).join('')}</tbody></table></div>
      <h3 style="margin-top:1rem">Sessions</h3>
      ${days.slice(0, 30).map(d => {
        const ls = data.filter(l => l.logged_on === d), ex = [...new Set(ls.map(l => l.exercise_id))];
        return `<div class="lf-sess"><b>${fmtDay(d)}</b>${ex.map(id => { const r = ls.filter(l => l.exercise_id === id);
          return `<div class="small"><span>${esc(r[0].exercises?.name || '')}</span> <span class="muted">${r.map(l => esc(lgSet(lgLd(l), l))).join(' · ')}</span> ${feelTxt(feel(id, d))}</div>`; }).join('')}</div>`;
      }).join('')}` });
  });
}
