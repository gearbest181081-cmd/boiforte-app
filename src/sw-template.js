/* Service worker do BoiForteApp: guarda o app no aparelho para funcionar sem internet. */
const CACHE = 'boiforte-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Só apaga versões antigas do app: o cache da raiz do site ("site-...") é de outro service worker.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('boiforte-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // Vídeos de ajuda (Suporte): vão direto à internet. São grandes, não ficam guardados,
  // e o navegador pede em pedaços (Range), que o cache não sabe guardar.
  if (req.destination === 'video' || req.headers.has('range') || url.pathname.endsWith('.mp4')) return;
  if (req.mode === 'navigate') {
    // Página: tenta a rede (para pegar versão nova), senão usa a guardada.
    event.respondWith(
      fetch(req).catch(() => caches.match('./', { ignoreSearch: true }))
    );
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      // Só guarda resposta boa: um erro (404, 500) guardado ficaria no lugar do arquivo até a próxima versão.
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }))
  );
});
