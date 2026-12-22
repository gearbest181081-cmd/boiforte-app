-- Dois celulares enviando ao mesmo tempo (revisão geral pedida pelo Luiz, 2026-12-22).
--
-- O problema: cada registro gravado ganha um número de ordem ("versao") e cada celular lembra até qual número já baixou.
-- O número é pego no meio do envio, mas os outros só enxergam o registro quando o envio termina. Se o celular A pegou o
-- número 100 e ainda estava enviando (internet lenta, muita coisa na fila) quando o celular B pegou o 101 e terminou,
-- um terceiro celular baixava até o 101 e nunca mais pedia o 100. A mudança do celular A ficava certa na nuvem, mas não
-- chegava naquele celular. Testado num Postgres de verdade, com os três celulares.
--
-- A correção: um envio por vez em cada fazenda. Quem chega no meio espera o outro terminar (a fila é só da fazenda;
-- as outras fazendas não esperam). Assim os números sempre aparecem na ordem. O satélite (NDVI) entra na mesma fila.
--
-- O que muda no banco: uma função nova (bf_fila_de_envio) e uma linha a mais em duas funções que já existiam:
--   * enviar_alteracoes: mesmo corpo de 20261125020000_lixeira.sql;
--   * gravar_ndvi: mesmo corpo de 20261124150000_pasto.sql.
-- As linhas novas estão marcadas com "FILA". Nenhuma tabela muda, nenhum dado é mexido, as permissões continuam as mesmas.
--
-- O celular que já tinha perdido alguma mudança por causa disto confere tudo de novo sozinho, uma vez, no app novo
-- (src/nuvem/sinc.ts, "conferência").
--
-- Rode DEPOIS de 20261125020000_lixeira.sql (7-lixeira.sql). Pode rodar antes ou depois da 18 (cobrança), que não mexe
-- nestas funções. Pode rodar mais de uma vez.

-- ---------------------------------------------------------------- a fila
-- Trava só desta transação: solta sozinha quando o envio termina, dê certo ou não.
create or replace function public.bf_fila_de_envio(p_fazenda uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  select pg_advisory_xact_lock(hashtextextended(p_fazenda::text || '/envio', 0))
$$;
revoke execute on function public.bf_fila_de_envio(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 1. enviar_alteracoes
create or replace function public.enviar_alteracoes(f uuid, ops jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  u uuid := public.bf_exigir_login();
  meu public.papel := public.bf_papel(f);
  op jsonb; tab text; g text; acao text;
  antigo public.registros; limpo jsonb; v bigint; san jsonb;
  resposta jsonb := '[]'::jsonb; msg text;
  lx uuid; lx_envio uuid := gen_random_uuid(); -- LIXEIRA: pacote para o que vier sem (app antigo): um por envio
begin
  if meu is null then perform public.bf_erro('Você não faz parte desta fazenda.'); end if;
  if meu = 'consultor' then perform public.bf_erro('Consultor só pode ver os dados.'); end if;
  if ops is null or jsonb_typeof(ops) <> 'array' then perform public.bf_erro('Envio inválido.'); end if;
  if jsonb_array_length(ops) > 500 then perform public.bf_erro('Envio grande demais (máximo de 500 registros por vez).'); end if;
  if octet_length(ops::text) > 4000000 then perform public.bf_erro('Envio grande demais.'); end if;
  perform public.bf_limite('enviar', 120, 60);
  -- FILA: um envio por vez em cada fazenda (o próximo espera este terminar). Ver a explicação no começo do arquivo.
  perform public.bf_fila_de_envio(f);

  for op in select value from jsonb_array_elements(ops) loop
    tab := op->>'tabela'; g := op->>'gid'; acao := op->>'op';
    begin
      if tab is null or not exists (select 1 from public.bf_esquemas e where e.tabela = tab) then perform public.bf_erro('Tabela desconhecida.'); end if;
      if g is null or (tab = 'config' and g !~ '^[A-Za-z][A-Za-z0-9_]{0,39}$')
         or (tab <> 'config' and g !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
        perform public.bf_erro('Identificador inválido.');
      end if;
      if acao not in ('put', 'del') then perform public.bf_erro('Operação inválida.'); end if;
      if meu = 'vaqueiro' and not (tab = any (public.bf_vaqueiro_grava())) then perform public.bf_erro('Seu papel não permite mudar isto.'); end if;

      select * into antigo from public.registros r where r.fazenda_id = f and r.tabela = tab and r.gid = g for update;

      if acao = 'del' then
        if meu = 'vaqueiro' and (tab = 'lotes' or (tab = 'lancamentos' and coalesce(antigo.dados->>'origem', '') <> 'sanidade')) then
          perform public.bf_erro('Seu papel não permite apagar isto.');
        end if;
        if antigo.gid is null or antigo.excluido then
          resposta := resposta || jsonb_build_array(jsonb_build_object('tabela', tab, 'gid', g, 'ok', true, 'versao', coalesce(antigo.versao, 0)));
          continue;
        end if;
        -- LIXEIRA: os dados ficam no registro (só marca como apagado), com o pacote do que foi apagado junto.
        -- "lixeira": false = o próprio app trocou o registro por outro (ex.: a despesa da vacina refeita): os dados
        -- ficam, mas não aparece na lixeira.
        lx := case when op->'lixeira' = 'false'::jsonb then null
                   when coalesce(op->>'lixeira', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   then (op->>'lixeira')::uuid
                   else lx_envio end;
        v := nextval('public.registros_versao');
        update public.registros set excluido = true, lixeira = lx, versao = v, atualizado_em = now(), atualizado_por = u
          where fazenda_id = f and tabela = tab and gid = g;
        insert into public.auditoria (fazenda_id, usuario_id, acao, tabela, gid, antes) values (f, u, 'apagar', tab, g, antigo.dados);
        resposta := resposta || jsonb_build_array(jsonb_build_object('tabela', tab, 'gid', g, 'ok', true, 'versao', v));
        continue;
      end if;

      limpo := public.bf_recalcular(tab, public.bf_validar(tab, op->'dados', f));
      if tab = 'config' and limpo->>'chave' <> g then perform public.bf_erro('Configuração inválida.'); end if;

      if meu = 'vaqueiro' and tab = 'lotes' then
        -- PASTO: além da quantidade de cabeças, o piquete (o vaqueiro leva o gado de um piquete para outro).
        if antigo.gid is null or antigo.excluido or (antigo.dados - 'qtdCabecas' - 'piqueteId') <> (limpo - 'qtdCabecas' - 'piqueteId') then
          perform public.bf_erro('O vaqueiro só pode atualizar a quantidade de cabeças e o piquete do lote.');
        end if;
      end if;
      if meu = 'vaqueiro' and tab = 'lancamentos' then
        if limpo->>'origem' is distinct from 'sanidade' or (antigo.gid is not null and antigo.dados->>'origem' is distinct from 'sanidade') then
          perform public.bf_erro('Seu papel não permite lançar dinheiro.');
        end if;
        -- A4: só a despesa da vacina, com o valor e a data da aplicação gravada no servidor.
        select r.dados into san from public.registros r
          where r.fazenda_id = f and r.tabela = 'sanidade' and r.gid = limpo->>'refId' and not r.excluido;
        if san is null or coalesce((san->>'custo')::numeric, 0) <= 0 then
          perform public.bf_erro('O lançamento da vacina precisa apontar para uma aplicação com custo.');
        end if;
        if limpo->>'tipo' <> 'despesa' or limpo->>'categoria' <> 'sanidade' then
          perform public.bf_erro('Seu papel não permite lançar dinheiro.');
        end if;
        limpo := limpo || jsonb_build_object('valor', round((san->>'custo')::numeric, 2), 'data', san->'data');
      end if;
      if meu = 'vaqueiro' and tab = 'fornecimentos' then
        -- A4: o custo do trato vem do servidor (o celular do vaqueiro não tem os preços).
        -- LIXEIRA: restaurando, fica o custo guardado (antes, só valia o do registro não apagado).
        limpo := limpo || jsonb_build_object('custo',
          case when antigo.gid is not null and antigo.dados ? 'custo' then antigo.dados->'custo'
               else to_jsonb(public.bf_custo_fornecimento(f, limpo)) end);
      end if;
      if meu = 'vaqueiro' and tab = 'movimentos' then
        -- A4: o vaqueiro não define valor em dinheiro do estoque; o que já existia fica (LIXEIRA: também o guardado).
        limpo := (limpo - 'valor') || case when antigo.gid is not null and antigo.dados ? 'valor'
                                          then jsonb_build_object('valor', antigo.dados->'valor') else '{}'::jsonb end;
      end if;

      if antigo.gid is not null and not antigo.excluido and antigo.dados = limpo then
        resposta := resposta || jsonb_build_array(jsonb_build_object('tabela', tab, 'gid', g, 'ok', true, 'versao', antigo.versao,
          'dados', case when meu = 'vaqueiro' then public.bf_sem_dinheiro(tab, limpo) else limpo end));
        continue;
      end if;

      if antigo.gid is null then
        update public.fazendas set total_registros = total_registros + 1 where id = f and total_registros < 2000000;
        if not found then perform public.bf_erro('A fazenda chegou ao limite de registros.'); end if;
      end if;

      v := nextval('public.registros_versao');
      insert into public.registros as r (fazenda_id, tabela, gid, dados, excluido, versao, atualizado_por)
        values (f, tab, g, limpo, false, v, u)
        on conflict (fazenda_id, tabela, gid) do update set dados = excluded.dados, excluido = false, versao = excluded.versao,
          atualizado_em = now(), atualizado_por = excluded.atualizado_por, lixeira = null; -- LIXEIRA: saiu da lixeira
      if antigo.gid is not null and antigo.excluido then
        -- LIXEIRA: voltou da lixeira (antes = o que estava guardado; vazio se foi apagado antes desta migração)
        insert into public.auditoria (fazenda_id, usuario_id, acao, tabela, gid, antes, depois) values (f, u, 'restaurar', tab, g, antigo.dados, limpo);
      elsif tab in ('lancamentos', 'vendas', 'custosFixos', 'config', 'fornecimentos', 'movimentos') then
        insert into public.auditoria (fazenda_id, usuario_id, acao, tabela, gid, antes, depois) values (f, u, 'gravar', tab, g, antigo.dados, limpo);
      end if;
      resposta := resposta || jsonb_build_array(jsonb_build_object('tabela', tab, 'gid', g, 'ok', true, 'versao', v,
        'dados', case when meu = 'vaqueiro' then public.bf_sem_dinheiro(tab, limpo) else limpo end));
    exception
      when sqlstate 'P0001' then
        get stacked diagnostics msg = message_text;
        resposta := resposta || jsonb_build_array(jsonb_build_object('tabela', tab, 'gid', g, 'ok', false, 'erro', msg));
      when others then
        resposta := resposta || jsonb_build_array(jsonb_build_object('tabela', tab, 'gid', g, 'ok', false, 'erro', 'Não foi possível gravar este registro.'));
    end;
  end loop;
  return resposta;
end $$;

-- ---------------------------------------------------------------- 2. gravar_ndvi (só a função do satélite chama)
create or replace function public.gravar_ndvi(p_fazenda uuid, p_piquete text, p_linhas jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l jsonb; dt date; v numeric; dados jsonb; g text; n integer := 0; existe boolean;
begin
  -- FILA: o satélite também espera a vez dele na fazenda.
  perform public.bf_fila_de_envio(p_fazenda);
  if not exists (select 1 from public.registros r where r.fazenda_id = p_fazenda and r.tabela = 'piquetes' and r.gid = p_piquete and not r.excluido) then
    return 0;
  end if;
  if jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) > 400 then perform public.bf_erro('Leituras inválidas.'); end if;
  for l in select value from jsonb_array_elements(p_linhas) loop
    begin
      dt := (l->>'data')::date;
      v := (l->>'ndvi')::numeric;
    exception when others then continue;
    end;
    if dt is null or v is null or v < -1 or v > 1 or dt < date '2015-01-01' or dt > current_date + 1 then continue; end if;
    dados := jsonb_strip_nulls(jsonb_build_object(
      'piqueteId', p_piquete, 'data', to_char(dt, 'YYYY-MM-DD'), 'ndvi', round(v, 3),
      'min', case when (l->>'min')::numeric between -1 and 1 then round((l->>'min')::numeric, 3) end,
      'max', case when (l->>'max')::numeric between -1 and 1 then round((l->>'max')::numeric, 3) end,
      'nuvemPct', case when (l->>'nuvemPct')::numeric between 0 and 100 then round((l->>'nuvemPct')::numeric, 1) end,
      'criadoEm', (extract(epoch from now()) * 1000)::bigint));
    g := (substr(md5(p_fazenda::text || p_piquete || dt::text), 1, 8) || '-' || substr(md5(p_fazenda::text || p_piquete || dt::text), 9, 4) || '-4'
      || substr(md5(p_fazenda::text || p_piquete || dt::text), 14, 3) || '-8' || substr(md5(p_fazenda::text || p_piquete || dt::text), 18, 3) || '-'
      || substr(md5(p_fazenda::text || p_piquete || dt::text), 21, 12));
    select true into existe from public.registros r where r.fazenda_id = p_fazenda and r.tabela = 'ndvi' and r.gid = g;
    if existe is null then
      update public.fazendas set total_registros = total_registros + 1 where id = p_fazenda and total_registros < 2000000;
      if not found then return n; end if;
    end if;
    insert into public.registros as r (fazenda_id, tabela, gid, dados, excluido, versao, atualizado_por)
      values (p_fazenda, 'ndvi', g, dados, false, nextval('public.registros_versao'), null)
      on conflict (fazenda_id, tabela, gid) do update set dados = excluded.dados, excluido = false, versao = excluded.versao, atualizado_em = now(), atualizado_por = null
      where r.dados is distinct from excluded.dados;
    n := n + 1;
    existe := null;
  end loop;
  return n;
end $$;

notify pgrst, 'reload schema';
