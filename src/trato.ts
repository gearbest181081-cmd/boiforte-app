// Conta do trato do dia: quanto de ração cada lote deve receber.
//   peso atual (última pesagem + GMD × dias) × consumo em % do peso vivo × cabeças = kg do lote no dia.
// Na dieta de confinamento o consumo é na MATÉRIA SECA (2,2% a 2,5% do PV): o app converte para o
// peso da mistura como ela vai no cocho (matéria natural), senão o gado receberia menos do que precisa.
import { diasEntre, resumo, type PontoPeso } from './calc';
import { TIPOS, type ResultadoFormula, type TipoFormula } from './nutricao';
import type { Formula, Lote, Venda } from './db';

/**
 * Cabeças para o trato de um dia: as de hoje, menos as que foram acrescentadas depois desse dia, mais as que saíram
 * (venda ou morte) depois dele. No dia da saída vale o que ficou.
 */
export function cabecasDoTrato(lote: Pick<Lote, 'id' | 'qtdCabecas' | 'entradas'>, data: string, saidas: Pick<Venda, 'loteId' | 'data' | 'cabecas'>[] = []): number {
  const entraram = (lote.entradas ?? []).filter((e) => e.data > data).reduce((t, e) => t + e.cabecas, 0);
  const sairam = saidas.filter((v) => v.loteId === lote.id && v.data > data).reduce((t, v) => t + v.cabecas, 0);
  return Math.max(0, lote.qtdCabecas - entraram + sairam);
}

/**
 * A dieta que o lote comia num dia. Num dia antes de uma mudança de fase vale a dieta da fase velha (guardada pelo nome
 * no histórico), não a de hoje: senão o trato da RIP em aberto baixaria no estoque e no custo a ração da TIP.
 * null: o lote não tinha dieta nesse dia (ou a fórmula não existe mais).
 */
export function dietaNoDia(lote: Pick<Lote, 'formulaId' | 'consumoPctPV' | 'fases'>, data: string, formulas: Formula[]): { formula: Formula | null; consumoLote: number | null } {
  const depois = [...(lote.fases ?? [])].sort((a, b) => a.data.localeCompare(b.data)).find((m) => m.data > data);
  if (!depois) return { formula: formulas.find((f) => f.id === lote.formulaId) ?? null, consumoLote: lote.consumoPctPV ?? null };
  return { formula: (depois.dieta && formulas.find((f) => f.nome.slice(0, 80) === depois.dieta)) || null, consumoLote: null };
}

export interface PesoDoDia {
  peso: number;
  /** pesagem = pesado nesse dia; estimado = última pesagem + GMD × dias */
  origem: 'pesagem' | 'estimado';
  ultimaPesagem: { data: string; peso: number };
  dias: number;
  gmd: number;
  origemGmd: 'ultimo' | 'total' | 'meta' | 'nenhum';
}

/**
 * Peso do lote num dia. Usa só as pesagens até esse dia (olhando um dia passado, a pesagem
 * de depois não conta). GMD: o do último período, senão o médio, senão a meta do lote.
 */
export function pesoDoDia(pontos: PontoPeso[], data: string, gmdMeta?: number | null): PesoDoDia | null {
  const ate = pontos.filter((p) => p.data <= data);
  const r = resumo(ate);
  if (r.pesoAtual == null || r.dataUltima == null) return null;
  const ultimaPesagem = { data: r.dataUltima, peso: r.pesoAtual };
  const dias = diasEntre(r.dataUltima, data);
  const [gmd, origemGmd]: [number, PesoDoDia['origemGmd']] =
    r.gmdUltimo != null && r.gmdUltimo > 0 ? [r.gmdUltimo, 'ultimo']
      : r.gmdTotal != null && r.gmdTotal > 0 ? [r.gmdTotal, 'total']
        : gmdMeta && gmdMeta > 0 ? [gmdMeta, 'meta'] : [0, 'nenhum'];
  if (dias <= 0) return { peso: r.pesoAtual, origem: 'pesagem', ultimaPesagem, dias: 0, gmd, origemGmd };
  return { peso: r.pesoAtual + gmd * dias, origem: 'estimado', ultimaPesagem, dias, gmd, origemGmd };
}

export interface ContaTrato {
  peso: PesoDoDia | null;
  /** fração do peso vivo (0,01 = 1%) */
  consumoPctPV: number;
  /** de onde veio o consumo: do lote (% PV fornecido neste lote) ou da fórmula */
  origemConsumo: 'lote' | 'formula';
  /** consumo cadastrado na fórmula (fração do PV), para mostrar junto do % do lote */
  consumoFormulaPctPV: number | null;
  /** mn: o consumo já é da mistura como vai no cocho; ms: é de matéria seca e precisa converter */
  base: 'mn' | 'ms';
  /** % de matéria seca da mistura (só usado quando base = ms) */
  msMistura: number | null;
  /** kg de matéria seca por cabeça (só quando base = ms) */
  kgCabMs: number | null;
  /** kg da mistura por cabeça por dia, como vai no cocho */
  kgCab: number;
  cabecas: number;
  /** kg da mistura para o lote inteiro no dia */
  kgTotal: number;
  /** por que não deu para fazer a conta (vazio = deu) */
  falta: string | null;
}

export function contaTrato(opcoes: {
  pontos: PontoPeso[]; data: string; gmdMeta?: number | null; cabecas: number;
  consumoLote?: number | null; consumoFormula?: number | null; tipo?: TipoFormula | null; resultado?: ResultadoFormula | null;
}): ContaTrato {
  const peso = pesoDoDia(opcoes.pontos, opcoes.data, opcoes.gmdMeta);
  const doLote = opcoes.consumoLote != null && opcoes.consumoLote > 0;
  const consumoPctPV = doLote ? opcoes.consumoLote! : opcoes.consumoFormula ?? 0;
  const base = (opcoes.tipo && TIPOS[opcoes.tipo]?.base) || 'mn';
  const msMistura = base === 'ms' && opcoes.resultado && opcoes.resultado.mn.ms > 0 ? opcoes.resultado.mn.ms : null;
  const cabecas = Math.max(0, opcoes.cabecas || 0);
  const consumoFormulaPctPV = opcoes.consumoFormula != null && opcoes.consumoFormula > 0 ? opcoes.consumoFormula : null;
  const base0 = { peso, consumoPctPV, origemConsumo: doLote ? 'lote' as const : 'formula' as const, consumoFormulaPctPV, base, msMistura, kgCabMs: null, kgCab: 0, cabecas, kgTotal: 0 };

  let falta: string | null = null;
  if (!peso) falta = 'Pese o lote para o app saber quanto dar.';
  else if (!(consumoPctPV > 0)) falta = 'Falta o consumo em % do peso vivo (na fórmula ou no cartão Nutrição do lote).';
  else if (base === 'ms' && !msMistura) falta = 'A fórmula não tem a matéria seca dos ingredientes: confira em Nutrição.';
  else if (cabecas === 0) falta = 'O lote está sem cabeças.';
  if (falta || !peso) return { ...base0, falta };

  const kgBase = peso.peso * consumoPctPV;
  const kgCab = base === 'ms' ? kgBase / (msMistura! / 100) : kgBase;
  return { ...base0, kgCabMs: base === 'ms' ? kgBase : null, kgCab, kgTotal: kgCab * cabecas, falta: null };
}
