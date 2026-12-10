-- 0102: a meta por dia passa da frente para o serviço da conserva.
--
-- A meta de produção por dia de trabalho, por lado ({"LD": 960, "CC": 5694, "LE": 1248}, ou {"total": n}), na unidade
-- da forma de medir (m² na área, m na extensão), era da frente (obra_frente.meta_diaria). Ela passa a ser marcada no
-- cadastro do serviço (servico_parametro.meta_diaria; vazio = sem meta):
--   1. a coluna nova e o gatilho que confere os lados e os valores;
--   2. a meta de cada frente com um serviço só vai para esse serviço; a coluna da frente sai;
--   3. conserva_servico_salvar grava a meta (a chave meta_diaria; null apaga);
--   4. conserva_mapa soma as metas dos serviços do filtro (ou, sem eles, dos serviços das frentes do filtro);
--   5. a prontidão leva os serviços a Planejamento › Locais e serviços e o resto do cadastro à Parametrização.

alter table public.servico_parametro add column if not exists meta_diaria jsonb;
comment on column public.servico_parametro.meta_diaria is
  'Meta de produção por dia de trabalho, por lado ({"LD":960,"CC":5694,"LE":1248}) ou {"total":n}, na unidade da forma de medir (m² na área, m na extensão). Null = sem meta.';

create or replace function public.fn_servico_parametro_meta()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  r record;
begin
  if new.meta_diaria is null or (tg_op = 'UPDATE' and new.meta_diaria is not distinct from old.meta_diaria) then
    return new;
  end if;
  if jsonb_typeof(new.meta_diaria) = 'number' then
    new.meta_diaria := jsonb_build_object('total', new.meta_diaria);
  end if;
  if jsonb_typeof(new.meta_diaria) <> 'object' then
    raise exception 'A meta por dia do serviço é por lado: {"LD": 960, "CC": 5694, "LE": 1248} (ou {"total": n})';
  end if;
  for r in select key, value from jsonb_each(new.meta_diaria) loop
    if r.key not in ('LD', 'CC', 'LE', 'total') then
      raise exception 'Lado inválido na meta por dia do serviço: % (use LD, CC, LE ou total)', r.key;
    end if;
    if jsonb_typeof(r.value) <> 'number' or (r.value #>> '{}')::numeric <= 0 then
      raise exception 'A meta por dia do lado % deve ser um número maior que zero', r.key;
    end if;
  end loop;
  if new.meta_diaria = '{}'::jsonb then new.meta_diaria := null; end if;
  return new;
end
$$;
revoke execute on function public.fn_servico_parametro_meta() from public, authenticated;

drop trigger if exists trg_servico_parametro_meta on public.servico_parametro;
create trigger trg_servico_parametro_meta
  before insert or update of meta_diaria on public.servico_parametro
  for each row execute function public.fn_servico_parametro_meta();

-- a meta de cada frente com um serviço só vai para esse serviço (frente com vários serviços: a meta não tem dono)
do $$
declare
  n integer;
begin
  update public.servico_parametro p
     set meta_diaria = fr.meta_diaria
    from public.obra_frente fr
    join public.obra_frente_servico fs on fs.frente_id = fr.id
   where fr.meta_diaria is not null
     and p.item_orcamentario_id = fs.item_orcamentario_id
     and p.meta_diaria is null
     and (select count(*) from public.obra_frente_servico x where x.frente_id = fr.id) = 1;
  select count(*) into n from public.obra_frente fr
   where fr.meta_diaria is not null
     and (select count(*) from public.obra_frente_servico x where x.frente_id = fr.id) <> 1;
  if n > 0 then
    raise notice '% frente(s) com meta e mais de um serviço (ou nenhum): a meta não foi levada', n;
  end if;
end
$$;

-- a frente deixa de ter meta
create or replace function public.fn_obra_frente_antes()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  new.nome := btrim(new.nome);
  if new.contrato_id is not null
     and (tg_op = 'INSERT' or new.contrato_id is distinct from old.contrato_id
          or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.obra_contrato c where c.id = new.contrato_id and c.obra_id = new.obra_id) then
    raise exception 'Contrato de outra obra';
  end if;
  new.updated_at := now();
  return new;
end
$function$;

alter table public.obra_frente drop column if exists meta_diaria;

-- cadastro do serviço com a meta por dia
CREATE OR REPLACE FUNCTION public.conserva_servico_salvar(_obra_id uuid, _servico jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_desc text;
  v_un text;
  v_cod text;
  v_qtd numeric;
  v_serv uuid;
  v_item_id uuid;
  v_desc_atual text;
  v_un_atual text;
  n integer;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para cadastrar serviços nesta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_servico) is distinct from 'object' then
    raise exception '_servico deve ser um objeto com a descrição, a unidade e a forma de medir';
  end if;
  if (select modalidade from public.obras where id = _obra_id) is distinct from 'conserva' then
    raise exception 'Serviço sem composição só é cadastrado em obra de conserva: nas demais, o serviço vem do orçamento';
  end if;
  if nullif(_servico->>'preco_venda', '') is not null or nullif(_servico->>'venda_unitaria', '') is not null then
    raise exception 'O preço de venda não é gravado no serviço: ele fica na planilha de venda do orçamento';
  end if;
  v_id := nullif(_servico->>'id', '')::uuid;
  v_desc := nullif(btrim(_servico->>'descricao'), '');
  v_un := nullif(btrim(_servico->>'unidade'), '');
  v_cod := nullif(btrim(_servico->>'codigo'), '');
  v_qtd := nullif(_servico->>'quantidade', '')::numeric;
  if v_qtd < 0 then raise exception 'A quantidade do serviço não pode ser negativa'; end if;

  if v_id is null then
    if v_desc is null then raise exception 'Informe a descrição do serviço'; end if;
    if v_un is null then raise exception 'Informe a unidade do serviço'; end if;
  else
    select i.id, i.servico_id, i.descricao, i.unidade_referencia into v_item_id, v_serv, v_desc_atual, v_un_atual
      from public.item_orcamentario i
     where i.id = v_id and i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null;
    if v_item_id is null then raise exception 'Serviço não encontrado nesta obra'; end if;
  end if;

  if v_serv is null then
    -- o serviço de custo, sem composição
    if v_cod is null then
      perform pg_advisory_xact_lock(hashtext('conserva_servico:' || _obra_id::text));
      select coalesce(max(substring(codigo from '^CS([0-9]+)$')::integer), 0) + 1 into n
        from public.servico where obra_id = _obra_id;
      v_cod := 'CS' || lpad(n::text, 3, '0');
    elsif exists (select 1 from public.servico where obra_id = _obra_id and codigo = v_cod) then
      raise exception 'Já existe um serviço com o código "%" nesta obra', v_cod;
    end if;
    if coalesce(v_un, v_un_atual) is null then
      raise exception 'Informe a unidade do serviço';
    end if;
    insert into public.servico (obra_id, codigo, nome, unidade)
    values (_obra_id, v_cod, coalesce(v_desc, v_desc_atual), coalesce(v_un, v_un_atual))
    returning id into v_serv;
  elsif not exists (select 1 from public.cpu c where c.servico_id = v_serv)
    and not exists (select 1 from public.servico_cpu_link l where l.servico_id = v_serv) then
    -- serviço sem composição: o nome, a unidade e o código acompanham o cadastro (com composição, não: são dela)
    if v_cod is not null
       and exists (select 1 from public.servico where obra_id = _obra_id and codigo = v_cod and id <> v_serv) then
      raise exception 'Já existe um serviço com o código "%" nesta obra', v_cod;
    end if;
    update public.servico
       set nome = coalesce(v_desc, nome), unidade = coalesce(v_un, unidade), codigo = coalesce(v_cod, codigo)
     where id = v_serv
       and (nome is distinct from coalesce(v_desc, nome) or unidade is distinct from coalesce(v_un, unidade)
            or codigo is distinct from coalesce(v_cod, codigo));
  end if;

  if v_id is null then
    insert into public.item_orcamentario
      (obra_id, tipo, descricao, servico_id, unidade_referencia, qtd_ref_modo, quantidade_referencia)
    values (_obra_id, 'servico_grupo', v_desc, v_serv, v_un, 'manual', coalesce(v_qtd, 0))
    returning id into v_id;
  else
    update public.item_orcamentario
       set descricao = coalesce(v_desc, descricao),
           servico_id = v_serv,
           unidade_referencia = coalesce(v_un, unidade_referencia),
           quantidade_referencia = case when v_qtd is not null and qtd_ref_modo = 'manual' then v_qtd
                                        else quantidade_referencia end
     where id = v_id
       and (descricao is distinct from coalesce(v_desc, descricao)
            or servico_id is distinct from v_serv
            or unidade_referencia is distinct from coalesce(v_un, unidade_referencia)
            or (v_qtd is not null and qtd_ref_modo = 'manual' and quantidade_referencia is distinct from v_qtd));
  end if;

  -- parametrização do lançamento: o que não veio fica como está (ou no padrão, se a linha é nova). Os valores vêm
  -- direto do pedido: num `on conflict`, a linha proposta já teria passado pelo gatilho com a forma padrão.
  if exists (select 1 from public.servico_parametro where item_orcamentario_id = v_id) then
    update public.servico_parametro p set
      modo_medicao = case when _servico ? 'modo_medicao'
                          then coalesce(nullif(_servico->>'modo_medicao', ''), 'quantidade') else p.modo_medicao end,
      medida_fator = case when _servico ? 'medida_fator'
                          then coalesce(nullif(_servico->>'medida_fator', '')::numeric, 1) else p.medida_fator end,
      pede_lado = case when _servico ? 'pede_lado' then coalesce((_servico->>'pede_lado')::boolean, false) else p.pede_lado end,
      pede_faixa = case when _servico ? 'pede_faixa' then coalesce((_servico->>'pede_faixa')::boolean, false) else p.pede_faixa end,
      pede_chuva = case when _servico ? 'pede_chuva' then coalesce((_servico->>'pede_chuva')::boolean, false) else p.pede_chuva end,
      pede_gps = case when _servico ? 'pede_gps' then coalesce((_servico->>'pede_gps')::boolean, false) else p.pede_gps end,
      exige_local = case when _servico ? 'exige_local' then coalesce((_servico->>'exige_local')::boolean, false) else p.exige_local end,
      habilita_obs = case when _servico ? 'habilita_obs' then coalesce((_servico->>'habilita_obs')::boolean, true) else p.habilita_obs end,
      controla_material = case when _servico ? 'controla_material'
                               then coalesce((_servico->>'controla_material')::boolean, false) else p.controla_material end,
      material_recurso_id = case when _servico ? 'material_recurso_id'
                                 then nullif(_servico->>'material_recurso_id', '')::uuid else p.material_recurso_id end,
      material_unidade = case when _servico ? 'material_unidade'
                              then nullif(btrim(_servico->>'material_unidade'), '') else p.material_unidade end,
      material_obrigatorio = case when _servico ? 'material_obrigatorio'
                                  then coalesce((_servico->>'material_obrigatorio')::boolean, true) else p.material_obrigatorio end,
      meta_diaria = case when _servico ? 'meta_diaria' then nullif(_servico->'meta_diaria', 'null'::jsonb) else p.meta_diaria end
     where p.item_orcamentario_id = v_id;
  else
    insert into public.servico_parametro
      (item_orcamentario_id, obra_id, modo_medicao, medida_fator, pede_lado, pede_faixa, pede_chuva, pede_gps,
       exige_local, habilita_obs, controla_material, material_recurso_id, material_unidade, material_obrigatorio,
       meta_diaria)
    values (
      v_id, _obra_id,
      coalesce(nullif(_servico->>'modo_medicao', ''), 'quantidade'),
      coalesce(nullif(_servico->>'medida_fator', '')::numeric, 1),
      coalesce((_servico->>'pede_lado')::boolean, false),
      coalesce((_servico->>'pede_faixa')::boolean, false),
      coalesce((_servico->>'pede_chuva')::boolean, false),
      coalesce((_servico->>'pede_gps')::boolean, false),
      coalesce((_servico->>'exige_local')::boolean, false),
      coalesce((_servico->>'habilita_obs')::boolean, true),
      coalesce((_servico->>'controla_material')::boolean, false),
      nullif(_servico->>'material_recurso_id', '')::uuid,
      nullif(btrim(_servico->>'material_unidade'), ''),
      coalesce((_servico->>'material_obrigatorio')::boolean, true),
      nullif(_servico->'meta_diaria', 'null'::jsonb));
  end if;
  return v_id;
end
$function$;

-- diagrama: a meta vem dos serviços
CREATE OR REPLACE FUNCTION public.conserva_mapa(_obra_id uuid, _trecho_id uuid, _filtro jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t record;
  f jsonb := coalesce(_filtro, '{}'::jsonb);
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_passo numeric;
  v_de date;
  v_ate date;
  v_ciclo integer;
  v_de_ef date;
  v_frentes uuid[];
  v_servicos uuid[];
  v_lados text[];
  v_tok text;
  v_cod text;
  v_mem uuid;
  v_meta_base text;
  v_meta_serv uuid[];
  v_div numeric;
  v_m0 numeric;
  v_r numeric;
  v_off numeric;
  v_kmax integer;
  v_lo numeric;
  v_hi numeric;
  v_a numeric;
  v_b numeric;
  v_res jsonb;
begin
  if not public.chamada_autorizada(_obra_id, 'operacao') then
    raise exception 'Sem acesso ao mapa desta obra' using errcode = '42501';
  end if;
  select id, obra_id, nome, tipo, comprimento_m, lado_rotulos, marcador_valor_inicial, unidade_espaco_padrao,
         unidade_custom_divisor_m, geometry_sentido
    into t from public.obra_trecho where id = _trecho_id and obra_id = _obra_id;
  if t.id is null then raise exception 'Local não encontrado nesta obra'; end if;
  if t.tipo <> 'eixo' then raise exception 'O mapa é por faixa de km: o local "%" é uma área', t.nome; end if;
  if jsonb_typeof(f) <> 'object' then
    raise exception '_filtro deve ser um objeto { frentes?, servicos?, lados?, de?, ate?, ciclo_dias?, passo_m?, km_inicial?, km_final?, memoria_servico_id? }';
  end if;

  v_passo := coalesce(nullif(f->>'passo_m', '')::numeric, 1000);
  if v_passo not in (200, 500, 1000) then
    raise exception 'passo_m deve ser 1.000, 500 ou 200 m (veio %)', v_passo;
  end if;
  v_ate := coalesce(public.fn_data_texto(f->>'ate', 'ate'), v_hoje);
  v_de := public.fn_data_texto(f->>'de', 'de');
  if v_de > v_ate then
    raise exception 'O início do período (%) é depois do fim (%)', to_char(v_de, 'DD/MM/YYYY'), to_char(v_ate, 'DD/MM/YYYY');
  end if;
  v_de_ef := v_de;
  if nullif(f->>'ciclo_dias', '') is not null then
    v_ciclo := (f->>'ciclo_dias')::integer;
    if v_ciclo < 1 or v_ciclo > 3660 then raise exception 'ciclo_dias deve ser de 1 a 3.660 dias'; end if;
    v_de_ef := greatest(coalesce(v_de, v_ate - v_ciclo + 1), v_ate - v_ciclo + 1);
  end if;

  if f ? 'frentes' and f->'frentes' <> 'null'::jsonb then
    select array_agg(distinct x::uuid) into v_frentes
      from jsonb_array_elements_text(case jsonb_typeof(f->'frentes') when 'array' then f->'frentes'
                                          else jsonb_build_array(f->'frentes') end) x;
    if exists (select 1 from unnest(v_frentes) u
                where not exists (select 1 from public.obra_frente fr where fr.id = u and fr.obra_id = _obra_id)) then
      raise exception 'Frente de outra obra (ou inexistente) no filtro do mapa';
    end if;
  end if;
  if f ? 'servicos' and f->'servicos' <> 'null'::jsonb then
    select array_agg(distinct x::uuid) into v_servicos
      from jsonb_array_elements_text(case jsonb_typeof(f->'servicos') when 'array' then f->'servicos'
                                          else jsonb_build_array(f->'servicos') end) x;
    if exists (select 1 from unnest(v_servicos) u
                where not exists (select 1 from public.item_orcamentario i where i.id = u and i.obra_id = _obra_id)) then
      raise exception 'Serviço de outra obra (ou inexistente) no filtro do mapa';
    end if;
  end if;
  -- a meta por dia é do serviço: soma a dos serviços do filtro ou, sem eles, a dos serviços das frentes do filtro
  v_meta_serv := coalesce(v_servicos, (select array_agg(distinct fs.item_orcamentario_id)
                                         from public.obra_frente_servico fs where fs.frente_id = any (v_frentes)));
  if v_meta_serv is not null then
    select case when bool_and(p.modo_medicao = 'extensao_largura') then 'area'
                when bool_and(p.modo_medicao = 'extensao') then 'extensao' end
      into v_meta_base from public.servico_parametro p where p.item_orcamentario_id = any (v_meta_serv);
  end if;
  if f ? 'lados' and f->'lados' <> 'null'::jsonb then
    v_lados := '{}';
    for v_tok in
      select btrim(x) from jsonb_array_elements_text(case jsonb_typeof(f->'lados') when 'array' then f->'lados'
                                                          else jsonb_build_array(f->'lados') end) x
       where nullif(btrim(x), '') is not null
    loop
      v_cod := case when upper(v_tok) in ('LD', 'CC', 'LE') then upper(v_tok) end;
      if v_cod is null and t.lado_rotulos is not null then
        select key into v_cod from jsonb_each_text(t.lado_rotulos) where lower(btrim(value)) = lower(v_tok) limit 1;
      end if;
      if v_cod is null or t.lado_rotulos is null or not (t.lado_rotulos ? v_cod) then
        raise exception 'O local "%" não tem o lado "%"', t.nome, v_tok;
      end if;
      v_lados := v_lados || v_cod;
    end loop;
    if cardinality(v_lados) = 0 then v_lados := null; end if;
  end if;
  v_mem := nullif(f->>'memoria_servico_id', '')::uuid;

  -- o trecho do local a mapear
  v_lo := 0;
  v_hi := t.comprimento_m;
  if nullif(f->>'km_inicial', '') is not null or nullif(f->>'km_final', '') is not null then
    if nullif(f->>'km_inicial', '') is null or nullif(f->>'km_final', '') is null then
      raise exception 'Informe km_inicial e km_final juntos';
    end if;
    v_a := public.fn_trecho_posicao_km(_trecho_id, (f->>'km_inicial')::numeric);
    v_b := public.fn_trecho_posicao_km(_trecho_id, (f->>'km_final')::numeric);
    v_lo := greatest(least(v_a, v_b), 0);
    v_hi := least(greatest(v_a, v_b), t.comprimento_m);
    if v_hi <= v_lo then
      raise exception 'O trecho de km % a % fica fora do local "%"', f->>'km_inicial', f->>'km_final', t.nome;
    end if;
  end if;

  -- faixas alinhadas à numeração do local: M = valor inicial × divisor ± posição; corte onde M é múltiplo do passo
  v_div := case t.unidade_espaco_padrao when 'km' then 1000 when 'estaca' then 20 when 'm' then 1
                else coalesce(nullif(t.unidade_custom_divisor_m, 0), 1) end;
  v_m0 := coalesce(t.marcador_valor_inicial, 0) * v_div;
  v_r := mod(mod(v_m0, v_passo) + v_passo, v_passo);
  v_off := case when t.geometry_sentido = 'invertido' then v_r else mod(v_passo - v_r, v_passo) end;
  if v_off = 0 then v_off := v_passo; end if;

  v_kmax := case when t.comprimento_m <= v_off then 0 else ceil((t.comprimento_m - v_off) / v_passo)::integer end;

  -- faixa k: [0, v_off] para k = 0; [v_off + (k − 1) × passo, v_off + k × passo] depois; a última termina no fim do
  -- local. Cada lançamento (e cada faixa da memória) vai às faixas que toca pela conta, sem junção por intervalo.
  with fx as materialized (
    select row_number() over (order by x.k) as ordem, x.k, x.lo, x.hi
      from (select g as k,
                   case when g = 0 then 0::numeric else v_off + (g - 1) * v_passo end as lo,
                   case when g = v_kmax then t.comprimento_m else least(v_off + g * v_passo, t.comprimento_m) end as hi
              from generate_series(0, v_kmax) g) x
     where x.hi > x.lo and x.hi > v_lo and x.lo < v_hi
  ), unica as (
    select fs.item_orcamentario_id as item, (array_agg(fs.frente_id))[1] as frente_id
      from public.obra_frente_servico fs
     where fs.obra_id = _obra_id
     group by fs.item_orcamentario_id
    having count(*) = 1
  ), lanc0 as (
    select p.id, p.data, coalesce(p.lado, '-') as lk, p.item_orcamentario_id as item,
           coalesce(p.frente_id, u.frente_id) as frente_id,
           least(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as a,
           greatest(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as b,
           p.quantidade * p.fator_conversao as qtd,
           coalesce(sv.unidade, io.unidade_referencia, p.unidade) as unidade,
           (v_de_ef is null or p.data >= v_de_ef) as no_ciclo
      from public.acompanhamento_producao p
      left join unica u on p.frente_id is null and u.item = p.item_orcamentario_id
      left join public.item_orcamentario io on io.id = p.item_orcamentario_id
      left join public.servico sv on sv.id = io.servico_id
     where p.obra_id = _obra_id and p.trecho_id = _trecho_id and p.posicao_inicio_m is not null
       and p.data <= v_ate and (v_de is null or p.data >= v_de)
       and (v_frentes is null or coalesce(p.frente_id, u.frente_id) = any (v_frentes))
       and (v_servicos is null or p.item_orcamentario_id = any (v_servicos))
       and (v_lados is null or p.lado = any (v_lados))
       and greatest(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) >= v_lo
       and least(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) <= v_hi
  ), lanc_todos as materialized (
    select l.*, k.k1,
           case when l.b = l.a then k.k1 when l.b <= v_off then 0
                else least(ceil((l.b - v_off) / v_passo)::integer, v_kmax) end as k2
      from lanc0 l
      cross join lateral (
        select case when l.a < v_off then 0 else least(floor((l.a - v_off) / v_passo)::integer + 1, v_kmax) end as k1) k
  ), lx as materialized (
    -- lançamento × faixa que ele toca (o de extensão, com sobreposição; o ponto, na faixa em que cai)
    select l.id, l.data, l.lk, l.item, l.frente_id, l.a, l.b, l.qtd, l.unidade, l.no_ciclo, fx.ordem, fx.lo, fx.hi
      from lanc_todos l
      cross join lateral generate_series(l.k1, l.k2) g(k)
      join fx on fx.k = g.k
     where l.b = l.a or least(l.b, fx.hi) > greatest(l.a, fx.lo)
  ), ld as (
    select k.lado, k.lado as lk, t.lado_rotulos ->> k.lado as rotulo, k.o
      from unnest(array['LD', 'CC', 'LE']) with ordinality as k(lado, o)
     where t.lado_rotulos ? k.lado and (v_lados is null or k.lado = any (v_lados))
    union all
    select null, '-', case when t.lado_rotulos is null then null else 'Sem lado' end, 4
     where t.lado_rotulos is null or exists (select 1 from lanc_todos l where l.lk = '-')
  ), seg as (
    select x.ordem, x.lk, greatest(x.a, x.lo) as sa, least(x.b, x.hi) as sb
      from lx x
     where x.no_ciclo and x.b > x.a
  ), seg2 as (
    select s.*, max(s.sb) over (partition by s.ordem, s.lk order by s.sa, s.sb
                                rows between unbounded preceding and 1 preceding) as ant
      from seg s
  ), ilha1 as (
    select s.ordem, s.lk, s.sa, s.sb,
           sum(case when s.ant is null or s.sa > s.ant then 1 else 0 end)
             over (partition by s.ordem, s.lk order by s.sa, s.sb rows unbounded preceding) as g
      from seg2 s
  ), ilha as (
    select i.ordem, i.lk, min(i.sa) as ia, max(i.sb) as ib from ilha1 i group by i.ordem, i.lk, i.g
  ), cob as (
    select i.ordem, i.lk, sum(i.ib - i.ia) as ext from ilha i group by i.ordem, i.lk
  ), mem0 as (
    select coalesce(m.lado, '-') as lk, m.posicao_inicio_m as ma, m.posicao_fim_m as mb, m.area_m2,
           case when m.posicao_inicio_m < v_off then 0
                else least(floor((m.posicao_inicio_m - v_off) / v_passo)::integer + 1, v_kmax) end as k1,
           case when m.posicao_fim_m <= v_off then 0
                else least(ceil((m.posicao_fim_m - v_off) / v_passo)::integer, v_kmax) end as k2
      from public.obra_trecho_memoria m
     where m.trecho_id = _trecho_id and m.item_orcamentario_id is not distinct from v_mem
       and (v_lados is null or m.lado = any (v_lados))
       and m.posicao_fim_m > v_lo and m.posicao_inicio_m < v_hi
  ), memx as materialized (
    select fx.ordem, m.lk, m.ma, m.mb, m.area_m2, fx.lo, fx.hi
      from mem0 m
      cross join lateral generate_series(m.k1, m.k2) g(k)
      join fx on fx.k = g.k
     where least(m.mb, fx.hi) > greatest(m.ma, fx.lo)
  ), memf as (
    select m.ordem, m.lk, sum(m.area_m2 * (least(m.mb, m.hi) - greatest(m.ma, m.lo)) / (m.mb - m.ma)) as area
      from memx m
     group by m.ordem, m.lk
  ), memc as (
    select i.ordem, i.lk, sum(m.area_m2 * (least(m.mb, i.ib) - greatest(m.ma, i.ia)) / (m.mb - m.ma)) as area
      from ilha i join memx m on m.ordem = i.ordem and m.lk = i.lk and m.ma < i.ib and m.mb > i.ia
     group by i.ordem, i.lk
  ), qf as (
    select x.ordem, x.lk, x.id, x.item, x.data, x.unidade,
           case when x.b > x.a then x.qtd * (least(x.b, x.hi) - greatest(x.a, x.lo)) / (x.b - x.a) else x.qtd end as q
      from lx x
     where x.no_ciclo
  ), qun as (
    select q.ordem, q.lk, q.unidade, sum(q.q) as q from qf q group by q.ordem, q.lk, q.unidade
  ), qj as (
    select q.ordem, q.lk,
           jsonb_agg(jsonb_build_object('unidade', q.unidade, 'quantidade', round(q.q, 4)) order by q.unidade) as quantidades
      from qun q group by q.ordem, q.lk
  ), qn as (
    select q.ordem, q.lk, count(distinct q.id) as n from qf q group by q.ordem, q.lk
  ), ult as (
    select x.ordem, x.lk, max(x.data) as ultima from lx x group by x.ordem, x.lk
  ), grade as materialized (
    select fx.ordem, fx.lo, fx.hi, ld.lado, ld.lk, ld.rotulo, ld.o,
           round(coalesce(cob.ext, 0), 3) as ext,
           round(memf.area, 2) as area_mem,
           round(coalesce(memc.area, 0), 2) as area_cob,
           coalesce(qn.n, 0) as n,
           ult.ultima,
           qj.quantidades
      from fx
      cross join ld
      left join cob on cob.ordem = fx.ordem and cob.lk = ld.lk
      left join memf on memf.ordem = fx.ordem and memf.lk = ld.lk
      left join memc on memc.ordem = fx.ordem and memc.lk = ld.lk
      left join qn on qn.ordem = fx.ordem and qn.lk = ld.lk
      left join ult on ult.ordem = fx.ordem and ult.lk = ld.lk
      left join qj on qj.ordem = fx.ordem and qj.lk = ld.lk
  ), gl as (
    select g.ordem,
           jsonb_agg(jsonb_build_object(
             'lado', g.lado, 'rotulo', g.rotulo,
             'extensao_executada_m', g.ext,
             'percentual_extensao', round(100 * g.ext / (g.hi - g.lo), 1),
             'area_memoria_m2', g.area_mem,
             'area_coberta_m2', case when g.area_mem is not null then g.area_cob end,
             'percentual_coberto', case when coalesce(g.area_mem, 0) > 0 then round(100 * g.area_cob / g.area_mem, 1)
                                        else round(100 * g.ext / (g.hi - g.lo), 1) end,
             'lancamentos', g.n,
             'ultima_execucao', g.ultima,
             'dias_desde_ultima', v_ate - g.ultima,
             'quantidades', coalesce(g.quantidades, '[]'::jsonb))
             order by g.o) as lados
      from grade g group by g.ordem
  ), tl as (
    select g.lado, g.lk, g.rotulo, g.o,
           sum(g.hi - g.lo) as ext_total, sum(g.ext) as ext_exec, sum(g.area_mem) as area_mem,
           sum(g.area_cob) filter (where g.area_mem is not null) as area_cob,
           max(g.ultima) as ultima
      from grade g group by g.lado, g.lk, g.rotulo, g.o
  ), tln as (
    select q.lk, count(distinct q.id) as n from qf q group by q.lk
  ), tlu as (
    select q.lk, jsonb_agg(jsonb_build_object('unidade', q.unidade, 'quantidade', round(q.q, 4)) order by q.unidade) as quantidades
      from (select q.lk, q.unidade, sum(q.q) as q from qf q group by q.lk, q.unidade) q
     group by q.lk
  ), tlm as (
    select tl.*, (select sum((p.meta_diaria ->> (case when tl.lk = '-' then 'total' else tl.lk end))::numeric)
                    from public.servico_parametro p where p.item_orcamentario_id = any (v_meta_serv)) as meta
      from tl
  )
  select jsonb_build_object(
    'trecho', jsonb_build_object(
      'id', t.id, 'nome', t.nome, 'comprimento_m', t.comprimento_m, 'unidade', t.unidade_espaco_padrao,
      'marcador_valor_inicial', t.marcador_valor_inicial, 'geometry_sentido', t.geometry_sentido,
      'km_inicial', public.fn_posicao_para_km(0, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                              t.unidade_custom_divisor_m, t.geometry_sentido),
      'km_final', public.fn_posicao_para_km(t.comprimento_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                            t.unidade_custom_divisor_m, t.geometry_sentido),
      'lados', coalesce((select jsonb_agg(jsonb_build_object('lado', k, 'rotulo', t.lado_rotulos ->> k)
                                          order by array_position(array['LD', 'CC', 'LE'], k))
                           from jsonb_object_keys(t.lado_rotulos) k), '[]'::jsonb)),
    'filtro', jsonb_build_object(
      'frentes', to_jsonb(v_frentes), 'servicos', to_jsonb(v_servicos), 'lados', to_jsonb(v_lados),
      'de', v_de, 'ate', v_ate, 'ciclo_dias', v_ciclo, 'ciclo_de', case when v_ciclo is not null then v_de_ef end,
      'passo_m', v_passo, 'memoria_servico_id', v_mem,
      'posicao_inicio_m', v_lo, 'posicao_fim_m', v_hi),
    'faixas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ordem', fx.ordem, 'posicao_inicio_m', fx.lo, 'posicao_fim_m', fx.hi, 'extensao_m', fx.hi - fx.lo,
               'km_inicial', public.fn_posicao_para_km(fx.lo, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                                       t.unidade_custom_divisor_m, t.geometry_sentido),
               'km_final', public.fn_posicao_para_km(fx.hi, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                                     t.unidade_custom_divisor_m, t.geometry_sentido),
               'lados', gl.lados)
             order by fx.ordem)
        from fx join gl on gl.ordem = fx.ordem), '[]'::jsonb),
    'lados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'lado', x.lado, 'rotulo', x.rotulo,
               'extensao_m', x.ext_total, 'extensao_executada_m', round(x.ext_exec, 3),
               'area_memoria_m2', round(x.area_mem, 2), 'area_coberta_m2', round(x.area_cob, 2),
               'percentual_coberto', case when coalesce(x.area_mem, 0) > 0 then round(100 * x.area_cob / x.area_mem, 1)
                                          when x.ext_total > 0 then round(100 * x.ext_exec / x.ext_total, 1) end,
               'lancamentos', coalesce(tln.n, 0),
               'quantidades', coalesce(tlu.quantidades, '[]'::jsonb),
               'ultima_execucao', x.ultima,
               'meta_diaria', x.meta,
               'dias_para_completar',
                 case when x.meta > 0 and v_meta_base = 'area' and coalesce(x.area_mem, 0) > 0
                        then ceil(greatest(x.area_mem - coalesce(x.area_cob, 0), 0) / x.meta)
                      when x.meta > 0 and v_meta_base = 'extensao'
                        then ceil(greatest(x.ext_total - x.ext_exec, 0) / x.meta) end)
             order by x.o)
        from tlm x
        left join tln on tln.lk = x.lk
        left join tlu on tlu.lk = x.lk), '[]'::jsonb),
    'totais', (
      select jsonb_build_object(
               'extensao_m', (select sum(fx.hi - fx.lo) from fx),
               'extensao_lados_m', sum(x.ext_total),
               'extensao_executada_m', round(sum(x.ext_exec), 3),
               'area_memoria_m2', round(sum(x.area_mem), 2),
               'area_coberta_m2', round(sum(x.area_cob), 2),
               'percentual_coberto', case when coalesce(sum(x.area_mem), 0) > 0
                                            then round(100 * coalesce(sum(x.area_cob), 0) / sum(x.area_mem), 1)
                                          when sum(x.ext_total) > 0 then round(100 * sum(x.ext_exec) / sum(x.ext_total), 1) end,
               'lancamentos', (select count(distinct q.id) from qf q),
               'quantidades', coalesce((
                 select jsonb_agg(jsonb_build_object('unidade', u.unidade, 'quantidade', round(u.q, 4)) order by u.unidade)
                   from (select q.unidade, sum(q.q) as q from qf q group by q.unidade) u), '[]'::jsonb),
               'ultima_execucao', max(x.ultima))
        from tl x),
    'servicos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'item_orcamentario_id', s.item, 'descricao', i.descricao, 'unidade', s.unidade,
               'lancamentos', s.n, 'quantidade', round(s.q, 4))
             order by i.ordem, i.codigo)
        from (select q.item, q.unidade, count(distinct q.id) as n, sum(q.q) as q from qf q group by q.item, q.unidade) s
        left join public.item_orcamentario i on i.id = s.item), '[]'::jsonb),
    'frentes', coalesce((
      select jsonb_agg(jsonb_build_object('id', fr.id, 'nome', fr.nome, 'layout', fr.layout)
                       order by fr.ordem, fr.nome)
        from public.obra_frente fr
       where fr.id = any (v_frentes)
          or (v_frentes is null and fr.id in (select distinct q.frente_id from lanc_todos q where q.no_ciclo))), '[]'::jsonb),
    'sem_posicao', (
      select count(*)
        from public.acompanhamento_producao p
        left join unica u on p.frente_id is null and u.item = p.item_orcamentario_id
       where p.obra_id = _obra_id and p.trecho_id = _trecho_id and p.posicao_inicio_m is null
         and p.data <= v_ate and (v_de_ef is null or p.data >= v_de_ef)
         and (v_frentes is null or coalesce(p.frente_id, u.frente_id) = any (v_frentes))
         and (v_servicos is null or p.item_orcamentario_id = any (v_servicos))))
    into v_res;
  return v_res;
end
$function$;

-- prontidão: os serviços ficam em Locais e serviços; contratos, frentes e equipamentos, na Parametrização
CREATE OR REPLACE FUNCTION public.obra_prontidao(_obra_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_plano record;
  v_ref uuid;
  v_ref_vigente boolean;
  etapas jsonb := '[]'::jsonb;
  n int; n2 int; n3 int; itens jsonb; v_ultima date;
  v_aponta boolean;
  v_siga boolean;
  v_conserva boolean;
  n4 int; n5 int; itens2 jsonb; v_txt text;
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem acesso a esta obra' using errcode = '42501';
  end if;
  select aponta_encarregado, modalidade = 'conserva' into v_aponta, v_conserva from obras where id = _obra_id;
  v_conserva := coalesce(v_conserva, false);

  if not v_conserva then
    -- 1. planilha de venda
    select count(*) into n from item_orcamentario where obra_id = _obra_id and tipo = 'receita';
    select count(*) into n2 from item_orcamentario r
     where r.obra_id = _obra_id and r.tipo = 'receita'
       and not exists (select 1 from item_orc_alocacao a where a.receita_id = r.id);
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]')
      into itens from (select r.id, r.codigo, r.descricao, r.ordem from item_orcamentario r
                        where r.obra_id = _obra_id and r.tipo = 'receita'
                          and not exists (select 1 from item_orc_alocacao a where a.receita_id = r.id)
                        order by r.ordem, r.codigo limit 30) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'orcamento', 'titulo', 'Planilha de venda',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Importe a planilha orçamentária da obra.'
                     when n2 > 0 then n2 || ' de ' || n || ' itens da planilha não estão em nenhum serviço: não entram em custo, plano nem produção.'
                     else 'Itens: ' || n || ', todos dentro de serviços.' end,
      'rota', '/orcamento/obra/plan-orc', 'itens', itens);

    -- 2. serviços com composição (sem ela o serviço não tem custo nem produção e some do lançamento)
    select count(*) into n from item_orcamentario where obra_id = _obra_id and tipo = 'servico_grupo' and indireto_id is null;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
      into itens, n2
      from (select i.id, i.codigo, i.descricao, i.ordem from item_orcamentario i
             where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
               and (i.servico_id is null
                    or not (exists (select 1 from cpu c where c.servico_id = i.servico_id)
                            or exists (select 1 from servico_cpu_link l where l.servico_id = i.servico_id)))) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'composicoes', 'titulo', 'Serviços com composição',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'pendente' else 'ok' end,
      'resumo', case when n = 0 then 'Agrupe os itens da planilha em serviços.'
                     when n2 > 0 then n2 || ' de ' || n || ' serviços sem composição: sem custo, sem produção por dia e fora da lista de lançamento.'
                     else 'Serviços: ' || n || ', todos com composição.' end,
      'rota', case when n = 0 then '/orcamento/obra/plan-orc' else '/orcamento/servicos' end, 'itens', itens);
  else
    -- conserva 1. contratos e frentes de serviço
    select count(*) into n from obra_contrato where obra_id = _obra_id and ativo;
    select count(*) into n2 from obra_frente where obra_id = _obra_id and ativa;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by ordem, nome), '[]'), count(*)
      into itens, n3
      from obra_frente f
     where f.obra_id = _obra_id and f.ativa
       and not exists (select 1 from obra_frente_servico fs where fs.frente_id = f.id);
    etapas := etapas || jsonb_build_object(
      'chave', 'frentes', 'titulo', 'Contratos e frentes de serviço',
      'situacao', case when n2 = 0 then 'pendente' when n3 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n2 = 0 then 'Cadastre os contratos e as frentes de serviço da obra.'
                     when n3 > 0 then n3 || ' de ' || n2 || ' frentes sem serviço: não aparecem no lançamento.'
                     else 'Frentes: ' || n2 || '; contratos: ' || n || '.' end,
      'rota', '/planejamento/parametrizacao', 'itens', itens);

    -- conserva 2. serviços e a forma de medir
    select count(*) into n from item_orcamentario
     where obra_id = _obra_id and tipo = 'servico_grupo' and indireto_id is null and servico_id is not null;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
      into itens, n2
      from (select i.id, i.codigo, i.descricao, i.ordem from item_orcamentario i
             where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null and i.servico_id is not null
               and not exists (select 1 from obra_frente_servico fs join obra_frente f on f.id = fs.frente_id
                                where fs.item_orcamentario_id = i.id and f.ativa)) x;
    select string_agg(rotulo || ': ' || qtd, '; ' order by ord) into v_txt
      from (select case m when 'extensao_largura' then 'extensão × largura' when 'extensao' then 'extensão'
                          when 'dimensoes' then 'dimensões' when 'contagem' then 'contagem' else 'quantidade' end as rotulo,
                   count(*) as qtd,
                   case m when 'extensao_largura' then 1 when 'extensao' then 2 when 'dimensoes' then 3
                          when 'contagem' then 4 else 5 end as ord
              from (select coalesce(p.modo_medicao, 'quantidade') as m
                      from item_orcamentario i
                      left join servico_parametro p on p.item_orcamentario_id = i.id
                     where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
                       and i.servico_id is not null) s
             group by m) g;
    etapas := etapas || jsonb_build_object(
      'chave', 'medicao', 'titulo', 'Serviços e forma de medir',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Cadastre os serviços da obra com a unidade e a forma de medir de cada um.'
                     when n2 > 0 then n2 || ' de ' || n || ' serviços fora das frentes: não aparecem no lançamento por frente.'
                     else 'Serviços: ' || n || ' (' || v_txt || ').' end,
      'rota', '/planejamento/trechos', 'itens', itens);
  end if;

  -- 3. equipes (a obra que não aponta o encarregado no lançamento não é cobrada por equipe sem encarregado)
  select count(*), count(*) filter (where encarregado_id is null and v_aponta) into n, n2
    from equipe where obra_id = _obra_id and ativo and not is_sistema;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by ordem, nome), '[]') into itens
    from equipe where obra_id = _obra_id and ativo and not is_sistema and encarregado_id is null and v_aponta;
  etapas := etapas || jsonb_build_object(
    'chave', 'equipes', 'titulo', 'Equipes e encarregados',
    'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
    'resumo', case when n = 0 and v_aponta then 'Cadastre as equipes da obra e o encarregado de cada uma.'
                   when n = 0 then 'Cadastre as equipes da obra.'
                   when n2 > 0 then n2 || ' de ' || n || ' equipes sem encarregado: o lançamento pede o encarregado à mão.'
                   when not v_aponta then 'Equipes: ' || n || '. O lançamento pede só a equipe.'
                   else 'Equipes: ' || n || ', todas com encarregado.' end,
    'rota', '/acompanhamento/equipes', 'itens', itens);

  if not v_conserva then
    -- 4. locais (eixos e áreas): exigidos quando algum serviço pede local ou quando o plano usa quantidades por local
    select count(*) into n from obra_trecho where obra_id = _obra_id;
    select count(*) into n2 from servico_parametro where obra_id = _obra_id and exige_local;
    etapas := etapas || jsonb_build_object(
      'chave', 'locais', 'titulo', 'Locais da obra',
      'situacao', case when n > 0 then 'ok' when n2 > 0 then 'pendente' else 'opcional' end,
      'resumo', case when n > 0 then 'Locais: ' || n || ' (eixos e áreas).'
                     when n2 > 0 then 'Serviços que exigem local no lançamento: ' || n2 || ', mas a obra não tem locais.'
                     else 'Opcional: cadastre os eixos e as áreas para planejar e lançar por estaca.' end,
      'rota', '/planejamento/trechos', 'itens', '[]'::jsonb);

    -- 5. plano: o plano em edição ou, sem ele, a referência; serviços sem tarefa ou com quantidade a menos
    select p.* into v_plano from planejamento p where p.obra_id = _obra_id and not p.is_baseline order by p.created_at desc limit 1;
    if v_plano.id is null then
      select p.* into v_plano from planejamento p where p.id = public.planejamento_referencia(_obra_id);
    end if;
    if v_plano.id is null then
      etapas := etapas || jsonb_build_object(
        'chave', 'plano', 'titulo', 'Plano com todos os serviços', 'situacao', 'pendente',
        'resumo', 'Crie o plano em edição com a data de início da obra.',
        'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
    else
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao,
                                                   'planejado', planejado, 'orcado', orcado) order by ordem, codigo), '[]'),
             count(*)
        into itens, n
        from (select i.id, i.codigo, i.descricao, i.ordem, coalesce(i.quantidade_referencia, 0) as orcado,
                     coalesce((select sum(t.quantidade_alocada) from planejamento_tarefa t
                                where t.planejamento_id = v_plano.id and t.item_orcamentario_id = i.id), 0) as planejado
                from item_orcamentario i
               where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null and i.servico_id is not null) x
       where planejado < orcado - 0.0005;
      etapas := etapas || jsonb_build_object(
        'chave', 'plano', 'titulo', 'Plano com todos os serviços',
        'situacao', case when n > 0 then 'pendente' else 'ok' end,
        'resumo', case when n > 0 then 'Serviços com quantidade fora do plano "' || v_plano.nome || '": ' || n || '.'
                       else 'Plano "' || v_plano.nome || '" cobre a quantidade de todos os serviços.' end,
        'rota', '/planejamento/cronograma', 'itens', itens, 'plano_id', v_plano.id);

      -- 6. cronograma calculado (só o plano em edição muda; a linha de base é travada já calculada)
      etapas := etapas || jsonb_build_object(
        'chave', 'cronograma', 'titulo', 'Cronograma calculado',
        'situacao', case when v_plano.is_baseline or (v_plano.calculo_rev is not distinct from v_plano.dados_rev and not v_plano.recalculo_pendente)
                         then 'ok' else 'pendente' end,
        'resumo', case when v_plano.is_baseline then 'Linha de base travada já calculada.'
                       when v_plano.calculo_rev is null then 'O plano "' || v_plano.nome || '" ainda não foi calculado: abra o cronograma.'
                       when v_plano.calculo_rev is distinct from v_plano.dados_rev or v_plano.recalculo_pendente
                         then 'O plano "' || v_plano.nome || '" mudou desde o último cálculo: abra o cronograma para recalcular.'
                       else 'Datas do plano "' || v_plano.nome || '" em dia com os dados.' end,
        'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
    end if;

    -- 7. linha de base vigente (régua do previsto)
    v_ref := public.planejamento_referencia(_obra_id);
    select vigente into v_ref_vigente from planejamento where id = v_ref;
    etapas := etapas || jsonb_build_object(
      'chave', 'linha_base', 'titulo', 'Linha de base vigente',
      'situacao', case when v_ref is null then 'pendente' when not v_ref_vigente then 'aviso' else 'ok' end,
      'resumo', case when v_ref is null then 'Trave o plano como linha de base e torne-a vigente: sem ela não há previsto.'
                     when not v_ref_vigente then 'Sem linha de base vigente: o previsto usa a última que foi vigente.'
                     else 'Previsto pela linha de base "' || (select nome from planejamento where id = v_ref) || '".' end,
      'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
  else
    -- conserva 4. locais: eixos com os lados e o traçado
    select count(*), count(*) filter (where lado_rotulos is null), count(*) filter (where geometry_campo is null)
      into n, n2, n3
      from obra_trecho where obra_id = _obra_id and tipo = 'eixo';
    select count(*) filter (where pede_lado), count(*) filter (where pede_gps) into n4, n5
      from servico_parametro where obra_id = _obra_id;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ordem, nome), '[]') into itens
      from (select t.id, t.ordem, t.nome,
                   t.nome || ' (' || concat_ws(' e ',
                     case when t.lado_rotulos is null and n4 > 0 then 'sem lados' end,
                     case when t.geometry_campo is null and n5 > 0 then 'sem traçado' end) || ')' as descricao
              from obra_trecho t
             where t.obra_id = _obra_id and t.tipo = 'eixo'
               and ((t.lado_rotulos is null and n4 > 0) or (t.geometry_campo is null and n5 > 0))) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'locais', 'titulo', 'Locais com eixo e lados',
      'situacao', case when n = 0 or (n4 > 0 and n2 = n) then 'pendente'
                       when (n4 > 0 and n2 > 0) or (n5 > 0 and n3 > 0) then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Cadastre as rodovias (eixos) da obra, com os lados e o traçado.'
                     when n4 > 0 and n2 = n then 'Serviços que pedem o lado: ' || n4 || ', mas nenhum eixo tem os lados cadastrados.'
                     when (n4 > 0 and n2 > 0) or (n5 > 0 and n3 > 0) then concat_ws(' ',
                       case when n4 > 0 and n2 > 0 then n2 || ' de ' || n || ' eixos sem os lados: não recebem lançamento de serviço que pede o lado.' end,
                       case when n5 > 0 and n3 > 0 then n3 || ' de ' || n || ' eixos sem traçado: o app não calcula o km pela posição do celular.' end)
                     else 'Eixos: ' || n || '; com lados: ' || (n - n2) || '; com traçado: ' || (n - n3) || '.' end,
      'rota', '/planejamento/trechos', 'itens', itens);

    -- conserva 5. equipamentos com apelido (o que a frente por equipamento escolhe no lançamento)
    select count(*), count(*) filter (where equipe_id is null) into n, n2
      from obra_equipamento where obra_id = _obra_id and ativo;
    select count(*) into n3 from obra_frente where obra_id = _obra_id and ativa and executor = 'equipamento';
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', apelido) order by apelido), '[]') into itens
      from obra_equipamento where obra_id = _obra_id and ativo and equipe_id is null;
    etapas := etapas || jsonb_build_object(
      'chave', 'equipamentos', 'titulo', 'Equipamentos da obra',
      'situacao', case when n = 0 and n3 > 0 then 'pendente' when n = 0 then 'opcional'
                       when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 and n3 > 0 then 'Frentes que lançam por equipamento: ' || n3 || ', mas a obra não tem equipamento com apelido.'
                     when n = 0 then 'Opcional: cadastre os equipamentos da obra com o apelido usado no campo.'
                     when n2 > 0 then n2 || ' de ' || n || ' equipamentos sem equipe: o lançamento pede a equipe à mão.'
                     else 'Equipamentos: ' || n || ', todos com equipe.' end,
      'rota', '/planejamento/parametrizacao', 'itens', itens);

    -- conserva 6. tipos de demanda do cliente (aviso sem tipo; nunca pendência: a obra lança sem demandas)
    select count(*), string_agg(nome || coalesce(' (' || prazo_horas || ' h)', ''), ', ' order by ordem, nome)
      into n, v_txt
      from obra_demanda_tipo where obra_id = _obra_id and ativo;
    select count(*) into n2 from demanda_item where obra_id = _obra_id and situacao in ('aberto', 'em_atendimento');
    etapas := etapas || jsonb_build_object(
      'chave', 'demandas', 'titulo', 'Tipos de demanda',
      'situacao', case when n = 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Cadastre os tipos de demanda do cliente (o nome curto e o prazo em horas) para registrar os pedidos com prazo e o atendimento.'
                     else 'Tipos: ' || v_txt || '. Itens de demanda pendentes: ' || n2 || '.' end,
      'rota', '/acompanhamento/conserva/demandas', 'itens', '[]'::jsonb);
  end if;

  -- 8. lançamento por viagens: origens e destinos que fecham a DMT
  select count(*) into n from servico_parametro where obra_id = _obra_id and modo_lancamento = 'viagens';
  if n > 0 then
    select count(*) into n2 from transporte_local where obra_id = _obra_id and ativo;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by nome), '[]'), count(*) into itens, n3
      from transporte_local l
     where l.obra_id = _obra_id and l.ativo and l.tipo not in ('pista', 'caixa_emprestimo')
       and (l.trecho_id is null or l.estaca_acesso_m is null)
       and not exists (select 1 from transporte_rota r where r.origem_id = l.id or r.destino_id = l.id);
    etapas := etapas || jsonb_build_object(
      'chave', 'transporte', 'titulo', 'Origens e destinos das viagens',
      'situacao', case when n2 = 0 or n3 > 0 then 'pendente' else 'ok' end,
      'resumo', case when n2 = 0 then 'Serviços lançados por viagens: ' || n || ', mas a obra não tem origens e destinos.'
                     when n3 > 0 then 'Locais sem estaca de acesso nem distância fixa: ' || n3 || '; a viagem com eles é recusada no campo.'
                     else 'Origens e destinos: ' || n2 || ', todos com DMT calculável.' end,
      'rota', '/acompanhamento/transporte', 'itens', itens);
  end if;

  -- 9. quem lança no campo
  select count(*) into n from obra_permissoes op join profiles p on p.id = op.user_id
   where op.obra_id = _obra_id and p.ativo and p.role = 'apontador';
  etapas := etapas || jsonb_build_object(
    'chave', 'campo', 'titulo', 'Apontadores no app de campo',
    'situacao', case when n > 0 then 'ok' else 'opcional' end,
    'resumo', case when n > 0 then 'Apontadores com acesso à obra: ' || n || '.'
                   else 'Opcional: libere a obra para os apontadores que lançam pelo app de campo.' end,
    'rota', '/gerencial/usuarios', 'itens', '[]'::jsonb);

  -- 10. vínculo com o SIGA (só em obra ligada a um projeto de lá)
  v_siga := exists (select 1 from integracao_obra where obra_id = _obra_id);
  if v_siga then
    select count(*) filter (where tipo = 'servico'), count(*) into n, n2 from vw_siga_pendencias where obra_id = _obra_id;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ord), '[]') into itens
      from (select tipo || ':' || externo_id as id,
                   case tipo when 'servico' then 'Serviço' when 'equipe' then 'Equipe'
                             when 'encarregado' then 'Encarregado' else 'Local' end
                   || ': ' || coalesce(externo_nome, externo_id::text) || ' (lançamentos: ' || lancamentos || ')' as descricao,
                   row_number() over (order by (tipo = 'servico') desc, lancamentos desc, externo_id) as ord
              from vw_siga_pendencias where obra_id = _obra_id
             order by 3 limit 30) x;
    -- conserva: o serviço de frente sem serviço do SIGA ligado não lança (a trava da produção recusa)
    n4 := 0; itens2 := '[]'::jsonb;
    if v_conserva then
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
        into itens2, n4
        from (select i.id, i.ordem, i.codigo, 'Serviço sem vínculo: ' || i.descricao as descricao
                from item_orcamentario i
               where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
                 and exists (select 1 from obra_frente_servico fs join obra_frente f on f.id = fs.frente_id
                              where fs.item_orcamentario_id = i.id and f.ativa)
                 and not exists (select 1 from integracao_de_para d
                                  where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = i.id
                                    and not d.ignorado)) x;
    end if;
    etapas := etapas || jsonb_build_object(
      'chave', 'siga', 'titulo', 'Vínculo com o SIGA',
      'situacao', case when n > 0 or n4 > 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n4 > 0 then 'Serviços das frentes sem serviço do SIGA ligado: ' || n4 || '; o lançamento deles é recusado.'
                     when n > 0 then 'Serviços do SIGA sem vínculo: ' || n || '; a produção deles não entra no previsto e realizado.'
                     when n2 > 0 then 'Equipes, encarregados ou locais do SIGA sem vínculo: ' || n2 || '.'
                     else 'Tudo que veio do SIGA está vinculado.' end,
      'rota', '/acompanhamento/siga', 'itens', itens2 || itens);
  end if;

  -- 11. produção
  select count(*), max(data) into n, v_ultima from acompanhamento_producao where obra_id = _obra_id;
  etapas := etapas || jsonb_build_object(
    'chave', 'producao', 'titulo', 'Produção lançada',
    'situacao', case when n > 0 then 'ok' else 'pendente' end,
    'resumo', case when n > 0 then 'Lançamentos: ' || n || '; o último em ' || to_char(v_ultima, 'DD/MM/YYYY') || '.'
                   when v_siga then 'Nenhuma produção veio do SIGA ainda.'
                   else 'Nenhuma produção lançada ainda.' end,
    'rota', case when v_siga then '/acompanhamento/siga' when v_conserva then '/acompanhamento/conserva'
                 else '/acompanhamento/lancar' end, 'itens', '[]'::jsonb);

  return jsonb_build_object(
    'etapas', etapas,
    'pendentes', (select count(*) from jsonb_array_elements(etapas) e where e->>'situacao' = 'pendente'),
    'avisos', (select count(*) from jsonb_array_elements(etapas) e where e->>'situacao' = 'aviso'));
end
$function$;
