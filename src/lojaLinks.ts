// Endereços do BoiForteApp nas lojas. Enquanto o app não estiver publicado na loja, deixe o endereço vazio (''):
// o app continua mostrando o passo a passo de pôr o ícone na tela. Quando a loja aprovar, cole o endereço aqui
// e publique: quem abrir pelo navegador do celular passa a ver o botão para baixar da loja.
import type { Plataforma } from './instalar';

/** Google Play. Endereço certo do nosso pacote; ligar só depois que o Google aprovar (antes dá "não encontrado"). */
export const LINK_PLAY_STORE = '';
/** App Store. Sai no App Store Connect › App › Informações do app › "Ver na App Store" (https://apps.apple.com/br/app/...). */
export const LINK_APP_STORE = '';

export const LINK_PLAY_STORE_QUANDO_APROVAR = 'https://play.google.com/store/apps/details?id=br.com.boiforte.app';

/** Endereço da loja para este celular, ou null se a loja dele ainda não tem o app. */
export function linkDaLoja(p: Plataforma, play = LINK_PLAY_STORE, apple = LINK_APP_STORE): string | null {
  if (p === 'android') return play || null;
  if (p === 'iphone') return apple || null;
  return null;
}
