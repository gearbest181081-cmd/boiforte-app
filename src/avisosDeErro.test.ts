// Erro que nenhuma tela tratou vira aviso para a pessoa (antes sumia e nada aparecia na tela)
// e o service worker não guarda resposta de erro no lugar de um arquivo do app.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { mensagemDeErro } from './components/ui';
import { ErroValidacao } from './validar';

describe('mensagem do erro não tratado', () => {
  it('erro do app (validação ou Error com texto) aparece como está', () => {
    expect(mensagemDeErro(new ErroValidacao('Custo fixo: "valorMensal" fora do limite (0 a 100000000).'))).toBe('Custo fixo: "valorMensal" fora do limite (0 a 100000000).');
    expect(mensagemDeErro(new Error('Informe ao menos um animal com peso.'))).toBe('Informe ao menos um animal com peso.');
  });
  it('erro técnico (navegador, biblioteca, defeito) vira um texto simples', () => {
    const dexie = Object.assign(new Error('Failed to execute \'get\' on \'IDBObjectStore\''), { name: 'DataError' });
    expect(mensagemDeErro(dexie)).toBe('Não deu certo. Tente de novo.');
    expect(mensagemDeErro(new TypeError('x is undefined'))).toBe('Não deu certo. Tente de novo.');
    for (const v of [undefined, null, 'texto solto', 42, {}, new Error('')]) expect(mensagemDeErro(v)).toBe('Não deu certo. Tente de novo.');
  });
});

describe('service worker (funciona sem internet)', () => {
  /** Roda o sw-template.js com um navegador de mentira e devolve o que ficou guardado no cache. */
  async function rodarSw(respostaDaRede: { ok: boolean; status: number }, pedido: { url?: string; destination?: string; headers?: Record<string, string> } = {}) {
    const fonte = readFileSync(new URL('./sw-template.js', import.meta.url), 'utf8').replace('__VERSION__', 't').replace('__FILES__', '["./"]');
    const ouvintes: Record<string, (e: unknown) => void> = {};
    const guardados: string[] = [];
    const cache = { put: async (req: { url: string }) => { guardados.push(req.url); }, addAll: async () => undefined };
    const self = { location: { origin: 'https://app.exemplo' }, addEventListener: (t: string, f: (e: unknown) => void) => { ouvintes[t] = f; }, skipWaiting: () => undefined, clients: { claim: () => undefined } };
    const caches = { open: async () => cache, match: async () => undefined, keys: async () => [], delete: async () => true };
    const fetch = async () => ({ ...respostaDaRede, clone() { return this; } });
    runInNewContext(fonte, { self, caches, fetch, URL, Promise });
    let resposta: Promise<unknown> | undefined;
    const request = { method: 'GET', mode: 'no-cors', url: pedido.url ?? 'https://app.exemplo/assets/index-abc.js', destination: pedido.destination ?? 'script', headers: new Headers(pedido.headers) };
    ouvintes.fetch({ request, respondWith: (p: Promise<unknown>) => { resposta = p; } });
    const r = await resposta;
    await new Promise((ok) => setTimeout(ok, 0));
    return { r, guardados };
  }
  it('guarda o arquivo que veio certo', async () => {
    const { r, guardados } = await rodarSw({ ok: true, status: 200 });
    expect((r as { status: number }).status).toBe(200);
    expect(guardados).toEqual(['https://app.exemplo/assets/index-abc.js']);
  });
  it('não guarda resposta de erro (404/500): ela ficaria no lugar do arquivo até a próxima versão', async () => {
    for (const status of [404, 500, 503]) {
      const { r, guardados } = await rodarSw({ ok: false, status });
      expect((r as { status: number }).status).toBe(status);
      expect(guardados).toEqual([]);
    }
  });
  it('vídeo de ajuda (Suporte) não passa pelo cache: vai direto à internet, em pedaços', async () => {
    const casos = [
      { url: 'https://app.exemplo/suporte/pesar.mp4', destination: 'video' },
      { url: 'https://app.exemplo/suporte/pesar.mp4', destination: '', headers: { range: 'bytes=0-' } },
      { url: 'https://app.exemplo/suporte/lote.mp4', destination: '' },
    ];
    for (const pedido of casos) {
      const { r, guardados } = await rodarSw({ ok: true, status: 206 }, pedido);
      expect(r).toBeUndefined(); // o service worker não respondeu: o navegador busca sozinho
      expect(guardados).toEqual([]);
    }
    // a capa do vídeo (foto pequena) continua guardada para abrir sem internet
    const capa = await rodarSw({ ok: true, status: 200 }, { url: 'https://app.exemplo/suporte/pesar.jpg', destination: 'image' });
    expect(capa.guardados).toEqual(['https://app.exemplo/suporte/pesar.jpg']);
  });
});
