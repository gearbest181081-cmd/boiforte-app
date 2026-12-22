// Escolher o plano e a forma de pagamento (cartão, Pix Automático ou boleto), digitar os dados e confirmar.
// Usado no começo do teste grátis (PortaPagamento) e em Menu › Minha assinatura.
// Os dados do cartão vão direto para a função "pagamento", que os troca por um "token" da Asaas: o número do cartão
// não fica guardado no celular nem no nosso banco. Estes campos não têm microfone (dado de pagamento não vai para o
// reconhecimento de voz do celular).
// Nunca aparece dentro do app da Play Store / App Store (regra das lojas): quem chama confere emAppDeLoja().
import { useId, useMemo, useState, type ReactNode } from 'react';
import {
  mascaraCartao, mascaraCelular, mascaraCep, mascaraDocumento, mascaraValidade, nomeDaEscolha, PLANOS, previaDaEscolha, reais,
} from '../assinatura';
import {
  assinarPlano, trocarCartao, type AssinaturaServidor, type DadosCartaoPagamento, type DadosParaPagar, type DadosPessoaPagamento,
  type RespostaPagamento,
} from '../nuvem/cliente';
import {
  bandeiraDoCartao, cartaoValido, cepLimpo, cvvValido, dataBr, dataEmBrasilia, documentoLimpo, ehAvista, MAX_EXTRAS, MESES, nomeLimpo,
  numeroLimpo, orcamento, PRECO_PESSOA, telefoneLimpo, validadeCartao, valorMes, type Escolha, type FormaId, type PlanoId, type PrazoId,
} from '../../supabase/functions/_shared/cobranca';
import { Opcoes, useAviso } from './ui';
import { mensagemDeErro } from '../erros';

// ---------- campos ----------
function Campo({ rotulo, valor, aoMudar, dica, ...resto }: {
  rotulo: string; valor: string; aoMudar: (v: string) => void; dica?: ReactNode;
  nome: string; autoComplete: string; inputMode?: 'text' | 'numeric' | 'tel'; maxLength?: number; placeholder?: string; testid?: string;
}) {
  const id = useId();
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <input id={id} name={resto.nome} value={valor} onChange={(e) => aoMudar(e.target.value)} autoComplete={resto.autoComplete}
        inputMode={resto.inputMode} maxLength={resto.maxLength} placeholder={resto.placeholder} data-testid={resto.testid}
        autoCorrect="off" spellCheck={false} autoCapitalize={resto.inputMode && resto.inputMode !== 'text' ? 'off' : 'words'} />
      {dica && <small>{dica}</small>}
    </div>
  );
}

export interface DadosDigitados { nome: string; documento: string; celular: string; cep: string; numero: string }
export interface CartaoDigitado { numero: string; validade: string; cvv: string; nome: string }
const DADOS_VAZIOS: DadosDigitados = { nome: '', documento: '', celular: '', cep: '', numero: '' };
const CARTAO_VAZIO: CartaoDigitado = { numero: '', validade: '', cvv: '', nome: '' };

/** Confere os dados de quem paga (mesma conferência da função). Devolve o erro em palavras ou os dados limpos. */
export function conferirDados(d: DadosDigitados, comEndereco: boolean): { erro: string } | { ok: DadosPessoaPagamento } {
  const nome = nomeLimpo(d.nome);
  if (!nome || !nome.includes(' ')) return { erro: 'Escreva o nome completo de quem paga.' };
  const documento = documentoLimpo(d.documento);
  if (!documento) return { erro: 'Confira o CPF ou CNPJ: os números não batem.' };
  const celular = telefoneLimpo(d.celular);
  if (!celular) return { erro: 'Confira o celular com DDD (ex.: 63 98448-4457).' };
  const cep = d.cep.trim() ? cepLimpo(d.cep) : null;
  if (d.cep.trim() && !cep) return { erro: 'Confira o CEP (8 números).' };
  const numero = d.numero.trim() ? numeroLimpo(d.numero) : null;
  if (d.numero.trim() && !numero) return { erro: 'Confira o número do endereço (ou escreva S/N).' };
  if (comEndereco && (!cep || !numero)) return { erro: 'Para o cartão, preencha o CEP e o número do endereço do dono do cartão.' };
  return { ok: { nome, documento, celular, ...(cep ? { cep } : {}), ...(numero ? { numero } : {}) } };
}
export function conferirCartao(c: CartaoDigitado, hoje: string): { erro: string } | { ok: DadosCartaoPagamento } {
  if (!cartaoValido(c.numero)) return { erro: 'Confira o número do cartão.' };
  if (!validadeCartao(c.validade, hoje)) return { erro: 'Confira a validade do cartão (mês/ano). Cartão vencido não passa.' };
  if (!cvvValido(c.cvv)) return { erro: 'Confira o código de segurança (3 ou 4 números atrás do cartão).' };
  const nome = nomeLimpo(c.nome);
  if (!nome) return { erro: 'Escreva o nome como está impresso no cartão.' };
  return { ok: { numero: c.numero.replace(/\D+/g, ''), validade: c.validade.trim(), cvv: c.cvv.trim(), nome } };
}

function CamposDados({ d, mudar, comEndereco }: { d: DadosDigitados; mudar: (d: DadosDigitados) => void; comEndereco: boolean }) {
  const m = (k: keyof DadosDigitados, f?: (v: string) => string) => (v: string) => mudar({ ...d, [k]: f ? f(v) : v });
  return (
    <div data-testid="dadosPagador">
      <Campo rotulo={comEndereco ? 'Nome completo do dono do cartão' : 'Nome completo de quem paga'} nome="nome" autoComplete="name" valor={d.nome} aoMudar={m('nome')} maxLength={100} testid="pagNome" />
      <Campo rotulo="CPF ou CNPJ" nome="documento" autoComplete="off" valor={d.documento} aoMudar={m('documento', mascaraDocumento)} maxLength={18}
        placeholder="000.000.000-00" dica="Sai na nota fiscal e no recibo." testid="pagDocumento" />
      <Campo rotulo="Celular com DDD" nome="celular" autoComplete="tel-national" inputMode="tel" valor={d.celular} aoMudar={m('celular', mascaraCelular)} maxLength={15}
        placeholder="(63) 98448-4457" testid="pagCelular" />
      {comEndereco && (
        <div className="grade">
          <Campo rotulo="CEP" nome="cep" autoComplete="postal-code" inputMode="numeric" valor={d.cep} aoMudar={m('cep', mascaraCep)} maxLength={9} placeholder="77000-000" testid="pagCep" />
          <Campo rotulo="Número da casa" nome="numero" autoComplete="off" valor={d.numero} aoMudar={m('numero')} maxLength={10} placeholder="123 ou S/N" testid="pagNumero" />
        </div>
      )}
    </div>
  );
}

function CamposCartao({ c, mudar }: { c: CartaoDigitado; mudar: (c: CartaoDigitado) => void }) {
  const bandeira = c.numero.replace(/\D/g, '').length >= 4 ? bandeiraDoCartao(c.numero) : '';
  return (
    <div data-testid="dadosCartao">
      <Campo rotulo="Número do cartão" nome="cc-number" autoComplete="cc-number" inputMode="numeric" valor={c.numero} maxLength={23}
        aoMudar={(v) => mudar({ ...c, numero: mascaraCartao(v) })} placeholder="0000 0000 0000 0000" dica={bandeira && bandeira !== 'Cartão' ? bandeira : undefined} testid="cartaoNumero" />
      <div className="grade">
        <Campo rotulo="Validade" nome="cc-exp" autoComplete="cc-exp" inputMode="numeric" valor={c.validade} maxLength={7}
          aoMudar={(v) => mudar({ ...c, validade: mascaraValidade(v) })} placeholder="MM/AA" testid="cartaoValidade" />
        <Campo rotulo="Código de segurança" nome="cc-csc" autoComplete="cc-csc" inputMode="numeric" valor={c.cvv} maxLength={4}
          aoMudar={(v) => mudar({ ...c, cvv: v.replace(/\D+/g, '').slice(0, 4) })} placeholder="3 números atrás" testid="cartaoCvv" />
      </div>
      <Campo rotulo="Nome impresso no cartão" nome="cc-name" autoComplete="cc-name" valor={c.nome} aoMudar={(v) => mudar({ ...c, nome: v.toUpperCase() })} maxLength={100} testid="cartaoNome" />
      <p className="mudo pequeno-texto">🔒 O cartão vai com cadeado (conexão protegida) para a Asaas, empresa de pagamentos autorizada pelo Banco Central. O BoiForteApp não guarda o número do cartão.</p>
    </div>
  );
}

// ---------- escolher e confirmar ----------
const DICA_FORMA: Record<FormaId, string> = {
  cartao: 'Cobrado todo mês no cartão de crédito, sozinho. O limite só é usado no dia de cada cobrança.',
  pix: 'No primeiro Pix, o seu banco pergunta se quer deixar automático. Autorizando, o Pix sai sozinho em cada vencimento, sem precisar lembrar.',
  boleto: 'Um boleto por mês. Ele chega no seu e-mail e fica aqui no app para copiar o código.',
};

export function EscolherPlano({ a, inicial, usarJaInicial = false, botao, aoConcluir, testid = 'escolherPlano' }: {
  a: AssinaturaServidor | null;
  inicial: Escolha;
  /** No teste grátis: começar o plano já (cobra hoje) em vez de no fim do teste. */
  usarJaInicial?: boolean;
  /** Texto do botão quando a escolha começa no fim do teste (o resto o próprio componente escreve). */
  botao?: string;
  aoConcluir: (r: RespostaPagamento) => void;
  testid?: string;
}) {
  const aviso = useAviso();
  const [plano, setPlano] = useState<PlanoId>(inicial.plano);
  const [prazo, setPrazo] = useState<PrazoId>(inicial.prazo);
  const [forma, setForma] = useState<FormaId>(inicial.forma);
  const [extras, setExtras] = useState(inicial.extras);
  const [usarJa, setUsarJa] = useState(usarJaInicial);
  const [dados, setDados] = useState<DadosDigitados>(DADOS_VAZIOS);
  const [cartao, setCartao] = useState<CartaoDigitado>(CARTAO_VAZIO);
  const [outroCartao, setOutroCartao] = useState(false);
  const [mudarDados, setMudarDados] = useState(false);
  const [concordo, setConcordo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const escolha: Escolha = { plano, prazo, forma, extras };
  const agora = Date.now();
  const hoje = dataEmBrasilia(agora);
  const noTeste = a?.situacao === 'teste' && !!a.teste_ate && Date.parse(a.teste_ate) > agora;
  const cartaoNovo = forma === 'cartao' && (!a?.cartao_final || outroCartao);
  const previa = useMemo(() => previaDaEscolha(a, escolha, agora, noTeste && usarJa, cartaoNovo && !!a?.cartao_final),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [a, plano, prazo, forma, extras, usarJa, cartaoNovo, noTeste]);
  // Dados de quem paga: no primeiro cadastro, ao trocar o cartão (o dono do cartão) ou quando a pessoa quer mudar.
  const pedeDados = !a?.tem_cadastro || cartaoNovo || mudarDados;
  const o = orcamento(escolha);
  const avista = ehAvista(prazo, forma);
  const precoPlano = (p: PlanoId) => valorMes(p, prazo, extras, forma);
  const precoPrazo = (z: PrazoId) => valorMes(plano, z, extras, forma);
  const mudou = (f: () => void) => { f(); setConcordo(false); setErro(''); };

  const textoBotao = (() => {
    if (previa.acao === 'nada') return 'Trocar o cartão';
    if (previa.acao === 'mudar_valor') return 'Mudar o plano';
    if (previa.hoje > 0) return forma === 'cartao' ? `Pagar ${reais(previa.hoje)} no cartão` : forma === 'pix' ? `Gerar o Pix de ${reais(previa.hoje)}` : `Gerar o boleto de ${reais(previa.hoje)}`;
    if (previa.acao === 'diferenca') return `Mudar para o ${plano === 'pro' ? 'Pro' : 'Básico'}`;
    return botao ?? 'Salvar a escolha';
  })();

  const enviar = async () => {
    setErro('');
    if (!previa.pode) { setErro(previa.motivo ?? 'Esta escolha não pode agora.'); return; }
    let d: DadosPessoaPagamento | undefined;
    if (pedeDados) {
      const r = conferirDados(dados, cartaoNovo);
      if ('erro' in r) { setErro(r.erro); return; }
      d = r.ok;
    }
    let c: DadosCartaoPagamento | undefined;
    if (cartaoNovo) {
      const r = conferirCartao(cartao, hoje);
      if ('erro' in r) { setErro(r.erro); return; }
      c = r.ok;
    }
    if (!concordo) { setErro('Marque a caixa dizendo que leu o resumo e autoriza a cobrança.'); return; }
    setOcupado(true);
    try {
      const r = previa.acao === 'nada' && c
        ? await trocarCartao(c, d)
        : await assinarPlano(escolha, { usarJa: noTeste && usarJa, ...(d ? { dados: d } : {}), ...(c ? { cartao: c } : {}) });
      setCartao(CARTAO_VAZIO); // o número do cartão não fica nem na tela
      aviso(r.mensagem);
      aoConcluir(r);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally { setOcupado(false); }
  };

  return (
    <div className="cartao escolher-plano" data-testid={testid}>
      <h3>Plano</h3>
      <Opcoes valor={plano} aoMudar={(v) => mudou(() => setPlano(v))} opcoes={PLANOS.map((p) => ({
        valor: p.id, rotulo: p.nome, dica: `${reais(precoPlano(p.id))} por mês · ${p.id === 'pro' ? 'com IA' : 'sem IA'}`,
      }))} />
      <p className="mudo pequeno-texto">{PLANOS.find((p) => p.id === plano)?.inclui}</p>

      <h3>Prazo</h3>
      <Opcoes tres valor={prazo} aoMudar={(v) => mudou(() => setPrazo(v))} opcoes={[
        { valor: 'm24', rotulo: '24 meses', dica: `${reais(precoPrazo('m24'))}/mês` },
        { valor: 'm12', rotulo: '12 meses', dica: `${reais(precoPrazo('m12'))}/mês` },
        { valor: 'mensal', rotulo: 'Mês a mês', dica: `${reais(precoPrazo('mensal'))}/mês` },
      ]} />
      <p className="mudo pequeno-texto">{MESES[prazo]
        ? `Contrato de ${MESES[prazo]} meses: preço menor e fixo até o fim. Sair antes custa só uma parte do desconto recebido.`
        : 'Sem fidelidade: cancela quando quiser, sem multa.'}</p>

      <h3>Forma de pagamento</h3>
      <Opcoes tres valor={forma} aoMudar={(v) => mudou(() => setForma(v))} opcoes={[
        { valor: 'cartao', rotulo: 'Cartão', dica: 'de crédito' },
        { valor: 'pix', rotulo: 'Pix', dica: '5% de desconto' },
        { valor: 'boleto', rotulo: 'Boleto', dica: '5% de desconto' },
      ]} />
      <p className="mudo pequeno-texto" data-testid="dicaForma">{avista
        ? `O contrato inteiro num boleto só: ${reais(o.valorCobranca)} pelos ${MESES[prazo]} meses (${reais(o.valorMes)} por mês, já com 5% de desconto).`
        : DICA_FORMA[forma]}</p>

      <div className="campo">
        <span>Pessoas a mais na equipe</span>
        <div className="contador" role="group" aria-label="Pessoas a mais na equipe">
          <button type="button" className="btn sec pequeno" aria-label="Menos uma pessoa" disabled={extras <= 0} onClick={() => mudou(() => setExtras(Math.max(0, extras - 1)))}>−</button>
          <b data-testid="extras">{extras}</b>
          <button type="button" className="btn sec pequeno" aria-label="Mais uma pessoa" disabled={extras >= MAX_EXTRAS} onClick={() => mudou(() => setExtras(Math.min(MAX_EXTRAS, extras + 1)))}>+</button>
        </div>
        <small>O plano já inclui 2 pessoas (você + 1). Cada pessoa a mais: {reais(PRECO_PESSOA)} por mês.</small>
      </div>

      {noTeste && (
        <>
          <h3>Quando começar</h3>
          <Opcoes valor={usarJa ? 'ja' : 'fim'} aoMudar={(v) => mudou(() => setUsarJa(v === 'ja'))} opcoes={[
            { valor: 'fim', rotulo: 'No fim do teste', dica: `em ${dataBr(dataEmBrasilia(a!.teste_ate!))}, sem cobrança antes` },
            { valor: 'ja', rotulo: 'Agora', dica: plano === 'pro' ? 'a IA libera quando o pagamento entrar' : 'o teste grátis acaba hoje' },
          ]} />
        </>
      )}

      {forma === 'cartao' && (
        <>
          <h3>Cartão de crédito</h3>
          {a?.cartao_final && !outroCartao
            ? <p data-testid="cartaoAtual">Cartão {a.cartao_bandeira && a.cartao_bandeira !== 'Cartão' ? `${a.cartao_bandeira} ` : ''}final <b style={{ display: 'inline' }}>{a.cartao_final}</b>.{' '}
              <button type="button" className="btn-link" onClick={() => mudou(() => setOutroCartao(true))}>Usar outro cartão</button></p>
            : <CamposCartao c={cartao} mudar={(c) => { setCartao(c); setErro(''); }} />}
        </>
      )}

      {pedeDados
        ? <><h3>{cartaoNovo ? 'Dono do cartão' : 'Quem paga'}</h3><CamposDados d={dados} mudar={(d) => { setDados(d); setErro(''); }} comEndereco={cartaoNovo} /></>
        : <p className="mudo pequeno-texto">Usando os dados de quem paga já cadastrados.{' '}
          <button type="button" className="btn-link" onClick={() => setMudarDados(true)}>Mudar os dados</button></p>}

      <div className="resumo-pagamento" data-testid="resumoPagamento">
        <b>{nomeDaEscolha(escolha)}</b>
        {previa.motivo
          ? <p className="motivo" data-testid="motivoEscolha">{previa.motivo}</p>
          : <ul>{previa.linhas.map((l) => <li key={l}>{l}</li>)}</ul>}
      </div>

      {previa.pode && (
        <label className="marcar aceite-caixa" data-testid="caixaAutorizo">
          <input type="checkbox" checked={concordo} onChange={(e) => { setConcordo(e.target.checked); setErro(''); }} />
          <span>{previa.acao === 'nada'
            ? 'Autorizo as próximas cobranças neste cartão.'
            : <>Li o resumo e <b style={{ display: 'inline' }}>autorizo as cobranças</b> como estão nele{avista ? '' : ', com renovação automática'}. Posso cancelar quando quiser em Minha assinatura e desistir em até 7 dias depois da primeira cobrança, com o dinheiro de volta.</>}</span>
        </label>
      )}
      {erro && <div className="alerta ruim" role="alert" data-testid="erroPagamento"><span className="ic">⚠️</span><div>{erro}</div></div>}
      <button className="btn largo" disabled={ocupado || !previa.pode} onClick={enviar} data-testid="confirmarPagamento">
        {ocupado ? 'Enviando…' : textoBotao}
      </button>
    </div>
  );
}

// ---------- pagar agora (Pix e boleto) ----------
async function copiar(texto: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(texto); return true; } catch { /* sem permissão: usa o jeito antigo */ }
  try {
    const t = document.createElement('textarea');
    t.value = texto; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  } catch { return false; }
}

/** Pix copia e cola (com o QR Code) ou linha do boleto, para pagar pelo app do banco. */
export function DadosPagamento({ p }: { p: DadosParaPagar }) {
  const aviso = useAviso();
  const copiarCodigo = async (texto: string, oQue: string) => aviso(await copiar(texto) ? `${oQue} copiado. Cole no app do seu banco.` : 'Não deu para copiar. Toque e segure o código para copiar.', false);
  const imagem = p.pix?.imagem && /^[A-Za-z0-9+/=]+$/.test(p.pix.imagem) ? `data:image/png;base64,${p.pix.imagem}` : null;
  const link = (u: string | null) => (u && /^https:\/\//.test(u) ? u : null);
  return (
    <div className="cartao pagar-agora" data-testid="pagarAgora">
      <h3>{p.forma === 'pix' ? 'Pague com Pix' : p.forma === 'boleto' ? 'Pague o boleto' : 'Pagamento'}</h3>
      <p><b style={{ display: 'inline' }}>{reais(Number(p.valor))}</b>{p.vencimento ? ` · vence em ${dataBr(p.vencimento)}` : ''}</p>
      {p.forma === 'pix' && p.pix?.copia_e_cola && (
        <>
          {imagem && <img className="qr-pix" src={imagem} alt="QR Code do Pix" width={220} height={220} />}
          <label className="campo"><span>Pix copia e cola</span>
            <textarea readOnly rows={3} value={p.pix.copia_e_cola} onFocus={(e) => e.currentTarget.select()} data-testid="pixCopiaCola" /></label>
          <button className="btn largo" onClick={() => copiarCodigo(p.pix!.copia_e_cola!, 'Código do Pix')}>Copiar o código do Pix</button>
          <p className="mudo pequeno-texto">Abra o app do seu banco, escolha Pix copia e cola (ou ler QR Code) e pague. O banco vai perguntar se quer deixar o Pix automático para os próximos meses.</p>
        </>
      )}
      {p.forma === 'boleto' && p.linha && (
        <>
          <label className="campo"><span>Código de barras (linha digitável)</span>
            <textarea readOnly rows={2} value={p.linha} onFocus={(e) => e.currentTarget.select()} data-testid="linhaBoleto" /></label>
          <button className="btn largo" onClick={() => copiarCodigo(p.linha!, 'Código do boleto')}>Copiar o código do boleto</button>
        </>
      )}
      <div className="botoes" style={{ marginTop: 10 }}>
        {link(p.link_boleto) && <a className="btn sec" href={link(p.link_boleto)!} target="_blank" rel="noopener noreferrer">Abrir o boleto (PDF)</a>}
        {link(p.link) && <a className="btn sec" href={link(p.link)!} target="_blank" rel="noopener noreferrer">Ver a fatura</a>}
      </div>
      <p className="mudo pequeno-texto">Depois de pagar, a confirmação chega sozinha{p.forma === 'boleto' ? ' (boleto: até 3 dias úteis)' : ' em poucos minutos'}.</p>
    </div>
  );
}

/** Trocar só o cartão das próximas cobranças (e tentar de novo a que não passou). */
export function TrocarCartao({ aoConcluir }: { aoConcluir: (r: RespostaPagamento) => void }) {
  const aviso = useAviso();
  const [dados, setDados] = useState<DadosDigitados>(DADOS_VAZIOS);
  const [cartao, setCartao] = useState<CartaoDigitado>(CARTAO_VAZIO);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const enviar = async () => {
    setErro('');
    const c = conferirCartao(cartao, dataEmBrasilia(Date.now()));
    if ('erro' in c) { setErro(c.erro); return; }
    const d = conferirDados(dados, true);
    if ('erro' in d) { setErro(d.erro); return; }
    setOcupado(true);
    try {
      const r = await trocarCartao(c.ok, d.ok);
      setCartao(CARTAO_VAZIO);
      aviso(r.mensagem);
      aoConcluir(r);
    } catch (e) { setErro(mensagemDeErro(e)); } finally { setOcupado(false); }
  };
  return (
    <div className="cartao" data-testid="trocarCartao">
      <h3>Cartão novo</h3>
      <CamposCartao c={cartao} mudar={(c) => { setCartao(c); setErro(''); }} />
      <h3>Dono do cartão</h3>
      <CamposDados d={dados} mudar={(d) => { setDados(d); setErro(''); }} comEndereco />
      {erro && <div className="alerta ruim" role="alert" data-testid="erroPagamento"><span className="ic">⚠️</span><div>{erro}</div></div>}
      <button className="btn largo" disabled={ocupado} onClick={enviar} data-testid="confirmarCartao">{ocupado ? 'Enviando…' : 'Salvar o cartão novo'}</button>
    </div>
  );
}
