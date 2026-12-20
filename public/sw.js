const CACHE_NAME = "fomet-shell-v1";
const SHELL_ASSETS = ["/", "/manifest.json", "/fomet.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Never intercept API calls
  if (url.pathname.startsWith("/api/")) return;

  // Network-first strategy so live data & deploys are always fresh
  event.respondWith(
    fetch(request).catch(() => caches.match(request))
  );
});
