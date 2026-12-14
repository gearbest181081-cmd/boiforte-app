// PDFs "perigosos" de mentira, montados aqui mesmo (nenhum vírus de verdade): cada truque que um PDF
// malicioso usa tem de ser recusado, e as notas de exemplo (e PDFs comuns) têm de passar.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { zlibSync } from 'fflate';
import { conferirPdf, conferirPdfAberto, MAX_PAGINAS_PDF, PdfBloqueado, type DocPdf, type ProblemaPdf } from './pdfSeguro';
import { ArquivoBloqueado, conferirXmlNota, ehMidiaDoApp, tipoReal } from './tipoArquivo';

type Obj = string | { dic: string; dados: Uint8Array | string };
const bin = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));
const junta = (partes: Uint8Array[]) => new Uint8Array(Buffer.concat(partes));

/** Monta um PDF com a tabela de posições (xref) certa, como um programa de verdade faria. */
function montarPdf(objs: Obj[], opcoes: { trailer?: string; antes?: string; depois?: Uint8Array | string; semFim?: boolean } = {}): Uint8Array {
  const partes: Uint8Array[] = [bin((opcoes.antes ?? '') + '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')];
  let pos = partes[0].length;
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pos);
    const p = typeof o === 'string'
      ? bin(`${i + 1} 0 obj\n${o}\nendobj\n`)
      : (() => {
        const dados = typeof o.dados === 'string' ? bin(o.dados) : o.dados;
        return junta([bin(`${i + 1} 0 obj\n<< ${o.dic} /Length ${dados.length} >>\nstream\n`), dados, bin('\nendstream\nendobj\n')]);
      })();
    partes.push(p);
    pos += p.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  partes.push(bin(xref + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R ${opcoes.trailer ?? ''} >>\nstartxref\n${pos}\n` + (opcoes.semFim ? '' : '%%EOF\n')));
  if (opcoes.depois) partes.push(typeof opcoes.depois === 'string' ? bin(opcoes.depois) : opcoes.depois);
  return junta(partes);
}

const PAGINAS = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
const pagina = (extra = '') => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> ${extra} >>`;
const CONTEUDO = { dic: '', dados: 'BT /F1 12 Tf 20 100 Td (Nota fiscal 123) Tj ET' };
const FONTE = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
/** PDF comum de uma página; `catalogo` e `pag` acrescentam coisas ao catálogo e à página, `mais` são objetos 6, 7... */
const pdf = (catalogo = '', pag = '', mais: Obj[] = [], opcoes = {}) =>
  montarPdf([`<< /Type /Catalog /Pages 2 0 R ${catalogo} >>`, PAGINAS, pagina(pag), CONTEUDO, FONTE, ...mais], opcoes);

/** Objetos guardados compactados dentro de um /ObjStm (como os PDFs novos fazem). */
function objStm(objetos: Record<number, string>, filtro = '/Filter /FlateDecode', comprimir = true): Obj {
  const corpos = Object.values(objetos);
  let off = 0;
  const cab = Object.keys(objetos).map((n, i) => { const s = `${n} ${off}`; off += corpos[i].length + 1; return s; }).join(' ') + '\n';
  const conteudo = bin(cab + corpos.join('\n'));
  return { dic: `/Type /ObjStm /N ${corpos.length} /First ${cab.length} ${filtro}`, dados: comprimir ? zlibSync(conteudo) : conteudo };
}

function recusa(bytes: Uint8Array): ProblemaPdf | 'passou' {
  try { conferirPdf(bytes); return 'passou'; } catch (e) {
    if (e instanceof PdfBloqueado) return e.problema;
    throw e;
  }
}

describe('PDF anexado: etapa 1 (bytes, antes de abrir)', () => {
  it('as notas de exemplo e um PDF comum passam', () => {
    for (const n of ['nota-entrada-kg.pdf', 'nota-saida-cabeca.pdf']) {
      expect(recusa(new Uint8Array(readFileSync(new URL(`./__notas__/${n}`, import.meta.url))))).toBe('passou');
    }
    expect(recusa(pdf())).toBe('passou');
    expect(recusa(pdf('', '', [], { antes: '\r\n  ' }))).toBe('passou'); // espaço antes do cabeçalho é aceito
    // abrir numa página (destino) não é ação perigosa, direto ou por referência
    expect(recusa(pdf('/OpenAction [3 0 R /Fit]'))).toBe('passou');
    expect(recusa(pdf('/OpenAction 6 0 R', '', ['[3 0 R /FitH 200]']))).toBe('passou');
    expect(recusa(pdf('/OpenAction << /S /GoTo /D [3 0 R /Fit] >>'))).toBe('passou');
    // link comum para site (precisa de toque; o app nem mostra links)
    expect(recusa(pdf('', '/Annots [6 0 R]', ['<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] /A << /S /URI /URI (https://www.nfe.fazenda.gov.br/portal) >> >>']))).toBe('passou');
    // PDF moderno com os objetos compactados
    expect(recusa(montarPdf(['<< /Type /Catalog /Pages 2 0 R >>', PAGINAS, pagina(), CONTEUDO, FONTE, objStm({ 7: '<< /Producer (Sistema da nota) >>' })]))).toBe('passou');
  });

  it('dados binários (imagem) que por acaso têm "/JS" ou "/AA" não dão alarme falso', () => {
    const lixo = bin('\x00\x01/JS \xff\x10/AA[\x00/XFA \x9c');
    expect(recusa(pdf('', '', [{ dic: '/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8', dados: lixo }]))).toBe('passou');
  });

  it('confere o tipo real: programa, página ou zip com nome .pdf não passam', () => {
    expect(recusa(bin('MZ\x90\x00\x03\x00\x00\x00This program cannot be run in DOS mode'))).toBe('nao_e_pdf');
    expect(recusa(bin('<html><body><script>alert(1)</script></body></html>'))).toBe('nao_e_pdf');
    expect(recusa(bin('PK\x03\x04\x14\x00\x00\x00 %PDF-1.7'))).toBe('nao_e_pdf');
    expect(recusa(pdf('', '', [], { antes: 'lixo antes ' }))).toBe('nao_e_pdf');
    expect(recusa(new Uint8Array(0))).toBe('vazio');
  });

  it('tamanho e arquivo incompleto', () => {
    const grande = new Uint8Array(15 * 1024 * 1024 + 1);
    grande.set(bin('%PDF-1.7\n'));
    expect(recusa(grande)).toBe('grande');
    expect(recusa(pdf('', '', [], { semFim: true }))).toBe('incompleto');
  });

  it('arquivo escondido grudado depois do fim do PDF', () => {
    const zip = junta([bin('PK\x03\x04'), new Uint8Array(4000).fill(65)]);
    expect(recusa(pdf('', '', [], { depois: zip }))).toBe('escondido_no_fim');
    expect(recusa(pdf('', '', [], { depois: '\n\n  \r\n' }))).toBe('passou'); // só espaço: normal
  });

  it('JavaScript, inclusive disfarçado', () => {
    expect(recusa(pdf('/OpenAction << /S /JavaScript /JS (app.alert(1)) >>'))).toBe('javascript');
    expect(recusa(pdf('/OpenAction << /S /J#61vaScript /J#53 (app.alert(1)) >>'))).toBe('javascript');
    expect(recusa(pdf('/Names << /JavaScript << /Names [(a) 6 0 R] >> >>', '', ['<< /S /JavaScript /JS 7 0 R >>', { dic: '', dados: 'app.launchURL("x")' }]))).toBe('javascript');
    // escondido dentro de objetos compactados (só aparece depois de descompactar)
    expect(recusa(montarPdf(['<< /Type /Catalog /Pages 2 0 R >>', PAGINAS, pagina('/AA 7 0 R'), CONTEUDO, FONTE, objStm({ 7: '<< /O << /S /JavaScript /JS (this.print()) >> >>' })]))).toBe('acao_automatica');
    expect(recusa(montarPdf(['<< /Type /Catalog /Pages 2 0 R /OpenAction 7 0 R >>', PAGINAS, pagina(), CONTEUDO, FONTE, objStm({ 7: '<< /S /JavaScript /JS (this.print()) >>' })]))).toBe('javascript');
    // objeto escondido no meio dos dados de outro stream (o leitor acha pela tabela de posições)
    expect(recusa(pdf('', '', [{ dic: '/Type /XObject /Subtype /Image', dados: '\x00\x01 9 0 obj << /S /J#61vaScript /JS (x) >> endobj \xff' }]))).toBe('javascript');
  });

  it('ações que rodam sozinhas ao abrir', () => {
    expect(recusa(pdf('', '/AA << /O << /S /GoTo /D [3 0 R /Fit] >> >>'))).toBe('acao_automatica');
    expect(recusa(pdf('/OpenAction << /S /URI /URI (http://golpe.exemplo) >>'))).toBe('acao_automatica');
    expect(recusa(pdf('/OpenAction 6 0 R', '', ['<< /S /Named /N /Print >>']))).toBe('acao_automatica');
    expect(recusa(pdf('/Open#41ction << /S /URI /URI (http://golpe.exemplo) >>'))).toBe('acao_automatica');
    // a ação automática escondida em objeto compactado
    expect(recusa(montarPdf(['<< /Type /Catalog /Pages 2 0 R /OpenAction 7 0 R >>', PAGINAS, pagina(), CONTEUDO, FONTE, objStm({ 7: '<< /S /URI /URI (http://golpe.exemplo) >>' })]))).toBe('acao_automatica');
  });

  it('programa, arquivo dentro, formulário XFA, mídia, envio de dados e abrir outro arquivo', () => {
    expect(recusa(pdf('/OpenAction << /S /Launch /F (calc.exe) >>'))).toBe('programa');
    expect(recusa(pdf('/Names << /EmbeddedFiles << /Names [(boleto.exe) 6 0 R] >> >>', '', ['<< /Type /Filespec /F (boleto.exe) /EF << /F 7 0 R >> >>', { dic: '/Type /EmbeddedFile', dados: 'MZ...' }]))).toBe('arquivo_dentro');
    expect(recusa(pdf('', '/Annots [6 0 R]', ['<< /Type /Annot /Subtype /FileAttachment /Rect [0 0 10 10] /FS 7 0 R >>', '<< /Type /Filespec /F (x.zip) >>']))).toBe('arquivo_dentro');
    expect(recusa(pdf('', '', [{ dic: '', dados: 'MZ\x90\x00 This program cannot be run in DOS mode.' }]))).toBe('arquivo_dentro');
    expect(recusa(pdf('/AcroForm << /Fields [] /XFA 6 0 R >>', '', [{ dic: '', dados: '<xdp:xdp/>' }]))).toBe('formulario_dinamico');
    expect(recusa(pdf('', '/Annots [6 0 R]', ['<< /Type /Annot /Subtype /RichMedia /Rect [0 0 10 10] >>']))).toBe('midia');
    expect(recusa(pdf('', '/Annots [6 0 R]', ['<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] /A << /S /SubmitForm /F (http://x) >> >>']))).toBe('envia_dados');
    expect(recusa(pdf('', '/Annots [6 0 R]', ['<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] /A << /S /GoToR /F (outro.pdf) /D [0 /Fit] >> >>']))).toBe('abre_outro_arquivo');
  });

  it('objetos compactados de jeito incomum (disfarce) e "bomba"', () => {
    const corpo = { 7: '<< /Producer (x) >>' };
    expect(recusa(montarPdf(['<< /Type /Catalog /Pages 2 0 R >>', PAGINAS, pagina(), CONTEUDO, FONTE,
      objStm(corpo, '/Filter /ASCIIHexDecode', false)]))).toBe('disfarce');
    expect(recusa(montarPdf(['<< /Type /Catalog /Pages 2 0 R >>', PAGINAS, pagina(), CONTEUDO, FONTE,
      objStm(corpo, '/Filter [/ASCII85Decode /FlateDecode]')]))).toBe('disfarce');
    // 70 MB de zeros cabem em ~70 KB compactados: tem de parar antes de encher a memória
    const bomba = zlibSync(new Uint8Array(70 * 1024 * 1024), { level: 9 });
    expect(bomba.length).toBeLessThan(200_000);
    expect(recusa(montarPdf(['<< /Type /Catalog /Pages 2 0 R >>', PAGINAS, pagina(), CONTEUDO, FONTE,
      { dic: '/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode', dados: bomba }]))).toBe('bomba');
  });

  it('PDF com senha de dono (cifrado): a etapa 1 deixa para o leitor conferir', () => {
    const r = conferirPdf(montarPdf(['<< /Type /Catalog /Pages 2 0 R >>', PAGINAS, pagina(), CONTEUDO, FONTE,
      { dic: '/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode', dados: bin('\x13\x99\xaa cifrado') }, '<< /Filter /Standard /V 2 >>'], { trailer: '/Encrypt 8 0 R' }));
    expect(r.criptografado).toBe(true);
  });

  it('a recusa explica em linguagem simples e marca o que é perigo', () => {
    try { conferirPdf(pdf('/OpenAction << /S /JavaScript /JS (x) >>')); } catch (e) {
      expect(e).toBeInstanceOf(ArquivoBloqueado);
      expect((e as ArquivoBloqueado).perigo).toBe(true);
      expect((e as Error).message).toMatch(/programa \(JavaScript\).*Por segurança/);
    }
    try { conferirPdf(pdf('', '', [], { semFim: true })); } catch (e) { expect((e as ArquivoBloqueado).perigo).toBe(false); }
  });
});

describe('PDF anexado: etapa 2 (pelo próprio leitor pdf.js)', () => {
  async function abrir(bytes: Uint8Array) {
    const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    return lib.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, verbosity: 0 }).promise;
  }
  async function recusa2(bytes: Uint8Array): Promise<ProblemaPdf | 'passou'> {
    const doc = await abrir(bytes);
    try { await conferirPdfAberto(doc as unknown as DocPdf); return 'passou'; } catch (e) {
      if (e instanceof PdfBloqueado) return e.problema;
      throw e;
    } finally { await doc.destroy(); }
  }

  it('as notas de exemplo passam', async () => {
    for (const n of ['nota-entrada-kg.pdf', 'nota-saida-cabeca.pdf']) {
      expect(await recusa2(new Uint8Array(readFileSync(new URL(`./__notas__/${n}`, import.meta.url))))).toBe('passou');
    }
    expect(await recusa2(pdf('/OpenAction [3 0 R /Fit]'))).toBe('passou');
  });

  it('o leitor também acha JavaScript, anexos, ação automática e anotação de arquivo', async () => {
    expect(await recusa2(pdf('/OpenAction << /S /JavaScript /JS (app.alert(1)) >>'))).toBe('javascript');
    expect(await recusa2(pdf('', '/AA << /O << /S /JavaScript /JS (app.alert(2)) >> >>'))).toBe('javascript');
    expect(await recusa2(pdf('/Names << /EmbeddedFiles << /Names [(boleto.exe) 6 0 R] >> >>', '', ['<< /Type /Filespec /F (boleto.exe) /EF << /F 7 0 R >> >>', { dic: '/Type /EmbeddedFile', dados: 'MZ' }]))).toBe('arquivo_dentro');
    expect(await recusa2(pdf('/OpenAction << /S /Named /N /Print >>'))).toBe('acao_automatica');
    expect(await recusa2(pdf('', '/Annots [6 0 R]', ['<< /Type /Annot /Subtype /FileAttachment /Rect [0 0 10 10] /FS 7 0 R >>', '<< /Type /Filespec /F (x.zip) /EF << /F 8 0 R >> >>', { dic: '/Type /EmbeddedFile', dados: 'PK' }]))).toBe('arquivo_dentro');
    expect(await recusa2(pdf('/AcroForm << /Fields [6 0 R] >>', '/Annots [6 0 R]', ['<< /Type /Annot /Subtype /Widget /FT /Btn /T (b) /Rect [0 0 10 10] /P 3 0 R /AA << /U << /S /JavaScript /JS (app.alert(3)) >> >> >>']))).toBe('javascript');
  });

  it('páginas demais', async () => {
    const falso: DocPdf = {
      numPages: MAX_PAGINAS_PDF + 1, getAttachments: async () => null, getJSActions: async () => null, getOpenAction: async () => null,
      getMetadata: async () => ({ info: {} }), getPage: async () => ({ getAnnotations: async () => [], getJSActions: async () => null }),
    };
    await expect(conferirPdfAberto(falso)).rejects.toMatchObject({ problema: 'paginas_demais' });
  });
});

describe('tipo real do arquivo', () => {
  it('reconhece pela assinatura, não pelo nome', () => {
    expect(tipoReal(bin('%PDF-1.4\n'))).toBe('pdf');
    expect(tipoReal(bin('\xff\xd8\xff\xe0\x00\x10JFIF'))).toBe('jpeg');
    expect(tipoReal(bin('\x89PNG\r\n\x1a\n\x00'))).toBe('png');
    expect(tipoReal(bin('RIFF\x00\x00\x00\x00WEBPVP8 '))).toBe('webp');
    expect(tipoReal(bin('\x00\x00\x00\x18ftypheic'))).toBe('heic');
    expect(tipoReal(bin('\x00\x00\x00\x18ftypM4A '))).toBe('mp4');
    expect(tipoReal(bin('\x1aE\xdf\xa3\x01'))).toBe('webm');
    expect(tipoReal(bin('OggS\x00'))).toBe('ogg');
    expect(tipoReal(bin('MZ\x90\x00'))).toBe('executavel');
    expect(tipoReal(bin('\x7fELF\x02'))).toBe('executavel');
    expect(tipoReal(bin('#!/bin/sh\nrm -rf /'))).toBe('executavel');
    expect(tipoReal(bin('PK\x03\x04'))).toBe('zip');
    expect(tipoReal(bin('\xef\xbb\xbf<?xml version="1.0"?><nfeProc>'))).toBe('xml');
    expect(tipoReal(bin('<!DOCTYPE html><html>'))).toBe('html');
    expect(tipoReal(bin('<svg onload="alert(1)">'))).toBe('html');
    expect(tipoReal(bin('<?xml version="1.0"?><svg><script>x</script></svg>'))).toBe('html');
    expect(tipoReal(bin('brinco;peso\n123;400'))).toBe('texto');
  });

  it('foto ou áudio baixado da nuvem só vale se for mesmo foto (JPEG) ou áudio do app', () => {
    expect(ehMidiaDoApp(bin('\xff\xd8\xff\xdb'))).toBe(true);
    expect(ehMidiaDoApp(bin('OggS\x00')).valueOf()).toBe(true);
    expect(ehMidiaDoApp(bin('<html><script>'))).toBe(false);
    expect(ehMidiaDoApp(bin('%PDF-1.7'))).toBe(false);
    expect(ehMidiaDoApp(new Uint8Array(bin('\xff\xd8\xff\xdb')).buffer)).toBe(true);
  });

  it('XML da nota: recusa DOCTYPE/ENTITY, script e o que não é XML', () => {
    const ok = conferirXmlNota(new Uint8Array(readFileSync(new URL('./__notas__/nota.xml', import.meta.url))));
    expect(ok).toContain('infNFe');
    const bomba = '<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><nfeProc>&b;</nfeProc>';
    expect(() => conferirXmlNota(bin(bomba))).toThrow(/DOCTYPE/);
    expect(() => conferirXmlNota(bin('<?xml version="1.0"?><?xml-stylesheet href="x.xsl"?><nfeProc/>'))).toThrow(/script/);
    expect(() => conferirXmlNota(bin('MZ\x90'))).toThrow(/não é um XML/);
    expect(() => conferirXmlNota(bin('<nfeProc>\x00</nfeProc>'))).toThrow(/escondidos/);
  });
});
