/* global self, caches, fetch, Response, URL */
/* NetNote offline cache: the app opens without a network once it has been opened once.
 * Pages go network-first (so an update shows up right away), everything else cache-first.
 *
 * The page registers this worker as sw.js?v=<its build>, so each release gets a cache of its own. On
 * install it stores every file of that build listed in the build's asset-manifest.json (the files that
 * load later too, such as the PDF reader). The install only succeeds once all of them are stored, so an
 * update cut short by a lost connection leaves the previous release in charge and still working offline.
 * Once the new release takes over it keeps the cache of the release just before it, because a tab or
 * headset window opened on that release is still running its code and may still load its old hashed
 * files, and deletes the caches of all earlier releases, which would otherwise pile up for good. */
const VERSION = new URL(self.location.href).searchParams.get('v') || '1';
const CACHE = 'netnote-' + VERSION;
const scoped = (path) => new URL(path, self.registration.scope).href;

/** Every file the build lists (Vite's manifest): entry and lazy chunks, their CSS and assets. */
async function buildFiles() {
  const res = await fetch(scoped('asset-manifest.json'), { cache: 'no-store' });
  if (!res.ok) throw new Error('asset-manifest.json: ' + res.status);
  const manifest = await res.json();
  const files = new Set();
  for (const chunk of Object.values(manifest)) {
    if (chunk.file) files.add(chunk.file);
    for (const f of chunk.css || []) files.add(f);
    for (const f of chunk.assets || []) files.add(f);
  }
  return [...files].map(scoped);
}

/** Store the start page and every file of this build, all or nothing: if any of them cannot be fetched, the
 * half-filled cache is dropped and the install fails, so the browser keeps the previous release and tries again later. */
async function precache() {
  try {
    const urls = [scoped('./'), ...(await buildFiles())];
    const cache = await caches.open(CACHE);
    await cache.addAll(urls);
  } catch (err) {
    await caches.delete(CACHE);
    throw err;
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

/** Caches to drop on taking over: every earlier release but the newest one, which open windows may still be running.
 * caches.keys() lists caches in the order they were made, so the last one other than ours is the release just before. */
function staleCaches(keys) {
  const older = keys.filter((k) => k.startsWith('netnote-') && k !== CACHE);
  return older.slice(0, -1);
}

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(staleCaches(keys).map((k) => caches.delete(k))))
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
