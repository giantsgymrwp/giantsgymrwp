// Shared UI helpers: modal windows, toasts, small formatters
const $ = id => document.getElementById(id);
const VIEWS = {};            // screens register themselves here: VIEWS.members = { title, render }
const ME = {};               // filled in by the app shell: identity, role, section, desk status

const isBossRole = r => r === 'owner' || r === 'manager';
// A member's number anywhere in the app: tap it to open their member card.
// (byCode: only the number is known, e.g. feedback, so it's looked up first.)
const memCode = (code, id, byCode) => !code ? '' : (id || byCode)
  ? `<span class="mem-code" role="link" tabindex="0" ${id ? `data-open-mem="${esc(id)}"` : `data-open-code="${esc(code)}"`} title="Open member card">${esc(code)}</span>` : esc(code);
async function openMemCode(el) {
  let id = el.dataset.openMem;
  if (!id) { const { data } = await sb.from('members').select('id').eq('member_code', el.dataset.openCode).limit(1).maybeSingle(); id = data?.id; }
  if (!id) return toast('Member not found', 'bad');
  if (typeof openMember === 'function') openMember(id);
}
['click', 'keydown'].forEach(t => document.addEventListener(t, e => {
  const el = e.target.closest?.('[data-open-mem], [data-open-code]'); if (!el) return;
  if (t === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault(); e.stopPropagation(); openMemCode(el);
}, true));
const SECTION_LABEL = { gents: 'Gents', ladies: 'Ladies' };
const METHOD_LABEL = { cash: 'Cash', jazzcash: 'JazzCash', easypaisa: 'Easypaisa', bank_transfer: 'Bank transfer', card: 'Card', other: 'Other' };

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDaysISO(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
function addMonthsISO(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, d));
  if (t.getUTCDate() !== d) t.setUTCDate(0);   // e.g. 31 Jan + 1 month -> 28/29 Feb
  return t.toISOString().slice(0, 10);
}
// Same rule as the database: months are calendar months, end date is inclusive
function planEnd(plan, startISO) {
  return plan.duration_months ? addDaysISO(addMonthsISO(startISO, plan.duration_months), -1)
                              : addDaysISO(startISO, plan.duration_days - 1);
}
function planLength(p) {
  if (p.duration_months) return p.duration_months === 1 ? '1 month' : `${p.duration_months} months`;
  return p.duration_days === 1 ? '1 day' : `${p.duration_days} days`;
}
function fmtDay(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = String(t).split(':').map(Number);
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
}
function titleCase(s) { return String(s || '').toLowerCase().replace(/(^|\s|-)\S/g, c => c.toUpperCase()); }
function initials(name) { return String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase(); }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

function statusPill(status, daysLeft) {
  switch (status) {
    case 'expired':       return `<span class="pill pill-red">Expired${daysLeft != null ? ` ${Math.abs(daysLeft)}d ago` : ''}</span>`;
    case 'expiring_soon': return `<span class="pill pill-yellow">${daysLeft === 0 ? 'Ends today' : `${daysLeft}d left`}</span>`;
    case 'active':        return `<span class="pill pill-green">Active</span>`;
    case 'pending':       return `<span class="pill pill-blue">Awaiting approval</span>`;
    case 'rejected':      return `<span class="pill pill-red">Rejected</span>`;
    case 'no_plan':       return `<span class="pill">No plan</span>`;
    case 'removed':       return `<span class="pill">Removed</span>`;
    default:              return `<span class="pill">${esc(status)}</span>`;
  }
}

// Friendlier wording for database errors
const ownerWord = m => String(m).replace(/\bthe gym owner\b/gi, 'the administrator').replace(/\bthe owner\b/g, 'the administrator').replace(/\bThe owner\b/g, 'The administrator');
function errText(e) {
  const m = ownerWord((e && (e.message || e.error || e)) + '');
  if (/row-level security/i.test(m)) return "You don't have permission to do that (or your section is closed right now).";
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No internet connection. Check your connection and try again.';
  return m;
}

// ---------- Toast ----------
function toast(msg, tone = '') {
  let box = $('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = `toast ${tone}`; t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 3200);
}

// ---------- Modal ----------
let modalReturnFocus = null;
function openModal({ title, body, wide = false, onClose = null }) {
  closeModal(true);
  modalReturnFocus = document.activeElement;
  const wrap = document.createElement('div');
  wrap.id = 'modal';
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `
    <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <header class="modal-head">
        <h2 id="modal-title">${title}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">✕</button>
      </header>
      <div class="modal-body" id="modal-body">${body}</div>
    </div>`;
  wrap._onClose = onClose;
  document.body.appendChild(wrap);
  // phone back button / back swipe closes the popup instead of leaving the page
  if (!MODAL_HIST.on) { try { if (!history.state?.ggModal) history.pushState({ ggModal: 1 }, ''); MODAL_HIST.on = true; } catch (_) {} }
  document.body.classList.add('modal-open');
  wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) closeModal(); });
  setTimeout(() => wrap.querySelector('input:not([type=hidden]):not([disabled]):not([readonly]), select, textarea, button:not([data-close])')?.focus(), 60);
  return wrap.querySelector('#modal-body');
}
function setModal(title, body) {
  const m = $('modal'); if (!m) return null;
  if (title) m.querySelector('#modal-title').innerHTML = title;
  const b = m.querySelector('#modal-body'); b.innerHTML = body; b.scrollTop = 0;
  return b;
}
const MODAL_HIST = { on: false, skip: false };
// take back the history step the popup added: only when the popup is really gone (not swapped for another)
// and the button that closed it didn't also move to another screen (then the step just stays behind)
function dropModalHist() {
  const h = location.hash;
  setTimeout(() => {
    if (!MODAL_HIST.on || $('modal')) return;
    MODAL_HIST.on = false;
    if (location.hash !== h) return;
    MODAL_HIST.skip = true;
    try { history.back(); } catch (_) { MODAL_HIST.skip = false; }
  }, 0);
}
function closeModal(silent = false) {
  const m = $('modal'); if (!m) return;
  const cb = m._onClose;
  m.remove();
  document.body.classList.remove('modal-open');
  if (!silent && cb) cb();
  modalReturnFocus?.focus?.();
  dropModalHist();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('modal')) closeModal(); });
addEventListener('popstate', () => {
  // back while a popup is open: close the popup, stay on the page
  if (MODAL_HIST.on && $('modal')) { MODAL_HIST.on = false; closeModal(); return; }
  // our own step back after a popup closed
  if (MODAL_HIST.skip) { MODAL_HIST.skip = false; return; }
  MODAL_HIST.on = false;
  // landed on a leftover popup step with no popup: skip over it
  if (history.state?.ggModal && !$('modal')) { try { history.back(); } catch (_) {} }
});
// moving to another screen from inside a popup: the popup's step is now behind us, don't go back to it
addEventListener('hashchange', () => { if (!MODAL_HIST.skip) MODAL_HIST.on = false; });

// Busy state for a button while something saves
async function busy(btn, label, fn) {
  const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = label;
  try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = old; }
}

// ---------- Receipt (printable) ----------
// QR code on receipts: opens the gym's public page (timings, WhatsApp, directions, clinic)
function receiptQR() {
  if (!window.GymQR) return '';
  const url = new URL('gym.html', location.href).href.split('#')[0].split('?')[0];
  return `<div class="rc-qr"><img alt="QR code: gym timings, WhatsApp and directions" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(GymQR.svg(url, 'M'))}">
    <span><b>Scan me</b>Timings, WhatsApp, directions & our clinic</span></div>`;
}
function receiptHTML(r) {
  const total = Number(r.price || 0) + Number(r.admission_fee || 0);
  const now = r.issued_at ? new Date(r.issued_at) : new Date();
  return `
  <div class="receipt print-area" id="receipt">
    <div class="rc-head">
      <img src="assets/giants-gym-logo.jpg" alt="">
      <div><strong>${esc(ME.gym?.name || 'Giants Gym')}</strong><span>${r.kind === 'payment' ? 'Payment' : r.kind === 'renew' ? 'Renewal' : 'Registration'} receipt</span></div>
      <div class="rc-no">${r.receipt_no ? `No. ${esc(r.receipt_no)}` : ''}<span>${now.toLocaleDateString('en-GB')} ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span></div>
    </div>
    <dl class="rc-rows">
      <div><dt>Member</dt><dd>${esc(r.full_name)} <span class="muted">${memCode(r.member_code, r.member_id)}</span></dd></div>
      <div><dt>Section</dt><dd>${SECTION_LABEL[r.section] || ''}</dd></div>
      ${r.plan_name ? `<div><dt>Plan</dt><dd>${esc(r.plan_name)}</dd></div>
      <div><dt>Period</dt><dd>${fmtDay(r.start_date)} – ${fmtDay(r.end_date)}</dd></div>
      ${r.paper_no ? `<div><dt>Gym receipt no.</dt><dd>${esc(r.paper_no)}${r.receipt_date && r.receipt_date !== todayISO() ? ` · ${fmtDay(r.receipt_date)}` : ''}</dd></div>` : ''}
      <div><dt>Plan fee</dt><dd>${money(Number(r.price) + Number(r.discount || 0))}</dd></div>
      ${Number(r.discount) ? `<div><dt>Discount</dt><dd>− ${money(r.discount)}</dd></div>` : ''}
      ${Number(r.admission_fee) ? `<div><dt>Admission fee${r.waiver === 'requested' ? ' <span class="muted">(switch-off asked)</span>' : ''}</dt><dd>${money(r.admission_fee)}</dd></div>` : r.waiver === 'approved' ? '<div><dt>Admission fee</dt><dd>Off</dd></div>' : ''}
      <div class="rc-total"><dt>Total</dt><dd>${money(total)}</dd></div>
      <div><dt>Paid${r.method ? ` (${METHOD_LABEL[r.method] || r.method})` : ''}</dt><dd>${money(r.paid)}</dd></div>
      ${Number(r.paid_before) > 0 ? `<div><dt>Paid before</dt><dd>${money(r.paid_before)}</dd></div>` : ''}
      ${Number(r.balance) > 0 ? `<div class="rc-due"><dt>Balance due${r.due_by ? ` (by ${fmtDay(r.due_by)})` : ''}${r.waiver === 'requested' ? ` <span class="muted">(incl. admission fee waiting for the administrator’s OK)</span>` : ''}</dt><dd>${money(r.balance)}</dd></div>` : ''}`
      : r.paid != null ? `<div class="rc-total"><dt>Paid${r.method ? ` (${METHOD_LABEL[r.method] || r.method})` : ''}</dt><dd>${money(r.paid)}</dd></div>` : ''}
    </dl>
    ${r.edited ? '<p class="rc-note">Corrected receipt: replaces the earlier one with the same number.</p>' : ''}
    ${r.registration_status === 'pending' ? '<p class="rc-note">Awaiting the administrator\'s approval.</p>' : ''}
    ${receiptQR()}
    <p class="rc-foot">Received by ${esc(r.received_by_name || ME.name || '')} · Thank you for training with us</p>
  </div>`;
}

// Tapping a chip / option button (Cash, JazzCash, a plan, a section …) selects it without the phone
// scrolling the page to the hidden radio button inside it.
document.addEventListener('click', e => {
  const lab = e.target.closest('label.chip, .seg label, label.plan-card, label.cond-opt');
  if (!lab) return;
  const inp = lab.querySelector('input[type=radio], input[type=checkbox]');
  if (!inp || inp.disabled || e.target === inp) return;
  e.preventDefault();
  const next = inp.type === 'checkbox' ? !inp.checked : true;
  if (inp.checked !== next) {
    inp.checked = next;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try { inp.focus({ preventScroll: true }); } catch (_) {}
}, true);

// ---------- Which WhatsApp opens on this phone (WhatsApp or WhatsApp Business) ----------
// Saved on this device only: each phone chooses for itself. Android can open a chosen app directly;
// iPhone and computers open whichever WhatsApp the phone/computer uses.
const WA_APP_KEY = 'gg-wa-app';
const WA_ANDROID = /Android/i.test(navigator.userAgent);
const WA_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function waApp() { try { return localStorage.getItem(WA_APP_KEY) || 'whatsapp'; } catch (_) { return 'whatsapp'; } }
const waBizOn = () => WA_ANDROID && waApp() === 'business';
const WA_RE = /^https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send|(?:web\.)?whatsapp\.com\/send)\/?(\d*)\/?(?:\?(.*))?$/i;
const isWaUrl = u => WA_RE.test(String(u || ''));
// wa.me link → link that opens WhatsApp Business directly (Android), or the same link
function waUrl(u) {
  const m = String(u || '').match(WA_RE);
  if (!m || !waBizOn()) return u;
  const p = new URLSearchParams(m[2] || '');
  const phone = m[1] || (p.get('phone') || '').replace(/\D/g, ''), text = p.get('text') || '';
  const q = [phone ? 'phone=' + phone : '', text ? 'text=' + encodeURIComponent(text) : ''].filter(Boolean).join('&');
  return `intent://send${q ? '?' + q : ''}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=${encodeURIComponent(u)};end`;
}
// open a WhatsApp link in the chosen app
function waGo(u) { if (!u) return; if (waBizOn()) location.href = waUrl(u); else window.open(u, '_blank', 'noopener') || (location.href = u); }

// every WhatsApp button and link in the app follows the choice
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href]');
  if (!a || !waBizOn() || !isWaUrl(a.href)) return;
  e.preventDefault(); e.stopPropagation();
  location.href = waUrl(a.href);
}, true);
(() => {
  const open = window.open.bind(window);
  window.open = function (u, ...rest) {
    if (typeof u === 'string' && waBizOn() && isWaUrl(u)) { location.href = waUrl(u); return null; }
    return open(u, ...rest);
  };
})();

function openWaChoice() {
  window.closeMenu?.();
  const cur = waApp();
  const body = openModal({ title: 'WhatsApp on this phone', body: `
    <p class="muted">Choose which WhatsApp opens when you tap a WhatsApp button in the app (receipts, reminders, tasks, members).</p>
    <div class="wa-pick">
      <label class="wa-opt"><input type="radio" name="wa-app" value="whatsapp" ${cur !== 'business' ? 'checked' : ''}>
        <span class="wa-ico wa-ico-p">W</span><span><b>WhatsApp</b><small>Your normal WhatsApp</small></span></label>
      <label class="wa-opt"><input type="radio" name="wa-app" value="business" ${cur === 'business' ? 'checked' : ''}>
        <span class="wa-ico wa-ico-b">B</span><span><b>WhatsApp Business</b><small>The gym's business number</small></span></label>
    </div>
    <p class="small muted wa-where">${WA_ANDROID ? 'Saved on this phone only. Other staff phones keep their own choice.'
      : WA_IOS ? 'On iPhone the app cannot choose: iPhone opens the WhatsApp it uses for links. If both are installed and the wrong one opens, delete and reinstall the other one, or use the gym\'s Android phone for messages.'
      : 'On a computer, WhatsApp opens in the WhatsApp you are logged in to (app or web). This choice is for Android phones.'}</p>
    <div class="btn-row end"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="wa-save">Save</button></div>` });
  body.querySelector('#wa-save').addEventListener('click', () => {
    const v = body.querySelector('input[name="wa-app"]:checked')?.value || 'whatsapp';
    try { localStorage.setItem(WA_APP_KEY, v); } catch (_) {}
    closeModal(); toast(v === 'business' ? 'WhatsApp buttons now open WhatsApp Business' : 'WhatsApp buttons now open WhatsApp', 'good');
    document.querySelectorAll('[data-wa-app]').forEach(el => { el.textContent = v === 'business' ? 'Business' : 'WhatsApp'; });
  });
}
document.addEventListener('click', e => { if (e.target.closest('#wa-app-btn, [data-wa-choice]')) { e.preventDefault(); openWaChoice(); } });
