// Exercise videos for the member app (041_member_videos.sql) — staff side.
// Administrator / managers publish straight away; a trainer's video waits for the administrator's approval.
const MV = { show: 'all', list: null, lang: 'all' };
const MV_LANG = { en: 'English', ur: 'اردو Urdu', both: 'Both / no speech' };
const MV_LANG_SHORT = { en: 'EN', ur: 'اردو', both: 'EN + اردو' };
const MV_CATS = ['Beginners', 'Chest', 'Back', 'Shoulders', 'Arms', 'Legs & glutes', 'Core', 'Cardio', 'Mobility & stretching', 'Rehab & posture', 'Nutrition', 'Other'];
const MV_MAX = 50 * 1024 * 1024;
const ytId = u => (String(u || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/) || [])[1] || null;
const mvDur = s => s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '';

VIEWS.mvideos = {
  title: 'Exercise videos',
  async render(el) {
    const [{ data, error }, ex] = await Promise.all([
      sb.from('member_videos').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }),
      sb.from('exercises').select('id, name').order('name'),
    ]);
    if (error) {
      el.innerHTML = /member_videos|schema cache|relation/i.test(error.message) ? '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Run <b>041_member_videos.sql</b> in Supabase, then reload the app.</p></div>' : `<p class="error">${esc(errText(error))}</p>`;
      return;
    }
    MV.list = data || []; MV.ex = ex.data || [];
    const boss = isBossRole(ME.role), all = MV.list, n = s => all.filter(v => v.status === s).length;
    const langOk = v => MV.lang === 'all' || (v.language || 'en') === MV.lang || v.language === 'both';
    const list = all.filter(v => (MV.show === 'all' ? v.status !== 'hidden' : v.status === MV.show) && langOk(v));
    const nl = k => all.filter(v => v.status !== 'hidden' && (v.language || 'en') === k).length;
    el.innerHTML = `
      <div class="trn-top">
        <div class="chips">${[['all', 'Live & waiting', all.length - n('hidden')], ['pending', boss ? 'To approve' : 'Waiting for approval', n('pending')], ['hidden', 'Hidden', n('hidden')]]
          .map(([k, l, c]) => `<button class="chip ${MV.show === k ? 'on' : ''}" data-mvs="${k}">${l} <b>${c}</b></button>`).join('')}</div>
        <button class="btn btn-primary" id="mv-add">+ Add exercise video</button>
      </div>
      <div class="chips trn-lang" aria-label="Language">${[['all', 'All languages'], ['en', `English <b>${nl('en')}</b>`], ['ur', `اردو Urdu <b>${nl('ur')}</b>`]]
        .map(([k, l]) => `<button class="chip ${MV.lang === k ? 'on' : ''}" data-mvl="${k}">${l}</button>`).join('')}</div>
      <p class="muted small">Members see these in the <b>Training</b> tab of their app.${boss ? '' : ' Your videos go live once the administrator approves them.'} A video linked to an exercise also plays from that exercise in a member's workout plan.</p>
      ${list.length ? `<div class="mv-grid">${list.map(mvCard).join('')}</div>`
        : `<div class="empty-big"><strong>${all.length ? 'Nothing here' : 'No videos yet'}</strong><span class="muted">Add short videos showing how to do exercises safely: squats, deadlifts, stretches, warm-ups. Members watch them in their app.</span></div>`}`;
    el.querySelectorAll('[data-mvs]').forEach(b => b.addEventListener('click', () => { MV.show = b.dataset.mvs; route(true); }));
    el.querySelectorAll('[data-mvl]').forEach(b => b.addEventListener('click', () => { MV.lang = b.dataset.mvl; route(true); }));
    $('mv-add').addEventListener('click', () => mvForm());
    el.querySelectorAll('[data-mv]').forEach(c => mvWire(c, all.find(v => v.id === c.dataset.mv)));
    mvThumbs(el, list);
  },
};

function mvCard(v) {
  const boss = isBossRole(ME.role), mine = v.created_by === ME.user.id, yt = ytId(v.video_url);
  const ex = MV.ex.find(e => e.id === v.exercise_id);
  return `<article class="mv-card ${v.status}" data-mv="${v.id}">
    <button class="mv-thumb" data-play aria-label="Play ${esc(v.title)}" ${yt ? `style="background-image:url('https://i.ytimg.com/vi/${yt}/hqdefault.jpg')"` : ''}>
      <span class="mv-play">▶</span>${v.duration_s ? `<span class="mv-dur">${mvDur(v.duration_s)}</span>` : ''}</button>
    <div class="mv-body">
      <div class="trn-tags">${v.status === 'pending' ? '<span class="pill pill-yellow">Waiting for approval</span>' : v.status === 'hidden' ? '<span class="pill">Hidden</span>' : ''}
        ${v.pinned ? '<span class="pill">Pinned</span>' : ''}<span class="pill mv-lang ${v.language || 'en'}">${MV_LANG_SHORT[v.language || 'en']}</span><span class="muted small">${esc(v.category)}</span></div>
      <h3 dir="auto">${esc(v.title)}</h3>
      <p class="muted small">${[ex && `Exercise: ${esc(ex.name)}`, v.section ? SECTION_LABEL[v.section] : 'Both sections', v.audience === 'pt' ? 'PT members only' : 'All members',
        (typeof STAFF_NAMES !== 'undefined' && STAFF_NAMES || {})[v.created_by] ? `by ${esc(STAFF_NAMES[v.created_by])}` : ''].filter(Boolean).join(' · ')}</p>
      <div class="btn-row wrap">
        ${boss && v.status === 'pending' ? '<button class="btn btn-primary sm" data-approve>Approve</button>' : ''}
        ${boss || (mine && v.status === 'pending') ? '<button class="btn btn-ghost sm" data-edit>Edit</button>' : ''}
        ${boss && v.status !== 'pending' ? `<button class="btn btn-ghost sm" data-hide>${v.status === 'hidden' ? 'Show to members' : 'Hide'}</button>` : ''}
        ${boss || (mine && v.status === 'pending') ? '<button class="btn btn-ghost sm danger" data-del>Delete</button>' : ''}
      </div>
    </div>
  </article>`;
}
async function mvThumbs(el, list) {
  const paths = list.filter(v => v.thumb_path).map(v => v.thumb_path);
  if (!paths.length) return;
  const { data } = await sb.storage.from('member-videos').createSignedUrls(paths, 3600);
  (data || []).forEach(d => {
    const v = list.find(x => x.thumb_path === d.path), b = v && el.querySelector(`[data-mv="${v.id}"] .mv-thumb`);
    if (b && d.signedUrl) b.style.backgroundImage = `url('${d.signedUrl}')`;
  });
}
async function mvPlay(v) {
  const yt = ytId(v.video_url);
  if (yt) return openModal({ title: esc(v.title), wide: true, body: `<div class="mv-frame"><iframe src="https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="${esc(v.title)}"></iframe></div>${v.description ? `<p class="trn-body" dir="auto">${esc(v.description)}</p>` : ''}` });
  if (!v.video_path) return window.open(v.video_url, '_blank', 'noopener');
  const { data, error } = await sb.storage.from('member-videos').createSignedUrl(v.video_path, 4 * 3600);
  if (error) return toast(errText(error), 'bad');
  openModal({ title: esc(v.title), wide: true, body: `<video class="mv-video" src="${esc(data.signedUrl)}" controls autoplay playsinline></video>${v.description ? `<p class="trn-body" dir="auto">${esc(v.description)}</p>` : ''}` });
}
function mvWire(c, v) {
  const upd = async (row, msg) => {
    const { error } = await sb.from('member_videos').update(row).eq('id', v.id);
    if (error) return toast(errText(error), 'bad');
    toast(msg, 'good'); route(true);
  };
  c.querySelector('[data-play]').addEventListener('click', () => mvPlay(v));
  c.querySelector('[data-approve]')?.addEventListener('click', () => upd({ status: 'live' }, 'Approved. Members can watch it now.'));
  c.querySelector('[data-hide]')?.addEventListener('click', () => upd({ status: v.status === 'hidden' ? 'live' : 'hidden' }, v.status === 'hidden' ? 'Members can see it again' : 'Hidden from members'));
  c.querySelector('[data-edit]')?.addEventListener('click', () => mvForm(v));
  c.querySelector('[data-del]')?.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Delete this video?')) return;
    const { error } = await sb.from('member_videos').delete().eq('id', v.id);
    if (error) return toast(errText(error), 'bad');
    const files = [v.video_path, v.thumb_path].filter(Boolean);
    if (files.length) sb.storage.from('member-videos').remove(files).catch(() => {});
    toast('Deleted'); route(true);
  });
}

// Frame at ~1 s for the thumbnail, plus the length
function mvProbe(file) {
  return new Promise(res => {
    const url = URL.createObjectURL(file), v = document.createElement('video');
    let done = false;
    const end = r => { if (done) return; done = true; URL.revokeObjectURL(url); res(r); };
    v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.src = url;
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
    v.onseeked = () => {
      try {
        const k = Math.min(1, 640 / (v.videoWidth || 640));
        const c = Object.assign(document.createElement('canvas'), { width: Math.round((v.videoWidth || 640) * k), height: Math.round((v.videoHeight || 360) * k) });
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(b => end({ thumb: b, duration: Math.round(v.duration || 0) }), 'image/jpeg', 0.8);
      } catch (_) { end({ thumb: null, duration: Math.round(v.duration || 0) }); }
    };
    v.onerror = () => end({ thumb: null, duration: null });
    setTimeout(() => end({ thumb: null, duration: Math.round(v.duration || 0) || null }), 8000);
  });
}

function mvForm(v) {
  const edit = !!v, boss = isBossRole(ME.role);
  const exName = v?.exercise_id ? (MV.ex.find(e => e.id === v.exercise_id)?.name || '') : '';
  const body = openModal({ title: edit ? 'Edit exercise video' : 'Add exercise video', wide: true, body: `
    <form id="mv-form" class="form" novalidate autocomplete="off">
      <label>Title *<input name="title" maxlength="120" value="${esc(v?.title || '')}" dir="auto" placeholder="e.g. How to squat safely"></label>
      <div class="grid2">
        <label>Category<select name="cat">${MV_CATS.map(c => `<option ${c === (v?.category || 'Other') ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label>Exercise it shows <span class="muted small">(optional)</span><input name="ex" list="mv-ex-list" value="${esc(exName)}" placeholder="Type to search"><datalist id="mv-ex-list">${MV.ex.map(e => `<option value="${esc(e.name)}">`).join('')}</datalist></label>
      </div>
      <div class="grid2">
        <div><span class="lbl">Section</span><div class="seg">${[['', 'Both'], ['gents', 'Gents'], ['ladies', 'Ladies']].map(([k, l]) => `<label><input type="radio" name="sec" value="${k}" ${(v?.section || '') === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
        <div><span class="lbl">Who can watch</span><div class="seg">${[['all', 'All members'], ['pt', 'PT members']].map(([k, l]) => `<label><input type="radio" name="aud" value="${k}" ${(v?.audience || 'all') === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
      </div>
      <div><span class="lbl">Language spoken in the video</span><div class="seg">${Object.entries(MV_LANG).map(([k, l]) => `<label><input type="radio" name="lang" value="${k}" ${(v?.language || 'en') === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <p class="muted small" style="margin:.35rem 0 0">For the same exercise in both languages, add two videos linked to the same exercise: one English, one Urdu. Members pick their language.</p></div>
      <div><span class="lbl">Kind of video</span><div class="seg">${[['lesson', 'Learn it first'], ['train', 'Train with me']].map(([k, l]) => `<label><input type="radio" name="kind" value="${k}" ${(v?.kind || 'lesson') === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <p class="muted small" style="margin:.35rem 0 0"><b>Learn it first</b> is the full lesson. <b>Train with me</b> is a short video the member does a set along with. Without one, the app counts the reps with the exercise’s pictures.</p></div>
      <label>Notes for members<textarea name="desc" rows="3" maxlength="2000" dir="auto" placeholder="Key points: back straight, knees over toes, breathe out on the way up…">${esc(v?.description || '')}</textarea></label>
      <fieldset class="trn-vid-box"><legend>Video</legend>
        ${v?.video_path ? '<p class="small muted">A video is uploaded. Choose a new file only to replace it.</p>' : ''}
        <label>Upload a video <span class="muted small">MP4, up to 50 MB (about 2–3 minutes from a phone)</span><input type="file" name="file" accept="video/mp4,video/webm,video/quicktime"></label>
        <label>…or a YouTube link<input name="url" type="url" value="${esc(v?.video_url || '')}" placeholder="https://youtu.be/…"></label>
      </fieldset>
      ${boss ? `<label class="switch"><input type="checkbox" name="pinned" ${v?.pinned ? 'checked' : ''}><span class="track"></span><span><strong>Pin to the top</strong><br><span class="muted small">For the videos every new member should watch first.</span></span></label>` : '<p class="hint small">Your video goes live once the administrator approves it.</p>'}
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mv-save">${edit ? 'Save' : boss ? 'Publish' : 'Send for approval'}</button></div>
    </form>` });
  const f = body.querySelector('#mv-form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const title = f.title.value.trim(), file = f.file.files[0], url = f.url.value.trim();
    if (!title) return toast('Write a title', 'bad');
    if (!file && !url && !v?.video_path) return toast('Upload a video or paste a YouTube link', 'bad');
    if (file && file.size > MV_MAX) return toast(`That video is ${(file.size / 1048576).toFixed(0)} MB. The limit is 50 MB: trim it, or upload it to YouTube and paste the link.`, 'bad');
    if (url && !/^https?:\/\//i.test(url)) return toast('The link must start with https://', 'bad');
    const exTyped = f.ex.value.trim(), exRow = exTyped ? MV.ex.find(x => x.name.toLowerCase() === exTyped.toLowerCase()) : null;
    if (exTyped && !exRow) return toast('Pick the exercise from the list, or leave it empty', 'bad');
    const row = { title, category: f.cat.value, exercise_id: exRow?.id || null, section: f.sec.value || null, audience: f.aud.value,
                  description: f.desc.value.trim() || null, video_url: url || null, language: f.lang.value || 'en', ...((f.kind.value !== (v?.kind || 'lesson')) && { kind: f.kind.value }), ...(boss ? { pinned: f.pinned.checked } : {}) };
    await busy($('mv-save'), file ? `Uploading… ${(file.size / 1048576).toFixed(0)} MB` : 'Saving…', async () => {
      const old = [];
      if (file) {
        const probe = await mvProbe(file);
        const base = `${ME.gym.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
        const up = await sb.storage.from('member-videos').upload(`${base}.${ext}`, file, { contentType: file.type || 'video/mp4' });
        if (up.error) return toast(/bucket|not found/i.test(up.error.message) ? 'Run 041_member_videos.sql in Supabase first.' : /size|large/i.test(up.error.message) ? 'The video is too big (50 MB limit).' : errText(up.error), 'bad');
        row.video_path = `${base}.${ext}`; row.video_url = null; row.duration_s = probe.duration || null; row.thumb_path = null;
        if (probe.thumb) { const t = await sb.storage.from('member-videos').upload(`${base}.jpg`, probe.thumb, { contentType: 'image/jpeg' }); if (!t.error) row.thumb_path = `${base}.jpg`; }
        if (v) old.push(v.video_path, v.thumb_path);
      } else if (url && v?.video_path) { row.video_path = null; row.thumb_path = null; row.duration_s = null; old.push(v.video_path, v.thumb_path); }
      const { error } = edit ? await sb.from('member_videos').update(row).eq('id', v.id) : await sb.from('member_videos').insert(row);
      if (error) {
        if (row.video_path) sb.storage.from('member-videos').remove([row.video_path, row.thumb_path].filter(Boolean)).catch(() => {});
        return toast(/'kind'/.test(error.message) ? 'Run 112_train_with_me.sql in Supabase first.' : /member_videos|schema cache/i.test(error.message) ? 'Run 041_member_videos.sql in Supabase first.' : errText(error), 'bad');
      }
      if (old.filter(Boolean).length) sb.storage.from('member-videos').remove(old.filter(Boolean)).catch(() => {});
      toast(edit ? 'Saved' : boss ? 'Published. Members can watch it now.' : 'Sent to the administrator for approval.', 'good');
      closeModal(); route(true);
    });
  });
}
