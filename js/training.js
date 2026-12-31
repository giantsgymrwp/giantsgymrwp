// Training & updates — the administrator posts "what's new" notes and training videos; staff watch them here
// (037_training_updates.sql). Each post can be for everyone or only managers / receptionists / trainers.
const TRN = { show: 'all', seen: new Set(), list: null, popupDone: false, lang: 'all' };
const TRN_ROLES = [['manager', 'Managers'], ['front_desk', 'Receptionists'], ['trainer', 'Trainers']];
const TRN_LANG = { en: 'English', ur: 'اردو Urdu', both: 'English + Urdu' };
try { TRN.lang = localStorage.getItem('gg-trn-lang') || 'all'; } catch (_) {}
const TRN_MAX = 50 * 1024 * 1024;

async function trnLoad() {
  const [{ data, error }, seen] = await Promise.all([
    sb.from('app_updates').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(200),
    sb.from('app_update_seen').select('update_id, user_id, seen_at'),
  ]);
  if (error) throw error;
  TRN.list = data || [];
  TRN.seenAll = seen.data || [];
  TRN.seen = new Set(TRN.seenAll.filter(s => s.user_id === ME.user.id).map(s => s.update_id));
  return TRN.list;
}
const trnUnseen = () => ME.role === 'owner' ? [] : (TRN.list || []).filter(u => !TRN.seen.has(u.id));

VIEWS.training = {
  title: 'Training',
  async render(el) {
    try { await trnLoad(); } catch (error) {
      el.innerHTML = /app_updates|relation|schema cache/i.test(error.message) ? '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Run <b>037_training_updates.sql</b> in Supabase (SQL Editor). Then reload the app.</p></div>' : `<p class="error">${esc(errText(error))}</p>`;
      return;
    }
    const owner = ME.role === 'owner', all = TRN.list;
    const n = k => all.filter(u => u.kind === k).length, unseen = trnUnseen().length;
    const langOk = u => TRN.lang === 'all' || !u.language || u.language === 'both' || u.language === TRN.lang;
    const list = all.filter(u => (TRN.show === 'all' || (TRN.show === 'new' ? !TRN.seen.has(u.id) : u.kind === TRN.show)) && langOk(u));
    const hasLang = all.some(u => u.language === 'en' || u.language === 'ur');
    el.innerHTML = `
      <div class="trn-top">
        <div class="chips">${[['all', 'All', all.length], ['training', 'Training videos', n('training')], ['update', 'App updates', n('update')], ...(owner ? [] : [['new', 'Not seen yet', unseen]])]
          .map(([k, l, c]) => `<button class="chip ${TRN.show === k ? 'on' : ''}" data-ts="${k}">${l} <b>${c}</b></button>`).join('')}</div>
        ${owner ? '<button class="btn btn-primary" id="trn-add">+ Post update or video</button>' : ''}
      </div>
      ${hasLang || TRN.lang !== 'all' ? `<div class="chips trn-lang" aria-label="Language">${[['all', 'All languages'], ['en', 'English'], ['ur', 'اردو Urdu']]
        .map(([k, l]) => `<button class="chip ${TRN.lang === k ? 'on' : ''}" data-tl="${k}">${l}</button>`).join('')}</div>` : ''}
      ${list.length ? `<div class="trn-list">${list.map(trnCard).join('')}</div>`
        : `<div class="empty-big"><strong>${all.length ? 'Nothing here' : 'No updates yet'}</strong><span class="muted">${owner ? 'Post a training video or a note about what changed in the app. Your staff get a notification and see it here.' : 'When the administrator adds a training video or changes the app, it shows here.'}</span></div>`}`;
    el.querySelectorAll('[data-ts]').forEach(b => b.addEventListener('click', () => { TRN.show = b.dataset.ts; route(true); }));
    el.querySelectorAll('[data-tl]').forEach(b => b.addEventListener('click', () => { TRN.lang = b.dataset.tl; try { localStorage.setItem('gg-trn-lang', TRN.lang); } catch (_) {} route(true); }));
    $('trn-add')?.addEventListener('click', () => trnForm());
    el.querySelectorAll('[data-tu]').forEach(c => trnWire(c, all.find(u => u.id === c.dataset.tu)));
    trnBadge();
  },
};

function trnWho(u) {
  return u.roles?.length ? u.roles.map(r => (TRN_ROLES.find(x => x[0] === r) || [r, r])[1]).join(', ') : 'All staff';
}
function trnCard(u) {
  const owner = ME.role === 'owner', isNew = !owner && !TRN.seen.has(u.id), hasVid = u.video_path || u.video_url;
  const seenN = owner ? new Set(TRN.seenAll.filter(s => s.update_id === u.id).map(s => s.user_id)).size : 0;
  return `<article class="trn-card ${u.kind} ${isNew ? 'is-new' : ''}" data-tu="${u.id}">
    <div class="trn-head">
      <span class="trn-ic" aria-hidden="true">${u.kind === 'training' ? '▶' : '★'}</span>
      <div class="trn-meta">
        <div class="trn-tags"><span class="pill ${u.kind === 'training' ? 'pill-blue' : 'pill-yellow'}">${u.kind === 'training' ? 'Training video' : 'App update'}</span>
          ${isNew ? '<span class="pill pill-green">New</span>' : ''}${u.pinned ? '<span class="pill">Pinned</span>' : ''}
          ${u.language ? `<span class="muted small">${TRN_LANG[u.language]}</span>` : ''}</div>
        <h3 dir="auto">${esc(u.title)}</h3>
        <span class="muted small">${fmtDay(u.created_at.slice(0, 10))}${owner ? ` · for ${esc(trnWho(u))}` : ''}</span>
      </div>
    </div>
    ${u.body ? `<p class="trn-body" dir="auto">${esc(u.body)}</p>` : ''}
    ${hasVid ? `<div class="trn-video" data-vid>${u.video_path
      ? '<button class="trn-play" data-play aria-label="Play video"><span>▶</span>Play video</button>'
      : `<a class="btn btn-ghost" href="${esc(u.video_url)}" target="_blank" rel="noopener" data-link>▶ Watch the video</a>`}</div>` : ''}
    <div class="btn-row wrap">
      ${isNew ? `<button class="btn btn-primary sm" data-got>✓ ${hasVid ? 'I have watched it' : 'Got it'}</button>` : ''}
      ${owner ? `<button class="btn btn-ghost sm" data-seen>Seen by ${seenN}</button><button class="btn btn-ghost sm" data-edit>Edit</button><button class="btn btn-ghost sm danger" data-del>Delete</button>` : ''}
    </div>
  </article>`;
}
async function trnMarkSeen(u) {
  if (ME.role === 'owner' || TRN.seen.has(u.id)) return;
  const { error } = await sb.from('app_update_seen').insert({ update_id: u.id });
  if (!error || /duplicate/i.test(error.message)) { TRN.seen.add(u.id); trnBadge(); }
}
function trnWire(c, u) {
  c.querySelector('[data-play]')?.addEventListener('click', async e => {
    const b = e.currentTarget; b.disabled = true; b.lastChild.textContent = 'Loading…';
    const { data, error } = await sb.storage.from('training').createSignedUrl(u.video_path, 4 * 3600);
    if (error || !data?.signedUrl) { b.disabled = false; b.lastChild.textContent = 'Play video'; return toast(error ? errText(error) : 'Video not found', 'bad'); }
    const v = document.createElement('video');
    Object.assign(v, { src: data.signedUrl, controls: true, autoplay: true, playsInline: true, preload: 'metadata' });
    v.addEventListener('play', () => trnMarkSeen(u), { once: true });
    b.replaceWith(v);
  });
  c.querySelector('[data-link]')?.addEventListener('click', () => trnMarkSeen(u));
  c.querySelector('[data-got]')?.addEventListener('click', async () => { await trnMarkSeen(u); route(true); });
  c.querySelector('[data-edit]')?.addEventListener('click', () => trnForm(u));
  c.querySelector('[data-seen]')?.addEventListener('click', () => trnSeenList(u));
  c.querySelector('[data-del]')?.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Delete for everyone?')) return;
    const { error } = await sb.from('app_updates').delete().eq('id', u.id);
    if (error) return toast(errText(error), 'bad');
    if (u.video_path) sb.storage.from('training').remove([u.video_path]).catch(() => {});
    toast('Deleted'); route(true);
  });
}

async function trnSeenList(u) {
  const { data: staff } = await sb.from('staff').select('*').eq('active', true).order('full_name');
  const people = (staff || []).filter(s => s.role !== 'owner' && s.role !== 'worker' && s.role !== 'phone' && s.has_login !== false && (!u.roles?.length || u.roles.includes(s.role)));
  const at = new Map(TRN.seenAll.filter(s => s.update_id === u.id).map(s => [s.user_id, s.seen_at]));
  const row = s => `<li><span class="avatar sm">${esc(initials(s.full_name))}</span><span><strong>${esc(s.full_name)}</strong><br><span class="muted small">${ROLE_LABELS[s.role] || s.role}</span></span>
    ${at.has(s.id) ? `<span class="pill pill-green">✓ ${new Date(at.get(s.id)).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>` : '<span class="pill pill-red">Not yet</span>'}</li>`;
  const done = people.filter(s => at.has(s.id)), left = people.filter(s => !at.has(s.id));
  openModal({ title: `Seen · ${esc(u.title)}`, body: `
    <p class="muted" style="margin-top:0">${done.length} of ${people.length} ${u.kind === 'training' ? 'have watched it' : 'have seen it'}.</p>
    <ul class="trn-seen">${[...left, ...done].map(row).join('') || '<li class="muted">Nobody this is meant for yet.</li>'}</ul>
    <div class="btn-row end"><button class="btn btn-ghost" data-close>Close</button></div>` });
}

function trnForm(u) {
  const edit = !!u, kind = u?.kind || 'training';
  const body = openModal({ title: edit ? 'Edit post' : 'Post an update or training video', wide: true, body: `
    <form id="trn-form" class="form" novalidate autocomplete="off">
      <div><span class="lbl">What is it?</span><div class="seg">${[['training', 'Training video'], ['update', 'App update']].map(([v, l]) => `<label><input type="radio" name="kind" value="${v}" ${kind === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
      <label>Title *<input name="title" maxlength="120" value="${esc(u?.title || '')}" dir="auto" placeholder="e.g. How to renew a membership"></label>
      <label>What changed / what to learn<textarea name="body" rows="5" maxlength="4000" dir="auto" placeholder="e.g. You can now close the day from Payments. Count the cash, enter it, and tap Close my day.">${esc(u?.body || '')}</textarea></label>
      <div><span class="lbl">Who is it for? <span class="muted small">(tick none = all staff)</span></span>
        <div class="trn-roles">${TRN_ROLES.map(([v, l]) => `<label class="check"><input type="checkbox" name="roles" value="${v}" ${u?.roles?.includes(v) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
      <div><span class="lbl">Language</span><div class="seg">${[['', 'Not set'], ['en', 'English'], ['ur', 'Urdu'], ['both', 'Both']].map(([v, l]) => `<label><input type="radio" name="lang" value="${v}" ${(u?.language || '') === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
      <fieldset class="trn-vid-box"><legend>Video <span class="muted small">(optional)</span></legend>
        ${u?.video_path ? `<p class="small" id="trn-has">A video is uploaded. <label class="check inline"><input type="checkbox" name="dropvid"><span>Remove it</span></label></p>` : ''}
        <label>Upload a video file <span class="muted small">MP4, up to 50 MB</span><input type="file" name="file" accept="video/mp4,video/webm,video/quicktime"></label>
        <label>…or paste a link <span class="muted small">YouTube or Google Drive</span><input name="url" type="url" value="${esc(u?.video_url || '')}" placeholder="https://"></label>
      </fieldset>
      <label class="switch"><input type="checkbox" name="pinned" ${u?.pinned ? 'checked' : ''}><span class="track"></span><span><strong>Pin to the top</strong><br><span class="muted small">For the main training videos new staff should watch first.</span></span></label>
      ${edit ? '' : '<p class="muted small">Your staff get a notification, and the post shows as New until they watch or read it.</p>'}
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="trn-save">${edit ? 'Save' : 'Post'}</button></div>
    </form>` });
  const f = body.querySelector('#trn-form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const title = f.title.value.trim(), file = f.file.files[0], url = f.url.value.trim();
    if (!title) return toast('Write a title', 'bad');
    if (file && file.size > TRN_MAX) return toast(`That video is ${(file.size / 1048576).toFixed(0)} MB. The limit is 50 MB — share it as a YouTube or Drive link instead.`, 'bad');
    if (url && !/^https?:\/\//i.test(url)) return toast('The link must start with https://', 'bad');
    const row = {
      kind: f.kind.value, title, body: f.body.value.trim() || null, pinned: f.pinned.checked,
      roles: [...f.querySelectorAll('[name=roles]:checked')].map(x => x.value), language: f.lang.value || null, video_url: url || null,
    };
    await busy($('trn-save'), file ? `Uploading video… ${(file.size / 1048576).toFixed(0)} MB` : 'Saving…', async () => {
      let oldPath = null;
      if (file) {
        const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `${ME.gym.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        const { error } = await sb.storage.from('training').upload(path, file, { contentType: file.type || 'video/mp4' });
        if (error) return toast(/bucket|not found/i.test(error.message) ? 'Run 037_training_updates.sql in Supabase first.' : /size|large/i.test(error.message) ? 'The video is too big (50 MB limit).' : errText(error), 'bad');
        row.video_path = path; row.video_url = null; oldPath = u?.video_path;
      } else if (u?.video_path && (f.dropvid?.checked || url)) { row.video_path = null; oldPath = u.video_path; }
      const { error } = edit ? await sb.from('app_updates').update(row).eq('id', u.id) : await sb.from('app_updates').insert(row);
      if (error) {
        if (row.video_path) sb.storage.from('training').remove([row.video_path]).catch(() => {});
        return toast(/app_updates|schema cache/i.test(error.message) ? 'Run 037_training_updates.sql in Supabase first.' : errText(error), 'bad');
      }
      if (oldPath) sb.storage.from('training').remove([oldPath]).catch(() => {});
      toast(edit ? 'Saved' : 'Posted. Your staff have been told.', 'good');
      closeModal(); TRN.show = 'all'; route(true);
    });
  });
}

/* ---------- Menu badge + "What's new" when someone logs in ---------- */
function trnBadge() {
  const a = document.querySelector('#nav [data-view="training"]'); if (!a) return;
  a.querySelector('.nav-badge')?.remove();
  const n = trnUnseen().length;
  if (n) a.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="Not seen yet">${n}</span>`);
}
async function trnStartup(tries = 0) {
  try { await trnLoad(); } catch (_) { return; }
  trnBadge();
  const fresh = trnUnseen();
  if (!fresh.length || TRN.popupDone || currentView === 'training' || location.hash.startsWith('#training')) return;
  if ($('modal') || document.querySelector('.notif-gate, #notif-gate')) { if (tries < 5) setTimeout(() => trnStartup(tries + 1).catch(() => {}), 5000); return; }
  TRN.popupDone = true;
  const hasVid = fresh.some(u => u.kind === 'training');
  openModal({ title: hasVid ? 'New training for you' : 'What’s new in the app', body: `
    <ul class="trn-pop">${fresh.slice(0, 5).map(u => `<li><span class="pill ${u.kind === 'training' ? 'pill-blue' : 'pill-yellow'}">${u.kind === 'training' ? '▶ Video' : 'Update'}</span> <span dir="auto">${esc(u.title)}</span></li>`).join('')}</ul>
    ${fresh.length > 5 ? `<p class="muted small">and ${fresh.length - 5} more</p>` : ''}
    <div class="btn-row end"><button class="btn btn-ghost" data-close>Later</button><a class="btn btn-primary" href="#training" id="trn-go">Open Training</a></div>` });
  $('trn-go').addEventListener('click', () => { TRN.show = 'new'; closeModal(); });
}
