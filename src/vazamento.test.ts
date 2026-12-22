// O build para se algo sensível fosse aparecer para quem inspeciona o site (scripts/conferirVazamento.mjs).
import { describe, expect, it } from 'vitest';
// @ts-expect-error script do build, sem tipos
import { vazamentos } from '../scripts/conferirVazamento.mjs';

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role: string) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'supabase', role, iat: 1700000000 })}.${'a'.repeat(43)}`;

describe('conferência do site antes de publicar', () => {
  it('o que pode aparecer passa: chave pública, e-mail do suporte, exemplos', () => {
    expect(vazamentos('app.js', 'const k="sb_publishable_EIfZ2LfwqJIC_Tud88tVgQ";const e="boiforteapp@gmail.com";const x="produtor@exemplo.com"')).toEqual([]);
    expect(vazamentos('app.js', `const anon="${jwt('anon')}"`)).toEqual([]);
  });
  it('chave secreta de qualquer serviço usado pelo app para o build, e a mensagem não repete a chave', () => {
    const chaves = ['sb_secret_' + 'x1'.repeat(12), 'sk-ant-api03-' + 'x1'.repeat(12), '$aact_prod_' + 'x1'.repeat(12), 'EAA' + 'x1'.repeat(40), 'ghp_' + 'x1'.repeat(18), '-----BEGIN PRIVATE KEY-----', jwt('service_role')];
    for (const c of chaves) {
      const r = vazamentos('app.js', `const k="${c}"`) as string[];
      expect(r.length, c.slice(0, 12)).toBeGreaterThan(0);
      if (c.length > 40) expect(r.join()).not.toContain(c);
    }
  });
  it('e-mail de gente, registro no console e código original também param', () => {
    expect(vazamentos('index.html', '<p>fulano.silva@gmail.com</p>')).toEqual(['e-mail fulano.silva@gmail.com']);
    expect(vazamentos('app.js', 'try{a()}catch(e){console.error(e)}')).toEqual(['registro no console do navegador']);
    expect(vazamentos('app.js', 'a()\n//# sourceMappingURL=app.js.map')).toEqual(['ligação com o código original (sourceMappingURL)']);
  });
});
