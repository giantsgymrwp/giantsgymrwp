// Member app: Training → At home (102_home_workouts.sql). Ready-made home programs with a guided screen:
// warm-up, rounds, rests and stretches run on a timer. Part of Giants Plus and the online packages; the 15-minute ones are free.
const HW = { data: null, err: '', loading: false, prog: null, need: '', tried: false };
const HW_NEED = { none: 'No equipment', bands: 'Resistance bands', dumbbells: 'Dumbbells' };
const HW_IC = {
  home: '<path d="M3 11 12 3.5 21 11"/><path d="M5.5 9.5V20h13V9.5"/><path d="M8.5 15.5h7M8.5 13.5v4M15.5 13.5v4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', back: '<path d="m15 18-6-6 6-6"/>',
  prev: '<path d="M18 5 8 12l10 7zM6 5v14"/>', next: '<path d="m6 5 10 7-10 7zM18 5v14"/>', pause: '<path d="M8 5v14M16 5v14"/>', play: '<path d="m8 5 11 7-11 7z"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
};
const hwKey = k => `gg-m-hw-${k}:${MB.data?.member?.id}`;
const hwGet = (k, d) => { try { return localStorage.getItem(hwKey(k)) ?? d; } catch (_) { return d; } };
const hwSet = (k, v) => { try { localStorage.setItem(hwKey(k), v); } catch (_) {} };
const hwLevel = () => hwGet('level', 'normal'), hwNoJump = () => hwGet('nojump', '1') === '1';
const hwOn = D => !!D?.plus?.home && !plusBlocked(D);
const hwEx = n => HW.data?.ex?.[String(n || '').toLowerCase()] || {};

async function hwLoad() {
  if (HW.loading) return; HW.loading = true; HW.err = ''; HW.tried = true;
  const { data, error } = await sb.rpc('member_home_workouts').then(r => r, e => ({ error: e }));
  HW.loading = false;
  if (error) HW.err = /member_home_workouts|schema cache/i.test(error.message) ? 'soon' : errText(error); else HW.data = data;
  if (MB.tab === 'training' && MB.sub === 'home') draw();
}

/* ---------- turning a day into steps, for this person ---------- */
const hwRound5 = n => Math.max(10, Math.round(n / 5) * 5);
function hwItem(i) {
  const lv = hwLevel(), k = lv === 'easy' ? .75 : lv === 'hard' ? 1.25 : 1, x = i.low && hwNoJump() ? i.low : i.x;
  return { x, s: !!i.s, rest: Math.round((i.rest || 0) * (lv === 'easy' ? 1.3 : 1)), ...(i.t ? { t: hwRound5(i.t * k) } : { r: Math.max(3, Math.round(i.r * k)) }) };
}
const hwAmount = i => i.t ? `${i.t} s${i.s ? ', change sides halfway' : ''}` : `${i.r}${i.s ? ' each side' : ''}`;
function hwSteps(day, rounds) {
  const out = [], items = day.items.map(hwItem);
  (day.warm || []).forEach(i => out.push({ x: i.x, t: i.t, s: !!i.s, lead: 5, phase: 'Warm-up' }));
  for (let r = 1; r <= rounds; r++) items.forEach((i, n) => {
    const before = n ? items[n - 1].rest : r > 1 ? Math.max(45, items[items.length - 1].rest) : 15;
    out.push({ ...i, lead: Math.max(5, before), phase: `Round ${r} of ${rounds}` });
  });
  (day.cool || []).forEach((i, n) => out.push({ x: i.x, t: i.t, s: !!i.s, lead: n ? 5 : 15, phase: 'Stretch' }));
  return out;
}
const hwSecs = st => st.reduce((n, s) => n + s.lead + (s.t || s.r * 3.5 * (s.s ? 2 : 1)), 0);
const hwMin = (day, rounds) => Math.round(hwSecs(hwSteps(day, rounds)) / 60);
const hwDone = p => (HW.data?.done || []).filter(d => d.p === p.id);
const hwNextDay = p => { const l = hwDone(p)[0]; return l ? l.day % p.days.length + 1 : 1; };

/* ---------- Training → At home ---------- */
function hwHTML(D) {
  if (plusBlocked(D)) return lockedHTML(D, 'home');
  if (HW.err) return `<section class="mb-card"><p class="muted">${HW.err === 'soon' ? 'Home workouts are coming soon.' : esc(HW.err)}</p></section>`;
  if (!HW.data) return '<section class="mb-card"><p class="muted">Loading home workouts…</p></section>';
  const all = HW.data.programs || [], P = all.find(p => p.id === HW.prog);
  if (!all.length) return '<section class="mb-card"><h2>Coming soon</h2><p class="muted" style="margin:0">Our medical supervisor is checking the home programs. They appear here once approved.</p></section>';
  if (P) return hwProgHTML(D, P);
  const needs = [...new Set(all.map(p => p.need))], list = all.filter(p => !HW.need || p.need === HW.need), lady = p => p.audience === 'ladies';
  const fr = HW.data.open ? [] : list.filter(p => p.free).sort((a, b) => lady(b) - lady(a)), la = list.filter(p => lady(p) && !fr.includes(p)), rest = list.filter(p => !lady(p) && !fr.includes(p));   // what he can start today comes first
  const wk = (HW.data.done || []).filter(d => d.on > isoAdd(D.member.today || isoLocal(Date.now()), -7)).length;
  const card = p => `<button type="button" class="hw-card ${p.open ? '' : 'locked'}" data-hwp="${p.id}"><span class="hw-t"><b>${esc(p.audience === 'ladies' ? p.name.replace(/^ladies:\s*/i, '').replace(/^./, c => c.toUpperCase()) : p.name)}</b><span>${esc(p.about || '')}</span>
      <small>${p.per_week} days a week, ${HW_NEED[p.need].toLowerCase()}</small></span>
      ${p.open ? p.free && !HW.data.open ? '<em>Free</em>' : hwDone(p).length ? `<em class="q">${hwDone(p).length} done</em>` : '' : `<i class="hw-lock">${ic(HW_IC.lock)}</i>`}</button>`;
  return `<p class="hw-intro">Train without machines. The app times each exercise and tells you what comes next.${wk ? ` <b>${wk} home workout${wk === 1 ? '' : 's'} in the last 7 days.</b>` : ''}</p>
    ${needs.length > 1 ? `<div class="chips hw-chips">${['', ...needs].map(n => `<button class="chip ${HW.need === n ? 'on' : ''}" data-hwn="${n}" aria-pressed="${HW.need === n}">${n ? HW_NEED[n] : 'All'}</button>`).join('')}</div>` : ''}
    ${fr.length ? `<h2 class="hw-h">Free to start now</h2>${fr.map(card).join('')}${la.length ? '<div class="hw-gap"></div>' : rest.length ? '<h2 class="hw-h">More programs</h2>' : ''}` : ''}
    ${la.length ? `<section class="hw-ladies"><h2>Ladies programs</h2><p>Made for training at home, with no jumping.</p>${la.map(card).join('')}</section>${rest.length ? '<h2 class="hw-h">For everyone</h2>' : ''}` : ''}
    ${rest.map(card).join('')}`;
}
function hwProgHTML(D, p) {
  const lv = hwLevel(), nx = hwNextDay(p), jump = p.open && p.days.some(d => (d.items || []).some(i => i.low));
  return `<button type="button" class="mb-back hw-back" id="hw-back">${ic(HW_IC.back)}<span>Home programs</span></button>
    <h2 class="hw-title">${esc(p.name)}</h2><p class="muted hw-about">${esc(p.about || '')}</p>
    <p class="hw-facts"><span>${p.per_week} days a week</span><span>${p.weeks} weeks</span><span>${HW_NEED[p.need]}</span><span>${esc(p.level || 'All levels')}</span></p>
    ${p.open ? `<div class="hw-opts"><div><span class="lbl">How hard?</span><div class="seg mb-seg3">${[['easy', 'Easier'], ['normal', 'Normal'], ['hard', 'Harder']].map(([k, l]) => `<button data-hwl="${k}" aria-selected="${lv === k}">${l}</button>`).join('')}</div></div>
      ${jump ? `<label class="switch"><input type="checkbox" id="hw-nj" ${hwNoJump() ? 'checked' : ''}><span class="track"></span><span><strong>No jumping</strong><br><span class="muted small">Quieter, and easier on the knees</span></span></label>` : ''}</div>
      <div class="hw-days">${p.days.map((d, n) => `<button type="button" class="hw-day ${n + 1 === nx ? 'next' : ''}" data-hwd="${n + 1}"><span class="hw-t"><b>${esc(d.name)}</b><span>${d.items.length} exercises, about ${hwMin(d, 3)} min</span></span><em>${n + 1 === nx ? 'Next' : 'Open'}</em></button>`).join('')}</div>
      <p class="muted small">Leave a day between hard workouts. Do the days in order, then start again.</p>`
    : `<div class="hw-days">${p.days.map(d => `<div class="hw-day off"><span class="hw-t"><b>${esc(d.name)}</b></span><i class="hw-lock">${ic(HW_IC.lock)}</i></div>`).join('')}</div>
      <button class="btn px-btn btn-block" data-plus-get>${isOnl(D) ? 'Renew my package' : `Get ${esc(plusName(D))}`}</button>`}`;
}
function hwWire(D) {
  if (!HW.data && !HW.tried) hwLoad();
  const r = root(), on = (s, f) => r.querySelectorAll(s).forEach(b => b.addEventListener('click', () => f(b)));
  on('[data-hwn]', b => { HW.need = b.dataset.hwn; draw(); });
  on('[data-hwp]', b => { HW.prog = b.dataset.hwp; draw(1); window.scrollTo(0, 0); });
  $('hw-back')?.addEventListener('click', () => { HW.prog = null; draw(-1); window.scrollTo(0, 0); });
  on('[data-hwl]', b => { hwSet('level', b.dataset.hwl); draw(); });
  $('hw-nj')?.addEventListener('change', e => { hwSet('nojump', e.target.checked ? '1' : '0'); draw(); });
  on('[data-hwd]', b => { const p = HW.data.programs.find(x => x.id === HW.prog); hwDaySheet(p, Number(b.dataset.hwd)); });
}
function hwOpen() { MB.sub = 'home'; HW.prog = null; go('training'); }

/* ---------- one day: what is in it, how many rounds ---------- */
function hwExHTML(name) {
  const e = hwEx(name), lv = hwLevel(), vids = !plusLocked(MB.data, 'videos') && vidFor(name).length ? `<div class="hw-vid">${howtoHTML(name)}</div>` : '';
  return `${vids}${(e.cues || []).length ? `<ul class="hw-cues">${e.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    ${e.easier ? `<p class="hw-var ${lv === 'easy' ? 'on' : ''}"><b>Easier:</b> ${esc(e.easier)}</p>` : ''}${e.harder ? `<p class="hw-var ${lv === 'hard' ? 'on' : ''}"><b>Harder:</b> ${esc(e.harder)}</p>` : ''}`;
}
function hwDaySheet(p, n) {
  const day = p.days[n - 1]; let rounds = Number(hwGet('rounds', p.free ? 2 : 3)) || 3; if (rounds < 2 || rounds > 4) rounds = 3;
  const body = openModal({ title: esc(day.name), body: `
    <span class="lbl">How long do you have?</span><div class="seg hw-rounds">${[2, 3, 4].map(k => `<button type="button" data-hwr="${k}" aria-selected="${k === rounds}"><span><b>${hwMin(day, k)} min</b><small>${k} rounds</small></span></button>`).join('')}</div>
    <p class="muted small">Starts with a short warm-up and ends with stretches. Tap an exercise to see how to do it.</p>
    <ol class="hw-list">${day.items.map(hwItem).map(i => `<li><details><summary><b>${esc(i.x)}</b><span>${hwAmount(i)}</span></summary><div class="hw-how">${hwExHTML(i.x)}</div></details></li>`).join('')}</ol>
    <button type="button" class="btn btn-primary btn-block hw-start" id="hw-start">Start</button>` });
  body.querySelectorAll('[data-hwr]').forEach(b => b.addEventListener('click', () => { rounds = Number(b.dataset.hwr); hwSet('rounds', rounds); body.querySelectorAll('[data-hwr]').forEach(x => x.setAttribute('aria-selected', x === b)); }));
  body.querySelectorAll('[data-vplay]').forEach(b => b.addEventListener('click', () => { closeModal(); playVideo(b.dataset.vplay); }));
  body.querySelector('#hw-start').addEventListener('click', () => { hwAudio(); closeModal(); setTimeout(() => hwSafety(() => hwPlay(p, n, rounds)), 60); });
}
// before the first home workout: when to stop; and, if the health form has something on it, ask first
function hwSafety(next) {
  const ask = !!HW.data.ask, seen = hwGet('safe', '');
  if (seen === (ask ? 'ask' : 'ok')) return next();
  const lad = MB.data.member.section === 'ladies', chat = myChats(MB.data);
  const body = openModal({ title: 'Before you start', body: `
    <ul class="hw-safe"><li>Clear some floor space. Use a chair or table that cannot slide.</li><li><b>Stop straight away if you feel chest pain, dizziness, trouble breathing or sharp pain,</b> and get medical help if it does not settle quickly.</li><li>Keep breathing. Never hold your breath.</li>
      ${lad ? '<li>Pregnant, or gave birth in the last 3 months? Ask your doctor before you start.</li>' : ''}</ul>
    ${ask ? `<p class="hint small"><b>Your health form mentions a health problem, injury or medicine.</b> Ask your trainer or your doctor before your first home workout.</p>` : ''}
    <label class="check"><input type="checkbox" id="hw-ok"> <span>${ask ? 'I have asked, and I was told I can do this' : 'I understand'}</span></label>
    <div class="btn-row end">${ask && chat.length ? '<button type="button" class="btn btn-ghost" id="hw-ask">Send a message</button>' : '<button type="button" class="btn btn-ghost" data-close>Not now</button>'}<button type="button" class="btn btn-primary" id="hw-go" disabled>Start workout</button></div>` });
  const go = body.querySelector('#hw-go');
  body.querySelector('#hw-ok').addEventListener('change', e => { go.disabled = !e.target.checked; });
  body.querySelector('#hw-ask')?.addEventListener('click', () => { closeModal(); MB.topic = 'workout'; openPage(chat[0]); });
  go.addEventListener('click', () => { hwSet('safe', ask ? 'ask' : 'ok'); hwAudio(); closeModal(); setTimeout(next, 60); });
}

/* ---------- the guided screen ---------- */
let HW_AC = null;
function hwAudio() { try { HW_AC = HW_AC || new (window.AudioContext || window.webkitAudioContext)(); HW_AC.resume?.(); } catch (_) {} }
function hwBeep(f = 880, len = .18) { if (hwGet('mute', '0') === '1') return; try { const o = HW_AC.createOscillator(), g = HW_AC.createGain(), t = HW_AC.currentTime; o.frequency.value = f; o.connect(g); g.connect(HW_AC.destination); g.gain.setValueAtTime(.16, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.start(t); o.stop(t + len); } catch (_) {} }
function hwPlay(p, dayN, rounds) {
  if ($('hw-play')) return;
  const steps = hwSteps(p.days[dayN - 1], rounds), S = { i: 0, mode: 'lead', left: 0, total: 0, end: 0, paused: false, asking: false, spent: 0, last: 0, side: false }, C = 2 * Math.PI * 54;
  const el = document.createElement('div'); el.id = 'hw-play'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Home workout');
  const behind = [root(), $('mb-tabs')].filter(Boolean); behind.forEach(x => { x.inert = true; }); document.body.classList.add('hw-on'); document.body.append(el);
  let lock = null, timer = null, over = false; const awake = async () => { try { if (!over && !document.hidden) lock = await navigator.wakeLock?.request('screen'); } catch (_) {} };
  const vis = () => { if (!document.hidden) awake(); }; document.addEventListener('visibilitychange', vis); awake();
  const back = () => { if (over) return; try { history.pushState({ ggHw: 1 }, ''); } catch (_) {} stopAsk(); };
  try { history.pushState({ ggHw: 1 }, ''); } catch (_) {} addEventListener('popstate', back);
  const close = () => { over = true; clearInterval(timer); removeEventListener('popstate', back); document.removeEventListener('visibilitychange', vis); try { lock?.release(); } catch (_) {} el.remove(); document.body.classList.remove('hw-on'); behind.forEach(x => { x.inert = false; }); try { if (history.state?.ggHw) history.back(); } catch (_) {} draw(); };
  const mins = () => Math.max(1, Math.round(S.spent / 60));
  function begin(i, mode) {
    if (i >= steps.length) return finish(true);
    S.i = Math.max(0, i); S.mode = mode; S.side = false; S.last = 0; const st = steps[S.i];
    S.total = mode === 'lead' ? st.lead : st.t || 0; S.left = S.total; S.end = Date.now() + S.total * 1000; S.paused = false;
    paint(); if (mode === 'work') { hwBeep(1175, .35); buzz(120); }
  }
  function paint() {
    const st = steps[S.i], lead = S.mode === 'lead', nx = steps[S.i + 1], first = !lead || S.i === 0 || st.lead <= 5, e = hwEx(st.x);
    el.className = lead ? 'rest' : 'work';
    el.innerHTML = `<div class="hw-bar"><i style="width:${(S.i / steps.length * 100).toFixed(1)}%"></i></div>
      <div class="hw-top"><button type="button" class="hw-ib" id="hw-x" aria-label="Stop workout">${ic(HW_IC.x)}</button><span>${esc(st.phase)}</span><button type="button" class="hw-ib hw-snd" id="hw-mute" aria-pressed="${hwGet('mute', '0') === '1'}">${hwGet('mute', '0') === '1' ? 'Sound off' : 'Sound on'}</button></div>
      <div class="hw-mid"><p class="hw-now" aria-live="assertive">${lead ? S.i === 0 ? 'Get ready' : st.lead > 5 ? 'Rest' : 'Next' : 'Go'}</p>
        <h2>${lead && !first ? '<small>Next: </small>' : ''}${esc(st.x)}</h2>
        ${lead || st.t ? `<div class="hw-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54" class="trk"/><circle cx="60" cy="60" r="54" class="val" id="hw-arc" transform="rotate(-90 60 60)"/></svg><b id="hw-s" role="timer">${S.left}</b></div>`
          : `<div class="hw-reps"><b>${st.r}</b><span>${st.s ? 'each side' : 'times'}</span></div>`}
        <p class="hw-side" id="hw-side">${lead ? hwAmount(st) : st.t && st.s ? 'Change sides halfway' : ''}</p>
        <div class="hw-tips">${hwExHTML(st.x)}</div></div>
      <div class="hw-ctl"><button type="button" class="hw-ib" id="hw-prev" aria-label="Back" ${S.i === 0 && lead ? 'disabled' : ''}>${ic(HW_IC.prev)}</button>
        ${lead ? '<button type="button" class="hw-main" id="hw-main">Start now</button>' : st.t ? `<button type="button" class="hw-main" id="hw-main">${S.paused ? 'Continue' : 'Pause'}</button>` : '<button type="button" class="hw-main" id="hw-main">Done</button>'}
        <button type="button" class="hw-ib" id="hw-next" aria-label="Skip">${ic(HW_IC.next)}</button></div>
      <p class="hw-then">${!lead && nx ? `Then: ${esc(nx.x)}` : lead && S.i ? '' : '&nbsp;'}</p>`;
    el.querySelectorAll('[data-vplay]').forEach(b => b.addEventListener('click', () => { hold(true); hwVideo(b.dataset.vplay); }));
    $('hw-x').onclick = stopAsk; $('hw-mute').onclick = () => { hwSet('mute', hwGet('mute', '0') === '1' ? '0' : '1'); paint(); };
    $('hw-prev').onclick = () => lead ? begin(S.i - 1, 'work') : begin(S.i, 'lead'); $('hw-next').onclick = () => begin(S.i + 1, 'lead');
    $('hw-main').onclick = () => { hwAudio(); if (lead) return begin(S.i, 'work'); if (!st.t) return begin(S.i + 1, 'lead'); hold(!S.paused); };
    arc(); $('hw-main').focus({ preventScroll: true });
  }
  function arc() { const a = $('hw-arc'); if (a) a.setAttribute('stroke-dasharray', `${(C * S.left / Math.max(1, S.total)).toFixed(1)} ${C.toFixed(1)}`); }
  function hold(on) { if (on === S.paused) return; if (on) S.keep = Math.max(0, S.end - Date.now()); else S.end = Date.now() + (S.keep || 0); S.paused = on; const st = steps[S.i], b = $('hw-main'); if (b && S.mode === 'work' && st.t) b.textContent = on ? 'Continue' : 'Pause'; el.classList.toggle('held', on); }
  let tickAt = Date.now();
  timer = setInterval(() => {
    const now = Date.now(), gap = Math.min(2, (now - tickAt) / 1000); tickAt = now; if (over || S.paused || S.asking) return; S.spent += gap;
    const st = steps[S.i]; if (S.mode === 'work' && !st.t) return;
    const left = Math.max(0, Math.ceil((S.end - now) / 1000)); if (left === S.left && left) return;
    S.left = left; const s = $('hw-s'); if (s) s.textContent = left; arc();
    if (left <= 3 && left > 0 && S.last !== left) { S.last = left; hwBeep(660, .12); }
    if (S.mode === 'work' && st.s && !S.side && left <= st.t / 2) { S.side = true; $('hw-side').innerHTML = '<b>Change sides now</b>'; hwBeep(990, .3); buzz([90, 60, 90]); }
    if (!left) S.mode === 'lead' ? begin(S.i, 'work') : begin(S.i + 1, 'lead');
  }, 200);
  function stopAsk() {
    if (over || S.asking || S.doneShown) return; hold(true); S.asking = true;
    const d = document.createElement('div'); d.className = 'hw-stop'; const ok = S.spent >= 240;
    d.innerHTML = `<div role="alertdialog" aria-label="Stop the workout?"><h2>Stop the workout?</h2><button type="button" class="btn btn-primary btn-block" id="hw-keep">Keep going</button>${ok ? `<button type="button" class="btn btn-ghost btn-block" id="hw-part">Stop and save ${mins()} minutes</button>` : ''}<button type="button" class="btn btn-ghost btn-block" id="hw-quit">Stop without saving</button></div>`;
    el.append(d); $('hw-keep').focus();
    $('hw-keep').onclick = () => { d.remove(); S.asking = false; if (!(S.mode === 'work' && steps[S.i].t)) hold(false); };
    $('hw-part')?.addEventListener('click', () => finish(false)); $('hw-quit').onclick = close;
  }
  function finish(all) {
    if (S.spent < 180) {   // skipped through: nothing worth saving
      clearInterval(timer); S.doneShown = true; S.asking = true; el.className = 'fin';
      el.innerHTML = '<div class="hw-mid"><h2>That was a quick look</h2><p class="hw-sum">Workouts under 3 minutes are not saved.</p><button type="button" class="hw-main" id="hw-bye" style="flex:none;width:100%;max-width:420px">Close</button></div>';
      $('hw-bye').onclick = close; return;
    }
    clearInterval(timer); S.doneShown = true; S.asking = true; hwBeep(1320, .5); buzz([120, 80, 120, 80, 260]);
    el.className = 'fin'; el.innerHTML = `<div class="hw-mid"><span class="hw-tick">${ic(HW_IC.check)}</span><h2>${all ? 'Workout done' : 'Good effort'}</h2><p class="hw-sum">${esc(p.days[dayN - 1].name)}, ${mins()} min</p>
      <p class="lbl">How did it feel?</p><div class="hw-felt">${[['easy', 'Too easy'], ['right', 'Just right'], ['hard', 'Too hard']].map(([k, l]) => `<button type="button" data-felt="${k}">${l}</button>`).join('')}</div><p class="hw-err" role="alert"></p><button type="button" class="hw-skip" data-felt="">Save without answering</button></div>`;
    el.querySelectorAll('[data-felt]').forEach(b => b.onclick = async () => {
      el.querySelectorAll('button').forEach(x => { x.disabled = true; });
      const f = b.dataset.felt, { error } = await sb.rpc('member_home_done', { p_program: p.id, p_day: dayN, p_minutes: mins(), p_level: hwLevel(), p_felt: f || null }).then(r => r, e => ({ error: e }));
      if (error) { el.querySelectorAll('button').forEach(x => { x.disabled = false; }); el.querySelector('.hw-err').innerHTML = `Couldn’t save: ${esc(errText(error))} <button type="button" id="hw-leave">Leave without saving</button>`; $('hw-leave').onclick = close; return; }
      const lv = hwLevel(), up = f === 'easy' && lv !== 'hard' ? 'Try Harder next time, or add a round.' : f === 'hard' && lv !== 'easy' ? 'Try Easier next time, or one round less.' : '';
      close(); toast(`Saved. Well done!${up ? ' ' + up : ''}`, 'good'); hwLoad();
    });
  }
  // a video opens on top; the workout waits
  async function hwVideo(id) {
    const v = (MB.videos || []).find(x => x.id === id); if (!v) return; let src = '';
    if (v.video_path) { const { data, error } = await sb.storage.from('member-videos').createSignedUrl(v.video_path, 3600); if (error) return toast(errText(error), 'bad'); src = `<video src="${esc(data.signedUrl)}" controls autoplay playsinline></video>`; }
    else { const y = ytId(v.video_url); if (!y) return window.open(v.video_url, '_blank', 'noopener'); src = `<iframe src="https://www.youtube-nocookie.com/embed/${y}?autoplay=1&rel=0&playsinline=1" allow="autoplay; fullscreen" title="${esc(v.title)}"></iframe>`; }
    const d = document.createElement('div'); d.className = 'hw-stop'; d.innerHTML = `<div class="hw-vbox">${src}<button type="button" class="btn btn-primary btn-block">Back to the workout</button></div>`; el.append(d);
    d.querySelector('button').onclick = () => { d.remove(); if (!(S.mode === 'work' && steps[S.i].t)) hold(false); };
  }
  begin(0, 'lead');
}
// a slim way in from Home
const hwTeaserHTML = D => hwOn(D) && !SELF ? `<button type="button" class="hw-tease" data-hw-open><span class="hw-ti">${ic(HW_IC.home)}</span><span class="hw-t"><b>${D.member.section === 'ladies' ? 'Ladies programs at home' : 'Train at home'}</b><span>No machines. The app times every exercise.</span></span><span aria-hidden="true">›</span></button>` : '';
