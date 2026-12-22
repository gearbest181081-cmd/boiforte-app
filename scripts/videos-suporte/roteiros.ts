// O que acontece na tela em cada passo de cada vídeo de ajuda. Os textos (legenda e fala) ficam em
// supabase/functions/_shared/ajuda.ts; aqui só os toques. Todos começam na fazenda de exemplo do próprio app.
import type { Page } from 'playwright';
import type { Gravador } from './gravador.ts';

export interface Roteiro {
  /** Deixa o app pronto antes de começar a gravar (fora do vídeo). */
  preparar: (page: Page, url: string) => Promise<void>;
  gravar: (g: Gravador, page: Page) => Promise<void>;
}

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Abre a fazenda de exemplo e volta para o Início sem o aviso "Exemplo carregado" na tela.
 * O app abre o exemplo num banco separado e com a faixa "Você está no exemplo" (src/exemplo.ts). Os vídeos ensinam
 * o app de verdade, então o gravador copia o exemplo para o banco de verdade do celular simulado e sai do exemplo.
 */
async function exemplo(page: Page, url: string) {
  await page.getByRole('button', { name: /abrir um exemplo/i }).click();
  // espera o exemplo terminar de gravar (o aviso só aparece no fim): recarregar antes perde parte dos dados
  await page.getByText('Exemplo carregado.').waitFor({ timeout: 30000 });
  await espera(800);
  await page.evaluate(copiarExemploParaOBancoDeVerdade);
  await page.goto(url);
  await page.getByText('Lotes ativos').waitFor();
  if (await page.getByTestId('faixaExemplo').count()) throw new Error('o app continuou no exemplo');
  await espera(600);
}

/** Roda no celular simulado: copia o banco do exemplo para o de verdade (criado ao abrir o app) e desliga o exemplo. */
async function copiarExemploParaOBancoDeVerdade() {
  const abrir = (nome: string) => new Promise<IDBDatabase>((ok, falha) => {
    const r = indexedDB.open(nome);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
  const fim = (t: IDBTransaction) => new Promise<void>((ok, falha) => {
    t.oncomplete = () => ok();
    t.onerror = () => falha(t.error);
    t.onabort = () => falha(t.error);
  });
  const de = await abrir('boiforte-exemplo');
  const para = await abrir('boiforte');
  const tabelas = Array.from(de.objectStoreNames);
  const faltam = tabelas.filter((t) => !para.objectStoreNames.contains(t));
  if (faltam.length) throw new Error('o banco de verdade não tem as tabelas ' + faltam.join(', '));
  const ler = de.transaction(tabelas, 'readonly');
  const dados: { tabela: string; valores: unknown[]; chaves: IDBValidKey[] }[] = [];
  for (const tabela of tabelas) {
    const st = ler.objectStore(tabela);
    const valores = st.getAll();
    const chaves = st.getAllKeys();
    chaves.onsuccess = () => dados.push({ tabela, valores: valores.result, chaves: chaves.result });
  }
  await fim(ler);
  const gravar = para.transaction(tabelas, 'readwrite');
  for (const { tabela, valores, chaves } of dados) {
    const st = gravar.objectStore(tabela);
    st.clear();
    valores.forEach((v, i) => {
      if (tabela === 'sincEstado' && (v as { chave?: string }).chave === 'exemploPronto') return; // marca só do banco do exemplo
      if (st.keyPath === null) st.put(v, chaves[i]); else st.put(v);
    });
  }
  await fim(gravar);
  de.close();
  para.close();
  localStorage.removeItem('boiforte-modo-exemplo');
}

/** Muda um registro direto no banco do celular (só para deixar o exemplo pronto antes de gravar). */
async function mudarNoBanco(page: Page, tabela: string, achar: Record<string, unknown>, mudar: Record<string, unknown>) {
  await page.evaluate(({ tabela, achar, mudar }) => new Promise<void>((ok, falha) => {
    const r = indexedDB.open('boiforte');
    r.onsuccess = () => {
      const st = r.result.transaction(tabela, 'readwrite').objectStore(tabela);
      const g = st.getAll();
      g.onsuccess = () => {
        const reg = g.result.find((x: Record<string, unknown>) => Object.entries(achar).every(([k, v]) => x[k] === v));
        if (!reg) return falha(new Error(`${tabela}: registro não achado`));
        st.put({ ...reg, ...mudar }).onsuccess = () => ok();
      };
    };
    r.onerror = () => falha(r.error);
  }), { tabela, achar, mudar });
}

const LOTE_M = 'Macho — 1º lote';
const LOTE_F = 'Fêmea — 4º lote';

export const ROTEIROS: Record<string, Roteiro> = {
  comecar: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('inicio');
      await g.mostrar(page.locator('main .grade.tres'));
      await g.passo('atalhos');
      await g.mostrar(page.locator('.atalhos'), 2000);
      await g.passo('barra');
      await g.mostrar(page.locator('nav.baixo'), 2200);
      await g.passo('menu');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }));
      await g.rolarAte(page.getByRole('heading', { name: 'Gado e pasto' }));
      await g.esperar(900);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await g.esperar(600);
      await g.passo('buscar');
      await g.escrever(page.locator('input[name=buscaMenu]'), 'vacina');
      await g.mostrar(page.getByTestId('menu-vacina'));
      await g.passo('microfone');
      await g.mostrar(page.locator('.menu-busca button.mic'), 2400);
      await g.passo('voltar');
      await g.tocar(page.getByTestId('menu-vacina'), 1600);
      await g.tocar(page.locator('header.topo .voltar'), 1200);
      await g.passo('ajuda');
      await g.mostrar(page.locator('header.topo [data-testid=ajudaTela]'), 2400);
    },
  },

  lote: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('abrir');
      await g.tocar(page.getByTestId('atalho-novoLote'), 1200);
      await g.passo('nome');
      await g.escrever(page.locator('input[name=nome]'), 'Lote 7 bois');
      await g.tocar(page.getByRole('radio', { name: /^TIP/ }), 700);
      await g.passo('sexo');
      await g.tocar(page.getByRole('radio', { name: 'Macho', exact: true }), 600);
      await g.mostrar(page.getByRole('radio', { name: /Pelo lote/ }), 1200);
      await g.mostrar(page.getByRole('radio', { name: /Por cabeça/ }), 1200);
      await g.passo('cabecas');
      await g.escrever(page.locator('input[name=qtd]'), '40');
      await g.mostrar(page.locator('input[name=dataEntrada]'), 900);
      await g.escrever(page.locator('input[name=pesoEntrada]'), '380');
      await g.passo('meta');
      await g.escrever(page.locator('input[name=pesoAlvo]'), '540');
      await g.escrever(page.locator('input[name=gmdMeta]'), '1,1');
      await g.passo('piquete');
      await g.escolher(page.locator('select[name=piquete]'), 'Retiro 1 › Piquete 3');
      const dieta = page.locator('select[name=formula]');
      const opcoes = await dieta.locator('option').allInnerTexts();
      const pe = opcoes.find((o) => /Proteico energético/.test(o));
      if (pe) await g.escolher(dieta, pe);
      await g.passo('salvar');
      await g.tocar(page.getByRole('button', { name: 'Salvar lote' }), 1500);
      await page.getByRole('heading', { name: 'Lote 7 bois' }).waitFor();
      await g.mostrar(page.getByText('Previsão').first(), 1500);
      await g.passo('compra');
      await g.tocar(page.getByRole('radio', { name: 'Dinheiro' }), 900);
      await g.tocar(page.getByRole('button', { name: 'Lançar compra' }).first(), 900);
      await g.escrever(page.locator('input[name=compraPreco]'), '3800');
      await g.escrever(page.locator('input[name=compraFrete]'), '1500');
      await g.tocar(page.getByRole('button', { name: 'Salvar compra' }), 1500);
    },
  },

  pesar: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('abrir');
      await g.tocar(page.locator('nav.baixo a.pesar'), 1200);
      await g.passo('lote');
      await g.escolher(page.locator('select[name=lote]'), `${LOTE_M} (30 cab)`);
      await g.passo('medio');
      await g.tocar(page.getByRole('radio', { name: /Peso médio/ }), 600);
      await g.escrever(page.locator('input[name=pesoMedio]'), '252');
      await g.passo('todo');
      await g.tocar(page.getByRole('radio', { name: /Lote todo/ }), 600);
      await g.escrever(page.locator('input[name=pesoTotal]'), '2520');
      await g.escrever(page.locator('input[name=qtdPesada]'), '10');
      await g.mostrar(page.getByTestId('contaMedia'));
      await g.passo('umaum');
      await g.tocar(page.getByRole('radio', { name: /Um a um/ }), 600);
      await g.escrever(page.getByLabel('Peso 1', { exact: true }), '250');
      await g.tocar(page.getByRole('button', { name: '+ Animal' }), 500);
      await g.escrever(page.getByLabel('Peso 2', { exact: true }), '258');
      await g.mostrar(page.getByTestId('contaPesados'));
      await g.passo('foto');
      await g.mostrar(page.getByRole('button', { name: /Ler o peso pela foto da balança/ }), 2000);
      await g.passo('salvar');
      await g.rolarAte(page.getByRole('radio', { name: /Peso médio/ }));
      await g.tocar(page.getByRole('radio', { name: /Peso médio/ }), 600);
      await g.tocar(page.getByRole('button', { name: 'Salvar pesagem' }), 1500);
      await page.getByTestId('pesagemSalva').waitFor();
      await g.mostrar(page.getByText('GMD desde a pesagem anterior').first(), 1800);
      await g.rolarAte(page.locator('svg.grafico').first());
      await g.passo('relatorio');
      await g.mostrar(page.getByRole('button', { name: 'Enviar PDF (com gráficos)' }), 1200);
      await g.mostrar(page.getByRole('link', { name: 'Mandar resumo em texto no WhatsApp' }), 1500);
    },
  },

  trato: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('abrir');
      await g.tocar(page.locator('nav.baixo a[href="#/trato"]'), 1200);
      await g.passo('quanto');
      await g.mostrar(page.getByTestId('totalTrato').first(), 2200);
      await g.passo('conta');
      await g.tocar(page.getByText('Como o app chegou nesse número').first(), 900);
      await g.mostrar(page.getByTestId('cartaoTrato').first().getByText(/cabeças =/).first(), 2200);
      await g.passo('marcar');
      await g.mostrar(page.getByLabel(`kg para ${LOTE_F}`, { exact: true }), 1200);
      await g.tocar(page.getByRole('checkbox', { name: `Trato ${LOTE_F}` }), 1200);
      await g.mostrar(page.getByText('Fornecido ao lote hoje').first(), 1200);
      await g.passo('abertos');
      await g.rolarAte(page.getByText(/Tratos em aberto/).first());
      await g.tocar(page.getByText(/Tratos em aberto/).first(), 1400);
      await g.passo('estoque');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-estoque'), 1100);
      await g.tocar(page.getByRole('button', { name: 'Compra de insumo' }), 800);
      await g.escolher(page.locator('select[name=insumo]'), 'Farelo de soja');
      await g.escrever(page.locator('input[name=compraKg]'), '1000');
      await g.escrever(page.locator('input[name=compraValor]'), '2600');
      await g.tocar(page.getByRole('button', { name: 'Lançar compra' }), 1500);
      await g.passo('batida');
      await g.rolarAte(page.getByRole('button', { name: 'Bater com o que tenho' }));
      await g.tocar(page.getByRole('button', { name: 'Bater com o que tenho' }), 800);
      await g.escolher(page.locator('select[name=mistura]'), 'RIP fêmeas (planilha)');
      await g.escrever(page.locator('input[name=batidaKg]'), '300');
      await g.tocar(page.getByRole('button', { name: 'Lançar batida' }), 1500);
    },
  },

  racao: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('abrir');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-nutricao'), 1200);
      await g.passo('nova');
      await g.tocar(page.getByText('+ Nova fórmula').first(), 1100);
      await g.escrever(page.locator('input[name=formulaNome]'), 'RIP da seca');
      await g.passo('tipo');
      await g.tocar(page.getByTestId('faseFormula').getByRole('radio', { name: /^RIP/ }), 700);
      await g.escolher(page.locator('select[name=tipo]'), 'rip');
      await g.passo('ingredientes');
      const receita: [string, string][] = [['Milho grão moído', '575'], ['Farelo de soja', '275'], ['Núcleo RIP (exemplo)', '150']]; // núcleo da fazenda de exemplo (src/ingredientesExemplo.ts)
      for (let i = 0; i < receita.length; i++) {
        if (i > 0) await g.tocar(page.getByRole('button', { name: '+ Ingrediente' }), 500);
        await g.escolher(page.getByLabel(`Ingrediente ${i + 1}`, { exact: true }), receita[i][0]);
        await g.escrever(page.getByLabel(`Quantidade ${i + 1}`, { exact: true }), receita[i][1]);
      }
      await g.passo('resultado');
      await g.mostrar(page.getByTestId('custoKg'), 1500);
      await g.mostrar(page.getByTestId('nut-pb'), 1500);
      await g.mostrar(page.getByText('Fórmula dentro das faixas de referência.'), 1500);
      await g.passo('salvar');
      await g.tocar(page.getByRole('button', { name: 'Salvar fórmula' }), 1500);
      await page.getByRole('link', { name: /RIP da seca/ }).waitFor();
      await g.mostrar(page.getByRole('link', { name: /RIP da seca/ }), 1200);
      await g.passo('rotulo');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.mostrar(page.getByTestId('menu-rotulo'), 2200);
    },
  },

  vacina: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('abrir');
      await g.tocar(page.getByTestId('atalho-vacina'), 1200);
      await g.passo('lote');
      await g.tocar(page.locator('a.cartao', { hasText: LOTE_M }), 1300);
      await g.passo('nova');
      await g.tocar(page.getByRole('button', { name: '+ Aplicação ou agendamento' }), 900);
      await g.passo('preencher');
      await g.escolher(page.locator('select[name=sanTipo]'), 'vermifugo');
      await g.escrever(page.locator('input[name=sanProduto]'), 'Ivermectina 1%');
      await g.escrever(page.locator('input[name=sanCusto]'), '240');
      await g.escrever(page.locator('input[name=sanCarencia]'), '35');
      await g.passo('repetir');
      await g.escrever(page.locator('input[name=sanRepetir]'), '90');
      await g.passo('salvar');
      await g.tocar(page.getByRole('button', { name: 'Salvar', exact: true }), 1400);
      await g.mostrar(page.getByText('Em carência até').first(), 1600);
      await g.mostrar(page.getByRole('heading', { name: 'Agendado' }), 1200);
      await g.passo('sanidade');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-sanidade'), 1300);
      await g.mostrar(page.locator('main h2, main h3').first(), 1600);
    },
  },

  venda: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('abrir');
      await g.tocar(page.getByTestId('atalho-venda'), 1200);
      await g.tocar(page.locator('a.cartao', { hasText: LOTE_M }), 1300);
      await g.passo('minimo');
      await g.mostrar(page.getByTestId('precoMinimo'), 2200);
      await g.passo('venda');
      const formAberto = await page.locator('input[name=saidaCab]').isVisible().catch(() => false);
      if (formAberto) await g.mostrar(page.getByRole('button', { name: 'Venda ou morte' }), 900);
      else await g.tocar(page.getByRole('button', { name: 'Venda ou morte' }), 900);
      await g.escrever(page.locator('input[name=saidaCab]'), '10');
      await g.escrever(page.locator('input[name=saidaPeso]'), '520');
      await g.escrever(page.locator('input[name=saidaPreco]'), '320');
      await g.passo('liquido');
      await g.mostrar(page.getByText(/Líquido:/).first(), 2200);
      await g.passo('morte');
      await g.tocar(page.getByRole('radio', { name: 'Morte', exact: true }), 800);
      await g.escrever(page.locator('input[name=saidaCab]'), '1');
      await g.passo('salvar');
      await g.tocar(page.getByRole('button', { name: 'Salvar', exact: true }), 1500);
      await g.mostrar(page.getByRole('heading', { name: 'Saídas' }), 1600);
    },
  },

  pasto: {
    async preparar(page, url) {
      await exemplo(page, url);
      // no exemplo o Retiro 1 já está todo dividido: aumenta a área para caber um piquete novo
      await mudarNoBanco(page, 'modulos', { nome: 'Retiro 1' }, { areaHa: 70 });
      await page.goto(url);
      await page.getByText('Lotes ativos').waitFor();
      await espera(500);
    },
    async gravar(g, page) {
      await g.passo('fazenda');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-fazenda'), 1300);
      await g.mostrar(page.getByTestId('areaModulo').first(), 1600);
      await g.passo('piquete');
      await g.tocar(page.getByRole('button', { name: '+ Piquete' }).first(), 800);
      await g.escrever(page.getByLabel('Nome do piquete', { exact: true }), 'Piquete 4');
      await g.escrever(page.locator('input[name=piqueteArea]'), '20');
      await g.escrever(page.getByLabel('Capim', { exact: true }), 'Mombaça');
      await g.tocar(page.getByRole('button', { name: 'Salvar piquete' }), 1300);
      await g.passo('mapa');
      await g.mostrar(page.getByRole('button', { name: /Importar mapa do Google Earth/ }).first(), 2400);
      await g.passo('mover');
      await g.tocar(page.getByRole('link', { name: 'Início', exact: true }), 1000);
      await g.tocar(page.getByTestId('atalho-mover'), 1200);
      await g.passo('escolher');
      await g.escolher(page.locator('select[name=moverQuem]'), `Lote ${LOTE_M}`);
      await g.escrever(page.locator('input[name=alturaSaida]'), '30');
      await g.escolher(page.locator('select[name=moverPara]'), 'Retiro 1 › Piquete 4');
      await g.escrever(page.locator('input[name=alturaEntrada]'), '85');
      await g.tocar(page.getByTestId('salvarMover'), 1600);
      await g.passo('pasto');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-pasto'), 1300);
      await g.mostrar(page.getByTestId('moduloPasto').first(), 2400);
    },
  },

  dinheiro: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('abrir');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-financeiro'), 1300);
      await g.passo('resultado');
      await g.mostrar(page.getByRole('radio', { name: 'Este ano' }), 1200);
      await g.mostrar(page.getByRole('heading', { name: /DRE do período/ }), 1200);
      await g.rolarAte(page.getByText('Total de despesas').first());
      await g.mostrar(page.getByTestId('resultadoPeriodo').or(page.getByText(/Resultado/).first()).first(), 2000);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await g.esperar(600);
      await g.passo('lancar');
      await g.rolarAte(page.getByRole('button', { name: '+ Lançar despesa ou receita' }));
      await g.tocar(page.getByRole('button', { name: '+ Lançar despesa ou receita' }), 1000);
      await g.escrever(page.locator('input[name=lancValor]'), '850');
      await g.escrever(page.locator('input[name=lancDesc]'), 'Conta de luz');
      await g.tocar(page.getByRole('button', { name: /^Salvar/ }).first(), 1300);
      await g.passo('fixos');
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await g.esperar(500);
      await g.tocar(page.getByRole('radio', { name: 'Custos fixos' }), 1000);
      await g.mostrar(page.locator('input[name=fixoNome]'), 1600);
      await g.passo('relatorios');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-relatorios'), 1300);
      await g.mostrar(page.getByRole('button', { name: 'PDF', exact: true }).first(), 1500);
      await g.passo('whatsapp');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-whatsapp'), 1300);
      await g.mostrar(page.locator('input[name=whatsDono]'), 1200);
      await g.mostrar(page.getByTestId('mandarDono'), 2000);
    },
  },

  cria: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('abrir');
      await g.tocar(page.getByTestId('cartaoCria'), 1300);
      await g.passo('grupo');
      await g.tocar(page.getByRole('link', { name: '+ Grupo de manejo' }), 1000);
      await g.escrever(page.locator('input[name=grupoNome]'), 'Vacas do retiro');
      const piq = page.locator('select[name=grupoPiquete]');
      const op = (await piq.locator('option').allInnerTexts()).find((o) => /Piquete 3/.test(o));
      if (op) await g.escolher(piq, op);
      await g.tocar(page.getByRole('button', { name: 'Salvar' }), 1300);
      await g.passo('animal');
      await g.tocar(page.getByRole('link', { name: '+ Animal neste grupo' }), 1000);
      await g.escrever(page.locator('input[name=criaBrinco]'), '9001');
      await g.escrever(page.locator('input[name=criaRaca]'), 'Nelore');
      await g.tocar(page.getByRole('button', { name: 'Salvar' }), 1400);
      await page.getByRole('heading', { name: 'Crias e reprodução' }).waitFor();
      await g.passo('parto');
      for (let i = 0; i < 3 && !(await page.getByRole('link', { name: 'Lançar parto' }).isVisible().catch(() => false)); i++) {
        await g.tocar(page.locator('header.topo .voltar'), 1000);
      }
      await g.tocar(page.getByRole('link', { name: 'Lançar parto' }), 1100);
      await g.escolher(page.locator('select[name=evVaca]'), '9001');
      await g.escrever(page.locator('input[name=evBzBrinco]'), '9001-1');
      await g.tocar(page.getByRole('radio', { name: 'Fêmea' }), 500);
      await g.escrever(page.locator('input[name=evBzPeso]'), '31');
      await g.tocar(page.getByRole('button', { name: 'Salvar' }), 1400);
      await page.getByRole('heading', { name: 'Até a desmama' }).waitFor();
      await g.mostrar(page.getByText('Desmama prevista').first(), 1400);
      await g.passo('desmama');
      for (let i = 0; i < 3 && !(await page.getByRole('radio', { name: 'Desmama' }).isVisible().catch(() => false)); i++) {
        await g.tocar(page.locator('header.topo .voltar'), 1000);
      }
      await g.tocar(page.getByRole('radio', { name: 'Desmama' }), 1200);
      await g.mostrar(page.locator('main').getByText(/desmama/i).nth(1), 1600);
      await g.passo('decisoes');
      await g.tocar(page.getByRole('radio', { name: 'IPM' }), 1200);
      await g.tocar(page.getByRole('radio', { name: 'Decisões' }), 1400);
    },
  },

  lixeira: {
    preparar: exemplo,
    async gravar(g, page) {
      await g.passo('desfazer');
      await g.tocar(page.locator('a.cartao', { hasText: LOTE_F }), 1300);
      await g.rolarAte(page.getByRole('button', { name: 'Apagar', exact: true }));
      await g.tocar(page.getByRole('button', { name: 'Apagar', exact: true }), 900);
      const toast = page.locator('.toast');
      await toast.getByText('Foi para a Lixeira').waitFor();
      await g.tocar(toast.getByRole('button', { name: 'Desfazer' }), 1400);
      await page.getByText('Pronto, voltou.').waitFor();
      await g.passo('lixeira');
      await g.tocar(page.locator('a.cartao', { hasText: LOTE_F }), 1200);
      await g.rolarAte(page.getByRole('button', { name: 'Apagar', exact: true }));
      await g.tocar(page.getByRole('button', { name: 'Apagar', exact: true }), 900);
      await toast.getByText('Foi para a Lixeira').waitFor();
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-lixeira'), 1300);
      const item = page.getByTestId('item-lixeira').filter({ hasText: `Lote ${LOTE_F}` });
      await g.tocar(item.getByRole('button', { name: /Restaurar/ }), 1500);
      await g.passo('copia');
      await g.tocar(page.getByRole('link', { name: 'Menu', exact: true }), 900);
      await g.tocar(page.getByTestId('menu-copia'), 1300);
      await g.mostrar(page.getByRole('button', { name: 'Fazer cópia' }), 2000);
      await g.passo('nuvem');
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await g.esperar(700);
      await g.mostrar(page.locator('main > a.alerta').first(), 2400);
    },
  },
};
