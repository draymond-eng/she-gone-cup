// Keeps the whole website on the phone so it opens with no signal. Scores are handled by
// js/store.js, not here: calls to the database always go to the network.
const VERSION = '0529b1a0f9f1';
const FILES = ["index.html","style.css","manifest.webmanifest","icon-192.png","icon-512.png","assets/She_Gone_Cup_2027.pdf","assets/brand/01_pointing_golfer.svg","assets/brand/02_she_gone_wordmark.svg","assets/brand/03_full_logo_lockup.svg","assets/brand/06_wordmark_cream_on_green.svg","fonts/jost-latin-wght-normal.woff2","fonts/playfair-display-latin-wght-italic.woff2","fonts/playfair-display-latin-wght-normal.woff2","js/app.js","js/config.js","js/html.js","js/pages.js","js/scoring.js","js/seed.js","js/sidegames.js","js/stats.js","js/store.js","js/validate.js","js/views.js"];
const CACHE = `sgc-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sgc-') && k !== CACHE && k !== 'sgc-photos').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const home = url.href.replace(/[?#].*/, '') === self.registration.scope;
  e.respondWith(caches.open(CACHE).then((c) => c.match(home ? 'index.html' : e.request)).then((hit) => hit ?? fetch(e.request)));
});
