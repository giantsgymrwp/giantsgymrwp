// Personal → Messages, for everyone on the team:
//   staff      private one-to-one chats and the "All staff" group (091)
//   reception  members writing to Gym Reception; each reception sees its own section (091)
//   training   members asking their trainer about a plan (087); reception never gets these
const MS = { q: '', f: 'all', coach: [], desk: [], staff: [], open: null, err: {} };
const msCoach = () => ['owner', 'manager', 'trainer'].includes(ME.role), msDesk = () => ['owner', 'manager', 'front_desk'].includes(ME.role), msBoss = () => ['owner', 'manager'].includes(ME.role);
const msMissing = e => /coach_|desk_|staff_room|staff_send|schema cache|does not exist|could not find/i.test(e?.message || '');
const MS_ROLE = { owner: 'Administrator', manager: 'Manager', front_desk: 'Reception', trainer: 'Trainer' };
const msRole = (r, sec) => [MS_ROLE[r] || '', sec ? SECTION_LABEL[sec] : ''].filter(Boolean).join(', ');
const MS_TAG = { coach: 'Training', desk: 'Reception', staff: '' };
function navBadge(view, n, title) {
  const el = document.querySelector(`#nav [data-view="${view}"]`); el?.querySelector('.nav-badge')?.remove();
  if (n) el?.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="${title}">${n}</span>`);
}

VIEWS.messages = {
  title: 'Messages',
  async render(el) {
    const tabs = [['all', 'All'], ['staff', 'Staff'], msDesk() && ['desk', 'Reception'], msCoach() && ['coach', 'Training'], ['wait', 'Unread']].filter(Boolean);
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
  await Promise.all([get('coach', msCoach(), 'coach_threads'), get('desk', msDesk(), 'desk_threads'), get('staff', true, 'staff_rooms')]);
}
async function msLoad() { await msFetch(); msDraw(); msBadge(); }
// who is waiting for ME: staff messages; reception's own members; a trainer's members (or members without a trainer, for the administrator)
const msMine = t => t.new > 0 && (t.kind === 'staff' || (t.kind === 'desk' ? ME.role === 'front_desk' : ME.role === 'trainer' || !t.trainer));
const msAll = () => [...MS.staff.map(t => ({ ...t, kind: 'staff', key: 'staff:' + t.room })), ...MS.desk.map(t => ({ ...t, kind: 'desk', key: 'desk:' + t.member_id })), ...MS.coach.map(t => ({ ...t, kind: 'coach', key: 'coach:' + t.member_id }))];
const msBadge = () => navBadge('messages', msAll().filter(msMine).length, 'Chats with new messages');
function msDraw() {
  const box = $('co-list'); if (!box) return;
  const q = MS.q.trim().toLowerCase(), A = msAll();
  document.querySelectorAll('[data-msf]').forEach(b => { b.classList.toggle('on', b.dataset.msf === MS.f); const n = A.filter(t => t.new > 0 && (b.dataset.msf === 'wait' || t.kind === b.dataset.msf)).length; b.querySelector('b')?.remove(); if (n) b.insertAdjacentHTML('beforeend', ` <b>${n}</b>`); });
  // colleagues without a chat yet show under Staff and when searching, so anyone is one tap away
  const L = A.filter(t => (MS.f === 'all' ? t.at || t.room === 'all' || q : MS.f === 'wait' ? t.new > 0 : t.kind === MS.f) && (!q || `${t.name} ${t.code || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => MS.f === 'staff' || !(a.at && b.at) ? !!b.at - !!a.at || (b.room === 'all') - (a.room === 'all') || String(b.at || '').localeCompare(String(a.at || '')) || a.name.localeCompare(b.name) : new Date(b.at) - new Date(a.at));
  const miss = MS.f === 'coach' ? MS.err.coach && '087_diet_plans.sql' : ['desk', 'staff'].includes(MS.f) || MS.f === 'all' ? (MS.err[MS.f === 'all' ? 'staff' : MS.f] && '091_reception_staff_chat.sql') : '';
  box.innerHTML = `${miss ? `<p class="hint small">${msMissing(MS.err[MS.f === 'all' ? 'staff' : MS.f]) ? `Run <b>${miss}</b> in Supabase to turn on ${MS.f === 'coach' ? 'trainer messages' : 'staff and reception chats'}.` : esc(errText(MS.err[MS.f === 'all' ? 'staff' : MS.f]))}</p>` : ''}
    ${MS.f === 'desk' && msBoss() && !MS.err.desk ? '<button class="link-btn small" id="ms-faq">Change the ready-made questions</button>' : ''}
    ${L.length ? `<div class="cl-list">${L.map(t => `<button class="cl-row ${MS.open?.key === t.key ? 'on' : ''}" data-ms="${esc(t.key)}">${msAvatar(t)}
      <span class="cl-main"><span class="cl-a"><strong>${esc(t.name)}</strong>${MS_TAG[t.kind] ? `<i class="cl-tag ${t.kind}">${MS_TAG[t.kind]}</i>` : ''}${t.at ? `<time class="${t.new ? 'new' : ''}">${chWhen(t.at)}</time>` : ''}</span>
        <span class="cl-b"><span class="cl-last" dir="auto">${t.at ? `${t.me ? 'You: ' : t.by ? esc(t.by.split(' ')[0]) + ': ' : ''}${esc(t.last)}` : t.room === 'all' ? 'Everyone on the team' : msRole(t.role, t.section)}</span>${t.new ? `<b class="cl-n" aria-label="${t.new} new">${t.new}</b>` : ''}</span></span></button>`).join('')}</div>`
      : `<p class="empty">${MS.f === 'wait' ? 'You’re all caught up.' : q ? 'Nobody matches.' : MS.f === 'desk' ? 'No member has written to reception yet.' : 'No messages yet. Tap + to start.'}</p>`}`;
  $('ms-faq')?.addEventListener('click', msQuestions);
  box.querySelectorAll('[data-ms]').forEach(b => b.addEventListener('click', () => { const t = A.find(x => x.key === b.dataset.ms); msOpen({ kind: t.kind, id: t.member_id || t.room, name: t.name, section: t.section, room: t.room }); }));
}
const msAvatar = t => t.room === 'all' ? '<img class="wk-av ms-all" src="assets/giants-gym-logo.jpg" alt="">' : `<span class="wk-av sec-${t.section || (t.kind === 'staff' ? 'none' : 'gents')}">${esc(initials(t.name || '?'))}</span>`;

/* ---------- new message ---------- */
function msNew() {
  const opts = [['staff', 'Someone on the team', 'Private, or everyone together'], msDesk() && ['desk', 'A member, from reception', 'About fees, timings or their visit'], msCoach() && ['coach', 'A member, about training', 'About their workout or diet plan']].filter(Boolean);
  const go = k => { if (k === 'staff') { closeModal(); MS.f = 'staff'; msDraw(); return; } memberSearch('Message to…', m => msOpen({ kind: k, id: m.id, name: m.full_name, section: m.section })); };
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
const MS_KIND = {
  coach: { get: id => sb.rpc('coach_thread', { p_member: id }), send: (id, t, p, topic) => sb.rpc('coach_reply', { p_member: id, p_body: t, p_topic: topic, ...(p && { p_photo: p }) }), del: 'chat_delete_photo', no: 'You can message members on personal training with you.' },
  desk: { get: id => sb.rpc('desk_thread', { p_member: id }), send: (id, t, p) => sb.rpc('desk_reply', { p_member: id, p_body: t, ...(p && { p_photo: p }) }), del: 'desk_delete_photo', no: 'This member belongs to the other section’s reception.' },
  staff: { get: id => sb.rpc('staff_room', { p_room: id }), send: (id, t, p) => sb.rpc('staff_send', { p_room: id, p_body: t, ...(p && { p_photo: p }) }), del: 'staff_delete_photo', no: 'This chat isn’t yours.' },
};
// on a computer the chat opens beside the list; on a phone, or from a member's card, it fills the screen
async function msOpen(o) {
  const K = MS_KIND[o.kind], key = `${o.kind}:${o.id}`, team = o.kind === 'staff';
  const pane = $('co-pane'), side = pane && !$('modal') && matchMedia('(min-width: 1000px)').matches, wait = '<div class="charging"><span></span></div>', T = `Messages · ${esc(o.name)}`;
  let host;
  if (side) { host = pane; host.innerHTML = wait; }
  else { host = $('modal') ? setModal(T, wait) : openModal({ title: T, body: wait, onClose: () => { MS.open = null; msRefresh(); } }); $('modal').classList.add('ch-modal'); }
  let chat = null;
  const me = MS.open = { key, load: () => load() }, alive = () => MS.open === me && (chat ? chat.live : host.isConnected);
  if ($('co-list')) msDraw();
  const load = async () => {
    const { data: d, error } = await K.get(o.id).then(r => r, e => ({ error: e }));
    if (!alive()) return;
    if (error) { if (!chat) { host.innerHTML = `<div class="ch-err"><p class="muted">${error.code === '42501' ? K.no : msMissing(error) ? `Run <b>${o.kind === 'coach' ? '087_diet_plans.sql' : '091_reception_staff_chat.sql'}</b> in Supabase to turn this on.` : esc(errText(error))}</p>${side ? '' : '<button class="btn btn-ghost" data-close>Close</button>'}</div>`; } return; }
    if (chat) return chat.set(d.items);
    const row = msAll().find(t => t.key === key), name = d.name || o.name, group = o.id === 'all';
    chat = chatMount(host, { full: !side && matchMedia('(max-width: 640px)').matches, title: name,
      sub: group ? d.people : team ? msRole(d.role, d.section) : [d.code, o.kind === 'desk' ? 'Reception chat' : row?.trainer ? `Trainer: ${row.trainer}` : 'Training chat'].filter(Boolean).join(', '),
      avatar: msAvatar({ kind: o.kind, room: o.id, name, section: d.section || o.section || row?.section }), onBack: side ? null : () => closeModal(),
      extra: team ? '' : `<button type="button" class="ch-card" aria-label="Open member card" title="Member card">${chIc('person')}</button>`,
      intro: group ? 'Everyone on the team can read this group.' : team ? 'Only the two of you can read this chat.' : '',
      empty: 'No messages yet. Say hello.', showBy: x => team ? group && !x.me : x.me && x.by && x.by !== ME.name,
      hint: team ? (d.active ? '' : 'This person no longer works here.') : d.plus && d.login ? '' : d.login ? 'This member doesn’t have Giants Plus, so they can’t read messages in the app.' : 'This member doesn’t have a member app login yet.',
      topic: L => o.kind === 'coach' ? [...L].reverse().find(x => !x.me)?.topic || 'general' : undefined,
      folder: d.folder, del: K.del, reload: () => load(), canDel: x => ME.role === 'owner' || (x.mine ?? (x.me && x.by === ME.name)),
      send: async (t, topic, photo) => { const r = await K.send(o.id, t, photo, topic); if (!r.error) { await load(); msRefresh(); } return r; } });
    chat.el.querySelector('.ch-card')?.addEventListener('click', () => { if (!side) closeModal(); openMember(o.id); });
    chat.set(d.items, true);
    msRefresh();
  };
  await load();
}
const openCoach = m => msOpen({ kind: 'coach', id: m.id, name: m.full_name, section: m.section });      // from the member card and plans
const msRefresh = () => msLoad().catch(() => {});

/* ---------- live: messages and "Seen" arrive at once; the checks below catch up if the connection drops ---------- */
function msLive() {
  if (!ME.role || window.__msCh) return;
  let t; const go = () => { clearTimeout(t); t = setTimeout(msCatchUp, 150); }, f = `gym_id=eq.${ME.gym?.id || ME.gymRow?.id}`;
  try {
    const ch = (name, tables) => tables.reduce((c, table) => c.on('postgres_changes', { event: '*', schema: 'public', table, filter: f }, go), sb.channel(name)).subscribe();
    window.__msCh = [msCoach() && ch('gym-coach', ['coach_messages']), ch('gym-talk', ['staff_messages', 'staff_reads', ...(msDesk() ? ['desk_messages'] : [])])];   // two, so one missing SQL file doesn't stop the other
  } catch (_) {}
}
function msCatchUp() {
  if (document.hidden || typeof ME === 'undefined' || !ME.role) return;      // unseen on a sleeping screen is not "Seen"
  MS.open?.load(); msRefresh();
}
document.addEventListener('visibilitychange', msCatchUp);
setInterval(() => { if (MS.open && !document.hidden) MS.open.load(); }, 15000);
setInterval(msCatchUp, 60000);
