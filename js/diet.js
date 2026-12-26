// Diet plans (Nutrition → Diet plans) and messages with members (Personal → Messages). Needs 087_diet_plans.sql.
// Trainers and managers build a plan meal by meal from the food list and send it for approval;
// only the administrator (medical supervisor) approves. Approved plans print and reach the member's Food tab.
const DT = { id: null, filter: '', q: '', plans: [], S: null, foods: null };
const DT_SETUP = 'Run <b>087_diet_plans.sql</b> in Supabase to turn on diet plans.';
const dtMissing = e => /diet_|coach_|schema cache|does not exist|could not find/i.test(e?.message || '');
const DT_STATUS = { draft: ['Draft', 'pill'], submitted: ['Waiting for approval', 'pill pill-yellow'], changes: ['Sent back', 'pill pill-red'], approved: ['Approved', 'pill pill-green'], archived: ['Old version', 'pill'] };
const DT_GOALS = ['Fat loss', 'Muscle gain', 'Keep my weight', 'General health', 'Sports performance'];
const DT_CONDITIONS = ['Diabetes', 'High blood pressure', 'Kidney disease', 'Heart disease', 'High cholesterol', 'Uric acid / gout', 'Liver disease', 'Thyroid', 'PCOS', 'Stomach or bowel problem', 'Pregnant or breastfeeding', 'Under 18'];

/* ---------------- ready-made plans: [slot, [first choice], [or this], …]; food code and servings ---------------- */
const DT_TEMPLATES = [
  { id: 'loss', name: 'Fat loss', goal: 'Fat loss', note: 'High protein, roti kept to one per meal', meals: [
    ['breakfast', [['boiled-egg', 2], ['egg-white', 2], ['bread-slice-brown', 2], ['chai-no-sugar', 1]], [['oats-porridge-with-milk', 1], ['boiled-egg', 1]]],
    ['midmorning', [['apple', 1], ['almonds-badam', 1]], [['guava-amrood', 1], ['almonds-badam', 1]]],
    ['lunch', [['chicken-salan-shorba', 1], ['chapati-roti', 1], ['green-salad', 1]], [['daal-moong', 1], ['chapati-roti', 1], ['dahi-yogurt', 1]]],
    ['evening', [['greek-yogurt', 1], ['green-tea-qehwa', 1]], [['boiled-chickpeas', .5], ['green-tea-qehwa', 1]]],
    ['dinner', [['grilled-chicken-breast', 1], ['mixed-vegetables', 1], ['chapati-roti', 1]], [['grilled-fish', 1], ['kachumber-salad', 1], ['chapati-roti', 1]]]] },
  { id: 'gain', name: 'Muscle gain', goal: 'Muscle gain', note: 'More rice, milk and protein around training', meals: [
    ['breakfast', [['omelette-2-eggs', 1], ['bread-slice-brown', 3], ['milk-full-cream', 1], ['banana', 1]], [['oats-porridge-with-milk', 1], ['boiled-egg', 3], ['banana', 1]]],
    ['midmorning', [['dates-khajoor', 1], ['peanuts-mong-phali', 1]], [['banana', 1], ['almonds-badam', 2]]],
    ['lunch', [['chicken-boti', 1], ['boiled-rice', 1.5], ['raita', 1], ['green-salad', 1]], [['chicken-salan-shorba', 1.5], ['chapati-roti', 3], ['dahi-yogurt', 1]]],
    ['pre', [['banana', 1], ['bread-slice-brown', 1], ['peanut-butter', 1]]],
    ['post', [['whey-protein-with-milk', 1]], [['milk-full-cream', 1], ['boiled-egg', 3]]],
    ['dinner', [['grilled-chicken-breast', 1], ['chapati-roti', 2], ['daal-chana', 1]], [['tikka-boti-beef', 1], ['chapati-roti', 2], ['mixed-vegetables', 1]]]] },
  { id: 'budget', name: 'Budget desi', goal: 'General health', note: 'Eggs, daal, chanay and roti: low cost, no supplements', meals: [
    ['breakfast', [['boiled-egg', 3], ['chapati-roti', 2], ['chai-no-sugar', 1]], [['anda-bhurji', 1], ['chapati-roti', 2]]],
    ['midmorning', [['boiled-chickpeas', 1]], [['peanuts-mong-phali', 1], ['guava-amrood', 1]]],
    ['lunch', [['daal-mash', 1], ['chapati-roti', 2], ['dahi-yogurt', 1], ['kachumber-salad', 1]], [['lobia', 1], ['boiled-rice', 1], ['dahi-yogurt', 1]]],
    ['evening', [['milk-full-cream', 1], ['banana', 1]], [['chai-no-sugar', 1], ['boiled-egg', 2]]],
    ['dinner', [['chicken-salan-shorba', 1], ['chapati-roti', 2], ['kachumber-salad', 1]], [['daal-chana', 1], ['chapati-roti', 2], ['boiled-egg', 1]]]] },
];
async function dtFoods() {
  if (DT.foods) return DT.foods;
  const { data, error } = await sb.from('foods').select('id, code, name, name_ur, category, serving, grams, kcal, protein, carbs, fat, fiber, sugar, sodium_mg').is('member_id', null).eq('active', true).order('name').limit(3000);
  if (error) throw error;
  return DT.foods = data || [];
}
const dtItem = (f, qty) => { const o = { food_id: f.id, name: f.name, name_ur: f.name_ur || null, serving: f.serving, qty }; NUTRIENTS.forEach(([k]) => { o[k] = f[k] == null ? null : Number(f[k]); }); return o; };
function dtFromTemplate(t) {
  const by = Object.fromEntries((DT.foods || []).map(f => [f.code, f]));
  return t.meals.map(([slot, ...opts]) => ({ slot, options: opts.map(o => ({ items: o.map(([c, q]) => by['pk-' + c] && dtItem(by['pk-' + c], q)).filter(Boolean) })).filter(o => o.items.length) })).filter(m => m.options.length);
}
// change the amounts so each choice carries its share of the day's calories (whole eggs and fruit, half steps otherwise)
function dtFit(meals, target) {
  const step = i => /egg|^1 (medium|fruit)/i.test(i.serving) && !/roti/i.test(i.serving) ? 1 : 0.5;
  const base = dietDay(meals).kcal; if (!base || !target) return meals;
  const f = target / base, out = JSON.parse(JSON.stringify(meals));
  const tune = (items, want) => {
    items.forEach(i => { if (Number(i.kcal) > 25) i.qty = Math.min(8, Math.max(step(i), Math.round(i.qty * f / step(i)) * step(i))); });
    const sum = () => items.reduce((s, i) => s + i.kcal * i.qty, 0);
    for (let n = 0; n < 30; n++) {
      let best = null; const now = Math.abs(sum() - want);
      items.forEach(i => { if (Number(i.kcal) <= 25) return; [step(i), -step(i)].forEach(d => { const q = i.qty + d; if (q < step(i) || q > 8) return; const e = Math.abs(sum() + d * i.kcal - want); if (e < now - 1 && (!best || e < best.e)) best = { i, q, e }; }); });
      if (!best) break; best.i.qty = best.q;
    }
  };
  let carry = 0;
  out.forEach((m, x) => { const want = dietOption(meals[x].options[0]).kcal * f; m.options.forEach((o, k) => tune(o.items, k ? want : want + carry)); carry += want - dietOption(m.options[0]).kcal; });
  return out;
}
// things the reviewer should look at twice (a prompt to check, not advice)
function dtFlags(p, t, kg) {
  const has = c => (p.conditions || []).includes(c), out = [];
  if (p.target_kcal && Math.abs(t.kcal - p.target_kcal) > p.target_kcal * .1) out.push(`The meals add up to ${nFmt(t.kcal)} kcal, but the target is ${nFmt(p.target_kcal)}.`);
  if (t.kcal && t.kcal < 1200) out.push('Under 1,200 kcal a day: a plan this low can’t be sent or approved.');
  if (has('Kidney disease')) out.push(`Kidney disease noted: check the protein (${nFmt(t.protein)} g${kg ? `, ${g1(t.protein / kg)} g per kg` : ' a day'}).`);
  if (has('Diabetes')) out.push(`Diabetes noted: check the carbs (${nFmt(t.carbs)} g) and sugar (${nFmt(t.sugar)} g).`);
  if ((has('High blood pressure') || has('Heart disease') || has('Kidney disease')) && t.sodium_mg > NUTRI_GUIDE.sodium_mg[0]) out.push(`Sodium is about ${nFmt(t.sodium_mg)} mg, above the ${nFmt(NUTRI_GUIDE.sodium_mg[0])} mg daily guide.`);
  if (has('Pregnant or breastfeeding')) out.push('Pregnant or breastfeeding: check that the calories are enough.');
  if (has('Under 18')) out.push('Under 18: check that the plan supports growth.');
  return out;
}

/* ---------------- list ---------------- */
function openDiet(id) { DT.id = id; NU.tab = 'diet'; location.hash === '#nutrition' ? route(true) : (location.hash = '#nutrition'); }
async function dtPane(box) {
  if (DT.id) return dtEditor(box, DT.id);
  box.innerHTML = '<div class="charging"><span></span></div>';
  await staffNames().catch(() => {});
  const { data, error } = await sb.from('diet_plans').select('id, member_id, title, goal, status, version, kcal, protein_g, conditions, created_by, submitted_at, reviewed_at, review_note, updated_at, members(full_name, member_code, section)').order('updated_at', { ascending: false }).limit(500);
  if (error) { box.innerHTML = `<p class="muted">${dtMissing(error) ? DT_SETUP : esc(errText(error))}</p>`; return; }
  DT.plans = data || [];
  const n = s => DT.plans.filter(p => p.status === s).length, owner = ME.role === 'owner';
  if (!DT.filter) DT.filter = owner && n('submitted') ? 'submitted' : 'all';
  const chips = [['all', 'All'], ['submitted', owner ? 'To approve' : 'Waiting'], ['changes', 'Sent back'], ['draft', 'Drafts'], ['approved', 'Approved'], ['archived', 'Old versions']];
  box.innerHTML = `
    <div class="wk-filters dt-filters"><input type="search" id="dt-q" placeholder="Search member or plan" value="${esc(DT.q)}" aria-label="Search diet plans"><button class="btn btn-primary" id="dt-new">+ New diet plan</button></div>
    <div class="chips tight dt-chips" role="group" aria-label="Show">${chips.map(([k, l]) => `<button class="chip ${DT.filter === k ? 'on' : ''}" data-dtf="${k}">${l}${k !== 'all' ? ` <b>${n(k)}</b>` : ''}</button>`).join('')}</div>
    <div id="dt-list"></div>`;
  const draw = () => {
    const q = DT.q.trim().toLowerCase();
    const rows = DT.plans.filter(p => (DT.filter === 'all' ? p.status !== 'archived' : p.status === DT.filter) && (!q || `${p.title} ${p.members?.full_name || ''} ${p.members?.member_code || ''}`.toLowerCase().includes(q)));
    $('dt-list').innerHTML = rows.length ? `<div class="wk-list">${rows.map(p => `<button class="wk-card" data-dt="${p.id}">
        <span class="wk-av sec-${p.members?.section || 'gents'}">${esc(initials(p.members?.full_name || '?'))}</span>
        <span class="wk-main"><strong>${esc(p.members?.full_name || 'Member')}</strong><span class="muted small">${esc(p.title)}${p.version > 1 ? ` · v${p.version}` : ''}${p.kcal ? ` · ${nFmt(p.kcal)} kcal, ${p.protein_g} g protein` : ''}</span>
          <span class="muted small">by ${esc(nameOf(p.created_by) || 'staff')}</span>
          ${p.conditions?.length ? `<span class="small dt-cond">⚕ ${esc(p.conditions.join(', '))}</span>` : ''}${p.status === 'changes' && p.review_note ? `<span class="small wk-note">“${esc(p.review_note)}”</span>` : ''}</span>
        <span class="${DT_STATUS[p.status][1]}">${DT_STATUS[p.status][0]}</span></button>`).join('')}</div>`
      : `<p class="empty">${DT.plans.length ? 'No plan here.' : 'No diet plans yet. Tap “New diet plan”, choose a member and start from a ready-made plan.'}</p>`;
    $('dt-list').querySelectorAll('[data-dt]').forEach(b => b.addEventListener('click', () => { DT.id = b.dataset.dt; dtPane(box); }));
  };
  box.querySelectorAll('[data-dtf]').forEach(b => b.addEventListener('click', () => { DT.filter = b.dataset.dtf; box.querySelectorAll('[data-dtf]').forEach(x => x.classList.toggle('on', x === b)); draw(); }));
  $('dt-q').addEventListener('input', e => { DT.q = e.target.value; draw(); });
  $('dt-new').addEventListener('click', () => memberSearch('Diet plan for…', m => dtNew(m)));
  draw(); dtBadge().catch(() => {});
}
// numbers in the menu: Nutrition = plans to approve (administrator) or sent back (their own); Messages = members with unread messages
async function dtBadge() {
  if (!nuCanSee()) return;
  coachLive();
  let q = sb.from('diet_plans').select('id', { count: 'exact', head: true });
  q = ME.role === 'owner' ? q.eq('status', 'submitted') : q.eq('status', 'changes').eq('created_by', ME.user.id);
  const [a, t] = await Promise.all([q, sb.rpc('coach_threads').then(r => r, () => ({}))]);
  const put = (view, n, title) => { const el = document.querySelector(`#nav [data-view="${view}"]`); el?.querySelector('.nav-badge')?.remove(); if (n) el?.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="${title}">${n}</span>`); };
  if (!a.error) put('nutrition', a.count || 0, ME.role === 'owner' ? 'Diet plans to approve' : 'Diet plans sent back');
  if (!t.error) put('messages', (t.data || []).filter(x => x.new > 0 && (ME.role === 'trainer' || !x.trainer)).length, 'Members waiting for you');
}

/* ---------------- new plan: pick a starting point ---------------- */
async function dtNew(m) {
  const body = $('modal') ? setModal(`Diet plan · ${esc(m.full_name)}`, '<div class="charging"><span></span></div>') : openModal({ title: `Diet plan · ${esc(m.full_name)}`, body: '<div class="charging"><span></span></div>' });
  const [tp, gl, ms, hs] = await Promise.all([
    sb.from('diet_templates').select('id, name, goal, meals, created_by').order('name'),
    sb.from('nutrition_goals').select('kcal, protein_g, profile').eq('member_id', m.id).maybeSingle(),
    sb.from('measurements').select('weight_kg, height_cm').eq('member_id', m.id).order('measured_on', { ascending: false }).limit(1),
    sb.from('health_screening').select('blood_pressure, conditions, injuries, medications').eq('member_id', m.id).maybeSingle().then(r => r, () => ({})),
    dtFoods().catch(() => {})]);
  if (!body.isConnected) return;
  if (tp.error) { body.innerHTML = `<p class="muted">${dtMissing(tp.error) ? DT_SETUP : esc(errText(tp.error))}</p>`; return; }
  const own = tp.data || [], w = ms.data?.[0] || {}, pr = { sex: m.section === 'ladies' ? 'female' : 'male', activity: '1.375', aim: 'lose', weight: w.weight_kg, height: w.height_cm, ...(gl.data?.profile || {}) };
  body.innerHTML = `<form id="dt-nf" class="form" novalidate>
    <h3 class="sub-h" style="margin-top:0">Start from</h3>
    <div class="tp-grid">${[...DT_TEMPLATES.map(t => [t.id, t.name, t.note]), ...own.map(t => ['own:' + t.id, t.name, 'Saved by the gym']), ['blank', 'Empty plan', 'Build it yourself']].map(([k, l, d], i) => `<label class="tp-card"><input type="radio" name="tpl" value="${k}" ${i ? '' : 'checked'}><span><b>${esc(l)}</b><small class="muted">${esc(d)}</small></span></label>`).join('')}</div>
    <h3 class="sub-h">Daily calories</h3>
    <div class="grid3"><label>Age<input name="age" type="number" inputmode="numeric" min="12" max="99" value="${esc(pr.age ?? '')}"></label>
      <label>Height (cm)<input name="height" type="number" inputmode="decimal" value="${esc(pr.height ?? '')}"></label>
      <label>Weight (kg)<input name="weight" type="number" inputmode="decimal" step="0.1" value="${esc(pr.weight ?? '')}"></label></div>
    <div class="grid2"><label>Sex<select name="sex"><option value="male">Male</option><option value="female" ${pr.sex === 'female' ? 'selected' : ''}>Female</option></select></label>
      <label>Goal<select name="aim">${AIMS.map(([v, l]) => `<option value="${v}" ${pr.aim === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <label>How active?<select name="activity">${ACTIVITY.map(([v, l]) => `<option value="${v}" ${String(pr.activity) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="grid2"><label>Target (kcal a day)<input name="kcal" type="number" inputmode="numeric" min="1200" max="6000" step="10" value="${gl.data?.kcal >= 1200 ? gl.data.kcal : ''}" placeholder="worked out for you"></label>
      <label>Protein (g a day)<input name="protein" type="number" inputmode="numeric" min="0" max="400" value="${gl.data?.protein_g || ''}"></label></div>
    <p class="muted small" id="dt-nc">Fill in age, height and weight and the target is worked out for you. You can still change it.</p>
    <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="dt-go">Make the plan</button></div></form>`;
  const f = body.querySelector('#dt-nf');
  const calc = () => { const r = calcGoals({ sex: f.sex.value, age: f.age.value, height: f.height.value, weight: f.weight.value, activity: f.activity.value, aim: f.aim.value });
    if (!r) return; f.kcal.value = r.kcal; f.protein.value = r.protein_g; $('dt-nc').innerHTML = `Uses about <b>${nFmt(r.tdee)} kcal</b> a day, so the target is <b>${nFmt(r.kcal)} kcal</b>.`; };
  ['sex', 'age', 'height', 'weight', 'activity', 'aim'].forEach(n => f[n].addEventListener('change', calc));
  if (!gl.data?.kcal) calc();
  f.tpl.forEach(r => r.addEventListener('change', () => { if (r.value === 'loss' && !/lose/.test(f.aim.value)) f.aim.value = 'lose'; else if (r.value === 'gain') f.aim.value = 'gain'; else return; calc(); }));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const kcal = Number(f.kcal.value) || null; if (kcal && kcal < 1200) return toast('The target needs to be at least 1,200 kcal a day', 'bad');
    const v = f.tpl.value, t = DT_TEMPLATES.find(x => x.id === v) || own.find(x => 'own:' + x.id === v);
    let meals = !t ? [] : DT_TEMPLATES.includes(t) ? dtFromTemplate(t) : t.meals;
    if (kcal && meals.length) meals = dtFit(meals, kcal);
    await busy($('dt-go'), 'Making it…', async () => {
      const goal = t?.goal || ({ lose: 'Fat loss', lose_slow: 'Fat loss', gain: 'Muscle gain', keep: 'Keep my weight' })[f.aim.value];
      const h = hs.data || {}, txt = `${h.conditions || ''} ${h.blood_pressure || ''}`.toLowerCase();
      const cond = [[/diabet|sugar/, 'Diabetes'], [/hypertens|high (bp|blood)/, 'High blood pressure'], [/kidney|renal|ckd/, 'Kidney disease'], [/heart|cardiac/, 'Heart disease'], [/cholest/, 'High cholesterol'], [/uric|gout/, 'Uric acid / gout'], [/thyroid/, 'Thyroid'], [/pcos/, 'PCOS'], [/liver/, 'Liver disease'], [/pregnan/, 'Pregnant or breastfeeding']].filter(([r]) => r.test(txt)).map(x => x[1]);
      if (Number(f.age.value) && Number(f.age.value) < 18) cond.push('Under 18');
      const { data, error } = await sb.from('diet_plans').insert({ member_id: m.id, title: `${t?.name || goal} diet plan`, goal, weeks: 4, start_date: todayISO(), target_kcal: kcal, target_protein: Number(f.protein.value) || null, meals, conditions: cond }).select('id').single();
      if (error) return toast(/row-level/i.test(error.message) ? 'You can make diet plans for members on personal training with you.' : dtMissing(error) ? 'Run 087_diet_plans.sql in Supabase first.' : errText(error), 'bad');
      closeModal(); openDiet(data.id);
    });
  });
}

/* ---------------- one plan ---------------- */
async function dtEditor(box, id) {
  box.innerHTML = '<div class="charging"><span></span></div>';
  const [{ data: p, error }] = await Promise.all([sb.from('diet_plans').select('*, members(full_name, member_code, section, phone, pt_trainer)').eq('id', id).maybeSingle(), dtFoods().catch(() => {}), staffNames().catch(() => {})]);
  const back = () => { DT.id = null; DT.S = null; dtPane(box); };
  if (error || !p) { DT.id = null; box.innerHTML = `<p class="muted">${error && dtMissing(error) ? DT_SETUP : 'Plan not found.'}</p><button class="btn btn-ghost" id="dt-back">All diet plans</button>`; $('dt-back').addEventListener('click', back); return; }
  const [ms, hs] = await Promise.all([sb.from('measurements').select('weight_kg').eq('member_id', p.member_id).order('measured_on', { ascending: false }).limit(1), sb.from('health_screening').select('blood_pressure, conditions, injuries, medications').eq('member_id', p.member_id).maybeSingle().then(r => r, () => ({}))]);
  const owner = ME.role === 'owner', editable = ['draft', 'changes'].includes(p.status) || (owner && p.status === 'submitted');
  const S = DT.S = { p, meals: JSON.parse(JSON.stringify(p.meals || [])), dirty: false, kg: Number(ms.data?.[0]?.weight_kg) || 0, editable, box };
  const h = hs.data || {}, health = [h.conditions, h.blood_pressure && `BP: ${h.blood_pressure}`, h.medications && `Medicines: ${h.medications}`].filter(x => x && !/^(none|no|nil|-|normal)$/i.test(String(x).trim()));
  const st = DT_STATUS[p.status];
  box.innerHTML = `<div class="wk-ed dt-ed">
    <div class="wk-ed-head"><button class="btn btn-ghost sm" id="dt-back">← Diet plans</button>
      <div class="wk-ed-title"><h2>${esc(p.members?.full_name || 'Member')} <span class="${st[1]}">${st[0]}</span></h2><span class="muted small">${memCode(p.members?.member_code, p.member_id)} · version ${p.version} · made by ${esc(nameOf(p.created_by) || 'staff')}</span></div></div>
    ${p.status === 'approved' ? `<p class="wk-signed">✓ Approved by <b>${esc(realName(p.reviewed_by) || 'the medical supervisor')}</b>${p.reviewed_at ? ', ' + fmtDay(p.reviewed_at.slice(0, 10)) : ''}. The member sees it in the Food tab.</p>` : p.status === 'archived' ? '' : '<div class="wk-draftbar">Not approved yet · don’t share it with the member</div>'}
    ${p.review_note ? `<div class="hint wk-review-note"><b>${esc(realName(p.reviewed_by) || 'Medical supervisor')}:</b> ${esc(p.review_note)}</div>` : ''}
    <section class="panel dt-total" id="dt-total" aria-live="polite"></section>
    <div id="dt-meals" class="dt-meals"></div>
    ${editable ? `<div class="dt-addmeal"><select id="dt-slot" aria-label="Meal to add">${DIET_SLOTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><button class="btn btn-ghost" id="dt-addm">+ Add meal</button></div>` : ''}
    <section class="panel wk-meta">${editable ? `
      <div class="grid3"><label>Plan name<input name="title" maxlength="80" value="${esc(p.title)}"></label>
        <label>Goal<select name="goal">${DT_GOALS.map(g => `<option ${g === p.goal ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
        <label>Water (glasses)<input name="water" type="number" inputmode="numeric" min="1" max="30" value="${p.water}"></label>
        <label>Target kcal<input name="target_kcal" type="number" inputmode="numeric" min="1200" max="6000" step="10" value="${p.target_kcal || ''}"></label>
        <label>Start<input name="start_date" type="date" value="${p.start_date || todayISO()}"></label>
        <label>Weeks<input name="weeks" type="number" inputmode="numeric" min="1" max="52" value="${p.weeks || 4}"></label></div>
      <fieldset class="pt-access dt-health"><legend>Health conditions</legend>
        ${health.length ? `<p class="small muted" style="margin:0">Health form: ${esc(health.join(' · '))}</p>` : ''}
        <div class="chips tight">${DT_CONDITIONS.map(c => `<label class="chip"><input type="checkbox" name="cond" value="${c}" ${(p.conditions || []).includes(c) ? 'checked' : ''}>${c}</label>`).join('')}</div>
        <p class="muted small" style="margin:.2rem 0">The administrator sees these when approving. They aren’t printed on the member’s copy.</p></fieldset>
      <label>Allergies<input name="allergies" maxlength="200" value="${esc(p.allergies || '')}" placeholder="e.g. peanuts, eggs, lactose"></label>
      <label>Foods to avoid or limit<textarea name="avoid" rows="2" maxlength="600" placeholder="e.g. Cold drinks, bakery items, fried food">${esc(p.avoid || '')}</textarea></label>
      <label>Notes for the member <span class="muted small">(shown as you type them, so write in Urdu for members who read Urdu)</span><textarea name="notes" rows="2" maxlength="800" placeholder="e.g. Eat the lunch roti after training on training days">${esc(p.notes || '')}</textarea></label>`
      : `<div class="wk-facts"><div><span>Plan</span><b>${esc(p.title)}</b></div><div><span>Goal</span><b>${esc(p.goal || '–')}</b></div><div><span>Water</span><b>${p.water} glasses</b></div><div><span>Start</span><b>${p.start_date ? fmtDay(p.start_date) : '–'}</b></div><div><span>Weeks</span><b>${p.weeks || '–'}</b></div></div>
        ${p.conditions?.length ? `<div class="wk-prec"><b>Health conditions:</b> ${esc(p.conditions.join(', '))}</div>` : ''}${p.allergies ? `<div class="wk-prec"><b>Allergies:</b> ${esc(p.allergies)}</div>` : ''}${p.avoid ? `<p><b>Avoid or limit:</b> ${esc(p.avoid)}</p>` : ''}${p.notes ? `<p class="muted">${esc(p.notes)}</p>` : ''}${p.content ? `<p class="muted">${esc(p.content)}</p>` : ''}`}</section>
    <div class="wk-actions" id="dt-actions"></div></div>`;
  $('dt-back').addEventListener('click', () => { if (S.dirty && !confirm('Leave without saving the changes?')) return; back(); });
  if (editable) {
    box.querySelectorAll('.wk-meta input, .wk-meta select, .wk-meta textarea').forEach(i => i.addEventListener('input', () => { S.dirty = true; dtTotals(); }));
    $('dt-addm').addEventListener('click', () => { if (S.meals.length >= 10) return toast('A plan can have 10 meals at most', 'bad');
      const k = $('dt-slot').value, at = DIET_SLOTS.findIndex(s => s[0] === k); let i = S.meals.findIndex(m => DIET_SLOTS.findIndex(s => s[0] === m.slot) > at); if (i < 0) i = S.meals.length;
      S.meals.splice(i, 0, { slot: k, options: [{ items: [] }] }); S.dirty = true; dtMeals(); dtPick(i, 0); });
  }
  dtMeals(); dtActions();
}
const dtForm = () => { const b = DT.S.box, p = DT.S.p, g = n => b.querySelector(`.wk-meta [name=${n}]`)?.value?.trim(); if (!DT.S.editable) return p;
  return { title: g('title') || 'Diet plan', goal: g('goal'), water: Math.min(30, Math.max(1, Number(g('water')) || 8)), target_kcal: Number(g('target_kcal')) || null, start_date: g('start_date') || null, weeks: Number(g('weeks')) || null,
    allergies: g('allergies') || null, avoid: g('avoid') || null, notes: g('notes') || null, conditions: [...b.querySelectorAll('[name=cond]:checked')].map(x => x.value) }; };
function dtTotals() {
  const S = DT.S, v = dtForm(), t = dietDay(S.meals), flags = S.p.status === 'approved' || S.p.status === 'archived' ? [] : dtFlags(v, t, S.kg);
  const share = k => t.kcal ? Math.round(t[k] * (k === 'fat' ? 9 : 4) / t.kcal * 100) : 0;
  $('dt-total').innerHTML = `<div class="dt-tot"><span class="dt-k"><b>${nFmt(t.kcal)}</b> kcal a day${v.target_kcal ? ` <small class="muted">target ${nFmt(v.target_kcal)}</small>` : ''}</span>
      <span class="dt-m p"><b>${nFmt(t.protein)} g</b> protein <small>${share('protein')}%</small></span><span class="dt-m c"><b>${nFmt(t.carbs)} g</b> carbs <small>${share('carbs')}%</small></span><span class="dt-m f"><b>${nFmt(t.fat)} g</b> fat <small>${share('fat')}%</small></span>
      ${S.editable && v.target_kcal && t.kcal && Math.abs(t.kcal - v.target_kcal) > 40 ? '<button class="btn btn-ghost sm" id="dt-fit">Fit amounts to the target</button>' : ''}</div>
    ${flags.length ? `<ul class="dt-flags">${flags.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
  $('dt-fit')?.addEventListener('click', () => { S.meals = dtFit(S.meals, dtForm().target_kcal); S.dirty = true; dtMeals(); });
}
function dtMeals() {
  const S = DT.S, ed = S.editable, box = $('dt-meals');
  box.innerHTML = S.meals.map((m, i) => `<section class="panel dt-meal"><header><h3>${slotName(m.slot)}</h3>
      ${ed ? `<input type="time" data-time="${i}" value="${esc(m.time || '')}" aria-label="Time for ${slotName(m.slot)}"><button class="icon-btn danger" data-delm="${i}" aria-label="Remove ${slotName(m.slot)}">✕</button>` : m.time ? `<span class="muted small">${esc(t12s(m.time))}</span>` : ''}</header>
    ${m.options.map((o, k) => { const t = dietOption(o); return `<div class="dt-opt">${m.options.length > 1 ? `<p class="dt-or">${k ? 'Or' : 'First choice'}</p>` : ''}
      ${o.items.map((it, j) => `<div class="dt-item"><span class="dt-n"><b>${esc(it.name)}</b><small class="muted">${esc(dietAmount(it))} · ${nFmt(it.kcal * it.qty)} kcal · ${g1(it.protein * it.qty)} g protein</small></span>
        ${ed ? `<span class="dt-q"><button class="icon-btn" data-q="${i}:${k}:${j}:-1" aria-label="Less ${esc(it.name)}">−</button><b>${g1(it.qty)}</b><button class="icon-btn" data-q="${i}:${k}:${j}:1" aria-label="More ${esc(it.name)}">+</button></span><button class="icon-btn danger" data-deli="${i}:${k}:${j}" aria-label="Remove ${esc(it.name)}">✕</button>` : ''}</div>`).join('') || '<p class="muted small">No food yet.</p>'}
      <div class="dt-optf"><span class="muted small">${nFmt(t.kcal)} kcal · ${nFmt(t.protein)} g protein</span>${ed ? `<button class="link-btn small" data-addf="${i}:${k}">+ Add food</button>${k ? `<button class="link-btn small" data-delo="${i}:${k}">Remove this choice</button>` : ''}` : ''}</div></div>`; }).join('')}
    ${ed ? `${m.options.length < 3 && m.options[0].items.length ? `<button class="btn btn-ghost sm" data-addo="${i}">+ “Or” choice</button>` : ''}` : ''}</section>`).join('') || '<p class="empty">No meals yet. Add the first meal below.</p>';
  dtTotals(); if (!ed) return;
  const on = (sel, fn) => box.querySelectorAll(`[data-${sel}]`).forEach(b => b.addEventListener('click', () => { fn(b.dataset[sel].split(':').map(Number)); }));
  const ch = () => { S.dirty = true; dtMeals(); };
  on('q', ([i, k, j, d]) => { const it = S.meals[i].options[k].items[j]; it.qty = Math.min(20, Math.max(.5, it.qty + d * .5)); const y = scrollY; ch(); scrollTo(0, y); box.querySelector(`[data-q="${i}:${k}:${j}:${d}"]`)?.focus({ preventScroll: true }); });
  on('deli', ([i, k, j]) => { S.meals[i].options[k].items.splice(j, 1); ch(); });
  on('delm', ([i]) => { if (S.meals[i].options.some(o => o.items.length) && !confirm(`Remove ${slotName(S.meals[i].slot)} from the plan?`)) return; S.meals.splice(i, 1); ch(); });
  on('delo', ([i, k]) => { S.meals[i].options.splice(k, 1); ch(); });
  on('addo', ([i]) => { S.meals[i].options.push({ items: [] }); ch(); dtPick(i, S.meals[i].options.length - 1); });
  on('addf', ([i, k]) => dtPick(i, k));
  box.querySelectorAll('[data-time]').forEach(b => b.addEventListener('change', () => { S.meals[+b.dataset.time].time = b.value || null; S.dirty = true; }));
}
const t12s = t => { const [h, m] = String(t).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
// search the food list; it stays open so several foods can be added
function dtPick(i, k) {
  const S = DT.S, m = S.meals[i], foods = DT.foods || [], cats = [...new Set(foods.map(f => f.category))].sort();
  const body = openModal({ title: `Add to ${slotName(m.slot).toLowerCase()}`, body: `<div class="nu-bar-row" style="margin-top:0"><input type="search" id="dp-q" placeholder="Search foods (English or اردو)" autocomplete="off" aria-label="Search foods"><select id="dp-c" aria-label="Category"><option value="">All categories</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
    <div class="ms-list" id="dp-l"></div><p class="muted small" id="dp-in" aria-live="polite"></p><div class="btn-row end"><button class="btn btn-primary" data-close>Done</button></div>` });
  const items = m.options[k].items;
  const draw = () => { const q = $('dp-q').value.trim().toLowerCase(), c = $('dp-c').value;
    const l = foods.filter(f => (!c || f.category === c) && (!q || `${f.name} ${f.name_ur || ''}`.toLowerCase().includes(q))).slice(0, 60);
    $('dp-l').innerHTML = l.map(f => `<button type="button" class="ms-item" data-f="${f.id}"><span class="dt-n"><b>${esc(f.name)}</b><small class="muted">${esc(f.serving)} · ${nFmt(f.kcal)} kcal · ${g1(f.protein)} g protein</small></span><span aria-hidden="true">${items.some(x => x.food_id === f.id) ? '✓' : '+'}</span></button>`).join('') || '<p class="muted small">No food matches. You can add foods in the Food list tab.</p>';
    $('dp-in').textContent = items.length ? `In this meal: ${items.map(x => x.name).join(', ')}` : '';
    $('dp-l').querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { const x = items.findIndex(y => y.food_id === b.dataset.f); x >= 0 ? items.splice(x, 1) : items.push(dtItem(foods.find(f => f.id === b.dataset.f), 1)); S.dirty = true; const y = $('dp-l').scrollTop; draw(); $('dp-l').scrollTop = y; dtMeals(); })); };
  $('dp-q').addEventListener('input', debounce(draw, 120)); $('dp-c').addEventListener('change', draw); draw();
  if (matchMedia('(hover: hover)').matches) $('dp-q').focus();
}
async function dtSave() {
  const S = DT.S; if (!S.editable) return true;
  const v = dtForm();
  if (v.target_kcal && v.target_kcal < 1200) { toast('The target needs to be at least 1,200 kcal a day', 'bad'); return false; }
  const meals = S.meals.map(m => ({ ...m, options: m.options.filter(o => o.items.length) })).filter(m => m.options.length);
  const { error } = await sb.from('diet_plans').update({ ...v, meals }).eq('id', S.p.id);
  if (error) { toast(errText(error), 'bad'); return false; }
  Object.assign(S.p, v, { meals }); S.dirty = false; return true;
}
function dtActions() {
  const S = DT.S, p = S.p, owner = ME.role === 'owner', b = [], box = S.box;
  if (S.editable) b.push('<button class="btn btn-ghost" id="da-save">Save draft</button>');
  if (['draft', 'changes'].includes(p.status) && !owner) b.push('<button class="btn btn-primary" id="da-send">Send for approval</button>');
  if (owner && p.status === 'submitted') b.push('<button class="btn btn-ghost danger" id="da-return">Send back</button>');
  if (owner && S.editable) b.push('<button class="btn btn-primary" id="da-ok">Approve</button>');
  if (p.status === 'approved') b.push('<button class="btn btn-primary" id="da-pdf">Print in English</button>', '<button class="btn btn-primary" id="da-pdfu">Print in Urdu <span lang="ur">اردو</span></button>', p.members?.phone ? '<button class="btn btn-ghost wa" id="da-wa">WhatsApp</button>' : '', '<button class="btn btn-ghost" id="da-msg">Messages</button>', '<button class="btn btn-ghost" id="da-ver">Make changes (new version)</button>');
  if (S.meals.length) b.push('<button class="btn btn-ghost" id="da-tpl">Save as ready-made plan</button>');
  if ((owner || p.created_by === ME.user.id) && ['draft', 'changes'].includes(p.status)) b.push('<button class="btn btn-ghost danger" id="da-del">Delete draft</button>');
  $('dt-actions').innerHTML = `${p.status === 'submitted' && !owner ? '<p class="muted small">Waiting for the medical supervisor. You can change it again if it’s sent back.</p>' : S.editable && !owner ? '<p class="muted small">The member sees it, and you can print it, once the medical supervisor approves it.</p>' : ''}<div class="btn-row wrap end">${b.join('')}</div>`;
  const on = (id, l, fn) => $(id)?.addEventListener('click', e => busy(e.currentTarget, l, fn));
  on('da-save', 'Saving…', async () => { if (await dtSave()) toast('Draft saved', 'good'); });
  on('da-send', 'Sending…', async () => { if (!(await dtSave())) return; const { error } = await sb.from('diet_plans').update({ status: 'submitted' }).eq('id', p.id); if (error) return toast(errText(error), 'bad'); toast('Sent to the medical supervisor for approval', 'good'); DT.id = null; dtPane(box); });
  $('da-ok')?.addEventListener('click', () => dtReview(true)); $('da-return')?.addEventListener('click', () => dtReview(false));
  $('da-pdf')?.addEventListener('click', () => printDiet(p)); $('da-pdfu')?.addEventListener('click', () => printDiet(p, 'ur')); $('da-wa')?.addEventListener('click', () => dietWa(p)); $('da-msg')?.addEventListener('click', () => openCoach({ id: p.member_id, full_name: p.members?.full_name }));
  on('da-ver', 'Copying…', async () => { const { data, error } = await sb.rpc('new_diet_version', { p_plan: p.id }); if (error) return toast(errText(error), 'bad'); DT.id = data; dtPane(box); });
  on('da-del', 'Deleting…', async () => { if (!confirm('Delete this draft?')) return; const { error } = await sb.from('diet_plans').delete().eq('id', p.id); if (error) return toast(errText(error), 'bad'); toast('Draft deleted', 'good'); DT.id = null; dtPane(box); });
  $('da-tpl')?.addEventListener('click', () => {
    const body = openModal({ title: 'Save as ready-made plan', body: `<form id="dt-tf" class="form" novalidate><p class="muted small" style="margin-top:0">Only the meals are saved, not the member’s details. Your team can start new plans from it.</p><label>Name<input name="name" maxlength="60" value="${esc(p.goal || 'Our plan')}"></label><div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="dt-ts">Save</button></div></form>` });
    body.querySelector('form').addEventListener('submit', async e => { e.preventDefault(); const name = e.target.name.value.trim(); if (name.length < 2) return toast('Give it a name', 'bad');
      await busy($('dt-ts'), 'Saving…', async () => { const meals = S.meals.map(m => ({ ...m, options: m.options.filter(o => o.items.length) })).filter(m => m.options.length); const { error } = await sb.from('diet_templates').insert({ name, goal: dtForm().goal, meals }); if (error) return toast(errText(error), 'bad'); closeModal(); toast('Saved as a ready-made plan', 'good'); }); });
  });
}
function dtReview(ok) {
  const S = DT.S, p = S.p, flags = ok ? dtFlags(dtForm(), dietDay(S.meals), S.kg) : [];
  const body = openModal({ title: ok ? 'Approve diet plan' : 'Send back', body: `<form class="form" novalidate><p class="muted" style="margin-top:0">${esc(p.members?.full_name || '')} · ${esc(dtForm().title)}</p>
    ${flags.length ? `<ul class="dt-flags">${flags.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <label>${ok ? 'Note <span class="muted small">(optional, for the trainer)</span>' : 'What needs changing *'}<textarea name="note" rows="3" maxlength="400"></textarea></label>
    ${ok ? '<p class="muted small">Approving locks the plan, shows it to the member in the Food tab, and sets their daily goals to match.</p>' : ''}
    <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn ${ok ? 'btn-primary' : 'btn-ghost danger'}" id="dt-rv">${ok ? 'Approve' : 'Send back'}</button></div></form>` });
  body.querySelector('form').addEventListener('submit', async e => { e.preventDefault(); const note = e.target.note.value.trim(); if (!ok && !note) return toast('Write what needs changing', 'bad');
    await busy($('dt-rv'), ok ? 'Approving…' : 'Sending…', async () => { if (!(await dtSave())) return;
      const { error } = await sb.rpc('review_diet', { p_plan: p.id, p_approve: ok, p_note: note || null }); if (error) return toast(errText(error), 'bad');
      closeModal(); toast(ok ? 'Diet plan approved' : 'Sent back', 'good'); if (!ok) DT.id = null; dtPane(S.box); dtBadge().catch(() => {}); }); });
}

/* ---------------- print and WhatsApp (approved plans only) ---------------- */
const DT_PRINT_CSS = `
    .facts.five { grid-template-columns: 1.5fr repeat(4, 1fr); } .mac { font-size: 18px !important; font-weight: 900; } .mac small { font-size: 10px; font-weight: 600; color: #6c6d75; }
    .meal { break-inside: avoid; border: 1px solid #e3e3e8; border-radius: 12px; overflow: hidden; margin: 0 0 9px; }
    .meal .opts { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; } .meal .opt { padding: 8px 12px 9px; } .meal .opt + .opt { border-left: 1px dashed #c9c9d1; background: #fbfbfc; }
    .meal .or { display: block; font-size: 10px; font-weight: 800; color: #8a6100; margin-bottom: 3px; } .meal ul { list-style: none; margin: 0; padding: 0; }
    .meal li { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; border-bottom: 1px solid #f0f0f3; } .meal li:last-child { border-bottom: 0; } .meal li b { white-space: nowrap; }
    .meal .sum { color: #6c6d75; font-size: 10px; margin-top: 4px; }`;
function dietHTMLForPrint(p, plus) {
  const t = dietDay(p.meals), end = p.start_date && p.weeks ? addDaysISO(p.start_date, p.weeks * 7 - 1) : null, fact = printFact;
  const item = i => `<li><span>${esc(i.name)}</span><b>${esc(dietAmount(i))}</b></li>`;
  return printShell(p, { title: p.title, sub: 'Personal diet plan', css: DT_PRINT_CSS },
  `<div class="facts five"><div class="fact goal"><span>Goal</span><b>${esc(p.goal || '–')}</b></div>
    <div class="fact"><span>Calories a day</span><b class="mac">${nFmt(t.kcal)}</b></div><div class="fact"><span>Protein</span><b class="mac">${nFmt(t.protein)} <small>g</small></b></div><div class="fact"><span>Carbs</span><b class="mac">${nFmt(t.carbs)} <small>g</small></b></div><div class="fact"><span>Fat</span><b class="mac">${nFmt(t.fat)} <small>g</small></b></div></div>
  <div class="facts">${fact('Starts', p.start_date ? fmtDay(p.start_date) : '')}${fact('Ends', end ? fmtDay(end) : '')}${fact('Water', `${p.water} glasses a day`)}${fact('Version', p.version)}</div>
  ${p.allergies ? `<div class="box prec"><b>⚕ Allergies:</b> ${esc(p.allergies)}</div>` : ''}
  ${p.meals.map(m => `<section class="meal"><div class="day-h"><b>${slotName(m.slot)}</b><span class="c">${m.time ? esc(t12s(m.time)) + ' · ' : ''}${nFmt(dietOption(m.options[0]).kcal)} kcal</span></div>
    <div class="opts">${m.options.map((o, k) => { const x = dietOption(o); return `<div class="opt">${m.options.length > 1 ? `<span class="or">${k ? 'Or' : 'First choice'}</span>` : ''}<ul>${o.items.map(item).join('')}</ul>${m.options.length > 1 || x.protein >= 1 ? `<div class="sum">${nFmt(x.kcal)} kcal · ${nFmt(x.protein)} g protein</div>` : ''}</div>`; }).join('')}</div></section>`).join('')}
  ${p.avoid ? `<div class="box prec"><b>Avoid or limit:</b> ${esc(p.avoid)}</div>` : ''}${p.notes ? `<div class="box note">${esc(p.notes)}</div>` : ''}
  <p class="small-note">Totals count the first choice of each meal. Calories are for typical home portions: a good guide, not exact. If you feel unwell, start a new medicine or have a health problem, stop and ask before carrying on.</p>`, plus, 'diet');
}
// the same plan in Urdu, right to left; the meals and amounts come from the same plan
function dietHTMLForPrintUr(p, plus) {
  const t = dietDay(p.meals), end = p.start_date && p.weeks ? addDaysISO(p.start_date, p.weeks * 7 - 1) : null, fact = printFact, opts = m => m.options.length > 1;
  const free = (x, keep) => isUrdu(x) ? esc(x) : urWords(x, keep), gm = v => `<b class="mac">${nFmt(v)} <small>گرام</small></b>`;
  return printShell(p, { title: p.title, sub: 'ذاتی غذائی پلان', lang: 'ur', css: DT_PRINT_CSS + `
    .ur .meal .opt { padding: 2px 12px 5px; } .ur .meal .opt + .opt { border-left: 0; border-right: 1px dashed #c9c9d1; } .ur .meal .or { font-size: 11px; margin: 0; } .ur .meal li { padding: 0; } .ur .meal .sum { font-size: 10.5px; margin: 0; } .ur .mac { line-height: 1.5 !important; font-size: 18px !important; }` },
  `<div class="facts five"><div class="fact goal"><span>مقصد</span><b>${esc(urGoal(p.goal))}</b></div>
    <div class="fact"><span>روزانہ کیلوریز</span><b class="mac">${nFmt(t.kcal)}</b></div><div class="fact"><span>پروٹین</span>${gm(t.protein)}</div><div class="fact"><span>کاربز (نشاستہ)</span>${gm(t.carbs)}</div><div class="fact"><span>چکنائی</span>${gm(t.fat)}</div></div>
  <div class="facts">${fact('شروع', p.start_date ? urDay(p.start_date) : '')}${fact('اختتام', end ? urDay(end) : '')}${fact('پانی', `دن میں ${p.water} گلاس`)}${fact('ورژن', p.version)}</div>
  ${p.allergies ? `<div class="box prec"><b>⚕ الرجی:</b> ${free(p.allergies, true)}</div>` : ''}
  ${p.meals.map(m => `<section class="meal"><div class="day-h"><b>${UR_SLOTS[m.slot] || slotName(m.slot)}</b><span class="c">${m.time ? urTime(m.time) + ' · ' : ''}${nFmt(dietOption(m.options[0]).kcal)} کیلوریز</span></div>
    <div class="opts">${m.options.map((o, k) => { const x = dietOption(o); return `<div class="opt">${opts(m) ? `<span class="or">${k ? 'یا' : 'پہلا انتخاب'}</span>` : ''}<ul>${o.items.map(i => `<li><span>${urName(i)}</span><b>${dietAmountUr(i)}</b></li>`).join('')}</ul><div class="sum">${nFmt(x.kcal)} کیلوریز · ${nFmt(x.protein)} گرام پروٹین</div></div>`; }).join('')}</div></section>`).join('')}
  ${p.avoid ? `<div class="box prec"><b>پرہیز کریں یا کم کھائیں:</b> ${free(p.avoid)}</div>` : ''}${p.notes ? `<div class="box note" dir="auto">${esc(p.notes)}</div>` : ''}
  <p class="small-note">کل مقدار میں ہر کھانے کا پہلا انتخاب شامل ہے۔ کیلوریز گھر کے عام کھانوں کے حساب سے ہیں، اس لیے یہ اندازہ ہے، بالکل درست عدد نہیں۔ اگر طبیعت خراب ہو، نئی دوا شروع کریں یا صحت کا کوئی مسئلہ ہو تو پلان روک دیں اور آگے بڑھنے سے پہلے پوچھیں۔</p>`, plus, 'diet');
}
async function printDiet(p, lang) {
  if (p.status !== 'approved') return toast('Only approved plans can be printed.', 'bad');
  openPrint(p.member_id, plus => (lang === 'ur' ? dietHTMLForPrintUr : dietHTMLForPrint)(p, plus));
}
function dietWa(p) {
  const t = dietDay(p.meals), line = o => o.items.map(i => `${i.name}: ${dietAmount(i)}`).join('\n');
  const text = `${ME.gym?.name || 'Giants Gym'} · Your diet plan\n${p.title}: about ${nFmt(t.kcal)} kcal and ${nFmt(t.protein)} g protein a day\n\n` + p.meals.map(m => `*${slotName(m.slot)}${m.time ? ' (' + t12s(m.time) + ')' : ''}*\n${m.options.map(line).join('\n_or_\n')}`).join('\n\n') +
    `\n\nWater: ${p.water} glasses a day${p.allergies ? `\n⚠️ Allergies: ${p.allergies}` : ''}${p.avoid ? `\nAvoid or limit: ${p.avoid}` : ''}${p.notes ? `\n${p.notes}` : ''}\n\nApproved by ${realName(p.reviewed_by) || 'the medical supervisor'}. It’s also in your member app: ${MEMBER_APP_URL()}`;
  window.open(`https://wa.me/${(p.members?.phone || '').replace(/\D/g, '').replace(/^0/, '92')}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

/* ---------------- messages with members (Giants Plus) ---------------- */
const CO = { q: '', wait: false, list: [] };
VIEWS.messages = {
  title: 'Messages',
  async render(el) {
    if (!nuCanSee()) { el.innerHTML = '<p class="muted">Only the administrator, managers and trainers can see messages.</p>'; return; }
    el.innerHTML = `<div class="wk-filters"><input type="search" id="co-q" placeholder="Search member" value="${esc(CO.q)}" aria-label="Search messages"><button class="btn btn-primary" id="co-new">+ New message</button></div>
      <div class="chips tight dt-chips" role="group" aria-label="Show"><button class="chip" data-cow="">All</button><button class="chip" data-cow="1">Waiting for a reply</button></div>
      <div id="co-list"><div class="charging"><span></span></div></div>
      <p class="muted small">Members with Giants Plus can ask about their workout or diet plan. Their trainer answers here, and the member reads it in the app.</p>`;
    $('co-q').addEventListener('input', e => { CO.q = e.target.value; coachDraw(); });
    el.querySelectorAll('[data-cow]').forEach(b => b.addEventListener('click', () => { CO.wait = !!b.dataset.cow; coachDraw(); }));
    $('co-new').addEventListener('click', () => memberSearch('Message to…', m => openCoach(m)));
    await coachLoad();
  },
};
async function coachLoad() {
  const { data, error } = await sb.rpc('coach_threads'), box = $('co-list'); if (!box) return;
  if (error) { if (!CO.list.length) box.innerHTML = `<p class="muted">${dtMissing(error) ? DT_SETUP.replace('diet plans', 'messages') : esc(errText(error))}</p>`; return; }
  CO.list = data || []; coachDraw(); dtBadge().catch(() => {});
}
function coachDraw() {
  const box = $('co-list'); if (!box) return;
  const q = CO.q.trim().toLowerCase(), n = CO.list.filter(t => !t.me).length;
  document.querySelectorAll('[data-cow]').forEach(b => { b.classList.toggle('on', !!b.dataset.cow === CO.wait); if (b.dataset.cow) b.innerHTML = `Waiting for a reply <b>${n}</b>`; });
  const L = CO.list.filter(t => (!CO.wait || !t.me) && (!q || `${t.name} ${t.code || ''}`.toLowerCase().includes(q)));
  box.innerHTML = L.length ? `<div class="wk-list">${L.map(t => `<button class="wk-card" data-co="${t.member_id}"><span class="wk-av sec-${t.section || 'gents'}">${esc(initials(t.name))}</span><span class="wk-main"><strong>${esc(t.name)}</strong><span class="small co-last ${t.new ? '' : 'muted'}">${t.me ? 'Gym: ' : ''}${esc(t.last)}</span><span class="muted small">${t.trainer ? `Trainer: ${esc(t.trainer)} · ` : ''}${notifAgo(t.at)}</span></span>${t.new ? `<span class="pill pill-yellow">${t.new} new</span>` : ''}</button>`).join('')}</div>`
    : `<p class="empty">${!CO.list.length ? 'No messages yet. Tap “New message” to write to a member.' : CO.wait && !q ? 'Every message has been answered.' : 'No member matches.'}</p>`;
  box.querySelectorAll('[data-co]').forEach(b => b.addEventListener('click', () => openCoach({ id: b.dataset.co, full_name: CO.list.find(t => t.member_id === b.dataset.co).name })));
}
// new messages appear by themselves while the app is open
setInterval(() => { if (document.hidden || typeof ME === 'undefined' || !ME?.role || !nuCanSee()) return; $('co-list') ? coachLoad() : dtBadge().catch(() => {}); }, 60000);
const CO_TOPIC = { workout: 'Workout plan', diet: 'Diet plan' };
const coBubble = x => `<div class="co-m ${x.me ? 'me' : ''} ${x.wait ? 'wait' : ''}">${CO_TOPIC[x.topic] ? `<em>${CO_TOPIC[x.topic]}</em>` : ''}<p dir="auto">${esc(x.body)}</p><small>${x.wait ? 'Sending…' : `${x.me ? esc(x.by || 'Staff') + ' · ' : ''}${notifAgo(x.at)}${x.me ? ` · ${x.read ? '<b class="co-seen">Seen</b>' : 'Sent'}` : ''}`}</small></div>`;
async function openCoach(m) {
  const title = `Messages · ${esc(m.full_name)}`, wait = '<div class="charging"><span></span></div>';
  const body = $('modal') ? setModal(title, wait) : openModal({ title, body: wait, onClose: () => { CO.open = null; $('co-list') ? coachLoad() : dtBadge().catch(() => {}); } });
  let items = [];
  // only the bubbles are redrawn, so a half-typed reply is never lost
  const paint = (extra, jump) => { const c = $('co-box'); if (!c) return; const low = c.scrollHeight - c.scrollTop - c.clientHeight < 80;
    c.innerHTML = [...items, ...(extra ? [extra] : [])].map(coBubble).join('') || '<p class="muted small">No messages yet.</p>'; if (low || jump) c.scrollTop = c.scrollHeight; };
  const load = async first => {
    const { data: d, error } = await sb.rpc('coach_thread', { p_member: m.id });
    if (!body.isConnected || (CO.open && CO.open.id !== m.id)) return;
    if (error) { if (first) body.innerHTML = `<p class="muted">${error.code === '42501' ? 'You can message members on personal training with you.' : dtMissing(error) ? DT_SETUP.replace('diet plans', 'messages') : esc(errText(error))}</p>`; return; }
    items = d.items;
    if (first) {
      body.innerHTML = `<div class="co-box" id="co-box" aria-live="polite"></div>
        ${d.plus && d.login ? '<form id="co-f" class="co-f" novalidate><textarea name="b" rows="2" maxlength="1000" dir="auto" placeholder="Write a message" aria-label="Message"></textarea><button class="btn btn-primary" id="co-go">Send</button></form>' : `<p class="hint">${d.login ? 'This member doesn’t have Giants Plus, so they can’t read messages in the app.' : 'This member doesn’t have a member app login yet.'}</p>`}`;
      const f = $('co-f');
      f?.addEventListener('submit', async e => { e.preventDefault(); const t = f.b.value.trim(), go = $('co-go'); if (!t || go.disabled) return; const topic = [...items].reverse().find(x => !x.me)?.topic || 'general';
        go.disabled = true; f.b.value = ''; paint({ me: true, topic, body: t, wait: true }, true);
        const { error: e2 } = await sb.rpc('coach_reply', { p_member: m.id, p_body: t, p_topic: topic }).then(r => r, x => ({ error: x }));
        go.disabled = false; if (e2) { paint(null, true); f.b.value = f.b.value ? `${t}\n${f.b.value}` : t; return toast(errText(e2), 'bad'); }
        await load(); });
      // on a computer, Enter sends and Shift+Enter starts a new line
      f?.b.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); f.requestSubmit(); } });
    }
    if (!document.querySelector('#co-box .wait') || !$('co-go')?.disabled) paint(null, first);
  };
  CO.open = { id: m.id, load };
  load(true);
}
// live: a new message or "Seen" arrives at once (089); without it the checks below still catch up
function coachLive() {
  if (!nuCanSee() || window.__coachCh) return;
  let t; const go = () => { clearTimeout(t); t = setTimeout(coachCatchUp, 150); };
  try { window.__coachCh = sb.channel('gym-coach').on('postgres_changes', { event: '*', schema: 'public', table: 'coach_messages', filter: `gym_id=eq.${ME.gym?.id || ME.gymRow?.id}` }, go).subscribe(); } catch (_) {}
}
function coachCatchUp() {
  if (document.hidden || !ME.role || !nuCanSee()) return;      // unseen on a sleeping screen is not "Seen"
  if (CO.open && $('co-box')) CO.open.load();
  $('co-list') ? coachLoad() : dtBadge().catch(() => {});
}
document.addEventListener('visibilitychange', coachCatchUp);
setInterval(() => { if (CO.open && $('co-box') && !document.hidden) CO.open.load(); }, 15000);
// member card: their diet plan and messages
async function memberDietBlock(mem, box) {
  const { data, error } = await sb.from('diet_plans').select('id, title, status, kcal, version').eq('member_id', mem.id).neq('status', 'archived').order('updated_at', { ascending: false });
  if (error || !box.isConnected) return;
  const p = (data || []).find(x => x.status === 'approved') || data?.[0], row = document.createElement('div');
  row.className = 'mapp-box nu-mem';
  row.innerHTML = `<span><strong>Diet plan</strong><br><span class="muted small">${p ? `${esc(p.title)}${p.kcal ? ` · ${nFmt(p.kcal)} kcal` : ''} · ${DT_STATUS[p.status][0]}` : 'No diet plan yet'}</span></span><span class="btn-row"><button class="btn btn-ghost sm" data-a="m">Messages</button><button class="btn btn-ghost sm" data-a="p">${p ? 'Open plan' : 'Make a plan'}</button></span>`;
  box.after(row);
  row.querySelector('[data-a=p]').addEventListener('click', () => { if (!p) return dtNew(mem); closeModal(); openDiet(p.id); });
  row.querySelector('[data-a=m]').addEventListener('click', () => openCoach(mem));
}
