import { describe, it, expect } from 'vitest';
import type { IngredienteNut } from './nutricao';
import { INGREDIENTES_PARA_TESTE } from './ingredientesExemplo';
import { gerarPdf } from './exportar';
import { relatorioFormulaSalva } from './formulaPdf';

const ing = (id: number, nome: string): IngredienteNut => ({ id, ...INGREDIENTES_PARA_TESTE.find((i) => i.nome.startsWith(nome))! });
const todos = [ing(1, 'Milho'), ing(2, 'Farelo de soja'), ing(3, 'Núcleo RIP')];
const rip = { nome: 'RIP recria', tipo: 'rip' as const, fase: 'rip' as const, unidade: 'kg' as const, consumoPctPV: 0.008,
  itens: [{ ingredienteId: 1, qtd: 575 }, { ingredienteId: 2, qtd: 275 }, { ingredienteId: 3, qtd: 150 }], maoDeObraTon: 100 };
const texto = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return s; };

describe('PDF da fórmula salva (lista da Nutrição)', () => {
  it('leva os ingredientes, a batida de 1.000 kg e o custo com a mão de obra', () => {
    const rel = relatorioFormulaSalva(rip, todos, { precoArroba: 320, rendimento: 0.5 }, true, '2026-12-04');
    expect(rel.titulo).toBe('Fórmula: RIP recria');
    expect(rel.nomeArquivo).toBe('formula-rip-recria-2026-12-04');
    const t = texto(gerarPdf(rel.titulo, 'x', rel.blocos)).replace(/[  ]/g, ' ');
    expect(t).toContain('Batida de 1.000 kg');
    expect(t).toContain('Fase: RIP \\(recria\\)');
    expect(t).toContain('Milho');
    expect(t).toContain('R$ 1,974'); // 1,874 dos insumos + 0,100 da mão de obra
    expect(t).toContain('Mão de obra para bater'.replace('ã', '\xe3'));
  });
  it('sem dinheiro: nenhum preço', () => {
    const rel = relatorioFormulaSalva(rip, todos, { precoArroba: 320, rendimento: 0.5 }, false, '2026-12-04');
    expect(texto(gerarPdf(rel.titulo, 'x', rel.blocos))).not.toContain('R$');
  });
  it('fórmula antiga sem fase: usa a fase provável do tipo', () => {
    const rel = relatorioFormulaSalva({ ...rip, fase: undefined }, todos, null, false, '2026-12-04');
    expect(texto(gerarPdf(rel.titulo, 'x', rel.blocos))).toContain('Fase: RIP');
  });
});
