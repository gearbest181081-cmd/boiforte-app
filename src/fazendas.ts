// Separar por fazenda (pedido do Luiz, 2026-12-30): lotes, grupos da Cria e módulos já são de uma fazenda (propriedadeId).
// Aqui ficam os recortes usados pelas telas quando a pessoa escolhe uma fazenda. fazenda null = todas.
import type { Animal, Desmama, EventoSanitario, Grupo, Lote } from './db';
import { ativoCria } from './cria';

/** Vacinas e remédios da fazenda: os dos lotes, dos grupos e dos animais dela. */
export function sanidadeDaFazenda<E extends Pick<EventoSanitario, 'loteId' | 'grupoId' | 'animalId'>>(
  eventos: E[], d: { lotes: Lote[]; grupos: Grupo[]; animais: Animal[] }, fazenda: number | null,
): E[] {
  if (!fazenda) return eventos;
  const lotes = new Set(d.lotes.filter((l) => l.propriedadeId === fazenda).map((l) => l.id));
  const grupos = new Set(d.grupos.filter((g) => g.propriedadeId === fazenda).map((g) => g.id));
  const animais = new Map(d.animais.map((a) => [a.id, a]));
  return eventos.filter((e) => {
    const a = e.animalId ? animais.get(e.animalId) : undefined;
    const lote = e.loteId ?? a?.loteId, grupo = e.grupoId ?? a?.grupoId;
    return lote ? lotes.has(lote) : grupo ? grupos.has(grupo) : false;
  });
}

/**
 * Os dados da Cria de uma fazenda. Saem os grupos das outras e o rebanho ativo deles. O resto fica: bezerro que já foi
 * para um lote (ou para um grupo de outra fazenda) continua na história da mãe, para o IPM não mudar. Por isso os animais
 * ativos das outras fazendas não somem da lista: vão como inativos, que nenhuma contagem do rebanho soma.
 * Serve só para mostrar e contar; quem edita um animal lê os dados inteiros.
 */
export function criaDaFazenda<D extends { animais: Animal[]; grupos: Grupo[] }>(d: D, fazenda: number | null): D {
  if (!fazenda) return d;
  const grupos = d.grupos.filter((g) => g.propriedadeId === fazenda);
  const ids = new Set(grupos.map((g) => g.id));
  return { ...d, grupos, animais: d.animais.map((a) => (ativoCria(a) && !ids.has(a.grupoId ?? undefined) ? { ...a, ativo: false } : a)) };
}

/** As desmamas da fazenda, só com os bezerros que saíram dos grupos dela. */
export function desmamasDaFazenda(desmamas: Desmama[], grupos: Grupo[], fazenda: number | null): Desmama[] {
  if (!fazenda) return desmamas;
  const ids = new Set(grupos.filter((g) => g.propriedadeId === fazenda).map((g) => g.id));
  return desmamas.map((d) => ({ ...d, itens: d.itens.filter((i) => ids.has(i.grupoId ?? d.grupoId ?? undefined)) })).filter((d) => d.itens.length);
}
