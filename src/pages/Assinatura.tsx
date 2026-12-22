// Menu › Minha assinatura: situação (teste, plano, contrato, próxima cobrança), forma de pagamento (cartão, Pix
// Automático ou boleto, pela Asaas), pagar o que está em aberto, mudar o plano, cancelar a renovação, sair do contrato
// (com o custo calculado pelo servidor), desistir em 7 dias e a lista das cobranças.
// Quem muda a assinatura é o servidor (função "pagamento" e migração 18); aqui a pessoa só vê e pede.
// No app da Play Store / App Store não aparece preço, pagamento nem convite para assinar (regras das lojas).
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  custoSaidaMaximo, emContrato, escolhaInicial, formaEmPalavras, nomePlano, pagarAte, planoDepoisDoTeste, PLANOS, podeDesistir, PRAZOS,
  PRECO_PESSOA_A_MAIS, reais, situacaoDaCobranca, situacaoEmPalavras, situacaoParaLoja,
} from '../assinatura';
import {
  cancelarCobranca, desistirDaAssinatura, fazerSolicitacao, minhasCobrancas, mudarRenovacao, nuvemConfigurada, pagarCobranca,
  type CobrancaFeita, type DadosParaPagar, type RespostaPagamento,
} from '../nuvem/cliente';
import { useAssinatura } from '../components/AvisoAssinatura';
import { DadosPagamento, EscolherPlano, TrocarCartao } from '../components/Pagamento';
import { esquecerPlanoDasFazendas } from '../components/OfertaPro';
import { LinksDocs } from '../components/Documento';
import { Topo, useAviso, useOnline } from '../components/ui';
import { emAppDeLoja } from '../loja';
import { mensagemDeErro } from '../erros';
import { dataBr, dataEmBrasilia, ehPlano, ehPrazo, NOME_FORMA, type Escolha } from '../../supabase/functions/_shared/cobranca';

const dataPt = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

export function Assinatura() {
  const online = useOnline();
  const aviso = useAviso();
  const [params, setParams] = useSearchParams();
  const { a, atualizar } = useAssinatura();
  const [ocupado, setOcupado] = useState(false);
  const [escolhendo, setEscolhendo] = useState<{ pedida: Partial<Escolha>; usarJa: boolean } | null>(null);
  const [trocandoCartao, setTrocandoCartao] = useState(false);
  const [pagar, setPagar] = useState<DadosParaPagar | null>(null);
  const [cobrancas, setCobrancas] = useState<CobrancaFeita[] | null>(null);
  const [linksDevolucao, setLinksDevolucao] = useState<string[]>([]);
  const agora = Date.now();
  const loja = emAppDeLoja();
  const sit = loja ? situacaoParaLoja(a, agora) : situacaoEmPalavras(a, agora);
  const asaas = !!a?.pela_asaas;
  const ativa = a?.situacao === 'ativa' && (!a.pago_ate || Date.parse(a.pago_ate) > agora);
  const noTeste = a?.situacao === 'teste' && !!a.teste_ate && Date.parse(a.teste_ate) > agora;
  const desistir = podeDesistir(a, agora);
  const contrato = emContrato(a, agora);
  const fimContrato = a?.contrato_ate ? dataPt(a.contrato_ate) : '';
  const custo = Number(a?.custo_saida ?? 0);
  const aberta = a?.cobranca_aberta ?? null;
  const depoisDoTeste = planoDepoisDoTeste(a);
  // Sem nada que cobre (teste sem forma de pagamento, assinatura que acabou ou foi cancelada): mostra "escolher o plano".
  const semCobranca = !!a && a.situacao !== 'cortesia' && !a.coberta_por && !asaas && !ativa;

  // Vindo da oferta do Pro (?plano=pro&ja=1) ou de outra tela: abre a escolha já marcada.
  useEffect(() => {
    const plano = params.get('plano'), prazo = params.get('prazo');
    if (!a || loja || (!plano && !prazo)) return;
    setEscolhendo({ pedida: { ...(ehPlano(plano) ? { plano } : {}), ...(ehPrazo(prazo) ? { prazo } : {}) }, usarJa: params.get('ja') === '1' });
    setParams({}, { replace: true });
  }, [a, loja, params, setParams]);
  // Lista das cobranças (só com a nuvem e internet).
  useEffect(() => {
    if (!nuvemConfigurada() || !online || loja || !a?.situacao) return;
    let vivo = true;
    minhasCobrancas().then((l) => { if (vivo) setCobrancas(Array.isArray(l) ? l : []); }).catch(() => { /* sem a função no servidor ainda */ });
    return () => { vivo = false; };
  }, [online, loja, a?.situacao, a?.pago_ate, a?.cobranca_aberta?.id]);

  const depois = (r: RespostaPagamento) => {
    esquecerPlanoDasFazendas(); // o plano da fazenda pode ter mudado (Pro pago libera a IA)
    setEscolhendo(null); setTrocandoCartao(false);
    setPagar(r.pagar && r.pagar.forma !== 'cartao' ? r.pagar : null);
    atualizar();
    setLinksDevolucao((r.links ?? []).filter((l) => /^https:\/\//.test(l)));
  };
  const executar = async (f: () => Promise<RespostaPagamento | void>) => {
    setOcupado(true);
    try {
      const r = await f();
      if (r) { aviso(r.mensagem); depois(r); } else atualizar();
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  const abrirEscolha = (pedida: Partial<Escolha> = {}, usarJa = false) => {
    setTrocandoCartao(false); setPagar(null); setEscolhendo({ pedida, usarJa });
    setTimeout(() => document.querySelector('[data-testid="escolherPlano"]')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 50);
  };

  // ----- ações -----
  const pagarAgora = () => executar(async () => {
    const r = await pagarCobranca(aberta?.id);
    if (r.pagar) setPagar(r.pagar);
    return r;
  });
  const cancelarTeste = () => {
    if (!window.confirm(`Cancelar a cobrança do fim do teste? Nada será cobrado. Você usa o teste grátis até ${a?.teste_ate ? dataPt(a.teste_ate) : 'o fim'}; depois, para continuar, escolhe um plano de novo.`)) return;
    void executar(cancelarCobranca);
  };
  const cancelarRenovacao = () => {
    if (!window.confirm(`Cancelar a renovação? Nada mais será cobrado e você usa até ${a?.pago_ate ? dataPt(a.pago_ate) : 'o fim do período pago'}. Sem multa.`)) return;
    void executar(asaas ? cancelarCobranca : async () => {
      await mudarRenovacao(false);
      aviso('Renovação cancelada. Nada mais será cobrado.');
    });
  };
  const renovacaoContrato = (ligar: boolean) => executar(async () => {
    await mudarRenovacao(ligar);
    aviso(ligar ? 'Depois do contrato, continua mês a mês.' : 'Combinado: no fim do contrato a assinatura para e nada mais é cobrado.');
  });
  const ligarRenovacao = () => executar(async () => { await mudarRenovacao(true); aviso('Renovação ligada de novo.'); });
  const sairDoContrato = () => {
    const quanto = custo > 0 ? `O custo para sair agora é ${reais(custo)} (parte do desconto que você já recebeu)${asaas ? ', cobrado na mesma forma de pagamento' : ''}.` : 'Sair agora não tem custo.';
    if (!window.confirm(`Sair do contrato? ${quanto} Nenhuma parcela nova será cobrada e você usa o app até o fim do mês já pago.`)) return;
    void executar(asaas ? cancelarCobranca : async () => {
      const r = await fazerSolicitacao('cancelamento', 'Saída do contrato pelo app.');
      aviso(`Pedido recebido. Protocolo ${r.protocolo}.${r.valor ? ` Custo de saída: ${reais(Number(r.valor))}.` : ''}`);
    });
  };
  const pedirReembolso = () => {
    if (!window.confirm('Desistir da assinatura e receber de volta tudo o que pagou? A cobrança para agora e o dinheiro volta pela mesma forma de pagamento.')) return;
    void executar(asaas ? desistirDaAssinatura : async () => {
      const r = await fazerSolicitacao('arrependimento', 'Desistência pelo app (CDC art. 49).');
      aviso(`Pedido recebido. Protocolo ${r.protocolo}. A renovação foi cancelada.`);
    });
  };

  const podeMexer = online && !ocupado;
  const cartaoAtrasado = aberta?.forma === 'cartao' && aberta.vencimento <= dataEmBrasilia(agora);
  const pertoDoVencimento = !!aberta && (aberta.vencimento <= dataEmBrasilia(agora + 7 * 86400000) || aberta.tipo === 'diferenca' || aberta.tipo === 'saida');
  const tituloAberta = !aberta ? '' : aberta.vencimento < dataEmBrasilia(agora) ? 'Pagamento atrasado' : aberta.vencimento <= dataEmBrasilia(agora + 7 * 86400000) ? 'Pagamento em aberto' : 'Próxima cobrança';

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

        {!loja && a?.erro_pagamento && (
          <div className="alerta ruim" data-testid="erroCobranca"><span className="ic">💳</span><div>
            <b>O pagamento não passou</b>{a.erro_pagamento}
            {a.contratacao?.forma === 'cartao' && <button className="btn sec pequeno" style={{ marginTop: 8 }} disabled={!podeMexer} onClick={() => { setEscolhendo(null); setTrocandoCartao(true); }}>Trocar o cartão</button>}
          </div></div>
        )}

        {!loja && aberta && (
          <div className="cartao" data-testid="cobrancaAberta">
            <h3>{tituloAberta}</h3>
            <p><b style={{ display: 'inline' }}>{reais(Number(aberta.valor))}</b> · {aberta.forma ? NOME_FORMA[aberta.forma] : 'cobrança'} · vence em {dataBr(aberta.vencimento)}
              {aberta.tipo === 'diferenca' ? ' (diferença do plano novo)' : aberta.tipo === 'saida' ? ' (custo de saída do contrato)' : aberta.tipo === 'avista' ? ' (contrato inteiro)' : ''}</p>
            {aberta.vencimento < dataEmBrasilia(agora) && (aberta.tipo === 'assinatura' || aberta.tipo === 'avista') && (
              <p className="mudo">Pague até {dataBr(pagarAte(aberta.vencimento))} para não parar. Depois disso, o app fica só para ver e baixar os dados até o pagamento entrar.</p>
            )}
            {aberta.forma === 'cartao'
              ? (cartaoAtrasado
                ? <div className="botoes">
                    <button className="btn" disabled={!podeMexer} onClick={pagarAgora}>Tentar de novo no cartão</button>
                    <button className="btn sec" disabled={!podeMexer} onClick={() => { setEscolhendo(null); setTrocandoCartao(true); }}>Trocar o cartão</button>
                  </div>
                : <p className="mudo">Cobrada sozinha no cartão nesse dia. Avisamos 7 dias antes.</p>)
              : (pertoDoVencimento
                ? <button className="btn largo" disabled={!podeMexer} onClick={pagarAgora} data-testid="pagarAgoraBotao">
                    {aberta.forma === 'pix' ? 'Pagar com Pix agora' : 'Ver o boleto para pagar'}
                  </button>
                : <p className="mudo">Avisamos 7 dias antes, por e-mail e aqui no app. O {aberta.forma === 'pix' ? 'código do Pix' : 'boleto'} aparece aqui para pagar.</p>)}
          </div>
        )}
        {!loja && pagar && <DadosPagamento p={pagar} />}
        {linksDevolucao.length > 0 && (
          <div className="alerta atencao" data-testid="devolucaoBoleto"><span className="ic">💸</span><div>
            <b>Falta um passo para devolver o boleto</b>Toque no botão e informe a conta (ou chave Pix) para receber o dinheiro de volta.
            {linksDevolucao.map((l, i) => <a key={l} className="btn sec pequeno" style={{ marginTop: 8 }} href={l} target="_blank" rel="noopener noreferrer">Informar a conta{linksDevolucao.length > 1 ? ` (${i + 1})` : ''}</a>)}
          </div></div>
        )}

        {!loja && noTeste && asaas && (
          <div className="cartao" data-testid="depoisDoTeste">
            <h3>Depois do teste grátis</h3>
            <p>{depoisDoTeste ? `Começa o plano ${depoisDoTeste}.` : 'Sua escolha está cadastrada.'}</p>
            <p className="mudo">Nada é cobrado antes de {a?.teste_ate ? dataPt(a.teste_ate) : 'o fim do teste'}. Avisamos 7 dias antes, por e-mail e aqui no app.</p>
            <button className="btn largo" disabled={!podeMexer} onClick={() => abrirEscolha()}>Mudar o plano ou a forma de pagamento</button>
            {a?.contratacao?.forma === 'cartao' && <button className="btn sec largo" style={{ marginTop: 8 }} disabled={!podeMexer} onClick={() => { setEscolhendo(null); setTrocandoCartao(true); }}>Trocar o cartão</button>}
            <button className="btn perigo largo" style={{ marginTop: 8 }} disabled={!podeMexer} onClick={cancelarTeste} data-testid="cancelarTeste">Cancelar a cobrança do fim do teste</button>
          </div>
        )}

        {!loja && ativa && asaas && (
          <div className="cartao" data-testid="formaPagamento">
            <h3>Forma de pagamento</h3>
            <p>{formaEmPalavras(a)}</p>
            {a?.proxima_cobranca && <p className="mudo">Próxima cobrança: {dataBr(a.proxima_cobranca)}{a.valor_mensal != null && a.contratacao?.tipo !== 'avista' ? `, ${reais(Number(a.valor_mensal))}` : ''}.</p>}
            <button className="btn largo" disabled={!podeMexer} onClick={() => abrirEscolha()}>Mudar o plano ou a forma de pagamento</button>
            {a?.contratacao?.forma === 'cartao' && <button className="btn sec largo" style={{ marginTop: 8 }} disabled={!podeMexer} onClick={() => { setEscolhendo(null); setTrocandoCartao(true); }}>Trocar o cartão</button>}
          </div>
        )}

        {ativa && contrato && (
          <div className="cartao" data-testid="cartaoContrato">
            <h3>Seu contrato de {a?.meses_contrato} meses</h3>
            <p className="mudo">Vai até {fimContrato}. O preço não muda até lá. Avisamos 7 dias antes de cada parcela e 30 dias antes do fim.</p>
            {a?.renovacao_automatica
              ? <><p className="mudo">Depois do fim, continua mês a mês{a?.valor_sem_contrato != null && !loja ? ` por ${reais(Number(a.valor_sem_contrato))}` : ''}, sem fidelidade.</p>
                <button className="btn sec largo" disabled={!podeMexer} onClick={() => renovacaoContrato(false)}>Parar no fim do contrato</button></>
              : <><p className="mudo">No fim do contrato, a assinatura para e nada mais é cobrado.</p>
                <button className="btn sec largo" disabled={!podeMexer} onClick={() => renovacaoContrato(true)}>Continuar mês a mês depois do contrato</button></>}
            <p className="mudo" style={{ marginTop: 12 }} data-testid="custoSaida">
              {custo > 0 ? <>Sair antes do fim custa hoje <b>{reais(custo)}</b>: parte do desconto que você já recebeu, menor quanto mais perto do fim.</> : <>Sair agora não tem custo.</>}
            </p>
            <button className="btn perigo largo" disabled={!podeMexer} onClick={sairDoContrato}>Sair do contrato</button>
          </div>
        )}

        {ativa && !contrato && (asaas || a?.renovacao_automatica || !loja) && (
          <div className="cartao" data-testid="cartaoRenovacao">
            <h3>Renovação automática</h3>
            {a?.renovacao_automatica
              ? <><p className="mudo">Sua assinatura renova sozinha todo mês. Avisamos 7 dias antes de cada cobrança.</p>
                {!asaas && !loja && <button className="btn largo" style={{ marginBottom: 8 }} disabled={!podeMexer} onClick={() => abrirEscolha()}>Cadastrar a forma de pagamento</button>}
                <button className="btn perigo largo" disabled={!podeMexer} onClick={cancelarRenovacao} data-testid="cancelarRenovacao">Cancelar a renovação</button></>
              : <><p className="mudo">A renovação está desligada: nada mais será cobrado.</p>
                {!loja && (a?.forma_pagamento
                  ? <button className="btn sec largo" disabled={!podeMexer} onClick={() => abrirEscolha()}>Voltar a assinar</button>
                  : <button className="btn sec largo" disabled={!podeMexer} onClick={ligarRenovacao}>Ligar a renovação de novo</button>)}</>}
          </div>
        )}

        {desistir && (
          <div className="cartao" data-testid="cartaoDesistir">
            <h3>Desistir em 7 dias</h3>
            <p className="mudo">Você assinou há menos de 7 dias: pode desistir e receber de volta tudo o que pagou (Código de Defesa do Consumidor, art. 49).</p>
            <button className="btn perigo largo" disabled={!podeMexer} onClick={pedirReembolso}>Desistir e pedir reembolso</button>
          </div>
        )}

        {!loja && trocandoCartao && <TrocarCartao aoConcluir={depois} />}
        {!loja && escolhendo && a && (
          <>
            <h2>Escolha o plano</h2>
            <EscolherPlano a={a} inicial={escolhaInicial(a, escolhendo.pedida)} usarJaInicial={escolhendo.usarJa} aoConcluir={depois}
              key={JSON.stringify(escolhendo)} botao={noTeste ? 'Salvar a escolha para depois do teste' : undefined} />
            <button className="btn sec largo" onClick={() => setEscolhendo(null)}>Fechar sem mudar</button>
          </>
        )}

        {loja ? (
          <p className="mudo" data-testid="assinaturaLoja">A assinatura é da sua conta BoiForteApp e vale em todos os aparelhos em que você entrar com ela.</p>
        ) : (
          <>
          {semCobranca && !escolhendo && nuvemConfigurada() && (
            <button className="btn largo" style={{ margin: '8px 0 16px' }} disabled={!podeMexer || !a?.situacao} onClick={() => abrirEscolha()} data-testid="escolherPlanoBotao">
              {a?.situacao === 'teste' && noTeste ? 'Escolher o plano e a forma de pagamento' : 'Escolher o plano e pagar'}
            </button>
          )}
          <h2>Planos</h2>
          {PLANOS.map((p) => (
            <div key={p.id} className={`cartao plano${a?.situacao === 'ativa' && a.plano === p.id ? ' atual' : ''}`} data-testid={`plano-${p.id}`}>
              <h3>{p.nome}</h3>
              <p className="mudo">{p.inclui}</p>
              <ul className="prazos">
                {PRAZOS.map((z) => (
                  <li key={z.id}>
                    <a href={`#/assinatura?plano=${p.id}&prazo=${z.id}`} onClick={(e) => { e.preventDefault(); if (nuvemConfigurada() && a?.situacao) abrirEscolha({ plano: p.id, prazo: z.id }); }}>
                      <span>{z.meses ? `Contrato de ${z.nome}` : 'Mês a mês, sem fidelidade'}</span>
                      <b>{reais(p.precos[z.id])}<small>/mês</small></b>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="mudo">Pix Automático e boleto: 5% de desconto. Boleto nos contratos: o contrato inteiro num boleto só. Pessoa a mais na equipe: {reais(PRECO_PESSOA_A_MAIS)} por mês cada, até 50 pessoas.</p>
          <div className="dica">
            <b>30 dias grátis: nada é cobrado no teste.</b> A forma de pagamento fica cadastrada no começo e avisamos 7 dias antes do fim.
            Se assinar, desiste em até 7 dias depois da primeira cobrança e recebe tudo de volta. No mês a mês, cancela quando quiser, sem multa.
            No contrato, o preço não muda até o fim, e sair antes custa no máximo {reais(custoSaidaMaximo(12))} (12 meses)
            ou {reais(custoSaidaMaximo(24))} (24 meses). Avisamos 7 dias antes de cada cobrança.
          </div>
          {a?.situacao === 'ativa' && <p className="mudo">Seu plano: {nomePlano(a.plano)}{contrato ? `, contrato de ${a.meses_contrato} meses` : ', mês a mês'}.</p>}
          {cobrancas && cobrancas.length > 0 && <ListaCobrancas lista={cobrancas} agora={agora} />}
          </>
        )}
        <LinksDocs ids={['termos-de-servico', 'reembolso']} />
        <Link to="/privacidade" className="btn sec largo" style={{ marginTop: 8 }}>Meus dados e privacidade</Link>
      </main>
    </>
  );
}

function ListaCobrancas({ lista, agora }: { lista: CobrancaFeita[]; agora: number }) {
  const link = (c: CobrancaFeita) => [c.link, c.link_boleto].find((u) => !!u && /^https:\/\//.test(u)) ?? null;
  return (
    <div className="cartao" data-testid="listaCobrancas">
      <h3>Suas cobranças</h3>
      <ul className="lista-cobrancas">
        {lista.map((c) => {
          const s = situacaoDaCobranca(c, agora);
          const u = link(c);
          return (
            <li key={c.id}>
              <span>
                <b style={{ display: 'inline' }}>{reais(Number(c.valor))}</b> · {dataBr(c.vencimento)}
                <small className="mudo" style={{ display: 'block' }}>
                  {c.forma ? NOME_FORMA[c.forma] : ''}{c.tipo === 'diferenca' ? ' · diferença do plano' : c.tipo === 'saida' ? ' · saída do contrato' : c.tipo === 'avista' ? ' · contrato inteiro' : ''}
                  {u && <> · <a href={u} target="_blank" rel="noopener noreferrer">{s.nivel === 'bom' ? 'recibo' : 'fatura'}</a></>}
                </small>
              </span>
              <span className={`sit ${s.nivel}`}>{s.texto}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
