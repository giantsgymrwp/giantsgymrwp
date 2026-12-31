// Tasks: administrator / manager give tasks to staff; staff tick them done and can reply
const TASKS = { filter: 'open', who: '' };
const TASK_STAGE = { started: ['Started', 'ts-started'], working: ['Working on it', 'ts-working'], waiting: ['Waiting', 'ts-waiting'], help: ['Need help', 'ts-help'] };
const TASK_UPD_LABEL = { note: '', started: 'Started', working: 'Working on it', waiting: 'Waiting', help: 'Need help', done: 'Done', reopened: 'Reopened', ask: 'Asked for an update' };
const taskAppUrl = () => new URL('app.html', location.href).href.split('#')[0].split('?')[0] + '#tasks';
function taskAskText(person, k) {
  const first = (person?.full_name || '').split(' ')[0];
  return `Assalam-o-Alaikum${first ? ' ' + first : ''}, any update on this task?\n\n*${k.title}*\n\nPlease tap *${TASK_CHAT ? 'Chat' : 'Update'}* on the task in the app: ${taskAppUrl()}`;
}
// 092: the thread of a task is a chat, shared with Messages. Until that file is run, the update boxes below are used.
let TASK_CHAT = null;                                            // { taskId: { new, … } }, or false when 092 isn't there yet
async function taskChats() {
  const { data, error } = await sb.rpc('task_chats').then(r => r, e => ({ error: e }));
  if (error) { if (/task_chats|schema cache|does not exist|could not find/i.test(error.message || '')) TASK_CHAT = false; return; }
  TASK_CHAT = Object.fromEntries((data || []).map(t => [t.task, t]));
}
let TASK_UPD_OK = true;
async function taskUpdates(ids) {
  if (!ids.length || !TASK_UPD_OK) return {};
  const { data, error } = await sb.from('task_updates').select('*').in('task_id', ids).order('at');
  if (error) { if (isSetupErr(error)) TASK_UPD_OK = false; return {}; }
  const m = {}; (data || []).forEach(u => (m[u.task_id] = m[u.task_id] || []).push(u)); return m;
}
const taskWhen = iso => { const d = new Date(iso), t = new Date();
  return d.toDateString() === t.toDateString() ? chTime(iso) : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${chTime(iso)}`; };

async function taskPeople() {
  const { data } = await sb.from('staff').select('id, full_name, role, section, active, phone').eq('active', true).order('full_name');
  const rank = { owner: 3, manager: 0, front_desk: 1, trainer: 2 };
  return (data || []).filter(p => p.role !== 'worker' && p.role !== 'phone').filter(p => ME.role === 'owner' || p.id === ME.user.id || ['front_desk', 'trainer'].includes(p.role))
    .sort((a, b) => rank[a.role] - rank[b.role] || a.full_name.localeCompare(b.full_name));
}
const TASK_SETUP = '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Tasks need <b>011_tasks.sql</b> run in Supabase (SQL Editor). Then reload the app.</p></div>';

VIEWS.tasks = {
  title: 'Tasks',
  async render(el) {
    const boss = isBossRole(ME.role);
    const people = boss ? await taskPeople() : [];
    el.innerHTML = `
      <div class="${boss ? 'task-grid' : ''}">
        ${boss ? `<section class="panel task-new"><h2>Give a task</h2>
          <form id="t-form" class="form" novalidate autocomplete="off">
            <label>Task *<input name="title" placeholder="e.g. Call Usman Tariq about his renewal" maxlength="200"></label>
            <label>Details <span class="muted small">(optional)</span><textarea name="details" rows="2"></textarea></label>
            <label>Assign to<select name="who">${people.map(p => `<option value="${p.id}">${esc(p.full_name)} (${p.id === ME.user.id ? 'me' : ROLE_LABELS[p.role]}${p.section ? ' · ' + SECTION_LABEL[p.section] : ''})</option>`).join('')}</select></label>
            <div class="grid2">
              <label>Due<input type="date" name="due" value="${todayISO()}"></label>
              <label class="check urgent-check"><input type="checkbox" name="urgent"> Urgent</label>
            </div>
            <label class="check"><input type="checkbox" name="wa" ${localStorage.getItem('gg-task-wa') === '0' ? '' : 'checked'}> Also send it on WhatsApp</label>
            <div class="btn-row end"><button class="btn btn-primary" id="t-add">Give task</button></div>
          </form></section>` : `<p class="muted">Tasks the administrator or manager gives you. Tap <b>${TASK_CHAT === false ? 'Update' : 'Chat'}</b> to say where it’s at (started, waiting, need help) or ask a question, and <b>Mark done</b> with a closing note when finished.</p>`}
        <section class="task-list-wrap">
          <div class="panel-head">
            <div class="seg" role="tablist" aria-label="Show"><button data-tf="open" aria-selected="${TASKS.filter === 'open'}">To do</button><button data-tf="done" aria-selected="${TASKS.filter === 'done'}">Done</button></div>
            ${boss ? `<select id="t-who-filter" aria-label="Whose tasks" class="sel-sm"><option value="">Everyone</option>${people.map(p => `<option value="${p.id}" ${TASKS.who === p.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select>` : ''}
          </div>
          <div id="task-box"><div class="charging"><span></span></div></div>
        </section>
        ${boss ? '<section class="panel task-wa" id="task-wa"></section>' : ''}
      </div>`;
    el.querySelectorAll('[data-tf]').forEach(b => b.addEventListener('click', () => {
      TASKS.filter = b.dataset.tf; el.querySelectorAll('[data-tf]').forEach(x => x.setAttribute('aria-selected', x === b)); drawTasks();
    }));
    $('t-who-filter')?.addEventListener('change', e => { TASKS.who = e.target.value; drawTasks(); });
    $('t-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target.elements;
      if (!f.title.value.trim()) return toast('Write what needs to be done', 'bad');
      await busy($('t-add'), 'Saving…', async () => {
        const row = { title: f.title.value.trim(), details: f.details.value.trim(), assigned_to: f.who.value,
          due_date: f.due.value || todayISO(), urgent: f.urgent.checked, created_by: ME.user.id, status: 'open' };
        // open WhatsApp now, while the tap still counts as the user's (phones block pop-ups opened later)
        const person = people.find(x => x.id === row.assigned_to), wantWa = f.wa.checked && person && person.id !== ME.user.id;
        try { localStorage.setItem('gg-task-wa', f.wa.checked ? '1' : '0'); } catch (_) {}
        const waOk = wantWa && waNumber(person.phone), waWin = waOk && !waBizOn() ? window.open('', '_blank') : null;
        const { error } = await sb.from('tasks').insert(row);
        if (error) { waWin?.close(); return toast(/relation|does not exist|schema cache/i.test(error.message) ? 'Run 011_tasks.sql in Supabase first.' : errText(error), 'bad'); }
        const who = f.who.selectedOptions[0].textContent.replace(/\s*\(.*\)$/, '');
        if (waWin) waWin.location.href = waTo(person.phone, taskWaText(person, [row]));
        else if (waOk) location.href = waUrl(waTo(person.phone, taskWaText(person, [row])));
        toast(`Task given to ${who}${wantWa && !waOk ? '. No WhatsApp number saved for them: add it in Staff → Today → Phone' : ''}`, wantWa && !waOk ? 'bad' : 'good');
        f.title.value = ''; f.details.value = ''; f.urgent.checked = false; f.title.focus();
        drawTasks();
      });
    });
    TASKS.people = people;
    drawTasks();
  },
};

// ---------- WhatsApp ----------
const taskDue = d => { const t = todayISO(); return d < t ? `${fmtDay(d)} (overdue)` : d === t ? 'today' : d === addDaysISO(t, 1) ? 'tomorrow' : fmtDay(d); };
function taskWaText(person, list) {
  const from = ME.staff?.full_name || 'the administrator', link = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}app.html#tasks`;
  const one = list.length === 1;
  const lines = list.map((k, i) => `${one ? '' : `${i + 1}. `}${k.urgent ? '🔴 URGENT: ' : ''}*${k.title}*${k.details ? `\n${one ? '' : '   '}${k.details}` : ''}\n${one ? '' : '   '}Due ${taskDue(k.due_date)}`);
  return `Assalam-o-Alaikum ${String(person.full_name || '').split(' ')[0]},\n\n${one ? 'A task for you' : `Your ${list.length} pending tasks`} from ${from} (${ME.gym?.name || 'Giants Gym'}):\n\n${lines.join('\n\n')}\n\nPlease mark ${one ? 'it' : 'each one'} done in the app when finished: ${link}`;
}
// "Send pending tasks on WhatsApp": one message per person with all their open tasks
async function drawTaskWa(open) {
  const box = $('task-wa'); if (!box) return;
  const people = TASKS.people || [];
  const by = {}; (open || []).forEach(k => { (by[k.assigned_to] = by[k.assigned_to] || []).push(k); });
  const rows = people.filter(p => p.id !== ME.user.id && by[p.id]?.length);
  box.innerHTML = `<h2>Send pending tasks on WhatsApp</h2>
    <p class="muted small">One message per person with all their open tasks and a link to mark them done.</p>
    ${rows.length ? `<ul class="task-wa-list">${rows.map(p => {
      const list = by[p.id].sort((a, b) => (b.urgent - a.urgent) || a.due_date.localeCompare(b.due_date));
      const late = list.filter(k => k.due_date < todayISO()).length, urgent = list.filter(k => k.urgent).length;
      const href = waTo(p.phone, taskWaText(p, list));
      return `<li><span><b>${esc(p.full_name)}</b><span class="muted small">${list.length} task${list.length === 1 ? '' : 's'}${urgent ? ` · <span class="due">${urgent} urgent</span>` : ''}${late ? ` · <span class="due">${late} overdue</span>` : ''}</span></span>
        ${href ? `<a class="btn btn-ghost sm wa" href="${esc(href)}" target="_blank" rel="noopener" data-wa-sent="${p.id}">${TASKS.waSent?.has(p.id) ? '✓ Sent · again' : 'Send'}</a>`
          : `<button class="btn btn-ghost sm" data-wa-phone="${p.id}">Add phone</button>`}</li>`; }).join('')}</ul>`
      : '<p class="muted small">No one has pending tasks.</p>'}`;
  box.querySelectorAll('[data-wa-sent]').forEach(a => a.addEventListener('click', () => { (TASKS.waSent = TASKS.waSent || new Set()).add(a.dataset.waSent); setTimeout(() => { a.textContent = '✓ Sent · again'; }, 300); }));
  box.querySelectorAll('[data-wa-phone]').forEach(b => b.addEventListener('click', () => phoneForm(people.find(p => p.id === b.dataset.waPhone))));
}

async function drawTasks() {
  const box = $('task-box'); if (!box) return;
  let q = sb.from('tasks').select('*').eq('status', TASKS.filter);
  if (!isBossRole(ME.role)) q = q.eq('assigned_to', ME.user.id);
  else if (TASKS.who) q = q.eq('assigned_to', TASKS.who);
  q = TASKS.filter === 'open' ? q.order('due_date').order('created_at') : q.order('done_at', { ascending: false }).limit(60);
  const [{ data, error }, names] = await Promise.all([q, staffNames()]);
  if (error) { box.innerHTML = /relation|does not exist|schema cache/i.test(error.message) ? TASK_SETUP : `<p class="error">${esc(errText(error))}</p>`; return; }
  const list = TASKS.filter === 'open' ? data.sort((a, b) => (b.urgent - a.urgent) || a.due_date.localeCompare(b.due_date)) : data;
  const [ups] = await Promise.all([taskUpdates(list.map(k => k.id)), taskChats()]);
  if (box.contains(document.activeElement) && document.activeElement.value) return;      // somebody is typing a closing note
  box.innerHTML = list.length ? `<ul class="task-list">${list.map(k => taskRow(k, names, ups[k.id])).join('')}</ul>`
    : `<div class="empty-big"><strong>${TASKS.filter === 'open' ? (isBossRole(ME.role) ? 'No open tasks' : 'Nothing to do right now') : 'No finished tasks yet'}</strong></div>`;
  wireTaskButtons(box, () => { drawTasks(); updateTaskBadge(); });
  if ($('task-wa')) {
    const all = TASKS.filter === 'open' && !TASKS.who ? data : (await sb.from('tasks').select('*').eq('status', 'open')).data;
    drawTaskWa(all || []);
  }
}

let STAFF_NAMES = null;
async function staffNames() {
  if (STAFF_NAMES) return STAFF_NAMES;
  const { data } = await sb.from('staff').select('id, full_name');
  return (STAFF_NAMES = Object.fromEntries((data || []).map(s => [s.id, s.full_name])));
}

function taskRow(k, names, ups = []) {
  const t = todayISO(), overdue = k.status === 'open' && k.due_date < t, mine = k.assigned_to === ME.user.id;
  const boss = isBossRole(ME.role), open = k.status === 'open';
  const due = k.due_date === t ? 'Today' : k.due_date === addDaysISO(t, 1) ? 'Tomorrow' : fmtDay(k.due_date);
  const who = id => { if (id === ME.user.id) return 'You'; const w = (names[id] || 'Staff').split(' '); return /^(dr|mr|mrs|ms|miss)\.?$/i.test(w[0]) ? w.slice(0, 2).join(' ') : w[0]; };
  const updHTML = u => `<li class="tu ${u.kind}"><span class="tu-who">${esc(who(u.by_staff))}</span>${TASK_UPD_LABEL[u.kind] ? `<span class="tu-k ${TASK_STAGE[u.kind]?.[1] || 'ts-' + u.kind}">${TASK_UPD_LABEL[u.kind]}</span>` : ''}${u.body ? `<span class="tu-b">${esc(u.body)}</span>` : ''}<span class="tu-t">${taskWhen(u.at)}</span></li>`;
  const chat = !!TASK_CHAT && (mine || boss || k.created_by === ME.user.id), fresh = chat && TASK_CHAT[k.id]?.new || 0, lastUp = ups[ups.length - 1];
  const words = u => u.body || (CH_VO.test(u.photo_path || '') ? '🎤 Voice message' : u.photo_path ? '📷 Photo' : u.gone ? 'Message deleted' : '');
  const canPost = !chat && TASK_UPD_OK && open && (mine || boss || k.created_by === ME.user.id);
  const canAsk = TASK_UPD_OK && open && !mine && (boss || k.created_by === ME.user.id);
  const lastMine = ups.filter(u => u.by_staff === k.assigned_to).map(u => u.at).pop() || '';
  const asked = open && ups.some(u => u.kind === 'ask' && u.at > lastMine);
  const person = (TASKS.people || []).find(x => x.id === k.assigned_to);
  const askWa = canAsk && person && waTo(person.phone, taskAskText(person, k));
  const stage = open && k.stage && TASK_STAGE[k.stage];
  return `<li class="task ${k.urgent && open ? 'urgent' : ''} ${k.status}" data-task="${k.id}">
    <div class="task-main">
      <div class="task-title">${k.urgent && open ? '<span class="pill pill-red">Urgent</span> ' : ''}<strong>${esc(k.title)}</strong>${stage ? ` <span class="ts-pill ${stage[1]}">${stage[0]}</span>` : ''}${asked ? ` <span class="ts-pill ts-ask">${mine ? 'Update asked' : 'Update asked · waiting'}</span>` : ''}</div>
      ${k.details ? `<p class="task-details">${esc(k.details)}</p>` : ''}
      <p class="muted small">${boss ? `For <b>${esc(mine ? 'me' : names[k.assigned_to] || 'staff')}</b> · ` : ''}${open ? `Due <span class="${overdue ? 'due' : ''}">${due}${overdue ? ' (overdue)' : ''}</span>` : `Done ${new Date(k.done_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}${!mine || !boss ? ` · from ${esc(k.created_by === ME.user.id ? 'me' : names[k.created_by] || 'the administrator')}` : ''}</p>
      ${k.reply && !ups.length ? `<p class="task-reply"><span class="muted small">Reply:</span> ${esc(k.reply)}</p>` : ''}
      ${chat && lastUp ? `<button type="button" class="tk-last ${fresh ? 'new' : ''}" data-tchat="${k.id}"><b>${esc(who(lastUp.by_staff))}</b>${TASK_UPD_LABEL[lastUp.kind] ? ` <span class="tu-k ${TASK_STAGE[lastUp.kind]?.[1] || 'ts-' + lastUp.kind}">${TASK_UPD_LABEL[lastUp.kind]}</span>` : ''} <span class="tk-w" dir="auto">${esc(words(lastUp))}</span><time>${taskWhen(lastUp.at)}</time></button>` : ''}
      ${ups.length && !chat ? `<ul class="tu-list" data-tu-list>${ups.length > 2 ? `<li class="tu-more"><button type="button" class="link-btn" data-tu-all>Show all ${ups.length} updates</button></li>` : ''}${ups.map((u, i) => updHTML(u).replace('<li class="tu', `<li ${i < ups.length - 2 ? 'hidden ' : ''}class="tu`)).join('')}</ul>` : ''}
      ${k.member_id ? `<div class="tu-ask-row"><button type="button" class="btn btn-ghost sm" data-tmem="${k.member_id}">Open member</button>${k.kind === 'fee' && open ? '<span class="muted small">Closes by itself when they pay.</span>' : ''}</div>` : ''}
      ${canAsk ? `<div class="tu-ask-row"><button class="btn btn-ghost sm" data-ask="${k.id}" title="${esc(person?.full_name || 'They')} gets a notification">Ask for update</button>${askWa ? `<a class="btn btn-ghost sm wa" data-ask-wa="${k.id}" href="${esc(askWa)}" target="_blank" rel="noopener" title="Ask ${esc(person.full_name)} on WhatsApp">Ask on WhatsApp</a>` : ''}</div>` : ''}
      ${canPost ? `<div class="tu-box" hidden>
        ${mine ? `<div class="tu-stages" role="radiogroup" aria-label="Where is it at">${Object.entries(TASK_STAGE).map(([key, [l, c]]) => `<button type="button" class="tu-stage ${c}" data-stage="${key}" aria-pressed="${k.stage === key}">${l}</button>`).join('')}</div>` : ''}
        <textarea rows="2" maxlength="1000" placeholder="${mine ? 'What’s the update? e.g. Called him, he’ll renew on Friday' : 'Reply or add an update'}"></textarea>
        <div class="btn-row end"><button type="button" class="btn btn-ghost sm" data-tu-cancel>Cancel</button><button type="button" class="btn btn-primary sm" data-tu-post>Post update</button></div>
      </div>` : ''}
      ${open && TASK_UPD_OK ? `<div class="tu-close" hidden>
        <textarea rows="2" maxlength="1000" placeholder="Closing note: how did it go? (optional)"></textarea>
        <div class="btn-row end"><button type="button" class="btn btn-ghost sm" data-close-cancel>Cancel</button><button type="button" class="btn btn-primary sm" data-done-ok="${k.id}">✓ Mark done</button></div>
      </div>` : ''}
      <div class="task-replybox" hidden><textarea rows="2" placeholder="Add a note (optional), e.g. Called him, he'll renew on Friday">${esc(k.reply || '')}</textarea></div>
    </div>
    <div class="task-actions">
      ${open && boss && !mine ? taskWaBtn(k) : ''}
      ${chat && (open || ups.length) ? `<button class="btn ${fresh || (asked && mine) ? 'btn-primary' : 'btn-ghost'} sm tk-chat" data-tchat="${k.id}">Chat${fresh ? ` <b>${fresh}</b>` : ''}</button>` : ''}
      ${open ? `${canPost ? `<button class="btn ${asked && mine ? 'btn-primary' : 'btn-ghost'} sm" data-tu-open>${mine ? 'Update' : 'Reply'}</button>` : mine && !chat ? `<button class="btn btn-ghost sm" data-note="${k.id}">${k.reply ? 'Edit note' : 'Add note'}</button>` : ''}<button class="btn btn-primary sm" data-done="${k.id}">Mark done</button>`
        : `<button class="btn btn-ghost sm" data-reopen="${k.id}">Reopen</button>`}
      ${boss && (ME.role === 'owner' || k.created_by === ME.user.id) ? `<button class="btn btn-ghost sm danger" data-del="${k.id}" aria-label="Delete task">Delete</button>` : ''}
    </div>
  </li>`;
}

function taskWaBtn(k) {
  const p = (TASKS.people || []).find(x => x.id === k.assigned_to);
  const href = p && waTo(p.phone, taskWaText(p, [k]));
  return href ? `<a class="btn btn-ghost sm wa" href="${esc(href)}" target="_blank" rel="noopener" title="Send this task to ${esc(p.full_name)} on WhatsApp">WhatsApp</a>`
    : p ? `<button class="btn btn-ghost sm" data-wa-phone="${p.id}" title="No WhatsApp number saved">Add phone</button>` : '';
}

function wireTaskButtons(box, after) {
  box.querySelectorAll('[data-wa-phone]').forEach(b => b.addEventListener('click', () => phoneForm((TASKS.people || []).find(p => p.id === b.dataset.waPhone))));
  const save = async (btn, id, upd, msg) => busy(btn, '…', async () => {
    const { error } = await sb.from('tasks').update(upd).eq('id', id);
    if (error) return toast(errText(error), 'bad');
    if (msg) toast(msg, 'good'); after();
  });
  box.querySelectorAll('[data-note]').forEach(b => b.addEventListener('click', () => {
    const li = b.closest('.task'), rb = li.querySelector('.task-replybox');
    if (rb.hidden) { rb.hidden = false; rb.querySelector('textarea').focus(); b.textContent = 'Save note'; return; }
    save(b, b.dataset.note, { reply: rb.querySelector('textarea').value.trim() || null }, 'Note saved');
  }));
  const post = async (taskId, kind, body) => {
    const { error } = await sb.from('task_updates').insert({ task_id: taskId, kind, body: body || null, by_staff: ME.user.id });
    return error;
  };
  box.querySelectorAll('[data-tchat]').forEach(b => b.addEventListener('click', () => openTaskChat(b.dataset.tchat, b.closest('.task').querySelector('.task-title strong')?.textContent)));
  box.querySelectorAll('[data-tmem]').forEach(b => b.addEventListener('click', () => openMember(b.dataset.tmem)));
  box.querySelectorAll('[data-ask]').forEach(b => b.addEventListener('click', () => busy(b, 'Asking…', async () => {
    const err = await post(b.dataset.ask, 'ask', null);
    if (err) return toast(isSetupErr(err) || /check constraint|violates/i.test(err.message || '') ? 'Run 073_task_ask_update.sql in Supabase first' : errText(err), 'bad');
    toast('Asked: they get a notification, and you’ll be told when they update', 'good'); after();
  })));
  box.querySelectorAll('[data-ask-wa]').forEach(a => a.addEventListener('click', () => {
    // WhatsApp opens from the link itself; record the ask alongside
    post(a.dataset.askWa, 'ask', 'Asked on WhatsApp').then(err => { if (!err) setTimeout(after, 800); });
  }));
  box.querySelectorAll('[data-tu-all]').forEach(b => b.addEventListener('click', () => {
    b.closest('[data-tu-list]').querySelectorAll('li[hidden]').forEach(li => { li.hidden = false; }); b.closest('li').remove();
  }));
  box.querySelectorAll('[data-tu-open]').forEach(b => b.addEventListener('click', () => {
    const li = b.closest('.task'), bx = li.querySelector('.tu-box');
    li.querySelector('.tu-close') && (li.querySelector('.tu-close').hidden = true);
    bx.hidden = !bx.hidden; if (!bx.hidden) bx.querySelector('textarea').focus();
  }));
  box.querySelectorAll('.tu-box').forEach(bx => {
    let stage = null;
    bx.querySelectorAll('[data-stage]').forEach(s => s.addEventListener('click', () => {
      stage = s.getAttribute('aria-pressed') === 'true' && stage === s.dataset.stage ? null : s.dataset.stage;
      bx.querySelectorAll('[data-stage]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.stage === stage)));
    }));
    bx.querySelector('[data-tu-cancel]').addEventListener('click', () => { bx.hidden = true; });
    bx.querySelector('[data-tu-post]').addEventListener('click', e => busy(e.currentTarget, 'Posting…', async () => {
      const body = bx.querySelector('textarea').value.trim();
      if (!body && !stage) return toast('Choose where it’s at or write an update', 'bad');
      const err = await post(bx.closest('.task').dataset.task, stage || 'note', body);
      if (err) return toast(isSetupErr(err) ? 'Run 072_task_updates.sql in Supabase first' : errText(err), 'bad');
      toast('Update posted', 'good'); after();
    }));
  });
  box.querySelectorAll('[data-close-cancel]').forEach(b => b.addEventListener('click', () => { b.closest('.tu-close').hidden = true; }));
  box.querySelectorAll('[data-done-ok]').forEach(b => b.addEventListener('click', () => busy(b, 'Saving…', async () => {
    const note = b.closest('.tu-close').querySelector('textarea').value.trim();
    const { error } = await sb.from('tasks').update({ status: 'done', ...(note ? { reply: note } : {}) }).eq('id', b.dataset.doneOk);
    if (error) return toast(errText(error), 'bad');
    await post(b.dataset.doneOk, 'done', note);
    toast('Task done ✓', 'good'); after();
  })));
  box.querySelectorAll('[data-done]').forEach(b => b.addEventListener('click', () => {
    const cl = b.closest('.task').querySelector('.tu-close');
    if (cl) { b.closest('.task').querySelector('.tu-box') && (b.closest('.task').querySelector('.tu-box').hidden = true); cl.hidden = false; cl.querySelector('textarea').focus(); return; }
    const rb = b.closest('.task').querySelector('.task-replybox');
    const upd = { status: 'done' };
    if (rb && !rb.hidden) upd.reply = rb.querySelector('textarea').value.trim() || null;
    save(b, b.dataset.done, upd, 'Task done ✓');
  }));
  box.querySelectorAll('[data-reopen]').forEach(b => b.addEventListener('click', async () => { await save(b, b.dataset.reopen, { status: 'open' }, 'Task reopened'); if (TASK_UPD_OK) post(b.dataset.reopen, 'reopened', null); }));
  box.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirmInline(b, 'Tap again')) return;
    await busy(b, '…', async () => {
      const { error } = await sb.from('tasks').delete().eq('id', b.dataset.del);
      if (error) return toast(errText(error), 'bad');
      toast('Task deleted'); after();
    });
  }));
}

// Open-task count on the Tasks menu item
async function updateTaskBadge() {
  const a = document.querySelector('.nav-item[data-view="tasks"]'); if (!a) return;
  let q = sb.from('tasks').select('id', { count: 'exact', head: true }).eq('status', 'open');
  q = isBossRole(ME.role) ? q.lt('due_date', todayISO()) : q.eq('assigned_to', ME.user.id);
  const { count, error } = await q;
  a.querySelector('.nav-badge')?.remove();
  if (!error && count) a.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="${isBossRole(ME.role) ? 'Overdue tasks' : 'Open tasks'}">${count}</span>`);
}

// Dashboard card: my tasks (staff) or tasks overview (administrator / manager)
async function drawHomeTasks(box) {
  const boss = isBossRole(ME.role), t = todayISO();
  let q = sb.from('tasks').select('*').eq('status', 'open').order('due_date').limit(50);
  if (!boss) q = q.eq('assigned_to', ME.user.id);
  const [{ data, error }, names] = await Promise.all([q, staffNames()]);
  if (error) { box.remove(); return; }
  const list = data.sort((a, b) => (b.urgent - a.urgent) || a.due_date.localeCompare(b.due_date));
  const overdue = list.filter(k => k.due_date < t).length;
  if (boss && !TASKS.people) TASKS.people = await taskPeople();
  const [ups] = await Promise.all([taskUpdates(list.slice(0, 5).map(k => k.id)), taskChats()]);
  box.innerHTML = `<div class="panel-head"><h2>${boss ? 'Staff tasks' : 'My tasks'}</h2><a class="btn btn-ghost sm" href="#tasks">${boss ? 'Give a task' : 'All tasks'}</a></div>
    ${list.length ? `<p class="muted small">${list.length} open${overdue ? ` · <span class="due">${overdue} overdue</span>` : ''}</p>
      <ul class="task-list compact">${list.slice(0, 5).map(k => taskRow(k, names, ups[k.id])).join('')}</ul>` : `<p class="empty">${boss ? 'No open tasks.' : 'Nothing to do right now.'}</p>`}`;
  wireTaskButtons(box, () => drawHomeTasks(box));
}

// Live: new tasks pop up straight away
function watchTasks() {
  try {
    if (!sb.channel || window.__taskCh) return;
    window.__taskCh = sb.channel('gym-tasks').on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, p => {
      const k = p?.new;
      if (p?.eventType === 'INSERT' && k?.assigned_to === ME.user.id && k.created_by !== ME.user.id) toast(`${k.urgent ? 'Urgent task' : 'New task'}: ${k.title}`, 'good');
      updateTaskBadge();
      if (currentView === 'tasks') drawTasks();
    }).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'task_updates' }, () => { if (currentView === 'tasks') drawTasks(); }).subscribe();
  } catch (_) {}
}
