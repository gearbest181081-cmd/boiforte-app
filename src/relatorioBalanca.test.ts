import { describe, expect, it } from 'vitest';
import { lerRelatorioBalanca, lerRelatorioLinhas } from './relatorioBalanca';

const HOJE = '2026-12-16';
const bytes = (t: string) => new TextEncoder().encode(t);

describe('relatório da balança', () => {
  it('CSV com cabeçalho (brinco, EID, peso, data)', async () => {
    const csv = 'Relatório de pesagem - Lote 5\nData;VID;EID;Peso (kg);Hora\n15/12/2026;12;982000123456789;352,5;08:10\n15/12/2026;13;982000123456790;318;08:11\nTotal;;;670,5;\n';
    const r = await lerRelatorioBalanca(bytes(csv), 'pesagem.csv', HOJE);
    expect(r.pesos).toEqual([{ brinco: '12', peso: 352.5 }, { brinco: '13', peso: 318 }]);
    expect(r.data).toBe('2026-12-15');
  });

  it('usa a coluna do peso e não a do peso anterior nem GMD', () => {
    const r = lerRelatorioLinhas([['Brinco', 'Peso anterior', 'Peso', 'GMD'], ['A1', 300, 330, 1], ['A2', 290, 321.4, 1.05]], HOJE);
    expect(r.pesos).toEqual([{ brinco: 'A1', peso: 330 }, { brinco: 'A2', peso: 321.4 }]);
  });

  it('título "Relatório de peso" em cima não vira cabeçalho (o brinco entrava como peso)', () => {
    const r = lerRelatorioLinhas([['Relatório de peso'], ['Fazenda Boa Vista', 'Lista de peso dos animais'], ['Brinco', 'Peso', 'Data'], [101, 352, null], [102, 318, null], [103, 401.5, null]], HOJE);
    expect(r.pesos).toEqual([{ brinco: '101', peso: 352 }, { brinco: '102', peso: 318 }, { brinco: '103', peso: 401.5 }]);
  });

  it('coluna com a unidade "kg" e sem cabeçalho: não perde o primeiro animal', () => {
    const r = lerRelatorioLinhas([['101', '352,5', 'kg'], ['102', '318,0', 'kg']], HOJE);
    expect(r.pesos).toEqual([{ brinco: '101', peso: 352.5 }, { brinco: '102', peso: 318 }]);
  });

  it('peso com três casas e ponto ("352.500") é 352,5 kg', () => {
    expect(lerRelatorioLinhas([['Brinco', 'Peso'], ['1', '352.500'], ['2', '98.250']], HOJE).pesos).toEqual([{ brinco: '1', peso: 352.5 }, { brinco: '2', peso: 98.3 }]);
    expect(lerRelatorioLinhas([['A1', '352.500'], ['A2', '401.000']], HOJE).pesos).toEqual([{ brinco: 'A1', peso: 352.5 }, { brinco: 'A2', peso: 401 }]);
  });

  it('só o EID, sem brinco visual', () => {
    const r = lerRelatorioLinhas([['EID', 'Weight'], ['982000123456789', '410.5']], HOJE);
    expect(r.pesos).toEqual([{ brinco: '982000123456789', peso: 410.5 }]);
  });

  it('TXT de largura fixa, sem cabeçalho, com vírgula decimal', async () => {
    const txt = '001   352,5 kg   15/12/2026 08:10\n002   318,0 kg   15/12/2026 08:11\n003   401,2 kg   15/12/2026 08:12\n';
    const r = await lerRelatorioBalanca(bytes(txt), 'BAL0001.TXT', HOJE);
    expect(r.pesos).toEqual([{ brinco: '001', peso: 352.5 }, { brinco: '002', peso: 318 }, { brinco: '003', peso: 401.2 }]);
    expect(r.data).toBe('2026-12-15');
  });

  it('só pesos, um por linha', async () => {
    const r = await lerRelatorioBalanca(bytes('352\n318\n401\n'), 'pesos.txt', HOJE);
    expect(r.pesos.map((p) => p.peso)).toEqual([352, 318, 401]);
    expect(r.pesos.every((p) => p.brinco === null)).toBe(true);
  });

  it('peso fora de 20 a 1.500 kg fica de fora e é contado', () => {
    const r = lerRelatorioLinhas([['Brinco', 'Peso'], ['1', 352], ['2', 4], ['3', 3500]], HOJE);
    expect(r.pesos).toHaveLength(1);
    expect(r.ignoradas).toBe(2);
  });

  it('arquivo sem pesos dá erro claro', async () => {
    await expect(lerRelatorioBalanca(bytes('nome;sexo\nMimosa;F\n'), 'x.csv', HOJE)).rejects.toThrow('Não achei pesos');
    await expect(lerRelatorioBalanca(bytes(''), 'x.csv', HOJE)).rejects.toThrow('vazio');
    await expect(lerRelatorioBalanca(bytes('abc'), 'foto.jpg', HOJE)).rejects.toThrow('foto');
  });
});
