-- 0108: demandas com vários lados num item só, serviço em cada item, número automático na demanda avulsa e equipe
-- obrigatória na obra montada pelo organograma (demanda e programação).
--
-- demanda_item.lados (LD, CC, LE): "podar as árvores dos dois lados neste ponto" é um item só. A coluna lado fica, com o
-- lado quando o item tem um só (quem ainda lê o formato antigo, como o app em cache, continua funcionando); quem grava
-- só o lado (o formato antigo) também continua: vira a lista com aquele lado.
-- demanda_item.item_orcamentario_id: o serviço que o item pede. Tem de ser da obra e, quando a equipe tem tipo com
-- pacote, do pacote do tipo (o mesmo serviço que a equipe lança no app).
-- demanda.numero: vazio na demanda avulsa (fora de importação) vira AAAA-NNNN, em sequência por obra e ano.

alter table public.demanda_item
  add column if not exists lados text[] not null default '{}',
  add column if not exists item_orcamentario_id uuid references public.item_orcamentario(id) on delete set null;
alter table public.demanda_item drop constraint if exists chk_demanda_item_lados;
alter table public.demanda_item
  add constraint chk_demanda_item_lados check (lados <@ array['LD', 'CC', 'LE']);
create index if not exists idx_demanda_item_servico on public.demanda_item (item_orcamentario_id)
  where item_orcamentario_id is not null;

alter table public.demanda_item disable trigger user;
update public.demanda_item set lados = array[lado] where lado is not null and cardinality(lados) = 0;
alter table public.demanda_item enable trigger user;

-- os nomes dos lados no local: {LD, LE} + {"LD": "Sul", "LE": "Norte"} → "Sul e Norte"
create or replace function public.fn_lados_rotulo(_lados text[], _rotulos jsonb)
returns text
language sql
immutable
set search_path = public
as $$
  select case
           when cardinality(coalesce(_lados, '{}')) = 0 then null
           when cardinality(_lados) = 1 then coalesce(_rotulos ->> _lados[1], _lados[1])
           else array_to_string((select array_agg(coalesce(_rotulos ->> l, l) order by o)
                                   from unnest(_lados[1:cardinality(_lados) - 1]) with ordinality u(l, o)), ', ')
                || ' e ' || coalesce(_rotulos ->> _lados[cardinality(_lados)], _lados[cardinality(_lados)])
         end
$$;
grant execute on function public.fn_lados_rotulo(text[], jsonb) to authenticated;

-- os lados de um texto ou lista ("LD/LE", ["Sul", "Norte"], "LD, CC") em códigos, pelos nomes do local
create or replace function public.fn_lados_do_texto(_trecho_id uuid, _v jsonb)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tr record;
  v_tok text;
  v_cod text;
  v_out text[] := '{}';
begin
  if _v is null or _v = 'null'::jsonb then return '{}'; end if;
  select t.nome, t.lado_rotulos into v_tr from public.obra_trecho t where t.id = _trecho_id;
  for v_tok in
    select btrim(x) from (
      select jsonb_array_elements_text(_v) as x where jsonb_typeof(_v) = 'array'
      union all
      select regexp_split_to_table(_v #>> '{}', '\s*[/,;]\s*') where jsonb_typeof(_v) = 'string') s
     where nullif(btrim(x), '') is not null
  loop
    v_cod := case when upper(v_tok) in ('LD', 'CC', 'LE') then upper(v_tok) end;
    if v_cod is null and v_tr.lado_rotulos is not null then
      select key into v_cod from jsonb_each_text(v_tr.lado_rotulos) where lower(btrim(value)) = lower(v_tok) limit 1;
    end if;
    if v_cod is null then
      raise exception 'O local "%" não tem o lado "%" (use LD, CC ou LE%)', coalesce(v_tr.nome, '?'), v_tok,
        coalesce(', ou ' || (select string_agg(value, ', ') from jsonb_each_text(v_tr.lado_rotulos)), '');
    end if;
    if not v_cod = any (v_out) then v_out := v_out || v_cod; end if;
  end loop;
  return v_out;
end
$$;
revoke execute on function public.fn_lados_do_texto(uuid, jsonb) from public, anon, authenticated;

-- o próximo número da demanda avulsa: AAAA-NNNN por obra e ano (o ano da chegada, no fuso de São Paulo)
create or replace function public.fn_demanda_proximo_numero(_obra_id uuid, _em timestamptz)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ano text := to_char(coalesce(_em, now()) at time zone 'America/Sao_Paulo', 'YYYY');
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('demanda_numero:' || _obra_id::text, 0));
  select coalesce(max(substring(numero from '^\d{4}-(\d+)$')::integer), 0) + 1 into v_n
    from public.demanda
   where obra_id = _obra_id and numero ~ ('^' || v_ano || '-\d+$');
  return v_ano || '-' || lpad(v_n::text, 4, '0');
end
$$;
revoke execute on function public.fn_demanda_proximo_numero(uuid, timestamptz) from public, anon, authenticated;

-- a obra distribui o trabalho pelas equipes do organograma (alguma equipe tem tipo)
create or replace function public.fn_obra_tem_organograma(_obra_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.equipe q where q.obra_id = _obra_id and q.frente_id is not null)
$$;
revoke execute on function public.fn_obra_tem_organograma(uuid) from public, anon, authenticated;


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
  v_org boolean := public.fn_obra_tem_organograma(_obra_id);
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
        if v_org then
          if v_item is null and nullif(it->>'equipe_id', '') is null then
            raise exception 'escolha a equipe do item (a obra distribui as demandas pelas equipes do organograma)';
          end if;
          if v_item is null and v_srv is null then raise exception 'escolha o serviço do item'; end if;
          if v_item is not null and it ? 'equipe_id' and nullif(it->>'equipe_id', '') is null then
            raise exception 'o item não fica sem equipe nesta obra';
          end if;
          if v_item is not null and v_tem_srv and v_srv is null then
            raise exception 'o item não fica sem serviço nesta obra';
          end if;
        end if;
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

create or replace view public.vw_demanda_item with (security_invoker = true) as
SELECT i.id,
    i.demanda_id,
    i.obra_id,
    d.tipo_id,
    dt.nome AS tipo_nome,
    d.numero,
    d.descricao AS demanda_descricao,
    d.origem,
    d.recebida_em,
    d.importacao_id,
    i.ordem,
    i.grupo,
    i.equipe_id,
    e.nome AS equipe_nome,
    i.frente_id,
    f.nome AS frente_nome,
    i.trecho_id,
    t.nome AS trecho_nome,
    t.tipo AS trecho_tipo,
    i.lado,
    fn_lados_rotulo(i.lados, t.lado_rotulos) AS lado_rotulo,
    i.posicao_inicio_m,
    i.posicao_fim_m,
    i.local_texto,
    i.lado_texto,
    i.km_texto,
    i.elemento,
    i.acao,
    i.detalhe,
    i.extras,
    i.prazo_em,
    pz.prazo_efetivo,
    pz.prazo_origem,
    i.situacao,
    (i.situacao = ANY (ARRAY['aberto'::text, 'em_atendimento'::text])) AND pz.prazo_efetivo < now() AS vencido,
    (i.situacao = ANY (ARRAY['aberto'::text, 'em_atendimento'::text])) AND pz.prazo_efetivo >= now() AND pz.prazo_efetivo < (now() + '06:00:00'::interval) AS vencendo,
    i.situacao = 'atendido'::text AND i.atendido_em > pz.prazo_efetivo AS atendido_fora_do_prazo,
    i.atendido_em,
    i.atendido_por,
    pr.nome AS atendido_por_nome,
    i.obs_atendimento,
    i.app_uuid,
    ( SELECT count(*) AS count
           FROM acompanhamento_foto ft
          WHERE ft.demanda_item_id = i.id AND ft.papel = 'evidencia'::text AND ft.excluida_em IS NULL) AS fotos_evidencia,
    ( SELECT count(*) AS count
           FROM acompanhamento_foto ft
          WHERE ft.demanda_item_id = i.id AND ft.papel = 'correcao'::text AND ft.excluida_em IS NULL) AS fotos_correcao,
    ( SELECT count(*) AS count
           FROM acompanhamento_producao ap
          WHERE ap.demanda_item_id = i.id) AS producoes,
    i.created_at,
    i.updated_at,
    i.lados,
    i.item_orcamentario_id,
    io.descricao AS servico_nome,
    COALESCE(sv.unidade, io.unidade_referencia) AS servico_unidade
   FROM demanda_item i
     JOIN demanda d ON d.id = i.demanda_id
     JOIN obra_demanda_tipo dt ON dt.id = d.tipo_id
     CROSS JOIN LATERAL ( SELECT COALESCE(i.prazo_em, d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas)) AS prazo_efetivo,
                CASE
                    WHEN i.prazo_em IS NOT NULL THEN 'item'::text
                    WHEN d.prazo_em IS NOT NULL THEN 'demanda'::text
                    WHEN dt.prazo_horas IS NOT NULL THEN 'tipo'::text
                    ELSE NULL::text
                END AS prazo_origem) pz
     LEFT JOIN equipe e ON e.id = i.equipe_id
     LEFT JOIN obra_frente f ON f.id = i.frente_id
     LEFT JOIN obra_trecho t ON t.id = i.trecho_id
     LEFT JOIN profiles pr ON pr.id = i.atendido_por
     LEFT JOIN item_orcamentario io ON io.id = i.item_orcamentario_id
     LEFT JOIN servico sv ON sv.id = io.servico_id;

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
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes(_obra_id);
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

CREATE OR REPLACE FUNCTION public.fn_diario_demandas(_obra_id uuid, _data date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'demanda_item_id', i.id, 'demanda_id', i.demanda_id, 'tipo', dt.nome, 'numero', d.numero, 'item', i.ordem,
           'grupo', i.grupo, 'elemento', i.elemento, 'acao', i.acao, 'detalhe', i.detalhe,
           'local', coalesce(t.nome, i.local_texto),
           'km_texto', coalesce(i.km_texto,
                                public.fn_diario_num_texto(public.fn_posicao_para_km(i.posicao_inicio_m, t.marcador_valor_inicial,
                                  t.unidade_espaco_padrao, t.unidade_custom_divisor_m, t.geometry_sentido))
                                || coalesce(' a ' || public.fn_diario_num_texto(public.fn_posicao_para_km(i.posicao_fim_m,
                                  t.marcador_valor_inicial, t.unidade_espaco_padrao, t.unidade_custom_divisor_m,
                                  t.geometry_sentido)), '')),
           'lado', i.lado, 'lado_rotulo', coalesce(public.fn_lados_rotulo(i.lados, t.lado_rotulos), i.lado_texto),
           'servico', io.descricao,
           'atendido_em', i.atendido_em,
           'hora', to_char(i.atendido_em at time zone 'America/Sao_Paulo', 'HH24:MI'),
           'atendido_por_nome', pr.nome, 'obs', i.obs_atendimento,
           'fotos_correcao', (select count(*) from public.acompanhamento_foto ft
                               where ft.demanda_item_id = i.id and ft.papel = 'correcao' and ft.excluida_em is null),
           'lancamentos', (select count(*) from public.acompanhamento_producao ap where ap.demanda_item_id = i.id))
           order by i.atendido_em, dt.nome, d.numero, i.ordem), '[]'::jsonb)
    from public.demanda_item i
    join public.demanda d on d.id = i.demanda_id
    join public.obra_demanda_tipo dt on dt.id = d.tipo_id
    left join public.obra_trecho t on t.id = i.trecho_id
    left join public.profiles pr on pr.id = i.atendido_por
    left join public.item_orcamentario io on io.id = i.item_orcamentario_id
   where i.obra_id = _obra_id and i.situacao = 'atendido'
     and (i.atendido_em at time zone 'America/Sao_Paulo')::date = _data
$function$;

CREATE OR REPLACE FUNCTION public.diario_montar(_obra_id uuid, _data date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obra record;
  v_dia record;
  v_ult record;
  v_cal jsonb;
  v_ini time;
  v_fim time;
  v_exp_origem jsonb;
  v_res jsonb;
  v_equipes jsonb;
  v_efetivo jsonb;
  v_ef_origem jsonb;
  v_fotos_total bigint;
  v_avisos jsonb := '[]'::jsonb;
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem permissão para montar o diário desta obra' using errcode = '42501';
  end if;
  if _data is null then raise exception 'Informe o dia do diário (AAAA-MM-DD)'; end if;
  if _data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'O diário de % ainda não pode ser feito: a data é futura', to_char(_data, 'DD/MM/YYYY');
  end if;
  select id, nome, codigo, modalidade into v_obra from public.obras where id = _obra_id;
  if v_obra.id is null then raise exception 'Obra não encontrada'; end if;

  select d.id, d.situacao, d.aprovado_em into v_dia from public.obra_diario d where d.obra_id = _obra_id and d.data = _data;

  -- equipes com lançamento no dia
  select coalesce(jsonb_agg(jsonb_build_object('equipe_id', x.id, 'nome', x.nome, 'tipo', x.tipo, 'lancamentos', x.n)
                            order by x.ordem, x.nome), '[]'::jsonb)
    into v_equipes
    from (select e.id, e.nome, e.tipo, e.ordem, count(*) as n
            from public.acompanhamento_producao p
            join public.equipe e on e.id = p.equipe_id
           where p.obra_id = _obra_id and p.data = _data
           group by e.id, e.nome, e.tipo, e.ordem) x;

  -- efetivo e expediente: os do último diário; sem ele, as equipes do dia e o calendário padrão
  select d.data, d.efetivo into v_ult
    from public.obra_diario d
   where d.obra_id = _obra_id and d.data < _data and jsonb_array_length(d.efetivo) > 0
   order by d.data desc limit 1;
  if v_ult.data is not null then
    v_efetivo := v_ult.efetivo;
    v_ef_origem := jsonb_build_object('tipo', 'ultimo_diario', 'data', v_ult.data);
  else
    select coalesce(jsonb_agg(jsonb_build_object('funcao', x->>'nome', 'quantidade', null, 'equipe_id', x->>'equipe_id')), '[]'::jsonb)
      into v_efetivo from jsonb_array_elements(v_equipes) x;
    v_ef_origem := case when jsonb_array_length(v_efetivo) > 0 then jsonb_build_object('tipo', 'equipes') end;
  end if;

  select d.data, d.expediente_inicio, d.expediente_fim into v_ult
    from public.obra_diario d
   where d.obra_id = _obra_id and d.data < _data and d.expediente_inicio is not null
   order by d.data desc limit 1;
  if v_ult.data is not null then
    v_ini := v_ult.expediente_inicio;
    v_fim := v_ult.expediente_fim;
    v_exp_origem := jsonb_build_object('tipo', 'ultimo_diario', 'data', v_ult.data);
  else
    select c.semana -> (extract(isodow from _data)::integer - 1) into v_cal
      from public.calendario c where c.obra_id = _obra_id and c.padrao order by c.ordem limit 1;
    if coalesce(nullif(v_cal->>'horas', '')::numeric, 0) > 0 and coalesce(v_cal->>'inicio', '') ~ '^\d{1,2}:\d{2}' then
      v_ini := (v_cal->>'inicio')::time;
      v_fim := v_ini + make_interval(mins => round((v_cal->>'horas')::numeric * 60)::integer);
      v_exp_origem := jsonb_build_object('tipo', 'calendario', 'horas', (v_cal->>'horas')::numeric);
    end if;
  end if;

  select count(*) into v_fotos_total
    from public.acompanhamento_foto f
    left join public.acompanhamento_producao pp on pp.id = f.producao_id
    left join public.demanda_item di on di.id = f.demanda_item_id
   where f.obra_id = _obra_id and f.excluida_em is null and f.papel is distinct from 'evidencia'
     and ((f.captured_at at time zone 'America/Sao_Paulo')::date = _data
          or pp.data = _data
          or (f.papel = 'correcao' and di.situacao = 'atendido'
              and (di.atendido_em at time zone 'America/Sao_Paulo')::date = _data));
  if v_fotos_total > 500 then
    v_avisos := v_avisos || jsonb_build_array(format('O dia tem %s fotos: vieram as 500 primeiras', v_fotos_total));
  end if;

  with p as materialized (
    select p.id,
           coalesce(f.nome, nullif(btrim(p.frente), '')) as frente,
           p.frente_id,
           f.ordem as frente_ordem,
           coalesce(fs.rotulo, p.servico_nome) as servico,
           p.item_orcamentario_id,
           p.trecho_id,
           t.nome as local,
           t.tipo as trecho_tipo,
           p.lado,
           coalesce(t.lado_rotulos ->> p.lado, p.lado) as lado_rotulo,
           least(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as lo,
           greatest(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as hi,
           case when p.posicao_inicio_m is null and coalesce(nullif(btrim(p.estaca_inicial), ''), nullif(btrim(p.estaca_final), '')) is not null
                then concat_ws(' a ', nullif(btrim(p.estaca_inicial), ''), nullif(btrim(p.estaca_final), '')) end as estacas,
           p.quantidade,
           p.unidade,
           p.chuva,
           p.equipamento_id,
           coalesce(oe.apelido, e.nome) as executor,
           nullif(btrim(p.obs), '') as obs,
           public.fn_diario_hora_local(coalesce(p.gps -> 'inicio' ->> 'em', p.gps -> 'fim' ->> 'em')) as hora,
           md5(concat_ws('|', coalesce(f.nome, nullif(btrim(p.frente), ''), '-'), coalesce(fs.rotulo, p.servico_nome, '-'),
                         coalesce(p.trecho_id::text, '-'), coalesce(p.lado, '-'), coalesce(p.unidade, '-'))) as gk
      from public.acompanhamento_producao p
      left join public.obra_frente f on f.id = p.frente_id
      left join public.obra_frente_servico fs on fs.frente_id = p.frente_id and fs.item_orcamentario_id = p.item_orcamentario_id
      left join public.obra_trecho t on t.id = p.trecho_id
      left join public.obra_equipamento oe on oe.id = p.equipamento_id
      left join public.equipe e on e.id = p.equipe_id
     where p.obra_id = _obra_id and p.data = _data
  ),
  grp as (
    select gk,
           min(frente) as frente,
           (array_agg(frente_id) filter (where frente_id is not null))[1] as frente_id,
           min(frente_ordem) as frente_ordem,
           min(servico) as servico,
           (array_agg(item_orcamentario_id) filter (where item_orcamentario_id is not null))[1] as item_id,
           (array_agg(trecho_id) filter (where trecho_id is not null))[1] as trecho_id,
           min(local) as local,
           min(lado) as lado,
           min(lado_rotulo) as lado_rotulo,
           min(unidade) as unidade,
           trim_scale(round(sum(quantidade), 4)) as qtd,
           count(*) as n,
           bool_or(chuva) as chuva,
           string_agg(distinct executor, ', ' order by executor) as executor,
           string_agg(distinct estacas, '; ' order by estacas) as estacas,
           left(string_agg(distinct obs, '; ' order by obs), 1000) as obs
      from p group by gk
  ),
  -- faixas: os trechos lançados juntados (ordena por início; começa outra quando o início passa do maior fim anterior)
  ilha as (
    select gk, lo, hi,
           sum(case when prev is null or lo > prev then 1 else 0 end) over (partition by gk order by lo, hi, id) as ilha
      from (select gk, id, lo, hi,
                   max(hi) over (partition by gk order by lo, hi, id rows between unbounded preceding and 1 preceding) as prev
              from p where lo is not null and coalesce(trecho_tipo, 'eixo') <> 'area') x
  ),
  fx as (
    select i.gk, trim_scale(round(least(k.a, k.b), 3)) as k1, trim_scale(round(greatest(k.a, k.b), 3)) as k2
      from (select gk, min(lo) as lo, max(hi) as hi from ilha group by gk, ilha) i
      join grp g on g.gk = i.gk
      join public.obra_trecho t on t.id = g.trecho_id
      cross join lateral (
        select public.fn_posicao_para_km(i.lo, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                         t.unidade_custom_divisor_m, t.geometry_sentido) as a,
               public.fn_posicao_para_km(i.hi, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                         t.unidade_custom_divisor_m, t.geometry_sentido) as b) k
  ),
  fxg as (
    select gk,
           jsonb_agg(jsonb_build_object('km_inicial', k1, 'km_final', k2) order by k1) as faixas,
           string_agg(public.fn_diario_num_texto(k1)
                      || case when k2 > k1 then ' a ' || public.fn_diario_num_texto(k2) else '' end, '; ' order by k1) as km_texto,
           min(k1) as km_min
      from fx group by gk
  ),
  ativ as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'frente', g.frente, 'frente_id', g.frente_id, 'servico', g.servico, 'item_orcamentario_id', g.item_id,
             'local', g.local, 'trecho_id', g.trecho_id, 'lado', g.lado, 'lado_rotulo', g.lado_rotulo,
             'faixas', coalesce(x.faixas, '[]'::jsonb), 'km_texto', coalesce(x.km_texto, g.estacas),
             'quantidade', g.qtd, 'unidade', g.unidade, 'executor', g.executor, 'lancamentos', g.n,
             'chuva', g.chuva, 'obs', g.obs)
             order by g.frente_ordem nulls last, g.frente nulls last, g.servico, g.local nulls last, x.km_min nulls last,
                      g.lado nulls first), '[]'::jsonb) as lista
      from grp g left join fxg x on x.gk = g.gk
  ),
  clima as (
    select count(*) as n,
           count(*) filter (where chuva) as n_chuva,
           coalesce(bool_or(chuva and (hora is null or hora < 12)), false) as cm,
           coalesce(bool_or(chuva and (hora is null or hora between 12 and 17)), false) as ct,
           coalesce(bool_or(chuva and hora >= 18), false) as cn,
           coalesce(to_jsonb(array_agg(distinct frente) filter (where chuva and frente is not null)), '[]'::jsonb) as frentes,
           coalesce(to_jsonb(array_agg(distinct local) filter (where chuva and local is not null)), '[]'::jsonb) as locais
      from p
  ),
  eqp as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'descricao', case when v.id is null then oe.apelido
                               else coalesce(nullif(btrim(v.modelo), ''), initcap(v.tipo)) || ' (' || v.prefixo || ')' end,
             'apelido', oe.apelido, 'equipamento_id', oe.id, 'quantidade', 1, 'horas', null, 'lancamentos', x.n,
             'frentes', x.frentes)
             order by oe.apelido), '[]'::jsonb) as lista
      from (select equipamento_id, count(*) as n,
                   coalesce(to_jsonb(array_agg(distinct frente) filter (where frente is not null)), '[]'::jsonb) as frentes
              from p where equipamento_id is not null group by equipamento_id) x
      join public.obra_equipamento oe on oe.id = x.equipamento_id
      left join public.frota_veiculo v on v.id = oe.veiculo_id
  ),
  ft as (
    select f.id, f.storage_bucket, f.storage_key, f.mime, f.width, f.height, f.captured_at, f.lat, f.lng,
           coalesce(f.papel, 'producao') as papel, f.producao_id, f.demanda_item_id,
           to_char(f.captured_at at time zone 'America/Sao_Paulo', 'HH24:MI') as hora,
           case when f.papel = 'correcao' then concat_ws(' — ', di.elemento, di.acao)
                else coalesce(fs.rotulo, pp.servico_nome, f.servico_nome) end as servico,
           coalesce(fr.nome, nullif(btrim(pp.frente), '')) as frente,
           coalesce(tp.nome, td.nome, di.local_texto) as local,
           case when pp.posicao_inicio_m is not null then
                  public.fn_diario_num_texto(least(kp.a, coalesce(kp.b, kp.a)))
                  || case when kp.b is not null and kp.b <> kp.a
                          then ' a ' || public.fn_diario_num_texto(greatest(kp.a, kp.b)) else '' end
                when di.id is not null then
                  coalesce(di.km_texto, public.fn_diario_num_texto(public.fn_posicao_para_km(di.posicao_inicio_m,
                    td.marcador_valor_inicial, td.unidade_espaco_padrao, td.unidade_custom_divisor_m, td.geometry_sentido)))
           end as km_texto,
           coalesce(tp.lado_rotulos ->> pp.lado, pp.lado, public.fn_lados_rotulo(di.lados, td.lado_rotulos), di.lado_texto)
             as lado_rotulo,
           coalesce(oe.apelido, eq.nome) as executor,
           case when dm.id is not null then dt.nome || ' ' || dm.numero end as demanda,
           df.foto_id is not null as no_diario,
           df.legenda
      from public.acompanhamento_foto f
      left join public.acompanhamento_producao pp on pp.id = f.producao_id
      left join public.obra_frente fr on fr.id = pp.frente_id
      left join public.obra_frente_servico fs on fs.frente_id = pp.frente_id and fs.item_orcamentario_id = pp.item_orcamentario_id
      left join public.obra_trecho tp on tp.id = pp.trecho_id
      left join public.obra_equipamento oe on oe.id = pp.equipamento_id
      left join public.equipe eq on eq.id = pp.equipe_id
      left join public.demanda_item di on di.id = f.demanda_item_id
      left join public.demanda dm on dm.id = di.demanda_id
      left join public.obra_demanda_tipo dt on dt.id = dm.tipo_id
      left join public.obra_trecho td on td.id = di.trecho_id
      left join public.obra_diario_foto df on df.diario_id = v_dia.id and df.foto_id = f.id
      cross join lateral (
        select public.fn_posicao_para_km(pp.posicao_inicio_m, tp.marcador_valor_inicial, tp.unidade_espaco_padrao,
                                         tp.unidade_custom_divisor_m, tp.geometry_sentido) as a,
               public.fn_posicao_para_km(pp.posicao_fim_m, tp.marcador_valor_inicial, tp.unidade_espaco_padrao,
                                         tp.unidade_custom_divisor_m, tp.geometry_sentido) as b) kp
     where f.obra_id = _obra_id and f.excluida_em is null and f.papel is distinct from 'evidencia'
       and ((f.captured_at at time zone 'America/Sao_Paulo')::date = _data
            or pp.data = _data
            or (f.papel = 'correcao' and di.situacao = 'atendido'
                and (di.atendido_em at time zone 'America/Sao_Paulo')::date = _data))
     order by f.captured_at, f.id
     limit 500
  ),
  fts as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'foto_id', ft.id, 'storage_bucket', ft.storage_bucket, 'storage_key', ft.storage_key, 'mime', ft.mime,
             'width', ft.width, 'height', ft.height, 'captured_at', ft.captured_at, 'hora', ft.hora,
             'lat', ft.lat, 'lng', ft.lng, 'papel', ft.papel, 'producao_id', ft.producao_id,
             'demanda_item_id', ft.demanda_item_id, 'servico', ft.servico, 'frente', ft.frente, 'local', ft.local,
             'km_texto', ft.km_texto, 'lado_rotulo', ft.lado_rotulo, 'executor', ft.executor, 'demanda', ft.demanda,
             'legenda_sugerida', nullif(concat_ws(' · ',
                case when ft.papel = 'correcao' then concat_ws(': ', 'Correção ' || ft.demanda, nullif(ft.servico, ''))
                     else coalesce(ft.servico, ft.frente) end,
                ft.local || coalesce(' km ' || ft.km_texto, ''),
                ft.lado_rotulo), ''),
             'no_diario', ft.no_diario, 'legenda', ft.legenda)
             order by ft.captured_at, ft.id), '[]'::jsonb) as lista
      from ft
  )
  select jsonb_build_object(
           'obra', jsonb_build_object('id', v_obra.id, 'nome', v_obra.nome, 'codigo', v_obra.codigo,
                                      'modalidade', v_obra.modalidade),
           'data', _data,
           'dia_semana', extract(isodow from _data)::integer,
           'diario', case when v_dia.id is not null then jsonb_build_object(
                       'id', v_dia.id, 'situacao', v_dia.situacao, 'aprovado_em', v_dia.aprovado_em,
                       'fotos', (select count(*) from public.obra_diario_foto x where x.diario_id = v_dia.id)) end,
           'lancamentos', c.n,
           'clima', jsonb_build_object(
                      'manha', case when c.cm then 'chuva' when c.n > 0 then 'bom' end,
                      'tarde', case when c.ct then 'chuva' when c.n > 0 then 'bom' end,
                      'noite', case when c.cn then 'chuva' end),
           'chuva', jsonb_build_object('lancamentos', c.n_chuva, 'frentes', c.frentes, 'locais', c.locais),
           'chuva_mm', null,
           'expediente_inicio', left(v_ini::text, 5),
           'expediente_fim', left(v_fim::text, 5),
           'expediente_origem', v_exp_origem,
           'efetivo', v_efetivo,
           'efetivo_origem', v_ef_origem,
           'equipes', v_equipes,
           'equipamentos', (select lista from eqp),
           'atividades', (select lista from ativ),
           'demandas', public.fn_diario_demandas(_obra_id, _data),
           'fotos', (select lista from fts),
           'fotos_total', v_fotos_total,
           'avisos', v_avisos)
    into v_res
    from clima c;
  return v_res;
end
$function$;

CREATE OR REPLACE FUNCTION public.programacao_salvar(_obra_id uuid, _dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_inicio date;
  v_txt text;
  v_sem record;
  it jsonb;
  n bigint;
  v_item uuid;
  v_ord integer;
  -- o item de demanda (id, obra, local, lado, posições, frente e equipe)
  v_dem uuid;
  v_dem_obra uuid;
  v_dem_trecho uuid;
  v_dem_lado text[];
  v_dem_pi numeric;
  v_dem_pf numeric;
  v_dem_frente uuid;
  v_dem_equipe uuid;
  v_trecho uuid;
  v_tr record;
  v_pi numeric;
  v_pf numeric;
  v_kmi numeric;
  v_kmf numeric;
  v_pos boolean;
  v_lados text[];
  v_tok text;
  v_cod text;
  v_dias smallint[];
  v_frente uuid;
  v_exec text;
  v_msg text;
  v_code text;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para programar nesta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_dados) is distinct from 'object' then
    raise exception 'Mande a programação como um objeto { inicio, obs?, itens }';
  end if;
  v_id := nullif(_dados->>'id', '')::uuid;
  v_txt := nullif(btrim(_dados->>'inicio'), '');
  if v_txt is not null then
    begin
      v_inicio := case when v_txt ~ '^\d{1,2}/\d{1,2}/\d{4}$' then to_date(v_txt, 'DD/MM/YYYY') else v_txt::date end;
    exception when others then
      raise exception 'Data inválida: % (use AAAA-MM-DD ou DD/MM/AAAA)', v_txt;
    end;
    if extract(isodow from v_inicio) <> 1 then
      raise exception '%', public.fn_programacao_segunda_msg(v_inicio);
    end if;
  end if;

  if v_id is not null then
    select id, inicio, situacao into v_sem from public.programacao_semana where id = v_id and obra_id = _obra_id;
    if v_sem.id is null then raise exception 'Semana da programação não encontrada nesta obra'; end if;
  else
    if v_inicio is null then raise exception 'Informe o início da semana (a segunda-feira, AAAA-MM-DD)'; end if;
    select id, inicio, situacao into v_sem from public.programacao_semana where obra_id = _obra_id and inicio = v_inicio;
    if v_sem.id is null then
      insert into public.programacao_semana (obra_id, inicio) values (_obra_id, v_inicio)
      returning id, inicio, situacao into v_sem;
    end if;
    v_id := v_sem.id;
  end if;
  if v_sem.situacao = 'enviada'
     and ((v_inicio is not null and v_inicio <> v_sem.inicio) or _dados ? 'obs'
          or (jsonb_typeof(_dados->'itens') = 'array' and jsonb_array_length(_dados->'itens') > 0)) then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(v_sem.inicio, 'DD/MM/YYYY');
  end if;
  if v_inicio is not null and v_inicio <> v_sem.inicio then
    if exists (select 1 from public.programacao_semana where obra_id = _obra_id and inicio = v_inicio) then
      raise exception 'Já existe a programação da semana de % nesta obra', to_char(v_inicio, 'DD/MM/YYYY');
    end if;
    update public.programacao_semana set inicio = v_inicio where id = v_id;
  end if;
  if _dados ? 'obs' then
    update public.programacao_semana set obs = _dados->>'obs' where id = v_id;
  end if;

  if _dados ? 'itens' and _dados->'itens' <> 'null'::jsonb then
    if jsonb_typeof(_dados->'itens') <> 'array' then raise exception 'itens deve ser a lista dos itens da semana'; end if;
    if jsonb_array_length(_dados->'itens') > 1000 then raise exception 'Até 1.000 itens por semana'; end if;
    select coalesce(max(ordem), 0) into v_ord from public.programacao_item where semana_id = v_id;
    for it, n in select e.v, e.ord from jsonb_array_elements(_dados->'itens') with ordinality as e(v, ord) loop
      begin
        if jsonb_typeof(it) <> 'object' then raise exception 'cada item é um objeto'; end if;
        v_item := nullif(it->>'id', '')::uuid;
        if coalesce((it->>'remover')::boolean, false) then
          if v_item is null then raise exception 'para remover, informe o id do item'; end if;
          delete from public.programacao_item where id = v_item and semana_id = v_id;
          if not found then raise exception 'item não encontrado nesta semana'; end if;
          continue;
        end if;
        if v_item is not null and not exists (select 1 from public.programacao_item where id = v_item and semana_id = v_id) then
          raise exception 'item não encontrado nesta semana';
        end if;

        -- a demanda que o item vai atender (no item novo sem local, ela dá o local, o km, o lado, a frente e a equipe)
        v_dem := null; v_dem_obra := null; v_dem_trecho := null; v_dem_lado := null;
        v_dem_pi := null; v_dem_pf := null; v_dem_frente := null; v_dem_equipe := null;
        if nullif(it->>'demanda_item_id', '') is not null then
          select di.id, di.obra_id, di.trecho_id, di.lados, di.posicao_inicio_m, di.posicao_fim_m, di.frente_id, di.equipe_id
            into v_dem, v_dem_obra, v_dem_trecho, v_dem_lado, v_dem_pi, v_dem_pf, v_dem_frente, v_dem_equipe
            from public.demanda_item di where di.id = (it->>'demanda_item_id')::uuid;
          if v_dem is null or v_dem_obra <> _obra_id then raise exception 'Item de demanda de outra obra'; end if;
        end if;

        -- local e posição: metros internos ou o km na unidade do local
        v_trecho := case when it ? 'trecho_id' then nullif(it->>'trecho_id', '')::uuid
                         when v_item is not null then (select trecho_id from public.programacao_item where id = v_item)
                         else v_dem_trecho end;
        v_pi := nullif(it->>'posicao_inicio_m', '')::numeric;
        v_pf := nullif(it->>'posicao_fim_m', '')::numeric;
        v_kmi := nullif(it->>'km_inicial', '')::numeric;
        v_kmf := nullif(it->>'km_final', '')::numeric;
        v_pos := it ? 'posicao_inicio_m' or it ? 'posicao_fim_m' or v_kmi is not null or v_kmf is not null;
        if v_pi is null and v_pf is null and (v_kmi is not null or v_kmf is not null) and v_trecho is not null then
          v_pi := public.fn_trecho_posicao_km(v_trecho, v_kmi);
          v_pf := public.fn_trecho_posicao_km(v_trecho, v_kmf);
        end if;
        if v_item is null and not v_pos and not (it ? 'trecho_id') and v_dem is not null then
          v_pi := v_dem_pi;
          v_pf := v_dem_pf;
          v_pos := true;
        end if;

        -- lados: códigos ou o nome do lado no local; lista ou texto separado por "/", "," ou ";"
        v_lados := null;
        if it ? 'lados' and it->'lados' <> 'null'::jsonb then
          select t.nome, t.lado_rotulos into v_tr from public.obra_trecho t where t.id = v_trecho;
          v_lados := '{}';
          for v_tok in
            select btrim(x) from (
              select jsonb_array_elements_text(it->'lados') as x where jsonb_typeof(it->'lados') = 'array'
              union all
              select regexp_split_to_table(it->>'lados', '\s*[/,;]\s*') where jsonb_typeof(it->'lados') = 'string') s
             where nullif(btrim(x), '') is not null
          loop
            v_cod := case when upper(v_tok) in ('LD', 'CC', 'LE') then upper(v_tok) end;
            if v_cod is null and v_tr.lado_rotulos is not null then
              select key into v_cod from jsonb_each_text(v_tr.lado_rotulos) where lower(btrim(value)) = lower(v_tok) limit 1;
            end if;
            if v_cod is null then
              raise exception 'O local "%" não tem o lado "%" (use LD, CC ou LE%)', coalesce(v_tr.nome, '?'), v_tok,
                coalesce(', ou ' || (select string_agg(value, ', ') from jsonb_each_text(v_tr.lado_rotulos)), '');
            end if;
            v_lados := v_lados || v_cod;
          end loop;
        elsif v_item is null and v_dem is not null and cardinality(v_dem_lado) > 0 and not (it ? 'trecho_id') then
          v_lados := v_dem_lado;
        end if;

        v_dias := null;
        if it ? 'dias' and it->'dias' <> 'null'::jsonb then
          if jsonb_typeof(it->'dias') <> 'array' then
            raise exception 'dias deve ser a lista dos dias da semana (1 = segunda … 7 = domingo)';
          end if;
          begin
            select coalesce(array_agg(x::smallint), '{}') into v_dias from jsonb_array_elements_text(it->'dias') x;
          exception when others then
            raise exception 'dias deve ser a lista dos dias da semana (1 = segunda … 7 = domingo)';
          end;
        end if;

        if v_item is null then
          -- sem a frente: a da demanda; no organograma, o tipo da equipe (ou o da equipe do equipamento)
          v_frente := coalesce(nullif(it->>'frente_id', '')::uuid, v_dem_frente,
                               public.fn_tipo_da_equipe(coalesce(nullif(it->>'equipe_id', '')::uuid, v_dem_equipe),
                                                        nullif(it->>'equipamento_id', '')::uuid));
          if v_frente is null then raise exception 'Informe a frente do item (frente_id)'; end if;
          if v_trecho is null then raise exception 'Informe o local do item (trecho_id)'; end if;
          select executor into v_exec from public.obra_frente where id = v_frente;
          v_ord := v_ord + 1;
          insert into public.programacao_item
            (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m,
             dias, area, interdicao, obs, ordem, demanda_item_id)
          values
            (v_id, _obra_id, v_frente,
             case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid
                  when v_dem is not null and (v_exec = 'equipe' or exists (
                         select 1 from public.equipe q where q.id = v_dem_equipe and q.frente_id = v_frente))
                    then v_dem_equipe end,
             nullif(it->>'equipamento_id', '')::uuid, v_trecho, coalesce(v_lados, '{}'), v_pi, v_pf, coalesce(v_dias, '{}'),
             it->>'area', it->>'interdicao', it->>'obs', coalesce(nullif(it->>'ordem', '')::integer, v_ord), v_dem);
        else
          update public.programacao_item set
            frente_id = case when it ? 'frente_id' then nullif(it->>'frente_id', '')::uuid else frente_id end,
            equipe_id = case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid
                             when it ? 'equipamento_id' then null else equipe_id end,
            equipamento_id = case when it ? 'equipamento_id' then nullif(it->>'equipamento_id', '')::uuid else equipamento_id end,
            trecho_id = v_trecho,
            lados = coalesce(v_lados, lados),
            posicao_inicio_m = case when v_pos then v_pi else posicao_inicio_m end,
            posicao_fim_m = case when v_pos then v_pf else posicao_fim_m end,
            dias = coalesce(v_dias, dias),
            area = case when it ? 'area' then it->>'area' else area end,
            interdicao = case when it ? 'interdicao' then it->>'interdicao' else interdicao end,
            obs = case when it ? 'obs' then it->>'obs' else obs end,
            ordem = case when it ? 'ordem' then coalesce(nullif(it->>'ordem', '')::integer, ordem) else ordem end,
            demanda_item_id = case when it ? 'demanda_item_id' then nullif(it->>'demanda_item_id', '')::uuid else demanda_item_id end
           where id = v_item and semana_id = v_id;
        end if;
      exception when others then
        get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
        raise exception using message = format('Item %s: %s', n, v_msg), errcode = v_code;
      end;
    end loop;
  end if;
  return v_id;
end
$function$;

CREATE OR REPLACE FUNCTION public.fn_programacao_item_antes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sem record;
  v_fr record;
  v_eq record;
  v_equipe record;
  tr record;
  v_lado text;
begin
  if public.excluindo_obra() then return new; end if;
  if tg_op = 'INSERT' or new.semana_id is distinct from old.semana_id then
    select obra_id, inicio, situacao into v_sem from public.programacao_semana where id = new.semana_id;
    if v_sem.obra_id is null then raise exception 'Semana da programação inexistente'; end if;
    if tg_op = 'UPDATE' and v_sem.obra_id <> old.obra_id then raise exception 'O item não muda de obra'; end if;
    new.obra_id := v_sem.obra_id;
  elsif new.obra_id is distinct from old.obra_id then
    raise exception 'O item não muda de obra';
  else
    select obra_id, inicio, situacao into v_sem from public.programacao_semana where id = new.semana_id;
  end if;

  -- cascata que só zera equipe, equipamento ou item de demanda excluídos
  if tg_op = 'UPDATE'
     and (new.equipe_id, new.equipamento_id, new.demanda_item_id) is distinct from (old.equipe_id, old.equipamento_id, old.demanda_item_id)
     and (new.equipe_id is not distinct from old.equipe_id
          or (new.equipe_id is null and not exists (select 1 from public.equipe where id = old.equipe_id)))
     and (new.equipamento_id is not distinct from old.equipamento_id
          or (new.equipamento_id is null and not exists (select 1 from public.obra_equipamento where id = old.equipamento_id)))
     and (new.demanda_item_id is not distinct from old.demanda_item_id
          or (new.demanda_item_id is null and not exists (select 1 from public.demanda_item where id = old.demanda_item_id)))
     and (new.semana_id, new.frente_id, new.trecho_id, new.lados, new.posicao_inicio_m, new.posicao_fim_m, new.dias,
          new.area, new.interdicao, new.obs, new.ordem)
         is not distinct from
         (old.semana_id, old.frente_id, old.trecho_id, old.lados, old.posicao_inicio_m, old.posicao_fim_m, old.dias,
          old.area, old.interdicao, old.obs, old.ordem) then
    new.updated_at := now();
    return new;
  end if;

  if v_sem.situacao = 'enviada' then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(v_sem.inicio, 'DD/MM/YYYY');
  end if;
  if tg_op = 'UPDATE' and new.semana_id <> old.semana_id
     and exists (select 1 from public.programacao_semana where id = old.semana_id and situacao = 'enviada') then
    raise exception 'O item é de uma programação já enviada: reabra-a para alterar';
  end if;

  -- textos, lados e dias normalizados
  new.area := coalesce(nullif(btrim(new.area), ''), 'Conservação');
  new.interdicao := nullif(btrim(new.interdicao), '');
  new.obs := nullif(btrim(new.obs), '');
  select l into v_lado from (select upper(btrim(x)) as l from unnest(new.lados) x where nullif(btrim(x), '') is not null) s
   where l not in ('LD', 'CC', 'LE') limit 1;
  if v_lado is not null then raise exception 'Lado inválido: % (use LD, CC ou LE)', v_lado; end if;
  select coalesce(array_agg(l order by array_position(array['LD', 'CC', 'LE'], l)), '{}') into new.lados
    from (select distinct upper(btrim(x)) as l from unnest(new.lados) x where nullif(btrim(x), '') is not null) s;
  if exists (select 1 from unnest(new.dias) d where d < 1 or d > 7) then
    raise exception 'Dia da semana inválido: % (1 = segunda … 7 = domingo)',
      (select d from unnest(new.dias) d where d < 1 or d > 7 limit 1);
  end if;
  select coalesce(array_agg(d order by d), '{}') into new.dias
    from (select distinct d from unnest(new.dias) d where d is not null) s;
  if cardinality(new.dias) = 7 then new.dias := '{}'; end if;

  -- frente e executor
  if tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id or new.equipe_id is distinct from old.equipe_id
     or new.equipamento_id is distinct from old.equipamento_id then
    select f.obra_id, f.nome, f.executor, f.ativa into v_fr from public.obra_frente f where f.id = new.frente_id;
    if v_fr.obra_id is null or v_fr.obra_id <> new.obra_id then raise exception 'Frente de outra obra'; end if;
    if not v_fr.ativa and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id) then
      raise exception 'A frente "%" está inativa', v_fr.nome;
    end if;
    if new.equipe_id is not null and (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id) then
      select q.obra_id, q.nome, q.ativo into v_equipe from public.equipe q where q.id = new.equipe_id;
      if v_equipe.obra_id is null or v_equipe.obra_id <> new.obra_id then raise exception 'Equipe de outra obra'; end if;
      if not v_equipe.ativo then raise exception 'A equipe "%" está inativa', v_equipe.nome; end if;
    end if;
    if new.equipamento_id is not null and (tg_op = 'INSERT' or new.equipamento_id is distinct from old.equipamento_id) then
      select e.obra_id, e.apelido, e.ativo, e.equipe_id into v_eq from public.obra_equipamento e where e.id = new.equipamento_id;
      if v_eq.obra_id is null or v_eq.obra_id <> new.obra_id then raise exception 'Equipamento de outra obra'; end if;
      if not v_eq.ativo then raise exception 'O equipamento "%" está inativo nesta obra', v_eq.apelido; end if;
      -- sem equipe informada, vale a do equipamento
      if new.equipe_id is null then new.equipe_id := v_eq.equipe_id; end if;
    end if;
    if new.equipe_id is null and public.fn_obra_tem_organograma(new.obra_id) then
      raise exception 'Escolha a equipe do item da programação (a obra distribui o trabalho pelas equipes do organograma)';
    end if;
    -- no organograma a equipe basta (o tipo dela é a frente e ela tem os seus equipamentos)
    if v_fr.executor = 'equipamento' and new.equipamento_id is null and new.equipe_id is not null
       and not exists (select 1 from public.equipe q where q.id = new.equipe_id and q.frente_id = new.frente_id) then
      raise exception 'A frente "%" é executada por equipamento: escolha o equipamento (a equipe vem dele)', v_fr.nome;
    end if;
    if v_fr.executor = 'equipe' and new.equipamento_id is not null then
      raise exception 'A frente "%" é executada por equipe: escolha a equipe, não o equipamento', v_fr.nome;
    end if;
  end if;

  -- local, posição e lados
  if tg_op = 'INSERT' or new.trecho_id is distinct from old.trecho_id
     or new.posicao_inicio_m is distinct from old.posicao_inicio_m or new.posicao_fim_m is distinct from old.posicao_fim_m
     or new.lados is distinct from old.lados then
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
      if new.posicao_inicio_m is null then
        raise exception 'Informe o km inicial do item no local "%"', tr.nome;
      end if;
      if new.posicao_fim_m = new.posicao_inicio_m then new.posicao_fim_m := null; end if;
      if least(new.posicao_inicio_m, coalesce(new.posicao_fim_m, new.posicao_inicio_m)) < -0.005
         or greatest(new.posicao_inicio_m, coalesce(new.posicao_fim_m, new.posicao_inicio_m)) > tr.comprimento_m + 0.005 then
        raise exception 'Posição fora do local "%" (0 a % m)', tr.nome, round(tr.comprimento_m, 2);
      end if;
    end if;
    if tr.lado_rotulos is null then
      if cardinality(new.lados) > 0 then
        raise exception 'O local "%" não tem lados: deixe os lados do item vazios', tr.nome;
      end if;
    else
      if cardinality(new.lados) = 0 then
        raise exception 'Informe ao menos um lado do item: o local "%" tem %', tr.nome,
          (select string_agg(k || ' (' || (tr.lado_rotulos ->> k) || ')', ', '
                             order by array_position(array['LD', 'CC', 'LE'], k))
             from jsonb_object_keys(tr.lado_rotulos) k);
      end if;
      foreach v_lado in array new.lados loop
        if not (tr.lado_rotulos ? v_lado) then
          raise exception 'O local "%" não tem o lado %', tr.nome, v_lado;
        end if;
      end loop;
    end if;
  end if;

  if new.demanda_item_id is not null and (tg_op = 'INSERT' or new.demanda_item_id is distinct from old.demanda_item_id)
     and not exists (select 1 from public.demanda_item i where i.id = new.demanda_item_id and i.obra_id = new.obra_id) then
    raise exception 'Item de demanda de outra obra';
  end if;
  new.updated_at := now();
  return new;
end
$function$;
