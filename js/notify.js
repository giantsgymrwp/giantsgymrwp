// Light / dark mode and the notifications bell (top right).
// Notifications are made by the database (supabase/012_notifications.sql); the app shows them,
// keeps the unread count, chimes, and (if allowed on this device) shows a phone/computer pop-up.

/* ---------- light / dark ---------- */
const ICON_MOON = '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
const ICON_SUN = '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const ICON_BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';

const theme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('gg-theme', t); } catch (_) {}
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f4f4f1' : '#0b0b0c');
  const b = $('theme-btn');
  if (b) { b.setAttribute('aria-label', t === 'light' ? 'Switch to dark mode' : 'Switch to light mode'); b.title = b.getAttribute('aria-label'); }
}

function setupTopTools() {
  const box = $('top-tools'); if (!box || box.dataset.ready) return;
  box.dataset.ready = '1';
  box.insertAdjacentHTML('afterbegin', `
    <button class="icon-btn theme-btn" id="theme-btn" type="button">${ICON_MOON}${ICON_SUN}</button>
    <button class="icon-btn bell-btn" id="bell-btn" type="button" aria-label="Notifications" title="Notifications" aria-expanded="false" aria-haspopup="dialog">${ICON_BELL}</button>`);
  setTheme(theme());
  $('theme-btn').addEventListener('click', e => {
    setTheme(theme() === 'light' ? 'dark' : 'light');
    const b = e.currentTarget; b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin');
  });
  $('bell-btn').addEventListener('click', e => { e.stopPropagation(); NOTIF.open ? closeNotifs() : openNotifs(); });
  startNotifs();
  requireNotifPermission();
}

/* ---------- Notifications must be allowed on every device ----------
   The app stays covered until this phone / computer allows notifications. */
const NOTIF_DEVICE = (() => {
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return { ios, installed, android: /android/i.test(ua), supported: 'Notification' in window };
})();
function notifState() { return NOTIF_DEVICE.supported ? Notification.permission : 'unsupported'; }
function requireNotifPermission() {
  const st = notifState();
  $('notif-gate')?.remove();
  if (st === 'granted') { pushSetup(); return; }
  const D = NOTIF_DEVICE;
  const bellSvg = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
  let body;
  if (st === 'unsupported' && D.ios && !D.installed) {
    body = `<p>On iPhone, notifications work only from the installed app.</p>
      <ol><li>Tap the <b>Share</b> button <span aria-hidden="true">(square with an arrow)</span> in Safari.</li>
      <li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
      <li>Open <b>Giants Gym</b> from your home screen, log in and tap <b>Allow</b>.</li></ol>`;
  } else if (st === 'unsupported') {
    body = `<p>This browser can’t show notifications. Open the app in <b>Google Chrome</b> (or install it from the login page) and allow notifications.</p>`;
  } else if (st === 'denied') {
    body = `<p>Notifications are <b>blocked</b> for this app. Turn them on, then tap <b>Check again</b>.</p>
      ${D.ios ? `<ol><li>Open the iPhone <b>Settings</b> → <b>Notifications</b>.</li><li>Find <b>Giants Gym</b> and switch on <b>Allow Notifications</b>.</li></ol>`
      : D.android ? `<ol><li>Tap the <b>⋮</b> menu (or the lock / settings icon beside the web address) → <b>Site settings</b> or <b>App info</b>.</li><li>Tap <b>Notifications</b> and choose <b>Allow</b>.</li></ol>`
      : `<ol><li>Click the <b>lock / settings icon</b> at the left of the web address.</li><li>Set <b>Notifications</b> to <b>Allow</b>.</li></ol>`}`;
  } else {
    body = `<p>Allow notifications so new members, payments to check, tasks and fee reminders reach you on this ${D.android || D.ios ? 'phone' : 'device'}, even when the app is in the background.</p>`;
  }
  document.body.insertAdjacentHTML('beforeend', `
    <div class="notif-gate" id="notif-gate" role="dialog" aria-modal="true" aria-labelledby="ng-title">
      <div class="ng-card">
        <div class="ng-bell">${bellSvg}</div>
        <h2 id="ng-title">Turn on notifications</h2>
        <p class="muted small">Required to use the app on this ${D.android || D.ios ? 'phone' : 'device'}.</p>
        <div class="ng-body">${body}</div>
        <div class="ng-btns">
          ${st === 'default' ? '<button class="btn btn-primary" id="ng-allow">Allow notifications</button>' : ''}
          ${st === 'denied' ? '<button class="btn btn-primary" id="ng-check">Check again</button>' : ''}
          <button class="btn btn-ghost" id="ng-logout" type="button">Log out</button>
        </div>
      </div>
    </div>`);
  $('ng-allow')?.addEventListener('click', async () => {
    let r = 'default';
    try { r = await Notification.requestPermission(); } catch (_) {}
    if (r === 'granted') {
      setNotifPrefs({ popup: true });
      testNotif();
      toast('Notifications on for this device', 'good');
    }
    requireNotifPermission();
  });
  $('ng-check')?.addEventListener('click', () => {
    if (notifState() === 'granted') { setNotifPrefs({ popup: true }); requireNotifPermission(); toast('Notifications on', 'good'); }
    else location.reload();   // some browsers only pick up the change after a reload
  });
  $('ng-logout').addEventListener('click', () => logout());
}
// If permission is changed while the app is open (e.g. in Settings), react to it
try { navigator.permissions?.query({ name: 'notifications' }).then(ps => { ps.onchange = () => { if (ME.user) requireNotifPermission(); }; }).catch(() => {}); } catch (_) {}
document.addEventListener('visibilitychange', () => { if (!document.hidden && ME.user && $('notif-gate')) requireNotifPermission(); });

// Tapped a phone / computer notification: open what it's about
navigator.serviceWorker?.addEventListener('message', e => {
  if (e.data?.type === 'notif-new') { if (ME.user) loadNotifs(); return; }
  if (e.data?.type !== 'notif-open') return;
  const n = NOTIF.list.find(x => x.id === e.data.id) || { link: e.data.link, read_at: 1 };
  goNotif(n);
});
function sysNotif(title, opts) {
  try {
    if (navigator.serviceWorker?.controller) return navigator.serviceWorker.ready.then(r => r.showNotification(title, opts));
    new Notification(title, opts).onclick = () => window.focus();
  } catch (_) {}
}
function testNotif() { sysNotif(`${ME.gym?.name || 'Giants Gym'}: notifications are on`, { body: 'You’ll get alerts here on this device.', icon: 'assets/icon-192.png', badge: 'assets/icon-192.png', tag: 'gg-test' }); }

/* ---------- Push: notifications reach this device even when the app is closed ----------
   The server (Edge Function gym-push, see 052_push.sql) sends every new notification to the
   devices registered here. */
const PUSH = { state: 'idle', err: '' };
const pushUnb64 = s => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(t + '='.repeat((4 - t.length % 4) % 4)), c => c.charCodeAt(0)); };
const pushDevice = () => { const u = navigator.userAgent; const os = /android/i.test(u) ? 'Android' : /iphone|ipad/i.test(u) ? 'iPhone' : /windows/i.test(u) ? 'Windows' : /mac/i.test(u) ? 'Mac' : 'Device';
  const br = /edg\//i.test(u) ? 'Edge' : /chrome|crios/i.test(u) ? 'Chrome' : /firefox|fxios/i.test(u) ? 'Firefox' : /safari/i.test(u) ? 'Safari' : 'Browser';
  return `${os} · ${br}${NOTIF_DEVICE.installed ? ' (installed app)' : ''}`; };
async function pushKey() {
  let k = null; try { k = localStorage.getItem('gg-push-key'); } catch (_) {}
  if (k) return k;
  const r = await fetch(`${window.GG_CONFIG.SUPABASE_URL}/functions/v1/gym-push?key=1`, { headers: { apikey: window.GG_CONFIG.SUPABASE_KEY } });
  if (!r.ok) throw new Error(r.status === 404 ? 'gym-push is not deployed yet' : r.status === 401 ? 'switch off "Verify JWT" on gym-push' : 'gym-push answered ' + r.status);
  k = (await r.json()).key; if (!k) throw new Error('no key from gym-push');
  try { localStorage.setItem('gg-push-key', k); } catch (_) {}
  return k;
}
async function pushSetup() {
  if (PUSH.state === 'busy') return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { PUSH.state = 'unsupported'; drawPushLine(); return; }
  if (notifState() !== 'granted' || !ME.user) return;
  PUSH.state = 'busy'; drawPushLine();
  try {
    const reg = await navigator.serviceWorker.ready;
    const key = await pushKey();
    let sub = await reg.pushManager.getSubscription();
    // made with an older key? start again
    if (sub && sub.options?.applicationServerKey) {
      const a = new Uint8Array(sub.options.applicationServerKey), b = pushUnb64(key);
      if (a.length !== b.length || a.some((v, i) => v !== b[i])) { await sub.unsubscribe().catch(() => {}); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushUnb64(key) });
    const j = sub.toJSON();
    const { error } = await sb.rpc('push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: pushDevice() });
    if (error) throw new Error(/push_subscribe|schema cache/i.test(error.message) ? 'run 052_push.sql in Supabase' : error.message);
    PUSH.state = 'on'; PUSH.err = ''; PUSH.endpoint = j.endpoint;
    const { data: devs } = await sb.from('push_subscriptions').select('endpoint, device, last_ok, created_at').order('created_at');
    PUSH.devices = devs || [];
  } catch (e) {
    PUSH.state = 'error'; PUSH.err = String(e?.message || e);
  }
  drawPushLine();
}
// logging out: this device stops getting this person's notifications
async function pushForget() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) await sb.rpc('push_unsubscribe', { p_endpoint: sub.endpoint });
  } catch (_) {}
}
function pushLineHTML() {
  const st = PUSH.state;
  if (notifState() !== 'granted') return '';
  if (st === 'on') {
    const devs = PUSH.devices || [];
    const list = devs.map(d => `<li>${esc(d.device || 'Device')}${d.endpoint === PUSH.endpoint ? ' <b>(this one)</b>' : ''}${d.last_ok ? '' : ' <span class="muted">· no alert delivered yet</span>'}</li>`).join('');
    return `<span class="push-line ok">✓ Alerts arrive even when the app is closed</span><button class="link-btn" id="n-test">Send a test</button>
      ${devs.length ? `<details class="push-devs"><summary>Your devices getting alerts (${devs.length})</summary><ul>${list}</ul></details>` : ''}`;
  }
  if (st === 'busy') return '<span class="push-line muted">Setting up alerts for when the app is closed…</span>';
  if (st === 'unsupported') return `<span class="push-line warn">${NOTIF_DEVICE.ios && !NOTIF_DEVICE.installed ? 'On iPhone, add the app to the Home Screen to get alerts when it is closed.' : 'This browser can’t get alerts when the app is closed. Use Chrome.'}</span>`;
  if (st === 'error') return `<span class="push-line warn">Alerts when the app is closed are not on: ${esc(PUSH.err)}</span><button class="link-btn" id="n-retry">Try again</button>`;
  return '<span class="push-line warn">Alerts when the app is closed are not on yet.</span><button class="link-btn" id="n-retry">Turn on</button>';
}
function drawPushLine() {
  const el = $('n-push'); if (!el) return;
  el.innerHTML = pushLineHTML();
  $('n-retry')?.addEventListener('click', () => { try { localStorage.removeItem('gg-push-key'); } catch (_) {} pushSetup(); });
  $('n-test')?.addEventListener('click', async e => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Sending…';
    const { data, error } = await sb.rpc('push_test');
    btn.disabled = false; btn.textContent = 'Send a test';
    if (error) return toast(errText(error), 'bad');
    toast(data > 1 ? `Test sent to your ${data} devices. Close the app to see it arrive.` : 'Test sent. Close or minimise the app: it arrives in a few seconds.', 'good');
  });
}

/* ---------- notifications ---------- */
const NOTIF = { list: [], ok: null, seen: new Set(), first: true, open: false, timer: null };

// kind → [name, when it is sent, who it goes to if it's for one person]
const NOTIF_KINDS = {
  new_member:       ['New member', 'A new member is registered'],
  pending_approval: ['Registration to approve', 'A receptionist registers someone and approval is switched on'],
  payment_received: ['Payment received', 'Any fee is collected (registration, renewal or dues)'],
  renewals_due:     ['Renewals due', 'Once a day from 9 am, if memberships end in the next 3 days (receptionists hear about their own section only)'],
  scan_to_check:    ['Paper form to check', 'A receptionist sends a scanned form or receipt for checking'],
  task_assigned:    ['New task', 'A task is given', 'The person the task is for'],
  task_done:        ['Task done', 'A task is marked done (with any note)', 'The person who gave the task'],
  leave_request:    ['Leave request', 'A staff member asks for leave'],
  leave_decided:    ['Leave approved or declined', 'A leave request is decided', 'The person who asked'],
  space_low:        ['Space almost full', 'The database or the files pass 80% and again 95% of your Supabase plan'],
  staff_in:         ['Staff checked in', 'Someone on the staff checks in on time or early (late arrivals have their own alert below)'],
  staff_late:       ['Staff arrived late', 'Someone checks in after their shift start plus the grace minutes'],
  staff_not_in:     ['Not checked in yet', 'Someone rostered hasn’t checked in 30 minutes after their shift started'],
  shift_closed:     ['Day closed', 'A receptionist closes the day (says if the cash is short or extra)'],
  cancel_request:   ['Receipt cancel request', 'Someone asks to cancel a wrong receipt'],
  cancel_decided:   ['Cancel approved or kept', 'A cancel request is decided', 'The person who asked'],
  expense_added:    ['Expense added', 'Anyone adds an expense'],
  payment_to_verify: ['Online payment to verify', 'A fee, day pass or other income is paid by JazzCash, Easypaisa, bank or card'],
  waiver_request:   ['Admission fee switch-off asked', 'A receptionist or the manager asks to switch off a new member’s admission fee'],
  waiver_decided:   ['Admission fee decision', 'The administrator switches the admission fee off or keeps it', 'The person who asked'],
  feedback:         ['Feedback or complaint', 'Someone sends feedback, a complaint or a suggestion from the public page'],
  pt_request:       ['Personal training request', 'A trainer asks for a member to be put on personal training with them'],
  pt_decided:       ['Personal training request decided', 'The medical supervisor approves or declines a trainer’s request', 'The trainer who asked'],
  plan_submitted:   ['Workout plan to approve', 'A trainer sends a workout plan for approval'],
  diet_submitted:   ['Diet plan to approve', 'A trainer sends a diet plan for approval'],
  diet_reviewed:    ['Diet plan approved or sent back', 'The medical supervisor approves a diet plan or sends it back', 'The trainer who made it'],
  desk_message:     ['Message for reception', 'A member with Giants Plus writes to Gym Reception', 'The reception of that member’s section'],
  staff_message:    ['Message from the team', 'Someone on the team writes to you or to All staff', 'The person it is for'],
  coach_message:    ['Message from a member', 'A member with Giants Plus asks about their plan', 'Their trainer, or the administrator if they have none'],
  plan_reviewed:    ['Workout plan approved or sent back', 'The medical supervisor approves a plan or sends it back', 'The trainer who made it'],
  member_expired_in: ['Expired member checked in', 'A member whose membership has ended (or who has no plan) punches in on the fingerprint machine (receptionists hear about their own section only)'],
  bio_down:         ['Fingerprint machine not syncing', 'The gym laptop stops syncing for about 15 minutes in gym timings (it says whether the gym phone has taken over or is off too), and when it works again (receptionists hear in their own section’s timings only)'],
  name_fixed:       ['Member name corrected', 'A receptionist or the manager corrects a member’s name (shows the old and new name)'],
  fee_edited:       ['Fee or receipt edited', 'A receptionist or manager changes a fee, plan dates or a receipt (amount, mode, date)'],
  discount_other:   ['Other discount given', 'A receptionist gives a discount other than Rs 100, 200 or 300 (on a registration or renewal)'],
  shop_price:       ['Shop price changed', 'A receptionist sells a shop item for a different price than the list'],
  locker_price:     ['Locker fee changed', 'A receptionist takes a different locker fee than the monthly fee'],
  shop_low:         ['Shop item running low', 'A shop item goes down to its “warn when it’s down to” number'],
  phone_pin:        ['Wrong PIN on the gym phone', 'Someone enters a wrong PIN 5 times on the gym phone'],
  inventory_issue:  ['Inventory problem', 'A machine is reported for repair / out of order, something runs low, or is added to the buy list'],
};
const NOTIF_DEFAULT_ROLES = {
  new_member: ['owner', 'manager'], discount_other: ['owner', 'manager'], fee_edited: ['owner', 'manager'], name_fixed: ['owner'], pending_approval: ['owner'], payment_received: ['owner'], scan_to_check: ['owner'],
  renewals_due: ['front_desk', 'manager'], member_expired_in: ['owner', 'manager', 'front_desk'], shift_closed: ['owner'], phone_pin: ['owner'], staff_in: ['owner'], space_low: ['owner'], bio_down: ['owner', 'front_desk', 'phone'], cancel_request: ['owner'], expense_added: [], inventory_issue: ['owner', 'manager'], shop_price: ['owner', 'manager'], locker_price: ['owner', 'manager'], shop_low: ['owner', 'manager'], payment_to_verify: ['owner', 'manager'], plan_submitted: ['owner'], pt_request: ['owner'], feedback: ['owner', 'manager'], waiver_request: ['owner'], leave_request: ['owner', 'manager'], staff_late: ['owner', 'manager'], staff_not_in: ['owner', 'manager'],
};
const NOTIF_SETUP_MSG = 'Notifications need <b>012_notifications.sql</b> run in Supabase (SQL Editor).';

const notifPrefs = () => { try { return { sound: true, popup: false, ...JSON.parse(localStorage.getItem('gg-notif') || '{}') }; } catch (_) { return { sound: true, popup: false }; } };
const setNotifPrefs = p => { try { localStorage.setItem('gg-notif', JSON.stringify({ ...notifPrefs(), ...p })); } catch (_) {} };

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [[740, 0], [1110, .13]].forEach(([f, t]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + t + .02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + .35);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + .4);
    });
    setTimeout(() => ctx.close?.(), 900);
  } catch (_) {}
}
function notifAgo(ts) {
  const m = Math.round((Date.now() - new Date(ts)) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

async function loadNotifs() {
  if (ME.onPhone) return;                                   // the phone keeps showing its own, not hers
  const { data, error } = await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(40);
  if (error) { NOTIF.ok = false; drawBell(); return; }
  NOTIF.ok = true;
  const fresh = data.filter(n => !n.read_at && !NOTIF.seen.has(n.id));
  data.forEach(n => NOTIF.seen.add(n.id));
  NOTIF.list = data;
  if (!NOTIF.first && fresh.length) announce(fresh);
  NOTIF.first = false;
  drawBell();
  if (NOTIF.open) drawNotifList();
}

function announce(fresh) {
  const p = notifPrefs();
  if (p.sound) chime();
  const b = $('bell-btn'); if (b) { b.classList.remove('ring'); void b.offsetWidth; b.classList.add('ring'); }
  const n = fresh[0];
  toast(fresh.length > 1 ? `${fresh.length} new notifications` : `${n.title}${n.body ? ': ' + n.body : ''}`, 'good');
  if (document.hidden && notifState() === 'granted') {
    fresh.slice(0, 3).forEach(x => {
      try {
        sysNotif(x.title, { body: x.body || '', icon: 'assets/icon-192.png', badge: 'assets/icon-192.png', tag: x.id, data: { link: x.link || '', id: x.id } });
      } catch (_) {}
    });
  }
}

function drawBell() {
  const b = $('bell-btn'); if (!b) return;
  const n = NOTIF.list.filter(x => !x.read_at).length;
  b.querySelector('.bell-count')?.remove();
  if (n) b.insertAdjacentHTML('beforeend', `<span class="bell-count">${n > 99 ? '99+' : n}</span>`);
  try { if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } catch (_) {}
  b.setAttribute('aria-label', n ? `Notifications, ${n} unread` : 'Notifications');
}

function openNotifs() {
  closeNotifs();
  NOTIF.open = true; $('bell-btn')?.setAttribute('aria-expanded', 'true');
  const p = notifPrefs();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="notif-panel" id="notif-panel" role="dialog" aria-label="Notifications">
      <div class="notif-head"><h2>Notifications</h2>
        <div class="btn-row"><button class="btn btn-ghost sm" id="n-read">Mark all read</button><button class="btn btn-ghost sm" id="n-clear">Clear</button></div></div>
      <ul class="notif-list" id="notif-list"></ul>
      <div class="notif-foot">
        <label><input type="checkbox" id="n-sound" ${p.sound ? 'checked' : ''}> Sound</label>
        <span class="n-device ${notifState() === 'granted' ? 'ok' : ''}">${notifState() === 'granted' ? '✓ On for this device' : 'Off for this device'}</span>
        ${ME.role === 'owner' ? '<a href="#settings" id="n-settings" style="margin-left:auto">Who gets what</a>' : ''}
        <div class="n-push" id="n-push"></div>
      </div>
    </div>`);
  drawNotifList(); drawPushLine();
  $('n-read').addEventListener('click', async () => {
    const ids = NOTIF.list.filter(x => !x.read_at).map(x => x.id); if (!ids.length) return;
    const now = new Date().toISOString(); NOTIF.list.forEach(x => { if (!x.read_at) x.read_at = now; });
    drawBell(); drawNotifList();
    await sb.from('notifications').update({ read_at: now }).in('id', ids);
  });
  $('n-clear').addEventListener('click', async e => {
    const ids = NOTIF.list.filter(x => x.read_at).map(x => x.id);
    if (!ids.length) return toast('Only read notifications are cleared. Nothing to clear yet.');
    if (!confirmInline(e.currentTarget, 'Clear read?')) return;
    NOTIF.list = NOTIF.list.filter(x => !x.read_at); drawNotifList();
    await sb.from('notifications').delete().in('id', ids);
  });
  $('n-sound').addEventListener('change', e => { setNotifPrefs({ sound: e.target.checked }); if (e.target.checked) chime(); });
  $('n-settings')?.addEventListener('click', () => { closeNotifs(); SETTINGS_JUMP = 'notif'; });
  setTimeout(() => document.addEventListener('click', outsideNotif), 0);
  document.addEventListener('keydown', escNotif);
}
function outsideNotif(e) { if (!e.target.closest('#notif-panel') && !e.target.closest('#bell-btn')) closeNotifs(); }
function escNotif(e) { if (e.key === 'Escape') { closeNotifs(); $('bell-btn')?.focus(); } }
function closeNotifs() {
  NOTIF.open = false; $('bell-btn')?.setAttribute('aria-expanded', 'false');
  $('notif-panel')?.remove();
  document.removeEventListener('click', outsideNotif); document.removeEventListener('keydown', escNotif);
}

// Notifications that somebody has to act on can become a task (administrator and managers)
const ntWho = n => String(n.body || '').split(' · ')[0];      // most of these start with the person's name
const NT_TASK = {
  renewals_due: () => 'Call members whose plan is ending', member_expired_in: n => `Renewal to collect: ${ntWho(n)}`, new_member: n => `Welcome call: ${ntWho(n)}`, pending_approval: n => `Check registration: ${ntWho(n)}`,
  staff_late: n => `Talk to ${ntWho(n)} about coming late`, staff_not_in: n => `Call ${ntWho(n)}: not checked in`, shop_low: n => `Restock: ${n.title.replace(/ running low$/i, '')}`, inventory_issue: n => n.title,
  feedback: n => `Follow up: ${n.title.toLowerCase()}`, member_request: n => `${n.title}: ${ntWho(n)}`, member_pt_request: n => `${n.title}: ${ntWho(n)}`, pt_request: n => n.title,
  bio_down: n => n.title, phone_pin: n => n.title, scan_to_check: n => n.title, payment_to_verify: n => n.title, waiver_request: n => n.title, cancel_request: n => n.title, desk_message: n => n.title, coach_message: n => n.title,
  shift_closed: n => `Check: ${n.title}`, discount_other: n => `Check: ${n.title}`, shop_price: n => `Check: ${n.title}`, locker_price: n => `Check: ${n.title}`, fee_edited: n => `Check: ${n.title}`, name_fixed: n => `Check: ${n.title}`,
};
const ntMade = (id, who) => { let m = {}; try { m = JSON.parse(localStorage.getItem('gg-nt-task') || '{}'); if (who) { m[id] = who; localStorage.setItem('gg-nt-task', JSON.stringify(Object.fromEntries(Object.entries(m).slice(-150)))); } } catch (_) {} return m[id]; };
function ntTask(n) {
  closeNotifs();
  const mid = /^member:([\w-]+)$/.exec(n.link || '')?.[1];
  const sheet = (html, title) => { const b = openModal({ title, body: html.replace(/^<h3>.*?<\/h3>/, '') }); b.addEventListener('click', e => { if (e.target.closest('[data-shut]')) closeModal(); }); b.close = closeModal; return b; };
  msMakeTask({ body: n.body || '' }, sheet, { title: NT_TASK[n.kind](n).slice(0, 200), member: mid && { id: mid, name: 'this member' }, source: `From a notification, ${new Date(n.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}`,
    done: who => { ntMade(n.id, who); if (!n.read_at) { n.read_at = new Date().toISOString(); drawBell(); sb.from('notifications').update({ read_at: n.read_at }).eq('id', n.id).then(() => {}); } } });
}

function drawNotifList() {
  const ul = $('notif-list'); if (!ul) return;
  if (NOTIF.ok === false) { ul.innerHTML = `<li class="notif-empty">${ME.role === 'owner' ? NOTIF_SETUP_MSG : 'Notifications aren’t set up yet.'}</li>`; return; }
  if (!NOTIF.list.length) { ul.innerHTML = '<li class="notif-empty">You’re all caught up.</li>'; return; }
  ul.innerHTML = NOTIF.list.map(n => `
    <li class="notif ${n.read_at ? '' : 'unread'}" data-id="${n.id}" tabindex="0">
      <span class="dot"></span>
      <div class="notif-text"><strong>${esc(n.title)}</strong>${n.body ? `<p>${esc(n.body)}</p>` : ''}<time datetime="${n.created_at}">${notifAgo(n.created_at)}</time>${!isBossRole(ME.role) || !NT_TASK[n.kind] ? '' : ntMade(n.id) ? `<span class="nt-made">✓ Task given to ${esc(ntMade(n.id))}</span>` : `<button type="button" class="nt-task" data-nt="${n.id}">Make a task</button>`}</div>
      <button class="notif-x" data-x="${n.id}" aria-label="Remove">×</button>
    </li>`).join('');
  ul.querySelectorAll('.notif').forEach(li => {
    const n = NOTIF.list.find(x => x.id === li.dataset.id);
    const go = e => { if (e.target.closest('[data-x], [data-nt]')) return; goNotif(n); };
    li.addEventListener('click', go);
    li.addEventListener('keydown', e => { if (e.key === 'Enter') go(e); });
  });
  ul.querySelectorAll('[data-nt]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); ntTask(NOTIF.list.find(x => x.id === b.dataset.nt)); }));
  ul.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', async () => {
    NOTIF.list = NOTIF.list.filter(x => x.id !== b.dataset.x); drawBell(); drawNotifList();
    await sb.from('notifications').delete().eq('id', b.dataset.x);
  }));
}

let SETTINGS_JUMP = null;
async function goNotif(n) {
  closeNotifs();
  if (!n.read_at) { n.read_at = new Date().toISOString(); drawBell(); sb.from('notifications').update({ read_at: n.read_at }).eq('id', n.id).then(() => {}); }
  const link = n.link || '';
  if (link === 'workouts:requests') { WK.tab = 'review'; WK.editing = null; location.hash === '#workouts' ? route(true) : (location.hash = '#workouts'); }
  else if (link.startsWith('diet:')) openDiet(link.slice(5));
  else if (/^(coach|desk|staff):/.test(link)) { const [, kind, id] = link.match(/^(\w+):(.+)$/), who = String(n.title || '').replace(/^Message (for reception )?from | to all staff$/g, '');
    location.hash = '#messages'; setTimeout(() => msOpen({ kind, id, name: id === 'all' ? 'All staff' : who }), 500); }
  else if (link.startsWith('task:')) { if (currentView !== 'tasks') location.hash = '#tasks'; setTimeout(() => msOpen({ kind: 'task', id: link.slice(5), name: String(n.title || '').replace(/^.*?: /, '') }), 500); }
  else if (link.startsWith('workouts:')) { WK.tab = null; openPlan(link.slice(9)); }
  else if (link.startsWith('member:')) { if (currentView !== 'members') location.hash = '#members'; setTimeout(() => openMember(link.slice(7)), 300); }
  else if (link === 'members:due') { MEM.filter = 'expiring'; location.hash === '#members' ? route(true) : (location.hash = '#members'); }
  else if (link.startsWith('payments:')) { PAY.tab = { cancels: 'cancels', closings: 'today', expenses: 'expenses', online: 'online' }[link.slice(9)] || 'today'; if (PAY.tab === 'online') PAY.onlineShow = 'todo'; location.hash === '#payments' ? route(true) : (location.hash = '#payments'); }
  else if (link === 'shop') { SHOP.tab = 'items'; SHOP.cat = 'low'; location.hash === '#shop' ? route(true) : (location.hash = '#shop'); }
  else if (link === 'biometric') {   // bosses: the machine's page; reception: check-in by hand
    const to = isBossRole(ME.role) ? 'settings' : 'attendance';
    if (to === 'settings') SETTINGS_TAB = 'bio';
    location.hash === '#' + to ? route(true) : (location.hash = '#' + to);
  }
  else if (link === 'scans') { if (typeof openScanQueue === 'function') openScanQueue(); }
  else if (link === 'leave') { TEAM.tab = 'leave'; location.hash === '#staff' ? route(true) : (location.hash = '#staff'); }
  else if (link === 'staff') { TEAM.tab = 'today'; location.hash === '#staff' ? route(true) : (location.hash = '#staff'); }
  else if (link) { location.hash === '#' + link ? route(true) : (location.hash = '#' + link); }
}

function startNotifs() {
  loadNotifs();
  pushSetup();
  const due = () => { sb.rpc('notify_due').then(() => {}, () => {}); sb.rpc('bio_watch_mine').then(() => {}, () => {}); };
  due();
  clearInterval(NOTIF.timer);
  NOTIF.timer = setInterval(() => { due(); loadNotifs(); checkMyAccess(); }, 120000);   // also a safety net if live updates drop
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadNotifs(); checkMyAccess(); } });
  try {
    if (sb.channel && !window.__notifCh) {
      window.__notifCh = sb.channel('gym-notifs').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${ME.user.id}` }, () => loadNotifs()).subscribe();
    }
  } catch (_) {}
}

// A login switched off in Staff: sign them out
async function checkMyAccess() {
  if (!ME.staff || ME.role === 'owner' || ME.onPhone) return;
  const { data, error } = await sb.from('staff').select('active').eq('id', ME.user.id).maybeSingle();
  if (error || (data && data.active)) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="notif-gate"><div class="ng-card"><h2>Access turned off</h2>
    <p class="muted">Your login has been switched off by the administrator. Ask them if you think this is a mistake.</p>
    <div class="ng-btns"><button class="btn btn-primary" onclick="logout()">OK</button></div></div></div>`);
  setTimeout(() => logout(), 8000);
}

/* ---------- Settings → Notifications (administrator) ---------- */
async function drawNotifSettings(box) {
  const [{ data: st, error }, { data: staff }] = await Promise.all([
    sb.from('notification_settings').select('*'),
    sb.from('staff').select('id, full_name, role, section, active').eq('active', true).order('full_name'),
  ]);
  if (error) { box.innerHTML = `<h2>Notifications</h2><p class="muted">${NOTIF_SETUP_MSG}</p>`; return; }
  const rank = { owner: 0, manager: 1, front_desk: 2, trainer: 3, phone: 4 };
  const people = (staff || []).filter(p => p.role !== 'worker').sort((a, b) => rank[a.role] - rank[b.role] || a.full_name.localeCompare(b.full_name));
  const set = Object.fromEntries((st || []).map(r => [r.kind, r]));
  const gets = (kind, p) => {
    const r = set[kind];
    if (r?.people && (r.known || []).includes(p.id)) return r.people.includes(p.id);
    return NOTIF_KINDS[kind][2] ? true : (NOTIF_DEFAULT_ROLES[kind] || []).includes(p.role);
  };
  box.innerHTML = `
    <h2>Notifications</h2>
    <p class="muted small">Choose which notifications each person gets on the bell. Untick a whole kind to switch it off for everyone. Gents/Ladies notifications only ever go to the receptionist of that section.</p>
    <div class="ns-wrap"><table class="ns-table">
      <thead><tr><th>Notification</th>${people.map(p => `<th>${esc(p.id === ME.user.id ? 'Me' : p.full_name.split(' ')[0])}<small>${ROLE_LABELS[p.role]}${p.section ? ' · ' + SECTION_LABEL[p.section] : ''}</small></th>`).join('')}</tr></thead>
      <tbody>${Object.entries(NOTIF_KINDS).map(([k, [name, when, who]]) => {
        const on = set[k]?.enabled !== false;
        return `<tr data-kind="${k}" class="${on ? '' : 'off'}">
          <td class="ns-kind"><b>${name}</b><span>${when}${who ? `. Only goes to ${who.toLowerCase()}.` : ''}</span>
            <label class="switch"><input type="checkbox" data-on ${on ? 'checked' : ''}><span class="track"></span><span class="small">${on ? 'On' : 'Off'}</span></label></td>
          ${people.map(p => `<td><input type="checkbox" data-p="${p.id}" aria-label="${esc(p.full_name)} gets ${name}" ${gets(k, p) ? 'checked' : ''} ${on ? '' : 'disabled'}></td>`).join('')}
        </tr>`; }).join('')}</tbody>
    </table></div>
    <p class="muted small">New staff get the usual notifications for their role until you change their ticks here. Each person can also turn the sound and phone pop-ups on or off from their own bell.</p>
    <div class="btn-row end"><button type="button" class="btn btn-ghost" id="ns-reset">Back to usual</button><button type="button" class="btn btn-primary" id="ns-save">Save notifications</button></div>`;
  box.querySelectorAll('[data-on]').forEach(c => c.addEventListener('change', () => {
    const tr = c.closest('tr'); tr.classList.toggle('off', !c.checked);
    c.nextElementSibling.nextElementSibling.textContent = c.checked ? 'On' : 'Off';
    tr.querySelectorAll('[data-p]').forEach(x => x.disabled = !c.checked);
  }));
  $('ns-reset').addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Reset all?')) return;
    await busy(e.currentTarget, '…', async () => {
      const { error } = await sb.from('notification_settings').delete().in('kind', Object.keys(NOTIF_KINDS));
      if (error) return toast(errText(error), 'bad');
      toast('Notifications back to the usual', 'good'); drawNotifSettings(box);
    });
  });
  $('ns-save').addEventListener('click', async e => {
    const rows = [...box.querySelectorAll('tr[data-kind]')].map(tr => ({
      gym_id: ME.gym.id, kind: tr.dataset.kind, enabled: tr.querySelector('[data-on]').checked,
      people: [...tr.querySelectorAll('[data-p]:checked')].map(x => x.dataset.p),
      known: people.map(p => p.id),
    }));
    await busy(e.currentTarget, 'Saving…', async () => {
      const { error } = await sb.from('notification_settings').upsert(rows, { onConflict: 'gym_id,kind' });
      if (error) return toast(errText(error), 'bad');
      toast('Notification settings saved', 'good');
    });
  });
}
