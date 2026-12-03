// Servidor: fases antigas (Recria, Engorda a pasto) viram RIP e TIP pela migração, sem perder nada,
// e a mão de obra da fórmula (R$ por tonelada) não chega para o vaqueiro.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { subirServidor, type Servidor } from './servidorTeste';

const MIGRACAO = fileURLToPath(new URL('../../supabase/migrations/20261202150000_fases_formula_trato.sql', import.meta.url));
const uuid = (n: number) => `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Res = { tabela: string; gid: string; ok: boolean; erro?: string }[];
type Linha = { tabela: string; gid: string; dados: Record<string, unknown> | null; excluido: boolean };

describe('fases antigas e mão de obra da fórmula no servidor', () => {
  let s: Servidor;
  let ana: string, vito: string;
  let fa: string;
  const enviar = (u: string, ops: unknown[]) => s.rpc<Res>(u, 'enviar_alteracoes', { f: fa, ops });
  const baixar = (u: string) => s.rpc<Linha[]>(u, 'baixar_alteracoes', { f: fa, desde: 0 });
  const lote = (n: number, extra: Record<string, unknown>) => ({
    tabela: 'lotes', gid: uuid(n), op: 'put',
    dados: { propriedadeId: uuid(1), nome: 'Lote ' + n, sexo: 'macho', controle: 'lote', qtdCabecas: 30, dataEntrada: '2026-09-01', criadoEm: 0, ...extra },
  });

  beforeAll(async () => {
    s = await subirServidor();
    [ana, vito] = await Promise.all(['ana', 'vito'].map((n) => s.novoUsuario(n + '@f')));
    fa = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Boa Vista', meu_nome: 'Ana' });
    await s.rpc(vito, 'aceitar_convite', { p_codigo: await s.rpc<string>(ana, 'criar_convite', { f: fa, p_papel: 'vaqueiro' }), meu_nome: 'Vito' });
    const r = await enviar(ana, [{ tabela: 'propriedades', gid: uuid(1), op: 'put', dados: { nome: 'Faz', criadoEm: 0 } }]);
    expect(r[0].ok).toBe(true);
  }, 30000);

  it('celular com o app antigo ainda consegue mandar lote de Recria ou Engorda a pasto', async () => {
    const r = await enviar(ana, [
      lote(10, { fase: 'recria', pesoAlvo: 360, fases: [{ data: '2026-09-10', de: 'cria', para: 'recria', pesoMedio: 210, dieta: 'Creep' }] }),
      lote(11, { fase: 'engorda_pasto', fases: [{ data: '2026-10-01', de: 'recria', para: 'engorda_pasto' }] }),
      lote(12, { fase: 'confinamento' }),
      lote(13, { fase: 'recria' }),
    ]);
    expect(r.map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect((await enviar(ana, [lote(14, { fase: 'xyz' })]))[0].ok).toBe(false); // e o resto continua recusado
    // um deles vai para a lixeira: também tem que ser trocado
    expect((await enviar(ana, [{ tabela: 'lotes', gid: uuid(13), op: 'del' }]))[0].ok).toBe(true);
  });

  it('a migração passa tudo para RIP e TIP, com o histórico, e pode rodar de novo', async () => {
    await s.pg.exec(readFileSync(MIGRACAO, 'utf8'));
    await s.pg.exec(readFileSync(MIGRACAO, 'utf8'));
    const l = await baixar(ana);
    const d = (n: number) => l.find((x) => x.gid === uuid(n))!.dados!;
    expect(d(10).fase).toBe('rip');
    expect(d(10).pesoAlvo).toBe(360);
    expect(d(10).fases).toEqual([{ data: '2026-09-10', de: 'cria', para: 'rip', pesoMedio: 210, dieta: 'Creep' }]);
    expect(d(11).fase).toBe('tip');
    expect(d(11).fases).toEqual([{ data: '2026-10-01', de: 'rip', para: 'tip' }]);
    expect(d(12).fase).toBe('confinamento');
    const apagado = l.find((x) => x.gid === uuid(13))!;
    expect(apagado.excluido).toBe(true);
    expect(apagado.dados!.fase).toBe('rip');
  });

  it('fórmula com mão de obra: o dono recebe o valor, o vaqueiro não; valor absurdo é recusado', async () => {
    const formula = (n: number, mao: unknown) => ({
      tabela: 'formulas', gid: uuid(n), op: 'put',
      dados: { nome: 'RIP ' + n, tipo: 'rip', fase: 'rip', unidade: 'kg', modo: 'batida', consumoPctPV: 0.007, itens: [], maoDeObraTon: mao, criadoEm: 0 },
    });
    const r = await enviar(ana, [formula(20, 150), formula(21, -1), formula(22, 1e9)]);
    expect(r.map((x) => x.ok)).toEqual([true, false, false]);
    expect((await baixar(ana)).find((x) => x.gid === uuid(20))!.dados!.maoDeObraTon).toBe(150);
    expect((await baixar(vito)).find((x) => x.gid === uuid(20))!.dados!.maoDeObraTon).toBeUndefined();
  });
});
