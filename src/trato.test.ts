import { describe, it, expect } from 'vitest';
import { contaTrato, pesoDoDia } from './trato';
import { calcularFormula } from './nutricao';

const pontos = [{ data: '2026-11-01', peso: 300 }, { data: '2026-11-21', peso: 316 }]; // GMD 0,8

describe('peso do dia', () => {
  it('estima com o GMD da última pesagem', () => {
    const p = pesoDoDia(pontos, '2026-12-01')!;
    expect(p.origem).toBe('estimado');
    expect(p.dias).toBe(10);
    expect(p.gmd).toBeCloseTo(0.8, 6);
    expect(p.peso).toBeCloseTo(324, 6);
  });
  it('no dia da pesagem usa o peso pesado', () => {
    expect(pesoDoDia(pontos, '2026-11-21')).toMatchObject({ origem: 'pesagem', peso: 316 });
  });
  it('olhando um dia passado, a pesagem de depois não conta', () => {
    const p = pesoDoDia(pontos, '2026-11-11', 1)!;
    expect(p.ultimaPesagem.data).toBe('2026-11-01');
    expect(p.origemGmd).toBe('meta'); // só uma pesagem até esse dia
    expect(p.peso).toBeCloseTo(310, 6);
  });
  it('sem pesagem não tem peso', () => {
    expect(pesoDoDia([], '2026-11-11')).toBeNull();
  });
});

describe('conta do trato', () => {
  it('peso × consumo % PV × cabeças (suplemento na matéria natural)', () => {
    const c = contaTrato({ pontos, data: '2026-12-01', cabecas: 50, consumoFormula: 0.01, tipo: 'rip' });
    expect(c.falta).toBeNull();
    expect(c.kgCab).toBeCloseTo(3.24, 6);
    expect(c.kgTotal).toBeCloseTo(162, 6);
    expect(c.origemConsumo).toBe('formula');
  });
  it('o consumo do lote vale mais que o da fórmula', () => {
    const c = contaTrato({ pontos, data: '2026-12-01', cabecas: 10, consumoLote: 0.005, consumoFormula: 0.01, tipo: 'rip' });
    expect(c.origemConsumo).toBe('lote');
    expect(c.kgTotal).toBeCloseTo(16.2, 6);
  });
  it('confinamento: consumo na matéria seca vira kg da mistura no cocho', () => {
    const ings = [
      { id: 1, nome: 'Silagem', ms: 35, pb: 7, ndt: 63, ca: 0.3, p: 0.2, preco: 0.25 },
      { id: 2, nome: 'Concentrado', ms: 88, pb: 20, ndt: 80, ca: 1, p: 0.6, preco: 1.8 },
    ];
    const resultado = calcularFormula([{ ingredienteId: 1, qtd: 50 }, { ingredienteId: 2, qtd: 50 }], ings); // 61,5% MS
    const c = contaTrato({ pontos: [{ data: '2026-12-01', peso: 400 }], data: '2026-12-01', cabecas: 100, consumoFormula: 0.023, tipo: 'confinamento', resultado });
    expect(c.base).toBe('ms');
    expect(c.kgCabMs).toBeCloseTo(9.2, 6);
    expect(c.msMistura).toBeCloseTo(61.5, 6);
    expect(c.kgCab).toBeCloseTo(9.2 / 0.615, 6); // ~14,96 kg de mistura, não 9,2
    expect(c.kgTotal).toBeCloseTo(c.kgCab * 100, 6);
  });
  it('diz o que falta quando não dá para fazer a conta', () => {
    expect(contaTrato({ pontos: [], data: '2026-12-01', cabecas: 10, consumoFormula: 0.01, tipo: 'rip' }).falta).toMatch(/Pese/);
    expect(contaTrato({ pontos, data: '2026-12-01', cabecas: 10, consumoFormula: 0, tipo: 'rip' }).falta).toMatch(/consumo/);
    expect(contaTrato({ pontos, data: '2026-12-01', cabecas: 0, consumoFormula: 0.01, tipo: 'rip' }).falta).toMatch(/sem cabeças/);
    const vazio = contaTrato({ pontos, data: '2026-12-01', cabecas: 10, consumoFormula: 0.023, tipo: 'confinamento', resultado: null });
    expect(vazio.falta).toMatch(/matéria seca/);
    expect(vazio.kgTotal).toBe(0);
  });
});
