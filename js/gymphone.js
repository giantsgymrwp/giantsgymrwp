// The gym phone's own screen (104_gym_phone.sql): a backup login for reception. It finds a member (number, Machine ID,
// plan), checks them in, and shows whether fingerprints are being synced. No money and no phone numbers, by the database's rules.
const isGymPhone = () => ME.role === 'phone';
const GP = { q: '', list: [], h: null, seq: 0, t: null };
const gpTime = t => new Date(t).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
const gpState = m => ({ active: `<span class="pill pill-green">Until ${fmtDay(m.end)}</span>`, ended: `<span class="pill pill-red">Ended ${fmtDay(m.end)}</span>`, ahead: `<span class="pill pill-yellow">Starts ${fmtDay(m.end)}</span>`,
  none: '<span class="pill pill-yellow">No plan yet</span>', pending: '<span class="pill pill-yellow">Waiting for approval</span>' }[m.state] || '');

VIEWS.phone = {
  title: 'Gym phone',
  async render(el) {
    el.innerHTML = `<div class="gp"><p class="gp-now" id="gp-now" role="status"></p>
      <a class="btn btn-ghost gp-msgs" href="#messages">Messages <b id="gp-msgs" hidden></b></a>
      <label class="gp-find"><span>Find a member</span><input type="search" id="gp-q" placeholder="Name or number" value="${esc(GP.q)}" autocomplete="off"></label>
      <div id="gp-list" aria-live="polite"></div>
      ${ME.onPhone ? '' : '<button class="btn btn-primary gp-unlock" id="gp-unlock">Reception work<small>Payments, registrations, member cards. Needs your PIN.</small></button>'}
      <section class="panel" id="gp-today"></section></div>`;
    $('gp-unlock')?.addEventListener('click', gpUnlock);
    $('gp-q').addEventListener('input', debounce(e => { GP.q = e.target.value.trim(); gpFind(); }, 300));
    clearInterval(GP.t); GP.t = setInterval(() => { if (!$('gp-now')) return clearInterval(GP.t); if (!document.hidden) gpHome(); }, 60000);
    msBadge(); await gpHome(); if (GP.q) await gpFind();
  },
};
async function gpHome() {
  const { data: h, error } = await sb.rpc('phone_home').then(r => r, e => ({ error: e }));
  const now = $('gp-now'); if (!now) return;
  if (error) { now.className = 'gp-now bad'; now.textContent = 'Can’t reach the app. Check this phone’s internet.'; return; }
  const open = ['gents', 'ladies'].filter(s => h[s]), s = h.sync, old = !s.at || Date.now() - new Date(s.at) > 15 * 60000;
  now.className = 'gp-now';
  now.innerHTML = `<b>${open.length ? `${open.map(x => SECTION_LABEL[x]).join(' and ')} section open` : 'The gym is closed now'}</b>
    <span class="${s.set && old && open.length ? 'warn' : ''}">${!s.set ? '' : !s.at ? 'Fingerprints: not synced yet' : `Fingerprints: ${s.by === 'phone' ? 'this phone is syncing' : 'laptop is syncing'}, ${old ? `last at ${gpTime(s.at)}` : bioAgo(s.at)}`}</span>`;
  const was = GP.h && GP.h.gents + '' + GP.h.ladies; GP.h = h;
  if (was && was !== h.gents + '' + h.ladies) { GP.q = ''; GP.list = []; const q = $('gp-q'); if (q) q.value = ''; gpDraw(); msRefresh(); }     // the other section's turn
  $('gp-today').innerHTML = `<div class="panel-head"><h2>Checked in today</h2><b>${h.n}</b></div>${h.today.length ? `<ul class="gp-in">${h.today.map(x => `<li><span><b>${esc(x.name)}</b> <span class="muted small">${esc(x.code || '')}</span></span><span class="muted small">${x.m === 'biometric' ? 'Fingerprint' : 'By hand'}, ${gpTime(x.at)}</span></li>`).join('')}</ul>${h.n > h.today.length ? `<p class="muted small">Latest ${h.today.length} shown.</p>` : ''}` : `<p class="muted small">${open.length ? 'Nobody yet.' : 'Members show here when their section is open.'}</p>`}`;
}
async function gpFind() {
  const n = ++GP.seq;
  if (!GP.q) { GP.list = []; return gpDraw(); }
  const { data, error } = await sb.rpc('phone_find', { p_q: GP.q }).then(r => r, e => ({ error: e }));
  if (n !== GP.seq || !$('gp-list')) return;
  if (error) { $('gp-list').innerHTML = `<p class="error">${esc(errText(error))}</p>`; return; }
  GP.list = data || []; gpDraw();
}
function gpDraw() {
  const box = $('gp-list'); if (!box) return;
  if (!GP.q) { box.innerHTML = ''; return; }
  box.innerHTML = GP.list.length ? GP.list.map((m, i) => `<article class="gp-m"><div class="gp-top"><strong>${esc(m.name)}</strong>${gpState(m)}</div>
      <dl><div><dt>Member number</dt><dd>${esc(m.code || 'None')}</dd></div><div><dt>Machine ID</dt><dd>${m.bio ?? 'None'}</dd></div></dl>
      ${m.bio == null || m.finger || !['active', 'ahead', 'none'].includes(m.state) ? '' : `<p class="muted small">${m.finger === false ? 'Finger not scanned yet.' : 'Goes on the machine at the next sync.'} On the machine: M/OK, User Mgt., All Users, ${esc(m.name.split(' ')[0])}, Edit, Fingerprint, then the same finger 3 times.</p>`}
      <div class="btn-row wrap">${m.state === 'pending' ? '' : m.in ? `<span class="gp-ok">✓ Checked in at ${gpTime(m.in)}</span>` : `<button class="btn btn-primary" data-gp-in="${i}">Check in</button>`}
        ${m.bio == null ? `<button class="btn btn-ghost" data-gp-id="${i}">Give Machine ID</button>` : ''}<button class="btn btn-ghost" data-gp-msg="${i}">Message</button></div>
      ${ME.onPhone ? `<button class="link-btn small gp-card" data-gp-card="${i}">Open member card</button>` : m.state === 'ended' ? '<p class="muted small">To renew, tap Reception work and enter your PIN.</p>' : ''}</article>`).join('')
    : `<p class="muted small">${GP.h && !GP.h.gents && !GP.h.ladies ? 'Members can be found when their section is open.' : 'Nobody found in the section that is open now.'}</p>`;
  const act = (sel, fn, done) => box.querySelectorAll(`[data-gp-${sel}]`).forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const i = +b.getAttribute('data-gp-' + sel), m = GP.list[i], { data, error } = await sb.rpc(fn, { p_member: m.id }).then(r => r, e => ({ error: e }));
    if (error) return toast(errText(error), 'bad');
    if (GP.list[i]?.id === m.id) GP.list[i] = data; toast(done(data), 'good'); gpDraw(); gpHome();
  })));
  act('in', 'phone_checkin', m => `${m.name} is checked in`); act('id', 'phone_give_id', m => `Machine ID ${m.bio} given`);
  box.querySelectorAll('[data-gp-card]').forEach(b => b.addEventListener('click', () => openMember(GP.list[+b.dataset.gpCard].id)));
  box.querySelectorAll('[data-gp-msg]').forEach(b => b.addEventListener('click', () => { const m = GP.list[+b.dataset.gpMsg]; msOpen({ kind: 'desk', id: m.id, name: m.name, section: m.section }); }));
}
// new message from the phone: only members of the open section, found without showing phone numbers
function gpPickMember(pick) {
  const body = openModal({ title: 'Message to…', body: '<input type="search" id="gp-pq" placeholder="Name or member number" autocomplete="off" aria-label="Find a member"><div id="gp-pl" class="ms-list"><p class="muted small">Start typing…</p></div>' });
  let n = 0;
  body.querySelector('#gp-pq').addEventListener('input', debounce(async e => {
    const my = ++n, { data } = await sb.rpc('phone_find', { p_q: e.target.value }).then(r => r, () => ({})), box = $('gp-pl'); if (!box || my !== n) return;
    box.innerHTML = (data || []).map((m, i) => `<button class="ms-item" data-i="${i}"><b>${esc(m.name)}</b> <span class="muted small">${esc(m.code || '')}</span></button>`).join('') || '<p class="muted small">Nobody found in the section that is open now.</p>';
    box.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => { const m = data[+b.dataset.i]; pick({ id: m.id, full_name: m.name, section: m.section }); }));
  }, 300));
}

/* ---------- reception work on the phone (105): choose your name, enter your PIN ----------
   While it is open, the database treats every request from this phone as hers. It locks when she taps Lock,
   after 5 minutes without a touch, and whenever the app is opened again. */
const GP_IDLE = 5 * 60000;
const GP_VIEWS = ['phone', 'messages', 'members', 'online', 'whatsapp', 'payments', 'attendance', 'fees', 'requests', 'shop', 'lockers', 'inventory', 'tasks'];
async function gpUnlock() {
  const body = openModal({ title: 'Reception work', body: '<div class="charging"><span></span></div>' });
  const { data, error } = await sb.rpc('phone_people').then(r => r, e => ({ error: e }));
  if (!body.isConnected) return;
  if (error) { body.innerHTML = `<p class="hint">${/phone_people|schema cache/i.test(error.message || '') ? 'Run <b>105_phone_reception.sql</b> in Supabase to turn this on.' : esc(errText(error))}</p>`; return; }
  if (!data.length) { body.innerHTML = '<p class="muted">No receptionist’s section is open now.</p>'; return; }
  const can = data.filter(p => p.ok);
  body.innerHTML = `<form class="form gp-pin" novalidate autocomplete="off"><fieldset><legend>Who are you?</legend>
      ${data.map(p => `<label class="gp-who ${p.ok ? '' : 'off'}"><input type="radio" name="who" value="${p.id}" ${p.ok ? '' : 'disabled'} ${can.length === 1 && p.ok ? 'checked' : ''}><span><b>${esc(p.name)}</b><small class="muted">${esc(p.why || SECTION_LABEL[p.section] || '')}</small></span></label>`).join('')}</fieldset>
    ${can.length ? `<label>Your PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" class="gp-pinbox"></label>
      <p class="muted small" style="margin:0">Receipts and cash count towards your day. Tap Lock when you finish.</p>
      <p class="error" role="alert" hidden></p><div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">Open</button></div>`
      : '<p class="hint small">The administrator sets PINs in Staff, Logins, Manage.</p>'}</form>`;
  const f = body.querySelector('form'), err = t => { const p = f.querySelector('.error'); p.textContent = t; p.hidden = !t; };
  if (!can.length) return;
  if (can.length === 1) f.pin.focus();
  f.addEventListener('change', e => { if (e.target.name === 'who') f.pin.focus(); });
  f.pin.addEventListener('input', () => { f.pin.value = f.pin.value.replace(/\D/g, ''); if (f.pin.value.length === 4 && f.who.value) f.requestSubmit(); });
  f.addEventListener('submit', async e => {
    e.preventDefault(); if (f.dataset.busy) return; err('');
    if (!f.who.value) return err('Choose your name.'); if (f.pin.value.length !== 4) return err('Enter your 4-number PIN.');
    f.dataset.busy = 1;
    await busy(f.querySelector('.btn-primary'), 'Opening…', async () => {
      const { data: r, error: e2 } = await sb.rpc('phone_unlock', { p_staff: f.who.value, p_pin: f.pin.value }).then(x => x, x => ({ error: x }));
      if (e2 || !r?.ok) { f.pin.value = ''; f.pin.focus(); return err(e2 ? errText(e2) : r.msg); }
      if (!await gpAs(r)) return err('Couldn’t open it. Check the internet and try again.');
      closeModal(); currentView = null; await route(true); toast(`Open for ${r.name}`, 'good');
    });
    delete f.dataset.busy;
  });
}
// the app now works as this receptionist
async function gpAs(r) {
  const { data: d, error } = await sb.rpc('desk_status').then(x => x, x => ({ error: x }));
  if (error || d?.role !== 'front_desk') { sb.rpc('phone_lock').then(() => {}, () => {}); return false; }     // the database didn't switch: stay locked
  ME.onPhone = true;
  ME.user = { ...ME.user, id: r.id }; ME.staff = { ...ME.staff, id: r.id, full_name: r.name, role: 'front_desk', section: r.section };
  ME.role = 'front_desk'; ME.name = r.name; ME.section = r.section; ME.closed = false; ME.desk = d;
  RECV_STAFF = null; if (typeof STAFF_NAMES !== 'undefined') STAFF_NAMES = null;
  await loadTestIds();
  document.body.classList.add('on-phone');
  setupShell({ user: ME.user, staff: ME.staff, gym: ME.gym }); $('me-role').textContent = `Gym phone · ${SECTION_LABEL[r.section] || 'Reception'}`;
  let bar = $('gp-bar'); if (!bar) { bar = document.createElement('div'); bar.id = 'gp-bar'; $('content').before(bar); }
  bar.innerHTML = `<span><b>${esc(r.name)}</b> is using this phone</span><button type="button" class="btn btn-primary sm" id="gp-lock">Lock</button>`;
  $('gp-lock').addEventListener('click', () => gpLock());
  let last = Date.now(), told = Date.now(), busyT = false;
  const seen = () => { last = Date.now(); };
  ['pointerdown', 'keydown', 'input'].forEach(e => addEventListener(e, seen, { passive: true, capture: true }));
  const check = async () => {
    if (!ME.onPhone || busyT) return;
    if (Date.now() - last > GP_IDLE) return gpLock('Locked: nobody used it for 5 minutes.');
    if (Date.now() - told < 60000 || last < told) return;
    busyT = true; const at = Date.now(), t = await sb.rpc('phone_touch').then(x => x, x => ({ error: x })); busyT = false;
    if (t.error) { if (Date.now() - told > 7 * 60000) gpLock('Locked: no internet.'); return; }
    if (t.data !== true) return gpLock('Locked. If your section is still open, enter your PIN again.');
    told = at;
  };
  setInterval(check, 15000); document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  return true;
}
// Locking starts the app again, so nothing she opened stays on the phone
async function gpLock(why) {
  if (!ME.onPhone) return; ME.onPhone = false;
  $('content').innerHTML = ''; if ($('modal')) closeModal(); document.body.classList.remove('on-phone'); $('gp-bar')?.remove();
  try { sessionStorage.setItem('gp-msg', why || 'Locked'); } catch (_) {}
  await Promise.race([sb.rpc('phone_lock').then(() => {}, () => {}), new Promise(r => setTimeout(r, 4000))]);
  history.replaceState(null, '', location.pathname + '#phone'); location.reload();
}
// the app was opened: whoever used the phone before is out
async function gpStart() {
  await sb.rpc('phone_lock').then(() => {}, () => {});
  try { const m = sessionStorage.getItem('gp-msg'); if (m) { sessionStorage.removeItem('gp-msg'); setTimeout(() => toast(m), 900); } } catch (_) {}
}
/* ---------- Staff → Logins → Manage: a receptionist's PIN ---------- */
// The PIN is stored scrambled, so it can only be shown and sent right after it is set
const gpPinText = (s, pin) => `Assalam-o-Alaikum ${s.full_name.split(' ')[0]}, your PIN for the ${ME.gym?.name || 'Giants Gym'} phone is ${pin}.\n\nOn the gym phone, tap Reception work, choose your name and enter this PIN. Tap Lock when you finish.\n\nPlease don’t share it: receipts made with it are in your name.`;
function gpPinSend(s, box, pin) {
  const href = waTo(s.phone, gpPinText(s, pin));
  box.innerHTML = `<div class="gp-pinout"><span><small class="muted">New PIN for ${esc(s.full_name)}</small><b>${esc(pin)}</b></span>
    ${href ? `<a class="btn btn-primary sm wa" href="${esc(href)}" target="_blank" rel="noopener">Send on WhatsApp</a>`
      : `<form class="inline-form" novalidate><input name="ph" type="tel" inputmode="tel" placeholder="${esc(s.full_name.split(' ')[0])}’s WhatsApp number" aria-label="WhatsApp number"><button class="btn btn-ghost sm">Save number</button></form>`}
    <button type="button" class="btn btn-ghost sm" data-cp>Copy message</button>
    <small class="muted">Shown only now. To send it again later, set a new PIN.</small></div>`;
  box.querySelector('[data-cp]').addEventListener('click', async e => { const b = e.currentTarget; try { await navigator.clipboard.writeText(gpPinText(s, pin)); b.textContent = 'Copied ✓'; } catch (_) { toast('Couldn’t copy', 'bad'); } });
  box.querySelector('form')?.addEventListener('submit', async e => {
    e.preventDefault(); const v = e.target.ph.value.trim(); if (!waTo(v, 'x')) return toast('Enter a mobile number, like 0300 1234567', 'bad');
    await busy(e.target.querySelector('.btn'), 'Saving…', async () => {
      const { error } = await sb.from('staff').update({ phone: v }).eq('id', s.id); if (error) return toast(errText(error), 'bad');
      s.phone = v; gpPinSend(s, box, pin);
    });
  });
}
const gpNewPin = () => { let p; do { p = String(1000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9000); } while (/^(\d)\1{3}$/.test(p) || p === '1234' || p === '4321'); return p; };
async function gpPinBox(s, el, fresh) {
  const { data: p, error } = await sb.rpc('phone_pin_info', { p_staff: s.id }).then(r => r, e => ({ error: e }));
  if (!el?.isConnected) return;
  if (error) { el.innerHTML = /phone_pin_info|schema cache/i.test(error.message || '') ? '<p class="hint small">For a gym phone PIN, run <b>105_phone_reception.sql</b> in Supabase.</p>' : ''; return; }
  if (!p) return;
  el.innerHTML = `<form class="form pw-form" novalidate autocomplete="off"><h3 class="sub-h">Gym phone PIN</h3>
    <p class="muted small" style="margin:0">${p.set ? `PIN is set. ${p.last_used ? `Last used ${esc(chWhen(p.last_used))}.` : 'Not used yet.'}` : 'With a PIN, this receptionist can do reception work on the gym phone under their own name.'}</p>
    <div class="inline-form"><input name="pin" type="text" inputmode="numeric" maxlength="4" placeholder="${p.set ? 'New PIN' : '4 numbers'}" aria-label="Gym phone PIN"><button type="button" class="btn btn-ghost sm" data-make>Make one</button><button class="btn btn-ghost sm" data-set>${p.set ? 'Change' : 'Set PIN'}</button>${p.set ? '<button type="button" class="btn btn-ghost sm danger" data-off>Remove</button>' : ''}</div></form><div data-out></div>`;
  if (fresh) gpPinSend(s, el.querySelector('[data-out]'), fresh);
  const save = async (b, pin) => busy(b, 'Saving…', async () => {
    const { error: e2 } = await sb.rpc('phone_pin_set', { p_staff: s.id, p_pin: pin }); if (e2) return toast(errText(e2), 'bad');
    toast(pin ? 'PIN set' : 'PIN removed', 'good'); gpPinBox(s, el, pin);
  });
  const f = el.querySelector('form');
  f.addEventListener('submit', e => { e.preventDefault(); if (!/^\d{4}$/.test(f.pin.value)) return toast('The PIN must be 4 numbers', 'bad'); save(f.querySelector('[data-set]'), f.pin.value); });
  f.querySelector('[data-make]').addEventListener('click', () => { f.pin.value = gpNewPin(); f.pin.focus(); });
  f.querySelector('[data-off]')?.addEventListener('click', e => { if (confirmInline(e.currentTarget, 'Remove?')) save(e.currentTarget, ''); });
}

/* ---------- Settings → Biometric: connect the phone's backup sync ---------- */
function bioPhoneSetup(box) {
  const cmd = `curl -sL ${location.hostname === 'localhost' || location.protocol === 'file:' ? 'https://giantsgymrwp.vercel.app' : location.origin}/backup | bash`;
  const body = openModal({ title: 'Backup sync on the gym phone', wide: true, onClose: () => drawBioPanel(box), body: `
    <p style="margin-top:0">The phone waits while the laptop works. If the laptop goes quiet, the phone starts sending attendance after about 10 minutes, and stops when the laptop is back.</p>
    <ol class="bio-steps">
      <li>On the gym phone, open <b>f-droid.org</b> in Chrome and install <b>F-Droid</b>. In F-Droid, install <b>Termux</b> and <b>Termux:Boot</b>. (The Termux in the Play Store is a different version.)</li>
      <li>In the phone’s Settings, open Apps, then <b>Termux</b>, then Battery, and choose <b>Unrestricted</b>. Do the same for Termux:Boot. Open Termux:Boot once.</li>
      <li>Connect the phone to the <b>gym Wi-Fi</b>. Open Termux, type this line and press Enter:
        <span class="bio-key"><code id="bp-cmd">${esc(cmd)}</code><button class="btn btn-ghost sm" id="bp-copy">Copy</button></span></li>
      <li>It finds the machine and asks for a code. Get the code here when it asks:
        <span class="bp-code" id="bp-code"><button class="btn btn-primary" id="bp-get">Get a code</button></span></li>
      <li>When it says <b>Finished</b>, press Home. Don’t swipe Termux away.</li>
    </ol>
    <p class="muted small">As a backup, the phone sends punches and puts new members on the machine. It doesn’t switch expired members off: that waits for the laptop. Keep a screen lock on the phone.</p>
    <div class="btn-row end"><button class="btn btn-ghost" data-close>Done</button></div>` });
  body.querySelector('#bp-copy').addEventListener('click', async e => { const b = e.currentTarget; try { await navigator.clipboard.writeText(cmd); b.textContent = 'Copied ✓'; } catch (_) { toast('Select the line and copy it', 'bad'); } });
  body.querySelector('#bp-get').addEventListener('click', e => busy(e.currentTarget, 'Making…', async () => {
    const { data, error } = await sb.rpc('bio_pair_start');
    if (error) return toast(/schema cache|could not find/i.test(error.message) ? 'Run 104_gym_phone.sql in Supabase first.' : errText(error), 'bad');
    $('bp-code').innerHTML = `<strong>${esc(data.slice(0, 4))} ${esc(data.slice(4))}</strong><small class="muted">Works once, for 15 minutes.</small>`;
  }));
}
