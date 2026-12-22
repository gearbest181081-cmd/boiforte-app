// Núcleo e sal mineral de exemplo. NÃO vêm no app zerado (pedido do Luiz, 20/12/2026): núcleo e sal mineral mudam
// muito de fabricante para fabricante e de região para região, então cada produtor cadastra o que usa (dá pela foto
// do rótulo). Estes servem só para a fazenda de exemplo (src/exemplo.ts) e para os testes. Valores da planilha de
// recria/TIP do Luiz: RIP com 575 kg de milho + 275 kg de soja + 150 kg de núcleo = R$ 1,874/kg.
import { INGREDIENTES_PADRAO, type IngredienteNut } from './nutricao';

export const NUCLEO_EXEMPLO: Omit<IngredienteNut, 'id'> = { nome: 'Núcleo RIP (exemplo)', categoria: 'nucleo', ms: 95, pb: 30, ndt: 20, ca: 8, p: 2.5, preco: 3.0 };
export const SAL_MINERAL_EXEMPLO: Omit<IngredienteNut, 'id'> = { nome: 'Sal mineral 80 (exemplo)', categoria: 'sal_mineral', ms: 99, pb: 0, ndt: 0, ca: 15, p: 8, preco: 3.2 };

/** Só para os testes: os ingredientes de partida e, no fim, o núcleo e o sal do exemplo (a mesma ordem de antes). */
export const INGREDIENTES_PARA_TESTE: Omit<IngredienteNut, 'id'>[] = [...INGREDIENTES_PADRAO, NUCLEO_EXEMPLO, SAL_MINERAL_EXEMPLO];
