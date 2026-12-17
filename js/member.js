// Giants Gym — member app (member.html). Members sign in with phone + 6-digit PIN.
// Everything comes from member_home() (039_member_app.sql); the member only ever sees their own data.
const MB = { data: null, tab: 'home', planDay: 1, sub: null, videos: null, vcat: 'All', vq: '', vlang: (() => { try { return localStorage.getItem('gg-m-vlang') || 'all'; } catch (_) { return 'all'; } })() };
const root = () => $('mb-root');

// Same rules as the gym-member-admin function — keep them in step
const phoneDigits = p => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('0092')) d = d.slice(2);
  if (d.startsWith('03') && d.length === 11) d = '92' + d.slice(1);
  if (d.startsWith('3') && d.length === 10) d = '92' + d;
  return d;
};
const loginEmail = p => `${phoneDigits(p)}@member.giantsgym.app`;
const pinPassword = pin => `gg#${pin}#member`;
const dayFmt = d => d ? new Date(String(d).length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const dtFmt = d => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const t12 = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const first = n => String(n || '').split(' ')[0];
const TABS = [['home', 'Home', '<path d="M3 10.5 12 3l9 7.5V21H3z"/><path d="M9 21v-6h6v6"/>'],
  ['training', 'Training', '<path d="M6.5 6.5h11M6.5 17.5h11"/><rect x="2" y="9" width="4" height="6" rx="1"/><rect x="18" y="9" width="4" height="6" rx="1"/><path d="M6 12h12"/>'],
  ['progress', 'Progress', '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>'],
  ['receipts', 'Receipts', '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>'],
  ['more', 'More', '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>']];
const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;


/* ---------------- install as an app ---------------- */
let INSTALL = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); INSTALL = e; refreshInstall(); });
window.addEventListener('appinstalled', () => { INSTALL = null; try { localStorage.setItem('gg-m-installed', '1'); } catch (_) {} toast('Installed! Open Giants Gym from your home screen.', 'good'); refreshInstall(); });
const canOfferInstall = () => !isStandalone() && (INSTALL || isIOS() || /android/i.test(navigator.userAgent));
function installHTML(kind) {
  if (!canOfferInstall()) return '';
  if (kind === 'banner') { try { if (localStorage.getItem('gg-m-install-hide') === '1') return ''; } catch (_) {} }
  return `<div class="mb-install ${kind}">
    <img src="assets/icon-192.png" alt="">
    <span><b>Get the Giants Gym app</b><span class="muted small">Opens from your home screen like any app. No Play Store needed.</span></span>
    <button class="btn btn-primary sm" data-install-go>Install</button>
    ${kind === 'banner' ? '<button class="icon-btn sm mb-install-x" data-install-hide aria-label="Hide">✕</button>' : ''}
  </div>`;
}
function wireInstall(scope = document) {
  scope.querySelectorAll('[data-install-go]').forEach(b => b.addEventListener('click', doInstall));
  scope.querySelectorAll('[data-install-hide]').forEach(b => b.addEventListener('click', () => { try { localStorage.setItem('gg-m-install-hide', '1'); } catch (_) {} b.closest('.mb-install').remove(); }));
}
function refreshInstall() {
  document.querySelectorAll('[data-install-slot]').forEach(slot => { slot.innerHTML = installHTML(slot.dataset.installSlot); wireInstall(slot); });
}
async function doInstall() {
  if (INSTALL) {
    INSTALL.prompt();
    const { outcome } = await INSTALL.userChoice.catch(() => ({}));
    if (outcome === 'accepted') INSTALL = null;
    refreshInstall();
    return;
  }
  const share = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-3px"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>';
  openModal({ title: 'Install the app', body: isIOS() ? `
    <ol class="mb-steps">
      <li>Open this page in <b>Safari</b> (not inside WhatsApp or Chrome).<br><span class="muted small">In WhatsApp, tap ⋯ or the link and choose <b>Open in Safari</b>.</span></li>
      <li>Tap the <b>Share</b> button ${share} at the bottom of the screen.</li>
      <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
      <li>Open <b>Giants Gym</b> from your home screen and sign in once.</li>
    </ol>
    <div class="btn-row end"><button class="btn btn-primary" data-close>OK</button></div>` : `
    <ol class="mb-steps">
      <li>Open this page in <b>Chrome</b>.<br><span class="muted small">If you opened it from WhatsApp, tap ⋮ and choose <b>Open in Chrome</b>.</span></li>
      <li>Tap the menu <b>⋮</b> at the top right.</li>
      <li>Tap <b>Install app</b> or <b>Add to Home screen</b>, then <b>Install</b>.</li>
      <li>Open <b>Giants Gym</b> from your home screen and sign in once.</li>
    </ol>
    <div class="btn-row end"><button class="btn btn-primary" data-close>OK</button></div>` });
}

/* ---------------- sign in ---------------- */
function drawLogin(msg) {
  $('mb-tabs').hidden = true;
  root().innerHTML = `
    <section class="mb-login">
      <img src="assets/giants-gym-logo.jpg" alt="" class="mb-logo-big">
      <h1>Member login</h1>
      <p class="muted">See your days left, receipts and training plan.</p>
      ${msg ? `<p class="mb-alert">${esc(msg)}</p>` : ''}
      <form id="mb-login" class="form" novalidate autocomplete="on">
        <label>Mobile number<input name="phone" type="tel" inputmode="tel" autocomplete="username" placeholder="0300 1234567" required></label>
        <label>6-digit PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" placeholder="••••••" class="pin-input" required></label>
        <button class="btn btn-primary btn-block" id="mb-go">Sign in</button>
      </form>
      <p class="muted small">No PIN yet, or forgot it? Ask at reception; they can set a new one.</p>
      <div data-install-slot="card"></div>
      <p class="small"><a href="gym.html">Gym timings, WhatsApp and directions →</a></p>
    </section>`;
  refreshInstall();
  $('mb-login').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, phone = f.phone.value.trim(), pin = f.pin.value.trim();
    if (phoneDigits(phone).length < 10) return toast('Enter your mobile number', 'bad');
    if (!/^\d{6}$/.test(pin)) return toast('The PIN is 6 digits', 'bad');
    await busy($('mb-go'), 'Signing in…', async () => {
      const { error } = await sb.auth.signInWithPassword({ email: loginEmail(phone), password: pinPassword(pin) });
      if (error) return toast(/invalid|credentials/i.test(error.message) ? 'Mobile number or PIN is wrong. Ask at reception if you forgot your PIN.' : /banned/i.test(error.message) ? 'Your member login is switched off. Please ask at reception.' : errText(error), 'bad');
      await load();
    });
  });
}

async function load() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return drawLogin();
  const { data, error } = await sb.rpc('member_home');
  if (error) {
    if (/switched off|28000/i.test(error.message + error.code)) { await sb.auth.signOut(); return drawLogin('Your member login is switched off. Please ask at reception.'); }
    if (/JWT|expired|session/i.test(error.message)) { await sb.auth.signOut(); return drawLogin(); }
    root().innerHTML = `<section class="mb-login"><p class="mb-alert">Couldn't load your details: ${esc(errText(error))}</p><button class="btn btn-primary" onclick="load()">Try again</button></section>`;
    return;
  }
  MB.data = data;
  ME.gym = { name: data.gym?.name };
  drawTabs(); draw();
}

/* ---------------- shell ---------------- */
function drawTabs() {
  const t = $('mb-tabs'); t.hidden = false;
  t.innerHTML = TABS.map(([k, l, p]) => `<button data-tab="${k}" aria-current="${MB.tab === k ? 'page' : 'false'}">${ic(p)}<span>${l}</span></button>`).join('');
  t.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { MB.tab = b.dataset.tab; drawTabs(); draw(); window.scrollTo(0, 0); }));
}
function draw() {
  const D = MB.data, page = { home: homeHTML, training: trainingHTML, progress: progressHTML, receipts: receiptsHTML, more: moreHTML }[MB.tab] || homeHTML;
  root().innerHTML = `
    <header class="mb-top"><img src="assets/giants-gym-logo.jpg" alt=""><div><strong>${esc(D.gym?.name || 'Giants Gym')}</strong><span>${esc(D.member.name)} · ${esc(D.member.code || '')}</span></div></header>
    <div class="mb-page">${page(D)}</div>`;
  ({ home: wireHome, training: wireTraining, progress: wireProgress, receipts: wireReceipts, more: wireMore }[MB.tab] || (() => {}))(D);
  refreshInstall();
}

/* ---------------- home ---------------- */
function ring(left, total, tone) {
  const r = 54, c = 2 * Math.PI * r, f = total ? Math.max(0, Math.min(1, left / total)) : 0;
  return `<svg class="mb-ring ${tone}" viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="${r}" class="trk"/>
    <circle cx="64" cy="64" r="${r}" class="val" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 64 64)"/></svg>`;
}
function homeHTML(D) {
  const M = D.membership, m = D.member, left = M.days_left;
  const tone = M.status === 'expired' ? 'bad' : M.status === 'expiring_soon' ? 'warn' : 'good';
  const waitingRenew = (D.requests || []).find(r => r.kind === 'renewal' && r.status === 'new');
  const lastReply = (D.requests || []).find(r => r.status !== 'new' && r.reply && Date.now() - new Date(r.created_at) < 14 * 864e5);
  const slots = (D.gym?.slots || {})[m.section] || [];
  const lastVisit = (D.visits?.recent || [])[0];
  const statusText = { active: 'Active', expiring_soon: 'Ending soon', expired: 'Expired', no_plan: 'No plan yet', pending: 'Awaiting approval' }[M.status] || M.status;
  return `
    <div data-install-slot="banner"></div>
    <h1 class="mb-hello">Assalam-o-Alaikum, ${esc(first(m.name))}</h1>
    <section class="mb-card mb-member ${tone}">
      <div class="mb-member-top"><span class="pill ${tone === 'good' ? 'pill-green' : tone === 'warn' ? 'pill-yellow' : 'pill-red'}">${statusText}</span>
        <span class="muted small">${esc(SECTION_LABEL[m.section] || '')}</span></div>
      ${M.plan ? `<div class="mb-days">
          <div class="mb-ring-wrap">${ring(Math.max(0, left), M.total_days, tone)}
            <div class="mb-ring-txt"><b>${left < 0 ? Math.abs(left) : left}</b><span>${left < 0 ? `day${Math.abs(left) === 1 ? '' : 's'} ago` : `day${left === 1 ? '' : 's'} left`}</span></div></div>
          <dl class="mb-facts">
            <div><dt>Plan</dt><dd>${esc(M.plan)}</dd></div>
            <div><dt>Started</dt><dd>${dayFmt(M.start)}</dd></div>
            <div><dt>${left < 0 ? 'Ended' : 'Ends'}</dt><dd>${dayFmt(M.end)}</dd></div>
            <div><dt>Renew by</dt><dd>${dayFmt(M.end)}</dd></div>
          </dl></div>`
        : '<p class="muted">You don\'t have a membership plan yet. Choose one below or ask at reception.</p>'}
      ${Number(M.owed) > 0 ? `<p class="mb-due">Fee due <b>${money(M.owed)}</b>${M.due_date ? ` · by ${dayFmt(M.due_date)}` : ''}</p>` : ''}
      ${M.status === 'expired' ? '<p class="mb-alert">Your membership has ended. Renew to keep training.</p>' : M.status === 'expiring_soon' ? `<p class="mb-note">Your membership ends ${left === 0 ? 'today' : `in ${left} day${left === 1 ? '' : 's'}`}. Renew now so there's no break.</p>` : ''}
      ${waitingRenew ? `<p class="mb-note">✓ Renewal request sent (${esc(waitingRenew.plan || '')}). Reception will confirm it.</p>`
        : `<button class="btn btn-primary btn-block" id="mb-renew">${M.plan ? 'Renew membership' : 'Choose a plan'}</button>`}
    </section>
    ${lastReply ? `<section class="mb-card mb-reply"><span class="muted small">Reply from the gym · ${{ pt: 'personal training', consult: 'clinic consultation', plus: plusName(D) }[lastReply.kind] || 'renewal'}</span><p>${esc(lastReply.reply)}</p></section>` : ''}
    <section class="mb-grid">
      <div class="mb-stat"><b>${D.visits?.month ?? 0}</b><span>visits this month</span></div>
      <div class="mb-stat"><b>${lastVisit ? new Date(lastVisit).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—'}</b><span>last visit</span></div>
    </section>
    ${slots.length ? `<section class="mb-card"><h2>Today's timings · ${esc(SECTION_LABEL[m.section] || '')}</h2><p class="mb-slots">${slots.map(([a, b]) => `<span>${t12(a)} – ${t12(b)}</span>`).join('')}</p></section>` : ''}
    <section class="mb-card">
      <h2>Personal training</h2>
      ${m.pt ? `<p>You're on personal training${m.trainer ? ` with <b>${esc(m.trainer)}</b>` : ''}.</p><button class="btn btn-ghost btn-block" data-go="training">Open my plan</button>`
        : (D.requests || []).some(r => r.kind === 'pt' && r.status === 'new') ? '<p class="mb-note">✓ Request sent. The trainer will contact you.</p>'
        : '<p class="muted">A trainer designs a plan for your goal, checked by our medical supervisor.</p><button class="btn btn-ghost btn-block" id="mb-pt">Ask for personal training</button>'}
    </section>
    ${plusCardHTML(D)}
    ${D.gym?.community ? `<a class="btn btn-ghost btn-block wa" href="${esc(D.gym.community)}" target="_blank" rel="noopener">Join our WhatsApp community</a>` : ''}`;
}
function wireHome(D) {
  wirePlus(D);
  $('mb-renew')?.addEventListener('click', () => renewSheet(D));
  $('mb-pt')?.addEventListener('click', () => ptSheet());
  root().querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { MB.tab = b.dataset.go; drawTabs(); draw(); }));
}

/* ---------------- Giants Plus (048_member_plus.sql) ---------------- */
const PLUS_ITEMS = { videos: ['🎬', 'Exercise videos', 'How to do each exercise, in English & اردو'], workout: ['📋', 'Workout plan', 'Your plan from the trainer, day by day'], consult: ['🩺', 'Clinic consultation', 'Nutrition & training advice from our clinic'] };
const plusName = D => D?.plus?.name || 'Giants Plus';
const plusLocked = (D, k) => !!(D?.plus && D.plus[k] && !D.plus.on);
const plusWaiting = D => (D.requests || []).some(r => r.kind === 'plus' && r.status === 'new');
function plusCardHTML(D) {
  const p = D.plus; if (!p) return '';
  const items = Object.keys(PLUS_ITEMS).filter(k => p[k]); if (!items.length) return '';
  const list = `<ul class="mb-plus-list">${items.map(k => `<li><span class="mb-plus-ic">${PLUS_ITEMS[k][0]}</span><span><b>${PLUS_ITEMS[k][1]}</b><span class="muted small">${PLUS_ITEMS[k][2]}</span></span>
    ${p.on ? `<button class="btn btn-ghost sm" data-plus-go="${k}">${k === 'consult' ? 'Ask' : 'Open'}</button>` : ''}</li>`).join('')}</ul>`;
  if (p.on) return `<section class="mb-card mb-plus on"><div class="mb-plus-head"><h2>${esc(p.name)}</h2>
      <span class="pill ${p.paid_until ? 'pill-green' : 'pill-yellow'}">${p.paid_until ? 'Active' : 'Free for now 🎁'}</span></div>
    <p class="muted small">${p.paid_until ? `Active until ${dayFmt(p.paid_until)}.` : `Our launch gift to you${p.free_until ? `, free until ${dayFmt(p.free_until)}` : ''}. Enjoy!`}</p>${list}</section>`;
  return `<section class="mb-card mb-plus"><div class="mb-plus-head"><h2>${esc(p.name)}</h2>${Number(p.price) ? `<span class="pill">${money(p.price)} / month</span>` : ''}</div>
    <p class="muted small">${p.last_until ? `Your ${esc(p.name)} ended on ${dayFmt(p.last_until)}.` : 'Get more from your membership:'}</p>${list}
    ${plusWaiting(D) ? `<p class="mb-note">✓ Request sent. Reception will confirm your ${esc(p.name)}.</p>` : `<button class="btn btn-primary btn-block" data-plus-get>Get ${esc(p.name)}</button>`}</section>`;
}
function lockedHTML(D, k) {
  const p = D.plus || {};
  return `<section class="mb-card mb-locked"><span class="mb-lock">🔒</span><h2>${PLUS_ITEMS[k][1]}</h2>
    <p class="muted">${PLUS_ITEMS[k][1]} ${k === 'videos' ? 'are' : 'is'} part of <b>${esc(plusName(D))}</b>${Number(p.price) ? ` (${money(p.price)} a month)` : ''}.</p>
    ${plusWaiting(D) ? '<p class="mb-note">✓ Request sent. Reception will confirm it.</p>' : `<button class="btn btn-primary btn-block" data-plus-get>Get ${esc(plusName(D))}</button>`}</section>`;
}
function wirePlus(D) {
  root().querySelectorAll('[data-plus-get]').forEach(b => b.addEventListener('click', () => plusSheet(D)));
  root().querySelectorAll('[data-plus-go]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.plusGo;
    if (k === 'consult') return consultSheet(D);
    MB.tab = 'training'; MB.sub = k === 'videos' ? 'videos' : 'plan'; drawTabs(); draw();
  }));
  root().querySelectorAll('[data-consult]').forEach(b => b.addEventListener('click', () => consultSheet(D)));
}
function plusSheet(D) {
  const p = D.plus || {}, price = Number(p.price || 0);
  const body = openModal({ title: `Get ${esc(plusName(D))}`, body: `
    <form id="mb-plf" class="form" novalidate>
      <ul class="mb-plus-list small">${Object.keys(PLUS_ITEMS).filter(k => p[k]).map(k => `<li><span class="mb-plus-ic">${PLUS_ITEMS[k][0]}</span><span><b>${PLUS_ITEMS[k][1]}</b></span></li>`).join('')}</ul>
      <span class="lbl">How long?</span>
      <div class="mb-plans">${[1, 3, 6, 12].map((m, i) => `<label class="plan-card"><input type="radio" name="months" value="${m}" ${i === 0 ? 'checked' : ''}>
        <span><b>${m} month${m === 1 ? '' : 's'}</b></span><b class="num">${money(price * m)}</b></label>`).join('')}</div>
      <span class="lbl">How will you pay?</span>
      <div class="seg mb-seg">${[['cash', 'Cash at desk'], ['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa'], ['bank_transfer', 'Bank']].map(([v, l], i) => `<label><input type="radio" name="method" value="${v}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div id="mb-pl-online" hidden>
        <label>Transaction ID <span class="muted small">(optional)</span><input name="txn" maxlength="60"></label>
        <label>Payment screenshot<input type="file" name="proof" accept="image/*,application/pdf"></label>
        <p class="muted small">Ask reception for the gym's account number before you send money.</p>
      </div>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mb-pl-go">Send request</button></div>
    </form>` });
  const f = body.querySelector('#mb-plf');
  const sync = () => { $('mb-pl-online').hidden = f.method.value === 'cash'; };
  f.addEventListener('input', sync); sync();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('mb-pl-go'), 'Sending…', async () => {
      let proof = null;
      const file = f.method.value !== 'cash' ? f.proof.files[0] : null;
      if (file) { try { proof = await uploadProof(file); } catch (err) { return toast('Couldn\'t upload the screenshot: ' + err.message, 'bad'); } }
      const { error } = await sb.rpc('member_request', { p_kind: 'plus', p_months: Number(f.months.value), p_method: f.method.value, p_txn: f.txn.value || null, p_proof: proof });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Sent. Reception will confirm it.', 'good'); load();
    });
  });
}
function consultSheet(D) {
  if (plusLocked(D, 'consult')) return plusSheet(D);
  if ((D.requests || []).some(r => r.kind === 'consult' && r.status === 'new')) return toast('Your consultation request is already with the clinic. They will contact you soon.');
  const body = openModal({ title: 'Clinic consultation', body: `
    <form id="mb-cf" class="form" novalidate>
      <p class="muted small" style="margin-top:0">Our clinic (Dr Rasheed Wellness Clinic) will contact you to arrange it.</p>
      <span class="lbl">About</span>
      <div class="seg mb-seg">${[['Nutrition', 'Nutrition'], ['Training advice', 'Training'], ['Pain or injury', 'Pain / injury'], ['Other', 'Other']].map(([v, l], i) => `<label><input type="radio" name="topic" value="${v}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <label>What would you like advice on?<textarea name="note" rows="3" maxlength="400" dir="auto" placeholder="e.g. Diet for fat loss, I train 4 days a week"></textarea></label>
      <label>Best time to call <span class="muted small">(optional)</span><input name="when" maxlength="60" placeholder="e.g. after 6 pm"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mb-cf-go">Send</button></div>
    </form>` });
  body.querySelector('#mb-cf').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = f.note.value.trim();
    if (msg.length < 3) return toast('Tell us briefly what you\'d like advice on', 'bad');
    await busy($('mb-cf-go'), 'Sending…', async () => {
      const note = `${f.topic.value}: ${msg}${f.when.value.trim() ? ` (best time: ${f.when.value.trim()})` : ''}`;
      const { error } = await sb.rpc('member_request', { p_kind: 'consult', p_note: note });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Sent. The clinic will contact you.', 'good'); load();
    });
  });
}

/* ---------------- renew ---------------- */
function renewSheet(D) {
  const plans = D.plans || [];
  const body = openModal({ title: 'Renew membership', body: `
    <form id="mb-rn" class="form" novalidate>
      <span class="lbl">Choose a plan</span>
      <div class="mb-plans">${plans.map((p, i) => `<label class="plan-card"><input type="radio" name="plan" value="${p.id}" ${i === 0 && !D.membership.plan || p.name === D.membership.plan ? 'checked' : ''}>
        <span><b>${esc(p.name)}</b><span class="muted small">${p.months ? `${p.months} month${p.months > 1 ? 's' : ''}` : `${p.days} days`}${p.pt ? ' · with PT' : ''}</span></span><b class="num">${money(p.price)}</b></label>`).join('') || '<p class="muted">No plans listed. Please ask at reception.</p>'}</div>
      <span class="lbl">How will you pay?</span>
      <div class="seg mb-seg">${[['cash', 'Cash at desk'], ['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa'], ['bank_transfer', 'Bank']].map(([v, l], i) => `<label><input type="radio" name="method" value="${v}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div id="mb-online" hidden>
        <label>Transaction ID <span class="muted small">(optional)</span><input name="txn" maxlength="60" inputmode="text" placeholder="e.g. 0123456789"></label>
        <label>Payment screenshot<input type="file" name="proof" accept="image/*,application/pdf"></label>
        <p class="muted small">Ask reception for the gym's account number before you send money.</p>
      </div>
      <label>Message <span class="muted small">(optional)</span><textarea name="note" rows="2" maxlength="500" placeholder="e.g. I'll pay on Monday"></textarea></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mb-rn-go">Send request</button></div>
    </form>` });
  const f = body.querySelector('#mb-rn');
  const sync = () => { $('mb-online').hidden = f.method.value === 'cash'; };
  f.addEventListener('input', sync); sync();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (!f.plan?.value) return toast('Choose a plan', 'bad');
    await busy($('mb-rn-go'), 'Sending…', async () => {
      let proof = null;
      const file = f.method.value !== 'cash' ? f.proof.files[0] : null;
      if (file) {
        try { proof = await uploadProof(file); } catch (err) { return toast('Couldn\'t upload the screenshot: ' + err.message, 'bad'); }
      }
      const { error } = await sb.rpc('member_request', { p_kind: 'renewal', p_plan: f.plan.value, p_method: f.method.value, p_txn: f.txn.value || null, p_proof: proof, p_note: f.note.value || null });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Sent. Reception will confirm your renewal.', 'good'); load();
    });
  });
}
async function uploadProof(file) {
  const { data: folder, error } = await sb.rpc('my_member_folder');
  if (error || !folder) throw new Error(error?.message || 'not signed in');
  let blob = file, ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) {          // shrink big photos before upload
    try {
      const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); ext = 'jpg';
    } catch (_) { blob = file; }
  }
  if (blob.size > 6 * 1024 * 1024) throw new Error('the file is over 6 MB');
  const path = `${folder}/${Date.now()}.${ext.replace(/[^a-z0-9]/g, '') || 'jpg'}`;
  const { error: upErr } = await sb.storage.from('member-proofs').upload(path, blob, { contentType: blob.type || file.type || 'image/jpeg' });
  if (upErr) throw upErr;
  return path;
}
function ptSheet() {
  const body = openModal({ title: 'Ask for personal training', body: `
    <form id="mb-ptf" class="form" novalidate>
      <label>Your goal<textarea name="note" rows="3" maxlength="500" placeholder="e.g. Lose 8 kg, back pain, build muscle, train 4 days a week"></textarea></label>
      <p class="muted small">The trainer will contact you about timings and fees.</p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mb-pt-go">Send request</button></div>
    </form>` });
  body.querySelector('#mb-ptf').addEventListener('submit', async e => {
    e.preventDefault();
    await busy($('mb-pt-go'), 'Sending…', async () => {
      const { error } = await sb.rpc('member_request', { p_kind: 'pt', p_note: e.target.note.value || null });
      if (error) return toast(errText(error), 'bad');
      closeModal(); toast('Request sent', 'good'); load();
    });
  });
}

/* ---------------- my plan ---------------- */
function planHTML(D) {
  if (D.workout_locked) return lockedHTML(D, 'workout') + ((D.diet || []).length ? planHTML({ ...D, workout_locked: false }) : '');
  const W = (D.workout || [])[0], diet = D.diet || [];
  if (!W && !diet.length) return `<section class="mb-card"><p>${D.member.pt
    ? 'Your trainer is preparing your plan. It appears here once our medical supervisor has approved it.'
    : 'Workout and nutrition plans come with personal training. Your plan appears here once it is approved.'}</p>
    ${D.member.pt ? '' : '<button class="btn btn-primary btn-block" id="mb-pt">Ask for personal training</button>'}</section>`;
  let html = '';
  if (W) {
    const days = [...new Set(W.items.map(i => i.day))].sort((a, b) => a - b);
    if (!days.includes(MB.planDay)) MB.planDay = days[0] || 1;
    const name = d => (W.day_names || [])[d - 1] || `Day ${d}`;
    html += `<section class="mb-card">
      <h2>${esc(W.name)}</h2>
      <p class="muted small">${[W.goal, W.level, W.days_per_week && `${W.days_per_week} days a week`, W.weeks && `${W.weeks} weeks`].filter(Boolean).map(esc).join(' · ')}</p>
      ${W.precautions ? `<p class="mb-note"><b>Take care:</b> ${esc(W.precautions)}</p>` : ''}
      <div class="seg seg-scroll mb-days-seg" role="tablist">${days.map(d => `<button data-day="${d}" aria-selected="${d === MB.planDay}">${esc(name(d))}</button>`).join('')}</div>
      <ol class="mb-ex">${W.items.filter(i => i.day === MB.planDay).map(i => `<li><b>${esc(i.exercise)}</b>
        <span class="muted small">${[i.sets && `${i.sets} sets`, i.reps && `${i.reps} reps`, i.kg && `${i.kg} kg`, i.rest && `rest ${i.rest}s`].filter(Boolean).join(' · ')}</span>
        ${i.notes ? `<span class="small">${esc(i.notes)}</span>` : ''}${vidFor(i.exercise).length ? howtoHTML(i.exercise) : i.video ? `<a class="small" href="${esc(i.video)}" target="_blank" rel="noopener">▶ How to do it</a>` : ''}</li>`).join('')}</ol>
      ${W.notes ? `<p class="small">${esc(W.notes)}</p>` : ''}
      <p class="muted small">Approved by the medical supervisor${W.approved_at ? ` · ${dayFmt(W.approved_at)}` : ''}</p>
    </section>`;
  }
  html += diet.map(d => `<section class="mb-card"><h2>${esc(d.title)}</h2><p class="mb-diet" dir="auto">${esc(d.content || '')}</p><p class="muted small">Nutrition plan · ${dayFmt(d.date)}</p></section>`).join('');
  return html;
}
function wirePlan() {
  root().querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => { MB.planDay = Number(b.dataset.day); draw(); }));
  $('mb-pt')?.addEventListener('click', () => ptSheet());
}

/* ---------------- training: my plan + exercise videos ---------------- */
const vLang = v => v.language || 'en';
const VL_SHORT = { en: 'English', ur: 'اردو', both: 'English + اردو' };
const langOk = v => MB.vlang === 'all' || vLang(v) === MB.vlang || vLang(v) === 'both';
// All live videos for an exercise in the plan
const vidFor = name => !name ? [] : (MB.videos || []).filter(v => v.exercise && v.exercise.toLowerCase() === String(name).toLowerCase());
// One button in the member's language; if they haven't picked one (or it's missing), one button per language
function howtoHTML(name) {
  const vs = vidFor(name), mine = vs.find(v => MB.vlang !== 'all' && (vLang(v) === MB.vlang || vLang(v) === 'both'));
  if (mine) return `<button class="btn btn-ghost sm mb-howto" data-vplay="${mine.id}">▶ ${MB.vlang === 'ur' ? 'دیکھیں کیسے کرنا ہے' : 'Watch how to do it'}</button>`;
  const by = {}; vs.forEach(v => { by[vLang(v)] = by[vLang(v)] || v; });
  const keys = Object.keys(by);
  if (keys.length === 1) return `<button class="btn btn-ghost sm mb-howto" data-vplay="${by[keys[0]].id}">▶ Watch how to do it${keys[0] === 'ur' ? ' (اردو)' : ''}</button>`;
  return `<span class="mb-howto-row">${['en', 'ur', 'both'].filter(k => by[k]).map(k => `<button class="btn btn-ghost sm mb-howto" data-vplay="${by[k].id}">▶ ${k === 'ur' ? 'اردو' : k === 'en' ? 'English' : 'Watch'}</button>`).join('')}</span>`;
}
const ytId = u => (String(u || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/) || [])[1] || null;
const vDur = s => s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '';
async function loadVideos() {
  const { data, error } = await sb.rpc('member_videos_list');
  if (error) { MB.videos = []; MB.vErr = /member_videos_list|schema cache|function/i.test(error.message) ? 'soon' : errText(error); return; }
  MB.videos = data || []; MB.vErr = null;
  const paths = MB.videos.filter(v => v.thumb_path).map(v => v.thumb_path);
  if (paths.length) {
    const { data: urls } = await sb.storage.from('member-videos').createSignedUrls(paths, 6 * 3600);
    (urls || []).forEach(u => { const v = MB.videos.find(x => x.thumb_path === u.path); if (v) v.thumb = u.signedUrl; });
  }
  MB.videos.forEach(v => { const y = ytId(v.video_url); if (y && !v.thumb) v.thumb = `https://i.ytimg.com/vi/${y}/hqdefault.jpg`; });
}
function trainingHTML(D) {
  const hasPlan = (D.workout || []).length || (D.diet || []).length;
  if (!MB.sub) MB.sub = hasPlan ? 'plan' : 'videos';
  return `<h1 class="mb-h">Training</h1>
    <div class="seg mb-sub" role="tablist">${[['plan', 'My plan'], ['videos', 'Exercise videos']].map(([k, l]) => `<button data-sub="${k}" aria-selected="${MB.sub === k}">${l}</button>`).join('')}</div>
    ${MB.sub === 'plan' ? planHTML(D) : videosHTML()}`;
}
function videosHTML() {
  if (plusLocked(MB.data, 'videos')) return lockedHTML(MB.data, 'videos');
  if (MB.videos === null) return '<section class="mb-card"><p class="muted">Loading videos…</p></section>';
  if (MB.vErr) return `<section class="mb-card"><p class="muted">${MB.vErr === 'soon' ? 'Exercise videos are coming soon.' : esc(MB.vErr)}</p></section>`;
  if (!MB.videos.length) return '<section class="mb-card"><p class="muted">No videos yet. Your trainers will add exercise videos here.</p></section>';
  const hasEn = MB.videos.some(v => vLang(v) === 'en'), hasUr = MB.videos.some(v => vLang(v) === 'ur');
  const pool = MB.videos.filter(langOk);
  const cats = ['All', ...new Set(pool.map(v => v.category))];
  if (!cats.includes(MB.vcat)) MB.vcat = 'All';
  const q = MB.vq.toLowerCase();
  const list = pool.filter(v => (MB.vcat === 'All' || v.category === MB.vcat) && (!q || `${v.title} ${v.exercise || ''} ${v.category}`.toLowerCase().includes(q)));
  return `${hasEn && hasUr || MB.vlang !== 'all' ? `<div class="seg mb-lang" role="tablist" aria-label="Video language">${[['all', 'All'], ['en', 'English'], ['ur', 'اردو']].map(([k, l]) => `<button data-vlang="${k}" aria-selected="${MB.vlang === k}" ${k === 'ur' ? 'lang="ur"' : ''}>${l}</button>`).join('')}</div>` : ''}
    <input class="mb-search" id="mb-vq" type="search" placeholder="Search videos, e.g. squat" value="${esc(MB.vq)}">
    <div class="chips mb-vcats">${cats.map(c => `<button class="chip ${MB.vcat === c ? 'on' : ''}" data-vcat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    ${list.length ? `<div class="mb-vgrid">${list.map(v => `<button class="mb-vcard" data-vplay="${v.id}">
        <span class="mb-vthumb" ${v.thumb ? `style="background-image:url('${esc(v.thumb)}')"` : ''}><span class="mv-play">▶</span>${v.duration ? `<span class="mv-dur">${vDur(v.duration)}</span>` : ''}</span>
        <span class="mb-vtxt"><b dir="auto">${esc(v.title)}</b><span class="muted small">${esc(v.category)}${v.pt ? ' · PT' : ''}</span></span>${hasUr ? `<span class="mb-vlang ${vLang(v)}">${VL_SHORT[vLang(v)]}</span>` : ''}</button>`).join('')}</div>`
      : `<p class="muted">${MB.vlang === 'ur' && !q ? 'No Urdu videos here yet.' : MB.vlang === 'en' && !q ? 'No English videos here yet.' : 'No videos match.'}</p>`}`;
}
async function playVideo(id) {
  const v = (MB.videos || []).find(x => x.id === id); if (!v) return;
  const notes = `${v.exercise ? `<p class="muted small" style="margin:.7rem 0 0">Exercise: ${esc(v.exercise)}</p>` : ''}${v.description ? `<p class="mb-diet" dir="auto" style="margin-top:.5rem">${esc(v.description)}</p>` : ''}`;
  const y = ytId(v.video_url);
  if (y) return openModal({ title: esc(v.title), wide: true, body: `<div class="mv-frame"><iframe src="https://www.youtube-nocookie.com/embed/${y}?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(v.title)}"></iframe></div>${notes}` });
  if (!v.video_path) return window.open(v.video_url, '_blank', 'noopener');
  const { data, error } = await sb.storage.from('member-videos').createSignedUrl(v.video_path, 4 * 3600);
  if (error) return toast(errText(error), 'bad');
  openModal({ title: esc(v.title), wide: true, body: `<video class="mv-video" src="${esc(data.signedUrl)}" controls autoplay playsinline ${v.thumb ? `poster="${esc(v.thumb)}"` : ''}></video>${notes}` });
}
function wireTraining(D) {
  wirePlus(D);
  root().querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () => { MB.sub = b.dataset.sub; draw(); }));
  if (MB.sub === 'plan') wirePlan(D);
  root().querySelectorAll('[data-vlang]').forEach(b => b.addEventListener('click', () => { MB.vlang = b.dataset.vlang; try { localStorage.setItem('gg-m-vlang', MB.vlang); } catch (_) {} draw(); }));
  root().querySelectorAll('[data-vcat]').forEach(b => b.addEventListener('click', () => { MB.vcat = b.dataset.vcat; draw(); }));
  root().querySelectorAll('[data-vplay]').forEach(b => b.addEventListener('click', () => playVideo(b.dataset.vplay)));
  const q = $('mb-vq');
  if (q) q.addEventListener('input', debounce(() => { MB.vq = q.value; const pos = q.selectionStart; draw(); const n = $('mb-vq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 300));
  if (MB.videos === null && !plusLocked(D, 'videos')) loadVideos().then(() => { if (MB.tab === 'training') draw(); });
}

/* ---------------- progress ---------------- */
function weightChart(rows) {
  const pts = rows.filter(r => r.weight != null).slice(-20);
  if (pts.length < 2) return '<p class="muted small">Log your weight a few times to see your chart.</p>';
  const W = 320, H = 140, P = 28, ys = pts.map(r => Number(r.weight)), lo = Math.floor(Math.min(...ys) - 1), hi = Math.ceil(Math.max(...ys) + 1);
  const x = i => P + (i * (W - P - 10)) / (pts.length - 1), y = v => 10 + ((hi - v) * (H - 30)) / (hi - lo || 1);
  const line = pts.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(Number(r.weight)).toFixed(1)}`).join('');
  const d0 = ys[0], d1 = ys[ys.length - 1], diff = (d1 - d0).toFixed(1);
  return `<p class="mb-chart-head"><b>${d1} kg</b> <span class="muted small">${diff > 0 ? '+' : ''}${diff} kg since ${dayFmt(pts[0].date)}</span></p>
    <svg class="mb-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight from ${d0} to ${d1} kg">
      <text x="2" y="${y(hi) + 4}" class="ax">${hi}</text><text x="2" y="${y(lo) + 4}" class="ax">${lo}</text>
      <line x1="${P}" x2="${W - 10}" y1="${y(lo)}" y2="${y(lo)}" class="grid"/>
      <path d="${line}" class="ln"/>${pts.map((r, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(Number(r.weight)).toFixed(1)}" r="3" class="pt"/>`).join('')}
      <text x="${P}" y="${H - 4}" class="ax">${new Date(pts[0].date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text>
      <text x="${W - 10}" y="${H - 4}" class="ax" text-anchor="end">${new Date(pts[pts.length - 1].date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text></svg>`;
}
function progressHTML(D) {
  const rows = D.progress || [];
  return `<h1 class="mb-h">Progress</h1>
    <section class="mb-card">${weightChart(rows)}</section>
    <section class="mb-card"><h2>Log today</h2>
      <form id="mb-log" class="form" novalidate>
        <div class="grid2"><label>Weight (kg)<input name="weight" type="number" inputmode="decimal" step="0.1" min="20" max="350"></label>
          <label>Date<input name="date" type="date" value="${D.member.today}" max="${D.member.today}"></label></div>
        <details class="mb-more-m"><summary>More measurements (optional)</summary>
          <div class="grid2"><label>Waist (cm)<input name="waist" type="number" inputmode="decimal" step="0.1"></label><label>Chest (cm)<input name="chest" type="number" inputmode="decimal" step="0.1"></label>
            <label>Arms (cm)<input name="arms" type="number" inputmode="decimal" step="0.1"></label><label>Thighs (cm)<input name="thighs" type="number" inputmode="decimal" step="0.1"></label>
            <label>Body fat %<input name="fat" type="number" inputmode="decimal" step="0.1"></label></div></details>
        <button class="btn btn-primary btn-block" id="mb-log-go">Save</button>
      </form>
      <p class="muted small">Your trainer can see these to adjust your plan.</p></section>
    ${rows.length ? `<section class="mb-card"><h2>History</h2><table class="table compact"><thead><tr><th>Date</th><th class="num">Weight</th><th class="num">Waist</th></tr></thead><tbody>
      ${rows.slice().reverse().slice(0, 30).map(r => `<tr><td>${dayFmt(r.date)}</td><td class="num">${r.weight ?? '—'}</td><td class="num">${r.waist ?? '—'}</td></tr>`).join('')}</tbody></table></section>` : ''}`;
}
function wireProgress() {
  $('mb-log')?.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, n = k => f[k].value === '' ? null : Number(f[k].value);
    if (n('weight') == null && ['waist', 'chest', 'arms', 'thighs', 'fat'].every(k => n(k) == null)) return toast('Enter your weight', 'bad');
    await busy($('mb-log-go'), 'Saving…', async () => {
      const { error } = await sb.rpc('member_log_measure', { p_date: f.date.value || null, p_weight: n('weight'), p_waist: n('waist'), p_chest: n('chest'), p_arms: n('arms'), p_thighs: n('thighs'), p_fat: n('fat') });
      if (error) return toast(errText(error), 'bad');
      toast('Saved', 'good'); load();
    });
  });
}

/* ---------------- receipts ---------------- */
function receiptsHTML(D) {
  const P = D.payments || [];
  return `<h1 class="mb-h">Receipts</h1>
    ${P.length ? `<ul class="mb-list">${P.map(p => `<li><button data-rc="${p.id}"><span><b>${money(p.amount)}</b> <span class="muted small">${METHOD_LABEL[p.method] || p.method}</span><br>
        <span class="muted small">${dayFmt(p.paid_at)}${p.plan ? ` · ${esc(p.plan)}` : ''}</span></span><span class="muted small">No. ${esc(p.receipt_no)} ›</span></button></li>`).join('')}</ul>`
      : '<section class="mb-card"><p class="muted">No payments yet.</p></section>'}`;
}
function wireReceipts(D) {
  root().querySelectorAll('[data-rc]').forEach(b => b.addEventListener('click', () => {
    const p = D.payments.find(x => x.id === b.dataset.rc), m = D.member;
    const body = openModal({ title: `Receipt No. ${esc(p.receipt_no)}`, body: `
      <div class="receipt print-area" id="receipt">
        <div class="rc-head"><img src="assets/giants-gym-logo.jpg" alt=""><div><strong>${esc(D.gym?.name || 'Giants Gym')}</strong><span>Payment receipt</span></div>
          <div class="rc-no">No. ${esc(p.receipt_no)}<span>${new Date(p.paid_at).toLocaleDateString('en-GB')}</span></div></div>
        <dl class="rc-rows">
          <div><dt>Member</dt><dd>${esc(m.name)} <span class="muted">${esc(m.code || '')}</span></dd></div>
          <div><dt>Section</dt><dd>${SECTION_LABEL[m.section] || ''}</dd></div>
          ${p.plan ? `<div><dt>Plan</dt><dd>${esc(p.plan)}</dd></div><div><dt>Period</dt><dd>${dayFmt(p.start_date)} – ${dayFmt(p.end_date)}</dd></div>` : ''}
          <div class="rc-total"><dt>Paid (${METHOD_LABEL[p.method] || p.method})</dt><dd>${money(p.amount)}</dd></div>
          ${p.txn_ref ? `<div><dt>Transaction ID</dt><dd>${esc(p.txn_ref)}</dd></div>` : ''}
        </dl>
        ${receiptQR()}
        <p class="rc-foot">Thank you for training with us</p>
      </div>
      <div class="btn-row end"><button class="btn btn-primary" id="mb-print">Save / print</button><button class="btn btn-ghost" data-close>Close</button></div>` });
    body.querySelector('#mb-print').addEventListener('click', () => window.print());
  }));
}

/* ---------------- more ---------------- */
function moreHTML(D) {
  const m = D.member, g = D.gym || {}, slots = (g.slots || {})[m.section] || [];
  return `<h1 class="mb-h">More</h1>
    <section class="mb-card"><h2>Recent visits</h2>
      ${(D.visits?.recent || []).length ? `<ul class="mb-visits">${D.visits.recent.map(t => `<li>${dtFmt(t)}</li>`).join('')}</ul>` : '<p class="muted small">No check-ins recorded yet.</p>'}
      <p class="muted small">${D.visits?.last30 ?? 0} visits in the last 30 days</p></section>
    ${D.plus?.consult ? `<section class="mb-card"><h2>Clinic consultation</h2>
      <p class="muted small">Nutrition and training advice from Dr Rasheed Wellness Clinic.${plusLocked(D, 'consult') ? ` Part of ${esc(plusName(D))}.` : ''}</p>
      ${(D.requests || []).some(r => r.kind === 'consult' && r.status === 'new') ? '<p class="mb-note">✓ Request sent. The clinic will contact you.</p>'
        : plusLocked(D, 'consult') ? `<button class="btn btn-primary btn-block" data-plus-get>Get ${esc(plusName(D))}</button>` : '<button class="btn btn-primary btn-block" data-consult>Ask for a consultation</button>'}</section>` : ''}
    <section class="mb-card"><h2>Feedback or complaint</h2>
      <form id="mb-fb" class="form" novalidate>
        <div class="seg mb-seg">${[['feedback', 'Feedback'], ['complaint', 'Complaint'], ['suggestion', 'Idea']].map(([v, l], i) => `<label><input type="radio" name="kind" value="${v}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <div class="mb-rate" role="radiogroup" aria-label="Rating">${['😞', '🙁', '😐', '🙂', '😃'].map((e, i) => `<label><input type="radio" name="rating" value="${i + 1}"><span>${e}</span></label>`).join('')}</div>
        <textarea name="message" rows="3" maxlength="2000" dir="auto" placeholder="Tell us what's good or what we should fix"></textarea>
        <button class="btn btn-primary btn-block" id="mb-fb-go">Send</button>
      </form></section>
    <section class="mb-card"><h2>Gym</h2>
      ${slots.length ? `<p class="small">Today: ${slots.map(([a, b]) => `${t12(a)} – ${t12(b)}`).join(' · ')}</p>` : ''}
      <div class="btn-row wrap">${g.phone ? `<a class="btn btn-ghost sm" href="tel:${esc(g.phone)}">Call the gym</a>` : ''}<a class="btn btn-ghost sm" href="gym.html">Timings & directions</a>
        ${g.community ? `<a class="btn btn-ghost sm wa" href="${esc(g.community)}" target="_blank" rel="noopener">WhatsApp community</a>` : ''}</div></section>
    <div data-install-slot="card"></div>
    <section class="mb-card"><h2>My details</h2>
      <dl class="mb-facts"><div><dt>Member no.</dt><dd>${esc(m.code || '—')}</dd></div><div><dt>Mobile</dt><dd>${esc(m.phone || '—')}</dd></div>
        <div><dt>Member since</dt><dd>${dayFmt(m.joined)}</dd></div><div><dt>Section</dt><dd>${SECTION_LABEL[m.section] || '—'}</dd></div></dl>
      <p class="muted small">Details wrong? Ask at reception.</p>
      <div class="btn-row wrap"><button class="btn btn-ghost sm" id="mb-pin">Change PIN</button><button class="btn btn-ghost sm" id="mb-out">Sign out</button></div></section>`;
}
function wireMore() {
  wirePlus(MB.data);
  $('mb-out').addEventListener('click', async () => { await sb.auth.signOut(); MB.data = null; MB.tab = 'home'; drawLogin(); });
  $('mb-fb').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = f.message.value.trim();
    if (msg.length < 2) return toast('Write a short message', 'bad');
    await busy($('mb-fb-go'), 'Sending…', async () => {
      const { error } = await sb.rpc('member_feedback', { p_kind: f.kind.value, p_rating: Number(f.rating?.value || 0) || null, p_message: msg });
      if (error) return toast(errText(error), 'bad');
      f.reset(); toast('Thank you! The management will read it.', 'good');
    });
  });
  $('mb-pin').addEventListener('click', () => {
    const body = openModal({ title: 'Change PIN', body: `<form id="mb-pinf" class="form" novalidate>
      <label>New 6-digit PIN<input name="a" type="password" inputmode="numeric" maxlength="6" class="pin-input"></label>
      <label>Type it again<input name="b" type="password" inputmode="numeric" maxlength="6" class="pin-input"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mb-pin-go">Save</button></div></form>` });
    body.querySelector('#mb-pinf').addEventListener('submit', async e => {
      e.preventDefault();
      const a = e.target.a.value.trim(), b = e.target.b.value.trim();
      if (!/^\d{6}$/.test(a)) return toast('The PIN must be 6 digits', 'bad');
      if (/^(\d)\1{5}$/.test(a) || a === '123456') return toast('Choose a less obvious PIN', 'bad');
      if (a !== b) return toast('The two PINs are different', 'bad');
      await busy($('mb-pin-go'), 'Saving…', async () => {
        const { error } = await sb.auth.updateUser({ password: pinPassword(a) });
        if (error) return toast(/reauth|recent/i.test(error.message) ? 'Please sign out and in again, then change your PIN.' : errText(error), 'bad');
        closeModal(); toast('PIN changed', 'good');
      });
    });
  });
}

/* ---------------- start ---------------- */
sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && MB.data) { MB.data = null; drawLogin(); } });
load();
