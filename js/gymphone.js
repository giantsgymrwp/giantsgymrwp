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
      <section class="panel" id="gp-today"></section></div>`;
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
      ${m.state === 'ended' ? '<p class="muted small">Renewals and payments are taken by the receptionist.</p>' : ''}</article>`).join('')
    : `<p class="muted small">${GP.h && !GP.h.gents && !GP.h.ladies ? 'Members can be found when their section is open.' : 'Nobody found in the section that is open now.'}</p>`;
  const act = (sel, fn, done) => box.querySelectorAll(`[data-gp-${sel}]`).forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const i = +b.getAttribute('data-gp-' + sel), m = GP.list[i], { data, error } = await sb.rpc(fn, { p_member: m.id }).then(r => r, e => ({ error: e }));
    if (error) return toast(errText(error), 'bad');
    if (GP.list[i]?.id === m.id) GP.list[i] = data; toast(done(data), 'good'); gpDraw(); gpHome();
  })));
  act('in', 'phone_checkin', m => `${m.name} is checked in`); act('id', 'phone_give_id', m => `Machine ID ${m.bio} given`);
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
