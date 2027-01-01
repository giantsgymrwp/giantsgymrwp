// Members app: the look for the ladies' section (css/ladies.css). Switched on by the member's section, so the
// gents' app never changes. It starts light; each lady can choose dark with the button at the top.
const isLady = D => !SELF && D?.member?.section === 'ladies';
const ladyOn = () => document.documentElement.classList.contains('lady');
function ladyLook(on) {
  const h = document.documentElement, was = ladyOn();
  try { on ? localStorage.setItem('gg-m-look', 'ladies') : localStorage.removeItem('gg-m-look'); } catch (_) {}
  h.classList.toggle('lady', on);
  if (on && !$('lady-font')) {
    const l = document.createElement('link'); l.id = 'lady-font'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Gabarito:wght@600;700;800&display=swap'; document.head.appendChild(l);
  }
  if (on === was) return;
  let t = null; try { t = localStorage.getItem('gg-member-theme'); } catch (_) {}
  setMbTheme(t || (on ? 'light' : 'dark'), true);
}

const ladyHeadHTML = D => `<header class="mb-top ll-top"><div class="ll-hi"><span>Assalam-o-Alaikum</span><h1>${esc(first(D.member.name))}</h1></div>${bellHTML()}${themeBtnHTML()}</header>`;

function ladyHomeHTML(D, x) {
  const W = !D.workout_locked && (D.workout || [])[0], promo = !isOnl(D) && ladyPromo(D);
  return `<div data-install-slot="banner"></div>
    ${isOnl(D) ? '' : openNow(D).replace('Open now, until', 'Ladies’ timing now, until')}
    ${W ? todayHTML(D) : `<div class="ll-first">${hwTeaserHTML(D)}</div>`}
    ${passHTML(D)}
    ${x.notes}
    ${isOnl(D) ? '' : brandsHTML(D)}
    ${noteAskHTML()}
    ${x.reply}
    ${ladyTrainerHTML(D)}
    ${W ? hwTeaserHTML(D) : todayHTML(D)}
    ${actionsHTML(D, promo ? [D.plus.videos && 'videos', D.plus.nutrition && 'food'] : [])}
    ${isOnl(D) ? brandsHTML(D) : weekHTML(D)}
    <div class="ll-priv">${ic('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')}<span>Your health details and food diary are seen only by your trainer and the gym’s management, not by reception.</span></div>`;
}
// her trainer, one tap away
function ladyTrainerHTML(D) {
  const n = D.member.trainer; if (!n || !coachOn(D) || plusLocked(D, 'coach') || !hasAnyPlan(D)) return '';
  return `<section class="ll-coach"><i aria-hidden="true">${esc(first(n).slice(0, 1).toUpperCase())}</i><div><b>${esc(first(n))}, your trainer</b><span>Ask about your plan or a pain</span></div><button type="button" data-page="chat">Message</button></section>`;
}

// Giants Plus for members who have not paid for it (ladies and gents, each in their own look): a card on Home that shows the app on a phone, and a full page that
// shows what is inside before the payment form. The samples only show what the gym has switched on in Giants Plus.
const ladyPromo = D => { const p = D.plus; return !!p && !plusBlocked(D) && plusKeys(p).length > 0 && !(p.on && p.paid_until); };
const LL_TICK = '<path d="m5 12.5 4.5 4.5L19 7.5"/>', LL_PLAY = '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>';
const llMen = () => !isLady(MB.data);      // the gents' version sells strength: best lifts, protein, videos
const ladyPlusLine = p => llMen() && p.lifts ? 'Get stronger and see the proof' : (p.diet || p.nutrition) && p.coach ? 'Your workouts, meals and trainer in one app' : 'Get more from every workout';
const ladyPerDay = p => Math.round(Number(p.price) / 30);
const ladyWord = (D, chip) => { const w = plusName(D).split(' '), big = w.pop(); return `<p class="ll-word"><span>${esc(w.join(' '))}</span><b>${esc(big.replace(/^plus$/i, 'PLUS'))}<i aria-hidden="true">+</i></b>${chip ? `<em class="${D.plus.on ? '' : 'q'}">${chip}</em>` : ''}</p>`; };
const ladyPlusChip = D => { const p = D.plus; return p.on ? 'Free for now' : plusWaiting(D) ? 'Request sent' : plTrialOn(D) ? trLeft(plTrial(D).left) : p.last_until ? `Ended ${dayFmt(p.last_until)}` : ''; };
const ladyFreeNote = p => p.free_until ? `<p class="ll-cost">${Number(p.price) ? `<b>${money(p.price)}</b> a month, ` : ''}<strong>free until ${dayFmt(p.free_until)}</strong></p>` : '';
// the free 15-minute home workout: shown only when one is approved and open to her
const ladyFreeWorkout = () => (HW.data?.programs || []).find(x => x.free && x.open && x.audience === 'ladies') || (HW.data?.programs || []).find(x => x.free && x.open);
const ladyTryHTML = (D, words) => D.plus.on || !hwOn(D) ? '' : `<button type="button" class="ll-try" data-ll-try ${ladyFreeWorkout() ? '' : 'hidden'}>${words}</button>`;

const LL_BARS = `<span class="ll-bars">${[44, 50, 58, 66, 80, 100].map(h => `<i style="height:${h}%"></i>`).join('')}</span>`;
const LL_CUP = '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5c0 3 1.5 4.5 3.8 4.8M16 6h3.5c0 3-1.5 4.5-3.8 4.8M12 13v4M8.5 20h7M10 17h4"/>';
const ladyVideo = () => `assets/plus-video${llMen() ? '-men' : ''}.jpg`;
function menPhoneHTML(p) {
  return `<div class="ll-phone" aria-hidden="true"><div class="ll-scr">
      <div class="ll-scr-h"><span><small>My best lifts</small><b>Deadlift</b></span></div>
      <div class="ll-lift"><b>140<i>kg</i></b><small>Started at 120 kg</small>${LL_BARS}</div><div class="ll-blank"></div></div></div>
    <div class="ll-say" aria-hidden="true"><i>${ic(LL_CUP)}</i><span><b>New best!</b>Deadlift 140&nbsp;kg</span></div>
    ${p.nutrition ? `<div class="ll-ate" aria-hidden="true"><i>${ic(LL_TICK)}</i>Protein 142 g</div>` : ''}`;
}
function ladyPhoneHTML(p) {
  if (llMen() && p.lifts) return menPhoneHTML(p);
  return `<div class="ll-phone" aria-hidden="true"><div class="ll-scr">
      <div class="ll-scr-h"><span><small>Today</small><b>${llMen() ? 'Pull day' : 'Leg day'}</b></span><span class="ll-ring"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="25"/><circle cx="30" cy="30" r="25" class="v"/></svg><b>3/5</b></span></div>
      ${p.videos ? `<div class="ll-vid"><img src="${ladyVideo()}" alt=""><i>${ic(LL_PLAY)}</i></div>` : `<div class="ll-rows">${(llMen() ? ['Deadlift', 'Lat pulldown', 'Seated row'] : ['Chair squat', 'Hip thrust', 'Lunges']).map(x => `<span>${x}</span>`).join('')}</div>`}
      <div class="ll-blank"></div></div></div>
    ${p.coach ? `<div class="ll-say" aria-hidden="true"><i>${ic('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>')}</i><span>Well done! Add 2&nbsp;kg next time.</span></div>` : ''}
    ${p.diet || p.nutrition ? `<div class="ll-ate" aria-hidden="true"><i>${ic(LL_TICK)}</i>Lunch eaten</div>` : ''}`;
}
function ladyPlusHTML(D) {
  const p = D.plus, keys = plusKeys(p), waiting = !p.on && plusWaiting(D), W = !D.workout_locked && (D.workout || [])[0];
  const quick = [...(llMen() ? ['lifts'] : []), 'home', 'diet', 'nutrition', 'videos', 'workout', 'coach', 'lifts', 'consult', 'desk'].filter((k, i, a) => keys.includes(k) && a.indexOf(k) === i).slice(0, 4);
  const pop = !MB.llPop; MB.llPop = true;       // the message and the tick pop in once per visit
  const t = plTrial(D), can = t.can && !waiting;      // the 7-day free trial of the workout log (js/plustrial.js)
  const inside = can ? `${trStartHTML()}<button type="button" class="ll-try" data-page="plus">See what’s inside</button>` : t.on ? '<button type="button" class="ll-go" data-plus-go="lifts">Open my log</button><button type="button" class="ll-try" data-page="plus">See what’s inside</button>' : '<button type="button" class="ll-go" data-page="plus">See what’s inside</button>';
  return `<section class="ll-plus ${pop ? 'pop' : ''} ${llMen() ? 'll-men' : ''}" aria-label="${esc(plusName(D))}">
    <div class="ll-plus-top">${ladyPhoneHTML(p)}${ladyWord(D, ladyPlusChip(D))}<p class="ll-line">${ladyPlusLine(p)}</p></div>
    <div class="ll-plus-in">${p.on ? ladyFreeNote(p) : Number(p.price) ? `<p class="ll-price"><b>${money(p.price)}</b><span>a month</span><small>about Rs ${ladyPerDay(p)} a day</small></p>` : ''}
      ${waiting ? '<p class="ll-wait">✓ Request sent. Reception will confirm it.</p>' : ''}
      ${p.on && (W || keys.includes('home')) ? `<button type="button" class="ll-go" id="ll-plan">${W ? 'Open my plan' : 'Start my plan'}</button>
        <div class="ll-quick">${quick.map(k => `<button type="button" data-plus-go="${k}"><span>${ic(PLUS_IC[k])}</span>${PLUS_ITEMS[k][1]}</button>`).join('')}</div>
        <button type="button" class="ll-more" data-page="plus">See what’s inside</button>` : inside}
      ${can || t.on ? '' : ladyTryHTML(D, 'Try a free 15-minute workout')}</div>
  </section>`;
}

// what no ordinary gym has: our own clinic and its doctor behind the plans
function llClinicHTML(p) {
  const plans = [p.workout && 'workout', p.diet && 'diet'].filter(Boolean).join(' and '); if (!plans && !p.consult) return '';
  const pic = (d, t) => `<li>${ic(d)}<b>${t}</b></li>`;
  return `<section class="ll-clinic" aria-label="${CLINIC.name}"><div class="ll-clinic-h">${clinicLogoAnim('wait')}<h2>A doctor behind your training</h2><p>${plans ? `Your ${plans} plan${p.workout && p.diet ? 's are' : ' is'} checked by our clinic’s doctor before you get ${p.workout && p.diet ? 'them' : 'it'}.` : 'Our clinic’s doctor answers your questions in the app.'}</p></div>
    <ul>${plans ? pic('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 13l2.2 2.2 4.3-4.2"/>', 'Plans checked') : ''}${plans ? pic('<path d="M12 21s-7-4.4-9.3-9A5.5 5.5 0 0 1 12 6.3 5.5 5.5 0 0 1 21.3 12C19 16.6 12 21 12 21z"/><path d="M8 12h2l1.5-3 2 6 1.5-3h2"/>', 'Injuries considered') : ''}${p.consult ? pic('<path d="M21 12a8 8 0 0 1-8 8H4l2-3.2A8 8 0 1 1 21 12z"/><path d="M13 8.5v7M9.5 12h7"/>', 'Ask the doctor') : ''}</ul>
    <div class="ll-clinic-d"><h3><i></i>${CLINIC.doctor}</h3><p>${CLINIC.creds.map(c => `<span>${c}</span>`).join('')}</p></div></section>`;
}

/* the Giants Plus page */
function ladyPlusPage(D) {
  const p = D.plus, keys = plusKeys(p), waiting = !p.on && plusWaiting(D), price = Number(p.price) || 0, W = !D.workout_locked && (D.workout || [])[0];
  const meal = (n, f, on) => `<span class="ll-meal"><i class="${on ? 'on' : ''}">${on ? ic(LL_TICK) : ''}</i><span><b>${n}</b><small>${f}</small></span></span>`;
  const men = llMen(), goal = (n, v, of, w) => `<span class="ll-goal"><span><b>${n}</b><small>${v} of ${of}</small></span><i><u style="width:${w}%"></u></i></span>`;
  const T = [
    ...(men ? [
      ['lifts', 'Watch your lifts go up', 'Log your sets in the gym. The app keeps your best and tells you when you beat it.', `<span class="ll-lift"><small>Deadlift</small><b>140<i>kg</i></b>${LL_BARS}</span>`],
      ['nutrition', 'Hit your protein every day', 'Log your food, desi meals included, and see your protein and calories add up.', `<span class="ll-goals">${goal('Protein', '142 g', '160 g', 89)}${goal('Calories', '2,350', '2,600', 90)}${goal('Water', '8 glasses', '10', 80)}</span>`]] : []),
    ['videos', 'See exercises done right', 'Clear videos with the setup, the tempo and the common mistakes.', `<img src="${ladyVideo()}" alt=""><i class="ll-pl">${ic(LL_PLAY)}</i>`],
    [p.diet ? 'diet' : men ? '' : 'nutrition', p.diet ? 'Know what to eat today' : 'Keep a simple food diary', p.diet ? 'A diet plan made for you. Tick each meal as you eat it.' : 'Write down your meals and see your calories and protein.', `<span class="ll-meals">${meal('Breakfast', '2 eggs, 1 roti, tea', 1)}${meal('Lunch', 'Chicken, daal, salad', 1)}${meal('Dinner', 'Fish, rice, vegetables', 0)}</span>`],
    ['home', 'Train at home, guided', 'The app times every exercise. No machines needed.', `<span class="ll-timer"><span class="ll-ring big"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="25"/><circle cx="30" cy="30" r="25" class="v"/></svg><b>28</b></span><span><b>${men ? 'Push-ups' : 'Chair squat'}</b><small>Round 2 of 3</small><small>Next: ${men ? 'split squat' : 'glute bridge'}</small></span></span>`],
    ['coach', 'Ask your trainer any time', 'Write from home and get the answer in the app.', `<span class="ll-chat"><span class="me">${men ? 'My back feels tight after deadlifts. What should I do?' : 'My knee hurts a little in squats. What should I do?'}</span><span>${men ? 'Rest it, and see me before your next set.' : 'Use the chair squat this week, and go only halfway down.'}</span></span>`],
  ].filter(t => keys.includes(t[0]));
  const shown = T.map(t => t[0]), more = keys.filter(k => !shown.includes(k));
  const save = price * 3 - plusCost(p, 3);
  const plan = (m, sub) => `<label class="ll-pl-row"><input type="radio" name="ll-months" value="${m}" ${m === 1 ? 'checked' : ''}><i></i><span><b>${m} month${m === 1 ? '' : 's'}</b><small>${sub}</small></span><em>${money(plusCost(p, m))}</em></label>`;
  return `<div class="ll-pp ${men ? 'll-men' : ''}">
    <div class="ll-pp-top">${ladyWord(D, ladyPlusChip(D))}<div class="ll-shot"><span>${men ? '<img src="assets/men-plus.webp" width="1040" height="938" alt="">' : '<img src="assets/ladies-plus.webp" width="1000" height="1081" alt="">'}</span><p>${ladyPlusLine(p)}</p></div></div>
    ${p.on ? ladyFreeNote(p) : ''}
    ${T.length ? `<h2>Look inside</h2><div class="ll-look" tabindex="0" role="group" aria-label="Look inside">${T.map(([k, t, s, x]) => `<button type="button" class="ll-tile" ${p.on ? `data-plus-go="${k}"` : 'data-ll-plans'}><span class="ll-tile-x" aria-hidden="true">${x}</span><b>${t}</b><small>${s}</small></button>`).join('')}</div>${men ? '<p class="ll-eg">The numbers, meals and messages here are examples.</p>' : p.diet || p.nutrition || p.coach ? '<p class="ll-eg">The meals and messages here are examples.</p>' : ''}` : ''}
    ${plTrial(D).can && !waiting ? trStartHTML().replace('ll-go', 'll-try') : ladyTryHTML(D, 'Try a free 15-minute workout')}
    ${llClinicHTML(p)}
    ${more.length ? `<h2>${T.length ? 'You also get' : 'What you get'}</h2><ul class="ll-also">${more.map(k => `<li><i>${ic(PLUS_IC[k])}</i><span><b>${PLUS_ITEMS[k][1]}</b><small>${PLUS_ITEMS[k][2]}</small></span></li>`).join('')}</ul>` : ''}
    ${!p.on && !waiting && price ? `<h2 id="ll-plans">Choose your plan</h2><div class="ll-plans" role="radiogroup" aria-labelledby="ll-plans">${plan(1, `about Rs ${ladyPerDay(p)} a day`)}${plan(3, save ? `<strong>Save ${money(save)}</strong>` : 'one payment')}</div>` : ''}
    <div class="ll-bar">${waiting ? '<p class="ll-wait">✓ Request sent. Reception will confirm it.</p>'
      : p.on ? `<button type="button" class="ll-go" id="ll-plan">${W ? 'Open my plan' : 'Start training'}</button>`
      : `<button type="button" class="ll-go" id="ll-get">Get ${esc(plusName(D))}</button>`}</div>
  </div>`;
}
function wireLadyPlus(D) {
  const r = root(), calm = reduceMotion() ? 'auto' : 'smooth';
  // a tap anywhere on the Home card opens the Giants Plus page; its other buttons keep their own job
  r.querySelector('.ll-plus')?.addEventListener('click', e => { if (!e.target.closest('button, a')) openPage('plus'); });
  $('ll-get')?.addEventListener('click', () => plusSheet(D, '', Number(r.querySelector('[name="ll-months"]:checked')?.value) || 1));
  r.querySelectorAll('[data-ll-plans]').forEach(b => b.addEventListener('click', () => { const h = $('ll-plans'); h ? h.scrollIntoView({ block: 'center', behavior: calm }) : $('ll-get')?.click(); }));
  const tries = r.querySelectorAll('[data-ll-try]');
  tries.forEach(b => b.addEventListener('click', () => {
    const w = ladyFreeWorkout(); if (!w) return hwOpen();
    MB.sub = 'home'; HW.prog = w.id; go('training'); hwDaySheet(w, hwNextDay(w));
  }));
  if (tries.length && !HW.data && !HW.tried) hwLoad().then(() => { if (ladyFreeWorkout()) root().querySelectorAll('[data-ll-try]').forEach(b => { b.hidden = false; }); });
}
function wireLadyHome(D) {
  wireLadyPlus(D); wireLadyPlan(D);
}
function wireLadyPlan(D) {
  $('ll-plan')?.addEventListener('click', () => { if (!D.workout_locked && (D.workout || [])[0]) { MB.sub = 'plan'; go('training'); } else hwOpen(); });
}

// the dark card at the top of Training
function ladyHeroHTML(D) {
  const W = !D.workout_locked && (D.workout || [])[0], homeOn = hwOn(D);
  if (!(MB.sub === 'plan' && (W || homeOn)) && !(MB.sub === 'home' && homeOn && !HW.prog)) return '';
  const mine = MB.sub === 'plan' && W, pr = mine && woProgress(D, W), all = pr && pr.total && pr.got === pr.total;
  const t = mine ? (W.day_names || [])[MB.planDay - 1] || `Day ${MB.planDay}` : 'Train at home';
  const btn = mine ? (all ? '' : pr.got ? 'Continue' : 'Start') : MB.sub === 'plan' ? 'See programs' : '';
  return `<section class="ll-hero"><img src="assets/ladies-training.svg" alt=""><small>${mine ? 'Today’s workout' : 'No machines needed'}</small><h2>${esc(t)}</h2>
    ${btn ? `<button type="button" class="ll-go" id="ll-hero">${btn}</button>` : `<p>${all ? 'Done. Well trained!' : 'The app times every exercise'}</p>`}</section>`;
}
function wireLadyHero() {
  $('ll-hero')?.addEventListener('click', () => {
    if (!$('mb-wo-prog')) { MB.sub = 'home'; HW.prog = null; return draw(1); }
    $('mb-wo-prog').scrollIntoView({ block: 'start', behavior: reduceMotion() ? 'auto' : 'smooth' });
  });
}
