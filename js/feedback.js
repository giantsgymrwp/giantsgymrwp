// Feedback & complaints sent from the public page (gym.html) — administrator and managers (035_feedback.sql)
const FBK = { status: 'new', kind: 'all' };
const FB_KIND = { feedback: ['Feedback', ''], complaint: ['Complaint', 'pill-red'], suggestion: ['Suggestion', 'pill-blue'], compliment: ['Compliment', 'pill-green'] };
const FB_STATUS = { new: ['New', 'pill-yellow'], in_progress: ['In progress', ''], resolved: ['Resolved', 'pill-green'] };
const FB_FACES = ['😠', '🙁', '😐', '🙂', '🤩'];

VIEWS.feedback = {
  title: 'Feedback',
  async render(el) {
    const { data, error } = await sb.from('gym_feedback').select('*').order('created_at', { ascending: false }).limit(500);
    if (error) {
      el.innerHTML = /gym_feedback|relation|schema cache/i.test(error.message) ? '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Run <b>035_feedback.sql</b> in Supabase (SQL Editor). Then reload the app.</p></div>' : `<p class="error">${esc(errText(error))}</p>`;
      return;
    }
    const all = data, n = k => all.filter(x => x.status === k).length;
    const m30 = all.filter(x => Date.now() - new Date(x.created_at) < 30 * 864e5), rated = m30.filter(x => x.rating);
    const avg = rated.length ? rated.reduce((t, x) => t + x.rating, 0) / rated.length : 0;
    const list = all.filter(x => (FBK.status === 'all' || x.status === FBK.status) && (FBK.kind === 'all' || x.kind === FBK.kind));
    const url = new URL('gym.html', location.href).href;
    el.innerHTML = `
      <div class="stats fb-stats">
        <div class="stat"><span class="stat-label">New</span><span class="stat-value">${n('new')}</span><span class="stat-note">to read</span></div>
        <div class="stat"><span class="stat-label">Last 30 days</span><span class="stat-value">${m30.length}</span><span class="stat-note">${(c => `${c} complaint${c === 1 ? '' : 's'}`)(m30.filter(x => x.kind === 'complaint').length)}</span></div>
        <div class="stat"><span class="stat-label">Average rating</span><span class="stat-value">${avg ? avg.toFixed(1) : '–'}</span><span class="stat-note">${avg ? FB_FACES[Math.round(avg) - 1] + ' from ' + rated.length : 'no ratings yet'}</span></div>
      </div>
      <div class="fb-bar">
        <div class="chips">${[['new', 'New'], ['in_progress', 'In progress'], ['resolved', 'Resolved'], ['all', 'All']].map(([k, l]) => `<button class="chip ${FBK.status === k ? 'on' : ''}" data-fs="${k}">${l} <b>${k === 'all' ? all.length : n(k)}</b></button>`).join('')}</div>
        <select id="fb-kind" aria-label="Type"><option value="all">All types</option>${Object.entries(FB_KIND).map(([k, [l]]) => `<option value="${k}" ${FBK.kind === k ? 'selected' : ''}>${l}s</option>`).join('')}</select>
      </div>
      ${list.length ? `<div class="fb-list">${list.map(fbCard).join('')}</div>`
        : `<div class="empty-big"><strong>${all.length ? 'Nothing here' : 'No feedback yet'}</strong><span class="muted">Members leave feedback on the public page (QR on every receipt): <a href="${esc(url)}" target="_blank" rel="noopener">open it</a>.</span></div>`}`;
    el.querySelectorAll('[data-fs]').forEach(b => b.addEventListener('click', () => { FBK.status = b.dataset.fs; route(true); }));
    $('fb-kind').addEventListener('change', e => { FBK.kind = e.target.value; route(true); });
    el.querySelectorAll('[data-fb]').forEach(c => wireFbCard(c, all.find(x => x.id === c.dataset.fb)));
    fbBadge(n('new'));
  },
};
function fbCard(x) {
  const wa = x.phone && typeof waNumber === 'function' ? waNumber(x.phone) : null;
  return `<article class="fb-card ${x.kind}" data-fb="${x.id}">
    <div class="fb-top">
      ${x.rating ? `<span class="fb-face" title="${x.rating} of 5">${FB_FACES[x.rating - 1]}</span>` : `<span class="fb-face">${x.kind === 'complaint' ? '⚠️' : x.kind === 'suggestion' ? '💡' : '💬'}</span>`}
      <div class="fb-meta"><span class="pill ${FB_KIND[x.kind][1]}">${FB_KIND[x.kind][0]}</span> <span class="pill ${FB_STATUS[x.status][1]}">${FB_STATUS[x.status][0]}</span>
        ${x.section ? `<span class="sec-dot sec-${x.section}"></span> <span class="muted small">${SECTION_LABEL[x.section]}</span>` : ''}
        <span class="muted small">· ${new Date(x.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>
    </div>
    ${x.tags?.length ? `<div class="fb-tags">${x.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
    <p class="fb-msg" dir="auto">${esc(x.message)}</p>
    ${x.name || x.phone || x.member_code ? `<p class="fb-who small">${esc(x.name || '')}${x.member_code ? ` <a href="#members" data-mc="${esc(x.member_code)}">${esc(x.member_code)}</a>` : ''}${x.phone ? ` · ${esc(x.phone)}` : ''}</p>` : '<p class="fb-who small muted">Anonymous</p>'}
    ${x.note ? `<p class="fb-note small"><b>Note:</b> ${esc(x.note)}</p>` : ''}
    <div class="btn-row wrap">
      ${x.status !== 'in_progress' && x.status !== 'resolved' ? '<button class="btn btn-ghost sm" data-st="in_progress">Working on it</button>' : ''}
      ${x.status !== 'resolved' ? '<button class="btn btn-primary sm" data-st="resolved">Resolved</button>' : '<button class="btn btn-ghost sm" data-st="new">Re-open</button>'}
      <button class="btn btn-ghost sm" data-note>${x.note ? 'Edit note' : 'Add note'}</button>
      ${wa ? `<a class="btn btn-ghost sm wa" href="${esc(waHref(wa, `Assalam-o-Alaikum${x.name ? ' ' + x.name.split(' ')[0] : ''}, this is ${ME.gym?.name || 'Giants Gym'} about your ${x.kind}: `))}" target="_blank" rel="noopener">Reply on WhatsApp</a>` : ''}
      ${x.phone ? `<a class="btn btn-ghost sm" href="tel:${esc(x.phone)}">Call</a>` : ''}
      ${ME.role === 'owner' ? '<button class="btn btn-ghost sm danger" data-del>Delete</button>' : ''}
    </div>
  </article>`;
}
function wireFbCard(c, x) {
  const upd = async patch => { const { error } = await sb.from('gym_feedback').update(patch).eq('id', x.id); if (error) return toast(errText(error), 'bad'); route(true); };
  c.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => busy(b, '…', () => upd({ status: b.dataset.st }))));
  c.querySelector('[data-note]').addEventListener('click', () => {
    const body = openModal({ title: 'Note', body: `<form id="fbn" class="form" novalidate><label>Note <span class="muted small">(only the administrator and managers see it)</span><textarea name="n" rows="3" maxlength="500">${esc(x.note || '')}</textarea></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="fbn-go">Save</button></div></form>` });
    body.querySelector('#fbn').addEventListener('submit', e => { e.preventDefault(); busy($('fbn-go'), 'Saving…', async () => { closeModal(); await upd({ note: e.target.n.value.trim() || null }); }); });
  });
  c.querySelector('[data-del]')?.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Delete?')) return;
    const { error } = await sb.from('gym_feedback').delete().eq('id', x.id);
    if (error) return toast(errText(error), 'bad');
    toast('Deleted'); route(true);
  });
  c.querySelector('[data-mc]')?.addEventListener('click', ev => { ev.preventDefault(); MEM.q = x.member_code; location.hash = '#members'; });
}
function fbBadge(n) {
  const a = document.querySelector('#nav [data-view="feedback"]'); if (!a) return;
  a.querySelector('.nav-badge')?.remove();
  if (n) a.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="New feedback">${n}</span>`);
}
async function fbBadgeRefresh() {
  if (!isBossRole(ME.role)) return;
  const { count, error } = await sb.from('gym_feedback').select('id', { count: 'exact', head: true }).eq('status', 'new');
  if (!error) fbBadge(count || 0);
}

/* ---------- Dashboard: feedback & complaints at a glance (like the clinic's) ---------- */
const fbStars = n => n ? `<span class="fb-stars" aria-label="${n} out of 5">${'★'.repeat(n)}<span>${'★'.repeat(5 - n)}</span></span>` : '';
function fbTopics(list) {
  const good = new Map(), bad = new Map();
  list.forEach(f => (f.tags || []).forEach(t => {
    const m = f.kind === 'complaint' || (f.rating && f.rating <= 3) ? bad : f.kind === 'suggestion' ? null : good;
    if (m) m.set(t, (m.get(t) || 0) + 1);
  }));
  const top = m => [...m].sort((a, b) => b[1] - a[1]).slice(0, 4);
  return { good: top(good), bad: top(bad) };
}
function drawHomeFeedback(box, res) {
  if (!box) return;
  if (!res || res.error) {
    box.innerHTML = `<h2>Feedback &amp; complaints</h2><p class="muted small">Run <b>035_feedback.sql</b> in Supabase to collect feedback from the public page.</p>`;
    return;
  }
  const list = res.data || [], rated = list.filter(f => f.rating);
  const avg = rated.length ? rated.reduce((t, f) => t + f.rating, 0) / rated.length : null;
  const fresh = list.filter(f => f.status === 'new').length, openC = list.filter(f => f.kind === 'complaint' && f.status !== 'resolved').length;
  const tp = fbTopics(list), latest = list.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3);
  box.innerHTML = `<div class="panel-head"><h2>Feedback &amp; complaints</h2><a class="btn btn-ghost sm" href="#feedback" onclick="FBK.status='new'">Open</a></div>
    <div class="fb-kpis">
      <div><b>${avg != null ? avg.toFixed(1) : '–'}</b><span>${avg != null ? `${fbStars(Math.round(avg))}<br>${rated.length} rating${rated.length === 1 ? '' : 's'}, 30 days` : 'No ratings yet'}</span></div>
      <div><b>${fresh}</b><span>new to read</span></div>
      <div><b class="${openC ? 'due' : ''}">${openC}</b><span>open complaint${openC === 1 ? '' : 's'}</span></div>
    </div>
    ${tp.bad.length ? `<p class="fb-tops"><b class="due">Needs work:</b> ${tp.bad.map(([t, n]) => `<span class="fb-tag bad">${esc(t)} ×${n}</span>`).join(' ')}</p>` : ''}
    ${tp.good.length ? `<p class="fb-tops"><b class="ok">Going well:</b> ${tp.good.map(([t, n]) => `<span class="fb-tag">${esc(t)} ×${n}</span>`).join(' ')}</p>` : ''}
    ${latest.length ? `<ul class="hist fb-latest">${latest.map(f => `<li><a href="#feedback" onclick="FBK.status='all'"><span><span class="pill ${FB_KIND[f.kind][1]}">${FB_KIND[f.kind][0]}</span> ${fbStars(f.rating)}
        <span class="muted small">${f.section ? SECTION_LABEL[f.section] + ' · ' : ''}${new Date(f.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span><br>
        <span class="small">${esc(f.message.slice(0, 110))}${f.message.length > 110 ? '…' : ''}</span></span>${f.status === 'new' ? '<span class="pill pill-yellow">New</span>' : ''}</a></li>`).join('')}</ul>`
      : '<p class="muted small">Nothing yet. Members can leave feedback from the QR on their receipt, or put up the QR poster at the front desk.</p>'}
    <div class="btn-row"><button class="btn btn-ghost sm" id="hf-poster">QR poster &amp; link</button></div>`;
  box.querySelector('#hf-poster').addEventListener('click', () => typeof openPublicPage === 'function' && openPublicPage());
}
