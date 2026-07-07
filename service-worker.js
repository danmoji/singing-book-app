/* =============================================================================
 * service-worker.js — caches the app shell so the app runs fully offline.
 * Song data lives in IndexedDB (not here); this only caches static assets.
 * Bump CACHE_NAME whenever shell files change to force an update.
 * ============================================================================= */
const CACHE_NAME = 'campfire-songbook-v2';

const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/chords.js',
  './js/db.js',
  './js/render.js',
  './js/metronome.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Cache-first for shell assets; network fallback populates the cache.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          // Cache same-origin successful responses for future offline use.
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => {
          // Offline navigation fallback -> app shell.
          if (req.mode === 'navigate') return caches.match('./index.html');
        });
    })
  );
});
