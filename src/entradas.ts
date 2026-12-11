// Acrescentar animais a um lote que já existe (pedido do Luiz, 2026-12-11): "no lote dê a opção de acrescentar +
// animal ao lote, dando melhor controle para gerenciar os gastos antes e depois de acrescentar mais animais".
//
// A entrada fica guardada no próprio lote (lote.entradas), como as mudanças de fase. O que ela muda:
//  - cabeças: qtdCabecas sobe na hora; nas contas por dia (rateio, cabeça-dias, diária) os novos contam do dia da
//    entrada em diante (cabecasNoDia em financeiro.ts);
//  - peso: com o peso dos novos, o app grava uma pesagem com o peso médio do lote juntado. A mudança de peso que veio
//    só dos novos ("salto") sai do GMD e do ganho (pontosDoLote em db.ts), senão o GMD despencaria ou dispararia;
//  - compra: o que foi pago pelos novos vira um lançamento "Compra de animais" do lote (origem entrada_lote), ligado à
//    entrada pelo criadoEm. O servidor refaz o valor (bf_recalcular), como na compra do lote.
//  - gastos antes × depois: custosAntesDepois (financeiro.ts) separa os gastos em antes e depois de cada entrada e diz
//    quanto cada grupo de animais já custou por cabeça (cada grupo só leva os gastos dos dias em que estava no lote).
import { db, pontosDoLote, trocaDoApp, type EntradaAnimais, type Lote, type Pesagem } from './db';
import { ErroValidacao } from './validar';
import { custoCompra, type CustoFase, type GrupoDoLote } from './financeiro';
import { fmtData, hojeISO, pesoEstimado } from './calc';

export const MAX_ENTRADAS = 100;
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;
const r1 = (v: number) => Math.round(v * 10) / 10;

export interface CompraEntrada { precoCab: number; comissaoPct: number; frete: number; nfGta: number }
export interface DadosEntrada {
  data: string;
  cabecas: number;
  /** Peso médio dos animais que entraram (kg). */
  pesoMedio?: number | null;
  /** Peso médio do lote no dia, antes de juntar (kg). Vazio: o app usa a pesagem do dia ou a estimativa. */
  pesoLote?: number | null;
  origem?: string;
  obs?: string;
  /** Quanto pagou pelos novos. Sem preço por cabeça, não lança compra. */
  compra?: CompraEntrada | null;
}

/** Cabeças do lote num dia, antes de uma entrada nesse dia (as vendas desse dia ainda contam, como em cabecasNoDia). */
export function cabecasNaData(lote: Pick<Lote, 'qtdCabecas' | 'entradas'>, vendas: { data: string; cabecas: number }[], data: string): number {
  const saiuDepois = vendas.filter((v) => v.data >= data).reduce((s, v) => s + v.cabecas, 0);
  const entrouDepois = (lote.entradas ?? []).filter((e) => e.data > data).reduce((s, e) => s + e.cabecas, 0);
  return Math.max(0, lote.qtdCabecas + saiuDepois - entrouDepois);
}

/** Peso médio do lote num dia: a pesagem desse dia ou a estimativa (última pesagem + GMD × dias). */
export function pesoDoLoteNaData(lote: Pick<Lote, 'entradas' | 'controle' | 'gmdMeta'>, pesagens: Pesagem[], data: string): { peso: number | null; pesado: boolean } {
  const ate = pesagens.filter((p) => p.data <= data);
  const peso = pesoEstimado(pontosDoLote(ate, lote), data, lote.gmdMeta);
  return { peso: peso != null && peso > 0 ? r1(peso) : null, pesado: ate.some((p) => p.data === data) };
}

/** Peso médio do lote depois de juntar os novos (média ponderada pelas cabeças). */
export function pesoJuntado(cabecasAntes: number, pesoLote: number | null | undefined, cabecas: number, pesoMedio: number | null | undefined): number | null {
  if (!(pesoMedio && pesoMedio > 0)) return null;
  if (cabecasAntes <= 0) return pesoMedio;
  if (!(pesoLote && pesoLote > 0)) return null;
  return (cabecasAntes * pesoLote + cabecas * pesoMedio) / (cabecasAntes + cabecas);
}

export const valorCompraEntrada = (cabecas: number, c: CompraEntrada) => Math.round(custoCompra(cabecas, c.precoCab, c.comissaoPct, c.frete, c.nfGta) * 100) / 100;

/** Grava a entrada: cabeças no lote, pesagem do lote juntado e a compra. Tudo junto: ou grava tudo, ou nada. */
export async function acrescentarAnimais(loteId: number, d: DadosEntrada): Promise<{ pesoJuntado: number | null; entrada: EntradaAnimais }> {
  return db.transaction('rw', db.lotes, db.pesagens, db.lancamentos, db.vendas, async () => {
    const lote = await db.lotes.get(loteId);
    if (!lote) throw new ErroValidacao('Lote não encontrado.');
    if (lote.encerrado) throw new ErroValidacao('Este lote está encerrado. Reabra o lote antes de acrescentar animais.');
    if (!Number.isInteger(d.cabecas) || d.cabecas < 1) throw new ErroValidacao('Informe quantas cabeças entraram.');
    if (d.cabecas > 100_000) throw new ErroValidacao('Cabeças demais para uma entrada.');
    if (!DATA_RE.test(d.data)) throw new ErroValidacao('Informe a data da entrada.');
    if (d.data < lote.dataEntrada) throw new ErroValidacao(`A data é antes do começo do lote (${lote.dataEntrada.split('-').reverse().join('/')}).`);
    if (d.data > hojeISO()) throw new ErroValidacao('A data da entrada não pode ser no futuro.');
    if ((lote.entradas?.length ?? 0) >= MAX_ENTRADAS) throw new ErroValidacao(`O lote já tem ${MAX_ENTRADAS} entradas. Crie um lote novo.`);
    const peso = d.pesoMedio != null && d.pesoMedio > 0 ? d.pesoMedio : null;
    if (peso != null && peso > 2000) throw new ErroValidacao('O peso médio dos animais que entraram não ficou certo (em kg).');
    if (d.pesoLote != null && !(d.pesoLote > 0 && d.pesoLote <= 2000)) throw new ErroValidacao('O peso médio do lote não ficou certo (em kg).');
    const c = d.compra && d.compra.precoCab > 0 ? d.compra : null;

    const vendas = await db.vendas.where('loteId').equals(loteId).toArray();
    const pesagens = await db.pesagens.where('loteId').equals(loteId).toArray();
    const cabecasAntes = cabecasNaData(lote, vendas, d.data);
    const doDia = pesoDoLoteNaData(lote, pesagens, d.data);
    const digitado = d.pesoLote != null && d.pesoLote > 0 ? r1(d.pesoLote) : null;
    const pesoLote = cabecasAntes > 0 ? digitado ?? doDia.peso : null;
    const criadoEm = Date.now();

    const entrada: EntradaAnimais = { data: d.data, cabecas: d.cabecas, cabecasAntes, criadoEm };
    if (peso != null) entrada.pesoMedio = r1(peso);
    if (pesoLote != null) { entrada.pesoLote = pesoLote; if (digitado == null && !doDia.pesado) entrada.pesoLoteEstimado = true; }
    const origem = d.origem?.trim().slice(0, 80); if (origem) entrada.origem = origem;
    const obs = d.obs?.trim().slice(0, 300); if (obs) entrada.obs = obs;

    // Lote pelo peso médio: a pesagem do lote juntado (o trato e a curva passam a usar o peso novo).
    // No lote por brinco, cada animal novo é pesado pelo brinco.
    const juntado = pesoJuntado(cabecasAntes, pesoLote, d.cabecas, entrada.pesoMedio);
    if (juntado != null && lote.controle === 'lote') {
      const antes = cabecasAntes > 0 ? `; lote antes: ${String(pesoLote).replace('.', ',')} kg${entrada.pesoLoteEstimado ? ' (estimado)' : ''}` : '';
      await db.pesagens.add({
        loteId, data: d.data, tipo: 'media', pesoMedio: r1(juntado), qtdPesada: cabecasAntes + d.cabecas,
        obs: `Entrada de ${d.cabecas} animais (${String(entrada.pesoMedio).replace('.', ',')} kg)${antes}`, criadoEm,
      });
    }
    if (c) {
      await db.lancamentos.add({
        data: d.data, tipo: 'despesa', categoria: 'compra_animais', valor: valorCompraEntrada(d.cabecas, c), loteId,
        descricao: `Entrada de ${d.cabecas} cab × R$ ${c.precoCab.toLocaleString('pt-BR')} + ${(c.comissaoPct * 100).toLocaleString('pt-BR')}% comissão + frete + NF/GTA`.slice(0, 120),
        origem: 'entrada_lote', refId: loteId, compraQtd: d.cabecas, compraPreco: c.precoCab, compraComissao: c.comissaoPct, compraFrete: c.frete, compraNf: c.nfGta, criadoEm,
      });
    }
    await db.lotes.update(loteId, { qtdCabecas: lote.qtdCabecas + d.cabecas, entradas: [...(lote.entradas ?? []), entrada] });
    return { pesoJuntado: lote.controle === 'lote' ? juntado : null, entrada };
  });
}

/** A compra lançada para uma entrada (a que tem o mesmo criadoEm). */
export function compraDaEntrada<L extends { loteId?: number | null; origem?: string; criadoEm: number; valor: number }>(lancamentos: L[], loteId: number, e: Pick<EntradaAnimais, 'criadoEm'>): L | undefined {
  return lancamentos.find((l) => l.loteId === loteId && l.origem === 'entrada_lote' && l.criadoEm === e.criadoEm);
}

/**
 * Desfaz uma entrada lançada errado: as cabeças saem do lote e a pesagem do lote juntado e a compra dessa entrada
 * somem junto (são parte da entrada, como a despesa da vacina é parte da vacina). Não dá se o lote já não tem essas cabeças.
 */
export async function desfazerEntrada(loteId: number, criadoEm: number): Promise<void> {
  await trocaDoApp([db.lotes, db.pesagens, db.lancamentos], async () => {
    const lote = await db.lotes.get(loteId);
    if (!lote) throw new ErroValidacao('Lote não encontrado.');
    const e = lote.entradas?.find((x) => x.criadoEm === criadoEm);
    if (!e) throw new ErroValidacao('Esta entrada já foi desfeita.');
    if (lote.qtdCabecas < e.cabecas) throw new ErroValidacao(`O lote tem ${lote.qtdCabecas} cabeça${lote.qtdCabecas === 1 ? '' : 's'} agora: não dá para tirar ${e.cabecas}. Desfaça antes a venda ou a morte.`);
    const pes = (await db.pesagens.where('loteId').equals(loteId).toArray()).filter((p) => p.criadoEm === e.criadoEm && p.data === e.data && p.obs?.startsWith('Entrada de'));
    if (pes.length) await db.pesagens.bulkDelete(pes.map((p) => p.id!));
    const ls = (await db.lancamentos.where('loteId').equals(loteId).toArray()).filter((l) => l.origem === 'entrada_lote' && l.criadoEm === e.criadoEm);
    if (ls.length) await db.lancamentos.bulkDelete(ls.map((l) => l.id!));
    await db.lotes.update(loteId, { qtdCabecas: lote.qtdCabecas - e.cabecas, entradas: lote.entradas!.filter((x) => x !== e) });
  });
}

/** Lança (ou refaz) a compra de uma entrada que já está no lote. Refazer atualiza o mesmo lançamento. */
export async function lancarCompraEntrada(loteId: number, criadoEm: number, c: CompraEntrada): Promise<number> {
  if (!(c.precoCab > 0)) throw new ErroValidacao('Informe o preço pago por cabeça.');
  return db.transaction('rw', db.lotes, db.lancamentos, async () => {
    const lote = await db.lotes.get(loteId);
    const e = lote?.entradas?.find((x) => x.criadoEm === criadoEm);
    if (!lote || !e) throw new ErroValidacao('Entrada não encontrada.');
    const novo = {
      data: e.data, tipo: 'despesa' as const, categoria: 'compra_animais' as const, valor: valorCompraEntrada(e.cabecas, c), loteId,
      descricao: `Entrada de ${e.cabecas} cab × R$ ${c.precoCab.toLocaleString('pt-BR')} + ${(c.comissaoPct * 100).toLocaleString('pt-BR')}% comissão + frete + NF/GTA`.slice(0, 120),
      origem: 'entrada_lote' as const, refId: loteId, compraQtd: e.cabecas, compraPreco: c.precoCab, compraComissao: c.comissaoPct, compraFrete: c.frete, compraNf: c.nfGta,
    };
    const atual = compraDaEntrada(await db.lancamentos.where('loteId').equals(loteId).toArray(), loteId, e);
    if (atual) { await db.lancamentos.update(atual.id!, novo); return atual.id!; }
    return db.lancamentos.add({ ...novo, criadoEm: e.criadoEm }) as Promise<number>;
  });
}

// ---------- nomes e explicação do "antes e depois" (os mesmos na tela e no PDF) ----------

/** "Antes", "Desde 12/12"... */
export const nomePeriodo = (f: Pick<CustoFase, 'inicio'>, i: number) => (i === 0 ? 'Antes' : `Desde ${fmtData(f.inicio).slice(0, 5)}`);
/** "Os 30 do começo", "Os 10 de 12/12". */
export const nomeGrupo = (g: Pick<GrupoDoLote, 'id' | 'cabecas' | 'data'>) => (g.id === 'comeco' ? `Os ${g.cabecas} do começo` : `Os ${g.cabecas} de ${fmtData(g.data).slice(0, 5)}`);

/** Explicação do cartão (a mesma na tela e no PDF). */
export const NOTA_ANTES_DEPOIS = (rendimento: number, temMeta: boolean) =>
  'Cada gasto fica no período em que foi lançado: até a véspera da entrada é "antes"; do dia da entrada em diante, "depois". '
  + 'Os gastos gerais da fazenda e os salários são divididos pelas cabeças de cada dia, então os animais novos só entram na divisão do dia em que chegaram. '
  + 'Por cabeça de cada grupo: a soma, em cada período em que o grupo estava no lote, do gasto do período dividido pelas cabeças (os novos não pagam o que foi gasto antes de chegarem). '
  + `O GMD de cada período não conta o peso que os animais novos trouxeram. Custo da @ com rendimento de ${Math.round(rendimento * 100)}%${temMeta ? ' (* ainda sem duas pesagens: usa a meta de GMD)' : ''}. `
  + 'A compra entra só no total por cabeça de cada grupo.';
