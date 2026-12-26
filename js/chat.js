// The chat screen shared by the staff app (Personal -> Messages) and the member app (My trainer):
// header, wallpaper, bubbles with time and ticks, day separators and the message bar.
const CH_IC = {
  back: '<path d="m15 18-6-6 6-6"/>', send: '<path d="M4 12 21 4l-6 17-3.5-7z" fill="currentColor" stroke="none"/>', down: '<path d="m6 9 6 6 6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>', person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
};
const chIc = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CH_IC[k]}</svg>`;
const CH_TOPIC = { workout: 'Workout plan', diet: 'Diet plan' };
const chTime = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/^0:/, '12:').toLowerCase();
const chDay = ts => { const d = new Date(ts), k = x => new Date(x).toDateString(), y = new Date(); y.setDate(y.getDate() - 1);
  return k(d) === k(Date.now()) ? 'Today' : k(d) === k(y) ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }); };
const chWhen = ts => chDay(ts) === 'Today' ? chTime(ts) : chDay(ts);                // for the chat list
const chTick = x => x.wait ? '<svg class="ch-tick" viewBox="0 0 18 12" role="img" aria-label="Sending"><circle cx="9" cy="6" r="4.6"/><path d="M9 3.6V6l1.7 1"/></svg>'
  : x.read === undefined ? '' : x.read ? '<svg class="ch-tick seen" viewBox="0 0 18 12" role="img" aria-label="Seen"><path d="m1.5 6.5 3.2 3.2L11 2.5M8.3 9.3l.4.4L15.5 2.5"/></svg>'
    : '<svg class="ch-tick" viewBox="0 0 18 12" role="img" aria-label="Sent"><path d="m4.5 6.5 3.2 3.2L14 2.5"/></svg>';
// showBy(x): whether to write the sender's name over a bubble
function chBubbles(items, showBy) {
  let day = '', who = null, topic = '';
  return items.map(x => {
    const d = chDay(x.at || Date.now()), nd = d !== day, first = nd || who !== `${x.me}|${x.by || ''}`, name = first && showBy?.(x) ? x.by : '', tp = x.topic !== topic && CH_TOPIC[x.topic] ? CH_TOPIC[x.topic] : '';
    const rtl = /^[^A-Za-z]*[\u0590-\u08ff]/.test(x.body); day = d; who = `${x.me}|${x.by || ''}`; topic = x.topic;
    const meta = `<span class="ch-meta">${x.wait ? '' : chTime(x.at)}${x.me ? chTick(x) : ''}</span>`;
    return `${nd ? `<div class="ch-day"><span>${d}</span></div>` : ''}<div class="ch-m ${x.me ? 'me' : ''} ${first ? 'first' : ''} ${rtl ? 'rtl' : ''}">${name ? `<b class="ch-by">${esc(name)}</b>` : ''}${tp ? `<em>${tp}</em>` : ''}<p dir="auto">${esc(x.body)}${rtl ? '' : `<i class="ch-sp ${x.me ? 'w' : ''}"></i>`}</p>${meta}</div>`;
  }).join('');
}
// o: { avatar, title, sub, extra (html in the header), onBack, intro, empty, hint (instead of the bar), placeholder, full, showBy, send(text) -> { error } }
function chatMount(host, o) {
  let items = [], unseen = 0;
  host.innerHTML = `<section class="ch ${o.full ? 'full' : ''}" aria-label="Chat with ${esc(o.title)}">
    <header class="ch-top">${o.onBack ? `<button type="button" class="ch-back" aria-label="Back">${chIc('back')}</button>` : ''}${o.avatar}<div class="ch-who"><strong>${esc(o.title)}</strong>${o.sub ? `<span>${esc(o.sub)}</span>` : ''}</div>${o.extra || ''}</header>
    <div class="ch-scroll" tabindex="0" role="log" aria-live="polite" aria-label="Messages">${o.intro ? `<p class="ch-intro">${o.intro}</p>` : ''}<div class="ch-list"></div></div>
    <button type="button" class="ch-down" hidden aria-label="Newest messages">${chIc('down')}<em hidden></em></button>
    ${o.hint ? `<p class="ch-hint">${o.hint}</p>` : `<form class="ch-bar" novalidate><textarea name="b" rows="1" maxlength="1000" dir="auto" placeholder="${esc(o.placeholder || 'Message')}" aria-label="Message"></textarea><button class="ch-send" aria-label="Send">${chIc('send')}</button></form>`}</section>`;
  const el = host.firstElementChild, sc = el.querySelector('.ch-scroll'), list = el.querySelector('.ch-list'), dn = el.querySelector('.ch-down'), f = el.querySelector('.ch-bar'), ta = f?.b;
  const low = () => sc.scrollHeight - sc.scrollTop - sc.clientHeight < 90, end = () => { sc.scrollTop = sc.scrollHeight; };
  const down = () => { const l = low(); if (l) unseen = 0; dn.hidden = l; const n = dn.querySelector('em'); n.hidden = !unseen; n.textContent = unseen; };
  const paint = (wait, jump) => { const l = low(); list.innerHTML = chBubbles(wait ? [...items, wait] : items, o.showBy) || `<p class="ch-empty">${o.empty || 'No messages yet.'}</p>`; if (l || jump) end(); down(); };
  const size = () => { if (!ta) return; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 132) + 'px'; f.classList.toggle('has', !!ta.value.trim()); };
  let sending = null;
  sc.addEventListener('scroll', down, { passive: true }); dn.addEventListener('click', () => sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' }));
  el.querySelector('.ch-back')?.addEventListener('click', o.onBack);
  if (f) {
    ta.addEventListener('input', size); size();
    f.querySelector('.ch-send').addEventListener('pointerdown', e => e.preventDefault());      // keep the phone's keyboard open
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); f.requestSubmit(); } });
    f.addEventListener('submit', async e => { e.preventDefault(); const t = ta.value.trim(); if (!t || sending) return;
      sending = { me: true, body: t, wait: true, topic: o.topic?.(items) }; ta.value = ''; size(); paint(sending, true);
      const { error } = await o.send(t, sending.topic).then(r => r || {}, x => ({ error: x }));
      sending = null; if (error) { ta.value = ta.value ? `${t}\n${ta.value}` : t; size(); paint(null, true); toast(errText(error), 'bad'); } });
  }
  // full screen: follow the visible part of the screen so the bar stays above the keyboard
  const vv = window.visualViewport, fit = () => { if (!el.isConnected) return vv.removeEventListener('resize', fit), vv.removeEventListener('scroll', fit); const l = low(); el.style.height = vv.height + 'px'; el.style.top = vv.offsetTop + 'px'; if (l) end(); };
  if (o.full && vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit(); }
  return { el, get live() { return el.isConnected; }, set(next, first) { const add = next.filter(x => !x.me).length - items.filter(x => !x.me).length; if (!first && add > 0 && !low()) unseen += add; items = next; paint(sending, first); } };
}
