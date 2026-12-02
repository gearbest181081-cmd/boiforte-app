-- WhatsApp do Dono: resumo do dia, resumo da semana e avisos sérios no WhatsApp de quem é dono ou gerente.
--
-- Como funciona:
--   1. No app (Menu > WhatsApp do Dono) a pessoa põe o número e escolhe o que quer receber (salvar_whatsapp).
--   2. O servidor manda um código de 6 números para esse WhatsApp (função "whatsapp" + pedir_codigo_whatsapp)
--      e a pessoa digita no app (confirmar_whatsapp). Assim ninguém cadastra o número de outra pessoa
--      para receber dados da fazenda, nem usa o BoiForte para mandar mensagem a quem não pediu.
--   3. A função "whatsapp", agendada de hora em hora (Cron), pega quem está na hora (whatsapp_da_vez), lê os
--      registros da fazenda no banco (whatsapp_registros), monta o resumo com as mesmas contas do app e manda.
--      O conteúdo vem do banco, não do celular de ninguém.
--
-- Regras:
--   * Só dono e gerente (não pausados) recebem. Saiu da fazenda ou virou vaqueiro/consultor: para de receber.
--   * Ninguém lê a tabela pela API (nem o próprio dono): o app usa meu_whatsapp(), que não mostra o código.
--   * O código vale 10 minutos e 5 tentativas; guardamos só o hash (sha256). Pedido de código: 3 por hora, 8 por dia.
--   * No máximo 5 números por fazenda. Avisos na hora: das 7h às 20h, no máximo 3 por dia, com 2 horas entre eles,
--     e o mesmo aviso só volta depois de 7 dias.
--
-- Depende das migrações anteriores (bf_papel, bf_limite, bf_erro, bf_privado). Pode rodar mais de uma vez.
-- ATENÇÃO: migrações que fazem "revoke execute on all functions" depois desta precisam repetir os grants do fim.

create table if not exists public.whatsapp (
  fazenda_id uuid not null references public.fazendas (id) on delete cascade,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  telefone text not null check (telefone ~ '^55[1-9][0-9][0-9]{8,9}$'),
  diario boolean not null default true,
  semanal boolean not null default true,
  alertas boolean not null default true,
  hora smallint not null default 6 check (hora between 5 and 21),
  dia_semana smallint not null default 1 check (dia_semana between 0 and 6), -- 0 = domingo
  confirmado_em timestamptz,
  codigo_hash text,
  codigo_expira timestamptz,
  codigo_erros smallint not null default 0,
  ultimo_diario date,
  ultimo_semanal date,
  ultimo_alerta timestamptz,
  alertas_dia date,
  alertas_hoje smallint not null default 0,
  avisos_enviados jsonb not null default '{}'::jsonb, -- chave do aviso -> dia em que foi mandado
  falhas smallint not null default 0,
  ultimo_erro text check (char_length(ultimo_erro) <= 300),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  primary key (fazenda_id, usuario_id)
);
alter table public.whatsapp enable row level security;
revoke all on public.whatsapp from anon, authenticated;
-- sem política: ninguém lê nem grava pela API; tudo passa pelas funções abaixo.

-- Saiu da fazenda: para de receber na hora.
create or replace function bf_privado.whatsapp_saiu() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.whatsapp w where w.fazenda_id = old.fazenda_id and w.usuario_id = old.usuario_id;
  return old;
end $$;
drop trigger if exists whatsapp_saiu on public.membros;
create trigger whatsapp_saiu after delete on public.membros for each row execute function bf_privado.whatsapp_saiu();

-- Número do Brasil só com dígitos e 55 na frente (null se não serve). Igual a telefoneWhatsApp em src/resumoDia.ts.
create or replace function public.bf_telefone_whatsapp(t text) returns text language plpgsql immutable as $$
declare n text := ltrim(regexp_replace(coalesce(t, ''), '\D', '', 'g'), '0');
begin
  if length(n) in (10, 11) then n := '55' || n; end if;
  return case when n ~ '^55[1-9][0-9][0-9]{8,9}$' then n end;
end $$;

-- Só dono e gerente (bf_papel já deixa de fora quem está pausado).
create or replace function public.bf_exigir_dono_gerente(f uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); p public.papel := public.bf_papel(f);
begin
  if p is null or p not in ('dono', 'gerente') then perform public.bf_erro('Só o dono ou o gerente recebem o resumo no WhatsApp.'); end if;
  return u;
end $$;

-- O que a pessoa escolheu (sem o código). null = ainda não cadastrou.
create or replace function public.meu_whatsapp(f uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login(); w public.whatsapp;
begin
  select * into w from public.whatsapp x where x.fazenda_id = f and x.usuario_id = u;
  if not found then return null; end if;
  return jsonb_build_object('telefone', w.telefone, 'diario', w.diario, 'semanal', w.semanal, 'alertas', w.alertas, 'hora', w.hora,
    'dia_semana', w.dia_semana, 'confirmado', w.confirmado_em is not null, 'ultimo_diario', w.ultimo_diario, 'ultimo_semanal', w.ultimo_semanal,
    'ultimo_erro', w.ultimo_erro, 'codigo_pendente', w.codigo_hash is not null and w.codigo_expira > now());
end $$;

create or replace function public.salvar_whatsapp(f uuid, p_telefone text, p_diario boolean, p_semanal boolean, p_alertas boolean, p_hora integer, p_dia_semana integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_dono_gerente(f); tel text := public.bf_telefone_whatsapp(p_telefone);
begin
  perform public.bf_limite('whatsapp_salvar', 20, 3600);
  if tel is null then perform public.bf_erro('Confira o número do WhatsApp: DDD e número, ex.: (62) 99999-8888.'); end if;
  if p_hora is null or p_hora not between 5 and 21 then perform public.bf_erro('Escolha um horário entre 5h e 21h.'); end if;
  if p_dia_semana is null or p_dia_semana not between 0 and 6 then perform public.bf_erro('Escolha o dia da semana.'); end if;
  if not exists (select 1 from public.whatsapp x where x.fazenda_id = f and x.usuario_id = u) then
    if (select count(*) from public.whatsapp x where x.fazenda_id = f) >= 5 then
      perform public.bf_erro('Esta fazenda já tem 5 números no WhatsApp. Peça para alguém tirar o dele antes.');
    end if;
    insert into public.whatsapp (fazenda_id, usuario_id, telefone, diario, semanal, alertas, hora, dia_semana)
    values (f, u, tel, coalesce(p_diario, true), coalesce(p_semanal, true), coalesce(p_alertas, true), p_hora, p_dia_semana);
  else
    -- trocou o número: precisa confirmar de novo
    update public.whatsapp w set
      confirmado_em = case when w.telefone = tel then w.confirmado_em end,
      codigo_hash = case when w.telefone = tel then w.codigo_hash end,
      codigo_expira = case when w.telefone = tel then w.codigo_expira end,
      falhas = case when w.telefone = tel then w.falhas else 0 end,
      ultimo_erro = case when w.telefone = tel then w.ultimo_erro end,
      telefone = tel, diario = coalesce(p_diario, true), semanal = coalesce(p_semanal, true), alertas = coalesce(p_alertas, true),
      hora = p_hora, dia_semana = p_dia_semana, atualizado_em = now()
    where w.fazenda_id = f and w.usuario_id = u;
  end if;
  return public.meu_whatsapp(f);
end $$;

-- Parar de receber (pode mesmo pausado ou depois de virar vaqueiro).
create or replace function public.parar_whatsapp(f uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_login();
begin
  delete from public.whatsapp w where w.fazenda_id = f and w.usuario_id = u;
end $$;

-- Pedido de código (a função "whatsapp" chama como a pessoa e depois manda o código). Devolve o número.
create or replace function public.pedir_codigo_whatsapp(f uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_dono_gerente(f); tel text;
begin
  select w.telefone into tel from public.whatsapp w where w.fazenda_id = f and w.usuario_id = u;
  if tel is null then perform public.bf_erro('Salve o número do WhatsApp primeiro.'); end if;
  perform public.bf_limite('whatsapp_codigo', 3, 3600);
  perform public.bf_limite('whatsapp_codigo_dia', 8, 86400);
  return tel;
end $$;

-- Só a função "whatsapp" (service_role): guarda o hash do código que ela vai mandar.
create or replace function public.whatsapp_guardar_codigo(f uuid, u uuid, p_codigo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_codigo !~ '^[0-9]{6}$' then perform public.bf_erro('Código inválido.'); end if;
  update public.whatsapp w set codigo_hash = encode(sha256(convert_to(u::text || ':' || p_codigo, 'UTF8')), 'hex'),
    codigo_expira = now() + interval '10 minutes', codigo_erros = 0, atualizado_em = now()
  where w.fazenda_id = f and w.usuario_id = u;
end $$;

-- A pessoa digita o código que chegou no WhatsApp. Código errado não é erro (para a tentativa contar).
create or replace function public.confirmar_whatsapp(f uuid, p_codigo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_dono_gerente(f); w public.whatsapp; c text := regexp_replace(coalesce(p_codigo, ''), '\D', '', 'g');
begin
  perform public.bf_limite('whatsapp_confirmar', 10, 3600);
  select * into w from public.whatsapp x where x.fazenda_id = f and x.usuario_id = u for update;
  if not found then perform public.bf_erro('Salve o número do WhatsApp primeiro.'); end if;
  if w.codigo_hash is null or w.codigo_expira < now() then
    return jsonb_build_object('ok', false, 'erro', 'Código vencido. Peça outro.');
  end if;
  if length(c) = 6 and encode(sha256(convert_to(u::text || ':' || c, 'UTF8')), 'hex') = w.codigo_hash then
    update public.whatsapp x set confirmado_em = now(), codigo_hash = null, codigo_expira = null, codigo_erros = 0, falhas = 0, ultimo_erro = null, atualizado_em = now()
    where x.fazenda_id = f and x.usuario_id = u;
    return jsonb_build_object('ok', true) || public.meu_whatsapp(f);
  end if;
  update public.whatsapp x set codigo_erros = x.codigo_erros + 1,
    codigo_hash = case when x.codigo_erros + 1 >= 5 then null else x.codigo_hash end
  where x.fazenda_id = f and x.usuario_id = u;
  return jsonb_build_object('ok', false, 'erro', case when w.codigo_erros + 1 >= 5 then 'Código errado 5 vezes. Peça outro.' else 'Código errado. Confira e tente de novo.' end);
end $$;

-- Mandar um resumo agora, para testar (3 por dia). Devolve o número e o nome da fazenda.
drop function if exists public.pedir_teste_whatsapp(uuid);
create function public.pedir_teste_whatsapp(f uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := public.bf_exigir_dono_gerente(f); tel text;
begin
  select w.telefone into tel from public.whatsapp w where w.fazenda_id = f and w.usuario_id = u and w.confirmado_em is not null;
  if tel is null then perform public.bf_erro('Confirme o número com o código primeiro.'); end if;
  perform public.bf_limite('whatsapp_teste', 3, 86400);
  return jsonb_build_object('telefone', tel, 'fazenda', (select x.nome from public.fazendas x where x.id = f));
end $$;

-- ---------------------------------------------------------------- só para a função "whatsapp" (service_role)

-- Quem está na hora. p_hoje/p_hora/p_dia_semana: agora em Brasília (quem calcula é a função).
-- O resumo sai na hora escolhida ou até 3 horas depois (se uma rodada falhar, a próxima manda).
create or replace function public.whatsapp_da_vez(p_hoje date, p_hora integer, p_dia_semana integer)
returns table (fazenda_id uuid, usuario_id uuid, telefone text, fazenda text, diario boolean, semanal boolean, alertas boolean,
               avisos_enviados jsonb, ultimo_alerta timestamptz, alertas_hoje integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select * from (
    select w.fazenda_id, w.usuario_id, w.telefone, f.nome,
      w.diario and p_hora between w.hora and w.hora + 3 and (w.ultimo_diario is null or w.ultimo_diario < p_hoje) as diario,
      w.semanal and w.dia_semana = p_dia_semana and p_hora between w.hora and w.hora + 3 and (w.ultimo_semanal is null or w.ultimo_semanal < p_hoje) as semanal,
      w.alertas and p_hora between 7 and 20
        and (w.alertas_dia is distinct from p_hoje or w.alertas_hoje < 3)
        and (w.ultimo_alerta is null or w.ultimo_alerta < now() - interval '2 hours') as alertas,
      w.avisos_enviados, w.ultimo_alerta, case when w.alertas_dia = p_hoje then w.alertas_hoje else 0 end::integer
    from public.whatsapp w
    join public.fazendas f on f.id = w.fazenda_id
    join public.membros m on m.fazenda_id = w.fazenda_id and m.usuario_id = w.usuario_id
    where w.confirmado_em is not null and w.falhas < 10 and m.papel in ('dono', 'gerente') and not m.bloqueado
  ) x
  where x.diario or x.semanal or x.alertas
  order by x.fazenda_id
$$;

-- Registros que o resumo usa, por tabela, com o gid no lugar do id (as referências entre eles já são gids).
create or replace function public.whatsapp_registros(f uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(t.tabela, t.linhas), '{}'::jsonb) from (
    select r.tabela, jsonb_agg(r.dados || jsonb_build_object('id', r.gid)) as linhas
    from public.registros r
    where r.fazenda_id = f and not r.excluido and r.dados is not null
      and r.tabela in ('lotes', 'pesagens', 'formulas', 'ingredientes', 'fornecimentos', 'movimentos', 'sanidade', 'lembretes', 'anotacoes',
                       'animais', 'grupos', 'vendas', 'reproducao', 'pesosCria', 'desmamas', 'estacoes')
    group by r.tabela
  ) t
$$;

-- Depois de mandar (ou de falhar). p_tipo: diario, semanal, alerta, codigo ou erro.
create or replace function public.whatsapp_marcar(f uuid, u uuid, p_tipo text, p_hoje date, p_avisos jsonb default null, p_erro text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_tipo not in ('diario', 'semanal', 'alerta', 'codigo', 'erro') then perform public.bf_erro('Tipo inválido.'); end if;
  if p_avisos is not null and (jsonb_typeof(p_avisos) <> 'object' or pg_column_size(p_avisos) > 20000) then perform public.bf_erro('Avisos inválidos.'); end if;
  update public.whatsapp w set
    ultimo_diario = case when p_tipo in ('diario', 'semanal') then p_hoje else w.ultimo_diario end,
    ultimo_semanal = case when p_tipo = 'semanal' then p_hoje else w.ultimo_semanal end,
    ultimo_alerta = case when p_tipo = 'alerta' then now() else w.ultimo_alerta end,
    alertas_hoje = case when p_tipo <> 'alerta' then w.alertas_hoje when w.alertas_dia = p_hoje then w.alertas_hoje + 1 else 1 end,
    alertas_dia = case when p_tipo = 'alerta' then p_hoje else w.alertas_dia end,
    avisos_enviados = coalesce(p_avisos, w.avisos_enviados),
    falhas = case when p_tipo = 'erro' then least(w.falhas + 1, 100) else 0 end,
    ultimo_erro = case when p_tipo = 'erro' then left(coalesce(p_erro, 'falhou'), 300) else null end,
    atualizado_em = now()
  where w.fazenda_id = f and w.usuario_id = u;
end $$;

-- ---------------------------------------------------------------- permissões
-- (sem o "revoke ... on all functions" das outras migrações: aqui só se dá permissão às funções novas)
revoke execute on function public.meu_whatsapp(uuid), public.salvar_whatsapp(uuid, text, boolean, boolean, boolean, integer, integer),
  public.parar_whatsapp(uuid), public.pedir_codigo_whatsapp(uuid), public.confirmar_whatsapp(uuid, text), public.pedir_teste_whatsapp(uuid),
  public.whatsapp_guardar_codigo(uuid, uuid, text), public.whatsapp_da_vez(date, integer, integer), public.whatsapp_registros(uuid),
  public.whatsapp_marcar(uuid, uuid, text, date, jsonb, text), public.bf_telefone_whatsapp(text), public.bf_exigir_dono_gerente(uuid),
  bf_privado.whatsapp_saiu() from public, anon, authenticated;
grant execute on function public.meu_whatsapp(uuid), public.salvar_whatsapp(uuid, text, boolean, boolean, boolean, integer, integer),
  public.parar_whatsapp(uuid), public.pedir_codigo_whatsapp(uuid), public.confirmar_whatsapp(uuid, text), public.pedir_teste_whatsapp(uuid)
  to authenticated;
grant execute on function public.whatsapp_guardar_codigo(uuid, uuid, text), public.whatsapp_da_vez(date, integer, integer),
  public.whatsapp_registros(uuid), public.whatsapp_marcar(uuid, uuid, text, date, jsonb, text) to service_role;
