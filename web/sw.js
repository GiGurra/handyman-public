// Service worker: makes the game playable offline. Kept deliberately simple so it can
// never pin players to an old build:
//   - the page (navigations): straight to the network (redirects pass through); the
//     cached copy only when offline;
//   - /b/<build>/... files: immutable per build, so cache first. Cached unless the
//     response says no-store: the Go server says that when it answers an older build's
//     path with the current files; a static host (GitHub Pages) has only the current
//     build's files and sends a plain max-age, so the path alone decides.
//   - everything else (/version, manifest, icons): network first, cache as fallback.
// "Down" also means a proxy in front answering with an error page (502, 503...) or not
// answering at all: then the saved copy is used too (see serverDown).
// The page tells the worker its build and the files it loaded; the worker caches those
// and drops the caches of every other build. Music streams and is not cached.

const PREFIX = 'hm-';
const PAGE_CACHE = 'hm-page';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const buildOf = (url) => /^\/b\/([^/]+)\//.exec(new URL(url).pathname)?.[1] ?? null;

async function cacheIfImmutable(build, req, res) {
  if (!res.ok || res.status !== 200 || res.redirected || /no-store/.test(res.headers.get('Cache-Control') || '')) return;
  const c = await caches.open(PREFIX + build);
  await c.put(req, res);
}

// The server is down: an error page from a proxy in front of it (5xx), or no answer in time.
const serverDown = (res) => res.status >= 500;
const NAV_TIMEOUT_MS = 4000;
function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then((r) => { clearTimeout(t); resolve(r); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function networkFirst(req, cacheName) {
  try {
    const res = await fetch(req);
    if (serverDown(res)) {
      const hit = await caches.match(req, { cacheName, ignoreSearch: true });
      if (hit) return hit;
    }
    if (res.ok && res.status === 200 && !res.redirected && res.type === 'basic') {
      const c = await caches.open(cacheName);
      c.put(req, res.clone());
    }
    return res;
  } catch (err) {
    const hit = await caches.match(req, { cacheName, ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.headers.has('range') || req.url.endsWith('.mp3')) return; // streamed music
  if (req.mode === 'navigate') {
    // The navigation itself goes to the network, so redirects (a login in front of the
    // site, say) reach the browser as they are. Only a network failure uses the copy.
    e.respondWith((async () => {
      const saved = () => caches.match(new Request(new URL('/', req.url)), { cacheName: PAGE_CACHE });
      try {
        const res = await fetchWithTimeout(req, NAV_TIMEOUT_MS);
        if (serverDown(res)) { const hit = await saved(); if (hit) return hit; }
        if (res.ok && res.status === 200 && res.type === 'basic' && !res.redirected && new URL(req.url).pathname === '/') {
          const c = await caches.open(PAGE_CACHE);
          c.put(new Request(new URL('/', req.url)), res.clone());
        }
        return res;
      } catch (err) {
        const hit = await saved();
        if (hit) return hit;
        throw err;
      }
    })());
    return;
  }
  const build = buildOf(req.url);
  if (build && build !== 'dev') {
    e.respondWith((async () => {
      const hit = await caches.match(req, { cacheName: PREFIX + build });
      if (hit) return hit;
      const res = await fetch(req);
      e.waitUntil(cacheIfImmutable(build, req, res.clone()));
      return res;
    })());
    return;
  }
  e.respondWith(networkFirst(req, PAGE_CACHE));
});

// From the page: { build, urls } once it has loaded everything.
self.addEventListener('message', (e) => {
  const { build, urls } = e.data || {};
  if (!build || build === 'dev') return;
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== PAGE_CACHE && k !== PREFIX + build) await caches.delete(k);
    const c = await caches.open(PREFIX + build);
    for (const u of urls || []) {
      if (buildOf(u) !== build || u.endsWith('.mp3') || await c.match(u)) continue;
      try { await cacheIfImmutable(build, new Request(u), await fetch(u)); } catch { /* offline: next time */ }
    }
    await networkFirst(new Request(new URL('/', self.location.href)), PAGE_CACHE).catch(() => {});
  })());
});
