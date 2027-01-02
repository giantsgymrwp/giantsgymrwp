// Owner screens: Plans & Fees, Staff logins, Settings

// =====================================================================
// Plans & Fees
// =====================================================================
const PLANS_TAB = { sec: 'gents' };
VIEWS.plans = {
  title: 'Plans & Fees',
  async render(el) {
    const [{ data: plans, error }, { data: gym }] = await Promise.all([
      sb.from('plans').select('*').order('active', { ascending: false }).order('price'),
      sb.from('gyms').select('*').eq('id', ME.gym.id).single(),
    ]);
    if (error) { el.innerHTML = `<p class="error">${esc(errText(error))}</p>`; return; }
    const hasSec = plans.length ? 'section' in plans[0] : 'desk_sees_all_plans' in (gym || {});
    const tabs = [['gents', 'Gents'], ['ladies', 'Ladies'], ['both', 'Both sections']];
    const inTab = k => plans.filter(p => k === 'both' ? !p.section : p.section === k);
    const list = hasSec ? inTab(PLANS_TAB.sec) : plans;
    el.innerHTML = `
      ${hasSec ? '' : '<div class="hint small">To keep separate Gents and Ladies plans, run <b>010_section_plans.sql</b> in Supabase.</div>'}
      <div class="grid-2 admin-grid">
        <div class="panel">
          <div class="panel-head"><h2>Membership plans</h2><button class="btn btn-primary sm" id="plan-add">＋ Add plan</button></div>
          ${hasSec ? `<div class="seg seg-full plan-tabs" role="tablist" aria-label="Section">${tabs.map(([k, l]) =>
            `<button role="tab" data-ptab="${k}" aria-selected="${PLANS_TAB.sec === k}">${l} <span class="seg-n">${inTab(k).length}</span></button>`).join('')}</div>
            <p class="muted small">${PLANS_TAB.sec === 'both' ? 'Offered to Gents and Ladies members.' : `Offered only to ${SECTION_LABEL[PLANS_TAB.sec]} members${gym?.desk_sees_all_plans ? '' : `; the ${SECTION_LABEL[PLANS_TAB.sec].toLowerCase()} receptionist sees these and the “Both sections” plans`}.`}</p>` : ''}
          ${list.length ? `<ul class="hist plans-list">${list.map(p => `
            <li class="${p.active ? '' : 'off'}">
              <span><strong>${esc(p.name)}</strong>${p.active ? '' : ' <span class="pill">Hidden</span>'}<br>
                <span class="muted small">${planLength(p)}${p.includes_pt ? ' · with personal trainer' : ''}</span>
                ${lenMismatch(p) ? `<br><span class="small warn-text">The name says ${lenMismatch(p)} months but the length is ${planLength(p)}.</span> <button class="btn btn-ghost sm" data-fixlen="${p.id}">Make it ${lenMismatch(p)} months</button>` : ''}</span>
              <span class="row-end"><b>${money(p.price)}</b><button class="btn btn-ghost sm" data-edit="${p.id}">Edit</button></span>
            </li>`).join('')}</ul>`
          : `<div class="empty-big"><strong>No ${hasSec && PLANS_TAB.sec !== 'both' ? SECTION_LABEL[PLANS_TAB.sec].toLowerCase() + ' ' : ''}plans yet</strong><span class="muted">Add your packages, e.g. Monthly, 3 Months, Monthly + Trainer.</span></div>`}
        </div>
        <div class="panel">
          <h2>Admission fee</h2>
          <p class="muted small">Charged once, when a new member registers. Not charged on renewals. Use 0 for none.</p>
          <form id="adm-form" class="${'admission_fee_ladies' in (gym || {}) ? 'dp-prices' : 'inline-form'}">
            ${'admission_fee_ladies' in (gym || {}) ? `<label><span class="dp-lbl"><span class="sec-dot sec-gents"></span> Gents</span><input name="fee" type="number" min="0" step="1" value="${Number(gym.admission_fee || 0)}" aria-label="Gents admission fee"></label>
            <label><span class="dp-lbl"><span class="sec-dot sec-ladies"></span> Ladies</span><input name="fee_l" type="number" min="0" step="1" value="${Number(gym.admission_fee_ladies ?? gym.admission_fee ?? 0)}" aria-label="Ladies admission fee"></label>`
              : `<input name="fee" type="number" min="0" step="1" value="${Number(gym?.admission_fee || 0)}" aria-label="Admission fee">`}
            <button class="btn btn-primary sm" id="adm-save">Save</button>
          </form>
          ${'admission_fee_ladies' in (gym || {}) ? '' : '<p class="hint small">Run <b>098_admission_by_section.sql</b> in Supabase to set a separate Ladies fee.</p>'}
        </div>
        <div class="panel">
          <h2>Day pass</h2>
          <p class="muted small">Price for one visitor training for one day. Each receptionist sells their own section’s day pass from the yellow <b>Day pass</b> button; it shows in Payments → Other income.</p>
          ${'day_pass_price' in (gym || {}) ? `<form id="dp-price-form" class="dp-prices">
            <label><span class="dp-lbl"><span class="sec-dot sec-gents"></span> Gents</span><input name="fee" type="number" min="0" step="50" value="${Number(gym.day_pass_price || 0)}" aria-label="Gents day pass price"></label>
            ${'day_pass_price_ladies' in gym ? `<label><span class="dp-lbl"><span class="sec-dot sec-ladies"></span> Ladies</span><input name="fee_l" type="number" min="0" step="50" value="${Number(gym.day_pass_price_ladies ?? gym.day_pass_price ?? 0)}" aria-label="Ladies day pass price"></label>`
              : '<p class="hint small">Run <b>026_day_pass_sections.sql</b> in Supabase to set a separate Ladies price.</p>'}
            ${'day_pass_types' in gym ? `<div class="dp-types">
              <h3>Other day pass prices</h3>
              <p class="muted small">For example Student, With trainer, Family. The receptionist picks one in the Day pass window; the prices above are the Regular day pass.</p>
              <div id="dp-type-rows">${(gym.day_pass_types || []).map(dpTypeRow).join('')}</div>
              <button type="button" class="btn btn-ghost sm" id="dp-type-add">＋ Add a day pass price</button></div>`
              : '<p class="hint small">Run <b>056_day_pass_types.sql</b> in Supabase to add more day pass prices (Student, With trainer …).</p>'}
            <button class="btn btn-primary sm" id="dp-price-save">Save</button>
          </form>` : '<p class="hint small">Run <b>016_day_pass.sql</b> in Supabase to set the price here.</p>'}
        </div>
      </div>`;
    el.querySelectorAll('[data-ptab]').forEach(b => b.addEventListener('click', () => { PLANS_TAB.sec = b.dataset.ptab; route(true); }));
    el.querySelector('#plan-add').addEventListener('click', () => planForm(null, hasSec));
    el.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => planForm(plans.find(p => p.id === b.dataset.edit), hasSec)));
    el.querySelectorAll('[data-fixlen]').forEach(b => b.addEventListener('click', () => busy(b, 'Saving…', async () => {
      const p = plans.find(x => x.id === b.dataset.fixlen), n = lenMismatch(p);
      const { error } = await sb.from('plans').update({ duration_months: n, duration_days: n * 30 }).eq('id', p.id);
      if (error) return toast(errText(error), 'bad');
      MEM.plans = null; toast(`“${p.name}” is now ${n} months. Members who already got 1 month: run 078_plan_lengths.sql to correct their end dates.`, 'good'); route(true);
    })));
    el.querySelector('#adm-form').addEventListener('submit', async e => {
      e.preventDefault();
      await busy(el.querySelector('#adm-save'), 'Saving…', async () => {
        const upd = { admission_fee: Number(e.target.fee.value || 0) }; if (e.target.fee_l) upd.admission_fee_ladies = Number(e.target.fee_l.value || 0);
        const { error } = await sb.from('gyms').update(upd).eq('id', ME.gym.id);
        if (error) return toast(errText(error), 'bad');
        Object.assign(ME.gymRow, upd);
        toast(e.target.fee_l ? 'Admission fees saved' : 'Admission fee saved', 'good');
      });
    });
    el.querySelector('#dp-price-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      await busy(el.querySelector('#dp-price-save'), 'Saving…', async () => {
        const upd = { day_pass_price: Number(e.target.fee.value || 0) };
        if (e.target.fee_l) upd.day_pass_price_ladies = Number(e.target.fee_l.value || 0);
        if ($('dp-type-rows')) {
          const types = [];
          for (const r of $('dp-type-rows').querySelectorAll('.dp-type')) {
            const name = r.querySelector('[data-k=name]').value.trim(), price = r.querySelector('[data-k=price]').value;
            if (!name && !price) continue;
            if (!name) { r.querySelector('[data-k=name]').focus(); return toast('Give each day pass price a name, e.g. Student', 'bad'); }
            if (price === '' || Number(price) <= 0) { r.querySelector('[data-k=price]').focus(); return toast(`Enter the price for “${name}”`, 'bad'); }
            types.push({ id: r.dataset.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + types.length)), name: titleCase(name).slice(0, 40), price: Math.round(Number(price)), section: r.querySelector('[data-k=section]').value });
          }
          upd.day_pass_types = types;
        }
        const { error } = await sb.from('gyms').update(upd).eq('id', ME.gym.id);
        if (error) return toast(errText(error), 'bad');
        Object.assign(ME.gymRow, upd); toast('Day pass prices saved', 'good');
        if (typeof redrawDayPassBtns === 'function') redrawDayPassBtns();
      });
    });
    $('dp-type-add')?.addEventListener('click', () => {
      $('dp-type-rows').insertAdjacentHTML('beforeend', dpTypeRow({ name: '', price: '', section: 'both' }));
      $('dp-type-rows').lastElementChild.querySelector('[data-k=name]').focus();
    });
    $('dp-type-rows')?.addEventListener('click', e => { const b = e.target.closest('[data-dp-del]'); if (b) b.closest('.dp-type').remove(); });
  },
};

// one row of "Other day pass prices" (056_day_pass_types.sql)
function dpTypeRow(t) {
  return `<div class="dp-type" data-id="${esc(t.id || '')}">
    <input data-k="name" maxlength="40" placeholder="e.g. Student" value="${esc(t.name || '')}" aria-label="Name">
    <select data-k="section" aria-label="Section">${[['both', 'Both sections'], ['gents', 'Gents'], ['ladies', 'Ladies']].map(([k, l]) => `<option value="${k}" ${t.section === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <input data-k="price" type="number" min="1" step="1" placeholder="Rs" value="${t.price ?? ''}" aria-label="Price">
    <button type="button" class="btn btn-ghost sm" data-dp-del aria-label="Remove">✕</button></div>`;
}

// The number of months a plan's name says ("3 Months", "6 Month", "Yearly", "1 Year"…), or null (same rule as 078_plan_lengths.sql)
function planMonthsFromName(name) {
  const n = String(name || '').toLowerCase(); let m;
  if (/\b(day|days|week|weeks|visit)\b/.test(n)) return null;
  if ((m = n.match(/(\d+)\s*-?\s*(months?|mon|mnths?|mths?|m)\b/))) return Math.min(36, +m[1]);
  if ((m = n.match(/(\d+)\s*-?\s*(years?|yrs?)\b/))) return Math.min(36, +m[1] * 12);
  if (/\b(half[ -]?year(ly)?|six[ -]?months?|semi[ -]?annual)\b/.test(n)) return 6;
  if (/\b(yearly|annual|annually|year)\b/.test(n)) return 12;
  if (/\b(quarter|quarterly|three[ -]?months?)\b/.test(n)) return 3;
  return null;
}
const lenMismatch = p => { const n = planMonthsFromName(p.name); return n && n !== (p.duration_months || 0) ? n : null; };

function planForm(p, hasSec = true) {
  const unit = !p || p.duration_months ? 'months' : 'days';
  const n = p ? (p.duration_months || p.duration_days) : 1;
  const body = openModal({ title: p ? 'Edit plan' : 'Add plan', onClose: () => route(true), body: `
    <form id="plan-form" class="form" novalidate>
      <label>Plan name *<input name="name" value="${esc(p?.name || '')}" placeholder="e.g. Monthly, 3 Months, Monthly + Trainer" required></label>
      ${hasSec ? (() => { const cur = p ? (p.section || 'both') : PLANS_TAB.sec; return `<label>For<select name="section">${[['gents', 'Gents only'], ['ladies', 'Ladies only'], ['both', 'Both sections']].map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`; })() : ''}
      <div class="grid2">
        <label>Length *<input name="n" type="number" min="1" step="1" value="${n}" required></label>
        <label>&nbsp;<select name="unit"><option value="months" ${unit === 'months' ? 'selected' : ''}>Months</option><option value="days" ${unit === 'days' ? 'selected' : ''}>Days</option></select></label>
      </div>
      <label>Fee (${GG_CONFIG.CURRENCY}) *<input name="price" type="number" min="0" step="1" value="${p ? Number(p.price) : ''}" required></label>
      <label class="check"><input type="checkbox" name="pt" ${p?.includes_pt ? 'checked' : ''}> Includes a personal trainer</label>
      ${p ? `<label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Show this plan at registration</label>` : ''}
      <p class="muted small">Changing a fee only affects new registrations and renewals. Existing members keep what they paid.</p>
      <p class="error" id="pl-err" role="alert" hidden></p>
      <div class="btn-row end">
        ${p ? '<button type="button" class="btn btn-ghost danger" id="pl-del" style="margin-right:auto">Delete plan</button>' : ''}
        <button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="pl-save">Save plan</button></div>
    </form>` });
  const form = body.querySelector('#plan-form');
  // typing "3 Months" sets the length to 3 months (unless the length was changed by hand)
  let lenTouched = false;
  form.elements.n.addEventListener('input', () => { lenTouched = true; }); form.elements.unit.addEventListener('change', () => { lenTouched = true; });
  form.elements.name.addEventListener('input', () => { const n = planMonthsFromName(form.elements.name.value); if (n && !lenTouched) { form.elements.n.value = n; form.elements.unit.value = 'months'; } });
  if (p && lenMismatch(p)) { form.elements.n.value = lenMismatch(p); form.elements.unit.value = 'months'; }
  body.querySelector('#pl-del')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (!confirmInline(btn, 'Tap again to delete')) return;
    await busy(btn, 'Deleting…', async () => {
      const { error } = await sb.from('plans').delete().eq('id', p.id);
      if (!error) { MEM.plans = null; toast(`“${p.name}” deleted`, 'good'); closeModal(); return; }
      if (error.code === '23503' || /foreign key|violates/i.test(error.message)) {
        // Members have used this plan: keep it for their history, hide it from registration
        const { error: e2 } = await sb.from('plans').update({ active: false }).eq('id', p.id);
        if (e2) return toast(errText(e2), 'bad');
        MEM.plans = null;
        toast(`“${p.name}” is on members' records, so it was hidden instead. It won't appear at registration.`, 'good');
        closeModal(); return;
      }
      toast(errText(error), 'bad');
    });
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = form.elements, err = body.querySelector('#pl-err');
    const num = Math.max(1, Math.round(Number(f.n.value || 0)));
    if (!f.name.value.trim() || !f.price.value) { err.textContent = 'Enter a name and a fee.'; err.hidden = false; return; }
    const row = {
      name: f.name.value.trim(), price: Number(f.price.value), includes_pt: f.pt.checked,
      duration_months: f.unit.value === 'months' ? num : null,
      duration_days: f.unit.value === 'months' ? num * 30 : num,
    };
    if (hasSec) row.section = f.section.value === 'both' ? null : f.section.value;
    if (p) row.active = f.active.checked; else row.gym_id = ME.gym.id;
    await busy(body.querySelector('#pl-save'), 'Saving…', async () => {
      const { error } = p ? await sb.from('plans').update(row).eq('id', p.id) : await sb.from('plans').insert(row);
      if (error) { err.textContent = errText(error); err.hidden = false; return; }
      MEM.plans = null; toast('Plan saved', 'good'); closeModal();
    });
  });
}

// =====================================================================
// Staff logins
// =====================================================================
const ROLE_NAMES = { owner: 'Administrator', manager: 'Manager', front_desk: 'Receptionist', trainer: 'Trainer', worker: 'Support staff', phone: 'Gym phone' };
// Owner manages everyone; a manager manages receptionists and trainers
const canManage = s => s.id !== ME.user.id && (ME.role === 'owner' ? s.role !== 'owner' : ['front_desk', 'trainer', 'worker'].includes(s.role));

// Logins tab of the Staff section
const LOGINS = {
  async render(el) {
    const { data: rows, error } = await sb.from('staff').select('*').order('full_name');
    const rank = { owner: 0, manager: 1, front_desk: 2, trainer: 3, phone: 4 };
    // People without a login are in Staff → People, not here
    const staff = (rows || []).filter(s => s.has_login !== false && s.role !== 'worker').sort((a, b) => rank[a.role] - rank[b.role]);
    if (error) { el.innerHTML = `<p class="error">${esc(errText(error))}</p>`; return; }
    el.innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>Staff logins</h2><button class="btn btn-primary sm" id="st-add">＋ Add login</button></div>
        <ul class="hist staff-list">${staff.map(s => `
          <li class="${s.active ? '' : 'off'}">
            <span class="who"><span class="avatar ${s.section ? 'sec-' + s.section : ''}">${esc(initials(s.full_name))}</span>
              <span><strong>${esc(s.full_name)}</strong>${s.id === ME.user.id ? ' <span class="muted small">(you)</span>' : ''}<br>
              <span class="small">${ROLE_NAMES[s.role]}${s.section ? ` · <span class="sec-txt sec-${s.section}">${SECTION_LABEL[s.section]}</span>` : isBossRole(s.role) ? ' · both sections' : s.role === 'phone' ? ' · receptionists use it with their PIN' : ''}</span>
              <span class="muted small">${s.email ? ' · ' + esc(s.email) : ''}</span></span></span>
            <span class="row-end">${canManage(s) ? `<label class="acc-switch" title="${s.active ? 'Turn off this login' : 'Turn this login back on'}">
                <input type="checkbox" data-acc="${s.id}" ${s.active ? 'checked' : ''}><span class="track"></span><span class="acc-lbl">${s.active ? 'Access on' : 'Access off'}</span></label>`
                : s.active ? '' : '<span class="pill pill-red">Access off</span>'}
              ${canManage(s) ? `<button class="btn btn-ghost sm" data-edit="${s.id}">Manage</button>` : ''}</span>
          </li>`).join('')}</ul>
        <p class="muted small">Managers run both sections at any time, give discounts, approve registrations, edit plans and fees, and manage receptionists and trainers.
          Receptionists only see their own section, during its hours (set in Settings).${ME.role === 'manager' ? ' Only the administrator can add or change managers.' : ''}</p>
      </div>`;
    el.querySelector('#st-add').addEventListener('click', addStaffForm);
    el.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => manageStaff(staff.find(s => s.id === b.dataset.edit))));
    // Quick on/off: an "off" login can't open the app (they're signed out within a couple of minutes); their records stay
    el.querySelectorAll('[data-acc]').forEach(cb => cb.addEventListener('change', async () => {
      const s = staff.find(x => x.id === cb.dataset.acc), on = cb.checked;
      if (!on && !confirm(`Turn off ${s.full_name}'s access? They won't be able to use the app until you turn it back on. Their records stay.`)) { cb.checked = true; return; }
      cb.disabled = true;
      const { error } = await sb.from('staff').update({ active: on }).eq('id', s.id);
      cb.disabled = false;
      if (error) { cb.checked = !on; return toast(errText(error), 'bad'); }
      s.active = on;
      const li = cb.closest('li'); li.classList.toggle('off', !on); li.querySelector('.acc-lbl').textContent = on ? 'Access on' : 'Access off';
      toast(on ? `${s.full_name} can use the app again` : `${s.full_name}'s access is off`, on ? 'good' : '');
      if (typeof STAFF_NAMES !== 'undefined') STAFF_NAMES = null;
    }));
  },
};
const renderLogins = el => LOGINS.render(el);

function staffFields(s = {}) {
  const role = s.role || 'front_desk';
  const roles = ME.role === 'owner' ? ['manager', 'front_desk', 'trainer', 'phone'] : ['front_desk', 'trainer'];
  return `
    <div class="grid2">
      <label>Role<select name="role">${roles.map(r => `<option value="${r}" ${role === r ? 'selected' : ''}>${ROLE_NAMES[r]}</option>`).join('')}</select></label>
      <label>Section<select name="section" ${role === 'manager' || role === 'phone' ? 'disabled' : ''}>
        <option value="gents" ${s.section === 'gents' ? 'selected' : ''}>Gents</option>
        <option value="ladies" ${s.section === 'ladies' ? 'selected' : ''}>Ladies</option>
        <option value="" ${(role !== 'front_desk' && !s.section) ? 'selected' : ''}>Both sections</option></select></label>
    </div>
    ${ME.role === 'owner' ? `<p class="hint small" data-phone-note ${role === 'phone' ? '' : 'hidden'}>For a phone that stays at the gym. It shows gents members in gents timing and ladies members in ladies timing, with messages, check-ins and member IDs. For payments and registrations, a receptionist enters her own PIN on it.</p>` : ''}`;
}
// Managers always cover both sections
function wireRoleSection(form) {
  const sync = () => {
    const ph = form.role.value === 'phone', mgr = form.role.value === 'manager' || ph;
    const note = form.querySelector('[data-phone-note]'); if (note) note.hidden = !ph;
    form.section.disabled = mgr;
    if (mgr) form.section.value = '';
  };
  form.role.addEventListener('change', sync); sync();
}

// Call the staff-login function with a fresh login token (phones pause the app in the
// background, so the saved token can be out of date); retry once if it was refused.
async function invokeStaffAdmin(payload) {
  const call = async () => {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return { data: null, error: { name: 'NoSession', context: { status: 401, json: async () => ({ error: 'Your login has expired.' }) } } };
    return sb.functions.invoke('gym-staff-admin', { body: payload, headers: { Authorization: `Bearer ${session.access_token}` } });
  };
  let res = await call();
  if (res.error?.context?.status === 401) {
    const { error: rErr } = await sb.auth.refreshSession();
    if (!rErr) res = await call();
    if (rErr || res.error?.context?.status === 401) {
      // The saved login can't be renewed: ask for a fresh login instead of failing silently
      let detail = '';
      try { detail = (await res.error.context.json())?.error || ''; } catch (_) {}
      res.loginExpired = true; res.detail = detail || rErr?.message || '';
    }
  }
  return res;
}

// Turn a server-function failure into a clear message
async function fnError(error, data) {
  if (data?.error) return esc(ownerWord(data.error));
  let body = null, status = error?.context?.status;
  try { body = await error.context.json(); } catch (_) {}
  const msg = ownerWord(body?.error || body?.message || body?.msg || '');
  if (status === 404 || /requested function was not found/i.test(msg))
    return 'The staff-login function isn’t in Supabase (code 404). Deploy <b>gym-staff-admin</b> (see the setup steps).';
  if (error?.name === 'FunctionsFetchError' || error?.name === 'FunctionsRelayError' || status === 503 || /boot|worker/i.test(msg))
    return 'The staff-login function couldn’t start' + (status ? ` (code ${status})` : '') + '. In Supabase → Edge Functions → <b>gym-staff-admin</b> → Code, check it shows the function code (starting with “// gym-staff-admin”), not SQL. Paste the function file again and Deploy.';
  if (status === 401 && /jwt|token|authoriz/i.test(msg))
    return 'Supabase blocked the request before it reached the function (' + esc(msg) + '). In Supabase → Edge Functions → gym-staff-admin → Details, turn <b>off</b> “Verify JWT” / “Enforce JWT verification”, save, and try again.';
  return esc(msg || errText(error)) + (status ? ` (code ${status})` : '');
}

const phoneErr = e => /enum|staff_role|invalid input value/i.test(e?.message || '') ? 'Run 104_gym_phone.sql in Supabase first.' : errText(e);
function addStaffForm() {
  const body = openModal({ title: 'Add a staff login', onClose: () => route(true), body: `
    <form id="st-form" class="form" novalidate autocomplete="off">
      <label>Full name *<input name="full_name" required placeholder="e.g. Sana Bibi"></label>
      ${staffFields()}
      <label>Login email *<input name="email" type="email" inputmode="email" autocapitalize="none" spellcheck="false" required placeholder="name@example.com" autocomplete="off"></label>
      <label>Password *<input name="password" type="text" minlength="8" required placeholder="At least 8 characters" autocomplete="new-password"></label>
      <p class="muted small">Give these details to the staff member. They log in on the same page as you.</p>
      <p class="error" id="st-err" role="alert" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="st-save">Create login</button></div>
    </form>` });
  const form = body.querySelector('#st-form');
  wireRoleSection(form);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = form.elements, err = body.querySelector('#st-err');
    const fail = m => { err.innerHTML = m; err.hidden = false; };
    if (f.role.value === 'front_desk' && !f.section.value) return fail('Choose Gents or Ladies for a receptionist.');
    await busy(body.querySelector('#st-save'), 'Creating…', async () => {
      const res = await invokeStaffAdmin({
        action: 'create', full_name: titleCase(f.full_name.value), email: f.email.value.replace(/\s+/g, '').toLowerCase(), password: f.password.value,
        ...(f.role.value === 'phone' ? { role: 'front_desk', section: 'gents' } : { role: f.role.value, section: f.role.value === 'manager' ? null : (f.section.value || null) }) });
      const { data, error } = res;
      if (res.loginExpired) return fail(`Your login needs refreshing${res.detail ? ` <span class="muted small">(${esc(res.detail)})</span>` : ''}. <button type="button" class="btn btn-primary sm" onclick="logout()">Log in again</button>`);
      if (error || data?.error) return fail(await fnError(error, data));
      if (f.role.value === 'phone') {        // the login is made as a receptionist, then becomes the phone; if that fails it is switched off, not left open
        const { error: e2 } = await sb.from('staff').update({ role: 'phone' }).eq('id', data.id);
        if (e2) { await sb.from('staff').update({ active: false }).eq('id', data.id); return fail(`${phoneErr(e2)} The login was made but its access is off: open it in the list, choose Gym phone and turn access on.`); }
      }
      toast(`Login created for ${titleCase(f.full_name.value)}`, 'good'); closeModal();
    });
  });
}

function manageStaff(s) {
  const body = openModal({ title: esc(s.full_name), onClose: () => route(true), body: `
    <form id="ms-form" class="form" novalidate>
      <label>Full name<input name="full_name" value="${esc(s.full_name)}"></label>
      ${staffFields(s)}
      <label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Access on <span class="muted small">(turn off when someone leaves; their records stay)</span></label>
      <p class="error" id="ms-err" role="alert" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ms-save">Save</button></div>
    </form>
    ${s.role === 'front_desk' ? '<div id="ms-pin"></div>' : ''}
    ${s.role === 'phone' ? '<p class="muted small">To change the password, use Change password in the menu on the gym phone.</p>' : ''}
    <form id="pw-form" class="form pw-form" novalidate autocomplete="off" ${s.role === 'phone' ? 'hidden' : ''}>
      <h3 class="sub-h">Set a new password</h3>
      <div class="inline-form"><input name="password" type="text" minlength="8" placeholder="New password (8+ characters)" autocomplete="new-password" aria-label="New password">
      <button class="btn btn-ghost sm" id="pw-save">Change</button></div>
    </form>` });
  if (s.role === 'front_desk') gpPinBox(s, body.querySelector('#ms-pin'));
  const form = body.querySelector('#ms-form');
  wireRoleSection(form);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = form.elements, err = body.querySelector('#ms-err');
    if (f.role.value === 'front_desk' && !f.section.value) { err.textContent = 'Choose Gents or Ladies for a receptionist.'; err.hidden = false; return; }
    await busy(body.querySelector('#ms-save'), 'Saving…', async () => {
      const { error } = await sb.from('staff').update({ full_name: f.full_name.value.trim(), role: f.role.value, section: f.section.value || null, active: f.active.checked }).eq('id', s.id);
      if (error) { err.textContent = f.role.value === 'phone' ? phoneErr(error) : errText(error); err.hidden = false; return; }
      toast('Saved', 'good'); closeModal();
    });
  });
  body.querySelector('#pw-form').addEventListener('submit', async e => {
    e.preventDefault();
    const pw = e.target.password.value;
    if (pw.length < 8) return toast('The password must be at least 8 characters.', 'bad');
    await busy(body.querySelector('#pw-save'), 'Saving…', async () => {
      const res = await invokeStaffAdmin({ action: 'reset_password', id: s.id, password: pw });
      const { data, error } = res;
      if (res.loginExpired) return toast('Your login needs refreshing. Log out and log in again, then retry.', 'bad');
      if (error || data?.error) return toast((await fnError(error, data)).replace(/<[^>]+>/g, ''), 'bad');
      e.target.reset(); toast(`New password set for ${s.full_name}`, 'good');
    });
  });
}

// =====================================================================
// Settings: section timings, approval, gym name
// =====================================================================
let SETTINGS_TAB = 'timings';
VIEWS.settings = {
  title: 'Settings',
  async render(el) {
    const { data: g, error } = await sb.from('gyms').select('*').eq('id', ME.gym.id).single();
    if (error) { el.innerHTML = `<p class="error">${esc(errText(error))}</p>`; return; }
    const owner = ME.role === 'owner';
    if (typeof SETTINGS_JUMP !== 'undefined' && SETTINGS_JUMP) { SETTINGS_TAB = SETTINGS_JUMP === 'notif' ? 'notif' : SETTINGS_JUMP; SETTINGS_JUMP = null; }
    const TABS = [['timings', 'Timings'], ['desk', 'Front desk'], ...(owner ? [['gym', 'Gym details'], ['notif', 'Notifications'], ['supervisor', 'Medical supervisor'], ['public', 'Public page'], ['space', 'Space used']] : []), ...(ME.role === 'owner' || ME.role === 'manager' ? [['bio', 'Biometric'], ['plus', 'Giants Plus']] : [])];
    if (!TABS.some(([k]) => k === SETTINGS_TAB)) SETTINGS_TAB = 'timings';
    el.innerHTML = `
      <div class="seg seg-scroll set-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" data-stab="${k}" aria-selected="${k === SETTINGS_TAB}">${l}</button>`).join('')}</div>
      <section class="set-pane" data-pane="timings">${timingsPanel(g)}</section>
      <form id="set-form" class="settings">
        <section class="set-pane" data-pane="desk">
          ${owner ? '' : '<p class="hint small">As manager you can change the timings. Only the administrator can change these switches and the gym details.</p>'}
          <div class="panel" id="practice-box"><h2>Training accounts</h2><p class="muted">Loading…</p></div>
          ${'desk_sees_all_plans' in g ? `<div class="panel">
            <h2>Plans for receptionists</h2>
            <label class="switch"><input type="checkbox" name="desk_sees_all_plans" ${g.desk_sees_all_plans ? 'checked' : ''} ${owner ? '' : 'disabled'}>
              <span class="track"></span><span><strong>Receptionists can see both Gents and Ladies plans</strong><br>
              <span class="muted small">When off, the gents receptionist sees only Gents plans and the ladies receptionist only Ladies plans (plus plans for both sections).</span></span></label>
          </div>` : ''}
          <div class="panel">
            <h2>This computer</h2>
            <label class="switch"><input type="checkbox" id="shared-laptop" ${typeof isSharedLaptop === 'function' && isSharedLaptop() ? 'checked' : ''}>
              <span class="track"></span><span><strong>This is the reception laptop</strong><br>
              <span class="muted small">On this computer only, a receptionist is logged out when her shift ends (from her roster, or her section’s timing if she has no roster). She sees a warning 10 minutes before. Phones and other computers aren’t affected. Turn this on while you’re logged in on the reception laptop.</span></span></label>
          </div>
          <div class="panel">
            <h2>Renewals</h2>
            <label class="switch"><input type="checkbox" name="renew_paper_required" ${g.renew_paper_required !== false ? 'checked' : ''} ${owner ? '' : 'disabled'}>
              <span class="track"></span><span><strong>Receptionists must enter the paper receipt number</strong><br>
              <span class="muted small">When on, a renewal can’t be saved without the gym receipt no. from the paper receipt. You and managers can still leave it blank.${'renew_paper_required' in g ? '' : ' <b class="warn-text">Run 053_renew_paper_required.sql in Supabase to be able to switch it off.</b>'}</span></span></label>
          </div>
          <div class="panel">
            <h2>New registrations</h2>
            <label class="switch"><input type="checkbox" name="require_approval" ${g.require_approval ? 'checked' : ''} ${owner ? '' : 'disabled'}>
              <span class="track"></span><span><strong>I approve every new registration</strong><br>
              <span class="muted small">When on, members registered by receptionists stay “Awaiting approval” until you or a manager approve them. When off, they're active straight away.</span></span></label>
          </div>
          <div class="panel">
            <h2>WhatsApp community</h2>
            <p class="muted small">New members get an invite to this link from the registration receipt and their member page.</p>
            ${'whatsapp_community_url' in g ? `<label>Community link<input name="community" type="url" value="${esc(g.whatsapp_community_url || GG_CONFIG.COMMUNITY_URL || '')}" placeholder="https://chat.whatsapp.com/..." ${owner ? '' : 'disabled'}></label>`
              : `<p><a href="${esc(GG_CONFIG.COMMUNITY_URL)}" target="_blank" rel="noopener">${esc(GG_CONFIG.COMMUNITY_URL)}</a></p><p class="muted small">To change it here, run <b>008_community_link.sql</b> in Supabase.</p>`}
          </div>
          ${owner ? '<div class="btn-row end"><button class="btn btn-primary set-save">Save</button></div>' : ''}
        </section>
        <section class="set-pane" data-pane="gym">
          <div class="panel" ${owner ? '' : 'hidden'}>
            <h2>Gym</h2>
            <div class="grid2">
              <label>Gym name<input name="name" value="${esc(g.name)}"></label>
              <label>Phone<input name="phone" value="${esc(g.phone || '')}"></label>
            </div>
            <label>Address<input name="address" value="${esc(g.address || '')}"></label>
          </div>
          <div class="btn-row end"><button class="btn btn-primary set-save">Save</button></div>
        </section>
      </form>
      ${owner ? `<section class="set-pane" data-pane="notif"><div class="panel settings" id="notif-settings"><h2>Notifications</h2><p class="muted">Loading…</p></div></section>
        <section class="set-pane" data-pane="supervisor">${supervisorPanel(g)}</section>
        <section class="set-pane" data-pane="public">${webPhotosPanel(g)}${publicPanel(g)}</section>
        <section class="set-pane" data-pane="space" id="space-box"></section>` : ''}
      ${ME.role === 'owner' || ME.role === 'manager' ? '<section class="set-pane" data-pane="bio" id="bio-box"></section><section class="set-pane" data-pane="plus" id="plus-box"></section>' : ''}`;
    const show = k => {
      SETTINGS_TAB = k;
      el.querySelectorAll('[data-stab]').forEach(b => b.setAttribute('aria-selected', b.dataset.stab === k));
      el.querySelectorAll('.set-pane').forEach(p => { p.hidden = p.dataset.pane !== k; });
      if (k === 'bio' && $('bio-box') && !$('bio-box').dataset.done && typeof drawBioPanel === 'function') { $('bio-box').dataset.done = '1'; drawBioPanel($('bio-box')); }
      if (k === 'space' && $('space-box') && !$('space-box').dataset.done && typeof drawSpacePanel === 'function') { $('space-box').dataset.done = '1'; drawSpacePanel($('space-box')); }
      if (k === 'plus' && $('plus-box') && !$('plus-box').dataset.done && typeof drawPlusPanel === 'function') { $('plus-box').dataset.done = '1'; drawPlusPanel($('plus-box')); }
    };
    el.querySelectorAll('[data-stab]').forEach(b => b.addEventListener('click', () => show(b.dataset.stab)));
    show(SETTINGS_TAB);
    drawPracticePanel($('practice-box'));
    wireTimings(g); wireSupervisor(g); wirePublic(g); wireWebPhotos();
    if ($('notif-settings')) drawNotifSettings($('notif-settings'));
    const form = el.querySelector('#set-form');
    el.querySelector('#shared-laptop')?.addEventListener('change', e => {
      setSharedLaptop(e.target.checked);
      toast(e.target.checked ? 'This computer is now the reception laptop' : 'This computer is no longer the reception laptop', 'good');
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!owner) return;
      const f = form.elements;
      await busy(e.submitter || form.querySelector('.set-save'), 'Saving…', async () => {
        const upd = {};
        if (f.community) {
          const link = f.community.value.trim();
          if (link && !/^https:\/\/chat\.whatsapp\.com\//.test(link)) return toast('The community link should start with https://chat.whatsapp.com/', 'bad');
          upd.whatsapp_community_url = link || null;
        }
        if (f.desk_sees_all_plans) upd.desk_sees_all_plans = f.desk_sees_all_plans.checked;
        if (f.renew_paper_required && 'renew_paper_required' in g) upd.renew_paper_required = f.renew_paper_required.checked;
        Object.assign(upd, { require_approval: f.require_approval.checked,
          name: f.name.value.trim() || g.name, phone: f.phone.value.trim() || null, address: f.address.value.trim() || null });
        const { error } = await sb.from('gyms').update(upd).eq('id', ME.gym.id);
        if (error) return toast(errText(error), 'bad');
        Object.assign(ME.gymRow, upd); if (upd.name) $('gym-name').textContent = upd.name;
        toast('Settings saved', 'good');
      });
    });
  },
};

/* ---------- Section timings: several per day, summer and winter ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function hoursState(g) {
  const H = JSON.parse(JSON.stringify(g.section_hours || {}));
  const legacy = s => g[s + '_open'] && g[s + '_close'] ? [[g[s + '_open'].slice(0, 5), g[s + '_close'].slice(0, 5)]] : [];
  H.mode = H.mode || 'auto'; H.summer_from = H.summer_from || '04-01'; H.winter_from = H.winter_from || '10-15';
  for (const season of ['summer', 'winter']) {
    H[season] = H[season] || {};
    for (const s of ['gents', 'ladies']) if (!Array.isArray(H[season][s])) H[season][s] = legacy(s);
  }
  return H;
}
function seasonNow(H) {
  if (H.mode === 'summer' || H.mode === 'winter') return H.mode;
  const d = todayISO().slice(5), a = H.summer_from || '04-01', b = H.winter_from || '10-15';
  return (a <= b ? d >= a && d < b : d >= a || d < b) ? 'summer' : 'winter';
}
function timingsPanel(g) {
  const ok = 'section_hours' in g;
  return `<form class="panel settings" id="hrs-form" novalidate>
    <h2>Section timings</h2>
    <p class="muted small">Receptionists can use the app only during their section’s timings. Add a second timing for a break in the day (e.g. Gents 6 am – 11 am and 4 pm – 11 pm). Timings past midnight work too. A section with no timings has no limit. You can always use the app. The public page shows the timings in use.</p>
    ${ok ? '' : '<p class="hint small">Run <b>033_seasonal_timings.sql</b> in Supabase to add second timings and summer / winter timings. Until then only the first Gents and Ladies timing is saved.</p>'}
    <div id="hrs-body"></div>
    <div class="btn-row end"><button class="btn btn-primary" id="hrs-save">Save timings</button></div>
  </form>`;
}
function wireTimings(g) {
  const f = $('hrs-form'); if (!f) return;
  const ok = 'section_hours' in g, H = hoursState(g);
  let edit = seasonNow(H);
  const dateSel = (k, v) => { const [m, d] = (v || '04-01').split('-').map(Number);
    return `<span class="md-pick"><select data-md="${k}:d" aria-label="Day">${Array.from({ length: 31 }, (_, i) => `<option ${i + 1 === d ? 'selected' : ''}>${i + 1}</option>`).join('')}</select>
      <select data-md="${k}:m" aria-label="Month">${MONTHS.map((n, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${n}</option>`).join('')}</select></span>`; };
  const draw = () => {
    const now = seasonNow(H);
    $('hrs-body').innerHTML = `
      ${ok ? `<div class="season-box">
        <span class="lbl">Which timings are in use</span>
        <div class="seg" role="radiogroup">${[['auto', 'By date'], ['summer', 'Summer now'], ['winter', 'Winter now']].map(([k, l]) => `<label><input type="radio" name="mode" value="${k}" ${H.mode === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        ${H.mode === 'auto' ? `<div class="season-dates"><label>☀️ Summer timings from ${dateSel('summer_from', H.summer_from)}</label><label>❄️ Winter timings from ${dateSel('winter_from', H.winter_from)}</label></div>` : ''}
        <p class="small" style="margin:.5rem 0 0">In use today: <b>${now === 'summer' ? '☀️ Summer' : '❄️ Winter'} timings</b></p>
      </div>
      <div class="seg season-tabs">${['summer', 'winter'].map(k => `<button type="button" data-ed="${k}" aria-selected="${edit === k}">${k === 'summer' ? '☀️ Summer timings' : '❄️ Winter timings'}${k === now ? ' <small>(in use)</small>' : ''}</button>`).join('')}</div>` : ''}
      ${['gents', 'ladies'].map(s => { const list = H[edit][s]; return `<div class="slot-card">
        <div class="slot-head"><span class="sec-badge sec-${s}">${SECTION_LABEL[s]}</span>${list.length ? '' : '<span class="muted small">No limit</span>'}</div>
        ${list.map((r, i) => `<div class="slot-row"><span class="slot-n">${i + 1}</span>
          <label>Opens<input type="time" data-slot="${s}:${i}:0" value="${esc(r[0] || '')}"></label>
          <label>Closes<input type="time" data-slot="${s}:${i}:1" value="${esc(r[1] || '')}"></label>
          <button type="button" class="icon-btn sm danger" data-del="${s}:${i}" aria-label="Remove this timing">✕</button></div>`).join('')}
        ${list.length < (ok ? 3 : 1) ? `<button type="button" class="btn btn-ghost sm" data-add="${s}">+ ${list.length ? 'Add another timing' : 'Add a timing'}</button>` : ''}
      </div>`; }).join('')}
      ${ok ? `<button type="button" class="btn btn-ghost sm" id="hrs-copy">Copy ${edit === 'summer' ? 'summer' : 'winter'} timings to ${edit === 'summer' ? 'winter' : 'summer'}</button>` : ''}`;
    $('hrs-body').querySelectorAll('[name=mode]').forEach(r => r.addEventListener('change', () => { H.mode = r.value; draw(); }));
    $('hrs-body').querySelectorAll('[data-md]').forEach(x => x.addEventListener('change', () => {
      const [k] = x.dataset.md.split(':'), d = $('hrs-body').querySelector(`[data-md="${k}:d"]`).value, m = $('hrs-body').querySelector(`[data-md="${k}:m"]`).value;
      H[k] = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; draw();
    }));
    $('hrs-body').querySelectorAll('[data-ed]').forEach(b => b.addEventListener('click', () => { edit = b.dataset.ed; draw(); }));
    $('hrs-body').querySelectorAll('[data-slot]').forEach(i => i.addEventListener('input', () => { const [s, n, k] = i.dataset.slot.split(':'); H[edit][s][n][k] = i.value; }));
    $('hrs-body').querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { const [s, n] = b.dataset.del.split(':'); H[edit][s].splice(n, 1); draw(); }));
    $('hrs-body').querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => { const l = H[edit][b.dataset.add]; l.push(l.length ? [l[l.length - 1][1] || '', ''] : ['', '']); draw(); }));
    $('hrs-copy')?.addEventListener('click', () => { const other = edit === 'summer' ? 'winter' : 'summer'; H[other] = JSON.parse(JSON.stringify(H[edit])); toast(`Copied to ${other}`, 'good'); });
  };
  draw();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    for (const season of ['summer', 'winter']) for (const s of ['gents', 'ladies']) {
      const list = H[season][s];
      if (list.some(r => !r[0] || !r[1])) return toast(`${season === 'summer' ? 'Summer' : 'Winter'} · ${SECTION_LABEL[s]}: set both the opening and closing time, or remove that timing.`, 'bad');
      if (list.some(r => r[0] === r[1])) return toast(`${SECTION_LABEL[s]}: opening and closing can’t be the same time.`, 'bad');
      list.sort((a, b) => a[0].localeCompare(b[0]));
    }
    await busy($('hrs-save'), 'Saving…', async () => {
      const cur = seasonNow(H), first = s => H[cur][s][0] || [null, null];
      const upd = ok ? { section_hours: H, gents_open: null, gents_close: null, ladies_open: null, ladies_close: null }
        : { gents_open: first('gents')[0], gents_close: first('gents')[1], ladies_open: first('ladies')[0], ladies_close: first('ladies')[1] };
      const { error } = await sb.from('gyms').update(upd).eq('id', ME.gym.id);
      if (error) return toast(errText(error), 'bad');
      Object.assign(ME.gymRow, upd); toast('Timings saved', 'good'); draw();
    });
  });
}

/* ---------- Medical supervisor details (printed on approved workout plans) ---------- */
const SUP_DEFAULT = { name: 'Dr Hammad', title: 'Medical supervisor',
  credentials: 'MBBS\nPG Diploma in Pain Medicine\nCertified Personal Trainer\nCertified Nutritionist',
  clinic: 'Dr Rasheed Wellness Clinic', clinic_address: '', clinic_phone: '', consult_phone: '', reg_no: '', signature: '', clinic_logo: true };
const SIG_OK = v => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v || '');
const supervisorOf = g => ({ ...SUP_DEFAULT, ...((g || {}).supervisor || {}) });
function supervisorPanel(g) {
  if (!('supervisor' in g)) return `<div class="panel settings" style="margin-top:1.25rem"><h2>Medical supervisor</h2><p class="hint small">Run <b>031_supervisor_details.sql</b> in Supabase to set the name, credentials and clinic printed on workout plans.</p></div>`;
  const S = supervisorOf(g);
  return `<form class="panel settings form" id="sup-form" novalidate>
    <div class="panel-head"><h2>Medical supervisor</h2><button type="button" class="btn btn-ghost sm" id="sup-import">Import from clinic app</button></div>
    <p class="muted small">Printed on every approved workout plan: your signature, credentials, clinic logo and details, and a line inviting members to contact you for a consultation.</p>
    <div class="grid2">
      <label>Name<input name="name" value="${esc(S.name)}"></label>
      <label>Title<input name="title" value="${esc(S.title)}"></label>
    </div>
    <label>Credentials <span class="muted small">(one per line)</span><textarea name="credentials" rows="4">${esc(S.credentials)}</textarea></label>
    <label>Registration no. <span class="muted small">(optional, e.g. PMDC)</span><input name="reg_no" value="${esc(S.reg_no)}"></label>
    <div class="grid2">
      <label>Clinic<input name="clinic" value="${esc(S.clinic)}"></label>
      <label>Clinic phone<input name="clinic_phone" type="tel" value="${esc(S.clinic_phone)}"></label>
    </div>
    <label>Clinic address<input name="clinic_address" value="${esc(S.clinic_address)}"></label>
    <label>Number for consultations <span class="muted small">(“For a quick consultation, contact … at …”)</span><input name="consult_phone" type="tel" value="${esc(S.consult_phone)}" placeholder="03xx xxxxxxx"></label>
    <label class="check"><input type="checkbox" name="clinic_logo" ${S.clinic_logo !== false ? 'checked' : ''}> Show the clinic logo on plans</label>
    <div class="sup-sig"><span class="lbl">Signature</span>
      <div id="sup-sig-prev" class="sup-sig-prev">${SIG_OK(S.signature) ? `<img src="${S.signature}" alt="Signature">` : '<span class="muted small">No signature yet. Import it from the clinic app, or upload a photo of it on white paper.</span>'}</div>
      <div class="btn-row"><label class="btn btn-ghost sm">Upload photo<input type="file" accept="image/*" id="sup-sig-file" hidden></label>
        <button type="button" class="btn btn-ghost sm danger" id="sup-sig-del" ${SIG_OK(S.signature) ? '' : 'hidden'}>Remove</button></div>
      <input type="hidden" name="signature" value="${esc(SIG_OK(S.signature) ? S.signature : '')}">
    </div>
    <div class="btn-row end"><button class="btn btn-primary" id="sup-save">Save</button></div>
  </form>`;
}
function wireSupervisor(g) {
  const f = $('sup-form'); if (!f) return;
  const setSig = src => {
    f.elements.signature.value = src || '';
    $('sup-sig-prev').innerHTML = src ? `<img src="${src}" alt="Signature">` : '<span class="muted small">No signature.</span>';
    $('sup-sig-del').hidden = !src;
  };
  $('sup-sig-del').addEventListener('click', () => setSig(''));
  $('sup-sig-file').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try { setSig(await cleanSignature(file)); toast('Signature ready. Tap Save.', 'good'); } catch (err) { toast(errText(err), 'bad'); }
  });
  $('sup-import').addEventListener('click', () => importFromClinic(f, setSig));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = Object.fromEntries(['name', 'title', 'credentials', 'reg_no', 'clinic', 'clinic_phone', 'clinic_address', 'consult_phone', 'signature'].map(k => [k, f.elements[k].value.trim()]));
    v.clinic_logo = f.elements.clinic_logo.checked;
    await busy($('sup-save'), 'Saving…', async () => {
      const { error } = await sb.from('gyms').update({ supervisor: v }).eq('id', ME.gym.id);
      if (error) return toast(errText(error), 'bad');
      ME.gymRow.supervisor = v; toast('Saved. New PDFs will show these details.', 'good');
    });
  });
}

// Photo of a signature on white paper -> clean see-through ink (same method as the clinic app)
async function cleanSignature(file){
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d", {willReadFrequently:true});
  ctx.drawImage(bmp, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h), px = img.data;
  // Paper brightness varies across a photo, so compare each pixel with the brightness around it
  let clear = 0; for(let i = 3; i < px.length; i += 4) if(px[i] < 250) clear++;
  const seeThrough = clear > w * h * 0.05;   // already cut out (e.g. a cleaned PNG): keep every stroke
  const lum = new Float32Array(w * h);
  for(let i = 0; i < w * h; i++){
    const a = px[i*4+3] / 255;   // a see-through image counts as white paper
    lum[i] = (0.299 * px[i*4] + 0.587 * px[i*4+1] + 0.114 * px[i*4+2]) * a + 255 * (1 - a);
  }
  const cell = Math.max(16, Math.round(Math.max(w, h) / 24)), cw = Math.ceil(w / cell), ch = Math.ceil(h / cell);
  const paper = new Float32Array(cw * ch);
  for(let cy = 0; cy < ch; cy++) for(let cx = 0; cx < cw; cx++){
    const vals = [];
    for(let y = cy * cell; y < Math.min(h, (cy + 1) * cell); y += 2) for(let x = cx * cell; x < Math.min(w, (cx + 1) * cell); x += 2) vals.push(lum[y * w + x]);
    vals.sort((a, b) => a - b); paper[cy * cw + cx] = vals[Math.floor(vals.length * 0.8)] || 255;
  }
  // 1. How dark each pixel is compared with the paper around it
  const A = new Float32Array(w * h);
  for(let y = 0; y < h; y++) for(let x = 0; x < w; x++){
    const i = y * w + x, bg = paper[Math.floor(y / cell) * cw + Math.floor(x / cell)];
    A[i] = Math.max(0, Math.min(1, (bg - lum[i] - 25) / Math.max(40, bg * 0.45)));
  }
  // 2. Group the ink into connected strokes, so scanner edges and watermarks can be left out
  const lab = new Int32Array(w * h), comps = [], stack = [];
  for(let start = 0; start < w * h; start++){
    if(A[start] <= 0.3 || lab[start]) continue;
    const c = {id: comps.length + 1, n: 0, x0: w, y0: h, x1: 0, y1: 0};
    lab[start] = c.id; stack.push(start);
    while(stack.length){
      const i = stack.pop(), x = i % w, y = (i - x) / w;
      c.n++; if(x < c.x0) c.x0 = x; if(x > c.x1) c.x1 = x; if(y < c.y0) c.y0 = y; if(y > c.y1) c.y1 = y;
      for(let dy = -1; dy <= 1; dy++) for(let dx = -1; dx <= 1; dx++){
        const nx = x + dx, ny = y + dy; if(nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx; if(!lab[j] && A[j] > 0.3){ lab[j] = c.id; stack.push(j); }
      }
    }
    comps.push(c);
  }
  // Scanner edges are long thin strips along a side of the photo; leave those out
  const edge = Math.max(3, Math.round(Math.min(w, h) * 0.01));
  const isEdgeStrip = c => {
    const touches = c.x0 <= edge || c.y0 <= edge || c.x1 >= w - 1 - edge || c.y1 >= h - 1 - edge;
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    return touches && ((bw > w * 0.4 && bh < h * 0.08) || (bh > h * 0.4 && bw < w * 0.08));
  };
  let cands = comps.filter(c => c.n >= 20 && (seeThrough || !isEdgeStrip(c)));
  if(!cands.length) cands = comps.filter(c => c.n >= 20);
  if(!cands.length) throw new Error("No signature found in that photo. Use a dark pen on white paper.");
  // The signature is the biggest stroke plus anything close to it (dots, separate letters)
  const main = cands.reduce((a, b) => b.n > a.n ? b : a);
  const grow = Math.max(main.x1 - main.x0, main.y1 - main.y0) * 0.3;
  const keep = seeThrough ? new Set(cands.map(c => c.id)) : new Set(cands.filter(c => c.x1 >= main.x0 - grow && c.x0 <= main.x1 + grow && c.y1 >= main.y0 - grow && c.y0 <= main.y1 + grow).map(c => c.id));
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for(const c of comps) if(keep.has(c.id)){ minX = Math.min(minX, c.x0); minY = Math.min(minY, c.y0); maxX = Math.max(maxX, c.x1); maxY = Math.max(maxY, c.y1); }
  // 3. One even ink colour, taken from the darkest part of the signature
  let ir = 0, ig = 0, ib = 0, cnt = 0;
  for(let i = 0; i < w * h; i++) if(keep.has(lab[i]) && A[i] > 0.6){ ir += px[i*4]; ig += px[i*4+1]; ib += px[i*4+2]; cnt++; }
  const k = cnt ? 0.6 / cnt : 0;
  const ink = cnt ? [ir * k, ig * k, ib * k].map(Math.round) : [20, 20, 30];
  // 4. Keep the signature (faint pen strokes made solid, edges kept smooth), clear everything else
  for(let y = 0; y < h; y++) for(let x = 0; x < w; x++){
    const i = y * w + x;
    let a = Math.min(1, A[i] / 0.55);
    if(lab[i] && !keep.has(lab[i])) a = 0;
    if(x < minX - 3 || x > maxX + 3 || y < minY - 3 || y > maxY + 3) a = 0;
    px[i*4] = ink[0]; px[i*4+1] = ink[1]; px[i*4+2] = ink[2];
    px[i*4+3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  const pad = 6; minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad); maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
  const cw2 = maxX - minX + 1, ch2 = maxY - minY + 1, s2 = Math.min(1, 220 / ch2, 700 / cw2);
  const out = document.createElement("canvas"); out.width = Math.round(cw2 * s2); out.height = Math.round(ch2 * s2);
  out.getContext("2d").drawImage(cv, minX, minY, cw2, ch2, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

// Sign in to the clinic app once (nothing is kept) and copy the doctor's details and signature
function importFromClinic(f, setSig) {
  if (!GG_CONFIG.CLINIC_URL) return toast('The clinic app isn’t linked.', 'bad');
  const body = openModal({ title: 'Import from clinic app', body: `
    <form id="ci-form" class="form" novalidate autocomplete="off">
      <p class="muted" style="margin-top:0">Sign in with your <b>Dr Rasheed Wellness Clinic</b> app login. The app reads your name, qualifications, clinic address, phone and signature once, then signs out. Your clinic password isn’t saved.</p>
      <label>Clinic app email<input name="email" type="email" autocomplete="off" required></label>
      <label>Clinic app password<input name="pw" type="password" autocomplete="off" required></label>
      <p class="error" id="ci-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ci-go">Import</button></div>
    </form>` });
  body.querySelector('#ci-form').addEventListener('submit', async e => {
    e.preventDefault();
    const err = body.querySelector('#ci-err'); err.hidden = true;
    const em = e.target.email.value.trim(), pw = e.target.pw.value;
    if (!em || !pw) { err.textContent = 'Enter the email and password.'; err.hidden = false; return; }
    await busy($('ci-go'), 'Importing…', async () => {
      const cl = supabase.createClient(GG_CONFIG.CLINIC_URL, GG_CONFIG.CLINIC_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'gg-clinic-import' } });
      try {
        const { error: le } = await cl.auth.signInWithPassword({ email: em, password: pw });
        if (le) throw new Error(/invalid/i.test(le.message) ? 'Wrong clinic email or password.' : le.message);
        const { data: c, error } = await cl.from('clinic_settings').select('*').eq('id', 1).maybeSingle();
        if (error || !c) throw new Error('Couldn’t read the clinic details. Sign in with the doctor’s login.');
        const set = (k, v) => { if (v != null && String(v).trim() !== '') f.elements[k].value = String(v).trim(); };
        set('name', c.doctor_name); set('clinic', c.clinic_name); set('clinic_address', c.address); set('clinic_phone', c.phone);
        set('consult_phone', c.whatsapp || c.phone);
        if (c.qualifications) f.elements.credentials.value = [...new Set([...c.qualifications.split(/[,;\n]+/), ...f.elements.credentials.value.split('\n')].map(x => x.trim()).filter(Boolean))].join('\n');
        if (SIG_OK(c.signature)) setSig(c.signature);
        closeModal();
        toast(`Imported from the clinic app${SIG_OK(c.signature) ? ' with your signature' : ' (no signature there yet)'}. Check the details, then tap Save.`, 'good');
      } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      finally { cl.auth.signOut().catch(() => {}); }
    });
  });
}

/* ---------- Public page (gym.html): what anyone scanning the receipt QR sees ---------- */
const PUBLIC_URL = () => new URL('gym.html', location.href).href.split('#')[0].split('?')[0];
function publicPanel(g) {
  if (!('public_info' in g)) return `<div class="panel settings" style="margin-top:1.25rem"><h2>Public page</h2><p class="hint small">Run <b>032_public_page.sql</b> in Supabase to switch on the public page (timings, WhatsApp, directions, services, clinic) that the QR code on receipts opens.</p></div>`;
  const I = g.public_info || {};
  return `<form class="panel settings form" id="pub-form" novalidate>
    <div class="panel-head"><h2>Public page</h2><span class="btn-row" style="margin:0"><a class="btn btn-ghost sm" href="gym.html" target="_blank" rel="noopener">Open</a><button type="button" class="btn btn-ghost sm" id="pub-copy">Copy link</button></span></div>
    <p class="muted small">Anyone can open it (no login). It shows the gym name, address, phone and the Gents / Ladies timings from above, plus what you fill in here and your clinic’s details. The QR code on every receipt opens it.</p>
    <div class="grid2">
      <label>WhatsApp number<input name="whatsapp" type="tel" value="${esc(I.whatsapp || '')}" placeholder="${esc(g.phone || '03xx xxxxxxx')}"></label>
      <label>Open days <span class="muted small">(optional)</span><input name="days" value="${esc(I.days || '')}" placeholder="e.g. Monday to Saturday · Sunday closed"></label>
    </div>
    <label>Google Maps link <span class="muted small">(optional; otherwise the address is used)</span><input name="map" value="${esc(I.map || '')}" placeholder="https://maps.app.goo.gl/…"></label>
    <label>About the gym<textarea name="about" rows="3" placeholder="A few lines about Giants Gym">${esc(I.about || '')}</textarea></label>
    <label>Services <span class="muted small">(one per line)</span><textarea name="services" rows="5" placeholder="Strength &amp; cardio training
Separate Ladies section
Personal training (medically supervised)
Nutrition &amp; diet plans
Day pass for visitors">${esc(I.services || '')}</textarea></label>
    <div class="grid2">
      <label>Instagram link<input name="instagram" value="${esc(I.instagram || '')}" placeholder="https://instagram.com/…"></label>
      <label>Facebook link<input name="facebook" value="${esc(I.facebook || '')}" placeholder="https://facebook.com/…"></label>
    </div>
    <label class="check"><input type="checkbox" name="show_video" ${I.show_video !== false ? 'checked' : ''}> Show the video of the gym at the top (on computers, your first website photo is shown instead when there is one)</label>
    <label class="check"><input type="checkbox" name="show_visit" ${I.show_visit !== false ? 'checked' : ''}> Show “Book a free visit”: opens WhatsApp with a ready message (a look around, not a free workout)</label>
    <label class="check"><input type="checkbox" name="show_plus" ${I.show_plus !== false ? 'checked' : ''}> Show Giants Plus and what is in it</label>
    <label class="check"><input type="checkbox" name="show_ladies_home" ${I.show_ladies_home !== false ? 'checked' : ''}> Show the ladies’ home programs (once approved in Workout Plans)</label>
    <label class="check"><input type="checkbox" name="show_prices" ${I.show_prices ? 'checked' : ''}> Show membership fees, admission fee and day pass prices</label>
    <label class="check"><input type="checkbox" name="show_community" ${I.show_community !== false ? 'checked' : ''}> Show “Join our WhatsApp community” (uses the community link in the Front desk tab)</label>
    <label class="check"><input type="checkbox" name="show_shop" ${I.show_shop !== false ? 'checked' : ''}> Show the Giants Gear tab: everything on sale in the shop, with photos and prices (link: ${esc(location.host)}/gear)</label>
    <label class="check"><input type="checkbox" name="show_clinic" ${I.show_clinic !== false ? 'checked' : ''}> Show the clinic (medical supervision, timings, call / WhatsApp / directions)</label>
    <div class="btn-row end"><button class="btn btn-primary" id="pub-save">Save</button></div>
  </form>`;
}
function wirePublic(g) {
  const f = $('pub-form'); if (!f) return;
  $('pub-copy').addEventListener('click', () => navigator.clipboard?.writeText(PUBLIC_URL()).then(() => toast('Link copied', 'good')));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = Object.fromEntries(['whatsapp', 'days', 'map', 'about', 'services', 'instagram', 'facebook'].map(k => [k, f.elements[k].value.trim()]));
    v.show_plus = f.elements.show_plus.checked; v.show_ladies_home = f.elements.show_ladies_home.checked; v.show_video = f.elements.show_video.checked; v.show_visit = f.elements.show_visit.checked; v.show_prices = f.elements.show_prices.checked; v.show_clinic = f.elements.show_clinic.checked; v.show_community = f.elements.show_community.checked; v.show_shop = f.elements.show_shop.checked;
    for (const k of ['map', 'instagram', 'facebook']) if (v[k] && !/^https?:\/\//i.test(v[k])) v[k] = 'https://' + v[k];
    await busy($('pub-save'), 'Saving…', async () => {
      const error = await pubSave(v);      // keeps the website photos (webphotos.js)
      if (error) return toast(errText(error), 'bad');
      toast('Public page updated', 'good');
    });
  });
}
