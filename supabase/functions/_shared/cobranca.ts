// Cobrança da assinatura pela Asaas (pedido do Luiz, 2026-12-20): preços, descontos, conferência dos dados e a regra
// do que fazer quando a pessoa escolhe ou muda o plano. Sem import: o app usa para MOSTRAR (src/), a função
// "pagamento" usa para DECIDIR (servidor). Quem vale é sempre o servidor.
//
// Regras combinadas com o Luiz:
//   * Formas: Pix Automático (5% de desconto), cartão de crédito (sem desconto) e boleto (5% de desconto).
//   * Boleto nos contratos de 12 e 24 meses: o contrato INTEIRO num boleto só (à vista). Mês a mês: um boleto por mês.
//   * Teste grátis de 30 dias = plano Básico. A forma de pagamento fica cadastrada no começo; nada é cobrado no teste.
//     O plano escolhido (já vem marcado o Básico de 24 meses) só começa, e a IA do Pro só libera, depois de pago.
//   * Os preços têm de bater com os Termos de Serviço (src/legal/termos-de-servico.md) e com src/assinatura.ts.

export type PlanoId = 'basico' | 'pro';
export type PrazoId = 'mensal' | 'm12' | 'm24';
export type FormaId = 'cartao' | 'pix' | 'boleto';

export const PLANOS_ID: PlanoId[] = ['basico', 'pro'];
export const PRAZOS_ID: PrazoId[] = ['m24', 'm12', 'mensal'];
export const FORMAS_ID: FormaId[] = ['cartao', 'pix', 'boleto'];

/** Preço por mês de cada plano em cada prazo (Termos de Serviço, item 2). */
export const PRECOS: Record<PlanoId, Record<PrazoId, number>> = {
  basico: { mensal: 59.9, m12: 49.9, m24: 39.9 },
  pro: { mensal: 109.9, m12: 99.9, m24: 89.9 },
};
export const PRECO_PESSOA = 14.9;
export const MAX_EXTRAS = 48;
export const MESES: Record<PrazoId, 0 | 12 | 24> = { mensal: 0, m12: 12, m24: 24 };
/** Desconto (%) de cada forma de pagamento. */
export const DESCONTO: Record<FormaId, number> = { cartao: 0, pix: 5, boleto: 5 };
/** Dias depois do vencimento sem pagamento até a assinatura ficar suspensa (Termos de Serviço, item 5). */
export const FOLGA_DIAS = 10;
/** A Asaas não emite cobrança menor que isso (Pix e boleto). */
export const VALOR_MINIMO = 5;
/** Contrato: a renovação (outro prazo, outro plano para menos, outra forma) só na reta final, a partir de quantos dias antes. */
export const DIAS_RENOVAR_CONTRATO = 30;

export const NOME_PLANO: Record<PlanoId, string> = { basico: 'Básico', pro: 'Pro' };
export const NOME_PRAZO: Record<PrazoId, string> = { mensal: 'Mês a mês', m12: '12 meses', m24: '24 meses' };
export const NOME_FORMA: Record<FormaId, string> = { cartao: 'Cartão de crédito', pix: 'Pix Automático', boleto: 'Boleto' };

export interface Escolha { plano: PlanoId; prazo: PrazoId; extras: number; forma: FormaId }
/** Já vem marcado: Básico, contrato de 24 meses, cartão (pedido do Luiz). */
export const ESCOLHA_PADRAO: Escolha = { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' };

const centavos = (v: number) => Math.round(v * 100);
const deCentavos = (c: number) => Math.round(c) / 100;

export const ehPlano = (x: unknown): x is PlanoId => x === 'basico' || x === 'pro';
export const ehPrazo = (x: unknown): x is PrazoId => x === 'mensal' || x === 'm12' || x === 'm24';
export const ehForma = (x: unknown): x is FormaId => x === 'cartao' || x === 'pix' || x === 'boleto';
export const ehExtras = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= MAX_EXTRAS;
export const escolhaValida = (e: Partial<Escolha> | null | undefined): e is Escolha =>
  !!e && ehPlano(e.plano) && ehPrazo(e.prazo) && ehExtras(e.extras) && ehForma(e.forma);

/** Preço por mês sem o desconto da forma (plano no prazo + pessoas a mais). */
export function precoMes(plano: PlanoId, prazo: PrazoId, extras: number): number {
  return deCentavos(centavos(PRECOS[plano][prazo]) + extras * centavos(PRECO_PESSOA));
}
/**
 * Preço por mês com o desconto da forma de pagamento, em centavos arredondados (39,90 no Pix = 37,91).
 * É a mesma conta de round(x × 0,95, 2) no Postgres.
 */
export function valorMes(plano: PlanoId, prazo: PrazoId, extras: number, forma: FormaId): number {
  return deCentavos(Math.round(centavos(precoMes(plano, prazo, extras)) * (100 - DESCONTO[forma]) / 100));
}
/** Boleto no contrato de 12 ou 24 meses: o contrato inteiro num boleto só. */
export const ehAvista = (prazo: PrazoId, forma: FormaId) => forma === 'boleto' && MESES[prazo] > 0;

export interface Orcamento {
  /** Preço por mês já com o desconto da forma. */
  valorMes: number;
  /** Valor de cada cobrança: o do mês, ou o contrato inteiro no boleto à vista. */
  valorCobranca: number;
  /** Quantos meses cada cobrança paga (1, ou 12/24 no boleto à vista). */
  mesesPorCobranca: number;
  /** Preço por mês sem contrato, na mesma forma e com as mesmas pessoas: base do custo para sair antes. */
  valorSemContratoMes: number;
  /** Quanto a forma economiza por cobrança (5% do Pix e do boleto). */
  economiaForma: number;
  /** Quanto o contrato economiza, no total, comparado ao mês a mês na mesma forma. */
  economiaContrato: number;
  avista: boolean;
}
export function orcamento(e: Escolha): Orcamento {
  const meses = MESES[e.prazo];
  const avista = ehAvista(e.prazo, e.forma);
  const mes = valorMes(e.plano, e.prazo, e.extras, e.forma);
  const semDesconto = precoMes(e.plano, e.prazo, e.extras);
  const n = avista ? meses : 1;
  const semContrato = valorMes(e.plano, 'mensal', e.extras, e.forma);
  return {
    valorMes: mes,
    valorCobranca: deCentavos(centavos(mes) * n),
    mesesPorCobranca: n,
    valorSemContratoMes: semContrato,
    economiaForma: deCentavos((centavos(semDesconto) - centavos(mes)) * n),
    economiaContrato: meses ? deCentavos((centavos(semContrato) - centavos(mes)) * meses) : 0,
    avista,
  };
}
export const mesmaEscolha = (a: Escolha, b: Escolha) => a.plano === b.plano && a.prazo === b.prazo && a.extras === b.extras && a.forma === b.forma;

// ---------------------------------------------------------------- datas (sempre no calendário de Brasília)
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
/** AAAA-MM-DD em Brasília. */
export function dataEmBrasilia(t: string | number | Date): string {
  return new Date(t).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}
/** Soma meses a uma data AAAA-MM-DD; dia que não existe vira o último do mês (31/01 + 1 = 28/02), como o Postgres. */
export function somarMeses(data: string, meses: number): string {
  if (!RE_DATA.test(data)) throw new Error('data inválida');
  const [a, m, d] = data.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const ano = Math.floor(total / 12), mes = total % 12;
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return `${String(ano).padStart(4, '0')}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}
export function somarDias(data: string, dias: number): string {
  const t = Date.parse(data + 'T12:00:00Z') + dias * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}
/** Dias de a até b (b − a), pelas datas. */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
}
export const dataBr = (data: string) => (RE_DATA.test(data) ? `${data.slice(8, 10)}/${data.slice(5, 7)}/${data.slice(0, 4)}` : data);

// ---------------------------------------------------------------- dados da pessoa e do cartão
export const soDigitos = (s: unknown) => String(s ?? '').replace(/\D+/g, '');

/** CPF com os dígitos verificadores certos. */
export function cpfValido(s: string): boolean {
  const d = soDigitos(s);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    const dv = (soma * 10) % 11 % 10;
    if (dv !== Number(d[n])) return false;
  }
  return true;
}
/** CNPJ numérico ou alfanumérico (Receita Federal, a partir de julho de 2026), com os dígitos verificadores. */
export function cnpjValido(s: string): boolean {
  const c = String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false;
  const valor = (ch: string) => ch.charCodeAt(0) - 48;
  for (const n of [12, 13]) {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let soma = 0;
    for (let i = 0; i < n; i++) soma += valor(c[i]) * pesos[i];
    const r = soma % 11;
    if ((r < 2 ? 0 : 11 - r) !== Number(c[n])) return false;
  }
  return true;
}
/** CPF ou CNPJ só com números e letras (como a Asaas recebe), ou null se não vale. */
export function documentoLimpo(s: string): string | null {
  const c = String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (c.length === 11 && cpfValido(c)) return c;
  if (c.length === 14 && cnpjValido(c)) return c;
  return null;
}
/** Celular do Brasil com DDD (11 dígitos começando com 9 depois do DDD) ou fixo (10). Tira o 55 da frente. */
export function telefoneLimpo(s: string): string | null {
  let d = soDigitos(s);
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  if (!/^[1-9][1-9]\d{8,9}$/.test(d)) return null;
  if (d.length === 11 && d[2] !== '9') return null;
  return d;
}
export function cepLimpo(s: string): string | null {
  const d = soDigitos(s);
  return /^\d{8}$/.test(d) && d !== '00000000' ? d : null;
}
export function nomeLimpo(s: string): string | null {
  const n = String(s ?? '').replace(/\s+/g, ' ').trim();
  return n.length >= 3 && n.length <= 100 && /\p{L}/u.test(n) && !/[<>{}\\]/.test(n) ? n : null;
}
/** Número do endereço (aceita "S/N"). */
export function numeroLimpo(s: string): string | null {
  const n = String(s ?? '').trim().toUpperCase();
  if (!n) return null;
  if (/^S\s*\/?\s*N$/.test(n)) return 'S/N';
  return /^[0-9A-Z][0-9A-Z \-/]{0,9}$/.test(n) ? n : null;
}

/** Número de cartão (13 a 19 dígitos) com o dígito de Luhn certo. */
export function cartaoValido(numero: string): boolean {
  const d = soDigitos(numero);
  if (d.length < 13 || d.length > 19 || /^0+$/.test(d)) return false;
  let soma = 0;
  for (let i = 0; i < d.length; i++) {
    let x = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) { x *= 2; if (x > 9) x -= 9; }
    soma += x;
  }
  return soma % 10 === 0;
}
/** Validade MM/AA ou MM/AAAA ainda não vencida (vale até o fim do mês). Devolve { mes, ano } com 4 dígitos. */
export function validadeCartao(texto: string, hoje: string): { mes: string; ano: string } | null {
  const m = /^\s*(\d{1,2})\s*\/?\s*(\d{2}|\d{4})\s*$/.exec(String(texto ?? ''));
  if (!m) return null;
  const mes = Number(m[1]);
  const ano = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
  if (mes < 1 || mes > 12) return null;
  const [ah, mh] = hoje.split('-').map(Number);
  if (ano * 12 + mes < ah * 12 + mh || ano > ah + 25) return null;
  return { mes: String(mes).padStart(2, '0'), ano: String(ano) };
}
export const cvvValido = (s: string) => /^\d{3,4}$/.test(String(s ?? '').trim());
/** Bandeira pelo começo do número (só para mostrar; quem confirma é a Asaas). */
export function bandeiraDoCartao(numero: string): string {
  const d = soDigitos(numero);
  if (/^(4011(78|79)|43(1274|8935)|45(1416|7393|763(1|2))|50(4175|6699|67[0-7][0-9]|9[0-9]{3})|627780|63(6297|6368)|650(0(3[1-3]|[4-9][0-9])|4[0-9]{2}|5[0-2][0-9]|5(3[0-8]|4[1-9]|[5-8][0-9]|9[0-8]))|6516(5[2-9]|[6-7][0-9])|6550([0-1][0-9]|2[1-9]|[3-4][0-9]|5[0-8]))/.test(d)) return 'Elo';
  if (/^(606282|3841)/.test(d)) return 'Hipercard';
  if (/^3[47]/.test(d)) return 'Amex';
  if (/^4/.test(d)) return 'Visa';
  if (/^(5[1-5]|2(2[2-9]|[3-6]|7[01]|720))/.test(d)) return 'Mastercard';
  return 'Cartão';
}

// ---------------------------------------------------------------- o que fazer quando a pessoa escolhe ou muda
export interface ContratacaoAtual {
  id: string;
  tipo: 'assinatura' | 'avista';
  plano: PlanoId;
  prazo: PrazoId;
  extras: number;
  forma: FormaId;
  valor_mes: number;
  contrato_inicio: string | null;
  contrato_ate: string | null;
}
export interface EstadoAssinatura {
  situacao: 'teste' | 'ativa' | 'cortesia' | 'encerrada' | null;
  /** Plano pago agora (o do teste é Básico). */
  plano: PlanoId | null;
  pessoas_extras: number;
  valor_mensal: number | null;
  teste_ate: string | null;
  pago_ate: string | null;
  meses_contrato: number;
  contrato_inicio: string | null;
  contrato_ate: string | null;
  /** Contratação valendo na Asaas (assinatura que renova ou contrato à vista). */
  contratacao: ContratacaoAtual | null;
}
export type Decisao =
  | { acao: 'recusar'; motivo: string }
  | { acao: 'nada' }
  /**
   * Nova contratação na Asaas (assinatura ou boleto à vista) com a primeira cobrança em `vencimento`; a antiga sai depois.
   * contrato: 'novo' = o contrato de 12/24 meses começa na primeira cobrança paga; 'herdar' = continua o contrato atual;
   * 'nenhum' = mês a mês.
   */
  | { acao: 'nova'; vencimento: string; contrato: 'novo' | 'herdar' | 'nenhum' }
  /** Mesma assinatura na Asaas, só o valor das próximas cobranças muda (plano ou pessoas a menos, a partir da próxima). */
  | { acao: 'mudar_valor' }
  /**
   * Subir de plano (ou pôr gente) no meio do período pago: cobra agora só a diferença dos dias que faltam
   * (valor ≥ R$ 5). O plano novo vale quando a diferença for paga; depois as cobranças seguem pelo valor novo.
   * Diferença menor que R$ 5: libera na hora (liberarJa) e só as próximas cobranças mudam.
   */
  | { acao: 'diferenca'; valor: number; dias: number; liberarJa: boolean };

const ordemPlano = (p: PlanoId | null) => (p === 'pro' ? 2 : p === 'basico' ? 1 : 0);

/**
 * Regra das mudanças (Termos de Serviço, item 3). `hoje` = data de Brasília; `agora` = instante (ms).
 * `usarJa`: no teste, começar o plano já (cobra hoje) em vez de no fim do teste.
 */
export function decidir(estado: EstadoAssinatura, pedido: Escolha, hoje: string, agora: number, usarJa = false): Decisao {
  if (!escolhaValida(pedido)) return { acao: 'recusar', motivo: 'Escolha o plano, o prazo e a forma de pagamento.' };
  const c = estado.contratacao;
  const dataDe = (t: string | null) => (t ? dataEmBrasilia(t) : null);
  const futuro = (t: string | null) => !!t && Date.parse(t) > agora;
  const contratoAndando = estado.situacao === 'ativa' && estado.meses_contrato > 0 && futuro(estado.contrato_ate);
  const retaFinal = contratoAndando && diasEntre(hoje, dataDe(estado.contrato_ate)!) <= DIAS_RENOVAR_CONTRATO;
  const pagoAte = estado.situacao === 'ativa' && futuro(estado.pago_ate) ? dataDe(estado.pago_ate)! : null;

  // Teste grátis (ainda sem nada pago): qualquer mudança refaz a contratação; a primeira cobrança é no fim do teste.
  if (estado.situacao === 'teste' || estado.situacao === null || estado.situacao === 'cortesia' || estado.situacao === 'encerrada'
      || (estado.situacao === 'ativa' && !pagoAte && !contratoAndando)) {
    const fimTeste = estado.situacao === 'teste' && futuro(estado.teste_ate) ? dataDe(estado.teste_ate)! : null;
    const vencimento = usarJa || !fimTeste || fimTeste < hoje ? hoje : fimTeste;
    if (c && mesmaEscolha(c, pedido) && !usarJa && estado.situacao === 'teste') return { acao: 'nada' };
    return { acao: 'nova', vencimento, contrato: MESES[pedido.prazo] ? 'novo' : 'nenhum' };
  }

  // Daqui para baixo: assinatura ativa (paga até uma data, ou contrato andando).
  const atual: Escolha | null = c ? { plano: c.plano, prazo: c.prazo, extras: c.extras, forma: c.forma } : null;
  if (atual && mesmaEscolha(atual, pedido)) {
    // Mesma escolha no fim do contrato = renovar o contrato (preço do contrato de novo), a partir da próxima cobrança.
    if (retaFinal && MESES[pedido.prazo] > 0 && c!.contrato_ate && Date.parse(c!.contrato_ate) <= Date.parse(estado.contrato_ate!) + 86400000) {
      return { acao: 'nova', vencimento: pagoAte ?? hoje, contrato: 'novo' };
    }
    return { acao: 'nada' };
  }
  // Período pago acabou e a contratação caiu (ou não existe): contrata de novo, cobrando hoje.
  if (!c) {
    const venc = pagoAte ?? hoje;
    if (contratoAndando && MESES[pedido.prazo] === estado.meses_contrato) return { acao: 'nova', vencimento: venc, contrato: 'herdar' };
    if (contratoAndando && !retaFinal) {
      return { acao: 'recusar', motivo: `Seu contrato de ${estado.meses_contrato} meses vai até ${dataBr(dataDe(estado.contrato_ate)!)}. Para continuar nele, escolha o mesmo prazo.` };
    }
    return { acao: 'nova', vencimento: venc, contrato: MESES[pedido.prazo] ? 'novo' : 'nenhum' };
  }

  const sobe = ordemPlano(pedido.plano) > ordemPlano(c.plano) || (pedido.plano === c.plano && pedido.extras > c.extras);
  const desce = ordemPlano(pedido.plano) < ordemPlano(c.plano);
  const soPlanoOuPessoas = pedido.prazo === c.prazo && pedido.forma === c.forma;

  if (contratoAndando) {
    // No contrato: subir de plano ou pôr gente a qualquer hora, pelo preço do mesmo prazo, sem começar o contrato de novo.
    if (soPlanoOuPessoas && pedido.plano === c.plano && pedido.extras < c.extras) {
      return c.tipo === 'avista' && !retaFinal
        ? { acao: 'recusar', motivo: 'O contrato já está pago inteiro. Para diminuir as pessoas, espere a renovação.' }
        : { acao: 'mudar_valor' };
    }
    if (soPlanoOuPessoas && sobe && !desce) return diferenca(estado, c, pedido, hoje);
    if (!retaFinal) {
      if (desce) return { acao: 'recusar', motivo: `Do Pro para o Básico, só no fim do contrato (${dataBr(dataDe(estado.contrato_ate)!)}). Avisamos 30 dias antes.` };
      if (pedido.prazo !== c.prazo) return { acao: 'recusar', motivo: `Seu contrato de ${estado.meses_contrato} meses vai até ${dataBr(dataDe(estado.contrato_ate)!)}. Dá para mudar o prazo nos 30 dias antes do fim.` };
      // Outra forma de pagamento no meio do contrato: as parcelas que faltam seguem na forma nova (boleto: um por mês).
      if (c.tipo === 'avista') return { acao: 'recusar', motivo: 'O contrato já está pago inteiro no boleto. Dá para escolher outra forma para a renovação, nos 30 dias antes do fim.' };
      if (sobe || desce) return { acao: 'recusar', motivo: 'Mude uma coisa de cada vez: primeiro o plano, depois a forma de pagamento.' };
      return { acao: 'nova', vencimento: pagoAte ?? hoje, contrato: 'herdar' };
    }
    // Reta final do contrato: a escolha vale a partir da próxima cobrança, que é a do fim do contrato quando as
    // parcelas estão em dia (com parcela atrasada, começa hoje).
    if (sobe && soPlanoOuPessoas) return diferenca(estado, c, pedido, hoje);
    return { acao: 'nova', vencimento: pagoAte ?? hoje, contrato: MESES[pedido.prazo] ? 'novo' : 'nenhum' };
  }

  // Mês a mês, pago até `pagoAte`.
  if (soPlanoOuPessoas) {
    if (sobe && !desce) return diferenca(estado, c, pedido, hoje);
    return { acao: 'mudar_valor' };
  }
  if (sobe && pedido.forma !== c.forma) return { acao: 'recusar', motivo: 'Mude uma coisa de cada vez: primeiro o plano, depois a forma de pagamento.' };
  // Outro prazo (entrar num contrato) ou outra forma: começa na próxima cobrança.
  return { acao: 'nova', vencimento: pagoAte ?? hoje, contrato: MESES[pedido.prazo] ? 'novo' : 'nenhum' };
}

function diferenca(estado: EstadoAssinatura, c: ContratacaoAtual, pedido: Escolha, hoje: string): Decisao {
  const fim = estado.pago_ate ? dataEmBrasilia(estado.pago_ate) : hoje;
  const dias = Math.max(0, diasEntre(hoje, fim));
  const novo = valorMes(pedido.plano, pedido.prazo, pedido.extras, pedido.forma);
  const valor = deCentavos(Math.max(0, Math.round((centavos(novo) - centavos(c.valor_mes)) * dias / 30)));
  return { acao: 'diferenca', valor, dias, liberarJa: valor < VALOR_MINIMO };
}

// ---------------------------------------------------------------- Asaas
/** Situações de cobrança da Asaas que contam como paga. */
export const PAGA = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH', 'DUNNING_RECEIVED'];
/** Situações que desfazem um pagamento (estorno, contestação). */
export const DESFEITA = ['REFUNDED', 'REFUND_REQUESTED', 'REFUND_IN_PROGRESS', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL'];
export const formaDaAsaas = (billingType: unknown): FormaId | null =>
  billingType === 'CREDIT_CARD' ? 'cartao' : billingType === 'PIX' ? 'pix' : billingType === 'BOLETO' ? 'boleto' : null;
export const billingType = (f: FormaId) => (f === 'cartao' ? 'CREDIT_CARD' : f === 'pix' ? 'PIX' : 'BOLETO');

/** Descrição curta que aparece na fatura e no boleto (até 500 letras na Asaas). */
export function descricaoCobranca(e: Escolha, tipo: 'assinatura' | 'avista' | 'diferenca' | 'saida'): string {
  const plano = `BoiForteApp ${NOME_PLANO[e.plano]}`;
  const pessoas = e.extras ? ` + ${e.extras} pessoa${e.extras > 1 ? 's' : ''} a mais` : '';
  if (tipo === 'diferenca') return `${plano}${pessoas}: diferença dos dias que faltam do período pago`;
  if (tipo === 'saida') return 'BoiForteApp: saída antes do fim do contrato (Termos de Serviço, item 3)';
  if (tipo === 'avista') return `${plano}${pessoas}: contrato de ${MESES[e.prazo]} meses, pago à vista`;
  return MESES[e.prazo] ? `${plano}${pessoas}: contrato de ${MESES[e.prazo]} meses (parcela mensal)` : `${plano}${pessoas}: mês a mês`;
}
