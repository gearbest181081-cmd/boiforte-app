// Pedidos do Luiz (2026-12-02): preço dos insumos e mão de obra na Nova Fórmula; tratos em aberto marcados de uma vez.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  BoiForteDB, usarBanco, db, criarLote, garantirIngredientesPadrao, saldoIngrediente, registrarFornecimento, registrarFornecimentos,
  desfazerFornecimentos, salvarFormulaComPrecos, registrarBatida, comprarInsumo, registrarSaida,
} from './db';
import { mudarFase } from './fases';
import { calcularFormula, custoKgDaFormula, maoDeObraKg } from './nutricao';
import { abertosDoLote, diasEmAberto, fornecimentoDaConta } from './hooks';
import { listarLixeira, restaurar } from './lixeira';

let n = 0;
beforeEach(async () => { usarBanco(new BoiForteDB('tab-' + n++)); });

async function montar(modo: 'direto' | 'batida', maoDeObraTon?: number) {
  await garantirIngredientesPadrao();
  const ings = await db.ingredientes.toArray();
  const id = (p: string) => ings.find((i) => i.nome.startsWith(p))!.id!;
  const milho = id('Milho'), soja = id('Farelo de soja');
  await db.ingredientes.update(milho, { preco: 1 });
  await db.ingredientes.update(soja, { preco: 2 });
  const formulaId = await db.formulas.add({ nome: 'RIP', tipo: 'rip', fase: 'rip', unidade: 'kg', modo, consumoPctPV: 0.01, itens: [{ ingredienteId: milho, qtd: 500 }, { ingredienteId: soja, qtd: 500 }], maoDeObraTon, criadoEm: 0 });
  const pid = await db.propriedades.add({ nome: 'F', criadoEm: 0 });
  const lote = (nome: string, cab: number) => criarLote({ propriedadeId: pid, nome, fase: 'rip', sexo: 'macho', controle: 'lote', qtdCabecas: cab, dataEntrada: '2026-11-25', formulaId }, 300);
  const a = await lote('A', 10), b = await lote('B', 20);
  return { milho, soja, formulaId, a, b };
}
const tudo = async () => Promise.all([db.lotes.toArray(), db.pesagens.toArray(), db.formulas.toArray(), db.ingredientes.toArray(), db.fornecimentos.toArray()]);

describe('mão de obra de bater na fórmula', () => {
  it('R$ por tonelada vira R$ por kg e entra no custo da ração', () => {
    expect(maoDeObraKg(150)).toBe(0.15);
    expect(maoDeObraKg(undefined)).toBe(0);
    expect(maoDeObraKg(-5)).toBe(0);
    const r = { custoKg: 1.5 };
    expect(custoKgDaFormula({ modo: 'direto', maoDeObraTon: 150 }, r)).toBeCloseTo(1.65, 9);
    expect(custoKgDaFormula({ modo: 'batida', maoDeObraTon: 150 }, r)).toBeCloseTo(1.65, 9); // batida sem estoque ainda
    expect(custoKgDaFormula({ modo: 'batida', maoDeObraTon: 150, custoEstoque: 1.7 }, r)).toBe(1.7); // estoque já tem a mão de obra
  });

  it('trato de fórmula misturada no cocho cobra os insumos + a mão de obra', async () => {
    const { a } = await montar('direto', 200);
    const fid = await registrarFornecimento({ loteId: a, data: '2026-12-01', kgFornecido: 100, kgPrevisto: 100, cabecas: 10, pesoRef: 300 });
    // 100 kg × (0,5×1 + 0,5×2) = 150 + 100 kg × 0,20 = 20
    expect((await db.fornecimentos.get(fid))!.custo).toBe(170);
  });
});

describe('preço dos insumos na Nova Fórmula', () => {
  it('salva a fórmula e o preço novo dos insumos juntos; a conta do kg usa o preço novo', async () => {
    const { milho, soja } = await montar('direto');
    const dados = { nome: 'Nova', tipo: 'rip' as const, fase: 'rip' as const, unidade: 'kg' as const, modo: 'batida' as const, consumoPctPV: 0.007, itens: [{ ingredienteId: milho, qtd: 600 }, { ingredienteId: soja, qtd: 400 }], maoDeObraTon: 100 };
    const id = await salvarFormulaComPrecos(null, dados, [{ ingredienteId: milho, preco: 1.35 }]);
    expect((await db.ingredientes.get(milho))!.preco).toBe(1.35);
    expect((await db.ingredientes.get(soja))!.preco).toBe(2);
    const f = (await db.formulas.get(id))!;
    expect(f.maoDeObraTon).toBe(100);
    const r = calcularFormula(f.itens, await db.ingredientes.toArray());
    expect(r.custoKg).toBeCloseTo(0.6 * 1.35 + 0.4 * 2, 9);
    expect(custoKgDaFormula(f, r)).toBeCloseTo(0.6 * 1.35 + 0.4 * 2 + 0.1, 9);
    // a batida já vem com o preço novo
    await comprarInsumo(milho, '2026-12-01', 600, 810); await comprarInsumo(soja, '2026-12-01', 400, 800);
    await registrarBatida(id, '2026-12-01', 1000, 100);
    expect((await db.formulas.get(id))!.custoEstoque).toBeCloseTo(0.6 * 1.35 + 0.4 * 2 + 0.1, 4);
  });

  it('editar tira a mão de obra quando ficar em branco; preço inválido não grava nada', async () => {
    const { milho, formulaId } = await montar('direto', 150);
    const f = (await db.formulas.get(formulaId))!;
    await salvarFormulaComPrecos(formulaId, { nome: f.nome, tipo: f.tipo, fase: f.fase, unidade: f.unidade, modo: f.modo, consumoPctPV: f.consumoPctPV, itens: f.itens });
    expect((await db.formulas.get(formulaId))!.maoDeObraTon).toBeUndefined();
    await expect(salvarFormulaComPrecos(formulaId, { ...f, nome: 'Outro' }, [{ ingredienteId: milho, preco: -1 }])).rejects.toThrow('Preço');
    expect((await db.formulas.get(formulaId))!.nome).toBe('RIP');
    expect((await db.ingredientes.get(milho))!.preco).toBe(1);
  });
});

describe('tratos em aberto', () => {
  it('lista os dias com trato em aberto, do mais novo para o mais antigo, com a conta do app', async () => {
    const { a, b } = await montar('direto');
    await registrarFornecimento({ loteId: a, data: '2026-11-30', kgFornecido: 30, kgPrevisto: 30, cabecas: 10, pesoRef: 300 });
    await registrarFornecimento({ loteId: b, data: '2026-11-30', kgFornecido: 60, kgPrevisto: 60, cabecas: 20, pesoRef: 300 });
    const [lotes, pes, fs, ings, forn] = await tudo();
    const dias = diasEmAberto(lotes, pes, fs, ings, forn, '2026-12-02', 7);
    // entrou em 25/11: 25 a 29/11 e 01 e 02/12 em aberto; 30/11 todo marcado
    expect(dias.map((d) => d.data)).toEqual(['2026-12-02', '2026-12-01', '2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26']);
    const d = dias[0];
    expect(d.abertos.map((l) => l.lote.nome)).toEqual(['A', 'B']);
    expect(d.comDieta).toBe(2);
    expect(d.kg).toBeCloseTo(300 * 0.01 * 30, 6); // 300 kg × 1% × 30 cabeças
    // só olha até a entrada do lote
    expect(diasEmAberto(lotes, pes, fs, ings, forn, '2026-12-02', 30).at(-1)!.data).toBe('2026-11-25');
  });

  it('marca todos de uma vez, pula o que já estava marcado, e o Desfazer volta tudo (pela lixeira também)', async () => {
    const { a, b, milho } = await montar('direto');
    await registrarFornecimento({ loteId: a, data: '2026-12-01', kgFornecido: 30, kgPrevisto: 30, cabecas: 10, pesoRef: 300 });
    const [lotes, pes, fs, ings] = await tudo();
    const dias = diasEmAberto(lotes, pes, fs, ings, [], '2026-12-02', 2); // lista montada antes do trato do A
    const lista = dias.flatMap((d) => d.abertos.map((l) => fornecimentoDaConta(l, d.data)));
    expect(lista).toHaveLength(4);
    const r = await registrarFornecimentos(lista);
    expect(r.marcados).toHaveLength(3);
    expect(r.pulados).toBe(1);
    expect(await db.fornecimentos.count()).toBe(4);
    expect(await saldoIngrediente(milho)).toBeCloseTo(-(30 + 30 + 60 + 60) / 2, 6);
    const [l2, p2, f2, i2, fo2] = await tudo();
    expect(diasEmAberto(l2, p2, f2, i2, fo2, '2026-12-02', 2)).toEqual([]);

    const pacote = await desfazerFornecimentos(r.marcados);
    expect(await db.fornecimentos.count()).toBe(1);
    expect(await saldoIngrediente(milho)).toBeCloseTo(-15, 6);
    expect((await listarLixeira()).length).toBeGreaterThan(0);
    await restaurar(pacote!);
    expect(await db.fornecimentos.count()).toBe(4);
    expect(b).toBeGreaterThan(0);
  });

  it('grava e baixa o kg confirmado pela pessoa, não o previsto pela conta (pedido do Luiz, 2026-12-04)', async () => {
    const { milho, soja } = await montar('direto', 100);
    const [lotes, pes, fs, ings] = await tudo();
    const [d] = diasEmAberto(lotes, pes, fs, ings, [], '2026-12-02', 1);
    const [la, lb] = d.abertos; // A: conta dá 30 kg; B: 60 kg
    expect(la.kgTotal).toBeCloseTo(30, 6);
    const lista = [fornecimentoDaConta(la, d.data, 25), fornecimentoDaConta(lb, d.data, 72.5)];
    expect(lista[0]).toMatchObject({ kgFornecido: 25, kgPrevisto: 30 });
    await registrarFornecimentos(lista);
    const forn = await db.fornecimentos.orderBy('loteId').toArray();
    expect(forn.map((f) => f.kgFornecido)).toEqual([25, 72.5]);
    expect(forn.map((f) => f.kgPrevisto)).toEqual([30, 60]);
    // estoque baixa pelo confirmado: metade milho, metade soja
    expect(await saldoIngrediente(milho)).toBeCloseTo(-(25 + 72.5) / 2, 6);
    expect(await saldoIngrediente(soja)).toBeCloseTo(-(25 + 72.5) / 2, 6);
    // custo pelo confirmado: 25 kg × (R$ 1,50 dos insumos + R$ 0,10 de mão de obra)
    expect(forn[0].custo).toBeCloseTo(25 * 1.6, 2);
    // sem kg confirmado, vale a conta do app
    expect(fornecimentoDaConta(la, d.data).kgFornecido).toBe(30);
  });

  it('filtro de um lote só: mostra só os dias, o kg e o custo desse lote (pedido do Luiz, 2026-12-08)', async () => {
    const { a, b } = await montar('direto', 100);
    // A já recebeu em 01/12; B não
    await registrarFornecimento({ loteId: a, data: '2026-12-01', kgFornecido: 30, kgPrevisto: 30, cabecas: 10, pesoRef: 300 });
    const [lotes, pes, fs, ings, forn] = await tudo();
    const todos = diasEmAberto(lotes, pes, fs, ings, forn, '2026-12-02', 3);
    expect(abertosDoLote(todos, null)).toBe(todos); // sem lote escolhido, a lista inteira
    const soA = abertosDoLote(todos, a);
    expect(soA.map((d) => d.data)).toEqual(['2026-12-02', '2026-11-30']); // 01/12 já foi dado ao A
    expect(soA.every((d) => d.abertos.every((l) => l.lote.id === a) && d.comDieta === 1)).toBe(true);
    expect(soA[0].kg).toBeCloseTo(30, 6); // só os 30 kg do A, não os 90 do dia
    expect(soA[0].custo).toBeCloseTo(30 * 1.6, 6);
    const soB = abertosDoLote(todos, b);
    expect(soB.map((d) => d.data)).toEqual(['2026-12-02', '2026-12-01', '2026-11-30']);
    expect(soB[1].kg).toBeCloseTo(60, 6);
    // marcar todos do filtro grava só o lote escolhido
    await registrarFornecimentos(soB.flatMap((d) => d.abertos.map((l) => fornecimentoDaConta(l, d.data))));
    expect(await db.fornecimentos.where('loteId').equals(a).count()).toBe(1);
    expect(await db.fornecimentos.where('loteId').equals(b).count()).toBe(3);
    // lote que não existe: nenhum dia
    expect(abertosDoLote(todos, 9999)).toEqual([]);
  });

  it('dia passado usa a dieta e as cabeças daquele dia, não as de hoje', async () => {
    const { a, milho, formulaId } = await montar('direto');
    const tip = await db.formulas.add({ nome: 'TIP', tipo: 'tip', fase: 'tip', unidade: 'kg', modo: 'direto', consumoPctPV: 0.02, itens: [{ ingredienteId: milho, qtd: 100 }], criadoEm: 0 });
    await mudarFase(a, { data: '2026-12-01', para: 'tip', formulaId: tip, pesoAlvo: 500, gmdMeta: null });
    await registrarSaida(a, { data: '2026-12-02', tipo: 'morte', cabecas: 1 });
    const [lotes, pes, fs, ings] = await tudo();
    const dias = abertosDoLote(diasEmAberto(lotes, pes, fs, ings, [], '2026-12-02', 3, await db.vendas.toArray()), a);
    expect(dias.map((d) => [d.data, d.abertos[0].formula!.nome, d.abertos[0].conta.cabecas])).toEqual([['2026-12-02', 'TIP', 9], ['2026-12-01', 'TIP', 10], ['2026-11-30', 'RIP', 10]]);
    expect(dias[2].kg).toBeCloseTo(30, 6); // 300 kg × 1% × 10, e não os 2% da TIP
    await registrarFornecimento(fornecimentoDaConta(dias[2].abertos[0], '2026-11-30'));
    const f = (await db.fornecimentos.toArray())[0];
    expect([f.formulaId, f.custo]).toEqual([formulaId, 45]); // 30 kg × R$ 1,50 da RIP
  });

  it('se um trato der erro, nenhum é marcado', async () => {
    const { a } = await montar('direto');
    await expect(registrarFornecimentos([
      { loteId: a, data: '2026-12-01', kgFornecido: 30, kgPrevisto: 30, cabecas: 10, pesoRef: 300 },
      { loteId: 9999, data: '2026-12-01', kgFornecido: 30, kgPrevisto: 30, cabecas: 10, pesoRef: 300 },
    ])).rejects.toThrow('Lote não encontrado');
    expect(await db.fornecimentos.count()).toBe(0);
    expect(await db.movimentos.count()).toBe(0);
  });
});
