import { describe, it, expect } from 'vitest';
import { calcularFormula, type IngredienteNut } from './nutricao';
import { INGREDIENTES_PARA_TESTE } from './ingredientesExemplo';
import { avaliarNutrientes, faixasDoTipo, textoFaixa } from './faixas';
import { avaliarFormula } from './nutricao';

const ing = (id: number, nome: string, extra: Partial<IngredienteNut> = {}): IngredienteNut => ({ id, ...INGREDIENTES_PARA_TESTE.find((i) => i.nome.startsWith(nome))!, ...extra });
const milho = ing(1, 'Milho'), soja = ing(2, 'Farelo de soja');
const nucleo = ing(3, 'Núcleo RIP', { cobre: 400, manganes: 500, fb: 4 });
const rip = [{ ingredienteId: 1, qtd: 575 }, { ingredienteId: 2, qtd: 275 }, { ingredienteId: 3, qtd: 150 }];
const por = (t: ReturnType<typeof avaliarNutrientes>, k: string) => t.find((a) => a.chave === k)!;

describe('faixa adequada por tipo', () => {
  it('a faixa dos minerais muda entre RIP e TIP (o TIP come mais, precisa de menos concentração)', () => {
    const fRip = faixasDoTipo('rip', 0.007), fTip = faixasDoTipo('tip', 0.015);
    expect(fRip.cobre!.min!).toBeGreaterThan(fTip.cobre!.min!);
    expect(fRip.p!.min!).toBeGreaterThan(fTip.p!.min!);
    expect(textoFaixa(fRip.pb!)).toBe('16 a 24%');
    expect(textoFaixa(fTip.pb!)).toBe('13 a 18%');
    expect(textoFaixa(fRip.fb!)).toBe('até 10%');
  });
  it('sal mineral: cobre e manganês na faixa dos rótulos comuns (centenas a milhares de mg/kg)', () => {
    const f = faixasDoTipo('sal_mineral', 0.0005);
    // (10 − 4) × 0,023 ÷ 0,0005 = 276; (20 − 4) × 46 = 736; tóxico: (40 − 4) × 46 = 1.656
    expect(f.cobre).toMatchObject({ min: 280, max: 740, critMax: 1700, unidade: 'mg/kg' });
    expect(f.pb).toBeUndefined();
    expect(f.fb).toBeUndefined();
  });
  it('confinamento usa a exigência direto na matéria seca', () => {
    const f = faixasDoTipo('confinamento', 0.023);
    expect(f.cobre).toMatchObject({ min: 10, max: 20, critMax: 40 });
    expect(f.ca).toMatchObject({ min: 0.4, max: 1 });
    expect(f.fb).toMatchObject({ min: 10, critMin: 7 });
  });
  it('"Outro" não tem faixa', () => {
    expect(faixasDoTipo('outro', 0.003)).toEqual({});
  });
});

describe('avaliação dos nutrientes da fórmula', () => {
  it('RIP da planilha com núcleo informado: cobre, manganês e fibra calculados e dentro', () => {
    const r = calcularFormula(rip, [milho, soja, nucleo]);
    // fibra: 0,575×2,2 + 0,275×6 + 0,15×4 = 3,515%
    expect(r.extras.fb.mn).toBeCloseTo(3.515, 6);
    expect(r.extras.cobre.mn).toBeCloseTo(0.575 * 3 + 0.275 * 15 + 0.15 * 400, 6);
    const a = avaliarNutrientes('rip', r, 0.007);
    expect(a.map((x) => x.chave)).toEqual(['pb', 'ndt', 'ca', 'p', 'caP', 'fb', 'cobre', 'manganes', 'sodio', 'monensina']);
    expect(por(a, 'fb').status).toBe('dentro');
    expect(por(a, 'cobre').status).toBe('acima'); // 66 mg/kg contra faixa de 20 a 53: acima, mas não tóxico
    expect(por(a, 'cobre').critico).toBe(false);
    expect(avaliarFormula('rip', r, 0.007).map((x) => x.nivel)).toEqual(['bom']);
  });
  it('núcleo sem cobre no cadastro: mostra "sem dado" só se ninguém informar; senão conta parcial', () => {
    const semNucleo = calcularFormula(rip, [milho, soja, ing(3, 'Núcleo RIP')]);
    expect(por(avaliarNutrientes('rip', semNucleo, 0.007), 'cobre')).toMatchObject({ status: 'incompleto', critico: false, semDado: 1 });
    const so = calcularFormula([{ ingredienteId: 3, qtd: 100 }], [ing(3, 'Núcleo RIP')]);
    expect(por(avaliarNutrientes('rip', so, 0.007), 'cobre').status).toBe('sem_dado');
  });
  it('ingrediente de partida antigo (sem os campos novos) usa o valor de tabela', () => {
    const antigo = { ...milho, fb: undefined, cobre: undefined, manganes: undefined };
    expect(calcularFormula([{ ingredienteId: 1, qtd: 1 }], [antigo]).extras.fb).toMatchObject({ mn: 2.2, informado: true, semDado: 0 });
  });
  it('cobre tóxico vira alerta vermelho', () => {
    const sal = ing(9, 'Sal mineral 80', { cobre: 5000, manganes: 1200, fb: 0 });
    const r = calcularFormula([{ ingredienteId: 9, qtd: 100 }], [sal]);
    const al = avaliarFormula('sal_mineral', r, 0.0005);
    const cu = al.find((x) => x.texto.startsWith('Cobre'));
    expect(cu?.nivel).toBe('ruim');
    expect(cu?.risco).toContain('intoxicar');
  });
});

describe('sódio e monensina', () => {
  it('sódio: o sal comum entra na conta; suplemento a pasto só tem mínimo (sal a mais segura o consumo)', () => {
    const sal = ing(11, 'Sal comum');
    const r = calcularFormula([{ ingredienteId: 1, qtd: 99 }, { ingredienteId: 11, qtd: 1 }], [milho, sal]);
    expect(r.extras.sodio.mn).toBeCloseTo(0.99 * 0.02 + 0.39, 3);
    const fSal = faixasDoTipo('sal_mineral', 0.0005);
    // (0,08 − 0,01) × 0,023 ÷ 0,0005 = 3,22%
    expect(fSal.sodio).toMatchObject({ min: 3.2, unidade: '%' });
    expect(fSal.sodio!.max).toBeUndefined();
    const fConf = faixasDoTipo('confinamento', 0.023);
    expect(fConf.sodio).toMatchObject({ min: 0.08, max: 0.3 });
  });
  it('sódio muito baixo vira alerta vermelho', () => {
    const sm = ing(9, 'Sal mineral 80', { sodio: 0.5 });
    const al = avaliarFormula('sal_mineral', calcularFormula([{ ingredienteId: 9, qtd: 100 }], [sm]), 0.0005);
    expect(al.find((a) => a.texto.startsWith('Sódio'))).toMatchObject({ nivel: 'ruim' });
  });
  it('monensina: sem monensina não é problema; dose pelo consumo do produto', () => {
    const r0 = calcularFormula(rip, [milho, soja, nucleo]);
    const a0 = por(avaliarNutrientes('tip', r0, 0.015), 'monensina');
    expect(a0).toMatchObject({ valor: 0, status: 'sem_faixa', critico: false });
    // TIP 1,5% PV: 0,25 a 0,5 mg/kg PV ÷ 0,015 = 17 a 33 mg/kg
    expect(faixasDoTipo('tip', 0.015).monensina).toMatchObject({ min: 17, max: 33, opcional: true });
    // proteinado 0,1% PV: 250 a 500 mg/kg
    expect(faixasDoTipo('proteinado', 0.001).monensina).toMatchObject({ min: 250, max: 500 });
    expect(faixasDoTipo('confinamento', 0.023).monensina).toMatchObject({ min: 20, max: 40, critMax: 50 });
    const comMon = calcularFormula(rip, [milho, soja, { ...nucleo, monensina: 200 }]); // 15% × 200 = 30 mg/kg
    expect(por(avaliarNutrientes('tip', comMon, 0.015), 'monensina')).toMatchObject({ valor: 30, status: 'dentro' });
    const al = avaliarFormula('tip', comMon, 0.015);
    expect(al.some((a) => a.texto.includes('cavalo'))).toBe(true);
    const demais = calcularFormula(rip, [milho, soja, { ...nucleo, monensina: 800 }]); // 120 mg/kg
    expect(por(avaliarNutrientes('tip', demais, 0.015), 'monensina')).toMatchObject({ status: 'muito_acima', critico: true });
  });
});
