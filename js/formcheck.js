// Members app: form check. One set on video, without sound, up to 40 seconds, sent in the chat with the trainer (112).
// It is recorded small (or made small here on the phone), so it sends on mobile data and doesn't fill the storage.
const FC = { on: null, max: 40, keep: 30 };
const FC_TYPES = [['video/mp4;codecs=avc1.42E01E', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm;codecs=vp8', 'webm'], ['video/webm', 'webm']];
const fcType = () => typeof MediaRecorder === 'undefined' ? null : FC_TYPES.find(t => MediaRecorder.isTypeSupported(t[0])) || null;
async function fcAsk() {      // may this member send one? asked once
  if (FC.on !== null || FC.asking) return; FC.asking = true;
  const { data, error } = await sb.rpc('form_check_on').then(r => r, e => ({ error: e })); FC.asking = false; FC.on = !error && data?.on && fcType() ? data : false;
  if (FC.on && MB.tab === 'training' && !MB.page) { const y = scrollY; draw(); scrollTo(0, y); }
}
const fcBtnHTML = name => FC.on ? `<button type="button" class="fc-btn" data-fc="${esc(name)}">${ic(TW_IC.cam)}<span><b>Form check</b><small>Send one set to your trainer</small></span></button>` : '';
function fcOpen(name) {
  const T = fcType(); if (!FC.on || !T) return;
  let stream = null, rec = null, blob = null, secs = 0, url = '', timer = 0, face = 'environment', shut = false;
  const body = openModal({ title: 'Form check', body: `<div class="fc">
    <p class="fc-who">${esc(name)}</p><div class="fc-v"><video playsinline muted></video><b class="fc-c" hidden></b><span class="fc-t" hidden></span></div>
    <div class="fc-s"></div><p class="muted small fc-priv">No sound is recorded. Only your trainer, the managers and the administrator can see the video. Reception can’t. It is deleted after ${FC.keep} days.</p></div>`, onClose: () => { shut = true; off(); if (url) URL.revokeObjectURL(url); } });
  const v = body.querySelector('video'), S = body.querySelector('.fc-s'), cd = body.querySelector('.fc-c'), tt = body.querySelector('.fc-t');
  const off = () => { clearInterval(timer); if (rec?.state === 'recording') { rec.onstop = null; rec.stop(); } rec = null; stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const gone = () => shut || !body.isConnected;
  const seen = setInterval(() => { if (!body.isConnected) { clearInterval(seen); shut = true; off(); } }, 1000);
  function pick() {
    off(); v.srcObject = null; v.removeAttribute('src'); v.load(); v.controls = false; cd.hidden = tt.hidden = true; body.querySelector('.fc-v').hidden = true;
    S.innerHTML = `<ol class="fc-how"><li>Stand your phone up, about 3 steps away.</li><li>Your whole body should be in the picture, from the side or the front.</li><li>Do 5 or 6 normal reps.</li></ol>
      <button type="button" class="btn btn-primary btn-block" data-a="cam">${ic(TW_IC.cam)} Record a set</button><label class="btn btn-ghost btn-block fc-file">Choose a video<input type="file" accept="video/*"></label>`;
    S.querySelector('[data-a=cam]').addEventListener('click', cam); S.querySelector('input').addEventListener('change', e => { const f = e.target.files[0]; if (f) small(f); });
  }
  async function cam() {
    off(); let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: face, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } } }); } catch (_) { return toast('The camera couldn’t be opened. Allow the camera for this app, or choose a video instead.', 'bad'); }
    if (gone()) return s.getTracks().forEach(t => t.stop()); stream = s; body.querySelector('.fc-v').hidden = false; v.srcObject = s; v.muted = true; v.classList.toggle('mir', face === 'user'); v.play().catch(() => {});
    S.innerHTML = `<button type="button" class="btn btn-primary btn-block" data-a="go">Start in 8 seconds</button><div class="btn-row"><button type="button" class="btn btn-ghost" data-a="flip">Turn the camera</button><button type="button" class="btn btn-ghost" data-a="back">Back</button></div>`;
    S.querySelector('[data-a=go]').addEventListener('click', count); S.querySelector('[data-a=back]').addEventListener('click', pick); S.querySelector('[data-a=flip]').addEventListener('click', () => { face = face === 'user' ? 'environment' : 'user'; cam(); });
  }
  function count() {
    let n = 8; cd.hidden = false; cd.textContent = n; S.innerHTML = '<p class="fc-now">Get into position</p>';
    timer = setInterval(() => { if (gone()) return off(); n--; cd.textContent = n || ''; if (!n) { clearInterval(timer); cd.hidden = true; roll(stream); } }, 1000);
  }
  function roll(s) {
    const parts = []; rec = new MediaRecorder(s, { mimeType: T[0], videoBitsPerSecond: 1100000 }); const t0 = Date.now(); tt.hidden = false; tt.textContent = '0:00'; buzz([60, 40, 60]);
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => { clearInterval(timer); secs = Math.max(1, Math.min(FC.max, Math.round((Date.now() - t0) / 1000))); blob = new Blob(parts, { type: T[0].split(';')[0] }); off(); if (!gone()) show(); };
    rec.start(1000); S.innerHTML = '<button type="button" class="btn btn-danger btn-block" data-a="stop">Stop recording</button>'; S.firstElementChild.addEventListener('click', () => rec?.stop());
    timer = setInterval(() => { if (gone()) return off(); const q = Math.floor((Date.now() - t0) / 1000); tt.textContent = chLen(q); if (q >= FC.max) rec?.stop(); }, 250);
  }
  // a video from the phone: played once into a small picture and recorded again (also leaves out the place it was taken)
  async function small(f) {
    off(); body.querySelector('.fc-v').hidden = false; v.srcObject = null; v.controls = false; v.classList.remove('mir'); const src = URL.createObjectURL(f); v.src = src; v.muted = true; S.innerHTML = '<p class="fc-now">Making it small enough to send…</p>';
    try {
      await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = no; setTimeout(no, 12000); }); const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k / 2) * 2; c.height = Math.round(v.videoHeight * k / 2) * 2; if (!c.width || !c.captureStream) throw 0;
      const g = c.getContext('2d'), s = c.captureStream(24), parts = []; stream = s; rec = new MediaRecorder(s, { mimeType: T[0], videoBitsPerSecond: 1100000 }); rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      await v.play(); rec.start(1000); const R = rec; tt.hidden = false;
      await new Promise((ok, no) => { R.onstop = ok; R.onerror = no; const end = () => { if (R.state === 'recording') R.stop(); }; v.onended = end; const tick = () => { if (gone()) return end(); if (R.state !== 'recording') return; g.drawImage(v, 0, 0, c.width, c.height); secs = v.currentTime; tt.textContent = chLen(secs); if (v.currentTime >= FC.max) { v.pause(); return end(); } requestAnimationFrame(tick); }; tick(); });
      if (gone()) return; secs = Math.max(1, Math.round(secs)); blob = new Blob(parts, { type: T[0].split(';')[0] }); rec = null; if (blob.size < 2000) throw 0; show();
    } catch (_) { if (!gone()) { toast('This video can’t be opened. Record a set here instead.', 'bad'); pick(); } } finally { URL.revokeObjectURL(src); v.onended = v.onloadedmetadata = v.onerror = null; }
  }
  function show() {
    if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(blob); v.srcObject = null; v.classList.remove('mir'); v.src = url; v.controls = true; tt.hidden = true; v.play().catch(() => {});
    const last = (lfByEx()[lfExByName(name)?.id] || {})[lfToday()]?.at(-1);
    S.innerHTML = `<label>Message<textarea rows="2" maxlength="300" dir="auto"></textarea></label><button type="button" class="btn btn-primary btn-block" data-a="send">Send to my trainer</button><button type="button" class="btn btn-ghost btn-block" data-a="again">Record again</button>`;
    S.querySelector('textarea').value = `Form check: ${name}${last ? `, ${lfSetText('', last)}` : ''}. Is this right?`; S.querySelector('[data-a=again]').addEventListener('click', pick); S.querySelector('[data-a=send]').addEventListener('click', e => send(e.currentTarget));
  }
  async function send(b) {
    if (blob.size > 15 * 1048576) return toast('This video is too big. Record a shorter one.', 'bad'); const text = S.querySelector('textarea').value.trim();
    await busy(b, 'Sending…', async () => {
      const path = `${FC.on.folder}/${chUuid()}_${String(secs).padStart(3, '0')}v.${T[1]}`, up = await sb.storage.from('chat-photos').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' }).then(r => r, e => ({ error: e }));
      if (up.error) return toast('The video couldn’t be sent. Check your internet and try again.', 'bad');
      const { error } = await sb.rpc('member_chat_send', { p_body: text, p_topic: 'workout', p_photo: path }).then(r => r, e => ({ error: e }));
      if (error) { sb.storage.from('chat-photos').remove([path]).catch(() => {}); return toast(errText(error), 'bad'); }
      closeModal(); toast('Sent. Your trainer’s answer comes in Messages.', 'good');
    });
  }
  pick();
}
// the member's own videos older than 30 days are taken out of the chat
async function fcTidy(items) {
  const old = (items || []).filter(x => x.me && CH_VID.test(x.photo || '') && Date.now() - new Date(x.at) > FC.keep * 864e5).slice(0, 5);
  for (const x of old) { const { error } = await sb.rpc('chat_delete_photo', { p_id: x.id }).then(r => r, e => ({ error: e })); if (!error) await sb.storage.from('chat-photos').remove([x.photo]).catch(() => {}); }
  return old.length > 0;
}
