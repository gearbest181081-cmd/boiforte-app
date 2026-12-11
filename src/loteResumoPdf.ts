// Resumo do lote: as contas dos cartões da aba Resumo (dias para 1@, nutrição, quanto sai por cabeça) e o PDF
// com tudo o que a aba mostra (pedido do Luiz, 08/12/2026: "em cada lote, no final da tela de resumo, um botão PDF
// com todo o resumo do lote"). A tela e o PDF usam as mesmas contas daqui, então os números sempre batem.
// Conta pura, sem tela: funciona sem internet e é testado em loteResumoPdf.test.ts.
import {
  arrobas, desvioMeta, diasEntre, diasParaUmaArroba, fmtData, fmtGmd, fmtKg, fmtNum, fmtPct, periodos, type PontoPeso, type Projecao, type Resumo,
} from './calc';
import { FASES, SEXOS, type Formula, type Lote } from './db';
import type { Alerta } from './alertas';
import type { Bloco, Tabela } from './exportar';
import { quantoSaiPorCabeca, type AntesDepois, type CustoFase, type CustosDasFases, type DreLote, type PrecoMinimo, type QuantoSai } from './financeiro';
import { nomeGrupo, nomePeriodo, NOTA_ANTES_DEPOIS } from './entradas';
import { calcularFormula, custoArrobaNutricao, custoKgDaFormula, type IngredienteNut } from './nutricao';
import { contaTrato } from './trato';
import { nomeCurtoFase, pesoAlvoDoLote, PROXIMA_FASE, trechosDeFase, usaPesoAlvo } from './fases';
import { nomeArquivo } from './relatorioPesagem';
import { semEmoji } from './resumoPdf';
import { rs, type RelatorioSimulacao } from './simulacaoPdf';

// ---------- Dias para ganhar 1@ ----------

/**
 * Mesmo GMD e mesmo rendimento do custo da @ produzida: o do último período (sem ele, desde a entrada;
 * sem pesagens, a meta do lote). dias = null quando não dá para contar.
 */
export function diasArrobaDoLote(gmdUltimo: number | null, gmdTotal: number | null, gmdMeta: number | null | undefined, rendimento: number) {
  const gmd = gmdUltimo ?? gmdTotal ?? (gmdMeta || null);
  const origem = gmdUltimo != null ? 'do último período' : gmdTotal != null ? 'desde a entrada' : 'da meta do lote';
  const d = diasParaUmaArroba(gmd, rendimento);
  return { gmd, origem, dias: d == null ? null : Math.round(d) };
}

/** O que o cartão "Dias para ganhar 1@" mostra (valor e a linha de baixo). */
export function textoDiasArroba(x: ReturnType<typeof diasArrobaDoLote>, rendimento: number): { valor: string; sub: string; semGanho: boolean } {
  if (x.dias != null) {
    return {
      valor: `${x.dias} dia${x.dias === 1 ? '' : 's'}`, semGanho: false,
      sub: `pelo GMD ${x.origem} (${fmtGmd(x.gmd)})${Math.abs(rendimento - 0.5) > 1e-9 ? `, rendimento ${fmtNum(rendimento * 100, 0)}%` : ''}`,
    };
  }
  if (x.gmd != null && x.gmd <= 0) {
    return { valor: 'Sem ganho', semGanho: true, sub: x.gmd < 0 ? 'o lote perdeu peso no último período' : 'o lote não ganhou peso no último período' };
  }
  return { valor: '—', semGanho: false, sub: 'pese o lote duas vezes ou ponha a meta de GMD' };
}

// ---------- Nutrição e quanto sai por cabeça ----------

export interface EntradaNutricao {
  lote: Pick<Lote, 'gmdMeta' | 'qtdCabecas' | 'consumoPctPV'>;
  pontos: PontoPeso[];
  /** GMD do último período (sem ele, desde a entrada). */
  gmdRef: number | null;
  fornecimentos: { custo: number; cabecas: number; kgFornecido: number }[];
  formula?: Formula | null;
  ingredientes: IngredienteNut[];
  config: { precoArroba: number; rendimento: number };
  /** Só para quem vê dinheiro: sem ele, não tem "quanto sai por cabeça". */
  dre?: DreLote | null;
  hoje: string;
}

export interface ContaNutricao {
  temDieta: boolean;
  formulaNome: string | null;
  /** % PV que vale para este lote (o do lote; vazio, o da fórmula). Fração: 0,005 = 0,5%. */
  consumoPctPV: number;
  /** % PV cadastrado na fórmula. */
  consumoFormulaPctPV: number | null;
  /** O lote tem o próprio % PV (diferente do da fórmula, mesma nutrição). */
  consumoDoLote: boolean;
  kgCab: number;
  /** Kg para o lote todo hoje. */
  kgLoteHoje: number;
  custoTotal: number;
  kgTotal: number;
  /** Gasto com trato dividido pelas cabeças de hoje. */
  porCabeca: number | null;
  tratos: number;
  diaria: number | null;
  /** A diária veio dos tratos marcados (senão, é a prevista pela fórmula). */
  diariaReal: boolean;
  /** GMD usado no custo da @ (do último período; sem ele, a meta). */
  gmd: number | null;
  custoArroba: number | null;
  /** Cada @ produzida custa mais de trato que o preço da @. */
  maisCaraQueArroba: boolean;
  quanto: QuantoSai | null;
  /** Já tem mão de obra ou outro gasto além da nutrição. */
  temOutros: boolean;
  /** Nutrição lançada à mão (categoria Nutrição: lote antigo, sal dado direto...) + a parte da lançada como geral da fazenda. */
  nutLancada: number;
  /** Tem nutrição lançada: a diária é tudo o que o lote gastou com nutrição ÷ cabeças por dia desde a entrada. */
  comLancada: boolean;
}

/** As contas do cartão Nutrição e do "Quanto está saindo por cabeça". */
export function contaNutricaoDoLote(e: EntradaNutricao): ContaNutricao {
  const { lote, formula, fornecimentos, config } = e;
  const custoTotal = fornecimentos.reduce((s, f) => s + f.custo, 0);
  const kgTotal = fornecimentos.reduce((s, f) => s + f.kgFornecido, 0);
  const r = formula ? calcularFormula(formula.itens, e.ingredientes) : null;
  const conta = contaTrato({ pontos: e.pontos, data: e.hoje, gmdMeta: lote.gmdMeta, cabecas: lote.qtdCabecas, consumoLote: lote.consumoPctPV, consumoFormula: formula?.consumoPctPV, tipo: formula?.tipo, resultado: r });
  const custoKg = formula ? custoKgDaFormula(formula, r) : 0;
  // Diária da nutrição por cabeça: média dos tratos marcados; sem trato, a prevista pela fórmula.
  const cabDias = fornecimentos.reduce((s, f) => s + f.cabecas, 0);
  const real = cabDias ? custoTotal / cabDias : null;
  const nutLancada = e.dre ? e.dre.nutricaoPartes.lancada + e.dre.nutricaoPartes.rateada : 0;
  const comLancada = nutLancada > 0.005 && !!e.dre && e.dre.cabecaDias > 0;
  // Com nutrição lançada, a diária é tudo o que o lote gastou com nutrição (tratos + lançada) ÷ cabeça-dias desde a entrada.
  const diaria = comLancada ? (e.dre!.custos.nutricao ?? 0) / e.dre!.cabecaDias : real ?? (formula ? conta.kgCab * custoKg : null);
  const gmd = e.gmdRef ?? (lote.gmdMeta || null);
  const custoArroba = diaria != null ? custoArrobaNutricao(diaria, gmd, config.rendimento) : null;
  const quanto = e.dre ? quantoSaiPorCabeca({ dre: e.dre, diariaNutricao: diaria, gmd, rendimento: config.rendimento }) : null;
  return {
    temDieta: !!formula || fornecimentos.length > 0,
    formulaNome: formula?.nome ?? null,
    consumoPctPV: conta.consumoPctPV, consumoFormulaPctPV: conta.consumoFormulaPctPV, consumoDoLote: conta.origemConsumo === 'lote',
    kgCab: conta.kgCab, kgLoteHoje: conta.kgTotal,
    custoTotal, kgTotal, porCabeca: lote.qtdCabecas ? custoTotal / lote.qtdCabecas : null, tratos: fornecimentos.length,
    diaria, diariaReal: real != null, gmd, custoArroba,
    maisCaraQueArroba: custoArroba != null && custoArroba > config.precoArroba,
    quanto, temOutros: !!quanto && quanto.diaria.geral > quanto.diaria.nutricao + 1e-9,
    nutLancada, comLancada,
  };
}

/** "0,7% do peso vivo (deste lote; na fórmula 0,5%)" — o mesmo texto na tela e no PDF. */
export function textoConsumo(n: Pick<ContaNutricao, 'consumoPctPV' | 'consumoFormulaPctPV' | 'consumoDoLote'>): string {
  const pct = (f: number) => `${fmtNum(f * 100, 3)}%`;
  if (!n.consumoDoLote) return `${pct(n.consumoPctPV)} do peso vivo (da fórmula)`;
  return `${pct(n.consumoPctPV)} do peso vivo (deste lote${n.consumoFormulaPctPV ? `; na fórmula ${pct(n.consumoFormulaPctPV)}` : ''})`;
}

/** Explicação embaixo da tabela "Quanto está saindo por cabeça" (a mesma da tela e do PDF). */
export function notaQuantoSai(n: ContaNutricao, gmdUltimoOuTotal: number | null, rendimento: number): string {
  return [
    n.comLancada ? `Diária da nutrição: tudo o que o lote gastou com nutrição (${n.tratos ? 'tratos marcados e ' : ''}nutrição lançada) dividido pelas cabeças de cada dia desde a entrada.`
      : n.diaria == null ? 'Sem dieta no lote: a nutrição fica zerada.' : n.diariaReal ? `Diária da nutrição pela média de ${n.tratos} trato(s) marcado(s).` : 'Diária da nutrição prevista pela fórmula (marque os tratos para ver o real).',
    'O gasto até hoje é só o que já foi lançado (tratos marcados, nutrição lançada, mão de obra e demais gastos), dividido pelas cabeças que passaram pelo lote.',
    'Mão de obra: o que foi lançado no lote e os salários divididos por cabeça. Demais gastos: vacinas, remédios, pasto, frete e os gastos gerais da fazenda divididos por cabeça.',
    'A diária, a @ e o gasto geral não contam a compra do gado.',
    n.quanto?.arroba.geral == null ? 'Para o custo da @, pese o lote duas vezes ou ponha a meta de GMD.' : `A @ é pelo GMD ${gmdUltimoOuTotal != null ? 'do último período' : 'da meta'} (${fmtGmd(n.gmd)}) e rendimento de ${fmtNum(rendimento * 100, 0)}%.`,
  ].join(' ');
}

// ---------- PDF ----------

export interface EntradaPdfLote {
  lote: Lote;
  fazenda?: string | null;
  /** Módulo › piquete onde o lote está. */
  local?: string | null;
  resumo: Resumo;
  projecao: Projecao | null;
  alertas: Alerta[];
  pontos: PontoPeso[];
  /** Pesagens do lote (data, peso médio e cabeças pesadas). */
  pesagens: { data: string; pesoMedio: number; qtdPesada: number; criadoEm?: number }[];
  config: { precoArroba: number; rendimento: number };
  nutricao: ContaNutricao;
  /** Quem não vê dinheiro (vaqueiro) recebe o PDF sem nenhum valor em R$. */
  veDinheiro: boolean;
  precoMinimo?: { m: PrecoMinimo } | null;
  custoFases?: CustosDasFases | null;
  /** Gastos antes e depois de acrescentar animais (só quem vê dinheiro). */
  antesDepois?: AntesDepois | null;
}

const lista = (titulo: string, itens: ([string, string] | null | false | undefined)[], nota?: string): Tabela =>
  ({ titulo, cabecalho: ['', ''], linhas: itens.filter((x): x is [string, string] => !!x), larguras: [3, 2], nota });
const gmdCurto = (v: number | null | undefined) => (v == null ? '—' : fmtGmd(v).replace(' kg/dia', ''));
const nomeFase = (f: string) => (f ? nomeCurtoFase(f as Lote['fase']) : 'Lote');

/** O PDF com tudo o que a aba Resumo do lote mostra, na mesma ordem. */
export function pdfResumoLote(e: EntradaPdfLote, hoje: string): RelatorioSimulacao {
  const { lote, resumo: r, projecao: p, config, nutricao: n, veDinheiro } = e;
  const blocos: Bloco[] = [];
  const alvo = pesoAlvoDoLote(lote);

  // Dados do lote (a linha de cima da tela, uma informação por linha)
  blocos.push(lista('Dados do lote', [
    ['Fase', FASES[lote.fase]],
    ['Sexo', SEXOS[lote.sexo]],
    ['Cabeças', `${lote.qtdCabecas}${lote.entradas?.length ? ` (${lote.entradas.reduce((t, x) => t + x.cabecas, 0)} acrescentadas depois do começo)` : ''}`],
    ['Controle', lote.controle === 'individual' ? 'Por animal (brinco)' : 'Pelo lote (peso médio)'],
    ['Entrada', fmtData(lote.dataEntrada)],
    lote.encerrado ? ['Situação', `Encerrado${lote.dataSaida ? ` em ${fmtData(lote.dataSaida)}` : ''}`] : null,
    e.fazenda ? ['Fazenda', e.fazenda] : null,
    e.local ? ['Piquete', e.local] : null,
    lote.gmdMeta ? ['Meta de GMD', fmtGmd(lote.gmdMeta)] : null,
    alvo ? ['Peso alvo', fmtKg(alvo, 0)] : null,
    ['Dieta', n.formulaNome ?? (n.temDieta ? 'Dieta removida' : 'Sem dieta definida')],
  ]));

  // Avisos do lote, como na tela
  for (const a of e.alertas) blocos.push({ tipo: 'texto', titulo: semEmoji(a.titulo), texto: semEmoji(a.texto), nivel: a.nivel });

  // Cartões de cima
  const desvio = desvioMeta(r.gmdUltimo ?? r.gmdTotal, lote.gmdMeta);
  const dias1 = diasArrobaDoLote(r.gmdUltimo, r.gmdTotal, lote.gmdMeta, config.rendimento);
  const t1 = textoDiasArroba(dias1, config.rendimento);
  const itens: { rotulo: string; valor: string; sub?: string; ruim?: boolean }[] = [
    { rotulo: 'Peso atual (médio)', valor: fmtKg(r.pesoAtual), sub: r.dataUltima ? `em ${fmtData(r.dataUltima)}` : undefined },
    { rotulo: 'GMD último período', valor: fmtGmd(r.gmdUltimo), sub: desvio != null ? `${fmtPct(desvio)} da meta` : undefined, ruim: desvio != null && desvio <= -0.1 },
    { rotulo: 'GMD desde a entrada', valor: fmtGmd(r.gmdTotal), sub: r.diasAcompanhados ? `${r.diasAcompanhados} dias` : undefined },
    { rotulo: 'Ganho total', valor: fmtKg(r.ganhoTotal), sub: 'por cabeça' },
    { rotulo: 'Arrobas por cabeça', valor: r.pesoAtual ? `${fmtNum(arrobas(r.pesoAtual), 1)} @` : '—', sub: 'carcaça, rendimento 50%' },
    { rotulo: 'Dias para ganhar 1@', valor: t1.valor, sub: t1.sub, ruim: t1.semGanho },
    usaPesoAlvo(lote.fase)
      ? {
        rotulo: `Previsão ${lote.pesoAlvo ?? '—'} kg`, valor: p == null ? '—' : p.jaAtingiu ? 'Atingiu' : fmtData(p.dataPrevista),
        sub: p && !p.jaAtingiu ? `faltam ${p.diasFaltando} dias (GMD ${p.origemGmd === 'meta' ? 'da meta' : p.origemGmd === 'ultimo' ? 'do último período' : 'médio'})` : undefined,
      }
      : { rotulo: 'Dias no lote', valor: String(Math.max(0, diasEntre(lote.dataEntrada, lote.encerrado && lote.dataSaida ? lote.dataSaida : hoje))), sub: `desde ${fmtData(lote.dataEntrada)}` },
  ];
  if (veDinheiro && e.precoMinimo) {
    const m = e.precoMinimo.m;
    itens.push(m.jaSePagou
      ? { rotulo: 'Preço mínimo de venda', valor: 'Já se pagou', sub: 'as vendas cobriram os gastos' }
      : { rotulo: 'Preço mínimo de venda', valor: m.porArroba != null ? `${rs(m.porArroba)}/@` : rs(m.porCabeca, 0), sub: m.porArroba != null ? `${rs(m.porCabeca, 0)} por cabeça` : 'por cabeça (pese o lote para ver por @)' });
  }
  blocos.push({ tipo: 'indicadores', titulo: 'Como o lote está', itens });

  // RIP perto do peso alvo: hora de passar para a TIP
  if (!lote.encerrado && lote.fase === 'rip' && lote.pesoAlvo && r.pesoAtual != null && r.pesoAtual >= lote.pesoAlvo * 0.95) {
    const prox = nomeCurtoFase(PROXIMA_FASE[lote.fase]);
    blocos.push({ tipo: 'texto', nivel: 'atencao', titulo: `Hora de passar para a ${prox}?`, texto: `O lote está com ${fmtKg(r.pesoAtual)}, perto do peso alvo de ${fmtKg(lote.pesoAlvo)}.` });
  }

  // Nutrição
  if (!n.temDieta) blocos.push({ tipo: 'texto', titulo: 'Nutrição', texto: `Sem dieta definida.${veDinheiro && n.nutLancada > 0.005 ? ` Nutrição lançada: ${rs(n.nutLancada)}.` : ''}` });
  else {
    blocos.push(lista('Nutrição', [
      ['Dieta', n.formulaNome ?? 'Dieta removida'],
      n.formulaNome ? ['Consumo', textoConsumo(n)] : null,
      n.formulaNome ? ['Por cabeça hoje', `${fmtNum(n.kgCab, 2)} kg/dia`] : null,
      n.formulaNome && n.kgLoteHoje > 0 ? ['Para o lote hoje', `${fmtNum(n.kgLoteHoje, 0)} kg`] : null,
      ['Já fornecido', `${fmtNum(n.kgTotal, 0)} kg`],
      veDinheiro ? ['Gasto com trato', rs(n.custoTotal)] : null,
      veDinheiro ? ['Gasto com trato por cabeça', rs(n.porCabeca)] : null,
      veDinheiro && n.nutLancada > 0.005 ? ['Nutrição lançada (fora do trato)', rs(n.nutLancada)] : null,
    ]));
    if (veDinheiro && n.maisCaraQueArroba) {
      blocos.push({ tipo: 'texto', nivel: 'ruim', titulo: 'Nutrição mais cara que a arroba', texto: `Cada @ produzida custa ${rs(n.custoArroba)} só de trato, acima do preço de ${rs(config.precoArroba, 0)}. Reveja a fórmula ou o GMD.` });
    }
  }

  // Quanto está saindo por cabeça (só quem vê dinheiro)
  const q = veDinheiro ? n.quanto : null;
  if (q) {
    const dias = `${q.ateHoje.dias} dia${q.ateHoje.dias === 1 ? '' : 's'} no lote`;
    blocos.push({
      titulo: 'Quanto está saindo por cabeça', cabecalho: ['', 'Só nutrição', 'Geral'], larguras: [3, 2, 2],
      linhas: [
        ['Diária por cabeça (por dia)', rs(q.diaria.nutricao), rs(q.diaria.geral)],
        [`Custo da @ produzida (@ a ${rs(config.precoArroba, 0)})`, rs(q.arroba.nutricao), rs(q.arroba.geral)],
        [`Gasto até hoje por cabeça (${dias})`, rs(q.ateHoje.nutricaoCab), rs(q.ateHoje.geralCab)],
        ['Gasto até hoje do lote (todas as cabeças)', rs(q.ateHoje.nutricao, 0), rs(q.ateHoje.geral, 0)],
      ],
    });
    blocos.push(lista('O geral por cabeça por dia', [
      ['Nutrição', rs(q.diaria.nutricao)],
      ['Mão de obra', rs(q.diaria.maoDeObra)],
      ['Demais gastos', rs(q.diaria.demais)],
      ['Total por dia', rs(q.diaria.geral)],
    ], notaQuantoSai(n, r.gmdUltimo ?? r.gmdTotal, config.rendimento)));
    if (q.ateHoje.geralCab != null) {
      const total = (q.ateHoje.compraCab ?? 0) + q.ateHoje.geralCab;
      const media = lote.entradas?.length ? ' (média do lote)' : '';
      blocos.push(q.ateHoje.compraCab != null
        ? { tipo: 'texto', titulo: `Total que cada cabeça já custou até hoje${media}: ${rs(total, 0)}`, texto: `Compra ${rs(q.ateHoje.compraCab, 0)} + gastos ${rs(q.ateHoje.geralCab, 0)}.` }
        : { tipo: 'texto', nivel: 'atencao', titulo: `Total que cada cabeça já custou até hoje${media}: ${rs(total, 0)}`, texto: 'Sem a compra do gado: lance a compra do lote para ela entrar no total.' });
    }
    if (!n.temOutros) blocos.push({ tipo: 'texto', nivel: 'atencao', titulo: 'Só tem nutrição até agora', texto: 'Lance a mão de obra e os outros gastos deste lote para o geral ficar certo.' });
  }

  // Curva de crescimento
  blocos.push({ tipo: 'curva', titulo: 'Curva de crescimento', pontos: e.pontos, gmdMeta: lote.gmdMeta, pesoAlvo: alvo, projecao: p });

  // Pesagens (a mais nova primeiro), com o GMD de cada período
  if (e.pesagens.length) {
    const per = periodos(e.pontos);
    const ord = [...e.pesagens].sort((a, b) => b.data.localeCompare(a.data) || (b.criadoEm ?? 0) - (a.criadoEm ?? 0));
    blocos.push({
      titulo: `Pesagens (${e.pesagens.length})`, cabecalho: ['Data', 'Peso médio (kg)', 'GMD (kg/dia)', 'Cabeças pesadas'], larguras: [2, 2, 2, 2],
      linhas: ord.map((pe) => [fmtData(pe.data), fmtNum(pe.pesoMedio, 1), gmdCurto(per.find((x) => x.ate.data === pe.data)?.gmd), String(pe.qtdPesada)]),
      nota: 'GMD calculado entre cada pesagem e a anterior.',
    });
  }

  // lote encerrado: a última fase vai até a saída, não até hoje
  const saida = lote.encerrado && lote.dataSaida ? lote.dataSaida : null;
  const ateFim = (fim: string | null, curto = false) => (fim ? fmtData(fim) : saida ? fmtData(saida) : 'hoje').slice(0, curto && (fim || saida) ? 5 : undefined);

  // Fases do lote (RIP, TIP...)
  if ((lote.fases?.length ?? 0) > 0) {
    // a fase atual come a dieta de hoje (o histórico só guarda a dieta das fases que já acabaram)
    const trechos = trechosDeFase(lote, e.pontos, hoje).map((t) => (!t.fim && !t.dieta && n.formulaNome ? { ...t, dieta: n.formulaNome } : t));
    const comDieta = trechos.some((t) => t.dieta);
    blocos.push({
      titulo: 'Fases do lote',
      cabecalho: ['Fase', 'Período', ...(comDieta ? ['Dieta'] : []), 'Dias', 'Peso (kg)', 'Ganho (kg)', 'GMD'],
      larguras: comDieta ? [0.8, 2.2, 2.2, 0.7, 1.4, 1, 0.9] : [1, 2.6, 0.8, 1.6, 1.1, 1],
      linhas: trechos.map((t) => [
        nomeCurtoFase(t.fase),
        `${fmtData(t.inicio)} a ${ateFim(t.fim)}`,
        ...(comDieta ? [t.dieta ?? ''] : []),
        String(t.dias),
        `${t.pesoInicio != null ? fmtNum(t.pesoInicio, 0) : '—'} a ${t.pesoFim != null ? fmtNum(t.pesoFim, 0) : '—'}`,
        t.ganho != null ? fmtNum(t.ganho, 0) : '—',
        gmdCurto(t.gmd),
      ]),
      nota: 'Peso médio no começo e no fim de cada fase. GMD em kg/dia. A fase atual vai até a última pesagem.',
    });
  }

  // Quanto custou cada fase (só quem vê dinheiro)
  const c = veDinheiro ? e.custoFases : null;
  if (c?.fases.length) {
    const fs = c.fases;
    const linha = (rotulo: string, v: (f: CustoFase) => string) => [rotulo, ...fs.map(v)];
    const temMeta = fs.some((f) => f.gmdDaMeta);
    blocos.push({
      tipo: 'indicadores', titulo: 'Quanto custou cada fase',
      itens: fs.map((f) => ({ rotulo: `${nomeFase(f.fase)} ${f.fim || saida ? 'custou' : 'até hoje'}`, valor: rs(f.geral, 0), sub: `${rs(f.porCabeca.geral, 0)} por cabeça · ${f.dias} dia${f.dias === 1 ? '' : 's'}` })),
    });
    blocos.push({
      titulo: '', cabecalho: ['', ...fs.map((f) => nomeFase(f.fase))], larguras: [3, ...fs.map(() => 1.6)],
      linhas: [
        linha('Período', (f) => `${fmtData(f.inicio).slice(0, 5)} a ${ateFim(f.fim, true)}`),
        linha('Nutrição', (f) => rs(f.nutricao, 0)),
        linha('Mão de obra', (f) => rs(f.maoDeObra, 0)),
        linha('Demais gastos', (f) => rs(f.demais, 0)),
        linha('Total da fase', (f) => rs(f.geral, 0)),
        linha('Por cabeça (total ÷ cabeças)', (f) => rs(f.porCabeca.geral, 0)),
        linha('Diária por cabeça, só nutrição', (f) => rs(f.diaria.nutricao)),
        linha('Diária por cabeça, geral', (f) => rs(f.diaria.geral)),
        linha('Custo da @ produzida, só nutrição', (f) => rs(f.arroba.nutricao)),
        linha('Custo da @ produzida, geral', (f) => rs(f.arroba.geral)),
        linha('GMD (kg/dia)', (f) => (f.gmd != null ? `${gmdCurto(f.gmd)}${f.gmdDaMeta ? '*' : ''}` : '—')),
      ],
      nota: 'Cada gasto entra na fase em que foi lançado: até a véspera da mudança é da fase anterior; do dia da mudança em diante, da fase nova. '
        + 'Nutrição: os tratos marcados e a nutrição lançada à mão (ração, sal, suplemento fora do trato). A diária da nutrição é a média dos tratos marcados na fase; com nutrição lançada, tudo o que a fase gastou com nutrição dividido pelas cabeças de cada dia. '
        + `O custo da @ usa o GMD de cada fase e rendimento de ${Math.round(config.rendimento * 100)}%`
        + `${temMeta ? ' (* fase atual ainda sem duas pesagens: usa a meta de GMD)' : ''}. Não entram a compra do gado nem o custo de oportunidade.`,
    });
    blocos.push(c.compra > 0
      ? { tipo: 'texto', titulo: `Compra do gado: ${rs(c.compra, 0)}`, texto: `${rs(c.compraCab, 0)} por cabeça. Fica fora das fases. ${nomeFase(fs[0].fase)} com a compra: ${rs(c.compra + fs[0].geral, 0)}. Somando as fases: ${rs(c.total.geral, 0)}; com a compra: ${rs(c.total.geral + c.compra, 0)}.` }
      : { tipo: 'texto', titulo: 'Compra do gado', texto: `Ainda não lançada. Somando as fases: ${rs(c.total.geral, 0)}.` });
  }

  // Animais acrescentados e os gastos antes × depois
  const ents = [...(lote.entradas ?? [])].sort((a, b) => a.data.localeCompare(b.data) || a.criadoEm - b.criadoEm);
  if (ents.length) {
    blocos.push({
      titulo: 'Animais acrescentados', cabecalho: ['Data', 'Cabeças', 'Lote', 'Peso médio (kg)', 'De onde'], larguras: [1.3, 1, 1.3, 1.4, 2.4],
      linhas: ents.map((x) => [fmtData(x.data), `+${x.cabecas}`, `${x.cabecasAntes} a ${x.cabecasAntes + x.cabecas}`, x.pesoMedio ? fmtNum(x.pesoMedio, 0) : '—', semEmoji(x.origem ?? '')]),
      nota: lote.controle === 'lote' ? 'O peso que os animais novos trouxeram não conta como ganho no GMD.' : undefined,
    });
  }
  const ad = veDinheiro ? e.antesDepois : null;
  if (ad?.periodos.length) {
    const ps = ad.periodos;
    const linha = (rotulo: string, v: (f: CustoFase) => string) => [rotulo, ...ps.map(v)];
    blocos.push({
      tipo: 'indicadores', titulo: 'Antes e depois de acrescentar animais',
      itens: ad.grupos.map((g) => ({
        rotulo: nomeGrupo(g), valor: rs(g.totalCab ?? g.gastoCab.geral, 0),
        sub: g.totalCab != null ? `por cabeça: compra ${rs(g.compraCab, 0)} + gastos ${rs(g.gastoCab.geral, 0)}` : 'gastos por cabeça, sem a compra',
      })),
    });
    blocos.push({
      titulo: '', cabecalho: ['', ...ps.map((f, i) => nomePeriodo(f, i))], larguras: [3, ...ps.map(() => 1.6)],
      linhas: [
        linha('Período', (f) => `${fmtData(f.inicio).slice(0, 5)} a ${ateFim(f.fim, true)}`),
        linha('Cabeças (média)', (f) => fmtNum(f.cabecas, 0)),
        linha('Nutrição', (f) => rs(f.nutricao, 0)),
        linha('Mão de obra', (f) => rs(f.maoDeObra, 0)),
        linha('Demais gastos', (f) => rs(f.demais, 0)),
        linha('Total do período', (f) => rs(f.geral, 0)),
        linha('Por cabeça (total ÷ cabeças)', (f) => rs(f.porCabeca.geral, 0)),
        linha('Diária por cabeça, só nutrição', (f) => rs(f.diaria.nutricao)),
        linha('Diária por cabeça, geral', (f) => rs(f.diaria.geral)),
        linha('Custo da @ produzida, só nutrição', (f) => rs(f.arroba.nutricao)),
        linha('Custo da @ produzida, geral', (f) => rs(f.arroba.geral)),
        linha('GMD (kg/dia)', (f) => (f.gmd != null ? `${gmdCurto(f.gmd)}${f.gmdDaMeta ? '*' : ''}` : '—')),
      ],
      nota: NOTA_ANTES_DEPOIS(config.rendimento, ps.some((f) => f.gmdDaMeta)),
    });
  }

  if (lote.obs?.trim()) blocos.push({ tipo: 'texto', titulo: 'Observações', texto: semEmoji(lote.obs) });

  blocos.push({ tipo: 'texto', texto: `Feito no app BoiForteApp em ${fmtData(hoje)}. São os mesmos números da aba Resumo do lote${veDinheiro ? '' : ' (sem os valores em dinheiro)'}.` });

  return {
    titulo: `Resumo do lote: ${lote.nome}`,
    nomeArquivo: nomeArquivo('resumo-do-lote', lote.nome, hoje),
    rotuloData: 'resumo de',
    blocos,
  };
}
