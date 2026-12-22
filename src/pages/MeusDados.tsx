// Menu › Meus dados e privacidade: o centro da LGPD no app.
// Ver o que o servidor guarda (na hora), baixar, fazer pedidos do titular com protocolo, acompanhar as respostas,
// retirar consentimentos e apagar a conta. Quem numera, guarda e confere os pedidos é o servidor.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CampoEscolha, CampoTexto, Topo, useAviso, useOnline } from '../components/ui';
import { fazerSolicitacao, meusDados, minhasSolicitacoes, nuvemConfigurada, type Solicitacao } from '../nuvem/cliente';
import { useSessao } from '../nuvem/sessao';
import { aceiteLocal } from '../legal/aceite';
import { EMPRESA, FORNECEDORES } from '../legal/empresa';
import { compartilharArquivo } from '../exportar';
import { LinksDocs } from '../components/Documento';
import { mensagemDeErro } from '../erros';

/** Pedidos da LGPD (art. 18), em palavras simples. O servidor aceita só estes tipos. */
export const TIPOS_LGPD: { id: string; nome: string; dica: string }[] = [
  { id: 'confirmacao', nome: 'Saber se vocês têm dados meus', dica: 'Confirmamos se tratamos dados seus.' },
  { id: 'acesso', nome: 'Receber uma cópia dos meus dados', dica: 'Mandamos tudo o que temos sobre você.' },
  { id: 'correcao', nome: 'Corrigir um dado errado', dica: 'Diga qual dado e o certo.' },
  { id: 'eliminacao', nome: 'Apagar meus dados', dica: 'Você também pode apagar a conta sozinho em Nuvem e equipe.' },
  { id: 'anonimizacao', nome: 'Bloquear ou tirar meu nome de dados que sobram', dica: 'Para dados desnecessários ou em excesso.' },
  { id: 'portabilidade', nome: 'Levar meus dados para outro serviço', dica: 'Mandamos num arquivo que outro programa lê.' },
  { id: 'compartilhamento', nome: 'Saber com quem vocês compartilham', dica: 'Listamos as empresas que recebem dados seus.' },
  { id: 'revogar_consentimento', nome: 'Retirar um consentimento', dica: 'Por exemplo, parar o WhatsApp do Dono.' },
  { id: 'oposicao', nome: 'Me opor a um uso dos meus dados', dica: 'Diga qual uso e por quê.' },
  { id: 'revisao_automatica', nome: 'Revisar uma decisão automática', dica: 'Uma pessoa revê a conta ou decisão do app.' },
  { id: 'outro_lgpd', nome: 'Outro assunto sobre meus dados', dica: '' },
];
export const nomeDoPedido = (tipo: string) => TIPOS_LGPD.find((t) => t.id === tipo)?.nome
  ?? ({ arrependimento: 'Desistir em 7 dias e receber o dinheiro de volta', cancelamento: 'Cancelar a assinatura', cobranca: 'Cobrança errada' } as Record<string, string>)[tipo] ?? tipo;
const SITUACAO: Record<Solicitacao['situacao'], string> = { aberta: 'Recebido', em_andamento: 'Em andamento', respondida: 'Respondido', recusada: 'Recusado' };

const fmtDia = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

function linkEmail(assunto: string, corpo: string) {
  return `mailto:${EMPRESA.email}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
}

export function MeusDados() {
  const { conta } = useSessao();
  const online = useOnline();
  const aviso = useAviso();
  const comNuvem = nuvemConfigurada() && !!conta;
  const [pedidos, setPedidos] = useState<Solicitacao[] | null>(null);
  const [tipo, setTipo] = useState('acesso');
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState<{ protocolo: string; prazo: string } | null>(null);
  const [dados, setDados] = useState<Record<string, unknown> | null>(null);
  const meu = conta ? aceiteLocal(conta.id) : null;

  const carregar = useCallback(() => {
    if (!comNuvem) return;
    minhasSolicitacoes().then(setPedidos).catch(() => setPedidos(null));
  }, [comNuvem]);
  useEffect(() => { if (online) carregar(); }, [online, carregar]);

  const tipoInfo = TIPOS_LGPD.find((t) => t.id === tipo)!;
  const corpoEmail = (prot?: string) => `${prot ? `Protocolo: ${prot}\n` : ''}Pedido: ${tipoInfo.nome}\nConta: ${conta?.email ?? ''}\n\n${texto}`;

  const enviar = async () => {
    if (!comNuvem) return;
    setOcupado(true);
    try {
      const r = await fazerSolicitacao(tipo, texto.trim());
      setFeito(r);
      setTexto('');
      aviso(`Pedido recebido. Protocolo ${r.protocolo}.`);
      carregar();
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };

  const verDados = async () => {
    setOcupado(true);
    try { setDados(await meusDados()); } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  const baixarDados = async () => {
    if (!dados) return;
    const bytes = new TextEncoder().encode(JSON.stringify(dados, null, 2));
    await compartilharArquivo(bytes, `meus-dados-boiforteapp-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', 'Meus dados no BoiForteApp');
  };

  const assinatura = dados?.assinatura as Record<string, unknown> | null | undefined;
  const contaSrv = dados?.conta as Record<string, unknown> | undefined;
  const fazendas = (dados?.fazendas ?? []) as { fazenda: string; papel: string }[];
  const aceites = (dados?.aceites ?? []) as { versao: string; aceito_em: string; ip: string | null }[];

  return (
    <>
      <Topo titulo="Meus dados e privacidade" />
      <main>
        <div className="alerta bom"><span className="ic">🔒</span><div><b>Os dados são seus.</b>Aqui você vê o que guardamos, baixa, pede correção e apaga. Não vendemos dados, não mostramos propaganda e não usamos rastreadores.</div></div>

        <div className="cartao" data-testid="cartaoMeusDados">
          <h3>O que o servidor guarda sobre você</h3>
          <p className="mudo">Conta, fazendas e papéis, assinatura, aceites dos termos, pedidos e registros de acesso dos últimos 6 meses.</p>
          {!comNuvem ? <p className="mudo">Esta versão do app não está ligada a um servidor: tudo fica só neste celular.</p>
            : !online ? <p className="mudo">Sem internet agora. Volte aqui quando pegar sinal.</p>
              : !dados ? <button className="btn largo" disabled={ocupado} onClick={verDados}>Ver agora</button>
                : (
                  <>
                    <ul className="lista-dados">
                      <li><b>Conta:</b> {String(contaSrv?.email ?? '')}{contaSrv?.criada_em ? `, criada em ${fmtDia(String(contaSrv.criada_em))}` : ''}</li>
                      <li><b>Fazendas:</b> {fazendas.length ? fazendas.map((f) => `${f.fazenda} (${f.papel})`).join(', ') : 'nenhuma na nuvem'}</li>
                      <li><b>Assinatura:</b> {assinatura ? String(assinatura.situacao) : 'nenhuma'}</li>
                      <li><b>Aceites dos termos:</b> {aceites.length ? aceites.map((a) => `versão ${a.versao} em ${fmtDia(a.aceito_em)}${a.ip ? ` (IP ${a.ip})` : ''}`).join('; ') : 'nenhum'}</li>
                      <li><b>Acessos guardados (6 meses):</b> {String(dados.acessos_ultimos_6_meses ?? 0)}</li>
                    </ul>
                    <button className="btn sec largo" onClick={baixarDados}>Baixar tudo em arquivo</button>
                  </>
                )}
          <p className="mudo" style={{ marginTop: 10 }}>Os dados da fazenda (rebanho, pesagens, dinheiro...) você baixa em <Link to="/mais?ver=copia">Cópia de segurança</Link>.</p>
        </div>

        <div className="cartao" id="pedido" data-testid="cartaoPedido">
          <h3>Fazer um pedido sobre seus dados</h3>
          <p className="mudo">Você recebe um número de protocolo. Respondemos em até 15 dias, como manda a LGPD.</p>
          <CampoEscolha rotulo="O que você quer?" valor={tipo} aoMudar={setTipo} nome="tipoPedido" dica={tipoInfo.dica || undefined}>
            {TIPOS_LGPD.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </CampoEscolha>
          <CampoTexto rotulo="Explique (se quiser)" valor={texto} aoMudar={setTexto} multilinha maxLength={2000} nome="descricaoPedido" />
          {comNuvem && online
            ? <button className="btn largo" disabled={ocupado} onClick={enviar}>Enviar pedido</button>
            : <a className="btn largo" href={linkEmail(`Pedido LGPD: ${tipoInfo.nome}`, corpoEmail())}>Mandar por e-mail</a>}
          {feito && (
            <div className="alerta bom" style={{ marginTop: 12 }} data-testid="protocolo">
              <span className="ic">✅</span>
              <div><b>Protocolo {feito.protocolo}</b>Resposta até {fmtDia(feito.prazo)}. Se quiser, mande também por e-mail:{' '}
                <a href={linkEmail(`Pedido LGPD ${feito.protocolo}`, corpoEmail(feito.protocolo))}>abrir e-mail</a>.</div>
            </div>
          )}
        </div>

        {!!pedidos?.length && (
          <div className="cartao" data-testid="meusPedidos">
            <h3>Meus pedidos</h3>
            {pedidos.map((p) => (
              <div key={p.protocolo} className="pedido">
                <b>{nomeDoPedido(p.tipo)}</b>
                <span className="mudo">{p.protocolo} · {fmtDia(p.criado_em)} · {SITUACAO[p.situacao]}{p.situacao === 'aberta' || p.situacao === 'em_andamento' ? ` · resposta até ${fmtDia(p.prazo)}` : ''}</span>
                {p.resposta && <span className="pedido-resposta">{p.resposta}</span>}
              </div>
            ))}
          </div>
        )}

        <div className="cartao" data-testid="fornecedores">
          <h3>Com quem compartilhamos</h3>
          <p className="mudo">Só o necessário para o app funcionar. Não vendemos dados.</p>
          <ul className="lista-dados">
            {FORNECEDORES.map((f) => <li key={f.nome}><b>{f.nome}:</b> {f.para}.{f.onde !== '—' ? ` ${f.onde}.` : ''}</li>)}
          </ul>
        </div>

        <div className="cartao">
          <h3>Permissões que você pode tirar</h3>
          <ul className="lista-dados">
            <li><Link to="/whatsapp">WhatsApp do Dono</Link>: toque em Parar de receber e o número é apagado.</li>
            <li><Link to="/consultor">Consultor</Link>: desmarque “usar os dados da minha fazenda”.</li>
            <li>Microfone, câmera e localização: só são usados quando você toca. Para tirar a permissão, vá nas configurações do celular.</li>
          </ul>
        </div>

        <div className="cartao">
          <h3>Apagar minha conta</h3>
          <p className="mudo">Apaga a conta e as fazendas na nuvem que são só suas. Guardamos por um tempo só o que a lei manda (veja a política).</p>
          <Link to="/nuvem" className="btn perigo largo">Ir para Apagar minha conta</Link>
        </div>

        <div className="cartao">
          <h3>Termos e políticas</h3>
          {meu && <p className="mudo">Você aceitou a versão {meu.versao} em {fmtDia(meu.em)}.</p>}
          <LinksDocs ids={['privacidade', 'cookies', 'excluir-conta', 'termos-de-uso', 'termos-de-servico', 'reembolso']} />
          <p className="mudo" style={{ marginTop: 8 }}>Encarregado de dados e dúvidas: <a href={`mailto:${EMPRESA.email}`}>{EMPRESA.email}</a>. Você também pode reclamar à ANPD (gov.br/anpd).</p>
        </div>
      </main>
    </>
  );
}
