// Simulação ("E se...") e simulador de compra (mesmas fórmulas da aba SIMULADOR da planilha).
import { arrobas } from './calc';

export interface EntradaSimulador {
  pesoEntrada: number; // kg
  precoCompra: number; // R$/cab
  dias: number;
  precoArroba: number; // R$/@ de venda
  custoKgSuplemento: number; // R$/kg
  consumoPctPV: number; // fração (0,003 = 0,3%)
  gmd: number; // kg/dia
  rendimento: number; // fração
  maoObraMes: number; // R$/cab/mês
  outrosCab: number; // R$/cab no período
  oportunidadeMes: number; // fração ao mês
}

export interface ResultadoSimulador {
  pesoFinal: number; ganho: number; consumoDia: number; consumoTotal: number; custoSuplemento: number; custoMaoObra: number;
  custoOportunidade: number; custoTotal: number; arrobasCompra: number; arrobasVenda: number; arrobasProduzidas: number;
  custoArrobaProduzida: number | null; valorVenda: number; lucro: number; margemCusto: number; margemReceita: number; margemMes: number;
  agioPorArroba: number | null; agioPct: number | null; breakEvenVenda: number | null; breakEvenCompra: number;
  /** R$/cab pagos acima do valor das @ do animal ao preço da @ de venda (negativo = comprou abaixo). */
  agioTotal: number;
  /** @ de carcaça que o animal precisa ganhar só para devolver o ágio (0 se não teve ágio). */
  arrobasPagarAgio: number;
  /** Mesmo número em kg de peso vivo. */
  kgPagarAgio: number;
  /** GMD que só paga o ágio dentro dos dias da simulação (sem contar os outros custos). */
  gmdPagarAgio: number;
  /** Dias para pagar o ágio com o GMD esperado (null se o GMD é zero). */
  diasPagarAgio: number | null;
  /** GMD mínimo para empatar: paga o ágio e todos os custos (null se nenhum GMD paga). */
  gmdEmpate: number | null;
  /** @ que o animal precisa ganhar no período para empatar (ágio + custos). */
  arrobasEmpate: number | null;
}

type Base = Omit<ResultadoSimulador, 'agioTotal' | 'arrobasPagarAgio' | 'kgPagarAgio' | 'gmdPagarAgio' | 'diasPagarAgio' | 'gmdEmpate' | 'arrobasEmpate'>;

/**
 * Ágio na compra e o ganho mínimo para pagá-lo.
 * ágio (R$/cab) = preço pago − @ do animal na compra × preço da @ de venda
 * @ para pagar o ágio = ágio ÷ preço da @; kg de peso vivo = @ × 15 ÷ rendimento; GMD = kg ÷ dias.
 * GMD de empate: o lucro é uma reta no GMD (peso, consumo e venda sobem juntos), então
 * GMD = −lucro(0) ÷ (lucro(1) − lucro(0)). Se a reta não sobe, cada kg ganho custa mais do que vale.
 */
export function simularCompra(e: EntradaSimulador): ResultadoSimulador {
  const r = calcularCompra(e);
  const agioTotal = e.precoCompra - r.arrobasCompra * e.precoArroba;
  const arrobasPagarAgio = e.precoArroba > 0 ? Math.max(0, agioTotal) / e.precoArroba : 0;
  const kgPagarAgio = e.rendimento > 0 ? (arrobasPagarAgio * 15) / e.rendimento : 0;
  const gmdPagarAgio = e.dias > 0 ? kgPagarAgio / e.dias : 0;
  const diasPagarAgio = e.gmd > 0 ? Math.ceil(kgPagarAgio / e.gmd) : null;
  const l0 = calcularCompra({ ...e, gmd: 0 }).lucro;
  const inclinacao = calcularCompra({ ...e, gmd: 1 }).lucro - l0;
  const gmdEmpate = inclinacao > 0 && e.dias > 0 ? Math.max(0, -l0 / inclinacao) : null;
  const arrobasEmpate = gmdEmpate == null ? null : arrobas(gmdEmpate * e.dias, e.rendimento);
  return { ...r, agioTotal, arrobasPagarAgio, kgPagarAgio, gmdPagarAgio, diasPagarAgio, gmdEmpate, arrobasEmpate };
}

function calcularCompra(e: EntradaSimulador): Base {
  const pesoFinal = e.pesoEntrada + e.gmd * e.dias;
  const ganho = pesoFinal - e.pesoEntrada;
  const consumoDia = ((e.pesoEntrada + pesoFinal) / 2) * e.consumoPctPV;
  const consumoTotal = consumoDia * e.dias;
  const custoSuplemento = consumoTotal * e.custoKgSuplemento;
  const custoMaoObra = e.maoObraMes * (e.dias / 30);
  const meses = e.dias / 30;
  const custoOportunidade = (e.precoCompra + (custoSuplemento + custoMaoObra + e.outrosCab) / 2) * e.oportunidadeMes * meses;
  const custoTotal = e.precoCompra + custoSuplemento + custoMaoObra + e.outrosCab + custoOportunidade;
  const arrobasCompra = arrobas(e.pesoEntrada, e.rendimento);
  const arrobasVenda = arrobas(pesoFinal, e.rendimento);
  const arrobasProduzidas = arrobasVenda - arrobasCompra;
  const valorVenda = arrobasVenda * e.precoArroba;
  const lucro = valorVenda - custoTotal;
  const precoArrobaCompra = arrobasCompra > 0 ? e.precoCompra / arrobasCompra : null;
  // break-even de compra: preço máximo de compra com lucro zero (resolvido para a fórmula acima)
  const fatorOp = e.oportunidadeMes * meses;
  const operacional = custoSuplemento + custoMaoObra + e.outrosCab;
  const breakEvenCompra = (valorVenda - operacional - (operacional / 2) * fatorOp) / (1 + fatorOp);
  return {
    pesoFinal, ganho, consumoDia, consumoTotal, custoSuplemento, custoMaoObra, custoOportunidade, custoTotal,
    arrobasCompra, arrobasVenda, arrobasProduzidas,
    custoArrobaProduzida: arrobasProduzidas > 0 ? (custoTotal - e.precoCompra) / arrobasProduzidas : null,
    valorVenda, lucro,
    margemCusto: custoTotal ? lucro / custoTotal : 0,
    margemReceita: valorVenda ? lucro / valorVenda : 0,
    margemMes: custoTotal && e.dias ? lucro / custoTotal / meses : 0,
    agioPorArroba: precoArrobaCompra != null ? precoArrobaCompra - e.precoArroba : null,
    agioPct: precoArrobaCompra != null && e.precoArroba ? precoArrobaCompra / e.precoArroba - 1 : null,
    breakEvenVenda: arrobasVenda > 0 ? custoTotal / arrobasVenda : null,
    breakEvenCompra,
  };
}

/** E se o GMD mudar: quantos dias antecipa (ou atrasa) a saída e quanto economiza de custo diário. */
export function seMudarGmd(pesoAtual: number, pesoAlvo: number, gmdAtual: number, gmdNovo: number, custoDiaCab: number) {
  if (!(gmdAtual > 0) || !(gmdNovo > 0) || pesoAtual >= pesoAlvo) return null;
  const diasAtual = Math.ceil((pesoAlvo - pesoAtual) / gmdAtual);
  const diasNovo = Math.ceil((pesoAlvo - pesoAtual) / gmdNovo);
  return { diasAtual, diasNovo, antecipa: diasAtual - diasNovo, economiaCab: (diasAtual - diasNovo) * custoDiaCab };
}

/**
 * E se eu segurar o lote mais X dias com a @ travada: retorno por cabeça frente a vender hoje.
 * retorno = (peso futuro × rend ÷ 15 × @ travada) − (peso hoje × rend ÷ 15 × @ hoje) − custo diário × dias
 */
export function seSegurar(p: { pesoHoje: number; gmd: number; dias: number; rendimento: number; arrobaHoje: number; arrobaTravada: number; custoDiaCab: number }) {
  const pesoFuturo = p.pesoHoje + p.gmd * p.dias;
  const receitaHoje = arrobas(p.pesoHoje, p.rendimento) * p.arrobaHoje;
  const receitaFutura = arrobas(pesoFuturo, p.rendimento) * p.arrobaTravada;
  const custo = p.custoDiaCab * p.dias;
  return { pesoFuturo, arrobasGanhas: arrobas(pesoFuturo - p.pesoHoje, p.rendimento), receitaHoje, receitaFutura, custo, retornoCab: receitaFutura - receitaHoje - custo };
}
