import { describe, it, expect } from 'vitest';
import { gerarPdf, infoJpeg } from './exportar';
import { pdfAnotacao, situacaoAnotacao } from './anotacaoPdf';
import { MARCA_PDF } from './marcaPdf';
import type { Anotacao } from './db';
import { subtituloSimulacao, type RelatorioSimulacao } from './simulacaoPdf';

const HOJE = '2026-12-10';
const jpeg = Uint8Array.from(atob(MARCA_PDF.jpegBase64), (c) => c.charCodeAt(0)); // JPEG de verdade, 703×120
function pdfTexto(rel: RelatorioSimulacao): string {
  const bytes = gerarPdf(rel.titulo, subtituloSimulacao('Chácara Moriá', HOJE, rel.rotuloData), rel.blocos);
  expect(String.fromCharCode(...bytes.subarray(0, 5))).toBe('%PDF-');
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
}

const base: Anotacao = {
  id: 1, texto: 'Jogar herbicida na praça de alimentação do Módulo 2', categoria: 'pasto', moduloId: 1, piqueteId: null,
  urgente: true, feita: false, data: '2026-12-10', autor: 'Dhyan Carlos', fotos: [{ foto: 'a' }], criadoEm: 1,
};

describe('infoJpeg', () => {
  it('lê largura, altura e cores do cabeçalho', () => {
    expect(infoJpeg(jpeg)).toMatchObject({ largura: MARCA_PDF.largura, altura: MARCA_PDF.altura, cores: 3 });
  });
  it('JPEG em pé, cinza (montado à mão)', () => {
    const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 11, 8, 0x04, 0x00, 0x03, 0x00, 1, 1, 0x11, 0, 0xff, 0xd9]);
    expect(infoJpeg(b)).toMatchObject({ largura: 768, altura: 1024, cores: 1 });
  });
  it('o que não é JPEG fica de fora', () => {
    expect(infoJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(infoJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull();
    expect(infoJpeg(new Uint8Array([]))).toBeNull();
  });
});

describe('PDF da anotação', () => {
  it('tudo da anotação: situação, texto, urgência, tipo, lugar, quem anotou e a foto', () => {
    const rel = pdfAnotacao(base, 'MÓDULO ROTACIONADO 2', [jpeg], HOJE);
    expect(rel.titulo).toBe('Anotação: Pasto');
    expect(rel.nomeArquivo).toBe('anotacao-jogar-herbicida-na-praca-de-alimentacao-2026-12-10');
    expect(subtituloSimulacao('Chácara Moriá', HOJE, rel.rotuloData)).toBe('Chácara Moriá · feito em 10/12/2026');
    const t = pdfTexto(rel);
    expect(t).toContain('URGENTE: a fazer');
    expect(t).toContain('O que precisa ser feito');
    expect(t).toContain('Jogar herbicida na pra\xe7a de alimenta\xe7\xe3o do M\xf3dulo 2');
    expect(t).toContain('M\xd3DULO ROTACIONADO 2');
    expect(t).toContain('Dhyan Carlos');
    expect(t).toContain('10/12/2026');
    expect(t).toContain('(Urgente) Tj');
    // logotipo + a foto, cada uma com o seu tamanho
    expect(t.match(/\/DCTDecode/g)).toHaveLength(2);
    expect(t).toContain(`/Im2 `);
    expect(t).toMatch(/\/Width 703 \/Height 120 \/ColorSpace \/DeviceRGB/);
    expect(t).toContain('Feito no app BoiForteApp em 10/12/2026.');
  });

  it('feita: diz quando e quem fez; sem foto, sem bloco de fotos', () => {
    const a = { ...base, urgente: false, feita: true, feitaEm: '2026-12-11', feitaPor: 'Luiz', fotos: [], categoria: undefined };
    expect(situacaoAnotacao(a)).toBe('Feita em 11/12/2026 por Luiz');
    const rel = pdfAnotacao(a, '', [], HOJE);
    expect(rel.titulo).toBe('Anotação');
    const t = pdfTexto(rel);
    expect(t).toContain('Feita em 11/12/2026 por Luiz');
    expect(t).toContain('Lugar n\xe3o marcado');
    expect(t).toContain('N\xe3o marcado');
    expect(t).toContain('Pode esperar');
    expect(t).not.toContain('URGENTE');
    expect(t.match(/\/DCTDecode/g)).toHaveLength(1);
  });

  it('foto que não está no celular: avisa no PDF; várias fotos entram todas', () => {
    const rel = pdfAnotacao({ ...base, fotos: [{ foto: 'a' }, { foto: 'b' }, { foto: 'c' }] }, '', [jpeg, null, jpeg], HOJE);
    const t = pdfTexto(rel);
    expect(t).toContain('Fotos \\(2\\)');
    expect(t).toContain('Uma foto n\xe3o est\xe1 neste celular');
    expect(t.match(/\/DCTDecode/g)).toHaveLength(3);
    expect(t).toMatch(/\/XObject << \/Im1 \d+ 0 R \/Im2 \d+ 0 R \/Im3 \d+ 0 R >>/);
  });

  it('texto em várias linhas fica em várias linhas; emoji sai; texto enorme continua na outra página', () => {
    const t = pdfTexto(pdfAnotacao({ ...base, texto: 'Primeira linha 🐂\nSegunda linha' }, '', [], HOJE));
    expect(t).toContain('(Primeira linha) Tj');
    expect(t).toContain('(Segunda linha) Tj');
    expect(t).not.toContain('Primeira linha ?');
    const longo = Array.from({ length: 90 }, (_, i) => `Linha ${i + 1}`).join('\n');
    const t2 = pdfTexto(pdfAnotacao({ ...base, texto: longo }, '', [], HOJE));
    expect(t2).toContain('(Linha 90) Tj');
    expect(t2).toMatch(/\/Count [2-9]/);
  });
});
