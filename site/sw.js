/*
 * Service worker da RAIZ do site (a página de vendas).
 *
 * Até dezembro de 2026 o app abria na raiz; agora ele abre em /app/ e tem o próprio service worker lá.
 * Quem instalou o app antes ainda tem este endereço (./sw.js) registrado e o ícone abre a raiz.
 * Este arquivo substitui o service worker antigo: guarda só a página de entrada, que manda
 * o app instalado para /app/, inclusive sem internet. Quem nunca instalou nunca registra este arquivo.
 */
const CACHE = 'site-__VERSAO__';
const PAGINA = './';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(PAGINA)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Só mexe nos caches do site. Os do app ("boiforte-...") são limpos pelo service worker do app.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('site-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.mode !== 'navigate') return; // o resto vai direto para a rede
  const url = new URL(req.url);
  const raiz = new URL(PAGINA, self.registration.scope).pathname;
  if (url.pathname !== raiz && url.pathname !== raiz + 'index.html') return; // /app/ e outras páginas: rede
  // Página de entrada: tenta a rede (versão nova), senão a guardada, que leva o app instalado para /app/.
  event.respondWith(fetch(req).catch(() => caches.match(PAGINA, { ignoreSearch: true })));
});
