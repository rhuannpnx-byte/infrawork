-- Fase 7 das demandas comerciais:
--   - a planilha de importação de recursos aceita o preço da mão de obra pelo salário (salário, horas normais, extras
--     a 50% e a 100% e encargos). A planilha calcula o preço com a mesma conta da tela
--     (web/src/features/orcamento/lib/salario.ts) e manda a memória junto; a importação guarda a memória no preço
--     (recurso_preco.memoria, 0117), como faz "Calcular pelo salário";
--   - o item novo do aditivo tem o código do órgão (SICRO, SINAPI…), que vai para o item da planilha ao aplicar.

-- 1. Preço vigente da importação, agora com a memória. Mesmo preço com outra memória vira um preço novo (a conta
--    mudou); mesmo preço sem memória mantém o que está. As chamadas antigas (3 argumentos) continuam valendo.
drop function if exists public.imp_definir_preco_vigente(uuid, numeric, text);
create or replace function public.imp_definir_preco_vigente(
  _recurso_id uuid,
  _preco numeric,
  _origem text,
  _memoria jsonb default null
)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  atual numeric;
  memoria_atual jsonb;
  novo_id uuid;
begin
  if _preco is null then return false; end if;
  atual := public.preco_vigente_recurso(_recurso_id);
  if atual is not null and atual = _preco then
    if _memoria is null then return false; end if;
    select memoria into memoria_atual from public.recurso_preco
     where recurso_id = _recurso_id and is_vigente = true
     limit 1;
    if memoria_atual is not distinct from _memoria then return false; end if;
  end if;
  update public.recurso_preco set is_vigente = false
   where recurso_id = _recurso_id and is_vigente = true;
  insert into public.recurso_preco (recurso_id, custo_unitario, vigencia_inicio, origem, is_vigente, criado_por, memoria)
  values (_recurso_id, _preco, current_date, coalesce(_origem, 'importacao_modelo'), true, auth.uid(), _memoria)
  returning id into novo_id;
  return true;
end
$function$;
-- só outras funções do banco chamam (importar_recursos, importar_composicoes, indireto_grade_salvar)
revoke execute on function public.imp_definir_preco_vigente(uuid, numeric, text, jsonb) from public, anon, authenticated;

-- 2. importar_recursos lê a memória da linha (só Mão de obra, com o preço calculado) e a grava com o preço.
create or replace function public.importar_recursos(_obra_id uuid, _linhas jsonb, _opcoes jsonb DEFAULT '{}'::jsonb)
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
        if v_preco is not null and public.imp_definir_preco_vigente(v_id, v_preco, 'importacao_modelo', v_memoria) then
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
           and public.imp_definir_preco_vigente(v_id, v_preco, 'importacao_modelo', v_memoria) then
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
$function$;

-- 3. Código do órgão no item novo do aditivo (a mesma regra de item_orcamentario.codigo_referencia, 0117).
alter table public.orcamento_aditivo_item add column if not exists codigo_referencia text;
alter table public.orcamento_aditivo_item drop constraint if exists chk_aditivo_item_codigo_referencia;
alter table public.orcamento_aditivo_item
  add constraint chk_aditivo_item_codigo_referencia
  check (codigo_referencia is null or (length(codigo_referencia) between 1 and 40));
comment on column public.orcamento_aditivo_item.codigo_referencia is
  'Item novo: código do serviço na tabela do órgão (SICRO, SINAPI…), copiado para o item da planilha ao aplicar.';

-- 4. aplicar_aditivo leva o código do órgão para o item novo da planilha.
create or replace function public.aplicar_aditivo(_aditivo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  a record; it record; dst jsonb;
  v_rec record; v_parent uuid; prefixo text; v_tipo text; v_receita uuid;
  v_grupo uuid; v_crit text; v_compoe boolean; v_valor numeric;
  venda0 numeric; venda1 numeric; viol text;
  n_qtd int := 0; n_exc int := 0; n_novo int := 0; n_serv int := 0;
begin
  select * into a from public.orcamento_aditivo where id = _aditivo_id for update;
  if a.id is null then raise exception 'Aditivo não encontrado'; end if;
  if not public.pode_editar_orcamento(a.obra_id) then raise exception 'Sem permissão'; end if;
  if a.status = 'aplicado' then raise exception 'Aditivo % já aplicado', a.numero; end if;
  if a.data is null then raise exception 'Informe a data do aditivo'; end if;
  if exists (select 1 from public.orcamento_aditivo
              where obra_id = a.obra_id and status = 'aplicado' and data > a.data) then
    raise exception 'A data do aditivo não pode ser anterior à de um aditivo já aplicado';
  end if;
  if not exists (select 1 from public.orcamento_aditivo_item where aditivo_id = a.id) then
    raise exception 'Aditivo sem itens';
  end if;

  perform pg_advisory_xact_lock(hashtext('orc:' || a.obra_id::text));
  perform set_config('infrawork.via_aditivo', '1', true);

  -- Planilha Inicial (1º aditivo)
  if not exists (select 1 from public.orcamento_planilha_inicial where obra_id = a.obra_id) then
    perform public.recalcular_orcamento(a.obra_id);
    insert into public.orcamento_planilha_inicial (obra_id, aditivo_id, snapshot)
    values (a.obra_id, a.id, public.snapshot_orcamento_atual(a.obra_id));
  end if;

  select coalesce(sum(venda_total_calc), 0) into venda0
    from public.item_orcamentario
   where obra_id = a.obra_id and parent_id is null and tipo <> 'servico_grupo';

  for it in select * from public.orcamento_aditivo_item where aditivo_id = a.id order by ordem, created_at
  loop
    if it.tipo = 'quantidade' then
      select id, tipo, quantidade into v_rec from public.item_orcamentario
       where obra_id = a.obra_id and id = it.receita_id;
      if v_rec.id is null or v_rec.tipo <> 'receita' then
        raise exception 'Item % não é uma receita da planilha', it.codigo;
      end if;
      if it.quantidade_nova is null or it.quantidade_nova <= 0 then
        raise exception 'Item %: quantidade nova deve ser > 0 (para retirar o item use exclusão)', it.codigo;
      end if;
      update public.orcamento_aditivo_item set quantidade_antes = v_rec.quantidade where id = it.id;
      update public.item_orcamentario set quantidade = it.quantidade_nova where id = v_rec.id;
      n_qtd := n_qtd + 1;

    elsif it.tipo = 'exclusao' then
      select id, tipo, quantidade into v_rec from public.item_orcamentario
       where obra_id = a.obra_id and id = it.receita_id;
      if v_rec.id is null then raise exception 'Item % não encontrado', it.codigo; end if;
      if v_rec.tipo = 'etapa' and exists (select 1 from public.item_orcamentario where parent_id = v_rec.id) then
        raise exception 'Etapa % tem itens — exclua os itens antes', it.codigo;
      end if;
      update public.orcamento_aditivo_item set quantidade_antes = v_rec.quantidade where id = it.id;
      delete from public.item_orcamentario where id = v_rec.id;  -- trigger recusa receita alocada
      n_exc := n_exc + 1;

    else -- novo
      if it.codigo is null or it.codigo !~ '^[0-9]+(\.[0-9]+)*$' then
        raise exception 'Código inválido no item novo: %', coalesce(it.codigo, '(vazio)');
      end if;
      if exists (select 1 from public.item_orcamentario where obra_id = a.obra_id and codigo = it.codigo) then
        raise exception 'Código % já existe na planilha', it.codigo;
      end if;
      v_tipo := case when it.unidade is null and it.quantidade_nova is null then 'etapa' else 'receita' end;
      if v_tipo = 'receita' and (it.quantidade_nova is null or it.quantidade_nova <= 0
                                 or it.venda_unitaria is null or it.unidade is null) then
        raise exception 'Item novo %: informe unidade, quantidade (> 0) e preço', it.codigo;
      end if;
      v_parent := null;
      if position('.' in it.codigo) > 0 then
        prefixo := left(it.codigo, length(it.codigo) - position('.' in reverse(it.codigo)));
        select id into v_parent from public.item_orcamentario
         where obra_id = a.obra_id and codigo = prefixo and tipo = 'etapa';
      end if;
      insert into public.item_orcamentario
        (obra_id, parent_id, codigo, descricao, tipo, unidade, quantidade, venda_unitaria, aditivo_id,
         codigo_referencia)
      values (a.obra_id, v_parent, it.codigo, coalesce(nullif(trim(it.descricao), ''), it.codigo), v_tipo,
              case when v_tipo = 'receita' then it.unidade end,
              case when v_tipo = 'receita' then it.quantidade_nova end,
              case when v_tipo = 'receita' then it.venda_unitaria end, a.id,
              nullif(trim(it.codigo_referencia), ''))
      returning id into v_receita;
      update public.orcamento_aditivo_item set receita_id = v_receita where id = it.id;
      n_novo := n_novo + 1;

      -- alocação opcional do item novo
      if v_tipo = 'receita' and it.alocacao is not null
         and jsonb_array_length(coalesce(it.alocacao->'destinos', '[]'::jsonb)) > 0 then
        v_crit := coalesce(nullif(it.alocacao->>'criterio', ''), 'percentual');
        v_compoe := coalesce((it.alocacao->>'compoe')::boolean, false);
        for dst in select d.value from jsonb_array_elements(it.alocacao->'destinos') d loop
          v_grupo := nullif(dst->>'grupo_id', '')::uuid;
          if v_grupo is null then
            select id into v_grupo from public.item_orcamentario
             where obra_id = a.obra_id and tipo = 'servico_grupo'
               and lower(trim(descricao)) = lower(trim(dst->>'servico'))
             order by codigo limit 1;
          end if;
          if v_grupo is null then
            if coalesce(trim(dst->>'servico'), '') = '' then raise exception 'Destino sem serviço'; end if;
            insert into public.item_orcamentario (obra_id, codigo, descricao, tipo, qtd_ref_modo, quantidade_referencia)
            values (a.obra_id, null, trim(dst->>'servico'), 'servico_grupo',
                    case when v_compoe then 'heranca' else 'manual' end,
                    case when v_compoe then 0 else 1 end)
            returning id into v_grupo;
            update public.item_orcamentario
               set unidade_referencia = case when v_compoe then it.unidade else 'vb' end
             where id = v_grupo;
            n_serv := n_serv + 1;
          end if;
          v_valor := case when v_crit = 'venda' then null else coalesce(nullif(dst->>'valor', '')::numeric, 100) end;
          insert into public.item_orc_alocacao (obra_id, grupo_id, receita_id, criterio, valor, compoe_qtd)
          values (a.obra_id, v_grupo, v_receita, v_crit, v_valor, v_compoe);
        end loop;
        perform public.fn_item_orc_aloc_sync_modo(a.obra_id);
      end if;
    end if;
  end loop;

  perform public.recalcular_orcamento(a.obra_id);

  -- supressão: serviço não pode ficar abaixo do já executado
  select string_agg(format('%s (%s < executado %s)', g.descricao,
                           round(g.quantidade_referencia, 2), round(ex.executado, 2)), '; ')
    into viol
    from public.item_orcamentario g
    join (select item_orcamentario_id, sum(quantidade * coalesce(fator_conversao, 1)) as executado
            from public.acompanhamento_producao
           where obra_id = a.obra_id and item_orcamentario_id is not null
           group by item_orcamentario_id) ex on ex.item_orcamentario_id = g.id
   where g.obra_id = a.obra_id and g.tipo = 'servico_grupo' and g.qtd_ref_modo <> 'manual'
     and g.quantidade_referencia + 0.0001 < ex.executado;
  if viol is not null then
    raise exception 'Supressão abaixo do executado: %', viol;
  end if;

  select coalesce(sum(venda_total_calc), 0) into venda1
    from public.item_orcamentario
   where obra_id = a.obra_id and parent_id is null and tipo <> 'servico_grupo';

  update public.orcamento_aditivo
     set status = 'aplicado', aplicado_em = now(), aplicado_por = auth.uid(),
         venda_antes = venda0, venda_depois = venda1
   where id = a.id;

  perform set_config('infrawork.via_aditivo', '', true);
  return jsonb_build_object('ok', true, 'numero', a.numero,
    'quantidades', n_qtd, 'exclusoes', n_exc, 'novos', n_novo, 'servicos_criados', n_serv,
    'venda_antes', venda0, 'venda_depois', venda1);
end $function$;
