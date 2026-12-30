// Gasto geral, custo fixo e funcionário de uma fazenda só: o servidor guarda a fazenda e confere que ela é da mesma conta.
import { describe, it, expect, beforeAll } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';

const uuid = (n: number) => `61000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Res = { tabela: string; gid: string; ok: boolean; erro?: string }[];
type Linha = { tabela: string; gid: string; dados: Record<string, unknown> | null };

describe('gastos por fazenda no servidor', () => {
  let s: Servidor;
  let ana: string, bia: string, fa: string, fb: string;
  const enviar = (u: string, f: string, ops: unknown[]) => s.rpc<Res>(u, 'enviar_alteracoes', { f, ops });
  const propriedade = (n: number) => ({ tabela: 'propriedades', gid: uuid(n), op: 'put', dados: { nome: 'F' + n, criadoEm: 0 } });
  const gastos = (n: number, propriedadeId: string | null) => [
    { tabela: 'lancamentos', gid: uuid(n), op: 'put', dados: { data: '2026-12-01', tipo: 'despesa', categoria: 'outros', valor: 100, loteId: null, propriedadeId, origem: 'manual', criadoEm: 0 } },
    { tabela: 'custosFixos', gid: uuid(n + 1), op: 'put', dados: { nome: 'Arrendamento', valorMensal: 500, desde: '2026-01-01', propriedadeId, criadoEm: 0 } },
    { tabela: 'funcionarios', gid: uuid(n + 2), op: 'put', dados: { nome: 'Zé', funcao: 'Vaqueiro', salario: 2000, admissao: '2026-01-01', propriedadeId, criadoEm: 0 } },
  ];

  beforeAll(async () => {
    s = await subirServidor();
    [ana, bia] = await Promise.all(['ana', 'bia'].map((n) => s.novoUsuario(n + '@g')));
    fa = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Conta A', meu_nome: 'Ana' });
    fb = await s.rpc<string>(bia, 'criar_fazenda', { p_nome: 'Conta B', meu_nome: 'Bia' });
    expect((await enviar(ana, fa, [propriedade(1)]))[0].ok).toBe(true);
    expect((await enviar(bia, fb, [propriedade(2)]))[0].ok).toBe(true);
  }, 30000);

  it('guarda a fazenda do gasto e devolve ao baixar', async () => {
    expect((await enviar(ana, fa, gastos(10, uuid(1)))).map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok', 'ok']);
    const linhas = await s.rpc<Linha[]>(ana, 'baixar_alteracoes', { f: fa, desde: 0 });
    for (const n of [10, 11, 12]) expect(linhas.find((l) => l.gid === uuid(n))!.dados!.propriedadeId).toBe(uuid(1));
  });
  it('aceita sem fazenda (de todas)', async () => {
    expect((await enviar(ana, fa, gastos(20, null))).map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok', 'ok']);
  });
  it('recusa a fazenda de outra conta', async () => {
    expect((await enviar(ana, fa, gastos(30, uuid(2)))).map((x) => x.ok)).toEqual([false, false, false]);
  });
});
