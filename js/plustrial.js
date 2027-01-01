// Members app: what is behind each Giants Plus lock, shown with an example (My plan, Log, Bests, Diet plan, Food diary),
// and the 7-day free trial of the workout log (110_plus_trial_and_accounts.sql). Used by member.js, lifts.js and ladies.js.
const plTrial = D => (!SELF && !isOnl(D) && D?.plus?.trial) || {};
const plTrialOn = D => !!plTrial(D).on;
const TR = { recap: undefined, loading: false };
const trDate = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const trLeft = n => n > 1 ? `${n} days left` : n === 1 ? 'Ends tomorrow' : 'Last day';

/* ---------------- what a locked part looks like inside ---------------- */
function lockedLook(D, k) {
  const men = !isLady(D), p = D.plus, sub = k === 'lifts' ? (MB.sub === 'bests' ? 'bests' : 'log') : k;
  const tick = ic(LL_TICK), bars = a => `<span class="ll-bars">${a.map(h => `<i style="height:${h}%"></i>`).join('')}</span>`;
  const row = (i, b, s, e = '', ok) => `<div class="tz-r"><i class="${ok ? 'ok' : ''}">${ok ? tick : i}</i><span><b>${b}</b><small>${s}</small></span><em>${e}</em></div>`;
  const goal = (n, v, w) => `<div class="tz-g"><span><b>${n}</b><small>${v}</small></span><i><u style="width:${w}%"></u></i></div>`;
  const lift = (n, s, v, a) => `<div class="tz-r"><span><b>${n}</b><small>Started at ${s}</small></span><em class="v">${v}</em>${bars(a)}</div>`;
  const nums = a => `<div class="tz-st">${a.map(([x, y]) => `<span><b>${x}</b>${y}</span>`).join('')}</div>`;
  const head = (h, s) => `<span class="tz-h">${h}</span>${s ? `<span class="tz-s">${s}</span>` : ''}`;
  const sets = (name, was, best, rows) => `${head(name, `Last time ${was}`)}<div class="tz-set"><small>Set</small><small>kg</small><small>Reps</small><small></small></div>${rows.map(([a, b, d], i) => `<div class="tz-set"><small>${i + 1}</small><span>${a}</span><span>${b}</span><i class="${d ? '' : 'no'}">${d ? tick : ''}</i></div>`).join('')}<div class="tz-pr"><b>New best!</b> ${best}, was ${was}</div>`;
  const X = {
    workout: ['A plan made for you', 'Your trainer writes it. A doctor from our clinic checks it before you get it.', () => men
      ? `${head('Build muscle', '4 days a week, 8 weeks')}<div class="tz-seg"><span>Push</span><span class="on">Pull</span><span>Legs</span><span>Upper</span></div><p class="tz-care">Take care: stiff shoulder. Pull the bar to your chest, never behind the neck.</p>${row(1, 'Deadlift', '4 sets, 5 reps, rest 3 min')}${row(2, 'Lat pulldown', '3 sets, 10 to 12 reps, rest 90 s')}${row(3, 'Seated row', '3 sets, 10 reps, rest 90 s')}`
      : `${head('Strong and toned', '3 days a week, 8 weeks')}<div class="tz-seg"><span class="on">Legs</span><span>Upper</span><span>Full body</span></div><p class="tz-care">Take care: knee pain. Use the chair squat first.</p>${row(1, 'Chair squat', '3 sets, 10 reps, rest 90 s')}${row(2, 'Hip thrust', '3 sets, 12 reps, rest 90 s')}${row(3, 'Lat pulldown', '3 sets, 12 reps, rest 60 s')}`],
    log: ['Write down every set', 'Next time, your last weights are already filled in. The rest timer starts by itself.', () => men
      ? sets('Deadlift', '135 kg', '140 kg', [[120, 8, 1], [130, 6, 1], [140, 5, 1], [140, 5, 0]]) : sets('Hip thrust', '35 kg', '40 kg', [[30, 12, 1], [35, 10, 1], [40, 10, 1], [40, 10, 0]])],
    bests: ['See your lifts go up', 'Your best for every exercise, and how far you have come.', () => men
      ? `${head('My bests')}${nums([[12, 'workouts'], [148, 'sets'], [9, 'new bests']])}${lift('Deadlift', '120 kg', '140 kg', [55, 70, 85, 100])}${lift('Bench press', '70 kg', '80 kg', [70, 80, 90, 100])}${lift('Squat', '90 kg', '110 kg', [50, 70, 80, 100])}${lift('Seated row', 'plate 7', 'Plate 9', [60, 80, 80, 100])}`
      : `${head('My bests')}${nums([[10, 'workouts'], [96, 'sets'], [6, 'new bests']])}${lift('Hip thrust', '20 kg', '40 kg', [50, 65, 80, 100])}${lift('Goblet squat', '8 kg', '14 kg', [55, 70, 85, 100])}${lift('Lat pulldown', 'plate 3', 'Plate 5', [60, 80, 80, 100])}${lift('Dumbbell press', '4 kg', '7.5 kg', [50, 70, 85, 100])}`],
    diet: ['Know what to eat today', 'A diet plan made for you with food from your own kitchen, checked by a doctor.', () => men
      ? `${head('2,300 calories a day', '150 g protein, to build muscle')}${row('', 'Breakfast', '3 eggs, 2 roti, tea', '550 kcal', 1)}${row('', 'Lunch', 'Chicken salan, 2 roti, salad', '650 kcal', 1)}${row(3, 'Snack', 'Banana milkshake, nuts', '400 kcal')}${row(4, 'Dinner', 'Grilled chicken, daal, rice', '700 kcal')}`
      : `${head('1,800 calories a day', '100 g protein, balanced meals')}${row('', 'Breakfast', '2 eggs, 1 roti, tea', '400 kcal', 1)}${row('', 'Lunch', 'Chicken, daal, 1 roti, salad', '550 kcal', 1)}${row(3, 'Snack', 'Fruit chaat, yoghurt', '250 kcal')}${row(4, 'Dinner', 'Fish, rice, vegetables', '600 kcal')}`],
    nutrition: ['See what is in your food', 'Pakistani food is already in the list. Pick it, and the app counts it for you.', () => `${head('Today')}${men
      ? `${goal('Protein', '142 of 160 g', 89)}${goal('Calories', '1,940 of 2,300', 84)}${goal('Water', '8 of 10 glasses', 80)}${row('+', 'Chicken biryani', '1 plate', 'Added')}${row('+', 'Boiled eggs', '3 eggs', 'Added')}${row('+', 'Daal chana', '1 cup', 'Added')}`
      : `${goal('Protein', '78 of 100 g', 78)}${goal('Calories', '1,420 of 1,800', 79)}${goal('Water', '6 of 8 glasses', 75)}${row('+', 'Chicken karahi', '1 cup', 'Added')}${row('+', 'Roti', '1 medium', 'Added')}${row('+', 'Dahi', '1 cup', 'Added')}`}`],
  }[sub];
  if (!X) return '';
  const t = plTrial(D), price = Number(p.price), can = k === 'lifts' && t.can && !plusWaiting(D);
  const buy = plusWaiting(D) ? '<p class="ll-wait">✓ Request sent. Reception will confirm it.</p>'
    : `${price ? `<span><b>${money(price)}</b>a month</span>` : ''}<button type="button" class="${can ? 'll-try' : 'll-go'}" data-plus-get="${k}">Get ${esc(plusName(D))}</button>`;
  return `<section class="tz ${men ? 'll-men' : ''}" aria-label="${esc(X[0])}"><h2>${X[0]}</h2><p>${X[1]}</p>
    <div class="tz-box ${sub}" role="img" aria-label="Example"><em class="tz-tag">Example</em>${X[2]()}</div>
    ${k === 'workout' || k === 'diet' ? `<p class="tz-clinic"><img src="assets/clinic-logo-on-dark.png" alt="${CLINIC.name}" width="900" height="378"><span>Checked by<b>${CLINIC.doctor}</b></span></p>` : ''}${can ? trStartHTML() : ''}<div class="tz-buy">${buy}</div></section>`;
}
const trStartHTML = () => '<button type="button" class="ll-go" data-trial-start>Log my lifts free for 7 days</button><p class="ll-note">No payment now. It stops by itself after 7 days.</p>';

/* ---------------- the trial ---------------- */
// above the log and the bests while it runs
function trStripHTML(D) {
  const t = plTrial(D); if (!t.on) return '';
  return `<div class="tr-strip ${isLady(D) ? '' : 'll-men'}"><span><b>Free trial: ${trLeft(t.left).replace(/^E/, 'e').replace(/^L/, 'l')}</b><small>Until ${trDate(t.ends)}. What you log stays saved.</small></span><span class="tr-days" aria-hidden="true">${Array.from({ length: 7 }, (_, i) => `<i class="${i < 7 - t.left ? 'on' : ''}"></i>`).join('')}</span></div>`;
}
// "look what you did": from the day before it ends, until a month after
const trShowsRecap = D => { const t = plTrial(D); return !!(t.on && t.left <= 1) || !!(t.ended && (new Date((D.member.today || isoLocal(Date.now())) + 'T00:00:00') - new Date(t.ends + 'T00:00:00')) / 864e5 <= 30); };
function trRecapHTML(D) {
  if (!trShowsRecap(D) || plusBlocked(D)) return '';
  if (TR.recap === undefined) { trLoad(); return ''; }
  const r = TR.recap, t = plTrial(D), p = D.plus; if (!r || !r.sets) return '';
  const n = (x, one, many) => `<span><b>${x}</b>${x === 1 ? one : many}</span>`, mx = a => Math.max(...a) || 1;
  const price = Number(p.price), save = price ? price * 3 - plusCost(p, 3) : 0;
  return `<section class="ll-plus tr-card ${isLady(D) ? '' : 'll-men'}" aria-label="Your free trial"><div class="tr-own">${ladyWord(D, '')}<span class="tr-tag">${t.on ? trLeft(t.left) : 'Your free week has ended'}</span>
      <h3>${t.on ? 'Look what you did this week' : 'Your lifts are saved'}</h3>
      <div class="tr-stats">${n(r.workouts, 'workout', 'workouts')}${n(r.sets, 'set', 'sets')}${n(r.bests, 'new best', 'new bests')}</div>
      <div class="tr-rows">${r.rows.map(x => { const a = [...x.tops].reverse(); return `<div class="tr-row"><span><b>${esc(x.name)}</b><small>${Number(x.best) > Number(x.first) ? `Started at ${lfBestText(x.load, x.first).replace(/^P/, 'p')}` : a.length > 1 ? `${a.length} workouts` : 'First time'}</small></span><em>${lfBestText(x.load, x.best)}</em><span class="ll-bars" aria-hidden="true">${a.map(v => `<i style="height:${Math.max(12, v / mx(a) * 100).toFixed(0)}%"></i>`).join('')}</span></div>`; }).join('')}</div></div>
    <div class="ll-plus-in">${price ? `<p class="ll-price"><b>${money(price)}</b><span>a month</span><small>about Rs ${ladyPerDay(p)} a day</small></p>` : ''}
      ${plusWaiting(D) ? '<p class="ll-wait">✓ Request sent. Reception will confirm it.</p>' : `<button type="button" class="ll-go" data-plus-get="lifts">Keep my progress</button>${save > 0 ? `<p class="ll-note">Or ${money(plusCost(p, 3))} for 3 months. Save ${money(save)}.</p>` : ''}`}
      ${t.on ? '<button type="button" class="ll-try" data-plus-go="lifts">Open my log</button>' : MB.tab === 'home' ? '<button type="button" class="ll-more" data-page="plus">See what’s inside</button>' : ''}</div></section>`;
}
async function trLoad() {
  if (TR.loading) return; TR.loading = true;
  const { data, error } = await sb.rpc('member_trial_recap').then(x => x, e => ({ error: e }));
  TR.loading = false; TR.recap = error ? null : data;
  if (MB.tab === 'home' || MB.tab === 'training') draw();
}
function wireTrial(D) {
  root().querySelectorAll('[data-trial-start]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); busy(b, 'Starting…', async () => {
    const { data, error } = await sb.rpc('member_trial_start');
    if (error) return toast(errText(error), 'bad');
    MB.data.plus.trial = data; LF.data = null; TR.recap = undefined; MB.sub = 'log';
    toast(`Your free trial is on until ${trDate(data.ends)}`, 'good'); MB.tab === 'training' ? draw() : go('training');
  }); }));
}
