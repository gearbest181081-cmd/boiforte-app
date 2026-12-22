// Núcleo da função "pagamento" (cobrança da assinatura pela Asaas), sem nada do Deno: a index.ts liga as peças e os
// testes (src/nuvem/pagamento.test.ts) rodam tudo com uma Asaas de mentira e o banco de teste.
//
// Regras de segurança:
//   * Quem libera é o banco, pelo que a Asaas confirmou: a função sempre busca a cobrança na Asaas antes de gravar
//     (o aviso da Asaas pode chegar repetido, fora de ordem, ou ser falso).
//   * O número do cartão só passa por aqui a caminho da Asaas (que devolve um "token"): não é gravado nem vai para o log.
//   * Limite de tentativas de cartão por pessoa e no sistema todo (freia quem quer testar cartão roubado).
import { billingType, cartaoValido, cepLimpo, cvvValido, dataBr, descricaoCobranca, documentoLimpo, escolhaValida, formaDaAsaas, MESES, NOME_FORMA, NOME_PLANO, NOME_PRAZO, nomeLimpo, numeroLimpo, orcamento, PAGA, somarDias, telefoneLimpo, validadeCartao, VALOR_MINIMO, decidir, type ContratacaoAtual, type Escolha, type EstadoAssinatura, type FormaId, type PlanoId, type PrazoId } from './cobranca.ts';

export const ASAAS_PRODUCAO = 'https://api.asaas.com/v3';
export const ASAAS_SANDBOX = 'https://api-sandbox.asaas.com/v3';
const ZERO = '00000000-0000-0000-0000-000000000000';

/** Erro que vira resposta para o app (status 400 + mensagem em português). */
export class ErroPedido extends Error {
  status: number;
  constructor(msg: string, status = 400) { super(msg); this.status = status; }
}
export class ErroAsaas extends Error {
  status: number;
  codigo?: string;
  constructor(msg: string, status: number, codigo?: string) { super(msg); this.status = status; this.codigo = codigo; }
}

// deno-lint-ignore no-explicit-any
type Json = any;
export type Buscar = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/** Erro da Asaas em palavras. As descrições da Asaas já vêm em português e servem para a pessoa (ex.: cartão recusado). */
export function motivoAsaas(j: Json, status: number): string {
  const e = Array.isArray(j?.errors) ? j.errors[0] : null;
  if (status === 401) return 'A cobrança está fora do ar agora (chave da Asaas recusada). Tente mais tarde.';
  if (status === 403) return 'A Asaas recusou o pedido (conta sem permissão para isso).';
  if (status === 404) return 'A Asaas não encontrou esta cobrança.';
  if (status === 429) return 'A Asaas pediu para esperar um pouco. Tente de novo em alguns minutos.';
  if (status >= 500) return 'A Asaas está fora do ar agora. Tente de novo em alguns minutos.';
  const d = typeof e?.description === 'string' ? e.description.replace(/\s+/g, ' ').trim().slice(0, 220) : '';
  return d || 'A Asaas recusou o pedido.';
}

export function clienteAsaas(cfg: { chave: string; base: string; agente: string; buscar: Buscar; espera?: number }) {
  async function chamar<T = Json>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), cfg.espera ?? 60_000);
    try {
      const r = await cfg.buscar(cfg.base + caminho, {
        method: metodo,
        headers: { access_token: cfg.chave, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': cfg.agente },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        signal: ctl.signal,
      });
      const texto = await r.text();
      let j: Json = null;
      try { j = texto ? JSON.parse(texto) : null; } catch { j = null; }
      if (!r.ok) throw new ErroAsaas(motivoAsaas(j, r.status), r.status, Array.isArray(j?.errors) ? j.errors[0]?.code : undefined);
      return j as T;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw new ErroAsaas('A Asaas demorou para responder. Confira em Minha assinatura antes de tentar de novo.', 504, 'demorou');
      throw e;
    } finally { clearTimeout(t); }
  }
  const id = (x: string) => encodeURIComponent(x);
  return {
    criarCliente: (d: Json) => chamar('POST', '/customers', d),
    atualizarCliente: (c: string, d: Json) => chamar('PUT', `/customers/${id(c)}`, d),
    buscarCliente: (c: string) => chamar('GET', `/customers/${id(c)}`),
    tokenizar: (d: Json) => chamar('POST', '/creditCard/tokenizeCreditCard', d),
    criarAssinatura: (d: Json) => chamar('POST', '/subscriptions', d),
    buscarAssinatura: (s: string) => chamar('GET', `/subscriptions/${id(s)}`),
    atualizarAssinatura: (s: string, d: Json) => chamar('PUT', `/subscriptions/${id(s)}`, d),
    removerAssinatura: (s: string) => chamar('DELETE', `/subscriptions/${id(s)}`),
    trocarCartaoAssinatura: (s: string, d: Json) => chamar('POST', `/subscriptions/${id(s)}/updateCreditCard`, d),
    cobrancasDaAssinatura: (s: string) => chamar('GET', `/subscriptions/${id(s)}/payments?limit=100`),
    criarCobranca: (d: Json) => chamar('POST', '/payments', d),
    buscarCobranca: (p: string) => chamar('GET', `/payments/${id(p)}`),
    removerCobranca: (p: string) => chamar('DELETE', `/payments/${id(p)}`),
    pagarComCartao: (p: string, d: Json) => chamar('POST', `/payments/${id(p)}/payWithCreditCard`, d),
    estornar: (p: string, d: Json) => chamar('POST', `/payments/${id(p)}/refund`, d),
    estornarBoleto: (p: string) => chamar('POST', `/payments/${id(p)}/bankSlip/refund`, {}),
    pixQrCode: (p: string) => chamar('GET', `/payments/${id(p)}/pixQrCode`),
    linhaDigitavel: (p: string) => chamar('GET', `/payments/${id(p)}/identificationField`),
    buscarAutorizacaoPix: (a: string) => chamar('GET', `/pix/automatic/authorizations/${id(a)}`),
  };
}
export type ClienteAsaas = ReturnType<typeof clienteAsaas>;

export interface Dependencias {
  asaas: ClienteAsaas;
  /** Função do banco chamada com a chave de serviço; erro vira exceção com a mensagem. */
  rpc: (nome: string, args: Record<string, unknown>) => Promise<Json>;
  /** IP de quem pediu (a Asaas usa na análise de fraude do cartão). */
  ip?: string | null;
  /** Manda e-mail (Resend). Sem isso, os avisos ficam só no app (e nos avisos da própria Asaas, se ligados). */
  avisar?: (para: string, assunto: string, texto: string) => Promise<void>;
  /** A Asaas também manda e-mail e SMS das cobranças para o cliente (a Asaas cobra por cobrança paga).
   *  Vale para os clientes cadastrados daqui em diante. Ver CONFIGURAR.md, seção da Asaas. */
  avisosDaAsaas?: boolean;
  /** Endereço do app para os e-mails. */
  enderecoApp?: string;
  log?: (...x: unknown[]) => void;
}

// ---------------------------------------------------------------- traduções
/** Cobrança da Asaas -> o que o banco grava (pagamento_cobranca). */
export function traduzirCobranca(p: Json, evento?: string) {
  const data = (x: unknown) => (typeof x === 'string' && x ? x : null);
  return {
    id: String(p.id), assinatura: data(p.subscription), cliente: data(p.customer), valor: Number(p.value ?? 0),
    valor_liquido: p.netValue == null ? null : Number(p.netValue), forma: formaDaAsaas(p.billingType), vencimento: String(p.dueDate),
    situacao: String(p.status ?? 'PENDING').toUpperCase().replace(/[^A-Z_]/g, '').slice(0, 40) || 'PENDING', removida: !!p.deleted,
    pago_em: data(p.confirmedDate) ?? data(p.paymentDate) ?? data(p.clientPaymentDate),
    link: typeof p.invoiceUrl === 'string' && p.invoiceUrl.startsWith('https://') ? p.invoiceUrl.slice(0, 300) : null,
    link_boleto: typeof p.bankSlipUrl === 'string' && p.bankSlipUrl.startsWith('https://') ? p.bankSlipUrl.slice(0, 300) : null,
    evento: evento ?? null,
  };
}

/** Conta do banco (pagamento_conta) -> estado para a regra de mudanças (cobranca.ts, decidir). */
export function paraEstado(conta: Json): EstadoAssinatura {
  const c = conta.contratacao;
  const contratacao: ContratacaoAtual | null = c && (c.tipo === 'assinatura' || c.tipo === 'avista')
    ? { id: c.id, tipo: c.tipo, plano: c.plano, prazo: c.prazo, extras: c.extras, forma: c.forma, valor_mes: Number(c.valor_mes),
        contrato_inicio: c.contrato_inicio, contrato_ate: c.contrato_ate }
    : null;
  return {
    situacao: conta.situacao ?? null, plano: conta.plano ?? null, pessoas_extras: Number(conta.pessoas_extras ?? 0),
    valor_mensal: conta.valor_mensal == null ? null : Number(conta.valor_mensal), teste_ate: conta.teste_ate ?? null, pago_ate: conta.pago_ate ?? null,
    meses_contrato: Number(conta.meses_contrato ?? 0), contrato_inicio: conta.contrato_inicio ?? null, contrato_ate: conta.contrato_ate ?? null, contratacao,
  };
}

const ehPaga = (situacao: string) => PAGA.includes(situacao);
const reais = (v: number) => 'R$ ' + v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export interface DadosPessoa { nome?: string; documento?: string; celular?: string; cep?: string; numero?: string }
export interface DadosCartao { numero?: string; validade?: string; cvv?: string; nome?: string }

function limparDados(d: DadosPessoa | undefined, precisaEndereco: boolean) {
  const nome = nomeLimpo(d?.nome ?? '');
  if (!nome) throw new ErroPedido('Escreva seu nome completo.');
  const documento = documentoLimpo(d?.documento ?? '');
  if (!documento) throw new ErroPedido('Confira o CPF ou CNPJ: os números não batem.');
  const celular = telefoneLimpo(d?.celular ?? '');
  if (!celular) throw new ErroPedido('Confira o celular com DDD (ex.: 63 98448-4457).');
  const cep = d?.cep ? cepLimpo(d.cep) : null;
  if (d?.cep && !cep) throw new ErroPedido('Confira o CEP (8 números).');
  const numero = d?.numero ? numeroLimpo(d.numero) : null;
  if (d?.numero && !numero) throw new ErroPedido('Confira o número do endereço (ou escreva S/N).');
  if (precisaEndereco && (!cep || !numero)) throw new ErroPedido('Para o cartão, preencha o CEP e o número do endereço do dono do cartão.');
  return { nome, documento, celular, cep, numero };
}

// ---------------------------------------------------------------- peças
async function limite(d: Dependencias, u: string, tipo: string, max: number, seg: number) {
  if (!(await d.rpc('pagamento_limite', { p_chave: u, p_tipo: tipo, p_maximo: max, p_segundos: seg }))) {
    throw new ErroPedido('Muitas tentativas. Espere um pouco e tente de novo.', 429);
  }
}

async function garantirCliente(d: Dependencias, u: string, conta: Json, dados: DadosPessoa | undefined, forma: FormaId): Promise<string> {
  if (conta.asaas_cliente) {
    if (dados && (dados.nome || dados.documento || dados.celular)) {
      const x = limparDados(dados, false);
      await d.asaas.atualizarCliente(conta.asaas_cliente, { name: x.nome, cpfCnpj: x.documento, mobilePhone: x.celular,
        ...(x.cep ? { postalCode: x.cep } : {}), ...(x.numero ? { addressNumber: x.numero } : {}) });
    }
    return conta.asaas_cliente;
  }
  const x = limparDados(dados, forma === 'cartao');
  const c = await d.asaas.criarCliente({ name: x.nome, cpfCnpj: x.documento, email: conta.email, mobilePhone: x.celular,
    ...(x.cep ? { postalCode: x.cep } : {}), ...(x.numero ? { addressNumber: x.numero } : {}), externalReference: u, notificationDisabled: !d.avisosDaAsaas });
  await d.rpc('pagamento_cliente', { p_usuario: u, p_cliente: c.id });
  return c.id;
}

/** Cartão novo -> token da Asaas (o número não fica guardado em lugar nenhum daqui). */
async function tokenizar(d: Dependencias, u: string, conta: Json, cliente: string, cartao: DadosCartao, dados: DadosPessoa | undefined, hoje: string) {
  await limite(d, u, 'cartao_hora', 5, 3600);
  await limite(d, u, 'cartao_dia', 10, 86400);
  await limite(d, ZERO, 'cartao_total', 300, 3600);
  const numero = String(cartao.numero ?? '').replace(/\D+/g, '');
  if (!cartaoValido(numero)) throw new ErroPedido('Confira o número do cartão.');
  const val = validadeCartao(cartao.validade ?? '', hoje);
  if (!val) throw new ErroPedido('Confira a validade do cartão (mês/ano).');
  if (!cvvValido(cartao.cvv ?? '')) throw new ErroPedido('Confira o código de segurança (3 ou 4 números atrás do cartão).');
  const titular = nomeLimpo(cartao.nome ?? '');
  if (!titular) throw new ErroPedido('Escreva o nome como está impresso no cartão.');
  // Dados do dono do cartão: os que vieram agora ou os do cadastro na Asaas.
  let x: { nome: string; documento: string; celular: string; cep: string | null; numero: string | null };
  if (dados && (dados.nome || dados.documento)) x = limparDados(dados, true);
  else {
    const c = await d.asaas.buscarCliente(cliente);
    x = { nome: c.name, documento: c.cpfCnpj, celular: c.mobilePhone ?? c.phone, cep: c.postalCode ?? null, numero: c.addressNumber ?? null };
    if (!x.cep || !x.numero) throw new ErroPedido('Para o cartão, preencha o CEP e o número do endereço do dono do cartão.');
  }
  const dadosCartao = {
    creditCard: { holderName: titular, number: numero, expiryMonth: val.mes, expiryYear: val.ano, ccv: String(cartao.cvv).trim() },
    creditCardHolderInfo: { name: x.nome, email: conta.email, cpfCnpj: x.documento, postalCode: x.cep, addressNumber: x.numero, phone: x.celular, mobilePhone: x.celular },
  };
  const r = await d.asaas.tokenizar({ customer: cliente, ...dadosCartao, ...(d.ip ? { remoteIp: d.ip } : {}) });
  if (!r?.creditCardToken) throw new ErroPedido('A Asaas não aceitou o cartão.');
  const final = String(r.creditCardNumber ?? numero.slice(-4)).replace(/\D+/g, '').slice(-4);
  // dadosCartao só vive neste pedido (troca de cartão da assinatura): nunca gravar nem mandar para o log.
  return { token: String(r.creditCardToken), final, bandeira: String(r.creditCardBrand ?? '').slice(0, 30) || 'Cartão', dadosCartao };
}

/** Grava a cobrança como a Asaas diz agora e manda para a Asaas o valor novo que o banco pedir (subir de plano). */
async function processarCobranca(d: Dependencias, p: Json, evento?: string) {
  const r = await d.rpc('pagamento_cobranca', { p: traduzirCobranca(p, evento) });
  if (r?.mandar_valor) await mandarValor(d, r.mandar_valor).catch((e) => d.log?.('pagamento: valor fica para a tarefa diária', (e as Error).message));
  return r;
}
async function mandarValor(d: Dependencias, v: { id: string; valor: number }) {
  await d.asaas.atualizarAssinatura(v.id, { value: Number(v.valor), updatePendingPayments: true });
  await d.rpc('pagamento_valor_enviado', { p_id: v.id, p_valor: Number(v.valor) });
}
/** Cancela na Asaas (assinatura, ou cobrança avulsa ainda sem pagar). Já cancelada/removida conta como feito. */
async function cancelarNaAsaas(d: Dependencias, c: { id: string; tipo: string; paga?: boolean }) {
  try {
    if (c.id.startsWith('sub_')) await d.asaas.removerAssinatura(c.id);
    else if (!c.paga) await d.asaas.removerCobranca(c.id);
  } catch (e) {
    if (!(e instanceof ErroAsaas) || (e.status !== 404 && !(e.status === 400 && !c.id.startsWith('sub_')))) throw e;
  }
  await d.rpc('pagamento_cancelada_na_asaas', { p_id: c.id });
}
/** Busca na Asaas as cobranças de uma contratação nova e grava (o cartão de hoje já sai aprovado ou recusado). */
async function sincronizarContratacao(d: Dependencias, id: string) {
  const lista = id.startsWith('sub_') ? ((await d.asaas.cobrancasDaAssinatura(id))?.data ?? []) : [await d.asaas.buscarCobranca(id)];
  let ultima: Json = null;
  for (const p of lista) { await processarCobranca(d, p); ultima = p; }
  return ultima;
}
/** O que a pessoa precisa para pagar uma cobrança aberta (Pix copia e cola, linha do boleto, link da fatura). */
async function dadosParaPagar(d: Dependencias, b: Json) {
  const forma: FormaId | null = b.forma ?? formaDaAsaas(b.billingType);
  const r: Json = { id: b.id, valor: Number(b.valor ?? b.value), vencimento: b.vencimento ?? b.dueDate, forma, link: b.link ?? b.invoiceUrl ?? null, link_boleto: b.link_boleto ?? b.bankSlipUrl ?? null };
  try {
    if (forma === 'pix') {
      const q = await d.asaas.pixQrCode(b.id);
      r.pix = { copia_e_cola: q?.payload ?? null, imagem: typeof q?.encodedImage === 'string' && q.encodedImage.length < 200_000 ? q.encodedImage : null };
    } else if (forma === 'boleto') {
      const l = await d.asaas.linhaDigitavel(b.id);
      r.linha = l?.identificationField ?? null;
    }
  } catch (e) { d.log?.('pagamento: sem Pix/linha', (e as Error).message); }
  return r;
}

// ---------------------------------------------------------------- ações do app (pessoa logada)
export interface PedidoApp {
  acao?: string;
  escolha?: Partial<Escolha>;
  usarJa?: boolean;
  dados?: DadosPessoa;
  cartao?: DadosCartao;
  id?: string;
}
export interface RespostaApp { ok: true; mensagem: string; protocolo?: string | null; pagar?: Json; links?: string[] }

export async function acaoDoApp(d: Dependencias, u: string, pedido: PedidoApp): Promise<RespostaApp> {
  await limite(d, u, 'pedido', 40, 3600);
  switch (pedido.acao) {
    case 'assinar': return assinar(d, u, pedido);
    case 'trocar_cartao': return trocarCartao(d, u, pedido);
    case 'pagar': return pagar(d, u, pedido);
    case 'cancelar': return cancelar(d, u, false);
    case 'cancelar_tudo': return cancelar(d, u, true);
    case 'desistir': return desistir(d, u);
    default: throw new ErroPedido('Ação desconhecida.');
  }
}

async function assinar(d: Dependencias, u: string, pedido: PedidoApp): Promise<RespostaApp> {
  const escolha = pedido.escolha;
  if (!escolhaValida(escolha)) throw new ErroPedido('Escolha o plano, o prazo e a forma de pagamento.');
  const conta = await d.rpc('pagamento_conta', { p_usuario: u });
  if (!conta.situacao) throw new ErroPedido('Aceite os termos antes de escolher o plano.');
  const hoje: string = conta.hoje;
  const dec = decidir(paraEstado(conta), escolha, hoje, Date.parse(conta.agora), !!pedido.usarJa);
  if (dec.acao === 'recusar') throw new ErroPedido(dec.motivo);
  if (dec.acao === 'nada') {
    if (pedido.cartao?.numero && escolha.forma === 'cartao') return trocarCartao(d, u, pedido);
    return { ok: true, mensagem: 'Já está assim. Nada mudou.' };
  }
  const o = orcamento(escolha);
  const semContrato = MESES[escolha.prazo] ? o.valorSemContratoMes : null;
  const cliente = await garantirCliente(d, u, conta, pedido.dados, escolha.forma);

  if (dec.acao === 'mudar_valor') {
    const c = conta.contratacao;
    if (c.tipo === 'assinatura') {
      await d.asaas.atualizarAssinatura(c.id, { value: o.valorMes, description: descricaoCobranca(escolha, 'assinatura'), updatePendingPayments: true });
    }
    await d.rpc('pagamento_mudou_valor', { p_usuario: u, p: { plano: escolha.plano, extras: escolha.extras,
      valor: c.tipo === 'avista' ? o.valorCobranca : o.valorMes, valor_mes: o.valorMes, valor_sem_contrato: semContrato } });
    return { ok: true, mensagem: 'Pronto. O valor novo vale a partir da próxima cobrança.' };
  }

  if (dec.acao === 'diferenca') {
    if (dec.liberarJa) {
      const r = await d.rpc('pagamento_diferenca', { p_usuario: u, p: { liberar: true, plano: escolha.plano, extras: escolha.extras, valor_mes: o.valorMes, valor_sem_contrato: semContrato } });
      if (r?.mandar_valor) await mandarValor(d, r.mandar_valor).catch((e) => d.log?.('pagamento: valor fica para a tarefa diária', (e as Error).message));
      return { ok: true, mensagem: `Pronto: o plano ${NOME_PLANO[escolha.plano]} já vale. O valor novo entra na próxima cobrança.` };
    }
    let token: Json = null;
    if (escolha.forma === 'cartao') token = pedido.cartao?.numero ? await tokenizar(d, u, conta, cliente, pedido.cartao, pedido.dados, hoje) : conta.cartao;
    if (escolha.forma === 'cartao' && !token?.token) throw new ErroPedido('Digite os dados do cartão.');
    const venc = escolha.forma === 'boleto' ? somarDias(hoje, 2) : hoje;
    const p = await d.asaas.criarCobranca({ customer: cliente, billingType: billingType(escolha.forma), value: dec.valor, dueDate: venc,
      description: descricaoCobranca(escolha, 'diferenca'), externalReference: `bf:${u}`,
      ...(escolha.forma === 'cartao' ? { creditCardToken: token.token, ...(d.ip ? { remoteIp: d.ip } : {}) } : {}) });
    await d.rpc('pagamento_diferenca', { p_usuario: u, p: { id: p.id, plano: escolha.plano, extras: escolha.extras, forma: escolha.forma,
      valor: dec.valor, valor_mes: o.valorMes, valor_sem_contrato: semContrato, vencimento: venc } });
    if (token?.final && pedido.cartao?.numero) await d.rpc('pagamento_cartao', { p_usuario: u, p_token: token.token, p_final: token.final, p_bandeira: token.bandeira });
    await processarCobranca(d, p);
    if (escolha.forma === 'cartao') {
      return { ok: true, mensagem: ehPaga(String(p.status)) ? `Pronto: o plano ${NOME_PLANO[escolha.plano]} já vale. Cobramos ${reais(dec.valor)} dos ${dec.dias} dias que faltam.`
        : `O cartão ainda não aprovou a diferença de ${reais(dec.valor)}. O plano novo vale assim que for aprovada.` };
    }
    return { ok: true, mensagem: `Pague a diferença de ${reais(dec.valor)} (${dec.dias} dias) e o plano ${NOME_PLANO[escolha.plano]} vale na hora.`,
      pagar: await dadosParaPagar(d, p) };
  }

  // Nova contratação (assinatura que renova sozinha, ou boleto à vista do contrato inteiro).
  let cartao: Json = null;
  if (escolha.forma === 'cartao') {
    cartao = pedido.cartao?.numero ? await tokenizar(d, u, conta, cliente, pedido.cartao, pedido.dados, hoje) : conta.cartao;
    if (!cartao?.token) throw new ErroPedido('Digite os dados do cartão.');
  }
  const avista = o.avista && dec.contrato === 'novo';
  const nova = avista
    ? await d.asaas.criarCobranca({ customer: cliente, billingType: 'BOLETO', value: o.valorCobranca, dueDate: dec.vencimento,
        description: descricaoCobranca(escolha, 'avista'), externalReference: `bf:${u}` })
    : await d.asaas.criarAssinatura({ customer: cliente, billingType: billingType(escolha.forma), value: o.valorMes, nextDueDate: dec.vencimento,
        cycle: 'MONTHLY', description: descricaoCobranca(escolha, 'assinatura'), externalReference: `bf:${u}`,
        // Pix (e boleto): a Asaas já oferece o Pix Automático sozinha quando a conta pode (chave Pix e documentos aprovados).
        // Não mandar pixAutomaticAuthorizationMode: mandado e a conta ainda sem a oferta, a Asaas recusa a assinatura.
        ...(escolha.forma === 'cartao' ? { creditCardToken: cartao.token, ...(d.ip ? { remoteIp: d.ip } : {}) } : {}) });
  let r: Json;
  try {
    r = await d.rpc('pagamento_configurado', { p_usuario: u, p: { id: nova.id, tipo: avista ? 'avista' : 'assinatura', plano: escolha.plano,
      prazo: escolha.prazo, extras: escolha.extras, forma: escolha.forma, valor: avista ? o.valorCobranca : o.valorMes, valor_mes: o.valorMes,
      valor_sem_contrato: semContrato, vencimento: dec.vencimento, contrato: dec.contrato, motivo: 'trocada' } });
  } catch (e) {
    // Sem registro aqui, não pode ficar cobrança na Asaas.
    await cancelarNaAsaas(d, { id: nova.id, tipo: avista ? 'avista' : 'assinatura' }).catch(() => undefined);
    throw e;
  }
  if (cartao && pedido.cartao?.numero) await d.rpc('pagamento_cartao', { p_usuario: u, p_token: cartao.token, p_final: cartao.final, p_bandeira: cartao.bandeira });
  for (const velha of r?.cancelar ?? []) {
    await cancelarNaAsaas(d, velha).catch((e) => d.log?.('pagamento: cancelar fica para a tarefa diária', velha.id, (e as Error).message));
  }
  const primeira = await sincronizarContratacao(d, nova.id).catch((e) => { d.log?.('pagamento: sincronizar depois', (e as Error).message); return null; });
  const quando = dec.vencimento === hoje ? 'hoje' : `em ${dataBr(dec.vencimento)}`;
  const valor = reais(o.valorCobranca);
  const doQue = `${NOME_PLANO[escolha.plano]} ${MESES[escolha.prazo] ? `de ${MESES[escolha.prazo]} meses` : 'mês a mês'}`;
  if (escolha.forma === 'cartao') {
    if (dec.vencimento === hoje) {
      const ok = primeira && ehPaga(String(primeira.status));
      return { ok: true, mensagem: ok ? `Pagamento aprovado: plano ${doQue} ativo.` : 'O cartão ainda não aprovou. Assim que aprovar, o plano começa. Se recusar, troque o cartão.' };
    }
    return { ok: true, mensagem: `Cartão final ${cartao.final ?? ''} cadastrado. Nada é cobrado agora: a primeira cobrança é ${quando}, de ${valor} (plano ${doQue}). Avisamos 7 dias antes.` };
  }
  const pagar = primeira && !ehPaga(String(primeira.status)) ? await dadosParaPagar(d, primeira) : undefined;
  if (escolha.forma === 'pix') {
    return { ok: true, pagar, mensagem: dec.vencimento === hoje
      ? `Pague ${valor} pelo Pix e o plano ${doQue} começa na hora. O banco vai oferecer o Pix Automático para os próximos meses.`
      : `Pix cadastrado. Nada é cobrado agora: o primeiro Pix é ${quando}, de ${valor}. Avisamos 7 dias antes; ao pagar, o banco oferece o Pix Automático para os próximos meses.` };
  }
  return { ok: true, pagar, mensagem: dec.vencimento === hoje
    ? `Pague o boleto de ${valor} e o plano ${doQue} começa quando o banco confirmar (até 3 dias úteis).`
    : `Boleto de ${valor} ${avista ? `(contrato inteiro de ${MESES[escolha.prazo]} meses) ` : ''}com vencimento ${quando}. Nada é cobrado antes. Avisamos 7 dias antes.` };
}

async function trocarCartao(d: Dependencias, u: string, pedido: PedidoApp): Promise<RespostaApp> {
  const conta = await d.rpc('pagamento_conta', { p_usuario: u });
  const c = conta.contratacao;
  if (!c || c.tipo !== 'assinatura' || c.forma !== 'cartao') throw new ErroPedido('Sua forma de pagamento não é cartão. Para pagar no cartão, escolha Cartão de crédito em "Mudar plano ou forma de pagamento".');
  if (!pedido.cartao?.numero) throw new ErroPedido('Digite os dados do cartão novo.');
  const cliente = await garantirCliente(d, u, conta, pedido.dados, 'cartao');
  const k = await tokenizar(d, u, conta, cliente, pedido.cartao, pedido.dados, conta.hoje);
  // Vai o cartão em si: no sandbox (2026-12-21), com só o creditCardToken a Asaas respondia 200 e a assinatura continuava no cartão antigo.
  const trocada = await d.asaas.trocarCartaoAssinatura(c.id, { ...k.dadosCartao, ...(d.ip ? { remoteIp: d.ip } : {}) });
  const naAsaas = String(trocada?.creditCard?.creditCardNumber ?? '').replace(/\D+/g, '').slice(-4);
  if (naAsaas && naAsaas !== k.final) throw new ErroPedido('A Asaas não trocou o cartão da assinatura. Tente de novo em alguns minutos.', 502);
  await d.rpc('pagamento_cartao', { p_usuario: u, p_token: k.token, p_final: k.final, p_bandeira: k.bandeira });
  // Cobrança do cartão que já venceu sem passar: tenta agora com o cartão novo.
  const atrasada = (conta.abertas as Json[]).find((b) => b.forma === 'cartao' && b.contratacao === c.id && b.vencimento <= conta.hoje);
  if (atrasada) {
    try {
      const p = await d.asaas.pagarComCartao(atrasada.id, { creditCardToken: k.token });
      await processarCobranca(d, p);
      if (ehPaga(String(p.status))) return { ok: true, mensagem: `Cartão final ${k.final} cadastrado e a cobrança de ${reais(Number(atrasada.valor))} foi aprovada.` };
    } catch (e) {
      if (!(e instanceof ErroAsaas)) throw e;
      return { ok: true, mensagem: `Cartão final ${k.final} cadastrado, mas a cobrança em aberto não passou: ${e.message}` };
    }
  }
  return { ok: true, mensagem: `Pronto: as próximas cobranças vão no cartão final ${k.final}.` };
}

async function pagar(d: Dependencias, u: string, pedido: PedidoApp): Promise<RespostaApp> {
  const conta = await d.rpc('pagamento_conta', { p_usuario: u });
  const abertas = conta.abertas as Json[];
  const b = (pedido.id ? abertas.find((x) => x.id === pedido.id) : null) ?? abertas[0];
  if (!b) return { ok: true, mensagem: 'Não há cobrança em aberto.' };
  if (b.forma === 'cartao') {
    if (!conta.cartao?.token) throw new ErroPedido('Cadastre o cartão de novo em "Trocar cartão".');
    await limite(d, u, 'cartao_hora', 5, 3600);
    try {
      const p = await d.asaas.pagarComCartao(b.id, { creditCardToken: conta.cartao.token });
      await processarCobranca(d, p);
      return { ok: true, mensagem: ehPaga(String(p.status)) ? 'Pagamento aprovado.' : 'O cartão ainda não aprovou. Se recusar, troque o cartão.' };
    } catch (e) {
      if (e instanceof ErroAsaas && e.status < 500) throw new ErroPedido(`O cartão não passou: ${e.message}`);
      throw e;
    }
  }
  return { ok: true, mensagem: b.forma === 'pix' ? 'Pague pelo Pix (copia e cola ou QR Code).' : 'Pague o boleto pelo app do banco ou na lotérica.', pagar: await dadosParaPagar(d, b) };
}

async function cancelar(d: Dependencias, u: string, contaSendoApagada: boolean): Promise<RespostaApp> {
  const conta = await d.rpc('pagamento_conta', { p_usuario: u });
  const c = conta.contratacao;
  // Avulsas sem pagar (diferença) saem junto.
  for (const id of (conta.avulsas_abertas as string[]) ?? []) await cancelarNaAsaas(d, { id, tipo: 'avulsa' }).catch(() => undefined);
  if (contaSendoApagada) {
    if (c && !(c.tipo === 'avista' && conta.situacao === 'ativa')) await cancelarNaAsaas(d, { id: c.id, tipo: c.tipo }).catch((e) => d.log?.('pagamento: conta apagada, cancelar depois', (e as Error).message));
    await d.rpc('pagamento_cancelado', { p_usuario: u, p: { tipo: 'conta' } });
    return { ok: true, mensagem: 'Cobranças canceladas.' };
  }
  if (!c) return { ok: true, mensagem: 'A renovação já está desligada: nada mais será cobrado.' };
  const emContrato = conta.situacao === 'ativa' && Number(conta.meses_contrato) > 0 && conta.contrato_ate && Date.parse(conta.contrato_ate) > Date.parse(conta.agora);
  if (c.tipo === 'avista' && conta.situacao === 'ativa') {
    const r = await d.rpc('pagamento_cancelado', { p_usuario: u, p: { tipo: 'cancelamento', avista: true, custo: Number(conta.custo_saida) || null } });
    return { ok: true, protocolo: r.protocolo, mensagem: `Pedido registrado (protocolo ${r.protocolo}). Como o contrato foi pago à vista, devolvemos os meses inteiros que faltam, descontado o custo de saída, em até 7 dias.` };
  }
  await cancelarNaAsaas(d, { id: c.id, tipo: c.tipo });
  // Saída antes do fim do contrato: cobra o custo (Termos de Serviço, item 3), na mesma forma de pagamento.
  const custo = emContrato ? Number(conta.custo_saida) || 0 : 0;
  let saida: Json = null;
  if (custo >= VALOR_MINIMO && conta.asaas_cliente) {
    try {
      saida = await d.asaas.criarCobranca({ customer: conta.asaas_cliente, billingType: billingType(c.forma), value: custo,
        dueDate: c.forma === 'cartao' ? conta.hoje : somarDias(conta.hoje, 3), description: descricaoCobranca({ plano: c.plano, prazo: c.prazo, extras: c.extras, forma: c.forma }, 'saida'),
        externalReference: `bf:${u}`, ...(c.forma === 'cartao' && conta.cartao?.token ? { creditCardToken: conta.cartao.token } : {}) });
    } catch (e) { d.log?.('pagamento: custo de saída não criado', (e as Error).message); }
  }
  const r = await d.rpc('pagamento_cancelado', { p_usuario: u, p: { tipo: 'cancelamento', custo: custo || null, saida: saida?.id ?? null, forma: c.forma } });
  if (saida) await processarCobranca(d, saida).catch(() => undefined);
  const ate = conta.situacao === 'teste' ? conta.teste_ate : conta.pago_ate;
  const fim = ate && Date.parse(ate) > Date.parse(conta.agora) ? ` Você usa o app até ${dataBr(String(ate).slice(0, 10))}.` : '';
  if (conta.situacao === 'teste') return { ok: true, protocolo: r.protocolo, mensagem: `Pronto: nada será cobrado.${fim}` };
  return { ok: true, protocolo: r.protocolo, pagar: saida && c.forma !== 'cartao' ? await dadosParaPagar(d, saida) : undefined,
    mensagem: `Renovação cancelada (protocolo ${r.protocolo}): nenhuma cobrança nova.${fim}${saida ? ` Custo de saída do contrato: ${reais(custo)}.` : ''}` };
}

async function desistir(d: Dependencias, u: string): Promise<RespostaApp> {
  const conta = await d.rpc('pagamento_conta', { p_usuario: u });
  const agora = Date.parse(conta.agora);
  const dentro = (t: string | null) => !!t && agora <= Date.parse(t) + 7 * 86400000;
  if (conta.situacao !== 'ativa' || !(dentro(conta.primeira_cobranca_em) || dentro(conta.contrato_inicio))) {
    throw new ErroPedido('O prazo de 7 dias para desistir com devolução já passou. Você pode cancelar a renovação.');
  }
  const c = conta.contratacao;
  if (c && c.tipo === 'assinatura') await cancelarNaAsaas(d, { id: c.id, tipo: c.tipo });
  for (const id of (conta.avulsas_abertas as string[]) ?? []) await cancelarNaAsaas(d, { id, tipo: 'avulsa' }).catch(() => undefined);
  const reembolsos: Json[] = [];
  for (const b of conta.reembolsaveis as Json[]) {
    const item = { id: b.id, valor: Number(b.valor), forma: b.forma };
    try {
      if (b.forma === 'boleto') {
        const r = await d.asaas.estornarBoleto(b.id);
        reembolsos.push({ ...item, como: r?.requestUrl ? 'link' : 'falhou', link: r?.requestUrl ?? null });
      } else {
        await d.asaas.estornar(b.id, { description: 'Desistência em 7 dias (Código de Defesa do Consumidor, art. 49)' });
        reembolsos.push({ ...item, como: 'estornado' });
      }
    } catch (e) {
      d.log?.('pagamento: estorno à mão', b.id, (e as Error).message);
      reembolsos.push({ ...item, como: 'falhou' });
    }
  }
  const r = await d.rpc('pagamento_desistencia', { p_usuario: u, p: { reembolsos } });
  const links = reembolsos.filter((x) => x.link).map((x) => x.link as string);
  return { ok: true, protocolo: r.protocolo, links,
    mensagem: `Desistência registrada (protocolo ${r.protocolo}). Devolução de ${reais(Number(r.total) || 0)}${r.pendente
      ? links.length ? ': para devolver o boleto, toque no link e informe sua conta.' : ': vamos fazer à mão em até 7 dias.'
      : ' pedida na hora.'}` };
}

// ---------------------------------------------------------------- avisos da Asaas (webhook)
const TIPOS = ['payment', 'subscription', 'authorization', 'paymentInstruction'] as const;

export async function avisoDaAsaas(d: Dependencias, ev: Json): Promise<{ status: number; corpo: Json }> {
  const id = typeof ev?.id === 'string' ? ev.id : '';
  const nome = typeof ev?.event === 'string' ? ev.event : '';
  if (!id || !nome) return { status: 400, corpo: { erro: 'aviso inválido' } };
  const tipo = TIPOS.find((t) => ev[t] && typeof ev[t].id === 'string') ?? 'outro';
  const objeto = tipo === 'outro' ? null : String(ev[tipo].id);
  const tratar = await d.rpc('pagamento_evento_novo', { p_id: id, p_evento: nome, p_tipo: tipo, p_objeto: objeto });
  if (!tratar) return { status: 200, corpo: { ok: true, repetido: true } };
  try {
    await tratarObjeto(d, tipo, objeto, nome, ev);
    await d.rpc('pagamento_evento_feito', { p_id: id, p_erro: null });
  } catch (e) {
    // Responde 200 mesmo assim (a fila da Asaas para depois de 15 erros seguidos); a tarefa diária refaz.
    d.log?.('pagamento: aviso fica para depois', nome, (e as Error).message);
    await d.rpc('pagamento_evento_feito', { p_id: id, p_erro: (e as Error).message || 'erro' }).catch(() => undefined);
  }
  return { status: 200, corpo: { ok: true } };
}

async function tratarObjeto(d: Dependencias, tipo: string, objeto: string | null, nome: string, ev?: Json) {
  if (!objeto) return;
  if (tipo === 'payment') {
    await processarCobranca(d, await d.asaas.buscarCobranca(objeto), nome);
  } else if (tipo === 'subscription') {
    let s: Json;
    try { s = await d.asaas.buscarAssinatura(objeto); } catch (e) {
      if (e instanceof ErroAsaas && e.status === 404) s = { id: objeto, deleted: true, status: 'INACTIVE' }; else throw e;
    }
    await d.rpc('pagamento_assinatura_asaas', { p_id: objeto, p_status: String(s.status ?? ''), p_removida: !!s.deleted });
  } else if (tipo === 'authorization') {
    const a = await d.asaas.buscarAutorizacaoPix(objeto);
    const status = nome.endsWith('_REFUSED') ? 'REFUSED' : String(a?.status ?? '');
    if (a?.subscriptionId) await d.rpc('pagamento_pix', { p_assinatura: a.subscriptionId, p_status: status });
  } else if (tipo === 'paymentInstruction') {
    const pagamento = ev?.paymentInstruction?.paymentId ?? ev?.paymentInstruction?.payment?.id;
    if (typeof pagamento === 'string') await processarCobranca(d, await d.asaas.buscarCobranca(pagamento), nome);
  }
}

// ---------------------------------------------------------------- tarefa diária (Cron)
export async function tarefaDiaria(d: Dependencias, agora: () => number, prazoMs = 110_000) {
  const inicio = agora();
  const tempo = () => agora() - inicio < prazoMs;
  const rel = { eventos: 0, conferidas: 0, valores: 0, fim_contrato: 0, paradas: 0, renovadas: 0, cartao: 0, canceladas: 0, emails: 0, erros: [] as string[] };
  const erro = (onde: string, e: unknown) => { rel.erros.push(`${onde}: ${(e as Error).message}`.slice(0, 200)); };
  const t = await d.rpc('pagamento_tarefas', {});
  for (const e of t.eventos ?? []) {
    if (!tempo()) break;
    try { await tratarObjeto(d, e.tipo, e.objeto, e.evento); await d.rpc('pagamento_evento_feito', { p_id: e.id, p_erro: null }); rel.eventos++; }
    catch (x) { erro('aviso ' + e.id, x); await d.rpc('pagamento_evento_feito', { p_id: e.id, p_erro: (x as Error).message }).catch(() => undefined); }
  }
  for (const id of t.conferir ?? []) {
    if (!tempo()) break;
    try { await processarCobranca(d, await d.asaas.buscarCobranca(id)); rel.conferidas++; } catch (x) { erro('conferir ' + id, x); }
  }
  for (const v of t.valores ?? []) {
    if (!tempo()) break;
    try { await mandarValor(d, v); rel.valores++; } catch (x) { erro('valor ' + v.id, x); }
  }
  for (const c of t.fim_contrato ?? []) {
    if (!tempo()) break;
    try {
      await d.asaas.atualizarAssinatura(c.id, { value: Number(c.valor), updatePendingPayments: true });
      await d.rpc('pagamento_fim_contrato', { p_id: c.id, p_valor: Number(c.valor) });
      rel.fim_contrato++;
    } catch (x) { erro('fim do contrato ' + c.id, x); }
  }
  for (const c of t.parar_fim ?? []) {
    if (!tempo()) break;
    try {
      // Renovação desligada: o contrato termina e nada mais é cobrado (sem custo de saída).
      await d.rpc('pagamento_parar_no_fim', { p_id: c.id });
      await cancelarNaAsaas(d, { id: c.id, tipo: c.tipo, paga: c.tipo === 'avista' });
      rel.paradas++;
    } catch (x) { erro('parar no fim ' + c.id, x); }
  }
  for (const r of t.renovar_avista ?? []) {
    if (!tempo()) break;
    try {
      // Fim do contrato pago à vista: continua mês a mês no boleto (Termos de Serviço, item 3).
      const conta = await d.rpc('pagamento_conta', { p_usuario: r.usuario });
      if (!conta.asaas_cliente) continue;
      const escolha: Escolha = { plano: r.plano as PlanoId, prazo: 'mensal', extras: Number(r.extras) || 0, forma: 'boleto' };
      const o = orcamento(escolha);
      const s = await d.asaas.criarAssinatura({ customer: conta.asaas_cliente, billingType: 'BOLETO', value: o.valorMes, nextDueDate: r.vencimento,
        cycle: 'MONTHLY', description: descricaoCobranca(escolha, 'assinatura'), externalReference: `bf:${r.usuario}` });
      const g = await d.rpc('pagamento_configurado', { p_usuario: r.usuario, p: { id: s.id, tipo: 'assinatura', plano: escolha.plano, prazo: 'mensal',
        extras: escolha.extras, forma: 'boleto', valor: o.valorMes, valor_mes: o.valorMes, valor_sem_contrato: null, vencimento: r.vencimento,
        contrato: 'nenhum', motivo: 'fim_do_contrato' } });
      for (const velha of g?.cancelar ?? []) await cancelarNaAsaas(d, velha).catch(() => undefined);
      await sincronizarContratacao(d, s.id).catch(() => undefined);
      rel.renovadas++;
    } catch (x) { erro('renovar ' + r.usuario, x); }
  }
  for (const b of t.tentar_cartao ?? []) {
    if (!tempo()) break;
    try {
      await d.rpc('pagamento_tentativa_cartao', { p_id: b.id });
      const p = await d.asaas.pagarComCartao(b.id, { creditCardToken: b.token });
      await processarCobranca(d, p);
      rel.cartao++;
    } catch (x) {
      if (!(x instanceof ErroAsaas) || x.status >= 500) erro('cartão ' + b.id, x);
      try { await processarCobranca(d, await d.asaas.buscarCobranca(b.id), 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED'); } catch { /* fica para amanhã */ }
    }
  }
  for (const c of t.cancelar ?? []) {
    if (!tempo()) break;
    try { await cancelarNaAsaas(d, c); rel.canceladas++; } catch (x) { erro('cancelar ' + c.id, x); }
  }
  if (d.avisar) {
    for (const a of (await d.rpc('pagamento_avisos', {})) ?? []) {
      if (!tempo()) break;
      try {
        const m = mensagemDeAviso(a, d.enderecoApp ?? 'https://boiforteapp.com.br/app/');
        if (!m) continue;
        await d.avisar(a.email, m.assunto, m.texto);
        await d.rpc('marcar_aviso_enviado', { p_usuario: a.usuario, p_tipo: a.tipo, p_referencia: a.referencia, p_canal: 'email' });
        rel.emails++;
      } catch (x) { erro('e-mail ' + a.tipo, x); }
    }
  }
  return rel;
}

/** Texto do e-mail de aviso (fim do teste, cobrança chegando, fim do contrato). */
export function mensagemDeAviso(a: Json, app: string): { assunto: string; texto: string } | null {
  const quando = dataBr(String(a.referencia));
  const forma = a.forma ? NOME_FORMA[a.forma as FormaId] : null;
  const plano = a.plano ? `${NOME_PLANO[a.plano as PlanoId]}${a.prazo ? ` (${NOME_PRAZO[a.prazo as PrazoId].toLowerCase()})` : ''}` : null;
  const valor = a.valor != null ? reais(Number(a.valor)) : null;
  const rodape = `\n\nPara ver, mudar ou cancelar: abra o BoiForteApp em Menu > Minha assinatura (${app}).\n\nBoiForteApp`;
  // Pix e boleto: o link da cobrança (página da Asaas com o boleto ou o QR Code do Pix), só se for da Asaas.
  const link = (a.forma === 'pix' || a.forma === 'boleto') && typeof a.link === 'string' && /^https:\/\/([a-z0-9-]+\.)*asaas\.com\//.test(a.link)
    ? `\n\nPara pagar ${a.forma === 'pix' ? 'pelo Pix' : 'o boleto'}: ${a.link}` : '';
  if (a.tipo === 'fim_teste') {
    return {
      assunto: `Seu teste grátis do BoiForteApp termina em ${quando}`,
      texto: a.pela_asaas && valor
        ? `Olá! Seu teste grátis termina em ${quando}.\n\nNesse dia vamos cobrar ${valor}${a.tipo_contratacao === 'avista' ? ' (contrato inteiro, num boleto só)' : ''}, do plano ${plano}${forma ? `, no ${forma.toLowerCase()}` : ''}. Até lá você pode mudar o plano ou cancelar, sem custo nenhum.${link}${rodape}`
        : `Olá! Seu teste grátis termina em ${quando}. Nada é cobrado sozinho. Para continuar usando depois dessa data, escolha um plano.${rodape}`,
    };
  }
  if (a.tipo === 'renovacao') {
    return {
      assunto: `Sua assinatura do BoiForteApp será cobrada em ${quando}`,
      texto: `Olá! Em ${quando} vamos cobrar ${valor ?? 'a assinatura'}${plano ? ` do plano ${plano}` : ''}${forma ? `, no ${forma.toLowerCase()}` : ''}. Se não quiser continuar, cancele antes dessa data.${link}${rodape}`,
    };
  }
  if (a.tipo === 'fim_contrato') {
    const depois = a.valor_depois != null ? reais(Number(a.valor_depois)) : null;
    return {
      assunto: `Seu contrato do BoiForteApp termina em ${quando}`,
      texto: `Olá! Seu contrato termina em ${quando}. ${a.renovacao ? `Depois, a assinatura continua mês a mês${depois ? ` por ${depois} por mês` : ''}, sem fidelidade. Para manter o preço menor, renove o contrato antes dessa data.` : 'A renovação está desligada: depois dessa data nada mais será cobrado.'}${a.forma === 'pix' ? ' No Pix Automático, o valor novo pede uma nova autorização no seu banco: pague o próximo Pix pelo QR Code.' : ''}${rodape}`,
    };
  }
  return null;
}

