// Biometric machine (ZKTeco K50) — Settings → Biometric (038_biometric.sql).
// The gym laptop runs "Giants Gym Attendance Sync", which sends punches with a sync key made here.
const BIO_SETUP = 'Run <b>038_biometric.sql</b> in Supabase (SQL Editor), then reload the app.';
const bioAgo = t => {
  if (!t) return 'never';
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const bioTime = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// Same rule as the laptop program (sync.py machine_name): plain letters, 24 max, staff end with "Gym Staff"
function bioMachineName(n, staff) {
  n = String(n || '').replace(/[^\x20-\x7e]/g, '').split(/\s+/).filter(Boolean).join(' ');
  if (!staff) return n.slice(0, 24) || 'Member';
  const sfx = ' Gym Staff', room = 24 - sfx.length;
  if (n.length > room) {
    const w = n.split(' '), short = w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}` : n;
    n = short.length <= room ? short : (w[0] || '').slice(0, room);
  }
  return (n || 'Staff') + sfx;
}

// the result of the last Sync now, in plain words
function bioNowText(devs) {
  const d = devs.filter(x => x.sync_done).sort((a, b) => new Date(b.sync_done) - new Date(a.sync_done))[0];
  if (!d) return 'Tap <b>Sync now</b> to read the machine straight away instead of waiting for the next automatic sync.';
  const r = d.sync_result || {};
  if (r.ok === false) return `<span class="warn-text">Last Sync now ${bioAgo(d.sync_done)}: the ${d.is_backup ? 'gym phone' : 'laptop'} couldn’t read the machine (${esc(r.error || 'no reason given')}). Check the machine is on and its cable is in.</span>`;
  const bits = [`${r.new || 0} new punch${r.new === 1 ? '' : 'es'}`, r.users != null ? `${r.users} people on the machine` : '', r.records != null ? `${r.records} records stored on it` : ''].filter(Boolean);
  const ch = r.roster_changes || {}, L = { added: 'added', renamed: 'renamed', removed: 'removed', switched_off: 'switched off', switched_on: 'switched on', made_admin: 'made super admin', made_user: 'made normal user', fingers_off: 'fingerprints taken off (kept on the laptop)', fingers_back: 'fingerprints put back' };
  const chText = Object.entries(L).map(([k, l]) => (ch[k] || []).length ? `${ch[k].length} ${l}` : '').filter(Boolean).join(', ');
  return `Last Sync now ${bioAgo(d.sync_done)}${d.is_backup ? ', by the gym phone' : ''}: ${bits.join(' · ')}${chText ? ` · on the machine: ${chText}` : ''}${r.roster_error ? ` · <span class="warn-text">staff list not written: ${esc(r.roster_error)}</span>` : ''}.`;
}
// names behind the counts of the last Sync now ("Adnan (52)" as the laptop reports them)
function bioNowWho(devs) {
  const d = devs.filter(x => x.sync_done).sort((a, b) => new Date(b.sync_done) - new Date(a.sync_done))[0];
  const ch = d?.sync_result?.roster_changes || {};
  const L = { fingers_off: 'Fingerprint taken off', fingers_back: 'Fingerprint put back', switched_off: 'Switched off', switched_on: 'Switched on', added: 'Added', removed: 'Removed', renamed: 'Renamed' };
  const rows = Object.entries(L).filter(([k]) => (ch[k] || []).length);
  if (!rows.length) return '';
  return `<details class="bio-now-who"><summary>Who changed</summary>${rows.map(([k, l]) => `<p class="small"><b>${l} (${ch[k].length}):</b> ${ch[k].map(esc).join(', ')}</p>`).join('')}</details>`;
}
async function drawBioPanel(box) {
  box.innerHTML = '<div class="panel"><p class="muted">Loading…</p></div>';
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [dev, recent, unk, staff, mems] = await Promise.all([
    sb.from('bio_devices').select('*').order('created_at'),
    sb.from('bio_punches').select('*').order('punched_at', { ascending: false }).limit(12),
    sb.from('bio_punches').select('bio_id, punched_at').is('staff_id', null).is('member_id', null).gte('punched_at', since).order('punched_at', { ascending: false }).limit(500),
    sb.from('staff').select('*').eq('active', true).order('full_name'),
    sb.from('members').select('id, full_name, member_code, bio_id, section').eq('active', true).neq('registration_status', 'rejected').order('member_code').limit(5000).then(r => r, e => ({ error: e })),
  ]);
  if (dev.error) {
    box.innerHTML = `<div class="panel"><h2>Biometric machine</h2>${/bio_devices|schema cache|relation/i.test(dev.error.message) ? `<p class="hint">${BIO_SETUP}</p>` : `<p class="error">${esc(errText(dev.error))}</p>`}</div>`;
    return;
  }
  const people = (staff.data || []).filter(s => s.role !== 'phone' && (s.role !== 'owner' || ME.role === 'owner'));
  const nameOfStaff = id => people.find(s => s.id === id)?.full_name || 'Unknown';
  const devs = dev.data || [];
  let unknown = [...(unk.data || []).reduce((m, p) => m.set(p.bio_id, { n: (m.get(p.bio_id)?.n || 0) + 1, last: m.get(p.bio_id)?.last || p.punched_at }), new Map())];
  const unlinked = people.filter(s => s.bio_id == null);
  const backupOn = d => d.last_poll && Date.now() - new Date(d.last_poll) < 15 * 60000;
  const online = d => d.last_seen && Date.now() - new Date(d.last_seen) < 15 * 60000;
  // who is on the machine (reported by the laptop after each sync)
  const rep = devs.filter(d => Array.isArray(d.last_info?.users)).sort((a, b) => new Date(b.last_seen) - new Date(a.last_seen))[0];
  const onMachine = new Map((rep?.last_info.users || []).map(u => [u.id, u]));
  const linkedIds = new Set(people.map(s => s.bio_id).filter(v => v != null));
  const machineState = s => {
    if (s.bio_id == null) return '<span class="muted small">Needs a Machine ID</span>';
    if (!rep) return `<span class="muted small">${devs.length ? 'Waiting for the laptop' : 'No machine connected'}</span>`;
    const u = onMachine.get(s.bio_id);
    if (!u) return '<span class="muted small">Goes to the machine at the next sync</span>';
    if (u.fp == null) return '<span class="bio-ok">On machine</span>';
    return u.fp > 0 ? `<span class="bio-ok">✓ Fingerprint added${u.fp > 1 ? ` (${u.fp})` : ''}</span>` : '<span class="bio-need">Scan finger at the machine</span>';
  };
  // role on the machine: what you chose in the app, else what the machine reports
  const verNum = v => Number(String(v || '0').split('.').map((x, i) => i ? x.padStart(3, '0') : x).join('.')) || 0;
  const lapVer = rep?.last_info?.app_version, rolesOk = rep ? verNum(lapVer) >= verNum('1.5') : true;
  const machineAdmin = s => onMachine.get(s.bio_id)?.admin;
  const wantAdmin = s => s.bio_admin ?? machineAdmin(s) ?? false;
  const roleCell = s => {
    if (s.bio_id == null) return '<span class="muted">—</span>';
    const want = wantAdmin(s), have = machineAdmin(s);
    const pending = s.bio_admin != null && have !== undefined && have !== s.bio_admin;
    const ctl = ME.role === 'owner'
      ? `<select class="bio-role" data-bio-role="${s.id}" aria-label="Role on the machine for ${esc(s.full_name)}">
           <option value="user" ${!want ? 'selected' : ''}>Normal user</option><option value="admin" ${want ? 'selected' : ''}>Super admin</option></select>`
      : `<span class="${want ? 'bio-admin-tag' : ''}">${want ? 'Super admin' : 'Normal user'}</span>`;
    return ctl + (pending ? `<span class="muted small bio-role-wait">${rolesOk ? 'Changes at the next sync' : 'Needs the new laptop program (1.5)'}</span>` : '');
  };
  const needFp = people.filter(s => s.bio_id != null && onMachine.get(s.bio_id)?.fp === 0);
  const memOk = !mems.error && Array.isArray(mems.data);
  const memList = memOk ? mems.data : [];
  const memById = new Map(memList.filter(m => m.bio_id != null).map(m => [m.bio_id, m]));
  const memNoId = memList.filter(m => m.bio_id == null).length;
  // punches made before the person got their Machine ID: link them now (fills in check-ins) and drop them from the list
  const staffById = new Map(people.filter(s => s.bio_id != null).map(s => [s.bio_id, s]));
  const stale = unknown.filter(([id]) => staffById.has(id) || memById.has(id));
  if (stale.length) {
    unknown = unknown.filter(([id]) => !staffById.has(id) && !memById.has(id));
    Promise.all(stale.map(([id]) => staffById.has(id)
      ? (isBossRole(ME.role) ? sb.rpc('bio_link', { p_staff: staffById.get(id).id, p_bio: id }) : null)
      : sb.rpc('bio_link_member', { p_member: memById.get(id).id, p_bio: id }))).catch(() => {});
  }
  const extras = (rep?.last_info.users || []).filter(u => !linkedIds.has(u.id) && !memById.has(u.id));
  const memOnM = (rep?.last_info.users || []).filter(u => u.id > 10 && memById.has(u.id));
  const memFp = memOnM.filter(u => u.fp > 0).length, memNeed = memOnM.filter(u => u.fp === 0), memOff = memOnM.filter(u => u.off);
  const grace = ME.gym?.bio_grace_days ?? 0;
  const staffHigh = people.filter(s => s.bio_id > 10);
  box.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h2>Biometric machine</h2><span class="btn-row">${devs.length && 'sync_req' in devs[0] ? '<button class="btn btn-primary sm" id="bio-now">Sync now</button>' : ''}${devs.length ? `<button class="btn btn-ghost sm" id="bio-phone">${devs.some(d => d.is_backup) ? 'Set up the phone again' : 'Set up the phone'}</button>` : ''}<button class="btn ${devs.length ? 'btn-ghost' : 'btn-primary'} sm" id="bio-add">+ Connect a machine</button></span></div>
      <p class="muted small">Staff punch on the fingerprint machine; the laptop at reception sends each punch here within about 2 minutes. Punches become check-ins and check-outs in Staff, and late arrivals are flagged by the roster as usual.</p>
      ${devs.length ? `<ul class="bio-devs">${devs.map(d => `<li>
          <span class="bio-dot ${(d.is_backup ? backupOn(d) : online(d)) ? 'on' : 'off'}" aria-hidden="true"></span>
          <span class="bio-dev-name"><strong>${esc(d.name)}</strong><br><span class="muted small">Key …${esc(d.key_hint || '')} · ${d.punches_total} punches${d.last_info?.sn ? ` · serial ${esc(d.last_info.sn)}` : ''}</span></span>
          <span class="small ${(d.is_backup ? backupOn(d) : online(d)) ? '' : 'warn-text'}">${d.is_backup ? (!backupOn(d) ? `Backup stopped. Last heard ${bioAgo(d.last_poll)}: open Termux on the phone` : online(d) && !devs.some(x => !x.is_backup && online(x)) ? `Sending attendance now, ${bioAgo(d.last_seen)}` : 'Ready. Takes over if the laptop stops') : d.last_seen ? `Last sync ${bioAgo(d.last_seen)}` : 'Waiting for the laptop'}${d.last_poll ? `<br><span class="muted">Laptop program checked in ${bioAgo(d.last_poll)}</span>` : ''}</span>
          <button class="btn btn-ghost sm danger" data-bio-del="${d.id}">Disconnect</button></li>`).join('')}</ul>
        <p class="small bio-now-line" id="bio-now-line" aria-live="polite" aria-atomic="true">${devs.length && 'sync_req' in devs[0] ? bioNowText(devs) : ''}</p>
        ${devs.length && 'sync_req' in devs[0] ? bioNowWho(devs) : ''}
        ${devs.length && 'sync_req' in devs[0] && !devs.some(d => d.last_poll) ? '<p class="small muted">For <b>Sync now</b>, copy the new <b>sync.py</b> (version 1.6) into the GiantsGymSync folder on the laptop.</p>' : ''}
        ${devs.some(d => !d.is_backup && d.last_seen && !online(d)) ? '<p class="small warn-text">No sync for over 15 minutes. Check that the laptop is on, awake and on the gym Wi-Fi. Punches are kept on the machine and arrive when it is back.</p>' : ''}`
      : '<p class="hint">No machine connected yet. Tap <b>Connect a machine</b> to get the sync key for the laptop program.</p>'}
    </div>
    ${unknown.length ? `<div class="panel">
      <h2>Machine IDs not linked to anyone</h2>
      <p class="muted small">These IDs punched in the last 30 days but nobody in the app has that Machine ID. Link each one (1–10 to staff, 11+ to a member); their attendance or check-ins are filled in from the stored punches.</p>
      <ul class="bio-unk">${unknown.map(([id, x]) => `<li><span><strong>ID ${id}</strong><br><span class="muted small">${x.n} punch${x.n === 1 ? '' : 'es'} · last ${bioTime(x.last)}</span></span>
        ${id <= 10 || !memOk ? `<select data-bio-pick="${id}"><option value="">Link to staff…</option>${unlinked.map(s => `<option value="${s.id}">${esc(s.full_name)}</option>`).join('')}</select>`
          : `<span class="bio-mlink"><input list="bio-mdl" data-bio-mpick="${id}" placeholder="Link to member: name or code"></span>`}</li>`).join('')}</ul>
      ${memOk && unknown.some(([id]) => id > 10) ? `<datalist id="bio-mdl">${memList.map(m => `<option value="${esc(m.member_code || '')} · ${esc(m.full_name)}">`).join('')}</datalist>` : ''}
    </div>` : ''}
    <div class="panel">
      <div class="panel-head"><h2>Staff on the machine <span class="muted small">IDs 1–10</span></h2>${unlinked.filter(s => s.role !== 'owner').length ? `<button class="btn btn-primary sm" id="bio-auto">Give Machine IDs to ${unlinked.filter(s => s.role !== 'owner').length} staff</button>` : ''}</div>
      <p class="muted small">You don't type names on the machine. Give each person a Machine ID here; the laptop writes their name, ending in <b>Gym Staff</b>, and their ID into the machine within about 2 minutes. Staff you switch off are removed from the machine. ${rep && verNum(lapVer) < verNum('1.1') ? '<b class="warn-text">The laptop has the old sync program: copy the new GiantsGymSync folder onto it to turn this on.</b>' : ''}
        <b>Machine role:</b> a <b>Super admin</b> can open the machine's menu (add fingerprints, change settings); a <b>Normal user</b> can only punch.${ME.role === 'owner' ? ' Change it here and the laptop sets it on the machine within about 2 minutes.' : ' Only the administrator can change it.'}
        ${rep && !rolesOk ? '<b class="warn-text"> To change roles from here, copy the new GiantsGymSync folder (version 1.5) onto the laptop.</b>' : ''}</p>
      ${needFp.length ? `<div class="bio-howto"><b>${needFp.length} ${needFp.length === 1 ? 'person needs' : 'people need'} a fingerprint:</b> ${needFp.map(s => esc(s.full_name)).join(', ')}
        <ol><li>On the machine press <b>M/OK</b> → <b>User Mgt.</b> → <b>All Users</b>.</li><li>Pick their name (or search their Machine ID) → <b>Edit</b> → <b>Fingerprint</b>.</li><li>They press the same finger 3 times. Add a second finger as a spare.</li></ol></div>` : ''}
      ${staffHigh.length ? `<p class="small warn-text">Staff Machine IDs should be 1 to 10 (11 and up are for members). Change: ${staffHigh.map(s => `${esc(s.full_name)} (${s.bio_id})`).join(', ')}.</p>` : ''}
      ${rep?.last_info.roster_error ? `<p class="small warn-text">The laptop could not update the machine last time: ${esc(rep.last_info.roster_error)}</p>` : ''}
      <table class="table compact bio-ids"><thead><tr><th>Staff</th><th>Machine ID</th><th>Machine role</th><th>On the machine</th><th></th></tr></thead><tbody>
        ${people.map(s => `<tr><td>${esc(s.full_name)} <span class="muted small">${esc(s.job_title || ROLE_LABELS[s.role] || s.role)}</span>${s.bio_id != null ? `<br><span class="muted small"><span class="bio-id-in">ID ${s.bio_id} · </span>On the machine as <b>${esc(bioMachineName(s.full_name, s.bio_id <= 10))}</b></span>` : ''}<span class="bio-st-in"><br>${machineState(s)}</span></td>
          <td>${s.bio_id ?? '<span class="muted">—</span>'}</td><td class="bio-role-td">${roleCell(s)}</td><td>${machineState(s)}</td><td class="num"><button class="btn btn-ghost sm" data-bio-set="${s.id}">${s.bio_id == null ? 'Set' : 'Change'}</button></td></tr>`).join('')}
      </tbody></table>
      ${extras.length ? `<p class="muted small" style="margin-top:.8rem">On the machine but not linked to anyone in the app: ${extras.map(u => `${esc(u.name || 'No name')} (ID ${u.id}${u.admin ? ', machine admin' : ''})`).join(', ')}. ${unknown.length ? '' : 'Set one of these numbers as a staff member\'s Machine ID to link them.'}</p>` : ''}
    </div>
    ${memOk ? `<div class="panel">
      <div class="panel-head"><h2>Members on the machine <span class="muted small">IDs 11 and up</span></h2>${memNoId && isBossRole(ME.role) ? `<button class="btn btn-primary sm" id="bio-mauto">Give Machine IDs to ${memNoId} member${memNoId === 1 ? '' : 's'}</button>` : ''}</div>
      <p class="muted small">New members get a Machine ID automatically when they are registered. The laptop puts them on the machine; the member scans a finger once at reception, and from then on every punch is a <b>check-in</b>. Members whose membership ended over 90 days ago are taken off to keep space and go back on when they renew.</p>
      <div class="stats bio-mstats">
        <div class="stat"><span class="stat-label">With Machine ID</span><span class="stat-value">${memList.length - memNoId}</span><span class="stat-note">${memNoId ? `${memNoId} without` : 'everyone'}</span></div>
        <div class="stat"><span class="stat-label">On the machine</span><span class="stat-value">${rep ? memOnM.length : '–'}</span><span class="stat-note">${rep ? 'members' : 'after the first sync'}</span></div>
        <div class="stat"><span class="stat-label">Fingerprint added</span><span class="stat-value">${rep ? memFp : '–'}</span><span class="stat-note">${rep && memNeed.length ? `${memNeed.length} still to scan` : ''}</span></div>
        <div class="stat"><span class="stat-label">Switched off</span><span class="stat-value">${rep ? memOff.length : '–'}</span><span class="stat-note">membership ended</span></div>
      </div>
      <div class="bio-expiry">
        <p class="small" style="margin:0"><b>Fingerprint follows the plan.</b> Each member's fingerprint works until their plan's end date (worked out from the plan length in Plans &amp; Fees: 1 month, 3 months, 6 months, 1 year…). When it ends, the laptop switches it <b>off</b> on the machine; when they renew it switches back <b>on</b> by itself. Their scan is kept. Members with no plan yet stay off until their first plan starts.</p>
        ${isBossRole(ME.role) ? `<label class="bio-grace">Keep working after the end date for
          <select id="bio-grace">${[0, 1, 2, 3, 5, 7, 10, 15].map(n => `<option value="${n}" ${n === grace ? 'selected' : ''}>${n === 0 ? 'no extra days' : `${n} day${n === 1 ? '' : 's'}`}</option>`).join('')}</select></label>` : ''}
      </div>
      ${rep && memOnM.length > 450 ? '<p class="small warn-text">The machine is getting full (a K50 holds about 500 fingerprints). Ask the supplier about the capacity of yours.</p>' : ''}
      ${memNeed.length ? `<details class="bio-need-list"><summary>${memNeed.length} member${memNeed.length === 1 ? '' : 's'} still to scan a finger</summary>
        <ul>${memNeed.slice(0, 300).map(u => { const m = memById.get(u.id); return `<li><span>${esc(m.full_name)} <span class="muted small">${memCode(m.member_code, m.id)}</span></span><span class="pill">ID ${u.id}</span></li>`; }).join('')}</ul>
        <p class="muted small">At the machine: M/OK → User Mgt. → All Users → their name → Edit → Fingerprint → same finger 3 times.</p></details>` : ''}
    </div>` : `<div class="panel"><h2>Members on the machine</h2><p class="hint">Run <b>044_member_biometric.sql</b> in Supabase to put members on the machine and turn their punches into check-ins.</p></div>`}
    <div id="bio-off-box"></div>
    ${(recent.data || []).length ? `<div class="panel"><h2>Latest punches</h2><ul class="bio-recent">${recent.data.map(p => `<li><span>${p.staff_id ? esc(nameOfStaff(p.staff_id)) : p.member_id && memList.find(m => m.id === p.member_id) ? `${esc(memList.find(m => m.id === p.member_id).full_name)} <span class="muted small">member</span>` : p.member_id ? `Member <span class="muted small">ID ${p.bio_id} · not active</span>` : `<span class="warn-text">ID ${p.bio_id} (not linked)</span>`}</span><span class="muted small">${bioTime(p.punched_at)}</span></li>`).join('')}</ul></div>` : ''}`;

  box.querySelector('#bio-phone')?.addEventListener('click', () => bioPhoneSetup(box));
  box.querySelector('#bio-add').addEventListener('click', () => bioConnect(box));
  if (isBossRole(ME.role)) bioOffPanel(box.querySelector('#bio-off-box'), box);
  box.querySelectorAll('[data-bio-role]').forEach(sel => sel.addEventListener('change', async () => {
    const st = people.find(x => x.id === sel.dataset.bioRole), admin = sel.value === 'admin', before = wantAdmin(st);
    // keep at least one super admin on the machine, or anyone could open its menu
    if (!admin && rep) {
      const left = (rep.last_info.users || []).filter(u => {
        const p = people.find(x => x.bio_id === u.id);
        return p ? (p.id === st.id ? false : wantAdmin(p)) : u.admin;
      }).length;
      if (!left) { sel.value = 'admin'; return toast('Keep at least one super admin on the machine. Without one, anyone can open its menu and change it. Make someone else super admin first.', 'bad'); }
    }
    sel.disabled = true;
    const { error } = await sb.rpc('bio_set_admin', { p_staff: st.id, p_admin: admin });
    sel.disabled = false;
    if (error) { sel.value = before ? 'admin' : 'user'; return toast(/bio_set_admin|schema cache/i.test(error.message) ? 'Run 051_bio_admin.sql in Supabase first.' : errText(error), 'bad'); }
    toast(`${st.full_name} will be ${admin ? 'a super admin' : 'a normal user'} on the machine${rolesOk ? ' within about 2 minutes' : ' once the laptop has the new program (1.5)'}`, 'good');
    drawBioPanel(box);
  }));
  $('bio-now')?.addEventListener('click', async e => {
    const btn = e.currentTarget, line = $('bio-now-line');
    btn.disabled = true; btn.textContent = 'Asking…';
    // laptop on: it does it. Laptop off: the gym phone does (106)
    const ask = late => sb.rpc('bio_sync_ask', { p_late: late }).then(r => r, e => ({ error: e }));
    let { data: q, error } = await ask(false), old = false;
    if (error && /bio_sync_ask|schema cache/i.test(error.message || '')) { old = true; ({ error } = await sb.rpc('bio_sync_now')); q = { to: 'laptop' }; }
    const stop = html => { btn.disabled = false; btn.textContent = 'Sync now'; if (html) line.innerHTML = `<span class="warn-text">${html}</span>`; };
    if (error) { stop(); return toast(/bio_sync_now|schema cache/i.test(error.message) ? 'Run 059_bio_sync_now.sql in Supabase first.' : errText(error), 'bad'); }
    const nobody = x => `The laptop is off${x.laptop ? ` (last heard ${bioAgo(x.laptop)})` : ''}${x.phone ? ` and the gym phone isn’t answering (last heard ${bioAgo(x.phone)}). Turn on the laptop, or open Termux on the phone.` : '. Turn it on and try again.'} Punches are kept on the machine.`;
    if (q.to === 'none') return stop(nobody(q));
    let asked = Date.now(), who = q.to, tried = old || who === 'phone';
    const say = () => { btn.textContent = who === 'phone' ? 'Asking the phone…' : 'Asking the laptop…'; line.textContent = who === 'phone' ? 'The laptop is off, so the gym phone is syncing. This can take a minute…' : 'Waiting for the gym laptop… (it checks every 15 seconds)'; };
    say();
    const tick = async () => {
      if (!line.isConnected) return;
      const { data } = await sb.from('bio_devices').select('*').order('created_at');
      const done = (data || []).filter(d => d.sync_req && d.sync_done && new Date(d.sync_done) >= new Date(d.sync_req) && new Date(d.sync_done) >= (q.at ? new Date(q.at) : asked - 5000));      // the server's clock, not this device's
      if (done.length) {
        stop();
        const bad = done.every(d => d.sync_result?.ok === false), by = done[0].is_backup ? 'gym phone' : 'laptop';
        toast(bad ? `The ${by} couldn’t read the machine` : `Synced by the ${by}`, bad ? 'bad' : 'good');
        return drawBioPanel(box);
      }
      if (!tried && Date.now() - asked > 60000) {        // it was on a moment ago, but didn't answer
        tried = true; const r = await ask(true);
        if (r.data?.to === 'phone') { who = 'phone'; q = r.data; asked = Date.now(); say(); }
      }
      if (Date.now() - asked > (who === 'phone' ? 150000 : 90000)) return stop(who === 'phone' ? 'The gym phone didn’t finish. Check it is on the gym Wi-Fi, then open Termux on it. Punches are kept on the machine.'
        : 'The gym laptop didn’t answer. Check that it’s on and awake, connected to the internet, and that <b>3-Start automatic sync</b> is running.');
      setTimeout(tick, 3000);
    };
    setTimeout(tick, 3000);
  });
  box.querySelectorAll('[data-bio-del]').forEach(b => b.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Disconnect? It will stop syncing')) return;
    const { error } = await sb.from('bio_devices').delete().eq('id', b.dataset.bioDel);
    if (error) return toast(errText(error), 'bad');
    toast('Disconnected'); drawBioPanel(box);
  }));
  box.querySelectorAll('[data-bio-pick]').forEach(s => s.addEventListener('change', async () => {
    if (!s.value) return;
    const { data, error } = await sb.rpc('bio_link', { p_staff: s.value, p_bio: Number(s.dataset.bioPick) });
    if (error) { s.value = ''; return toast(errText(error), 'bad'); }
    toast(`Linked. ${data} punch${data === 1 ? '' : 'es'} added to their attendance.`, 'good'); drawBioPanel(box);
  }));
  box.querySelector('#bio-grace')?.addEventListener('change', async e => {
    const n = Number(e.target.value);
    const { error } = await sb.rpc('bio_set_grace', { p_days: n });
    if (error) { e.target.value = String(grace); return toast(/bio_set_grace|schema cache/i.test(error.message) ? 'Run 045_bio_expiry.sql in Supabase first.' : errText(error), 'bad'); }
    if (ME.gym) ME.gym.bio_grace_days = n;
    toast(n ? `Fingerprints keep working ${n} day${n === 1 ? '' : 's'} after the plan ends` : 'Fingerprints stop the day after the plan ends', 'good');
  });
  box.querySelector('#bio-mauto')?.addEventListener('click', async e => {
    const { data, error } = await busy(e.currentTarget, 'Giving IDs…', () => sb.rpc('bio_member_autonumber'));
    if (error) return toast(errText(error), 'bad');
    toast(`${data} member${data === 1 ? '' : 's'} given Machine IDs. They go to the machine at the next sync.`, 'good'); drawBioPanel(box);
  });
  box.querySelectorAll('[data-bio-mpick]').forEach(inp => inp.addEventListener('change', async () => {
    const code = inp.value.split(' · ')[0].trim(), m = memList.find(x => (x.member_code || '') === code && inp.value.endsWith(x.full_name));
    if (!m) return toast('Pick a member from the list', 'bad');
    const { data, error } = await sb.rpc('bio_link_member', { p_member: m.id, p_bio: Number(inp.dataset.bioMpick) });
    if (error) { inp.value = ''; return toast(errText(error), 'bad'); }
    toast(`Linked to ${m.full_name}. ${data} check-in${data === 1 ? '' : 's'} added.`, 'good'); drawBioPanel(box);
  }));
  box.querySelector('#bio-auto')?.addEventListener('click', async e => {
    const { data, error } = await busy(e.currentTarget, 'Giving IDs…', () => sb.rpc('bio_autonumber'));
    if (error) return toast(/bio_autonumber|schema cache/i.test(error.message) ? 'Run 043_bio_roster.sql and 044_member_biometric.sql in Supabase first.' : errText(error), 'bad');
    toast(`${data} Machine ID${data === 1 ? '' : 's'} given. They go to the machine at the next sync.`, 'good'); drawBioPanel(box);
  });
  box.querySelectorAll('[data-bio-set]').forEach(b => b.addEventListener('click', () => bioSetId(people.find(s => s.id === b.dataset.bioSet), () => drawBioPanel(box))));
}

function bioSetId(p, done, member = false) {
  if (!p) return;
  const lo = member ? 11 : 1, hi = member ? 999999999 : 10;
  const body = openModal({ title: `Machine ID · ${esc(p.full_name)}`, body: `
    <form id="bio-id-form" class="form" novalidate>
      <p class="muted small" style="margin-top:0">${member
        ? 'Members use numbers from <b>11</b> up (1 to 10 are for staff). The laptop puts this number and their name on the fingerprint machine; then they scan their finger once at the machine.'
        : 'Staff use numbers <b>1 to 10</b> (11 and up are for members). The laptop puts this number and their name on the fingerprint machine. Leave empty to take them off.'}</p>
      <label>Machine ID<input name="bio" type="number" inputmode="numeric" min="${lo}" max="${hi}" value="${p.bio_id ?? ''}" autofocus></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="bio-id-save">Save</button></div>
    </form>` });
  const f = body.querySelector('#bio-id-form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = f.bio.value.trim(), n = v === '' ? null : Number(v);
    if (v !== '' && !(Number.isInteger(n) && n >= lo && n <= hi)) return toast(member ? 'Use a whole number from 11 up' : 'Use a number from 1 to 10', 'bad');
    await busy($('bio-id-save'), 'Saving…', async () => {
      const { data, error } = member ? await sb.rpc('bio_link_member', { p_member: p.id, p_bio: n }) : await sb.rpc('bio_link', { p_staff: p.id, p_bio: n });
      if (error) return toast(/bio_link|schema cache/i.test(error.message) ? `Run ${member ? '044_member_biometric.sql' : '038_biometric.sql'} in Supabase first.` : errText(error), 'bad');
      toast(n == null ? 'Machine ID removed' : data ? `Saved. ${data} earlier ${member ? 'check-in' : 'punch'}${data === 1 ? '' : (member ? 's' : 'es')} added.` : 'Saved. It goes to the machine at the next sync.', 'good');
      closeModal(); if (!member && typeof STAFF_NAMES !== 'undefined') STAFF_NAMES = null; done?.();
    });
  });
}

// Fingerprint line on a member card (all desk staff): Machine ID + whether the finger is scanned
async function memberBioBlock(mem, body) {
  if (!mem.active || !('bio_id' in mem)) return;
  const { data: st } = await sb.rpc('bio_fp_status').then(r => r, () => ({}));
  if (!body.isConnected || !st?.connected) return;
  const fp = mem.bio_id != null ? st.fp?.[String(mem.bio_id)] : undefined;
  const off = mem.bio_id != null && (st.off || []).includes(mem.bio_id);
  const state = mem.bio_id == null ? '<span class="muted small">No Machine ID yet</span>'
    : off ? `<span class="bio-need">Switched off: membership ended</span>${fp > 0 ? ' <span class="muted small">(scan kept; switches on when they renew)</span>' : ''}`
    : fp === undefined ? '<span class="muted small">Goes on the machine at the next sync (or membership ended over 90 days ago)</span>'
    : fp > 0 ? '<span class="bio-ok">✓ Fingerprint added</span>'
    : fp === 0 ? '<span class="bio-need">Scan finger at the machine</span>' : '<span class="bio-ok">On the machine</span>';
  const box = document.createElement('div');
  box.className = 'mapp-box bio-mem';
  box.innerHTML = `<span><strong>Fingerprint</strong>${mem.bio_id != null ? ` <span class="pill">ID ${mem.bio_id}</span>` : ''}<br>${state}
      ${fp === 0 ? '<br><span class="muted small">On the machine: M/OK → User Mgt. → All Users → their name → Edit → Fingerprint → same finger 3 times.</span>' : ''}</span>
    ${ME.practice && fp === 0 ? '<span class="btn-row"><button class="btn btn-primary sm" id="mbio-prac">Practise on the machine</button></span>' : ''}
    ${isBossRole(ME.role) ? `<span class="btn-row"><button class="btn btn-ghost sm" id="mbio-set">${mem.bio_id == null ? 'Give ID' : 'Change'}</button></span>` : ''}`;
  const facts = body.querySelector('dl.facts');
  facts ? facts.before(box) : body.append(box);
  box.querySelector('#mbio-prac')?.addEventListener('click', () => practiceMachine(mem));
  box.querySelector('#mbio-set')?.addEventListener('click', async () => {
    if (mem.bio_id == null) {
      const { data, error } = await sb.rpc('bio_member_autonumber');
      if (error) return toast(errText(error), 'bad');
      toast(data ? 'Machine ID given. It goes to the machine at the next sync.' : 'Already has an ID', 'good'); return openMember(mem.id);
    }
    bioSetId(mem, () => openMember(mem.id), true);
  });
}

function bioConnect(box) {
  const body = openModal({ title: 'Connect a fingerprint machine', body: `
    <form id="bio-key-form" class="form" novalidate>
      <label>Name<input name="name" value="Reception machine" maxlength="60"></label>
      <p class="muted small">You'll get a sync key to paste into the laptop program. It is shown only once.</p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="bio-key-go">Make sync key</button></div>
    </form>` });
  body.querySelector('#bio-key-form').addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('bio-key-go'), 'Making key…', async () => {
      const { data: key, error } = await sb.rpc('bio_new_key', { p_name: e.target.name.value });
      if (error) return toast(/bio_new_key|schema cache/i.test(error.message) ? 'Run 038_biometric.sql in Supabase first.' : errText(error), 'bad');
      closeModal();
      const b2 = openModal({ title: 'Your sync key', wide: true, body: `
        <p>Paste this into <b>settings.ini</b> on the laptop, after <code>sync_key =</code></p>
        <div class="bio-key"><code id="bio-key-txt">${esc(key)}</code><button class="btn btn-primary sm" id="bio-copy">Copy</button></div>
        <p class="warn-text small">Save it now. For safety it is not shown again; if you lose it, make a new one and disconnect the old.</p>
        <ol class="bio-steps small">
          <li>On the laptop, open the <b>GiantsGymSync</b> folder and open <b>settings.ini</b> in Notepad.</li>
          <li>Paste the key after <code>sync_key =</code>, check <code>device_ip</code> is the machine's IP, and save.</li>
          <li>Double-click <b>2-Test connection.bat</b>. When it says “All good”, double-click <b>3-Start automatic sync.bat</b>.</li>
        </ol>
        <div class="btn-row end"><button class="btn btn-ghost" data-close>Done</button></div>` });
      b2.querySelector('#bio-copy').addEventListener('click', async ev => {
        try { await navigator.clipboard.writeText(key); ev.currentTarget.textContent = 'Copied ✓'; } catch (_) { toast('Select the key and copy it', 'bad'); }
      });
      drawBioPanel(box);
    });
  });
}

/* ---------- expired members: is their fingerprint really off? (061_bio_fingerprint_park.sql) ---------- */
const BIO_OFF_METHODS = {
  auto: ['Automatic (recommended)', 'Switch the fingerprint off. If the machine is found to ignore that, take the fingerprint off the machine instead.'],
  mark: ['Switch off only', 'The fingerprint stays on the machine, switched off. Some machines ignore this and let the member in.'],
  remove: ['Take the fingerprint off', 'The laptop takes it off the machine and keeps a copy on the laptop only. It is put back when they renew: no new scan.'],
};
async function bioOffPanel(el, box) {
  if (!el) return;
  const { data: c, error } = await sb.rpc('bio_off_check');
  if (error) {
    el.innerHTML = /bio_off_check|schema cache|function/i.test(error.message) ? `<div class="panel"><h2>Expired members</h2><p class="hint">Run <b>061_bio_fingerprint_park.sql</b> in Supabase so expired members can't get in on machines that ignore “switched off”.</p></div>` : '';
    return;
  }
  if (!c) return;
  const vn = v => Number(String(v || '0').split('.').map((x, i) => i ? x.padStart(3, '0') : x).join('.')) || 0;
  const old = c.laptop_version && vn(c.laptop_version) < vn('1.7');
  const remove = c.method_now === 'remove';
  // [blocked?, reason] for one expired member, from what the machine reported at the last sync
  const why = x => {
    if (!('on_machine' in x)) return x.state === 'on' ? [false, 'Fingerprint still works'] : [true, x.state === 'missing' ? 'Not on the machine' : 'Switched off or taken off'];
    if (!x.on_machine) return [true, 'Not on the machine'];
    if (x.kept && x.fp === 0) return [true, 'Fingerprint taken off (copy kept on the laptop)'];
    if (x.fp === 0) return [true, 'No fingerprint scanned, so nothing to take off'];
    if (x.off && !remove) return [true, 'Switched off on the machine'];
    if (x.admin) return [false, '<b>Admin on the machine.</b> The laptop never changes machine admins. On the machine: M/OK → User Mgt. → All Users → their name → Edit → User Role → <b>Normal User</b>. The next sync then takes the fingerprint off.'];
    if (c.switch_off_setting === false) return [false, 'Switching off is turned off on the laptop (settings.ini: <b>switch_off_expired = yes</b>).'];
    if (x.fail) return [false, `<b>The machine refused to delete the fingerprint</b> (${esc(x.fail)}). Delete it by hand on the machine: M/OK → User Mgt. → All Users → their name → Edit → Fingerprint → delete. The laptop already has a copy, so it goes back when they renew.`];
    if (x.kept && x.fp > 0) return [false, '<b>The machine kept the fingerprint</b> after the laptop deleted it. Copy sync.py 1.8 onto the laptop: it tries a second way and reports the reason.'];
    if (c.park_error) return [false, `The laptop hit an error taking fingerprints off: ${esc(c.park_error)}`];
    if (!remove) return [false, x.off ? 'Switched off, but this machine still lets switched-off members in. Choose <b>Take the fingerprint off</b> below.' : 'Gets switched off at the next sync (tap Sync now).'];
    if (old) return [false, `The laptop has the old sync.py (${esc(c.laptop_version)}), which can't take fingerprints off. Copy version 1.8 onto it.`];
    if (x.fp == null) return [false, 'The laptop hasn’t counted fingerprints yet. Tap Sync now.'];
    return [false, 'Will be taken off at the next sync (tap Sync now).'];
  };
  const exp = (c.expired || []).map(x => { const [b, r] = why(x); return Object.assign({}, x, { blocked: b, why: r }); });
  const on = exp.filter(x => !x.blocked), blk = exp.filter(x => x.blocked);
  const row = x => `<li><span><b>${esc(x.name)}</b> <span class="muted small">${esc(x.code || '')} · ID ${x.id}${x.end ? ` · ended ${esc(fmtDate(x.end))}` : ''}</span></span><span class="small">${x.why}</span></li>`;
  el.innerHTML = `<div class="panel bio-off">
    <h2>Expired members on the machine</h2>
    <p class="muted small">When a plan ends${ME.gym?.bio_grace_days ? ` (plus ${ME.gym.bio_grace_days} grace day${ME.gym.bio_grace_days === 1 ? '' : 's'})` : ''}, the member’s fingerprint must stop working. This checks what the machine reported at the last sync${c.synced_at ? ` (${bioAgo(c.synced_at)})` : ''}.</p>
    ${c.switch_off_setting === false ? '<p class="warn-text small"><b>Switching off is turned off on the laptop.</b> In the GiantsGymSync folder, open settings.ini and set <b>switch_off_expired = yes</b>, then restart the automatic sync.</p>' : ''}
    ${c.ignored_at && c.method === 'auto' ? `<p class="small"><b>This machine ignores “switched off”</b> (noticed ${bioAgo(c.ignored_at)}), so expired members’ fingerprints are now taken off the machine and kept on the laptop.</p>` : ''}
    ${old && remove ? '<p class="warn-text small"><b>Copy the new sync.py (version 1.8) onto the laptop</b>: the old one can only switch fingerprints off, which this machine ignores.</p>' : ''}
    ${c.v && c.laptop_version && !old && vn(c.laptop_version) < vn('1.8') && on.length ? '<p class="warn-text small">Copy <b>sync.py 1.8</b> onto the laptop: it double-checks each fingerprint was really deleted and tells you why when it can’t be.</p>' : ''}
    <div class="bio-off-sum">
      <div><b>${exp.length}</b><small>expired, still on the machine’s list</small></div>
      <div class="${on.length ? 'bad' : 'ok'}"><b>${on.length}</b><small>fingerprint still working</small></div>
      <div><b>${blk.length}</b><small>blocked</small></div>
    </div>
    ${on.length ? `<h3 class="bio-off-h">Fingerprint still working, and why</h3><ul class="bio-off-list">${on.map(row).join('')}</ul>` : exp.length ? '<p class="small ok-text">All expired members are blocked on the machine.</p>' : ''}
    ${blk.length ? `<details class="bio-off-done"><summary>Blocked (${blk.length}): who and how</summary><ul class="bio-off-list">${blk.map(row).join('')}</ul></details>` : ''}
    <label class="bio-method">When a plan ends
      <select id="bio-method">${Object.entries(BIO_OFF_METHODS).map(([k, [l]]) => `<option value="${k}" ${k === c.method ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="muted small" id="bio-method-help">${BIO_OFF_METHODS[c.method]?.[1] || ''}${c.method === 'auto' ? ` Right now: <b>${c.method_now === 'remove' ? 'taking fingerprints off' : 'switching off'}</b>.` : ''}</p>
  </div>`;
  el.querySelector('#bio-method').addEventListener('change', async e => {
    const v = e.target.value; e.target.disabled = true;
    const { error: err } = await sb.rpc('bio_set_off_method', { p_method: v });
    e.target.disabled = false;
    if (err) return toast(errText(err), 'bad');
    toast('Saved. The laptop uses it from the next sync (tap Sync now to do it straight away).', 'good');
    bioOffPanel(el, box);
  });
}
