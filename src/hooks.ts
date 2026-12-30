import { useLiveQuery } from 'dexie-react-hooks';
import { db, pontosDoLote, type Lote, type Pesagem } from './db';
import { projetar, resumo, type Projecao, type Resumo } from './calc';
import { alertasDoLote, type Alerta } from './alertas';
import { hojeISO, somaDias } from './calc';
import { pesoAlvoDoLote, trechosDeFase } from './fases';

export interface LoteInfo {
  lote: Lote;
  pesagens: Pesagem[];
  resumo: Resumo;
  projecao: Projecao | null;
  alertas: Alerta[];
}

export function montarInfo(lote: Lote, pesagens: Pesagem[], hoje = hojeISO()): LoteInfo {
  const pontos = pontosDoLote(pesagens, lote);
  const alvo = pesoAlvoDoLote(lote); // na Cria não tem: sem previsão de saída nem aviso de peso alvo
  return {
    lote,
    pesagens,
    resumo: resumo(pontos),
    projecao: alvo ? projetar(pontos, alvo, lote.gmdMeta) : null,
    alertas: alertasDoLote({ ...lote, pesoAlvo: alvo }, pontos, hoje),
  };
}

/** Todos os lotes com seus indicadores calculados, atualizando sozinho. */
export function useLotesInfo(incluirEncerrados = false): LoteInfo[] | undefined {
  return useLiveQuery(async () => {
    const lotes = await db.lotes.toArray();
    const pes = await db.pesagens.toArray();
    return lotes
      .filter((l) => incluirEncerrados || !l.encerrado)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))
      .map((l) => montarInfo(l, pes.filter((p) => p.loteId === l.id)));
  }, [incluirEncerrados]);
}

// ---------- Escala de fornecimento ----------
import { calcularFormula, custoKgDaFormula, type ResultadoFormula } from './nutricao';
import { cabecasDoTrato, contaTrato, dietaNoDia, type ContaTrato } from './trato';
import { situacao, type SituacaoEstoque } from './estoque';
import type { Formula, Fornecimento, Ingrediente, Venda } from './db';

export interface LinhaEscala {
  lote: Lote;
  formula: Formula | null;
  resultado: ResultadoFormula | null;
  pesoRef: number | null;
  consumoPctPV: number;
  /** a conta inteira (peso, consumo, matéria seca, cabeças), para a tela explicar de onde veio o número */
  conta: ContaTrato;
  kgCab: number;
  kgTotal: number;
  custoPrevisto: number;
  fornecimento: Fornecimento | null;
}

/** Monta a escala de um dia: quanto cada lote deve receber, já ajustado pelo peso estimado. */
export function montarEscala(lotes: Lote[], pesagens: Pesagem[], formulas: Formula[], ingredientes: Ingrediente[], fornecimentos: Fornecimento[], data: string, vendas: Venda[] = []): LinhaEscala[] {
  return lotes
    .filter((l) => !l.encerrado && l.dataEntrada <= data)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))
    .map((lote) => {
      const { formula, consumoLote } = dietaNoDia(lote, data, formulas);
      const resultado = formula ? calcularFormula(formula.itens, ingredientes) : null;
      const conta = contaTrato({
        // num dia passado: sem os animais acrescentados depois dele e com os que só saíram depois
        pontos: pontosDoLote(pesagens.filter((p) => p.loteId === lote.id), lote), data, gmdMeta: lote.gmdMeta, cabecas: cabecasDoTrato(lote, data, vendas),
        consumoLote, consumoFormula: formula?.consumoPctPV, tipo: formula?.tipo, resultado,
      });
      const { kgCab, kgTotal, consumoPctPV } = conta;
      const custoKg = formula ? custoKgDaFormula(formula, resultado) : 0;
      return {
        lote, formula, resultado, pesoRef: conta.peso?.peso ?? null, consumoPctPV, conta, kgCab, kgTotal, custoPrevisto: kgTotal * custoKg,
        fornecimento: fornecimentos.find((f) => f.loteId === lote.id && f.data === data) ?? null,
      };
    });
}

export function useEscala(data: string): LinhaEscala[] | undefined {
  return useLiveQuery(async () => {
    const [lotes, pesagens, formulas, ingredientes, fornecimentos, vendas] = await Promise.all([
      db.lotes.toArray(), db.pesagens.toArray(), db.formulas.toArray(), db.ingredientes.toArray(), db.fornecimentos.where('data').equals(data).toArray(), db.vendas.toArray(),
    ]);
    return montarEscala(lotes, pesagens, formulas, ingredientes, fornecimentos, data, vendas);
  }, [data]);
}

/** Um dia com trato em aberto: lotes com dieta que ainda não tiveram o trato marcado. */
export interface DiaEmAberto {
  data: string;
  /** em aberto e com a conta do app (dá para marcar com a quantidade calculada) */
  abertos: LinhaEscala[];
  /** em aberto, mas sem a conta (sem pesagem, sem consumo...): precisa resolver no lote antes */
  semConta: LinhaEscala[];
  /** lotes com dieta nesse dia (feitos + em aberto) */
  comDieta: number;
  kg: number;
  custo: number;
}

/** Quantos dias para trás a busca de tratos em aberto olha. */
export const DIAS_BUSCA_ABERTOS = [7, 15, 30] as const;

/**
 * Dias com trato em aberto, do mais novo para o mais antigo, olhando `dias` dias até `ate` (inclusive).
 * Mesma conta da tela do dia (montarEscala): peso estimado no dia × consumo × cabeças.
 */
export function diasEmAberto(lotes: Lote[], pesagens: Pesagem[], formulas: Formula[], ingredientes: Ingrediente[], fornecimentos: Fornecimento[], ate: string, dias: number, vendas: Venda[] = []): DiaEmAberto[] {
  const porDia = new Map<string, Fornecimento[]>();
  for (const f of fornecimentos) porDia.set(f.data, [...(porDia.get(f.data) ?? []), f]);
  const out: DiaEmAberto[] = [];
  for (let i = 0; i < dias; i++) {
    const data = somaDias(ate, -i);
    const comDieta = montarEscala(lotes, pesagens, formulas, ingredientes, porDia.get(data) ?? [], data, vendas).filter((l) => l.formula);
    const emAberto = comDieta.filter((l) => !l.fornecimento);
    if (!emAberto.length) continue;
    const abertos = emAberto.filter((l) => !l.conta.falta && l.pesoRef);
    out.push({
      data, abertos, semConta: emAberto.filter((l) => !abertos.includes(l)), comDieta: comDieta.length,
      kg: abertos.reduce((s, l) => s + l.kgTotal, 0), custo: abertos.reduce((s, l) => s + l.custoPrevisto, 0),
    });
  }
  return out;
}

/**
 * Só os tratos em aberto de um lote (filtro da tela do Trato). Sem lote escolhido, devolve a lista inteira.
 * Dias em que esse lote não ficou em aberto saem; kg e custo do dia passam a ser só os do lote.
 */
export function abertosDoLote(dias: DiaEmAberto[], loteId: number | null): DiaEmAberto[] {
  if (loteId == null) return dias;
  const out: DiaEmAberto[] = [];
  for (const d of dias) {
    const abertos = d.abertos.filter((l) => l.lote.id === loteId);
    const semConta = d.semConta.filter((l) => l.lote.id === loteId);
    if (!abertos.length && !semConta.length) continue;
    out.push({
      data: d.data, abertos, semConta, comDieta: 1,
      kg: abertos.reduce((s, l) => s + l.kgTotal, 0), custo: abertos.reduce((s, l) => s + l.custoPrevisto, 0),
    });
  }
  return out;
}

/** Tratos em aberto nos últimos `dias` dias até hoje, atualizando sozinho. fazenda: só os lotes dela. */
export function useDiasEmAberto(dias: number, hoje = hojeISO(), fazenda: number | null = null): DiaEmAberto[] | undefined {
  return useLiveQuery(async () => {
    const desde = somaDias(hoje, -(dias - 1));
    const [lotes, pesagens, formulas, ingredientes, fornecimentos, vendas] = await Promise.all([
      db.lotes.toArray(), db.pesagens.toArray(), db.formulas.toArray(), db.ingredientes.toArray(), db.fornecimentos.where('data').between(desde, hoje, true, true).toArray(), db.vendas.toArray(),
    ]);
    return diasEmAberto(lotes.filter((l) => !fazenda || l.propriedadeId === fazenda), pesagens, formulas, ingredientes, fornecimentos, hoje, dias, vendas);
  }, [dias, hoje, fazenda]);
}

/**
 * O trato da linha para gravar. `kgFornecido` é o que a pessoa confirmou (digitou ou deixou como veio);
 * sem ele, vale a quantidade da conta do app. O previsto fica gravado à parte, só para comparar.
 */
export function fornecimentoDaConta(l: LinhaEscala, data: string, kgFornecido?: number) {
  const kg = kgFornecido ?? Math.round(l.kgTotal * 10) / 10;
  return { loteId: l.lote.id!, formulaId: l.formula?.id, data, kgFornecido: kg, kgPrevisto: Math.round(l.kgTotal * 100) / 100, cabecas: l.conta.cabecas, pesoRef: Math.round((l.pesoRef ?? 0) * 10) / 10 };
}

export interface ItemEstoque { tipo: 'insumo' | 'mistura'; id: number; nome: string; precoKg: number; situacao: SituacaoEstoque; consumoPlanejado: number }

/** Situação de todos os estoques, usando a escala de hoje como consumo previsto. */
export function useEstoque(hoje = hojeISO()): ItemEstoque[] | undefined {
  return useLiveQuery(async () => {
    const [lotes, pesagens, formulas, ingredientes, movs] = await Promise.all([
      db.lotes.toArray(), db.pesagens.toArray(), db.formulas.toArray(), db.ingredientes.toArray(), db.movimentos.toArray(),
    ]);
    const escala = montarEscala(lotes, pesagens, formulas, ingredientes, [], hoje);
    const planIng = new Map<number, number>();
    const planMist = new Map<number, number>();
    for (const l of escala) {
      if (!l.formula || !l.resultado) continue;
      if (l.formula.modo === 'batida') planMist.set(l.formula.id!, (planMist.get(l.formula.id!) ?? 0) + l.kgTotal);
      else for (const i of l.resultado.inclusao) planIng.set(i.ingredienteId, (planIng.get(i.ingredienteId) ?? 0) + (l.kgTotal * i.pct) / 100);
    }
    const out: ItemEstoque[] = [];
    for (const f of formulas.filter((x) => x.modo === 'batida')) {
      const m = movs.filter((x) => x.formulaId === f.id);
      const plan = planMist.get(f.id!) ?? 0;
      out.push({ tipo: 'mistura', id: f.id!, nome: f.nome, precoKg: custoKgDaFormula(f, calcularFormula(f.itens, ingredientes)), consumoPlanejado: plan, situacao: situacao(m, hoje, f.diasAlerta ?? 7, plan) });
    }
    for (const g of ingredientes) {
      const m = movs.filter((x) => x.ingredienteId === g.id);
      const plan = planIng.get(g.id!) ?? 0;
      if (!m.length && !plan) continue; // insumo sem uso nem estoque não aparece
      out.push({ tipo: 'insumo', id: g.id!, nome: g.nome, precoKg: g.preco, consumoPlanejado: plan, situacao: situacao(m, hoje, g.diasAlerta ?? 7, plan) });
    }
    const ordem = { ruim: 0, atencao: 1, bom: 2, parado: 3 } as const;
    return out.sort((a, b) => ordem[a.situacao.nivel] - ordem[b.situacao.nivel] || a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [hoje]);
}

// ---------- Financeiro e análise dos lotes ----------
import { custosAntesDepois, custosPorFase, dreLote, ehNutricao, folhaComoFixos, ratear, recorteDaFazenda, variacao, type AntesDepois, type CustoFixoFin, type CustosDasFases, type DreLote, type LoteFin, type PeriodoFase } from './financeiro';
import { emCarencia, pendenciasSanidade, liberacaoAbate } from './sanidade';
import { lerConfigFin, lerConfig as lerConfigMercado } from './db';
import type { Lancamento, CustoFixo, EventoSanitario, Lembrete, Animal, Funcionario, Grupo } from './db';
import { eventosSanidadeAtivos } from './sanidade';
import { ativoCria, cabecas } from './cria';
import { sanidadeDaFazenda } from './fazendas';

export interface Tudo {
  lotes: Lote[]; pesagens: Pesagem[]; formulas: Formula[]; ingredientes: Ingrediente[]; fornecimentos: Fornecimento[];
  lancamentos: Lancamento[]; custosFixos: CustoFixo[]; vendas: Venda[]; sanidade: EventoSanitario[]; lembretes: Lembrete[];
  movimentos: { data: string; valor?: number; tipo: string; origem: string }[]; animais: Animal[]; funcionarios: Funcionario[]; grupos: Grupo[];
  /** só a mão de obra de bater a ração é usada aqui (sai do caixa no dia da batida) */
  batidas?: { data: string; maoDeObra?: number }[];
  precoArroba: number; rendimento: number; oportunidadeMes: number; comissaoVenda: number;
}

export async function carregarTudo(): Promise<Tudo> {
  const [lotes, pesagens, formulas, ingredientes, fornecimentos, lancamentos, custosFixos, vendas, sanidade, lembretes, movimentos, animais, funcionarios, m, f] = await Promise.all([
    db.lotes.toArray(), db.pesagens.toArray(), db.formulas.toArray(), db.ingredientes.toArray(), db.fornecimentos.toArray(),
    db.lancamentos.toArray(), db.custosFixos.toArray(), db.vendas.toArray(), db.sanidade.toArray(), db.lembretes.toArray(), db.movimentos.toArray(), db.animais.toArray(),
    db.funcionarios.toArray(), lerConfigMercado(), lerConfigFin(),
  ]);
  const grupos = await db.grupos.toArray();
  const batidas = await db.batidas.toArray();
  return { lotes, pesagens, formulas, ingredientes, fornecimentos, lancamentos, custosFixos, vendas, sanidade, lembretes, movimentos, animais, funcionarios, grupos, batidas, ...m, ...f };
}

/** O que saiu do caixa com ração: compra de insumo e a mão de obra paga para bater. */
export function saidasComRacao(t: Pick<Tudo, 'movimentos' | 'batidas'>): { data: string; valor: number }[] {
  return [
    ...t.movimentos.filter((m) => m.origem === 'compra' && m.valor).map((m) => ({ data: m.data, valor: m.valor! })),
    ...(t.batidas ?? []).filter((b) => b.maoDeObra).map((b) => ({ data: b.data, valor: b.maoDeObra! })),
  ];
}

export function useTudo(): Tudo | undefined {
  return useLiveQuery(carregarTudo);
}

/** O lote como as contas de dinheiro precisam (com as entradas de animais, para as cabeças de cada dia). */
export function paraFin(l: Lote): LoteFin {
  return { id: l.id!, nome: l.nome, dataEntrada: l.dataEntrada, qtdCabecas: l.qtdCabecas, encerrado: l.encerrado, dataSaida: l.dataSaida, entradas: l.entradas, propriedadeId: l.propriedadeId };
}

export interface AnaliseLote { info: LoteInfo; dre: DreLote; liberacao: { data: string; produto: string } | null }

/** DRE de todos os lotes até uma data (rateio dos indiretos incluído). */
export function analisarLotes(t: Tudo, ate = hojeISO()): AnaliseLote[] {
  const loteFin = t.lotes.map(paraFin);
  // O rebanho da Cria entra no rateio como se fosse um lote a mais: assim os custos gerais e a folha
  // se dividem entre a Cria e os lotes pelas cabeças, sem a Cria ficar de graça.
  const todos = [...loteFin, ...lotesCria(t)];
  // Nutrição lançada como geral da fazenda: rateada por cabeça como os outros gastos gerais, mas entra como nutrição.
  const { gerais, nutricao } = separarNutricao(t.lancamentos);
  const rateio = ratear(todos, t.vendas, gerais, t.custosFixos, ate);
  const rateioNutricao = ratear(todos, t.vendas, nutricao, [], ate);
  const rateioFolha = ratear(todos, t.vendas, [], folhaComoFixos(t.funcionarios), ate);
  return t.lotes.map((l, i) => {
    // olhando um mês passado, a pesagem de depois ainda não existia
    const pes = t.pesagens.filter((p) => p.loteId === l.id && p.data <= ate);
    const dre = dreLote({
      lote: loteFin[i], pontos: pontosDoLote(pes, l), gmdMeta: l.gmdMeta, saidas: t.vendas, lancamentos: t.lancamentos,
      fornecimentos: t.fornecimentos, rateio: rateio.get(l.id!) ?? 0, rateioFolha: rateioFolha.get(l.id!) ?? 0,
      rateioNutricao: rateioNutricao.get(l.id!) ?? 0, precoArroba: t.precoArroba, rendimento: t.rendimento,
      taxaOportunidadeMes: t.oportunidadeMes, ate,
    });
    return { info: montarInfo(l, pes, ate), dre, liberacao: liberacaoAbate(t.sanidade, l.id!) };
  });
}

/**
 * Quanto custou cada fase do lote (RIP, TIP...): nutrição, mão de obra, demais gastos, diária e custo da @.
 * Lote que nunca mudou de fase: uma fase só (a atual). null: lote não encontrado.
 */
export function custosDasFasesDoLote(t: Tudo, loteId: number, ate = hojeISO(), gmdFaseAtual?: number | null): CustosDasFases | null {
  const l = t.lotes.find((x) => x.id === loteId);
  if (!l) return null;
  const loteFin = t.lotes.map(paraFin);
  const todos = [...loteFin, ...lotesCria(t)];
  const folha = folhaComoFixos(t.funcionarios);
  const { gerais, nutricao } = separarNutricao(t.lancamentos);
  const rateioAte = (d: string) => ({
    fixos: ratear(todos, t.vendas, gerais, t.custosFixos, d).get(loteId) ?? 0,
    folha: ratear(todos, t.vendas, [], folha, d).get(loteId) ?? 0,
    nutricao: ratear(todos, t.vendas, nutricao, [], d).get(loteId) ?? 0,
  });
  const trechos = trechosDeFase(l, pontosDoLote(t.pesagens.filter((p) => p.loteId === loteId), l), ate);
  const periodos: PeriodoFase[] = trechos.map((tr, i) => {
    const atual = i === trechos.length - 1;
    // a fase atual sem duas pesagens usa a meta de GMD do lote (é a meta da fase em que ele está)
    // gmdFaseAtual: a tela de mudar de fase já sabe o GMD com o peso do dia da mudança
    if (atual && gmdFaseAtual != null) return { fase: tr.fase, inicio: tr.inicio, gmd: gmdFaseAtual };
    const usaMeta = atual && tr.gmd == null && !!l.gmdMeta;
    return { fase: tr.fase, inicio: tr.inicio, gmd: usaMeta ? l.gmdMeta! : tr.gmd, gmdDaMeta: usaMeta };
  });
  return custosPorFase({
    lote: loteFin.find((x) => x.id === loteId)!, periodos, saidas: t.vendas, lancamentos: t.lancamentos,
    fornecimentos: t.fornecimentos, rateioAte, rendimento: t.rendimento, ate,
  });
}

/**
 * Gastos antes e depois de cada entrada de animais no lote, e quanto cada grupo (os do começo e os de cada entrada)
 * já custou por cabeça. null: lote sem entrada depois do primeiro dia.
 */
export function custosAntesDepoisDoLote(t: Tudo, loteId: number, ate = hojeISO()): AntesDepois | null {
  const l = t.lotes.find((x) => x.id === loteId);
  if (!l?.entradas?.length) return null;
  const loteFin = t.lotes.map(paraFin);
  const todos = [...loteFin, ...lotesCria(t)];
  const folha = folhaComoFixos(t.funcionarios);
  const { gerais, nutricao } = separarNutricao(t.lancamentos);
  const rateioAte = (d: string) => ({
    fixos: ratear(todos, t.vendas, gerais, t.custosFixos, d).get(loteId) ?? 0,
    folha: ratear(todos, t.vendas, [], folha, d).get(loteId) ?? 0,
    nutricao: ratear(todos, t.vendas, nutricao, [], d).get(loteId) ?? 0,
  });
  const pes = t.pesagens.filter((p) => p.loteId === loteId);
  const pontos = pontosDoLote(pes, l);
  return custosAntesDepois({
    lote: loteFin.find((x) => x.id === loteId)!, saidas: t.vendas, lancamentos: t.lancamentos, fornecimentos: t.fornecimentos,
    rateioAte, rendimento: t.rendimento, ate, pontos, gmdMeta: l.gmdMeta, lancamentosDoLote: t.lancamentos.filter((x) => x.loteId === loteId),
    pesoInicial: pontos.find((p) => p.data >= l.dataEntrada)?.peso ?? null,
  });
}

/** Separa a nutrição lançada à mão dos outros lançamentos (no rateio dos gerais ela entra como nutrição, não como "demais"). */
function separarNutricao<T extends { tipo: string; categoria: string }>(ls: T[]): { gerais: T[]; nutricao: T[] } {
  const gerais: T[] = [], nutricao: T[] = [];
  for (const l of ls) (ehNutricao(l) ? nutricao : gerais).push(l);
  return { gerais, nutricao };
}

/**
 * O rebanho da Cria como lotes para o rateio, um por fazenda: cabeças ativas hoje, desde o primeiro animal lançado.
 * O começo é o mesmo em todas: assim a divisão dos gastos de todas as fazendas dá o mesmo que com a Cria num lote só.
 * Os ids são negativos, para não bater com os dos lotes.
 */
export function lotesCria(t: Pick<Tudo, 'animais' | 'grupos'>): LoteFin[] {
  const cria = t.animais.filter(ativoCria);
  if (!cria.length) return [];
  const inicio = cria.map((a) => a.entrada ?? a.nascimento ?? hojeISO(new Date(a.criadoEm))).sort()[0];
  const dono = new Map(t.grupos.map((g) => [g.id, g.propriedadeId]));
  const cab = new Map<number | null, number>();
  for (const a of cria) { const f = dono.get(a.grupoId ?? undefined) ?? null; cab.set(f, (cab.get(f) ?? 0) + cabecas(a)); }
  return [...cab].map(([propriedadeId, qtdCabecas], i) => ({ id: -1 - i, nome: 'Cria', dataEntrada: inicio, qtdCabecas, propriedadeId }));
}

/**
 * O dinheiro de uma fazenda (ou de todas, sem fazenda) para o resultado do período e o fluxo de caixa.
 * O estoque é um só para todas: no caixa de uma fazenda a ração entra pelo que foi dado no trato dela, não pela compra.
 */
export function dinheiroDaFazenda(t: Tudo, fazenda: number | null, ate = hojeISO()) {
  const folha = folhaComoFixos(t.funcionarios);
  if (!fazenda) return { lancamentos: t.lancamentos, vendas: t.vendas, fornecimentos: t.fornecimentos, fixos: t.custosFixos as CustoFixoFin[], folha, racao: saidasComRacao(t) };
  const meus = new Set(t.lotes.filter((l) => l.propriedadeId === fazenda).map((l) => l.id));
  const fornecimentos = t.fornecimentos.filter((f) => meus.has(f.loteId));
  const r = recorteDaFazenda({
    fazenda, lotes: [...t.lotes.map(paraFin), ...lotesCria(t)], grupos: t.grupos, saidas: t.vendas,
    lancamentos: t.lancamentos, fixos: t.custosFixos, folha, ate,
  });
  return { ...r, vendas: t.vendas.filter((v) => meus.has(v.loteId)), fornecimentos, racao: fornecimentos.map((f) => ({ data: f.data, valor: f.custo })) };
}

/**
 * Custo da Cria num período: despesas lançadas nos grupos de manejo (inclui vacinas) + a parte da Cria
 * nos custos gerais, custos fixos e folha (rateio por cabeça-dia junto com os lotes). fazenda: só a Cria dela.
 */
export function custoCriaPeriodo(t: Tudo, de: string, ate: string, fazenda: number | null = null): { diretos: number; rateio: number; folha: number; total: number } {
  const dono = new Map(t.grupos.map((g) => [g.id, g.propriedadeId]));
  const diretos = t.lancamentos.filter((l) => l.tipo === 'despesa' && l.grupoId && (!fazenda || dono.get(l.grupoId) === fazenda) && l.data >= de && l.data <= ate).reduce((s, l) => s + l.valor, 0);
  const cria = lotesCria(t);
  const minha = cria.filter((c) => !fazenda || c.propriedadeId === fazenda);
  let rateio = 0, folha = 0;
  if (minha.length) {
    const loteFin = t.lotes.map(paraFin);
    const todos = [...loteFin, ...cria];
    const antes = somaDiasLocal(de, -1);
    const r = (lanc: typeof t.lancamentos, fixos: Parameters<typeof ratear>[3], d: string) => {
      const m = ratear(todos, t.vendas, lanc, fixos, d);
      return minha.reduce((s, c) => s + (m.get(c.id) ?? 0), 0);
    };
    rateio = r(t.lancamentos, t.custosFixos, ate) - r(t.lancamentos, t.custosFixos, antes);
    const fol = folhaComoFixos(t.funcionarios);
    folha = r([], fol, ate) - r([], fol, antes);
  }
  return { diretos, rateio, folha, total: diretos + rateio + folha };
}

/** Alertas que cruzam financeiro, sanidade e desempenho. fazenda: só os lotes, os grupos e as vacinas dela. */
export function alertasInteligentes(t: Tudo, hoje = hojeISO(), fazenda: number | null = null): Alerta[] {
  const out: Alerta[] = [];
  const atual = analisarLotes(t, hoje);
  const fimMesPassado = somaDiasLocal(hoje.slice(0, 8) + '01', -1);
  const passado = analisarLotes(t, fimMesPassado);
  for (const a of atual) {
    const l = a.info.lote;
    if (l.encerrado || (fazenda && l.propriedadeId !== fazenda)) continue;
    const antes = passado.find((p) => p.info.lote.id === l.id);
    const v = variacao(antes?.dre.custoArrobaProduzida ?? null, a.dre.custoArrobaProduzida);
    // só compara depois de 45 dias de lote: no começo a @ produzida é pequena e qualquer gasto muda muito o custo
    if (v != null && v >= 0.05 && antes && antes.dre.dias >= 45) {
      out.push({ nivel: 'atencao', titulo: `${l.nome}: custo da @ subiu ${Math.round(v * 100)}% este mês`, texto: `Passou de ${moeda(antes!.dre.custoArrobaProduzida)} para ${moeda(a.dre.custoArrobaProduzida)} por @ produzida. Confira o consumo do trato e o GMD.`, para: `/lotes/${l.id}?aba=dinheiro` });
    }
    if (a.dre.custoArrobaProduzida != null && a.dre.custoArrobaProduzida > t.precoArroba) {
      out.push({ nivel: 'ruim', titulo: `${l.nome}: a @ produzida custa mais que a @ vendida`, texto: `Custo de ${moeda(a.dre.custoArrobaProduzida)} por @ contra ${moeda(t.precoArroba)} do mercado. Cada @ a mais dá prejuízo.`, para: `/lotes/${l.id}?aba=dinheiro` });
    }
    const car = emCarencia(t.sanidade, l.id!, hoje);
    if (car) {
      const prev = a.info.projecao?.dataPrevista;
      if (prev && prev < car.data) out.push({ nivel: 'ruim', titulo: `${l.nome}: carência atrapalha a venda`, texto: `A previsão de saída (${prev.split('-').reverse().join('/')}) é antes do fim da carência de ${car.produto} (${car.data.split('-').reverse().join('/')}). Não mande para o abate antes.`, para: `/lotes/${l.id}?aba=saude` });
      else if (diasEntre(hoje, car.data) <= 30 || (a.info.projecao && diasEntre(hoje, a.info.projecao.dataPrevista) <= 45)) out.push({ nivel: 'atencao', titulo: `${l.nome} em carência até ${car.data.split('-').reverse().join('/')}`, texto: `Por causa de ${car.produto}. Só libere para abate depois dessa data.`, para: `/lotes/${l.id}?aba=saude` });
    }
  }
  for (const p of pendenciasSanidade(eventosSanidadeAtivos(sanidadeDaFazenda(t.sanidade, t, fazenda), t.lotes, t.grupos, t.animais), t.lembretes, hoje)) {
    out.push({ nivel: p.nivel, titulo: p.titulo, texto: p.texto });
  }
  // vacina marcada e prazos do calendário: o aviso leva para a Sanidade
  return out.map((a) => (a.para ? a : { ...a, para: '/sanidade' }));
}

import { diasEntre, somaDias as somaDiasLocal } from './calc';
const moeda = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
