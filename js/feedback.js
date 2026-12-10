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
