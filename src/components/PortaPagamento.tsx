// Começo do teste grátis (pedido do Luiz): depois de aceitar os termos, quem vai usar a própria fazenda escolhe o plano
// para depois do teste (já vem marcado o Básico de 24 meses) e cadastra a forma de pagamento. Nada é cobrado nos 30 dias
// e avisamos 7 dias antes do fim. Quem foi convidado para a equipe de outra fazenda não paga: entra com o código.
// Não aparece no app da Play Store / App Store (lá não pode ter pagamento fora da loja), nem sem internet.
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { escolhaInicial, precisaCadastrarPagamento } from '../assinatura';
import { emAppDeLoja } from '../loja';
import { nuvemConfigurada, sair, type RespostaPagamento } from '../nuvem/cliente';
import { useSessao } from '../nuvem/sessao';
import { dataBr, dataEmBrasilia } from '../../supabase/functions/_shared/cobranca';
import { useAssinatura } from './AvisoAssinatura';
import { DadosPagamento, EscolherPlano } from './Pagamento';
import { useOnline } from './ui';

const CHAVE_PULOU = 'boiforte-convidado';
function pulou(id: string) { try { return sessionStorage.getItem(CHAVE_PULOU) === id; } catch { return false; } }

export function PortaPagamento({ children }: { children: ReactNode }) {
  const { conta } = useSessao();
  const { a, carregando, atualizar } = useAssinatura();
  const online = useOnline();
  const nav = useNavigate();
  const [esperou, setEsperou] = useState(false);
  const [convidado, setConvidado] = useState(() => !!conta && pulou(conta.id));
  const [pronto, setPronto] = useState<RespostaPagamento | null>(null);
  // Cadastrou agora: não volta para esta tela enquanto o servidor ainda não respondeu com a assinatura nova.
  const [feito, setFeito] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setEsperou(true), 4000); return () => window.clearTimeout(t); }, []);
  if (!nuvemConfigurada() || !conta || emAppDeLoja()) return <>{children}</>;
  if (pronto) return <TesteComecou r={pronto} aoContinuar={() => setPronto(null)} />;
  // Primeira vez neste celular: espera a resposta do servidor (até 4 segundos) para não abrir o app e trocar de tela.
  if (!a && carregando && online && !esperou) return <><header className="topo"><h1>BoiForteApp</h1></header><main className="entrada"><p className="mudo" style={{ textAlign: 'center', marginTop: 40 }}>Abrindo…</p></main></>;
  if (convidado || feito || !precisaCadastrarPagamento(a, Date.now())) return <>{children}</>;
  const fim = dataBr(dataEmBrasilia(a!.teste_ate!));
  const souConvidado = () => {
    try { sessionStorage.setItem(CHAVE_PULOU, conta.id); } catch { /* vale só agora */ }
    setConvidado(true);
    nav('/nuvem');
  };
  return (
    <>
      <header className="topo"><h1>BoiForteApp</h1></header>
      <main className="entrada" data-testid="comecarTeste">
        <div className="vazio" style={{ paddingBottom: 4 }}>
          <div className="grande">🎁</div>
          <h2>Seu teste grátis de 30 dias</h2>
          <p>Use tudo do plano Básico até <b style={{ display: 'inline' }}>{fim}</b>. Escolha agora o plano para depois do teste e cadastre a forma de pagamento.</p>
        </div>
        <div className="alerta bom" data-testid="nadaCobrado"><span className="ic">✅</span><div>
          <b>Nada é cobrado nos 30 dias de teste.</b>
          Avisamos por e-mail e aqui no app 7 dias antes do fim. Até lá, você muda o plano ou cancela, sem custo nenhum.
        </div></div>
        {!online && <div className="alerta atencao"><span className="ic">📶</span><div><b>Sem internet agora</b>O cadastro precisa de internet.</div></div>}
        <EscolherPlano a={a} inicial={escolhaInicial(a)} botao="Cadastrar e começar o teste grátis" testid="escolherPlanoTeste"
          aoConcluir={(r) => { setFeito(true); setPronto(r); atualizar(); }} />
        <div className="cartao">
          <h3>Foi convidado para a equipe de uma fazenda?</h3>
          <p className="mudo">Quem trabalha na fazenda de outra pessoa não paga: o plano é do dono. Entre com o código do convite que o dono mandou.</p>
          <button className="btn sec largo" onClick={souConvidado} data-testid="souConvidado">Tenho um código de convite</button>
        </div>
        <button className="btn sec largo" onClick={() => sair().catch(() => {})}>Sair</button>
      </main>
    </>
  );
}

/** Pronto: mostra o que ficou combinado (e o Pix/boleto, se a pessoa escolheu começar já). */
function TesteComecou({ r, aoContinuar }: { r: RespostaPagamento; aoContinuar: () => void }) {
  return (
    <>
      <header className="topo"><h1>BoiForteApp</h1></header>
      <main className="entrada" data-testid="testeComecou">
        <div className="vazio" style={{ paddingBottom: 4 }}>
          <div className="grande">✅</div>
          <h2>Tudo certo!</h2>
          <p>{r.mensagem}</p>
        </div>
        {r.pagar && r.pagar.forma !== 'cartao' && new Date(r.pagar.vencimento + 'T23:59:59-03:00').getTime() - Date.now() < 3 * 86400000 && <DadosPagamento p={r.pagar} />}
        <p className="mudo">Você acompanha tudo em Menu › Minha assinatura: o plano, as cobranças e como cancelar.</p>
        <button className="btn largo" onClick={aoContinuar} data-testid="comecarAUsar">Começar a usar</button>
      </main>
    </>
  );
}
