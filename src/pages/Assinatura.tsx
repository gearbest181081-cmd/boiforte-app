// Menu › Minha assinatura: situação (teste, plano, contrato, próxima cobrança), planos e preços por prazo,
// cancelar a renovação, sair do contrato (com o custo calculado pelo servidor) e desistir em 7 dias.
// Quem muda a assinatura é o servidor; aqui a pessoa só vê e pede.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PLANOS, PRAZOS, PRECO_PESSOA_A_MAIS, custoSaidaMaximo, emContrato, nomePlano, podeDesistir, reais, situacaoEmPalavras } from '../assinatura';
import { fazerSolicitacao, mudarRenovacao, nuvemConfigurada } from '../nuvem/cliente';
import { useSessao } from '../nuvem/sessao';
import { useAssinatura } from '../components/AvisoAssinatura';
import { LinksDocs } from '../components/Documento';
import { Topo, useAviso, useOnline } from '../components/ui';
import { EMPRESA } from '../legal/empresa';
import { emAppDeLoja, semConviteParaAssinar } from '../loja';
import { mensagemDeErro } from '../erros';

export function Assinatura() {
  const { conta } = useSessao();
  const online = useOnline();
  const aviso = useAviso();
  const { a, atualizar } = useAssinatura();
  const [ocupado, setOcupado] = useState(false);
  const agora = Date.now();
  const sit = situacaoEmPalavras(a, agora);
  const ativa = a?.situacao === 'ativa' && (!a.pago_ate || Date.parse(a.pago_ate) > agora);
  const desistir = podeDesistir(a, agora);
  const contrato = emContrato(a, agora);
  const fimContrato = a?.contrato_ate ? new Date(a.contrato_ate).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '';
  const custo = Number(a?.custo_saida ?? 0);
  // No app da Play Store / App Store não pode aparecer preço nem convite para assinar (regras das lojas).
  const loja = emAppDeLoja();
  const quero = (plano: string, prazo: string) => `mailto:${EMPRESA.email}?subject=${encodeURIComponent(`Quero assinar o plano ${plano} (${prazo})`)}&body=${encodeURIComponent(`Conta: ${conta?.email ?? ''}\nPlano: ${plano}\nPrazo: ${prazo}\nPessoas a mais na equipe: 0`)}`;

  const renovacao = async (ligar: boolean) => {
    if (!ligar && !contrato && !window.confirm(`Cancelar a renovação? Nada mais será cobrado e você usa até ${a?.pago_ate ? new Date(a.pago_ate).toLocaleDateString('pt-BR') : 'o fim do período pago'}. Sem multa.`)) return;
    setOcupado(true);
    try {
      await mudarRenovacao(ligar); atualizar();
      aviso(contrato
        ? (ligar ? 'Depois do contrato, continua mês a mês.' : 'Combinado: no fim do contrato a assinatura para.')
        : (ligar ? 'Renovação ligada de novo.' : 'Renovação cancelada. Nada mais será cobrado.'));
    }
    catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  const sairDoContrato = async () => {
    const quanto = custo > 0 ? `O custo para sair agora é ${reais(custo)} (parte do desconto que você já recebeu).` : 'Sair agora não tem custo.';
    if (!window.confirm(`Sair do contrato? ${quanto} Nenhuma parcela nova será cobrada e você usa o app até o fim do mês já pago.`)) return;
    setOcupado(true);
    try {
      const r = await fazerSolicitacao('cancelamento', 'Saída do contrato pelo app.');
      atualizar();
      aviso(`Pedido recebido. Protocolo ${r.protocolo}.${r.valor ? ` Custo de saída: ${reais(Number(r.valor))}.` : ''}`);
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  const pedirReembolso = async () => {
    if (!window.confirm('Desistir da assinatura e receber de volta tudo o que pagou? A renovação para agora e pedimos o estorno em até 5 dias úteis.')) return;
    setOcupado(true);
    try {
      const r = await fazerSolicitacao('arrependimento', 'Desistência pelo app (CDC art. 49).');
      atualizar();
      aviso(`Pedido recebido. Protocolo ${r.protocolo}. A renovação foi cancelada.`);
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };

  return (
    <>
      <Topo titulo="Minha assinatura" />
      <main>
        <div className={`alerta ${sit.nivel}`} data-testid="situacaoAssinatura">
          <span className="ic">{sit.nivel === 'bom' ? '✅' : sit.nivel === 'atencao' ? '⏳' : '⚠️'}</span>
          <div><b>{sit.titulo}</b>{loja ? semConviteParaAssinar(sit.texto) : sit.texto}</div>
        </div>
        {!nuvemConfigurada() && <p className="mudo">Esta versão do app não está ligada a um servidor.</p>}
        {nuvemConfigurada() && !online && <p className="mudo">Sem internet: mostrando o que foi visto da última vez.</p>}

        {ativa && contrato && (
          <div className="cartao" data-testid="cartaoContrato">
            <h3>Seu contrato de {a?.meses_contrato} meses</h3>
            <p className="mudo">Vai até {fimContrato}. O preço não muda até lá. Avisamos 7 dias antes de cada parcela e 30 dias antes do fim.</p>
            {a?.renovacao_automatica
              ? <><p className="mudo">Depois do fim, continua mês a mês{a?.valor_sem_contrato != null ? ` por ${reais(Number(a.valor_sem_contrato))}` : ''}, sem fidelidade.</p>
                <button className="btn sec largo" disabled={ocupado || !online} onClick={() => renovacao(false)}>Parar no fim do contrato</button></>
              : <><p className="mudo">No fim do contrato, a assinatura para e nada mais é cobrado.</p>
                <button className="btn sec largo" disabled={ocupado || !online} onClick={() => renovacao(true)}>Continuar mês a mês depois do contrato</button></>}
            <p className="mudo" style={{ marginTop: 12 }} data-testid="custoSaida">
              {custo > 0 ? <>Sair antes do fim custa hoje <b>{reais(custo)}</b>: parte do desconto que você já recebeu, menor quanto mais perto do fim.</> : <>Sair agora não tem custo.</>}
            </p>
            <button className="btn perigo largo" disabled={ocupado || !online} onClick={sairDoContrato}>Sair do contrato</button>
          </div>
        )}

        {ativa && !contrato && (
          <div className="cartao">
            <h3>Renovação automática</h3>
            {a?.renovacao_automatica
              ? <><p className="mudo">Sua assinatura renova sozinha todo mês. Avisamos 7 dias antes de cada cobrança.</p>
                <button className="btn perigo largo" disabled={ocupado || !online} onClick={() => renovacao(false)}>Cancelar a renovação</button></>
              : <><p className="mudo">A renovação está desligada: nada mais será cobrado.</p>
                <button className="btn sec largo" disabled={ocupado || !online} onClick={() => renovacao(true)}>Ligar a renovação de novo</button></>}
          </div>
        )}

        {desistir && (
          <div className="cartao" data-testid="cartaoDesistir">
            <h3>Desistir em 7 dias</h3>
            <p className="mudo">Você assinou há menos de 7 dias: pode desistir e receber de volta tudo o que pagou (Código de Defesa do Consumidor, art. 49).</p>
            <button className="btn perigo largo" disabled={ocupado || !online} onClick={pedirReembolso}>Desistir e pedir reembolso</button>
          </div>
        )}

        {loja ? (
          <p className="mudo" data-testid="assinaturaLoja">A assinatura é da sua conta BoiForteApp e vale em todos os aparelhos em que você entrar com ela.</p>
        ) : (
          <>
          <h2>Planos</h2>
          {PLANOS.map((p) => (
            <div key={p.id} className={`cartao plano${a?.situacao === 'ativa' && a.plano === p.id ? ' atual' : ''}`} data-testid={`plano-${p.id}`}>
              <h3>{p.nome}</h3>
              <p className="mudo">{p.inclui}</p>
              <ul className="prazos">
                {PRAZOS.map((z) => (
                  <li key={z.id}>
                    <a href={quero(p.nome, z.nome)}>
                      <span>{z.meses ? `Contrato de ${z.nome}` : 'Mês a mês, sem fidelidade'}</span>
                      <b>{reais(p.precos[z.id])}<small>/mês</small></b>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="mudo">Pessoa a mais na equipe: {reais(PRECO_PESSOA_A_MAIS)} por mês cada, nos dois planos e em qualquer prazo, até 50 pessoas.</p>
          <div className="dica">
            <b>30 dias grátis, sem cartão e sem cobrança automática.</b> Se assinar, desiste em até 7 dias depois da primeira cobrança e recebe tudo de volta.
            No mês a mês, cancela quando quiser, sem multa. No contrato, o preço não muda até o fim, e sair antes custa no máximo {reais(custoSaidaMaximo(12))} (12 meses)
            ou {reais(custoSaidaMaximo(24))} (24 meses). Avisamos 7 dias antes de cada cobrança.
          </div>
          {a?.situacao === 'ativa' && <p className="mudo">Seu plano: {nomePlano(a.plano)}{contrato ? `, contrato de ${a.meses_contrato} meses` : ', mês a mês'}.</p>}
          <p className="mudo">Para assinar ou mudar de plano, por enquanto fale com a gente por e-mail ({EMPRESA.email}).</p>
          </>
        )}
        <LinksDocs ids={['termos-de-servico', 'reembolso']} />
        <Link to="/privacidade" className="btn sec largo" style={{ marginTop: 8 }}>Meus dados e privacidade</Link>
      </main>
    </>
  );
}
