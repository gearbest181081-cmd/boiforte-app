// Permissões do banco da nuvem: com os privilégios que o Supabase de verdade dá sozinho a tudo o que é criado
// no esquema public, confere que as migrações fecham tudo e só abrem o que o app usa. Pega a migração nova
// que esquecer a RLS, o "revoke" ou o search_path de uma função com poder de dono (security definer).
import { beforeAll, describe, expect, it } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';
import { VAQUEIRO_GRAVA, VAQUEIRO_LE } from './esquema';

let s: Servidor;
beforeAll(async () => { s = await subirServidor({ privilegiosPadraoSupabase: true }); }, 60_000);

const q = async <T,>(sql: string) => (await s.pg.query<T>(sql)).rows;

describe('permissões do banco (como no Supabase de verdade)', () => {
  it('toda tabela do esquema public tem RLS ligada', async () => {
    const sem = await q<{ relname: string }>(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity`);
    expect(sem.map((x) => x.relname)).toEqual([]);
  });

  it('quem não entrou (anon) não mexe em tabela nenhuma nem chama função nenhuma', async () => {
    const tabelas = await q<{ table_name: string }>(`select distinct table_name from information_schema.role_table_grants
      where table_schema = 'public' and grantee = 'anon'`);
    expect(tabelas).toEqual([]);
    const funcoes = await q<{ proname: string }>(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`);
    expect(funcoes.map((f) => f.proname)).toEqual([]);
  });

  it('quem entrou (authenticated) só LÊ as 5 tabelas abertas (com RLS); gravar é só pelas funções', async () => {
    const g = await q<{ table_name: string; privilege_type: string }>(`select table_name, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and grantee = 'authenticated' order by 1, 2`);
    expect(g).toEqual(['auditoria', 'convites', 'cotacoes', 'fazendas', 'membros'].map((t) => ({ table_name: t, privilege_type: 'SELECT' })));
  });

  it('as funções que gravam com poder de dono (security definer) têm search_path fixo', async () => {
    const sem = await q<{ proname: string }>(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    expect(sem.map((f) => f.proname)).toEqual([]);
  });

  it('as funções só do servidor (gravar NDVI, cotações, planos, WhatsApp, assinatura, pedidos LGPD, administrador, cobrança pela Asaas) não abrem para quem entrou', async () => {
    const soServidor = ['definir_cota_foto', 'definir_plano', 'gravar_cotacoes', 'gravar_ndvi', 'piquetes_para_ndvi', 'whatsapp_da_vez', 'whatsapp_guardar_codigo', 'whatsapp_marcar', 'whatsapp_registros',
      'definir_assinatura', 'responder_solicitacao', 'avisos_para_enviar', 'marcar_aviso_enviado', 'apagar_registros_vencidos', 'bf_conta_apagada',
      'definir_administrador',
      // cobrança pela Asaas: só a função "pagamento" (chave de serviço) chama
      ...['assinatura_asaas', 'avisos', 'cancelada_na_asaas', 'cancelado', 'cartao', 'cliente', 'cobranca', 'configurado', 'conta', 'desistencia',
        'diferenca', 'evento_feito', 'evento_novo', 'fim_contrato', 'limite', 'mudou_valor', 'parar_no_fim', 'pix', 'tarefas', 'tentativa_cartao',
        'valor_enviado'].map((n) => `pagamento_${n}`)];
    const abertas = await q<{ proname: string }>(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = any (array['${soServidor.join("','")}']) and has_function_privilege('authenticated', p.oid, 'execute')`);
    expect(abertas).toEqual([]);
    const existem = await q<{ n: number }>(`select count(distinct p.proname)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = any (array['${soServidor.join("','")}'])`);
    expect(existem[0].n).toBe(soServidor.length);
  });

  it('o que o vaqueiro lê e grava no app (esquema.ts) é igual à regra do servidor', async () => {
    const [{ le, grava }] = await q<{ le: string[]; grava: string[] }>('select public.bf_vaqueiro_le() le, public.bf_vaqueiro_grava() grava');
    expect([...le].sort()).toEqual([...VAQUEIRO_LE].sort());
    expect([...grava].sort()).toEqual([...VAQUEIRO_GRAVA].sort());
  });
});
