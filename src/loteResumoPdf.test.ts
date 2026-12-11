import { describe, it, expect } from 'vitest';
import { resumo, projetar, type PontoPeso } from './calc';
import { custosAntesDepois, custosPorFase, dreLote, precoMinimoVenda, type VendaFin } from './financeiro';
import { gerarPdf } from './exportar';
import type { Formula, Lote } from './db';
import { INGREDIENTES_PADRAO, type IngredienteNut } from './nutricao';
import { contaNutricaoDoLote, diasArrobaDoLote, notaQuantoSai, pdfResumoLote, textoConsumo, textoDiasArroba, type EntradaPdfLote } from './loteResumoPdf';
import { subtituloSimulacao, type RelatorioSimulacao } from './simulacaoPdf';

const HOJE = '2026-11-27';
function pdfTexto(rel: RelatorioSimulacao): string {
  const bytes = gerarPdf(rel.titulo, subtituloSimulacao('Fazenda Boa Vista', HOJE, rel.rotuloData), rel.blocos);
  expect(String.fromCharCode(...bytes.subarray(0, 5))).toBe('%PDF-');
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
}
/** Como a frase fica dentro do PDF (Latin-1, espaço especial do R$ vira espaço, parênteses escapados). */
const noPdf = (s: string) => s.replace(/[  ]/g, ' ').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

const pontos: PontoPeso[] = [{ data: '2026-09-28', peso: 200 }, { data: '2026-10-28', peso: 222 }, { data: '2026-11-27', peso: 245 }];
const lote: Lote = {
  id: 1, propriedadeId: 1, nome: 'Macho — 1º lote', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 30, dataEntrada: '2026-09-28',
  pesoAlvo: 480, gmdMeta: 0.75, formulaId: 1, criadoEm: 1, obs: 'Gado da Fazenda Santa Rita 🐂',
  fases: [{ data: '2026-10-15', de: 'rip', para: 'tip', pesoMedio: 215, dieta: 'Proteinado RIP' }],
};
const ings: IngredienteNut[] = INGREDIENTES_PADRAO.slice(0, 3).map((g, i) => ({ ...g, id: i + 1, preco: 1.2 + i }));
const formula = { id: 1, nome: 'TIP 1,5%', tipo: 'tip', unidade: 'pct', modo: 'direto', consumoPctPV: 0.015, itens: [{ ingredienteId: 1, qtd: 70 }, { ingredienteId: 2, qtd: 30 }], criadoEm: 1 } as unknown as Formula;
const forn = [{ custo: 3000, cabecas: 600, kgFornecido: 2500 }];
const lanc = [
  { data: '2026-09-28', tipo: 'despesa' as const, categoria: 'compra_animais' as const, valor: 90000, loteId: 1 },
  { data: '2026-10-01', tipo: 'despesa' as const, categoria: 'sanidade' as const, valor: 900, loteId: 1 },
  { data: '2026-10-20', tipo: 'despesa' as const, categoria: 'mao_obra' as const, valor: 1200, loteId: 1 },
];
const loteFin = { id: 1, nome: lote.nome, dataEntrada: lote.dataEntrada, qtdCabecas: 30 };
const dre = dreLote({ lote: loteFin, pontos, gmdMeta: 0.75, saidas: [] as VendaFin[], lancamentos: lanc, fornecimentos: [{ loteId: 1, data: '2026-10-10', custo: 3000 }], rateio: 0, rateioFolha: 0, precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0.01, ate: HOJE });
const custoFases = custosPorFase({
  lote: loteFin, periodos: [{ fase: 'rip', inicio: '2026-09-28', gmd: 0.73 }, { fase: 'tip', inicio: '2026-10-15', gmd: 0.77 }], saidas: [], lancamentos: lanc,
  fornecimentos: [{ loteId: 1, data: '2026-10-10', custo: 1000, cabecas: 30 }, { loteId: 1, data: '2026-11-10', custo: 2000, cabecas: 30 }], rateioAte: () => ({ fixos: 0, folha: 0 }), rendimento: 0.5, ate: HOJE,
});
const config = { precoArroba: 320, rendimento: 0.5 };
const r = resumo(pontos);

function entrada(veDinheiro: boolean, extra: Partial<EntradaPdfLote> = {}): EntradaPdfLote {
  const nutricao = contaNutricaoDoLote({ lote, pontos, gmdRef: r.gmdUltimo, fornecimentos: forn, formula, ingredientes: ings, config, dre: veDinheiro ? dre : null, hoje: HOJE });
  return {
    lote, fazenda: 'Fazenda Boa Vista', local: 'Módulo 1 › Piquete 3', resumo: r, projecao: projetar(pontos, 480, 0.75), alertas: [{ nivel: 'atencao', titulo: '🔔 GMD abaixo da meta', texto: 'Confira o trato.' }],
    pontos, pesagens: pontos.map((p) => ({ data: p.data, pesoMedio: p.peso, qtdPesada: 30 })), config, nutricao, veDinheiro,
    precoMinimo: veDinheiro ? { m: precoMinimoVenda(dre, 0.5, 0) } : null, custoFases: veDinheiro ? custoFases : null, ...extra,
  };
}

describe('Dias para ganhar 1@ (cartão do Resumo e PDF)', () => {
  it('usa o GMD do último período; sem ele, desde a entrada; sem pesagem, a meta', () => {
    expect(diasArrobaDoLote(1, 0.5, 0.8, 0.5)).toEqual({ gmd: 1, origem: 'do último período', dias: 30 });
    expect(diasArrobaDoLote(null, 0.75, 0.8, 0.5).origem).toBe('desde a entrada');
    expect(diasArrobaDoLote(null, null, 0.6, 0.5)).toEqual({ gmd: 0.6, origem: 'da meta do lote', dias: 50 });
  });
  it('texto do cartão: dias, sem ganho e sem dados', () => {
    expect(textoDiasArroba(diasArrobaDoLote(1, null, null, 0.5), 0.5)).toMatchObject({ valor: '30 dias', semGanho: false });
    expect(textoDiasArroba(diasArrobaDoLote(1, null, null, 0.55), 0.55).sub).toContain('rendimento 55%');
    expect(textoDiasArroba(diasArrobaDoLote(-0.1, null, null, 0.5), 0.5)).toMatchObject({ valor: 'Sem ganho', semGanho: true, sub: 'o lote perdeu peso no último período' });
    expect(textoDiasArroba(diasArrobaDoLote(null, null, null, 0.5), 0.5).valor).toBe('—');
  });
});

describe('% PV fornecido neste lote', () => {
  it('vazio usa o da fórmula; com % do lote, kg/cab/dia, kg do lote e diária prevista seguem o do lote', () => {
    const daFormula = contaNutricaoDoLote({ lote, pontos, gmdRef: r.gmdUltimo, fornecimentos: [], formula, ingredientes: ings, config, dre: null, hoje: HOJE });
    expect(daFormula.consumoDoLote).toBe(false);
    expect(daFormula.consumoPctPV).toBe(0.015);
    expect(textoConsumo(daFormula)).toBe('1,5% do peso vivo (da fórmula)');
    const doLote = contaNutricaoDoLote({ lote: { ...lote, consumoPctPV: 0.012 }, pontos, gmdRef: r.gmdUltimo, fornecimentos: [], formula, ingredientes: ings, config, dre: null, hoje: HOJE });
    expect(doLote.consumoDoLote).toBe(true);
    expect(doLote.consumoFormulaPctPV).toBe(0.015);
    expect(doLote.kgCab).toBeCloseTo(245 * 0.012, 6);
    expect(doLote.kgLoteHoje).toBeCloseTo(245 * 0.012 * 30, 6);
    expect(doLote.diaria! / daFormula.diaria!).toBeCloseTo(0.8, 9);
    expect(textoConsumo(doLote)).toBe('1,2% do peso vivo (deste lote; na fórmula 1,5%)');
  });
  it('o PDF do resumo mostra o % do lote e o da fórmula', () => {
    const nutricao = contaNutricaoDoLote({ lote: { ...lote, consumoPctPV: 0.012 }, pontos, gmdRef: r.gmdUltimo, fornecimentos: forn, formula, ingredientes: ings, config, dre: null, hoje: HOJE });
    const s = pdfTexto(pdfResumoLote(entrada(false, { nutricao }), HOJE));
    expect(s).toContain(noPdf('1,2% do peso vivo (deste lote; na fórmula 1,5%)'));
  });
});

describe('Contas da nutrição do lote', () => {
  it('diária pela média dos tratos marcados e quanto sai por cabeça', () => {
    const n = contaNutricaoDoLote({ lote, pontos, gmdRef: r.gmdUltimo, fornecimentos: forn, formula, ingredientes: ings, config, dre, hoje: HOJE });
    expect(n.diaria).toBeCloseTo(5, 6);
    expect(n.diariaReal).toBe(true);
    expect(n.porCabeca).toBeCloseTo(100, 6);
    expect(n.quanto?.diaria.nutricao).toBeCloseTo(5, 6);
    expect(n.temOutros).toBe(true);
    expect(notaQuantoSai(n, r.gmdUltimo, 0.5)).toContain('pela média de 1 trato(s) marcado(s)');
  });
  it('com nutrição lançada (lote antigo): diária = tudo o que gastou com nutrição ÷ cabeça-dias, na tela e no PDF', () => {
    const lancNut = [...lanc, { data: '2026-10-01', tipo: 'despesa' as const, categoria: 'nutricao' as const, valor: 1500, loteId: 1 }];
    const d = dreLote({ lote: loteFin, pontos, gmdMeta: 0.75, saidas: [] as VendaFin[], lancamentos: lancNut, fornecimentos: [{ loteId: 1, data: '2026-10-10', custo: 3000 }], rateio: 0, rateioFolha: 0, precoArroba: 320, rendimento: 0.5, taxaOportunidadeMes: 0.01, ate: HOJE });
    const n = contaNutricaoDoLote({ lote, pontos, gmdRef: r.gmdUltimo, fornecimentos: forn, formula, ingredientes: ings, config, dre: d, hoje: HOJE });
    expect(n.nutLancada).toBe(1500);
    expect(n.comLancada).toBe(true);
    expect(n.diaria).toBeCloseTo(4500 / d.cabecaDias, 9);
    expect(n.quanto?.ateHoje.nutricao).toBe(4500);
    expect(notaQuantoSai(n, r.gmdUltimo, 0.5)).toContain('tratos marcados e nutrição lançada');
    const sem = contaNutricaoDoLote({ lote, pontos, gmdRef: r.gmdUltimo, fornecimentos: forn, formula, ingredientes: ings, config, dre, hoje: HOJE });
    expect(sem.nutLancada).toBe(0);
    expect(sem.comLancada).toBe(false);
  });
  it('sem dieta e sem trato: nada de nutrição; sem o DRE (quem não vê dinheiro), sem quanto sai', () => {
    const n = contaNutricaoDoLote({ lote, pontos, gmdRef: null, fornecimentos: [], formula: null, ingredientes: [], config, dre: null, hoje: HOJE });
    expect(n.temDieta).toBe(false);
    expect(n.diaria).toBeNull();
    expect(n.quanto).toBeNull();
  });
});

describe('PDF do resumo do lote', () => {
  it('título, nome do arquivo e tudo o que a aba Resumo mostra', () => {
    const rel = pdfResumoLote(entrada(true), HOJE);
    expect(rel.titulo).toBe('Resumo do lote: Macho — 1º lote');
    expect(rel.nomeArquivo).toBe('resumo-do-lote-macho-1-lote-2026-11-27');
    const t = pdfTexto(rel);
    for (const frase of [
      'Dados do lote', 'Fazenda Boa Vista', 'Piquete 3', 'GMD abaixo da meta', 'Como o lote está', 'Peso atual (médio)', 'GMD último período',
      'Dias para ganhar 1@', 'Previsão 480 kg', 'Preço mínimo de venda', 'Nutrição', 'TIP 1,5%', 'Gasto com trato', 'R$ 3.000,00',
      'Quanto está saindo por cabeça', 'Só nutrição', 'Geral', 'Total que cada cabeça já custou até hoje', 'Curva de crescimento',
      'Pesagens (3)', 'Fases do lote', 'Proteinado RIP', 'Quanto custou cada fase', 'RIP custou', 'TIP até hoje', 'Compra do gado: R$ 90.000',
      'Observações', 'Gado da Fazenda Santa Rita', 'resumo de 27/11/2026',
    ]) expect(t, frase).toContain(noPdf(frase));
    // a ordem é a da tela: cartões, nutrição, quanto sai, curva, fases, custo das fases
    const pos = ['Como o lote est', 'Quanto est', 'Curva de crescimento', 'Fases do lote', 'Quanto custou cada fase', 'Observa'].map((f) => t.indexOf(f));
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    // emoji sai do PDF (no papel viraria "?")
    expect(t).not.toContain('Santa Rita ?');
  });

  it('quem não vê dinheiro recebe o PDF sem nenhum R$', () => {
    const t = pdfTexto(pdfResumoLote(entrada(false), HOJE));
    expect(t).not.toContain('R$');
    expect(t).not.toContain('Quanto custou cada fase');
    expect(t).not.toContain('Preço mínimo');
    expect(t).toContain('Curva de crescimento');
    expect(t).toContain(noPdf('sem os valores em dinheiro'));
  });

  it('lote de cria sem pesagem: dias no lote no lugar da previsão, sem fases nem pesagens', () => {
    const cria: Lote = { ...lote, fase: 'cria', fases: [], pesoAlvo: null, obs: '' };
    const sem = resumo([]);
    const n = contaNutricaoDoLote({ lote: cria, pontos: [], gmdRef: null, fornecimentos: [], formula: null, ingredientes: [], config, dre: null, hoje: HOJE });
    const rel = pdfResumoLote({ ...entrada(false), lote: cria, resumo: sem, projecao: null, alertas: [], pontos: [], pesagens: [], nutricao: n }, HOJE);
    const t = pdfTexto(rel);
    expect(t).toContain('Dias no lote');
    expect(t).toContain('Sem dieta definida');
    expect(t).toContain(noPdf('Sem pesagens ainda.'));
    expect(t).not.toContain('Fases do lote');
    expect(t).not.toContain('Pesagens (');
  });

  it('RIP perto do peso alvo lembra de passar para a TIP', () => {
    const rip: Lote = { ...lote, fase: 'rip', pesoAlvo: 250, fases: [] };
    const t = pdfTexto(pdfResumoLote({ ...entrada(true), lote: rip }, HOJE));
    expect(t).toContain(noPdf('Hora de passar para a TIP?'));
  });

  it('lote com animais acrescentados: a lista das entradas e os gastos antes × depois (só quem vê dinheiro)', () => {
    const ent = { data: '2026-11-01', cabecas: 10, cabecasAntes: 30, pesoMedio: 210, pesoLote: 232, origem: 'Leilão 🐂', criadoEm: 7 };
    const comEntrada: Lote = { ...lote, qtdCabecas: 40, entradas: [ent] };
    const lf = { ...loteFin, qtdCabecas: 40, entradas: [ent] };
    const ls = [...lanc, { data: '2026-11-01', tipo: 'despesa' as const, categoria: 'compra_animais' as const, valor: 25000, loteId: 1, origem: 'entrada_lote', criadoEm: 7 }];
    const ad = custosAntesDepois({
      lote: lf, saidas: [], lancamentos: ls, fornecimentos: [{ loteId: 1, data: '2026-10-10', custo: 1000, cabecas: 30 }, { loteId: 1, data: '2026-11-10', custo: 2000, cabecas: 40 }],
      rateioAte: () => ({ fixos: 0, folha: 0 }), rendimento: 0.5, ate: HOJE, pontos, gmdMeta: 0.75, lancamentosDoLote: ls.map((l, i) => ({ origem: 'manual', criadoEm: i, ...l })), pesoInicial: 200,
    });
    const t = pdfTexto(pdfResumoLote({ ...entrada(true), lote: comEntrada, antesDepois: ad }, HOJE));
    for (const frase of ['40 (10 acrescentadas depois do começo)', 'Animais acrescentados', '30 a 40', 'Leilão', 'Antes e depois de acrescentar animais',
      'Os 30 do começo', 'Os 10 de 01/11', 'compra R$ 2.500', 'Desde 01/11', 'Total que cada cabeça já custou até hoje (média do lote)']) {
      expect(t, frase).toContain(noPdf(frase));
    }
    const semDinheiro = pdfTexto(pdfResumoLote({ ...entrada(false), lote: comEntrada, antesDepois: ad }, HOJE));
    expect(semDinheiro).toContain('Animais acrescentados');
    expect(semDinheiro).not.toContain('Antes e depois');
    expect(semDinheiro).not.toContain('R$');
  });
});
