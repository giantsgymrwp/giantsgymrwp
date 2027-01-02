// Members app: Giants Plus once it is paid for. A full-width card on Home, and the page itself (css/pluspaid.css).
// Gents see it in black and yellow, ladies in maroon and gold. Only what is switched on for the member is shown.
const plusPaid = D => { const p = D?.plus; return !SELF && !isOnl(D) && !!p && !plusBlocked(D) && !!p.on && !!p.paid_until && plusKeys(p).length > 0; };
const pdLeft = D => Math.max(0, Math.round((new Date(D.plus.paid_until + 'T00:00:00') - new Date((D.member.today || isoLocal(Date.now())) + 'T00:00:00')) / 864e5));
const pdLeftTxt = n => n === 0 ? 'Ends today' : n === 1 ? '1 day left' : `${n} days left`;
const pdWord = D => { const w = plusName(D).split(' '), big = w.pop(); return `<p class="pd-word"><span>${esc(w.join(' '))}</span><b>${esc(big.replace(/^plus$/i, 'PLUS'))}<i aria-hidden="true">+</i></b></p>`; };
const pdHero = D => isLady(D) ? '<img class="pd-man" src="assets/ladies-plus.webp" width="1000" height="1081" alt="">' : '<img class="pd-man" src="assets/men-plus.webp" width="1040" height="938" alt="">';
const PD_GO = '<path d="m9 5 7 7-7 7"/>';

// Home
function plusPaidHomeHTML(D) {
  const keys = plusKeys(D.plus), n = pdLeft(D), q = ['workout', 'diet', 'lifts', 'coach', 'home', 'nutrition', 'videos', 'consult', 'desk'].filter(k => keys.includes(k)).slice(0, 4);
  const pop = !MB.pdPop; MB.pdPop = true;        // the picture comes in once per visit
  return `<section class="pd-home ${pop ? 'pop' : ''}" aria-label="${esc(plusName(D))}">
    <button type="button" class="pd-open" data-page="plus">${pdHero(D)}${pdWord(D)}<span class="pd-left ${n <= 7 ? 'low' : ''}">${pdLeftTxt(n)}</span><span class="pd-go">Open ${ic(PD_GO)}</span></button>
    <div class="pd-quick" style="--n:${q.length}">${q.map(k => `<button type="button" data-plus-go="${k}"><span>${ic(PLUS_IC[k])}</span>${PLUS_ITEMS[k][1]}</button>`).join('')}</div>
  </section>`;
}

// the page
const PD_PLATE = '<svg class="pd-plate" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="#fff"/><circle cx="60" cy="60" r="45" fill="#ece8e1"/><path d="M60 60V19a41 41 0 0 1 35.5 61.5z" fill="#c98a3c"/><path d="M60 60l35.5 20.5A41 41 0 0 1 24.5 80.5z" fill="#f1dfb6"/><path d="M60 60 24.5 80.5A41 41 0 0 1 60 19z" fill="#4f9a4c"/><g fill="#a96a25"><circle cx="76" cy="42" r="5"/><circle cx="86" cy="56" r="4"/><circle cx="72" cy="55" r="3"/></g><g fill="#fff"><path d="M46 84h7v2.4h-7zM58 90h7v2.4h-7zM70 83h7v2.4h-7zM58 78h7v2.4h-7z"/></g><g fill="#d8433c"><circle cx="42" cy="50" r="6"/><circle cx="50" cy="35" r="4.5"/></g></svg>';
const PD_DIARY = '<svg class="pd-plate" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="46" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="14"/><path d="M60 14a46 46 0 1 1-44.4 34" fill="none" stroke="var(--pd-c)" stroke-width="14" stroke-linecap="round"/><path d="m42 61 12 12 25-27" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function plusPaidPage(D) {
  const p = D.plus, keys = plusKeys(p), lady = isLady(D), n = pdLeft(D), has = k => keys.includes(k), T = D.member.trainer;
  const ex = k => `<img src="assets/ex/${lady ? 'l-' : ''}${k}.webp" alt="" loading="lazy">`;
  const tile = (k, pic, wide, sub) => `<button type="button" class="pd-t ${k} ${wide ? 'wide' : ''}" data-plus-go="${k}"><span class="pd-pic" aria-hidden="true">${pic}</span><span class="pd-tx"><b>${PLUS_ITEMS[k][1]}</b><small>${sub || PLUS_ITEMS[k][2]}</small></span></button>`;
  const pair = (a, b) => [a, b].filter(x => has(x[0])).map((x, i, l) => tile(x[0], x[1], l.length === 1)).join('');
  const train = (has('workout') ? tile('workout', ex('deadlift-1'), true) : '') + pair(['lifts', ex(lady ? 'dumbbell-curl-2' : 'barbell-curl-2')], ['videos', ex('goblet-squat-2')]) + (has('home') ? tile('home', ex('push-up-1'), true) : '');
  const eat = pair(['diet', PD_PLATE], ['nutrition', PD_DIARY]);
  const row = (k, icon, t, s) => has(k) ? `<li><button type="button" class="${k}" data-plus-go="${k}"><i aria-hidden="true">${icon}</i><span><b>${t}</b><small>${s}</small></span>${ic(PD_GO)}</button></li>` : '';
  const ask = row('coach', T ? esc(first(T).slice(0, 1).toUpperCase()) : ic(PLUS_IC.coach), T ? `Message trainer ${esc(first(T))}` : 'Your trainer', 'Ask about your plan or a pain')
    + row('consult', clinicMark(), 'The clinic', 'Nutrition, training and pain advice') + row('desk', ic(PLUS_IC.desk), 'Reception', 'Ask about fees, timings and lockers');
  const more = plusWaiting(D) || (D.requests || []).some(r => r.kind === 'plus' && r.status === 'new') ? '<p class="pd-wait">✓ Request sent. Reception will confirm it.</p>' : `<button type="button" class="pd-more" data-plus-get>Add more months</button>`;
  return `<div class="pd-page">
    <section class="pd-hero">${pdHero(D)}${pdWord(D)}<p class="pd-hi">${esc(first(D.member.name))}, it’s all yours.</p>
      <div class="pd-till ${n <= 7 ? 'low' : ''}"><b>${n}</b><span><strong>${n === 1 ? 'day left' : 'days left'}</strong><small>Until ${dayFmt(p.paid_until)}</small></span></div></section>
    ${n <= 7 ? more : ''}
    ${train ? `<h2>Train</h2><div class="pd-grid">${train}</div>` : ''}
    ${eat ? `<h2>Eat well</h2><div class="pd-grid">${eat}</div>` : ''}
    ${ask ? `<h2>Ask us</h2><ul class="pd-ask">${ask}</ul>` : ''}
    ${n <= 7 ? '' : more}
  </div>`;
}
