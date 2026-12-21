-- Painel do administrador (pedido do Luiz, 2026-12-20): ver todas as contas do app com o plano de cada uma
-- e mudar a assinatura pelo próprio app, sem precisar do SQL Editor.
--
-- Quem é administrador fica na tabela "administradores", que só o servidor muda (SQL Editor ou chave de serviço):
--   select public.definir_administrador('seu-email@exemplo.com');          -- liga
--   select public.definir_administrador('seu-email@exemplo.com', false);   -- desliga
-- A conta precisa ter entrado no app pelo menos uma vez (com o e-mail confirmado).
--
-- Regras (todas no banco; o app só mostra):
--   * Toda função do painel confere, pela sessão, se quem chama é administrador. O app nunca decide isso:
--     ele só pergunta (sou_administrador) para saber se mostra o botão no Menu.
--   * O painel mostra só o necessário para cobrar e atender (LGPD, art. 6º, III): e-mail, nome, datas, assinatura,
--     termos aceitos e, de cada fazenda, nome, papel, plano, tamanho da equipe e fotos do mês. Nada do rebanho,
--     do dinheiro da fazenda, nem IP.
--   * Cada vez que o painel lista as contas ou muda uma assinatura fica registrado em "registro_admin"
--     (quem, quando, o quê e como estava antes), como manda a LGPD (art. 37).
--   * Mudar a assinatura pelo painel faz o mesmo que definir_assinatura (histórico na conta do cliente) e,
--     se marcado, leva o plano para as fazendas em que a conta é dona (definir_plano), para o plano da assinatura
--     e o da fazenda não ficarem diferentes. Diminuir o plano não apaga ninguém: quem passar do limite fica pausado.
--
-- Rode DEPOIS de 20261214120000_lgpd_termos_assinatura.sql (16-lgpd-termos-assinatura.sql). Pode rodar mais de uma vez.
-- ATENÇÃO: migração que fizer "revoke execute on all functions in schema public" depois desta precisa repetir os grants do fim.

-- ---------------------------------------------------------------- tabelas
create table if not exists public.administradores (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  desde timestamptz not null default now()
);
alter table public.administradores enable row level security;
revoke all on public.administradores from anon, authenticated;

create table if not exists public.registro_admin (
  id bigserial primary key,
  admin_id uuid not null,                 -- sem chave estrangeira: o registro fica se a conta do administrador for apagada
  em timestamptz not null default now(),
  acao text not null check (acao in ('ver_contas', 'mudar_assinatura')),
  alvo uuid,                              -- conta mexida (mudar_assinatura)
  antes jsonb,
  depois jsonb
);
create index if not exists registro_admin_em on public.registro_admin (em desc);
create index if not exists registro_admin_alvo on public.registro_admin (alvo, em desc) where alvo is not null;
alter table public.registro_admin enable row level security;
revoke all on public.registro_admin from anon, authenticated;
revoke all on sequence public.registro_admin_id_seq from anon, authenticated;

-- ---------------------------------------------------------------- apoio (bf_privado)
-- Administrador logado agora (nulo = não é). Pela sessão, com o e-mail confirmado (bf_uid), como todo o resto.
create or replace function bf_privado.admin_logado() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select a.usuario_id from public.administradores a where a.usuario_id = public.bf_uid()
$$;

create or replace function bf_privado.exigir_admin() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a uuid;
begin
  perform public.bf_exigir_login();
  a := bf_privado.admin_logado();
  if a is null then perform public.bf_erro('Este painel é só do administrador do BoiForteApp.'); end if;
  return a;
end $$;

-- ---------------------------------------------------------------- funções do app
-- O app pergunta para saber se mostra o Painel do administrador no Menu. Só responde sobre a própria conta.
create or replace function public.sou_administrador() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select bf_privado.admin_logado() is not null
$$;

-- Todas as contas, das mais novas para as mais antigas (até 5.000), com a assinatura e as fazendas de cada uma.
-- coberta_por: fazenda em que a conta é da equipe (não dona) e cujo dono tem assinatura valendo (igual a minha_assinatura).
create or replace function public.admin_contas() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare adm uuid := bf_privado.exigir_admin(); r jsonb;
begin
  perform public.bf_limite('admin_contas', 120, 3600);
  insert into public.registro_admin (admin_id, acao) values (adm, 'ver_contas');
  select jsonb_build_object('agora', now(), 'contas', coalesce(jsonb_agg(t.c order by t.criada_em desc, t.id), '[]'::jsonb))
    into r
  from (
    select u.id, u.created_at criada_em, jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'nome', coalesce(nm.nome, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), '')),
      'criada_em', u.created_at,
      'ultima_entrada', greatest(u.last_sign_in_at, ac.ultimo),
      'email_confirmado', u.email_confirmed_at is not null,
      'entrada_por', coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb),
      'admin', exists (select 1 from public.administradores x where x.usuario_id = u.id),
      'termos', ace.versao,
      'termos_em', ace.aceito_em,
      'assinatura', case when s.usuario_id is null then null
        else (to_jsonb(s) - 'usuario_id') || jsonb_build_object('vale', bf_privado.assinatura_vale(s), 'vai_cobrar', bf_privado.vai_cobrar(s)) end,
      'coberta_por', (select fz.nome from public.membros m join public.fazendas fz on fz.id = m.fazenda_id
         where m.usuario_id = u.id and m.papel <> 'dono' and not m.bloqueado
           and exists (select 1 from public.membros d join public.assinaturas sd on sd.usuario_id = d.usuario_id
                        where d.fazenda_id = m.fazenda_id and d.papel = 'dono' and bf_privado.assinatura_vale(sd))
         order by m.entrou_em limit 1),
      'fazendas', coalesce(fzs.lista, '[]'::jsonb),
      'pedidos_abertos', coalesce(pd.n, 0)
    ) c
    from auth.users u
    left join public.assinaturas s on s.usuario_id = u.id
    left join lateral (select nullif(btrim(m.nome), '') nome from public.membros m
                        where m.usuario_id = u.id and btrim(m.nome) <> '' order by m.entrou_em desc limit 1) nm on true
    left join lateral (select max(x.em) ultimo from public.acessos x where x.usuario_id = u.id) ac on true
    left join lateral (select a.versao, a.aceito_em from public.aceites a where a.usuario_id = u.id
                        order by a.aceito_em desc, a.id desc limit 1) ace on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
          'id', f.id, 'nome', f.nome, 'papel', m.papel, 'pausado', m.bloqueado,
          'plano', f.plano, 'usuarios_extras', f.usuarios_extras,
          'limite', public.bf_limite_usuarios(f.plano, f.usuarios_extras),
          'pessoas', (select count(*) from public.membros m2 where m2.fazenda_id = f.id),
          'dono', (select ud.email from public.membros d join auth.users ud on ud.id = d.usuario_id
                    where d.fazenda_id = f.id and d.papel = 'dono' order by d.entrou_em limit 1),
          'fotos_mes', public.bf_fotos_no_mes(f.id),
          'cota_foto', case when f.plano = 'pro' then f.cota_foto_mes else 0 end,
          'registros', f.total_registros
        ) order by (m.papel = 'dono') desc, f.nome) lista
      from public.membros m join public.fazendas f on f.id = m.fazenda_id
      where m.usuario_id = u.id
    ) fzs on true
    left join lateral (select count(*)::integer n from public.solicitacoes p
                        where p.usuario_id = u.id and p.situacao in ('aberta', 'em_andamento')) pd on true
    order by u.created_at desc, u.id
    limit 5000
  ) t;
  return r;
end $$;

-- Muda a assinatura de uma conta pelo painel. Faz o mesmo que definir_assinatura (que guarda o histórico na conta
-- do cliente), com as datas que o servidor sabe melhor que o celular:
--   * primeira cobrança (começo dos 7 dias para desistir): agora, quando a conta passa a pagar; editar quem já paga não mexe;
--   * começo do contrato: mantido quando continua o mesmo contrato (mesmo prazo, ainda valendo); senão, agora.
-- p_aplicar_fazendas: leva o plano para as fazendas em que a conta é dona. Pagando ou cortesia = o plano escolhido
-- com as pessoas a mais; teste e encerrada = Básico sem pessoas a mais (o teste grátis não tem IA).
create or replace function public.admin_mudar_assinatura(p_usuario uuid, p_situacao text, p_plano text default null,
  p_extras integer default 0, p_valor numeric default null, p_pago_ate timestamptz default null, p_renovacao boolean default false,
  p_teste_ate timestamptz default null, p_meses_contrato integer default 0, p_valor_sem_contrato numeric default null,
  p_aplicar_fazendas boolean default true) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  adm uuid := bf_privado.exigir_admin();
  a public.assinaturas;
  n integer := coalesce(p_meses_contrato, 0);
  extras integer := coalesce(p_extras, 0);
  primeira timestamptz;
  inicio timestamptz;
  antes jsonb; depois jsonb;
  f record; plano_fz text; extras_fz integer; mudadas integer := 0;
begin
  perform public.bf_limite('admin_mudar', 60, 3600);
  if p_situacao is null or p_situacao not in ('teste', 'ativa', 'cortesia', 'encerrada') then perform public.bf_erro('Situação desconhecida.'); end if;
  if p_plano is not null and p_plano not in ('basico', 'pro') then perform public.bf_erro('Plano desconhecido.'); end if;
  if p_situacao in ('ativa', 'cortesia') and p_plano is null then perform public.bf_erro('Escolha o plano: Básico ou Pro.'); end if;
  if extras not between 0 and 48 then perform public.bf_erro('Pessoas a mais: de 0 a 48.'); end if;
  if n not in (0, 12, 24) then perform public.bf_erro('Contrato só de 12 ou 24 meses (0 = mês a mês).'); end if;
  if p_valor is not null and (p_valor < 0 or p_valor >= 100000) then perform public.bf_erro('Valor por mês inválido.'); end if;
  if p_situacao = 'ativa' then
    if p_valor is null then perform public.bf_erro('Diga o valor por mês.'); end if;
    if p_pago_ate is null then perform public.bf_erro('Diga até quando está pago.'); end if;
    if p_pago_ate < now() - interval '1 day' or p_pago_ate > now() + interval '25 months' then
      perform public.bf_erro('Data de "pago até" fora do normal (de hoje até 2 anos).');
    end if;
    if n > 0 and (p_valor_sem_contrato is null or p_valor_sem_contrato < p_valor or p_valor_sem_contrato >= 100000) then
      perform public.bf_erro('No contrato, diga o preço mês a mês (sem contrato) do mesmo plano: é a base do custo para sair antes.');
    end if;
  elsif n > 0 then
    perform public.bf_erro('Contrato só em assinatura paga (ativa).');
  end if;
  if p_situacao = 'teste' and p_teste_ate is not null and (p_teste_ate < now() - interval '1 day' or p_teste_ate > now() + interval '120 days') then
    perform public.bf_erro('Fim do teste fora do normal (de hoje até 120 dias).');
  end if;

  select * into a from public.assinaturas where usuario_id = p_usuario;
  antes := case when a.usuario_id is null then null else to_jsonb(a) - 'usuario_id' end;
  if p_situacao = 'ativa' and a.situacao is distinct from 'ativa' then primeira := now(); end if;
  if n > 0 then
    inicio := case when a.situacao = 'ativa' and a.meses_contrato = n and a.contrato_ate > now() then a.contrato_inicio else now() end;
  end if;

  perform public.definir_assinatura(p_usuario, p_situacao, p_plano, extras,
    case when p_situacao = 'ativa' then p_valor end,
    case when p_situacao = 'ativa' then p_pago_ate end,
    p_situacao = 'ativa' and coalesce(p_renovacao, false),
    primeira,
    case when p_situacao = 'teste' then p_teste_ate end,
    n, case when n > 0 then p_valor_sem_contrato end, inicio);

  if coalesce(p_aplicar_fazendas, true) then
    plano_fz := case when p_situacao in ('ativa', 'cortesia') then p_plano else 'basico' end;
    extras_fz := case when p_situacao in ('ativa', 'cortesia') then extras else 0 end;
    for f in select m.fazenda_id from public.membros m where m.usuario_id = p_usuario and m.papel = 'dono' order by m.fazenda_id loop
      perform public.definir_plano(f.fazenda_id, plano_fz, extras_fz);
      mudadas := mudadas + 1;
    end loop;
  end if;

  select to_jsonb(x) - 'usuario_id' into depois from public.assinaturas x where x.usuario_id = p_usuario;
  insert into public.registro_admin (admin_id, acao, alvo, antes, depois)
  values (adm, 'mudar_assinatura', p_usuario, antes, depois || jsonb_build_object('fazendas_mudadas', mudadas));
  return jsonb_build_object('assinatura', depois, 'fazendas_mudadas', mudadas);
end $$;

-- ---------------------------------------------------------------- função só do servidor (SQL Editor / chave de serviço)
create or replace function public.definir_administrador(p_email text, p_ligar boolean default true) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid;
begin
  select x.id into u from auth.users x where lower(x.email) = lower(btrim(coalesce(p_email, ''))) order by x.created_at limit 1;
  if u is null then perform public.bf_erro('Conta não encontrada. Entre no app uma vez com este e-mail e rode de novo.'); end if;
  if coalesce(p_ligar, true) then
    insert into public.administradores (usuario_id) values (u) on conflict (usuario_id) do nothing;
    return 'Administrador ligado: ' || btrim(p_email);
  end if;
  delete from public.administradores where usuario_id = u;
  return 'Administrador desligado: ' || btrim(p_email);
end $$;

-- ---------------------------------------------------------------- permissões
revoke execute on function bf_privado.admin_logado(), bf_privado.exigir_admin() from public, anon, authenticated;
revoke execute on function public.sou_administrador(), public.admin_contas(),
  public.admin_mudar_assinatura(uuid, text, text, integer, numeric, timestamptz, boolean, timestamptz, integer, numeric, boolean),
  public.definir_administrador(text, boolean)
  from public, anon, authenticated;
grant execute on function public.sou_administrador(), public.admin_contas(),
  public.admin_mudar_assinatura(uuid, text, text, integer, numeric, timestamptz, boolean, timestamptz, integer, numeric, boolean)
  to authenticated;
grant execute on function public.definir_administrador(text, boolean) to service_role;
