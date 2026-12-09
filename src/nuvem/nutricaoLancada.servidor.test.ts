// Categoria "Nutrição" nos lançamentos (gastos de um lote antigo): o servidor aceita, guarda e não deixa o vaqueiro ver.
import { describe, it, expect, beforeAll } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';

const uuid = (n: number) => `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Res = { tabela: string; gid: string; ok: boolean; erro?: string; dados?: Record<string, unknown> }[];
type Linha = { tabela: string; gid: string; dados: Record<string, unknown> | null; excluido: boolean };

describe('nutrição lançada no servidor', () => {
  let s: Servidor;
  let ana: string, vito: string;
  let fa: string;
  const enviar = (u: string, f: string, ops: unknown[]) => s.rpc<Res>(u, 'enviar_alteracoes', { f, ops });
  const baixar = (u: string, f: string) => s.rpc<Linha[]>(u, 'baixar_alteracoes', { f, desde: 0 });
  const lanc = (n: number, extra: Record<string, unknown>) => ({
    tabela: 'lancamentos', gid: uuid(n), op: 'put',
    dados: { data: '2025-03-10', tipo: 'despesa', categoria: 'nutricao', valor: 12000, descricao: 'Ração da RIP', loteId: uuid(2), origem: 'manual', criadoEm: 0, ...extra },
  });

  beforeAll(async () => {
    s = await subirServidor();
    [ana, vito] = await Promise.all(['ana', 'vito'].map((n) => s.novoUsuario(n + '@n')));
    fa = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Boa Vista', meu_nome: 'Ana' });
    await s.rpc(vito, 'aceitar_convite', { p_codigo: await s.rpc<string>(ana, 'criar_convite', { f: fa, p_papel: 'vaqueiro' }), meu_nome: 'Vito' });
    const r = await enviar(ana, fa, [
      { tabela: 'propriedades', gid: uuid(1), op: 'put', dados: { nome: 'Fazenda', criadoEm: 0 } },
      { tabela: 'lotes', gid: uuid(2), op: 'put', dados: { propriedadeId: uuid(1), nome: 'Recria 2025', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 50, dataEntrada: '2025-01-05', encerrado: true, dataSaida: '2025-10-01', criadoEm: 0 } },
    ]);
    expect(r.map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok']);
  }, 30000);

  it('aceita a categoria Nutrição, com data antiga, no lote encerrado e na fazenda toda', async () => {
    const r = await enviar(ana, fa, [lanc(10, {}), lanc(11, { loteId: null, data: '2025-04-01', valor: 800 })]);
    expect(r.map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok']);
    const l = (await baixar(ana, fa)).find((x) => x.gid === uuid(10))!;
    expect(l.dados!.categoria).toBe('nutricao');
    expect(Number(l.dados!.valor)).toBe(12000);
  });

  it('continua recusando categoria que não existe', async () => {
    const r = await enviar(ana, fa, [lanc(12, { categoria: 'racao' })]);
    expect(r[0].ok).toBe(false);
  });

  it('o vaqueiro não recebe o lançamento', async () => {
    expect((await baixar(vito, fa)).some((x) => x.gid === uuid(10))).toBe(false);
  });
});
