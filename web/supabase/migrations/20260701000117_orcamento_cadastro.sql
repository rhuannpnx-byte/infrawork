-- 0117 — Cadastro do orçamento (fase 2 das demandas comerciais)
--   1. Código do órgão na planilha de venda: item_orcamentario.codigo_referencia (o número do item segue igual). Muda
--      mesmo com a planilha travada (plano vigente ou aditivo), porque não mexe em valor.
--   2. Operador do equipamento: recurso.operador_recurso_id + operador_quantidade (equipamento → mão de obra da
--      mesma obra). O editor da composição traz o operador junto ao incluir o equipamento.
--   3. Memória do salário: recurso_preco.memoria (salário, horas normais, extras a 50% e 100%, encargos). O preço
--      gravado continua sendo o resultado; a memória serve para reabrir e ajustar.
--   4. Cópia de composição (composicao_copiar), também para outra obra e de/para a biblioteca de equipes da
--      empresa, e troca do código da composição sem criar outra (composicao_trocar_codigo).
--   5. Biblioteca de equipes: obra especial por empresa (modalidade 'biblioteca'), só com Recursos e Composições.

-- ── 1. Código do órgão ────────────────────────────────────────────────────────────────────────────────────────
alter table public.item_orcamentario
  add column if not exists codigo_referencia text;
alter table public.item_orcamentario drop constraint if exists chk_item_orc_codigo_referencia;
alter table public.item_orcamentario
  add constraint chk_item_orc_codigo_referencia
  check (codigo_referencia is null or (length(codigo_referencia) between 1 and 40));
comment on column public.item_orcamentario.codigo_referencia is
  'Código do item na tabela do órgão (SICRO, SINAPI, DER…), além do número do item. Não muda valor.';

-- ── 2. Operador do equipamento ───────────────────────────────────────────────────────────────────────────────
alter table public.recurso
  add column if not exists operador_recurso_id uuid references public.recurso(id) on delete set null,
  add column if not exists operador_quantidade numeric(6,2) not null default 1;
alter table public.recurso drop constraint if exists chk_recurso_operador_quantidade;
alter table public.recurso
  add constraint chk_recurso_operador_quantidade check (operador_quantidade > 0 and operador_quantidade <= 99);
create index if not exists idx_recurso_operador on public.recurso (operador_recurso_id)
  where operador_recurso_id is not null;
comment on column public.recurso.operador_recurso_id is
  'Operador ou motorista do equipamento (mão de obra da mesma obra), trazido junto na composição.';

create or replace function public.fn_recurso_operador_valida()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if new.operador_recurso_id is not null then
    if new.grupo <> 'MVE' then
      raise exception 'Só equipamento tem operador ou motorista' using errcode = '23514';
    end if;
    if new.operador_recurso_id = new.id or not exists (
      select 1 from public.recurso o
       where o.id = new.operador_recurso_id and o.obra_id = new.obra_id and o.grupo = 'MO'
    ) then
      raise exception 'O operador precisa ser um recurso de mão de obra desta obra' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.grupo = 'MO' and new.grupo <> 'MO' and exists (
    select 1 from public.recurso e where e.operador_recurso_id = new.id
  ) then
    raise exception 'Este recurso é operador de um equipamento: tire-o do equipamento antes de mudar o grupo'
      using errcode = '23514';
  end if;
  return new;
end $function$;

drop trigger if exists trg_recurso_operador_valida on public.recurso;
create trigger trg_recurso_operador_valida before insert or update of operador_recurso_id, grupo, obra_id
  on public.recurso for each row execute function public.fn_recurso_operador_valida();

create or replace view public.vw_recurso_com_preco
with (security_invoker = true) as
select id, obra_id, codigo, grupo, nome, unidade, ativo, fonte, observacao, created_at, updated_at,
       public.preco_vigente_recurso(id) as preco_vigente,
       operador_recurso_id, operador_quantidade
  from public.recurso r;

-- ── 3. Memória do salário ────────────────────────────────────────────────────────────────────────────────────
alter table public.recurso_preco add column if not exists memoria jsonb;
alter table public.recurso_preco drop constraint if exists chk_recurso_preco_memoria;
alter table public.recurso_preco
  add constraint chk_recurso_preco_memoria check (memoria is null or jsonb_typeof(memoria) = 'object');
comment on column public.recurso_preco.memoria is
  'Como o preço foi calculado (ex.: {"tipo":"salario","salario":…,"horas_normais":…,"he50":…,"he100":…,"encargos_perc":…}).';

-- ── 4. Trava da cadeia: código do órgão e operador mudam com a planilha travada ─────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_cadeia_trava() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
end $$;

-- ── 5. Importação do orçamento: coluna opcional "Código do órgão" ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.importar_orcamento(_obra_id uuid, _itens jsonb, _alocacoes jsonb DEFAULT '[]'::jsonb, _servicos jsonb DEFAULT '[]'::jsonb, _opcoes jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'extensions'
    AS $_$
declare
  t0 timestamptz := clock_timestamp();
  existentes text := coalesce(_opcoes->>'existentes', 'pular');
  tudo_ou_nada boolean := coalesce((_opcoes->>'tudo_ou_nada')::boolean, true);
  it jsonb; al jsonb; dst jsonb;
  v_row int; v_codigo text; v_desc text; v_unid text; v_qtd numeric; v_venda numeric; v_ref text;
  prefixo text; v_parent_id uuid; existente_id uuid; existente_tipo text; v_tipo text;
  v_receita_id uuid; v_criterio text; v_compoe boolean; v_servico text; v_valor numeric;
  v_grupo_id uuid; criados uuid[] := '{}'; n_dest int;
  n_etapas int := 0; n_receitas int := 0; n_atualizados int := 0; n_pulados int := 0;
  n_servicos int := 0; n_alocadas int := 0; n_rateadas int := 0; n_aloc_puladas int := 0;
  erros jsonb := '[]'::jsonb;
  g record; n_compoe int; v_unid_ref text; sv jsonb; n_manuais int := 0;
begin
  if existentes not in ('pular', 'atualizar') then
    raise exception 'opção existentes inválida: %', existentes;
  end if;
  perform pg_advisory_xact_lock(hashtext('import:' || _obra_id::text));

  -- ── 1. Planilha de venda: etapas e receitas ─────────────────────────────
  for it in
    select e.value
      from jsonb_array_elements(coalesce(_itens, '[]'::jsonb)) e
     order by array_length(string_to_array(e.value->>'codigo', '.'), 1),
              string_to_array(e.value->>'codigo', '.')::int[]
  loop
    begin
      v_row    := coalesce((it->>'row')::int, 0);
      v_codigo := trim(it->>'codigo');
      v_desc   := trim(it->>'descricao');
      v_unid   := nullif(trim(it->>'unidade'), '');
      v_qtd    := nullif(it->>'quantidade', '')::numeric;
      v_venda  := nullif(it->>'venda_unitaria', '')::numeric;
      v_ref    := nullif(trim(it->>'codigo_referencia'), '');
      if v_codigo is null or v_codigo !~ '^[0-9]+(\.[0-9]+)*$' then
        raise exception 'Código inválido: %', coalesce(v_codigo, '(vazio)');
      end if;
      if v_desc is null or v_desc = '' then raise exception 'Descrição obrigatória'; end if;

      if v_unid is null and v_qtd is null then
        v_tipo := 'etapa';
      else
        if v_unid is null then raise exception 'Unidade obrigatória quando há quantidade'; end if;
        if v_qtd is null or v_qtd <= 0 then raise exception 'Quantidade deve ser > 0'; end if;
        if v_venda is null then raise exception 'Preço unitário de venda obrigatório'; end if;
        v_tipo := 'receita';
      end if;

      v_parent_id := null;
      if position('.' in v_codigo) > 0 then
        prefixo := left(v_codigo, length(v_codigo) - position('.' in reverse(v_codigo)));
        select id into v_parent_id from public.item_orcamentario
         where obra_id = _obra_id and codigo = prefixo and tipo = 'etapa';
      end if;

      select id, tipo into existente_id, existente_tipo
        from public.item_orcamentario where obra_id = _obra_id and codigo = v_codigo;

      if existente_id is not null then
        if existentes = 'pular' then
          n_pulados := n_pulados + 1;
          continue;
        end if;
        if existente_tipo <> v_tipo then
          raise exception 'Item % já existe com outro tipo (%)', v_codigo, existente_tipo;
        end if;
        if v_tipo = 'etapa' then
          update public.item_orcamentario set descricao = v_desc, codigo_referencia = coalesce(v_ref, codigo_referencia)
           where id = existente_id;
        else
          update public.item_orcamentario
             set descricao = v_desc, unidade = v_unid, quantidade = v_qtd, venda_unitaria = v_venda,
                 codigo_referencia = coalesce(v_ref, codigo_referencia)
           where id = existente_id;
        end if;
        n_atualizados := n_atualizados + 1;
        continue;
      end if;

      if v_tipo = 'etapa' then
        insert into public.item_orcamentario (obra_id, parent_id, codigo, descricao, tipo, codigo_referencia)
        values (_obra_id, v_parent_id, v_codigo, v_desc, 'etapa', v_ref);
        n_etapas := n_etapas + 1;
      else
        insert into public.item_orcamentario (obra_id, parent_id, codigo, descricao, tipo, unidade, quantidade, venda_unitaria,
                                              codigo_referencia)
        values (_obra_id, v_parent_id, v_codigo, v_desc, 'receita', v_unid, v_qtd, v_venda, v_ref);
        n_receitas := n_receitas + 1;
      end if;
    exception when others then
      if tudo_ou_nada then raise; end if;
      erros := erros || jsonb_build_object('row', v_row, 'msg', sqlerrm, 'codigo', v_codigo);
    end;
  end loop;

  -- ── 2. Alocações (serviços e rateios) ───────────────────────────────────
  for al in select e.value from jsonb_array_elements(coalesce(_alocacoes, '[]'::jsonb)) e
  loop
    begin
      v_row      := coalesce((al->>'row')::int, 0);
      v_codigo   := trim(al->>'codigo');
      v_criterio := coalesce(nullif(trim(al->>'criterio'), ''), 'percentual');
      v_compoe   := coalesce((al->>'compoe')::boolean, false);
      n_dest     := jsonb_array_length(coalesce(al->'destinos', '[]'::jsonb));
      if n_dest = 0 then continue; end if;

      select id into v_receita_id from public.item_orcamentario
       where obra_id = _obra_id and codigo = v_codigo and tipo = 'receita';
      if v_receita_id is null then raise exception 'Receita % não encontrada', v_codigo; end if;

      if exists (select 1 from public.item_orc_alocacao where receita_id = v_receita_id) then
        if existentes = 'pular' then
          n_aloc_puladas := n_aloc_puladas + 1;
          continue;
        end if;
        delete from public.item_orc_alocacao where receita_id = v_receita_id;
      end if;

      for dst in select d.value from jsonb_array_elements(al->'destinos') d
      loop
        v_servico := trim(dst->>'servico');
        v_valor   := nullif(dst->>'valor', '')::numeric;
        if v_servico is null or v_servico = '' then raise exception 'Serviço vazio no rateio'; end if;

        select id into v_grupo_id from public.item_orcamentario
         where obra_id = _obra_id and tipo = 'servico_grupo'
           and lower(trim(descricao)) = lower(v_servico)
         order by codigo limit 1;
        if v_grupo_id is null then
          insert into public.item_orcamentario (obra_id, parent_id, codigo, descricao, tipo,
                                                qtd_ref_modo, quantidade_referencia)
          values (_obra_id, null, null, v_servico, 'servico_grupo', 'soma_filhos', 0)
          returning id into v_grupo_id;
          criados := criados || v_grupo_id;
          n_servicos := n_servicos + 1;
        end if;

        insert into public.item_orc_alocacao (obra_id, grupo_id, receita_id, criterio, valor, compoe_qtd)
        values (_obra_id, v_grupo_id, v_receita_id, v_criterio,
                case when v_criterio = 'venda' then null else v_valor end, v_compoe);
      end loop;

      n_alocadas := n_alocadas + 1;
      if n_dest > 1 then n_rateadas := n_rateadas + 1; end if;
    exception when others then
      if tudo_ou_nada then raise; end if;
      erros := erros || jsonb_build_object('row', v_row, 'msg', sqlerrm, 'codigo', v_codigo);
    end;
  end loop;

  -- ── 3. Serviços novos: modo/unidade da quantidade pelo "compõe" ─────────
  for g in select id from public.item_orcamentario where id = any(criados)
  loop
    select count(*),
           case when count(distinct lower(trim(r.unidade))) = 1 then min(r.unidade) end
      into n_compoe, v_unid_ref
      from public.item_orc_alocacao a
      join public.item_orcamentario r on r.id = a.receita_id
     where a.grupo_id = g.id and a.compoe_qtd;
    if n_compoe = 0 then
      update public.item_orcamentario
         set qtd_ref_modo = 'manual', quantidade_referencia = 1, unidade_referencia = 'vb'
       where id = g.id;
    else
      update public.item_orcamentario
         set qtd_ref_modo = case when n_compoe = 1 then 'heranca' else 'soma_filhos' end,
             unidade_referencia = v_unid_ref
       where id = g.id;
    end if;
  end loop;

  -- ── 4. Quantidade manual informada no modelo ─────────────────────────────
  for sv in select e.value from jsonb_array_elements(coalesce(_servicos, '[]'::jsonb)) e
  loop
    begin
      v_servico := trim(sv->>'servico');
      v_qtd     := nullif(sv->>'quantidade', '')::numeric;
      v_unid    := nullif(trim(sv->>'unidade'), '');
      if v_servico is null or v_servico = '' or v_qtd is null then continue; end if;
      if v_qtd <= 0 then raise exception 'Serviço %: quantidade manual deve ser > 0', v_servico; end if;
      if v_unid is null then raise exception 'Serviço %: informe a unidade da quantidade manual', v_servico; end if;

      v_grupo_id := null;
      select id into v_grupo_id from public.item_orcamentario
       where obra_id = _obra_id and tipo = 'servico_grupo'
         and lower(trim(descricao)) = lower(v_servico)
       order by codigo limit 1;
      if v_grupo_id is null then continue; end if;
      if not (v_grupo_id = any(criados)) and existentes <> 'atualizar' then continue; end if;

      update public.item_orcamentario
         set qtd_ref_modo = 'manual', quantidade_referencia = v_qtd, unidade_referencia = v_unid
       where id = v_grupo_id;
      n_manuais := n_manuais + 1;
    exception when others then
      if tudo_ou_nada then raise; end if;
      erros := erros || jsonb_build_object('row', 0, 'msg', sqlerrm, 'codigo', v_servico);
    end;
  end loop;

  perform public.recalcular_orcamento(_obra_id);

  return jsonb_build_object(
    'ok', jsonb_array_length(erros) = 0,
    'stats', jsonb_build_object(
      'etapas_criadas', n_etapas, 'receitas_criadas', n_receitas,
      'atualizados', n_atualizados, 'pulados', n_pulados,
      'servicos_criados', n_servicos, 'receitas_alocadas', n_alocadas,
      'receitas_rateadas', n_rateadas, 'alocacoes_puladas', n_aloc_puladas,
      'servicos_qtd_manual', n_manuais),
    'grupos', '[]'::jsonb,
    'erros', erros,
    'duracao_ms', (extract(epoch from clock_timestamp() - t0) * 1000)::int
  );
end
$_$;

-- ── 6. Importação de recursos: colunas opcionais do operador (código e quantos por equipamento) ──────────
CREATE OR REPLACE FUNCTION public.importar_recursos(_obra_id uuid, _linhas jsonb, _opcoes jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'extensions'
    AS $$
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

      if v_grupo not in ('MO', 'MVE', 'COMBUSTIVEL', 'MATERIAL', 'ADM') then
        raise exception 'Grupo inválido: %', v_grupo;
      end if;
      if v_nome is null or v_nome = '' then raise exception 'Nome obrigatório'; end if;
      if v_unidade is null then raise exception 'Unidade obrigatória'; end if;
      if v_preco is not null and v_preco < 0 then raise exception 'Preço negativo'; end if;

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
        insert into public.recurso (obra_id, grupo, codigo, nome, unidade, ativo, fonte, observacao)
        values (_obra_id, v_grupo, v_codigo, v_nome, v_unidade, true, 'importacao_modelo', v_obs)
        returning id into v_id;
        n_criados := n_criados + 1;
        if v_preco is not null and public.imp_definir_preco_vigente(v_id, v_preco, 'importacao_modelo') then
          n_precos := n_precos + 1;
        end if;
      else
        if atualizar_existentes then
          update public.recurso
             set grupo = v_grupo,
                 codigo = coalesce(v_codigo, codigo),
                 nome = v_nome,
                 unidade = v_unidade,
                 observacao = coalesce(v_obs, observacao),
                 ativo = true,
                 updated_at = now()
           where id = v_id;
        end if;
        if atualizar_precos and v_preco is not null
           and public.imp_definir_preco_vigente(v_id, v_preco, 'importacao_modelo') then
          n_precos := n_precos + 1;
          n_atualizados := n_atualizados + 1;
        elsif atualizar_existentes then
          n_inalterados := n_inalterados + 1;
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
      'inalterados', n_inalterados, 'precos_criados', n_precos),
    'erros', erros,
    'duracao_ms', (extract(epoch from clock_timestamp() - t0) * 1000)::int
  );
end
$$;

-- ── 7. Importação de composições: aceita o código IMP-nnn e o recurso sem código (usados pela cópia) ──────
CREATE OR REPLACE FUNCTION public.importar_composicoes(_obra_id uuid, _composicoes jsonb, _opcoes jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'extensions'
    AS $_$
declare
  t0 timestamptz := clock_timestamp();
  modo_existente text := coalesce(_opcoes->>'modo_existente', 'substituir_itens');
  criar_recursos boolean := coalesce((_opcoes->>'criar_recursos_faltantes')::boolean, true);
  comb_padrao uuid := nullif(_opcoes->>'combustivel_padrao_recurso_id', '')::uuid;
  tudo_ou_nada boolean := coalesce((_opcoes->>'tudo_ou_nada')::boolean, false);
  c jsonb; it jsonb;
  v_row int; v_codigo text; v_nome text; v_unidade text; v_prod numeric; v_obs text;
  partes text[]; prefixo text; v_parent_id uuid; p_id uuid; i int;
  v_servico_id uuid; v_cpu_id uuid; v_cpu_antiga uuid; v_versao int;
  eh_grupo boolean;
  -- itens
  it_row int; it_grupo text; it_grupo_rec text; it_ref text; it_nome text; it_unid text; it_preco numeric;
  it_qtd numeric; it_horas numeric; it_cons_lh numeric; it_idx numeric; it_cons_mat numeric;
  rec_id uuid; ordem int; tem_comb boolean; soma_lh numeric; custo numeric;
  n_grupos int := 0; n_serv_criados int := 0; n_serv_atualizados int := 0;
  n_cpus_criadas int := 0; n_cpus_atualizadas int := 0; n_cpus_puladas int := 0;
  n_itens int := 0; n_rec_criados int := 0; n_precos int := 0;
  erros jsonb := '[]'::jsonb; avisos jsonb := '[]'::jsonb; resultados jsonb := '[]'::jsonb;
begin
  if not public.pode_editar_orcamento(_obra_id) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  if modo_existente not in ('substituir_itens', 'nova_versao', 'pular', 'erro') then
    raise exception 'modo_existente inválido: %', modo_existente;
  end if;
  if comb_padrao is not null and not exists (
    select 1 from public.recurso where id = comb_padrao and obra_id = _obra_id and grupo = 'COMBUSTIVEL'
  ) then
    raise exception 'combustivel_padrao_recurso_id não é um combustível desta obra';
  end if;
  perform pg_advisory_xact_lock(hashtext('import:' || _obra_id::text));

  -- ordena por profundidade do código e depois pelo código
  for c in
    select e.value
      from jsonb_array_elements(coalesce(_composicoes, '[]'::jsonb)) e
     order by array_length(string_to_array(e.value->>'codigo', '.'), 1), e.value->>'codigo'
  loop
    begin
      v_row     := coalesce((c->>'row')::int, 0);
      v_codigo  := trim(c->>'codigo');
      v_nome    := trim(c->>'nome');
      v_unidade := nullif(trim(c->>'unidade'), '');
      v_prod    := nullif(c->>'producao_qtde', '')::numeric;
      v_obs     := nullif(trim(c->>'observacao'), '');
      if v_codigo is null or v_codigo !~ '^([0-9]{1,3}(\.[0-9]{1,3})*|IMP-[0-9]{1,6})$' then
        raise exception 'Código inválido: %', coalesce(v_codigo, '(vazio)');
      end if;
      if v_nome is null or v_nome = '' then raise exception 'Nome obrigatório'; end if;
      eh_grupo := v_unidade is null;
      if not eh_grupo and upper(v_unidade) = 'DIA' then
        raise exception 'Unidade "DIA" não é permitida para composição';
      end if;
      if not eh_grupo and (v_prod is null or v_prod <= 0) then
        raise exception 'Produção por dia deve ser > 0';
      end if;

      -- pais implícitos (grupos) pelos prefixos do código
      partes := string_to_array(v_codigo, '.');
      v_parent_id := null;
      for i in 1 .. array_length(partes, 1) - 1 loop
        prefixo := array_to_string(partes[1:i], '.');
        select id into p_id from public.servico where obra_id = _obra_id and codigo = prefixo;
        if p_id is null then
          insert into public.servico (obra_id, codigo, nome, parent_id, unidade, ativo)
          values (_obra_id, prefixo, 'Grupo ' || prefixo, v_parent_id, null, true)
          returning id into p_id;
          n_grupos := n_grupos + 1;
        end if;
        v_parent_id := p_id;
      end loop;

      -- serviço (grupo ou folha)
      select id into v_servico_id from public.servico where obra_id = _obra_id and codigo = v_codigo;
      if v_servico_id is null then
        insert into public.servico (obra_id, codigo, nome, parent_id, unidade, ativo, descricao)
        values (_obra_id, v_codigo, v_nome, v_parent_id, v_unidade, true, null)
        returning id into v_servico_id;
        n_serv_criados := n_serv_criados + 1;
      else
        update public.servico
           set nome = v_nome, parent_id = v_parent_id, unidade = v_unidade, ativo = true
         where id = v_servico_id;
        n_serv_atualizados := n_serv_atualizados + 1;
      end if;

      if eh_grupo then
        continue;
      end if;

      -- CPU vigente
      select id into v_cpu_antiga from public.cpu where servico_id = v_servico_id and is_vigente = true;
      v_cpu_id := null;
      if v_cpu_antiga is null then
        select coalesce(max(versao), 0) + 1 into v_versao from public.cpu where servico_id = v_servico_id;
        insert into public.cpu (obra_id, servico_id, versao, nome, producao_diaria_qtde, producao_diaria_unidade, notas, is_vigente, criado_por)
        values (_obra_id, v_servico_id, v_versao, v_nome, v_prod, v_unidade, v_obs, true, auth.uid())
        returning id into v_cpu_id;
        n_cpus_criadas := n_cpus_criadas + 1;
      else
        if modo_existente = 'pular' then
          n_cpus_puladas := n_cpus_puladas + 1;
          resultados := resultados || jsonb_build_object('row', v_row, 'codigo', v_codigo, 'servico_id', v_servico_id, 'cpu_id', v_cpu_antiga, 'acao', 'pular');
          continue;
        elsif modo_existente = 'erro' then
          raise exception 'Composição % já existe', v_codigo;
        elsif modo_existente = 'substituir_itens' then
          v_cpu_id := v_cpu_antiga;
          update public.cpu
             set nome = v_nome, producao_diaria_qtde = v_prod, producao_diaria_unidade = v_unidade,
                 notas = coalesce(v_obs, notas)
           where id = v_cpu_id;
          delete from public.cpu_item where cpu_id = v_cpu_id;
          n_cpus_atualizadas := n_cpus_atualizadas + 1;
        else -- nova_versao
          select coalesce(max(versao), 0) + 1 into v_versao from public.cpu where servico_id = v_servico_id;
          insert into public.cpu (obra_id, servico_id, versao, nome, producao_diaria_qtde, producao_diaria_unidade, notas, is_vigente, criado_por)
          values (_obra_id, v_servico_id, v_versao, v_nome, v_prod, v_unidade, v_obs, true, auth.uid())
          returning id into v_cpu_id;
          update public.servico_cpu_link set cpu_id = v_cpu_id
           where servico_id = v_servico_id and cpu_id = v_cpu_antiga;
          n_cpus_criadas := n_cpus_criadas + 1;
        end if;
      end if;

      -- itens: EQ/MO/MAT primeiro, COMBUSTIVEL por último (o cálculo do
      -- combustível agrega os equipamentos já inseridos)
      ordem := 0; tem_comb := false; soma_lh := 0;
      for it in
        select e.value
          from jsonb_array_elements(coalesce(c->'itens', '[]'::jsonb)) with ordinality e(value, ordinality)
         order by case upper(e.value->>'grupo') when 'COMBUSTIVEL' then 1 else 0 end, e.ordinality
      loop
        begin
          it_row   := coalesce((it->>'row')::int, 0);
          it_grupo := upper(trim(it->>'grupo'));
          it_grupo_rec := public.imp_grupo_recurso(it_grupo);
          if it_grupo_rec is null then raise exception 'Tipo inválido: %', it_grupo; end if;
          it_ref   := nullif(trim(it->>'recurso_ref'), '');
          it_nome  := nullif(trim(it->>'recurso_nome'), '');
          it_unid  := nullif(trim(it->>'recurso_unidade'), '');
          it_preco := nullif(it->>'preco', '')::numeric;
          it_qtd   := nullif(it->>'quantidade', '')::numeric;
          it_horas := nullif(it->>'horas_dia', '')::numeric;
          it_cons_lh := nullif(it->>'consumo_combustivel_lh', '')::numeric;
          it_idx   := nullif(it->>'indice_produtividade', '')::numeric;
          it_cons_mat := nullif(it->>'consumo_material_por_unid', '')::numeric;

          -- resolve recurso: id → código → (grupo, nome normalizado)
          rec_id := nullif(it->>'recurso_id', '')::uuid;
          if rec_id is not null and not exists (
            select 1 from public.recurso where id = rec_id and obra_id = _obra_id
          ) then
            raise exception 'recurso_id de outra obra';
          end if;
          if rec_id is null and it_ref is not null then
            select id into rec_id from public.recurso
             where obra_id = _obra_id and codigo = it_ref limit 1;
            if rec_id is null then
              select id into rec_id from public.recurso
               where obra_id = _obra_id and grupo = it_grupo_rec
                 and public.norm_txt(nome) = public.norm_txt(it_ref)
               limit 1;
            end if;
          end if;
          if rec_id is not null and it_nome is not null then
            update public.recurso set nome = it_nome, updated_at = now()
             where id = rec_id and codigo is not null and nome = codigo
               and not exists (select 1 from public.recurso o
                                where o.obra_id = _obra_id and o.grupo = it_grupo_rec and o.id <> rec_id
                                  and public.norm_txt(o.nome) = public.norm_txt(it_nome));
          end if;
          if rec_id is null then
            if it_ref is null then raise exception 'Recurso obrigatório'; end if;
            if not criar_recursos then
              raise exception 'Recurso não encontrado: % (%)', it_ref, it_grupo_rec;
            end if;
            -- referência sem espaço é código (SICRO, SINAPI, próprio): vira o código do recurso, e o nome vem da
            -- coluna "Nome do recurso" (sem ela, fica o código até uma importação de recursos dar o nome)
            insert into public.recurso (obra_id, grupo, codigo, nome, unidade, ativo, fonte, observacao)
            values (_obra_id, it_grupo_rec,
                    case when it_ref !~ '\s' and not coalesce((it->>'recurso_sem_codigo')::boolean, false) and not exists (
                           select 1 from public.recurso where obra_id = _obra_id and codigo = it_ref)
                         then it_ref end,
                    coalesce(it_nome, it_ref), coalesce(it_unid, 'un'), true, 'importacao_modelo',
                    'Criado pela importação de composições (' || v_codigo || ')')
            returning id into rec_id;
            n_rec_criados := n_rec_criados + 1;
            if it_preco is not null and public.imp_definir_preco_vigente(rec_id, it_preco, 'importacao_modelo') then
              n_precos := n_precos + 1;
            end if;
          end if;

          -- defaults por grupo
          if it_grupo in ('EQUIPAMENTO', 'MO') then
            it_qtd := coalesce(it_qtd, 1);
            it_horas := coalesce(it_horas, 8);
          elsif it_grupo = 'MATERIAL' then
            it_qtd := coalesce(it_qtd, 0);
            it_horas := null;
          else -- COMBUSTIVEL
            it_qtd := coalesce(it_qtd, 0);
            it_horas := null;
            tem_comb := true;
          end if;
          if it_idx is not null and it_idx > 1 and it_idx <= 100 then it_idx := it_idx / 100; end if;
          it_idx := coalesce(it_idx, 1);
          if it_idx < 0 or it_idx > 1 then raise exception 'Índice produtivo fora de 0..1'; end if;
          if it_grupo = 'EQUIPAMENTO' then soma_lh := soma_lh + coalesce(it_cons_lh, 0) * it_qtd; end if;

          insert into public.cpu_item (cpu_id, grupo, recurso_id, quantidade, horas_dia,
                                       consumo_combustivel_lh, indice_produtividade,
                                       consumo_material_por_unid, ordem)
          values (v_cpu_id, it_grupo, rec_id, it_qtd, it_horas,
                  case when it_grupo = 'EQUIPAMENTO' then it_cons_lh else null end,
                  it_idx,
                  case when it_grupo = 'MATERIAL' then it_cons_mat else null end,
                  ordem);
          ordem := ordem + 1;
          n_itens := n_itens + 1;
        exception when others then
          if tudo_ou_nada then raise; end if;
          erros := erros || jsonb_build_object('row', it_row, 'msg', sqlerrm, 'composicao', v_codigo);
        end;
      end loop;

      -- combustível automático
      if not tem_comb and soma_lh > 0 then
        if comb_padrao is not null then
          insert into public.cpu_item (cpu_id, grupo, recurso_id, quantidade, horas_dia, indice_produtividade, ordem)
          values (v_cpu_id, 'COMBUSTIVEL', comb_padrao, 0, null, 1, ordem);
          n_itens := n_itens + 1;
        else
          avisos := avisos || jsonb_build_object('row', v_row, 'code', 'COMBUSTIVEL_AUSENTE',
            'msg', 'Composição ' || v_codigo || ' tem equipamentos com consumo mas nenhuma linha de combustível');
        end if;
      end if;

      -- vínculo serviço ↔ CPU (fator 1) quando o serviço ainda não tem links
      if not exists (select 1 from public.servico_cpu_link where servico_id = v_servico_id) then
        insert into public.servico_cpu_link (servico_id, cpu_id, fator, operacao, ordem)
        values (v_servico_id, v_cpu_id, 1, 'dividir', 0);
      end if;

      -- garante recálculo (no-op) e coleta custo
      update public.cpu set notas = notas where id = v_cpu_id;
      perform public.fn_cpu_recalc(v_cpu_id);
      select custo_unit_calc into custo from public.cpu where id = v_cpu_id;
      resultados := resultados || jsonb_build_object(
        'row', v_row, 'codigo', v_codigo, 'servico_id', v_servico_id, 'cpu_id', v_cpu_id,
        'custo_unit', custo, 'acao', case when v_cpu_antiga is null then 'criar' else 'atualizar' end);
    exception when others then
      if tudo_ou_nada then raise; end if;
      erros := erros || jsonb_build_object('row', v_row, 'msg', sqlerrm, 'composicao', v_codigo);
    end;
  end loop;

  return jsonb_build_object(
    'ok', jsonb_array_length(erros) = 0,
    'stats', jsonb_build_object(
      'grupos_criados', n_grupos, 'servicos_criados', n_serv_criados,
      'servicos_atualizados', n_serv_atualizados, 'cpus_criadas', n_cpus_criadas,
      'cpus_atualizadas', n_cpus_atualizadas, 'cpus_puladas', n_cpus_puladas,
      'itens_criados', n_itens, 'recursos_criados', n_rec_criados, 'precos_criados', n_precos),
    'resultados', resultados,
    'erros', erros,
    'avisos', avisos,
    'duracao_ms', (extract(epoch from clock_timestamp() - t0) * 1000)::int
  );
end
$_$;

-- ── 8. Cópia de composição ───────────────────────────────────────────────────────────────────────────────────
-- Copia a composição vigente de um serviço para a mesma obra (com outro código) ou para outra obra (inclusive de e
-- para a biblioteca de equipes). Monta o conteúdo e grava pela própria importar_composicoes: na obra de destino o
-- recurso é achado pelo código (senão pelo grupo + nome) e usa o preço de lá; o que faltar é criado com o preço
-- vigente da origem. Os grupos do código que faltarem no destino nascem com o nome do grupo da origem.
-- Permissão: ver a obra de origem e editar o orçamento da de destino.
create or replace function public.composicao_copiar(
  _servico_id uuid, _obra_destino uuid, _codigo text default null, _nome text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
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
  return jsonb_build_object(
    'servico_id', v_novo,
    'cpu_id', (res->'resultados'->0->>'cpu_id')::uuid,
    'codigo', v_codigo,
    'obra_id', _obra_destino,
    'recursos_criados', coalesce((res->'stats'->>'recursos_criados')::int, 0),
    'avisos', coalesce(res->'avisos', '[]'::jsonb));
end $function$;
comment on function public.composicao_copiar(uuid, uuid, text, text) is
  'Copia a composição vigente do serviço para a mesma obra (outro código) ou para outra obra/biblioteca.';

-- Troca o código da composição sem criar outra: refaz o grupo pai pelo código novo (criando os grupos que faltam,
-- como a importação) e apaga o grupo automático ("Grupo 01") que ficou vazio. O histórico de produtividade entre
-- obras casa pelo código, então a amostra passa a ser a do código novo.
create or replace function public.composicao_trocar_codigo(_servico_id uuid, _codigo text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  s record; v_codigo text := trim(_codigo); partes text[]; prefixo text; v_parent uuid; p_id uuid; i int;
begin
  select id, obra_id, codigo, unidade, parent_id into s from public.servico where id = _servico_id;
  if s.id is null then raise exception 'Composição não encontrada'; end if;
  if not public.pode_editar_orcamento(s.obra_id) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  if s.unidade is null then
    raise exception 'Só a composição troca de código; o grupo segue o código das composições';
  end if;
  if v_codigo is null or v_codigo !~ '^([0-9]{1,3}(\.[0-9]{1,3})*|IMP-[0-9]{1,6})$' then
    raise exception 'Código inválido: use algarismos e pontos, de 1 a 3 algarismos por nível, como 01.02.03';
  end if;
  if v_codigo = s.codigo then
    return jsonb_build_object('servico_id', s.id, 'codigo', v_codigo, 'codigo_antigo', s.codigo);
  end if;
  if exists (select 1 from public.servico where obra_id = s.obra_id and codigo = v_codigo) then
    raise exception 'Já existe o código % nesta obra', v_codigo using errcode = '23505';
  end if;
  perform pg_advisory_xact_lock(hashtext('import:' || s.obra_id::text));

  v_parent := null;
  if v_codigo ~ '^[0-9]' then
    partes := string_to_array(v_codigo, '.');
    for i in 1 .. array_length(partes, 1) - 1 loop
      prefixo := array_to_string(partes[1:i], '.');
      select id into p_id from public.servico where obra_id = s.obra_id and codigo = prefixo;
      if p_id is null then
        insert into public.servico (obra_id, codigo, nome, parent_id, unidade, ativo)
        values (s.obra_id, prefixo, 'Grupo ' || prefixo, v_parent, null, true)
        returning id into p_id;
      end if;
      v_parent := p_id;
    end loop;
  end if;

  update public.servico set codigo = v_codigo, parent_id = v_parent where id = s.id;

  -- grupo automático que ficou sem nada dentro
  delete from public.servico gr
   where gr.id = s.parent_id and gr.unidade is null and gr.nome = 'Grupo ' || gr.codigo
     and not exists (select 1 from public.servico f where f.parent_id = gr.id)
     and not exists (select 1 from public.cpu k where k.servico_id = gr.id)
     and not exists (select 1 from public.item_orcamentario io where io.servico_id = gr.id);

  return jsonb_build_object('servico_id', s.id, 'codigo', v_codigo, 'codigo_antigo', s.codigo);
end $function$;
comment on function public.composicao_trocar_codigo(uuid, text) is
  'Troca o código da composição (sem criar outra) e refaz o grupo pai pelo código novo.';

-- ── 9. Biblioteca de equipes da empresa ──────────────────────────────────────────────────────────────────────
-- Uma obra especial por empresa (modalidade 'biblioteca', inativa: fica fora das listas de obras, do app de campo e
-- das rotinas que percorrem as obras ativas). Guarda só recursos e composições (as equipes padrão). Todos da empresa
-- leem (adm e god já liam; engenheiro e apoio passam a ler); editar segue pode_editar_orcamento, que sem membro na
-- obra fica com o administrador. A obra recebe as equipes pela cópia (composicao_copiar).
alter table public.obras drop constraint if exists chk_obras_modalidade;
alter table public.obras
  add constraint chk_obras_modalidade check (modalidade in ('obra', 'conserva', 'biblioteca'));
create unique index if not exists uq_obras_biblioteca on public.obras (empresa_id) where modalidade = 'biblioteca';
comment on column public.obras.modalidade is
  'obra = obra com orçamento, plano e linha de base; conserva = contrato recorrente (frentes de serviço, lançamento por medida), exige a capacidade `conserva`; biblioteca = equipes padrão da empresa (só recursos e composições), uma por empresa, criada por biblioteca_da_empresa.';

create or replace function public.fn_obra_modalidade() returns trigger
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
  -- a biblioteca nasce só por biblioteca_da_empresa e não vira obra (nem obra vira biblioteca) nem muda de empresa
  if (tg_op = 'INSERT' and new.modalidade = 'biblioteca'
        and coalesce(current_setting('infrawork.criando_biblioteca', true), '') <> '1')
     or (tg_op = 'UPDATE' and (new.modalidade = 'biblioteca') is distinct from (old.modalidade = 'biblioteca'))
     or (tg_op = 'UPDATE' and old.modalidade = 'biblioteca' and new.empresa_id is distinct from old.empresa_id) then
    raise exception 'A biblioteca de equipes é mantida pelo sistema: não muda de modalidade nem de empresa'
      using errcode = '42501';
  end if;
  return new;
end
$$;

-- Biblioteca da empresa (null se ainda não existe); com _criar, o administrador (ou o god) cria na primeira vez.
create or replace function public.biblioteca_da_empresa(_empresa_id uuid, _criar boolean default false)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_id uuid;
begin
  if _empresa_id is null then return null; end if;
  if not (public.auth_role() = 'god'
          or (public.auth_role() in ('adm', 'engenheiro', 'apoio') and public.auth_empresa_id() = _empresa_id)) then
    raise exception 'Sem acesso à biblioteca de equipes desta empresa' using errcode = '42501';
  end if;
  select id into v_id from public.obras where empresa_id = _empresa_id and modalidade = 'biblioteca';
  if v_id is not null or not _criar then return v_id; end if;
  if public.auth_role() not in ('god', 'adm') then
    raise exception 'Só o administrador da empresa cria a biblioteca de equipes' using errcode = '42501';
  end if;
  perform set_config('infrawork.criando_biblioteca', '1', true);
  insert into public.obras (empresa_id, nome, codigo, ativa, modalidade)
  values (_empresa_id, 'Biblioteca de equipes', 'BIBLIOTECA', false, 'biblioteca')
  on conflict do nothing
  returning id into v_id;
  perform set_config('infrawork.criando_biblioteca', '', true);
  if v_id is null then
    select id into v_id from public.obras where empresa_id = _empresa_id and modalidade = 'biblioteca';
  end if;
  if v_id is null then
    raise exception 'Já existe uma obra com o código BIBLIOTECA nesta empresa: troque o código dela para criar a biblioteca';
  end if;
  return v_id;
end $function$;
comment on function public.biblioteca_da_empresa(uuid, boolean) is
  'Id da biblioteca de equipes da empresa; com _criar, o administrador cria na primeira vez.';

-- Leitura: engenheiro e apoio da empresa também veem a biblioteca (adm e god já viam). Cliente e apontador, não.
CREATE OR REPLACE FUNCTION public.pode_ver_obra(_obra_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  select coalesce((
    public.auth_role() = 'god'
        or (public.auth_role() = 'adm' and public.obra_empresa(_obra_id) = public.auth_empresa_id())
        or (public.auth_role() in ('engenheiro', 'cliente') and public.has_obra_permissao(_obra_id, auth.uid()))
        or (public.auth_role() = 'apoio' and public.has_obra_permissao(_obra_id, public.auth_engenheiro_id()))
        or (public.auth_role() in ('engenheiro', 'apoio') and exists (
              select 1 from public.obras b
               where b.id = _obra_id and b.modalidade = 'biblioteca' and b.empresa_id = public.auth_empresa_id()))
  ), false)
$$;

drop policy if exists obras_biblioteca_select on public.obras;
create policy obras_biblioteca_select on public.obras for select to authenticated
  using (modalidade = 'biblioteca' and empresa_id = public.auth_empresa_id()
         and public.auth_role() in ('engenheiro'::public.role_enum, 'apoio'::public.role_enum));

-- App de campo: a biblioteca não é obra de lançar
CREATE OR REPLACE FUNCTION public.campo_obras() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'codigo', o.codigo, 'nome', o.nome, 'empresa_id', o.empresa_id, 'status', o.status)
           order by o.codigo), '[]'::jsonb)
    from public.obras o
   where auth.uid() is not null and o.modalidade <> 'biblioteca' and public.pode_lancar_producao(o.id)
$$;
