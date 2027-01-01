// Small photos of the exercises (assets/ex: <key>.webp for the exercise page, <key>-s.webp for lists). Cut-outs on the section's own colour.
// The same exercise can be written in more than one way in the library, so each photo has its names.
const EX_PHOTO = {
  'cable-fly': ['cable fly'], 'dumbbell-bench-press': ['dumbbell bench press'], 'dumbbell-curl': ['dumbbell curl'], 'dumbbell-shoulder-press': ['dumbbell shoulder press'],
  'lat-pulldown': ['lat pulldown'], 'seated-cable-row': ['seated cable row', 'seated row'], 'triceps-pushdown': ['triceps pushdown', 'tricep pushdown'], 'back-squat': ['back squat', 'barbell back squat'],
  'romanian-deadlift': ['romanian deadlift', 'barbell romanian deadlift'], 'leg-press': ['leg press'], 'lying-leg-curl': ['lying leg curl'], 'standing-calf-raise': ['standing calf raise'], 'hanging-knee-raise': ['hanging knee raise'],
  'barbell-bench-press': ['barbell bench press', 'bench press'], 'incline-dumbbell-press': ['incline dumbbell press', 'incline dumbbell bench press'], 'pec-deck': ['pec deck', 'pec deck fly'], 'one-arm-dumbbell-row': ['one arm dumbbell row', 'single arm dumbbell row'],
  'lateral-raise': ['lateral raise', 'dumbbell lateral raise'], 'hammer-curl': ['hammer curl', 'dumbbell hammer curl'], 'leg-extension': ['leg extension'], 'deadlift': ['deadlift', 'barbell deadlift'], 'hip-thrust': ['hip thrust', 'barbell hip thrust'], 'plank': ['plank', 'forearm plank'],
};
const EX_BY = Object.fromEntries(Object.entries(EX_PHOTO).flatMap(([k, L]) => L.map(n => [n, k])));
// gents see the man, ladies the woman (files starting with l-). Where only one of the two exists, it is listed here and the other section keeps the plain look.
const EX_ONLY = { man: ['cable-fly'], woman: ['barbell-bench-press', 'incline-dumbbell-press', 'pec-deck', 'one-arm-dumbbell-row', 'lateral-raise', 'hammer-curl', 'leg-extension', 'deadlift', 'hip-thrust', 'plank'] };
const exPhoto = (name, big) => { const k = EX_BY[String(name || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()], l = isLady(MB.data); return k && !EX_ONLY[l ? 'man' : 'woman'].includes(k) ? `assets/ex/${l ? 'l-' : ''}${k}${big ? '' : '-s'}.webp` : ''; };
const exPic = (name, video) => { const u = exPhoto(name); return u ? `<span class="lf-thumb ex-pic"><img src="${u}" alt="" width="64" height="64" loading="lazy">${video ? '<i class="ex-play" aria-hidden="true"></i>' : ''}</span>` : ''; };
