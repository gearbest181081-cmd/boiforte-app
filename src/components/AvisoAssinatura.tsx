// Assinatura no app: a situação que vem do servidor (guardada para mostrar sem internet), o aviso do Início antes do
// fim do teste e de cada renovação, e a trava de "só ver e baixar" quando a assinatura para.
// Cada aviso mostrado fica registrado no servidor (avisos_assinatura), como prova de que avisamos com antecedência.
// Todas as telas usam a mesma situação (um pedido ao servidor por vez), atualizada ao abrir, ao voltar a internet,
// a cada 10 minutos e depois de cada pagamento.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { assinaturaGuardada, avisoDaAssinatura, avisoJaRegistrado, avisoParaLoja, guardarAssinatura, marcarAvisoRegistrado } from '../assinatura';
import { definirParada, estaParada, ouvirParada, assinaturaParada } from '../bloqueio';
import { MODO_EXEMPLO } from '../db';
import { emAppDeLoja } from '../loja';
import { minhaAssinatura, nuvemConfigurada, registrarAvisoAssinatura, type AssinaturaServidor } from '../nuvem/cliente';
import { useSessao } from '../nuvem/sessao';
import { useEstadoNuvem } from '../nuvem/useNuvem';

// ---------- situação compartilhada ----------
interface Estado { id: string | null; a: AssinaturaServidor | null; carregando: boolean; buscadaEm: number }
let estado: Estado = { id: null, a: null, carregando: false, buscadaEm: 0 };
const ouvintes = new Set<() => void>();
let pedido: Promise<void> | null = null;

function mudar(novo: Partial<Estado>) {
  estado = { ...estado, ...novo };
  for (const f of ouvintes) f();
}
function trocarConta(id: string | null) {
  if (estado.id === id) return;
  mudar({ id, a: id ? assinaturaGuardada(id) : null, carregando: false, buscadaEm: 0 });
}

/** Busca a situação no servidor. Sem forçar, não repete se buscou há menos de 1 minuto. */
export function buscarAssinatura(forcar = false): Promise<void> {
  const id = estado.id;
  if (!id || !nuvemConfigurada()) return Promise.resolve();
  if (pedido) return pedido;
  if (!forcar && Date.now() - estado.buscadaEm < 60_000) return Promise.resolve();
  mudar({ carregando: true });
  pedido = minhaAssinatura()
    .then((r) => {
      if (r && estado.id === id) { guardarAssinatura(id, r); mudar({ a: r }); }
    })
    .catch(() => { /* sem internet ou sem a função no servidor: fica o guardado */ })
    .finally(() => { pedido = null; if (estado.id === id) mudar({ carregando: false, buscadaEm: Date.now() }); });
  return pedido;
}

function ouvir(f: () => void) { ouvintes.add(f); return () => { ouvintes.delete(f); }; }

export function useAssinatura(): { a: AssinaturaServidor | null; atualizar: () => void; carregando: boolean } {
  const { conta } = useSessao();
  const id = conta?.id ?? null;
  const atual = useSyncExternalStore(ouvir, () => estado);
  useEffect(() => { trocarConta(id); void buscarAssinatura(); }, [id]);
  const atualizar = useCallback(() => { void buscarAssinatura(true); }, []);
  // Antes do efeito trocar de conta, mostra o que está guardado desta conta (nunca o de outra).
  const a = atual.id === id ? atual.a : (id ? assinaturaGuardada(id) : null);
  return { a, atualizar, carregando: atual.id === id && atual.carregando };
}

/** Só para testes: esquece a situação guardada na memória. */
export function zerarAssinaturaNaMemoria() { estado = { id: null, a: null, carregando: false, buscadaEm: 0 }; pedido = null; }

// ---------- trava de só ver e baixar ----------
/**
 * Fica ligado o tempo todo (dentro da Porta): busca a situação de tempos em tempos e liga ou desliga a trava do banco
 * (src/bloqueio.ts). O relógio também conta: o período pago pode acabar com o app aberto ou sem internet.
 */
export function ControleAssinatura() {
  const { a, atualizar } = useAssinatura();
  const est = useEstadoNuvem();
  const fazenda = est?.fazenda;
  useEffect(() => {
    // No exemplo (banco separado, só no celular) a trava não vale: com ela, nem dá para montar a fazenda de exemplo.
    if (MODO_EXEMPLO) { definirParada(false); return; }
    if (!nuvemConfigurada()) return;
    const ver = () => definirParada(estaParada(a, fazenda ? { id: fazenda.id, papel: fazenda.papel } : null, Date.now()));
    ver();
    const relogio = window.setInterval(ver, 60_000);
    return () => window.clearInterval(relogio);
  }, [a, fazenda]);
  useEffect(() => {
    if (!nuvemConfigurada()) return;
    const vai = () => { if (navigator.onLine) atualizar(); };
    const voltou = () => { if (document.visibilityState === 'visible') vai(); };
    const i = window.setInterval(vai, 10 * 60_000);
    window.addEventListener('online', vai);
    document.addEventListener('visibilitychange', voltou);
    return () => { window.clearInterval(i); window.removeEventListener('online', vai); document.removeEventListener('visibilitychange', voltou); };
  }, [atualizar]);
  // Saiu da conta: destrava.
  useEffect(() => () => definirParada(false), []);
  return null;
}

/** O celular está na trava de só ver e baixar? (para mostrar a faixa e esconder botões de lançar) */
export function useParada(): boolean {
  return useSyncExternalStore(ouvirParada, assinaturaParada);
}

/** Faixa do topo de cada tela quando a assinatura está parada. */
export function FaixaParada() {
  const parada = useParada();
  const est = useEstadoNuvem();
  if (!parada) return null;
  const dono = !est?.fazenda || est.fazenda.papel === 'dono';
  const texto = dono
    ? (emAppDeLoja() ? 'Dá para ver e baixar os dados, mas não lançar nada novo.' : 'Dá para ver e baixar os dados, mas não lançar nada novo. Toque para regularizar.')
    : 'Dá para ver e baixar os dados, mas não lançar nada novo. Fale com o dono da fazenda.';
  const conteudo = (
    <>
      <span className="ic" aria-hidden="true">⛔</span>
      <div><b>{dono ? 'Assinatura parada' : 'A assinatura desta fazenda está parada'}</b>{texto}</div>
    </>
  );
  return dono && !emAppDeLoja()
    ? <Link to="/assinatura" className="alerta ruim faixa-parada" style={{ textDecoration: 'none' }} data-testid="faixaParada">{conteudo}<span className="alerta-seta" aria-hidden="true">›</span></Link>
    : <div className="alerta ruim faixa-parada" role="status" data-testid="faixaParada">{conteudo}</div>;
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
      <div><b>{aviso.titulo}</b>{emAppDeLoja() ? avisoParaLoja(aviso).texto : aviso.texto}</div>
      <span className="alerta-seta" aria-hidden="true">›</span>
    </Link>
  );
}
