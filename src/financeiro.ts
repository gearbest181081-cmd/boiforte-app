// Financeiro do BoiForteApp: custo de compra, venda, rateio, DRE por lote e da fazenda, fluxo de caixa.
// Funções puras, testadas em financeiro.test.ts. As fórmulas de compra, venda e custo de
// oportunidade seguem a planilha de recria/TIP do Luiz.
import { arrobas, diaNum, diasEntre, pesoEstimado, somaDias, type PontoPeso } from './calc';

export const CATEGORIAS_DESPESA = {
  compra_animais: 'Compra de animais',
  // Nutrição lançada à mão: para o que não passou pelo Estoque e pelo Trato, como um lote antigo (RIP, TIP ou
  // confinamento já feitos) ou sal/suplemento comprado e dado direto. Soma com os tratos marcados.
  nutricao: 'Nutrição (ração, sal, suplemento)',
  pasto: 'Pasto / arrendamento',
  sanidade: 'Sanidade',
  mao_obra: 'Mão de obra',
  frete: 'Frete',
  impostos: 'Impostos, GTA e taxas',
  manutencao: 'Manutenção e cercas',
  combustivel: 'Combustível e energia',
  outros: 'Outros',
} as const;
export const CATEGORIAS_RECEITA = { venda_animais: 'Venda de animais', outras_receitas: 'Outras receitas' } as const;
export type CategoriaDespesa = keyof typeof CATEGORIAS_DESPESA;
export type CategoriaReceita = keyof typeof CATEGORIAS_RECEITA;
export type Categoria = CategoriaDespesa | CategoriaReceita;
export const NOMES_CATEGORIA: Record<string, string> = { ...CATEGORIAS_DESPESA, ...CATEGORIAS_RECEITA, nutricao: 'Nutrição', fixos: 'Custos fixos rateados', folha: 'Salários dos funcionários', oportunidade: 'Custo de oportunidade' };

export interface LancamentoFin { data: string; tipo: 'despesa' | 'receita'; categoria: Categoria; valor: number; loteId?: number | null; grupoId?: number | null; propriedadeId?: number | null }
export interface CustoFixoFin { nome: string; valorMensal: number; desde: string; ate?: string | null; propriedadeId?: number | null }
export interface VendaFin { loteId: number; data: string; tipo: 'venda' | 'morte'; cabecas: number; pesoMedio?: number; valorLiquido: number }
export interface FornecimentoFin { loteId: number; data: string; custo: number }
export interface FuncionarioFin { salario: number; encargos?: number; admissao: string; saida?: string | null; propriedadeId?: number | null }
/** Lançamento de nutrição (ração, sal, suplemento) lançado à mão, sem passar pelo Trato. */
export const ehNutricao = (l: { tipo: string; categoria: string }) => l.tipo === 'despesa' && l.categoria === 'nutricao';

export interface LoteFin {
  id: number; nome: string; dataEntrada: string; qtdCabecas: number; encerrado?: boolean; dataSaida?: string | null;
  /** Fazenda do lote: gasto geral de uma fazenda só é dividido entre os lotes dela. */
  propriedadeId?: number | null;
  /** Animais acrescentados depois do começo (src/entradas.ts): contam do dia da entrada em diante. */
  entradas?: EntradaFin[];
}
export interface EntradaFin { data: string; cabecas: number; pesoMedio?: number | null; pesoLote?: number | null; criadoEm?: number }

// ---------- Funcionários ----------

/** Quanto o funcionário custa por mês: salário + encargos e outros gastos com ele. */
export const custoMensalFuncionario = (f: FuncionarioFin) => f.salario + (f.encargos ?? 0);

/**
 * A folha entra nas contas como um custo fixo por funcionário (da admissão até a saída):
 * rateada todo dia entre os lotes pelas cabeças, igual aos custos fixos, mas numa linha própria.
 */
export function folhaComoFixos(funcionarios: FuncionarioFin[]): CustoFixoFin[] {
  return funcionarios
    .filter((f) => custoMensalFuncionario(f) > 0)
    .map((f) => ({ nome: 'folha', valorMensal: custoMensalFuncionario(f), desde: f.admissao, ate: f.saida ?? null, propriedadeId: f.propriedadeId }));
}

/** Folha do mês de hoje: soma de quem está trabalhando (sem data de saída ou saída depois de hoje). */
export function folhaAtiva(funcionarios: FuncionarioFin[], hoje: string): number {
  return funcionarios.filter((f) => f.admissao <= hoje && (!f.saida || f.saida >= hoje)).reduce((t, f) => t + custoMensalFuncionario(f), 0);
}

// ---------- Compra e venda (fórmulas da planilha) ----------

/** Custo de compra = qtd × preço × (1 + comissão) + frete + NF/GTA. */
export function custoCompra(qtd: number, precoCab: number, comissaoPct: number, frete: number, nfGta: number): number {
  return qtd * precoCab * (1 + comissaoPct) + frete + nfGta;
}

export interface CalculoVenda { arrobasCab: number; brutoCab: number; bruto: number; comissao: number; liquido: number; liquidoCab: number }
/**
 * Venda: por arroba (peso × rendimento ÷ 15 × preço da @) ou por cabeça.
 * Líquido = bruto − frete − comissão (comissão sobre o bruto).
 */
export function calcularVenda(p: { cabecas: number; pesoMedio: number; rendimento: number; modo: 'arroba' | 'cabeca'; preco: number; comissaoPct: number; frete: number; outros?: number }): CalculoVenda {
  const arrobasCab = arrobas(p.pesoMedio, p.rendimento);
  const brutoCab = p.modo === 'arroba' ? arrobasCab * p.preco : p.preco;
  const bruto = brutoCab * p.cabecas;
  const comissao = bruto * p.comissaoPct;
  const liquido = bruto - comissao - p.frete - (p.outros ?? 0);
  return { arrobasCab, brutoCab, bruto, comissao, liquido, liquidoCab: p.cabecas ? liquido / p.cabecas : 0 };
}

// ---------- Cabeças por dia e rateio ----------

/**
 * Cabeças presentes no lote num dia (saídas contam a partir do dia seguinte à data; animais acrescentados contam
 * do dia da entrada em diante).
 */
export function cabecasNoDia(lote: LoteFin, saidas: VendaFin[], dia: string): number {
  if (dia < lote.dataEntrada) return 0;
  if (lote.dataSaida && dia > lote.dataSaida) return 0;
  const depois = saidas.filter((s) => s.loteId === lote.id && s.data >= dia).reduce((t, s) => t + s.cabecas, 0);
  const entraram = (lote.entradas ?? []).filter((e) => e.data > dia).reduce((t, e) => t + e.cabecas, 0);
  return Math.max(0, lote.qtdCabecas + depois - entraram);
}

export function cabecaDias(lote: LoteFin, saidas: VendaFin[], de: string, ate: string): number {
  let t = 0;
  for (let d = de; d <= ate; d = somaDias(d, 1)) t += cabecasNoDia(lote, saidas, d);
  return t;
}

function fimDoMes(d: string): string {
  const [a, m] = d.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}
function inicioDoMes(d: string): string { return d.slice(0, 8) + '01'; }

/**
 * Rateia custos indiretos entre os lotes:
 * - lançamento sem lote (e sem grupo da Cria): dividido pelas cabeça-dias de cada lote no mês do lançamento;
 * - custo fixo mensal: cada dia vale valorMensal × 12 ÷ 365, dividido pelas cabeças do dia.
 * Gasto de uma fazenda (propriedadeId): só entre os lotes dela. Sem fazenda: entre os lotes de todas, como sempre foi.
 * Retorna R$ por lote até a data `ate`.
 */
export function ratear(lotes: LoteFin[], saidas: VendaFin[], lancamentos: LancamentoFin[], fixos: CustoFixoFin[], ate: string): Map<number, number> {
  const out = new Map<number, number>(lotes.map((l) => [l.id, 0]));
  if (!lotes.length) return out;
  const inicio = lotes.reduce((m, l) => (l.dataEntrada < m ? l.dataEntrada : m), ate);
  // cabeças por dia por lote (cache)
  const cab = new Map<string, number[]>();
  const diaCab = (d: string) => {
    let v = cab.get(d);
    if (!v) { v = lotes.map((l) => cabecasNoDia(l, saidas, d)); cab.set(d, v); }
    return v;
  };
  /** Cabeças que dividem o gasto: as da fazenda dele, ou todas. */
  const paga = (v: number[], fazenda?: number | null) => (fazenda ? v.map((c, i) => (lotes[i].propriedadeId === fazenda ? c : 0)) : v);
  for (const l of lancamentos) {
    if (l.tipo !== 'despesa' || l.loteId || l.grupoId || l.data > ate) continue; // de lote ou da Cria: custo direto, não rateia
    const ini = inicioDoMes(l.data), fim = fimDoMes(l.data);
    const pesos = lotes.map(() => 0);
    for (let d = ini; d <= fim; d = somaDias(d, 1)) paga(diaCab(d), l.propriedadeId).forEach((c, i) => { pesos[i] += c; });
    const total = pesos.reduce((a, b) => a + b, 0);
    if (!total) continue;
    lotes.forEach((lt, i) => out.set(lt.id, out.get(lt.id)! + (l.valor * pesos[i]) / total));
  }
  for (const f of fixos) {
    const de = f.desde > inicio ? f.desde : inicio;
    const fim = f.ate && f.ate < ate ? f.ate : ate;
    const porDia = (f.valorMensal * 12) / 365;
    for (let d = de; d <= fim; d = somaDias(d, 1)) {
      const c = paga(diaCab(d), f.propriedadeId);
      const total = c.reduce((a, b) => a + b, 0);
      if (!total) continue;
      lotes.forEach((lt, i) => { if (c[i]) out.set(lt.id, out.get(lt.id)! + (porDia * c[i]) / total); });
    }
  }
  return out;
}

/**
 * Recorta os gastos e as receitas para ver o dinheiro de UMA fazenda. O que é dela (do lote, do grupo da Cria ou lançado
 * para ela) entra inteiro. O que é de todas as fazendas entra pela parte dela nas cabeça-dias do mês, a mesma ideia do
 * rateio. Somando as fazendas dá o total (menos os meses sem gado em nenhuma, que não têm como dividir).
 * Os custos fixos de todas viram um pedaço por mês, porque a parte da fazenda muda de um mês para o outro.
 */
export function recorteDaFazenda<L extends LancamentoFin>(p: {
  fazenda: number; lotes: LoteFin[]; grupos: { id?: number; propriedadeId: number }[]; saidas: VendaFin[];
  lancamentos: L[]; fixos: CustoFixoFin[]; folha: CustoFixoFin[]; ate: string;
}): { lancamentos: L[]; fixos: CustoFixoFin[]; folha: CustoFixoFin[] } {
  const donoLote = new Map(p.lotes.map((l) => [l.id, l.propriedadeId]));
  const donoGrupo = new Map(p.grupos.map((g) => [g.id, g.propriedadeId]));
  const cache = new Map<string, number>();
  const parte = (dia: string) => {
    const ini = inicioDoMes(dia);
    let v = cache.get(ini);
    if (v == null) {
      let dela = 0, total = 0;
      for (const l of p.lotes) { const c = cabecaDias(l, p.saidas, ini, fimDoMes(ini)); total += c; if (l.propriedadeId === p.fazenda) dela += c; }
      v = total ? dela / total : 0;
      cache.set(ini, v);
    }
    return v;
  };
  const lancamentos = p.lancamentos.flatMap((l) => {
    const dono = l.loteId ? donoLote.get(l.loteId) : l.grupoId ? donoGrupo.get(l.grupoId) : l.propriedadeId;
    if (l.loteId || l.grupoId || dono) return dono === p.fazenda ? [l] : [];
    const x = parte(l.data);
    return x ? [{ ...l, valor: l.valor * x }] : [];
  });
  const cortar = (fixos: CustoFixoFin[]) => fixos.flatMap((f) => {
    if (f.propriedadeId) return f.propriedadeId === p.fazenda ? [f] : [];
    const fim = f.ate && f.ate < p.ate ? f.ate : p.ate;
    const out: CustoFixoFin[] = [];
    for (let d = f.desde; d <= fim; d = somaDias(fimDoMes(d), 1)) {
      const x = parte(d), fimMes = fimDoMes(d);
      if (x) out.push({ ...f, valorMensal: f.valorMensal * x, desde: d, ate: fimMes < fim ? fimMes : fim });
    }
    return out;
  });
  return { lancamentos, fixos: cortar(p.fixos), folha: cortar(p.folha) };
}

// ---------- DRE por lote ----------

export interface DreLote {
  ate: string;
  dias: number;
  cabecasEntrada: number;
  cabecasAtuais: number;
  receitas: number; // vendas líquidas
  valorRebanho: number; // cabeças atuais × @ estimadas × preço da @
  custos: Record<string, number>; // por categoria
  custoTotal: number; // sem oportunidade
  oportunidade: number;
  resultado: number; // receitas + valor do rebanho − custos − oportunidade
  margemCusto: number | null;
  arrobasProduzidas: number;
  custoArrobaProduzida: number | null; // (custo total − compra) ÷ @ produzidas
  custoCabeca: number | null;
  pesoEntrada: number | null;
  pesoAtual: number | null;
  /** Soma das cabeças presentes em cada dia, da entrada até `ate` (base da diária por cabeça). */
  cabecaDias: number;
  /**
   * De onde veio a nutrição (custos.nutricao é a soma dos três): tratos marcados, lançada à mão no lote
   * (categoria Nutrição: lote antigo, sal dado direto...) e a parte do lote na nutrição lançada como geral da fazenda.
   */
  nutricaoPartes: { tratos: number; lancada: number; rateada: number };
}

export function dreLote(p: {
  lote: LoteFin; pontos: PontoPeso[]; gmdMeta?: number | null; saidas: VendaFin[]; lancamentos: LancamentoFin[];
  fornecimentos: FornecimentoFin[]; rateio: number; rateioFolha?: number;
  /** Parte do lote na nutrição lançada como geral da fazenda (rateada por cabeça, como os custos gerais). */
  rateioNutricao?: number;
  precoArroba: number; rendimento: number; taxaOportunidadeMes: number; ate: string;
}): DreLote {
  const { lote, ate } = p;
  const fimLote = lote.dataSaida && lote.dataSaida < ate ? lote.dataSaida : ate;
  const dias = Math.max(0, diasEntre(lote.dataEntrada, fimLote));
  const minhas = p.saidas.filter((s) => s.loteId === lote.id);
  // olhando uma data passada, os animais acrescentados depois dela ainda não contam
  const ents = (lote.entradas ?? []).filter((e) => e.data <= ate);
  const aindaNao = (lote.entradas ?? []).reduce((t, e) => t + (e.data > ate ? e.cabecas : 0), 0);
  const cabecasEntrada = Math.max(0, lote.qtdCabecas + minhas.reduce((t, s) => t + s.cabecas, 0) - aindaNao);
  const saidasAte = minhas.filter((s) => s.data <= ate);
  const cabecasAtuais = cabecasEntrada - saidasAte.reduce((t, s) => t + s.cabecas, 0);
  const custos: Record<string, number> = {};
  let receitas = saidasAte.reduce((t, s) => t + s.valorLiquido, 0);
  for (const l of p.lancamentos) {
    if (l.loteId !== lote.id || l.data > ate) continue;
    if (l.tipo === 'receita') { if (l.categoria !== 'venda_animais') receitas += l.valor; continue; }
    custos[l.categoria] = (custos[l.categoria] ?? 0) + l.valor;
  }
  // Nutrição = tratos marcados + nutrição lançada à mão no lote (já somada acima em custos.nutricao) + a rateada.
  const lancada = custos.nutricao ?? 0;
  const tratos = p.fornecimentos.filter((f) => f.loteId === lote.id && f.data <= ate).reduce((t, f) => t + f.custo, 0);
  const rateada = p.rateioNutricao ?? 0;
  const nutricao = tratos + lancada + rateada;
  if (nutricao) custos.nutricao = nutricao; else delete custos.nutricao;
  if (p.rateio) custos.fixos = p.rateio;
  if (p.rateioFolha) custos.folha = p.rateioFolha;
  const custoTotal = Object.values(custos).reduce((a, b) => a + b, 0);
  const compra = custos.compra_animais ?? 0;
  // planilha: oportunidade sobre o capital médio (compra + metade dos demais custos) × meses
  const oportunidade = (compra + (custoTotal - compra) / 2) * p.taxaOportunidadeMes * (dias / 30);
  const pesoPrimeira = p.pontos.length ? p.pontos[0].peso : null;
  const pesoAtual = pesoEstimado(p.pontos, fimLote, p.gmdMeta);
  // Com animais acrescentados, o peso de entrada é a média de todos os que entraram (os do começo pela primeira
  // pesagem; os novos pelo peso deles ou, sem ele, pelo peso do lote no dia). Assim as @ produzidas não contam o
  // peso que os novos já trouxeram.
  let pesoEntrada = pesoPrimeira;
  if (pesoPrimeira != null && ents.length) {
    const doComeco = Math.max(0, cabecasEntrada - ents.reduce((t, e) => t + e.cabecas, 0));
    let kg = doComeco * pesoPrimeira, cab = doComeco;
    for (const e of ents) {
      const pe = e.pesoMedio && e.pesoMedio > 0 ? e.pesoMedio : e.pesoLote && e.pesoLote > 0 ? e.pesoLote : pesoEstimado(p.pontos.filter((x) => x.data <= e.data), e.data, p.gmdMeta);
      if (pe == null) continue;
      kg += e.cabecas * pe; cab += e.cabecas;
    }
    if (cab > 0) pesoEntrada = kg / cab;
  }
  const valorRebanho = cabecasAtuais > 0 && pesoAtual ? cabecasAtuais * arrobas(pesoAtual, p.rendimento) * p.precoArroba : 0;
  // @ produzidas: ganho dos que ficaram + ganho dos vendidos (pelo peso de saída; sem ele, o estimado no dia da venda)
  let arrobasProduzidas = 0;
  if (pesoEntrada != null) {
    if (pesoAtual) arrobasProduzidas += cabecasAtuais * arrobas(pesoAtual - pesoEntrada, p.rendimento);
    for (const s of saidasAte) {
      if (s.tipo !== 'venda') continue;
      const peso = s.pesoMedio || pesoEstimado(p.pontos.filter((x) => x.data <= s.data), s.data, p.gmdMeta);
      if (peso) arrobasProduzidas += s.cabecas * arrobas(peso - pesoEntrada, p.rendimento);
    }
  }
  const resultado = receitas + valorRebanho - custoTotal - oportunidade;
  return {
    ate: fimLote, dias, cabecasEntrada, cabecasAtuais, receitas, valorRebanho, custos, custoTotal, oportunidade, resultado,
    margemCusto: custoTotal + oportunidade > 0 ? resultado / (custoTotal + oportunidade) : null,
    arrobasProduzidas,
    custoArrobaProduzida: arrobasProduzidas > 0 ? (custoTotal - compra) / arrobasProduzidas : null,
    custoCabeca: cabecasEntrada ? (custoTotal + oportunidade) / cabecasEntrada : null,
    pesoEntrada, pesoAtual,
    cabecaDias: cabecaDias(lote, p.saidas, lote.dataEntrada, fimLote),
    nutricaoPartes: { tratos, lancada, rateada },
  };
}

// ---------- Quanto está saindo por cabeça (Resumo do lote) ----------

export interface QuantoSai {
  /** R$ por cabeça por dia. */
  diaria: { nutricao: number; maoDeObra: number; demais: number; geral: number };
  /** Custo da @ produzida: só nutrição e geral. null sem GMD. */
  arroba: { nutricao: number | null; geral: number | null };
  /** Totais do lote até hoje (R$). */
  totais: { maoDeObra: number; demais: number };
  /**
   * Gasto até hoje, de verdade (o que foi lançado): do lote todo e por cabeça. Por cabeça = total ÷ cabeças médias
   * (cabeça-dias ÷ dias no lote), assim venda e morte no meio do caminho não distorcem. compraCab: compra ÷ cabeças de entrada.
   */
  ateHoje: { dias: number; nutricao: number; geral: number; nutricaoCab: number | null; geralCab: number | null; compraCab: number | null };
}

/**
 * Quanto o lote está custando por cabeça por dia e por @ produzida (pedido do Luiz): só a nutrição e o geral.
 * Geral = nutrição + mão de obra (lançada no lote + salários rateados) + demais gastos do lote (sanidade, pasto,
 * frete, combustível, custos gerais rateados...). Não entra a compra do gado nem o custo de oportunidade.
 * A diária da nutrição vem da tela (média dos tratos marcados ou a prevista pela fórmula); os outros gastos são
 * divididos pelas cabeça-dias desde a entrada. A @ produzida segue a mesma conta da nutrição: GMD × rendimento ÷ 15.
 */
export function quantoSaiPorCabeca(p: { dre: DreLote; diariaNutricao: number | null; gmd: number | null; rendimento: number }): QuantoSai {
  const c = p.dre.custos;
  const maoDeObra = (c.mao_obra ?? 0) + (c.folha ?? 0);
  const demais = Math.max(0, p.dre.custoTotal - (c.compra_animais ?? 0) - (c.nutricao ?? 0) - maoDeObra);
  const cd = p.dre.cabecaDias;
  const porDia = (v: number) => (cd > 0 ? v / cd : 0);
  const nutricao = p.diariaNutricao ?? porDia(c.nutricao ?? 0);
  const diaria = { nutricao, maoDeObra: porDia(maoDeObra), demais: porDia(demais), geral: 0 };
  diaria.geral = diaria.nutricao + diaria.maoDeObra + diaria.demais;
  const arrobasDia = p.gmd != null && p.gmd > 0 && p.rendimento > 0 ? (p.gmd * p.rendimento) / 15 : null;
  const nutricaoTotal = c.nutricao ?? 0;
  const geralTotal = nutricaoTotal + maoDeObra + demais;
  const diasContados = p.dre.dias + 1; // a entrada e hoje contam, como nas cabeça-dias
  const cabMedia = cd > 0 ? cd / diasContados : 0;
  const porCab = (v: number) => (cabMedia > 0 ? v / cabMedia : null);
  return {
    diaria,
    arroba: { nutricao: arrobasDia ? diaria.nutricao / arrobasDia : null, geral: arrobasDia ? diaria.geral / arrobasDia : null },
    totais: { maoDeObra, demais },
    ateHoje: {
      dias: p.dre.dias, nutricao: nutricaoTotal, geral: geralTotal, nutricaoCab: porCab(nutricaoTotal), geralCab: porCab(geralTotal),
      compraCab: c.compra_animais && p.dre.cabecasEntrada ? c.compra_animais / p.dre.cabecasEntrada : null,
    },
  };
}

// ---------- Quanto custou cada fase (RIP, TIP...) ----------

export interface PeriodoFase {
  fase: string;
  /** Dia em que a fase começou (a entrada do lote, na primeira). */
  inicio: string;
  /** GMD da fase (kg/dia), para o custo da @. null: sem pesagem que dê o GMD. */
  gmd: number | null;
  /** O GMD é a meta do lote (a fase atual ainda não tem duas pesagens). */
  gmdDaMeta?: boolean;
}

export interface CustoFase {
  fase: string;
  inicio: string;
  /** Dia em que a fase terminou (começo da próxima). null: fase atual. */
  fim: string | null;
  dias: number;
  cabecaDias: number;
  /** Cabeças médias na fase (cabeça-dias ÷ dias contados). */
  cabecas: number;
  nutricao: number;
  maoDeObra: number;
  demais: number;
  /** nutrição + mão de obra + demais (sem a compra do gado). */
  geral: number;
  porCabeca: { nutricao: number | null; geral: number | null };
  diaria: { nutricao: number | null; geral: number | null };
  arroba: { nutricao: number | null; geral: number | null };
  gmd: number | null;
  gmdDaMeta: boolean;
}

export interface CustosDasFases {
  fases: CustoFase[];
  /** Tudo junto, para conferir com o lote. */
  total: { nutricao: number; maoDeObra: number; demais: number; geral: number };
  /** A compra do gado não é de nenhuma fase: é o que se pagou para o gado entrar. */
  compra: number;
  compraCab: number | null;
}

/**
 * Separa os gastos do lote por fase (pedido do Luiz: quanto custou a RIP e quanto custou a TIP).
 * Cada gasto vai para a fase em que foi lançado: até a véspera da mudança é da fase velha; do dia da mudança
 * em diante é da fase nova. Gastos lançados antes da entrada ficam na primeira fase.
 * - Nutrição: os tratos marcados + a nutrição lançada à mão no lote (categoria Nutrição) + a parte do lote na nutrição
 *   lançada como geral da fazenda. Diária: só tratos = trato ÷ cabeças tratadas (média dos tratos, como no Resumo);
 *   com nutrição lançada, tudo ÷ cabeça-dias da fase.
 * - Mão de obra: lançada no lote + salários divididos por cabeça (rateioAte devolve o acumulado até a data).
 * - Demais: vacinas, pasto, frete... lançados no lote + os gastos gerais da fazenda divididos por cabeça.
 * A compra do gado e o custo de oportunidade não entram nas fases. A soma das fases bate com o gasto do lote até `ate`.
 */
export function custosPorFase(p: {
  lote: LoteFin; periodos: PeriodoFase[]; saidas: VendaFin[]; lancamentos: LancamentoFin[];
  fornecimentos: (FornecimentoFin & { cabecas?: number })[];
  /** Rateio acumulado do lote até a data (custos gerais/fixos, folha e nutrição lançada como geral da fazenda). */
  rateioAte: (data: string) => { fixos: number; folha: number; nutricao?: number };
  rendimento: number; ate: string;
}): CustosDasFases {
  const { lote, ate } = p;
  const fimLote = lote.dataSaida && lote.dataSaida < ate ? lote.dataSaida : ate;
  const per = [...p.periodos].sort((a, b) => a.inicio.localeCompare(b.inicio));
  if (!per.length) per.push({ fase: '', inicio: lote.dataEntrada, gmd: null });
  const meus = p.lancamentos.filter((l) => l.loteId === lote.id && l.tipo === 'despesa' && l.data <= ate);
  const tratos = p.fornecimentos.filter((f) => f.loteId === lote.id && f.data <= ate);
  const compra = meus.filter((l) => l.categoria === 'compra_animais').reduce((s, l) => s + l.valor, 0);
  const cabecasEntrada = lote.qtdCabecas + p.saidas.filter((s) => s.loteId === lote.id).reduce((t, s) => t + s.cabecas, 0);
  const rateioZero = { fixos: 0, folha: 0, nutricao: 0 };
  let rateioAntes: { fixos: number; folha: number; nutricao?: number } = rateioZero;
  const fases: CustoFase[] = [];
  per.forEach((f, i) => {
    const prox = per[i + 1]?.inicio ?? null;
    if (prox && prox <= f.inicio) return; // duas mudanças no mesmo dia: a fase do meio não durou nada
    const primeira = !fases.length;
    // janela de datas dos gastos: [de, ateGasto]; a primeira pega o que veio antes da entrada, a última vai até `ate`
    const de = primeira ? '0000-01-01' : f.inicio;
    const ateGasto = prox ? somaDias(prox, -1) : ate;
    const dentro = (d: string) => d >= de && d <= ateGasto;
    const rateioFim = prox ? p.rateioAte(ateGasto) : p.rateioAte(ate);
    const fixos = Math.max(0, rateioFim.fixos - rateioAntes.fixos), folha = Math.max(0, rateioFim.folha - rateioAntes.folha);
    const nutRateada = Math.max(0, (rateioFim.nutricao ?? 0) - (rateioAntes.nutricao ?? 0));
    rateioAntes = rateioFim;
    const inicio = primeira ? lote.dataEntrada : f.inicio;
    const fimCab = prox ? somaDias(prox, -1) : fimLote;
    const cd = fimCab >= inicio ? cabecaDias(lote, p.saidas, inicio, fimCab) : 0;
    const diasContados = fimCab >= inicio ? diasEntre(inicio, fimCab) + 1 : 0;
    const dias = Math.max(0, diasEntre(inicio, prox ?? fimLote));
    const ls = meus.filter((l) => dentro(l.data) && l.categoria !== 'compra_animais');
    const maoLanc = ls.filter((l) => l.categoria === 'mao_obra').reduce((s, l) => s + l.valor, 0);
    const nutLanc = ls.filter((l) => l.categoria === 'nutricao').reduce((s, l) => s + l.valor, 0);
    const outrosLanc = ls.filter((l) => l.categoria !== 'mao_obra' && l.categoria !== 'nutricao').reduce((s, l) => s + l.valor, 0);
    const tr = tratos.filter((t) => dentro(t.data));
    const nutTratos = tr.reduce((s, t) => s + t.custo, 0);
    const nutricao = nutTratos + nutLanc + nutRateada;
    const cabTratadas = tr.reduce((s, t) => s + (t.cabecas ?? 0), 0);
    const maoDeObra = maoLanc + folha, demais = outrosLanc + fixos;
    const geral = nutricao + maoDeObra + demais;
    const cabecas = diasContados > 0 ? cd / diasContados : 0;
    const porCab = (v: number) => (cabecas > 0 ? v / cabecas : null);
    // Só tratos: diária = média dos tratos (÷ cabeças tratadas). Com nutrição lançada à mão (lote antigo, sal dado
    // direto): tudo o que a fase gastou com nutrição ÷ cabeças por dia da fase.
    const soTratos = nutLanc + nutRateada < 0.005;
    const diariaNut = soTratos && cabTratadas > 0 ? nutricao / cabTratadas : cd > 0 ? nutricao / cd : null;
    const diariaGeral = cd > 0 ? (diariaNut ?? 0) + (maoDeObra + demais) / cd : null;
    const arrobasDia = f.gmd != null && f.gmd > 0 && p.rendimento > 0 ? (f.gmd * p.rendimento) / 15 : null;
    fases.push({
      fase: f.fase, inicio, fim: prox, dias, cabecaDias: cd, cabecas, nutricao, maoDeObra, demais, geral,
      porCabeca: { nutricao: porCab(nutricao), geral: porCab(geral) },
      diaria: { nutricao: diariaNut, geral: diariaGeral },
      arroba: { nutricao: arrobasDia && diariaNut != null ? diariaNut / arrobasDia : null, geral: arrobasDia && diariaGeral != null ? diariaGeral / arrobasDia : null },
      gmd: f.gmd, gmdDaMeta: !!f.gmdDaMeta,
    });
  });
  const soma = (k: 'nutricao' | 'maoDeObra' | 'demais' | 'geral') => fases.reduce((s, f) => s + f[k], 0);
  return {
    fases,
    total: { nutricao: soma('nutricao'), maoDeObra: soma('maoDeObra'), demais: soma('demais'), geral: soma('geral') },
    compra, compraCab: compra && cabecasEntrada ? compra / cabecasEntrada : null,
  };
}

// ---------- Antes e depois de acrescentar animais ----------

/** Um grupo de animais do lote: os do começo ou os de uma entrada. */
export interface GrupoDoLote {
  /** 'comeco' ou o criadoEm da entrada (texto). */
  id: string;
  /** Dia em que esses animais entraram. */
  data: string;
  cabecas: number;
  pesoMedio: number | null;
  /** Compra lançada para esse grupo (R$). null: não lançada. */
  compra: number | null;
  compraCab: number | null;
  /**
   * Quanto cada cabeça do grupo já gastou, desde o dia em que entrou: em cada período, o gasto do período ÷ cabeças
   * médias do período (rateio por cabeça-dia). Os novos não levam nada do que foi gasto antes de chegarem.
   */
  gastoCab: { nutricao: number; geral: number };
  /** Compra + gastos por cabeça. null sem a compra lançada. */
  totalCab: number | null;
}

export interface AntesDepois {
  /** Períodos entre as entradas: o primeiro é antes da 1ª entrada; cada um dos outros começa numa entrada. */
  periodos: CustoFase[];
  grupos: GrupoDoLote[];
  /** Soma dos períodos (sem compra). */
  total: { nutricao: number; maoDeObra: number; demais: number; geral: number };
  compra: number;
}

/**
 * Gastos do lote antes e depois de cada entrada de animais (pedido do Luiz): a mesma conta de "quanto custou cada fase"
 * (custosPorFase), mas cortando nas datas das entradas. Cada gasto fica no período em que foi lançado; o rateio dos
 * gerais, da folha e da nutrição geral segue as cabeças de cada dia (os novos só entram na divisão do dia em que chegaram).
 * GMD de cada período: pelas pesagens do período (a última pesagem antes dele serve de ponto de partida), sem o salto
 * de peso que os animais novos trazem. Período sem GMD: o atual usa a meta do lote.
 * null: lote sem entrada depois do primeiro dia.
 */
export function custosAntesDepois(p: Omit<Parameters<typeof custosPorFase>[0], 'periodos'> & {
  pontos: PontoPeso[]; gmdMeta?: number | null;
  lancamentosDoLote: { categoria: string; tipo: string; valor: number; origem?: string; criadoEm: number; loteId?: number | null }[];
  pesoInicial?: number | null;
}): AntesDepois | null {
  const { lote } = p;
  const ents = [...(lote.entradas ?? [])].sort((a, b) => a.data.localeCompare(b.data) || (a.criadoEm ?? 0) - (b.criadoEm ?? 0));
  const inicios = [...new Set(ents.map((e) => e.data).filter((d) => d > lote.dataEntrada))].sort();
  if (!inicios.length) return null;
  const fimLote = lote.dataSaida && lote.dataSaida < p.ate ? lote.dataSaida : p.ate;
  const starts = [lote.dataEntrada, ...inicios];
  const periodos: PeriodoFase[] = starts.map((ini, i) => {
    const prox = starts[i + 1];
    const ateDia = prox ? somaDias(prox, -1) : fimLote;
    const g = gmdNoPeriodo(p.pontos, ini, ateDia);
    const usaMeta = !prox && g == null && !!p.gmdMeta;
    return { fase: String(i), inicio: ini, gmd: usaMeta ? p.gmdMeta! : g, gmdDaMeta: usaMeta };
  });
  const c = custosPorFase({ ...p, periodos });
  const doLote = p.lancamentosDoLote.filter((l) => l.loteId === lote.id && l.tipo === 'despesa' && l.categoria === 'compra_animais');
  const porCab = (de: string) => {
    let nutricao = 0, geral = 0;
    for (const f of c.fases) if (f.inicio >= de || (de <= lote.dataEntrada)) { nutricao += f.porCabeca.nutricao ?? 0; geral += f.porCabeca.geral ?? 0; }
    return { nutricao, geral };
  };
  const somaEnt = ents.reduce((t, e) => t + e.cabecas, 0);
  const cabEntrada = lote.qtdCabecas + p.saidas.filter((x) => x.loteId === lote.id).reduce((t, x) => t + x.cabecas, 0);
  const comeco = Math.max(0, cabEntrada - somaEnt);
  const compraComeco = doLote.filter((l) => l.origem !== 'entrada_lote').reduce((t, l) => t + l.valor, 0);
  const grupo = (id: string, data: string, cabecas: number, pesoMedio: number | null, compra: number | null): GrupoDoLote => {
    const gastoCab = porCab(data);
    const compraCab = compra != null && cabecas > 0 ? compra / cabecas : null;
    return { id, data, cabecas, pesoMedio, compra, compraCab, gastoCab, totalCab: compraCab != null ? compraCab + gastoCab.geral : null };
  };
  const grupos: GrupoDoLote[] = [grupo('comeco', lote.dataEntrada, comeco, p.pesoInicial ?? null, compraComeco > 0 ? compraComeco : null)];
  for (const e of ents) {
    const l = doLote.find((x) => x.origem === 'entrada_lote' && x.criadoEm === e.criadoEm);
    grupos.push(grupo(String(e.criadoEm ?? e.data), e.data, e.cabecas, e.pesoMedio ?? null, l ? l.valor : null));
  }
  return { periodos: c.fases, grupos, total: c.total, compra: doLote.reduce((t, l) => t + l.valor, 0) };
}

/** GMD entre as pesagens de um período (com a última antes dele como partida), sem os saltos dos animais acrescentados. */
export function gmdNoPeriodo(pontos: PontoPeso[], de: string, ate: string): number | null {
  const ord = [...pontos].sort((a, b) => a.data.localeCompare(b.data));
  const antes = ord.filter((x) => x.data < de);
  const dentro = ord.filter((x) => x.data >= de && x.data <= ate);
  const sub = [...(antes.length ? [antes[antes.length - 1]] : []), ...dentro];
  if (sub.length < 2 || !dentro.length) return null;
  const saltos = sub.slice(1).reduce((t, x) => t + (x.salto ?? 0), 0);
  const dias = diasEntre(sub[0].data, sub[sub.length - 1].data);
  return dias > 0 ? (sub[sub.length - 1].peso - sub[0].peso - saltos) / dias : null;
}

// ---------- Preço mínimo de venda ----------

export interface PrecoMinimo {
  /** O que ainda falta voltar: custo total + custo de oportunidade − vendas já feitas. */
  aCobrir: number;
  cabecas: number;
  pesoAtual: number | null;
  arrobasCab: number | null;
  /** Preço de venda (bruto, antes da comissão) que só empata. null: sem cabeças. */
  porCabeca: number | null;
  porArroba: number | null;
  /** O mesmo, sem contar o custo de oportunidade: abaixo disso o lote perde dinheiro de verdade. */
  porCabecaSemOportunidade: number | null;
  porArrobaSemOportunidade: number | null;
  /** As vendas já feitas pagaram tudo: o que entrar agora é lucro. */
  jaSePagou: boolean;
}

/**
 * Preço mínimo para vender o que sobrou do lote HOJE sem prejuízo.
 * Tudo o que o lote gastou (compra, trato, sanidade, mão de obra, custos rateados, folha e o custo
 * de oportunidade), menos o que já entrou de vendas, dividido pelas cabeças que ainda estão no lote.
 * A comissão de venda sai do preço bruto, então o mínimo já vem "por dentro": bruto × (1 − comissão) = custo.
 * Frete da venda não entra (só se sabe na hora).
 */
export function precoMinimoVenda(d: DreLote, rendimento: number, comissaoPct: number): PrecoMinimo {
  const cabecas = Math.max(0, d.cabecasAtuais);
  const fator = 1 - Math.min(Math.max(comissaoPct, 0), 0.5);
  const arrobasCab = d.pesoAtual && d.pesoAtual > 0 ? arrobas(d.pesoAtual, rendimento) : null;
  const aCobrir = d.custoTotal + d.oportunidade - d.receitas;
  const aCobrirSemOp = d.custoTotal - d.receitas;
  const cab = (v: number) => (cabecas > 0 ? Math.max(0, v) / fator / cabecas : null);
  const arr = (v: number | null) => (v != null && arrobasCab ? v / arrobasCab : null);
  const porCabeca = cab(aCobrir), porCabecaSemOportunidade = cab(aCobrirSemOp);
  return {
    aCobrir, cabecas, pesoAtual: d.pesoAtual, arrobasCab,
    porCabeca, porArroba: arr(porCabeca),
    porCabecaSemOportunidade, porArrobaSemOportunidade: arr(porCabecaSemOportunidade),
    jaSePagou: d.custoTotal > 0 && aCobrir <= 0,
  };
}

/** Preço mínimo por @ para um animal do lote: o custo por cabeça é o mesmo, as arrobas são as dele. */
export function precoMinimoArrobaAnimal(m: PrecoMinimo, pesoAnimal: number | null, rendimento: number): number | null {
  if (m.porCabeca == null || !pesoAnimal || pesoAnimal <= 0) return null;
  return m.porCabeca / arrobas(pesoAnimal, rendimento);
}

// ---------- DRE da fazenda (por período / ciclo) e fluxo de caixa ----------

export interface DrePeriodo { receitas: Record<string, number>; despesas: Record<string, number>; totalReceitas: number; totalDespesas: number; resultado: number }

/** Regime de competência: nutrição pelo que foi fornecido, fixos pelo dia, demais pela data do lançamento. */
export function drePeriodo(de: string, ate: string, lancamentos: LancamentoFin[], vendas: VendaFin[], fornecimentos: FornecimentoFin[], fixos: CustoFixoFin[], folha: CustoFixoFin[] = []): DrePeriodo {
  const receitas: Record<string, number> = {}, despesas: Record<string, number> = {};
  for (const v of vendas) if (v.data >= de && v.data <= ate && v.valorLiquido) receitas.venda_animais = (receitas.venda_animais ?? 0) + v.valorLiquido;
  for (const l of lancamentos) {
    if (l.data < de || l.data > ate) continue;
    const alvo = l.tipo === 'receita' ? receitas : despesas;
    alvo[l.categoria] = (alvo[l.categoria] ?? 0) + l.valor;
  }
  // nutrição = tratos marcados + a lançada à mão (já somada acima)
  const nut = fornecimentos.filter((f) => f.data >= de && f.data <= ate).reduce((t, f) => t + f.custo, 0);
  if (nut) despesas.nutricao = (despesas.nutricao ?? 0) + nut;
  const fx = fixosNoPeriodo(fixos, de, ate), fl = fixosNoPeriodo(folha, de, ate);
  if (fx) despesas.fixos = fx;
  if (fl) despesas.folha = fl;
  const totalReceitas = Object.values(receitas).reduce((a, b) => a + b, 0);
  const totalDespesas = Object.values(despesas).reduce((a, b) => a + b, 0);
  return { receitas, despesas, totalReceitas, totalDespesas, resultado: totalReceitas - totalDespesas };
}

function fixosNoPeriodo(fixos: CustoFixoFin[], de: string, ate: string): number {
  let fx = 0;
  for (const f of fixos) {
    const a = f.desde > de ? f.desde : de, b = f.ate && f.ate < ate ? f.ate : ate;
    if (b >= a) fx += ((f.valorMensal * 12) / 365) * (diasEntre(a, b) + 1);
  }
  return fx;
}

export interface MesCaixa { mes: string; entradas: number; saidas: number; saldo: number; acumulado: number }

/** Fluxo de caixa mensal: dinheiro que entrou e saiu (compras de insumo entram pela data da compra). */
export function fluxoCaixa(de: string, ate: string, lancamentos: LancamentoFin[], vendas: VendaFin[], comprasInsumo: { data: string; valor: number }[], fixos: CustoFixoFin[], folha: CustoFixoFin[] = []): MesCaixa[] {
  const meses: MesCaixa[] = [];
  let acumulado = 0;
  for (let m = inicioDoMes(de); m <= ate; m = somaDias(fimDoMes(m), 1)) {
    const fim = fimDoMes(m);
    const dentro = (d: string) => d >= m && d <= fim && d >= de && d <= ate;
    let entradas = 0, saidas = 0;
    for (const v of vendas) if (dentro(v.data)) entradas += v.valorLiquido;
    for (const l of lancamentos) if (dentro(l.data)) { if (l.tipo === 'receita') entradas += l.valor; else saidas += l.valor; }
    for (const c of comprasInsumo) if (dentro(c.data)) saidas += c.valor;
    for (const f of [...fixos, ...folha]) if (f.desde <= fim && (!f.ate || f.ate >= m)) saidas += f.valorMensal;
    acumulado += entradas - saidas;
    meses.push({ mes: m.slice(0, 7), entradas, saidas, saldo: entradas - saidas, acumulado });
  }
  return meses;
}

/** Variação do custo da @ produzida entre dois momentos (para o alerta "subiu 5% este mês"). */
export function variacao(antes: number | null, depois: number | null): number | null {
  if (antes == null || depois == null || antes <= 0) return null;
  return (depois - antes) / antes;
}

export const mesNome = (ym: string) => {
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const [a, m] = ym.split('-');
  return `${nomes[Number(m) - 1]}/${a.slice(2)}`;
};

export { diaNum };
