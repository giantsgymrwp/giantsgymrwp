// App shell + dashboard (Phase 1)

const NAV = [
  { id: 'dashboard',  label: 'Dashboard',     roles: ['owner', 'front_desk', 'trainer'], ready: true },
  { id: 'members',    label: 'Members',       roles: ['owner', 'front_desk', 'trainer'] },
  { id: 'payments',   label: 'Payments',      roles: ['owner', 'front_desk'] },
  { id: 'attendance', label: 'Check-in',      roles: ['owner', 'front_desk'] },
  { id: 'workouts',   label: 'Workout Plans', roles: ['owner', 'trainer'] },
  { id: 'plans',      label: 'Plans & Fees',  roles: ['owner'] },
  { id: 'staff',      label: 'Staff',         roles: ['owner'] },
  { id: 'reports',    label: 'Reports',       roles: ['owner'] },
  { id: 'settings',   label: 'Settings',      roles: ['owner'] },
];

const $ = id => document.getElementById(id);

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function startOfMonth() { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(1); return d; }

function renderNav(role) {
  $('nav').innerHTML = NAV.filter(n => n.roles.includes(role)).map((n, i) => `
    <a style="--i:${i}" href="#${n.id}" class="nav-item ${n.id === 'dashboard' ? 'active' : ''} ${n.ready ? '' : 'disabled'}"
       ${n.ready ? '' : 'aria-disabled="true" tabindex="-1"'}>
      <span>${n.label}</span>${n.ready ? '' : '<span class="soon">Soon</span>'}
    </a>`).join('');
  $('nav').addEventListener('click', e => {
    const a = e.target.closest('.nav-item');
    if (a && a.classList.contains('disabled')) e.preventDefault();
  });
}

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

function statusPill(status, daysLeft) {
  if (status === 'expired') return `<span class="pill pill-red">Expired ${Math.abs(daysLeft)}d ago</span>`;
  if (status === 'expiring_soon') return `<span class="pill pill-yellow">${daysLeft === 0 ? 'Ends today' : `${daysLeft}d left`}</span>`;
  return `<span class="pill">${status}</span>`;
}

async function countRows(query) {
  const { count, error } = await query;
  if (error) console.error(error);
  return count ?? 0;
}

async function renderStaffDashboard(me) {
  const role = me.staff.role;
  const canSeeMoney = role === 'owner' || role === 'front_desk';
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
    statCard('Active members', r.active),
    statCard("Today's check-ins", r.checkins),
    statCard('Renewals (7 days)', r.expiring, '', r.expiring ? 'tone-yellow' : ''),
    statCard('Expired', r.expired, '', r.expired ? 'tone-red' : ''),
  ];
  if (role === 'owner') stats.push(statCard(`Revenue · ${monthName}`, sum(r.monthPay), `Today: ${money(sum(r.todayPay))}`, 'tone-brand', true));
  else if (role === 'front_desk') stats.push(statCard('Collected today', sum(r.todayPay), '', 'tone-brand', true));

  const renewals = r.renewals.data || [];
  const recent = r.recent.data || [];

  let setupHint = '';
  if (role === 'owner' && r.plans === 0) {
    setupHint = `<div class="hint">
      <strong>Getting started:</strong> no membership plans yet. The <em>Plans &amp; Fees</em> and <em>Members</em>
      screens come next. Once they're in, this dashboard fills in by itself.
    </div>`;
  }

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
              <td>${fmtDate(m.end_date)}</td>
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
  $('menu-btn').addEventListener('click', () => $('sidebar').classList.toggle('open'));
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
  if (!instant || (me.staff?.role !== CACHED.staff?.role)) setupShell(me);

  if (me.staff) {
    if (!instant) $('content').innerHTML = '<div class="charging" role="status"><span></span><p class="muted">Loading dashboard…</p></div>';
    try { await renderStaffDashboard(me); }
    catch (err) { console.error(err); renderMessage('Something went wrong', 'Could not load the dashboard. Check your internet connection and refresh.'); }
  } else if (me.member) {
    $('page-title').textContent = `Welcome, ${me.member.full_name.split(' ')[0]}`;
    renderMessage('Member app coming soon', 'Your workouts, diet plan and progress will appear here.');
  } else {
    renderMessage('Account not linked', "This login isn't linked to a gym yet. Ask the gym owner to add you as staff or as a member.");
  }
})();
