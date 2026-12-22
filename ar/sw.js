// Network first so a new route reaches phones at once; the cache serves them when offline.
const CACHE = 'uotar-v2';
const FILES = [
  './', 'index.html', 'app.css', 'app.mjs', 'core.mjs', 'route.json', 'vendor/jsQR.js', 'walk.html', 'walk.mjs', 'outdoor.json',
  '../navigation/routing.mjs', '../assets/uot-logo.png', '../assets/library-logo.png', '../assets/mascot.png',
];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('uotar-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
