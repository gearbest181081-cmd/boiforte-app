// Textos legais: o leitor de Markdown, os dados da empresa nos textos, a versão registrada no servidor
// e as páginas públicas. Com ATUALIZAR_LEGAIS=1 (npm run gerar-legais) o teste regrava a migração e as páginas.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACEITOS, DOCUMENTOS, VERSAO_LEGAL, acharDoc, blocosDoDoc, preencher, textoFinal } from './documentos';
import { ancora, lerMarkdown, linkSeguro, paraHtml, textoCorrido } from './markdown';
import { paginasPublicas, SAIDA, sqlDaVersao } from './paginas';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const ATUALIZAR = process.env.ATUALIZAR_LEGAIS === '1';

describe('leitor de Markdown dos textos legais', () => {
  it('lê títulos, parágrafos, listas, destaque e tabela', () => {
    const b = lerMarkdown('# Título\n\nUm **negrito** e [link](https://x.com).\nContinua.\n\n> Resumo\n> curto\n\n- a\n- b\n  continua\n\n1. um\n2. dois\n\n| A | B |\n|---|---|\n| 1 | 2 |\n');
    expect(b.map((x) => x.t)).toEqual(['titulo', 'paragrafo', 'destaque', 'lista', 'lista', 'tabela']);
    expect(b[1]).toEqual({ t: 'paragrafo', texto: [{ t: 'texto', v: 'Um ' }, { t: 'negrito', v: 'negrito' }, { t: 'texto', v: ' e ' }, { t: 'link', v: 'link', href: 'https://x.com' }, { t: 'texto', v: '. Continua.' }] });
    expect(b[3]).toMatchObject({ numerada: false, itens: [[{ v: 'a' }], [{ v: 'b continua' }]] });
    expect(b[4]).toMatchObject({ numerada: true });
    expect(b[5]).toMatchObject({ cabeca: [[{ v: 'A' }], [{ v: 'B' }]], linhas: [[[{ v: '1' }], [{ v: '2' }]]] });
    expect(textoCorrido(b)).toContain('Resumo curto');
  });

  it('não deixa passar HTML nem link perigoso', () => {
    expect(linkSeguro('javascript:alert(1)')).toBeNull();
    expect(linkSeguro('http://x.com')).toBeNull();
    expect(linkSeguro('mailto:a@b.com')).toBe('mailto:a@b.com');
    expect(linkSeguro('doc:privacidade')).toBe('doc:privacidade');
    const html = paraHtml(lerMarkdown('Oi <script>x</script> [a](javascript:void) [b](doc:cookies)'), (id) => `${id}.html`);
    expect(html).toBe('<p>Oi &lt;script&gt;x&lt;/script&gt; a <a href="cookies.html">b</a></p>');
  });

  it('âncora sem acento', () => {
    expect(ancora('5. Por quanto tempo guardamos')).toBe('5-por-quanto-tempo-guardamos');
    expect(ancora('Exclusão & dados')).toBe('exclusao-dados');
  });
});

describe('textos legais', () => {
  it('todo documento tem título, versão e nenhuma marca {{...}} sobrando', () => {
    for (const d of DOCUMENTOS) {
      const t = textoFinal(d);
      expect(t, d.id).not.toMatch(/\{\{/);
      expect(t, d.id).toContain(`Versão ${VERSAO_LEGAL}`);
      expect(blocosDoDoc(d)[0], d.id).toMatchObject({ t: 'titulo', nivel: 1 });
    }
  });

  it('links entre documentos apontam para documentos que existem', () => {
    for (const d of DOCUMENTOS) {
      for (const m of d.md.matchAll(/\]\(doc:([a-z-]+)\)/g)) expect(acharDoc(m[1]), `${d.id} -> ${m[1]}`).not.toBeNull();
    }
  });

  it('dados da empresa: o que falta aparece como [a preencher]; o encarregado cai no e-mail', () => {
    const vazio = { razaoSocial: '', documento: '', endereco: '', email: 'x@y.com', site: 'https://s.com.br', encarregado: '' };
    expect(preencher('{{RAZAO_SOCIAL}}, {{DOCUMENTO}}, {{ENDERECO}}', vazio)).toBe('[a preencher: razão social], [a preencher: CPF ou CNPJ], [a preencher: endereço]');
    expect(preencher('{{ENCARREGADO}}', vazio)).toBe('o contato do encarregado é o e-mail x@y.com');
    expect(preencher('{{RAZAO_SOCIAL}} {{ENCARREGADO}}', { ...vazio, razaoSocial: 'Boi Ltda', encarregado: 'Ana' })).toBe('Boi Ltda Ana, pelo e-mail x@y.com');
  });

  it('o que a pessoa aceita inclui termos, privacidade, reembolso e cookies', () => {
    expect(ACEITOS).toEqual(expect.arrayContaining(['termos-de-uso', 'termos-de-servico', 'privacidade', 'reembolso', 'cookies']));
  });

  it('as regras dos textos batem com o app (preços, prazos, contato)', () => {
    const servico = textoFinal(acharDoc('termos-de-servico')!);
    expect(servico).toContain('R$ 39,90');
    expect(servico).toContain('R$ 89,90');
    expect(servico).toContain('R$ 14,90');
    expect(servico).toContain('30 dias');
    expect(servico).toContain('7 dias de antecedência');
    expect(textoFinal(acharDoc('reembolso')!)).toContain('art. 49');
    expect(textoFinal(acharDoc('privacidade')!)).toContain('boiforteapp@gmail.com');
  });
});

describe('versão dos textos no servidor', () => {
  it('a migração registra a versão atual com o resumo sha256 de cada texto', async () => {
    const pasta = join(RAIZ, 'supabase', 'migrations');
    const arqs = readdirSync(pasta).filter((f) => f.endsWith('.sql')).sort()
      .filter((f) => readFileSync(join(pasta, f), 'utf8').includes('-- INICIO VERSAO LEGAL'));
    expect(arqs.length).toBeGreaterThan(0);
    const arq = join(pasta, arqs[arqs.length - 1]);
    const sql = readFileSync(arq, 'utf8');
    const re = /(-- INICIO VERSAO LEGAL\n)([\s\S]*?)(-- FIM VERSAO LEGAL)/;
    const esperado = (await sqlDaVersao()) + '\n';
    if (ATUALIZAR) writeFileSync(arq, sql.replace(re, (_m, a, _b, c) => a + esperado + c));
    expect(re.exec(readFileSync(arq, 'utf8'))![2], 'rode npm run gerar-legais e suba VERSAO_LEGAL se o texto mudou depois de rodar a migração').toBe(esperado);
  });
});

describe('páginas públicas', () => {
  it(`as páginas em ${SAIDA}/ são iguais ao texto do app`, () => {
    for (const p of paginasPublicas()) {
      const arq = join(RAIZ, SAIDA, p.arquivo);
      if (ATUALIZAR) writeFileSync(arq, p.html);
      expect(existsSync(arq), `${p.arquivo}: rode npm run gerar-legais`).toBe(true);
      expect(readFileSync(arq, 'utf8'), `${p.arquivo}: rode npm run gerar-legais`).toBe(p.html);
      expect(p.html).not.toMatch(/<script/i);
    }
  });

  it('a página de apagar a conta mostra o nome do app e o caminho por e-mail (exigência da Play Store)', () => {
    const p = paginasPublicas().find((x) => x.arquivo === 'excluir-conta.html')!;
    expect(p.html).toContain('BoiForteApp');
    expect(p.html).toContain('boiforteapp@gmail.com');
    expect(p.html).toContain('Apagar minha conta');
  });
});
