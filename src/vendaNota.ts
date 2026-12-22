// Venda do lote pela nota fiscal de venda (pedido do Luiz, 2026-12-20): o PDF, o XML ou a foto da nota de venda
// preenche o formulário "Venda ou morte" do lote. Aqui ficam só as contas (sem tela e sem banco), para dar para testar.
//
// A nota de venda de gado vem de três jeitos:
//  - por cabeça (CB, UN): preço por cabeça = valor dos animais ÷ cabeças;
//  - por arroba (@), como o frigorífico faz: as @ são de carcaça (no boi magro, peso vivo ÷ 30, que dá o mesmo que
//    50% de rendimento). Preço da @ = valor ÷ @; o rendimento sai das @ e do peso vivo (da nota, da pesagem do lote
//    ou, sem nada disso, do rendimento da Configuração);
//  - por quilo: kg vivo vira venda por cabeça (peso = kg ÷ cabeças); kg de carcaça vira arroba (kg ÷ 15).
// Em todos, o valor da venda no app fica igual ao valor dos animais na nota, centavo por centavo: os números exatos
// ficam guardados por trás dos campos, que mostram só 2 casas.
import { AVISO_ARROBA, sem, type DadosNota } from './notaFiscal';
import type { Lote, Venda } from './db';

export type KgDaNota = 'vivo' | 'carcaca';

export interface ContextoVenda {
  /** Preço da @ e rendimento de carcaça da Configuração (0,5 = 50%). */
  precoArroba: number; rendimento: number;
  /** Peso vivo médio do lote numa data, pelas pesagens (null: não dá para saber). */
  pesoNaData: (data: string) => number | null;
}

export interface VendaDaNota {
  modo: 'arroba' | 'cabeca';
  cabecas: number | null;
  /** Peso vivo médio (kg) e de onde veio: da nota, da pesagem do lote ou do rendimento da Configuração. */
  peso: number | null; origemPeso: 'nota' | 'lote' | 'rendimento' | null;
  /** R$ por @ (modo arroba) ou por cabeça (modo cabeça), sem arredondar. */
  preco: number | null;
  /** Arrobas de carcaça de todas as cabeças (só no modo arroba). */
  arrobas: number | null;
  /** Rendimento de carcaça que fecha as @ com o peso vivo (só no modo arroba). */
  rendimento: number | null;
  /** Valor dos animais na nota (bruto, antes dos descontos). */
  valor: number | null;
  /** Nota em quilo: lido como kg vivo ou de carcaça, o total, o preço do kg e se a nota escreve qual é (senão, foi adivinhado). */
  kg: { tipo: KgDaNota; total: number; precoKg: number | null; escrito: boolean } | null;
  comprador: string | null;
  /** Funrural, RAT e SENAR que o comprador descontou (vai no campo "Funrural e outros descontos"). */
  descontos: number;
  avisos: string[];
}

/** Rendimento de carcaça em que dá para acreditar. Fora disso, o peso não é o peso vivo daquela venda. */
export const RENDIMENTO_OK: readonly [number, number] = [0.4, 0.7];
const rendOk = (r: number | null) => r != null && r >= RENDIMENTO_OK[0] && r <= RENDIMENTO_OK[1];
const r1 = (x: number) => Math.round(x * 10) / 10;
const pesoOk = (p: number | null | undefined): p is number => p != null && p >= 20 && p <= 1500;

/** Rendimento de carcaça: @ de carcaça × 15 ÷ (cabeças × peso vivo). */
export function rendimentoDasArrobas(arrobas: number, cabecas: number, peso: number): number | null {
  return arrobas > 0 && cabecas > 0 && peso > 0 ? (arrobas * 15) / (cabecas * peso) : null;
}

/**
 * A nota em quilo não escreve se é peso vivo ou de carcaça: decide pelo peso por cabeça (perto do peso do lote = vivo;
 * perto da metade = carcaça) e, sem pesagem, pelo preço do kg (o da carcaça é a @ ÷ 15; o do vivo, a @ × rendimento ÷ 15).
 */
export function adivinharKg(kgTotal: number, cabecas: number | null, pesoLote: number | null, precoKg: number | null, ctx: Pick<ContextoVenda, 'precoArroba' | 'rendimento'>): KgDaNota {
  if (cabecas && pesoLote && pesoLote > 0) {
    const r = kgTotal / cabecas / pesoLote;
    if (r >= RENDIMENTO_OK[0] && r <= 0.72) return 'carcaca';
    if (r >= 0.85 && r <= 1.25) return 'vivo';
  }
  if (precoKg && precoKg > 0 && ctx.precoArroba > 0) {
    const carcaca = ctx.precoArroba / 15, vivo = (ctx.precoArroba * rendimentoConfig(ctx.rendimento)) / 15;
    return Math.abs(Math.log(precoKg / carcaca)) < Math.abs(Math.log(precoKg / vivo)) ? 'carcaca' : 'vivo';
  }
  return 'vivo';
}
const rendimentoConfig = (r: number) => (r > 0.2 && r <= 1 ? r : 0.5);

/**
 * O que a nota de venda põe em cada campo da venda. kgComo: a pessoa escolheu se o quilo da nota é vivo ou de
 * carcaça (quando a nota não escreve, o app adivinha e mostra a escolha).
 */
export function vendaDaNota(d: DadosNota, ctx: ContextoVenda, kgComo?: KgDaNota): VendaDaNota {
  const avisos = d.avisos.filter((a) => a !== AVISO_ARROBA);
  const cab = d.cabecas;
  const valor = d.valorAnimais;
  const pesoLote = d.data ? ctx.pesoNaData(d.data) : null;
  const pesoTransp = d.pesoTransporte && cab ? d.pesoTransporte / cab : null;
  const base = { cabecas: cab, valor, comprador: d.comprador, descontos: d.descontos ?? 0, avisos };

  let kg: VendaDaNota['kg'] = null;
  if (d.unidade === 'kg' && d.kg) {
    const precoKg = valor ? valor / d.kg : null;
    const tipo = kgComo ?? d.pesoDe ?? adivinharKg(d.kg, cab, pesoLote, precoKg, ctx);
    kg = { tipo, total: d.kg, precoKg, escrito: !!d.pesoDe };
  }

  // ---- por arroba: @ da nota ou kg de carcaça ÷ 15 ----
  const arrobas = d.unidade === 'arroba' && d.arrobas ? d.arrobas : kg?.tipo === 'carcaca' ? kg.total / 15 : null;
  if (arrobas) {
    const preco = valor ? valor / arrobas : null;
    const venda = (peso: number | null, origemPeso: VendaDaNota['origemPeso']): VendaDaNota => ({
      ...base, modo: 'arroba', peso, origemPeso, preco, arrobas, kg,
      rendimento: peso && cab ? rendimentoDasArrobas(arrobas, cab, peso) : null,
    });
    // peso vivo: o primeiro que fecha com um rendimento de verdade (o "peso médio" de carcaça não fecha)
    const daNota = [d.pesoInfo, pesoTransp].filter(pesoOk).map(r1);
    for (const p of daNota) if (cab && rendOk(rendimentoDasArrobas(arrobas, cab, p))) return venda(p, 'nota');
    if (pesoLote && cab && rendOk(rendimentoDasArrobas(arrobas, cab, r1(pesoLote)))) {
      if (daNota.length) avisos.push('O peso que está na nota não fecha com as arrobas (não parece o peso vivo). Usei o peso da pesagem do lote.');
      return venda(r1(pesoLote), 'lote');
    }
    if (!cab) return venda(pesoLote ? r1(pesoLote) : null, pesoLote ? 'lote' : null);
    const rend = rendimentoConfig(ctx.rendimento);
    const peso = r1((arrobas * 15) / (cab * rend));
    avisos.push(`A nota não traz o peso vivo. Calculei ${String(peso).replace('.', ',')} kg pelo rendimento de ${String(r1(rend * 100)).replace('.', ',')}% da Configuração. Se você pesou o gado na saída, troque o peso.`);
    return venda(peso, 'rendimento');
  }

  // ---- por cabeça (também kg vivo e nota sem unidade clara): valor ÷ cabeças ----
  if (d.unidade == null && valor && cab) avisos.push('A nota não diz se foi por cabeça, por quilo ou por arroba. Lancei por cabeça: o valor dos animais ÷ as cabeças.');
  const preco = valor && cab ? valor / cab : null;
  const kgVivo = kg && cab ? kg.total / cab : null;
  const [peso, origemPeso]: [number | null, VendaDaNota['origemPeso']] =
    pesoOk(kgVivo) ? [r1(kgVivo), 'nota']
      : pesoOk(d.pesoInfo) ? [r1(d.pesoInfo), 'nota']
        : pesoOk(pesoTransp) ? [r1(pesoTransp), 'nota']
          : pesoLote ? [r1(pesoLote), 'lote'] : [null, null];
  return { ...base, modo: 'cabeca', peso, origemPeso, preco, arrobas: null, rendimento: null, kg };
}

/** Preço no outro jeito de vender, para a venda continuar com o valor da nota (null: não dá para saber). */
export function precoNoModo(modo: 'arroba' | 'cabeca', valor: number | null, cabecas: number | null, arrobasTotal: number | null): number | null {
  if (!(valor && valor > 0)) return null;
  if (modo === 'cabeca') return cabecas && cabecas > 0 ? valor / cabecas : null;
  return arrobasTotal && arrobasTotal > 0 ? valor / arrobasTotal : null;
}

/** Texto guardado na venda (obs, até 300 letras). A chave fica sempre: é ela que avisa quando a nota se repete. */
export function resumoVendaParaObs(d: DadosNota): string {
  const montar = (destino: boolean, gta: boolean) => [
    `Venda pela NF ${d.numero ?? '?'}${d.serie ? ` série ${d.serie}` : ''}${d.emissao ? ` de ${d.emissao.split('-').reverse().join('/')}` : ''}`,
    d.comprador ? `Comprador: ${d.comprador}${d.docComprador ? ` (${d.docComprador})` : ''}` : null,
    gta && d.gta.length ? `GTA: ${d.gta.join(', ')}` : null,
    d.chave ? `Chave: ${d.chave}` : null,
    destino && d.destino ? `Destino: ${d.destino}` : null,
  ].filter(Boolean).join('. ') + '.';
  const t = [montar(true, true), montar(false, true), montar(false, false)].find((x) => x.length <= 300) ?? montar(false, false);
  return t.slice(0, 300);
}

/** Número da nota guardado na venda ("Venda pela NF 98765 ..."), para mostrar na lista de saídas. */
export const nfDaVenda = (obs?: string | null) => /^Venda pela NF (\d+)/.exec(obs ?? '')?.[1] ?? null;

export interface NotaUsada { tipo: 'venda' | 'compra'; lote: string; data?: string }

/**
 * A nota já foi lançada como venda (em qualquer lote) ou é a nota de COMPRA de um lote? Pela chave de acesso e, sem
 * ela (nota lida pela IA), pelo número da nota com o mesmo comprador (ou a mesma data, sem comprador).
 */
export function notaJaUsada(
  d: DadosNota,
  vendas: Pick<Venda, 'loteId' | 'data' | 'obs' | 'comprador'>[],
  lotes: Pick<Lote, 'id' | 'nome' | 'obs' | 'entradas'>[],
): NotaUsada | null {
  const nomeLote = (id: number) => lotes.find((l) => l.id === id)?.nome ?? 'outro lote';
  if (d.chave) {
    const v = vendas.find((x) => x.obs?.includes(d.chave!));
    if (v) return { tipo: 'venda', lote: nomeLote(v.loteId), data: v.data };
    const l = lotes.find((x) => [x.obs, ...(x.entradas ?? []).map((e) => e.obs)].some((o) => o?.includes(d.chave!)));
    if (l) return { tipo: 'compra', lote: l.nome };
  }
  if (d.numero) {
    const re = new RegExp(`^Venda pela NF ${d.numero}(?!\\d)`);
    const comp = d.comprador ? sem(d.comprador) : null;
    const v = vendas.find((x) => x.obs && re.test(x.obs) && (comp ? sem(x.comprador ?? '') === comp || sem(x.obs).includes(comp) : x.data === d.data));
    if (v) return { tipo: 'venda', lote: nomeLote(v.loteId), data: v.data };
  }
  return null;
}
