// Giants Gym — member app (member.html). Members sign in with phone + 6-digit PIN.
// Everything comes from member_home() (039_member_app.sql); the member only ever sees their own data.
const MB = { data: null, tab: 'home', planDay: 1, sub: (() => { try { const k = sessionStorage.getItem('gg-m-sub'); sessionStorage.removeItem('gg-m-sub'); return k || null; } catch (_) { return null; } })(), videos: null, vcat: 'All', vq: '', vlang: (() => { try { return localStorage.getItem('gg-m-vlang') || 'all'; } catch (_) { return 'all'; } })() };
const root = () => $('mb-root');

// Same rules as the gym-member-admin function — keep them in step
const phoneDigits = p => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('0092')) d = d.slice(2);
  if (d.startsWith('03') && d.length === 11) d = '92' + d.slice(1);
  if (d.startsWith('3') && d.length === 10) d = '92' + d;
  return d;
};
const loginEmail = p => `${phoneDigits(p)}@member.giantsgym.app`;
const pinPassword = pin => `gg#${pin}#member`;
const dayFmt = d => d ? new Date(String(d).length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const dtFmt = d => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const t12 = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const first = n => String(n || '').split(' ')[0];
const TABS = [['home', 'Home', '<path d="M3 10.5 12 3l9 7.5V21H3z"/><path d="M9 21v-6h6v6"/>'],
  ['training', 'Training', '<path d="M6.5 6.5h11M6.5 17.5h11"/><rect x="2" y="9" width="4" height="6" rx="1"/><rect x="18" y="9" width="4" height="6" rx="1"/><path d="M6 12h12"/>'],
  ['food', 'Food', '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M7 7c0-2 2-2 2-4M12 7c0-2 2-2 2-4M17 7c0-2 2-2 2-4"/>'],
  ['progress', 'Progress', '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>'],
  ['more', 'More', '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>']];
// Pages that open from the More menu (each with its own Back button)
const PAGES = { receipts: 'Receipts', notes: 'Notifications', visits: 'My visits', plus: 'Giants Plus', shop: 'Giants Gear', clinic: 'Ask the clinic', chat: 'My trainer', desk: 'Gym Reception', inbox: 'Messages', feedback: 'Feedback', gym: 'Timings and contact', details: 'My details' };
const isPlace = k => TABS.some(t => t[0] === k) || (!SELF && !!PAGES[k]);
// ?self=1: the administrator's own workout area inside the staff app (076). Same login as the staff app,
// so never sign out from here, and only the training, food and progress tabs.
const SELF = new URLSearchParams(location.search).has('self');
if (SELF) {
  TABS.splice(0, TABS.length, ...TABS.filter(t => ['training', 'food', 'progress'].includes(t[0])));
  document.documentElement.classList.add('mb-self');
  try { sessionStorage.setItem('gg-splash', '1'); } catch (_) {}
  // follows the staff app's light / dark setting, and the staff app's tabs (Training, Food, Progress)
  const selfTheme = () => { let t = 'dark'; try { t = localStorage.getItem('gg-theme') === 'light' ? 'light' : 'dark'; } catch (_) {}
    const h = document.documentElement; if (t === 'light') h.dataset.theme = 'light'; else delete h.dataset.theme; h.style.background = 'transparent'; };
  selfTheme(); addEventListener('storage', e => { if (e.key === 'gg-theme') selfTheme(); });
  addEventListener('message', e => {
    if (e.source !== parent || !e.data) return;
    if (e.data.mw === 'theme') selfTheme();
    if (e.data.mw === 'tab' && MB.data && TABS.some(t => t[0] === e.data.tab) && MB.tab !== e.data.tab) go(e.data.tab);
  });
}
const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;


/* ---------------- install as an app ---------------- */
let INSTALL = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); INSTALL = e; refreshInstall(); });
window.addEventListener('appinstalled', () => { INSTALL = null; try { localStorage.setItem('gg-m-installed', '1'); } catch (_) {} toast('Installed! Open Giants Gym from your home screen.', 'good'); refreshInstall(); });
const canOfferInstall = () => !isStandalone() && (INSTALL || isIOS() || /android/i.test(navigator.userAgent));
function installHTML(kind) {
  if (!canOfferInstall()) return '';
  if (kind === 'banner') { try { if (localStorage.getItem('gg-m-install-hide') === '1') return ''; } catch (_) {} }
  return `<div class="mb-install ${kind}">
    <img src="assets/icon-192.png" alt="">
    <span><b>Get the Giants Gym app</b><span class="muted small">Opens from your home screen like any app. No Play Store needed.</span></span>
    <button class="btn btn-primary sm" data-install-go>Install</button>
    ${kind === 'banner' ? '<button class="icon-btn sm mb-install-x" data-install-hide aria-label="Hide">✕</button>' : ''}
  </div>`;
}
function wireInstall(scope = document) {
  scope.querySelectorAll('[data-install-go]').forEach(b => b.addEventListener('click', doInstall));
  scope.querySelectorAll('[data-install-hide]').forEach(b => b.addEventListener('click', () => { try { localStorage.setItem('gg-m-install-hide', '1'); } catch (_) {} b.closest('.mb-install').remove(); }));
}
function refreshInstall() {
  document.querySelectorAll('[data-install-slot]').forEach(slot => { slot.innerHTML = installHTML(slot.dataset.installSlot); wireInstall(slot); });
}
async function doInstall() {
  if (INSTALL) {
    INSTALL.prompt();
    const { outcome } = await INSTALL.userChoice.catch(() => ({}));
    if (outcome === 'accepted') INSTALL = null;
    refreshInstall();
    return;
  }
  const share = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-3px"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>';
  openModal({ title: 'Install the app', body: isIOS() ? `
    <ol class="mb-steps">
      <li>Open this page in <b>Safari</b> (not inside WhatsApp or Chrome).<br><span class="muted small">In WhatsApp, tap ⋯ or the link and choose <b>Open in Safari</b>.</span></li>
      <li>Tap the <b>Share</b> button ${share} at the bottom of the screen.</li>
      <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
      <li>Open <b>Giants Gym</b> from your home screen and sign in once.</li>
    </ol>
    <div class="btn-row end"><button class="btn btn-primary" data-close>OK</button></div>` : `
    <ol class="mb-steps">
      <li>Open this page in <b>Chrome</b>.<br><span class="muted small">If you opened it from WhatsApp, tap ⋮ and choose <b>Open in Chrome</b>.</span></li>
      <li>Tap the menu <b>⋮</b> at the top right.</li>
      <li>Tap <b>Install app</b> or <b>Add to Home screen</b>, then <b>Install</b>.</li>
      <li>Open <b>Giants Gym</b> from your home screen and sign in once.</li>
    </ol>
    <div class="btn-row end"><button class="btn btn-primary" data-close>OK</button></div>` });
}

/* ---------------- sign in ---------------- */
// Opened from the staff app (its menu, or its icon's shortcut): show the way back there
const FROM_STAFF = (() => { try { if (new URLSearchParams(location.search).get('from') === 'staff') sessionStorage.setItem('gg-from-staff', '1'); return sessionStorage.getItem('gg-from-staff') === '1'; } catch (_) { return false; } })();
const staffBack = () => FROM_STAFF && !SELF ? '<a class="btn btn-ghost btn-block mb-staff" href="app.html">Back to the staff app</a>' : '';
// English or Urdu, for the whole app (js/ur.js)
const langSegHTML = () => `<div class="seg ur-seg" data-en role="group" aria-label="Language">${[['en', 'English'], ['ur', 'اردو']].map(([k, l]) => `<button type="button" data-lang-set="${k}" lang="${k}" aria-selected="${UR_ON === (k === 'ur')}">${l}</button>`).join('')}</div>`;
const wireLangSeg = (r = document) => r.querySelectorAll('[data-lang-set]').forEach(b => b.addEventListener('click', () => { if ((b.dataset.langSet === 'ur') !== UR_ON) setAppLang(b.dataset.langSet); }));
// the same switch in the top bar: it shows the language you change to
const langBtnHTML = () => SELF ? '' : `<button type="button" class="mb-theme mb-langb" id="mb-langb" data-en data-lang-set="${UR_ON ? 'en' : 'ur'}" lang="${UR_ON ? 'en' : 'ur'}" aria-label="${UR_ON ? 'Change to English' : 'اردو میں دیکھیں'}">${UR_ON ? 'EN' : 'اردو'}</button>`;
// once per phone: tell members the app is there in Urdu
const langAskHTML = () => { try { if (UR_ON || SELF || localStorage.getItem('gg-m-langask')) return ''; } catch (_) { return ''; }
  return `<section class="ur-ask" data-en><span class="ur-ask-t"><b lang="ur" dir="rtl">یہ ایپ اب اردو میں بھی ہے</b><small>The app is now in Urdu too. Change it any time in More.</small></span><button type="button" class="btn btn-primary" data-lang-set="ur" lang="ur">اردو</button><button type="button" class="ur-ask-x" aria-label="Keep English">✕</button></section>`; };
function wireLangAsk() { const b = root().querySelector('.ur-ask'); if (!b) return; b.querySelector('.ur-ask-x').addEventListener('click', () => { try { localStorage.setItem('gg-m-langask', '1'); } catch (_) {} b.remove(); }); }
function drawLogin(msg) {
  liveStop();
  $('mb-tabs').hidden = true; ladyLook(false);
  root().innerHTML = `
    <section class="mb-login">
      ${langSegHTML()}
      <img src="assets/giants-gym-logo.jpg" alt="" class="mb-logo-big">
      <h1>Member login</h1>
      <p class="muted">See your days left, receipts and training plan.</p>
      ${msg ? `<p class="mb-alert">${esc(msg)}</p>` : ''}
      <form id="mb-login" class="form" novalidate autocomplete="on">
        <label>Mobile number<input name="phone" type="tel" inputmode="tel" autocomplete="username" placeholder="0300 1234567" required></label>
        <label>6-digit PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" placeholder="••••••" class="pin-input" required></label>
        <button class="btn btn-primary btn-block" id="mb-go">Sign in</button>
      </form>
      <div class="mb-req-login"><p class="small"><b>New to the app, or forgot your PIN?</b></p>
        <button type="button" class="btn btn-ghost btn-block" id="mb-req">Request my login</button>
        <p class="muted small">Reception will send your PIN on WhatsApp.</p></div>
      <div data-install-slot="card"></div>
      <p class="small"><a href="gym.html">Visit our website: timings, WhatsApp and directions</a></p>
      ${staffBack()}
    </section>`;
  refreshInstall(); wireLangSeg();
  $('mb-req').addEventListener('click', () => {
    const typed = document.querySelector('#mb-login [name=phone]')?.value || '';
    const body = openModal({ title: 'Request my login', body: `
      <form id="mb-reqf" class="form" novalidate>
        <p class="muted small" style="margin-top:0">Enter the mobile number the gym has for you. Reception will send your PIN on WhatsApp.</p>
        <label>Mobile number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0300 1234567" value="${esc(typed)}" required></label>
        <button class="btn btn-primary btn-block" id="mb-req-go">Send request</button>
      </form>` });
    body.querySelector('#mb-reqf').addEventListener('submit', async e => {
      e.preventDefault();
      const ph = e.target.phone.value.trim();
      if (phoneDigits(ph).length < 10) return toast('Enter your mobile number, e.g. 0300 1234567', 'bad');
      await busy($('mb-req-go'), 'Sending…', async () => {
        const { error } = await sb.rpc('member_login_request', { p_phone: ph });
        if (error) return toast(/does not exist|schema cache/i.test(error.message) ? 'Please ask at reception for your login.' : errText(error), 'bad');
        body.innerHTML = `<div class="mb-req-done"><b>Request sent ✓</b><p>If <b>${esc(ph)}</b> is the number the gym has for you, reception will WhatsApp your PIN soon.</p>
          <p class="muted small">Not received anything by tomorrow? Ask at reception: your number may be different in our records.</p>
          <button class="btn btn-primary btn-block" data-close>OK</button></div>`;
      });
    });
  });
  $('mb-login').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, phone = f.phone.value.trim(), pin = f.pin.value.trim();
    if (phoneDigits(phone).length < 10) return toast('Enter your mobile number', 'bad');
    if (!/^\d{6}$/.test(pin)) return toast('The PIN is 6 digits', 'bad');
    await busy($('mb-go'), 'Signing in…', async () => {
      const { error } = await sb.auth.signInWithPassword({ email: loginEmail(phone), password: pinPassword(pin) });
      if (error) return toast(/invalid|credentials/i.test(error.message) ? 'Mobile number or PIN is wrong. Ask at reception if you forgot your PIN.' : /banned/i.test(error.message) ? 'Your member login is switched off. Please ask at reception.' : errText(error), 'bad');
      MB.greet = true;   // greet them by name once Home is ready
      await load();
    });
  });
}

function selfMsg(t) { root().innerHTML = `<section class="mb-login"><p class="mb-alert">${t}</p></section>`; }
async function load() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return SELF ? selfMsg('Sign in to the staff app first, then open My workout again.') : drawLogin();
  const { data, error } = await sb.rpc('member_home');
  if (error && SELF) return selfMsg(`Couldn't open your workout area: ${esc(errText(error))}`);
  if (error) {
    if (/switched off|28000/i.test(error.message + error.code)) { await sb.auth.signOut(); return drawLogin('Your member login is switched off. Please ask at reception.'); }
    if (/JWT|expired|session/i.test(error.message)) { await sb.auth.signOut(); return drawLogin(); }
    root().innerHTML = `<section class="mb-login"><p class="mb-alert">Couldn't load your details: ${esc(errText(error))}</p><button class="btn btn-primary" onclick="load()">Try again</button></section>`;
    return;
  }
  MB.data = data; MB.weeks = undefined; FD.diet = undefined; HW.data = null; HW.tried = false;   // look again: Giants Plus or the plan may have changed
  ME.gym = { name: data.gym?.name };
  if (!SELF) ladyLook(isLady(data));   // the ladies' section has its own look (js/ladies.js)
  const want = (location.hash || '').slice(1);
  if (isPlace(want)) { if (PAGES[want]) { MB.tab = 'more'; MB.page = want; MB.from = 'home'; } else MB.tab = want; history.replaceState(null, '', location.pathname + location.search); }
  if (SELF && !TABS.some(t => t[0] === MB.tab)) MB.tab = 'training';
  if (SELF) MB.greet = false;
  if (!MB.dayPicked && data.workout?.[0]) MB.planDay = nextDay(data, data.workout[0]);
  drawTabs(); draw();
  noteBadge();
  goLive(data);
  const hello = MB.greet;
  if (MB.greet) { MB.greet = false; greet(data); }
  const intro = () => { if (!welcomeSeen()) welcome(); };
  if (!SELF && !(privacySeen() && welcomeSeen())) setTimeout(() => { if (MB.data && !$('modal')) privacySeen() ? intro() : privacyNotice(intro); }, hello ? 2300 : 500);
}

/* ---------------- greeting after logging in ---------------- */
// visits in a row, counting back from today (or yesterday, if not in yet today)
function visitStreak(D) {
  const days = new Set((D.visits?.recent || []).map(isoLocal)), today = D.member.today || isoLocal(Date.now());
  let d = days.has(today) ? today : isoAdd(today, -1), n = 0;
  while (days.has(d)) { n++; d = isoAdd(d, -1); }
  return n;
}
function greet(D) {
  const name = first(D.member.name) || 'Champ', streak = visitStreak(D);
  const line = streak >= 2 ? `${streak} days in a row 🔥 Keep it going` : 'Good to see you again';
  const el = document.createElement('div');
  el.className = 'mb-greet'; el.setAttribute('role', 'status');
  el.innerHTML = `<div><span class="g1">Assalam-o-Alaikum,</span><b class="g2" style="font-size:min(7.5rem, 26vw, ${(150 / Math.max(name.length, 1)).toFixed(1)}vw)">${esc(name)}</b><span class="g3">${line}</span></div>`;
  document.body.appendChild(el);
  // shrink the name until it fits on one line, whatever font the phone has
  const nm = el.querySelector('.g2');
  for (let i = 0; i < 30 && nm.scrollWidth > nm.clientWidth; i++) nm.style.fontSize = (parseFloat(getComputedStyle(nm).fontSize) * .92) + 'px';
  const bye = () => { if (el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), 400); };
  el.addEventListener('click', bye);
  setTimeout(bye, reduceMotion() ? 1200 : 2100);
}

/* ---------------- shell ---------------- */
// ---------- the floating chat button, above the tabs, in reach of the thumb. It stays in its place while scrolling ----------
function drawFab() {
  const D = MB.data, L = D && !MB.page ? myChats(D) : [], on = L.length > 0; let b = $('mb-fab');
  document.body.classList.toggle('has-fab', on);
  if (!on) { b?.remove(); return; }
  if (!b) {
    b = document.createElement('button'); b.type = 'button'; b.id = 'mb-fab';
    b.innerHTML = `<span class="fab-say" aria-live="polite"></span><span class="fab-ic">${ic(PLUS_IC.coach)}</span><em></em>`;
    b.addEventListener('click', e => {
      MB.topic = { training: 'workout', food: 'diet' }[MB.tab] || 'general';                 // the question is filed under the plan they were looking at
      const L = myChats(MB.data), to = b.classList.contains('say') && L.includes(fabSay.page) ? fabSay.page : L.length === 1 ? L[0] : null;
      if (to && L.length > 1) { openPage('inbox'); openPage(to, true); } else openPage(to || 'inbox');
    });
    document.body.appendChild(b);
  }
  const n = MB.newChat || 0, em = b.querySelector('em'); em.hidden = !n; em.textContent = n > 9 ? '9+' : n || '';
  b.setAttribute('aria-label', n ? `Messages, ${n} new` : 'Messages');
}
// hidden altogether while resting or typing (css), so a message then comes as an ordinary note
const fabHidden = () => { const b = $('mb-fab'); return !b || getComputedStyle(b).visibility === 'hidden'; };
// a new message opens the button for a few seconds: who, and the first words
function fabSay(x) {
  const b = $('mb-fab'); if (!b) return;
  fabSay.page = CHAT_NOTE[x.kind];
  b.querySelector('.fab-say').innerHTML = `<b>${esc(String(x.title || '').replace(/^Message from /, ''))}</b><small dir="auto" data-en>${esc(x.body || 'New message')}</small>`;
  b.classList.add('say'); buzz(10);
  clearTimeout(fabSay.t); fabSay.t = setTimeout(() => b.classList.remove('say'), 4000);
}
function drawTabs() {
  drawFab();
  if (SELF) return;   // My workout: the tabs are in the staff app
  const t = $('mb-tabs'); t.hidden = false;
  if (!t.querySelector('[data-tab]')) {
    t.innerHTML = `<span class="mb-tab-ind" aria-hidden="true"></span>` + TABS.map(([k, l, p]) => `<button data-tab="${k}">${ic(p)}<span>${l}</span></button>`).join('');
    t.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { if (MB.tab !== b.dataset.tab || MB.page) go(b.dataset.tab); else window.scrollTo({ top: 0, behavior: 'smooth' }); }));
    addEventListener('resize', () => placeTabInd(false));
  }
  t.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-current', MB.tab === b.dataset.tab ? 'page' : 'false'));
  placeTabInd(true);
}
function placeTabInd(glide) {
  const t = $('mb-tabs'), ind = t?.querySelector('.mb-tab-ind'), on = t?.querySelector('[aria-current="page"]');
  if (!ind || !on) return;
  ind.classList.toggle('glide', glide && !reduceMotion());
  ind.style.transform = `translateX(${on.offsetLeft + on.offsetWidth / 2 - 22}px)`;
}
// switch tabs from anywhere (nav, quick actions); the new page slides in from the side it lies on
function go(tab, focusId) {
  if (!SELF && PAGES[tab]) return openPage(tab);
  const order = TABS.map(x => x[0]), dir = order.indexOf(tab) >= order.indexOf(MB.tab) ? 1 : -1;
  MB.tab = tab; MB.page = null; MB.from = null; drawTabs(); draw(dir); window.scrollTo(0, 0);
  if (SELF) try { parent.postMessage({ mw: 'at', tab }, '*'); } catch (_) {}
  if (focusId) setTimeout(() => { const el = $(focusId); el?.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' }); el?.focus({ preventScroll: true }); }, 250);
}
// open one of the More pages; Back (or the phone's back button) returns to where the member came from
// nest: opened from another page (Messages -> a chat), so Back returns there first
function openPage(p, nest) {
  if (MB.tab === 'more' && MB.page === p) return;
  if (MB.tab !== 'more') MB.from = MB.tab; else if (!MB.page) MB.from = null;
  const had = history.state?.ggPage;
  MB.tab = 'more'; MB.page = p;
  try { had && !nest ? history.replaceState({ ggPage: p }, '') : history.pushState({ ggPage: p }, ''); } catch (_) {}
  drawTabs(); draw(1); window.scrollTo(0, 0);
  $('mb-back')?.focus({ preventScroll: true });
}
function closePage() {
  const p = MB.page, f = MB.from; if (!p) return;
  MB.page = null; MB.from = null; MB.tab = f || 'more';
  drawTabs(); draw(-1); window.scrollTo(0, 0);
  if (MB.tab === 'more') root().querySelector(`[data-page="${p}"]`)?.focus();
}
addEventListener('popstate', () => {
  const g = history.state?.ggPage; if (!MB.data || !MB.page || !g || g === MB.page || !PAGES[g] || history.state.ggModal) return;
  MB.tab = 'more'; MB.page = g; drawTabs(); draw(-1); window.scrollTo(0, 0);
});
addEventListener('popstate', () => { if (MB.data && MB.page && history.state?.ggPage !== MB.page && !history.state?.ggModal) closePage(); });
function draw(dir) {
  const D = MB.data, page = { home: homeHTML, training: trainingHTML, food: foodHTML, progress: progressHTML, more: MB.page ? pageHTML : moreHTML }[MB.tab] || homeHTML;
  root().innerHTML = SELF ? `<div class="mb-page ${dir ? (dir > 0 ? 'in-r' : 'in-l') : ''}">${page(D)}</div>` : `
    ${isLady(D) && MB.tab === 'home' ? ladyHeadHTML(D) : `<header class="mb-top"><img src="assets/giants-gym-logo.jpg" alt=""><div><strong>${esc(D.gym?.name || 'Giants Gym')}</strong><span>${esc(D.member.name)} · ${esc(D.member.code || '')}</span></div>${bellHTML()}${langBtnHTML()}${themeBtnHTML()}</header>`}
    <div class="mb-page ${dir ? (dir > 0 ? 'in-r' : 'in-l') : ''}">${page(D)}</div>`;
  ({ home: wireHome, training: wireTraining, food: wireFood, progress: wireProgress, more: wireMore }[MB.tab] || (() => {}))(D);
  wireLangSeg(root()); refreshInstall();
}

/* ---------------- home ---------------- */
function ring(left, total, tone) {
  const r = 54, c = 2 * Math.PI * r, f = total ? Math.max(0, Math.min(1, left / total)) : 0;
  return `<svg class="mb-ring ${tone}" viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="${r}" class="trk"/>
    <circle cx="64" cy="64" r="${r}" class="val" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 64 64)"/></svg>`;
}
// ---------- small date helpers (device time) ----------
const isoLocal = d => new Date(d).toLocaleDateString('en-CA');
const isoAdd = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (_) {} };

// The membership pass: front = days left with one tick per day of the plan; tap to flip to the member QR
// The membership card: black, with the Giant, the days left and a block for each day of the plan.
// Tapping it (or My QR) turns it over to the QR code; the buttons sit right under it.
function passHTML(D) {
  const M = D.membership, m = D.member, left = Number(M.days_left ?? 0), total = Number(M.total_days || 0);
  const tone = !M.plan ? 'none' : M.status === 'expired' ? 'bad' : M.status === 'expiring_soon' ? 'warn' : 'good';
  const chip = { expiring_soon: 'Ending soon', expired: 'Ended', no_plan: isOnl(D) ? '' : 'No plan', pending: 'Awaiting approval' }[M.status];
  const n = total ? Math.min(total, 31) : 0, per = n ? total / n : 1;
  const usedTicks = total ? Math.round(Math.min(total, Math.max(0, total - Math.max(0, left))) / per) : 0;
  const days = Math.abs(left), label = left < 0 ? `day${days === 1 ? '' : 's'} since it ended` : left === 0 ? 'Last day today' : `day${left === 1 ? '' : 's'} left`;
  const name = String(m.name || '').trim(), word = Math.max(...name.split(/\s+/).map(w => w.length), 0), size = word > 11 || name.length > 22 ? 'xs' : word > 8 || name.length > 16 ? 's' : '';
  const since = m.joined ? new Date(m.joined + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '';
  const qr = window.GymQR ? GymQR.svg(`GIANTSGYM:${m.code || m.phone || ''}`, 'M') : '';
  const waiting = (D.requests || []).some(r => ['renewal', 'online'].includes(r.kind) && r.status === 'new'), hot = tone !== 'good' && !waiting && M.status !== 'pending';
  const month = isOnl(D) ? 0 : Number(D.visits?.month || 0), wk = isOnl(D) ? 0 : MB.weeks || 0;
  return `<section class="mb-pass ${tone} ${MB.flip ? 'flipped' : ''} ${MB.passAnim ? '' : 'intro'}" id="mb-pass" ${isOnl(D) ? `aria-label="Your package"` : `role="button" tabindex="0" aria-pressed="${!!MB.flip}" aria-label="Membership card. Tap to ${MB.flip ? 'see your days left' : 'show your member QR code'}"`}>
    <div class="pass-card">
      <div class="pass-face pass-front">
        <img class="pass-fig" src="assets/${isLady(D) ? 'ladies-card.webp' : 'gear-bust.svg'}" alt="">
        <div class="pass-chips">${isOnl(D) ? '<span class="pass-plus">ONLINE</span>' : D.plus?.on && !plusBlocked(D) ? '<span class="pass-plus">PLUS+</span>' : '<img src="assets/giants-gym-logo.jpg" alt="">'}${chip ? `<span class="pass-status">${chip}</span>` : ''}</div>
        <div class="pass-name ${size}">${esc(name)}</div>
        <p class="pass-sub"><span>${[m.code, M.plan || SECTION_LABEL[m.section]].filter(Boolean).map(esc).join(', ')}</span>${since ? `<span>${isOnl(D) ? 'With us' : 'Member'} since ${since}</span>` : ''}</p>
        <div class="pass-big">${M.plan ? `<b data-count="${days}">${days}</b><span>${label}<small>${left < 0 ? 'Ended' : 'Ends'} ${dayFmt(M.end)}</small></span>` : `<span>${isOnl(D) ? 'Not started<small>Tap Get started to choose a package</small>' : 'No plan yet<small>Choose one below or ask at reception</small>'}</span>`}</div>
        ${n ? `<div class="pass-ticks" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i class="${i < usedTicks ? 'used' : ''}" style="--i:${i}"></i>`).join('')}</div>` : ''}
      </div>
      ${isOnl(D) ? '' : `<div class="pass-face pass-back">
        <div class="pass-qr">${qr}</div>
        <div class="pass-back-txt"><b>${esc(m.code || '')}</b><span>Show this at reception</span><small>Tap to turn back</small></div>
      </div>`}
    </div>
  </section>
  <div class="pass-acts">
    ${isOnl(D) ? '' : `<button type="button" id="pass-qr-btn">${ic('<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2"/>')}My QR</button>`}
    <button type="button" id="mb-renew" class="${hot ? 'hot' : ''}">${ic('<path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/>')}${M.plan ? 'Renew' : isOnl(D) ? 'Get started' : 'Get a plan'}</button>
    ${isOnl(D) ? `<button type="button" data-page="plus">${ic(MORE_IC.plus)}My package</button>` : ''}
    <button type="button" data-page="receipts">${ic(MORE_IC.receipts)}Receipts</button>
    <button type="button" id="pass-invite">${ic('<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>')}Invite</button>
  </div>
  ${Number(M.owed) > 0 ? `<p class="pass-line due">${ic(MORE_IC.receipts)}<span><b>${money(M.owed)} due</b>${M.due_date ? ` by ${dayFmt(M.due_date)}` : ''}</span></p>` : ''}
  <p class="pass-line" id="pass-streak" ${month || wk > 1 ? '' : 'hidden'}>${ic(FIRE)}<span>${passStreak(month, wk)}</span></p>`;
}
const FIRE = '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-5 1-9z"/>';
const passStreak = (month, wk) => [month ? `${month} visit${month === 1 ? '' : 's'} this month` : '', wk > 1 ? `${wk} weeks in a row` : ''].filter(Boolean).join(', ');
// weeks in a row with a visit (088); without it the line shows this month's visits only
async function loadStreak(D) {
  if (MB.weeks !== undefined || isOnl(D)) return;
  MB.weeks = 0;
  const { data, error } = await sb.rpc('member_visit_weeks').then(r => r, e => ({ error: e }));
  if (error || !Number(data)) return;
  MB.weeks = Number(data);
  const el = $('pass-streak'); if (!el) return;
  const t = passStreak(Number(D.visits?.month || 0), MB.weeks); el.hidden = !t; el.querySelector('span').textContent = t;
}
async function inviteFriend(D) {
  const url = new URL('gym.html', location.href).href.split('#')[0], text = `I train at ${D.gym?.name || 'Giants Gym'}. Come and train with me! Timings and location:`;
  if (navigator.share) { try { await navigator.share({ title: D.gym?.name || 'Giants Gym', text, url }); } catch (_) {} return; }
  window.open(`https://wa.me/?text=${encodeURIComponent(text + ' ' + url)}`, '_blank', 'noopener');
}
function weekHTML(D) {
  const today = D.member.today || isoLocal(Date.now());
  const days = Array.from({ length: 7 }, (_, i) => isoAdd(today, i - 6));
  const went = new Set((D.visits?.recent || []).map(isoLocal));
  const n = days.filter(d => went.has(d)).length;
  return `<section class="mb-week" aria-label="Visits in the last 7 days">
    <div class="mb-week-head"><h2>Last 7 days</h2><span><b>${n}</b> of 7 · ${D.visits?.month ?? 0} this month</span></div>
    <ol>${days.map(d => `<li class="${went.has(d) ? 'on' : ''} ${d === today ? 'today' : ''}" title="${dayFmt(d)}${went.has(d) ? ': visited' : ''}">
      <i aria-hidden="true">${went.has(d) ? ic('<path d="m5 12.5 4.5 4.5L19 7.5"/>') : ''}</i><span>${new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'narrow' }).replace(/^./, x => UR_ON ? ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'][new Date(d + 'T00:00:00').getDay()] : x)}</span></li>`).join('')}</ol>
  </section>`;
}
const ACT_IC = {
  renew: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  workout: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  videos: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>',
  weight: '<path d="M5 21h14l-1.5-12h-11z"/><circle cx="12" cy="6" r="2.5"/><path d="m12 13 2-2"/>',
  clinic: '<path d="M6 3v6a5 5 0 0 0 10 0V3"/><path d="M11 14v1a5 5 0 0 0 10 0v-2"/><circle cx="21" cy="11" r="1.6"/>',
  receipts: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6"/>',
  food: '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M7 7c0-2 2-2 2-4M12 7c0-2 2-2 2-4M17 7c0-2 2-2 2-4"/>',
};
// four shortcuts in one row; Renew is left out while the big Renew button is showing
// Renew and Receipts are under the membership card
function actionsHTML(D, skip = []) {
  const acts = [
    D.plus?.videos !== false && !(plusBlocked(D) && D.plus.videos) && ['videos', 'Exercise videos'],
    D.plus?.nutrition !== false && !(plusBlocked(D) && D.plus.nutrition) && ['food', 'Food diary'],
    D.plus?.consult && !plusBlocked(D) && ['clinic', 'Ask the clinic'],
    ['weight', 'Log weight'],
  ].filter(a => a && !skip.includes(a[0])).slice(0, 4);
  return `<nav class="mb-acts" aria-label="Quick actions">${acts.map(([k, l]) => `<button data-act="${k}" ${k === 'clinic' ? 'class="cl-act"' : ''}><span class="mb-act-ic">${k === 'clinic' ? clinicMark('icon') : ic(ACT_IC[k])}</span><span>${l}</span></button>`).join('')}</nav>`;
}
// "Open now until 11:00 pm", from today's timings for the member's section
function openNow(D) {
  const slots = (D.gym?.slots || {})[D.member.section] || []; if (!slots.length) return '';
  const now = new Date(), cur = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const on = slots.find(([a, b]) => a <= b ? cur >= a && cur < b : cur >= a || cur < b);
  const next = [...slots].sort((x, y) => x[0] < y[0] ? -1 : 1).find(([a]) => a > cur);
  return `<button type="button" class="mb-open ${on ? 'on' : ''}" data-page="gym"><i aria-hidden="true"></i>${on ? `Open now, until ${t12(on[1])}` : next ? `Closed now, opens ${t12(next[0])}` : 'Closed for today'}</button>`;
}
// today's workout in one card, or the way to get a plan
function todayHTML(D) {
  const m = D.member, W = !D.workout_locked && (D.workout || [])[0];
  if (W) {
    const { items, total, got } = woProgress(D, W), all = total && got === total;
    return `<button type="button" class="mb-today ${all ? 'done' : ''}" data-act="workout">
      <span class="mb-today-t"><small>Today's workout</small><b>${esc((W.day_names || [])[MB.planDay - 1] || `Day ${MB.planDay}`)}</b>
        <span>${all ? 'Done. Well trained!' : got ? `${got} of ${total} sets done` : `${items.length} exercise${items.length === 1 ? '' : 's'}, ${total} sets`}${m.pt && m.trainer ? ` · with ${esc(first(m.trainer))}` : ''}</span></span>
      <span class="mb-today-go">${all ? ic('<path d="m5 12.5 4.5 4.5L19 7.5"/>') : got ? 'Continue' : 'Start'}</span>
      ${got && !all ? `<i class="mb-today-bar" style="width:${(got / total * 100).toFixed(0)}%"></i>` : ''}</button>`;
  }
  if (isOnl(D) && !D.plus.on) return `<section class="mb-card mb-getpt"><div><h2>${D.workout_locked && D.plus.last_until ? 'Your plan is waiting for you' : 'Start with a package'}</h2><p class="muted small">${D.plus.last_until ? 'Renew to open your plan, food diary and videos again.' : 'Choose one, pay online, and your plan is made for you.'}</p></div><button class="btn btn-primary sm" data-plus-get>${D.plus.last_until ? 'Renew' : 'See packages'}</button></section>`;
  if (m.pt) return `<section class="mb-card"><h2>Your workout plan</h2><p class="muted" style="margin:0">${m.trainer ? `<b>${esc(m.trainer)}</b>` : 'Your trainer'} is preparing it. It appears here once our medical supervisor has approved it.</p></section>`;
  if ((D.requests || []).some(r => r.kind === 'pt' && r.status === 'new')) return '<p class="mb-note">✓ Personal training request sent. The trainer will contact you.</p>';
  return `<section class="mb-card mb-getpt"><div><h2>Want a plan made for you?</h2><p class="muted small">A trainer designs it for your goal and our medical supervisor checks it.</p></div><button class="btn btn-ghost sm" id="mb-pt">Ask</button></section>`;
}
// Giants Plus and Giants Gear (the gym's shop). Plus is a full-width card: a bold one for members who
// have paid (js/pluspaid.js), one that sells it for everyone else. Gear is a slim row under it.
function brandsHTML(D) {
  const p = D.plus, has = p && !isOnl(D) && !plusBlocked(D) && plusKeys(p).length, paid = has && plusPaid(D);
  const gear = slim => `<button type="button" class="mb-brand gear ${slim ? 'slim' : ''}" data-page="shop" aria-label="Open Giants Gear, the gym shop"><img src="assets/gear-logo.svg" alt="" width="1300" height="434"><small>Gym gear and supplements</small></button>`;
  if (paid) return `${plusPaidHomeHTML(D)}<div class="mb-brands one">${gear(true)}</div>`;
  return `${has ? plusPromoHTML(D) : ''}<div class="mb-brands one">${gear(true)}</div>`;
}
function plusPromoHTML(D) {
  if (!SELF && ladyPromo(D)) return trRecapHTML(D) || ladyPlusHTML(D);
  const p = D.plus, waiting = !p.on && plusWaiting(D);
  const chip = p.on ? `<span class="px-chip gift">Free for now${p.free_until ? ` · until ${dayFmt(p.free_until)}` : ''}</span>`
    : waiting ? '<span class="px-chip">Request sent</span>' : p.last_until ? `<span class="px-chip off">Ended ${dayFmt(p.last_until)}</span>` : '';
  return `<section class="px-card px-promo" aria-label="${esc(plusName(D))}">
    <div class="px-top">${plusWordmark(D)}${chip}</div>
    <h2>${p.on ? 'Every extra is unlocked for you' : p.last_until && !waiting ? 'Get your extras back' : p.diet && p.coach ? 'Your plan, your meals, your trainer: all in the app' : 'Get more from every workout'}</h2>
    <div class="px-also">${plusKeys(p).map(k => `<span>${ic(PLUS_IC[k])}${PLUS_ITEMS[k][1]}</span>`).join('')}</div>
    <div class="px-buy">
      ${p.on ? '<button type="button" class="btn px-btn" data-page="plus">See what you can use</button>'
        : `${Number(p.price) ? `<span class="px-price"><b>${money(p.price)}</b><small>a month</small></span>` : ''}
      ${waiting ? '<p class="px-wait">✓ Reception will confirm it.</p>' : `<button type="button" class="btn px-btn" data-plus-get>Get ${esc(plusName(D))}</button>`}`}
    </div>
    ${p.on ? '' : '<button type="button" class="px-more" data-page="plus">See what you get <span aria-hidden="true">›</span></button>'}
  </section>`;
}

function homeHTML(D) {
  const m = D.member;
  const waitingRenew = (D.requests || []).find(r => r.kind === 'renewal' && r.status === 'new');
  const askedPack = isOnl(D) && plusWaiting(D);
  const lastReply = (D.requests || []).find(r => r.status !== 'new' && r.reply && Date.now() - new Date(r.created_at) < 14 * 864e5);
  const notes = `${waitingRenew ? `<p class="mb-note">✓ Renewal request sent (${esc(waitingRenew.plan || '')}). Reception will confirm it.</p>` : ''}
    ${askedPack ? '<p class="mb-note">✓ Package request sent. We will confirm your payment and tell you here.</p>' : ''}${langAskHTML()}`;
  const reply = `${lastReply ? (lastReply.kind === 'consult'
      ? `<section class="mb-card mb-reply cl-reply"><span class="cl-from">${clinicMark()} Reply from ${CLINIC.name}</span><p data-en dir="auto">${esc(lastReply.reply)}</p></section>`
      : `<section class="mb-card mb-reply"><span class="muted small">Reply from the gym about your ${{ pt: 'personal training', plus: plusName(D), online: 'package' }[lastReply.kind] || 'renewal'} request</span><p data-en dir="auto">${esc(lastReply.reply)}</p></section>`) : ''}`;
  if (isLady(D)) return ladyHomeHTML(D, { notes, reply });
  return `
    <div data-install-slot="banner"></div>
    <div class="mb-hello-row"><h1 class="mb-hello"><span>Assalam-o-Alaikum,</span> ${esc(first(m.name))}</h1>${isOnl(D) ? '' : openNow(D)}</div>
    ${passHTML(D)}
    ${notes}
    ${isOnl(D) ? '' : brandsHTML(D)}
    ${noteAskHTML()}
    ${reply}
    ${todayHTML(D)}
    ${hwTeaserHTML(D)}
    ${actionsHTML(D)}
    ${isOnl(D) ? brandsHTML(D) : weekHTML(D)}`;
}
function wireHome(D) {
  wireLangAsk();
  wirePlus(D); if (!SELF) wireLadyHome(D);
  wirePages();
  $('mb-note-on')?.addEventListener('click', () => noteTurnOn($('mb-note-on')));
  $('mb-note-later')?.addEventListener('click', () => { try { localStorage.setItem('gg-mnote-ask', String(Date.now())); } catch (_) {} $('mb-note-ask')?.remove(); });
  const pass = $('mb-pass');
  if (pass) {
    const flip = () => { if (isOnl(D)) return; MB.flip = !MB.flip; pass.classList.toggle('flipped', MB.flip); pass.setAttribute('aria-pressed', MB.flip); buzz(8); };
    pass.addEventListener('click', flip); $('pass-qr-btn')?.addEventListener('click', flip);
    pass.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    // the one entrance moment: count the days up and fill the ticks, first time per visit only
    if (!MB.passAnim) {
      MB.passAnim = true;
      const b = pass.querySelector('[data-count]'), to = Number(b?.dataset.count || 0);
      if (b && to > 0 && !reduceMotion()) {
        const t0 = performance.now(), dur = 700;
        const step = t => { const k = Math.min(1, (t - t0) / dur); b.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
        b.textContent = '0'; requestAnimationFrame(step);
      }
      setTimeout(() => pass.classList.remove('intro'), 1400);
    }
  }
  root().querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.act;
    if (k === 'clinic') return consultSheet(D);
    if (k === 'workout') MB.sub = 'plan';
    if (k === 'videos') MB.sub = 'videos';
    go({ workout: 'training', videos: 'training', weight: 'progress', receipts: 'receipts', food: 'food' }[k], k === 'weight' ? 'mb-weight' : null);
  }));
  $('mb-renew')?.addEventListener('click', () => isOnl(D) ? packSheet(D) : (D.requests || []).some(r => r.kind === 'renewal' && r.status === 'new') ? toast('Your renewal request is already sent. Reception will confirm it.') : renewSheet(D));
  $('pass-invite')?.addEventListener('click', () => inviteFriend(D));
  root().querySelector('[data-hw-open]')?.addEventListener('click', hwOpen);
  loadStreak(D).catch(() => {});
  $('mb-pt')?.addEventListener('click', () => ptSheet());
  root().querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
}

/* ---------------- Giants Plus (048_member_plus.sql) ---------------- */
// shown in this order on every Giants Plus card
const PLUS_ITEMS = {
  workout: ['📋', 'Workout plan', 'Your trainer’s plan, day by day'],
  diet: ['🥗', 'Diet plan', 'Your meals, ticked off as you eat'],
  coach: ['💬', 'Trainer messages', 'Ask about your plan any time'],
  desk: ['🛎️', 'Reception messages', 'Ask about fees, timings and lockers'],
  nutrition: ['🍽️', 'Food diary', 'Meals, calories & protein'],
  lifts: ['🏋️', 'Workout log', 'Your sets and best lifts'],
  home: ['🏠', 'Home workouts', 'Programs with a timer, no machines'],
  videos: ['🎬', 'Exercise videos', 'How to do each exercise, English & اردو'],
  consult: ['🩺', 'Clinic consultation', 'Nutrition & training advice'],
};
// line icons for the benefits (the emoji above stay for plain-text places)
const CLINIC_D = '<image href="assets/clinic-d.svg" width="24" height="24"/>';   // the clinic app's own icon
const PLUS_IC = {
  home: HW_IC.home,
  videos: '<rect x="2.5" y="5" width="19" height="14" rx="3.5"/><path d="m10 9.2 5 2.8-5 2.8z"/>',
  workout: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  consult: CLINIC_D,
  diet: '<path d="M7 3v7a2.5 2.5 0 0 0 5 0V3M9.5 3v18"/><path d="M17 21v-8c-2 0-3-1.5-3-4.5S15.5 3 17 3z"/>',
  desk: '<path d="M3 18.5h18M5 18.5a7 7 0 0 1 14 0M12 11.5V8.5M9.5 8.5h5"/>',
  coach: '<path d="M21 12a8 8 0 0 1-8 8H4l1.8-3.2A8 8 0 1 1 21 12z"/><path d="M9 11h7M9 14h4"/>',
  nutrition: '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M8 7c0-2 2-2 2-4M14 7c0-2 2-2 2-4"/>',
  lifts: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
};
const plusCost = (p, m) => { const a = Number(p.price) || 0, b = Number(p.price_3) || 0; return b && m >= 3 ? Math.floor(m / 3) * b + (m % 3) * a : a * m; };   // a lower price for 3 months (109)
const plusName = D => D?.plus?.name || 'Giants Plus';
const isOnl = D => !!D?.online;                 // an online client (101): no gym membership, a package instead
const notInPack = (D, k) => (D?.plus?.no || []).includes(k);
const plusLocked = (D, k) => !!(D?.plus && D.plus[k] && (!D.plus.on || notInPack(D, k))) && !(k === 'lifts' && plTrialOn(D));
const plusBlocked = D => !!D?.plus?.blocked;   // the administrator blocked it (084): nothing to buy, nothing to show
const plusWaiting = D => (D.requests || []).some(r => (r.kind === 'plus' || r.kind === 'online') && r.status === 'new');
const plusKeys = p => Object.keys(PLUS_ITEMS).filter(k => p?.[k] && !(p.no || []).includes(k));
// "Giants Plus" as a wordmark: the first word small, the last word big, with a yellow plus sign
function plusWordmark(D) {
  const words = esc(plusName(D)).split(' '), big = words.pop(), small = words.join(' ');
  return `<span class="px-word">${small ? `<small>${small}</small>` : ''}<b>${big.replace(/^plus$/i, 'PLUS')}</b><i aria-hidden="true">+</i></span>`;
}
const plusTile = (k, on) => `<${on ? 'button type="button"' : 'div'} class="px-tile" ${on ? `data-plus-go="${k}"` : ''}>
    <span class="px-ic">${ic(PLUS_IC[k])}</span><b>${PLUS_ITEMS[k][1]}</b><small>${PLUS_ITEMS[k][2]}</small>
  </${on ? 'button' : 'div'}>`;
function plusCardHTML(D) {
  if (isOnl(D)) return packCardHTML(D);
  const p = D.plus; if (!p) return '';
  const items = plusKeys(p); if (!items.length) return '';
  const waiting = plusWaiting(D);
  const chip = p.on ? (p.paid_until ? `<span class="px-chip ok">Active · until ${dayFmt(p.paid_until)}</span>` : `<span class="px-chip gift">Free for now${p.free_until ? ` · until ${dayFmt(p.free_until)}` : ''}</span>`)
    : waiting ? '<span class="px-chip">Request sent</span>' : p.last_until ? `<span class="px-chip off">Ended ${dayFmt(p.last_until)}</span>` : '';
  return `<section class="px-card ${p.on ? 'on' : ''}" aria-label="${esc(plusName(D))}">
    <div class="px-top">${plusWordmark(D)}${chip}</div>
    <p class="px-lead">${p.on ? (p.paid_until ? 'All your extras are unlocked.' : 'Our launch gift to you: every extra, unlocked.') : p.diet && p.coach ? 'Follow your workout and diet plans, log them, and ask your trainer.' : 'More from your membership, in one add-on.'}</p>
    <div class="px-grid">${items.map(k => plusTile(k, p.on)).join('')}</div>
    ${p.on ? '' : `<div class="px-buy">
      ${Number(p.price) ? `<span class="px-price"><b>${money(p.price)}</b><small>a month</small></span>` : ''}
      ${waiting ? '<p class="px-wait">✓ Reception will confirm it.</p>' : `<button class="btn px-btn" data-plus-get>Get ${esc(plusName(D))}</button>`}
    </div>`}
  </section>`;
}
function lockedHTML(D, k) {
  if (isOnl(D)) return packLockedHTML(D, k);
  if (plusBlocked(D)) return `<section class="mb-card mb-blocked"><h2>${PLUS_ITEMS[k][1]}</h2><p class="muted" style="margin:0">This isn’t available on your account. Please ask at reception.</p></section>`;
  if (!SELF && ladyPromo(D)) { const x = (k === 'lifts' && trRecapHTML(D)) || lockedLook(D, k); if (x) return x; }
  const p = D.plus || {}, waiting = plusWaiting(D);
  return `<section class="px-card px-locked" aria-label="${PLUS_ITEMS[k][1]} is locked">
    <span class="px-lockic">${ic(PLUS_IC[k])}<i aria-hidden="true">${ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')}</i></span>
    <h2>Unlock ${PLUS_ITEMS[k][1].toLowerCase()}</h2>
    <p class="px-lead">${PLUS_ITEMS[k][1]} ${['videos', 'coach', 'desk', 'home'].includes(k) ? 'are' : 'is'} part of ${plusWordmark(D)}</p>
    <div class="px-also">${plusKeys(p).filter(x => x !== k).map(x => `<span>${ic(PLUS_IC[x])}${PLUS_ITEMS[x][1]}</span>`).join('')}</div>
    <div class="px-buy">
      ${Number(p.price) ? `<span class="px-price"><b>${money(p.price)}</b><small>a month</small></span>` : ''}
      ${waiting ? '<p class="px-wait">✓ Request sent. Reception will confirm it.</p>' : `<button class="btn px-btn" data-plus-get>Get ${esc(plusName(D))}</button>`}
    </div>
  </section>`;
}
function wirePlus(D) {
  if (!SELF) wireTrial(D);
  root().querySelectorAll('[data-plus-get]').forEach(b => b.addEventListener('click', () => plusSheet(D, b.dataset.plusGet)));
  root().querySelectorAll('[data-plus-go]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.plusGo;
    if (k === 'consult') return consultSheet(D);
    if (k === 'nutrition') { FD.view = 'diary'; return go('food'); }
    if (k === 'diet') { if (FD.diet?.has) FD.view = 'plan'; else toast('You don’t have a diet plan yet. Ask your trainer for one.'); return go('food'); }
    if (k === 'home') return hwOpen();
    if (k === 'coach') return openPage('chat');
    if (k === 'desk') return openPage('desk');
    MB.sub = k === 'videos' ? 'lib' : k === 'lifts' ? 'log' : 'plan'; go('training');
  }));
  root().querySelectorAll('[data-consult]').forEach(b => b.addEventListener('click', () => consultSheet(D)));
}
const payNumber = n => /^03\d{9}$/.test(n) ? `${n.slice(0, 4)} ${n.slice(4)}` : n.replace(/(.{4})(?=.)/g, '$1 ');
function plusSheet(D, want, months = 1) {
  if (isOnl(D)) return packSheet(D, want);
  if (plusBlocked(D)) return toast('This isn’t available on your account. Please ask at reception.');
  const p = D.plus || {}, price = Number(p.price || 0);
  const body = openModal({ title: `Get ${esc(plusName(D))}`, body: `
    <form id="mb-plf" class="form px-form" novalidate>
      <div class="px-sheet-head">${plusWordmark(D)}<div class="px-also">${plusKeys(p).map(k => `<span>${ic(PLUS_IC[k])}${PLUS_ITEMS[k][1]}</span>`).join('')}</div></div>
      <span class="lbl">How long?</span>
      <div class="px-months">${[1, 3, 6, 12].map(m => `<label class="px-month"><input type="radio" name="months" value="${m}" ${m === months ? 'checked' : ''}>
        <span><b>${m}</b><small>month${m === 1 ? '' : 's'}</small><em>${money(plusCost(p, m))}${plusCost(p, m) < price * m ? `<u>Save ${money(price * m - plusCost(p, m))}</u>` : ''}</em></span></label>`).join('')}</div>
      <span class="lbl">How will you pay?</span>
      <div class="seg mb-seg">${[['cash', 'Cash at desk'], ['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa'], ['bank_transfer', 'Bank']].map(([v, l], i) => `<label><input type="radio" name="method" value="${v}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div id="mb-pl-online" hidden>
        <div id="mb-pay-to"></div>
        <label>Transaction ID <span class="muted small">(optional)</span><input name="txn" maxlength="60"></label>
        <label>Payment screenshot<input type="file" name="proof" accept="image/*,application/pdf"></label>
      </div>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn px-btn" id="mb-pl-go">Send request</button></div>
    </form>` });
  const f = body.querySelector('#mb-plf');
  setTimeout(() => f.querySelector('[name="months"]:checked')?.focus({ preventScroll: true }), 80);   // the chosen length, not the first one
  let acc = null;       // Giants Plus has its own accounts (110), not the ones for the membership fee
  const payTo = () => {
    const a = acc?.[f.method.value], amount = plusCost(p, Number(f.months.value));
    $('mb-pay-to').innerHTML = f.method.value === 'cash' ? '' : !acc ? '<p class="muted small">Loading the account…</p>' : a?.number
      ? `<div class="pay-to"><span class="lbl">Send ${amount ? money(amount) : 'the amount'} to</span><p><small>${f.method.value === 'bank_transfer' ? esc(a.bank || 'Bank account') : f.method.value === 'jazzcash' ? 'JazzCash' : 'Easypaisa'}</small><b>${esc(payNumber(a.number))}</b><span>${esc(a.title)}</span></p>
          <button type="button" class="btn btn-ghost sm" id="mb-pay-copy">Copy</button></div><p class="muted small">This account is only for ${esc(plusName(D))}, not for your membership fee. Check the name before you send.</p>`
      : '<p class="muted small">Ask reception for the account number before you send money.</p>';
    $('mb-pay-copy')?.addEventListener('click', async e => { try { await navigator.clipboard.writeText(a.number); e.target.textContent = 'Copied ✓'; } catch (_) { toast('Press and hold the number to copy it'); } });
  };
  sb.rpc('plus_pay_info').then(x => { acc = x.data || {}; if ($('mb-pay-to')) payTo(); }, () => { acc = {}; if ($('mb-pay-to')) payTo(); });
  const sync = e => { $('mb-pl-online').hidden = f.method.value === 'cash'; if (!e || ['method', 'months'].includes(e.target.name)) payTo(); };
  f.addEventListener('input', sync); sync();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('mb-pl-go'), 'Sending…', async () => {
      let proof = null;
      const file = f.method.value !== 'cash' ? f.proof.files[0] : null;
      if (file) { try { proof = await uploadProof(file); } catch (err) { return toast('Couldn\'t upload the screenshot: ' + err.message, 'bad'); } }
      const { error } = await sb.rpc('member_request', { p_kind: 'plus', p_months: Number(f.months.value), p_method: f.method.value, p_txn: f.txn.value || null, p_proof: proof });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Sent. Reception will confirm it.', 'good'); load();
    });
  });
}
/* ---------------- online clients (101): their package ---------------- */
const packOf = (D, k) => (D.plus.packages || []).find(p => p.key === k);
const packList = p => p.has.filter(k => PLUS_ITEMS[k]).map(k => `<span>${ic(PLUS_IC[k])}${PLUS_ITEMS[k][1]}</span>`).join('');
const packBtn = (D, want, words) => plusWaiting(D) ? '<p class="px-wait">✓ Request sent. We will confirm your payment.</p>' : `<button class="btn px-btn" data-plus-get${want ? `="${want}"` : ''}>${words}</button>`;
function packCardHTML(D) {
  const p = D.plus, more = (p.packages || []).filter(x => x.key !== p.package);
  return `<section class="px-card ${p.on ? 'on' : ''}"><div class="px-top"><h2 class="pk-name">${esc(p.name)}</h2><span class="px-chip ${p.on ? 'ok' : 'off'}">${p.on ? `Active · until ${dayFmt(p.last_until)}` : p.last_until ? `Ended ${dayFmt(p.last_until)}` : 'Not started'}</span></div>
    <div class="px-grid">${plusKeys(p).map(k => plusTile(k, p.on)).join('')}</div>
    <div class="px-buy">${Number(p.price) ? `<span class="px-price"><b>${money(p.price)}</b><small>a month</small></span>` : ''}${packBtn(D, p.package, p.last_until ? 'Renew' : 'Get started')}</div></section>
    ${more.length ? `<h2 class="pk-more">Other packages</h2>${more.map(x => `<section class="mb-card pk-card"><h2>${esc(x.name)}</h2><p class="muted small">${esc(x.about || '')}</p>
      <div class="px-buy">${Number(x.price) ? `<span class="px-price"><b>${money(x.price)}</b><small>a month</small></span>` : ''}${plusWaiting(D) ? '' : `<button class="btn btn-ghost sm" data-plus-get="${x.key}">Choose this</button>`}</div></section>`).join('')}` : ''}`;
}
function packLockedHTML(D, k) {
  const p = D.plus, not = notInPack(D, k), best = not ? (p.packages || []).find(x => x.has.includes(k)) : packOf(D, p.package);
  return `<section class="px-card px-locked" aria-label="${PLUS_ITEMS[k][1]} is locked"><span class="px-lockic">${ic(PLUS_IC[k])}<i aria-hidden="true">${ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')}</i></span>
    <h2>${not ? `${PLUS_ITEMS[k][1]}: part of ${esc(best?.name || 'another package')}` : p.last_until ? 'Your package has ended' : 'Start with a package'}</h2>
    <p class="px-lead">${not ? esc(best?.about || '') : p.last_until ? 'Renew it to open this again. Everything you saved is still here.' : 'Choose a package to open this.'}</p>
    <div class="px-buy">${Number(best?.price) ? `<span class="px-price"><b>${money(best.price)}</b><small>a month</small></span>` : ''}${packBtn(D, best?.key, not ? 'See this package' : p.last_until ? 'Renew' : 'See packages')}</div></section>`;
}
function packSheet(D, want) {
  if (plusWaiting(D)) return toast('Your request is already sent. We will confirm your payment.');
  const P = D.plus.packages || [], sel = packOf(D, want) ? want : packOf(D, D.plus.package) ? D.plus.package : P[0]?.key;
  const body = openModal({ title: D.plus.last_until ? 'Renew or change package' : 'Choose a package', body: `
    <form id="mb-pkf" class="form px-form" novalidate>
      <div class="mb-plans">${P.map(p => `<label class="plan-card"><input type="radio" name="pack" value="${p.key}" ${p.key === sel ? 'checked' : ''}>
        <span><b>${esc(p.name)}</b><span class="muted small">${esc(p.about || '')}</span></span>${Number(p.price) ? `<b class="num">${money(p.price)}</b>` : ''}</label>`).join('')}</div>
      <span class="lbl">How long?</span>
      <div class="px-months">${[1, 3, 6, 12].map((m, i) => `<label class="px-month"><input type="radio" name="months" value="${m}" ${i ? '' : 'checked'}><span><b>${m}</b><small>month${m === 1 ? '' : 's'}</small><em data-pm="${m}"></em></span></label>`).join('')}</div>
      <p class="hint small" id="mb-pk-ask" hidden>We will tell you the price by message before you pay.</p>
      <div id="mb-pk-pay"><span class="lbl">How will you pay?</span>
        <div class="seg mb-seg">${[['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa'], ['bank_transfer', 'Bank'], ['cash', 'Cash at the gym']].map(([v, l], i) => `<label><input type="radio" name="method" value="${v}" ${i ? '' : 'checked'}><span>${l}</span></label>`).join('')}</div>
        <div id="mb-pk-online"><label>Transaction ID <span class="muted small">(optional)</span><input name="txn" maxlength="60"></label>
          <label>Payment screenshot<input type="file" name="proof" accept="image/*,application/pdf"></label>
          <p class="muted small">${D.gym?.phone ? `Ask for the gym's account number before you send money: <a href="tel:${esc(D.gym.phone)}">${esc(D.gym.phone)}</a>.` : 'Ask the gym for its account number before you send money.'}</p></div></div>
      <label>Message <span class="muted small">(optional)</span><textarea name="note" rows="2" maxlength="500" dir="auto"></textarea></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn px-btn" id="mb-pk-go">Send request</button></div>
    </form>` });
  const f = body.querySelector('#mb-pkf');
  const sync = () => { const pr = Number(packOf(D, f.pack.value)?.price || 0); f.querySelectorAll('[data-pm]').forEach(x => { x.textContent = pr ? money(pr * x.dataset.pm) : ''; });
    $('mb-pk-ask').hidden = !!pr; $('mb-pk-pay').hidden = !pr; $('mb-pk-online').hidden = f.method.value === 'cash'; };
  f.addEventListener('change', sync); sync();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('mb-pk-go'), 'Sending…', async () => {
      const paid = Number(packOf(D, f.pack.value)?.price) && f.method.value !== 'cash', file = paid ? f.proof.files[0] : null; let proof = null;
      if (file) { try { proof = await uploadProof(file); } catch (err) { return toast('Couldn\'t upload the screenshot: ' + err.message, 'bad'); } }
      const { error } = await sb.rpc('online_request', { p_package: f.pack.value, p_months: Number(f.months.value), p_method: f.method.value, p_txn: paid ? f.txn.value || null : null, p_proof: proof, p_note: f.note.value || null });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Sent. We will confirm it soon.', 'good'); load();
    });
  });
}
/* ---------------- Clinic consultation: in Dr Rasheed Wellness Clinic's own look ---------------- */
const CLINIC = {
  name: 'Dr Rasheed Wellness Clinic', doctor: 'Dr Muhammad Hammad Rasheed',
  creds: ['MBBS', 'MCPS', 'Pain medicine', 'Certified nutritionist', 'Personal trainer'],
  topics: [['Nutrition', 'Nutrition', '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M8 7c0-2 2-2 2-4M14 7c0-2 2-2 2-4"/>'],
    ['Training advice', 'Training', '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>'],
    ['Pain or injury', 'Pain / injury', '<path d="M12 21s-7-4.4-9.3-9A5.5 5.5 0 0 1 12 6.3 5.5 5.5 0 0 1 21.3 12C19 16.6 12 21 12 21z"/><path d="M8 12h2l1.5-3 2 6 1.5-3h2"/>'],
    ['Other', 'Other', '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><path d="M12 17.5v.01"/>']],
};
// the clinic's logo, written out like on the clinic app's login: the script is written, the words rise, the stethoscope glows
const clinicLogoAnim = (when = 'play') => `<div class="cl-logo cl-anim ${when === 'play' ? 'play' : 'wait'}" role="img" aria-label="${CLINIC.name}">
    <img class="script" src="assets/clinic-logo-script.png" alt="" width="640" height="269"><img class="words" src="assets/clinic-logo-words.png" alt="" width="640" height="269"><img class="steth" src="assets/clinic-logo-steth.png" alt="" width="640" height="269"></div>`;
// the card's logo writes itself when it scrolls into view (once)
function clinicLogoWatch() {
  const els = root().querySelectorAll('.cl-anim.wait'); if (!els.length) return;
  if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.replace('wait', 'play')); return; }
  const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.replace('wait', 'play'); io.unobserve(en.target); } }), { threshold: .5 });
  els.forEach(e => io.observe(e));
}
// the clinic app's icon: the lime stethoscope "D" on charcoal
// 'icon' is the exact app icon for big places; the default is a slightly bolder one for small places
const clinicMark = (f = 'd') => `<img class="cl-mark" src="assets/clinic-${f}.svg" alt="" width="24" height="24">`;
function consultSheet(D) {
  if (plusLocked(D, 'consult')) return plusSheet(D, isOnl(D) ? (D.plus.packages.find(x => x.has.includes('consult')) || {}).key : undefined);
  if ((D.requests || []).some(r => r.kind === 'consult' && r.status === 'new')) return toast('Your consultation request is already with the clinic. They will contact you soon.');
  const body = openModal({ title: 'Clinic consultation', body: `
    <div class="cl-hero">
      ${clinicLogoAnim()}
      <p class="cl-doc"><b>${CLINIC.doctor}</b></p>
      <p class="cl-creds">${CLINIC.creds.map(c => `<span>${c}</span>`).join('')}</p>
      <p class="cl-sub">Advice from our clinic, for ${isOnl(D) ? 'clients' : 'members'} of ${esc(D.gym?.name || 'Giants Gym')}. The clinic will call or WhatsApp you to arrange it.</p>
    </div>
    <form id="mb-cf" class="form cl-form" novalidate>
      <span class="lbl" id="cl-about">What is it about?</span>
      <div class="cl-topics" role="radiogroup" aria-labelledby="cl-about">${CLINIC.topics.map(([v, l, p], i) => `<label class="cl-topic"><input type="radio" name="topic" value="${v}" ${i === 0 ? 'checked' : ''}><span>${ic(p)}<b>${l}</b></span></label>`).join('')}</div>
      <label>Tell the doctor briefly<textarea name="note" rows="3" maxlength="400" dir="auto" placeholder="e.g. Diet for fat loss, I train 4 days a week"></textarea></label>
      <label>Best time to call <span class="muted small">(optional)</span><input name="when" maxlength="60" placeholder="e.g. after 6 pm"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn cl-btn" id="mb-cf-go">Send to the clinic</button></div>
      <p class="cl-foot">${clinicMark()} ${CLINIC.name}</p>
    </form>` });
  body.closest('.modal')?.classList.add('cl-sheet');
  body.querySelector('#mb-cf').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = f.note.value.trim();
    if (msg.length < 3) return toast('Tell the doctor briefly what you\'d like advice on', 'bad');
    await busy($('mb-cf-go'), 'Sending…', async () => {
      const note = `${f.topic.value}: ${msg}${f.when.value.trim() ? ` (best time: ${f.when.value.trim()})` : ''}`;
      const { error } = await sb.rpc('member_request', { p_kind: 'consult', p_note: note });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Sent to Dr Rasheed Wellness Clinic. They will contact you.', 'good'); load();
    });
  });
}
// the clinic's card (More tab): the clinic's look in small
function clinicCardHTML(D) {
  const waiting = (D.requests || []).some(r => r.kind === 'consult' && r.status === 'new');
  return `<section class="mb-card cl-card">
    ${clinicLogoAnim('in-view')}
    <p class="cl-sub">Nutrition, training and pain advice from ${CLINIC.doctor}.${plusLocked(D, 'consult') ? ` Part of ${esc(isOnl(D) ? (D.plus.packages.find(x => x.has.includes('consult')) || {}).name || 'another package' : plusName(D))}.` : ''}</p>
    ${waiting ? '<p class="cl-sent">✓ Request sent. The clinic will contact you.</p>'
      : plusLocked(D, 'consult') ? (isOnl(D) ? packBtn(D, (D.plus.packages.find(x => x.has.includes('consult')) || {}).key, 'See this package').replace('btn px-btn', 'btn btn-primary btn-block') : `<button class="btn btn-primary btn-block" data-plus-get>Get ${esc(plusName(D))}</button>`) : '<button class="btn cl-btn btn-block" data-consult>Ask for a consultation</button>'}
  </section>`;
}

/* ---------------- renew ---------------- */
function renewSheet(D) {
  const plans = D.plans || [];
  const body = openModal({ title: 'Renew membership', body: `
    <form id="mb-rn" class="form" novalidate>
      <span class="lbl">Choose a plan</span>
      <div class="mb-plans">${plans.map((p, i) => `<label class="plan-card"><input type="radio" name="plan" value="${p.id}" ${i === 0 && !D.membership.plan || p.name === D.membership.plan ? 'checked' : ''}>
        <span><b>${esc(p.name)}</b><span class="muted small">${p.months ? `${p.months} month${p.months > 1 ? 's' : ''}` : `${p.days} days`}${p.pt ? ' · with PT' : ''}</span></span><b class="num">${money(p.price)}</b></label>`).join('') || '<p class="muted">No plans listed. Please ask at reception.</p>'}</div>
      <span class="lbl">How will you pay?</span>
      <div class="seg mb-seg">${[['cash', 'Cash at desk'], ['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa'], ['bank_transfer', 'Bank']].map(([v, l], i) => `<label><input type="radio" name="method" value="${v}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div id="mb-online" hidden>
        <label>Transaction ID <span class="muted small">(optional)</span><input name="txn" maxlength="60" inputmode="text" placeholder="e.g. 0123456789"></label>
        <label>Payment screenshot<input type="file" name="proof" accept="image/*,application/pdf"></label>
        <p class="muted small">Ask reception for the gym's account number before you send money.</p>
      </div>
      <label>Message <span class="muted small">(optional)</span><textarea name="note" rows="2" maxlength="500" placeholder="e.g. I'll pay on Monday"></textarea></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mb-rn-go">Send request</button></div>
    </form>` });
  const f = body.querySelector('#mb-rn');
  const sync = () => { $('mb-online').hidden = f.method.value === 'cash'; };
  f.addEventListener('input', sync); sync();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (!f.plan?.value) return toast('Choose a plan', 'bad');
    await busy($('mb-rn-go'), 'Sending…', async () => {
      let proof = null;
      const file = f.method.value !== 'cash' ? f.proof.files[0] : null;
      if (file) {
        try { proof = await uploadProof(file); } catch (err) { return toast('Couldn\'t upload the screenshot: ' + err.message, 'bad'); }
      }
      const { error } = await sb.rpc('member_request', { p_kind: 'renewal', p_plan: f.plan.value, p_method: f.method.value, p_txn: f.txn.value || null, p_proof: proof, p_note: f.note.value || null });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Sent. Reception will confirm your renewal.', 'good'); load();
    });
  });
}
async function uploadProof(file) {
  const { data: folder, error } = await sb.rpc('my_member_folder');
  if (error || !folder) throw new Error(error?.message || 'not signed in');
  let blob = file, ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) {          // shrink big photos before upload
    try {
      const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); ext = 'jpg';
    } catch (_) { blob = file; }
  }
  if (blob.size > 6 * 1024 * 1024) throw new Error('the file is over 6 MB');
  const path = `${folder}/${Date.now()}.${ext.replace(/[^a-z0-9]/g, '') || 'jpg'}`;
  const { error: upErr } = await sb.storage.from('member-proofs').upload(path, blob, { contentType: blob.type || file.type || 'image/jpeg' });
  if (upErr) throw upErr;
  return path;
}
function ptSheet() {
  const body = openModal({ title: 'Ask for personal training', body: `
    <form id="mb-ptf" class="form" novalidate>
      <label>Your goal<textarea name="note" rows="3" maxlength="500" placeholder="e.g. Lose 8 kg, back pain, build muscle, train 4 days a week"></textarea></label>
      <p class="muted small">The trainer will contact you about timings and fees.</p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mb-pt-go">Send request</button></div>
    </form>` });
  body.querySelector('#mb-ptf').addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('mb-pt-go'), 'Sending…', async () => {
      const { error } = await sb.rpc('member_request', { p_kind: 'pt', p_note: e.target.note.value || null });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Request sent', 'good'); load();
    });
  });
}

/* ---------------- messages with the trainer (087, Giants Plus) ---------------- */
const coachOn = D => !SELF && !!D.plus?.coach && !plusBlocked(D) && !notInPack(D, 'coach');
const hasAnyPlan = D => D.member.pt || (D.workout || []).length || D.workout_locked || (D.diet || []).length || FD.diet?.has;
const deskOn = D => !SELF && !!D.plus?.desk && !plusBlocked(D);
// the chats this member has: their trainer (with a trainer or a plan) and reception (Giants Plus)
const myChats = D => [coachOn(D) && hasAnyPlan(D) && 'chat', deskOn(D) && (D.plus.on || (coachOn(D) && hasAnyPlan(D))) && 'desk'].filter(Boolean);
const CHAT_NOTE = { coach_message: 'chat', desk_message: 'desk' };       // which chat a notification belongs to
const coachBtnHTML = (D, topic) => coachOn(D) && !plusLocked(D, 'coach') ? `<button class="btn btn-ghost btn-block co-ask" data-coach="${topic}">${ic(PLUS_IC.coach)} Ask my trainer about this plan</button>` : '';
// on a plan the member can read: what Giants Plus adds (log it, talk to the trainer)
function planPlusHTML(D, kind) {
  const p = D.plus; if (!p || p.on || SELF || plusBlocked(D) || isOnl(D)) return '';
  const log = kind === 'diet' ? p.nutrition || p.diet : p.lifts; if (!log && !p.coach) return '';
  const what = [log && (kind === 'diet' ? 'Tick off each meal and see your calories and protein add up' : 'Log your weights and see your best lifts grow'), p.coach && 'Ask your trainer about this plan by message'].filter(Boolean);
  return `<section class="px-card px-plan" aria-label="${esc(plusName(D))}"><div class="px-top">${plusWordmark(D)}</div><h2 class="px-ph">Get more from this ${kind === 'diet' ? 'diet plan' : 'workout plan'}</h2>
    <ul class="px-ul">${what.map(x => `<li>${x}</li>`).join('')}</ul>
    <div class="px-buy">${Number(p.price) ? `<span class="px-price"><b>${money(p.price)}</b><small>a month</small></span>` : ''}${plusWaiting(D) ? '<p class="px-wait">✓ Request sent. Reception will confirm it.</p>' : `<button class="btn px-btn" data-plus-get>Get ${esc(plusName(D))}</button>`}</div></section>`;
}
const wireCoach = r => r.querySelectorAll('[data-coach]').forEach(b => b.addEventListener('click', () => { MB.topic = b.dataset.coach; openPage('chat'); }));
const CHATS = {
  chat: { get: () => sb.rpc('member_chat'), send: (t, ph, topic) => sb.rpc('member_chat_send', { p_body: t, p_topic: topic, ...(ph && { p_photo: ph }) }), del: 'chat_delete_photo' },
  desk: { get: () => sb.rpc('member_desk'), send: (t, ph) => sb.rpc('member_desk_send', { p_body: t, ...(ph && { p_photo: ph }) }), del: 'desk_delete_photo' },
};
const gymLogo = '<img class="ch-av" src="assets/giants-gym-logo.jpg" alt="">', trainerAv = n => n ? `<span class="ch-av">${esc(n.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</span>` : gymLogo;
const deskName = D => `${SECTION_LABEL[D.member.section] || 'Gym'} reception`;
let CHAT = null;
async function fillChat(quiet) {
  const box = $('mb-chat'), k = MB.page, K = CHATS[k]; if (!box || !K) return;
  if (CHAT && !CHAT.live) CHAT = null;
  const { data: c, error } = await chOpen(k === 'desk' ? 'm_desk' : 'm_chat', null, K.get).then(r => r, e => ({ error: e }));
  if (!box.isConnected) return;
  if (error) { if (!quiet) box.innerHTML = `<section class="mb-card"><p class="muted" style="margin:0">${/member_chat|member_desk|schema cache/i.test(error.message) ? 'Messages aren’t switched on yet.' : esc(errText(error))}</p></section>`; return; }
  if (k === 'chat' && !c.can) { box.innerHTML = '<section class="mb-card"><p style="margin:0">You can message a trainer once you have personal training or a plan from the gym.</p></section>'; return; }
  const lastIn = c.items.filter(x => !x.me).at(-1);
  if (lastIn && new Date(lastIn.at) > chatSeen(k)) { const t = +new Date(lastIn.at) + 5000; (MB.chatSeen ||= {})[k] = t; try { localStorage.setItem(SEEN_KEY[k], t); } catch (_) {} noteBadge(); }
  if (k === 'chat' && !quiet) fcTidy(c.items).then(ok => { if (ok) fillChat(true); });
  if (CHAT) return CHAT.set(c.items);
  const common = { full: true, onBack: () => $('mb-back')?.click(), folder: c.folder, del: K.del, reload: () => fillChat(true), canDel: x => x.me,
    ...(c.tools && { tools: true, react: (id, e) => chReact(k === 'desk' ? 'm_desk' : 'm_chat', null, id, e) }),
    send: async (t, topic, photo, _, more) => { const r = await (c.tools ? chSend(k === 'desk' ? 'm_desk' : 'm_chat', null, t, photo, topic, null, more) : K.send(t, photo, topic)); if (!r.error) await fillChat(true); return r; } };
  const help = 'For chest pain, fainting or an emergency, don’t wait for a reply here. Get medical help.';
  CHAT = chatMount(box, k === 'desk' ? { ...common, title: 'Gym Reception', nameOf: x => x.me ? '' : 'Gym Reception', sub: deskName(MB.data), avatar: gymLogo, placeholder: 'Message reception',
      quick: c.questions?.length ? c.questions : DESK_QUESTIONS.map(q => UR_ON ? urText(q) || q : q), empty: 'Ask about your fee, the timings, a locker or anything else at the gym.',
      intro: `Reception replies while the desk is open. ${help}<br>Only reception, the managers and the administrator can see this chat.` }
    : { ...common, title: c.trainer || 'Giants Gym', sub: c.trainer ? 'Your trainer' : 'Trainers', avatar: trainerAv(c.trainer),
      intro: `${help}${c.folder ? '<br>Only you, your trainer, the managers and the administrator can open this chat, its photos, files and voice messages.' : ''}`, empty: 'Ask about an exercise, a meal swap or how your plan is going.',
      placeholder: MB.topic === 'diet' ? 'Ask about your diet plan' : MB.topic === 'workout' ? 'Ask about your workout plan' : 'Message',
      showBy: x => !x.me && x.by && x.by !== c.trainer, topic: () => MB.topic || 'general' });
  CHAT.set(c.items, true);
}
// Messages: the member's chats, with the last line of each
function inboxHTML(D) {
  const W = MB.inbox || {}, lock = !D.plus?.on, row = (k, av, name, about, x, locked) => `<button type="button" class="cl-row" data-chat="${k}">${av}<span class="cl-main"><span class="cl-a"><strong>${esc(name)}</strong>${x?.at ? `<time class="${x.new ? 'new' : ''}">${chWhen(x.at)}</time>` : ''}</span>
    <span class="cl-b"><span class="cl-last" dir="auto">${x?.at ? `${x.me ? 'You: ' : ''}${esc(chLast(x.last))}` : locked ? `With ${esc(plusName(D))}` : about}</span>${x?.new ? `<b class="cl-n">${x.new}</b>` : ''}</span></span></button>`;
  const L = myChats(D);
  return `<section class="mb-card cl-list mb-inbox">${L.includes('chat') ? row('chat', trainerAv(W.trainer), W.trainer || 'My trainer', 'Ask about your workout or diet plan', W.coach, lock && D.plus.coach) : ''}
    ${L.includes('desk') ? row('desk', gymLogo, 'Gym Reception', 'Ask about fees, timings and lockers', W.desk, lock && D.plus.desk) : ''}</section>`;
}
async function fillInbox() {
  const { data } = await sb.rpc('member_chats').then(r => r, () => ({})); if (!data || MB.page !== 'inbox') return;
  MB.inbox = data; const el = root().querySelector('.mb-inbox'); if (el) { el.outerHTML = inboxHTML(MB.data); wireInbox(); }
}
const wireInbox = () => root().querySelectorAll('[data-chat]').forEach(b => b.addEventListener('click', () => openPage(b.dataset.chat, true)));
// live: the trainer's message, "Seen" and the bell arrive at once (089); without it the checks still catch up
let LIVE = null;
function liveStop() { CHAT = null; $('mb-fab')?.remove(); document.body.classList.remove('has-fab'); (LIVE || []).forEach(c => { try { sb.removeChannel(c); } catch (_) {} }); LIVE = null; }
function goLive(D) {
  if (SELF || LIVE || !D.member?.id) return;
  let t; const chat = () => { clearTimeout(t); t = setTimeout(chatLook, 150); }, f = `member_id=eq.${D.member.id}`;
  try {      // two links, so that one missing SQL file doesn't stop the other
    LIVE = [sb.channel('my-live').on('postgres_changes', { event: '*', schema: 'public', table: 'coach_messages', filter: f }, chat)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'member_notifications', filter: f }, () => noteLook()).subscribe(),
      sb.channel('my-desk').on('postgres_changes', { event: '*', schema: 'public', table: 'desk_messages', filter: f }, chat).subscribe()];
  } catch (_) {}
}
const chatLook = () => { if (document.hidden) return; if (CHATS[MB.page]) fillChat(true); else if (MB.page === 'inbox') fillInbox(); else noteLook(); };
setInterval(() => { if (CHATS[MB.page] || MB.page === 'inbox') chatLook(); }, 15000); document.addEventListener('visibilitychange', () => { if (CHATS[MB.page]) chatLook(); });

/* ---------------- my plan ---------------- */
function planHTML(D) {
  if (D.workout_locked) return lockedHTML(D, 'workout') + ((D.diet || []).length ? planHTML({ ...D, workout_locked: false }) : '');
  const W = (D.workout || [])[0], diet = (D.diet || []).filter(d => d.content), dietNew = (D.diet || []).length > diet.length;
  if (!W && !diet.length && !dietNew) return `<section class="mb-card"><p>${D.member.pt
    ? 'Your trainer is preparing your plan. It appears here once our medical supervisor has approved it.'
    : 'Workout and nutrition plans come with personal training. Your plan appears here once it is approved.'}</p>
    ${D.member.pt ? '' : '<button class="btn btn-primary btn-block" id="mb-pt">Ask for personal training</button>'}</section>`;
  let html = '';
  if (W) {
    const days = [...new Set(W.items.map(i => i.day))].sort((a, b) => a - b);
    if (!days.includes(MB.planDay)) MB.planDay = days[0] || 1;
    const name = d => (W.day_names || [])[d - 1] || `Day ${d}`;
    html += `<section class="mb-card">
      ${W.precautions ? `<p class="mb-note" style="margin-top:0"><b>Take care:</b> <bdi data-en>${esc(W.precautions)}</bdi></p>` : ''}
      <div class="seg seg-scroll mb-days-seg" role="tablist">${days.map(d => `<button data-day="${d}" aria-selected="${d === MB.planDay}">${esc(name(d))}</button>`).join('')}</div>
      ${workoutHTML(D, W)}
      ${!plusLocked(D, 'lifts') ? '<button class="btn btn-ghost btn-block lf-from-plan" id="lf-plan2">Open today’s log</button>' : ''}
      <details class="mb-about"><summary>About this plan</summary>
        <p data-en dir="auto"><b>${esc(W.name)}</b></p>
        <p class="muted small">${[W.goal, W.level, W.days_per_week && `${W.days_per_week} days a week`, W.weeks && `${W.weeks} weeks`].filter(Boolean).map(esc).join(' · ')}</p>
        ${W.notes ? `<p class="small" data-en dir="auto">${esc(W.notes)}</p>` : ''}
        <p class="muted small">Approved by the medical supervisor${W.approved_at ? ` · ${dayFmt(W.approved_at)}` : ''}</p></details>
    </section>${planPlusHTML(D, 'workout')}${coachBtnHTML(D, 'workout')}`;
  }
  if (dietNew) html += '<button class="mb-card my-link" data-go-diet><span><b>My diet plan</b><small>See your meals in the Food tab</small></span><span aria-hidden="true">›</span></button>';
  html += diet.map(d => `<section class="mb-card"><h2 data-en dir="auto">${esc(d.title)}</h2><p class="mb-diet" data-en dir="auto">${esc(d.content || '')}</p><p class="muted small">Nutrition plan · ${dayFmt(d.date)}</p></section>`).join('');
  return html;
}
// ---------- today's workout: tick off sets, rest timer starts by itself ----------
const setsOf = i => Math.max(1, Math.min(10, parseInt(i.sets, 10) || 3));
const woKey = (D, W) => `gg-m-sets:${D.member.today || isoLocal(Date.now())}:${W.id || W.name}:${MB.planDay}`;
const woLoad = k => { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch (_) { return new Set(); } };
const woSave = (k, set) => { try { localStorage.setItem(k, JSON.stringify([...set])); } catch (_) {} };
// The plan and the log are one: a set ticked in the plan is saved in the workout log with the weight and reps written above it,
// and a set ticked in the log is ticked here. Without a weight the tick still counts, it is just not logged.
const woEx = (D, i) => !i || plusLocked(D, 'lifts') || (SELF && !D.plus) ? null : lfExByName(i.exercise) || null;
const woRow = (items, x, k) => items.slice(0, x).filter(i => i.exercise.toLowerCase() === items[x].exercise.toLowerCase()).reduce((n, i) => n + setsOf(i), 0) + k;    // the same exercise twice in a day
function woVals(D, items, x) {     // what the boxes start with: typed now, else the last set today, else last time, else the plan
  const i = items[x], e = woEx(D, i); if (!e) return null;
  const typed = MB.woIn?.[`${MB.planDay}:${x}`]; if (typed) return typed;
  const logged = (lfByEx()[e.id] || {})[lfToday()] || [], last = lfLast(e.id, lfToday())?.sets || [], s = logged[logged.length - 1] || last[0];
  const fits = s && lfKind(s) === e.load ? s : {};
  return { kg: fits.kg ?? i.kg ?? '', p: fits.p ?? '', r: fits.r ?? (parseInt(i.reps, 10) || ''), min: fits.min ?? (e.load === 'time' ? parseInt(i.reps, 10) || '' : '') };
}
function woInHTML(D, items, x, done) {
  const v = woVals(D, items, x), e = v && woEx(D, items[x]); if (!v) return '';
  const box = (k, l, mode) => `<label>${l}<input data-woin="${k}" inputmode="${mode}" value="${esc(v[k] === '' ? '' : String(k === 'kg' ? Number(v[k]) || v[k] : v[k]))}" placeholder="–" autocomplete="off"></label>`;
  const was = lfLast(e.id, lfToday());
  return `<div class="wo-in">${e.load === 'time' ? box('min', 'Minutes', 'decimal') : `${e.load === 'kg' ? box('kg', 'Weight, kg', 'decimal') : e.load === 'plate' ? box('p', 'Plate number', 'numeric') : ''}${box('r', 'Reps', 'numeric')}`}</div>
    <p class="muted small wo-in-n">${was ? `Last time: ${was.sets.slice(0, 4).map(s => lfSetText(e.load, s)).join(', ')}.` : done.some(Boolean) ? '' : 'Write what you lift, then tick the set. It is saved in your log.'}</p>`;
}
let woQ = Promise.resolve();       // one save after the other, so quick ticks keep their order
// no internet in the gym: the sets stay on this phone and are saved when it is back (up to 7 days, as the log allows)
const woWaitKey = () => `gg-m-lift-wait:${MB.data?.member?.id}`;
const woWait = () => { try { return JSON.parse(localStorage.getItem(woWaitKey()) || '{}'); } catch (_) { return {}; } };
const woWaitSet = (id, day) => { const w = woWait(), k = `${day}|${id}`; if (day) w[k] = 1; try { localStorage.setItem(woWaitKey(), JSON.stringify(w)); } catch (_) {} };
const woWaitDone = (id, day) => { const w = woWait(); delete w[`${day}|${id}`]; try { localStorage.setItem(woWaitKey(), JSON.stringify(w)); } catch (_) {} };
const offline = e => !navigator.onLine || /failed to fetch|networkerror|load failed|network request/i.test(e?.message || '');
function woSaveLater(id, day, undo) {
  woQ = woQ.then(async () => {
    if (!LF.data || !lfEx(id)) return;
    const was = LF.day; LF.day = day; const rows = lfRowsOf(id), res = await lfSave(id, rows, true).catch(error => ({ error })); LF.day = was;
    if (!res?.error) { woWaitDone(id, day); return res; }
    if (offline(res.error)) { woWaitSet(id, day); if (!woSaveLater.told) { woSaveLater.told = true; toast('No internet. Your sets are kept on this phone and saved when it is back.'); } return; }
    woWaitDone(id, day); toast(errText(res.error), 'bad'); undo?.();
  }).catch(() => {});
  return woQ;
}
function woFlush() {
  if (!MB.data || !LF.data || !navigator.onLine || woFlush.on) return;
  const t = lfToday(), L = Object.keys(woWait()); if (!L.length) return; woFlush.on = true;
  L.forEach(k => { const [day, id] = k.split('|'); day < isoAdd(t, -7) || !lfEx(id) ? woWaitDone(id, day) : woSaveLater(id, day); });
  woQ.then(() => { woFlush.on = false; if (!Object.keys(woWait()).length) { woSaveLater.told = false; toast('Back online. Your sets are saved.', 'good'); if (MB.tab === 'training') { const y = scrollY; draw(); scrollTo(0, y); } } });
}
addEventListener('online', () => setTimeout(woFlush, 800));
function woLog(D, items, x, k, on) {
  const e = woEx(D, items[x]), v = e && { ...woVals(D, items, x) }; if (!e || !LF.data) return;
  const at = woRow(items, x, k), day = lfToday(); LF.day = day;
  const rows = lfRowsOf(e.id).map(r => ({ ...r })); while (rows.length <= at) rows.push({ kg: '', p: '', r: '', min: '', done: false });
  if (on && lfValid(e.load, v)) return toast(`${lfValid(e.load, v)}, to save this set in your log`);
  if (!on && !rows[at].done) return;
  rows[at] = on ? { ...v, done: true } : { ...rows[at], done: false }; lfSetRows(e.id, rows);
  woSaveLater(e.id, day, () => { const r = lfRowsOf(e.id).map(q => ({ ...q })); if (r[at]) { r[at].done = !on; lfSetRows(e.id, r); } }).then(res => {
    if (on && res?.pr) { LF.pr = { id: e.id, day, best: res.best, prev: res.prev }; toast(`New best! ${e.name}: ${lfBestText(e.load, res.best)}`, 'good'); buzz([40, 60, 40, 60, 140]); }
    if (res) woFlush();
  });
}
// the other way: a set ticked in the log is ticked in the plan
function woFromLog(D, e, k, on) {
  const W = (D.workout || [])[0]; if (!W || LF.day !== lfToday()) return;
  const items = W.items.filter(i => i.day === MB.planDay), key = woKey(D, W), done = woLoad(key);
  items.forEach((i, x) => { if (i.exercise.toLowerCase() !== e.name.toLowerCase()) return; const s = k - woRow(items, x, 0); if (s >= 0 && s < setsOf(i)) on ? done.add(`${x}-${s}`) : done.delete(`${x}-${s}`); });
  woSave(key, done);
}
// how far today's workout is, for the chosen day
function woProgress(D, W) {
  const items = W.items.filter(i => i.day === MB.planDay), done = woLoad(woKey(D, W));
  const sets = items.map((i, x) => Array.from({ length: setsOf(i) }, (_, k) => done.has(`${x}-${k}`)));
  return { items, sets, total: sets.flat().length, got: sets.flat().filter(Boolean).length };
}
// the day to train: the one already started or finished today, otherwise the one after the last finished day
const WO_LAST = 'gg-m-last-day';
function nextDay(D, W) {
  const days = [...new Set(W.items.map(i => i.day))].sort((a, b) => a - b), today = D.member.today || isoLocal(Date.now()), id = W.id || W.name;
  let last = null; try { last = JSON.parse(localStorage.getItem(WO_LAST) || 'null'); } catch (_) {}
  if (last?.id !== id || !days.includes(last.day)) last = null;
  const started = days.find(d => { try { return JSON.parse(localStorage.getItem(`gg-m-sets:${today}:${id}:${d}`) || '[]').length > 0 && !(last?.date === today && last.day === d); } catch (_) { return false; } });
  if (started) return started;
  if (!last) return days[0] || 1;
  return last.date === today ? last.day : days[(days.indexOf(last.day) + 1) % days.length];
}
// One exercise at a time: the current one large, the rest as short rows (tap one to do it now)
function workoutHTML(D, W) {
  const { items, sets, total, got } = woProgress(D, W), all = total && got === total;
  const fin = x => sets[x].every(Boolean);
  let cur = MB.exCur && MB.exCur.day === MB.planDay && items[MB.exCur.x] ? MB.exCur.x : items.findIndex((_, x) => !fin(x));
  const i = items[cur], n = i ? sets[cur].length : 0;
  const stat = (v, l) => v ? `<span><b>${esc(String(v))}</b>${l}</span>` : '';
  return `<div class="mb-wo-prog ${all ? 'all' : ''}" id="mb-wo-prog">
      <div class="mb-wo-bar"><i style="width:${total ? (got / total * 100).toFixed(1) : 0}%"></i></div>
      <span><b>${got}</b> of ${total} sets</span>${got ? '<button class="link-btn" id="mb-wo-reset">Start again</button>' : ''}</div>
    ${all ? `<p class="mb-wo-done">Workout done. Well trained, ${esc(first(D.member.name))}! Log your weight in Progress if you weighed today.</p>` : ''}
    ${i ? `<section class="mb-now" aria-label="Current exercise">
      <small>Exercise ${cur + 1} of ${items.length}</small>
      <h3>${esc(i.exercise)}</h3>
      <p class="mb-now-st">${stat(i.sets, 'sets')}${stat(i.reps, 'reps')}${stat(i.kg, 'kg')}${stat(i.rest, 's rest')}</p>
      ${i.notes ? `<p class="ex-note">${esc(i.notes)}</p>` : ''}
      ${woInHTML(D, items, cur, sets[cur])}<div class="ex-sets big" role="group" aria-label="Sets of ${esc(i.exercise)}">${sets[cur].map((on, k) => `<button class="set ${on ? 'on' : ''}" data-set="${cur}-${k}" data-rest="${Number(i.rest) || 0}" data-ex="${esc(i.exercise)}" aria-pressed="${on}" aria-label="Set ${k + 1} of ${n}${on ? ', done' : ''}">${on ? ic('<path d="m5 12.5 4.5 4.5L19 7.5"/>') : k + 1}</button>`).join('')}</div>
      ${got ? '' : '<p class="muted small mb-wo-tip">Tap a set when you finish it. The rest timer starts by itself.</p>'}
      ${feelHTML(woEx(D, i), sets[cur].filter(Boolean).length)}
      ${trainBtnsHTML(i.exercise, i.reps) || ''}${fcBtnHTML(i.exercise)}
      ${!vidFor(i.exercise).length && i.video ? `<a class="small" href="${esc(i.video)}" target="_blank" rel="noopener">▶ How to do it</a>` : ''}
    </section>` : ''}
    ${items.length > (i ? 1 : 0) ? `<ol class="mb-rest-list">${items.map((e, x) => x === cur ? '' : `<li><button type="button" data-ex-go="${x}" class="${fin(x) ? 'fin' : ''}">
        <i aria-hidden="true">${fin(x) ? ic('<path d="m5 12.5 4.5 4.5L19 7.5"/>') : x + 1}</i><b>${esc(e.exercise)}</b><span>${fin(x) ? 'Done' : sets[x].some(Boolean) ? `${sets[x].filter(Boolean).length} of ${sets[x].length}` : `${sets[x].length} × ${esc(e.reps || '–')}`}</span></button></li>`).join('')}</ol>` : ''}`;
}
// rest timer: a ring that counts down above the menu; buzzes when it's time for the next set
const REST = { end: 0, total: 0, t: null };
// My workout: a longer rest after the last set of an exercise, 2–5 minutes (remembered on this phone)
const exRestMin = () => { const n = Number((() => { try { return localStorage.getItem('gg-m-exrest'); } catch (_) { return 0; } })()); return n >= 2 && n <= 5 ? n : 2; };
function restStart(sec, label, between) {
  clearInterval(REST.t);
  REST.total = sec; REST.end = Date.now() + sec * 1000;
  let el = $('mb-rest');
  if (!el) { el = document.createElement('div'); el.id = 'mb-rest'; el.className = 'mb-rest'; el.setAttribute('role', 'timer'); document.body.append(el); }
  el.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" class="trk"/><circle cx="24" cy="24" r="20" class="val" id="mb-rest-arc" transform="rotate(-90 24 24)"/></svg>
    <span class="mb-rest-txt"><b id="mb-rest-s">${sec}</b><small>${between ? 'Rest before ' : 'Rest · '}${esc(label)}</small></span>
    <button class="btn btn-ghost sm" id="mb-rest-add">+15s</button><button class="btn btn-ghost sm" id="mb-rest-skip">Skip</button>
    ${between ? `<div class="mb-rest-min" role="group" aria-label="Rest between exercises">${[2, 3, 4, 5].map(n => `<button type="button" data-exmin="${n}" aria-pressed="${n * 60 === sec}">${n} min</button>`).join('')}</div>` : ''}`;
  el.classList.toggle('between', !!between);
  el.querySelectorAll('[data-exmin]').forEach(b => b.onclick = () => { try { localStorage.setItem('gg-m-exrest', b.dataset.exmin); } catch (_) {} restStart(Number(b.dataset.exmin) * 60, label, true); });
  el.classList.remove('ding'); el.hidden = false; requestAnimationFrame(() => el.classList.add('show'));
  $('mb-rest-add').onclick = () => { REST.end += 15000; REST.total += 15; tick(); };
  $('mb-rest-skip').onclick = () => restStop();
  const C = 2 * Math.PI * 20;
  const tick = () => {
    const left = Math.max(0, Math.ceil((REST.end - Date.now()) / 1000));
    const s = $('mb-rest-s'), arc = $('mb-rest-arc'); if (!s) return clearInterval(REST.t);
    s.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : left;
    arc.setAttribute('stroke-dasharray', `${(C * left / Math.max(1, REST.total)).toFixed(1)} ${C.toFixed(1)}`);
    if (left <= 0) {
      clearInterval(REST.t); el.classList.add('ding'); s.textContent = 'Go'; buzz([180, 90, 180]);
      try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.15, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + .4); o.start(); o.stop(a.currentTime + .4); } catch (_) {}
      setTimeout(restStop, 2500);
    }
  };
  tick(); REST.t = setInterval(tick, 250);
}
function restStop() { clearInterval(REST.t); const el = $('mb-rest'); if (el) { el.classList.remove('show'); setTimeout(() => { el.hidden = true; }, 250); } }

function wirePlan() {
  root().querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => { MB.planDay = Number(b.dataset.day); MB.dayPicked = true; MB.exCur = null; draw(); }));
  const D = MB.data, W = (D.workout || [])[0];
  if (W) {
    const key = woKey(D, W);
    root().querySelectorAll('[data-set]').forEach(b => b.addEventListener('click', () => {
      const done = woLoad(key), id = b.dataset.set, on = !done.has(id);
      on ? done.add(id) : done.delete(id); woSave(key, done); buzz(on ? 12 : 6);
      const it = W.items.filter(i => i.day === MB.planDay), ex = Number(id.split('-')[0]);
      woLog(D, it, ex, Number(id.split('-')[1]), on);
      const finished = Array.from({ length: setsOf(it[ex]) }, (_, k) => done.has(`${ex}-${k}`)).every(Boolean);
      MB.exCur = on && finished ? null : { day: MB.planDay, x: ex };        // finished: move on to the next one
      if (on && it.every((i, x) => Array.from({ length: setsOf(i) }, (_, k) => done.has(`${x}-${k}`)).every(Boolean)))
        try { localStorage.setItem(WO_LAST, JSON.stringify({ id: W.id || W.name, day: MB.planDay, date: D.member.today || isoLocal(Date.now()) })); } catch (_) {}
      const y = scrollY; draw(); scrollTo(0, y);
      if (on && finished) root().querySelector('.mb-now')?.classList.add('next');
      const nb = root().querySelector(`[data-set="${id}"]`); if (on && nb) { nb.classList.add('pop'); nb.focus({ preventScroll: true }); }
      const rest = Number(b.dataset.rest);
      const items = W.items.filter(i => i.day === MB.planDay), allDone = items.every((i, x) => Array.from({ length: setsOf(i) }, (_, k) => done.has(`${x}-${k}`)).every(Boolean));
      const x = Number(id.split('-')[0]), exDone = Array.from({ length: setsOf(items[x]) }, (_, k) => done.has(`${x}-${k}`)).every(Boolean);
      const next = items.find((i, j) => j !== x && !Array.from({ length: setsOf(i) }, (_, k) => done.has(`${j}-${k}`)).every(Boolean));
      if (on && SELF && exDone && !allDone) restStart(exRestMin() * 60, next ? next.exercise : 'the next exercise', true);   // finished an exercise
      else if (on && rest > 0 && !allDone) restStart(rest, exDone && next ? `Next: ${next.exercise}` : b.dataset.ex); else if (allDone) { restStop(); buzz([40, 60, 40, 60, 120]); }
    }));
    root().querySelectorAll('[data-woin]').forEach(inp => inp.addEventListener('input', () => {
      const x = Number(root().querySelector('[data-set]')?.dataset.set.split('-')[0]), items = W.items.filter(i => i.day === MB.planDay);
      (MB.woIn ||= {})[`${MB.planDay}:${x}`] = { ...woVals(D, items, x), [inp.dataset.woin]: inp.value.replace(',', '.').trim() };
    }));
    trainWire(root(), (b, got) => {      // the set done with the player: write the reps and tick the next set
      const nb = [...root().querySelectorAll('[data-set]')].find(x => !x.classList.contains('on')), r = root().querySelector('[data-woin="r"]'); if (!nb) return toast('All sets of this exercise are done', 'good');
      if (r) { r.value = got; r.dispatchEvent(new Event('input', { bubbles: true })); } nb.click();
    });
    if (!plusLocked(D, 'lifts')) feelLoad(); if (!plusLocked(D, 'coach')) fcAsk();
    if (!LF.data && !LF.err && !plusLocked(D, 'lifts')) lfLoad();
    woFlush();
    $('mb-wo-reset')?.addEventListener('click', () => { woSave(key, new Set()); MB.exCur = null; restStop(); draw(); });
    root().querySelectorAll('[data-ex-go]').forEach(b => b.addEventListener('click', () => {
      MB.exCur = { day: MB.planDay, x: Number(b.dataset.exGo) }; draw();
      root().querySelector('.mb-now')?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
    }));
  }
  $('mb-pt')?.addEventListener('click', () => ptSheet());
  $('lf-plan2')?.addEventListener('click', async () => { if (!LF.data) await lfLoad(); LF.day = lfToday(); lfStartPlan(); });
}

/* ---------------- training: my plan + exercise videos ---------------- */
const vLang = v => v.language || 'en';
const VL_SHORT = { en: 'English', ur: 'اردو', both: 'English + اردو' };
const langOk = v => MB.vlang === 'all' || vLang(v) === MB.vlang || vLang(v) === 'both';
// All live videos for an exercise in the plan
const vidFor = name => !name ? [] : (MB.videos || []).filter(v => v.exercise && v.exercise.toLowerCase() === String(name).toLowerCase());
// One button in the member's language; if they haven't picked one (or it's missing), one button per language
function howtoHTML(name, kind) {
  const vs = vidFor(name).filter(v => !kind || (v.kind || 'lesson') === kind), mine = vs.find(v => MB.vlang !== 'all' && (vLang(v) === MB.vlang || vLang(v) === 'both'));
  if (mine) return `<button class="btn btn-ghost sm mb-howto" data-vplay="${mine.id}">▶ ${MB.vlang === 'ur' ? 'دیکھیں کیسے کرنا ہے' : 'Watch how to do it'}</button>`;
  const by = {}; vs.forEach(v => { by[vLang(v)] = by[vLang(v)] || v; });
  const keys = Object.keys(by);
  if (keys.length === 1) return `<button class="btn btn-ghost sm mb-howto" data-vplay="${by[keys[0]].id}">▶ Watch how to do it${keys[0] === 'ur' ? ' (اردو)' : ''}</button>`;
  return `<span class="mb-howto-row">${['en', 'ur', 'both'].filter(k => by[k]).map(k => `<button class="btn btn-ghost sm mb-howto" data-vplay="${by[k].id}">▶ ${k === 'ur' ? 'اردو' : k === 'en' ? 'English' : 'Watch'}</button>`).join('')}</span>`;
}
const ytId = u => (String(u || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/) || [])[1] || null;
const vDur = s => s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '';
async function loadVideos() {
  const { data, error } = await sb.rpc('member_videos_list');
  if (error) { MB.videos = []; MB.vErr = /member_videos_list|schema cache|function/i.test(error.message) ? 'soon' : errText(error); return; }
  MB.videos = data || []; MB.vErr = null;
  const paths = MB.videos.filter(v => v.thumb_path).map(v => v.thumb_path);
  if (paths.length) {
    const { data: urls } = await sb.storage.from('member-videos').createSignedUrls(paths, 6 * 3600);
    (urls || []).forEach(u => { const v = MB.videos.find(x => x.thumb_path === u.path); if (v) v.thumb = u.signedUrl; });
  }
  MB.videos.forEach(v => { const y = ytId(v.video_url); if (y && !v.thumb) v.thumb = `https://i.ytimg.com/vi/${y}/hqdefault.jpg`; });
}
function trainingHTML(D) {
  const hasPlan = (D.workout || []).length || (D.diet || []).length;
  if (!MB.sub || MB.sub === 'videos') MB.sub = MB.sub === 'videos' ? 'lib' : hasPlan ? 'plan' : 'lib';
  const home = !plusBlocked(D) && (D.plus?.home || SELF);
  if (MB.sub === 'home' && !home) MB.sub = hasPlan ? 'plan' : 'lib';
  const subs = [['plan', 'My plan'], ...(home ? [['home', 'At home']] : []), ['lib', 'Exercises'], ['log', 'Log'], ['bests', 'Bests']];
  return `<h1 class="mb-h">Training</h1>${isLady(D) ? ladyHeroHTML(D) : ''}
    <div class="seg mb-sub mb-sub4 ${home ? 'mb-sub5' : ''}" role="tablist">${subs.map(([k, l]) => `<button data-sub="${k}" aria-selected="${MB.sub === k}">${l}</button>`).join('')}</div>
    ${MB.sub === 'plan' ? planHTML(D) : MB.sub === 'home' ? hwHTML(D) : MB.sub === 'log' ? lfLogHTML(D) : MB.sub === 'bests' ? lfBestsHTML(D) : lfLibHTML(D)}`;
}
function videosHTML() {
  if (plusLocked(MB.data, 'videos')) return lockedHTML(MB.data, 'videos');
  if (MB.videos === null) return '<section class="mb-card"><p class="muted">Loading videos…</p></section>';
  if (MB.vErr) return `<section class="mb-card"><p class="muted">${MB.vErr === 'soon' ? 'Exercise videos are coming soon.' : esc(MB.vErr)}</p></section>`;
  if (!MB.videos.length) return '<section class="mb-card"><p class="muted">No videos yet. Your trainers will add exercise videos here.</p></section>';
  const hasEn = MB.videos.some(v => vLang(v) === 'en'), hasUr = MB.videos.some(v => vLang(v) === 'ur');
  const pool = MB.videos.filter(langOk);
  const cats = ['All', ...new Set(pool.map(v => v.category))];
  if (!cats.includes(MB.vcat)) MB.vcat = 'All';
  const q = MB.vq.toLowerCase();
  const list = pool.filter(v => (MB.vcat === 'All' || v.category === MB.vcat) && (!q || `${v.title} ${v.exercise || ''} ${v.category}`.toLowerCase().includes(q)));
  return `${hasEn && hasUr || MB.vlang !== 'all' ? `<div class="seg mb-lang" role="tablist" aria-label="Video language">${[['all', 'All'], ['en', 'English'], ['ur', 'اردو']].map(([k, l]) => `<button data-vlang="${k}" aria-selected="${MB.vlang === k}" ${k === 'ur' ? 'lang="ur"' : ''}>${l}</button>`).join('')}</div>` : ''}
    <input class="mb-search" id="mb-vq" type="search" placeholder="Search videos, e.g. squat" value="${esc(MB.vq)}">
    <div class="chips mb-vcats">${cats.map(c => `<button class="chip ${MB.vcat === c ? 'on' : ''}" data-vcat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    ${list.length ? `<div class="mb-vgrid">${list.map(v => `<button class="mb-vcard" data-vplay="${v.id}">
        <span class="mb-vthumb" ${v.thumb ? `style="background-image:url('${esc(v.thumb)}')"` : ''}><span class="mv-play">▶</span>${v.duration ? `<span class="mv-dur">${vDur(v.duration)}</span>` : ''}</span>
        <span class="mb-vtxt"><b dir="auto">${esc(v.title)}</b><span class="muted small">${esc(v.category)}${v.pt ? ' · PT' : ''}</span></span>${hasUr ? `<span class="mb-vlang ${vLang(v)}">${VL_SHORT[vLang(v)]}</span>` : ''}</button>`).join('')}</div>`
      : `<p class="muted">${MB.vlang === 'ur' && !q ? 'No Urdu videos here yet.' : MB.vlang === 'en' && !q ? 'No English videos here yet.' : 'No videos match.'}</p>`}`;
}
async function playVideo(id) {
  const v = (MB.videos || []).find(x => x.id === id); if (!v) return;
  const notes = `${v.exercise ? `<p class="muted small" style="margin:.7rem 0 0">Exercise: ${esc(v.exercise)}</p>` : ''}${v.description ? `<p class="mb-diet" dir="auto" style="margin-top:.5rem">${esc(v.description)}</p>` : ''}`;
  const y = ytId(v.video_url);
  if (y) return openModal({ title: esc(v.title), wide: true, body: `<div class="mv-frame"><iframe src="https://www.youtube-nocookie.com/embed/${y}?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(v.title)}"></iframe></div>${notes}` });
  if (!v.video_path) return window.open(v.video_url, '_blank', 'noopener');
  const { data, error } = await sb.storage.from('member-videos').createSignedUrl(v.video_path, 4 * 3600);
  if (error) return toast(errText(error), 'bad');
  openModal({ title: esc(v.title), wide: true, body: `<video class="mv-video" src="${esc(data.signedUrl)}" controls autoplay playsinline ${v.thumb ? `poster="${esc(v.thumb)}"` : ''}></video>${notes}` });
}
function wireTraining(D) {
  wireCoach(root()); root().querySelector('[data-go-diet]')?.addEventListener('click', () => { FD.view = 'plan'; go('food'); });
  wirePlus(D); if (isLady(D)) wireLadyHero();
  root().querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () => { MB.sub = b.dataset.sub; draw(); }));
  if (MB.sub === 'plan') wirePlan(D); else if (MB.sub === 'home') hwWire(D); else lfWire(D);
  root().querySelectorAll('[data-vlang]').forEach(b => b.addEventListener('click', () => { MB.vlang = b.dataset.vlang; try { localStorage.setItem('gg-m-vlang', MB.vlang); } catch (_) {} draw(); }));
  root().querySelectorAll('[data-vcat]').forEach(b => b.addEventListener('click', () => { MB.vcat = b.dataset.vcat; draw(); }));
  root().querySelectorAll('[data-vplay]').forEach(b => b.addEventListener('click', () => playVideo(b.dataset.vplay)));
  const q = $('mb-vq');
  if (q) q.addEventListener('input', debounce(() => { MB.vq = q.value; const pos = q.selectionStart; draw(); const n = $('mb-vq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 300));
  if (MB.videos === null && !plusLocked(D, 'videos')) loadVideos().then(() => { if (MB.tab === 'training') draw(); });
}

/* ---------------- progress ---------------- */
function weightChart(rows) {
  const pts = rows.filter(r => r.weight != null).slice(-20);
  if (pts.length < 2) return '<p class="muted small">Log your weight a few times to see your chart.</p>';
  const W = 320, H = 140, P = 28, ys = pts.map(r => Number(r.weight)), lo = Math.floor(Math.min(...ys) - 1), hi = Math.ceil(Math.max(...ys) + 1);
  const x = i => P + (i * (W - P - 10)) / (pts.length - 1), y = v => 10 + ((hi - v) * (H - 30)) / (hi - lo || 1);
  const line = pts.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(Number(r.weight)).toFixed(1)}`).join('');
  const d0 = ys[0], d1 = ys[ys.length - 1], diff = (d1 - d0).toFixed(1);
  return `<div class="mb-chart-head"><span class="mb-kg"><b>${d1}</b>kg</span><span class="mb-diff ${diff < 0 ? 'down' : diff > 0 ? 'up' : ''}">${diff > 0 ? '+' : ''}${diff} kg since ${dayFmt(pts[0].date)}</span></div>
    <p class="mb-chart-tip muted small">Tap a point to see that day.</p>
    <svg class="mb-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight from ${d0} to ${d1} kg">
      <text x="2" y="${y(hi) + 4}" class="ax">${hi}</text><text x="2" y="${y(lo) + 4}" class="ax">${lo}</text>
      <line x1="${P}" x2="${W - 10}" y1="${y(lo)}" y2="${y(lo)}" class="grid"/>
      <path d="${line} L${x(pts.length - 1).toFixed(1)},${y(lo)} L${x(0).toFixed(1)},${y(lo)} Z" class="area"/>
      <path d="${line}" class="ln"/>${pts.map((r, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(Number(r.weight)).toFixed(1)}" r="3.5" class="pt ${i === pts.length - 1 ? 'on' : ''}"/><circle cx="${x(i).toFixed(1)}" cy="${y(Number(r.weight)).toFixed(1)}" r="14" class="hit" data-pt data-w="${r.weight}" data-d="${r.date}" tabindex="0"><title>${r.weight} kg</title></circle>`).join('')}
      <text x="${P}" y="${H - 4}" class="ax">${new Date(pts[0].date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text>
      <text x="${W - 10}" y="${H - 4}" class="ax" text-anchor="end">${new Date(pts[pts.length - 1].date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text></svg>`;
}
function progressHTML(D) {
  const rows = D.progress || [];
  return `<h1 class="mb-h">Progress</h1>
    <section class="mb-card">${weightChart(rows)}</section>
    <section class="mb-card"><h2>Log today</h2>
      <form id="mb-log" class="form" novalidate>
        <div class="mb-stepper"><span class="lbl">Weight (kg)</span>
          <div class="mb-step-row"><button type="button" class="mb-step" data-step="-0.5" aria-label="Minus half a kilo">−</button>
            <input name="weight" id="mb-weight" type="number" inputmode="decimal" step="0.1" min="20" max="350" value="${(rows.filter(r => r.weight != null).slice(-1)[0] || {}).weight ?? ''}" placeholder="0.0" aria-label="Weight in kilos">
            <button type="button" class="mb-step" data-step="0.5" aria-label="Plus half a kilo">+</button></div>
          <span class="muted small">Starts at your last weight. Tap − or + in half kilos, or type it.</span></div>
        <label>Date<input name="date" type="date" value="${D.member.today}" max="${D.member.today}"></label>
        <details class="mb-more-m"><summary>More measurements (optional)</summary>
          <div class="grid2"><label>Waist (cm)<input name="waist" type="number" inputmode="decimal" step="0.1"></label><label>Chest (cm)<input name="chest" type="number" inputmode="decimal" step="0.1"></label>
            <label>Arms (cm)<input name="arms" type="number" inputmode="decimal" step="0.1"></label><label>Thighs (cm)<input name="thighs" type="number" inputmode="decimal" step="0.1"></label>
            <label>Body fat %<input name="fat" type="number" inputmode="decimal" step="0.1"></label></div></details>
        <button class="btn btn-primary btn-block" id="mb-log-go">Save</button>
      </form>
      <p class="muted small">Your trainer can see these to adjust your plan.</p></section>
    ${rows.length ? `<section class="mb-card"><h2>History</h2><table class="table compact"><thead><tr><th>Date</th><th class="num">Weight</th><th class="num">Waist</th></tr></thead><tbody>
      ${rows.slice().reverse().slice(0, 30).map(r => `<tr><td>${dayFmt(r.date)}</td><td class="num">${r.weight ?? '—'}</td><td class="num">${r.waist ?? '—'}</td></tr>`).join('')}</tbody></table></section>` : ''}`;
}
function wireProgress() {
  const w = $('mb-weight');
  root().querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => {
    const v = Math.max(20, Math.min(350, (Number(w.value) || 0) + Number(b.dataset.step)));
    w.value = v.toFixed(1); buzz(6); w.classList.remove('bump'); void w.offsetWidth; w.classList.add('bump');
  }));
  // tap a point on the chart to read it
  const tip = root().querySelector('.mb-chart-tip');
  root().querySelectorAll('.mb-chart [data-pt]').forEach(c => c.addEventListener('click', () => {
    root().querySelectorAll('.mb-chart .pt.on').forEach(x => x.classList.remove('on'));
    const dot = c.previousElementSibling; dot?.classList.add('on');
    if (tip) tip.innerHTML = `<b>${c.dataset.w} kg</b> on ${dayFmt(c.dataset.d)}`;
    buzz(5);
  }));
  $('mb-log')?.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, n = k => f[k].value === '' ? null : Number(f[k].value);
    if (n('weight') == null && ['waist', 'chest', 'arms', 'thighs', 'fat'].every(k => n(k) == null)) return toast('Enter your weight', 'bad');
    await busy($('mb-log-go'), 'Saving…', async () => {
      const { error } = await sb.rpc('member_log_measure', { p_date: f.date.value || null, p_weight: n('weight'), p_waist: n('waist'), p_chest: n('chest'), p_arms: n('arms'), p_thighs: n('thighs'), p_fat: n('fat') });
      if (error) return toast(errText(error), 'bad');
      toast('Saved', 'good'); load();
    });
  });
}

/* ---------------- receipts ---------------- */
function receiptsHTML(D) {
  const P = D.payments || [];
  return `${P.length ? `<ul class="mb-list">${P.map(p => `<li><button data-rc="${p.id}"><span><b>${money(p.amount)}</b> <span class="muted small">${METHOD_LABEL[p.method] || p.method}</span><br>
        <span class="muted small">${dayFmt(p.paid_at)}${p.plan ? ` · ${esc(p.plan)}` : ''}</span></span><span class="muted small">No. ${esc(p.receipt_no)} ›</span></button></li>`).join('')}</ul>`
      : '<section class="mb-card"><p class="muted">No payments yet.</p></section>'}`;
}
function wireReceipts(D) {
  root().querySelectorAll('[data-rc]').forEach(b => b.addEventListener('click', () => {
    const p = D.payments.find(x => x.id === b.dataset.rc), m = D.member;
    const body = openModal({ title: `Receipt No. ${esc(p.receipt_no)}`, body: `
      <div class="receipt print-area" id="receipt">
        <div class="rc-head"><img src="assets/giants-gym-logo.jpg" alt=""><div><strong>${esc(D.gym?.name || 'Giants Gym')}</strong><span>Payment receipt</span></div>
          <div class="rc-no">No. ${esc(p.receipt_no)}<span>${new Date(p.paid_at).toLocaleDateString('en-GB')}</span></div></div>
        <dl class="rc-rows">
          <div><dt>Member</dt><dd>${esc(m.name)} <span class="muted">${esc(m.code || '')}</span></dd></div>
          <div><dt>Section</dt><dd>${SECTION_LABEL[m.section] || ''}</dd></div>
          ${p.plan ? `<div><dt>Plan</dt><dd>${esc(p.plan)}</dd></div><div><dt>Period</dt><dd>${dayFmt(p.start_date)} – ${dayFmt(p.end_date)}</dd></div>` : ''}
          <div class="rc-total"><dt>Paid (${METHOD_LABEL[p.method] || p.method})</dt><dd>${money(p.amount)}</dd></div>
          ${p.txn_ref ? `<div><dt>Transaction ID</dt><dd>${esc(p.txn_ref)}</dd></div>` : ''}
        </dl>
        ${receiptQR()}
        <p class="rc-foot">Thank you for training with us</p>
      </div>
      <div class="btn-row end"><button class="btn btn-primary" id="mb-print">Save / print</button><button class="btn btn-ghost" data-close>Close</button></div>` });
    body.querySelector('#mb-print').addEventListener('click', () => window.print());
  }));
}

/* ---------------- more ---------------- */
/* ---------------- notifications on the member's phone (068) ---------------- */
const NOTE = { list: null };
const noteSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const iosNeedsInstall = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !isStandalone();
const noteUnb64 = s => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(t + '='.repeat((4 - t.length % 4) % 4)), c => c.charCodeAt(0)); };
function noteAskHTML() {
  if (!noteSupported() && !iosNeedsInstall()) return '';
  if (noteSupported() && Notification.permission !== 'default') return '';
  let later = 0; try { later = Number(localStorage.getItem('gg-mnote-ask') || 0); } catch (_) {}
  if (Date.now() - later < 7 * 864e5) return '';
  return `<section class="mb-card mb-note-ask" id="mb-note-ask">
    <div class="mb-note-ask-ic" aria-hidden="true">${ic('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>')}</div>
    <div><h2>Turn on notifications</h2><p class="small">Get your trainer’s messages, a reminder 3 days before your plan ends, your receipts and new videos.</p>
      ${iosNeedsInstall() ? '<p class="small muted">On iPhone: first tap <b>Share → Add to Home Screen</b>, then open the app from your Home Screen.</p>' : `<div class="btn-row"><button class="btn btn-primary sm" id="mb-note-on">Turn on</button><button class="btn btn-ghost sm" id="mb-note-later">Not now</button></div>`}</div>
  </section>`;
}
async function noteKey() {
  let k = null; try { k = localStorage.getItem('gg-push-key'); } catch (_) {}
  if (k) return k;
  const r = await fetch(`${window.GG_CONFIG.SUPABASE_URL}/functions/v1/gym-push?key=1`, { headers: { apikey: window.GG_CONFIG.SUPABASE_KEY } });
  if (!r.ok) throw new Error(`Phone notifications aren’t set up at the gym yet (code ${r.status}). Please tell reception.`);
  k = (await r.json()).key; try { localStorage.setItem('gg-push-key', k); } catch (_) {}
  return k;
}
// ask the phone, register it, and say so
async function noteTurnOn(btn) {
  if (iosNeedsInstall()) return toast('On iPhone, add the app to your Home Screen first (Share → Add to Home Screen).', 'bad');
  if (!noteSupported()) return toast('This phone’s browser can’t show notifications. Try Chrome.', 'bad');
  const run = async () => {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast(perm === 'denied' ? 'Notifications are blocked. Allow them in your phone’s settings for this app.' : 'Notifications not turned on', 'bad');
    try { await noteRegister(); toast('Notifications are on ✓', 'good'); buzz(10); }
    catch (e) { return toast(String(e.message || e), 'bad'); }
    $('mb-note-ask')?.remove(); if (MB.tab === 'more') fillNotes();
  };
  btn ? await busy(btn, 'Turning on…', run) : await run();
}
async function noteRegister() {
  const reg = await navigator.serviceWorker.ready, key = await noteKey();
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options?.applicationServerKey) {
    const a = new Uint8Array(sub.options.applicationServerKey), b = noteUnb64(key);
    if (a.length !== b.length || a.some((v, i) => v !== b[i])) { await sub.unsubscribe().catch(() => {}); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: noteUnb64(key) });
  const j = sub.toJSON(), dev = /android/i.test(navigator.userAgent) ? 'Android' : /iphone|ipad/i.test(navigator.userAgent) ? 'iPhone' : 'Phone';
  const { error } = await sb.rpc('member_push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: dev + ' · member app' });
  if (error) throw new Error(/does not exist|schema cache/i.test(error.message) ? 'Notifications are not ready at the gym yet.' : errText(error));
}
async function noteLoad() {
  const { data, error } = await sb.from('member_notifications').select('id, kind, title, body, link, created_at, read_at').order('created_at', { ascending: false }).limit(30);
  NOTE.list = error ? null : (data || []);
  return NOTE.list;
}
// messages already read in the chat don't count on the bell
const SEEN_KEY = { chat: 'gg-m-chatseen', desk: 'gg-m-deskseen' };
const chatSeen = k => { let t = MB.chatSeen?.[k] || 0; try { t = Math.max(t, Number(localStorage.getItem(SEEN_KEY[k])) || 0); } catch (_) {} return new Date(t); };
const bellLabel = n => n ? `Notifications, ${n} new` : 'Notifications';
const bellHTML = () => `<button type="button" class="mb-bell" id="mb-bell" aria-label="${bellLabel(MB.newNotes || 0)}">${ic(MORE_IC.notes)}<em id="mb-bell-n" ${MB.newNotes ? '' : 'hidden'}>${MB.newNotes > 9 ? '9+' : MB.newNotes || ''}</em></button>`;
document.addEventListener('click', e => { if (e.target.closest?.('#mb-bell') && MB.data) openPage('notes'); });
// the number on the bell and on More; anything that arrived since the last look also pops up on screen
async function noteBadge() {
  if (SELF) return;
  const list = await noteLoad(); if (!list) return;
  const fresh = list.filter(x => !x.read_at && !(CHAT_NOTE[x.kind] && new Date(x.created_at) <= chatSeen(CHAT_NOTE[x.kind]))), n = fresh.length, b = document.querySelector('#mb-tabs [data-tab=more]');
  if (b) { b.classList.toggle('has-dot', n > 0); b.setAttribute('aria-label', n ? `More, ${n} new notification${n === 1 ? '' : 's'}` : 'More'); }
  const isNew = NOTE.seen ? fresh.filter(x => !NOTE.seen.has(x.id)) : [];
  NOTE.seen = new Set(list.map(x => x.id));
  MB.newNotes = n; const c = $('mb-new-n'); if (c) { c.hidden = !n; c.textContent = n; }
  const k = $('mb-bell-n'); if (k) { k.hidden = !n; k.textContent = n > 9 ? '9+' : n || ''; k.parentElement.setAttribute('aria-label', bellLabel(n)); }
  MB.newChat = fresh.filter(x => CHAT_NOTE[x.kind]).length; drawFab();
  if (!isNew.length) return;
  const cp = CHAT_NOTE[isNew[0].kind];
  if (cp && MB.page === cp) fillChat(true); else if (cp && MB.page === 'inbox') fillInbox(); else if (cp && !fabHidden()) fabSay(isNew[0]); else toast(isNew[0].title, 'good');
  const bell = $('mb-bell'); if (bell) { bell.classList.remove('ring'); void bell.offsetWidth; bell.classList.add('ring'); }
  if (MB.page === 'notes') fillNotes();
}
// look again every minute and whenever the app is opened again, so the bell works even with phone notifications off
const noteLook = () => { if (!document.hidden && MB.data) noteBadge().catch(() => {}); };
setInterval(noteLook, 60000); document.addEventListener('visibilitychange', noteLook);
const noteAgo = ts => { const m = Math.round((Date.now() - new Date(ts)) / 60000); return m < 1 ? 'now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : dayFmt(ts); };
async function fillNotes() {
  const box = $('mb-notes-box'); if (!box) return;
  const list = await noteLoad();
  if (!list) { box.innerHTML = '<p class="muted small" style="margin:0">Couldn’t load your notifications. Check your internet and try again.</p>'; return; }
  const perm = noteSupported() ? Notification.permission : 'unsupported';
  let on = false;
  if (perm === 'granted') {
    // don't wait forever if the phone's background worker is slow to start
    const sub = navigator.serviceWorker.ready.then(r => r.pushManager.getSubscription()).catch(() => null);
    on = !!(await Promise.race([sub, new Promise(r => setTimeout(() => r(null), 1500))]));
  }
  box.innerHTML = `
    <div class="mb-note-state">
      ${on ? `<span class="mb-note-on">● On for this phone</span><button class="btn btn-ghost sm" id="mb-note-test">Send a test</button>`
        : iosNeedsInstall() ? '<p class="small muted">On iPhone, first tap <b>Share → Add to Home Screen</b>, then open the app from your Home Screen to turn notifications on.</p>'
        : perm === 'denied' ? '<p class="small muted">Notifications are blocked on this phone. Allow them in your phone’s settings for this app.</p>'
        : perm === 'unsupported' ? '<p class="small muted">This browser can’t show notifications. Open the app in Chrome.</p>'
        : '<p class="small">Your trainer’s messages, reminders before your plan ends, your receipts and new videos.</p><button class="btn btn-primary sm" id="mb-note-turn">Turn on notifications</button>'}
    </div>
    ${list.length ? `<ul class="mb-notes">${list.map(n => `<li class="${n.read_at ? '' : 'new'}" ${n.link ? `data-go="${esc(n.link)}"` : ''}><b>${esc(n.title)}</b>${n.body ? `<span ${CHAT_NOTE[n.kind] ? 'data-en dir="auto"' : ''}>${esc(n.body)}</span>` : ''}<small>${noteAgo(n.created_at)}</small></li>`).join('')}</ul>`
      : '<p class="muted small">No notifications yet.</p>'}`;
  box.querySelector('#mb-note-turn')?.addEventListener('click', e => noteTurnOn(e.currentTarget));
  box.querySelector('#mb-note-test')?.addEventListener('click', async e => {
    await busy(e.currentTarget, 'Sending…', async () => {
      const { error } = await sb.rpc('member_push_test');
      if (error) return toast(errText(error), 'bad');
      toast('Test sent: it should appear in a few seconds', 'good'); setTimeout(fillNotes, 3000);
    });
  });
  box.querySelectorAll('.mb-notes [data-go]').forEach(li => li.addEventListener('click', () => { const t = li.dataset.go; if (isPlace(t) && t !== MB.tab) go(t); }));
  if (list.some(x => !x.read_at)) { await sb.rpc('member_notes_read'); setTimeout(noteBadge, 400); }
}
// the app is open when a notification arrives: show it here, and open the right tab when one is tapped
navigator.serviceWorker?.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type === 'notif-new' && MB.data) noteBadge();
  if (d.type === 'notif-open' && MB.data && isPlace(d.link)) go(d.link);
});
// keep this phone registered (the browser can renew its address)
setTimeout(() => { if (MB.data && noteSupported() && Notification.permission === 'granted') noteRegister().catch(() => {}); }, 4000);

/* ---------------- light / dark (saved on this phone only) ---------------- */
const mbTheme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
function themeBtnHTML() {
  const l = mbTheme() === 'light';
  return `<button type="button" class="mb-theme" id="mb-theme" aria-label="${l ? 'Switch to dark mode' : 'Switch to light mode'}" title="${l ? 'Dark mode' : 'Light mode'}">
    <svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>
    <svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>`;
}
function setMbTheme(t, auto) {   // auto: the starting look, not the member's own choice
  const h = document.documentElement, bg = ladyOn() ? { light: '#fbf7ef', dark: '#191216' } : { light: '#f4f4f1', dark: '#000000' };
  if (t === 'light') h.dataset.theme = 'light'; else delete h.dataset.theme;
  h.style.background = bg[t] || bg.dark;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg[t] || bg.dark);
  if (!auto) try { localStorage.setItem('gg-member-theme', t); } catch (_) {}
  const b = $('mb-theme');
  if (b) { const l = t === 'light'; b.setAttribute('aria-label', l ? 'Switch to dark mode' : 'Switch to light mode'); b.title = l ? 'Dark mode' : 'Light mode'; }
}
document.addEventListener('click', e => {
  const b = e.target.closest?.('#mb-theme'); if (!b) return;
  setMbTheme(mbTheme() === 'light' ? 'dark' : 'light');
  b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin');
});

/* ---------------- gym shop: what's for sale and whether it's in (066) ---------------- */
const SHOP_CAT = { equipment: 'Gym equipment', supplement: 'Supplements', drink: 'Drinks & snacks', apparel: 'Clothing', accessory: 'Accessories', other: 'Other' };
async function shopItems() {
  if (MB.shop && Date.now() - MB.shop.at < 120000) return MB.shop.items;
  const { data, error } = await sb.rpc('member_shop');
  if (error) return null;
  MB.shop = { at: Date.now(), items: data || [] };
  return MB.shop.items;
}
const SHOP_LOOK = {   // category → colour + line icon (used when an item has no photo)
  equipment: ['#ffe600', '<path d="M6.5 6.5h11M6.5 17.5h11"/><rect x="2" y="9" width="4" height="6" rx="1"/><rect x="18" y="9" width="4" height="6" rx="1"/><path d="M6 12h12"/>'],
  supplement: ['#b48cff', '<path d="M8 3h8v3H8z"/><path d="M7 6h10l1 3v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9z"/><path d="M9 13h6"/>'],
  drink: ['#5ec8ff', '<path d="M10 2h4v3l2 3v12a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V8l2-3z"/><path d="M8 13h8"/>'],
  apparel: ['#ff6fae', '<path d="M8 3 4 6l2 4 2-1v12h8V9l2 1 2-4-4-3a4 4 0 0 1-8 0z"/>'],
  accessory: ['#ff9f43', '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>'],
  other: ['#9a9aa2', '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>'],
};
const SHOP_ST = { in: ['Available', 'ok'], few: ['Only a few left', 'few'], out: ['Sold out', 'out'], soon: ['Coming soon', 'coming'] };
const rs = n => `Rs ${Number(n).toLocaleString('en-PK')}`;
const shopOff = i => Number(i.now) < Number(i.price);
const shopOffTxt = i => i.offer_type === 'pct' ? `${+Number(i.offer_value)}% off` : `${rs(i.offer_value)} off`;
// offers first, then in stock, coming soon, sold out last
const shopRank = i => i.state === 'out' ? 2 : i.state === 'soon' ? 1 : 0;
const shopSort = items => [...items].sort((x, y) => (shopOff(y) - shopOff(x)) || (shopRank(x) - shopRank(y)) || x.name.localeCompare(y.name));
function shopCardHTML(i, k) {
  const [col, ic] = SHOP_LOOK[i.category] || SHOP_LOOK.other, [sl, sc] = SHOP_ST[i.state] || SHOP_ST.in, off = shopOff(i);
  return `<li class="sh-card ${i.state === 'out' ? 'is-out' : ''}" style="--sh:${col}">
    <button type="button" class="sh-hit" data-shk="${k}" aria-expanded="false">
      <span class="sh-art ${i.photo ? 'has-photo' : ''}" aria-hidden="true">${i.photo ? `<img src="${esc(sb.storage.from('shop-photos').getPublicUrl(i.photo).data?.publicUrl || '')}" alt="" loading="lazy">` : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ic}</svg><img class="sh-wm" src="assets/gear-head-line.svg" alt="">`}
        ${off ? `<em class="sh-rib">${shopOffTxt(i)}</em>` : ''}${i.state === 'out' ? '<em class="sh-soldout">Sold out</em>' : i.state === 'soon' ? '<em class="sh-rib sh-soon">Coming soon</em>' : ''}</span>
      <span class="sh-txt"><b class="sh-name">${esc(i.name)}</b>${i.note ? `<small class="sh-note">${esc(i.note)}</small>` : ''}
        <span class="sh-price">${i.state === 'soon' && !Number(i.now) ? '' : `<b>${rs(i.now)}</b>`}${off ? `<s>${rs(i.price)}</s>` : ''}</span>
        <span class="sh-st ${sc}"><i></i>${i.state === 'soon' ? (i.soon_on ? `Expected ${dayFmt(i.soon_on)}` : 'Not on sale yet') : sl}</span></span>
    </button>
    <div class="sh-more" hidden>
      ${i.note ? `<p>${esc(i.note)}</p>` : ''}
      ${off && i.offer_until ? `<p class="sh-until">Offer ends ${dayFmt(i.offer_until)}</p>` : ''}
      <p class="muted small">${i.state === 'soon' ? 'On its way. You’ll be able to buy it at reception' : 'Pay and collect at reception'}${i.unit && i.unit !== 'pcs' ? ` · sold per ${esc(i.unit)}` : ''}.</p>
      ${shopAskLink(i)}
    </div></li>`;
}
function shopAskLink(i) {
  const ph = String(MB.data?.gym?.phone || '').replace(/\D/g, ''); if (ph.length < 10) return '';
  const intl = ph.startsWith('0') ? '92' + ph.slice(1) : ph;
  const msg = `Assalam-o-Alaikum, ${i.state === 'soon' ? `when will the ${i.name} be available?` : `is the ${i.name} (${rs(i.now)}) available?`} ${MB.data?.member?.name || ''} ${MB.data?.member?.code ? '· ' + MB.data.member.code : ''}`.trim();
  return `<a class="sh-ask" href="https://wa.me/${intl}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.5A8.4 8.4 0 1 1 21 11.5z"/></svg>Ask the gym on WhatsApp</a>`;
}
function shopListHTML(items) {
  if (!items) return '<p class="muted small">The shop isn’t open in the app yet.</p>';
  if (!items.length) return '<div class="sh-empty"><img src="assets/gear-logo.svg" alt="" width="1300" height="434"><p><b>Nothing for sale right now.</b></p><p class="muted small">New stock is announced here. Ask at reception.</p></div>';
  const list = shopSort(items), cats = [...new Set(list.map(i => i.category))], offers = list.filter(shopOff).length, soonN = list.filter(i => i.state === 'soon').length, inN = list.filter(i => i.state !== 'out').length - soonN;
  MB.shopList = list;
  return `<div class="gg-hero">
      <div class="gg-hero-t"><img src="assets/gear-words.svg" alt="" width="716" height="330"><p>See it, try it and pay at reception.</p></div>
      <img class="gg-hero-man" src="assets/gear-bust.svg" alt="" width="585" height="424">
      <div class="gg-hero-bar">${inN || !soonN ? `<b>${inN} ${soonN ? '' : `item${inN === 1 ? '' : 's'} `}in stock</b>` : ''}${soonN ? `<b>${soonN} coming soon</b>` : ''}${offers ? `<b class="gg-sale">${offers} offer${offers === 1 ? '' : 's'} on now</b>` : ''}</div></div>
    ${cats.length > 1 ? `<div class="sh-chips" role="tablist" aria-label="Categories"><button type="button" role="tab" aria-selected="true" data-shc="">All</button>${cats.map(c => `<button type="button" role="tab" aria-selected="false" data-shc="${c}">${SHOP_CAT[c] || 'Other'}</button>`).join('')}</div>` : ''}
    <ul class="sh-grid">${list.map((i, k) => shopCardHTML(i, k).replace('<li class="sh-card', `<li data-cat="${i.category}" class="sh-card`)).join('')}</ul>
    <p class="muted small sh-foot">Prices and stock can change. Reception has the final word.</p>`;
}
function wireShop(root) {
  root.querySelectorAll('[data-shc]').forEach(b => b.addEventListener('click', () => {
    root.querySelectorAll('[data-shc]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    root.querySelectorAll('.sh-grid > li').forEach(li => { li.hidden = !!b.dataset.shc && li.dataset.cat !== b.dataset.shc; });
  }));
  root.querySelectorAll('.sh-grid [data-shk]').forEach(b => b.addEventListener('click', () => {
    const li = b.closest('li'), open = !li.classList.contains('open');
    root.querySelectorAll('.sh-grid li.open').forEach(x => { x.classList.remove('open'); x.querySelector('.sh-more').hidden = true; x.querySelector('[data-shk]').setAttribute('aria-expanded', 'false'); });
    if (open) { li.classList.add('open'); li.querySelector('.sh-more').hidden = false; b.setAttribute('aria-expanded', 'true'); li.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }));
}
// More: a plain list; each line opens its own page
const MORE_IC = {
  chat: PLUS_IC.coach, desk: PLUS_IC.desk,
  receipts: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  visits: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/><path d="m9 15.5 2 2 4-4"/>',
  details: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  notes: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  shop: '<path d="M5 8h14l-1.2 12.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
  gym: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  feedback: '<path d="M21 12a8 8 0 0 1-8 8H4l1.8-3.2A8 8 0 1 1 21 12z"/>',
  pt: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.7 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.7-3.8-9S9.4 5.6 12 3z"/>',
  tour: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7"/><path d="M12 17v.01"/>',
  community: '<path d="M17 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20"/><circle cx="10" cy="7.5" r="3.5"/><path d="M21 20v-1.5a4 4 0 0 0-3-3.8M16 4.2a3.5 3.5 0 0 1 0 6.6"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
};
function moreHTML(D) {
  const m = D.member, g = D.gym || {}, n = MB.newNotes || 0, P = D.payments || [];
  const row = (k, l, sub = '', attr = `data-page="${k}"`, icon = ic(MORE_IC[k]), extra = '') => `<li><button type="button" ${attr}><span class="mm-ic ${k}">${icon}</span><span class="mm-t"><b>${l}</b>${sub ? `<small>${sub}</small>` : ''}</span>${extra}<span class="mm-go" aria-hidden="true">›</span></button></li>`;
  const group = (t, rows) => { const r = rows.filter(Boolean); return r.length ? `<section class="mm-group"><h2>${t}</h2><ul class="mm-list">${r.join('')}</ul></section>` : ''; };
  return `<h1 class="mb-h">More</h1>
    ${SELF ? '' : `<div class="ur-row"><span lang="en" dir="auto">${UR_ON ? 'زبان / Language' : 'Language / زبان'}</span>${langSegHTML()}</div>`}
    ${group(isOnl(D) ? 'My account' : 'My membership', [
      row('receipts', 'Receipts', P.length ? `Last: ${money(P[0].amount)}, ${dayFmt(P[0].paid_at)}` : 'No payments yet'),
      !isOnl(D) && row('visits', 'My visits', `${D.visits?.last30 ?? 0} in the last 30 days`),
      row('details', 'My details and PIN', esc(m.code || '')),
      row('notes', 'Notifications', '', undefined, undefined, `<em class="mm-n" id="mb-new-n" ${n ? '' : 'hidden'}>${n}</em>`)])}
    ${group('Extras', [
      D.plus && !plusBlocked(D) && plusKeys(D.plus).length && row('plus', isOnl(D) ? 'My package' : esc(plusName(D)), isOnl(D) ? esc(plusName(D)) : D.plus.diet && D.plus.coach ? 'Diet plan, trainer messages and more' : 'Everything it includes'),
      row('shop', 'Giants Gear', 'The gym shop: gear, supplements, drinks', undefined, '<img src="assets/gear-head.svg" alt="" width="30" height="30">'),
      D.plus?.consult && !plusBlocked(D) && row('clinic', 'Ask the clinic', 'Nutrition, training and pain advice', undefined, clinicMark()),
      coachOn(D) && hasAnyPlan(D) && row('chat', 'My trainer', plusLocked(D, 'coach') ? `Message your trainer with ${esc(plusName(D))}` : 'Ask about your workout or diet plan'),
      deskOn(D) && row('desk', 'Gym Reception', plusLocked(D, 'desk') ? `Message reception with ${esc(plusName(D))}` : isOnl(D) ? 'Ask about your package or payment' : 'Ask about fees, timings and lockers'),
      !m.pt && row('pt', 'Personal training', 'Ask for a trainer', 'data-more="pt"')])}
    ${group('Giants Gym', [
      row('gym', 'Timings and contact'),
      `<li><a href="gym.html" target="_blank" rel="noopener"><span class="mm-ic web">${ic(MORE_IC.web)}</span><span class="mm-t"><b>Visit our website</b><small>Services, directions, feedback and more</small></span><span class="mm-go" aria-hidden="true">›</span></a></li>`,
      g.community && `<li><a href="${esc(g.community)}" target="_blank" rel="noopener"><span class="mm-ic wa">${ic(MORE_IC.community)}</span><span class="mm-t"><b>WhatsApp community</b></span><span class="mm-go" aria-hidden="true">›</span></a></li>`,
      row('feedback', 'Feedback or complaint'),
      row('tour', 'How to use the app', '', 'data-more="tour"')])}
    <div data-install-slot="card"></div>
    <button type="button" class="btn btn-ghost btn-block mb-signout" id="mb-out">Sign out</button>`;
}
function pageHTML(D) {
  const m = D.member, g = D.gym || {}, slots = (g.slots || {})[m.section] || [], p = MB.page;
  const card = x => `<section class="mb-card">
${x}</section>`;
  const body = {
    receipts: () => receiptsHTML(D),
    notes: () => '<section class="mb-card" id="mb-notes"><div id="mb-notes-box"><p class="muted small">Loading…</p></div></section>',
    visits: () => weekHTML(D) + card(`<h2>Recent visits</h2>
      ${(D.visits?.recent || []).length ? `<ul class="mb-visits">${D.visits.recent.map(t => `<li>${dtFmt(t)}</li>`).join('')}</ul>` : '<p class="muted small">No check-ins recorded yet.</p>'}
      <p class="muted small">${D.visits?.last30 ?? 0} visits in the last 30 days</p>`),
    plus: () => !SELF && !isOnl(D) && ladyPromo(D) ? ladyPlusPage(D) : plusPaid(D) ? plusPaidPage(D) : plusCardHTML(D),
    shop: () => '<div id="mb-shop-page" class="sh-page"><p class="muted small">Loading…</p></div>',
    clinic: () => clinicCardHTML(D),
    desk: () => plusLocked(D, 'desk') || plusBlocked(D) ? lockedHTML(D, 'desk') : '<div id="mb-chat"><p class="muted small">Loading…</p></div>',
    inbox: () => inboxHTML(D),
    chat: () => plusLocked(D, 'coach') || plusBlocked(D) ? lockedHTML(D, 'coach') : '<div id="mb-chat"><p class="muted small">Loading…</p></div>',
    feedback: () => card(`      <form id="mb-fb" class="form" novalidate>
        <div class="seg mb-seg">${[['feedback', 'Feedback'], ['complaint', 'Complaint'], ['suggestion', 'Idea']].map(([v, l], i) => `<label><input type="radio" name="kind" value="${v}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <div class="mb-rate" role="radiogroup" aria-label="Rating">${['😞', '🙁', '😐', '🙂', '😃'].map((e, i) => `<label><input type="radio" name="rating" value="${i + 1}"><span>${e}</span></label>`).join('')}</div>
        <textarea name="message" rows="3" maxlength="2000" dir="auto" placeholder="Tell us what's good or what we should fix"></textarea>
        <button class="btn btn-primary btn-block" id="mb-fb-go">Send</button>
      </form>`),
    gym: () => card(`      ${slots.length ? `<p class="small">Today: ${slots.map(([a, b]) => `${t12(a)} – ${t12(b)}`).join(' · ')}</p>` : ''}
      <div class="btn-row wrap">${g.phone ? `<a class="btn btn-ghost sm" href="tel:${esc(g.phone)}">Call the gym</a>` : ''}<a class="btn btn-ghost sm" href="gym.html">Timings & directions</a>
        ${g.community ? `<a class="btn btn-ghost sm wa" href="${esc(g.community)}" target="_blank" rel="noopener">WhatsApp community</a>` : ''}</div>`),
    details: () => card(`      <dl class="mb-facts"><div><dt>${isOnl(D) ? 'Client no.' : 'Member no.'}</dt><dd>${esc(m.code || '—')}</dd></div><div><dt>Mobile</dt><dd>${esc(m.phone || '—')}</dd></div>
        <div><dt>${isOnl(D) ? 'With us since' : 'Member since'}</dt><dd>${dayFmt(m.joined)}</dd></div><div><dt>Section</dt><dd>${SECTION_LABEL[m.section] || '—'}</dd></div></dl>
      <p class="muted small">Details wrong? Ask at reception.</p>
      <button type="button" class="btn btn-ghost sm" id="mb-priv">How your information is used</button>
      <div class="btn-row wrap"><button class="btn btn-ghost sm" id="mb-pin">Change PIN</button></div>`),
  }[p] || (() => '');
  const back = MB.from ? (TABS.find(t => t[0] === MB.from) || [])[1] : 'More';
  return `<div class="mb-sub-top"><button type="button" class="mb-back" id="mb-back" aria-label="Back to ${back}">${ic('<path d="m15 18-6-6 6-6"/>')}<span>${back}</span></button></div>
    <h1 class="mb-h ${p === 'plus' || p === 'shop' ? 'sr-only' : ''}">${p === 'plus' ? isOnl(D) ? 'My package' : esc(plusName(D)) : PAGES[p]}</h1>${body()}`;
}
function wirePages() { root().querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => openPage(b.dataset.page))); }
function wireMore(D) {
  wirePages();
  $('mb-back')?.addEventListener('click', () => { if (history.state?.ggPage) history.back(); else closePage(); });
  root().querySelector('[data-more="pt"]')?.addEventListener('click', () => (D.requests || []).some(r => r.kind === 'pt' && r.status === 'new') ? toast('Your request is already sent. The trainer will contact you.') : ptSheet());
  root().querySelector('[data-more="tour"]')?.addEventListener('click', () => welcome());
  $('mb-priv')?.addEventListener('click', () => privacyNotice());
  clinicLogoWatch();
  if (MB.page === 'receipts') wireReceipts(D);
  if (CHATS[MB.page]) fillChat();
  if (MB.page === 'inbox') { wireInbox(); fillInbox(); }
  if (MB.page === 'shop') shopItems().then(items => { const b = $('mb-shop-page'); if (b) { b.innerHTML = shopListHTML(items); wireShop(b); } });
  fillNotes();
  wirePlus(D); if (MB.page === 'plus' && !SELF) { wireLadyPlus(D); wireLadyPlan(D); }
  $('mb-out')?.addEventListener('click', async () => { await sb.auth.signOut(); MB.data = null; MB.tab = 'home'; MB.page = null; drawLogin(); });
  $('mb-fb')?.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = f.message.value.trim();
    if (msg.length < 2) return toast('Write a short message', 'bad');
    await busy($('mb-fb-go'), 'Sending…', async () => {
      const { error } = await sb.rpc('member_feedback', { p_kind: f.kind.value, p_rating: Number(f.rating?.value || 0) || null, p_message: msg });
      if (error) return toast(errText(error), 'bad');
      f.reset(); toast('Thank you! The management will read it.', 'good');
    });
  });
  $('mb-pin')?.addEventListener('click', () => {
    const body = openModal({ title: 'Change PIN', body: `<form id="mb-pinf" class="form" novalidate>
      <label>New 6-digit PIN<input name="a" type="password" inputmode="numeric" maxlength="6" class="pin-input"></label>
      <label>Type it again<input name="b" type="password" inputmode="numeric" maxlength="6" class="pin-input"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mb-pin-go">Save</button></div></form>` });
    body.querySelector('#mb-pinf').addEventListener('submit', async e => {
      e.preventDefault();
      const a = e.target.a.value.trim(), b = e.target.b.value.trim();
      if (!/^\d{6}$/.test(a)) return toast('The PIN must be 6 digits', 'bad');
      if (/^(\d)\1{5}$/.test(a) || a === '123456') return toast('Choose a less obvious PIN', 'bad');
      if (a !== b) return toast('The two PINs are different', 'bad');
      await busy($('mb-pin-go'), 'Saving…', async () => {
        const { error } = await sb.auth.updateUser({ password: pinPassword(a) });
        if (error) return toast(/reauth|recent/i.test(error.message) ? 'Please sign out and in again, then change your PIN.' : errText(error), 'bad');
        closeModal(); toast('PIN changed', 'good');
      });
    });
  });
}

/* ---------------- swipe left / right to change tab (phones) ---------------- */
(function swipeTabs() {
  let sx = 0, sy = 0, st = 0, ok = false;
  // things that need their own sideways touch: fields, sliders, rows that scroll sideways, maps
  const blocked = el => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.matches?.('input, textarea, select, [contenteditable], [data-noswipe], .mb-splash')) return true;
      const cs = n.nodeType === 1 ? getComputedStyle(n) : null;
      if (cs && /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 4) return true;
    }
    return false;
  };
  addEventListener('touchstart', e => {
    ok = e.touches.length === 1 && !!MB.data && !$('modal') && !$('mb-tabs')?.hidden && !blocked(e.target);
    if (!ok) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
  }, { passive: true });
  addEventListener('touchend', e => {
    if (!ok) return; ok = false;
    const t = e.changedTouches[0], dx = (t.clientX - sx) * (UR_ON ? -1 : 1), dy = t.clientY - sy;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - st > 800) return;
    if (window.getSelection && String(window.getSelection()).length) return;
    if (MB.page) { if (dx > 0) { buzz(6); $('mb-back')?.click(); } return; }
    const order = TABS.map(x => x[0]), i = order.indexOf(MB.tab), j = i + (dx < 0 ? 1 : -1);
    if (j < 0 || j >= order.length) return;
    buzz(6); go(order[j]);
  }, { passive: true });
})();

/* ---------------- privacy notice: before anything else at the first login, once per member on each phone; again from My details ---------------- */
// Keep this true: if who can see something changes (database policies), change the words and raise the number in PRIVACY.
const PRIVACY = () => `gg-m-privacy1-${MB.data?.member?.id}`;
const privacySeen = () => { try { return localStorage.getItem(PRIVACY()) === '1'; } catch (_) { return true; } };
const PRIV_TXT = {
  en: ['Your information is private', 'Giants Gym keeps a record of your personal information to run your membership and look after your training.', [
    ['Never made public', 'Your information stays with the gym. It is not given to the public, or to anyone outside the gym except as written below.'],
    ['Health and progress', 'Your health form, weight, food and training records are for the gym’s doctor, the manager and the trainers.'],
    ['Contact and fees', 'Your phone number, fees and visits are used by the gym’s staff for your membership.'],
    ['Asking the clinic', 'If you send a question to the clinic, its doctor also receives your name, number, age, weight, membership and health notes.']],
    'To improve the app, the gym also counts which pages and buttons are used. To see or correct your information, ask at reception.', 'I understand', 'Close'],
  ur: ['آپ کی معلومات نجی رکھی جاتی ہیں', 'جائنٹس جم آپ کی ممبرشپ اور ٹریننگ کے لیے آپ کی ذاتی معلومات کا ریکارڈ رکھتا ہے۔', [
    ['عوام کو نہیں دی جاتیں', 'آپ کی معلومات جم کے پاس رہتی ہیں۔ یہ عوام کو نہیں دی جاتیں، اور نیچے لکھی صورت کے علاوہ جم سے باہر کسی کو نہیں دی جاتیں۔'],
    ['صحت اور پیش رفت', 'آپ کا ہیلتھ فارم، وزن، خوراک اور ٹریننگ کا ریکارڈ جم کے ڈاکٹر، مینیجر اور ٹرینرز کے لیے ہے۔'],
    ['فون نمبر اور فیس', 'آپ کا فون نمبر، فیس اور حاضری جم کا عملہ آپ کی ممبرشپ کے لیے استعمال کرتا ہے۔'],
    ['کلینک سے سوال', 'اگر آپ کلینک کو سوال بھیجیں تو کلینک کے ڈاکٹر کو آپ کا نام، نمبر، عمر، وزن، ممبرشپ اور صحت کی معلومات بھی ملتی ہیں۔']],
    'ایپ کو بہتر بنانے کے لیے جم یہ بھی گنتا ہے کہ کون سے صفحے اور بٹن استعمال ہوتے ہیں۔ اپنی معلومات دیکھنے یا درست کروانے کے لیے ریسیپشن سے کہیں۔', 'میں سمجھ گیا / گئی', 'بند کریں'],
};
const PRIV_IC = ['<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', '<path d="M12 20s-7-4.4-7-9.6A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.4C19 15.6 12 20 12 20Z"/>', '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>', '<path d="M4 5h16v11H9l-5 4Z"/>'];
function privacyNotice(next) {
  if ($('mb-privacy')) return;
  const first = !privacySeen(), rest = [root(), $('mb-tabs')], id = PRIVACY(); let lang = UR_ON ? 'ur' : 'en';
  const el = document.createElement('div'); el.id = 'mb-privacy'; el.className = 'mb-welcome mb-privacy';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'pv-h');
  const end = () => { try { localStorage.setItem(id, '1'); } catch (_) {} rest.forEach(x => { x.inert = false; }); removeEventListener('keydown', key); el.remove();
    if (first && (lang === 'ur') !== UR_ON) return setAppLang(lang);      // the language chosen here is kept for the whole app
    next?.(); };
  const key = e => { if (e.key === 'Escape' && !first) end(); };      // the first time it has to be answered
  const show = () => {
    const [h, t, L, foot, ok, close] = PRIV_TXT[lang], ur = lang === 'ur';
    el.innerHTML = `<div class="pv-lang"><div class="seg" role="group" aria-label="Language">${[['en', 'English'], ['ur', 'اردو']].map(([k, l]) => `<button type="button" data-pv="${k}" lang="${k}" aria-selected="${lang === k}">${l}</button>`).join('')}</div></div>
      <div class="pv-in ${ur ? 'my-ur' : ''}" lang="${lang}" dir="${ur ? 'rtl' : 'ltr'}"><h2 id="pv-h">${h}</h2><p>${t}</p>
        <ul>${L.map(([b, s], i) => `<li><i>${ic(PRIV_IC[i])}</i><div><b>${b}</b><span>${s}</span></div></li>`).join('')}</ul><p class="pv-foot">${foot}</p></div>
      <div class="wl-foot ${ur ? 'my-ur' : ''}" lang="${lang}"><button type="button" class="btn btn-primary btn-block" id="pv-ok">${first ? ok : close}</button></div>`;
    el.querySelectorAll('[data-pv]').forEach(b => b.addEventListener('click', () => { lang = b.dataset.pv; show(); el.querySelector(`[data-pv="${lang}"]`).focus({ preventScroll: true }); }));
    el.querySelector('#pv-ok').onclick = end; el.scrollTop = 0;
  };
  rest.forEach(x => { x.inert = true; }); addEventListener('keydown', key);
  document.body.appendChild(el); show(); el.querySelector('#pv-ok').focus({ preventScroll: true });
}

/* ---------------- first-time welcome: three short screens, once per phone ---------------- */
const WELCOME = 'gg-m-welcome';
const welcomeSeen = () => { try { return localStorage.getItem(WELCOME) === '1'; } catch (_) { return true; } };
function welcome() {
  if ($('mb-welcome')) return;
  const D = MB.data, clinic = !!D?.plus?.consult && !plusBlocked(D) && !notInPack(D, 'consult');
  const W = (D?.workout || []).length, lifts = !plusLocked(D, 'lifts'), ask = clinic && !plusLocked(D, 'consult'), food = !plusLocked(D, 'nutrition');
  // only what this member can use today: nothing here may end at a lock
  const chart = `<div class="wl-chart"><svg viewBox="0 0 200 90" aria-hidden="true"><path d="M10 20 55 34 100 42 145 58 190 68"/><circle cx="190" cy="68" r="7"/></svg></div>`;
  const slides = [
    [`<div class="wl-pass"><b>24</b><span>days left</span><i>${Array.from({ length: 20 }, (_, i) => `<u class="${i < 5 ? 'used' : ''}"></u>`).join('')}</i></div>`,
      'See your days left', isOnl(D) ? 'Your package is on Home. Renew it there before the days run out.' : 'Your membership card is on Home. Tap it to show your QR code at reception.'],
    [`<div class="wl-sets"><span>Bench press</span><div><b class="on">${ic('<path d="m5 12.5 4.5 4.5L19 7.5"/>')}</b><b class="on">${ic('<path d="m5 12.5 4.5 4.5L19 7.5"/>')}</b><b>3</b></div></div>`,
      ...(W ? ['Log your workout', 'Open Training and tap each set as you finish it. The rest timer starts by itself.']
        : lifts ? ['Log your workout', 'Open Training, then Log. Write your weight and tick each set. The rest timer starts by itself.']
        : plTrial(D).can ? ['Log your lifts free for 7 days', 'Start it on Home or in Training, then Log. No payment now, and it stops by itself.']
        : ['Learn each exercise', 'Open Training, then Exercises. See which muscle each one trains and the key points.'])],
    ask ? [`<div class="wl-doc">${clinicMark('icon')}</div>`, 'Ask the doctor', 'Nutrition, training or pain advice from Dr Rasheed Wellness Clinic. Tap Ask the clinic.']
      : !food ? [chart, 'Watch your weight change', 'Open Progress and write your weight once a week. The chart shows how far you have come.']
      : [`<div class="wl-doc food">${ic(ACT_IC.food)}</div>`, 'Track what you eat', 'Open Food and add your meals from a list of Pakistani foods.'],
  ];
  let k = 0;
  const el = document.createElement('div'); el.id = 'mb-welcome'; el.className = 'mb-welcome';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'wl-h');
  const rest = [root(), $('mb-tabs')], end = () => { try { localStorage.setItem(WELCOME, '1'); } catch (_) {} rest.forEach(x => { x.inert = false; }); removeEventListener('keydown', key); el.remove(); };
  const key = e => { if (e.key === 'Escape') end(); };
  const show = () => {
    const [art, h, t] = slides[k], last = k === slides.length - 1;
    el.innerHTML = `<button type="button" class="wl-skip" id="wl-skip" ${last ? 'hidden' : ''}>Skip</button>
      <div class="wl-in"><div class="wl-art" aria-hidden="true">${art}</div><h2 id="wl-h">${h}</h2><p>${t}</p></div>
      <div class="wl-foot"><span class="wl-dots" role="img" aria-label="${k + 1} of ${slides.length}">${slides.map((_, i) => `<i class="${i === k ? 'on' : ''}"></i>`).join('')}</span>
        <button type="button" class="btn btn-primary btn-block" id="wl-next">${last ? 'Start' : 'Next'}</button></div>`;
    el.querySelector('#wl-skip').onclick = end;
    el.querySelector('#wl-next').onclick = () => { if (last) return end(); k++; show(); };
    el.querySelector('#wl-next').focus({ preventScroll: true });
  };
  rest.forEach(x => { x.inert = true; }); addEventListener('keydown', key);
  document.body.appendChild(el); show();
}

/* ---------------- start ---------------- */
sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && MB.data) { MB.data = null; ['mb-privacy', 'mb-welcome'].forEach(k => $(k)?.remove()); [root(), $('mb-tabs')].forEach(x => { if (x) x.inert = false; }); drawLogin(); } });
load();
