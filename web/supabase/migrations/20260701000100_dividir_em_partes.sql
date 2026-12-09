-- 0100: dividir uma tarefa em várias partes de uma vez, cada uma com a sua quantidade e, se quiser, o seu início.
--
-- É o jeito de espalhar um serviço no tempo (uma parte por mês, partes iguais) sem conta reversa: o usuário diz quanto
-- vai para cada parte nova e a tarefa original fica com o que sobra, então a soma sempre fecha com o que havia. Cada
-- parte continua com a produção da composição e as equipes da tarefa; só a quantidade e o início mudam.
--
-- Também corrige o "Combinar" de tarefas sem locais: ele juntava os locais, mas a quantidade digitada das tarefas sem
-- local absorvidas sumia (virava saldo do serviço). Agora a que fica recebe a soma.

create or replace function public.planejamento_tarefa_dividir_partes(
  _tarefa_id uuid,
  _partes jsonb,
  _inicio_em timestamp without time zone default null,
  _em_sequencia boolean default true
) returns uuid[]
    language plpgsql security definer
    set search_path to 'public'
    as $_$
-- _partes: [{ quantidade, inicio_em? }] — as partes novas, na ordem; a tarefa original fica com o restante.
-- _inicio_em: novo início da tarefa original (opcional; fixa o início, como o arraste).
-- _em_sequencia: parte sem início começa depois da anterior (dependência término-início); senão, junto com a tarefa.
-- Com locais, cada parte leva a mesma fração de cada local (as mesmas faixas), e todos passam a ser manuais.
declare
  a record; t record; l record; p jsonb; x numeric; total numeric; soma numeric := 0; n int; n_loc int;
  base text; num int; m text[]; ids uuid[] := '{}'; v_novo uuid; k int; ini timestamp; fatias numeric[]; tirado numeric;
begin
  a := public.fn_tarefa_assert_editavel(_tarefa_id); -- quem planeja a obra, plano em edição, tarefa comum (não indireto)
  if jsonb_typeof(_partes) is distinct from 'array' or jsonb_array_length(_partes) = 0 then
    raise exception 'Informe ao menos uma parte nova';
  end if;
  n := jsonb_array_length(_partes);
  if n > 120 then raise exception 'No máximo 120 partes de uma vez'; end if;

  select * into t from public.planejamento_tarefa where id = _tarefa_id;
  select count(*), coalesce(sum(quantidade), 0) into n_loc, total
    from public.planejamento_tarefa_local where tarefa_id = _tarefa_id;
  if n_loc = 0 then total := coalesce(t.quantidade_alocada, 0); end if;
  if exists (select 1 from public.planejamento_tarefa_local
              where tarefa_id = _tarefa_id and qtd_origem = 'trecho' and quantidade > 0) then
    raise exception 'Local "do template" não se divide por quantidade — divida por estaca';
  end if;

  for p in select value from jsonb_array_elements(_partes) loop
    x := nullif(p->>'quantidade', '')::numeric;
    if x is null or x <= 0 then raise exception 'Cada parte nova precisa de uma quantidade maior que zero'; end if;
    ini := nullif(p->>'inicio_em', '')::timestamp; -- data inválida para aqui
    soma := soma + x;
  end loop;
  if soma >= total - 0.0001 then
    raise exception 'A tarefa precisa ficar com alguma quantidade: ela tem % e as partes novas somam %',
      round(total, 4), round(soma, 4);
  end if;

  -- nome das partes: "X" → "X 2", "X 3"…; "X 2" → "X 3", "X 4"… (como a divisão em duas)
  base := coalesce(t.nome_custom, (select descricao from public.item_orcamentario where id = t.item_orcamentario_id), 'Tarefa');
  num := 1;
  if t.nome_custom is not null then
    m := regexp_match(t.nome_custom, '^(.*\S)\s+(\d+)$');
    if m is not null then base := m[1]; num := m[2]::int; end if;
  end if;
  -- continua do maior número que o serviço já usa no plano (dividir duas vezes não repete "X 2")
  select greatest(num, coalesce(max(substr(nome_custom, length(base) + 2)::int), 0)) into num
    from public.planejamento_tarefa
   where planejamento_id = a.planejamento_id and item_orcamentario_id is not distinct from t.item_orcamentario_id
     and left(nome_custom, length(base) + 1) = base || ' ' and substr(nome_custom, length(base) + 2) ~ '^\d{1,6}$';

  -- o início novo da original vem antes das cópias: "junto com a tarefa" segue o início novo
  if _inicio_em is not null then
    update public.planejamento_tarefa set asap = false, inicio_em = _inicio_em where id = _tarefa_id;
  end if;

  -- cada cópia entra logo abaixo da original; de trás para frente, a ordem final fica original, 2, 3…
  for k in reverse n..1 loop
    p := _partes->(k - 1);
    v_novo := public.fn_tarefa_clonar(_tarefa_id);
    ids := array_prepend(v_novo, ids);
    ini := nullif(p->>'inicio_em', '')::timestamp;
    update public.planejamento_tarefa set
      nome_custom = base || ' ' || (num + k),
      asap = case when ini is not null then false when _em_sequencia then true else asap end,
      inicio_em = coalesce(ini, inicio_em)
     where id = v_novo;
  end loop;

  if _em_sequencia then
    for k in 1..n loop
      if nullif(_partes->(k - 1)->>'inicio_em', '') is null then
        insert into public.planejamento_dependencia (planejamento_id, predecessora_id, sucessora_id, tipo, atraso_min, dias_uteis)
        values (a.planejamento_id, case when k = 1 then _tarefa_id else ids[k - 1] end, ids[k], 'FS', 0, false)
        on conflict (predecessora_id, sucessora_id) do nothing;
      end if;
    end loop;
  end if;

  -- quantidades: primeiro sai da original, depois entra nas partes (o teto do serviço nunca passa do que já havia)
  perform set_config('infrawork.locais_lote', '1', true);
  if n_loc = 0 then
    update public.planejamento_tarefa set quantidade_alocada = total - soma where id = _tarefa_id;
    for k in 1..n loop
      update public.planejamento_tarefa set quantidade_alocada = (_partes->(k - 1)->>'quantidade')::numeric where id = ids[k];
    end loop;
  else
    for l in select * from public.planejamento_tarefa_local where tarefa_id = _tarefa_id order by ordem, id loop
      fatias := '{}';
      tirado := 0;
      for k in 1..n loop
        x := round(l.quantidade * (_partes->(k - 1)->>'quantidade')::numeric / total, 4);
        fatias := array_append(fatias, x);
        tirado := tirado + x;
      end loop;
      if l.quantidade - tirado <= 0.0001 and n_loc > 1 then
        delete from public.planejamento_tarefa_local where id = l.id;
      else
        update public.planejamento_tarefa_local set quantidade = greatest(l.quantidade - tirado, 0), qtd_origem = 'manual'
         where id = l.id;
      end if;
      for k in 1..n loop
        if fatias[k] > 0 then
          insert into public.planejamento_tarefa_local (tarefa_id, planejamento_id, ordem, trecho_id, inicio_m, fim_m, quantidade, qtd_origem)
          values (ids[k], l.planejamento_id, l.ordem, l.trecho_id, l.inicio_m, l.fim_m, fatias[k], 'manual');
        end if;
      end loop;
    end loop;
  end if;
  perform set_config('infrawork.locais_lote', '', true);
  foreach v_novo in array ids loop
    perform public.fn_locais_validar(v_novo);
  end loop;
  return ids;
end $_$;

comment on function public.planejamento_tarefa_dividir_partes(uuid, jsonb, timestamp without time zone, boolean) is
  'Divide a tarefa em partes novas ([{quantidade, inicio_em?}]); a original fica com o restante. Parte sem início '
  'começa depois da anterior (_em_sequencia) ou junto com a tarefa. Com locais, cada parte leva a mesma fração de cada '
  'local. Devolve os ids das partes novas, na ordem.';

-- função nova nasce sem execução para anon (0053); quem chama é quem planeja a obra (conferido no começo)
revoke execute on function public.planejamento_tarefa_dividir_partes(uuid, jsonb, timestamp without time zone, boolean) from public, anon;
grant execute on function public.planejamento_tarefa_dividir_partes(uuid, jsonb, timestamp without time zone, boolean) to authenticated, service_role;


-- Combinar: igual à da base, mais a soma da quantidade quando as tarefas não têm locais.
create or replace function public.planejamento_tarefas_combinar(_ids uuid[]) returns uuid
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_kept uuid; v_plan uuid; a record; l record; cur_tr uuid; cur_ini numeric; cur_fim numeric; cur_q numeric; cur_tpl boolean;
  cur_area boolean; k int := 0; x uuid; v_nloc int; v_soma numeric;
begin
  if _ids is null or array_length(_ids, 1) < 2 then raise exception 'Escolha ao menos duas tarefas'; end if;
  select id into v_kept from public.planejamento_tarefa where id = any(_ids) order by nivel, ordem, created_at limit 1;
  a := public.fn_tarefa_assert_editavel(v_kept);
  v_plan := a.planejamento_id;
  if (select count(distinct planejamento_id) from public.planejamento_tarefa where id = any(_ids)) <> 1
     or (select count(*) from public.planejamento_tarefa where id = any(_ids)) <> array_length(_ids, 1) then
    raise exception 'As tarefas precisam ser do mesmo plano';
  end if;
  if exists (select 1 from public.planejamento_tarefa where id = any(_ids) and tipo_no <> 'tarefa') then
    raise exception 'Só tarefas (não tarefas-resumo) se combinam';
  end if;
  if (select count(distinct item_orcamentario_id) from public.planejamento_tarefa where id = any(_ids)) <> 1 then
    raise exception 'Só tarefas do mesmo serviço podem ser combinadas';
  end if;
  if (select count(distinct coalesce((select string_agg(distinct coalesce(l2.trecho_id::text, '-'), ',' order by coalesce(l2.trecho_id::text, '-'))
                                        from public.planejamento_tarefa_local l2 where l2.tarefa_id = t.id), ''))
        from public.planejamento_tarefa t where t.id = any(_ids)) <> 1 then
    raise exception 'Só tarefas nos mesmos trechos podem ser combinadas';
  end if;
  -- sem locais (os trechos iguais garantem que é em todas): a quantidade digitada é somada na que fica
  select count(*) into v_nloc from public.planejamento_tarefa_local where tarefa_id = any(_ids);
  select coalesce(sum(quantidade_alocada), 0) into v_soma from public.planejamento_tarefa where id = any(_ids);

  create temporary table if not exists _fundir (ordem int, trecho_id uuid, inicio_m numeric, fim_m numeric, quantidade numeric, tpl boolean) on commit drop;
  truncate _fundir;
  cur_tr := null; cur_ini := null;
  for l in select * from public.planejamento_tarefa_local where tarefa_id = any(_ids)
            order by coalesce(trecho_id::text, ''), inicio_m nulls first, fim_m loop
    cur_area := l.inicio_m is null;
    if cur_ini is null and not cur_area then
      cur_tr := l.trecho_id; cur_ini := l.inicio_m; cur_fim := l.fim_m; cur_q := l.quantidade; cur_tpl := l.qtd_origem = 'trecho';
      continue;
    end if;
    if cur_area then
      -- área ou sem trecho: uma linha por trecho, somando
      if exists (select 1 from _fundir f where f.trecho_id is not distinct from l.trecho_id and f.inicio_m is null) then
        update _fundir set quantidade = quantidade + l.quantidade, tpl = tpl and l.qtd_origem = 'trecho'
         where trecho_id is not distinct from l.trecho_id and inicio_m is null;
      else
        insert into _fundir values (k, l.trecho_id, null, null, l.quantidade, l.qtd_origem = 'trecho'); k := k + 1;
      end if;
      continue;
    end if;
    -- faixas que se cruzam ou se encostam no mesmo eixo viram uma só (o ApeX só funde as que se cruzam; aqui um local
    -- contínuo é mais útil, e o motor divide pelos segmentos do template de qualquer jeito)
    if l.trecho_id = cur_tr and l.inicio_m <= cur_fim + 0.005 then
      cur_fim := greatest(cur_fim, l.fim_m); cur_q := cur_q + l.quantidade; cur_tpl := cur_tpl and l.qtd_origem = 'trecho';
    else
      insert into _fundir values (k, cur_tr, cur_ini, cur_fim, cur_q, cur_tpl); k := k + 1;
      cur_tr := l.trecho_id; cur_ini := l.inicio_m; cur_fim := l.fim_m; cur_q := l.quantidade; cur_tpl := l.qtd_origem = 'trecho';
    end if;
  end loop;
  if cur_ini is not null then insert into _fundir values (k, cur_tr, cur_ini, cur_fim, cur_q, cur_tpl); end if;

  -- dependências e equipes das absorvidas passam para a que fica; depois elas saem (antes de inserir os locais fundidos:
  -- o teto do serviço conta as quantidades das absorvidas enquanto existirem)
  foreach x in array _ids loop
    if x = v_kept then continue; end if;
    insert into public.planejamento_dependencia (planejamento_id, predecessora_id, sucessora_id, tipo, origem, atraso_min, atraso_max, dias_uteis, aparencia)
    select d.planejamento_id, d.predecessora_id, v_kept, d.tipo, d.origem, d.atraso_min, d.atraso_max, d.dias_uteis, d.aparencia
      from public.planejamento_dependencia d where d.sucessora_id = x and d.predecessora_id <> all(_ids)
    on conflict (predecessora_id, sucessora_id) do nothing;
    insert into public.planejamento_dependencia (planejamento_id, predecessora_id, sucessora_id, tipo, origem, atraso_min, atraso_max, dias_uteis, aparencia)
    select d.planejamento_id, v_kept, d.sucessora_id, d.tipo, d.origem, d.atraso_min, d.atraso_max, d.dias_uteis, d.aparencia
      from public.planejamento_dependencia d where d.predecessora_id = x and d.sucessora_id <> all(_ids)
    on conflict (predecessora_id, sucessora_id) do nothing;
    insert into public.planejamento_tarefa_equipe (tarefa_id, equipe_id, qtd_equipes)
    select v_kept, e.equipe_id, e.qtd_equipes from public.planejamento_tarefa_equipe e where e.tarefa_id = x
    on conflict do nothing;
  end loop;
  update public.planejamento_tarefa set inicio_em = (select min(inicio_em) from public.planejamento_tarefa where id = any(_ids)) where id = v_kept;
  delete from public.planejamento_tarefa where id = any(_ids) and id <> v_kept;
  if v_nloc = 0 then
    update public.planejamento_tarefa set quantidade_alocada = nullif(v_soma, 0) where id = v_kept;
    return v_kept;
  end if;
  delete from public.planejamento_tarefa_local where tarefa_id = v_kept;
  perform set_config('infrawork.locais_lote', '1', true);
  insert into public.planejamento_tarefa_local (tarefa_id, planejamento_id, ordem, trecho_id, inicio_m, fim_m, quantidade, qtd_origem)
  select v_kept, v_plan, f.ordem, f.trecho_id, f.inicio_m, f.fim_m, f.quantidade, case when f.tpl then 'trecho' else 'manual' end
    from _fundir f order by f.ordem;
  perform set_config('infrawork.locais_lote', '', true);
  perform public.fn_locais_validar(v_kept);
  return v_kept;
end $$;
