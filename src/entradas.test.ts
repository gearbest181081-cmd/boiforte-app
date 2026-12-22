import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BoiForteDB, usarBanco, db, criarLote, excluirRegistro, pontosDoLote, registrarCompraLote, registrarSaida, saltoDaEntrada, type Lote } from './db';
import { restaurar } from './lixeira';
import { acrescentarAnimais, desfazerEntrada, lancarCompraEntrada, cabecasNaData, pesoJuntado } from './entradas';
import { periodos, resumo, somaDias } from './calc';
import { cabecasNoDia, custosAntesDepois, dreLote, gmdNoPeriodo } from './financeiro';
import { montarInfo } from './hooks';
import { cabecasDoTrato } from './trato';
import { trechosDeFase } from './fases';

let n = 0;
beforeEach(async () => {
  usarBanco(new BoiForteDB('ent-' + n++));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00'));
});
afterEach(() => { vi.useRealTimers(); });

/** 30 cabeças desde 01/09 ganhando 1 kg/dia: 300 kg em 01/09, 330 em 01/10, 361 em 01/11. */
async function montar(controle: 'lote' | 'individual' = 'lote') {
  const pid = await db.propriedades.add({ nome: 'F', criadoEm: 0 });
  const loteId = await criarLote({ propriedadeId: pid, nome: 'Machos', fase: 'rip', sexo: 'macho', controle, qtdCabecas: 30, dataEntrada: '2026-09-01', gmdMeta: 0.9 }, controle === 'lote' ? 300 : null);
  if (controle === 'lote') {
    await db.pesagens.add({ loteId, data: '2026-10-01', tipo: 'media', pesoMedio: 330, qtdPesada: 30, criadoEm: 1 });
    await db.pesagens.add({ loteId, data: '2026-11-01', tipo: 'media', pesoMedio: 361, qtdPesada: 30, criadoEm: 2 });
  }
  return loteId;
}

describe('acrescentar animais ao lote', () => {
  it('soma as cabeças, junta o peso médio e grava a compra dos novos separada', async () => {
    const loteId = await montar();
    const r = await acrescentarAnimais(loteId, {
      data: '2026-11-11', cabecas: 10, pesoMedio: 280, origem: 'Leilão', compra: { precoCab: 2500, comissaoPct: 0.02, frete: 600, nfGta: 100 },
    });
    const lote = (await db.lotes.get(loteId))!;
    expect(lote.qtdCabecas).toBe(40);
    expect(lote.entradas).toHaveLength(1);
    const e = lote.entradas![0];
    expect(e).toMatchObject({ data: '2026-11-11', cabecas: 10, cabecasAntes: 30, pesoMedio: 280, pesoLote: 371, pesoLoteEstimado: true, origem: 'Leilão' });
    // (30 × 371 + 10 × 280) ÷ 40
    expect(r.pesoJuntado).toBeCloseTo(348.25, 2);
    const pes = await db.pesagens.where('loteId').equals(loteId).toArray();
    const daEntrada = pes.find((p) => p.data === '2026-11-11')!;
    expect(daEntrada.pesoMedio).toBe(348.3);
    expect(daEntrada.qtdPesada).toBe(40);
    expect(daEntrada.criadoEm).toBe(e.criadoEm);
    const compra = (await db.lancamentos.toArray()).find((l) => l.origem === 'entrada_lote')!;
    expect(compra).toMatchObject({ categoria: 'compra_animais', loteId, compraQtd: 10, criadoEm: e.criadoEm, data: '2026-11-11' });
    expect(compra.valor).toBeCloseTo(10 * 2500 * 1.02 + 700, 2);

    // a compra do começo do lote continua só com as 30 cabeças do começo
    await registrarCompraLote(loteId, { data: '2026-09-01', precoCab: 2000, comissaoPct: 0, frete: 0, nfGta: 0 });
    const doComeco = (await db.lancamentos.toArray()).find((l) => l.origem === 'compra_lote')!;
    expect(doComeco.compraQtd).toBe(30);
    expect((await db.lancamentos.toArray()).filter((l) => l.origem === 'entrada_lote')).toHaveLength(1);
  });

  it('o peso que os animais novos trazem não vira GMD', async () => {
    const loteId = await montar();
    await acrescentarAnimais(loteId, { data: '2026-11-11', cabecas: 10, pesoMedio: 280 });
    // 01/12: os 30 antigos com 391 kg e os 10 novos com 300 kg → 368,25 kg
    await db.pesagens.add({ loteId, data: '2026-12-01', tipo: 'media', pesoMedio: 368.25, qtdPesada: 40, criadoEm: Date.now() + 1 });
    const lote = (await db.lotes.get(loteId))!;
    const pes = await db.pesagens.where('loteId').equals(loteId).toArray();
    const pontos = pontosDoLote(pes, lote);
    const r = resumo(pontos);
    expect(r.pesoAtual).toBe(368.25); // o peso de verdade do lote juntado
    expect(r.gmdUltimo).toBeCloseTo(1, 1);
    expect(r.gmdTotal).toBeCloseTo(1, 2);
    expect(r.ganhoTotal).toBeCloseTo(91, 0);
    const per = periodos(pontos);
    expect(per[2].gmd).toBeCloseTo(1, 1); // 01/11 → 11/10: só os antigos
    // sem o lote (sem saber da entrada), o GMD do período da entrada desabaria
    expect(periodos(pontosDoLote(pes))[2].gmd!).toBeLessThan(-1);
    const info = montarInfo(lote, pes);
    expect(info.resumo.gmdTotal).toBeCloseTo(1, 2);
    expect(info.alertas.some((a) => /perdeu peso|abaixo/i.test(a.titulo))).toBe(false);
    // fases: o ganho também sai sem o salto
    const t = trechosDeFase(lote, pontos, '2026-12-01');
    expect(t[0].ganho).toBeCloseTo(91, 0);
  });

  it('usa a pesagem do dia como peso do lote e aceita o peso digitado', async () => {
    const loteId = await montar();
    await acrescentarAnimais(loteId, { data: '2026-11-01', cabecas: 5, pesoMedio: 361 });
    let e = (await db.lotes.get(loteId))!.entradas![0];
    expect(e.pesoLote).toBe(361);
    expect(e.pesoLoteEstimado).toBeUndefined();
    expect(saltoDaEntrada(e)).toBe(0);
    await acrescentarAnimais(loteId, { data: '2026-11-20', cabecas: 5, pesoMedio: 300, pesoLote: 380 });
    e = (await db.lotes.get(loteId))!.entradas![1];
    expect(e).toMatchObject({ cabecasAntes: 35, pesoLote: 380 });
    expect(saltoDaEntrada(e)).toBeCloseTo((5 * (300 - 380)) / 40, 6);
  });

  it('recusa data errada, lote encerrado e cabeças inválidas', async () => {
    const loteId = await montar();
    await expect(acrescentarAnimais(loteId, { data: '2026-08-01', cabecas: 3 })).rejects.toThrow('antes do começo');
    await expect(acrescentarAnimais(loteId, { data: '2026-12-20', cabecas: 3 })).rejects.toThrow('futuro');
    await expect(acrescentarAnimais(loteId, { data: '2026-11-20', cabecas: 0 })).rejects.toThrow('cabeças');
    await expect(acrescentarAnimais(loteId, { data: '2026-11-20', cabecas: 2.5 })).rejects.toThrow('cabeças');
    await db.lotes.update(loteId, { encerrado: true });
    await expect(acrescentarAnimais(loteId, { data: '2026-11-20', cabecas: 3 })).rejects.toThrow('encerrado');
    expect((await db.lotes.get(loteId))!.qtdCabecas).toBe(30);
  });

  it('venda numa data antes da entrada só pode tirar os animais que já estavam', async () => {
    const loteId = await montar();
    await acrescentarAnimais(loteId, { data: '2026-11-11', cabecas: 10, pesoMedio: 280 });
    await expect(registrarSaida(loteId, { data: '2026-11-05', tipo: 'venda', cabecas: 31, modo: 'cabeca', preco: 5000 })).rejects.toThrow('Em 05/11/2026 o lote tinha 30 cabeças');
    await registrarSaida(loteId, { data: '2026-11-05', tipo: 'venda', cabecas: 10, modo: 'cabeca', preco: 5000 });
    await expect(registrarSaida(loteId, { data: '2026-11-06', tipo: 'morte', cabecas: 21 })).rejects.toThrow('tinha 20 cabeças');
    // depois da entrada, vende os novos e os antigos juntos: parcial e depois o resto
    await registrarSaida(loteId, { data: '2026-11-20', tipo: 'venda', cabecas: 25, modo: 'cabeca', preco: 5000 });
    expect((await db.lotes.get(loteId))!).toMatchObject({ qtdCabecas: 5 });
    await registrarSaida(loteId, { data: '2026-11-25', tipo: 'venda', cabecas: 5, modo: 'cabeca', preco: 5000 });
    expect((await db.lotes.get(loteId))!).toMatchObject({ qtdCabecas: 0, encerrado: true, dataSaida: '2026-11-25' });
  });

  it('lote por brinco: soma as cabeças, sem pesagem juntada nem salto', async () => {
    const loteId = await montar('individual');
    await acrescentarAnimais(loteId, { data: '2026-11-11', cabecas: 4, pesoMedio: 250 });
    const lote = (await db.lotes.get(loteId))!;
    expect(lote.qtdCabecas).toBe(34);
    expect(await db.pesagens.where('loteId').equals(loteId).count()).toBe(0);
    expect(saltoDaEntrada(lote.entradas![0], 'individual')).toBe(0);
  });

  it('desfaz a entrada: tira as cabeças, a pesagem juntada e a compra', async () => {
    const loteId = await montar();
    const { entrada } = await acrescentarAnimais(loteId, { data: '2026-11-11', cabecas: 10, pesoMedio: 280, compra: { precoCab: 2500, comissaoPct: 0, frete: 0, nfGta: 0 } });
    await desfazerEntrada(loteId, entrada.criadoEm);
    const lote = (await db.lotes.get(loteId))!;
    expect(lote.qtdCabecas).toBe(30);
    expect(lote.entradas).toEqual([]);
    expect(await db.pesagens.where('loteId').equals(loteId).count()).toBe(3);
    expect((await db.lancamentos.toArray()).filter((l) => l.origem === 'entrada_lote')).toHaveLength(0);
    await expect(desfazerEntrada(loteId, entrada.criadoEm)).rejects.toThrow('já foi desfeita');
  });

  it('não desfaz se o lote já não tem as cabeças', async () => {
    const loteId = await montar();
    const { entrada } = await acrescentarAnimais(loteId, { data: '2026-11-11', cabecas: 10 });
    await db.lotes.update(loteId, { qtdCabecas: 5 });
    await expect(desfazerEntrada(loteId, entrada.criadoEm)).rejects.toThrow('5 cabeças agora');
  });

  it('lança e refaz a compra de uma entrada que ficou sem compra', async () => {
    const loteId = await montar();
    const { entrada } = await acrescentarAnimais(loteId, { data: '2026-11-11', cabecas: 10 });
    await lancarCompraEntrada(loteId, entrada.criadoEm, { precoCab: 2000, comissaoPct: 0, frete: 0, nfGta: 0 });
    await lancarCompraEntrada(loteId, entrada.criadoEm, { precoCab: 2100, comissaoPct: 0, frete: 0, nfGta: 0 });
    const ls = (await db.lancamentos.toArray()).filter((l) => l.origem === 'entrada_lote');
    expect(ls).toHaveLength(1);
    expect(ls[0].valor).toBe(21000);
    expect(ls[0].criadoEm).toBe(entrada.criadoEm);
  });

  it('a compra apagada de uma entrada só volta da lixeira se a entrada ainda está no lote', async () => {
    const loteId = await montar();
    const { entrada } = await acrescentarAnimais(loteId, { data: '2026-11-11', cabecas: 10, compra: { precoCab: 2000, comissaoPct: 0, frete: 0, nfGta: 0 } });
    const compra = () => db.lancamentos.filter((l) => l.origem === 'entrada_lote').first();
    const p1 = await excluirRegistro('lancamentos', (await compra())!.id!);
    await restaurar(p1!);
    expect((await compra())?.criadoEm).toBe(entrada.criadoEm);
    const p2 = await excluirRegistro('lancamentos', (await compra())!.id!);
    await desfazerEntrada(loteId, entrada.criadoEm);
    await expect(restaurar(p2!)).rejects.toThrow('entrada desses animais foi desfeita');
    expect(await compra()).toBeUndefined();
  });

  it('o trato de um dia antes da entrada usa as cabeças daquele dia', () => {
    const lote = { qtdCabecas: 40, entradas: [{ data: '2026-11-11', cabecas: 10, cabecasAntes: 30, criadoEm: 1 }] } as Pick<Lote, 'qtdCabecas' | 'entradas'>;
    expect(cabecasDoTrato(lote, '2026-11-10')).toBe(30);
    expect(cabecasDoTrato(lote, '2026-11-11')).toBe(40);
    expect(cabecasNaData(lote, [{ data: '2026-11-15', cabecas: 2 }], '2026-11-11')).toBe(42);
    expect(pesoJuntado(30, 371, 10, 280)).toBeCloseTo(348.25, 6);
    expect(pesoJuntado(0, null, 10, 280)).toBe(280);
    expect(pesoJuntado(30, null, 10, 280)).toBeNull();
  });
});

describe('gastos antes e depois da entrada', () => {
  const lote = { id: 1, nome: 'L', dataEntrada: '2026-09-01', qtdCabecas: 40, entradas: [{ data: '2026-11-11', cabecas: 10, pesoMedio: 280, pesoLote: 371, criadoEm: 99 }] };
  const ate = '2026-12-01';
  // trato todo dia: R$ 5 por cabeça
  const fornecimentos: { loteId: number; data: string; custo: number; cabecas: number }[] = [];
  for (let d = lote.dataEntrada; d <= ate; d = somaDias(d, 1)) {
    const cab = cabecasNoDia(lote, [], d);
    fornecimentos.push({ loteId: 1, data: d, custo: cab * 5, cabecas: cab });
  }
  const pontos = [
    { data: '2026-09-01', peso: 300 }, { data: '2026-10-01', peso: 330 }, { data: '2026-11-01', peso: 361 },
    { data: '2026-11-11', peso: 348.25, salto: -22.75 }, { data: '2026-12-01', peso: 368.25 },
  ];
  const lancamentos = [
    { data: '2026-09-01', tipo: 'despesa' as const, categoria: 'compra_animais' as const, valor: 60000, loteId: 1, origem: 'compra_lote', criadoEm: 1 },
    { data: '2026-11-11', tipo: 'despesa' as const, categoria: 'compra_animais' as const, valor: 25000, loteId: 1, origem: 'entrada_lote', criadoEm: 99 },
    { data: '2026-11-20', tipo: 'despesa' as const, categoria: 'sanidade' as const, valor: 400, loteId: 1, origem: 'manual', criadoEm: 5 },
  ];

  it('conta as cabeças de cada dia', () => {
    expect(cabecasNoDia(lote, [], '2026-11-10')).toBe(30);
    expect(cabecasNoDia(lote, [], '2026-11-11')).toBe(40);
  });

  it('separa os gastos antes e depois e diz quanto cada grupo custou por cabeça', () => {
    const c = custosAntesDepois({
      lote, saidas: [], lancamentos, fornecimentos, rateioAte: () => ({ fixos: 0, folha: 0, nutricao: 0 }), rendimento: 0.5, ate,
      pontos, gmdMeta: 0.9, lancamentosDoLote: lancamentos, pesoInicial: 300,
    })!;
    expect(c.periodos).toHaveLength(2);
    const [antes, depois] = c.periodos;
    expect(antes).toMatchObject({ inicio: '2026-09-01', fim: '2026-11-11', dias: 71 });
    expect(antes.nutricao).toBeCloseTo(71 * 30 * 5, 2);
    expect(antes.cabecas).toBeCloseTo(30, 6);
    expect(antes.diaria.nutricao).toBeCloseTo(5, 6);
    expect(depois.nutricao).toBeCloseTo(21 * 40 * 5, 2);
    expect(depois.demais).toBeCloseTo(400, 2);
    expect(depois.cabecas).toBeCloseTo(40, 6);
    expect(depois.diaria.geral).toBeCloseTo(5 + 400 / (21 * 40), 6);
    expect(antes.gmd).toBeCloseTo(61 / 61, 6); // 300 → 361 em 61 dias
    expect(depois.gmd).toBeCloseTo((368.25 - 361 + 22.75) / 30, 6);
    const [comeco, novos] = c.grupos;
    expect(comeco).toMatchObject({ id: 'comeco', cabecas: 30, compra: 60000, compraCab: 2000 });
    expect(comeco.gastoCab.nutricao).toBeCloseTo(92 * 5, 4);
    expect(novos).toMatchObject({ id: '99', cabecas: 10, compra: 25000, compraCab: 2500, pesoMedio: 280 });
    expect(novos.gastoCab.nutricao).toBeCloseTo(21 * 5, 4);
    expect(novos.gastoCab.geral).toBeCloseTo(21 * 5 + 10, 4);
    expect(novos.totalCab).toBeCloseTo(2500 + 115, 4);
    expect(c.compra).toBe(85000);
    expect(c.total.geral).toBeCloseTo(71 * 30 * 5 + 21 * 40 * 5 + 400, 2);
  });

  it('venda parcial depois da entrada: tira as cabeças do lote junto e não muda o custo por cabeça de cada grupo', () => {
    // vendeu 15 em 21/11: o lote fica com 25
    const l = { ...lote, qtdCabecas: 25 };
    const saidas = [{ loteId: 1, data: '2026-11-21', tipo: 'venda' as const, cabecas: 15, pesoMedio: 380, valorLiquido: 15 * 6000 }];
    expect(cabecasNoDia(l, saidas, '2026-11-10')).toBe(30);
    expect(cabecasNoDia(l, saidas, '2026-11-21')).toBe(40);
    expect(cabecasNoDia(l, saidas, '2026-11-22')).toBe(25);
    const forn: typeof fornecimentos = [];
    for (let d = l.dataEntrada; d <= ate; d = somaDias(d, 1)) { const cab = cabecasNoDia(l, saidas, d); forn.push({ loteId: 1, data: d, custo: cab * 5, cabecas: cab }); }
    const c = custosAntesDepois({
      lote: l, saidas, lancamentos, fornecimentos: forn, rateioAte: () => ({ fixos: 0, folha: 0, nutricao: 0 }), rendimento: 0.5, ate,
      pontos, gmdMeta: 0.9, lancamentosDoLote: lancamentos, pesoInicial: 300,
    })!;
    const [comeco, novos] = c.grupos;
    expect(comeco.cabecas).toBe(30);
    expect(novos.cabecas).toBe(10);
    // R$ 5 por cabeça por dia, com 40 ou com 25 no lote
    expect(comeco.gastoCab.nutricao).toBeCloseTo(92 * 5, 4);
    expect(novos.gastoCab.nutricao).toBeCloseTo(21 * 5, 4);
    expect(c.periodos[1].nutricao).toBeCloseTo((11 * 40 + 10 * 25) * 5, 2);
    const d = dreLote({ lote: l, pontos, saidas, lancamentos: [], fornecimentos: [], rateio: 0, precoArroba: 300, rendimento: 0.5, taxaOportunidadeMes: 0, ate });
    expect(d.cabecasEntrada).toBe(40);
    expect(d.cabecasAtuais).toBe(25);
    expect(d.receitas).toBe(90000);
    expect(d.cabecaDias).toBe(71 * 30 + 11 * 40 + 10 * 25);
  });

  it('sem entrada depois do primeiro dia não separa', () => {
    const l = { ...lote, entradas: [{ data: '2026-09-01', cabecas: 10, criadoEm: 3 }] };
    expect(custosAntesDepois({ lote: l, saidas: [], lancamentos: [], fornecimentos: [], rateioAte: () => ({ fixos: 0, folha: 0 }), rendimento: 0.5, ate, pontos, lancamentosDoLote: [] })).toBeNull();
  });

  it('as @ produzidas não contam o peso que os novos já trouxeram', () => {
    const d = dreLote({
      lote, pontos, saidas: [], lancamentos: [], fornecimentos: [], rateio: 0, precoArroba: 300, rendimento: 0.5, taxaOportunidadeMes: 0, ate,
    });
    // 30 × (391 − 300) + 10 × (300 − 280) = 2930 kg de ganho → × 0,5 ÷ 15
    expect(d.arrobasProduzidas).toBeCloseTo((2930 * 0.5) / 15, 6);
    expect(d.cabecaDias).toBe(71 * 30 + 21 * 40);
    expect(d.cabecasEntrada).toBe(40);
  });

  it('GMD de um período sem o salto da entrada', () => {
    expect(gmdNoPeriodo(pontos, '2026-11-11', '2026-12-01')).toBeCloseTo((368.25 - 361 + 22.75) / 30, 6);
    expect(gmdNoPeriodo(pontos, '2026-12-02', '2026-12-10')).toBeNull();
  });
});
