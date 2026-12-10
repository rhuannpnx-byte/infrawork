-- 0103 — Organograma da conserva.
--
-- A obra de conserva passa a ser montada como um organograma: a obra tem contratos e encarregados; o encarregado tem
-- equipes; a equipe tem um tipo (o pacote de serviços e os recursos), um contrato, uma base e os fiscais. O lançamento
-- só precisa da equipe: o tipo, o contrato e o encarregado vêm dela.
--
--   1. equipe: tipo de equipe (frente_id), contrato, base e o login do app; encarregado: o login do app
--   2. equipe_fiscal: os fiscais da equipe (nome, telefone e o equipamento de cada um)
--   3. obra_frente_recurso: os recursos do tipo de equipe (mão de obra, equipamentos e materiais, com a quantidade)
--   4. conserva_equipe_salvar, conserva_frente_recursos_salvar e conserva_organograma_importar (a planilha da obra)
--   5. o contrato do lançamento vem da equipe (sem ela, do tipo): view dos lançamentos, diário e SIGA
--   6. prontidão da conserva: tipos de equipe e o organograma
--   7. lançamento sem frente: vale o tipo da equipe quando o serviço está no pacote dele
--
-- A frente de serviço continua na tabela obra_frente: na tela ela se chama tipo de equipe. O contrato do tipo fica só
-- para as frentes antigas; o tipo novo nasce sem contrato.

-- ── 1. equipe e encarregado ─────────────────────────────────────────────────────────────────────────────────

alter table public.equipe
  add column if not exists frente_id uuid references public.obra_frente(id) on delete set null,
  add column if not exists contrato_id uuid references public.obra_contrato(id) on delete set null,
  add column if not exists base text,
  add column if not exists user_id uuid references public.profiles(id) on delete set null;

comment on column public.equipe.frente_id is
  'Tipo de equipe (obra de conserva): o pacote de serviços e os recursos. O lançamento da equipe vai para este tipo.';
comment on column public.equipe.contrato_id is 'Contrato a que a equipe pertence (obra de conserva).';
comment on column public.equipe.base is 'Base de apoio da equipe (cidade ou canteiro).';
comment on column public.equipe.user_id is
  'Login do app de campo da equipe: quem entra com ele vê e lança só o que é desta equipe.';

create index if not exists idx_equipe_frente on public.equipe (frente_id) where frente_id is not null;
create index if not exists idx_equipe_contrato on public.equipe (contrato_id) where contrato_id is not null;
create unique index if not exists uq_equipe_login on public.equipe (obra_id, user_id) where user_id is not null;

alter table public.encarregado
  add column if not exists user_id uuid references public.profiles(id) on delete set null;

comment on column public.encarregado.user_id is
  'Login do app de campo do encarregado: quem entra com ele vê e lança o que é das equipes dele.';

create unique index if not exists uq_encarregado_login on public.encarregado (obra_id, user_id) where user_id is not null;

-- O login é de um usuário da empresa da obra, e numa obra é de um encarregado ou de uma equipe, nunca dos dois.
create or replace function public.fn_login_da_obra(_obra_id uuid, _user_id uuid, _tabela text, _id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles p join public.obras o on o.id = _obra_id
     where p.id = _user_id and p.ativo and p.role <> 'cliente'
       and (p.empresa_id = o.empresa_id or p.role = 'god')) then
    raise exception 'O login precisa ser de um usuário ativo da empresa da obra';
  end if;
  if _tabela = 'equipe' and exists (
       select 1 from public.encarregado e where e.obra_id = _obra_id and e.user_id = _user_id) then
    raise exception 'Este login já é de um encarregado da obra: cada login é de um encarregado ou de uma equipe';
  end if;
  if _tabela = 'encarregado' and exists (
       select 1 from public.equipe q where q.obra_id = _obra_id and q.user_id = _user_id) then
    raise exception 'Este login já é de uma equipe da obra: cada login é de um encarregado ou de uma equipe';
  end if;
  if _tabela = 'equipe' and exists (
       select 1 from public.equipe q where q.obra_id = _obra_id and q.user_id = _user_id and q.id <> _id) then
    raise exception 'Este login já é de outra equipe da obra';
  end if;
  if _tabela = 'encarregado' and exists (
       select 1 from public.encarregado e where e.obra_id = _obra_id and e.user_id = _user_id and e.id <> _id) then
    raise exception 'Este login já é de outro encarregado da obra';
  end if;
end
$$;

revoke execute on function public.fn_login_da_obra(uuid, uuid, text, uuid) from public, anon, authenticated;

create or replace function public.fn_equipe_organograma()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.frente_id is not null
     and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.obra_frente f where f.id = new.frente_id and f.obra_id = new.obra_id) then
    raise exception 'O tipo de equipe é de outra obra';
  end if;
  if new.contrato_id is not null
     and (tg_op = 'INSERT' or new.contrato_id is distinct from old.contrato_id or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.obra_contrato c where c.id = new.contrato_id and c.obra_id = new.obra_id) then
    raise exception 'O contrato é de outra obra';
  end if;
  if new.user_id is not null and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
    perform public.fn_login_da_obra(new.obra_id, new.user_id, 'equipe', new.id);
  end if;
  new.base := nullif(btrim(new.base), '');
  return new;
end
$$;

revoke execute on function public.fn_equipe_organograma() from public, anon, authenticated;

drop trigger if exists trg_equipe_organograma on public.equipe;
create trigger trg_equipe_organograma
  before insert or update of frente_id, contrato_id, user_id, base, obra_id on public.equipe
  for each row execute function public.fn_equipe_organograma();

create or replace function public.fn_encarregado_login()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is not null and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
    perform public.fn_login_da_obra(new.obra_id, new.user_id, 'encarregado', new.id);
  end if;
  return new;
end
$$;

revoke execute on function public.fn_encarregado_login() from public, anon, authenticated;

drop trigger if exists trg_encarregado_login on public.encarregado;
create trigger trg_encarregado_login
  before insert or update of user_id on public.encarregado
  for each row execute function public.fn_encarregado_login();

-- ── 2. fiscais da equipe ────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.equipe_fiscal (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  equipe_id uuid not null references public.equipe(id) on delete cascade,
  nome text not null constraint chk_equipe_fiscal_nome check (btrim(nome) <> ''),
  telefone text,
  equipamento_id uuid references public.obra_equipamento(id) on delete set null,
  ordem integer not null default 0,
  created_at timestamptz not null default now()
);

comment on table public.equipe_fiscal is
  'Fiscais da equipe (obra de conserva). O fiscal entra no app com o login da equipe; o equipamento é o que ele opera.';

create index if not exists idx_equipe_fiscal_equipe on public.equipe_fiscal (equipe_id, ordem);
create index if not exists idx_equipe_fiscal_obra on public.equipe_fiscal (obra_id);

create or replace function public.fn_equipe_fiscal_antes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select q.obra_id into new.obra_id from public.equipe q where q.id = new.equipe_id;
  if new.obra_id is null then raise exception 'Equipe não encontrada'; end if;
  if new.equipamento_id is not null and not exists (
       select 1 from public.obra_equipamento e where e.id = new.equipamento_id and e.obra_id = new.obra_id) then
    raise exception 'O equipamento é de outra obra';
  end if;
  new.nome := btrim(new.nome);
  new.telefone := nullif(btrim(new.telefone), '');
  return new;
end
$$;

revoke execute on function public.fn_equipe_fiscal_antes() from public, anon, authenticated;

drop trigger if exists trg_equipe_fiscal_antes on public.equipe_fiscal;
create trigger trg_equipe_fiscal_antes
  before insert or update on public.equipe_fiscal
  for each row execute function public.fn_equipe_fiscal_antes();

alter table public.equipe_fiscal enable row level security;
revoke all on public.equipe_fiscal from anon;
grant select, insert, update, delete on public.equipe_fiscal to authenticated;

drop policy if exists equipe_fiscal_select on public.equipe_fiscal;
create policy equipe_fiscal_select on public.equipe_fiscal for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
drop policy if exists equipe_fiscal_insert on public.equipe_fiscal;
create policy equipe_fiscal_insert on public.equipe_fiscal for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('cadastro')));
drop policy if exists equipe_fiscal_update on public.equipe_fiscal;
create policy equipe_fiscal_update on public.equipe_fiscal for update to authenticated
  using (obra_id in (select public.obras_permitidas('cadastro')))
  with check (obra_id in (select public.obras_permitidas('cadastro')));
drop policy if exists equipe_fiscal_delete on public.equipe_fiscal;
create policy equipe_fiscal_delete on public.equipe_fiscal for delete to authenticated
  using (obra_id in (select public.obras_permitidas('cadastro')));

-- ── 3. recursos do tipo de equipe ──────────────────────────────────────────────────────────────────────────

create table if not exists public.obra_frente_recurso (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  frente_id uuid not null references public.obra_frente(id) on delete cascade,
  categoria text not null
    constraint chk_obra_frente_recurso_categoria check (categoria in ('mao_de_obra', 'equipamento', 'material')),
  descricao text not null constraint chk_obra_frente_recurso_descricao check (btrim(descricao) <> ''),
  quantidade numeric(12, 3) not null constraint chk_obra_frente_recurso_qtd check (quantidade > 0),
  ordem integer not null default 0
);

comment on table public.obra_frente_recurso is
  'Recursos do tipo de equipe (a estrutura padrão da equipe): mão de obra, equipamentos e materiais, com a quantidade.';

create index if not exists idx_obra_frente_recurso_frente on public.obra_frente_recurso (frente_id, ordem);
create index if not exists idx_obra_frente_recurso_obra on public.obra_frente_recurso (obra_id);

alter table public.obra_frente_recurso enable row level security;
revoke all on public.obra_frente_recurso from anon;
grant select, insert, update, delete on public.obra_frente_recurso to authenticated;

drop policy if exists obra_frente_recurso_select on public.obra_frente_recurso;
create policy obra_frente_recurso_select on public.obra_frente_recurso for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
drop policy if exists obra_frente_recurso_insert on public.obra_frente_recurso;
create policy obra_frente_recurso_insert on public.obra_frente_recurso for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('gerir')));
drop policy if exists obra_frente_recurso_update on public.obra_frente_recurso;
create policy obra_frente_recurso_update on public.obra_frente_recurso for update to authenticated
  using (obra_id in (select public.obras_permitidas('gerir')))
  with check (obra_id in (select public.obras_permitidas('gerir')));
drop policy if exists obra_frente_recurso_delete on public.obra_frente_recurso;
create policy obra_frente_recurso_delete on public.obra_frente_recurso for delete to authenticated
  using (obra_id in (select public.obras_permitidas('gerir')));

-- ── 4. gravação do organograma ─────────────────────────────────────────────────────────────────────────────

-- Troca a lista de recursos do tipo de equipe (na ordem).
create or replace function public.conserva_frente_recursos_salvar(_frente_id uuid, _recursos jsonb)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_obra uuid;
  n integer;
begin
  select obra_id into v_obra from public.obra_frente where id = _frente_id;
  if v_obra is null or not public.pode_gerir_acompanhamento(v_obra) then
    raise exception 'Sem permissão para alterar este tipo de equipe' using errcode = '42501';
  end if;
  if jsonb_typeof(_recursos) is distinct from 'array' then
    raise exception '_recursos deve ser a lista dos recursos do tipo de equipe';
  end if;
  delete from public.obra_frente_recurso where frente_id = _frente_id;
  insert into public.obra_frente_recurso (obra_id, frente_id, categoria, descricao, quantidade, ordem)
  select v_obra, _frente_id, coalesce(nullif(e.v->>'categoria', ''), 'mao_de_obra'), btrim(e.v->>'descricao'),
         (e.v->>'quantidade')::numeric, e.ord::integer
    from jsonb_array_elements(_recursos) with ordinality as e(v, ord);
  get diagnostics n = row_count;
  return n;
end
$$;

-- Cria ou altera a equipe com os fiscais, numa transação. Só as chaves enviadas mudam; 'fiscais' troca a lista
-- (o fiscal com id é alterado, o sem id é criado, o que ficou de fora sai). O equipamento do fiscal passa a ser da
-- equipe.
create or replace function public.conserva_equipe_salvar(_obra_id uuid, _equipe jsonb)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid := nullif(_equipe->>'id', '')::uuid;
  v_nome text := nullif(btrim(_equipe->>'nome'), '');
  f record;
  v_ids uuid[] := '{}';
  v_fid uuid;
begin
  if not coalesce((public.pode_planejar_obra(_obra_id) or public.pode_gerir_acompanhamento(_obra_id)), false) then
    raise exception 'Sem permissão para alterar as equipes desta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_equipe) is distinct from 'object' then
    raise exception '_equipe deve ser um objeto com o nome, o tipo, o contrato e o encarregado da equipe';
  end if;

  if v_id is null then
    if v_nome is null then raise exception 'Informe o nome da equipe'; end if;
    insert into public.equipe (obra_id, nome, tipo, cor, frente_id, contrato_id, encarregado_id, base, user_id, ativo, ordem)
    values (_obra_id, v_nome, coalesce(nullif(_equipe->>'tipo', ''), 'Geral'),
            coalesce(nullif(_equipe->>'cor', ''), '#3b82f6'),
            nullif(_equipe->>'frente_id', '')::uuid, nullif(_equipe->>'contrato_id', '')::uuid,
            nullif(_equipe->>'encarregado_id', '')::uuid, _equipe->>'base', nullif(_equipe->>'user_id', '')::uuid,
            coalesce((_equipe->>'ativo')::boolean, true),
            coalesce((select max(ordem) + 1 from public.equipe where obra_id = _obra_id), 0))
    returning id into v_id;
  else
    if not exists (select 1 from public.equipe where id = v_id and obra_id = _obra_id) then
      raise exception 'Equipe não encontrada nesta obra';
    end if;
    if _equipe ? 'nome' and v_nome is null then raise exception 'Informe o nome da equipe'; end if;
    update public.equipe q set
      nome = case when _equipe ? 'nome' then v_nome else q.nome end,
      frente_id = case when _equipe ? 'frente_id' then nullif(_equipe->>'frente_id', '')::uuid else q.frente_id end,
      contrato_id = case when _equipe ? 'contrato_id' then nullif(_equipe->>'contrato_id', '')::uuid else q.contrato_id end,
      encarregado_id = case when _equipe ? 'encarregado_id'
                            then nullif(_equipe->>'encarregado_id', '')::uuid else q.encarregado_id end,
      base = case when _equipe ? 'base' then _equipe->>'base' else q.base end,
      user_id = case when _equipe ? 'user_id' then nullif(_equipe->>'user_id', '')::uuid else q.user_id end,
      ativo = case when _equipe ? 'ativo' then coalesce((_equipe->>'ativo')::boolean, true) else q.ativo end,
      cor = case when _equipe ? 'cor' and nullif(_equipe->>'cor', '') is not null then _equipe->>'cor' else q.cor end
     where q.id = v_id;
  end if;

  if _equipe ? 'fiscais' then
    if jsonb_typeof(_equipe->'fiscais') is distinct from 'array' then
      raise exception 'fiscais deve ser a lista dos fiscais da equipe';
    end if;
    for f in select e.v, e.ord from jsonb_array_elements(_equipe->'fiscais') with ordinality as e(v, ord) loop
      v_fid := nullif(f.v->>'id', '')::uuid;
      if nullif(btrim(f.v->>'nome'), '') is null then raise exception 'Informe o nome do fiscal'; end if;
      if v_fid is not null and exists (select 1 from public.equipe_fiscal where id = v_fid and equipe_id = v_id) then
        update public.equipe_fiscal
           set nome = f.v->>'nome', telefone = f.v->>'telefone',
               equipamento_id = nullif(f.v->>'equipamento_id', '')::uuid, ordem = f.ord
         where id = v_fid;
      else
        insert into public.equipe_fiscal (obra_id, equipe_id, nome, telefone, equipamento_id, ordem)
        values (_obra_id, v_id, f.v->>'nome', f.v->>'telefone', nullif(f.v->>'equipamento_id', '')::uuid, f.ord)
        returning id into v_fid;
      end if;
      v_ids := v_ids || v_fid;
      -- o equipamento do fiscal é da equipe (o lançamento por equipamento tira a equipe dele)
      update public.obra_equipamento set equipe_id = v_id
       where id = nullif(f.v->>'equipamento_id', '')::uuid and obra_id = _obra_id
         and equipe_id is distinct from v_id;
    end loop;
    delete from public.equipe_fiscal where equipe_id = v_id and not (id = any (v_ids));
  end if;
  return v_id;
end
$$;

-- Aplica a planilha do organograma numa transação. A tela resolve a prévia (o que já existe e o que nasce) e manda:
--   contratos:    [{ref, id?, numero, nome}]
--   servicos:     [{ref, id?, descricao, unidade, modo_medicao, medida_fator}]
--   tipos:        [{ref, id?, nome, layout, executor, servicos: [ref]}]
--   encarregados: [{ref, id?, nome}]
--   equipes:      [{id?, nome, tipo, contrato, encarregado (refs), base, fiscais: [{nome, equipamento}]}]
--   desativar_tipos: [id] (as frentes antigas que não viraram tipo)
-- O equipamento do fiscal é procurado pelo apelido na obra.
create or replace function public.conserva_organograma_importar(_obra_id uuid, _dados jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  m jsonb := '{}';
  x jsonb;
  v_id uuid;
  v_fiscais jsonb;
  n_ct integer := 0; n_sv integer := 0; n_tp integer := 0; n_en integer := 0; n_eq integer := 0; n_ds integer := 0;
begin
  if not coalesce(public.pode_gerir_acompanhamento(_obra_id), false) then
    raise exception 'Sem permissão para montar o organograma desta obra' using errcode = '42501';
  end if;
  if (select modalidade from public.obras where id = _obra_id) is distinct from 'conserva' then
    raise exception 'O organograma é da obra de conserva';
  end if;

  for x in select * from jsonb_array_elements(coalesce(_dados->'contratos', '[]')) loop
    v_id := nullif(x->>'id', '')::uuid;
    if v_id is null then
      insert into public.obra_contrato (obra_id, numero, nome, ordem)
      values (_obra_id, btrim(x->>'numero'), nullif(btrim(x->>'nome'), ''),
              coalesce((select max(ordem) + 1 from public.obra_contrato where obra_id = _obra_id), 0))
      returning id into v_id;
      n_ct := n_ct + 1;
    end if;
    m := m || jsonb_build_object('c:' || (x->>'ref'), v_id);
  end loop;

  for x in select * from jsonb_array_elements(coalesce(_dados->'servicos', '[]')) loop
    v_id := nullif(x->>'id', '')::uuid;
    if v_id is null then
      v_id := public.conserva_servico_salvar(_obra_id, jsonb_build_object(
        'descricao', x->>'descricao', 'unidade', x->>'unidade',
        'modo_medicao', coalesce(nullif(x->>'modo_medicao', ''), 'quantidade'),
        'medida_fator', coalesce(nullif(x->>'medida_fator', '')::numeric, 1)));
      n_sv := n_sv + 1;
    end if;
    m := m || jsonb_build_object('s:' || (x->>'ref'), v_id);
  end loop;

  for x in select * from jsonb_array_elements(coalesce(_dados->'tipos', '[]')) loop
    v_id := nullif(x->>'id', '')::uuid;
    if v_id is null then
      insert into public.obra_frente (obra_id, nome, layout, executor, ordem, ativa)
      values (_obra_id, btrim(x->>'nome'), coalesce(nullif(x->>'layout', ''), 'contagem'),
              coalesce(nullif(x->>'executor', ''), 'equipe'),
              coalesce((select max(ordem) + 1 from public.obra_frente where obra_id = _obra_id), 1), true)
      returning id into v_id;
      n_tp := n_tp + 1;
    else
      update public.obra_frente set ativa = true where id = v_id and obra_id = _obra_id;
      if not found then raise exception 'Tipo de equipe não encontrado nesta obra'; end if;
    end if;
    m := m || jsonb_build_object('t:' || (x->>'ref'), v_id);
    perform public.conserva_frente_servicos_salvar(v_id, coalesce((
      select jsonb_agg(jsonb_build_object('item_orcamentario_id', m->>('s:' || s.r)) order by s.ord)
        from jsonb_array_elements_text(coalesce(x->'servicos', '[]')) with ordinality as s(r, ord)
       where m ? ('s:' || s.r)), '[]'));
  end loop;

  for x in select * from jsonb_array_elements(coalesce(_dados->'encarregados', '[]')) loop
    v_id := nullif(x->>'id', '')::uuid;
    if v_id is null then
      insert into public.encarregado (obra_id, nome, ativo) values (_obra_id, btrim(x->>'nome'), true)
      returning id into v_id;
      n_en := n_en + 1;
    else
      update public.encarregado set ativo = true where id = v_id and obra_id = _obra_id;
      if not found then raise exception 'Encarregado não encontrado nesta obra'; end if;
    end if;
    m := m || jsonb_build_object('e:' || (x->>'ref'), v_id);
  end loop;

  for x in select * from jsonb_array_elements(coalesce(_dados->'equipes', '[]')) loop
    select coalesce(jsonb_agg(jsonb_build_object(
             'nome', fi->>'nome',
             'equipamento_id', (select oe.id from public.obra_equipamento oe
                                 where oe.obra_id = _obra_id
                                   and upper(regexp_replace(btrim(oe.apelido), '\s+', ' ', 'g'))
                                     = upper(regexp_replace(btrim(fi->>'equipamento'), '\s+', ' ', 'g'))
                                 limit 1))
           order by ord), '[]')
      into v_fiscais
      from jsonb_array_elements(coalesce(x->'fiscais', '[]')) with ordinality as t(fi, ord);
    perform public.conserva_equipe_salvar(_obra_id, jsonb_strip_nulls(jsonb_build_object(
      'id', nullif(x->>'id', ''),
      'nome', x->>'nome',
      'frente_id', m->>('t:' || (x->>'tipo')),
      'contrato_id', m->>('c:' || (x->>'contrato')),
      'encarregado_id', m->>('e:' || (x->>'encarregado')),
      'base', x->>'base',
      'ativo', true)) || jsonb_build_object('fiscais', v_fiscais));
    n_eq := n_eq + 1;
  end loop;

  update public.obra_frente set ativa = false
   where obra_id = _obra_id and ativa
     and id in (select (v #>> '{}')::uuid from jsonb_array_elements(coalesce(_dados->'desativar_tipos', '[]')) v);
  get diagnostics n_ds = row_count;

  return jsonb_build_object('contratos', n_ct, 'servicos', n_sv, 'tipos', n_tp, 'encarregados', n_en,
                            'equipes', n_eq, 'tipos_desativados', n_ds);
end
$$;

-- Cria ou altera o tipo de equipe (a frente) com o pacote de serviços e os recursos, numa transação. Só as chaves
-- enviadas mudam; 'servicos' e 'recursos' trocam as listas.
create or replace function public.conserva_tipo_salvar(_obra_id uuid, _tipo jsonb)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid := nullif(_tipo->>'id', '')::uuid;
  v_nome text := nullif(btrim(_tipo->>'nome'), '');
begin
  if not coalesce(public.pode_gerir_acompanhamento(_obra_id), false) then
    raise exception 'Sem permissão para alterar os tipos de equipe desta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_tipo) is distinct from 'object' then
    raise exception '_tipo deve ser um objeto com o nome, o pacote de serviços e os recursos do tipo de equipe';
  end if;
  if v_id is null then
    if v_nome is null then raise exception 'Informe o nome do tipo de equipe'; end if;
    insert into public.obra_frente (obra_id, nome, layout, executor, ordem, ativa)
    values (_obra_id, v_nome, coalesce(nullif(_tipo->>'layout', ''), 'contagem'),
            coalesce(nullif(_tipo->>'executor', ''), 'equipe'),
            coalesce(nullif(_tipo->>'ordem', '')::integer,
                     (select coalesce(max(ordem), 0) + 1 from public.obra_frente where obra_id = _obra_id)),
            coalesce((_tipo->>'ativa')::boolean, true))
    returning id into v_id;
  else
    if _tipo ? 'nome' and v_nome is null then raise exception 'Informe o nome do tipo de equipe'; end if;
    update public.obra_frente f set
      nome = case when _tipo ? 'nome' then v_nome else f.nome end,
      layout = case when _tipo ? 'layout' then coalesce(nullif(_tipo->>'layout', ''), f.layout) else f.layout end,
      executor = case when _tipo ? 'executor' then coalesce(nullif(_tipo->>'executor', ''), f.executor) else f.executor end,
      ordem = case when _tipo ? 'ordem' then coalesce(nullif(_tipo->>'ordem', '')::integer, f.ordem) else f.ordem end,
      ativa = case when _tipo ? 'ativa' then coalesce((_tipo->>'ativa')::boolean, true) else f.ativa end
     where f.id = v_id and f.obra_id = _obra_id;
    if not found then raise exception 'Tipo de equipe não encontrado nesta obra'; end if;
  end if;
  if _tipo ? 'servicos' then perform public.conserva_frente_servicos_salvar(v_id, _tipo->'servicos'); end if;
  if _tipo ? 'recursos' then perform public.conserva_frente_recursos_salvar(v_id, _tipo->'recursos'); end if;
  return v_id;
end
$$;

-- ── 5 e 6. funções que passam a olhar o contrato da equipe ──────────────────────────────────────────────────

-- 5a. view dos lançamentos: o contrato vem da equipe (sem ela, do tipo de equipe)
create or replace view public.vw_acompanhamento_producao_enriquecida with (security_invoker = true) as
SELECT p.id,
    p.obra_id,
    p.data,
    p.item_orcamentario_id,
    p.servico_id,
    p.servico_id AS servico_planejamento_id,
    p.servico_nome,
    p.quantidade AS qtd,
    (p.quantidade * p.fator_conversao)::numeric(14,4) AS qtd_convertida,
    p.fator_conversao,
    p.unidade,
    COALESCE(s.unidade, io.unidade_referencia, p.unidade) AS unidade_plano,
    COALESCE(NULLIF(TRIM(BOTH FROM p.frente), ''::text), '(sem frente)'::text) AS frente,
    p.frente AS frente_raw,
    p.estaca_inicial,
    p.estaca_final,
    p.obs,
    p.origem,
    p.importacao_id,
    p.criado_por,
    COALESCE(pr.nome, p.externo ->> 'cadastrador'::text) AS criado_por_nome,
    p.created_at,
    p.updated_at,
    p.equipe_id,
    p.equipe_id AS equipe_planejamento_id,
    COALESCE(e.nome, p.externo ->> 'equipe'::text, '—'::text) AS equipe_display_nome,
    COALESCE(e.cor, '#94a3b8'::text) AS equipe_display_cor,
    e.tipo AS equipe_tipo,
    p.encarregado_id,
    COALESCE(en.apelido, en.nome, p.externo ->> 'encarregado'::text) AS encarregado_display_nome,
    s.codigo AS servico_codigo,
    COALESCE(s.nome, p.servico_nome) AS servico_display_nome,
    s.unidade AS servico_unidade,
    io.codigo AS servico_grupo_codigo,
    io.descricao AS servico_grupo_descricao,
    pta.tarefa_id AS tarefa_baseline_id,
    pta.data_inicio AS tarefa_data_inicio,
    pta.data_fim AS tarefa_data_fim,
    ( SELECT count(*) AS count
           FROM acompanhamento_foto f
          WHERE f.producao_id = p.id AND f.excluida_em IS NULL) AS fotos_count,
    p.trecho_id,
    p.posicao_inicio_m,
    p.posicao_fim_m,
    COALESCE(tr.nome, p.externo ->> 'trecho'::text) AS trecho_nome,
    tr.tipo AS trecho_tipo,
    ( SELECT string_agg(TRIM(BOTH FROM concat_ws(' '::text, to_char(m.quantidade, 'FM999999990.####'::text), m.unidade, m.nome)), '; '::text ORDER BY m.nome) AS string_agg
           FROM acompanhamento_producao_material m
          WHERE m.producao_id = p.id) AS material_resumo,
    p.app_uuid,
    p.externo_id,
    p.frente_id,
    fr.nome AS frente_nome,
    fr.layout AS frente_layout,
    COALESCE(e.contrato_id, fr.contrato_id) AS contrato_id,
    ct.numero AS contrato_numero,
    ct.nome AS contrato_nome,
    p.equipamento_id,
    oe.apelido AS equipamento_apelido,
    fv.prefixo AS equipamento_prefixo,
    p.lado,
    tr.lado_rotulos ->> p.lado AS lado_rotulo,
    p.faixa,
    p.comprimento_m,
    p.largura_m,
    p.espessura_m,
    p.chuva OR COALESCE((p.externo ->> 'chuva'::text)::boolean, false) AS chuva,
    p.gps_desvio_m,
    p.gps IS NOT NULL AS tem_gps,
    p.externo -> 'divergente_siga'::text AS divergente_siga,
    p.demanda_item_id,
    dmt.nome AS demanda_tipo,
    dm.numero AS demanda_numero
   FROM acompanhamento_producao p
     LEFT JOIN equipe e ON e.id = p.equipe_id
     LEFT JOIN encarregado en ON en.id = p.encarregado_id
     LEFT JOIN item_orcamentario io ON io.id = p.item_orcamentario_id
     LEFT JOIN servico s ON s.id = p.servico_id
     LEFT JOIN profiles pr ON pr.id = p.criado_por
     LEFT JOIN obra_trecho tr ON tr.id = p.trecho_id
     LEFT JOIN planejamento pl ON pl.obra_id = p.obra_id AND pl.id = planejamento_referencia(p.obra_id)
     LEFT JOIN ( SELECT pt.planejamento_id,
            pt.item_orcamentario_id,
            min(pt.data_inicio) AS data_inicio,
            max(pt.data_fim) AS data_fim,
            (array_agg(pt.id ORDER BY pt.data_inicio))[1] AS tarefa_id
           FROM planejamento_tarefa pt
          WHERE pt.item_orcamentario_id IS NOT NULL
          GROUP BY pt.planejamento_id, pt.item_orcamentario_id) pta ON pta.planejamento_id = pl.id AND pta.item_orcamentario_id = p.item_orcamentario_id
     LEFT JOIN obra_frente fr ON fr.id = p.frente_id
     LEFT JOIN obra_contrato ct ON ct.id = COALESCE(e.contrato_id, fr.contrato_id)
     LEFT JOIN obra_equipamento oe ON oe.id = p.equipamento_id
     LEFT JOIN frota_veiculo fv ON fv.id = oe.veiculo_id
     LEFT JOIN demanda_item di ON di.id = p.demanda_item_id
     LEFT JOIN demanda dm ON dm.id = di.demanda_id
     LEFT JOIN obra_demanda_tipo dmt ON dmt.id = dm.tipo_id;

-- 5b. diário: o contrato do dia vem das equipes que lançaram
CREATE OR REPLACE FUNCTION public.fn_diario_retrato(_obra_id uuid, _data date, _atividades jsonb, _aprovado_em timestamp with time zone, _aprovado_por uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obra jsonb;
  v_contratos jsonb;
  v_origem text;
begin
  select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome, 'empresa', e.nome)
    into v_obra
    from public.obras o
    left join public.empresas e on e.id = o.empresa_id
   where o.id = _obra_id;

  -- as frentes com atividade no dia: as das atividades do diário (pelo id ou pelo nome) e as dos lançamentos do dia
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome, 'cliente', c.cliente)
                            order by c.ordem, c.numero), '[]'::jsonb)
    into v_contratos
    from public.obra_contrato c
   where c.obra_id = _obra_id
     and (exists (
            select 1 from public.acompanhamento_producao p
              join public.obra_frente f on f.id = p.frente_id
              left join public.equipe q on q.id = p.equipe_id
             where p.obra_id = _obra_id and p.data = _data
               and coalesce(q.contrato_id, f.contrato_id) = c.id)
          or exists (
       select 1 from public.obra_frente f
        where f.obra_id = _obra_id and f.contrato_id = c.id
          and (exists (select 1
                            from jsonb_array_elements(case when jsonb_typeof(_atividades) = 'array'
                                                           then _atividades else '[]'::jsonb end) a(v)
                           where a.v ->> 'frente_id' = f.id::text
                              or lower(btrim(a.v ->> 'frente')) = lower(btrim(f.nome))))));
  v_origem := case when jsonb_array_length(v_contratos) > 0 then 'frentes' end;
  if v_origem is null then
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome, 'cliente', c.cliente)
                              order by c.ordem, c.numero), '[]'::jsonb)
      into v_contratos
      from public.obra_contrato c
     where c.obra_id = _obra_id
       and (c.ativo or not exists (select 1 from public.obra_contrato x where x.obra_id = _obra_id and x.ativo));
    v_origem := case when jsonb_array_length(v_contratos) > 0 then 'ativos' end;
  end if;

  return jsonb_build_object(
    'versao', 1,
    'obra', v_obra,
    'contratos', v_contratos,
    'contratos_origem', v_origem,
    'demandas', public.fn_diario_demandas(_obra_id, _data),
    'aprovado_em', _aprovado_em,
    'aprovado_por', _aprovado_por,
    'aprovado_por_nome', (select p.nome from public.profiles p where p.id = _aprovado_por));
end
$function$;

-- 5c. SIGA: lançamento da conserva = o que tem tipo de equipe
CREATE OR REPLACE FUNCTION public.siga_aplicar_producao(_obra_id uuid, _linhas jsonb, _vivos bigint[] DEFAULT NULL::bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  l jsonb;
  v_ext bigint;
  v_id uuid;
  v_atual record;
  v_item uuid; v_fator numeric; v_medida text; v_equipe uuid; v_enc uuid; v_trecho uuid;
  v_ini numeric; v_fim numeric; v_comp numeric; v_tipo_tr text;
  v_externo jsonb;
  v_nosso boolean; v_medido boolean; v_obs text;
  v_sig numeric; v_ref numeric; v_dp record; v_div jsonb;
  v_novos integer := 0; v_alterados integer := 0; v_removidos integer := 0; v_iguais integer := 0;
  v_erros jsonb := '[]'::jsonb;
  v_n integer;
begin
  if not exists (select 1 from public.integracao_obra where obra_id = _obra_id) then
    raise exception 'Obra sem vínculo com o SIGA';
  end if;
  perform set_config('infrawork.siga_sync', '1', true);

  for l in select * from jsonb_array_elements(coalesce(_linhas, '[]'::jsonb)) loop
    v_ext := (l->>'externo_id')::bigint;
    begin
      -- o nosso lançamento que foi para o SIGA volta com o nosso id no app_uuid: é a mesma linha
      select p.id, p.origem, p.externo, p.item_orcamentario_id, p.trecho_id, p.quantidade, p.fator_conversao,
             p.comprimento_m, p.largura_m, p.espessura_m,
             (p.lado is not null or p.faixa is not null or p.largura_m is not null or p.equipamento_id is not null
              or p.frente_id is not null)
               as tem_resumo
        into v_atual from public.acompanhamento_producao p
       where p.obra_id = _obra_id and p.externo_id = v_ext;
      if v_atual.id is null and nullif(l->>'app_uuid', '') is not null then
        select p.id, p.origem, p.externo, p.item_orcamentario_id, p.trecho_id, p.quantidade, p.fator_conversao,
               p.comprimento_m, p.largura_m, p.espessura_m,
               (p.lado is not null or p.faixa is not null or p.largura_m is not null or p.equipamento_id is not null
                or p.frente_id is not null)
                 as tem_resumo
          into v_atual from public.acompanhamento_producao p
         where p.obra_id = _obra_id and p.id::text = l->>'app_uuid';
      end if;

      if coalesce((l->>'excluido')::boolean, false) then
        if v_atual.id is not null then
          delete from public.acompanhamento_producao where id = v_atual.id;
          v_removidos := v_removidos + 1;
        end if;
        continue;
      end if;

      -- alteração feita aqui que ainda não chegou ao SIGA: a leitura não passa por cima dela
      if v_atual.id is not null and exists (select 1 from public.integracao_saida s
                                             where s.registro_id = v_atual.id and s.estado in ('pendente', 'erro')) then
        v_iguais := v_iguais + 1;
        continue;
      end if;

      if v_atual.id is not null and v_atual.externo->>'assinatura' is not distinct from l->>'assinatura' then
        v_iguais := v_iguais + 1;
        continue;
      end if;

      -- de-para (o que não tem vínculo, ou cujo registro daqui sumiu, fica em branco e vira pendência). O serviço:
      -- a regra do trecho do lançamento, senão o vínculo geral; a escolhida "fora do orçamento" deixa sem serviço.
      v_item := null; v_fator := 1; v_medida := null; v_equipe := null; v_enc := null; v_trecho := null;
      v_ini := null; v_fim := null;
      select case when not d.ignorado then i.id end,
             case when not d.ignorado and i.id is not null then d.fator_conversao end,
             case when not d.ignorado and i.id is not null then d.medida end
        into v_item, v_fator, v_medida
        from public.integracao_de_para d
        left join public.item_orcamentario i
          on i.id = d.interno_id and i.obra_id = d.obra_id and i.tipo = 'servico_grupo' and i.servico_id is not null
       where d.obra_id = _obra_id and d.tipo = 'servico'
         and d.externo_id = nullif(l->>'servico_id', '')::bigint
         and (d.externo_local_id is null or d.externo_local_id = nullif(l->>'trecho_id', '')::bigint)
       order by d.externo_local_id is null
       limit 1;
      v_fator := coalesce(v_fator, 1);
      select eq.id into v_equipe
        from public.integracao_de_para d join public.equipe eq on eq.id = d.interno_id and eq.obra_id = d.obra_id
       where d.obra_id = _obra_id and d.tipo = 'equipe' and d.externo_id = nullif(l->>'equipe_id', '')::bigint;
      select en.id into v_enc
        from public.integracao_de_para d join public.encarregado en on en.id = d.interno_id and en.obra_id = d.obra_id
       where d.obra_id = _obra_id and d.tipo = 'encarregado'
         and d.externo_id = nullif(l->>'encarregado_id', '')::bigint;
      select tr.id, tr.tipo, tr.comprimento_m into v_trecho, v_tipo_tr, v_comp
        from public.integracao_de_para d join public.obra_trecho tr on tr.id = d.interno_id and tr.obra_id = d.obra_id
       where d.obra_id = _obra_id and d.tipo = 'local' and d.externo_id = nullif(l->>'trecho_id', '')::bigint;
      -- posição no eixo: só quando o conector conseguiu ler a estaca e ela cabe no local
      if v_trecho is not null and v_tipo_tr = 'eixo'
         and nullif(l->>'pos_inicio_m', '') is not null and nullif(l->>'pos_fim_m', '') is not null then
        v_ini := least((l->>'pos_inicio_m')::numeric, (l->>'pos_fim_m')::numeric);
        v_fim := greatest((l->>'pos_inicio_m')::numeric, (l->>'pos_fim_m')::numeric);
        if v_ini < 0 or v_comp is null or v_fim > v_comp + 0.005 then v_ini := null; v_fim := null; end if;
      end if;

      v_externo := jsonb_strip_nulls(jsonb_build_object(
        'servico_id', nullif(l->>'servico_id', '')::bigint, 'servico', l->>'servico',
        'equipe_id', nullif(l->>'equipe_id', '')::bigint, 'equipe', l->>'equipe',
        'encarregado_id', nullif(l->>'encarregado_id', '')::bigint, 'encarregado', l->>'encarregado',
        'trecho_id', nullif(l->>'trecho_id', '')::bigint, 'trecho', l->>'trecho',
        'estaca', l->>'estaca', 'cadastrador', l->>'cadastrador',
        'chuva', (l->>'chuva')::boolean, 'assinatura', l->>'assinatura'));

      v_nosso := v_atual.id is not null and v_atual.origem <> 'siga';
      v_medido := v_nosso and exists (select 1 from public.servico_parametro sp
                                       where sp.item_orcamentario_id = v_atual.item_orcamentario_id
                                         and sp.modo_medicao <> 'quantidade');
      -- a observação daqui não leva o resumo que o conector pôs no começo
      v_obs := case when v_nosso and v_atual.tem_resumo and nullif(l->>'obs_resumo', '') is not null
                    then nullif(l->>'obs_texto', '')
                    else nullif(l->>'obs', '') end;

      if v_atual.id is null then
        insert into public.acompanhamento_producao (
          obra_id, data, item_orcamentario_id, servico_nome, unidade, equipe_id, encarregado_id, quantidade,
          fator_conversao, estaca_inicial, estaca_final, obs, origem, trecho_id, posicao_inicio_m, posicao_fim_m,
          externo_id, externo)
        values (
          _obra_id, (l->>'data')::date, v_item, coalesce(nullif(trim(l->>'servico'), ''), 'Serviço do SIGA'),
          l->>'unidade', v_equipe, v_enc, coalesce((l->>'quantidade')::numeric, 0), v_fator,
          coalesce(nullif(l->>'estaca_inicial', ''), nullif(l->>'estaca', '')), nullif(l->>'estaca_final', ''),
          nullif(l->>'obs', ''), 'siga', v_trecho, v_ini, v_fim, v_ext, v_externo)
        returning id into v_id;
        v_novos := v_novos + 1;
      elsif v_medido then
        -- serviço com forma de medir: a medida é daqui. Confere o número de lá com o que foi enviado.
        v_id := v_atual.id;
        v_sig := coalesce((l->>'quantidade')::numeric, 0);
        v_ref := nullif(v_atual.externo->>'enviado_qtd', '')::numeric;
        if v_ref is null then
          select d.medida, d.fator_conversao into v_dp
            from public.integracao_de_para d
           where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = v_atual.item_orcamentario_id
             and not d.ignorado
           order by (d.externo_id = nullif(l->>'servico_id', '')::bigint) desc,
                    case when d.externo_local_id is null then 1
                         when d.externo_local_id = nullif(l->>'trecho_id', '')::bigint then 2
                         else 0 end desc,
                    d.principal desc, d.externo_id, d.externo_local_id nulls first
           limit 1;
          v_ref := round(case coalesce(v_dp.medida, 'quantidade')
                           when 'comprimento' then v_atual.comprimento_m
                           when 'area' then v_atual.comprimento_m * v_atual.largura_m
                           when 'volume' then v_atual.comprimento_m * v_atual.largura_m * v_atual.espessura_m
                           else v_atual.quantidade * coalesce(v_atual.fator_conversao, 1)
                                / coalesce(nullif(v_dp.fator_conversao, 0), 1) end, 2);
        end if;
        v_div := null;
        if v_ref is null or abs(v_sig - v_ref) > 0.0051
           or v_item is distinct from v_atual.item_orcamentario_id
           or v_trecho is distinct from v_atual.trecho_id then
          v_div := jsonb_strip_nulls(jsonb_build_object(
            -- a data em que a diferença apareceu (fica a primeira enquanto o número de lá não muda)
            'em', case when (v_atual.externo->'divergente_siga'->>'qtd')::numeric = v_sig
                       then v_atual.externo->'divergente_siga'->'em' else to_jsonb(now()) end,
            'qtd', v_sig, 'enviado', v_ref,
            'servico', case when v_item is distinct from v_atual.item_orcamentario_id then l->>'servico' end,
            'trecho', case when v_trecho is distinct from v_atual.trecho_id then l->>'trecho' end));
        end if;
        update public.acompanhamento_producao
           set data = (l->>'data')::date,
               equipe_id = v_equipe,
               encarregado_id = v_enc,
               obs = v_obs,
               chuva = coalesce((l->>'chuva')::boolean, false),
               externo_id = v_ext,
               externo = v_externo || jsonb_strip_nulls(jsonb_build_object(
                           'enviado_qtd', v_atual.externo->'enviado_qtd', 'divergente_siga', v_div))
         where id = v_id;
        v_alterados := v_alterados + 1;
        continue;
      else
        v_id := v_atual.id;
        update public.acompanhamento_producao
           set data = (l->>'data')::date,
               item_orcamentario_id = v_item,
               servico_id = null,
               servico_nome = coalesce(nullif(trim(l->>'servico'), ''), servico_nome),
               unidade = l->>'unidade',
               equipe_id = v_equipe,
               encarregado_id = v_enc,
               quantidade = coalesce((l->>'quantidade')::numeric, 0),
               fator_conversao = v_fator,
               estaca_inicial = coalesce(nullif(l->>'estaca_inicial', ''), nullif(l->>'estaca', '')),
               estaca_final = nullif(l->>'estaca_final', ''),
               obs = v_obs,
               -- a chuva do lançamento daqui é a de lá (a do que nasceu no SIGA fica só em `externo`)
               chuva = case when origem <> 'siga' then coalesce((l->>'chuva')::boolean, false) else chuva end,
               trecho_id = v_trecho,
               -- lançamento que saiu daqui: se a estaca não voltou legível, fica a posição que foi lançada
               posicao_inicio_m = case when v_ini is null and origem <> 'siga' and trecho_id is not distinct from v_trecho
                                       then posicao_inicio_m else v_ini end,
               posicao_fim_m = case when v_ini is null and origem <> 'siga' and trecho_id is not distinct from v_trecho
                                    then posicao_fim_m else v_fim end,
               externo_id = v_ext, externo = v_externo
         where id = v_id;
        v_alterados := v_alterados + 1;
      end if;

      delete from public.acompanhamento_producao_material where producao_id = v_id;
      if nullif(trim(l->'material'->>'nome'), '') is not null
         and coalesce((l->'material'->>'quantidade')::numeric, 0) > 0 then
        insert into public.acompanhamento_producao_material (producao_id, nome, quantidade, unidade)
        values (v_id, trim(l->'material'->>'nome'), (l->'material'->>'quantidade')::numeric,
                nullif(l->'material'->>'unidade', ''));
      end if;
    exception when others then
      -- uma linha ruim não derruba o lote: fica registrada e as outras entram
      if jsonb_array_length(v_erros) < 20 then
        v_erros := v_erros || jsonb_build_object('externo_id', v_ext, 'erro', sqlerrm);
      end if;
    end;
  end loop;

  if _vivos is not null then
    delete from public.acompanhamento_producao
     where obra_id = _obra_id and origem = 'siga' and not (externo_id = any (_vivos));
    get diagnostics v_n = row_count;
    v_removidos := v_removidos + v_n;
  end if;

  perform set_config('infrawork.siga_sync', '', true);
  return jsonb_build_object('novos', v_novos, 'alterados', v_alterados, 'iguais', v_iguais,
                            'removidos', v_removidos, 'erros', v_erros);
end
$function$;

-- 5d. SIGA: o número do contrato no resumo vem da equipe
CREATE OR REPLACE FUNCTION public.siga_saida_lote(_integracao_id uuid DEFAULT NULL::uuid, _obra_id uuid DEFAULT NULL::uuid, _limite integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(x.item order by x.id), '[]'::jsonb)
  from (
    select s.id, jsonb_build_object(
      'id', s.id, 'obra_id', s.obra_id, 'integracao_id', s.integracao_id, 'empresa_id', i.empresa_id,
      'projeto_id', io.externo_projeto_id, 'operacao', s.operacao,
      'simulacao', s.simulacao or io.gravacao = 'simulacao',
      'registro_id', s.registro_id, 'externo_id', coalesce(p.externo_id, s.externo_id),
      -- lançamento que nasceu no SIGA é alterado pelo número de lá; o que nasceu aqui, pelo nosso id (app_uuid)
      'nasceu_no_siga', coalesce(p.origem = 'siga', false),
      'usuario', (select jsonb_build_object('externo_id', iu.externo_id, 'nome', iu.externo_nome, 'ativo', iu.ativo)
                    from integracao_usuario iu
                   where iu.user_id = s.usuario_id and iu.integracao_id = s.integracao_id),
      'producao', case when p.id is not null then jsonb_build_object(
        'data', p.data, 'quantidade', p.quantidade, 'fator_conversao', p.fator_conversao, 'obs', p.obs,
        'estaca_inicial', p.estaca_inicial, 'estaca_final', p.estaca_final, 'externo_estaca', p.externo->>'estaca',
        'posicao_inicio_m', p.posicao_inicio_m, 'posicao_fim_m', p.posicao_fim_m,
        'chuva', case when p.origem = 'siga' then coalesce((p.externo->>'chuva')::boolean, false) else p.chuva end,
        'lado', p.lado, 'lado_rotulo', tr.lado_rotulos ->> p.lado, 'faixa', p.faixa,
        'comprimento_m', p.comprimento_m, 'largura_m', p.largura_m, 'espessura_m', p.espessura_m,
        'equipamento', case when oe.id is not null then
                         jsonb_build_object('apelido', oe.apelido, 'prefixo', fv.prefixo) end,
        'frente', fr.nome, 'contrato', ct.numero) end,
      'servico', case when sv.externo_id is not null then jsonb_build_object(
                   'externo_id', sv.externo_id, 'fator', sv.fator_conversao, 'medida', sv.medida,
                   'modo_medicao', coalesce((select sp.modo_medicao from servico_parametro sp
                                              where sp.item_orcamentario_id = p.item_orcamentario_id),
                                            'quantidade')) end,
      'equipe', (select jsonb_build_object('externo_id', d.externo_id, 'nome', d.externo_nome)
                   from integracao_de_para d
                  where d.obra_id = s.obra_id and d.tipo = 'equipe' and d.interno_id = p.equipe_id
                  order by (d.externo_id = nullif(p.externo->>'equipe_id', '')::bigint) desc nulls last,
                           d.principal desc, d.externo_id limit 1),
      'encarregado', (select jsonb_build_object('externo_id', d.externo_id, 'nome', d.externo_nome)
                        from integracao_de_para d
                       where d.obra_id = s.obra_id and d.tipo = 'encarregado' and d.interno_id = p.encarregado_id
                       order by (d.externo_id = nullif(p.externo->>'encarregado_id', '')::bigint) desc nulls last,
                                d.principal desc, d.externo_id limit 1),
      'local', case
        when sv.externo_local_id is not null then jsonb_build_object(
          'externo_id', sv.externo_local_id,
          'nome', coalesce((select dl.externo_nome from integracao_de_para dl
                             where dl.obra_id = s.obra_id and dl.tipo = 'local' and dl.externo_id = sv.externo_local_id),
                           sv.externo_local_nome, 'Trecho ' || sv.externo_local_id),
          'eixo', (select case when t.tipo = 'eixo' then jsonb_build_object(
                            'unidade', t.unidade_espaco_padrao,
                            'marcador_inicial', coalesce(t.marcador_valor_inicial, 0),
                            'sentido', case when t.geometry_sentido = 'invertido' then 'invertido' else 'natural' end) end
                     from integracao_de_para dl
                     join obra_trecho t on t.id = dl.interno_id
                    where dl.obra_id = s.obra_id and dl.tipo = 'local' and dl.externo_id = sv.externo_local_id
                      and dl.interno_id = p.trecho_id
                    limit 1))
        else (select jsonb_build_object(
                       'externo_id', d.externo_id, 'nome', d.externo_nome,
                       'eixo', case when t.tipo = 'eixo' then jsonb_build_object(
                                 'unidade', t.unidade_espaco_padrao,
                                 'marcador_inicial', coalesce(t.marcador_valor_inicial, 0),
                                 'sentido', case when t.geometry_sentido = 'invertido' then 'invertido' else 'natural' end) end)
                from integracao_de_para d
                join obra_trecho t on t.id = d.interno_id
               where d.obra_id = s.obra_id and d.tipo = 'local' and d.interno_id = p.trecho_id
               order by (d.externo_id = nullif(p.externo->>'trecho_id', '')::bigint) desc nulls last,
                        d.principal desc, d.externo_id limit 1) end,
      'material', (select jsonb_build_object('nome', m.nome, 'quantidade', m.quantidade, 'unidade', m.unidade)
                     from acompanhamento_producao_material m
                    where m.producao_id = p.id and coalesce(m.quantidade, 0) > 0
                    order by m.id limit 1)
    ) as item
    from integracao_saida s
    join integracao_obra io on io.obra_id = s.obra_id and io.gravacao <> 'desligada'
    join integracao i on i.id = s.integracao_id and i.ativa
    left join acompanhamento_producao p on p.id = s.registro_id
    left join obra_trecho tr on tr.id = p.trecho_id
    left join obra_equipamento oe on oe.id = p.equipamento_id
    left join frota_veiculo fv on fv.id = oe.veiculo_id
    left join obra_frente fr on fr.id = p.frente_id
    left join equipe eqc on eqc.id = p.equipe_id
    left join obra_contrato ct on ct.id = coalesce(eqc.contrato_id, fr.contrato_id)
    left join lateral (
      select d.externo_id, d.fator_conversao, d.medida, d.externo_local_id, d.externo_local_nome
        from integracao_de_para d
       where d.obra_id = s.obra_id and d.tipo = 'servico' and d.interno_id = p.item_orcamentario_id
         and not d.ignorado
       -- a regra do local do lançamento vem antes do vínculo geral, e o geral antes da regra de outro local
       order by (d.externo_id = nullif(p.externo->>'servico_id', '')::bigint) desc nulls last,
                case when d.externo_local_id is null then 1
                     when d.externo_local_id = nullif(p.externo->>'trecho_id', '')::bigint
                       or d.externo_local_id in (select dl.externo_id from integracao_de_para dl
                                                  where dl.obra_id = s.obra_id and dl.tipo = 'local'
                                                    and dl.interno_id = p.trecho_id) then 2
                     else 0 end desc,
                d.principal desc, d.externo_id, d.externo_local_id nulls first
       limit 1
    ) sv on true
    where (s.estado = 'pendente' or (s.estado = 'erro' and s.tentativas < 5))
      and (_integracao_id is null or s.integracao_id = _integracao_id)
      and (_obra_id is null or s.obra_id = _obra_id)
    order by s.id
    limit greatest(1, least(coalesce(_limite, 50), 200))
  ) x
$function$;

-- 6. prontidão da conserva: tipos de equipe e o organograma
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
    -- conserva 1. contratos e tipos de equipe (a frente de serviço é o tipo de equipe)
    select count(*) into n from obra_contrato where obra_id = _obra_id and ativo;
    select count(*) into n2 from obra_frente where obra_id = _obra_id and ativa;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by ordem, nome), '[]'), count(*)
      into itens, n3
      from obra_frente f
     where f.obra_id = _obra_id and f.ativa
       and not exists (select 1 from obra_frente_servico fs where fs.frente_id = f.id);
    etapas := etapas || jsonb_build_object(
      'chave', 'frentes', 'titulo', 'Contratos e tipos de equipe',
      'situacao', case when n2 = 0 then 'pendente' when n3 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n2 = 0 then 'Cadastre os contratos e os tipos de equipe da obra.'
                     when n3 > 0 then n3 || ' de ' || n2 || ' tipos de equipe sem serviço: não aparecem no lançamento.'
                     else 'Tipos de equipe: ' || n2 || '; contratos: ' || n || '.' end,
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
                     when n2 > 0 then n2 || ' de ' || n || ' serviços fora dos tipos de equipe: não aparecem no lançamento.'
                     else 'Serviços: ' || n || ' (' || v_txt || ').' end,
      'rota', '/planejamento/trechos', 'itens', itens);
  end if;

  -- 3. equipes (a obra que não aponta o encarregado no lançamento não é cobrada por equipe sem encarregado;
  --    na conserva a equipe nasce do organograma: tipo, contrato e encarregado)
  if v_conserva then
    select count(*), count(*) filter (where encarregado_id is null or frente_id is null or contrato_id is null)
      into n, n2
      from equipe where obra_id = _obra_id and ativo and not is_sistema;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by ordem, nome), '[]') into itens
      from equipe where obra_id = _obra_id and ativo and not is_sistema
       and (encarregado_id is null or frente_id is null or contrato_id is null);
    etapas := etapas || jsonb_build_object(
      'chave', 'equipes', 'titulo', 'Organograma: encarregados e equipes',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Monte o organograma: os encarregados e as equipes de cada um.'
                     when n2 > 0 then n2 || ' de ' || n || ' equipes sem tipo, contrato ou encarregado.'
                     else 'Equipes: ' || n || ', todas com tipo, contrato e encarregado.' end,
      'rota', '/planejamento/parametrizacao', 'itens', itens);
  else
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
  end if;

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

-- ── 7. lançamento sem frente: o tipo da equipe ─────────────────────────────────────────────────────────────
-- Com os tipos de equipe, o mesmo serviço fica em mais de um tipo (roçada manual na equipe de roçada e na
-- multifuncional). O lançamento que não diz a frente vai para o tipo da equipe (ou o da equipe do equipamento)
-- quando o serviço está no pacote dele; senão, continua valendo a única frente ativa do serviço.

CREATE OR REPLACE FUNCTION public.fn_acomp_prod_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_item record; v_par record; v_tr record;
        v_siga boolean := new.origem = 'siga';
        -- as regras da medida, da frente e do equipamento não valem para o que o SIGA manda (o lançamento de lá e
        -- o nosso que volta de lá na leitura)
        v_externo boolean := new.origem = 'siga' or coalesce(current_setting('infrawork.siga_sync', true), '') = '1';
        v_tem_par boolean := false;
        v_modo text := 'quantidade';
        v_mudou boolean;
        v_local record;
        v_frente record;
        v_eq record;
        v_equipe record;
        v_n integer;
        v_tipo uuid;
        v_gi numeric; v_gf numeric; v_txt text;
begin
  if new.item_orcamentario_id is not null then
    select i.obra_id, i.tipo, i.servico_id, i.descricao,
           coalesce(s.unidade, i.unidade_referencia) as unidade
      into v_item
      from public.item_orcamentario i
      left join public.servico s on s.id = i.servico_id
     where i.id = new.item_orcamentario_id;
    if v_item.obra_id is null then raise exception 'Item orçamentário inexistente'; end if;
    if v_item.obra_id <> new.obra_id then raise exception 'Item orçamentário de outra obra'; end if;
    if v_item.tipo <> 'servico_grupo' then raise exception 'Só itens com composição (servico_grupo) recebem produção'; end if;
    if v_item.servico_id is null then
      raise exception 'Agrupamento sem composição vinculada não recebe produção — vincule uma composição no orçamento';
    end if;
    new.servico_id   := coalesce(new.servico_id, v_item.servico_id);
    new.servico_nome := coalesce(nullif(trim(new.servico_nome), ''), v_item.descricao);
    new.unidade      := coalesce(new.unidade, v_item.unidade);

    -- parametrização do serviço (vale para lançamentos novos e para quem muda quantidade/serviço)
    select * into v_par from public.servico_parametro where item_orcamentario_id = new.item_orcamentario_id;
    v_tem_par := found;
    if v_tem_par and not v_siga then
      if v_par.modo_lancamento = 'viagens' and new.origem <> 'viagens'
         and (tg_op = 'INSERT' or new.quantidade is distinct from old.quantidade
              or new.item_orcamentario_id is distinct from old.item_orcamentario_id) then
        raise exception 'O serviço "%" é alimentado por viagens: lance as viagens do dia', v_item.descricao;
      end if;
      -- observação desligada vale para o apontador (a nota "N viagens" da produção das viagens fica)
      if not v_par.habilita_obs and new.origem <> 'viagens' then new.obs := null; end if;
      if v_par.exige_local and new.origem <> 'viagens' then
        if new.trecho_id is null then
          raise exception 'Informe o local do lançamento de "%"', v_item.descricao;
        end if;
        select tipo into v_tr from public.obra_trecho where id = new.trecho_id;
        if v_tr.tipo = 'eixo' and new.posicao_inicio_m is null then
          raise exception 'Informe as estacas inicial e final do lançamento de "%"', v_item.descricao;
        end if;
      end if;
    end if;

    -- medida, lado, faixa, frente e equipamento
    if not v_externo and new.origem <> 'viagens' then
      if v_tem_par then v_modo := v_par.modo_medicao; end if;
      v_mudou := tg_op = 'INSERT'
        or new.item_orcamentario_id is distinct from old.item_orcamentario_id
        or new.quantidade is distinct from old.quantidade
        or new.trecho_id is distinct from old.trecho_id
        or new.posicao_inicio_m is distinct from old.posicao_inicio_m
        or new.posicao_fim_m is distinct from old.posicao_fim_m
        or new.comprimento_m is distinct from old.comprimento_m
        or new.largura_m is distinct from old.largura_m
        or new.espessura_m is distinct from old.espessura_m
        or new.lado is distinct from old.lado
        or new.faixa is distinct from old.faixa;

      if v_mudou then
        if new.trecho_id is not null then
          select t.nome, t.tipo, t.comprimento_m, t.lado_rotulos into v_local
            from public.obra_trecho t where t.id = new.trecho_id;
        end if;

        -- a quantidade pela medida (a que veio de quem chama é ignorada)
        if v_modo in ('extensao', 'extensao_largura', 'dimensoes') then
          if new.trecho_id is null then
            raise exception 'O serviço "%" é medido no eixo: informe um local com estaqueamento', v_item.descricao;
          end if;
          if v_local.tipo is distinct from 'eixo' then
            raise exception 'O serviço "%" é medido no eixo: informe um local com estaqueamento', v_item.descricao;
          end if;
          if v_modo = 'dimensoes' then
            if new.comprimento_m is null or new.largura_m is null or new.espessura_m is null then
              raise exception 'Informe o comprimento, a largura e a espessura do lançamento de "%"', v_item.descricao;
            end if;
            if new.posicao_inicio_m is null then
              raise exception 'Informe a posição do lançamento de "%"', v_item.descricao;
            end if;
            -- sem a posição final, ela é a inicial mais o comprimento, sem passar do fim do local
            if new.posicao_fim_m is null then
              new.posicao_fim_m := least(new.posicao_inicio_m + new.comprimento_m,
                                         greatest(v_local.comprimento_m, new.posicao_inicio_m));
            end if;
            new.quantidade := round(new.comprimento_m * new.largura_m * new.espessura_m * v_par.medida_fator, 4);
          else
            if new.posicao_inicio_m is null or new.posicao_fim_m is null then
              raise exception 'Informe a posição inicial e a final do lançamento de "%"', v_item.descricao;
            end if;
            if new.posicao_fim_m = new.posicao_inicio_m then
              raise exception 'A posição final do lançamento de "%" deve ser diferente da inicial', v_item.descricao;
            end if;
            new.comprimento_m := abs(new.posicao_fim_m - new.posicao_inicio_m);
            if v_modo = 'extensao' then
              new.quantidade := round(new.comprimento_m * v_par.medida_fator, 4);
            else
              if new.largura_m is null then
                raise exception 'Informe a largura do lançamento de "%"', v_item.descricao;
              end if;
              new.quantidade := round(new.comprimento_m * new.largura_m * v_par.medida_fator, 4);
            end if;
          end if;
        elsif v_modo = 'contagem' then
          if new.quantidade is null then
            raise exception 'Informe a quantidade do lançamento de "%"', v_item.descricao;
          end if;
          -- contagem num ponto: a posição final é a inicial
          if new.posicao_fim_m is null and new.posicao_inicio_m is not null then
            new.posicao_fim_m := new.posicao_inicio_m;
          end if;
        end if;

        -- lado e faixa
        new.faixa := nullif(btrim(new.faixa), '');
        if v_tem_par and v_par.pede_lado and new.lado is null then
          raise exception 'Informe o lado do lançamento de "%"', v_item.descricao;
        end if;
        if new.lado is not null then
          if new.trecho_id is null then
            raise exception 'Informe o local do lançamento de "%" para dizer o lado', v_item.descricao;
          end if;
          if v_local.lado_rotulos is null or not (v_local.lado_rotulos ? new.lado) then
            raise exception 'O local "%" não tem o lado %', v_local.nome, new.lado;
          end if;
        end if;
        if v_tem_par and v_par.pede_faixa and new.faixa is null then
          raise exception 'Informe a faixa do lançamento de "%"', v_item.descricao;
        end if;
      end if;

      -- frente: confere a informada; sem ela, vale a única frente ativa do serviço (a cascata da exclusão da
      -- frente, que só zera a coluna, passa)
      if (tg_op = 'INSERT' or new.item_orcamentario_id is distinct from old.item_orcamentario_id
          or new.frente_id is distinct from old.frente_id)
         and not (tg_op = 'UPDATE' and new.frente_id is null and old.frente_id is not null
                  and not exists (select 1 from public.obra_frente f where f.id = old.frente_id)) then
        if new.frente_id is not null then
          select f.obra_id, f.nome into v_frente from public.obra_frente f where f.id = new.frente_id;
          if v_frente.obra_id is null or v_frente.obra_id <> new.obra_id then
            raise exception 'Frente de outra obra';
          end if;
          if not exists (select 1 from public.obra_frente_servico fs
                          where fs.frente_id = new.frente_id and fs.item_orcamentario_id = new.item_orcamentario_id) then
            raise exception 'O serviço "%" não está na frente "%"', v_item.descricao, v_frente.nome;
          end if;
        else
          -- o tipo da equipe (organograma da conserva), ou o da equipe do equipamento, quando o serviço está no
          -- pacote dele; senão, a única frente ativa do serviço
          select q.frente_id into v_tipo
            from public.equipe q
            join public.obra_frente f on f.id = q.frente_id and f.ativa
           where q.id = coalesce(new.equipe_id, (select e.equipe_id from public.obra_equipamento e
                                                  where e.id = new.equipamento_id))
             and q.obra_id = new.obra_id
             and exists (select 1 from public.obra_frente_servico fs
                          where fs.frente_id = q.frente_id and fs.item_orcamentario_id = new.item_orcamentario_id);
          if v_tipo is not null then
            new.frente_id := v_tipo;
          else
            select count(*), (array_agg(f.id))[1] into v_n, new.frente_id
              from public.obra_frente_servico fs
              join public.obra_frente f on f.id = fs.frente_id
             where fs.item_orcamentario_id = new.item_orcamentario_id and f.ativa;
            if v_n > 1 then
              raise exception 'O serviço "%" está em mais de uma frente: informe a frente do lançamento', v_item.descricao;
            end if;
          end if;
        end if;
      end if;

      -- equipamento: da obra e ativo (conferido quando entra ou muda)
      if new.equipamento_id is not null then
        select e.obra_id, e.ativo, e.equipe_id, e.apelido into v_eq
          from public.obra_equipamento e where e.id = new.equipamento_id;
        if tg_op = 'INSERT' or new.equipamento_id is distinct from old.equipamento_id then
          if v_eq.obra_id is null or v_eq.obra_id <> new.obra_id then
            raise exception 'Equipamento de outra obra';
          end if;
          if not v_eq.ativo then
            raise exception 'O equipamento "%" está inativo nesta obra', v_eq.apelido;
          end if;
        end if;
        -- sem equipe informada, vale a do equipamento (e o encarregado dela)
        if new.equipe_id is null and v_eq.equipe_id is not null then
          select q.id, q.encarregado_id into v_equipe
            from public.equipe q where q.id = v_eq.equipe_id and q.obra_id = new.obra_id;
          if v_equipe.id is not null then
            new.equipe_id := v_equipe.id;
            if new.encarregado_id is null then new.encarregado_id := v_equipe.encarregado_id; end if;
          end if;
        end if;
      end if;

      -- frente que lança por equipamento (a cascata da exclusão do equipamento passa). Na importação da planilha
      -- do cliente, a equipe vale no lugar do equipamento: o histórico anterior ao lançamento por equipamento foi
      -- feito por equipe.
      if new.frente_id is not null and new.equipamento_id is null
         and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id
              or new.equipamento_id is distinct from old.equipamento_id)
         and not (tg_op = 'UPDATE' and old.equipamento_id is not null
                  and not exists (select 1 from public.obra_equipamento e where e.id = old.equipamento_id)) then
        select f.nome, f.executor into v_frente from public.obra_frente f where f.id = new.frente_id;
        if v_frente.executor = 'equipamento' then
          if new.origem = 'importacao' then
            if new.equipe_id is null then
              raise exception 'A frente "%" lança por equipamento: informe o equipamento ou, na importação, a equipe', v_frente.nome;
            end if;
          else
            raise exception 'A frente "%" lança por equipamento: informe o equipamento', v_frente.nome;
          end if;
        end if;
      end if;
    end if;
  end if;
  -- a produção das viagens só muda pelas viagens (exclusões em cascata — `set null` de item/equipe — passam)
  if new.origem = 'viagens' and coalesce(current_setting('infrawork.viagens_sync', true), '') <> '1'
     and (tg_op = 'INSERT' or new.origem is distinct from old.origem
          or new.quantidade is distinct from old.quantidade or new.data is distinct from old.data
          or new.trecho_id is distinct from old.trecho_id
          or new.posicao_inicio_m is distinct from old.posicao_inicio_m
          or new.posicao_fim_m is distinct from old.posicao_fim_m) then
    raise exception 'A produção das viagens é calculada pelas viagens do dia';
  end if;
  if new.servico_nome is null or trim(new.servico_nome) = '' then
    raise exception 'servico_nome obrigatório';
  end if;
  if new.equipe_id is not null and not exists (
    select 1 from public.equipe e where e.id = new.equipe_id and e.obra_id = new.obra_id
  ) then raise exception 'Equipe de outra obra'; end if;
  if new.encarregado_id is not null and not exists (
    select 1 from public.encarregado en where en.id = new.encarregado_id and en.obra_id = new.obra_id
  ) then raise exception 'Encarregado de outra obra'; end if;
  if new.data > current_date + 1 and not v_siga then raise exception 'Data no futuro'; end if;

  -- diferença entre a posição do lançamento e a posição pelo celular (o melhor dos dois pareamentos: outro
  -- gatilho pode trocar início e fim de ordem)
  new.gps_desvio_m := null;
  if new.gps is not null and new.posicao_inicio_m is not null then
    v_txt := new.gps #>> '{inicio,posicao_m}';
    if v_txt ~ '^-?[0-9]+(\.[0-9]+)?$' then v_gi := v_txt::numeric; end if;
    v_txt := new.gps #>> '{fim,posicao_m}';
    if v_txt ~ '^-?[0-9]+(\.[0-9]+)?$' then v_gf := v_txt::numeric; end if;
    if v_gi is not null or v_gf is not null then
      new.gps_desvio_m := round(least(
        greatest(abs(v_gi - new.posicao_inicio_m), abs(v_gf - coalesce(new.posicao_fim_m, new.posicao_inicio_m))),
        greatest(abs(v_gi - coalesce(new.posicao_fim_m, new.posicao_inicio_m)), abs(v_gf - new.posicao_inicio_m))), 3);
    end if;
  end if;

  if tg_op = 'INSERT' then new.criado_por := coalesce(new.criado_por, auth.uid()); end if;
  new.updated_at := now();
  return new;
end $function$;
