// Curva de peso do lote. Funções puras (sem banco), usadas no app e no resumo do WhatsApp feito no servidor.
import { ordenar, type PontoPeso } from './calc';
import type { Controle, EntradaAnimais, Lote, Pesagem } from './db';

/**
 * Pontos da curva do lote (peso médio de cada pesagem). Com o lote, os animais acrescentados (lote.entradas) entram
 * como "salto" no peso médio: a mudança que veio dos animais novos, que não é ganho e sai do GMD (saltoDaEntrada).
 */
export function pontosDoLote(pesagens: Pesagem[], lote?: Pick<Lote, 'entradas' | 'controle'> | null): PontoPeso[] {
  const ord = [...pesagens].sort((a, b) => a.data.localeCompare(b.data) || (a.criadoEm ?? 0) - (b.criadoEm ?? 0));
  const pts: PontoPeso[] = ord.map((p) => ({ data: p.data, peso: p.pesoMedio }));
  for (const e of lote?.entradas ?? []) {
    const s = saltoDaEntrada(e, lote!.controle);
    if (!s) continue;
    // a primeira pesagem com os animais novos: a do dia da entrada feita junto (ou depois) dela, ou a seguinte
    const i = ord.findIndex((p) => p.data > e.data || (p.data === e.data && (p.criadoEm ?? 0) >= e.criadoEm));
    if (i >= 0) pts[i].salto = (pts[i].salto ?? 0) + s;
  }
  return ordenar(pts);
}

/**
 * Quanto o peso médio do lote muda só por juntar os animais novos (kg). Ex.: 30 cab de 400 kg + 10 de 300 kg →
 * média 375 kg, salto de −25 kg. 0 sem os dois pesos ou no lote por brinco (lá cada animal tem a própria curva e a
 * pesagem pode ser de só uma parte do lote).
 */
export function saltoDaEntrada(e: Pick<EntradaAnimais, 'cabecas' | 'cabecasAntes' | 'pesoMedio' | 'pesoLote'>, controle?: Controle): number {
  if (controle === 'individual') return 0;
  if (!(e.pesoMedio && e.pesoMedio > 0 && e.pesoLote && e.pesoLote > 0 && e.cabecasAntes > 0 && e.cabecas > 0)) return 0;
  return (e.cabecas * (e.pesoMedio - e.pesoLote)) / (e.cabecasAntes + e.cabecas);
}
