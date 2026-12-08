// Comparação de produtos (suplementos, rações, núcleos) dentro da Simulação. Funções puras, testadas em comparar.test.ts.
import { calcularFormula, custoArrobaNutricao, TIPOS, type FaseFormula, type IngredienteNut, type ResultadoFormula, type TipoFormula } from './nutricao';
import { avaliarNutrientes, type AvaliacaoNut, type ChaveNut } from './faixas';

/**
 * ausentes: nutrientes que o rótulo não trouxe (ficam "sem dado", não contam como zero).
 * gmd: ganho de peso esperado com o produto (kg/dia), para o custo da @ produzida. Vazio = sem essa conta.
 * gDia: consumo que o produtor informou, em g por cabeça por dia, como vai no cocho (pedido do Luiz: cada dieta e
 *   fase come diferente). Vazio = o consumo da fórmula (consumoPctPV) × peso do animal.
 * fase: fase do gado da fórmula (cria, rip, tip); muda as faixas como na Nova Fórmula.
 */
export interface ProdutoComp {
  nome: string; tipo: TipoFormula; r: ResultadoFormula; consumoPctPV: number; ausentes?: ChaveNut[]; gmd?: number | null;
  gDia?: number | null; fase?: FaseFormula | null;
}

/**
 * Consumo sugerido em g por cabeça por dia, como vai no cocho: peso × consumo da fórmula.
 * No confinamento o consumo é de matéria seca, então divide pela MS da mistura (igual ao trato).
 */
export function consumoSugeridoG(tipo: TipoFormula, consumoPctPV: number, pesoKg: number, msPct?: number | null): number {
  const kg = pesoKg * consumoPctPV;
  const ms = TIPOS[tipo].base === 'ms' && msPct != null && msPct > 0 ? msPct / 100 : 1;
  return (kg / ms) * 1000;
}

/** Consumo em % do peso vivo (fração) a partir dos g por cabeça por dia como vão no cocho. Volta ao contrário de consumoSugeridoG. */
export function consumoPctDoG(tipo: TipoFormula, gDia: number, pesoKg: number, msPct?: number | null): number | null {
  if (!(pesoKg > 0) || !(gDia > 0)) return null;
  const ms = TIPOS[tipo].base === 'ms' && msPct != null && msPct > 0 ? msPct / 100 : 1;
  return (gDia / 1000) * ms / pesoKg;
}

/**
 * GMD de partida de cada tipo de produto, só para preencher a conta do custo da @ (o produtor troca pelo que espera).
 * Sal mineral e proteinado: ganho típico de pasto com suplemento leve; RIP, TIP e confinamento: as mesmas referências
 * da Nova Fórmula (sugestoesFormula.referenciaDaFase).
 */
export const GMD_REFERENCIA: Record<TipoFormula, number> = {
  sal_mineral: 0.4, proteinado: 0.3, proteico_energetico: 0.5, rip: 0.75, creep: 0.8, tip: 0.95, confinamento: 1.5, outro: 0.5,
};

/** O nutriente que mais pesa no preço de cada tipo: é por ele que medimos o custo-benefício. */
export const NUTRIENTE_CHAVE: Record<TipoFormula, { chave: 'pb' | 'ndt' | 'p'; nome: string }> = {
  sal_mineral: { chave: 'p', nome: 'fósforo' },
  proteinado: { chave: 'pb', nome: 'proteína' },
  proteico_energetico: { chave: 'pb', nome: 'proteína' },
  rip: { chave: 'pb', nome: 'proteína' },
  creep: { chave: 'pb', nome: 'proteína' },
  tip: { chave: 'ndt', nome: 'energia (NDT)' },
  confinamento: { chave: 'ndt', nome: 'energia (NDT)' },
  outro: { chave: 'pb', nome: 'proteína' },
};

export interface LinhaComp {
  nome: string; tipo: TipoFormula; custoKg: number;
  /** Consumo usado nas contas: % do peso vivo (fração) e g por cabeça por dia como vai no cocho. */
  consumoPctPV: number; gDia: number;
  /** true = o produtor digitou o consumo; false = veio da fórmula (ou do tipo). */
  consumoInformado: boolean;
  custoDia: number; custoMes: number;
  avaliacao: AvaliacaoNut[];
  ureiaAcima: boolean;
  criticos: number; atencao: number; pontos: number; // pontos: quanto menor, mais perto das faixas
  chave: { nome: string; valor: number; custoKg: number | null }; // R$ por kg do nutriente-chave entregue
  /** GMD esperado (kg/dia) e custo da @ produzida só com o produto (diária ÷ @ ganhas por dia). */
  gmd: number | null; custoArroba: number | null;
}

export interface ResultadoComp {
  linhas: LinhaComp[];
  mesmoTipo: boolean;
  melhorTipo: number | null; // índice do produto mais adequado ao tipo
  melhorCusto: number | null; // índice do melhor custo-benefício
  criterioCusto: 'nutriente' | 'diaria';
  menorArroba: number | null; // índice do menor custo da @ produzida (quando dá para calcular em pelo menos dois; crítico só ganha se todos forem)
}

/** rendimento: rendimento de carcaça das Configurações (0,5 = 50%), o mesmo do custo da @ da Nova Fórmula e do lote. */
export function compararProdutos(produtos: ProdutoComp[], pesoKg: number, cabecas: number, rendimento = 0.5): ResultadoComp {
  const linhas: LinhaComp[] = produtos.map((p) => {
    const ausentes = new Set<ChaveNut>(p.ausentes ?? []);
    if (ausentes.has('ca') || ausentes.has('p')) ausentes.add('caP');
    const informado = p.gDia != null && p.gDia > 0;
    const gDia = informado ? p.gDia! : consumoSugeridoG(p.tipo, p.consumoPctPV, pesoKg, p.r.mn.ms);
    // as faixas dos minerais dependem do consumo: com o consumo digitado, vale a % do peso que ele dá
    const consumoPctPV = (informado ? consumoPctDoG(p.tipo, gDia, pesoKg, p.r.mn.ms) : null) ?? p.consumoPctPV;
    const avaliacao = avaliarNutrientes(p.tipo, p.r, consumoPctPV, p.fase).map((a): AvaliacaoNut =>
      (ausentes.has(a.chave) ? { ...a, valor: null, status: 'sem_dado', critico: false, risco: undefined } : a));
    const max = TIPOS[p.tipo].ureiaMax;
    const ureiaAcima = max != null && p.r.ureiaPct > max;
    const criticos = avaliacao.filter((a) => a.critico).length + (ureiaAcima ? 1 : 0);
    const atencao = avaliacao.filter((a) => !a.critico && (a.status === 'abaixo' || a.status === 'acima' || a.status === 'incompleto')).length;
    const custoDia = (gDia / 1000) * p.r.custoKg;
    const nc = NUTRIENTE_CHAVE[p.tipo];
    const valor = ausentes.has(nc.chave) ? 0 : p.r.mn[nc.chave]; // preço é na matéria natural, então o nutriente também
    return {
      nome: p.nome, tipo: p.tipo, custoKg: p.r.custoKg, consumoPctPV, gDia, consumoInformado: informado, custoDia, custoMes: custoDia * 30 * Math.max(1, cabecas),
      avaliacao, ureiaAcima, criticos, atencao, pontos: criticos * 3 + atencao,
      chave: { nome: nc.nome, valor, custoKg: valor > 0 && p.r.custoKg > 0 ? p.r.custoKg / (valor / 100) : null },
      gmd: p.gmd != null && p.gmd > 0 ? p.gmd : null,
      custoArroba: custoDia > 0 ? custoArrobaNutricao(custoDia, p.gmd ?? null, rendimento) : null,
    };
  });
  const mesmoTipo = new Set(linhas.map((l) => l.tipo)).size <= 1;
  if (linhas.length < 2) return { linhas, mesmoTipo, melhorTipo: null, melhorCusto: null, criterioCusto: 'nutriente', menorArroba: null };

  // Mais adequado ao tipo: menos itens fora da faixa; empate = mais do nutriente-chave.
  let melhorTipo = 0;
  linhas.forEach((l, i) => {
    const m = linhas[melhorTipo];
    if (l.pontos < m.pontos || (l.pontos === m.pontos && l.chave.valor > m.chave.valor)) melhorTipo = i;
  });

  // Custo-benefício: R$ por kg do nutriente-chave, entre os que não têm problema crítico.
  // Tipos com nutriente-chave diferente: compara a diária por cabeça.
  const mesmaChave = new Set(linhas.map((l) => NUTRIENTE_CHAVE[l.tipo].chave)).size === 1;
  const criterioCusto = mesmaChave ? 'nutriente' : 'diaria';
  const seguros = linhas.map((l, i) => ({ l, i })).filter(({ l }) => l.criticos === 0);
  const candidatos = (seguros.length ? seguros : linhas.map((l, i) => ({ l, i })))
    .filter(({ l }) => (criterioCusto === 'nutriente' ? l.chave.custoKg != null : l.custoDia > 0));
  let melhorCusto: number | null = null;
  for (const { l, i } of candidatos) {
    const v = criterioCusto === 'nutriente' ? l.chave.custoKg! : l.custoDia;
    const atual = melhorCusto == null ? Infinity : criterioCusto === 'nutriente' ? linhas[melhorCusto].chave.custoKg! : linhas[melhorCusto].custoDia;
    if (v < atual) melhorCusto = i;
  }
  // Menor custo da @ produzida: também só entre os sem problema crítico (quando houver algum).
  const comArroba = (seguros.length ? seguros : linhas.map((l, i) => ({ l, i }))).filter(({ l }) => l.custoArroba != null);
  let menorArroba: number | null = null;
  if (linhas.filter((l) => l.custoArroba != null).length >= 2) for (const { l, i } of comArroba) if (menorArroba == null || l.custoArroba! < linhas[menorArroba].custoArroba!) menorArroba = i;
  return { linhas, mesmoTipo, melhorTipo, melhorCusto, criterioCusto, menorArroba };
}

/** Produto digitado ou lido da foto vira uma "fórmula" de um ingrediente só (100%). */
export function produtoAvulso(nome: string, tipo: TipoFormula, consumoPctPV: number, ing: Omit<IngredienteNut, 'id' | 'nome'>, ausentes?: ChaveNut[], gmd?: number | null): ProdutoComp {
  return { nome, tipo, consumoPctPV, ausentes, gmd, r: calcularFormula([{ ingredienteId: 1, qtd: 100 }], [{ ...ing, id: 1, nome }]) };
}

// ---------- Comparar ingredientes (compra) ----------
// Pedido do Luiz (04/12/2026): comparar dois núcleos, ou milho triturado × DDG, antes de comprar.
// Tudo na matéria natural, como o preço: R$ por kg do nutriente = preço ÷ (teor ÷ 100).

/** kgPorTon: quanto do ingrediente entra numa tonelada de ração (núcleo); vazio = não conta o gasto por tonelada. */
export interface IngredienteComp { nome: string; ing: Omit<IngredienteNut, 'id' | 'nome'>; kgPorTon?: number | null }

export type ChaveCompra = 'pb' | 'ndt' | 'p';
export const NOME_CHAVE_COMPRA: Record<ChaveCompra, string> = { pb: 'proteína (PB)', ndt: 'energia (NDT)', p: 'fósforo' };

export interface LinhaIng {
  nome: string; preco: number; precoTon: number; ms: number;
  /** R$ por kg de matéria seca: o que de fato o boi come (silagem tem muita água). */
  precoKgMs: number | null;
  pb: number; ndt: number; ca: number; p: number;
  /** Parte da proteína vem de ureia (nitrogênio não proteico): tem limite de uso. */
  temUreia: boolean;
  rsKg: Record<ChaveCompra, number | null>;
  kgPorTon: number | null; custoTonRacao: number | null;
}

export interface ResultadoIng {
  linhas: LinhaIng[];
  /** índice do mais barato em cada nutriente (só quando pelo menos dois têm o nutriente). */
  maisBarato: Record<ChaveCompra, number | null>;
  /** índice do menor preço por kg de matéria seca. */
  menorPrecoMs: number | null;
  /** índice do núcleo que sai mais barato na tonelada de ração (quando pelo menos dois têm o kg por tonelada). */
  menorPorTon: number | null;
}

/** Mínimo do teor para o nutriente contar na disputa: fósforo só em núcleo e mineral (milho tem 0,25% e não é comprado por isso). */
const TEOR_MINIMO: Record<ChaveCompra, number> = { pb: 0.5, ndt: 0.5, p: 1 };

export function compararIngredientes(itens: IngredienteComp[]): ResultadoIng {
  const linhas: LinhaIng[] = itens.map(({ nome, ing, kgPorTon }) => {
    const preco = ing.preco > 0 ? ing.preco : 0;
    const rs = (teor: number, k: ChaveCompra) => (preco > 0 && teor >= TEOR_MINIMO[k] ? preco / (teor / 100) : null);
    const kt = kgPorTon != null && kgPorTon > 0 ? kgPorTon : null;
    return {
      nome, preco, precoTon: preco * 1000, ms: ing.ms,
      precoKgMs: preco > 0 && ing.ms > 0 ? preco / (ing.ms / 100) : null,
      pb: ing.pb, ndt: ing.ndt, ca: ing.ca, p: ing.p,
      temUreia: !!ing.ureia || (ing.ureiaTeor ?? 0) > 0,
      rsKg: { pb: rs(ing.pb, 'pb'), ndt: rs(ing.ndt, 'ndt'), p: rs(ing.p, 'p') },
      kgPorTon: kt, custoTonRacao: kt != null && preco > 0 ? kt * preco : null,
    };
  });
  const menor = (v: (l: LinhaIng) => number | null) => {
    const ok = linhas.map((l, i) => ({ i, x: v(l) })).filter((o): o is { i: number; x: number } => o.x != null);
    if (ok.length < 2) return null;
    return ok.reduce((a, b) => (b.x < a.x ? b : a)).i;
  };
  return {
    linhas,
    maisBarato: { pb: menor((l) => l.rsKg.pb), ndt: menor((l) => l.rsKg.ndt), p: menor((l) => l.rsKg.p) },
    menorPrecoMs: menor((l) => l.precoKgMs),
    menorPorTon: menor((l) => l.custoTonRacao),
  };
}

/**
 * Preço que empata: até quanto o ingrediente "b" pode custar por kg para entregar o nutriente pelo mesmo preço do "a".
 * Ex.: se o milho dá o NDT a R$ 1,54/kg, o DDG empata em 1,54 × 77% = R$ 1,19/kg.
 */
export function precoQueEmpata(a: LinhaIng, b: LinhaIng, k: ChaveCompra): number | null {
  const ref = a.rsKg[k];
  const teor = b[k];
  return ref != null && teor >= TEOR_MINIMO[k] ? ref * (teor / 100) : null;
}
