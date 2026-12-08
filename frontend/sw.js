const CACHE_ESTATICO = "pastoverde-app-v1";
const ARQUIVOS = ["/", "/index.html", "/style.css", "/app.js", "/manifest.json"];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_ESTATICO).then(cache => cache.addAll(ARQUIVOS))
  );
  self.skipWaiting();
});

self.addEventListener("fetch", event => {
  if (event.request.url.includes("/api/")) return;

  event.respondWith(
    caches.match(event.request).then(respCache => {
      return respCache || fetch(event.request);
    })
  );
});