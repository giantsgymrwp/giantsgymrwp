// Nutrition: shared by the member app (Food tab) and the staff app (members' food diaries).
// Needs 054_nutrition.sql. Built-in Pakistani food list lives in the database (table foods).
const MEALS = [['breakfast', 'Breakfast', '🌅'], ['lunch', 'Lunch', '☀️'], ['dinner', 'Dinner', '🌙'], ['snacks', 'Snacks', '🍎']];
const NUTRIENTS = [
  ['kcal', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['carbs', 'Carbs', 'g'], ['fat', 'Fat', 'g'],
  ['fiber', 'Fibre', 'g'], ['sugar', 'Sugar', 'g'], ['sodium_mg', 'Sodium', 'mg'],
];
// general daily guide for the extra nutrients (adults): fibre at least, sugar and sodium at most
const NUTRI_GUIDE = { fiber: [30, 'at least'], sugar: [50, 'at most'], sodium_mg: [2300, 'at most'] };
const ACTIVITY = [['1.2', 'Little exercise (desk job)'], ['1.375', 'Light: gym 1–3 days a week'], ['1.55', 'Moderate: gym 3–5 days a week'], ['1.725', 'Very active: gym 6–7 days / hard work']];
const AIMS = [['lose', 'Lose weight (about ½ kg a week)', -500], ['lose_slow', 'Lose slowly (about ¼ kg a week)', -250], ['keep', 'Keep my weight', 0], ['gain', 'Gain muscle (lean bulk)', 300]];

const nRound = (v, d = 0) => { const n = Number(v) || 0, f = 10 ** d; return Math.round(n * f) / f; };
const nFmt = v => nRound(v).toLocaleString('en-US');
const g1 = v => { const n = nRound(v, 1); return Number.isInteger(n) ? String(n) : n.toFixed(1); };

// Daily calories & macros from a profile (Mifflin–St Jeor × activity, then the aim)
function calcGoals(p) {
  const w = Number(p.weight), h = Number(p.height), a = Number(p.age);
  if (!(w > 25 && w < 300 && h > 100 && h < 250 && a >= 12 && a < 100)) return null;
  const bmr = 10 * w + 6.25 * h - 5 * a + (p.sex === 'female' ? -161 : 5);
  const tdee = bmr * Number(p.activity || 1.375);
  const aim = AIMS.find(x => x[0] === p.aim) || AIMS[2];
  const kcal = Math.max(p.sex === 'female' ? 1200 : 1400, Math.round((tdee + aim[2]) / 10) * 10);
  const protein = Math.round(w * (aim[2] < 0 ? 2 : aim[2] > 0 ? 1.8 : 1.6));
  const fat = Math.round(kcal * 0.25 / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, bmr: Math.round(bmr), tdee: Math.round(tdee) };
}

// add up diary entries
function nutriTotals(rows) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium_mg: 0 };
  (rows || []).forEach(r => NUTRIENTS.forEach(([k]) => { t[k] += Number(r[k]) || 0; }));
  return t;
}
const mealRows = (rows, meal) => (rows || []).filter(r => r.meal === meal);

// one food for a quantity (servings), or for grams if the serving weight is known
function foodFor(f, qty) {
  const o = {}; NUTRIENTS.forEach(([k]) => { o[k] = f[k] == null ? null : Number(f[k]) * qty; }); return o;
}
const servingText = (r) => r.serving === 'quick add' ? 'Quick add' : `${g1(r.qty)} × ${r.serving || 'serving'}`;
const macroText = r => r.serving === 'quick add' && !Number(r.protein) && !Number(r.carbs) && !Number(r.fat) ? '' : ` · P ${g1(r.protein)} · C ${g1(r.carbs)} · F ${g1(r.fat)}`;

// Goal − Food = Remaining
function remainingParts(goals, tot) {
  const goal = Number(goals?.kcal) || 0, food = Math.round(tot.kcal), left = goal - food;
  return { goal, food, left, over: goal && left < 0 };
}
// a macro bar: eaten / goal grams
function macroBar(label, eaten, goal, cls) {
  const pct = goal ? Math.min(100, (eaten / goal) * 100) : 0, over = goal && eaten > goal * 1.05;
  return `<div class="nu-macro ${cls} ${over ? 'over' : ''}"><div class="nu-macro-top"><span>${label}</span><b>${g1(eaten)}<small> / ${goal ? goal + ' g' : '—'}</small></b></div>
    <div class="nu-bar"><i style="width:${pct.toFixed(1)}%"></i></div></div>`;
}
// last-7-days calories chart (SVG bars with the goal as a line)
function nutriWeekChart(days, goal) {
  const W = 320, H = 130, pad = 18, bw = (W - pad * 2) / days.length;
  const max = Math.max(goal || 0, ...days.map(d => d.kcal), 500) * 1.12;
  const y = v => H - 22 - (v / max) * (H - 34);
  const bars = days.map((d, i) => {
    const x = pad + i * bw + bw * 0.18, w = bw * 0.64, top = y(d.kcal), over = goal && d.kcal > goal * 1.05;
    const lbl = new Date(d.day + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'narrow' });
    return `<g><rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0, H - 22 - top).toFixed(1)}" rx="4" class="${d.kcal ? (over ? 'over' : 'ok') : 'none'}"><title>${d.day}: ${nFmt(d.kcal)} kcal</title></rect>
      <text x="${(x + w / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${lbl}</text>
      ${d.kcal ? `<text x="${(x + w / 2).toFixed(1)}" y="${(top - 4).toFixed(1)}" text-anchor="middle" class="v">${d.kcal >= 1000 ? (d.kcal / 1000).toFixed(1) + 'k' : Math.round(d.kcal)}</text>` : ''}</g>`;
  }).join('');
  const gl = goal ? `<line x1="${pad}" x2="${W - pad}" y1="${y(goal).toFixed(1)}" y2="${y(goal).toFixed(1)}" class="goal"/><text x="${W - pad}" y="${(y(goal) - 4).toFixed(1)}" text-anchor="end" class="g">goal ${nFmt(goal)}</text>` : '';
  return `<svg class="nu-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Calories, last ${days.length} days">${gl}${bars}</svg>`;
}
// group diary rows by day for the last n days ending at `end`
function nutriDays(rows, end, n, addDays) {
  const by = {}; (rows || []).forEach(r => { (by[r.day] ||= []).push(r); });
  return Array.from({ length: n }, (_, i) => { const day = addDays(end, i - n + 1), t = nutriTotals(by[day]); return { day, ...t, logged: !!by[day] }; });
}
// the goals form (calculator + numbers), used by members and by staff
function goalsFormHTML(g, prefill = {}) {
  const p = { sex: 'male', activity: '1.375', aim: 'keep', ...prefill, ...(g?.profile || {}) };
  return `
    <fieldset class="nu-calc"><legend>Work it out for me</legend>
      <div class="seg nu-sex" role="radiogroup">${[['male', 'Male'], ['female', 'Female']].map(([k, l]) => `<label><input type="radio" name="sex" value="${k}" ${p.sex === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div class="grid3">
        <label>Age<input name="age" type="number" inputmode="numeric" min="12" max="99" value="${esc(p.age ?? '')}"></label>
        <label>Height (cm)<input name="height" type="number" inputmode="decimal" min="100" max="250" value="${esc(p.height ?? '')}"></label>
        <label>Weight (kg)<input name="weight" type="number" inputmode="decimal" min="25" max="300" step="0.1" value="${esc(p.weight ?? '')}"></label>
      </div>
      <label>How active?<select name="activity">${ACTIVITY.map(([v, l]) => `<option value="${v}" ${String(p.activity) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Goal<select name="aim">${AIMS.map(([v, l]) => `<option value="${v}" ${p.aim === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button type="button" class="btn btn-ghost btn-block" id="nu-calc-go">Work out my goals</button>
      <p class="muted small" id="nu-calc-out" aria-live="polite"></p>
    </fieldset>
    <h3 class="sub-h">Daily goals</h3>
    <div class="grid2">
      <label>Calories (kcal)<input name="kcal" type="number" inputmode="numeric" min="800" max="6000" step="10" value="${esc(g?.kcal ?? '')}" required></label>
      <label>Protein (g)<input name="protein_g" type="number" inputmode="numeric" min="0" max="500" value="${esc(g?.protein_g ?? '')}" required></label>
      <label>Carbs (g)<input name="carbs_g" type="number" inputmode="numeric" min="0" max="900" value="${esc(g?.carbs_g ?? '')}" required></label>
      <label>Fat (g)<input name="fat_g" type="number" inputmode="numeric" min="0" max="400" value="${esc(g?.fat_g ?? '')}" required></label>
      <label>Water (glasses)<input name="water" type="number" inputmode="numeric" min="1" max="30" value="${esc(g?.water ?? 8)}"></label>
    </div>
    <p class="muted small" id="nu-macro-kcal"></p>`;
}
function wireGoalsForm(form) {
  const out = form.querySelector('#nu-calc-out'), mk = form.querySelector('#nu-macro-kcal');
  const prof = () => ({ sex: form.querySelector('[name=sex]:checked')?.value || 'male', age: form.age.value, height: form.height.value, weight: form.weight.value, activity: form.activity.value, aim: form.aim.value });
  const macroCheck = () => {
    const k = (+form.protein_g.value || 0) * 4 + (+form.carbs_g.value || 0) * 4 + (+form.fat_g.value || 0) * 9;
    mk.textContent = k ? `Protein, carbs and fat add up to about ${nFmt(k)} kcal${form.kcal.value && Math.abs(k - form.kcal.value) > 120 ? ` (your calorie goal is ${nFmt(form.kcal.value)})` : ''}.` : '';
  };
  form.querySelector('#nu-calc-go').addEventListener('click', () => {
    const r = calcGoals(prof());
    if (!r) { out.textContent = 'Fill in age, height and weight first.'; return; }
    form.kcal.value = r.kcal; form.protein_g.value = r.protein_g; form.carbs_g.value = r.carbs_g; form.fat_g.value = r.fat_g;
    out.innerHTML = `Your body uses about <b>${nFmt(r.tdee)} kcal</b> a day. Goal set to <b>${nFmt(r.kcal)} kcal</b>, with ${r.protein_g} g protein.`;
    macroCheck();
  });
  ['protein_g', 'carbs_g', 'fat_g', 'kcal'].forEach(n => form[n].addEventListener('input', macroCheck));
  macroCheck();
  return () => {
    const v = { kcal: +form.kcal.value, protein_g: +form.protein_g.value, carbs_g: +form.carbs_g.value, fat_g: +form.fat_g.value, water: +form.water.value || 8 };
    if (!(v.kcal >= 800 && v.kcal <= 6000)) return { error: 'Daily calories should be between 800 and 6000.' };
    const pr = prof(); const profile = Object.fromEntries(Object.entries(pr).filter(([, x]) => x !== '' && x != null));
    return { ...v, profile };
  };
}

/* ---------- diet plans (087): shared by the staff builder, the print and the member app ---------- */
// slot, name, which meal of the food diary it counts as
const DIET_SLOTS = [['sehri', 'Sehri', 'breakfast'], ['breakfast', 'Breakfast', 'breakfast'], ['midmorning', 'Mid-morning', 'snacks'], ['lunch', 'Lunch', 'lunch'],
  ['evening', 'Evening snack', 'snacks'], ['pre', 'Before training', 'snacks'], ['post', 'After training', 'snacks'], ['iftar', 'Iftar', 'dinner'], ['dinner', 'Dinner', 'dinner'], ['bed', 'Before bed', 'snacks']];
const slotName = k => (DIET_SLOTS.find(s => s[0] === k) || [, 'Meal'])[1];
const slotMeal = k => (DIET_SLOTS.find(s => s[0] === k) || [, , 'snacks'])[2];
const dietItems = o => (o?.items || []).map(i => ({ ...i, ...foodFor(i, Number(i.qty) || 0) }));      // values for the amount given
const dietOption = o => nutriTotals(dietItems(o));
const dietDay = meals => nutriTotals((meals || []).flatMap(m => dietItems(m.options?.[0])));                // first choice of each meal
// "2 × 1 medium roti" reads badly on a plan: 2 medium roti
const dietNice = v => ({ 0.25: '¼', 0.5: '½', 0.75: '¾' }[v] || (v % 1 === 0.5 ? `${Math.floor(v)}½` : g1(v)));
// "1/2 fruit" -> { n: 0.5, unit: 'fruit' }
function dietParse(s) { const m = String(s).match(/^(\d+(?:\.\d+)?)(?:\/(\d+))?\s*(.*)$/); return m && { n: Number(m[1]) / Number(m[2] || 1), unit: m[3] }; }
function dietAmount(i) {
  const q = Number(i.qty) || 0, s = String(i.serving || ''), x = dietParse(s);
  if (!x) return `${dietNice(q)} × ${s || 'serving'}`;
  if (/\+|^-/.test(x.unit)) return q === 1 ? s : `${dietNice(q)} × ${s}`;
  const n = nRound(q * x.n, 2);
  const unit = n > 1 ? x.unit.replace(/^(boiled |fried )?(egg white|egg|bowl|slice|cup|plate|breast|serving|fruit|glass|scoop|tablespoon|teaspoon|piece|bar|handful|bottle|can|packet|kebab|samosa|naan|paratha|date)(?![a-z])/i, (_, a, w) => `${a || ''}${w}${/ss$/i.test(w) ? 'es' : 's'}`) : x.unit;
  return `${dietNice(n)} ${unit}`.trim();
}
