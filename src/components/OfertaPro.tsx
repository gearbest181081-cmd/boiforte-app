// Oferta do Pro (pedido do Luiz): no teste grátis e no plano Básico, sempre que a pessoa tenta usar uma função com
// IA (leitura por foto, nota pela IA, Consultor), o app oferece mudar para o Pro. A IA só libera com o Pro pago
// (quem confere é o servidor: pode_usar_foto e pode_usar_consultor).
// Dentro do app da Play Store / App Store não há botão nem convite para pagar (regra das lojas): só diz que é do Pro.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { emAppDeLoja } from '../loja';
import { nuvemConfigurada, planoDaFazenda } from '../nuvem/cliente';
import { useEstadoNuvem } from '../nuvem/useNuvem';
import { useAssinatura } from './AvisoAssinatura';
import { useOnline } from './ui';

// ---------- plano da fazenda que vale agora (o Pro só depois de pago) ----------
const MINUTOS = 5;
const guardado = new Map<string, { plano: string; em: number }>();

/** 'pro', 'basico' ou null (sem nuvem, sem internet ou ainda não sabe). Guardado por 5 minutos. */
export function usePlanoDaFazenda(fazenda: string | null | undefined): string | null {
  const online = useOnline();
  const [plano, setPlano] = useState<string | null>(() => (fazenda ? guardado.get(fazenda)?.plano ?? null : null));
  useEffect(() => {
    if (!fazenda || !online || !nuvemConfigurada()) return;
    const g = guardado.get(fazenda);
    if (g && Date.now() - g.em < MINUTOS * 60_000) { setPlano(g.plano); return; }
    let vivo = true;
    planoDaFazenda(fazenda).then((p) => {
      if (!p) return;
      guardado.set(fazenda, { plano: p.plano, em: Date.now() });
      if (vivo) setPlano(p.plano);
    }).catch(() => { /* sem resposta: o servidor confere na hora de usar */ });
    return () => { vivo = false; };
  }, [fazenda, online]);
  return plano;
}
/** Depois de pagar ou mudar o plano: pergunta de novo ao servidor. */
export function esquecerPlanoDasFazendas() { guardado.clear(); }

/** A mensagem do servidor quer dizer que falta o Pro (ou que a assinatura parou)? */
export const faltaPro = (mensagem: string) => /plano Pro|assinatura desta fazenda está parada/i.test(mensagem);

const NOME: Record<'foto' | 'nota' | 'consultor', string> = {
  foto: 'A leitura por foto', nota: 'A leitura da nota pela IA', consultor: 'O BoiForteApp Consultor',
};

export function OfertaPro({ oQue, aoFechar }: { oQue: 'foto' | 'nota' | 'consultor'; aoFechar?: () => void }) {
  const est = useEstadoNuvem();
  const { a } = useAssinatura();
  const dono = !est?.fazenda || est.fazenda.papel === 'dono';
  const loja = emAppDeLoja();
  const parada = !!est?.fazenda && (a?.fazendas_paradas ?? []).includes(est.fazenda.id);
  const noTeste = a?.situacao === 'teste' && !!a.teste_ate && Date.parse(a.teste_ate) > Date.now();
  // Já escolheu o Pro e falta pagar (teste com o Pro para depois, ou diferença em aberto).
  const proEsperando = a?.contratacao?.plano === 'pro' || a?.cobranca_aberta?.tipo === 'diferenca';
  const fechar = aoFechar && <button className="btn sec" onClick={aoFechar}>Agora não</button>;
  let texto: string;
  let botoes: React.ReactNode = null;
  if (parada) {
    texto = dono ? 'A assinatura está parada. A IA volta quando o pagamento entrar.' : 'A assinatura desta fazenda está parada. Fale com o dono da fazenda.';
    if (dono && !loja) botoes = <Link className="btn" to="/assinatura">Ver o pagamento</Link>;
  } else if (loja) {
    texto = 'Esta função usa Inteligência Artificial e é do plano Pro.';
  } else if (!dono) {
    texto = 'Ela usa Inteligência Artificial e é do plano Pro. Peça ao dono da fazenda para mudar para o Pro.';
  } else if (proEsperando && !noTeste) {
    texto = 'Você já escolheu o Pro. A IA libera assim que o pagamento entrar.';
    botoes = <Link className="btn" to="/assinatura">Ver o pagamento</Link>;
  } else if (noTeste) {
    texto = 'No teste grátis o plano é o Básico, sem IA. Para usar agora, comece o Pro: a IA libera assim que o primeiro pagamento entrar (o teste grátis acaba nesse dia).';
    botoes = <>
      <Link className="btn" to="/assinatura?plano=pro&ja=1" data-testid="usarProAgora">Usar o Pro agora</Link>
      {!proEsperando && <Link className="btn sec" to="/assinatura?plano=pro">Pro depois do teste</Link>}
    </>;
  } else {
    texto = 'Ela usa Inteligência Artificial e é do plano Pro. Mudando agora, você paga só a diferença dos dias que faltam do período já pago.';
    botoes = <Link className="btn" to="/assinatura?plano=pro" data-testid="mudarParaPro">Mudar para o Pro</Link>;
  }
  return (
    <div className="alerta atencao oferta-pro" role="dialog" aria-label="Plano Pro" data-testid="ofertaPro"><span className="ic" aria-hidden="true">⭐</span><div>
      <b>{NOME[oQue]} é do plano Pro</b>{texto}
      {(botoes || fechar) && <div className="botoes" style={{ margin: '10px 0 0' }}>{botoes}{fechar}</div>}
    </div></div>
  );
}
