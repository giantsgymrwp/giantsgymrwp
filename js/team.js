// Staff management: Today, Roster, Leave, Pay, Attendance QR, Logins, and "My work" for staff
const TEAM = { tab: 'today', month: null, person: null };
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ROLE_OF = r => (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[r]) || r;

const dowOf = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
const hm = t => fmtTime(t);
// A shift whose end is earlier than its start runs overnight (ends the next morning)
const overnight = (st, en) => !!st && !!en && String(en).slice(0, 5) <= String(st).slice(0, 5);
const shiftText = (st, en) => `${hm(st)} – ${hm(en)}${overnight(st, en) ? ' (next day)' : ''}`;
// the real moment a shift starts / ends, for a duty on date iso
const shiftAt = (iso, t, nextDay) => { const d = new Date(`${iso}T${String(t).slice(0, 5)}:00`); if (nextDay) d.setDate(d.getDate() + 1); return d; };
const tMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const localMin = ts => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
const clock = ts => new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const durText = mins => { mins = Math.max(0, Math.round(mins || 0)); const h = Math.floor(mins / 60), m = mins % 60; return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`; };
const monthDays = ym => { const [y, m] = ym.split('-').map(Number); const n = new Date(Date.UTC(y, m, 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`); };
const monthLabel = ym => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const leaveDays = l => Math.round((new Date(l.to_date) - new Date(l.from_date)) / 864e5) + 1;
const shortDay = iso => `${WEEKDAYS[dowOf(iso)]} ${fmtDay(iso).replace(/ \d{4}$/, '')}`;

// ---------- Rules for one day ----------
function shiftOn(staffId, iso, D) {
  const c = D.changes.find(x => x.staff_id === staffId && x.on_date === iso);
  if (c) return c.off || !c.start_time ? null : { start: c.start_time, end: c.end_time, changed: true, note: c.note };
  const s = D.shifts.find(x => x.staff_id === staffId && x.weekday === dowOf(iso));
  return s ? { start: s.start_time, end: s.end_time } : null;
}
const leaveOn = (staffId, iso, D) => D.leave.find(l => l.staff_id === staffId && l.status === 'approved' && l.from_date <= iso && iso <= l.to_date) || null;

function dayStatus(staffId, iso, D) {
  const sh = shiftOn(staffId, iso, D), lv = leaveOn(staffId, iso, D), a = D.att.find(x => x.staff_id === staffId && x.work_date === iso), t = todayISO();
  const late = a?.check_in && sh ? (new Date(a.check_in) - shiftAt(iso, sh.start)) / 60000 : null;
  const isLate = late != null && late > D.rules.late_grace_min;
  const worked = a?.check_in && a?.check_out ? (new Date(a.check_out) - new Date(a.check_in)) / 60000 : null;
  let s;
  if (lv && sh) s = lv.paid ? 'leave' : 'unpaid';
  else if (sh && a?.check_in) s = isLate ? 'late' : 'present';
  else if (sh && D.rules.track_from && iso < D.rules.track_from) s = 'untracked';
  else if (sh && (iso < t || (iso === t && Date.now() > shiftAt(iso, sh.end, overnight(sh.start, sh.end))))) s = 'absent';
  else if (sh) s = iso === t ? 'notyet' : 'future';
  else if (a?.check_in) s = 'extra';
  else s = lv ? 'leaveoff' : 'off';
  return { iso, sh, lv, a, s, late: isLate ? Math.round(late) : 0, worked };   // whole minutes
}
const DAY_PILL = {
  present: ['pill-green', 'Present'], late: ['pill-yellow', 'Late'], absent: ['pill-red', 'Absent'], leave: ['pill-blue', 'Paid leave'],
  unpaid: ['pill-red', 'Unpaid leave'], notyet: ['', 'Not in yet'], untracked: ['', 'Before tracking'], future: ['', 'Rostered'],
  extra: ['pill-blue', 'Extra day'], off: ['', 'Off'], leaveoff: ['', 'Off'],
};
const dayPill = s => `<span class="pill ${DAY_PILL[s][0]}">${DAY_PILL[s][1]}</span>`;

function monthSummary(staffId, ym, D) {
  const t = todayISO();
  const days = monthDays(ym).filter(iso => iso <= t || ym !== t.slice(0, 7) || true).map(iso => dayStatus(staffId, iso, D));
  const n = k => days.filter(d => d.s === k).length;
  const rostered = days.filter(d => d.sh).length;
  const r = { days, rostered, present: n('present'), late: n('late'), absent: n('absent'), leave: n('leave'), unpaid: n('unpaid'), extra: n('extra'),
    worked: days.reduce((s, d) => s + (d.worked || 0), 0) };
  const pay = D.pay?.find(p => p.staff_id === staffId);
  if (pay) {
    const salary = Number(pay.monthly_salary || 0), perDay = rostered ? salary / rostered : 0, lpc = D.rules.lates_per_cut;
    const lateDays = lpc > 0 ? Math.floor(r.late / lpc) : 0;
    r.pay = { salary, perDay, lateDays, cutDays: r.absent + r.unpaid + lateDays };
    r.pay.cut = Math.round(perDay * r.pay.cutDays);
    r.pay.net = Math.max(0, Math.round(salary - r.pay.cut));
  }
  return r;
}

const SETUP_MSG = `<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Staff management needs <b>006_staff_management.sql</b> run in Supabase (SQL Editor). Then reload the app.</p></div>`;
const isMissing = e => e && /schema cache|does not exist|could not find the (function|table)|relation .* does not exist/i.test(e.message || '');

async function loadTeam(from, to) {
  const boss = isBossRole(ME.role), owner = ME.role === 'owner';
  const self = { id: ME.user.id, full_name: ME.name, role: ME.role, section: ME.section, active: true };
  const [p, sh, ch, at, lv, ru, pay] = await Promise.all([
    boss ? sb.from('staff').select('*').order('full_name') : Promise.resolve({ data: [self] }),
    sb.from('staff_shifts').select('*'),
    sb.from('staff_roster_changes').select('*').gte('on_date', from).lte('on_date', to),
    sb.from('staff_attendance').select('*').gte('work_date', from).lte('work_date', to),
    sb.from('staff_leave').select('*').order('from_date', { ascending: false }).limit(300),
    sb.from('staff_rules').select('*').maybeSingle(),
    owner ? sb.from('staff_pay').select('*') : Promise.resolve({ data: null }),
  ]);
  const err = [p, sh, ch, at, lv, ru, pay].find(x => x.error)?.error;
  if (err) throw err;
  const all = (p.data || []).filter(x => x.active !== false && x.role !== 'phone');
  // Who appears in the management tabs: owner sees everyone but themself; manager sees receptionists and trainers
  const staff = boss ? all.filter(x => owner ? !['owner', 'phone'].includes(x.role) : ['front_desk', 'trainer', 'worker'].includes(x.role)) : all;
  return { staff, everyone: all, shifts: sh.data || [], changes: ch.data || [], att: at.data || [], leave: lv.data || [],
    rules: ru.data || { late_grace_min: 15, lates_per_cut: 3, track_from: null }, pay: pay.data,
    holidays: boss ? await sb.from('gym_holidays').select('*').order('from_date', { ascending: false }).limit(60).then(r => (r.error ? null : r.data || [])) : [] };
}

// =====================================================================
// Staff section (owner / manager)
// =====================================================================
VIEWS.staff = {
  title: 'Staff',
  async render(el) {
    const t = todayISO();
    TEAM.month = TEAM.month || t.slice(0, 7);
    const owner = ME.role === 'owner';
    const tabs = [...(isBossRole(ME.role) ? [['people', 'People']] : []), ['today', 'Today'], ['roster', 'Roster'], ['leave', 'Leave'], ...(owner ? [['pay', 'Attendance & pay']] : [['att', 'Attendance']]),
      ['qr', 'Attendance QR'], ['logins', 'Logins'], ...(owner ? [] : [['mine', 'My work']])];
    if (!tabs.some(x => x[0] === TEAM.tab)) TEAM.tab = 'today';
    el.innerHTML = `<div class="seg seg-scroll" role="tablist" aria-label="Staff">${tabs.map(([k, l]) =>
      `<button role="tab" data-tt="${k}" aria-selected="${TEAM.tab === k}">${l}<span class="seg-n" id="tt-${k}"></span></button>`).join('')}</div>
      <div id="team-body"><div class="charging"><span></span></div></div>`;
    el.querySelectorAll('[data-tt]').forEach(b => b.addEventListener('click', () => { TEAM.tab = b.dataset.tt; TEAM.person = null; route(true); }));
    const body = $('team-body');
    if (TEAM.tab === 'logins') return renderLogins(body);
    if (TEAM.tab === 'people') return TEAM.person ? staffProfile(body, TEAM.person) : teamPeople(body);
    if (TEAM.tab === 'mine') return renderMine(body);
    if (TEAM.tab === 'qr') return teamQR(body);
    const from = [TEAM.month + '-01', addDaysISO(t, -7)].sort()[0];
    const to = [monthDays(TEAM.month).slice(-1)[0], addDaysISO(t, 60)].sort().reverse()[0];
    let D;
    try { D = await loadTeam(from, to); } catch (e) { body.innerHTML = isMissing(e) ? SETUP_MSG : `<p class="error">${esc(errText(e))}</p>`; return; }
    TEAM.D = D;
    const pending = D.leave.filter(l => l.status === 'pending' && D.staff.some(p => p.id === l.staff_id)).length;
    if (pending && $('tt-leave')) $('tt-leave').textContent = ` ${pending}`;
    if (!D.staff.length) { body.innerHTML = `<div class="empty-big"><strong>No staff yet</strong><span class="muted">Add staff logins in the Logins tab first.</span></div>`; return; }
    ({ today: teamToday, roster: teamRoster, leave: teamLeave, pay: teamPay, att: teamPay })[TEAM.tab](body, D);
  },
};

// ---------- Today ----------
function teamToday(body, D) {
  const t = todayISO(), rows = D.staff.map(p => ({ p, d: dayStatus(p.id, t, D) }));
  const n = k => rows.filter(r => r.d.s === k).length;
  body.innerHTML = `
    <p class="muted">${WEEKDAYS_LONG[dowOf(t)]}, ${fmtDay(t)}</p>
    <div class="stats">${[['In', n('present') + n('late') + n('extra')], ['Late', n('late')], ['Not in yet', n('notyet')], ['Absent', n('absent')], ['On leave', n('leave') + n('unpaid')]]
      .map(([k, v]) => statCard(k, v, '', k === 'Absent' && v ? 'tone-red' : k === 'Late' && v ? 'tone-yellow' : '')).join('')}</div>
    <div class="panel list-panel"><table class="table team-table">
      <thead><tr><th>Staff</th><th>Shift</th><th>In</th><th>Out</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.map(({ p, d }) => `<tr>
        <td><div class="who"><span class="avatar ${p.section ? 'sec-' + p.section : ''}">${esc(initials(p.full_name))}</span>
          <span><strong>${esc(p.full_name)}</strong><br><span class="muted small">${ROLE_OF(p.role)}${p.section ? ' · ' + SECTION_LABEL[p.section] : ''}</span></span></div></td>
        <td class="nowrap">${d.sh ? shiftText(d.sh.start, d.sh.end) : '<span class="muted">Off</span>'}</td>
        <td class="nowrap">${d.a?.check_in ? clock(d.a.check_in) + (d.late ? ` <span class="due">+${d.late} min</span>` : '') + (d.a.source === 'manual' ? ' <span class="muted small">(by hand)</span>' : '') : '–'}</td>
        <td class="nowrap">${d.a?.check_out ? `${clock(d.a.check_out)} <span class="muted small">${durText(d.worked)}</span>` : '–'}</td>
        <td>${dayPill(d.s)}</td>
        <td><span class="row-end">${p.phone ? `<a class="btn btn-ghost sm wa" href="${waLink(p.phone, staffNudge(p, d))}" target="_blank" rel="noopener">WhatsApp</a>` : `<button class="btn btn-ghost sm" data-phone="${p.id}">Add phone</button>`}
          <button class="btn btn-ghost sm" data-mark="${p.id}">${d.a ? 'Correct' : 'Mark present'}</button>
          ${d.lv ? `<button class="btn btn-ghost sm" data-lvsee="${p.id}">On leave</button>` : `<button class="btn btn-ghost sm" data-lvnow="${p.id}" title="Put on leave (urgent leave from today)">Leave</button>`}</span></td>
      </tr>`).join('')}</tbody></table></div>
    <p class="muted small">Times come from the fingerprint machine or the attendance QR. Use “Mark present” or “Correct” if someone forgot to punch, and “Leave” to put someone on urgent leave.</p>`;
  animateCounts(body);
  body.querySelectorAll('[data-mark]').forEach(b => b.addEventListener('click', () => markAttendance(D.staff.find(p => p.id === b.dataset.mark), t, D)));
  body.querySelectorAll('[data-phone]').forEach(b => b.addEventListener('click', () => phoneForm(D.staff.find(p => p.id === b.dataset.phone))));
  body.querySelectorAll('[data-lvnow]').forEach(b => b.addEventListener('click', () => leaveForm([D.staff.find(p => p.id === b.dataset.lvnow)], { urgent: true })));
  body.querySelectorAll('[data-lvsee]').forEach(b => b.addEventListener('click', () => { TEAM.tab = 'leave'; route(true); }));
}

// WhatsApp links (Pakistani numbers: 03xx -> 923xx)
function waLink(phone, text) {
  let d = String(phone).replace(/\D/g, '');
  if (d.startsWith('0')) d = '92' + d.slice(1);
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
function staffNudge(p, d) {
  const first = p.full_name.split(' ')[0];
  if ((d.s === 'notyet' || d.s === 'absent') && d.sh) return `Assalam-o-Alaikum ${first}, your shift started at ${hm(d.sh.start)} and you haven't checked in yet. Please let me know when you'll be here.`;
  return `Assalam-o-Alaikum ${first}, `;
}
function phoneForm(p) {
  const body = openModal({ title: `Phone · ${esc(p.full_name)}`, onClose: () => route(true), body: `
    <form id="ph-form" class="form" novalidate>
      <label>WhatsApp number<input name="phone" type="tel" inputmode="tel" value="${esc(p.phone || '')}" placeholder="03xx xxxxxxx"></label>
      <p class="muted small">Used to message staff from the Today tab.</p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ph-save">Save</button></div>
    </form>` });
  body.querySelector('#ph-form').addEventListener('submit', async e => {
    e.preventDefault();
    await busy(body.querySelector('#ph-save'), 'Saving…', async () => {
      const { error } = await sb.from('staff').update({ phone: e.target.phone.value.trim() || null }).eq('id', p.id);
      if (error) return toast(errText(error), 'bad');
      toast('Phone saved', 'good'); closeModal();
    });
  });
}

// Owner/manager records or corrects a day by hand
function markAttendance(p, iso, D) {
  const a = D.att.find(x => x.staff_id === p.id && x.work_date === iso), sh = shiftOn(p.id, iso, D);
  const loc = ts => ts ? new Date(ts).toTimeString().slice(0, 5) : '';
  const body = openModal({ title: `${esc(p.full_name)} · ${fmtDay(iso)}`, onClose: () => route(true), body: `
    <form id="ma-form" class="form" novalidate>
      <p class="muted">${sh ? `Shift ${hm(sh.start)} – ${hm(sh.end)}` : 'Not rostered this day'}</p>
      <div class="grid2">
        <label>Checked in<input type="time" name="cin" value="${loc(a?.check_in) || (sh ? String(sh.start).slice(0, 5) : '')}"></label>
        <label>Checked out <span class="muted small">(optional)</span><input type="time" name="cout" value="${loc(a?.check_out)}"></label>
      </div>
      <label>Note<input name="note" value="${esc(a?.note || '')}" placeholder="e.g. forgot to scan"></label>
      <div class="btn-row end">
        ${a ? '<button type="button" class="btn btn-ghost danger" id="ma-del" style="margin-right:auto">Clear this day</button>' : ''}
        <button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ma-save">Save</button>
      </div>
    </form>` });
  const at = v => v ? new Date(`${iso}T${v}:00`).toISOString() : null;
  body.querySelector('#ma-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target.elements, ci = at(f.cin.value), co = at(f.cout.value);
    if (!ci) return toast('Enter the check-in time', 'bad');
    if (co && co <= ci) return toast('Check-out must be after check-in', 'bad');
    const row = { staff_id: p.id, work_date: iso, check_in: ci, check_out: co, source: 'manual', note: f.note.value.trim() || null };
    await busy(body.querySelector('#ma-save'), 'Saving…', async () => {
      const { error } = a ? await sb.from('staff_attendance').update(row).eq('id', a.id) : await sb.from('staff_attendance').insert(row);
      if (error) return toast(errText(error), 'bad');
      toast('Attendance saved', 'good'); closeModal();
    });
  });
  body.querySelector('#ma-del')?.addEventListener('click', async e => {
    const btn = e.currentTarget; if (!confirmInline(btn, 'Tap again to clear')) return;
    await busy(btn, 'Clearing…', async () => {
      const { error } = await sb.from('staff_attendance').delete().eq('id', a.id);
      if (error) return toast(errText(error), 'bad');
      toast('Cleared'); closeModal();
    });
  });
}

// ---------- Roster ----------
function teamRoster(body, D) {
  const t = todayISO(), order = [1, 2, 3, 4, 5, 6, 0];
  const changes = D.changes.filter(c => c.on_date >= t && D.staff.some(p => p.id === c.staff_id)).sort((a, b) => a.on_date.localeCompare(b.on_date));
  const cell = (p, w) => {
    const s = D.shifts.find(x => x.staff_id === p.id && x.weekday === w);
    return `<td><button class="roster-cell ${s ? '' : 'off'}" data-rc="${p.id}|${w}" aria-label="${esc(p.full_name)} ${WEEKDAYS_LONG[w]}">${s ? `${hm(s.start_time)}<br>${hm(s.end_time)}${overnight(s.start_time, s.end_time) ? '<span class="nextday" title="Ends the next morning">+1</span>' : ''}` : 'Off'}</button></td>`;
  };
  body.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h2>Weekly shifts</h2><span class="muted small">Tap a day to set or change it</span></div>
      <div class="scroll"><table class="table roster-table"><thead><tr><th>Staff</th>${order.map(w => `<th>${WEEKDAYS[w]}</th>`).join('')}</tr></thead>
        <tbody>${D.staff.map(p => `<tr><td><strong>${esc(p.full_name)}</strong><br><span class="muted small">${ROLE_OF(p.role)}${p.section ? ' · ' + SECTION_LABEL[p.section] : ''}</span></td>${order.map(w => cell(p, w)).join('')}</tr>`).join('')}</tbody></table></div>
    </div>
    <div class="panel">
      <div class="panel-head"><h2>Changes for particular dates</h2><button class="btn btn-ghost sm" id="rc-add">＋ Add a date change</button></div>
      ${changes.length ? `<ul class="hist">${changes.map(c => { const p = D.staff.find(x => x.id === c.staff_id); return `<li>
        <span><strong>${shortDay(c.on_date)}</strong> · ${esc(p?.full_name || 'Staff')}<br><span class="muted small">${c.off ? 'Day off' : shiftText(c.start_time, c.end_time)}${c.note ? ' · ' + esc(c.note) : ''}</span></span>
        <button class="btn btn-ghost sm" data-rcdel="${c.staff_id}|${c.on_date}">Remove</button></li>`; }).join('')}</ul>`
        : '<p class="muted">None coming up. Use this for a swapped shift, a half day or a holiday like Eid.</p>'}
    </div>`;
  body.querySelectorAll('[data-rc]').forEach(b => b.addEventListener('click', () => { const [id, w] = b.dataset.rc.split('|'); shiftForm(D.staff.find(p => p.id === id), +w, D); }));
  body.querySelector('#rc-add').addEventListener('click', () => changeForm(D));
  body.querySelectorAll('[data-rcdel]').forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const [id, d] = b.dataset.rcdel.split('|');
    const { error } = await sb.from('staff_roster_changes').delete().eq('staff_id', id).eq('on_date', d);
    if (error) return toast(errText(error), 'bad');
    toast('Date change removed'); route(true);
  })));
}
function shiftForm(p, w, D) {
  const s = D.shifts.find(x => x.staff_id === p.id && x.weekday === w);
  const body = openModal({ title: `${esc(p.full_name)} · ${WEEKDAYS_LONG[w]}`, onClose: () => route(true), body: `
    <form id="sf-form" class="form" novalidate>
      <label class="check"><input type="checkbox" name="on" ${s ? 'checked' : ''}> Works on ${WEEKDAYS_LONG[w]}s</label>
      <div class="grid2" id="sf-times">
        <label>Starts<input type="time" name="st" value="${String(s?.start_time || '09:00').slice(0, 5)}"></label>
        <label>Ends<input type="time" name="en" value="${String(s?.end_time || '17:00').slice(0, 5)}"></label>
      </div>
      <p class="muted small sf-night" hidden>🌙 Overnight shift: ends the <b>next morning</b>. It counts as ${WEEKDAYS_LONG[w]}'s duty, so punching out in the morning closes it.</p>
      <label class="check"><input type="checkbox" name="all"> Same for Monday to Saturday</label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="sf-save">Save</button></div>
    </form>` });
  const form = body.querySelector('#sf-form');
  const sync = () => { body.querySelector('#sf-times').hidden = !form.on.checked; body.querySelector('.sf-night').hidden = !form.on.checked || !overnight(form.st.value, form.en.value) || form.st.value === form.en.value; };
  form.on.addEventListener('change', sync); form.st.addEventListener('input', sync); form.en.addEventListener('input', sync); sync();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const days = form.all.checked ? [1, 2, 3, 4, 5, 6] : [w], on = form.on.checked, st = form.st.value, en = form.en.value;
    if (on && (!st || !en)) return toast('Enter the start and end time', 'bad');
    if (on && en === st) return toast('Start and end can’t be the same time', 'bad');
    await busy(body.querySelector('#sf-save'), 'Saving…', async () => {
      const { error } = on
        ? await sb.from('staff_shifts').upsert(days.map(d => ({ staff_id: p.id, weekday: d, start_time: st, end_time: en })), { onConflict: 'staff_id,weekday' })
        : await sb.from('staff_shifts').delete().eq('staff_id', p.id).in('weekday', days);
      if (error) return toast(errText(error), 'bad');
      toast('Roster saved', 'good'); closeModal();
    });
  });
}
function changeForm(D) {
  const body = openModal({ title: 'Change for a date', onClose: () => route(true), body: `
    <form id="cf-form" class="form" novalidate>
      <label>Staff member<select name="who"><option value="*">Everyone (e.g. Eid holiday)</option>${D.staff.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></label>
      <label>Date<input type="date" name="d" value="${addDaysISO(todayISO(), 1)}"></label>
      <label class="check"><input type="checkbox" name="off" checked> Day off</label>
      <div class="grid2" id="cf-times" hidden>
        <label>Starts<input type="time" name="st" value="09:00"></label><label>Ends<input type="time" name="en" value="13:00"></label>
        <p class="muted small cf-night" hidden style="grid-column:1/-1;margin:0">🌙 Overnight: ends the next morning.</p>
      </div>
      <label>Note<input name="note" placeholder="e.g. Eid holiday, swapped with Ahmed"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="cf-save">Save</button></div>
    </form>` });
  const form = body.querySelector('#cf-form');
  form.off.addEventListener('change', () => { body.querySelector('#cf-times').hidden = form.off.checked; });
  const night = () => { body.querySelector('.cf-night').hidden = !overnight(form.st.value, form.en.value) || form.st.value === form.en.value; };
  form.st.addEventListener('input', night); form.en.addEventListener('input', night);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const d = form.d.value, off = form.off.checked, st = form.st.value, en = form.en.value;
    if (!d) return toast('Pick a date', 'bad');
    if (!off && (!st || !en || en === st)) return toast('Enter the start and end time (they can’t be the same)', 'bad');
    const who = form.who.value === '*' ? D.staff.map(p => p.id) : [form.who.value];
    await busy(body.querySelector('#cf-save'), 'Saving…', async () => {
      const { error } = await sb.from('staff_roster_changes').upsert(who.map(id => ({ staff_id: id, on_date: d, off, start_time: off ? null : st, end_time: off ? null : en, note: form.note.value.trim() || null })), { onConflict: 'staff_id,on_date' });
      if (error) return toast(errText(error), 'bad');
      toast('Roster change saved', 'good'); closeModal();
    });
  });
}

// ---------- Leave ----------
function teamLeave(body, D) {
  const mine = new Set(D.staff.map(p => p.id));
  const name = id => esc(D.everyone.find(p => p.id === id)?.full_name || 'Former staff');
  const L = D.leave.filter(l => mine.has(l.staff_id));
  const pending = L.filter(l => l.status === 'pending').sort((a, b) => a.from_date.localeCompare(b.from_date));
  const approved = L.filter(l => l.status === 'approved' && !l.holiday_id), past = L.filter(l => ['declined', 'cancelled'].includes(l.status));
  const line = l => `<span><strong>${name(l.staff_id)}</strong> · ${fmtDay(l.from_date)}${l.to_date !== l.from_date ? ' – ' + fmtDay(l.to_date) : ''}<br>
    <span class="muted small">${leaveDays(l)} day${leaveDays(l) === 1 ? '' : 's'}${l.reason ? ' · ' + esc(l.reason) : ''}${l.status === 'approved' ? (l.paid ? ' · paid' : ' · unpaid') : ''}${l.decision_note ? ' · ' + esc(l.decision_note) : ''}</span></span>`;
  body.innerHTML = `
    <div class="lv-top"><button class="btn btn-primary" id="lv-add">＋ Put someone on leave</button><span class="muted small">Urgent leave from today, or planned leave. It's approved straight away.</span></div>
    ${holidaysHTML(D)}
    <div class="panel">
      <div class="panel-head"><h2>Waiting for you${pending.length ? ` (${pending.length})` : ''}</h2></div>
      ${pending.length ? `<ul class="hist">${pending.map(l => `<li>${line(l)}<span class="row-end"><button class="btn btn-primary sm" data-lvok="${l.id}">Approve</button><button class="btn btn-ghost sm" data-lvno="${l.id}">Decline</button></span></li>`).join('')}</ul>`
        : '<p class="muted">No leave requests waiting.</p>'}
    </div>
    <div class="panel">
      <h2>Approved</h2>
      ${approved.length ? `<ul class="hist">${approved.map(l => `<li>${line(l)}<span class="row-end"><button class="btn btn-ghost sm" data-lvpaid="${l.id}">Make ${l.paid ? 'unpaid' : 'paid'}</button><button class="btn btn-ghost sm danger" data-lvdel="${l.id}">Remove</button></span></li>`).join('')}</ul>`
        : '<p class="muted">None yet.</p>'}
      ${past.length ? `<details class="health"><summary>Declined or withdrawn (${past.length})</summary><ul class="hist">${past.map(l => `<li>${line(l)}<span class="pill">${l.status === 'declined' ? 'Declined' : 'Withdrawn'}</span></li>`).join('')}</ul></details>` : ''}
    </div>`;
  body.querySelector('#lv-add').addEventListener('click', () => leaveForm(D.staff));
  wireHolidays(body, D);
  const decide = (id, ok) => {
    const l = L.find(x => x.id === id);
    const b = openModal({ title: `${ok ? 'Approve' : 'Decline'} leave`, onClose: () => route(true), body: `
      <form id="ld-form" class="form" novalidate>
        <p>${line(l)}</p>
        ${ok ? '<label class="check"><input type="checkbox" name="paid" checked> Paid leave (no salary cut)</label>' : ''}
        <label>Note to ${name(l.staff_id)} <span class="muted small">(optional)</span><input name="note"></label>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn ${ok ? 'btn-primary' : 'btn-ghost danger'}" id="ld-go">${ok ? 'Approve' : 'Decline'}</button></div>
      </form>` });
    b.querySelector('#ld-form').addEventListener('submit', async e => {
      e.preventDefault();
      const upd = { status: ok ? 'approved' : 'declined', decision_note: e.target.note.value.trim() || null };
      if (ok) upd.paid = e.target.paid.checked;
      await busy(b.querySelector('#ld-go'), 'Saving…', async () => {
        const { error } = await sb.from('staff_leave').update(upd).eq('id', id);
        if (error) return toast(errText(error), 'bad');
        toast(ok ? 'Leave approved' : 'Leave declined', 'good'); closeModal();
      });
    });
  };
  body.querySelectorAll('[data-lvok]').forEach(b => b.addEventListener('click', () => decide(b.dataset.lvok, true)));
  body.querySelectorAll('[data-lvno]').forEach(b => b.addEventListener('click', () => decide(b.dataset.lvno, false)));
  body.querySelectorAll('[data-lvpaid]').forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const l = L.find(x => x.id === b.dataset.lvpaid);
    const { error } = await sb.from('staff_leave').update({ paid: !l.paid }).eq('id', l.id);
    if (error) return toast(errText(error), 'bad'); route(true);
  })));
  body.querySelectorAll('[data-lvdel]').forEach(b => b.addEventListener('click', async () => {
    if (!confirmInline(b, 'Tap again')) return;
    await busy(b, '…', async () => {
      const { error } = await sb.from('staff_leave').delete().eq('id', b.dataset.lvdel);
      if (error) return toast(errText(error), 'bad'); toast('Leave removed'); route(true);
    });
  }));
}
// ---------- Public holidays (080): gym closed all day, half a day, or in gents / ladies time; paid leave for the staff chosen ----------
const HOL_CLOSED = { full: 'Whole day', half: 'Half day', gents: 'Gents time', ladies: 'Ladies time' };
const holWhen = h => h.closed === 'half' ? `Half day${h.part ? ` (${h.part})` : ''}` : h.closed === 'full' ? 'Gym closed all day' : `${HOL_CLOSED[h.closed]} closed`;
function holidaysHTML(D) {
  if (!isBossRole(ME.role)) return '';
  if (D.holidays === null) return '<div class="panel"><h2>Public holidays</h2><p class="hint small">Run <b>080_public_holidays.sql</b> in Supabase to add public holidays.</p></div>';
  const t = todayISO(), H = D.holidays || [], up = H.filter(h => h.to_date >= t).sort((a, b) => a.from_date.localeCompare(b.from_date)), past = H.filter(h => h.to_date < t);
  const who = h => { const ids = D.leave.filter(l => l.holiday_id === h.id).map(l => l.staff_id); const n = ids.length, all = D.staff.length && ids.length >= D.staff.length;
    return all ? 'All staff' : n ? ids.map(id => esc((D.everyone.find(p => p.id === id)?.full_name || '').split(' ')[0])).join(', ') : 'No staff'; };
  const row = h => `<li><span><strong>${esc(h.name)}</strong> · ${fmtDay(h.from_date)}${h.to_date !== h.from_date ? ' – ' + fmtDay(h.to_date) : ''}<br>
    <span class="muted small">${holWhen(h)} · ${who(h)}${h.paid ? '' : ' · unpaid'}${h.note ? ' · ' + esc(h.note) : ''}</span></span>
    <span class="row-end"><button class="btn btn-ghost sm" data-holedit="${h.id}">Edit</button><button class="btn btn-ghost sm danger" data-holdel="${h.id}">Remove</button></span></li>`;
  return `<div class="panel">
    <div class="panel-head"><h2>Public holidays</h2><button class="btn btn-ghost sm" id="hol-add">＋ Public holiday</button></div>
    ${up.length ? `<ul class="hist">${up.map(row).join('')}</ul>` : '<p class="muted">No public holidays coming up. Add Eid, 14 August and other days the gym is closed, fully or for part of the day.</p>'}
    ${past.length ? `<details class="health"><summary>Past (${past.length})</summary><ul class="hist">${past.map(row).join('')}</ul></details>` : ''}
  </div>`;
}
function wireHolidays(body, D) {
  body.querySelector('#hol-add')?.addEventListener('click', () => holidayForm(D));
  body.querySelectorAll('[data-holedit]').forEach(b => b.addEventListener('click', () => holidayForm(D, D.holidays.find(h => h.id === b.dataset.holedit))));
  body.querySelectorAll('[data-holdel]').forEach(b => b.addEventListener('click', async () => {
    if (!confirmInline(b, 'Tap again')) return;
    await busy(b, '…', async () => {
      const { error } = await sb.rpc('holiday_delete', { p_id: b.dataset.holdel });
      if (error) return toast(errText(error), 'bad'); toast('Public holiday removed, and its leave with it'); route(true);
    });
  }));
}
function holidayForm(D, h = null) {
  const t = todayISO(), on = h ? new Set(D.leave.filter(l => l.holiday_id === h.id).map(l => l.staff_id)) : new Set(D.staff.map(p => p.id));
  const names = ['Eid ul Fitr', 'Eid ul Adha', 'Ashura (9–10 Muharram)', '12 Rabi ul Awal', 'Kashmir Day', 'Pakistan Day', 'Labour Day', 'Independence Day', 'Iqbal Day', 'Quaid Day', 'Christmas'];
  const body = openModal({ title: h ? 'Edit public holiday' : 'Public holiday', onClose: () => route(true), body: `
    <form id="hol-form" class="form" novalidate>
      <label>Name<input name="name" maxlength="80" value="${esc(h?.name || '')}" placeholder="e.g. Eid ul Fitr" list="hol-names" required></label>
      <datalist id="hol-names">${names.map(n => `<option value="${n}">`).join('')}</datalist>
      <div class="grid2"><label>From<input type="date" name="from" value="${h?.from_date || t}"></label><label>To<input type="date" name="to" value="${h?.to_date || t}"></label></div>
      <div><span class="lbl">When is the gym closed?</span>
        <div class="chips">${Object.entries(HOL_CLOSED).map(([k, l]) => `<label class="chip"><input type="radio" name="closed" value="${k}" ${(h?.closed || 'full') === k ? 'checked' : ''}>${l}</label>`).join('')}</div></div>
      <div id="hol-part" ${h?.closed === 'half' ? '' : 'hidden'}><span class="lbl">Which half?</span>
        <div class="chips">${[['morning', 'Morning'], ['evening', 'Evening']].map(([k, l]) => `<label class="chip"><input type="radio" name="part" value="${k}" ${(h?.part || 'morning') === k ? 'checked' : ''}>${l}</label>`).join('')}</div></div>
      <div><div class="hol-staff-h"><span class="lbl">Staff who are off <span class="muted small" id="hol-n"></span></span>
        <span class="chips tight"><button type="button" class="chip" data-holpick="all">All</button><button type="button" class="chip" data-holpick="gents">Gents</button><button type="button" class="chip" data-holpick="ladies">Ladies</button><button type="button" class="chip" data-holpick="none">None</button></span></div>
        <div class="hol-staff">${D.staff.map(p => `<label class="check"><input type="checkbox" name="staff" value="${p.id}" data-sec="${p.section || ''}" ${on.has(p.id) ? 'checked' : ''}> ${esc(p.full_name)} <span class="muted small">${ROLE_OF(p.role)}${p.section ? ' · ' + SECTION_LABEL[p.section] : ''}</span></label>`).join('')}</div>
        <p class="muted small">Only the staff ticked get the day off. For a half day or one section's time, tick the staff whose shift falls in the closed time.</p></div>
      <label class="check"><input type="checkbox" name="paid" ${h && !h.paid ? '' : 'checked'}> Paid (no salary cut)</label>
      <label>Note <span class="muted small">(optional)</span><input name="note" maxlength="120" value="${esc(h?.note || '')}" placeholder="e.g. Gym opens 6 pm"></label>
      <p class="error" id="hol-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="hol-go">${h ? 'Save' : 'Add holiday'}</button></div>
    </form>` });
  const f = body.querySelector('#hol-form'), boxes = () => [...f.querySelectorAll('[name=staff]')];
  const count = () => { body.querySelector('#hol-n').textContent = `(${boxes().filter(b => b.checked).length} of ${boxes().length})`; };
  const pick = k => boxes().forEach(b => { b.checked = k === 'all' || (k !== 'none' && b.dataset.sec === k); });
  count(); f.addEventListener('change', count);
  body.querySelectorAll('[data-holpick]').forEach(c => c.addEventListener('click', () => { pick(c.dataset.holpick); count(); }));
  f.querySelectorAll('[name=closed]').forEach(r => r.addEventListener('change', () => {
    body.querySelector('#hol-part').hidden = r.value !== 'half';
    if (!h) { pick(r.value === 'gents' || r.value === 'ladies' ? r.value : 'all'); count(); }   // a good first guess; change as needed
  }));
  f.from.addEventListener('change', () => { if (f.to.value < f.from.value) f.to.value = f.from.value; });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#hol-err'), bad = m => { err.textContent = m; err.hidden = false; };
    const staff = boxes().filter(b => b.checked).map(b => b.value), closed = f.querySelector('[name=closed]:checked').value;
    if (!f.name.value.trim()) return bad('Write the name of the holiday.');
    if (!f.from.value || !f.to.value || f.to.value < f.from.value) return bad('Choose the dates.');
    if (!staff.length) return bad('Tick the staff who are off.');
    await busy(body.querySelector('#hol-go'), 'Saving…', async () => {
      const { error } = await sb.rpc('holiday_save', { p_id: h?.id || null, p_name: f.name.value.trim(), p_from: f.from.value, p_to: f.to.value, p_closed: closed,
        p_part: closed === 'half' ? f.querySelector('[name=part]:checked')?.value || null : null, p_paid: f.paid.checked, p_note: f.note.value.trim() || null, p_staff: staff });
      if (error) return bad(isSetupErr(error) ? 'Run 080_public_holidays.sql in Supabase first.' : errText(error));
      toast(`${f.name.value.trim()} saved · ${staff.length} staff off${h ? '' : ' and told'}`, 'good'); closeModal();
    });
  });
}

// Staff request leave; owner/manager can put someone on leave (approved straight away, e.g. urgent leave today)
function leaveForm(forStaff, opts = {}) {
  const boss = !!forStaff, t = todayISO(), tm = addDaysISO(t, 1);
  const first = boss ? t : tm;
  const one = boss && forStaff.length === 1 ? forStaff[0] : null;
  const body = openModal({ title: boss ? (opts.urgent ? `Urgent leave${one ? ' · ' + esc(one.full_name) : ''}` : 'Put on leave') : 'Request leave', onClose: () => route(true), body: `
    <form id="lv-form" class="form" novalidate>
      ${boss ? (one ? `<input type="hidden" name="who" value="${one.id}">` : `<label>Staff member<select name="who">${forStaff.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></label>`) : ''}
      ${boss ? `<div class="chips lv-quick">${[['t', 'Today'], ['t2', 'Today & tomorrow'], ['tm', 'Tomorrow'], ['w', 'This week']].map(([k, l]) => `<button type="button" class="chip ${k === 't' ? 'on' : ''}" data-lq="${k}">${l}</button>`).join('')}</div>` : ''}
      <div class="grid2">
        <label>From<input type="date" name="from" value="${first}" ${boss ? '' : `min="${t}"`}></label>
        <label>To<input type="date" name="to" value="${first}"></label>
      </div>
      <label>Reason<input name="why" placeholder="e.g. family emergency, unwell" value="${opts.urgent ? 'Urgent leave' : ''}"></label>
      ${boss ? `<div class="chips lv-why">${['Urgent leave', 'Unwell', 'Family emergency', 'Wedding / event'].map(r => `<button type="button" class="chip" data-lw="${r}">${r}</button>`).join('')}</div>
        <label class="check"><input type="checkbox" name="paid" checked> Paid leave (no salary cut)</label>
        <p class="muted small">Approved straight away. They won't be marked absent or late on these days, and no "not checked in" alert is sent.</p>`
        : '<p class="muted small">The administrator or manager will approve or decline it. You\'ll see the answer here.</p>'}
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="lv-go">${boss ? 'Put on leave' : 'Send request'}</button></div>
    </form>` });
  const form = body.querySelector('#lv-form');
  const chipsOff = () => body.querySelectorAll('[data-lq]').forEach(c => c.classList.remove('on'));
  form.from.addEventListener('change', () => { chipsOff(); if (form.to.value < form.from.value) form.to.value = form.from.value; });
  form.to.addEventListener('change', chipsOff);
  body.querySelectorAll('[data-lq]').forEach(c => c.addEventListener('click', () => {
    const k = c.dataset.lq, sat = addDaysISO(t, (6 - dowOf(t) + 7) % 7);
    const [f, to] = { t: [t, t], t2: [t, tm], tm: [tm, tm], w: [t, sat] }[k];
    form.from.value = f; form.to.value = to; chipsOff(); c.classList.add('on');
  }));
  body.querySelectorAll('[data-lw]').forEach(c => c.addEventListener('click', () => { form.why.value = c.dataset.lw; }));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const from = form.from.value, to = form.to.value;
    if (!from || !to) return toast('Pick the dates', 'bad');
    if (to < from) return toast('The last day can’t be before the first', 'bad');
    if (!boss && from < t) return toast('Leave can only be requested from today onwards', 'bad');
    const row = { staff_id: boss ? form.who.value : ME.user.id, from_date: from, to_date: to, reason: form.why.value.trim() || null };
    if (boss) { row.status = 'approved'; row.paid = form.paid.checked; }
    await busy(body.querySelector('#lv-go'), 'Saving…', async () => {
      const { error } = await sb.from('staff_leave').insert(row);
      if (error) return toast(errText(error), 'bad');
      const who = boss ? (forStaff.find(p => p.id === row.staff_id)?.full_name || 'Staff') : '';
      toast(boss ? `${who} is on leave ${from === to ? (from === t ? 'today' : fmtDay(from)) : `${fmtDay(from)} – ${fmtDay(to)}`}` : 'Leave request sent', 'good'); closeModal();
    });
  });
}

// ---------- Attendance & pay ----------
function teamPay(body, D) {
  const owner = ME.role === 'owner', ym = TEAM.month, t = todayISO();
  const rows = D.staff.map(p => ({ p, m: monthSummary(p.id, ym, D) }));
  const tot = rows.reduce((s, r) => s + (r.m.pay?.net || 0), 0);
  body.innerHTML = `
    <div class="panel">
      <div class="panel-head"><label class="inline-month">Month <input type="month" id="tp-month" value="${ym}" max="${t.slice(0, 7)}"></label>
        <button class="btn btn-ghost sm" id="tp-print">Print month sheet</button></div>
      <div class="scroll"><table class="table pay-table"><thead><tr><th>Staff</th><th class="num">Rostered</th><th class="num">Present</th><th class="num">Late</th><th class="num">Absent</th><th class="num">Leave</th>
        ${owner ? '<th class="num">Salary</th><th class="num">Cut</th><th class="num">Pay</th>' : ''}</tr></thead>
        <tbody>${rows.map(({ p, m }) => `<tr>
          <td><button class="linkish" data-tpday="${p.id}"><strong>${esc(p.full_name)}</strong></button><br><span class="muted small">${ROLE_OF(p.role)}</span></td>
          <td class="num">${m.rostered}</td><td class="num">${m.present + m.late}${m.extra ? ` <span class="muted small">+${m.extra}</span>` : ''}</td>
          <td class="num">${m.late}</td><td class="num">${m.absent ? `<b class="due">${m.absent}</b>` : 0}</td>
          <td class="num">${m.leave + m.unpaid}${m.unpaid ? ` <span class="muted small">(${m.unpaid} unpaid)</span>` : ''}</td>
          ${owner ? `<td class="num nowrap">${m.pay ? money(m.pay.salary) : ''} <button class="btn btn-ghost sm" data-sal="${p.id}">${m.pay ? 'Change' : 'Set salary'}</button></td>
          <td class="num nowrap">${m.pay?.cut ? `<span class="due">− ${money(m.pay.cut)}</span><br><span class="muted small">${m.pay.cutDays} day${m.pay.cutDays === 1 ? '' : 's'}</span>` : m.pay ? '–' : ''}</td>
          <td class="num nowrap">${m.pay ? `<strong>${money(m.pay.net)}</strong>` : ''}</td>` : ''}</tr>`).join('')}</tbody>
        ${owner && tot ? `<tfoot><tr><td colspan="8"><strong>Total pay for ${monthLabel(ym)}</strong></td><td class="num"><strong>${money(tot)}</strong></td></tr></tfoot>` : ''}</table></div>
    </div>
    <div class="panel">
      <h2>How ${owner ? 'pay is' : 'attendance is'} worked out</h2>
      <p class="muted small">${owner ? 'Pay for one day = monthly salary ÷ rostered days in the month. Each absent day and each day of unpaid leave is cut. ' : ''}
        Late means checking in more than <b>${D.rules.late_grace_min} min</b> after the shift starts${owner ? `; ${D.rules.lates_per_cut ? `every <b>${D.rules.lates_per_cut}</b> late days cut one day's pay` : 'late days are not cut'}` : ''}.
        ${ym === t.slice(0, 7) ? 'This month is counted up to today.' : ''}${D.rules.track_from ? ` Days before ${fmtDay(D.rules.track_from)} aren't counted as absent.` : ''}</p>
      ${owner ? `<form id="ru-form" class="form"><div class="grid3">
        <label>Count attendance from<input type="date" name="from" value="${D.rules.track_from || ''}"></label>
        <label>Late after (minutes)<input type="number" name="grace" min="0" max="240" value="${D.rules.late_grace_min}"></label>
        <label>Late days that cut one day's pay<input type="number" name="cut" min="0" max="31" value="${D.rules.lates_per_cut}"></label></div>
        <p class="muted small">0 late days = never cut for lateness. Only you can see salaries.</p>
        <div class="btn-row end"><button class="btn btn-ghost sm" id="ru-save">Save rules</button></div></form>` : ''}
    </div>
    <div class="print-sheet">${paySheetHTML(rows, ym, D, owner, tot)}</div>`;
  body.querySelector('#tp-month').addEventListener('change', e => { if (e.target.value) { TEAM.month = e.target.value; route(true); } });
  body.querySelectorAll('[data-tpday]').forEach(b => b.addEventListener('click', () => { const r = rows.find(x => x.p.id === b.dataset.tpday); monthDetail(r.p, r.m, D); }));
  body.querySelectorAll('[data-sal]').forEach(b => b.addEventListener('click', () => salaryForm(D.staff.find(p => p.id === b.dataset.sal), D)));
  body.querySelector('#tp-print').addEventListener('click', () => window.print());
  body.querySelector('#ru-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target.elements, g = parseInt(f.grace.value, 10), c = parseInt(f.cut.value, 10);
    if (!(g >= 0 && g <= 240) || !(c >= 0 && c <= 31)) return toast('Check the numbers', 'bad');
    const upd = { late_grace_min: g, lates_per_cut: c }; if (f.from.value) upd.track_from = f.from.value;
    await busy(body.querySelector('#ru-save'), 'Saving…', async () => {
      const { error } = await sb.from('staff_rules').update(upd).eq('gym_id', ME.gym.id);
      if (error) return toast(errText(error), 'bad');
      toast('Rules saved', 'good'); route(true);
    });
  });
}
function paySheetHTML(rows, ym, D, owner, tot) {
  return `<h2>${esc(ME.gym?.name || 'Giants Gym')}: staff attendance${owner ? ' and pay' : ''}</h2>
    <p>${monthLabel(ym)}${ym === todayISO().slice(0, 7) ? ` (up to ${fmtDay(todayISO())})` : ''}</p>
    <table><tr><th>Staff</th><th>Rostered</th><th>Present</th><th>Late</th><th>Absent</th><th>Leave</th>${owner ? '<th>Salary</th><th>Cut</th><th>Pay</th>' : ''}</tr>
    ${rows.map(({ p, m }) => `<tr><td>${esc(p.full_name)}</td><td>${m.rostered}</td><td>${m.present + m.late}</td><td>${m.late}</td><td>${m.absent}</td><td>${m.leave + m.unpaid}${m.unpaid ? ` (${m.unpaid} unpaid)` : ''}</td>
      ${owner ? `<td>${m.pay ? money(m.pay.salary) : '–'}</td><td>${m.pay?.cut ? money(m.pay.cut) : '–'}</td><td><b>${m.pay ? money(m.pay.net) : '–'}</b></td>` : ''}</tr>`).join('')}
    ${owner && tot ? `<tr><td colspan="8"><b>Total</b></td><td><b>${money(tot)}</b></td></tr>` : ''}</table>
    <p class="small">Late = check-in more than ${D.rules.late_grace_min} min after shift start.${owner ? ` ${D.rules.lates_per_cut ? `Every ${D.rules.lates_per_cut} late days cut one day's pay. ` : ''}Absent days and unpaid leave are cut at salary ÷ rostered days.` : ''}</p>`;
}
function monthDetail(p, m, D) {
  const t = todayISO();
  const body = openModal({ title: `${esc(p.full_name)} · ${monthLabel(TEAM.month)}`, wide: true, onClose: () => route(true), body: `
    <div class="scroll"><table class="table"><thead><tr><th>Day</th><th>Shift</th><th>In</th><th>Out</th><th></th></tr></thead><tbody>${m.days.filter(d => d.iso <= t && d.s !== 'off').map(d => `<tr>
      <td class="nowrap">${WEEKDAYS[dowOf(d.iso)]} ${d.iso.slice(8)}</td><td class="nowrap">${d.sh ? `${hm(d.sh.start)} – ${hm(d.sh.end)}` : '–'}</td>
      <td class="nowrap">${d.a?.check_in ? clock(d.a.check_in) + (d.late ? ` <span class="due">+${d.late} min</span>` : '') : '–'}</td><td class="nowrap">${d.a?.check_out ? clock(d.a.check_out) : '–'}</td>
      <td><span class="row-end">${dayPill(d.s)}<button class="btn btn-ghost sm" data-mday="${d.iso}">Edit</button></span></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing yet.</td></tr>'}</tbody></table></div>
    <p class="muted">Hours worked: ${durText(m.worked)}.</p>` });
  body.querySelectorAll('[data-mday]').forEach(b => b.addEventListener('click', () => markAttendance(p, b.dataset.mday, D)));
}
function salaryForm(p, D) {
  const cur = D.pay?.find(x => x.staff_id === p.id);
  const body = openModal({ title: `Salary · ${esc(p.full_name)}`, onClose: () => route(true), body: `
    <form id="sl-form" class="form" novalidate>
      <label>Monthly salary (${GG_CONFIG.CURRENCY})<input name="amt" type="number" min="0" step="100" inputmode="numeric" value="${cur ? Number(cur.monthly_salary) : ''}"></label>
      <p class="muted small">Only you can see salaries.</p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="sl-save">Save</button></div>
    </form>` });
  body.querySelector('#sl-form').addEventListener('submit', async e => {
    e.preventDefault();
    const v = Number(e.target.amt.value);
    if (e.target.amt.value === '' || !(v >= 0)) return toast('Enter the monthly salary', 'bad');
    await busy(body.querySelector('#sl-save'), 'Saving…', async () => {
      const { error } = await sb.from('staff_pay').upsert({ staff_id: p.id, monthly_salary: v, updated_at: new Date().toISOString() }, { onConflict: 'staff_id' });
      if (error) return toast(errText(error), 'bad');
      toast('Salary saved', 'good'); closeModal();
    });
  });
}

// ---------- Attendance QR (printed, on the wall) ----------
const attQRText = code => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}app.html#att-${code}`;
const qrImg = (text, cls = '') => window.GymQR ? `<img class="${cls}" alt="Attendance QR code" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(GymQR.svg(text, 'L'))}">` : '';

async function teamQR(body) {
  const { data, error } = await sb.from('staff_qr').select('*').maybeSingle();
  if (error || !data) { body.innerHTML = error && isMissing(error) ? SETUP_MSG : `<p class="error">${esc(error ? errText(error) : 'No attendance code yet. Run 006_staff_management.sql in Supabase.')}</p>`; return; }
  body.innerHTML = `
    <div class="panel qr-box">
      ${qrImg(attQRText(data.code), 'att-qr')}
      <div>
        <h2>Staff attendance QR</h2>
        <p>Print this and put it up at the front desk. Staff scan it with their phone when they arrive and again when they leave.
          Their phone must be signed in to the app, so each scan is recorded against the right person, with the time from the server.</p>
        <p class="muted small">Made ${fmtDay(String(data.made_at).slice(0, 10))}. If a photo of the code gets passed around, make a new one: the old print stops working straight away.</p>
        <div class="btn-row wrap"><button class="btn btn-primary" id="qr-print">Print attendance QR</button><button class="btn btn-ghost" id="qr-new">Make a new code</button></div>
        <p class="muted small">Later, a fingerprint or face machine can send its punches here too.</p>
      </div>
    </div>
    <div class="print-sheet qr-sheet">
      <img src="assets/giants-gym-logo.jpg" alt="" class="qs-logo">
      <h1>Staff attendance</h1><p class="qs-sub">Scan when you arrive and when you leave</p>
      ${qrImg(attQRText(data.code), 'qs-qr')}
      <p>Open the camera on your phone and point it at the code.<br>Your phone must be signed in to the ${esc(ME.gym?.name || 'Giants Gym')} app.</p>
    </div>`;
  body.querySelector('#qr-print').addEventListener('click', () => window.print());
  body.querySelector('#qr-new').addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (!confirmInline(btn, 'Tap again: old print stops working')) return;
    await busy(btn, 'Making…', async () => {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
      const { error } = await sb.from('staff_qr').update({ code, made_at: new Date().toISOString() }).eq('gym_id', ME.gym.id);
      if (error) return toast(errText(error), 'bad');
      toast('New code made. Print it and replace the old one.', 'good'); route(true);
    });
  });
}

// =====================================================================
// My work (receptionists, trainers; managers see it as a tab)
// =====================================================================
VIEWS.mywork = { title: 'My work', render: el => renderMine(el) };

async function renderMine(el) {
  const t = todayISO(), ym = t.slice(0, 7);
  TEAM.myCal = TEAM.myCal || ym;
  const from = [ym + '-01', addDaysISO(t, -40), TEAM.myCal + '-01'].sort()[0], to = addDaysISO(t, 13);
  let D, duty;
  try { [D, duty] = await Promise.all([loadTeamSelf(from, to), sb.rpc('staff_on_duty')]); }
  catch (e) { el.innerHTML = isMissing(e) ? SETUP_MSG : `<p class="error">${esc(errText(e))}</p>`; return; }
  const me = ME.user.id, d = dayStatus(me, t, D), m = monthSummary(me, ym, D);
  const todayLine = !d.a?.check_in ? (d.lv ? "You're on leave today." : d.sh ? `Not checked in yet. Your shift is <b>${hm(d.sh.start)} – ${hm(d.sh.end)}</b>.` : "You're off today.")
    : `Checked in <b>${clock(d.a.check_in)}</b>${d.sh ? (d.late ? ` · <span class="due">${d.late} min late</span>` : ' · on time') : ''}${d.a.check_out ? ` · checked out <b>${clock(d.a.check_out)}</b> (${durText(d.worked)})` : ''}`;
  const week = Array.from({ length: 14 }, (_, i) => addDaysISO(t, i)).map(iso => ({ iso, sh: shiftOn(me, iso, D), lv: leaveOn(me, iso, D) }));
  const mine = D.leave.filter(l => l.staff_id === me);
  const LV = { pending: ['pill-yellow', 'Waiting for approval'], approved: ['pill-green', 'Approved'], declined: ['pill-red', 'Declined'], cancelled: ['', 'Withdrawn'] };
  el.innerHTML = `
    <div class="grid-2 mine-grid">
      <div id="mine-att"><section class="panel today-card"><h2>Today</h2><p class="big-line">${todayLine}</p></section></div>
      <section class="panel"><h2>On duty today</h2>
        ${duty.error ? '<p class="muted">Not available.</p>' : (duty.data || []).length ? `<ul class="hist">${duty.data.map(x => `<li>
          <span><strong>${esc(x.full_name)}</strong><br><span class="muted small">${ROLE_OF(x.role)} · ${shiftText(x.start_time, x.end_time)}</span></span>
          ${x.on_leave ? '<span class="pill pill-blue">On leave</span>' : x.checked_in ? '<span class="pill pill-green">In</span>' : ''}</li>`).join('')}</ul>` : '<p class="muted">No one is rostered today.</p>'}
      </section>
      <section class="panel"><h2>My roster</h2><p class="muted small">Next two weeks</p>
        <ul class="hist">${week.map(w => `<li><strong>${shortDay(w.iso)}</strong>
          <span>${w.lv && w.sh ? '<span class="pill pill-blue">Leave</span>' : w.sh ? `${shiftText(w.sh.start, w.sh.end)}${w.sh.changed ? ' <span class="pill pill-yellow">changed</span>' : ''}` : '<span class="muted">Off</span>'}</span></li>`).join('')}</ul>
      </section>
      <section class="panel hr-cal-panel">
        <div class="panel-head"><h2>My calendar</h2>
          <span class="hr-cal-nav"><button class="icon-btn sm" id="mc-prev" aria-label="Previous month">‹</button><b>${new Date(TEAM.myCal + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</b>
            <button class="icon-btn sm" id="mc-next" aria-label="Next month" ${TEAM.myCal >= ym ? 'disabled' : ''}>›</button></span></div>
        ${typeof hrCalendar === 'function' ? hrCalendar(me, TEAM.myCal, D, null, true) : ''}
      </section>
      <section class="panel"><h2>My attendance · ${monthLabel(ym)}</h2>
        <div class="stats mini">${[['Present', m.present + m.late], ['Late', m.late], ['Absent', m.absent], ['Leave', m.leave + m.unpaid]].map(([k, v]) => statCard(k, v)).join('')}</div>
        <ul class="hist">${m.days.filter(x => x.iso <= t && !['off', 'future', 'leaveoff', 'untracked'].includes(x.s)).reverse().slice(0, 31).map(x => `<li>
          <span><strong>${shortDay(x.iso)}</strong><br><span class="muted small">${x.a?.check_in ? `in ${clock(x.a.check_in)}${x.a.check_out ? `, out ${clock(x.a.check_out)}` : ''}${x.late ? ` · ${x.late} min late` : ''}` : x.sh ? `shift ${hm(x.sh.start)} – ${hm(x.sh.end)}` : ''}</span></span>
          ${dayPill(x.s)}</li>`).join('') || '<li class="muted">Nothing yet this month.</li>'}</ul>
        <p class="muted small">Late means arriving more than ${D.rules.late_grace_min} minutes after your shift starts.</p>
      </section>
      <section class="panel full"><div class="panel-head"><h2>My leave</h2><button class="btn btn-primary sm" id="ask-leave">Request leave</button></div>
        ${mine.length ? `<ul class="hist">${mine.map(l => `<li>
          <span><strong>${fmtDay(l.from_date)}${l.to_date !== l.from_date ? ' – ' + fmtDay(l.to_date) : ''}</strong><br>
          <span class="muted small">${leaveDays(l)} day${leaveDays(l) === 1 ? '' : 's'}${l.reason ? ' · ' + esc(l.reason) : ''}${l.status === 'approved' ? (l.paid ? ' · paid' : ' · unpaid') : ''}${l.decision_note ? ' · note: ' + esc(l.decision_note) : ''}</span></span>
          <span class="row-end"><span class="pill ${LV[l.status][0]}">${LV[l.status][1]}</span>${l.status === 'pending' ? `<button class="btn btn-ghost sm" data-lvwd="${l.id}">Withdraw</button>` : ''}</span></li>`).join('')}</ul>`
          : '<p class="muted">No leave requested yet.</p>'}
      </section>
    </div>`;
  animateCounts(el);
  myAttendanceCard(el.querySelector('#mine-att'));
  const myCal = n => { const x = new Date(TEAM.myCal + '-01T00:00:00'); x.setMonth(x.getMonth() + n); TEAM.myCal = x.toLocaleDateString('en-CA').slice(0, 7); route(true); };
  el.querySelector('#mc-prev')?.addEventListener('click', () => myCal(-1));
  el.querySelector('#mc-next')?.addEventListener('click', () => myCal(1));
  el.querySelectorAll('[data-calview]').forEach(b => b.addEventListener('click', () => toast(b.dataset.tip)));
  el.querySelector('#ask-leave').addEventListener('click', () => leaveForm(null));
  el.querySelectorAll('[data-lvwd]').forEach(b => b.addEventListener('click', () => busy(b, '…', async () => {
    const { error } = await sb.from('staff_leave').update({ status: 'cancelled' }).eq('id', b.dataset.lvwd);
    if (error) return toast(errText(error), 'bad');
    toast('Leave request withdrawn'); route(true);
  })));
}
async function loadTeamSelf(from, to) {
  const self = { id: ME.user.id, full_name: ME.name, role: ME.role, section: ME.section, active: true };
  const [sh, ch, at, lv, ru] = await Promise.all([
    sb.from('staff_shifts').select('*').eq('staff_id', self.id),
    sb.from('staff_roster_changes').select('*').eq('staff_id', self.id).gte('on_date', from).lte('on_date', to),
    sb.from('staff_attendance').select('*').eq('staff_id', self.id).gte('work_date', from).lte('work_date', to),
    sb.from('staff_leave').select('*').eq('staff_id', self.id).order('from_date', { ascending: false }).limit(100),
    sb.from('staff_rules').select('*').maybeSingle(),
  ]);
  const err = [sh, ch, at, lv, ru].find(x => x.error)?.error;
  if (err) throw err;
  return { staff: [self], everyone: [self], shifts: sh.data || [], changes: ch.data || [], att: at.data || [], leave: lv.data || [],
    rules: ru.data || { late_grace_min: 15, lates_per_cut: 3, track_from: null }, pay: null };
}

// ---------- Scanning the attendance QR in the app ----------
const attFromScan = raw => (String(raw || '').match(/#att-([a-f0-9]{8,64})/i) || [])[1] || null;
async function openScanner() {
  const body = openModal({ title: 'Scan attendance QR', body: `
    <video id="scan-video" playsinline muted class="scan-video"></video>
    <p class="muted" id="scan-status">Starting camera…</p>
    <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Close</button></div>`,
    onClose: () => stop() });
  let stream = null, timer = null, done = false;
  const stop = () => { done = true; clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); };
  const status = t => { const s = body.querySelector('#scan-status'); if (s) s.textContent = t; };
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); }
  catch (e) { status('The camera isn’t available. Allow camera access, or open your phone’s camera app and point it at the code.'); return; }
  if (done) { stop(); return; }
  const video = body.querySelector('#scan-video'); video.srcObject = stream; await video.play().catch(() => {});
  let detect = null;
  try {
    if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
      const bd = new BarcodeDetector({ formats: ['qr_code'] });
      detect = async () => (await bd.detect(video))[0]?.rawValue || null;
    }
  } catch (_) {}
  if (!detect) {
    try { if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); } catch (_) {}
    if (window.jsQR) {
      const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
      detect = async () => {
        if (!video.videoWidth) return null;
        const sc = Math.min(1, 640 / video.videoWidth);
        cv.width = Math.round(video.videoWidth * sc); cv.height = Math.round(video.videoHeight * sc);
        ctx.drawImage(video, 0, 0, cv.width, cv.height);
        const img = ctx.getImageData(0, 0, cv.width, cv.height);
        return window.jsQR(img.data, img.width, img.height)?.data || null;
      };
    }
  }
  if (!detect) { status('This browser can’t read QR codes. Open your phone’s camera app and point it at the code instead.'); return; }
  status('Point the camera at the gym’s attendance QR code.');
  let scanning = false;
  timer = setInterval(async () => {
    if (scanning || done) return; scanning = true;
    try {
      const text = await detect();
      const code = attFromScan(text);
      if (text && !code) status('That isn’t the attendance QR code.');
      if (code && !done) { stop(); await staffPunch(code); }
    } catch (_) {}
    scanning = false;
  }, 250);
}

async function staffPunch(code) {
  const { data, error } = await sb.rpc('staff_punch', { p_code: code });
  if (error) {
    const msg = isMissing(error) ? 'Attendance needs the one-time setup (006_staff_management.sql).' : errText(error);
    if ($('modal')) setModal('Attendance', `<p class="error">${esc(msg)}</p><div class="btn-row end"><button class="btn btn-primary" data-close>OK</button></div>`);
    else openModal({ title: 'Attendance', body: `<p class="error">${esc(msg)}</p><div class="btn-row end"><button class="btn btn-primary" data-close>OK</button></div>` });
    return;
  }
  const r = data?.[0]; if (!r) return;
  let sh = null, grace = 15;
  let late = null;
  try {
    // today's shift, or last night's overnight shift (after midnight): whichever started nearest the check-in
    const t = todayISO(), y = addDaysISO(t, -1), D = await loadTeamSelf(y, t);
    grace = D.rules.late_grace_min;
    const cands = [[t, shiftOn(ME.user.id, t, D)], [y, shiftOn(ME.user.id, y, D)]].filter(([iso, x]) => x && (iso === t || overnight(x.start, x.end)));
    const best = cands.map(([iso, x]) => ({ x, gap: (new Date(r.checked_in) - shiftAt(iso, x.start)) / 60000 })).sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap))[0];
    if (best) { sh = best.x; late = Math.round(best.gap); }
  } catch (_) {}
  const msg = {
    in: `Checked in at <b>${clock(r.at)}</b>.${sh ? late > grace ? ` Your shift started at ${hm(sh.start)}: <b class="due">${late} minutes late</b>.` : ` Your shift starts at ${hm(sh.start)}: on time.` : ''}`,
    already_in: `You checked in at <b>${clock(r.checked_in)}</b> just now. Scan again when you leave to check out.`,
    out: `Checked out at <b>${clock(r.at)}</b>. You worked <b>${durText((new Date(r.at) - new Date(r.checked_in)) / 60000)}</b>${new Date(r.checked_in).toDateString() === new Date().toDateString() ? ' today' : ' on this duty'}.`,
    done: `You already checked out today at <b>${clock(r.at)}</b>. If that’s wrong, ask the administrator or manager to correct it.`,
  }[r.action];
  const title = `${r.action === 'out' ? 'Goodbye' : r.action === 'in' ? 'Welcome' : 'Attendance'}, ${esc((ME.name || '').split(' ')[0])}`;
  const html = `<p class="att-msg ${r.action}">${msg}</p><div class="btn-row end"><button class="btn btn-primary" data-close>OK</button></div>`;
  if ($('modal')) setModal(title, html); else openModal({ title, body: html, onClose: () => route(true) });
  if ($('modal')) $('modal')._onClose = () => route(true);
}

// =====================================================================
// "My attendance" card for staff: punch on the fingerprint machine; shows the times once marked.
// Used on the dashboard, My work and the section-closed screen. Refreshes every minute
// (punches reach the app about 2 minutes after the machine).
// =====================================================================
const FP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 11c0 3.5-.6 6.6-1.8 9.2"/><path d="M8.5 7.6A5 5 0 0 1 17 11c0 1.6-.1 3.1-.4 4.6"/><path d="M5.6 9A7.5 7.5 0 0 1 19.4 11c0 1.1 0 2.2-.1 3.2"/><path d="M8 11a4 4 0 0 1 8 0c0 2.8-.3 5.4-1 7.7"/><path d="M4.2 14.5c.2-1.1.3-2.3.3-3.5"/><path d="M7.5 19.5c.7-1.8 1.1-3.8 1.3-5.9"/></svg>';

async function myAttendanceCard(holder, opts = {}) {
  if (!holder || !ME.user?.id || ME.role === 'owner') return;
  clearInterval(holder._attTimer);
  const draw = async () => {
    if (!holder.isConnected) { clearInterval(holder._attTimer); return; }
    const t = todayISO(), y = addDaysISO(t, -1), me = ME.user.id;
    let D, machine = false;
    try {
      const [d0, bio] = await Promise.all([loadTeamSelf(y, t), sb.rpc('bio_fp_status').then(r => r, () => ({}))]);
      D = d0; machine = !!bio?.data?.connected;
    } catch (_) { return; }
    // the duty to show: last night's overnight shift while it is still running / open, otherwise today's
    const yd = dayStatus(me, y, D), td = dayStatus(me, t, D);
    const nightOpen = yd.sh && overnight(yd.sh.start, yd.sh.end) &&
      (Date.now() < shiftAt(y, yd.sh.end, true) || (yd.a?.check_in && !yd.a.check_out && Date.now() - new Date(yd.a.check_in) < 20 * 3600e3));
    const d = nightOpen && !td.a?.check_in ? yd : td;
    const a = d.a, sh = d.sh;
    const src = a?.source === 'device' ? 'fingerprint' : a?.source === 'qr' ? 'QR' : a?.source === 'manual' ? 'marked by the manager' : '';
    const shiftLine = sh ? `Your shift: <b>${shiftText(sh.start, sh.end)}</b>` : '';
    let main, hint, state;
    if (a?.check_in) {
      state = a.check_out ? 'done' : 'in';
      main = `Checked in at <b>${clock(a.check_in)}</b>${sh ? (d.late ? ` · <span class="due">${d.late} min late</span>` : ' · <span class="ok-text">on time</span>') : ''}`
        + (a.check_out ? `<br>Checked out at <b>${clock(a.check_out)}</b> · ${durText(d.worked)}` : '');
      hint = a.check_out ? `Done for ${d.iso === t ? 'today' : 'this duty'}.${src ? ` Marked by ${src}.` : ''}`
        : `${machine ? 'Put your finger on the machine again when you leave to check out.' : 'Scan again when you leave to check out.'}${src ? ` Marked by ${src}.` : ''}`;
    } else {
      state = 'todo';
      main = d.lv && sh ? "You're on leave today." : sh ? 'Not marked yet' : "You're off today.";
      hint = machine ? 'Mark your attendance on the <b>fingerprint machine</b> at reception when you arrive and when you leave. It shows here within about 2 minutes.'
        : 'Scan the gym’s attendance QR code when you arrive and again when you leave.';
    }
    holder.innerHTML = `<section class="panel my-att ${state}">
      <div class="my-att-row"><span class="my-att-ic">${state === 'todo' ? FP_ICON : '✓'}</span>
        <div class="my-att-txt"><h2>My attendance${d.iso !== t ? ' <span class="muted small">(last night)</span>' : ''}</h2>
          <p class="big-line">${main}</p>${shiftLine ? `<p class="small">${shiftLine}</p>` : ''}<p class="muted small">${hint}</p></div></div>
      ${machine ? `<button class="link-btn small my-att-qr" type="button">Machine not working? Scan the attendance QR instead</button>`
        : '<button class="btn btn-primary my-att-qr" type="button">Scan attendance QR</button>'}
    </section>`;
    holder.querySelector('.my-att-qr')?.addEventListener('click', () => openScanner());
  };
  await draw();
  holder._attTimer = setInterval(() => { if (!holder.isConnected) return clearInterval(holder._attTimer); if (!$('modal')) draw(); }, opts.every || 60000);
}
