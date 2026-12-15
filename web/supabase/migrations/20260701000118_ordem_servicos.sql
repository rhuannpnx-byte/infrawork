-- Ordem única dos serviços (demanda 2 do InfraWork comercial).
--
-- A ordem dos serviços da obra é `item_orcamentario.ordem` dos itens `servico_grupo` (até aqui sempre 0). Todas as
-- telas, o MCP e o app de campo passam a listar os serviços nessa ordem.
--
-- * Padrão: a EAP. O serviço fica na posição da primeira receita alocada a ele, percorrendo a planilha de venda de
--   cima para baixo (irmãos pela ordem do Subir/Descer e, empatados, pelo código em ordem natural). Serviço sem
--   receita vai ao fim, pelo código. Roda no fim de todo recálculo do orçamento e quando a EAP é reordenada.
-- * Ordem manual: `servicos_reordenar` grava a ordem escolhida e liga `obras.servicos_ordem_manual`; a partir daí a
--   EAP não reordena mais e serviço novo entra no fim. `servicos_ordem_eap` volta ao padrão.
-- * Cronograma: tarefas criadas pelas quantidades nascem na ordem dos serviços; `planejamento_ordenar_por_servico`
--   realinha as tarefas de serviço entre as irmãs (as demais ficam onde estão).
-- Reordenar não muda valor: vale também com a planilha travada.

-- ── 1. Marca de ordem manual ──────────────────────────────────────────────────────────────────────────────────
alter table public.obras add column if not exists servicos_ordem_manual boolean not null default false;
comment on column public.obras.servicos_ordem_manual is
  'true = a ordem dos serviços foi definida à mão (servicos_reordenar); false = segue a EAP da planilha de venda.';

-- ── 2. Chave de ordem natural do código (1.2 antes de 1.10), a mesma regra do comparador do web ────────────────
create or replace function public.codigo_natural(_c text) returns text
    language sql immutable parallel safe
    set search_path to 'public'
    as $$
  select coalesce(string_agg(case when m[1] ~ '^[0-9]+$' then lpad(m[1], 12, '0') else lower(m[1]) end, ''
                             order by n), '')
    from regexp_matches(coalesce(_c, ''), '([0-9]+|[^0-9]+)', 'g') with ordinality as r(m, n)
$$;

-- ── 3. Recalcula a ordem dos serviços de uma obra (interna) ───────────────────────────────────────────────────
create or replace function public.servicos_ordem_recalcular(_obra uuid) returns integer
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare v_manual boolean; n int := 0;
begin
  select servicos_ordem_manual into v_manual from public.obras where id = _obra;
  if v_manual is null then return 0; end if;

  if v_manual then
    -- manual: mantém a ordem gravada; serviço novo (ordem 0) vai ao fim, pelo código
    with nova as (
      select i.id, (row_number() over (order by (i.ordem <= 0), i.ordem, public.codigo_natural(i.codigo) collate "C", i.id) * 10)::int as o
        from public.item_orcamentario i
       where i.obra_id = _obra and i.tipo = 'servico_grupo')
    update public.item_orcamentario i set ordem = n2.o
      from nova n2 where i.id = n2.id and i.ordem is distinct from n2.o;
  else
    with recursive
    venda as (
      select v.id, v.parent_id,
             lpad(greatest(v.ordem, 0)::text, 10, '0') || public.codigo_natural(v.codigo) as chave
        from public.item_orcamentario v
       where v.obra_id = _obra and v.tipo <> 'servico_grupo'),
    arvore as (
      select v.id, array[v.chave collate "C"] as caminho
        from venda v
       where v.parent_id is null or not exists (select 1 from venda p where p.id = v.parent_id)
      union all
      select v.id, a.caminho || (v.chave collate "C")
        from venda v join arvore a on v.parent_id = a.id),
    pos as (select a.id, row_number() over (order by a.caminho) as p from arvore a),
    serv as (
      select s.id, s.codigo,
             (select min(po.p) from public.item_orc_alocacao al join pos po on po.id = al.receita_id
               where al.grupo_id = s.id) as p
        from public.item_orcamentario s
       where s.obra_id = _obra and s.tipo = 'servico_grupo'),
    nova as (
      select sv.id, (row_number() over (order by sv.p nulls last, public.codigo_natural(sv.codigo) collate "C", sv.id) * 10)::int as o
        from serv sv)
    update public.item_orcamentario i set ordem = n2.o
      from nova n2 where i.id = n2.id and i.ordem is distinct from n2.o;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.servicos_ordem_recalcular(uuid) from public, anon, authenticated;
comment on function public.servicos_ordem_recalcular(uuid) is
  'Interna: renumera a ordem dos serviços da obra (EAP ou manual). Chamada pelo recálculo do orçamento e pela fila servicos_ordem_pendente.';

-- ── 4. Subir/Descer na EAP reordena os serviços no fim da transação ───────────────────────────────────────────
create table if not exists public.servicos_ordem_pendente (
  obra_id uuid primary key references public.obras(id) on delete cascade,
  marcado_em timestamptz not null default now()
);
alter table public.servicos_ordem_pendente enable row level security;
revoke all on table public.servicos_ordem_pendente from anon, authenticated;
comment on table public.servicos_ordem_pendente is
  'Fila interna: obras cuja EAP mudou de ordem na transação; a ordem dos serviços é refeita no commit.';

create or replace function public.fn_servicos_ordem_marcar() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  if public.excluindo_obra() then return null; end if;
  insert into public.servicos_ordem_pendente (obra_id) values (new.obra_id) on conflict (obra_id) do nothing;
  return null;
end $$;
revoke execute on function public.fn_servicos_ordem_marcar() from public, anon, authenticated;

drop trigger if exists trg_servicos_ordem_marcar on public.item_orcamentario;
create trigger trg_servicos_ordem_marcar after update of ordem on public.item_orcamentario
  for each row when (new.tipo <> 'servico_grupo' and new.ordem is distinct from old.ordem)
  execute function public.fn_servicos_ordem_marcar();

create or replace function public.fn_servicos_ordem_executar() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  if not exists (select 1 from public.servicos_ordem_pendente where obra_id = new.obra_id) then return null; end if;
  delete from public.servicos_ordem_pendente where obra_id = new.obra_id;
  if exists (select 1 from public.obras where id = new.obra_id and not servicos_ordem_manual) then
    perform public.servicos_ordem_recalcular(new.obra_id);
  end if;
  return null;
end $$;
revoke execute on function public.fn_servicos_ordem_executar() from public, anon, authenticated;

drop trigger if exists trg_servicos_ordem_executar on public.servicos_ordem_pendente;
create constraint trigger trg_servicos_ordem_executar after insert on public.servicos_ordem_pendente
  deferrable initially deferred for each row execute function public.fn_servicos_ordem_executar();

-- ── 5. Recálculo do orçamento termina refazendo a ordem dos serviços ──────────────────────────────────────────
create or replace function public.fn_orc_recalculo_executar() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  if not exists (select 1 from public.orcamento_recalculo_pendente where obra_id = new.obra_id) then
    return null;
  end if;
  delete from public.orcamento_recalculo_pendente where obra_id = new.obra_id;
  if exists (select 1 from public.obras where id = new.obra_id) then
    perform set_config('infrawork.recalc_em_curso', '1', true);
    perform public.recalcular_orcamento(new.obra_id);
    perform public.servicos_ordem_recalcular(new.obra_id);
    perform set_config('infrawork.recalc_em_curso', '', true);
    perform public.trecho_sync_tarefas(new.obra_id);
    update public.planejamento set recalculo_pendente = true
     where obra_id = new.obra_id and not is_baseline and not recalculo_pendente;
  end if;
  return null;
end $$;

-- ── 6. Reordenar à mão e voltar à EAP (quem edita o orçamento) ───────────────────────────────────────────────
create or replace function public.servicos_reordenar(_obra uuid, _ids uuid[]) returns integer
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare n int;
begin
  if not public.pode_editar_orcamento(_obra) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  if coalesce(array_length(_ids, 1), 0) = 0 then raise exception 'Informe os serviços na ordem desejada'; end if;
  if exists (select 1 from unnest(_ids) x
              where not exists (select 1 from public.item_orcamentario i
                                 where i.id = x and i.obra_id = _obra and i.tipo = 'servico_grupo')) then
    raise exception 'Há item que não é serviço desta obra';
  end if;
  update public.obras set servicos_ordem_manual = true where id = _obra and not servicos_ordem_manual;
  -- os informados primeiro, na ordem dada; os demais depois, na ordem em que estavam
  with esc as (select u.x, min(u.k) as k from unnest(_ids) with ordinality u(x, k) group by u.x),
  nova as (
    select i.id, (row_number() over (order by e.k nulls last, (i.ordem <= 0), i.ordem,
                                              public.codigo_natural(i.codigo) collate "C", i.id) * 10)::int as o
      from public.item_orcamentario i left join esc e on e.x = i.id
     where i.obra_id = _obra and i.tipo = 'servico_grupo')
  update public.item_orcamentario i set ordem = n2.o
    from nova n2 where i.id = n2.id and i.ordem is distinct from n2.o;
  get diagnostics n = row_count;
  return n;
end $$;
comment on function public.servicos_reordenar(uuid, uuid[]) is
  'Grava a ordem dos serviços escolhida à mão (os informados primeiro, os demais depois) e liga a ordem manual da obra.';

create or replace function public.servicos_ordem_eap(_obra uuid) returns integer
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  if not public.pode_editar_orcamento(_obra) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  update public.obras set servicos_ordem_manual = false where id = _obra and servicos_ordem_manual;
  return public.servicos_ordem_recalcular(_obra);
end $$;
comment on function public.servicos_ordem_eap(uuid) is
  'Desliga a ordem manual dos serviços e volta a ordená-los pela EAP da planilha de venda.';

-- ── 7. Cronograma: realinhar as tarefas de serviço pela ordem dos serviços ────────────────────────────────────
create or replace function public.planejamento_ordenar_por_servico(_planejamento_id uuid, _resumo uuid default null)
    returns integer
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare n int;
begin
  perform public.fn_plano_assert_editavel(_planejamento_id);
  if _resumo is not null and not exists (
       select 1 from public.planejamento_tarefa
        where id = _resumo and planejamento_id = _planejamento_id and tipo_no = 'grupo') then
    raise exception 'Tarefa-resumo não encontrada neste plano';
  end if;
  -- em cada grupo de irmãs, as tarefas de serviço trocam de lugar entre si; resumos, marcos e o resto ficam
  with recursive pais as (
    select _resumo as id where _resumo is not null
    union all
    select t.id from public.planejamento_tarefa t join pais p on t.parent_id = p.id where t.tipo_no = 'grupo'
  ),
  irmas as (
    select t.id, t.parent_id, t.ordem, i.ordem as ordem_servico, i.codigo
      from public.planejamento_tarefa t
      join public.item_orcamentario i on i.id = t.item_orcamentario_id and i.tipo = 'servico_grupo'
     where t.planejamento_id = _planejamento_id
       and (_resumo is null or t.parent_id in (select id from pais))
  ),
  vagas as (
    select parent_id, ordem, row_number() over (partition by parent_id order by ordem, id) as k from irmas
  ),
  nova as (
    select id, parent_id,
           row_number() over (partition by parent_id
                              order by ordem_servico, public.codigo_natural(codigo) collate "C", ordem, id) as k
      from irmas
  )
  update public.planejamento_tarefa t set ordem = v.ordem
    from nova n2 join vagas v on v.parent_id is not distinct from n2.parent_id and v.k = n2.k
   where t.id = n2.id and t.ordem <> v.ordem;
  get diagnostics n = row_count;
  return n;
end $$;
comment on function public.planejamento_ordenar_por_servico(uuid, uuid) is
  'Realinha as tarefas de serviço do plano (ou de uma tarefa-resumo) pela ordem dos serviços; as demais ficam no lugar.';

-- ── 8. Criar tarefas pelas quantidades: na ordem dos serviços ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.planejamento_tarefas_criar_das_quantidades(_planejamento_id uuid, _parent_id uuid, _trechos uuid[], _itens uuid[], _opcoes jsonb DEFAULT '{}'::jsonb) RETURNS uuid[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_obra uuid; v_modo text; v_jan numeric; v_sent text; v_nivel smallint := 1; v_ordem int; tr record; it record; seg record;
  seqs numeric[][]; cur_ini numeric; cur_fim numeric; ids uuid[] := '{}'; v_id uuid; n_par int; k int; w0 numeric; w1 numeric;
  faixas numeric[][]; f numeric[]; v_nome text; v_prefixo text; locais jsonb;
begin
  v_obra := public.fn_plano_assert_editavel(_planejamento_id);
  v_modo := coalesce(_opcoes->>'modo', 'sequencia');
  v_jan := nullif(_opcoes->>'janela_m', '')::numeric;
  v_sent := coalesce(_opcoes->>'sentido', 'crescente');
  if v_modo = 'janela' and (v_jan is null or v_jan <= 0) then raise exception 'Informe o tamanho da janela'; end if;
  if _parent_id is not null then
    select nivel + 1 into v_nivel from public.planejamento_tarefa where id = _parent_id and planejamento_id = _planejamento_id and tipo_no = 'grupo';
    if v_nivel is null then raise exception 'Tarefa-resumo de destino não encontrada'; end if;
  end if;
  select coalesce(max(ordem), -1) + 1 into v_ordem from public.planejamento_tarefa
   where planejamento_id = _planejamento_id and parent_id is not distinct from _parent_id;

  for tr in select t.* from public.obra_trecho t where t.id = any(_trechos) and t.obra_id = v_obra order by t.ordem, t.nome loop
    for it in select i.id, i.descricao from public.item_orcamentario i
               where i.id = any(_itens) and i.obra_id = v_obra and i.tipo = 'servico_grupo' and i.servico_id is not null and i.indireto_id is null
               order by i.ordem, public.codigo_natural(i.codigo) collate "C" loop
      -- partes dos segmentos com quantidade do serviço ainda não cobertas por local "do template" no plano
      faixas := '{}';
      for seg in
        with segs as (
          select s.posicao_inicio_m as ini, s.posicao_fim_m as fim
            from public.trecho_quantidade_segmento s
            join public.trecho_quantidade_celula ce on ce.segmento_id = s.id
            join public.trecho_quantidade_coluna c on c.id = ce.coluna_id
           where c.versao_id = public.trecho_versao_atual(tr.id) and c.item_orcamentario_id = it.id and ce.valor > 0),
        cob as (
          select l.inicio_m, l.fim_m
            from public.planejamento_tarefa_local l join public.planejamento_tarefa t on t.id = l.tarefa_id
           where t.planejamento_id = _planejamento_id and t.item_orcamentario_id = it.id and l.trecho_id = tr.id
             and l.qtd_origem = 'trecho'),
        -- área: o segmento 0–1 inteiro está livre ou coberto
        area_livre as (
          select s.ini, s.fim from segs s where tr.tipo = 'area' and not exists (select 1 from cob)),
        -- eixo: cortes do segmento nas bordas dos locais que o cobrem; fica o que não está coberto
        cortes as (
          select s.ini, s.fim, x.p
            from segs s
            cross join lateral (
              select s.ini as p union select s.fim
              union select c.inicio_m from cob c where c.inicio_m > s.ini and c.inicio_m < s.fim
              union select c.fim_m from cob c where c.fim_m > s.ini and c.fim_m < s.fim) x
           where tr.tipo = 'eixo'),
        pedacos as (
          select c.ini as seg_ini, c.p as ini, lead(c.p) over (partition by c.ini, c.fim order by c.p) as fim from cortes c)
        select ini, fim from area_livre
        union all
        select p.ini, p.fim from pedacos p
         where p.fim is not null and p.fim - p.ini > 0.005
           and not exists (select 1 from cob c where c.inicio_m <= p.ini + 0.005 and c.fim_m >= p.fim - 0.005)
        order by 1
      loop
        if tr.tipo = 'area' then
          faixas := faixas || array[array[0::numeric, 1::numeric]];
          exit;
        end if;
        if cur_ini is null then
          cur_ini := seg.ini; cur_fim := seg.fim;
        elsif seg.ini <= cur_fim + 0.005 then
          cur_fim := greatest(cur_fim, seg.fim);
        else
          faixas := faixas || array[array[cur_ini, cur_fim]];
          cur_ini := seg.ini; cur_fim := seg.fim;
        end if;
      end loop;
      if cur_ini is not null then faixas := faixas || array[array[cur_ini, cur_fim]]; cur_ini := null; cur_fim := null; end if;
      if array_length(faixas, 1) is null then continue; end if;

      -- janelas alinhadas a múltiplos de N ("combine quantities within N stations")
      if v_modo = 'janela' and tr.tipo = 'eixo' then
        seqs := '{}';
        for k in 1 .. array_length(faixas, 1) loop
          w0 := floor(faixas[k][1] / v_jan) * v_jan;
          while w0 < faixas[k][2] - 0.005 loop
            w1 := w0 + v_jan;
            seqs := seqs || array[array[greatest(w0, faixas[k][1]), least(w1, faixas[k][2])]];
            w0 := w1;
          end loop;
        end loop;
        faixas := seqs;
      end if;

      v_prefixo := it.descricao || ' ' || tr.nome;
      if v_modo = 'local' or tr.tipo = 'area' then
        -- uma tarefa com um local por sequência
        locais := '[]'::jsonb;
        for k in 1 .. array_length(faixas, 1) loop
          locais := locais || jsonb_build_object('trecho_id', tr.id,
            'inicio_m', case when tr.tipo = 'area' then null else faixas[k][1] end,
            'fim_m', case when tr.tipo = 'area' then null else faixas[k][2] end, 'qtd_origem', 'trecho');
        end loop;
        v_id := public.planejamento_tarefa_criar(_planejamento_id,
          jsonb_build_object('item_orcamentario_id', it.id, 'parent_id', _parent_id, 'ordem', v_ordem, 'sentido', v_sent,
                             'nome_custom', case when exists (select 1 from public.planejamento_tarefa t where t.planejamento_id = _planejamento_id and t.item_orcamentario_id = it.id)
                                                 then v_prefixo end),
          locais);
        ids := ids || v_id; v_ordem := v_ordem + 1;
      else
        n_par := array_length(faixas, 1);
        for k in 1 .. n_par loop
          v_nome := case when n_par > 1 then v_prefixo || ' ' || k
                         when exists (select 1 from public.planejamento_tarefa t where t.planejamento_id = _planejamento_id and t.item_orcamentario_id = it.id)
                         then v_prefixo end;
          v_id := public.planejamento_tarefa_criar(_planejamento_id,
            jsonb_build_object('item_orcamentario_id', it.id, 'parent_id', _parent_id, 'ordem', v_ordem, 'sentido', v_sent, 'nome_custom', v_nome),
            jsonb_build_array(jsonb_build_object('trecho_id', tr.id, 'inicio_m', faixas[k][1], 'fim_m', faixas[k][2], 'qtd_origem', 'trecho')));
          ids := ids || v_id; v_ordem := v_ordem + 1;
        end loop;
      end if;
    end loop;
  end loop;
  return ids;
end $$;

-- ── 9. Painel do app de campo: serviços na ordem única (com a ordem no JSON) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.campo_painel_base(_obra_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ref uuid;
  v_ref_nome text;
  v_ref_vigente boolean;
  v_trava date;
  v_reajuste boolean;
  v jsonb;
begin
  perform public.campo_assert_painel(_obra_id);
  v_ref := public.planejamento_referencia(_obra_id);
  select nome, vigente, travada_em::date into v_ref_nome, v_ref_vigente, v_trava
    from public.planejamento where id = v_ref;
  v_reajuste := exists (select 1 from public.orcamento_reajuste where obra_id = _obra_id and status = 'aplicado');

  with
  pxr as (select * from public.vw_acompanhamento_previsto_x_realizado where obra_id = _obra_id),
  io as (
    select i.id, i.codigo, i.ordem, i.descricao, i.unidade_referencia, i.quantidade_referencia as q, i.venda_total_calc,
           coalesce(i.venda_unitaria, i.venda_total_calc / nullif(i.quantidade_referencia, 0), 0) as venda_u
      from public.item_orcamentario i
     where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
  ),
  -- venda da premissa da linha de base por serviço (mapaPrecosDiretas do web)
  precos as (
    select distinct on (t.item_orcamentario_id) t.item_orcamentario_id as item_id,
           coalesce(t.venda_unitaria_item, 0) as venda_lb
      from public.vw_planejamento_tarefa_completa t
     where t.planejamento_id = v_ref and not coalesce(t.is_indireto, false) and t.item_orcamentario_id is not null
     order by t.item_orcamentario_id, t.id
  ),
  valor_atual as (select io.id, public.fn_valor_servico_em(io.id, '9999-12-31') as valor from io),
  cs as (
    select c.item_orcamentario_id as item_id, c.data, coalesce(c.planejado_dia, 0) as plan,
           coalesce(c.realizado_dia, 0) as real
      from public.vw_acompanhamento_curva_s c
     where c.obra_id = _obra_id
  ),
  -- produção do dia limitada a 100% do serviço (producaoLimitada do web)
  lim as (
    select c.item_id, c.data, c.real,
           case when coalesce(io.q, 0) > 0
                then greatest(0, least(c.real, io.q - coalesce(sum(c.real) over w, 0)))
                else c.real end as cabe
      from cs c left join io on io.id = c.item_id
     where c.real > 0
    window w as (partition by c.item_id order by c.data rows between unbounded preceding and 1 preceding)
  ),
  exec as (
    select l.item_id,
           sum(l.cabe * (case when v_reajuste then public.fn_valor_servico_em(l.item_id, l.data) else va.valor end) / io.q)
             as total,
           sum(l.cabe * (case when v_reajuste then public.fn_valor_servico_em(l.item_id, l.data) else va.valor end) / io.q)
             filter (where date_trunc('month', l.data) = date_trunc('month', hoje)) as mes
      from lim l
      join io on io.id = l.item_id and io.q > 0
      join precos p on p.item_id = l.item_id
      join valor_atual va on va.id = l.item_id
     where l.data <= hoje
     group by l.item_id
  ),
  excedente as (select item_id, sum(real - cabe) as qtd from lim group by item_id having sum(real - cabe) > 0),
  plan as (
    select c.item_id,
           sum(c.plan * p.venda_lb *
               case when v_trava is null or not v_reajuste then 1
                    else coalesce(public.fn_valor_servico_em(c.item_id, c.data)
                                  / nullif(public.fn_valor_servico_em(c.item_id, v_trava), 0), 1) end) as total
      from cs c join precos p on p.item_id = c.item_id
     where c.data <= hoje and c.plan > 0
     group by c.item_id
  ),
  prod as (
    select p.*, p.quantidade * p.fator_conversao as qtd
      from public.acompanhamento_producao p
     where p.obra_id = _obra_id and p.data >= hoje - 30 and p.data <= hoje
  ),
  dias14 as (select generate_series(hoje - 13, hoje, interval '1 day')::date as d),
  servicos as (
    select jsonb_agg(jsonb_build_object(
             'id', x.item_orcamentario_id,
             'codigo', x.codigo,
             'ordem', (select o.ordem from io o where o.id = x.item_orcamentario_id),
             'descricao', x.descricao,
             'unidade', x.unidade,
             'qtd_plan', x.qtd_plan,
             'qtd_real', x.qtd_real,
             'pct_avanco', x.pct_avanco,
             'pct_esperado', x.pct_esperado_hoje,
             'status', x.status,
             'desvio_dias', x.desvio_dias_estimado,
             'inicio', x.data_inicio_plan,
             'fim', x.data_fim_plan,
             'ritmo_plan', x.producao_diaria_plan,
             'media_7d', (select round(sum(qtd) / nullif(count(distinct data), 0), 4)
                            from prod where item_orcamentario_id = x.item_orcamentario_id and data > hoje - 7),
             'dias14', (select jsonb_agg(coalesce((select sum(qtd) from prod
                                                    where item_orcamentario_id = x.item_orcamentario_id
                                                      and data = d14.d), 0) order by d14.d)
                          from dias14 d14),
             'valor_executado', round(coalesce(e.total, 0), 2),
             'valor_previsto', round(coalesce(pl.total, 0), 2),
             'excedente_qtd', ex.qtd
           ) order by (select o.ordem from io o where o.id = x.item_orcamentario_id) nulls last, public.codigo_natural(x.codigo) collate "C") as j
      from pxr x
      left join exec e on e.item_id = x.item_orcamentario_id
      left join plan pl on pl.item_id = x.item_orcamentario_id
      left join excedente ex on ex.item_id = x.item_orcamentario_id
  ),
  -- curva física semanal (% ponderado pela venda, como o avanço do dashboard)
  peso as (
    select x.item_orcamentario_id as item_id, io.venda_u as w, coalesce(x.qtd_plan, 0) as qp
      from pxr x join io on io.id = x.item_orcamentario_id
  ),
  semanas as (
    select date_trunc('week', c.data)::date as s,
           sum(c.plan * pe.w) as p,
           sum(c.real * pe.w) as r
      from cs c join peso pe on pe.item_id = c.item_id
     group by 1
  ),
  semanas_acum as (
    select s,
           sum(p) over (order by s) / nullif((select sum(qp * w) from peso), 0) as pa,
           sum(r) over (order by s) / nullif((select sum(qp * w) from peso), 0) as ra
      from semanas
  ),
  curva as (
    select jsonb_agg(jsonb_build_object(
             's', s,
             'p', round(pa, 4),
             'r', case when s <= hoje then round(ra, 4) end
           ) order by s) as j
      from semanas_acum
  ),
  grupos_eq as (
    select coalesce(p.equipe_id::text, '') as k, max(e.nome) as nome,
           bool_or(p.data = hoje) as hoje, bool_or(p.data > hoje - 7) as semana,
           count(distinct p.data) as dias_30d, count(*) filter (where p.data > hoje - 7) as registros_7d,
           max(p.data) as ultimo
      from prod p left join public.equipe e on e.id = p.equipe_id
     group by 1
  ),
  serv_eq as (
    select coalesce(p.equipe_id::text, '') as k, p.item_orcamentario_id as item_id,
           sum(p.qtd) filter (where p.data = hoje) as hoje,
           sum(p.qtd) filter (where p.data > hoje - 7) as d7,
           sum(p.qtd) as d30,
           count(distinct p.data) as dias
      from prod p
     where p.item_orcamentario_id is not null
     group by 1, 2
  ),
  equipes as (
    select jsonb_agg(jsonb_build_object(
             'id', nullif(g.k, ''),
             'nome', coalesce(g.nome, 'Sem equipe'),
             'lancou_hoje', g.hoje,
             'ativa_semana', g.semana,
             'dias_30d', g.dias_30d,
             'registros_7d', g.registros_7d,
             'ultimo', g.ultimo,
             'servicos', (select jsonb_agg(jsonb_build_object(
                                 'id', se.item_id, 'codigo', io.codigo, 'descricao', io.descricao,
                                 'unidade', io.unidade_referencia, 'hoje', se.hoje, 'd7', se.d7, 'd30', se.d30,
                                 'dias', se.dias,
                                 'aderencia', (select pe.pct_aderencia_meta
                                                 from public.vw_acompanhamento_produtividade_equipe pe
                                                where pe.obra_id = _obra_id and pe.equipe_id::text = g.k
                                                  and pe.item_orcamentario_id = se.item_id
                                                limit 1)
                               ) order by se.d30 desc nulls last)
                            from serv_eq se left join io on io.id = se.item_id
                           where se.k = g.k)
           ) order by g.hoje, g.nome) as j
      from grupos_eq g
  ),
  grupos_enc as (
    select coalesce(p.encarregado_id::text, '') as k, max(coalesce(en.apelido, en.nome)) as nome,
           bool_or(p.data = hoje) as hoje, bool_or(p.data > hoje - 7) as semana,
           count(distinct p.data) as dias_30d, count(*) filter (where p.data > hoje - 7) as registros_7d,
           max(p.data) as ultimo
      from prod p left join public.encarregado en on en.id = p.encarregado_id
     group by 1
  ),
  serv_enc as (
    select coalesce(p.encarregado_id::text, '') as k, p.item_orcamentario_id as item_id,
           sum(p.qtd) filter (where p.data = hoje) as hoje,
           sum(p.qtd) filter (where p.data > hoje - 7) as d7,
           sum(p.qtd) as d30,
           count(distinct p.data) as dias
      from prod p
     where p.item_orcamentario_id is not null
     group by 1, 2
  ),
  encarregados as (
    select jsonb_agg(jsonb_build_object(
             'id', nullif(g.k, ''),
             'nome', coalesce(g.nome, 'Sem encarregado'),
             'lancou_hoje', g.hoje,
             'ativa_semana', g.semana,
             'dias_30d', g.dias_30d,
             'registros_7d', g.registros_7d,
             'ultimo', g.ultimo,
             'servicos', (select jsonb_agg(jsonb_build_object(
                                 'id', se.item_id, 'codigo', io.codigo, 'descricao', io.descricao,
                                 'unidade', io.unidade_referencia, 'hoje', se.hoje, 'd7', se.d7, 'd30', se.d30,
                                 'dias', se.dias
                               ) order by se.d30 desc nulls last)
                            from serv_enc se left join io on io.id = se.item_id
                           where se.k = g.k)
           ) order by g.hoje, g.nome) as j
      from grupos_enc g
  ),
  ultimos as (
    select jsonb_agg(u.j order by u.data desc, u.created_at desc) as j
      from (select p.data, p.created_at,
                   jsonb_build_object(
                     'data', p.data, 'codigo', i.codigo, 'descricao', coalesce(i.descricao, p.servico_nome),
                     'qtd', p.qtd, 'unidade', coalesce(i.unidade_referencia, p.unidade),
                     'equipe', e.nome, 'encarregado', coalesce(en.apelido, en.nome),
                     'estacas', nullif(concat_ws(' – ', p.estaca_inicial, p.estaca_final), ''),
                     'origem', p.origem, 'por', pr.nome) as j
              from prod p
              left join public.item_orcamentario i on i.id = p.item_orcamentario_id
              left join public.equipe e on e.id = p.equipe_id
              left join public.encarregado en on en.id = p.encarregado_id
              left join public.profiles pr on pr.id = p.criado_por
             order by p.data desc, p.created_at desc
             limit 30) u
  )
  select jsonb_build_object(
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome) from public.obras o where o.id = _obra_id),
    'hoje', hoje,
    'referencia', case when v_ref is null then null
                       else jsonb_build_object('nome', v_ref_nome, 'vigente', v_ref_vigente) end,
    'resumo', jsonb_build_object(
      'avanco', (select round(sum(coalesce(x.qtd_real, 0) * io.venda_u) / nullif(sum(coalesce(x.qtd_plan, 0) * io.venda_u), 0), 4)
                   from pxr x join io on io.id = x.item_orcamentario_id),
      'esperado', (select round(sum(coalesce(x.pct_esperado_hoje, 0) * coalesce(x.qtd_plan, 0) * io.venda_u)
                                / nullif(sum(coalesce(x.qtd_plan, 0) * io.venda_u), 0), 4)
                     from pxr x join io on io.id = x.item_orcamentario_id),
      'registros_hoje', (select count(*) from prod where data = hoje),
      'registros_7d', (select count(*) from prod where data > hoje - 7),
      'registros_30d', (select count(*) from prod),
      'servicos_hoje', (select count(distinct item_orcamentario_id) from prod where data = hoje),
      'servicos_7d', (select count(distinct item_orcamentario_id) from prod where data > hoje - 7),
      'dias_30d', (select count(distinct data) from prod),
      'equipes_hoje', (select count(distinct equipe_id) from prod where data = hoje),
      'equipes_7d', (select count(distinct equipe_id) from prod where data > hoje - 7),
      'ultimo_lancamento', (select max(data) from public.acompanhamento_producao where obra_id = _obra_id)
    ),
    'financeiro', jsonb_build_object(
      'contrato', (select round(coalesce(sum(venda_total_calc), 0), 2) from public.item_orcamentario
                    where obra_id = _obra_id and tipo = 'receita'),
      'servicos', (select round(coalesce(sum(venda_total_calc), 0), 2) from io),
      'executado', (select round(coalesce(sum(total), 0), 2) from exec),
      'executado_mes', (select round(coalesce(sum(mes), 0), 2) from exec),
      'previsto', (select round(coalesce(sum(total), 0), 2) from plan),
      'servicos_alem_contrato', (select count(*) from excedente)
    ),
    'curva', coalesce((select j from curva), '[]'::jsonb),
    'servicos', coalesce((select j from servicos), '[]'::jsonb),
    'equipes', coalesce((select j from equipes), '[]'::jsonb),
    'encarregados', coalesce((select j from encarregados), '[]'::jsonb),
    'ultimos', coalesce((select j from ultimos), '[]'::jsonb)
  ) into v;

  return v || jsonb_build_object('versao', md5(v::text), 'gerado_em', now());
end $$;

-- ── 10. Preenche a ordem de todas as obras (EAP) sem refazer o cálculo das linhas ───────────────────────────
alter table public.item_orcamentario disable trigger trg_item_orc_linha_calc;
do $$ begin perform public.servicos_ordem_recalcular(o.id) from public.obras o; end $$;
alter table public.item_orcamentario enable trigger trg_item_orc_linha_calc;
