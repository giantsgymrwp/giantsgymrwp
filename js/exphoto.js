// Small photos of the exercises (assets/ex: <key>.webp for the exercise page, <key>-s.webp for lists). Cut-outs on the section's own colour.
// The same exercise can be written in more than one way in the library, so each photo has its names.
const EX_PHOTO = {
  'cable-fly': ['cable fly'], 'dumbbell-bench-press': ['dumbbell bench press'], 'dumbbell-curl': ['dumbbell curl'], 'dumbbell-shoulder-press': ['dumbbell shoulder press'],
  'lat-pulldown': ['lat pulldown'], 'seated-cable-row': ['seated cable row', 'seated row'], 'triceps-pushdown': ['triceps pushdown', 'tricep pushdown'], 'back-squat': ['back squat', 'barbell back squat'],
  'romanian-deadlift': ['romanian deadlift', 'barbell romanian deadlift'], 'leg-press': ['leg press'], 'lying-leg-curl': ['lying leg curl'], 'standing-calf-raise': ['standing calf raise'], 'hanging-knee-raise': ['hanging knee raise'],
};
const EX_BY = Object.fromEntries(Object.entries(EX_PHOTO).flatMap(([k, L]) => L.map(n => [n, k])));
// gents see the man, ladies the woman (files starting with l-); an exercise without a woman's photo keeps the ladies' plain look
const EX_LADY = new Set(['romanian-deadlift', 'back-squat', 'triceps-pushdown', 'seated-cable-row', 'lat-pulldown', 'dumbbell-shoulder-press', 'dumbbell-curl', 'dumbbell-bench-press',
  'lying-leg-curl', 'standing-calf-raise', 'hanging-knee-raise', 'leg-press']);
const exPhoto = (name, big) => { const k = EX_BY[String(name || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()], l = isLady(MB.data); return k && (!l || EX_LADY.has(k)) ? `assets/ex/${l ? 'l-' : ''}${k}${big ? '' : '-s'}.webp` : ''; };
const exPic = (name, video) => { const u = exPhoto(name); return u ? `<span class="lf-thumb ex-pic"><img src="${u}" alt="" width="64" height="64" loading="lazy">${video ? '<i class="ex-play" aria-hidden="true"></i>' : ''}</span>` : ''; };
