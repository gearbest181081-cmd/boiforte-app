// Abre o PDF no próprio celular (pdf.js, carregado só quando precisa) e devolve o texto com a posição
// de cada pedaço, para notaFiscal.ts achar os campos. Também desenha a página como imagem para a IA,
// quando o PDF é uma nota escaneada (sem texto).
// Antes e depois de abrir, o PDF passa pela conferência de segurança de pdfSeguro.ts.
import type { Trecho } from './notaFiscal';
import { conferirPdf, conferirPdfAberto, type DocPdf } from './pdfSeguro';

export { MAX_PDF } from './pdfSeguro';
/** Páginas lidas para achar os campos da nota. */
export const MAX_PAGINAS = 6;

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjs: Promise<PdfJs> | null = null;
async function carregar(): Promise<PdfJs> {
  pdfjs ??= (async () => {
    const [lib, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  })();
  return pdfjs;
}

interface ItemTexto { str?: string; transform?: number[]; width?: number }
interface Pagina { getViewport(o: { scale: number }): { height: number; width: number }; getTextContent(): Promise<{ items: unknown[] }> }

/** Converte o texto de uma página do pdf.js em trechos (y medido de cima para baixo). */
export async function trechosDaPagina(pag: Pagina, numero: number): Promise<Trecho[]> {
  const vp = pag.getViewport({ scale: 1 });
  const tc = await pag.getTextContent();
  const out: Trecho[] = [];
  for (const it of tc.items as ItemTexto[]) {
    if (!it.str || !it.transform) continue;
    out.push({ t: it.str, x: it.transform[4], y: vp.height - it.transform[5], w: it.width ?? 0, pagina: numero });
  }
  return out;
}

export interface PdfAberto { trechos: Trecho[]; paginas: number; imagemPagina1: (lado?: number) => Promise<string> }

export async function abrirPdf(bytes: ArrayBuffer): Promise<PdfAberto> {
  // 1) os bytes, antes de o leitor tocar no arquivo (recusa com PdfBloqueado)
  conferirPdf(new Uint8Array(bytes));
  const lib = await carregar();
  let doc;
  try {
    // sem JavaScript do PDF, sem XFA, sem eval e sem carregar as fontes do PDF no navegador
    doc = await lib.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false, enableXfa: false, disableFontFace: true, verbosity: 0 }).promise;
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') throw new Error('Este PDF tem senha. Abra no computador, salve sem senha e tente de novo.');
    throw new Error('Não consegui abrir este PDF. Confira se é o arquivo da nota.');
  }
  // 2) o que o próprio leitor achou (anexos, JavaScript, ações automáticas...)
  try { await conferirPdfAberto(doc as unknown as DocPdf); } catch (e) { await doc.destroy(); throw e; }
  const trechos: Trecho[] = [];
  const n = Math.min(doc.numPages, MAX_PAGINAS);
  for (let i = 1; i <= n; i++) trechos.push(...await trechosDaPagina(await doc.getPage(i), i));
  return {
    trechos, paginas: doc.numPages,
    // primeira página como JPEG (base64 sem prefixo), para a leitura pela IA
    imagemPagina1: async (lado = 2000) => {
      const pag = await doc.getPage(1);
      const vp0 = pag.getViewport({ scale: 1 });
      const vp = pag.getViewport({ scale: lado / Math.max(vp0.width, vp0.height) });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await pag.render({ canvasContext: ctx, viewport: vp }).promise;
      return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    },
  };
}
