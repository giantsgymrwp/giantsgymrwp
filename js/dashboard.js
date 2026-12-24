// App shell + dashboard (Phase 1)

const NAV = [
  { id: 'dashboard',  label: 'Dashboard',     roles: ['owner', 'manager', 'front_desk', 'trainer'], ready: true, logo: true },   // opened by the logo
  { id: 'members',    label: 'Members',       roles: ['owner', 'manager', 'front_desk', 'trainer'], ready: true },
  { id: 'whatsapp',   label: 'WhatsApp',      roles: ['owner', 'manager', 'front_desk'], ready: true },
  { id: 'payments',   label: 'Payments',      roles: ['owner', 'manager', 'front_desk'], ready: true },
  { id: 'attendance', label: 'Check-in',      roles: ['owner', 'manager', 'front_desk'], ready: true },
  { id: 'fees',       label: 'Fees Due',      roles: ['owner', 'manager', 'front_desk'], ready: true },
  { id: 'requests',   label: 'Requests', roles: ['owner', 'manager', 'front_desk', 'trainer'], ready: true },
  { id: 'shop',       label: 'Shop',          roles: ['owner', 'manager', 'front_desk'], ready: true },
  { id: 'lockers',    label: 'Lockers',       roles: ['owner', 'manager', 'front_desk'], ready: true },
  { id: 'inventory',  label: 'Inventory',     roles: ['owner', 'manager', 'front_desk', 'trainer'], ready: true },
  { id: 'tasks',      label: 'Tasks',         roles: ['owner', 'manager', 'front_desk', 'trainer'], ready: true },
  { id: 'mywork',     label: 'My work',       roles: ['front_desk', 'trainer'], ready: true },
  { id: 'mvideos',    label: 'Exercise videos', roles: ['owner', 'manager', 'trainer'], ready: true },
  { id: 'training',   label: 'Training',      roles: ['owner', 'manager', 'front_desk', 'trainer'], ready: true },
  { id: 'workouts',   label: 'Workout Plans', roles: ['owner', 'manager', 'trainer'], ready: true },
  { id: 'nutrition',  label: 'Nutrition',     roles: ['owner', 'manager', 'trainer'], ready: true },
  { id: 'myworkout',  label: 'My workout',    roles: ['owner'], ready: true },
  { id: 'plans',      label: 'Plans & Fees',  roles: ['owner', 'manager'], ready: true },
  { id: 'staff',      label: 'Staff',         roles: ['owner', 'manager'], ready: true },
  { id: 'analysis',   label: 'Analysis',      roles: ['owner', 'manager'], ready: true },
  { id: 'feedback',   label: 'Feedback',      roles: ['owner', 'manager'], ready: true },
  { id: 'settings',   label: 'Settings',      roles: ['owner', 'manager'], ready: true },
];

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function startOfMonth() { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(1); return d; }

// Menu icons (simple line icons) and groups
const NAV_ICON = {
  members: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  requests: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4M9 7h6M9 11h4"/>',
  fees: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 15h3"/>',
  payments: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  whatsapp: '<path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.5A8.4 8.4 0 1 1 21 11.5Z"/>',
  attendance: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  lockers: '<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M12 2.5v19M8 8h1M15 8h1M8 12v2M16 12v2"/>',
  shop: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  inventory: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>',
  mywork: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  myworkout: '<path d="M14.4 14.4 9.6 9.6M18.7 21.5l2.8-2.8M2.5 5.3l2.8-2.8M3.9 9.6 9.6 3.9M14.4 20.1l5.7-5.7"/><path d="m5.3 11 7.7-5.7M11 18.7l5.7-7.7"/>',
  workouts: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
  plans: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  staff: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/><path d="M12 12v4"/>',
  analysis: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  feedback: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>',
  nutrition: '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M7 7c0-2 2-2 2-4M12 7c0-2 2-2 2-4M17 7c0-2 2-2 2-4"/>',
  mvideos: '<rect x="2" y="5" width="15" height="14" rx="2"/><path d="m17 10 5-3v10l-5-3"/><path d="M7 9.5v5l4-2.5z"/>',
  training: '<rect x="2" y="4" width="20" height="14" rx="2"/><path d="m10 8 5 3-5 3z"/><path d="M8 21h8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
};
const NAV_GROUPS = [
  ['Front desk', ['members', 'fees', 'requests', 'payments', 'shop', 'lockers', 'whatsapp', 'attendance']],
  ['Gym floor', ['tasks', 'mywork', 'inventory', 'workouts', 'nutrition', 'mvideos', 'training', 'myworkout']],
  ['Manage', ['plans', 'staff', 'analysis', 'feedback', 'settings']],
];
const navIcon = id => `<svg class="nav-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICON[id] || '<circle cx="12" cy="12" r="8"/>'}</svg>`;

function renderNav(role) {
  let i = 0;
  const mine = NAV.filter(n => n.roles.includes(role) && !n.logo);
  $('nav').innerHTML = NAV_GROUPS.map(([title, ids]) => {
    const items = ids.map(id => mine.find(n => n.id === id)).filter(Boolean)
      .sort((a, b) => (b.ready ? 1 : 0) - (a.ready ? 1 : 0));
    if (!items.length) return '';
    return `<div class="nav-group"><span class="nav-title" style="--i:${i++}">${title}</span>${items.map(n => `
      <a style="--i:${i++}" href="#${n.id}" data-view="${n.id}" class="nav-item ${n.ready ? '' : 'disabled'}"
         ${n.ready ? '' : 'aria-disabled="true" tabindex="-1"'}>
        ${navIcon(n.id)}<span class="nav-label">${n.label}</span>${n.ready ? '' : '<span class="soon">Soon</span>'}
      </a>`).join('')}</div>`;
  }).join('');
  $('nav').insertAdjacentHTML('beforeend', '<span class="nav-more" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg></span>');
  navEdges();
  if (!$('nav').dataset.wired) {
    $('nav').dataset.wired = 1;
    let t;
    $('nav').addEventListener('scroll', () => { navEdges(); $('nav').classList.add('scrolling'); clearTimeout(t); t = setTimeout(() => $('nav').classList.remove('scrolling'), 900); }, { passive: true });
    addEventListener('resize', navEdges);
    $('nav').addEventListener('click', e => {
      const a = e.target.closest('.nav-item');
      if (a && a.classList.contains('disabled')) { e.preventDefault(); return; }
      window.closeMenu?.();
    });
  }
}

// Fades at the top / bottom of the menu only when there is more to scroll to
function navEdges() {
  const n = $('nav'); if (!n) return;
  n.classList.toggle('can-up', n.scrollTop > 4);
  n.classList.toggle('can-down', n.scrollTop + n.clientHeight < n.scrollHeight - 4);
}
// Keep the current page's menu item in view
function navShowActive() {
  const a = document.querySelector('#nav .nav-item.active'), n = $('nav'); if (!a || !n) return;
  const r = a.getBoundingClientRect(), nr = n.getBoundingClientRect();
  if (r.top < nr.top + 20 || r.bottom > nr.bottom - 24) n.scrollTo({ top: a.offsetTop - n.clientHeight / 2 + a.offsetHeight / 2, behavior: 'smooth' });
  setTimeout(navEdges, 350);
}

// ---------- Screens: #dashboard, #members, #plans, #staff, #settings ----------
let currentView = null;
async function route(force = false) {
  if (!ME.role) return;
  let view = (location.hash || '#dashboard').slice(1);
  if (ME.closed && !CLOSED_OK.includes(view)) { currentView = null; return showClosed(ME.desk); }
  if (ME.closed && [...document.querySelectorAll('#nav .nav-item')].some(a => !CLOSED_OK.includes(a.dataset.view))) closedNav();
  const nav = NAV.find(n => n.id === view);
  if (!nav || !nav.ready || !nav.roles.includes(ME.role) || !VIEWS[view]) view = 'dashboard';
  if (view === currentView && !force) return;
  currentView = view;
  document.querySelectorAll('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  navShowActive();
  document.querySelectorAll('.home-logo').forEach(a => { a.classList.toggle('active', view === 'dashboard'); a.setAttribute('aria-current', view === 'dashboard' ? 'page' : 'false'); });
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
  if (ME.role === 'trainer' && typeof renderTrainerDashboard === 'function') return renderTrainerDashboard();
  const role = ME.role, boss = isBossRole(role), desk = role === 'front_desk', canSeeMoney = boss || desk;
  const now = new Date(), t = todayISO(), dom = now.getDate();
  const m0 = startOfMonth(), lm0 = new Date(m0); lm0.setMonth(m0.getMonth() - 1);
  const lmEnd = new Date(lm0); lmEnd.setDate(Math.min(dom, new Date(lm0.getFullYear(), lm0.getMonth() + 1, 0).getDate())); lmEnd.setHours(23, 59, 59, 999);
  const lmISO = lm0.toLocaleDateString('en-CA'), lmEndISO = lmEnd.toLocaleDateString('en-CA'), m0ISO = m0.toLocaleDateString('en-CA');
  const safe = p => p.then(x => x, () => ({ data: null, count: 0, error: true }));

  const [st, plansN, pays, checkins, scans, leave, duty, inv, waivers, fb] = await Promise.all([
    safe(sb.from('member_status').select('member_id, full_name, member_code, phone, section, status, days_left, end_date, plan_name, balance, join_date').limit(5000)),
    countRows(sb.from('plans').select('id', { count: 'exact', head: true }).eq('active', true)),
    canSeeMoney ? safe(sb.from('payments').select('amount, paid_at, member_id').gte('paid_at', lm0.toISOString()).limit(5000)) : Promise.resolve({ data: [] }),
    safe(sb.from('attendance').select('id, member_id, checked_in_at, members(full_name, member_code)').gte('checked_in_at', startOfToday().toISOString()).order('checked_in_at', { ascending: false }).limit(10)),
    boss ? safe(sb.from('paper_scans').select('id', { count: 'exact', head: true }).eq('status', 'to_check')) : Promise.resolve({ count: 0 }),
    boss ? safe(sb.from('staff_leave').select('id', { count: 'exact', head: true }).eq('status', 'pending')) : Promise.resolve({ count: 0 }),
    safe(sb.rpc('staff_on_duty')),
    inventoryAttention().catch(() => []),
    ME.role === 'owner' ? safe(sb.from('admission_waivers').select('id', { count: 'exact', head: true }).eq('status', 'requested')) : Promise.resolve({ count: 0 }),
    boss ? safe(sb.from('gym_feedback').select('id, kind, rating, status, message, tags, section, name, created_at').gte('created_at', new Date(Date.now() - 30 * 864e5).toISOString()).limit(500)) : Promise.resolve({ data: [] }),
  ]);
  if ($('content').dataset.view !== 'dashboard') return;

  const rows = (st.data || []).filter(m => m.status !== 'rejected' && !isTestId(m.member_id));
  if (pays.data) pays.data = pays.data.filter(p => !isTestId(p.member_id));
  if (checkins.data) checkins.data = checkins.data.filter(c => !isTestId(c.member_id));
  const active = rows.filter(m => m.status === 'active' || m.status === 'expiring_soon');
  const expiring = rows.filter(m => m.status === 'expiring_soon').sort((x, y) => x.days_left - y.days_left);
  const lapsed = rows.filter(m => m.status === 'expired' && m.days_left >= -14).sort((x, y) => y.days_left - x.days_left);
  const dues = rows.filter(m => Number(m.balance) > 0).sort((x, y) => y.balance - x.balance);
  const duesTotal = dues.reduce((t2, m) => t2 + Number(m.balance), 0);
  const pending = rows.filter(m => m.status === 'pending');
  const joinedNow = rows.filter(m => m.join_date >= m0ISO).length, joinedThen = rows.filter(m => m.join_date >= lmISO && m.join_date <= lmEndISO).length;
  const P = pays.data || [], sum = arr => arr.reduce((t2, p) => t2 + Number(p.amount), 0);
  const revNow = sum(P.filter(p => new Date(p.paid_at) >= m0)), revThen = sum(P.filter(p => { const d = new Date(p.paid_at); return d >= lm0 && d <= lmEnd; }));
  const revToday = sum(P.filter(p => new Date(p.paid_at) >= startOfToday()));
  const monthName = now.toLocaleDateString('en-GB', { month: 'long' }), lastName = lm0.toLocaleDateString('en-GB', { month: 'long' });
  const g = active.filter(m => m.section === 'gents').length, l = active.filter(m => m.section === 'ladies').length;

  const card = (label, value, note, href, tone = '', isMoney = false, onclick = '') =>
    `<a class="stat stat-link ${tone}" href="${href}" ${onclick ? `onclick="${onclick}"` : ''}>
      <span class="stat-label">${label}</span>
      <span class="stat-value" data-count="${Number(value) || 0}" ${isMoney ? 'data-money="1"' : ''}>${isMoney ? money(0) : 0}</span>
      ${note ? `<span class="stat-note">${note}</span>` : ''}</a>`;
  const FB = fb?.data || [], fbNew = FB.filter(x => x.status === 'new'), fbComplaints = fbNew.filter(x => x.kind === 'complaint');
  const rated = FB.filter(x => x.rating), avgR = rated.length ? rated.reduce((t2, x) => t2 + x.rating, 0) / rated.length : 0;
  const cards = [
    card('Active members', active.length, desk ? `${SECTION_LABEL[ME.section] || ''} section` : `Gents ${g} · Ladies ${l}`, '#members', '', false, "MEM.filter='active'"),
    card('Renewals due', expiring.length, 'in the next 7 days', ME.role === 'trainer' ? '#members' : '#fees', expiring.length ? 'tone-yellow' : '', false, ME.role === 'trainer' ? "MEM.filter='expiring'" : "FEES.tab='week'"),
    card('Fees owed', duesTotal, `${dues.length} member${dues.length === 1 ? '' : 's'}`, '#fees', duesTotal ? 'tone-red' : '', true, "FEES.tab='balance'"),
    boss ? card(`Revenue · ${monthName}`, revNow, `Today ${money(revToday)}`, '#analysis', 'tone-brand', true)
         : desk ? card('Collected today', revToday, `${monthName}: ${money(revNow)}`, '#members', 'tone-brand', true) : card('Expired recently', lapsed.length, 'last 14 days', '#members'),
  ];
  if (boss && !fb?.error) cards.push(card('Feedback', fbNew.length, FB.length ? `new · last 30 days ${FB.length}${avgR ? ` · ★ ${avgR.toFixed(1)}` : ''}` : 'from the public page', '#feedback', fbComplaints.length ? 'tone-red' : fbNew.length ? 'tone-yellow' : '', false, "FBK.status='new'"));

  // Progress against the same days of last month
  const meter = (label, a2, b2, fmt = v => v) => {
    const pct = b2 ? Math.round(a2 / b2 * 100) : (a2 ? 100 : 0);
    return `<div class="target"><div class="target-row"><span>${label}</span><b>${fmt(a2)} <span class="muted">/ ${fmt(b2)}</span></b></div>
      <div class="meter ${pct >= 100 ? 'done' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, pct)}" aria-label="${label}"><i style="width:${Math.min(100, pct)}%"></i></div>
      <span class="muted small">${b2 ? (pct >= 100 ? `Ahead of ${lastName} by ${pct - 100}%` : `${pct}% of ${lastName} so far`) : `Nothing in the same days of ${lastName}`}</span></div>`;
  };

  // Things someone should act on
  const att = [];
  const oneName = rows.filter(m => singleName(m.full_name));
  if (oneName.length) att.push([`${oneName.length} member${oneName.length === 1 ? ' has' : 's have'} only one name: add the full name (${oneName.slice(0, 2).map(m => m.full_name).join(', ')}${oneName.length > 2 ? ' +' + (oneName.length - 2) : ''})`, '#members', "MEM.filter='onename'"]);
  const needDetails = rows.filter(m => m.details_pending);
  if (needDetails.length) att.push([`${needDetails.length} member${needDetails.length === 1 ? '' : 's'} need${needDetails.length === 1 ? 's' : ''} details filled in: ${needDetails.slice(0, 2).map(m => m.full_name).join(', ')}${needDetails.length > 2 ? ' +' + (needDetails.length - 2) : ''}`, '#members', "MEM.filter='incomplete'"]);
  if (fbNew.length) att.push([`${fbNew.length} new feedback message${fbNew.length === 1 ? '' : 's'}${fbComplaints.length ? ` · ${fbComplaints.length} complaint${fbComplaints.length === 1 ? '' : 's'}` : ''}`, '#feedback', "FBK.status='new'"]);
  if (waivers?.count) att.push([`${waivers.count} admission fee switch-off${waivers.count === 1 ? '' : 's'} to approve`, '#dashboard', 'event.preventDefault();openWaivers()']);
  if (boss && pending.length) att.push([`${pending.length} new registration${pending.length === 1 ? '' : 's'} awaiting approval`, '#members', "MEM.filter='pending'"]);
  if (boss && scans.count) att.push([`${scans.count} paper form${scans.count === 1 ? '' : 's'} sent to you to check`, '#members', 'setTimeout(openScanQueue, 400)']);
  if (boss && leave.count) att.push([`${leave.count} staff leave request${leave.count === 1 ? '' : 's'}`, '#staff', "TEAM.tab='leave'"]);
  if (expiring.length) att.push([`${expiring.length} membership${expiring.length === 1 ? '' : 's'} ending this week: send reminders`, '#whatsapp', "W.mode='group';W.f={status:'expiring',section:'',plan:''};W.tpl='renew';W.body=''"]);
  if (lapsed.length) att.push([`${lapsed.length} member${lapsed.length === 1 ? '' : 's'} expired in the last 2 weeks`, '#members', "MEM.filter='expired'"]);
  (inv || []).forEach(x => att.push(x));
  if (dues.length) att.push([`${money(duesTotal)} in fees to collect from ${dues.length} member${dues.length === 1 ? '' : 's'}`, '#members', "MEM.filter='due'"]);

  const remind = (m, k) => waNumber(m.phone) ? `<a class="btn btn-ghost sm wa" target="_blank" rel="noopener" href="${esc(waHref(waNumber(m.phone), waFill(tplText(k), m)))}">Remind</a>` : '';
  const dutyList = duty.error ? null : (duty.data || []);
  const hour = now.getHours(), greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  let setupHint = '';
  if (boss && plansN === 0) setupHint = `<div class="hint"><strong>Getting started:</strong> add your membership plans under <a href="#plans">Plans &amp; Fees</a>,
    staff logins under <a href="#staff">Staff</a>, then register members under <a href="#members">Members</a>.</div>`;

  $('content').innerHTML = `
    <div class="home-head"><div><h2 class="home-greet">${greet}, ${esc(ME.name.split(' ').slice(0, 2).join(' '))}</h2>
      <p class="muted">${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${desk ? ` · ${SECTION_LABEL[ME.section]} section` : ''}</p></div>
      ${boss ? `<div class="pub-btns"><button class="btn btn-ghost pub-btn" id="mlogin-open" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><circle cx="12" cy="10" r="2.6"/><path d="M8.5 16.5a3.8 3.8 0 0 1 7 0"/></svg>Member login</button><button class="btn btn-ghost pub-btn" id="pub-open" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>Public page</button></div>` : ''}</div>
    ${setupHint}
    ${ME.role !== 'owner' ? '<div id="home-att"></div>' : ''}
    ${ME.role !== 'trainer' ? `<div class="home-quick">${dayPassBtn('big')}<span class="muted small" id="dp-today"></span></div>` : ''}
    <div class="stats">${cards.join('')}</div>
    <div class="home-grid">
      <div class="home-col">
        ${canSeeMoney ? `<section class="panel"><h2>${monthName} so far</h2><p class="muted small">Compared with the same ${dom} day${dom === 1 ? '' : 's'} of ${lastName}</p>
          ${boss ? meter('Revenue', revNow, revThen, money) : ''}${meter('New members', joinedNow, joinedThen)}</section>` : ''}
        <section class="panel"><h2>Needs attention</h2>
          ${att.length ? `<ul class="att-list">${att.map(([txt, href, on]) => `<li><a href="${href}" onclick="${on}"><span>${esc(txt)}</span><span aria-hidden="true">→</span></a></li>`).join('')}</ul>`
            : '<p class="empty">All clear. Nothing waiting.</p>'}
        </section>
        <section class="panel"><div class="panel-head"><h2>Renewals due</h2><span class="muted">${expiring.length}</span></div>
          ${expiring.length ? `<table class="table"><tbody>${expiring.slice(0, 8).map(m => `<tr>
            <td><strong>${esc(m.full_name)}</strong><br><span class="muted small">${memCode(m.member_code, m.member_id)} · ${esc(m.plan_name || '')}</span></td>
            <td class="nowrap">${fmtDay(m.end_date)}</td><td>${statusPill(m.status, m.days_left)}</td><td class="num">${remind(m, 'renew')}</td></tr>`).join('')}</tbody></table>`
            : '<p class="empty">No renewals due this week.</p>'}
        </section>
      </div>
      <div class="home-col">
        <section class="panel" id="h-tasks"><h2>${boss ? 'Staff tasks' : 'My tasks'}</h2><p class="muted">Loading…</p></section>
        ${boss ? '<section class="panel" id="h-fb"><h2>Feedback &amp; complaints</h2><p class="muted">Loading…</p></section>' : ''}
        ${boss ? '<section class="panel" id="h-how"><h2>How we’re doing</h2><p class="muted">Working it out…</p></section>' : ''}
        ${dutyList ? `<section class="panel"><div class="panel-head"><h2>Staff today</h2>${boss ? '<a class="btn btn-ghost sm" href="#staff">Staff</a>' : ''}</div>
          ${dutyList.length ? `<ul class="hist">${dutyList.map(x => `<li><span><strong>${esc(x.full_name)}</strong><br><span class="muted small">${ROLE_LABELS[x.role] || x.role} · ${fmtTime(x.start_time)} – ${fmtTime(x.end_time)}${String(x.end_time).slice(0, 5) <= String(x.start_time).slice(0, 5) ? ' (next day)' : ''}</span></span>
            ${x.on_leave ? '<span class="pill pill-blue">On leave</span>' : x.checked_in ? '<span class="pill pill-green">In</span>' : '<span class="pill">Not in</span>'}</li>`).join('')}</ul>`
            : '<p class="empty">No one is rostered today.</p>'}</section>` : ''}
        ${canSeeMoney ? `<section class="panel"><div class="panel-head"><h2>Fees owed</h2><span class="muted">${money(duesTotal)}</span></div>
          ${dues.length ? `<ul class="hist">${dues.slice(0, 6).map(m => `<li><span><strong>${esc(m.full_name)}</strong><br><span class="muted small">${memCode(m.member_code, m.member_id)}</span></span>
            <span class="row-end"><b class="due">${money(m.balance)}</b>${remind(m, 'due')}</span></li>`).join('')}</ul>` : '<p class="empty">Nobody owes anything.</p>'}</section>` : ''}
        ${(checkins.data || []).length ? `<section class="panel"><div class="panel-head"><h2>Today's check-ins</h2><span class="muted">${checkins.data.length}</span></div>
          <ul class="list">${checkins.data.map(a2 => `<li><span><strong>${esc(a2.members?.full_name || 'Member')}</strong> <span class="muted small">${memCode(a2.members?.member_code, a2.member_id)}</span></span>
            <span class="muted">${new Date(a2.checked_in_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span></li>`).join('')}</ul></section>` : ''}
      </div>
    </div>`;
  $('pub-open')?.addEventListener('click', () => openPublicPage());
  $('mlogin-open')?.addEventListener('click', () => openPublicPage('member'));
  stagger($('content'));
  animateCounts($('content'));
  if ($('home-att') && typeof myAttendanceCard === 'function') myAttendanceCard($('home-att'));
  if ($('h-how')) drawHomeAnalysis($('h-how'));
  if ($('h-fb')) drawHomeFeedback($('h-fb'), fb);
  if ($('h-tasks')) drawHomeTasks($('h-tasks'));
  refreshDayPassCount();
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
  // let the splash fade away completely before the dashboard comes in (no overlap, no zoom)
  await new Promise(r => setTimeout(r, REDUCED ? 0 : 380));
  sp.remove();
}

function revealShell() {
  if (!$('shell').hidden) return;
  $('shell').hidden = false;
  $('shell').classList.add('enter');
  const tick = () => {
    const now = new Date();
    $('clock-time').textContent = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    $('clock-day').textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
    $('clock-day').dataset.short = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  tick(); clearInterval(window.__clock); window.__clock = setInterval(tick, 10000);
  wireMobileMenu();
  document.querySelectorAll('.home-logo').forEach(a => a.addEventListener('click', () => window.closeMenu?.()));
}

// Mobile menu: open with the button or a swipe from the left edge;
// close by tapping outside, swiping it back to the left, or Esc.
function wireMobileMenu() {
  const sb_ = $('sidebar'), scrim = $('scrim'), shell = $('shell'), main = document.querySelector('.main');
  let offTimer;
  // clip the shrinking page to what is on screen, so it looks like a card with rounded corners
  const prepare = () => {
    clearTimeout(offTimer);
    shell.style.setProperty('--clip-top', scrollY + 'px');
    shell.style.setProperty('--clip-bot', Math.max(0, main.offsetHeight - scrollY - innerHeight) + 'px');
    // on wider screens (tablets, split screen) shrink the card enough that it fits beside the menu
    const W = innerWidth, slide = sb_.offsetWidth || Math.min(232, W * .7);
    shell.style.setProperty('--scale', Math.max(.6, Math.min(.84, (W - slide - 20) / W)).toFixed(3));
    shell.classList.add('menu-on');
  };
  const isOpen = () => shell.classList.contains('menu-open');
  const setOpen = open => {
    if (innerWidth > 860) open = false;
    if (open) { prepare(); void main.offsetWidth; }
    shell.classList.toggle('menu-open', open);
    sb_.classList.toggle('open', open); scrim.classList.toggle('on', open);
    $('menu-btn').setAttribute('aria-expanded', open);
    sb_.toggleAttribute('inert', innerWidth <= 860 && !open);
    if (!open) offTimer = setTimeout(() => { if (!isOpen()) shell.classList.remove('menu-on'); }, 520);
    else setTimeout(navShowActive, 450);
  };
  $('menu-btn').addEventListener('click', () => setOpen(!isOpen()));
  scrim.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen() && !$('modal')) setOpen(false); });
  window.closeMenu = () => { if (isOpen()) setOpen(false); };
  const fit = () => { if (isOpen() && innerWidth <= 860) prepare(); if (innerWidth > 860) { shell.classList.remove('menu-open', 'menu-on'); sb_.removeAttribute('inert'); } else if (!isOpen()) sb_.setAttribute('inert', ''); };
  addEventListener('resize', fit); fit();

  // swipe: from the left edge to open, left anywhere to close
  let x0 = null, y0 = 0, dx = 0, mode = null, moved = false;
  const W = () => sb_.offsetWidth || 232;
  document.addEventListener('touchstart', e => {
    if (innerWidth > 860 || $('modal')) return;
    const t = e.touches[0];
    if (isOpen()) mode = 'close';
    else if (t.clientX < 24) mode = 'open';
    else return;
    x0 = t.clientX; y0 = t.clientY; dx = 0; moved = false;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (x0 === null) return;
    const t = e.touches[0];
    dx = t.clientX - x0;
    if (!moved && Math.abs(t.clientY - y0) > Math.abs(dx)) { x0 = null; return; }   // vertical scroll, leave it
    if (!moved) { moved = true; if (mode === 'open') prepare(); shell.classList.add('dragging'); }
    const p = mode === 'close' ? 1 + Math.min(0, dx) / W() : Math.max(0, Math.min(dx, W())) / W();
    shell.style.setProperty('--p', p.toFixed(3));
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (x0 === null || !moved) { x0 = null; return; }
    shell.classList.remove('dragging'); shell.style.removeProperty('--p');
    if (mode === 'close') setOpen(!(dx < -50)); else setOpen(dx > 50);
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
  const av = $('me-avatar'); if (av) av.textContent = initials($('me-name').textContent || '?');
}

// Receptionist outside their section's hours: only their own work, attendance, leave and tasks stay open
const CLOSED_OK = ['mywork', 'tasks'];
function closedNav() {
  renderNav('front_desk');
  $('nav').querySelectorAll('.nav-item').forEach(a => { if (!CLOSED_OK.includes(a.dataset.view)) a.remove(); });
  $('nav').querySelectorAll('.nav-group').forEach(g => { if (!g.querySelector('.nav-item')) g.remove(); });
}
async function closedTasksLine() {
  const box = $('closed-tasks'); if (!box) return;
  const t = todayISO(), tm = addDaysISO(t, 1);
  const { data } = await sb.from('tasks').select('id, title, due_date, urgent').eq('assigned_to', ME.user.id).eq('status', 'open').lte('due_date', tm).order('due_date').limit(20).then(r => r, () => ({}));
  if (!box.isConnected) return;
  const n = (data || []).length;
  box.innerHTML = n ? `<b>${n} task${n === 1 ? '' : 's'}</b> for ${data.every(x => x.due_date === tm) ? 'tomorrow' : data.some(x => x.due_date === tm) ? 'today and tomorrow' : 'today'}${data.some(x => x.urgent) ? ' · <span class="due">urgent</span>' : ''}: ${data.slice(0, 3).map(x => esc(x.title)).join(', ')}${n > 3 ? '…' : ''}` : 'No tasks for today or tomorrow.';
}
function showClosed(st) {
  closedNav();
  $('page-title').textContent = `${SECTION_LABEL[st.section]} section`;
  $('content').innerHTML = `
    <div class="panel narrow closed-box">
      <h2>${SECTION_LABEL[st.section]} section is closed now</h2>
      <p class="muted">${Array.isArray(st.slots) && st.slots.length ? `Your section’s timings today are <strong>${st.slots.map(r => `${fmtTime(r[0])} – ${fmtTime(r[1])}`).join(' and ')}</strong>.` : st.opens && st.closes ? `Your hours are <strong>${fmtTime(st.opens)} – ${fmtTime(st.closes)}</strong>.` : ''}
      The rest of the app opens with your section. Your <b>tasks</b>, attendance, roster and leave are open all the time.</p>
      <p class="small closed-tasks" id="closed-tasks"></p>
      <div id="closed-att" style="text-align:left;margin:1rem 0"></div>
      <div class="btn-row wrap" style="justify-content:center">
        <a class="btn btn-primary" href="#tasks">My tasks</a>
        <a class="btn btn-ghost" href="#mywork">My work</a>
        <button class="btn btn-ghost" onclick="location.reload()">Check again</button></div>
    </div>`;
  stagger($('content'));
  if (typeof myAttendanceCard === 'function') myAttendanceCard($('closed-att'));
  closedTasksLine();
}

// Test members (065): still usable everywhere, but left out of every total
let TEST_IDS = new Set(), TEST_SEC = {};
const isTestId = id => !!id && TEST_IDS.has(id);
let SELF_IDS = new Set();
const isSelfId = id => !!id && SELF_IDS.has(id);
async function loadTestIds() {
  const r = await sb.from('members').select('id, section').eq('is_test', true).then(x => x, () => ({ error: true }));
  TEST_IDS = new Set(r.error ? [] : (r.data || []).map(x => x.id));
  const sf = await sb.from('members').select('id').eq('is_self', true).then(x => x, () => ({ error: true }));   // 076: my workout profile
  SELF_IDS = new Set(sf.error ? [] : (sf.data || []).map(x => x.id));
  TEST_SEC = {}; (r.error ? [] : r.data || []).forEach(x => { TEST_SEC[x.section] = (TEST_SEC[x.section] || 0) + 1; });
}
const testPill = id => isTestId(id) ? '<span class="pill pill-test" title="Test member: left out of all totals">Test</span>' : '';

async function fillME(me) {
  ME.user = me.user; ME.staff = me.staff; ME.member = me.member; ME.gym = me.gym;
  ME.role = me.staff?.role || null; ME.name = me.staff?.full_name || me.member?.full_name || '';
  ME.section = null; ME.closed = false;
  // Trainers know the administrator as their medical supervisor
  if (ME.role === 'trainer') { ROLE_LABELS.owner = 'Medical supervisor'; if (typeof ROLE_NAMES !== 'undefined') ROLE_NAMES.owner = 'Medical supervisor'; }
  if (!me.staff) return;
  const [g, st] = await Promise.all([
    sb.from('gyms').select('*').eq('id', me.staff.gym_id).single(),
    sb.rpc('desk_status'),
    loadTestIds(),
  ]);
  ME.gymRow = g.data || {};
  if (!st.error && st.data) { ME.section = st.data.section; ME.closed = st.data.open === false; ME.desk = st.data; }
  if (me.staff.role === 'front_desk') { deskWatch(); if (typeof shiftOutWatch === 'function') shiftOutWatch(); }
}

// Receptionists: re-check every minute whether their section is open (hours, or training access switched on/off)
function deskWatch() {
  clearInterval(deskWatch.t);
  trainingBadge();
  deskWatch.t = setInterval(async () => {
    const { data, error } = await sb.rpc('desk_status').then(r => r, () => ({ error: true }));
    if (error || !data) return;
    const wasClosed = ME.closed, wasTraining = !!ME.desk?.training;
    ME.desk = data; ME.closed = data.open === false;
    trainingBadge();
    if (wasClosed !== ME.closed) {
      if (!ME.closed) { renderNav(ME.role); toast(data.training && !data.hours_open ? 'Training access is on: the app is open' : 'Your section is open', 'good'); }
      else if (wasTraining && !data.training) toast('Training access was switched off');
      if ($('modal') && ME.closed) closeModal();
      currentView = null; route(true);
    }
  }, 60000);
}
function trainingBadge() {
  const on = !!(ME.desk?.training && ME.desk?.hours_open === false);
  let b = $('train-badge');
  if (!on) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.id = 'train-badge'; b.className = 'pill pill-yellow train-badge'; b.title = 'The administrator switched on training access: the app is open outside your section hours'; b.textContent = 'Training access'; $('page-title')?.after(b); }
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
    updateTaskBadge(); watchTasks(); setupTopTools(); if (ME.role !== 'trainer') payBadges().catch(() => {}); invBadge().catch(() => {}); wkBadgeRefresh().catch(() => {}); fbBadgeRefresh().catch(() => {}); setTimeout(() => trnStartup().catch(() => {}), 1500); setTimeout(() => typeof mreqBadge === 'function' && mreqBadge().catch(() => {}), 1200);
    if (att) { history.replaceState(null, '', ME.closed ? '#mywork' : (isBossRole(ME.role) ? '#staff' : '#mywork')); route(); staffPunch(att); return; }
    route();
  } else if (me.member) {
    $('page-title').textContent = `Welcome, ${me.member.full_name.split(' ')[0]}`;
    renderMessage('Member app coming soon', 'Your workouts, diet plan and progress will appear here.');
  } else {
    renderMessage('Account not linked', "This login isn't linked to a gym yet. Ask the gym administrator to add you as staff or as a member.");
  }
})();

// The gym's public page (gym.html): view it, share it, print its QR code
function openPublicPage(kind = 'public') {
  const mem = kind === 'member';
  const url = new URL(mem ? 'member.html' : 'gym.html', location.href).href.split('#')[0].split('?')[0];
  const qr = window.GymQR ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(GymQR.svg(url, 'M'))}` : '';
  const body = openModal({ title: mem ? 'Member login page' : 'Public page', body: `
    <div class="pub-modal">
      ${qr ? `<img class="pub-qr" src="${qr}" alt="QR code for the ${mem ? 'member login' : 'public'} page">` : ''}
      <p class="muted small" style="margin:.2rem 0 .6rem">${mem
        ? 'Members sign in here with their mobile number and PIN to see days left, receipts, visits and their plans. Members can install it on their phone as an app from this page (Install button). Give a member a login from their member card (Member app → Give login).'
        : 'Timings, WhatsApp, directions, services and your clinic. Members get this QR on every receipt.'}</p>
      <div class="pub-link"><input readonly value="${esc(url)}" aria-label="Link"><button class="btn btn-ghost sm" id="pm-copy">Copy</button></div>
      <div class="btn-row wrap end">
        ${ME.role === 'owner' && !mem ? '<a class="btn btn-ghost" href="#settings" id="pm-edit">Edit details</a>' : ''}
        ${mem ? '<a class="btn btn-ghost" href="#requests">Member requests</a>' : ''}
        <a class="btn btn-ghost wa" href="https://wa.me/?text=${encodeURIComponent(mem ? `${ME.gym?.name || 'Giants Gym'} member app: see your days left, receipts and plans.\n${url}\nAsk at reception for your PIN.` : `${ME.gym?.name || 'Giants Gym'}: timings, WhatsApp and directions\n${url}`)}" target="_blank" rel="noopener">Share on WhatsApp</a>
        <button class="btn btn-ghost" id="pm-print">Print QR poster</button>
        <a class="btn btn-primary" href="${esc(url)}" target="_blank" rel="noopener">View page</a>
      </div>
    </div>` });
  body.querySelector('#pm-copy').addEventListener('click', () => navigator.clipboard?.writeText(url).then(() => toast('Link copied', 'good')));
  body.querySelector('#pm-edit')?.addEventListener('click', () => { SETTINGS_TAB = 'public'; closeModal(); });
  body.querySelector('#pm-print').addEventListener('click', () => {
    const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print the poster.', 'bad');
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(ME.gym?.name || 'Giants Gym')} QR</title><style>
      @page{size:A4;margin:14mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Montserrat,Segoe UI,Arial,sans-serif;text-align:center;margin:0;color:#111}
      .top{background:#0d0d0f;color:#fff;border-radius:18px;padding:22px}.top img{width:90px;height:90px;border-radius:50%;border:4px solid #ffd400}
      h1{margin:10px 0 0;font-size:34px;letter-spacing:.04em;text-transform:uppercase}h1 b{color:#ffd400}.q{width:120mm;height:120mm;margin:14mm auto 6mm;display:block}
      p{font-size:20px;font-weight:700;margin:0}small{display:block;color:#555;font-size:14px;margin-top:6px}</style></head><body>
      <div class="top"><img src="${new URL('assets/giants-gym-logo.jpg', location.href).href}" alt=""><h1>${esc(ME.gym?.name || 'Giants Gym')}</h1></div>
      <img class="q" src="${qr}" alt=""><p>${mem ? 'Member login: scan to see your days left, receipts &amp; plans' : 'Scan for timings, WhatsApp, directions &amp; our clinic'}</p><small>${mem ? 'Ask at reception for your PIN · ' : ''}${esc(url)}</small>
      <script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
    w.document.close();
  });
}

/* ---------- My workout (076): the administrator's own plan, log, food diary and progress ---------- */
VIEWS.myworkout = {
  title: 'My workout',
  tab: 'training',
  async render(el) {
    el.innerHTML = '<div class="charging"><span></span></div>';
    const { data, error } = await sb.rpc('my_workout_profile');
    if (currentView !== 'myworkout') return;
    if (error) {
      el.innerHTML = isSetupErr(error) || /my_workout_profile|function/i.test(error.message || '')
        ? '<div class="hint">My workout needs <b>076_my_workout.sql</b> run in Supabase (SQL Editor). Then reload the app.</div>'
        : `<p class="error">${esc(errText(error))}</p>`;
      return;
    }
    SELF_IDS.add(data.member_id);
    const plan = await sb.from('workout_plans').select('id, name, status').eq('member_id', data.member_id).neq('status', 'archived').order('updated_at', { ascending: false }).limit(1);
    const p = (plan.data || [])[0], V = VIEWS.myworkout;
    const tabs = [['training', 'Training'], ['food', 'Food'], ['progress', 'Progress']];
    el.innerHTML = `
      <div class="mw-bar">
        <div class="seg" role="tablist" aria-label="My workout" id="mw-tabs">${tabs.map(([k, l]) => `<button data-mw="${k}" aria-selected="${V.tab === k}">${l}</button>`).join('')}</div>
        <div class="btn-row">
          ${p ? `<span class="muted small">Plan: <b>${esc(p.name)}</b> · ${WK_STATUS?.[p.status]?.[0] || p.status}</span><button class="btn btn-ghost sm" id="mw-plan">${p.status === 'approved' ? 'Change my plan' : 'Finish my plan'}</button>`
              : '<button class="btn btn-primary sm" id="mw-plan">Make my plan</button>'}
        </div>
      </div>
      ${p && p.status !== 'approved' ? '<div class="hint small">Your plan shows here once you approve it: open it and tap <b>Approve</b>.</div>' : ''}
      <iframe class="mw-frame" id="mw-frame" title="My workout" src="member.html?self=1#${V.tab}"></iframe>
      <p class="muted small mw-note">Only you can see this. It never counts in the gym’s totals.</p>`;
    const frame = $('mw-frame');
    const mark = t => { V.tab = t; el.querySelectorAll('[data-mw]').forEach(b => b.setAttribute('aria-selected', b.dataset.mw === t)); };
    el.querySelectorAll('[data-mw]').forEach(b => b.addEventListener('click', () => { mark(b.dataset.mw); frame.contentWindow?.postMessage({ mw: 'tab', tab: b.dataset.mw }, '*'); }));
    if (!V.listening) { V.listening = true; addEventListener('message', e => { if (e.source === $('mw-frame')?.contentWindow && e.data?.mw === 'at' && currentView === 'myworkout') mark(e.data.tab); }); }
    if (!V.themeHook) { V.themeHook = true; $('theme-btn')?.addEventListener('click', () => setTimeout(() => $('mw-frame')?.contentWindow?.postMessage({ mw: 'theme' }, '*'), 0)); }
    $('mw-plan').addEventListener('click', async () => {
      if (p) return openPlan(p.id);
      const { data: m } = await sb.from('members').select('*').eq('id', data.member_id).single();
      location.hash = '#workouts';
      setTimeout(() => templatePicker(m), 400);
    });
    // fit the frame to the screen so there's one scroll (inside it), on phones, tablets and computers
    const fit = () => { const f = $('mw-frame'); if (!f) return removeEventListener('resize', fit); f.style.height = Math.max(460, innerHeight - f.getBoundingClientRect().top - (innerWidth <= 760 ? 4 : 34)) + 'px'; };
    fit(); addEventListener('resize', fit); setTimeout(fit, 300);
  },
};

