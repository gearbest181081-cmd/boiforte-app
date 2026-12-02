-- BoiForte Consultor: pergunta por voz respondida pela IA, na função "consultor".
-- Quem decide se pode perguntar é o banco (nunca o app):
--   - precisa ser da fazenda (qualquer papel) e a fazenda estar no plano Pro (o Básico não tem IA);
--   - 20 perguntas por pessoa por dia, 600 por fazenda por mês (volta no dia 1º, horário de Brasília)
--     e no máximo 3.000 por dia no sistema todo (proteção de custo).
-- Custo estimado: menos de R$ 0,01 por pergunta; 600 perguntas ≈ R$ 3 por fazenda por mês no pior caso.
--
-- Depende de 20261123150000_foto_por_plano.sql (bf_inicio_mes). Só cria funções novas; não mexe em tabela nem em dado.
-- ATENÇÃO: migrações que fazem "revoke execute on all functions" depois desta precisam repetir o grant do fim.

-- Soma 1 num contador (chave, tipo, janela) e devolve o total. Um UPDATE atômico: dois pedidos juntos não passam do limite.
create or replace function public.bf_contar(p_chave uuid, p_tipo text, p_janela timestamptz) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare c integer;
begin
  insert into public.limites as l (usuario_id, tipo, janela, contagem) values (p_chave, p_tipo, p_janela, 1)
  on conflict on constraint limites_pkey do update set contagem = l.contagem + 1
  returning l.contagem into c;
  if c = 1 then delete from public.limites l where l.usuario_id = p_chave and l.tipo = p_tipo and l.janela < p_janela; end if;
  return c;
end $$;

-- Confere e conta uma pergunta. Devolve quantas a pessoa ainda pode fazer hoje.
create or replace function public.pode_usar_consultor(f uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  u uuid := public.bf_exigir_login();
  fz public.fazendas;
  hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  dia integer; mes integer; total integer;
begin
  -- bf_papel já devolve vazio para quem não é da fazenda ou está pausado.
  if public.bf_papel(f) is null then
    perform public.bf_erro('Ligue o celular a uma fazenda na nuvem para usar o BoiForte Consultor.');
  end if;
  select * into fz from public.fazendas where id = f;
  if fz.plano is distinct from 'pro' then
    perform public.bf_erro('O BoiForte Consultor é do plano Pro. Peça ao dono da fazenda para mudar de plano.');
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

revoke execute on function public.bf_contar(uuid, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.pode_usar_consultor(uuid) from public, anon;
grant execute on function public.pode_usar_consultor(uuid) to authenticated;
