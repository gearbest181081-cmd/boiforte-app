// Assinatura: planos, teste grátis e os avisos antes do fim do teste e de cada renovação.
// Quem decide a situação é o servidor (minha_assinatura); aqui só se escreve o aviso em português simples.
// Os preços e regras têm de bater com os Termos de Serviço (src/legal/termos-de-servico.md; o teste legal.test.ts confere).
import type { AssinaturaServidor } from './nuvem/cliente';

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
    if (Date.parse(a.teste_ate) > agora) {
      return {
        tipo: 'fim_teste', nivel: 'atencao', referencia: ref,
        titulo: `Seu teste grátis termina ${emDias(d)} (${diaMes(a.teste_ate)})`,
        texto: 'Nada é cobrado sozinho. Para continuar usando depois, escolha um plano. Toque para ver.',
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
      return Date.parse(a.teste_ate) > agora
        ? { titulo: `Teste grátis: ${d <= 0 ? 'último dia' : d === 1 ? 'falta 1 dia' : `faltam ${d} dias`}`, texto: `Vai até ${diaMes(a.teste_ate)}. Sem cartão e sem cobrança automática.`, nivel: d <= DIAS_AVISO ? 'atencao' : 'bom' }
        : { titulo: 'O teste grátis terminou', texto: `Acabou em ${diaMes(a.teste_ate)}. Seus dados continuam guardados.`, nivel: 'ruim' };
    }
    case 'ativa': {
      const contrato = emContrato(a, agora) ? `, contrato de ${a.meses_contrato} meses` : '';
      const plano = `Plano ${nomePlano(a.plano)}${contrato}${a.pessoas_extras ? ` + ${a.pessoas_extras} pessoa(s) a mais` : ''}`;
      const valor = a.valor_mensal != null ? ` (${reais(Number(a.valor_mensal))} por mês)` : '';
      if (!a.pago_ate) return { titulo: plano, texto: `Assinatura ativa${valor}.`, nivel: 'bom' };
      if (Date.parse(a.pago_ate) <= agora) return { titulo: plano, texto: `O período pago acabou em ${diaMes(a.pago_ate)}.`, nivel: 'ruim' };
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
