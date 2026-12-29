// Reception laptop: a receptionist is logged out when her shift ends.
// Only on a computer marked as the reception laptop (Settings → Front desk → This computer),
// so phones and other computers keep working as before.
// The end of the shift comes from her roster (a change for the day wins over the weekly roster;
// a shift ending before it starts runs overnight). With no roster, her section's timing is used.
const SHARED_KEY = 'gg-shared-laptop';
const isSharedLaptop = () => { try { return localStorage.getItem(SHARED_KEY) === '1'; } catch (_) { return false; } };
function setSharedLaptop(on) { try { on ? localStorage.setItem(SHARED_KEY, '1') : localStorage.removeItem(SHARED_KEY); } catch (_) {} }

const SO = { end: null, why: '', t: null, refresh: 0, grace: 0, warned: 0 };
const WARN_MIN = 10;          // the bar appears this many minutes before the end
const OUTSIDE_MIN = 15;       // logged in outside any shift: logged out after this long
const FORM_GRACE_MIN = 3;     // a form is open at the end: wait up to this long for it to be saved

const soAt = (iso, hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); const d = new Date(iso + 'T00:00:00'); d.setHours(h, m || 0, 0, 0); return d; };
const soTime = d => d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(' ', '\u202f');

async function soFindEnd() {
  const now = new Date(), t = todayISO(), y = addDaysISO(t, -1);
  const [sh, ch] = await Promise.all([
    sb.from('staff_shifts').select('weekday, start_time, end_time').eq('staff_id', ME.user.id),
    sb.from('staff_roster_changes').select('on_date, off, start_time, end_time').eq('staff_id', ME.user.id).in('on_date', [y, t]),
  ]);
  if (sh.error || ch.error) return null;
  const weekly = sh.data || [], changes = ch.data || [];
  const shiftOn = day => {
    const c = changes.find(x => x.on_date === day);
    if (c) return c.off || !c.start_time || !c.end_time ? null : c;
    return weekly.find(w => w.weekday === new Date(day + 'T00:00:00').getDay()) || null;
  };
  const windows = [y, t].map(day => {
    const s = shiftOn(day); if (!s) return null;
    const a = soAt(day, s.start_time); let b = soAt(day, s.end_time);
    if (b <= a) b = new Date(b.getTime() + 864e5);   // overnight shift ends the next morning
    return { a, b };
  }).filter(Boolean);
  if (weekly.length || changes.length) {
    const on = windows.find(w => now >= w.a && now < w.b);
    if (on) return { end: on.b, why: 'shift' };
    const soon = windows.find(w => w.a > now && w.a - now <= 60 * 60e3);   // logged in a little early
    if (soon) return { end: soon.b, why: 'shift' };
    return { end: new Date(now.getTime() + OUTSIDE_MIN * 60e3), why: 'outside' };
  }
  // no roster: her section's timings today
  const slots = Array.isArray(ME.desk?.slots) ? ME.desk.slots : [];
  for (const [o, c] of slots) {
    const a = soAt(t, o); let b = soAt(t, c); if (b <= a) b = new Date(b.getTime() + 864e5);
    if (now >= a && now < b) return { end: b, why: 'section' };
  }
  return null;   // no roster and the section has no timings: nothing to go by
}

function soBar(html, tone) {
  let b = $('so-bar');
  if (!html) { b?.remove(); document.body.classList.remove('so-on'); return; }
  if (!b) { b = document.createElement('div'); b.id = 'so-bar'; b.setAttribute('role', 'status'); document.body.prepend(b); }
  b.className = 'so-bar ' + (tone || ''); b.innerHTML = html; document.body.classList.add('so-on');
}
function soFormOpen() { const m = $('modal'); return !!(m && m.querySelector('form input:not([type=hidden]), form textarea')); }

async function soLogout() {
  clearInterval(SO.t);
  try { localStorage.setItem('gg-out-msg', SO.why === 'outside' ? 'You were logged out: this laptop is for use during your shift.' : `Your shift ended at ${soTime(SO.end)}, so you were logged out of this laptop.`); } catch (_) {}
  await logout();
}

async function soTick() {
  if (ME.practice || !isSharedLaptop() || ME.role !== 'front_desk') { soBar(''); return; }
  if ((!SO.end || Date.now() > SO.refresh) && !(SO.end && SO.end <= new Date())) {   // never move an end that has passed
    const r = await soFindEnd().catch(() => null);
    SO.refresh = Date.now() + 5 * 60e3;
    if (r && (!SO.end || r.why !== 'outside' || SO.why !== 'outside')) { SO.end = r.end; SO.why = r.why; }
    if (!r) { SO.end = null; soBar(''); return; }
  }
  const left = SO.end - Date.now(), mins = Math.ceil(left / 60e3);
  if (left <= 0) {
    // a form is open (a payment, a registration): give it a few minutes to be saved
    if (soFormOpen() && Date.now() - SO.end < FORM_GRACE_MIN * 60e3) {
      soBar(`<b>Your shift has ended.</b> Save or close the open window: this laptop logs you out in ${Math.max(1, Math.ceil((SO.end.getTime() + FORM_GRACE_MIN * 60e3 - Date.now()) / 60e3))} min.`, 'bad');
      return;
    }
    return soLogout();
  }
  if (SO.why === 'outside') { soBar(`<b>You’re logged in outside your shift.</b> This laptop logs you out at ${soTime(SO.end)}.`, 'warn'); return; }
  if (mins <= WARN_MIN) {
    soBar(`<b>Your shift ends at ${soTime(SO.end)}.</b> Finish what you’re doing: this laptop logs you out ${mins <= 1 ? 'in under a minute' : `in ${mins} minutes`}.`, mins <= 2 ? 'bad' : 'warn');
    if (SO.warned !== mins && (mins === WARN_MIN || mins === 2)) { SO.warned = mins; toast(`Logging out at ${soTime(SO.end)} when your shift ends`); }
  } else soBar('');
}
function shiftOutWatch() {
  clearInterval(SO.t); SO.end = null; SO.refresh = 0;
  if (!isSharedLaptop() || ME.role !== 'front_desk') return;
  soTick(); SO.t = setInterval(soTick, 15000);
}
