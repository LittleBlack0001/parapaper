/*
 * Service worker: makes the app open, and kept papers readable, with no
 * connection to the computer.
 *
 * Caches, each with its own rule because they hold different things:
 *
 *   pt-shell-<build>  The built app (precached at install, list injected by
 *                     scripts/inject-sw.mjs) and pdf.js's fonts. Replaced
 *                     wholesale on every build.
 *   pt-data-v1        The library list, the language menu and thumbnails.
 *                     Fetched fresh whenever the computer answers; kept only
 *                     to have something to show when it does not.
 *   pt-papers-v1      Papers the user chose to keep (src/offline.tsx writes
 *                     them). Never pruned here.
 *
 * "Offline" is two different situations. When the computer is off or the
 * device has no network, requests fail outright. When the computer is on but
 * the app is closed, a reverse proxy in front of it still answers — with a 502 — so the
 * request does not fail and has to be treated as failed anyway. Every
 * network-first route counts a 5xx as a failure.
 */

// Replaced at build time; left empty, the worker still runs but precaches
// nothing beyond the page itself.
const PRECACHE = /*__PRECACHE__*/ [];
const BUILD = '__BUILD__';

const SHELL = `pt-shell-${BUILD}`;
const DATA = 'pt-data-v1';
const PAPERS = 'pt-papers-v1';

/** How long to wait for the computer before falling back to the device. */
const NETWORK_TIMEOUT_MS = 4000;

const CORE = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-180.png', '/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // One at a time and tolerant: a single missing file must not stop the
      // worker installing, which would leave the app with no offline at all.
      for (const url of [...new Set([...CORE, ...PRECACHE])]) {
        try {
          await cache.add(url);
        } catch {
          /* fetched on demand instead */
        }
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        // The app shell of earlier builds.
        if (key.startsWith('pt-shell-') && key !== SHELL) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

/** fetch() that gives up after `ms`, and treats a server error as failure. */
async function fetchFresh(request, ms = NETWORK_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

const offlineJson = (body) =>
  new Response(JSON.stringify(body), { status: 503, headers: { 'Content-Type': 'application/json' } });

/**
 * Network first, falling back to whatever the device has.
 *
 * `store` keeps a fresh copy in DATA. A 404 also falls back when the device
 * has a copy: that is a paper deleted on the computer but kept here.
 */
async function networkFirst(request, { store = false } = {}) {
  try {
    const response = await fetchFresh(request);
    if (response.status === 404) {
      const kept = await caches.match(request);
      if (kept) return kept;
    }
    if (store && response.ok) {
      const cache = await caches.open(DATA);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return (await caches.match(request)) || offlineJson({ offline: true });
  }
}

/** Cache first; fill the shell cache on a miss. For files that never change. */
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(SHELL);
    await cache.put(request, response.clone());
  }
  return response;
}

/** Answer from the device at once, and refresh it in the background. */
async function staleWhileRevalidate(event) {
  const request = event.request;
  const cached = await caches.match(request); // any cache: kept papers carry theirs
  const refresh = fetchFresh(request)
    .then(async (response) => {
      if (response.ok) await (await caches.open(DATA)).put(request, response.clone());
      return response;
    })
    .catch(() => null);
  event.waitUntil(refresh);
  return cached || (await refresh) || new Response('', { status: 504 });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  // Opening the app: newest version when reachable, the device's copy when
  // not — never a browser error page. API paths are excluded: opening a PDF in
  // its own tab is a navigation too, and must get the PDF, not the app.
  if (request.mode === 'navigate' && !path.startsWith('/api/')) {
    event.respondWith(
      (async () => {
        try {
          const response = await fetchFresh(request);
          if (response.ok && (path === '/' || path === '/index.html')) {
            await (await caches.open(SHELL)).put('/', response.clone());
          }
          return response;
        } catch {
          return (await caches.match('/')) || Response.error();
        }
      })(),
    );
    return;
  }

  // Must reflect the live state, or the app would think the computer is there.
  if (path === '/api/health') {
    event.respondWith(fetchFresh(request).catch(() => offlineJson({ status: 'offline' })));
    return;
  }

  if (path === '/api/library' || path === '/api/languages') {
    event.respondWith(networkFirst(request, { store: true }));
    return;
  }

  // Rebuilt with the current marks on every request; a cached copy would be
  // stale the moment another stroke was drawn.
  if (/^\/api\/files\/[^/]+\/annotated$/.test(path)) return;

  // A finished job's files never change. Kept papers come from the device;
  // the rest straight from the computer, without storing, because keeping a
  // copy is the user's choice (and a library of PDFs is not small).
  if (path.startsWith('/api/files/')) {
    event.respondWith(
      caches.open(PAPERS).then(async (c) => (await c.match(request)) || fetch(request)),
    );
    return;
  }

  // Reader data and marks: live when reachable, the kept copy when not.
  if (/^\/api\/jobs\/[^/]+\/(blocks|annotations)$/.test(path)) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (/^\/api\/jobs\/[^/]+\/thumb$/.test(path)) {
    event.respondWith(staleWhileRevalidate(event));
    return;
  }

  // Everything else under /api is live state (jobs, uploads, storage).
  if (path.startsWith('/api/')) return;

  // Built assets, fonts, icons.
  event.respondWith(cacheFirst(request));
});
