// Teste da página de vendas (raiz do site) e da ligação com o app, que abre em /app/.
// Uso: npm run build && node e2e/site.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const { mkdirSync, readFileSync } = require('node:fs');
const path = require('node:path');

const PORTA = 4180;
const URL = `http://localhost:${PORTA}/`;
const SITE = 'https://boiforteapp.com.br/';
const FOTOS = path.join(__dirname, 'screens');
mkdirSync(FOTOS, { recursive: true });

let falhas = 0;
function confere(cond, msg) {
  if (cond) console.log('  ✓ ' + msg);
  else { console.log('  ✗ ' + msg); falhas++; }
}

(async () => {
  // Serve o dist inteiro (site na raiz + app em /app/), como o GitHub Pages.
  const srv = spawn(path.join(__dirname, '..', 'node_modules', '.bin', 'vite'), ['preview', '--outDir', 'dist', '--port', String(PORTA), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
  await new Promise((ok, falha) => {
    srv.stdout.on('data', (d) => d.toString().includes('Local') && ok());
    srv.on('exit', (c) => falha(new Error('servidor de teste não abriu (porta ocupada?) código ' + c)));
  }).catch((e) => { console.log('ERRO: ' + e.message); process.exit(1); });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
  await ctx.route(/supabase\.co/, (r) => r.abort());
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });

  try {
    console.log('1. Página de vendas');
    const resp = await page.goto(URL);
    confere(resp.status() === 200, 'a raiz abre a página de vendas');
    confere(new globalThis.URL(page.url()).pathname === '/', 'visitante novo fica na página (não vai para o app)');
    const titulo = await page.title();
    confere(/BoiForteApp/.test(titulo) && titulo.length <= 70, `título com o nome do app (${titulo.length} letras)`);
    const desc = await page.locator('meta[name=description]').getAttribute('content');
    confere(desc.length >= 70 && desc.length <= 160, `descrição para o Google com ${desc.length} letras`);
    confere(await page.locator('link[rel=canonical]').getAttribute('href') === SITE, 'endereço canônico é o domínio próprio');
    confere((await page.locator('meta[property="og:image"]').getAttribute('content')) === SITE + 'img/compartilhar.jpg', 'imagem para o WhatsApp/Facebook');
    confere(await page.locator('h1').count() === 1, 'um título principal (h1) só');
    const blocos = await page.locator('script[type="application/ld+json"]').allTextContents();
    const dados = blocos.map((b) => JSON.parse(b));
    const tipos = dados.flatMap((d) => (d['@graph'] || [d]).map((x) => x['@type']));
    confere(['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage'].every((t) => tipos.includes(t)), 'dados estruturados: empresa, site, aplicativo e dúvidas');
    const faq = dados.flatMap((d) => d['@graph'] || [d]).find((x) => x['@type'] === 'FAQPage');
    const perguntasNaTela = await page.locator('details.pergunta summary').allTextContents();
    confere(faq.mainEntity.length === perguntasNaTela.length && faq.mainEntity.every((q, i) => q.name === perguntasNaTela[i].trim()), `as ${perguntasNaTela.length} dúvidas dos dados estruturados são as mesmas da tela`);
    const app = dados.flatMap((d) => d['@graph'] || [d]).find((x) => x['@type'] === 'SoftwareApplication');
    // Cada preço da tela (data-preco) tem de estar escrito igual no texto e nos dados estruturados.
    const precosTela = await page.locator('.plano [data-preco]').evaluateAll((l) => l.map((e) => [e.dataset.preco, e.textContent]));
    const escritoIgual = precosTela.every(([v, txt]) => txt.includes('R$ ' + v.replace('.', ',')));
    const nosDados = app.offers.map((o) => o.price).sort().join();
    confere(escritoIgual && nosDados === precosTela.map(([v]) => v).sort().join(), `preços dos dados estruturados iguais aos da tela (${precosTela.map(([v]) => v).join(', ')})`);
    confere(await page.getByText('30 dias grátis para testar').isVisible(), 'mostra o teste de 30 dias grátis');
    const imgs = await page.locator('img').evaluateAll((l) => l.map((i) => { i.loading = 'eager'; return i.currentSrc || i.src; }));
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    const quebradas = await page.locator('img').evaluateAll((l) => l.filter((i) => !i.naturalWidth).map((i) => i.src));
    confere(imgs.length >= 5 && quebradas.length === 0, `todas as ${imgs.length} imagens abrem` + (quebradas.length ? ': ' + quebradas.join(', ') : ''));
    const largura = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    confere(largura <= 0, 'no celular, nada passa da largura da tela');
    const links = await page.locator('a[href]').evaluateAll((l) => [...new Set(l.map((a) => a.href))]);
    const locais = links.filter((h) => h.startsWith(URL) && !h.includes('#'));
    const ruins = [];
    for (const h of locais) { const r = await page.request.get(h); if (r.status() !== 200) ruins.push(`${h} (${r.status()})`); }
    confere(ruins.length === 0, `links da página funcionam (${locais.length})` + (ruins.length ? ': ' + ruins.join(', ') : ''));
    const zap = links.filter((h) => h.includes('wa.me'));
    const { WHATSAPP } = await import('../scripts/montarSite.mjs');
    confere(WHATSAPP ? zap.length > 0 && zap.every((h) => h.startsWith(`https://wa.me/${WHATSAPP}`)) : zap.length === 0,
      WHATSAPP ? `botões do WhatsApp com o número ${WHATSAPP}` : 'sem número, o botão do WhatsApp não aparece');
    await page.screenshot({ path: path.join(FOTOS, 'site-celular.png'), fullPage: true });
    confere(erros.length === 0, 'sem erro nem bloqueio de segurança (CSP) na página' + (erros.length ? ': ' + erros.join(' | ') : ''));

    console.log('2. Arquivos para o Google');
    const robots = await page.request.get(URL + 'robots.txt');
    confere(robots.status() === 200 && (await robots.text()).includes(`Sitemap: ${SITE}sitemap.xml`), 'robots.txt aponta o sitemap');
    const sitemap = await (await page.request.get(URL + 'sitemap.xml')).text();
    confere(sitemap.includes(`<loc>${SITE}</loc>`) && !sitemap.includes('/app/'), 'sitemap tem a página de vendas e não tem o app');
    const appHtml = await (await page.request.get(URL + 'app/')).text();
    confere(/<meta name="robots" content="noindex"/.test(appHtml), 'o app não aparece no Google (noindex)');
    const ico = await page.request.get(URL + 'favicon.ico');
    confere(ico.status() === 200, 'ícone do site (favicon) na raiz');

    console.log('3. Do site para o app');
    await page.getByRole('link', { name: 'Testar 30 dias grátis' }).first().click();
    await page.waitForURL(/\/app\/$/);
    const temNuvem = await page.getByTestId('telaEntrada').waitFor({ timeout: 8000 }).then(() => true, () => false);
    const temApp = temNuvem || (await page.locator('nav.baixo').count()) > 0;
    confere(temApp, '"Testar 30 dias grátis" abre o app em /app/' + (temNuvem ? ' (tela de entrada)' : ''));
    const escopo = await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      return (await navigator.serviceWorker.getRegistration()).scope;
    });
    confere(escopo === URL + 'app/', 'o app guarda os arquivos para abrir sem internet (service worker em /app/)');
    const manifesto = await page.evaluate(() => document.querySelector('link[rel=manifest]').href);
    const man = await (await page.request.get(manifesto)).json();
    confere(manifesto === URL + 'app/manifest.webmanifest' && man.start_url === './', 'ícone instalado abre o app em /app/');
    await page.goto(URL);
    await page.getByRole('link', { name: 'Entrar', exact: true }).click();
    await page.waitForURL(/\/app\/$/);
    confere(true, 'botão Entrar do topo leva ao app');

    console.log('4. Endereços antigos e volta da entrada');
    // O que vem depois do # ou do ? vai junto para o app (que lê e limpa o endereço sozinho).
    const vistos = [];
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) vistos.push(f.url()); });
    const casos = [
      ['#/lotes', 'link antigo do app (#/lotes)'],
      ['#access_token=abc&type=recovery', 'link do e-mail de nova senha'],
      ['#error=access_denied&error_description=Negado', 'volta do Google com erro'],
      ['?code=xyz', 'volta do Google/Apple com código'],
    ];
    for (const [de, nome] of casos) {
      vistos.length = 0;
      await page.goto(URL + de);
      await page.waitForURL((u) => u.pathname === '/app/', { timeout: 5000 }).catch(() => {});
      confere(vistos.includes(URL + 'app/' + de), `${nome} vai para o app com o ${de[0]}... junto`);
    }
    await page.goto('about:blank');
    await page.goto(URL + '#planos');
    await page.waitForTimeout(300);
    confere(new globalThis.URL(page.url()).pathname === '/', 'âncora da própria página (#planos) não sai da página');

    console.log('5. App instalado antes da mudança (ícone abre a raiz)');
    const ctx2 = await browser.newContext({ ...devices['iPhone 13'], locale: 'pt-BR' });
    await ctx2.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }));
    await ctx2.route(/supabase\.co/, (r) => r.abort());
    const p2 = await ctx2.newPage();
    await p2.goto(URL);
    await p2.waitForURL(URL + 'app/', { timeout: 5000 }).catch(() => {});
    confere(p2.url() === URL + 'app/', 'app instalado na tela do iPhone abre direto o app');
    await ctx2.close();

    console.log('6. Computador');
    const ctx3 = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'pt-BR' });
    const p3 = await ctx3.newPage();
    await p3.goto(URL);
    confere(await p3.getByRole('navigation', { name: 'Seções da página' }).isVisible(), 'no computador o topo mostra Funções, Planos, Dúvidas e Suporte');
    const larg3 = await p3.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    confere(larg3 <= 0, 'no computador, nada passa da largura da tela');
    await p3.evaluate(() => Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); })));
    await p3.screenshot({ path: path.join(FOTOS, 'site-computador.png'), fullPage: true });
    await ctx3.close();

    // O build não pode ter deixado marcador sem trocar.
    const bruto = readFileSync(path.join(__dirname, '..', 'dist', 'index.html'), 'utf8');
    confere(!/%(SITE|SCRIPTS|FAQ|WHATSAPP)%/.test(bruto), 'build trocou todos os marcadores (%SITE% etc.)');
  } catch (e) {
    console.log('ERRO: ' + e.message);
    falhas++;
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo na página de vendas.');
  process.exit(falhas ? 1 : 0);
})();
