// Dois celulares enviando ao mesmo tempo (20261222120000_fila_de_envio.sql): um envio por vez em cada fazenda, senão o
// número de ordem de uma mudança aparece fora da ordem e um terceiro celular pula essa mudança para sempre.
// O banco de teste (PGlite) só tem uma conexão, então aqui se confere a trava; a corrida em si foi provada num Postgres
// de verdade, com três conexões, antes e depois da migração.
import { beforeAll, describe, expect, it } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';

let s: Servidor;
let ana: string, faz: string;
beforeAll(async () => {
  s = await subirServidor({ privilegiosPadraoSupabase: true });
  ana = await s.novoUsuario('ana@x');
  faz = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Fazenda' });
}, 60_000);

const travas = async () => (await s.pg.query<{ n: number }>(`select count(*)::int n from pg_locks where locktype = 'advisory' and granted`)).rows[0].n;
const op = (gid: string, nome: string) => JSON.stringify([{ tabela: 'propriedades', gid, op: 'put', dados: { nome, criadoEm: 1 } }]);

describe('fila de envio da fazenda', () => {
  it('o envio segura a vez da fazenda até terminar, e solta sozinho', async () => {
    expect(await travas()).toBe(0);
    await s.como(ana, async () => {
      await s.pg.exec('begin');
      const r = await s.pg.query<{ r: { ok: boolean }[] }>('select public.enviar_alteracoes($1, $2::jsonb) r', [faz, op('11111111-1111-4111-8111-111111111111', 'Sede')]);
      expect(r.rows[0].r[0].ok).toBe(true);
      expect(await travas()).toBeGreaterThanOrEqual(1);
      await s.pg.exec('commit');
    });
    expect(await travas()).toBe(0);
  });

  it('toda função que dá número de ordem a um registro entra na fila antes', async () => {
    const f = (await s.pg.query<{ proname: string; prosrc: string }>(`select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype and p.prosrc like '%nextval(''public.registros_versao'')%' order by 1`)).rows;
    expect(f.map((x) => x.proname)).toEqual(['enviar_alteracoes', 'gravar_ndvi']);
    for (const x of f) {
      const fila = x.prosrc.indexOf('perform public.bf_fila_de_envio(');
      expect(fila, x.proname).toBeGreaterThan(0);
      expect(fila, x.proname).toBeLessThan(x.prosrc.indexOf('nextval('));
      expect(fila, `${x.proname}: a fila vem antes de travar qualquer registro`).toBeLessThan((x.prosrc.indexOf('for update') + 1 || Infinity));
    }
  });

  it('a fila não é chamada direto pelo app', async () => {
    await expect(s.rpc(ana, 'bf_fila_de_envio', { p_fazenda: faz })).rejects.toThrow(/permission denied/);
  });

  it('quem não é da fazenda não consegue segurar a fila dela', async () => {
    const beto = await s.novoUsuario('beto@x');
    await expect(s.rpc(beto, 'enviar_alteracoes', { f: faz, ops: [] })).rejects.toThrow('Você não faz parte desta fazenda');
  });

  it('o NDVI do satélite continua gravando', async () => {
    const mod = '22222222-2222-4222-8222-222222222222', pq = '33333333-3333-4333-8333-333333333333';
    const r = await s.rpc<{ ok: boolean }[]>(ana, 'enviar_alteracoes', { f: faz, ops: [
      { tabela: 'modulos', gid: mod, op: 'put', dados: { propriedadeId: '11111111-1111-4111-8111-111111111111', nome: 'M1', criadoEm: 1 } },
      { tabela: 'piquetes', gid: pq, op: 'put', dados: { moduloId: mod, nome: 'P1', criadoEm: 1 } }] });
    expect(r.map((x) => x.ok)).toEqual([true, true]);
    const n = await s.pg.query<{ n: number }>(`select public.gravar_ndvi($1, $2, '[{"data":"2026-12-01","ndvi":0.61}]') n`, [faz, pq]);
    expect(n.rows[0].n).toBe(1);
  });
});
