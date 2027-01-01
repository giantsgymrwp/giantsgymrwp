// Personal → Messages, for everyone on the team:
//   staff      private one-to-one chats and the "All staff" group (091)
//   reception  members writing to Gym Reception; each reception sees its own section (091)
//   tasks      one chat for each task: the person doing it, the one who gave it, managers and the administrator (092)
//   training   members asking their trainer about a plan (087); reception never gets these
const MS = { q: '', f: 'all', coach: [], desk: [], staff: [], task: [], open: null, err: {} };
const msCoach = () => ['owner', 'manager', 'trainer'].includes(ME.role), msDesk = () => ['owner', 'manager', 'front_desk', 'phone'].includes(ME.role), msBoss = () => ['owner', 'manager'].includes(ME.role);
const msMissing = e => /coach_|desk_|staff_room|staff_send|task_chat|task_say|schema cache|does not exist|could not find/i.test(e?.message || '');
const MS_ROLE = { owner: 'Administrator', manager: 'Manager', front_desk: 'Reception', trainer: 'Trainer', phone: 'Gym phone' };
const msRole = (r, sec) => [MS_ROLE[r] || '', sec ? SECTION_LABEL[sec] : ''].filter(Boolean).join(', ');
const MS_TAG = { coach: 'Training', desk: 'Reception', staff: '', task: 'Task' };
const MS_FILE = { coach: '087_diet_plans.sql', desk: '091_reception_staff_chat.sql', staff: '091_reception_staff_chat.sql', task: '092_task_chat.sql' }, MS_WHAT = { coach: 'trainer messages', desk: 'staff and reception chats', staff: 'staff and reception chats', task: 'task chats' };
function navBadge(view, n, title) {
  const el = document.querySelector(`#nav [data-view="${view}"]`); el?.querySelector('.nav-badge')?.remove();
  if (n) el?.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="${title}">${n}</span>`);
}

VIEWS.messages = {
  title: 'Messages',
  async render(el) {
    const tabs = [['all', 'All'], ['staff', 'Staff'], ME.role !== 'phone' && ['task', 'Tasks'], msDesk() && ['desk', 'Reception'], msCoach() && ['coach', 'Training'], ['wait', 'Unread']].filter(Boolean);
    if (!tabs.some(t => t[0] === MS.f)) MS.f = 'all';
    MS.open = null;
    el.innerHTML = `<div class="cl-wrap"><div class="cl-side"><div class="cl-head"><input type="search" id="co-q" placeholder="Search" value="${esc(MS.q)}" aria-label="Search messages"><button class="cl-new" id="co-new" aria-label="New message" title="New message">${chIc('plus')}</button></div>
        <div class="chips tight cl-chips" role="group" aria-label="Show">${tabs.map(([k, l]) => `<button class="chip" data-msf="${k}">${l}</button>`).join('')}</div>
        <div id="co-list"><div class="charging"><span></span></div></div></div>
      <div class="cl-pane" id="co-pane"><div class="cl-none"><strong>Choose a chat</strong><span>Your team, and the members who write to you.</span></div></div></div>`;
    $('co-q').addEventListener('input', e => { MS.q = e.target.value; msDraw(); });
    el.querySelectorAll('[data-msf]').forEach(b => b.addEventListener('click', () => { MS.f = b.dataset.msf; msDraw(); }));
    $('co-new').addEventListener('click', msNew);
    await msLoad();
  },
};
// every list at once; one that isn't set up yet doesn't stop the others
async function msFetch() {
  const get = (k, on, fn) => on ? sb.rpc(fn).then(r => r, e => ({ error: e })).then(r => { MS.err[k] = r.error || null; if (!r.error) MS[k] = r.data || []; }) : null;
  await Promise.all([get('coach', msCoach(), 'coach_threads'), get('desk', msDesk(), 'desk_threads'), get('staff', true, 'staff_rooms'), get('task', ME.role !== 'phone', 'task_chats')]);
}
async function msLoad() { await msFetch(); msDraw(); msBadge(); }
// who is waiting for ME: staff messages; reception's own members; a trainer's members (or members without a trainer, for the administrator)
const msMine = t => t.new > 0 && (t.kind === 'staff' || t.kind === 'task' || (t.kind === 'desk' ? ['front_desk', 'phone'].includes(ME.role) : ME.role === 'trainer' || !t.trainer));
const msAll = () => [...MS.staff.map(t => ({ ...t, kind: 'staff', key: 'staff:' + t.room })), ...MS.task.map(t => ({ ...t, kind: 'task', key: 'task:' + t.task })), ...MS.desk.map(t => ({ ...t, kind: 'desk', key: 'desk:' + t.member_id })), ...MS.coach.map(t => ({ ...t, kind: 'coach', key: 'coach:' + t.member_id }))];
const msBadge = () => { const n = msAll().filter(msMine).length, g = $('gp-msgs'); navBadge('messages', n, 'Chats with new messages'); if (g) { g.hidden = !n; g.textContent = n; } };
function msDraw() {
  const box = $('co-list'); if (!box) return;
  const q = MS.q.trim().toLowerCase(), A = msAll();
  document.querySelectorAll('[data-msf]').forEach(b => { b.classList.toggle('on', b.dataset.msf === MS.f); const n = A.filter(t => t.new > 0 && (b.dataset.msf === 'wait' || t.kind === b.dataset.msf)).length; b.querySelector('b')?.remove(); if (n) b.insertAdjacentHTML('beforeend', ` <b>${n}</b>`); });
  // colleagues without a chat yet show under Staff and when searching, so anyone is one tap away
  const tasks = A.filter(t => t.kind === 'task').sort((a, b) => new Date(b.at) - new Date(a.at));
  const L = A.filter(t => !(MS.f === 'all' && !q && t.kind === 'task') && (MS.f === 'all' ? t.at || t.room === 'all' || q : MS.f === 'wait' ? t.new > 0 : t.kind === MS.f) && (!q || `${t.name} ${t.code || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => MS.f === 'staff' || !(a.at && b.at) ? !!b.at - !!a.at || (b.room === 'all') - (a.room === 'all') || String(b.at || '').localeCompare(String(a.at || '')) || a.name.localeCompare(b.name) : new Date(b.at) - new Date(a.at));
  // All: the task chats are one row, so people stay easy to find
  if (MS.f === 'all' && !q && tasks.length) {
    const n = tasks.filter(t => t.new > 0).length, open = tasks.filter(t => t.status === 'open').length, r = { kind: 'tasks', key: 'tasks', name: 'Tasks', at: tasks[0].at, new: n, last: `${open} open${tasks[0] ? `, latest: ${tasks[0].name}` : ''}` };
    const i = L.findIndex(t => new Date(t.at) < new Date(r.at)); L.splice(i < 0 ? L.length : i, 0, r);
  }
  const mk = MS.f === 'all' ? 'staff' : MS.f, miss = MS.err[mk] && MS_FILE[mk];
  box.innerHTML = `${miss ? `<p class="hint small">${msMissing(MS.err[mk]) ? `Run <b>${miss}</b> in Supabase to turn on ${MS_WHAT[mk]}.` : esc(errText(MS.err[mk]))}</p>` : ''}
    ${MS.f === 'desk' && msBoss() && !MS.err.desk ? '<button class="link-btn small" id="ms-faq">Change the ready-made questions</button>' : ''}
    ${L.length && MS.f === 'task' ? msTaskList(L, !!q) : L.length ? `<div class="cl-list">${L.map(t => `<button class="cl-row ${MS.open?.key === t.key ? 'on' : ''}" data-ms="${esc(t.key)}">${msAvatar(t)}
      <span class="cl-main"><span class="cl-a"><strong>${esc(t.name)}</strong>${MS_TAG[t.kind] ? `<i class="cl-tag ${t.kind}">${MS_TAG[t.kind]}</i>` : ''}${t.at ? `<time class="${t.new ? 'new' : ''}">${chWhen(t.at)}</time>` : ''}</span>
        <span class="cl-b"><span class="cl-last" dir="auto">${t.kind === 'tasks' ? esc(t.last) : t.at ? `${t.me ? 'You: ' : t.by ? esc(t.by.split(' ')[0]) + ': ' : ''}${esc(chLast(t.last))}` : t.room === 'all' ? 'Everyone on the team' : msRole(t.role, t.section)}</span>${t.new ? `<b class="cl-n" aria-label="${t.new} new">${t.new}</b>` : ''}</span></span></button>`).join('')}</div>`
      : `<p class="empty">${MS.f === 'wait' ? 'You’re all caught up.' : q ? 'Nobody matches.' : MS.f === 'desk' ? 'No member has written to reception yet.' : MS.f === 'task' ? 'No task chats yet. Open Tasks and tap Chat on a task.' : 'No messages yet. Tap + to start.'}</p>`}`;
  $('ms-faq')?.addEventListener('click', msQuestions);
  $('ms-done')?.addEventListener('click', () => { MS.done = !MS.done; msDraw(); });
  box.querySelectorAll('[data-ms]').forEach(b => b.addEventListener('click', () => { if (b.dataset.ms === 'tasks') { MS.f = 'task'; return msDraw(); } const t = A.find(x => x.key === b.dataset.ms); msOpen({ kind: t.kind, id: t.member_id || t.room || t.task, name: t.name, section: t.section, room: t.room }); }));
}
// Tasks: slim rows in three groups. What needs an answer comes first, finished ones are folded away.
function msTaskList(L, all) {
  const hot = t => t.status === 'open' && (t.new > 0 || t.stage === 'help' || t.stage === 'waiting'), G = [['Needs attention', L.filter(hot)], ['In progress', L.filter(t => t.status === 'open' && !hot(t))]], done = L.filter(t => t.status !== 'open'), show = all || MS.done || done.some(t => t.new > 0);
  const row = t => { const st = t.status === 'open' ? TASK_STAGE[t.stage] : null, last = chLast(t.last);
    return `<button class="tl-row ${MS.open?.key === t.key ? 'on' : ''} ${t.new ? 'new' : ''}" data-ms="${esc(t.key)}"><i class="tl-dot ${st ? st[1] : ''} ${t.status === 'open' ? '' : 'done'}" aria-hidden="true"></i>
      <span class="cl-main"><span class="cl-a"><strong>${esc(t.name)}</strong><time class="${t.new ? 'new' : ''}">${chWhen(t.at)}</time></span>
        <span class="cl-b"><span class="cl-last" dir="auto"><b>${esc((t.code || '').split(' ')[0])}</b>${st ? ` <em class="${st[1]}">${st[0]}</em>` : ''}${st && last === st[0] ? '' : ` ${t.me ? 'You: ' : ''}${esc(last)}`}</span>${t.new ? `<b class="cl-n" aria-label="${t.new} new">${t.new}</b>` : ''}</span></span></button>`; };
  return G.filter(g => g[1].length).map(([h, r]) => `<h3 class="tl-h">${h} <span>${r.length}</span></h3><div class="tl">${r.map(row).join('')}</div>`).join('')
    + (done.length ? `<button type="button" class="tl-h tl-fold" id="ms-done" aria-expanded="${!!show}">Finished <span>${done.length}</span>${chIc('down')}</button>${show ? `<div class="tl">${done.map(row).join('')}</div>` : ''}` : '');
}
const msAvatar = t => t.kind === 'tasks' || t.kind === 'task' ? `<span class="wk-av ms-task ${t.status === 'done' ? 'done' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${t.status === 'done' ? '<path d="m5 12.5 4.5 4.5L19 7.5"/>' : '<path d="M11 6h9M11 12h9M11 18h9"/><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2"/>'}</svg></span>` : t.room === 'all' ? '<img class="wk-av ms-all" src="assets/giants-gym-logo.jpg" alt="">' : `<span class="wk-av sec-${t.section || (t.kind === 'staff' ? 'none' : 'gents')}">${esc(initials(t.name || '?'))}</span>`;

/* ---------- new message ---------- */
function msNew() {
  const opts = [['staff', 'Someone on the team', 'Private, or everyone together'], msDesk() && ['desk', 'A member, from reception', 'About fees, timings or their visit'], msCoach() && ['coach', 'A member, about training', 'About their workout or diet plan']].filter(Boolean);
  const go = k => { if (k === 'staff') { closeModal(); MS.f = 'staff'; msDraw(); return; } (ME.role === 'phone' ? f => gpPickMember(f) : f => memberSearch('Message to…', f))(m => msOpen({ kind: k, id: m.id, name: m.full_name, section: m.section })); };
  const body = openModal({ title: 'New message', body: `<div class="ms-pick">${opts.map(([k, l, d]) => `<button type="button" data-k="${k}"><b>${l}</b><small class="muted">${d}</small></button>`).join('')}</div>` });
  body.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => go(b.dataset.k)));
}
async function msQuestions() {
  const { data } = await sb.from('gyms').select('desk_questions').eq('id', ME.gymRow?.id || ME.gym?.id).maybeSingle().then(r => r, () => ({}));
  const body = openModal({ title: 'Ready-made questions', body: `<form class="form" novalidate><p class="muted small" style="margin-top:0">Members tap one of these to ask reception. One question on each line, up to 12. English or اردو.</p>
    <label>Questions<textarea name="q" rows="10" dir="auto">${esc((data?.desk_questions?.length ? data.desk_questions : DESK_QUESTIONS).join('\n'))}</textarea></label>
    <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ms-qs">Save</button></div></form>` });
  body.querySelector('form').addEventListener('submit', async e => { e.preventDefault(); const p = e.target.q.value.split('\n').map(x => x.trim()).filter(Boolean);
    if (p.length > 12) return toast('Please keep it to 12 questions', 'bad');
    await busy($('ms-qs'), 'Saving…', async () => { const { error } = await sb.rpc('set_desk_questions', { p }); if (error) return toast(errText(error), 'bad'); closeModal(); toast(p.length ? 'Questions saved' : 'Back to the usual questions', 'good'); }); });
}

/* ---------- one chat ---------- */
// with the members attached to messages (096); until that file is run, the chat works as before without them
const msMembers = d => { d.items.forEach(x => { const m = d.members?.[x.id]; if (m) { x.about = m; if ((x.body || '').startsWith('👤 ')) x.body = ''; } }); return d; };
async function msAbout(fn, a) {
  if (!MS.no096) {
    const r = await sb.rpc(fn + '_about', a);
    if (r.error && /_about|schema cache|could not find/i.test(r.error.message || '')) MS.no096 = true;
    else { if (r.data) msMembers(r.data); return r; }
  }
  return sb.rpc(fn, a);
}
const MS_KIND = {
  coach: { get: id => sb.rpc('coach_thread', { p_member: id }), send: (id, t, p, topic) => sb.rpc('coach_reply', { p_member: id, p_body: t, p_topic: topic, ...(p && { p_photo: p }) }), del: 'chat_delete_photo', no: 'You can message members on personal training with you.' },
  desk: { get: id => sb.rpc('desk_thread', { p_member: id }), send: (id, t, p) => sb.rpc('desk_reply', { p_member: id, p_body: t, ...(p && { p_photo: p }) }), del: 'desk_delete_photo', no: 'This member belongs to the other section’s reception.' },
  task: { get: id => msAbout('task_chat', { p_task: id }), send: (id, t, p, _, m) => m ? sb.rpc('task_say_about', { p_task: id, p_body: t, p_member: m.id, ...(p && { p_photo: p }) }) : sb.rpc('task_say', { p_task: id, p_kind: 'note', p_body: t, ...(p && { p_photo: p }) }), del: 'task_delete_photo', no: 'This task was deleted, or it isn’t yours.' },
  staff: { get: id => msAbout('staff_room', { p_room: id }), send: (id, t, p, _, m) => m ? sb.rpc('staff_send_about', { p_room: id, p_body: t, p_member: m.id, ...(p && { p_photo: p }) }) : sb.rpc('staff_send', { p_room: id, p_body: t, ...(p && { p_photo: p }) }), del: 'staff_delete_photo', no: 'This chat isn’t yours.' },
};
// on a computer the chat opens beside the list; on a phone, or from a member's card, it fills the screen
async function msOpen(o) {
  const K = MS_KIND[o.kind], key = `${o.kind}:${o.id}`, team = o.kind === 'staff', task = o.kind === 'task';
  const pane = $('co-pane'), side = pane && !$('modal') && matchMedia('(min-width: 1000px)').matches, wait = '<div class="charging"><span></span></div>', T = `Messages · ${esc(o.name)}`;
  let host;
  if (side) { host = pane; host.classList.remove('has-mp'); host.innerHTML = wait; }
  else { host = $('modal') ? setModal(T, wait) : openModal({ title: T, body: wait, onClose: () => { MS.open = null; msRefresh(); } }); $('modal').classList.add('ch-modal'); }
  let chat = null, state = '', peek = null, about = '', raw = []; const runs = new Set();
  const full = id => { if (!side) closeModal(); openMember(id); };
  // the newest attached member's card opens by itself: beside the chat, or folded under the header on a phone. Closed: it stays closed until another is attached.
  const follow = d => { const x = d.items.slice(-20).reverse().find(i => i.about?.can), m = x?.about || (d.member?.can ? d.member : null), k = x?.id || m?.id || ''; if (!m || k === about) return; about = k; peek.show(m, side); };
  const me = MS.open = { key, load: () => load() }, alive = () => MS.open === me && (chat ? chat.live : host.isConnected);
  if ($('co-list')) msDraw();
  const load = async () => {
    const { data: d, error } = await chOpen(o.kind, o.id, () => K.get(o.id)).then(r => { if (r.data?.tools) msMembers(r.data); return r; }, e => ({ error: e }));
    if (!alive()) return;
    if (error) { if (!chat) { host.innerHTML = `<div class="ch-err"><p class="muted">${error.code === '42501' ? K.no : msMissing(error) ? `Run <b>${MS_FILE[o.kind]}</b> in Supabase to turn this on.` : esc(errText(error))}</p>${side ? '' : '<button class="btn btn-ghost" data-close>Close</button>'}</div>`; } return; }
    if (task) { raw = d.items; d.items = msTaskItems(raw, runs); }
    if (chat && d.status === state) { if (task) msStrip(chat.el, o, d, load); chat.set(d.items); return follow(d); }      // finished or reopened: drawn again
    state = d.status;
    const row = msAll().find(t => t.key === key), name = d.name || o.name, group = o.id === 'all';
    chat = chatMount(host, { full: !side && matchMedia('(max-width: 640px)').matches, title: name,
      sub: task ? `${d.mine ? 'Your task' : `For ${d.who}`}${d.from && !d.from_me && !(d.mine && d.from === d.who) ? `, from ${d.from}` : ''}` : group ? d.people : team ? msRole(d.role, d.section) : [d.code, o.kind === 'desk' ? 'Reception chat' : row?.trainer ? `Trainer: ${row.trainer}` : 'Training chat'].filter(Boolean).join(', '),
      avatar: msAvatar({ kind: o.kind, status: d.status, room: o.id, name, section: d.section || o.section || row?.section }), onBack: side ? null : () => closeModal(),
      people: !!d.members && ME.role !== 'phone', strip: task, placeholder: task ? 'Message about this task' : '',
      extra: ME.role === 'phone' || team || (task && !d.member_id) ? '' : `<button type="button" class="ch-card" aria-label="Open member card" title="Member card">${chIc('person')}</button>`,
      intro: task ? `${d.details ? `<b class="ti-d" dir="auto">${esc(d.details)}</b>` : ''}<small>Seen by ${d.mine ? 'you' : esc(d.who)}, who gave the task, managers and the administrator.</small>` : group ? 'Everyone on the team can read this group.' : team ? 'Only the two of you can read this chat.' : '',
      empty: task ? 'Ask a question, send a photo or say how it’s going.' : 'No messages yet. Say hello.', showBy: x => task ? !x.me : team ? group && !x.me : x.me && x.by && x.by !== ME.name,
      hint: task ? (d.status === 'done' ? 'This task is finished. Reopen it to write again.' : '') : team ? (d.active ? '' : 'This person no longer works here.') : d.plus && d.login ? '' : d.login ? 'This member doesn’t have Giants Plus, so they can’t read messages in the app.' : 'This member doesn’t have a member app login yet.',
      topic: L => o.kind === 'coach' ? [...L].reverse().find(x => !x.me)?.topic || 'general' : undefined,
      folder: d.folder, del: K.del, reload: () => load(), canDel: x => ME.role === 'owner' || (x.mine ?? (x.me && x.by === ME.name)),
      ...(d.tools && { tools: true, names: team || task, react: (id, e) => chReact(o.kind, o.id, id, e), replies: d.quick?.length ? d.quick : MS_QUICK[o.kind], sendNow: team || task,
        ...(msBoss() && { editReplies: s => msQuickEdit(o.kind, d.quick?.length ? d.quick : MS_QUICK[o.kind], s, () => { state = ' '; load(); }), makeTask: (x, s) => msMakeTask(x, s, { member: x.about || (team || task ? null : { id: o.id, name }), from: x.me ? x.by || ME.name : x.by || name }) }) }),
      send: async (t, topic, photo, who, more) => { const r = await (d.tools ? chSend(o.kind, o.id, t, photo, topic, who, more) : K.send(o.id, t, photo, topic, who)); if (!r.error) { await load(); msRefresh(); } return r; } });
    const from = peek?.id; host.querySelector(':scope > .mp')?.remove(); host.classList.remove('has-mp');
    peek = memPeek(host, chat.el, side, full); if (from) about = '';
    chat.el.querySelector('.ch-card')?.addEventListener('click', () => peek.show(d.member || { id: task ? d.member_id : o.id, name: task ? 'Member' : name, code: d.code, section: d.section || o.section }));
    chat.el.querySelector('.ch-list').addEventListener('click', e => { const b = e.target.closest('[data-mb]'), x = b && d.items.concat(chat.items).find(i => i.about?.id === b.dataset.mb); if (x) peek.show(x.about); });
    if (task) {
      chat.el.classList.add('slim');
      chat.el.querySelector('.ch-list').addEventListener('click', e => { const b = e.target.closest('[data-run]'); if (b) { runs.add(b.dataset.run); chat.set(msTaskItems(raw, runs)); } });
      const dt = chat.el.querySelector('.ti-d'); if (dt && dt.scrollHeight > dt.clientHeight + 2) { dt.classList.add('cut'); dt.addEventListener('click', () => dt.classList.toggle('all')); }
    }
    memAttach(chat.el, m => chat.about(m));
    if (task) msStrip(chat.el, o, d, load);
    chat.set(d.items, true); follow(d);
    msRefresh();
  };
  await load();
}
/* ---------- quick replies, and a message that becomes a task (103) ---------- */
const MS_QUICK = {
  staff: ['Ok', 'On it', 'Done', 'I will do it today', 'Please call me'],
  task: ['On it', 'Need more time', 'Please send a photo', 'Ok, thank you', 'I will do it tomorrow'],
  desk: ['Thank you, your payment is confirmed.', 'Please send the payment screenshot.', 'Please visit reception and we will help you.', 'Let me check and reply soon.', 'Your membership is renewed.'],
  coach: ['Good work, keep going!', 'Please send a short video of your form.', 'How did the workout feel?', 'Lower the weight and slow down.', 'I will update your plan.'],
};
function msQuickEdit(kind, now, sheet, after) {
  const s = sheet(`<h3>Quick replies</h3><form class="form" novalidate><p class="muted small" style="margin:0">For everyone who answers in ${{ staff: 'staff', task: 'task', desk: 'reception', coach: 'training' }[kind]} chats. One on each line, up to 12. English or اردو.</p>
    <textarea name="q" rows="8" dir="auto" aria-label="Quick replies">${esc(now.join('\n'))}</textarea><div class="btn-row end"><button type="button" class="btn btn-ghost" data-shut>Cancel</button><button class="btn btn-primary">Save</button></div></form>`, 'Quick replies');
  s.querySelector('form').addEventListener('submit', async e => { e.preventDefault(); const p = e.target.q.value.split('\n').map(x => x.trim()).filter(Boolean); if (p.length > 12) return toast('Please keep it to 12', 'bad');
    await busy(e.target.querySelector('.btn-primary'), 'Saving…', async () => { const { error } = await sb.rpc('set_quick_replies', { p_kind: kind, p }); if (error) return toast(errText(error), 'bad'); s.close(); toast(p.length ? 'Quick replies saved' : 'Back to the usual ones', 'good'); after(); }); });
}
async function msMakeTask(x, sheet, { member, from, title: given, source, done }) {
  const people = await taskPeople().catch(() => []); if (!people.length) return toast('Couldn’t load the team. Check your internet.', 'bad');
  const body = (x.body || '').trim(), line = body.split('\n')[0], title = line.length > 80 ? line.slice(0, 77).replace(/\s+\S*$/, '') + '…' : line, more = given != null || body !== title ? body : '', att = chSecs(x) ? 'a voice message' : CH_PDF.test(x.photo || '') ? 'a PDF file' : x.photo ? 'a photo' : '';
  const s = sheet(`<h3>Make a task</h3><form class="form" novalidate autocomplete="off"><label>Task<input name="title" maxlength="200" dir="auto" value="${esc(given ?? title)}" placeholder="What needs to be done?"></label>
    <label>Details <span class="muted small">(optional)</span><textarea name="details" rows="2" dir="auto">${esc(more)}</textarea></label>
    <label>Who does it?<select name="who"><option value="">Choose</option>${people.map(p => `<option value="${p.id}">${esc(p.full_name)} (${p.id === ME.user.id ? 'me' : ROLE_LABELS[p.role]}${p.section ? ' · ' + SECTION_LABEL[p.section] : ''})</option>`).join('')}</select></label>
    <div class="grid2"><label>Due<input type="date" name="due" value="${todayISO()}" min="${todayISO()}"></label><label class="check urgent-check"><input type="checkbox" name="urgent"> Urgent</label></div>
    ${member ? `<label class="check"><input type="checkbox" name="mem" checked> <span>About ${esc(member.name)}</span></label>` : ''}${att ? `<p class="muted small" style="margin:0">The message has ${att}. It stays in this chat and is not copied to the task.</p>` : ''}
    <p class="error" role="alert" hidden></p><div class="btn-row end"><button type="button" class="btn btn-ghost" data-shut>Cancel</button><button class="btn btn-primary">Give task</button></div></form>`, 'Make a task');
  s.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target.elements, err = t => { const p = s.querySelector('.error'); p.textContent = t; p.hidden = !t; };
    if (!f.title.value.trim()) return err('Write what needs to be done.'); if (!f.who.value) return err('Choose who does it.');
    await busy(s.querySelector('.btn-primary'), 'Saving…', async () => {
      const row = { title: f.title.value.trim(), details: [f.details.value.trim(), source || `From a message by ${from}`].filter(Boolean).join('\n'), assigned_to: f.who.value, due_date: f.due.value || todayISO(), urgent: f.urgent.checked, created_by: ME.user.id, status: 'open', ...(f.mem?.checked && { member_id: member.id }) };
      const { error } = await sb.from('tasks').insert(row); if (error) return err(errText(error));
      const whoName = f.who.selectedOptions[0].textContent.replace(/\s*\(.*\)$/, '');
      s.close(); done?.(whoName); toast(`Task given to ${f.who.selectedOptions[0].textContent.replace(/\s*\(.*\)$/, '')}`, 'good'); updateTaskBadge();
    });
  });
}

/* ---------- task chats (092) ---------- */
const MS_DID = { started: 'started this task', working: 'is working on it', waiting: 'is waiting', help: 'needs help', done: 'marked it done', reopened: 'opened it again', ask: 'asked for an update' };
const MS_IDID = { started: 'started this task', working: 'are working on it', waiting: 'are waiting', help: 'need help', done: 'marked it done', reopened: 'opened it again', ask: 'asked for an update' };
// a new status on its own is a line in the middle; with words it stays a message, with the status over it
const msTaskItem = x => x.kind === 'note' || !MS_DID[x.kind] ? x : { ...x, cls: TASK_STAGE[x.kind]?.[1] || 'ts-' + x.kind, ...(x.body || x.photo || x.gone ? { tag: TASK_UPD_LABEL[x.kind] } : { line: x.me ? `You ${MS_IDID[x.kind]}` : `${x.by || 'Staff'} ${MS_DID[x.kind]}` }) };
// several status lines in a row become the latest one, with the earlier ones a tap away
function msTaskItems(raw, runs) {
  const out = []; let run = [];
  const flush = () => { if (!run.length) return; const l = run[run.length - 1], key = run[0].id; if (run.length > 1 && !runs.has(key)) out.push({ ...l, id: key, more: run.length - 1 }); else out.push(...run); run = []; };
  raw.map(msTaskItem).forEach(x => { if (x.line) run.push(x); else { flush(); out.push(x); } }); flush(); return out;
}
// under the header: when it is due, where it is at, and the buttons to change that
function msStrip(el, o, d, load) {
  const box = el.querySelector('.ch-strip'), open = d.status === 'open', late = open && d.due < todayISO(), st = TASK_STAGE[d.stage];
  const yr = ' ' + todayISO().slice(0, 4), due = `${d.urgent ? 'Urgent. ' : ''}Due ${taskDue(d.due).replace(yr, '')}`;
  const html = `<div class="ts-row"><span class="ts-due ${late ? 'due' : ''}">${open ? esc(due) : `Done ${esc(chWhen(d.done_at))}`}${open && !d.mine && st ? `<em class="${st[1]}">${st[0]}</em>` : ''}</span>
      ${!open ? '<button type="button" class="ts-b" data-tk="reopened">Reopen</button>'
        : `${d.mine ? `<button type="button" class="ts-b ts-now ${st ? st[1] : ''}" aria-expanded="${!!MS.stages}">${st ? st[0] : 'Set status'}${chIc('down')}</button>` : '<button type="button" class="ts-b" data-tk="ask">Ask for update</button>'}<button type="button" class="ts-b ts-ok" data-tk="done">✓ Done</button>`}</div>
    ${open && d.mine && MS.stages ? `<div class="ts-row ts-set" role="group" aria-label="Where is it at?">${Object.entries(TASK_STAGE).map(([k, [l, c]]) => `<button type="button" class="tu-stage ${c}" data-tk="${k}" aria-pressed="${d.stage === k}">${l}</button>`).join('')}</div>` : ''}`;
  if (box._was === html) return; box._was = html; box.innerHTML = html;
  box.querySelector('.ts-now')?.addEventListener('click', () => { MS.stages = !MS.stages; msStrip(el, o, d, load); });
  box.querySelectorAll('[data-tk]').forEach(b => b.addEventListener('click', async () => {
    const k = b.dataset.tk; if (b.getAttribute('aria-pressed') === 'true' || (k === 'done' && !confirmInline(b, 'Tap again: done'))) return;
    MS.stages = false;
    await busy(b, '…', async () => {
      const { error } = await sb.rpc('task_say', { p_task: o.id, p_kind: k }); if (error) return toast(errText(error), 'bad');
      if (k === 'done') toast('Task done ✓', 'good'); await load(); msRefresh(); updateTaskBadge(); if (currentView === 'tasks') drawTasks();
    });
    box._was = ''; if (el.isConnected) load();
  }));
}
const openTaskChat = (id, title) => msOpen({ kind: 'task', id, name: title || 'Task' });
const openCoach = m => msOpen({ kind: 'coach', id: m.id, name: m.full_name, section: m.section });      // from the member card and plans
const msRefresh = () => msLoad().catch(() => {});

/* ---------- live: messages and "Seen" arrive at once; the checks below catch up if the connection drops ---------- */
function msLive() {
  if (!ME.role || window.__msCh) return;
  let t; const go = () => { clearTimeout(t); t = setTimeout(msCatchUp, 150); }, f = `gym_id=eq.${ME.gym?.id || ME.gymRow?.id}`;
  try {
    const ch = (name, tables) => tables.reduce((c, table) => c.on('postgres_changes', { event: '*', schema: 'public', table, filter: f }, go), sb.channel(name)).subscribe();
    window.__msCh = [ME.role !== 'phone' && ch('gym-taskchat', ['task_updates', 'task_reads', 'tasks']), msCoach() && ch('gym-coach', ['coach_messages']), ch('gym-talk', ['staff_messages', 'staff_reads', ...(msDesk() ? ['desk_messages'] : [])])];   // apart, so one missing SQL file doesn't stop the other
  } catch (_) {}
}
function msCatchUp() {
  if (document.hidden || typeof ME === 'undefined' || !ME.role) return;      // unseen on a sleeping screen is not "Seen"
  MS.open?.load(); msRefresh();
}
document.addEventListener('visibilitychange', msCatchUp);
setInterval(() => { if (MS.open && !document.hidden) MS.open.load(); }, 15000);
setInterval(msCatchUp, 60000);
