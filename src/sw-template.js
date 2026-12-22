/* Service worker do BoiForteApp: guarda o app no aparelho para funcionar sem internet. */
const CACHE = 'boiforte-__VERSION__';
const FILES = __FILES__;
/** Fotos do satélite: são dados da pessoa, não uma versão do app (ver src/nuvem/rastros.ts). */
const SATELITE = 'boiforte-satelite';
/** Sinal fraco: se a página não chegar neste tempo, abre a que está guardada. */
const ESPERA_MS = 3000;

const daVersao = (req) => caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true }));

async function guardarVersao() {
  const c = await caches.open(CACHE);
  // "reload": direto da internet. A cópia do navegador poderia ser da versão anterior.
  await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
  // A página e os arquivos precisam ser da mesma versão, senão o app abriria em branco sem internet.
  // Se vieram misturados (site sendo atualizado agora), desiste: fica a versão de antes e tenta de novo depois.
  const pagina = await (await c.match('./')).text();
  const usa = [...pagina.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (usa.some((f) => !FILES.includes(f))) {
    await caches.delete(CACHE);
    throw new Error('página e arquivos de versões diferentes');
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(guardarVersao().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Só versões do app: o cache da raiz do site ("site-...") é de outro service worker.
      // Fica também a versão anterior: o app que já está aberto ainda pode precisar dos arquivos dela.
      .then((keys) => {
        const antigas = keys.filter((k) => k.startsWith('boiforte-') && k !== CACHE && k !== SATELITE);
        return Promise.all(antigas.slice(0, -1).map((k) => caches.delete(k)));
      })
      .then(() => self.clients.claim())
  );
});

/** A tela do app: tenta a internet (para pegar versão nova); se falhar, der erro ou demorar, abre a guardada. */
async function pagina(req) {
  const guardada = await daVersao('./');
  if (!guardada) return fetch(req);
  const rede = fetch(req).then((res) => (res.ok || res.type === 'opaqueredirect' ? res : guardada), () => guardada);
  return Promise.race([rede, new Promise((ok) => { setTimeout(() => ok(guardada), ESPERA_MS); })]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // Vídeos de ajuda (Suporte): vão direto à internet. São grandes, não ficam guardados,
  // e o navegador pede em pedaços (Range), que o cache não sabe guardar.
  if (req.destination === 'video' || req.headers.has('range') || url.pathname.endsWith('.mp4')) return;
  if (req.mode === 'navigate') {
    const raiz = new URL('./', self.location.href).pathname;
    const doApp = url.pathname === raiz || url.pathname === raiz + 'index.html';
    // Outras páginas (termos, privacidade): a da internet; sem internet, abre o app, que tem os mesmos textos.
    event.respondWith(doApp ? pagina(req) : fetch(req).catch(() => daVersao('./')));
    return;
  }
  event.respondWith(
    // Primeiro a versão atual; depois a anterior (app aberto desde antes da atualização).
    daVersao(req).then((hit) => hit || caches.match(req, { ignoreSearch: true })).then((hit) => hit || fetch(req).then((res) => {
      // Só guarda resposta boa: um erro (404, 500) guardado ficaria no lugar do arquivo até a próxima versão.
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }))
  );
});
