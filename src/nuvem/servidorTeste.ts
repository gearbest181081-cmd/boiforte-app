// Só para testes: sobe o banco do servidor (as mesmas migrações do Supabase) num Postgres em memória (PGlite),
// com uma imitação mínima do que o Supabase fornece (auth.users, auth.uid() e os papéis anon/authenticated).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PASTA = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url));

const IMITACAO_SUPABASE = `
create schema auth;
create table auth.users (id uuid primary key, email text, encrypted_password text, email_confirmed_at timestamptz default now(),
  created_at timestamptz default now(), last_sign_in_at timestamptz, raw_app_meta_data jsonb default '{}'::jsonb,
  raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated;
-- Storage: só o que as regras usam (tabelas buckets e objects). O Supabase dá acesso total
-- às tabelas para anon/authenticated e deixa a RLS decidir; aqui é igual.
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[], owner uuid, owner_id text, created_at timestamptz default now(), updated_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text,
  owner uuid, owner_id text, created_at timestamptz default now(), updated_at timestamptz default now(), last_accessed_at timestamptz default now(),
  metadata jsonb, version text, user_metadata jsonb, unique (bucket_id, name));
alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
`;

export interface Servidor {
  pg: PGlite;
  /**
   * Cria uma conta. Como o app só deixa usar a nuvem depois do aceite dos termos (e o servidor confere isso ao entrar
   * numa fazenda), a conta já nasce com o aceite da versão em vigor; semAceite: true cria sem.
   */
  novoUsuario(email: string, opcoes?: { semAceite?: boolean }): Promise<string>;
  /** Roda como a pessoa logada (papel "authenticated", como faz a API do Supabase). */
  como<T>(uid: string | null, fn: () => Promise<T>): Promise<T>;
  /** Chama uma função RPC como a pessoa. Erros do servidor viram exceção com a mensagem. */
  rpc<T = unknown>(uid: string | null, nome: string, args: Record<string, unknown>): Promise<T>;
}

/**
 * O que o Supabase de verdade dá sozinho a toda tabela e função nova do esquema public (privilégios padrão).
 * As migrações precisam tirar isso; o teste de permissões sobe o banco com eles para conferir.
 */
const PRIVILEGIOS_PADRAO_SUPABASE = `
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

export async function subirServidor(opcoes: { privilegiosPadraoSupabase?: boolean } = {}): Promise<Servidor> {
  const pg = await PGlite.create();
  await pg.exec(IMITACAO_SUPABASE);
  if (opcoes.privilegiosPadraoSupabase) await pg.exec(PRIVILEGIOS_PADRAO_SUPABASE);
  for (const f of readdirSync(PASTA).filter((x: string) => x.endsWith('.sql')).sort()) await pg.exec(readFileSync(join(PASTA, f), 'utf8'));
  let n = 0;
  const como = async <T,>(uid: string | null, fn: () => Promise<T>): Promise<T> => {
    await pg.exec(uid ? `set role authenticated; select set_config('request.jwt.claims', '{"sub":"${uid}"}', false);` : `set role anon; select set_config('request.jwt.claims', '', false);`);
    try { return await fn(); } finally { await pg.exec(`reset role; select set_config('request.jwt.claims', '', false);`); }
  };
  return {
    pg,
    como,
    async novoUsuario(email, opcoes = {}) {
      const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
      await pg.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
      if (!opcoes.semAceite) {
        await pg.query(`insert into public.aceites (usuario_id, email, versao, documentos)
          select $1, $2, versao, documentos from public.versoes_legais order by vigente_desde desc, versao desc limit 1`, [id, email]);
      }
      return id;
    },
    async rpc(uid, nome, args) {
      const chaves = Object.keys(args);
      const sql = `select * from public.${nome}(${chaves.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
      const vals = chaves.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
      const r = await como(uid, () => pg.query<Record<string, unknown>>(sql, vals));
      const cols = r.fields.map((f) => f.name);
      if (cols.length === 1 && cols[0] === nome) return (r.rows.length === 1 ? r.rows[0][nome] : r.rows.map((x) => x[nome])) as never;
      return r.rows as never;
    },
  };
}
