const CACHE_ESTATICO = "pastoverde-v3";
const ARQUIVOS = [
  "/",
  "/index.html",
  "/style.css",
  "/app.js",
  "/manifest.json",
  "/assets/Transcity.otf"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_ESTATICO).then(async cache => {
      for (const url of ARQUIVOS) {
        try {
          await cache.add(url);
        } catch {
          // Ignora se algum arquivo opcional não existir
        }
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_ESTATICO).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || event.request.url.includes("/api/")) {
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then(res => {
          const copia = res.clone();
          caches.open(CACHE_ESTATICO).then(cache => cache.put("/index.html", copia));
          return res;
        })
        .catch(() => caches.match("/index.html", { ignoreSearch: true }))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(respCache => {
      return respCache || fetch(event.request);
    })
  );
});