// My workout: the administrator's own training page in the staff app (076).
// Four tabs: Analysis, Workout (tap a set to log weight and reps), Food (a diary for any day) and Progress.
// The private profile is a hidden member linked to the administrator's login, so the member functions
// (member_home, member_lifts, member_lift_save, member_log_measure, food_log) work for it.

const MW = { home: null, lifts: null, food: null, foods: null, recent: [], videos: null, day: null, plan: null, err: null, seq: 0 };
const MW_MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snacks', 'Snacks']];
const mwBuzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (_) {} };
const mwNum = v => (v == null || v === '' ? null : Number(v));
const mwN = n => Math.round(Number(n) || 0).toLocaleString('en-PK');
const mwIso = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const mwAdd = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return mwIso(d); };
const mwToday = () => MW.home?.member?.today || todayISO();
const mwFirstNum = s => { const m = String(s || '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; };

VIEWS.myworkout = {
  title: 'My workout',
  async render(el) {
    const seq = ++MW.seq;
    el.innerHTML = '<div class="charging"><span></span></div>';
    const prof = await sb.rpc('my_workout_profile');
    if (seq !== MW.seq || currentView !== 'myworkout') return;
    if (prof.error) {
      el.innerHTML = isSetupErr(prof.error) || /my_workout_profile|function/i.test(prof.error.message || '')
        ? '<div class="hint">My workout needs <b>076_my_workout.sql</b> run in Supabase (SQL Editor). Then reload the app.</div>'
        : `<p class="error">${esc(errText(prof.error))}</p>`;
      return;
    }
    SELF_IDS.add(prof.data.member_id);
    MW.me = prof.data.member_id;
    const [home, lifts, plan] = await Promise.all([
      sb.rpc('member_home'), sb.rpc('member_lifts'),
      sb.from('workout_plans').select('id, name, status').eq('member_id', MW.me).neq('status', 'archived').order('updated_at', { ascending: false }).limit(1)]);
    if (seq !== MW.seq || currentView !== 'myworkout') return;
    if (home.error) { el.innerHTML = `<p class="error">${esc(errText(home.error))}</p>`; return; }
    MW.home = home.data; MW.lifts = lifts.error ? { on: false, lib: [], logs: [] } : lifts.data; MW.plan = (plan.data || [])[0] || null;
    await mwLoadFood();
    if (seq !== MW.seq || currentView !== 'myworkout') return;
    MW.el = el; MW.tab = 'analysis';   // opens on Analysis: look first, then train
    mwDraw();
    if (MW.videos === null) mwLoadVideos().then(() => { if (currentView === 'myworkout') mwDrawWorkout(); });
  },
};

/* ---------- data ---------- */
async function mwLoadFood(day = mwToday()) {
  const n = MW.foodSeq = (MW.foodSeq || 0) + 1, today = mwToday(), [lg, gl, wt, wk] = await Promise.all([
    sb.from('food_log').select('*').eq('member_id', MW.me).eq('day', day).order('created_at'),
    sb.from('nutrition_goals').select('*').eq('member_id', MW.me).maybeSingle(),
    sb.from('water_log').select('glasses').eq('member_id', MW.me).eq('day', day).maybeSingle(),
    sb.from('food_log').select('day, kcal, protein, carbs, fat').eq('member_id', MW.me).gte('day', mwAdd(today, -6)).lte('day', today)]);
  if (n !== MW.foodSeq) return;            // another day was tapped meanwhile
  MW.food = { day, rows: lg.data || [], goals: gl.data || null, water: wt.data?.glasses || 0, week: wk.data || [], err: lg.error ? errText(lg.error) : null };
}
// after food was added, changed or removed: read the day again, and the analysis too
async function mwFoodChanged(day = MW.food.day) { MW.foodRange = null; await mwLoadFood(day); if (MW.tab === 'food') mwDrawFood(); }
async function mwLoadVideos() {
  const { data } = await sb.rpc('member_videos_list');
  MW.videos = data || [];
}
const mwWorkout = () => (MW.home?.workout || [])[0] || null;
const mwLib = name => (MW.lifts?.lib || []).find(e => e.name.toLowerCase() === String(name || '').toLowerCase()) || null;
const mwLogs = (eid, day) => (MW.lifts?.logs || []).filter(l => l.e === eid && (!day || l.d === day)).sort((a, b) => a.s - b.s);
const mwVideos = name => (MW.videos || []).filter(v => (v.exercise || '').toLowerCase() === String(name || '').toLowerCase());
const mwVLang = v => (v.language === 'ur' || v.language === 'both' ? v.language : 'en');
// one button per language, like the member app: ▶ English · ▶ اردو
function mwHowto(name) {
  const by = {}; mwVideos(name).forEach(v => { const l = mwVLang(v); by[l] = by[l] || v; });
  const keys = ['en', 'ur', 'both'].filter(k => by[k]);
  if (!keys.length) return '';
  return `<span class="mw-howto mb-howto-row">${keys.map(k => `<button type="button" class="btn btn-ghost sm mb-howto" data-vid="${esc(by[k].id)}">▶ ${k === 'ur' ? 'اردو' : k === 'en' ? 'English' : 'Watch'}</button>`).join('')}</span>`;
}

// which plan day to show: the one already started today, else the one after the last day trained, else the last one picked
function mwPickDay(W) {
  const days = [...new Set(W.items.map(i => i.day))].sort((a, b) => a - b), today = mwToday();
  if (MW.day && days.includes(MW.day)) return MW.day;
  const idsOf = d => W.items.filter(i => i.day === d).map(i => mwLib(i.exercise)?.id).filter(Boolean);
  const started = days.find(d => idsOf(d).some(id => mwLogs(id, today).length));
  if (started) return started;
  const past = (MW.lifts?.logs || []).filter(l => l.d < today).sort((a, b) => (a.d < b.d ? 1 : -1));
  for (const l of past) { const d = days.find(x => idsOf(x).includes(l.e)); if (d) return days[(days.indexOf(d) + 1) % days.length]; }
  let saved = null; try { saved = Number(localStorage.getItem('gg-mw-day')); } catch (_) {}
  return days.includes(saved) ? saved : days[0];
}

/* ---------- page ---------- */
function mwDraw() {
  const el = MW.el; if (!el) return;
  el.innerHTML = `
    <div class="seg mw-tabs" role="tablist" aria-label="My workout">${[['analysis', 'Analysis'], ['workout', 'Workout'], ['food', 'Food'], ['progress', 'Progress']].map(([k, l]) => `<button role="tab" data-mwtab="${k}" aria-selected="${MW.tab === k}">${l}</button>`).join('')}</div>
    <div id="mw-body"></div>`;
  el.querySelectorAll('[data-mwtab]').forEach(b => b.addEventListener('click', () => mwGo(b.dataset.mwtab)));
  const box = $('mw-body');
  if (MW.tab === 'analysis') return mwDrawAnalysis(box);
  if (MW.tab === 'food') return mwDrawFood();
  if (MW.tab === 'progress') return mwDrawProg();
  box.innerHTML = '<div class="mw-sum" id="mw-sum"></div><section class="panel mw-wo" id="mw-wo" aria-label="Today\'s workout"></section>';
  mwDrawSum(); mwDrawWorkout();
}
async function mwGo(tab) {
  MW.tab = tab; mwDraw(); scrollTo(0, 0);
  if (MW.food.day !== mwToday()) { await mwLoadFood(); if (MW.tab === 'food') mwDrawFood(); else if (MW.tab === 'workout') mwDrawSum(); }   // another day was open in Food
}

function mwDrawSum() {
  if (!$('mw-sum')) return;
  const W = mwWorkout(), today = mwToday(), prog = (MW.home?.progress || []).filter(r => r.weight != null);
  const mon = (() => { const d = new Date(today + 'T12:00:00'); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return mwIso(d); })();
  const trained = new Set((MW.lifts?.logs || []).filter(l => l.d >= mon && l.d <= today).map(l => l.d)).size;
  const last = prog[prog.length - 1], prev = prog[prog.length - 2];
  const diff = last && prev ? (Number(last.weight) - Number(prev.weight)).toFixed(1) : null;
  const kcal = (MW.food?.rows || []).reduce((n, r) => n + Number(r.kcal || 0), 0), goal = MW.food?.goals?.kcal;
  const dayName = W ? ((W.day_names || [])[mwPickDay(W) - 1] || `Day ${mwPickDay(W)}`) : 'No plan yet';
  $('mw-sum').innerHTML = `
    <div class="mw-tile"><span>Today</span><b>${esc(dayName)}</b></div>
    <div class="mw-tile"><span>This week</span><b>${trained}${W?.days_per_week ? ` of ${W.days_per_week}` : ''} workout${trained === 1 && !W?.days_per_week ? '' : 's'}</b></div>
    <button type="button" class="mw-tile" data-mwgo="progress"><span>Weight</span><b>${last ? `${Number(last.weight)} kg` : '—'}${diff && Number(diff) ? ` <small class="${diff < 0 ? 'good' : 'up'}">${diff > 0 ? '+' : ''}${diff}</small>` : ''}</b></button>
    <button type="button" class="mw-tile" data-mwgo="food"><span>Calories</span><b>${mwN(kcal)}${goal ? ` <small>/ ${mwN(goal)}</small>` : ''}</b></button>`;
  $('mw-sum').querySelectorAll('[data-mwgo]').forEach(b => b.addEventListener('click', () => mwGo(b.dataset.mwgo)));
}

/* ---------- today's workout ---------- */
const mwLoad = ex => ex?.load || 'kg';
const mwKind = l => l.p != null ? 'plate' : l.min != null ? 'time' : l.kg != null ? 'kg' : 'body';   // older sets keep the form they were written in
function mwSetText(l) {
  const load = mwKind(l);
  if (load === 'time') return `${Number(l.min)} min`;
  if (load === 'plate') return `P${l.p} × ${l.r}`;
  if (load === 'body') return `× ${l.r}`;
  return `${Number(l.kg)} kg × ${l.r}`;
}
function mwLastText(eid, load) {
  const today = mwToday(), past = (MW.lifts?.logs || []).filter(l => l.e === eid && l.d < today);
  if (!past.length) return '';
  const d = past.reduce((m, l) => (l.d > m ? l.d : m), past[0].d), day = past.filter(l => l.d === d), same = day.filter(l => mwKind(l) === load), sets = same.length ? same : day;
  const top = sets.reduce((a, b) => ((load === 'kg' ? Number(b.kg) : load === 'plate' ? b.p : load === 'time' ? Number(b.min) : b.r) > (load === 'kg' ? Number(a.kg) : load === 'plate' ? a.p : load === 'time' ? Number(a.min) : a.r) ? b : a));
  return `last ${mwSetText(top, load)}`;
}
function mwDrawWorkout() {
  const box = $('mw-wo'); if (!box) return;
  const W = mwWorkout(), P = MW.plan;
  const planBtn = !P ? '<button class="btn btn-primary sm" id="mw-plan">Make my plan</button>'
    : `<button class="btn btn-ghost sm" id="mw-plan">${P.status === 'approved' ? 'Edit my plan' : 'Finish my plan'}</button>`;
  if (!W) {
    box.innerHTML = `<div class="panel-head"><h2>Today’s workout</h2></div>
      <p class="muted">${P ? `Your plan “${esc(P.name)}” shows here once you approve it: open it and tap <b>Approve</b>.` : 'Make your plan with the plan builder (Push / Pull / Legs, Upper / Lower and more). It shows here once you approve it.'}</p>
      <div class="btn-row">${planBtn}</div>`;
    return mwWirePlanBtn(box);
  }
  const days = [...new Set(W.items.map(i => i.day))].sort((a, b) => a - b), day = mwPickDay(W), today = mwToday();
  MW.day = day;
  const name = d => (W.day_names || [])[d - 1] || `Day ${d}`;
  const items = W.items.filter(i => i.day === day);
  let total = 0, got = 0;
  const rows = items.map((i, x) => {
    const ex = mwLib(i.exercise), load = mwLoad(ex), n = Math.max(1, Math.min(10, parseInt(i.sets, 10) || 3));
    const logs = ex ? mwLogs(ex.id, today).filter(l => mwKind(l) === load) : [], tick = ex ? null : mwTicks(day);
    const done = ex ? logs.length : [...Array(n).keys()].filter(k => tick.has(`${x}-${k}`)).length;
    total += n; got += Math.min(n, done);
    const chips = [...Array(Math.max(n, logs.length)).keys()].map(k => {
      const l = logs[k];
      if (l) return `<button class="mw-set on" data-x="${x}" data-k="${k}" aria-label="Set ${k + 1}: ${esc(mwSetText(l, load))}. Change">${esc(mwSetText(l, load))}</button>`;
      if (!ex) { const on = tick.has(`${x}-${k}`); return `<button class="mw-set ${on ? 'on' : ''}" data-tick="${x}-${k}" aria-pressed="${on}">${on ? '✓' : `Set ${k + 1}`}</button>`; }
      return `<button class="mw-set ${k === logs.length ? 'next' : ''}" data-x="${x}" data-k="${k}" ${k > logs.length ? 'disabled' : ''}>Set ${k + 1}</button>`;
    }).join('');
    const fin = done >= n, how = mwHowto(i.exercise);
    const meta = [`${i.sets || n} × ${i.reps || '—'}`, i.kg && `${i.kg} kg`, i.rest && `rest ${i.rest}s`, ex && mwLastText(ex.id, load)].filter(Boolean).join(' · ');
    return `<li class="mw-ex ${fin ? 'fin' : ''} ${!fin && done > 0 ? 'cur' : ''}">
      <div class="mw-ex-h"><b>${esc(i.exercise)}</b>${fin ? '<span class="mw-done">✓ done</span>' : ''}</div>
      <span class="muted small">${esc(meta)}</span>
      ${i.notes ? `<span class="small mw-ex-note">${esc(i.notes)}</span>` : ''}
      <div class="mw-sets" role="group" aria-label="Sets of ${esc(i.exercise)}">${chips}</div>
      ${how || (i.video ? `<span class="mw-howto"><a class="btn btn-ghost sm" href="${esc(i.video)}" target="_blank" rel="noopener">▶ Watch</a></span>` : '')}
    </li>`;
  }).join('');
  const all = total && got >= total;
  box.innerHTML = `
    <div class="panel-head mw-wo-head">
      <h2>Today’s workout</h2>
      <div class="mw-wo-tools">
        ${days.length > 1 ? `<label class="mw-daysel"><span class="sr-only">Plan day</span><select id="mw-day">${days.map(d => `<option value="${d}" ${d === day ? 'selected' : ''}>${esc(name(d))}</option>`).join('')}</select></label>` : `<span class="muted small">${esc(name(day))}</span>`}
        <button type="button" class="btn btn-ghost sm" id="mw-plan">${P && P.status !== 'approved' ? 'Finish my plan' : 'Edit my plan'}</button>
        <details class="mw-menu"><summary class="icon-btn" aria-label="More plan options">⋯</summary>
          <div class="mw-menu-pop">
            <button type="button" id="mw-about">About this plan</button>
            <button type="button" id="mw-exrest">Rest between exercises: ${mwExRest()} min</button>
          </div></details>
      </div>
    </div>
    <div class="mw-prog"><div class="mw-bar"><i style="width:${total ? (got / total * 100).toFixed(1) : 0}%"></i></div><span><b>${got}</b> of ${total} sets</span></div>
    ${all ? '<p class="mw-alldone">Workout done. Well trained! Log your weight under Progress if you weighed today.</p>' : got ? '' : '<p class="muted small">Tap a set when you finish it to note the weight and reps. The rest timer starts by itself.</p>'}
    ${MW.lifts && MW.lifts.on === false ? '<p class="hint small">The workout log is part of Giants Plus, which is off for this profile. Run 076 again in Supabase.</p>' : ''}
    <ol class="mw-exs">${rows}</ol>`;
  $('mw-day')?.addEventListener('change', e => { MW.day = Number(e.target.value); try { localStorage.setItem('gg-mw-day', MW.day); } catch (_) {} mwDrawWorkout(); mwDrawSum(); });
  box.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => mwSetForm(items, Number(b.dataset.x), Number(b.dataset.k))));
  box.querySelectorAll('[data-tick]').forEach(b => b.addEventListener('click', () => {
    const t = mwTicks(day), k = b.dataset.tick, on = !t.has(k); on ? t.add(k) : t.delete(k); mwTicksSave(day, t); mwBuzz(on ? 12 : 6);
    mwDrawWorkout(); const [x] = k.split('-').map(Number), it = items[x];
    if (on) mwAfterSet(items, x, Number(it.rest) || 0, [...Array(Math.max(1, parseInt(it.sets, 10) || 3)).keys()].every(j => t.has(`${x}-${j}`)));
  }));
  box.querySelectorAll('[data-vid]').forEach(b => b.addEventListener('click', () => mwPlay(b.dataset.vid)));
  $('mw-about')?.addEventListener('click', () => { box.querySelector('.mw-menu').open = false; openModal({ title: esc(W.name), body: `
    <p class="muted">${[W.goal, W.level, W.days_per_week && `${W.days_per_week} days a week`, W.weeks && `${W.weeks} weeks`].filter(Boolean).map(esc).join(' · ')}</p>
    ${W.precautions ? `<p class="hint"><b>Take care:</b> ${esc(W.precautions)}</p>` : ''}${W.notes ? `<p>${esc(W.notes)}</p>` : ''}
    <p class="muted small">Approved${W.approved_at ? ` ${fmtDay(String(W.approved_at).slice(0, 10))}` : ''}</p>` }); });
  $('mw-exrest')?.addEventListener('click', () => {
    const n = mwExRest() >= 5 ? 2 : mwExRest() + 1; try { localStorage.setItem('gg-m-exrest', n); } catch (_) {}
    $('mw-exrest').textContent = `Rest between exercises: ${n} min`;
  });
  mwWirePlanBtn(box);
}
const mwTicks = day => { try { return new Set(JSON.parse(localStorage.getItem(`gg-mw-tick:${mwToday()}:${day}`) || '[]')); } catch (_) { return new Set(); } };
const mwTicksSave = (day, s) => { try { localStorage.setItem(`gg-mw-tick:${mwToday()}:${day}`, JSON.stringify([...s])); } catch (_) {} };
const mwExRest = () => { let n = 2; try { n = Number(localStorage.getItem('gg-m-exrest')) || 2; } catch (_) {} return n >= 2 && n <= 5 ? n : 2; };

function mwWirePlanBtn(box) {
  box.querySelector('#mw-plan')?.addEventListener('click', async e => {
    const m = box.querySelector('.mw-menu'); if (m) m.open = false;
    if (MW.plan) return openPlan(MW.plan.id);
    await busy(e.currentTarget, '…', async () => {
      const { data: mem, error } = await sb.from('members').select('*').eq('id', MW.me).single();
      if (error) return toast(errText(error), 'bad');
      location.hash = '#workouts'; setTimeout(() => templatePicker(mem), 400);
    });
  });
}

// note one set: weight (or plate / time) and reps, filled in from the set before or last time
function mwSetForm(items, x, k) {
  const it = items[x], ex = mwLib(it.exercise); if (!ex) return;
  const load = mwLoad(ex), today = mwToday(), logs = mwLogs(ex.id, today).filter(l => mwKind(l) === load), cur = logs[k];
  const past = (MW.lifts.logs || []).filter(l => l.e === ex.id && l.d < today);
  const lastDay = past.length ? past.reduce((m, l) => (l.d > m ? l.d : m), past[0].d) : null;
  const ref = cur || logs[k - 1] || (lastDay && past.find(l => l.d === lastDay && l.s === k + 1)) || (lastDay && past.filter(l => l.d === lastDay).pop()) || null;
  const v = { kg: ref?.kg ?? it.kg ?? '', p: ref?.p ?? '', r: ref?.r ?? mwFirstNum(it.reps) ?? '', min: ref?.min ?? '' };
  const field = (n, l, val, step, max) => `<label>${l}<input name="${n}" type="number" inputmode="decimal" min="0" max="${max}" step="${step}" value="${val ?? ''}" required></label>`;
  const body = openModal({ title: `${esc(it.exercise)} · set ${k + 1}`, body: `
    <form id="mws-form" class="form" novalidate>
      <div class="grid2">
        ${load === 'kg' ? field('kg', 'Weight (kg)', v.kg, 0.5, 500) : load === 'plate' ? field('p', 'Plate number', v.p, 1, 40) : load === 'time' ? field('min', 'Minutes', v.min, 1, 600) : ''}
        ${load !== 'time' ? field('r', 'Reps', v.r, 1, 300) : ''}
      </div>
      ${lastDay ? `<p class="muted small">Last time (${fmtDay(lastDay)}): ${past.filter(l => l.d === lastDay).map(l => esc(mwSetText(l, load))).join(', ')}</p>` : ''}
      <p class="error" id="mws-err" hidden></p>
      <div class="btn-row end">${cur ? '<button type="button" class="btn btn-ghost danger" id="mws-del">Remove set</button>' : ''}<button class="btn btn-primary" id="mws-save">${cur ? 'Save' : 'Done'}</button></div>
    </form>` });
  const f = body.querySelector('#mws-form');
  setTimeout(() => { const i = f.querySelector('input'); i?.focus(); i?.select?.(); }, 80);
  const save = async (list, btn) => {
    const { data, error } = await sb.rpc('member_lift_save', { p_exercise: ex.id, p_day: today, p_sets: list });
    if (error) { const e = body.querySelector('#mws-err'); e.textContent = errText(error); e.hidden = false; return false; }
    MW.lifts.logs = (MW.lifts.logs || []).filter(l => !(l.e === ex.id && l.d === today))
      .concat(list.map((s, i) => ({ e: ex.id, d: today, s: i + 1, kg: s.kg ?? null, p: s.p ?? null, r: s.r ?? null, min: s.min ?? null })));
    if (data?.pr) toast(`New best on ${it.exercise}: ${data.load === 'kg' ? `${data.best} kg` : data.load === 'plate' ? `plate ${data.best}` : data.load === 'time' ? `${data.best} min` : `${data.best} reps`}`, 'good');
    return true;
  };
  const sets = () => logs.map(l => ({ kg: l.kg, p: l.p, r: l.r, min: l.min }));
  body.querySelector('#mws-del')?.addEventListener('click', e => busy(e.currentTarget, 'Removing…', async () => {
    const list = sets(); list.splice(k, 1);
    if (await save(list)) { closeModal(); mwDrawWorkout(); mwDrawSum(); mwDrawProg(); }
  }));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const g = n => (f.elements[n] ? mwNum(f.elements[n].value) : null);
    const s = { kg: load === 'kg' ? g('kg') : undefined, p: load === 'plate' ? g('p') : undefined, r: load !== 'time' ? g('r') : undefined, min: load === 'time' ? g('min') : undefined };
    const err = body.querySelector('#mws-err');
    if ((load === 'kg' && s.kg == null) || (load === 'plate' && !s.p) || (load === 'time' && !s.min) || (load !== 'time' && !s.r)) { err.textContent = 'Fill in the set.'; err.hidden = false; return; }
    Object.keys(s).forEach(key => s[key] === undefined && delete s[key]);
    await busy(body.querySelector('#mws-save'), 'Saving…', async () => {
      const list = sets(); if (cur) list[k] = s; else list.push(s);
      if (!(await save(list))) return;
      closeModal(); mwBuzz(12); mwDrawWorkout(); mwDrawSum(); mwDrawProg();
      if (!cur) { const n = Math.max(1, Math.min(10, parseInt(it.sets, 10) || 3)); mwAfterSet(items, x, Number(it.rest) || 0, list.length >= n); }
    });
  });
}

// after a set: the plan's rest; after the last set of an exercise: the longer rest before the next one
function mwAfterSet(items, x, rest, exDone) {
  const today = mwToday();
  const isDone = (i, j) => { const ex = mwLib(i.exercise), n = Math.max(1, Math.min(10, parseInt(i.sets, 10) || 3));
    return ex ? mwLogs(ex.id, today).length >= n : [...Array(n).keys()].every(k => mwTicks(MW.day).has(`${j}-${k}`)); };
  const next = items.find((i, j) => j !== x && !isDone(i, j));
  if (!next && exDone) { mwRestStop(); mwBuzz([40, 60, 40, 60, 120]); return; }
  if (exDone) return mwRest(mwExRest() * 60, `Rest before ${next.exercise}`, true);
  if (rest > 0) mwRest(rest, `Rest · ${items[x].exercise}`);
}
const MWR = { end: 0, total: 0, t: null };
function mwRest(sec, label, between) {
  clearInterval(MWR.t); MWR.total = sec; MWR.end = Date.now() + sec * 1000;
  let el = $('mw-rest');
  if (!el) { el = document.createElement('div'); el.id = 'mw-rest'; el.className = 'mw-rest'; el.setAttribute('role', 'timer'); document.body.append(el); }
  el.innerHTML = `<span class="mw-rest-ring"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" class="trk"/><circle cx="24" cy="24" r="20" class="val" id="mw-rest-arc" transform="rotate(-90 24 24)"/></svg></span>
    <span class="mw-rest-txt"><b id="mw-rest-s"></b><small>${esc(label)}</small></span>
    <button class="btn btn-ghost sm" id="mw-rest-add">+15s</button><button class="btn btn-ghost sm" id="mw-rest-skip">Skip</button>
    ${between ? `<div class="mw-rest-min" role="group" aria-label="Rest between exercises">${[2, 3, 4, 5].map(n => `<button type="button" data-exmin="${n}" aria-pressed="${n * 60 === sec}">${n} min</button>`).join('')}</div>` : ''}`;
  el.classList.remove('ding'); el.hidden = false; requestAnimationFrame(() => el.classList.add('show'));
  $('mw-rest-add').onclick = () => { MWR.end += 15000; MWR.total += 15; tick(); };
  $('mw-rest-skip').onclick = () => mwRestStop();
  el.querySelectorAll('[data-exmin]').forEach(b => b.onclick = () => { try { localStorage.setItem('gg-m-exrest', b.dataset.exmin); } catch (_) {} mwRest(Number(b.dataset.exmin) * 60, label, true); });
  const C = 2 * Math.PI * 20;
  const tick = () => {
    const left = Math.max(0, Math.ceil((MWR.end - Date.now()) / 1000)), s = $('mw-rest-s'), arc = $('mw-rest-arc');
    if (!s) return clearInterval(MWR.t);
    s.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : left;
    arc.setAttribute('stroke-dasharray', `${(C * left / Math.max(1, MWR.total)).toFixed(1)} ${C.toFixed(1)}`);
    if (left <= 0) {
      clearInterval(MWR.t); el.classList.add('ding'); s.textContent = 'Go'; mwBuzz([180, 90, 180]);
      try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.15, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + .4); o.start(); o.stop(a.currentTime + .4); } catch (_) {}
      setTimeout(mwRestStop, 2500);
    }
  };
  tick(); MWR.t = setInterval(tick, 250);
}
function mwRestStop() { clearInterval(MWR.t); const el = $('mw-rest'); if (el) { el.classList.remove('show'); setTimeout(() => { el.hidden = true; }, 250); } }
addEventListener('hashchange', () => { if (location.hash !== '#myworkout') mwRestStop(); });

async function mwPlay(id) {
  const v = (MW.videos || []).find(x => x.id === id); if (!v) return;
  const y = (String(v.video_url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/) || [])[1];
  if (y) return openModal({ title: esc(v.title), wide: true, body: `<div class="mv-frame"><iframe src="https://www.youtube-nocookie.com/embed/${y}?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(v.title)}"></iframe></div>` });
  if (!v.video_path) return window.open(v.video_url, '_blank', 'noopener');
  const { data, error } = await sb.storage.from('member-videos').createSignedUrl(v.video_path, 4 * 3600);
  if (error) return toast(errText(error), 'bad');
  openModal({ title: esc(v.title), wide: true, body: `<video class="mv-video" src="${esc(data.signedUrl)}" controls autoplay playsinline style="width:100%;border-radius:12px"></video>${v.description ? `<p>${esc(v.description)}</p>` : ''}` });
}

/* ---------- food today ---------- */
function mwDrawFood() {
  const box = $('mw-body'); if (!box || MW.tab !== 'food') return;
  const F = MW.food, G = F.goals, rows = F.rows, t = nutriTotals(rows), day = F.day, today = mwToday(), goalW = G?.water || 8;
  const pct = (v, g) => g ? Math.min(100, v / g * 100) : 0, left = G ? Math.round(G.kcal - t.kcal) : 0;
  const macro = (l, v, g) => `<div><span>${l}</span><b>${mwN(v)}${g ? ` <small>/ ${mwN(g)} g</small>` : ' <small>g</small>'}</b>${g ? `<div class="mw-bar"><i style="width:${pct(v, g).toFixed(1)}%"></i></div>` : ''}</div>`;
  box.innerHTML = `
    <div class="mw-daynav"><button type="button" class="icon-btn" id="mwd-prev" aria-label="Previous day">‹</button><b>${day === today ? 'Today' : fmtDay(day)}</b><button type="button" class="icon-btn" id="mwd-next" aria-label="Next day" ${day >= today ? 'disabled' : ''}>›</button></div>
    ${F.err ? `<p class="error">${esc(F.err)}</p>` : ''}
    <div class="mw-an-grid mw-foodg">
      <section class="panel"><div class="panel-head"><h2>Calories</h2><button class="btn btn-ghost sm" id="mw-goal">${G ? 'Daily goals' : 'Set a daily goal'}</button></div>
        <div class="mw-kcal"><b>${mwN(t.kcal)}</b> <span class="muted">${G ? `of ${mwN(G.kcal)} kcal · ${left >= 0 ? `${mwN(left)} left` : `<span class="up">${mwN(-left)} over</span>`}` : 'kcal'}</span></div>
        ${G ? `<div class="mw-bar ${t.kcal > G.kcal ? 'over' : ''}"><i style="width:${pct(t.kcal, G.kcal).toFixed(1)}%"></i></div>` : ''}
        <div class="mw-mac">${macro('Protein', t.protein, G?.protein_g)}${macro('Carbs', t.carbs, G?.carbs_g)}${macro('Fat', t.fat, G?.fat_g)}</div>
        <div class="mw-water"><span>Water</span><button type="button" class="icon-btn" data-w="-1" aria-label="One glass less" ${F.water ? '' : 'disabled'}>−</button><b id="mw-w">${F.water} <small>/ ${goalW} glasses</small></b><button type="button" class="icon-btn" data-w="1" aria-label="One glass more">+</button></div></section>
      <section class="panel"><div class="panel-head"><h2>Meals</h2><button class="btn btn-primary sm" id="mw-addfood">+ Add food</button></div>
        ${MW_MEALS.map(([k, l]) => { const r = rows.filter(x => x.meal === k);
          return `<div class="mw-meal"><div class="mw-meal-h"><h3>${l}</h3><span class="muted small">${r.length ? `${mwN(nutriTotals(r).kcal)} kcal` : ''}</span><button type="button" class="icon-btn sm" data-addmeal="${k}" aria-label="Add to ${l.toLowerCase()}">+</button></div>
            ${r.length ? `<ul class="hist">${r.map(x => `<li><span>${esc(x.name)} <span class="muted small">${Number(x.qty) !== 1 ? `× ${Number(x.qty)}` : ''} ${esc(x.serving || '')}</span></span><span class="hist-right"><span class="small">${mwN(x.kcal)} kcal</span><button class="icon-btn sm" data-del="${x.id}" aria-label="Remove ${esc(x.name)}">✕</button></span></li>`).join('')}</ul>` : ''}</div>`; }).join('')}</section>
      <section class="panel"><div class="panel-head"><h2>Last 7 days</h2></div>${mwFoodWeek(F.week, G)}</section>
    </div>`;
  const to = async d => { await mwLoadFood(d); mwDrawFood(); };
  $('mwd-prev').addEventListener('click', () => to(mwAdd(day, -1)));
  $('mwd-next').addEventListener('click', () => { if (day < today) to(mwAdd(day, 1)); });
  $('mw-goal').addEventListener('click', mwGoals);
  $('mw-addfood').addEventListener('click', () => mwAddFood(day));
  box.querySelectorAll('[data-addmeal]').forEach(b => b.addEventListener('click', () => mwAddFood(day, b.dataset.addmeal)));
  box.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const { error } = await sb.from('food_log').delete().eq('id', b.dataset.del);
    if (error) return toast(errText(error), 'bad'); await mwFoodChanged(day);
  })));
  box.querySelectorAll('[data-w]').forEach(b => b.addEventListener('click', async () => {
    const was = F.water; F.water = Math.max(0, Math.min(40, was + Number(b.dataset.w))); if (F.water === was) return;
    $('mw-w').firstChild.nodeValue = `${F.water} `; box.querySelector('[data-w="-1"]').disabled = !F.water; mwBuzz(6);
    const { error } = await sb.from('water_log').upsert({ member_id: MW.me, day, glasses: F.water }, { onConflict: 'member_id,day' });
    if (error) { F.water = was; mwDrawFood(); toast(errText(error), 'bad'); }
  }));
}
// calories of the last 7 days as bars, with the daily goal
function mwFoodWeek(rows, G) {
  const today = mwToday(), days = Array.from({ length: 7 }, (_, i) => { const d = mwAdd(today, i - 6), r = rows.filter(x => x.day === d); return { d, n: r.length, ...nutriTotals(r) }; });
  const on = days.filter(d => d.n), top = Math.max(G?.kcal || 0, ...days.map(d => d.kcal), 1);
  if (!on.length) return '<p class="muted small">Log your food for a few days to see your week.</p>';
  const full = on.filter(d => d.d !== today), A = full.length ? full : on, avg = k => A.reduce((n, d) => n + d[k], 0) / A.length;      // today is not finished yet
  return `<div class="mw-wk" role="img" aria-label="Calories a day: ${days.map(d => `${fmtDay(d.d)} ${mwN(d.kcal)}`).join(', ')}">${G ? `<i class="goal" style="bottom:calc(20px + ${(G.kcal / top * 96).toFixed(1)}px)"></i>` : ''}${days.map(d => `<div class="${G && d.kcal > G.kcal ? 'over' : ''} ${d.d === today ? 'today' : ''}"><em>${d.n ? mwN(d.kcal) : ''}</em><b style="height:${(d.kcal / top * 96).toFixed(1)}px"></b><span>${new Date(d.d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' })}</span></div>`).join('')}</div>
    <p class="muted small" style="margin:.5rem 0 0">Average ${mwN(avg('kcal'))} kcal and ${mwN(avg('protein'))} g protein on ${A.length} logged day${A.length === 1 ? '' : 's'}${full.length ? ', without today' : ''}${G ? `. The line is your goal, ${mwN(G.kcal)} kcal` : ''}.</p>`;
}
function mwGoals() {
  const w = (MW.home?.progress || []).filter(r => r.weight != null).pop();
  const body = openModal({ title: 'Daily goals', body: `<form id="mwg-form" class="form" novalidate>${goalsFormHTML(MW.food.goals, { weight: w?.weight || '' })}
    <p class="error" id="mwg-err" role="alert" hidden></p><div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mwg-save">Save goals</button></div></form>` });
  const form = body.querySelector('#mwg-form'), read = wireGoalsForm(form);
  form.addEventListener('submit', async e => {
    e.preventDefault(); const err = $('mwg-err'), v = read();
    if (v.error) { err.textContent = v.error; err.hidden = false; return; }
    await busy($('mwg-save'), 'Saving…', async () => {
      const { data, error } = await sb.from('nutrition_goals').upsert({ member_id: MW.me, ...v, set_by: 'member', updated_at: new Date().toISOString() }, { onConflict: 'member_id' }).select().single();
      if (error) { err.textContent = errText(error); err.hidden = false; return; }
      MW.food.goals = data; closeModal(); toast('Goals saved', 'good'); mwDrawFood();
    });
  });
}
const mwMealNow = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 19 ? 'snacks' : 'dinner'; };
async function mwFoods() {
  if (MW.foods) return;
  const [fs, rc] = await Promise.all([
    sb.from('foods').select('id, name, name_ur, category, serving, kcal, protein').eq('active', true).order('name').limit(2000),
    sb.from('food_log').select('food_id, created_at').eq('member_id', MW.me).not('food_id', 'is', null).gte('day', mwAdd(mwToday(), -30)).order('created_at', { ascending: false }).limit(200)]);
  MW.foods = fs.data || [];
  const seen = new Set(); MW.recent = (rc.data || []).filter(r => !seen.has(r.food_id) && seen.add(r.food_id)).slice(0, 15).map(r => r.food_id);
}
async function mwAddFood(day = MW.food.day, meal = mwMealNow()) {
  const body = openModal({ title: 'Add food', body: '<div class="charging"><span></span></div>', onClose: () => { if (added) mwFoodChanged(day); } }); let added = false;
  await mwFoods();
  let q = '', pick = null, qty = 1;
  const list = () => {
    const s = q.trim().toLowerCase();
    const recent = MW.recent.map(id => MW.foods.find(f => f.id === id)).filter(Boolean);
    const hits = s ? MW.foods.filter(f => `${f.name} ${f.name_ur || ''} ${f.category || ''}`.toLowerCase().includes(s)).slice(0, 40) : recent;
    return hits.length ? `${s ? '' : '<p class="muted small" style="margin:.2rem 0">Recent</p>'}<ul class="mw-foodlist">${hits.map(f => `<li><button type="button" data-food="${f.id}"><span><b>${esc(f.name)}</b><small class="muted">${esc(f.serving || '1 serving')}</small></span><span class="muted small">${mwN(f.kcal)} kcal</span></button></li>`).join('')}</ul>`
      : `<p class="muted small">${s ? 'No food matches. Try another word.' : 'Search for a food, e.g. roti, daal, chicken.'}</p>`;
  };
  const draw = () => {
    if (pick) {
      const f = pick;
      setModal(`Add ${esc(f.name)}`, `<form id="mwf-form" class="form" novalidate>
        <div class="chips tight">${MW_MEALS.map(([k, l]) => `<label class="chip"><input type="radio" name="meal" value="${k}" ${k === meal ? 'checked' : ''}>${l}</label>`).join('')}</div>
        <div class="mw-qty"><button type="button" class="icon-btn" data-q="-0.5" aria-label="Less">−</button><b id="mwf-q">${qty}</b><span class="muted">× ${esc(f.serving || 'serving')}</span><button type="button" class="icon-btn" data-q="0.5" aria-label="More">+</button></div>
        <p class="mw-kcal" id="mwf-k"></p>
        <p class="error" id="mwf-err" hidden></p>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" id="mwf-back">Back</button><button class="btn btn-primary" id="mwf-add">Add</button></div></form>`);
      const k = () => { $('mwf-q').textContent = qty; $('mwf-k').innerHTML = `<b>${mwN(f.kcal * qty)}</b> <span class="muted">kcal · ${mwN(f.protein * qty)} g protein</span>`; };
      k();
      document.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => { qty = Math.max(0.5, Math.min(20, qty + Number(b.dataset.q))); k(); }));
      document.querySelectorAll('#mwf-form [name=meal]').forEach(r => r.addEventListener('change', () => { meal = r.value; }));
      $('mwf-back').addEventListener('click', () => { pick = null; draw(); });
      $('mwf-form').addEventListener('submit', async e => {
        e.preventDefault();
        await busy($('mwf-add'), 'Adding…', async () => {
          const { error } = await sb.from('food_log').insert({ member_id: MW.me, day, meal, food_id: f.id, qty });
          if (error) { const x = $('mwf-err'); x.textContent = errText(error); x.hidden = false; return; }
          MW.recent = [f.id, ...MW.recent.filter(id => id !== f.id)];
          added = true; toast(`Added ${f.name}`, 'good'); closeModal();
        });
      });
      return;
    }
    setModal('Add food', `<input type="search" id="mwf-q-in" placeholder="Search food, e.g. roti" value="${esc(q)}" autocomplete="off"><div id="mwf-list">${list()}</div>`);
    const inp = $('mwf-q-in'); inp.focus(); inp.setSelectionRange(q.length, q.length);
    inp.addEventListener('input', () => { q = inp.value; $('mwf-list').innerHTML = list(); wire(); });
    wire();
  };
  const wire = () => document.querySelectorAll('[data-food]').forEach(b => b.addEventListener('click', () => { pick = MW.foods.find(f => f.id === b.dataset.food); qty = 1; draw(); }));
  draw();
}

/* ---------- progress ---------- */
function mwBests() {
  const lib = MW.lifts?.lib || [], by = {};
  (MW.lifts?.logs || []).forEach(l => {
    const ex = lib.find(e => e.id === l.e); if (!ex) return;
    const load = mwLoad(ex), v = load === 'kg' ? Number(l.kg) : load === 'plate' ? l.p : load === 'time' ? Number(l.min) : l.r;
    if (v == null || mwKind(l) !== load) return;
    const b = by[l.e];
    if (!b || v > b.v || (v === b.v && l.d > b.d)) by[l.e] = { v, d: l.d, ex, l, load };
  });
  return Object.values(by).sort((a, b) => (a.d < b.d ? 1 : -1));
}
function mwChart(pts) {
  if (pts.length < 2) return '<p class="muted small">Log your weight a few times to see the graph.</p>';
  const W = 320, H = 90, ys = pts.map(r => Number(r.weight)), lo = Math.min(...ys) - 0.5, hi = Math.max(...ys) + 0.5;
  const x = i => 6 + (i * (W - 12)) / (pts.length - 1), y = v => 8 + ((hi - v) * (H - 16)) / (hi - lo || 1);
  const d = pts.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(Number(r.weight)).toFixed(1)}`).join('');
  return `<svg class="mw-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight from ${ys[0]} to ${ys[ys.length - 1]} kg"><path d="${d}" class="ln"/>${pts.map((r, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(Number(r.weight)).toFixed(1)}" r="${i === pts.length - 1 ? 4 : 2.5}" class="pt"><title>${fmtDay(r.date)}: ${r.weight} kg</title></circle>`).join('')}</svg>`;
}
function mwDrawProg() {
  const box = $('mw-body'); if (!box || MW.tab !== 'progress') return;
  const all = MW.home?.progress || [], pts = all.filter(r => r.weight != null).slice(-20), bests = mwBests(), rows = [...all].reverse();
  const last = pts[pts.length - 1], first = pts[0], d = last && first !== last ? Number(last.weight) - Number(first.weight) : null;
  const M = [['waist', 'Waist'], ['chest', 'Chest'], ['arms', 'Arms'], ['thighs', 'Thighs'], ['fat', 'Body fat']].filter(([k]) => all.some(r => r[k] != null));
  const show = MW.allBests ? bests : bests.slice(0, 8);
  box.innerHTML = `<div class="mw-an-grid">
    <section class="panel"><div class="panel-head"><h2>Weight</h2><button class="btn btn-primary sm" id="mw-logw">+ Log weight</button></div>
      ${last ? `<div class="mw-kcal"><b>${Number(last.weight)} kg</b> <span class="muted small">${fmtDay(last.date)}${d != null ? ` · ${d > 0 ? '+' : ''}${d.toFixed(1)} kg since ${fmtDay(first.date)}` : ''}</span></div>` : ''}
      ${mwChart(pts)}
      ${M.length ? `<div class="mw-mac">${M.map(([k, l]) => { const v = all.filter(r => r[k] != null), z = v[v.length - 1], a = v[0], x = Number(z[k]) - Number(a[k]); return `<div><span>${l}</span><b>${Number(z[k])} <small>${k === 'fat' ? '%' : 'cm'}</small></b>${v.length > 1 && x ? `<small class="muted">${x > 0 ? '+' : ''}${+x.toFixed(1)} since ${fmtDay(a.date)}</small>` : ''}</div>`; }).join('')}</div>` : ''}</section>
    <section class="panel"><div class="panel-head"><h2>Best lifts</h2></div>
      ${bests.length ? `<ul class="mw-bests">${show.map(b => `<li><span>${esc(b.ex.name)} <small class="muted">${fmtDay(b.d)}</small></span><b>${esc(mwSetText(b.l, b.load))}</b></li>`).join('')}</ul>${bests.length > 8 ? `<button class="link-btn" id="mw-allb">${MW.allBests ? 'Show fewer' : `Show all ${bests.length}`}</button>` : ''}` : '<p class="muted small">Log your sets in Workout to see your bests.</p>'}</section>
    <section class="panel mw-hist"><div class="panel-head"><h2>History</h2></div>
      ${rows.length ? `<div class="table-wrap"><table class="table mw-htab"><thead><tr><th>Date</th><th>Weight</th>${M.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(r => `<tr><td>${fmtDay(r.date)}</td><td>${r.weight ?? '—'}</td>${M.map(([k]) => `<td>${r[k] ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="muted small">Nothing logged yet. Tap “Log weight” to start.</p>'}</section></div>`;
  $('mw-logw').addEventListener('click', mwLogWeight);
  $('mw-allb')?.addEventListener('click', () => { MW.allBests = !MW.allBests; mwDrawProg(); });
}
function mwLogWeight() {
  const body = openModal({ title: 'Log weight', body: `
    <form id="mwm-form" class="form" novalidate>
      <div class="grid2">
        <label>Date<input name="date" type="date" value="${mwToday()}" max="${mwToday()}"></label>
        <label>Weight (kg)<input name="weight" type="number" step="0.1" min="20" max="300" inputmode="decimal" required></label>
      </div>
      <details><summary class="small">Add measurements (optional)</summary><div class="grid2">
        <label>Waist (cm)<input name="waist" type="number" step="0.5" inputmode="decimal"></label><label>Chest (cm)<input name="chest" type="number" step="0.5" inputmode="decimal"></label>
        <label>Arms (cm)<input name="arms" type="number" step="0.5" inputmode="decimal"></label><label>Thighs (cm)<input name="thighs" type="number" step="0.5" inputmode="decimal"></label>
        <label>Body fat (%)<input name="fat" type="number" step="0.1" inputmode="decimal"></label></div></details>
      <p class="error" id="mwm-err" hidden></p>
      <div class="btn-row end"><button class="btn btn-primary" id="mwm-save">Save</button></div>
    </form>` });
  const f = body.querySelector('#mwm-form'), n = k => mwNum(f.elements[k].value);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#mwm-err');
    if (!n('weight')) { err.textContent = 'Write your weight.'; err.hidden = false; return; }
    await busy(body.querySelector('#mwm-save'), 'Saving…', async () => {
      const { error } = await sb.rpc('member_log_measure', { p_date: f.date.value || null, p_weight: n('weight'), p_waist: n('waist'), p_chest: n('chest'), p_arms: n('arms'), p_thighs: n('thighs'), p_fat: n('fat') });
      if (error) { err.textContent = errText(error); err.hidden = false; return; }
      const { data } = await sb.rpc('member_home'); if (data) MW.home = data;
      closeModal(); toast('Weight saved', 'good'); mwDrawProg();
    });
  });
}

/* ---------- analysis (Analysis tab) ---------- */
const MW_GROUPS = [['Chest', ['chest']], ['Back', ['back']], ['Legs', ['quads', 'hamstrings', 'glutes', 'calves', 'legs']], ['Shoulders', ['shoulders']], ['Arms', ['biceps', 'triceps', 'forearms', 'arms']], ['Core', ['core', 'abs']]];
const mwGroupOf = muscle => { const m = String(muscle || '').toLowerCase(); return (MW_GROUPS.find(([, ks]) => ks.some(k => m.includes(k))) || [null])[0]; };
const mwTargets = () => { try { const t = JSON.parse(localStorage.getItem('gg-mw-targets') || 'null'); if (t && t.min >= 0 && t.max > t.min) return t; } catch (_) {} return { min: 10, max: 20 }; };
const mwE1rm = l => (l.kg != null && l.r ? Number(l.kg) * (1 + Math.min(l.r, 15) / 30) : null);   // Epley, capped at 15 reps
const mwWeekStart = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return mwIso(d); };
const mwKg = n => `${Math.round(n * 2) / 2} kg`;

async function mwDrawAnalysis(box) {
  const weeks = MW.range || 4, today = mwToday(), from = mwAdd(today, -weeks * 7 + 1);
  box.innerHTML = `<section class="panel mw-an-hl"><div class="panel-head"><h2>Highlights</h2><div class="seg mw-range" role="group" aria-label="Period">${[4, 12].map(w => `<button data-range="${w}" aria-pressed="${weeks === w}">${w} weeks</button>`).join('')}</div></div><div id="mw-hl-body"><div class="charging"><span></span></div></div></section>`;
  box.querySelectorAll('[data-range]').forEach(b => b.addEventListener('click', () => { MW.range = Number(b.dataset.range); mwDrawAnalysis(box); }));
  if (!MW.foodRange || MW.foodRange.from !== from) {
    const { data } = await sb.from('food_log').select('day, kcal, protein').eq('member_id', MW.me).gte('day', from).lte('day', today);
    MW.foodRange = { from, rows: data || [] };
  }
  if (MW.tab !== 'analysis' || currentView !== 'myworkout') return;
  const A = mwAnalyse(weeks);
  $('mw-hl-body').innerHTML = A.highlights.length ? `<ul class="mw-hl">${A.highlights.map(h => `<li class="${h.tone}"><i aria-hidden="true"></i><span>${esc(h.text)}</span></li>`).join('')}</ul>` : '<p class="muted small">Log a few workouts to see your highlights.</p>';
  box.insertAdjacentHTML('beforeend', `
    <div class="mw-an-grid">
      <section class="panel"><div class="panel-head"><h2>Consistency</h2><span class="muted small">${A.perWeek} a week${A.target ? ` · plan ${A.target}` : ''} · ${A.streak} week${A.streak === 1 ? '' : 's'} on target</span></div>
        ${mwCalendar(A)}
        <p class="muted small mw-cal-key"><i class="k0"></i> rest <i class="k1"></i> trained <i class="k2"></i> full plan day</p></section>
      <section class="panel"><div class="panel-head"><h2>Strength</h2>${A.lifts.length ? `<label><span class="sr-only">Exercise</span><select id="mw-lift">${A.lifts.map(x => `<option value="${x.id}" ${x.id === A.lift?.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}</div>
        <div id="mw-strength">${mwStrength(A.lift, from)}</div></section>
      <section class="panel"><div class="panel-head"><h2>Sets per muscle this week</h2><button class="link-btn small" id="mw-targets">Aim ${A.tg.min}–${A.tg.max} · change</button></div>
        <ul class="mw-mus">${A.muscles.map(m => `<li class="${m.n < A.tg.min ? 'low' : m.n > A.tg.max ? 'high' : 'ok'}"><span>${m.g}</span><span class="mw-mbar"><i style="width:${Math.min(100, m.n / (A.tg.max * 1.25) * 100).toFixed(1)}%"></i><b style="left:${(A.tg.min / (A.tg.max * 1.25) * 100).toFixed(1)}%"></b><b style="left:${(A.tg.max / (A.tg.max * 1.25) * 100).toFixed(1)}%"></b></span><span>${m.n}</span></li>`).join('')}</ul>
        <p class="muted small">Working sets you logged since Monday. The marks show your aim.</p></section>
      <section class="panel"><div class="panel-head"><h2>Plan completion</h2><b class="mw-big">${A.completion == null ? '—' : `${A.completion}%`}</b></div>
        ${A.completion == null ? '<p class="muted small">Shows once you log workouts from your plan.</p>' : `<p class="muted small">${A.doneSets} of ${A.planSets} planned sets on ${A.days} workout day${A.days === 1 ? '' : 's'}.</p>`}
        ${A.skipped.length ? `<p class="small">Skipped most: ${A.skipped.map(x => `${esc(x.name)} (${x.n}×)`).join(', ')}</p>` : ''}</section>
      <section class="panel mw-an-wide"><div class="panel-head"><h2>Body and food</h2><span class="muted small">last ${weeks} weeks</span></div>
        <div class="mw-body-row">
          <div>${A.weight ? `<b class="mw-big">${A.weight.avg} kg</b> <span class="muted small">7-day average${A.weight.diff != null ? ` · ${A.weight.diff > 0 ? '+' : ''}${A.weight.diff} kg in ${weeks} weeks` : ''}</span>` : '<span class="muted small">Log your weight to see the trend.</span>'}
            ${A.waist ? `<br><span class="small">Waist ${A.waist.last} cm${A.waist.diff ? ` (${A.waist.diff > 0 ? '+' : ''}${A.waist.diff})` : ''}</span>` : ''}
            ${mwChart((MW.home?.progress || []).filter(r => r.weight != null && r.date >= from))}</div>
          <div>${A.food.days ? `<p class="small"><b>${mwN(A.food.kcal)}</b> kcal a day${A.food.gk ? ` <span class="muted">of ${mwN(A.food.gk)}</span>` : ''}</p>
              <p class="small"><b>${mwN(A.food.protein)} g</b> protein a day${A.food.gp ? ` <span class="muted">of ${mwN(A.food.gp)} g</span>` : ''}</p>
              <p class="muted small">Average of ${A.food.days} day${A.food.days === 1 ? '' : 's'} with food logged${A.food.gp ? ` · protein reached on ${A.food.hit} of them` : ''}.</p>` : '<p class="muted small">Log your food to see averages.</p>'}</div>
        </div></section>
    </div>`);
  $('mw-lift')?.addEventListener('change', e => { MW.liftId = e.target.value; $('mw-strength').innerHTML = mwStrength(A.lifts.find(x => x.id === MW.liftId), from); });
  $('mw-targets').addEventListener('click', () => {
    const t = mwTargets();
    const body = openModal({ title: 'Sets per muscle each week', body: `<form id="mwt-form" class="form" novalidate>
      <p class="muted small" style="margin-top:0">The usual aim is 10 to 20 working sets per muscle group each week.</p>
      <div class="grid2"><label>At least<input name="min" type="number" min="0" max="40" value="${t.min}" inputmode="numeric"></label><label>At most<input name="max" type="number" min="1" max="60" value="${t.max}" inputmode="numeric"></label></div>
      <p class="error" id="mwt-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="mwt-reset">Back to 10–20</button><button class="btn btn-primary">Save</button></div></form>` });
    const f = body.querySelector('#mwt-form'), done = v => { try { localStorage.setItem('gg-mw-targets', JSON.stringify(v)); } catch (_) {} closeModal(); mwDrawAnalysis(box); };
    body.querySelector('#mwt-reset').addEventListener('click', () => done({ min: 10, max: 20 }));
    f.addEventListener('submit', e => { e.preventDefault(); const min = Number(f.min.value), max = Number(f.max.value);
      if (!(max > min) || min < 0) { const x = body.querySelector('#mwt-err'); x.textContent = 'At most must be more than at least.'; x.hidden = false; return; } done({ min, max }); });
  });
}

function mwAnalyse(weeks) {
  const today = mwToday(), from = mwAdd(today, -weeks * 7 + 1), lib = MW.lifts?.lib || [], byId = {}; lib.forEach(e => { byId[e.id] = e; });
  const logs = (MW.lifts?.logs || []).filter(l => l.d >= from && l.d <= today), W = mwWorkout(), tg = mwTargets();
  // consistency
  const trainedAll = new Set((MW.lifts?.logs || []).map(l => l.d)), trained = new Set(logs.map(l => l.d));
  const target = W?.days_per_week || null;
  const perWeek = (trained.size / weeks).toFixed(1).replace(/\.0$/, '');
  let streak = 0; for (let w = 0; w < 52; w++) {
    const ws = mwAdd(mwWeekStart(today), -7 * w), we = mwAdd(ws, 6), n = [...trainedAll].filter(d => d >= ws && d <= we).length;
    if (w === 0 && n < (target || 1)) continue;           // this week isn't over yet
    if (n >= (target || 1)) streak++; else break;
  }
  // plan days: which plan day each workout date was, and completion
  const planDays = W ? [...new Set(W.items.map(i => i.day))] : [];
  const dayItems = d => W.items.filter(i => i.day === d).map(i => ({ ...i, ex: mwLib(i.exercise), n: Math.max(1, Math.min(10, parseInt(i.sets, 10) || 3)) }));
  let planSets = 0, doneSets = 0, days = 0; const skip = {}, full = new Set();
  [...trained].forEach(date => {
    if (!W) return;
    const ids = new Set(logs.filter(l => l.d === date).map(l => l.e));
    let best = null, bestHit = 0;
    planDays.forEach(d => { const hit = dayItems(d).filter(i => i.ex && ids.has(i.ex.id)).length; if (hit > bestHit) { best = d; bestHit = hit; } });
    if (!best) return;
    days++;
    let dayPlan = 0, dayDone = 0;
    dayItems(best).forEach(i => {
      const n = i.ex ? logs.filter(l => l.d === date && l.e === i.ex.id).length : 0;
      dayPlan += i.n; dayDone += Math.min(i.n, n);
      if (!n) skip[i.exercise] = (skip[i.exercise] || 0) + 1;
    });
    planSets += dayPlan; doneSets += dayDone; if (dayDone >= dayPlan) full.add(date);
  });
  const completion = planSets ? Math.round(doneSets / planSets * 100) : null;
  const skipped = Object.entries(skip).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name, n]) => ({ name, n }));
  // strength: kg exercises, the most trained first
  const kgIds = {}; logs.forEach(l => { const e = byId[l.e]; if (e && mwLoad(e) === 'kg' && l.kg != null) (kgIds[l.e] = kgIds[l.e] || new Set()).add(l.d); });
  const lifts = Object.entries(kgIds).sort((a, b) => b[1].size - a[1].size).map(([id]) => byId[id]);
  const lift = lifts.find(x => x.id === MW.liftId) || lifts[0] || null;
  // muscles this week
  const ws = mwWeekStart(today), cnt = {}; MW_GROUPS.forEach(([g]) => { cnt[g] = 0; });
  (MW.lifts?.logs || []).filter(l => l.d >= ws && l.d <= today).forEach(l => { const g = mwGroupOf(byId[l.e]?.muscle); if (g) cnt[g]++; });
  const muscles = MW_GROUPS.map(([g]) => ({ g, n: cnt[g] }));
  // body
  const prog = (MW.home?.progress || []).filter(r => r.weight != null).sort((a, b) => (a.date < b.date ? -1 : 1));
  const avg7 = upto => { const r = prog.filter(x => x.date <= upto && x.date > mwAdd(upto, -7)); return r.length ? r.reduce((n, x) => n + Number(x.weight), 0) / r.length : null; };
  let weight = null;
  if (prog.length) {
    const nowAvg = avg7(today) ?? Number(prog[prog.length - 1].weight), thenRows = prog.filter(x => x.date <= from), then = thenRows.length ? Number(thenRows[thenRows.length - 1].weight) : prog.find(x => x.date >= from)?.weight;
    weight = { avg: Math.round(nowAvg * 10) / 10, diff: then != null && prog.some(x => x.date >= from) ? Math.round((nowAvg - Number(then)) * 10) / 10 : null };
  }
  const ws_ = (MW.home?.progress || []).filter(r => r.waist != null).sort((a, b) => (a.date < b.date ? -1 : 1));
  const waist = ws_.length ? { last: Number(ws_[ws_.length - 1].waist), diff: ws_.length > 1 ? Math.round((Number(ws_[ws_.length - 1].waist) - Number(ws_.filter(x => x.date <= from).pop()?.waist ?? ws_[0].waist)) * 10) / 10 : 0 } : null;
  // food
  const fd = {}; (MW.foodRange?.rows || []).forEach(r => { const x = fd[r.day] = fd[r.day] || { k: 0, p: 0 }; x.k += Number(r.kcal || 0); x.p += Number(r.protein || 0); });
  const fdays = Object.values(fd), G = MW.food?.goals;
  const food = { days: fdays.length, kcal: fdays.length ? fdays.reduce((n, x) => n + x.k, 0) / fdays.length : 0, protein: fdays.length ? fdays.reduce((n, x) => n + x.p, 0) / fdays.length : 0,
                 gk: G?.kcal, gp: G?.protein_g, hit: G ? fdays.filter(x => x.p >= G.protein_g).length : 0 };
  // highlights: the few things worth knowing
  const hl = [];
  lifts.slice(0, 4).forEach(e => {
    const pts = logs.filter(l => l.e === e.id).map(l => ({ d: l.d, v: mwE1rm(l) })).filter(x => x.v);
    if (pts.length < 2) return;
    const firstD = pts.reduce((m, x) => (x.d < m ? x.d : m), pts[0].d), lastD = pts.reduce((m, x) => (x.d > m ? x.d : m), pts[0].d);
    if (firstD === lastD) return;
    const a = Math.max(...pts.filter(x => x.d === firstD).map(x => x.v)), b = Math.max(...pts.filter(x => x.d === lastD).map(x => x.v)), dlt = Math.round((b - a) * 2) / 2;
    if (Math.abs(dlt) >= 2.5) hl.push({ tone: dlt > 0 ? 'good' : 'warn', text: `${e.name} ${dlt > 0 ? 'up' : 'down'} ${Math.abs(dlt)} kg in ${weeks} weeks (one-rep estimate)` });
  });
  const low = muscles.filter(m => m.n < tg.min && m.g !== 'Core').sort((a, b) => a.n - b.n)[0];
  if (low && logs.length) hl.push({ tone: 'warn', text: `${low.g}: ${low.n} set${low.n === 1 ? '' : 's'} this week (aim ${tg.min}–${tg.max})` });
  if (target && trained.size / weeks < target - 0.5) hl.push({ tone: 'warn', text: `${perWeek} workouts a week, plan is ${target}` });
  else if (target && streak >= 2) hl.push({ tone: 'good', text: `${streak} weeks in a row on target` });
  if (food.gp && food.days >= 3 && food.hit < food.days / 2) hl.push({ tone: 'bad', text: `Protein below goal on ${food.days - food.hit} of ${food.days} days logged` });
  if (weight?.diff) hl.push({ tone: 'info', text: `Weight ${weight.diff > 0 ? 'up' : 'down'} ${Math.abs(weight.diff)} kg in ${weeks} weeks (7-day average)` });
  if (skipped[0] && skipped[0].n >= 2) hl.push({ tone: 'warn', text: `${skipped[0].name} skipped ${skipped[0].n} times` });
  return { highlights: hl.slice(0, 4), trained: trainedAll, full, perWeek, target, streak, lifts, lift, muscles, tg, completion, planSets, doneSets, days, skipped, weight, waist, food };
}

// 12 weeks, one square a day (Monday at the top), newest week on the right
function mwCalendar(A) {
  const today = mwToday(), start = mwAdd(mwWeekStart(today), -77), cols = [];
  for (let w = 0; w < 12; w++) {
    const cells = [];
    for (let d = 0; d < 7; d++) {
      const iso = mwAdd(start, w * 7 + d), fut = iso > today;
      const k = fut ? 'fut' : A.full.has(iso) ? 'k2' : A.trained.has(iso) ? 'k1' : 'k0';
      cells.push(`<i class="${k}" title="${fut ? '' : `${fmtDay(iso)}${k === 'k0' ? '' : ': trained'}`}"></i>`);
    }
    cols.push(`<span>${cells.join('')}</span>`);
  }
  return `<div class="mw-cal" role="img" aria-label="Training days over the last 12 weeks">${cols.join('')}</div>`;
}
function mwStrength(ex, from) {
  if (!ex) return '<p class="muted small">Log weights (kg) in your workout to see your strength trend.</p>';
  const by = {}; (MW.lifts?.logs || []).filter(l => l.e === ex.id && l.d >= from).forEach(l => { const v = mwE1rm(l); if (v && (!by[l.d] || v > by[l.d].v)) by[l.d] = { v, l }; });
  const pts = Object.entries(by).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, x]) => ({ d, ...x }));
  if (!pts.length) return '<p class="muted small">No sets in this period.</p>';
  const best = pts.reduce((a, b) => (b.v > a.v ? b : a)), first = pts[0], last = pts[pts.length - 1];
  const W = 320, H = 110, ys = pts.map(p => p.v), lo = Math.min(...ys) - 2, hi = Math.max(...ys) + 2;
  const x = i => (pts.length === 1 ? W / 2 : 8 + (i * (W - 16)) / (pts.length - 1)), y = v => 8 + ((hi - v) * (H - 24)) / (hi - lo || 1);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const dl = Math.round((last.v - first.v) * 2) / 2;
  return `<p class="small" style="margin:0 0 .3rem"><b class="mw-big">${mwKg(best.v)}</b> <span class="muted">best one-rep estimate${pts.length > 1 ? ` · ${dl > 0 ? '+' : ''}${dl} kg since ${fmtDay(first.d)}` : ''}</span></p>
    <svg class="mw-chart tall" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ex.name)} one-rep estimate from ${mwKg(first.v)} to ${mwKg(last.v)}">
      <text x="2" y="${y(hi - 2) - 3}" class="ax">${Math.round(hi - 2)}</text><text x="2" y="${y(lo + 2) + 12}" class="ax">${Math.round(lo + 2)}</text>
      <path d="${d}" class="ln"/>${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${p === best ? 4.5 : 3}" class="pt"><title>${fmtDay(p.d)}: ${Number(p.l.kg)} kg × ${p.l.r} (≈ ${mwKg(p.v)})</title></circle>`).join('')}</svg>
    <p class="muted small" style="margin:.2rem 0 0">Best set: ${Number(best.l.kg)} kg × ${best.l.r} on ${fmtDay(best.d)}. The estimate turns a set into the weight you could lift once.</p>`;
}

/* ---------- dashboard: a small My workout summary (administrator) ---------- */
async function drawHomeWorkout(box) {
  const prof = await sb.rpc('my_workout_profile');
  if (prof.error || !box.isConnected) return;               // 076 not run: nothing to show
  MW.me = prof.data.member_id; SELF_IDS.add(MW.me);
  const [home, lifts, food] = await Promise.all([sb.rpc('member_home'), sb.rpc('member_lifts'),
    sb.from('food_log').select('kcal').eq('member_id', MW.me).eq('day', todayISO())]);
  if (home.error || !box.isConnected) return;
  MW.home = home.data; MW.lifts = lifts.error ? { lib: [], logs: [] } : lifts.data;
  const W = mwWorkout(), today = mwToday(), logs = MW.lifts.logs || [];
  const mon = mwWeekStart(today), week = new Set(logs.filter(l => l.d >= mon && l.d <= today).map(l => l.d)).size;
  const doneToday = logs.filter(l => l.d === today).length;
  let dayName = 'No plan yet', planned = 0;
  if (W) { const d = mwPickDay(W); dayName = (W.day_names || [])[d - 1] || `Day ${d}`; planned = W.items.filter(i => i.day === d).reduce((n, i) => n + Math.max(1, Math.min(10, parseInt(i.sets, 10) || 3)), 0); }
  const prog = (MW.home.progress || []).filter(r => r.weight != null), last = prog[prog.length - 1];
  const kcal = (food.data || []).reduce((n, r) => n + Number(r.kcal || 0), 0);
  const tg = mwTargets(), byId = {}; (MW.lifts.lib || []).forEach(e => { byId[e.id] = e; });
  const cnt = {}; logs.filter(l => l.d >= mon && l.d <= today).forEach(l => { const g = mwGroupOf(byId[l.e]?.muscle); if (g) cnt[g] = (cnt[g] || 0) + 1; });
  const low = MW_GROUPS.map(([g]) => g).filter(g => g !== 'Core' && (cnt[g] || 0) < tg.min);
  box.hidden = false;
  box.innerHTML = `
    <div class="panel-head"><h2>My workout</h2><a class="btn btn-ghost sm" href="#myworkout">Open</a></div>
    <div class="mw-home">
      <div><span class="muted small">Today</span><b>${esc(dayName)}</b><span class="small">${W ? (doneToday ? `${Math.min(doneToday, planned)} of ${planned} sets done` : `${planned} sets planned`) : '<a href="#myworkout">Make my plan</a>'}</span></div>
      <div><span class="muted small">This week</span><b>${week}${W?.days_per_week ? ` of ${W.days_per_week}` : ''}</b><span class="small">workouts</span></div>
      <div><span class="muted small">Weight</span><b>${last ? `${Number(last.weight)} kg` : '—'}</b><span class="small">${last ? fmtDay(last.date) : 'not logged'}</span></div>
      <div><span class="muted small">Calories today</span><b>${mwN(kcal)}</b><span class="small">${MW.food?.goals?.kcal ? `of ${mwN(MW.food.goals.kcal)}` : 'kcal'}</span></div>
    </div>
    ${logs.length && low.length ? `<p class="small mw-home-tip">Low this week: ${low.slice(0, 3).join(', ')} (aim ${tg.min}+ sets)</p>` : ''}`;
}
