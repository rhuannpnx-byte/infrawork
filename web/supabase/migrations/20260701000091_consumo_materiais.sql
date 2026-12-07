-- 0091 — Consumo de materiais e combustível (dashboard do Acompanhamento).
--
-- Para cada material controlado nos serviços (servico_parametro.controla_material) a obra compara, no período:
--   - pela composição: o que o produzido deveria ter consumido, pela composição do serviço;
--   - lançado: o material informado nos lançamentos de produção;
--   - saiu do estoque: as saídas dos tanques e depósitos daquele material.
-- Para o combustível: pelas composições (de todos os serviços produzidos) × saídas dos tanques de combustível.
--
-- Regras:
--   - produzido = quantidade × fator_conversao (unidade do serviço); a composição é a mesma do histograma do plano:
--     as CPUs vinculadas ao serviço (servico_cpu_link, com fator e operação) ou, sem vínculo, a vigente;
--   - por unidade produzida, a mesma conta do custo (fn_cpu_item_calc): material = consumo_material_por_unid ou
--     quantidade ÷ produção diária; combustível = litros por dia do item (a quantidade informada nele ou, sem ela,
--     Σ equipamentos quantidade × L/h × horas/dia × índice) ÷ produção diária;
--   - a saída do estoque não diz para qual serviço foi: a comparação com o estoque é por material, e os serviços que
--     consomem o material pela composição sem controlá-lo entram como "outros serviços";
--   - tudo na unidade do recurso: t↔kg e m³↔L direto; litros ↔ massa pela densidade do movimento ou do tanque;
--   - a saída do estoque conta pela data local (America/Sao_Paulo) do momento.
--
-- O estoque passa a aceitar tanque de combustível (recurso do grupo COMBUSTIVEL). Depósito continua só material.

-- ── 1. Tanque de combustível ─────────────────────────────────────────────────────────────────────────────────
create or replace function public.fn_estoque_ativo_antes()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_rec record;
  n int;
  i int;
begin
  new.nome := btrim(coalesce(new.nome, ''));
  if new.nome = '' then raise exception 'Informe o nome do ativo de estoque'; end if;
  if tg_op = 'UPDATE' then
    if new.obra_id is distinct from old.obra_id then raise exception 'O ativo de estoque não muda de obra'; end if;
    if new.tipo is distinct from old.tipo then
      raise exception 'O tipo do ativo não muda: cadastre outro ativo';
    end if;
  end if;

  select obra_id, grupo, unidade into v_rec from public.recurso where id = new.recurso_id;
  if v_rec.obra_id is distinct from new.obra_id or v_rec.grupo not in ('MATERIAL', 'COMBUSTIVEL') then
    raise exception 'O ativo guarda um material ou um combustível desta obra';
  end if;
  if v_rec.grupo = 'COMBUSTIVEL' and new.tipo <> 'tanque' then
    raise exception 'Combustível fica em tanque: cadastre o ativo como tanque';
  end if;

  if new.tipo = 'tanque' then
    if new.forma is null or new.dimensoes is null then
      raise exception 'Informe o formato e as dimensões do tanque';
    end if;
    n := coalesce(array_length(new.tabela, 1), 0);
    if n < 2 or new.tabela_versao is null then
      raise exception 'O tanque precisa da tabela de arqueação calculada';
    end if;
    if new.tabela[1] <> 0 then raise exception 'A tabela de arqueação precisa começar em zero'; end if;
    for i in 2..n loop
      if new.tabela[i] is null or new.tabela[i] < new.tabela[i - 1] then
        raise exception 'A tabela de arqueação não pode diminuir (linha de % cm)', i - 1;
      end if;
    end loop;
    if new.tabela[n] <= 0 then raise exception 'A tabela de arqueação não tem volume'; end if;
    -- o saldo do tanque é em litros e a capacidade é o topo da tabela
    new.unidade := 'L';
    new.capacidade := new.tabela[n];
    if new.leitura_por = 'vazio' then
      if new.altura_referencia_cm is null then
        raise exception 'Régua lida pelo vazio: informe a altura da boca de medição até o fundo';
      end if;
    else
      new.altura_referencia_cm := null;
    end if;
  else
    new.unidade := btrim(coalesce(nullif(btrim(new.unidade), ''), v_rec.unidade, ''));
    if new.unidade = '' then raise exception 'Informe a unidade de controle do depósito'; end if;
    new.forma := null;
    new.dimensoes := null;
    new.tabela := null;
    new.tabela_versao := null;
    new.leitura_por := 'cheio';
    new.altura_referencia_cm := null;
    new.densidade_kg_l := null;
  end if;
  new.updated_at := now();
  return new;
end
$$;

comment on table public.estoque_ativo is
  'Ativo de estoque da obra: tanque (material ou combustível; saldo em litros, com tabela de arqueação) ou depósito '
  '(material; saldo na unidade do material).';

-- ── 2. Unidades ──────────────────────────────────────────────────────────────────────────────────────────────
-- A grafia da unidade reduzida a uma forma só (t, kg, m3, l); o resto fica como veio, em minúsculas.
create function public.consumo_unidade(_u text)
returns text
language sql immutable
set search_path to 'public'
as $$
  select case
    when v in ('t', 'ton', 'tonelada', 'toneladas') then 't'
    when v in ('kg', 'quilo', 'quilos', 'quilograma', 'quilogramas') then 'kg'
    when v in ('m3', 'm³', 'm^3') then 'm3'
    when v in ('l', 'lt', 'lts', 'litro', 'litros') then 'l'
    else v
  end
  from (select replace(replace(lower(btrim(coalesce(_u, ''))), '.', ''), ' ', '') as v) x
$$;

-- Converte uma quantidade de uma unidade para outra: massa (t, kg) entre si, volume (m³, L) entre si e volume ↔
-- massa pela densidade em kg/L. Sem conversão possível, null.
create function public.consumo_converter(_q numeric, _de text, _para text, _densidade_kg_l numeric)
returns numeric
language sql immutable
set search_path to 'public'
as $$
  select case
    when _q is null then null
    when d = p then _q
    when kd is not null and kp is not null then _q * kd / kp
    when ld is not null and lp is not null then _q * ld / lp
    when ld is not null and kp is not null and _densidade_kg_l > 0 then _q * ld * _densidade_kg_l / kp
    when kd is not null and lp is not null and _densidade_kg_l > 0 then _q * kd / _densidade_kg_l / lp
  end
  from (
    select d, p,
           case d when 't' then 1000 when 'kg' then 1 end::numeric as kd,
           case p when 't' then 1000 when 'kg' then 1 end::numeric as kp,
           case d when 'm3' then 1000 when 'l' then 1 end::numeric as ld,
           case p when 'm3' then 1000 when 'l' then 1 end::numeric as lp
      from (select public.consumo_unidade(_de) as d, public.consumo_unidade(_para) as p) u
  ) f
$$;

-- só a função do consumo usa
revoke execute on function public.consumo_unidade(text) from authenticated;
revoke execute on function public.consumo_converter(numeric, text, text, numeric) from authenticated;

-- ── 3. O consumo do período ──────────────────────────────────────────────────────────────────────────────────
-- Quem vê a obra, menos o cliente (é controle interno de perda).
create function public.consumo_materiais(_obra_id uuid, _de date, _ate date)
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem acesso ao consumo de materiais desta obra' using errcode = '42501';
  end if;
  if _de is null or _ate is null or _de > _ate then
    raise exception 'Informe o período: a data inicial não pode passar da final';
  end if;

  return (
  with
  -- produção do período por agrupador e serviço, na unidade do serviço
  prod as (
    select p.item_orcamentario_id as item_id, coalesce(p.servico_id, i.servico_id) as servico_id,
           sum(p.quantidade * coalesce(p.fator_conversao, 1)) as qtd, count(*)::int as n
      from public.acompanhamento_producao p
      left join public.item_orcamentario i on i.id = p.item_orcamentario_id
     where p.obra_id = _obra_id and p.data between _de and _ate
     group by 1, 2
  ),
  -- composições de cada serviço: as vinculadas ou, sem vínculo, a vigente; mult = aplicarFator sobre 1
  cpus as (
    select l.servico_id, l.cpu_id,
           case when l.operacao = 'multiplicar' then coalesce(nullif(l.fator, 0), 1)
                else 1 / coalesce(nullif(l.fator, 0), 1) end as mult
      from public.servico_cpu_link l
     where l.servico_id in (select servico_id from prod)
    union all
    select v.servico_id, v.id, 1::numeric
      from (select distinct on (c.servico_id) c.servico_id, c.id
              from public.cpu c
             where c.servico_id in (select servico_id from prod) and c.is_vigente
               and not exists (select 1 from public.servico_cpu_link l where l.servico_id = c.servico_id)
             order by c.servico_id, c.versao desc, c.created_at desc) v
  ),
  -- consumo por unidade produzida do serviço, por recurso
  por_unidade as (
    select k.servico_id, it.recurso_id, it.grupo,
           sum(k.mult * case it.grupo
                 when 'MATERIAL' then coalesce(it.consumo_material_por_unid, coalesce(it.quantidade, 0) / pc.p)
                 else (case when coalesce(it.quantidade, 0) > 0 then it.quantidade else eq.litros end) / pc.p
               end) as por_unid
      from cpus k
      join public.cpu c on c.id = k.cpu_id
      cross join lateral (
        select case when c.producao_diaria_qtde > 0 then c.producao_diaria_qtde else 1 end as p) pc
      join public.cpu_item it on it.cpu_id = k.cpu_id and it.grupo in ('MATERIAL', 'COMBUSTIVEL')
      cross join lateral (
        select coalesce(sum(coalesce(e.quantidade, 0) * coalesce(e.consumo_combustivel_lh, 0)
                            * coalesce(e.horas_dia, 0) * coalesce(e.indice_produtividade, 1)), 0) as litros
          from public.cpu_item e
         where e.cpu_id = k.cpu_id and e.grupo = 'EQUIPAMENTO') eq
     group by 1, 2, 3
  ),
  -- pela composição, por agrupador e recurso
  comp as (
    select pr.item_id, pr.servico_id, pu.recurso_id, pu.grupo, sum(pr.qtd * pu.por_unid) as qtd
      from prod pr
      join por_unidade pu on pu.servico_id = pr.servico_id
     group by 1, 2, 3, 4
  ),
  -- material lançado na produção, na unidade do recurso (sem unidade = a do recurso)
  lanc_base as (
    select p.item_orcamentario_id as item_id, m.recurso_id,
           coalesce(nullif(btrim(m.unidade), ''), r.unidade) as unidade, m.quantidade,
           public.consumo_converter(m.quantidade, coalesce(nullif(btrim(m.unidade), ''), r.unidade), r.unidade, null)
             as conv
      from public.acompanhamento_producao_material m
      join public.acompanhamento_producao p on p.id = m.producao_id
      join public.recurso r on r.id = m.recurso_id and r.grupo = 'MATERIAL'
     where p.obra_id = _obra_id and p.data between _de and _ate and m.quantidade is not null
  ),
  lanc as (
    select item_id, recurso_id, coalesce(sum(conv), 0) as qtd from lanc_base group by 1, 2
  ),
  lanc_nc as (
    select item_id, recurso_id,
           jsonb_agg(jsonb_build_object('unidade', unidade, 'quantidade', round(q, 4)) order by unidade) as itens
      from (select item_id, recurso_id, unidade, sum(quantidade) as q
              from lanc_base where conv is null group by 1, 2, 3) x
     group by 1, 2
  ),
  -- serviços que controlam material
  ctrl as (
    select sp.item_orcamentario_id as item_id, sp.material_recurso_id as recurso_id
      from public.servico_parametro sp
      join public.recurso r on r.id = sp.material_recurso_id and r.grupo = 'MATERIAL'
     where sp.obra_id = _obra_id and sp.controla_material
  ),
  -- os serviços de cada material: os que controlam e os que lançaram
  svc as (
    select item_id, recurso_id, bool_or(controla) as controla
      from (select item_id, recurso_id, true as controla from ctrl
            union all
            select item_id, recurso_id, false from lanc where item_id is not null) x
     group by 1, 2
  ),
  prod_item as (
    select item_id, sum(qtd) as qtd, sum(n)::int as n from prod where item_id is not null group by 1
  ),
  -- lançamentos de serviço controlado sem o material informado
  sem_mat as (
    select p.item_orcamentario_id as item_id, c.recurso_id, count(*)::int as n
      from public.acompanhamento_producao p
      join ctrl c on c.item_id = p.item_orcamentario_id
     where p.obra_id = _obra_id and p.data between _de and _ate
       and not exists (select 1 from public.acompanhamento_producao_material m
                        where m.producao_id = p.id and m.recurso_id = c.recurso_id and m.quantidade is not null)
     group by 1, 2
  ),
  svc_linhas as (
    select s.recurso_id, s.item_id, s.controla, i.codigo, i.descricao, i.ordem,
           coalesce(sv.unidade, i.unidade_referencia) as unidade,
           coalesce(pi.qtd, 0) as produzido, coalesce(pi.n, 0) as producoes,
           coalesce(sm.n, 0) as producoes_sem_material,
           cm.qtd as composicao,
           l.qtd as lancado, nc.itens as lancado_sem_conversao
      from svc s
      join public.item_orcamentario i on i.id = s.item_id
      left join public.servico sv on sv.id = i.servico_id
      left join prod_item pi on pi.item_id = s.item_id
      left join sem_mat sm on sm.item_id = s.item_id and sm.recurso_id = s.recurso_id
      left join (select item_id, recurso_id, sum(qtd) as qtd from comp where grupo = 'MATERIAL' group by 1, 2) cm
             on cm.item_id = s.item_id and cm.recurso_id = s.recurso_id
      left join lanc l on l.item_id = s.item_id and l.recurso_id = s.recurso_id
      left join lanc_nc nc on nc.item_id = s.item_id and nc.recurso_id = s.recurso_id
     where coalesce(pi.n, 0) > 0 or l.item_id is not null
  ),
  -- o que os serviços sem controle consumiram do material, pela composição
  outros as (
    select c.recurso_id, sum(c.qtd) as qtd,
           count(distinct coalesce(c.item_id, c.servico_id)) filter (where c.qtd > 0)::int as n
      from comp c
     where c.grupo = 'MATERIAL'
       and c.recurso_id in (select recurso_id from svc)
       and not exists (select 1 from svc s where s.item_id = c.item_id and s.recurso_id = c.recurso_id)
     group by 1
  ),
  -- saídas do estoque por ativo, convertidas para a unidade do recurso
  ativos as (
    select a.recurso_id, a.id, a.nome, a.tipo, a.unidade,
           coalesce(sum(x.quantidade), 0) as saida,
           coalesce(sum(x.conv), 0) as conv,
           coalesce(sum(x.quantidade) filter (where x.conv is null), 0) as sem_conversao
      from public.estoque_ativo a
      join public.recurso r on r.id = a.recurso_id
      left join lateral (
        select m.quantidade,
               public.consumo_converter(m.quantidade, a.unidade, r.unidade,
                                        coalesce(m.densidade_kg_l, a.densidade_kg_l)) as conv
          from public.estoque_movimento m
         where m.ativo_id = a.id and m.tipo = 'saida'
           and (m.momento at time zone 'America/Sao_Paulo')::date between _de and _ate) x on true
     where a.obra_id = _obra_id
     group by a.recurso_id, a.id, a.nome, a.tipo, a.unidade
  ),
  est as (
    select recurso_id, sum(conv) as qtd,
           jsonb_agg(jsonb_build_object(
             'id', id, 'nome', nome, 'tipo', tipo, 'unidade', unidade,
             'saida', round(saida, 4), 'convertido', round(conv, 4),
             'sem_conversao', round(sem_conversao, 4)) order by nome) as ativos
      from ativos
     group by 1
  ),
  mats as (
    select recurso_id from ctrl
    union
    select recurso_id from svc_linhas
  ),
  mat_json as (
    select jsonb_agg(jsonb_build_object(
             'recurso_id', r.id, 'codigo', r.codigo, 'nome', r.nome, 'unidade', r.unidade,
             'composicao', case when sl.tem_comp or coalesce(o.qtd, 0) > 0
                                then round(coalesce(sl.comp, 0) + coalesce(o.qtd, 0), 4) end,
             'lancado', round(coalesce(sl.lanc, 0), 4),
             'estoque', case when e.recurso_id is not null then round(e.qtd, 4) end,
             'tem_estoque', e.recurso_id is not null,
             'servicos', coalesce(sl.lista, '[]'::jsonb),
             'outros', jsonb_build_object('composicao', round(coalesce(o.qtd, 0), 4), 'servicos', coalesce(o.n, 0)),
             'ativos', coalesce(e.ativos, '[]'::jsonb)
           ) order by r.nome, r.id) as j
      from mats m
      join public.recurso r on r.id = m.recurso_id
      left join (
        select recurso_id, sum(composicao) as comp, bool_or(composicao is not null) as tem_comp,
               sum(coalesce(lancado, 0)) as lanc,
               jsonb_agg(jsonb_build_object(
                 'item_orcamentario_id', item_id, 'codigo', codigo, 'descricao', descricao, 'unidade', unidade,
                 'controla', controla, 'produzido', round(produzido, 4), 'producoes', producoes,
                 'producoes_sem_material', producoes_sem_material,
                 'composicao', round(composicao, 4), 'lancado', round(coalesce(lancado, 0), 4),
                 'lancado_sem_conversao', coalesce(lancado_sem_conversao, '[]'::jsonb)
               ) order by ordem, codigo) as lista
          from svc_linhas
         group by 1) sl on sl.recurso_id = m.recurso_id
      left join outros o on o.recurso_id = m.recurso_id
      left join est e on e.recurso_id = m.recurso_id
  ),
  comb_svc as (
    select recurso_id, item_id, servico_id, sum(qtd) as qtd
      from comp where grupo = 'COMBUSTIVEL' group by 1, 2, 3
  ),
  combs as (
    select recurso_id from comb_svc where qtd > 0
    union
    select a.recurso_id from ativos a join public.recurso r on r.id = a.recurso_id where r.grupo = 'COMBUSTIVEL'
  ),
  comb_json as (
    select jsonb_agg(jsonb_build_object(
             'recurso_id', r.id, 'codigo', r.codigo, 'nome', r.nome, 'unidade', r.unidade,
             'composicao', round(coalesce(cs.qtd, 0), 4),
             'estoque', case when e.recurso_id is not null then round(e.qtd, 4) end,
             'tem_estoque', e.recurso_id is not null,
             'servicos', coalesce(cs.lista, '[]'::jsonb),
             'ativos', coalesce(e.ativos, '[]'::jsonb)
           ) order by r.nome, r.id) as j
      from combs k
      join public.recurso r on r.id = k.recurso_id
      left join (
        select x.recurso_id, sum(x.qtd) as qtd,
               jsonb_agg(jsonb_build_object(
                 'item_orcamentario_id', x.item_id,
                 'codigo', coalesce(i.codigo, s.codigo), 'descricao', coalesce(i.descricao, s.nome),
                 'unidade', coalesce(s.unidade, i.unidade_referencia),
                 'produzido', round(coalesce(p.qtd, 0), 4), 'composicao', round(x.qtd, 4)
               ) order by x.qtd desc, coalesce(i.codigo, s.codigo)) as lista
          from comb_svc x
          left join public.item_orcamentario i on i.id = x.item_id
          left join public.servico s on s.id = x.servico_id
          left join prod p on p.item_id is not distinct from x.item_id and p.servico_id = x.servico_id
         where x.qtd > 0
         group by 1) cs on cs.recurso_id = k.recurso_id
      left join est e on e.recurso_id = k.recurso_id
  )
  select jsonb_build_object(
           'de', _de, 'ate', _ate,
           'materiais', coalesce((select j from mat_json), '[]'::jsonb),
           'combustiveis', coalesce((select j from comb_json), '[]'::jsonb))
  );
end
$$;

comment on function public.consumo_materiais(uuid, date, date) is
  'Consumo do período: material dos serviços controlados (pela composição × lançado × saiu do estoque) e '
  'combustível (pelas composições × saiu do estoque). Quem vê a obra, menos o cliente.';
