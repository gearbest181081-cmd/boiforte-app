// Monta o site público (página de vendas) na raiz do dist, ao lado do app (dist/app, feito pelo vite build).
// Roda no fim do `npm run build`. O resultado publicado fica assim:
//   /            página de vendas (site/index.html), robots.txt, sitemap.xml, políticas
//   /app/        o app (PWA)
//
// O que este script faz, além de copiar a pasta site/:
//   - troca %SITE% pelo endereço do site (canônico, sitemap, robots, dados estruturados);
//   - põe na Content-Security-Policy o hash de cada <script> escrito dentro da página (nada de 'unsafe-inline');
//   - políticas (privacidade.html, termos.html...): se ainda não existirem, o link some do rodapé (nada de link quebrado);
//   - gera o sitemap.xml só com as páginas que existem;
//   - confere todos os links e imagens das páginas: se algum apontar para arquivo que não existe, o build falha;
//   - confere que nada sensível ficou à vista de quem inspeciona o site (scripts/conferirVazamento.mjs).
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conferirPasta } from './conferirVazamento.mjs';

/** Endereço oficial do site. Trocou o domínio? Troque só aqui. */
export const SITE = 'https://boiforteapp.com.br/';

/** WhatsApp do atendimento, só números com DDI e DDD (ex.: '5563999990000'). Vazio = o botão do WhatsApp não aparece. */
export const WHATSAPP = '5563984484457';

/** Páginas públicas das políticas (feitas a partir dos textos do app). Entram no sitemap e no rodapé quando existem. */
export const POLITICAS = ['privacidade.html', 'termos.html', 'termos-de-servico.html', 'reembolso.html', 'cookies.html', 'excluir-conta.html'];

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const FONTE = join(RAIZ, 'site');
const DIST = join(RAIZ, 'dist');
const APP = join(DIST, 'app');

/** Hash (CSP) de cada <script> sem src escrito na página. */
export function hashesDosScripts(html) {
  const hashes = [];
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    if (/type="application\/ld\+json"/.test(m[0])) continue; // dados estruturados não rodam: não precisam de hash
    hashes.push(`'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  }
  return hashes;
}

/** Tira da página os links para arquivos que não existem e estão marcados com data-se-existir. */
export function tirarLinksAusentes(html, existe) {
  // <li data-se-existir="x.html">...</li>: some o item inteiro
  html = html.replace(/<li data-se-existir="([^"]+)">[\s\S]*?<\/li>\s*/g, (tudo, arq) => (existe(arq) ? tudo : ''));
  // <a data-se-existir="x.html" href="x.html">texto</a>: fica só o texto
  html = html.replace(/<a data-se-existir="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/g, (tudo, arq, _attrs, texto) => (existe(arq) ? tudo : texto));
  return html;
}

/** Tira o texto das tags e junta os espaços (para os dados estruturados). */
function soTexto(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

/** Perguntas frequentes da página (<details class="pergunta">) no formato do Google (FAQPage), iguais às da tela. */
export function perguntasEmJson(html) {
  const lista = [];
  for (const m of html.matchAll(/<details class="pergunta"><summary>([\s\S]*?)<\/summary><div class="resp">([\s\S]*?)<\/div><\/details>/g)) {
    lista.push({ '@type': 'Question', name: soTexto(m[1]), acceptedAnswer: { '@type': 'Answer', text: soTexto(m[2]) } });
  }
  return lista;
}

/** '5563984484457' -> '(63) 98448-4457' (o número como as pessoas leem). */
export function whatsappEscrito(numero) {
  const m = numero.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : '+' + numero;
}

/** Botão do WhatsApp: com número, põe o número; sem número, tira o botão (e o que estiver marcado com data-whatsapp). */
export function ajustarWhatsApp(html, numero) {
  if (numero) return html.replaceAll('%WHATSAPP%', numero).replaceAll('%WHATSAPP_ESCRITO%', whatsappEscrito(numero));
  html = html.replace(/<li data-whatsapp[^>]*>[\s\S]*?<\/li>\s*/g, '');
  html = html.replace(/,?\s*"telephone": "[^"]*%WHATSAPP[^"]*"/g, '');
  return html.replace(/<a [^>]*data-whatsapp[^>]*>[\s\S]*?<\/a>\s*/g, '');
}

/** Links e imagens locais da página (sem http, mailto, tel, âncora). */
export function enderecosLocais(html) {
  const lista = [];
  for (const m of html.matchAll(/\s(?:href|src|srcset)="([^"]+)"/g)) {
    for (const parte of m[1].split(',')) {
      const u = parte.trim().split(/\s+/)[0];
      if (!u || /^(https?:|mailto:|tel:|data:|#|\/\/)/.test(u)) continue;
      lista.push(u.split('#')[0].split('?')[0]);
    }
  }
  return lista.filter(Boolean);
}

function montar() {
  if (!existsSync(join(APP, 'index.html'))) throw new Error('Rode o vite build antes: dist/app/index.html não existe.');
  // Limpa a raiz do dist (sobras de builds antigos), menos o app.
  for (const n of readdirSync(DIST)) if (n !== 'app') rmSync(join(DIST, n), { recursive: true, force: true });
  cpSync(FONTE, DIST, { recursive: true });

  // Políticas que o app publicou dentro de /app/ e ainda não estão no site: copia para a raiz.
  for (const p of POLITICAS) if (!existsSync(join(DIST, p)) && existsSync(join(APP, p))) cpSync(join(APP, p), join(DIST, p));
  const existe = (arq) => existsSync(join(DIST, arq));
  const versao = Date.now().toString(36);

  const paginas = readdirSync(DIST).filter((n) => n.endsWith('.html'));
  for (const nome of [...paginas, 'robots.txt', 'sw.js']) {
    const arq = join(DIST, nome);
    if (!existsSync(arq)) continue;
    let txt = readFileSync(arq, 'utf8').replaceAll('%SITE%', SITE).replaceAll('__VERSAO__', versao);
    if (nome.endsWith('.html')) {
      txt = tirarLinksAusentes(txt, existe);
      txt = ajustarWhatsApp(txt, WHATSAPP);
      if (txt.includes('%FAQ%')) txt = txt.replace('%FAQ%', () => JSON.stringify(perguntasEmJson(txt)));
      txt = txt.replace('%SCRIPTS%', hashesDosScripts(txt).join(' '));
    }
    writeFileSync(arq, txt);
  }

  // Sitemap: a página de vendas e as políticas publicadas.
  const urls = ['', ...POLITICAS.filter(existe)];
  writeFileSync(join(DIST, 'sitemap.xml'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => `  <url><loc>${SITE}${u}</loc></url>`).join('\n') + '\n</urlset>\n');

  // Confere links e imagens das páginas do site.
  const faltando = [];
  for (const nome of readdirSync(DIST).filter((n) => n.endsWith('.html'))) {
    const html = readFileSync(join(DIST, nome), 'utf8');
    for (const m of html.matchAll(/%(SITE|SCRIPTS|FAQ|WHATSAPP|WHATSAPP_ESCRITO)%/g)) faltando.push(`${nome}: marcador ${m[0]} não trocado`);
    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      try { JSON.parse(m[1]); } catch (e) { faltando.push(`${nome}: dados estruturados (JSON-LD) inválidos: ${e.message}`); }
    }
    for (const u of enderecosLocais(html)) {
      const alvo = join(DIST, decodeURIComponent(u));
      if (!existsSync(u.endsWith('/') ? join(alvo, 'index.html') : alvo)) faltando.push(`${nome}: ${u}`);
    }
  }
  if (faltando.length) throw new Error('Problema no site:\n  ' + faltando.join('\n  '));
  const vazou = conferirPasta(DIST);
  if (vazou.length) throw new Error('O site publicado mostraria o que não deve:\n  ' + vazou.join('\n  '));
  console.log(`site montado em dist/ (${paginas.length} página(s), ${urls.length} no sitemap); app em dist/app/`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) montar();
