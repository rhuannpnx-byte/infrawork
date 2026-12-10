-- 0105: rotinas da conserva pela equipe do organograma
--
--   1. o tipo da equipe é a frente: demanda e programação com equipe e sem frente ganham o tipo dela
--   2. programação: no organograma a equipe basta, mesmo no tipo que lança por equipamento
--   3. "Trazer o que faltou": a semana absorve o que a anterior não executou (o trecho que ficou sem lançamento, por
--      lado; o item de contagem sem nenhum lançamento). Cada semana é medida sozinha: não há saldo acumulado.

-- ── 1. o tipo da equipe ─────────────────────────────────────────────────────────────────────────────────────

create or replace function public.fn_tipo_da_equipe(_equipe_id uuid, _equipamento_id uuid default null)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select q.frente_id
    from public.equipe q
   where q.id = coalesce(_equipe_id, (select e.equipe_id from public.obra_equipamento e where e.id = _equipamento_id))
$$;

revoke execute on function public.fn_tipo_da_equipe(uuid, uuid) from public, anon, authenticated;

-- Antes das regras do item (o nome ordena os gatilhos): a equipe com tipo dá a frente. Uma função por tabela (o
-- item de demanda não tem equipamento).
create or replace function public.fn_demanda_item_tipo_da_equipe()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_tipo uuid;
begin
  if tg_op = 'UPDATE' and new.equipe_id is not distinct from old.equipe_id then
    return new;
  end if;
  v_tipo := public.fn_tipo_da_equipe(new.equipe_id);
  if v_tipo is not null then
    new.frente_id := v_tipo;
  end if;
  return new;
end
$$;

revoke execute on function public.fn_demanda_item_tipo_da_equipe() from public, anon, authenticated;

create or replace function public.fn_programacao_item_tipo_da_equipe()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_tipo uuid;
begin
  if tg_op = 'UPDATE' and new.equipe_id is not distinct from old.equipe_id
     and new.equipamento_id is not distinct from old.equipamento_id then
    return new;
  end if;
  v_tipo := public.fn_tipo_da_equipe(new.equipe_id, new.equipamento_id);
  if v_tipo is not null then
    new.frente_id := v_tipo;
  end if;
  return new;
end
$$;

revoke execute on function public.fn_programacao_item_tipo_da_equipe() from public, anon, authenticated;

drop trigger if exists trg_demanda_item_0_tipo on public.demanda_item;
create trigger trg_demanda_item_0_tipo
  before insert or update of equipe_id on public.demanda_item
  for each row execute function public.fn_demanda_item_tipo_da_equipe();

drop trigger if exists trg_programacao_item_0_tipo on public.programacao_item;
create trigger trg_programacao_item_0_tipo
  before insert or update of equipe_id, equipamento_id on public.programacao_item
  for each row execute function public.fn_programacao_item_tipo_da_equipe();

-- ── 2. a programação aceita a equipe do organograma ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.fn_programacao_item_antes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sem record;
  v_fr record;
  v_eq record;
  v_equipe record;
  tr record;
  v_lado text;
begin
  if public.excluindo_obra() then return new; end if;
  if tg_op = 'INSERT' or new.semana_id is distinct from old.semana_id then
    select obra_id, inicio, situacao into v_sem from public.programacao_semana where id = new.semana_id;
    if v_sem.obra_id is null then raise exception 'Semana da programação inexistente'; end if;
    if tg_op = 'UPDATE' and v_sem.obra_id <> old.obra_id then raise exception 'O item não muda de obra'; end if;
    new.obra_id := v_sem.obra_id;
  elsif new.obra_id is distinct from old.obra_id then
    raise exception 'O item não muda de obra';
  else
    select obra_id, inicio, situacao into v_sem from public.programacao_semana where id = new.semana_id;
  end if;

  -- cascata que só zera equipe, equipamento ou item de demanda excluídos
  if tg_op = 'UPDATE'
     and (new.equipe_id, new.equipamento_id, new.demanda_item_id) is distinct from (old.equipe_id, old.equipamento_id, old.demanda_item_id)
     and (new.equipe_id is not distinct from old.equipe_id
          or (new.equipe_id is null and not exists (select 1 from public.equipe where id = old.equipe_id)))
     and (new.equipamento_id is not distinct from old.equipamento_id
          or (new.equipamento_id is null and not exists (select 1 from public.obra_equipamento where id = old.equipamento_id)))
     and (new.demanda_item_id is not distinct from old.demanda_item_id
          or (new.demanda_item_id is null and not exists (select 1 from public.demanda_item where id = old.demanda_item_id)))
     and (new.semana_id, new.frente_id, new.trecho_id, new.lados, new.posicao_inicio_m, new.posicao_fim_m, new.dias,
          new.area, new.interdicao, new.obs, new.ordem)
         is not distinct from
         (old.semana_id, old.frente_id, old.trecho_id, old.lados, old.posicao_inicio_m, old.posicao_fim_m, old.dias,
          old.area, old.interdicao, old.obs, old.ordem) then
    new.updated_at := now();
    return new;
  end if;

  if v_sem.situacao = 'enviada' then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(v_sem.inicio, 'DD/MM/YYYY');
  end if;
  if tg_op = 'UPDATE' and new.semana_id <> old.semana_id
     and exists (select 1 from public.programacao_semana where id = old.semana_id and situacao = 'enviada') then
    raise exception 'O item é de uma programação já enviada: reabra-a para alterar';
  end if;

  -- textos, lados e dias normalizados
  new.area := coalesce(nullif(btrim(new.area), ''), 'Conservação');
  new.interdicao := nullif(btrim(new.interdicao), '');
  new.obs := nullif(btrim(new.obs), '');
  select l into v_lado from (select upper(btrim(x)) as l from unnest(new.lados) x where nullif(btrim(x), '') is not null) s
   where l not in ('LD', 'CC', 'LE') limit 1;
  if v_lado is not null then raise exception 'Lado inválido: % (use LD, CC ou LE)', v_lado; end if;
  select coalesce(array_agg(l order by array_position(array['LD', 'CC', 'LE'], l)), '{}') into new.lados
    from (select distinct upper(btrim(x)) as l from unnest(new.lados) x where nullif(btrim(x), '') is not null) s;
  if exists (select 1 from unnest(new.dias) d where d < 1 or d > 7) then
    raise exception 'Dia da semana inválido: % (1 = segunda … 7 = domingo)',
      (select d from unnest(new.dias) d where d < 1 or d > 7 limit 1);
  end if;
  select coalesce(array_agg(d order by d), '{}') into new.dias
    from (select distinct d from unnest(new.dias) d where d is not null) s;
  if cardinality(new.dias) = 7 then new.dias := '{}'; end if;

  -- frente e executor
  if tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id or new.equipe_id is distinct from old.equipe_id
     or new.equipamento_id is distinct from old.equipamento_id then
    select f.obra_id, f.nome, f.executor, f.ativa into v_fr from public.obra_frente f where f.id = new.frente_id;
    if v_fr.obra_id is null or v_fr.obra_id <> new.obra_id then raise exception 'Frente de outra obra'; end if;
    if not v_fr.ativa and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id) then
      raise exception 'A frente "%" está inativa', v_fr.nome;
    end if;
    if new.equipe_id is not null and (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id) then
      select q.obra_id, q.nome, q.ativo into v_equipe from public.equipe q where q.id = new.equipe_id;
      if v_equipe.obra_id is null or v_equipe.obra_id <> new.obra_id then raise exception 'Equipe de outra obra'; end if;
      if not v_equipe.ativo then raise exception 'A equipe "%" está inativa', v_equipe.nome; end if;
    end if;
    if new.equipamento_id is not null and (tg_op = 'INSERT' or new.equipamento_id is distinct from old.equipamento_id) then
      select e.obra_id, e.apelido, e.ativo, e.equipe_id into v_eq from public.obra_equipamento e where e.id = new.equipamento_id;
      if v_eq.obra_id is null or v_eq.obra_id <> new.obra_id then raise exception 'Equipamento de outra obra'; end if;
      if not v_eq.ativo then raise exception 'O equipamento "%" está inativo nesta obra', v_eq.apelido; end if;
      -- sem equipe informada, vale a do equipamento
      if new.equipe_id is null then new.equipe_id := v_eq.equipe_id; end if;
    end if;
    -- no organograma a equipe basta (o tipo dela é a frente e ela tem os seus equipamentos)
    if v_fr.executor = 'equipamento' and new.equipamento_id is null and new.equipe_id is not null
       and not exists (select 1 from public.equipe q where q.id = new.equipe_id and q.frente_id = new.frente_id) then
      raise exception 'A frente "%" é executada por equipamento: escolha o equipamento (a equipe vem dele)', v_fr.nome;
    end if;
    if v_fr.executor = 'equipe' and new.equipamento_id is not null then
      raise exception 'A frente "%" é executada por equipe: escolha a equipe, não o equipamento', v_fr.nome;
    end if;
  end if;

  -- local, posição e lados
  if tg_op = 'INSERT' or new.trecho_id is distinct from old.trecho_id
     or new.posicao_inicio_m is distinct from old.posicao_inicio_m or new.posicao_fim_m is distinct from old.posicao_fim_m
     or new.lados is distinct from old.lados then
    select t.id, t.obra_id, t.nome, t.tipo, t.comprimento_m, t.lado_rotulos into tr
      from public.obra_trecho t where t.id = new.trecho_id;
    if tr.id is null or tr.obra_id <> new.obra_id then raise exception 'Local de outra obra'; end if;
    if tr.tipo = 'area' then
      new.posicao_inicio_m := null;
      new.posicao_fim_m := null;
    else
      if new.posicao_inicio_m is null and new.posicao_fim_m is not null then
        new.posicao_inicio_m := new.posicao_fim_m;
        new.posicao_fim_m := null;
      end if;
      if new.posicao_inicio_m is null then
        raise exception 'Informe o km inicial do item no local "%"', tr.nome;
      end if;
      if new.posicao_fim_m = new.posicao_inicio_m then new.posicao_fim_m := null; end if;
      if least(new.posicao_inicio_m, coalesce(new.posicao_fim_m, new.posicao_inicio_m)) < -0.005
         or greatest(new.posicao_inicio_m, coalesce(new.posicao_fim_m, new.posicao_inicio_m)) > tr.comprimento_m + 0.005 then
        raise exception 'Posição fora do local "%" (0 a % m)', tr.nome, round(tr.comprimento_m, 2);
      end if;
    end if;
    if tr.lado_rotulos is null then
      if cardinality(new.lados) > 0 then
        raise exception 'O local "%" não tem lados: deixe os lados do item vazios', tr.nome;
      end if;
    else
      if cardinality(new.lados) = 0 then
        raise exception 'Informe ao menos um lado do item: o local "%" tem %', tr.nome,
          (select string_agg(k || ' (' || (tr.lado_rotulos ->> k) || ')', ', '
                             order by array_position(array['LD', 'CC', 'LE'], k))
             from jsonb_object_keys(tr.lado_rotulos) k);
      end if;
      foreach v_lado in array new.lados loop
        if not (tr.lado_rotulos ? v_lado) then
          raise exception 'O local "%" não tem o lado %', tr.nome, v_lado;
        end if;
      end loop;
    end if;
  end if;

  if new.demanda_item_id is not null and (tg_op = 'INSERT' or new.demanda_item_id is distinct from old.demanda_item_id)
     and not exists (select 1 from public.demanda_item i where i.id = new.demanda_item_id and i.obra_id = new.obra_id) then
    raise exception 'Item de demanda de outra obra';
  end if;
  new.updated_at := now();
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.programacao_salvar(_obra_id uuid, _dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_inicio date;
  v_txt text;
  v_sem record;
  it jsonb;
  n bigint;
  v_item uuid;
  v_ord integer;
  -- o item de demanda (id, obra, local, lado, posições, frente e equipe)
  v_dem uuid;
  v_dem_obra uuid;
  v_dem_trecho uuid;
  v_dem_lado text;
  v_dem_pi numeric;
  v_dem_pf numeric;
  v_dem_frente uuid;
  v_dem_equipe uuid;
  v_trecho uuid;
  v_tr record;
  v_pi numeric;
  v_pf numeric;
  v_kmi numeric;
  v_kmf numeric;
  v_pos boolean;
  v_lados text[];
  v_tok text;
  v_cod text;
  v_dias smallint[];
  v_frente uuid;
  v_exec text;
  v_msg text;
  v_code text;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para programar nesta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_dados) is distinct from 'object' then
    raise exception 'Mande a programação como um objeto { inicio, obs?, itens }';
  end if;
  v_id := nullif(_dados->>'id', '')::uuid;
  v_txt := nullif(btrim(_dados->>'inicio'), '');
  if v_txt is not null then
    begin
      v_inicio := case when v_txt ~ '^\d{1,2}/\d{1,2}/\d{4}$' then to_date(v_txt, 'DD/MM/YYYY') else v_txt::date end;
    exception when others then
      raise exception 'Data inválida: % (use AAAA-MM-DD ou DD/MM/AAAA)', v_txt;
    end;
    if extract(isodow from v_inicio) <> 1 then
      raise exception '%', public.fn_programacao_segunda_msg(v_inicio);
    end if;
  end if;

  if v_id is not null then
    select id, inicio, situacao into v_sem from public.programacao_semana where id = v_id and obra_id = _obra_id;
    if v_sem.id is null then raise exception 'Semana da programação não encontrada nesta obra'; end if;
  else
    if v_inicio is null then raise exception 'Informe o início da semana (a segunda-feira, AAAA-MM-DD)'; end if;
    select id, inicio, situacao into v_sem from public.programacao_semana where obra_id = _obra_id and inicio = v_inicio;
    if v_sem.id is null then
      insert into public.programacao_semana (obra_id, inicio) values (_obra_id, v_inicio)
      returning id, inicio, situacao into v_sem;
    end if;
    v_id := v_sem.id;
  end if;
  if v_sem.situacao = 'enviada'
     and ((v_inicio is not null and v_inicio <> v_sem.inicio) or _dados ? 'obs'
          or (jsonb_typeof(_dados->'itens') = 'array' and jsonb_array_length(_dados->'itens') > 0)) then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(v_sem.inicio, 'DD/MM/YYYY');
  end if;
  if v_inicio is not null and v_inicio <> v_sem.inicio then
    if exists (select 1 from public.programacao_semana where obra_id = _obra_id and inicio = v_inicio) then
      raise exception 'Já existe a programação da semana de % nesta obra', to_char(v_inicio, 'DD/MM/YYYY');
    end if;
    update public.programacao_semana set inicio = v_inicio where id = v_id;
  end if;
  if _dados ? 'obs' then
    update public.programacao_semana set obs = _dados->>'obs' where id = v_id;
  end if;

  if _dados ? 'itens' and _dados->'itens' <> 'null'::jsonb then
    if jsonb_typeof(_dados->'itens') <> 'array' then raise exception 'itens deve ser a lista dos itens da semana'; end if;
    if jsonb_array_length(_dados->'itens') > 1000 then raise exception 'Até 1.000 itens por semana'; end if;
    select coalesce(max(ordem), 0) into v_ord from public.programacao_item where semana_id = v_id;
    for it, n in select e.v, e.ord from jsonb_array_elements(_dados->'itens') with ordinality as e(v, ord) loop
      begin
        if jsonb_typeof(it) <> 'object' then raise exception 'cada item é um objeto'; end if;
        v_item := nullif(it->>'id', '')::uuid;
        if coalesce((it->>'remover')::boolean, false) then
          if v_item is null then raise exception 'para remover, informe o id do item'; end if;
          delete from public.programacao_item where id = v_item and semana_id = v_id;
          if not found then raise exception 'item não encontrado nesta semana'; end if;
          continue;
        end if;
        if v_item is not null and not exists (select 1 from public.programacao_item where id = v_item and semana_id = v_id) then
          raise exception 'item não encontrado nesta semana';
        end if;

        -- a demanda que o item vai atender (no item novo sem local, ela dá o local, o km, o lado, a frente e a equipe)
        v_dem := null; v_dem_obra := null; v_dem_trecho := null; v_dem_lado := null;
        v_dem_pi := null; v_dem_pf := null; v_dem_frente := null; v_dem_equipe := null;
        if nullif(it->>'demanda_item_id', '') is not null then
          select di.id, di.obra_id, di.trecho_id, di.lado, di.posicao_inicio_m, di.posicao_fim_m, di.frente_id, di.equipe_id
            into v_dem, v_dem_obra, v_dem_trecho, v_dem_lado, v_dem_pi, v_dem_pf, v_dem_frente, v_dem_equipe
            from public.demanda_item di where di.id = (it->>'demanda_item_id')::uuid;
          if v_dem is null or v_dem_obra <> _obra_id then raise exception 'Item de demanda de outra obra'; end if;
        end if;

        -- local e posição: metros internos ou o km na unidade do local
        v_trecho := case when it ? 'trecho_id' then nullif(it->>'trecho_id', '')::uuid
                         when v_item is not null then (select trecho_id from public.programacao_item where id = v_item)
                         else v_dem_trecho end;
        v_pi := nullif(it->>'posicao_inicio_m', '')::numeric;
        v_pf := nullif(it->>'posicao_fim_m', '')::numeric;
        v_kmi := nullif(it->>'km_inicial', '')::numeric;
        v_kmf := nullif(it->>'km_final', '')::numeric;
        v_pos := it ? 'posicao_inicio_m' or it ? 'posicao_fim_m' or v_kmi is not null or v_kmf is not null;
        if v_pi is null and v_pf is null and (v_kmi is not null or v_kmf is not null) and v_trecho is not null then
          v_pi := public.fn_trecho_posicao_km(v_trecho, v_kmi);
          v_pf := public.fn_trecho_posicao_km(v_trecho, v_kmf);
        end if;
        if v_item is null and not v_pos and not (it ? 'trecho_id') and v_dem is not null then
          v_pi := v_dem_pi;
          v_pf := v_dem_pf;
          v_pos := true;
        end if;

        -- lados: códigos ou o nome do lado no local; lista ou texto separado por "/", "," ou ";"
        v_lados := null;
        if it ? 'lados' and it->'lados' <> 'null'::jsonb then
          select t.nome, t.lado_rotulos into v_tr from public.obra_trecho t where t.id = v_trecho;
          v_lados := '{}';
          for v_tok in
            select btrim(x) from (
              select jsonb_array_elements_text(it->'lados') as x where jsonb_typeof(it->'lados') = 'array'
              union all
              select regexp_split_to_table(it->>'lados', '\s*[/,;]\s*') where jsonb_typeof(it->'lados') = 'string') s
             where nullif(btrim(x), '') is not null
          loop
            v_cod := case when upper(v_tok) in ('LD', 'CC', 'LE') then upper(v_tok) end;
            if v_cod is null and v_tr.lado_rotulos is not null then
              select key into v_cod from jsonb_each_text(v_tr.lado_rotulos) where lower(btrim(value)) = lower(v_tok) limit 1;
            end if;
            if v_cod is null then
              raise exception 'O local "%" não tem o lado "%" (use LD, CC ou LE%)', coalesce(v_tr.nome, '?'), v_tok,
                coalesce(', ou ' || (select string_agg(value, ', ') from jsonb_each_text(v_tr.lado_rotulos)), '');
            end if;
            v_lados := v_lados || v_cod;
          end loop;
        elsif v_item is null and v_dem is not null and v_dem_lado is not null and not (it ? 'trecho_id') then
          v_lados := array[v_dem_lado];
        end if;

        v_dias := null;
        if it ? 'dias' and it->'dias' <> 'null'::jsonb then
          if jsonb_typeof(it->'dias') <> 'array' then
            raise exception 'dias deve ser a lista dos dias da semana (1 = segunda … 7 = domingo)';
          end if;
          begin
            select coalesce(array_agg(x::smallint), '{}') into v_dias from jsonb_array_elements_text(it->'dias') x;
          exception when others then
            raise exception 'dias deve ser a lista dos dias da semana (1 = segunda … 7 = domingo)';
          end;
        end if;

        if v_item is null then
          -- sem a frente: a da demanda; no organograma, o tipo da equipe (ou o da equipe do equipamento)
          v_frente := coalesce(nullif(it->>'frente_id', '')::uuid, v_dem_frente,
                               public.fn_tipo_da_equipe(coalesce(nullif(it->>'equipe_id', '')::uuid, v_dem_equipe),
                                                        nullif(it->>'equipamento_id', '')::uuid));
          if v_frente is null then raise exception 'Informe a frente do item (frente_id)'; end if;
          if v_trecho is null then raise exception 'Informe o local do item (trecho_id)'; end if;
          select executor into v_exec from public.obra_frente where id = v_frente;
          v_ord := v_ord + 1;
          insert into public.programacao_item
            (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m,
             dias, area, interdicao, obs, ordem, demanda_item_id)
          values
            (v_id, _obra_id, v_frente,
             case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid
                  when v_dem is not null and (v_exec = 'equipe' or exists (
                         select 1 from public.equipe q where q.id = v_dem_equipe and q.frente_id = v_frente))
                    then v_dem_equipe end,
             nullif(it->>'equipamento_id', '')::uuid, v_trecho, coalesce(v_lados, '{}'), v_pi, v_pf, coalesce(v_dias, '{}'),
             it->>'area', it->>'interdicao', it->>'obs', coalesce(nullif(it->>'ordem', '')::integer, v_ord), v_dem);
        else
          update public.programacao_item set
            frente_id = case when it ? 'frente_id' then nullif(it->>'frente_id', '')::uuid else frente_id end,
            equipe_id = case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid
                             when it ? 'equipamento_id' then null else equipe_id end,
            equipamento_id = case when it ? 'equipamento_id' then nullif(it->>'equipamento_id', '')::uuid else equipamento_id end,
            trecho_id = v_trecho,
            lados = coalesce(v_lados, lados),
            posicao_inicio_m = case when v_pos then v_pi else posicao_inicio_m end,
            posicao_fim_m = case when v_pos then v_pf else posicao_fim_m end,
            dias = coalesce(v_dias, dias),
            area = case when it ? 'area' then it->>'area' else area end,
            interdicao = case when it ? 'interdicao' then it->>'interdicao' else interdicao end,
            obs = case when it ? 'obs' then it->>'obs' else obs end,
            ordem = case when it ? 'ordem' then coalesce(nullif(it->>'ordem', '')::integer, ordem) else ordem end,
            demanda_item_id = case when it ? 'demanda_item_id' then nullif(it->>'demanda_item_id', '')::uuid else demanda_item_id end
           where id = v_item and semana_id = v_id;
        end if;
      exception when others then
        get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
        raise exception using message = format('Item %s: %s', n, v_msg), errcode = v_code;
      end;
    end loop;
  end if;
  return v_id;
end
$function$;

-- ── 3. trazer o que faltou da semana anterior ───────────────────────────────────────────────────────────────

alter table public.programacao_item
  add column if not exists absorvido_de uuid references public.programacao_item(id) on delete set null;

comment on column public.programacao_item.absorvido_de is
  'O item da semana anterior de onde veio o que faltou executar ("Trazer o que faltou"). Cada semana é medida sozinha.';

create index if not exists idx_programacao_item_absorvido on public.programacao_item (absorvido_de)
  where absorvido_de is not null;

-- a view leva a origem do item trazido (selo na tela, prévia e painel da programação)
create or replace view public.vw_programacao_item_execucao with (security_invoker = true) as
 SELECT i.id,
    i.semana_id,
    i.obra_id,
    s.inicio AS semana_inicio,
    s.inicio + 6 AS semana_fim,
    s.situacao AS semana_situacao,
    i.ordem,
    i.frente_id,
    f.nome AS frente_nome,
    f.layout AS frente_layout,
    f.executor AS frente_executor,
    f.ordem AS frente_ordem,
    i.equipamento_id,
    oe.apelido AS equipamento_apelido,
    i.equipe_id,
    q.nome AS equipe_nome,
    COALESCE(oe.apelido, q.nome) AS executor_nome,
    i.trecho_id,
    t.nome AS trecho_nome,
    t.tipo AS trecho_tipo,
    t.unidade_espaco_padrao AS trecho_unidade,
    i.lados,
    ( SELECT COALESCE(jsonb_agg(jsonb_build_object('lado', u.l, 'rotulo', COALESCE(t.lado_rotulos ->> u.l, u.l)) ORDER BY u.o), '[]'::jsonb) AS "coalesce"
           FROM unnest(i.lados) WITH ORDINALITY u(l, o)) AS lados_rotulos,
    ( SELECT string_agg(COALESCE(t.lado_rotulos ->> u.l, u.l), ' / '::text ORDER BY u.o) AS string_agg
           FROM unnest(i.lados) WITH ORDINALITY u(l, o)) AS lados_texto,
    i.posicao_inicio_m,
    i.posicao_fim_m,
    fn_posicao_para_km(i.posicao_inicio_m, t.marcador_valor_inicial, t.unidade_espaco_padrao, t.unidade_custom_divisor_m, t.geometry_sentido) AS km_inicial,
    fn_posicao_para_km(i.posicao_fim_m, t.marcador_valor_inicial, t.unidade_espaco_padrao, t.unidade_custom_divisor_m, t.geometry_sentido) AS km_final,
    i.dias,
    i.area,
    i.interdicao,
    i.obs,
    i.demanda_item_id,
    dmt.nome AS demanda_tipo,
    dm.numero AS demanda_numero,
    di.situacao AS demanda_situacao,
    x.medida,
        CASE
            WHEN x.medida = 'extensao'::text THEN x.ext * GREATEST(cardinality(i.lados), 1)::numeric
            ELSE NULL::numeric
        END AS extensao_programada_m,
        CASE
            WHEN x.medida = 'extensao'::text THEN round(COALESCE(ex.executada, 0::numeric), 3)
            ELSE NULL::numeric
        END AS extensao_executada_m,
        CASE
            WHEN x.medida = 'extensao'::text THEN round(100::numeric * COALESCE(ex.executada, 0::numeric) / (x.ext * GREATEST(cardinality(i.lados), 1)::numeric), 1)
            ELSE NULL::numeric
        END AS percentual_executado,
    COALESCE(ex.lancamentos, 0::bigint) AS lancamentos,
    ex.ultimo_lancamento,
    i.created_at,
    i.updated_at,
    i.absorvido_de
   FROM programacao_item i
     JOIN programacao_semana s ON s.id = i.semana_id
     JOIN obra_frente f ON f.id = i.frente_id
     JOIN obra_trecho t ON t.id = i.trecho_id
     LEFT JOIN obra_equipamento oe ON oe.id = i.equipamento_id
     LEFT JOIN equipe q ON q.id = i.equipe_id
     LEFT JOIN demanda_item di ON di.id = i.demanda_item_id
     LEFT JOIN demanda dm ON dm.id = di.demanda_id
     LEFT JOIN obra_demanda_tipo dmt ON dmt.id = dm.tipo_id
     CROSS JOIN LATERAL ( SELECT LEAST(i.posicao_inicio_m, COALESCE(i.posicao_fim_m, i.posicao_inicio_m)) AS lo,
            GREATEST(i.posicao_inicio_m, COALESCE(i.posicao_fim_m, i.posicao_inicio_m)) AS hi,
            abs(COALESCE(i.posicao_fim_m, i.posicao_inicio_m) - i.posicao_inicio_m) AS ext,
                CASE
                    WHEN (f.layout = ANY (ARRAY['area_lado'::text, 'area_tres_lados'::text, 'extensao'::text, 'extensao_lados'::text])) AND t.tipo = 'eixo'::text AND i.posicao_fim_m IS NOT NULL AND i.posicao_fim_m <> i.posicao_inicio_m THEN 'extensao'::text
                    ELSE 'contagem'::text
                END AS medida) x
     LEFT JOIN LATERAL ( WITH m AS (
                 SELECT p.data,
                    p.lado,
                    p.posicao_inicio_m AS pi,
                    COALESCE(p.posicao_fim_m, p.posicao_inicio_m) AS pf
                   FROM acompanhamento_producao p
                  WHERE p.obra_id = i.obra_id AND p.frente_id = i.frente_id AND p.trecho_id = i.trecho_id AND p.data >= s.inicio AND p.data <= (s.inicio + 6) AND (i.equipamento_id IS NULL OR p.equipamento_id = i.equipamento_id) AND (i.equipamento_id IS NOT NULL OR i.equipe_id IS NULL OR p.equipe_id = i.equipe_id) AND (p.lado IS NULL OR cardinality(i.lados) = 0 OR (p.lado = ANY (i.lados))) AND (t.tipo = 'area'::text OR x.medida = 'extensao'::text AND p.posicao_inicio_m < x.hi AND COALESCE(p.posicao_fim_m, p.posicao_inicio_m) > x.lo OR x.medida <> 'extensao'::text AND p.posicao_inicio_m <= x.hi AND COALESCE(p.posicao_fim_m, p.posicao_inicio_m) >= x.lo)
                ), seg AS (
                 SELECT u.lado,
                    GREATEST(m.pi, x.lo) AS a,
                    LEAST(m.pf, x.hi) AS b
                   FROM m
                     CROSS JOIN unnest(
                        CASE
                            WHEN cardinality(i.lados) = 0 THEN ARRAY[NULL::text]
                            ELSE i.lados
                        END) u(lado)
                  WHERE x.medida = 'extensao'::text AND (m.lado IS NULL OR u.lado IS NULL OR m.lado = u.lado)
                ), ord AS (
                 SELECT seg.a,
                    seg.b,
                    max(seg.b) OVER (PARTITION BY seg.lado ORDER BY seg.a, seg.b ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS ant
                   FROM seg
                  WHERE seg.b > seg.a
                )
         SELECT ( SELECT count(*) AS count
                   FROM m) AS lancamentos,
            ( SELECT max(m.data) AS max
                   FROM m) AS ultimo_lancamento,
            ( SELECT sum(GREATEST(0::numeric, ord.b - GREATEST(ord.a, COALESCE(ord.ant, ord.a)))) AS sum
                   FROM ord) AS executada) ex ON true;

-- O trecho do item que ficou sem lançamento na semana dele, por lado (as mesmas regras da execução do item).
create or replace function public.fn_programacao_item_lacunas(_item_id uuid)
returns table (lado text, de_m numeric, ate_m numeric)
language sql
stable
security definer
set search_path = public
as $$
  with it as (
    select i.id, i.obra_id, i.frente_id, i.trecho_id, i.equipe_id, i.equipamento_id, i.lados, s.inicio,
           least(i.posicao_inicio_m, i.posicao_fim_m) as lo, greatest(i.posicao_inicio_m, i.posicao_fim_m) as hi
      from public.programacao_item i
      join public.programacao_semana s on s.id = i.semana_id
      join public.obra_frente f on f.id = i.frente_id
      join public.obra_trecho t on t.id = i.trecho_id
     where i.id = _item_id
       and f.layout in ('area_lado', 'area_tres_lados', 'extensao', 'extensao_lados') and t.tipo = 'eixo'
       and i.posicao_fim_m is not null and i.posicao_fim_m <> i.posicao_inicio_m
  ), lados as (
    select u.l from it cross join unnest(case when cardinality(it.lados) = 0 then array[null::text] else it.lados end) u(l)
  ), seg as (
    select l.l as lado, greatest(p.posicao_inicio_m, it.lo) as a,
           least(coalesce(p.posicao_fim_m, p.posicao_inicio_m), it.hi) as b
      from it
      cross join lados l
      join public.acompanhamento_producao p
        on p.obra_id = it.obra_id and p.frente_id = it.frente_id and p.trecho_id = it.trecho_id
       and p.data between it.inicio and it.inicio + 6
       and (it.equipamento_id is null or p.equipamento_id = it.equipamento_id)
       and (it.equipamento_id is not null or it.equipe_id is null or p.equipe_id = it.equipe_id)
       and (p.lado is null or l.l is null or p.lado = l.l)
       and p.posicao_inicio_m < it.hi and coalesce(p.posicao_fim_m, p.posicao_inicio_m) > it.lo
  ), ord as (
    select s.lado, s.a, s.b,
           max(s.b) over (partition by s.lado order by s.a, s.b rows between unbounded preceding and 1 preceding) as ant
      from seg s where s.b > s.a
  )
  select o.lado, coalesce(greatest(o.ant, it.lo), it.lo), o.a
    from ord o cross join it
   where o.a - coalesce(greatest(o.ant, it.lo), it.lo) >= 1
  union all
  select l.l, coalesce(m.fim, it.lo), it.hi
    from lados l
    cross join it
    left join lateral (select max(s.b) as fim from seg s where s.lado is not distinct from l.l and s.b > s.a) m on true
   where it.hi - coalesce(m.fim, it.lo) >= 1
$$;

revoke execute on function public.fn_programacao_item_lacunas(uuid) from public, anon, authenticated;

create or replace function public.programacao_absorver(_obra_id uuid, _inicio date, _simular boolean default false)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ant uuid;
  v_sem record;
  r record;
  g record;
  n integer := 0;
  v_removidos integer := 0;
  v_ord integer;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para programar nesta obra' using errcode = '42501';
  end if;
  if _inicio is null then raise exception 'Informe a semana'; end if;
  if extract(isodow from _inicio) <> 1 then raise exception '%', public.fn_programacao_segunda_msg(_inicio); end if;
  select id into v_ant from public.programacao_semana where obra_id = _obra_id and inicio = _inicio - 7;
  if v_ant is null or not exists (select 1 from public.programacao_item where semana_id = v_ant) then
    if _simular then return 0; end if;
    raise exception 'A semana de % não tem programação', to_char(_inicio - 7, 'DD/MM/YYYY');
  end if;
  select id, situacao into v_sem from public.programacao_semana where obra_id = _obra_id and inicio = _inicio;
  if _simular then
    -- só conta o que entraria (cada lacuna por faixa vira um item), sem gravar nem criar a semana
    select count(*) into n
      from (
        select x.id, x.medida, x.lancamentos
          from public.vw_programacao_item_execucao x
          join public.obra_frente f on f.id = x.frente_id and f.ativa
          left join public.obra_equipamento e on e.id = x.equipamento_id
          left join public.equipe q on q.id = x.equipe_id
          left join public.demanda_item di on di.id = x.demanda_item_id
         where x.semana_id = v_ant
           and (x.equipamento_id is null or e.ativo)
           and (x.equipe_id is null or q.ativo)
           and (x.demanda_item_id is null or di.situacao in ('aberto', 'em_atendimento'))
           and not exists (select 1 from public.programacao_item k where k.semana_id = v_sem.id and k.absorvido_de = x.id)
      ) x
      cross join lateral (
        select 1 from (select distinct l.de_m, l.ate_m from public.fn_programacao_item_lacunas(x.id) l) g
         where x.medida = 'extensao'
        union all
        select 1 where x.medida <> 'extensao' and x.lancamentos = 0
      ) t;
    return n;
  end if;
  if v_sem.id is null then
    insert into public.programacao_semana (obra_id, inicio) values (_obra_id, _inicio) returning id, situacao into v_sem;
  elsif v_sem.situacao = 'enviada' then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(_inicio, 'DD/MM/YYYY');
  else
    -- a semana anterior pode ainda estar em curso: o que veio de um item dela é refeito com o executado de agora (o
    -- trecho feito depois sai), desde que nada do que veio dele tenha sido editado ou tenha lançamento nesta semana
    with fontes as (
      select k.absorvido_de as fonte
        from public.programacao_item k
        left join public.vw_programacao_item_execucao x on x.id = k.id
       where k.semana_id = v_sem.id and k.absorvido_de is not null
       group by k.absorvido_de
      having bool_and(k.updated_at <= k.created_at and coalesce(x.lancamentos, 0) = 0)
    ), fora as (
      delete from public.programacao_item k using fontes f
       where k.semana_id = v_sem.id and k.absorvido_de = f.fonte
      returning 1
    )
    select count(*) into v_removidos from fora;
  end if;
  select coalesce(max(ordem), 0) into v_ord from public.programacao_item where semana_id = v_sem.id;

  for r in
    select x.*, i.posicao_inicio_m > i.posicao_fim_m as decrescente
      from public.vw_programacao_item_execucao x
      join public.programacao_item i on i.id = x.id
      join public.obra_frente f on f.id = x.frente_id and f.ativa
      left join public.obra_equipamento e on e.id = x.equipamento_id
      left join public.equipe q on q.id = x.equipe_id
      left join public.demanda_item di on di.id = x.demanda_item_id
     where x.semana_id = v_ant
       and (x.equipamento_id is null or e.ativo)
       and (x.equipe_id is null or q.ativo)
       and (x.demanda_item_id is null or di.situacao in ('aberto', 'em_atendimento'))
       and not exists (select 1 from public.programacao_item k where k.semana_id = v_sem.id and k.absorvido_de = x.id)
     order by x.ordem, x.created_at
  loop
    if r.medida = 'extensao' then
      for g in
        select array_remove(array_agg(l.lado order by array_position(array['LD', 'CC', 'LE'], l.lado)), null) as lados,
               l.de_m, l.ate_m
          from public.fn_programacao_item_lacunas(r.id) l
         group by l.de_m, l.ate_m
         order by l.de_m
      loop
        v_ord := v_ord + 1;
        insert into public.programacao_item
          (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m,
           dias, area, interdicao, obs, ordem, demanda_item_id, absorvido_de)
        values
          (v_sem.id, _obra_id, r.frente_id, r.equipe_id, r.equipamento_id, r.trecho_id, g.lados,
           case when r.decrescente then g.ate_m else g.de_m end, case when r.decrescente then g.de_m else g.ate_m end,
           '{}', r.area, r.interdicao, r.obs, v_ord, r.demanda_item_id, r.id);
        n := n + 1;
      end loop;
    elsif r.lancamentos = 0 then
      v_ord := v_ord + 1;
      insert into public.programacao_item
        (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m,
         dias, area, interdicao, obs, ordem, demanda_item_id, absorvido_de)
      select v_sem.id, _obra_id, i.frente_id, i.equipe_id, i.equipamento_id, i.trecho_id, i.lados, i.posicao_inicio_m,
             i.posicao_fim_m, '{}', i.area, i.interdicao, i.obs, v_ord, r.demanda_item_id, i.id
        from public.programacao_item i where i.id = r.id;
      n := n + 1;
    end if;
  end loop;
  -- o saldo: positivo = itens que entraram; negativo = itens que saíram porque foram executados na anterior
  return n - v_removidos;
end
$$;

comment on function public.programacao_absorver(uuid, date, boolean) is
  'Traz para a semana o que a anterior não executou: o trecho sem lançamento (por lado) e o item de contagem sem '
  'lançamento. Não repete o que já foi trazido. Cada semana é medida sozinha: o que não for feito volta para a próxima. '
  'Chamada de novo, refaz o que veio sem lançamento e sem edição (a anterior pode ter avançado) e devolve o saldo. '
  'Com _simular, só conta quantos itens entrariam (a tela avisa e o envio da semana traz antes).';

revoke execute on function public.programacao_absorver(uuid, date, boolean) from public, anon;
grant execute on function public.programacao_absorver(uuid, date, boolean) to authenticated;
