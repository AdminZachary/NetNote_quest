/* global self, caches, fetch, Response, URL */
/* NetNote offline cache: the app opens without a network once it has been opened once.
 * Pages go network-first (so an update shows up right away), everything else cache-first. */
const CACHE = 'netnote-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const page = req.mode === 'navigate';
  e.respondWith(
    (page ? fetch(req).catch(() => caches.match(req)) : caches.match(req).then((hit) => hit || fetch(req))).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        void caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res || Response.error();
    }),
  );
});
