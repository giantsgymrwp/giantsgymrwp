// Minimal service worker: makes the app installable.
// It does not cache pages, so every update on GitHub shows up immediately.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
