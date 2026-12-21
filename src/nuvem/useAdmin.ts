// Esta conta é administradora do app? Só decide se o Menu mostra o Painel do administrador.
// Quem confere de verdade é o servidor, em cada pedido do painel (20261220120000_painel_administrador.sql).
import { useEffect, useState } from 'react';
import { nuvemConfigurada, souAdministrador } from './cliente';
import { useSessao } from './sessao';

const CHAVE = 'boiforte-admin';

/** Resposta guardada da última vez (para mostrar o botão na hora, mesmo sem internet). */
function guardado(id: string | undefined): boolean {
  if (!id) return false;
  try { return localStorage.getItem(CHAVE) === id; } catch { return false; }
}

// Uma pergunta por minuto basta: o Menu e o Início perguntam juntos.
let ultima: { id: string; em: number; p: Promise<boolean> } | null = null;
function perguntar(id: string): Promise<boolean> {
  if (ultima && ultima.id === id && Date.now() - ultima.em < 60_000) return ultima.p;
  const p = souAdministrador().then((sim) => sim === true);
  ultima = { id, em: Date.now(), p };
  p.catch(() => { if (ultima?.p === p) ultima = null; });
  return p;
}

export function useSouAdmin(): boolean {
  const { conta } = useSessao();
  const id = conta?.id;
  const [admin, setAdmin] = useState(() => guardado(id));
  useEffect(() => {
    setAdmin(guardado(id));
    if (!id || !nuvemConfigurada()) return;
    let fim = false;
    perguntar(id).then((sim) => {
      try { if (sim) localStorage.setItem(CHAVE, id); else if (localStorage.getItem(CHAVE) === id) localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ }
      if (!fim) setAdmin(sim);
    }).catch(() => { /* sem internet ou servidor sem o painel ainda: fica o guardado */ });
    return () => { fim = true; };
  }, [id]);
  return admin;
}
