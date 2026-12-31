// The chat screen shared by the staff app (Personal -> Messages) and the member app (My trainer):
// header, wallpaper, bubbles with time and ticks, day separators and the message bar.
const CH_IC = {
  attach: '<circle cx="9.5" cy="8" r="4"/><path d="M2.5 20.5a7 7 0 0 1 12.2-4.7M18.5 13.5v7M15 17h7"/>',
  mic: '<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7"/>', play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>', pause: '<path d="M8.5 6v12M15.5 6v12" stroke-width="3.4"/>', bin: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
  back: '<path d="m15 18-6-6 6-6"/>', send: '<path d="M4 12 21 4l-6 17-3.5-7z" fill="currentColor" stroke="none"/>', down: '<path d="m6 9 6 6 6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>', photo: '<path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.5" r="3.4"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
};
const chIc = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CH_IC[k]}</svg>`;
// what members can tap to ask reception, until the gym writes its own list
const DESK_QUESTIONS = ['What are the gym timings today?', 'How much is my fee, and when is it due?', 'How can I renew or change my plan?', 'I have paid online. Can you check my payment?', 'Can I pause my membership?', 'Is a locker available?', 'How do I start personal training?', 'I left something at the gym. Can you check?'];
const CH_TOPIC = { workout: 'Workout plan', diet: 'Diet plan' };
const chTime = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/^0:/, '12:').toLowerCase();
const chDay = ts => { const d = new Date(ts), k = x => new Date(x).toDateString(), y = new Date(); y.setDate(y.getDate() - 1);
  return k(d) === k(Date.now()) ? 'Today' : k(d) === k(y) ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }); };
const chWhen = ts => chDay(ts) === 'Today' ? chTime(ts) : chDay(ts);                // for the chat list
const chTick = x => x.wait ? '<svg class="ch-tick" viewBox="0 0 18 12" role="img" aria-label="Sending"><circle cx="9" cy="6" r="4.6"/><path d="M9 3.6V6l1.7 1"/></svg>'
  : x.read === undefined ? '' : x.read ? '<svg class="ch-tick seen" viewBox="0 0 18 12" role="img" aria-label="Seen"><path d="m1.5 6.5 3.2 3.2L11 2.5M8.3 9.3l.4.4L15.5 2.5"/></svg>'
    : '<svg class="ch-tick" viewBox="0 0 18 12" role="img" aria-label="Sent"><path d="m4.5 6.5 3.2 3.2L14 2.5"/></svg>';
/* ---------- photos (090): a private bucket; pictures open through links that expire ---------- */
const CH_URL = new Map();                                        // path -> { url, until }
const chUrl = p => { const u = CH_URL.get(p); return u && u.until > Date.now() ? u.url : ''; };
async function chUrls(paths) {
  const need = [...new Set(paths)].filter(p => p && !chUrl(p)); if (!need.length) return false;
  const { data } = await sb.storage.from('chat-photos').createSignedUrls(need, 6 * 3600);
  (data || []).forEach(u => { if (u.signedUrl) CH_URL.set(u.path, { url: u.signedUrl, until: Date.now() + 5.5 * 36e5 }); });
  return !!data?.length;
}
// smaller and redrawn as a plain picture: quick to send, and the phone's hidden details (such as the place) are left out
async function chShrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    const blob = await new Promise(z => c.toBlob(z, 'image/jpeg', .8)); if (!blob) throw 0; return blob;
  } catch (_) { throw new Error('This picture can’t be opened. Try another one, or take a new photo.'); } finally { URL.revokeObjectURL(url); }
}
const chUuid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
// full screen; the phone's back button closes it and stays in the chat
function chView(src, alt, onDelete) {
  const v = document.createElement('div'); v.className = 'ch-view'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Photo');
  v.innerHTML = `<header><button type="button" data-x aria-label="Close">${chIc('back')}</button>${onDelete ? '<button type="button" data-d>Delete photo</button>' : ''}</header><img src="${esc(src)}" alt="${esc(alt || 'Photo')}">`;
  const was = document.activeElement, gone = e => { e?.stopImmediatePropagation(); removeEventListener('popstate', gone, true); document.removeEventListener('keydown', key, true); v.remove(); was?.focus?.({ preventScroll: true }); };
  const close = () => history.back(), key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  history.pushState({ ...history.state, chView: 1 }, ''); addEventListener('popstate', gone, true); document.addEventListener('keydown', key, true);
  v.querySelector('[data-x]').addEventListener('click', close); v.querySelector('img').addEventListener('click', close);
  v.querySelector('[data-d]')?.addEventListener('click', async e => { if (!confirm('Delete this photo for everyone in this chat?')) return; e.currentTarget.disabled = true; if (await onDelete()) close(); else e.target.disabled = false; });
  document.body.appendChild(v); v.querySelector('[data-x]').focus();
}
/* ---------- voice messages (094): the same private bucket; the length is in the file's name ---------- */
const CH_VO = /_(\d{3})\.(m4a|webm|ogg)$/, CH_VMAX = 120;
const chSecs = x => x.secs || Number(String(x.photo || '').match(CH_VO)?.[1]) || 0;
const chLen = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const chLast = s => s === 'Photo deleted' ? 'Message deleted' : s;
// the kind this phone can record; mp4 first, because every phone can play it
const chVoType = () => typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia ? null
  : [['audio/mp4;codecs=mp4a.40.2', 'm4a'], ['audio/webm;codecs=opus', 'webm'], ['audio/mp4', 'm4a'], ['audio/webm', 'webm'], ['audio/ogg;codecs=opus', 'ogg']].find(t => MediaRecorder.isTypeSupported(t[0])) || null;
let CH_VOK = null;                                               // is 094 there yet? asked once
const chVoiceOn = () => CH_VOK ||= !chVoType() ? Promise.resolve(false) : sb.rpc('chat_voice_on').then(r => { if (r.error) CH_VOK = null; return !r.error && r.data === true; }, () => { CH_VOK = null; return false; });
// one player for the whole app, kept outside the list so a new message doesn't stop it
const CH_AU = { a: null, id: null, secs: 0 };
function chStopAudio() { CH_AU.a?.pause(); CH_AU.a = CH_AU.id = null; chVoSync(); }
function chVoSync() {
  document.querySelectorAll('.ch-vo').forEach(v => {
    const on = v.dataset.vo === String(CH_AU.id) && CH_AU.a, go = on && !CH_AU.a.paused, s = Number(v.dataset.s) || 1, t = on ? Math.min(CH_AU.a.currentTime, s) : 0, b = v.querySelector('.ch-vp'), r = v.querySelector('input');
    if (b.dataset.go !== String(!!go)) { b.dataset.go = String(!!go); b.innerHTML = chIc(go ? 'pause' : 'play'); b.setAttribute('aria-label', go ? 'Pause' : `Play voice message, ${chLen(s)}`); }
    if (document.activeElement !== r || !r.matches(':active')) { r.value = t / s * 100; r.style.setProperty('--p', `${t / s * 100}%`); }
    v.querySelector('span').textContent = chLen(on && t ? t : s);
  });
}
async function chPlay(x, at) {
  if (CH_AU.a && CH_AU.id === x.id) { if (at != null) CH_AU.a.currentTime = at; else if (CH_AU.a.paused) { CH_AU.a.play().catch(() => {}); } else CH_AU.a.pause(); return chVoSync(); }
  chStopAudio(); if (!chUrl(x.photo)) await chUrls([x.photo]).catch(() => {});
  const src = chUrl(x.photo); if (!src) return toast('The voice message couldn’t be loaded. Check your internet.', 'bad');
  const a = new Audio(src); CH_AU.a = a; CH_AU.id = x.id;
  ['play', 'pause', 'timeupdate'].forEach(e => a.addEventListener(e, () => { if (CH_AU.a === a) chVoSync(); }));
  a.addEventListener('ended', () => { if (CH_AU.a === a) chStopAudio(); });
  const bad = () => { if (CH_AU.a !== a) return; chStopAudio(); toast('This voice message can’t be played on this phone. Updating the phone or browser may help.', 'bad'); };
  a.addEventListener('error', bad); a.play().then(() => { if (at) a.currentTime = at; }, e => { if (e?.name === 'NotSupportedError') bad(); else chVoSync(); }); chVoSync();
}
const chVoHTML = (x, del) => { const s = chSecs(x) || 1; return `<div class="ch-vo" data-vo="${esc(x.id || '')}" data-s="${s}"><button type="button" class="ch-vp" ${x.wait ? 'disabled' : ''} aria-label="Play voice message, ${chLen(s)}">${chIc('play')}</button><input type="range" min="0" max="100" step="any" value="0" ${x.wait ? 'disabled' : ''} aria-label="Position in the voice message">${del && !x.wait ? `<button type="button" class="ch-vd" aria-label="Delete voice message">${chIc('bin')}</button>` : ''}<span>${chLen(s)}</span></div>`; };
// showBy(x): whether to write the sender's name over a bubble
function chBubbles(items, showBy, canDel) {
  let day = '', who = null, topic = '';
  return items.map(x => {
    const d = chDay(x.at || Date.now()), nd = d !== day;
    if (x.line) { day = d; who = null; return `${nd ? `<div class="ch-day"><span>${d}</span></div>` : ''}<div class="ch-line ${x.cls || ''}"><span>${esc(x.line)}<time>${chTime(x.at)}</time></span>${x.more ? `<button type="button" data-run="${esc(x.id)}">${x.more} earlier</button>` : ''}</div>`; }
    const first = nd || who !== `${x.me}|${x.by || ''}`, name = first && showBy?.(x) ? x.by : '', tp = x.topic !== topic && CH_TOPIC[x.topic] ? CH_TOPIC[x.topic] : '';
    const rtl = /^[^A-Za-z]*[\u0590-\u08ff]/.test(x.body); day = d; who = `${x.me}|${x.by || ''}`; topic = x.topic;
    const vo = CH_VO.test(x.photo || '') || !!x.secs, pic = !vo && (x.photo || x.blob), src = x.blob || chUrl(x.photo);
    const meta = `<span class="ch-meta">${x.wait ? '' : chTime(x.at)}${x.me ? chTick(x) : ''}</span>`;
    return `${nd ? `<div class="ch-day"><span>${d}</span></div>` : ''}<div class="ch-m ${x.me ? 'me' : ''} ${first ? 'first' : ''} ${rtl ? 'rtl' : ''} ${pic ? 'pic' : ''} ${pic && !x.body ? 'bare' : ''} ${vo ? 'vo' : ''} ${x.wait ? 'wait' : ''}">${name ? `<b class="ch-by">${esc(name)}</b>` : ''}${tp ? `<em>${tp}</em>` : ''}${x.tag ? `<em class="ch-tag ${x.cls || ''}">${esc(x.tag)}</em>` : ''}${x.about ? `<${x.about.can && !x.wait ? `button type="button" data-mb="${esc(x.about.id)}"` : 'div'} class="ch-mb"><i class="sec-${esc(x.about.section || '')}">${esc(initials(x.about.name))}</i><span><b>${esc(x.about.name)}</b><small>${esc(x.about.code || '')}</small></span></${x.about.can && !x.wait ? 'button' : 'div'}>` : ''}${vo ? chVoHTML(x, canDel?.(x)) : ''}${pic ? `<button type="button" class="ch-pic" ${x.wait ? 'disabled' : `data-pic="${esc(x.id)}"`} aria-label="Open photo">${src ? `<img src="${esc(src)}" alt="Photo" loading="lazy">` : ''}</button>` : ''}${x.gone ? '<p class="ch-gone">Message deleted<i class="ch-sp w"></i></p>' : x.body ? `<p dir="auto">${esc(x.body)}${rtl ? '' : `<i class="ch-sp ${x.me ? 'w' : ''}"></i>`}</p>` : ''}${meta}</div>`;
  }).join('');
}
// o: { avatar, title, sub, extra (html in the header), onBack, intro, empty, hint (instead of the bar), placeholder, full, showBy, send(text, topic, photo) -> { error },
//      strip: an empty row under the header for the caller to fill,
//      quick: ready-made questions, del: the function that deletes a photo, folder: where this chat's photos go (none: no photo button), canDel(x) }
function chatMount(host, o) {
  let items = [], unseen = 0, pick = null, about = null, last = '';
  host.innerHTML = `<section class="ch ${o.full ? 'full' : ''}" aria-label="Chat with ${esc(o.title)}">
    <header class="ch-top">${o.onBack ? `<button type="button" class="ch-back" aria-label="Back">${chIc('back')}</button>` : ''}${o.avatar}<div class="ch-who"><strong>${esc(o.title)}</strong>${o.sub ? `<span>${esc(o.sub)}</span>` : ''}</div>${o.quick?.length && !o.hint ? '<button type="button" class="ch-qb" aria-expanded="false">Questions</button>' : ''}${o.extra || ''}</header>
    ${o.strip ? '<div class="ch-strip"></div>' : ''}<div class="ch-scroll" tabindex="0" role="log" aria-live="polite" aria-label="Messages">${o.intro ? `<p class="ch-intro">${o.intro}</p>` : ''}<div class="ch-list"></div></div>
    <button type="button" class="ch-down" hidden aria-label="Newest messages">${chIc('down')}<em hidden></em></button>
    ${o.quick?.length && !o.hint ? `<div class="ch-quick" hidden><header><b>Quick questions</b><button type="button" class="ch-qx" aria-label="Close">${chIc('x')}</button></header><div>${o.quick.map(q => `<button type="button" data-quick dir="auto">${esc(q)}</button>`).join('')}</div></div>` : ''}
    ${o.hint ? `<p class="ch-hint">${o.hint}</p>` : `<div class="ch-pick" hidden><button type="button" class="ch-unpick" aria-label="Remove photo">${chIc('x')}</button><img alt="The photo you are about to send"></div>${o.people ? '<div class="ch-about" hidden></div>' : ''}
      <form class="ch-bar" novalidate>${o.folder ? `<label class="ch-add" title="Send a photo"><input type="file" accept="image/*" aria-label="Send a photo">${chIc('photo')}</label>` : ''}${o.people ? `<button type="button" class="ch-add ch-am" aria-label="Attach a member" title="Attach a member" aria-expanded="false">${chIc('attach')}</button>` : ''}<textarea name="b" rows="1" maxlength="1000" dir="auto" placeholder="${esc(o.placeholder || 'Message')}" aria-label="Message"></textarea><button class="ch-send" aria-label="Send">${chIc('send')}</button><button type="button" class="ch-mic" aria-label="Record a voice message" title="Voice message">${chIc('mic')}</button></form>
      <div class="ch-rec" hidden role="group" aria-label="Voice message"><button type="button" class="ch-rx" aria-label="Delete recording">${chIc('bin')}</button><i class="ch-dot"></i><b class="ch-rt" role="timer">0:00</b><span class="ch-lv" aria-hidden="true">${'<i></i>'.repeat(24)}</span><button type="button" class="ch-rs" aria-label="Send voice message">${chIc('send')}</button></div>`}</section>`;
  const el = host.firstElementChild, sc = el.querySelector('.ch-scroll'), list = el.querySelector('.ch-list'), dn = el.querySelector('.ch-down'), f = el.querySelector('.ch-bar'), ta = f?.b;
  const low = () => sc.scrollHeight - sc.scrollTop - sc.clientHeight < 90, end = () => { sc.scrollTop = sc.scrollHeight; };
  const down = () => { const l = low(); if (l) unseen = 0; dn.hidden = l; const n = dn.querySelector('em'); n.hidden = !unseen; n.textContent = unseen; };
  const paint = (wait, jump) => { const l = low(), html = chBubbles(wait && !wait.sent ? [...items, wait] : items, o.showBy, o.canDel) || `<p class="ch-empty">${o.empty || 'No messages yet.'}</p>`; if (html !== last) { list.innerHTML = last = html; chVoSync(); } if (l || jump) end(); down();
    if (items.some(x => x.photo && !chUrl(x.photo))) chUrls(items.map(x => x.photo)).then(ok => { if (ok && el.isConnected) paint(sending); }, () => {}); };
  const size = () => { if (!ta) return; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 132) + 'px'; f.classList.toggle('has', !!ta.value.trim() || !!pick || !!about); };
  const setPick = p => { pick = p; const k = el.querySelector('.ch-pick'); k.hidden = !p; if (p) k.querySelector('img').src = p.src; ta.placeholder = p ? 'Add a caption' : o.placeholder || 'Message'; size(); };
  // the member this message is about (staff and task chats)
  const setAbout = m => { about = m || null; const k = el.querySelector('.ch-about'); if (!k) return; k.hidden = !m; k.innerHTML = m ? `<span>About <b>${esc(m.name)}</b></span><button type="button" class="ch-qx" aria-label="Don’t attach">${chIc('x')}</button>` : ''; k.querySelector('button')?.addEventListener('click', () => { setAbout(null); ta.focus(); }); size(); };
  let sending = null;
  sc.addEventListener('scroll', down, { passive: true }); dn.addEventListener('click', () => sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' }));
  const wipe = async x => { const { error } = await sb.rpc(o.del || 'chat_delete_photo', { p_id: x.id }); if (error) { toast(errText(error), 'bad'); return false; } await sb.storage.from('chat-photos').remove([x.photo]).catch(() => {}); CH_URL.delete(x.photo); await o.reload?.(); return true; };
  const voOf = e => { const v = e.target.closest('.ch-vo'); return v && items.find(i => String(i.id) === v.dataset.vo); };
  list.addEventListener('click', async e => { const x = voOf(e); if (!x) return;
    if (e.target.closest('.ch-vp')) chPlay(x);
    else if (e.target.closest('.ch-vd') && confirm('Delete this voice message for everyone in this chat?')) { if (CH_AU.id === x.id) chStopAudio(); if (await wipe(x)) toast('Voice message deleted', 'good'); } });
  list.addEventListener('change', e => { const x = e.target.type === 'range' && voOf(e); if (x) chPlay(x, e.target.value / 100 * chSecs(x)); });
  list.addEventListener('click', e => { const b = e.target.closest('[data-pic]'), x = b && items.find(i => i.id === b.dataset.pic), src = x && chUrl(x.photo); if (!src) return;
    chView(src, x.body, o.canDel?.(x) ? async () => { const ok = await wipe(x); if (ok) toast('Photo deleted', 'good'); return ok; } : null); });
  el.querySelector('.ch-back')?.addEventListener('click', o.onBack);
  // ready-made questions: tap one to send it
  const qk = el.querySelector('.ch-quick'), qb = el.querySelector('.ch-qb'), quick = on => { if (!qk) return; qk.hidden = !on; qb?.setAttribute('aria-expanded', on); if (on) end(); };
  qb?.addEventListener('click', () => quick(qk.hidden)); qk?.querySelector('.ch-qx').addEventListener('click', () => quick(false));
  qk?.querySelectorAll('[data-quick]').forEach(b => b.addEventListener('click', () => { if (sending) return; quick(false); submit(b.textContent, null); }));
  if (f) {
    ta.addEventListener('input', size); size();
    f.querySelector('.ch-send').addEventListener('pointerdown', e => e.preventDefault());      // keep the phone's keyboard open
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); f.requestSubmit(); } });
    el.querySelector('.ch-unpick').addEventListener('click', () => { setPick(null); ta.focus(); });
    f.querySelector('.ch-add input[type=file]')?.addEventListener('change', async e => { const file = e.target.files[0]; e.target.value = ''; if (!file) return;
      try { const blob = await chShrink(file); setPick({ blob, src: URL.createObjectURL(blob) }); ta.focus(); } catch (x) { toast(x.message, 'bad'); } });
    f.addEventListener('submit', e => { e.preventDefault(); const t = ta.value.trim(), ph = pick, ab = about; if ((!t && !ph && !ab) || sending) return; ta.value = ''; setPick(null); setAbout(null); submit(t, ph, ab); });
  }
  /* recording: tap the microphone, then send it or throw it away. Stops by itself after 2 minutes, or when the app is left. */
  const rb = el.querySelector('.ch-rec'); let rec = null, ready = null;
  if (rb && o.folder) chVoiceOn().then(on => { if (on) f.classList.add('voice'); });
  const recBar = on => { rb.hidden = !on; f.hidden = on; rb.classList.toggle('ready', !!ready); if (on) end(); };
  const recTime = s => { rb.querySelector('.ch-rt').textContent = chLen(s); };
  async function recStart() {
    if (rec || sending) return; const type = chVoType(); if (!type) return;
    chStopAudio(); const R = rec = { chunks: [], type }; ta.blur();
    try { R.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { rec = null; return toast(e?.name === 'NotFoundError' ? 'No microphone was found.' : e?.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this app in your phone or browser settings, then try again.' : 'The microphone is busy. Close other apps that use it and try again.', 'bad'); }
    if (rec !== R || !el.isConnected) { R.stream.getTracks().forEach(t => t.stop()); return; }
    try { R.mr = new MediaRecorder(R.stream, { mimeType: type[0], audioBitsPerSecond: 32000 }); } catch (_) { recEnd(); return toast('This phone can’t record voice messages.', 'bad'); }
    R.mr.ondataavailable = e => { if (e.data.size) R.chunks.push(e.data); };
    R.stream.getAudioTracks()[0].onended = () => recStop(false);      // a phone call took the microphone
    R.mr.start(1000); R.t0 = performance.now(); recTime(0); recBar(true); try { navigator.vibrate?.(15); } catch (_) {}
    const bars = [...rb.querySelectorAll('.ch-lv i')]; let an, buf, vals = bars.map(() => 0);
    try { R.ac = new (window.AudioContext || webkitAudioContext)(); an = R.ac.createAnalyser(); an.fftSize = 512; buf = new Uint8Array(an.fftSize); R.ac.createMediaStreamSource(R.stream).connect(an); } catch (_) {}
    R.tick = setInterval(() => { if (!el.isConnected) return recEnd(); const s = (performance.now() - R.t0) / 1000; recTime(Math.min(s, CH_VMAX)); if (s >= CH_VMAX) { recStop(false); return toast('2 minutes is the longest. Send it, or record again.', 'good'); }
      if (an) { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); vals.push(Math.min(1, m / 60)); vals.shift(); bars.forEach((b, i) => { b.style.height = `${14 + vals[i] * 86}%`; }); } }, 120);
  }
  function recEnd() { const R = rec; rec = null; if (!R) return; clearInterval(R.tick); try { if (R.mr?.state !== 'inactive') R.mr?.stop(); } catch (_) {} R.stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); R.ac?.close().catch(() => {}); if (!ready) recBar(false); }
  // send: straight away; otherwise it waits in the bar for "send" or "delete"
  function recStop(send) {
    const R = rec; if (!R?.mr || R.done) return; R.done = true; const secs = Math.min(CH_VMAX, Math.max(1, Math.round((performance.now() - R.t0) / 1000))), short = performance.now() - R.t0 < 700;
    const fin = () => { if (rec === R) rec = null; clearInterval(R.tick); R.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); R.ac?.close().catch(() => {});
      const blob = new Blob(R.chunks, { type: R.type[0].split(';')[0] });      // plain type: storage checks it word for word
      if (!el.isConnected) return; if (short || !blob.size) { recBar(false); return toast('That was too short. Tap the microphone, speak, then tap send.', 'bad'); }
      ready = { blob, src: URL.createObjectURL(blob), secs, ext: R.type[1] }; if (send) recSend(); else { recTime(secs); recBar(true); } };
    R.mr.onstop = fin; try { if (R.mr.state === 'inactive') fin(); else R.mr.stop(); } catch (_) { fin(); }
  }
  function recSend() { const v = ready; if (!v || sending) return; const ab = about; ready = null; recBar(false); setAbout(null); submit('', v, ab); }
  if (rb) {
    f.querySelector('.ch-mic').addEventListener('click', recStart);
    rb.querySelector('.ch-rs').addEventListener('click', () => rec ? recStop(true) : recSend());
    rb.querySelector('.ch-rx').addEventListener('click', () => { ready = null; if (rec) recEnd(); else recBar(false); });
  }
  const away = () => { if (document.hidden && rec) recStop(false); };
  document.addEventListener('visibilitychange', away);
  async function submit(t, ph, ab) {
      sending = { me: true, body: t, wait: true, topic: o.topic?.(items), blob: ph?.src, secs: ph?.secs, about: ab }; paint(sending, true);
      const go = async () => { let path = ph?.path || null;
        if (ph && !path) { path = `${o.folder}/${chUuid()}${ph.secs ? `_${String(ph.secs).padStart(3, '0')}.${ph.ext}` : '.jpg'}`; const up = await sb.storage.from('chat-photos').upload(path, ph.blob, { contentType: ph.blob.type || 'image/jpeg', cacheControl: '31536000' }); if (up.error) return { error: { message: `The ${ph.secs ? 'voice message' : 'photo'} couldn’t be sent. Check your internet and try again.` } }; ph.path = path; CH_URL.set(path, { url: ph.src, until: Date.now() + 5 * 36e5 }); }
        return o.send(t, sending.topic, path, ab); };
      const { error } = await go().then(r => r || {}, x => ({ error: x }));
      sending = null; if (!error) paint(null, true); else { ta.value = ta.value ? [t, ta.value].filter(Boolean).join('\n') : t; if (ph?.secs) { ready = ph; recTime(ph.secs); recBar(true); } else if (ph) setPick(ph); if (ab) setAbout(ab); size(); paint(null, true); toast(errText(error), 'bad'); }
  }
  // Keep the message bar and the newest messages above the phone's keyboard. Three ways, because devices differ:
  // 1. ask the browser to make the page shorter when the keyboard opens (only while a chat is open)
  const vm = document.querySelector('meta[name="viewport"]'), was = vm?.content.replace(/,\s*interactive-widget=[\w-]+/, '');
  if (vm) vm.content = was + ', interactive-widget=resizes-content';
  // 2. follow the part of the screen that is really visible
  const vv = window.visualViewport, touch = matchMedia('(pointer: coarse)').matches; let guess = 0, rest = vv ? vv.height : innerHeight;
  const fit = () => {
    if (!el.isConnected) return stop();
    const top = vv ? vv.offsetTop : 0, vis = vv ? vv.height : innerHeight, h = guess ? Math.min(vis, guess) : vis, l = low();
    if (o.full) { el.style.top = top + 'px'; el.style.height = h + 'px'; }
    else {      // in a window or beside the list: shorten it, or use the whole screen if too little is left
      el.classList.remove('full'); el.style.top = el.style.height = '';
      const b = el.getBoundingClientRect(), left = top + h - b.top;
      if (b.bottom > top + h + 1) { if (left >= 280) el.style.height = left + 'px'; else { el.classList.add('full'); el.style.top = top + 'px'; el.style.height = h + 'px'; } }
    }
    if (l) end();
  };
  // 3. some tablets and split screens say nothing at all: then lift the bar to above where the keyboard sits
  const shrunk = () => rest - (vv ? vv.height : innerHeight) > 90;
  const opened = () => { if (!touch) return; end(); [250, 600].forEach(ms => setTimeout(fit, ms));
    setTimeout(() => { if (document.activeElement !== ta || shrunk() || hard) return; guess = Math.round(innerHeight * (screen.height >= screen.width ? .54 : .44)); fit(); end(); }, 900); };
  let hard = false;                                                    // a real keyboard is attached: nothing covers the screen
  const closed = () => { setTimeout(() => { if (document.activeElement === ta) return; guess = 0; fit(); }, 120); };
  const sized = () => { if (guess && shrunk()) guess = 0; if (document.activeElement !== ta) rest = vv ? vv.height : innerHeight; fit(); };
  const alive = setInterval(() => { if (!el.isConnected) stop(); }, 1000);
  function stop() { clearInterval(alive); recEnd(); document.removeEventListener('visibilitychange', away); if (CH_AU.a && !document.querySelector('.ch')) chStopAudio(); vv?.removeEventListener('resize', sized); vv?.removeEventListener('scroll', fit); removeEventListener('resize', sized); if (vm && !document.querySelector('.ch')) vm.content = was; }
  vv?.addEventListener('resize', sized); vv?.addEventListener('scroll', fit); addEventListener('resize', sized);
  if (ta) { ta.addEventListener('focus', opened); ta.addEventListener('click', opened); ta.addEventListener('blur', closed);
    ta.addEventListener('keydown', e => { if (touch && !hard && e.key && e.key.length === 1 && e.keyCode !== 229 && e.code) { hard = true; if (guess) { guess = 0; fit(); } } }); }
  fit();
  // set(): a message that has reached the list is no longer drawn as "sending", so it never shows twice
  return { el, about: m => { setAbout(m); ta?.focus(); }, get live() { return el.isConnected; }, get items() { return items; }, set(next, first) { const add = next.filter(x => !x.me).length - items.filter(x => !x.me).length; if (!first && add > 0 && !low()) unseen += add; const mine = L => L.filter(x => x.me).length; if (sending && mine(next) > mine(items)) sending.sent = true; items = next; paint(sending, first); if (first && !next.some(x => chDay(x.at) === 'Today')) quick(true); } };
}
