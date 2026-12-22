import { entradaSocialPermitida } from '../loja';
import { useEffect, useState, type ReactNode } from 'react';
import { Entrar } from '../components/Entrar';
import { FaleComAGente } from '../components/FaleComAGente';
import { AvisoInstalar } from '../components/Instalar';
import {
  definirSenha, entrarCom, NOME_PROVEDOR, problemaNaSenha, provedoresGuardados, provedoresLigados, sair, SENHA_MINIMA, ultimoEmail,
  type Conta, type Provedor,
} from '../nuvem/cliente';
import { donoDoCelular, marcarDono, pegarErroEntrada, useSessao } from '../nuvem/sessao';
import { apagarDadosDoCelular, fazendaLigada, mudancasSemEnviar, temDadosLocais } from '../nuvem/sinc';
import { CampoSenha, useAviso } from '../components/ui';
import fundoEntrada from '../assets/fundo-entrada.webp';
import { AceitarTermos } from '../components/AceitarTermos';
import { PortaPagamento } from '../components/PortaPagamento';
import { LinksDocs } from '../components/Documento';
import { useAceite } from '../legal/aceite';
import { MODO_EXEMPLO } from '../db';
import { sairDoExemplo } from '../exemplo';
import { mensagemDeErro } from '../erros';

/**
 * Porta do app: sem entrar com o e-mail, só aparece a tela de entrada.
 * Depois da primeira entrada, a sessão fica guardada e o app abre direto, inclusive sem internet.
 * (Isto protege a tela. Os dados da nuvem são protegidos pelo servidor, que confere a sessão.)
 */
export function Porta({ children }: { children: ReactNode }) {
  const { exigeEntrada, conta, precisaSenha } = useSessao();
  const [dono, setDono] = useState(donoDoCelular);
  const outra = !!conta && !!dono && dono.id !== conta.id;
  // Termos: depois de entrar (e de criar a senha), a conta aceita a versão atual antes de abrir o app.
  const { estado: aceite, aceitou } = useAceite(exigeEntrada && conta && !precisaSenha && !outra ? conta : null);
  useEffect(() => {
    if (conta && !outra && (dono?.id !== conta.id || dono.email !== conta.email)) { marcarDono(conta); setDono(conta); }
  }, [conta, dono, outra]);
  if (!exigeEntrada) return <>{children}</>;
  if (!conta) return <TelaEntrada />;
  if (precisaSenha) return <CriarSenha conta={conta} trocar={precisaSenha === 'trocar'} />;
  if (outra) return <OutraConta antes={dono!} agora={conta} aoResolver={() => setDono(donoDoCelular())} />;
  if (aceite === 'verificando') return <><Cabecalho /><main className="entrada"><p className="mudo" style={{ textAlign: 'center', marginTop: 40 }}>Abrindo…</p></main></>;
  if (aceite === 'pedir') return <AceitarTermos conta={conta} aoAceitar={aceitou} />;
  // Teste grátis: escolher o plano de depois e cadastrar a forma de pagamento (nada é cobrado nos 30 dias).
  return <PortaPagamento>{children}</PortaPagamento>;
}

function Cabecalho() {
  return <header className="topo"><h1>BoiForteApp</h1></header>;
}

/**
 * Tela de entrada. Principal: Google e Apple (pegam o e-mail da pessoa sem precisar de senha nem esperar e-mail).
 * Secundário: e-mail e senha. Os botões só aparecem se o provedor estiver ligado no Supabase;
 * enquanto nenhum estiver, a tela mostra direto o e-mail e a senha, como antes.
 */
function TelaEntrada() {
  const aviso = useAviso();
  const [provedores, setProvedores] = useState<Provedor[]>(provedoresGuardados);
  // Quem já entrou com e-mail neste celular vê o formulário aberto.
  const [comEmail, setComEmail] = useState(() => !!ultimoEmail());
  const [indo, setIndo] = useState<Provedor | null>(null);
  useEffect(() => {
    let fim = false;
    provedoresLigados().then((p) => { if (!fim) setProvedores(p); }).catch(() => { /* sem internet: fica o guardado */ });
    const e = pegarErroEntrada();
    if (e) aviso(e, true);
    return () => { fim = true; };
  }, [aviso]);
  const entrar = async (p: Provedor) => {
    setIndo(p);
    try { await entrarCom(p); } // a página vai para o Google/Apple; se voltar aqui, deu erro
    catch (e) { aviso(mensagemDeErro(e), true); setIndo(null); }
  };
  // No app do iPhone (App Store) a entrada pelo Google/Apple abriria outra página e não voltaria: fica só e-mail e senha.
  const temSocial = provedores.length > 0 && entradaSocialPermitida();
  return (
    <div className="entrada-fundo" style={{ backgroundImage: `url(${fundoEntrada})` }}>
      <div className="entrada-marca">
        <h1 className="entrada-placa"><img className="entrada-logo" src="./logo-verde.webp" alt="BoiForteApp: gestão de cria, recria e engorda" width={300} height={79} /></h1>
      </div>
      <main className="entrada entrada-painel" data-testid="telaEntrada">
        <AvisoInstalar />
        <h2>Entre ou crie sua conta</h2>
        {temSocial && (
          <>
            <p className="mudo">Com um toque, usando a conta que você já tem no celular. Não precisa criar senha.</p>
            <div className="entrar-social" data-testid="entrarSocial">
              {provedores.map((p) => (
                <button key={p} className={`btn largo btn-${p}`} disabled={!!indo} onClick={() => entrar(p)}>
                  {p === 'google' ? <LogoGoogle /> : <LogoApple />}
                  <span>{indo === p ? 'Abrindo…' : `Continuar com ${p === 'google' ? 'o' : 'a'} ${NOME_PROVEDOR[p]}`}</span>
                </button>
              ))}
            </div>
            <div className="entrar-ou"><span>ou</span></div>
            {!comEmail && <button className="btn sec largo" onClick={() => setComEmail(true)}>Entrar com e-mail e senha</button>}
          </>
        )}
        {(!temSocial || comEmail) && <Entrar />}
        <p className="mudo" style={{ textAlign: 'center', marginTop: 14 }}>Depois de entrar, o app abre direto, mesmo sem internet.</p>
        <div className="legal-entrada" data-testid="legalEntrada">
          <LinksDocs ids={['termos-de-uso', 'termos-de-servico', 'privacidade', 'cookies']} emLinha>
            <p className="mudo">30 dias grátis: nada é cobrado no teste. Ao entrar, você vai ler e aceitar:</p>
          </LinksDocs>
        </div>
        <details className="ajuda-entrar" data-testid="ajudaEntrar">
          <summary>Precisa de ajuda para entrar?</summary>
          <FaleComAGente duvida="Não consigo entrar no app." comIA={false} />
        </details>
      </main>
    </div>
  );
}

function LogoGoogle() {
  return (
    <svg viewBox="0 0 48 48" width="24" height="24" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function LogoApple() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
    </svg>
  );
}

/** Depois do link do e-mail: cadastrar a senha (primeiro acesso) ou trocar (esqueci a senha). */
function CriarSenha({ conta, trocar }: { conta: Conta; trocar: boolean }) {
  const aviso = useAviso();
  const { senhaCadastrada } = useSessao();
  const [senha, setSenha] = useState('');
  const [repetir, setRepetir] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const problema = senha ? problemaNaSenha(senha) : null;
  const diferentes = !!repetir && repetir !== senha;
  const salvar = async () => {
    const p = problemaNaSenha(senha);
    if (p) { aviso(p, true); return; }
    if (senha !== repetir) { aviso('As duas senhas não estão iguais. Digite de novo.', true); return; }
    setOcupado(true);
    try {
      await definirSenha(senha);
      senhaCadastrada();
      aviso('Senha salva! Da próxima vez, entre com seu e-mail e esta senha.');
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  return (
    <>
      <Cabecalho />
      <main className="entrada">
        <div className="vazio">
          <div className="grande">🔑</div>
          <h2>{trocar ? 'Crie sua senha nova' : 'Crie sua senha'}</h2>
          <p className="mudo">{trocar ? 'Seu e-mail foi conferido.' : 'Pronto, seu e-mail foi confirmado!'} Agora escolha a senha que você vai usar para entrar no BoiForteApp com <b>{conta.email}</b>.</p>
        </div>
        <div className="cartao" data-testid="criarSenha">
          <CampoSenha rotulo={trocar ? 'Senha nova' : 'Sua senha'} nome="nova-senha" nova valor={senha} aoMudar={setSenha}
            dica={problema ?? `Pelo menos ${SENHA_MINIMA} letras ou números, misturando os dois. Exemplo: boi2026forte`} />
          <CampoSenha rotulo="Digite a senha de novo" nome="repetir-senha" nova valor={repetir} aoMudar={setRepetir} aoEnter={salvar}
            dica={diferentes ? 'As duas senhas não estão iguais.' : undefined} />
          <button className="btn largo" disabled={ocupado || !senha || !repetir} onClick={salvar}>Salvar senha</button>
        </div>
        <p className="mudo">Guarde a senha num lugar seguro. Não conte para ninguém: cada funcionário cria a própria senha com o e-mail dele.</p>
        <button className="btn sec largo" disabled={ocupado} onClick={() => sair().catch(() => {})}>Sair</button>
      </main>
    </>
  );
}

/** Outra pessoa entrou num celular que tem dados de quem usava antes. */
function OutraConta({ antes, agora, aoResolver }: { antes: Conta; agora: Conta; aoResolver: () => void }) {
  const aviso = useAviso();
  const [temDados, setTemDados] = useState<boolean | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    // O celular estava no exemplo de quem usava antes: o exemplo sai (sem aviso) e o app recarrega nos dados de verdade,
    // que são os que esta conferência protege. Sem isso, quem entrou veria os dados da outra conta ao sair do exemplo.
    if (MODO_EXEMPLO) { sairDoExemplo({ avisar: false }).catch(() => {}); return; }
    Promise.all([temDadosLocais(), fazendaLigada()]).then(([d, f]) => {
      if (!d && !f) { marcarDono(agora); aoResolver(); } // celular vazio: não há o que esconder
      else setTemDados(true);
    }).catch(() => setTemDados(true));
  }, [agora, aoResolver]);
  if (!temDados) return <Cabecalho />;
  const apagar = async () => {
    const falta = await mudancasSemEnviar().catch(() => 0);
    const perde = falta ? ` ATENÇÃO: ${falta === 1 ? '1 mudança ainda não foi' : `${falta} mudanças ainda não foram`} para a nuvem e vai se perder. Para não perder, volte e entre com ${antes.email || 'a outra conta'} com internet.` : '';
    if (!window.confirm(`Apagar do celular os dados de ${antes.email || 'quem usava antes'}? Os que já estão na nuvem continuam guardados lá.${perde}`)) return;
    setOcupado(true);
    try { await apagarDadosDoCelular(); marcarDono(agora); aviso('Pronto. O celular está limpo para você.'); aoResolver(); }
    catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  return (
    <>
      <Cabecalho />
      <main className="entrada">
        <div className="alerta atencao" data-testid="outraConta"><span className="ic">👤</span><div>
          <b>Este celular tem dados de outra conta.</b> Quem usava antes era <b>{antes.email || 'outra pessoa'}</b>. Você entrou como <b>{agora.email}</b>.
        </div></div>
        <p className="mudo">Para você usar o app aqui, os dados da outra conta saem deste celular. Se ela usa a nuvem, os dados dela continuam guardados lá.</p>
        <button className="btn perigo largo" disabled={ocupado} onClick={apagar}>Apagar os dados do celular e continuar</button>
        <button className="btn sec largo" style={{ marginTop: 12 }} disabled={ocupado} onClick={() => sair().catch(() => {})}>Voltar e entrar com {antes.email || 'a outra conta'}</button>
      </main>
    </>
  );
}
