// Keeps the app working offline. It keeps the app's own files and nothing else: no tender, key or answer passes through.
const CACHE = 'tender-docket-__STAMP__';
const FIRST = __FIRST__;

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', ...FIRST]))));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('tender-docket-') && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'take over') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), home = new URL('./', self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== home.origin || !url.pathname.startsWith(home.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // The list of open tenders changes every day, so the network comes first and the last copy is for when there is none.
    if (url.pathname.startsWith(`${home.pathname}data/`)) {
      try { const fresh = await fetch(e.request, { cache: 'no-cache' }); if (fresh.ok) await cache.put(e.request, fresh.clone()); return fresh; } catch { return (await cache.match(e.request)) ?? Response.error(); }
    }
    const kept = await cache.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    if (kept) return kept;
    const fresh = await fetch(e.request);
    if (fresh.ok) await cache.put(e.request, fresh.clone());
    return fresh;
  })());
});
