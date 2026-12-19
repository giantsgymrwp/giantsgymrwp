// Shared helpers for every page
const sb = window.supabase.createClient(GG_CONFIG.SUPABASE_URL, GG_CONFIG.SUPABASE_KEY);

const ROLE_LABELS = { owner: 'Administrator', manager: 'Manager', front_desk: 'Receptionist', trainer: 'Trainer', worker: 'Support staff' };

function money(n) {
  const v = Number(n || 0);
  return `${GG_CONFIG.CURRENCY} ${v.toLocaleString(GG_CONFIG.LOCALE, { maximumFractionDigits: 0 })}`;
}

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString(GG_CONFIG.LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Returns { user, staff, member, gym } for the logged-in person, or null
async function loadIdentity() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const user = session.user;

  const { data: staff } = await sb.from('staff')
    .select('id, full_name, role, active, gym_id, gyms(id, name, logo_url)')
    .eq('id', user.id).maybeSingle();

  if (staff && staff.active) return { user, staff, member: null, gym: staff.gyms };

  const { data: member } = await sb.from('members')
    .select('id, full_name, gym_id, gyms(id, name, logo_url)')
    .eq('user_id', user.id).maybeSingle();

  if (member) return { user, staff: null, member, gym: member.gyms };
  return { user, staff: null, member: null, gym: null };
}

async function logout() {
  if (typeof pushForget === 'function') await pushForget();
  await sb.auth.signOut();
  window.location.href = 'index.html';
}

// Change my own password (from the side menu). Works even if the old one is forgotten,
// because the person is already logged in on this device.
function openChangePassword() {
  window.closeMenu?.();
  const body = openModal({ title: 'Change password', body: `
    <form id="pw-form" class="form" novalidate autocomplete="off">
      <p class="muted small" style="margin-top:0">Forgot your password? Set a new one here. You stay logged in on this device; use the new password next time you log in.</p>
      <label>New password<input type="password" name="pw" minlength="8" autocomplete="new-password" required></label>
      <label>Type it again<input type="password" name="pw2" autocomplete="new-password" required></label>
      <label class="check"><input type="checkbox" id="pw-show"> Show password</label>
      <p class="error" id="pw-err" hidden></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="pw-save">Save new password</button></div>
    </form>` });
  const f = body.querySelector('#pw-form'), err = body.querySelector('#pw-err');
  f.elements.pw.focus();
  body.querySelector('#pw-show').addEventListener('change', e => { f.elements.pw.type = f.elements.pw2.type = e.target.checked ? 'text' : 'password'; });
  const fail = m => { err.textContent = m; err.hidden = false; };
  f.addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    const pw = f.elements.pw.value;
    if (pw.length < 8) return fail('Use at least 8 characters.');
    if (pw !== f.elements.pw2.value) return fail('The two passwords don’t match.');
    await busy(body.querySelector('#pw-save'), 'Saving…', async () => {
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) return fail(/same|different from the old/i.test(error.message) ? 'That is already your password. Choose a new one.'
        : /weak|short|characters/i.test(error.message) ? 'That password is too easy to guess. Try a longer one.'
        : /session|jwt|auth/i.test(error.message) ? 'Your login has expired. Log out and log in again, then try once more.' : error.message);
      closeModal(); toast('Password changed. Use the new one next time you log in.', 'good');
    });
  });
}
document.addEventListener('click', e => { if (e.target.closest('#pw-btn')) openChangePassword(); });
