// Shared helpers for every page
const sb = window.supabase.createClient(GG_CONFIG.SUPABASE_URL, GG_CONFIG.SUPABASE_KEY);

const ROLE_LABELS = { owner: 'Administrator', manager: 'Manager', front_desk: 'Receptionist', trainer: 'Trainer' };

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
  await sb.auth.signOut();
  window.location.href = 'index.html';
}
