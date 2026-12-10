-- 0110: demandas sem atribuição.
-- A planilha do cliente (e a demanda avulsa) pode entrar sem equipe: o item fica aguardando a atribuição no escritório
-- e só aparece no app depois de ganhar a equipe. Com equipe, o item leva o serviço (do pacote do tipo dela), como na
-- 0108. A regra sai do fn_demanda_gravar e vai para o gatilho do item, que vale para todo caminho de gravação.
-- Substitui: fn_demanda_gravar, fn_demanda_item_antes e campo_demandas (versões da 0108).

CREATE OR REPLACE FUNCTION public.fn_demanda_gravar(_obra_id uuid, _d jsonb, _importacao_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid := nullif(_d->>'id', '')::uuid;
  v_tipo uuid;
  v_tipo_nome text;
  v_ativo boolean;
  v_numero text;
  v_rotulo text;
  v_outra uuid;
  v_atual record;
  it jsonb;
  n bigint;
  v_ord integer;
  v_item uuid;
  v_sit text;
  v_trecho uuid;
  v_pos boolean;
  v_pi numeric;
  v_pf numeric;
  v_kmi numeric;
  v_kmf numeric;
  v_km_texto text;
  f jsonb;
  v_msg text;
  v_code text;
  v_lados text[];
  v_srv uuid;
  v_tem_srv boolean;
begin
  if jsonb_typeof(_d) is distinct from 'object' then
    raise exception 'Mande a demanda como um objeto { tipo_id ou tipo, numero, …, itens }';
  end if;
  -- o tipo, pelo id ou pelo nome curto
  v_tipo := nullif(_d->>'tipo_id', '')::uuid;
  if v_tipo is null and nullif(btrim(_d->>'tipo'), '') is not null then
    select id into v_tipo from public.obra_demanda_tipo
     where obra_id = _obra_id and lower(nome) = lower(btrim(_d->>'tipo'));
    if v_tipo is null then
      raise exception 'Tipo de demanda "%" não cadastrado nesta obra', btrim(_d->>'tipo');
    end if;
  end if;
  if v_tipo is not null then
    select nome, ativo into v_tipo_nome, v_ativo from public.obra_demanda_tipo where id = v_tipo and obra_id = _obra_id;
    if v_tipo_nome is null then raise exception 'Tipo de demanda de outra obra'; end if;
  end if;
  v_numero := nullif(btrim(_d->>'numero'), '');

  if v_id is null then
    if v_tipo is null then raise exception 'Informe o tipo da demanda (tipo_id ou o nome do tipo)'; end if;
    if not v_ativo then raise exception 'O tipo de demanda "%" está desativado', v_tipo_nome; end if;
    -- a demanda avulsa ganha o número da obra (AAAA-NNNN); a importada traz o do cliente
    if v_numero is null then
      if _importacao_id is not null then raise exception 'Informe o número da demanda'; end if;
      v_numero := public.fn_demanda_proximo_numero(_obra_id,
                    coalesce(public.fn_demanda_momento(_d->>'recebida_em', false), now()));
    end if;
    if exists (select 1 from public.demanda where obra_id = _obra_id and tipo_id = v_tipo and numero = v_numero) then
      raise exception 'Já existe a demanda % % nesta obra', v_tipo_nome, v_numero;
    end if;
    insert into public.demanda (obra_id, tipo_id, numero, descricao, origem, recebida_em, prazo_em, importacao_id, arquivo_nome)
    values (_obra_id, v_tipo, v_numero, _d->>'descricao', _d->>'origem',
            coalesce(public.fn_demanda_momento(_d->>'recebida_em', false), now()),
            public.fn_demanda_momento(_d->>'prazo_em', true), _importacao_id, _d->>'arquivo_nome')
    returning id into v_id;
  else
    select id, tipo_id, numero into v_atual from public.demanda where id = v_id and obra_id = _obra_id;
    if v_atual.id is null then raise exception 'Demanda não encontrada nesta obra'; end if;
    if _d ? 'numero' and v_numero is null then raise exception 'O número da demanda não pode ficar vazio'; end if;
    if coalesce(v_tipo, v_atual.tipo_id) <> v_atual.tipo_id or coalesce(v_numero, v_atual.numero) <> v_atual.numero then
      select id into v_outra from public.demanda
       where obra_id = _obra_id and tipo_id = coalesce(v_tipo, v_atual.tipo_id)
         and numero = coalesce(v_numero, v_atual.numero) and id <> v_id;
      if v_outra is not null then
        raise exception 'Já existe a demanda % % nesta obra',
          (select nome from public.obra_demanda_tipo where id = coalesce(v_tipo, v_atual.tipo_id)),
          coalesce(v_numero, v_atual.numero);
      end if;
    end if;
    update public.demanda set
      tipo_id = coalesce(v_tipo, tipo_id),
      numero = coalesce(v_numero, numero),
      descricao = case when _d ? 'descricao' then _d->>'descricao' else descricao end,
      origem = case when _d ? 'origem' then _d->>'origem' else origem end,
      recebida_em = case when _d ? 'recebida_em'
                         then coalesce(public.fn_demanda_momento(_d->>'recebida_em', false), recebida_em) else recebida_em end,
      prazo_em = case when _d ? 'prazo_em' then public.fn_demanda_momento(_d->>'prazo_em', true) else prazo_em end,
      arquivo_nome = case when _d ? 'arquivo_nome' then _d->>'arquivo_nome' else arquivo_nome end
     where id = v_id;
  end if;
  select dt.nome || ' ' || d.numero into v_rotulo
    from public.demanda d join public.obra_demanda_tipo dt on dt.id = d.tipo_id where d.id = v_id;

  -- itens: com id alteram, sem id criam, remover: true exclui (só o que não tem atendimento)
  if _d ? 'itens' and _d->'itens' <> 'null'::jsonb then
    if jsonb_typeof(_d->'itens') <> 'array' then raise exception 'itens deve ser a lista dos itens da demanda'; end if;
    if jsonb_array_length(_d->'itens') > 2000 then raise exception 'Até 2.000 itens por demanda'; end if;
    select coalesce(max(ordem), 0) into v_ord from public.demanda_item where demanda_id = v_id;
    for it, n in select e.v, e.ord from jsonb_array_elements(_d->'itens') with ordinality as e(v, ord) loop
      begin
        if jsonb_typeof(it) <> 'object' then raise exception 'cada item é um objeto'; end if;
        v_item := nullif(it->>'id', '')::uuid;
        if coalesce((it->>'remover')::boolean, false) then
          if v_item is null then raise exception 'para remover, informe o id do item'; end if;
          select situacao into v_sit from public.demanda_item where id = v_item and demanda_id = v_id;
          if v_sit is null then raise exception 'item não encontrado nesta demanda'; end if;
          if v_sit in ('em_atendimento', 'atendido')
             or exists (select 1 from public.acompanhamento_producao where demanda_item_id = v_item) then
            raise exception 'o item já tem atendimento: cancele-o em vez de excluir';
          end if;
          delete from public.demanda_item where id = v_item;
          continue;
        end if;
        if nullif(it->>'situacao', '') is not null
           and it->>'situacao' not in ('aberto', 'em_atendimento', 'atendido', 'cancelado') then
          raise exception 'situação inválida: % (use aberto, em_atendimento, atendido ou cancelado)', it->>'situacao';
        end if;

        -- posição: em metros internos ou pelo km na unidade do local
        v_trecho := case when it ? 'trecho_id' then nullif(it->>'trecho_id', '')::uuid
                         when v_item is not null then (select trecho_id from public.demanda_item where id = v_item) end;
        v_pi := nullif(it->>'posicao_inicio_m', '')::numeric;
        v_pf := nullif(it->>'posicao_fim_m', '')::numeric;
        v_kmi := nullif(it->>'km_inicial', '')::numeric;
        v_kmf := nullif(it->>'km_final', '')::numeric;
        v_pos := it ? 'posicao_inicio_m' or it ? 'posicao_fim_m' or v_kmi is not null;
        if v_pi is null and v_pf is null and v_kmi is not null and v_trecho is not null then
          v_pi := public.fn_trecho_posicao_km(v_trecho, v_kmi);
          v_pf := public.fn_trecho_posicao_km(v_trecho, v_kmf);
        end if;
        -- lados (lista ou texto, códigos ou os nomes do local) e o serviço do item
        v_lados := null;
        if it ? 'lados' and it->'lados' <> 'null'::jsonb then
          v_lados := public.fn_lados_do_texto(v_trecho, it->'lados');
        elsif it ? 'lado' then
          v_lados := public.fn_lados_do_texto(v_trecho, coalesce(it->'lado', 'null'::jsonb));
        end if;
        v_tem_srv := it ? 'item_orcamentario_id' or it ? 'servico_id';
        v_srv := nullif(coalesce(it->>'item_orcamentario_id', it->>'servico_id'), '')::uuid;
        v_km_texto := case when it ? 'km_texto' then it->>'km_texto'
                           when v_kmi is not null then replace(trim_scale(v_kmi)::text, '.', ',')
                                || coalesce(' a ' || replace(trim_scale(v_kmf)::text, '.', ','), '') end;

        if v_item is null then
          v_ord := v_ord + 1;
          insert into public.demanda_item
            (demanda_id, obra_id, ordem, grupo, equipe_id, frente_id, trecho_id, lados, item_orcamentario_id,
             posicao_inicio_m, posicao_fim_m,
             local_texto, lado_texto, km_texto, elemento, acao, detalhe, extras, prazo_em, situacao, atendido_em,
             obs_atendimento)
          values
            (v_id, _obra_id, coalesce(nullif(it->>'ordem', '')::integer, v_ord), it->>'grupo',
             nullif(it->>'equipe_id', '')::uuid, nullif(it->>'frente_id', '')::uuid, v_trecho, coalesce(v_lados, '{}'),
             v_srv,
             v_pi, v_pf, it->>'local_texto', it->>'lado_texto', v_km_texto, it->>'elemento', it->>'acao',
             it->>'detalhe', case when jsonb_typeof(it->'extras') = 'object' then it->'extras' end,
             public.fn_demanda_momento(it->>'prazo_em', true), coalesce(nullif(it->>'situacao', ''), 'aberto'),
             nullif(it->>'atendido_em', '')::timestamptz, it->>'obs_atendimento')
          returning id into v_item;
        else
          update public.demanda_item set
            ordem = case when it ? 'ordem' then coalesce(nullif(it->>'ordem', '')::integer, ordem) else ordem end,
            grupo = case when it ? 'grupo' then it->>'grupo' else grupo end,
            equipe_id = case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid else equipe_id end,
            frente_id = case when it ? 'frente_id' then nullif(it->>'frente_id', '')::uuid else frente_id end,
            trecho_id = v_trecho,
            lados = coalesce(v_lados, lados),
            item_orcamentario_id = case when v_tem_srv then v_srv else item_orcamentario_id end,
            posicao_inicio_m = case when v_pos then v_pi else posicao_inicio_m end,
            posicao_fim_m = case when v_pos then v_pf else posicao_fim_m end,
            local_texto = case when it ? 'local_texto' then it->>'local_texto' else local_texto end,
            lado_texto = case when it ? 'lado_texto' then it->>'lado_texto' else lado_texto end,
            km_texto = case when it ? 'km_texto' or v_kmi is not null then v_km_texto else km_texto end,
            elemento = case when it ? 'elemento' then it->>'elemento' else elemento end,
            acao = case when it ? 'acao' then it->>'acao' else acao end,
            detalhe = case when it ? 'detalhe' then it->>'detalhe' else detalhe end,
            extras = case when it ? 'extras' then case when jsonb_typeof(it->'extras') = 'object' then it->'extras' end
                          else extras end,
            prazo_em = case when it ? 'prazo_em' then public.fn_demanda_momento(it->>'prazo_em', true) else prazo_em end,
            situacao = case when nullif(it->>'situacao', '') is not null then it->>'situacao' else situacao end,
            atendido_em = case when nullif(it->>'atendido_em', '') is not null
                               then (it->>'atendido_em')::timestamptz else atendido_em end,
            obs_atendimento = case when it ? 'obs_atendimento' then it->>'obs_atendimento' else obs_atendimento end
           where id = v_item and demanda_id = v_id;
          if not found then raise exception 'item não encontrado nesta demanda'; end if;
        end if;

        -- fotos do pedido (evidências) e, no pedido que já veio respondido, as da correção
        if jsonb_typeof(it->'evidencias') = 'array' then
          for f in select * from jsonb_array_elements(it->'evidencias') loop
            perform public.fn_demanda_foto_inserir(v_item, f, 'evidencia');
          end loop;
        end if;
        if jsonb_typeof(it->'correcoes') = 'array' then
          for f in select * from jsonb_array_elements(it->'correcoes') loop
            perform public.fn_demanda_foto_inserir(v_item, f, 'correcao');
          end loop;
        end if;
      exception when others then
        get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
        raise exception using message = format('%s, item %s: %s', v_rotulo, n, v_msg), errcode = v_code;
      end;
    end loop;
  end if;
  return v_id;
end
$function$;

CREATE OR REPLACE FUNCTION public.fn_demanda_item_antes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obra uuid;
  tr record;
  v_cascata boolean;
  v_em timestamptz;
  v_por uuid;
  v_tmp numeric;
  v_l text;
  v_srv record;
begin
  if tg_op = 'INSERT' or new.demanda_id is distinct from old.demanda_id then
    select obra_id into v_obra from public.demanda where id = new.demanda_id;
    if v_obra is null then raise exception 'Demanda inexistente'; end if;
    if tg_op = 'UPDATE' and v_obra <> old.obra_id then raise exception 'O item não muda de obra'; end if;
    new.obra_id := v_obra;
  elsif new.obra_id is distinct from old.obra_id then
    raise exception 'O item não muda de obra';
  end if;

  new.grupo := nullif(btrim(new.grupo), '');
  new.local_texto := nullif(btrim(new.local_texto), '');
  new.lado_texto := nullif(btrim(new.lado_texto), '');
  new.km_texto := nullif(btrim(new.km_texto), '');
  new.elemento := nullif(btrim(new.elemento), '');
  new.acao := nullif(btrim(new.acao), '');
  new.detalhe := nullif(btrim(new.detalhe), '');
  new.obs_atendimento := nullif(btrim(new.obs_atendimento), '');
  new.lado := nullif(upper(btrim(new.lado)), '');
  -- lados: a lista manda; quem grava só o lado (o formato antigo) passa a lista com aquele lado
  if tg_op = 'UPDATE' and new.lados is not distinct from old.lados and new.lado is distinct from old.lado then
    new.lados := case when new.lado is null then '{}'::text[] else array[new.lado] end;
  elsif tg_op = 'INSERT' and cardinality(coalesce(new.lados, '{}')) = 0 and new.lado is not null then
    new.lados := array[new.lado];
  end if;
  select l into v_l from (select upper(btrim(x)) as l from unnest(new.lados) x where nullif(btrim(x), '') is not null) s
   where l not in ('LD', 'CC', 'LE') limit 1;
  if v_l is not null then raise exception 'Lado inválido: % (use LD, CC ou LE)', v_l; end if;
  select coalesce(array_agg(l order by array_position(array['LD', 'CC', 'LE'], l)), '{}') into new.lados
    from (select distinct upper(btrim(x)) as l from unnest(new.lados) x where nullif(btrim(x), '') is not null) s;
  new.lado := case when cardinality(new.lados) = 1 then new.lados[1] end;
  if new.extras = '{}'::jsonb then new.extras := null; end if;

  if new.equipe_id is not null and (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id)
     and not exists (select 1 from public.equipe e where e.id = new.equipe_id and e.obra_id = new.obra_id) then
    raise exception 'Equipe de outra obra';
  end if;
  if new.frente_id is not null and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id)
     and not exists (select 1 from public.obra_frente f where f.id = new.frente_id and f.obra_id = new.obra_id) then
    raise exception 'Frente de outra obra';
  end if;

  if tg_op = 'INSERT' or new.trecho_id is distinct from old.trecho_id
     or new.posicao_inicio_m is distinct from old.posicao_inicio_m
     or new.posicao_fim_m is distinct from old.posicao_fim_m
     or new.lados is distinct from old.lados then
    if new.trecho_id is null then
      new.posicao_inicio_m := null;
      new.posicao_fim_m := null;
      v_cascata := tg_op = 'UPDATE' and old.trecho_id is not null
                   and not exists (select 1 from public.obra_trecho t where t.id = old.trecho_id);
      if v_cascata then
        new.lado := null;
        new.lados := '{}';
      elsif cardinality(new.lados) > 0 then
        raise exception 'Informe o local do item para dizer o lado';
      end if;
    else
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
        if new.posicao_fim_m is not null and new.posicao_inicio_m > new.posicao_fim_m then
          v_tmp := new.posicao_inicio_m;
          new.posicao_inicio_m := new.posicao_fim_m;
          new.posicao_fim_m := v_tmp;
        end if;
        if new.posicao_inicio_m < -0.005
           or coalesce(new.posicao_fim_m, new.posicao_inicio_m) > tr.comprimento_m + 0.005 then
          raise exception 'Posição fora do local "%" (0 a % m)', tr.nome, round(tr.comprimento_m, 2);
        end if;
      end if;
      foreach v_l in array new.lados loop
        if tr.lado_rotulos is null or not (tr.lado_rotulos ? v_l) then
          raise exception 'O local "%" não tem o lado %', tr.nome, v_l;
        end if;
      end loop;
    end if;
  end if;

  -- serviço: da obra e, quando a equipe tem tipo com pacote, do pacote do tipo
  if new.item_orcamentario_id is not null
     and (tg_op = 'INSERT' or new.item_orcamentario_id is distinct from old.item_orcamentario_id
          or new.frente_id is distinct from old.frente_id) then
    select io.obra_id, io.descricao into v_srv from public.item_orcamentario io where io.id = new.item_orcamentario_id;
    if v_srv.obra_id is distinct from new.obra_id then raise exception 'Serviço de outra obra'; end if;
    if new.frente_id is not null
       and exists (select 1 from public.obra_frente_servico s where s.frente_id = new.frente_id)
       and not exists (select 1 from public.obra_frente_servico s
                        where s.frente_id = new.frente_id and s.item_orcamentario_id = new.item_orcamentario_id) then
      raise exception 'O serviço "%" não está no pacote do tipo "%" (a equipe do item lança só os serviços do tipo dela)',
        v_srv.descricao, (select nome from public.obra_frente where id = new.frente_id);
    end if;
  end if;
  -- organograma: o item pode ficar sem equipe (aguarda a atribuição e não vai para o app); com equipe, leva o serviço
  -- que ela lança. Quem já está atendendo não perde a equipe pelo escritório.
  if (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id
      or new.item_orcamentario_id is distinct from old.item_orcamentario_id)
     and public.fn_obra_tem_organograma(new.obra_id) then
    if new.equipe_id is not null and new.item_orcamentario_id is null then
      raise exception 'escolha o serviço do item (o item atribuído a uma equipe leva o serviço que ela lança)';
    end if;
    if tg_op = 'UPDATE' and new.equipe_id is null and old.equipe_id is not null and new.situacao = 'em_atendimento' then
      raise exception 'o item está em atendimento pela equipe: conclua ou reabra antes de tirar a equipe';
    end if;
  end if;
  -- atendimento: o banco grava quando e quem na mudança da situação (o que quem chama mandou vale)
  if tg_op = 'INSERT' or new.situacao is distinct from old.situacao then
    v_em := case when tg_op = 'INSERT' then new.atendido_em
                 when new.atendido_em is distinct from old.atendido_em then new.atendido_em end;
    v_por := case when tg_op = 'INSERT' then new.atendido_por
                  when new.atendido_por is distinct from old.atendido_por then new.atendido_por end;
    if new.situacao = 'aberto' then
      new.atendido_em := null;
      new.atendido_por := null;
    elsif new.situacao = 'em_atendimento' then
      new.atendido_em := null;
      new.atendido_por := coalesce(v_por, auth.uid());
    else
      new.atendido_em := coalesce(v_em, now());
      new.atendido_por := coalesce(v_por, auth.uid());
    end if;
  elsif new.situacao = 'aberto' then
    new.atendido_em := null;
    new.atendido_por := null;
  elsif new.situacao = 'em_atendimento' then
    new.atendido_em := null;
  end if;
  if new.atendido_em > now() + interval '10 minutes' then
    raise exception 'A data do atendimento está no futuro';
  end if;

  new.updated_at := now();
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.campo_demandas(_obra_id uuid, _versao text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v jsonb;
  v_versao text;
  v_eqs uuid[];
  v_org boolean;
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes(_obra_id);
  v_org := public.fn_obra_tem_organograma(_obra_id);
  with it as (
    select i.*, d.numero, d.tipo_id, d.descricao as demanda_descricao, d.origem, d.recebida_em,
           dt.nome as tipo_nome,
           coalesce(i.prazo_em, d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas)) as prazo_efetivo
      from public.demanda_item i
      join public.demanda d on d.id = i.demanda_id
      join public.obra_demanda_tipo dt on dt.id = d.tipo_id
     where i.obra_id = _obra_id
       and (i.situacao in ('aberto', 'em_atendimento') or i.atendido_em >= now() - interval '7 days')
       and (v_eqs is null or i.equipe_id = any(v_eqs))
       -- no organograma, o item sem equipe ainda não foi distribuído: não aparece no app
       and (i.equipe_id is not null or not v_org)
  )
  select jsonb_build_object(
    'tipos', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'nome', t.nome, 'descricao', t.descricao,
                                          'prazo_horas', t.prazo_horas) order by t.ordem, t.nome)
        from public.obra_demanda_tipo t where t.obra_id = _obra_id and t.ativo), '[]'::jsonb),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', it.id, 'demanda_id', it.demanda_id, 'tipo_id', it.tipo_id, 'tipo', it.tipo_nome,
               'numero', it.numero, 'demanda_descricao', it.demanda_descricao, 'origem', it.origem,
               'recebida_em', it.recebida_em, 'prazo_em', it.prazo_efetivo, 'ordem', it.ordem, 'grupo', it.grupo,
               'equipe_id', it.equipe_id, 'equipe_nome', e.nome, 'frente_id', it.frente_id, 'frente_nome', fr.nome,
               'trecho_id', it.trecho_id, 'trecho_nome', t.nome, 'lado', it.lado,
               'lado_rotulo', public.fn_lados_rotulo(it.lados, t.lado_rotulos), 'lados', to_jsonb(it.lados),
               'item_orcamentario_id', it.item_orcamentario_id, 'servico_nome', io.descricao,
               'posicao_inicio_m', it.posicao_inicio_m,
               'posicao_fim_m', it.posicao_fim_m, 'local_texto', it.local_texto, 'lado_texto', it.lado_texto,
               'km_texto', it.km_texto, 'elemento', it.elemento, 'acao', it.acao, 'detalhe', it.detalhe,
               'extras', it.extras, 'situacao', it.situacao, 'atendido_em', it.atendido_em,
               'atendido_por', it.atendido_por, 'atendido_por_nome', pr.nome, 'obs_atendimento', it.obs_atendimento,
               'app_uuid', it.app_uuid,
               'evidencias', coalesce((
                 select jsonb_agg(jsonb_build_object('id', ft.id, 'storage_key', ft.storage_key, 'mime', ft.mime,
                                                     'width', ft.width, 'height', ft.height, 'size_bytes', ft.size_bytes)
                                  order by ft.created_at, ft.id)
                   from public.acompanhamento_foto ft
                  where ft.demanda_item_id = it.id and ft.papel = 'evidencia' and ft.excluida_em is null), '[]'::jsonb),
               'correcoes', coalesce((
                 select jsonb_agg(jsonb_build_object('id', ft.id, 'storage_key', ft.storage_key, 'app_uuid', ft.app_uuid,
                                                     'captured_at', ft.captured_at, 'enviado_por', ft.enviado_por)
                                  order by ft.created_at, ft.id)
                   from public.acompanhamento_foto ft
                  where ft.demanda_item_id = it.id and ft.papel = 'correcao' and ft.excluida_em is null), '[]'::jsonb),
               'producoes', coalesce((
                 select jsonb_agg(jsonb_build_object('id', ap.id, 'app_uuid', ap.app_uuid, 'data', ap.data,
                                                     'servico_nome', ap.servico_nome, 'quantidade', ap.quantidade,
                                                     'unidade', ap.unidade)
                                  order by ap.data, ap.id)
                   from public.acompanhamento_producao ap where ap.demanda_item_id = it.id), '[]'::jsonb))
             order by it.prazo_efetivo nulls last, it.numero, it.ordem, it.id)
        from it
        left join public.equipe e on e.id = it.equipe_id
        left join public.obra_frente fr on fr.id = it.frente_id
        left join public.obra_trecho t on t.id = it.trecho_id
        left join public.profiles pr on pr.id = it.atendido_por
        left join public.item_orcamentario io on io.id = it.item_orcamentario_id), '[]'::jsonb)
  ) into v;
  v_versao := md5(v::text);
  if _versao is not null and _versao = v_versao then
    return jsonb_build_object('versao', v_versao, 'sem_mudanca', true);
  end if;
  return v || jsonb_build_object('versao', v_versao, 'sem_mudanca', false, 'gerado_em', now());
end
$function$;
