// PastoVerde — Service Worker (offline-first)
// Trocar o número da versão sempre que mudar algum arquivo do frontend.
const CACHE = "pastoverde-v5";

const SHELL = [
  "/",
  "/index.html",
  "/style.css",
  "/app.js",
  "/manifest.json",
  "/assets/Transcity.otf"
];

// Só aceita como "página boa" uma resposta OK que realmente seja o app
// (evita guardar página de erro ou aviso do túnel no lugar do index.html).
async function respostaValida(res, ehHtml) {
  if (!res || !res.ok) return false;
  if (!ehHtml) return true;
  const texto = await res.clone().text();
  return texto.includes("PastoVerde");
}

// Respostas redirecionadas não podem ser entregues a uma navegação;
// guardamos uma cópia limpa, sem a marca de redirecionamento.
async function copiaLimpa(res) {
  if (!res.redirected) return res.clone();
  const corpo = await res.clone().blob();
  return new Response(corpo, {
    status: 200,
    headers: { "Content-Type": res.headers.get("Content-Type") || "text/html" }
  });
}

self.addEventListener("install", event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      for (const url of SHELL) {
        try {
          const res = await fetch(url, { cache: "reload" });
          const ehHtml = url === "/" || url.endsWith(".html");
          if (await respostaValida(res, ehHtml)) await cache.put(url, await copiaLimpa(res));
        } catch {
          // arquivo indisponível agora; o app continua com o que já tem
        }
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const chaves = await caches.keys();
      await Promise.all(chaves.filter(k => k !== CACHE).map(k => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);

  // Só GET do mesmo domínio; a API é tratada pelo app (LocalStorage + fila).
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }

  // Abrir o app (aba fechada, ícone da tela inicial): CACHE PRIMEIRO.
  // A rede só atualiza a cópia em segundo plano.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const guardada = (await cache.match("/index.html")) || (await cache.match("/"));

        const atualizar = fetch("/index.html", { cache: "no-store" })
          .then(async res => {
            if (await respostaValida(res, true)) await cache.put("/index.html", await copiaLimpa(res));
            return res;
          })
          .catch(() => null);

        if (guardada) {
          event.waitUntil(atualizar);
          return guardada;
        }
        // Primeiro acesso, ainda sem cache: tenta a rede.
        return (await atualizar) || Response.error();
      })()
    );
    return;
  }

  // CSS, JS, fonte, manifest: cache primeiro, rede como reserva.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const guardado = await cache.match(req, { ignoreSearch: true });
      if (guardado) return guardado;
      try {
        const res = await fetch(req);
        if (await respostaValida(res, false)) await cache.put(req, await copiaLimpa(res));
        return res;
      } catch {
        return Response.error();
      }
    })()
  );
});
