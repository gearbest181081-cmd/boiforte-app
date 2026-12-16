// O que um arquivo É de verdade, pelos primeiros bytes (a "assinatura"), e não pelo nome ou pelo tipo
// que o celular informa: um programa renomeado para "nota.pdf" continua sendo programa. Toda tela que
// recebe arquivo confere isto antes de abrir. Sem dependências.

export type TipoReal =
  | 'pdf' | 'jpeg' | 'png' | 'webp' | 'gif' | 'heic'
  | 'zip' | 'gzip' | 'executavel' | 'html' | 'xml' | 'texto'
  | 'webm' | 'ogg' | 'mp4' | 'desconhecido';

/** Quantos bytes do começo bastam para tipoReal. */
export const BYTES_ASSINATURA = 1100;

const comeca = (b: Uint8Array, sig: number[], em = 0) => b.length >= em + sig.length && sig.every((x, i) => b[em + i] === x);
const ascii = (b: Uint8Array, de: number, ate: number) => String.fromCharCode(...b.subarray(de, Math.min(ate, b.length)));

/** Pula BOM (UTF-8/UTF-16) e espaços do começo de um arquivo de texto. */
function inicioDoTexto(b: Uint8Array): number {
  let i = comeca(b, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  while (i < b.length && i < 1024 && (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)) i++;
  return i;
}

export function tipoReal(bytes: Uint8Array): TipoReal {
  const b = bytes.subarray(0, BYTES_ASSINATURA);
  if (b.length === 0) return 'desconhecido';
  if (comeca(b, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (comeca(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'webp';
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return 'gif';
  if (ascii(b, 4, 8) === 'ftyp') {
    const marca = ascii(b, 8, 12);
    return /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif|avis)$/.test(marca) ? 'heic' : 'mp4';
  }
  if (comeca(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'webm';
  if (ascii(b, 0, 4) === 'OggS') return 'ogg';
  if (comeca(b, [0x50, 0x4b, 0x03, 0x04]) || comeca(b, [0x50, 0x4b, 0x05, 0x06])) return 'zip';
  if (comeca(b, [0x1f, 0x8b])) return 'gzip';
  // programas: Windows (MZ), Linux (ELF), Mac (Mach-O), Java, scripts com "#!"
  if (ascii(b, 0, 2) === 'MZ' || comeca(b, [0x7f, 0x45, 0x4c, 0x46]) || comeca(b, [0xca, 0xfe, 0xba, 0xbe])
    || comeca(b, [0xfe, 0xed, 0xfa, 0xce]) || comeca(b, [0xfe, 0xed, 0xfa, 0xcf]) || comeca(b, [0xce, 0xfa, 0xed, 0xfe])
    || comeca(b, [0xcf, 0xfa, 0xed, 0xfe]) || ascii(b, 0, 2) === '#!') return 'executavel';
  // PDF: o cabeçalho pode vir depois de espaços (até 1 KB), nunca depois de outra coisa
  const ini = inicioDoTexto(b);
  if (ascii(b, ini, ini + 5) === '%PDF-') return 'pdf';
  if (b[ini] === 0x3c) { // "<"
    const cab = ascii(b, ini, ini + 200).toLowerCase();
    if (/^<\?xml[\s?]/.test(cab)) return /<(html|svg|script)\b/.test(ascii(b, ini, b.length).toLowerCase()) ? 'html' : 'xml';
    if (/^<(!doctype\s+html|html|head|body|script|svg|iframe|meta)\b/.test(cab)) return 'html';
    if (/^<[a-z_]/.test(cab)) return 'xml';
  }
  const amostra = b.subarray(0, 512);
  if (amostra.length && !amostra.includes(0)) return 'texto';
  return 'desconhecido';
}

export const EH_IMAGEM: ReadonlySet<TipoReal> = new Set(['jpeg', 'png', 'webp', 'gif', 'heic']);

/** Foto ou áudio guardado na nuvem (anotações e pasto): só JPEG e os áudios que o próprio app grava. */
export function ehMidiaDoApp(dados: ArrayBuffer | Uint8Array): boolean {
  const t = tipoReal(dados instanceof Uint8Array ? dados : new Uint8Array(dados, 0, Math.min(dados.byteLength, BYTES_ASSINATURA)));
  return t === 'jpeg' || t === 'webm' || t === 'ogg' || t === 'mp4';
}

/**
 * Arquivo que a pessoa escolheu e o app recusou (o motivo vai em linguagem simples). `perigo` diz se foi
 * por segurança (a tela mostra "Arquivo bloqueado por segurança") ou só porque não serve (grande, danificado).
 */
export class ArquivoBloqueado extends Error {
  constructor(mensagem: string, public readonly codigo: string, public readonly perigo = true) {
    super(mensagem);
    this.name = 'ArquivoBloqueado';
  }
}

/** Recusa programa e página da internet disfarçados (planilha, mapa, cópia de segurança...). */
export function recusarProgramaDisfarcado(bytes: Uint8Array) {
  const t = tipoReal(bytes);
  if (t === 'executavel' || t === 'html') {
    throw new ArquivoBloqueado(`Este arquivo é ${t === 'executavel' ? 'um programa' : 'uma página da internet'} disfarçado. Por segurança, o app não abriu.`, t);
  }
}

export const MAX_XML_NOTA = 2 * 1024 * 1024;

/**
 * XML da nota fiscal (NF-e): só texto, sem as partes que uma NF-e nunca tem e que servem para atacar
 * leitores de XML (DOCTYPE/ENTITY, que "explodem" o arquivo, e scripts).
 */
export function conferirXmlNota(bytes: Uint8Array): string {
  if (bytes.length > MAX_XML_NOTA) throw new ArquivoBloqueado('Este XML é grande demais para uma nota (até 2 MB).', 'grande', false);
  const t = tipoReal(bytes);
  if (t !== 'xml') throw new ArquivoBloqueado('Este arquivo não é um XML de nota fiscal de verdade. Por segurança, o app não abriu.', 'nao_e_xml');
  if (bytes.includes(0)) throw new ArquivoBloqueado('Este XML tem caracteres escondidos que uma nota não tem. Por segurança, o app não abriu.', 'binario');
  const texto = new TextDecoder('utf-8').decode(bytes);
  if (/<!(DOCTYPE|ENTITY)\b/i.test(texto)) throw new ArquivoBloqueado('Este XML tem uma parte (DOCTYPE/ENTITY) que nota fiscal não tem e que é usada para travar o aparelho. Por segurança, o app não abriu.', 'entidade');
  if (/<\?xml-stylesheet\b|<script\b|javascript:/i.test(texto)) throw new ArquivoBloqueado('Este XML tem um programa (script) dentro. Nota fiscal não tem isso. Por segurança, o app não abriu.', 'script');
  return texto;
}
