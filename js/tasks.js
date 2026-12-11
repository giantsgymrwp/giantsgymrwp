// Tasks: administrator / manager give tasks to staff; staff tick them done and can reply
const TASKS = { filter: 'open', who: '' };

async function taskPeople() {
  const { data } = await sb.from('staff').select('id, full_name, role, section, active').eq('active', true).order('full_name');
  const rank = { owner: 3, manager: 0, front_desk: 1, trainer: 2 };
  return (data || []).filter(p => p.role !== 'worker').filter(p => ME.role === 'owner' || p.id === ME.user.id || ['front_desk', 'trainer'].includes(p.role))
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
            <div class="btn-row end"><button class="btn btn-primary" id="t-add">Give task</button></div>
          </form></section>` : `<p class="muted">Tasks the administrator or manager gives you. Tap <b>Mark done</b> when finished; you can add a note back.</p>`}
        <section class="task-list-wrap">
          <div class="panel-head">
            <div class="seg" role="tablist" aria-label="Show"><button data-tf="open" aria-selected="${TASKS.filter === 'open'}">To do</button><button data-tf="done" aria-selected="${TASKS.filter === 'done'}">Done</button></div>
            ${boss ? `<select id="t-who-filter" aria-label="Whose tasks" class="sel-sm"><option value="">Everyone</option>${people.map(p => `<option value="${p.id}" ${TASKS.who === p.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select>` : ''}
          </div>
          <div id="task-box"><div class="charging"><span></span></div></div>
        </section>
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
        const { error } = await sb.from('tasks').insert({ title: f.title.value.trim(), details: f.details.value.trim(), assigned_to: f.who.value,
          due_date: f.due.value || todayISO(), urgent: f.urgent.checked, created_by: ME.user.id, status: 'open' });
        if (error) return toast(/relation|does not exist|schema cache/i.test(error.message) ? 'Run 011_tasks.sql in Supabase first.' : errText(error), 'bad');
        toast(`Task given to ${f.who.selectedOptions[0].textContent.replace(/\s*\(.*\)$/, '')}`, 'good');
        f.title.value = ''; f.details.value = ''; f.urgent.checked = false; f.title.focus();
        drawTasks();
      });
    });
    drawTasks();
  },
};

async function drawTasks() {
  const box = $('task-box'); if (!box) return;
  let q = sb.from('tasks').select('*').eq('status', TASKS.filter);
  if (!isBossRole(ME.role)) q = q.eq('assigned_to', ME.user.id);
  else if (TASKS.who) q = q.eq('assigned_to', TASKS.who);
  q = TASKS.filter === 'open' ? q.order('due_date').order('created_at') : q.order('done_at', { ascending: false }).limit(60);
  const [{ data, error }, names] = await Promise.all([q, staffNames()]);
  if (error) { box.innerHTML = /relation|does not exist|schema cache/i.test(error.message) ? TASK_SETUP : `<p class="error">${esc(errText(error))}</p>`; return; }
  const list = TASKS.filter === 'open' ? data.sort((a, b) => (b.urgent - a.urgent) || a.due_date.localeCompare(b.due_date)) : data;
  box.innerHTML = list.length ? `<ul class="task-list">${list.map(k => taskRow(k, names)).join('')}</ul>`
    : `<div class="empty-big"><strong>${TASKS.filter === 'open' ? (isBossRole(ME.role) ? 'No open tasks' : 'Nothing to do right now') : 'No finished tasks yet'}</strong></div>`;
  wireTaskButtons(box, () => { drawTasks(); updateTaskBadge(); });
}

let STAFF_NAMES = null;
async function staffNames() {
  if (STAFF_NAMES) return STAFF_NAMES;
  const { data } = await sb.from('staff').select('id, full_name');
  return (STAFF_NAMES = Object.fromEntries((data || []).map(s => [s.id, s.full_name])));
}

function taskRow(k, names) {
  const t = todayISO(), overdue = k.status === 'open' && k.due_date < t, mine = k.assigned_to === ME.user.id;
  const boss = isBossRole(ME.role);
  const due = k.due_date === t ? 'Today' : k.due_date === addDaysISO(t, 1) ? 'Tomorrow' : fmtDay(k.due_date);
  return `<li class="task ${k.urgent && k.status === 'open' ? 'urgent' : ''} ${k.status}">
    <div class="task-main">
      <div class="task-title">${k.urgent && k.status === 'open' ? '<span class="pill pill-red">Urgent</span> ' : ''}<strong>${esc(k.title)}</strong></div>
      ${k.details ? `<p class="task-details">${esc(k.details)}</p>` : ''}
      <p class="muted small">${boss ? `For <b>${esc(mine ? 'me' : names[k.assigned_to] || 'staff')}</b> · ` : ''}${k.status === 'open' ? `Due <span class="${overdue ? 'due' : ''}">${due}${overdue ? ' (overdue)' : ''}</span>` : `Done ${new Date(k.done_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}${!mine || !boss ? ` · from ${esc(k.created_by === ME.user.id ? 'me' : names[k.created_by] || 'the administrator')}` : ''}</p>
      ${k.reply ? `<p class="task-reply"><span class="muted small">Reply:</span> ${esc(k.reply)}</p>` : ''}
      <div class="task-replybox" hidden><textarea rows="2" placeholder="Add a note (optional), e.g. Called him, he'll renew on Friday">${esc(k.reply || '')}</textarea></div>
    </div>
    <div class="task-actions">
      ${k.status === 'open' ? `${mine ? `<button class="btn btn-ghost sm" data-note="${k.id}">${k.reply ? 'Edit note' : 'Add note'}</button>` : ''}<button class="btn btn-primary sm" data-done="${k.id}">Mark done</button>`
        : `<button class="btn btn-ghost sm" data-reopen="${k.id}">Reopen</button>`}
      ${boss && (ME.role === 'owner' || k.created_by === ME.user.id) ? `<button class="btn btn-ghost sm danger" data-del="${k.id}" aria-label="Delete task">Delete</button>` : ''}
    </div>
  </li>`;
}

function wireTaskButtons(box, after) {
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
  box.querySelectorAll('[data-done]').forEach(b => b.addEventListener('click', () => {
    const rb = b.closest('.task').querySelector('.task-replybox');
    const upd = { status: 'done' };
    if (rb && !rb.hidden) upd.reply = rb.querySelector('textarea').value.trim() || null;
    save(b, b.dataset.done, upd, 'Task done ✓');
  }));
  box.querySelectorAll('[data-reopen]').forEach(b => b.addEventListener('click', () => save(b, b.dataset.reopen, { status: 'open' }, 'Task reopened')));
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
  box.innerHTML = `<div class="panel-head"><h2>${boss ? 'Staff tasks' : 'My tasks'}</h2><a class="btn btn-ghost sm" href="#tasks">${boss ? 'Give a task' : 'All tasks'}</a></div>
    ${list.length ? `<p class="muted small">${list.length} open${overdue ? ` · <span class="due">${overdue} overdue</span>` : ''}</p>
      <ul class="task-list compact">${list.slice(0, 5).map(k => taskRow(k, names)).join('')}</ul>` : `<p class="empty">${boss ? 'No open tasks.' : 'Nothing to do right now.'}</p>`}`;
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
    }).subscribe();
  } catch (_) {}
}
