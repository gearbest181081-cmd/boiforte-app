// O que o app sugere para uma fórmula, conforme a fase do gado (Cria, RIP, TIP):
//  1. Ajustar os percentuais dos ingredientes que já estão nela para ficar mais barata
//     (ou para entrar na faixa), sem sair da faixa de PB, NDT, Ca:P, ureia e fibra.
//  2. Trocar um ingrediente por outro mais barato da biblioteca, refazendo os percentuais.
//  3. Riscos próprios da fase (ureia para bezerro, algodão no creep...).
//  4. A escala de fornecimento: adaptação e quanto dar por cabeça e pelo lote, conforme o peso sobe.
// Funções puras, testadas em sugestoesFormula.test.ts.
import { faixasDoTipo, type ChaveNut, type FaixaNut } from './faixas';
import { perfilDe, valorExtra, FASES_FORMULA, type FaseFormula, type IngredienteNut, type ResultadoFormula, type TipoFormula, type AlertaFormula } from './nutricao';

export interface ItemPct { ingredienteId: number; pct: number }

/** Núcleo, sal mineral, ureia, calcário, sal comum: a dose vem do fabricante ou é crítica. O app não mexe. */
export function travado(ing: IngredienteNut): boolean {
  if (ing.ureia) return true;
  if (ing.categoria && ing.categoria !== 'ingrediente') return true;
  if (/n[uú]cleo|sal mineral|mineral|premix|monensina|aditivo/i.test(ing.nome)) return true;
  return ing.ndt <= 0 || (ing.ureiaTeor ?? 0) > 0;
}

const ALGODAO = /algod/i;
const CAROCO = /caro[cç]o de algod/i;

/** Máximo de inclusão (%) de alguns alimentos, para a sugestão não exagerar. */
function limiteInclusao(ing: IngredienteNut, fase?: FaseFormula | null): number {
  if (fase === 'cria' && ALGODAO.test(ing.nome)) return 0; // gossipol: bezerro novo é sensível
  if (CAROCO.test(ing.nome)) return 15; // gossipol e gordura
  if (/ddg/i.test(ing.nome)) return 40;
  if (/polpa c[ií]trica/i.test(ing.nome)) return 40;
  return 100;
}

// ---------- Conta rápida (a busca testa milhares de combinações) ----------
interface Vetor { custo: number; ms: number; pb: number; ndt: number; ca: number; p: number; ureia: number; fb: number | null }
function vetor(ing: IngredienteNut): Vetor {
  return { custo: ing.preco, ms: ing.ms, pb: ing.pb, ndt: ing.ndt, ca: ing.ca, p: ing.p, ureia: ing.ureia ? 100 : ing.ureiaTeor ?? 0, fb: valorExtra(ing, 'fb') ?? null };
}

interface Contexto {
  base: 'mn' | 'ms';
  faixas: Partial<Record<ChaveNut, FaixaNut>>;
  ureiaMax?: number;
}

function contexto(tipo: TipoFormula, fase: FaseFormula | null | undefined, consumoPctPV: number): Contexto {
  const perfil = perfilDe(tipo, fase);
  return { base: perfil.base, faixas: faixasDoTipo(tipo, consumoPctPV, fase), ureiaMax: perfil.ureiaMax };
}

interface Conta { custo: number; pb: number; ndt: number; ca: number; p: number; caP: number | null; ureia: number; fb: number | null }
function conta(x: number[], vs: Vetor[], ctx: Contexto): Conta {
  let tot = 0;
  const s = { custo: 0, ms: 0, pb: 0, ndt: 0, ca: 0, p: 0, ureia: 0, fb: 0 };
  let fbFalta = false;
  for (let i = 0; i < x.length; i++) {
    if (x[i] <= 0) continue;
    const v = vs[i];
    tot += x[i];
    s.custo += x[i] * v.custo; s.ms += x[i] * v.ms; s.pb += x[i] * v.pb; s.ndt += x[i] * v.ndt; s.ca += x[i] * v.ca; s.p += x[i] * v.p; s.ureia += x[i] * v.ureia;
    if (v.fb == null) fbFalta = true; else s.fb += x[i] * v.fb;
  }
  if (tot <= 0) return { custo: 0, pb: 0, ndt: 0, ca: 0, p: 0, caP: null, ureia: 0, fb: null };
  const k = ctx.base === 'ms' && s.ms > 0 ? 100 / s.ms : 1 / tot; // ms: (soma / tot) × 100 / (ms / tot)
  return {
    custo: s.custo / tot, pb: s.pb * k, ndt: s.ndt * k, ca: s.ca * k, p: s.p * k,
    caP: s.p > 0 ? s.ca / s.p : null, ureia: s.ureia / tot, fb: fbFalta ? null : s.fb * k,
  };
}

/** Folga para dentro da faixa: a sugestão não encosta no limite de PB e NDT (15% da largura da faixa). */
const FOLGA = 0.15;
/** Quanto a fórmula está fora das faixas (0 = tudo dentro). Cada nutriente conta em proporção. */
function desvio(c: Conta, ctx: Contexto): number {
  let d = 0;
  const fora = (v: number | null, f?: FaixaNut, folga = 0) => {
    if (v == null || !f) return 0;
    const largura = f.min != null && f.max != null ? (f.max - f.min) * folga : null;
    const min = f.min != null ? (largura != null ? f.min + largura : f.min * (1 + folga / 5)) : undefined;
    const max = f.max != null ? (largura != null ? f.max - largura : f.max * (1 - folga / 5)) : undefined;
    if (min != null && v < min) return (min - v) / Math.max(min, 1e-6);
    if (max != null && v > max) return (v - max) / Math.max(max, 1e-6);
    return 0;
  };
  d += fora(c.pb, ctx.faixas.pb, FOLGA) * 2;
  d += fora(c.ndt, ctx.faixas.ndt, FOLGA) * 2;
  d += fora(c.caP, ctx.faixas.caP);
  d += fora(c.ca, ctx.faixas.ca) * 0.5;
  d += fora(c.p, ctx.faixas.p) * 0.5;
  d += fora(c.fb, ctx.faixas.fb);
  if (ctx.ureiaMax != null && c.ureia > ctx.ureiaMax) d += 3 * (c.ureia - ctx.ureiaMax) / Math.max(ctx.ureiaMax, 1);
  return d;
}

/** Peso do desvio em R$/kg: entrar na faixa vale mais que qualquer economia. */
const PENALIDADE = 100;
const nota = (c: Conta, ctx: Contexto) => c.custo + PENALIDADE * desvio(c, ctx);

/**
 * Busca local: tira um pouco de um ingrediente e põe em outro, sempre que a nota melhora
 * (passos de 5, 1 e 0,25 ponto percentual). Só mexe em quem não está travado.
 */
function buscar(x0: number[], vs: Vetor[], moveis: number[], limites: number[], ctx: Contexto): number[] {
  const x = x0.slice();
  let atual = nota(conta(x, vs, ctx), ctx);
  for (const passo of [5, 1, 0.25]) {
    for (let it = 0; it < 400; it++) {
      let melhor = atual, de = -1, para = -1;
      for (const a of moveis) {
        if (x[a] < passo - 1e-9) continue;
        for (const b of moveis) {
          if (a === b || x[b] + passo > limites[b] + 1e-9) continue;
          x[a] -= passo; x[b] += passo;
          const n = nota(conta(x, vs, ctx), ctx);
          x[a] += passo; x[b] -= passo;
          if (n < melhor - 1e-7) { melhor = n; de = a; para = b; }
        }
      }
      if (de < 0) break;
      x[de] -= passo; x[para] += passo; atual = melhor;
    }
  }
  return x.map((v) => Math.round(v * 100) / 100);
}

export interface Mudanca { ingredienteId: number; de: number; para: number } // % da mistura
export interface SugestaoPercentual {
  itens: ItemPct[];
  mudancas: Mudanca[];
  custoAntes: number; custoDepois: number; // R$/kg
  /** Nutrientes que estavam fora da faixa e a sugestão põe para dentro. */
  corrige: string[];
  /** PB e NDT antes e depois (na base da faixa: matéria natural ou seca). */
  pb: [number, number]; ndt: [number, number];
  dentroAntes: boolean; dentroDepois: boolean;
}

const NOME_NUT: Record<string, string> = { pb: 'PB', ndt: 'NDT', caP: 'Ca:P', ca: 'cálcio', p: 'fósforo', fb: 'fibra', ureia: 'ureia' };
function foraDaFaixa(c: Conta, ctx: Contexto): string[] {
  const out: string[] = [];
  const f = (k: keyof typeof NOME_NUT, v: number | null, faixa?: FaixaNut) => {
    if (v == null || !faixa) return;
    if ((faixa.min != null && v < faixa.min - 1e-9) || (faixa.max != null && v > faixa.max + 1e-9)) out.push(k);
  };
  f('pb', c.pb, ctx.faixas.pb); f('ndt', c.ndt, ctx.faixas.ndt); f('caP', c.caP, ctx.faixas.caP);
  f('ca', c.ca, ctx.faixas.ca); f('p', c.p, ctx.faixas.p); f('fb', c.fb, ctx.faixas.fb);
  if (ctx.ureiaMax != null && c.ureia > ctx.ureiaMax + 1e-9) out.push('ureia');
  return out;
}

interface Preparado { ids: number[]; ings: IngredienteNut[]; vs: Vetor[]; x: number[] }
function preparar(itens: ItemPct[], ingredientes: IngredienteNut[]): Preparado | null {
  const mapa = new Map(ingredientes.map((i) => [i.id, i]));
  const validos = itens.filter((i) => i.pct > 0 && mapa.has(i.ingredienteId));
  if (validos.length !== itens.filter((i) => i.pct > 0).length || !validos.length) return null; // ingrediente apagado: não sugere
  const tot = validos.reduce((s, i) => s + i.pct, 0);
  const ings = validos.map((i) => mapa.get(i.ingredienteId)!);
  return { ids: validos.map((i) => i.ingredienteId), ings, vs: ings.map(vetor), x: validos.map((i) => (i.pct / tot) * 100) };
}

/** Converte os itens da fórmula (kg ou %) para % da mistura. */
export function emPercentual(itens: { ingredienteId: number; qtd: number }[]): ItemPct[] {
  const tot = itens.reduce((s, i) => s + (i.qtd > 0 ? i.qtd : 0), 0);
  return itens.filter((i) => i.qtd > 0).map((i) => ({ ingredienteId: i.ingredienteId, pct: tot > 0 ? (i.qtd / tot) * 100 : 0 }));
}

/**
 * Sugere novos percentuais com os mesmos ingredientes. Devolve null quando não há o que melhorar
 * (já está no mais barato dentro da faixa, ou não há o que mexer).
 */
export function sugerirPercentuais(itens: ItemPct[], ingredientes: IngredienteNut[], tipo: TipoFormula, fase: FaseFormula | null | undefined, consumoPctPV: number): SugestaoPercentual | null {
  if (tipo === 'outro') return null;
  const pr = preparar(itens, ingredientes);
  if (!pr) return null;
  const ctx = contexto(tipo, fase, consumoPctPV);
  const moveis = pr.ings.map((g, i) => (travado(g) ? -1 : i)).filter((i) => i >= 0);
  if (moveis.length < 2) return null;
  const limites = pr.ings.map((g, i) => Math.max(limiteInclusao(g, fase), pr.x[i])); // quem já passa do limite não é forçado a cair
  const y = buscar(pr.x, pr.vs, moveis, limites, ctx);
  return montarSugestao(pr, y, ctx);
}

function montarSugestao(pr: Preparado, y: number[], ctx: Contexto, ids = pr.ids, vsDepois = pr.vs): SugestaoPercentual | null {
  const antes = conta(pr.x, pr.vs, ctx), depois = conta(y, vsDepois, ctx);
  const foraAntes = foraDaFaixa(antes, ctx), foraDepois = foraDaFaixa(depois, ctx);
  const corrige = foraAntes.filter((k) => !foraDepois.includes(k)).map((k) => NOME_NUT[k]);
  const piora = foraDepois.some((k) => !foraAntes.includes(k));
  const economia = antes.custo - depois.custo;
  const todos = [...pr.ids, ...ids.filter((id) => !pr.ids.includes(id))];
  const mudancas = todos.map((id) => {
    const a = pr.ids.indexOf(id), b = ids.indexOf(id);
    return { ingredienteId: id, de: a >= 0 ? pr.x[a] : 0, para: b >= 0 ? y[b] : 0 };
  }).filter((m) => Math.abs(m.para - m.de) >= 0.25);
  if (piora || !mudancas.length) return null;
  if (!corrige.length && economia < Math.max(0.003, antes.custo * 0.005)) return null; // menos de 0,5%: não vale a mudança
  return {
    itens: ids.map((id, i) => ({ ingredienteId: id, pct: y[i] })).filter((i) => i.pct > 0),
    mudancas, custoAntes: antes.custo, custoDepois: depois.custo, corrige, pb: [antes.pb, depois.pb], ndt: [antes.ndt, depois.ndt],
    dentroAntes: !foraAntes.length, dentroDepois: !foraDepois.length,
  };
}

export interface SugestaoTroca extends SugestaoPercentual { sai: number; entra: number; avisos: string[] }

/** Avisos de um ingrediente na fase (aparecem junto da troca sugerida). */
export function avisosIngrediente(ing: IngredienteNut, fase?: FaseFormula | null): string[] {
  const out: string[] = [];
  if (CAROCO.test(ing.nome)) out.push('Caroço de algodão: no máximo 15% da mistura (gossipol e gordura) e nunca para bezerro.');
  else if (ALGODAO.test(ing.nome) && fase !== 'cria') out.push('Algodão tem gossipol: evite em touros e bezerros.');
  if (/ddg/i.test(ing.nome)) out.push('DDG varia muito de lote para lote: peça a análise e confira o enxofre.');
  if (/polpa c[ií]trica/i.test(ing.nome)) out.push('Polpa cítrica tem muito cálcio: confira a relação Ca:P.');
  if (/sorgo/i.test(ing.nome)) out.push('Sorgo precisa ser bem moído; inteiro passa sem digerir.');
  return out;
}

/**
 * Troca de um ingrediente por outro mais barato da biblioteca, refazendo os percentuais.
 * Só entra quem fica pelo menos 1% mais barato que o melhor ajuste sem trocar nada. Até 3 sugestões.
 */
export function sugerirTrocas(itens: ItemPct[], ingredientes: IngredienteNut[], tipo: TipoFormula, fase: FaseFormula | null | undefined, consumoPctPV: number, max = 3): SugestaoTroca[] {
  if (tipo === 'outro') return [];
  const pr = preparar(itens, ingredientes);
  if (!pr) return [];
  const ctx = contexto(tipo, fase, consumoPctPV);
  const moveisIdx = pr.ings.map((g, i) => (travado(g) ? -1 : i)).filter((i) => i >= 0);
  if (!moveisIdx.length) return [];
  const limitesBase = pr.ings.map((g, i) => Math.max(limiteInclusao(g, fase), pr.x[i]));
  // Referência: o melhor que dá sem trocar ingrediente.
  const ref = moveisIdx.length >= 2 ? buscar(pr.x, pr.vs, moveisIdx, limitesBase, ctx) : pr.x;
  const contaRef = conta(ref, pr.vs, ctx);
  const notaRef = nota(contaRef, ctx);

  const naFormula = new Set(pr.ids);
  const candidatos = ingredientes.filter((g) => g.id != null && !naFormula.has(g.id) && (g as { ativo?: boolean }).ativo !== false && g.preco > 0 && !travado(g)
    && (ctx.base === 'ms' || g.ms >= 80) && limiteInclusao(g, fase) > 0);
  const out: SugestaoTroca[] = [];
  for (const i of moveisIdx) {
    for (const c of candidatos) {
      const ids = pr.ids.slice(); ids[i] = c.id!;
      const ings = pr.ings.slice(); ings[i] = c;
      const vs = pr.vs.slice(); vs[i] = vetor(c);
      const limites = ings.map((g, j) => (j === i ? limiteInclusao(g, fase) : limitesBase[j]));
      const x0 = pr.x.slice();
      if (x0[i] > limites[i]) { // não cabe tudo: o resto vai para o maior alimento que se mexe
        const sobra = x0[i] - limites[i]; x0[i] = limites[i];
        const outro = moveisIdx.filter((j) => j !== i).sort((a, b) => x0[b] - x0[a])[0];
        if (outro == null) continue;
        x0[outro] += sobra;
      }
      const moveis = ings.map((g, j) => (travado(g) ? -1 : j)).filter((j) => j >= 0);
      const y = moveis.length >= 2 ? buscar(x0, vs, moveis, limites, ctx) : x0;
      const cy = conta(y, vs, ctx);
      if (desvio(cy, ctx) > 1e-9 && nota(cy, ctx) >= notaRef) continue; // fora da faixa e não melhora
      if (foraDaFaixa(cy, ctx).some((k) => !foraDaFaixa(contaRef, ctx).includes(k))) continue;
      if (!(cy.custo < contaRef.custo * 0.99)) continue;
      if (y[i] < 0.25) continue; // a "troca" virou só tirar o ingrediente: isso é ajuste, não troca
      const s = montarSugestao(pr, y, ctx, ids, vs);
      if (!s) continue;
      out.push({ ...s, sai: pr.ids[i], entra: c.id!, avisos: avisosIngrediente(c, fase) });
    }
  }
  // Melhor por ingrediente que entra (sem repetir), da maior economia para a menor.
  out.sort((a, b) => a.custoDepois - b.custoDepois);
  const vistos = new Set<number>();
  return out.filter((s) => (vistos.has(s.entra) ? false : (vistos.add(s.entra), true))).slice(0, max);
}

// ---------- Riscos da fase ----------
/** Riscos que dependem da fase do gado (além das faixas de nutrientes). */
export function riscosDaFase(fase: FaseFormula | null | undefined, tipo: TipoFormula, r: ResultadoFormula, ingredientes: IngredienteNut[]): AlertaFormula[] {
  if (!fase || r.totalKg <= 0) return [];
  const mapa = new Map(ingredientes.map((i) => [i.id, i]));
  const nomes = r.inclusao.filter((i) => i.pct > 0).map((i) => ({ ing: mapa.get(i.ingredienteId), pct: i.pct })).filter((x) => !!x.ing) as { ing: IngredienteNut; pct: number }[];
  const out: AlertaFormula[] = [];
  if (fase === 'cria') {
    if (r.ureiaPct > 0 && tipo !== 'creep') {
      out.push({ nivel: 'atencao', texto: 'Tem ureia e é para a Cria.', risco: 'Bezerro com menos de 6 meses não aproveita ureia e pode se intoxicar: deixe o bezerro fora deste cocho (use creep separado).' });
    }
    const alg = nomes.filter((x) => ALGODAO.test(x.ing.nome));
    if (alg.length) {
      out.push({ nivel: tipo === 'creep' ? 'ruim' : 'atencao', texto: `${alg.map((x) => x.ing.nome).join(', ')} na Cria.`, risco: 'O gossipol do algodão faz mal a bezerro novo e a touro (fertilidade). Prefira farelo de soja ou DDG.' });
    }
  }
  if (fase === 'tip') {
    const grao = perfilDe(tipo, fase).base === 'ms' || r.mn.ndt >= 65;
    if (grao && r.caP != null && r.caP < 2) {
      out.push({ nivel: 'atencao', texto: `Ca:P de ${r.caP.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}:1 em dieta de grão.`, risco: 'Para machos na terminação, o mais seguro é Ca:P de 2:1: evita cálculo urinário (pedra). Um pouco de calcário resolve.' });
    }
  }
  if (fase === 'rip' && tipo === 'sal_mineral') {
    out.push({ nivel: 'atencao', texto: 'Só sal mineral na recria.', risco: 'Na seca o capim tem pouca proteína e a recria fica parada. Proteinado ou proteico energético costuma pagar.' });
  }
  for (const x of nomes) if (CAROCO.test(x.ing.nome) && x.pct > 15) {
    out.push({ nivel: 'ruim', texto: `Caroço de algodão em ${x.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% da mistura.`, risco: 'Acima de 15% o gossipol e a gordura derrubam o consumo e podem intoxicar.' });
  }
  return out;
}

// ---------- Escala de fornecimento ----------
export interface LinhaEscalaFormula { de: number; ate: number; rotulo: string; fracao: number; peso: number; kgCab: number; kgLote: number; custoCab: number }
export interface EscalaFormula { linhas: LinhaEscalaFormula[]; diasAdaptacao: number; totalKgCab: number; totalKgLote: number; custoTotalCab: number; custoTotalLote: number }

/**
 * Adaptação: dieta de grão (consumo de 1% do PV ou mais) sobe em três degraus de 7 dias (1/3, 2/3, cheio);
 * proteico energético, RIP ou qualquer mistura com ureia, em dois degraus de 7 dias (metade, cheio).
 * Sal mineral e proteinado sem ureia: sem adaptação.
 */
export function degrausAdaptacao(tipo: TipoFormula, consumoPctPV: number, ureiaPct: number): { dias: number; fracao: number }[] {
  if (tipo === 'sal_mineral' || tipo === 'outro') return [];
  if (consumoPctPV >= 0.01) return [{ dias: 7, fracao: 1 / 3 }, { dias: 7, fracao: 2 / 3 }];
  if (consumoPctPV >= 0.003 || ureiaPct >= 1) return [{ dias: 7, fracao: 0.5 }];
  return [];
}

/** Dias da escala sugeridos por fase. */
export const DIAS_ESCALA: Record<FaseFormula, number> = { cria: 120, rip: 150, tip: 100 };

export function escalaFornecimento(o: {
  tipo: TipoFormula; consumoPctPV: number; ureiaPct: number; pesoInicial: number; gmd: number; dias: number; cabecas: number; custoKg: number;
}): EscalaFormula {
  const dias = Math.max(1, Math.min(730, Math.round(o.dias)));
  const cab = Math.max(0, Math.round(o.cabecas));
  const gmd = Math.max(0, o.gmd);
  const degraus = o.consumoPctPV > 0 ? degrausAdaptacao(o.tipo, o.consumoPctPV, o.ureiaPct) : [];
  const blocos: { dias: number; fracao: number; rotulo: string }[] = degraus.map((d, i) => ({ ...d, rotulo: `Adaptação ${i + 1} (${Math.round(d.fracao * 100)}%)` }));
  const diasAdaptacao = degraus.reduce((s, d) => s + d.dias, 0);
  let resto = dias - Math.min(diasAdaptacao, dias);
  while (resto > 0) { const d = Math.min(30, resto); blocos.push({ dias: d, fracao: 1, rotulo: 'Consumo cheio' }); resto -= d; }
  const linhas: LinhaEscalaFormula[] = [];
  let dia = 1, totalKgCab = 0;
  for (const b of blocos) {
    const ate = Math.min(dias, dia + b.dias - 1);
    if (ate < dia) break;
    let kgBloco = 0;
    for (let d = dia; d <= ate; d++) kgBloco += (o.pesoInicial + gmd * (d - 1)) * o.consumoPctPV * b.fracao;
    const pesoMeio = o.pesoInicial + gmd * ((dia + ate) / 2 - 1);
    const kgCab = pesoMeio * o.consumoPctPV * b.fracao;
    linhas.push({ de: dia, ate, rotulo: b.rotulo, fracao: b.fracao, peso: pesoMeio, kgCab, kgLote: kgCab * cab, custoCab: kgCab * o.custoKg });
    totalKgCab += kgBloco;
    dia = ate + 1;
  }
  return { linhas, diasAdaptacao: Math.min(diasAdaptacao, dias), totalKgCab, totalKgLote: totalKgCab * cab, custoTotalCab: totalKgCab * o.custoKg, custoTotalLote: totalKgCab * cab * o.custoKg };
}

/** Peso e GMD de partida para a escala, por fase (o produtor muda na tela). */
export function referenciaDaFase(fase: FaseFormula | null | undefined, tipo: TipoFormula): { peso: number; gmd: number } {
  if (fase === 'cria') return tipo === 'creep' ? { peso: 120, gmd: 0.8 } : { peso: 420, gmd: 0.2 }; // creep: bezerro; o resto: vaca
  if (tipo === 'confinamento' && fase !== 'rip') return { peso: 420, gmd: 1.5 }; // confinamento de terminação ganha mais que a TIP
  if (fase === 'tip') return { peso: 420, gmd: 0.95 };
  return { peso: 250, gmd: 0.75 };
}

export const nomeFase = (f: FaseFormula) => FASES_FORMULA[f].nome;
