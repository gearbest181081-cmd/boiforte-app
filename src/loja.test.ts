import { describe, expect, it, beforeEach } from 'vitest';
import { lojaDoApp, marcarLoja, entradaSocialPermitida } from './loja';

describe('app de loja', () => {
  beforeEach(() => { try { sessionStorage.clear(); } catch { /* sem sessionStorage no teste */ } });
  it('iPhone com Capacitor = App Store', () => {
    expect(lojaDoApp({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } })).toBe('appstore');
  });
  it('navegador comum não é loja', () => {
    expect(lojaDoApp({})).toBe(null);
    expect(lojaDoApp({ Capacitor: { isNativePlatform: () => false } })).toBe(null);
  });
  it('Play Store pelo ?loja=play ou pelo referrer do app', () => {
    marcarLoja('?loja=play', '');
    expect(lojaDoApp({})).toBe('play');
    expect(entradaSocialPermitida()).toBe(true);
  });
});

import { semConviteParaAssinar } from './loja';
describe('avisos sem convite para assinar', () => {
  it('tira só a frase de escolher plano', () => {
    expect(semConviteParaAssinar('Nada é cobrado sozinho. Para continuar usando depois, escolha um plano. Toque para ver.')).toBe('Nada é cobrado sozinho.');
    expect(semConviteParaAssinar('Seus dados continuam guardados. Para continuar lançando e usar a nuvem com a equipe, escolha um plano. Toque para ver.')).toBe('Seus dados continuam guardados.');
    expect(semConviteParaAssinar('Seus dados continuam guardados. Para voltar a usar tudo, escolha um plano.')).toBe('Seus dados continuam guardados.');
    expect(semConviteParaAssinar('Vai até 10/01. Sem cartão e sem cobrança automática.')).toBe('Vai até 10/01. Sem cartão e sem cobrança automática.');
  });
});
