// O e-mail de primeiro acesso (confirmar e criar senha) e o de senha nova saem do Supabase com os modelos
// de supabase/templates. Estes testes travam o que o e-mail pode ter: só o link de confirmação do próprio
// Supabase e o código de 6 números; nada de anexo, script, formulário, imagem de fora ou texto que outra
// pessoa escreveu. E o convite da equipe (mandado pelo WhatsApp) só leva o código e o passo a passo.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { mensagemConvite, pareceLink } from './esquema';

const RAIZ = new URL('../../', import.meta.url);
const ler = (arq: string) => readFileSync(new URL(arq, RAIZ), 'utf8');
const MODELOS = ['supabase/templates/confirmar.html', 'supabase/templates/nova-senha.html'];

describe('e-mail de primeiro acesso e de senha nova', () => {
  it('os modelos configurados são os que estão no repositório', () => {
    const cfg = ler('supabase/config.toml');
    for (const m of MODELOS) expect(cfg).toContain(`content_path = "./${m}"`);
    expect(cfg).toMatch(/enable_confirmations\s*=\s*true/);
    // o link do e-mail só volta para endereços cadastrados no painel (sem curinga)
    expect(cfg).not.toMatch(/additional_redirect_urls\s*=\s*\[[^\]]*\*/);
  });

  for (const m of MODELOS) {
    it(`${m}: só o link de confirmação e o código, sem anexo nem conteúdo perigoso`, () => {
      const html = ler(m);
      // único link: o de confirmação, gerado pelo Supabase com o endereço do app cadastrado no painel
      expect([...html.matchAll(/href\s*=\s*"([^"]*)"/gi)].map((x) => x[1])).toEqual(['{{ .ConfirmationURL }}']);
      expect(html).not.toMatch(/<(script|iframe|form|object|embed|img|link|meta|base|input|button|svg|video|audio)\b/i);
      expect(html).not.toMatch(/\son\w+\s*=/i); // onclick, onload...
      expect(html).not.toMatch(/javascript:|data:|vbscript:|url\(/i);
      expect(html).not.toMatch(/https?:\/\//i); // nenhum endereço escrito à mão
      // só os campos do Supabase que não vêm de outra pessoa (nada de .Data, que é o que o app manda no cadastro)
      for (const [, campo] of html.matchAll(/\{\{\s*\.(\w+)/g)) expect(['ConfirmationURL', 'Token']).toContain(campo);
      expect(html).toContain('não tem anexo');
    });
  }
});

describe('convite da equipe (WhatsApp)', () => {
  it('só leva o código e o passo a passo, sem link', () => {
    const m = mensagemConvite('vaqueiro', 'ABCD234567', 'Fazenda Boa Vista');
    expect(m).toContain('Seu código: ABCD234567');
    expect(m).toContain('da Fazenda Boa Vista');
    expect(pareceLink(m)).toBe(false);
  });

  it('nome de fazenda com cara de link fica de fora da mensagem', () => {
    for (const nome of ['Clique em http://golpe.exemplo', 'www.premio-boi.com', 'pix@golpe.com', 'Fazenda bit.ly/abc', 'Boa Vista.com.br']) {
      const m = mensagemConvite('gerente', 'ABCD234567', nome);
      expect(m).not.toContain(nome);
      expect(pareceLink(m)).toBe(false);
      expect(m).toContain('Seu código: ABCD234567');
    }
    expect(pareceLink('Sítio N. S. Aparecida')).toBe(false);
    expect(pareceLink('Faz. Santa Fé')).toBe(false);
  });
});
