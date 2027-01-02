// Member app: Training → Exercises, Log and Bests (055_workout_log.sql).
// The library is open to everyone; logging sets and best lifts are a Giants Plus extra ('lifts').
// Sets are entered in kilos, or by plate number on machines, reps only for bodyweight, minutes for cardio.
const LF = { data: null, err: '', loading: false, q: '', grp: 'All', day: null, flash: null };
const LF_GROUPS = [['Chest', ['chest']], ['Back', ['back', 'lower back', 'lats']], ['Shoulders', ['shoulders']], ['Arms', ['biceps', 'triceps', 'forearms', 'arms']],
  ['Legs', ['quads', 'hamstrings', 'glutes', 'calves', 'hips', 'legs', 'adductors']], ['Core', ['core', 'spine', 'abs']], ['Cardio', ['cardio']]];
const lfGroup = e => (e.category || '').toLowerCase() === 'cardio' ? 'Cardio' : (LF_GROUPS.find(([, ms]) => ms.includes((e.muscle || '').toLowerCase())) || ['Other'])[0];
const lfToday = () => LF.data?.today || MB.data?.member?.today || isoLocal(Date.now());
const lfEx = id => (LF.data?.lib || []).find(e => e.id === id);
const lfExByName = n => (LF.data?.lib || []).find(e => e.name.toLowerCase() === String(n || '').toLowerCase());
const LOAD_LABEL = { kg: 'kg', plate: 'Plate', body: '', time: 'min' };
const LOAD_HELP = { kg: 'Weight in kilos', plate: 'Machine: write the plate (pin) number', body: 'Bodyweight: reps only', time: 'Cardio: minutes' };

// how a saved set was written: an exercise can be switched (plate number -> kilos), older sets keep their own form
const lfKind = s => s.p != null && s.p !== '' ? 'plate' : s.min != null && s.min !== '' ? 'time' : s.kg != null && s.kg !== '' ? 'kg' : 'body';
const lfHelp = e => e?.load === 'kg' && (e.equipment || '').toLowerCase() === 'machine' ? 'Weight in kilos, both sides added together' : LOAD_HELP[e?.load] || '';
function lfSetText(_, s) {
  const ld = lfKind(s);
  if (ld === 'time') return `${s.min} min`;
  if (ld === 'body') return `${s.r} reps`;
  return `${ld === 'plate' ? `Plate ${s.p}` : `${Number(s.kg)} kg`} × ${s.r}`;
}
function lfBestText(ld, v) { return v == null ? '' : ld === 'plate' ? `Plate ${v}` : ld === 'kg' ? `${Number(v)} kg` : ld === 'time' ? `${Number(v)} min` : `${v} reps`; }
const lfVal = (ld, s) => ld === 'plate' ? Number(s.p) : ld === 'kg' ? Number(s.kg) : ld === 'time' ? Number(s.min) : Number(s.r);

// the member's log, grouped: { exerciseId: { day: [sets] } }
function lfByEx() {
  const out = {};
  (LF.data?.logs || []).forEach(l => { ((out[l.e] = out[l.e] || {})[l.d] = out[l.e][l.d] || []).push(l); });
  return out;
}
function lfHistory(id) {   // sessions newest first: [{day, sets, top}]
  const e = lfEx(id), days = lfByEx()[id] || {};
  return Object.keys(days).sort().reverse().map(d => ({ day: d, sets: days[d], top: days[d].some(s => lfKind(s) === e?.load) ? Math.max(...days[d].filter(s => lfKind(s) === e?.load).map(s => lfVal(e?.load, s))) : null }));
}
function lfBest(id) { const h = lfHistory(id).filter(x => x.top != null); if (!h.length) return null; const b = h.reduce((a, x) => x.top > a.top ? x : a, h[h.length - 1]); return b; }
function lfLast(id, before) { return lfHistory(id).find(x => x.day < (before || '9999')); }

async function lfLoad() {
  if (LF.loading) return; LF.loading = true; LF.err = '';
  const { data, error } = await sb.rpc('member_lifts');
  LF.loading = false;
  if (error) LF.err = /member_lifts|schema cache|function/i.test(error.message) ? 'soon' : errText(error);
  else { LF.data = data; if (!LF.day) LF.day = data.today; }
  if (MB.tab === 'training') draw();
}

/* ---------------- drafts: sets typed but not ticked yet stay on this phone ---------------- */
const lfDraftKey = () => `gg-m-lift:${MB.data?.member?.id}:${LF.day}`;
function lfDraft() { try { return JSON.parse(localStorage.getItem(lfDraftKey()) || '{}'); } catch (_) { return {}; } }
function lfDraftSave(d) { try { localStorage.setItem(lfDraftKey(), JSON.stringify(d)); } catch (_) {} }
// today's exercises: the order they were added, plus anything already saved for the day
function lfDay() {
  const d = lfDraft(), by = lfByEx(), order = d._order || [];
  Object.keys(by).forEach(id => { if (by[id][LF.day] && !order.includes(id)) order.push(id); });
  return order.filter(id => lfEx(id)).map(id => {
    const saved = (by[id] || {})[LF.day] || [];
    let rows = d[id];
    if (!rows) rows = saved.map(s => ({ kg: s.kg, p: s.p, r: s.r, min: s.min, done: true }));
    return { id, rows: lfFit(id, rows) };
  });
}
// a ticked set without a value in today's form (written before the switch) has to be filled in again
const lfFit = (id, rows) => rows.map(r => r.done && lfValid(lfEx(id)?.load, r) ? { ...r, done: false } : r);
function lfAdd(id, preset) {
  const d = lfDraft(); d._order = d._order || [];
  if (!d._order.includes(id)) d._order.push(id);
  if (!d[id]) {
    const last = lfLast(id, LF.day), e = lfEx(id);
    d[id] = preset || (last ? last.sets.map(s => ({ kg: s.kg, p: s.p, r: s.r, min: s.min, done: false }))
      : Array.from({ length: e?.load === 'time' ? 1 : 3 }, () => ({ kg: '', p: '', r: '', min: '', done: false })));
  }
  lfDraftSave(d);
}
function lfStartPlan() {
  const W = (MB.data?.workout || [])[0]; if (!W) return;
  const items = W.items.filter(i => i.day === MB.planDay);
  let n = 0;
  items.forEach(i => {
    const e = lfExByName(i.exercise); if (!e) return;
    const last = lfLast(e.id, LF.day), sets = Math.max(1, Math.min(10, parseInt(i.sets, 10) || 3)), reps = parseInt(i.reps, 10) || '';
    lfAdd(e.id, last ? Array.from({ length: sets }, (_, k) => ({ ...(last.sets[Math.min(k, last.sets.length - 1)]), done: false }))
      : Array.from({ length: sets }, () => ({ kg: i.kg ?? '', p: '', r: reps, min: '', done: false })));
    n++;
  });
  MB.sub = 'log'; draw();
  toast(n ? `${n} exercise${n === 1 ? '' : 's'} from your plan added` : 'None of your plan’s exercises are in the list yet', n ? 'good' : '');
}

/* ---------------- Exercises (library) ---------------- */
function lfLibHTML(D) {
  if (LF.err) return `<section class="mb-card"><p class="muted">${LF.err === 'soon' ? 'The exercise library is coming soon.' : esc(LF.err)}</p></section>`;
  if (!LF.data) return '<section class="mb-card"><p class="muted">Loading exercises…</p></section>';
  const chips = ['All', 'With video', ...LF_GROUPS.map(g => g[0]), 'All videos'];
  if (LF.grp === 'All videos') return `<div class="chips lf-chips">${chips.map(c => `<button class="chip ${LF.grp === c ? 'on' : ''}" data-lfg="${c}" aria-pressed="${LF.grp === c}">${c}</button>`).join('')}</div>${videosHTML()}`;
  const q = LF.q.trim().toLowerCase(), by = lfByEx();
  const list = LF.data.lib.filter(e => (LF.grp === 'All' || (LF.grp === 'With video' ? e.video : lfGroup(e) === LF.grp))
      && (!q || `${e.name} ${e.muscle || ''} ${e.equipment || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (b.video - a.video) || a.name.localeCompare(b.name));
  return `<input class="mb-search" id="lf-q" type="search" placeholder="Search exercises, e.g. press" value="${esc(LF.q)}">
    <div class="chips lf-chips">${chips.map(c => `<button class="chip ${LF.grp === c ? 'on' : ''}" data-lfg="${c}" aria-pressed="${LF.grp === c}">${c}</button>`).join('')}</div>
    ${list.length ? `<div class="lf-list">${list.slice(0, 400).map(e => {
      const v = vidFor(e.name)[0], best = by[e.id] ? lfBest(e.id) : null;
      return `<button class="lf-row" data-lfx="${e.id}">
        ${exPic(e.name, e.video) || `<span class="lf-thumb ${e.video ? 'vid' : ''}" ${v?.thumb ? `style="background-image:url('${esc(v.thumb)}')"` : ''}>${e.video ? '<i class="mv-play">▶</i>' : ic(LF_IC.dumbbell)}</span>`}
        <span class="lf-txt"><b>${esc(e.name)}</b><small>${esc([e.muscle, e.equipment].filter(Boolean).join(' · '))}</small></span>
        ${best ? `<span class="lf-best">${lfBestText(e.load, best.top)}</span>` : e.video ? '<span class="lf-tag">Video</span>' : ''}</button>`;
    }).join('')}</div>` : '<p class="muted">No exercises match.</p>'}`;
}
const LF_IC = {
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
};
function lfExerciseSheet(id) {
  const e = lfEx(id); if (!e) return;
  const D = MB.data, locked = plusLocked(D, 'lifts'), vlocked = plusLocked(D, 'videos');
  const last = lfLast(id, '9999'), best = lfBest(id);
  const train = trainBtnsHTML(e.name, 10), vids = e.video && vlocked ? '<p class="muted small">The video is part of Giants Plus.</p>' : '';
  const body = openModal({ title: esc(e.name), body: `
    <div class="lf-sheet">
      ${exBig(e.name)}
      <p class="muted small">${esc([e.muscle, e.equipment].filter(Boolean).join(' · '))}${e.load ? ` · ${lfHelp(e)}` : ''}</p>
      ${train}${vids ? `<div class="lf-vids">${vids}</div>` : ''}
      ${(e.cues || []).length ? `<h3 class="lf-h3">Key points</h3><ul class="lf-cues">${e.cues.map(c => `<li>${ic(LF_IC.check)}<span>${esc(c)}</span></li>`).join('')}</ul>`
        : '<p class="muted small">Ask a trainer on the floor to show you this one.</p>'}
      ${!locked && (last || best) ? `<div class="lf-stats">
          ${last ? `<div><small>Last time · ${lfDayLabel(last.day)}</small><b>${last.sets.map(s => lfSetText(e.load, s)).join(' · ')}</b></div>` : ''}
          ${best ? `<div><small>Your best</small><b class="y">${lfBestText(e.load, best.top)}</b><small>${dayFmt(best.day)}</small></div>` : ''}</div>` : ''}
      ${locked ? `<button class="btn px-btn btn-block" data-plus-get>Log it with ${esc(plusName(D))}</button>`
        : `<button class="btn btn-primary btn-block" id="lf-add1">${lfDay().some(x => x.id === id) ? 'Open in today’s log' : 'Add to today’s log'}</button>`}
    </div>` });
  body.querySelectorAll('[data-vplay]').forEach(b => b.addEventListener('click', () => { closeModal(); playVideo(b.dataset.vplay); }));
  trainWire(body, locked ? null : (b, got) => { closeModal(); LF.day = lfToday(); lfAdd(id); MB.sub = 'log'; LF.flash = id; draw(); lfTrained(id, got); });
  body.querySelector('[data-plus-get]')?.addEventListener('click', () => { closeModal(); plusSheet(D); });
  body.querySelector('#lf-add1')?.addEventListener('click', () => { LF.day = lfToday(); lfAdd(id); closeModal(); MB.sub = 'log'; LF.flash = id; draw(); });
}
function lfDayLabel(d) {
  const t = lfToday();
  if (d === t) return 'Today'; if (d === isoAdd(t, -1)) return 'Yesterday';
  return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/* ---------------- Log ---------------- */
function lfLogHTML(D) {
  if (plusLocked(D, 'lifts')) return lockedHTML(D, 'lifts');
  if (LF.err) return `<section class="mb-card"><p class="muted">${LF.err === 'soon' ? 'The workout log is coming soon.' : esc(LF.err)}</p></section>`;
  if (!LF.data) return '<section class="mb-card"><p class="muted">Loading your log…</p></section>';
  const t = lfToday(), items = lfDay(), W = (D.workout || [])[0];
  const doneSets = items.reduce((n, x) => n + x.rows.filter(r => r.done).length, 0), allSets = items.reduce((n, x) => n + x.rows.length, 0);
  return `${trStripHTML(D)}<div class="lf-dayrow">
      <button class="btn btn-ghost sm" data-lfday="-1" ${LF.day <= isoAdd(t, -7) ? 'disabled' : ''} aria-label="Day before">‹</button>
      <b>${lfDayLabel(LF.day)}</b>
      <button class="btn btn-ghost sm" data-lfday="1" ${LF.day >= t ? 'disabled' : ''} aria-label="Next day">›</button></div>
    ${items.length ? `<div class="mb-wo-prog ${allSets && doneSets === allSets ? 'all' : ''}"><div class="mb-wo-bar"><i style="width:${allSets ? (doneSets / allSets * 100).toFixed(1) : 0}%"></i></div><span><b>${doneSets}</b> of ${allSets} sets</span></div>` : ''}
    ${items.map(x => lfCardHTML(x)).join('')}
    ${!items.length ? `<section class="mb-card lf-empty"><span class="lf-empty-ic">${ic(LF_IC.dumbbell)}</span><h2>Nothing logged ${LF.day === t ? 'yet today' : 'on this day'}</h2>
        <p class="muted">${W ? 'Start with your plan, or add exercises one by one.' : 'Add the exercises you do. Next time, your numbers fill in by themselves.'}</p></section>` : ''}
    <div class="lf-actions">
      ${W && LF.day === t ? `<button class="btn btn-ghost btn-block" id="lf-plan">Start my plan · ${esc((W.day_names || [])[MB.planDay - 1] || `Day ${MB.planDay}`)}</button>` : ''}
      <button class="btn btn-primary btn-block" id="lf-addx">${ic(LF_IC.plus)} Add exercise</button></div>
    <p class="muted small lf-foot">Tick a set when you finish it. It saves straight away and the rest timer starts.</p>`;
}
function lfCardHTML(x) {
  const e = lfEx(x.id), ld = e.load, last = lfLast(x.id, LF.day), best = lfBest(x.id);
  const pr = LF.pr && LF.pr.id === x.id && LF.pr.day === LF.day;
  const head = ld === 'time' ? ['Minutes'] : ld === 'body' ? ['Reps'] : [ld === 'plate' ? 'Plate' : 'kg', 'Reps'];
  return `<section class="mb-card lf-card ${LF.flash === x.id ? 'flash' : ''}" data-lfcard="${x.id}">
    <div class="lf-card-head"><button class="lf-name" data-lfx="${x.id}"><b>${esc(e.name)}</b>${e.video ? ' <span class="lf-tag">▶</span>' : ''}</button>
      <button class="lf-del" data-lfdel="${x.id}" aria-label="Remove ${esc(e.name)} from this day">${ic(LF_IC.x)}</button></div>
    <p class="muted small lf-meta">${[last && `Last: ${last.sets.map(s => lfSetText(ld, s)).join(', ')}`, best && `Best ${lfBestText(ld, best.top)}`].filter(Boolean).join(' · ') || lfHelp(e)}</p>
    <div class="lf-sets c${head.length}">
      <span class="lf-th">Set</span>${head.map(h => `<span class="lf-th">${h}</span>`).join('')}<span class="lf-th"></span>
      ${x.rows.map((r, k) => `<span class="lf-n">${k + 1}</span>
        ${ld === 'time' ? `<input class="lf-in" inputmode="decimal" data-lfin="${x.id}:${k}:min" value="${esc(r.min ?? '')}" aria-label="Set ${k + 1} minutes" ${r.done ? 'readonly' : ''}>`
          : `${ld !== 'body' ? `<input class="lf-in" inputmode="${ld === 'plate' ? 'numeric' : 'decimal'}" data-lfin="${x.id}:${k}:${ld === 'plate' ? 'p' : 'kg'}" value="${esc((ld === 'plate' ? r.p : r.kg) ?? '')}" aria-label="Set ${k + 1} ${ld === 'plate' ? 'plate number' : 'kilos'}" ${r.done ? 'readonly' : ''}>` : ''}
            <input class="lf-in" inputmode="numeric" data-lfin="${x.id}:${k}:r" value="${esc(r.r ?? '')}" aria-label="Set ${k + 1} reps" ${r.done ? 'readonly' : ''}>`}
        <button class="set lf-tick ${r.done ? 'on' : ''}" data-lftick="${x.id}:${k}" aria-pressed="${r.done}" aria-label="Set ${k + 1}${r.done ? ', done' : ', mark done'}">${r.done ? ic(LF_IC.check) : ''}</button>`).join('')}
    </div>
    ${feelHTML(e, LF.day === lfToday() ? x.rows.filter(r => r.done).length : 0)}
    <div class="lf-row-btns"><button class="link-btn" data-lfmore="${x.id}">+ Add set</button>${x.rows.length > 1 && !x.rows[x.rows.length - 1].done ? `<button class="link-btn" data-lfless="${x.id}">Remove last set</button>` : ''}${LF.day === lfToday() && twCan(e.name) ? `<button class="link-btn lf-tw" data-tw="${esc(e.name)}" data-tw-n="${esc(x.rows.find(r => !r.done)?.r || 10)}">${ic(TW_IC.play)}Train with me</button>` : ''}</div>
    ${pr ? `<div class="lf-pr">${ic(LF_IC.trophy)}<span><b>New best!</b> ${lfBestText(ld, LF.pr.best)}${LF.pr.prev != null ? ` · was ${lfBestText(ld, LF.pr.prev)}` : ''}</span></div>` : ''}
  </section>`;
}
function lfRowsOf(id) { const d = lfDraft(); return (d[id] && lfFit(id, d[id])) || (lfDay().find(x => x.id === id) || {}).rows || []; }
function lfSetRows(id, rows) { const d = lfDraft(); d._order = d._order || []; if (!d._order.includes(id)) d._order.push(id); d[id] = rows; lfDraftSave(d); }
async function lfSave(id, rows, quiet) {      // quiet: the caller deals with an error
  const e = lfEx(id), ld = e.load;
  const N = v => Number(v);
  const sets = rows.filter(r => r.done).map(r => ld === 'time' ? { min: N(r.min) } : ld === 'body' ? { r: N(r.r) } : ld === 'plate' ? { p: N(r.p), r: N(r.r) } : { kg: N(r.kg), r: N(r.r) });
  const { data, error } = await sb.rpc('member_lift_save', { p_exercise: id, p_day: LF.day, p_sets: sets });
  if (error) { if (quiet) return { error }; toast(errText(error), 'bad'); return null; }
  // keep the local copy in step
  LF.data.logs = LF.data.logs.filter(l => !(l.e === id && l.d === LF.day)).concat(sets.map((s, i) => ({ e: id, d: LF.day, s: i + 1, kg: s.kg ?? null, p: s.p ?? null, r: s.r ?? null, min: s.min ?? null })));
  return data;
}
function lfValid(ld, r) {
  const n = v => v !== '' && v != null && !isNaN(Number(v));
  if (ld === 'time') return n(r.min) && Number(r.min) > 0 ? '' : 'Write the minutes first';
  if (ld === 'plate' && !(n(r.p) && Number(r.p) >= 1 && Number(r.p) <= 40 && Number.isInteger(Number(r.p)))) return 'Write the plate number (1 to 40)';
  if (ld === 'kg' && !(n(r.kg) && Number(r.kg) >= 0 && Number(r.kg) <= 500)) return 'Write the weight in kilos';
  if (!(n(r.r) && Number(r.r) >= 1 && Number.isInteger(Number(r.r)))) return 'Write the reps';
  return '';
}
function lfPicker() {
  const D = MB.data, by = lfByEx(), recent = Object.keys(by).sort((a, b) => Object.keys(by[b]).sort().pop().localeCompare(Object.keys(by[a]).sort().pop())).slice(0, 8);
  const W = (D.workout || [])[0], inPlan = new Set(W ? W.items.filter(i => i.day === MB.planDay).map(i => lfExByName(i.exercise)?.id).filter(Boolean) : []);
  const row = e => `<button class="lf-row sm" data-lfpick="${e.id}"><span class="lf-txt"><b>${esc(e.name)}</b><small>${esc([e.muscle, e.equipment].filter(Boolean).join(' · '))}${inPlan.has(e.id) ? ' · in your plan' : ''}</small></span>${by[e.id] && lfBest(e.id) ? `<span class="lf-best">${lfBestText(e.load, lfBest(e.id).top)}</span>` : ''}</button>`;
  const body = openModal({ title: 'Add an exercise', body: `
    <input class="mb-search" id="lf-pq" type="search" placeholder="Search, e.g. curl" autocomplete="off">
    <div id="lf-plist">${recent.length ? `<h3 class="lf-h3">Recent</h3><div class="lf-list">${recent.map(id => lfEx(id)).filter(Boolean).map(row).join('')}</div>` : ''}
      <h3 class="lf-h3">With a video</h3><div class="lf-list">${LF.data.lib.filter(e => e.video).map(row).join('')}</div></div>` });
  const list = body.querySelector('#lf-plist'), q = body.querySelector('#lf-pq');
  const pick = ev => { const b = ev.target.closest('[data-lfpick]'); if (!b) return; lfAdd(b.dataset.lfpick); LF.flash = b.dataset.lfpick; closeModal(); draw(); };
  list.addEventListener('click', pick);
  q.addEventListener('input', debounce(() => {
    const s = q.value.trim().toLowerCase();
    if (!s) return;
    const hits = LF.data.lib.filter(e => `${e.name} ${e.muscle || ''} ${e.equipment || ''}`.toLowerCase().includes(s)).slice(0, 40);
    list.innerHTML = hits.length ? `<div class="lf-list">${hits.map(row).join('')}</div>` : '<p class="muted">No exercise by that name. Ask a trainer to add it.</p>';
  }, 150));
}

/* ---------------- Bests ---------------- */
function lfBestsHTML(D) {
  if (plusLocked(D, 'lifts')) return lockedHTML(D, 'lifts');
  if (LF.err) return `<section class="mb-card"><p class="muted">${LF.err === 'soon' ? 'Best lifts are coming soon.' : esc(LF.err)}</p></section>`;
  if (!LF.data) return '<section class="mb-card"><p class="muted">Loading…</p></section>';
  const by = lfByEx(), ids = Object.keys(by).filter(lfEx), t = lfToday();
  if (!ids.length) return `<section class="mb-card lf-empty"><span class="lf-empty-ic">${ic(LF_IC.trophy)}</span><h2>No lifts yet</h2><p class="muted">Log your sets and your best lifts show up here, with how they grow.</p></section>`;
  const days = new Set((LF.data.logs || []).map(l => l.d));
  const month = [...days].filter(d => d.slice(0, 7) === t.slice(0, 7)).length;
  const weekSets = (LF.data.logs || []).filter(l => l.d > isoAdd(t, -7)).length;
  const rows = ids.map(id => ({ e: lfEx(id), h: lfHistory(id), b: lfBest(id) })).sort((a, b) => b.h[0].day.localeCompare(a.h[0].day));
  return `${trStripHTML(D)}<div class="lf-sum"><div><b>${month}</b><small>workouts this month</small></div><div><b>${weekSets}</b><small>sets in 7 days</small></div><div><b>${ids.length}</b><small>exercises</small></div></div>
    <div class="lf-list">${rows.map(({ e, h, b }) => {
      const pts = h.filter(x => x.top != null).slice(0, 8).reverse(), mx = Math.max(...pts.map(p => p.top)) || 1;
      return `<button class="lf-row" data-lfhist="${e.id}"><span class="lf-txt"><b>${esc(e.name)}</b><small>${b ? `Best ${lfBestText(e.load, b.top)} · ${dayFmt(b.day)}` : `Last ${dayFmt(h[0].day)}`}</small></span>
        <svg class="lf-bars" viewBox="0 0 ${pts.length * 12} 30" aria-hidden="true">${pts.map((p, i) => `<rect x="${i * 12}" y="${30 - Math.max(3, p.top / mx * 28)}" width="8" height="${Math.max(3, p.top / mx * 28)}" rx="2" class="${p.day === b?.day ? 'on' : ''}"/>`).join('')}</svg></button>`;
    }).join('')}</div>`;
}
function lfHistSheet(id) {
  const e = lfEx(id), h = lfHistory(id), b = lfBest(id);
  const body = openModal({ title: esc(e.name), body: `
    <p class="muted small">${b ? `Best ${lfBestText(e.load, b.top)} on ${dayFmt(b.day)} · ` : ''}${h.length} session${h.length === 1 ? '' : 's'}</p>
    <ol class="lf-hist">${h.map(x => `<li class="${x.day === b?.day ? 'on' : ''}"><small>${lfDayLabel(x.day)}</small><span>${x.sets.map(s => lfSetText(e.load, s)).join(' · ')}</span></li>`).join('')}</ol>
    <button class="btn btn-ghost btn-block" id="lf-hx">About this exercise</button>` });
  body.querySelector('#lf-hx').addEventListener('click', () => { closeModal(); lfExerciseSheet(id); });
}

/* ---------------- wiring ---------------- */
// a set done with "Train with me": the reps go into the next open set; it is ticked when the weight is there too
function lfTrained(id, got) {
  const rows = lfRowsOf(id).map(r => ({ ...r })); let k = rows.findIndex(r => !r.done); if (k < 0) { rows.push({ ...(rows.at(-1) || { kg: '', p: '', min: '' }), done: false }); k = rows.length - 1; }
  rows[k].r = got; lfSetRows(id, rows); draw(); root().querySelector(`[data-lftick="${id}:${k}"]`)?.click();
}
function lfWire(D) {
  const R = root();
  trainWire(R, (b, got) => lfTrained(b.closest('[data-lfcard]').dataset.lfcard, got)); if (!plusLocked(D, 'lifts')) feelLoad();
  R.querySelectorAll('[data-lfg]').forEach(b => b.addEventListener('click', () => { LF.grp = b.dataset.lfg; draw(); }));
  const q = $('lf-q');
  if (q) q.addEventListener('input', debounce(() => { LF.q = q.value; const pos = q.selectionStart; draw(); const n = $('lf-q'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 250));
  R.querySelectorAll('[data-lfx]').forEach(b => b.addEventListener('click', () => lfExerciseSheet(b.dataset.lfx)));
  R.querySelectorAll('[data-lfhist]').forEach(b => b.addEventListener('click', () => lfHistSheet(b.dataset.lfhist)));
  R.querySelectorAll('[data-lfday]').forEach(b => b.addEventListener('click', () => { LF.day = isoAdd(LF.day, Number(b.dataset.lfday)); LF.pr = null; draw(); }));
  $('lf-addx')?.addEventListener('click', () => lfPicker());
  $('lf-plan')?.addEventListener('click', () => lfStartPlan());
  R.querySelectorAll('[data-lfin]').forEach(inp => inp.addEventListener('input', () => {
    const [id, k, f] = inp.dataset.lfin.split(':'), rows = lfRowsOf(id).map(r => ({ ...r }));
    if (!rows[k] || rows[k].done) return; rows[k][f] = inp.value.replace(',', '.').trim(); lfSetRows(id, rows);
  }));
  R.querySelectorAll('[data-lfmore]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.lfmore, rows = lfRowsOf(id).map(r => ({ ...r })), p = rows[rows.length - 1] || {};
    rows.push({ kg: p.kg ?? '', p: p.p ?? '', r: p.r ?? '', min: p.min ?? '', done: false }); lfSetRows(id, rows); draw();
  }));
  R.querySelectorAll('[data-lfless]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.lfless, rows = lfRowsOf(id).slice(0, -1); lfSetRows(id, rows); draw(); }));
  R.querySelectorAll('[data-lfdel]').forEach(b => b.addEventListener('click', async () => {
    const id = b.dataset.lfdel, rows = lfRowsOf(id);
    if (rows.some(r => r.done) && !confirm('Remove this exercise and its saved sets from this day?')) return;
    if (rows.some(r => r.done) && !(await lfSave(id, []))) return;
    const d = lfDraft(); delete d[id]; d._order = (d._order || []).filter(x => x !== id); lfDraftSave(d); draw();
  }));
  R.querySelectorAll('[data-lftick]').forEach(b => b.addEventListener('click', async () => {
    const [id, k] = b.dataset.lftick.split(':'), e = lfEx(id), rows = lfRowsOf(id).map(r => ({ ...r })), r = rows[k];
    if (!r) return;
    if (!r.done) { const bad = lfValid(e.load, r); if (bad) { toast(bad, 'bad'); R.querySelector(`[data-lfin^="${id}:${k}:"]`)?.focus(); return; } }
    r.done = !r.done; b.disabled = true;
    const res = await lfSave(id, rows);
    if (!res) { b.disabled = false; return; }
    lfSetRows(id, rows); buzz(r.done ? 12 : 6); woFromLog(MB.data, e, Number(k), r.done);
    if (res.pr && r.done) { LF.pr = { id, day: LF.day, best: res.best, prev: res.prev }; buzz([40, 60, 40, 60, 140]); }
    else if (LF.pr?.id === id && !res.pr) LF.pr = null;
    LF.flash = null;
    const y = scrollY; draw(); scrollTo(0, y);
    const plan = (MB.data.workout || [])[0]?.items?.find(i => i.day === MB.planDay && i.exercise.toLowerCase() === e.name.toLowerCase());
    const allDone = lfDay().every(x => x.rows.every(rr => rr.done));
    if (r.done && !allDone && e.load !== 'time') restStart(Number(plan?.rest) || 90, e.name);
    else if (allDone) { restStop(); toast('Workout logged. Well trained!', 'good'); }
  }));
  if (LF.flash) setTimeout(() => { root().querySelector(`[data-lfcard="${LF.flash}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); LF.flash = null; }, 60);
  if (!LF.data && !LF.err) lfLoad(); else woFlush();
}
