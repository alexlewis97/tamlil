const CACHE = "hakaldan-shell-v4";
const SHELL = "hakaldan-shell-";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(SHELL) && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isDocument(req, url) {
  return req.mode === "navigate" || req.destination === "document" || url.pathname === "/" || url.pathname === "/index.html" || url.pathname === "/sw.js";
}

function cacheable(url) {
  return url.pathname.startsWith("/models/") || url.pathname.startsWith("/wasm/") || url.pathname.startsWith("/diar/") || url.pathname.startsWith("/ort/") || url.pathname.startsWith("/assets/") || url.pathname.startsWith("/fonts/");
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    if (isDocument(req, url)) {
      try {
        const fresh = await fetch(req, { cache: "no-store" });
        return fresh;
      } catch (err) {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(req);
        if (cached) return cached;
        throw err;
      }
    }
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    if (cached) return cached;
    const res = await fetch(req);
    const type = res.headers.get("content-type") || "";
    if (res.ok && cacheable(url) && !type.includes("text/html")) {
      cache.put(req, res.clone());
    }
    return res;
  })());
});
