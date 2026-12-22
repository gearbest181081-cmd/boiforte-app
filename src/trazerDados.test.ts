import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { BoiForteDB, db, registrarSaida, usarBanco } from './db';
import { gerarXlsx, dataCel } from './exportar';
import { lerCsv, lerPlanilha, type Cel } from './lerPlanilha';
import {
  abaDaFicha, abasModelo, acharCabecalho, adivinharTipo, carregarExistentes, dataNoCabecalho, desfazerImportacao, fraseResumo, gravarPlano,
  lerCategoriaCria, lerCategoriaFin, lerData, lerFase, lerNumero, lerPeso, lerSexo, mapearColunas, montarPrevia, obsDaPesagem, PESO_DIA, separarLinhas,
  type Opcoes, type TipoDado,
} from './trazerDados';
import { restaurar } from './lixeira';

const HOJE = '2026-12-01';
let n = 0;
let propId = 0;
beforeEach(async () => {
  usarBanco(new BoiForteDB('trazer-' + n++));
  propId = await db.propriedades.add({ nome: 'Fazenda Teste', criadoEm: 0 });
});
const op = (o: Partial<Opcoes> = {}): Opcoes => ({
  hoje: HOJE, propriedadeId: propId, dataPadrao: HOJE, loteDestino: null, nomeLoteNovo: '', faseNova: 'rip', sexoNovo: 'macho',
  grupoDestino: null, nomeGrupoNovo: '', ...o,
});

/** Lê, adivinha, monta a prévia (como a tela faz). */
async function preparar(linhas: Cel[][], o: Partial<Opcoes> = {}, tipo?: TipoDado) {
  const cab = acharCabecalho(linhas, HOJE);
  const leitura = separarLinhas(linhas, HOJE, cab);
  const g = adivinharTipo(leitura, HOJE, cab != null ? linhas[cab] : undefined);
  const t = tipo ?? g.tipo;
  const mapa = tipo && tipo !== g.tipo ? mapearColunas(tipo, leitura, HOJE, cab != null ? linhas[cab] : undefined).mapa : g.mapa;
  const previa = montarPrevia(t, leitura, mapa, await carregarExistentes(), op(o));
  return { cab, leitura, tipo: g.tipo, mapa, previa };
}

describe('valores do jeito brasileiro', () => {
  it('números', () => {
    expect(lerNumero('1.234,56')).toBe(1234.56);
    expect(lerNumero('320,5')).toBe(320.5);
    expect(lerNumero('320.5')).toBe(320.5);
    expect(lerNumero('R$ 2.610,00')).toBe(2610);
    expect(lerNumero('1.234')).toBe(1234);
    expect(lerNumero('0.850')).toBe(0.85);
    expect(lerNumero('12.500.000')).toBe(12500000);
    expect(lerNumero('1,234,567')).toBe(1234567);
    expect(lerNumero('320 kg')).toBe(320);
    expect(lerNumero('(50,00)')).toBe(-50);
    expect(lerNumero('-R$ 50')).toBe(-50);
    expect(lerNumero('abc')).toBeNull();
    expect(lerNumero(312.5)).toBe(312.5);
  });
  it('peso com três casas ("352.500", como algumas balanças escrevem) é 352,5 kg', () => {
    expect(lerPeso('352.500')).toBe(352.5);
    expect(lerPeso('98.250 kg')).toBe(98.25);
    expect(lerPeso('1.050')).toBe(1050); // touro: cabe como milhar
    expect(lerPeso('352,500')).toBe(352.5);
    expect(lerPeso(352500)).toBe(352500); // número de verdade: fica fora do normal e é recusado
    expect(lerNumero('352.500')).toBe(352500);
  });
  it('datas', () => {
    expect(lerData('10/01/2026', HOJE)).toBe('2026-01-10');
    expect(lerData('5/3/26', HOJE)).toBe('2026-03-05');
    expect(lerData('2026-01-10', HOJE)).toBe('2026-01-10');
    expect(lerData('10-jan-2026', HOJE)).toBe('2026-01-10');
    expect(lerData('10 de março de 2026', HOJE)).toBe('2026-03-10');
    expect(lerData('31/02/2026', HOJE)).toBeNull();
    expect(lerData(46032, HOJE)).toBe('2026-01-10'); // número de série do Excel
    expect(lerData({ data: '2026-01-10' }, HOJE)).toBe('2026-01-10');
    // Ficha sem ano: o ano de hoje, ou o anterior se cairia no futuro.
    expect(lerData('10/01', HOJE)).toBe('2026-01-10');
    expect(lerData('20/12', HOJE)).toBe('2025-12-20');
    expect(lerData('15 mar', HOJE)).toBe('2026-03-15');
  });
  it('sexo, fase, categorias', () => {
    expect(lerSexo('M')).toBe('macho');
    expect(lerSexo('Fêmea')).toBe('femea');
    expect(lerSexo('novilhas')).toBe('femea');
    expect(lerSexo('x')).toBeNull();
    expect(lerFase('RIP')).toBe('rip');
    expect(lerFase('Terminação')).toBe('tip');
    // fases que saíram do app: a planilha antiga entra na equivalente
    expect(lerFase('Recria')).toBe('rip');
    expect(lerFase('Engorda a pasto')).toBe('tip');
    expect(lerFase('confinado')).toBe('confinamento');
    expect(lerCategoriaCria('Vaca parida')).toEqual({ categoria: 'matriz', sexo: 'femea' });
    expect(lerCategoriaCria('Bezerra')).toEqual({ categoria: 'bezerro', sexo: 'femea' });
    expect(lerCategoriaCria('touro')).toEqual({ categoria: 'touro', sexo: 'macho' });
    expect(lerCategoriaFin('Diesel trator', 'despesa')).toBe('combustivel');
    expect(lerCategoriaFin('Vacina aftosa', 'despesa')).toBe('sanidade');
    expect(lerCategoriaFin('Salário vaqueiro', 'despesa')).toBe('mao_obra');
    expect(lerCategoriaFin('Venda de 10 vacas', 'receita')).toBe('venda_animais');
    expect(lerCategoriaFin('Cafezinho', 'despesa')).toBe('outros');
  });
  it('data no nome da coluna (planilha larga)', () => {
    expect(dataNoCabecalho('Peso 10/01/2026', HOJE)).toBe('2026-01-10');
    expect(dataNoCabecalho('10/03', HOJE)).toBe('2026-03-10');
    expect(dataNoCabecalho({ data: '2026-02-01' }, HOJE)).toBe('2026-02-01');
    expect(dataNoCabecalho('Peso', HOJE)).toBeNull();
    expect(dataNoCabecalho('Brinco', HOJE)).toBeNull();
  });
});

describe('ler arquivos', () => {
  it('CSV com ponto e vírgula, aspas e acento do Excel (windows-1252)', () => {
    const texto = 'Brinco;Peso;Obs\r\n101;312,5;"tem ; dentro"\r\n\r\n102;298;"diz ""oi"""\r\n';
    const bytes = new Uint8Array([...texto].map((c) => c.charCodeAt(0)));
    const l = lerCsv(bytes);
    expect(l[0]).toEqual(['Brinco', 'Peso', 'Obs']);
    expect(l[1]).toEqual(['101', '312,5', 'tem ; dentro']);
    expect(l[2]).toEqual([]); // linha vazia fica, para o número da linha bater
    expect(l[3]).toEqual(['102', '298', 'diz "oi"']);
    // "Raça" salvo pelo Excel em windows-1252
    expect(lerCsv(new Uint8Array([0x52, 0x61, 0xe7, 0x61, 0x3b, 0x53, 0x65, 0x78, 0x6f]))[0]).toEqual(['Raça', 'Sexo']);
  });
  it('CSV com vírgula', () => {
    expect(lerCsv('Lote,Cabeças\nA,30\n')[1]).toEqual(['A', '30']);
  });
  it('xlsx do próprio app (título, linha vazia e cabeçalho; datas de verdade)', () => {
    const x = gerarXlsx([{ titulo: 'Pesagens', cabecalho: ['Lote', 'Data', 'Peso médio'], linhas: [['Lote A', dataCel('2026-10-01'), 300.5]] }]);
    const [aba] = lerPlanilha(x, 'r.xlsx');
    expect(aba.nome).toBe('Pesagens');
    expect(acharCabecalho(aba.linhas, HOJE)).toBe(2);
    expect(aba.linhas[3]).toEqual(['Lote A', { data: '2026-10-01' }, 300.5]);
  });
  it('xlsx do Excel com textos compartilhados, data com formato próprio e aba escondida', () => {
    const xml = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8"?>${s}`);
    const arq = zipSync({
      '[Content_Types].xml': xml('<Types/>'),
      'xl/workbook.xml': xml('<workbook xmlns:r="r"><sheets><sheet name="Oculta" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Gado &amp; Peso" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': xml('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>'),
      'xl/sharedStrings.xml': xml('<sst><si><t>Brinco</t></si><si><r><t>Peso </t></r><r><t xml:space="preserve">(kg)</t></r></si><si><t>Data</t></si><si><t>A&amp;B</t></si></sst>'),
      'xl/styles.xml': xml('<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd/mm/yy;@"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="4"/></cellXfs></styleSheet>'),
      'xl/worksheets/sheet1.xml': xml('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>'
        + '<row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3" s="2"><v>312.5</v></c><c r="C3" s="1"><v>46032</v></c></row>'
        + '<row r="4"><c r="A4" t="inlineStr"><is><t>102</t></is></c><c r="C4" t="str"><f>A1</f><v>texto</v></c></row></sheetData></worksheet>'),
      'xl/worksheets/sheet2.xml': xml('<worksheet><sheetData/></worksheet>'),
    });
    const abas = lerPlanilha(arq, 'x.xlsx');
    expect(abas.map((a) => a.nome)).toEqual(['Gado & Peso']);
    expect(abas[0].linhas[0]).toEqual(['Brinco', 'Peso (kg)', 'Data']);
    expect(abas[0].linhas[1]).toEqual([]);
    expect(abas[0].linhas[2]).toEqual(['A&B', 312.5, { data: '2026-01-10' }]);
    expect(abas[0].linhas[3]).toEqual(['102', null, 'texto']);
  });
  it('xlsx do Excel antigo do Mac (datas contadas desde 1904)', () => {
    const xml = (t: string) => strToU8(`<?xml version="1.0"?>${t}`);
    const arq = (pr: string) => zipSync({
      'xl/workbook.xml': xml(`<workbook>${pr}<sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>`),
      'xl/_rels/workbook.xml.rels': xml('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/styles.xml': xml('<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'),
      'xl/worksheets/sheet1.xml': xml('<worksheet><sheetData><row r="1"><c r="A1" s="1"><v>44570</v></c></row></sheetData></worksheet>'),
    });
    expect(lerPlanilha(arq('<workbookPr date1904="1"/>'), 'x.xlsx')[0].linhas[0]).toEqual([{ data: '2026-01-10' }]);
    expect(lerPlanilha(arq('<workbookPr/>'), 'x.xlsx')[0].linhas[0]).toEqual([{ data: '2022-01-09' }]);
  });
  it('avisa em português quando o arquivo não serve', () => {
    expect(() => lerPlanilha(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), 'velha.xls')).toThrow(/formato antigo/);
    expect(() => lerPlanilha(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), 'x.xlsx')).toThrow(/Não consegui abrir/);
    expect(() => lerPlanilha(new Uint8Array(), 'x.csv')).toThrow(/vazio/);
  });
});

describe('adivinha o que é a planilha', () => {
  it('lista de lotes', async () => {
    const r = await preparar([['Controle dos lotes'], [], ['Lote', 'Qtd', 'Fase', 'Sexo', 'Data de entrada', 'Peso médio', 'R$/cab'],
      ['Macho 1º lote', 30, 'Recria', 'M', '28/09/2026', 260, 'R$ 3.260,00'], ['Fêmea 4º lote', 40, 'RIP', 'F', '30/09/2026', 230, 2610]]);
    expect(r.cab).toBe(2);
    expect(r.tipo).toBe('lotes');
    expect(r.mapa).toEqual(['nome', 'cabecas', 'fase', 'sexo', 'dataEntrada', 'pesoEntrada', 'precoCab']);
  });
  it('pesagens dos lotes (lote repete)', async () => {
    const r = await preparar([['Lote', 'Data', 'Peso', 'Cab'], ['A', '01/09/2026', 280, 30], ['A', '01/10/2026', 300, 30], ['B', '01/10/2026', 250, 20]]);
    expect(r.tipo).toBe('pesagensLote');
  });
  it('pesos por brinco, inclusive uma coluna por dia', async () => {
    expect((await preparar([['Brinco', 'Peso'], ['101', 300]])).tipo).toBe('animais');
    const larga = await preparar([['Nº', 'Raça', 'Peso 10/01/2026', 'Peso 10/03/2026'], ['101', 'Nelore', 250, 290]]);
    expect(larga.tipo).toBe('animais');
    expect(larga.mapa).toEqual(['brinco', 'raca', PESO_DIA + '2026-01-10', PESO_DIA + '2026-03-10']);
  });
  it('Cria', async () => {
    expect((await preparar([['Brinco', 'Categoria', 'Nascimento', 'Mãe'], ['V1', 'Vaca', '01/01/2020', '']])).tipo).toBe('cria');
  });
  it('dinheiro (livro caixa)', async () => {
    const r = await preparar([['Data', 'Histórico', 'Entrada', 'Saída', 'Saldo'], ['05/11/2026', 'Diesel', '', '850,00', '']]);
    expect(r.tipo).toBe('financeiro');
    expect(r.mapa.slice(0, 4)).toEqual(['data', 'descricao', 'entrada', 'saida']);
  });
  it('sem cabeçalho: colunas com letra e a pessoa escolhe', async () => {
    const r = await preparar([[101, 300], [102, 310]]);
    expect(r.cab).toBeNull();
    expect(r.leitura.colunas).toEqual(['Coluna A', 'Coluna B']);
  });
});

describe('prévia e gravação', () => {
  it('lotes: cria com pesagem de entrada e compra; recusa repetido, sem cabeças e lote que já existe', async () => {
    await db.lotes.add({ propriedadeId: propId, nome: 'Velho', fase: 'rip', sexo: 'macho', controle: 'lote', qtdCabecas: 10, dataEntrada: '2026-01-01', criadoEm: 0 });
    const r = await preparar([['Lote', 'Cabeças', 'Fase', 'Data entrada', 'Peso entrada', 'Preço por cabeça', 'GMD'],
      ['Macho 1º lote', 30, 'Recria', '28/09/2026', 260, 3260, 850],
      ['velho', 5, 'Recria', '01/10/2026', 200, '', ''],
      ['Macho 1º lote', 30, 'Recria', '28/09/2026', 260, '', ''],
      ['Sem cab', '', 'TIP', '28/09/2026', 400, '', ''],
      ['Futuro', 3, 'TIP', '28/09/2027', 400, '', ''],
      ['Total', 65, '', '', '', '', '']]);
    expect(r.previa.linhas.map((l) => l.motivo ?? 'ok')).toEqual(['ok', 'Já existe um lote com esse nome', 'Lote repetido na planilha', 'Cabeças precisa ser um número inteiro', 'Data de entrada no futuro (28/09/2027)', 'Linha de total']);
    expect(r.previa.resumo).toMatchObject({ lotes: 1, pesagens: 1, compras: 1 });
    expect(fraseResumo(r.previa.resumo)).toBe('1 lote novo, 1 pesagem e 1 compra de gado');
    const imp = await gravarPlano(r.previa.plano, propId);
    const l = (await db.lotes.filter((x) => x.nome === 'Macho 1º lote').first())!;
    expect(l).toMatchObject({ qtdCabecas: 30, dataEntrada: '2026-09-28', fase: 'rip', gmdMeta: 0.85 });
    expect((await db.pesagens.where('loteId').equals(l.id!).first())).toMatchObject({ pesoMedio: 260, qtdPesada: 30, obs: 'Entrada' });
    expect((await db.lancamentos.where('loteId').equals(l.id!).first())).toMatchObject({ valor: 97800, origem: 'compra_lote', compraQtd: 30, compraPreco: 3260 });
    // Desfazer: tudo para a lixeira, e volta pela lixeira.
    const pacote = await desfazerImportacao(imp);
    expect(await db.lotes.count()).toBe(1);
    expect(await db.pesagens.count()).toBe(0);
    await restaurar(pacote!);
    expect(await db.lotes.count()).toBe(2);
    expect(await db.lancamentos.count()).toBe(1);
  });

  it('pesos por brinco: cria o lote (individual), os animais e uma pesagem por dia', async () => {
    const r = await preparar([['Brinco', 'Lote', 'Sexo', 'Peso 10/01/2026', 'Peso 10/03/2026'],
      ['101', 'Garrotes', 'M', 250, 290], ['102', 'Garrotes', 'M', 240, ''], ['101', 'Garrotes', 'M', 0, 2], ['', 'Garrotes', 'M', 200, 230], ['103', 'Garrotes', 'M', 'abc', 300]]);
    expect(r.previa.linhas.map((l) => l.motivo ?? 'ok')).toEqual(['ok', 'ok', 'Peso "0" do dia 10/01/2026 fora do normal', 'Sem o brinco', 'Peso "abc" do dia 10/01/2026 fora do normal']);
    expect(r.previa.resumo).toMatchObject({ lotes: 1, animais: 2, pesagens: 2 });
    await gravarPlano(r.previa.plano, propId);
    const l = (await db.lotes.toArray())[0];
    expect(l).toMatchObject({ nome: 'Garrotes', controle: 'individual', qtdCabecas: 2, dataEntrada: '2026-01-10', sexo: 'macho' });
    const ps = await db.pesagens.orderBy('data').toArray();
    expect(ps.map((p) => [p.data, p.pesoMedio, p.qtdPesada])).toEqual([['2026-01-10', 245, 2], ['2026-03-10', 290, 1]]);
    expect((await db.animais.toArray()).map((a) => a.brinco)).toEqual(['101', '102']);
  });

  it('ficha de papel com coluna Obs: a observação de cada animal vai para o animal e para a pesagem', async () => {
    const aba = abaDaFicha({ colunas: ['Brinco', 'Peso (kg)', 'Sexo', 'Obs'], linhas: [['1021', '312,5', 'M', null], ['1023', '305,5', 'M', 'manca'], ['1027', '301', 'M', 'manca']],
      dataGeral: '18/11/26', loteGeral: 'Pasto 3 - Garrotes' });
    const r = await preparar(aba.linhas);
    expect(r.tipo).toBe('animais');
    expect(r.mapa).toContain('obs');
    expect(r.previa.linhas.map((l) => l.texto)[1]).toMatch(/Obs\.: manca$/);
    await gravarPlano(r.previa.plano, propId, 'Trazida da ficha de papel');
    expect((await db.animais.toArray()).map((a) => [a.brinco, a.obs])).toEqual([['1021', undefined], ['1023', 'manca'], ['1027', 'manca']]);
    expect((await db.pesagens.toArray())[0].obs).toBe('Trazida da ficha de papel. Obs.: 1023: manca; 1027: manca');
  });

  it('pesos por brinco num lote que já existe: usa os animais dele e aumenta as cabeças; recusa brinco de outro lote', async () => {
    const a = await db.lotes.add({ propriedadeId: propId, nome: 'A', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: 1, dataEntrada: '2026-01-01', criadoEm: 0 });
    const b = await db.lotes.add({ propriedadeId: propId, nome: 'B', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: 1, dataEntrada: '2026-01-01', criadoEm: 0 });
    await db.animais.add({ loteId: a, brinco: '1', ativo: true, criadoEm: 0 });
    await db.animais.add({ loteId: b, brinco: '9', ativo: true, criadoEm: 0 });
    const r = await preparar([['Brinco', 'Peso'], ['1', 300], ['2', 310], ['9', 320]], { loteDestino: a, dataPadrao: '2026-11-01' });
    expect(r.previa.linhas.map((l) => l.motivo ?? 'ok')).toEqual(['ok', 'ok', 'Esse brinco já está no lote B']);
    expect(r.previa.avisos[0]).toMatch(/Sem coluna de data/);
    const imp = await gravarPlano(r.previa.plano, propId);
    expect((await db.lotes.get(a))!.qtdCabecas).toBe(2);
    expect(await db.animais.where('loteId').equals(a).count()).toBe(2);
    const pg = (await db.pesagens.where('loteId').equals(a).first())!;
    expect(pg).toMatchObject({ data: '2026-11-01', tipo: 'individual', pesoMedio: 305, qtdPesada: 2 });
    // Mesma planilha de novo: a pesagem do dia já existe.
    const de_novo = await preparar([['Brinco', 'Peso'], ['1', 300]], { loteDestino: a, dataPadrao: '2026-11-01' });
    expect(de_novo.previa.linhas[0].motivo).toBe('O lote já tem pesagem em 01/11/2026');
    await desfazerImportacao(imp);
    expect((await db.lotes.get(a))!.qtdCabecas).toBe(1);
    expect(await db.animais.where('loteId').equals(a).count()).toBe(1);
  });

  it('lote com parte vendida: trazer o peso dos que ficaram não devolve as cabeças vendidas', async () => {
    const a = await db.lotes.add({ propriedadeId: propId, nome: 'A', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: 4, dataEntrada: '2026-01-01', criadoEm: 0 });
    for (const b of ['1', '2', '3', '4']) await db.animais.add({ loteId: a, brinco: b, ativo: true, criadoEm: 0 });
    await registrarSaida(a, { data: '2026-10-01', tipo: 'venda', cabecas: 2, modo: 'cabeca', preco: 3000 });
    const r = await preparar([['Brinco', 'Peso'], ['1', 300], ['2', 310]], { loteDestino: a, dataPadrao: '2026-11-01' });
    await gravarPlano(r.previa.plano, propId);
    expect((await db.lotes.get(a))!.qtdCabecas).toBe(2);
  });

  it('desfazer tira só as cabeças que a planilha somou, mesmo com venda no meio', async () => {
    const a = await db.lotes.add({ propriedadeId: propId, nome: 'A', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: 2, dataEntrada: '2026-01-01', criadoEm: 0 });
    for (const b of ['1', '2']) await db.animais.add({ loteId: a, brinco: b, ativo: true, criadoEm: 0 });
    const r = await preparar([['Brinco', 'Peso'], ['3', 300], ['4', 310]], { loteDestino: a, dataPadrao: '2026-11-01' });
    const imp = await gravarPlano(r.previa.plano, propId);
    expect((await db.lotes.get(a))!.qtdCabecas).toBe(4);
    await registrarSaida(a, { data: '2026-11-20', tipo: 'morte', cabecas: 1 });
    await desfazerImportacao(imp);
    expect((await db.lotes.get(a))!.qtdCabecas).toBe(1);
  });

  it('brinco de lote encerrado (ou de animal vendido) pode ser usado de novo; o mesmo brinco em dois lotes vai para o certo', async () => {
    const velho = await db.lotes.add({ propriedadeId: propId, nome: 'Velho', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: 0, encerrado: true, dataEntrada: '2025-01-01', criadoEm: 0 });
    const a = await db.lotes.add({ propriedadeId: propId, nome: 'A', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: 1, dataEntrada: '2026-01-01', criadoEm: 0 });
    const b = await db.lotes.add({ propriedadeId: propId, nome: 'B', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: 2, dataEntrada: '2026-01-01', criadoEm: 0 });
    await db.animais.add({ loteId: velho, brinco: '7', ativo: true, criadoEm: 0 });
    const a1 = await db.animais.add({ loteId: a, brinco: 'B-1', ativo: true, criadoEm: 0 });
    await db.animais.add({ loteId: b, brinco: 'B-1', ativo: true, criadoEm: 0 });
    await db.animais.add({ loteId: b, brinco: '8', ativo: false, saida: '2026-05-01', motivoSaida: 'venda', criadoEm: 0 });
    // "B 1" na planilha é o mesmo "B-1" do cadastro
    const r = await preparar([['Brinco', 'Peso'], ['B 1', 300], ['7', 310], ['8', 320]], { loteDestino: a, dataPadrao: '2026-11-01' });
    expect(r.previa.linhas.map((l) => l.motivo ?? 'ok')).toEqual(['ok', 'ok', 'ok']);
    await gravarPlano(r.previa.plano, propId);
    const pg = (await db.pesagens.where('loteId').equals(a).first())!;
    expect(pg.pesos).toHaveLength(3);
    expect(pg.pesos![0]).toEqual({ animalId: a1, peso: 300 });
    // e na Cria o brinco do lote encerrado também volta a valer
    const c = await preparar([['Brinco', 'Categoria', 'Grupo'], ['7', 'vaca', 'Vacas']], {}, 'cria');
    expect(c.previa.linhas[0].motivo).toMatch(/Já existe um animal/); // agora está no lote A
  });

  it('muitas observações: a pesagem é gravada com as que cabem e a prévia avisa', async () => {
    const itens = Array.from({ length: 40 }, (_, i) => ({ brinco: String(100 + i), obs: 'manca da pata esquerda' }));
    const o = obsDaPesagem('Trazida da planilha', itens);
    expect(o.texto.length).toBeLessThanOrEqual(300);
    expect(o.texto).toMatch(/^Trazida da planilha\. Obs\.: 100: manca da pata esquerda; 101: /);
    expect(o.faltaram).toBeGreaterThan(20);
    expect(obsDaPesagem('X', [{ brinco: '1' }])).toEqual({ texto: 'X', faltaram: 0 });
    const r = await preparar([['Brinco', 'Lote', 'Peso', 'Obs'], ...itens.map((i) => [i.brinco, 'Novo', 300, i.obs])], { dataPadrao: '2026-11-01' });
    expect(r.previa.avisos.join(' ')).toMatch(/Muitas observações na pesagem de 01\/11\/2026/);
    await gravarPlano(r.previa.plano, propId);
    expect(await db.pesagens.count()).toBe(1);
    expect((await db.animais.toArray()).every((a) => a.obs === 'manca da pata esquerda')).toBe(true);
  });

  it('linha recusada não cria lote novo', async () => {
    await db.lotes.add({ propriedadeId: propId, nome: 'Outro', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: 1, dataEntrada: '2026-01-01', criadoEm: 0 }).then((id) => db.animais.add({ loteId: id, brinco: '1', ativo: true, criadoEm: 0 }));
    const r = await preparar([['Brinco', 'Lote', 'Peso'], ['1', 'Novo', 300]], { dataPadrao: '2026-11-01' });
    expect(r.previa.linhas[0].motivo).toBe('Esse brinco já está no lote Outro');
    expect(r.previa.plano.lotes).toEqual([]);
    expect(fraseResumo(r.previa.resumo)).toBe('nada');
  });

  it('sem coluna de lote e sem escolher o lote: pede o lote', async () => {
    const r = await preparar([['Brinco', 'Peso'], ['1', 300]]);
    expect(r.previa.linhas[0].motivo).toMatch(/escolha o lote/);
    const novo = await preparar([['Brinco', 'Peso'], ['1', 300]], { loteDestino: 'novo', nomeLoteNovo: 'Bezerros 2026', faseNova: 'rip' });
    expect(novo.previa.plano.lotes[0]).toMatchObject({ nome: 'Bezerros 2026', fase: 'rip', cabecas: 1 });
  });

  it('pesagens dos lotes: lote novo pega a primeira data e as cabeças; pesagem repetida fica de fora', async () => {
    const r = await preparar([['Lote', 'Data', 'Peso médio', 'Cabeças'], ['A', '01/09/2026', 280, 30], ['A', '01/10/2026', 300, ''], ['A', '01/10/2026', 301, 30], ['B', '01/10/2026', 2500, 20]]);
    expect(r.previa.linhas.map((l) => l.motivo ?? 'ok')).toEqual(['ok', 'ok', 'Pesagem repetida na planilha', 'Peso médio fora do normal']);
    await gravarPlano(r.previa.plano, propId);
    const l = (await db.lotes.toArray())[0];
    expect(l).toMatchObject({ nome: 'A', qtdCabecas: 30, dataEntrada: '2026-09-01', controle: 'lote' });
    expect((await db.pesagens.toArray()).map((p) => [p.data, p.pesoMedio, p.qtdPesada])).toEqual([['2026-09-01', 280, 30], ['2026-10-01', 300, 30]]);
  });

  it('Cria: grupos pelo nome, categoria e sexo pela palavra, mãe pelo brinco (mesmo mais abaixo)', async () => {
    const r = await preparar([['Brinco', 'Categoria', 'Nascimento', 'Mãe', 'Grupo', 'SISBOV'],
      ['B-35', 'Bezerra', '01/08/2026', 'V-210', 'Paridas', ''],
      ['V-210', 'Vaca', '10/02/2019', '', 'Paridas', '105000123456789'],
      ['T-01', 'Touro', '', '', 'Touros', ''],
      ['X', 'Cavalo', '', '', 'Touros', ''],
      ['B-36', 'Bezerro', '01/08/2026', 'V-999', 'Paridas', '123'],
      ['B-37', 'Bezerro', '01/08/2026', 'V-999', 'Paridas', '']]);
    expect(r.previa.linhas.map((l) => l.motivo ?? 'ok')).toEqual(['ok', 'ok', 'ok', 'Categoria "Cavalo" não reconhecida (use vaca, novilha, touro ou bezerro)', 'O SISBOV tem 15 números', 'ok']);
    expect(r.previa.avisos[0]).toMatch(/V-999/);
    await gravarPlano(r.previa.plano, propId);
    const gs = await db.grupos.toArray();
    expect(gs.map((g) => [g.nome, g.tipo])).toEqual([['Paridas', 'misto'], ['Touros', 'touros']]);
    const vaca = (await db.animais.where('brinco').equals('V-210').first())!;
    const bez = (await db.animais.where('brinco').equals('B-35').first())!;
    expect(vaca).toMatchObject({ categoria: 'matriz', sexo: 'femea', sisbov: '105000123456789', nascimento: '2019-02-10' });
    expect(bez).toMatchObject({ categoria: 'bezerro', sexo: 'femea', maeId: vaca.id, grupoId: gs[0].id });
    // Brinco que já existe fica de fora na próxima vez.
    const de_novo = await preparar([['Brinco', 'Categoria'], ['V-210', 'Vaca']], { grupoDestino: gs[0].id! });
    expect(de_novo.previa.linhas[0].motivo).toBe('Já existe um animal com esse brinco');
  });

  it('Cria: a mãe pode estar num lote ou já ter saído da fazenda; a prévia e a gravação concordam', async () => {
    const lote = await db.lotes.add({ propriedadeId: propId, nome: 'Vacas de engorda', fase: 'tip', sexo: 'femea', controle: 'individual', qtdCabecas: 1, dataEntrada: '2026-01-01', criadoEm: 0 });
    const g = await db.grupos.add({ propriedadeId: propId, nome: 'Vacas', tipo: 'matrizes', criadoEm: 0 });
    const noLote = await db.animais.add({ loteId: lote, brinco: 'V1', sexo: 'femea', ativo: true, criadoEm: 0 });
    const vendida = await db.animais.add({ grupoId: g, brinco: 'V2', sexo: 'femea', categoria: 'matriz', ativo: false, saida: '2026-06-01', motivoSaida: 'venda', criadoEm: 0 });
    await db.animais.add({ loteId: lote, brinco: 'V3', sexo: 'femea', ativo: true, criadoEm: 0 });
    const naCria = await db.animais.add({ grupoId: g, brinco: 'V3', sexo: 'femea', categoria: 'matriz', ativo: true, criadoEm: 0 });
    const r = await preparar([['Brinco', 'Categoria', 'Mãe', 'Grupo'], ['B1', 'bezerro', 'V1', 'Vacas'], ['B2', 'bezerra', 'V2', 'Vacas'], ['B3', 'bezerra', 'V3', 'Vacas'], ['B4', 'bezerro', 'V9', 'Vacas']]);
    expect(r.previa.avisos).toEqual(['A mãe "V9" do brinco B4 não está cadastrada: o bezerro entra sem a mãe.']);
    await gravarPlano(r.previa.plano, propId);
    const mae = async (b: string) => (await db.animais.where('brinco').equals(b).first())!.maeId ?? null;
    expect([await mae('B1'), await mae('B2'), await mae('B3'), await mae('B4')]).toEqual([noLote, vendida, naCria, null]);
  });

  it('dinheiro: entrada/saída, categoria pela descrição, lote pelo nome e repetido fica de fora', async () => {
    const l = await db.lotes.add({ propriedadeId: propId, nome: 'Garrotes', fase: 'rip', sexo: 'macho', controle: 'lote', qtdCabecas: 10, dataEntrada: '2026-01-01', criadoEm: 0 });
    const linhas: Cel[][] = [['Data', 'Histórico', 'Entrada', 'Saída', 'Lote', 'Saldo'],
      ['05/11/2026', 'Diesel do trator', '', '850,00', '', '1000'],
      ['06/11/2026', 'Vacina aftosa', '', 'R$ 420,00', 'garrotes', ''],
      ['07/11/2026', 'Venda de 10 vacas', '32.000,00', '', '', ''],
      ['07/11/2026', 'Sem valor', '', '', '', ''],
      ['Saldo', '', '', '', '', '33000']];
    const r = await preparar(linhas);
    expect(r.previa.linhas.map((x) => x.motivo ?? 'ok')).toEqual(['ok', 'ok', 'ok', 'Sem valor', 'Linha de total ou saldo']);
    await gravarPlano(r.previa.plano, propId);
    const ls = await db.lancamentos.orderBy('data').toArray();
    expect(ls.map((x) => [x.tipo, x.categoria, x.valor, x.loteId ?? null])).toEqual([['despesa', 'combustivel', 850, null], ['despesa', 'sanidade', 420, l], ['receita', 'venda_animais', 32000, null]]);
    expect((await preparar(linhas)).previa.linhas[0].motivo).toBe('Já lançado (mesma data, valor e descrição)');
  });

  it('dinheiro com coluna Valor e coluna Tipo', async () => {
    const r = await preparar([['Data', 'Descrição', 'Valor', 'Tipo'], ['01/11/2026', 'Sal mineral', 1200, 'D'], ['02/11/2026', 'Arrendamento recebido', 5000, 'Receita'], ['03/11/2026', 'Algo', 10, '?']]);
    expect(r.tipo).toBe('financeiro');
    expect(r.previa.linhas.map((x) => x.motivo ?? 'ok')).toEqual(['ok', 'ok', 'Não deu para saber se "?" é despesa ou receita']);
  });

  it('falta coluna obrigatória: não monta nada e diz qual', async () => {
    const r = await preparar([['Lote', 'Peso'], ['A', 300]], {}, 'pesagensLote');
    expect(r.previa.faltam).toEqual(['Data da pesagem']);
    expect(r.previa.resumo.pesagens).toBe(0);
  });

  it('a planilha modelo volta inteira pelo leitor (cada aba vira o tipo certo)', async () => {
    const x = gerarXlsx(abasModelo(HOJE));
    const abas = lerPlanilha(x, 'modelo.xlsx');
    const tipos: TipoDado[] = [];
    for (const a of abas) tipos.push((await preparar(a.linhas)).tipo);
    expect(tipos).toEqual(['lotes', 'animais', 'pesagensLote', 'cria', 'financeiro']);
    for (const a of abas) {
      const r = await preparar(a.linhas, { loteDestino: 'novo' });
      expect(r.previa.linhas.filter((l) => !l.ok).map((l) => l.motivo)).toEqual([]);
    }
  });
});
