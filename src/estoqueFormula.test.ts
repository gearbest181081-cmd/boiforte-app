import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  BoiForteDB, usarBanco, db, criarLote, garantirIngredientesPadrao, comprarInsumo, saldoIngrediente, saldoMistura,
  entradaPelaFormula, desfazerBatida, registrarBatida, registrarFornecimento,
} from './db';
import { NUCLEO_EXEMPLO } from './ingredientesExemplo';
import { custoMedioEstoque } from './estoque';
import { listarLixeira, restaurar } from './lixeira';

let n = 0;
beforeEach(async () => { usarBanco(new BoiForteDB('tef-' + n++)); });

async function montar(modo: 'direto' | 'batida') {
  await garantirIngredientesPadrao();
  const nucleo = await db.ingredientes.add({ ...NUCLEO_EXEMPLO, ativo: true, diasAlerta: 7, criadoEm: 0 }); // núcleo não vem pronto: o produtor cadastra o seu
  const ings = await db.ingredientes.toArray();
  const id = (p: string) => ings.find((i) => i.nome.startsWith(p))!.id!;
  const milho = id('Milho'), soja = id('Farelo de soja');
  const formulaId = await db.formulas.add({ nome: 'RIP', tipo: 'rip', unidade: 'kg', modo, consumoPctPV: 0.007, itens: [{ ingredienteId: milho, qtd: 575 }, { ingredienteId: soja, qtd: 275 }, { ingredienteId: nucleo, qtd: 150 }], criadoEm: 0 });
  const pid = await db.propriedades.add({ nome: 'F', criadoEm: 0 });
  const loteId = await criarLote({ propriedadeId: pid, nome: 'Fêmeas', fase: 'rip', sexo: 'femea', controle: 'lote', qtdCabecas: 40, dataEntrada: '2026-10-01', formulaId }, 250);
  return { milho, soja, nucleo, formulaId, loteId };
}

describe('entrada pela fórmula', () => {
  it('compra os insumos com o preço pago, tira para a ração e põe a ração no estoque', async () => {
    const { milho, soja, nucleo, formulaId, loteId } = await montar('direto');
    const res = await entradaPelaFormula(formulaId, '2026-12-01', 1000, [
      { ingredienteId: milho, comprado: true, precoKg: 1.2 },
      { ingredienteId: soja, comprado: true, precoKg: 2.5 },
      { ingredienteId: nucleo, comprado: true, precoKg: 4 },
    ]);
    // insumos: entrou e saiu a mesma coisa
    expect(await saldoIngrediente(milho)).toBeCloseTo(0, 6);
    expect(await saldoIngrediente(soja)).toBeCloseTo(0, 6);
    // o preço de cada insumo virou o que foi pago
    expect((await db.ingredientes.get(milho))!.preco).toBe(1.2);
    expect((await db.ingredientes.get(nucleo))!.preco).toBe(4);
    // a ração entrou com o custo certo: 575×1,2 + 275×2,5 + 150×4 = 1977,50
    expect(await saldoMistura(formulaId)).toBe(1000);
    expect(res.custoTotal).toBeCloseTo(1977.5, 6);
    const f = (await db.formulas.get(formulaId))!;
    expect(f.custoEstoque).toBeCloseTo(1.9775, 4);
    // era "direto no cocho": vira ração pronta, e o trato tira da ração (não dos insumos de novo)
    expect(res.virouBatida).toBe(true);
    expect(f.modo).toBe('batida');
    await registrarFornecimento({ loteId, data: '2026-12-02', kgFornecido: 70, kgPrevisto: 70, cabecas: 40, pesoRef: 250 });
    expect(await saldoMistura(formulaId)).toBe(930);
    expect(await saldoIngrediente(milho)).toBeCloseTo(0, 6);
    expect((await db.fornecimentos.toArray())[0].custo).toBeCloseTo(70 * 1.9775, 2);
  });

  it('insumo que já estava no depósito sai do estoque pelo preço do cadastro, sem compra', async () => {
    const { milho, soja, nucleo, formulaId } = await montar('batida');
    await comprarInsumo(nucleo, '2026-11-01', 300, 1050); // R$ 3,50/kg
    await entradaPelaFormula(formulaId, '2026-12-01', 1000, [
      { ingredienteId: milho, comprado: true, precoKg: 1 },
      { ingredienteId: soja, comprado: true, precoKg: 2 },
      { ingredienteId: nucleo, comprado: false },
    ]);
    expect(await saldoIngrediente(nucleo)).toBeCloseTo(150, 6);
    expect((await db.ingredientes.get(nucleo))!.preco).toBe(3.5);
    expect(await db.movimentos.where('ingredienteId').equals(nucleo).filter((m) => m.origem === 'compra').count()).toBe(1);
    // 575×1 + 275×2 + 150×3,5 = 1650
    expect((await db.formulas.get(formulaId))!.custoEstoque).toBeCloseTo(1.65, 4);
  });

  it('o R$/kg da ração é o preço médio com o que já tinha', async () => {
    const { milho, soja, nucleo, formulaId } = await montar('batida');
    const precos = (m: number) => [{ ingredienteId: milho, comprado: true, precoKg: m }, { ingredienteId: soja, comprado: true, precoKg: m }, { ingredienteId: nucleo, comprado: true, precoKg: m }];
    await entradaPelaFormula(formulaId, '2026-12-01', 1000, precos(1));
    await entradaPelaFormula(formulaId, '2026-12-02', 1000, precos(2));
    expect((await db.formulas.get(formulaId))!.custoEstoque).toBeCloseTo(1.5, 6);
  });

  it('recusa preço faltando e kg zerado', async () => {
    const { milho, soja, nucleo, formulaId } = await montar('batida');
    await expect(entradaPelaFormula(formulaId, '2026-12-01', 0, [])).rejects.toThrow('kg');
    await expect(entradaPelaFormula(formulaId, '2026-12-01', 100, [
      { ingredienteId: milho, comprado: true, precoKg: null }, { ingredienteId: soja, comprado: false }, { ingredienteId: nucleo, comprado: false },
    ])).rejects.toThrow('preço');
    expect(await db.movimentos.count()).toBe(0); // nada ficou pela metade
  });

  it('desfazer tira a compra junto e refaz o R$/kg da ração; restaurar volta tudo', async () => {
    const { milho, soja, nucleo, formulaId } = await montar('batida');
    const precos = (m: number) => [{ ingredienteId: milho, comprado: true, precoKg: m }, { ingredienteId: soja, comprado: true, precoKg: m }, { ingredienteId: nucleo, comprado: true, precoKg: m }];
    await entradaPelaFormula(formulaId, '2026-12-01', 1000, precos(1));
    const { batidaId } = await entradaPelaFormula(formulaId, '2026-12-02', 1000, precos(3));
    expect((await db.formulas.get(formulaId))!.custoEstoque).toBeCloseTo(2, 6);
    await desfazerBatida(batidaId);
    expect(await saldoMistura(formulaId)).toBe(1000);
    expect(await saldoIngrediente(milho)).toBeCloseTo(0, 6);
    expect(await db.movimentos.filter((m) => m.origem === 'compra').count()).toBe(3); // só as da primeira entrada
    expect((await db.formulas.get(formulaId))!.custoEstoque).toBeCloseTo(1, 6);
    const [pacote] = await listarLixeira();
    await restaurar(pacote.pacote);
    expect(await saldoMistura(formulaId)).toBe(2000);
    expect(await db.movimentos.filter((m) => m.origem === 'compra').count()).toBe(6);
    expect((await db.formulas.get(formulaId))!.custoEstoque).toBeCloseTo(2, 6);
  });

  it('desfazer uma batida comum não mexe nas compras', async () => {
    const { milho, formulaId } = await montar('batida');
    await comprarInsumo(milho, '2026-11-01', 1000, 1200);
    const b = await registrarBatida(formulaId, '2026-11-05', 100);
    await desfazerBatida(b);
    expect(await saldoIngrediente(milho)).toBe(1000);
    expect((await db.formulas.get(formulaId))!.custoEstoque).toBeUndefined();
  });
});

describe('custo médio do estoque', () => {
  it('refaz o preço médio pelas entradas, na ordem', () => {
    expect(custoMedioEstoque([])).toBeNull();
    expect(custoMedioEstoque([
      { data: '2026-11-01', tipo: 'entrada', kg: 100, valor: 100 },
      { data: '2026-11-02', tipo: 'saida', kg: 50 },
      { data: '2026-11-03', tipo: 'entrada', kg: 50, valor: 100 },
    ])).toBeCloseTo(1.5, 6);
    // estoque zerado antes da nova entrada: vale só o preço novo
    expect(custoMedioEstoque([
      { data: '2026-11-01', tipo: 'entrada', kg: 100, valor: 100 },
      { data: '2026-11-02', tipo: 'saida', kg: 100 },
      { data: '2026-11-03', tipo: 'entrada', kg: 10, valor: 30 },
    ])).toBeCloseTo(3, 6);
  });
});

describe('mão de obra para bater', () => {
  it('entra no R$/kg da ração e no caixa', async () => {
    const { milho, soja, nucleo, formulaId } = await montar('batida');
    const precos = [{ ingredienteId: milho, comprado: true, precoKg: 1 }, { ingredienteId: soja, comprado: true, precoKg: 1 }, { ingredienteId: nucleo, comprado: true, precoKg: 1 }];
    const res = await entradaPelaFormula(formulaId, '2026-12-01', 1000, precos, 80);
    expect(res.custoTotal).toBeCloseTo(1080, 6);
    expect((await db.formulas.get(formulaId))!.custoEstoque).toBeCloseTo(1.08, 6);
    const b = (await db.batidas.get(res.batidaId))!;
    expect(b.maoDeObra).toBe(80);
    const { saidasComRacao, carregarTudo } = await import('./hooks');
    const saidas = saidasComRacao(await carregarTudo());
    expect(saidas.reduce((s, x) => s + x.valor, 0)).toBeCloseTo(1080, 6); // 1.000 de insumos + 80 de mão de obra
    // batida comum também aceita
    const id2 = await registrarBatida(formulaId, '2026-12-02', 1000, 50);
    expect((await db.batidas.get(id2))!.custoTotal).toBeCloseTo(1050, 6);
    await expect(registrarBatida(formulaId, '2026-12-02', 1000, -5)).rejects.toThrow('mão de obra');
    // desfazer refaz o R$/kg sem a batida desfeita
    await desfazerBatida(id2);
    expect((await db.formulas.get(formulaId))!.custoEstoque).toBeCloseTo(1.08, 6);
  });
});
