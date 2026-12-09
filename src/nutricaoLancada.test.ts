// Nutrição lançada à mão (categoria Nutrição): lote antigo, sal dado direto. Entra na nutrição do lote, de cada
// fase e da fazenda, somando com os tratos marcados, sem virar "demais gastos".
import { describe, it, expect } from 'vitest';
import { custosPorFase, drePeriodo, dreLote, fluxoCaixa, quantoSaiPorCabeca, ratear, type LancamentoFin } from './financeiro';
import { faseNaData, periodosDoLote } from './fases';
import { lerCategoriaFin } from './trazerDados';

// Recria antiga: 30 cabeças entram em 01/09 na RIP, passam para a TIP em 01/10; conta até 30/10.
const lote = { id: 1, nome: 'Recria antiga', dataEntrada: '2026-09-01', qtdCabecas: 30 };
const lanc: LancamentoFin[] = [
  { data: '2026-09-01', tipo: 'despesa', categoria: 'compra_animais', valor: 90000, loteId: 1 },
  { data: '2026-09-20', tipo: 'despesa', categoria: 'nutricao', valor: 2700, loteId: 1 }, // ração da RIP, lançada depois
  { data: '2026-09-25', tipo: 'despesa', categoria: 'sanidade', valor: 600, loteId: 1 },
  { data: '2026-10-01', tipo: 'despesa', categoria: 'nutricao', valor: 1800, loteId: 1 }, // dia da mudança: TIP
  { data: '2026-10-03', tipo: 'despesa', categoria: 'nutricao', valor: 999, loteId: 2 }, // outro lote
];
const tratos = [{ loteId: 1, data: '2026-10-10', custo: 600, cabecas: 30 }];
const periodos = [{ fase: 'rip', inicio: '2026-09-01', gmd: 0.8 }, { fase: 'tip', inicio: '2026-10-01', gmd: 1 }];
const semRateio = () => ({ fixos: 0, folha: 0, nutricao: 0 });

describe('nutrição lançada no lote', () => {
  const d = dreLote({ lote, pontos: [], saidas: [], lancamentos: lanc, fornecimentos: tratos, rateio: 0, precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0, ate: '2026-10-30' });

  it('soma com os tratos marcados na nutrição do lote (não vira "demais")', () => {
    expect(d.custos.nutricao).toBe(2700 + 1800 + 600);
    expect(d.nutricaoPartes).toEqual({ tratos: 600, lancada: 4500, rateada: 0 });
    expect(d.custoTotal).toBe(90000 + 5100 + 600);
    expect(d.custoArrobaProduzida).toBeNull(); // sem pesagens
    const q = quantoSaiPorCabeca({ dre: d, diariaNutricao: null, gmd: 1, rendimento: 0.5 });
    expect(q.ateHoje.nutricao).toBe(5100);
    expect(q.ateHoje.geral).toBe(5700);
    expect(q.totais.demais).toBe(600); // só a sanidade
    expect(q.diaria.nutricao).toBeCloseTo(5100 / d.cabecaDias, 9); // tudo ÷ cabeça-dias
  });

  it('nutrição lançada como geral da fazenda entra rateada como nutrição', () => {
    const r = dreLote({ lote, pontos: [], saidas: [], lancamentos: [], fornecimentos: [], rateio: 0, rateioNutricao: 450, precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0, ate: '2026-10-30' });
    expect(r.custos.nutricao).toBe(450);
    expect(r.custos.fixos).toBeUndefined();
    expect(r.nutricaoPartes.rateada).toBe(450);
  });

  it('cada fase recebe a nutrição lançada na data dela; diária = tudo ÷ cabeça-dias da fase', () => {
    const c = custosPorFase({ lote, periodos, saidas: [], lancamentos: lanc, fornecimentos: tratos, rateioAte: semRateio, rendimento: 0.5, ate: '2026-10-30' });
    const [rip, tip] = c.fases;
    expect(rip.nutricao).toBe(2700);
    expect(rip.demais).toBe(600);
    expect(tip.nutricao).toBe(1800 + 600);
    expect(tip.demais).toBe(0);
    expect(rip.diaria.nutricao).toBeCloseTo(2700 / 900, 9); // R$ 3/cab/dia
    expect(tip.diaria.nutricao).toBeCloseTo(2400 / 900, 9);
    expect(rip.arroba.nutricao).toBeCloseTo(3 / (0.8 * 0.5 / 15), 6);
    expect(c.total.nutricao).toBe(d.custos.nutricao);
  });

  it('fase só com tratos continua pela média dos tratos', () => {
    const c = custosPorFase({ lote, periodos, saidas: [], lancamentos: [], fornecimentos: tratos, rateioAte: semRateio, rendimento: 0.5, ate: '2026-10-30' });
    expect(c.fases[1].diaria.nutricao).toBeCloseTo(600 / 30, 9);
  });

  it('nutrição geral da fazenda rateada vai para a fase pela data', () => {
    // R$ 10/dia de nutrição rateada para este lote, acumulada desde a entrada
    const rateioAte = (dt: string) => ({ fixos: 0, folha: 0, nutricao: dt >= '2026-09-30' ? (dt >= '2026-10-30' ? 600 : 300) : 0 });
    const c = custosPorFase({ lote, periodos, saidas: [], lancamentos: [], fornecimentos: [], rateioAte, rendimento: 0.5, ate: '2026-10-30' });
    expect(c.fases[0].nutricao).toBe(300);
    expect(c.fases[1].nutricao).toBe(300);
    expect(c.fases[0].demais).toBe(0);
  });

  it('ratear só com os lançamentos de nutrição gerais divide pelas cabeças', () => {
    const outro = { id: 2, nome: 'B', dataEntrada: '2026-09-01', qtdCabecas: 10 };
    const r = ratear([lote, outro], [], [{ data: '2026-09-10', tipo: 'despesa', categoria: 'nutricao', valor: 400 }], [], '2026-10-30');
    expect(r.get(1)).toBeCloseTo(300, 6);
    expect(r.get(2)).toBeCloseTo(100, 6);
  });
});

describe('nutrição lançada na fazenda (DRE e caixa)', () => {
  it('DRE do período soma a lançada com os tratos', () => {
    const p = drePeriodo('2026-09-01', '2026-10-30', lanc, [], tratos, []);
    expect(p.despesas.nutricao).toBe(2700 + 1800 + 999 + 600);
  });
  it('no caixa, a nutrição lançada é dinheiro que saiu (o trato não: o caixa conta a compra do insumo)', () => {
    const f = fluxoCaixa('2026-09-01', '2026-10-30', lanc.filter((l) => l.categoria === 'nutricao'), [], [], []);
    expect(f.reduce((s, m) => s + m.saidas, 0)).toBe(2700 + 1800 + 999);
  });
});

describe('fase do gasto pela data', () => {
  const l = { fase: 'tip' as const, dataEntrada: '2025-01-05', fases: [{ data: '2025-05-15', de: 'rip' as const, para: 'tip' as const }] };
  it('lista as fases com o primeiro e o último dia', () => {
    expect(periodosDoLote(l)).toEqual([{ fase: 'rip', inicio: '2025-01-05', fim: '2025-05-14' }, { fase: 'tip', inicio: '2025-05-15', fim: null }]);
  });
  it('até a véspera da mudança é da fase velha; do dia da mudança em diante, da nova; antes da entrada, a primeira', () => {
    expect(faseNaData(l, '2025-05-14').periodo.fase).toBe('rip');
    expect(faseNaData(l, '2025-05-15').periodo.fase).toBe('tip');
    expect(faseNaData(l, '2024-12-01').indice).toBe(0);
    expect(faseNaData(l, '2026-12-08').indice).toBe(1);
  });
  it('lote sem mudança: uma fase só; duas mudanças no mesmo dia: a do meio some', () => {
    expect(periodosDoLote({ fase: 'rip', dataEntrada: '2025-01-05' })).toEqual([{ fase: 'rip', inicio: '2025-01-05', fim: null }]);
    const dupla = { fase: 'tip' as const, dataEntrada: '2025-01-05', fases: [{ data: '2025-05-15', de: 'rip' as const, para: 'confinamento' as const }, { data: '2025-05-15', de: 'confinamento' as const, para: 'tip' as const }] };
    expect(periodosDoLote(dupla).map((p) => p.fase)).toEqual(['rip', 'tip']);
  });
});

describe('trazer dados de planilha antiga', () => {
  it('ração, sal e suplemento viram Nutrição', () => {
    expect(lerCategoriaFin('Ração RIP', 'despesa')).toBe('nutricao');
    expect(lerCategoriaFin('Sal mineral para o pasto', 'despesa')).toBe('nutricao');
    expect(lerCategoriaFin('Proteinado', 'despesa')).toBe('nutricao');
    expect(lerCategoriaFin('Milho e farelo', 'despesa')).toBe('nutricao');
    expect(lerCategoriaFin('Diesel trator', 'despesa')).toBe('combustivel');
    expect(lerCategoriaFin('Salário vaqueiro', 'despesa')).toBe('mao_obra');
    expect(lerCategoriaFin('Contrato de arrendamento', 'despesa')).toBe('pasto');
  });
});

describe('fase do gasto de um lote encerrado', () => {
  const l = { fase: 'tip' as const, dataEntrada: '2025-01-05', encerrado: true, dataSaida: '2025-10-01', fases: [{ data: '2025-05-15', de: 'rip' as const, para: 'tip' as const }] };
  it('a última fase vai até a saída do lote', () => {
    expect(periodosDoLote(l)[1]).toEqual({ fase: 'tip', inicio: '2025-05-15', fim: '2025-10-01' });
    expect(faseNaData(l, '2025-12-01').indice).toBe(1);
  });
});
