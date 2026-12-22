// The whole visitor app is downloaded on the first visit, so guidance keeps working when the internet drops.
// The name carries a hash of FILES (a unit test enforces it): a new release downloads as one complete set.
const CACHE = 'uotnav-74b3e028';
const FILES = ['./', 'index.html', 'app.css', 'app.mjs', 'compass.mjs', 'graph.mjs', 'guide.mjs', 'locate.mjs', 'offline.mjs', 'places.mjs', 'place-search.mjs', 'signs.mjs', 'strings.mjs', 'ui.mjs', 'voice.mjs', 'graph.json', 'manifest.webmanifest', 'vendor/jsQR.js', 'fonts/plex-arabic-300.woff2', 'fonts/plex-arabic-600.woff2', 'fonts/plex-latin-300.woff2', 'fonts/plex-latin-600.woff2', 'uot-logo.png', 'library-logo.png', 'mascot.png', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const WAIT_MS = 3000;

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('uotnav-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || e.request.headers.has('authorization')) return;
  const isMap = url.pathname.endsWith('/graph.json') || url.pathname.endsWith('/api/graph');
  e.respondWith(isMap ? freshMap(e) : caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});

// The map should be current, but a weak signal must not leave the visitor waiting.
// api/graph (server) and graph.json (static host) are the same map, so they share one stored copy.
async function freshMap(e) {
  const saved = await caches.match('graph.json');
  const isApi = new URL(e.request.url).pathname.endsWith('/api/graph');
  const network = fetch(e.request).then(res => {
    if (res.ok) { // a full disk must not throw away a map that did arrive
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put('graph.json', copy)).catch(() => {}));
      return res;
    }
    // A static host has no API: let the app see that and ask for graph.json.
    return isApi || !saved ? res : saved;
  });
  if (!saved) return network;
  e.waitUntil(network.catch(() => {}));
  return Promise.race([network.catch(() => saved), new Promise(done => setTimeout(done, WAIT_MS, saved))]);
}
