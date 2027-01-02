// Photos of the exercises (assets/ex: <key>.webp for the exercise page, <key>-s.webp for lists; files starting with l- show the woman).
// The key is the exercise's name in small letters with dashes, so an exercise called "Push-up" finds push-up.webp by itself.
const EX_PHOTO = new Set(`
  arm-circles assisted-pull-up back-extension back-squat backpack-row band-chest-press
  band-external-rotation band-overhead-press band-pull-apart band-row band-side-step band-squat
  barbell-bench-press barbell-curl barbell-overhead-press barbell-row battle-ropes bird-dog
  bodyweight-calf-raise bodyweight-squat box-squat-to-bench bulgarian-split-squat burpee cable-crunch
  cable-curl cable-fly cable-kickback cable-lateral-raise calf-stretch cat-camel
  chair-squat chest-supported-dumbbell-row clamshell close-grip-bench-press cross-trainer crunch
  dead-bug deadlift dips donkey-kick doorway-chest-stretch dumbbell-bench-press
  dumbbell-curl dumbbell-floor-press dumbbell-romanian-deadlift dumbbell-shoulder-press exercise-bike face-down-y-raise
  face-pull farmer-carry fire-hydrant front-squat glute-bridge goblet-squat
  hack-squat hammer-curl hamstring-stretch hanging-knee-raise heel-taps high-knees
  hip-abduction-machine hip-circles hip-flexor-stretch hip-hinge hip-thrust incline-barbell-press
  incline-dumbbell-press jumping-jacks kettlebell-swing knee-push-up lat-pulldown lateral-raise
  leg-extension leg-press lying-leg-curl lying-toe-tap mcgill-curl-up machine-chest-press machine-shoulder-press
  march-in-place one-arm-dumbbell-row overhead-triceps-extension pallof-press pec-deck pike-push-up
  plank preacher-curl pull-up push-up rear-delt-fly reverse-lunge
  romanian-deadlift rowing-machine seated-cable-row seated-calf-raise seated-leg-curl shadow-boxing
  side-lying-leg-raise side-plank single-leg-glute-bridge skater-step skull-crusher slow-mountain-climber
  split-squat squat-jump stair-climber standing-calf-raise standing-cross-crunch standing-dumbbell-press
  standing-knee-drive step-jack step-up straight-arm-pulldown straight-leg-raise superman-hold
  t-bar-row table-push-up terminal-knee-extension thoracic-rotation treadmill-run treadmill-walk-incline
  triceps-pushdown upright-row walking-lunge wall-push-up wall-sit wall-slide
`.trim().split(/\s+/));
// other names for the same exercise
const EX_ALIAS = { 'seated-row': 'seated-cable-row', 'tricep-pushdown': 'triceps-pushdown', 'barbell-back-squat': 'back-squat', 'barbell-romanian-deadlift': 'romanian-deadlift', 'bench-press': 'barbell-bench-press', 'incline-dumbbell-bench-press': 'incline-dumbbell-press',
  'pec-deck-fly': 'pec-deck', 'single-arm-dumbbell-row': 'one-arm-dumbbell-row', 'dumbbell-lateral-raise': 'lateral-raise', 'dumbbell-hammer-curl': 'hammer-curl', 'barbell-deadlift': 'deadlift', 'barbell-hip-thrust': 'hip-thrust', 'forearm-plank': 'plank' };
// gents see the man, ladies the woman. An exercise with only one of the two keeps the plain look in the other section: name it here.
const EX_ONLY = { man: [], woman: [] };
const exPhoto = (name, big) => { const s = String(name || '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''), k = EX_ALIAS[s] || s, l = isLady(MB.data); return EX_PHOTO.has(k) && !EX_ONLY[l ? 'man' : 'woman'].includes(k) ? `assets/ex/${l ? 'l-' : ''}${k}${big ? '' : '-s'}.webp` : ''; };
const exPic = (name, video) => { const u = exPhoto(name); return u ? `<span class="lf-thumb ex-pic"><img src="${u}" alt="" width="64" height="64" loading="lazy">${video ? '<i class="ex-play" aria-hidden="true"></i>' : ''}</span>` : ''; };
// Exercises with two positions (<key>-1.webp start, <key>-2.webp finish, same frame): the exercise page switches between them. Tap to stop or start.
const EX_MOVE = { man: 'arm-circles assisted-pull-up back-extension back-squat backpack-row band-chest-press band-external-rotation band-overhead-press band-pull-apart band-row band-side-step band-squat barbell-bench-press barbell-curl barbell-overhead-press barbell-row bird-dog bodyweight-calf-raise bodyweight-squat box-squat-to-bench bulgarian-split-squat burpee cable-crunch cable-curl cable-fly cable-kickback cable-lateral-raise cat-camel chair-squat chest-supported-dumbbell-row clamshell close-grip-bench-press crunch dead-bug deadlift dips donkey-kick dumbbell-bench-press dumbbell-curl dumbbell-floor-press dumbbell-romanian-deadlift dumbbell-shoulder-press face-down-y-raise face-pull fire-hydrant front-squat glute-bridge goblet-squat hack-squat hammer-curl hanging-knee-raise heel-taps high-knees hip-abduction-machine hip-circles hip-hinge hip-thrust incline-barbell-press incline-dumbbell-press jumping-jacks knee-push-up lat-pulldown lateral-raise leg-extension leg-press lying-leg-curl lying-toe-tap machine-chest-press machine-shoulder-press march-in-place mcgill-curl-up one-arm-dumbbell-row overhead-triceps-extension pec-deck pike-push-up preacher-curl pull-up push-up rear-delt-fly reverse-lunge romanian-deadlift seated-cable-row seated-calf-raise seated-leg-curl shadow-boxing side-lying-leg-raise single-leg-glute-bridge skater-step skull-crusher slow-mountain-climber split-squat squat-jump standing-calf-raise standing-cross-crunch standing-dumbbell-press standing-knee-drive step-jack step-up straight-arm-pulldown straight-leg-raise superman-hold t-bar-row table-push-up terminal-knee-extension thoracic-rotation triceps-pushdown upright-row walking-lunge wall-push-up wall-slide'.split(' '),
  woman: 'arm-circles assisted-pull-up back-squat backpack-row band-chest-press band-external-rotation band-overhead-press band-pull-apart band-row band-side-step band-squat barbell-bench-press barbell-curl barbell-overhead-press bird-dog bodyweight-calf-raise bodyweight-squat box-squat-to-bench bulgarian-split-squat burpee cable-curl cable-fly cable-lateral-raise cat-camel chair-squat clamshell close-grip-bench-press crunch dead-bug deadlift dips donkey-kick dumbbell-bench-press dumbbell-curl dumbbell-floor-press dumbbell-shoulder-press face-down-y-raise face-pull fire-hydrant glute-bridge goblet-squat hammer-curl heel-taps high-knees hip-circles hip-hinge hip-thrust incline-barbell-press incline-dumbbell-press jumping-jacks knee-push-up lat-pulldown lateral-raise leg-extension leg-press lying-leg-curl lying-toe-tap machine-chest-press machine-shoulder-press march-in-place mcgill-curl-up one-arm-dumbbell-row overhead-triceps-extension pec-deck pike-push-up preacher-curl pull-up push-up rear-delt-fly reverse-lunge romanian-deadlift seated-cable-row shadow-boxing side-lying-leg-raise single-leg-glute-bridge skater-step skull-crusher slow-mountain-climber split-squat squat-jump standing-cross-crunch standing-dumbbell-press standing-knee-drive step-jack step-up straight-leg-raise superman-hold table-push-up terminal-knee-extension thoracic-rotation triceps-pushdown upright-row walking-lunge wall-push-up wall-slide'.split(' ') };
// pictures where a head or foot would be behind the number or the pause sign: shown a little lower
const EX_LOW = { man: 'band-row barbell-bench-press cable-fly cable-kickback cable-lateral-raise donkey-kick face-pull hack-squat heel-taps incline-barbell-press lying-leg-curl single-leg-glute-bridge skull-crusher slow-mountain-climber wall-push-up'.split(' '), woman: 'band-row barbell-bench-press cable-fly cable-lateral-raise donkey-kick face-pull fire-hydrant heel-taps knee-push-up leg-press single-leg-glute-bridge skull-crusher slow-mountain-climber wall-push-up'.split(' ') };
const exBig = name => { const u = exPhoto(name, 1); if(!u) return ''; const l = isLady(MB.data), k = u.replace(/^.*\/(l-)?|\.webp$/g, '');
  if(!EX_MOVE[l ? 'woman' : 'man'].includes(k)) return `<div class="ex-big"><img src="${u}" alt=""></div>`;
  const f = n => `<span class="ex-pos p${n}"><img src="${u.replace('.webp', `-${n}.webp`)}" alt="" onerror="this.closest('.ex-big').classList.add('one')"><b>${n}</b></span>`;
  return `<button type="button" class="ex-big ex-move ex-k-${k}${EX_LOW[l ? 'woman' : 'man'].includes(k) ? ' low' : ''}" aria-label="Start and finish position. Tap to stop or start." onclick="exStop(this)"><span class="ex-two">${f(1)}${f(2)}</span><i class="ex-pp" aria-hidden="true"></i></button>`; };
// stopping always lands on a clear picture, never half way through the change
const exStop = el => { const on = el.classList.toggle('stop'), a = [...el.querySelectorAll('.ex-pos')].map(x => x.getAnimations?.()[0]).filter(Boolean);
  if(on && a.length === 2){ const t = (Number(a[0].currentTime) || 0) % 3000, two = t > 1390 && t < 2890; a.forEach(x => { x.currentTime = two ? 2100 : 600; }); } };
