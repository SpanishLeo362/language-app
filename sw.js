/* Hablo service worker: keeps the app itself available offline.
   Lesson packs and progress are NOT here; they live in the device's IndexedDB.
   Requests to Google (sign-in, sync) are not cached: they go straight to the network.
   Since 1.3.0 it also shows the daily reminders sent by the reminder service (js/plan.js). */
const VERSION = 'hablo-v1.10.0';
const SHELL = [
  './',
  './index.html',
  './css/app.css',
  './js/look.js',
  './js/app.js',
  './js/sync.js',
  './js/plan.js',
  './js/speak.js',
  './js/listen.js',
  './js/stories.js',
  './js/coach.js',
  './js/tests.js',
  './js/motivate.js',
  './js/sync-config.js',
  './js/vendor/firebase.js',
  './fonts/nunito.woff2',
  './fonts/fraunces.woff2',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/badge-96.png'
];

self.addEventListener('install', (e) => {
  /* cache: 'reload' fetches every file fresh from the site. Without it the browser could
     hand back its own short-term copy of the previous version (this kept 1.2.1 from arriving). */
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('./index.html').then((r) => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});

/* Reminders (Web Push). The message is a small JSON { title, body, tag }. */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Hablo', {
    body: d.body || 'Time for a little practice.',
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    tag: d.tag || 'hablo',
    renotify: true,
    data: { url: './' }
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
