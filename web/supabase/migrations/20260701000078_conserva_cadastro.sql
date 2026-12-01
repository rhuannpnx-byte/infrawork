-- 0078 — Conserva, parte do cadastro: a obra de contrato recorrente (conserva rodoviária) e o que ela precisa para
-- lançar produção sem orçamento com composição nem cronograma.
--
--   1. obras.modalidade: 'obra' (padrão, como sempre) ou 'conserva'. Virar conserva exige a capacidade `conserva`
--      da empresa (web/src/config/capacidades.ts, padrão desligada) — é a capacidade mais a modalidade que ligam o
--      módulo, nunca o nome do cliente.
--   2. obra_contrato, obra_frente e obra_frente_servico: os contratos da obra, as frentes de serviço (cada uma com
--      o layout da aba da planilha do cliente e quem executa: equipe ou equipamento) e os serviços de cada frente.
--   3. obra_equipamento: o veículo da frota (frota_veiculo) dentro da obra, com o apelido usado no campo ("TP 01")
--      e a equipe dele. frota_veiculo.tipo ganha 'trator'.
--   4. obra_trecho.lado_rotulos: os lados do local (LD, CC, LE) com o nome que a rodovia usa ("Sul", "Norte").
--      Sem lados = null.
--   5. Eixo para o app calcular o km pela posição do celular: obra_trecho.geometry_campo (o traçado reamostrado a
--      cada 50 m) e obra_trecho_marco (os marcos de km com a posição no traçado). O app lê por campo_eixos.
--   6. O serviço lançável da obra de conserva (conserva_servico_salvar) vem na migração seguinte, com a forma de
--      medir de que ele depende.
-- Nenhuma obra existente muda: todas ficam em 'obra', sem contratos, frentes, equipamentos nem lados.
--
-- Decisões:
--   * A regra da capacidade fica num gatilho de obras, além da função obra_definir_modalidade: o administrador
--     grava a tabela obras direto (regra de acesso de sempre) e a troca por ali passa pela mesma conferência.
--   * geometry_campo: pontos a cada 50 m medidos SOBRE o traçado original (haversine, raio 6.371.008,8 m, o mesmo
--     do comprimento calculado na importação do KML), cada um com a distância acumulada no traçado original; o
--     último ponto é o fim do traçado. O gatilho refaz quando geometry_geojson muda e ignora o que a tela mandar
--     nessa coluna. A versão é o md5 dos pontos (12 caracteres).
--   * O marco guarda o valor do marcador na unidade do local (km), a posição em metros internos calculada pelo
--     marcador (valor inicial, sentido e unidade do local) e a distância no traçado do ponto projetado. Tudo é
--     calculado no banco (gatilho) e refeito quando o traçado ou a numeração do local muda; se o traçado é
--     retirado, os marcos saem junto. A versão do eixo que o app compara (fn_eixo_versao) junta o traçado e os
--     marcos e é calculada na leitura: gravar na linha do local esbarraria na trava da cadeia do orçamento.

-- ── 1. Modalidade da obra ────────────────────────────────────────────────────────────────────────────────────
alter table public.obras
  add column modalidade text not null default 'obra',
  add constraint chk_obras_modalidade check (modalidade in ('obra', 'conserva'));
comment on column public.obras.modalidade is
  'obra = obra com orçamento, plano e linha de base; conserva = contrato recorrente (frentes de serviço, lançamento por medida). Conserva exige a capacidade `conserva` da empresa.';

create function public.fn_obra_modalidade() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if new.modalidade = 'conserva'
     and (tg_op = 'INSERT' or new.modalidade is distinct from old.modalidade
          or new.empresa_id is distinct from old.empresa_id)
     and not public.empresa_tem(new.empresa_id, 'conserva', false) then
    raise exception 'A conserva não está habilitada para esta empresa';
  end if;
  return new;
end
$$;
revoke execute on function public.fn_obra_modalidade() from public, anon, authenticated;
create trigger trg_obra_modalidade before insert or update of modalidade, empresa_id on public.obras
  for each row execute function public.fn_obra_modalidade();

-- Muda a modalidade da obra: god e administrador da empresa.
create function public.obra_definir_modalidade(_obra_id uuid, _modalidade text) returns text
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid;
begin
  if not (public.auth_role() in ('god'::public.role_enum, 'adm'::public.role_enum)
          and public.pode_planejar_obra(_obra_id)) then
    raise exception 'Só o administrador da empresa muda a modalidade da obra' using errcode = '42501';
  end if;
  if _modalidade is null or _modalidade not in ('obra', 'conserva') then
    raise exception 'Modalidade inválida: %', coalesce(_modalidade, '(vazia)');
  end if;
  select empresa_id into v_empresa from public.obras where id = _obra_id;
  if not found then raise exception 'Obra não encontrada'; end if;
  if _modalidade = 'conserva' and not public.empresa_tem(v_empresa, 'conserva', false) then
    raise exception 'A conserva não está habilitada para esta empresa';
  end if;
  update public.obras set modalidade = _modalidade where id = _obra_id;
  return _modalidade;
end
$$;

-- ── 2. Contratos ─────────────────────────────────────────────────────────────────────────────────────────────
create table public.obra_contrato (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  numero text not null,
  nome text,
  cliente text,
  vigencia_inicio date,
  vigencia_fim date,
  ativo boolean not null default true,
  ordem integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_obra_contrato_numero unique (obra_id, numero),
  constraint chk_obra_contrato_numero check (btrim(numero) <> ''),
  constraint chk_obra_contrato_vigencia
    check (vigencia_inicio is null or vigencia_fim is null or vigencia_fim >= vigencia_inicio)
);
comment on table public.obra_contrato is
  'Contratos da obra (a conserva tem mais de um no mesmo projeto). Cada frente de serviço pode apontar o seu.';
create trigger trg_obra_contrato_touch before update on public.obra_contrato
  for each row execute function public.fn_touch_updated_at();

-- ── 3. Frentes de serviço ────────────────────────────────────────────────────────────────────────────────────
create table public.obra_frente (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  contrato_id uuid references public.obra_contrato(id) on delete set null,
  nome text not null,
  -- o desenho da aba da planilha do cliente e do formulário do lançamento
  layout text not null,
  -- quem o apontador escolhe ao lançar: a equipe ou o equipamento (a equipe vem do equipamento)
  executor text not null default 'equipe',
  ordem integer not null default 0,
  ativa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_obra_frente_nome unique (obra_id, nome),
  constraint chk_obra_frente_nome check (btrim(nome) <> ''),
  constraint chk_obra_frente_layout check (layout in (
    'area_lado', 'area_tres_lados', 'extensao', 'extensao_lados', 'dimensoes', 'ponto', 'contagem')),
  constraint chk_obra_frente_executor check (executor in ('equipe', 'equipamento'))
);
comment on table public.obra_frente is
  'Frente de serviço da obra (roçada mecanizada, remendo, limpeza de drenagem…): agrupa os serviços lançados juntos, diz o layout da planilha e se o lançamento escolhe a equipe ou o equipamento.';
create index idx_obra_frente_contrato on public.obra_frente (contrato_id) where contrato_id is not null;

create function public.fn_obra_frente_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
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
$$;
revoke execute on function public.fn_obra_frente_antes() from public, anon, authenticated;
create trigger trg_obra_frente_antes before insert or update on public.obra_frente
  for each row execute function public.fn_obra_frente_antes();

create table public.obra_frente_servico (
  frente_id uuid not null references public.obra_frente(id) on delete cascade,
  item_orcamentario_id uuid not null references public.item_orcamentario(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  -- o nome do serviço dentro da frente, quando a planilha do cliente usa outro
  rotulo text,
  ordem integer not null default 0,
  primary key (frente_id, item_orcamentario_id)
);
comment on table public.obra_frente_servico is
  'Serviços (agrupadores do orçamento) de cada frente. O mesmo serviço pode estar em mais de uma frente: aí o lançamento diz a frente.';
create index idx_obra_frente_servico_item on public.obra_frente_servico (item_orcamentario_id);
create index idx_obra_frente_servico_obra on public.obra_frente_servico (obra_id);

create function public.fn_obra_frente_servico_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_obra uuid;
  v_item record;
begin
  select obra_id into v_obra from public.obra_frente where id = new.frente_id;
  if v_obra is null then raise exception 'Frente inexistente'; end if;
  select obra_id, tipo, indireto_id into v_item from public.item_orcamentario where id = new.item_orcamentario_id;
  if v_item.obra_id is null then raise exception 'Serviço do orçamento inexistente'; end if;
  if v_item.obra_id <> v_obra then raise exception 'Serviço de outra obra'; end if;
  if v_item.tipo <> 'servico_grupo' or v_item.indireto_id is not null then
    raise exception 'Só serviços (agrupadores) do orçamento entram na frente';
  end if;
  new.obra_id := v_obra;
  new.rotulo := nullif(btrim(new.rotulo), '');
  return new;
end
$$;
revoke execute on function public.fn_obra_frente_servico_antes() from public, anon, authenticated;
create trigger trg_obra_frente_servico_antes before insert or update on public.obra_frente_servico
  for each row execute function public.fn_obra_frente_servico_antes();

-- Troca, numa transação, os serviços de uma frente. _servicos: lista de ids de item do orçamento ou de objetos
-- { item_orcamentario_id, rotulo?, ordem? }; a ordem padrão é a da lista. Roda com as permissões de quem chama.
create function public.conserva_frente_servicos_salvar(_frente_id uuid, _servicos jsonb) returns integer
language plpgsql
set search_path to 'public'
as $$
declare
  v_obra uuid;
  n integer;
begin
  select obra_id into v_obra from public.obra_frente where id = _frente_id;
  if v_obra is null or not public.pode_planejar_obra(v_obra) then
    raise exception 'Sem permissão para alterar esta frente' using errcode = '42501';
  end if;
  if jsonb_typeof(_servicos) is distinct from 'array' then
    raise exception '_servicos deve ser a lista dos serviços da frente';
  end if;
  delete from public.obra_frente_servico where frente_id = _frente_id;
  insert into public.obra_frente_servico (frente_id, item_orcamentario_id, obra_id, rotulo, ordem)
  select _frente_id,
         (case when jsonb_typeof(e.v) = 'object' then e.v->>'item_orcamentario_id' else e.v #>> '{}' end)::uuid,
         v_obra,
         case when jsonb_typeof(e.v) = 'object' then e.v->>'rotulo' end,
         coalesce(case when jsonb_typeof(e.v) = 'object' then nullif(e.v->>'ordem', '')::integer end, e.ord::integer)
    from jsonb_array_elements(_servicos) with ordinality as e(v, ord);
  get diagnostics n = row_count;
  return n;
end
$$;

-- ── 4. Equipamentos da obra ──────────────────────────────────────────────────────────────────────────────────
alter table public.frota_veiculo drop constraint chk_frota_tipo;
alter table public.frota_veiculo
  add constraint chk_frota_tipo check (tipo = any (array['basculante'::text, 'carreta'::text, 'betoneira'::text,
    'pipa'::text, 'caminhao'::text, 'escavadeira'::text, 'retroescavadeira'::text, 'carregadeira'::text,
    'trator'::text, 'outro'::text]));

create table public.obra_equipamento (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  -- sem cascata: o veículo com apelido numa obra não é excluído da frota (desative-o)
  veiculo_id uuid not null references public.frota_veiculo(id),
  -- como o campo chama o equipamento nesta obra ("TP 01")
  apelido text not null,
  equipe_id uuid references public.equipe(id) on delete set null,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_obra_equipamento_apelido unique (obra_id, apelido),
  constraint uq_obra_equipamento_veiculo unique (obra_id, veiculo_id),
  constraint chk_obra_equipamento_apelido check (btrim(apelido) <> '' and char_length(apelido) <= 30)
);
comment on table public.obra_equipamento is
  'Equipamento da frota dentro da obra, com o apelido do campo e a equipe dele. É o que o lançamento por equipamento escolhe.';
create index idx_obra_equipamento_veiculo on public.obra_equipamento (veiculo_id);
create index idx_obra_equipamento_equipe on public.obra_equipamento (equipe_id) where equipe_id is not null;

-- Só confere o que mudou: as cascatas que zeram a equipe (exclusão da equipe ou da obra) passam.
create function public.fn_obra_equipamento_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  new.apelido := btrim(new.apelido);
  if tg_op = 'INSERT' or new.veiculo_id is distinct from old.veiculo_id or new.obra_id is distinct from old.obra_id then
    if not exists (select 1 from public.frota_veiculo v
                    where v.id = new.veiculo_id and v.empresa_id = public.obra_empresa(new.obra_id)) then
      raise exception 'Veículo de outra empresa';
    end if;
  end if;
  if new.equipe_id is not null
     and (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.equipe e where e.id = new.equipe_id and e.obra_id = new.obra_id) then
    raise exception 'Equipe de outra obra';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_obra_equipamento_antes() from public, anon, authenticated;
create trigger trg_obra_equipamento_antes before insert or update on public.obra_equipamento
  for each row execute function public.fn_obra_equipamento_antes();

-- ── 5. Lados e eixo do local ─────────────────────────────────────────────────────────────────────────────────
alter table public.obra_trecho
  add column lado_rotulos jsonb,
  add column geometry_campo jsonb,
  add constraint chk_obra_trecho_lados check (lado_rotulos is null or jsonb_typeof(lado_rotulos) = 'object');
comment on column public.obra_trecho.lado_rotulos is
  'Lados do local com o nome que a rodovia usa: {"LD":"Sul","CC":"Canteiro central","LE":"Norte"}. Só as chaves LD, CC e LE; null = local sem lados.';
comment on column public.obra_trecho.geometry_campo is
  'Traçado do eixo para o app de campo: {"versao","passo_m","pontos":[[lat,lng,dist_m],…]}, um ponto a cada passo_m sobre o traçado original e o fim. Mantido pelo banco a partir de geometry_geojson.';

-- O traçado (GeoJSON LineString, [lng, lat]) reamostrado a cada _passo metros medidos sobre o próprio traçado.
create function public.fn_eixo_reamostrar(_geo jsonb, _passo numeric default 50) returns jsonb
language plpgsql immutable
set search_path to 'public'
as $$
declare
  c jsonb;
  n integer;
  i integer;
  lat1 float8; lng1 float8; lat2 float8; lng2 float8;
  seg float8;
  acum float8 := 0;
  prox float8 := _passo;
  ultimo float8 := 0;
  f float8;
  pts text[] := '{}';
  v_pontos jsonb;
begin
  if _geo is null or _geo->>'type' is distinct from 'LineString' or coalesce(_passo, 0) <= 0 then return null; end if;
  c := _geo->'coordinates';
  if jsonb_typeof(c) is distinct from 'array' or jsonb_array_length(c) < 2 then return null; end if;
  n := jsonb_array_length(c);
  lng1 := (c->0->>0)::float8;
  lat1 := (c->0->>1)::float8;
  pts := array_append(pts, format('[%s,%s,0]', round(lat1::numeric, 6), round(lng1::numeric, 6)));
  for i in 1 .. n - 1 loop
    lng2 := (c->i->>0)::float8;
    lat2 := (c->i->>1)::float8;
    seg := 2 * 6371008.8 * asin(least(1, sqrt(
             power(sin(radians(lat2 - lat1) / 2), 2)
             + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))));
    while seg > 0 and acum + seg >= prox loop
      f := (prox - acum) / seg;
      pts := array_append(pts, format('[%s,%s,%s]',
               round((lat1 + (lat2 - lat1) * f)::numeric, 6),
               round((lng1 + (lng2 - lng1) * f)::numeric, 6),
               round(prox::numeric, 2)));
      ultimo := prox;
      prox := prox + _passo;
    end loop;
    acum := acum + seg;
    lat1 := lat2;
    lng1 := lng2;
  end loop;
  if acum <= 0 then return null; end if;
  -- o fim do traçado, quando não coincide com o último ponto do passo
  if acum - ultimo > 0.01 then
    pts := array_append(pts, format('[%s,%s,%s]', round(lat1::numeric, 6), round(lng1::numeric, 6), round(acum::numeric, 2)));
  end if;
  v_pontos := ('[' || array_to_string(pts, ',') || ']')::jsonb;
  return jsonb_build_object('versao', left(md5(v_pontos::text), 12), 'passo_m', _passo, 'pontos', v_pontos);
end
$$;
revoke execute on function public.fn_eixo_reamostrar(jsonb, numeric) from public, anon, authenticated;

-- Os locais que já têm traçado ganham o eixo do app. Sem os gatilhos da tabela: a trava da cadeia do orçamento
-- recusaria a obra com plano vigente, e a data de alteração do local não muda por causa de uma coluna derivada.
-- Num bloco só, para os gatilhos nunca ficarem desligados se a carga falhar.
do $$
begin
  alter table public.obra_trecho disable trigger user;
  update public.obra_trecho
     set geometry_campo = public.fn_eixo_reamostrar(geometry_geojson, 50)
   where tipo = 'eixo' and geometry_geojson->>'type' = 'LineString';
  alter table public.obra_trecho enable trigger user;
end
$$;

-- Lados válidos e o eixo do app em dia com o traçado. Roda depois de trg_trecho_antes (ordem alfabética).
create function public.fn_trecho_campo() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  r record;
begin
  if new.lado_rotulos is not null
     and (tg_op = 'INSERT' or new.lado_rotulos is distinct from old.lado_rotulos) then
    if jsonb_typeof(new.lado_rotulos) <> 'object' then
      raise exception 'Os lados do local devem ser um objeto com as chaves LD, CC e LE';
    end if;
    for r in select key, value from jsonb_each(new.lado_rotulos) loop
      if r.key not in ('LD', 'CC', 'LE') then
        raise exception 'Lado inválido no local "%": % (use LD, CC ou LE)', new.nome, r.key;
      end if;
      if jsonb_typeof(r.value) <> 'string' or btrim(r.value #>> '{}') = '' or char_length(r.value #>> '{}') > 30 then
        raise exception 'O nome do lado % do local "%" deve ser um texto de até 30 caracteres', r.key, new.nome;
      end if;
    end loop;
    if new.lado_rotulos = '{}'::jsonb then new.lado_rotulos := null; end if;
  end if;

  if tg_op = 'INSERT' or new.geometry_geojson is distinct from old.geometry_geojson
     or new.tipo is distinct from old.tipo then
    new.geometry_campo := case when new.tipo = 'eixo' then public.fn_eixo_reamostrar(new.geometry_geojson, 50) end;
  elsif new.geometry_campo is distinct from old.geometry_campo then
    -- a coluna é do banco: o que a tela mandar não vale
    new.geometry_campo := old.geometry_campo;
  end if;
  return new;
end
$$;
revoke execute on function public.fn_trecho_campo() from public, anon, authenticated;
create trigger trg_trecho_campo before insert or update on public.obra_trecho
  for each row execute function public.fn_trecho_campo();

-- Projeção de pontos no eixo do local. _pontos: [[lat, lng], …]; devolve, para cada um (ord = a posição na
-- lista), a distância no traçado do ponto do eixo mais perto e o afastamento do ponto ao eixo, em metros. Plano
-- local em graus, com a longitude encolhida pelo cosseno da latitude do ponto; em cada segmento a projeção fica
-- presa às pontas. Primeiro procura numa janela de ~2 km em volta do ponto (o eixo é lido uma vez só e a conta
-- cara é feita em poucos segmentos); sem resultado a menos de ~1,6 km, confere o eixo inteiro.
create function public.fn_eixo_projecoes(_trecho_id uuid, _pontos jsonb)
returns table (ord bigint, dist_m numeric, afastamento_m numeric)
language sql stable security definer
set search_path to 'public'
as $$
  with pts as materialized (
    select e.ord, (e.p->>0)::float8 as lat, (e.p->>1)::float8 as lng, (e.p->>2)::float8 as d
      from public.obra_trecho t
      cross join lateral jsonb_array_elements(t.geometry_campo->'pontos') with ordinality as e(p, ord)
     where t.id = _trecho_id
  ), seg as materialized (
    select lat as lat1, lng as lng1, d as d1,
           lead(lat) over w - lat as dlat, lead(lng) over w - lng as dlng, lead(d) over w - d as dd
      from pts
    window w as (order by ord)
  ), m as (
    select e.ord, (e.p->>0)::float8 as lat, (e.p->>1)::float8 as lng,
           power(cos(radians((e.p->>0)::float8)), 2) as c
      from jsonb_array_elements(_pontos) with ordinality as e(p, ord)
     where nullif(e.p->>0, '') is not null and nullif(e.p->>1, '') is not null
  )
  select m.ord,
         round(coalesce(perto.dist, tudo.dist)::numeric, 2),
         round((sqrt(coalesce(perto.a2, tudo.a2)) * 111195.0797)::numeric, 2)
    from m
    left join lateral (
      select s.d1 + b.t * s.dd as dist,
             power(s.lat1 + b.t * s.dlat - m.lat, 2) + m.c * power(s.lng1 + b.t * s.dlng - m.lng, 2) as a2
        from seg s
        cross join lateral (
          select case when s.dlat * s.dlat + m.c * s.dlng * s.dlng = 0 then 0
                      else greatest(0, least(1, ((m.lat - s.lat1) * s.dlat + m.c * (m.lng - s.lng1) * s.dlng)
                                                / (s.dlat * s.dlat + m.c * s.dlng * s.dlng))) end as t) b
       where s.dlat is not null
         and s.lat1 between m.lat - 0.02 and m.lat + 0.02
         and s.lng1 between m.lng - 0.03 and m.lng + 0.03
       order by 2, s.d1
       limit 1
    ) perto on perto.a2 <= 0.000225
    left join lateral (
      select s.d1 + b.t * s.dd as dist,
             power(s.lat1 + b.t * s.dlat - m.lat, 2) + m.c * power(s.lng1 + b.t * s.dlng - m.lng, 2) as a2
        from seg s
        cross join lateral (
          select case when s.dlat * s.dlat + m.c * s.dlng * s.dlng = 0 then 0
                      else greatest(0, least(1, ((m.lat - s.lat1) * s.dlat + m.c * (m.lng - s.lng1) * s.dlng)
                                                / (s.dlat * s.dlat + m.c * s.dlng * s.dlng))) end as t) b
       where s.dlat is not null and perto.dist is null
       order by 2, s.d1
       limit 1
    ) tudo on true
   where coalesce(perto.dist, tudo.dist) is not null
$$;
revoke execute on function public.fn_eixo_projecoes(uuid, jsonb) from public, anon, authenticated;

-- Distância, no traçado do local, do ponto do eixo mais perto de (_lat, _lng). Null = local sem traçado.
create function public.fn_eixo_projetar(_trecho_id uuid, _lat numeric, _lng numeric) returns numeric
language sql stable security definer
set search_path to 'public'
as $$
  select p.dist_m
    from public.fn_eixo_projecoes(_trecho_id, jsonb_build_array(jsonb_build_array(_lat, _lng))) p
$$;
revoke execute on function public.fn_eixo_projetar(uuid, numeric, numeric) from public, anon, authenticated;

create table public.obra_trecho_marco (
  id uuid primary key default gen_random_uuid(),
  trecho_id uuid not null references public.obra_trecho(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  -- o valor do marcador na unidade do local (km 190 → 190)
  km numeric not null,
  -- metros internos do local para esse marcador (valor inicial, sentido e unidade do local)
  posicao_m numeric(14,3) not null,
  lat numeric(10,7) not null,
  lng numeric(10,7) not null,
  -- distância, no traçado original, do ponto do eixo mais perto do marco
  dist_m numeric(14,2) not null,
  constraint uq_obra_trecho_marco unique (trecho_id, km),
  constraint chk_obra_trecho_marco_coord check (lat between -90 and 90 and lng between -180 and 180)
);
comment on table public.obra_trecho_marco is
  'Marcos de quilometragem do local sobre o traçado: ligam a distância percorrida no eixo (dist_m) à posição pela numeração (posicao_m). O app interpola entre eles para dar o km pela posição do celular.';
create index idx_obra_trecho_marco_obra on public.obra_trecho_marco (obra_id);

-- A posição pela numeração e a distância no traçado são sempre calculadas aqui. Em lote (trecho_marcos_salvar e
-- a mudança do traçado), a distância de todos é calculada de uma vez por fn_trecho_marcos_projetar.
create function public.fn_trecho_marco_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  t record;
begin
  select obra_id, nome, tipo, unidade_espaco_padrao, unidade_custom_divisor_m, marcador_valor_inicial, geometry_sentido
    into t from public.obra_trecho where id = new.trecho_id;
  if t.obra_id is null then raise exception 'Local inexistente'; end if;
  if t.tipo <> 'eixo' then raise exception 'Marco de quilometragem só em eixo ("%" é uma área)', t.nome; end if;
  new.obra_id := t.obra_id;
  new.posicao_m := round(
    (case when t.geometry_sentido = 'invertido' then coalesce(t.marcador_valor_inicial, 0) - new.km
          else new.km - coalesce(t.marcador_valor_inicial, 0) end)
    * (case t.unidade_espaco_padrao when 'km' then 1000 when 'estaca' then 20 when 'm' then 1
            else coalesce(t.unidade_custom_divisor_m, 1) end), 3);
  if coalesce(current_setting('infrawork.marcos_lote', true), '') <> '1' then
    new.dist_m := public.fn_eixo_projetar(new.trecho_id, new.lat, new.lng);
    if new.dist_m is null then
      raise exception 'Importe o traçado do local "%" antes de gravar os marcos', t.nome;
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.fn_trecho_marco_antes() from public, anon, authenticated;
create trigger trg_trecho_marco_antes before insert or update on public.obra_trecho_marco
  for each row execute function public.fn_trecho_marco_antes();

-- Refaz, de uma vez, a posição pela numeração e a distância no traçado de todos os marcos do local. Devolve o
-- maior afastamento de um marco ao eixo, em metros (null = local sem marcos).
create function public.fn_trecho_marcos_projetar(_trecho_id uuid) returns numeric
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_afastamento numeric;
begin
  perform set_config('infrawork.marcos_lote', '1', true);
  with k as (
    select id, lat, lng, row_number() over (order by id) as rn
      from public.obra_trecho_marco where trecho_id = _trecho_id
  ), x as (
    select k.id, p.dist_m, p.afastamento_m
      from public.fn_eixo_projecoes(
             _trecho_id, (select jsonb_agg(jsonb_build_array(lat, lng) order by rn) from k)) p
      join k on k.rn = p.ord
  ), u as (
    update public.obra_trecho_marco m set dist_m = x.dist_m
      from x where m.id = x.id
    returning x.afastamento_m
  )
  select max(afastamento_m) into v_afastamento from u;
  perform set_config('infrawork.marcos_lote', '', true);
  return v_afastamento;
end
$$;
revoke execute on function public.fn_trecho_marcos_projetar(uuid) from public, anon, authenticated;

-- O traçado ou a numeração do local mudou: os marcos são refeitos (sem traçado, saem).
create function public.fn_trecho_marcos_refazer() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if new.geometry_campo is null then
    delete from public.obra_trecho_marco where trecho_id = new.id;
  elsif (new.geometry_campo is distinct from old.geometry_campo
      or new.unidade_espaco_padrao is distinct from old.unidade_espaco_padrao
      or new.unidade_custom_divisor_m is distinct from old.unidade_custom_divisor_m
      or new.marcador_valor_inicial is distinct from old.marcador_valor_inicial
      or new.geometry_sentido is distinct from old.geometry_sentido)
     and exists (select 1 from public.obra_trecho_marco where trecho_id = new.id) then
    perform public.fn_trecho_marcos_projetar(new.id);
  end if;
  return null;
end
$$;
revoke execute on function public.fn_trecho_marcos_refazer() from public, anon, authenticated;
create trigger trg_trecho_marcos_refazer
  after update of geometry_geojson, tipo, unidade_espaco_padrao, unidade_custom_divisor_m, marcador_valor_inicial,
                  geometry_sentido
  on public.obra_trecho
  for each row execute function public.fn_trecho_marcos_refazer();

-- Troca, numa transação, os marcos de um local. _marcos: [{ km, lat, lng }]. A posição pela numeração e a
-- distância no traçado são calculadas aqui. Recusa marco fora do local, marco a mais de 500 m do traçado e
-- marcos que não acompanham o traçado (numeração crescente ou decrescente trocada, ou dois marcos caindo no
-- mesmo ponto do eixo).
create function public.trecho_marcos_salvar(_trecho_id uuid, _marcos jsonb) returns integer
language plpgsql security definer
set search_path to 'public'
as $$
declare
  t record;
  v_fora numeric;
  v_afastamento numeric;
  n integer;
begin
  select obra_id, nome, tipo, comprimento_m, geometry_campo is not null as tem_eixo
    into t from public.obra_trecho where id = _trecho_id;
  if t.obra_id is null or not public.chamada_autorizada(t.obra_id, 'planejar') then
    raise exception 'Sem permissão para alterar os marcos deste local' using errcode = '42501';
  end if;
  if jsonb_typeof(_marcos) is distinct from 'array' or jsonb_array_length(_marcos) > 5000 then
    raise exception '_marcos deve ser uma lista de até 5.000 marcos { km, lat, lng }';
  end if;
  if t.tipo <> 'eixo' then raise exception 'Marco de quilometragem só em eixo ("%" é uma área)', t.nome; end if;
  if not t.tem_eixo and jsonb_array_length(_marcos) > 0 then
    raise exception 'Importe o traçado do local "%" antes de gravar os marcos', t.nome;
  end if;
  if exists (select 1 from jsonb_array_elements(_marcos) m
              where nullif(m->>'km', '') is null or nullif(m->>'lat', '') is null or nullif(m->>'lng', '') is null) then
    raise exception 'Cada marco precisa de km, lat e lng';
  end if;
  if exists (select 1 from jsonb_array_elements(_marcos) m group by (m->>'km')::numeric having count(*) > 1) then
    raise exception 'Há marcos repetidos (mesmo km) na lista';
  end if;

  delete from public.obra_trecho_marco where trecho_id = _trecho_id;
  perform set_config('infrawork.marcos_lote', '1', true);
  insert into public.obra_trecho_marco (trecho_id, obra_id, km, posicao_m, lat, lng, dist_m)
  select _trecho_id, t.obra_id, (m->>'km')::numeric, 0, (m->>'lat')::numeric, (m->>'lng')::numeric, 0
    from jsonb_array_elements(_marcos) m;
  get diagnostics n = row_count;
  v_afastamento := public.fn_trecho_marcos_projetar(_trecho_id);

  select km into v_fora from public.obra_trecho_marco
   where trecho_id = _trecho_id and (posicao_m < -0.005 or posicao_m > t.comprimento_m + 0.005)
   order by km limit 1;
  if v_fora is not null then
    raise exception 'O marco % fica fora do local "%": confira o valor inicial e a numeração do local', v_fora, t.nome;
  end if;
  if v_afastamento > 500 then
    raise exception 'Há marco a % m do traçado do local "%": confira se os pontos são deste eixo', round(v_afastamento), t.nome;
  end if;
  if exists (select 1
               from (select dist_m, lag(dist_m) over (order by posicao_m) as anterior
                       from public.obra_trecho_marco where trecho_id = _trecho_id) x
              where anterior is not null and dist_m <= anterior) then
    raise exception 'Os marcos não acompanham o traçado do local "%": confira se a numeração cresce ou decresce no sentido do desenho e se os pontos estão sobre o eixo', t.nome;
  end if;
  return n;
end
$$;

-- A versão do eixo que o app compara: muda com o traçado e com os marcos.
create function public.fn_eixo_versao(_trecho_id uuid) returns text
language sql stable security definer
set search_path to 'public'
as $$
  select case when t.geometry_campo is null then null else left(md5(
           (t.geometry_campo->>'versao') || '|' || coalesce((
             select string_agg(m.km::text || ':' || m.dist_m::text || ':' || m.posicao_m::text, ',' order by m.km)
               from public.obra_trecho_marco m where m.trecho_id = t.id), '')), 12) end
    from public.obra_trecho t
   where t.id = _trecho_id
$$;
revoke execute on function public.fn_eixo_versao(uuid) from public, anon, authenticated;

-- Os eixos da obra para o app de campo: o traçado reamostrado e os marcos de cada local que tem traçado. O
-- catálogo (campo_catalogo) leva só a versão de cada eixo; o app busca aqui quando ela muda.
create function public.campo_eixos(_obra_id uuid) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
begin
  perform public.campo_assert(_obra_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'trecho_id', t.id,
             'versao', public.fn_eixo_versao(t.id),
             'passo_m', (t.geometry_campo->>'passo_m')::numeric,
             'pontos', t.geometry_campo->'pontos',
             'comprimento_m', t.comprimento_m,
             'geometry_comprimento_m', t.geometry_comprimento_m,
             'geometry_sentido', t.geometry_sentido,
             'marcos', coalesce((
               select jsonb_agg(jsonb_build_object('km', m.km, 'dist_m', m.dist_m, 'posicao_m', m.posicao_m)
                                order by m.dist_m, m.km)
                 from public.obra_trecho_marco m
                where m.trecho_id = t.id and m.posicao_m between -0.005 and t.comprimento_m + 0.005), '[]'::jsonb))
           order by t.ordem, t.nome)
      from public.obra_trecho t
     where t.obra_id = _obra_id and t.tipo = 'eixo' and t.geometry_campo is not null), '[]'::jsonb);
end
$$;

-- ── 6. Regras de acesso ──────────────────────────────────────────────────────────────────────────────────────
-- Leitura: a equipe da obra (o cliente não; o apontador lê pelo catálogo do app). Gravação: quem planeja a obra.
alter table public.obra_contrato enable row level security;
alter table public.obra_frente enable row level security;
alter table public.obra_frente_servico enable row level security;
alter table public.obra_equipamento enable row level security;
alter table public.obra_trecho_marco enable row level security;

create policy obra_contrato_select on public.obra_contrato for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy obra_contrato_insert on public.obra_contrato for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_contrato_update on public.obra_contrato for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_contrato_delete on public.obra_contrato for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy obra_frente_select on public.obra_frente for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy obra_frente_insert on public.obra_frente for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_frente_update on public.obra_frente for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_frente_delete on public.obra_frente for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy obra_frente_servico_select on public.obra_frente_servico for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy obra_frente_servico_insert on public.obra_frente_servico for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_frente_servico_update on public.obra_frente_servico for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_frente_servico_delete on public.obra_frente_servico for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy obra_equipamento_select on public.obra_equipamento for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy obra_equipamento_insert on public.obra_equipamento for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_equipamento_update on public.obra_equipamento for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_equipamento_delete on public.obra_equipamento for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy obra_trecho_marco_select on public.obra_trecho_marco for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy obra_trecho_marco_insert on public.obra_trecho_marco for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_trecho_marco_update on public.obra_trecho_marco for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_trecho_marco_delete on public.obra_trecho_marco for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

revoke all on table public.obra_contrato, public.obra_frente, public.obra_frente_servico, public.obra_equipamento,
  public.obra_trecho_marco from anon;
