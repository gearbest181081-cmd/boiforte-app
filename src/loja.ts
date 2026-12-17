// App aberto pelo aplicativo da loja (Play Store ou App Store), e não pelo navegador.
// - iPhone: o app vai dentro de um aplicativo Capacitor; o Capacitor põe window.Capacitor na página.
// - Android: o app da Play Store (TWA) abre /app/?loja=play no Chrome em tela cheia; guardamos a marca
//   na sessão (sessionStorage), que é só daquela janela: o mesmo site aberto no Chrome continua normal.
// Nas lojas, a regra de pagamento do Google e da Apple não deixa vender a assinatura nem mandar a pessoa
// pagar fora. Por isso, dentro do app da loja, não aparecem preços, nem botões de assinar, nem "instalar".

export type Loja = 'play' | 'appstore' | null;

const CHAVE = 'boiforte-loja';

type JanelaComCapacitor = { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } };

/** Lê a loja do endereço (?loja=play) e guarda para a sessão. Chamar uma vez, antes de abrir as telas. */
export function marcarLoja(busca = typeof location !== 'undefined' ? location.search : '', referrer = typeof document !== 'undefined' ? document.referrer : '') {
  const p = new URLSearchParams(busca).get('loja');
  const daPlay = p === 'play' || referrer.startsWith('android-app://br.com.boiforte.app');
  if (daPlay) { try { sessionStorage.setItem(CHAVE, 'play'); } catch { /* sem armazenamento: vale só agora */ } lojaAgora = 'play'; }
}

let lojaAgora: Loja = null;

/** Em qual loja o app foi aberto (null = navegador ou ícone do site). */
export function lojaDoApp(w: JanelaComCapacitor = (typeof window !== 'undefined' ? window : {}) as JanelaComCapacitor): Loja {
  const cap = w.Capacitor;
  if (cap?.isNativePlatform?.()) return cap.getPlatform?.() === 'android' ? 'play' : 'appstore';
  if (lojaAgora) return lojaAgora;
  try { return sessionStorage.getItem(CHAVE) === 'play' ? 'play' : null; } catch { return null; }
}

/** Dentro do app de loja: sem preço, sem assinar, sem instalar. */
export function emAppDeLoja(): boolean { return lojaDoApp() !== null; }

/** No iPhone o app da loja roda dentro do aplicativo: a entrada pelo Google/Apple (que abre outra página) não volta para ele. */
export function entradaSocialPermitida(): boolean { return lojaDoApp() !== 'appstore'; }

/** Tira dos avisos da assinatura o convite para escolher um plano (dentro do app de loja não pode). */
export function semConviteParaAssinar(texto: string): string {
  return texto.replace(/\s*Para [^.]*?, escolha um plano\.( Toque para ver\.)?/g, '').trim();
}
