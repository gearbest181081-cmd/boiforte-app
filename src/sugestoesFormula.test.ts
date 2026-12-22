import { describe, expect, it } from 'vitest';
import { calcularFormula, avaliarFormula, perfilDe, TIPOS, TIPOS_DA_FASE, faseProvavel, type IngredienteNut } from './nutricao';
import { INGREDIENTES_PARA_TESTE } from './ingredientesExemplo';
import { faixasDoTipo } from './faixas';
import { degrausAdaptacao, emPercentual, escalaFornecimento, riscosDaFase, sugerirPercentuais, sugerirTrocas, travado } from './sugestoesFormula';

const ings: IngredienteNut[] = INGREDIENTES_PARA_TESTE.map((g, i) => ({ ...g, id: i + 1 }));
const id = (nome: string) => ings.find((g) => g.nome.startsWith(nome))!.id!;
const MILHO = id('Milho'), SOJA = id('Farelo de soja'), NUCLEO = id('Núcleo RIP'), UREIA = id('Ureia'), SORGO = id('Sorgo'), ALG = id('Farelo de algodão'), CAROCO = id('Caroço');
// Fórmula RIP de referência da planilha do Luiz (por tonelada).
const RIP = [{ ingredienteId: MILHO, qtd: 575 }, { ingredienteId: SOJA, qtd: 275 }, { ingredienteId: NUCLEO, qtd: 150 }];

describe('faixas por fase', () => {
  it('sem fase, vale o perfil geral do tipo', () => {
    expect(perfilDe('proteinado')).toBe(TIPOS.proteinado);
  });
  it('a mesma fórmula tem garantias diferentes em cada fase', () => {
    expect(perfilDe('proteinado', 'rip').pb!.min).toBeGreaterThan(perfilDe('proteinado', 'tip').pb!.min!);
    expect(perfilDe('proteinado', 'cria').ureiaMax).toBeLessThan(perfilDe('proteinado', 'rip').ureiaMax!);
    expect(perfilDe('proteico_energetico', 'tip').ndt!.min).toBeGreaterThan(perfilDe('proteico_energetico', 'rip').ndt!.min!);
    expect(perfilDe('tip', 'tip').caP!.min).toBe(1.5);
  });
  it('na Cria o piso de fósforo é maior', () => {
    expect(faixasDoTipo('proteinado', 0.001, 'cria').p!.min!).toBeGreaterThan(faixasDoTipo('proteinado', 0.001, 'rip').p!.min!);
    expect(faixasDoTipo('confinamento', 0.023, 'cria').p!.min).toBe(0.25);
  });
  it('proteinado com 32% de PB está bom na TIP e baixo na RIP', () => {
    const r = calcularFormula([{ ingredienteId: SOJA, qtd: 50 }, { ingredienteId: MILHO, qtd: 35 }, { ingredienteId: UREIA, qtd: 1 }, { ingredienteId: NUCLEO, qtd: 14 }], ings);
    const pbTip = avaliarFormula('proteinado', r, 0.001, 'tip').find((a) => a.texto.startsWith('PB'));
    const pbRip = avaliarFormula('proteinado', r, 0.001, 'rip').find((a) => a.texto.startsWith('PB'));
    expect(pbTip).toBeUndefined();
    expect(pbRip?.texto).toMatch(/baixo/);
  });
  it('cada fase lista os tipos que fazem sentido e as fórmulas antigas ganham a fase provável', () => {
    expect(TIPOS_DA_FASE.cria).toContain('creep');
    expect(TIPOS_DA_FASE.cria).not.toContain('tip');
    expect(TIPOS_DA_FASE.tip).not.toContain('creep');
    expect(faseProvavel('tip')).toBe('tip');
    expect(faseProvavel('proteinado')).toBeUndefined();
  });
});

describe('sugestão de percentuais', () => {
  it('núcleo, sal e ureia ficam travados', () => {
    expect(travado(ings.find((g) => g.id === NUCLEO)!)).toBe(true);
    expect(travado(ings.find((g) => g.id === UREIA)!)).toBe(true);
    expect(travado(ings.find((g) => g.id === MILHO)!)).toBe(false);
  });
  it('RIP da planilha: tira soja e põe milho, fica mais barata e continua na faixa', () => {
    const s = sugerirPercentuais(emPercentual(RIP), ings, 'rip', 'rip', 0.007)!;
    expect(s).not.toBeNull();
    expect(s.custoDepois).toBeLessThan(s.custoAntes);
    expect(s.dentroDepois).toBe(true);
    const nucleo = s.itens.find((i) => i.ingredienteId === NUCLEO)!;
    expect(nucleo.pct).toBeCloseTo(15, 5); // núcleo não muda
    const soja = s.mudancas.find((m) => m.ingredienteId === SOJA)!;
    expect(soja.para).toBeLessThan(soja.de);
    const r = calcularFormula(s.itens.map((i) => ({ ingredienteId: i.ingredienteId, qtd: i.pct })), ings);
    expect(r.mn.pb).toBeGreaterThanOrEqual(perfilDe('rip', 'rip').pb!.min!);
    expect(avaliarFormula('rip', r, 0.007, 'rip').every((a) => a.nivel !== 'ruim')).toBe(true);
  });
  it('a mesma mistura na TIP desce mais a proteína (a faixa de PB da TIP é menor)', () => {
    const rip = sugerirPercentuais(emPercentual(RIP), ings, 'rip', 'rip', 0.007)!;
    const tip = sugerirPercentuais(emPercentual(RIP), ings, 'tip', 'tip', 0.015)!;
    const soja = (s: typeof rip) => s.itens.find((i) => i.ingredienteId === SOJA)!.pct;
    expect(soja(tip)).toBeLessThan(soja(rip));
  });
  it('fórmula fora da faixa: a sugestão corrige', () => {
    const fraca = [{ ingredienteId: MILHO, qtd: 80 }, { ingredienteId: SOJA, qtd: 5 }, { ingredienteId: NUCLEO, qtd: 15 }];
    const s = sugerirPercentuais(emPercentual(fraca), ings, 'rip', 'rip', 0.007)!;
    expect(s.corrige).toContain('PB');
    expect(s.dentroDepois).toBe(true);
  });
  it('já no mais barato: não sugere nada', () => {
    const s = sugerirPercentuais(emPercentual(RIP), ings, 'rip', 'rip', 0.007)!;
    const de_novo = sugerirPercentuais(s.itens, ings, 'rip', 'rip', 0.007);
    expect(de_novo).toBeNull();
  });
  it('tipo "outro" ou ingrediente apagado: sem sugestão', () => {
    expect(sugerirPercentuais(emPercentual(RIP), ings, 'outro', 'rip', 0.007)).toBeNull();
    expect(sugerirPercentuais([{ ingredienteId: 999, pct: 50 }, { ingredienteId: MILHO, pct: 50 }], ings, 'rip', 'rip', 0.007)).toBeNull();
  });
});

describe('troca por ingrediente mais barato', () => {
  it('RIP: sugere troca mais barata que o melhor ajuste, sempre na faixa', () => {
    const t = sugerirTrocas(emPercentual(RIP), ings, 'rip', 'rip', 0.007);
    expect(t.length).toBeGreaterThan(0);
    expect(t.length).toBeLessThanOrEqual(3);
    const ajuste = sugerirPercentuais(emPercentual(RIP), ings, 'rip', 'rip', 0.007)!;
    for (const s of t) {
      expect(s.custoDepois).toBeLessThan(ajuste.custoDepois);
      expect(s.dentroDepois).toBe(true);
      expect(s.itens.some((i) => i.ingredienteId === s.sai)).toBe(false);
      expect(s.itens.some((i) => i.ingredienteId === s.entra)).toBe(true);
      expect(s.mudancas.find((m) => m.ingredienteId === s.sai)!.para).toBe(0);
    }
    expect(t.map((s) => s.entra)).not.toContain(SORGO); // sorgo derruba o NDT abaixo da faixa da RIP
  });
  it('na Cria não sugere algodão (gossipol)', () => {
    const creep = [{ ingredienteId: MILHO, qtd: 60 }, { ingredienteId: SOJA, qtd: 30 }, { ingredienteId: NUCLEO, qtd: 10 }];
    const t = sugerirTrocas(emPercentual(creep), ings, 'creep', 'cria', 0.007);
    expect(t.some((s) => s.entra === ALG || s.entra === CAROCO)).toBe(false);
  });
  it('caroço de algodão nunca passa de 15%', () => {
    const t = sugerirTrocas(emPercentual(RIP), ings, 'rip', 'rip', 0.007, 20);
    for (const s of t) { const c = s.itens.find((i) => i.ingredienteId === CAROCO); if (c) expect(c.pct).toBeLessThanOrEqual(15); }
  });
});

describe('riscos da fase', () => {
  it('Cria com ureia e com algodão', () => {
    const r = calcularFormula([{ ingredienteId: SOJA, qtd: 40 }, { ingredienteId: ALG, qtd: 30 }, { ingredienteId: UREIA, qtd: 5 }, { ingredienteId: NUCLEO, qtd: 25 }], ings);
    const al = riscosDaFase('cria', 'proteinado', r, ings);
    expect(al.some((a) => /ureia/i.test(a.texto))).toBe(true);
    expect(al.some((a) => /algodão/i.test(a.texto))).toBe(true);
  });
  it('TIP com grão e Ca:P abaixo de 2', () => {
    const r = calcularFormula(RIP, ings);
    expect(r.caP!).toBeLessThan(2);
    expect(riscosDaFase('tip', 'tip', r, ings).some((a) => /Ca:P/.test(a.texto))).toBe(true);
    expect(riscosDaFase('rip', 'rip', r, ings).some((a) => /Ca:P/.test(a.texto))).toBe(false);
  });
  it('sem fase, sem riscos extras', () => {
    expect(riscosDaFase(undefined, 'tip', calcularFormula(RIP, ings), ings)).toEqual([]);
  });
});

describe('escala de fornecimento', () => {
  it('TIP: três degraus de adaptação e o consumo sobe com o peso', () => {
    expect(degrausAdaptacao('tip', 0.015, 0)).toHaveLength(2);
    const e = escalaFornecimento({ tipo: 'tip', consumoPctPV: 0.015, ureiaPct: 0, pesoInicial: 400, gmd: 1, dias: 100, cabecas: 50, custoKg: 1.8 });
    expect(e.diasAdaptacao).toBe(14);
    expect(e.linhas[0]).toMatchObject({ de: 1, ate: 7 });
    expect(e.linhas[0].kgCab).toBeCloseTo(403 * 0.015 / 3, 5);
    expect(e.linhas[2].rotulo).toBe('Consumo cheio');
    expect(e.linhas[e.linhas.length - 1].ate).toBe(100);
    const cheias = e.linhas.filter((l) => l.fracao === 1);
    expect(cheias[cheias.length - 1].kgCab).toBeGreaterThan(cheias[0].kgCab);
    expect(e.totalKgLote).toBeCloseTo(e.totalKgCab * 50, 5);
    // conta dia a dia
    let soma = 0; for (let d = 1; d <= 100; d++) soma += (400 + (d - 1)) * 0.015 * (d <= 7 ? 1 / 3 : d <= 14 ? 2 / 3 : 1);
    expect(e.totalKgCab).toBeCloseTo(soma, 5);
    expect(e.custoTotalCab).toBeCloseTo(soma * 1.8, 5);
  });
  it('sal mineral não tem adaptação; proteinado com ureia tem uma semana', () => {
    expect(degrausAdaptacao('sal_mineral', 0.0005, 0)).toEqual([]);
    expect(degrausAdaptacao('proteinado', 0.001, 0)).toEqual([]);
    expect(degrausAdaptacao('proteinado', 0.001, 3)).toHaveLength(1);
  });
});
