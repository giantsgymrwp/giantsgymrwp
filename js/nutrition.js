// Staff app: members' food diaries (054_nutrition.sql). Administrator, managers and trainers.
// Members log food in the member app (Food tab, Giants Plus). Shared helpers: js/nutri.js.
const NU = { tab: 'diet', days: 7, q: '', foodQ: '', foodCat: '' };
const nuCanSee = () => ['owner', 'manager', 'trainer'].includes(ME.role);
const NU_SETUP = 'Run <b>054_nutrition.sql</b> in Supabase to turn on food diaries.';

VIEWS.nutrition = {
  title: 'Nutrition',
  async render(el) {
    if (!nuCanSee()) { el.innerHTML = '<p class="muted">Only the administrator, managers and trainers can see food diaries.</p>'; return; }
    el.innerHTML = `
      <div class="seg seg-scroll" role="tablist">${[['diet', 'Diet plans'], ['messages', 'Messages'], ['members', 'Members’ diaries'], ['foods', 'Food list']].map(([k, l]) => `<button type="button" data-nutab="${k}" aria-selected="${NU.tab === k}">${l}</button>`).join('')}</div>
      <div id="nu-pane" class="nu-pane"></div>`;
    el.querySelectorAll('[data-nutab]').forEach(b => b.addEventListener('click', () => { if (DT.S?.dirty && !confirm('Leave without saving the changes?')) return; DT.id = null; DT.S = null; NU.tab = b.dataset.nutab; VIEWS.nutrition.render(el); }));
    ({ diet: dtPane, messages: coachPane, foods: nuFoodsPane, members: nuMembersPane }[NU.tab] || dtPane)($('nu-pane'));
    if (NU.tab !== 'diet') dtBadge().catch(() => {});
  },
};

/* ---------- members who log food ---------- */
async function nuMembersPane(box) {
  box.innerHTML = '<div class="charging"><span></span></div>';
  const { data, error } = await sb.rpc('nutrition_overview', { p_days: NU.days });
  if (error) { box.innerHTML = `<p class="muted">${/nutrition_overview|schema cache/i.test(error.message) ? NU_SETUP : esc(errText(error))}</p>`; return; }
  const all = data || [], q = NU.q.trim().toLowerCase();
  const rows = all.filter(r => !q || `${r.full_name} ${r.member_code || ''}`.toLowerCase().includes(q));
  const active = all.filter(r => r.days_logged > 0).length;
  const near = r => r.goal_kcal && r.avg_kcal ? Math.abs(r.avg_kcal - r.goal_kcal) <= r.goal_kcal * 0.1 : null;
  box.innerHTML = `
    <div class="stats">
      <div class="stat"><span class="stat-label">Logging food</span><span class="stat-value">${active}</span><span class="stat-note">in the last ${NU.days} days</span></div>
      <div class="stat"><span class="stat-label">With goals</span><span class="stat-value">${all.filter(r => r.goal_kcal).length}</span></div>
      <div class="stat"><span class="stat-label">Near their calorie goal</span><span class="stat-value">${all.filter(r => near(r)).length}</span><span class="stat-note">average within 10%</span></div>
    </div>
    <div class="nu-bar-row">
      <input type="search" id="nu-q" placeholder="Search name or member no." value="${esc(NU.q)}" aria-label="Search members">
      <div class="chips" role="group" aria-label="Period">${[7, 30].map(d => `<button class="chip ${NU.days === d ? 'on' : ''}" data-nudays="${d}">Last ${d} days</button>`).join('')}</div>
    </div>
    ${rows.length ? `<div class="table-wrap"><table class="table compact nu-otable"><thead><tr><th>Member</th><th class="num">Days logged</th><th class="num">Avg kcal</th><th class="num">Avg protein</th><th>Last logged</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr data-nu-mem="${r.member_id}" tabindex="0">
        <td><b>${esc(r.full_name)}</b><br><span class="muted small">${memCode(r.member_code, r.member_id)}${r.section ? ' · ' + SECTION_LABEL[r.section] : ''}</span></td>
        <td class="num">${r.days_logged}<span class="muted small">/${NU.days}</span></td>
        <td class="num">${r.avg_kcal ? nFmt(r.avg_kcal) : '—'}${r.goal_kcal ? `<br><span class="muted small">goal ${nFmt(r.goal_kcal)}</span>` : ''}</td>
        <td class="num">${r.avg_protein ? r.avg_protein + ' g' : '—'}${r.goal_protein ? `<br><span class="muted small">goal ${r.goal_protein} g</span>` : ''}</td>
        <td class="nowrap">${r.last_day ? fmtDay(r.last_day) : '<span class="muted">never</span>'}</td>
        <td><span class="pill ${near(r) ? 'pill-green' : near(r) === false ? 'pill-yellow' : ''}">${near(r) ? 'On track' : near(r) === false ? 'Off goal' : r.goal_kcal ? 'No food yet' : 'No goal'}</span></td></tr>`).join('')}
    </tbody></table></div>`
    : `<p class="empty">${all.length ? 'No member matches.' : 'No member has logged food yet. Members log meals in the member app (Food tab), once they have Giants Plus.'}</p>`}
    <p class="muted small">Tap a member to see their food diary and set their goals.</p>`;
  const qi = box.querySelector('#nu-q');
  qi.addEventListener('input', debounce(() => { NU.q = qi.value; nuMembersPane(box).then(() => { const n = $('nu-q'); n?.focus(); n?.setSelectionRange(n.value.length, n.value.length); }); }, 250));
  box.querySelectorAll('[data-nudays]').forEach(b => b.addEventListener('click', () => { NU.days = +b.dataset.nudays; nuMembersPane(box); }));
  box.querySelectorAll('[data-nu-mem]').forEach(tr => {
    const open = () => { const r = all.find(x => x.member_id === tr.dataset.nuMem); openNutriDiary({ id: r.member_id, full_name: r.full_name, member_code: r.member_code, section: r.section }); };
    tr.addEventListener('click', open); tr.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
  });
}

/* ---------- one member's food diary ---------- */
async function openNutriDiary(mem, day) {
  day = day || todayISO();
  const body = $('modal') ? setModal(`Food diary · ${esc(mem.full_name)}`, '<div class="charging"><span></span></div>')
    : openModal({ title: `Food diary · ${esc(mem.full_name)}`, wide: true, body: '<div class="charging"><span></span></div>' });
  const start = addDaysISO(day, -6);
  const [lg, wk, wt, gl] = await Promise.all([
    sb.from('food_log').select('*').eq('member_id', mem.id).eq('day', day).order('created_at'),
    sb.from('food_log').select('day, kcal, protein').eq('member_id', mem.id).gte('day', start).lte('day', day),
    sb.from('water_log').select('glasses').eq('member_id', mem.id).eq('day', day).maybeSingle(),
    sb.from('nutrition_goals').select('*').eq('member_id', mem.id).maybeSingle(),
  ]);
  if (!body.isConnected) return;
  if (lg.error) { body.innerHTML = `<p class="muted">${/food_log|schema cache|does not exist/i.test(lg.error.message) ? NU_SETUP : esc(errText(lg.error))}</p>`; return; }
  const rows = lg.data || [], G = gl.data, tot = nutriTotals(rows), R = remainingParts(G, tot), today = todayISO();
  const days = nutriDays(wk.data, day, 7, addDaysISO);
  body.innerHTML = `
    <div class="nu-sday">
      <button class="icon-btn" id="nd-prev" aria-label="Previous day">‹</button>
      <b>${day === today ? 'Today' : fmtDay(day)}</b>
      <button class="icon-btn" id="nd-next" aria-label="Next day" ${day >= today ? 'disabled' : ''}>›</button>
    </div>
    ${G ? `<section class="nu-sum ${R.over ? 'over' : ''}">
        <div class="nu-left"><b>${nFmt(Math.abs(R.left))}</b><span>${R.over ? 'kcal over' : 'kcal left'}</span></div>
        <div class="nu-eq"><span><b>${nFmt(R.goal)}</b>Goal</span><i>−</i><span><b>${nFmt(R.food)}</b>Food</span><i>=</i><span><b>${R.over ? '−' : ''}${nFmt(Math.abs(R.left))}</b>Left</span></div>
        <div class="nu-kbar"><i style="width:${Math.min(100, R.goal ? R.food / R.goal * 100 : 0).toFixed(1)}%"></i></div>
        <div class="nu-macros">${macroBar('Protein', tot.protein, G.protein_g, 'p')}${macroBar('Carbs', tot.carbs, G.carbs_g, 'c')}${macroBar('Fat', tot.fat, G.fat_g, 'f')}</div>
        <p class="nu-by">${G.set_by === 'staff' ? `Goals set by ${esc(G.set_by_name || 'staff')}` : 'Goals set by the member'} · ${fmtDay(String(G.updated_at).slice(0, 10))}${G.note ? ` · “${esc(G.note)}”` : ''}</p>
      </section>`
    : `<section class="nu-sum"><div class="nu-left"><b>${nFmt(tot.kcal)}</b><span>kcal eaten</span></div><p class="muted small" style="margin:.5rem 0 0">No daily goals yet. Set them below.</p></section>`}
    ${MEALS.map(([k, l, e]) => { const m = mealRows(rows, k), t = nutriTotals(m); return `
      <div class="nu-smeal"><div class="nu-meal-head"><h3>${e} ${l}</h3><span class="nu-meal-k">${m.length ? nFmt(t.kcal) + ' kcal' : '<span class="muted small">nothing logged</span>'}</span></div>
        ${m.length ? `<ul class="nu-items">${m.map(r => `<li><div class="nu-item"><span class="nu-item-n"><b>${esc(r.name)}</b><small>${esc(servingText(r))}${macroText(r)}</small></span><span class="nu-item-k">${nFmt(r.kcal)}</span></div></li>`).join('')}</ul>` : ''}</div>`; }).join('')}
    <p class="small">💧 Water: <b>${wt.data?.glasses || 0}</b>${G?.water ? ` of ${G.water}` : ''} glasses · Fibre ${g1(tot.fiber)} g · Sugar ${g1(tot.sugar)} g · Sodium ${nFmt(tot.sodium_mg)} mg</p>
    <h3 class="sub-h">Last 7 days</h3>
    ${nutriWeekChart(days, G?.kcal)}
    <p class="muted small">Logged ${days.filter(d => d.logged).length} of 7 days${days.some(d => d.logged) ? ` · average ${nFmt(days.filter(d => d.logged).reduce((s, d) => s + d.kcal, 0) / days.filter(d => d.logged).length)} kcal, ${g1(days.filter(d => d.logged).reduce((s, d) => s + d.protein, 0) / days.filter(d => d.logged).length)} g protein` : ''}.</p>
    <div class="btn-row end"><button class="btn btn-ghost" data-close>Close</button><button class="btn btn-primary" id="nd-goals">${G ? 'Change goals' : 'Set goals'}</button></div>`;
  body.querySelector('#nd-prev').addEventListener('click', () => openNutriDiary(mem, addDaysISO(day, -1)));
  body.querySelector('#nd-next').addEventListener('click', () => openNutriDiary(mem, addDaysISO(day, 1)));
  body.querySelector('#nd-goals').addEventListener('click', () => nuGoalsForm(mem, G, day));
}
async function nuGoalsForm(mem, G, day) {
  let pre = { sex: mem.section === 'ladies' || mem.gender === 'female' ? 'female' : 'male' };
  const { data: ms } = await sb.from('measurements').select('measured_on, weight_kg, height_cm').eq('member_id', mem.id).order('measured_on', { ascending: false }).limit(10);
  if (ms?.length) pre = { ...pre, weight: ms.find(x => x.weight_kg)?.weight_kg, height: ms.find(x => x.height_cm)?.height_cm };
  const body = setModal(`Goals · ${esc(mem.full_name)}`, `
    <form id="nd-gf" class="form" novalidate>
      ${goalsFormHTML(G, pre)}
      <label>Note for the member <span class="muted small">(optional, shown in their app)</span><input name="note" maxlength="140" value="${esc(G?.note || '')}" placeholder="e.g. Less sugar in chai, more daal and chicken"></label>
      <p class="error" id="nd-gf-err" role="alert" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="nd-back">Back</button><button type="submit" class="btn btn-primary">Save goals</button></div>
    </form>`);
  const form = body.querySelector('#nd-gf'), read = wireGoalsForm(form);
  body.querySelector('#nd-back').addEventListener('click', () => openNutriDiary(mem, day));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#nd-gf-err'), v = read();
    if (v.error) { err.textContent = v.error; err.hidden = false; return; }
    await busy(form.querySelector('[type=submit]'), 'Saving…', async () => {
      const { error } = await sb.from('nutrition_goals').upsert({ member_id: mem.id, ...v, note: form.note.value.trim() || null, set_by: 'staff',
        set_by_name: ME.staff?.full_name || ROLE_LABELS[ME.role], updated_at: new Date().toISOString() }, { onConflict: 'member_id' });
      if (error) { err.textContent = errText(error); err.hidden = false; return; }
      toast(`Goals saved. ${mem.full_name.split(' ')[0]} sees them in the app.`, 'good');
      openNutriDiary(mem, day);
    });
  });
}

/* ---------- the food list ---------- */
async function nuFoodsPane(box) {
  box.innerHTML = '<div class="charging"><span></span></div>';
  const { data, error } = await sb.from('foods').select('*').is('member_id', null).order('name').limit(3000);
  if (error) { box.innerHTML = `<p class="muted">${/foods|schema cache|does not exist/i.test(error.message) ? NU_SETUP : esc(errText(error))}</p>`; return; }
  const all = data || [], cats = [...new Set(all.map(f => f.category))].sort();
  const draw = () => {
    const q = NU.foodQ.trim().toLowerCase();
    const list = all.filter(f => (!NU.foodCat || f.category === NU.foodCat) && (!q || `${f.name} ${f.name_ur || ''}`.toLowerCase().includes(q)));
    box.querySelector('#nf-list').innerHTML = list.length ? list.slice(0, 300).map(f => `<tr class="${f.active ? '' : 'nf-off'}">
        <td><b>${esc(f.name)}</b>${f.name_ur ? ` <span class="muted small" lang="ur" dir="rtl">${esc(f.name_ur)}</span>` : ''}<br><span class="muted small">${esc(f.serving)}${f.grams ? ` (${g1(f.grams)} g)` : ''} · ${esc(f.category)}${f.gym_id ? ' · <b>Gym list</b>' : ''}${f.active ? '' : ' · hidden'}</span></td>
        <td class="num">${nFmt(f.kcal)}</td><td class="num">${g1(f.protein)}</td><td class="num">${g1(f.carbs)}</td><td class="num">${g1(f.fat)}</td>
        <td>${f.gym_id ? `<button class="btn btn-ghost sm" data-nf-edit="${f.id}">Edit</button>` : ''}</td></tr>`).join('')
      : '<tr><td colspan="6" class="muted">No food matches.</td></tr>';
    box.querySelector('#nf-count').textContent = `${list.length} food${list.length === 1 ? '' : 's'}`;
    box.querySelectorAll('[data-nf-edit]').forEach(b => b.addEventListener('click', () => nuFoodForm(all.find(f => f.id === b.dataset.nfEdit), () => nuFoodsPane(box))));
  };
  box.innerHTML = `
    <p class="muted small">Members choose from this list in their Food tab. The built-in list has ${all.filter(f => !f.gym_id).length} Pakistani and everyday foods; add your own (e.g. the gym’s shakes or a local café’s dishes). Values are per serving.</p>
    <div class="nu-bar-row">
      <input type="search" id="nf-q" placeholder="Search foods (English or اردو)" value="${esc(NU.foodQ)}" aria-label="Search foods">
      <select id="nf-cat" aria-label="Category"><option value="">All categories</option>${cats.map(c => `<option ${NU.foodCat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <button class="btn btn-primary" id="nf-add">+ Add a food</button>
    </div>
    <p class="muted small" id="nf-count"></p>
    <div class="table-wrap"><table class="table compact nu-ftable"><thead><tr><th>Food</th><th class="num">kcal</th><th class="num">Protein</th><th class="num">Carbs</th><th class="num">Fat</th><th></th></tr></thead><tbody id="nf-list"></tbody></table></div>`;
  box.querySelector('#nf-q').addEventListener('input', debounce(e => { NU.foodQ = e.target.value; draw(); }, 150));
  box.querySelector('#nf-cat').addEventListener('change', e => { NU.foodCat = e.target.value; draw(); });
  box.querySelector('#nf-add').addEventListener('click', () => nuFoodForm(null, () => nuFoodsPane(box), cats));
  draw();
}
function nuFoodForm(f, done, cats = []) {
  const num = v => v == null ? '' : v;
  const body = openModal({ title: f ? `Edit ${esc(f.name)}` : 'Add a food to the gym list', body: `
    <form id="nf-form" class="form" novalidate>
      <div class="grid2"><label>Name<input name="name" maxlength="80" required value="${esc(f?.name || '')}"></label><label>Name in Urdu <span class="muted small">(optional)</span><input name="name_ur" maxlength="80" dir="rtl" lang="ur" value="${esc(f?.name_ur || '')}"></label>
        <label>Category<input name="category" list="nf-cats" maxlength="40" value="${esc(f?.category || 'Gym & protein')}"><datalist id="nf-cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <label>One serving is<input name="serving" maxlength="40" value="${esc(f?.serving || '1 serving')}"></label>
        <label>Weight of a serving (g) <span class="muted small">(optional)</span><input name="grams" type="number" min="1" inputmode="decimal" value="${num(f?.grams)}"></label></div>
      <h3 class="sub-h">In one serving</h3>
      <div class="grid3"><label>Calories (kcal)<input name="kcal" type="number" min="0" max="5000" required value="${num(f?.kcal)}"></label><label>Protein (g)<input name="protein" type="number" min="0" step="0.1" value="${num(f?.protein)}"></label><label>Carbs (g)<input name="carbs" type="number" min="0" step="0.1" value="${num(f?.carbs)}"></label>
        <label>Fat (g)<input name="fat" type="number" min="0" step="0.1" value="${num(f?.fat)}"></label><label>Fibre (g)<input name="fiber" type="number" min="0" step="0.1" value="${num(f?.fiber)}"></label><label>Sugar (g)<input name="sugar" type="number" min="0" step="0.1" value="${num(f?.sugar)}"></label>
        <label>Sodium (mg)<input name="sodium_mg" type="number" min="0" value="${num(f?.sodium_mg)}"></label></div>
      ${f ? `<label class="switch"><input type="checkbox" name="active" ${f.active ? 'checked' : ''}><span class="track"></span><span>Members can choose it</span></label>` : ''}
      <p class="error" id="nf-err" role="alert" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">${f ? 'Save' : 'Add food'}</button></div>
    </form>` });
  const form = body.querySelector('#nf-form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#nf-err'), v = n => form[n].value === '' ? null : Number(form[n].value);
    if (!form.name.value.trim()) { err.textContent = 'Enter the name.'; err.hidden = false; return; }
    if (v('kcal') == null) { err.textContent = 'Enter the calories in one serving.'; err.hidden = false; return; }
    const row = { name: form.name.value.trim(), name_ur: form.name_ur.value.trim() || null, category: form.category.value.trim() || 'Other', serving: form.serving.value.trim() || '1 serving',
      grams: v('grams'), kcal: v('kcal'), protein: v('protein') || 0, carbs: v('carbs') || 0, fat: v('fat') || 0, fiber: v('fiber'), sugar: v('sugar'), sodium_mg: v('sodium_mg') };
    if (f) row.active = form.active.checked;
    await busy(form.querySelector('[type=submit]'), 'Saving…', async () => {
      const { error } = f ? await sb.from('foods').update(row).eq('id', f.id) : await sb.from('foods').insert({ ...row, gym_id: ME.gym.id });
      if (error) { err.textContent = errText(error); err.hidden = false; return; }
      closeModal(); toast(f ? 'Saved' : 'Added to the gym’s food list', 'good'); done();
    });
  });
}

/* ---------- on the member card ---------- */
async function memberNutriBlock(mem, body) {
  if (!nuCanSee() || !mem.active) return;
  const since = addDaysISO(todayISO(), -6);
  const [{ data: l, error }, { data: g }] = await Promise.all([
    sb.from('food_log').select('day, kcal').eq('member_id', mem.id).gte('day', since),
    sb.from('nutrition_goals').select('kcal').eq('member_id', mem.id).maybeSingle()]);
  if (error || !body.isConnected) return;
  const days = new Set((l || []).map(x => x.day)).size;
  const avg = days ? Math.round((l || []).reduce((s, x) => s + Number(x.kcal), 0) / days) : 0;
  const box = document.createElement('div');
  box.className = 'mapp-box nu-mem';
  box.innerHTML = `<span><strong>Food diary</strong><br><span class="muted small">${days ? `Logged ${days} of the last 7 days · about ${nFmt(avg)} kcal a day${g?.kcal ? ` (goal ${nFmt(g.kcal)})` : ''}` : g ? `Goal ${nFmt(g.kcal)} kcal · nothing logged this week` : 'Nothing logged yet'}</span></span>
    <span class="btn-row"><button class="btn btn-ghost sm" id="nu-open">${days || g ? 'Open diary' : 'Set goals'}</button></span>`;
  const anchor = body.querySelector('.plus-mem') || body.querySelector('.bio-mem') || body.querySelector('dl.facts');
  anchor ? anchor.before(box) : body.append(box);
  box.querySelector('#nu-open').addEventListener('click', () => openNutriDiary(mem));
  memberDietBlock(mem, box).catch(() => {});
}
