-- LGPD, termos e assinatura (pedido do Luiz, 2026-12-14).
--
-- O que esta migração faz:
--   1. versoes_legais: cada versão dos textos (Termos de Uso, Termos de Serviço, Privacidade, Reembolso, Cookies e
--      Como apagar a conta), com o resumo sha256 de cada texto, igual ao que o app mostra (src/legal/*.md).
--   2. aceites: quem aceitou qual versão, quando, de qual IP e aparelho. IP e aparelho vêm do cabeçalho que chega
--      ao servidor, não do app. Só se acrescenta: ninguém muda nem apaga pela API. Fica guardado depois que a conta
--      é apagada (prova do contrato) e sai 5 anos depois disso (apagar_registros_vencidos).
--   3. Trava no servidor: ninguém entra numa fazenda da nuvem (criar fazenda, aceitar convite) sem ter aceitado os termos.
--   4. assinaturas: teste grátis de 30 dias, que começa no primeiro aceite (uma vez por e-mail), situação, plano e
--      renovação. avisos_assinatura guarda a prova de que avisamos antes do fim do teste e de cada renovação.
--      As contas que JÁ EXISTEM quando esta migração roda ficam como "cortesia" (sem cobrança e sem prazo);
--      para mudar, use definir_assinatura (veja CONFIGURAR.md, seção "Assinaturas").
--   5. solicitacoes: pedidos do titular (LGPD art. 18) e de desistência/cancelamento, com protocolo e prazo.
--      Desistência (7 dias) e cancelamento param a renovação na hora.
--   6. acessos: registro de acesso (IP, data e hora) que o Marco Civil da Internet (art. 15) manda guardar por 6 meses.
--   7. meus_dados: o que o servidor guarda sobre a pessoa, para ela ver na hora (LGPD art. 19).
--
-- Só o servidor (chave de serviço ou SQL Editor) muda assinatura, responde pedidos e marca aviso por e-mail.
-- As funções de apoio ficam no schema bf_privado (não aparecem na API).
--
-- Rode DEPOIS de 20261211150000_nome_boiforteapp.sql (15-nome-boiforteapp.sql). Pode rodar mais de uma vez sem problema.
-- ATENÇÃO: migração que fizer "revoke execute on all functions in schema public" depois desta precisa repetir os grants do fim.

create schema if not exists bf_privado;

-- ---------------------------------------------------------------- 1. versões dos textos
create table if not exists public.versoes_legais (
  versao text primary key check (versao ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]?$'),
  vigente_desde timestamptz not null default now(),
  documentos jsonb not null -- id do documento -> sha256 do texto (hexadecimal)
);
alter table public.versoes_legais enable row level security;
revoke all on public.versoes_legais from anon, authenticated;

-- ---------------------------------------------------------------- 2. aceites
create table if not exists public.aceites (
  id bigserial primary key,
  usuario_id uuid not null,               -- sem chave estrangeira: o registro fica depois que a conta é apagada
  email text,
  versao text not null references public.versoes_legais (versao),
  documentos jsonb not null,              -- cópia dos resumos da versão aceita
  aceito_em timestamptz not null default now(),
  aceito_no_celular_em timestamptz,       -- hora do toque em "Aceitar", se o celular estava sem internet
  ip text,
  aparelho text,
  canal text not null default 'app' check (canal in ('app', 'site', 'suporte')),
  conta_apagada_em timestamptz
);
create index if not exists aceites_usuario on public.aceites (usuario_id, aceito_em desc);
create index if not exists aceites_email on public.aceites (lower(email));
alter table public.aceites enable row level security;
revoke all on public.aceites from anon, authenticated;
revoke all on sequence public.aceites_id_seq from anon, authenticated;

-- ---------------------------------------------------------------- 4. assinaturas
create table if not exists public.assinaturas (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  situacao text not null default 'teste' check (situacao in ('teste', 'ativa', 'cortesia', 'encerrada')),
  plano text check (plano in ('basico', 'pro')),
  pessoas_extras integer not null default 0 check (pessoas_extras between 0 and 48),
  valor_mensal numeric(10, 2) check (valor_mensal is null or (valor_mensal >= 0 and valor_mensal < 100000)),
  teste_inicio timestamptz not null default now(),
  teste_ate timestamptz not null default now() + interval '30 days',
  primeira_cobranca_em timestamptz,       -- começo do prazo de 7 dias para desistir (CDC art. 49)
  pago_ate timestamptz,                   -- fim do período pago = data da próxima cobrança
  renovacao_automatica boolean not null default false,
  atualizado_em timestamptz not null default now()
);
alter table public.assinaturas enable row level security;
revoke all on public.assinaturas from anon, authenticated;

create table if not exists public.historico_assinatura (
  id bigserial primary key,
  usuario_id uuid not null,
  em timestamptz not null default now(),
  quem text not null check (quem in ('cliente', 'servidor')),
  acao text not null,
  antes jsonb,
  depois jsonb
);
create index if not exists historico_assinatura_usuario on public.historico_assinatura (usuario_id, em desc);
alter table public.historico_assinatura enable row level security;
revoke all on public.historico_assinatura from anon, authenticated;
revoke all on sequence public.historico_assinatura_id_seq from anon, authenticated;

create table if not exists public.avisos_assinatura (
  usuario_id uuid not null,
  tipo text not null check (tipo in ('fim_teste', 'teste_acabou', 'renovacao', 'fim_assinatura')),
  referencia date not null,               -- fim do teste ou data da cobrança a que o aviso se refere
  canal text not null check (canal in ('app', 'email', 'whatsapp')),
  em timestamptz not null default now(),
  primary key (usuario_id, tipo, referencia, canal)
);
alter table public.avisos_assinatura enable row level security;
revoke all on public.avisos_assinatura from anon, authenticated;

-- ---------------------------------------------------------------- 5. pedidos (LGPD e assinatura)
create table if not exists public.solicitacoes (
  protocolo text primary key check (protocolo ~ '^BF-[0-9]{6}-[A-Z2-9]{5}$'),
  usuario_id uuid not null,               -- sem chave estrangeira: o pedido e a resposta ficam como prova
  email text,
  assunto text not null check (assunto in ('lgpd', 'assinatura')),
  tipo text not null,
  descricao text not null default '' check (char_length(descricao) <= 2000),
  dentro_do_prazo boolean,                -- desistência: pedida até 7 dias depois da primeira cobrança?
  criado_em timestamptz not null default now(),
  prazo timestamptz not null,
  situacao text not null default 'aberta' check (situacao in ('aberta', 'em_andamento', 'respondida', 'recusada')),
  resposta text check (char_length(resposta) <= 4000),
  respondido_em timestamptz,
  conta_apagada_em timestamptz
);
create index if not exists solicitacoes_usuario on public.solicitacoes (usuario_id, criado_em desc);
create index if not exists solicitacoes_abertas on public.solicitacoes (prazo) where situacao in ('aberta', 'em_andamento');
alter table public.solicitacoes enable row level security;
revoke all on public.solicitacoes from anon, authenticated;

-- ---------------------------------------------------------------- 6. registros de acesso (Marco Civil, art. 15)
create table if not exists public.acessos (
  id bigserial primary key,
  usuario_id uuid not null,
  em timestamptz not null default now(),
  ip text,
  aparelho text
);
create index if not exists acessos_usuario on public.acessos (usuario_id, em desc);
create index if not exists acessos_em on public.acessos (em);
alter table public.acessos enable row level security;
revoke all on public.acessos from anon, authenticated;
revoke all on sequence public.acessos_id_seq from anon, authenticated;

-- ---------------------------------------------------------------- apoio (bf_privado)
-- Cabeçalho da requisição que chegou à API (o Supabase coloca em request.headers). Vazio fora da API.
create or replace function bf_privado.cabecalho(nome text) returns text
language plpgsql stable set search_path = public, pg_temp as $$
declare h jsonb;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    return null;
  end;
  return h ->> nome;
end $$;

-- IP de quem chamou. O x-forwarded-for pode vir com valores inventados no começo; o último é o que o
-- proxy do Supabase acrescentou. O cf-connecting-ip (Cloudflare) vem na frente quando existe.
create or replace function bf_privado.ip() returns text
language plpgsql stable set search_path = public, pg_temp as $$
declare ip text := nullif(trim(bf_privado.cabecalho('cf-connecting-ip')), ''); xff text;
begin
  if ip is null then
    xff := bf_privado.cabecalho('x-forwarded-for');
    if xff is not null then ip := nullif(trim(regexp_replace(xff, '^.*,', '')), ''); end if;
  end if;
  return left(ip, 64);
end $$;

create or replace function bf_privado.aparelho() returns text
language sql stable set search_path = public, pg_temp as $$
  select left(nullif(trim(bf_privado.cabecalho('user-agent')), ''), 300)
$$;

-- A assinatura está valendo agora? (cortesia, teste no prazo ou período pago)
create or replace function bf_privado.assinatura_vale(a public.assinaturas) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select case a.situacao
    when 'cortesia' then true
    when 'teste' then now() < a.teste_ate
    when 'ativa' then a.pago_ate is null or now() < a.pago_ate
    else false end
$$;

create or replace function bf_privado.versao_vigente() returns text
language sql stable set search_path = public, pg_temp as $$
  select versao from public.versoes_legais order by vigente_desde desc, versao desc limit 1
$$;

create or replace function bf_privado.mudar_assinatura(u uuid, quem text, acao text, antes public.assinaturas) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.historico_assinatura (usuario_id, quem, acao, antes, depois)
  values (u, quem, acao, case when antes.usuario_id is null then null else to_jsonb(antes) - 'usuario_id' end,
          (select to_jsonb(a) - 'usuario_id' from public.assinaturas a where a.usuario_id = u));
end $$;

-- ---------------------------------------------------------------- 3. trava: entrar numa fazenda só depois do aceite
create or replace function bf_privado.membro_aceitou_termos() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Quem entra pelo app (com sessão) precisa ter aceitado os termos. O SQL Editor do Supabase (sem sessão) passa.
  if auth.uid() is not null and not exists (select 1 from public.aceites a where a.usuario_id = new.usuario_id) then
    perform public.bf_erro('Antes de usar a nuvem, aceite os Termos de Uso e de Serviço: feche e abra o app de novo.');
  end if;
  return new;
end $$;
drop trigger if exists membros_aceitou_termos on public.membros;
create trigger membros_aceitou_termos before insert on public.membros
  for each row execute function bf_privado.membro_aceitou_termos();

-- Conta apagada: marca a data nos registros que ficam guardados (o prazo de 5 anos conta daí).
-- Fica no public, como bf_senha_so_depois_de_confirmar (o outro gatilho em auth.users), sem permissão para o app.
create or replace function public.bf_conta_apagada() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.aceites set conta_apagada_em = now() where usuario_id = old.id and conta_apagada_em is null;
  update public.solicitacoes set conta_apagada_em = now() where usuario_id = old.id and conta_apagada_em is null;
  return old;
end $$;
drop trigger if exists bf_conta_apagada on auth.users;
create trigger bf_conta_apagada after delete on auth.users
  for each row execute function public.bf_conta_apagada();

-- ---------------------------------------------------------------- funções do app (pessoa logada)

-- Aceite dos termos. Começa o teste grátis no primeiro aceite (uma vez por e-mail).
create or replace function public.aceitar_termos(p_versao text, p_no_celular_em timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  u uuid := public.bf_exigir_login();
  v public.versoes_legais;
  e text;
begin
  perform public.bf_limite('aceite', 20, 3600);
  select * into v from public.versoes_legais where versao = p_versao;
  if not found then perform public.bf_erro('Versão dos termos desconhecida. Atualize o app e tente de novo.'); end if;
  select email into e from auth.users where id = u;
  insert into public.assinaturas (usuario_id, teste_inicio, teste_ate)
  values (u, now(), case when exists (select 1 from public.aceites a where lower(a.email) = lower(e) and a.usuario_id <> u)
                         then now() else now() + interval '30 days' end)
  on conflict (usuario_id) do nothing;
  if found then perform bf_privado.mudar_assinatura(u, 'servidor', 'teste_gratis', null); end if;
  insert into public.aceites (usuario_id, email, versao, documentos, aceito_no_celular_em, ip, aparelho)
  values (u, e, v.versao, v.documentos,
          case when p_no_celular_em between now() - interval '90 days' and now() + interval '1 day' then p_no_celular_em end,
          bf_privado.ip(), bf_privado.aparelho());
  return jsonb_build_object('versao', v.versao, 'aceito_em', now());
end $$;

-- Qual a versão em vigor e qual foi a última que a pessoa aceitou.
create or replace function public.meu_aceite() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); a public.aceites;
begin
  select * into a from public.aceites where usuario_id = u order by aceito_em desc, id desc limit 1;
  return jsonb_build_object('vigente', bf_privado.versao_vigente(), 'versao', a.versao, 'aceito_em', a.aceito_em);
end $$;

-- Registro de acesso (Marco Civil). No máximo um por hora do mesmo IP; apaga o que passou de 6 meses.
create or replace function public.registrar_acesso() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); meu_ip text := bf_privado.ip(); ult public.acessos;
begin
  select * into ult from public.acessos where usuario_id = u order by em desc limit 1;
  if ult.id is not null and ult.em > now() - interval '1 hour' and ult.ip is not distinct from meu_ip then return; end if;
  perform public.bf_limite('acesso', 60, 3600);
  insert into public.acessos (usuario_id, ip, aparelho) values (u, meu_ip, bf_privado.aparelho());
  delete from public.acessos where id in (select id from public.acessos where em < now() - interval '6 months 7 days' limit 500);
end $$;

-- Situação da assinatura de quem está logado (só para mostrar; quem decide é o servidor).
-- coberta_por: fazenda em que a pessoa é da equipe (não dona) e cujo dono tem assinatura valendo.
create or replace function public.minha_assinatura() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); a public.assinaturas; cob text;
begin
  select * into a from public.assinaturas where usuario_id = u;
  select fz.nome into cob from public.membros m join public.fazendas fz on fz.id = m.fazenda_id
   where m.usuario_id = u and m.papel <> 'dono' and not m.bloqueado
     and exists (select 1 from public.membros d join public.assinaturas s on s.usuario_id = d.usuario_id
                  where d.fazenda_id = m.fazenda_id and d.papel = 'dono' and bf_privado.assinatura_vale(s))
   order by m.entrou_em limit 1;
  if a.usuario_id is null then return jsonb_build_object('agora', now(), 'coberta_por', cob); end if;
  return (to_jsonb(a) - 'usuario_id') || jsonb_build_object('agora', now(), 'coberta_por', cob, 'vale', bf_privado.assinatura_vale(a));
end $$;

-- Liga ou desliga a renovação automática (só de assinatura ativa e ainda paga).
create or replace function public.mudar_renovacao(p_ligar boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); a public.assinaturas;
begin
  perform public.bf_limite('renovacao', 10, 3600);
  select * into a from public.assinaturas where usuario_id = u for update;
  if a.usuario_id is null or a.situacao <> 'ativa' then perform public.bf_erro('Você não tem assinatura ativa.'); end if;
  if p_ligar and (a.pago_ate is not null and a.pago_ate <= now()) then
    perform public.bf_erro('O período pago já acabou. Assine de novo em Minha assinatura.');
  end if;
  if a.renovacao_automatica is distinct from coalesce(p_ligar, false) then
    update public.assinaturas set renovacao_automatica = coalesce(p_ligar, false), atualizado_em = now() where usuario_id = u;
    perform bf_privado.mudar_assinatura(u, 'cliente', case when p_ligar then 'ligou_renovacao' else 'cancelou_renovacao' end, a);
  end if;
  return public.minha_assinatura();
end $$;

-- Pedido do titular (LGPD) ou da assinatura. Devolve o protocolo e o prazo da resposta.
create or replace function public.fazer_solicitacao(p_tipo text, p_descricao text default '') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  u uuid := public.bf_exigir_login();
  e text; v_assunto text; v_prazo timestamptz := now() + interval '15 days'; dentro boolean; prot text; a public.assinaturas;
begin
  perform public.bf_limite('solicitacao', 10, 86400);
  if p_tipo in ('confirmacao', 'acesso', 'correcao', 'eliminacao', 'anonimizacao', 'portabilidade', 'compartilhamento',
                'revogar_consentimento', 'oposicao', 'revisao_automatica', 'outro_lgpd') then
    v_assunto := 'lgpd';
  elsif p_tipo in ('arrependimento', 'cancelamento', 'cobranca') then
    v_assunto := 'assinatura';
  else
    perform public.bf_erro('Tipo de pedido desconhecido.');
  end if;
  if char_length(coalesce(p_descricao, '')) > 2000 then perform public.bf_erro('Escreva no máximo 2.000 letras.'); end if;
  select email into e from auth.users where id = u;
  if p_tipo in ('arrependimento', 'cancelamento') then
    -- Desistir ou cancelar para a renovação na hora (Decreto 7.962/2013, art. 5º).
    select * into a from public.assinaturas where usuario_id = u for update;
    if p_tipo = 'arrependimento' then
      dentro := a.primeira_cobranca_em is not null and now() <= a.primeira_cobranca_em + interval '7 days';
      v_prazo := now() + interval '7 days';
    else
      v_prazo := now() + interval '2 days';
    end if;
    if a.renovacao_automatica then
      update public.assinaturas set renovacao_automatica = false, atualizado_em = now() where usuario_id = u;
      perform bf_privado.mudar_assinatura(u, 'cliente', 'pedido_' || p_tipo, a);
    end if;
  elsif p_tipo = 'cobranca' then
    v_prazo := now() + interval '7 days';
  end if;
  loop
    prot := 'BF-' || to_char(now() at time zone 'America/Sao_Paulo', 'YYMMDD') || '-' || substr(public.bf_codigo(), 1, 5);
    begin
      insert into public.solicitacoes (protocolo, usuario_id, email, assunto, tipo, descricao, dentro_do_prazo, prazo)
      values (prot, u, e, v_assunto, p_tipo, coalesce(trim(p_descricao), ''), dentro, v_prazo);
      exit;
    exception when unique_violation then
      null; -- protocolo repetido: sorteia outro
    end;
  end loop;
  return jsonb_build_object('protocolo', prot, 'prazo', v_prazo, 'dentro_do_prazo', dentro);
end $$;

create or replace function public.minhas_solicitacoes() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('protocolo', s.protocolo, 'assunto', s.assunto, 'tipo', s.tipo, 'descricao', s.descricao,
           'criado_em', s.criado_em, 'prazo', s.prazo, 'situacao', s.situacao, 'resposta', s.resposta, 'respondido_em', s.respondido_em,
           'dentro_do_prazo', s.dentro_do_prazo) order by s.criado_em desc), '[]'::jsonb)
  from (select * from public.solicitacoes where usuario_id = public.bf_exigir_login() order by criado_em desc limit 100) s
$$;

-- O app mostrou o aviso de fim do teste ou de renovação: guarda a prova (um por tipo e data).
create or replace function public.registrar_aviso_assinatura(p_tipo text, p_referencia date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login();
begin
  if p_tipo not in ('fim_teste', 'teste_acabou', 'renovacao', 'fim_assinatura') then perform public.bf_erro('Aviso desconhecido.'); end if;
  if p_referencia is null or p_referencia not between current_date - 60 and current_date + 60 then perform public.bf_erro('Data do aviso inválida.'); end if;
  perform public.bf_limite('aviso_assinatura', 30, 86400);
  insert into public.avisos_assinatura (usuario_id, tipo, referencia, canal) values (u, p_tipo, p_referencia, 'app')
  on conflict do nothing;
end $$;

-- Tudo o que o servidor guarda sobre a pessoa (LGPD art. 18 e 19). Os dados da fazenda saem pela Cópia de segurança.
create or replace function public.meus_dados() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login();
begin
  perform public.bf_limite('meus_dados', 20, 3600);
  return jsonb_build_object(
    'gerado_em', now(),
    'conta', (select jsonb_build_object('id', x.id, 'email', x.email, 'criada_em', x.created_at, 'ultima_entrada', x.last_sign_in_at,
                'email_confirmado_em', x.email_confirmed_at, 'entrada_por', coalesce(x.raw_app_meta_data -> 'providers', '[]'::jsonb))
              from auth.users x where x.id = u),
    'fazendas', (select coalesce(jsonb_agg(jsonb_build_object('fazenda', fz.nome, 'papel', m.papel, 'nome_na_equipe', m.nome,
                'entrou_em', m.entrou_em, 'pausado', m.bloqueado) order by m.entrou_em), '[]'::jsonb)
              from public.membros m join public.fazendas fz on fz.id = m.fazenda_id where m.usuario_id = u),
    'assinatura', (select to_jsonb(a) - 'usuario_id' from public.assinaturas a where a.usuario_id = u),
    'historico_assinatura', (select coalesce(jsonb_agg(jsonb_build_object('em', h.em, 'quem', h.quem, 'acao', h.acao) order by h.em desc), '[]'::jsonb)
              from public.historico_assinatura h where h.usuario_id = u),
    'avisos_assinatura', (select coalesce(jsonb_agg(jsonb_build_object('tipo', v.tipo, 'referencia', v.referencia, 'canal', v.canal, 'em', v.em) order by v.em desc), '[]'::jsonb)
              from public.avisos_assinatura v where v.usuario_id = u),
    'aceites', (select coalesce(jsonb_agg(jsonb_build_object('versao', a.versao, 'aceito_em', a.aceito_em, 'aceito_no_celular_em', a.aceito_no_celular_em,
                'ip', a.ip, 'aparelho', a.aparelho, 'documentos', a.documentos) order by a.aceito_em desc), '[]'::jsonb)
              from public.aceites a where a.usuario_id = u),
    'whatsapp', (select coalesce(jsonb_agg(jsonb_build_object('fazenda', fz.nome, 'telefone', w.telefone, 'confirmado_em', w.confirmado_em,
                'diario', w.diario, 'semanal', w.semanal, 'alertas', w.alertas)), '[]'::jsonb)
              from public.whatsapp w join public.fazendas fz on fz.id = w.fazenda_id where w.usuario_id = u),
    'solicitacoes', public.minhas_solicitacoes(),
    'acessos_ultimos_6_meses', (select count(*) from public.acessos where usuario_id = u),
    'ultimos_acessos', (select coalesce(jsonb_agg(jsonb_build_object('em', x.em, 'ip', x.ip, 'aparelho', x.aparelho) order by x.em desc), '[]'::jsonb)
              from (select em, ip, aparelho from public.acessos where usuario_id = u order by em desc limit 20) x)
  );
end $$;

-- ---------------------------------------------------------------- funções só do servidor (chave de serviço / SQL Editor)

-- Muda a assinatura de uma conta (futura função de pagamento ou o Luiz pelo SQL Editor).
create or replace function public.definir_assinatura(p_usuario uuid, p_situacao text, p_plano text default null,
  p_extras integer default 0, p_valor numeric default null, p_pago_ate timestamptz default null,
  p_renovacao boolean default false, p_primeira_cobranca timestamptz default null, p_teste_ate timestamptz default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas;
begin
  if p_situacao not in ('teste', 'ativa', 'cortesia', 'encerrada') then perform public.bf_erro('Situação desconhecida.'); end if;
  if p_plano is not null and p_plano not in ('basico', 'pro') then perform public.bf_erro('Plano desconhecido.'); end if;
  if not exists (select 1 from auth.users where id = p_usuario) then perform public.bf_erro('Conta não encontrada.'); end if;
  select * into a from public.assinaturas where usuario_id = p_usuario for update;
  insert into public.assinaturas (usuario_id, situacao, plano, pessoas_extras, valor_mensal, pago_ate, renovacao_automatica, primeira_cobranca_em, teste_ate)
  values (p_usuario, p_situacao, p_plano, coalesce(p_extras, 0), p_valor, p_pago_ate, coalesce(p_renovacao, false), p_primeira_cobranca,
          coalesce(p_teste_ate, now() + interval '30 days'))
  on conflict (usuario_id) do update set situacao = excluded.situacao, plano = excluded.plano, pessoas_extras = excluded.pessoas_extras,
    valor_mensal = excluded.valor_mensal, pago_ate = excluded.pago_ate, renovacao_automatica = excluded.renovacao_automatica,
    primeira_cobranca_em = coalesce(excluded.primeira_cobranca_em, assinaturas.primeira_cobranca_em),
    teste_ate = coalesce(p_teste_ate, assinaturas.teste_ate), atualizado_em = now();
  perform bf_privado.mudar_assinatura(p_usuario, 'servidor', 'definir_assinatura', a);
end $$;

create or replace function public.responder_solicitacao(p_protocolo text, p_situacao text, p_resposta text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_situacao not in ('em_andamento', 'respondida', 'recusada') then perform public.bf_erro('Situação desconhecida.'); end if;
  update public.solicitacoes set situacao = p_situacao, resposta = left(p_resposta, 4000),
    respondido_em = case when p_situacao = 'em_andamento' then respondido_em else now() end
  where protocolo = p_protocolo;
  if not found then perform public.bf_erro('Protocolo não encontrado.'); end if;
end $$;

-- Quem precisa receber aviso (fim do teste ou renovação nos próximos 7 dias) e ainda não recebeu por este canal.
create or replace function public.avisos_para_enviar(p_canal text default 'email')
returns table (usuario_id uuid, email text, tipo text, referencia date, plano text, valor_mensal numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.usuario_id, x.email, t.tipo, t.ref, a.plano, a.valor_mensal
  from public.assinaturas a
  join auth.users x on x.id = a.usuario_id
  cross join lateral (
    select 'fim_teste'::text tipo, (a.teste_ate at time zone 'America/Sao_Paulo')::date ref
      where a.situacao = 'teste' and a.teste_ate > now() and a.teste_ate <= now() + interval '7 days'
    union all
    select 'renovacao', (a.pago_ate at time zone 'America/Sao_Paulo')::date
      where a.situacao = 'ativa' and a.renovacao_automatica and a.pago_ate > now() and a.pago_ate <= now() + interval '7 days'
  ) t
  where not exists (select 1 from public.avisos_assinatura v
                    where v.usuario_id = a.usuario_id and v.tipo = t.tipo and v.referencia = t.ref and v.canal = p_canal)
$$;

create or replace function public.marcar_aviso_enviado(p_usuario uuid, p_tipo text, p_referencia date, p_canal text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.avisos_assinatura (usuario_id, tipo, referencia, canal) values (p_usuario, p_tipo, p_referencia, p_canal)
  on conflict do nothing
$$;

-- Limpeza: registros de acesso com mais de 6 meses; aceites e pedidos de contas apagadas há mais de 5 anos.
-- Rode de vez em quando no SQL Editor (ou agende): select public.apagar_registros_vencidos();
create or replace function public.apagar_registros_vencidos() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n1 integer; n2 integer; n3 integer;
begin
  delete from public.acessos where em < now() - interval '6 months 7 days';
  get diagnostics n1 = row_count;
  delete from public.aceites where conta_apagada_em < now() - interval '5 years';
  get diagnostics n2 = row_count;
  delete from public.solicitacoes where conta_apagada_em < now() - interval '5 years';
  get diagnostics n3 = row_count;
  return jsonb_build_object('acessos', n1, 'aceites', n2, 'solicitacoes', n3);
end $$;

-- ---------------------------------------------------------------- versão dos textos e contas que já existiam
-- Na primeira vez que esta migração roda (ainda sem nenhuma versão), as contas que já existem ficam como cortesia:
-- sem cobrança e sem prazo. Para dar a elas o teste de 30 dias, veja CONFIGURAR.md (seção Assinaturas).
do $$
begin
  if not exists (select 1 from public.versoes_legais) then
    insert into public.assinaturas (usuario_id, situacao, teste_inicio, teste_ate)
    select id, 'cortesia', now(), now() from auth.users
    on conflict (usuario_id) do nothing;
  end if;
end $$;

-- GERADO por src/legal/legal.test.ts a partir de src/legal/*.md. Não edite à mão: rode `npm run gerar-legais`.
-- INICIO VERSAO LEGAL
insert into public.versoes_legais (versao, vigente_desde, documentos) values
  ('2026-12-14', '2026-12-14 00:00:00-03', '{"termos-de-uso":"570184f6583c45c48d11b8b68ae02fd8bc9f313b2cb107f718f124f14795c529","termos-de-servico":"d43b4b6d6d7cbe32485dbc8d285e139f93f7b5f34f93d4ac222cad603404a2c0","privacidade":"ca20475a8eccfb82f5989d94fc1a1eb306f133828bc99b3c1b50a3b8395eca5b","reembolso":"c7b6f980ea891d560d15bf69da32a57a47e2bc5821514b1708ebdde525c26e61","cookies":"678a362aa6ab6e649ffcbc33ba1c20e5879a3af64d3225dcb482544693c31f99","excluir-conta":"c749a339c53bb90e036c1295443f899211472e3e9860da6de16b3f9d0bffb51c"}'::jsonb)
on conflict (versao) do nothing;
-- FIM VERSAO LEGAL

-- ---------------------------------------------------------------- permissões
revoke execute on function bf_privado.cabecalho(text), bf_privado.ip(), bf_privado.aparelho(),
  bf_privado.assinatura_vale(public.assinaturas), bf_privado.versao_vigente(),
  bf_privado.mudar_assinatura(uuid, text, text, public.assinaturas), bf_privado.membro_aceitou_termos(), public.bf_conta_apagada()
  from public, anon, authenticated;
revoke execute on function public.aceitar_termos(text, timestamptz), public.meu_aceite(), public.registrar_acesso(),
  public.minha_assinatura(), public.mudar_renovacao(boolean), public.fazer_solicitacao(text, text), public.minhas_solicitacoes(),
  public.registrar_aviso_assinatura(text, date), public.meus_dados(),
  public.definir_assinatura(uuid, text, text, integer, numeric, timestamptz, boolean, timestamptz, timestamptz),
  public.responder_solicitacao(text, text, text), public.avisos_para_enviar(text), public.marcar_aviso_enviado(uuid, text, date, text),
  public.apagar_registros_vencidos()
  from public, anon, authenticated;
grant execute on function public.aceitar_termos(text, timestamptz), public.meu_aceite(), public.registrar_acesso(),
  public.minha_assinatura(), public.mudar_renovacao(boolean), public.fazer_solicitacao(text, text), public.minhas_solicitacoes(),
  public.registrar_aviso_assinatura(text, date), public.meus_dados()
  to authenticated;
grant execute on function public.definir_assinatura(uuid, text, text, integer, numeric, timestamptz, boolean, timestamptz, timestamptz),
  public.responder_solicitacao(text, text, text), public.avisos_para_enviar(text), public.marcar_aviso_enviado(uuid, text, date, text),
  public.apagar_registros_vencidos()
  to service_role;
