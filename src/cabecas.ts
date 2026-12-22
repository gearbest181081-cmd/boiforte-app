// Cabeças do lote por brinco: quem ainda está nele e quantas cabeças ele tem depois de uma pesagem com brinco novo.
import type { Animal, Lote } from './db';

/** O animal ainda está no lote? Vendido, morto ou de lote encerrado: não. */
export function estaNoLote(a: Pick<Animal, 'ativo' | 'saida'>, lote?: Pick<Lote, 'encerrado'> | null): boolean {
  return a.ativo !== false && !a.saida && !lote?.encerrado;
}

/**
 * Cabeças de um lote por brinco depois que apareceram `novos` brincos que ninguém tinha cadastrado (numa pesagem ou
 * numa planilha). O lote só cresce quando os brincos novos não cabem nas cabeças que ainda estavam sem brinco.
 *
 * O número de brincos cadastrados não serve sozinho: na venda de parte do lote as cabeças descem, mas os brincos dos
 * vendidos continuam cadastrados quando a pessoa não diz quais saíram (e o vaqueiro nem recebe as vendas). Antes, a
 * pesagem seguinte via "mais brincos do que cabeças" e devolvia ao lote as cabeças já vendidas.
 *
 * @param brincos quando cada brinco que ainda consta no lote foi cadastrado (criadoEm), sem os novos
 * @param sairam cabeças que saíram sem dizer o brinco (0 no celular do vaqueiro, que não recebe as vendas)
 */
export function cabecasComBrincosNovos(lote: Pick<Lote, 'qtdCabecas' | 'entradas'>, brincos: number[], novos: number, sairam: number): number {
  // Dos cadastrados, quantos podem estar aqui: nunca mais que as cabeças do lote...
  let aqui = Math.min(brincos.length, lote.qtdCabecas);
  // ...nem mais que as cabeças que havia antes de cada entrada de animais + os brincos cadastrados depois dela.
  for (const e of lote.entradas ?? []) {
    const depois = brincos.filter((c) => c > e.criadoEm).length;
    aqui = Math.min(aqui, Math.min(brincos.length - depois, e.cabecasAntes) + depois);
  }
  return Math.max(lote.qtdCabecas, Math.min(aqui + novos, brincos.length + novos - sairam));
}
