// Everything Burger 3D service worker.
// Pages, scripts and styles: network first (always fresh when online, cached copy when not).
// Big files (models, libraries, sounds, stickers): served from the phone, refreshed quietly in the background.
// Bump VERSION to wipe everything the app has stored.
const VERSION = 'eb3d-1';
const BIG = /\/3d\/(lib|models|sounds|stickers|icons)\//;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
  await self.clients.claim();
})()));

async function put(cache, req, res) {
  if (!res || res.status !== 200 || res.type !== 'basic') return;
  const u = new URL(req.url);
  for (const k of await cache.keys()) { // drop older ?v= copies of the same file
    const ku = new URL(k.url);
    if (ku.pathname === u.pathname && ku.search !== u.search) await cache.delete(k);
  }
  await cache.put(req, res);
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range')) return;
  if (!url.pathname.includes('/3d/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (BIG.test(url.pathname)) {
      const hit = await cache.match(req);
      const net = fetch(req, { cache: 'no-cache' }).then(r => { put(cache, req, r.clone()); return r; });
      if (hit) { net.catch(() => {}); return hit; }
      return net;
    }
    try { const r = await fetch(req); put(cache, req, r.clone()); return r; }
    catch (err) { const hit = await cache.match(req); if (hit) return hit; throw err; }
  })());
});
