// Settings -> Public page -> Website photos: add pictures of the gym, checked for quality first; the first one is the big picture at the top of the website.
// Kept in gyms.public_info.photos as [{ p: big file, s: small file, w, h, k: what it shows }], in the public folder of the shop's pictures (081).
const WP_MAX = 16;
const WP_KIND = { gym: 'Training floor', machines: 'Machines', weights: 'Free weights', cardio: 'Cardio', ladies: 'Ladies’ section', trainer: 'Trainers', outside: 'Entrance', other: 'No caption' };
const wpUrl = p => sb.storage.from('shop-photos').getPublicUrl(p).data?.publicUrl || '';
// always onto the newest saved details, so the photos and the form never undo each other
async function pubSave(patch) {
  const { data, error } = await sb.from('gyms').select('public_info').eq('id', ME.gym.id).single(); if (error) return error;
  const v = { ...(data.public_info || {}), ...(typeof patch === 'function' ? patch(data.public_info || {}) : patch) };
  const r = await sb.from('gyms').update({ public_info: v }).eq('id', ME.gym.id).select('id'); if (r.error) return r.error;
  if (!r.data?.length) return { message: 'You can’t change the public page.' };
  ME.gymRow.public_info = v; return null;
}
async function wpRead(file) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('can’t be opened')); i.src = url; });
  return { img, url, w: img.naturalWidth, h: img.naturalHeight };
}
const wpDraw = (img, w, h, max) => { const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); const g = c.getContext('2d', { willReadFrequently: max < 700 }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); return c; };
// size, light and sharpness, measured on the phone. It can't judge what is in the picture: that stays with a person.
function wpCheck({ img, w, h }) {
  const c = wpDraw(img, w, h, 640), W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data, g = new Float32Array(W * H); let sum = 0, hi = 0, lo = 0;
  for (let i = 0; i < g.length; i++) { const v = g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]; sum += v; if (v > 250) hi++; if (v < 18) lo++; }
  // sharpness of the sharpest parts, so a plain wall or a soft background doesn't count against it
  const cell = Math.max(24, Math.round(W / 8)), V = [];
  for (let y0 = 1; y0 + cell < H; y0 += cell) for (let x0 = 1; x0 + cell < W; x0 += cell) { let s = 0, q = 0, n = 0; for (let y = y0; y < y0 + cell; y++) for (let x = x0; x < x0 + cell; x++) { const i = y * W + x, l = g[i - 1] + g[i + 1] + g[i - W] + g[i + W] - 4 * g[i]; s += l; q += l * l; n++; } V.push(q / n - (s / n) ** 2); }
  V.sort((a, b) => b - a); const top = V.slice(0, Math.max(1, V.length >> 2)), sharp = top.reduce((a, b) => a + b, 0) / top.length;
  const mean = sum / g.length, long = Math.max(w, h), bad = [], so = [];
  if (long < 800) bad.push('Too small. Use the original from your gallery, not a screenshot'); else if (long < 1300) so.push('A bit small for the top of the page');
  if (mean < 48) bad.push('Too dark. Switch on all the lights and take it again'); else if (mean < 75) so.push('A little dark');
  if (mean > 215 || hi / g.length > .3) so.push('Very bright: don’t point at a window or a light');
  if (sharp < 60) bad.push('Blurry. Wipe the lens, hold still and tap to focus'); else if (sharp < 170) so.push('A little soft');
  const wide = w / h >= 1.2; if (!wide) so.push('Upright: fine for the gallery, but the top needs a sideways picture');
  return { bad, so, wide, best: !bad.length && !so.length, mean: Math.round(mean), sharp: Math.round(sharp) };
}
const wpVerdict = k => k.bad.length ? ['bad', 'Take it again'] : k.best ? ['good', 'Good for the top of the page'] : ['ok', 'Fine for the gallery'];

function webPhotosPanel(g) {
  return 'public_info' in g ? '<div class="panel settings" id="wp-panel"></div>' : '';
}
function wireWebPhotos() {
  const box = $('wp-panel'); if (!box) return;
  const L = () => ME.gymRow.public_info?.photos || [];
  const draw = () => {
    const P = L();
    box.innerHTML = `<div class="panel-head"><h2>Website photos</h2><span class="muted small">${P.length} of ${WP_MAX}</span></div>
      <p class="muted small">Pictures of the gym on the public website. The first is the big one at the top (phones show the video there while it is switched on below). Use photos of your <b>new</b> location; from the old one, only pictures of equipment you still have.</p>
      ${P.length ? `<ol class="wp-list">${P.map((x, i) => `<li><img src="${esc(wpUrl(x.s || x.p))}" alt="${esc(WP_KIND[x.k] || 'Photo')}" loading="lazy">${i ? '' : '<b class="wp-top">Top of the page</b>'}
        <div class="wp-row"><select data-wk="${i}" aria-label="What it shows">${Object.entries(WP_KIND).map(([k, l]) => `<option value="${k}" ${k === (x.k || 'gym') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="wp-row">${i ? `<button type="button" class="btn btn-ghost sm" data-wt="${i}">Use at the top</button><button type="button" class="btn btn-ghost sm" data-wu="${i}" aria-label="Move earlier" title="Move earlier">←</button>` : ''}<button type="button" class="btn btn-ghost sm danger" data-wd="${i}">Remove</button></div></li>`).join('')}</ol>` : '<p class="wp-none">No photos yet. The website shows the video or your logo at the top until you add one.</p>'}
      <details class="wp-tips"><summary>How to take good pictures</summary><ul><li>Hold the phone <b>sideways</b>, at chest height, from a corner of the room.</li><li>Switch on every light. Stand with windows behind you.</li><li>Clear away bottles, towels and loose plates first.</li><li>Get the entrance, the whole floor, machines, dumbbells, cardio and the ladies’ section when it is <b>empty</b>.</li><li>Ask anyone whose face can be seen. Don’t use WhatsApp to move the pictures: it makes them smaller.</li></ul></details>
      <div class="btn-row end"><label class="btn btn-primary ${P.length >= WP_MAX ? 'disabled' : ''}"><input type="file" accept="image/*" multiple id="wp-file" hidden ${P.length >= WP_MAX ? 'disabled' : ''}>Add photos</label></div>`;
    const change = async (fn, msg) => { box.classList.add('wp-busy'); const e = await pubSave(v => ({ photos: fn([...(v.photos || [])]) })); box.classList.remove('wp-busy'); if (e) toast(errText(e), 'bad'); else if (msg) toast(msg, 'good'); draw(); return !e; };
    // by file, not by place in the list: another phone may have changed the order
    const at = (A, x) => A.findIndex(y => y.p === x.p);
    box.querySelectorAll('[data-wk]').forEach(s => s.addEventListener('change', () => { const x = P[s.dataset.wk]; change(A => A.map(y => y.p === x.p ? { ...y, k: s.value } : y)); }));
    box.querySelectorAll('[data-wt]').forEach(b => b.addEventListener('click', () => { const x = P[b.dataset.wt]; change(A => { const i = at(A, x); if (i > 0) A.unshift(...A.splice(i, 1)); return A; }, 'Now at the top of the website'); }));
    box.querySelectorAll('[data-wu]').forEach(b => b.addEventListener('click', () => { const x = P[b.dataset.wu]; change(A => { const i = at(A, x); if (i > 0) A.splice(i - 1, 0, ...A.splice(i, 1)); return A; }); }));
    box.querySelectorAll('[data-wd]').forEach(b => b.addEventListener('click', async () => { if (!confirmInline(b, 'Tap again')) return; const x = P[b.dataset.wd]; if (await change(A => A.filter(y => y.p !== x.p), 'Photo removed')) sb.storage.from('shop-photos').remove([x.p, x.s].filter(Boolean)).catch(() => {}); }));
    box.querySelector('#wp-file').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) wpReview(f, WP_MAX - L().length, draw); });
  };
  draw();
}
// before anything is uploaded: every picture with what is good or wrong about it
async function wpReview(files, room, done) {
  const body = openModal({ title: 'Check the photos', wide: true, body: '<div class="charging"><span></span></div><p class="muted">Checking size, light and sharpness…</p>', onClose: () => X.forEach(x => URL.revokeObjectURL(x.url)) }), X = [], fail = [];
  for (const f of files.slice(0, 20)) { try { const x = await wpRead(f); x.chk = wpCheck(x); x.name = f.name; X.push(x); } catch (_) { fail.push(f.name); } await new Promise(r => setTimeout(r)); }
  if (!body.isConnected) return;
  const any = () => X.filter((x, i) => body.querySelector(`[data-on="${i}"]`)?.checked).length;
  body.innerHTML = `<form class="form" novalidate>${fail.length ? `<p class="hint small">${fail.length === 1 ? 'One file' : `${fail.length} files`} couldn’t be opened. Save as JPG and try again.</p>` : ''}
    ${X.length ? `<ul class="wp-chk">${X.map((x, i) => { const [c, l] = wpVerdict(x.chk), why = [...x.chk.bad, ...x.chk.so]; return `<li class="${c}"><img src="${x.url}" alt=""><div><b class="wp-v">${l}</b>${why.length ? `<ul>${why.map(w => `<li>${w}</li>`).join('')}</ul>` : '<p class="muted small">Big, bright and sharp.</p>'}
      <label class="wp-on"><input type="checkbox" data-on="${i}" ${c === 'bad' ? '' : 'checked'}> Use it</label><select data-kd="${i}" aria-label="What it shows">${Object.entries(WP_KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></li>`; }).join('')}</ul>
      <label class="check"><input type="checkbox" name="ok"><span>Anyone whose face can be seen has agreed, and the ladies’ section is empty in the pictures.</span></label>` : ''}
    <p class="error" id="wp-err" hidden></p><div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button>${X.length ? '<button class="btn btn-primary" id="wp-go"></button>' : ''}</div></form>`;
  const f = body.querySelector('form'), go = body.querySelector('#wp-go'), bad = t => { const e = body.querySelector('#wp-err'); e.textContent = t; e.hidden = !t; }; if (!go) return;
  const n = () => { go.textContent = any() ? `Add ${any()} photo${any() === 1 ? '' : 's'}` : 'Add photos'; bad(''); }; n(); f.addEventListener('change', n);
  f.addEventListener('submit', async e => {
    e.preventDefault(); const pick = X.map((x, i) => ({ ...x, i })).filter(x => body.querySelector(`[data-on="${x.i}"]`).checked);
    if (!pick.length) return bad('Tick at least one photo.'); if (pick.length > room) return bad(`There is room for ${room} more. Untick some, or remove old ones first.`);
    if (!f.ok.checked) return bad('Please confirm the line about faces first.');
    await busy(go, 'Uploading…', async () => {
      const put = [], up = []; let err = null;
      for (const x of pick) {
        const id = `${ME.gym.id}/site-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, o = { p: `${id}.jpg`, s: `${id}-s.jpg`, k: body.querySelector(`[data-kd="${x.i}"]`).value };
        for (const [path, max, q] of [[o.p, 1920, .82], [o.s, 760, .8]]) { const c = wpDraw(x.img, x.w, x.h, max), blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); if (path === o.p) { o.w = c.width; o.h = c.height; } const r = await sb.storage.from('shop-photos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }); if (r.error) { err = r.error; break; } up.push(path); }
        if (err) break; put.push(o); go.textContent = `Uploading ${put.length} of ${pick.length}…`;
      }
      // the best sideways picture goes to the top when there is none yet
      if (put.length) { const best = put.find((o, i) => pick[i].chk.best) || put.find((o, i) => pick[i].chk.wide); const e2 = await pubSave(v => { const A = v.photos || []; return { photos: (A.length ? [...A, ...put] : [best || put[0], ...put.filter(o => o !== (best || put[0]))]).slice(0, WP_MAX) }; }); if (e2) { err = e2; put.length = 0; } }
      const kept = put.flatMap(o => [o.p, o.s]), junk = up.filter(p => !kept.includes(p)); if (junk.length) sb.storage.from('shop-photos').remove(junk).catch(() => {});
      if (err) { room -= put.length; pick.slice(0, put.length).forEach(x => { body.querySelector(`[data-on="${x.i}"]`).checked = false; }); }      // already there: trying again adds only the rest
      done(); if (err) return bad(`${put.length ? `${put.length} added, then it stopped: ` : ''}${/bucket/i.test(err.message || '') ? 'Run 081_shop_photos.sql in Supabase first.' : errText(err)}`);
      closeModal(); toast(put.length === 1 ? 'Photo is on the website' : `${put.length} photos are on the website`, 'good');
    });
  });
}
