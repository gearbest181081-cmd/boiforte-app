import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { notaDaIA, chaveValida, dataISO, interpretarNota, lerDanfe, lerXmlNota, linhaDeProduto, nomeSugerido, numBR, pdfSemTexto, resumoParaObs, type Trecho } from './notaFiscal';
import { trechosDaPagina } from './lerPdf';

async function trechosPdf(arquivo: string): Promise<Trecho[]> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await lib.getDocument({ data: new Uint8Array(readFileSync(new URL(`./__notas__/${arquivo}`, import.meta.url))), isEvalSupported: false }).promise;
  const out: Trecho[] = [];
  for (let i = 1; i <= doc.numPages; i++) out.push(...await trechosDaPagina(await doc.getPage(i) as never, i));
  return out;
}

describe('números e datas da nota', () => {
  it('lê número brasileiro', () => {
    expect(numBR('2.700,0000')).toBe(2700);
    expect(numBR('14.820')).toBe(14820);
    expect(numBR('60')).toBe(60);
    expect(numBR('R$ 1.250,50')).toBe(1250.5);
    expect(numBR('abc')).toBeNull();
  });
  it('data', () => {
    expect(dataISO('15/11/2026')).toBe('2026-11-15');
    expect(dataISO('2026-10-03T08:00:00-03:00')).toBe('2026-10-03');
    expect(dataISO('31/02/2026')).toBeNull();
  });
  it('chave de acesso com dígito certo', () => {
    expect(chaveValida('50261112345678000190550010000045211123456780')).toBe(true);
    expect(chaveValida('50261112345678000190550010000045211123456781')).toBe(false);
  });
  it('linha de produto: quantidade × unitário = total', () => {
    const it = linhaDeProduto('001  BOVINO MACHO NELORE  01022990  090  5101  CB  60,0000  2.700,0000  162.000,00  0,00  0,00  0,00');
    expect(it).toMatchObject({ descricao: 'BOVINO MACHO NELORE', unidade: 'CB', quantidade: 60, valorUnit: 2700, valorTotal: 162000, cfop: '5101' });
    expect(linhaDeProduto('0,00 0,00 0,00 0,00')).toBeNull();
  });
});

describe('PDF da nota (DANFE)', () => {
  it('nota de saída do vendedor, por cabeça, com peso no transporte e GTA', async () => {
    const tr = await trechosPdf('nota-saida-cabeca.pdf');
    expect(pdfSemTexto(tr)).toBe(false);
    const b = lerDanfe(tr);
    expect(b.chave).toBe('50261112345678000190550010000045211123456780');
    expect(b.entrada).toBe(false);
    const d = interpretarNota(b);
    expect(d).toMatchObject({
      numero: '4521', serie: '1', fornecedor: 'AGROPECUARIA BOA VISTA LTDA', docFornecedor: '12.345.678/0001-90', origem: 'CAMPO GRANDE - MS',
      data: '2026-11-15', emissao: '2026-11-14', cabecas: 60, pesoMedio: 247, valorAnimais: 162000, precoCab: 2700, frete: 3500, valorNota: 165500,
      sexo: 'macho', recria: true, faltando: [],
    });
    expect(d.gta).toEqual(['123456 série E']);
    expect(nomeSugerido(d)).toBe('Compra NF 4521 - Agropecuaria Boa Vista');
    expect(resumoParaObs(d)).toContain('GTA: 123456 série E');
    // a observação do lote vai para o vaqueiro: CNPJ da empresa pode, CPF de pessoa não
    expect(resumoParaObs(d)).toContain('12.345.678/0001-90');
    expect(resumoParaObs({ ...d, fornecedor: 'JOSE', docFornecedor: '987.654.321-00' })).toContain('Vendedor: JOSE. ');
  });

  it('nota de entrada (emitida pelo comprador), por kg, machos e fêmeas', async () => {
    const d = interpretarNota(lerDanfe(await trechosPdf('nota-entrada-kg.pdf')));
    expect(d).toMatchObject({
      numero: '88', fornecedor: 'JOSE CARLOS DA SILVA', docFornecedor: '987.654.321-00', origem: 'OURINHOS - SP',
      data: '2026-10-03', cabecas: 30, pesoTotal: 6000, pesoMedio: 200, valorAnimais: 99000, precoCab: 3300, frete: null, sexo: 'misto',
    });
    expect(d.gta).toEqual(['2026.000.789-SP']);
  });
});

describe('XML da NF-e', () => {
  it('lê o XML', () => {
    const d = interpretarNota(lerXmlNota(readFileSync(new URL('./__notas__/nota.xml', import.meta.url), 'utf8')));
    expect(d).toMatchObject({
      numero: '4521', fornecedor: 'AGROPECUARIA BOA VISTA LTDA', docFornecedor: '12.345.678/0001-90', origem: 'Campo Grande - MS',
      data: '2026-11-15', cabecas: 60, pesoMedio: 247, precoCab: 2700, frete: 3500, sexo: 'macho',
    });
    expect(d.gta).toEqual(['123456 série E']);
  });
  it('recusa XML que não é nota', () => {
    expect(() => lerXmlNota('<a>oi</a>')).toThrow(/não é de uma nota/);
  });
});

describe('nota lida pela IA', () => {
  it('vira os mesmos campos do lote', () => {
    const d = interpretarNota(notaDaIA({
      legivel: true, numero: '000.004.521', serie: '1', dataEmissao: '14/11/2026', dataSaida: '15/11/2026', fornecedor: 'JOAO DA SILVA', documento: '98765432100',
      municipio: 'Aquidauana', uf: 'MS', itens: [{ descricao: 'NOVILHAS NELORE', unidade: 'CB', quantidade: 25, valorUnit: 3000, valorTotal: 75000 }],
      frete: null, valorNota: 75000, volumes: null, pesoLiquido: 7500, pesoBruto: null, informacoes: 'GTA: 556677 SÉRIE B',
    }));
    expect(d).toMatchObject({ numero: '4521', fornecedor: 'JOAO DA SILVA', docFornecedor: '987.654.321-00', origem: 'Aquidauana - MS', cabecas: 25, pesoMedio: 300, precoCab: 3000, sexo: 'femea', recria: true, data: '2026-11-15' });
    expect(d.gta).toEqual(['556677 série B']);
  });
});

describe('nota escaneada de leilão (como chega do celular), lida pela IA', () => {
  it('fêmeas de 0 a 12 meses por unidade, GTA nas observações, sem peso', () => {
    const d = interpretarNota(notaDaIA({
      legivel: true, numero: '007.849.531', serie: '890', dataEmissao: '01/10/2026', dataSaida: '01/10/2026', fornecedor: 'FULANO DE TAL', documento: '111.444.777-35',
      municipio: 'Gurupi', uf: 'TO', itens: [{ descricao: 'BOVINO FÊMEA 0 À 12 MESES COMUM', unidade: 'UN', quantidade: 40, valorUnit: 2563.02, valorTotal: 102520.8 }],
      frete: 0, valorNota: 102520.8, volumes: null, pesoLiquido: null, pesoBruto: null,
      informacoes: 'OBS GTA N 111222 SERIE H ANIMAIS RETIRADOS DO RECINTO DO LEILÃO',
    }));
    expect(d).toMatchObject({ numero: '7849531', cabecas: 40, precoCab: 2563.02, sexo: 'femea', recria: true, frete: null, data: '2026-10-01', pesoMedio: null });
    expect(d.gta).toEqual(['111222 série H']);
    expect(d.faltando).toEqual(['peso médio']);
  });
});
