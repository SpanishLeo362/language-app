/* Hablo service worker: keeps the app itself available offline.
   Lesson packs and progress are NOT here; they live in the device's IndexedDB.
   Requests to Google (sign-in, sync) are not cached: they go straight to the network. */
const VERSION = 'hablo-v1.2.2';
const SHELL = [
  './',
  './index.html',
  './css/app.css',
  './js/look.js',
  './js/app.js',
  './js/sync.js',
  './js/sync-config.js',
  './js/vendor/firebase.js',
  './fonts/nunito.woff2',
  './fonts/fraunces.woff2',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png'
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
