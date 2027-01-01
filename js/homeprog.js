// Staff side of the home programs (102_home_workouts.sql): Workout Plans → Home programs.
// The medical supervisor reads each program, changes numbers or exercises, and approves it. Nobody sees it in the app before that.
const HP = { list: [], ex: {} };
const HP_NEED = { none: 'No equipment', bands: 'Resistance bands', dumbbells: 'Dumbbells' };
const HP_SETUP = '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Run <b>102_home_workouts.sql</b> in Supabase, then reload the app.</p></div>';
const hpAmount = i => i.t ? `${i.t} s${i.s ? ' (change sides halfway)' : ''}` : `${i.r}${i.s ? ' each side' : ''}`;
async function hpLoad() {
  const { data, error } = await sb.from('home_programs').select('*').order('sort'); if (error) throw error;
  HP.list = data || []; return HP.list;
}
async function hpExercises() {
  if (Object.keys(HP.ex).length) return HP.ex;
  const { data, error } = await sb.from('exercises').select('name, muscle_group, equipment, cues, easier, harder').is('gym_id', null).order('name'); if (error) throw error;
  (data || []).forEach(e => { HP.ex[e.name.toLowerCase()] = e; }); return HP.ex;
}
// in "To approve": one line when programs are waiting
async function homeToReview(body) {
  if (ME.role !== 'owner') return;
  try { await hpLoad(); } catch (_) { return; }
  const n = HP.list.filter(p => !p.approved).length; if (!n || !body.isConnected) return;
  body.insertAdjacentHTML('afterbegin', `<div class="approve-bar"><span><strong>${n} home program${n === 1 ? '' : 's'} to check</strong><br><span class="muted small">Members see a program only after you approve it.</span></span><button class="btn btn-primary" id="hp-go">Open</button></div>`);
  body.querySelector('#hp-go').addEventListener('click', () => { WK.tab = 'home'; route(true); });
}
async function drawHomePrograms(body) {
  try { await hpLoad(); } catch (e) { body.innerHTML = /home_programs|schema cache|relation/i.test(e.message) ? HP_SETUP : `<p class="error">${esc(errText(e))}</p>`; return; }
  const owner = ME.role === 'owner', wait = HP.list.filter(p => !p.approved).length;
  const sec = (t, sub, L) => L.length ? `<h2 class="sub-h hp-h">${t} <span class="muted small">${sub}</span></h2><div class="wk-list">${L.map(p => `<button class="wk-card" data-hp="${p.id}"><span class="wk-main"><strong>${esc(p.name)}</strong><span class="muted small">${p.days.length} day${p.days.length === 1 ? '' : 's'}, ${p.per_week} times a week · ${HP_NEED[p.need]}${p.free ? ' · free to try' : ''}</span></span>
    <span class="pill ${p.approved ? 'pill-green' : 'pill-yellow'}">${p.approved ? 'Live' : 'Not approved'}</span></button>`).join('')}</div>` : '';
  body.innerHTML = `<p class="muted">Ready-made programs for training at home, in the members app under Training → At home. Part of Giants Plus and every online package.</p>
    ${wait ? `<p class="hint small">${owner ? `<b>${wait} waiting for you.</b> Open each one, read it, change what you want, then approve it.` : `${wait} waiting for the medical supervisor.`}</p>` : ''}
    ${sec('For everyone', '', HP.list.filter(p => p.audience === 'all'))}${sec('Ladies programs', 'only the ladies section sees these', HP.list.filter(p => p.audience === 'ladies'))}`;
  body.querySelectorAll('[data-hp]').forEach(b => b.addEventListener('click', () => openHomeProgram(b.dataset.hp)));
}
async function openHomeProgram(id) {
  const p = HP.list.find(x => x.id === id), owner = ME.role === 'owner'; if (!p) return;
  openModal({ title: esc(p.name), wide: true, body: '<div class="charging"><span></span></div>' });
  let X; try { X = await hpExercises(); } catch (e) { setModal(null, `<p class="error">${esc(errText(e))}</p>`); return; }
  const row = i => { const e = X[i.x.toLowerCase()] || {}; return `<li><details><summary><b>${esc(i.x)}</b><span>${hpAmount(i)}${i.rest ? `, rest ${i.rest} s` : ''}</span></summary>
    <ul class="hp-cues">${(e.cues || []).map(c => `<li>${esc(c)}</li>`).join('')}</ul>${e.easier ? `<p class="small"><b>Easier:</b> ${esc(e.easier)}</p>` : ''}${e.harder ? `<p class="small"><b>Harder:</b> ${esc(e.harder)}</p>` : ''}</details>${i.low ? `<p class="small muted">No-jumping version: ${esc(i.low)}</p>` : ''}</li>`; };
  const body = setModal(esc(p.name), `
    <p style="margin-top:0">${esc(p.about || '')}</p>
    <p class="muted small">${p.audience === 'ladies' ? 'Ladies only · ' : ''}${HP_NEED[p.need]} · ${esc(p.level || '')} · ${p.per_week} times a week for ${p.weeks} weeks${p.free ? ' · free without Giants Plus' : ''}. Members choose 2, 3 or 4 rounds, and Easier, Normal or Harder (about 25% less or more).</p>
    ${p.days.map(d => `<section class="hp-day"><h3>${esc(d.name)}</h3><ol>${d.items.map(row).join('')}</ol><p class="small muted"><b>Warm-up:</b> ${(d.warm || []).map(i => `${esc(i.x)} ${hpAmount(i)}`).join(', ')}<br><b>Stretch:</b> ${(d.cool || []).map(i => `${esc(i.x)} ${hpAmount(i)}`).join(', ')}</p></section>`).join('')}
    ${owner ? `<div class="btn-row end wrap"><button class="btn btn-ghost" id="hp-edit">Change</button>${p.approved ? '<button class="btn btn-ghost danger" id="hp-off">Take it out of the app</button>' : '<button class="btn btn-primary" id="hp-ok">Approve</button>'}</div>` : ''}`);
  const top = () => { for (let n = body; n && n.id !== 'modal'; n = n.parentElement) n.scrollTop = 0; }; top(); setTimeout(top, 80);   // read from the top, Approve is at the end
  const set = async (b, on) => busy(b, 'Saving…', async () => {
    const { error } = await sb.rpc('home_program_approve', { p_id: p.id, p_on: on }); if (error) return toast(errText(error), 'bad');
    closeModal(); toast(on ? `${p.name} is live in the members app` : `${p.name} is out of the app`, 'good'); route(true);
  });
  body.querySelector('#hp-ok')?.addEventListener('click', e => set(e.currentTarget, true));
  body.querySelector('#hp-off')?.addEventListener('click', e => { if (confirmInline(e.currentTarget, 'Members can’t open it. Sure?')) set(e.currentTarget, false); });
  body.querySelector('#hp-edit')?.addEventListener('click', () => hpEdit(p, X));
}
function hpEdit(p, X) {
  const names = Object.values(X).filter(e => !/machine|cable|barbell|treadmill|bike|trainer|rowing|climber|smith/i.test(e.equipment || '')).map(e => e.name);
  const days = JSON.parse(JSON.stringify(p.days)); let info = { name: p.name, about: p.about || '', free: p.free };
  const draw = () => {
    const body = setModal(`Change · ${esc(p.name)}`, `<form id="hp-form" class="form" novalidate>
      <label>Name<input name="name" maxlength="60" value="${esc(info.name)}"></label><label>What members read<textarea name="about" rows="2" maxlength="240">${esc(info.about)}</textarea></label>
      <label class="switch"><input type="checkbox" name="free" ${info.free ? 'checked' : ''}><span class="track"></span><span><strong>Free to try</strong><br><span class="muted small">Open to members without Giants Plus</span></span></label>
      ${days.map((d, a) => `<fieldset class="hp-day"><legend>${esc(d.name)}</legend>${d.items.map((i, b) => `<div class="hp-row"><label class="hp-x">Exercise<select data-e="${a}:${b}:x">${[...new Set([i.x, ...names])].map(n => `<option ${n.toLowerCase() === i.x.toLowerCase() ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
          <label>${i.t ? 'Seconds' : 'Reps'}<input type="number" inputmode="numeric" min="1" max="${i.t ? 300 : 100}" data-e="${a}:${b}:${i.t ? 't' : 'r'}" value="${i.t || i.r}"></label><label>Rest (s)<input type="number" inputmode="numeric" min="0" max="300" data-e="${a}:${b}:rest" value="${i.rest || 0}"></label>
          <button type="button" class="icon-btn sm" data-del="${a}:${b}" aria-label="Remove ${esc(i.x)}" ${d.items.length < 2 ? 'disabled' : ''}>✕</button>
          <span class="hp-more"><button type="button" class="linkish small" data-tr="${a}:${b}">Use ${i.t ? 'reps' : 'seconds'}</button><label class="check"><input type="checkbox" data-e="${a}:${b}:s" ${i.s ? 'checked' : ''}> each side</label>${i.low ? `<span class="muted small">No jumping: ${esc(i.low)}</span>` : ''}</span></div>`).join('')}
        <button type="button" class="btn btn-ghost sm" data-add="${a}" ${d.items.length > 11 ? 'disabled' : ''}>+ Add exercise</button></fieldset>`).join('')}
      <p class="error" id="hp-err" role="alert" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" id="hp-back">Cancel</button><button class="btn btn-primary" id="hp-save">Save</button></div></form>`);
    const f = body.querySelector('#hp-form'), keep = () => { info = { name: f.elements.name.value, about: f.about.value, free: f.free.checked }; }, at = s => { const [a, b, k] = s.split(':'); return [days[a].items, Number(b), k]; };
    f.addEventListener('change', e => { const s = e.target.dataset.e; if (!s) return; const [L, b, k] = at(s), i = L[b]; if (k === 'x') { i.x = e.target.value; delete i.low; } else if (k === 's') { if (e.target.checked) i.s = 1; else delete i.s; } else i[k] = Math.round(Number(e.target.value) || 0); if (k === 'x') { keep(); draw(); } });
    f.querySelectorAll('[data-del]').forEach(x => x.addEventListener('click', () => { keep(); const [L, b] = at(x.dataset.del); L.splice(b, 1); draw(); }));
    f.querySelectorAll('[data-tr]').forEach(x => x.addEventListener('click', () => { keep(); const [L, b] = at(x.dataset.tr), i = L[b]; if (i.t) { delete i.t; i.r = 10; } else { delete i.r; i.t = 30; } draw(); }));
    f.querySelectorAll('[data-add]').forEach(x => x.addEventListener('click', () => { keep(); days[x.dataset.add].items.push({ x: 'Glute bridge', r: 10, rest: 30 }); draw(); }));
    body.querySelector('#hp-back').addEventListener('click', () => openHomeProgram(p.id));
    f.addEventListener('submit', async e => {
      e.preventDefault(); keep();
      await busy(body.querySelector('#hp-save'), 'Saving…', async () => {
        const { error } = await sb.rpc('home_program_save', { p_id: p.id, p_name: info.name.trim(), p_about: info.about.trim() || null, p_free: info.free, p_days: days });
        if (error) { const x = body.querySelector('#hp-err'); x.textContent = errText(error); x.hidden = false; return; }
        toast('Program saved', 'good'); await hpLoad(); openHomeProgram(p.id); if (currentView === 'workouts' && WK.tab === 'home') drawHomePrograms($('wk-body'));
      });
    });
  };
  draw();
}
// member card: finished home workouts (medical supervisor, manager, their trainer)
async function memberHomeBlock(mem, body) {
  if (!['owner', 'manager', 'trainer'].includes(ME.role) || !mem.active || !body) return;
  const { data, error } = await sb.from('home_sessions').select('title, done_on, minutes, level, felt').eq('member_id', mem.id).order('created_at', { ascending: false }).limit(60);
  if (error || !data?.length || !body.isConnected) return;
  const n = data.filter(x => x.done_on >= addDaysISO(todayISO(), -30)).length, hard = data.slice(0, 5).filter(x => x.felt === 'hard').length;
  const box = document.createElement('div'); box.className = 'mapp-box';
  box.innerHTML = `<span><strong>Home workouts</strong><br><span class="muted small">${n} in the last 30 days · last on ${fmtDay(data[0].done_on)}${hard > 2 ? ' · says they are too hard' : ''}</span></span><button class="btn btn-ghost sm">See them</button>`;
  const a = body.querySelector('.lf-mem') || body.querySelector('dl.facts'); a ? a.before(box) : body.append(box);
  box.querySelector('button').addEventListener('click', () => openModal({ title: `${esc(mem.full_name)} · home workouts`, body: `<ul class="hist">${data.map(x => `<li><span><strong>${esc(x.title)}</strong><br><span class="muted small">${fmtDay(x.done_on)}, ${x.minutes} min${x.level && x.level !== 'normal' ? `, ${x.level === 'easy' ? 'easier' : 'harder'} level` : ''}</span></span><span class="small">${{ easy: 'Too easy', right: 'Just right', hard: 'Too hard' }[x.felt] || ''}</span></li>`).join('')}</ul>` }));
}
