// Lê planilhas do Excel (.xlsx) e arquivos CSV no próprio celular, sem bibliotecas pesadas (só o fflate para o zip).
// Devolve as abas como linhas de células: número, texto ou data (AAAA-MM-DD, quando o Excel guardou como data).
// Nunca confia no arquivo: limita tamanho, linhas e colunas, e só lê os arquivos do zip que interessam.
import { unzipSync } from 'fflate';
import { recusarProgramaDisfarcado, tipoReal } from './tipoArquivo';

/** Célula lida: número (do Excel), texto, ou data já em AAAA-MM-DD (objeto, para não confundir com texto digitado). */
export type Cel = string | number | { data: string } | null;
export interface Aba { nome: string; linhas: Cel[][] }

export const MAX_ARQUIVO = 15 * 1024 * 1024; // 15 MB
export const MAX_DESCOMPACTADO = 80 * 1024 * 1024; // planilha "bomba" (zip pequeno que vira gigante) para aqui
export const MAX_LINHAS = 5000;
export const MAX_COLUNAS = 40;
export const MAX_TEXTO = 200;

export const ehDataCel = (c: Cel): c is { data: string } => typeof c === 'object' && c != null && typeof (c as { data?: unknown }).data === 'string';

/** Texto da célula como a pessoa vê (data em dd/mm/aaaa, número com vírgula). */
export function textoCel(c: Cel): string {
  if (c == null) return '';
  if (ehDataCel(c)) { const [a, m, d] = c.data.split('-'); return `${d}/${m}/${a}`; }
  if (typeof c === 'number') return Number.isInteger(c) ? String(c) : String(+c.toFixed(4)).replace('.', ',');
  return c;
}

/** Abre o arquivo pelo nome/conteúdo: .xlsx (zip) ou texto separado por ; , ou tabulação. */
export function lerPlanilha(bytes: Uint8Array, nome = ''): Aba[] {
  if (bytes.length > MAX_ARQUIVO) throw new Error('O arquivo passa de 15 MB. Divida a planilha em partes menores.');
  if (!bytes.length) throw new Error('O arquivo está vazio.');
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK": .xlsx, .xlsm, .ods
  if (zip) {
    if (/\.ods$/i.test(nome)) throw new Error('Esse arquivo é do LibreOffice (.ods). Abra no LibreOffice e salve como .xlsx ou .csv.');
    return lerXlsx(bytes);
  }
  // Arquivo antigo do Excel (.xls, 97-2003): começa com D0 CF 11 E0.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new Error('Essa planilha está no formato antigo do Excel (.xls). Abra no Excel ou no Google Planilhas e salve como .xlsx (Pasta de Trabalho do Excel) ou .csv.');
  }
  if (/\.(pdf|jpe?g|png|docx?)$/i.test(nome)) throw new Error('Esse arquivo não é uma planilha. Para foto da ficha, use o botão "Foto da ficha de papel".');
  recusarProgramaDisfarcado(bytes);
  const real = tipoReal(bytes);
  if (real !== 'texto' && real !== 'xml') throw new Error('Esse arquivo não é uma planilha (nem .xlsx nem .csv). Para foto da ficha, use o botão "Foto da ficha de papel".');
  return [{ nome: nome.replace(/\.[^.]+$/, '') || 'Planilha', linhas: lerCsv(bytes) }];
}

// ---------- CSV ----------

/** Texto do arquivo: UTF-8 ou, se não for, o padrão do Excel no Windows (acentos do "Salvar como CSV"). */
export function decodificar(bytes: Uint8Array): string {
  let t: string;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { t = new TextDecoder('windows-1252').decode(bytes); }
  return t.replace(/^﻿/, '');
}

/** Separador mais provável: o que aparece igual (e mais vezes) nas primeiras linhas, fora das aspas. */
function separador(t: string): string {
  const linhas = t.split(/\r?\n/).filter((l) => l.trim()).slice(0, 15);
  let melhor = ';', nota = -1;
  for (const s of [';', '\t', ',', '|']) {
    const contas = linhas.map((l) => l.replace(/"[^"]*"/g, '').split(s).length - 1);
    const usadas = contas.filter((c) => c > 0);
    if (!usadas.length) continue;
    const moda = Math.max(...usadas);
    const n = usadas.length * 10 + moda - (s === ',' ? 0.5 : 0); // vírgula também é decimal no Brasil: perde o empate
    if (n > nota) { nota = n; melhor = s; }
  }
  return melhor;
}

export function lerCsv(bytes: Uint8Array | string): Cel[][] {
  const t = typeof bytes === 'string' ? bytes.replace(/^﻿/, '') : decodificar(bytes);
  const sep = separador(t);
  const linhas: Cel[][] = [];
  let linha: Cel[] = [], campo = '', aspas = false, i = 0;
  const fechaCampo = () => { linha.push(limparTexto(campo)); campo = ''; };
  const fechaLinha = () => {
    fechaCampo();
    // Linha vazia fica vazia (e não some), para o número da linha bater com o do arquivo.
    linhas.push(linha.some((c) => c !== '' && c != null) ? linha.slice(0, MAX_COLUNAS).map((c) => (c === '' ? null : c)) : []);
    linha = [];
    if (linhas.length > MAX_LINHAS) throw new Error(`A planilha passa de ${MAX_LINHAS} linhas. Divida em partes menores.`);
  };
  while (i < t.length) {
    const c = t[i];
    if (aspas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
      else campo += c;
    } else if (c === '"' && campo.trim() === '') { aspas = true; campo = ''; }
    else if (c === sep) fechaCampo();
    else if (c === '\n') fechaLinha();
    else if (c !== '\r') campo += c;
    i++;
  }
  if (campo !== '' || linha.length) fechaLinha();
  return linhas;
}

// eslint-disable-next-line no-control-regex -- tira caracteres de controle de texto que vem de fora
const limparTexto = (s: string): string => s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, MAX_TEXTO);

// ---------- XLSX ----------

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function desescapar(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return ENTIDADES[e] ?? m;
  });
}
const attr = (tag: string, nome: string): string | null => {
  const m = new RegExp(`\\s${nome}="([^"]*)"`).exec(tag);
  return m ? desescapar(m[1]) : null;
};
/** Junta os <t> de um trecho (texto rico vem em vários pedaços), sem os de pronúncia (<rPh>). */
const textoDosT = (s: string) => {
  const semRph = s.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of semRph.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) out += m[1] ?? '';
  return desescapar(out);
};

/** Formatos de número que são data no Excel (os fixos de 14 a 22 e os personalizados com dia/ano). */
const FORMATOS_DATA = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58]);
function formatoEhData(codigo: string): boolean {
  const limpo = codigo.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
  return /[dy]/i.test(limpo) || /m{1,4}[^0#]*y|d[^0#]*m/i.test(limpo);
}

/** Número de série do Excel (dias desde 30/12/1899) em AAAA-MM-DD. */
export function dataDoSerial(serial: number, de1904 = false): string | null {
  // Planilha feita no Excel antigo do Mac conta os dias desde 01/01/1904: 1462 dias a menos.
  if (de1904) serial += 1462;
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const d = new Date(Math.round((Math.floor(serial) - 25569) * 86400000));
  return d.toISOString().slice(0, 10);
}

const colunaDe = (ref: string): number => {
  const letras = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? '';
  let n = 0;
  for (const l of letras) n = n * 26 + (l.charCodeAt(0) - 64);
  return n - 1;
};

export function lerXlsx(bytes: Uint8Array): Aba[] {
  let total = 0;
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = unzipSync(bytes, {
      filter: (f) => {
        const quer = f.name === 'xl/workbook.xml' || f.name === 'xl/_rels/workbook.xml.rels' || f.name === 'xl/sharedStrings.xml'
          || f.name === 'xl/styles.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(f.name);
        if (!quer) return false;
        total += f.originalSize;
        if (total > MAX_DESCOMPACTADO) throw new Error('A planilha é grande demais para abrir no celular. Divida em partes menores.');
        return true;
      },
    });
  } catch (e) {
    if ((e as Error).message.startsWith('A planilha')) throw e;
    throw new Error('Não consegui abrir esse arquivo. Confira se é uma planilha do Excel (.xlsx) ou salve como .csv.');
  }
  const txt = (n: string) => (arquivos[n] ? new TextDecoder().decode(arquivos[n]) : '');
  const wb = txt('xl/workbook.xml');
  if (!wb) throw new Error('Esse arquivo não parece uma planilha do Excel. Salve como .xlsx ou .csv e tente de novo.');

  // Textos repetidos ficam numa lista só (sharedStrings).
  const compartilhados = [...txt('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => limparTexto(textoDosT(m[1] ?? '')));

  // Estilos: quais números são datas.
  const estilos = txt('xl/styles.xml');
  const formatos = new Map<number, string>();
  for (const m of estilos.matchAll(/<numFmt\b[^>]*>/g)) {
    const id = Number(attr(m[0], 'numFmtId')), cod = attr(m[0], 'formatCode');
    if (Number.isFinite(id) && cod != null) formatos.set(id, cod);
  }
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(estilos)?.[1] ?? '';
  const estiloData = [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0);
    return FORMATOS_DATA.has(id) || (formatos.has(id) && formatoEhData(formatos.get(id)!));
  });

  const de1904 = /^(1|true)$/i.test(attr(/<workbookPr\b[^>]*>/.exec(wb)?.[0] ?? '', 'date1904') ?? '');

  // Abas na ordem do arquivo, pelo endereço das relações.
  const rels = new Map<string, string>();
  for (const m of txt('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id'), alvo = attr(m[0], 'Target');
    if (id && alvo) rels.set(id, alvo.startsWith('/') ? alvo.slice(1) : 'xl/' + alvo.replace(/^\.\//, ''));
  }
  const abas: Aba[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    if (attr(m[0], 'state') === 'hidden' || attr(m[0], 'state') === 'veryHidden') continue;
    const nome = limparTexto(attr(m[0], 'name') ?? 'Planilha');
    const rid = attr(m[0], 'r:id');
    const caminho = rid ? rels.get(rid) : undefined;
    if (!caminho || !arquivos[caminho]) continue;
    abas.push({ nome, linhas: lerAba(new TextDecoder().decode(arquivos[caminho]), compartilhados, estiloData, de1904) });
  }
  if (!abas.length) throw new Error('Não achei nenhuma aba com dados nessa planilha.');
  return abas;
}

function lerAba(xml: string, compartilhados: string[], estiloData: boolean[], de1904: boolean): Cel[][] {
  const dados = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml)?.[1] ?? '';
  const linhas: Cel[][] = [];
  let proxima = 0;
  for (const r of dados.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const numLinha = Number(attr(r[0].slice(0, r[0].indexOf('>') + 1), 'r')) || proxima + 1;
    proxima = numLinha;
    if (numLinha > MAX_LINHAS + 50) throw new Error(`A planilha passa de ${MAX_LINHAS} linhas. Divida em partes menores.`);
    const linha: Cel[] = [];
    let col = 0;
    for (const c of (r[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = `<c${c[1]}>`;
      const ref = attr(tag, 'r');
      col = ref ? colunaDe(ref) : col;
      const indice = col++;
      if (indice >= MAX_COLUNAS || indice < 0) continue;
      const corpo = c[2] ?? '';
      const t = attr(tag, 't') ?? 'n';
      const s = Number(attr(tag, 's') ?? 0);
      const v = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
      let valor: Cel = null;
      if (t === 's') valor = v != null ? compartilhados[Number(v)] ?? null : null;
      else if (t === 'inlineStr') valor = limparTexto(textoDosT(corpo));
      else if (t === 'str') valor = v != null ? limparTexto(desescapar(v)) : null;
      else if (t === 'b') valor = v === '1' ? 'SIM' : 'NÃO';
      else if (t === 'e') valor = null;
      else if (t === 'd') valor = v && /^\d{4}-\d{2}-\d{2}/.test(v) ? { data: v.slice(0, 10) } : null;
      else if (v != null && v !== '') {
        const n = Number(v);
        if (Number.isFinite(n)) {
          const d = estiloData[s] ? dataDoSerial(n, de1904) : null;
          valor = d ? { data: d } : n;
        }
      }
      if (valor === '') valor = null;
      while (linha.length < indice) linha.push(null);
      linha[indice] = valor;
    }
    if (!linha.some((x) => x != null)) continue;
    // Guarda a posição da linha (para mostrar "linha 12" igual ao Excel): linhas vazias no meio viram vazias aqui.
    while (linhas.length < numLinha - 1) linhas.push([]);
    linhas[numLinha - 1] = linha;
  }
  return linhas;
}
