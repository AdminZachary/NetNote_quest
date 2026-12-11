/* global self, caches, fetch, Response, URL */
/* NetNote offline cache: the app opens without a network once it has been opened once.
 * Pages go network-first (so an update shows up right away), everything else cache-first.
 *
 * The page registers this worker as sw.js?v=<its build>, so each release gets a cache of its own. On
 * install it stores every file of that build listed in the build's asset-manifest.json (the files that
 * load later too, such as the PDF reader), and once it takes over it deletes the caches of earlier
 * releases with their old hashed files, which would otherwise pile up for good. */
const VERSION = new URL(self.location.href).searchParams.get('v') || '1';
const CACHE = 'netnote-' + VERSION;
const scoped = (path) => new URL(path, self.registration.scope).href;

/** Every file the build lists (Vite's manifest): entry and lazy chunks, their CSS and assets. */
async function buildFiles() {
  const res = await fetch(scoped('asset-manifest.json'), { cache: 'no-store' });
  if (!res.ok) return [];
  const manifest = await res.json();
  const files = new Set();
  for (const chunk of Object.values(manifest)) {
    if (chunk.file) files.add(chunk.file);
    for (const f of chunk.css || []) files.add(f);
    for (const f of chunk.assets || []) files.add(f);
  }
  return [...files].map(scoped);
}

/** Store the start page and every file of this build. Best effort: a file that cannot be fetched now is cached later, when the app asks for it. */
async function precache() {
  const cache = await caches.open(CACHE);
  const urls = [scoped('./'), ...(await buildFiles().catch(() => []))];
  await Promise.all(urls.map((u) => cache.add(u).catch(() => undefined)));
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('netnote-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Keep a good response for next time (offline). */
function keep(req, res) {
  if (res && res.ok) {
    const copy = res.clone();
    void caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // offline: this page as it was last opened, else the app's start page
    e.respondWith(
      fetch(req)
        .then((res) => keep(req, res))
        .catch(() =>
          caches
            .match(req)
            .then((hit) => hit || caches.match(scoped('./')))
            .then((hit) => hit || Response.error()),
        ),
    );
    return;
  }
  // a file found in the cache is answered from it as it is, without writing it again
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => keep(req, res))));
});
