// Esta conta é administradora do app? Só decide se o quadro da conta mostra o botão do Painel do administrador.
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

// Uma pergunta por minuto basta quando mais de uma tela pergunta junto.
// "de novo" pula essa espera (ex.: ao abrir o quadro da conta, logo depois de virar administrador no servidor).
let ultima: { id: string; em: number; p: Promise<boolean> } | null = null;
function perguntar(id: string, deNovo = false): Promise<boolean> {
  if (!deNovo && ultima && ultima.id === id && Date.now() - ultima.em < 60_000) return ultima.p;
  const p = souAdministrador().then((sim) => sim === true);
  ultima = { id, em: Date.now(), p };
  p.catch(() => { if (ultima?.p === p) ultima = null; });
  return p;
}

/**
 * true se o servidor diz que a conta logada é administradora.
 * Mudando `perguntarDeNovo` para um valor verdadeiro, pergunta outra vez ao servidor na hora.
 */
export function useSouAdmin(perguntarDeNovo?: boolean): boolean {
  const { conta } = useSessao();
  const id = conta?.id;
  const [admin, setAdmin] = useState(() => guardado(id));
  useEffect(() => {
    setAdmin(guardado(id));
    if (!id || !nuvemConfigurada()) return;
    let fim = false;
    perguntar(id, !!perguntarDeNovo).then((sim) => {
      try { if (sim) localStorage.setItem(CHAVE, id); else if (localStorage.getItem(CHAVE) === id) localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ }
      if (!fim) setAdmin(sim);
    }).catch(() => { /* sem internet ou servidor sem o painel ainda: fica o guardado */ });
    return () => { fim = true; };
  }, [id, perguntarDeNovo]);
  return admin;
}
