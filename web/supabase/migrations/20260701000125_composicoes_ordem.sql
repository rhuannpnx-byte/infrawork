-- Ordem das composições escolhida à mão (pedido depois da fase 3 do InfraWork comercial).
--
-- A lista de Composições segue, por padrão, a ordem única dos serviços (0118): cada composição na posição do primeiro
-- serviço que a usa e as demais no fim, pelo código. Agora dá para mudar à mão, como no painel Serviços:
-- * `composicoes_reordenar` grava a ordem escolhida em `servico.ordem` e liga `obras.composicoes_ordem_manual`;
--   daí em diante a lista segue essa ordem e a composição nova entra no fim;
-- * `composicoes_ordem_servicos` desliga a ordem manual e a lista volta a seguir a ordem dos serviços.
-- Reordenar não muda valor: vale também com o orçamento travado pela linha de base (exceção no fn_cadeia_trava).

-- 1. Onde fica a ordem
alter table public.servico add column if not exists ordem integer not null default 0;
comment on column public.servico.ordem is
  'Posição da composição na lista de Composições quando obras.composicoes_ordem_manual = true (0 = ainda sem posição: vai ao fim, pelo código).';

alter table public.obras add column if not exists composicoes_ordem_manual boolean not null default false;
comment on column public.obras.composicoes_ordem_manual is
  'true = a ordem das composições foi definida à mão (composicoes_reordenar); false = segue a ordem dos serviços.';

-- 2. Mudar só a ordem da composição passa mesmo com o orçamento travado
create or replace function public.fn_cadeia_trava()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  j jsonb; v_obra uuid; motivo text; v_tipo text; v_id uuid;
begin
  if public.excluindo_obra() then return coalesce(new, old); end if;
  -- só o código do órgão (item) ou o operador (recurso) mudou: não mexe em valor, passa mesmo travado
  if tg_op = 'UPDATE' and tg_table_name in ('item_orcamentario', 'recurso')
     and (to_jsonb(new) - array['codigo_referencia', 'operador_recurso_id', 'operador_quantidade', 'updated_at'])
         = (to_jsonb(old) - array['codigo_referencia', 'operador_recurso_id', 'operador_quantidade', 'updated_at']) then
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

-- 3. Reordenar à mão e voltar à ordem dos serviços (quem edita o orçamento)
create or replace function public.composicoes_reordenar(_obra uuid, _ids uuid[]) returns integer
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare n int;
begin
  if not public.pode_editar_orcamento(_obra) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  if coalesce(array_length(_ids, 1), 0) = 0 then raise exception 'Informe as composições na ordem desejada'; end if;
  if exists (select 1 from unnest(_ids) x
              where not exists (select 1 from public.servico s where s.id = x and s.obra_id = _obra)) then
    raise exception 'Há item que não é composição desta obra';
  end if;
  update public.obras set composicoes_ordem_manual = true where id = _obra and not composicoes_ordem_manual;
  -- as informadas primeiro, na ordem dada; as demais depois, na ordem em que estavam
  with esc as (select u.x, min(u.k) as k from unnest(_ids) with ordinality u(x, k) group by u.x),
  nova as (
    select s.id, (row_number() over (order by e.k nulls last, (s.ordem <= 0), s.ordem,
                                              public.codigo_natural(s.codigo) collate "C", s.id) * 10)::int as o
      from public.servico s left join esc e on e.x = s.id
     where s.obra_id = _obra)
  update public.servico s set ordem = n2.o
    from nova n2 where s.id = n2.id and s.ordem is distinct from n2.o;
  get diagnostics n = row_count;
  return n;
end $$;
comment on function public.composicoes_reordenar(uuid, uuid[]) is
  'Grava a ordem das composições escolhida à mão (as informadas primeiro, as demais depois) e liga a ordem manual das composições da obra.';

create or replace function public.composicoes_ordem_servicos(_obra uuid) returns boolean
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  if not public.pode_editar_orcamento(_obra) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  update public.obras set composicoes_ordem_manual = false where id = _obra and composicoes_ordem_manual;
  return found;
end $$;
comment on function public.composicoes_ordem_servicos(uuid) is
  'Desliga a ordem manual das composições: a lista volta a seguir a ordem dos serviços.';

revoke execute on function public.composicoes_reordenar(uuid, uuid[]) from public, anon;
revoke execute on function public.composicoes_ordem_servicos(uuid) from public, anon;
grant execute on function public.composicoes_reordenar(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.composicoes_ordem_servicos(uuid) to authenticated, service_role;
