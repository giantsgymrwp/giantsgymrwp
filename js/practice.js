// Training accounts for new receptionists (supabase/099_practice_accounts.sql).
// While the switch is on, the login works inside a private practice gym: same screens and prices, sample members,
// nothing real. This file adds the task list, the steps bar, the pretend fingerprint machine, and the switch in Settings.
const PR_VIEWS = ['practice', 'members', 'fees', 'payments', 'shop', 'lockers', 'attendance'];
const PR = { p: null, cur: null, open: false, t: null };

const prNames = () => ME.section === 'ladies' ? { exp: 'Ayesha Practice', soon: 'Hina Practice', owe: 'Maryam Practice', plus: 'Sadia Practice', any: 'Zara Practice' }
  : { exp: 'Asad Practice', soon: 'Bilal Practice', owe: 'Danish Practice', plus: 'Imran Practice', any: 'Kamran Practice' };
const prTasks = () => {
  const n = prNames();
  return [
    ['Members and memberships', [
      { id: 'register', view: 'members', name: 'Register a new member', steps: ['Press <b>＋ New registration</b> (on a phone: <b>＋ New member</b>).', 'Type any made-up name and phone number.', 'Type a <b>Gym receipt no.</b>, for example 501.', 'Choose a <b>membership plan</b>. The admission fee is added by itself.', 'Keep <b>Full amount</b> and <b>Cash</b>, check the total, then press <b>Register member</b>.'] },
      { id: 'finger', view: 'members', name: 'Fingerprint ID: add the member’s finger', steps: ['Open the member you just registered. The app has already given them a <b>Fingerprint ID</b>: it is at the top of their card.', 'Read the number. On the real machine you look for this same number.', 'Press <b>Practise on the machine</b> and add their finger.'] },
      { id: 'login', view: 'members', name: 'Give a member their app login', steps: ['Open the member you registered.', 'Next to <b>App login &amp; PIN</b>, press <b>Give login</b>.', 'Press <b>Give login</b> again to save the PIN.', 'You would now press <b>Send on WhatsApp</b>. The PIN is private: give it only to that member.'] },
      { id: 'part', view: 'members', name: 'Register a member who pays part now', steps: ['Press <b>＋ New registration</b> again and fill in another made-up member.', 'Under Paying, choose <b>Part now, rest later</b>.', 'Type the amount they pay today, for example 500, and the day they will pay the rest.', 'Press <b>Register member</b>. The card now shows what they still owe.'] },
      { id: 'balance', view: 'members', name: 'Collect money a member still owes', steps: [`Open <b>${n.owe}</b>. The red label shows what is due.`, 'Press <b>Collect Rs …</b>.', 'Check the amount and how they paid, then press <b>Save payment</b>.'] },
    ]],
    ['Renewals and discounts', [
      { id: 'renew', view: 'members', name: 'Renew an expired membership', steps: [`Open <b>${n.exp}</b>. The membership has ended.`, 'Press <b>Renew / new plan</b> and choose the plan.', 'Check the <b>Start date</b> and end date.', 'Type the <b>Gym receipt no.</b> from the paper receipt, for example 502.', 'Press <b>Renew membership</b>.'] },
      { id: 'discount', view: 'members', name: 'Renew with a discount', steps: [`Open <b>${n.soon}</b> and press <b>Renew / new plan</b>.`, 'Choose the plan. Under <b>Discount</b>, choose <b>Rs 100</b>.', 'See the total go down by Rs 100. Type a gym receipt no.', 'Press <b>Renew membership</b>. In the real app the administrator is told about every discount, so give one only when you are allowed to.'] },
      { id: 'plus', view: 'members', name: 'Add Giants Plus', steps: [`Open <b>${n.plus}</b>.`, 'In the Giants Plus box, press <b>Add Giants Plus</b>.', 'Choose how long, type the amount and how they paid.', 'Press <b>Add Giants Plus</b>.'] },
    ]],
    ['Shop, day pass and lockers', [
      { id: 'shop', view: 'shop', name: 'Sell an item from the shop', steps: ['Press <b>Sell</b>.', 'Tap an item to add it to the sale.', `Under Buyer, type <b>${n.any}</b> and pick the name.`, 'Choose how they paid, then press <b>Sell &amp; get receipt</b>. The stock goes down by itself.'] },
      { id: 'shopdisc', view: 'shop', name: 'Sell with a discount', steps: ['Press <b>Sell</b> and add two items.', 'In <b>Discount on this sale</b>, type 50. You can switch between Rs and %.', 'Check the new total, then press <b>Sell &amp; get receipt</b>.'] },
      { id: 'daypass', view: 'members', name: 'Sell a day pass', steps: ['Press the yellow <b>Day pass</b> button.', 'Type the visitor’s name and how many people.', 'Choose how they paid, then press <b>Save day pass</b>.'] },
      { id: 'locker', view: 'lockers', name: 'Give a locker', steps: ['Tap a free locker, then press <b>Give this locker</b>.', `Choose <b>${n.any}</b> and how many months.`, 'Check the fee and save. The locker now shows as in use.'] },
    ]],
    ['The daily desk', [
      { id: 'checkin', view: 'attendance', name: 'Check a member in by hand', steps: ['Use this when the fingerprint machine is off.', `In <b>Check in by hand</b>, type <b>${n.any}</b>.`, 'Press <b>Check in</b> next to the name.'] },
      { id: 'expense', view: 'payments', name: 'Write down an expense', steps: ['Open the <b>Expenses</b> tab.', 'Choose what it was for, type an amount, for example 100.', 'Keep <b>Desk cash drawer</b> if the money came from the drawer.', 'Press <b>Save expense</b>.'] },
      { id: 'cancel', view: 'members', name: 'Ask to delete a wrong payment', steps: ['Open a member you registered and find <b>Payments</b> on their card.', 'Next to the payment, press <b>Delete</b>.', 'Write why it is wrong, then press <b>Ask to delete</b>. Only the administrator can approve it.'] },
      { id: 'close', view: 'payments', name: 'Close your day', steps: ['Stay on the <b>Today</b> tab and find <b>Close my day</b>.', 'Read <b>Should be in the drawer</b>.', 'Type the same amount in <b>Cash I counted</b>. On a real day you count the notes first.', 'It should say “Matches exactly”. Press <b>Close my day</b>.'] },
    ]],
  ];
};
const prAll = () => prTasks().flatMap(([, l]) => l);
const prDone = id => !!PR.p?.done?.[id];
const prNext = () => prAll().find(t => !prDone(t.id)) || null;
const prSetup = e => /practice_|schema cache|does not exist/i.test(e?.message || '');

/* ---------------- The trainee's side ---------------- */
VIEWS.practice = {
  title: 'Training tasks',
  async render(el) {
    await prLoad(true);
    const all = prAll(), n = all.filter(t => prDone(t.id)).length, next = prNext();
    let i = 0;
    el.innerHTML = `
      <div class="panel pr-top">
        <h2>${n === all.length ? 'All tasks done' : n ? `${n} of ${all.length} tasks done` : `Welcome, ${esc((ME.name || '').split(' ')[0])}`}</h2>
        <div class="pr-bar" role="img" aria-label="${n} of ${all.length} done"><i style="width:${n / all.length * 100}%"></i></div>
        <p>${n === all.length ? 'Well done. The administrator has been told, and will switch your login to the real gym.'
          : 'This is a training account. The members are made up and the money is not real, so you can’t break anything. Do each task on the real screens: it ticks itself when you have done it correctly.'}</p>
        ${next ? `<button class="btn btn-primary" data-prgo="${next.id}">${n ? 'Next task' : 'Start'}: ${next.name}</button>` : ''}
      </div>
      ${prTasks().map(([title, list]) => `<section class="panel pr-part"><h2>${title}</h2><ol class="pr-list" start="${i + 1}">${list.map(t => { i++; const d = prDone(t.id); return `
        <li class="${d ? 'done' : ''}"><span class="pr-no" aria-hidden="true">${d ? '✓' : i}</span><span class="pr-name">${t.name}${d ? '<span class="sr-only"> (done)</span>' : ''}</span>
          <button class="btn btn-ghost sm" data-prgo="${t.id}">${d ? 'Do again' : 'Start'}</button></li>`; }).join('')}</ol></section>`).join('')}`;
    el.querySelectorAll('[data-prgo]').forEach(b => b.addEventListener('click', () => prGo(b.dataset.prgo)));
  },
};
function prGo(id) {
  const t = prAll().find(x => x.id === id); if (!t) return;
  PR.cur = id; PR.open = true; prBar();
  if ($('modal')) closeModal();
  if (location.hash === '#' + t.view) route(true); else location.hash = '#' + t.view;
}
function prBar() {
  let b = $('pr-dock');
  if (!b) { b = document.createElement('div'); b.id = 'pr-dock'; b.className = 'pr-dock'; document.body.prepend(b); document.body.classList.add('pr-on');
    new ResizeObserver(() => document.body.style.setProperty('--pr-h', $('pr-dock').offsetHeight + 'px')).observe(b); }   // screens and forms start below the bar
  const all = prAll(), t = all.find(x => x.id === PR.cur), no = all.indexOf(t) + 1, d = t && prDone(t.id), next = prNext();
  b.innerHTML = `<div class="pr-line"><span class="pr-tag">Training</span>
      <span class="pr-now">${t ? `${d ? '✓' : no + '.'} ${t.name}` : 'Nothing here is real'}</span>
      ${t && d && next ? '<button type="button" id="pr-next">Next task</button>' : t && !d ? `<button type="button" id="pr-steps" aria-expanded="${PR.open}">${PR.open ? 'Hide steps' : 'Show steps'}</button>` : ''}
      <button type="button" id="pr-list">All tasks</button></div>
    ${t && !d && PR.open ? `<ol class="pr-how">${t.steps.map(s => `<li>${s}</li>`).join('')}</ol>` : ''}`;
  $('pr-steps')?.addEventListener('click', () => { PR.open = !PR.open; prBar(); });
  $('pr-next')?.addEventListener('click', () => prGo(next.id));
  $('pr-list').addEventListener('click', () => { if ($('modal')) closeModal(); PR.cur = null; prBar(); if (location.hash === '#practice') route(true); else location.hash = '#practice'; });
}
async function prLoad(quiet) {
  const { data, error } = await sb.rpc('practice_progress').then(r => r, e => ({ error: e }));
  if (error || !data) return;
  if (!data.on) return location.reload();                       // switched off: straight back to the real gym
  const before = PR.p, fresh = before ? prAll().filter(t => data.done[t.id] && !before.done[t.id]) : [];
  if (before && data.started !== before.started) return location.reload();       // started again from the beginning
  PR.p = data;
  if (!fresh.length) return;
  fresh.forEach(t => toast(`Task done: ${t.name}`, 'good'));
  prBar();
  if (!quiet && currentView === 'practice') route(true);
}
function practiceStart() {
  renderNav(ME.role);
  document.querySelectorAll('.home-logo').forEach(a => { a.title = 'Training tasks'; });
  $('me-role').textContent = `Training account${ME.section ? ` · ${SECTION_LABEL[ME.section]}` : ''}`;
  // the fingerprint machine is pretend: sample members are on it, new ones wait for a finger
  const real = sb.rpc.bind(sb);
  sb.rpc = (name, ...a) => name === 'bio_fp_status' ? prFp() : real(name, ...a);
  prBar();
  prLoad().then(prBar);
  clearInterval(PR.t);
  PR.t = setInterval(() => { if (!document.hidden) prLoad(); }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) prLoad(); });
  // nothing leaves the practice gym
  const stop = u => typeof u === 'string' && isWaUrl(u) && (toast('Training account: WhatsApp would open here with the message ready. Nothing was sent.'), true);
  document.addEventListener('click', e => { const a = e.target.closest?.('a[href]'); if (a && stop(a.href)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  const open = window.open.bind(window);
  window.open = (u, ...rest) => stop(u) ? null : open(u, ...rest);
}
async function prFp() {
  const { data } = await sb.from('members').select('id, bio_id, registered_by');
  const f = PR.p?.fingers || [], fp = {};
  (data || []).forEach(m => { if (m.bio_id != null) fp[String(m.bio_id)] = m.registered_by !== ME.user.id || f.includes(m.id) ? 1 : 0; });
  return { data: { connected: true, fp, off: [], synced_at: new Date().toISOString() }, error: null };
}

// The pretend machine: the same buttons as the real one, in the same order
async function practiceMachine(mem) {
  const { data } = await sb.from('members').select('id, full_name, bio_id').order('bio_id');
  const people = (data || []).filter(m => m.bio_id != null);
  let at = 'home', presses = 0, msg = '';
  const body = openModal({ title: 'Fingerprint machine (practice)', body: `<p>Add the finger of <b>${esc(mem.full_name)}</b>. Their Fingerprint ID is <b>${mem.bio_id}</b>.</p><div class="pr-mach" id="pr-mach" aria-live="polite"></div>
    <p class="muted small">The real machine has the same menu. Some members have similar names, so always check the ID number.</p>` });
  const go = (k, m = '') => { at = k; msg = m; draw(); };
  const scr = {
    home: () => ['Giants Gym', 'Press M/OK to open the menu', [['M/OK', () => go('menu')]]],
    menu: () => ['Menu', '', [['User Mgt.', () => go('mgt')], ['User Role', () => go('menu', 'Not this one. Members are under User Mgt.')], ['System', () => go('menu', 'Not this one. Members are under User Mgt.')]]],
    mgt: () => ['User Mgt.', '', [['New User', () => go('mgt', 'Not needed: the laptop has already put the member on the machine. Open All Users.')], ['All Users', () => go('list')]]],
    list: () => ['All Users', '', people.map(p => [`${p.bio_id}  ${p.full_name}`, () => p.id === mem.id ? go('user') : go('list', `That is ID ${p.bio_id}. You need ID ${mem.bio_id}.`)])],
    user: () => [`${mem.bio_id}  ${mem.full_name}`, '', [['Edit', () => go('edit')], ['Delete', () => go('user', 'Never delete a member on the machine. Press Edit.')]]],
    edit: () => ['Edit', '', [['Name', () => go('edit', 'The name is already right. Choose Fingerprint.')], ['Fingerprint', () => { presses = 0; go('scan'); }]]],
    scan: () => ['Fingerprint', `Same finger, 3 times. Pressed ${presses} of 3`, [['Press finger', async () => {
      if (++presses < 3) return draw();
      const { error } = await sb.rpc('practice_finger', { p_member: mem.id });
      if (error) { presses = 0; return toast(errText(error), 'bad'); }
      await prLoad(); go('ok');
    }]]],
    ok: () => ['Saved', 'Finger added. From now on, their punch is a check-in.', [['Back to the member', () => openMember(mem.id)]]],
  };
  const draw = () => {
    const box = $('pr-mach'); if (!box) return;
    const [title, line, btns] = scr[at]();
    box.innerHTML = `<div class="pr-lcd"><b>${esc(title)}</b>${line ? `<span>${esc(line)}</span>` : ''}</div><div class="pr-keys">${btns.map(([l], i) => `<button type="button" class="btn btn-ghost" data-k="${i}">${esc(l)}</button>`).join('')}</div>${msg ? `<p class="pr-msg">${esc(msg)}</p>` : ''}`;
    box.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => btns[b.dataset.k][1]()));
  };
  draw();
  body.querySelector('[data-k]')?.focus();
}

/* ---------------- The switch: Settings → Front desk ---------------- */
async function drawPracticePanel(box) {
  const { data, error } = await sb.rpc('practice_list').then(r => r, e => ({ error: e }));
  if (!box.isConnected) return;
  const head = `<h2>Training accounts</h2><p class="muted small">Switch a receptionist on and their login becomes a training account: the same screens and prices, with made-up members and no real money. They get ${prAll().length} tasks to finish, from registration to closing the day. While it is on they can’t see or change your real members. Their fingerprint attendance still counts.</p>`;
  if (error) { box.innerHTML = head + (prSetup(error) ? '<p class="hint small">Run <b>099_practice_accounts.sql</b> in Supabase once to use this.</p>' : `<p class="error">${esc(errText(error))}</p>`); return; }
  box.innerHTML = head + (data.length ? data.map(s => {
    const p = s.p, on = !!p?.on, n = p ? p.total - p.left : 0;
    return `<div class="pr-staff" data-prs="${s.id}">
      <label class="switch"><input type="checkbox" ${on ? 'checked' : ''}><span class="track"></span><span><strong>${esc(s.name)}</strong> ${on ? '<span class="pill pill-yellow">Training account</span>' : ''}<br>
        <span class="muted small">${s.section ? SECTION_LABEL[s.section] + ' · ' : ''}${p ? p.finished ? `Finished all ${p.total} tasks on ${fmtDay(p.finished)}` : `${n} of ${p.total} tasks done` : 'Not trained in the app yet'}</span></span></label>
      ${p ? `<details><summary>See tasks</summary><ul class="pr-sum">${prAll().map(t => `<li class="${p.done[t.id] ? 'done' : ''}">${p.done[t.id] ? '✓' : '–'} ${t.name}${p.done[t.id] ? '' : '<span class="muted"> · not done</span>'}</li>`).join('')}</ul>
        ${on ? '<button type="button" class="btn btn-ghost sm" data-again>Start again from task 1</button>' : ''}</details>` : ''}</div>`;
  }).join('') : '<p class="muted">No receptionist logins yet. Add one in Staff first.</p>');
  box.querySelectorAll('[data-prs]').forEach(row => {
    const s = data.find(x => x.id === row.dataset.prs), first = s.name.split(' ')[0];
    const set = async (on, restart, el) => {
      el.disabled = true;
      const { error: e } = await sb.rpc('practice_set', { p_staff: s.id, p_on: on, p_restart: restart });
      if (e) { toast(errText(e), 'bad'); return drawPracticePanel(box); }
      toast(restart ? `${first} starts again from task 1` : on ? `${first} is on a training account now. Their app changes within a minute.` : `${first} is back in the real gym`, 'good');
      drawPracticePanel(box);
    };
    row.querySelector('input').addEventListener('change', e => {
      const el = e.target; if (!el.checked) return set(false, false, el);
      el.checked = false;
      const again = s.p && s.p.left === 0;
      const b = openModal({ title: `Training account for ${esc(first)}?`, body: `<p>${esc(first)} won’t be able to serve real members until you switch this off. Don’t switch it on in the middle of their work.</p>
        ${again ? `<p>${esc(first)} has finished the tasks before, so they start from task 1.</p>` : ''}
        <div class="btn-row end"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="pr-yes">Switch on</button></div>` });
      b.querySelector('#pr-yes').addEventListener('click', () => { closeModal(); set(true, !!again, el); });
    });
    row.querySelector('[data-again]')?.addEventListener('click', e => { if (confirmInline(e.currentTarget, 'Clear their practice work?')) set(true, true, e.currentTarget); });
  });
}
