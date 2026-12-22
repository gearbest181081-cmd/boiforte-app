import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { descontosDaNota, interpretarNota, lerDanfe, lerXmlNota, notaDaIA, type Trecho } from './notaFiscal';
import { trechosDaPagina } from './lerPdf';
import { adivinharKg, nfDaVenda, notaJaUsada, precoNoModo, rendimentoDasArrobas, resumoVendaParaObs, vendaDaNota, type ContextoVenda } from './vendaNota';
import { calcularVenda } from './financeiro';
import type { LeituraNota } from '../supabase/functions/_shared/foto';

async function trechosPdf(arquivo: string): Promise<Trecho[]> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await lib.getDocument({ data: new Uint8Array(readFileSync(new URL(`./__notas__/${arquivo}`, import.meta.url))), isEvalSupported: false }).promise;
  const out: Trecho[] = [];
  for (let i = 1; i <= doc.numPages; i++) out.push(...await trechosDaPagina(await doc.getPage(i) as never, i));
  return out;
}
const xml = (arquivo: string) => readFileSync(new URL(`./__notas__/${arquivo}`, import.meta.url), 'utf8');

const SEM_PESAGEM: ContextoVenda = { precoArroba: 320, rendimento: 0.5, pesoNaData: () => null };
/** Valor da venda como o app (e o servidor) calcula, com o que a nota pôs nos campos. */
const bruto = (v: ReturnType<typeof vendaDaNota>, cab = v.cabecas!) =>
  Math.round(calcularVenda({ cabecas: cab, pesoMedio: v.peso ?? 0, rendimento: v.rendimento ?? 0, modo: v.modo, preco: v.preco!, comissaoPct: 0, frete: 0 }).bruto * 100) / 100;

/** Nota como a IA devolve (ler-foto, tipo "nota"). */
const daIA = (r: Partial<LeituraNota>) => interpretarNota(notaDaIA({
  legivel: true, numero: '1500', serie: '1', dataEmissao: '05/12/2026', dataSaida: '05/12/2026', fornecedor: 'LUIZ PECUARISTA EXEMPLO', documento: '12345678909',
  municipio: 'Ribas do Rio Pardo', uf: 'MS', itens: [], frete: null, valorNota: null, volumes: null, pesoLiquido: null, pesoBruto: null, informacoes: null, ...r,
}));

describe('nota de venda para o frigorífico (DANFE de entrada, em arroba)', () => {
  it('lê comprador, arrobas, peso do transporte, GTA e o Funrural descontado', async () => {
    const d = interpretarNota(lerDanfe(await trechosPdf('nota-venda-arroba.pdf')));
    expect(d).toMatchObject({
      numero: '98765', serie: '1', chave: '50261233444555000177550010000987651876543215', data: '2026-12-09',
      comprador: 'FRIGORIFICO BOI BOM LTDA', docComprador: '33.444.555/0001-77', destino: 'CAMPO GRANDE - MS', fornecedor: 'LUIZ PECUARISTA EXEMPLO',
      cabecas: 20, unidade: 'arroba', arrobas: 412.35, valorAnimais: 127828.5, pesoTransporte: 11920, descontos: 1917.43, sexo: 'macho',
    });
    expect(d.gta).toEqual(['654321 série F']);
  });

  it('vira venda por arroba: preço da @ e rendimento que fecham o valor da nota', async () => {
    const d = interpretarNota(lerDanfe(await trechosPdf('nota-venda-arroba.pdf')));
    const v = vendaDaNota(d, SEM_PESAGEM);
    expect(v).toMatchObject({ modo: 'arroba', cabecas: 20, peso: 596, origemPeso: 'nota', arrobas: 412.35, descontos: 1917.43, comprador: 'FRIGORIFICO BOI BOM LTDA', avisos: [] });
    expect(v.preco).toBeCloseTo(310, 9);
    expect(v.rendimento).toBeCloseTo(412.35 * 15 / (20 * 596), 12); // 51,9%
    expect(bruto(v)).toBe(127828.5);
    const c = calcularVenda({ cabecas: 20, pesoMedio: v.peso!, rendimento: v.rendimento!, modo: 'arroba', preco: v.preco!, comissaoPct: 0, frete: 0, outros: v.descontos });
    expect(Math.round(c.liquido * 100) / 100).toBe(125911.07); // o que caiu na conta: valor − Funrural/RAT/SENAR
    expect(resumoVendaParaObs(d)).toBe('Venda pela NF 98765 série 1 de 09/12/2026. Comprador: FRIGORIFICO BOI BOM LTDA (33.444.555/0001-77). GTA: 654321 série F. Chave: 50261233444555000177550010000987651876543215. Destino: CAMPO GRANDE - MS.');
    expect(nfDaVenda(resumoVendaParaObs(d))).toBe('98765');
  });
});

describe('nota de venda do produtor (XML, por cabeça)', () => {
  it('comprador é o destinatário; Funrural do XML; preço por cabeça exato', () => {
    const d = interpretarNota(lerXmlNota(xml('nota-venda-cabeca.xml')));
    expect(d).toMatchObject({
      numero: '312', comprador: 'AGROPECUARIA SANTA FE LTDA', docComprador: '22.333.444/0001-55', destino: 'Campo Grande - MS', fornecedor: 'LUIZ PECUARISTA EXEMPLO',
      docFornecedor: '123.456.789-09', data: '2026-12-12', cabecas: 25, unidade: 'cabeca', valorAnimais: 105000, pesoInfo: 375, descontos: 1575, recria: true,
    });
    const v = vendaDaNota(d, SEM_PESAGEM);
    expect(v).toMatchObject({ modo: 'cabeca', cabecas: 25, preco: 4200, peso: 375, origemPeso: 'nota', arrobas: null, descontos: 1575 });
    expect(bruto(v)).toBe(105000);
  });

  it('o mesmo valor por cabeça para 3 cabeças (dízima) continua fechando o total', () => {
    const d = daIA({ itens: [{ descricao: 'VACAS NELORE', unidade: 'CB', quantidade: 3, valorUnit: 33333.33, valorTotal: 100000 }], comprador: 'JOSE COMPRADOR' });
    const v = vendaDaNota(d, SEM_PESAGEM);
    expect(v.preco).toBeCloseTo(100000 / 3, 9);
    expect(bruto(v)).toBe(100000);
  });
});

describe('nota em quilo', () => {
  const kg = (descricao: string, kgTotal: number, valor: number, info: string | null = null) =>
    daIA({ itens: [{ descricao, unidade: 'KG', quantidade: kgTotal, valorUnit: Math.round((valor / kgTotal) * 10000) / 10000, valorTotal: valor }], informacoes: info, comprador: 'FRIGORIFICO X' });

  it('kg de carcaça escrito na nota vira arroba (kg ÷ 15)', () => {
    const d = kg('BOI GORDO 18 CABEÇAS - PESO CARCAÇA', 5400, 111600); // 360 @ a R$ 310
    expect(d).toMatchObject({ unidade: 'kg', kg: 5400, pesoDe: 'carcaca', cabecas: 18 });
    const v = vendaDaNota(d, { ...SEM_PESAGEM, pesoNaData: () => 560 });
    expect(v).toMatchObject({ modo: 'arroba', arrobas: 360, peso: 560, origemPeso: 'lote', kg: { tipo: 'carcaca', escrito: true } });
    expect(v.preco).toBeCloseTo(310, 9);
    expect(v.rendimento).toBeCloseTo(300 / 560, 12);
    expect(bruto(v)).toBe(111600);
  });

  it('kg vivo vira venda por cabeça, com o peso da nota', () => {
    const d = kg('BOVINOS MACHOS 20 CABEÇAS KG VIVO', 9000, 99000); // R$ 11/kg vivo
    const v = vendaDaNota(d, SEM_PESAGEM);
    expect(v).toMatchObject({ modo: 'cabeca', preco: 4950, peso: 450, origemPeso: 'nota', kg: { tipo: 'vivo', escrito: true } });
    expect(bruto(v)).toBe(99000);
  });

  it('sem escrito: adivinha pela pesagem do lote e, sem pesagem, pelo preço do kg', () => {
    const carc = kg('BOVINOS MACHOS 20 CABEÇAS', 6000, 124000); // 300 kg/cab, R$ 20,67/kg
    expect(carc.pesoDe).toBeNull();
    expect(vendaDaNota(carc, { ...SEM_PESAGEM, pesoNaData: () => 560 }).kg).toMatchObject({ tipo: 'carcaca', escrito: false });
    expect(vendaDaNota(carc, SEM_PESAGEM).kg?.tipo).toBe('carcaca'); // R$ 20,67/kg está perto de 320 ÷ 15
    const vivo = kg('BOVINOS MACHOS 20 CABEÇAS', 11000, 117000); // 550 kg/cab, R$ 10,64/kg
    expect(vendaDaNota(vivo, SEM_PESAGEM).kg?.tipo).toBe('vivo');
    expect(vendaDaNota(vivo, { ...SEM_PESAGEM, pesoNaData: () => 540 }).kg?.tipo).toBe('vivo');
    // a pessoa troca: o mesmo arquivo lido como carcaça
    const trocado = vendaDaNota(vivo, SEM_PESAGEM, 'carcaca');
    expect(trocado).toMatchObject({ modo: 'arroba', kg: { tipo: 'carcaca' } });
    expect(trocado.arrobas).toBeCloseTo(11000 / 15, 9);
    expect(adivinharKg(6000, 20, null, null, SEM_PESAGEM)).toBe('vivo');
  });
});

describe('peso vivo da venda em arroba', () => {
  const arroba = (r: Partial<LeituraNota> = {}) => daIA({ itens: [{ descricao: 'BOI GORDO NELORE 20 CABEÇAS', unidade: '@', quantidade: 400, valorUnit: 300, valorTotal: 120000 }], ...r });

  it('peso médio da nota que é de carcaça não vale: usa a pesagem do lote', () => {
    const v = vendaDaNota(arroba({ informacoes: 'PESO MEDIO 300 KG' }), { ...SEM_PESAGEM, pesoNaData: () => 575 });
    expect(v).toMatchObject({ peso: 575, origemPeso: 'lote' });
    expect(v.avisos[0]).toMatch(/não fecha com as arrobas/);
    expect(bruto(v)).toBe(120000);
  });

  it('sem peso nenhum: calcula pelo rendimento da Configuração e avisa', () => {
    const v = vendaDaNota(arroba(), { ...SEM_PESAGEM, rendimento: 0.52 });
    expect(v).toMatchObject({ peso: 576.9, origemPeso: 'rendimento' }); // 400 × 15 ÷ 20 ÷ 0,52
    expect(v.avisos.join(' ')).toMatch(/rendimento de 52% da Configuração/);
    expect(bruto(v)).toBe(120000);
  });

  it('boi magro em @ de peso vivo ÷ 30 fecha com 50%', () => {
    const v = vendaDaNota(arroba({ pesoLiquido: 12000 }), SEM_PESAGEM); // 600 kg ÷ 30 = 20 @/cab
    expect(v).toMatchObject({ peso: 600, origemPeso: 'nota' });
    expect(v.rendimento).toBeCloseTo(0.5, 12);
  });

  it('rendimento: @ × 15 ÷ (cabeças × peso)', () => {
    expect(rendimentoDasArrobas(412.35, 20, 596)).toBeCloseTo(0.5189, 4);
    expect(rendimentoDasArrobas(100, 0, 500)).toBeNull();
  });
});

describe('Funrural, RAT e SENAR descontados', () => {
  it('soma cada um; o valor da nota (base) e o percentual ficam de fora', () => {
    expect(descontosDaNota('FUNRURAL RETIDO (1,2%): R$ 1.533,94. RAT (0,1%): R$ 127,83. SENAR (0,2%): R$ 255,66.', 127828.5)).toBe(1917.43);
    expect(descontosDaNota('FUNRURAL 1,50% SOBRE R$ 127.828,50 = R$ 1.917,43', 127828.5)).toBe(1917.43);
    expect(descontosDaNota('Contribuição previdenciária (Funrural): 1.917,43', 127828.5)).toBe(1917.43);
  });
  it('total escrito junto com as partes não conta duas vezes', () => {
    expect(descontosDaNota('FUNRURAL TOTAL 1.917,43 (INSS 1.533,94 RAT 127,83 SENAR 255,66)', 127828.5)).toBe(1917.43);
    expect(descontosDaNota('FUNRURAL R$ 1.917,43. TOTAL INSS RETIDO R$ 1.917,43', 127828.5)).toBe(1917.43);
  });
  it('sem valor em reais, nada', () => {
    expect(descontosDaNota('NÃO INCIDE INSS CONFORME ART. 25 DA LEI 8.212/91. FUNRURAL RECOLHIDO PELO PRODUTOR.', 50000)).toBeNull();
    expect(descontosDaNota('PESO LIQUIDO 11.920,000 KG. GTA 123', 50000)).toBeNull();
    expect(descontosDaNota('', 50000)).toBeNull();
  });
  it('mais de 5% do valor dos animais não é tributo', () => {
    expect(descontosDaNota('FUNRURAL 9.000,00', 50000)).toBeNull();
    expect(descontosDaNota('', 50000, 750)).toBe(750); // do XML
    expect(descontosDaNota('', 50000, 9000)).toBeNull();
  });
});

describe('comprador lido pela IA', () => {
  it('a IA diz quem comprou; a ler-foto antiga (sem comprador) continua funcionando', () => {
    const itens = [{ descricao: 'BOVINOS 10 CABEÇAS', unidade: 'CB', quantidade: 10, valorUnit: 5000, valorTotal: 50000 }];
    expect(daIA({ itens, comprador: 'FRIGORIFICO Y LTDA', documentoComprador: '11222333000144' })).toMatchObject({ comprador: 'FRIGORIFICO Y LTDA', docComprador: '11.222.333/0001-44', fornecedor: 'LUIZ PECUARISTA EXEMPLO' });
    const antiga = daIA({ itens });
    expect(antiga).toMatchObject({ comprador: null, docComprador: null, cabecas: 10, precoCab: 5000 });
  });
});

describe('nota repetida', () => {
  const lotes = [{ id: 1, nome: 'Boi gordo 1', obs: 'Compra pela NF 4521. Chave: 50261112345678000190550010000045211123456780.' }, { id: 2, nome: 'Recria 2', obs: undefined }];
  it('pela chave: venda já lançada ou nota de compra de um lote', async () => {
    const d = interpretarNota(lerDanfe(await trechosPdf('nota-venda-arroba.pdf')));
    const vendas = [{ loteId: 2, data: '2026-12-09', comprador: 'Frigorífico', obs: resumoVendaParaObs(d) }];
    expect(notaJaUsada(d, vendas, lotes)).toEqual({ tipo: 'venda', lote: 'Recria 2', data: '2026-12-09' });
    expect(notaJaUsada(d, [], lotes)).toBeNull();
    const compra = interpretarNota(lerXmlNota(xml('nota.xml')));
    expect(notaJaUsada(compra, [], lotes)).toEqual({ tipo: 'compra', lote: 'Boi gordo 1' });
  });
  it('sem chave (IA): mesmo número e mesmo comprador', () => {
    const d = daIA({ numero: '1500', comprador: 'FRIGORIFICO Y LTDA', itens: [{ descricao: 'BOIS', unidade: 'CB', quantidade: 5, valorUnit: 6000, valorTotal: 30000 }] });
    const obs = resumoVendaParaObs(d);
    expect(obs.startsWith('Venda pela NF 1500 série 1 de 05/12/2026. Comprador: FRIGORIFICO Y LTDA.')).toBe(true);
    expect(notaJaUsada(d, [{ loteId: 1, data: '2026-12-05', comprador: 'Frigorifico Y Ltda', obs }], lotes)?.tipo).toBe('venda');
    expect(notaJaUsada({ ...d, comprador: 'OUTRO' }, [{ loteId: 1, data: '2026-12-05', comprador: 'Frigorifico Y Ltda', obs }], lotes)).toBeNull();
    expect(notaJaUsada({ ...d, numero: '15000' }, [{ loteId: 1, data: '2026-12-05', comprador: 'Frigorifico Y Ltda', obs }], lotes)).toBeNull();
  });
  it('o texto guardado cabe em 300 letras e não perde a chave', () => {
    const d = interpretarNota(lerXmlNota(xml('nota-venda-cabeca.xml')));
    const longo = resumoVendaParaObs({ ...d, gta: Array.from({ length: 20 }, (_, i) => `${100000 + i} série G`), destino: 'X'.repeat(70) });
    expect(longo.length).toBeLessThanOrEqual(300);
    expect(longo).toContain(`Chave: ${d.chave}`);
    expect(longo).not.toContain('Destino');
  });
});

describe('trocar entre arroba e cabeça com a nota', () => {
  it('o preço muda de jeito e o valor continua o da nota', () => {
    expect(precoNoModo('cabeca', 127828.5, 20, null)).toBeCloseTo(6391.425, 9);
    expect(precoNoModo('arroba', 105000, 25, 25 * 375 * 0.5 / 15)).toBeCloseTo(336, 9);
    expect(precoNoModo('arroba', 105000, 25, null)).toBeNull();
    expect(precoNoModo('cabeca', null, 25, null)).toBeNull();
  });
});
