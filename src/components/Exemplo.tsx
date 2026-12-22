// Fazenda de exemplo para testar o app (pedido do Luiz, 2026-12-20): pergunta no primeiro acesso, faixa no alto
// de toda tela enquanto estiver no exemplo e o botão de sair. O exemplo fica num banco separado (src/exemplo.ts).
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { MODO_EXEMPLO } from '../db';
import {
  abrirExemplo, acabouDeSairDoExemplo, devePerguntarExemplo, exemploMontado, guardarRespostaExemplo, jaRespondeuExemplo, prepararExemplo, sairDoExemplo,
} from '../exemplo';
import { minhasFazendas, nuvemConfigurada } from '../nuvem/cliente';
import { useSessao } from '../nuvem/sessao';
import { temDadosLocais } from '../nuvem/sinc';
import { useEstadoNuvem } from '../nuvem/useNuvem';
import { Topo, useAviso } from './ui';
import { useParada } from './AvisoAssinatura';
import { mensagemDeErro } from '../erros';

/** Abre a fazenda de exemplo (banco separado: os dados de verdade não mudam). */
export function BotaoExemplo({ className = 'btn sec largo', children = 'Abrir o exemplo' }: { className?: string; children?: string }) {
  const aviso = useAviso();
  const [indo, setIndo] = useState(false);
  // Assinatura parada: o exemplo não vira um jeito de seguir usando o app só no celular.
  const parada = useParada();
  if (parada) return null;
  const abrir = async () => {
    setIndo(true);
    try { await abrirExemplo(); } // recarrega o app já no exemplo
    catch (e) { setIndo(false); aviso(mensagemDeErro(e), true); }
  };
  return <button type="button" className={className} disabled={indo} onClick={abrir} data-testid="abrirExemplo">{indo ? 'Abrindo o exemplo…' : children}</button>;
}

/**
 * Primeiro acesso: celular vazio, conta sem fazenda na nuvem e ainda sem resposta. Pergunta uma vez só por conta
 * neste celular ("Agora não" também conta). Quem já tem fazenda na nuvem recebe a oferta de baixar (OferecerFazenda).
 */
export function PerguntarExemplo() {
  const { conta } = useSessao();
  const est = useEstadoNuvem();
  const { pathname } = useLocation();
  const [mostrar, setMostrar] = useState(false);
  const [indo, setIndo] = useState(false);
  const aviso = useAviso();
  const id = conta?.id ?? null;
  const carregado = !!est;
  const ligado = !!est?.fazenda;
  const parada = useParada();

  useEffect(() => {
    setMostrar(false);
    if (MODO_EXEMPLO || !nuvemConfigurada() || !id || !carregado || ligado || jaRespondeuExemplo(id)) return;
    let fim = false;
    (async () => {
      if (await temDadosLocais()) return;
      // sem internet não dá para saber se a conta já tem fazenda: pergunta numa próxima vez
      const n = await minhasFazendas().then((l) => (l ?? []).length, () => null);
      if (fim) return;
      setMostrar(devePerguntarExemplo({ noExemplo: MODO_EXEMPLO, ligado, temDados: await temDadosLocais(), fazendasNaConta: n, jaRespondeu: jaRespondeuExemplo(id) }));
    })().catch(() => {});
    return () => { fim = true; };
  }, [id, carregado, ligado]);

  if (!mostrar || !id || pathname !== '/' || parada) return null;
  const sim = async () => {
    guardarRespostaExemplo(id);
    setIndo(true);
    try { await abrirExemplo(); } catch (e) { setIndo(false); aviso(mensagemDeErro(e), true); }
  };
  const agoraNao = () => { guardarRespostaExemplo(id); setMostrar(false); };
  return (
    <div className="folha-fundo">
      <div className="folha" role="dialog" aria-modal="true" aria-labelledby="pergunta-exemplo-titulo" data-testid="perguntarExemplo">
        <h2 id="pergunta-exemplo-titulo">🧪 Quer testar com um exemplo pronto?</h2>
        <p>Abrimos uma fazenda de exemplo com lotes, pesagens, ração, gastos e vacinas já lançados, para você mexer à vontade e aprender.</p>
        <div className="alerta bom"><span className="ic">🔒</span><div><b>O exemplo fica separado.</b>Nada dele entra na sua fazenda nem vai para a nuvem. Para sair, toque em “Sair do exemplo”, no alto da tela: o exemplo é apagado.</div></div>
        <button type="button" className="btn largo" style={{ marginTop: 6 }} disabled={indo} onClick={sim}>{indo ? 'Abrindo o exemplo…' : 'Sim, abrir o exemplo'}</button>
        <button type="button" className="btn sec largo" style={{ marginTop: 10 }} disabled={indo} onClick={agoraNao}>Agora não</button>
        <p className="mudo" style={{ fontSize: 14, marginTop: 10, textAlign: 'center' }}>Depois, se quiser, o exemplo fica em Menu › Ver um exemplo pronto.</p>
      </div>
    </div>
  );
}

/** Faixa no alto de toda tela enquanto o app está no exemplo (fica dentro do Topo). */
export function FaixaExemplo() {
  if (!MODO_EXEMPLO) return null;
  return (
    <div className="faixa-exemplo" data-testid="faixaExemplo">
      <span>🧪 <b>Você está no exemplo.</b> Nada aqui é da sua fazenda.</span>
      <BotaoSairDoExemplo className="faixa-exemplo-sair" />
    </div>
  );
}

/** Botão "Sair do exemplo": pergunta antes (o que foi mexido no exemplo é apagado; os dados de verdade não mudam). */
export function BotaoSairDoExemplo({ className = 'btn largo', children = 'Sair do exemplo' }: { className?: string; children?: string }) {
  const [perguntar, setPerguntar] = useState(false);
  const [saindo, setSaindo] = useState(false);
  useEffect(() => {
    if (!perguntar) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saindo) setPerguntar(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [perguntar, saindo]);
  const sair = () => { setSaindo(true); sairDoExemplo().catch(() => setSaindo(false)); };
  return (
    <>
      <button type="button" className={className} onClick={() => setPerguntar(true)}>{children}</button>
      {/* fora do topo da tela: dentro dele, a barra de baixo ficaria por cima da folha */}
      {perguntar && createPortal(
        <div className="folha-fundo" onClick={() => { if (!saindo) setPerguntar(false); }}>
          <div className="folha" role="dialog" aria-modal="true" aria-labelledby="sair-exemplo-titulo" data-testid="sairDoExemplo" onClick={(e) => e.stopPropagation()}>
            <h2 id="sair-exemplo-titulo">Sair do exemplo?</h2>
            <p>O exemplo e o que você mexeu nele são apagados deste celular. <b>Os seus dados de verdade não mudam.</b></p>
            <button type="button" className="btn largo" disabled={saindo} onClick={sair} data-testid="confirmarSairDoExemplo">{saindo ? 'Saindo…' : 'Sair do exemplo'}</button>
            <button type="button" className="btn sec largo" style={{ marginTop: 10 }} disabled={saindo} onClick={() => setPerguntar(false)}>Continuar no exemplo</button>
            <p className="mudo" style={{ fontSize: 14, marginTop: 10, textAlign: 'center' }}>Para ver o exemplo de novo: Menu › Ver um exemplo pronto.</p>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** No exemplo: monta a fazenda de exemplo (na primeira vez) antes de mostrar as telas. Fora dele, não faz nada. */
export function ExemploPronto({ children }: { children: ReactNode }) {
  const aviso = useAviso();
  // verificando: um instante, lendo se o exemplo já está montado (não mostra nada); montando: só na primeira vez
  const [estado, setEstado] = useState<'pronto' | 'verificando' | 'montando' | 'erro'>(MODO_EXEMPLO ? 'verificando' : 'pronto');
  useEffect(() => {
    if (!MODO_EXEMPLO) return;
    let fim = false;
    (async () => {
      if (!(await exemploMontado()) && !fim) setEstado('montando');
      const montouAgora = await prepararExemplo();
      if (fim) return;
      setEstado('pronto');
      if (montouAgora) aviso('Exemplo carregado.');
    })().catch(() => { if (!fim) setEstado('erro'); });
    return () => { fim = true; };
  }, [aviso]);
  if (estado === 'pronto') return <>{children}</>;
  if (estado === 'verificando') return null;
  return (
    <>
      <Topo titulo="BoiForteApp" voltar={false} />
      <main>
        <div className="vazio" data-testid="montandoExemplo">
          <div className="grande" aria-hidden="true">🧪</div>
          {estado === 'erro'
            ? <><h2>Não consegui montar o exemplo</h2><p className="mudo">Feche e abra o app de novo, ou saia do exemplo no alto da tela.</p></>
            : <><h2>Montando a fazenda de exemplo…</h2><p className="mudo">Só um instante.</p></>}
        </div>
      </main>
    </>
  );
}

/** Depois de sair do exemplo (a página recarrega): avisa que os dados de verdade estão como estavam. */
export function AvisoSaiuDoExemplo() {
  const aviso = useAviso();
  useEffect(() => {
    if (MODO_EXEMPLO || !acabouDeSairDoExemplo()) return;
    temDadosLocais().then((tem) => aviso(tem
      ? 'Pronto, você saiu do exemplo. Seus dados estão aqui, do jeito que estavam.'
      : 'Pronto, você saiu do exemplo. Agora é só cadastrar a sua fazenda.')).catch(() => {});
  }, [aviso]);
  return null;
}
