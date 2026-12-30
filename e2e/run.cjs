// Teste de ponta a ponta: abre o app num celular simulado e faz o caminho do produtor.
// Uso: npm run build && node e2e/run.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const { mkdirSync } = require('node:fs');
const path = require('node:path');

const PORTA = 4179;
const URL = `http://localhost:${PORTA}/`;
const FOTOS = path.join(__dirname, 'screens');
mkdirSync(FOTOS, { recursive: true });

let falhas = 0;
function confere(cond, msg) {
  if (cond) console.log('  ✓ ' + msg);
  else { console.log('  ✗ ' + msg); falhas++; }
}

(async () => {
  const srv = spawn(path.join(__dirname, '..', 'node_modules', '.bin', 'vite'), ['preview', '--port', String(PORTA), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
  await new Promise((ok, falha) => {
    srv.stdout.on('data', (d) => d.toString().includes('Local') && ok());
    srv.on('exit', (c) => falha(new Error('servidor de teste não abriu (porta ocupada?) código ' + c)));
  }).catch((e) => { console.log('ERRO: ' + e.message); process.exit(1); });
  const browser = await chromium.launch();
  // Termos: quem entra precisa aceitar a versão atual e o aviso de cookies aparece na primeira vez.
  // As outras partes do teste não são sobre isso: cada celular de teste já vem com o aceite da conta que entrar
  // e o aviso visto. A parte 31 usa um celular sem isso (novoCelularSemTermos) para testar a tela de aceite.
  const VERSAO_LEGAL = /VERSAO_LEGAL = '([^']+)'/.exec(require('node:fs').readFileSync(path.join(__dirname, '..', 'src', 'legal', 'documentos.ts'), 'utf8'))[1];
  const novoCelularSemTermos = browser.newContext.bind(browser);
  browser.newContext = async (opcoes) => {
    const c = await novoCelularSemTermos(opcoes);
    await c.addInitScript((versao) => {
      try {
        localStorage.setItem('boiforte-aviso-cookies', versao);
        const id = JSON.parse(localStorage.getItem('boiforte-sessao') ?? 'null')?.user?.id;
        if (!id) return;
        const l = JSON.parse(localStorage.getItem('boiforte-termos-aceitos') ?? '[]');
        if (!l.some((x) => x.usuario === id && x.versao === versao)) {
          localStorage.setItem('boiforte-termos-aceitos', JSON.stringify([...l, { usuario: id, versao, em: new Date().toISOString(), enviado: true }]));
        }
      } catch { /* página sem armazenamento */ }
    }, VERSAO_LEGAL);
    return c;
  };
  const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('dialog', (d) => d.accept());
  const foto = (n) => page.screenshot({ path: path.join(FOTOS, n + '.png'), fullPage: true });
  // Toca no "Gerar PDF" do fim da simulação e confere o arquivo baixado (no teste o navegador não tem o compartilhar do celular).
  const baixarPdfSim = async (pg, nomeEsperado, salvarComo, testid = 'gerarPdf') => {
    const fsx = require('node:fs');
    const botao = pg.getByTestId(testid).getByRole('button');
    // o aviso do PDF anterior e a barra de baixo ficam por cima do fim da tela: espera o aviso sumir e põe o botão no meio
    await pg.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
    await botao.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    // No CI às vezes o toque cai em outro elemento (cartão de cima ou a barra de baixo) por alguns segundos;
    // se o toque não sair em 8 s, manda o clique direto no botão: o que se testa aqui é o PDF.
    const [d] = await Promise.all([pg.waitForEvent('download'), botao.click({ timeout: 8000 }).catch(() => botao.dispatchEvent('click'))]);
    const nome = d.suggestedFilename();
    const destino = path.join(FOTOS, salvarComo || nome);
    await d.saveAs(destino);
    const ok = fsx.readFileSync(destino).subarray(0, 5).toString() === '%PDF-';
    confere(ok && nomeEsperado.test(nome), `Gerar PDF: ${nome}`);
    return destino;
  };
  // O teste não fala com o servidor de verdade: toda chamada à nuvem falha como se estivesse sem sinal.
  await ctx.route(/supabase\.co/, (r) => r.abort());
  // Sessão de mentira guardada no celular (como a biblioteca guarda depois da entrada pelo e-mail).
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  /** Data da planilha do exemplo como aparece hoje: as datas do exemplo andam junto com o calendário (carregarExemplo em src/exemplo.ts). */
const dataExemplo = (iso) => {
  const hoje = new Date(); const dia = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const andar = Math.max(0, Math.round((dia - Date.parse('2026-11-23')) / 864e5));
  return new Date(Date.parse(iso) + andar * 864e5).toISOString().slice(0, 10);
};
const brExemplo = (iso) => dataExemplo(iso).split('-').reverse().join('/');
const sessaoFalsa = (id, email) => {
    const exp = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
    return JSON.stringify({
      access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, email, role: 'authenticated', exp })}.x`,
      token_type: 'bearer', expires_in: 30 * 24 * 3600, expires_at: exp, refresh_token: 'teste-' + id,
      user: { id, aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: '2026-11-23T00:00:00Z' },
    });
  };
  const entrarComo = (id, email) => page.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa(id, email));

  try {
    console.log('0. Tela de entrada');
    await page.goto(URL);
    const nuvemNoBuild = await page.getByTestId('entrarSenha').waitFor({ timeout: 4000 }).then(() => true, () => false);
    if (nuvemNoBuild) {
      confere(!(await page.locator('nav.baixo').count()), 'sem entrar, o app não mostra o menu nem os dados');
      await foto('00-entrada');
      await page.locator('input[name=email]').fill('produtor@exemplo.com');
      await page.locator('input[name=senha]').fill('boi2026forte');
      confere(await page.locator('input[name=senha]').getAttribute('type') === 'password', 'a senha aparece escondida');
      await page.getByRole('button', { name: 'Mostrar a senha' }).click();
      confere(await page.locator('input[name=senha]').getAttribute('type') === 'text', 'botão Ver mostra a senha');
      await page.getByRole('button', { name: 'Entrar', exact: true }).click();
      await page.getByText('Sem internet agora').first().waitFor();
      confere(true, 'sem sinal, a entrada avisa em português simples');
      await page.getByRole('button', { name: 'Primeiro acesso? Criar minha senha' }).click();
      await page.getByTestId('primeiroAcesso').waitFor();
      confere((await page.locator('input[name=email]').inputValue()) === 'produtor@exemplo.com', 'primeiro acesso já traz o e-mail digitado');
      await foto('00b-primeiro-acesso');
      await page.getByRole('button', { name: 'Mandar link de confirmação' }).click();
      await page.getByText('Sem internet agora').first().waitFor();
      await page.getByRole('button', { name: 'Já tenho senha: entrar' }).click();
      await page.getByRole('button', { name: 'Esqueci minha senha' }).click();
      await page.getByRole('button', { name: 'Mandar link para nova senha' }).waitFor();
      confere(true, 'tela de esqueci a senha manda link');
      // Entrou pelo link do e-mail: o app pede para cadastrar a senha antes de abrir.
      await entrarComo('11111111-1111-4111-8111-111111111111', 'produtor@exemplo.com');
      await page.evaluate(() => localStorage.setItem('boiforte-cadastrar-senha', '1'));
      await page.reload();
      await page.getByTestId('criarSenha').waitFor();
      confere(!(await page.locator('nav.baixo').count()), 'depois do link, pede a senha antes de abrir o app');
      await page.locator('input[name=nova-senha]').fill('abc');
      await page.getByText('pelo menos 8').waitFor();
      await page.locator('input[name=nova-senha]').fill('boi2026forte');
      await page.locator('input[name=repetir-senha]').fill('boi2026fort');
      await page.getByText('As duas senhas não estão iguais.').waitFor();
      confere(true, 'cadastro de senha explica senha curta e senhas diferentes');
      await foto('00c-criar-senha');
      await page.evaluate(() => localStorage.removeItem('boiforte-cadastrar-senha'));
      await page.reload();

      console.log('0b. Entrar com Google e Apple');
      {
        const ctxS = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
        await ctxS.route(/supabase\.co/, (r) => r.abort());
        const ps = await ctxS.newPage();
        ps.on('pageerror', (e) => erros.push(e.message));
        // O servidor diz que Google e Apple estão ligados; a conta ainda não tem senha.
        await ps.route(/\/auth\/v1\/settings/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ external: { google: true, apple: true, email: true } }) }));
        await ps.route(/\/rest\/v1\/rpc\/tenho_senha/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: 'false' }));
        let foiPara = '';
        await ps.route(/\/auth\/v1\/authorize/, (r) => { foiPara = r.request().url(); return r.fulfill({ status: 200, contentType: 'text/html', body: '<p>tela do Google</p>' }); });
        await ps.goto(URL);
        await ps.getByTestId('entrarSocial').waitFor();
        confere(await ps.getByRole('button', { name: 'Continuar com o Google' }).isVisible() && await ps.getByRole('button', { name: 'Continuar com a Apple' }).isVisible(),
          'Google e Apple aparecem como entrada principal');
        confere(!(await ps.getByTestId('entrarSenha').count()), 'e-mail e senha ficam guardados atrás de um botão');
        await ps.screenshot({ path: path.join(FOTOS, '00d-entrar-google-apple.png') });
        await ps.getByRole('button', { name: 'Entrar com e-mail e senha' }).click();
        await ps.getByTestId('entrarSenha').waitFor();
        confere(true, 'o botão abre o e-mail e a senha');
        await ps.getByRole('button', { name: 'Continuar com o Google' }).click();
        await ps.getByText('tela do Google').waitFor();
        const u = new globalThis.URL(foiPara);
        confere(u.searchParams.get('provider') === 'google' && (u.searchParams.get('redirect_to') ?? '').startsWith(URL), 'o botão leva para o Google e volta para o app');
        // Voltou do Google cancelado: avisa em português e o endereço fica limpo.
        await ps.goto(URL + '#error=access_denied&error_description=The+user+denied+access');
        await ps.locator('.toast', { hasText: 'A entrada foi cancelada' }).waitFor();
        confere(!(await ps.evaluate(() => location.hash)).includes('error'), 'cancelou no Google: avisa e limpa o endereço');
        // Entrou pelo Google: abre o app direto, sem pedir para criar senha.
        const sessaoGoogle = JSON.parse(sessaoFalsa('33333333-3333-4333-8333-333333333333', 'produtor@gmail.com'));
        sessaoGoogle.user.app_metadata = { provider: 'google', providers: ['google'] };
        await ps.evaluate((v) => localStorage.setItem('boiforte-sessao', v), JSON.stringify(sessaoGoogle));
        await ps.reload();
        await ps.getByText('Bem-vindo ao BoiForteApp').waitFor();
        confere(!(await ps.getByTestId('criarSenha').count()), 'quem entrou pelo Google não precisa criar senha');
        // Mesma situação com e-mail: pede a senha (a regra antiga continua).
        await ps.evaluate((v) => { localStorage.clear(); localStorage.setItem('boiforte-sessao', v); }, sessaoFalsa('44444444-4444-4444-8444-444444444444', 'outro@exemplo.com'));
        await ps.reload();
        await ps.getByTestId('criarSenha').waitFor();
        confere(true, 'quem entrou pelo link do e-mail ainda cria a senha');
        await ctxS.close();
      }
    } else console.log('  (build sem nuvem: o app abre direto)');

    console.log('1. Primeira abertura');
    await page.getByText('Bem-vindo ao BoiForteApp').waitFor();
    confere(true, 'tela de boas-vindas aparece');
    await foto('01-boas-vindas');

    console.log('2. Cadastrar fazenda, módulo (com a área) e piquete');
    await page.getByRole('link', { name: /cadastrar minha fazenda/i }).click();
    await page.locator('input[name=fazendaNome]').fill('Fazenda Boa Vista');
    await page.getByRole('button', { name: 'Salvar fazenda' }).click();
    await page.getByRole('heading', { name: 'Fazenda Boa Vista' }).waitFor();
    await page.getByRole('button', { name: '+ Módulo' }).click();
    await page.locator('input[name=moduloNome]').fill('Retiro de baixo');
    await page.getByRole('button', { name: 'Salvar módulo' }).click();
    await page.locator('.toast', { hasText: 'Informe a área do módulo em hectares.' }).waitFor();
    confere(true, 'módulo sem a área não salva');
    await page.locator('.toast').click({ timeout: 1000 }).catch(() => {}); // fecha o aviso (some sozinho em 5 s)
    await page.locator('input[name=moduloArea]').fill('30');
    await foto('02a-novo-modulo');
    await page.getByRole('button', { name: 'Salvar módulo' }).click();
    await page.getByTestId('areaModulo').waitFor();
    confere((await page.getByTestId('areaModulo').innerText()).includes('Área: 30 ha · piquetes: 0 ha · sobram 30 ha'), 'módulo mostra a área e quanto sobra');
    await page.getByRole('button', { name: '+ Piquete' }).click();
    await page.getByLabel('Nome do piquete', { exact: true }).fill('Piquete 3');
    confere(await page.getByText('Cabe até 30 ha neste módulo.').isVisible(), 'campo de área do piquete diz quanto cabe');
    await page.locator('input[name=piqueteArea]').fill('35');
    await page.getByTestId('passouAreaModulo').waitFor();
    confere((await page.getByTestId('passouAreaModulo').innerText()).includes('Este piquete pode ter no máximo 30 ha.'), 'avisa na hora que 35 ha passa da área do módulo');
    await page.getByRole('button', { name: 'Salvar piquete' }).click();
    await page.locator('.toast.erro', { hasText: 'O módulo Retiro de baixo tem 30 ha. Este piquete pode ter no máximo 30 ha.' }).waitFor();
    confere(!(await page.getByRole('link', { name: /Piquete 3/ }).count()), 'piquete maior que o módulo não é salvo');
    await foto('02b-piquete-passa-da-area');
    await page.locator('.toast').click({ timeout: 1000 }).catch(() => {}); // fecha o aviso (some sozinho em 5 s)
    await page.locator('input[name=piqueteArea]').fill('12');
    confere(!(await page.getByTestId('passouAreaModulo').count()), '12 ha cabe: o aviso some');
    await page.getByRole('button', { name: 'Salvar piquete' }).click();
    await page.getByRole('link', { name: /Piquete 3/ }).waitFor();
    confere((await page.getByTestId('areaModulo').innerText()).includes('piquetes: 12 ha · sobram 18 ha'), 'depois de salvar, sobram 18 ha no módulo');
    await page.getByRole('button', { name: '✏️ Editar módulo' }).click();
    await page.locator('input[name=modArea]').fill('10');
    await page.getByTestId('moduloMenorQuePiquetes').waitFor();
    confere(true, 'área do módulo menor que os piquetes avisa na hora');
    await page.getByRole('button', { name: 'Cancelar' }).click();
    // Renomear o módulo (pedido do Luiz): o nome errado vira "Retiro de cima" e a área continua a mesma.
    await page.getByRole('button', { name: '✏️ Editar módulo' }).click();
    confere((await page.locator('input[name=modNome]').inputValue()) === 'Retiro de baixo', 'editar módulo já traz o nome atual');
    await page.locator('input[name=modNome]').fill('Retiro de cima');
    await foto('02c-editar-modulo');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await page.getByTestId('blocoModulo').locator('b', { hasText: 'Retiro de cima' }).waitFor();
    confere((await page.getByTestId('areaModulo').innerText()).includes('Área: 30 ha'), 'módulo renomeado, área mantida');
    confere(true, 'fazenda, módulo e piquete salvos');
    await foto('02-fazenda');

    console.log('3. Criar lote pelo peso médio');
    await page.goto(URL + '#/lotes/novo');
    await page.locator('input[name=nome]').fill('Lote 5');
    // Na Cria o lote não tem peso alvo (a venda segue outros critérios). Com o módulo de Cria, a Cria sai desta tela.
    const opcaoCria = page.getByRole('radio', { name: 'Cria', exact: true });
    if (await opcaoCria.count()) {
      await opcaoCria.click();
      confere(!(await page.locator('input[name=pesoAlvo]').count()), 'lote de Cria sem o campo Peso alvo');
      await foto('02b-novo-lote-cria');
    }
    await page.getByRole('radio', { name: /TIP/ }).click();
    confere((await page.locator('input[name=pesoAlvo]').inputValue()) === '540', 'na TIP o Peso alvo aparece com a sugestão de 540 kg');
    await page.locator('input[name=qtd]').fill('40');
    await page.locator('input[type=date]').fill('2026-09-01');
    await page.locator('input[name=pesoEntrada]').fill('300');
    await page.locator('input[name=pesoAlvo]').fill('450');
    await page.locator('input[name=gmdMeta]').fill('0,9');
    await page.locator('select[name=piquete]').selectOption({ label: 'Retiro de cima › Piquete 3' });
    await page.getByRole('button', { name: 'Salvar lote' }).click();
    await page.getByRole('heading', { name: 'Lote 5' }).waitFor();
    confere(await page.getByText('300 kg').first().isVisible(), 'pesagem de entrada registrada (300 kg)');

    console.log('4. Pesagem do lote (peso médio) e GMD');
    await page.getByRole('link', { name: 'Nova pesagem' }).click();
    await page.locator('input[type=date]').fill('2026-10-01');
    await page.locator('input[name=pesoMedio]').fill('324');
    const previa = await page.getByText('0,800 kg/dia').isVisible();
    confere(previa, 'prévia do GMD = 0,800 kg/dia antes de salvar');
    await page.getByRole('button', { name: 'Salvar pesagem' }).click();
    await page.getByTestId('pesagemSalva').waitFor();
    const relTxt = await page.locator('main').innerText();
    confere(relTxt.includes('GMD desde a pesagem anterior') && relTxt.includes('0,800 kg/dia'), 'depois de salvar, abre o relatório da pesagem com o GMD');
    confere((await page.locator('svg.grafico').count()) === 2, 'relatório mostra a curva de ganho e o GMD por período');
    await foto('03a-relatorio-pesagem');
    await page.getByRole('link', { name: 'Ver o lote' }).click();
    await page.getByRole('heading', { name: 'Lote 5' }).waitFor();
    const txt = await page.locator('main').innerText();
    confere(txt.includes('0,800 kg/dia'), 'GMD do período aparece no resumo');
    confere(/11% abaixo do GMD projetado/.test(txt), 'alerta "11% abaixo do GMD projetado" aparece');
    // (450-324)/0,8 = 157,5 → 158 dias depois de 01/10/2026 = 08/03/2027
    confere(txt.includes('08/03/2027'), 'projeção de saída em 08/03/2027');
    confere(txt.includes('Retiro de cima › Piquete 3'), 'lote ligado ao piquete');
    confere(await page.locator('svg.grafico').isVisible(), 'curva de crescimento desenhada');
    await foto('03-lote-resumo');

    console.log('5. Pesagem um a um com média automática');
    await page.getByRole('link', { name: 'Nova pesagem' }).click();
    await page.locator('input[type=date]').fill('2026-10-31');
    await page.getByRole('radio', { name: /Lote todo/ }).click();
    await page.locator('input[name=pesoTotal]').fill('3480');
    await page.locator('input[name=qtdPesada]').fill('10');
    confere((await page.getByTestId('contaMedia').innerText()).includes('348 kg por cabeça'), 'lote todo na balança: 3.480 kg ÷ 10 cab = 348 kg por cabeça');
    await page.locator('input[name=qtdPesada]').fill('41');
    await page.getByRole('button', { name: 'Salvar pesagem' }).click();
    confere((await page.locator('.toast').last().innerText()).includes('Este lote tem 40 cabeças'), 'lote todo: não salva com mais cabeças do que o lote tem');
    await page.locator('.toast').click({ timeout: 1000 }).catch(() => {});
    await page.locator('input[name=qtdPesada]').fill('10');
    await page.getByRole('button', { name: /Ler o peso pela foto da balança/ }).click();
    confere(await page.getByTestId('fotoPrecisaNuvem').isVisible(), 'foto da balança explica que precisa da nuvem (plano Pro)');
    await foto('04a-pesar-lote-todo');
    await page.getByRole('radio', { name: /Um a um/ }).click();
    const pesos = ['350', '340', '352'];
    for (let i = 0; i < pesos.length; i++) {
      if (i > 0) await page.getByRole('button', { name: '+ Animal' }).click();
      await page.getByLabel(`Peso ${i + 1}`, { exact: true }).fill(pesos[i]);
    }
    confere(await page.getByText('347,3 kg').isVisible(), 'média de 3 animais = 347,3 kg');
    confere((await page.getByTestId('contaPesados').innerText()) === '3 de 40 pesados', 'um a um mostra quantos já foram pesados do lote (3 de 40)');
    // O lote tem 40 cabeças: o + Animal para na 40ª linha.
    for (let i = 3; i < 40; i++) await page.getByRole('button', { name: '+ Animal' }).click();
    await page.getByTestId('loteCompleto').waitFor();
    await page.getByRole('button', { name: '+ Animal' }).click();
    confere((await page.getByLabel('Peso 41', { exact: true }).count()) === 0, '+ Animal não passa das 40 cabeças do lote');
    confere((await page.locator('.toast').last().innerText()).includes('Este lote tem 40 cabeças'), 'avisa que o lote só tem 40 cabeças');
    await foto('04b-um-a-um-lote-completo');
    // Relatório que a balança gera (arquivo): troca a lista pelos pesos do arquivo e usa a data dele.
    await page.locator('input[type=date]').fill('2026-10-30');
    await page.getByTestId('arquivoBalanca').setInputFiles({ name: 'BALANCA.CSV', mimeType: 'text/csv',
      buffer: Buffer.from('Relatorio de pesagem\nData;VID;EID;Peso (kg)\n31/10/2026;1;982000000000001;350,0\n31/10/2026;2;982000000000002;340,0\n31/10/2026;3;982000000000003;352,0\nTotal;;;1042,0\n') });
    await page.locator('.toast', { hasText: 'Relatório lido' }).waitFor({ timeout: 10000 });
    confere((await page.locator('.toast').last().innerText()).includes('3 pesos, média 347,3 kg'), 'relatório da balança: 3 pesos, média 347,3 kg');
    confere((await page.getByTestId('contaPesados').innerText()) === '3 de 40 pesados', 'relatório da balança vira a lista um a um (3 de 40)');
    confere(await page.locator('input[type=date]').inputValue() === '2026-10-31', 'relatório da balança traz a data da pesagem (31/10/2026)');
    await foto('04c-relatorio-da-balanca');
    await page.getByRole('button', { name: 'Salvar pesagem' }).click();
    await page.getByTestId('pesagemSalva').waitFor();
    {
      const fs = require('node:fs');
      const [dP] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enviar PDF (com gráficos)' }).click()]);
      confere(dP.suggestedFilename() === 'pesagem-lote-5-2026-10-31.pdf', 'PDF da pesagem com nome do lote e data');
      const cP = path.join(FOTOS, 'pesagem.pdf');
      await dP.saveAs(cP);
      const pdf = fs.readFileSync(cP).toString('latin1');
      confere(pdf.startsWith('%PDF-') && pdf.includes('(Curva de ganho de peso) Tj'), 'PDF da pesagem com a curva de ganho');
      const [dX] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enviar Excel' }).click()]);
      const cX = path.join(FOTOS, 'pesagem.xlsx');
      await dX.saveAs(cX);
      confere(fs.readFileSync(cX).subarray(0, 2).toString() === 'PK', 'Excel da pesagem gerado');
      const wa = decodeURIComponent(await page.getByRole('link', { name: 'Mandar resumo em texto no WhatsApp' }).getAttribute('href'));
      confere(wa.includes('Pesagem do lote *Lote 5*') && wa.includes('347 kg'), 'resumo da pesagem pronto para o WhatsApp');
    }
    await page.getByRole('link', { name: 'Ver o lote' }).click();
    await page.getByRole('heading', { name: 'Lote 5' }).waitFor();
    await page.getByRole('radio', { name: /Pesagens/ }).click();
    confere((await page.locator('table.tab tbody tr').count()) === 3, 'histórico com 3 pesagens');
    await foto('04-lote-pesagens');

    console.log('6. Lote por cabeça (brinco)');
    await page.goto(URL + '#/lotes/novo');
    await page.locator('input[name=nome]').fill('Novilhas');
    await page.getByRole('radio', { name: 'Fêmea' }).click();
    await page.getByRole('radio', { name: /Por cabeça/ }).click();
    await page.locator('input[type=date]').fill('2026-10-01');
    await page.getByRole('button', { name: 'Salvar lote' }).click();
    await page.getByRole('heading', { name: 'Pesagem' }).waitFor();
    await page.locator('input[type=date]').fill('2026-10-01');
    const ent = [['A1', '200'], ['A2', '210']];
    for (let i = 0; i < ent.length; i++) {
      if (i > 0) await page.getByRole('button', { name: '+ Animal' }).click();
      await page.getByLabel(`Brinco ${i + 1}`, { exact: true }).fill(ent[i][0]);
      await page.getByLabel(`Peso ${i + 1}`, { exact: true }).fill(ent[i][1]);
    }
    await page.getByRole('button', { name: 'Salvar pesagem' }).click();
    await page.getByTestId('pesagemSalva').waitFor();
    await page.getByRole('link', { name: 'Ver o lote' }).click();
    await page.getByRole('heading', { name: 'Novilhas' }).waitFor();
    await page.getByRole('link', { name: 'Nova pesagem' }).click();
    await page.getByLabel('Peso 1', { exact: true }).waitFor();
    confere((await page.getByLabel('Brinco 1', { exact: true }).inputValue()) === 'A1', 'brincos já vêm preenchidos na segunda pesagem');
    await page.locator('input[type=date]').fill('2026-10-31');
    await page.getByLabel('Peso 1', { exact: true }).fill('221');
    await page.getByLabel('Peso 2', { exact: true }).fill('225');
    await page.getByRole('button', { name: 'Salvar pesagem' }).click();
    await page.getByTestId('pesagemSalva').waitFor();
    confere((await page.locator('main').innerText()).includes('Melhor animal'), 'relatório do lote por cabeça mostra o melhor animal');
    await page.getByRole('button', { name: 'A2' }).click();
    await page.getByText('Posição no lote (GMD)').waitFor();
    confere((await page.locator('main').innerText()).includes('2º de 2'), 'relatório do animal A2: posição no lote');
    await foto('05a-relatorio-animal');
    await page.getByRole('link', { name: 'Ver o lote' }).click();
    await page.getByRole('heading', { name: 'Novilhas' }).waitFor();
    await page.getByRole('radio', { name: /Animais/ }).click();
    const tab = await page.locator('table.tab').innerText();
    confere(tab.includes('A1') && tab.includes('0,700'), 'GMD individual do A1 = 0,700');
    confere(tab.includes('0,500'), 'GMD individual do A2 = 0,500');
    await foto('05-animais');

    console.log('7. Início com avisos');
    await page.goto(URL);
    await page.getByText('Lotes ativos').waitFor();
    const ini = await page.locator('main').innerText();
    confere(ini.includes('Fazenda Boa Vista') || (await page.locator('header').innerText()).includes('Fazenda Boa Vista'), 'nome da fazenda no topo');
    confere(/42/.test(ini), 'total de cabeças = 42');
    await foto('06-inicio');

    console.log('8. Sem internet');
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 });
    await ctx.setOffline(true);
    await page.reload();
    await page.getByText('Lotes ativos').waitFor({ timeout: 8000 });
    confere(true, 'app abre sem internet');
    confere(await page.getByText('Sem internet').isVisible(), 'mostra o selo "Sem internet"');
    await page.goto(URL + '#/pesar');
    await page.locator('select[name=lote]').selectOption({ label: 'Lote 5 (40 cab)' });
    await page.locator('input[type=date]').fill(new Date().toISOString().slice(0, 10)); // hoje: o trato usa o peso estimado para hoje
    await page.locator('input[name=pesoMedio]').fill('366');
    await page.getByRole('button', { name: 'Salvar pesagem' }).click();
    await page.getByTestId('pesagemSalva').waitFor();
    confere(true, 'pesagem salva sem internet');
    {
      const [dOff] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enviar PDF (com gráficos)' }).click()]);
      confere(/\.pdf$/.test(dOff.suggestedFilename()), 'relatório em PDF sai mesmo sem internet');
    }
    await foto('07-offline');
    await page.getByRole('link', { name: 'Ver o lote' }).click();
    await page.getByRole('heading', { name: 'Lote 5' }).waitFor();
    await ctx.setOffline(false);
    await page.reload();
    await page.getByRole('radio', { name: /Pesagens/ }).click();
    confere((await page.locator('table.tab tbody tr').count()) === 4, 'pesagem feita offline continua lá depois');

    console.log('9. Cópia de segurança');
    await page.goto(URL + '#/mais');
    const [down] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Fazer cópia' }).click()]);
    const caminho = path.join(FOTOS, 'copia.json');
    await down.saveAs(caminho);
    const bk = JSON.parse(require('node:fs').readFileSync(caminho, 'utf8'));
    confere(bk.app === 'BoiForte' && bk.dados.lotes.length === 2, 'cópia baixada com os 2 lotes');
    await page.getByRole('button', { name: 'Apagar todos os dados' }).click();
    await page.getByText('Bem-vindo ao BoiForteApp').waitFor();
    await page.goto(URL + '#/mais');
    await page.locator('input[type=file]').setInputFiles(caminho);
    await page.getByText('Lotes ativos').waitFor();
    confere(true, 'cópia restaurada depois de apagar tudo');

    console.log('10. Formulação (Etapa 2)');
    // Núcleo e sal mineral não vêm prontos (pedido do Luiz, 20/12/2026: mudam de fabricante para fabricante): o app
    // zerado diz onde cadastrar e o produtor cadastra o núcleo que usa (aqui, o da planilha: R$ 3,00/kg).
    await page.goto(URL + '#/nutricao/formula/nova');
    await page.getByTestId('dicaNucleoFormula').waitFor();
    confere((await page.getByTestId('dicaNucleoFormula').innerText()).includes('não vêm prontos'), 'Nova fórmula diz onde cadastrar o núcleo, que não vem pronto');
    await page.goto(URL + '#/nutricao');
    await page.getByRole('radio', { name: /^Ingredientes/ }).click();
    const listaIng = await page.locator('table.tab').innerText();
    confere(listaIng.includes('Milho grão moído') && !/n[uú]cleo|sal mineral|preencha pelo/i.test(listaIng), 'app zerado não traz núcleo nem sal mineral pronto nos ingredientes');
    confere((await page.getByTestId('dicaIngredientes').innerText()).includes('Núcleo e sal mineral não vêm prontos'), 'Ingredientes explica que núcleo e sal mineral não vêm prontos');
    await page.getByRole('radio', { name: /^Fórmulas/ }).click();
    await page.getByTestId('dicaCadastrarNucleo').getByRole('link', { name: '+ Cadastrar meu núcleo' }).click();
    await page.locator('input[name=ingNome]').waitFor();
    confere(await page.locator('select[name=ingCategoria]').inputValue() === 'nucleo', '"+ Cadastrar meu núcleo" abre o cadastro já no tipo Núcleo');
    await page.locator('input[name=ingNome]').fill('Meu núcleo RIP');
    for (const [k, v] of [['ms', '95'], ['pb', '30'], ['ndt', '20'], ['ca', '8'], ['p', '2,5'], ['preco', '3']]) await page.locator(`input[name=ing_${k}]`).fill(v);
    await page.getByRole('button', { name: 'Salvar ingrediente' }).click();
    await page.waitForURL((u) => !u.hash.includes('ingrediente'));
    await page.getByTestId('dicaCadastrarNucleo').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    confere(await page.getByTestId('dicaCadastrarNucleo').count() === 0, 'com o núcleo cadastrado, a Nutrição para de pedir o cadastro');
    await page.goto(URL + '#/nutricao/formula/nova');
    await page.locator('input[name=formulaNome]').fill('RIP teste');
    const fase = (n) => page.getByTestId('faseFormula').getByRole('radio', { name: new RegExp('^' + n) }).click();
    await fase('RIP');
    confere(await page.locator('select[name=tipo] option[value=creep]').count() === 0, 'fase RIP não oferece creep no tipo');
    await page.locator('select[name=tipo]').selectOption('rip');
    const receita = [['Milho grão moído', '575'], ['Farelo de soja', '275'], ['Meu núcleo RIP', '150']];
    for (let i = 0; i < receita.length; i++) {
      if (i > 0) await page.getByRole('button', { name: '+ Ingrediente' }).click();
      await page.getByLabel(`Ingrediente ${i + 1}`, { exact: true }).selectOption({ label: receita[i][0] });
      await page.getByLabel(`Quantidade ${i + 1}`, { exact: true }).fill(receita[i][1]);
    }
    confere((await page.getByTestId('custoKg').innerText()).includes('1,874'), 'custo da RIP = R$ 1,874/kg (igual à planilha)');
    confere(await page.getByText('Fórmula dentro das faixas de referência.').isVisible(), 'RIP dentro das faixas');
    confere(await page.getByTestId('dicaNucleoFormula').count() === 0, 'com o núcleo cadastrado, a Nova fórmula não mostra mais a dica');
    confere((await page.getByTestId('nut-pb').innerText()).includes('Faixa: 16 a 24%'), 'faixa adequada da PB para RIP embaixo do resultado');
    const cu = await page.getByTestId('nut-cobre').innerText();
    confere(cu.includes('Faixa:') && cu.includes('Incompleto'), 'cobre aparece com faixa e avisa que o núcleo não informou');
    confere((await page.getByTestId('nut-fb').innerText()).includes('até 10%'), 'fibra bruta com faixa da RIP');
    await fase('TIP');
    confere(await page.locator('select[name=tipo]').inputValue() === 'tip', 'fase TIP troca o tipo para TIP');
    confere((await page.getByTestId('nut-pb').innerText()).includes('Faixa: 13 a 18%'), 'faixa muda quando a fase vira TIP');
    await fase('RIP');
    confere(await page.locator('select[name=tipo]').inputValue() === 'rip', 'volta para RIP');
    // O app sugere: menos soja e mais milho, ainda na faixa; dá para usar e desfazer.
    await page.getByTestId('verSugestoes').click();
    const sug = await page.getByTestId('sugAjuste').innerText();
    confere(sug.includes('Farelo de soja: 275 kg →') && sug.includes('por tonelada'), 'sugere mudar os percentuais com a economia por tonelada');
    confere(await page.getByTestId('sugTroca').count() >= 1, 'sugere troca por ingrediente mais barato');
    await page.getByTestId('sugAjuste').getByRole('button', { name: 'Usar esta sugestão' }).click();
    const custoSug = await page.getByTestId('custoKg').innerText();
    confere(!custoSug.includes('1,874') && await page.getByText('Fórmula dentro das faixas de referência.').isVisible(), 'sugestão aplicada: mais barata e dentro da faixa');
    await page.getByRole('button', { name: 'Desfazer' }).click();
    confere((await page.getByTestId('custoKg').innerText()).includes('1,874'), 'desfazer volta a fórmula original');
    const esc = await page.getByTestId('escalaFormula').innerText();
    confere(esc.includes('Adaptação 1') && esc.includes('No período'), 'escala de fornecimento com adaptação');
    await foto('10-formula');
    await baixarPdfSim(page, /^formula-rip-teste-\d{4}-\d{2}-\d{2}\.pdf$/, 'pdf-formula.pdf');
    await page.getByRole('button', { name: 'Salvar fórmula' }).click();
    await page.getByRole('link', { name: /RIP teste/ }).waitFor();
    confere((await page.getByRole('link', { name: /RIP teste/ }).innerText()).includes('RIP'), 'biblioteca mostra a fase da fórmula');
    {
      // PDF da fórmula direto da lista da Nutrição, sem abrir a fórmula
      const cartao = page.getByTestId('cartaoFormula').filter({ hasText: 'RIP teste' });
      const botaoLista = cartao.getByRole('button', { name: /Gerar PDF da fórmula RIP teste/ });
      await page.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
      await botaoLista.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      const [dL] = await Promise.all([page.waitForEvent('download'), botaoLista.click()]);
      const cL = path.join(FOTOS, 'pdf-formula-da-lista.pdf');
      await dL.saveAs(cL);
      confere(require('node:fs').readFileSync(cL).subarray(0, 5).toString() === '%PDF-' && /^formula-rip-teste-/.test(dL.suggestedFilename()), `Nutrição: PDF da fórmula pela lista (${dL.suggestedFilename()})`);
    }

    await page.goto(URL + '#/nutricao/formula/nova');
    await page.locator('input[name=formulaNome]').fill('Só milho');
    await page.getByTestId('faseFormula').getByRole('radio', { name: /^TIP/ }).click();
    await page.getByLabel('Ingrediente 1', { exact: true }).selectOption({ label: 'Milho grão moído' });
    await page.getByLabel('Quantidade 1', { exact: true }).fill('100');
    const txtF = await page.locator('main').innerText();
    confere(txtF.includes('cálculo urinário'), 'só milho avisa risco de cálculo urinário');
    confere(txtF.includes('PB (proteína) muito baixo'), 'só milho avisa proteína baixa');

    console.log('11. Dieta no lote, estoque e trato');
    await page.goto(URL + '#/lotes');
    await page.getByRole('link', { name: /Lote 5/ }).click();
    await page.getByRole('link', { name: 'Editar lote' }).click();
    await page.locator('select[name=formula]').selectOption({ label: 'RIP teste' });
    await page.getByRole('button', { name: 'Salvar lote' }).click();
    await page.getByRole('heading', { name: 'Lote 5' }).waitFor();
    confere((await page.locator('main').innerText()).includes('RIP teste'), 'dieta aparece no lote');

    await page.goto(URL + '#/estoque');
    await page.getByRole('button', { name: 'Compra de insumo' }).click();
    await page.locator('select[name=insumo]').selectOption({ label: 'Milho grão moído' });
    await page.locator('input[name=compraKg]').fill('1000');
    await page.locator('input[name=compraValor]').fill('1200');
    await page.getByRole('button', { name: 'Lançar compra' }).click();
    // Os cartões do milho e da RIP teste já aparecem antes (insumo e ração planejados para o lote), então esperar pelo
    // título não garante que a compra e a batida foram gravadas: espera o aviso de cada uma e o saldo novo, com folga
    // para o CI (máquina lenta). Ver o PR #57: o main falhou aqui uma vez por esperar só 5 s.
    await page.getByText('Compra lançada no estoque.').waitFor({ timeout: 20000 });
    await page.waitForFunction(() => /Milho grão moído[\s\S]*?1\.000 kg/.test(document.querySelector('main').innerText), null, { timeout: 20000 }).catch(() => {});
    await page.getByRole('button', { name: 'Bater com o que tenho' }).click();
    await page.locator('select[name=mistura]').selectOption({ label: 'RIP teste' });
    await page.locator('input[name=batidaKg]').fill('500');
    await page.getByRole('button', { name: 'Lançar batida' }).click();
    await page.getByText(/Batida lançada/).waitFor({ timeout: 20000 });
    await page.waitForFunction(() => /RIP teste[\s\S]*?500 kg/.test(document.querySelector('main').innerText) && /Milho grão moído[\s\S]*?713 kg/.test(document.querySelector('main').innerText), null, { timeout: 20000 }).catch(() => {});
    const est = await page.locator('main').innerText();
    if (!/RIP teste[\s\S]*?500 kg/.test(est)) console.log('    (tela do Estoque: ' + est.replace(/\s+/g, ' ').slice(0, 600) + ')');
    confere(/RIP teste[\s\S]*?500 kg/.test(est), 'mistura batida entrou no estoque (500 kg)');
    confere(/Milho grão moído[\s\S]*?713 kg/.test(est), 'milho baixou 287,5 kg na batida (sobrou 713 kg)');

    await page.goto(URL + '#/trato');
    await page.getByRole('heading', { name: 'Lote 5' }).waitFor();
    const kgTrato = await page.getByLabel('kg para Lote 5', { exact: true }).inputValue();
    confere(kgTrato === '102,5', `trato ajustado pelo peso: 366 kg × 0,7% × 40 cab = 102,5 kg (deu ${kgTrato})`);
    confere((await page.getByTestId('totalTrato').innerText()).includes('102,5 kg'), 'total de ração do lote em destaque (102,5 kg)');
    await page.getByText('Como o app chegou nesse número').click();
    const conta = await page.getByTestId('cartaoTrato').first().innerText();
    confere(conta.includes('Peso de cada animal: 366 kg') && conta.includes('0,7% do peso') && conta.includes('× 40 cabeças = 102,5 kg'), 'trato mostra a conta: peso × % consumo × cabeças');
    await foto('11a-trato-conta');
    await page.getByRole('checkbox', { name: 'Trato Lote 5' }).click();
    await page.getByText('Fornecido ao lote hoje').waitFor();
    confere((await page.getByTestId('totalTrato').first().innerText()).includes('102,5 kg'), 'checkbox do vaqueiro marca o trato (fornecido 102,5 kg em destaque)');
    await foto('11-trato');
    await page.goto(URL + '#/estoque');
    await page.getByRole('heading', { name: 'RIP teste' }).waitFor();
    confere(/RIP teste[\s\S]*?398 kg/.test(await page.locator('main').innerText()), 'mistura baixou depois do trato (398 kg)');
    await foto('12-estoque');
    await page.getByRole('button', { name: 'Entrada pela fórmula' }).click();
    await page.locator('select[name=entradaFormula]').selectOption({ label: 'RIP teste' });
    await page.locator('input[name=entradaKg]').fill('1000');
    await page.getByLabel('Preço de Milho grão moído', { exact: true }).fill('1,30');
    await page.getByLabel('Preço de Farelo de soja', { exact: true }).fill('2,50');
    await page.getByLabel('Preço de Meu núcleo RIP', { exact: true }).fill('4');
    // 575 × 1,30 + 275 × 2,50 + 150 × 4 = 2.035,00 → R$ 2,035/kg
    confere((await page.getByTestId('formEntradaFormula').innerText()).includes('2,035'), 'entrada pela fórmula mostra o custo da ração (R$ 2,035/kg)');
    await page.locator('input[name=maoDeObra]').fill('100');
    // + R$ 100 de mão de obra para bater = 2.135,00 → R$ 2,135/kg
    confere((await page.getByTestId('formEntradaFormula').innerText()).includes('2,135'), 'mão de obra para bater entra no preço do kg (R$ 2,135/kg)');
    await foto('12a-entrada-formula');
    await page.getByRole('button', { name: 'Confirmar entrada' }).click();
    await page.getByTestId('formEntradaFormula').waitFor({ state: 'detached' });
    await page.waitForFunction(() => /RIP teste[\s\S]*?1\.398 kg/.test(document.querySelector('main').innerText), null, { timeout: 5000 }).catch(() => {});
    const est2 = await page.locator('main').innerText();
    confere(/RIP teste[\s\S]*?1\.398 kg/.test(est2), 'ração feita pela fórmula entrou no estoque (398 + 1.000 kg)');
    confere(/Milho grão moído[\s\S]*?713 kg/.test(est2), 'insumo comprado na entrada entra e sai: milho continua com 713 kg');
    await foto('12b-estoque-depois');
    await page.goto(URL + '#/nutricao?aba=ingredientes');
    await page.getByRole('radio', { name: /Ingredientes/ }).click();
    confere(/Milho grão moído[\s\S]*?1,3/.test(await page.locator('main').innerText()), 'preço do milho atualizado para o que foi pago (R$ 1,30)');
    await page.goto(URL + '#/lotes');
    await page.getByRole('link', { name: /Lote 5/ }).click();
    await page.getByText('Gasto com trato').waitFor();
    const nutri = await page.locator('main').innerText();
    confere(/R\$\s192,/.test(nutri), 'custo do trato aparece no lote (R$ 192,…)');
    await foto('13-lote-nutricao');

    console.log('12. Dinheiro do lote: compra e venda (Etapa 3)');
    await page.getByRole('radio', { name: 'Dinheiro' }).click();
    await page.getByText('Falta lançar a compra do lote').waitFor();
    await page.getByRole('button', { name: 'Lançar compra' }).click();
    await page.locator('input[name=compraPreco]').fill('3000');
    await page.locator('input[name=compraFrete]').fill('1000');
    await page.getByRole('button', { name: 'Salvar compra' }).click();
    await page.getByText('Falta lançar a compra do lote').waitFor({ state: 'detached' });
    // 40 × 3.000 × 1,02 + 1.000 = 123.400
    confere(/Compra de animais[\s\S]*?R\$\s123\.400,00/.test(await page.locator('main').innerText()), 'compra do lote = R$ 123.400,00 (comissão e frete)');
    // Refazer compra: aviso de que troca a compra antiga e campos já preenchidos com ela
    await page.getByRole('button', { name: 'Refazer compra' }).click();
    await page.getByTestId('avisoRefazerCompra').waitFor();
    confere((await page.locator('input[name=compraPreco]').inputValue()) === '3000' && (await page.locator('input[name=compraFrete]').inputValue()) === '1000', 'Refazer compra já vem com os valores da compra atual');
    await page.getByText('Compra lançada.').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    await page.locator('.cartao', { has: page.getByTestId('avisoRefazerCompra') }).screenshot({ path: path.join(FOTOS, '14b-refazer-compra.png') });
    await page.getByRole('button', { name: 'Cancelar' }).click();
    // preço mínimo: 123.400 + trato + oportunidade, com a comissão de 2% por dentro, dividido por 40 cab
    const minCab = Number((await page.getByTestId('precoMinimoCabeca').innerText()).replace(/[^\d,]/g, '').replace(',', '.'));
    confere(minCab > 123400 / 0.98 / 40 && minCab < 123400 / 0.98 / 40 + 200, `preço mínimo por cabeça cobre a compra (${minCab})`);
    confere((await page.getByTestId('precoMinimoArroba').innerText()).includes('R$'), 'preço mínimo por @ aparece');
    await page.getByTestId('precoMinimo').screenshot({ path: path.join(FOTOS, '14a-preco-minimo.png') });
    await page.getByRole('button', { name: 'Venda ou morte' }).click();
    await page.locator('input[name=saidaCab]').fill('10');
    await page.locator('input[name=saidaPeso]').fill('366');
    await page.locator('input[name=saidaPreco]').fill('320');
    // 10 × 366 × 50% ÷ 15 × 320 = 39.040 − 2% = 38.259,20
    confere(/Líquido: R\$\s38\.259,20/.test(await page.locator('main').innerText()), 'prévia da venda líquida = R$ 38.259,20');
    confere(await page.getByTestId('vendaAcimaMinimo').isVisible(), 'venda a R$ 320/@ fica acima do preço mínimo');
    await page.locator('input[name=saidaPreco]').fill('150');
    await page.getByTestId('vendaAbaixoMinimo').waitFor();
    await page.getByTestId('vendaAbaixoMinimo').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(FOTOS, '14b-venda-abaixo-do-minimo.png') });
    await page.locator('input[name=saidaPreco]').fill('320');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await page.getByRole('heading', { name: 'Saídas' }).waitFor();
    const fin = await page.locator('main').innerText();
    confere(fin.includes('30 cab'), 'lote ficou com 30 cabeças depois da venda');
    confere(/Vendas \(líquido\)[\s\S]*?R\$\s38\.259,20/.test(fin), 'venda entra no DRE do lote');
    confere((await page.getByTestId('resultadoLote').innerText()).includes('R$'), 'resultado do lote calculado');
    await foto('14-lote-dinheiro');
    await page.getByRole('radio', { name: 'Resumo' }).click();
    confere((await page.getByTestId('resumoPrecoMinimo').innerText()).includes('/@'), 'Resumo do lote mostra o preço mínimo por @');
    await page.getByTestId('resumoPrecoMinimo').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(FOTOS, '14c-resumo-preco-minimo.png') });
    await page.getByRole('radio', { name: 'Dinheiro' }).click();

    console.log('13. Saúde do lote: carência');
    await page.getByRole('radio', { name: 'Saúde' }).click();
    await page.getByRole('button', { name: '+ Aplicação ou agendamento' }).click();
    await page.locator('select[name=sanTipo]').selectOption('vermifugo');
    await page.locator('input[name=sanProduto]').fill('Ivermectina 1%');
    await page.locator('input[name=sanCusto]').fill('240');
    await page.locator('input[name=sanCarencia]').fill('35');
    await page.locator('input[name=sanRepetir]').fill('90');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await page.getByText('Em carência até').waitFor();
    await page.getByRole('heading', { name: 'Agendado' }).waitFor({ timeout: 5000 }).catch(() => {});
    const sau = await page.locator('main').innerText();
    confere(/Agendado[\s\S]*Ivermectina 1%/.test(sau), 'próxima dose agendada (repete em 90 dias)');
    confere(/Histórico[\s\S]*Ivermectina 1%[\s\S]*35 d/.test(sau), 'aplicação no histórico com 35 dias de carência');
    await foto('15-lote-saude');

    console.log('14. Financeiro da fazenda');
    await page.goto(URL + '#/financeiro');
    await page.getByRole('radio', { name: 'Tudo' }).click();
    await page.getByTestId('resultadoPeriodo').waitFor();
    const fz = await page.locator('main').innerText();
    confere(/Venda de animais/.test(fz) && /Sanidade/.test(fz), 'DRE da fazenda mostra venda e sanidade');
    await page.getByRole('radio', { name: 'Custos fixos' }).click();
    await page.locator('input[name=fixoNome]').fill('Energia');
    await page.locator('input[name=fixoValor]').fill('300');
    await page.getByRole('button', { name: 'Salvar custo fixo' }).click();
    await page.getByText('Energia').first().waitFor();
    confere(true, 'custo fixo cadastrado');
    await foto('16-financeiro');

    console.log('14b. Funcionários com salário');
    await page.goto(URL + '#/mais');
    await page.getByTestId('menu-funcionarios').click();
    await page.getByRole('link', { name: '+ Cadastrar funcionário' }).click();
    await page.locator('input[name=funcNome]').fill('João');
    await page.getByRole('button', { name: 'Vaqueiro', exact: true }).click();
    await page.locator('input[name=funcSalario]').fill('2400');
    await page.getByRole('button', { name: /Somar 13º e férias/ }).click();
    confere(/Total: R\$\s2\.866,67 por mês/.test(await page.getByTestId('funcCusto').innerText()), 'salário + 13º e férias = R$ 2.866,67 por mês');
    await page.locator('input[name=funcAdmissao]').fill('2026-09-01');
    confere((await page.getByTestId('acessoApp').innerText()).includes('Nuvem e equipe'), 'sem nuvem, explica como chamar o funcionário para o app');
    await foto('16b-funcionario');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await page.getByTestId('cartaoFuncionario').waitFor();
    confere(/Folha deste mês: R\$\s2\.866,67/.test(await page.getByTestId('folhaTotal').innerText()), 'folha do mês na lista');
    await foto('16c-funcionarios');
    await page.getByRole('button', { name: 'Voltar' }).click();
    await page.getByRole('button', { name: 'Abrir o exemplo' }).waitFor();
    confere(true, 'botão voltar sai dos funcionários');
    await page.goto(URL + '#/financeiro');
    await page.getByRole('radio', { name: 'Tudo' }).click();
    await page.getByTestId('resultadoPeriodo').waitFor();
    confere((await page.locator('main').innerText()).includes('Salários dos funcionários'), 'salário entra no DRE da fazenda');

    console.log('15. Simulação');
    await page.goto(URL + '#/simular');
    await page.locator('input[name=simPeso]').fill('300');
    await page.locator('input[name=simAlvo]').fill('450');
    await page.locator('input[name=simGmd1]').fill('0,600');
    await page.locator('input[name=simGmd2]').fill('0,800');
    confere((await page.getByTestId('resultadoGmd').innerText()).includes('Antecipa a saída em 62 dias'), 'GMD 0,600 → 0,800 antecipa 62 dias');
    await baixarPdfSim(page, /^simulacao-mudar-gmd-\d{4}-\d{2}-\d{2}\.pdf$/, 'pdf-mudar-gmd.pdf');
    await page.locator('input[name=simGmd2]').fill('');
    confere(await page.getByTestId('gerarPdf').getByRole('button').isDisabled(), 'sem os números, o Gerar PDF fica apagado e explica');
    await page.locator('input[name=simGmd2]').fill('0,800');
    await page.getByRole('radio', { name: 'Segurar lote' }).click();
    await page.locator('input[name=segPeso]').fill('450');
    await page.locator('input[name=segGmd]').fill('0,8');
    await page.locator('input[name=segCusto]').fill('5');
    await page.locator('input[name=segArrobaTravada]').fill('340');
    // hoje: 15 @ × 320 = 4.800; em 30 dias: 474 kg = 15,8 @ × 340 = 5.372; − 150 = 422
    confere(/Ganha R\$\s422,00/.test(await page.getByTestId('resultadoSegurar').innerText()), 'segurar 30 dias com @ travada a R$ 340 = + R$ 422,00/cab');
    await baixarPdfSim(page, /^simulacao-segurar-lote-/, 'pdf-segurar-lote.pdf');
    await page.getByRole('radio', { name: 'Comprar gado' }).click();
    confere(/Prejuízo de R\$\s608,53/.test(await page.getByTestId('resultadoCompra').innerText()), 'simulador de compra igual à planilha (− R$ 608,53/cab)');
    // 200 kg a 50% = 6,67 @ × R$ 320 = R$ 2.133,33; pagou R$ 3.260 → ágio R$ 1.126,67 = 3,52 @ = 106 kg em 108 dias = 0,978 kg/dia
    const agio = await page.getByTestId('pagarAgio').innerText();
    confere(agio.includes('3,52 @ só para pagar o ágio') && agio.includes('0,978 kg/dia'), 'simulador de compra: 3,52 @ e GMD 0,978 só para pagar o ágio');
    confere(/não paga/.test(agio), 'simulador de compra: GMD 0,750 não paga a compra');
    await foto('17-simular');
    // sem internet o PDF sai do mesmo jeito: a conta e o arquivo são feitos no celular
    await ctx.setOffline(true);
    await baixarPdfSim(page, /^simulacao-comprar-gado-/, 'pdf-comprar-gado.pdf');
    await ctx.setOffline(false);
    await page.getByRole('radio', { name: /Comparar produtos/ }).click();
    await page.getByRole('radio', { name: /Dois rótulos/ }).click();
    await page.locator('input[name=cmpNome0]').fill('Prot A');
    await page.locator('input[name=cmpPreco0]').fill('2,4');
    await page.locator('input[name=cmpPb0]').fill('25');
    await page.locator('input[name=cmpNome1]').fill('Prot B');
    await page.locator('input[name=cmpPreco1]').fill('3,6');
    await page.locator('input[name=cmpPb1]').fill('40');
    confere((await page.getByTestId('melhorTipo').innerText()).includes('Prot B'), 'comparar: o proteinado com 40% de PB é o mais adequado');
    const mc = await page.getByTestId('melhorCusto').innerText();
    confere(mc.includes('Prot B') && /R\$\s9,00/.test(mc), 'comparar: melhor custo-benefício = R$ 9,00 por kg de proteína');
    // Custo da @ produzida: vazio usa o GMD de referência do proteinado (0,3 kg/dia). O A tem PB crítica e não concorre.
    // B: 300 g × R$ 3,60 = R$ 1,08/dia ÷ (0,3 × 50% ÷ 15) = R$ 108,00 por @
    const ma0 = await page.getByTestId('menorArroba').innerText();
    confere(ma0.includes('Prot B') && /R\$\s108,00/.test(ma0), 'comparar: custo da @ produzida com o GMD de referência (R$ 108,00)');
    await page.locator('input[name=cmpGmd1]').fill('0,5');
    const ma = await page.getByTestId('menorArroba').innerText();
    // B: 300 g × R$ 3,60 = R$ 1,08/dia ÷ (0,5 × 50% ÷ 15) = R$ 64,80 por @
    confere(ma.includes('Prot B') && /R\$\s64,80/.test(ma), 'comparar: menor custo da @ produzida = Prot B, R$ 64,80 com GMD 0,5');
    confere(/Custo da @ produzida/.test(await page.getByTestId('linhaCustoArroba').innerText()), 'comparar: a tabela mostra o custo da @ produzida de cada produto');
    await foto('17b-comparar');
    await baixarPdfSim(page, /^simulacao-comparar-produtos-/, 'pdf-comparar-produtos.pdf');
    // Comparar ingredientes cadastrados (compra): milho × DDG, com a cotação digitada na hora
    await page.getByRole('radio', { name: /Ingredientes/ }).click();
    await page.locator('label', { hasText: 'Milho grão moído' }).locator('input[type=checkbox]').check();
    await page.locator('label', { hasText: 'DDG de milho' }).locator('input[type=checkbox]').check();
    const precosIng = page.getByTestId('precosIngredientes');
    await precosIng.getByLabel('Preço de Milho grão moído', { exact: true }).fill('1,2');
    await precosIng.getByLabel('Preço de DDG de milho', { exact: true }).fill('1,6');
    // milho: 1,20 ÷ 8% = R$ 15,00 por kg de PB; DDG: 1,60 ÷ 30% = R$ 5,33. Energia: milho 1,20 ÷ 78% = R$ 1,54
    const pbIng = await page.getByTestId('barato_pb').innerText();
    confere(pbIng.includes('DDG de milho') && /R\$\s5,33/.test(pbIng), 'comparar ingredientes: DDG é a proteína mais barata (R$ 5,33 por kg de PB)');
    const ndtIng = await page.getByTestId('barato_ndt').innerText();
    confere(ndtIng.includes('Milho grão moído') && /R\$\s1,54/.test(ndtIng), 'comparar ingredientes: milho é a energia mais barata (R$ 1,54 por kg de NDT)');
    confere(/R\$\s1,18 o kg/.test(await page.getByTestId('cadaUm').innerText()), 'comparar ingredientes: DDG empata na energia a R$ 1,18/kg');
    await page.getByTestId('tabelaIngredientes').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await foto('17c-comparar-ingredientes');
    await baixarPdfSim(page, /^simulacao-comparar-ingredientes-/, 'pdf-comparar-ingredientes.pdf');

    console.log('16. Relatórios em PDF e Excel');
    await page.goto(URL + '#/relatorios');
    await page.getByRole('heading', { name: 'Desempenho dos lotes' }).waitFor();
    const fs = require('node:fs');
    const [dPdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()]);
    const cPdf = path.join(FOTOS, 'relatorio.pdf');
    await dPdf.saveAs(cPdf);
    confere(fs.readFileSync(cPdf).subarray(0, 5).toString() === '%PDF-', 'PDF gerado');
    const [dX] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel' }).click()]);
    const cX = path.join(FOTOS, 'relatorio.xlsx');
    await dX.saveAs(cX);
    confere(fs.readFileSync(cX).subarray(0, 2).toString() === 'PK', 'Excel gerado');
    const wa = await page.getByRole('link', { name: 'Mandar resumo no WhatsApp' }).getAttribute('href');
    confere(wa.startsWith('https://wa.me/?text=') && decodeURIComponent(wa).includes('Fazenda Boa Vista'), 'link do WhatsApp com o resumo');
    await foto('18-relatorios');

    console.log('17. Nuvem sem estar logado');
    await page.goto(URL + '#/nuvem');
    await page.getByText(/Nuvem ainda não ligada|Entrou como produtor@exemplo.com/).first().waitFor();
    confere(true, 'tela da nuvem: mostra a conta que entrou (ou explica que não está ligada)');
    await page.goto(URL + '#/nutricao/ingrediente/novo');
    await page.getByRole('button', { name: 'Salvar ingrediente' }).waitFor();
    await page.getByRole('button', { name: /Tirar foto da tabela nutricional/ }).click();
    await page.getByTestId('fotoPrecisaNuvem').waitFor();
    confere(true, 'foto da tabela nutricional explica que precisa da nuvem');
    await page.locator('select[name=ingCategoria]').selectOption('proteinado');
    await page.locator('input[name=ingNome]').fill('Proteinado Águas');
    await page.locator('input[name=ing_ms]').fill('92');
    await page.locator('input[name=ing_pb]').fill('40');
    await page.locator('input[name=ing_preco]').fill('3,2');
    await page.locator('input[name=ingConsumo]').fill('1 g por kg de PV');
    await page.locator('input[name=ing_consumoPct]').fill('0,1');
    await page.getByRole('button', { name: 'Salvar ingrediente' }).click();
    // Salvou: o formulário fecha. (O aviso "Produto salvo..." pode ser trocado na hora pelo aviso de sem internet
    // da tela da Nuvem, para onde o Voltar leva neste teste; o que vale é o produto aparecer na Nutrição.)
    await page.getByRole('button', { name: 'Salvar ingrediente' }).waitFor({ state: 'detached' });
    await page.goto(URL + '#/nutricao');
    await page.getByText('Proteinado Águas').first().waitFor();
    confere(true, 'proteinado pronto vira ingrediente e fórmula de uma vez');
    await foto('19-nuvem');

    console.log('17b. Anotações e tarefas (sem internet, com foto, módulo e piquete)');
    await page.goto(URL + '#/');
    await page.getByTestId('cartaoAnotacoes').click();
    await page.getByText('Nada para corrigir').waitFor();
    await ctx.setOffline(true);
    await page.getByRole('link', { name: '+ Anotar o que precisa corrigir' }).click();
    await page.locator('textarea[name=anotTexto]').fill('Cerca caída perto da porteira');
    await page.getByTestId('fotoCamera').setInputFiles(path.join(__dirname, '..', 'public', 'icon-512.png'));
    await page.locator('.foto-com-x img').first().waitFor();
    confere((await page.getByText('Fotos (1 de 4)').count()) === 1, 'foto tirada entra na anotação (diminuída no celular)');
    await page.locator('select[name=anotPiquete]').selectOption({ label: 'Piquete 3 (Retiro de cima)' });
    confere((await page.locator('select[name=anotModulo] option:checked').textContent()) === 'Retiro de cima', 'escolher o piquete já marca o módulo');
    await page.getByRole('radio', { name: /Cerca/ }).click();
    await page.getByRole('radio', { name: /Urgente/ }).click();
    await foto('20-anotacao-nova');
    await page.getByRole('button', { name: 'Salvar anotação' }).click();
    await page.getByTestId('anotacao').first().waitFor();
    const card = await page.getByTestId('anotacao').first().innerText();
    confere(card.includes('Cerca caída perto da porteira') && card.includes('urgente') && card.includes('Retiro de cima · Piquete 3'), 'anotação aparece na lista com lugar e urgência, mesmo sem internet');
    const mini = page.locator('.anotacao img').first();
    await mini.waitFor();
    let carregou = false; // (sem waitForFunction: a CSP do app bloqueia eval no CI)
    for (let i = 0; i < 50 && !(carregou = await mini.evaluate((im) => im.complete && im.naturalWidth > 0)); i++) await page.waitForTimeout(100);
    confere(carregou, 'miniatura da foto aparece na lista');
    const foto1 = await page.evaluate(() => new Promise((ok) => {
      const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte');
      r.onsuccess = () => {
        const g = r.result.transaction('fotosAnotacao').objectStore('fotosAnotacao').getAll();
        g.onsuccess = () => ok(g.result.map((f) => ({ estado: f.estado, kb: f.dados.byteLength / 1024, jpeg: new Uint8Array(f.dados)[0] === 0xff })));
      };
    }));
    confere(foto1.length === 1 && foto1[0].jpeg && foto1[0].kb < 1024 && foto1[0].estado === 'enviar', `foto guardada no celular como JPEG de ${Math.round(foto1[0]?.kb ?? 0)} KB, esperando para subir`);
    await foto('21-anotacoes');
    await page.goto(URL + '#/');
    await page.getByText('Tarefas a fazer: 1 (1 urgente)').waitFor();
    confere(true, 'início mostra as tarefas a fazer');
    await page.getByTestId('cartaoAnotacoes').click();
    await page.getByTestId('anotacao').first().locator('a').click();
    await page.getByRole('button', { name: 'Ver foto' }).first().click();
    await page.locator('.foto-cheia img').waitFor();
    confere(true, 'foto abre em tela cheia');
    await page.getByRole('button', { name: 'Fechar' }).click();
    await foto('22-anotacao-detalhe');
    const pdfAnot = await baixarPdfSim(page, /^anotacao-cerca-caida-perto-da-porteira-\d{4}-\d{2}-\d{2}\.pdf$/, 'pdf-anotacao.pdf', 'pdfAnotacao');
    const pdfAnotTxt = require('node:fs').readFileSync(pdfAnot).toString('latin1');
    confere((pdfAnotTxt.match(/\/DCTDecode/g) || []).length === 2 && pdfAnotTxt.includes('Cerca ca\xedda perto da porteira') && pdfAnotTxt.includes('Retiro de cima') && pdfAnotTxt.includes('URGENTE'),
      'PDF da anotação leva o texto, o lugar, a urgência e a foto (sem internet)');
    await page.getByRole('button', { name: '✓ Marcar como feita' }).click();
    await page.getByRole('button', { name: 'Voltar para "a fazer"' }).waitFor();
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await page.getByRole('radio', { name: 'Feitas (1)' }).waitFor();
    confere((await page.getByRole('radio', { name: 'A fazer (0)' }).count()) === 1, 'marcada como feita sai da lista de "a fazer"');
    await ctx.setOffline(false);

    console.log('18. Exemplo e tela escura');
    // Antes de abrir o exemplo: a Lixeira dos dados de verdade guardou a cópia de antes de "Apagar todos os dados" (parte 9).
    // Depois, no exemplo, a Lixeira é a do exemplo (banco separado).
    await page.getByRole('link', { name: 'Menu', exact: true }).click();
    await page.getByTestId('menu-lixeira').click();
    await page.getByTestId('item-lixeira').filter({ hasText: 'Apagar todos os dados' }).first().waitFor({ timeout: 8000 }).catch(() => {});
    confere(await page.getByTestId('item-lixeira').filter({ hasText: 'Apagar todos os dados' }).count() === 1, 'a Lixeira guardou a cópia de antes de "Apagar todos os dados"');
    await page.getByRole('link', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir o exemplo' }).click();
    await page.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
    confere(true, 'exemplo carregado');
    await foto('08-inicio-exemplo');
    await page.emulateMedia({ colorScheme: 'dark' });
    await foto('09-escuro');
    await page.emulateMedia({ colorScheme: 'light' });

    console.log('18-. Comparar Minhas fórmulas com o consumo que o produtor digita');
    await page.goto(URL + '#/simular');
    await page.getByRole('radio', { name: /Comparar produtos/ }).click();
    await page.getByRole('radio', { name: /Minhas fórmulas/ }).click();
    await page.locator('label', { hasText: 'RIP fêmeas (planilha)' }).locator('input[type=checkbox]').check();
    await page.locator('label', { hasText: 'Proteico energético machos' }).locator('input[type=checkbox]').check();
    const cons = page.getByTestId('consumoFormulas');
    // vazio: 300 kg × 0,7% = 2.100 g da RIP; 300 kg × 0,3% = 900 g do proteico energético
    confere((await cons.innerText()).includes('Vazio = 2.100 g'), 'Minhas fórmulas: consumo vazio mostra o da fórmula (2.100 g)');
    await cons.getByLabel('Consumo de Proteico energético machos', { exact: true }).fill('600');
    const linhaCons = await page.getByTestId('linhaConsumo').innerText();
    confere(linhaCons.includes('2.100 g/cab/dia') && linhaCons.includes('600 g/cab/dia ✍️'), 'Minhas fórmulas: o consumo digitado (600 g) entra na tabela');
    confere((await cons.innerText()).includes('= 0,2% do peso vivo'), 'Minhas fórmulas: 600 g em 300 kg = 0,2% do peso vivo');
    await cons.evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await foto('17d-comparar-consumo');
    const pdfCons = await baixarPdfSim(page, /^simulacao-comparar-produtos-/, 'pdf-comparar-consumo.pdf');
    confere(require('node:fs').statSync(pdfCons).size > 1000, 'PDF da comparação com o consumo digitado');
    await page.goto(URL);

    console.log('18a. WhatsApp do Dono');
    await page.getByRole('link', { name: 'Menu', exact: true }).click();
    await page.getByTestId('menu-whatsapp').click();
    await page.getByTestId('previaWhats').waitFor();
    const previaWhats = await page.getByTestId('previaWhats').innerText();
    confere(/Resumo do dia/.test(previaWhats) && /Rebanho:/.test(previaWhats) && /Avisos|Nenhum aviso/.test(previaWhats), 'resumo do dia montado com o exemplo');
    await page.locator('input[name=whatsDono]').fill('(62) 99999-8888');
    const hrefDono = await page.getByTestId('mandarDono').getAttribute('href');
    confere(/^https:\/\/wa\.me\/5562999998888\?text=/.test(hrefDono || '') && decodeURIComponent(hrefDono).includes('Resumo do dia'), 'botão abre o WhatsApp do dono com o resumo escrito');
    await foto('30-whatsapp-dia');
    const pdfResumo = await baixarPdfSim(page, /^resumo-do-dia-.*\d{4}-\d{2}-\d{2}\.pdf$/, 'pdf-resumo-do-dia.pdf', 'pdfResumo');
    const pdfResumoTxt = require('node:fs').readFileSync(pdfResumo).toString('latin1');
    confere(/Resumo do dia/.test(pdfResumoTxt) && /Rebanho/.test(pdfResumoTxt) && /Trato de hoje/.test(pdfResumoTxt), 'PDF do resumo do dia com rebanho e trato');
    await page.getByRole('radio', { name: 'Resumo da semana' }).click();
    await page.getByText(/Resumo da semana -/).waitFor();
    confere((await page.getByTestId('mandarContato').getAttribute('href')).includes(encodeURIComponent('Resumo da semana')), 'resumo da semana vai no link de escolher contato');
    await foto('31-whatsapp-semana');
    await baixarPdfSim(page, /^resumo-da-semana-/, 'pdf-resumo-da-semana.pdf', 'pdfResumo');
    await page.goto(URL);

    console.log('18b. Lote passa de recria (RIP) para TIP');
    await page.locator('a.cartao', { hasText: 'Macho — 1º lote' }).click();
    await page.getByRole('link', { name: 'Passar para TIP' }).click();
    await page.getByRole('radio', { name: 'TIP' }).waitFor();
    confere((await page.getByRole('radio', { name: 'TIP' }).getAttribute('aria-checked')) === 'true', 'a próxima fase sugerida é a TIP');
    confere((await page.locator('input[name=pesoAlvoNovo]').inputValue()) === '540', 'peso alvo sugerido para a TIP');
    await page.locator('input[name=pesoMudanca]').fill('242');
    await foto('21-mudar-fase');
    await page.getByRole('button', { name: 'Passar lote para TIP' }).click();
    await page.getByRole('heading', { name: 'Fases do lote' }).waitFor();
    const fasesTxt = await page.locator('table').filter({ hasText: 'Fase' }).first().innerText();
    confere(/RIP/.test(fasesTxt) && /TIP/.test(fasesTxt) && /242/.test(fasesTxt), 'histórico mostra a RIP e a TIP com o peso da troca');
    confere(/TIP \(terminação intensiva a pasto\)/.test(await page.locator('main p.mudo').first().innerText()), 'lote agora está na TIP');
    await foto('22-fases-do-lote');

    console.log('18c. Pasto: um lote por piquete, mudar de piquete com altura do capim');
    await page.goto(URL + '#/pasto');
    await page.getByTestId('moduloPasto').first().waitFor();
    const pastoTxt = await page.getByTestId('moduloPasto').filter({ hasText: 'Retiro 1' }).innerText();
    confere(/UA\/ha/.test(pastoTxt) && /Com gado/.test(pastoTxt) && /Piquete 3/.test(pastoTxt), 'Pasto mostra lotação em UA/ha e a situação dos piquetes');
    confere(/Próximo piquete: Piquete 3/.test(pastoTxt), 'sugere o piquete que descansou');
    confere(/Área: 50 ha · piquetes: 50 ha · todo dividido/.test(pastoTxt), 'Pasto mostra a área do módulo e quanto os piquetes usam');
    await foto('23-pasto');
    confere(/Rotação: Tire o lote Fêmea — 4º lote do Piquete 2 em 1 dia/.test(pastoTxt), 'Pasto sugere a rotação (quem sai e quando)');
    await page.getByTestId('moduloPasto').filter({ hasText: 'Retiro 1' }).getByTestId('mapaModulo').click();
    await page.getByTestId('fraseRotacao').waitFor();
    confere(/Nenhum piquete deste módulo tem contorno ainda/.test(await page.locator('main').innerText()), 'Pasto no mapa explica que falta o contorno dos piquetes');
    confere((await page.getByTestId('sugestaoPiquete').count()) === 3, 'Pasto no mapa lista o que fazer em cada piquete');
    await page.goto(URL + '#/pasto');
    await page.getByTestId('moduloPasto').first().waitFor();
    await page.getByTestId('moverGado').click();
    await page.locator('select[name=moverQuem]').selectOption({ label: 'Lote Macho — 1º lote' });
    const destinos = await page.locator('select[name=moverPara] option').allInnerTexts();
    confere(!destinos.some((t) => /Piquete 2/.test(t)) && destinos.some((t) => /Piquete 3/.test(t)), 'só oferece piquete vazio (o 2 tem as fêmeas)');
    await page.locator('input[name=alturaSaida]').fill('30');
    await page.locator('select[name=moverPara]').selectOption({ label: 'Retiro 1 › Piquete 3' });
    await page.locator('input[name=alturaEntrada]').fill('88');
    await page.getByText('Pasto rapado').waitFor();
    await foto('24-mudar-piquete');
    await page.getByTestId('salvarMover').click();
    await page.getByRole('heading', { name: 'Entradas e saídas' }).waitFor();
    const fichaTxt = await page.locator('main').innerText();
    confere(/Macho — 1º lote/.test(fichaTxt) && /com capim de 88 cm/.test(fichaTxt) && /pressão de pastejo/.test(fichaTxt), 'ficha do piquete com a entrada, a altura e a pressão de pastejo');
    await foto('25-ficha-piquete');
    await page.getByRole('link', { name: 'Início' }).click();

    console.log('18c. Cria: grupo de manejo, matriz, touros por lote, parto, pesagem e desmama em lote de RIP');
    await page.goto(URL + '#/cria');
    await page.getByRole('link', { name: '+ Grupo de manejo' }).click();
    await page.locator('input[name=grupoNome]').fill('Vacas do retiro');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('link', { name: '+ Animal neste grupo' }).click();
    await page.locator('input[name=criaBrinco]').fill('9001');
    await page.locator('input[name=criaRaca]').fill('Nelore');
    await page.locator('input[name=criaNascimento]').fill('2019-05-01');
    // Foto do animal: além de tirar na hora, dá para escolher uma já tirada, da galeria
    confere(await page.getByTestId('criaFotoGaleria').getAttribute('capture') === null, 'Cria: botão da galeria não força a câmera');
    await page.getByRole('button', { name: /Escolher da galeria/ }).click();
    await page.getByTestId('pedirGaleria').waitFor();
    await foto('40-cria-galeria-licenca');
    const [selCria] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Permitir' }).click()]);
    await selCria.setFiles(path.join(__dirname, '..', 'public', 'icon-512.png'));
    await page.getByRole('img', { name: 'Foto do animal' }).waitFor();
    confere(await page.getByRole('button', { name: /Apagar a foto/ }).isVisible(), 'Cria: foto escolhida da galeria aparece no cadastro');
    await foto('41-cria-foto-da-galeria');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('heading', { name: 'Crias e reprodução' }).waitFor();
    confere(await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const tx = r.result.transaction(['animais', 'fotosAnotacao']); const g = tx.objectStore('animais').getAll(); g.onsuccess = () => { const a = g.result.find((x) => x.brinco === '9001'); if (!a?.foto) return ok(false); const f = tx.objectStore('fotosAnotacao').get(a.foto); f.onsuccess = () => ok(!!f.result?.dados); }; }; })), 'Cria: foto da galeria salva junto com o animal');
    confere(/Permanência: 120 meses/.test(await page.locator('main').innerText()), 'matriz com período de permanência no lugar do peso alvo');
    await page.goto(URL + '#/cria/animal/novo?categoria=touro');
    await page.locator('select[name=criaGrupo]').selectOption({ label: 'Vacas do retiro' });
    await page.getByRole('radio', { name: 'Lote de touros' }).click();
    await page.locator('input[name=criaBrinco]').fill('Touros Nelore');
    await page.locator('input[name=criaQtd]').fill('3');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('3 touros').first().waitFor();
    confere(true, 'touros lançados por lote');
    // Vários animais de uma vez: 40 novilhas com brinco em sequência
    await page.goto(URL + '#/cria');
    await page.getByRole('link', { name: '+ Grupo de manejo' }).click();
    await page.locator('input[name=grupoNome]').fill('Novilhas da reposição');
    await page.locator('select[name=grupoTipo]').selectOption('novilhas');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('link', { name: '+ Vários animais de uma vez' }).waitFor();
    await foto('23b-cria-grupo-vazio');
    await page.getByRole('link', { name: '+ Vários animais de uma vez' }).click();
    await page.locator('input[name=variosQtd]').fill('40');
    confere(await page.locator('select[name=variosCategoria]').inputValue() === 'novilha', 'vários de uma vez já abre com o tipo do grupo');
    await page.locator('input[name=variosPrimeiro]').fill('7001');
    await page.getByText('7001 até 7040').waitFor();
    await page.locator('input[name=variosRaca]').fill('Nelore');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.toast').waitFor({ state: 'hidden' });
    await foto('23c-cria-varios');
    await page.getByRole('button', { name: 'Cadastrar 40 novilhas' }).click();
    await page.getByRole('heading', { name: 'Animais (40)' }).waitFor();
    confere(await page.getByRole('link', { name: /7040/ }).count() === 1, '40 novilhas cadastradas de uma vez, cada uma com a sua ficha');
    await foto('23d-cria-grupo-cheio');
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await page.getByRole('heading', { name: 'Animais (0)' }).waitFor();
    confere(true, 'Desfazer tira as 40 de uma vez');
    await page.goto(URL + '#/cria/evento/parto');
    await page.locator('select[name=evVaca]').selectOption({ label: '9001' });
    await page.locator('input[name=evBzBrinco]').fill('9001-1');
    await page.getByRole('radio', { name: 'Fêmea' }).click();
    await page.locator('input[name=evBzPeso]').fill('31');
    await foto('23-cria-parto');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('heading', { name: 'Até a desmama' }).waitFor();
    const fichaBz = await page.locator('main').innerText();
    confere(/Mãe: 9001/.test(fichaBz) && /Desmama prevista/.test(fichaBz), 'parto cria o bezerro com a mãe e a projeção da desmama');
    await foto('24-cria-bezerro');
    // bezerro de 7 meses para desmamar
    await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const st = r.result.transaction('animais', 'readwrite').objectStore('animais'); const g = st.getAll(); g.onsuccess = () => { const b = g.result.find((a) => a.brinco === '9001-1'); const d = new Date(Date.now() - 215 * 864e5).toISOString().slice(0, 10); st.put({ ...b, nascimento: d }).onsuccess = ok; }; }; }));
    await page.goto(URL + '#/cria');
    await page.reload(); // a mudança foi direto no IndexedDB: recarrega para o app ler
    await page.getByRole('radio', { name: 'Desmama' }).click();
    await page.getByRole('link', { name: 'Fazer desmama' }).click();
    await page.getByRole('button', { name: /Marcar os que têm 7 meses/ }).click();
    await page.getByLabel('Peso de desmama de 9001-1').fill('205');
    await foto('25-cria-desmama');
    await page.getByRole('button', { name: 'Fazer a desmama' }).click();
    await page.getByRole('link', { name: 'Nova pesagem' }).waitFor();
    const lote = await page.locator('main').innerText();
    confere(/RIP/.test(lote) && /1 cab/.test(lote), 'desmama vira lote de RIP com o bezerro');
    await page.goto(URL + '#/cria');
    await page.getByRole('radio', { name: 'IPM' }).click();
    await page.getByRole('heading', { name: 'Ranking das matrizes' }).waitFor();
    await foto('26-cria-ipm');
    await page.getByRole('radio', { name: 'Decisões' }).click();
    await foto('27-cria-decisoes');
    confere(/touro/i.test(await page.locator('main').innerText()), 'decisões falam dos touros');
    await page.goto(URL + '#/cria/simular');
    await baixarPdfSim(page, /^simulacao-cria-vender-ou-recriar-/, 'pdf-cria-vender-ou-recriar.pdf');
    await page.getByRole('radio', { name: 'Reter novilhas' }).click();
    await baixarPdfSim(page, /^simulacao-cria-reter-novilhas-/, 'pdf-cria-reter-novilhas.pdf');
    await page.getByRole('radio', { name: 'Rebanho 5 anos' }).click();
    await foto('28-cria-simulador');
    await baixarPdfSim(page, /^simulacao-cria-rebanho-5-anos-/, 'pdf-cria-rebanho.pdf');
    await page.goto(URL + '#/');

    console.log('18d. Apagou sem querer: Desfazer no aviso e Lixeira');
    {
      const LOTE = 'Fêmea — 4º lote';
      const abrirLote = async () => { await page.getByRole('link', { name: 'Início' }).click(); await page.locator('a.cartao', { hasText: LOTE }).click(); await page.getByRole('heading', { name: LOTE }).waitFor(); };
      await abrirLote();
      await page.getByRole('radio', { name: /Pesagens/ }).click();
      const pesagensAntes = await page.locator('table.tab tbody tr').count();
      await page.getByRole('radio', { name: /Resumo/ }).click();
      await page.getByRole('button', { name: 'Apagar', exact: true }).click();
      const toast = page.locator('.toast');
      await toast.getByText('Foi para a Lixeira').waitFor();
      confere(await toast.getByRole('button', { name: 'Desfazer' }).isVisible(), 'apagar o lote mostra o aviso com o botão Desfazer');
      await foto('26-desfazer');
      await toast.getByRole('button', { name: 'Desfazer' }).click();
      await page.getByText('Pronto, voltou.').waitFor();
      await abrirLote();
      await page.getByRole('radio', { name: /Pesagens/ }).click();
      confere((await page.locator('table.tab tbody tr').count()) === pesagensAntes && pesagensAntes > 0, `Desfazer trouxe o lote de volta com as ${pesagensAntes} pesagens`);
      await page.getByRole('radio', { name: /Resumo/ }).click();
      await page.getByRole('button', { name: 'Apagar', exact: true }).click();
      await toast.getByText('Foi para a Lixeira').waitFor();
      await page.getByRole('link', { name: 'Menu', exact: true }).click();
      await page.getByTestId('menu-lixeira').click();
      const item = page.getByTestId('item-lixeira').filter({ hasText: `Lote ${LOTE}` });
      await item.waitFor();
      confere(/Junto: .*pesage/.test(await item.innerText()), 'a Lixeira mostra o lote e o que foi junto (pesagens...)');
      confere(await page.getByTestId('item-lixeira').filter({ hasText: 'Apagar todos os dados' }).count() === 0, 'no exemplo, a Lixeira é só do exemplo (a cópia dos dados de verdade não aparece)');
      await foto('27-lixeira');
      await item.getByRole('button', { name: /Restaurar/ }).click();
      await page.getByText(`Pronto, voltou: Lote ${LOTE}.`).waitFor();
      // o aviso aparece logo que volta; a lista se atualiza um instante depois
      await page.getByTestId('item-lixeira').filter({ hasText: `Lote ${LOTE}` }).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      confere(!(await page.getByTestId('item-lixeira').filter({ hasText: `Lote ${LOTE}` }).count()), 'restaurado sai da Lixeira');
      await abrirLote();
      await page.getByRole('radio', { name: /Pesagens/ }).click();
      confere((await page.locator('table.tab tbody tr').count()) === pesagensAntes, 'pela Lixeira o lote voltou inteiro');

      // Piquete apagado cuja área foi usada por outro: não volta e o motivo fica embaixo do item.
      await page.goto(URL + '#/fazenda');
      const retiro = page.getByTestId('blocoModulo').filter({ hasText: 'Retiro 1' });
      const vazio = retiro.locator('a.linha-lote', { hasText: 'vazio' }).first();
      const piqApagado = (await vazio.locator('span').first().innerText()).split(' · ')[0].trim();
      await vazio.click();
      await page.getByRole('button', { name: 'Editar piquete' }).click();
      await page.getByRole('button', { name: 'Apagar piquete' }).click();
      await toast.getByText('Foi para a Lixeira').waitFor();
      await toast.locator('span').click({ timeout: 1000 }).catch(() => {}); // fecha o aviso (some sozinho em 10 s)
      await page.goto(URL + '#/fazenda');
      const sobra = /sobram ([\d.,]+) ha/.exec(await retiro.getByTestId('areaModulo').innerText())?.[1] ?? '';
      await retiro.getByRole('button', { name: '+ Piquete' }).click();
      await retiro.getByLabel('Nome do piquete', { exact: true }).fill('Piquete novo');
      await retiro.locator('input[name=piqueteArea]').fill(sobra);
      await retiro.getByRole('button', { name: 'Salvar piquete' }).click();
      await retiro.getByRole('link', { name: /Piquete novo/ }).waitFor();
      await page.getByRole('link', { name: 'Menu', exact: true }).click();
      await page.getByTestId('menu-lixeira').click();
      const itemPiq = page.getByTestId('item-lixeira').filter({ hasText: piqApagado });
      await itemPiq.getByRole('button', { name: /Restaurar/ }).click();
      await itemPiq.getByTestId('nao-voltou').waitFor();
      const motivoPiq = await itemPiq.getByTestId('nao-voltou').innerText();
      confere(motivoPiq.includes(`Não dá para voltar "${piqApagado}": ele tem ${sobra} ha, mas o módulo Retiro 1 tem 50 ha e os outros piquetes já usam 50 ha.`),
        'piquete que não cabe mais na área do módulo não volta, e o motivo fica embaixo do item');
      confere((await itemPiq.count()) === 1, 'o piquete continua na Lixeira');
      await foto('28-lixeira-area-do-modulo');
      await page.getByRole('link', { name: 'Início' }).click();
    }

    if (nuvemNoBuild) {
      console.log('19. Perfil, sair e outra conta no mesmo celular');
      await page.getByRole('button', { name: /^Perfil de / }).click();
      await page.getByRole('dialog', { name: 'Seu perfil' }).getByText('produtor@exemplo.com').waitFor();
      confere(true, 'perfil no canto de cima mostra a conta');
      await foto('20-perfil');
      await page.getByRole('button', { name: 'Sair da conta' }).click();
      await page.getByTestId('entrarSenha').waitFor();
      confere(true, 'depois de sair, volta para a tela de entrada');
      await page.context().setOffline(true);
      await entrarComo('11111111-1111-4111-8111-111111111111', 'produtor@exemplo.com');
      await page.reload().catch(() => {});
      await page.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      confere(true, 'sem internet, quem já entrou abre o app direto com os dados');
      await page.context().setOffline(false);
      await entrarComo('22222222-2222-4222-8222-222222222222', 'outra@exemplo.com');
      await page.reload();
      await page.getByTestId('outraConta').waitFor();
      confere(!(await page.getByText('Fêmea — 4º lote', { exact: true }).count()), 'outra conta no mesmo celular não vê os dados de quem usava antes');
      await foto('21-outra-conta');
      await page.getByRole('button', { name: /Voltar e entrar com/ }).click();
      await page.getByTestId('entrarSenha').waitFor();
      confere(true, 'pode voltar sem apagar nada');
    }

    console.log('20. Voltar em todas as telas e microfone em todos os campos');
    {
      const ctx2 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctx2.route(/supabase\.co/, (r) => r.abort());
      // Reconhecimento de voz de mentira: devolve o que estiver em window.__fala.
      await ctx2.addInitScript(() => {
        class Falso {
          start() { setTimeout(() => { const t = window.__fala || ''; this.onresult && this.onresult({ results: [[{ transcript: t }]] }); this.onend && this.onend(); }, 30); }
          stop() { this.onend && this.onend(); }
        }
        window.SpeechRecognition = Falso; window.webkitSpeechRecognition = Falso;
      });
      const p2 = await ctx2.newPage();
      p2.on('pageerror', (e) => erros.push(e.message));
      p2.on('dialog', (d) => d.accept());
      await p2.goto(URL);
      if (nuvemNoBuild) { await p2.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('11111111-1111-4111-8111-111111111111', 'produtor@exemplo.com')); await p2.reload(); }
      await p2.getByRole('link', { name: 'Menu', exact: true }).click();
      await p2.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p2.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      const loteId = await p2.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('lotes').objectStore('lotes').getAll(); t.onsuccess = () => ok(t.result[0].id); }; }));
      const formulaId = await p2.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('formulas').objectStore('formulas').getAll(); t.onsuccess = () => ok(t.result[0]?.id ?? 'nova'); }; }));
      const propId = await p2.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('propriedades').objectStore('propriedades').getAll(); t.onsuccess = () => ok(t.result[0].id); }; }));
      const animalId = await p2.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('animais').objectStore('animais').getAll(); t.onsuccess = () => ok(t.result[0].id); }; }));
      const telas = ['/lotes', '/lotes/novo', `/lotes/${loteId}`, `/lotes/${loteId}/editar`, `/lotes/${loteId}/relatorio`, '/pesar', `/pesar/${loteId}`, '/fazenda', '/mais', '/nutricao',
        `/nutricao/formula/${formulaId}`, '/nutricao/formula/nova', '/nutricao/ingrediente/novo', '/estoque', '/trato', '/financeiro', '/sanidade', '/simular', '/relatorios', '/nuvem', '/funcionarios', '/funcionarios/novo', '/anotacoes', '/anotacoes/nova', '/pasto', '/pasto/mover', '/pasto/mapa',
        '/cria', '/cria/grupo/novo', '/cria/animal/novo', '/cria/evento/cobertura', '/cria/evento/diagnostico', '/cria/evento/parto', '/cria/pesar', '/cria/desmama', '/cria/simular',
        `/fazenda/${propId}/documentos`, '/rastreabilidade', '/rastreabilidade/gta/nova', '/lixeira', '/trazer', '/consultor', '/whatsapp', '/passaporte', `/passaporte/${animalId}`,
        `/lotes/${loteId}/entrada`, '/suporte', '/suporte?de=%2Fpesar', '/suporte?video=pesar&passo=todo'];
      const semVoltar = [], semMic = [];
      // telas abertas pelo Menu já na parte certa (escolher o lote, formulário aberto, aba no endereço)
      telas.push('/lotes?escolher=saude', '/lotes?escolher=entrada', '/lotes?escolher=venda', `/lotes/${loteId}?aba=dinheiro&acao=venda`, `/lotes/${loteId}?aba=saude`, '/financeiro?aba=lancamentos&acao=novo', '/simular?aba=comparar');
      for (const t of telas) {
        await p2.goto(URL + '#' + t);
        await p2.locator('header.topo h1').waitFor();
        await p2.waitForTimeout(250);
        if (!(await p2.getByRole('button', { name: 'Voltar', exact: true }).count())) semVoltar.push(t);
        const faltam = await p2.evaluate(() => [...document.querySelectorAll('main input, main select, main textarea')]
          .filter((e) => !['checkbox', 'file', 'hidden', 'radio'].includes(e.type) && e.offsetParent !== null && !e.closest('.lista-pesos'))
          .filter((e) => !e.closest('.com-mic')?.querySelector(':scope > .mic'))
          .map((e) => e.name || e.getAttribute('aria-label') || e.id));
        if (faltam.length) semMic.push(`${t}: ${faltam.join(', ')}`);
      }
      confere(semVoltar.length === 0, 'botão Voltar em todas as telas' + (semVoltar.length ? ' (falta em ' + semVoltar.join(', ') + ')' : ''));
      confere(semMic.length === 0, 'microfone em todos os campos de escrever' + (semMic.length ? ' (falta em ' + semMic.join(' | ') + ')' : ''));
      await p2.goto(URL + '#/simular');
      await p2.getByRole('radio', { name: /Comparar produtos/ }).click();
      await p2.getByRole('radio', { name: /Dois rótulos/ }).click();
      const semMicCmp = await p2.evaluate(() => [...document.querySelectorAll('main input, main select, main textarea')]
        .filter((e) => !['checkbox', 'file', 'hidden', 'radio'].includes(e.type) && e.offsetParent !== null)
        .filter((e) => !e.closest('.com-mic')?.querySelector(':scope > .mic'))
        .map((e) => e.name || e.getAttribute('aria-label') || e.id));
      confere(semMicCmp.length === 0, 'Simulação › Comparar produtos: microfone em todos os campos' + (semMicCmp.length ? ' (falta em ' + semMicCmp.join(', ') + ')' : ''));
      await p2.getByRole('radio', { name: /Ingredientes/ }).click();
      await p2.locator('input[name=cmpIngrediente]').first().check();
      await p2.getByTestId('precosIngredientes').waitFor();
      const semMicIng = await p2.evaluate(() => [...document.querySelectorAll('main input, main select, main textarea')]
        .filter((e) => !['checkbox', 'file', 'hidden', 'radio'].includes(e.type) && e.offsetParent !== null)
        .filter((e) => !e.closest('.com-mic')?.querySelector(':scope > .mic'))
        .map((e) => e.name || e.getAttribute('aria-label') || e.id));
      confere(semMicIng.length === 0, 'Comparar ingredientes: microfone em todos os campos' + (semMicIng.length ? ' (falta em ' + semMicIng.join(', ') + ')' : ''));
      await p2.goto(URL);
      confere(!(await p2.getByRole('button', { name: 'Voltar', exact: true }).count()), 'Início não tem Voltar');
      await p2.goto(URL + '#/fazenda');
      await p2.getByRole('button', { name: 'Voltar', exact: true }).click();
      await p2.getByRole('heading', { name: 'Ajustes' }).waitFor();
      confere(true, 'aberto direto na Fazenda, o Voltar leva ao Menu');
      await p2.getByRole('link', { name: 'Menu', exact: true }).click();
      await p2.getByTestId('menu-fazenda').click();
      await p2.getByRole('button', { name: '+ Outra fazenda' }).click();
      await p2.getByRole('button', { name: 'Cancelar' }).click();
      confere(await p2.getByRole('button', { name: '+ Outra fazenda' }).isVisible(), 'cadastro de outra fazenda tem Cancelar');
      await p2.getByRole('button', { name: 'Voltar', exact: true }).click();
      await p2.getByRole('heading', { name: 'Ajustes' }).waitFor();
      confere(true, 'Voltar da Fazenda volta para o Menu');

      // Microfone: explicação nas 3 primeiras vezes
      await p2.goto(URL + `#/pesar/${loteId}`);
      await p2.evaluate(() => { window.__fala = 'ontem'; });
      await p2.getByRole('button', { name: 'Falar data da pesagem' }).click();
      await p2.getByTestId('dicaMic').waitFor();
      confere((await p2.getByTestId('dicaMic').innerText()).includes('1 de 3'), 'primeiro toque no microfone mostra a explicação (1 de 3)');
      await foto('22-dica-microfone');
      await p2.getByRole('button', { name: 'Entendi, falar agora' }).click();
      const ontem = await p2.evaluate(() => { const d = new Date(Date.now() - 86400000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); });
      // Espera no Node (waitForFunction pode cair em eval e a CSP do app bloqueia).
      const esperarValor = async (sel, v) => {
        for (const fim = Date.now() + 5000; Date.now() < fim; await p2.waitForTimeout(50)) if ((await p2.locator(sel).inputValue()) === v) return;
        throw new Error(`${sel} não ficou "${v}"`);
      };
      await esperarValor('input[name=pesagemData]', ontem);
      confere(true, 'falar "ontem" preenche a data');
      await p2.evaluate(() => { window.__fala = 'trezentos e vinte vírgula cinco'; });
      const mic = p2.locator('.com-mic').filter({ has: p2.locator('input[name=pesoMedio]') }).locator('.mic');
      if (await mic.count()) {
        await mic.click();
        await p2.getByTestId('dicaMic').waitFor();
        confere((await p2.getByTestId('dicaMic').innerText()).includes('2 de 3'), 'segundo toque: explicação 2 de 3');
        await p2.getByRole('button', { name: 'Entendi, falar agora' }).click();
        await esperarValor('input[name=pesoMedio]', '320,5');
        confere(true, 'falar número preenche o peso');
        await mic.click(); await p2.getByRole('button', { name: 'Entendi, falar agora' }).click();
        await p2.waitForTimeout(200);
        await mic.click(); await p2.waitForTimeout(200);
        confere(!(await p2.getByTestId('dicaMic').count()), 'do quarto uso em diante a explicação não aparece');
        await p2.evaluate(() => { window.__fala = 'quinze arrobas'; });
        await mic.click();
        await esperarValor('input[name=pesoMedio]', '450');
        confere(true, 'falar "quinze arrobas" vira 450 kg');
        await p2.evaluate(() => { window.__fala = 'umas arrobas'; });
        await mic.click(); await p2.waitForTimeout(300);
        confere((await p2.locator('body').innerText()).includes('Este peso é em kg, não em arroba'), 'arroba sem número avisa que o peso é em kg');
        await p2.locator('input[name=pesoMedio]').fill('18');
        await p2.getByTestId('pareceArroba').waitFor();
        await p2.getByTestId('pareceArroba').scrollIntoViewIfNeeded();
        await p2.screenshot({ path: path.join(FOTOS, '23-parece-arroba.png') });
        await p2.getByRole('button', { name: /Era arroba: usar 540 kg/ }).click();
        await esperarValor('input[name=pesoMedio]', '540');
        confere(!(await p2.getByTestId('pareceArroba').count()), '18 digitado: aviso de arroba converte para 540 kg');
      }
      await p2.evaluate(() => { window.__fala = 'fêmea'; });
      await p2.getByRole('button', { name: 'Falar lote' }).click();
      await p2.waitForTimeout(300);
      const loteSel = await p2.locator('select[name=lote]').evaluate((s) => s.options[s.selectedIndex].text);
      confere(/fêmea/i.test(loteSel), `falar o nome escolhe na lista (${loteSel})`);

      console.log('20b. Achar as funções: Menu com busca, atalhos do Início, escolher o lote e avisos que levam onde resolver');
      const esperar = async (fn, ms = 5000) => { for (const fim = Date.now() + ms; Date.now() < fim; await p2.waitForTimeout(50)) if (await fn()) return true; return false; };
      const primeiroDoMenu = () => p2.locator('.menu-item').first().getAttribute('data-testid');
      await p2.goto(URL);
      await p2.getByTestId('atalho-pesar').waitFor();
      const atalhos = await p2.locator('[data-testid^="atalho-"]').allInnerTexts();
      confere(atalhos.length === 6 && /Pesar gado/.test(atalhos[0]) && atalhos.some((t) => /Vacina ou remédio/.test(t)) && atalhos.some((t) => /Venda ou morte/.test(t)),
        `Início com 6 atalhos grandes (${atalhos.map((t) => t.replace(/\s+/g, ' ').trim()).join(', ')})`);
      await foto('26-inicio-atalhos');
      await p2.getByTestId('atalho-vacina').click();
      await p2.getByTestId('escolherLote').waitFor();
      await p2.screenshot({ path: path.join(FOTOS, '27-escolher-lote.png') });
      await p2.locator('a.cartao', { hasText: 'Fêmea — 4º lote' }).click();
      await p2.getByRole('button', { name: '+ Aplicação ou agendamento' }).waitFor();
      confere(/aba=saude/.test(p2.url()) && (await p2.getByRole('radio', { name: 'Saúde' }).getAttribute('aria-checked')) === 'true', 'atalho Vacina: escolhe o lote e já abre a aba Saúde dele');
      await p2.goto(URL);
      await p2.getByTestId('atalho-venda').click();
      await p2.locator('a.cartao', { hasText: 'Fêmea — 4º lote' }).click();
      await p2.locator('input[name=saidaCab]').waitFor();
      confere(true, 'atalho Venda ou morte: escolhe o lote e já abre o formulário de saída');
      confere(await p2.getByTestId('acaoVacina').isVisible() && await p2.getByTestId('acaoMover').isVisible(), 'tela do lote tem os botões de vacina e de mudar de piquete no alto');

      await p2.getByRole('link', { name: 'Menu', exact: true }).click();
      await p2.locator('input[name=buscaMenu]').waitFor();
      confere(await p2.getByRole('heading', { name: 'Dia a dia' }).isVisible() && await p2.getByRole('heading', { name: 'Dinheiro', exact: true }).isVisible(), 'Menu separa as funções por assunto');
      await p2.screenshot({ path: path.join(FOTOS, '28-menu.png') });
      await p2.locator('input[name=buscaMenu]').fill('salário');
      confere(await esperar(async () => (await primeiroDoMenu()) === 'menu-funcionarios'), 'busca do Menu: "salário" acha Funcionários e salários');
      await p2.locator('input[name=buscaMenu]').fill('');
      await p2.evaluate(() => { window.__fala = 'vender boi'; });
      await p2.getByRole('button', { name: 'Falar o que você quer fazer' }).click();
      confere(await esperar(async () => (await primeiroDoMenu()) === 'menu-venda'), 'busca falando: "vender boi" acha Vender ou lançar morte');
      await p2.screenshot({ path: path.join(FOTOS, '29-menu-busca-voz.png') });
      await p2.locator('input[name=buscaMenu]').fill('xyzw');
      await p2.getByTestId('menuNadaAchado').waitFor();
      confere(await p2.getByRole('heading', { name: 'Dia a dia' }).isVisible(), 'busca sem resultado explica e continua mostrando o Menu');
      await p2.locator('input[name=buscaMenu]').fill('');
      await p2.getByTestId('menu-mercado').click();
      confere(await esperar(async () => (await p2.locator('#aj-mercado.destaque').count()) > 0), 'Preço da arroba no Menu rola até o ajuste e destaca');
      await p2.goto(URL + '#/mais?ver=juros');
      confere(await esperar(async () => (await p2.locator('#aj-juros.destaque').count()) > 0), 'link de outra tela (/mais?ver=juros) abre o Menu no ajuste certo');

      await p2.goto(URL);
      const aviso = p2.getByTestId('avisoComLink').first();
      await aviso.waitFor();
      const destino = (await aviso.getAttribute('href')).replace(/^.*#/, '');
      await aviso.click();
      confere(await esperar(async () => p2.url().endsWith('#' + destino)), `aviso do Início leva para onde se resolve (${destino})`);
      confere(await esperar(async () => (await p2.evaluate(() => window.scrollY)) === 0), 'a tela aberta pelo aviso começa do alto (não herda a rolagem do Início)');

      await p2.goto(URL + '#/sanidade');
      await p2.getByTestId('sanLancar').click();
      await p2.getByTestId('escolherLote').waitFor();
      confere(true, 'Sanidade tem o botão Lançar vacina ou remédio');
      await p2.goto(URL + '#/financeiro');
      await p2.getByTestId('finLancar').click();
      await p2.locator('input[name=lancValor]').waitFor();
      confere(/aba=lancamentos/.test(p2.url()), 'Dinheiro: "+ Lançar despesa ou receita" abre o formulário direto');
      await p2.goto(URL + '#/nutricao');
      await p2.getByTestId('nutComparar').click();
      await p2.getByRole('radio', { name: /Comparar produtos/ }).waitFor();
      confere((await p2.getByRole('radio', { name: /Comparar produtos/ }).getAttribute('aria-checked')) === 'true', 'Nutrição leva direto para Comparar produtos');
      await p2.goto(URL + '#/pasto');
      confere(await p2.getByTestId('cadastrarPiquete').waitFor({ timeout: 5000 }).then(() => true, () => false), 'Pasto tem o botão para cadastrar módulo ou piquete');
      await p2.goto(URL + '#/fazenda');
      await p2.getByTestId('editarFazenda').first().click();
      await p2.locator('input[name=fazendaMunicipio]').fill('Campo Grande');
      await p2.locator('input[name=fazendaUf]').fill('MS');
      await p2.getByRole('button', { name: 'Salvar fazenda' }).click();
      await p2.getByText('Campo Grande / MS').first().waitFor();
      confere(!(await p2.getByTestId('editarFazendaForm').count()), 'Fazenda: o botão Editar muda o município e o estado');
      // Vaqueiro: celular ligado à fazenda com esse papel (o servidor fica fora do ar no teste)
      await p2.evaluate(() => new Promise((ok, erro) => {
        const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte');
        r.onsuccess = () => {
          const t = r.result.transaction('sincEstado', 'readwrite');
          t.objectStore('sincEstado').put({ chave: 'fazenda', valor: { id: '00000000-0000-4000-8000-000000000001', nome: 'Fazenda Exemplo', papel: 'vaqueiro' } });
          t.oncomplete = () => ok(); t.onerror = () => erro(t.error);
        };
      }));
      await p2.goto(URL);
      await p2.reload();
      await p2.getByTestId('atalho-pesar').waitFor();
      const atalhosVaq = await p2.locator('[data-testid^="atalho-"]').evaluateAll((l) => l.map((e) => e.dataset.testid.replace('atalho-', '')));
      confere(atalhosVaq.join(',') === 'pesar,vacina,mover,anotar,trato,pasto', `vaqueiro: atalhos sem venda nem lote novo (${atalhosVaq.join(', ')})`);
      await p2.getByRole('link', { name: 'Menu', exact: true }).click();
      await p2.locator('input[name=buscaMenu]').waitFor();
      confere(!(await p2.getByTestId('menu-financeiro').count()) && !(await p2.getByTestId('menu-venda').count()) && !(await p2.getByRole('heading', { name: 'Dinheiro', exact: true }).count()),
        'vaqueiro: o Menu não mostra dinheiro nem venda');
      await ctx2.close();
    }

    console.log('21. Rastreabilidade: GPS da sede, contorno do CAR, arquivo da UE e GTA');
    {
      const ctx3 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', geolocation: { latitude: -20.4455, longitude: -54.6152, accuracy: 6 }, permissions: ['geolocation'] });
      await ctx3.route(/supabase\.co/, (r) => r.abort());
      const p3 = await ctx3.newPage();
      p3.on('pageerror', (e) => erros.push(e.message));
      p3.on('dialog', (d) => d.accept());
      await p3.goto(URL);
      if (nuvemNoBuild) { await p3.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('22222222-2222-4222-8222-222222222222', 'rastro@exemplo.com')); await p3.reload(); }
      await p3.getByRole('link', { name: 'Menu', exact: true }).click();
      await p3.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p3.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      await p3.goto(URL + '#/rastreabilidade');
      await p3.getByTestId('notaRastro').waitFor();
      const notaAntes = Number((await p3.getByTestId('notaRastro').innerText()).match(/(\d+) de 100/)[1]);
      confere((await p3.getByTestId('rastro-sede').getAttribute('data-nivel')) === 'ruim', `sem localização a nota é baixa (${notaAntes})`);
      await p3.getByTestId('rastro-sede').click();
      await p3.getByRole('button', { name: /Estou na sede/ }).click();
      await p3.getByTestId('sede').waitFor();
      confere(/20,445500° S, 54,615200° O/.test(await p3.getByTestId('sede').innerText()), 'GPS marca a sede');
      const kml = '<kml><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>-54.62,-20.45,0 -54.6104,-20.45,0 -54.6104,-20.441,0 -54.62,-20.441,0 -54.62,-20.45,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>';
      await p3.getByTestId('arquivoContorno').setInputFiles({ name: 'car.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(kml) });
      await p3.getByTestId('contorno').waitFor();
      confere(/(99|100|101),\d ha · 4 pontos/.test(await p3.getByTestId('contorno').innerText()), 'contorno do CAR (KML) com área calculada');
      await p3.locator('input[name=car]').fill('MS-5002704-0123456789ABCDEF0123456789ABCDEF');
      await p3.locator('select[name=carSituacao]').selectOption('ativo');
      await p3.locator('input[name=cib]').fill('12345678');
      await p3.locator('input[name=itrAno]').fill(String(new Date().getMonth() >= 9 ? new Date().getFullYear() : new Date().getFullYear() - 1));
      await p3.getByTestId('semDesmate').check();
      await p3.getByRole('button', { name: 'Salvar documentos' }).click();
      await p3.getByText('Documentos salvos.').waitFor();
      await p3.screenshot({ path: path.join(FOTOS, '24-documentos-localizacao.png'), fullPage: true });
      const [baixa] = await Promise.all([p3.waitForEvent('download'), p3.getByRole('button', { name: /arquivo para a União Europeia/ }).click()]);
      const gj = JSON.parse(require('node:fs').readFileSync(await baixa.path(), 'utf8'));
      confere(gj.features[0].geometry.type === 'Polygon' && gj.features[0].geometry.coordinates[0].length === 5 && gj.features[0].properties.ProducerCountry === 'BR', 'arquivo GeoJSON da União Europeia com o polígono');
      await p3.goto(URL + '#/rastreabilidade/gta/nova');
      await p3.locator('input[name=gtaNumero]').fill('654321');
      await p3.locator('input[name=gtaMachos]').fill('30');
      await p3.locator('select[name=gtaLote]').selectOption({ index: 1 });
      await p3.locator('input[name=gtaOutroNome]').fill('Fazenda Boa Vista');
      await p3.getByRole('button', { name: 'Salvar GTA' }).click();
      await p3.getByText(/^GTA .*654321$/).waitFor().catch(async (e) => { await p3.screenshot({ path: path.join(FOTOS, 'erro-gta.png'), fullPage: true }); throw e; });
      const notaDepois = Number((await p3.getByTestId('notaRastro').innerText()).match(/(\d+) de 100/)[1]);
      confere(notaDepois > notaAntes && (await p3.getByTestId('rastro-car').getAttribute('data-nivel')) === 'bom', `nota sobe com os documentos (${notaAntes} → ${notaDepois})`);
      await p3.screenshot({ path: path.join(FOTOS, '25-rastreabilidade.png'), fullPage: true });
      await p3.locator('select[name=loteFicha]').selectOption({ index: 1 });
      const [pdf] = await Promise.all([p3.waitForEvent('download'), p3.getByRole('button', { name: 'PDF da ficha' }).click()]);
      confere(/^rastreabilidade-.*\.pdf$/.test(pdf.suggestedFilename()), 'ficha do lote em PDF');

      console.log('22. Passaporte do boi: SISBOV, ERAS e conferência para a União Europeia');
      const iso = (dias) => { const d = new Date(Date.now() - dias * 864e5 - new Date().getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 10); };
      const propId3 = await p3.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('propriedades').objectStore('propriedades').getAll(); t.onsuccess = () => ok(t.result[0].id); }; }));
      await p3.goto(URL + '#/rastreabilidade/gta/nova');
      await p3.locator('input[name=gtaNumero]').fill('777888');
      await p3.locator('input[name=gtaFemeas]').fill('8');
      await p3.locator('input[name=gtaEmissao]').fill(dataExemplo('2026-09-29'));
      await p3.locator('select[name=gtaLote]').selectOption({ label: 'Fêmea — 4º lote' });
      await p3.locator('input[name=gtaOutroNome]').fill('Fazenda Santa Luzia');
      await p3.locator('input[name=gtaOutroMunicipio]').fill('Camapuã');
      await p3.locator('input[name=gtaOutroUf]').fill('MS');
      await p3.getByRole('button', { name: 'Salvar GTA' }).click();
      await p3.getByText(/^GTA .*777888$/).waitFor();
      await p3.goto(URL + `#/fazenda/${propId3}/documentos`);
      await p3.getByTestId('eras').check();
      await p3.locator('input[name=certificadora]').fill('Certifica Brasil');
      await p3.locator('input[name=erasVistoria]').fill(iso(30));
      await p3.getByRole('button', { name: 'Salvar documentos' }).click();
      await p3.getByText('Documentos salvos.').waitFor();
      await p3.goto(URL + '#/mais');
      await p3.getByTestId('menu-passaporte').click();
      await p3.getByRole('heading', { name: 'Passaporte do boi' }).waitFor();
      await p3.locator('select[name=ondePassaporte]').selectOption({ label: 'Fêmea — 4º lote' });
      await p3.getByTestId('passaporte-101').waitFor();
      confere((await p3.getByTestId('passaporte-101').innerText()).includes('Sem SISBOV'), 'lista de animais do lote, sem SISBOV ainda');
      await p3.getByTestId('passaporte-101').click();
      await p3.getByTestId('situacaoUe').waitFor();
      confere((await p3.getByTestId('ue-sisbov').getAttribute('data-nivel')) === 'ruim' && (await p3.getByTestId('ue-eras').getAttribute('data-nivel')) === 'bom', 'sem SISBOV é pendência; fazenda ERAS com vistoria em dia');
      await p3.getByRole('button', { name: 'Mudar identificação' }).click();
      await p3.locator('input[name=sisbov]').fill('105500012345678');
      await p3.locator('input[name=sisbovData]').fill(iso(100));
      await p3.getByRole('button', { name: 'Salvar', exact: true }).click();
      await p3.getByText('Identificação salva.').waitFor();
      await p3.waitForTimeout(300);
      confere((await p3.getByTestId('ue-sisbov').getAttribute('data-nivel')) === 'bom' && (await p3.getByTestId('ue-bnd').getAttribute('data-nivel')) === 'bom', 'com SISBOV e 100 dias na BND: itens em dia');
      confere((await p3.getByTestId('ue-carencia').getAttribute('data-nivel')) === 'ruim' && (await p3.getByTestId('ue-carencia').innerText()).includes('Fluazuron'), 'carência do pour-on do lote pega o animal');
      confere((await p3.getByTestId('ue-gta').getAttribute('data-nivel')) === 'bom' && (await p3.getByTestId('ue-gta').innerText()).includes('777888'), 'GTA de entrada do lote aparece no passaporte');
      confere(/Fica apto em \d\d\/\d\d\/\d{4}/.test(await p3.getByTestId('situacaoUe').innerText()), 'só falta prazo: mostra a data em que fica apto');
      await p3.screenshot({ path: path.join(FOTOS, '26-passaporte.png'), fullPage: true });
      const [pp] = await Promise.all([p3.waitForEvent('download'), p3.getByTestId('pdfPassaporte').click()]);
      confere(pp.suggestedFilename() === 'passaporte-101.pdf', 'passaporte do animal em PDF');
      await p3.getByRole('link', { name: 'Outros animais' }).click();
      await p3.getByTestId('pdfListaUe').waitFor();
      await p3.screenshot({ path: path.join(FOTOS, '27-passaporte-lista.png'), fullPage: true });
      const [pl] = await Promise.all([p3.waitForEvent('download'), p3.getByTestId('pdfListaUe').click()]);
      confere(/^lista-ue-.*\.pdf$/.test(pl.suggestedFilename()), 'lista do lote para a União Europeia em PDF');
      await ctx3.close();
    }

    console.log('22. Trazer dados: planilha CSV e Excel conferidas antes de gravar, e desfazer');
    {
      const ctx4 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', acceptDownloads: true });
      await ctx4.route(/supabase\.co/, (r) => r.abort());
      const p4 = await ctx4.newPage();
      p4.on('pageerror', (e) => erros.push(e.message));
      p4.on('dialog', (d) => d.accept());
      await p4.goto(URL);
      if (nuvemNoBuild) { await p4.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('33333333-3333-4333-8333-333333333333', 'trazer@exemplo.com')); await p4.reload(); }
      await p4.getByRole('link', { name: 'Menu', exact: true }).click();
      await p4.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p4.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      await p4.getByRole('link', { name: 'Menu', exact: true }).click();
      await p4.goto(URL + '#/trazer');
      await p4.getByTestId('escolherPlanilha').waitFor();
      await p4.screenshot({ path: path.join(FOTOS, '26-trazer-inicio.png'), fullPage: true });
      // Planilha larga de pesagem salva como CSV pelo Excel: título em cima, um peso por dia, linha repetida e total.
      const csv = 'Controle de pesagem - Fazenda Boa Vista\r\n\r\nNº Brinco;Lote;Sexo;Peso 10/09/2026;Peso 10/11/2026\r\n9101;Garrotes da planilha;M;250;290\r\n9102;Garrotes da planilha;M;240;281,5\r\n9103;Garrotes da planilha;M;262;\r\n9101;Garrotes da planilha;M;251;\r\nTOTAL;;;1003;571,5\r\n';
      await p4.getByTestId('arquivoPlanilha').setInputFiles({ name: 'pesagem.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'latin1') });
      await p4.getByTestId('trazerPrevia').waitFor();
      confere(await p4.locator('select[name=tipoDado]').inputValue() === 'animais', 'planilha de brincos reconhecida como "Animais e pesos por brinco"');
      const resumo = await p4.getByTestId('trazerResumo').innerText();
      confere(resumo.includes('1 lote novo, 3 animais e 2 pesagens'), 'conferência: 1 lote novo, 3 animais e 2 pesagens (' + resumo + ')');
      const fora = await p4.getByTestId('linhaFora').allInnerTexts();
      confere(fora.length === 2 && fora.some((t) => t.includes('Brinco repetido')) && fora.some((t) => t.includes('Linha de total')), 'linha repetida e de total ficam de fora, com o motivo');
      await p4.screenshot({ path: path.join(FOTOS, '27-trazer-conferir.png'), fullPage: true });
      await p4.getByTestId('trazerConfirmar').click();
      await p4.getByTestId('trazidoPronto').waitFor();
      await p4.screenshot({ path: path.join(FOTOS, '28-trazer-pronto.png'), fullPage: true });
      const lido = await p4.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction(['lotes', 'pesagens']); const a = t.objectStore('lotes').getAll(); const b = t.objectStore('pesagens').getAll(); t.oncomplete = () => { const l = a.result.find((x) => x.nome === 'Garrotes da planilha'); ok({ l, ps: l ? b.result.filter((p) => p.loteId === l.id) : [] }); }; }; }));
      confere(lido.l && lido.l.qtdCabecas === 3 && lido.l.controle === 'individual' && lido.ps.length === 2, 'lote criado com 3 cabeças e 2 pesagens por brinco');
      await p4.getByTestId('desfazerTrazer').click();
      await p4.getByText(/Importação desfeita\. Foi para a Lixeira/).waitFor();
      const sobrou = await p4.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('lotes').objectStore('lotes').getAll(); t.onsuccess = () => ok(t.result.some((x) => x.nome === 'Garrotes da planilha')); }; }));
      confere(!sobrou, 'Desfazer tira tudo o que entrou (vai para a Lixeira)');
      // Planilha modelo do Excel: baixa, traz de volta e escolhe a aba de dinheiro.
      await p4.getByTestId('escolherPlanilha').waitFor();
      const [modelo] = await Promise.all([p4.waitForEvent('download'), p4.getByRole('button', { name: /planilha modelo/ }).click()]);
      await p4.getByTestId('arquivoPlanilha').setInputFiles(await modelo.path());
      await p4.getByTestId('trazerPrevia').waitFor();
      confere(await p4.locator('select[name=tipoDado]').inputValue() === 'lotes', 'Excel: abre na aba de lotes e reconhece');
      await p4.getByLabel('Aba da planilha', { exact: true }).selectOption({ label: 'Dinheiro' });
      await p4.waitForFunction(() => document.querySelector('select[name=tipoDado]')?.value === 'financeiro');
      confere((await p4.getByTestId('trazerResumo').innerText()).includes('3 lançamentos de dinheiro'), 'aba de dinheiro: 3 lançamentos');
      await p4.screenshot({ path: path.join(FOTOS, '29-trazer-excel-dinheiro.png'), fullPage: true });
      await p4.getByTestId('trazerConfirmar').click();
      await p4.getByTestId('trazidoPronto').waitFor();
      await ctx4.close();
    }

    console.log('23. Importar Nova Compra: PDF da nota fiscal preenche o Novo Lote e a compra');
    {
      const ctx4 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctx4.route(/supabase\.co/, (r) => r.abort());
      const p4 = await ctx4.newPage();
      p4.on('pageerror', (e) => erros.push(e.message));
      p4.on('dialog', (d) => d.accept());
      await p4.goto(URL);
      if (nuvemNoBuild) { await p4.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('33333333-3333-4333-8333-333333333333', 'nota@exemplo.com')); await p4.reload(); }
      await p4.getByRole('link', { name: 'Menu', exact: true }).click();
      await p4.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p4.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      const notas = path.join(__dirname, '..', 'src', '__notas__');
      await p4.goto(URL + '#/lotes/novo');
      await p4.getByRole('button', { name: /Importar Nova Compra/ }).waitFor();
      await p4.screenshot({ fullPage: true, path: path.join(FOTOS, '30-importar-nova-compra.png') });
      await p4.getByTestId('arquivoNota').setInputFiles(path.join(notas, 'nota-saida-cabeca.pdf'));
      await p4.getByTestId('resumoNota').waitFor({ timeout: 20000 });
      confere(await p4.locator('input[name=nome]').inputValue() === 'Compra NF 4521 - Agropecuaria Boa Vista', 'nome do lote sugerido pela nota');
      confere(await p4.locator('input[name=qtd]').inputValue() === '60', '60 cabeças da nota');
      confere(await p4.locator('input[name=pesoEntrada]').inputValue() === '247', 'peso médio 247 kg (peso do transporte ÷ cabeças)');
      confere(await p4.locator('input[type=date]').first().inputValue() === '2026-11-15', 'data de entrada = data da saída da nota');
      confere(await p4.locator('input[name=notaPreco]').inputValue() === '2700', 'preço por cabeça R$ 2.700');
      confere(await p4.locator('input[name=notaFrete]').inputValue() === '3500', 'frete R$ 3.500');
      confere((await p4.getByRole('radio', { name: 'Macho' }).getAttribute('aria-checked')) === 'true' || await p4.getByRole('radio', { name: 'Macho' }).isChecked(), 'sexo macho pela descrição');
      confere((await p4.locator('textarea[name=loteObs], [name=loteObs]').first().inputValue()).includes('GTA: 123456 série E'), 'GTA e vendedor nas observações');
      confere(!(await p4.getByTestId('notaFaltando').count()), 'achou tudo o que precisa na nota');
      await p4.screenshot({ fullPage: true, path: path.join(FOTOS, '31-nota-lida.png') });
      await p4.getByRole('button', { name: 'Salvar lote' }).click();
      await p4.getByRole('heading', { name: 'Compra NF 4521 - Agropecuaria Boa Vista' }).waitFor();
      const compra = await p4.evaluate(async () => {
        const req = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte');
        const db = await new Promise((ok) => { req.onsuccess = () => ok(req.result); });
        return new Promise((ok) => { const r = db.transaction('lancamentos').objectStore('lancamentos').getAll(); r.onsuccess = () => ok(r.result.filter((l) => l.origem === 'compra_lote').map((l) => l.valor)); });
      });
      confere(compra.includes(165500), `compra lançada no dinheiro do lote: 60 × 2.700 + 3.500 = R$ 165.500 (${compra.join(', ')})`);
      // mesma nota de novo: avisa que já foi usada
      await p4.goto(URL + '#/lotes/novo');
      await p4.getByTestId('arquivoNota').setInputFiles(path.join(notas, 'nota.xml'));
      await p4.getByTestId('notaRepetida').waitFor();
      confere(true, 'XML da mesma nota: avisa que ela já virou lote');
      await p4.screenshot({ fullPage: true, path: path.join(FOTOS, '32-nota-repetida.png') });
      // nota por kg (machos e fêmeas)
      // sai e volta para a tela abrir limpa (ir para o mesmo endereço não recria a tela)
      // espera a tela de Novo Lote sair de verdade: as duas trocas de endereço seguidas podiam chegar juntas
      // no React, que então nem saía de /lotes/novo e a nota anterior continuava na tela (falhou no main em 2026-12-10)
      await p4.goto(URL + '#/lotes');
      await p4.getByTestId('arquivoNota').waitFor({ state: 'detached' });
      await p4.goto(URL + '#/lotes/novo');
      await p4.getByTestId('arquivoNota').waitFor({ state: 'attached' });
      confere(!(await p4.getByTestId('resumoNota').count()), 'Novo Lote abre sem a nota anterior');
      await p4.getByTestId('arquivoNota').setInputFiles(path.join(notas, 'nota-entrada-kg.pdf'));
      // espera a leitura (sem waitForFunction: a política de segurança do app bloqueia eval)
      let kg = [];
      for (let t = 0; t < 80; t++) {
        kg = [await p4.locator('input[name=qtd]').inputValue(), await p4.locator('input[name=pesoEntrada]').inputValue()];
        if (kg[0] === '30' && kg[1] === '200') break;
        await p4.waitForTimeout(250);
      }
      const erroKg = await p4.getByTestId('erroNota').count() ? await p4.getByTestId('erroNota').innerText() : '';
      confere(kg[0] === '30' && kg[1] === '200', `nota em kg: 30 cabeças da descrição e 200 kg de média (${kg.join(' cab, ')} kg${erroKg ? ' · ' + erroKg : ''})`);
      // foto/PDF escaneado sem a nuvem: explica que precisa da IA do plano Pro
      await p4.getByTestId('arquivoNota').setInputFiles({ name: 'nota.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('/9j/4AAQSkZJRgABAQ', 'base64') });
      await p4.getByTestId('notaPrecisaIA').or(p4.getByTestId('erroNota')).first().waitFor();
      confere(true, 'foto da nota sem a nuvem: explica que a leitura usa a IA');
      // segurança: PDF com programa (JavaScript) e programa com nome de .pdf são bloqueados antes de abrir
      const pdfRuim = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>\nendobj\n'
        + '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1');
      await p4.getByTestId('arquivoNota').setInputFiles({ name: 'nota.pdf', mimeType: 'application/pdf', buffer: pdfRuim });
      await p4.getByTestId('notaBloqueada').filter({ hasText: 'JavaScript' }).waitFor();
      confere(true, 'PDF com JavaScript: bloqueado por segurança, antes de abrir');
      await p4.screenshot({ fullPage: true, path: path.join(FOTOS, '33-pdf-bloqueado.png') });
      await p4.getByTestId('arquivoNota').setInputFiles({ name: 'nota.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ\x90\x00\x03\x00\x00\x00This program cannot be run in DOS mode', 'latin1') });
      await p4.getByTestId('notaBloqueada').filter({ hasText: 'não é um PDF de verdade' }).waitFor();
      confere(true, 'programa com nome de nota.pdf: bloqueado (tipo real conferido pelos bytes)');
    }

    // 23b. Venda do lote pela nota fiscal de venda (pedido do Luiz, 20/12/2026). Os lotes têm data de entrada fixa
    // porque as notas de exemplo são de dezembro de 2026.
    {
      console.log('23b. Venda do lote pela nota fiscal: PDF do frigorífico (arroba) e XML do produtor (cabeça)');
      const ctxV = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctxV.route(/supabase\.co/, (r) => r.abort());
      const pV = await ctxV.newPage();
      pV.on('pageerror', (e) => erros.push(e.message));
      pV.on('dialog', (d) => d.accept());
      await pV.goto(URL);
      if (nuvemNoBuild) { await pV.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('34343434-3434-4343-8343-343434343434', 'venda@exemplo.com')); await pV.reload(); }
      await pV.getByRole('link', { name: 'Menu', exact: true }).click();
      // "Carregar exemplo" hoje; "Abrir o exemplo" (banco separado boiforte-exemplo) quando o PR do exemplo no primeiro acesso entrar
      await pV.getByRole('button', { name: /^(Carregar|Abrir o) exemplo$/ }).click();
      await pV.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      const notas = path.join(__dirname, '..', 'src', '__notas__');
      const idDoLote = (nome) => pV.evaluate((n) => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('lotes').objectStore('lotes').getAll(); t.onsuccess = () => ok(t.result.find((l) => l.nome === n).id); }; }), nome);
      const vendasDoLote = (id) => pV.evaluate((i) => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('vendas').objectStore('vendas').getAll(); t.onsuccess = () => ok(t.result.filter((v) => v.loteId === i)); }; }), id);
      const novoLote = async (nome, cab, peso) => {
        await pV.goto(URL + '#/lotes');
        await pV.goto(URL + '#/lotes/novo');
        await pV.locator('input[name=nome]').fill(nome);
        await pV.locator('input[name=qtd]').fill(String(cab));
        await pV.locator('input[type=date]').first().fill('2026-06-01');
        await pV.locator('input[name=pesoEntrada]').fill(String(peso));
        await pV.getByRole('button', { name: 'Salvar lote' }).click();
        await pV.getByRole('heading', { name: nome }).waitFor();
        return idDoLote(nome);
      };
      const campo = (n) => pV.locator(`input[name=${n}]`).inputValue();
      const liquido = async () => (/Líquido: (R\$\s[\d.,]+)/.exec(await pV.locator('main').innerText()) || [])[1] || '';

      // nota do frigorífico (nota de entrada dele), em arroba: 20 cabeças, e o lote só tem 18
      const gordo = await novoLote('Boi gordo NF', 18, 420);
      await pV.goto(URL + '#/lotes/' + gordo + '?aba=dinheiro&acao=venda');
      await pV.getByRole('button', { name: /Importar Nota de Venda/ }).waitFor();
      await pV.screenshot({ path: path.join(FOTOS, '45-venda-importar-nota.png'), fullPage: true });
      await pV.getByTestId('arquivoNota').setInputFiles(path.join(notas, 'nota-venda-arroba.pdf'));
      await pV.getByTestId('resumoNotaVenda').waitFor({ timeout: 20000 });
      confere(await campo('saidaCab') === '20' && await campo('saidaPreco') === '310' && await campo('saidaArrobas') === '412,35', `nota em arroba: 20 cabeças, 412,35 @ a R$ 310 (${await campo('saidaCab')} cab, ${await campo('saidaArrobas')} @, R$ ${await campo('saidaPreco')})`);
      confere(await campo('saidaPeso') === '596', `peso vivo de saída pelo peso da nota: 11.920 kg ÷ 20 = 596 kg (${await campo('saidaPeso')})`);
      confere(await campo('saidaOutros') === '1917,43', `Funrural + RAT + SENAR da nota nos descontos: R$ 1.917,43 (${await campo('saidaOutros')})`);
      confere(await campo('saidaComprador') === 'FRIGORIFICO BOI BOM LTDA', 'comprador = o frigorífico que emitiu a nota de entrada');
      confere(await pV.locator('input[name=saidaData]').inputValue() === '2026-12-09', 'data da venda = data da saída da nota');
      confere(await pV.locator('input[name=saidaRend]').count() === 0 && /51,9%/.test(await pV.getByTestId('rendimentoDaNota').innerText()), 'com as @ da nota, o rendimento sai da conta (412,35 @ × 15 ÷ 20 ÷ 596 kg = 51,9%)');
      await pV.locator('input[name=saidaComissao]').fill('0');
      confere(await liquido() === 'R$\u00a0125.911,07', `líquido = 127.828,50 da nota − 1.917,43 de descontos (${await liquido()})`);
      confere(await pV.getByTestId('notaCabecasDemais').isVisible(), 'nota com 20 cabeças num lote de 18: avisa');
      await pV.screenshot({ path: path.join(FOTOS, '46-venda-nota-arroba.png'), fullPage: true });
      await pV.getByTestId('usarCabecasDoLote').click();
      await pV.getByTestId('notaParte').waitFor();
      confere(await campo('saidaCab') === '18' && await campo('saidaArrobas') === '371,12' && await campo('saidaOutros') === '1725,69', `só as 18 do lote: @ e descontos proporcionais (${await campo('saidaArrobas')} @, R$ ${await campo('saidaOutros')})`);
      // 371,115 @ × 310 = 115.045,65 − 1.725,687 = 113.319,96
      confere(await liquido() === 'R$\u00a0113.319,96', `líquido das 18 cabeças (${await liquido()})`);
      confere(await pV.getByTestId('vendaDiferenteNota').count() === 0, 'a venda continua batendo com a nota');
      await pV.getByTestId('resumoNotaVenda').screenshot({ path: path.join(FOTOS, '47-venda-nota-quadro.png') });
      await pV.getByRole('button', { name: 'Salvar', exact: true }).click();
      await pV.getByRole('heading', { name: 'Saídas' }).waitFor();
      confere(await pV.getByText(/FRIGORIFICO BOI BOM LTDA · NF 98765/).count() > 0, 'saídas mostram o comprador e o número da nota');
      const [vg] = await vendasDoLote(gordo);
      confere(vg && vg.valorBruto === 115045.65 && vg.valorLiquido === 113319.96 && vg.modo === 'arroba' && vg.preco === 310, `venda gravada igual à nota (${vg && [vg.valorBruto, vg.valorLiquido, vg.modo, vg.preco].join(' · ')})`);
      confere(vg && /^Venda pela NF 98765 série 1 de 09\/12\/2026\..*Chave: 50261233444555000177550010000987651876543215/.test(vg.obs), 'número, comprador e chave da nota guardados na venda');
      await pV.screenshot({ path: path.join(FOTOS, '48-venda-nota-salva.png'), fullPage: true });

      // nota do produtor (XML), por cabeça, com o Funrural no XML
      const garrotes = await novoLote('Garrotes NF', 30, 250);
      await pV.goto(URL + '#/lotes/' + garrotes + '?aba=dinheiro&acao=venda');
      await pV.getByTestId('arquivoNota').setInputFiles(path.join(notas, 'nota-venda-cabeca.xml'));
      await pV.getByTestId('resumoNotaVenda').waitFor({ timeout: 20000 });
      confere((await pV.getByRole('radio', { name: 'Por cabeça' }).getAttribute('aria-checked')) === 'true', 'nota por cabeça: venda por cabeça');
      confere(await campo('saidaCab') === '25' && await campo('saidaPreco') === '4200' && await campo('saidaPeso') === '375', `25 cabeças a R$ 4.200, 375 kg (${await campo('saidaCab')} · ${await campo('saidaPreco')} · ${await campo('saidaPeso')})`);
      confere(await campo('saidaOutros') === '1575' && await campo('saidaComprador') === 'AGROPECUARIA SANTA FE LTDA', 'Funrural do XML e comprador = destinatário da nota');
      await pV.locator('input[name=saidaComissao]').fill('0');
      confere(await liquido() === 'R$\u00a0103.425,00', `líquido = 105.000 − 1.575 (${await liquido()})`);
      // trocar para arroba: o preço da @ muda e o valor continua o da nota
      await pV.getByRole('radio', { name: 'Por arroba' }).click();
      confere(await liquido() === 'R$\u00a0103.425,00' && await pV.getByTestId('vendaDiferenteNota').count() === 0, `por arroba, o valor continua o da nota (${await liquido()})`);
      await pV.getByRole('radio', { name: 'Por cabeça' }).click();
      await pV.screenshot({ path: path.join(FOTOS, '49-venda-nota-cabeca.png'), fullPage: true });
      await pV.getByRole('button', { name: 'Salvar', exact: true }).click();
      await pV.getByRole('heading', { name: 'Saídas' }).waitFor();
      const [vc] = await vendasDoLote(garrotes);
      confere(vc && vc.valorBruto === 105000 && vc.valorLiquido === 103425 && vc.outros === 1575 && vc.data === '2026-12-12', `venda por cabeça gravada (${vc && [vc.valorBruto, vc.valorLiquido, vc.outros, vc.data].join(' · ')})`);

      // a nota do frigorífico de novo, em outro lote: avisa que já foi lançada
      await pV.getByRole('button', { name: 'Venda ou morte' }).click();
      await pV.getByTestId('arquivoNota').setInputFiles(path.join(notas, 'nota-venda-arroba.pdf'));
      await pV.getByTestId('notaVendaRepetida').waitFor({ timeout: 20000 });
      confere((await pV.getByTestId('notaVendaRepetida').innerText()).includes('Boi gordo NF'), 'nota já lançada: avisa em qual lote');
      await pV.getByTestId('resumoNotaVenda').screenshot({ path: path.join(FOTOS, '50-venda-nota-repetida.png') });
      // digitar sem a nota: volta o campo do rendimento
      await pV.getByTestId('digitarSemNota').click();
      await pV.getByTestId('resumoNotaVenda').waitFor({ state: 'detached' });
      confere(await campo('saidaRend') === '51,89', `sem a nota, o rendimento volta a ser digitado, com o da nota (${await campo('saidaRend')})`);
      await ctxV.close();
    }

    console.log('24. BoiForteApp Consultor: pergunta falada, resposta na tela e limites');
    if (nuvemNoBuild) {
      const ctx4 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      const pedidos = [];
      let respostaFalsa = { status: 200, corpo: { resposta: 'Para o lote Fêmea — 4º lote, com 412 kg, dê 2,9 kg por cabeça por dia.\n1. Divida em dois tratos.\n2. Confira a sobra no cocho.', restam: 19 } };
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
      await ctx4.route(/supabase\.co/, (r) => {
        const u = r.request().url();
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        if (u.includes('/functions/v1/consultor')) {
          pedidos.push(JSON.parse(r.request().postData() || '{}'));
          return r.fulfill({ status: respostaFalsa.status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(respostaFalsa.corpo) });
        }
        if (u.includes('/rpc/plano_da_fazenda')) return r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify([{ plano: 'pro', usuarios_extras: 0, limite: 2, pessoas: 1, convites_abertos: 0, eu_pausado: false, fotos_usadas: 0, fotos_limite: 150 }]) });
        return r.abort();
      });
      await ctx4.addInitScript(() => {
        class Falso {
          start() { setTimeout(() => { const t = window.__fala || ''; this.onresult && this.onresult({ results: [[{ transcript: t }]] }); this.onend && this.onend(); }, 30); }
          stop() { this.onend && this.onend(); }
        }
        window.SpeechRecognition = Falso; window.webkitSpeechRecognition = Falso;
        localStorage.setItem('boiforte-mic-usos', '3');
      });
      const p4 = await ctx4.newPage();
      p4.on('pageerror', (e) => erros.push(e.message));
      p4.on('dialog', (d) => d.accept());
      await p4.goto(URL);
      await p4.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('33333333-3333-4333-8333-333333333333', 'consultor@exemplo.com'));
      await p4.reload();
      await p4.getByRole('link', { name: 'Menu', exact: true }).click();
      await p4.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p4.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      // Celular ligado a uma fazenda Pro (de mentira).
      await p4.evaluate(() => new Promise((ok, falha) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const tx = r.result.transaction('sincEstado', 'readwrite'); tx.objectStore('sincEstado').put({ chave: 'fazenda', valor: { id: '44444444-4444-4444-8444-444444444444', nome: 'Fazenda Teste', papel: 'dono' } }); tx.oncomplete = () => ok(); tx.onerror = falha; }; }));
      await p4.goto(URL + '#/mais');
      await p4.getByTestId('menu-consultor').click();
      await p4.getByRole('heading', { name: 'BoiForteApp Consultor' }).waitFor();
      confere(true, 'Consultor aparece no Menu e abre');
      await p4.screenshot({ path: path.join(FOTOS, '26-consultor.png'), fullPage: true });
      await p4.evaluate(() => { window.__fala = 'quanto de ração eu dou para o lote de fêmeas'; });
      await p4.getByRole('button', { name: 'Falar a pergunta' }).click();
      await p4.getByTestId('respostaConsultor').first().waitFor();
      const txt = await p4.getByTestId('respostaConsultor').first().innerText();
      confere(txt.includes('Quanto de ração eu dou para o lote de fêmeas') && txt.includes('2,9 kg por cabeça'), 'pergunta falada vai sozinha e a resposta aparece');
      confere(pedidos[0]?.fazenda === '44444444-4444-4444-8444-444444444444' && /Lotes ativos/.test(pedidos[0]?.dados) && /Fêmea — 4º lote/.test(pedidos[0]?.dados), 'vai junto o resumo dos lotes da fazenda');
      confere(await p4.getByText('Você ainda pode fazer 19 perguntas hoje.').isVisible(), 'mostra quantas perguntas ainda pode fazer hoje');
      await p4.screenshot({ path: path.join(FOTOS, '27-consultor-resposta.png'), fullPage: true });
      // segunda pergunta escrita, sem os dados da fazenda; leva a conversa anterior
      await p4.getByRole('checkbox').uncheck();
      await p4.locator('textarea[name=perguntaConsultor]').fill('E na seca?');
      await p4.getByTestId('perguntar').click();
      await p4.getByTestId('respostaConsultor').nth(1).waitFor();
      confere(pedidos[1]?.dados === '' && pedidos[1]?.conversa?.length === 1, 'sem os dados da fazenda e com a conversa anterior');
      // a IA indica o ponto do vídeo que ensina (Suporte e ajuda); código inventado pela IA não vira botão nem aparece
      respostaFalsa = { status: 200, corpo: { resposta: 'Toque em Pesar, escolha o lote e depois Lote todo.\nVIDEO: pesar.voar', video: 'pesar.todo', restam: 18 } };
      await p4.locator('textarea[name=perguntaConsultor]').fill('Como lanço a pesagem do lote todo?');
      await p4.getByTestId('perguntar').click();
      await p4.getByTestId('respostaConsultor').nth(2).waitFor();
      const r3 = p4.getByTestId('respostaConsultor').first(); // a mais nova fica em cima
      confere(!(await r3.innerText()).includes('VIDEO'), 'a linha "VIDEO:" da IA não aparece para a pessoa');
      confere((await r3.getByTestId('videoDaResposta').getAttribute('href') || '').includes('video=pesar&passo=todo'), 'resposta da IA com o botão "Ver no vídeo" no passo certo');
      respostaFalsa = { status: 429, corpo: { erro: 'Você já fez as 20 perguntas de hoje. Amanhã pode perguntar de novo.' } };
      await p4.locator('textarea[name=perguntaConsultor]').fill('Mais uma pergunta');
      await p4.getByTestId('perguntar').click();
      await p4.getByTestId('erroConsultor').waitFor();
      confere((await p4.getByTestId('erroConsultor').innerText()).includes('20 perguntas de hoje'), 'limite do servidor aparece em palavras');
      await p4.reload();
      await p4.getByTestId('respostaConsultor').nth(1).waitFor();
      confere(true, 'a conversa continua lá depois de fechar e abrir');
      await p4.getByTestId('videoDaResposta').click();
      await p4.getByTestId('videoAjuda').waitFor();
      confere(await p4.getByTestId('passo-todo').getAttribute('aria-current') === 'step', '"Ver no vídeo" abre o Suporte no passo que a IA indicou');
      await ctx4.close();
    }

    console.log('25. Nova fórmula com preço dos insumos e mão de obra; tratos em aberto marcados de uma vez');
    {
      const ctx5 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctx5.route(/supabase\.co/, (r) => r.abort());
      const p5 = await ctx5.newPage();
      p5.on('pageerror', (e) => erros.push(e.message));
      p5.on('dialog', (d) => d.accept());
      const foto5 = (n) => p5.screenshot({ path: path.join(FOTOS, n + '.png'), fullPage: true });
      const reais = async () => Number((await p5.getByTestId('custoKg').innerText()).replace(/[^\d,]/g, '').replace(',', '.'));
      await p5.goto(URL);
      if (nuvemNoBuild) { await p5.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('55555555-5555-4555-8555-555555555555', 'dono@exemplo.com')); await p5.reload(); }
      await p5.getByRole('link', { name: 'Menu', exact: true }).click();
      await p5.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p5.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      // fases: só Cria, RIP, TIP e Confinamento (Recria e Engorda a pasto saíram)
      await p5.goto(URL + '#/lotes/novo');
      await p5.getByRole('radio', { name: 'RIP', exact: true }).waitFor();
      confere(await p5.getByRole('radio', { name: 'TIP', exact: true }).count() === 1 && await p5.getByRole('radio', { name: 'Confinamento', exact: true }).count() === 1
        && await p5.getByRole('radio', { name: /^(Recria|Engorda)/ }).count() === 0, 'lote novo: fases RIP, TIP e Confinamento, sem Recria nem Engorda a pasto');

      await p5.goto(URL + '#/nutricao/formula/nova');
      await p5.locator('input[name=formulaNome]').fill('RIP preço novo');
      await p5.getByTestId('faseFormula').getByRole('radio', { name: /^RIP/ }).click();
      await p5.getByLabel('Ingrediente 1', { exact: true }).selectOption({ label: 'Milho grão moído' });
      await p5.getByLabel('Quantidade 1', { exact: true }).fill('600');
      await p5.getByRole('button', { name: '+ Ingrediente' }).click();
      await p5.getByLabel('Ingrediente 2', { exact: true }).selectOption({ label: 'Farelo de soja' });
      await p5.getByLabel('Quantidade 2', { exact: true }).fill('400');
      const antes = await reais();
      const precoMilho = Number((await p5.getByLabel('Preço do kg 1', { exact: true }).inputValue()).replace(',', '.'));
      await p5.getByLabel('Preço do kg 1', { exact: true }).fill('1,50');
      const depois = await reais();
      confere(Math.abs(depois - (antes + 0.6 * (1.5 - precoMilho))) < 0.002, `preço do milho mudado na fórmula refaz o R$/kg (${antes} → ${depois})`);
      confere(await p5.getByText(/preço novo \(era/).isVisible(), 'mostra que o preço do insumo mudou e quanto era');
      await p5.locator('input[name=maoDeObraTon]').fill('200');
      const comMao = await reais();
      confere(Math.abs(comMao - depois - 0.2) < 0.002, `mão de obra de R$ 200 por tonelada soma R$ 0,20 no kg (${depois} → ${comMao})`);
      confere(/insumos R\$\s1,968 \+ mão de obra R\$\s0,200/.test(await p5.getByTestId('custoDetalhe').innerText()), 'custo mostra insumos + mão de obra');
      await foto5('28-formula-preco-mao-de-obra');
      await p5.getByRole('button', { name: 'Salvar fórmula' }).click();
      await p5.getByRole('link', { name: /RIP preço novo/ }).waitFor();
      confere((await p5.getByRole('link', { name: /RIP preço novo/ }).innerText()).includes(comMao.toFixed(2).replace('.', ',')), 'biblioteca mostra o R$/kg com a mão de obra');
      await p5.goto(URL + '#/nutricao?aba=ingredientes');
      await p5.getByRole('radio', { name: /Ingredientes/ }).click();
      confere(/Milho grão moído[\s\S]*?1,5/.test(await p5.locator('main').innerText()), 'ao salvar a fórmula, o preço do milho ficou R$ 1,50 no cadastro');
      // Entrada pela fórmula já vem com a mão de obra da fórmula
      await p5.goto(URL + '#/estoque');
      await p5.getByRole('button', { name: 'Entrada pela fórmula' }).click();
      await p5.locator('select[name=entradaFormula]').selectOption({ label: 'RIP preço novo' });
      confere((await p5.locator('input[name=maoDeObra]').inputValue()) === '200', 'entrada pela fórmula já vem com a mão de obra por tonelada da fórmula');

      // Trato do dia: tratos em aberto
      await p5.goto(URL + '#/mais');
      await p5.getByTestId('menu-tratoAberto').click();
      await p5.getByTestId('diaAberto').first().waitFor();
      const dias = await p5.getByTestId('diaAberto').count();
      confere(dias >= 2, `lista os dias com trato em aberto (${dias} dias)`);
      await p5.getByTestId('diaAberto').first().getByRole('button', { name: 'ver lotes' }).click();
      confere(await p5.getByTestId('diaAberto').first().getByRole('checkbox').count() >= 2, 'cada dia mostra os lotes em aberto, para tirar o que não foi dado');
      // muda o kg do primeiro lote: o que vale é o confirmado, não a conta (pedido do Luiz, 2026-12-04)
      const num = (t) => Number(String(t).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
      const dia1 = p5.getByTestId('diaAberto').first();
      await dia1.getByRole('button', { name: 'abrir o dia' }).click();
      const campo1 = dia1.getByLabel(/^kg para .* em /).first();
      const rotulo1 = await campo1.getAttribute('aria-label');
      const lote1 = rotulo1.replace(/^kg para /, '').replace(/ em .*$/, '');
      const conta1 = num(await campo1.inputValue());
      const kgAntes = num((await dia1.getByTestId('kgDiaAberto').innerText()).split(' kg')[0]);
      await campo1.fill('7');
      confere(await dia1.getByText(/A conta do app dava/).isVisible(), 'kg mudado na lista avisa quanto dava a conta do app');
      const kgDepois = num((await dia1.getByTestId('kgDiaAberto').innerText()).split(' kg')[0]);
      confere(Math.abs(kgDepois - (kgAntes - conta1 + 7)) <= 1, `total do dia acompanha o kg digitado (${kgAntes} → ${kgDepois} kg)`);
      confere((await p5.getByLabel(`kg para ${lote1}`, { exact: true }).inputValue()) === '7', 'cartão do lote mostra o mesmo kg digitado na lista');
      await foto5('29-tratos-em-aberto');
      const botao = await p5.getByTestId('marcarTodosAbertos').innerText();
      await p5.getByTestId('marcarTodosAbertos').click();
      await p5.getByText('Nenhum trato em aberto').waitFor();
      confere(true, `marcou todos de uma vez (${botao.replace(/^\W+/, '')})`);
      confere(await p5.getByRole('button', { name: 'Desfazer' }).isVisible(), 'aviso com Desfazer');
      const cartao1 = p5.getByTestId('cartaoTrato').filter({ hasText: lote1 }).first();
      const total1 = await cartao1.getByTestId('totalTrato').innerText();
      confere(/Fornecido ao lote/.test(total1) && /(^|\s)7 kg/.test(total1) && /a conta do app dava/.test(total1), `depois de marcar, o cartão mostra o fornecido confirmado (7 kg), não o previsto (${total1.replace(/\s+/g, ' ')})`);
      await foto5('30-tratos-marcados');
      await p5.getByRole('button', { name: 'Desfazer' }).click();
      await p5.getByTestId('diaAberto').first().waitFor();
      confere(true, 'Desfazer volta os tratos para em aberto');

      // Filtro por lote (pedido do Luiz, 2026-12-08): ver o trato de um lote só
      const cartoesTodos = await p5.getByTestId('cartaoTrato').count();
      const seletor = p5.locator('select[name=loteTrato]');
      await seletor.scrollIntoViewIfNeeded();
      await seletor.selectOption({ label: lote1 });
      await p5.getByTestId('avisoFiltroLote').waitFor();
      const cartoesFiltro = await p5.getByTestId('cartaoTrato').allInnerTexts();
      confere(cartoesTodos >= 2 && cartoesFiltro.length === 1 && cartoesFiltro[0].includes(lote1), `filtro por lote mostra só o trato do ${lote1} (${cartoesTodos} → ${cartoesFiltro.length} cartão)`);
      confere(/[?&]lote=\d+/.test(p5.url()), 'lote escolhido fica no endereço (Voltar mantém o filtro)');
      const abertoFiltro = p5.getByTestId('tratosEmAberto');
      confere((await abertoFiltro.getByRole('button').first().innerText()).includes(`do ${lote1}`), 'Tratos em aberto diz de qual lote é');
      const rotulosKg = await abertoFiltro.getByLabel(/^kg para /).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      confere(rotulosKg.length >= 1 && rotulosKg.every((r) => r.startsWith(`kg para ${lote1} em `)), `Tratos em aberto só com o ${lote1}, kg já aparece sem "ver lotes" (${rotulosKg.length} dias)`);
      confere(await abertoFiltro.getByRole('button', { name: 'ver lotes' }).count() === 0, 'no filtro de um lote não precisa de "ver lotes"');
      const botaoFiltro = await p5.getByTestId('marcarTodosAbertos').innerText();
      confere(new RegExp(`Marcar ${rotulosKg.length} trato`).test(botaoFiltro), `Marcar todos conta só os do lote escolhido (${botaoFiltro.replace(/^\W+/, '')})`);
      await p5.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
      await p5.evaluate(() => window.scrollTo(0, 0));
      await p5.screenshot({ path: path.join(FOTOS, '31a-trato-filtro-topo.png') });
      await foto5('31-trato-filtrado-por-lote');
      await p5.getByTestId('verTodosLotes').click();
      await p5.getByTestId('avisoFiltroLote').waitFor({ state: 'detached' });
      confere(await p5.getByTestId('cartaoTrato').count() === cartoesTodos, 'Mostrar todos os lotes volta a lista inteira');
      // atalho no lote: abre o trato já filtrado
      const idLote1 = await seletor.locator('option', { hasText: lote1 }).first().getAttribute('value');
      await p5.goto(URL + `#/lotes/${idLote1}`);
      await p5.getByTestId('tratoDoLote').click();
      await p5.getByTestId('avisoFiltroLote').waitFor();
      confere((await seletor.inputValue()) === idLote1 && await p5.getByTestId('cartaoTrato').count() === 1, 'botão "Ver o trato deste lote" abre o trato só daquele lote');

      // % PV fornecido neste lote (pedido do Luiz, 2026-12-10): no cartão Nutrição do lote, com o % da fórmula ao lado
      await p5.goto(URL + `#/lotes/${idLote1}`);
      const cartaoPct = p5.getByTestId('pctPvLote');
      await cartaoPct.waitFor();
      confere((await cartaoPct.innerText()).includes('Na fórmula:'), 'cartão Nutrição mostra o % PV da fórmula');
      confere((await p5.getByTestId('consumoNutricao').innerText()).includes('da fórmula'), 'sem % no lote, vale o da fórmula');
      await p5.locator('input[name=pctPvLote]').fill('0,9');
      await p5.getByTestId('pctPvPrevia').waitFor();
      confere((await p5.getByTestId('pctPvPrevia').innerText()).includes('Com 0,9% PV'), 'prévia do kg/cab/dia antes de salvar');
      await p5.getByTestId('pctPvLote').scrollIntoViewIfNeeded();
      await p5.screenshot({ path: path.join(FOTOS, '31c-pct-pv-previa.png') });
      await p5.getByTestId('salvarPctPv').click();
      await p5.getByText('Lote passa a receber 0,9% PV no trato.').waitFor();
      // waitForFunction não serve aqui: no build com a nuvem a página tem CSP sem 'unsafe-eval' e o Playwright usa eval ao repetir a conferência.
      await p5.getByTestId('consumoNutricao').filter({ hasText: '0,9% PV deste lote' }).waitFor({ timeout: 10000 });
      confere(true, 'cartão Nutrição passa a usar o % deste lote (0,9% PV)');
      await p5.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
      await p5.getByTestId('pctPvLote').scrollIntoViewIfNeeded();
      await p5.screenshot({ path: path.join(FOTOS, '31b-pct-pv-do-lote.png') });
      await p5.getByTestId('tratoDoLote').click();
      await p5.getByTestId('avisoFiltroLote').waitFor();
      await p5.getByText('Como o app chegou nesse número').first().click();
      const contaPct = await p5.getByTestId('cartaoTrato').first().innerText();
      confere(contaPct.includes('0,9%') && contaPct.includes('informado neste lote'), 'trato do dia usa o % PV informado no lote');
      await p5.getByTestId('cartaoTrato').first().screenshot({ path: path.join(FOTOS, '31d-trato-pct-do-lote.png') });
      await p5.goto(URL + `#/lotes/${idLote1}`);
      await p5.getByTestId('usarPctFormula').click();
      await p5.getByTestId('consumoNutricao').filter({ hasText: 'da fórmula' }).waitFor({ timeout: 10000 });
      confere(true, '"Usar o da fórmula" volta o lote para o % da fórmula');
      await ctx5.close();
    }

    console.log('26. Sódio e monensina na tabela; rendimento de ganho e eficiência biológica; quanto está saindo por cabeça no lote');
    {
      const ctx6 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctx6.route(/supabase\.co/, (r) => r.abort());
      const p6 = await ctx6.newPage();
      p6.on('pageerror', (e) => erros.push(e.message));
      p6.on('dialog', (d) => d.accept());
      const foto6 = (n) => p6.screenshot({ path: path.join(FOTOS, n + '.png'), fullPage: true });
      await p6.goto(URL);
      if (nuvemNoBuild) { await p6.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('66666666-6666-4666-8666-666666666666', 'dono@exemplo.com')); await p6.reload(); }
      await p6.getByRole('link', { name: 'Menu', exact: true }).click();
      await p6.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p6.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();

      // Núcleo de confinamento com sódio e monensina, digitados como no rótulo
      await p6.goto(URL + '#/nutricao/ingrediente/novo');
      await p6.locator('select[name=ingCategoria]').selectOption('nucleo');
      await p6.locator('input[name=ingNome]').fill('Núcleo confinamento');
      for (const [k, v] of [['ms', '95'], ['pb', '40'], ['ndt', '15'], ['ca', '12'], ['p', '3'], ['sodio', '4'], ['monensina', '500'], ['preco', '4']]) await p6.locator(`input[name=ing_${k}]`).fill(v);
      await p6.getByRole('button', { name: 'Salvar ingrediente' }).click();
      await p6.waitForURL((u) => !u.hash.includes('ingrediente'));

      await p6.goto(URL + '#/nutricao/formula/nova');
      await p6.locator('input[name=formulaNome]').fill('Confinamento terminação', { timeout: 8000 }).catch(async (e) => { await foto6('erro-26'); throw e; });
      await p6.getByTestId('faseFormula').getByRole('radio', { name: /^TIP/ }).click();
      await p6.locator('select[name=tipo]').selectOption('confinamento');
      const dieta = [['Silagem de milho', '450'], ['Milho grão moído', '420'], ['Farelo de soja', '90'], ['Núcleo confinamento', '40']];
      for (let i = 0; i < dieta.length; i++) {
        if (i > 0) await p6.getByRole('button', { name: '+ Ingrediente' }).click();
        await p6.getByLabel(`Ingrediente ${i + 1}`, { exact: true }).selectOption({ label: dieta[i][0] });
        await p6.getByLabel(`Quantidade ${i + 1}`, { exact: true }).fill(dieta[i][1]);
      }
      const na = await p6.getByTestId('nut-sodio').innerText();
      const mon = await p6.getByTestId('nut-monensina').innerText();
      confere(na.includes('Sódio') && na.includes('Faixa: 0,08 a 0,3%'), `tabela mostra o sódio com a faixa do confinamento (${na.replace(/\n/g, ' ')})`);
      confere(mon.includes('Monensina') && mon.includes('mg/kg') && mon.includes('Se usar: 20 a 40 mg/kg'), `tabela mostra a monensina em mg/kg com a dose (${mon.replace(/\n/g, ' ')})`);
      confere(await p6.getByText('Tem monensina: não deixe cavalo').isVisible(), 'avisa que monensina mata cavalo, burro e mula');
      const des = await p6.getByTestId('desempenho').innerText();
      confere(des.includes('Rendimento de ganho e eficiência biológica') && des.includes('kg de MS por @'), 'confinamento mostra rendimento de ganho e eficiência biológica');
      confere((await p6.locator('input[name=rendimentoGanho]').inputValue()) === '60', 'rendimento do ganho começa em 60% no confinamento');
      const eb1 = Number((await p6.getByTestId('eficienciaBiologica').innerText()).replace(/[^\d]/g, ''));
      await p6.locator('input[name=rendimentoGanho]').fill('65');
      const eb2 = Number((await p6.getByTestId('eficienciaBiologica').innerText()).replace(/[^\d]/g, ''));
      confere(eb2 < eb1, `rendimento maior, menos MS por @ (${eb1} → ${eb2} kg MS/@)`);
      await p6.locator('input[name=rendimentoGanho]').fill('60');
      await p6.getByText('Ingrediente salvo.').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
      await p6.getByRole('heading', { name: 'Resultado' }).evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await p6.screenshot({ path: path.join(FOTOS, '31-sodio-monensina.png') });
      await p6.getByTestId('nut-ca').evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await p6.screenshot({ path: path.join(FOTOS, '31b-sodio-monensina-alertas.png') });
      await p6.getByTestId('desempenho').screenshot({ path: path.join(FOTOS, '32-rendimento-eficiencia.png') });
      await p6.getByRole('button', { name: 'Salvar fórmula' }).click();
      await p6.getByRole('link', { name: /Confinamento terminação/ }).waitFor();
      // RIP não mostra o cartão (só TIP e confinamento)
      await p6.goto(URL + '#/nutricao/formula/nova');
      await p6.getByTestId('faseFormula').getByRole('radio', { name: /^RIP/ }).click();
      confere(await p6.getByTestId('desempenho').count() === 0, 'na RIP o cartão de eficiência biológica não aparece');
      await p6.getByTestId('faseFormula').getByRole('radio', { name: /^TIP/ }).click();
      confere(await p6.getByTestId('desempenho').count() === 1 && (await p6.locator('input[name=rendimentoGanho]').inputValue()) === '56', 'na TIP aparece, com 56% de rendimento do ganho');

      // Ficha do lote: diária por cabeça e custo da @, só nutrição e geral
      await p6.goto(URL + '#/lotes');
      // Espera a tela Lotes: logo depois do exemplo o Início ainda pode estar na tela, com avisos que também citam o lote
      await p6.getByRole('heading', { name: 'Lotes', exact: true }).waitFor();
      await p6.locator('a.cartao', { hasText: 'Macho — 1º lote' }).click();
      await p6.getByTestId('quantoSai').waitFor();
      const valor = async (id) => Number((await p6.getByTestId(id).innerText()).replace(/[^\d,]/g, '').replace(',', '.'));
      const dn = await valor('diariaNutricao'), dg = await valor('diariaGeral'), mo = await valor('diariaMaoDeObra'), dd = await valor('diariaDemais');
      confere(dn > 0 && dg > dn, `diária geral (R$ ${dg}) maior que a só nutrição (R$ ${dn})`);
      confere(Math.abs(dn + mo + dd - dg) < 0.02, `geral = nutrição + mão de obra + demais (${dn} + ${mo} + ${dd})`);
      confere(mo > 0 && dd > 0, 'o salário do vaqueiro entra em mão de obra; arrendamento e cerca em demais gastos');
      const an = await valor('arrobaNutricao'), ag = await valor('arrobaGeral');
      confere(an > 0 && ag > an, `custo da @ produzida: só nutrição R$ ${an}, geral R$ ${ag}`);
      // Dias para ganhar 1@: nos cartões do Resumo (acima da tabela), com a mesma @ do custo (custo da @ = diária × dias)
      const dias = await valor('diasArroba');
      confere(dias > 0 && Math.abs(dias - an / dn) <= 1, `dias para ganhar 1@: ${dias} (custo da @ ÷ diária = ${(an / dn).toFixed(1)})`);
      confere((await p6.getByTestId('diasArroba').boundingBox()).y < (await p6.getByTestId('quantoSai').boundingBox()).y, 'dias para ganhar 1@ fica acima da tabela');
      const gcn = await valor('gastoCabNutricao'), gcg = await valor('gastoCabGeral'), gln = await valor('gastoLoteNutricao'), glg = await valor('gastoLoteGeral');
      confere(gcn > 0 && gcg > gcn && glg > gln && gln > 0, `gasto até hoje por cabeça (R$ ${gcn} e R$ ${gcg}) e do lote (R$ ${gln} e R$ ${glg})`);
      confere(await valor('gastoCabComCompra') > gcg, 'mostra quanto cada cabeça já custou contando a compra');
      await p6.getByText('Fórmula salva na biblioteca.').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
      await p6.getByTestId('diasArroba').evaluate((e) => e.closest('.grade').scrollIntoView({ block: 'start' }));
      await p6.screenshot({ path: path.join(FOTOS, '33b-dias-para-1-arroba.png') });
      await p6.getByRole('heading', { name: 'Quanto está saindo por cabeça' }).evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await p6.screenshot({ path: path.join(FOTOS, '33-quanto-sai-por-cabeca.png') });
      await p6.getByTestId('quantoSai').screenshot({ path: path.join(FOTOS, '34-quanto-sai-detalhe.png') });
      await p6.getByTestId('lancarGastoLote').click();
      await p6.locator('select[name=lancLote]').waitFor();
      const loteEscolhido = await p6.locator('select[name=lancLote] option:checked').innerText();
      confere(loteEscolhido.includes('Macho — 1º lote'), 'Lançar gasto deste lote já abre com o lote escolhido');

      // Novo Lote digitado campo a campo (sem nota): a compra também entra no Dinheiro do lote
      await p6.goto(URL + '#/lotes/novo');
      await p6.locator('input[name=nome]').fill('Fêmeas digitadas');
      await p6.getByRole('radio', { name: 'Fêmea', exact: true }).click();
      await p6.locator('input[name=qtd]').fill('20');
      await p6.locator('input[name=pesoEntrada]').fill('250');
      confere(await p6.getByTestId('compraNota').getByRole('heading', { name: 'Compra do gado' }).isVisible(), 'sem nota, o Novo Lote também pede a compra do gado');
      await p6.locator('input[name=notaPreco]').fill('3000');
      await p6.locator('input[name=notaFrete]').fill('1000');
      await p6.getByTestId('compraNota').screenshot({ path: path.join(FOTOS, '35-compra-no-novo-lote.png') });
      await p6.getByRole('button', { name: 'Salvar lote' }).click();
      await p6.getByRole('heading', { name: 'Fêmeas digitadas' }).waitFor();
      await p6.getByTestId('totalCabeca').waitFor();
      confere(await valor('gastoCabComCompra') >= 3050, 'lote digitado: o total por cabeça já conta a compra (R$ 3.000 + frete)');
      confere(await p6.getByTestId('lancarCompraLote').count() === 0, 'lote digitado com preço não pede para lançar a compra de novo');
      await ctx6.close();
    }

    console.log('27. Novo ingrediente: escolher a foto da tabela na galeria, com licença na primeira vez');
    if (nuvemNoBuild) {
      const ctx7 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      const lidas = [];
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
      await ctx7.route(/supabase\.co/, (r) => {
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        if (r.request().url().includes('/functions/v1/ler-foto')) {
          lidas.push(JSON.parse(r.request().postData() || '{}'));
          const rotulo = { legivel: true, categoria: 'nucleo', nome: 'Núcleo da galeria', ms: 95, pb: 38, ndt: 20, ca: 11, p: 3, fb: null, cobre: 250, manganes: null, sodio: 4.5, monensina: 450, ureia: false, ureiaTeor: null, consumo: null, consumoPctPV: null, observacao: null };
          return r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(rotulo) });
        }
        return r.abort();
      });
      const p7 = await ctx7.newPage();
      p7.on('pageerror', (e) => erros.push(e.message));
      await p7.goto(URL);
      await p7.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('55555555-5555-4555-8555-555555555555', 'galeria@exemplo.com'));
      await p7.reload();
      await p7.getByRole('link', { name: 'Menu', exact: true }).waitFor();
      await p7.evaluate(() => new Promise((ok, falha) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const tx = r.result.transaction('sincEstado', 'readwrite'); tx.objectStore('sincEstado').put({ chave: 'fazenda', valor: { id: '66666666-6666-4666-8666-666666666666', nome: 'Fazenda Galeria', papel: 'dono' } }); tx.oncomplete = () => ok(); tx.onerror = falha; }; }));
      await p7.goto(URL + '#/nutricao/ingrediente/novo');
      const botaoGaleria = p7.getByRole('button', { name: /Escolher foto da galeria/ });
      await botaoGaleria.waitFor();
      confere(await p7.getByRole('button', { name: /Tirar foto da tabela nutricional/ }).isVisible(), 'Novo ingrediente mostra Tirar foto e Escolher da galeria');
      confere(await p7.getByTestId('fotoDaGaleria').getAttribute('capture') === null, 'o botão da galeria não força a câmera');
      // Primeira vez: o app pede licença antes de abrir as fotos
      await botaoGaleria.click();
      await p7.getByTestId('pedirGaleria').waitFor();
      confere(true, 'primeira vez: pergunta se pode abrir as fotos do celular');
      await p7.screenshot({ path: path.join(FOTOS, '36-galeria-pedir-licenca.png'), fullPage: true });
      await p7.getByRole('button', { name: 'Agora não' }).click();
      confere(await p7.getByTestId('pedirGaleria').count() === 0, '"Agora não" fecha o pedido sem abrir as fotos');
      await botaoGaleria.click();
      const [seletor] = await Promise.all([p7.waitForEvent('filechooser'), p7.getByRole('button', { name: 'Permitir' }).click()]);
      confere(!seletor.isMultiple(), '"Permitir" abre as fotos para escolher uma');
      await seletor.setFiles(path.join(__dirname, '..', 'public', 'icon-512.png'));
      await p7.getByTestId('lidoFoto').waitFor();
      confere(lidas.length === 1 && lidas[0].tipo === 'rotulo' && lidas[0].fazenda === '66666666-6666-4666-8666-666666666666' && lidas[0].imagem?.length > 100, 'a foto da galeria vai para a leitura da tabela');
      confere(await p7.locator('input[name=ingNome]').inputValue() === 'Núcleo da galeria' && await p7.locator('input[name=ing_pb]').inputValue() === '38', 'os números lidos da foto da galeria entram no formulário');
      await p7.screenshot({ path: path.join(FOTOS, '37-galeria-lido.png'), fullPage: true });
      // Da segunda vez em diante abre direto, sem perguntar de novo (também depois de fechar o app)
      await p7.reload();
      await botaoGaleria.waitFor();
      const [seletor2] = await Promise.all([p7.waitForEvent('filechooser'), botaoGaleria.click()]);
      confere(await p7.getByTestId('pedirGaleria').count() === 0 && !!seletor2, 'depois de permitir, abre as fotos direto');
      await ctx7.close();
    }

    console.log('28. RIP → TIP: quanto custou cada fase, separado');
    {
      const ctx7 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctx7.route(/supabase\.co/, (r) => r.abort());
      const p7 = await ctx7.newPage();
      p7.on('pageerror', (e) => erros.push(e.message));
      p7.on('dialog', (d) => d.accept());
      await p7.goto(URL);
      if (nuvemNoBuild) { await p7.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('77777777-7777-4777-8777-777777777777', 'dono@exemplo.com')); await p7.reload(); }
      await p7.getByRole('link', { name: 'Menu', exact: true }).click();
      await p7.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p7.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      await p7.goto(URL + '#/lotes');
      // Espera a tela Lotes: logo depois do exemplo o Início ainda pode estar na tela, com avisos que também citam o lote
      await p7.getByRole('heading', { name: 'Lotes', exact: true }).waitFor();
      await p7.locator('a.cartao', { hasText: 'Macho — 1º lote' }).click();
      await p7.getByRole('heading', { name: 'Macho — 1º lote' }).waitFor();
      confere(await p7.getByTestId('custoFases').count() === 0, 'lote que nunca mudou de fase não mostra o cartão das fases');
      await p7.getByRole('link', { name: 'Passar para TIP' }).click();
      await p7.locator('input[name=dataMudanca]').fill(dataExemplo('2026-11-10'));
      await p7.locator('input[name=pesoMudanca]').fill('232');
      await p7.getByTestId('custoFaseAtual').waitFor();
      const resumoRip = await p7.getByTestId('custoFaseAtual').innerText();
      confere(/Quanto a RIP custou/.test(resumoRip) && resumoRip.includes(`${brExemplo('2026-09-28')} a ${brExemplo('2026-11-10')}`), `na hora de passar, mostra quanto a RIP custou (${resumoRip.split('\n').slice(0, 2).join(' ')})`);
      const totalRip = Number((await p7.getByTestId('custoFaseAtualTotal').innerText()).replace(/[^\d]/g, ''));
      confere(totalRip > 0, `total da RIP R$ ${totalRip}`);
      const arrobaRip = (await p7.getByTestId('custoFaseAtualArroba').innerText()).trim();
      await p7.getByText('Exemplo carregado.').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
      await p7.getByTestId('custoFaseAtual').evaluate((e) => e.scrollIntoView({ block: 'end' }));
      await p7.screenshot({ path: path.join(FOTOS, '36-quanto-a-rip-custou.png') });
      await p7.getByRole('button', { name: 'Passar lote para TIP' }).click();
      await p7.getByTestId('custoFases').waitFor();
      const v7 = async (id) => Number((await p7.getByTestId(id).innerText()).replace(/[^\d,]/g, '').replace(',', '.'));
      const rip = await v7('custoFase-rip'), tip = await v7('custoFase-tip'), soma = await v7('custoFasesSoma');
      confere(rip === totalRip, `depois de passar, a RIP continua com o mesmo custo (R$ ${rip})`);
      confere(tip > 0, `a TIP tem os gastos dela (R$ ${tip})`);
      confere(Math.abs(rip + tip - soma) <= 1, `RIP + TIP = soma das fases (R$ ${soma})`);
      confere((await p7.getByTestId('faseArrobaGeral-rip').innerText()).trim() === arrobaRip, `custo da @ da RIP igual antes e depois de passar (${arrobaRip})`);
      const glg = await v7('gastoLoteGeral');
      confere(Math.abs(soma - glg) <= 1, `soma das fases bate com o gasto até hoje do lote (R$ ${glg})`);
      for (const k of ['faseDiariaGeral', 'faseArrobaGeral']) confere(await v7(`${k}-rip`) > 0 && await v7(`${k}-tip`) > 0, `${k} da RIP e da TIP`);
      confere(/RIP com a compra/.test(await p7.getByTestId('custoFasesCompra').innerText()), 'mostra a compra à parte e a RIP com a compra');
      await p7.getByRole('heading', { name: 'Quanto custou cada fase' }).evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await p7.screenshot({ path: path.join(FOTOS, '37-custo-das-fases.png') });
      await p7.getByTestId('custoFases').screenshot({ path: path.join(FOTOS, '38-custo-das-fases-detalhe.png') });
      // No fim do Resumo: PDF com todo o resumo do lote (cartões, nutrição, quanto sai, curva, fases e custo das fases)
      const ultimoBotao = await p7.locator('main > *').last().getAttribute('data-testid');
      confere(ultimoBotao === 'pdfResumoLote', `o botão do PDF é o último item do Resumo (${ultimoBotao})`);
      await p7.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
      await p7.getByRole('heading', { name: 'Outras opções do lote' }).evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await p7.screenshot({ path: path.join(FOTOS, '39-pdf-do-resumo-do-lote.png') });
      const pdfLote = await baixarPdfSim(p7, /^resumo-do-lote-macho-1-lote-\d{4}-\d{2}-\d{2}\.pdf$/, 'pdf-resumo-do-lote.pdf', 'pdfResumoLote');
      const txtLote = require('node:fs').readFileSync(pdfLote).toString('latin1');
      for (const f of ['Resumo do lote: Macho', 'Como o lote est', 'Dias para ganhar 1@', 'Quanto est', 'Curva de crescimento', 'Fases do lote', 'Quanto custou cada fase', 'Compra do gado']) {
        confere(txtLote.includes(f), `PDF do resumo do lote tem "${f}"`);
      }
      await p7.getByRole('radio', { name: 'Dinheiro' }).click();
      await p7.getByTestId('custoFases').waitFor();
      confere(true, 'a aba Dinheiro também mostra quanto custou cada fase');
      await ctx7.close();
    }

    console.log('28b. Revisão geral: venda por brinco, toque duplo, data futura, GPS em graus e o que o consultor vê');
    {
      const ctxR = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctxR.route(/supabase\.co/, (r) => r.abort());
      const pr = await ctxR.newPage();
      pr.on('pageerror', (e) => erros.push(e.message));
      pr.on('dialog', (d) => d.accept());
      await pr.goto(URL);
      if (nuvemNoBuild) { await pr.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('28282828-2828-4828-8828-282828282828', 'dono@exemplo.com')); await pr.reload(); }
      await pr.getByRole('link', { name: 'Menu', exact: true }).click();
      await pr.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await pr.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      const doBanco = (tabela) => pr.evaluate((t) => new Promise((ok, falha) => {
        const r = indexedDB.open('boiforte-exemplo');
        r.onsuccess = () => { const q = r.result.transaction(t).objectStore(t).getAll(); q.onsuccess = () => { r.result.close(); ok(q.result); }; q.onerror = () => falha(q.error); };
      }), tabela);
      const femeas = (await doBanco('lotes')).find((l) => l.nome.startsWith('Fêmea'));

      // Venda de 2 dos 8 animais, dizendo quais; o Salvar é tocado duas vezes seguidas (celular lento)
      await pr.goto(URL + `#/lotes/${femeas.id}?aba=dinheiro&acao=venda`);
      await pr.getByRole('button', { name: 'Marcar os brincos que saíram' }).click();
      await pr.getByRole('checkbox', { name: '101', exact: true }).check();
      await pr.getByRole('checkbox', { name: '102', exact: true }).check();
      confere(await pr.locator('input[name=saidaCab]').inputValue() === '2', 'venda por brinco: marcar os brincos já conta as cabeças');
      await pr.screenshot({ path: path.join(FOTOS, 'revisao-1-venda-por-brinco.png') });
      await pr.getByRole('button', { name: 'Salvar', exact: true }).evaluate((b) => { b.click(); b.click(); });
      await pr.locator('.toast', { hasText: 'Venda lançada.' }).waitFor();
      await pr.waitForTimeout(600);
      const vendasDoLote = (await doBanco('vendas')).filter((v) => v.loteId === femeas.id);
      const depois = (await doBanco('lotes')).find((l) => l.id === femeas.id);
      confere(vendasDoLote.length === 1 && depois.qtdCabecas === 6, `toque duplo no Salvar lança uma venda só (${vendasDoLote.length} venda, ${depois.qtdCabecas} cabeças no lote)`);
      await pr.goto(URL + `#/pesar/${femeas.id}`);
      await pr.getByLabel('Brinco 1', { exact: true }).waitFor();
      confere(await pr.getByLabel('Brinco 1', { exact: true }).inputValue() === '103' && (await pr.getByTestId('contaPesados').innerText()).includes('0'), 'quem foi vendido sai da lista da pesagem');

      // Pesagem com data que ainda não chegou
      const amanha = await pr.evaluate(() => { const d = new Date(Date.now() + 864e5); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); });
      await pr.getByLabel('Peso 1', { exact: true }).fill('260');
      await pr.locator('input[name=pesagemData]').fill(amanha);
      await pr.getByRole('button', { name: 'Salvar pesagem' }).click();
      await pr.locator('.toast', { hasText: 'ainda não chegou' }).waitFor();
      confere(await pr.getByLabel('Peso 1', { exact: true }).inputValue() === '260', 'pesagem com data futura é recusada e o peso digitado continua na tela');

      // GPS em graus, minutos e segundos (como vem no CAR e no aparelho de GPS)
      await pr.goto(URL + `#/fazenda/${femeas.propriedadeId}/documentos`);
      await pr.locator('summary', { hasText: 'Digitar as coordenadas' }).click();
      await pr.locator('input[name=lat]').fill('20°28\'11"S');
      await pr.locator('input[name=lon]').fill('54°37\'12"W');
      await pr.getByRole('button', { name: 'Salvar coordenadas' }).click();
      await pr.getByTestId('sede').waitFor();
      const sede = (await doBanco('propriedades')).find((x) => x.id === femeas.propriedadeId);
      confere(Math.abs(sede.lat + 20.46972) < 0.001 && Math.abs(sede.lon + 54.62) < 0.001, `coordenada em graus, minutos e segundos é lida inteira (${sede.lat}; ${sede.lon})`);

      // Consultor: só olha (o servidor também recusa; aqui é para ninguém digitar à toa)
      await pr.evaluate(() => new Promise((ok, falha) => {
        const r = indexedDB.open('boiforte-exemplo');
        r.onsuccess = () => {
          const t = r.result.transaction('sincEstado', 'readwrite');
          t.objectStore('sincEstado').put({ chave: 'fazenda', valor: { id: '00000000-0000-4000-8000-000000000002', nome: 'Fazenda Exemplo', papel: 'consultor' } });
          t.oncomplete = () => { r.result.close(); ok(); }; t.onerror = () => falha(t.error);
        };
      }));
      await pr.goto(URL + '#/fazenda');
      await pr.reload();
      await pr.getByRole('heading', { name: 'Fazenda Exemplo' }).waitFor();
      confere(!(await pr.getByRole('button', { name: 'Apagar fazenda' }).count()) && !(await pr.getByRole('button', { name: '+ Módulo' }).count()), 'consultor: a tela Fazenda não mostra apagar nem cadastrar');
      await pr.goto(URL + '#/sanidade');
      await pr.getByRole('heading', { name: 'Sanidade' }).first().waitFor();
      await pr.waitForTimeout(500);
      confere(!(await pr.getByTestId('sanLancar').count()), 'consultor: a Sanidade não mostra botão de lançar');
      await ctxR.close();
    }

    console.log('29. Endereço com número errado e gravação recusada: a pessoa sempre vê um aviso (nada de tela branca ou silêncio)');
    {
      const ctx8 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctx8.route(/supabase\.co/, (r) => r.abort());
      const p8 = await ctx8.newPage();
      const erros8 = []; // aqui o erro da gravação recusada é esperado: fica fora da conta do fim
      p8.on('pageerror', (e) => erros8.push(e.message));
      p8.on('dialog', (d) => d.accept());
      await p8.goto(URL);
      if (nuvemNoBuild) { await p8.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('88888888-8888-4888-8888-888888888888', 'dono@exemplo.com')); await p8.reload(); }
      await p8.getByRole('link', { name: 'Menu', exact: true }).click();
      await p8.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p8.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor();
      // link cortado ou digitado errado: antes o app inteiro sumia (tela branca, sem a barra de baixo)
      for (const [rota, texto] of [['lotes/abc', 'Lote não encontrado.'], ['lotes/abc/fase', 'Lote não encontrado.'], ['pasto/piquete/abc', 'Piquete não encontrado.'], ['rastreabilidade/gta/abc', 'GTA não encontrada.']]) {
        await p8.goto(URL + '#/' + rota);
        await p8.reload();
        await p8.getByText(texto).waitFor({ timeout: 8000 }).catch(() => {});
        confere(await p8.getByText(texto).count() > 0 && await p8.locator('nav.baixo').count() === 1, `/${rota} mostra "${texto}" e a barra de baixo`);
      }
      for (const rota of ['funcionarios/abc', 'anotacoes/abc']) {
        await p8.goto(URL + '#/' + rota);
        await p8.reload();
        await p8.locator('nav.baixo').waitFor({ timeout: 8000 }).catch(() => {});
        confere(await p8.locator('nav.baixo').count() === 1 && await p8.getByTestId('erroNaTela').count() === 0, `/${rota} abre sem tela branca`);
      }
      confere(erros8.length === 0, 'endereço errado não dá erro de JavaScript' + (erros8.length ? ': ' + erros8.join(' | ') : ''));
      // gravação que a validação do banco recusa, num botão sem aviso próprio: antes nada aparecia
      await p8.goto(URL + '#/financeiro?aba=fixos');
      await p8.getByRole('button', { name: /Salvar custo fixo/ }).waitFor();
      const campos = p8.locator('main input');
      await campos.nth(0).fill('Arrendamento');
      await campos.nth(1).fill('200000000');
      await p8.getByRole('button', { name: /Salvar custo fixo/ }).click();
      await p8.locator('.toast.erro').waitFor({ timeout: 8000 }).catch(() => {});
      const aviso = await p8.locator('.toast.erro').innerText().catch(() => '');
      confere(/fora do limite/.test(aviso), `gravação recusada aparece no aviso (${aviso.replace(/\s+/g, ' ').trim()})`);
      await p8.screenshot({ path: path.join(FOTOS, '40-gravacao-recusada.png') });
      // campo de R$: "3.000" é três mil (decisão do Luiz em 2026-12-10); antes gravava R$ 3,00
      await campos.nth(1).fill('3.000');
      await p8.getByRole('button', { name: /Salvar custo fixo/ }).click();
      await p8.getByText(/R\$\s3\.000,00\/mês/).first().waitFor({ timeout: 8000 }).catch(() => {});
      confere(await p8.getByText(/R\$\s3\.000,00\/mês/).count() > 0, 'custo fixo "3.000" grava R$ 3.000,00 por mês');
      // fórmula em kg com 1.400 kg de um ingrediente: abrir e só tocar em Salvar não pode mudar a quantidade
      // (o campo vinha "1.400" e era lido como 1,4 kg)
      await p8.goto(URL + '#/nutricao');
      await p8.getByRole('heading', { name: 'Nutrição' }).waitFor();
      const fid = await p8.evaluate(async () => {
        const d = await new Promise((ok, f) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => ok(r.result); r.onerror = f; });
        const ings = await new Promise((ok) => { const q = d.transaction('ingredientes').objectStore('ingredientes').getAll(); q.onsuccess = () => ok(q.result); });
        const f = { gid: crypto.randomUUID(), nome: 'Batida de 2 t', tipo: 'confinamento', fase: 'tip', unidade: 'kg', modo: 'batida', consumoPctPV: 0.022,
          itens: [{ ingredienteId: ings[0].id, qtd: 1400 }, { ingredienteId: ings[1].id, qtd: 600 }], criadoEm: Date.now() };
        return await new Promise((ok) => { const q = d.transaction('formulas', 'readwrite').objectStore('formulas').add(f); q.onsuccess = () => ok(q.result); });
      });
      await p8.goto(URL + '#/nutricao/formula/' + fid);
      await p8.reload();
      await p8.locator('main input').nth(1).waitFor();
      // a fórmula chega do banco logo depois que a tela abre: espera o campo ser preenchido (sem waitForFunction: CSP)
      let qtdCampo = '';
      for (let i = 0; i < 40 && !(qtdCampo = await p8.locator('main input').nth(1).inputValue()); i++) await p8.waitForTimeout(100);
      confere(qtdCampo === '1400', `fórmula em kg abre com 1400 no campo (${qtdCampo})`);
      await p8.getByRole('button', { name: /Salvar/ }).first().click();
      await p8.getByText('Fórmula salva').first().waitFor({ timeout: 8000 }).catch(() => {});
      const itens = await p8.evaluate(async (id) => {
        const d = await new Promise((ok, f) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => ok(r.result); r.onerror = f; });
        return await new Promise((ok) => { const q = d.transaction('formulas').objectStore('formulas').get(id); q.onsuccess = () => ok(q.result.itens.map((i) => i.qtd)); });
      }, fid);
      confere(itens[0] === 1400 && itens[1] === 600, `salvar sem mexer mantém 1400 kg e 600 kg (${itens.join(' e ')})`);
      await ctx8.close();
    }

    // 30. Acrescentar animais ao lote (pedido do Luiz, 11/12/2026): cabeças, peso juntado, compra dos novos e os gastos antes × depois
    {
      console.log('30. Acrescentar animais ao lote: compra dos novos e os gastos antes × depois');
      const ctx9 = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', acceptDownloads: true });
      await ctx9.route(/supabase\.co/, (r) => r.abort());
      const p9 = await ctx9.newPage();
      p9.on('pageerror', (e) => erros.push(e.message));
      p9.on('dialog', (d) => d.accept());
      await p9.goto(URL);
      if (nuvemNoBuild) { await p9.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('99999999-9999-4999-8999-999999999999', 'dono@exemplo.com')); await p9.reload(); }
      await p9.getByRole('link', { name: 'Menu', exact: true }).click();
      await p9.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await p9.getByText('Macho — 1º lote', { exact: true }).first().waitFor();
      const machos = await p9.evaluate(() => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('lotes').objectStore('lotes').getAll(); t.onsuccess = () => ok(t.result.find((l) => l.nome.startsWith('Macho')).id); }; }));
      await p9.goto(URL + '#/lotes/' + machos);
      await p9.getByTestId('acrescentarAnimais').click();
      await p9.getByRole('heading', { name: 'Acrescentar animais' }).waitFor();
      await p9.locator('input[name=entradaCab]').fill('10');
      await p9.locator('input[name=entradaPeso]').fill('180');
      await p9.locator('input[name=entradaPreco]').fill('2800');
      await p9.locator('input[name=entradaFrete]').fill('500');
      await p9.locator('input[name=entradaOrigem]').fill('Leilão Campo Grande');
      await p9.getByTestId('entradaPesoJuntado').waitFor();
      const juntado = await p9.getByTestId('entradaPesoJuntado').innerText();
      confere(/^2\d\d(,\d)? kg$/.test(juntado), `prévia do peso do lote juntado (${juntado})`);
      confere((await p9.getByTestId('entradaTotalCompra').innerText()).includes('28.500,00'), 'total da compra dos novos: 10 × 2.800 + 500 de frete');
      await p9.screenshot({ path: path.join(FOTOS, '41-acrescentar-animais.png'), fullPage: true });
      await p9.getByTestId('salvarEntrada').click();
      await p9.getByTestId('entradasDoLote').waitFor({ timeout: 10000 });
      confere(await p9.getByText(/40 cab \(\+10 acrescentadas\)/).count() > 0, 'lote passa a ter 40 cabeças (+10 acrescentadas)');
      await p9.getByTestId('antesDepois').waitFor({ timeout: 10000 });
      confere(await p9.getByTestId('grupo-comeco').count() === 1 && await p9.getByTestId('grupo-novo').count() === 1, 'antes × depois: os 30 do começo e os 10 novos, cada um com o custo por cabeça');
      confere((await p9.getByTestId('grupo-novo').innerText()).match(/compra R\$\s2\.850/) != null, 'compra por cabeça dos novos: (28.000 + 500) ÷ 10');
      confere((await p9.getByTestId('diasArroba').innerText()) !== 'Sem ganho', 'o peso mais leve dos novos não vira perda de peso no GMD');
      const pes = await p9.evaluate((id) => new Promise((ok) => { const r = indexedDB.open(localStorage.getItem('boiforte-modo-exemplo') === '1' ? 'boiforte-exemplo' : 'boiforte'); r.onsuccess = () => { const t = r.result.transaction('pesagens').objectStore('pesagens').getAll(); t.onsuccess = () => ok(t.result.filter((x) => x.loteId === id && (x.obs || '').startsWith('Entrada de 10'))); }; }), machos);
      confere(pes.length === 1 && pes[0].qtdPesada === 40, 'pesagem do lote juntado gravada com 40 cabeças');
      await p9.getByTestId('entradasDoLote').scrollIntoViewIfNeeded();
      await p9.screenshot({ path: path.join(FOTOS, '42-lote-com-entrada.png'), fullPage: true });
      await baixarPdfSim(p9, /resumo-do-lote/, '42-resumo-com-entrada.pdf', 'pdfResumoLote');
      // Dinheiro do lote: a compra do começo continua com as 30 cabeças do começo
      await p9.goto(URL + '#/lotes/' + machos + '?aba=dinheiro&acao=compra');
      await p9.getByText('Compra do lote').first().waitFor();
      confere(await p9.getByText(/(Só as|Vale para as) 30 cabeças do começo/).count() > 0, 'compra do lote fica só com as cabeças do começo');
      // desfazer a entrada: as cabeças saem do lote
      await p9.goto(URL + '#/lotes/' + machos);
      await p9.getByTestId('desfazerEntrada').click();
      await p9.getByTestId('entradasDoLote').waitFor({ state: 'detached', timeout: 10000 });
      confere(await p9.getByText(/· 30 cab ·/).count() > 0, 'desfazer a entrada volta o lote para 30 cabeças');
      await ctx9.close();
    }

    // 31. LGPD e termos (pedido do Luiz, 14/12/2026): aviso de cookies, aceite guardado no servidor, textos, meus dados e assinatura
    if (nuvemNoBuild) {
      console.log('31. Termos, privacidade e assinatura: aviso de cookies, aceite obrigatório, meus dados e teste grátis');
      const PASTA_LGPD = '/mnt/project-files/lgpd-termos';
      const fsx = require('node:fs');
      const guardarPrint = fsx.existsSync('/mnt/project-files') ? (n) => { mkdirSync(PASTA_LGPD, { recursive: true }); return path.join(PASTA_LGPD, n); } : (n) => path.join(FOTOS, n);
      const cx = await novoCelularSemTermos({ ...devices['Pixel 7'], locale: 'pt-BR', acceptDownloads: true });
      await cx.route(/supabase\.co/, (r) => r.abort());
      const pl = await cx.newPage();
      pl.on('pageerror', (e) => erros.push(e.message));
      const json = (body) => (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

      // Tela de entrada: aviso de cookies e os termos à vista antes de entrar
      await pl.goto(URL);
      await pl.getByTestId('avisoCookies').waitFor();
      confere(await pl.getByTestId('legalEntrada').getByRole('link', { name: /Política de Privacidade/ }).count() === 1, 'a tela de entrada mostra os termos e a política de privacidade');
      await pl.screenshot({ path: guardarPrint('01-entrada-aviso-cookies.png') });
      await pl.getByTestId('avisoCookies').getByRole('button', { name: 'Saiba mais' }).click();
      await pl.getByTestId('doc-cookies').waitFor();
      confere(await pl.getByTestId('doc-cookies').getByText(/não usamos cookies de propaganda/i).count() > 0, 'Saiba mais abre o Aviso de Cookies');
      await pl.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click();
      await pl.getByTestId('avisoCookies').getByRole('button', { name: 'Entendi' }).click();
      await pl.reload();
      await pl.getByTestId('legalEntrada').waitFor();
      confere(!(await pl.getByTestId('avisoCookies').count()), 'depois do Entendi, o aviso de cookies não volta');
      await pl.getByTestId('legalEntrada').getByRole('link', { name: /Política de Privacidade/ }).click();
      await pl.getByTestId('doc-privacidade').waitFor();
      const priv = await pl.getByTestId('doc-privacidade').innerText();
      confere(priv.includes('Dhyan Carlos Antônio da Silva') && priv.includes('Gurupi') && priv.includes('boiforteapp@gmail.com'), 'a política diz quem cuida dos dados, o endereço e o e-mail');
      confere(!priv.includes('{{') && !priv.includes('a preencher: razão'), 'nenhum campo da política ficou sem preencher');
      await pl.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click();

      // Entrou: antes de abrir o app, aceita os termos. O aceite vai para o servidor (versão e hora do celular).
      let aceiteEnviado = null;
      await pl.route(/\/rest\/v1\/rpc\/meu_aceite/, json({ vigente: VERSAO_LEGAL, versao: null, aceito_em: null }));
      await pl.route(/\/rest\/v1\/rpc\/aceitar_termos/, (r) => { aceiteEnviado = r.request().postDataJSON(); return json({ versao: VERSAO_LEGAL, teste_ate: new Date(Date.now() + 30 * 86400000).toISOString() })(r); });
      await pl.route(/\/rest\/v1\/rpc\/registrar_acesso/, json(null));
      await pl.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('abababab-abab-4bab-8bab-abababababab', 'novo@exemplo.com'));
      await pl.reload();
      await pl.getByTestId('aceitarTermos').waitFor();
      confere(!(await pl.locator('nav.baixo').count()), 'sem aceitar, o app não abre');
      const botaoAceitar = pl.getByRole('button', { name: 'Aceitar e continuar' });
      confere(await botaoAceitar.isDisabled(), 'Aceitar só libera depois de marcar a caixa (nada vem marcado)');
      await pl.screenshot({ path: guardarPrint('02-aceitar-termos.png'), fullPage: true });
      await pl.getByTestId('aceitarTermos').getByRole('link', { name: /Termos de Serviço/ }).click();
      await pl.getByTestId('doc-termos-de-servico').waitFor();
      const ts = await pl.getByTestId('doc-termos-de-servico').innerText();
      confere(/R\$\s39,90/.test(ts) && /R\$\s89,90/.test(ts) && /R\$\s14,90/.test(ts), 'Termos de Serviço com os preços do Básico, do Pro e da pessoa a mais');
      confere(ts.includes('30 dias') && /7 dias/.test(ts), 'Termos de Serviço com os 30 dias grátis e o aviso de 7 dias antes da renovação');
      await pl.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click();
      await pl.getByTestId('caixaAceite').locator('input').check();
      await botaoAceitar.click();
      await pl.getByText('Bem-vindo ao BoiForteApp').waitFor();
      confere(aceiteEnviado?.p_versao === VERSAO_LEGAL && !!aceiteEnviado?.p_no_celular_em, `o aceite foi para o servidor com a versão ${VERSAO_LEGAL}`);
      const guardado = await pl.evaluate(() => JSON.parse(localStorage.getItem('boiforte-termos-aceitos') ?? '[]'));
      confere(guardado.some((x) => x.usuario === 'abababab-abab-4bab-8bab-abababababab' && x.enviado), 'o celular lembra o aceite (abre sem internet)');
      await pl.reload();
      await pl.getByText('Bem-vindo ao BoiForteApp').waitFor();
      confere(!(await pl.getByTestId('aceitarTermos').count()), 'quem já aceitou não precisa aceitar de novo');

      // Teste grátis: aviso no Início 7 dias antes do fim, e a tela Minha assinatura
      const fimTeste = new Date(Date.now() + 5 * 86400000).toISOString();
      let avisoRegistrado = null;
      // (a forma de pagamento já foi cadastrada no começo do teste: a tela desse cadastro é testada na parte 36)
      await pl.route(/\/rest\/v1\/rpc\/minha_assinatura/, json({ situacao: 'teste', plano: null, teste_inicio: new Date().toISOString(), teste_ate: fimTeste, renovacao_automatica: false, vale: true, coberta_por: null,
        plano_escolhido: 'basico', prazo_escolhido: 'm24', forma_pagamento: 'cartao', pagamento_configurado_em: new Date().toISOString(), pela_asaas: true, tem_cadastro: true, cartao_final: '1111', fazendas_paradas: [],
        contratacao: { tipo: 'assinatura', plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao', valor: 39.9, valor_mes: 39.9, valor_sem_contrato: 59.9, primeiro_vencimento: fimTeste.slice(0, 10), contrato_inicio: null, contrato_ate: null },
        agora: new Date().toISOString() }));
      await pl.route(/\/rest\/v1\/rpc\/registrar_aviso_assinatura/, (r) => { avisoRegistrado = r.request().postDataJSON(); return json(null)(r); });
      await pl.reload();
      await pl.getByTestId('avisoAssinatura').waitFor();
      confere(/Seu teste grátis termina em 5 dias/.test(await pl.getByTestId('avisoAssinatura').innerText()), 'o Início avisa 5 dias antes do fim do teste');
      confere(/começa o plano Básico/.test(await pl.getByTestId('avisoAssinatura').innerText()), 'o aviso diz o plano que começa no fim do teste');
      await pl.waitForTimeout(500);
      confere(avisoRegistrado?.p_tipo === 'fim_teste', 'o aviso mostrado fica registrado no servidor (prova de que avisamos)');
      await pl.screenshot({ path: guardarPrint('03-aviso-fim-do-teste.png') });
      await pl.getByTestId('avisoAssinatura').click();
      await pl.getByTestId('situacaoAssinatura').waitFor();
      confere(/faltam 5 dias/.test(await pl.getByTestId('situacaoAssinatura').innerText()), 'Minha assinatura mostra os dias que faltam do teste');
      confere(await pl.getByText('R$ 39,90', { exact: false }).count() > 0 && await pl.getByText('R$ 89,90', { exact: false }).count() > 0, 'Minha assinatura mostra os planos com os preços');
      await pl.screenshot({ path: guardarPrint('04-minha-assinatura.png'), fullPage: true });
      // Contrato de 24 meses no meio: a tela mostra até quando vai e quanto custa sair (conta do servidor)
      await pl.unroute(/\/rest\/v1\/rpc\/minha_assinatura/);
      const ini = new Date(Date.now() - 170 * 86400000);
      await pl.route(/\/rest\/v1\/rpc\/minha_assinatura/, json({ situacao: 'ativa', plano: 'basico', valor_mensal: 39.9, valor_sem_contrato: 59.9, meses_contrato: 24,
        contrato_inicio: ini.toISOString(), contrato_ate: new Date(ini.getTime() + 730 * 86400000).toISOString(), pago_ate: new Date(Date.now() + 15 * 86400000).toISOString(),
        primeira_cobranca_em: ini.toISOString(), renovacao_automatica: true, custo_saida: 90, vai_cobrar: true, vale: true, coberta_por: null, agora: new Date().toISOString() }));
      await pl.reload();
      await pl.getByTestId('cartaoContrato').waitFor();
      confere(/contrato de 24 meses/.test(await pl.getByTestId('situacaoAssinatura').innerText()), 'Minha assinatura mostra o contrato de 24 meses');
      confere(/R\$\s90,00/.test(await pl.getByTestId('custoSaida').innerText()), 'mostra quanto custa sair do contrato hoje');
      confere(await pl.getByTestId('plano-basico').getByText('Contrato de 12 meses').count() === 1, 'cada plano mostra mês a mês, 12 e 24 meses');
      await pl.screenshot({ path: guardarPrint('04b-contrato-24-meses.png'), fullPage: true });

      // Menu › Termos e políticas
      await pl.getByRole('link', { name: 'Menu', exact: true }).click();
      await pl.getByTestId('menu-legal').click();
      await pl.getByTestId('abrir-reembolso').waitFor();
      confere(await pl.getByTestId('meuAceite').count() === 1, 'a lista dos termos mostra quando a conta aceitou');
      await pl.screenshot({ path: guardarPrint('05-termos-e-politicas.png'), fullPage: true });
      await pl.getByTestId('abrir-reembolso').click();
      await pl.getByTestId('doc-reembolso').waitFor();
      confere(/7 dias/.test(await pl.getByTestId('doc-reembolso').innerText()), 'Política de Reembolso com o direito de desistir em 7 dias');
      await pl.screenshot({ path: guardarPrint('06-politica-de-reembolso.png') });

      // Menu › Meus dados: ver o que o servidor guarda e fazer um pedido com protocolo
      await pl.route(/\/rest\/v1\/rpc\/minhas_solicitacoes/, json([]));
      await pl.route(/\/rest\/v1\/rpc\/meus_dados/, json({ conta: { email: 'novo@exemplo.com', criada_em: new Date().toISOString() }, fazendas: [], assinatura: { situacao: 'teste' }, aceites: [{ versao: VERSAO_LEGAL, aceito_em: new Date().toISOString(), ip: '177.10.20.30' }], acessos_ultimos_6_meses: 3 }));
      let pedido = null;
      await pl.route(/\/rest\/v1\/rpc\/fazer_solicitacao/, (r) => { pedido = r.request().postDataJSON(); return json({ protocolo: 'BF-261214-AB12C', prazo: new Date(Date.now() + 15 * 86400000).toISOString(), dentro_do_prazo: null })(r); });
      await pl.getByRole('link', { name: 'Menu', exact: true }).click();
      await pl.getByTestId('menu-privacidade').click();
      await pl.getByTestId('cartaoMeusDados').getByRole('button', { name: 'Ver agora' }).click();
      const noServidor = await pl.getByText('IP 177.10.20.30', { exact: false }).waitFor({ timeout: 10000 }).then(() => true, () => false);
      confere(noServidor, 'Meus dados mostra o aceite guardado no servidor, com o IP');
      await pl.locator('select[name=tipoPedido]').selectOption('correcao');
      await pl.locator('textarea[name=descricaoPedido]').fill('Meu nome está escrito errado.');
      await pl.getByRole('button', { name: 'Enviar pedido' }).click();
      await pl.getByTestId('protocolo').waitFor();
      confere(pedido?.p_tipo === 'correcao' && pedido?.p_descricao === 'Meu nome está escrito errado.', 'o pedido de correção vai para o servidor');
      confere((await pl.getByTestId('protocolo').innerText()).includes('BF-261214-AB12C'), 'a pessoa recebe o número de protocolo');
      confere(/Supabase/.test(await pl.getByTestId('fornecedores').innerText()) && /Anthropic/.test(await pl.getByTestId('fornecedores').innerText()), 'Meus dados lista com quem compartilhamos (a política manda olhar aqui)');
      await pl.screenshot({ path: guardarPrint('07-meus-dados.png'), fullPage: true });
      await cx.close();

      // Páginas públicas (para a loja do Google e da Apple e para quem não tem o app)
      const cw = await novoCelularSemTermos({ ...devices['Pixel 7'], locale: 'pt-BR' });
      const pw = await cw.newPage();
      for (const [pag, txt] of [['privacidade.html', 'Política de Privacidade'], ['termos.html', 'Termos de Uso'], ['termos-de-servico.html', 'Termos de Serviço'], ['reembolso.html', 'Reembolso'], ['cookies.html', 'Cookies'], ['excluir-conta.html', 'conta']]) {
        const resp = await pw.goto(URL + pag);
        confere(resp?.ok() && (await pw.locator('h1').first().innerText()).includes(txt), `página pública ${pag}`);
      }
      await pw.goto(URL + 'privacidade.html');
      await pw.screenshot({ path: guardarPrint('08-pagina-publica-privacidade.png') });
      await cw.close();
    }

    if (nuvemNoBuild) {
      console.log('32. Depois de entrar num celular vazio: o app oferece baixar a fazenda que já está na nuvem');
      const PASTA_OF = '/mnt/project-files/baixar-fazenda-ao-entrar';
      const fso = require('node:fs');
      const printOf = fso.existsSync('/mnt/project-files') ? (n) => { mkdirSync(PASTA_OF, { recursive: true }); return path.join(PASTA_OF, n); } : (n) => path.join(FOTOS, n);
      const jsonOf = (body) => (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
      const novoCelular = async () => {
        const c = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
        await c.route(/supabase\.co/, (r) => (r.request().method() === 'OPTIONS'
          ? r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' } })
          : r.abort()));
        await c.route(/\/rest\/v1\/rpc\/tenho_senha/, jsonOf(true));
        await c.route(/\/rest\/v1\/rpc\/minhas_fazendas/, jsonOf([{ fazenda_id: 'f0000000-0000-4000-8000-000000000001', nome: 'Chácara Teste', papel: 'dono' }]));
        await c.route(/\/rest\/v1\/rpc\/baixar_alteracoes/, jsonOf([]));
        await c.route(/\/rest\/v1\/rpc\/enviar_alteracoes/, jsonOf([]));
        // a sessão entra antes do aceite pré-marcado (o newContext de teste só marca o aceite de quem já está na sessão)
        await c.addInitScript(([v, versao]) => {
          if (localStorage.getItem('boiforte-sessao')) return;
          localStorage.setItem('boiforte-sessao', v);
          localStorage.setItem('boiforte-termos-aceitos', JSON.stringify([{ usuario: '44444444-4444-4444-8444-444444444444', versao, em: new Date().toISOString(), enviado: true }]));
        }, [sessaoFalsa('44444444-4444-4444-8444-444444444444', 'dono@exemplo.com'), VERSAO_LEGAL]);
        const p = await c.newPage();
        p.on('pageerror', (e) => erros.push(e.message));
        p.on('dialog', (d) => d.accept());
        return [c, p];
      };
      // 1) celular vazio: pergunta; "Agora não" não pergunta de novo
      let [co, po] = await novoCelular();
      await po.goto(URL);
      await po.getByTestId('oferecerFazenda').waitFor({ timeout: 10000 });
      confere((await po.getByTestId('oferecerFazenda').innerText()).includes('Chácara Teste'), 'celular vazio: o app mostra a fazenda que a conta já tem na nuvem');
      await po.screenshot({ path: printOf('1-pergunta-baixar-fazenda.png') });
      await po.getByRole('button', { name: 'Agora não' }).click();
      await po.reload();
      await po.locator('header.topo h1').waitFor();
      await po.waitForTimeout(1500);
      confere(!(await po.getByTestId('oferecerFazenda').count()), '"Agora não": não pergunta de novo neste celular');
      confere(!(await po.getByTestId('perguntarExemplo').count()), 'conta com fazenda na nuvem: não pergunta do exemplo (oferece a fazenda)');
      // celular com dados: não pergunta (nada daqui é trocado)
      await po.evaluate(() => localStorage.removeItem('boiforte-oferta-fazenda'));
      await po.evaluate(() => new Promise((ok, falha) => {
        const r = indexedDB.open('boiforte');
        r.onsuccess = () => {
          const t = r.result.transaction('propriedades', 'readwrite');
          t.objectStore('propriedades').add({ gid: crypto.randomUUID(), nome: 'Sítio do celular', criadoEm: Date.now() });
          t.oncomplete = () => { r.result.close(); ok(); }; t.onerror = () => falha(t.error);
        };
      }));
      await po.reload();
      await po.locator('header.topo h1').waitFor();
      await po.waitForTimeout(1500);
      confere(!(await po.getByTestId('oferecerFazenda').count()), 'celular com dados: não pergunta (os dados daqui não são trocados)');
      await co.close();
      // 2) baixar: liga o celular à fazenda
      [co, po] = await novoCelular();
      await po.goto(URL);
      await po.getByTestId('oferecerFazenda').getByRole('button', { name: 'Baixar minha fazenda' }).click();
      await po.getByText('Pronto: dados da fazenda Chácara Teste baixados.').waitFor({ timeout: 10000 });
      confere(!(await po.getByTestId('oferecerFazenda').count()), 'Baixar minha fazenda: baixa e fecha a pergunta');
      await po.screenshot({ path: printOf('2-fazenda-baixada.png') });
      await po.goto(URL + '#/nuvem');
      await po.getByText('Chácara Teste').first().waitFor();
      confere(true, 'o celular fica ligado à fazenda da nuvem');
      await co.close();
    }

    // 33. Suporte e ajuda (pedido do Luiz, 14/12/2026): a dúvida leva ao ponto certo do vídeo, "?" em toda tela, contato
    {
      console.log('33. Suporte e ajuda: dúvida → ponto certo do vídeo, ajuda de cada tela e contato');
      const ctxS = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await ctxS.route(/supabase\.co/, (r) => r.abort());
      const pS = await ctxS.newPage();
      pS.on('pageerror', (e) => erros.push(e.message));
      pS.on('dialog', (d) => d.accept());
      await pS.goto(URL);
      if (nuvemNoBuild) {
        // na tela de entrada: ajuda para quem não consegue entrar (sem IA, que precisa estar dentro)
        await pS.getByTestId('ajudaEntrar').click();
        confere((await pS.getByTestId('ajudaEntrar').getByTestId('suporteWhatsApp').getAttribute('href') || '').startsWith('https://wa.me/5563984484457?text='), 'entrada: "Precisa de ajuda para entrar?" com WhatsApp do suporte');
        confere(await pS.getByTestId('ajudaEntrar').getByTestId('suporteIA').count() === 0, 'entrada: sem o botão da IA (precisa estar dentro do app)');
        await pS.evaluate((v) => localStorage.setItem('boiforte-sessao', v), sessaoFalsa('31313131-3131-4131-8131-313131313131', 'dono@exemplo.com'));
        await pS.reload();
      }
      // "?" do Início abre a ajuda desta tela, no passo que explica o Início
      await pS.getByTestId('ajudaTela').click();
      await pS.getByRole('heading', { name: 'Ajuda desta tela' }).waitFor();
      confere(await pS.getByTestId('videoAjuda').getAttribute('data-video') === 'comecar' && await pS.getByTestId('passo-inicio').getAttribute('aria-current') === 'step', '"?" do Início abre o vídeo Começar no passo do Início');
      // "?" da tela Pesar
      await pS.goto(URL + '#/pesar');
      await pS.getByTestId('ajudaTela').click();
      await pS.getByRole('heading', { name: 'Ajuda desta tela' }).waitFor();
      confere(await pS.getByTestId('videoAjuda').getAttribute('data-video') === 'pesar' && await pS.getByTestId('passo-lote').getAttribute('aria-current') === 'step', '"?" da tela Pesar abre o vídeo de pesagem no passo certo');
      confere(await pS.getByTestId('ajudaTela').count() === 0, 'na própria tela de Suporte o "?" não aparece');
      // pelo Menu: cartão no topo
      await pS.getByRole('link', { name: 'Menu', exact: true }).click();
      await pS.getByTestId('cartaoSuporte').click();
      await pS.getByRole('heading', { name: 'Suporte e ajuda' }).waitFor();
      confere(await pS.getByTestId('videoAjuda').count() === 0 && await pS.locator('[data-testid^="video-"]').count() === 11, 'Suporte pelo Menu: lista com os 11 vídeos passo a passo');
      // contato
      const whats = await pS.getByTestId('suporteWhatsApp').getAttribute('href');
      confere(whats.startsWith('https://wa.me/5563984484457?text='), 'WhatsApp do suporte: (63) 98448-4457');
      confere(await pS.getByTestId('suporteLigar').getAttribute('href') === 'tel:+5563984484457' && (await pS.getByTestId('suporteLigar').innerText()).includes('(63) 98448-4457'), 'Ligar para o suporte');
      confere((await pS.getByTestId('suporteEmail').getAttribute('href')).startsWith('mailto:boiforteapp@gmail.com?subject='), 'e-mail do suporte: boiforteapp@gmail.com');
      // a dúvida (escrita ou falada) leva à resposta e ao ponto certo do vídeo
      await pS.locator('input[name=duvidaSuporte]').fill('pesei o lote todo junto na balança');
      await pS.getByTestId('respostasSuporte').waitFor();
      confere(await pS.getByTestId('respostasSuporte').locator('details').first().getAttribute('data-testid') === 'duvida-loteTodo', 'dúvida "pesei o lote todo junto na balança" acha a resposta certa');
      confere(decodeURIComponent(await pS.getByTestId('suporteWhatsApp').getAttribute('href')).includes('Minha dúvida: pesei o lote todo junto na balança'), 'a mensagem do WhatsApp já vai com a dúvida escrita');
      await pS.screenshot({ path: path.join(FOTOS, '43-suporte-duvida.png'), fullPage: true });
      const tempoPasso = await pS.getByTestId('verVideo-loteTodo').innerText();
      await pS.getByTestId('verVideo-loteTodo').click();
      await pS.getByTestId('videoAjuda').waitFor();
      confere(await pS.getByTestId('videoAjuda').getAttribute('data-video') === 'pesar' && await pS.getByTestId('passo-todo').getAttribute('aria-current') === 'step', `"Ver no vídeo (${tempoPasso.replace(/^\D+/, '')}" abre o vídeo de pesagem no passo "Lote todo"`);
      // com o vídeo: começa no segundo do passo; sem (navegador sem H.264 ou sem internet): aviso e o passo a passo escrito
      const mp4 = await pS.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.4D401F"') !== '');
      const [m, s] = tempoPasso.match(/(\d+):(\d\d)/).slice(1).map(Number);
      if (mp4) {
        let seg = 0;
        for (let i = 0; i < 40 && seg < m * 60 + s; i++) { await pS.waitForTimeout(250); seg = await pS.locator('video').evaluate((v) => v.currentTime); }
        confere(seg >= m * 60 + s, `vídeo começa no segundo do passo (${seg.toFixed(1)} s)`);
      } else {
        await pS.getByTestId('videoSemInternet').waitFor({ timeout: 10000 });
        confere(await pS.getByTestId('passo-todo').getAttribute('aria-current') === 'step', 'sem o vídeo: aviso e o passo pedido continua marcado no passo a passo escrito');
      }
      await pS.screenshot({ path: path.join(FOTOS, '44-suporte-video.png'), fullPage: true });
      // tocar em outro passo marca ele
      await pS.getByTestId('passo-umaum').click();
      confere(await pS.getByTestId('passo-umaum').getAttribute('aria-current') === 'step', 'tocar num passo marca ele (e o vídeo vai para lá)');
      // sem resposta pronta: sugere outras palavras, a IA e o contato
      await pS.locator('input[name=duvidaSuporte]').fill('xyzqwk');
      await pS.getByTestId('suporteNadaAchado').waitFor();
      confere(true, 'dúvida sem resposta pronta: sugere outras palavras, a IA ou falar com a gente');
      // pergunta à IA: o Consultor abre com a dúvida já escrita
      await pS.locator('input[name=duvidaSuporte]').fill('como mudo o gado de piquete');
      await pS.getByTestId('suporteIA').click();
      await pS.getByRole('heading', { name: 'BoiForteApp Consultor' }).waitFor();
      confere(await pS.locator('textarea[name=perguntaConsultor]').inputValue() === 'como mudo o gado de piquete', '"Perguntar à IA" abre o Consultor com a dúvida já escrita');
      await ctxS.close();
    }

    // 34. Painel do administrador (pedido do Luiz, 20/12/2026): todas as contas e os planos, só para o administrador
    if (nuvemNoBuild) {
      console.log('34. Painel do administrador: contas e planos, filtro, busca, mudar plano; quem não é administrador não vê');
      const PASTA_ADM = '/mnt/project-files/painel-admin';
      const fsa = require('node:fs');
      const printAdm = fsa.existsSync('/mnt/project-files') ? (n) => { mkdirSync(PASTA_ADM, { recursive: true }); return path.join(PASTA_ADM, n); } : (n) => path.join(FOTOS, n);
      const cors = { 'Access-Control-Allow-Origin': '*' };
      const jsonA = (body, status = 200) => (r) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      const dia = (n) => new Date(Date.now() + n * 86400000).toISOString();
      const faz = (p) => ({ id: 'f1', nome: 'Fazenda', papel: 'dono', pausado: false, plano: 'basico', usuarios_extras: 0, limite: 2, pessoas: 1, dono: null, fotos_mes: 0, cota_foto: 0, registros: 120, ...p });
      const contaA = (p) => ({ nome: null, criada_em: dia(-40), ultima_entrada: dia(-1), email_confirmado: true, entrada_por: ['email'], admin: false, termos: VERSAO_LEGAL, termos_em: dia(-40), assinatura: null, coberta_por: null, fazendas: [], pedidos_abertos: 0, ...p });
      const CONTAS = [
        contaA({ id: 'c1', email: 'novo.cliente@exemplo.com', criada_em: dia(-1), termos: null, email_confirmado: false }),
        contaA({ id: 'c2', email: 'maria.teste@exemplo.com', nome: 'Maria Aparecida', criada_em: dia(-24), assinatura: { situacao: 'teste', teste_ate: dia(6), teste_inicio: dia(-24), renovacao_automatica: false, pessoas_extras: 0, meses_contrato: 0, vale: true },
          fazendas: [faz({ id: 'f-moria', nome: 'Chácara Moriá', plano: 'basico', pessoas: 2, dono: 'maria.teste@exemplo.com' })] }),
        contaA({ id: 'c3', email: 'jose.pro@exemplo.com', nome: 'José Antônio', assinatura: { situacao: 'ativa', plano: 'pro', pessoas_extras: 1, valor_mensal: 114.8, pago_ate: dia(18), renovacao_automatica: true, meses_contrato: 12, contrato_inicio: dia(-12), contrato_ate: dia(353), primeira_cobranca_em: dia(-12), vale: true },
          fazendas: [faz({ id: 'f-bv', nome: 'Fazenda Boa Vista', plano: 'pro', usuarios_extras: 1, limite: 3, pessoas: 3, dono: 'jose.pro@exemplo.com', fotos_mes: 37, cota_foto: 150, registros: 2480 })] }),
        contaA({ id: 'c4', email: 'tiao.vaqueiro@exemplo.com', nome: 'Tião', assinatura: { situacao: 'teste', teste_ate: dia(9), vale: true }, coberta_por: 'Fazenda Boa Vista',
          fazendas: [faz({ id: 'f-bv', nome: 'Fazenda Boa Vista', papel: 'vaqueiro', plano: 'pro', usuarios_extras: 1, limite: 3, pessoas: 3, dono: 'jose.pro@exemplo.com', cota_foto: 150 })] }),
        contaA({ id: 'c5', email: 'carlos.basico@exemplo.com', nome: 'Carlos Henrique', criada_em: dia(-90), assinatura: { situacao: 'ativa', plano: 'basico', pessoas_extras: 0, valor_mensal: 59.9, pago_ate: dia(-4), renovacao_automatica: true, meses_contrato: 0, vale: false, asaas_contratacao: 'sub_carlos', forma_pagamento: 'pix' },
          fazendas: [faz({ id: 'f-sj', nome: 'Sítio São João', dono: 'carlos.basico@exemplo.com' })], pedidos_abertos: 1 }),
        contaA({ id: 'c6', email: 'antigo@exemplo.com', nome: 'Pedro Luiz', criada_em: dia(-120), assinatura: { situacao: 'cortesia', pessoas_extras: 0, vale: true },
          fazendas: [faz({ id: 'f-ip', nome: 'Fazenda Ipê', plano: 'pro', usuarios_extras: 2, limite: 4, pessoas: 4, dono: 'antigo@exemplo.com', fotos_mes: 5, cota_foto: 150 })] }),
        contaA({ id: 'c7', email: 'chefe@exemplo.com', nome: 'Administrador', admin: true, criada_em: dia(-200), assinatura: { situacao: 'cortesia', plano: 'pro', pessoas_extras: 0, vale: true } }),
      ];
      const ID_ADM = '77777777-7777-4777-8777-777777777777';
      const celularAdm = async (admin) => {
        const c = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', acceptDownloads: true });
        await c.route(/supabase\.co/, (r) => (r.request().method() === 'OPTIONS'
          ? r.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' } })
          : r.abort()));
        await c.route(/\/rest\/v1\/rpc\/tenho_senha/, jsonA(true));
        await c.route(/\/rest\/v1\/rpc\/sou_administrador/, jsonA(admin));
        await c.route(/\/rest\/v1\/rpc\/admin_contas/, admin ? jsonA({ agora: new Date().toISOString(), contas: CONTAS })
          : jsonA({ code: 'P0001', message: 'Este painel é só do administrador do BoiForteApp.', details: null, hint: null }, 400));
        await c.addInitScript(([v, versao, id]) => {
          if (localStorage.getItem('boiforte-sessao')) return;
          localStorage.setItem('boiforte-sessao', v);
          localStorage.setItem('boiforte-termos-aceitos', JSON.stringify([{ usuario: id, versao, em: new Date().toISOString(), enviado: true }]));
          localStorage.setItem('boiforte-oferta-fazenda', JSON.stringify([id]));
        }, [sessaoFalsa(ID_ADM, admin ? 'chefe@exemplo.com' : 'curioso@exemplo.com'), VERSAO_LEGAL, ID_ADM]);
        const p = await c.newPage();
        p.on('pageerror', (e) => erros.push(e.message));
        p.on('dialog', (d) => d.accept());
        return [c, p];
      };

      // administrador: o botão fica só no quadro da conta (botão redondo do topo), junto de Assinatura e Meus dados;
      // no Menu não aparece (pedidos do Luiz, 21 e 22/12/2026)
      const [ca, pa] = await celularAdm(true);
      let mudanca = null;
      await ca.route(/\/rest\/v1\/rpc\/admin_mudar_assinatura/, (r) => { mudanca = r.request().postDataJSON(); return jsonA({ assinatura: { situacao: 'ativa' }, fazendas_mudadas: 1 })(r); });
      await pa.goto(URL);
      await pa.getByRole('link', { name: 'Menu', exact: true }).click();
      await pa.getByTestId('cartaoSuporte').waitFor();
      await pa.getByTestId('menu-privacidade').waitFor({ timeout: 10000 }); // a lista do Menu já apareceu
      await pa.waitForTimeout(800);
      confere(await pa.getByTestId('cartaoAdmin').count() === 0 && await pa.getByTestId('menu-admin').count() === 0 && await pa.getByText('Painel do administrador').count() === 0,
        'administrador: o Painel do administrador não aparece no Menu');
      await pa.getByRole('button', { name: /^Perfil de/ }).click();
      const noPerfil = await pa.getByTestId('perfilAdmin').waitFor({ timeout: 10000 }).then(() => true, () => false);
      confere(noPerfil && await pa.getByTestId('perfilAdmin').getAttribute('href') === '#/admin', 'administrador: botão Painel do administrador no quadro da conta, junto de Assinatura e Meus dados');
      await pa.locator('.perfil').screenshot({ path: printAdm('4-botao-no-quadro-da-conta.png') });
      await pa.getByTestId('perfilAdmin').click();
      await pa.getByTestId('resumoAdmin').waitFor({ timeout: 10000 });
      const resumoTxt = await pa.getByTestId('resumoAdmin').innerText();
      confere(/Contas\s*7/.test(resumoTxt) && /Pagando\s*1/.test(resumoTxt) && /R\$\s114,80/.test(resumoTxt), 'resumo: 7 contas, 1 pagando em dia e a receita do mês (a atrasada não entra)');
      confere((await pa.getByTestId('quantasContas').innerText()).startsWith('7 contas'), 'lista com todas as contas');
      const cartaoJose = pa.getByTestId('conta-jose.pro@exemplo.com');
      confere(/Pro \+ 1 pessoa · R\$\s114,80\/mês/.test(await cartaoJose.innerText()) && /contrato de 12 meses/.test(await cartaoJose.innerText()), 'cada conta mostra o plano, o valor e o contrato');
      confere(/Fazenda Boa Vista · dono · plano Pro · 3 de 3 pessoas · 37 de 150 fotos no mês/.test(await cartaoJose.innerText()), 'e as fazendas com plano, equipe e fotos do mês');
      confere(/A fazenda Fazenda Ipê está no Pro \(com IA\) sem assinatura paga|está no Pro/.test(await pa.getByTestId('conta-antigo@exemplo.com').innerText()) === false, 'cortesia antiga sem plano não acusa diferença');
      confere(/Pagamento atrasado|pagamento atrasado/.test(await pa.getByTestId('conta-carlos.basico@exemplo.com').innerText()), 'pagamento atrasado aparece');
      confere(/Cobrança automática pela Asaas, no Pix Automático\. Aqui, só cortesia ou encerrar/.test(await pa.getByTestId('conta-carlos.basico@exemplo.com').innerText()),
        'quem paga pela Asaas: o painel mostra a forma e que à mão só dá cortesia ou encerrar');
      await pa.screenshot({ path: printAdm('1-painel-do-administrador.png'), fullPage: true });

      // filtro e busca
      await pa.getByTestId('filtrosAdmin').getByRole('radio', { name: /^Em teste/ }).click();
      confere((await pa.getByTestId('quantasContas').innerText()).startsWith('1 conta') && await pa.getByTestId('conta-maria.teste@exemplo.com').count() === 1, 'filtro "Em teste": só quem está no teste grátis');
      await pa.getByTestId('filtrosAdmin').getByRole('radio', { name: /^Todas/ }).click();
      await pa.locator('input[name=buscaAdmin]').fill('boa vista');
      await pa.waitForTimeout(200);
      confere((await pa.getByTestId('quantasContas').innerText()).startsWith('2 contas'), 'busca pela fazenda acha o dono e o vaqueiro');
      await pa.locator('input[name=buscaAdmin]').fill('moria');
      await pa.getByTestId('conta-maria.teste@exemplo.com').waitFor();
      confere((await pa.getByTestId('quantasContas').innerText()).startsWith('1 conta'), 'busca sem acento ("moria" acha Chácara Moriá)');

      // planilha
      const [dl] = await Promise.all([pa.waitForEvent('download'), pa.getByRole('button', { name: /Baixar planilha/ }).click()]);
      confere(/^contas-boiforteapp-\d{4}-\d{2}-\d{2}\.xlsx$/.test(dl.suggestedFilename()), `Baixar planilha: ${dl.suggestedFilename()}`);

      // mudar plano: a Maria pagou o Pro mês a mês
      const cartaoMaria = pa.getByTestId('conta-maria.teste@exemplo.com');
      await cartaoMaria.getByRole('button', { name: 'Mudar plano' }).click();
      await cartaoMaria.getByTestId('formPlano').waitFor();
      await cartaoMaria.getByRole('radio', { name: /^Pagando/ }).click();
      await cartaoMaria.getByRole('radio', { name: /^Pro/ }).click();
      await cartaoMaria.getByRole('radio', { name: /^Mês a mês/ }).click();
      const resumoM = await cartaoMaria.getByTestId('resumoMudanca').innerText();
      confere(/pagando o Pro, R\$\s109,90 por mês, mês a mês/.test(resumoM) && /A fazenda Chácara Moriá fica no Pro/.test(resumoM), 'antes de salvar, mostra o que vai mudar (valor da tabela e a fazenda junto)');
      // o cartão é mais alto que a tela: sem isso a barra verde do topo sai no meio do print
      await cartaoMaria.screenshot({ path: printAdm('2-mudar-plano.png'), style: '.topo { position: static !important; }' });
      await cartaoMaria.getByRole('button', { name: 'Salvar' }).click();
      await pa.getByText('Pronto: assinatura de maria.teste@exemplo.com mudou').waitFor({ timeout: 10000 });
      confere(mudanca?.p_usuario === 'c2' && mudanca?.p_situacao === 'ativa' && mudanca?.p_plano === 'pro' && mudanca?.p_valor === 109.9
        && /T23:59:59-03:00$/.test(mudanca?.p_pago_ate ?? '') && mudanca?.p_meses_contrato === 0 && mudanca?.p_aplicar_fazendas === true, 'Salvar manda ao servidor: Pro, R$ 109,90, pago até o fim do dia, levar para a fazenda');
      await ca.close();

      // quem não é administrador: nada no quadro da conta e, mesmo abrindo o endereço, o servidor recusa
      const [cn, pn] = await celularAdm(false);
      await pn.goto(URL);
      await pn.getByRole('button', { name: /^Perfil de/ }).click();
      await pn.locator('.perfil').getByText('Meus dados').waitFor();
      await pn.waitForTimeout(800);
      confere(await pn.getByTestId('perfilAdmin').count() === 0, 'quem não é administrador não vê o botão do painel no quadro da conta');
      await pn.locator('.perfil').getByRole('button', { name: 'Fechar' }).click();
      await pn.goto(URL + '#/admin');
      await pn.getByTestId('erroAdmin').waitFor({ timeout: 10000 });
      confere((await pn.getByTestId('erroAdmin').innerText()).includes('só do administrador'), 'abrindo o endereço direto, o servidor recusa e a tela explica');
      confere(await pn.getByTestId('resumoAdmin').count() === 0, 'e nenhuma conta aparece');
      await pn.screenshot({ path: printAdm('3-quem-nao-e-administrador.png') });
      await cn.close();
    }

    // 35. Exemplo pronto no primeiro acesso (pedido do Luiz, 20/12/2026): pergunta, abre separado dos dados de verdade, sai e apaga
    if (nuvemNoBuild) {
      console.log('35. Primeiro acesso: pergunta se quer abrir um exemplo pronto; o exemplo fica separado e sai com um toque');
      const jsonEx = (body) => (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
      // conta nova (nenhuma fazenda na nuvem), já entrou e aceitou os termos; o resto do servidor fica fora do ar
      const celularNovo = async (id, email) => {
        const c = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
        await c.route(/supabase\.co/, (r) => (r.request().method() === 'OPTIONS'
          ? r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' } })
          : r.abort()));
        await c.route(/\/rest\/v1\/rpc\/tenho_senha/, jsonEx(true));
        await c.route(/\/rest\/v1\/rpc\/minhas_fazendas/, jsonEx([]));
        await c.addInitScript(([v, usuario, versao]) => {
          if (localStorage.getItem('boiforte-sessao')) return;
          localStorage.setItem('boiforte-sessao', v);
          localStorage.setItem('boiforte-termos-aceitos', JSON.stringify([{ usuario, versao, em: new Date().toISOString(), enviado: true }]));
        }, [sessaoFalsa(id, email), id, VERSAO_LEGAL]);
        const p = await c.newPage();
        p.on('pageerror', (e) => erros.push(e.message));
        p.on('dialog', (d) => d.accept());
        return [c, p];
      };
      // quantas fazendas há no banco de verdade e no do exemplo (fecha a conexão: senão o app não consegue apagar o exemplo)
      const contarFazendas = (pg) => pg.evaluate(async () => {
        const contar = (nome) => new Promise((ok) => {
          const r = indexedDB.open(nome);
          r.onsuccess = () => {
            const d = r.result;
            if (!d.objectStoreNames.contains('propriedades')) { d.close(); return ok(0); }
            const q = d.transaction('propriedades').objectStore('propriedades').count();
            q.onsuccess = () => { d.close(); ok(q.result); };
          };
        });
        const nomes = (await indexedDB.databases()).map((d) => d.name);
        return { verdade: await contar('boiforte'), exemplo: nomes.includes('boiforte-exemplo') ? await contar('boiforte-exemplo') : null };
      });
      const sairDoExemplo = async (pg) => {
        await pg.getByTestId('faixaExemplo').getByRole('button', { name: 'Sair do exemplo' }).click();
        await pg.getByTestId('sairDoExemplo').waitFor();
      };

      let [ce, pe] = await celularNovo('34343434-3434-4434-8434-343434343434', 'novo@exemplo.com');
      await pe.goto(URL);
      const pergunta = pe.getByTestId('perguntarExemplo');
      await pergunta.waitFor({ timeout: 10000 });
      const txtPergunta = await pergunta.innerText();
      confere(/exemplo pronto/.test(txtPergunta) && /fica separado/.test(txtPergunta) && /nem vai para a nuvem/.test(txtPergunta), 'primeiro acesso: pergunta se quer abrir um exemplo pronto e explica que ele fica separado');
      await pe.screenshot({ path: path.join(FOTOS, 'exemplo-1-pergunta.png') });
      await pergunta.getByRole('button', { name: 'Sim, abrir o exemplo' }).click();
      await pe.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor({ timeout: 30000 });
      await pe.getByTestId('faixaExemplo').waitFor();
      confere(/Você está no exemplo/.test(await pe.getByTestId('faixaExemplo').innerText()), '"Sim": abre a fazenda de exemplo, com a faixa "Você está no exemplo" no alto da tela');
      await pe.getByText('Exemplo carregado.').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
      await pe.screenshot({ path: path.join(FOTOS, 'exemplo-2-no-exemplo.png') });
      let bancos = await contarFazendas(pe);
      confere(bancos.verdade === 0 && bancos.exemplo === 1, `o exemplo fica num banco separado (fazendas: de verdade ${bancos.verdade}, exemplo ${bancos.exemplo})`);
      // no exemplo a nuvem fica desligada e a cópia de segurança não mexe nos dados de verdade
      await pe.goto(URL + '#/nuvem');
      await pe.getByTestId('nuvemNoExemplo').waitFor();
      confere(!(await pe.getByRole('button', { name: 'Criar fazenda na nuvem' }).count()) && !(await pe.getByRole('button', { name: 'Entrar na equipe' }).count()),
        'no exemplo: a nuvem fica desligada (nada do exemplo sobe para uma fazenda de verdade)');
      await pe.screenshot({ path: path.join(FOTOS, 'exemplo-3-nuvem-desligada.png') });
      await pe.goto(URL + '#/mais?ver=copia');
      await pe.getByTestId('copiaNoExemplo').waitFor();
      confere(!(await pe.getByRole('button', { name: 'Restaurar cópia' }).count()) && !(await pe.getByRole('button', { name: 'Apagar todos os dados' }).count()), 'no exemplo: sem restaurar cópia nem apagar todos os dados');
      // a faixa fica no alto de outras telas também
      await pe.goto(URL + '#/lotes');
      await pe.getByTestId('faixaExemplo').waitFor();
      confere(true, 'a faixa do exemplo aparece em outras telas (Lotes)');
      // sair: pergunta antes e apaga o exemplo
      await pe.goto(URL);
      await sairDoExemplo(pe);
      confere(/dados de verdade não mudam/.test(await pe.getByTestId('sairDoExemplo').innerText()), 'sair do exemplo: avisa que o exemplo é apagado e os dados de verdade não mudam');
      await pe.screenshot({ path: path.join(FOTOS, 'exemplo-4-sair.png') });
      await pe.getByTestId('confirmarSairDoExemplo').click();
      await pe.getByText('Pronto, você saiu do exemplo. Agora é só cadastrar a sua fazenda.').waitFor({ timeout: 15000 });
      await pe.getByRole('link', { name: /cadastrar minha fazenda/i }).waitFor();
      confere(!(await pe.getByTestId('faixaExemplo').count()) && !(await pe.getByText('Fêmea — 4º lote', { exact: true }).count()), 'saiu do exemplo: volta para o app vazio, pronto para cadastrar a fazenda');
      await pe.screenshot({ path: path.join(FOTOS, 'exemplo-5-saiu.png') });
      bancos = await contarFazendas(pe);
      confere(bancos.exemplo === null && bancos.verdade === 0, 'saiu do exemplo: o exemplo é apagado do celular');
      // já respondeu: não pergunta de novo
      await pe.reload();
      await pe.getByRole('link', { name: /cadastrar minha fazenda/i }).waitFor();
      await pe.waitForTimeout(1500);
      confere(!(await pe.getByTestId('perguntarExemplo').count()), 'já respondeu: não pergunta de novo neste celular');
      // quem já tem a fazenda de verdade pode abrir o exemplo pelo Menu: nada se mistura e a fazenda continua lá depois
      await pe.getByRole('link', { name: /cadastrar minha fazenda/i }).click();
      await pe.locator('input[name=fazendaNome]').fill('Sítio Real');
      await pe.getByRole('button', { name: 'Salvar fazenda' }).click();
      await pe.getByRole('heading', { name: 'Sítio Real' }).waitFor();
      await pe.getByRole('link', { name: 'Menu', exact: true }).click();
      await pe.getByTestId('menu-exemplo').click();
      await pe.getByRole('button', { name: 'Abrir o exemplo' }).click();
      await pe.getByText('Fêmea — 4º lote', { exact: true }).first().waitFor({ timeout: 30000 });
      await pe.goto(URL + '#/fazenda');
      await pe.getByRole('heading', { name: 'Fazenda Exemplo' }).waitFor();
      confere(!(await pe.getByText('Sítio Real').count()), 'pelo Menu: o exemplo abre sem a fazenda de verdade junto');
      await pe.goto(URL);
      await sairDoExemplo(pe);
      await pe.getByTestId('confirmarSairDoExemplo').click();
      await pe.getByText('Pronto, você saiu do exemplo. Seus dados estão aqui, do jeito que estavam.').waitFor({ timeout: 15000 });
      await pe.getByRole('heading', { name: 'Sítio Real' }).waitFor();
      bancos = await contarFazendas(pe);
      confere(bancos.verdade === 1 && bancos.exemplo === null && !(await pe.getByText('Fêmea — 4º lote', { exact: true }).count()), 'saiu do exemplo: a fazenda de verdade está como estava e o exemplo sumiu');
      await ce.close();

      // "Agora não": fecha e não pergunta de novo
      [ce, pe] = await celularNovo('35353535-3535-4535-8535-353535353535', 'outro.novo@exemplo.com');
      await pe.goto(URL);
      await pe.getByTestId('perguntarExemplo').getByRole('button', { name: 'Agora não' }).click();
      await pe.getByRole('link', { name: /cadastrar minha fazenda/i }).waitFor();
      confere(!(await pe.getByTestId('perguntarExemplo').count()) && !(await pe.getByTestId('faixaExemplo').count()), '"Agora não": fecha a pergunta e o app fica vazio para cadastrar a fazenda');
      await pe.reload();
      await pe.getByRole('link', { name: /cadastrar minha fazenda/i }).waitFor();
      await pe.waitForTimeout(1500);
      confere(!(await pe.getByTestId('perguntarExemplo').count()), '"Agora não": não pergunta de novo');
      await ce.close();
    }

    // 36. Cobrança pela Asaas (pedido do Luiz, 20/12/2026): no começo do teste grátis cadastra a forma de pagamento (Básico de
    // 24 meses já marcado, nada cobrado nos 30 dias), IA só com o Pro pago (oferta de mudar), Pix em aberto para pagar,
    // trava de "só ver e baixar" sem pagamento e, no app da loja, nada de preço nem de pagamento.
    if (nuvemNoBuild) {
      console.log('36. Cobrança pela Asaas: teste grátis com forma de pagamento, oferta do Pro, Pix em aberto, trava sem pagamento e app de loja');
      const PASTA_COB = '/mnt/project-files/cobranca-asaas';
      const fsc = require('node:fs');
      const printCob = fsc.existsSync('/mnt/project-files') ? (n) => { mkdirSync(PASTA_COB, { recursive: true }); return path.join(PASTA_COB, n); } : (n) => path.join(FOTOS, n);
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' };
      const DIA = 86400000;
      const agoraIso = () => new Date().toISOString();
      const diaBr = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
      const ID = '77777777-7777-4777-8777-777777777777';
      const FAZ = '99999999-9999-4999-8999-999999999999';
      const testeAte = new Date(Date.now() + 30 * DIA).toISOString();
      // o que o servidor (de mentira) responde agora
      let assinatura = { situacao: 'teste', plano: null, teste_inicio: agoraIso(), teste_ate: testeAte, renovacao_automatica: false, vale: true, coberta_por: null,
        plano_escolhido: 'basico', prazo_escolhido: 'm24', extras_escolhidas: 0, forma_pagamento: null, pagamento_configurado_em: null, tem_cadastro: false,
        fazendas_paradas: [], contratacao: null, cobranca_aberta: null, plano_agora: 'basico', pela_asaas: false };
      const pedidos = [];
      let resposta = { ok: true, mensagem: 'Pronto.' };
      let depoisDoPedido = null;
      const cc = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await cc.route(/supabase\.co/, (r) => {
        const u = r.request().url();
        const j = (body) => r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        if (u.includes('/functions/v1/pagamento')) {
          const corpo = JSON.parse(r.request().postData() || '{}');
          pedidos.push(corpo);
          if (depoisDoPedido) { depoisDoPedido(corpo); depoisDoPedido = null; }
          return j(resposta);
        }
        if (u.includes('/rpc/minha_assinatura')) return j({ ...assinatura, agora: agoraIso() });
        if (u.includes('/rpc/plano_da_fazenda')) return j([{ plano: 'basico', usuarios_extras: 0, limite: 2, pessoas: 1, convites_abertos: 0, eu_pausado: false, fotos_usadas: 0, fotos_limite: 150 }]);
        if (u.includes('/rpc/minhas_cobrancas')) return j([]);
        if (u.includes('/rpc/registrar_aviso_assinatura') || u.includes('/rpc/registrar_acesso')) return j(null);
        return r.abort();
      });
      // a sessão entra antes do aceite pré-marcado (o newContext de teste só marca o aceite de quem já está na sessão)
      await cc.addInitScript(([v, versao, id]) => {
        if (localStorage.getItem('boiforte-sessao')) return;
        localStorage.setItem('boiforte-sessao', v);
        localStorage.setItem('boiforte-termos-aceitos', JSON.stringify([{ usuario: id, versao, em: new Date().toISOString(), enviado: true }]));
      }, [sessaoFalsa(ID, 'assina@exemplo.com'), VERSAO_LEGAL, ID]);
      const pc = await cc.newPage();
      pc.on('pageerror', (e) => erros.push(e.message));
      pc.on('dialog', (d) => d.accept());

      // 1) Primeira entrada: antes de usar, escolhe o plano para depois do teste e cadastra a forma de pagamento
      await pc.goto(URL);
      await pc.getByTestId('comecarTeste').waitFor({ timeout: 15000 });
      confere(!(await pc.locator('nav.baixo').count()), 'teste grátis: sem cadastrar a forma de pagamento, o app não abre');
      confere(/Nada é cobrado nos 30 dias de teste/.test(await pc.getByTestId('nadaCobrado').innerText()) && /7 dias antes/.test(await pc.getByTestId('nadaCobrado').innerText()),
        'avisa que nada é cobrado nos 30 dias e que avisamos 7 dias antes do fim');
      const escolha = pc.getByTestId('escolherPlanoTeste');
      const marcado = async (nome) => (await escolha.getByRole('radio', { name: nome }).getAttribute('aria-checked')) === 'true';
      confere(await marcado(/^Básico/) && await marcado(/^24 meses/) && await marcado(/^Cartão/), 'já vem marcado: plano Básico, contrato de 24 meses, cartão de crédito');
      await pc.screenshot({ path: printCob('1-teste-gratis-escolher-plano.png'), fullPage: true });
      // Pix: 5% de desconto aparece na hora; volta para o cartão
      await escolha.getByRole('radio', { name: /^Pix/ }).click();
      confere((await pc.getByTestId('resumoPagamento').innerText()).includes('R$ 37,91'), 'Pix: Básico de 24 meses com 5% de desconto (R$ 37,91 por mês)');
      await escolha.getByRole('radio', { name: /^Boleto/ }).click();
      confere((await pc.getByTestId('dicaForma').innerText()).includes('R$ 909,84'), 'boleto no contrato: o contrato inteiro num boleto só (R$ 909,84 por 24 meses)');
      await escolha.getByRole('radio', { name: /^Cartão/ }).click();
      await pc.getByTestId('pagNome').fill('Luiz Pecuarista');
      await pc.getByTestId('pagDocumento').fill('52998224725');
      await pc.getByTestId('pagCelular').fill('63984484457');
      await pc.getByTestId('pagCep').fill('77410020');
      await pc.getByTestId('pagNumero').fill('120');
      await pc.getByTestId('cartaoNumero').fill('4111111111111111');
      await pc.getByTestId('cartaoValidade').fill('1230');
      await pc.getByTestId('cartaoCvv').fill('123');
      await pc.getByTestId('cartaoNome').fill('Luiz Pecuarista');
      confere(await pc.getByTestId('cartaoNumero').inputValue() === '4111 1111 1111 1111' && await pc.getByTestId('cartaoValidade').inputValue() === '12/30', 'número e validade do cartão com os espaços e a barra');
      confere(await pc.getByTestId('dadosCartao').locator('button.mic').count() === 0 && await pc.getByTestId('dadosPagador').locator('button.mic').count() === 0, 'campos do cartão e de quem paga sem microfone');
      await pc.getByTestId('confirmarPagamento').click();
      await pc.getByTestId('erroPagamento').waitFor();
      confere(/Marque a caixa/.test(await pc.getByTestId('erroPagamento').innerText()) && pedidos.length === 0 && !(await pc.getByTestId('caixaAutorizo').locator('input').isChecked()),
        'sem marcar a autorização (nada vem marcado), não envia e diz o que falta');
      await pc.getByTestId('caixaAutorizo').locator('input').check();
      resposta = { ok: true, mensagem: `Cartão final 1111 cadastrado. Nada é cobrado agora: a primeira cobrança é em ${new Date(testeAte).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}, de R$ 39,90 (plano Básico de 24 meses). Avisamos 7 dias antes.` };
      depoisDoPedido = () => {
        assinatura = { ...assinatura, forma_pagamento: 'cartao', pagamento_configurado_em: agoraIso(), tem_cadastro: true, cartao_final: '1111', cartao_bandeira: 'VISA', pela_asaas: true,
          proxima_cobranca: testeAte.slice(0, 10),
          contratacao: { tipo: 'assinatura', plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao', valor: 39.9, valor_mes: 39.9, valor_sem_contrato: 59.9, primeiro_vencimento: testeAte.slice(0, 10), contrato_inicio: null, contrato_ate: null } };
      };
      await pc.getByTestId('confirmarPagamento').click();
      await pc.getByTestId('testeComecou').waitFor({ timeout: 10000 });
      const ped = pedidos[0] || {};
      confere(ped.acao === 'assinar' && ped.escolha?.plano === 'basico' && ped.escolha?.prazo === 'm24' && ped.escolha?.forma === 'cartao' && !ped.usarJa,
        'vai para o servidor: Básico, 24 meses, cartão, começando no fim do teste');
      confere(ped.cartao?.numero === '4111111111111111' && ped.dados?.documento === '52998224725' && ped.dados?.cep === '77410020' && !('valor' in ped) && !('preco' in ped),
        'o app manda só os dados do cartão e de quem paga (o preço é conta do servidor)');
      confere(/Nada é cobrado agora/.test(await pc.getByTestId('testeComecou').innerText()), 'confirmação: cartão cadastrado e nada cobrado agora');
      confere(await pc.evaluate(() => JSON.stringify(Object.assign({}, localStorage)).includes('4111')) === false, 'o número do cartão não fica guardado no celular');
      await pc.screenshot({ path: printCob('2-cartao-cadastrado.png'), fullPage: true });
      await pc.getByTestId('comecarAUsar').click();
      await pc.locator('nav.baixo').waitFor();
      confere(!(await pc.getByTestId('comecarTeste').count()), 'depois do cadastro, o app abre (e não pede de novo)');
      await pc.goto(URL + '#/assinatura');
      await pc.getByTestId('depoisDoTeste').waitFor();
      confere(/Começa o plano Básico/.test(await pc.getByTestId('depoisDoTeste').innerText()) && await pc.getByTestId('cancelarTeste').count() === 1,
        'Minha assinatura: o plano que começa depois do teste e o botão para cancelar sem custo');
      await pc.screenshot({ path: printCob('3-minha-assinatura-no-teste.png'), fullPage: true });

      // 2) IA no teste grátis (Básico): o Consultor oferece começar o Pro
      await pc.evaluate((f) => new Promise((ok, falha) => { const r = indexedDB.open('boiforte'); r.onsuccess = () => { const tx = r.result.transaction('sincEstado', 'readwrite'); tx.objectStore('sincEstado').put({ chave: 'fazenda', valor: { id: f, nome: 'Fazenda Assina', papel: 'dono' } }); tx.oncomplete = () => ok(); tx.onerror = falha; }; }), FAZ);
      await pc.goto(URL + '#/consultor');
      await pc.reload();
      await pc.getByTestId('consultorSemPro').waitFor({ timeout: 10000 });
      confere(/plano Pro/.test(await pc.getByTestId('ofertaPro').innerText()) && await pc.getByTestId('usarProAgora').count() === 1, 'Consultor no teste grátis: oferece usar o Pro agora');
      await pc.screenshot({ path: printCob('4-oferta-do-pro.png') });
      await pc.getByTestId('usarProAgora').click();
      await pc.getByTestId('escolherPlano').waitFor();
      confere(await pc.getByTestId('escolherPlano').getByRole('radio', { name: /^Pro/ }).getAttribute('aria-checked') === 'true', '"Usar o Pro agora" abre a escolha já com o Pro marcado');
      await pc.screenshot({ path: printCob('5-mudar-para-o-pro.png'), fullPage: true });

      // 3) Assinatura ativa no Pix: cobrança em aberto com o Pix copia e cola
      const venc = diaBr(Date.now() + 2 * DIA);
      assinatura = { situacao: 'ativa', plano: 'basico', valor_mensal: 56.91, pago_ate: new Date(Date.now() + 2 * DIA).toISOString(), renovacao_automatica: true, vale: true, coberta_por: null,
        vai_cobrar: true, meses_contrato: 0, primeira_cobranca_em: new Date(Date.now() - 28 * DIA).toISOString(), forma_pagamento: 'pix', pagamento_configurado_em: agoraIso(), tem_cadastro: true,
        pela_asaas: true, fazendas_paradas: [], proxima_cobranca: venc, plano_agora: 'basico',
        contratacao: { tipo: 'assinatura', plano: 'basico', prazo: 'mensal', extras: 0, forma: 'pix', valor: 56.91, valor_mes: 56.91, valor_sem_contrato: null, primeiro_vencimento: venc, contrato_inicio: null, contrato_ate: null },
        cobranca_aberta: { id: 'pay_000000000077', valor: 56.91, vencimento: venc, situacao: 'PENDING', forma: 'pix', link: 'https://sandbox.asaas.com/i/pay_000000000077', link_boleto: null, tipo: 'assinatura' } };
      const PIX = '00020101021226820014br.gov.bcb.pix2560pix.asaas.com/qr/cobv/pay_000000000077520400005303986540556.915802BR5913BoiForteApp6006Gurupi62070503***6304ABCD';
      resposta = { ok: true, mensagem: 'Pague pelo Pix (copia e cola ou QR Code).', pagar: { id: 'pay_000000000077', valor: 56.91, vencimento: venc, forma: 'pix', link: 'https://sandbox.asaas.com/i/pay_000000000077', link_boleto: null,
        pix: { copia_e_cola: PIX, imagem: 'iVBORw0KGgoAAAANSUhEUgAAALQAAAC0AQAAAAAVtjufAAABvElEQVR4nNWXW4obUQxEawfa/y61A0WndA0x5CekAsltT9s+YxCSSo/W/PK0/hsuqbpKmtpr7wY5XsNL/E3vVYAkV+1b9zmzbweifD3B3rrV9Tf4njXcBK/jfO61uWk+fMfzzzlp/jo/6SHBfUi7b/2t5wAXtyeo3v+h3SQnXk02/JvztIJ8JVuItiVSj3c9QT4oCnfa6pKlG+R7rd1N9gLMqp5fIX5pmUu8Q1eV5NjENImHU4kT5FybHJe0VfXJV4g7Uhsy64uu3YpyRNtoi5xTeZ+4hfjqVq7kzTotFrNZvl4J6/Q7VFyvXjJ8zZaTU5hHvlKS+zvNFG/aw+f0HOIe+Ddu5BZVZzfF3ZM8NZu5Mw5gkNOQ1iFsesy59QW5XHFjfVFz/eoixi0kWp/N91VhkIvex7rSXlzY8SbIxwbL+vLu8uknIe5VzsP4uquHW5LTTJ0Vxud1jgpyy8mhc8TKVZ7kroizi7QuTznutevmT7/FtyrIvTcykq+5yotpkFtR1IKfPtz3FOV6i125qXrtTXMg6ac0bonP8r7u6gVy6uZajN+TWOkdaAX5e+443b78T5D/7vP4v8V/ACl2GJQvtwjCAAAAAElFTkSuQmCC' } } };
      await pc.goto(URL + '#/assinatura');
      await pc.reload();
      await pc.getByTestId('cobrancaAberta').waitFor({ timeout: 10000 });
      confere(/R\$\s?56,91/.test(await pc.getByTestId('cobrancaAberta').innerText()), 'Minha assinatura mostra a próxima cobrança do Pix (R$ 56,91, mês a mês com 5% de desconto)');
      await pc.getByTestId('pagarAgoraBotao').click();
      await pc.getByTestId('pixCopiaCola').waitFor();
      confere(await pc.getByTestId('pixCopiaCola').inputValue() === PIX && pedidos[pedidos.length - 1]?.acao === 'pagar', 'Pagar agora: mostra o Pix copia e cola da cobrança');
      await pc.screenshot({ path: printCob('6-pagar-pelo-pix.png'), fullPage: true });

      // 4) Sem pagamento depois dos 10 dias: a fazenda fica só para ver e baixar
      assinatura = { ...assinatura, pago_ate: new Date(Date.now() - 12 * DIA).toISOString(), vale: false, fazendas_paradas: [FAZ], em_atraso_desde: diaBr(Date.now() - 12 * DIA),
        cobranca_aberta: { ...assinatura.cobranca_aberta, vencimento: diaBr(Date.now() - 12 * DIA), situacao: 'OVERDUE' } };
      await pc.goto(URL);
      await pc.reload();
      await pc.getByTestId('faixaParada').waitFor({ timeout: 10000 });
      confere(/dá para ver e baixar/i.test(await pc.getByTestId('faixaParada').innerText()), 'sem pagamento: faixa no topo avisa que dá só para ver e baixar');
      await pc.screenshot({ path: printCob('7-assinatura-parada.png') });
      await pc.goto(URL + '#/financeiro?aba=fixos');
      await pc.getByRole('button', { name: /Salvar custo fixo/ }).waitFor();
      const camposP = pc.locator('main input');
      await camposP.nth(0).fill('Arrendamento');
      await camposP.nth(1).fill('2000');
      const errosAntes = erros.length;
      await pc.getByRole('button', { name: /Salvar custo fixo/ }).click();
      const recusou = await pc.locator('.toast').filter({ hasText: 'assinatura desta fazenda está parada' }).waitFor({ timeout: 8000 }).then(() => true, () => false);
      erros.splice(errosAntes); // a gravação recusada é esperada aqui
      confere(recusou, 'sem pagamento: lançar algo novo é recusado no celular, com o aviso');
      await pc.screenshot({ path: printCob('8-lancar-recusado.png') });
      await pc.goto(URL + '#/mais');
      await pc.getByTestId('faixaParada').waitFor({ timeout: 10000 });
      confere(await pc.getByTestId('abrirExemplo').count() === 0, 'assinatura parada: o Menu não oferece "Abrir o exemplo" (o exemplo não vira jeito de usar sem pagar)');
      await cc.close();

      // 5) App da Play Store: nada de preço, forma de pagamento ou convite para pagar (regra das lojas)
      const cl = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      const assinaturaLoja = { situacao: 'teste', plano: null, teste_inicio: agoraIso(), teste_ate: new Date(Date.now() + 5 * DIA).toISOString(), renovacao_automatica: false, vale: true,
        coberta_por: null, plano_escolhido: 'basico', prazo_escolhido: 'm24', forma_pagamento: null, pagamento_configurado_em: null, fazendas_paradas: [], contratacao: null, cobranca_aberta: null };
      await cl.route(/supabase\.co/, (r) => {
        const u = r.request().url();
        const j = (body) => r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        if (u.includes('/rpc/minha_assinatura')) return j({ ...assinaturaLoja, agora: agoraIso() });
        if (u.includes('/rpc/registrar_aviso_assinatura') || u.includes('/rpc/registrar_acesso')) return j(null);
        return r.abort();
      });
      const ID2 = '78787878-7878-4878-8878-787878787878';
      await cl.addInitScript(([v, versao, id]) => {
        if (localStorage.getItem('boiforte-sessao')) return;
        localStorage.setItem('boiforte-sessao', v);
        localStorage.setItem('boiforte-termos-aceitos', JSON.stringify([{ usuario: id, versao, em: new Date().toISOString(), enviado: true }]));
      }, [sessaoFalsa(ID2, 'loja@exemplo.com'), VERSAO_LEGAL, ID2]);
      const pj = await cl.newPage();
      pj.on('pageerror', (e) => erros.push(e.message));
      await pj.goto(URL + '?loja=play');
      await pj.locator('nav.baixo').waitFor({ timeout: 15000 });
      confere(!(await pj.getByTestId('comecarTeste').count()), 'app da loja: não pede forma de pagamento para começar o teste');
      confere(!/R\$|Pix|boleto|cartão|pagar|assinar/i.test(await pj.getByTestId('avisoAssinatura').innerText()), 'app da loja: o aviso do fim do teste não fala de preço nem de pagamento');
      await pj.goto(URL + '?loja=play#/assinatura');
      await pj.getByTestId('assinaturaLoja').waitFor();
      const textoLoja = await pj.locator('main').innerText();
      confere(!/R\$|Pix|boleto|cart[aã]o de cr[eé]dito|escolher o plano|pagar/i.test(textoLoja.replace(/Termos de Serviço|Reembolso e Cancelamento/g, '')),
        'app da loja: Minha assinatura sem preço, forma de pagamento ou botão de pagar');
      confere(await pj.getByTestId('escolherPlanoBotao').count() === 0 && await pj.locator('a[href*="boiforteapp.com.br"]').count() === 0, 'app da loja: sem botão de assinar e sem link para o site');
      await pj.screenshot({ path: printCob('9-app-da-loja.png'), fullPage: true });
      await cl.close();
    }

    if (nuvemNoBuild) {
      console.log('37. Duas fazendas: a Cria pergunta a fazenda em todo lançamento e as telas separam');
      const cz = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
      await cz.route(/supabase\.co/, (r) => r.abort());
      const ID3 = '37373737-3737-4737-8737-373737373737';
      await cz.addInitScript(([v, versao, id]) => {
        if (localStorage.getItem('boiforte-sessao')) return;
        localStorage.setItem('boiforte-sessao', v);
        localStorage.setItem('boiforte-termos-aceitos', JSON.stringify([{ usuario: id, versao, em: new Date().toISOString(), enviado: true }]));
      }, [sessaoFalsa(ID3, 'duas@exemplo.com'), VERSAO_LEGAL, ID3]);
      const pz = await cz.newPage();
      pz.on('pageerror', (e) => erros.push(e.message));
      pz.on('dialog', (d) => d.accept());
      const esperar = async (fn, ms = 8000) => { for (const fim = Date.now() + ms; Date.now() < fim; await pz.waitForTimeout(50)) if (await fn()) return true; return false; };
      const printFaz = async (n, cheia = true) => {
        await pz.evaluate(() => window.scrollTo(0, 0));
        await pz.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
        await pz.screenshot({ path: path.join(FOTOS, '37-' + n + '.png'), fullPage: cheia });
      };
      const novaFazenda = async (nome, primeira) => {
        await pz.goto(URL + '#/fazenda');
        if (!primeira) await pz.getByRole('button', { name: /fazenda$/i }).filter({ hasText: '+' }).click();
        await pz.locator('input[name=fazendaNome]').fill(nome);
        await pz.getByRole('button', { name: 'Salvar fazenda' }).click();
        await pz.getByRole('heading', { name: nome }).waitFor();
      };
      const novoLote = async (nome, qtd, fazenda) => {
        await pz.goto(URL + '#/lotes/novo');
        await pz.locator('input[name=nome]').fill(nome);
        if (fazenda) await pz.locator('select[name=fazenda]').selectOption({ label: fazenda });
        await pz.locator('input[name=qtd]').fill(qtd);
        await pz.locator('input[name=pesoEntrada]').fill('300');
        await pz.getByRole('button', { name: 'Salvar lote' }).click();
        await pz.getByRole('heading', { name: nome }).first().waitFor();
      };
      await novaFazenda('Boa Vista', true);
      await pz.goto(URL + '#/cria');
      await pz.getByRole('link', { name: '+ Grupo de manejo' }).waitFor();
      confere(await pz.getByTestId('filtroFazenda').count() === 0, 'com uma fazenda só, a Cria não pergunta a fazenda');
      await novaFazenda('Santa Rita', false);

      const novoGrupo = async (nome, fazenda) => {
        await pz.goto(URL + '#/cria');
        await pz.getByRole('link', { name: '+ Grupo de manejo' }).click();
        await pz.locator('input[name=grupoNome]').fill(nome);
        if (!(await pz.locator('select[name=grupoFazenda]').inputValue())) {
          await pz.getByRole('button', { name: 'Salvar' }).click();
          await pz.locator('.toast', { hasText: /fazenda/i }).waitFor();
          confere(true, 'grupo novo não salva sem dizer a fazenda');
        }
        await pz.locator('select[name=grupoFazenda]').selectOption({ label: fazenda });
        await pz.getByRole('button', { name: 'Salvar' }).click();
        await pz.getByRole('heading', { name: nome }).first().waitFor();
      };
      const novaVaca = async (brinco, fazenda, grupo) => {
        await pz.goto(URL + '#/cria/animal/novo');
        await pz.locator('select[name=fazendaAtiva]').selectOption({ label: fazenda });
        await pz.locator('select[name=criaGrupo]').selectOption({ label: grupo });
        await pz.locator('input[name=criaBrinco]').fill(brinco);
        await pz.locator('input[name=criaNascimento]').fill('2019-05-01');
        if (brinco === 'R1') await printFaz('cria-animal');
        await pz.getByRole('button', { name: 'Salvar' }).click();
        await pz.getByRole('heading', { name: 'Crias e reprodução' }).waitFor();
      };
      const opcoes = (nome) => pz.locator(`select[name=${nome}] option`).allInnerTexts();
      await novoGrupo('Vacas da sede', 'Boa Vista');
      await novoGrupo('Vacas do retiro', 'Santa Rita');
      await novaVaca('B1', 'Boa Vista', 'Vacas da sede');
      await pz.goto(URL + '#/cria/animal/novo');
      await pz.locator('select[name=fazendaAtiva]').selectOption({ label: 'Santa Rita' });
      await pz.locator('select[name=criaGrupo] option', { hasText: 'Vacas do retiro' }).waitFor({ state: 'attached' });
      confere(!(await opcoes('criaGrupo')).some((o) => o.includes('sede')), 'animal novo: escolhida a Santa Rita, só aparecem os grupos dela');
      await novaVaca('R1', 'Santa Rita', 'Vacas do retiro');
      for (const [rota, campo, o] of [['varios', 'variosGrupo', 'vários de uma vez'], ['evento', 'evVaca', 'parto'], ['pesar', 'pesGrupo', 'pesagem'], ['desmama', 'desGrupo', 'desmama']]) {
        await pz.goto(URL + '#/cria/' + (rota === 'varios' ? 'animal/varios' : rota === 'evento' ? 'evento/parto' : rota));
        await pz.getByTestId('filtroFazenda').waitFor({ timeout: 8000 }).catch(() => {});
        const tem = await pz.locator('select[name=fazendaAtiva]').count() === 1;
        await pz.locator(`select[name=${campo}]`).waitFor({ timeout: 5000 }).catch(() => {});
        const ops = await opcoes(campo);
        confere(tem && !ops.some((x) => /sede|^B1/.test(x)), `${o}: pergunta a fazenda e só mostra o que é dela (${ops.join(' / ')})`);
      }
      await pz.goto(URL + '#/cria/evento/monta');
      await pz.getByTestId('filtroFazenda').waitFor();
      confere(await pz.getByText('B1', { exact: true }).count() === 0 && await pz.getByText('R1', { exact: true }).count() > 0, 'monta: só as vacas da fazenda escolhida');
      await pz.goto(URL + '#/cria/evento/parto');
      await pz.locator('select[name=evVaca]').selectOption({ label: 'R1' });
      await pz.locator('input[name=evBzBrinco]').fill('R1-1');
      await pz.getByRole('radio', { name: 'Fêmea' }).click();
      await pz.locator('input[name=evBzPeso]').fill('31');
      await printFaz('cria-parto');
      await pz.getByRole('button', { name: 'Salvar' }).click();
      await pz.locator('.toast').waitFor();
      await pz.goto(URL + '#/cria');
      await pz.locator('select[name=fazendaAtiva]').selectOption('');
      confere(await esperar(async () => (await pz.getByTestId('parteFazenda').count()) === 2), 'Cria com todas as fazendas: grupos separados pelo nome da fazenda');
      const partes = await pz.getByTestId('parteFazenda').allInnerTexts();
      confere(/Santa Rita[\s\S]*Vacas do retiro/.test(partes.join('#').split('#')[1] ?? ''), 'o que foi lançado na Santa Rita ficou na Santa Rita');
      await printFaz('cria-todas');
      await pz.locator('select[name=fazendaAtiva]').selectOption({ label: 'Santa Rita' });
      await pz.getByText('Vacas da sede').first().waitFor({ state: 'detached' });
      await printFaz('cria-uma');

      await pz.locator('select[name=fazendaAtiva]').selectOption('');
      await novoLote('RIP sede', '30', 'Boa Vista');
      await novoLote('TIP retiro', '60', 'Santa Rita');
      await pz.goto(URL + '#/lotes');
      confere(await esperar(async () => (await pz.getByTestId('parteFazenda').count()) === 2), 'Lotes: separados por fazenda');
      await printFaz('lotes');
      await pz.locator('select[name=fazendaAtiva]').selectOption({ label: 'Santa Rita' });
      await pz.getByText('RIP sede').first().waitFor({ state: 'detached' });
      confere(await pz.getByText('TIP retiro').count() > 0, 'Lotes: escolhida a fazenda, só os lotes dela');
      await pz.locator('select[name=fazendaAtiva]').selectOption('');

      const lancar = async (valor, fazenda) => {
        await pz.goto(URL + '#/lotes');
        await pz.goto(URL + '#/financeiro?aba=lancamentos&acao=novo');
        await pz.locator('input[name=lancValor]').fill(valor);
        await pz.locator('.toast').waitFor({ state: 'hidden' }); // o aviso do lançamento anterior
        if (!fazenda) {
          await pz.getByRole('button', { name: /^Salvar/ }).click();
          await pz.locator('.toast', { hasText: 'Escolha de qual fazenda é.' }).waitFor();
          confere(true, 'gasto geral não salva sem dizer de qual fazenda é');
        }
        await pz.locator('select[name=lancFazenda]').selectOption(fazenda ? { label: fazenda } : 'todas');
        if (fazenda) await printFaz('gasto');
        await pz.getByRole('button', { name: /^Salvar/ }).click();
        await pz.locator('.toast', { hasText: 'Lançamento salvo.' }).waitFor();
      };
      await lancar('900', 'Santa Rita');
      await lancar('500', null);
      const resultado = async (fazenda) => {
        await pz.goto(URL + '#/financeiro?aba=resultado');
        await pz.locator('select[name=fazendaAtiva]').selectOption(fazenda ? { label: fazenda } : '');
        await pz.getByTestId('dicaFazenda').waitFor({ state: fazenda ? 'visible' : 'detached' });
        return Number((await pz.getByTestId('resultadoPeriodo').innerText()).replace(/[^\d,-]/g, '').replace(',', '.'));
      };
      const [rTodas, rRita, rVista] = [await resultado(null), await resultado('Santa Rita'), await resultado('Boa Vista')];
      confere(rTodas === -1400 && rRita < -900 && rVista < 0 && rVista > -500 && Math.abs(rRita + rVista - rTodas) < 0.02, `Dinheiro: Santa Rita ${rRita} + Boa Vista ${rVista} = todas ${rTodas}`);
      await resultado('Santa Rita');
      await printFaz('dinheiro');
      for (const [rota, n] of [['', 'inicio'], ['trato', 'trato'], ['pasto', 'pasto'], ['sanidade', 'saude'], ['relatorios', 'relatorios'], ['pesagem', 'pesagem'], ['funcionarios', 'funcionarios']]) {
        await pz.goto(URL + '#/' + rota);
        const ok = await pz.getByTestId('filtroFazenda').first().waitFor({ timeout: 6000 }).then(() => true, () => false);
        confere(ok, `${n}: tem a escolha da fazenda`);
        await printFaz(n);
      }
      await cz.close();
    }

    confere(erros.length === 0, 'nenhum erro de JavaScript' + (erros.length ? ': ' + erros.join(' | ') : ''));
  } catch (e) {
    console.log('ERRO: ' + e.message);
    await foto('erro').catch(() => {});
    falhas++;
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log(falhas ? `\n${falhas} verificação(ões) falharam` : '\nTudo certo');
  process.exit(falhas ? 1 : 0);
})();
