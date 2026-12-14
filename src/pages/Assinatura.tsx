// Menu › Minha assinatura: situação (teste, plano, próxima cobrança), planos e preços, cancelar a renovação
// e desistir em 7 dias. Quem muda a assinatura é o servidor; aqui a pessoa só vê e pede.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PLANOS, PRECO_PESSOA_A_MAIS, nomePlano, podeDesistir, reais, situacaoEmPalavras } from '../assinatura';
import { fazerSolicitacao, mudarRenovacao, nuvemConfigurada } from '../nuvem/cliente';
import { useSessao } from '../nuvem/sessao';
import { useAssinatura } from '../components/AvisoAssinatura';
import { LinksDocs } from '../components/Documento';
import { Topo, useAviso, useOnline } from '../components/ui';
import { EMPRESA } from '../legal/empresa';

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
  const quero = (plano: string) => `mailto:${EMPRESA.email}?subject=${encodeURIComponent(`Quero assinar o plano ${plano}`)}&body=${encodeURIComponent(`Conta: ${conta?.email ?? ''}\nPlano: ${plano}\nPessoas a mais na equipe: 0`)}`;

  const renovacao = async (ligar: boolean) => {
    if (!ligar && !window.confirm(`Cancelar a renovação? Nada mais será cobrado e você usa até ${a?.pago_ate ? new Date(a.pago_ate).toLocaleDateString('pt-BR') : 'o fim do período pago'}. Sem multa.`)) return;
    setOcupado(true);
    try { await mudarRenovacao(ligar); atualizar(); aviso(ligar ? 'Renovação ligada de novo.' : 'Renovação cancelada. Nada mais será cobrado.'); }
    catch (e) { aviso((e as Error).message, true); } finally { setOcupado(false); }
  };
  const pedirReembolso = async () => {
    if (!window.confirm('Desistir da assinatura e receber de volta tudo o que pagou? A renovação para agora e pedimos o estorno em até 5 dias úteis.')) return;
    setOcupado(true);
    try {
      const r = await fazerSolicitacao('arrependimento', 'Desistência pelo app (CDC art. 49).');
      atualizar();
      aviso(`Pedido recebido. Protocolo ${r.protocolo}. A renovação foi cancelada.`);
    } catch (e) { aviso((e as Error).message, true); } finally { setOcupado(false); }
  };

  return (
    <>
      <Topo titulo="Minha assinatura" />
      <main>
        <div className={`alerta ${sit.nivel}`} data-testid="situacaoAssinatura">
          <span className="ic">{sit.nivel === 'bom' ? '✅' : sit.nivel === 'atencao' ? '⏳' : '⚠️'}</span>
          <div><b>{sit.titulo}</b>{sit.texto}</div>
        </div>
        {!nuvemConfigurada() && <p className="mudo">Esta versão do app não está ligada a um servidor.</p>}
        {nuvemConfigurada() && !online && <p className="mudo">Sem internet: mostrando o que foi visto da última vez.</p>}

        {ativa && (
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

        <h2>Planos</h2>
        {PLANOS.map((p) => (
          <div key={p.id} className={`cartao plano${a?.situacao === 'ativa' && a.plano === p.id ? ' atual' : ''}`}>
            <h3>{p.nome} <span className="preco">{reais(p.preco)}<small>/mês</small></span></h3>
            <p className="mudo">{p.inclui}</p>
            {!(a?.situacao === 'ativa' && a.plano === p.id) && <a className="btn sec largo" href={quero(p.nome)}>Quero o {p.nome}</a>}
          </div>
        ))}
        <p className="mudo">Pessoa a mais na equipe: {reais(PRECO_PESSOA_A_MAIS)} por mês cada, nos dois planos, até 50 pessoas.</p>
        <div className="dica">
          <b>30 dias grátis, sem cartão e sem cobrança automática.</b> Se assinar, desiste em até 7 dias depois da primeira cobrança e recebe tudo de volta,
          ou cancela quando quiser, sem multa. Avisamos 7 dias antes de cada renovação.
        </div>
        {a?.situacao === 'ativa' && <p className="mudo">Seu plano: {nomePlano(a.plano)}.</p>}
        <p className="mudo">Para assinar ou mudar de plano, por enquanto fale com a gente por e-mail ({EMPRESA.email}).</p>
        <LinksDocs ids={['termos-de-servico', 'reembolso']} />
        <Link to="/privacidade" className="btn sec largo" style={{ marginTop: 8 }}>Meus dados e privacidade</Link>
      </main>
    </>
  );
}
