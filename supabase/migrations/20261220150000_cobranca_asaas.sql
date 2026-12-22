-- Cobrança da assinatura pela Asaas (pedido do Luiz, 2026-12-20).
--
-- O que esta migração faz:
--   1. assinaturas ganha a forma de pagamento (cartão, Pix Automático ou boleto), o plano escolhido para depois do teste
--      (já vem Básico de 24 meses), a próxima cobrança, o final e a bandeira do cartão (o número fica só na Asaas),
--      o Pix Automático, o atraso e os códigos da Asaas.
--   2. contratacoes: cada assinatura (ou boleto à vista do contrato inteiro) criada na Asaas, com o plano, o prazo e o valor.
--      cobrancas: cada cobrança da Asaas e se ela já liberou o período. eventos_asaas: os avisos que a Asaas manda
--      (cada um uma vez só). cartoes_asaas: o "token" do cartão na Asaas (serve só com a nossa chave), final e bandeira.
--      Tudo fechado para o app (RLS ligada e sem permissão): só a função "pagamento" (chave de serviço) grava.
--   3. Quem libera é o servidor, pelo que a Asaas confirmou (cobrança paga), nunca pelo que o app diz:
--        * teste grátis = Básico; com forma de pagamento cadastrada, tem 10 dias de folga depois do fim se a
--          primeira cobrança ainda não entrou (Termos de Serviço, item 5);
--        * assinatura paga vale até o fim do período pago e, se a cobrança seguinte estiver em aberto, mais 10 dias;
--          estorno e contestação cortam na hora;
--        * IA (leitura por foto e Consultor) só com o Pro pago: pode_usar_foto e pode_usar_consultor passam a olhar
--          a assinatura de quem é dono da fazenda (plano_efetivo), não só o plano gravado na fazenda.
--   4. Trava: fazenda cujo dono não tem assinatura valendo fica só para ver e baixar. O servidor recusa lançar dados
--      (gatilho em registros) e criar fazenda nova. Nada é apagado.
--   5. Cancelar a renovação, sair do contrato e desistir em 7 dias passam pela função "pagamento" (que cancela na Asaas
--      na hora e devolve o dinheiro da desistência). Se o pedido vier pelo caminho antigo (fazer_solicitacao), a
--      renovação para aqui na hora e a tarefa diária da função cancela na Asaas.
--   6. Nova versão dos termos (cartão no teste, formas de pagamento, Asaas): todo mundo aceita de novo ao abrir o app.
--   7. Mudança à mão (Painel do administrador, definir_assinatura) em quem paga pela Asaas: só cortesia ou encerrar,
--      que param a cobrança automática (a tarefa diária cancela na Asaas).
--
-- Rode DEPOIS de 20261220120000_painel_administrador.sql (17-painel-administrador.sql). Pode rodar mais de uma vez.
-- ATENÇÃO: migração que fizer "revoke execute on all functions in schema public" depois desta precisa repetir os grants do fim.

-- ---------------------------------------------------------------- 1. assinaturas: colunas novas
alter table public.assinaturas
  add column if not exists plano_escolhido text not null default 'basico',
  add column if not exists prazo_escolhido text not null default 'm24',
  add column if not exists extras_escolhidas integer not null default 0,
  add column if not exists forma_pagamento text,
  add column if not exists proxima_cobranca date,
  add column if not exists cartao_final text,
  add column if not exists cartao_bandeira text,
  add column if not exists pix_automatico text,
  add column if not exists em_atraso_desde date,
  add column if not exists erro_pagamento text,
  add column if not exists pagamento_configurado_em timestamptz,
  add column if not exists estorno_em timestamptz,
  add column if not exists asaas_cliente text,
  add column if not exists asaas_contratacao text;

-- Códigos da Asaas: o prefixo (cus_, sub_, pay_) e depois letras, números, "_" ou "-" (o sandbox dá, por exemplo,
-- pay_0_vjtrdu1m0tl1f0). As regras com esses códigos são refeitas a cada vez que este arquivo roda, para valerem também
-- onde uma versão anterior dele já rodou.
alter table public.assinaturas drop constraint if exists assinaturas_cobranca_check;
alter table public.assinaturas add constraint assinaturas_cobranca_check check (
  plano_escolhido in ('basico', 'pro') and prazo_escolhido in ('mensal', 'm12', 'm24') and extras_escolhidas between 0 and 48
  and (forma_pagamento is null or forma_pagamento in ('cartao', 'pix', 'boleto'))
  and (cartao_final is null or cartao_final ~ '^[0-9]{4}$')
  and char_length(coalesce(cartao_bandeira, '')) <= 30
  and (pix_automatico is null or pix_automatico in ('CREATED', 'ACTIVE', 'CANCELLED', 'EXPIRED', 'REFUSED'))
  and char_length(coalesce(erro_pagamento, '')) <= 300
  and (asaas_cliente is null or asaas_cliente ~ '^cus_[A-Za-z0-9_-]{1,60}$')
  and (asaas_contratacao is null or asaas_contratacao ~ '^(sub|pay)_[A-Za-z0-9_-]{1,60}$'));

-- ---------------------------------------------------------------- 2. tabelas da Asaas
-- Sem chave estrangeira para auth.users: o que foi cobrado fica como registro (nota fiscal, contabilidade, estorno)
-- e sai 5 anos depois da conta apagada (apagar_registros_vencidos), como os aceites.
create table if not exists public.contratacoes (
  id text primary key,   -- assinatura (sub_) ou cobrança avulsa (pay_) na Asaas (regra do código logo abaixo)
  usuario_id uuid not null,
  tipo text not null check (tipo in ('assinatura', 'avista', 'diferenca', 'saida')),
  plano text not null check (plano in ('basico', 'pro')),
  prazo text not null check (prazo in ('mensal', 'm12', 'm24')),
  extras integer not null default 0 check (extras between 0 and 48),
  forma text not null check (forma in ('cartao', 'pix', 'boleto')),
  valor numeric(10, 2) not null check (valor >= 0 and valor < 100000),            -- de cada cobrança (no à vista, o contrato inteiro)
  valor_mes numeric(10, 2) not null check (valor_mes >= 0 and valor_mes < 100000), -- por mês, já com o desconto da forma
  valor_sem_contrato numeric(10, 2) check (valor_sem_contrato is null or (valor_sem_contrato >= 0 and valor_sem_contrato < 100000)),
  primeiro_vencimento date not null,
  herda_contrato boolean not null default false,  -- continua o contrato que já estava andando (troca de forma no meio)
  contrato_inicio timestamptz,                    -- contrato novo: preenchido na primeira cobrança paga
  contrato_ate timestamptz,
  principal text,                                 -- diferença: a contratação que ela completa
  plano_antes text check (plano_antes is null or plano_antes in ('basico', 'pro')),
  extras_antes integer check (extras_antes is null or extras_antes between 0 and 48),
  valor_mes_antes numeric(10, 2),
  valor_asaas_pendente numeric(10, 2) check (valor_asaas_pendente is null or (valor_asaas_pendente > 0 and valor_asaas_pendente < 100000)),
  criada_em timestamptz not null default now(),
  encerrada_em timestamptz,
  motivo_fim text check (char_length(motivo_fim) <= 60),
  cancelada_na_asaas boolean not null default false,
  conta_apagada_em timestamptz
);
alter table public.contratacoes drop constraint if exists contratacoes_id_check;
alter table public.contratacoes add constraint contratacoes_id_check check (id ~ '^(sub|pay)_[A-Za-z0-9_-]{1,60}$');
create index if not exists contratacoes_usuario on public.contratacoes (usuario_id, criada_em desc);
create index if not exists contratacoes_a_cancelar on public.contratacoes (encerrada_em) where not cancelada_na_asaas;
alter table public.contratacoes enable row level security;
revoke all on public.contratacoes from anon, authenticated;

create table if not exists public.cobrancas (
  id text primary key,   -- cobrança na Asaas (pay_; regra do código logo abaixo)
  usuario_id uuid not null,
  contratacao text,
  forma text check (forma is null or forma in ('cartao', 'pix', 'boleto')),
  valor numeric(10, 2) not null check (valor >= 0 and valor < 100000),
  valor_liquido numeric(10, 2),
  vencimento date not null,
  situacao text not null check (situacao ~ '^[A-Z_]{1,40}$'),   -- como a Asaas diz (PENDING, RECEIVED, CONFIRMED, OVERDUE, REFUNDED...)
  removida boolean not null default false,
  pago_em timestamptz,
  estornado_em timestamptz,
  link text check (link is null or (link ~ '^https://' and char_length(link) <= 300)),
  link_boleto text check (link_boleto is null or (link_boleto ~ '^https://' and char_length(link_boleto) <= 300)),
  creditada boolean not null default false,       -- já liberou o período
  estornada boolean not null default false,       -- estorno/contestação já desfez o período
  periodo_ate timestamptz,                        -- até quando este pagamento liberou
  tentativas_cartao integer not null default 0,
  ultima_tentativa timestamptz,
  criada_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  conta_apagada_em timestamptz
);
alter table public.cobrancas drop constraint if exists cobrancas_id_check;
alter table public.cobrancas add constraint cobrancas_id_check check (id ~ '^pay_[A-Za-z0-9_-]{1,60}$');
create index if not exists cobrancas_usuario on public.cobrancas (usuario_id, vencimento desc);
create index if not exists cobrancas_abertas on public.cobrancas (vencimento) where situacao in ('PENDING', 'OVERDUE', 'AWAITING_RISK_ANALYSIS') and not removida;
alter table public.cobrancas enable row level security;
revoke all on public.cobrancas from anon, authenticated;

-- Avisos (webhooks) da Asaas: cada um é tratado uma vez só. Não guarda o conteúdo: a função busca na Asaas o estado atual
-- da cobrança ou da assinatura antes de mudar qualquer coisa (o aviso pode chegar repetido ou fora de ordem).
create table if not exists public.eventos_asaas (
  id text primary key check (char_length(id) between 1 and 100),
  evento text not null check (char_length(evento) <= 80),
  tipo_objeto text check (tipo_objeto in ('payment', 'subscription', 'authorization', 'paymentInstruction', 'outro')),
  objeto text check (char_length(objeto) <= 100),
  recebido_em timestamptz not null default now(),
  processado_em timestamptz,
  tentativas integer not null default 0,
  erro text check (char_length(erro) <= 500)
);
create index if not exists eventos_asaas_pendentes on public.eventos_asaas (recebido_em) where processado_em is null;
alter table public.eventos_asaas enable row level security;
revoke all on public.eventos_asaas from anon, authenticated;

create table if not exists public.cartoes_asaas (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  token text not null check (char_length(token) between 8 and 200),
  final text check (final is null or final ~ '^[0-9]{4}$'),
  bandeira text check (char_length(bandeira) <= 30),
  atualizado_em timestamptz not null default now()
);
alter table public.cartoes_asaas enable row level security;
revoke all on public.cartoes_asaas from anon, authenticated;

-- ---------------------------------------------------------------- 3. quem vale
-- Dia de hoje e começo de um dia, no calendário de Brasília (as cobranças da Asaas vencem por data).
create or replace function bf_privado.hoje() returns date
language sql stable set search_path = public, pg_temp as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;
create or replace function bf_privado.inicio_do_dia(d date) returns timestamptz
language sql stable set search_path = public, pg_temp as $$
  select (d::timestamp at time zone 'America/Sao_Paulo')
$$;

-- A assinatura está valendo agora? (cortesia, teste no prazo, período pago; folga de 10 dias com cobrança em aberto)
create or replace function bf_privado.assinatura_vale(a public.assinaturas) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select case a.situacao
    when 'cortesia' then true
    when 'teste' then now() < a.teste_ate
      or (a.asaas_contratacao is not null and a.estorno_em is null and now() < a.teste_ate + interval '10 days')
    when 'ativa' then a.pago_ate is null or now() < a.pago_ate
      or (bf_privado.vai_cobrar(a) and a.estorno_em is null and now() < a.pago_ate + interval '10 days')
    else false end
$$;

-- Plano que a assinatura dá AGORA para as fazendas da pessoa (nulo = não vale). Teste = Básico.
-- O Pro pago vale até o fim do período pago e mais 3 dias se a renovação estiver em andamento (o cartão e o
-- Pix Automático são cobrados ao longo do dia do vencimento; o boleto leva até 3 dias úteis para compensar).
-- Cortesia e conta sem assinatura (antiga): o plano gravado na fazenda (definir_plano).
create or replace function bf_privado.plano_da_assinatura(a public.assinaturas, plano_fazenda text) returns text
language sql stable set search_path = public, pg_temp as $$
  select case
    when a.usuario_id is null or a.situacao = 'cortesia' then plano_fazenda
    when not bf_privado.assinatura_vale(a) then null
    when a.situacao = 'teste' then 'basico'
    when a.pago_ate is null or now() < a.pago_ate
      or (bf_privado.vai_cobrar(a) and a.estorno_em is null and now() < a.pago_ate + interval '3 days') then coalesce(a.plano, plano_fazenda)
    else 'basico' end
$$;

-- Plano que vale agora numa fazenda: o melhor entre os donos. Nulo = nenhum dono com assinatura valendo.
create or replace function bf_privado.plano_efetivo(f uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case max(case bf_privado.plano_da_assinatura(s, fz.plano) when 'pro' then 2 when 'basico' then 1 else 0 end)
           when 2 then 'pro' when 1 then 'basico' end
  from public.fazendas fz
  join public.membros d on d.fazenda_id = fz.id and d.papel = 'dono'
  left join public.assinaturas s on s.usuario_id = d.usuario_id
  where fz.id = f
$$;

-- A fazenda pode lançar dados? (algum dono com assinatura valendo, cortesia ou conta antiga sem assinatura)
create or replace function bf_privado.fazenda_liberada(f uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.membros d left join public.assinaturas s on s.usuario_id = d.usuario_id
                  where d.fazenda_id = f and d.papel = 'dono' and (s.usuario_id is null or bf_privado.assinatura_vale(s)))
$$;

-- Leva o plano pago para as fazendas em que a pessoa é dona (plano e pessoas a mais). Fazenda com dono cortesia ou
-- sem assinatura fica como está (quem muda é o Luiz, por definir_plano ou pelo painel). Assinatura que não vale
-- não mexe (a fazenda fica só para ver; quando pagar de novo, ajusta).
create or replace function bf_privado.ajustar_fazendas(u uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare f record; p integer; x integer; manual boolean;
begin
  for f in select fz.id, fz.plano, fz.usuarios_extras from public.membros m join public.fazendas fz on fz.id = m.fazenda_id
            where m.usuario_id = u and m.papel = 'dono' order by fz.id loop
    select bool_or(s.usuario_id is null or s.situacao = 'cortesia'),
           max(case when s.situacao = 'ativa' and bf_privado.assinatura_vale(s) then case s.plano when 'pro' then 2 else 1 end
                    when s.situacao = 'teste' and bf_privado.assinatura_vale(s) then 1 else 0 end),
           max(case when s.situacao = 'ativa' and bf_privado.assinatura_vale(s) then s.pessoas_extras else 0 end)
      into manual, x, p
      from public.membros d left join public.assinaturas s on s.usuario_id = d.usuario_id
     where d.fazenda_id = f.id and d.papel = 'dono';
    continue when manual or coalesce(x, 0) = 0;
    if (case x when 2 then 'pro' else 'basico' end, coalesce(p, 0)) is distinct from (f.plano, f.usuarios_extras) then
      perform public.definir_plano(f.id, case x when 2 then 'pro' else 'basico' end, coalesce(p, 0));
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- 4. trava: fazenda sem assinatura valendo só para ver
create or replace function bf_privado.registros_assinatura() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Só quem chega pela API com sessão (o app). O SQL Editor e a chave de serviço (sem sessão) passam.
  if auth.uid() is not null and not bf_privado.fazenda_liberada(new.fazenda_id) then
    perform public.bf_erro('A assinatura desta fazenda está parada: dá para ver e baixar os dados, mas não lançar nada novo até o dono regularizar.');
  end if;
  return new;
end $$;
drop trigger if exists registros_assinatura on public.registros;
create trigger registros_assinatura before insert or update on public.registros
  for each row execute function bf_privado.registros_assinatura();

create or replace function bf_privado.fazenda_nova_assinatura() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas;
begin
  if auth.uid() is not null then
    select * into a from public.assinaturas where usuario_id = new.criado_por;
    if a.usuario_id is not null and not bf_privado.assinatura_vale(a) then
      perform public.bf_erro('Sua assinatura está parada: não dá para criar fazenda nova na nuvem. Seus dados continuam guardados.');
    end if;
    -- Fazenda nova de quem paga já nasce com o plano pago (teste e cortesia: o padrão, Básico).
    if a.situacao = 'ativa' and a.plano is not null and bf_privado.plano_da_assinatura(a, 'basico') = a.plano then
      new.plano := a.plano;
      new.usuarios_extras := a.pessoas_extras;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists fazendas_assinatura on public.fazendas;
create trigger fazendas_assinatura before insert on public.fazendas
  for each row execute function bf_privado.fazenda_nova_assinatura();

-- ---------------------------------------------------------------- 5. IA só com o Pro pago
create or replace function public.pode_usar_foto(f uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); fz public.fazendas; j timestamptz := public.bf_inicio_mes(); c integer; p text;
begin
  if public.bf_papel(f) is null then
    perform public.bf_erro('Ligue o celular a uma fazenda na nuvem para usar a leitura por foto.');
  end if;
  select * into fz from public.fazendas where id = f;
  p := bf_privado.plano_efetivo(f);
  if p is null then
    perform public.bf_erro('A assinatura desta fazenda está parada. A leitura por foto volta quando ela for regularizada.');
  end if;
  if p is distinct from 'pro' then
    perform public.bf_erro('A leitura por foto é do plano Pro. Digite os valores ou peça ao dono para mudar de plano.');
  end if;
  perform public.bf_limite('foto', 30, 86400);
  perform public.bf_limite_chave('00000000-0000-0000-0000-000000000000', 'foto_total', 300, 86400);
  -- Contador do mês por fazenda: um UPDATE atômico por linha (dois pedidos juntos não passam da cota).
  insert into public.limites as l (usuario_id, tipo, janela, contagem) values (f, 'foto_mes', j, 1)
  on conflict on constraint limites_pkey do update set contagem = l.contagem + 1
  returning l.contagem into c;
  if c = 1 then delete from public.limites l where l.usuario_id = f and l.tipo = 'foto_mes' and l.janela < j; end if;
  if c > fz.cota_foto_mes then
    perform public.bf_erro(format('A fazenda já usou as %s leituras por foto deste mês. Digite os valores; a cota volta no dia 1º.', fz.cota_foto_mes));
  end if;
  return fz.cota_foto_mes - c; -- quantas ainda restam no mês
end $$;

create or replace function public.pode_usar_consultor(f uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  u uuid := public.bf_exigir_login();
  hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  dia integer; mes integer; total integer; p text;
begin
  -- bf_papel já devolve vazio para quem não é da fazenda ou está pausado.
  if public.bf_papel(f) is null then
    perform public.bf_erro('Ligue o celular a uma fazenda na nuvem para usar o BoiForteApp Consultor.');
  end if;
  p := bf_privado.plano_efetivo(f);
  if p is null then
    perform public.bf_erro('A assinatura desta fazenda está parada. O Consultor volta quando ela for regularizada.');
  end if;
  if p is distinct from 'pro' then
    perform public.bf_erro('O BoiForteApp Consultor é do plano Pro. Peça ao dono da fazenda para mudar de plano.');
  end if;
  dia := public.bf_contar(u, 'consultor_dia', hoje);
  if dia > 20 then
    perform public.bf_erro('Você já fez as 20 perguntas de hoje. Amanhã pode perguntar de novo.');
  end if;
  mes := public.bf_contar(f, 'consultor_mes', public.bf_inicio_mes());
  if mes > 600 then
    perform public.bf_erro('A fazenda já fez as 600 perguntas deste mês. No dia 1º pode perguntar de novo.');
  end if;
  total := public.bf_contar('00000000-0000-0000-0000-000000000000', 'consultor_total', hoje);
  if total > 3000 then
    perform public.bf_erro('O Consultor está muito procurado hoje. Tente de novo amanhã.');
  end if;
  return 20 - dia;
end $$;

-- O app mostra o plano que vale agora (o pago), não só o gravado na fazenda. Mesmas colunas de antes.
create or replace function public.plano_da_fazenda(f uuid)
returns table (plano text, usuarios_extras integer, limite integer, pessoas integer, convites_abertos integer, eu_pausado boolean,
               fotos_usadas integer, fotos_limite integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare eu public.membros; p text;
begin
  perform public.bf_exigir_login();
  select * into eu from public.membros m where m.fazenda_id = f and m.usuario_id = public.bf_uid();
  if not found then perform public.bf_erro('Você não faz parte desta fazenda.'); end if;
  p := coalesce(bf_privado.plano_efetivo(f), 'basico');
  return query select p, fz.usuarios_extras, public.bf_limite_usuarios(fz.plano, fz.usuarios_extras),
      (select count(*)::integer from public.membros m where m.fazenda_id = f),
      (select count(*)::integer from public.convites v where v.fazenda_id = f and v.usado_por is null and v.expira_em > now()),
      eu.bloqueado,
      public.bf_fotos_no_mes(f),
      case when p = 'pro' then fz.cota_foto_mes else 0 end
    from public.fazendas fz where fz.id = f;
end $$;

-- ---------------------------------------------------------------- 6. pedidos e histórico
-- Cria um pedido com protocolo (usado pelo app e pela função de pagamento).
create or replace function bf_privado.nova_solicitacao(u uuid, p_assunto text, p_tipo text, p_descricao text, p_dentro boolean,
  p_prazo timestamptz, p_valor numeric, p_situacao text default 'aberta', p_resposta text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare prot text; e text;
begin
  select email into e from auth.users where id = u;
  loop
    prot := 'BF-' || to_char(now() at time zone 'America/Sao_Paulo', 'YYMMDD') || '-' || substr(public.bf_codigo(), 1, 5);
    begin
      insert into public.solicitacoes (protocolo, usuario_id, email, assunto, tipo, descricao, dentro_do_prazo, prazo, valor, situacao, resposta, respondido_em)
      values (prot, u, e, p_assunto, p_tipo, coalesce(trim(p_descricao), ''), p_dentro, p_prazo, p_valor, p_situacao, left(p_resposta, 4000),
              case when p_situacao in ('respondida', 'recusada') then now() end);
      exit;
    exception when unique_violation then
      null; -- protocolo repetido: sorteia outro
    end;
  end loop;
  return prot;
end $$;

-- Renovação desligada pelo caminho antigo (sem passar pela função): para aqui na hora e marca a contratação para a
-- tarefa diária da função cancelar na Asaas. Boleto à vista já pago: não há o que cancelar.
create or replace function bf_privado.parar_na_asaas(u uuid, motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas;
begin
  select * into a from public.assinaturas where usuario_id = u for update;
  if a.asaas_contratacao is null then return; end if;
  update public.contratacoes c set encerrada_em = coalesce(c.encerrada_em, now()), motivo_fim = coalesce(c.motivo_fim, motivo),
    cancelada_na_asaas = c.cancelada_na_asaas or (c.tipo <> 'assinatura' and exists (select 1 from public.cobrancas b where b.contratacao = c.id and b.creditada))
  where c.id = a.asaas_contratacao;
  update public.assinaturas set asaas_contratacao = null, renovacao_automatica = false, proxima_cobranca = null, atualizado_em = now() where usuario_id = u;
  perform bf_privado.mudar_assinatura(u, 'cliente', motivo, a);
end $$;

-- Mudança à mão (Painel do administrador ou SQL Editor). Mesmos parâmetros da 16-lgpd-termos-assinatura.sql (o painel
-- do administrador chama nesta ordem). Conta que paga pela Asaas, com a cobrança automática ligada: o plano e as datas
-- seguem os pagamentos de lá, então à mão só dá cortesia ou encerrar, e isso para a cobrança (a tarefa diária da função
-- "pagamento" cancela na Asaas). Para pôr no teste ou como pagando à mão, primeiro dê cortesia ou encerre.
create or replace function public.definir_assinatura(p_usuario uuid, p_situacao text, p_plano text default null,
  p_extras integer default 0, p_valor numeric default null, p_pago_ate timestamptz default null,
  p_renovacao boolean default false, p_primeira_cobranca timestamptz default null, p_teste_ate timestamptz default null,
  p_meses_contrato integer default 0, p_valor_sem_contrato numeric default null, p_contrato_inicio timestamptz default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas; n integer := coalesce(p_meses_contrato, 0); ini timestamptz;
begin
  if p_situacao not in ('teste', 'ativa', 'cortesia', 'encerrada') then perform public.bf_erro('Situação desconhecida.'); end if;
  if p_plano is not null and p_plano not in ('basico', 'pro') then perform public.bf_erro('Plano desconhecido.'); end if;
  if n not in (0, 12, 24) then perform public.bf_erro('Contrato só de 12 ou 24 meses (0 = mês a mês).'); end if;
  if n > 0 and p_situacao <> 'ativa' then perform public.bf_erro('Contrato só em assinatura ativa.'); end if;
  if not exists (select 1 from auth.users where id = p_usuario) then perform public.bf_erro('Conta não encontrada.'); end if;
  ini := case when n > 0 then coalesce(p_contrato_inicio, now()) end;
  select * into a from public.assinaturas where usuario_id = p_usuario for update;
  if a.asaas_contratacao is not null and p_situacao in ('teste', 'ativa') then
    perform public.bf_erro('Esta conta paga pela Asaas, com a cobrança automática ligada: o plano e as datas seguem os pagamentos de lá. '
      || 'Para mudar à mão, dê cortesia ou encerre antes (isso para a cobrança na Asaas).');
  end if;
  insert into public.assinaturas (usuario_id, situacao, plano, pessoas_extras, valor_mensal, pago_ate, renovacao_automatica, primeira_cobranca_em, teste_ate,
                                  meses_contrato, contrato_inicio, contrato_ate, valor_sem_contrato)
  values (p_usuario, p_situacao, p_plano, coalesce(p_extras, 0), p_valor, p_pago_ate, coalesce(p_renovacao, false), p_primeira_cobranca,
          coalesce(p_teste_ate, now() + interval '30 days'),
          n, ini, case when n > 0 then ini + make_interval(months => n) end, case when n > 0 then p_valor_sem_contrato end)
  on conflict (usuario_id) do update set situacao = excluded.situacao, plano = excluded.plano, pessoas_extras = excluded.pessoas_extras,
    valor_mensal = excluded.valor_mensal, pago_ate = excluded.pago_ate, renovacao_automatica = excluded.renovacao_automatica,
    primeira_cobranca_em = coalesce(excluded.primeira_cobranca_em, assinaturas.primeira_cobranca_em),
    teste_ate = coalesce(p_teste_ate, assinaturas.teste_ate), meses_contrato = excluded.meses_contrato,
    contrato_inicio = excluded.contrato_inicio, contrato_ate = excluded.contrato_ate, valor_sem_contrato = excluded.valor_sem_contrato,
    atualizado_em = now();
  if a.asaas_contratacao is not null then
    -- cortesia ou encerrada: para a cobrança automática (boleto à vista já pago não tem o que cancelar)
    update public.contratacoes c set encerrada_em = coalesce(c.encerrada_em, now()), motivo_fim = coalesce(c.motivo_fim, 'mudada_a_mao'),
      cancelada_na_asaas = c.cancelada_na_asaas or (c.tipo <> 'assinatura' and exists (select 1 from public.cobrancas b where b.contratacao = c.id and b.creditada))
    where c.usuario_id = p_usuario and c.encerrada_em is null and c.tipo in ('assinatura', 'avista')
      and (c.id = a.asaas_contratacao or not exists (select 1 from public.cobrancas b where b.contratacao = c.id and b.creditada));
    update public.assinaturas set asaas_contratacao = null, proxima_cobranca = null, pix_automatico = null, erro_pagamento = null
    where usuario_id = p_usuario;
  end if;
  perform bf_privado.mudar_assinatura(p_usuario, 'servidor', 'definir_assinatura', a);
end $$;

-- Liga ou desliga a renovação automática (só de assinatura ativa e ainda paga). Pela Asaas:
--   * no contrato de 12/24 meses, desligar = parar no fim do contrato: as parcelas que faltam continuam e, depois da
--     última paga, a tarefa diária cancela na Asaas (sem custo de saída). Ligar de novo vale enquanto não cancelou.
--   * mês a mês: cancelar passa pela função de pagamento (tela Minha assinatura), que cancela na Asaas na hora.
create or replace function public.mudar_renovacao(p_ligar boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); a public.assinaturas; c public.contratacoes;
begin
  perform public.bf_limite('renovacao', 10, 3600);
  select * into a from public.assinaturas where usuario_id = u for update;
  if a.usuario_id is null or a.situacao <> 'ativa' then perform public.bf_erro('Você não tem assinatura ativa.'); end if;
  if a.asaas_contratacao is not null then
    select * into c from public.contratacoes where id = a.asaas_contratacao;
    if not (coalesce(a.meses_contrato, 0) > 0 and a.contrato_ate > now() and c.tipo in ('assinatura', 'avista') and c.prazo <> 'mensal') then
      perform public.bf_erro('Atualize o app: a renovação desta assinatura muda em Minha assinatura.');
    end if;
  elsif p_ligar and a.forma_pagamento is not null then
    perform public.bf_erro('A cobrança automática já foi cancelada. Para continuar, escolha o plano de novo em Minha assinatura.');
  end if;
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
  v_assunto text; v_prazo timestamptz := now() + interval '15 days'; dentro boolean; prot text; a public.assinaturas;
  v_valor numeric;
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
  if p_tipo in ('arrependimento', 'cancelamento') then
    -- Desistir ou cancelar para a renovação na hora (Decreto 7.962/2013, art. 5º).
    select * into a from public.assinaturas where usuario_id = u for update;
    if p_tipo = 'arrependimento' then
      -- 7 dias depois da primeira cobrança ou do começo de um contrato (CDC art. 49)
      dentro := (a.primeira_cobranca_em is not null and now() <= a.primeira_cobranca_em + interval '7 days')
             or (a.contrato_inicio is not null and now() <= a.contrato_inicio + interval '7 days');
      v_prazo := now() + interval '7 days';
    else
      v_prazo := now() + interval '2 days';
      -- No meio do contrato, o custo de saída fica registrado no pedido (a conta é a do servidor, não a do celular).
      if a.usuario_id is not null then v_valor := bf_privado.custo_saida(a); end if;
    end if;
    if a.asaas_contratacao is not null then
      perform bf_privado.parar_na_asaas(u, 'pedido_' || p_tipo);
    elsif a.renovacao_automatica then
      update public.assinaturas set renovacao_automatica = false, atualizado_em = now() where usuario_id = u;
      perform bf_privado.mudar_assinatura(u, 'cliente', 'pedido_' || p_tipo, a);
    end if;
  elsif p_tipo = 'cobranca' then
    v_prazo := now() + interval '7 days';
  end if;
  prot := bf_privado.nova_solicitacao(u, v_assunto, p_tipo, p_descricao, dentro, v_prazo, v_valor);
  return jsonb_build_object('protocolo', prot, 'prazo', v_prazo, 'dentro_do_prazo', dentro, 'valor', v_valor);
end $$;

-- ---------------------------------------------------------------- 7. o que o app vê
-- Situação da assinatura de quem está logado (só para mostrar; quem decide é o servidor).
-- coberta_por: fazenda em que a pessoa é da equipe (não dona) e que está liberada pelo dono.
create or replace function public.minha_assinatura() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); a public.assinaturas; cob text; c public.contratacoes; ab public.cobrancas; paradas jsonb;
begin
  select * into a from public.assinaturas where usuario_id = u;
  select fz.nome into cob from public.membros m join public.fazendas fz on fz.id = m.fazenda_id
   where m.usuario_id = u and m.papel <> 'dono' and not m.bloqueado and bf_privado.fazenda_liberada(m.fazenda_id)
   order by m.entrou_em limit 1;
  -- Fazendas da pessoa que estão só para ver e baixar (o app trava os lançamentos nelas também no celular).
  select coalesce(jsonb_agg(m.fazenda_id order by m.entrou_em), '[]'::jsonb) into paradas from public.membros m
   where m.usuario_id = u and not bf_privado.fazenda_liberada(m.fazenda_id);
  if a.usuario_id is null then return jsonb_build_object('agora', now(), 'coberta_por', cob, 'fazendas_paradas', paradas); end if;
  select * into c from public.contratacoes where id = a.asaas_contratacao;
  select * into ab from public.cobrancas b where b.usuario_id = u and not b.removida and b.situacao in ('PENDING', 'OVERDUE', 'AWAITING_RISK_ANALYSIS')
     and (b.contratacao is null or b.contratacao = a.asaas_contratacao
          or exists (select 1 from public.contratacoes x where x.id = b.contratacao and x.tipo in ('diferenca', 'saida') and x.encerrada_em is null))
   order by b.vencimento, b.id limit 1;
  return (to_jsonb(a) - 'usuario_id' - 'asaas_cliente' - 'asaas_contratacao' - 'estorno_em')
    || jsonb_build_object('agora', now(), 'coberta_por', cob, 'vale', bf_privado.assinatura_vale(a),
         'custo_saida', bf_privado.custo_saida(a), 'vai_cobrar', bf_privado.vai_cobrar(a),
         'plano_agora', bf_privado.plano_da_assinatura(a, null),
         'pela_asaas', a.asaas_contratacao is not null, 'tem_cadastro', a.asaas_cliente is not null, 'fazendas_paradas', paradas,
         'contratacao', case when c.id is null then null else jsonb_build_object('tipo', c.tipo, 'plano', c.plano, 'prazo', c.prazo,
            'extras', c.extras, 'forma', c.forma, 'valor', c.valor, 'valor_mes', c.valor_mes, 'valor_sem_contrato', c.valor_sem_contrato,
            'primeiro_vencimento', c.primeiro_vencimento, 'contrato_inicio', c.contrato_inicio, 'contrato_ate', c.contrato_ate) end,
         'cobranca_aberta', case when ab.id is null then null else jsonb_build_object('id', ab.id, 'valor', ab.valor, 'vencimento', ab.vencimento,
            'situacao', ab.situacao, 'forma', ab.forma, 'link', ab.link, 'link_boleto', ab.link_boleto,
            'tipo', (select x.tipo from public.contratacoes x where x.id = ab.contratacao)) end);
end $$;

-- Cobranças da pessoa (as 36 mais recentes), para a lista em Minha assinatura.
create or replace function public.minhas_cobrancas() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'valor', b.valor, 'vencimento', b.vencimento, 'situacao', b.situacao,
           'forma', b.forma, 'pago_em', b.pago_em, 'estornado_em', b.estornado_em, 'link', b.link, 'link_boleto', b.link_boleto,
           'tipo', c.tipo, 'plano', c.plano, 'prazo', c.prazo) order by b.vencimento desc, b.id), '[]'::jsonb)
  from (select * from public.cobrancas where usuario_id = public.bf_exigir_login() and not removida order by vencimento desc limit 36) b
  left join public.contratacoes c on c.id = b.contratacao
$$;

-- Tudo o que o servidor guarda sobre a pessoa (LGPD art. 18 e 19). Os dados da fazenda saem pela Cópia de segurança.
-- O "token" do cartão não sai (só serve com a nossa chave na Asaas); o número do cartão nunca passa pelo nosso banco.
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
    'contratacoes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'tipo', c.tipo, 'plano', c.plano, 'prazo', c.prazo, 'extras', c.extras,
                'forma', c.forma, 'valor', c.valor, 'valor_mes', c.valor_mes, 'primeiro_vencimento', c.primeiro_vencimento,
                'contrato_inicio', c.contrato_inicio, 'contrato_ate', c.contrato_ate, 'criada_em', c.criada_em, 'encerrada_em', c.encerrada_em,
                'motivo_fim', c.motivo_fim) order by c.criada_em desc), '[]'::jsonb)
              from public.contratacoes c where c.usuario_id = u),
    'cobrancas', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'valor', b.valor, 'vencimento', b.vencimento, 'situacao', b.situacao,
                'forma', b.forma, 'pago_em', b.pago_em, 'estornado_em', b.estornado_em) order by b.vencimento desc), '[]'::jsonb)
              from public.cobrancas b where b.usuario_id = u),
    'cartao', (select jsonb_build_object('final', k.final, 'bandeira', k.bandeira, 'atualizado_em', k.atualizado_em) from public.cartoes_asaas k where k.usuario_id = u),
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

-- ---------------------------------------------------------------- 8. funções da função "pagamento" (chave de serviço)
-- Tudo o que a função precisa saber da conta para decidir (cobranca.ts, decidir) e cobrar.
create or replace function public.pagamento_conta(p_usuario uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.assinaturas; c public.contratacoes; e text; janela timestamptz;
begin
  select email into e from auth.users where id = p_usuario;
  if e is null then perform public.bf_erro('Conta não encontrada.'); end if;
  select * into a from public.assinaturas where usuario_id = p_usuario;
  select * into c from public.contratacoes where id = a.asaas_contratacao;
  return jsonb_build_object(
    'usuario', p_usuario, 'email', e, 'agora', now(), 'hoje', bf_privado.hoje(),
    'situacao', a.situacao, 'plano', a.plano, 'pessoas_extras', coalesce(a.pessoas_extras, 0), 'valor_mensal', a.valor_mensal,
    'teste_ate', a.teste_ate, 'pago_ate', a.pago_ate, 'meses_contrato', coalesce(a.meses_contrato, 0),
    'contrato_inicio', a.contrato_inicio, 'contrato_ate', a.contrato_ate, 'renovacao_automatica', coalesce(a.renovacao_automatica, false),
    'primeira_cobranca_em', a.primeira_cobranca_em, 'forma_pagamento', a.forma_pagamento,
    'plano_escolhido', a.plano_escolhido, 'prazo_escolhido', a.prazo_escolhido, 'extras_escolhidas', a.extras_escolhidas,
    'asaas_cliente', a.asaas_cliente, 'vale', case when a.usuario_id is null then null else bf_privado.assinatura_vale(a) end,
    'custo_saida', case when a.usuario_id is null then 0 else bf_privado.custo_saida(a) end,
    'contratacao', case when c.id is null then null else to_jsonb(c) - 'usuario_id' end,
    'cartao', (select jsonb_build_object('token', k.token, 'final', k.final, 'bandeira', k.bandeira) from public.cartoes_asaas k where k.usuario_id = p_usuario),
    'abertas', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'contratacao', b.contratacao, 'tipo', x.tipo, 'valor', b.valor,
                 'vencimento', b.vencimento, 'situacao', b.situacao, 'forma', b.forma, 'link', b.link, 'link_boleto', b.link_boleto) order by b.vencimento), '[]'::jsonb)
               from public.cobrancas b left join public.contratacoes x on x.id = b.contratacao
               where b.usuario_id = p_usuario and not b.removida and b.situacao in ('PENDING', 'OVERDUE', 'AWAITING_RISK_ANALYSIS')),
    -- Pagamentos que a desistência devolve: os que cobrem o período de agora para a frente e os dos últimos 8 dias.
    'reembolsaveis', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'forma', b.forma, 'valor', b.valor, 'pago_em', b.pago_em,
                 'contratacao', b.contratacao, 'situacao', b.situacao) order by b.pago_em), '[]'::jsonb)
               from public.cobrancas b where b.usuario_id = p_usuario and b.creditada and not b.estornada
                 and (b.periodo_ate > now() or b.pago_em > now() - interval '8 days')),
    -- Avulsas (diferença, saída) ainda sem pagar e não encerradas: canceladas quando a escolha muda.
    'avulsas_abertas', (select coalesce(jsonb_agg(x.id), '[]'::jsonb) from public.contratacoes x
               where x.usuario_id = p_usuario and x.tipo in ('diferenca', 'avista') and x.encerrada_em is null and x.id is distinct from a.asaas_contratacao
                 and not exists (select 1 from public.cobrancas b where b.contratacao = x.id and b.creditada))
  );
end $$;

create or replace function public.pagamento_cliente(p_usuario uuid, p_cliente text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.assinaturas set asaas_cliente = p_cliente, atualizado_em = now() where usuario_id = p_usuario;
  if not found then perform public.bf_erro('Assinatura não encontrada: aceite os termos primeiro.'); end if;
end $$;

create or replace function public.pagamento_cartao(p_usuario uuid, p_token text, p_final text, p_bandeira text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.cartoes_asaas (usuario_id, token, final, bandeira) values (p_usuario, p_token, p_final, left(p_bandeira, 30))
  on conflict (usuario_id) do update set token = excluded.token, final = excluded.final, bandeira = excluded.bandeira, atualizado_em = now();
  update public.assinaturas set cartao_final = p_final, cartao_bandeira = left(p_bandeira, 30), atualizado_em = now() where usuario_id = p_usuario;
end $$;

-- Nova contratação criada na Asaas (assinatura ou boleto à vista). A anterior fica encerrada; a função cancela na Asaas
-- as que esta devolve em "cancelar".
-- p: id, tipo (assinatura|avista), plano, prazo, extras, forma, valor, valor_mes, valor_sem_contrato, vencimento,
--    contrato (novo|herdar|nenhum), motivo.
create or replace function public.pagamento_configurado(p_usuario uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas; antigas jsonb; herda boolean := (p ->> 'contrato') = 'herdar';
begin
  select * into a from public.assinaturas where usuario_id = p_usuario for update;
  if a.usuario_id is null then perform public.bf_erro('Assinatura não encontrada: aceite os termos primeiro.'); end if;
  if herda and not (a.situacao = 'ativa' and a.meses_contrato > 0 and a.contrato_ate > now()) then herda := false; end if;
  insert into public.contratacoes (id, usuario_id, tipo, plano, prazo, extras, forma, valor, valor_mes, valor_sem_contrato, primeiro_vencimento,
                                   herda_contrato, contrato_inicio, contrato_ate)
  values (p ->> 'id', p_usuario, p ->> 'tipo', p ->> 'plano', p ->> 'prazo', coalesce((p ->> 'extras')::integer, 0), p ->> 'forma',
          (p ->> 'valor')::numeric, (p ->> 'valor_mes')::numeric, nullif(p ->> 'valor_sem_contrato', '')::numeric, (p ->> 'vencimento')::date,
          herda, case when herda then a.contrato_inicio end, case when herda then a.contrato_ate end)
  on conflict (id) do nothing;
  -- A anterior e as avulsas sem pagar saem.
  with sai as (
    update public.contratacoes x set encerrada_em = now(), motivo_fim = coalesce(p ->> 'motivo', 'trocada')
    where x.usuario_id = p_usuario and x.id <> (p ->> 'id') and x.encerrada_em is null
      and (x.id = a.asaas_contratacao or (x.tipo in ('diferenca', 'avista') and not exists (select 1 from public.cobrancas b where b.contratacao = x.id and b.creditada)))
    returning x.id, x.tipo
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'tipo', tipo)), '[]'::jsonb) into antigas from sai;
  update public.assinaturas set asaas_contratacao = p ->> 'id', forma_pagamento = p ->> 'forma',
    plano_escolhido = p ->> 'plano', prazo_escolhido = p ->> 'prazo', extras_escolhidas = coalesce((p ->> 'extras')::integer, 0),
    proxima_cobranca = (p ->> 'vencimento')::date, renovacao_automatica = true, pagamento_configurado_em = now(),
    erro_pagamento = null, pix_automatico = null, atualizado_em = now()
  where usuario_id = p_usuario;
  perform bf_privado.mudar_assinatura(p_usuario, 'cliente', case when a.asaas_contratacao is null then 'configurou_pagamento' else 'mudou_assinatura' end, a);
  return jsonb_build_object('cancelar', antigas);
end $$;

create or replace function public.pagamento_cancelada_na_asaas(p_id text) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.contratacoes set cancelada_na_asaas = true, encerrada_em = coalesce(encerrada_em, now()) where id = p_id
$$;

-- Só o valor das próximas cobranças mudou (plano ou pessoas a menos): vale a partir da próxima cobrança paga.
create or replace function public.pagamento_mudou_valor(p_usuario uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas;
begin
  select * into a from public.assinaturas where usuario_id = p_usuario for update;
  update public.contratacoes set plano = p ->> 'plano', extras = (p ->> 'extras')::integer, valor = (p ->> 'valor')::numeric,
    valor_mes = (p ->> 'valor_mes')::numeric, valor_sem_contrato = nullif(p ->> 'valor_sem_contrato', '')::numeric, valor_asaas_pendente = null
  where id = a.asaas_contratacao;
  update public.assinaturas set plano_escolhido = p ->> 'plano', extras_escolhidas = (p ->> 'extras')::integer, atualizado_em = now()
  where usuario_id = p_usuario;
  perform bf_privado.mudar_assinatura(p_usuario, 'cliente', 'mudou_valor', a);
end $$;

-- Subir de plano no meio do período: grava a cobrança da diferença (p.id = pay_...) ou, se for menos de R$ 5
-- (p.liberar = true, sem p.id), libera na hora. Devolve o valor que a função ainda precisa mandar para a assinatura na Asaas.
create or replace function public.pagamento_diferenca(p_usuario uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas; c public.contratacoes;
begin
  select * into a from public.assinaturas where usuario_id = p_usuario for update;
  select * into c from public.contratacoes where id = a.asaas_contratacao;
  if c.id is null then perform public.bf_erro('Não há assinatura para mudar.'); end if;
  if coalesce((p ->> 'liberar')::boolean, false) then
    update public.assinaturas set plano = p ->> 'plano', pessoas_extras = (p ->> 'extras')::integer, valor_mensal = (p ->> 'valor_mes')::numeric,
      valor_sem_contrato = case when meses_contrato > 0 then nullif(p ->> 'valor_sem_contrato', '')::numeric end,
      plano_escolhido = p ->> 'plano', extras_escolhidas = (p ->> 'extras')::integer, atualizado_em = now()
    where usuario_id = p_usuario;
    update public.contratacoes set plano = p ->> 'plano', extras = (p ->> 'extras')::integer, valor_mes = (p ->> 'valor_mes')::numeric,
      valor = case when tipo = 'assinatura' then (p ->> 'valor_mes')::numeric else valor end,
      valor_sem_contrato = nullif(p ->> 'valor_sem_contrato', '')::numeric,
      valor_asaas_pendente = case when tipo = 'assinatura' then (p ->> 'valor_mes')::numeric end
    where id = c.id;
    perform bf_privado.mudar_assinatura(p_usuario, 'cliente', 'subiu_plano', a);
    perform bf_privado.ajustar_fazendas(p_usuario);
    return jsonb_build_object('mandar_valor', case when c.tipo = 'assinatura' then jsonb_build_object('id', c.id, 'valor', (p ->> 'valor_mes')::numeric) end);
  end if;
  insert into public.contratacoes (id, usuario_id, tipo, plano, prazo, extras, forma, valor, valor_mes, valor_sem_contrato, primeiro_vencimento,
                                   principal, plano_antes, extras_antes, valor_mes_antes)
  values (p ->> 'id', p_usuario, 'diferenca', p ->> 'plano', c.prazo, (p ->> 'extras')::integer, p ->> 'forma', (p ->> 'valor')::numeric,
          (p ->> 'valor_mes')::numeric, nullif(p ->> 'valor_sem_contrato', '')::numeric, (p ->> 'vencimento')::date,
          c.id, a.plano, a.pessoas_extras, a.valor_mensal)
  on conflict (id) do nothing;
  perform bf_privado.mudar_assinatura(p_usuario, 'cliente', 'pediu_subir_plano', a);
  return jsonb_build_object('mandar_valor', null);
end $$;

create or replace function public.pagamento_valor_enviado(p_id text, p_valor numeric) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.contratacoes set valor_asaas_pendente = null where id = p_id and valor_asaas_pendente = p_valor
$$;

-- Libera o período pago (ou o plano da diferença). Chamada com a linha da assinatura já trancada.
create or replace function bf_privado.creditar(u uuid, b public.cobrancas, c public.contratacoes) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  a public.assinaturas; pc public.contratacoes; n integer; meses integer; ini timestamptz; fim timestamptz; mandar jsonb;
begin
  select * into a from public.assinaturas where usuario_id = u;
  if a.usuario_id is null then return null; end if; -- conta apagada: a cobrança fica registrada
  if c.tipo = 'saida' then
    update public.cobrancas set creditada = true where id = b.id;
    return null;
  end if;
  if a.situacao = 'cortesia' and a.asaas_contratacao is distinct from c.id then
    -- a Asaas cobrou antes de a tarefa diária cancelar a cobrança de quem ganhou cortesia: a cortesia continua e o
    -- pagamento fica registrado (devolver à mão).
    update public.cobrancas set creditada = true, estornada = false where id = b.id;
    perform bf_privado.mudar_assinatura(u, 'servidor', 'pagou_na_cortesia', a);
    return null;
  end if;
  if c.tipo = 'diferenca' then
    select * into pc from public.contratacoes where id = c.principal;
    update public.assinaturas set plano = c.plano, pessoas_extras = c.extras, valor_mensal = c.valor_mes,
      valor_sem_contrato = case when meses_contrato > 0 then c.valor_sem_contrato else valor_sem_contrato end,
      plano_escolhido = c.plano, extras_escolhidas = c.extras, erro_pagamento = null, estorno_em = null, atualizado_em = now()
    where usuario_id = u;
    if pc.id is not null then
      update public.contratacoes set plano = c.plano, extras = c.extras, valor_mes = c.valor_mes, valor_sem_contrato = c.valor_sem_contrato,
        valor = case when tipo = 'assinatura' then c.valor_mes else valor end,
        valor_asaas_pendente = case when tipo = 'assinatura' and encerrada_em is null then c.valor_mes end
      where id = pc.id;
      if pc.tipo = 'assinatura' and pc.encerrada_em is null then mandar := jsonb_build_object('id', pc.id, 'valor', c.valor_mes); end if;
    end if;
    update public.cobrancas set creditada = true, estornada = false, periodo_ate = a.pago_ate where id = b.id;
    perform bf_privado.mudar_assinatura(u, 'servidor', 'pagou_diferenca', a);
    perform bf_privado.ajustar_fazendas(u);
    return mandar;
  end if;
  n := case c.prazo when 'm12' then 12 when 'm24' then 24 else 0 end;
  meses := case when c.tipo = 'avista' then n else 1 end;
  ini := bf_privado.inicio_do_dia(b.vencimento);
  fim := bf_privado.inicio_do_dia((b.vencimento + make_interval(months => meses))::date);
  if n > 0 and c.contrato_inicio is null then
    -- contrato novo: começa nesta cobrança
    update public.contratacoes set contrato_inicio = ini, contrato_ate = bf_privado.inicio_do_dia((b.vencimento + make_interval(months => n))::date)
    where id = c.id returning * into c;
  end if;
  update public.assinaturas set
    situacao = 'ativa',
    plano = c.plano, pessoas_extras = c.extras, valor_mensal = c.valor_mes,
    pago_ate = case when situacao = 'ativa' and pago_ate is not null and pago_ate > fim then pago_ate else fim end,
    primeira_cobranca_em = case when situacao <> 'ativa' or primeira_cobranca_em is null then now() else primeira_cobranca_em end,
    meses_contrato = n,
    contrato_inicio = case when n > 0 then c.contrato_inicio end,
    contrato_ate = case when n > 0 then c.contrato_ate end,
    valor_sem_contrato = case when n > 0 then c.valor_sem_contrato end,
    renovacao_automatica = (asaas_contratacao is not distinct from c.id),
    proxima_cobranca = case when asaas_contratacao is not distinct from c.id and c.tipo = 'assinatura' then (b.vencimento + interval '1 month')::date
                            when asaas_contratacao is not distinct from c.id then null else proxima_cobranca end,
    erro_pagamento = null, estorno_em = null, atualizado_em = now()
  where usuario_id = u;
  update public.cobrancas set creditada = true, estornada = false, periodo_ate = fim where id = b.id;
  perform bf_privado.mudar_assinatura(u, 'servidor', case when a.situacao = 'ativa' then 'pagou' else 'primeiro_pagamento' end, a);
  perform bf_privado.ajustar_fazendas(u);
  return null;
end $$;

-- Desfaz um pagamento estornado ou contestado.
create or replace function bf_privado.desfazer(u uuid, b public.cobrancas, c public.contratacoes) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas; pc public.contratacoes; mandar jsonb;
begin
  select * into a from public.assinaturas where usuario_id = u;
  update public.cobrancas set estornada = true, estornado_em = coalesce(estornado_em, now()) where id = b.id;
  if a.usuario_id is null or c.tipo = 'saida' then return null; end if;
  if c.tipo = 'diferenca' then
    if a.plano is not distinct from c.plano and a.pessoas_extras is not distinct from c.extras and c.plano_antes is not null then
      update public.assinaturas set plano = c.plano_antes, pessoas_extras = coalesce(c.extras_antes, 0), valor_mensal = c.valor_mes_antes,
        plano_escolhido = c.plano_antes, extras_escolhidas = coalesce(c.extras_antes, 0), atualizado_em = now()
      where usuario_id = u;
      select * into pc from public.contratacoes where id = c.principal;
      if pc.id is not null and pc.plano = c.plano and pc.extras = c.extras and c.valor_mes_antes is not null then
        update public.contratacoes set plano = c.plano_antes, extras = coalesce(c.extras_antes, 0), valor_mes = c.valor_mes_antes,
          valor = case when tipo = 'assinatura' then c.valor_mes_antes else valor end,
          valor_asaas_pendente = case when tipo = 'assinatura' and encerrada_em is null then c.valor_mes_antes end
        where id = pc.id;
        if pc.tipo = 'assinatura' and pc.encerrada_em is null then mandar := jsonb_build_object('id', pc.id, 'valor', c.valor_mes_antes); end if;
      end if;
    end if;
  else
    update public.assinaturas set pago_ate = least(coalesce(pago_ate, bf_privado.inicio_do_dia(b.vencimento)), bf_privado.inicio_do_dia(b.vencimento)),
      estorno_em = now(), atualizado_em = now()
    where usuario_id = u and situacao = 'ativa';
  end if;
  perform bf_privado.mudar_assinatura(u, 'servidor', 'estorno', a);
  perform bf_privado.ajustar_fazendas(u);
  return mandar;
end $$;

-- Estado atual de uma cobrança, como a Asaas devolveu (a função sempre busca na Asaas antes de chamar).
-- p: id, assinatura (sub_ ou nulo), cliente, valor, valor_liquido, forma, vencimento, situacao, removida, pago_em, link,
--    link_boleto, evento (o aviso que trouxe, se houver).
create or replace function public.pagamento_cobranca(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.contratacoes; a public.assinaturas; b public.cobrancas; antes public.cobrancas; u uuid; sit text := p ->> 'situacao';
  paga boolean; desfeita boolean; mandar jsonb; creditou boolean := false;
begin
  select * into c from public.contratacoes where id = coalesce(nullif(p ->> 'assinatura', ''), p ->> 'id');
  if c.id is null then return jsonb_build_object('ignorada', 'contratação desconhecida'); end if;
  u := c.usuario_id;
  select * into a from public.assinaturas where usuario_id = u for update;
  if a.asaas_cliente is not null and p ->> 'cliente' is distinct from a.asaas_cliente then
    return jsonb_build_object('ignorada', 'cliente diferente');
  end if;
  select * into antes from public.cobrancas where id = p ->> 'id';
  insert into public.cobrancas as x (id, usuario_id, contratacao, forma, valor, valor_liquido, vencimento, situacao, removida, pago_em, link, link_boleto,
                                     conta_apagada_em)
  values (p ->> 'id', u, c.id, p ->> 'forma', (p ->> 'valor')::numeric, nullif(p ->> 'valor_liquido', '')::numeric, (p ->> 'vencimento')::date, sit,
          coalesce((p ->> 'removida')::boolean, false), nullif(p ->> 'pago_em', '')::timestamptz, nullif(p ->> 'link', ''), nullif(p ->> 'link_boleto', ''),
          c.conta_apagada_em)
  on conflict (id) do update set forma = excluded.forma, valor = excluded.valor, valor_liquido = excluded.valor_liquido,
    vencimento = excluded.vencimento, situacao = excluded.situacao, removida = excluded.removida,
    pago_em = coalesce(excluded.pago_em, x.pago_em), link = coalesce(excluded.link, x.link), link_boleto = coalesce(excluded.link_boleto, x.link_boleto),
    atualizado_em = now()
  returning * into b;
  paga := sit = any (array['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH', 'DUNNING_RECEIVED']) and not b.removida;
  desfeita := sit = any (array['REFUNDED', 'REFUND_REQUESTED', 'REFUND_IN_PROGRESS', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL']);
  if paga and (not b.creditada or b.estornada) then
    mandar := bf_privado.creditar(u, b, c);
    creditou := true;
  elsif desfeita and b.creditada and not b.estornada then
    mandar := bf_privado.desfazer(u, b, c);
  end if;
  -- Atraso e erro do cartão (para o app mostrar e a pessoa resolver).
  if a.usuario_id is not null then
    update public.assinaturas s set
      em_atraso_desde = (select min(o.vencimento) from public.cobrancas o join public.contratacoes oc on oc.id = o.contratacao
                          where o.usuario_id = u and o.situacao = 'OVERDUE' and not o.removida
                            and (oc.id = s.asaas_contratacao or (oc.tipo in ('diferenca', 'saida') and oc.encerrada_em is null))),
      erro_pagamento = case
        when creditou then null
        when p ->> 'evento' in ('PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS') and c.id = s.asaas_contratacao
          then 'O cartão não aceitou a cobrança de ' || to_char(b.vencimento, 'DD/MM') || '. Troque o cartão ou pague de outro jeito.'
        else s.erro_pagamento end,
      atualizado_em = now()
    where s.usuario_id = u;
  end if;
  return jsonb_build_object('usuario', u, 'creditou', creditou, 'mandar_valor', mandar,
    'era', antes.situacao, 'agora', sit);
end $$;

-- A assinatura mudou na Asaas (removida ou parada pelo painel da Asaas, por exemplo).
create or replace function public.pagamento_assinatura_asaas(p_id text, p_status text, p_removida boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.contratacoes; a public.assinaturas;
begin
  select * into c from public.contratacoes where id = p_id;
  if c.id is null or not (coalesce(p_removida, false) or p_status in ('INACTIVE', 'EXPIRED')) then return; end if;
  update public.contratacoes set encerrada_em = coalesce(encerrada_em, now()), motivo_fim = coalesce(motivo_fim, 'parada_na_asaas'), cancelada_na_asaas = true
  where id = p_id;
  select * into a from public.assinaturas where usuario_id = c.usuario_id for update;
  if a.asaas_contratacao = p_id then
    update public.assinaturas set asaas_contratacao = null, renovacao_automatica = false, proxima_cobranca = null, pix_automatico = null, atualizado_em = now()
    where usuario_id = c.usuario_id;
    perform bf_privado.mudar_assinatura(c.usuario_id, 'servidor', 'parada_na_asaas', a);
  end if;
end $$;

-- Pix Automático: situação da autorização da assinatura (CREATED, ACTIVE, CANCELLED, EXPIRED, REFUSED).
create or replace function public.pagamento_pix(p_assinatura text, p_status text) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.assinaturas set pix_automatico = p_status, atualizado_em = now()
  where asaas_contratacao = p_assinatura and p_status in ('CREATED', 'ACTIVE', 'CANCELLED', 'EXPIRED', 'REFUSED')
$$;

-- Cancelamento pela função (renovação desligada, saída do contrato ou conta sendo apagada): a Asaas já cancelou.
-- p: tipo (cancelamento|conta), custo (valor da saída cobrado, ou nulo), saida (id da cobrança da saída, se houver),
--    forma, avista (contrato pago à vista: o pedido fica aberto para devolver os meses que faltam), descricao.
create or replace function public.pagamento_cancelado(p_usuario uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  a public.assinaturas; prot text; custo numeric := nullif(p ->> 'custo', '')::numeric; fim text;
  avista boolean := coalesce((p ->> 'avista')::boolean, false); resposta text;
begin
  select * into a from public.assinaturas where usuario_id = p_usuario for update;
  if a.usuario_id is null then return jsonb_build_object('protocolo', null); end if;
  update public.contratacoes set encerrada_em = coalesce(encerrada_em, now()), motivo_fim = coalesce(motivo_fim, 'cliente_cancelou'), cancelada_na_asaas = true
  where usuario_id = p_usuario and encerrada_em is null and tipo in ('assinatura', 'avista')
    and (id = a.asaas_contratacao or not exists (select 1 from public.cobrancas b where b.contratacao = contratacoes.id and b.creditada));
  if p ->> 'saida' is not null then
    insert into public.contratacoes (id, usuario_id, tipo, plano, prazo, extras, forma, valor, valor_mes, primeiro_vencimento)
    values (p ->> 'saida', p_usuario, 'saida', coalesce(a.plano, 'basico'), 'mensal', 0, p ->> 'forma', custo, 0, bf_privado.hoje())
    on conflict (id) do nothing;
  end if;
  update public.assinaturas set asaas_contratacao = null, renovacao_automatica = false, proxima_cobranca = null, pix_automatico = null,
    erro_pagamento = null, atualizado_em = now()
  where usuario_id = p_usuario;
  perform bf_privado.mudar_assinatura(p_usuario, 'cliente', 'cancelou_' || coalesce(p ->> 'tipo', 'cancelamento'), a);
  if coalesce(p ->> 'tipo', 'cancelamento') = 'cancelamento' then
    fim := case when a.situacao = 'ativa' and a.pago_ate > now() then to_char(a.pago_ate at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')
                when a.situacao = 'teste' and a.teste_ate > now() then to_char(a.teste_ate at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') end;
    if avista then
      resposta := null; -- o Luiz responde: devolve os meses inteiros que faltam, descontado o custo de saída
    elsif a.situacao = 'teste' then
      resposta := 'Cobrança cancelada: nada será cobrado no fim do teste grátis.' || case when fim is not null then ' O teste vai até ' || fim || '.' else '' end;
    else
      resposta := 'Renovação cancelada na hora: nenhuma cobrança nova será feita.'
        || case when fim is not null then ' Você usa o app até ' || fim || '.' else '' end
        || case when custo > 0 then ' Custo de saída do contrato: R$ ' || replace(to_char(custo, 'FM999990.00'), '.', ',') || '.' else '' end;
    end if;
    prot := bf_privado.nova_solicitacao(p_usuario, 'assinatura', 'cancelamento',
      case when avista then 'Contrato pago à vista: devolver os meses inteiros que faltam, descontado o custo de saída. ' else '' end || coalesce(p ->> 'descricao', ''),
      null, now() + interval '2 days', custo, case when avista then 'aberta' else 'respondida' end, resposta);
  end if;
  return jsonb_build_object('protocolo', prot);
end $$;

-- Desistência em 7 dias (CDC art. 49): a assinatura acaba na hora e o que foi pago é devolvido.
-- p: reembolsos [{id, valor, forma, como: estornado|link|falhou, link}], descricao.
create or replace function public.pagamento_desistencia(p_usuario uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assinaturas; prot text; r jsonb; texto text := ''; pendente boolean := false; total numeric := 0;
begin
  select * into a from public.assinaturas where usuario_id = p_usuario for update;
  if a.usuario_id is null then perform public.bf_erro('Assinatura não encontrada.'); end if;
  for r in select * from jsonb_array_elements(coalesce(p -> 'reembolsos', '[]'::jsonb)) loop
    total := total + coalesce((r ->> 'valor')::numeric, 0);
    if r ->> 'como' = 'estornado' then
      update public.cobrancas set estornado_em = coalesce(estornado_em, now()) where id = r ->> 'id';
    else
      pendente := true;
      texto := texto || case when r ->> 'como' = 'link' then ' Para devolver o boleto, informe sua conta pelo link enviado.' else ' Um reembolso será feito à mão em até 7 dias.' end;
    end if;
  end loop;
  update public.contratacoes set encerrada_em = coalesce(encerrada_em, now()), motivo_fim = coalesce(motivo_fim, 'desistencia'), cancelada_na_asaas = true
  where usuario_id = p_usuario and encerrada_em is null;
  update public.assinaturas set situacao = 'encerrada', pago_ate = least(coalesce(pago_ate, now()), now()), renovacao_automatica = false,
    asaas_contratacao = null, proxima_cobranca = null, pix_automatico = null, erro_pagamento = null, atualizado_em = now()
  where usuario_id = p_usuario;
  perform bf_privado.mudar_assinatura(p_usuario, 'cliente', 'desistiu', a);
  perform bf_privado.ajustar_fazendas(p_usuario);
  prot := bf_privado.nova_solicitacao(p_usuario, 'assinatura', 'arrependimento', coalesce(p ->> 'descricao', ''), true, now() + interval '7 days',
    total, case when pendente then 'em_andamento' else 'respondida' end,
    'Desistência registrada: a assinatura acabou e nada mais será cobrado. Devolução de R$ ' || replace(to_char(total, 'FM999990.00'), '.', ',')
      || case when pendente then '.' || texto else ' pedida à Asaas na hora (no cartão, aparece na fatura em até 2 faturas; no Pix, volta para a conta).' end);
  return jsonb_build_object('protocolo', prot, 'total', total, 'pendente', pendente);
end $$;

-- Limite de tentativas (cartão e pedidos de pagamento), por pessoa ou para o sistema todo (chave zero).
-- Devolve false quando passou do limite (a função responde "muitas tentativas"). Freia quem tenta testar cartões roubados.
create or replace function public.pagamento_limite(p_chave uuid, p_tipo text, p_maximo integer, p_segundos integer) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare j timestamptz := to_timestamp(floor(extract(epoch from now()) / p_segundos) * p_segundos); c integer;
begin
  insert into public.limites as l (usuario_id, tipo, janela, contagem) values (p_chave, 'pg_' || left(p_tipo, 30), j, 1)
  on conflict on constraint limites_pkey do update set contagem = l.contagem + 1
  returning l.contagem into c;
  if c = 1 then delete from public.limites l where l.usuario_id = p_chave and l.tipo = 'pg_' || left(p_tipo, 30) and l.janela < j; end if;
  return c <= p_maximo;
end $$;

create or replace function public.pagamento_tentativa_cartao(p_id text) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.cobrancas set tentativas_cartao = tentativas_cartao + 1, ultima_tentativa = now() where id = p_id
$$;

-- Avisos da Asaas: grava (devolve true se ainda precisa tratar), marca feito ou erro.
create or replace function public.pagamento_evento_novo(p_id text, p_evento text, p_tipo text, p_objeto text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare feito timestamptz;
begin
  insert into public.eventos_asaas (id, evento, tipo_objeto, objeto) values (left(p_id, 100), left(p_evento, 80),
    case when p_tipo in ('payment', 'subscription', 'authorization', 'paymentInstruction') then p_tipo else 'outro' end, left(p_objeto, 100))
  on conflict (id) do nothing;
  select processado_em into feito from public.eventos_asaas where id = left(p_id, 100);
  return feito is null;
end $$;

create or replace function public.pagamento_evento_feito(p_id text, p_erro text default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.eventos_asaas set processado_em = case when p_erro is null then now() end, erro = left(p_erro, 500), tentativas = tentativas + 1
  where id = left(p_id, 100)
$$;

-- Avisos de fim do teste e de cobrança que ainda não foram por e-mail, com o que a mensagem precisa dizer.
create or replace function public.pagamento_avisos() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('usuario', v.usuario_id, 'email', v.email, 'tipo', v.tipo, 'referencia', v.referencia,
           'plano', coalesce(c.plano, a.plano_escolhido), 'prazo', coalesce(c.prazo, a.prazo_escolhido), 'forma', coalesce(c.forma, a.forma_pagamento),
           'valor', coalesce(c.valor, a.valor_mensal), 'tipo_contratacao', c.tipo, 'pela_asaas', a.asaas_contratacao is not null,
           'valor_depois', c.valor_sem_contrato, 'renovacao', a.renovacao_automatica,
           -- Pix e boleto: o link da cobrança em aberto (página da Asaas com o boleto ou o QR Code do Pix) vai no e-mail.
           'link', (select b.link from public.cobrancas b
                     where b.usuario_id = v.usuario_id and b.contratacao = a.asaas_contratacao and b.forma in ('pix', 'boleto')
                       and b.situacao in ('PENDING', 'OVERDUE') and not b.removida
                     order by b.vencimento limit 1))), '[]'::jsonb)
  from public.avisos_para_enviar('email') v
  join public.assinaturas a on a.usuario_id = v.usuario_id
  left join public.contratacoes c on c.id = a.asaas_contratacao
  -- Quem é da equipe de uma fazenda liberada e não cadastrou pagamento não paga nada: não recebe o aviso do fim do teste.
  where not (v.tipo = 'fim_teste' and a.asaas_contratacao is null
             and exists (select 1 from public.membros m where m.usuario_id = v.usuario_id and m.papel <> 'dono' and not m.bloqueado
                           and bf_privado.fazenda_liberada(m.fazenda_id)))
$$;

-- Fim do contrato: a função já mudou o valor na Asaas para o mês a mês.
create or replace function public.pagamento_fim_contrato(p_id text, p_valor numeric) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.contratacoes set prazo = 'mensal', valor = p_valor, valor_mes = p_valor, valor_asaas_pendente = null where id = p_id and tipo = 'assinatura'
$$;

-- Contrato que termina sem renovar (a pessoa desligou a renovação): encerra aqui; a função cancela na Asaas em seguida
-- (se falhar, a lista 'cancelar' da tarefa diária tenta de novo).
create or replace function public.pagamento_parar_no_fim(p_id text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid;
begin
  select a.usuario_id into u from public.assinaturas a where a.asaas_contratacao = p_id and not a.renovacao_automatica;
  if u is null then return; end if;
  perform bf_privado.parar_na_asaas(u, 'fim_do_contrato_sem_renovar');
end $$;

-- O que a tarefa diária da função precisa fazer.
create or replace function public.pagamento_tarefas() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    -- contrato de parcelas no fim, com as parcelas pagas: as próximas cobranças passam ao preço mês a mês (Termos, item 3)
    'fim_contrato', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'usuario', c.usuario_id, 'valor', c.valor_sem_contrato)), '[]'::jsonb)
       from public.contratacoes c join public.assinaturas a on a.asaas_contratacao = c.id
       where c.tipo = 'assinatura' and c.prazo <> 'mensal' and c.contrato_ate is not null and c.valor_sem_contrato is not null
         and c.contrato_ate <= now() + interval '35 days' and a.pago_ate >= c.contrato_ate - interval '1 day' and a.renovacao_automatica),
    -- contrato com a renovação desligada: depois da última parcela paga (ou do fim do contrato à vista), para na Asaas
    'parar_fim', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'tipo', c.tipo)), '[]'::jsonb)
       from public.contratacoes c join public.assinaturas a on a.asaas_contratacao = c.id
       where not a.renovacao_automatica and c.contrato_ate is not null and c.prazo <> 'mensal'
         and ((c.tipo = 'assinatura' and a.pago_ate >= c.contrato_ate - interval '1 day') or (c.tipo = 'avista' and c.contrato_ate <= now()))),
    -- boleto à vista no fim: continua mês a mês no boleto (a pessoa pode escolher outra coisa antes)
    'renovar_avista', (select coalesce(jsonb_agg(jsonb_build_object('usuario', c.usuario_id, 'plano', c.plano, 'extras', c.extras,
         'vencimento', (c.contrato_ate at time zone 'America/Sao_Paulo')::date)), '[]'::jsonb)
       from public.contratacoes c join public.assinaturas a on a.asaas_contratacao = c.id
       where c.tipo = 'avista' and c.contrato_ate is not null and a.renovacao_automatica
         and c.contrato_ate <= now() + interval '20 days' and c.contrato_ate > now() - interval '10 days'),
    -- contratações encerradas que ainda não foram canceladas na Asaas (e as de contas apagadas)
    'cancelar', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'tipo', c.tipo,
         'paga', exists (select 1 from public.cobrancas b where b.contratacao = c.id and b.creditada))), '[]'::jsonb)
       from (select * from public.contratacoes c where not c.cancelada_na_asaas
               and (c.encerrada_em is not null or c.conta_apagada_em is not null) order by c.criada_em limit 100) c),
    -- valores ainda não mandados à Asaas
    'valores', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'valor', c.valor_asaas_pendente)), '[]'::jsonb)
       from public.contratacoes c where c.valor_asaas_pendente is not null and c.encerrada_em is null and c.tipo = 'assinatura'),
    -- avisos da Asaas que não foram tratados (refaz buscando o estado atual na Asaas)
    'eventos', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'evento', e.evento, 'tipo', e.tipo_objeto, 'objeto', e.objeto)), '[]'::jsonb)
       from (select * from public.eventos_asaas e where e.processado_em is null and e.recebido_em < now() - interval '5 minutes'
               and e.tentativas < 8 order by e.recebido_em limit 100) e),
    -- cobranças em aberto vencendo: confere na Asaas (se algum aviso se perdeu)
    'conferir', (select coalesce(jsonb_agg(b.id), '[]'::jsonb)
       from (select b.id from public.cobrancas b where b.situacao in ('PENDING', 'OVERDUE', 'AWAITING_RISK_ANALYSIS') and not b.removida
               and b.vencimento <= bf_privado.hoje() + 1 and b.atualizado_em < now() - interval '12 hours' and b.vencimento > bf_privado.hoje() - 60
             order by b.vencimento limit 200) b),
    -- cartão recusado: tenta de novo 1 e 4 dias depois do vencimento (Termos, item 5)
    'tentar_cartao', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'usuario', b.usuario_id, 'token', k.token)), '[]'::jsonb)
       from public.cobrancas b join public.contratacoes c on c.id = b.contratacao join public.assinaturas a on a.asaas_contratacao = c.id
       join public.cartoes_asaas k on k.usuario_id = b.usuario_id
       where b.situacao = 'OVERDUE' and not b.removida and b.forma = 'cartao' and b.tentativas_cartao < 2
         and b.vencimento between bf_privado.hoje() - 9 and bf_privado.hoje() - 1
         and (b.ultima_tentativa is null or b.ultima_tentativa < now() - interval '60 hours'))
  )
$$;

-- ---------------------------------------------------------------- 9. conta apagada e limpeza
create or replace function public.bf_conta_apagada() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.aceites set conta_apagada_em = now() where usuario_id = old.id and conta_apagada_em is null;
  update public.solicitacoes set conta_apagada_em = now() where usuario_id = old.id and conta_apagada_em is null;
  update public.contratacoes set conta_apagada_em = now(), encerrada_em = coalesce(encerrada_em, now()), motivo_fim = coalesce(motivo_fim, 'conta_apagada')
   where usuario_id = old.id and conta_apagada_em is null;
  update public.cobrancas set conta_apagada_em = now() where usuario_id = old.id and conta_apagada_em is null;
  return old;
end $$;

-- Limpeza: registros de acesso com mais de 6 meses; aceites, pedidos e cobranças de contas apagadas há mais de 5 anos;
-- avisos da Asaas já tratados com mais de 1 ano. Rode de vez em quando no SQL Editor: select public.apagar_registros_vencidos();
create or replace function public.apagar_registros_vencidos() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n1 integer; n2 integer; n3 integer; n4 integer; n5 integer; n6 integer;
begin
  delete from public.acessos where em < now() - interval '6 months 7 days';
  get diagnostics n1 = row_count;
  delete from public.aceites where conta_apagada_em < now() - interval '5 years';
  get diagnostics n2 = row_count;
  delete from public.solicitacoes where conta_apagada_em < now() - interval '5 years';
  get diagnostics n3 = row_count;
  delete from public.cobrancas where conta_apagada_em < now() - interval '5 years';
  get diagnostics n4 = row_count;
  delete from public.contratacoes where conta_apagada_em < now() - interval '5 years';
  get diagnostics n5 = row_count;
  delete from public.eventos_asaas where processado_em < now() - interval '1 year';
  get diagnostics n6 = row_count;
  return jsonb_build_object('acessos', n1, 'aceites', n2, 'solicitacoes', n3, 'cobrancas', n4, 'contratacoes', n5, 'eventos_asaas', n6);
end $$;

-- GERADO por src/legal/legal.test.ts a partir de src/legal/*.md. Não edite à mão: rode `npm run gerar-legais`.
-- INICIO VERSAO LEGAL
insert into public.versoes_legais (versao, vigente_desde, documentos) values
  ('2026-12-21', '2026-12-21 00:00:00-03', '{"termos-de-uso":"b04060acbb4f8cde12b9cf3c4ecd1ffe04d19055c2964d2243f4a8e164ae5c84","termos-de-servico":"f6f8efcf4d25df36f30541ff44b6e2997510b6d0e8c6237691ffcf367d7b81fe","privacidade":"a9bd89e7ecca5d6960e676b3959ccaaaa20866fdf1b79b4cb94803b958c7d539","reembolso":"73eb115bb25be24d90ac3809a8fe408385a73593746ee26b6cae137a760db993","cookies":"4dcf19d2394f6d0abdafab46cfc835e6b65aaa239f2686c6a58faa7f976b3905","excluir-conta":"608d7910eee5532b060eec5018903192969b772bf2e0a491b5304ddd8be3e5a2"}'::jsonb)
on conflict (versao) do nothing;
-- FIM VERSAO LEGAL

-- ---------------------------------------------------------------- permissões
revoke execute on function bf_privado.hoje(), bf_privado.inicio_do_dia(date), bf_privado.assinatura_vale(public.assinaturas),
  bf_privado.plano_da_assinatura(public.assinaturas, text), bf_privado.plano_efetivo(uuid), bf_privado.fazenda_liberada(uuid),
  bf_privado.ajustar_fazendas(uuid), bf_privado.registros_assinatura(), bf_privado.fazenda_nova_assinatura(),
  bf_privado.nova_solicitacao(uuid, text, text, text, boolean, timestamptz, numeric, text, text), bf_privado.parar_na_asaas(uuid, text),
  bf_privado.creditar(uuid, public.cobrancas, public.contratacoes), bf_privado.desfazer(uuid, public.cobrancas, public.contratacoes)
  from public, anon, authenticated;
revoke execute on function public.pode_usar_foto(uuid), public.pode_usar_consultor(uuid), public.plano_da_fazenda(uuid),
  public.mudar_renovacao(boolean), public.fazer_solicitacao(text, text), public.minha_assinatura(), public.minhas_cobrancas(), public.meus_dados(),
  public.pagamento_conta(uuid), public.pagamento_cliente(uuid, text), public.pagamento_cartao(uuid, text, text, text),
  public.pagamento_configurado(uuid, jsonb), public.pagamento_cancelada_na_asaas(text), public.pagamento_mudou_valor(uuid, jsonb),
  public.pagamento_diferenca(uuid, jsonb), public.pagamento_valor_enviado(text, numeric), public.pagamento_cobranca(jsonb),
  public.pagamento_assinatura_asaas(text, text, boolean), public.pagamento_pix(text, text), public.pagamento_cancelado(uuid, jsonb),
  public.pagamento_desistencia(uuid, jsonb), public.pagamento_tentativa_cartao(text), public.pagamento_evento_novo(text, text, text, text),
  public.pagamento_evento_feito(text, text), public.pagamento_avisos(), public.pagamento_fim_contrato(text, numeric), public.pagamento_parar_no_fim(text), public.pagamento_tarefas(),
  public.pagamento_limite(uuid, text, integer, integer), public.bf_conta_apagada(), public.apagar_registros_vencidos(),
  public.definir_assinatura(uuid, text, text, integer, numeric, timestamptz, boolean, timestamptz, timestamptz, integer, numeric, timestamptz)
  from public, anon, authenticated;
grant execute on function public.pode_usar_foto(uuid), public.pode_usar_consultor(uuid), public.plano_da_fazenda(uuid),
  public.mudar_renovacao(boolean), public.fazer_solicitacao(text, text), public.minha_assinatura(), public.minhas_cobrancas(), public.meus_dados()
  to authenticated;
grant execute on function public.pagamento_conta(uuid), public.pagamento_cliente(uuid, text), public.pagamento_cartao(uuid, text, text, text),
  public.pagamento_configurado(uuid, jsonb), public.pagamento_cancelada_na_asaas(text), public.pagamento_mudou_valor(uuid, jsonb),
  public.pagamento_diferenca(uuid, jsonb), public.pagamento_valor_enviado(text, numeric), public.pagamento_cobranca(jsonb),
  public.pagamento_assinatura_asaas(text, text, boolean), public.pagamento_pix(text, text), public.pagamento_cancelado(uuid, jsonb),
  public.pagamento_desistencia(uuid, jsonb), public.pagamento_tentativa_cartao(text), public.pagamento_evento_novo(text, text, text, text),
  public.pagamento_evento_feito(text, text), public.pagamento_avisos(), public.pagamento_fim_contrato(text, numeric), public.pagamento_parar_no_fim(text), public.pagamento_tarefas(),
  public.pagamento_limite(uuid, text, integer, integer), public.apagar_registros_vencidos(),
  public.definir_assinatura(uuid, text, text, integer, numeric, timestamptz, boolean, timestamptz, timestamptz, integer, numeric, timestamptz)
  to service_role;
