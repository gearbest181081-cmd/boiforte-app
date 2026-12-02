import { afterEach, describe, expect, it, vi } from 'vitest';
import { entrouPorGoogleOuApple, erroDaVolta, provedoresGuardados } from './cliente';

describe('volta do Google/Apple', () => {
  it('traduz o erro que vem no endereço', () => {
    expect(erroDaVolta('#error=access_denied&error_description=The+user+denied+access')).toMatch(/cancelada/);
    expect(erroDaVolta('?error=invalid_request&error_description=Unsupported+provider%3A+provider+is+not+enabled')).toMatch(/ainda não está ligada/);
    expect(erroDaVolta('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toMatch(/venceu/);
    expect(erroDaVolta('#error=server_error')).toMatch(/Não deu para entrar/);
  });
  it('endereço normal não é erro', () => {
    expect(erroDaVolta('#/lotes')).toBeNull();
    expect(erroDaVolta('#access_token=abc&type=recovery')).toBeNull();
    expect(erroDaVolta('')).toBeNull();
  });
});

describe('quem entrou pelo Google/Apple', () => {
  const guardar = (v: Record<string, string>) => vi.stubGlobal('localStorage', { getItem: (k: string) => v[k] ?? null, setItem: () => {}, removeItem: () => {} });
  afterEach(() => vi.unstubAllGlobals());

  it('não precisa de senha; quem entrou por e-mail precisa', () => {
    guardar({ 'boiforte-sessao': JSON.stringify({ user: { id: 'a', app_metadata: { provider: 'google', providers: ['google'] } } }) });
    expect(entrouPorGoogleOuApple()).toBe(true);
    guardar({ 'boiforte-sessao': JSON.stringify({ user: { id: 'a', identities: [{ provider: 'apple' }] } }) });
    expect(entrouPorGoogleOuApple()).toBe(true);
    guardar({ 'boiforte-sessao': JSON.stringify({ user: { id: 'a', app_metadata: { provider: 'email', providers: ['email'] } } }) });
    expect(entrouPorGoogleOuApple()).toBe(false);
    guardar({});
    expect(entrouPorGoogleOuApple()).toBe(false);
    guardar({ 'boiforte-sessao': '{quebrado' });
    expect(entrouPorGoogleOuApple()).toBe(false);
  });

  it('lista guardada de provedores só aceita google e apple', () => {
    guardar({ 'boiforte-provedores': JSON.stringify(['google', 'facebook', 'apple', 1]) });
    expect(provedoresGuardados()).toEqual(['google', 'apple']);
    guardar({ 'boiforte-provedores': 'x' });
    expect(provedoresGuardados()).toEqual([]);
  });
});
