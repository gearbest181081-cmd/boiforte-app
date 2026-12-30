// Separar por fazenda (pedido do Luiz, 2026-12-30): gastos gerais, Cria, vacinas e o dinheiro de cada fazenda.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BoiForteDB, criarLote, db, excluirPropriedade, usarBanco, type Animal, type Desmama, type Grupo } from './db';
import { ratear, recorteDaFazenda, type LoteFin } from './financeiro';
import { analisarLotes, carregarTudo, custoCriaPeriodo, dinheiroDaFazenda, lotesCria } from './hooks';
import { drePeriodo, fluxoCaixa } from './financeiro';
import { criaDaFazenda, desmamasDaFazenda, sanidadeDaFazenda } from './fazendas';
import { salvarAnimalCria, salvarGrupo } from './criaDb';
import { ativoCria } from './cria';
import { listarLixeira, restaurar } from './lixeira';

const lote = (id: number, propriedadeId: number, cab: number): LoteFin => ({ id, nome: 'L' + id, dataEntrada: '2026-01-01', qtdCabecas: cab, propriedadeId });
const desp = (valor: number, propriedadeId?: number) => ({ data: '2026-10-10', tipo: 'despesa' as const, categoria: 'outros' as const, valor, propriedadeId });

describe('rateio por fazenda', () => {
  const lotes = [lote(1, 1, 30), lote(2, 1, 10), lote(3, 2, 60)];
  it('gasto de uma fazenda só divide entre os lotes dela', () => {
    const r = ratear(lotes, [], [desp(400, 1)], [], '2026-10-31');
    expect([r.get(1), r.get(2), r.get(3)].map((v) => Math.round(v!))).toEqual([300, 100, 0]);
  });
  it('gasto antigo, sem fazenda, continua dividido entre todos', () => {
    const r = ratear(lotes, [], [desp(1000)], [], '2026-10-31');
    expect([r.get(1), r.get(2), r.get(3)].map((v) => Math.round(v!))).toEqual([300, 100, 600]);
  });
  it('custo fixo de uma fazenda também', () => {
    const r = ratear(lotes, [], [], [{ nome: 'x', valorMensal: 365 / 12, desde: '2026-10-01', propriedadeId: 2 }], '2026-10-10');
    expect(r.get(3)).toBeCloseTo(10); expect(r.get(1)).toBe(0);
  });
  it('recorte: a soma das fazendas dá o total', () => {
    const base = { lotes, grupos: [], saidas: [], lancamentos: [desp(1000), desp(50, 2), { ...desp(70), loteId: 1 }], fixos: [{ nome: 'f', valorMensal: 300, desde: '2026-08-15' }], folha: [], ate: '2026-10-20' };
    const total = (l: { valor: number }[]) => l.reduce((s, x) => s + x.valor, 0);
    const a = recorteDaFazenda({ ...base, fazenda: 1 }), b = recorteDaFazenda({ ...base, fazenda: 2 });
    expect(total(a.lancamentos)).toBeCloseTo(470); expect(total(b.lancamentos)).toBeCloseTo(650);
    const dre = (f: typeof base.fixos) => drePeriodo('2026-08-01', '2026-10-20', [], [], [], f).totalDespesas;
    expect(dre(a.fixos) + dre(b.fixos)).toBeCloseTo(dre(base.fixos));
    const caixa = (f: typeof base.fixos) => fluxoCaixa('2026-08-01', '2026-10-20', [], [], [], f).map((m) => m.saidas);
    expect(caixa(a.fixos).map((v, i) => v + caixa(b.fixos)[i])).toEqual(caixa(base.fixos).map((v) => expect.closeTo(v)));
  });
});

describe('no banco', () => {
  let n = 0;
  beforeEach(() => usarBanco(new BoiForteDB('fazendas' + ++n)));
  afterEach(() => db.close());
  async function duasFazendas() {
    const a = await db.propriedades.add({ nome: 'A', criadoEm: 0 }), b = await db.propriedades.add({ nome: 'B', criadoEm: 0 });
    const novo = (propriedadeId: number, nome: string, qtdCabecas: number) => criarLote({ propriedadeId, nome, fase: 'rip', sexo: 'macho', controle: 'lote', qtdCabecas, dataEntrada: '2026-01-01' });
    const la = await novo(a, 'LA', 10), lb = await novo(b, 'LB', 20);
    const ga = await salvarGrupo({ propriedadeId: a, nome: 'GA', tipo: 'matrizes' }), gb = await salvarGrupo({ propriedadeId: b, nome: 'GB', tipo: 'matrizes' });
    const vaca = (grupoId: number, brinco: string) => salvarAnimalCria({ grupoId, brinco, categoria: 'matriz', sexo: 'femea', ativo: true, entrada: '2026-01-01' });
    const va = await vaca(ga, 'a1'), vb = await vaca(gb, 'b1'); await vaca(gb, 'b2');
    return { a, b, la, lb, ga, gb, va, vb };
  }

  it('custos da Cria e dos lotes de cada fazenda; sem fazenda nada muda', async () => {
    const f = await duasFazendas();
    await db.lancamentos.add({ data: '2026-10-05', tipo: 'despesa', categoria: 'outros', valor: 330, propriedadeId: null, criadoEm: 0 });
    await db.lancamentos.add({ data: '2026-10-05', tipo: 'despesa', categoria: 'outros', valor: 110, propriedadeId: f.a, criadoEm: 0 });
    const t = await carregarTudo();
    expect(lotesCria(t).map((c) => [c.propriedadeId, c.qtdCabecas])).toEqual([[f.a, 1], [f.b, 2]]);
    const an = analisarLotes(t, '2026-10-31');
    expect(an.find((x) => x.info.lote.id === f.la)!.dre.custos.fixos).toBeCloseTo(100 + 100); // 10/33 de 330 + 10/11 de 110
    expect(an.find((x) => x.info.lote.id === f.lb)!.dre.custos.fixos).toBeCloseTo(200);
    const cria = (faz: number | null) => custoCriaPeriodo(t, '2026-10-01', '2026-10-31', faz).total;
    expect(cria(f.a)).toBeCloseTo(10 + 10); expect(cria(f.b)).toBeCloseTo(20); expect(cria(null)).toBeCloseTo(40);
    const soma = (faz: number | null) => dinheiroDaFazenda(t, faz, '2026-10-31').lancamentos.reduce((s, l) => s + l.valor, 0);
    expect(soma(f.a)).toBeCloseTo(110 + 110); expect(soma(f.a) + soma(f.b)).toBeCloseTo(soma(null));
  });

  it('Cria e vacinas de uma fazenda', async () => {
    const f = await duasFazendas();
    const d = criaDaFazenda({ animais: await db.animais.toArray(), grupos: await db.grupos.toArray() }, f.b);
    expect(d.grupos.map((g) => g.nome)).toEqual(['GB']);
    expect(d.animais.filter(ativoCria).map((x) => x.brinco)).toEqual(['b1', 'b2']);
    expect(d.animais).toHaveLength(3); // o das outras continua para a história da mãe
    const dados = { lotes: await db.lotes.toArray(), grupos: await db.grupos.toArray(), animais: await db.animais.toArray() };
    const ev = [{ loteId: f.la }, { loteId: f.lb }, { grupoId: f.gb }, { animalId: f.va }, { animalId: f.vb }];
    expect(sanidadeDaFazenda(ev, dados, f.a)).toEqual([ev[0], ev[3]]);
    expect(sanidadeDaFazenda(ev, dados, null)).toBe(ev);
  });

  it('desmama com bezerros de duas fazendas: cada uma conta os seus', () => {
    const it1 = { animalId: 1, grupoId: 1 }, it2 = { animalId: 2, grupoId: 2 };
    const ds = [{ id: 9, grupoId: null, itens: [it1, it2] }] as unknown as Desmama[];
    const gs = [{ id: 1, propriedadeId: 1 }, { id: 2, propriedadeId: 2 }] as Grupo[];
    expect(desmamasDaFazenda(ds, gs, 2)[0].itens).toEqual([it2]);
    expect(desmamasDaFazenda(ds, gs, 3)).toEqual([]);
  });

  it('apagar a fazenda leva os gastos só dela para a lixeira, e restaurar devolve', async () => {
    const f = await duasFazendas();
    await db.custosFixos.add({ nome: 'Dela', valorMensal: 1, desde: '2026-01-01', propriedadeId: f.a, criadoEm: 0 });
    await db.custosFixos.add({ nome: 'De todas', valorMensal: 1, desde: '2026-01-01', criadoEm: 0 });
    await db.funcionarios.add({ nome: 'Zé', funcao: 'Vaqueiro', salario: 1, admissao: '2026-01-01', propriedadeId: f.a, criadoEm: 0 });
    await excluirPropriedade(f.a);
    expect((await db.custosFixos.toArray()).map((x) => x.nome)).toEqual(['De todas']);
    expect(await db.funcionarios.count()).toBe(0);
    await restaurar((await listarLixeira())[0].pacote);
    const de = (await db.propriedades.toArray()).find((p) => p.nome === 'A')!.id;
    expect((await db.custosFixos.toArray()).find((x) => x.nome === 'Dela')?.propriedadeId).toBe(de);
    expect((await db.funcionarios.toArray())[0].propriedadeId).toBe(de);
    expect((await db.animais.toArray()).filter((x: Animal) => x.brinco === 'a1')).toHaveLength(1);
  });
});
