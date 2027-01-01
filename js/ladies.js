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

// Giants Plus on Home, for members who have not paid for it: what it does for her, the price and one clear button
const ladyPromo = D => { const p = D.plus; return !!p && !plusBlocked(D) && plusKeys(p).length > 0 && !(p.on && p.paid_until); };
function ladyPlusHTML(D) {
  const p = D.plus, keys = plusKeys(p), waiting = !p.on && plusWaiting(D), words = plusName(D).split(' '), big = words.pop(), price = Number(p.price) || 0;
  const W = !D.workout_locked && (D.workout || [])[0];
  const quick = ['home', 'diet', 'nutrition', 'videos', 'workout', 'coach', 'lifts', 'consult', 'desk'].filter(k => keys.includes(k)).slice(0, 4);
  const line = (p.diet || p.nutrition) && p.coach ? 'Your workouts, meals and trainer in one app' : 'Get more from every workout';
  const chip = p.on ? 'Free for now' : waiting ? 'Request sent' : p.last_until ? `Ended ${dayFmt(p.last_until)}` : '';
  const cost = p.on ? (p.free_until ? `<p class="ll-cost">${price ? `<b>${money(price)}</b> a month, ` : ''}<strong>free until ${dayFmt(p.free_until)}</strong></p>` : '')
    : price ? `<p class="ll-cost big"><b>${money(price)}</b> a month</p>` : '';
  const main = waiting ? '<p class="ll-wait">✓ Reception will confirm it.</p>'
    : !p.on ? `<button type="button" class="ll-go" data-plus-get>Get ${esc(plusName(D))}</button>`
    : W || keys.includes('home') ? `<button type="button" class="ll-go" id="ll-plan">${W ? 'Open my plan' : 'Start my plan'}</button>`
    : '<button type="button" class="ll-go" data-page="plus">See what you can use</button>';
  return `<section class="ll-plus" aria-label="${esc(plusName(D))}">
    <div class="ll-plus-top"><img src="assets/ladies-ropes.svg" alt="">
      <p class="ll-word"><span>${esc(words.join(' '))}${chip ? `<em class="${p.on ? '' : 'q'}">${chip}</em>` : ''}</span><b>${esc(big)}<i aria-hidden="true">+</i></b></p>
      <p class="ll-line">${line}</p></div>
    <div class="ll-plus-in">${cost}${main}
      <p class="ll-every">For every level, at home or in the gym</p>
      <div class="ll-quick">${quick.map(k => `<button type="button" ${p.on ? `data-plus-go="${k}"` : `data-plus-get="${k}"`}><span>${ic(PLUS_IC[k])}${p.on ? '' : `<i>${ic(HW_IC.lock)}</i>`}</span>${PLUS_ITEMS[k][1]}${p.on ? '' : '<small class="sr">, locked</small>'}</button>`).join('')}</div>
      <button type="button" class="ll-more" data-page="plus">See everything you get</button></div>
  </section>`;
}
function wireLadyHome(D) {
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
