// Exemplo pronto no primeiro acesso (pedido do Luiz, 2026-12-20): a pergunta só aparece para quem está começando,
// e o exemplo fica num banco separado: os dados de verdade não mudam e nada do exemplo vai para a nuvem.
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it, vi } from 'vitest';

/** localStorage/sessionStorage de mentira (o teste roda fora do navegador). */
function armazem(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
  };
}
globalThis.localStorage = armazem();
globalThis.sessionStorage = armazem();

describe('pergunta do primeiro acesso', () => {
  const base = { noExemplo: false, ligado: false, temDados: false, fazendasNaConta: 0 as number | null, jaRespondeu: false };
  it('conta nova, celular vazio: pergunta', async () => {
    const { devePerguntarExemplo } = await import('./exemplo');
    expect(devePerguntarExemplo(base)).toBe(true);
  });
  it('não pergunta: já respondeu, tem dados, está ligado à nuvem, já está no exemplo', async () => {
    const { devePerguntarExemplo } = await import('./exemplo');
    expect(devePerguntarExemplo({ ...base, jaRespondeu: true })).toBe(false);
    expect(devePerguntarExemplo({ ...base, temDados: true })).toBe(false);
    expect(devePerguntarExemplo({ ...base, ligado: true })).toBe(false);
    expect(devePerguntarExemplo({ ...base, noExemplo: true })).toBe(false);
  });
  it('conta que já tem fazenda na nuvem: não pergunta (o app oferece baixar a fazenda)', async () => {
    const { devePerguntarExemplo } = await import('./exemplo');
    expect(devePerguntarExemplo({ ...base, fazendasNaConta: 1 })).toBe(false);
  });
  it('sem internet (não deu para saber das fazendas): não pergunta agora', async () => {
    const { devePerguntarExemplo } = await import('./exemplo');
    expect(devePerguntarExemplo({ ...base, fazendasNaConta: null })).toBe(false);
  });
  it('a resposta fica guardada por conta: outra conta no mesmo celular ainda é perguntada', async () => {
    const { guardarRespostaExemplo, jaRespondeuExemplo } = await import('./exemplo');
    expect(jaRespondeuExemplo('ana')).toBe(false);
    guardarRespostaExemplo('ana');
    guardarRespostaExemplo('ana');
    expect(jaRespondeuExemplo('ana')).toBe(true);
    expect(jaRespondeuExemplo('bia')).toBe(false);
    expect(JSON.parse(localStorage.getItem('boiforte-pergunta-exemplo')!)).toEqual(['ana']);
  });
});

describe('modo exemplo: banco separado', () => {
  // O banco é escolhido quando o app abre: liga o modo exemplo antes de carregar o app de novo.
  type Mods = { db: typeof import('./db'); ex: typeof import('./exemplo'); sinc: typeof import('./nuvem/sinc'); nuvem: typeof import('./nuvem/useNuvem') };
  let m: Mods;
  beforeAll(async () => {
    // dados de verdade já no celular, no banco de sempre
    const { BoiForteDB } = await import('./db');
    const real = new BoiForteDB('boiforte');
    await real.propriedades.add({ nome: 'Fazenda de verdade', criadoEm: 1 });
    real.close();
    localStorage.setItem('boiforte-modo-exemplo', '1');
    vi.resetModules();
    m = { db: await import('./db'), ex: await import('./exemplo'), sinc: await import('./nuvem/sinc'), nuvem: await import('./nuvem/useNuvem') };
  });

  it('o app abre no banco do exemplo, não no de verdade', () => {
    expect(m.db.MODO_EXEMPLO).toBe(true);
    expect(m.db.db.name).toBe(m.db.BANCO_EXEMPLO);
    expect(m.db.BANCO_EXEMPLO).not.toBe('boiforte');
  });

  it('monta o exemplo uma vez só, e os dados de verdade não mudam', async () => {
    expect(await m.ex.prepararExemplo()).toBe(true);
    const nomes = (await m.db.db.propriedades.toArray()).map((p) => p.nome);
    expect(nomes).toEqual(['Fazenda Exemplo']);
    expect(await m.db.db.lotes.count()).toBe(2);
    // na mesma tela, quem pedir de novo espera a mesma montagem
    await m.ex.prepararExemplo();
    expect(await m.db.db.lotes.count()).toBe(2);
    // fechou e abriu o app (página nova): não monta outra vez
    vi.resetModules();
    expect(await (await import('./exemplo')).prepararExemplo()).toBe(false);
    expect(await m.db.db.lotes.count()).toBe(2);
    const real = new m.db.BoiForteDB('boiforte');
    expect((await real.propriedades.toArray()).map((p) => p.nome)).toEqual(['Fazenda de verdade']);
    expect(await real.lotes.count()).toBe(0);
    real.close();
  });

  it('as datas andam com o calendário: a última pesagem do exemplo é sempre de poucos dias atrás', async () => {
    const { diasEntre, hojeISO } = await import('./calc');
    for (const l of await m.db.db.lotes.toArray()) {
      const ultima = (await m.db.db.pesagens.where('loteId').equals(l.id!).toArray()).map((p) => p.data).sort().pop()!;
      expect(diasEntre(ultima, hojeISO())).toBeGreaterThanOrEqual(0);
      expect(diasEntre(ultima, hojeISO())).toBeLessThanOrEqual(6);
      expect(diasEntre(l.dataEntrada, hojeISO())).toBeGreaterThan(50);
    }
  });

  it('no exemplo nada vai para a nuvem: não liga a fazenda nem sincroniza', async () => {
    await expect(m.sinc.ligarFazenda({ id: 'f1', nome: 'Boa Vista', papel: 'dono' }, 'enviar')).rejects.toThrow('Você está no exemplo');
    await expect(m.sinc.ligarFazenda({ id: 'f1', nome: 'Boa Vista', papel: 'dono' }, 'baixar')).rejects.toThrow('Você está no exemplo');
    expect(await m.sinc.fazendaLigada()).toBeUndefined();
    expect(await m.nuvem.sincronizarAgora()).toBeNull();
    // o exemplo continua inteiro (o "baixar" recusado não limpou nada)
    expect(await m.db.db.lotes.count()).toBe(2);
  });

  it('montagem que parou no meio (app fechado): começa de novo, sem dados repetidos', async () => {
    await m.db.db.sincEstado.delete('exemploPronto');
    vi.resetModules();
    const ex = await import('./exemplo');
    const { db } = await import('./db');
    expect(await ex.prepararExemplo()).toBe(true);
    expect(await db.propriedades.count()).toBe(1);
    expect(await db.lotes.count()).toBe(2);
  });
});
