// Relatório de pesagem que a balança eletrônica gera (Tru-Test/Datamars, Coimma, Beckhoff, Açores, Valfran…):
// arquivo CSV, TXT, Excel ou PDF com o peso de cada animal. Cada marca monta de um jeito, então o leitor
// procura a coluna do peso (e do brinco e da data) pelo nome e, sem cabeçalho, pela cara dos números.
// Tudo é lido no próprio celular; nada vai para a internet. Nunca confia no arquivo: limita tamanho e linhas.
import { decodificar, lerPlanilha, textoCel, ehDataCel, MAX_ARQUIVO, type Cel } from './lerPlanilha';
import { lerData, lerPeso } from './trazerDados';
import { normalizar } from './menu';

export interface PesoLido { brinco: string | null; peso: number }
export interface RelatorioLido {
  pesos: PesoLido[];
  /** Data da pesagem, quando o relatório traz (a que mais aparece). */
  data: string | null;
  /** Linhas com cara de animal que ficaram de fora (peso fora de 20 a 1.500 kg). */
  ignoradas: number;
}

export const PESO_MIN = 20;
export const PESO_MAX = 1500;
export const MAX_PESOS = 3000;

const ehPeso = (n: number | null): n is number => n != null && n >= PESO_MIN && n <= PESO_MAX;
/** Linha de resumo no fim do relatório: não é animal. */
const LINHA_RESUMO = /\b(total|media|soma|quantidade|qtd|qtde|resumo|desvio|minimo|maximo|ganho medio|animais pesados)\b/;

const NOME_PESO = /^(peso|pesos|peso vivo|pv|kg|weight|wt|peso liquido|liquido|peso \(?kg\)?|peso atual|peso kg|weight \(?kg\)?|peso bruto)$/;
const NOME_PESO_SOLTO = /\b(peso|weight|kg)\b/;
const NAO_E_PESO = /\b(anterior|entrada|inicial|ganho|gmd|adg|diferenca|dif|media|medio|alvo|meta|total|tara|arroba|@|ultimo|previsto|esperado|dias)\b/;
const NOME_BRINCO = /\b(brinco|vid|visual|animal|identificacao|ident|id|tag|numero|n|no|nº|num|codigo|cod|bovino|boi|manejo)\b/;
const NOME_ELETRONICO = /\b(eid|rfid|chip|eletronico|sisbov|botton|bottom|transponder)\b/;
const NOME_DATA = /\b(data|date|dia)\b/;
const NAO_E_BRINCO = /\b(lote|sexo|raca|categoria|hora|time|obs|observacao|pasto|piquete)\b/;

interface Colunas { peso: number; brinco: number | null; eid: number | null; data: number | null }

/** Título do relatório ("Relatório de peso", "Fazenda X"), e não nome de coluna. */
const TITULO = /\b(relatorio|lista|planilha|controle|ficha|fazenda|report)\b/;
/** Célula que é só número, data ou hora: linha com ela é de animal, não de cabeçalho. */
const soNumero = (c: Cel | undefined): boolean => typeof c === 'number' || (c != null && ehDataCel(c)) || (typeof c === 'string' && /\d/.test(c) && /^[-\d.,/:\s]+(kg)?$/i.test(c.trim()));

/** Acha a linha do cabeçalho e as colunas de peso, brinco e data pelo nome. */
export function acharColunas(linhas: Cel[][]): { cab: number; cols: Colunas } | null {
  const topo = linhas.slice(0, 40).map((l) => ((l ?? []).some(soNumero) ? []
    : (l ?? []).map((c) => (typeof c === 'string' ? normalizar(c).replace(/[^a-z0-9@() ]+/g, ' ').replace(/\s+/g, ' ').trim() : ''))));
  // Primeiro o nome exato ("Peso", "Peso (kg)") em qualquer linha do alto; só depois um parecido ("Peso do dia"),
  // que precisa de outra coluna ao lado: "Relatório de peso" sozinho na linha é o título.
  for (const exato of [true, false]) {
    for (let i = 0; i < topo.length; i++) {
      const nomes = topo[i];
      if (!exato && nomes.filter(Boolean).length < 2) continue;
      const peso = nomes.findIndex((n) => (exato ? NOME_PESO.test(n) : NOME_PESO_SOLTO.test(n) && !NAO_E_PESO.test(n) && !TITULO.test(n)));
      if (peso < 0) continue;
      const livre = (j: number) => j !== peso;
      const eid = nomes.findIndex((n, j) => livre(j) && NOME_ELETRONICO.test(n));
      const brinco = nomes.findIndex((n, j) => livre(j) && j !== eid && NOME_BRINCO.test(n) && !NAO_E_BRINCO.test(n) && !NOME_DATA.test(n));
      const data = nomes.findIndex((n, j) => livre(j) && NOME_DATA.test(n) && !/hora/.test(n));
      return { cab: i, cols: { peso, brinco: brinco >= 0 ? brinco : null, eid: eid >= 0 ? eid : null, data: data >= 0 ? data : null } };
    }
  }
  return null;
}

const textoBrinco = (c: Cel | undefined): string | null => {
  if (c == null || ehDataCel(c)) return null;
  const t = (typeof c === 'number' ? String(c) : c).trim().slice(0, 40);
  return t || null;
};

function dataMaisComum(datas: string[], hoje: string): string | null {
  const conta = new Map<string, number>();
  for (const d of datas) if (d <= hoje) conta.set(d, (conta.get(d) ?? 0) + 1);
  let melhor: string | null = null, n = 0;
  for (const [d, k] of conta) if (k > n) { melhor = d; n = k; }
  return melhor;
}

const ehResumo = (cels: Cel[]) => LINHA_RESUMO.test(normalizar(cels.map((c) => textoCel(c)).join(' ')));

/** Leitura pelo cabeçalho: usa só a coluna do peso. */
function pelasColunas(linhas: Cel[][], cab: number, cols: Colunas, hoje: string): RelatorioLido {
  const pesos: PesoLido[] = [], datas: string[] = [];
  let ignoradas = 0;
  for (const cels of linhas.slice(cab + 1)) {
    if (!cels.some((c) => c != null && c !== '') || ehResumo(cels)) continue;
    const p = lerPeso(cels[cols.peso] ?? null);
    if (p == null) continue;
    if (!ehPeso(p)) { ignoradas++; continue; }
    const brinco = textoBrinco(cols.brinco != null ? cels[cols.brinco] : undefined) ?? textoBrinco(cols.eid != null ? cels[cols.eid] : undefined);
    pesos.push({ brinco, peso: arred(p) });
    if (cols.data != null) { const d = lerData(cels[cols.data] ?? null, hoje); if (d) datas.push(d); }
    if (pesos.length >= MAX_PESOS) break;
  }
  return { pesos, data: dataMaisComum(datas, hoje), ignoradas };
}

/** Sem cabeçalho: em cada linha, o peso é o número de 20 a 1.500 kg (de preferência com casa decimal ou "kg"). */
function pelaCara(linhas: Cel[][], hoje: string): RelatorioLido {
  const pesos: PesoLido[] = [], datas: string[] = [];
  let ignoradas = 0;
  for (const cels0 of linhas) {
    const cels = cels0.filter((c) => c != null && c !== '');
    if (!cels.length || ehResumo(cels)) continue;
    let dataLinha: string | null = null;
    const cand: { i: number; v: number; forte: boolean }[] = [];
    cels.forEach((c, i) => {
      const d = (typeof c === 'string' && /[-/]/.test(c)) || ehDataCel(c) ? lerData(c, hoje) : null;
      if (d) { dataLinha ??= d; return; }
      if (typeof c === 'string' && /:\d\d/.test(c)) return; // hora
      const s = typeof c === 'string' ? c.trim() : '';
      if (typeof c === 'string' && !/^-?[\d.,]+\s*(kg)?$/i.test(s)) return; // texto com letras: nome, brinco "A12"
      const v = lerPeso(c);
      if (v == null) return;
      cand.push({ i, v, forte: /kg$/i.test(s) || /[.,]\d{1,2}$/.test(s) || !Number.isInteger(v) });
    });
    const validos = cand.filter((c) => ehPeso(c.v));
    if (!validos.length) { if (cand.some((c) => c.forte)) ignoradas++; continue; }
    // Primeira coluna inteira com outro número depois = brinco/ordem, não peso.
    const escolha = validos.find((c) => c.forte) ?? (validos.length > 1 || (cand.length > 1 && validos[0].i === 0) ? validos[validos.length - 1] : validos[0]);
    if (cand.length > 1 && escolha.i === 0 && !escolha.forte) continue;
    const resto = cels.filter((_, i) => i !== escolha.i);
    const b = resto.find((c) => !ehDataCel(c) && !(typeof c === 'string' && (/:\d\d/.test(c) || lerData(c, hoje))) && !/^kg$/i.test(String(c).trim()));
    pesos.push({ brinco: textoBrinco(b), peso: arred(escolha.v) });
    if (dataLinha) datas.push(dataLinha);
    if (pesos.length >= MAX_PESOS) break;
  }
  return { pesos, data: dataMaisComum(datas, hoje), ignoradas };
}

const arred = (v: number) => Math.round(v * 10) / 10;

/** Lê as linhas de um relatório (planilha, CSV, TXT ou texto do PDF já em linhas). */
export function lerRelatorioLinhas(linhas: Cel[][], hoje: string): RelatorioLido {
  const achou = acharColunas(linhas);
  const cara = pelaCara(achou ? linhas.slice(achou.cab + 1) : linhas, hoje);
  if (!achou) return cara;
  const cols = pelasColunas(linhas, achou.cab, achou.cols, hoje);
  // Cabeçalho desalinhado (TXT separado por espaço, PDF): fica com o que achou mais pesos.
  return cols.pesos.length >= cara.pesos.length * 0.8 ? cols : cara;
}

/** Texto solto (TXT de largura fixa ou linha de PDF) em células: separa por tabulação, ";" ou espaços. */
export function linhaEmCelulas(t: string): Cel[] {
  const s = t.replace(/\s+kg\b/gi, 'kg').trim();
  if (!s) return [];
  const partes = /[\t;]/.test(s) ? s.split(/[\t;]/) : s.split(/\s+/);
  return partes.map((p) => p.trim()).filter(Boolean).slice(0, 40);
}

const ehPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF

/** Abre o arquivo da balança e devolve os pesos. Erros já vêm com a frase para mostrar na tela. */
export async function lerRelatorioBalanca(bytes: Uint8Array, nome: string, hoje: string): Promise<RelatorioLido> {
  if (bytes.length > MAX_ARQUIVO) throw new Error('O arquivo passa de 15 MB. Confira se é o relatório da pesagem.');
  if (!bytes.length) throw new Error('O arquivo está vazio.');
  let linhas: Cel[][];
  if (ehPdf(bytes)) {
    const [{ abrirPdf }, { montarLinhas }] = await Promise.all([import('./lerPdf'), import('./notaFiscal')]);
    const pdf = await abrirPdf(bytes.slice().buffer);
    linhas = montarLinhas(pdf.trechos).map((l) => l.segs.flatMap((s) => linhaEmCelulas(s.t)));
    if (!linhas.length) throw new Error('Este PDF não tem texto (parece uma foto escaneada). Use o botão "Ler o peso pela foto da balança" ou peça o arquivo em CSV/Excel.');
  } else {
    if (/\.(jpe?g|png|heic|webp|docx?)$/i.test(nome)) throw new Error('Esse arquivo não é um relatório da balança. Para foto, use o botão "Ler o peso pela foto da balança".');
    const abas = lerPlanilha(bytes, nome);
    linhas = abas.flatMap((a) => a.linhas);
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!zip) {
      // TXT de largura fixa ("001   352,5   15/12/2026"): a vírgula do decimal confunde o separador do CSV.
      // Lê também separando por espaços e fica com o jeito que achou mais pesos.
      const texto = decodificar(bytes);
      const porEspaco = texto.split(/\r?\n/).slice(0, 5000).map(linhaEmCelulas);
      const a = lerRelatorioLinhas(linhas, hoje), b = lerRelatorioLinhas(porEspaco, hoje);
      const larguraFixa = /\S {2,}\S/.test(texto) && !/[;\t]/.test(texto);
      return conferir(b.pesos.length > a.pesos.length || (larguraFixa && b.pesos.length === a.pesos.length) ? b : a);
    }
  }
  return conferir(lerRelatorioLinhas(linhas, hoje));
}

function conferir(r: RelatorioLido): RelatorioLido {
  if (!r.pesos.length) throw new Error('Não achei pesos neste arquivo. Ele precisa ter uma coluna com o peso de cada animal (em kg).');
  return r;
}
