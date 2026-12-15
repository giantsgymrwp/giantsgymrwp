// Biometric machine (ZKTeco K50) — Settings → Biometric (038_biometric.sql).
// The gym laptop runs "Giants Gym Attendance Sync", which sends punches with a sync key made here.
const BIO_SETUP = 'Run <b>038_biometric.sql</b> in Supabase (SQL Editor), then reload the app.';
const bioAgo = t => {
  if (!t) return 'never';
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const bioTime = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

async function drawBioPanel(box) {
  box.innerHTML = '<div class="panel"><p class="muted">Loading…</p></div>';
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [dev, recent, unk, staff] = await Promise.all([
    sb.from('bio_devices').select('*').order('created_at'),
    sb.from('bio_punches').select('bio_id, punched_at, staff_id').order('punched_at', { ascending: false }).limit(12),
    sb.from('bio_punches').select('bio_id, punched_at').is('staff_id', null).gte('punched_at', since).order('punched_at', { ascending: false }).limit(500),
    sb.from('staff').select('*').eq('active', true).order('full_name'),
  ]);
  if (dev.error) {
    box.innerHTML = `<div class="panel"><h2>Biometric machine</h2>${/bio_devices|schema cache|relation/i.test(dev.error.message) ? `<p class="hint">${BIO_SETUP}</p>` : `<p class="error">${esc(errText(dev.error))}</p>`}</div>`;
    return;
  }
  const people = (staff.data || []).filter(s => s.role !== 'owner' || ME.role === 'owner');
  const nameOfStaff = id => people.find(s => s.id === id)?.full_name || 'Unknown';
  const devs = dev.data || [];
  const unknown = [...(unk.data || []).reduce((m, p) => m.set(p.bio_id, { n: (m.get(p.bio_id)?.n || 0) + 1, last: m.get(p.bio_id)?.last || p.punched_at }), new Map())];
  const unlinked = people.filter(s => s.bio_id == null);
  const online = d => d.last_seen && Date.now() - new Date(d.last_seen) < 15 * 60000;
  // who is on the machine (reported by the laptop after each sync)
  const rep = devs.filter(d => Array.isArray(d.last_info?.users)).sort((a, b) => new Date(b.last_seen) - new Date(a.last_seen))[0];
  const onMachine = new Map((rep?.last_info.users || []).map(u => [u.id, u]));
  const linkedIds = new Set(people.map(s => s.bio_id).filter(v => v != null));
  const extras = (rep?.last_info.users || []).filter(u => !linkedIds.has(u.id));
  const machineState = s => {
    if (s.bio_id == null) return '<span class="muted small">Needs a Machine ID</span>';
    if (!rep) return `<span class="muted small">${devs.length ? 'Waiting for the laptop' : 'No machine connected'}</span>`;
    const u = onMachine.get(s.bio_id);
    if (!u) return '<span class="muted small">Goes to the machine at the next sync</span>';
    if (u.fp == null) return '<span class="bio-ok">On machine</span>';
    return u.fp > 0 ? `<span class="bio-ok">✓ Fingerprint added${u.fp > 1 ? ` (${u.fp})` : ''}</span>` : '<span class="bio-need">Scan finger at the machine</span>';
  };
  const needFp = people.filter(s => s.bio_id != null && onMachine.get(s.bio_id)?.fp === 0);
  box.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h2>Biometric machine</h2><button class="btn btn-primary sm" id="bio-add">+ Connect a machine</button></div>
      <p class="muted small">Staff punch on the fingerprint machine; the laptop at reception sends each punch here within about 2 minutes. Punches become check-ins and check-outs in Staff, and late arrivals are flagged by the roster as usual.</p>
      ${devs.length ? `<ul class="bio-devs">${devs.map(d => `<li>
          <span class="bio-dot ${online(d) ? 'on' : 'off'}" aria-hidden="true"></span>
          <span class="bio-dev-name"><strong>${esc(d.name)}</strong><br><span class="muted small">Key …${esc(d.key_hint || '')} · ${d.punches_total} punches${d.last_info?.sn ? ` · serial ${esc(d.last_info.sn)}` : ''}</span></span>
          <span class="small ${online(d) ? '' : 'warn-text'}">${d.last_seen ? `Last sync ${bioAgo(d.last_seen)}` : 'Waiting for the laptop'}</span>
          <button class="btn btn-ghost sm danger" data-bio-del="${d.id}">Disconnect</button></li>`).join('')}</ul>
        ${devs.some(d => d.last_seen && !online(d)) ? '<p class="small warn-text">No sync for over 15 minutes. Check that the laptop is on, awake and on the gym Wi-Fi. Punches are kept on the machine and arrive when it is back.</p>' : ''}`
      : '<p class="hint">No machine connected yet. Tap <b>Connect a machine</b> to get the sync key for the laptop program.</p>'}
    </div>
    ${unknown.length ? `<div class="panel">
      <h2>Machine IDs not linked to anyone</h2>
      <p class="muted small">These IDs punched in the last 30 days but no staff member has that Machine ID. Link each one; their attendance is filled in from the stored punches.</p>
      <ul class="bio-unk">${unknown.map(([id, x]) => `<li><span><strong>ID ${id}</strong><br><span class="muted small">${x.n} punch${x.n === 1 ? '' : 'es'} · last ${bioTime(x.last)}</span></span>
        <select data-bio-pick="${id}"><option value="">Link to…</option>${unlinked.map(s => `<option value="${s.id}">${esc(s.full_name)}</option>`).join('')}</select></li>`).join('')}</ul>
    </div>` : ''}
    <div class="panel">
      <div class="panel-head"><h2>Staff on the machine</h2>${unlinked.filter(s => s.role !== 'owner').length ? `<button class="btn btn-primary sm" id="bio-auto">Give Machine IDs to ${unlinked.filter(s => s.role !== 'owner').length} staff</button>` : ''}</div>
      <p class="muted small">You don't type names on the machine. Give each person a Machine ID here; the laptop writes their name and ID into the machine within about 2 minutes. Staff you switch off are removed from the machine. ${rep && rep.last_info.app_version !== '1.1' ? '<b class="warn-text">The laptop has the old sync program: copy the new GiantsGymSync folder onto it to turn this on.</b>' : ''}</p>
      ${needFp.length ? `<div class="bio-howto"><b>${needFp.length} ${needFp.length === 1 ? 'person needs' : 'people need'} a fingerprint:</b> ${needFp.map(s => esc(s.full_name)).join(', ')}
        <ol><li>On the machine press <b>M/OK</b> → <b>User Mgt.</b> → <b>All Users</b>.</li><li>Pick their name (or search their Machine ID) → <b>Edit</b> → <b>Fingerprint</b>.</li><li>They press the same finger 3 times. Add a second finger as a spare.</li></ol></div>` : ''}
      ${rep?.last_info.roster_error ? `<p class="small warn-text">The laptop could not update the machine last time: ${esc(rep.last_info.roster_error)}</p>` : ''}
      <table class="table compact bio-ids"><thead><tr><th>Staff</th><th>Machine ID</th><th>On the machine</th><th></th></tr></thead><tbody>
        ${people.map(s => `<tr><td>${esc(s.full_name)} <span class="muted small">${esc(s.job_title || ROLE_LABELS[s.role] || s.role)}</span></td>
          <td>${s.bio_id ?? '<span class="muted">—</span>'}</td><td>${machineState(s)}</td><td class="num"><button class="btn btn-ghost sm" data-bio-set="${s.id}">${s.bio_id == null ? 'Set' : 'Change'}</button></td></tr>`).join('')}
      </tbody></table>
      ${extras.length ? `<p class="muted small" style="margin-top:.8rem">Also on the machine, not linked to staff here: ${extras.map(u => `${esc(u.name || 'No name')} (ID ${u.id}${u.admin ? ', machine admin' : ''})`).join(', ')}. ${unknown.length ? '' : 'Set one of these numbers as a staff member\'s Machine ID to link them.'}</p>` : ''}
    </div>
    ${(recent.data || []).length ? `<div class="panel"><h2>Latest punches</h2><ul class="bio-recent">${recent.data.map(p => `<li><span>${p.staff_id ? esc(nameOfStaff(p.staff_id)) : `<span class="warn-text">ID ${p.bio_id} (not linked)</span>`}</span><span class="muted small">${bioTime(p.punched_at)}</span></li>`).join('')}</ul></div>` : ''}`;

  box.querySelector('#bio-add').addEventListener('click', () => bioConnect(box));
  box.querySelectorAll('[data-bio-del]').forEach(b => b.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Disconnect? The laptop will stop syncing')) return;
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
  box.querySelector('#bio-auto')?.addEventListener('click', async e => {
    const { data, error } = await busy(e.currentTarget, 'Giving IDs…', () => sb.rpc('bio_autonumber'));
    if (error) return toast(/bio_autonumber|schema cache/i.test(error.message) ? 'Run 043_bio_roster.sql in Supabase first.' : errText(error), 'bad');
    toast(`${data} Machine ID${data === 1 ? '' : 's'} given. They go to the machine at the next sync.`, 'good'); drawBioPanel(box);
  });
  box.querySelectorAll('[data-bio-set]').forEach(b => b.addEventListener('click', () => bioSetId(people.find(s => s.id === b.dataset.bioSet), () => drawBioPanel(box))));
}

function bioSetId(p, done) {
  if (!p) return;
  const body = openModal({ title: `Machine ID · ${esc(p.full_name)}`, body: `
    <form id="bio-id-form" class="form" novalidate>
      <p class="muted small" style="margin-top:0">Type the User ID this person was enrolled with on the fingerprint machine (Menu → User Mgt on the machine). Leave empty to unlink.</p>
      <label>Machine ID<input name="bio" type="number" inputmode="numeric" min="1" max="999999999" value="${p.bio_id ?? ''}" autofocus></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="bio-id-save">Save</button></div>
    </form>` });
  const f = body.querySelector('#bio-id-form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = f.bio.value.trim(), n = v === '' ? null : Number(v);
    if (v !== '' && !(Number.isInteger(n) && n > 0 && n < 1e9)) return toast('Use a whole number, e.g. 5', 'bad');
    await busy($('bio-id-save'), 'Saving…', async () => {
      const { data, error } = await sb.rpc('bio_link', { p_staff: p.id, p_bio: n });
      if (error) return toast(/bio_link|schema cache/i.test(error.message) ? 'Run 038_biometric.sql in Supabase first.' : errText(error), 'bad');
      toast(n == null ? 'Machine ID removed' : data ? `Saved. ${data} earlier punch${data === 1 ? '' : 'es'} added.` : 'Saved', 'good');
      closeModal(); if (typeof STAFF_NAMES !== 'undefined') STAFF_NAMES = null; done?.();
    });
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
