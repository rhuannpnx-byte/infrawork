-- 0112: excluir a obra de conserva com demandas atribuídas.
-- Na exclusão da obra (excluir_obra), o serviço do item de demanda é desfeito em cascata antes do item sair, e a regra
-- da 0110 (item com equipe leva o serviço) barrava a exclusão inteira com "escolha o serviço do item". O gatilho do
-- item passa a não conferir nada durante a exclusão da obra, como o do item da programação já fazia.
-- Substitui: fn_demanda_item_antes (versão da 0110).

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
  -- a exclusão da obra desfaz os vínculos do item em cascata (serviço, equipe, local): nada a conferir
  if public.excluindo_obra() then return new; end if;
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
