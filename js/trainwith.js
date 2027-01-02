// Members app: "Train with me" (112_train_with_me.sql, css/trainwith.css).
// The member does one set along with the start and finish pictures: a countdown, the rep they are on, when to move, hold and
// come back slowly, with beeps and a spoken count. Afterwards: two quick questions and one tip for the next set.
const twSlug = n => { const s = String(n || '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''); return EX_ALIAS[s] || s; };
const twSet = s => new Set(s.trim().split(/\s+/));
// how each exercise moves from picture 1 to picture 2: [words, seconds]
const TW_WORDS = { up: ['Up', 'Hold', 'Down'], down: ['Down', 'Hold', 'Up'], push: ['Push', 'Hold', 'Back'], pull: ['Pull', 'Hold', 'Back'], squeeze: ['Squeeze', 'Hold', 'Open'], open: ['Open', 'Hold', 'Close'], move: ['Move', 'Hold', 'Back'] };
const TW_UR = { Push: 'دھکیلیں', Pull: 'کھینچیں', Back: 'واپس' }, twW = w => UR_ON && TW_UR[w] || w;      // these words mean something else in the rest of the app
const TW_HOW = {
  down: twSet('back-squat band-squat bodyweight-squat box-squat-to-bench bulgarian-split-squat chair-squat front-squat goblet-squat hack-squat leg-press reverse-lunge split-squat walking-lunge romanian-deadlift dumbbell-romanian-deadlift hip-hinge push-up knee-push-up wall-push-up table-push-up pike-push-up barbell-bench-press dumbbell-bench-press close-grip-bench-press incline-barbell-press incline-dumbbell-press skull-crusher dips back-extension'),
  push: twSet('band-chest-press machine-chest-press dumbbell-floor-press triceps-pushdown pallof-press cable-kickback'),
  pull: twSet('backpack-row band-row barbell-row chest-supported-dumbbell-row one-arm-dumbbell-row seated-cable-row t-bar-row lat-pulldown face-pull band-pull-apart straight-arm-pulldown cable-crunch seated-leg-curl lying-leg-curl'),
  squeeze: twSet('cable-fly pec-deck'), open: twSet('clamshell hip-abduction-machine band-external-rotation'),
  move: twSet('dead-bug lying-toe-tap bird-dog cat-camel thoracic-rotation terminal-knee-extension wall-slide'),
  timer: twSet('arm-circles battle-ropes burpee high-knees hip-circles jumping-jacks march-in-place shadow-boxing skater-step slow-mountain-climber squat-jump standing-cross-crunch standing-knee-drive step-jack band-side-step heel-taps farmer-carry kettlebell-swing'),
  hold: twSet('plank side-plank wall-sit superman-hold calf-stretch child-s-pose doorway-chest-stretch hamstring-stretch hip-flexor-stretch'),
  none: twSet('treadmill-run treadmill-walk-incline exercise-bike cross-trainer rowing-machine stair-climber'),
};
const TW_SIDE = twSet('one-arm-dumbbell-row bulgarian-split-squat split-squat clamshell donkey-kick fire-hydrant cable-kickback cable-lateral-raise band-external-rotation side-lying-leg-raise single-leg-glute-bridge side-plank hip-flexor-stretch hamstring-stretch calf-stretch pallof-press terminal-knee-extension straight-leg-raise step-up thoracic-rotation');
function twPlan(name) {
  const k = twSlug(name); if (!EX_PHOTO.has(k) || TW_HOW.none.has(k)) return null;
  const kind = Object.keys(TW_HOW).find(h => TW_HOW[h].has(k)) || 'up';
  return { k, kind, side: TW_SIDE.has(k), words: TW_WORDS[kind], secs: kind === 'down' ? [3, 1, 2] : kind === 'squeeze' || kind === 'open' ? [2, 1, 3] : [2, 1, 3] };
}
const twCan = name => !!twPlan(name) && !(plusLocked(MB.data, 'lifts') && plusLocked(MB.data, 'videos')) && !plusBlocked(MB.data);
const twLen = s => s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;

/* ---------- the two buttons: train with me, learn it first ---------- */
const vidKind = (name, k) => { const L = vidFor(name).filter(v => (v.kind || 'lesson') === k); return L.find(v => MB.vlang !== 'all' && (vLang(v) === MB.vlang || vLang(v) === 'both')) || L.find(v => vLang(v) === (UR_ON ? 'ur' : 'en')) || L[0]; };
const TW_IC = { play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>', film: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m10.5 9.5 4 2.5-4 2.5z" fill="currentColor"/>', cam: '<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 11 6-3.5v9l-6-3.5"/>', pause: '<path d="M8.5 6v12M15.5 6v12" stroke-width="3.6"/>', vol: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>', mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5"/>' };
function trainBtnsHTML(name, reps) {
  const can = twCan(name), P = can && twPlan(name), vlock = plusLocked(MB.data, 'videos'), tv = !vlock && vidKind(name, 'train'), lv = !vlock && vidKind(name, 'lesson');
  if (!can && !tv && !lv) return '';
  const n = parseInt(reps, 10) || 10, both = vidFor(name).filter(v => (v.kind || 'lesson') === 'lesson').length > 1;
  const sub = tv ? `Video${tv.duration ? `, ${twLen(tv.duration)}` : ''}` : P && (P.kind === 'hold' || P.kind === 'timer') ? 'Follow the timer' : `${Math.max(4, Math.min(20, n))} reps together`;
  return `<div class="tw-btns">${tv || can ? `<button type="button" class="tw-go" ${tv ? `data-vplay="${tv.id}"` : `data-tw="${esc(name)}" data-tw-n="${n}"`}><i>${ic(TW_IC.play)}</i><span><b>Train with me</b><small>${sub}</small></span></button>` : ''}
    ${lv ? `<button type="button" class="tw-lesson" data-vplay="${lv.id}"><i>${ic(TW_IC.film)}</i><span><b>Learn it first</b><small>The full video${lv.duration ? `, ${twLen(lv.duration)}` : ''}</small></span></button>${both ? `<div class="tw-langs">${howtoHTML(name, 'lesson')}</div>` : ''}` : ''}</div>`;
}

/* ---------- sound: beeps, and a spoken count when the phone has a voice ---------- */
const TW = { on: null };
const twPref = (k, v) => { try { if (v === undefined) return localStorage.getItem(`gg-m-tw-${k}`); localStorage.setItem(`gg-m-tw-${k}`, v); } catch (_) { return null; } };
function twBeep(f, g = .16, l = .13) { const a = TW.ac; if (!a || TW.mute) return; try { const o = a.createOscillator(), v = a.createGain(), t = a.currentTime; o.frequency.value = f; o.connect(v); v.connect(a.destination); v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.001, t + l); o.start(t); o.stop(t + l); } catch (_) {} }
const twVoice = () => { const L = window.speechSynthesis?.getVoices?.() || []; return twLang() === 'ur' ? L.find(v => /^ur/i.test(v.lang)) || null : L.find(v => /^en[-_](GB|IN|US)/i.test(v.lang) && v.localService) || L.find(v => /^en/i.test(v.lang)) || null; };
// The trainer's recorded voice: one file per language, a man's for gents and a woman's (f-) for ladies (assets/voice), and where each word starts and how long it is, in seconds.
const TW_CLIPS = {
  en: { 'get ready': [0.2, 0.94], go: [1.39, 1.1], up: [2.74, 1.09], down: [4.08, 1.41], push: [5.74, 1.14], pull: [7.13, 1.14], lift: [8.52, 0.71], squeeze: [9.48, 0.99], open: [10.72, 0.78], hold: [11.75, 0.77], 'slowly down': [12.77, 1.84], 'slowly back': [14.86, 1.66], one: [16.77, 0.79], two: [17.81, 0.73], three: [18.79, 0.69], four: [19.73, 0.85], five: [20.83, 0.74], six: [21.82, 0.49], seven: [22.56, 0.8], eight: [23.61, 0.64], nine: [24.5, 0.8], ten: [25.55, 0.68], eleven: [26.48, 0.79], twelve: [27.52, 0.7], thirteen: [28.47, 0.75], fourteen: [29.47, 0.8], fifteen: [30.52, 0.77], sixteen: [31.54, 0.81], seventeen: [32.6, 0.87], eighteen: [33.72, 0.79], nineteen: [34.76, 1.09], twenty: [36.1, 0.74], halfway: [37.09, 0.75], 'last one': [38.09, 0.78], 'ten seconds left': [39.12, 1.18], 'keep breathing': [40.55, 1.0], 'stay slow': [41.8, 1.64], 'well done': [43.69, 0.92], 'now the other side': [44.86, 1.0], 'rest now': [46.11, 0.83] },
  ur: { 'get ready': [0.2, 1.26], go: [1.71, 1.23], up: [3.19, 1.24], down: [4.68, 1.25], push: [6.18, 1.24], pull: [7.67, 1.06], lift: [8.98, 0.94], squeeze: [10.17, 1.06], open: [11.48, 0.81], hold: [12.54, 0.91], 'slowly down': [13.7, 1.62], 'slowly back': [15.57, 1.81], one: [17.63, 0.67], two: [18.55, 0.73], three: [19.53, 0.69], four: [20.47, 0.72], five: [21.44, 0.61], six: [22.3, 0.87], seven: [23.42, 0.69], eight: [24.36, 0.7], nine: [25.31, 0.75], ten: [26.31, 0.84], eleven: [27.4, 0.93], twelve: [28.58, 0.89], thirteen: [29.72, 0.65], fourteen: [30.62, 0.8], fifteen: [31.67, 0.74], sixteen: [32.66, 0.88], seventeen: [33.79, 0.83], eighteen: [34.87, 0.8], nineteen: [35.92, 1.27], twenty: [37.44, 1.2], halfway: [38.89, 1.87], 'last one': [41.01, 1.95], 'ten seconds left': [43.21, 1.78], 'keep breathing': [45.24, 1.81], 'stay slow': [47.3, 1.83], 'well done': [49.38, 1.25], 'now the other side': [50.88, 1.75], 'rest now': [52.88, 1.88] },
  'f-en': { 'get ready': [0.2, 1.71], go: [2.16, 1.18], up: [3.59, 1.06], down: [4.9, 1.13], push: [6.28, 1.12], pull: [7.65, 0.75], lift: [8.65, 1.25], squeeze: [10.15, 1.57], open: [11.97, 1.15], hold: [13.37, 1.21], 'slowly down': [14.83, 2.0], 'slowly back': [17.08, 1.93], one: [19.26, 0.96], two: [20.47, 0.93], three: [21.65, 0.92], four: [22.82, 0.89], five: [23.96, 1.01], six: [25.22, 1.18], seven: [26.65, 0.97], eight: [27.87, 0.81], nine: [28.93, 0.91], ten: [30.09, 0.81], eleven: [31.15, 0.91], twelve: [32.31, 0.85], thirteen: [33.41, 1.06], fourteen: [34.72, 1.18], fifteen: [36.15, 1.11], sixteen: [37.51, 1.2], seventeen: [38.96, 1.19], eighteen: [40.4, 0.99], nineteen: [41.64, 1.1], twenty: [42.99, 0.96], halfway: [44.2, 0.99], 'last one': [45.44, 1.86], 'ten seconds left': [47.55, 1.84], 'keep breathing': [49.64, 1.84], 'stay slow': [51.73, 1.88], 'well done': [53.86, 1.9], 'now the other side': [56.01, 1.73], 'rest now': [57.99, 1.84] },
  'f-ur': { 'get ready': [0.2, 1.87], go: [2.32, 1.47], up: [4.04, 1.14], down: [5.43, 1.35], push: [7.03, 1.1], pull: [8.38, 1.26], lift: [9.89, 1.23], squeeze: [11.37, 1.39], open: [13.01, 1.18], hold: [14.44, 1.22], 'slowly down': [15.91, 1.89], 'slowly back': [18.05, 1.88], one: [20.18, 1.21], two: [21.64, 1.03], three: [22.92, 1.19], four: [24.36, 1.21], five: [25.82, 1.29], six: [27.36, 1.11], seven: [28.72, 1.22], eight: [30.19, 0.98], nine: [31.42, 1.14], ten: [32.81, 1.0], eleven: [34.06, 1.23], twelve: [35.54, 1.11], thirteen: [36.9, 1.06], fourteen: [38.21, 1.27], fifteen: [39.73, 1.11], sixteen: [41.09, 1.36], seventeen: [42.7, 1.22], eighteen: [44.17, 1.17], nineteen: [45.59, 1.24], twenty: [47.08, 1.31], halfway: [48.64, 1.89], 'last one': [50.78, 1.83], 'ten seconds left': [52.86, 1.84], 'keep breathing': [54.95, 2.03], 'stay slow': [57.23, 1.84], 'well done': [59.32, 1.38], 'now the other side': [60.95, 1.69], 'rest now': [62.89, 1.93] },
};
const TW_NUM = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' '), TW_RAW = {}, TW_BUF = {};
const twLang = () => { const v = twPref('voice'); return v === 'en' || v === 'ur' ? v : UR_ON ? 'ur' : 'en'; };      // the member's own choice, or the app's language
const twClip = () => (isLady(MB.data) ? 'f-' : '') + twLang();
const twFetch = l => TW_RAW[l] ||= fetch(`assets/voice/${l}.mp3?v=3`).then(r => r.ok ? r.arrayBuffer() : Promise.reject()).catch(() => { delete TW_RAW[l]; return null; });
async function twLoad(ac) { const l = twClip(); if (TW_BUF[l] || !ac) return; const raw = await twFetch(l); if (raw) try { TW_BUF[l] = await new Promise((ok, no) => ac.decodeAudioData(raw.slice(0), ok, no)); } catch (_) {} }
function twHush() { try { TW.src?.stop(); } catch (_) {} TW.src = null; window.speechSynthesis?.cancel(); }
// says a word from the recording; the phone's own voice only when the recording could not be loaded
function twSay(t) {
  if (TW.mute || !t) return; const l = twClip(), c = TW_CLIPS[l][TW_NUM[Number(t) - 1] || t.toLowerCase()], ac = TW.ac;
  if (ac && c && TW_BUF[l]) { twHush(); try { const s = ac.createBufferSource(); s.buffer = TW_BUF[l]; s.connect(ac.destination); s.start(0, Math.max(0, c[0] - .03), c[1] + .1); TW.src = s; } catch (_) {} return; }
  if (!window.speechSynthesis) return; const v = twVoice(); if (!v) return;
  try { const s = twLang() === 'ur' ? TW_UR[t] || urText(t) || t : t; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(s); u.voice = v; u.lang = v.lang; u.rate = 1.05; speechSynthesis.speak(u); } catch (_) {}
}

/* ---------- the player ---------- */
function twOpen(name, reps, onDone) {
  const P = twPlan(name); if (!P || TW.on) return;
  const e = lfExByName(name), lady = isLady(MB.data), timed = P.kind === 'hold' || P.kind === 'timer', moves = EX_MOVE[lady ? 'woman' : 'man'].includes(P.k);
  const src = n => `assets/ex/${lady ? 'l-' : ''}${P.k}${moves ? `-${n}` : ''}.webp`;
  let n = timed ? Number(twPref('sec')) || 30 : Math.max(4, Math.min(20, parseInt(reps, 10) || 10)); const step = timed ? 10 : 1, lo = timed ? 10 : 4, hi = timed ? 90 : 20;
  const cues = (e?.cues || []).slice(0, 3); TW.mute = twPref('mute') === '1';
  const el = document.createElement('div'); el.className = 'tw'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', `Train with me: ${name}`);
  el.innerHTML = `<header><button type="button" class="tw-x" aria-label="Close">${ic(LF_IC.x)}</button><h2>${esc(name)}</h2><span class="tw-snd"><button type="button" class="tw-vo" data-en></button><button type="button" class="tw-mute"></button></span></header>
    <div class="tw-pic"><img src="${src(1)}" alt="">${moves ? `<img class="b" src="${src(2)}" alt="">` : ''}</div>
    <div class="tw-b" data-st="ready"></div>`;
  const B = el.querySelector('.tw-b'), im2 = el.querySelector('.tw-pic .b'), mb = el.querySelector('.tw-mute'), was = document.activeElement;
  const setMute = () => { mb.innerHTML = ic(TW.mute ? TW_IC.mute : TW_IC.vol); mb.setAttribute('aria-label', TW.mute ? 'Turn the sound on' : 'Turn the sound off'); }; setMute();
  mb.addEventListener('click', () => { TW.mute = !TW.mute; twPref('mute', TW.mute ? '1' : '0'); if (TW.mute) twHush(); setMute(); });
  const vb = el.querySelector('.tw-vo'), setVo = () => { const u = twLang() === 'ur'; vb.innerHTML = `<i class="${u ? '' : 'on'}" lang="en">EN</i><i class="ur ${u ? 'on' : ''}" lang="ur">اردو</i>`; vb.setAttribute('aria-label', UR_ON ? (u ? 'آواز: اردو۔ انگریزی کریں' : 'آواز: انگریزی۔ اردو کریں') : u ? 'Voice: Urdu. Change to English' : 'Voice: English. Change to Urdu'); }; setVo();
  vb.addEventListener('click', async () => { twPref('voice', twLang() === 'ur' ? 'en' : 'ur'); twHush(); setVo(); twFetch(twClip());
    try { TW.ac ||= new (window.AudioContext || window.webkitAudioContext)(); TW.ac.resume?.(); } catch (_) {}
    await twLoad(TW.ac); if (TW.on === el && B.dataset.st !== 'run') twSay('Get ready'); });      // between sets: lets them hear the voice they picked
  let raf = 0, wake = null, t0 = 0, held = 0, stopAt = 0, last = {}, over = false;
  const gone = ev => { ev?.stopImmediatePropagation(); over = true; cancelAnimationFrame(raf); removeEventListener('popstate', gone, true); document.removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', vis); clearTimeout(TW.next); twHush(); wake?.release?.().catch(() => {}); TW.ac?.close?.().catch(() => {}); TW.ac = TW.on = null; el.remove(); document.body.classList.remove('tw-open'); was?.focus?.({ preventScroll: true }); const f = after; after = null; f?.(); };
  let after = null; const close = f => { after = f || null; history.back(); }, key = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); close(); } else if (ev.key === 'Tab') { const L = [...el.querySelectorAll('button')].filter(b => b.offsetParent), i = L.indexOf(document.activeElement); ev.preventDefault(); L[(i + (ev.shiftKey ? L.length - 1 : 1)) % L.length]?.focus(); } };
  const vis = () => { if (document.hidden && t0 && !stopAt) pause(); };
  const shift = p => { if (im2) im2.style.opacity = Math.max(0, Math.min(1, (p - .3) / .4)).toFixed(3); };
  const pause = () => { if (!t0) return; if (stopAt) { held += performance.now() - stopAt; stopAt = 0; raf = requestAnimationFrame(loop); } else { stopAt = performance.now(); cancelAnimationFrame(raf); twHush(); } const b = B.querySelector('.tw-p'); if (b) { b.innerHTML = `${ic(stopAt ? TW_IC.play : TW_IC.pause)}<span>${stopAt ? 'Go on' : 'Pause'}</span>`; } el.classList.toggle('held', !!stopAt); };
  function ready() {
    B.dataset.st = 'ready';
    B.innerHTML = `${cues.length ? `<ul class="lf-cues">${cues.map(c => `<li>${ic(LF_IC.check)}<span>${esc(c)}</span></li>`).join('')}</ul>` : ''}
      <div class="tw-n" role="group" aria-label="${timed ? 'Seconds' : 'Reps'}"><button type="button" data-d="-1" aria-label="Less">−</button><p><b>${n}</b><span>${timed ? 'seconds' : 'reps'}</span></p><button type="button" data-d="1" aria-label="More">+</button></div>
      <button type="button" class="tw-start">Start</button><p class="tw-tip">${timed ? 'Get into position. It starts after 5 seconds.' : 'Pick up your weight. It starts after 5 seconds.'}</p>`;
    B.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => { n = Math.max(lo, Math.min(hi, n + step * Number(b.dataset.d))); if (timed) twPref('sec', n); B.querySelector('.tw-n b').textContent = n; }));
    B.querySelector('.tw-start').addEventListener('click', start);
  }
  async function start() {
    const sb0 = B.querySelector('.tw-start'); if (sb0.disabled) return; sb0.disabled = true;
    try { TW.ac ||= new (window.AudioContext || window.webkitAudioContext)(); TW.ac.resume?.(); } catch (_) {}
    try { wake = await navigator.wakeLock?.request('screen'); } catch (_) {}
    await Promise.race([twLoad(TW.ac), new Promise(f => setTimeout(f, 1500))]);      // the voice is usually loaded already
    if (over) return wake?.release?.().catch(() => {});
    B.dataset.st = 'run'; const C = 2 * Math.PI * 44;
    B.innerHTML = `<div class="tw-run"><div class="tw-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><circle class="v" cx="50" cy="50" r="44" stroke-dasharray="0 ${C}" transform="rotate(-90 50 50)"/></svg><p><b></b><small></small></p></div>
        <div class="tw-w"><strong aria-live="off"></strong><i><em></em></i><span class="tw-cue"></span></div></div>
      <div class="tw-ctl"><button type="button" class="tw-p">${ic(TW_IC.pause)}<span>Pause</span></button><button type="button" class="tw-end">Stop here</button></div>`;
    Object.assign(last, { num: B.querySelector('.tw-ring b'), of: B.querySelector('.tw-ring small'), arc: B.querySelector('.v'), word: B.querySelector('.tw-w strong'), bar: B.querySelector('.tw-w em'), cue: B.querySelector('.tw-cue'), C, at: '' });
    B.querySelector('.tw-p').addEventListener('click', pause); B.querySelector('.tw-end').addEventListener('click', () => done(last.reps || 0)); B.querySelector('.tw-p').focus({ preventScroll: true });
    t0 = performance.now(); held = 0; stopAt = 0; last.reps = 0; last.did = new Set(); twSay('Get ready'); raf = requestAnimationFrame(loop);
  }
  const put = (num, of, k, word, q, cue) => { if (last.num.textContent !== String(num)) last.num.textContent = num; if (last.of.textContent !== of && last.ofKey !== of) { last.of.textContent = of; last.ofKey = of; } last.arc.setAttribute('stroke-dasharray', `${(last.C * Math.max(0, Math.min(1, k))).toFixed(1)} ${last.C}`); if (last.wKey !== word) { last.word.textContent = word; last.word.classList.toggle('long', word.length > 7); last.wKey = word; } last.bar.style.width = `${(Math.max(0, Math.min(1, q)) * 100).toFixed(1)}%`; if (last.cKey !== cue) { last.cue.textContent = cue; last.cKey = cue; } };
  const once = (k, f) => { if (!last.did.has(k)) { last.did.add(k); f(); } };
  function loop(now) {
    if (over || stopAt) return; const t = (now - t0 - held) / 1000;
    if (t < 5) { const c = 5 - Math.floor(t); put(c, '', 1 - t / 5, 'Get ready', t / 5, cues[0] || ''); shift(0); if (c <= 3) once(`c${c}`, () => { twBeep(520); twSay(String(c)); }); }
    else if (timed) {
      const u = t - 5; if (u >= n) return done(n); const left = Math.ceil(n - u); put(left, 'seconds', u / n, P.kind === 'hold' ? 'Hold' : 'Keep going', u / n, cues[Math.floor(u / 8) % (cues.length || 1)] || 'Keep breathing'); last.reps = Math.floor(u);
      if (P.kind === 'timer') { const z = (u % 1.6) / 1.6; shift(z < .5 ? z * 2 : 2 - z * 2); }
      once('go', () => { twBeep(880, .22, .2); twSay(P.kind === 'hold' ? 'Hold' : 'Go'); }); if (u >= 5) once('breathe', () => n >= 20 && twSay('Keep breathing')); if (n >= 40 && u >= n / 2) once('half', () => twSay('Halfway')); if (left === 10 && n > 20) once('ten', () => twSay('Ten seconds left')); if (left <= 3) once(`e${left}`, () => twBeep(520));
    } else {
      const u = t - 5, [a, h, b] = P.secs, L = a + h + b, r = Math.floor(u / L); if (r >= n) return done(n);
      const v = u - r * L, j = v < a ? 0 : v < a + h ? 1 : 2, q = (v - [0, a, a + h][j]) / [a, h, b][j], sm = x => x * x * (3 - 2 * x); shift(j === 0 ? sm(q) : j === 1 ? 1 : 1 - sm(q)); last.reps = r;
      const cue = r === n - 1 && j === 0 ? 'Last one' : r && r === Math.floor(n / 2) && j === 0 ? 'Halfway' : j === 2 && P.kind !== 'down' || j === 0 && P.kind === 'down' ? (r % 2 || !cues.length ? 'Slowly' : cues[(r / 2) % cues.length]) : '';
      put(r + 1, `of ${n}`, v / L, twW(P.words[j]), q, cue);
      once(`${r}.${j}`, () => { twBeep([880, 660, 520][j]); if (navigator.vibrate && j === 0) navigator.vibrate(25);
        twSay(j === 0 ? (r === n - 1 ? 'Last one' : r === 0 ? (P.kind === 'move' ? 'Go' : P.words[0]) : String(r + 1)) : j === 1 ? (r < 2 ? 'Hold' : '') : r === 0 ? (P.kind === 'down' ? 'Up' : P.words[2] === 'Down' ? 'Slowly down' : 'Slowly back') : r === 2 && n > 7 ? 'Stay slow' : r && r === Math.floor(n / 2) - 1 ? 'Halfway' : ''); });
    }
    raf = requestAnimationFrame(loop);
  }
  function done(got) {
    cancelAnimationFrame(raf); t0 = 0; over = true; shift(0); twHush(); if (got) { twBeep(660, .2, .15); setTimeout(() => twBeep(990, .2, .3), 160); buzz([40, 60, 120]); twSay('Well done'); TW.next = setTimeout(() => TW.on === el && B.dataset.st === 'end' && twSay(P.side ? 'Now the other side' : 'Rest now'), 1700); }
    B.dataset.st = 'end';
    B.innerHTML = `<h3 tabindex="-1">${got ? 'Well done' : 'Stopped'}</h3><p class="tw-got">${got ? timed ? `<b>${got}</b> seconds` : `<b>${got}</b> ${got === 1 ? 'rep' : 'reps'}` : 'No problem. Start again when you are ready.'}</p>${got && P.side ? '<p class="tw-tip">Now do the other side.</p>' : ''}
      ${got && onDone ? `<button type="button" class="tw-start" data-ok>Save this set</button>` : ''}<button type="button" class="tw-again">${got && P.side ? 'Do the other side' : 'Start again'}</button>`;
    B.querySelector('[data-ok]')?.addEventListener('click', () => close(() => onDone(got))); B.querySelector('.tw-again').addEventListener('click', () => { over = false; last = {}; clearTimeout(TW.next); twHush(); TW.ac?.close?.().catch(() => {}); TW.ac = null; ready(); });
    B.querySelector('h3').focus({ preventScroll: true });
  }
  el.querySelector('.tw-x').addEventListener('click', () => close());
  TW.on = el; history.pushState({ ...history.state, tw: 1 }, ''); addEventListener('popstate', gone, true); document.addEventListener('keydown', key, true); document.addEventListener('visibilitychange', vis);
  document.body.append(el); document.body.classList.add('tw-open'); window.speechSynthesis?.getVoices?.(); twFetch(twClip()); ready(); el.querySelector('.tw-start').focus({ preventScroll: true });
}

/* ---------- after the first set: how was it, where did you feel it ---------- */
const FEEL_IN = (k, t, a, b) => ({ on: twSet(k), t, bad: [a, b] });
const FEEL_MAP = [
  FEEL_IN('lateral-raise cable-lateral-raise upright-row', 'Side of the shoulders', ['Neck', 'Push your shoulders down before you lift. Think “out”, not “up”.'], ['Lower back', 'Stand still and tighten your stomach. If you have to swing, go lighter.']),
  FEEL_IN('rear-delt-fly face-pull band-pull-apart band-external-rotation face-down-y-raise', 'Back of the shoulders', ['Neck', 'Keep your shoulders away from your ears and move slower.'], ['Lower back', 'Tighten your stomach and keep your back still.']),
  FEEL_IN('barbell-overhead-press dumbbell-shoulder-press standing-dumbbell-press machine-shoulder-press band-overhead-press pike-push-up arm-circles', 'Shoulders', ['Neck', 'Keep your neck long and don’t push your head forward. Go a little lighter.'], ['Lower back', 'Tighten your stomach and bottom. Don’t lean back.']),
  FEEL_IN('triceps-pushdown overhead-triceps-extension skull-crusher close-grip-bench-press', 'Back of the upper arm', ['Shoulders', 'Keep your elbows still and close to you. Only the lower arm moves.'], ['Elbow', 'Go lighter and slower. If the elbow still hurts, stop and tell your trainer.']),
  FEEL_IN('cable-fly pec-deck', 'Chest', ['Front of the shoulder', 'Don’t open so far. Keep your shoulder blades back.'], ['Arms', 'Keep a small bend in the elbows. Think of a hug, not a push.']),
  FEEL_IN('barbell-bench-press dumbbell-bench-press incline-barbell-press incline-dumbbell-press machine-chest-press dumbbell-floor-press band-chest-press push-up knee-push-up wall-push-up table-push-up dips', 'Chest', ['Front of the shoulder', 'Pull your shoulder blades back and down. Keep your elbows a little closer to your body.'], ['Only the arms', 'Put your hands a little wider and bring your chest to the work.']),
  FEEL_IN('lat-pulldown pull-up assisted-pull-up straight-arm-pulldown', 'Sides of the back', ['Arms', 'Think of pulling your elbows down to your ribs. Your hands are only hooks.'], ['Neck', 'Pull your shoulders down first, then pull.']),
  FEEL_IN('barbell-row seated-cable-row one-arm-dumbbell-row chest-supported-dumbbell-row t-bar-row band-row backpack-row', 'Middle of the back', ['Arms', 'Start by pulling your elbows back. Squeeze your shoulder blades for one second.'], ['Lower back', 'Keep your back flat and your stomach tight. Go lighter.']),
  FEEL_IN('dumbbell-curl barbell-curl cable-curl preacher-curl hammer-curl', 'Front of the upper arm', ['Wrists or forearms', 'Keep your wrists straight and hold a little softer.'], ['Shoulders or back', 'Keep your elbows at your sides. Don’t swing. Go lighter.']),
  FEEL_IN('romanian-deadlift dumbbell-romanian-deadlift deadlift hip-hinge kettlebell-swing back-extension', 'Bottom and back of the thighs', ['Lower back', 'Push your hips back and keep your back flat. Keep the weight close. Go lighter.'], ['Front of the thighs', 'Bend your knees less and push your hips further back.']),
  FEEL_IN('glute-bridge single-leg-glute-bridge hip-thrust', 'Bottom', ['Lower back', 'Keep your ribs down and stop when your body is straight.'], ['Back of the thighs', 'Bring your heels closer to you and push through them.']),
  FEEL_IN('donkey-kick fire-hydrant cable-kickback clamshell hip-abduction-machine side-lying-leg-raise band-side-step', 'Bottom and side of the hips', ['Lower back', 'Make the movement smaller and keep your back still.'], ['Front of the hips', 'Point your toes forward and don’t roll your body back.']),
  FEEL_IN('lying-leg-curl seated-leg-curl', 'Back of the thighs', ['Lower back', 'Keep your hips down on the pad and go lighter.'], ['Calves', 'Relax your feet and move slower.']),
  FEEL_IN('leg-extension terminal-knee-extension straight-leg-raise', 'Front of the thighs', ['Knee', 'Go lighter and slower, without a kick. If the knee still hurts, stop and tell your trainer.'], ['Front of the hips', 'Sit back against the pad and move only the lower leg.']),
  FEEL_IN('back-squat front-squat goblet-squat hack-squat band-squat bodyweight-squat box-squat-to-bench chair-squat leg-press split-squat bulgarian-split-squat reverse-lunge walking-lunge step-up squat-jump', 'Thighs and bottom', ['Lower back', 'Chest up and stomach tight. Go only as low as your back stays flat.'], ['Knee', 'Push through your whole foot, with the knee over the toes. Go less deep. If it still hurts, stop and tell your trainer.']),
  FEEL_IN('standing-calf-raise seated-calf-raise bodyweight-calf-raise', 'Calves', ['Back of the heel', 'Make the movement smaller and slower. If it still hurts, stop and tell your trainer.'], ['Front of the thighs', 'Keep your knees still. Only the ankles move.']),
  FEEL_IN('crunch cable-crunch mcgill-curl-up heel-taps hanging-knee-raise dead-bug lying-toe-tap plank side-plank pallof-press bird-dog', 'Stomach', ['Neck', 'Leave a space under your chin and look up. Don’t pull your head.'], ['Lower back', 'Make the movement smaller and keep your stomach tight.']),
];
const feelFor = name => { const k = twSlug(name); return FEEL_MAP.find(f => f.on.has(k)) || null; };
const FEEL = { got: null, draft: {} };
async function feelLoad() { if (FEEL.got || FEEL.loading) return; FEEL.loading = true; const { data, error } = await sb.rpc('member_feels').then(r => r, e => ({ error: e })); FEEL.loading = false; FEEL.got = error ? 'off' : data || []; if (!error && MB.tab === 'training' && !MB.page) { const y = scrollY; draw(); scrollTo(0, y); } }
const feelOf = id => Array.isArray(FEEL.got) && FEEL.got.find(f => f.e === id && f.d === lfToday());
const feelSkip = id => { try { return sessionStorage.getItem(`gg-m-feel-${lfToday()}-${id}`); } catch (_) { return null; } };
// the next set: a little more, the same, or a little less
function feelTip(e, a) {
  const F = feelFor(e.name), bad = a.felt === 'other' && F?.bad.find(b => b[0] === a.place), s = (lfByEx()[e.id] || {})[lfToday()]?.at(-1) || {}, kg = Number(s.kg) || 0, p = Number(s.p) || 0;
  if (a.felt === 'pain') return { stop: true, t: 'Stop this exercise for today.', d: 'Tell your trainer. If the pain stays or gets worse, see a doctor.' };
  const less = a.feel === 'hard' || (bad && a.feel !== 'easy'), more = a.feel === 'easy' && !bad && a.felt !== 'unsure', size = x => x <= 12 ? Math.round(x) : Math.round(x / 2.5) * 2.5;
  const nkg = kg && (more ? kg + (kg < 12 ? 1 : 2.5) : less && kg > 1 ? Math.max(1, Math.min(kg - (kg <= 12 ? 1 : 2.5), size(kg * .85))) : null), np = p && (more ? Math.min(40, p + 1) : less ? Math.max(1, p - 1) : null);
  const set = nkg && nkg !== kg ? { kg: nkg } : np && np !== p ? { p: np } : null, to = set ? set.kg ? `${set.kg} kg` : `plate ${set.p}` : '';
  const t = more ? to ? `Go up to ${to}.` : 'Do 2 more reps.' : less ? to ? `Go down to ${to}.` : 'Do 2 or 3 fewer reps.' : 'Stay with this.';
  const d = bad ? bad[1] : a.felt === 'unsure' ? 'Move slower: take 3 seconds on the way back, and think about the muscle you train.' : more ? 'Keep the same clean form.' : less ? 'Every rep should look the same as the first one.' : 'Good. Try one more rep if your form stays clean.';
  return { t, d, set };
}
function feelHTML(e, doneSets) {
  if (!e || LF.day !== lfToday() && MB.sub === 'log' || FEEL.got === 'off' || !FEEL.got || plusLocked(MB.data, 'lifts')) return '';
  const got = feelOf(e.id), F = feelFor(e.name), D = FEEL.draft[e.id] || {};
  if (got) { const T = feelTip(e, got); return `<div class="fl done ${T.stop ? 'stop' : ''}"><small>For your next set</small><b>${T.t}</b><p>${T.d}</p><div class="fl-b">${T.set ? `<button type="button" class="fl-use" data-fluse="${e.id}">Use it</button>` : ''}<button type="button" class="link-btn" data-flch="${e.id}">Change my answer</button></div></div>`; }
  if (!doneSets || feelSkip(e.id) || e.load === 'time') return '';
  const chip = (q, v, l) => `<button type="button" data-fl="${e.id}|${q}|${esc(v)}" aria-pressed="${D[q] === v}">${l}</button>`;
  return `<div class="fl"><div class="fl-h"><b>How was that set?</b><button type="button" class="link-btn" data-flskip="${e.id}">Skip</button></div><div class="fl-c">${chip('feel', 'easy', 'Too easy')}${chip('feel', 'right', 'Just right')}${chip('feel', 'hard', 'Too hard')}</div>
    ${D.feel && F ? `<b>Where did you feel it?</b><div class="fl-c two">${chip('felt', 'target', F.t)}${F.bad.map(b => chip('felt', `other:${b[0]}`, b[0])).join('')}${chip('felt', 'unsure', 'Not sure')}${chip('felt', 'pain', 'It hurt')}</div>` : ''}</div>`;
}
function feelUse(id) {      // put the new weight into the sets that are still to do
  const e = lfEx(id), T = feelTip(e, feelOf(id)); if (!T.set) return;
  const W = (MB.data.workout || [])[0], items = W ? W.items.filter(i => i.day === MB.planDay) : []; items.forEach((i, x) => { if (i.exercise.toLowerCase() === e.name.toLowerCase()) (MB.woIn ||= {})[`${MB.planDay}:${x}`] = { ...woVals(MB.data, items, x), ...T.set }; });
  const rows = lfRowsOf(id).map(r => r.done ? r : { ...r, ...T.set }); if (rows.length) { const day = LF.day; LF.day = lfToday(); lfSetRows(id, rows); LF.day = day; } const y = scrollY; draw(); scrollTo(0, y); toast('Changed for your next sets', 'good');
}
// wiring for the plan, the log and the exercise page
function trainWire(R, onDone) {
  const again = () => { const y = scrollY; draw(); scrollTo(0, y); };
  R.querySelectorAll('[data-tw]').forEach(b => b.addEventListener('click', () => twOpen(b.dataset.tw, b.dataset.twN, onDone && (got => onDone(b, got)))));
  R.querySelectorAll('[data-fl]').forEach(b => b.addEventListener('click', async () => {
    const [id, q, v] = b.dataset.fl.split('|'), D = FEEL.draft[id] ||= {}, e = lfEx(id); D[q] = v; if (q === 'feel' && feelFor(e.name)) return again();
    const [felt, place] = (D.felt || '').split(':'), row = { e: id, d: lfToday(), feel: D.feel, felt: felt || null, place: place || null };
    R.querySelectorAll('[data-fl]').forEach(x => { x.disabled = true; });
    const { error } = await sb.rpc('member_feel_save', { p_exercise: id, p_day: row.d, p_feel: row.feel, p_felt: row.felt, p_place: row.place }).then(r => r, x => ({ error: x }));
    if (error && !offline(error)) { toast(errText(error), 'bad'); delete D[q]; return again(); }      // without internet the tip still comes; the answer is not kept
    FEEL.got = [row, ...FEEL.got.filter(f => !(f.e === id && f.d === row.d))]; delete FEEL.draft[id]; again();
  }));
  R.querySelectorAll('[data-flskip]').forEach(b => b.addEventListener('click', () => { try { sessionStorage.setItem(`gg-m-feel-${lfToday()}-${b.dataset.flskip}`, '1'); } catch (_) {} delete FEEL.draft[b.dataset.flskip]; b.closest('.fl').remove(); }));
  R.querySelectorAll('[data-flch]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.flch, f = feelOf(id); FEEL.got = FEEL.got.filter(x => x !== f); FEEL.draft[id] = {}; again(); }));
  R.querySelectorAll('[data-fluse]').forEach(b => b.addEventListener('click', () => feelUse(b.dataset.fluse)));
  R.querySelectorAll('[data-fc]').forEach(b => b.addEventListener('click', () => fcOpen(b.dataset.fc)));
}
