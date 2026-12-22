// Outra conta entrou neste celular: nada de quem usava antes pode aparecer (conversa do Consultor, WhatsApp, nome...).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { FICAM_NO_APARELHO, limparRastros, RASTROS_DA_CONTA, RASTROS_DA_FAZENDA } from './rastros';
import { marcarDono, nomeParaMostrar } from './sessao';

const m = new Map<string, string>();
const apagados: string[] = [];
beforeEach(() => {
  m.clear(); apagados.length = 0;
  globalThis.localStorage = {
    get length() { return m.size; }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k); }, setItem: (k: string, v: string) => { m.set(k, v); },
  };
  (globalThis as { caches?: unknown }).caches = { delete: async (n: string) => { apagados.push(n); return true; } };
});

const ana = { id: 'ana', email: 'ana@exemplo.com' }, bia = { id: 'bia', email: 'bia@exemplo.com' };
const usoDaAna = () => {
  marcarDono(ana);
  for (const k of RASTROS_DA_CONTA) m.set(k, `da ana: ${k}`);
  m.set('boiforte-termos-aceitos', '[{"usuario":"ana"}]');
  m.set('boiforte-mic-usos', '3');
};

describe('troca de conta no mesmo celular', () => {
  it('a conta nova não vê a conversa do Consultor, o WhatsApp, o nome nem as fotos do satélite de quem usava antes', async () => {
    usoDaAna();
    marcarDono(bia);
    await Promise.resolve();
    for (const k of RASTROS_DA_CONTA) expect(m.get(k), k).toBeUndefined();
    expect(apagados).toEqual(['boiforte-satelite']);
    expect(nomeParaMostrar(bia)).toBe('bia');
    // o que é do aparelho ou já é guardado por conta fica
    expect(m.get('boiforte-mic-usos')).toBe('3');
    expect(m.get('boiforte-termos-aceitos')).toContain('ana');
    expect(JSON.parse(m.get('boiforte-conta-do-celular')!).id).toBe('bia');
  });
  it('a mesma conta (ou só o e-mail mudou) não perde nada', () => {
    usoDaAna();
    marcarDono({ id: 'ana', email: 'ana.nova@exemplo.com' });
    for (const k of RASTROS_DA_CONTA) expect(m.get(k), k).toBeTruthy();
    expect(apagados).toEqual([]);
  });
  it('apagou a conta: some tudo o que era dela', async () => {
    usoDaAna();
    marcarDono(null);
    await Promise.resolve();
    for (const k of RASTROS_DA_CONTA) expect(m.get(k), k).toBeUndefined();
    expect(m.has('boiforte-conta-do-celular')).toBe(false);
  });
  it('"Apagar todos os dados": sai o que é da fazenda, a conta continua', async () => {
    usoDaAna();
    await limparRastros(RASTROS_DA_FAZENDA);
    expect(m.has('boiforte-consultor')).toBe(false);
    expect(m.has('boiforte-whats-dono')).toBe(false);
    expect(m.get('boiforte-meu-nome')).toBeTruthy();
  });
});

describe('toda chave do app está classificada', () => {
  const src = fileURLToPath(new URL('..', import.meta.url));
  const arquivos = (d: string): string[] => readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? arquivos(p) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
  it('chave nova do localStorage precisa dizer se é da pessoa ou do aparelho', () => {
    // nomes que não são chave do localStorage: bancos do celular, cache do satélite e bibliotecas
    const outros = new Set(['boiforte-exemplo', 'boiforte-satelite', 'boiforte-sw', 'boiforte-app']);
    const conhecidas = new Set<string>([...RASTROS_DA_CONTA, ...FICAM_NO_APARELHO, ...outros]);
    const achadas = new Set(arquivos(src).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/['"](boiforte-[a-z-]+)['"]/g)].map((x) => x[1])));
    expect([...achadas].filter((k) => !conhecidas.has(k))).toEqual([]);
  });
});
