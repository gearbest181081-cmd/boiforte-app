import { describe, expect, it } from 'vitest';
import { avisoInstalarFechado, iphoneForaDoSafari, plataformaDe } from './instalar';

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const IPAD_NOVO = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A145M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

describe('instalar na tela inicial', () => {
  it('reconhece o celular', () => {
    expect(plataformaDe(IPHONE_SAFARI)).toBe('iphone');
    expect(plataformaDe(IPAD_NOVO, 5)).toBe('iphone');
    expect(plataformaDe(IPAD_NOVO, 0)).toBe('outro'); // Mac de mesa
    expect(plataformaDe(ANDROID)).toBe('android');
  });
  it('sabe quando o iPhone não está no Safari', () => {
    expect(iphoneForaDoSafari(IPHONE_SAFARI)).toBe(false);
    expect(iphoneForaDoSafari(IPHONE_CHROME)).toBe(true);
    expect(iphoneForaDoSafari(IPHONE_SAFARI + ' Instagram 300.0')).toBe(true);
  });
  it('aviso fechado volta depois de 7 dias; "já coloquei" não volta', () => {
    const agora = Date.UTC(2026, 11, 10);
    expect(avisoInstalarFechado(null, agora)).toBe(false);
    expect(avisoInstalarFechado('nunca', agora)).toBe(true);
    expect(avisoInstalarFechado(String(agora - 2 * 86400000), agora)).toBe(true);
    expect(avisoInstalarFechado(String(agora - 8 * 86400000), agora)).toBe(false);
  });
});

import { linkDaLoja } from './lojaLinks';
describe('link da loja', () => {
  it('só aparece quando a loja do celular tem o app', () => {
    expect(linkDaLoja('android', '', '')).toBe(null);
    expect(linkDaLoja('android', 'https://play.google.com/x', '')).toBe('https://play.google.com/x');
    expect(linkDaLoja('iphone', 'https://play.google.com/x', '')).toBe(null);
    expect(linkDaLoja('iphone', '', 'https://apps.apple.com/br/app/y')).toBe('https://apps.apple.com/br/app/y');
    expect(linkDaLoja('outro', 'a', 'b')).toBe(null);
  });
});
