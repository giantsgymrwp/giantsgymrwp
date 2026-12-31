// Shared helpers for every page
// A login can end while the app stays open (a tab left for long, or the login ended on another screen). The server then
// answers 401: renew the login and send the request again, or say clearly that it's time to log in.
const signedIn = () => typeof ME !== 'undefined' && !!ME.user && !logout.on;
async function ggFetch(url, opt = {}) {
  const res = await fetch(url, opt);
  if (res.status !== 401 || !/\/rest\/v1\//.test(String(url)) || !signedIn()) return res;
  const { data } = await sb.auth.refreshSession().catch(() => ({})), t = data?.session?.access_token;
  if (!t) { if (navigator.onLine !== false) loginEnded(); return res; }
  const headers = new Headers(opt.headers); headers.set('Authorization', `Bearer ${t}`);
  return fetch(url, { ...opt, headers });
}
function loginEnded() {
  if (!signedIn() || document.getElementById('login-ended')) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="notif-gate" id="login-ended" role="alertdialog" aria-modal="true" aria-labelledby="le-t"><div class="ng-card"><h2 id="le-t">Please log in again</h2>
    <p class="muted">Your login on this screen has ended. Anything you hadn’t saved is not saved.</p><div class="ng-btns"><button class="btn btn-primary" id="le-go">Log in</button></div></div></div>`);
  const b = document.getElementById('le-go'); b.addEventListener('click', () => { location.href = 'index.html'; }); b.focus();
}
const sb = window.supabase.createClient(GG_CONFIG.SUPABASE_URL, GG_CONFIG.SUPABASE_KEY, { global: { fetch: ggFetch } });
sb.auth.onAuthStateChange?.(e => { if (e === 'SIGNED_OUT') loginEnded(); });

const ROLE_LABELS = { owner: 'Administrator', manager: 'Manager', front_desk: 'Receptionist', trainer: 'Trainer', worker: 'Support staff', phone: 'Gym phone' };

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

  // The gym is read separately: asking for it inside the staff query breaks as soon as another table links staff and gyms.
  const gymOf = async id => (await sb.from('gyms').select('id, name, logo_url').eq('id', id).maybeSingle()).data || null;
  const { data: staff, error } = await sb.from('staff')
    .select('id, full_name, role, active, gym_id').eq('id', user.id).maybeSingle();
  // a failed lookup must never open the app as a member
  if (error) return { user, staff: null, member: null, gym: null, error };
  // a training account works in its own practice gym (099)
  if (staff && staff.active && staff.role === 'front_desk') {
    const pr = await sb.rpc('my_practice_gym').then(r => r, () => ({}));
    if (pr.data) { staff.gym_id = pr.data; staff.practice = true; }
  }
  if (staff && staff.active) return { user, staff, member: null, gym: await gymOf(staff.gym_id) };

  const { data: member } = await sb.from('members')
    .select('id, full_name, gym_id').eq('user_id', user.id).maybeSingle();
  if (member) return { user, staff: null, member, gym: await gymOf(member.gym_id) };
  return { user, staff: null, member: null, gym: null };
}

async function logout() {
  logout.on = true;
  if (typeof ME !== 'undefined' && (ME.onPhone || ME.role === 'phone')) await sb.rpc('phone_lock').then(() => {}, () => {});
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
