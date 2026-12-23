// Pôr o BoiForteApp na tela inicial do celular.
// Android/Chrome: o navegador manda o evento "beforeinstallprompt" e um botão instala na hora.
// iPhone/iPad: a Apple não deixa nenhum site instalar sozinho; só a pessoa, pelo botão Compartilhar
// do navegador, em "Adicionar à Tela de Início". Por isso no iPhone o app mostra o passo a passo.
import { useEffect, useState } from 'react';
import { emAppDeLoja } from './loja';
import { linkDaLoja } from './lojaLinks';

export type Plataforma = 'iphone' | 'android' | 'outro';

/** Que celular é, pelo "user agent". iPad novo se diz Mac, mas tem tela de toque. */
export function plataformaDe(ua: string, toques = 0): Plataforma {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iphone';
  if (/Macintosh/i.test(ua) && toques > 1) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  return 'outro';
}

/** No iPhone, navegador que não é o Safari (Chrome, Firefox, Instagram, WhatsApp, Facebook...). */
export function iphoneForaDoSafari(ua: string): boolean {
  return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|Instagram|FBAN|FBAV|WhatsApp|Line\//i.test(ua);
}

const CHAVE = 'boiforte-aviso-instalar';
// O convite para baixar da loja tem a sua própria marca: quem já pôs o ícone do site ainda vê o convite da loja uma vez.
const CHAVE_LOJA = 'boiforte-aviso-loja';
const DIAS_PARA_VOLTAR = 7;

/** O aviso da tela inicial aparece? "nunca" = a pessoa disse que já pôs; senão volta depois de 7 dias. */
export function avisoInstalarFechado(valor: string | null, agora = Date.now()): boolean {
  if (!valor) return false;
  if (valor === 'nunca') return true;
  const t = Number(valor);
  return Number.isFinite(t) && agora - t < DIAS_PARA_VOLTAR * 86400000;
}

function ler(chave = CHAVE): string | null { try { return localStorage.getItem(chave); } catch { return null; } }
export function fecharAvisoInstalar(paraSempre: boolean, chave = CHAVE) {
  try { localStorage.setItem(chave, paraSempre ? 'nunca' : String(Date.now())); } catch { /* sem espaço: só some agora */ }
}

/** Aberto pelo ícone da tela inicial (não pelo navegador). */
export function abertoPeloIcone(): boolean {
  return (window.matchMedia?.('(display-mode: standalone)').matches ?? false)
    || (window.matchMedia?.('(display-mode: fullscreen)').matches ?? false)
    || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

// O Chrome manda o evento uma vez só, logo ao abrir: guardamos para qualquer tela usar depois.
type PedidoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let pedido: PedidoInstalar | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

export function escutarInstalar() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedido = e as PedidoInstalar; avisar(); });
  window.addEventListener('appinstalled', () => { pedido = null; fecharAvisoInstalar(true); avisar(); });
}

export function useInstalar() {
  const [, setN] = useState(0);
  useEffect(() => { const f = () => setN((n) => n + 1); ouvintes.add(f); return () => { ouvintes.delete(f); }; }, []);
  const ua = navigator.userAgent;
  const plataforma = plataformaDe(ua, navigator.maxTouchPoints || 0);
  return {
    plataforma,
    instalado: abertoPeloIcone() || emAppDeLoja(),
    emAppDeLoja: emAppDeLoja(),
    /** Endereço da Play Store / App Store para este celular (null = a loja ainda não tem o app). */
    linkLoja: linkDaLoja(plataforma),
    foraDoSafari: plataforma === 'iphone' && iphoneForaDoSafari(ua),
    podeInstalarNaHora: !!pedido,
    fechado: avisoInstalarFechado(ler()),
    fechadoLoja: avisoInstalarFechado(ler(CHAVE_LOJA)),
    instalarAgora: async () => {
      const p = pedido;
      if (!p) return false;
      await p.prompt();
      const r = await p.userChoice.catch(() => ({ outcome: 'dismissed' }));
      pedido = null; avisar();
      if (r.outcome === 'accepted') fecharAvisoInstalar(true);
      return r.outcome === 'accepted';
    },
    fechar: (paraSempre: boolean) => { fecharAvisoInstalar(paraSempre); avisar(); },
    fecharLoja: (paraSempre: boolean) => { fecharAvisoInstalar(paraSempre, CHAVE_LOJA); avisar(); },
  };
}
