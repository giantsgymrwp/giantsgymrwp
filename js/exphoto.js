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
  leg-extension leg-press lying-leg-curl lying-toe-tap machine-chest-press machine-shoulder-press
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
const EX_ONLY = { man: [], woman: ['hip-abduction-machine', 't-bar-row'] };
const exPhoto = (name, big) => { const s = String(name || '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''), k = EX_ALIAS[s] || s, l = isLady(MB.data); return EX_PHOTO.has(k) && !EX_ONLY[l ? 'man' : 'woman'].includes(k) ? `assets/ex/${l ? 'l-' : ''}${k}${big ? '' : '-s'}.webp` : ''; };
const exPic = (name, video) => { const u = exPhoto(name); return u ? `<span class="lf-thumb ex-pic"><img src="${u}" alt="" width="64" height="64" loading="lazy">${video ? '<i class="ex-play" aria-hidden="true"></i>' : ''}</span>` : ''; };
