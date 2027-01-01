// How the members app is used (095). Two halves:
//   members app: counts pages opened (and for how long) and buttons tapped, on the phone, and sends the totals once a minute
//   staff app:   Analysis -> Members app, administrator only
// Only counts leave the phone: never what somebody writes, searches or logs.
const USE_VIEW = { home: 'Home', plan: 'My workout plan', lib: 'Exercises and videos', hw: 'Home workouts', log: 'Workout log', bests: 'Best lifts', diet: 'My diet plan', diary: 'Food diary', progress: 'Progress', more: 'More menu',
  'p.receipts': 'Receipts', 'p.notes': 'Notifications', 'p.visits': 'My visits', 'p.plus': 'Giants Plus', 'p.shop': 'Giants Gear', 'p.clinic': 'Ask the clinic', 'p.chat': 'Chat with trainer', 'p.desk': 'Chat with reception', 'p.inbox': 'Messages', 'p.feedback': 'Feedback', 'p.gym': 'Timings and contact', 'p.details': 'My details' };
// [key, name in the report, what to tap]: the first that fits counts
const USE_TAP = [
  ['video', 'Play an exercise video', '[data-vplay]'], ['set', 'Tick a set in the workout plan', '[data-set]'], ['lset', 'Tick a set in the workout log', '[data-lftick]'],
  ['hwstart', 'Start a home workout', '#hw-start'], ['hwopen', 'Home shortcut: Train at home', '[data-hw-open]'], ['ladd', 'Add an exercise to the log', '#lf-add1, #lf-addx'], ['lplan', 'Copy the plan into the log', '#lf-plan, #lf-plan2'], ['lhist', 'Look at one exercise’s history', '[data-lfhist]'], ['lex', 'Open an exercise', '[data-lfx]'],
  ['eat', '“I ate this” in the diet plan', '[data-my-eat]'], ['dlang', 'Change the diet plan’s language', '[data-my-lang]'], ['food', 'Add food to the diary', '[data-fd-add]'], ['water', 'Add a glass of water', '[data-fd-water]'],
  ['nutr', 'See nutrients', '#fd-nutr'], ['fweek', 'See the food week', '#fd-week'], ['goals', 'Set food goals', '#fd-goals, #fd-goals1'],
  ['qr', 'Show the membership QR', '#pass-qr-btn'], ['renew', 'Renew', '#mb-renew'], ['invite', 'Invite a friend', '#pass-invite'],
  ['sc.videos', 'Home shortcut: Exercise videos', '[data-act="videos"]'], ['sc.food', 'Home shortcut: Food diary', '[data-act="food"]'], ['sc.clinic', 'Home shortcut: Ask the clinic', '[data-act="clinic"]'], ['sc.weight', 'Home shortcut: Log weight', '[data-act="weight"]'], ['sc.today', 'Today’s workout on Home', '[data-act="workout"]'],
  ['fab', 'Chat button', '#mb-fab'], ['bell', 'Notification bell', '#mb-bell'], ['lang', 'Urdu or English', '[data-lang-set]'], ['theme', 'Light or dark look', '#mb-theme'],
  ['gear', 'Giants Gear banner on Home', '.mb-brand.gear'], ['plusget', 'Ask for Giants Plus', '[data-plus-get]'], ['plus', 'Giants Plus card on Home', '.mb-brand.plus, .px-btn[data-page="plus"], .px-more[data-page="plus"]'],
  ['pt', 'Ask for personal training', '#mb-pt, [data-more="pt"]'], ['askcoach', 'Ask the trainer, from a plan', '[data-coach]'],
  ['item', 'Open an item in Giants Gear', '[data-shk]'], ['itemask', 'Ask about an item on WhatsApp', '.sh-ask'], ['weight', 'Save my weight', '#mb-log-go'],
  ['quick', 'Send a ready-made question', '[data-quick]'], ['send', 'Send a message', '.ch-bar.has .ch-send'], ['voice', 'Send a voice message', '.ch-rs'],
  ['receipt', 'Open a receipt', '[data-rc]'], ['fb', 'Send feedback', '#mb-fb-go'], ['web', 'Visit the website', 'a[href="gym.html"]'], ['community', 'WhatsApp community', 'a[href*="chat.whatsapp.com"]'],
  ['tour', 'How to use the app', '[data-more="tour"]'], ['install', 'Install the app', '[data-install-go]'],
];

/* ---------------- members app: count ---------------- */
if (typeof MB !== 'undefined' && !SELF) {
  const box = () => `gg-m-use-${MB.data.member.id}`, day = () => new Date().toLocaleDateString('en-CA');
  let at = null, wait = null, touched = Date.now(), dead = false, sending = false, last = 0;
  const read = () => { try { return JSON.parse(localStorage.getItem(box())) || {}; } catch (_) { return {}; } };
  const write = q => { try { Object.keys(q).length ? localStorage.setItem(box(), JSON.stringify(q)) : localStorage.removeItem(box()); } catch (_) {} };
  const add = (k, n, s) => { if (dead || !MB.data?.member?.id) return; const q = read(), d = q[day()] ||= {}, x = d[k] ||= [0, 0]; x[0] += n; x[1] += s; write(q); };
  const place = () => MB.page ? 'p.' + MB.page : MB.tab === 'training' ? ({ videos: 'lib', home: 'hw' }[MB.sub] || MB.sub || 'lib') : MB.tab === 'food' ? (FD.view === 'plan' && fdHasPlan() ? 'diet' : 'diary') : MB.tab;
  // a page counts once somebody stays on it for a second, so passing through doesn't
  const look = () => { if (!MB.data) { at = null; return; } const k = place(); if (k === at) { clearTimeout(wait); wait = null; return; } clearTimeout(wait); wait = setTimeout(() => { wait = null; if (MB.data && !document.hidden && place() === k && at !== k) { at = k; add('v:' + k, 1, 0); } }, 1000); };
  // coming back after half an hour is a new visit
  const open = () => { if (!MB.data || document.hidden) return; let t = last; try { t = Math.max(t, Number(localStorage.getItem('gg-m-use-at')) || 0); } catch (_) {}
    if (Date.now() - t > 18e5) { add('o:open', 1, 0); add('h:' + new Date().getHours(), 1, 0); add(isStandalone() ? 'd:app' : 'd:web', 1, 0); at = null; } stamp(); look(); };
  const stamp = () => { last = Date.now(); try { localStorage.setItem('gg-m-use-at', last); } catch (_) {} };
  const send = async () => {
    if (dead || sending || !MB.data) return; const q = read(); if (!Object.keys(q).length) return;
    sending = true; write({});
    const { error } = await sb.rpc('member_usage', { p: q }).then(r => r, e => ({ error: e })); sending = false; if (!error) return;
    if (/member_usage|schema cache|does not exist|could not find/i.test(error.message || '')) { dead = true; return write({}); }      // 095 isn't there yet
    const now = read(), old = isoAdd(day(), -7); for (const d in q) { if (d < old) continue; for (const k in q[d]) { const x = (now[d] ||= {})[k] ||= [0, 0]; x[0] += q[d][k][0]; x[1] += q[d][k][1]; } } write(now);      // no internet: next time
  };
  const paint = draw; draw = function (...a) { const r = paint.apply(this, a); try { open(); } catch (_) {} return r; };
  document.addEventListener('click', e => { touched = Date.now(); const t = e.target.closest?.('button, a'); if (!t || !MB.data) return; const hit = USE_TAP.find(x => t.matches(x[2])); if (hit) add('t:' + hit[0], 1, 0); }, true);
  ['touchstart', 'keydown', 'scroll'].forEach(e => document.addEventListener(e, () => { touched = Date.now(); }, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { touched = Date.now(); return open(); } stamp(); send(); });
  setInterval(() => { if (!MB.data || document.hidden) return; stamp(); if (at && Date.now() - touched < 18e4) add('v:' + at, 0, 5); }, 5000);      // three minutes without a touch: nobody is looking
  setInterval(send, 60000);
  open();      // the first page may already be on the screen
}

/* ---------------- staff app: the report ---------------- */
const USE = { sec: '', cache: new Map() };
const useTime = s => s < 60 ? `${Math.round(s)} sec` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(s < 36000 ? 1 : 0).replace(/\.0$/, '')} hours`;
const useHour = h => `${(Number(h) + 11) % 12 + 1} ${h < 12 ? 'am' : 'pm'}`;
async function drawAppUsage(box) {
  const r = anaRange(ANA.per), key = `${ANA.per}|${USE.sec}`; let u = USE.cache.get(key);
  if (!u || Date.now() - u.at > 60000) {
    const { data, error } = await sb.rpc('usage_report', { p_from: r.from, p_to: r.to, p_prev_from: r.prevFrom, p_prev_to: r.prevTo, p_section: USE.sec || null }).then(x => x, e => ({ error: e }));
    if (!box.isConnected || key !== `${ANA.per}|${USE.sec}`) return;
    if (error) { box.innerHTML = `<div class="panel">${/usage_report|schema cache|does not exist|could not find/i.test(error.message || '') ? '<h2>Members app</h2><p class="hint">Run <b>095_launch_and_app_usage.sql</b> in Supabase. Counting starts from then.</p>' : `<p class="error">Couldn’t load this: ${esc(errText(error))}</p>`}</div>`; return; }
    u = { at: Date.now(), d: data }; USE.cache.set(key, u);
  }
  const d = u.d, K = p => d.keys.filter(x => x.k.startsWith(p)).map(x => ({ ...x, id: x.k.slice(2) })).sort((a, b) => b.n - a.n), share = m => d.active ? Math.round(m / d.active * 100) : 0;
  const name = Object.fromEntries(USE_TAP.map(t => [t[0], t[1]])), V = K('v:').filter(x => USE_VIEW[x.id] && x.n), T = K('t:').filter(x => name[x.id] && x.n), byTime = [...V].filter(x => x.s >= 30).sort((a, b) => b.s - a.s);
  const people = n => `${n} member${n === 1 ? '' : 's'}`, times = n => `${n.toLocaleString('en-PK')} time${n === 1 ? '' : 's'}`;
  const secs = `<div class="seg use-sec" role="group" aria-label="Section">${[['', 'All'], ['gents', 'Gents'], ['ladies', 'Ladies']].map(([k, l]) => `<button type="button" data-usec="${k}" aria-selected="${USE.sec === k}">${l}</button>`).join('')}</div>`;
  $('ana-note').textContent = `${r.label} (${fmtDay(r.from)} to ${fmtDay(r.to)})${d.since && d.since > r.from ? `. Counting began on ${fmtDay(d.since)}` : ''}`;
  const wire = () => box.querySelectorAll('[data-usec]').forEach(b => b.addEventListener('click', () => { USE.sec = b.dataset.usec; drawAppUsage(box); }));
  const kpi = (v, l, sub = '', chip = '') => `<div class="kpi"><span class="muted">${l}</span><b>${v}</b><span class="kpi-foot">${chip}${sub ? ` <span class="muted">${sub}</span>` : ''}</span></div>`;
  if (!d.active) { box.innerHTML = `${secs}<div class="panel"><h2>Nothing counted yet</h2><p class="muted">${d.since ? 'No member opened the app in this period.' : 'Counting starts when members open the updated app. Come back in a few days.'}</p><p class="muted small">${people(d.logins)} ${d.logins === 1 ? 'has' : 'have'} an app login.</p></div>`; return wire(); }
  const list = (L, val, col, more) => { const mx = Math.max(...L.map(val), 1), li = (x, i) => `<li ${i >= 8 ? 'hidden' : ''}><span class="u-n">${esc(x.name)}</span><span class="u-v"><b>${x.v}</b> <span class="muted">${people(x.m)}, ${share(x.m)}%</span></span><span class="hb"><span class="hb-bar" style="width:${Math.max(2, val(x) / mx * 100)}%;background:var(${col})"></span></span></li>`;
    return L.length ? `<ol class="use-list">${L.map(li).join('')}</ol>${L.length > 8 ? `<button type="button" class="link-btn small" data-umore>Show all ${L.length}</button>` : ''}` : `<p class="muted">${more}</p>`; };
  const views = V.map(x => ({ ...x, name: USE_VIEW[x.id], v: times(x.n) })), taps = T.map(x => ({ ...x, name: name[x.id], v: times(x.n) })), stay = byTime.map(x => ({ ...x, name: USE_VIEW[x.id], v: useTime(x.s) }));
  // hardly used: opened by fewer than 1 in 10 members; Home and the menu are only the way in
  const seen = Object.fromEntries(V.map(x => [x.id, x])), low = d.active >= 5 ? Object.keys(USE_VIEW).filter(k => !['home', 'more'].includes(k) && share(seen[k]?.m || 0) < 10).map(k => ({ k, m: seen[k]?.m || 0 })).sort((a, b) => a.m - b.m) : [];
  const top = views.filter(x => !['home', 'more'].includes(x.id)), H = Object.entries(d.hours).map(([h, n]) => [Number(h), n]).sort((a, b) => b[1] - a[1]), dev = Object.fromEntries(K('d:').map(x => [x.id, x.m]));
  const say = [top[0] && `<b>${esc(top[0].name)}</b> is opened the most after Home: ${times(top[0].n)}, by ${people(top[0].m)}.`, stay.find(x => x.id !== 'home') && `Members spend the most time in <b>${esc(stay.find(x => x.id !== 'home').name)}</b>.`, taps[0] && `The most tapped button is <b>${esc(taps[0].name)}</b>.`, H[0] && d.opens >= 10 && `The app is busiest around <b>${useHour(H[0][0])}</b>.`].filter(Boolean);
  const weekly = d.days.length && (new Date(r.to) - new Date(r.from)) / 864e5 > 45, from = d.since > r.from ? d.since : r.from, by = Object.fromEntries(d.days.map(x => [x.d, x])), bars = [];
  for (let x = from; x <= r.to; x = addDaysISO(x, weekly ? 7 : 1)) { let n = 0; for (let i = 0; i < (weekly ? 7 : 1); i++) n += by[addDaysISO(x, i)]?.n || 0; const m = by[x]?.m || 0; bars.push({ lab: shortD(x), parts: [[weekly ? n : m, '--s2']], t: weekly ? `Week of ${shortD(x)}: opened ${times(n)}` : `${shortD(x)}: ${people(m)}, opened ${times(n)}` }); }
  box.innerHTML = `${secs}
    <section class="panel use-say"><h2>In short</h2><ul>${say.map(x => `<li>${x}</li>`).join('')}</ul>${d.active < 5 ? '<p class="muted small">Only a few members so far, so treat this as a first look.</p>' : ''}</section>
    <div class="kpis">
      ${kpi(d.active, 'Members who used the app', `of ${d.logins} with a login`, d.prev ? anaChip(d.active - d.prev.active, d.active >= d.prev.active, '') : '')}
      ${kpi(d.opens.toLocaleString('en-PK'), 'Times opened', `about ${(d.opens / d.active).toFixed(1).replace(/\.0$/, '')} for each member`, d.prev?.opens ? anaChip(anaPct(d.opens, d.prev.opens), d.opens >= d.prev.opens) : '')}
      ${kpi(d.opens ? useTime(d.secs / d.opens) : '–', 'Usual visit', 'on the screen each time')}
      ${kpi(dev.app || 0, 'Installed on the phone', dev.web ? `${dev.web} used the browser` : '')}
      ${kpi(d.never + d.quiet, 'Not using it', `${d.never} never opened it, ${d.quiet} not for 14 days`)}
    </div>
    <div class="ana-grid use-grid">
      <div class="panel"><h3>Most opened pages</h3><p class="muted small">How many times, and by how many members</p>${list(views, x => x.n, '--s1', 'Nothing yet.')}</div>
      <div class="panel"><h3>Most tapped buttons</h3><p class="muted small">What members do once they are on a page</p>${list(taps, x => x.n, '--s2', 'No taps counted yet.')}</div>
      <div class="panel"><h3>Where they spend their time</h3><p class="muted small">Time on the screen, all members together</p>${list(stay, x => x.s, '--s4', 'Not enough time counted yet.')}</div>
      <div class="panel"><h3>Hardly used</h3><p class="muted small">Opened by fewer than 1 in 10 members. Show these to members, or simplify them.</p>${low.length ? `<ul class="use-low">${low.map(x => `<li><span>${esc(USE_VIEW[x.k])}</span><b>${x.m ? people(x.m) : 'Nobody'}</b></li>`).join('')}</ul>` : `<p class="muted">${d.active < 5 ? 'Shows once at least 5 members have used the app.' : 'Every page is being used.'}</p>`}</div>
      <div class="panel wide"><h3>${weekly ? 'Times opened each week' : 'Members each day'}</h3><p class="muted small">Tap a bar for the numbers</p><div class="fig" id="use-days"><svg role="img" aria-label="${weekly ? 'Times opened each week' : 'Members using the app each day'}"></svg></div></div>
      <div class="panel wide"><h3>Time of day</h3><p class="muted small">When members open the app. A good time to send a notification.</p><div class="fig short" id="use-hours"><svg role="img" aria-label="Times opened at each hour"></svg></div></div>
    </div>
    <p class="muted small">Totals only: this never shows which member did what. Some pages, such as the diet plan, open only for members who have them. Your own My workout isn’t counted.</p>`;
  wire();
  box.querySelectorAll('[data-umore]').forEach(b => b.addEventListener('click', () => { b.previousElementSibling.querySelectorAll('[hidden]').forEach(x => { x.hidden = false; }); b.remove(); }));
  barsChart(box.querySelector('#use-days svg'), bars, {});
  barsChart(box.querySelector('#use-hours svg'), [...Array(24)].map((_, h) => ({ lab: useHour(h), parts: [[d.hours[h] || 0, '--s1']], t: `${useHour(h)}: opened ${times(d.hours[h] || 0)}` })), {});
}
