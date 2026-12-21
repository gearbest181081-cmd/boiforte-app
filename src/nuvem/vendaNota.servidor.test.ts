// Venda pela nota fiscal: o rendimento que sai das arrobas da nota tem muitas casas e o Funrural vai em "outros".
// O servidor refaz o valor da venda (não confia no celular): a conta dele tem de dar o mesmo que a do app,
// centavo por centavo, para a venda continuar igual à nota.
import { describe, it, expect, beforeAll } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';
import { calcularVenda } from '../financeiro';
import { rendimentoDasArrobas } from '../vendaNota';

const uuid = (n: number) => `71000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Res = { tabela: string; gid: string; ok: boolean; erro?: string }[];
type Linha = { tabela: string; gid: string; dados: Record<string, unknown> | null; excluido: boolean };

describe('venda pela nota fiscal no servidor', () => {
  let s: Servidor;
  let ana: string, fa: string;
  const enviar = (ops: unknown[]) => s.rpc<Res>(ana, 'enviar_alteracoes', { f: fa, ops });
  const baixar = () => s.rpc<Linha[]>(ana, 'baixar_alteracoes', { f: fa, desde: 0 });

  beforeAll(async () => {
    s = await subirServidor();
    ana = await s.novoUsuario('ana@e');
    fa = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Boa Vista', meu_nome: 'Ana' });
    const r = await enviar([
      { tabela: 'propriedades', gid: uuid(1), op: 'put', dados: { nome: 'Fazenda', criadoEm: 0 } },
      { tabela: 'lotes', gid: uuid(2), op: 'put', dados: { propriedadeId: uuid(1), nome: 'Boi gordo', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 40, dataEntrada: '2026-06-01', criadoEm: 0 } },
    ]);
    expect(r.map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok']);
  }, 30000);

  const casos = [
    // nota do frigorífico: 412,35 @ × R$ 310 = 127.828,50 em 20 cabeças de 596 kg; Funrural/RAT/SENAR 1.917,43
    { gid: uuid(10), cabecas: 20, peso: 596, arrobas: 412.35, preco: 310, outros: 1917.43, bruto: 127828.5, liquido: 125911.07 },
    // a mesma nota, só as 18 cabeças do lote: @ e descontos proporcionais (números quebrados)
    { gid: uuid(11), cabecas: 18, peso: 596, arrobas: 412.35 * 0.9, preco: 310, outros: 1917.43 * 0.9, bruto: 115045.65, liquido: 113319.96 },
  ];
  for (const c of casos) {
    it(`refaz ${c.cabecas} cabeças com o rendimento da nota e chega no mesmo valor do app`, async () => {
      const rendimento = rendimentoDasArrobas(c.arrobas, c.cabecas, c.peso)!;
      const app = calcularVenda({ cabecas: c.cabecas, pesoMedio: c.peso, rendimento, modo: 'arroba', preco: c.preco, comissaoPct: 0, frete: 0, outros: c.outros });
      expect(Math.round(app.bruto * 100) / 100).toBe(c.bruto);
      expect(Math.round(app.liquido * 100) / 100).toBe(c.liquido);
      const r = await enviar([{
        tabela: 'vendas', gid: c.gid, op: 'put',
        dados: {
          loteId: uuid(2), data: '2026-12-09', tipo: 'venda', cabecas: c.cabecas, pesoMedio: c.peso, modo: 'arroba', preco: c.preco, rendimento, comissaoPct: 0, frete: 0,
          outros: c.outros, valorBruto: 1, valorLiquido: 1, comprador: 'FRIGORIFICO BOI BOM LTDA',
          obs: 'Venda pela NF 98765 série 1 de 09/12/2026. Comprador: FRIGORIFICO BOI BOM LTDA (33.444.555/0001-77). Chave: 50261233444555000177550010000987651876543215.', criadoEm: 1765400000000,
        },
      }]);
      expect(r[0].erro ?? 'ok').toBe('ok');
      const v = (await baixar()).find((x) => x.gid === c.gid)!.dados!;
      expect(Number(v.valorBruto)).toBe(c.bruto);
      expect(Number(v.valorLiquido)).toBe(c.liquido);
      expect(String(v.obs)).toContain('Chave: 50261233444555000177550010000987651876543215');
    });
  }
});
