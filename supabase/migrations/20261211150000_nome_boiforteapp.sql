-- Novo nome do app: BoiForteApp (pedido do Luiz, 2026-12-11).
--
-- O que esta migração faz:
--   Só troca o nome "BoiForte Consultor" por "BoiForteApp Consultor" nos dois avisos que o servidor mostra
--   quando alguém sem fazenda na nuvem ou fora do plano Pro tenta usar o Consultor (função pode_usar_consultor).
--   As regras (Pro, 20 por pessoa por dia, 600 por fazenda por mês, 3.000 por dia no total) continuam iguais às de
--   20261201120000_consultor.sql. Não mexe em tabela nem em dado; nomes internos (tabelas, funções) não mudam.
--
-- Rode DEPOIS de 20261211120000_entrada_animais.sql (14-entrada-animais.sql). Pode rodar mais de uma vez sem problema.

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
    perform public.bf_erro('Ligue o celular a uma fazenda na nuvem para usar o BoiForteApp Consultor.');
  end if;
  select * into fz from public.fazendas where id = f;
  if fz.plano is distinct from 'pro' then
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

revoke execute on function public.pode_usar_consultor(uuid) from public, anon;
grant execute on function public.pode_usar_consultor(uuid) to authenticated;
