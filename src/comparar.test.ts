import { describe, it, expect } from 'vitest';
import { compararProdutos, produtoAvulso } from './comparar';

const base = { ms: 92, ndt: 55, ca: 5, p: 1.5, fb: 8, cobre: 200, manganes: 250 };

describe('comparar produtos', () => {
  it('proteinados: o mais adequado e o de menor custo por kg de proteína', () => {
    const a = produtoAvulso('Barato fraco', 'proteinado', 0.001, { ...base, pb: 25, preco: 2.4 }); // PB abaixo de 30%
    const b = produtoAvulso('Bom', 'proteinado', 0.001, { ...base, pb: 40, preco: 3.6 }); // R$ 9,00 por kg de PB
    const c = produtoAvulso('Bom caro', 'proteinado', 0.001, { ...base, pb: 40, preco: 4.0 });
    const r = compararProdutos([a, b, c], 300, 50);
    expect(r.mesmoTipo).toBe(true);
    expect(r.melhorTipo).toBe(1);
    expect(r.linhas[1].chave.custoKg).toBeCloseTo(9, 6);
    expect(r.linhas[0].chave.custoKg).toBeCloseTo(9.6, 6);
    expect(r.melhorCusto).toBe(1);
    // 300 kg × 0,1% = 300 g/dia × R$ 3,60 = R$ 1,08/cab/dia; 50 cab × 30 dias = R$ 1.620
    expect(r.linhas[1].gDia).toBeCloseTo(300, 6);
    expect(r.linhas[1].custoMes).toBeCloseTo(1620, 6);
  });
  it('produto com problema crítico (ureia acima) não ganha o custo-benefício', () => {
    const perigoso = produtoAvulso('Barato com ureia', 'proteinado', 0.001, { ...base, pb: 45, preco: 2.0, ureiaTeor: 20 });
    const ok = produtoAvulso('Seguro', 'proteinado', 0.001, { ...base, pb: 40, preco: 3.6 });
    const r = compararProdutos([perigoso, ok], 300, 1);
    expect(r.linhas[0].ureiaAcima).toBe(true);
    expect(r.linhas[0].criticos).toBeGreaterThan(0);
    expect(r.melhorCusto).toBe(1);
    expect(r.melhorTipo).toBe(1);
  });
  it('tipos diferentes: avisa e compara pela diária', () => {
    const sal = produtoAvulso('Sal', 'sal_mineral', 0.0005, { ...base, pb: 0, ndt: 0, ca: 18, p: 8, cobre: 600, manganes: 900, preco: 3 });
    const prot = produtoAvulso('Proteinado', 'proteinado', 0.001, { ...base, pb: 40, preco: 3.6 });
    const r = compararProdutos([sal, prot], 300, 1);
    expect(r.mesmoTipo).toBe(false);
    expect(r.criterioCusto).toBe('diaria');
    expect(r.melhorCusto).toBe(0); // 150 g × 3 = R$ 0,45 contra R$ 1,08
  });
  it('campo vazio no rótulo fica "sem dado" e não conta como problema', () => {
    const semNdt = produtoAvulso('Sem NDT', 'proteinado', 0.001, { ...base, pb: 40, ndt: 0, ca: 0, p: 0, preco: 3.6 }, ['ndt', 'ca', 'p']);
    const l = compararProdutos([semNdt, semNdt], 300, 1).linhas[0];
    expect(l.avaliacao.filter((a) => a.status === 'sem_dado').map((a) => a.chave)).toEqual(['ndt', 'ca', 'p', 'caP', 'sodio']); // monensina vazia = não tem (não é "sem dado")
    expect(l.criticos).toBe(0);
  });
  it('custo da @ produzida: diária ÷ (GMD × rendimento ÷ 15), e o menor ganha', () => {
    // A: 300 g × R$ 3,60 = R$ 1,08/dia; GMD 0,3 × 50% ÷ 15 = 0,01 @/dia → R$ 108,00 por @
    const a = produtoAvulso('A', 'proteinado', 0.001, { ...base, pb: 40, preco: 3.6 }, undefined, 0.3);
    // B: 900 g × R$ 2,00 = R$ 1,80/dia; GMD 0,6 → 0,02 @/dia → R$ 90,00 por @ (mais caro por dia, mais barato por @)
    const b = produtoAvulso('B', 'proteico_energetico', 0.003, { ...base, pb: 25, ndt: 65, preco: 2 }, undefined, 0.6);
    const r = compararProdutos([a, b], 300, 1, 0.5);
    expect(r.linhas[0].custoArroba).toBeCloseTo(108, 6);
    expect(r.linhas[1].custoArroba).toBeCloseTo(90, 6);
    expect(r.menorArroba).toBe(1);
    expect(r.linhas[0].custoDia).toBeLessThan(r.linhas[1].custoDia); // o A sai mais barato por dia, mas a @ do B sai mais barata
    // rendimento das Configurações muda a conta (52%)
    expect(compararProdutos([a, b], 300, 1, 0.52).linhas[0].custoArroba).toBeCloseTo(1.08 / (0.3 * 0.52 / 15), 6);
  });
  it('custo da @: produto com problema crítico não ganha, mesmo mais barato', () => {
    const perigoso = produtoAvulso('Barato com ureia', 'proteinado', 0.001, { ...base, pb: 45, preco: 2.0, ureiaTeor: 20 }, undefined, 0.3);
    const ok = produtoAvulso('Seguro', 'proteinado', 0.001, { ...base, pb: 40, preco: 3.6 }, undefined, 0.3);
    const r = compararProdutos([perigoso, ok], 300, 1);
    expect(r.linhas[0].custoArroba!).toBeLessThan(r.linhas[1].custoArroba!);
    expect(r.menorArroba).toBe(1);
  });
  it('sem GMD não calcula o custo da @', () => {
    const a = produtoAvulso('A', 'proteinado', 0.001, { ...base, pb: 40, preco: 3.6 });
    const r = compararProdutos([a, a], 300, 1);
    expect(r.linhas[0].custoArroba).toBeNull();
    expect(r.menorArroba).toBeNull();
  });
  it('um produto só não tem vencedor', () => {
    expect(compararProdutos([produtoAvulso('X', 'rip', 0.007, { ...base, pb: 20, preco: 2 })], 300, 1).melhorTipo).toBeNull();
  });
});
