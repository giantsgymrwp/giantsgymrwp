// App shell + dashboard (Phase 1)

const NAV = [
  { id: 'dashboard',  label: 'Dashboard',     roles: ['owner', 'manager', 'front_desk', 'trainer'], ready: true },
  { id: 'members',    label: 'Members',       roles: ['owner', 'manager', 'front_desk', 'trainer'], ready: true },
  { id: 'whatsapp',   label: 'WhatsApp',      roles: ['owner', 'manager', 'front_desk'], ready: true },
  { id: 'payments',   label: 'Payments',      roles: ['owner', 'manager', 'front_desk'] },
  { id: 'attendance', label: 'Check-in',      roles: ['owner', 'manager', 'front_desk'] },
  { id: 'mywork',     label: 'My work',       roles: ['front_desk', 'trainer'], ready: true },
  { id: 'workouts',   label: 'Workout Plans', roles: ['owner', 'manager', 'trainer'] },
  { id: 'plans',      label: 'Plans & Fees',  roles: ['owner', 'manager'], ready: true },
  { id: 'staff',      label: 'Staff',         roles: ['owner', 'manager'], ready: true },
  { id: 'reports',    label: 'Reports',       roles: ['owner', 'manager'] },
  { id: 'settings',   label: 'Settings',      roles: ['owner', 'manager'], ready: true },
];

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function startOfMonth() { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(1); return d; }

function renderNav(role) {
  $('nav').innerHTML = NAV.filter(n => n.roles.includes(role)).map((n, i) => `
    <a style="--i:${i}" href="#${n.id}" data-view="${n.id}" class="nav-item ${n.ready ? '' : 'disabled'}"
       ${n.ready ? '' : 'aria-disabled="true" tabindex="-1"'}>
      <span>${n.label}</span>${n.ready ? '' : '<span class="soon">Soon</span>'}
    </a>`).join('');
  if (!$('nav').dataset.wired) {
    $('nav').dataset.wired = 1;
    $('nav').addEventListener('click', e => {
      const a = e.target.closest('.nav-item');
      if (a && a.classList.contains('disabled')) { e.preventDefault(); return; }
      window.closeMenu?.();
    });
  }
}

// ---------- Screens: #dashboard, #members, #plans, #staff, #settings ----------
let currentView = null;
async function route(force = false) {
  if (!ME.role) return;
  let view = (location.hash || '#dashboard').slice(1);
  if (ME.closed && view !== 'mywork') { currentView = null; return showClosed(ME.desk); }
  const nav = NAV.find(n => n.id === view);
  if (!nav || !nav.ready || !nav.roles.includes(ME.role) || !VIEWS[view]) view = 'dashboard';
  if (view === currentView && !force) return;
  currentView = view;
  document.querySelectorAll('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  $('page-title').textContent = VIEWS[view].title;
  document.title = `${VIEWS[view].title} · ${ME.gym?.name || 'Giants Gym'}`;
  const el = $('content');
  el.dataset.view = view;
  if (!force) el.innerHTML = '<div class="charging" role="status"><span></span><p class="muted">Loading…</p></div>';
  try { await VIEWS[view].render(el); }
  catch (err) { console.error(err); el.innerHTML = `<div class="panel narrow"><h2>Something went wrong</h2><p class="muted">${esc(errText(err))}</p></div>`; }
  if (el.dataset.view === view && !force) stagger(el);
}
window.addEventListener('hashchange', () => route());

function statCard(label, value, note = '', tone = '', isMoney = false) {
  return `<div class="stat ${tone}">
    <span class="stat-label">${label}</span>
    <span class="stat-value" data-count="${Number(value) || 0}" ${isMoney ? 'data-money="1"' : ''}>${isMoney ? money(0) : 0}</span>
    ${note ? `<span class="stat-note">${note}</span>` : ''}
  </div>`;
}

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Count numbers up from 0 once each card has landed
function animateCounts(root) {
  root.querySelectorAll('.stat-value[data-count]').forEach((el, i) => {
    const target = Number(el.dataset.count), isMoney = !!el.dataset.money;
    const show = v => { el.textContent = isMoney ? money(v) : Math.round(v).toLocaleString(GG_CONFIG.LOCALE); };
    if (REDUCED || !target) { show(target); return; }
    const delay = 250 + i * 80, dur = 900;
    setTimeout(() => {
      const t0 = performance.now();
      (function step(now) {
        const t = Math.min(Math.max((now - t0) / dur, 0), 1), e = 1 - Math.pow(1 - t, 3);
        show(Math.max(target * e, 0));
        if (t < 1) requestAnimationFrame(step);
      })(t0);
    }, delay);
  });
}

// Give each animated item its place in the stagger
function stagger(root) {
  [['.stat', 0], ['.panel', 0], ['.table tbody tr', 0], ['.list li', 0]].forEach(([sel]) =>
    root.querySelectorAll(sel).forEach((el, i) => el.style.setProperty('--i', i)));
  root.classList.remove('enter'); void root.offsetWidth; root.classList.add('enter');
}

async function countRows(query) {
  const { count, error } = await query;
  if (error) console.error(error);
  return count ?? 0;
}

async function renderStaffDashboard() {
  const role = ME.role;
  const canSeeMoney = isBossRole(role) || role === 'front_desk';
  const today = startOfToday().toISOString();

  const tasks = {
    active:   countRows(sb.from('member_status').select('member_id', { count: 'exact', head: true }).in('status', ['active', 'expiring_soon'])),
    expiring: countRows(sb.from('member_status').select('member_id', { count: 'exact', head: true }).eq('status', 'expiring_soon')),
    expired:  countRows(sb.from('member_status').select('member_id', { count: 'exact', head: true }).eq('status', 'expired')),
    checkins: countRows(sb.from('attendance').select('id', { count: 'exact', head: true }).gte('checked_in_at', today)),
    plans:    countRows(sb.from('plans').select('id', { count: 'exact', head: true }).eq('active', true)),
    renewals: sb.from('member_status').select('member_id, full_name, member_code, plan_name, end_date, status, days_left')
                .in('status', ['expiring_soon', 'expired']).gte('days_left', -30)
                .order('days_left', { ascending: true }).limit(20),
    pending:  countRows(sb.from('member_status').select('member_id', { count: 'exact', head: true }).eq('status', 'pending')),
    gents:    countRows(sb.from('member_status').select('member_id', { count: 'exact', head: true }).eq('section', 'gents').in('status', ['active', 'expiring_soon'])),
    ladies:   countRows(sb.from('member_status').select('member_id', { count: 'exact', head: true }).eq('section', 'ladies').in('status', ['active', 'expiring_soon'])),
    recent:   sb.from('attendance').select('id, checked_in_at, method, members(full_name, member_code)')
                .gte('checked_in_at', today).order('checked_in_at', { ascending: false }).limit(10),
  };
  if (canSeeMoney) {
    tasks.monthPay = sb.from('payments').select('amount').gte('paid_at', startOfMonth().toISOString());
    tasks.todayPay = sb.from('payments').select('amount').gte('paid_at', today);
  }

  const keys = Object.keys(tasks);
  const vals = await Promise.all(Object.values(tasks));
  const r = Object.fromEntries(keys.map((k, i) => [k, vals[i]]));
  const sum = res => (res?.data || []).reduce((t, p) => t + Number(p.amount), 0);

  const monthName = new Date().toLocaleDateString(GG_CONFIG.LOCALE, { month: 'long' });
  const stats = [
    statCard('Active members', r.active, role === 'front_desk' ? `${SECTION_LABEL[ME.section] || ''} section` : `Gents ${r.gents} · Ladies ${r.ladies}`),
    statCard("Today's check-ins", r.checkins),
    statCard('Renewals (7 days)', r.expiring, '', r.expiring ? 'tone-yellow' : ''),
    statCard('Expired', r.expired, '', r.expired ? 'tone-red' : ''),
  ];
  if (isBossRole(role)) stats.push(statCard(`Revenue · ${monthName}`, sum(r.monthPay), `Today: ${money(sum(r.todayPay))}`, 'tone-brand', true));
  else if (role === 'front_desk') stats.push(statCard('Collected today', sum(r.todayPay), '', 'tone-brand', true));

  const renewals = r.renewals.data || [];
  const recent = r.recent.data || [];

  let setupHint = '';
  if (isBossRole(role) && r.plans === 0) {
    setupHint = `<div class="hint">
      <strong>Getting started:</strong> add your membership plans under <a href="#plans">Plans &amp; Fees</a>,
      then staff logins under <a href="#staff">Staff</a>. Then register members under <a href="#members">Members</a>.
    </div>`;
  }
  if (isBossRole(role)) {
    const { count: sc } = await sb.from('paper_scans').select('id', { count: 'exact', head: true }).eq('status', 'to_check');
    if (sc) setupHint += `<a class="hint hint-link" href="#members" onclick="setTimeout(openScanQueue, 400)">
      <strong>${sc} paper form${sc === 1 ? '' : 's'} sent to you to check</strong><span>Check now →</span></a>`;
    const { count: lv } = await sb.from('staff_leave').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    if (lv) setupHint += `<a class="hint hint-link" href="#staff" onclick="TEAM.tab='leave'">
      <strong>${lv} staff leave request${lv === 1 ? '' : 's'} waiting</strong><span>Review →</span></a>`;
  }
  if (isBossRole(role) && r.pending) {
    setupHint += `<a class="hint hint-link" href="#members" onclick="MEM.filter='pending'">
      <strong>${r.pending} new registration${r.pending === 1 ? '' : 's'} awaiting your approval</strong><span>Review →</span></a>`;
  }

  if ($('content').dataset.view !== 'dashboard') return;
  $('content').innerHTML = `
    ${setupHint}
    <div class="stats">${stats.join('')}</div>

    <div class="grid-2">
      <div class="panel">
        <div class="panel-head"><h2>Renewals due</h2><span class="muted">${renewals.length} member${renewals.length === 1 ? '' : 's'}</span></div>
        ${renewals.length ? `
        <table class="table">
          <thead><tr><th>Member</th><th>Plan</th><th>Ends</th><th></th></tr></thead>
          <tbody>${renewals.map(m => `
            <tr>
              <td><strong>${esc(m.full_name)}</strong><br><span class="muted small">${esc(m.member_code || '')}</span></td>
              <td>${esc(m.plan_name || '—')}</td>
              <td>${fmtDay(m.end_date)}</td>
              <td>${statusPill(m.status, m.days_left)}</td>
            </tr>`).join('')}
          </tbody>
        </table>` : `<p class="empty">No renewals due this week.</p>`}
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Today's check-ins</h2><span class="muted">${r.checkins}</span></div>
        ${recent.length ? `
        <ul class="list">${recent.map(a => `
          <li>
            <span><strong>${esc(a.members?.full_name || 'Member')}</strong> <span class="muted small">${esc(a.members?.member_code || '')}</span></span>
            <span class="muted">${new Date(a.checked_in_at).toLocaleTimeString(GG_CONFIG.LOCALE, { hour: 'numeric', minute: '2-digit' })}</span>
          </li>`).join('')}
        </ul>` : `<p class="empty">No check-ins yet today.</p>`}
      </div>
    </div>`;
  stagger($('content'));
  animateCounts($('content'));
}

VIEWS.dashboard = {
  title: 'Dashboard',
  render: () => ME.role ? renderStaffDashboard() : null,
};

function renderMessage(title, body) {
  $('content').innerHTML = `<div class="panel narrow"><h2>${title}</h2><p class="muted">${body}</p></div>`;
  stagger($('content'));
}

// Splash screen with the logo every time the app opens or is refreshed
const SPLASH_MIN_MS = REDUCED ? 0 : 1500;
const splashStart = performance.now();
$('splash').querySelector('.splash-name').innerHTML = [...'GIANTS GYM']
  .map((c, i) => `<span class="ch" style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('');

// Arriving straight from login? Skip the splash and open the portal at once.
const FROM_LOGIN = document.documentElement.classList.contains('from-login');
let CACHED = null;
try { sessionStorage.removeItem('gg-warp'); if (FROM_LOGIN) CACHED = JSON.parse(sessionStorage.getItem('gg-me') || 'null'); } catch (_) {}
if (FROM_LOGIN) $('splash').remove(); else { $('warp-in').remove(); $('warp-ring').remove(); }

function openPortal() {
  const w = $('warp-in'), ring = $('warp-ring');
  if (!w) return;
  const size = 1.6 * Math.max(innerWidth, innerHeight) * 2;   // matches the 160vmax hole
  requestAnimationFrame(() => requestAnimationFrame(() => {
    w.classList.add('open');
    ring.classList.add('open');
    ring.style.width = ring.style.height = `${size}px`;
  }));
  setTimeout(() => { w.remove(); ring.remove(); document.documentElement.classList.remove('from-login'); }, 1100);
}

async function hideSplash() {
  if (!$('splash')) return;
  const wait = SPLASH_MIN_MS - (performance.now() - splashStart);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  const sp = $('splash');
  sp.classList.add('out');
  setTimeout(() => sp.remove(), REDUCED ? 0 : 550);
}

function revealShell() {
  if (!$('shell').hidden) return;
  $('shell').hidden = false;
  $('shell').classList.add('enter');
  $('today').textContent = new Date().toLocaleDateString(GG_CONFIG.LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
  wireMobileMenu();
}

// Mobile menu: open with the button or a swipe from the left edge;
// close by tapping outside, swiping it back to the left, or Esc.
function wireMobileMenu() {
  const sb_ = $('sidebar'), scrim = $('scrim');
  const setOpen = open => {
    sb_.classList.toggle('open', open); scrim.classList.toggle('on', open);
    $('menu-btn').setAttribute('aria-expanded', open);
  };
  $('menu-btn').addEventListener('click', () => setOpen(!sb_.classList.contains('open')));
  scrim.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sb_.classList.contains('open') && !$('modal')) setOpen(false); });
  window.closeMenu = () => setOpen(false);

  let x0 = null, y0 = 0, dx = 0, mode = null;   // mode: 'close' (dragging the open menu) or 'open' (edge swipe)
  const W = () => sb_.offsetWidth;
  document.addEventListener('touchstart', e => {
    if (innerWidth > 860 || $('modal')) return;
    const t = e.touches[0];
    if (sb_.classList.contains('open')) mode = 'close';
    else if (t.clientX < 24) mode = 'open';
    else return;
    x0 = t.clientX; y0 = t.clientY; dx = 0;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (x0 === null) return;
    const t = e.touches[0];
    dx = t.clientX - x0;
    if (Math.abs(t.clientY - y0) > Math.abs(dx) && Math.abs(dx) < 10) return;   // vertical scroll, leave it
    sb_.classList.add('dragging');
    const off = mode === 'close' ? Math.min(0, dx) : Math.min(0, -W() + Math.max(0, dx));
    sb_.style.transform = `translateX(${off}px)`;
    scrim.classList.add('on'); scrim.style.opacity = String(1 + off / W());
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (x0 === null) return;
    sb_.classList.remove('dragging'); sb_.style.transform = ''; scrim.style.opacity = '';
    if (mode === 'close') setOpen(!(dx < -50));
    else setOpen(dx > 50);
    x0 = null; mode = null;
  });
}

// Fill sidebar name/role/menu (works with the full identity or the login snapshot)
function setupShell(me) {
  if (me.gym?.name) { $('gym-name').textContent = me.gym.name; document.title = `${me.gym.name} · Dashboard`; }
  if (me.staff) {
    $('me-name').textContent = me.staff.full_name;
    $('me-role').textContent = ROLE_LABELS[me.staff.role];
    renderNav(me.staff.role);
  } else if (me.member) {
    $('me-name').textContent = me.member.full_name;
    $('me-role').textContent = 'Member';
    $('nav').innerHTML = '';
  } else {
    $('me-name').textContent = me.user?.email || me.email || '';
    $('me-role').textContent = 'No access';
    $('nav').innerHTML = '';
  }
}

// Receptionist outside their section's hours
function showClosed(st) {
  renderNav('front_desk');
  $('nav').querySelectorAll('.nav-item').forEach(a => { if (a.dataset.view !== 'mywork') a.remove(); });
  $('page-title').textContent = `${SECTION_LABEL[st.section]} section`;
  $('content').innerHTML = `
    <div class="panel narrow closed-box">
      <h2>${SECTION_LABEL[st.section]} section is closed now</h2>
      <p class="muted">${st.opens && st.closes ? `Your hours are <strong>${fmtTime(st.opens)} – ${fmtTime(st.closes)}</strong>.` : ''}
      You can use the app again when your section opens. You can still check in for your shift and see your roster and leave.</p>
      <div class="btn-row wrap" style="justify-content:center">
        <button class="btn btn-primary" onclick="openScanner()">Scan attendance QR</button>
        <a class="btn btn-ghost" href="#mywork">My work</a>
        <button class="btn btn-ghost" onclick="location.reload()">Check again</button></div>
    </div>`;
  stagger($('content'));
}

async function fillME(me) {
  ME.user = me.user; ME.staff = me.staff; ME.member = me.member; ME.gym = me.gym;
  ME.role = me.staff?.role || null; ME.name = me.staff?.full_name || me.member?.full_name || '';
  ME.section = null; ME.closed = false;
  if (!me.staff) return;
  const [g, st] = await Promise.all([
    sb.from('gyms').select('*').eq('id', me.staff.gym_id).single(),
    sb.rpc('desk_status'),
  ]);
  ME.gymRow = g.data || {};
  if (!st.error && st.data) { ME.section = st.data.section; ME.closed = st.data.open === false; ME.desk = st.data; }
}

(async function init() {
  const instant = FROM_LOGIN && CACHED;
  if (instant) {
    // One continuous move: the portal opens straight away, data loads underneath
    setupShell(CACHED);
    revealShell();
    $('content').innerHTML = '<div class="charging" role="status"><span></span><p class="muted">Loading dashboard…</p></div>';
    openPortal();
  }

  const me = await loadIdentity();
  if (!me) { location.href = 'index.html'; return; }

  if (!instant) { await hideSplash(); revealShell(); openPortal(); }
  await fillME(me);
  if (!instant || me.staff?.role !== CACHED.staff?.role) setupShell(me);

  if (me.staff) {
    if (ME.section) $('me-role').textContent = `${ROLE_LABELS[ME.role]} · ${SECTION_LABEL[ME.section]}`;
    // Opened by scanning the attendance QR with the phone camera (…/app.html#att-CODE)
    const att = attFromScan(location.hash);
    if (att) { history.replaceState(null, '', ME.closed ? '#mywork' : (isBossRole(ME.role) ? '#staff' : '#mywork')); route(); staffPunch(att); return; }
    route();
  } else if (me.member) {
    $('page-title').textContent = `Welcome, ${me.member.full_name.split(' ')[0]}`;
    renderMessage('Member app coming soon', 'Your workouts, diet plan and progress will appear here.');
  } else {
    renderMessage('Account not linked', "This login isn't linked to a gym yet. Ask the gym administrator to add you as staff or as a member.");
  }
})();
