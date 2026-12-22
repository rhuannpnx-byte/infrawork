-- 0133 — Classe gerencial dos recursos: a linha do custo direto no mês a mês da Lucratividade (Agregados,
-- Betuminoso, Material de desgaste, Serviços de usinagem…), como nas planilhas de planejamento das obras.
--
-- A lista é da empresa (recurso_classe) e nasce com 33 classes sugeridas. Cada recurso da obra pode ter uma
-- (recurso.classe_id). Recurso sem classe vai pela classe padrão do grupo (grupo_padrao): Mão de obra,
-- Locação de máquinas, equipamentos e veículos, Combustível e lubrificante. Material e administrativo sem classe
-- ficam à vista como "sem classe", para serem classificados.
-- A classe não muda valor nenhum: passa mesmo com o orçamento travado pela linha de base.
-- Gravação só pelas funções: recurso_classe_salvar (a lista, por quem edita o orçamento na empresa) e
-- recurso_definir_classe (em lote, por quem edita o orçamento da obra). A importação de recursos aceita a coluna
-- "Classe gerencial" pelo nome e a cópia de composição leva a classe para a outra obra.

-- ── 1. Lista de classes por empresa ──────────────────────────────────────────────────────────────────────────

create table if not exists public.recurso_classe (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nome text not null,
  ordem int not null default 0,
  ativo boolean not null default true,
  grupo_padrao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_recurso_classe_nome check (length(trim(nome)) between 1 and 80),
  constraint chk_recurso_classe_grupo check (grupo_padrao in ('MO', 'MVE', 'COMBUSTIVEL')),
  constraint chk_recurso_classe_padrao_ativa check (grupo_padrao is null or ativo)
);
create unique index if not exists uq_recurso_classe_nome on public.recurso_classe (empresa_id, lower(nome));
create unique index if not exists uq_recurso_classe_padrao on public.recurso_classe (empresa_id, grupo_padrao)
  where grupo_padrao is not null;

comment on table public.recurso_classe is
  'Classes gerenciais da empresa: a linha do custo direto no mês a mês da Lucratividade. grupo_padrao marca a classe dos recursos sem classe daquele grupo (MO, MVE, COMBUSTIVEL). Grava só por recurso_classe_salvar.';

alter table public.recurso_classe enable row level security;
drop policy if exists recurso_classe_select on public.recurso_classe;
create policy recurso_classe_select on public.recurso_classe for select to authenticated
  using ((select public.auth_role()) = 'god' or empresa_id = (select public.auth_empresa_id()));
revoke all on table public.recurso_classe from anon, authenticated;
grant select on table public.recurso_classe to authenticated;

-- ── 2. Classe do recurso ─────────────────────────────────────────────────────────────────────────────────────

alter table public.recurso
  add column if not exists classe_id uuid references public.recurso_classe(id) on delete set null;
create index if not exists idx_recurso_classe on public.recurso (classe_id);
comment on column public.recurso.classe_id is
  'Classe gerencial (recurso_classe da empresa da obra). Sem classe: a classe padrão do grupo (MO, MVE, COMBUSTIVEL) ou "sem classe" (material, administrativo).';

create or replace function public.fn_recurso_classe_valida() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.classe_id is null then return new; end if;
  if not exists (select 1 from public.recurso_classe c join public.obras o on o.empresa_id = c.empresa_id
                  where c.id = new.classe_id and o.id = new.obra_id) then
    raise exception 'A classe gerencial é de outra empresa' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_recurso_classe_valida on public.recurso;
create trigger trg_recurso_classe_valida before insert or update of classe_id, obra_id on public.recurso
  for each row execute function public.fn_recurso_classe_valida();

-- ── 3. Lista sugerida (empresas de hoje e as novas) ──────────────────────────────────────────────────────────

create or replace function public.recurso_classe_semear(_empresa_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if exists (select 1 from public.recurso_classe where empresa_id = _empresa_id) then return 0; end if;
  insert into public.recurso_classe (empresa_id, nome, ordem, grupo_padrao)
  select _empresa_id, v.nome, v.ordem, v.grupo
    from (values
      (1, 'Mão de obra', 'MO'),
      (2, 'Combustível e lubrificante', 'COMBUSTIVEL'),
      (3, 'Locação de máquinas, equipamentos e veículos', 'MVE'),
      (4, 'Agregados', null),
      (5, 'Betuminoso', null),
      (6, 'Cimento', null),
      (7, 'Aço', null),
      (8, 'Concreto', null),
      (9, 'Material complementar', null),
      (10, 'Material elétrico', null),
      (11, 'Material da rede GAP', null),
      (12, 'Material da rede de água', null),
      (13, 'Material da rede de esgoto', null),
      (14, 'Material de paisagismo', null),
      (15, 'Material de desgaste', null),
      (16, 'Material de topografia', null),
      (17, 'Transporte de agregados', null),
      (18, 'Transporte de material de jazida', null),
      (19, 'Serviços indiretos', null),
      (20, 'Serviços de terraplenagem', null),
      (21, 'Serviços de pavimentação', null),
      (22, 'Serviços de obras de arte correntes', null),
      (23, 'Serviços de rede elétrica', null),
      (24, 'Serviços de rede GAP', null),
      (25, 'Serviços de rede de água', null),
      (26, 'Serviços de rede de esgoto', null),
      (27, 'Serviços de paisagismo', null),
      (28, 'Serviços de drenagem', null),
      (29, 'Serviços de usinagem', null),
      (30, 'Serviços de fresagem', null),
      (31, 'Serviços de aplicação', null),
      (32, 'Serviços de manutenção', null),
      (33, 'Serviços de sinalização', null)
    ) as v(ordem, nome, grupo);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.fn_empresa_semear_classes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.recurso_classe_semear(new.id);
  return new;
end $$;

drop trigger if exists trg_empresa_semear_classes on public.empresas;
create trigger trg_empresa_semear_classes after insert on public.empresas
  for each row execute function public.fn_empresa_semear_classes();

do $$ begin perform public.recurso_classe_semear(id) from public.empresas; end $$;

-- ── 4. Quem cuida da lista: quem edita o orçamento na empresa ────────────────────────────────────────────────

create or replace function public.pode_editar_classes(_empresa_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    case public.auth_role()
      when 'god'        then true
      when 'adm'        then _empresa_id = public.auth_empresa_id()
      when 'engenheiro' then _empresa_id = public.auth_empresa_id() and public.nivel_modulo('orcamento') = 'editar'
      when 'apoio'      then _empresa_id = public.auth_empresa_id() and public.nivel_modulo('orcamento') = 'editar'
      else false
    end
  ), false)
$$;

-- ── 5. Salvar a lista ────────────────────────────────────────────────────────────────────────────────────────
-- _classes = [{id?, nome, ativo?}, …] na ordem da tela. Sem id: classe nova. Classe da empresa fora da lista: sai;
-- a que tem recurso fica desativada (no fim da lista) em vez de apagada. A classe padrão de um grupo não sai nem
-- desativa (só muda de nome).

create or replace function public.recurso_classe_salvar(_empresa_id uuid, _classes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c jsonb; i int := 0; v_id uuid; v_nome text; v_ativo boolean; r record;
  antes jsonb; mantidas uuid[] := '{}';
  n_criadas int := 0; n_alteradas int := 0; n_removidas int := 0; n_desativadas int := 0;
begin
  if _empresa_id is null or not public.pode_editar_classes(_empresa_id) then
    raise exception 'Sem permissão para cuidar das classes gerenciais desta empresa' using errcode = '42501';
  end if;
  if jsonb_typeof(_classes) is distinct from 'array' or jsonb_array_length(_classes) = 0 then
    raise exception 'A lista de classes não pode ficar vazia' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('recurso_classe:' || _empresa_id::text));

  select string_agg(n, ', ') into v_nome from (
    select min(trim(e->>'nome')) n from jsonb_array_elements(_classes) e
     group by public.norm_txt(trim(e->>'nome')) having count(*) > 1) d;
  if v_nome is not null then
    raise exception 'Classe repetida na lista: %', v_nome using errcode = '23505';
  end if;

  select coalesce(jsonb_object_agg(id::text, jsonb_build_object('nome', nome, 'ordem', ordem, 'ativo', ativo)), '{}')
    into antes from public.recurso_classe where empresa_id = _empresa_id;

  -- confere cada linha antes de mexer
  for c in select * from jsonb_array_elements(_classes) loop
    i := i + 1;
    v_nome := trim(c->>'nome');
    if v_nome is null or v_nome = '' or length(v_nome) > 80 then
      raise exception 'Nome da classe na linha %: de 1 a 80 letras', i using errcode = '22023';
    end if;
    v_id := nullif(c->>'id', '')::uuid;
    if v_id is not null then
      select * into r from public.recurso_classe where id = v_id and empresa_id = _empresa_id;
      if r.id is null then raise exception 'Classe não encontrada nesta empresa (linha %)', i; end if;
      if r.grupo_padrao is not null and not coalesce((c->>'ativo')::boolean, true) then
        raise exception 'A classe "%" é a dos recursos sem classe do grupo e não pode ser desativada', r.nome
          using errcode = '22023';
      end if;
      mantidas := mantidas || v_id;
    end if;
  end loop;

  -- fora da lista: apaga a sem uso; a com recurso fica desativada
  for r in select * from public.recurso_classe where empresa_id = _empresa_id and not (id = any(mantidas)) loop
    if r.grupo_padrao is not null then
      raise exception 'A classe "%" é a dos recursos sem classe do grupo e não sai da lista', r.nome
        using errcode = '22023';
    end if;
    if exists (select 1 from public.recurso where classe_id = r.id) then
      update public.recurso_classe set ativo = false, ordem = 1000 + ordem, updated_at = now() where id = r.id;
      n_desativadas := n_desativadas + 1;
    else
      delete from public.recurso_classe where id = r.id;
      n_removidas := n_removidas + 1;
    end if;
  end loop;

  -- nome igual ao de uma classe desativada que ficou fora da lista
  select string_agg(x.nome, ', ') into v_nome
    from public.recurso_classe x
    join jsonb_array_elements(_classes) e on public.norm_txt(trim(e->>'nome')) = public.norm_txt(x.nome)
   where x.empresa_id = _empresa_id and not (x.id = any(mantidas));
  if v_nome is not null then
    raise exception 'Já existe a classe desativada "%": reative-a em vez de criar outra', v_nome using errcode = '23505';
  end if;

  -- troca de nomes entre classes: nome provisório antes do definitivo (o índice único não espera o fim)
  update public.recurso_classe set nome = '~' || id::text where id = any(mantidas);

  i := 0;
  for c in select * from jsonb_array_elements(_classes) loop
    i := i + 1;
    v_nome := trim(c->>'nome');
    v_ativo := coalesce((c->>'ativo')::boolean, true);
    v_id := nullif(c->>'id', '')::uuid;
    if v_id is null then
      insert into public.recurso_classe (empresa_id, nome, ordem, ativo) values (_empresa_id, v_nome, i, v_ativo);
      n_criadas := n_criadas + 1;
    else
      update public.recurso_classe set nome = v_nome, ordem = i, ativo = v_ativo, updated_at = now() where id = v_id;
      if antes->v_id::text is distinct from jsonb_build_object('nome', v_nome, 'ordem', i, 'ativo', v_ativo) then
        n_alteradas := n_alteradas + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object('criadas', n_criadas, 'alteradas', n_alteradas, 'removidas', n_removidas,
                            'desativadas', n_desativadas);
end $$;

comment on function public.recurso_classe_salvar(uuid, jsonb) is
  'Grava a lista de classes gerenciais da empresa na ordem dada: [{id?, nome, ativo?}]. Fora da lista: apaga a sem uso, desativa a com recurso. A classe padrão de um grupo não sai.';

-- ── 6. Definir a classe de vários recursos ───────────────────────────────────────────────────────────────────

create or replace function public.recurso_definir_classe(_obra_id uuid, _recurso_ids uuid[], _classe_id uuid)
returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if _obra_id is null or not public.pode_editar_orcamento(_obra_id) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  if _classe_id is not null and not exists (
       select 1 from public.recurso_classe c
        where c.id = _classe_id and c.ativo and c.empresa_id = public.obra_empresa(_obra_id)) then
    raise exception 'Classe gerencial não encontrada ou desativada nesta empresa' using errcode = 'P0001';
  end if;
  update public.recurso set classe_id = _classe_id, updated_at = now()
   where obra_id = _obra_id and id = any(coalesce(_recurso_ids, '{}')) and classe_id is distinct from _classe_id;
  get diagnostics n = row_count;
  return n;
end $$;

comment on function public.recurso_definir_classe(uuid, uuid[], uuid) is
  'Põe a classe gerencial nos recursos da obra (null tira: volta à classe padrão do grupo). Passa mesmo com o orçamento travado.';

-- ── 7. Trava do orçamento: a classe não mexe em valor ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.fn_cadeia_trava()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  j jsonb; v_obra uuid; motivo text; v_tipo text; v_id uuid;
begin
  if public.excluindo_obra() then return coalesce(new, old); end if;
  -- só o código do órgão (item), o operador ou a classe gerencial (recurso) mudou: não mexe em valor, passa
  -- mesmo travado
  if tg_op = 'UPDATE' and tg_table_name in ('item_orcamentario', 'recurso')
     and (to_jsonb(new) - array['codigo_referencia', 'operador_recurso_id', 'operador_quantidade', 'classe_id', 'updated_at'])
         = (to_jsonb(old) - array['codigo_referencia', 'operador_recurso_id', 'operador_quantidade', 'classe_id', 'updated_at']) then
    return new;
  end if;
  -- só a ordem da composição mudou (composicoes_reordenar, 0125): não mexe em valor, passa mesmo travado
  if tg_op = 'UPDATE' and tg_table_name = 'servico' and (to_jsonb(new) - 'ordem') = (to_jsonb(old) - 'ordem') then
    return new;
  end if;
  if coalesce(current_setting('infrawork.recalc_em_curso', true), '') = '1'
     or coalesce(current_setting('infrawork.via_aditivo', true), '') = '1' then
    return coalesce(new, old);
  end if;
  j := to_jsonb(coalesce(new, old));
  if tg_table_name = 'recurso_preco' then
    v_obra := public.recurso_obra((j->>'recurso_id')::uuid);
  elsif tg_table_name = 'cpu_item' then
    select obra_id into v_obra from public.cpu where id = (j->>'cpu_id')::uuid;
  elsif tg_table_name = 'servico_cpu_link' then
    select obra_id into v_obra from public.servico where id = (j->>'servico_id')::uuid;
  else
    v_obra := (j->>'obra_id')::uuid;
  end if;
  if v_obra is null or not exists (select 1 from public.obras where id = v_obra) then
    return coalesce(new, old);
  end if;

  -- planilha de venda depois do 1º aditivo: só por aditivo/reajuste
  if tg_table_name = 'item_orcamentario' and j->>'tipo' in ('receita', 'etapa')
     and public.obra_tem_aditivo(v_obra) then
    raise exception 'Planilha com aditivo: a planilha de venda só muda por aditivo (a Planilha Inicial fica arquivada)'
      using errcode = 'P0001';
  end if;

  motivo := public.cadeia_trava_motivo(v_obra);
  if motivo is null then return coalesce(new, old); end if;

  -- exceções com a cadeia travada: escopo novo de aditivo
  if tg_table_name = 'item_orc_alocacao' then
    -- alocação de receita que nasceu de aditivo (saldo do aditivo)
    if exists (select 1 from public.item_orcamentario r
                where r.id = (j->>'receita_id')::uuid and r.aditivo_id is not null) then
      return coalesce(new, old);
    end if;
  elsif tg_table_name = 'item_orcamentario' and j->>'tipo' = 'servico_grupo' then
    v_id := (j->>'id')::uuid;
    -- serviço novo (ainda fora de qualquer plano) pode ser criado/ajustado
    if tg_op = 'INSERT'
       or not exists (select 1 from public.planejamento_tarefa t where t.item_orcamentario_id = v_id) then
      return coalesce(new, old);
    end if;
    -- serviço já planejado: só campos derivados das alocações (herdar ↔ somar)
    if tg_op = 'UPDATE'
       and new.descricao is not distinct from old.descricao
       and new.servico_id is not distinct from old.servico_id
       and new.indireto_id is not distinct from old.indireto_id
       and new.unidade_referencia is not distinct from old.unidade_referencia
       and (new.qtd_ref_modo = old.qtd_ref_modo or (new.qtd_ref_modo <> 'manual' and old.qtd_ref_modo <> 'manual'))
       and (new.qtd_ref_modo <> 'manual' or new.quantidade_referencia is not distinct from old.quantidade_referencia) then
      return new;
    end if;
  end if;

  raise exception 'Orçamento travado: %', motivo using errcode = 'P0001';
end $function$;

-- ── 8. Recursos com preço, agora com a classe ────────────────────────────────────────────────────────────────

create or replace view public.vw_recurso_com_preco with (security_invoker = true) as
 select id,
    obra_id,
    codigo,
    grupo,
    nome,
    unidade,
    ativo,
    fonte,
    observacao,
    created_at,
    updated_at,
    public.preco_vigente_recurso(id) as preco_vigente,
    operador_recurso_id,
    operador_quantidade,
    classe_id
   from public.recurso r;

-- ── 9. Importação de recursos com a coluna "Classe gerencial" ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.importar_recursos(_obra_id uuid, _linhas jsonb, _opcoes jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  t0 timestamptz := clock_timestamp();
  atualizar_existentes boolean := coalesce((_opcoes->>'atualizar_existentes')::boolean, true);
  atualizar_precos     boolean := coalesce((_opcoes->>'atualizar_precos')::boolean, true);
  tudo_ou_nada         boolean := coalesce((_opcoes->>'tudo_ou_nada')::boolean, false);
  l jsonb;
  v_row int;
  v_grupo text; v_codigo text; v_nome text; v_unidade text; v_obs text;
  v_preco numeric;
  v_id uuid;
  n_criados int := 0; n_atualizados int := 0; n_inalterados int := 0; n_precos int := 0;
  erros jsonb := '[]'::jsonb;
  v_op_cod text; v_op_qtd numeric; v_op_id uuid; operadores jsonb := '[]'::jsonb; op jsonb;
  v_memoria jsonb;
  v_empresa uuid := public.obra_empresa(_obra_id);
  v_classe text; v_classe_id uuid; n_classes int := 0; v_mudou int;
begin
  if not public.pode_editar_orcamento(_obra_id) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('import:' || _obra_id::text));

  for l in select * from jsonb_array_elements(coalesce(_linhas, '[]'::jsonb)) loop
    begin
      v_row     := coalesce((l->>'row')::int, 0);
      v_grupo   := upper(trim(l->>'grupo'));
      v_codigo  := nullif(trim(l->>'codigo'), '');
      v_nome    := trim(l->>'nome');
      v_unidade := nullif(trim(l->>'unidade'), '');
      v_obs     := nullif(trim(l->>'observacao'), '');
      v_preco   := nullif(l->>'preco', '')::numeric;
      v_op_cod  := nullif(trim(l->>'operador_codigo'), '');
      v_op_qtd  := nullif(l->>'operador_quantidade', '')::numeric;
      -- mão de obra pelo salário: o preço vem calculado pela planilha e a conta fica guardada com ele
      v_memoria := case when jsonb_typeof(l->'memoria') = 'object' then l->'memoria' end;
      v_classe  := nullif(trim(l->>'classe'), '');

      if v_grupo not in ('MO', 'MVE', 'COMBUSTIVEL', 'MATERIAL', 'ADM') then
        raise exception 'Grupo inválido: %', v_grupo;
      end if;
      if v_nome is null or v_nome = '' then raise exception 'Nome obrigatório'; end if;
      if v_unidade is null then raise exception 'Unidade obrigatória'; end if;
      if v_preco is not null and v_preco < 0 then raise exception 'Preço negativo'; end if;
      if v_memoria is not null then
        if v_grupo <> 'MO' then raise exception 'O preço pelo salário só vale para Mão de obra'; end if;
        if v_memoria->>'tipo' is distinct from 'salario' then raise exception 'Memória do preço inválida'; end if;
        if v_preco is null then raise exception 'Preço pelo salário sem o valor calculado'; end if;
        if coalesce((v_memoria->>'salario')::numeric, 0) <= 0
           or coalesce((v_memoria->>'horas_normais')::numeric, 0) <= 0 then
          raise exception 'Salário e horas normais devem ser maiores que zero';
        end if;
      end if;

      -- classe gerencial pelo nome (sem acento e maiúscula); a que falta entra na lista da empresa
      v_classe_id := null;
      if v_classe is not null then
        select id into v_classe_id from public.recurso_classe
         where empresa_id = v_empresa and public.norm_txt(nome) = public.norm_txt(v_classe)
         order by ativo desc limit 1;
        if v_classe_id is null then
          if length(v_classe) > 80 then raise exception 'Classe gerencial com mais de 80 letras'; end if;
          if not public.pode_editar_classes(v_empresa) then
            raise exception 'A classe gerencial "%" não está na lista da empresa', v_classe;
          end if;
          insert into public.recurso_classe (empresa_id, nome, ordem)
          values (v_empresa, v_classe,
                  coalesce((select max(ordem) from public.recurso_classe where empresa_id = v_empresa), 0) + 1)
          returning id into v_classe_id;
          n_classes := n_classes + 1;
        else
          update public.recurso_classe set ativo = true, updated_at = now() where id = v_classe_id and not ativo;
        end if;
      end if;

      v_id := null;
      if v_codigo is not null then
        select id into v_id from public.recurso where obra_id = _obra_id and codigo = v_codigo;
        -- criado pela importação de composições só com o código, guardado no nome
        if v_id is null then
          select id into v_id from public.recurso
           where obra_id = _obra_id and grupo = v_grupo and codigo is null and nome = v_codigo
           limit 1;
        end if;
      end if;
      if v_id is null then
        select id into v_id from public.recurso
         where obra_id = _obra_id and grupo = v_grupo and public.norm_txt(nome) = public.norm_txt(v_nome)
         limit 1;
      end if;

      if v_id is null then
        insert into public.recurso (obra_id, grupo, codigo, nome, unidade, ativo, fonte, observacao, classe_id)
        values (_obra_id, v_grupo, v_codigo, v_nome, v_unidade, true, 'importacao_modelo', v_obs, v_classe_id)
        returning id into v_id;
        n_criados := n_criados + 1;
        if v_preco is not null and public.imp_definir_preco_vigente(v_id, v_preco, 'importacao_modelo', v_memoria) then
          n_precos := n_precos + 1;
        end if;
      else
        -- só grava (e só conta como atualizado) o que de fato muda: a classe sozinha também conta
        v_mudou := 0;
        if atualizar_existentes then
          update public.recurso
             set grupo = v_grupo,
                 codigo = coalesce(v_codigo, codigo),
                 nome = v_nome,
                 unidade = v_unidade,
                 observacao = coalesce(v_obs, observacao),
                 classe_id = coalesce(v_classe_id, classe_id),
                 ativo = true,
                 updated_at = now()
           where id = v_id
             and (grupo, codigo, nome, unidade, observacao, classe_id, ativo)
                 is distinct from (v_grupo, coalesce(v_codigo, codigo), v_nome, v_unidade,
                                   coalesce(v_obs, observacao), coalesce(v_classe_id, classe_id), true);
          get diagnostics v_mudou = row_count;
        end if;
        if atualizar_precos and v_preco is not null
           and public.imp_definir_preco_vigente(v_id, v_preco, 'importacao_modelo', v_memoria) then
          n_precos := n_precos + 1;
          n_atualizados := n_atualizados + 1;
        elsif v_mudou > 0 then
          n_atualizados := n_atualizados + 1;
        else
          n_inalterados := n_inalterados + 1;
        end if;
      end if;
      -- o operador pode vir mais abaixo na mesma planilha: liga depois de gravar todas as linhas
      if v_op_cod is not null then
        operadores := operadores || jsonb_build_object('row', v_row, 'id', v_id, 'cod', v_op_cod, 'qtd', v_op_qtd);
      end if;
    exception when others then
      if tudo_ou_nada then raise; end if;
      erros := erros || jsonb_build_object('row', v_row, 'msg', sqlerrm);
    end;
  end loop;

  for op in select * from jsonb_array_elements(operadores) loop
    begin
      select id into v_op_id from public.recurso
       where obra_id = _obra_id and grupo = 'MO' and codigo = op->>'cod' limit 1;
      if v_op_id is null then
        raise exception 'Operador % não encontrado na mão de obra da obra', op->>'cod';
      end if;
      update public.recurso
         set operador_recurso_id = v_op_id,
             operador_quantidade = coalesce((op->>'qtd')::numeric, operador_quantidade),
             updated_at = now()
       where id = (op->>'id')::uuid;
    exception when others then
      if tudo_ou_nada then raise; end if;
      erros := erros || jsonb_build_object('row', (op->>'row')::int, 'msg', sqlerrm);
    end;
  end loop;

  return jsonb_build_object(
    'ok', jsonb_array_length(erros) = 0,
    'stats', jsonb_build_object(
      'criados', n_criados, 'atualizados', n_atualizados,
      'inalterados', n_inalterados, 'precos_criados', n_precos, 'classes_criadas', n_classes),
    'erros', erros,
    'duracao_ms', (extract(epoch from clock_timestamp() - t0) * 1000)::int
  );
end
$function$;

-- ── 10. Cópia de composição leva a classe ────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.composicao_copiar(_servico_id uuid, _obra_destino uuid, _codigo text DEFAULT NULL::text, _nome text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  s record; c record; v_codigo text; v_nome text; itens jsonb; res jsonb;
  partes text[]; prefixo text; v_parent uuid; p_id uuid; g record; i int; v_novo uuid;
begin
  select sv.id, sv.obra_id, sv.codigo, sv.nome, sv.unidade into s from public.servico sv where sv.id = _servico_id;
  if s.id is null then raise exception 'Composição não encontrada'; end if;
  if not public.chamada_autorizada(s.obra_id, 'ver') then
    raise exception 'Sem acesso à obra da composição' using errcode = '42501';
  end if;
  if _obra_destino is null or not public.pode_editar_orcamento(_obra_destino) then
    raise exception 'Sem permissão para editar o orçamento da obra de destino' using errcode = '42501';
  end if;
  if s.unidade is null then
    raise exception 'Escolha uma composição: % é um grupo', s.codigo;
  end if;
  select * into c from public.cpu where servico_id = s.id and is_vigente order by versao desc limit 1;
  if c.id is null then
    raise exception 'A composição % não tem versão vigente para copiar', s.codigo;
  end if;

  v_codigo := coalesce(nullif(trim(_codigo), ''), s.codigo);
  v_nome := coalesce(nullif(trim(_nome), ''), nullif(trim(c.nome), ''), s.nome);
  if exists (select 1 from public.servico where obra_id = _obra_destino and codigo = v_codigo) then
    raise exception 'Já existe o código % %', v_codigo,
      case when _obra_destino = s.obra_id then 'nesta obra' else 'na obra de destino' end
      using errcode = '23505';
  end if;
  perform pg_advisory_xact_lock(hashtext('import:' || _obra_destino::text));

  -- grupos do código que faltam no destino: com o nome do grupo da origem (a importação daria "Grupo 01")
  if v_codigo ~ '^[0-9]{1,3}(\.[0-9]{1,3})*$' then
    partes := string_to_array(v_codigo, '.');
    v_parent := null;
    for i in 1 .. array_length(partes, 1) - 1 loop
      prefixo := array_to_string(partes[1:i], '.');
      select id into p_id from public.servico where obra_id = _obra_destino and codigo = prefixo;
      if p_id is null then
        select nome into g from public.servico where obra_id = s.obra_id and codigo = prefixo and unidade is null;
        insert into public.servico (obra_id, codigo, nome, parent_id, unidade, ativo)
        values (_obra_destino, prefixo, coalesce(g.nome, 'Grupo ' || prefixo), v_parent, null, true)
        returning id into p_id;
      end if;
      v_parent := p_id;
    end loop;
  end if;

  select jsonb_agg(jsonb_build_object(
           'row', ci.ordem + 1,
           'grupo', ci.grupo,
           'recurso_id', case when _obra_destino = s.obra_id then ci.recurso_id end,
           'recurso_ref', coalesce(r.codigo, r.nome),
           'recurso_nome', r.nome,
           'recurso_unidade', r.unidade,
           'recurso_sem_codigo', r.codigo is null,
           'preco', public.preco_vigente_recurso(r.id),
           'quantidade', ci.quantidade,
           'horas_dia', ci.horas_dia,
           'consumo_combustivel_lh', ci.consumo_combustivel_lh,
           'indice_produtividade', ci.indice_produtividade,
           'consumo_material_por_unid', ci.consumo_material_por_unid)
         order by ci.ordem, ci.id)
    into itens
    from public.cpu_item ci
    join public.recurso r on r.id = ci.recurso_id
   where ci.cpu_id = c.id;

  res := public.importar_composicoes(
    _obra_destino,
    jsonb_build_array(jsonb_build_object(
      'row', 1, 'codigo', v_codigo, 'nome', v_nome, 'unidade', s.unidade,
      'producao_qtde', c.producao_diaria_qtde, 'observacao', c.notas, 'itens', coalesce(itens, '[]'::jsonb))),
    jsonb_build_object('modo_existente', 'erro', 'tudo_ou_nada', true, 'criar_recursos_faltantes', true));

  v_novo := (res->'resultados'->0->>'servico_id')::uuid;
  if v_novo is null then
    raise exception 'A cópia não foi gravada: %', coalesce(res->'erros'->0->>'msg', 'erro desconhecido');
  end if;

  if _obra_destino <> s.obra_id then
    update public.recurso d set come_na_obra = false
      from public.cpu_item ci
      join public.recurso r on r.id = ci.recurso_id
     where ci.cpu_id = c.id and not r.come_na_obra
       and d.obra_id = _obra_destino and d.created_at = now() and d.grupo is not distinct from r.grupo
       and (d.codigo = r.codigo or (r.codigo is null and d.codigo is null and public.norm_txt(d.nome) = public.norm_txt(r.nome)));
  end if;

  -- classe gerencial dos recursos criados agora: a do recurso de origem, pelo nome, na empresa de destino
  update public.recurso d set classe_id = dc.id
    from public.cpu_item ci
    join public.recurso r on r.id = ci.recurso_id
    join public.recurso_classe rc on rc.id = r.classe_id
    join public.recurso_classe dc on dc.empresa_id = public.obra_empresa(_obra_destino)
                                 and public.norm_txt(dc.nome) = public.norm_txt(rc.nome)
   where ci.cpu_id = c.id and _obra_destino <> s.obra_id
     and d.obra_id = _obra_destino and d.created_at = now() and d.classe_id is null
     and d.grupo is not distinct from r.grupo
     and (d.codigo = r.codigo or (r.codigo is null and d.codigo is null and public.norm_txt(d.nome) = public.norm_txt(r.nome)));

  return jsonb_build_object(
    'servico_id', v_novo,
    'cpu_id', (res->'resultados'->0->>'cpu_id')::uuid,
    'codigo', v_codigo,
    'obra_id', _obra_destino,
    'recursos_criados', coalesce((res->'stats'->>'recursos_criados')::int, 0),
    'avisos', coalesce(res->'avisos', '[]'::jsonb));
end $function$;

-- ── Permissões ───────────────────────────────────────────────────────────────────────────────────────────────

revoke all on function public.fn_recurso_classe_valida() from public, anon, authenticated;
revoke all on function public.fn_empresa_semear_classes() from public, anon, authenticated;
revoke all on function public.recurso_classe_semear(uuid) from public, anon, authenticated;
revoke all on function public.pode_editar_classes(uuid) from public, anon, authenticated;
revoke all on function public.recurso_classe_salvar(uuid, jsonb) from public, anon;
grant execute on function public.recurso_classe_salvar(uuid, jsonb) to authenticated, service_role;
revoke all on function public.recurso_definir_classe(uuid, uuid[], uuid) from public, anon;
grant execute on function public.recurso_definir_classe(uuid, uuid[], uuid) to authenticated, service_role;
