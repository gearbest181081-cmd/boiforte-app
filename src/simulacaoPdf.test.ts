import { describe, it, expect } from 'vitest';
import { seMudarGmd, seSegurar, simularCompra } from './simulacao';
import { projetarRebanho, reterNovilhas, venderOuRecriar } from './cria';
import { compararProdutos, produtoAvulso } from './comparar';
import { avaliarNutrientes } from './faixas';
import { batida, calcularFormula, type IngredienteNut } from './nutricao';
import { INGREDIENTES_PARA_TESTE } from './ingredientesExemplo';
import { gerarPdf } from './exportar';
import {
  conclusaoAgio, conclusaoCompra, conclusaoGmd, conclusaoNovilhas, conclusaoSegurar, conclusoesComparar,
  pdfCompra, pdfComparar, pdfDesmama, pdfFormula, pdfGmd, pdfNovilhas, pdfRebanho, pdfSegurar, subtituloSimulacao, type RelatorioSimulacao,
} from './simulacaoPdf';

const HOJE = '2026-12-04';
/** O PDF como texto (Latin-1), para procurar as frases que foram escritas nele. */
function pdfTexto(rel: RelatorioSimulacao): string {
  const bytes = gerarPdf(rel.titulo, subtituloSimulacao('Fazenda Boa Vista', HOJE), rel.blocos);
  expect(String.fromCharCode(...bytes.subarray(0, 5))).toBe('%PDF-');
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
}
/** Como a frase fica dentro do PDF: espaço especial do R$ vira espaço normal e os parênteses são escapados. */
const noPdf = (s: string) => s.replace(/[  ]/g, ' ').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

describe('PDF das simulações', () => {
  it('subtítulo com a fazenda e o dia', () => {
    expect(subtituloSimulacao('Fazenda Boa Vista', HOJE)).toBe('Fazenda Boa Vista · simulação de 04/12/2026');
    expect(subtituloSimulacao(null, HOJE)).toBe('simulação de 04/12/2026');
  });

  it('mudar o GMD: mesma conclusão da tela, números usados e nome do arquivo', () => {
    const e = { peso: 300, alvo: 450, gmdAgora: 0.6, gmdNovo: 0.8, custoDia: 5, lote: 'Macho 1º lote', cabecas: 50 };
    const r = seMudarGmd(e.peso, e.alvo, e.gmdAgora, e.gmdNovo, e.custoDia)!;
    const c = conclusaoGmd(e, r, HOJE);
    expect(c.titulo).toBe('Antecipa a saída em 62 dias');
    expect(c.nivel).toBe('bom');
    expect(c.texto).toContain('no lote');
    const rel = pdfGmd(e, r, HOJE);
    expect(rel.nomeArquivo).toBe('simulacao-mudar-gmd-macho-1-lote-2026-12-04');
    const t = pdfTexto(rel);
    expect(t).toContain('Simula\xe7\xe3o: se eu mudar o GMD');
    expect(t).toContain('Antecipa a sa\xedda em 62 dias');
    expect(t).toContain('N\xfameros usados');
    expect(t).toContain('Macho 1\xba lote');
    expect(t).toContain('Fazenda Boa Vista');
  });

  it('segurar o lote: ganha R$ 422,00 por cabeça, como na tela', () => {
    const e = { pesoHoje: 450, gmd: 0.8, dias: 30, rendimento: 0.5, arrobaHoje: 320, arrobaTravada: 340, custoDiaCab: 5 };
    const r = seSegurar(e);
    const c = conclusaoSegurar(e, r);
    expect(noPdf(c.titulo)).toBe('Ganha R$ 422,00 a mais por cabeça');
    const t = pdfTexto(pdfSegurar(e, r, HOJE));
    expect(t).toContain(noPdf('Ganha R$ 422,00 a mais por cabe\xe7a'));
    expect(t).toContain('@ travada');
  });

  it('comprar gado: prejuízo, ágio e GMD mínimo no PDF', () => {
    const e = { pesoEntrada: 200, precoCompra: 3260, dias: 108, precoArroba: 320, custoKgSuplemento: 1.7, consumoPctPV: 0.003, gmd: 0.75, rendimento: 0.5, maoObraMes: 20, outrosCab: 20, oportunidadeMes: 0.01, cabecas: 10 };
    const r = simularCompra(e);
    expect(noPdf(conclusaoCompra(r, 10).titulo)).toBe('Prejuízo de R$ 608,53 por cabeça');
    const ag = conclusaoAgio(r, e.gmd);
    expect(ag.agio.titulo).toBe('3,52 @ só para pagar o ágio');
    expect(ag.gmd).toMatch(/não paga/);
    const t = pdfTexto(pdfCompra(e, r, HOJE));
    expect(t).toContain(noPdf('Preju\xedzo de R$ 608,53 por cabe\xe7a'));
    expect(t).toContain('3,52 @ s\xf3 para pagar o \xe1gio');
    expect(t).toContain('0,978 kg/dia');
    expect(t).toContain('Pagar no m\xe1ximo por cabe\xe7a');
    expect(t).toContain('nas 10 cabe\xe7as');
  });

  it('comparar produtos: o melhor de cada jeito e a tabela produto a produto, sem emoji', () => {
    const base = { ms: 92, ndt: 55, ca: 5, p: 1.5, fb: 8, cobre: 200, manganes: 250 };
    const res = compararProdutos([
      produtoAvulso('Prot A', 'proteinado', 0.001, { ...base, pb: 25, preco: 2.4 }),
      produtoAvulso('Prot B', 'proteinado', 0.001, { ...base, pb: 40, preco: 3.6 }),
    ], 300, 1);
    const cs = conclusoesComparar(res);
    expect(cs.find((c) => c.id === 'melhorTipo')?.titulo).toContain('Prot B');
    expect(noPdf(cs.find((c) => c.id === 'melhorCusto')!.texto)).toContain('R$ 9,00');
    const rel = pdfComparar(res, { pesoKg: 300, cabecas: 1 }, HOJE);
    const t = pdfTexto(rel);
    expect(t).toContain('Produto a produto');
    expect(t).toContain('mais adequado e melhor custo');
    expect(t).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });

  it('cria: vender ou recriar, reter novilhas e rebanho em 5 anos', () => {
    const ed = { cabecas: 100, pesoDesmama: 200, precoBezerroKg: 14, diasRecria: 300, gmd: 0.5, custoCabDia: 3, precoArrobaVenda: 330, mortalidade: 0.02, jurosMes: 0.01 };
    const td = pdfTexto(pdfDesmama(ed, venderOuRecriar(ed), HOJE, 30));
    expect(td).toContain('Vender na desmama');
    expect(td).toContain('Arroba de peso vivo = 30 kg.');

    const en = { novilhas: 10, valorVendaCab: 2500, custoMes: 60, mesesAtePrimeiroParto: 24, taxaPrenhez: 0.8, valorBezerro: 2800, jurosMes: 0 };
    const rn = reterNovilhas(en);
    expect(conclusaoNovilhas(rn).titulo).toBe('Cada novilha retida se paga em 1,8 anos de bezerros');
    expect(pdfTexto(pdfNovilhas(en, rn, HOJE))).toContain('Cada novilha retida se paga em 1,8 anos de bezerros');

    const er = { matrizes: 100, novilhas: 20, touros: 4, natalidade: 0.8, mortBezerros: 0.03, mortAdultos: 0.02, descarte: 0.15, retencaoFemeas: 0.5, idadePrimeiraCria: 2 as const };
    const anos = projetarRebanho(er);
    const rel = pdfRebanho(er, anos, HOJE);
    const tabela = rel.blocos.find((b) => 'titulo' in b && b.titulo === 'Ano a ano') as { linhas: unknown[][] };
    expect(tabela.linhas).toHaveLength(5);
    expect(tabela.linhas[0][1]).toBe(100);
    expect(pdfTexto(rel)).toContain('Desfrute');
  });

  it('fórmula: ingredientes, faixas, batida; sem preço para quem não vê dinheiro', () => {
    const ing = (id: number, nome: string): IngredienteNut => ({ id, ...INGREDIENTES_PARA_TESTE.find((i) => i.nome.startsWith(nome))! });
    const todos = [ing(1, 'Milho'), ing(2, 'Farelo de soja'), ing(3, 'Núcleo RIP')];
    const itens = [{ ingredienteId: 1, qtd: 575 }, { ingredienteId: 2, qtd: 275 }, { ingredienteId: 3, qtd: 150 }];
    const r = calcularFormula(itens, todos);
    const nomeDe = (id: number) => todos.find((g) => g.id === id)!.nome;
    const dados = (comDinheiro: boolean) => ({
      nome: 'RIP recria', fase: 'RIP (recria)', tipo: 'rip' as const, consumoPctPV: 0.008, base: 'mn' as const, unidade: 'kg' as const,
      ingredientes: itens.map((i) => ({ nome: nomeDe(i.ingredienteId), qtd: i.qtd, pct: r.inclusao.find((x) => x.ingredienteId === i.ingredienteId)!.pct, precoKg: todos.find((g) => g.id === i.ingredienteId)!.preco })),
      nutrientes: avaliarNutrientes('rip', r, 0.008, 'rip'), composicao: 'Na matéria natural.', alertas: [{ nivel: 'bom' as const, texto: 'Tudo certo' }],
      dinheiro: comDinheiro ? { custoKg: r.custoKg, custoInsumosKg: r.custoKg, maoKg: 0, diaria: 2.4 * r.custoKg, custoArroba: 150, precoArroba: 320 } : null,
      pesoRef: 300, gmdRef: 0.8, kgDia: 2.4,
      batida: { kg: 1000, itens: batida(r, 1000).map((b) => ({ nome: nomeDe(b.ingredienteId), kg: b.kg, reais: b.kg * todos.find((g) => g.id === b.ingredienteId)!.preco })), maoDeObra: null, total: 1000 * r.custoKg },
      obs: 'Bater no galpão',
    });
    const com = pdfTexto(pdfFormula(dados(true), HOJE));
    expect(com).toContain('F\xf3rmula: RIP recria');
    expect(com).toContain('Batida de 1.000 kg');
    expect(com).toContain('Faixa adequada');
    expect(com).toContain(noPdf('R$ 1,874'));
    expect(com).toContain('Bater no galp\xe3o');
    const sem = pdfTexto(pdfFormula(dados(false), HOJE));
    expect(sem).toContain('Batida de 1.000 kg');
    expect(sem).not.toContain('R$');
  });
});
