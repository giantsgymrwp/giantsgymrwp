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

// Tapping a notification opens (or brings back) the app
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const link = e.notification.data?.link || '';
  const url = new URL('app.html' + (link && !link.includes(':') ? '#' + link : ''), self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const c = list.find(w => w.url.includes('app.html'));
    if (c) { c.postMessage({ type: 'notif-open', link, id: e.notification.data?.id }); return c.focus(); }
    return clients.openWindow(url);
  }));
});
