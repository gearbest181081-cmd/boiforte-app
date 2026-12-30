// Escolher a fazenda (pedido do Luiz, 2026-12-30: separar tudo por fazenda). A escolha vale em todas as telas que têm
// este campo e fica guardada neste celular. Com uma fazenda só, nada disto aparece.
import { useSyncExternalStore, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Propriedade } from '../db';
import { CampoEscolha } from './ui';

const CHAVE = 'boiforte-fazenda-ativa'; // o gid da fazenda
const ouvintes = new Set<() => void>();
const ler = () => { try { return localStorage.getItem(CHAVE) ?? ''; } catch { return ''; } };
function assinar(f: () => void) {
  ouvintes.add(f);
  window.addEventListener('storage', f);
  return () => { ouvintes.delete(f); window.removeEventListener('storage', f); };
}

export interface FazendaAtiva {
  /** Todas as fazendas do celular. undefined: ainda carregando. */
  fazendas: Propriedade[] | undefined;
  /** Tem mais de uma fazenda: as telas separam e mostram o nome. */
  varias: boolean;
  /** Fazenda escolhida (id). null: todas. */
  ativa: number | null;
  /** Fazenda para um cadastro novo: a escolhida, ou a única. null: a pessoa precisa escolher. */
  paraNovo: number | null;
  trocar: (id: number | null) => void;
  nome: (id?: number | null) => string;
}

export function useFazendaAtiva(): FazendaAtiva {
  const fazendas = useLiveQuery(() => db.propriedades.toArray());
  const gid = useSyncExternalStore(assinar, ler);
  const varias = (fazendas?.length ?? 0) > 1;
  const ativa = (varias && gid ? fazendas!.find((f) => f.gid === gid)?.id : undefined) ?? null;
  return {
    fazendas, varias, ativa,
    paraNovo: ativa ?? (fazendas?.length === 1 ? fazendas[0].id! : null),
    trocar: (id) => {
      const g = fazendas?.find((f) => f.id === id)?.gid;
      try { if (g) localStorage.setItem(CHAVE, g); else localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ }
      ouvintes.forEach((f) => f());
    },
    nome: (id) => fazendas?.find((f) => f.id === id)?.nome ?? '',
  };
}

/** Campo para escolher a fazenda. Não aparece com uma fazenda só. */
export function FiltroFazenda({ aoTrocar }: { aoTrocar?: () => void }) {
  const { fazendas, varias, ativa, trocar } = useFazendaAtiva();
  if (!varias) return null;
  return (
    <div data-testid="filtroFazenda">
      <CampoEscolha rotulo="Fazenda" nome="fazendaAtiva" valor={ativa ?? ''} aoMudar={(v) => { trocar(Number(v) || null); aoTrocar?.(); }}>
        <option value="">Todas as fazendas</option>
        {fazendas!.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
      </CampoEscolha>
    </div>
  );
}

/** Lista separada por fazenda, com o nome em cima de cada parte. Com uma fazenda só (ou uma escolhida), a lista vai direto. */
export function PorFazenda<T>({ itens, fazendaDe, cabecas, children }: {
  itens: T[]; fazendaDe: (x: T) => number; cabecas: (x: T) => number; children: (x: T) => ReactNode;
}) {
  const { fazendas, varias, ativa } = useFazendaAtiva();
  if (!varias || ativa) return <>{itens.map(children)}</>;
  return (
    <>
      {fazendas!.map((f) => {
        const meus = itens.filter((x) => fazendaDe(x) === f.id);
        if (!meus.length) return null;
        return (
          <section key={f.id} data-testid="parteFazenda">
            <h3 className="linha-lote"><span>🏡 {f.nome}</span><span className="mudo">{meus.reduce((s, x) => s + cabecas(x), 0)} cab</span></h3>
            {meus.map(children)}
          </section>
        );
      })}
    </>
  );
}
