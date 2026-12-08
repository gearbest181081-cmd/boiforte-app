import { describe, it, expect } from 'vitest';
import { compararIngredientes, compararProdutos, consumoPctDoG, consumoSugeridoG, precoQueEmpata, produtoAvulso } from './comparar';
import { conclusoesIngredientes, pdfCompararIngredientes } from './simulacaoPdf';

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

describe('consumo digitado em g/cab/dia (Minhas fórmulas)', () => {
  it('vazio = o consumo da fórmula × peso; digitado = vale o que o produtor pôs em tudo', () => {
    const a = produtoAvulso('RIP', 'rip', 0.007, { ...base, pb: 20, ndt: 70, preco: 2 }, undefined, 0.75);
    const vazio = compararProdutos([a, a], 300, 10).linhas[0];
    expect(vazio.consumoInformado).toBe(false);
    expect(vazio.gDia).toBeCloseTo(2100, 6); // 300 kg × 0,7%
    // o gado dele come 1,5 kg/cab/dia dessa ração na fase dele
    const dig = compararProdutos([{ ...a, gDia: 1500 }, a], 300, 10).linhas[0];
    expect(dig.consumoInformado).toBe(true);
    expect(dig.gDia).toBe(1500);
    expect(dig.consumoPctPV).toBeCloseTo(0.005, 9); // 1,5 kg ÷ 300 kg
    expect(dig.custoDia).toBeCloseTo(3, 6); // 1,5 kg × R$ 2,00
    expect(dig.custoMes).toBeCloseTo(900, 6); // 10 cab × 30 dias
    // custo da @: R$ 3,00 ÷ (0,75 × 50% ÷ 15) = R$ 120,00
    expect(dig.custoArroba).toBeCloseTo(120, 6);
  });
  it('consumo digitado muda a faixa dos minerais (depende do consumo)', () => {
    const sal = produtoAvulso('Sal', 'sal_mineral', 0.0005, { ...base, pb: 0, ndt: 0, ca: 18, p: 8, cobre: 600, manganes: 900, preco: 3 });
    const faixaP = (g?: number) => compararProdutos([{ ...sal, gDia: g }, sal], 300, 1).linhas[0].avaliacao.find((x) => x.chave === 'p')!.faixa!;
    // comendo o dobro (300 g em vez de 150 g), o sal precisa de menos fósforo por kg
    expect(faixaP(300).min!).toBeLessThan(faixaP().min!);
  });
  it('a fase da fórmula muda a faixa (RIP pede mais proteína no proteinado)', () => {
    const p = produtoAvulso('Prot 32', 'proteinado', 0.001, { ...base, pb: 32, preco: 3 });
    const semFase = compararProdutos([p, p], 300, 1).linhas[0];
    const naRip = compararProdutos([{ ...p, fase: 'rip' }, p], 300, 1).linhas[0];
    expect(semFase.avaliacao.find((x) => x.chave === 'pb')!.status).toBe('dentro');
    expect(naRip.avaliacao.find((x) => x.chave === 'pb')!.status).toBe('abaixo'); // RIP: PB de 35% a 50%
  });
  it('confinamento: consumo é de matéria seca, a sugestão vem como vai no cocho', () => {
    // 400 kg × 2,3% = 9,2 kg de MS; mistura com 60% de MS = 15,33 kg no cocho
    expect(consumoSugeridoG('confinamento', 0.023, 400, 60)).toBeCloseTo(15333.33, 1);
    expect(consumoPctDoG('confinamento', 15333.33, 400, 60)).toBeCloseTo(0.023, 6);
    expect(consumoSugeridoG('proteinado', 0.001, 400, 90)).toBeCloseTo(400, 6); // fora do confinamento não converte
    expect(consumoPctDoG('rip', 1000, 0)).toBeNull(); // sem peso não dá para converter
  });
});

describe('comparar ingredientes (compra)', () => {
  const milho = { ms: 88, pb: 8, ndt: 78, ca: 0.03, p: 0.25, preco: 1.2 };
  const ddg = { ms: 90, pb: 30, ndt: 77, ca: 0.05, p: 0.8, preco: 1.6 };
  it('milho × DDG: DDG é a proteína mais barata, milho a energia mais barata', () => {
    const r = compararIngredientes([{ nome: 'Milho', ing: milho }, { nome: 'DDG', ing: ddg }]);
    // milho: 1,20 ÷ 8% = R$ 15,00/kg PB; 1,20 ÷ 78% = R$ 1,538/kg NDT. DDG: 1,60 ÷ 30% = R$ 5,333; 1,60 ÷ 77% = R$ 2,078
    expect(r.linhas[0].rsKg.pb).toBeCloseTo(15, 6);
    expect(r.linhas[1].rsKg.pb).toBeCloseTo(5.3333, 3);
    expect(r.linhas[0].rsKg.ndt).toBeCloseTo(1.5385, 3);
    expect(r.maisBarato.pb).toBe(1);
    expect(r.maisBarato.ndt).toBe(0);
    expect(r.maisBarato.p).toBeNull(); // fósforo abaixo de 1% não entra na disputa
    expect(r.linhas[0].precoTon).toBe(1200);
    expect(r.linhas[0].precoKgMs).toBeCloseTo(1.3636, 3);
    // DDG empata na energia em 1,538 × 77% = R$ 1,18/kg
    expect(precoQueEmpata(r.linhas[0], r.linhas[1], 'ndt')).toBeCloseTo(1.1846, 3);
    const c = conclusoesIngredientes(r);
    expect(c.map((x) => x.id)).toEqual(['barato_pb', 'barato_ndt', 'cadaUm']);
    expect(c[2].texto).toMatch(/R\$\s1,18 o kg/);
  });
  it('dois núcleos: fósforo mais barato e o mais barato na tonelada de ração', () => {
    const a = { ms: 95, pb: 30, ndt: 20, ca: 8, p: 2.5, preco: 3.0 };
    const b = { ms: 95, pb: 25, ndt: 20, ca: 10, p: 4, preco: 4.0 };
    const r = compararIngredientes([{ nome: 'Núcleo A', ing: a, kgPorTon: 60 }, { nome: 'Núcleo B', ing: b, kgPorTon: 40 }]);
    // A: 3 ÷ 2,5% = R$ 120/kg P; B: 4 ÷ 4% = R$ 100. Por tonelada: A 60 × 3 = R$ 180; B 40 × 4 = R$ 160
    expect(r.maisBarato.p).toBe(1);
    expect(r.maisBarato.pb).toBe(0);
    expect(r.linhas[0].custoTonRacao).toBe(180);
    expect(r.menorPorTon).toBe(1);
    expect(conclusoesIngredientes(r).map((x) => x.id)).toContain('menorPorTon');
  });
  it('proteína de ureia leva aviso; sem preço não entra na conta', () => {
    const ureia = { ms: 98, pb: 281, ndt: 0, ca: 0, p: 0, preco: 4.5, ureia: true };
    const soja = { ms: 89, pb: 45, ndt: 73, ca: 0.3, p: 0.58, preco: 2.67 };
    const r = compararIngredientes([{ nome: 'Ureia', ing: ureia }, { nome: 'Soja', ing: soja }, { nome: 'Sem preço', ing: { ...soja, preco: 0 } }]);
    expect(r.maisBarato.pb).toBe(0);
    expect(r.linhas[2].rsKg.pb).toBeNull();
    expect(conclusoesIngredientes(r)[0].texto).toContain('ureia');
    expect(r.maisBarato.ndt).toBeNull(); // só a soja tem NDT com preço
    const pdf = pdfCompararIngredientes(r, '2026-12-04');
    expect(pdf.nomeArquivo).toMatch(/comparar-ingredientes/);
  });
});
