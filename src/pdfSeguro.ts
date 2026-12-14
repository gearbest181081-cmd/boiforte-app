// Confere um PDF antes de o app abrir (nota fiscal anexada no Novo Lote). Duas etapas:
//
// 1. conferirPdf(bytes), ANTES de abrir: olha os bytes do arquivo como eles são e recusa o que uma nota
//    fiscal nunca tem: programa (JavaScript), ação que roda sozinha ao abrir, arquivo escondido dentro ou
//    grudado no fim, formulário dinâmico (XFA), vídeo/som/Flash, envio de dados, abrir outro arquivo ou
//    programa, conteúdo compactado de jeito incomum (disfarce) e "bomba" que cresce até travar o celular.
//    Também confere o tipo real (um programa renomeado para .pdf não passa) e o tamanho.
// 2. conferirPdfAberto(doc), DEPOIS que o leitor (pdf.js) abriu: pergunta ao próprio leitor se ele achou
//    anexos, JavaScript, ações automáticas, XFA ou anotações perigosas. Pega o que estiver disfarçado de um
//    jeito que a etapa 1 não entende.
//
// O app nunca roda nada do PDF (o leitor é aberto sem JavaScript e sem XFA), e o PDF não sai do celular:
// só uma imagem da 1ª página vai para a leitura pela IA, quando a nota é escaneada.
import { Inflate, Unzlib } from 'fflate';
import { ArquivoBloqueado, tipoReal } from './tipoArquivo';

/** Tamanho máximo do PDF aceito (uma nota tem poucas páginas; isto evita travar o celular). */
export const MAX_PDF = 15 * 1024 * 1024;
/** Mais páginas que isto não é nota fiscal. */
export const MAX_PAGINAS_PDF = 60;
/** Quanto as partes compactadas podem crescer ao abrir (PDF "bomba" para aqui). */
export const MAX_DESCOMPACTADO_PDF = 64 * 1024 * 1024;
/** Bytes aceitos depois do fim do PDF (%%EOF): espaço e pouca sobra; mais que isso é arquivo grudado. */
const MAX_DEPOIS_DO_FIM = 1024;
const MAX_OBJSTM = 5000;

export type ProblemaPdf =
  | 'vazio' | 'grande' | 'nao_e_pdf' | 'incompleto' | 'escondido_no_fim' | 'javascript' | 'programa'
  | 'arquivo_dentro' | 'acao_automatica' | 'formulario_dinamico' | 'midia' | 'envia_dados'
  | 'abre_outro_arquivo' | 'disfarce' | 'bomba' | 'paginas_demais';

const POR_SEGURANCA = 'Por segurança, o app não abriu.';
export const MOTIVO_PDF: Record<ProblemaPdf, string> = {
  vazio: 'O arquivo está vazio.',
  grande: 'Este PDF é grande demais para uma nota fiscal (até 15 MB).',
  nao_e_pdf: `Este arquivo não é um PDF de verdade: só o nome diz que é. ${POR_SEGURANCA}`,
  incompleto: 'Este PDF está incompleto ou danificado. Baixe a nota de novo e tente outra vez.',
  escondido_no_fim: `Este PDF tem outro arquivo escondido grudado no final. ${POR_SEGURANCA}`,
  javascript: `Este PDF tem um programa (JavaScript) dentro. Nota fiscal não tem isso. ${POR_SEGURANCA}`,
  programa: `Este PDF tenta abrir um programa no aparelho. ${POR_SEGURANCA}`,
  arquivo_dentro: `Este PDF tem outro arquivo escondido dentro dele. ${POR_SEGURANCA}`,
  acao_automatica: `Este PDF tenta fazer alguma coisa sozinho quando é aberto. ${POR_SEGURANCA}`,
  formulario_dinamico: `Este PDF tem um formulário com programa (XFA). Nota fiscal não tem isso. ${POR_SEGURANCA}`,
  midia: `Este PDF tem vídeo, som ou Flash dentro. Nota fiscal não tem isso. ${POR_SEGURANCA}`,
  envia_dados: `Este PDF tenta enviar ou buscar dados na internet. ${POR_SEGURANCA}`,
  abre_outro_arquivo: `Este PDF tenta abrir outro arquivo. ${POR_SEGURANCA}`,
  disfarce: `Este PDF esconde o conteúdo de um jeito incomum, usado para disfarçar vírus. ${POR_SEGURANCA}`,
  bomba: `Este PDF cresce a um tamanho enorme quando é aberto (feito para travar o celular). ${POR_SEGURANCA}`,
  paginas_demais: `Este PDF tem páginas demais para uma nota fiscal (até ${MAX_PAGINAS_PDF}).`,
};

/** Recusas que não são perigo (o arquivo só não serve). */
const SO_NAO_SERVE: ReadonlySet<ProblemaPdf> = new Set(['vazio', 'grande', 'incompleto', 'paginas_demais']);

/** PDF recusado. `onde` diz o que foi achado (para teste e para o suporte), sem mostrar na tela. */
export class PdfBloqueado extends ArquivoBloqueado {
  constructor(public readonly problema: ProblemaPdf, public readonly onde?: string) {
    super(MOTIVO_PDF[problema], problema, !SO_NAO_SERVE.has(problema));
    this.name = 'PdfBloqueado';
  }
}

/** Palavras do PDF (os "/Nomes") que nota fiscal não tem, e o que cada uma faz. */
const PERIGOSOS: Record<string, ProblemaPdf> = {
  JavaScript: 'javascript', JS: 'javascript',
  Launch: 'programa',
  EmbeddedFile: 'arquivo_dentro', EmbeddedFiles: 'arquivo_dentro', FileAttachment: 'arquivo_dentro', Collection: 'arquivo_dentro',
  AA: 'acao_automatica',
  XFA: 'formulario_dinamico',
  RichMedia: 'midia', Rendition: 'midia', Movie: 'midia', Sound: 'midia', Screen: 'midia', '3D': 'midia',
  SubmitForm: 'envia_dados', ImportData: 'envia_dados',
  GoToR: 'abre_outro_arquivo', GoToE: 'abre_outro_arquivo',
};
/** Os compridos dá para procurar no arquivo inteiro (até no meio de dados binários) sem alarme falso. */
const LONGOS = new Set(Object.keys(PERIGOSOS).filter((n) => n.length >= 5));

// Um nome do PDF: "/" e os caracteres até um espaço ou delimitador. "#4A" dentro do nome é a letra J
// escrita em código (truque para esconder "/JavaScript" como "/J#61vaScript").
// eslint-disable-next-line no-control-regex -- no PDF o byte 0 conta como espaço
const RE_NOME = /\/([^\x00\t\n\f\r ()<>[\]{}/%]*)/g;
const normalizarNome = (n: string) => n.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
const normalizarNomes = (texto: string) => texto.replace(RE_NOME, (m) => (m.includes('#') ? '/' + normalizarNome(m.slice(1)) : m));

/** Bytes → texto, um caractere por byte (as posições continuam as mesmas). */
function textoDosBytes(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
}

function procurarNomes(texto: string, soLongos: boolean, onde: string) {
  RE_NOME.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RE_NOME.exec(texto))) {
    if (!m[1]) continue;
    const nome = m[1].includes('#') ? normalizarNome(m[1]) : m[1];
    const problema = PERIGOSOS[nome];
    if (problema && (!soLongos || LONGOS.has(nome))) throw new PdfBloqueado(problema, `/${nome} (${onde})`);
  }
}

interface Stream { dic: string; ini: number; fim: number }

/** Separa a "estrutura" do PDF (dicionários, fora dos streams) dos dados de cada stream. */
function separarStreams(s: string): { estrutura: string; streams: Stream[] } {
  const partes: string[] = [];
  const streams: Stream[] = [];
  let pos = 0;
  let i = 0;
  while ((i = s.indexOf('stream', i)) >= 0) {
    let ini = i + 6;
    if (s.slice(i - 3, i) === 'end') { i = ini; continue; }
    if (s[ini] === '\r' && s[ini + 1] === '\n') ini += 2;
    else if (s[ini] === '\n' || s[ini] === '\r') ini += 1;
    else { i = ini; continue; }
    if (!s.slice(Math.max(pos, i - 64), i).trimEnd().endsWith('>>')) { i = ini; continue; } // não é um stream de verdade
    const obj = s.lastIndexOf('obj', i);
    const dic = s.slice(Math.max(pos, obj >= 0 ? obj : pos), i);
    let fim = s.indexOf('endstream', ini);
    if (fim < 0) fim = s.length;
    // /Length direto (número, não referência) dá o fim exato
    const len = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dic);
    const porLen = len ? ini + Number(len[1]) : -1;
    streams.push({ dic, ini, fim: porLen >= ini && porLen <= fim ? porLen : fim });
    partes.push(s.slice(pos, ini));
    pos = fim;
    i = fim + 9;
  }
  partes.push(s.slice(pos));
  return { estrutura: partes.join(' '), streams };
}

/** Descompacta (FlateDecode) parando no teto: um PDF "bomba" não chega a ocupar a memória. */
function inflar(dados: Uint8Array, teto: number): Uint8Array | 'bomba' | null {
  if (!dados.length) return new Uint8Array(0);
  const zlib = (dados[0] & 0x0f) === 8 && dados.length > 1 && ((dados[0] << 8) | dados[1]) % 31 === 0;
  const partes: Uint8Array[] = [];
  let total = 0;
  let bomba = false;
  const d = zlib ? new Unzlib() : new Inflate();
  d.ondata = (c: Uint8Array) => {
    total += c.length;
    if (total > teto) { bomba = true; throw new Error('bomba'); }
    partes.push(c);
  };
  try {
    const PEDACO = 4096; // pouco de cada vez: um pedaço pequeno não consegue crescer mais que uns 4 MB
    for (let i = 0; i < dados.length; i += PEDACO) d.push(dados.subarray(i, i + PEDACO), i + PEDACO >= dados.length);
  } catch {
    if (bomba) return 'bomba';
    if (!partes.length) return null; // como o leitor de PDF, aproveita o que deu para abrir
  }
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of partes) { out.set(c, p); p += c.length; }
  return out;
}

type Objetos = Map<number, string[]>;
const guardar = (o: Objetos, n: number, corpo: string) => { const l = o.get(n); if (l) l.push(corpo); else o.set(n, [corpo]); };

function objetosDaEstrutura(estrutura: string, o: Objetos) {
  const re = /(\d+)\s+\d+\s+obj\b([\s\S]*?)\bendobj\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(estrutura))) guardar(o, Number(m[1]), m[2]);
}

function objetosDoObjStm(txt: string, dic: string, o: Objetos) {
  const n = Math.min(Number(/\/N\s+(\d+)/.exec(dic)?.[1] ?? 0), 100_000);
  const first = Number(/\/First\s+(\d+)/.exec(dic)?.[1] ?? -1);
  if (!n || first < 0 || first > txt.length) return;
  const nums = txt.slice(0, first).trim().split(/\s+/).map(Number);
  for (let k = 0; k < n && 2 * k + 1 < nums.length; k++) {
    const ini = first + nums[2 * k + 1];
    const fim = 2 * k + 3 < nums.length ? first + nums[2 * k + 3] : txt.length;
    guardar(o, nums[2 * k], txt.slice(ini, Math.max(ini, fim)));
  }
}

/** Texto de um dicionário "<< ... >>" começando em v (com os dicionários de dentro). */
function dicionario(v: string): string {
  let nivel = 0;
  for (let i = 0; i < v.length - 1; i++) {
    if (v[i] === '<' && v[i + 1] === '<') { nivel++; i++; }
    else if (v[i] === '>' && v[i + 1] === '>') { nivel--; i++; if (nivel === 0) return v.slice(0, i + 1); }
  }
  return v;
}

/**
 * O que o PDF faz sozinho ao abrir (/OpenAction). Só ir para uma página é aceito; qualquer outra ação
 * (abrir site, imprimir, rodar algo...) é ação automática.
 */
function openActionPerigosa(valor: string, o: Objetos, criptografado: boolean, prof = 0): boolean {
  const v = valor.trimStart();
  if (v.startsWith('[')) return false; // destino: abre numa página
  if (v.startsWith('<<')) {
    const d = dicionario(v);
    if (/\/D\s*\[/.test(d) && !/\/S\s*\//.test(d)) return false; // dicionário de destino
    return /\/S\s*\/(\w+)/.exec(d)?.[1] !== 'GoTo';
  }
  const ref = /^(\d+)\s+\d+\s+R\b/.exec(v);
  if (!ref || prof > 3) return true;
  const corpos = o.get(Number(ref[1]));
  if (!corpos) return !criptografado; // criptografado: a etapa 2 (leitor) confere
  return corpos.some((c) => openActionPerigosa(c, o, criptografado, prof + 1));
}

function conferirOpenAction(textos: string[], o: Objetos, criptografado: boolean) {
  for (const t of textos) {
    let i = 0;
    while ((i = t.indexOf('/OpenAction', i)) >= 0) {
      i += 11;
      // eslint-disable-next-line no-control-regex -- no PDF o byte 0 conta como espaço
      if (/[^\x00\t\n\f\r ()<>[\]{}/%]/.test(t[i] ?? ' ')) continue; // era outro nome (/OpenActionX)
      if (openActionPerigosa(t.slice(i, i + 4000), o, criptografado)) throw new PdfBloqueado('acao_automatica', '/OpenAction');
    }
  }
}

function filtrosDe(dic: string): string[] {
  const m = /\/Filter\s*(\[[^\]]*\]|\/[^\s/<>[\]()]+)/.exec(dic);
  if (!m) return [];
  return [...m[1].matchAll(/\/([^\s/<>[\]()]+)/g)].map((x) => x[1]);
}

export interface PdfConferido { criptografado: boolean; partesCompactadas: number }

/** Etapa 1: confere os bytes antes de abrir. Recusa com PdfBloqueado (mensagem simples para a pessoa). */
export function conferirPdf(bytes: Uint8Array): PdfConferido {
  if (bytes.length === 0) throw new PdfBloqueado('vazio');
  if (bytes.length > MAX_PDF) throw new PdfBloqueado('grande');
  if (tipoReal(bytes) !== 'pdf') throw new PdfBloqueado('nao_e_pdf', tipoReal(bytes));
  const s = textoDosBytes(bytes);

  const fim = s.lastIndexOf('%%EOF');
  if (fim < 0) throw new PdfBloqueado('incompleto', 'sem %%EOF');
  // eslint-disable-next-line no-control-regex -- no PDF o byte 0 conta como espaço
  if (s.slice(fim + 5).replace(/[\s\x00]/g, '').length > MAX_DEPOIS_DO_FIM) throw new PdfBloqueado('escondido_no_fim');
  if (s.includes('This program cannot be run in DOS mode') || s.includes('This program must be run under Win32')) {
    throw new PdfBloqueado('arquivo_dentro', 'programa do Windows');
  }

  // arquivo inteiro (inclusive objetos escondidos no meio de dados): só os nomes compridos
  procurarNomes(s, true, 'arquivo');
  // estrutura (fora dos streams): todos os nomes
  const { estrutura, streams } = separarStreams(s);
  const estruturaN = normalizarNomes(estrutura);
  procurarNomes(estruturaN, false, 'estrutura');
  const criptografado = /\/Encrypt\b/.test(estruturaN);
  const objetos: Objetos = new Map();
  objetosDaEstrutura(estruturaN, objetos);

  // objetos guardados compactados dentro de streams (/ObjStm): abre e confere igual
  const textos = [estruturaN];
  let total = 0;
  let n = 0;
  for (const st of streams) {
    const dic = normalizarNomes(st.dic);
    if (!/\/Type\s*\/ObjStm\b/.test(dic)) continue;
    if (++n > MAX_OBJSTM) throw new PdfBloqueado('disfarce', 'ObjStm demais');
    if (criptografado) continue; // o conteúdo está cifrado: a etapa 2 confere pelo leitor
    const filtros = filtrosDe(dic);
    if (/\/DecodeParms\b/.test(dic) || filtros.some((f) => f !== 'FlateDecode') || filtros.length > 1) {
      throw new PdfBloqueado('disfarce', `ObjStm com ${filtros.join('+') || 'DecodeParms'}`);
    }
    const dados = bytes.subarray(st.ini, st.fim);
    const saida = filtros.length ? inflar(dados, MAX_DESCOMPACTADO_PDF - total) : dados;
    if (saida === 'bomba') throw new PdfBloqueado('bomba');
    if (saida === null) throw new PdfBloqueado('incompleto', 'ObjStm não abre');
    total += saida.length;
    const txt = normalizarNomes(textoDosBytes(saida));
    procurarNomes(txt, false, 'ObjStm');
    objetosDoObjStm(txt, dic, objetos);
    textos.push(txt);
  }
  conferirOpenAction(textos, objetos, criptografado);
  return { criptografado, partesCompactadas: n };
}

// ---------- etapa 2: pelo próprio leitor ----------

/** O pedaço do pdf.js que a conferência usa (deixa testar sem o pdf.js). */
export interface DocPdf {
  numPages: number;
  getAttachments(): Promise<unknown>;
  getJSActions(): Promise<unknown>;
  getOpenAction(): Promise<unknown>;
  getMetadata(): Promise<{ info?: unknown }>;
  getPage(n: number): Promise<PaginaPdf>;
}
export interface PaginaPdf {
  getAnnotations(o?: { intent?: string }): Promise<unknown[]>;
  getJSActions(): Promise<unknown>;
}
interface Anotacao { annotationType?: number; subtype?: string; actions?: unknown; attachment?: unknown; file?: unknown }

const temAlgo = (x: unknown) => !!x && typeof x === 'object' && Object.keys(x as object).length > 0;
const ANOT_ARQUIVO = 17; // AnnotationType.FILEATTACHMENT do pdf.js
const ANOT_MIDIA = new Set(['RichMedia', 'Movie', 'Sound', 'Screen', '3D']);

/** Etapa 2: depois de aberto pelo pdf.js, confere o que o próprio leitor achou. */
export async function conferirPdfAberto(doc: DocPdf): Promise<void> {
  if (doc.numPages > MAX_PAGINAS_PDF) throw new PdfBloqueado('paginas_demais', String(doc.numPages));
  if (temAlgo(await doc.getAttachments())) throw new PdfBloqueado('arquivo_dentro', 'anexos do documento');
  if (temAlgo(await doc.getJSActions())) throw new PdfBloqueado('javascript', 'ações do documento');
  const aberto = (await doc.getOpenAction()) as { action?: unknown } | null;
  if (aberto?.action) throw new PdfBloqueado('acao_automatica', `OpenAction ${String(aberto.action)}`);
  const info = ((await doc.getMetadata())?.info ?? {}) as Record<string, unknown>;
  if (info.IsXFAPresent) throw new PdfBloqueado('formulario_dinamico', 'XFA');
  if (info.IsCollectionPresent) throw new PdfBloqueado('arquivo_dentro', 'portfólio');
  for (let p = 1; p <= doc.numPages; p++) {
    const pag = await doc.getPage(p);
    if (temAlgo(await pag.getJSActions())) throw new PdfBloqueado('javascript', `página ${p}`);
    for (const a of (await pag.getAnnotations({ intent: 'any' })) as Anotacao[]) {
      if (a.annotationType === ANOT_ARQUIVO || a.subtype === 'FileAttachment' || a.attachment || a.file) throw new PdfBloqueado('arquivo_dentro', `anotação na página ${p}`);
      if (temAlgo(a.actions)) throw new PdfBloqueado('javascript', `anotação na página ${p}`);
      if (a.subtype && ANOT_MIDIA.has(a.subtype)) throw new PdfBloqueado('midia', `${a.subtype} na página ${p}`);
    }
  }
}
