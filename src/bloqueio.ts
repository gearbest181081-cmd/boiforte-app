// Trava de "só ver e baixar": quando a assinatura que paga a fazenda parou (teste grátis acabou sem plano, pagamento
// atrasado mais de 10 dias, estorno), o app não deixa lançar nada novo, nem no celular. Os dados continuam abertos
// para ver, gerar PDF e baixar a cópia.
// Quem decide de verdade é o servidor (recusa o envio, a IA e fazenda nova: 20261220150000_cobranca_asaas.sql).
// Aqui o celular só repete a decisão, com a última resposta do servidor guardada e o relógio: assim a trava também
// vale sem internet, e a pessoa não lança dados que a nuvem vai recusar depois.
import type { AssinaturaServidor } from './nuvem/cliente';
import { FOLGA_DIAS } from '../supabase/functions/_shared/cobranca';

const DIA = 86_400_000;

/** Começo da mensagem do servidor quando a fazenda está parada (gatilho registros_assinatura). */
export const ASSINATURA_PARADA = 'A assinatura desta fazenda está parada';
export const MSG_PARADA = `${ASSINATURA_PARADA}: dá para ver e baixar os dados, mas não lançar nada novo até regularizar.`;

/**
 * A assinatura de quem está logado ainda vale agora, pelas datas guardadas (mesma regra de bf_privado.assinatura_vale)?
 * Sem situação (conta antiga, sem registro) ou cortesia: vale.
 */
export function assinaturaValeAgora(a: AssinaturaServidor, agora: number): boolean {
  const t = (iso?: string | null) => (iso ? Date.parse(iso) : NaN);
  switch (a.situacao) {
    case undefined: case 'cortesia': return true;
    case 'encerrada': return false;
    case 'teste': {
      const fim = t(a.teste_ate);
      if (!Number.isFinite(fim)) return true;
      return agora < fim || (!!a.pela_asaas && agora < fim + FOLGA_DIAS * DIA);
    }
    case 'ativa': {
      const fim = t(a.pago_ate);
      if (!Number.isFinite(fim)) return true;
      return agora < fim || (!!a.vai_cobrar && agora < fim + FOLGA_DIAS * DIA);
    }
    default: return true;
  }
}

export interface FazendaDoCelular { id: string; papel: string }

/**
 * Este celular está travado (só ver e baixar)?
 * - Fazenda da nuvem em que a pessoa é da equipe: vale o que o servidor disse dela (assinatura do dono).
 * - Fazenda em que a pessoa é dona: o que o servidor disse e, se ele disse que valia pela assinatura dela, o relógio
 *   (o período pago pode ter acabado depois da última resposta, sem internet).
 * - Sem fazenda na nuvem: a assinatura da própria pessoa (ou a fazenda de outra pessoa que a cobre).
 */
export function estaParada(a: AssinaturaServidor | null | undefined, fazenda: FazendaDoCelular | null | undefined, agora: number): boolean {
  if (!a) return false;
  const paradas = Array.isArray(a.fazendas_paradas) ? a.fazendas_paradas : [];
  const valeAgora = a.vale !== false && assinaturaValeAgora(a, agora);
  if (fazenda) {
    if (paradas.includes(fazenda.id)) return true;
    if (fazenda.papel !== 'dono') return false;
    // Servidor disse que a fazenda vale mesmo com a assinatura dela parada: outro dono paga. Fica a palavra dele.
    if (a.vale === false) return false;
    return !assinaturaValeAgora(a, agora);
  }
  return !a.coberta_por && !valeAgora;
}

// ---------- estado do celular (lido pelo banco antes de gravar) ----------
let parada = false;
const ouvintes = new Set<() => void>();

export function definirParada(v: boolean) {
  if (v === parada) return;
  parada = v;
  for (const f of ouvintes) f();
}
/** O celular está travado agora? (o banco confere antes de cada gravação que vai para a nuvem) */
export const assinaturaParada = () => parada;
export function ouvirParada(f: () => void) { ouvintes.add(f); return () => { ouvintes.delete(f); }; }
