import { describe, it, expect } from 'vitest';
import { cabecaDias, cabecasNoDia, calcularVenda, custoCompra, custoMensalFuncionario, drePeriodo, dreLote, fluxoCaixa, folhaAtiva, folhaComoFixos, NOMES_CATEGORIA, precoMinimoArrobaAnimal, precoMinimoVenda, quantoSaiPorCabeca, ratear, variacao, type LoteFin, type VendaFin } from './financeiro';

describe('compra e venda (planilha)', () => {
  it('custo de compra do Macho 1º lote: 30 × 3.260 × 1,02 + 850 = R$ 100.606', () => {
    expect(custoCompra(30, 3260, 0.02, 850, 0)).toBeCloseTo(100606, 6);
  });
  it('venda por cabeça como na planilha: 30 × 3.950, frete 200, comissão 2%', () => {
    const v = calcularVenda({ cabecas: 30, pesoMedio: 0, rendimento: 0.5, modo: 'cabeca', preco: 3950, comissaoPct: 0.02, frete: 200 });
    expect(v.liquido).toBeCloseTo(118500 - 2370 - 200, 6);
    expect(v.liquidoCab).toBeCloseTo(115930 / 30, 6); // mesma fórmula da coluna Q da planilha
  });
  it('venda por arroba', () => {
    const v = calcularVenda({ cabecas: 10, pesoMedio: 360, rendimento: 0.5, modo: 'arroba', preco: 320, comissaoPct: 0, frete: 0 });
    expect(v.arrobasCab).toBe(12);
    expect(v.bruto).toBe(38400);
  });
});

const A: LoteFin = { id: 1, nome: 'A', dataEntrada: '2026-11-01', qtdCabecas: 30 };
const B: LoteFin = { id: 2, nome: 'B', dataEntrada: '2026-11-16', qtdCabecas: 10 };

describe('cabeças e rateio', () => {
  const saidas: VendaFin[] = [{ loteId: 1, data: '2026-11-10', tipo: 'venda', cabecas: 10, valorLiquido: 1 }];
  it('cabeças no dia considera saídas', () => {
    const a = { ...A, qtdCabecas: 20 };
    expect(cabecasNoDia(a, saidas, '2026-10-31')).toBe(0);
    expect(cabecasNoDia(a, saidas, '2026-11-10')).toBe(30);
    expect(cabecasNoDia(a, saidas, '2026-11-11')).toBe(20);
    expect(cabecaDias(a, saidas, '2026-11-01', '2026-11-30')).toBe(30 * 10 + 20 * 20);
  });
  it('lançamento indireto é dividido por cabeça-dia do mês', () => {
    // A: 30 cab × 30 dias = 900; B: 10 × 15 = 150 → A recebe 900/1050
    const r = ratear([A, B], [], [{ data: '2026-11-05', tipo: 'despesa', categoria: 'mao_obra', valor: 1050, loteId: null }], [], '2026-11-30');
    expect(r.get(1)).toBeCloseTo(900, 6);
    expect(r.get(2)).toBeCloseTo(150, 6);
  });
  it('custo fixo mensal vira valor diário por cabeça (salário do vaqueiro)', () => {
    const r = ratear([A], [], [], [{ nome: 'Vaqueiro', valorMensal: 1300, desde: '2026-01-01' }], '2026-11-30');
    expect(r.get(1)).toBeCloseTo((1300 * 12 / 365) * 30, 6);
  });
  it('lançamento direto do lote não entra no rateio', () => {
    const r = ratear([A, B], [], [{ data: '2026-11-05', tipo: 'despesa', categoria: 'sanidade', valor: 500, loteId: 1 }], [], '2026-11-30');
    expect(r.get(1)).toBe(0);
  });
});

describe('DRE do lote', () => {
  const pontos = [{ data: '2026-09-28', peso: 200 }, { data: '2026-11-27', peso: 245 }];
  const base = {
    lote: { id: 1, nome: 'M', dataEntrada: '2026-09-28', qtdCabecas: 30 }, pontos, gmdMeta: 0.75, saidas: [] as VendaFin[],
    lancamentos: [
      { data: '2026-09-28', tipo: 'despesa' as const, categoria: 'compra_animais' as const, valor: 100606, loteId: 1 },
      { data: '2026-09-24', tipo: 'despesa' as const, categoria: 'sanidade' as const, valor: 855, loteId: 1 },
    ],
    fornecimentos: [{ loteId: 1, data: '2026-10-10', custo: 3000 }], rateio: 2000, precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0.01, ate: '2026-11-27',
  };
  it('soma os custos, calcula oportunidade, valor do rebanho e resultado', () => {
    const d = dreLote(base);
    expect(d.dias).toBe(60);
    expect(d.custoTotal).toBeCloseTo(100606 + 855 + 3000 + 2000, 6);
    expect(d.oportunidade).toBeCloseTo((100606 + (855 + 3000 + 2000) / 2) * 0.01 * 2, 6);
    expect(d.valorRebanho).toBeCloseTo(30 * (245 * 0.5 / 15) * 320, 6);
    expect(d.arrobasProduzidas).toBeCloseTo(30 * 45 * 0.5 / 15, 6);
    expect(d.custoArrobaProduzida).toBeCloseTo((855 + 3000 + 2000) / 45, 6);
    expect(d.resultado).toBeCloseTo(d.valorRebanho - d.custoTotal - d.oportunidade, 6);
  });
  it('lote vendido: receita da venda e @ pelo peso de saída', () => {
    const d = dreLote({ ...base, lote: { ...base.lote, qtdCabecas: 0, encerrado: true, dataSaida: '2026-11-27' }, saidas: [{ loteId: 1, data: '2026-11-27', tipo: 'venda', cabecas: 30, pesoMedio: 250, valorLiquido: 115000 }] });
    expect(d.cabecasEntrada).toBe(30);
    expect(d.cabecasAtuais).toBe(0);
    expect(d.valorRebanho).toBe(0);
    expect(d.receitas).toBe(115000);
    expect(d.arrobasProduzidas).toBeCloseTo(30 * 50 * 0.5 / 15, 6);
  });
});

describe('preço mínimo de venda', () => {
  const pontos = [{ data: '2026-09-28', peso: 200 }, { data: '2026-11-27', peso: 245 }];
  const base = {
    lote: { id: 1, nome: 'M', dataEntrada: '2026-09-28', qtdCabecas: 30 }, pontos, gmdMeta: 0.75, saidas: [] as VendaFin[],
    lancamentos: [{ data: '2026-09-28', tipo: 'despesa' as const, categoria: 'compra_animais' as const, valor: 100606, loteId: 1 }],
    fornecimentos: [{ loteId: 1, data: '2026-10-10', custo: 3000 }], rateio: 2000, precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0.01, ate: '2026-11-27',
  };
  it('divide tudo o que o lote gastou pelas cabeças e pelas @, com a comissão por dentro', () => {
    const d = dreLote(base);
    const m = precoMinimoVenda(d, 0.5, 0.02);
    const gasto = 100606 + 3000 + 2000 + d.oportunidade;
    expect(m.aCobrir).toBeCloseTo(gasto, 6);
    expect(m.porCabeca).toBeCloseTo(gasto / 0.98 / 30, 6);
    expect(m.arrobasCab).toBeCloseTo(245 * 0.5 / 15, 6);
    expect(m.porArroba).toBeCloseTo(gasto / 0.98 / 30 / (245 * 0.5 / 15), 6);
    expect(m.porCabecaSemOportunidade).toBeCloseTo((100606 + 5000) / 0.98 / 30, 6);
    // vender por esse preço (calcularVenda) devolve exatamente o gasto
    const v = calcularVenda({ cabecas: 30, pesoMedio: 245, rendimento: 0.5, modo: 'arroba', preco: m.porArroba!, comissaoPct: 0.02, frete: 0 });
    expect(v.liquido).toBeCloseTo(gasto, 4);
    expect(m.jaSePagou).toBe(false);
  });
  it('o que já foi vendido abate do que falta e o mínimo cai para quem ficou', () => {
    const vendido = dreLote({ ...base, lote: { ...base.lote, qtdCabecas: 20 }, saidas: [{ loteId: 1, data: '2026-11-20', tipo: 'venda', cabecas: 10, pesoMedio: 240, valorLiquido: 40000 }] });
    const m = precoMinimoVenda(vendido, 0.5, 0);
    expect(m.cabecas).toBe(20);
    expect(m.porCabeca).toBeCloseTo((vendido.custoTotal + vendido.oportunidade - 40000) / 20, 6);
  });
  it('se as vendas já pagaram tudo, o mínimo é zero', () => {
    const d = dreLote({ ...base, lote: { ...base.lote, qtdCabecas: 5 }, saidas: [{ loteId: 1, data: '2026-11-20', tipo: 'venda', cabecas: 25, pesoMedio: 240, valorLiquido: 200000 }] });
    const m = precoMinimoVenda(d, 0.5, 0.02);
    expect(m.jaSePagou).toBe(true);
    expect(m.porCabeca).toBe(0);
  });
  it('sem pesagem não tem preço por @, só por cabeça; sem cabeças não tem preço', () => {
    const semPeso = precoMinimoVenda(dreLote({ ...base, pontos: [] }), 0.5, 0.02);
    expect(semPeso.porArroba).toBeNull();
    expect(semPeso.porCabeca).toBeGreaterThan(0);
    const vazio = precoMinimoVenda(dreLote({ ...base, lote: { ...base.lote, qtdCabecas: 0 } }), 0.5, 0.02);
    expect(vazio.porCabeca).toBeNull();
  });
  it('animal mais pesado precisa de @ mais barata para empatar', () => {
    const m = precoMinimoVenda(dreLote(base), 0.5, 0.02);
    const leve = precoMinimoArrobaAnimal(m, 230, 0.5)!, pesado = precoMinimoArrobaAnimal(m, 260, 0.5)!;
    expect(pesado).toBeLessThan(leve);
    expect(pesado * (260 * 0.5 / 15)).toBeCloseTo(m.porCabeca!, 6);
    expect(precoMinimoArrobaAnimal(m, null, 0.5)).toBeNull();
  });
});

describe('DRE do período e fluxo de caixa', () => {
  const lanc = [
    { data: '2026-10-05', tipo: 'despesa' as const, categoria: 'pasto' as const, valor: 1000 },
    { data: '2026-11-05', tipo: 'receita' as const, categoria: 'outras_receitas' as const, valor: 300 },
  ];
  const vendas: VendaFin[] = [{ loteId: 1, data: '2026-11-20', tipo: 'venda', cabecas: 10, valorLiquido: 30000 }];
  it('DRE por competência', () => {
    const d = drePeriodo('2026-10-01', '2026-11-30', lanc, vendas, [{ loteId: 1, data: '2026-10-10', custo: 500 }], [{ nome: 'v', valorMensal: 365 / 12 * 10, desde: '2026-01-01' }]);
    expect(d.totalReceitas).toBe(30300);
    expect(d.despesas.nutricao).toBe(500);
    expect(d.despesas.fixos).toBeCloseTo(10 * 61, 6);
    expect(d.resultado).toBeCloseTo(30300 - 1000 - 500 - 610, 6);
  });
  it('fluxo de caixa por mês com saldo acumulado', () => {
    const f = fluxoCaixa('2026-10-01', '2026-11-30', lanc, vendas, [{ data: '2026-10-02', valor: 2000 }], [{ nome: 'v', valorMensal: 1300, desde: '2026-01-01' }]);
    expect(f.map((m) => m.mes)).toEqual(['2026-10', '2026-11']);
    expect(f[0].saidas).toBe(1000 + 2000 + 1300);
    expect(f[1].entradas).toBe(30300);
    expect(f[1].acumulado).toBeCloseTo(-4300 + 30300 - 1300, 6);
  });
  it('variação percentual', () => {
    expect(variacao(100, 105)).toBeCloseTo(0.05, 9);
    expect(variacao(null, 105)).toBeNull();
  });
});

describe('funcionários: salário no custo da fazenda e da @', () => {
  const joao = { salario: 2400, encargos: 800, admissao: '2026-10-01' };
  const ze = { salario: 1800, admissao: '2026-09-01', saida: '2026-10-31' };
  it('custo por mês = salário + encargos; folha de hoje só conta quem está trabalhando', () => {
    expect(custoMensalFuncionario(joao)).toBe(3200);
    expect(custoMensalFuncionario(ze)).toBe(1800);
    expect(folhaAtiva([joao, ze], '2026-11-15')).toBe(3200);
    expect(folhaAtiva([joao, ze], '2026-10-15')).toBe(5000);
    expect(folhaAtiva([{ ...joao, admissao: '2026-12-01' }], '2026-11-15')).toBe(0);
  });
  it('vira custo fixo da admissão até a saída (sem custo, fica de fora)', () => {
    expect(folhaComoFixos([joao, ze, { salario: 0, admissao: '2026-01-01' }])).toEqual([
      { nome: 'folha', valorMensal: 3200, desde: '2026-10-01', ate: null },
      { nome: 'folha', valorMensal: 1800, desde: '2026-09-01', ate: '2026-10-31' },
    ]);
  });
  it('DRE e fluxo de caixa ganham a linha de salários, separada dos custos fixos', () => {
    const folha = folhaComoFixos([joao, ze]);
    const d = drePeriodo('2026-11-01', '2026-11-30', [], [], [], [{ nome: 'x', valorMensal: 365 / 12, desde: '2026-01-01' }], folha);
    expect(d.despesas.fixos).toBeCloseTo(30, 6);
    expect(d.despesas.folha).toBeCloseTo((3200 * 12 / 365) * 30, 6); // o Zé saiu em outubro
    expect(NOMES_CATEGORIA.folha).toBe('Salários dos funcionários');
    const f = fluxoCaixa('2026-10-01', '2026-11-30', [], [], [], [], folha);
    expect(f.map((m) => m.saidas)).toEqual([5000, 3200]);
  });
  it('rateado entre os lotes pelas cabeças, entra no custo da @ produzida do lote', () => {
    const rat = ratear([A, B], [], [], folhaComoFixos([joao]), '2026-11-30');
    // 16 a 30/11: A tem 30 cab e B 10 cab; antes do dia 16 só A
    const dia = 3200 * 12 / 365;
    expect(rat.get(1)! + rat.get(2)!).toBeCloseTo(dia * 30, 6);
    expect(rat.get(2)).toBeCloseTo(dia * 15 * 10 / 40, 6);
    const pontos = [{ data: '2026-11-01', peso: 200 }, { data: '2026-11-30', peso: 230 }];
    const semFolha = dreLote({ lote: A, pontos, saidas: [], lancamentos: [], fornecimentos: [], rateio: 0, precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0, ate: '2026-11-30' });
    const comFolha = dreLote({ lote: A, pontos, saidas: [], lancamentos: [], fornecimentos: [], rateio: 0, rateioFolha: rat.get(1), precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0, ate: '2026-11-30' });
    expect(semFolha.custoArrobaProduzida).toBe(0);
    expect(comFolha.custos.folha).toBeCloseTo(rat.get(1)!, 6);
    expect(comFolha.custoArrobaProduzida).toBeCloseTo(rat.get(1)! / comFolha.arrobasProduzidas, 6);
  });
});

describe('quanto está saindo por cabeça (Resumo do lote)', () => {
  const pontos = [{ data: '2026-09-28', peso: 200 }, { data: '2026-11-27', peso: 245 }];
  const base = {
    lote: { id: 1, nome: 'M', dataEntrada: '2026-09-28', qtdCabecas: 30 }, pontos, gmdMeta: 0.75, saidas: [] as VendaFin[],
    lancamentos: [
      { data: '2026-09-28', tipo: 'despesa' as const, categoria: 'compra_animais' as const, valor: 100606, loteId: 1 },
      { data: '2026-10-01', tipo: 'despesa' as const, categoria: 'sanidade' as const, valor: 915, loteId: 1 },
      { data: '2026-10-05', tipo: 'despesa' as const, categoria: 'mao_obra' as const, valor: 1220, loteId: 1 },
    ],
    fornecimentos: [{ loteId: 1, data: '2026-10-10', custo: 3000 }], rateio: 1830, rateioFolha: 610, precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0.01, ate: '2026-11-27',
  };
  it('cabeça-dias: 30 cabeças × 61 dias (entrada e hoje contam)', () => {
    expect(dreLote(base).cabecaDias).toBe(30 * 61);
  });
  it('geral = nutrição + mão de obra (lançada + salários) + demais gastos; sem a compra', () => {
    const d = dreLote(base);
    const q = quantoSaiPorCabeca({ dre: d, diariaNutricao: 6, gmd: 0.9, rendimento: 0.5 });
    expect(q.totais.maoDeObra).toBeCloseTo(1220 + 610, 6);
    expect(q.totais.demais).toBeCloseTo(915 + 1830, 6);
    expect(q.diaria.maoDeObra).toBeCloseTo(1830 / 1830, 6);
    expect(q.diaria.demais).toBeCloseTo(2745 / 1830, 6);
    expect(q.diaria.geral).toBeCloseTo(6 + 1 + 1.5, 6);
    // 0,9 kg/dia × 50% ÷ 15 = 0,03 @/dia
    expect(q.arroba.nutricao).toBeCloseTo(6 / 0.03, 6);
    expect(q.arroba.geral).toBeCloseTo(8.5 / 0.03, 6);
  });
  it('gasto até hoje: total do lote e por cabeça (sem a compra), e a compra por cabeça à parte', () => {
    const q = quantoSaiPorCabeca({ dre: dreLote(base), diariaNutricao: 6, gmd: 0.9, rendimento: 0.5 });
    expect(q.ateHoje.dias).toBe(60);
    expect(q.ateHoje.nutricao).toBeCloseTo(3000, 6); // o trato lançado, não a diária prevista
    expect(q.ateHoje.geral).toBeCloseTo(3000 + 1830 + 2745, 6);
    expect(q.ateHoje.nutricaoCab).toBeCloseTo(100, 6); // 30 cabeças o tempo todo
    expect(q.ateHoje.geralCab).toBeCloseTo(7575 / 30, 6);
    expect(q.ateHoje.compraCab).toBeCloseTo(100606 / 30, 6);
  });
  it('gasto por cabeça usa as cabeças médias quando parte do lote saiu', () => {
    // 10 das 30 saíram no dia 31 (de 61): cabeça-dias = 30 × 31 + 20 × 30 = 1.530; média 1.530 ÷ 61
    const d = dreLote({ ...base, lote: { ...base.lote, qtdCabecas: 20 }, saidas: [{ loteId: 1, data: '2026-10-28', tipo: 'morte', cabecas: 10, valorLiquido: 0 }] });
    expect(d.cabecaDias).toBe(1530);
    const q = quantoSaiPorCabeca({ dre: d, diariaNutricao: null, gmd: null, rendimento: 0.5 });
    expect(q.ateHoje.geralCab).toBeCloseTo(q.ateHoje.geral / (1530 / 61), 6);
  });
  it('sem diária da nutrição usa o trato lançado ÷ cabeça-dias; sem GMD não dá a @', () => {
    const q = quantoSaiPorCabeca({ dre: dreLote(base), diariaNutricao: null, gmd: null, rendimento: 0.5 });
    expect(q.diaria.nutricao).toBeCloseTo(3000 / 1830, 6);
    expect(q.arroba).toEqual({ nutricao: null, geral: null });
  });
});
