// Member app: Food tab — food diary like MyFitnessPal, with a Pakistani food list (Giants Plus).
// Needs 054_nutrition.sql and js/nutri.js.
const FD = { day: null, rows: [], water: 0, goals: undefined, foods: null, recent: [], loading: false, err: '', seq: 0, week: null };

// show in the open popup, or open one
const fdSheet = (title, html) => $('modal') ? setModal(title, html) : openModal({ title, body: html });
const fdToday = () => MB.data?.member?.today || isoLocal(Date.now());
function fdDayLabel(d) {
  const t = fdToday();
  if (d === t) return 'Today'; if (d === isoAdd(t, -1)) return 'Yesterday'; if (d === isoAdd(t, 1)) return 'Tomorrow';
  return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

async function fdLoad() {
  const D = MB.data, me = D.member.id, day = FD.day || (FD.day = fdToday()), seq = ++FD.seq;
  FD.loading = true; FD.err = '';
  try {
    const qs = [
      sb.from('food_log').select('*').eq('member_id', me).eq('day', day).order('created_at'),
      sb.from('water_log').select('glasses').eq('member_id', me).eq('day', day).maybeSingle(),
      FD.goals === undefined ? sb.from('nutrition_goals').select('*').eq('member_id', me).maybeSingle() : null,
      FD.foods ? null : sb.from('foods').select('id, name, name_ur, category, serving, grams, kcal, protein, carbs, fat, fiber, sugar, sodium_mg, member_id, gym_id').eq('active', true).order('name').limit(2000),
      sb.from('food_log').select('food_id, name, created_at').eq('member_id', me).not('food_id', 'is', null).gte('day', isoAdd(fdToday(), -30)).order('created_at', { ascending: false }).limit(200),
    ];
    const [lg, wt, gl, fs, rc] = await Promise.all(qs.map(q => q || Promise.resolve(null)));
    if (seq !== FD.seq) return;
    if (lg.error) throw lg.error;
    FD.rows = lg.data || []; FD.water = wt?.data?.glasses || 0;
    if (gl) FD.goals = gl.data || null;
    if (fs) FD.foods = fs.data || [];
    const seen = new Set(); FD.recent = (rc?.data || []).filter(r => !seen.has(r.food_id) && seen.add(r.food_id)).slice(0, 25).map(r => r.food_id);
  } catch (e) {
    FD.err = /food_log|schema cache|does not exist/i.test(e.message || '') ? 'The food diary isn’t switched on yet. Ask the gym.' : (e.message || String(e));
  }
  FD.loading = false;
  if (MB.tab === 'food') draw();
}

/* ---------- my diet plan (087): made by the trainer, approved by the administrator ---------- */
async function fdDietLoad() {
  if (FD.dietBusy) return; FD.dietBusy = true;
  const { data, error } = await sb.rpc('member_diet'); FD.dietBusy = false;
  FD.diet = error ? { has: false } : data || { has: false };
  if (FD.diet.has && !FD.view) FD.view = 'plan';
  if (MB.tab === 'food') draw();
}
const fdHasPlan = () => !!(FD.diet?.has && !(FD.diet.locked && plusBlocked(MB.data)));
const fdSeg = () => fdHasPlan() ? `<div class="seg mb-sub fd-seg" role="tablist">${[['plan', 'My diet plan'], ['diary', 'Food diary']].map(([k, l]) => `<button data-fd-view="${k}" aria-selected="${FD.view === k}">${l}</button>`).join('')}</div>` : '';
// is this choice already in today's diary? (each diary entry counts once)
function fdPlanDone(meals) {
  const left = {}; (FD.day === fdToday() ? FD.rows || [] : []).forEach(r => { (left[`${r.meal}|${r.food_id || r.name}`] ||= []).push(r.id); });
  return meals.map(m => { const meal = slotMeal(m.slot); for (let k = 0; k < m.options.length; k++) { const its = m.options[k].items, take = its.map(i => left[`${meal}|${i.food_id || i.name}`]?.[0]);
    if (its.length && take.every(Boolean) && new Set(take).size === its.length) { its.forEach(i => left[`${meal}|${i.food_id || i.name}`].shift()); return { k, ids: take }; } } return null; });
}
// the plan's words, English and Urdu
const FD_T = {
  en: { kcal: 'kcal', protein: 'protein', carbs: 'carbs', fat: 'fat', g: 'g', first: 'First choice', or: 'Or', ate: 'I ate this', undo: '✓ Eaten · undo', allergies: 'Allergies:', water: 'Water:', avoid: 'Avoid or limit:', all: 'Every meal done today. Well done!', some: (n, m) => `${n} of ${m} meals eaten today`, glasses: n => `${n} glasses a day` },
  ur: { kcal: 'کیلوریز', protein: 'پروٹین', carbs: 'کاربز', fat: 'چکنائی', g: 'گرام', first: 'پہلا انتخاب', or: 'یا', ate: 'کھا لیا', undo: '✓ کھا لیا · واپس کریں', allergies: 'الرجی:', water: 'پانی:', avoid: 'پرہیز کریں یا کم کھائیں:', all: 'آج کے تمام کھانے مکمل۔ شاباش!', some: (n, m) => `آج ${m} میں سے ${n} کھانے مکمل`, glasses: n => `دن میں ${n} گلاس` },
};
function fdPlanHTML(D) {
  const X = FD.diet, p = X.plan;
  if (X.locked) return `<section class="mb-card"><h2>Your diet plan is ready</h2><p style="margin:0">Your trainer has made you a diet plan. Open it with ${esc(plusName(D))}, tick off each meal and ask your trainer about it.</p></section>${lockedHTML(D, 'diet')}`;
  if (!FD.lang) { try { FD.lang = localStorage.getItem('gg-m-dietlang') === 'ur' ? 'ur' : 'en'; } catch (_) { FD.lang = 'en'; } }
  const ur = FD.lang === 'ur', T = FD_T[FD.lang], done = X.log ? fdPlanDone(p.meals) : p.meals.map(() => null), n = done.filter(Boolean).length;
  const t12f = t => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
  const grams = v => `<b>${nFmt(v)}${ur ? '' : ' g'}</b>`, gl = k => ur ? `${T[k]} (${T.g})` : T[k], sum = x => ur ? `${nFmt(x.kcal)} ${T.kcal}، ${nFmt(x.protein)} گرام ${T.protein}` : `${nFmt(x.kcal)} kcal, ${nFmt(x.protein)} g protein`;
  return `<div class="my-langrow"><div class="seg my-lang" role="tablist" aria-label="Diet plan language">${[['en', 'English'], ['ur', '<span lang="ur">اردو</span>']].map(([k, l]) => `<button data-my-lang="${k}" aria-selected="${FD.lang === k}">${l}</button>`).join('')}</div></div>
    <div class="${ur ? 'my-ur' : ''}" ${ur ? 'lang="ur" dir="rtl"' : ''}>
    <section class="mb-card my-head"><h2>${esc(ur ? urTitle(p) : p.title)}</h2>
      <div class="my-tot"><span><b>${nFmt(p.kcal)}</b>${T.kcal}</span><span>${grams(p.protein)}${gl('protein')}</span><span>${grams(p.carbs)}${gl('carbs')}</span><span>${grams(p.fat)}${gl('fat')}</span></div>
      ${X.log ? `<div class="nu-kbar"><i style="width:${p.meals.length ? Math.round(n / p.meals.length * 100) : 0}%"></i></div><p class="muted small" style="margin:.4rem 0 0" aria-live="polite">${n === p.meals.length ? T.all : T.some(n, p.meals.length)}</p>` : ''}
      ${p.allergies ? `<p class="mb-note"><b>${T.allergies}</b> ${ur ? urWords(p.allergies, true) : esc(p.allergies)}</p>` : ''}</section>
    ${p.meals.map((m, i) => { const d = done[i]; return `<section class="mb-card my-meal ${d ? 'done' : ''}"><div class="my-mh"><h2>${ur ? UR_SLOTS[m.slot] || slotName(m.slot) : slotName(m.slot)}</h2>${m.time ? `<span class="muted small">${ur ? urTime(m.time) : t12f(m.time)}</span>` : ''}</div>
      ${m.options.map((o, k) => d && d.k !== k ? '' : `<div class="my-opt">${m.options.length > 1 && !d ? `<p class="my-or">${k ? T.or : T.first}</p>` : ''}<ul>${o.items.map(it => `<li><span>${ur ? urName(it) : esc(it.name)}</span><b>${ur ? dietAmountUr(it) : esc(dietAmount(it))}</b></li>`).join('')}</ul>
        <div class="my-f"><span class="muted small">${sum(dietOption(o))}</span>${X.log ? (d ? `<button class="btn btn-ghost sm" data-my-undo="${i}">${T.undo}</button>` : `<button class="btn ${k ? 'btn-ghost' : 'btn-primary'} sm" data-my-eat="${i}:${k}">${T.ate}</button>`) : ''}</div></div>`).join('')}</section>`; }).join('')}
    <section class="mb-card"><p style="margin:0"><b>${T.water}</b> ${T.glasses(p.water)}</p>${p.avoid ? `<p><b>${T.avoid}</b> ${ur ? urWords(p.avoid) : esc(p.avoid)}</p>` : ''}${p.notes ? `<p dir="auto">${esc(p.notes)}</p>` : ''}
      <p class="muted small" style="margin-bottom:0">${ur ? `یہ پلان <bdi dir="ltr">${esc(X.by || 'Giants Gym')}</bdi> نے بنایا اور میڈیکل سپروائزر نے ${p.approved_at ? `${urDay(p.approved_at)} کو ` : ''}منظور کیا۔ اگر طبیعت خراب ہو، نئی دوا شروع کریں یا صحت کا کوئی مسئلہ ہو تو پلان روک دیں اور پہلے پوچھیں۔`
        : `Made by ${esc(X.by || 'your trainer')}, approved by the medical supervisor${p.approved_at ? ` on ${dayFmt(p.approved_at)}` : ''}. If you feel unwell, start a new medicine or have a health problem, stop and ask first.`}</p></section></div>
    ${X.log ? '' : planPlusHTML(D, 'diet')}${coachBtnHTML(D, 'diet')}`;
}
async function fdEat(i, k, btn) {
  const m = FD.diet.plan.meals[i], meal = slotMeal(m.slot);
  await busy(btn, 'Saving…', async () => {
    const rows = m.options[k].items.map(it => { const v = foodFor(it, it.qty), r = x => x == null ? null : nRound(x, 1);
      return { member_id: MB.data.member.id, day: fdToday(), meal, food_id: it.food_id || null, name: it.name, serving: it.serving, qty: it.qty, kcal: r(v.kcal) || 0, protein: r(v.protein) || 0, carbs: r(v.carbs) || 0, fat: r(v.fat) || 0, fiber: r(v.fiber), sugar: r(v.sugar), sodium_mg: r(v.sodium_mg) }; });
    const { error } = await sb.from('food_log').insert(rows);
    if (error) return toast(errText(error), 'bad');
    buzz(15); toast(`${slotName(m.slot)} added to your food diary`, 'good'); FD.day = fdToday(); await fdLoad();
  });
}
async function fdUneat(i, btn) {
  const d = fdPlanDone(FD.diet.plan.meals)[i]; if (!d) return;
  await busy(btn, '…', async () => { const { error } = await sb.from('food_log').delete().in('id', d.ids); if (error) return toast(errText(error), 'bad'); await fdLoad(); });
}
function wireFdPlan(r) {
  r.querySelectorAll('[data-my-lang]').forEach(b => b.addEventListener('click', () => { FD.lang = b.dataset.myLang; try { localStorage.setItem('gg-m-dietlang', FD.lang); } catch (_) {} draw(); }));
  r.querySelectorAll('[data-fd-view]').forEach(b => b.addEventListener('click', () => { FD.view = b.dataset.fdView; if (FD.view === 'plan' && FD.day !== fdToday()) { FD.day = fdToday(); FD.goals !== undefined && fdLoad(); } draw(); }));
  r.querySelectorAll('[data-my-eat]').forEach(b => b.addEventListener('click', () => { const [i, k] = b.dataset.myEat.split(':').map(Number); fdEat(i, k, b); }));
  r.querySelectorAll('[data-my-undo]').forEach(b => b.addEventListener('click', () => fdUneat(+b.dataset.myUndo, b)));
}

function foodHTML(D) {
  if (FD.diet === undefined) fdDietLoad();
  if (fdHasPlan() && FD.view === 'plan') {
    if (FD.diet.log && !FD.err) { if (!FD.day) FD.day = fdToday(); if (FD.goals === undefined && !FD.loading) fdLoad(); }
    return `<h1 class="mb-h">Food</h1>${fdSeg()}${fdPlanHTML(D)}`;
  }
  if (plusLocked(D, 'nutrition')) return `<h1 class="mb-h">Food</h1>${fdSeg()}${lockedHTML(D, 'nutrition')}${ladyPromo(D) && !isOnl(D) && !SELF && D.plus.diet && !fdHasPlan() ? lockedLook(D, 'diet') : ''}
    ${plusBlocked(D) || (ladyPromo(D) && !isOnl(D) && !SELF) ? '' : `<section class="mb-card"><h2>What you get</h2><ul class="nu-perks">${D.plus?.diet ? '<li>Follow a diet plan made by your trainer and approved by our medical supervisor</li>' : ''}${D.plus?.coach ? '<li>Ask your trainer about your plan by message</li>' : ''}<li>Log breakfast, lunch, dinner and snacks from a list of Pakistani foods</li><li>See calories, protein, carbs and fat against your daily goal</li><li>Track water and see your week</li></ul></section>`}`;
  if (!FD.day) FD.day = fdToday();
  if (FD.err) return `<h1 class="mb-h">Food</h1><section class="mb-card"><p>${esc(FD.err)}</p><button class="btn btn-ghost" id="fd-retry">Try again</button></section>`;
  if (FD.goals === undefined) { if (!FD.loading) fdLoad(); return `<h1 class="mb-h">Food</h1><div class="charging"><span></span></div>`; }
  const G = FD.goals, tot = nutriTotals(FD.rows), R = remainingParts(G, tot), today = fdToday();
  const water = G?.water || 8;
  return `
    <div class="nu-head">
      <h1 class="mb-h">Food</h1>
      <div class="nu-day" role="group" aria-label="Day">
        <button class="icon-btn" data-fd-day="-1" aria-label="Previous day">${ic('<path d="m15 18-6-6 6-6"/>')}</button>
        <button class="nu-day-lbl" id="fd-pick" aria-label="Choose a day">${fdDayLabel(FD.day)}</button>
        <button class="icon-btn" data-fd-day="1" aria-label="Next day" ${FD.day >= today ? 'disabled' : ''}>${ic('<path d="m9 18 6-6-6-6"/>')}</button>
        <input type="date" id="fd-date" max="${today}" value="${FD.day}" hidden>
      </div>
    </div>
    ${fdSeg()}
    ${G ? `<section class="nu-sum ${R.over ? 'over' : ''}" aria-label="Calories remaining">
        <div class="nu-left"><b data-count="${Math.abs(R.left)}">${nFmt(Math.abs(R.left))}</b><span>${R.over ? 'kcal over' : 'kcal remaining'}</span></div>
        <div class="nu-eq" aria-hidden="true"><span><b>${nFmt(R.goal)}</b>Goal</span><i>−</i><span><b>${nFmt(R.food)}</b>Food</span><i>=</i><span><b>${R.over ? '−' : ''}${nFmt(Math.abs(R.left))}</b>Left</span></div>
        <div class="nu-kbar"><i style="width:${Math.min(100, R.goal ? R.food / R.goal * 100 : 0).toFixed(1)}%"></i></div>
        <div class="nu-macros">${macroBar('Protein', tot.protein, G.protein_g, 'p')}${macroBar('Carbs', tot.carbs, G.carbs_g, 'c')}${macroBar('Fat', tot.fat, G.fat_g, 'f')}</div>
        ${G.set_by === 'staff' ? `<p class="nu-by">Goals set by ${esc(G.set_by_name || 'your trainer')}${G.note ? `: “${esc(G.note)}”` : ''}</p>` : ''}
      </section>`
    : `<section class="nu-sum nu-start"><div class="nu-left"><b>${nFmt(tot.kcal)}</b><span>kcal eaten</span></div>
        <p>Set your daily goal to see what’s left for the day.</p><button class="btn btn-primary btn-block" id="fd-goals1">Set my daily goal</button></section>`}
    <section class="mb-card nu-meals" aria-label="Meals">${MEALS.map(([k, l]) => {
      const rows = mealRows(FD.rows, k), t = nutriTotals(rows);
      return `<div class="nu-mrow" role="group" aria-label="${l}">
        <div class="nu-mhead"><span class="nu-mt"><b>${l}</b>${rows.length ? `<small>${nFmt(t.kcal)} kcal</small>`
          : FD.day > isoAdd(today, -60) ? `<button class="link-btn small" data-fd-copy="${k}" aria-label="Copy yesterday's ${l.toLowerCase()}">Copy from yesterday</button>` : ''}</span>
          <button class="nu-plus" data-fd-add="${k}" aria-label="Add food to ${l.toLowerCase()}">${ic('<path d="M12 5v14M5 12h14"/>')}</button></div>
        ${rows.length ? `<ul class="nu-items">${rows.map(r => `<li><button class="nu-item" data-fd-edit="${r.id}"><span class="nu-item-n"><b>${esc(r.name)}</b><small>${esc(servingText(r))}${macroText(r)}</small></span><span class="nu-item-k">${nFmt(r.kcal)}</span></button></li>`).join('')}</ul>` : ''}
      </div>`; }).join('')}</section>
    <section class="mb-card nu-water" aria-label="Water">
      <div class="nu-meal-head"><h2><span aria-hidden="true">💧</span> Water</h2><span class="nu-meal-k">${FD.water} / ${water} glasses</span></div>
      <div class="nu-glasses">${Array.from({ length: Math.max(water, FD.water) }, (_, i) => `<button class="nu-glass ${i < FD.water ? 'on' : ''}" data-fd-water="${i + 1}" aria-label="${i + 1} glass${i ? 'es' : ''}">${ic('<path d="M6 3h12l-1.5 17a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1z"/><path d="M6.6 9h10.8"/>')}</button>`).join('')}</div>
    </section>
    <div class="nu-tools">
      <button class="btn btn-ghost" id="fd-nutr">${ic('<path d="M4 6h16M4 12h16M4 18h10"/>')}Nutrients</button>
      <button class="btn btn-ghost" id="fd-week">${ic('<path d="M3 3v18h18"/><path d="M7 16V11M12 16V7M17 16v-3"/>')}My week</button>
      <button class="btn btn-ghost" id="fd-goals">${ic('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>')}Goals</button>
    </div>
    <p class="muted small nu-note">Calories are for typical home and restaurant portions: a good guide, not exact.</p>`;
}

function wireFood(D) {
  wirePlus(D);
  const r = root();
  wireFdPlan(r); wireCoach(r);
  r.querySelector('#fd-retry')?.addEventListener('click', () => { FD.goals = undefined; FD.err = ''; draw(); });
  r.querySelectorAll('[data-fd-day]').forEach(b => b.addEventListener('click', () => { FD.day = isoAdd(FD.day, +b.dataset.fdDay); fdLoad(); draw(); }));
  const dp = r.querySelector('#fd-date');
  r.querySelector('#fd-pick')?.addEventListener('click', () => { try { dp.showPicker(); } catch (_) { dp.hidden = false; dp.focus(); } });
  dp?.addEventListener('change', () => { if (dp.value) { FD.day = dp.value > fdToday() ? fdToday() : dp.value; fdLoad(); draw(); } });
  r.querySelectorAll('[data-fd-add]').forEach(b => b.addEventListener('click', () => fdAddSheet(b.dataset.fdAdd)));
  r.querySelectorAll('[data-fd-edit]').forEach(b => b.addEventListener('click', () => { const row = FD.rows.find(x => x.id === b.dataset.fdEdit); if (row) fdEditSheet(row); }));
  r.querySelectorAll('[data-fd-copy]').forEach(b => b.addEventListener('click', () => fdCopy(b.dataset.fdCopy, b)));
  r.querySelectorAll('[data-fd-water]').forEach(b => b.addEventListener('click', () => { const n = +b.dataset.fdWater; fdWater(n === FD.water ? n - 1 : n); }));
  r.querySelector('#fd-goals')?.addEventListener('click', () => fdGoalsSheet(D));
  r.querySelector('#fd-goals1')?.addEventListener('click', () => fdGoalsSheet(D));
  r.querySelector('#fd-nutr')?.addEventListener('click', fdNutrientsSheet);
  r.querySelector('#fd-week')?.addEventListener('click', fdWeekSheet);
}

/* ---------- add food: search the list ---------- */
const FD_SEARCH = { q: '', tab: 'all', cat: '' };
function fdFoodRow(f) {
  return `<li><button class="nu-food" data-fd-food="${f.id}"><span class="nu-item-n"><b>${esc(f.name)}</b><small>${esc(f.serving)}${f.name_ur ? ` · <span lang="ur" dir="rtl">${esc(f.name_ur)}</span>` : ''}${f.member_id ? ' · My food' : f.gym_id ? ' · Gym list' : ''}</small></span><span class="nu-item-k">${nFmt(f.kcal)}<small>kcal</small></span></button></li>`;
}
function fdSearchList() {
  const S = FD_SEARCH, q = S.q.trim().toLowerCase(), all = FD.foods || [];
  let list;
  if (q) {
    const words = q.split(/\s+/);
    list = all.filter(f => { const h = `${f.name} ${f.name_ur || ''} ${f.category}`.toLowerCase(); return words.every(w => h.includes(w)); })
      .sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name));
  } else if (S.tab === 'recent') list = FD.recent.map(id => all.find(f => f.id === id)).filter(Boolean);
  else if (S.tab === 'mine') list = all.filter(f => f.member_id);
  else list = all.filter(f => !S.cat || f.category === S.cat);
  return list.slice(0, 150);
}
function fdAddSheet(meal) {
  const ml = MEALS.find(m => m[0] === meal);
  if (!FD_SEARCH.tab || (FD_SEARCH.tab === 'recent' && !FD.recent.length)) FD_SEARCH.tab = 'all';
  if (FD.recent.length && FD_SEARCH.tab === 'all' && !FD_SEARCH.cat) FD_SEARCH.tab = 'recent';
  const cats = [...new Set((FD.foods || []).filter(f => !f.member_id).map(f => f.category))];
  const body = openModal({ title: `Add to ${ml[1]}`, body: `
    <div class="nu-search">
      <input type="search" id="fd-q" placeholder="Search: roti, biryani, chai, اردو…" value="${esc(FD_SEARCH.q)}" autocomplete="off" aria-label="Search foods">
      <div class="nu-tabs" role="tablist">${[['recent', 'Recent'], ['all', 'All foods'], ['mine', 'My foods']].map(([k, l]) => `<button role="tab" data-fd-tab="${k}" aria-selected="${FD_SEARCH.tab === k}">${l}</button>`).join('')}</div>
      <div class="nu-cats" id="fd-cats" ${FD_SEARCH.tab === 'all' && !FD_SEARCH.q ? '' : 'hidden'}><button data-fd-cat="" class="${FD_SEARCH.cat ? '' : 'on'}">All</button>${cats.map(c => `<button data-fd-cat="${esc(c)}" class="${FD_SEARCH.cat === c ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>
    </div>
    <ul class="nu-foods" id="fd-list"></ul>
    <div class="nu-sheet-foot">
      <button class="btn btn-ghost" id="fd-quick">Quick add calories</button>
      <button class="btn btn-ghost" id="fd-new">Create a food</button>
    </div>` });
  body.closest('.modal')?.classList.add('nu-modal');
  const list = body.querySelector('#fd-list'), q = body.querySelector('#fd-q');
  const paint = () => {
    const items = fdSearchList();
    body.querySelector('#fd-cats').hidden = !(FD_SEARCH.tab === 'all' && !FD_SEARCH.q.trim());
    body.querySelectorAll('[data-fd-tab]').forEach(b => b.setAttribute('aria-selected', String(!FD_SEARCH.q.trim() && FD_SEARCH.tab === b.dataset.fdTab)));
    list.innerHTML = items.length ? items.map(fdFoodRow).join('')
      : `<li class="nu-empty">${FD_SEARCH.q ? `No food called “${esc(FD_SEARCH.q)}”. <button class="link-btn" id="fd-new2">Create it</button>` : FD_SEARCH.tab === 'recent' ? 'Foods you log will show here.' : FD_SEARCH.tab === 'mine' ? 'Foods you create (like ammi’s paratha) show here.' : 'Nothing here.'}</li>`;
    list.querySelectorAll('[data-fd-food]').forEach(b => b.addEventListener('click', () => { const f = FD.foods.find(x => x.id === b.dataset.fdFood); fdDetailSheet(f, meal); }));
    list.querySelector('#fd-new2')?.addEventListener('click', () => fdCreateSheet(meal, FD_SEARCH.q));
  };
  q.addEventListener('input', () => { FD_SEARCH.q = q.value; paint(); });
  body.querySelectorAll('[data-fd-tab]').forEach(b => b.addEventListener('click', () => { FD_SEARCH.tab = b.dataset.fdTab; FD_SEARCH.q = ''; q.value = ''; paint(); }));
  body.querySelectorAll('[data-fd-cat]').forEach(b => b.addEventListener('click', () => { FD_SEARCH.cat = b.dataset.fdCat; body.querySelectorAll('[data-fd-cat]').forEach(x => x.classList.toggle('on', x === b)); paint(); }));
  body.querySelector('#fd-quick').addEventListener('click', () => fdQuickSheet(meal));
  body.querySelector('#fd-new').addEventListener('click', () => fdCreateSheet(meal, ''));
  paint();
  if (!('ontouchstart' in window)) q.focus();
}

/* ---------- one food: how much, then add ---------- */
function fdAmountHTML(f, qty, mode) {
  const grams = mode === 'g' && f.grams ? qty : null, servings = grams != null ? grams / f.grams : qty;
  const n = foodFor(f, servings);
  return { servings, html: `
    <div class="nu-big"><b>${nFmt(n.kcal)}</b><span>kcal</span></div>
    <div class="nu-mgrid">${[['Protein', n.protein, 'p'], ['Carbs', n.carbs, 'c'], ['Fat', n.fat, 'f']].map(([l, v, c]) => `<span class="${c}"><b>${g1(v)} g</b>${l}</span>`).join('')}</div>
    <dl class="nu-more">${[['Fibre', n.fiber, 'g'], ['Sugar', n.sugar, 'g'], ['Sodium', n.sodium_mg, 'mg']].map(([l, v, u]) => `<div><dt>${l}</dt><dd>${v == null ? '—' : (u === 'mg' ? nFmt(v) : g1(v)) + ' ' + u}</dd></div>`).join('')}</dl>` };
}
function fdDetailSheet(f, meal, row) {
  if (!f) return;
  let mode = 's', qty = row ? Number(row.qty) : 1;
  const body = fdSheet(esc(f.name), `
    <form id="fd-amt" class="form" novalidate>
      ${f.name_ur ? `<p class="muted" lang="ur" dir="rtl" style="margin:-.4rem 0 .4rem">${esc(f.name_ur)}</p>` : ''}
      <div class="nu-amt-row">
        ${f.grams ? `<div class="seg nu-mode" role="radiogroup"><label><input type="radio" name="mode" value="s" checked><span>Servings</span></label><label><input type="radio" name="mode" value="g"><span>Grams</span></label></div>` : ''}
        <div class="nu-step"><button type="button" class="icon-btn" data-step="-1" aria-label="Less">−</button>
          <input name="qty" type="number" inputmode="decimal" min="0.25" step="0.25" value="${g1(qty)}" aria-label="Amount">
          <button type="button" class="icon-btn" data-step="1" aria-label="More">+</button></div>
        <span class="nu-unit" id="fd-unit">× ${esc(f.serving)}${f.grams ? ` (${g1(f.grams)} g)` : ''}</span>
      </div>
      <label>Meal<select name="meal">${MEALS.map(([k, l]) => `<option value="${k}" ${k === (row?.meal || meal) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div id="fd-amt-out" aria-live="polite"></div>
      <p class="error" id="fd-amt-err" role="alert" hidden></p>
      <div class="btn-row end">
        ${row ? '<button type="button" class="btn btn-ghost danger" id="fd-del">Remove</button>' : '<button type="button" class="btn btn-ghost" id="fd-back">Back</button>'}
        <button type="submit" class="btn btn-primary">${row ? 'Save' : 'Add'}</button>
      </div>
    </form>`);
  const form = body.querySelector('#fd-amt'), out = body.querySelector('#fd-amt-out');
  let cur = { servings: qty };
  const paint = () => { const v = Math.max(0, Number(form.qty.value) || 0); cur = fdAmountHTML(f, v, mode); out.innerHTML = cur.html; };
  form.qty.addEventListener('input', paint);
  form.querySelectorAll('[name=mode]').forEach(x => x.addEventListener('change', () => {
    const was = mode; mode = x.value;
    const v = Number(form.qty.value) || 0;
    form.qty.value = mode === 'g' && was === 's' ? Math.round(v * f.grams) : mode === 's' && was === 'g' ? g1(v / f.grams) : v;
    form.qty.step = mode === 'g' ? '5' : '0.25';
    body.querySelector('#fd-unit').textContent = mode === 'g' ? 'grams' : `× ${f.serving}${f.grams ? ` (${g1(f.grams)} g)` : ''}`;
    paint();
  }));
  form.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => {
    const st = mode === 'g' ? 10 : (Number(form.qty.value) < 1 ? 0.25 : 0.5);
    form.qty.value = g1(Math.max(mode === 'g' ? 5 : 0.25, (Number(form.qty.value) || 0) + st * b.dataset.step)); paint(); buzz(8);
  }));
  body.querySelector('#fd-back')?.addEventListener('click', () => fdAddSheet(meal));
  body.querySelector('#fd-del')?.addEventListener('click', async e => {
    await busy(e.currentTarget, 'Removing…', async () => {
      const { error } = await sb.from('food_log').delete().eq('id', row.id);
      if (error) return toast(error.message, 'bad');
      closeModal(); toast(`Removed ${f.name}`); fdLoad();
    });
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#fd-amt-err'); err.hidden = true;
    const s = Math.round(cur.servings * 100) / 100;
    if (!(s > 0 && s <= 50)) { err.textContent = 'Enter how much you had.'; err.hidden = false; return; }
    await busy(form.querySelector('[type=submit]'), 'Saving…', async () => {
      const m = form.meal.value;
      const q = row ? sb.from('food_log').update({ qty: s, meal: m }).eq('id', row.id)
        : sb.from('food_log').insert({ member_id: MB.data.member.id, day: FD.day, meal: m, food_id: f.id, qty: s });
      const { error } = await q;
      if (error) { err.textContent = /row-level|policy/i.test(error.message) ? `The food diary is part of ${plusName(MB.data)}.` : error.message; err.hidden = false; return; }
      closeModal(); buzz(15);
      toast(row ? 'Saved' : `Added to ${MEALS.find(x => x[0] === m)[1]}`, 'good');
      if (!row) FD.recent = [f.id, ...FD.recent.filter(x => x !== f.id)];
      fdLoad();
    });
  });
  paint();
}
function fdEditSheet(row) {
  const f = row.food_id && (FD.foods || []).find(x => x.id === row.food_id);
  if (f) return fdDetailSheet(f, row.meal, row);
  // quick-add entry (no food in the list)
  openModal({ title: esc(row.name), body: `
    <p><b>${nFmt(row.kcal)} kcal</b>${Number(row.protein) ? ` · P ${g1(row.protein)} g` : ''}${Number(row.carbs) ? ` · C ${g1(row.carbs)} g` : ''}${Number(row.fat) ? ` · F ${g1(row.fat)} g` : ''}</p>
    <div class="btn-row end"><button class="btn btn-ghost danger" id="fd-del">Remove</button><button class="btn btn-primary" data-close>Close</button></div>` })
    .querySelector('#fd-del').addEventListener('click', async e => {
      await busy(e.currentTarget, 'Removing…', async () => { const { error } = await sb.from('food_log').delete().eq('id', row.id); if (error) return toast(error.message, 'bad'); closeModal(); fdLoad(); });
    });
}

/* ---------- quick add / create a food ---------- */
function fdQuickSheet(meal) {
  const body = fdSheet('Quick add', `
    <form id="fd-qa" class="form" novalidate>
      <label>What was it? <span class="muted small">(optional)</span><input name="name" maxlength="80" placeholder="e.g. Wedding dinner"></label>
      <label>Calories (kcal)<input name="kcal" type="number" inputmode="numeric" min="1" max="5000" required></label>
      <div class="grid3"><label>Protein (g)<input name="protein" type="number" inputmode="decimal" min="0" step="0.1"></label><label>Carbs (g)<input name="carbs" type="number" inputmode="decimal" min="0" step="0.1"></label><label>Fat (g)<input name="fat" type="number" inputmode="decimal" min="0" step="0.1"></label></div>
      <label>Meal<select name="meal">${MEALS.map(([k, l]) => `<option value="${k}" ${k === meal ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <p class="error" id="fd-qa-err" role="alert" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="fd-back">Back</button><button type="submit" class="btn btn-primary">Add</button></div>
    </form>`);
  const form = body.querySelector('#fd-qa');
  body.querySelector('#fd-back').addEventListener('click', () => fdAddSheet(meal));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#fd-qa-err'), k = Number(form.kcal.value);
    if (!(k > 0 && k < 5000)) { err.textContent = 'Enter the calories.'; err.hidden = false; return; }
    await busy(form.querySelector('[type=submit]'), 'Saving…', async () => {
      const { error } = await sb.from('food_log').insert({ member_id: MB.data.member.id, day: FD.day, meal: form.meal.value, name: form.name.value.trim() || 'Quick add', serving: 'quick add', qty: 1,
        kcal: k, protein: +form.protein.value || 0, carbs: +form.carbs.value || 0, fat: +form.fat.value || 0 });
      if (error) { err.textContent = error.message; err.hidden = false; return; }
      closeModal(); toast('Added', 'good'); fdLoad();
    });
  });
}
function fdCreateSheet(meal, name) {
  const body = fdSheet('Create a food', `
    <form id="fd-cf" class="form" novalidate>
      <p class="muted small">For something not in the list, e.g. a homemade dish. Check the label on packed food. Only you can see it.</p>
      <label>Name<input name="name" maxlength="80" required value="${esc(name || '')}" placeholder="e.g. Ammi’s aloo paratha"></label>
      <div class="grid2"><label>One serving is<input name="serving" maxlength="40" value="1 serving" placeholder="e.g. 1 plate, 1 piece"></label><label>Weight of a serving (g) <span class="muted small">(optional)</span><input name="grams" type="number" inputmode="decimal" min="1"></label></div>
      <h3 class="sub-h">In one serving</h3>
      <div class="grid2"><label>Calories (kcal)<input name="kcal" type="number" inputmode="numeric" min="0" max="5000" required></label><label>Protein (g)<input name="protein" type="number" inputmode="decimal" min="0" step="0.1"></label>
        <label>Carbs (g)<input name="carbs" type="number" inputmode="decimal" min="0" step="0.1"></label><label>Fat (g)<input name="fat" type="number" inputmode="decimal" min="0" step="0.1"></label></div>
      <details><summary class="small">Fibre, sugar, sodium (optional)</summary><div class="grid3"><label>Fibre (g)<input name="fiber" type="number" inputmode="decimal" min="0" step="0.1"></label><label>Sugar (g)<input name="sugar" type="number" inputmode="decimal" min="0" step="0.1"></label><label>Sodium (mg)<input name="sodium_mg" type="number" inputmode="numeric" min="0"></label></div></details>
      <p class="error" id="fd-cf-err" role="alert" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="fd-back">Back</button><button type="submit" class="btn btn-primary">Save & add</button></div>
    </form>`);
  const form = body.querySelector('#fd-cf');
  body.querySelector('#fd-back').addEventListener('click', () => fdAddSheet(meal));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#fd-cf-err'), nm = form.name.value.trim(), k = Number(form.kcal.value);
    if (!nm) { err.textContent = 'Give it a name.'; err.hidden = false; return; }
    if (!(form.kcal.value !== '' && k >= 0 && k < 5000)) { err.textContent = 'Enter the calories in one serving.'; err.hidden = false; return; }
    const num = n => form[n].value === '' ? null : Number(form[n].value);
    await busy(form.querySelector('[type=submit]'), 'Saving…', async () => {
      const { data, error } = await sb.from('foods').insert({ member_id: MB.data.member.id, name: nm, category: 'My foods', serving: form.serving.value.trim() || '1 serving', grams: num('grams'),
        kcal: k, protein: num('protein') || 0, carbs: num('carbs') || 0, fat: num('fat') || 0, fiber: num('fiber'), sugar: num('sugar'), sodium_mg: num('sodium_mg') }).select().single();
      if (error) { err.textContent = /row-level|policy/i.test(error.message) ? `The food diary is part of ${plusName(MB.data)}.` : error.message; err.hidden = false; return; }
      FD.foods = [...(FD.foods || []), data].sort((a, b) => a.name.localeCompare(b.name));
      fdDetailSheet(data, meal);
    });
  });
}

/* ---------- copy a meal from yesterday, water ---------- */
async function fdCopy(meal, btn) {
  const from = isoAdd(FD.day, -1);
  await busy(btn, 'Copying…', async () => {
    const { data, error } = await sb.from('food_log').select('*').eq('member_id', MB.data.member.id).eq('day', from).eq('meal', meal);
    if (error) return toast(error.message, 'bad');
    if (!data.length) return toast(`Nothing logged for ${MEALS.find(m => m[0] === meal)[1].toLowerCase()} yesterday`);
    const rows = data.map(r => ({ member_id: r.member_id, day: FD.day, meal, food_id: r.food_id, name: r.name, serving: r.serving, qty: r.qty,
      kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fiber: r.fiber, sugar: r.sugar, sodium_mg: r.sodium_mg }));
    const { error: e2 } = await sb.from('food_log').insert(rows);
    if (e2) return toast(e2.message, 'bad');
    toast(`Copied ${rows.length} item${rows.length === 1 ? '' : 's'}`, 'good'); fdLoad();
  });
}
async function fdWater(n) {
  const was = FD.water; FD.water = Math.max(0, n); buzz(10); draw();
  const { error } = await sb.from('water_log').upsert({ member_id: MB.data.member.id, day: FD.day, glasses: FD.water }, { onConflict: 'member_id,day' });
  if (error) { FD.water = was; draw(); toast(error.message, 'bad'); }
}

/* ---------- goals ---------- */
function fdGoalsSheet(D) {
  const last = (D.progress || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const pre = { sex: D.member.section === 'ladies' ? 'female' : 'male', weight: last.find(x => x.weight)?.weight, height: last.find(x => x.height)?.height };
  const body = openModal({ title: 'My daily goals', body: `
    <form id="fd-gf" class="form" novalidate>
      ${FD.goals?.set_by === 'staff' ? `<p class="mb-note">Your goals were set by ${esc(FD.goals.set_by_name || 'your trainer')}${FD.goals.note ? `: “${esc(FD.goals.note)}”` : ''}. Change them only if they agree.</p>` : ''}
      ${goalsFormHTML(FD.goals, pre)}
      <p class="error" id="fd-gf-err" role="alert" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Save goals</button></div>
    </form>` });
  const form = body.querySelector('#fd-gf'), read = wireGoalsForm(form);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#fd-gf-err'), v = read();
    if (v.error) { err.textContent = v.error; err.hidden = false; return; }
    await busy(form.querySelector('[type=submit]'), 'Saving…', async () => {
      const { data, error } = await sb.from('nutrition_goals').upsert({ member_id: D.member.id, ...v, set_by: 'member', set_by_name: null, note: null, updated_at: new Date().toISOString() }, { onConflict: 'member_id' }).select().single();
      if (error) { err.textContent = /row-level|policy/i.test(error.message) ? `The food diary is part of ${plusName(D)}.` : error.message; err.hidden = false; return; }
      FD.goals = data; closeModal(); toast('Goals saved', 'good'); draw();
    });
  });
}

/* ---------- nutrients today, my week ---------- */
function fdNutrientsSheet() {
  const t = nutriTotals(FD.rows), G = FD.goals || {};
  const goalOf = { kcal: G.kcal, protein: G.protein_g, carbs: G.carbs_g, fat: G.fat_g };
  openModal({ title: `Nutrients · ${fdDayLabel(FD.day)}`, body: `
    <table class="table compact nu-ntable"><thead><tr><th>Nutrient</th><th class="num">Eaten</th><th class="num">Goal</th><th class="num">Left</th></tr></thead><tbody>
      ${NUTRIENTS.map(([k, l, u]) => {
        const goal = goalOf[k] ?? NUTRI_GUIDE[k]?.[0], v = t[k], left = goal ? goal - v : null, limit = NUTRI_GUIDE[k]?.[1] === 'at most';
        const bad = goal && (limit ? v > goal : false);
        return `<tr><td>${l}${NUTRI_GUIDE[k] ? `<small class="muted"> (${NUTRI_GUIDE[k][1]})</small>` : ''}</td><td class="num">${u === 'g' ? g1(v) : nFmt(v)} ${u}</td><td class="num">${goal ? nFmt(goal) : '—'}</td>
          <td class="num ${bad ? 'due' : ''}">${left == null ? '—' : (left < 0 ? '+' + nFmt(-left) + ' over' : nFmt(left))}</td></tr>`; }).join('')}
    </tbody></table>
    ${t.kcal ? `<p class="muted small">Calories from protein ${Math.round(t.protein * 4 / t.kcal * 100)}% · carbs ${Math.round(t.carbs * 4 / t.kcal * 100)}% · fat ${Math.round(t.fat * 9 / t.kcal * 100)}%.</p>` : ''}
    <p class="muted small">Fibre, sugar and sodium use general guides for adults.</p>` });
}
async function fdWeekSheet() {
  const end = fdToday(), start = isoAdd(end, -6);
  const body = openModal({ title: 'My week', body: '<div class="charging"><span></span></div>' });
  const [{ data, error }, { data: w }] = await Promise.all([
    sb.from('food_log').select('day, kcal, protein, carbs, fat').eq('member_id', MB.data.member.id).gte('day', start).lte('day', end),
    sb.from('water_log').select('day, glasses').eq('member_id', MB.data.member.id).gte('day', start).lte('day', end)]);
  if (error) { body.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const days = nutriDays(data, end, 7, isoAdd), logged = days.filter(d => d.logged), G = FD.goals || {};
  const avg = k => logged.length ? logged.reduce((s, d) => s + d[k], 0) / logged.length : 0;
  const onTarget = G.kcal ? logged.filter(d => Math.abs(d.kcal - G.kcal) <= G.kcal * 0.1).length : 0;
  const water = (w || []).reduce((s, x) => s + x.glasses, 0);
  body.innerHTML = `
    ${nutriWeekChart(days, G.kcal)}
    <div class="nu-wstats">
      <span><b>${logged.length}</b>/7 days logged</span>
      <span><b>${nFmt(avg('kcal'))}</b>avg kcal</span>
      <span><b>${g1(avg('protein'))} g</b>avg protein${G.protein_g ? ` <small>(goal ${G.protein_g})</small>` : ''}</span>
      ${G.kcal ? `<span><b>${onTarget}</b>days near your goal</span>` : ''}
      <span><b>${water}</b>glasses of water</span>
    </div>
    ${!logged.length ? '<p class="muted">Log your meals for a few days to see your week.</p>' : ''}`;
}
