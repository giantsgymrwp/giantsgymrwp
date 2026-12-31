// Staff → People: one HR page per staff member, pulling together what the app already knows
// (details, roster, attendance and lateness, leave, pay, tasks, money taken, day closings, plans).
const HR_SETUP = 'Run <b>028_staff_hr.sql</b> in Supabase to keep personal details (CNIC, joining date, emergency contact …).';

function hrRange() {
  const t = todayISO(), d = new Date(t + 'T00:00:00'); d.setMonth(d.getMonth() - 2); d.setDate(1);
  return { from: d.toLocaleDateString('en-CA'), to: addDaysISO(t, 30), t };
}
async function hrStaffAll() {
  const { data, error } = await sb.from('staff').select('*').order('full_name');
  if (error) throw error;
  const owner = ME.role === 'owner';
  return data.filter(x => x.id !== ME.user.id && (owner ? !['owner', 'phone'].includes(x.role) : ['front_desk', 'trainer', 'worker'].includes(x.role)));
}
const yearsSince = iso => { if (!iso) return ''; const m = Math.floor((Date.now() - new Date(iso)) / (30.44 * 864e5)); return m < 1 ? 'new' : m < 12 ? `${m} month${m === 1 ? '' : 's'}` : `${Math.floor(m / 12)} yr${m >= 24 ? 's' : ''}${m % 12 ? ` ${m % 12} mo` : ''}`; };

async function teamPeople(body) {
  const { from, to, t } = hrRange();
  let people, D;
  try { [people, D] = await Promise.all([hrStaffAll(), loadTeam(from, to)]); }
  catch (e) { body.innerHTML = isMissing(e) ? SETUP_MSG : `<p class="error">${esc(errText(e))}</p>`; return; }
  TEAM.D = D;
  const ym = t.slice(0, 7);
  const roleTxt = p => p.role === 'worker' ? esc(p.job_title || 'Support staff') : ROLE_OF(p.role);
  body.innerHTML = `<div class="hr-top"><p class="muted" style="margin:0">Everyone on the payroll. People who don’t use the app (cleaners, guards …) are added here without a login.</p>
      <button class="btn btn-ghost" id="hr-add">+ Staff without login</button></div>` + (people.length ? `
    <p class="muted">Tap a person to see everything about them: details, roster, attendance, lateness, leave${ME.role === 'owner' ? ', pay' : ''}, tasks and their work in the app.</p>
    <div class="hr-grid">${people.map(p => {
      const on = D.staff.some(x => x.id === p.id), m = on ? monthSummary(p.id, ym, D) : null, d = on ? dayStatus(p.id, t, D) : null;
      return `<button class="hr-card ${p.active ? '' : 'off'}" data-person="${p.id}">
        <span class="avatar big ${p.section ? 'sec-' + p.section : ''}">${esc(initials(p.full_name))}</span>
        <span class="hr-card-main"><strong>${esc(p.full_name)}</strong>
          <span class="muted small">${roleTxt(p)}${p.section ? ' · ' + SECTION_LABEL[p.section] : ''}${p.has_login === false || p.role === 'worker' ? ' · no login' : ''}</span>
          <span class="hr-chips">${p.active ? (d ? dayPill(d.s) : '') : `<span class="pill pill-red">${p.role === 'worker' ? 'Left' : 'Access off'}</span>`}
            ${p.training_access && p.active ? '<span class="pill pill-yellow">Training access</span>' : ''}${m && m.late ? `<span class="pill pill-yellow">${m.late} late</span>` : ''}${m && m.absent ? `<span class="pill pill-red">${m.absent} absent</span>` : ''}</span>
          <span class="muted small">This month: ${m ? `${m.present + m.late}/${m.rostered} days` : '—'}</span></span>
      </button>`; }).join('')}</div>`
    : '<div class="empty-big"><strong>No staff yet</strong><span class="muted">Add logins in the Logins tab, or staff without a login with the button above.</span></div>');
  $('hr-add').addEventListener('click', () => addWorkerForm());
  body.querySelectorAll('[data-person]').forEach(b => b.addEventListener('click', () => { TEAM.person = b.dataset.person; route(true); }));
}

async function staffProfile(body, id) {
  const R = hrRange(), { to, t } = R, ym = t.slice(0, 7), owner = ME.role === 'owner';
  if (TEAM.calFor !== id) { TEAM.calFor = id; TEAM.calMonth = ym; }
  const from = [R.from, TEAM.calMonth + '-01'].sort()[0];
  const m0 = new Date(ym + '-01T00:00:00').toISOString(), y0 = t.slice(0, 4) + '-01-01';
  const safe = q => q.then(r => r, () => ({ data: null, error: true }));
  let people, D;
  try { [people, D] = await Promise.all([hrStaffAll(), loadTeam(from, to)]); }
  catch (e) { body.innerHTML = isMissing(e) ? SETUP_MSG : `<p class="error">${esc(errText(e))}</p>`; return; }
  const p = people.find(x => x.id === id);
  if (!p) { TEAM.person = null; return teamPeople(body); }
  const noLog = p.role === 'worker' || p.has_login === false;
  TEAM.D = D;
  const [hr, tasks, pays, regs, closes, plans, leaveAll] = await Promise.all([
    safe(sb.from('staff_hr').select('*').eq('staff_id', id).maybeSingle()),
    safe(sb.from('tasks').select('id, title, status, due_date, done_at, urgent, created_at').eq('assigned_to', id).order('created_at', { ascending: false }).limit(60)),
    safe(sb.from('payments').select('amount, method').eq('received_by', id).gte('paid_at', m0)),
    safe(sb.from('members').select('id', { count: 'exact', head: true }).eq('registered_by', id).gte('created_at', m0)),
    safe(sb.from('shift_closings').select('closed_at, cash_expected, cash_counted, difference, note').eq('staff_id', id).order('closed_at', { ascending: false }).limit(6)),
    p.role === 'trainer' ? safe(sb.from('workout_plans').select('status').eq('created_by', id)) : Promise.resolve({ data: null }),
    safe(sb.from('staff_leave').select('*').eq('staff_id', id).order('from_date', { ascending: false }).limit(100)),
  ]);
  const H = hr.data || {}, hrOk = !hr.error;
  const on = D.staff.some(x => x.id === id);
  const months = [0, 1, 2].map(i => { const d = new Date(ym + '-01T00:00:00'); d.setMonth(d.getMonth() - i); return d.toLocaleDateString('en-CA').slice(0, 7); });
  const sums = on ? months.map(k => ({ k, m: monthSummary(id, k, D) })) : [];
  // days before they joined don't count as absent
  if (H.joined_on) sums.forEach(x => { x.m.absent = x.m.days.filter(d => d.s === 'absent' && d.iso >= H.joined_on).length; });
  const cur = sums[0]?.m;
  // lateness in the last ~3 months
  const lateDays = on ? sums.flatMap(x => x.m.days).filter(d => d.s === 'late' && d.iso <= t).sort((a, b) => b.iso.localeCompare(a.iso)) : [];
  const avgLate = lateDays.length ? Math.round(lateDays.reduce((s, d) => s + d.late, 0) / lateDays.length) : 0;
  const absentDays = on ? sums.flatMap(x => x.m.days).filter(d => d.s === 'absent' && (!H.joined_on || d.iso >= H.joined_on)).sort((a, b) => b.iso.localeCompare(a.iso)) : [];
  // leave this year
  const lv = leaveAll.data || [];
  const yr = lv.filter(l => l.status === 'approved' && l.to_date >= y0);
  const yrDays = paid => yr.filter(l => l.paid === paid).reduce((s, l) => s + leaveDays(l), 0);
  // tasks
  const T = tasks.data || [], openT = T.filter(x => x.status === 'open'), overdue = openT.filter(x => x.due_date < t);
  const doneM = T.filter(x => x.status === 'done' && (x.done_at || '') >= m0);
  // work in the app
  const P = pays.data || [], taken = P.reduce((s, x) => s + Number(x.amount), 0);
  const C = closes.data || [];
  const PL = plans.data || [];
  const roster = [1, 2, 3, 4, 5, 6, 0].map(w => ({ w, s: D.shifts.find(x => x.staff_id === id && x.weekday === w) }));
  const wa = p.phone ? waLink(p.phone, `Assalam-o-Alaikum ${p.full_name.split(' ')[0]}, `) : null;
  const age = H.date_of_birth ? Math.floor((Date.now() - new Date(H.date_of_birth)) / (365.25 * 864e5)) : null;
  const fact = (k, v) => `<div><span>${k}</span><b>${v || '<span class="muted">—</span>'}</b></div>`;

  body.innerHTML = `
    <div class="hr-page">
      <div class="hr-head">
        <button class="btn btn-ghost sm" id="hr-back">← People</button>
        <span class="avatar big ${p.section ? 'sec-' + p.section : ''}">${esc(initials(p.full_name))}</span>
        <div class="hr-title"><h2>${esc(p.full_name)}</h2>
          <span class="muted">${p.role === 'worker' ? esc(p.job_title || 'Support staff') : ROLE_OF(p.role)}${p.section ? ' · ' + SECTION_LABEL[p.section] : ' · both sections'}${H.joined_on ? ` · with the gym ${yearsSince(H.joined_on)}` : ''}</span>
          <span class="hr-chips">${p.role === 'worker' || p.has_login === false ? `<span class="pill">No app login</span>${p.active ? '' : '<span class="pill pill-red">Left</span>'}` : p.active ? '<span class="pill pill-green">Access on</span>' : '<span class="pill pill-red">Access off</span>'}${on ? dayPill(dayStatus(id, t, D).s) : ''}</span></div>
        <div class="btn-row hr-head-btns">
          ${wa ? `<a class="btn btn-ghost wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
          ${p.phone ? `<a class="btn btn-ghost" href="tel:${esc(p.phone)}">Call</a>` : ''}
          ${p.role === 'worker' ? '<button class="btn btn-ghost" id="hr-worker">Edit</button>' : typeof manageStaff === 'function' && canManage(p) ? '<button class="btn btn-ghost" id="hr-login">Login & role</button>' : ''}
        </div>
      </div>

      ${p.role === 'front_desk' && p.active && p.has_login !== false && canManage(p) ? `<section class="panel hr-train ${p.training_access ? 'on' : ''}">
        <label class="switch" style="margin-top:0"><input type="checkbox" id="hr-train" ${p.training_access ? 'checked' : ''}>
          <span class="track"></span><span><strong>Training access</strong>${p.training_access ? ' <span class="pill pill-yellow">On</span>' : ''}<br>
          <span class="muted small">${p.training_access
            ? `${esc(p.full_name.split(' ')[0])} can use the app outside the ${SECTION_LABEL[p.section]} section's hours (own section only)${p.training_access_at ? `, since ${new Date(p.training_access_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}. It stays on until you switch it off.`
            : `Switch on to let ${esc(p.full_name.split(' ')[0])} use the app outside the ${SECTION_LABEL[p.section]} section's hours, for training. Own section only. Stays on until you switch it off.`}</span></span></label>
      </section>` : ''}
      <div class="hr-cols">
        <section class="panel">
          <div class="panel-head"><h2>Personal details</h2>${hrOk ? '<button class="btn btn-ghost sm" id="hr-edit">Edit</button>' : ''}</div>
          ${hrOk ? `<div class="hr-facts">
            ${fact('Phone', esc(p.phone || ''))}${noLog ? fact('Job', esc(p.job_title || '')) : fact('Email (login)', esc(p.email || ''))}
            ${fact('Joined', H.joined_on ? fmtDay(H.joined_on) : '')}${'bio_id' in p ? fact('Machine ID', (p.bio_id ?? '') + (ME.role === 'owner' || ME.role === 'manager' ? ` <button class="btn btn-ghost sm" id="hr-bio">${p.bio_id == null ? 'Set' : 'Change'}</button>` : '')) : ''}${noLog ? '' : fact('Login made', p.created_at ? fmtDay(p.created_at.slice(0, 10)) : '')}
            ${fact('Date of birth', H.date_of_birth ? `${fmtDay(H.date_of_birth)} (${age})` : '')}${fact('CNIC', esc(H.cnic || ''))}
            ${fact('Emergency contact', esc([H.emergency_name, H.emergency_phone].filter(Boolean).join(' · ')))}${fact('Qualifications', esc(H.qualifications || ''))}
          </div>
          ${H.address ? `<p class="small"><span class="muted">Address:</span> ${esc(H.address)}</p>` : ''}
          ${H.notes ? `<div class="hr-notes"><span class="muted small">HR notes (only managers and you see these)</span><p>${esc(H.notes)}</p></div>` : ''}`
          : `<p class="hint small">${HR_SETUP}</p><div class="hr-facts">${fact('Phone', esc(p.phone || ''))}${fact('Email (login)', esc(p.email || ''))}</div>`}
        </section>

        <section class="panel hr-cal-panel">
          <div class="panel-head"><h2>Attendance</h2>
            <span class="hr-cal-nav"><button class="icon-btn sm" id="cal-prev" aria-label="Previous month">‹</button><b>${new Date(TEAM.calMonth + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</b>
              <button class="icon-btn sm" id="cal-next" aria-label="Next month" ${TEAM.calMonth >= ym ? 'disabled' : ''}>›</button></span></div>
          ${on ? hrCalendar(id, TEAM.calMonth, D, H.joined_on) : `<p class="muted">Not tracked: ${p.role === 'worker' ? 'marked as left' : 'access is off'}.</p>`}
          ${on && p.role === 'worker' ? '<p class="muted small">No app login, so they can’t scan in. Tap a day to mark them present, or use the Today tab.</p>' : ''}
        </section>

        <section class="panel">
          <h2>${monthLabel(ym)}</h2>
          ${cur ? `<div class="hr-stats">
            <div><b>${cur.present + cur.late}</b><span>of ${cur.rostered} days in</span></div>
            <div class="${cur.late ? 'warn' : ''}"><b>${cur.late}</b><span>late</span></div>
            <div class="${cur.absent ? 'bad' : ''}"><b>${cur.absent}</b><span>absent</span></div>
            <div><b>${cur.leave + cur.unpaid}</b><span>leave${cur.unpaid ? ` (${cur.unpaid} unpaid)` : ''}</span></div>
            <div><b>${durText(cur.worked)}</b><span>worked</span></div>
            ${cur.extra ? `<div><b>${cur.extra}</b><span>extra days</span></div>` : ''}
          </div>
          ${owner && cur.pay ? `<div class="hr-pay"><span>Salary <b>${money(cur.pay.salary)}</b></span><span>Cut <b class="${cur.pay.cut ? 'due' : ''}">${cur.pay.cut ? '− ' + money(cur.pay.cut) : '–'}</b>${cur.pay.cutDays ? ` <span class="muted small">(${cur.pay.cutDays} day${cur.pay.cutDays === 1 ? '' : 's'})</span>` : ''}</span><span>Pay so far <b>${money(cur.pay.net)}</b></span></div>`
            : owner ? '<p class="muted small">No salary set. Set it in <b>Attendance & pay</b>.</p>' : ''}
          <button class="btn btn-ghost sm" id="hr-days">Day-by-day this month</button>`
          : '<p class="muted">Not tracked: access is off.</p>'}
        </section>

        <section class="panel">
          <h2>Weekly roster</h2>
          <ul class="hr-roster">${roster.map(r => `<li class="${r.s ? '' : 'off'}"><span>${WEEKDAYS[r.w]}</span><b>${r.s ? (typeof shiftText === 'function' ? shiftText(r.s.start_time, r.s.end_time) : `${hm(r.s.start_time)} – ${hm(r.s.end_time)}`) : 'Off'}</b></li>`).join('')}</ul>
          <p class="muted small">Change it in the <b>Roster</b> tab.</p>
        </section>

        <section class="panel">
          <h2>Lateness & absence <span class="muted small">last 3 months</span></h2>
          ${on ? `<table class="table compact hr-mini"><thead><tr><th>Month</th><th class="num">Late</th><th class="num">Absent</th><th class="num">Leave</th></tr></thead>
            <tbody>${sums.map(x => `<tr><td>${monthLabel(x.k)}</td><td class="num">${x.m.late || '–'}</td><td class="num">${x.m.absent ? `<b class="due">${x.m.absent}</b>` : '–'}</td><td class="num">${(x.m.leave + x.m.unpaid) || '–'}</td></tr>`).join('')}</tbody></table>
          ${lateDays.length ? `<p class="small">Late ${lateDays.length} time${lateDays.length === 1 ? '' : 's'}, on average <b>${avgLate} min</b>. Latest:</p>
            <ul class="hr-list">${lateDays.slice(0, 6).map(d => `<li><span>${shortDay(d.iso)}</span><span>in ${clock(d.a.check_in)} · shift ${hm(d.sh.start)}</span><b class="due">+${d.late} min</b></li>`).join('')}</ul>` : '<p class="muted small">No late days. 👍</p>'}
          ${absentDays.length ? `<p class="small">Absent on: ${absentDays.slice(0, 8).map(d => shortDay(d.iso)).join(', ')}${absentDays.length > 8 ? ' …' : ''}</p>` : ''}` : '<p class="muted">Not tracked.</p>'}
        </section>

        <section class="panel">
          <div class="panel-head"><h2>Leave</h2><button class="btn btn-ghost sm" id="hr-leave">+ Add leave</button></div>
          <p class="small">This year: <b>${yrDays(true)}</b> paid day${yrDays(true) === 1 ? '' : 's'}, <b>${yrDays(false)}</b> unpaid${lv.some(l => l.status === 'pending') ? ` · <span class="pill pill-yellow">${lv.filter(l => l.status === 'pending').length} waiting</span>` : ''}</p>
          ${lv.length ? `<ul class="hr-list">${lv.slice(0, 8).map(l => `<li><span>${fmtDay(l.from_date)}${l.to_date !== l.from_date ? ' – ' + fmtDay(l.to_date) : ''}</span>
            <span class="muted small">${leaveDays(l)} day${leaveDays(l) === 1 ? '' : 's'} · ${l.paid ? 'paid' : 'unpaid'}${l.reason ? ' · ' + esc(l.reason) : ''}</span>
            <span class="pill ${l.status === 'approved' ? 'pill-green' : l.status === 'pending' ? 'pill-yellow' : l.status === 'declined' ? 'pill-red' : ''}">${l.status === 'approved' ? 'Approved' : l.status === 'pending' ? 'Waiting' : l.status === 'declined' ? 'Declined' : 'Cancelled'}</span></li>`).join('')}</ul>`
            : '<p class="muted small">No leave taken.</p>'}
        </section>

        ${noLog ? '' : `<section class="panel">
          <h2>Tasks</h2>
          <div class="hr-stats sm"><div><b>${openT.length}</b><span>open</span></div><div class="${overdue.length ? 'bad' : ''}"><b>${overdue.length}</b><span>overdue</span></div><div><b>${doneM.length}</b><span>done this month</span></div></div>
          ${T.length ? `<ul class="hr-list">${T.slice(0, 5).map(k => `<li><span>${k.urgent && k.status === 'open' ? '🔴 ' : ''}${esc(k.title)}</span><span class="muted small">${k.status === 'done' ? 'Done ' + fmtDay((k.done_at || '').slice(0, 10)) : 'Due ' + fmtDay(k.due_date)}</span>
            <span class="pill ${k.status === 'done' ? 'pill-green' : k.due_date < t ? 'pill-red' : ''}">${k.status === 'done' ? 'Done' : k.due_date < t ? 'Overdue' : 'Open'}</span></li>`).join('')}</ul>` : '<p class="muted small">No tasks given yet.</p>'}
        </section>

        <section class="panel">
          <h2>Work in the app <span class="muted small">this month</span></h2>
          <div class="hr-stats sm">
            ${!pays.error ? `<div><b>${P.length}</b><span>receipts taken</span></div><div><b>${money(taken)}</b><span>collected</span></div>` : ''}
            ${!regs.error ? `<div><b>${regs.count || 0}</b><span>members registered</span></div>` : ''}
            ${p.role === 'trainer' && plans.data ? `<div><b>${PL.length}</b><span>workout plans</span></div><div><b>${PL.filter(x => x.status === 'approved').length}</b><span>approved</span></div>` : ''}
          </div>
          ${C.length ? `<p class="small" style="margin-bottom:.3rem">Recent day closings:</p><ul class="hr-list">${C.map(c => `<li><span>${fmtDay(c.closed_at.slice(0, 10))}</span><span class="muted small">counted ${money(c.cash_counted || 0)}</span>
            ${Number(c.difference) ? `<b class="${Number(c.difference) < 0 ? 'due' : 'ok'}">${Number(c.difference) < 0 ? 'Short ' : 'Extra '}${money(Math.abs(c.difference))}</b>` : '<span class="pill pill-green">Matched</span>'}</li>`).join('')}</ul>` : ''}
        </section>`}
      </div>
    </div>`;
  body.querySelector('#hr-back').addEventListener('click', () => { TEAM.person = null; route(true); });
  const shiftCal = n => { const d = new Date(TEAM.calMonth + '-01T00:00:00'); d.setMonth(d.getMonth() + n); TEAM.calMonth = d.toLocaleDateString('en-CA').slice(0, 7); route(true); };
  body.querySelector('#cal-prev').addEventListener('click', () => shiftCal(-1));
  body.querySelector('#cal-next').addEventListener('click', () => shiftCal(1));
  body.querySelectorAll('[data-calday]').forEach(b => b.addEventListener('click', () => markAttendance(p, b.dataset.calday, D)));
  body.querySelector('#hr-login')?.addEventListener('click', () => manageStaff(p));
  body.querySelector('#hr-worker')?.addEventListener('click', () => addWorkerForm(p));
  body.querySelector('#hr-bio')?.addEventListener('click', () => typeof bioSetId === 'function' && bioSetId(p, () => route(true)));
  body.querySelector('#hr-days')?.addEventListener('click', () => { TEAM.month = ym; monthDetail(p, cur, D); });
  body.querySelector('#hr-leave').addEventListener('click', () => leaveForm([p]));
  body.querySelector('#hr-train')?.addEventListener('change', async e => {
    const on = e.target.checked; e.target.disabled = true;
    const { error } = await sb.rpc('staff_set_training', { p_staff: p.id, p_on: on });
    e.target.disabled = false;
    if (error) { e.target.checked = !on; return toast(/staff_set_training|schema cache/i.test(error.message) ? 'Run 047_training_access.sql in Supabase first.' : errText(error), 'bad'); }
    toast(on ? `Training access on for ${p.full_name}. Their app opens within a minute.` : `Training access off. ${p.full_name}'s app follows the section hours again.`, 'good');
    route(true);
  });
  body.querySelector('#hr-edit')?.addEventListener('click', () => hrForm(p, H));
}

function hrForm(p, H) {
  const body = openModal({ title: `Details · ${esc(p.full_name)}`, onClose: () => route(true), body: `
    <form id="hr-form" class="form" novalidate autocomplete="off">
      <div class="grid2">
        <label>Phone (WhatsApp)<input name="phone" type="tel" value="${esc(p.phone || '')}" placeholder="03xx xxxxxxx"></label>
        <label>Joined the gym on<input name="joined" type="date" value="${esc(H.joined_on || '')}" max="${todayISO()}"></label>
        <label>Date of birth<input name="dob" type="date" value="${esc(H.date_of_birth || '')}" max="${todayISO()}"></label>
        <label>CNIC<input name="cnic" inputmode="numeric" placeholder="xxxxx-xxxxxxx-x" value="${esc(H.cnic || '')}"></label>
        <label>Emergency contact<input name="em_name" value="${esc(H.emergency_name || '')}" placeholder="Name and relation"></label>
        <label>Emergency phone<input name="em_phone" type="tel" value="${esc(H.emergency_phone || '')}"></label>
      </div>
      <label>Address<input name="address" value="${esc(H.address || '')}"></label>
      <label>Qualifications / certificates<input name="qual" value="${esc(H.qualifications || '')}" placeholder="e.g. Certified personal trainer (2024), First aid"></label>
      <label>HR notes <span class="muted small">(warnings, appraisals … the staff member doesn’t see these)</span><textarea name="notes" rows="3">${esc(H.notes || '')}</textarea></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="hr-save">Save</button></div>
    </form>` });
  body.querySelector('#hr-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target.elements, v = k => f[k].value.trim() || null;
    await busy($('hr-save'), 'Saving…', async () => {
      if ((f.phone.value.trim() || null) !== (p.phone || null)) {
        const { error } = await sb.from('staff').update({ phone: v('phone') }).eq('id', p.id);
        if (error) return toast(errText(error), 'bad');
      }
      const row = { staff_id: p.id, joined_on: v('joined'), date_of_birth: v('dob'), cnic: v('cnic'), emergency_name: titleCase(v('em_name') || '') || null,
        emergency_phone: v('em_phone'), address: v('address'), qualifications: v('qual'), notes: v('notes') };
      const { error } = await sb.from('staff_hr').upsert(row, { onConflict: 'staff_id' });
      if (error) return toast(isMissing(error) ? 'Run 028_staff_hr.sql in Supabase first.' : errText(error), 'bad');
      closeModal(); toast('Details saved', 'good');
    });
  });
}

// Small month calendar: green = present, red = absent, yellow = leave (dot = came late)
function hrCalendar(id, ym, D, joined, readOnly = false) {
  const t = todayISO(), days = monthDays(ym);
  const lead = (dowOf(days[0]) + 6) % 7;   // weeks start on Monday
  const cls = { present: 'in', late: 'in late', extra: 'in', absent: 'abs', leave: 'lv', unpaid: 'lv unpaid', off: 'off', leaveoff: 'off', future: 'fut', notyet: 'fut', untracked: 'off' };
  const cells = days.map(iso => {
    let d = dayStatus(id, iso, D);
    let s = d.s;
    if (joined && iso < joined && s === 'absent') s = 'untracked';
    const tip = `${shortDay(iso)}: ${DAY_PILL[s] ? DAY_PILL[s][1] : s}${d.sh ? ` · shift ${hm(d.sh.start)}–${hm(d.sh.end)}` : ''}${d.a?.check_in ? ` · in ${clock(d.a.check_in)}` : ''}${d.late ? ` (+${d.late} min)` : ''}${d.a?.check_out ? ` · out ${clock(d.a.check_out)}` : ''}`;
    return `<button class="cal-d ${cls[s] || ''} ${iso === t ? 'today' : ''}" ${readOnly ? 'data-calview' : 'data-calday'}="${iso}" data-tip="${esc(tip)}" title="${esc(tip)}" aria-label="${esc(tip)}" ${iso > t ? 'disabled' : ''}>${Number(iso.slice(8))}</button>`;
  });
  const n = k => days.filter(iso => iso <= t).map(iso => dayStatus(id, iso, D).s).filter(x => k.includes(x)).length;
  return `<div class="hr-cal">
      ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<span class="cal-w">${w[0]}</span>`).join('')}
      ${'<span></span>'.repeat(lead)}${cells.join('')}
    </div>
    <div class="cal-key"><span><i class="in"></i>Present ${n(['present', 'late', 'extra'])}</span><span><i class="abs"></i>Absent ${n(['absent'])}</span>
      <span><i class="lv"></i>Leave ${n(['leave', 'unpaid'])}</span><span><i class="late-dot"></i>Late ${n(['late'])}</span><span><i class="off"></i>Off</span></div>
    <p class="muted small">${readOnly ? 'Tap a day to see the times.' : 'Tap a day to see or correct it.'}</p>`;
}

// Staff who are paid but don't use the app (cleaners, guards …) — 036_staff_without_login.sql
const WORKER_JOBS = ['Cleaner', 'Guard', 'Helper', 'Sweeper', 'Electrician', 'Maintenance', 'Cook', 'Driver', 'Gardener'];
function addWorkerForm(p) {
  const edit = !!p;
  const body = openModal({ title: edit ? `Edit · ${esc(p.full_name)}` : 'Staff without login', onClose: () => route(true), body: `
    <form id="wk-form" class="form" novalidate autocomplete="off">
      ${edit ? '' : '<p class="muted" style="margin-top:0">For people who are paid but don’t use the app. They get a roster, attendance, leave, pay and an HR page. The administrator or a manager marks their attendance.</p>'}
      <label>Full name *<input name="name" value="${esc(p?.full_name || '')}" maxlength="80"></label>
      <div class="grid2">
        <label>Job<input name="job" list="wk-jobs" value="${esc(p?.job_title || '')}" maxlength="40" placeholder="e.g. Cleaner"><datalist id="wk-jobs">${WORKER_JOBS.map(j => `<option value="${j}">`).join('')}</datalist></label>
        <label>Phone<input name="phone" type="tel" value="${esc(p?.phone || '')}" placeholder="03xx xxxxxxx"></label>
      </div>
      <div><span class="lbl">Section</span><div class="seg">${[['', 'Both'], ['gents', 'Gents'], ['ladies', 'Ladies']].map(([v, l]) => `<label><input type="radio" name="sec" value="${v}" ${(p?.section || '') === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
      ${edit ? `<label class="switch" style="margin-top:.8rem"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}><span class="track"></span><span><strong>Still working here</strong><br><span class="muted small">Turn off when they leave. Their records stay.</span></span></label>` : ''}
      <div class="btn-row end">
        ${edit ? '<button type="button" class="btn btn-ghost danger" id="wk-del">Delete</button>' : ''}
        <button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="wk-save">${edit ? 'Save' : 'Add'}</button></div>
    </form>` });
  const f = body.querySelector('#wk-form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const name = titleCase(f.name.value.trim()), job = titleCase(f.job.value.trim()), phone = f.phone.value.trim(), sec = f.sec.value || null;
    if (name.length < 2) return toast('Write the full name', 'bad');
    await busy($('wk-save'), 'Saving…', async () => {
      if (edit) {
        const { error } = await sb.from('staff').update({ full_name: name, job_title: job || null, phone: phone || null, section: sec, active: f.active.checked }).eq('id', p.id);
        if (error) return toast(errText(error), 'bad');
        toast('Saved', 'good');
      } else {
        const { data, error } = await sb.rpc('add_staff_no_login', { p_name: name, p_job: job || null, p_phone: phone || null, p_section: sec });
        if (error) return toast(/add_staff_no_login|function|schema cache/i.test(error.message) ? 'Run 036_staff_without_login.sql in Supabase first.' : errText(error), 'bad');
        toast(`${name} added. Set their roster in the Roster tab${ME.role === 'owner' ? ' and salary in Attendance & pay' : ''}.`, 'good');
        TEAM.person = data;
      }
      if (typeof STAFF_NAMES !== 'undefined') STAFF_NAMES = null;
      closeModal();
    });
  });
  body.querySelector('#wk-del')?.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Delete everything?')) return;
    const { error } = await sb.from('staff').delete().eq('id', p.id);
    if (error) return toast(errText(error), 'bad');
    TEAM.person = null; toast('Deleted'); closeModal();
  });
}
