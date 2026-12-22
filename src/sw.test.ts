// O service worker (src/sw-template.js) é o que faz o app abrir sem internet. Aqui ele roda num navegador de mentira.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { travarServidor } from '../vite.config';

const APP = 'https://app.exemplo/app/';
type Resp = { ok: boolean; status: number; type?: string; corpo: string; clone(): Resp; text(): Promise<string> };
const resp = (corpo: string, status = 200, type = 'basic'): Resp => ({ ok: status >= 200 && status < 300, status, type, corpo, clone() { return this; }, text: async () => corpo });
type Rede = (url: string, opcoes?: { cache?: string }) => Promise<Resp>;

/** Caches do navegador: nome -> endereço -> resposta (na ordem em que foram criados, como no navegador). */
class Caches {
  tudo = new Map<string, Map<string, Resp>>();
  constructor(private rede: { atual: Rede }) {}
  private url = (r: { url: string } | string) => new URL(typeof r === 'string' ? r : r.url, APP).href.split('?')[0];
  open = async (n: string) => {
    if (!this.tudo.has(n)) this.tudo.set(n, new Map());
    const m = this.tudo.get(n)!;
    return {
      match: async (r: { url: string } | string) => m.get(this.url(r)),
      put: async (r: { url: string } | string, x: Resp) => { m.set(this.url(r), x); },
      addAll: async (l: { url: string; cache?: string }[]) => {
        const todas = await Promise.all(l.map((r) => this.rede.atual(r.url, r)));
        if (todas.some((x) => !x.ok)) throw new TypeError('Request failed');
        l.forEach((r, i) => m.set(this.url(r), todas[i]));
      },
    };
  };
  match = async (r: { url: string } | string) => { for (const m of this.tudo.values()) { const x = m.get(this.url(r)); if (x) return x; } return undefined; };
  keys = async () => [...this.tudo.keys()];
  delete = async (n: string) => this.tudo.delete(n);
}

function navegador() {
  const rede = { atual: (async () => resp('')) as Rede };
  const caches = new Caches(rede);
  const pedidos: { url: string; cache?: string }[] = [];
  /** Instala (e ativa) uma versão do app. */
  const versao = (v: string, arquivos: string[]) => {
    const fonte = readFileSync(new URL('./sw-template.js', import.meta.url), 'utf8').replace('__VERSION__', v).replace('__FILES__', JSON.stringify(arquivos));
    const ouvintes: Record<string, (e: unknown) => void> = {};
    const self = { location: { origin: 'https://app.exemplo', href: APP + 'sw.js' }, addEventListener: (t: string, f: (e: unknown) => void) => { ouvintes[t] = f; }, skipWaiting: () => undefined, clients: { claim: () => undefined } };
    class Request { url: string; cache?: string; constructor(u: string, o?: { cache?: string }) { this.url = new URL(u, APP).href; this.cache = o?.cache; } }
    const fetch = (r: { url: string; cache?: string } | string) => { const x = typeof r === 'string' ? { url: r } : r; pedidos.push({ url: x.url, cache: x.cache }); return rede.atual(x.url, x); };
    runInNewContext(fonte, { self, caches, fetch, URL, Promise, Request, Error, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) });
    const esperar = async (t: string) => { let p: Promise<unknown> = Promise.resolve(); ouvintes[t]({ waitUntil: (x: Promise<unknown>) => { p = x; } }); await p; };
    return {
      instalar: () => esperar('install'), ativar: () => esperar('activate'),
      pedir: (p: { url: string; mode?: string; destination?: string; headers?: Record<string, string> }) => {
        let r: Promise<Resp> | undefined;
        ouvintes.fetch({ request: { method: 'GET', mode: p.mode ?? 'no-cors', url: new URL(p.url, APP).href, destination: p.destination ?? '', headers: new Headers(p.headers) }, respondWith: (x: Promise<Resp>) => { r = x; } });
        return r;
      },
    };
  };
  return { rede, caches, pedidos, versao };
}
const pagina = (js: string) => `<html><script type="module" src="./assets/${js}"></script><link rel="stylesheet" href="./assets/a.css"></html>`;
const site = (js: string): Rede => async (u) => (u === APP ? resp(pagina(js)) : /\/assets\/|icon/.test(u) ? resp('arquivo ' + u.split('/').pop()) : resp('', 404));
const FORA: Rede = async () => { throw new TypeError('Failed to fetch'); };

async function app(js = 'v1.js') {
  const n = navegador();
  n.rede.atual = site(js);
  const sw = n.versao('v1', ['./', './assets/' + js, './assets/a.css', './icon.svg']);
  await sw.instalar(); await sw.ativar();
  return { ...n, sw };
}

describe('service worker (funciona sem internet)', () => {
  it('sem internet: abre a página e os arquivos guardados', async () => {
    const { rede, sw } = await app();
    rede.atual = FORA;
    expect((await sw.pedir({ url: './', mode: 'navigate' }))!.corpo).toBe(pagina('v1.js'));
    expect((await sw.pedir({ url: './assets/v1.js', destination: 'script' }))!.corpo).toBe('arquivo v1.js');
  });
  it('com internet: a página vem da rede (versão nova)', async () => {
    const { rede, sw } = await app();
    rede.atual = site('v2.js');
    expect((await sw.pedir({ url: './', mode: 'navigate' }))!.corpo).toBe(pagina('v2.js'));
  });
  it('sinal fraco (a internet não responde): em 3 segundos abre a página guardada, em vez de ficar em branco', async () => {
    const { rede, sw } = await app();
    vi.useFakeTimers();
    try {
      rede.atual = () => new Promise(() => {});
      let r: Resp | undefined;
      const p = sw.pedir({ url: './', mode: 'navigate' })!.then((x) => { r = x; });
      await vi.advanceTimersByTimeAsync(2900);
      expect(r).toBeUndefined();
      await vi.advanceTimersByTimeAsync(200);
      await p;
      expect(r!.corpo).toBe(pagina('v1.js'));
    } finally { vi.useRealTimers(); }
  });
  it('site fora do ar (erro 503): abre a página guardada', async () => {
    const { rede, sw } = await app();
    rede.atual = async () => resp('Unicorn!', 503);
    expect((await sw.pedir({ url: './', mode: 'navigate' }))!.corpo).toBe(pagina('v1.js'));
  });
  it('os arquivos são guardados direto da internet, sem a cópia velha do navegador', async () => {
    const n = navegador();
    const modos: (string | undefined)[] = [];
    n.rede.atual = async (u, o) => { modos.push(o?.cache); return site('v1.js')(u); };
    await n.versao('v1', ['./', './assets/v1.js', './assets/a.css']).instalar();
    expect(modos).toEqual(['reload', 'reload', 'reload']);
  });
  it('página de uma versão com arquivos de outra (site sendo trocado): não instala e fica a de antes', async () => {
    const { rede, caches, versao } = await app('v1.js');
    rede.atual = site('v1.js'); // a página ainda é a velha…
    const nova = versao('v2', ['./', './assets/v2.js', './assets/a.css']); // …mas os arquivos já são os novos
    await expect(nova.instalar()).rejects.toThrow('versões diferentes');
    expect(await caches.keys()).toEqual(['boiforte-v1']);
  });
  it('versão nova: apaga as velhas, mas deixa a anterior (o app aberto ainda usa) e as fotos do satélite', async () => {
    const { rede, caches, versao, sw } = await app('v1.js');
    await (await caches.open('boiforte-satelite')).put('https://boiforte.local/foto.png', resp('foto'));
    await (await caches.open('site-x')).put('./', resp('página de vendas'));
    for (const v of ['v2', 'v3']) {
      rede.atual = site(`${v}.js`);
      const novo = versao(v, ['./', `./assets/${v}.js`, './assets/a.css']);
      await novo.instalar(); await novo.ativar();
      if (v === 'v2') {
        rede.atual = FORA; // o arquivo da versão 1 saiu do site: quem está com ela aberta ainda acha
        expect((await novo.pedir({ url: './assets/v1.js' }))!.corpo).toBe('arquivo v1.js');
        expect((await novo.pedir({ url: './', mode: 'navigate' }))!.corpo).toBe(pagina('v2.js')); // e a página é a nova
      }
    }
    expect((await caches.keys()).sort()).toEqual(['boiforte-satelite', 'boiforte-v2', 'boiforte-v3', 'site-x']);
    expect(sw).toBeTruthy();
  });
  it('guarda o arquivo que veio certo e não guarda resposta de erro (404/500)', async () => {
    const { rede, caches, sw } = await app();
    rede.atual = async () => resp('capa');
    expect((await sw.pedir({ url: './suporte/pesar.jpg', destination: 'image' }))!.corpo).toBe('capa');
    await Promise.resolve(); await Promise.resolve();
    expect((await caches.match('./suporte/pesar.jpg'))!.corpo).toBe('capa');
    for (const status of [404, 500, 503]) {
      rede.atual = async () => resp('', status);
      expect((await sw.pedir({ url: `./suporte/x${status}.jpg`, destination: 'image' }))!.status).toBe(status);
      await Promise.resolve(); await Promise.resolve();
      expect(await caches.match(`./suporte/x${status}.jpg`)).toBeUndefined();
    }
  });
  it('vídeo de ajuda (Suporte) não passa pelo cache: vai direto à internet, em pedaços', async () => {
    const { sw } = await app();
    expect(sw.pedir({ url: './suporte/pesar.mp4', destination: 'video' })).toBeUndefined();
    expect(sw.pedir({ url: './suporte/pesar.mp4', headers: { range: 'bytes=0-' } })).toBeUndefined();
    expect(sw.pedir({ url: './suporte/lote.mp4' })).toBeUndefined();
  });
  it('não mexe em pedido para outro endereço (nuvem, mapa)', async () => {
    const { sw } = await app();
    expect(sw.pedir({ url: 'https://projeto.supabase.co/rest/v1/rpc/x' })).toBeUndefined();
  });
});

describe('regra de segurança da página publicada (CSP)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  it('só conversa com o servidor deste projeto', () => {
    const csp = /connect-src ([^;]+);/.exec(travarServidor(html, 'https://projeto.supabase.co/'))![1];
    expect(csp).toBe("'self' https://projeto.supabase.co");
  });
  it('sem nuvem no build, só com o próprio site', () => {
    expect(/connect-src ([^;]+);/.exec(travarServidor(html, undefined))![1]).toBe("'self'");
  });
  it('se a regra do index.html mudar, o build avisa em vez de publicar aberto', () => {
    expect(() => travarServidor(html.replace('https://*.supabase.co', 'https:'), 'https://projeto.supabase.co')).toThrow('connect-src');
  });
});
