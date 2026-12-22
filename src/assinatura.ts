// Assinatura: planos, teste grátis e os avisos antes do fim do teste e de cada renovação.
// Quem decide a situação é o servidor (minha_assinatura); aqui só se escreve o aviso em português simples.
// Os preços e regras têm de bater com os Termos de Serviço (src/legal/termos-de-servico.md; o teste legal.test.ts confere).
import type { AssinaturaServidor, CobrancaFeita } from './nuvem/cliente';
import {
  dataBr, dataEmBrasilia, decidir, ESCOLHA_PADRAO, escolhaValida, FOLGA_DIAS, MESES, NOME_FORMA, NOME_PLANO, orcamento, PAGA, somarDias,
  type Escolha, type EstadoAssinatura, type FormaId,
} from '../supabase/functions/_shared/cobranca';

export const DIAS_TESTE = 30;
export const DIAS_DESISTIR = 7;
/** Avisar a partir de quantos dias antes do fim do teste e da renovação. */
export const DIAS_AVISO = 7;

/** Prazos: mês a mês (sem fidelidade) ou contrato de 12 ou 24 meses com preço menor (Termos de Serviço, itens 2 e 3). */
export type Prazo = 'mensal' | 'm12' | 'm24';
export const PRAZOS: { id: Prazo; meses: 0 | 12 | 24; nome: string }[] = [
  { id: 'mensal', meses: 0, nome: 'Mês a mês' },
  { id: 'm12', meses: 12, nome: '12 meses' },
  { id: 'm24', meses: 24, nome: '24 meses' },
];
export interface Plano { id: 'basico' | 'pro'; nome: string; precos: Record<Prazo, number>; inclui: string }
export const PLANOS: Plano[] = [
  { id: 'basico', nome: 'Básico', precos: { mensal: 59.9, m12: 49.9, m24: 39.9 }, inclui: 'Todas as funções de gestão, nuvem e equipe com 2 pessoas (você + 1). Sem inteligência artificial.' },
  { id: 'pro', nome: 'Pro', precos: { mensal: 109.9, m12: 99.9, m24: 89.9 }, inclui: 'Tudo do Básico, mais leitura por foto (150 por mês) e o Consultor por voz. 2 pessoas (você + 1).' },
];
/** Avisar o fim do contrato a partir de quantos dias antes. */
export const DIAS_AVISO_CONTRATO = 30;
/** Custo de saída de um contrato (mesma conta do servidor, bf_privado.custo_saida): d × k × (n − k) ÷ n. */
export function custoSaida(descontoMes: number, parcelasPagas: number, meses: number): number {
  const k = Math.min(Math.max(parcelasPagas, 0), meses);
  return meses > 0 && descontoMes > 0 ? Math.round(descontoMes * k * (meses - k) / meses * 100) / 100 : 0;
}
/** O maior custo de saída de cada contrato (no meio dele), igual para os dois planos. */
export function custoSaidaMaximo(meses: 12 | 24): number {
  const p = PLANOS[0];
  const d = p.precos.mensal - p.precos[meses === 12 ? 'm12' : 'm24'];
  return custoSaida(d, meses / 2, meses);
}
export const PRECO_PESSOA_A_MAIS = 14.9;
export const nomePlano = (p: string | null | undefined) => PLANOS.find((x) => x.id === p)?.nome ?? 'BoiForteApp';

export const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');

/** Data no horário de Brasília (AAAA-MM-DD). */
export function dataBrasil(iso: string | number | Date): string {
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}
/** dd/mm, como a pessoa fala. */
export function diaMes(iso: string): string {
  const [, m, d] = dataBrasil(iso).split('-');
  return `${d}/${m}`;
}
/** Dias que faltam até a data (contando dias do calendário de Brasília). 0 = é hoje; negativo = já passou. */
export function diasAte(iso: string, agora: number): number {
  const a = Date.parse(dataBrasil(iso) + 'T12:00:00Z');
  const b = Date.parse(dataBrasil(agora) + 'T12:00:00Z');
  return Math.round((a - b) / 86400000);
}
const emDias = (d: number) => (d <= 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`);

export type TipoAviso = 'fim_teste' | 'teste_acabou' | 'renovacao' | 'fim_assinatura' | 'fim_contrato';
export interface AvisoAssinatura { tipo: TipoAviso; nivel: 'atencao' | 'ruim'; titulo: string; texto: string; referencia: string }

/**
 * O aviso que o Início mostra (ou nada). Vale para quem paga: quem é da equipe de uma fazenda usa o plano dela.
 * Teste: a partir de 7 dias antes do fim. Assinatura: 7 dias antes de cada cobrança e 30 dias antes do fim do contrato
 * (Termos de Serviço, itens 3 e 6).
 */
export function avisoDaAssinatura(a: AssinaturaServidor | null | undefined, agora: number): AvisoAssinatura | null {
  if (!a?.situacao || a.situacao === 'cortesia' || a.situacao === 'encerrada') return null;
  if (a.situacao === 'teste') {
    if (a.coberta_por || !a.teste_ate) return null;
    const d = diasAte(a.teste_ate, agora);
    if (d > DIAS_AVISO) return null;
    const ref = dataBrasil(a.teste_ate);
    const depois = planoDepoisDoTeste(a);
    if (Date.parse(a.teste_ate) > agora) {
      return {
        tipo: 'fim_teste', nivel: 'atencao', referencia: ref,
        titulo: `Seu teste grátis termina ${emDias(d)} (${diaMes(a.teste_ate)})`,
        texto: depois
          ? `Nesse dia começa o plano ${depois}. Para mudar o plano ou cancelar sem custo, toque aqui antes dessa data.`
          : 'Nada é cobrado sozinho. Para continuar usando depois, escolha um plano. Toque para ver.',
      };
    }
    if (depois && Date.parse(a.teste_ate) + FOLGA_DIAS * 86400000 > agora) {
      return {
        tipo: 'teste_acabou', nivel: 'ruim', referencia: ref,
        titulo: 'O primeiro pagamento ainda não entrou',
        texto: `O teste grátis acabou em ${diaMes(a.teste_ate)}. Pague em até ${FOLGA_DIAS} dias para não parar. Toque para ver.`,
      };
    }
    return {
      tipo: 'teste_acabou', nivel: 'ruim', referencia: ref,
      titulo: 'Seu teste grátis terminou',
      texto: 'Seus dados continuam guardados. Para continuar lançando e usar a nuvem com a equipe, escolha um plano. Toque para ver.',
    };
  }
  // ativa
  const valor = a.valor_mensal != null ? reais(Number(a.valor_mensal)) : null;
  // fim do contrato: 30 dias antes
  if (a.meses_contrato && a.contrato_ate && Date.parse(a.contrato_ate) > agora && diasAte(a.contrato_ate, agora) <= DIAS_AVISO_CONTRATO) {
    const dc = diasAte(a.contrato_ate, agora);
    const depois = a.valor_sem_contrato != null ? ` por ${reais(Number(a.valor_sem_contrato))} por mês` : '';
    return {
      tipo: 'fim_contrato', nivel: 'atencao', referencia: dataBrasil(a.contrato_ate),
      titulo: `Seu contrato de ${a.meses_contrato} meses termina ${emDias(dc)} (${diaMes(a.contrato_ate)})`,
      texto: a.renovacao_automatica
        ? `Depois, a assinatura continua mês a mês${depois}, sem fidelidade. Para manter o preço menor, renove o contrato. Toque para ver.`
        : 'A renovação está desligada: depois dessa data nada mais será cobrado. Toque para ver.',
    };
  }
  if (!a.pago_ate) return null;
  const d = diasAte(a.pago_ate, agora);
  if (d > DIAS_AVISO) return null;
  const ref = dataBrasil(a.pago_ate);
  const noContrato = !!a.contrato_ate && Date.parse(a.contrato_ate) > Date.parse(a.pago_ate) + 86400000;
  if (Date.parse(a.pago_ate) > agora) {
    if (noContrato) {
      return {
        tipo: 'renovacao', nivel: 'atencao', referencia: ref,
        titulo: `Próxima parcela do contrato ${emDias(d)} (${diaMes(a.pago_ate)})`,
        texto: `${valor ? `Vamos cobrar ${valor} do plano ${nomePlano(a.plano)}.` : `Vamos cobrar a parcela do plano ${nomePlano(a.plano)}.`} Toque para ver o contrato.`,
      };
    }
    if (a.renovacao_automatica) {
      return {
        tipo: 'renovacao', nivel: 'atencao', referencia: ref,
        titulo: `Sua assinatura renova ${emDias(d)} (${diaMes(a.pago_ate)})`,
        texto: `${valor ? `Vamos cobrar ${valor} do plano ${nomePlano(a.plano)}.` : `Vamos cobrar o plano ${nomePlano(a.plano)}.`} Se não quiser renovar, toque aqui e cancele, sem multa.`,
      };
    }
    return {
      tipo: 'fim_assinatura', nivel: 'atencao', referencia: ref,
      titulo: `Sua assinatura termina ${emDias(d)} (${diaMes(a.pago_ate)})`,
      texto: 'A renovação está desligada: nada será cobrado. Para continuar, toque aqui e ligue de novo.',
    };
  }
  return {
    tipo: 'fim_assinatura', nivel: 'ruim', referencia: ref,
    titulo: a.renovacao_automatica ? 'O pagamento da assinatura não entrou' : 'Sua assinatura terminou',
    texto: 'Seus dados continuam guardados. Toque para ver como continuar.',
  };
}

/** Pode desistir com reembolso total? (até 7 dias depois da primeira cobrança ou do começo do contrato, CDC art. 49) */
export function podeDesistir(a: AssinaturaServidor | null | undefined, agora: number): boolean {
  if (a?.situacao !== 'ativa') return false;
  const ate = (iso: string | null | undefined) => !!iso && agora <= Date.parse(iso) + DIAS_DESISTIR * 86400000;
  return ate(a.primeira_cobranca_em) || ate(a.contrato_inicio);
}
/** Contrato de 12 ou 24 meses ainda em andamento? */
export const emContrato = (a: AssinaturaServidor | null | undefined, agora: number) =>
  !!a && a.situacao === 'ativa' && !!a.meses_contrato && !!a.contrato_ate && Date.parse(a.contrato_ate) > agora;

/** Como a assinatura está, em uma frase (tela Minha assinatura). */
export function situacaoEmPalavras(a: AssinaturaServidor | null | undefined, agora: number): { titulo: string; texto: string; nivel: 'bom' | 'atencao' | 'ruim' } {
  if (!a?.situacao) {
    return a?.coberta_por
      ? { titulo: `Você usa o plano da fazenda ${a.coberta_por}`, texto: 'Quem paga é o dono da fazenda. Você não precisa assinar.', nivel: 'bom' }
      : { titulo: 'Assinatura ainda não encontrada', texto: 'Ela aparece depois que você aceita os termos com internet.', nivel: 'atencao' };
  }
  if (a.coberta_por && a.situacao === 'teste') {
    return { titulo: `Você usa o plano da fazenda ${a.coberta_por}`, texto: 'Quem paga é o dono da fazenda. Você não precisa assinar.', nivel: 'bom' };
  }
  switch (a.situacao) {
    case 'cortesia': return { titulo: 'Acesso liberado (cortesia)', texto: 'Sua conta não tem cobrança.', nivel: 'bom' };
    case 'encerrada': return { titulo: 'Assinatura encerrada', texto: 'Seus dados continuam guardados. Para voltar a usar tudo, escolha um plano.', nivel: 'ruim' };
    case 'teste': {
      if (!a.teste_ate) return { titulo: 'Teste grátis', texto: '', nivel: 'bom' };
      const d = diasAte(a.teste_ate, agora);
      const depois = planoDepoisDoTeste(a);
      return Date.parse(a.teste_ate) > agora
        ? { titulo: `Teste grátis: ${d <= 0 ? 'último dia' : d === 1 ? 'falta 1 dia' : `faltam ${d} dias`}`,
            texto: depois ? `Vai até ${diaMes(a.teste_ate)}. Depois começa o plano ${depois}. Nada é cobrado antes; avisamos 7 dias antes.` : `Vai até ${diaMes(a.teste_ate)}. Nada é cobrado sozinho.`,
            nivel: d <= DIAS_AVISO ? 'atencao' : 'bom' }
        : { titulo: 'O teste grátis terminou', texto: `Acabou em ${diaMes(a.teste_ate)}. Seus dados continuam guardados.`, nivel: 'ruim' };
    }
    case 'ativa': {
      const contrato = emContrato(a, agora) ? `, contrato de ${a.meses_contrato} meses` : '';
      const plano = `Plano ${nomePlano(a.plano)}${contrato}${a.pessoas_extras ? ` + ${a.pessoas_extras} pessoa(s) a mais` : ''}`;
      const valor = a.valor_mensal != null ? ` (${reais(Number(a.valor_mensal))} por mês)` : '';
      if (!a.pago_ate) return { titulo: plano, texto: `Assinatura ativa${valor}.`, nivel: 'bom' };
      if (Date.parse(a.pago_ate) <= agora) {
        const ate = a.vai_cobrar ? Date.parse(a.pago_ate) + FOLGA_DIAS * 86400000 : 0;
        return ate > agora
          ? { titulo: plano, texto: `O pagamento de ${diaMes(a.pago_ate)} ainda não entrou. Pague até ${diaMes(new Date(ate).toISOString())} para não parar.`, nivel: 'ruim' }
          : { titulo: plano, texto: `O período pago acabou em ${diaMes(a.pago_ate)}.`, nivel: 'ruim' };
      }
      if (contrato) {
        return { titulo: plano, texto: `Ativa${valor}. Próxima parcela em ${diaMes(a.pago_ate)}; o contrato vai até ${new Date(a.contrato_ate!).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. Avisamos 7 dias antes de cada cobrança.`, nivel: 'bom' };
      }
      return a.renovacao_automatica
        ? { titulo: plano, texto: `Ativa${valor}. Próxima cobrança em ${diaMes(a.pago_ate)}; avisamos 7 dias antes.`, nivel: 'bom' }
        : { titulo: plano, texto: `Renovação desligada: você usa até ${diaMes(a.pago_ate)} e nada mais é cobrado.`, nivel: 'atencao' };
    }
  }
}

// ---------- guardado no celular (para mostrar sem internet) ----------
const CHAVE = 'boiforte-assinatura';
const CHAVE_AVISOS = 'boiforte-avisos-assinatura';

export function assinaturaGuardada(usuario: string): AssinaturaServidor | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? 'null');
    return v?.usuario === usuario ? (v.a as AssinaturaServidor) : null;
  } catch { return null; }
}
export function guardarAssinatura(usuario: string, a: AssinaturaServidor) {
  try { localStorage.setItem(CHAVE, JSON.stringify({ usuario, a })); } catch { /* sem armazenamento */ }
}
/** Aviso já registrado no servidor (para não pedir de novo a cada abertura do Início). */
export function avisoJaRegistrado(chave: string): boolean {
  try { return (JSON.parse(localStorage.getItem(CHAVE_AVISOS) ?? '[]') as string[]).includes(chave); } catch { return false; }
}
export function marcarAvisoRegistrado(chave: string) {
  try {
    const l = (JSON.parse(localStorage.getItem(CHAVE_AVISOS) ?? '[]') as string[]).filter((x) => x !== chave);
    localStorage.setItem(CHAVE_AVISOS, JSON.stringify([...l, chave].slice(-30)));
  } catch { /* sem armazenamento */ }
}

// ---------- cobrança pela Asaas (só para mostrar; quem decide é a função "pagamento") ----------

/** "Básico de 24 meses: R$ 39,90 no cartão final 1234", do que ficou cadastrado no teste (ou null sem forma de pagamento). */
export function planoDepoisDoTeste(a: AssinaturaServidor | null | undefined): string | null {
  const c = a?.contratacao;
  if (!a?.pagamento_configurado_em || !c) return null;
  const e: Escolha = { plano: c.plano, prazo: c.prazo, extras: c.extras, forma: c.forma };
  if (!escolhaValida(e)) return null;
  const o = orcamento(e);
  const quanto = o.avista ? `${reais(o.valorCobranca)} (um boleto só com os ${MESES[e.prazo]} meses)` : `${reais(o.valorMes)} por mês`;
  return `${nomeDaEscolha(e)}: ${quanto}, ${noPagamento(e.forma, a)}`;
}

/** "Básico de 24 meses", "Pro mês a mês", com as pessoas a mais. */
export function nomeDaEscolha(e: Pick<Escolha, 'plano' | 'prazo' | 'extras'>): string {
  const pessoas = e.extras ? ` + ${e.extras} ${e.extras === 1 ? 'pessoa' : 'pessoas'} a mais` : '';
  return `${NOME_PLANO[e.plano]} ${MESES[e.prazo] ? `de ${MESES[e.prazo]} meses` : 'mês a mês'}${pessoas}`;
}

/** "no cartão Visa final 1234", "no Pix Automático", "no boleto". */
export function noPagamento(forma: FormaId, a?: Pick<AssinaturaServidor, 'cartao_final' | 'cartao_bandeira'> | null): string {
  if (forma === 'cartao') return a?.cartao_final ? `no cartão ${a.cartao_bandeira && a.cartao_bandeira !== 'Cartão' ? `${a.cartao_bandeira} ` : ''}final ${a.cartao_final}` : 'no cartão de crédito';
  return forma === 'pix' ? 'no Pix Automático' : 'no boleto';
}

/** Forma de pagamento cadastrada, para a tela Minha assinatura. */
export function formaEmPalavras(a: AssinaturaServidor | null | undefined): string | null {
  const f = a?.contratacao?.forma ?? a?.forma_pagamento;
  if (!f) return null;
  if (f === 'cartao') return a?.cartao_final ? `Cartão ${a.cartao_bandeira && a.cartao_bandeira !== 'Cartão' ? `${a.cartao_bandeira} ` : ''}final ${a.cartao_final}` : 'Cartão de crédito';
  if (f === 'pix') {
    return a?.pix_automatico === 'ACTIVE' ? 'Pix Automático: autorizado no seu banco, o Pix sai sozinho em cada vencimento'
      : 'Pix Automático: ao pagar o próximo Pix pelo QR Code, o banco pergunta se quer deixar automático';
  }
  return a?.contratacao?.tipo === 'avista' ? 'Boleto à vista (contrato inteiro num boleto só)' : 'Boleto (um por mês)';
}

/** O estado da assinatura, do jeito que a regra de mudanças (decidir) entende. */
export function estadoDoApp(a: AssinaturaServidor | null | undefined): EstadoAssinatura {
  const c = a?.contratacao;
  return {
    situacao: a?.situacao ?? null,
    plano: a?.plano ?? null,
    pessoas_extras: Number(a?.pessoas_extras ?? 0),
    valor_mensal: a?.valor_mensal == null ? null : Number(a.valor_mensal),
    teste_ate: a?.teste_ate ?? null,
    pago_ate: a?.pago_ate ?? null,
    meses_contrato: Number(a?.meses_contrato ?? 0),
    contrato_inicio: a?.contrato_inicio ?? null,
    contrato_ate: a?.contrato_ate ?? null,
    contratacao: c && (c.tipo === 'assinatura' || c.tipo === 'avista')
      ? { id: '', tipo: c.tipo, plano: c.plano, prazo: c.prazo, extras: Number(c.extras ?? 0), forma: c.forma, valor_mes: Number(c.valor_mes),
          contrato_inicio: c.contrato_inicio, contrato_ate: c.contrato_ate }
      : null,
  };
}

/** Escolha que já vem marcada: a contratação atual, o que ficou escolhido, ou o Básico de 24 meses no cartão. */
export function escolhaInicial(a: AssinaturaServidor | null | undefined, pedida?: Partial<Escolha>): Escolha {
  const c = a?.contratacao;
  const salva: Partial<Escolha> = c
    ? { plano: c.plano, prazo: c.prazo, extras: Number(c.extras ?? 0), forma: c.forma }
    : { plano: a?.plano_escolhido, prazo: a?.prazo_escolhido, extras: a?.extras_escolhidas ?? a?.pessoas_extras ?? undefined, forma: a?.forma_pagamento ?? undefined };
  const junta = (x: Partial<Escolha>, y: Partial<Escolha> | undefined): Escolha => {
    const e = { ...x, ...Object.fromEntries(Object.entries(y ?? {}).filter(([, v]) => v != null)) } as Escolha;
    return escolhaValida(e) ? e : { ...ESCOLHA_PADRAO };
  };
  const base = junta(ESCOLHA_PADRAO, salva);
  return junta(base, pedida);
}

export interface Previa {
  /** Pode confirmar? */
  pode: boolean;
  /** Por que não pode (recusa da regra, ou "já está assim"). */
  motivo?: string;
  /** Quanto sai hoje (0 = nada hoje). */
  hoje: number;
  /** Data (AAAA-MM-DD) da primeira cobrança, quando é uma contratação nova. */
  primeira?: string;
  linhas: string[];
  acao: ReturnType<typeof decidir>['acao'];
}

/**
 * O que vai acontecer com a escolha, em frases (o resumo antes de confirmar). Mesma regra da função "pagamento"
 * (decidir em _shared/cobranca.ts); se o servidor discordar, vale o servidor.
 * cartaoNovo: a pessoa digitou outro cartão (mesmo sem mudar o plano, dá para confirmar a troca).
 */
export function previaDaEscolha(a: AssinaturaServidor | null | undefined, e: Escolha, agora: number, usarJa = false, cartaoNovo = false): Previa {
  const hoje = dataEmBrasilia(agora);
  const d = decidir(estadoDoApp(a), e, hoje, agora, usarJa);
  const o = orcamento(e);
  const forma = noPagamento(e.forma, cartaoNovo ? null : a);
  const todoMes = o.avista
    ? `Um boleto só de ${reais(o.valorCobranca)} com os ${MESES[e.prazo]} meses (${reais(o.valorMes)} por mês).`
    : `${reais(o.valorMes)} por mês ${forma}, com renovação automática.`;
  const contrato = MESES[e.prazo]
    ? `Contrato de ${MESES[e.prazo]} meses: o preço não muda até o fim. No fim, continua mês a mês por ${reais(o.valorSemContratoMes)}, com aviso 30 dias antes.`
    : 'Mês a mês, sem fidelidade: cancela quando quiser, sem multa.';
  const economia = o.economiaForma > 0 ? `Você economiza ${reais(o.economiaForma)} ${o.avista ? 'no boleto' : 'por mês'} com os ${e.forma === 'pix' ? '5% do Pix' : '5% do boleto'}.` : null;
  const so = (x: (string | null | false | undefined)[]) => x.filter((l): l is string => !!l);
  switch (d.acao) {
    case 'recusar': return { pode: false, motivo: d.motivo, hoje: 0, linhas: [], acao: d.acao };
    case 'nada':
      return cartaoNovo && e.forma === 'cartao'
        ? { pode: true, hoje: 0, linhas: ['O plano fica como está. Só troca o cartão das próximas cobranças.'], acao: d.acao }
        : { pode: false, motivo: 'Já está assim: nada muda.', hoje: 0, linhas: [], acao: d.acao };
    case 'nova': {
      const agoraJa = d.vencimento <= hoje;
      const teste = a?.situacao === 'teste' && !agoraJa;
      const primeiro = agoraJa
        ? `Hoje: ${reais(o.valorCobranca)} ${e.forma === 'cartao' ? forma : e.forma === 'pix' ? 'no Pix' : 'no boleto'}.${e.forma === 'boleto' ? ' O plano começa quando o banco confirmar o pagamento (até 3 dias úteis).' : ''}`
        : `Hoje: R$ 0,00. ${teste ? `Nada é cobrado no teste grátis. ` : ''}Primeira cobrança em ${dataBr(d.vencimento)}: ${reais(o.valorCobranca)}.`;
      const herda = d.contrato === 'herdar' && a?.contrato_ate
        ? `Seu contrato continua até ${new Date(a.contrato_ate).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}, com as parcelas que faltam nesta forma de pagamento.` : null;
      return {
        pode: true, hoje: agoraJa ? o.valorCobranca : 0, primeira: d.vencimento, acao: d.acao,
        linhas: so([primeiro, todoMes, herda ?? contrato, economia, teste ? 'Avisamos 7 dias antes da primeira cobrança. Até lá, muda ou cancela sem custo.' : null]),
      };
    }
    case 'mudar_valor': {
      const quando = a?.pago_ate ? ` a partir da próxima cobrança, em ${diaMes(a.pago_ate)}` : ' a partir da próxima cobrança';
      return { pode: true, hoje: 0, acao: d.acao, linhas: so([`O plano novo custa ${o.avista ? reais(o.valorCobranca) : `${reais(o.valorMes)} por mês`}${quando}. Hoje não é cobrado nada.`]) };
    }
    case 'diferenca':
      return d.liberarJa
        ? { pode: true, hoje: 0, acao: d.acao, linhas: [`O plano ${NOME_PLANO[e.plano]} vale na hora, sem cobrança hoje. O valor novo (${reais(o.valorMes)} por mês) entra na próxima cobrança.`] }
        : { pode: true, hoje: d.valor, acao: d.acao,
            linhas: so([`Hoje: ${reais(d.valor)}, a diferença dos ${d.dias} dias que faltam do período já pago.`,
              `O plano ${NOME_PLANO[e.plano]} vale assim que a diferença for paga. Depois, ${reais(o.valorMes)} por mês ${forma}.`]) };
  }
}

/** Situação de uma cobrança da Asaas em português. */
export function situacaoDaCobranca(c: Pick<CobrancaFeita, 'situacao' | 'vencimento'>, agora: number): { texto: string; nivel: 'bom' | 'atencao' | 'ruim' | 'mudo' } {
  const s = c.situacao;
  if (PAGA.includes(s)) return { texto: 'Paga', nivel: 'bom' };
  if (s === 'REFUNDED') return { texto: 'Devolvida', nivel: 'mudo' };
  if (s === 'REFUND_REQUESTED' || s === 'REFUND_IN_PROGRESS') return { texto: 'Devolução pedida', nivel: 'mudo' };
  if (s.startsWith('CHARGEBACK') || s === 'AWAITING_CHARGEBACK_REVERSAL') return { texto: 'Contestada no cartão', nivel: 'ruim' };
  if (s === 'AWAITING_RISK_ANALYSIS') return { texto: 'Em análise pelo cartão', nivel: 'atencao' };
  if (s === 'OVERDUE' || (s === 'PENDING' && c.vencimento < dataEmBrasilia(agora))) return { texto: 'Vencida', nivel: 'ruim' };
  if (s === 'PENDING') return { texto: c.vencimento === dataEmBrasilia(agora) ? 'Vence hoje' : `Vence em ${dataBr(c.vencimento)}`, nivel: 'atencao' };
  if (s === 'DUNNING_REQUESTED') return { texto: 'Em cobrança', nivel: 'ruim' };
  return { texto: 'Cancelada', nivel: 'mudo' };
}

/** Até quando dá para pagar uma cobrança vencida sem a assinatura parar (Termos de Serviço, item 5). */
export const pagarAte = (vencimento: string) => somarDias(vencimento, FOLGA_DIAS);

// Máscaras dos campos (só para ler melhor; quem confere é a função "pagamento").
const digitos = (v: string, max: number) => v.replace(/\D+/g, '').slice(0, max);
export function mascaraCartao(v: string): string { return digitos(v, 19).replace(/(\d{4})(?=\d)/g, '$1 '); }
export function mascaraValidade(v: string): string {
  const d = digitos(v, 6);
  return d.length <= 2 ? d : `${d.slice(0, 2)}/${d.slice(2)}`;
}
export function mascaraDocumento(v: string): string {
  const c = v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 14);
  if (c.length <= 11 && /^\d*$/.test(c)) {
    return c.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  }
  return c.replace(/^(\w{2})(\w)/, '$1.$2').replace(/^(\w{2})\.(\w{3})(\w)/, '$1.$2.$3').replace(/^(\w{2})\.(\w{3})\.(\w{3})(\w)/, '$1.$2.$3/$4')
    .replace(/\/(\w{4})(\d{1,2})$/, '/$1-$2');
}
export function mascaraCelular(v: string): string {
  const d = digitos(v, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
}
export function mascaraCep(v: string): string {
  const d = digitos(v, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}
export { NOME_FORMA };

/**
 * Tela do começo do teste grátis: a conta (dona, não da equipe de outra fazenda) está no teste e ainda não cadastrou
 * a forma de pagamento (pedido do Luiz: o cartão fica cadastrado logo no começo; nada é cobrado nos 30 dias).
 * Quem decide se pode usar é o servidor; isto só decide se a TELA aparece. Nunca no app de loja (quem chama confere).
 */
export function precisaCadastrarPagamento(a: AssinaturaServidor | null | undefined, agora: number): boolean {
  // null = o servidor já tem a cobrança (migração 18) e a pessoa ainda não cadastrou. Sem o campo, o servidor ainda não
  // tem a cobrança: não pede nada (assim o app novo publicado antes da migração não prende ninguém nesta tela).
  return !!a && a.situacao === 'teste' && a.pagamento_configurado_em === null && !a.coberta_por && !!a.teste_ate && Date.parse(a.teste_ate) > agora;
}

// ---------- dentro do app da Play Store / App Store ----------
// Regra das lojas (e do Luiz): no app da loja não aparece preço, forma de pagamento nem convite para pagar fora.
// Fica só a situação e as datas.

/** O aviso do Início sem preço nem pedido de pagamento. */
export function avisoParaLoja(v: AvisoAssinatura): AvisoAssinatura {
  const texto = v.tipo === 'teste_acabou' || v.tipo === 'fim_assinatura' ? 'Seus dados continuam guardados.' : 'Toque para ver.';
  return { ...v, texto };
}

/** A situação da tela Minha assinatura sem preço nem pedido de pagamento. */
export function situacaoParaLoja(a: AssinaturaServidor | null | undefined, agora: number): { titulo: string; texto: string; nivel: 'bom' | 'atencao' | 'ruim' } {
  const s = situacaoEmPalavras(a, agora);
  if (!a?.situacao || a.coberta_por || a.situacao === 'cortesia') return s;
  if (a.situacao === 'encerrada') return { ...s, texto: 'Seus dados continuam guardados.' };
  if (a.situacao === 'teste') {
    const vale = !!a.teste_ate && Date.parse(a.teste_ate) > agora;
    return { ...s, texto: vale ? `Vai até ${diaMes(a.teste_ate!)}.` : 'Seus dados continuam guardados.' };
  }
  const titulo = `Plano ${nomePlano(a.plano)}`;
  if (a.pago_ate && Date.parse(a.pago_ate) <= agora) return { titulo, texto: 'Seus dados continuam guardados.', nivel: s.nivel };
  if (emContrato(a, agora)) return { titulo, texto: `Contrato até ${new Date(a.contrato_ate!).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`, nivel: s.nivel };
  if (!a.pago_ate) return { titulo, texto: 'Assinatura ativa.', nivel: s.nivel };
  return { titulo, texto: a.renovacao_automatica ? `Renova em ${diaMes(a.pago_ate)}.` : `Vale até ${diaMes(a.pago_ate)}.`, nivel: s.nivel };
}
