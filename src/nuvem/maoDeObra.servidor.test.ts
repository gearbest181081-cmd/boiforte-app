// Mão de obra para bater a ração no servidor: entra no custo da batida (refeito lá) e o vaqueiro não vê o valor.
import { describe, it, expect, beforeAll } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';

const uuid = (n: number) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Res = { tabela: string; gid: string; ok: boolean; erro?: string; dados?: Record<string, unknown> }[];
type Linha = { tabela: string; gid: string; dados: Record<string, unknown> | null; excluido: boolean };

describe('mão de obra da batida no servidor', () => {
  let s: Servidor;
  let ana: string, vito: string;
  let fa: string;
  const enviar = (u: string, f: string, ops: unknown[]) => s.rpc<Res>(u, 'enviar_alteracoes', { f, ops });
  const baixar = (u: string, f: string) => s.rpc<Linha[]>(u, 'baixar_alteracoes', { f, desde: 0 });
  const batida = (n: number, extra: Record<string, unknown>) => ({
    tabela: 'batidas', gid: uuid(n), op: 'put',
    dados: { formulaId: uuid(2), data: '2026-12-01', kg: 1000, custoTotal: 1, itens: [{ ingredienteId: uuid(1), kg: 1000, custo: 1200 }], criadoEm: 0, ...extra },
  });

  beforeAll(async () => {
    s = await subirServidor();
    [ana, vito] = await Promise.all(['ana', 'vito'].map((n) => s.novoUsuario(n + '@m')));
    fa = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Boa Vista', meu_nome: 'Ana' });
    await s.rpc(vito, 'aceitar_convite', { p_codigo: await s.rpc<string>(ana, 'criar_convite', { f: fa, p_papel: 'vaqueiro' }), meu_nome: 'Vito' });
    const r = await enviar(ana, fa, [
      { tabela: 'ingredientes', gid: uuid(1), op: 'put', dados: { nome: 'Milho', ms: 88, pb: 9, ndt: 85, ca: 0.03, p: 0.27, preco: 1.2, criadoEm: 0 } },
      { tabela: 'formulas', gid: uuid(2), op: 'put', dados: { nome: 'Só milho', tipo: 'outro', unidade: 'kg', modo: 'batida', consumoPctPV: 0.01, itens: [{ ingredienteId: uuid(1), qtd: 100 }], criadoEm: 0 } },
    ]);
    expect(r.map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok']);
  }, 30000);

  it('custo da batida = insumos + mão de obra, refeito no servidor', async () => {
    const r = await enviar(ana, fa, [batida(10, { maoDeObra: 150 }), batida(11, {})]);
    expect(r.map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok']);
    const l = await baixar(ana, fa);
    expect(Number(l.find((x) => x.gid === uuid(10))!.dados!.custoTotal)).toBe(1350);
    expect(Number(l.find((x) => x.gid === uuid(11))!.dados!.custoTotal)).toBe(1200);
  });

  it('recusa mão de obra negativa ou absurda', async () => {
    const r = await enviar(ana, fa, [batida(12, { maoDeObra: -1 }), batida(13, { maoDeObra: 1e12 }), batida(14, { maoDeObra: 'muito' })]);
    expect(r.map((x) => x.ok)).toEqual([false, false, false]);
  });

  it('o vaqueiro não recebe o valor da mão de obra', async () => {
    const b = (await baixar(vito, fa)).find((x) => x.gid === uuid(10))!;
    expect(b.dados!.maoDeObra).toBeUndefined();
    expect(Number(b.dados!.custoTotal)).toBe(0);
  });
});
