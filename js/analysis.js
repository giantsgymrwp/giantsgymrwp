/* Gym analysis (administrator and manager): money first.
   Reads payments, memberships, members and salaries for a period, compares with the period
   before, and says what is going well, what needs attention and what to do next.
   Everything is worked out in the browser from the gym's own data. */

const ANA = { tab: 'gym', per: '30', cache: new Map() };
const ANA_PERIODS = [['30', 'Last 30 days'], ['m', 'This month'], ['lm', 'Last month'], ['90', 'Last 90 days'], ['365', 'Last 12 months']];
const anaPct = (a, b) => b ? Math.round((a - b) / b * 100) : 0;
const localDay = ts => new Date(ts).toLocaleDateString('en-CA');          // yyyy-mm-dd in the device's (gym's) time zone
const shortD = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const kRs = v => v >= 100000 ? (v / 100000).toFixed(v >= 1000000 ? 0 : 1).replace(/\.0$/, '') + ' lac' : v >= 1000 ? Math.round(v / 1000) + 'k' : String(Math.round(v));

function anaRange(per) {
  const t = todayISO();
  const monthStart = iso => iso.slice(0, 8) + '01';
  const monthEnd = iso => addDaysISO(addMonthsISO(monthStart(iso), 1), -1);
  if (per === 'm') {
    const from = monthStart(t), n = +t.slice(8, 10);
    const prevFrom = monthStart(addDaysISO(from, -1)), prevEnd = addDaysISO(from, -1);
    const prevTo = addDaysISO(prevFrom, n - 1) > prevEnd ? prevEnd : addDaysISO(prevFrom, n - 1);
    return { from, to: t, prevFrom, prevTo, label: 'This month', vs: `the same days of ${monthLabel(prevFrom.slice(0, 7)).split(' ')[0]}` };
  }
  if (per === 'lm') {
    const from = monthStart(addDaysISO(monthStart(t), -1)), to = monthEnd(from);
    const prevFrom = monthStart(addDaysISO(from, -1)), prevTo = monthEnd(prevFrom);
    return { from, to, prevFrom, prevTo, label: monthLabel(from.slice(0, 7)), vs: monthLabel(prevFrom.slice(0, 7)) };
  }
  const n = +per, from = addDaysISO(t, -(n - 1)), prevTo = addDaysISO(from, -1);
  return { from, to: t, prevFrom: addDaysISO(from, -n), prevTo, label: ANA_PERIODS.find(p => p[0] === per)[1], vs: `the ${n === 365 ? '12 months' : n + ' days'} before` };
}

// Supabase returns at most 1000 rows per request: fetch in pages
async function anaAll(build) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await build().range(i, i + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

async function loadAnalysis(per) {
  const r = anaRange(per);
  const key = per + ':' + todayISO();
  if (ANA.cache.has(key) && Date.now() - ANA.cache.get(key).at < 60000) return ANA.cache.get(key).a;
  const owner = ME.role === 'owner';
  const earliest = addDaysISO(r.prevFrom, -400);
  const [pays, subs, mems, plans, status, pay] = await Promise.all([
    anaAll(() => sb.from('payments').select('amount, method, paid_at, note, subscription_id, member_id').gte('paid_at', new Date(r.prevFrom + 'T00:00:00').toISOString()).order('paid_at')),
    anaAll(() => sb.from('subscriptions').select('id, member_id, plan_id, start_date, end_date, price, admission_fee, created_at, cancelled').gte('end_date', earliest).order('start_date')),
    anaAll(() => sb.from('members').select('id, section, join_date, active, registration_status, created_at, paper_receipt_date'))
      .catch(() => anaAll(() => sb.from('members').select('id, section, join_date, active, registration_status, created_at'))),
    sb.from('plans').select('id, name, price, duration_days, duration_months, includes_pt, active').then(x => x.data || []),
    anaAll(() => sb.from('member_status').select('member_id, full_name, member_code, phone, section, status, end_date, days_left, balance, plan_name, subscription_id')),
    owner ? sb.from('staff_pay').select('staff_id, monthly_salary').then(x => x.error ? null : x.data) : Promise.resolve(null),
  ]);
  // other income and expenses (Payments section; empty until 015 is run)
  const [sales, exps] = await Promise.all([
    sb.from('sales').select('amount, kind, sold_at, member_id').gte('sold_at', new Date(r.prevFrom + 'T00:00:00').toISOString()).then(x => x.error ? [] : x.data),
    sb.from('expenses').select('amount, category, spent_on').gte('spent_on', r.prevFrom).then(x => x.error ? [] : x.data),
  ]);
  // test members (065) are left out of every figure
  if (TEST_IDS.size) {
    const keep = x => !isTestId(x.member_id);
    [pays, subs, status, sales].forEach(list => { for (let i = list.length - 1; i >= 0; i--) if (!keep(list[i])) list.splice(i, 1); });
    for (let i = mems.length - 1; i >= 0; i--) if (isTestId(mems[i].id)) mems.splice(i, 1);
  }
  for (let i = mems.length - 1; i >= 0; i--) if (isOnlineId(mems[i].id)) mems.splice(i, 1);   // online clients (101) are not gym members
  anaBackDate(pays, subs, mems);
  const a = anaCompute(r, { pays, subs: subs.filter(s => !s.cancelled), mems, plans, status, pay });
  const inRange = (day, f, t) => day >= f && day <= t;
  const sum = (list, f, t, dayOf) => list.filter(x => inRange(dayOf(x), f, t)).reduce((t2, x) => t2 + Number(x.amount), 0);
  a.other = sum(sales, r.from, r.to, x => localDay(x.sold_at)); a.otherPrev = sum(sales, r.prevFrom, r.prevTo, x => localDay(x.sold_at));
  a.expenses = sum(exps, r.from, r.to, x => x.spent_on); a.expensesPrev = sum(exps, r.prevFrom, r.prevTo, x => x.spent_on);
  a.expByCat = {}; exps.filter(x => inRange(x.spent_on, r.from, r.to)).forEach(x => { a.expByCat[x.category] = (a.expByCat[x.category] || 0) + Number(x.amount); });
  a.otherByKind = {}; sales.filter(x => inRange(localDay(x.sold_at), r.from, r.to)).forEach(x => { a.otherByKind[x.kind] = (a.otherByKind[x.kind] || 0) + Number(x.amount); });
  if (a.expenses && a.cur.revenue + a.other) {
    const share = Math.round(a.expenses / (a.cur.revenue + a.other) * 100);
    if (share >= 40) a.verdict.warn.push(`Expenses (${money(a.expenses)}) take ${share}% of income. Check the biggest ones in Payments → Expenses.`);
  }
  if (a.other && a.other >= a.otherPrev) a.verdict.good.push(`Other income (personal training, supplements …) brought ${money(a.other)}.`);
  ANA.cache.set(key, { at: Date.now(), a });
  return a;
}

// Old paper records typed in later: count them on the receipt date, not the day they were entered.
// Receipt date = the gym receipt date saved on the member, otherwise the start date when that is
// before the day it was entered. Only the first (registration) membership; renewals keep their day.
function anaBackDate(pays, subs, mems) {
  const memById = new Map(mems.map(m => [m.id, m]));
  const first = new Map();
  subs.forEach(s => { const f = first.get(s.member_id); if (!f || s.created_at < f.created_at) first.set(s.member_id, s); });
  const subById = new Map();
  subs.forEach(s => {
    const entered = localDay(s.created_at), m = memById.get(s.member_id);
    let day = entered;
    if (first.get(s.member_id)?.id === s.id && m?.paper_receipt_date) day = m.paper_receipt_date;
    else if (first.get(s.member_id)?.id === s.id && s.start_date && s.start_date < entered) day = s.start_date;
    s.day = day > entered ? entered : day;
    subById.set(s.id, s);
  });
  pays.forEach(p => {
    const entered = localDay(p.paid_at), sub = subById.get(p.subscription_id);
    // only the payment taken when the membership was entered moves with it
    p.day = sub && localDay(sub.created_at) === entered ? sub.day : entered;
  });
  mems.forEach(m => {
    const f = first.get(m.id), cands = [m.join_date, m.paper_receipt_date, f?.day].filter(Boolean);
    m.join_date = cands.sort()[0] || m.join_date;
  });
}

function anaCompute(r, d) {
  const memById = new Map(d.mems.map(m => [m.id, m]));
  const subById = new Map(d.subs.map(s => [s.id, s]));
  const planById = new Map(d.plans.map(p => [p.id, p]));
  const subsByMember = new Map();
  d.subs.forEach(s => { (subsByMember.get(s.member_id) || subsByMember.set(s.member_id, []).get(s.member_id)).push(s); });
  for (const arr of subsByMember.values()) arr.sort((x, y) => x.start_date.localeCompare(y.start_date));
  const t = todayISO();
  const kindOf = p => { const n = (p.note || '').split(' · ')[0]; return /renew/i.test(n) ? 'renew' : /registration/i.test(n) ? 'join' : 'other'; };

  function period(from, to) {
    const ps = d.pays.filter(p => { const day = p.day || localDay(p.paid_at); return day >= from && day <= to; });
    const revenue = ps.reduce((t2, p) => t2 + Number(p.amount), 0);
    const by = (fn) => { const m = new Map(); ps.forEach(p => { const k = fn(p); m.set(k, (m.get(k) || 0) + Number(p.amount)); }); return m; };
    const payers = new Set(ps.map(p => p.member_id)).size;
    const joined = d.mems.filter(m => m.join_date >= from && m.join_date <= to && m.registration_status !== 'rejected');
    const created = d.subs.filter(s => { const day = s.day || localDay(s.created_at); return day >= from && day <= to; });
    const renewals = created.filter(s => (subsByMember.get(s.member_id) || [])[0]?.id !== s.id);
    // Memberships that ended in this period (and are over): did the member renew?
    const endTo = to < t ? to : addDaysISO(t, -1);
    const ended = d.subs.filter(s => s.end_date >= from && s.end_date <= endTo).filter(s => {
      const list = subsByMember.get(s.member_id) || []; return list[list.length - 1]?.id === s.id || list.some(n => n.start_date > s.end_date);
    });
    let renewed = 0;
    ended.forEach(s => { if ((subsByMember.get(s.member_id) || []).some(n => n.id !== s.id && n.start_date > addDaysISO(s.end_date, -31) && n.start_date <= addDaysISO(s.end_date, 15))) renewed++; });
    const discounts = created.reduce((t2, s) => { const p = planById.get(s.plan_id); return t2 + Math.max(0, (p ? Number(p.price) : Number(s.price)) - Number(s.price)); }, 0);
    const listValue = created.reduce((t2, s) => t2 + (planById.get(s.plan_id) ? Number(planById.get(s.plan_id).price) : Number(s.price)), 0);
    const days = Math.round((new Date(to) - new Date(from)) / 864e5) + 1;
    return {
      from, to, days, n: ps.length, revenue, payers, arpm: payers ? revenue / payers : 0,
      byKind: by(kindOf), byMethod: by(p => p.method), bySection: by(p => memById.get(p.member_id)?.section || 'gents'),
      byPlan: by(p => planById.get(subById.get(p.subscription_id)?.plan_id)?.name || 'Other'),
      joined: joined.length, renewals: renewals.length, created: created.length,
      ended: ended.length, renewed, renewRate: ended.length ? Math.round(renewed / ended.length * 100) : null,
      discounts, discountShare: listValue ? Math.round(discounts / listValue * 100) : 0,
      monthlyShare: created.length ? Math.round(created.filter(s => { const p = planById.get(s.plan_id); return p && (p.duration_months === 1 || (!p.duration_months && p.duration_days <= 31)); }).length / created.length * 100) : null,
    };
  }
  const cur = period(r.from, r.to), prev = period(r.prevFrom, r.prevTo);

  // Weekly revenue for the chart (by kind)
  const weeks = [];
  for (let s = r.from; s <= r.to; s = addDaysISO(s, 7)) weeks.push({ from: s, to: addDaysISO(s, 6) > r.to ? r.to : addDaysISO(s, 6), join: 0, renew: 0, other: 0 });
  d.pays.forEach(p => { const day = p.day || localDay(p.paid_at); const w = weeks.find(x => day >= x.from && day <= x.to); if (w) w[kindOf(p)] += Number(p.amount); });
  // Active members at the end of each week
  const activeOn = day => { let n = 0; for (const [mid, list] of subsByMember) { const m = memById.get(mid); if (!m || m.registration_status !== 'approved' || !m.active) continue; if (list.some(s => s.start_date <= day && s.end_date >= day)) n++; } return n; };
  const activeSeries = weeks.map(w => ({ day: w.to, n: activeOn(w.to) }));

  // Now: members, dues, renewals coming up
  const st = d.status.filter(s => s.status !== 'rejected');
  const active = st.filter(s => s.status === 'active' || s.status === 'expiring_soon');
  const dues = st.filter(s => Number(s.balance) > 0).sort((x, y) => y.balance - x.balance);
  const duesTotal = dues.reduce((t2, s) => t2 + Number(s.balance), 0);
  const lapsed = st.filter(s => s.status === 'expired' && s.days_left >= -60);
  const priceOf = s => { const sub = subById.get(s.subscription_id); const p = sub && planById.get(sub.plan_id); return p ? Number(p.price) : (sub ? Number(sub.price) : 0); };
  const upcoming = st.filter(s => s.end_date && s.days_left >= 0 && s.days_left <= 30);
  const forecast = [0, 1, 2, 3].map(i => {
    const from = addDaysISO(t, i * 7), to = addDaysISO(t, i * 7 + 6);
    const list = upcoming.filter(s => s.end_date >= from && s.end_date <= to);
    return { from, to, n: list.length, rs: list.reduce((t2, s) => t2 + priceOf(s), 0) };
  });
  const lapsedValue = lapsed.reduce((t2, s) => t2 + priceOf(s), 0);
  const payroll = d.pay ? d.pay.reduce((t2, p) => t2 + Number(p.monthly_salary || 0), 0) : null;
  const partial = !d.pays.some(p => (p.day || localDay(p.paid_at)) <= r.prevTo) && !d.mems.some(m => m.join_date <= r.prevTo);

  const a = { r, cur, prev, weeks, activeSeries, active: active.length, activeG: active.filter(s => s.section === 'gents').length, activeL: active.filter(s => s.section === 'ladies').length,
    dues, duesTotal, lapsed, lapsedValue, upcoming, forecast, payroll, partial };
  a.verdict = anaVerdict(a);
  return a;
}

function anaVerdict(a) {
  const { cur, prev } = a, good = [], warn = [], todo = [], cmp = !a.partial && prev.revenue > 0;
  if (cmp) {
    const p = anaPct(cur.revenue, prev.revenue);
    if (p >= 5) good.push(`Revenue up ${p}% to ${money(cur.revenue)} (was ${money(prev.revenue)}).`);
    else if (p <= -5) warn.push(`Revenue down ${-p}% to ${money(cur.revenue)} (was ${money(prev.revenue)}).`);
  }
  if (cur.renewRate !== null && cur.ended >= 5) {
    if (cur.renewRate >= 75) good.push(`${cur.renewRate}% of memberships that ended were renewed.`);
    else if (cur.renewRate < 60) {
      warn.push(`Only ${cur.renewRate}% of memberships that ended were renewed (${cur.renewed} of ${cur.ended}).`);
      todo.push({ t: 'Send a renewal reminder 3–5 days before each membership ends.', go: 'whatsapp', l: 'Open WhatsApp' });
    }
  }
  if (a.lapsed.length >= 3) {
    warn.push(`${a.lapsed.length} members expired in the last 60 days and haven't come back (about ${money(a.lapsedValue)} a cycle).`);
    todo.push({ t: `Send the “Come back” message to the ${a.lapsed.length} lapsed members; a small return offer often works.`, go: 'whatsapp', l: 'Open WhatsApp' });
  }
  if (a.duesTotal > 0) {
    const share = cur.revenue ? Math.round(a.duesTotal / cur.revenue * 100) : 100;
    (share >= 10 ? warn : good).push(share >= 10 ? `${money(a.duesTotal)} is still owed by ${a.dues.length} member${a.dues.length === 1 ? '' : 's'} (${share}% of this period's revenue).` : `Only ${money(a.duesTotal)} is outstanding.`);
    if (share >= 10) todo.push({ t: 'Collect outstanding fees at check-in, and send the “Fee due” reminder.', go: 'members', l: 'See who owes' });
  }
  if (cmp && prev.joined >= 3) {
    const p = anaPct(cur.joined, prev.joined);
    if (p >= 10) good.push(`${cur.joined} new members, up ${p}%.`);
    else if (p <= -20) { warn.push(`New members fell to ${cur.joined} (was ${prev.joined}).`); todo.push({ t: 'Run a referral offer: a free week for members who bring a friend. Share it in the WhatsApp community.' }); }
  }
  if (cur.discountShare >= 10 && cur.discounts > 0) {
    warn.push(`Discounts cost ${money(cur.discounts)} (${cur.discountShare}% off the plan prices).`);
    todo.push({ t: 'Keep discounts for longer plans (3 months or more) instead of monthly ones.' });
  }
  if (cur.monthlyShare !== null && cur.monthlyShare >= 70 && cur.created >= 8) {
    todo.push({ t: `${cur.monthlyShare}% of members pay month by month. Offer a 3-month or 6-month plan at a small discount: it brings cash in early and members stay longer.`, go: 'plans', l: 'Open Plans & Fees' });
  }
  if (a.payroll && cur.revenue) {
    const pr = Math.round(a.payroll * cur.days / 30), share = Math.round(pr / cur.revenue * 100);
    if (share >= 50) warn.push(`Salaries take ${share}% of revenue (${money(pr)} of ${money(cur.revenue)}).`);
    else good.push(`After salaries, about ${money(cur.revenue - pr)} is left (${100 - share}% of revenue).`);
  }
  const g = cur.bySection.get('gents') || 0, l = cur.bySection.get('ladies') || 0;
  if (g + l > 0 && a.activeL + a.activeG >= 10) {
    const small = g < l ? ['Gents', g] : ['Ladies', l], ratio = Math.round(small[1] / (g + l) * 100);
    if (ratio < 25) todo.push({ t: `The ${small[0]} section brings only ${ratio}% of revenue. Promote it: a flyer, a class (e.g. Zumba for ladies) or a section-only offer.` });
  }
  const fc = a.forecast.reduce((t2, w) => t2 + w.rs, 0);
  if (fc > 0) good.push(`${a.upcoming.length} renewal${a.upcoming.length === 1 ? '' : 's'} worth about ${money(fc)} are due in the next 30 days.`);
  return { good: good.slice(0, 4), warn: warn.slice(0, 4), todo: todo.slice(0, 4) };
}

// =====================================================================
// The page
// =====================================================================
VIEWS.analysis = {
  title: 'Analysis',
  async render(el) {
    const tabs = ME.role === 'owner'; if (!tabs) ANA.tab = 'gym';      // how members use their app (usage.js): administrator only
    el.innerHTML = `<div class="ana">
      ${tabs ? `<div class="seg ana-tabs" role="tablist" aria-label="Analysis of">${[['gym', 'The gym'], ['app', 'Members app']].map(([k, l]) => `<button role="tab" data-atab="${k}" aria-selected="${ANA.tab === k}">${l}</button>`).join('')}</div>` : ''}
      <div class="ana-head"><p class="muted" id="ana-note">Working it out…</p>
        <div class="seg seg-scroll ana-per" role="tablist" aria-label="Period">${ANA_PERIODS.map(([k, l]) => `<button data-per="${k}" aria-selected="${ANA.per === k}">${l}</button>`).join('')}</div></div>
      <div id="ana-body"><div class="charging"><span></span><p class="muted">${ANA.tab === 'app' ? 'Loading…' : 'Loading payments, memberships and members…'}</p></div></div></div>`;
    el.querySelectorAll('[data-per]').forEach(b => b.addEventListener('click', () => { ANA.per = b.dataset.per; route(true); }));
    el.querySelectorAll('[data-atab]').forEach(b => b.addEventListener('click', () => { ANA.tab = b.dataset.atab; route(true); }));
    if (ANA.tab === 'app') return drawAppUsage($('ana-body'));
    let a;
    try { a = await loadAnalysis(ANA.per); }
    catch (err) { $('ana-body').innerHTML = `<div class="panel"><p class="error">Couldn’t load the analysis: ${esc(errText(err))}</p></div>`; return; }
    if (!$('ana-body')) return;
    drawAnalysis(a);
  },
};

const anaChip = (d, good, unit = '%') => `<span class="delta ${d === 0 ? 'flat' : good ? 'up' : 'dn'}">${d > 0 ? '▲' : d < 0 ? '▼' : '–'} ${Math.abs(d)}${unit}</span>`;
function verdictHTML(v, emptyMsg) {
  const list = (arr, empty) => arr.length ? arr.map(t => `<li>${esc(t)}</li>`).join('') : `<li class="muted">${empty}</li>`;
  return `<div class="verdict">
    <div class="v-ok"><h3><span class="ico" aria-hidden="true">✓</span>Going well</h3><ul>${list(v.good, emptyMsg)}</ul></div>
    <div class="v-warn"><h3><span class="ico" aria-hidden="true">!</span>Needs attention</h3><ul>${list(v.warn, 'Nothing worrying in this period.')}</ul></div>
    <div class="v-todo"><h3><span class="ico" aria-hidden="true">→</span>What to do next</h3><ol>${v.todo.length ? v.todo.map(x => `<li>${esc(x.t)}${x.go ? `<br><a class="btn btn-ghost sm" href="#${x.go}">${x.l}</a>` : ''}</li>`).join('') : '<li class="muted">Keep doing what you’re doing.</li>'}</ol></div>
  </div>`;
}

function drawAnalysis(a) {
  const { cur, prev, r } = a, cmp = !a.partial && (prev.revenue > 0 || prev.joined > 0), owner = ME.role === 'owner';
  $('ana-note').textContent = `${r.label} (${fmtDay(r.from)} to ${fmtDay(r.to)}), ` + (cmp ? `compared with ${r.vs}` : `not compared: there's no data yet for ${r.vs}`);
  const kpi = (val, label, delta, sub = '') => `<div class="kpi"><span class="muted">${label}</span><b>${val}</b><span class="kpi-foot">${delta}${sub ? ` <span class="muted">${sub}</span>` : ''}</span></div>`;
  const vs = cmp ? 'vs before' : '';
  const payroll = a.payroll ? Math.round(a.payroll * cur.days / 30) : null;
  const methods = [...cur.byMethod].sort((x, y) => y[1] - x[1]);
  const plans = [...cur.byPlan].sort((x, y) => y[1] - x[1]).slice(0, 8);
  const COLORS = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6'];
  $('ana-body').innerHTML = `
    <section class="panel"><h2>How we’re doing</h2>${cur.revenue || cur.joined || a.active ? verdictHTML(a.verdict, 'Nothing stands out yet. More payments will give a clearer picture.') : '<p class="muted">No payments or members in this period yet.</p>'}</section>

    <div class="kpis">
      ${kpi(money(cur.revenue), 'Revenue collected', cmp && prev.revenue ? anaChip(anaPct(cur.revenue, prev.revenue), cur.revenue >= prev.revenue) : '', prev.revenue ? vs : '')}
      ${kpi(cur.joined, 'New members', cmp ? anaChip(anaPct(cur.joined, prev.joined), cur.joined >= prev.joined) : '', vs)}
      ${kpi(cur.renewRate !== null ? cur.renewRate + '%' : '–', 'Renewal rate', cur.renewRate !== null && prev.renewRate !== null && cmp ? anaChip(cur.renewRate - prev.renewRate, cur.renewRate >= prev.renewRate, ' pts') : '', cur.renewRate === null ? 'none ended yet' : `${cur.renewed} of ${cur.ended} renewed`)}
      ${kpi(cur.payers ? money(Math.round(cur.arpm)) : '–', 'Revenue per paying member', cmp && prev.arpm ? anaChip(anaPct(cur.arpm, prev.arpm), cur.arpm >= prev.arpm) : '', prev.arpm && cmp ? vs : '')}
      ${kpi(money(a.duesTotal), 'Fees still owed', '', `${a.dues.length} member${a.dues.length === 1 ? '' : 's'}`)}
      ${kpi(money(cur.discounts), 'Discounts given', cur.discounts ? `<span class="delta ${cur.discountShare >= 10 ? 'dn' : 'flat'}">${cur.discountShare}% off</span>` : '', '')}
      ${a.other ? kpi(money(a.other), 'Other income', cmp && a.otherPrev ? anaChip(anaPct(a.other, a.otherPrev), a.other >= a.otherPrev) : '', 'PT, supplements …') : ''}
      ${a.expenses ? kpi(money(a.expenses), 'Expenses', cmp && a.expensesPrev ? anaChip(anaPct(a.expenses, a.expensesPrev), a.expenses <= a.expensesPrev) : '', 'rent, bills, repairs …') : ''}
      ${owner && payroll !== null ? kpi(money(cur.revenue + a.other - payroll - a.expenses), a.expenses ? 'Profit' : 'Left after salaries', '', a.expenses ? `after salaries ≈ ${money(payroll)} and expenses` : `salaries ≈ ${money(payroll)}`) : ''}
    </div>

    <section class="ana-sec"><h2>Money</h2>
      <div class="ana-grid">
        <div class="panel wide"><h3>Revenue each week</h3><p class="muted small">New registrations, renewals and balance payments</p>
          <div class="fig" id="fig-rev"><svg role="img" aria-label="Revenue each week"></svg></div>
          <div class="splitlab">${[['New registrations', '--s1'], ['Renewals', '--s2'], ['Balance payments', '--s4']].map(([n, c]) => `<span><i style="background:var(${c})"></i>${n}</span>`).join('')}</div></div>
        <div class="panel"><h3>Revenue by plan</h3><p class="muted small">Payments in this period</p>${hbars(plans.map(([n, v]) => [n, v, money(v)]), '--s1', 'No payments yet.')}</div>
        <div class="panel"><h3>Gents and Ladies</h3><p class="muted small">Share of revenue</p>
          ${split([['Gents', cur.bySection.get('gents') || 0, '--s2'], ['Ladies', cur.bySection.get('ladies') || 0, '--s3']], money)}
          <p class="muted small" style="margin-top:1rem">Active now: <b>${a.activeG}</b> gents · <b>${a.activeL}</b> ladies</p></div>
        <div class="panel"><h3>How members pay</h3><p class="muted small">Share of revenue</p>
          ${methods.length ? split(methods.map(([m, v], i) => [METHOD_LABEL[m] || m, v, COLORS[i % COLORS.length]]), money) : '<p class="muted">No payments yet.</p>'}</div>
        ${owner && payroll !== null ? `<div class="panel"><h3>Where the money went</h3><p class="muted small">Income ${money(cur.revenue + a.other)} · salaries for ${cur.days} days ≈ ${money(payroll)} (monthly payroll ${money(a.payroll)})</p>
          ${split([['Left over', Math.max(0, cur.revenue + a.other - payroll - a.expenses), '--s4'], ['Salaries', payroll, '--s5'], ...(a.expenses ? [['Expenses', a.expenses, '--s3']] : [])], money)}
          <p class="muted small" style="margin-top:.8rem">${a.expenses ? 'Expenses come from Payments → Expenses.' : 'Add rent and bills in Payments → Expenses to see your real profit.'} Only you can see this.</p></div>` : ''}
        ${a.expenses ? `<div class="panel"><h3>Expenses</h3><p class="muted small">By category</p>${hbars(Object.entries(a.expByCat).sort((x, y) => y[1] - x[1]).map(([k, v]) => [EXP_CATS[k] || k, v, money(v)]), '--s3', '')}</div>` : ''}
        ${a.other ? `<div class="panel"><h3>Other income</h3><p class="muted small">By type</p>${hbars(Object.entries(a.otherByKind).sort((x, y) => y[1] - x[1]).map(([k, v]) => [SALE_KINDS[k] || k, v, money(v)]), '--s2', '')}</div>` : ''}
      </div>
    </section>

    <section class="ana-sec"><h2>Members</h2>
      <div class="ana-grid">
        <div class="panel wide"><h3>Active members</h3><p class="muted small">At the end of each week</p>
          <div class="fig" id="fig-active"><svg role="img" aria-label="Active members each week"></svg></div></div>
        <div class="panel"><h3>Joined and renewed</h3><p class="muted small">This period${cmp ? ' vs before' : ''}</p>
          <ul class="hist kv-list">${[['New members', cur.joined, prev.joined], ['Renewals', cur.renewals, prev.renewals], ['Memberships ended', cur.ended, prev.ended]].map(([n, v, p]) =>
            `<li><span>${n}</span><span><b>${v}</b>${cmp ? ` <span class="muted small">(${p})</span>` : ''}</span></li>`).join('')}</ul></div>
        <div class="panel"><h3>Lapsed members</h3><p class="muted small">Expired in the last 60 days, not back yet</p>
          ${a.lapsed.length ? `<p><b class="big-num">${a.lapsed.length}</b> members · about <b>${money(a.lapsedValue)}</b> a cycle</p>
            <a class="btn btn-ghost sm" href="#whatsapp" onclick="W.mode='group';W.f={status:'expired',section:'',plan:''};W.tpl='expired';W.body='';">Send “Come back” on WhatsApp</a>` : '<p class="muted">None. Everyone who expired recently has renewed.</p>'}</div>
      </div>
    </section>

    <section class="ana-sec"><h2>Coming up</h2>
      <div class="ana-grid">
        <div class="panel wide"><h3>Renewals due in the next 4 weeks</h3><p class="muted small">If everyone renews at their plan price</p>
          <div class="fig short" id="fig-fc"><svg role="img" aria-label="Renewals due"></svg></div></div>
        <div class="panel"><h3>Who owes the most</h3><p class="muted small">Unpaid balance on their current plan</p>
          ${a.dues.length ? `<ul class="hist">${a.dues.slice(0, 6).map(s => `<li><span><strong>${esc(s.full_name)}</strong><br><span class="muted small">${memCode(s.member_code, s.member_id)} · ${SECTION_LABEL[s.section] || ''}</span></span>
            <span class="row-end"><b class="due">${money(s.balance)}</b>${waNumber(s.phone) ? `<a class="btn btn-ghost sm wa" target="_blank" rel="noopener" href="${esc(waHref(waNumber(s.phone), waFill(tplText('due'), s)))}">Remind</a>` : ''}</span></li>`).join('')}</ul>`
            : '<p class="muted">Nobody owes anything.</p>'}</div>
      </div>
    </section>`;

  barsChart($('fig-rev').querySelector('svg'), a.weeks.map(w => ({ lab: shortD(w.from), parts: [[w.join, '--s1'], [w.renew, '--s2'], [w.other, '--s4']],
    t: `Week of ${shortD(w.from)}: ${money(w.join + w.renew + w.other)} (new ${money(w.join)}, renewals ${money(w.renew)}, balance ${money(w.other)})` })), { money: true });
  barsChart($('fig-active').querySelector('svg'), a.activeSeries.map(x => ({ lab: shortD(x.day), parts: [[x.n, '--s2']], t: `${shortD(x.day)}: ${x.n} active members` })), {});
  barsChart($('fig-fc').querySelector('svg'), a.forecast.map((w, i) => ({ lab: i === 0 ? 'This week' : `Week ${i + 1}`, parts: [[w.rs, '--s1']],
    t: `${shortD(w.from)}–${shortD(w.to)}: ${w.n} renewal${w.n === 1 ? '' : 's'}, about ${money(w.rs)}` })), { money: true, labels: a.forecast.map(w => w.n ? `${w.n}` : '') });
}

// ---------- small chart helpers ----------
function hbars(rows, c, empty) {
  if (!rows.length) return `<p class="muted">${empty}</p>`;
  const mx = Math.max(...rows.map(r => r[1]), 1);
  return `<ul class="hbars">${rows.map(([n, v, t]) => `<li><span>${esc(n)}</span><span class="hb"><span class="hb-bar" style="width:${Math.max(3, v / mx * 100)}%;background:var(${c})"></span></span><span class="v">${esc(t)}</span></li>`).join('')}</ul>`;
}
function split(parts, f) {
  const total = parts.reduce((t, p) => t + p[1], 0);
  if (!total) return '<p class="muted">Nothing yet.</p>';
  return `<div class="split">${parts.filter(p => p[1] > 0).map(([n, v, c]) => `<div style="flex:${v};background:var(${c})" title="${esc(n)}: ${esc(f(v))}"></div>`).join('')}</div>
    <div class="splitlab">${parts.map(([n, v, c]) => `<span><i style="background:var(${c})"></i>${esc(n)} <b>${esc(f(v))}</b> <span class="muted">${Math.round(v / total * 100)}%</span></span>`).join('')}</div>`;
}
function anaTip() { let t = $('ana-tip'); if (!t) { t = document.createElement('div'); t.id = 'ana-tip'; t.className = 'ana-tip'; t.setAttribute('role', 'status'); document.body.appendChild(t); } return t; }
function anaTips(els) {
  els.forEach(el => {
    el.onmousemove = e => { const t = anaTip(); t.textContent = el.dataset.t; t.style.opacity = 1; t.style.left = Math.min(e.clientX + 12, innerWidth - t.offsetWidth - 8) + 'px'; t.style.top = (e.clientY - 40) + 'px'; };
    el.onmouseleave = () => { anaTip().style.opacity = 0; };
    el.onclick = e => el.onmousemove(e);
  });
}
// Stacked bars that redraw at their real size
function barsChart(s, data, o) {
  const draw = () => {
    const W = s.clientWidth, H = s.clientHeight; if (!W || !s.isConnected) return;
    const L = o.money ? 44 : 30, B = 22, T = 14;
    const tot = d => d.parts.reduce((t, p) => t + p[0], 0);
    const mx = Math.max(1, ...data.map(tot)) * 1.15, bw = (W - L) / Math.max(1, data.length), y = v => T + (H - T - B) * (1 - v / mx);
    const fmt = v => o.money ? kRs(v) : Math.round(v);
    const ticks = [0, mx / 3, mx * 2 / 3].map(v => { const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - (o.money ? 1 : 0))); return Math.round(v / p) * p; });
    const every = Math.ceil(data.length / (W < 520 ? 5 : 10));
    s.innerHTML = ticks.map(v => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${fmt(v)}</text>`).join('')
      + data.map((d, i) => {
        const w = Math.max(2, Math.min(bw * 0.62, 46)), x = L + i * bw + (bw - w) / 2;
        let base = H - B, out = '';
        d.parts.forEach(([v, c], k) => { if (v <= 0) return; const h = (H - T - B) * (v / mx); const top = k === d.parts.length - 1 || d.parts.slice(k + 1).every(p => p[0] <= 0);
          out += top ? `<path d="M${x},${base}V${base - h + Math.min(4, h)}q0,-${Math.min(4, h)} ${Math.min(4, w / 2)},-${Math.min(4, h)}H${x + w - Math.min(4, w / 2)}q${Math.min(4, w / 2)},0 ${Math.min(4, w / 2)},${Math.min(4, h)}V${base}z" fill="var(${c})"/>`
                      : `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="var(${c})"/>`;
          base -= h; });
        if (o.labels?.[i]) out += `<text x="${x + w / 2}" y="${base - 5}" text-anchor="middle" font-size="11" fill="var(--text)">${o.labels[i]}</text>`;
        return out + `<rect class="hit" x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-t="${esc(d.t)}"/>`
          + (i % every === 0 ? `<text x="${L + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(d.lab)}</text>` : '');
      }).join('');
    anaTips(s.querySelectorAll('.hit'));
  };
  draw();
  if (s._ro) s._ro.disconnect();
  s._ro = new ResizeObserver(draw); s._ro.observe(s);
}

// ---------- the dashboard card ----------
async function drawHomeAnalysis(box) {
  let a;
  try { a = await loadAnalysis('30'); } catch (_) { box.innerHTML = '<h2>How we’re doing</h2><p class="muted">Couldn’t load the analysis.</p>'; return; }
  if (!box.isConnected) return;
  const v = a.verdict, li = (arr, cls, ico) => arr.slice(0, 2).map(t => `<li class="${cls}"><span class="ico" aria-hidden="true">${ico}</span><span>${esc(t)}</span></li>`).join('');
  box.innerHTML = `<div class="panel-head"><h2>How we’re doing</h2><a class="btn btn-ghost sm" href="#analysis">Open analysis</a></div>
    <p class="muted small">Last 30 days${a.partial ? '' : ', compared with the 30 days before'}</p>
    ${v.good.length || v.warn.length || v.todo.length ? `<ul class="howlist">${li(v.good, 'ok', '✓')}${li(v.warn, 'warn', '!')}${v.todo[0] ? `<li class="todo"><span class="ico" aria-hidden="true">→</span><span>${esc(v.todo[0].t)}</span></li>` : ''}</ul>`
      : '<p class="muted">Nothing stands out yet. More payments will give a clearer picture.</p>'}`;
}
