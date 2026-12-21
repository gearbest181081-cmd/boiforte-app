import { describe, it, expect } from 'vitest';
import { ESQUEMA, assinaturaDaImagem, limparLeitura, validarPedido, segredoConfere } from '../../supabase/functions/_shared/foto';

/** base64 sem "=" no fim (completa com zeros), para dar para emendar mais letras depois. */
const b64 = (s: string) => Buffer.from(s.padEnd(Math.ceil(s.length / 3) * 3, '\x00'), 'latin1').toString('base64');
/** Começo de um JPEG de verdade (FF D8 FF) e de um WebP; o resto não importa para a regra. */
const img = b64('\xff\xd8\xff\xe0\x00\x10JFIF\x00') + 'A'.repeat(200);
const webp = b64('RIFF\x00\x00\x00\x00WEBPVP8 ') + 'A'.repeat(200);

describe('leitura por foto (regras do servidor)', () => {
  it('recusa pedido estranho', () => {
    expect(() => validarPedido(null)).toThrow();
    expect(() => validarPedido({ tipo: 'outro', imagem: img, mime: 'image/jpeg' })).toThrow('Tipo');
    expect(() => validarPedido({ tipo: 'rotulo', imagem: img, mime: 'image/gif' })).toThrow('JPG');
    expect(() => validarPedido({ tipo: 'rotulo', imagem: img + '<script>', mime: 'image/png' })).toThrow('inválida');
    expect(() => validarPedido({ tipo: 'rotulo', imagem: 'A'.repeat(6_000_001), mime: 'image/png' })).toThrow('grande');
    const fazenda = '10000000-0000-4000-8000-000000000001';
    expect(() => validarPedido({ tipo: 'balanca', imagem: webp, mime: 'image/webp' })).toThrow('fazenda');
    expect(() => validarPedido({ tipo: 'balanca', imagem: webp, mime: 'image/webp', fazenda: "x' or 1=1" })).toThrow('fazenda');
    expect(validarPedido({ tipo: 'balanca', imagem: webp, mime: 'image/webp', fazenda, extra: 1 })).toEqual({ tipo: 'balanca', imagem: webp, mime: 'image/webp', fazenda });
  });

  it('confere pelos bytes que é mesmo uma foto (PDF, programa ou página disfarçados não passam)', () => {
    const fazenda = '10000000-0000-4000-8000-000000000001';
    expect(assinaturaDaImagem(img)).toBe('image/jpeg');
    expect(assinaturaDaImagem(b64('\x89PNG\r\n\x1a\n\x00\x00'))).toBe('image/png');
    expect(assinaturaDaImagem(b64('%PDF-1.7\n%'))).toBe('pdf');
    expect(() => validarPedido({ tipo: 'nota', imagem: b64('%PDF-1.7\n1 0 obj << /JS (x) >>') + 'A'.repeat(200), mime: 'image/jpeg', fazenda })).toThrow('PDF não é aceito');
    expect(() => validarPedido({ tipo: 'nota', imagem: b64('MZ\x90\x00\x03') + 'A'.repeat(200), mime: 'image/jpeg', fazenda })).toThrow('foto de verdade');
    expect(() => validarPedido({ tipo: 'nota', imagem: b64('<html><script>') + 'A'.repeat(200), mime: 'image/png', fazenda })).toThrow('foto de verdade');
    expect(() => validarPedido({ tipo: 'rotulo', imagem: img, mime: 'image/png', fazenda })).toThrow('foto de verdade'); // JPEG dizendo ser PNG
    expect(() => validarPedido({ tipo: 'rotulo', imagem: 'A'.repeat(200), mime: 'image/jpeg', fazenda })).toThrow('foto de verdade');
  });

  it('só deixa passar números plausíveis do rótulo', () => {
    const r = limparLeitura('rotulo', { legivel: true, categoria: 'nucleo', nome: ' Núcleo <b>X</b> ', umidade: 10, pb: 40, ndt: 999, ca: 12.5, p: -1, nnp_pb: 28.1, consumo_texto: null, consumo_pct_pv: null, observacao: null });
    expect(r).toEqual({ legivel: true, categoria: 'nucleo', nome: 'Núcleo bX/b', ms: 90, pb: 40, ndt: null, ca: 12.5, p: null, fb: null, cobre: null, manganes: null, sodio: null, monensina: null, ureia: false, ureiaTeor: 10, consumo: null, consumoPctPV: null, observacao: null });
    expect(limparLeitura('rotulo', 'lixo')).toMatchObject({ legivel: false, categoria: null, pb: null, ureia: false, ureiaTeor: null });
  });

  it('fibra em %, cobre e manganês em mg/kg', () => {
    const r = limparLeitura('rotulo', { legivel: true, categoria: 'sal_mineral', fb: 3, cobre: 1250, manganes: 99999, umidade: 2 });
    expect(r).toMatchObject({ fb: 3, cobre: 1250, manganes: null });
    expect(limparLeitura('rotulo', { legivel: true, fb: 120, cobre: -5 })).toMatchObject({ fb: null, cobre: null });
  });

  it('sódio em %, monensina em mg/kg', () => {
    expect(limparLeitura('rotulo', { legivel: true, sodio: 12, monensina: 300 })).toMatchObject({ sodio: 12, monensina: 300 });
    expect(limparLeitura('rotulo', { legivel: true, sodio: 120, monensina: -1 })).toMatchObject({ sodio: null, monensina: null });
  });

  it('produto pronto: tipo, consumo do rótulo e ureia pura', () => {
    const r = limparLeitura('rotulo', { legivel: true, categoria: 'proteinado', nome: 'Proteinado Águas', umidade: 8, pb: 40, ndt: 50, ca: 5, p: 2, nnp_pb: 25, consumo_texto: '1 g por kg de peso vivo', consumo_pct_pv: 0.1, observacao: null });
    expect(r).toMatchObject({ categoria: 'proteinado', consumo: '1 g por kg de peso vivo', consumoPctPV: 0.001, ureiaTeor: 8.9 });
    expect(limparLeitura('rotulo', { legivel: true, categoria: 'foguete', pb: 281, consumo_pct_pv: 50 })).toMatchObject({ categoria: null, ureia: true, ureiaTeor: null, consumoPctPV: null });
  });

  it('balança: peso fora da faixa não vale', () => {
    expect(limparLeitura('balanca', { legivel: true, peso: 352.5, brinco: '101' })).toEqual({ legivel: true, peso: 352.5, brinco: '101' });
    expect(limparLeitura('balanca', { legivel: true, peso: 5000, brinco: null })).toMatchObject({ legivel: false, peso: null });
    // brinco na orelha (Cria)
    expect(limparLeitura('brinco', { legivel: true, brinco: ' 1 2<3 ' })).toEqual({ legivel: true, brinco: '123' });
    expect(limparLeitura('brinco', { legivel: true, brinco: null })).toEqual({ legivel: false, brinco: null });
  });

  it('balança com o lote todo: total, quantidade e média só se baterem', () => {
    const fazenda = '10000000-0000-4000-8000-000000000001';
    expect(validarPedido({ tipo: 'balanca_lote', imagem: img, mime: 'image/jpeg', fazenda }).tipo).toBe('balanca_lote');
    expect(limparLeitura('balanca_lote', { legivel: true, peso_total: 4235, quantidade: 12, peso_medio: 352.9 })).toEqual({ legivel: true, pesoTotal: 4235, quantidade: 12, pesoMedio: 352.9 });
    // média que não bate com total ÷ quantidade é descartada (o app divide)
    expect(limparLeitura('balanca_lote', { legivel: true, peso_total: 4235, quantidade: 12, peso_medio: 500 })).toMatchObject({ pesoTotal: 4235, pesoMedio: null });
    // quantidade quebrada ou absurda não vale; total acima de 200 t também não
    expect(limparLeitura('balanca_lote', { legivel: true, peso_total: 4235, quantidade: 12.5, peso_medio: null })).toMatchObject({ quantidade: null });
    expect(limparLeitura('balanca_lote', { legivel: true, peso_total: 300000, quantidade: null, peso_medio: null })).toMatchObject({ legivel: false, pesoTotal: null });
    expect(limparLeitura('balanca_lote', { legivel: true, peso_total: null, quantidade: null, peso_medio: 351 })).toEqual({ legivel: true, pesoTotal: null, quantidade: null, pesoMedio: 351 });
    expect(limparLeitura('balanca_lote', 'lixo')).toMatchObject({ legivel: false });
  });

  it('ficha de papel: tabela limpa, com limite de linhas e colunas', () => {
    const fazenda = '10000000-0000-4000-8000-000000000001';
    expect(validarPedido({ tipo: 'ficha', imagem: img, mime: 'image/jpeg', fazenda }).tipo).toBe('ficha');
    const r = limparLeitura('ficha', {
      legivel: true, colunas: ['Brinco', ' Peso <b> ', 7], linhas: [['101', '312,5', null], [null, null, null], ['102', 298, 'ok'], 'lixo'],
      data_geral: '10/03/26', lote_geral: 'Pasto 2', observacao: null,
    });
    expect(r).toEqual({ legivel: true, colunas: ['Brinco', 'Peso b', 'Coluna 3'], linhas: [['101', '312,5', null], ['102', '298', 'ok']], dataGeral: '10/03/26', loteGeral: 'Pasto 2', observacao: null });
    const grande = limparLeitura('ficha', { legivel: true, colunas: Array.from({ length: 30 }, (_, i) => `C${i}`), linhas: Array.from({ length: 500 }, () => Array(30).fill('1')) }) as { colunas: string[]; linhas: unknown[][] };
    expect(grande.colunas.length).toBe(15);
    expect(grande.linhas.length).toBe(300);
    expect(grande.linhas[0].length).toBe(15);
    expect(limparLeitura('ficha', { legivel: true, colunas: [], linhas: [] })).toMatchObject({ legivel: false });
    expect(limparLeitura('ficha', 'lixo')).toMatchObject({ legivel: false, colunas: [], linhas: [] });
  });

  it('segredo confere só quando é igual', () => {
    expect(segredoConfere('abc123', 'abc123')).toBe(true);
    expect(segredoConfere('abc123', 'abc124')).toBe(false);
    expect(segredoConfere('', '')).toBe(false);
  });
});

describe('leitura da nota fiscal pela IA (regras do servidor)', () => {
  it('limpa a nota: corta texto, números absurdos e itens demais', () => {
    const itens = Array.from({ length: 40 }, (_, i) => ({ descricao: `BOVINO ${i}`, unidade: 'CB', quantidade: 1, valor_unitario: 2500, valor_total: 2500 }));
    const r = limparLeitura('nota', {
      legivel: true, numero: '4521', serie: '1', data_emissao: '14/11/2026', data_saida: null, fornecedor: 'Fazenda <script>X</script>', documento_fornecedor: '12.345.678/0001-90',
      municipio: 'Campo Grande', uf: 'ms', itens, frete: -10, valor_total_nota: 5e12, volumes: 60, peso_liquido: 14820, peso_bruto: null, informacoes: 'GTA 123456',
    }) as { itens: unknown[]; fornecedor: string; frete: number | null; valorNota: number | null; uf: string; legivel: boolean };
    expect(r.itens).toHaveLength(30);
    expect(r).toMatchObject({ legivel: true, fornecedor: 'Fazenda scriptX/script', frete: null, valorNota: null, uf: 'MS', pesoLiquido: 14820 });
    expect(limparLeitura('nota', { legivel: true, itens: 'x' })).toMatchObject({ legivel: false, itens: [] });
    expect(validarPedido({ tipo: 'nota', imagem: img, mime: 'image/jpeg', fazenda: '10000000-0000-4000-8000-000000000001' }).tipo).toBe('nota');
  });

  it('nota de venda: também lê quem comprou (limpo como o resto)', () => {
    const itens = [{ descricao: 'BOI GORDO', unidade: '@', quantidade: 412.35, valor_unitario: 310, valor_total: 127828.5 }];
    const r = limparLeitura('nota', { legivel: true, itens, fornecedor: 'Luiz', comprador: ' Frigorífico <b>Boi Bom</b> Ltda ', documento_comprador: '33.444.555/0001-77'.padEnd(40, '9') });
    expect(r).toMatchObject({ comprador: 'Frigorífico bBoi Bom/b Ltda', documentoComprador: '33.444.555/0001-7799' });
    expect(limparLeitura('nota', { legivel: true, itens, comprador: '', documento_comprador: 7 })).toMatchObject({ comprador: null, documentoComprador: null });
    const e = ESQUEMA.nota as { required: string[]; properties: Record<string, { type: string }> };
    expect(e.required).toEqual(expect.arrayContaining(['comprador', 'documento_comprador']));
    expect(e.properties.comprador.type).toBe('string');
  });
});

describe('esquema enviado à IA', () => {
  // A API aceita no máximo 16 campos com tipo em lista (ex.: ['string', 'null']) por pedido; passou disso, recusa tudo.
  it('não tem tipo em lista nem null (rótulo e nota eram recusados)', () => {
    for (const [tipo, e] of Object.entries(ESQUEMA)) {
      const json = JSON.stringify(e);
      expect(json, tipo).not.toMatch(/"type":\[/);
      expect(json, tipo).not.toMatch(/null/);
    }
  });
  it('número -1, texto "" e categoria "outro" viram vazio', () => {
    const r = limparLeitura('rotulo', { legivel: true, categoria: 'outro', nome: '', pb: 28, ndt: 56, ca: -1, umidade: -1, consumo_texto: '', consumo_pct_pv: -1, monensina: 100 }) as unknown as Record<string, unknown>;
    expect(r).toMatchObject({ categoria: null, nome: null, pb: 28, ca: null, ms: null, consumo: null, consumoPctPV: null, monensina: 100 });
    const n = limparLeitura('nota', { legivel: true, itens: [{ descricao: 'Boi', unidade: '', quantidade: 10, valor_unitario: -1, valor_total: 5000 }], frete: -1 }) as unknown as Record<string, unknown>;
    expect(n).toMatchObject({ frete: null, itens: [{ descricao: 'Boi', unidade: null, valorUnit: null, valorTotal: 5000 }] });
  });
});
