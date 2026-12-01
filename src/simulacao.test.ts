import { describe, it, expect } from 'vitest';
import { seMudarGmd, seSegurar, simularCompra } from './simulacao';

describe('simulador de compra (aba SIMULADOR MACHO 1º LOTE)', () => {
  const r = simularCompra({ pesoEntrada: 200, precoCompra: 3260, dias: 108, precoArroba: 320, custoKgSuplemento: 1.7, consumoPctPV: 0.003, gmd: 0.75, rendimento: 0.5, maoObraMes: 20, outrosCab: 20, oportunidadeMes: 0.01 });
  it('reproduz os números da planilha', () => {
    expect(r.pesoFinal).toBe(281);
    expect(r.consumoDia).toBeCloseTo(0.7215, 6);
    expect(r.custoSuplemento).toBeCloseTo(132.4674, 4);
    expect(r.custoMaoObra).toBeCloseTo(72, 6);
    expect(r.valorVenda).toBeCloseTo(2997.33, 2); // planilha: R$ 2.997,33/cab
    expect(r.custoTotal).toBeCloseTo(3605.87, 2);
    expect(r.lucro).toBeCloseTo(2997.33 - 3605.87, 1);
  });
  it('break-even de compra zera o lucro', () => {
    const z = simularCompra({ pesoEntrada: 200, precoCompra: r.breakEvenCompra, dias: 108, precoArroba: 320, custoKgSuplemento: 1.7, consumoPctPV: 0.003, gmd: 0.75, rendimento: 0.5, maoObraMes: 20, outrosCab: 20, oportunidadeMes: 0.01 });
    expect(z.lucro).toBeCloseTo(0, 6);
  });
  it('ágio da compra', () => {
    expect(r.agioPorArroba).toBeCloseTo(3260 / (200 * 0.5 / 15) - 320, 6);
  });
  it('@ e GMD só para pagar o ágio', () => {
    // 200 kg a 50% = 6,67 @ × R$ 320 = R$ 2.133,33; pagou R$ 3.260 → ágio de R$ 1.126,67
    expect(r.agioTotal).toBeCloseTo(1126.67, 2);
    expect(r.arrobasPagarAgio).toBeCloseTo(1126.6667 / 320, 4); // 3,52 @
    expect(r.kgPagarAgio).toBeCloseTo(105.625, 3); // 3,52 @ × 15 ÷ 50%
    expect(r.gmdPagarAgio).toBeCloseTo(105.625 / 108, 6); // 0,978 kg/dia
    expect(r.diasPagarAgio).toBe(141); // com 0,750 kg/dia
  });
  it('GMD mínimo para empatar zera o lucro', () => {
    expect(r.gmdEmpate).not.toBeNull();
    const z = simularCompra({ pesoEntrada: 200, precoCompra: 3260, dias: 108, precoArroba: 320, custoKgSuplemento: 1.7, consumoPctPV: 0.003, gmd: r.gmdEmpate!, rendimento: 0.5, maoObraMes: 20, outrosCab: 20, oportunidadeMes: 0.01 });
    expect(z.lucro).toBeCloseTo(0, 6);
    expect(r.gmdEmpate!).toBeGreaterThan(r.gmdPagarAgio); // empatar também paga os custos
    expect(r.arrobasEmpate).toBeCloseTo(r.gmdEmpate! * 108 * 0.5 / 15, 6);
  });
  it('sem ágio: comprou abaixo da @ de venda', () => {
    const b = simularCompra({ pesoEntrada: 300, precoCompra: 3000, dias: 100, precoArroba: 320, custoKgSuplemento: 1.7, consumoPctPV: 0.003, gmd: 0.7, rendimento: 0.5, maoObraMes: 20, outrosCab: 20, oportunidadeMes: 0.01 });
    expect(b.agioTotal).toBeLessThan(0);
    expect(b.arrobasPagarAgio).toBe(0);
    expect(b.gmdPagarAgio).toBe(0);
  });
  it('nenhum GMD paga quando o kg ganho custa mais do que vale', () => {
    const c = simularCompra({ pesoEntrada: 200, precoCompra: 3260, dias: 108, precoArroba: 320, custoKgSuplemento: 50, consumoPctPV: 0.02, gmd: 0.75, rendimento: 0.5, maoObraMes: 20, outrosCab: 20, oportunidadeMes: 0.01 });
    expect(c.gmdEmpate).toBeNull();
  });
});

describe('E se', () => {
  it('subir o GMD de 0,600 para 0,800 antecipa a saída', () => {
    const s = seMudarGmd(300, 450, 0.6, 0.8, 5)!;
    expect(s.diasAtual).toBe(250);
    expect(s.diasNovo).toBe(188);
    expect(s.antecipa).toBe(62);
    expect(s.economiaCab).toBe(310);
  });
  it('segurar 30 dias com a @ travada', () => {
    const s = seSegurar({ pesoHoje: 480, gmd: 0.9, dias: 30, rendimento: 0.5, arrobaHoje: 310, arrobaTravada: 330, custoDiaCab: 12 });
    expect(s.pesoFuturo).toBe(507);
    expect(s.retornoCab).toBeCloseTo(507 * 0.5 / 15 * 330 - 480 * 0.5 / 15 * 310 - 360, 6);
  });
});
