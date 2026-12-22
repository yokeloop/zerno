// zerno's service worker: the page opens without the network (its shell and film tables
// from the cache), the copies of frames seen once stay for the next time, and the API
// always goes to the site. Decisions and edits made offline wait in the page's own queue.
const SHELL = "zerno-shell-v2";
const IMAGES = "zerno-img-v1";
const MAX_IMAGES = 600;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon-192.png"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== IMAGES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trim() {
  const c = await caches.open(IMAGES);
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_IMAGES))) await c.delete(k);
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // pages: the network first, the cached shell when offline
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copy = r.clone();
          caches.open(SHELL).then((c) => c.put("/", copy));
          return r;
        })
        .catch(() => caches.match("/")),
    );
    return;
  }
  // built files and film tables never change under their name; copies of frames carry their version
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/looks/") || url.pathname.startsWith("/img/")) {
    const store = url.pathname.startsWith("/img/") ? IMAGES : SHELL;
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((r) => {
            if (r.ok) {
              const copy = r.clone();
              caches.open(store).then((c) => c.put(e.request, copy)).then(() => store === IMAGES && trim());
            }
            return r;
          }),
      ),
    );
  }
});
