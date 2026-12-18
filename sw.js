// Network-first so updates always show up; cache is only the offline fallback.
const CACHE = 'pegd-v11';
const FILES = ['./', 'index.html', 'css/style.css', 'js/game.js', 'manifest.webmanifest',
  'assets/splash.jpg', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/orbitron-latin-700-normal.woff2', 'fonts/orbitron-latin-900-normal.woff2'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.headers.has('range') || e.request.url.endsWith('.mp3')) return;   // let the browser stream music itself
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok && r.status === 200) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
