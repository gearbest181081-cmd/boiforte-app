// Assinatura no app: o gancho que busca a situação no servidor (e guarda para mostrar sem internet)
// e o aviso do Início antes do fim do teste e de cada renovação. Cada aviso mostrado fica registrado no
// servidor (avisos_assinatura), como prova de que avisamos com antecedência.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { assinaturaGuardada, avisoDaAssinatura, avisoJaRegistrado, guardarAssinatura, marcarAvisoRegistrado } from '../assinatura';
import { emAppDeLoja, semConviteParaAssinar } from '../loja';
import { minhaAssinatura, nuvemConfigurada, registrarAvisoAssinatura, type AssinaturaServidor } from '../nuvem/cliente';
import { useSessao } from '../nuvem/sessao';

export function useAssinatura(): { a: AssinaturaServidor | null; atualizar: () => void; carregando: boolean } {
  const { conta } = useSessao();
  const id = conta?.id ?? null;
  const [a, setA] = useState<AssinaturaServidor | null>(() => (id ? assinaturaGuardada(id) : null));
  const [carregando, setCarregando] = useState(false);
  const atualizar = useCallback(() => {
    if (!id || !nuvemConfigurada()) return;
    setCarregando(true);
    minhaAssinatura()
      .then((r) => { if (r) { guardarAssinatura(id, r); setA(r); } })
      .catch(() => { /* sem internet ou sem a função no servidor: fica o guardado */ })
      .finally(() => setCarregando(false));
  }, [id]);
  useEffect(() => { setA(id ? assinaturaGuardada(id) : null); atualizar(); }, [id, atualizar]);
  return { a, atualizar, carregando };
}

export function AvisoAssinatura() {
  const { conta } = useSessao();
  const { a } = useAssinatura();
  const aviso = avisoDaAssinatura(a, Date.now());
  const tipo = aviso?.tipo, ref = aviso?.referencia;
  const chave = conta && tipo && ref ? `${conta.id}:${tipo}:${ref}` : null;
  useEffect(() => {
    if (!chave || !tipo || !ref || avisoJaRegistrado(chave)) return;
    registrarAvisoAssinatura(tipo, ref).then(() => marcarAvisoRegistrado(chave)).catch(() => { /* tenta na próxima */ });
  }, [chave, tipo, ref]);
  if (!aviso) return null;
  return (
    <Link to="/assinatura" className={`alerta ${aviso.nivel}`} style={{ textDecoration: 'none' }} data-testid="avisoAssinatura">
      <span className="ic">{aviso.tipo === 'renovacao' ? '🔁' : '⏳'}</span>
      <div><b>{aviso.titulo}</b>{emAppDeLoja() ? semConviteParaAssinar(aviso.texto) : aviso.texto}</div>
      <span className="alerta-seta" aria-hidden="true">›</span>
    </Link>
  );
}
