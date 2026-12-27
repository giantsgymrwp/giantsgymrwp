// Giants Gym service worker
// Always loads fresh from the internet (so updates show immediately);
// only if the internet is down does it show a small offline screen.
const OFFLINE = 'gg-offline-v1';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(OFFLINE).then(c => c.addAll(['offline.html', 'assets/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('offline.html')));
    return;
  }
  const url = new URL(e.request.url);
  if (url.origin === location.origin) {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
  }
});

// A notification sent by the server (works when the app is closed)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    // member app notifications go to member.html windows, staff ones to app.html
    const mine = c => d.app === 'member' ? c.url.includes('member.html') : !c.url.includes('member.html');
    const list = all.filter(mine);
    list.forEach(c => c.postMessage({ type: 'notif-new', id: d.id, title: d.title }));
    // the app is open on screen: it shows the notification itself (sound + bell)
    // (a test is always shown, so it can be checked from the phone itself)
    if (d.kind !== 'push_test' && list.some(c => c.visibilityState === 'visible' && c.focused)) return;
    if (self.navigator.setAppBadge && d.unread) self.navigator.setAppBadge(d.unread).catch(() => {});
    return self.registration.showNotification(d.title || d.gym || 'Giants Gym', {
      body: d.body || '', icon: 'assets/icon-192.png', badge: 'assets/icon-192.png',
      tag: d.id || 'gg', data: { link: d.link || '', id: d.id, app: d.app || 'staff' }, vibrate: [120, 60, 120],
    });
  })());
});

// Tapping a notification opens (or brings back) the app
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const link = e.notification.data?.link || '', page = e.notification.data?.app === 'member' ? 'member.html' : 'app.html';
  const url = new URL(page + (!link ? '' : !link.includes(':') ? '#' + link : page === 'app.html' ? '#go/' + encodeURIComponent(link) : ''), self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const c = list.find(w => w.url.includes(page));
    if (c) { c.postMessage({ type: 'notif-open', link, id: e.notification.data?.id }); return c.focus(); }
    return clients.openWindow(url);
  }));
});
