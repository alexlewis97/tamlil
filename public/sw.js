const CACHE = "tamlil-shell-v1";
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    if (cached) return cached;
    const res = await fetch(req);
    if (res.ok && (url.pathname.startsWith("/models/") || url.pathname.startsWith("/wasm/") || url.pathname.startsWith("/diar/") || url.pathname.startsWith("/ort/") || url.pathname.startsWith("/assets/") || url.pathname.startsWith("/fonts/"))) {
      cache.put(req, res.clone());
    }
    return res;
  })());
});
