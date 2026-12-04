import { describe, it, expect } from 'vitest';
import { gerarPdf } from './exportar';
import { pdfResumo } from './resumoPdf';
import type { ResumoWhats } from './resumoDia';
import { subtituloSimulacao, type RelatorioSimulacao } from './simulacaoPdf';

const HOJE = '2026-12-04';
function pdfTexto(rel: RelatorioSimulacao): string {
  const bytes = gerarPdf(rel.titulo, subtituloSimulacao('Chácara Moriá', HOJE, rel.rotuloData), rel.blocos);
  expect(String.fromCharCode(...bytes.subarray(0, 5))).toBe('%PDF-');
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
}

const avisos = Array.from({ length: 10 }, (_, i) => ({
  nivel: (i === 0 ? 'ruim' : 'atencao') as 'ruim' | 'atencao', titulo: `Aviso ${i + 1} 🐂`, texto: `Faça a coisa ${i + 1}.`,
}));
const diario: ResumoWhats = {
  tipo: 'diario', titulo: 'Resumo do dia - Chácara Moriá - sexta, 04/12',
  rebanho: '80 cabeças em 2 lotes, peso médio 395 kg.',
  linhas: ['Hoje: 470 kg para 1 lote (R$ 800)', 'Lote B: 470 kg de TIP'],
  avisos,
};

describe('PDF do resumo do WhatsApp do Dono', () => {
  it('resumo do dia: rebanho, trato e todos os avisos (sem o corte de 8 do WhatsApp)', () => {
    const rel = pdfResumo(diario, 'Chácara Moriá', HOJE);
    expect(rel.titulo).toBe('Resumo do dia');
    expect(rel.nomeArquivo).toBe('resumo-do-dia-chacara-moria-2026-12-04');
    expect(subtituloSimulacao('Chácara Moriá', HOJE, rel.rotuloData)).toBe('Chácara Moriá · resumo de 04/12/2026');
    const t = pdfTexto(rel);
    expect(t).toContain('Rebanho');
    expect(t).toContain('80 cabeças em 2 lotes'.replace('ç', '\xe7'));
    expect(t).toContain('Trato de hoje');
    expect(t).toContain('Lote B: 470 kg de TIP');
    expect(t).toContain('10 avisos para resolver');
    expect(t).toContain('1 problema e 9 de aten\xe7\xe3o');
    expect(t).toContain('Aviso 10');
    // emoji sairia como "?" no papel
    expect(t).not.toContain('Aviso 1 ?');
  });

  it('resumo da semana: o período no título; sem avisos diz que está tudo em dia', () => {
    const rel = pdfResumo({ ...diario, tipo: 'semanal', linhas: ['Nenhuma pesagem na semana.'], avisos: [] }, null, HOJE);
    expect(rel.titulo).toBe('Resumo da semana: 27/11 a 03/12');
    expect(rel.nomeArquivo).toBe('resumo-da-semana-2026-12-04');
    const t = pdfTexto(rel);
    expect(t).toContain('O que aconteceu na semana');
    expect(t).toContain('Nenhum aviso');
    expect(t).toContain('Tudo em dia.');
  });
});
