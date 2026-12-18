-- Conserva: três ajustes pedidos pelas equipes de campo.
--
--   1. Abertura de jornada por tipo de equipe (obra_frente.jornada_modo):
--        padrao      o efetivo vem com a composição do tipo e a equipe ajusta quem faltou (como era);
--        zero        tudo começa em zero e a equipe informa quem veio (não dá para só confirmar);
--        automatica  a equipe de composição fixa (um operador e a máquina dele) só tira a selfie: o efetivo é o
--                    padrão do tipo, gravado pelo banco.
--      A jornada com todas as quantidades em zero é recusada.
--   2. Material igual à quantidade do serviço (servico_parametro.material_pela_quantidade): o serviço medido na
--      unidade do material (a recomposição em toneladas de CBUQ) não pede a quantidade de material de novo. O banco
--      grava o material com a quantidade do lançamento, venha ele do app, do web, da planilha ou do assistente.
--   3. O catálogo do app e as leituras da jornada levam os dois campos novos.

-- ─── 1. modo da abertura de jornada ──────────────────────────────────────────────────────────────────────────────

alter table public.obra_frente
  add column if not exists jornada_modo text not null default 'padrao';
alter table public.obra_frente drop constraint if exists chk_obra_frente_jornada_modo;
alter table public.obra_frente
  add constraint chk_obra_frente_jornada_modo check (jornada_modo in ('padrao', 'zero', 'automatica'));
comment on column public.obra_frente.jornada_modo is
  'Como a equipe deste tipo abre a jornada: padrao (o efetivo vem com a composição), zero (a equipe informa tudo) ou automatica (só a selfie; o efetivo é a composição).';

CREATE OR REPLACE FUNCTION public.campo_jornada(_obra_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_eqs uuid[];
begin
  perform public.campo_assert(_obra_id);
  if not public.fn_obra_jornada(_obra_id) then
    return jsonb_build_object('ligado', false, 'hoje', hoje, 'equipes', '[]'::jsonb);
  end if;
  v_eqs := public.fn_login_equipes(_obra_id);
  -- só a conta da equipe ou do encarregado abre a jornada
  if v_eqs is null or cardinality(v_eqs) = 0 then
    return jsonb_build_object('ligado', false, 'hoje', hoje, 'equipes', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'ligado', true,
    'hoje', hoje,
    'equipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'equipe_id', e.id, 'nome', e.nome, 'tipo', f.nome, 'encarregado', en.nome,
               'modo', coalesce(f.jornada_modo, 'padrao'),
               'padrao', public.fn_equipe_padrao(e.id),
               'jornada', public.fn_jornada_json(j))
               order by e.ordem, e.nome)
        from public.equipe e
        left join public.obra_frente f on f.id = e.frente_id
        left join public.encarregado en on en.id = e.encarregado_id
        left join public.equipe_jornada j on j.equipe_id = e.id and j.data = hoje
       where e.id = any(v_eqs) and e.ativo), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.fn_jornada_gravar(_jornada jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_id uuid := nullif(_jornada->>'id', '')::uuid;
  v_obra uuid := nullif(_jornada->>'obra_id', '')::uuid;
  v_eq uuid := nullif(_jornada->>'equipe_id', '')::uuid;
  v_data date := nullif(_jornada->>'data', '')::date;
  v_eqs uuid[];
  v_trecho uuid := nullif(_jornada->>'trecho_id', '')::uuid;
  v_pos numeric := nullif(_jornada->>'posicao_m', '')::numeric;
  v_existe public.equipe_jornada;
  v_lim jsonb;
  v_modo text;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if v_id is null or v_obra is null or v_eq is null or v_data is null then
    raise exception 'id, obra_id, equipe_id e data são obrigatórios';
  end if;
  perform public.campo_assert(v_obra);
  if not public.fn_obra_jornada(v_obra) then raise exception 'A obra não registra a abertura de jornada'; end if;
  v_eqs := public.fn_login_equipes(v_obra);
  if v_eqs is null or not (v_eq = any(v_eqs)) then
    raise exception 'Só a conta da equipe ou do encarregado dela abre a jornada';
  end if;
  if v_data > hoje then raise exception 'A jornada de % ainda não pode ser aberta: a data é futura', to_char(v_data, 'DD/MM/YYYY'); end if;
  if v_data < hoje - 3 then raise exception 'A jornada de % passou do prazo de envio (3 dias)', to_char(v_data, 'DD/MM/YYYY'); end if;
  select coalesce(f.jornada_modo, 'padrao') into v_modo
    from public.equipe e left join public.obra_frente f on f.id = e.frente_id
   where e.id = v_eq;
  if v_modo = 'automatica' then
    -- a equipe de composição fixa (o operador e a máquina dele) só tira a selfie: o efetivo é o padrão do tipo
    select coalesce(jsonb_agg(x || jsonb_build_object('padrao', x->'quantidade')), '[]'::jsonb) into v_lim
      from jsonb_array_elements(public.fn_equipe_padrao(v_eq)) x;
    if jsonb_array_length(v_lim) = 0 then
      raise exception 'O tipo desta equipe não tem composição cadastrada: peça ao escritório para cadastrar';
    end if;
    v_lim := public.fn_jornada_efetivo(v_lim);
  else
    v_lim := public.fn_jornada_efetivo(_jornada->'efetivo');
  end if;
  -- a jornada sem ninguém não é uma jornada (na equipe que começa em zero, é quem esqueceu de preencher)
  if not exists (select 1 from jsonb_array_elements(v_lim) x where (x->>'quantidade')::numeric > 0) then
    raise exception 'Informe o efetivo: todas as quantidades estão em zero';
  end if;
  -- o local que não é da obra (ou foi apagado) não segura a jornada
  if v_trecho is not null and not exists (select 1 from public.obra_trecho t where t.id = v_trecho and t.obra_id = v_obra) then
    v_trecho := null;
    v_pos := null;
  end if;

  select * into v_existe from public.equipe_jornada where equipe_id = v_eq and data = v_data;
  if v_existe.id is null then
    insert into public.equipe_jornada
      (id, obra_id, equipe_id, data, aberta_em, aberta_por, efetivo, foto_app_uuid, lat, lng, trecho_id, posicao_m,
       local_texto)
    values
      (v_id, v_obra, v_eq, v_data, coalesce(nullif(_jornada->>'aberta_em', '')::timestamptz, now()), auth.uid(), v_lim,
       nullif(_jornada->>'foto_app_uuid', '')::uuid, nullif(_jornada->>'lat', '')::double precision,
       nullif(_jornada->>'lng', '')::double precision, v_trecho, v_pos, nullif(left(btrim(_jornada->>'local_texto'), 200), ''))
    returning * into v_existe;
  elsif v_existe.obra_id <> v_obra then
    raise exception 'Equipe de outra obra';
  else
    -- correção no dia (ou o mesmo envio de novo): vale o último efetivo; a selfie nova troca a anterior
    update public.equipe_jornada
       set efetivo = v_lim,
           foto_app_uuid = coalesce(nullif(_jornada->>'foto_app_uuid', '')::uuid, foto_app_uuid),
           lat = coalesce(nullif(_jornada->>'lat', '')::double precision, lat),
           lng = coalesce(nullif(_jornada->>'lng', '')::double precision, lng),
           trecho_id = coalesce(v_trecho, trecho_id),
           posicao_m = case when v_trecho is not null then v_pos else posicao_m end,
           local_texto = coalesce(nullif(left(btrim(_jornada->>'local_texto'), 200), ''), local_texto),
           corrigida_em = case when efetivo is distinct from v_lim
                                 or foto_app_uuid is distinct from coalesce(nullif(_jornada->>'foto_app_uuid', '')::uuid, foto_app_uuid)
                               then now() else corrigida_em end,
           corrigida_por = case when efetivo is distinct from v_lim
                                  or foto_app_uuid is distinct from coalesce(nullif(_jornada->>'foto_app_uuid', '')::uuid, foto_app_uuid)
                                then auth.uid() else corrigida_por end
     where id = v_existe.id
    returning * into v_existe;
  end if;
  return public.fn_jornada_json(v_existe);
end $function$;

CREATE OR REPLACE FUNCTION public.jornadas_do_dia(_obra_id uuid, _data date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- quem acompanha a obra pelo escritório (não o cliente, nem a conta de campo), como a página Posições
  if auth.uid() is null or not public.pode_ver_acompanhamento(_obra_id) or public.auth_role() = 'cliente' then
    raise exception 'Sem permissão para ver a jornada das equipes desta obra' using errcode = '42501';
  end if;
  if _data is null then raise exception 'Informe o dia (AAAA-MM-DD)'; end if;
  if not public.fn_obra_jornada(_obra_id) then raise exception 'A obra não registra a abertura de jornada'; end if;
  return jsonb_build_object(
    'data', _data,
    'equipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'equipe_id', e.id, 'nome', e.nome, 'tipo', f.nome, 'frente_id', e.frente_id,
               'modo', coalesce(f.jornada_modo, 'padrao'),
               'encarregado_id', e.encarregado_id, 'encarregado', en.nome,
               'padrao', public.fn_equipe_padrao(e.id),
               'lancamentos', (select count(*) from public.acompanhamento_producao p
                                 left join public.obra_equipamento oe on oe.id = p.equipamento_id
                                where p.obra_id = _obra_id and p.data = _data
                                  and coalesce(p.equipe_id, oe.equipe_id) = e.id),
               'demandas', (select count(*) from public.demanda_item i
                             where i.obra_id = _obra_id and i.equipe_id = e.id and i.situacao = 'atendido'
                               and (i.atendido_em at time zone 'America/Sao_Paulo')::date = _data),
               'jornada', public.fn_jornada_json(j))
               order by en.nome nulls last, e.ordem, e.nome)
        from public.equipe e
        left join public.obra_frente f on f.id = e.frente_id
        left join public.encarregado en on en.id = e.encarregado_id
        left join public.equipe_jornada j on j.equipe_id = e.id and j.data = _data
       where e.obra_id = _obra_id and e.ativo and not coalesce(e.is_sistema, false)), '[]'::jsonb));
end $function$;

-- o cadastro do tipo de equipe aceita o modo da jornada (`jornada_modo`)
CREATE OR REPLACE FUNCTION public.conserva_tipo_salvar(_obra_id uuid, _tipo jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid := nullif(_tipo->>'id', '')::uuid;
  v_nome text := nullif(btrim(_tipo->>'nome'), '');
  v_modo text := nullif(btrim(_tipo->>'jornada_modo'), '');
begin
  if not coalesce(public.pode_gerir_acompanhamento(_obra_id), false) then
    raise exception 'Sem permissão para alterar os tipos de equipe desta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_tipo) is distinct from 'object' then
    raise exception '_tipo deve ser um objeto com o nome, o pacote de serviços e os recursos do tipo de equipe';
  end if;
  if v_modo is not null and v_modo not in ('padrao', 'zero', 'automatica') then
    raise exception 'Abertura de jornada inválida: % (use padrao, zero ou automatica)', v_modo;
  end if;
  if v_id is null then
    if v_nome is null then raise exception 'Informe o nome do tipo de equipe'; end if;
    insert into public.obra_frente (obra_id, nome, layout, executor, ordem, ativa, jornada_modo)
    values (_obra_id, v_nome, coalesce(nullif(_tipo->>'layout', ''), 'contagem'),
            coalesce(nullif(_tipo->>'executor', ''), 'equipe'),
            coalesce(nullif(_tipo->>'ordem', '')::integer,
                     (select coalesce(max(ordem), 0) + 1 from public.obra_frente where obra_id = _obra_id)),
            coalesce((_tipo->>'ativa')::boolean, true), coalesce(v_modo, 'padrao'))
    returning id into v_id;
  else
    if _tipo ? 'nome' and v_nome is null then raise exception 'Informe o nome do tipo de equipe'; end if;
    update public.obra_frente f set
      nome = case when _tipo ? 'nome' then v_nome else f.nome end,
      layout = case when _tipo ? 'layout' then coalesce(nullif(_tipo->>'layout', ''), f.layout) else f.layout end,
      executor = case when _tipo ? 'executor' then coalesce(nullif(_tipo->>'executor', ''), f.executor) else f.executor end,
      ordem = case when _tipo ? 'ordem' then coalesce(nullif(_tipo->>'ordem', '')::integer, f.ordem) else f.ordem end,
      ativa = case when _tipo ? 'ativa' then coalesce((_tipo->>'ativa')::boolean, true) else f.ativa end,
      jornada_modo = coalesce(v_modo, f.jornada_modo)
     where f.id = v_id and f.obra_id = _obra_id;
    if not found then raise exception 'Tipo de equipe não encontrado nesta obra'; end if;
  end if;
  if _tipo ? 'servicos' then perform public.conserva_frente_servicos_salvar(v_id, _tipo->'servicos'); end if;
  if _tipo ? 'recursos' then perform public.conserva_frente_recursos_salvar(v_id, _tipo->'recursos'); end if;
  return v_id;
end
$function$;

-- ─── 2. material igual à quantidade do serviço ───────────────────────────────────────────────────────────────────

alter table public.servico_parametro
  add column if not exists material_pela_quantidade boolean not null default false;
comment on column public.servico_parametro.material_pela_quantidade is
  'O material controlado é lançado com a mesma quantidade do serviço (serviço medido na unidade do material): ninguém digita.';

CREATE OR REPLACE FUNCTION public.fn_servico_parametro_antes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_item record; v_rec record;
begin
  select obra_id, tipo into v_item from public.item_orcamentario where id = new.item_orcamentario_id;
  if v_item.obra_id is null then raise exception 'Serviço do orçamento inexistente'; end if;
  if v_item.tipo <> 'servico_grupo' then raise exception 'Só serviços (agrupadores) são parametrizados'; end if;
  new.obra_id := v_item.obra_id;
  if new.controla_material then
    if new.material_recurso_id is null then
      raise exception 'Escolha o material controlado do serviço';
    end if;
    select obra_id, grupo, unidade into v_rec from public.recurso where id = new.material_recurso_id;
    if v_rec.obra_id is distinct from new.obra_id then raise exception 'Material de outra obra'; end if;
    if v_rec.grupo <> 'MATERIAL' then raise exception 'O recurso escolhido não é um material'; end if;
    new.material_unidade := coalesce(nullif(trim(new.material_unidade), ''), v_rec.unidade);
  else
    new.material_recurso_id := null;
    new.material_unidade := null;
    new.material_pela_quantidade := false;
  end if;
  -- material igual à quantidade do serviço: quem lança não digita, então não há o que exigir
  if new.material_pela_quantidade then
    new.material_obrigatorio := false;
  end if;
  -- forma de medir
  if new.modo_medicao <> 'quantidade' and new.modo_lancamento = 'viagens' then
    raise exception 'Serviço lançado por viagens é medido pela quantidade das viagens: a forma de medir fica em "quantidade"';
  end if;
  if new.modo_medicao = 'quantidade' then
    new.medida_fator := 1;
    new.pede_lado := false; new.pede_faixa := false; new.pede_chuva := false; new.pede_gps := false;
  elsif new.modo_medicao = 'contagem' then
    new.medida_fator := 1;
  else
    -- extensão e dimensões são medidas no eixo
    new.exige_local := true;
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $function$;

-- O material do lançamento acompanha a quantidade. Roda no fim da transação (gatilho adiado) porque quem grava a
-- produção apaga e regrava os materiais logo depois: assim vale o que ficou, por qualquer caminho.
create or replace function public.fn_acomp_prod_material_pela_qtd()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_prod record;
  v_par record;
begin
  -- o mesmo gatilho serve às duas tabelas: o lançamento e o material dele
  if tg_table_name = 'acompanhamento_producao' then
    v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_id := old.producao_id;
  else
    v_id := new.producao_id;
  end if;
  -- a produção lida de outro sistema e a exclusão da obra não passam por aqui
  if coalesce(current_setting('infrawork.siga_sync', true), '') = '1'
     or coalesce(current_setting('infrawork.excluindo_obra', true), '') = '1' then
    return null;
  end if;
  select p.id, p.item_orcamentario_id, p.quantidade into v_prod from public.acompanhamento_producao p where p.id = v_id;
  if v_prod.id is null then return null; end if;
  select sp.material_recurso_id, sp.material_unidade into v_par
    from public.servico_parametro sp
   where sp.item_orcamentario_id = v_prod.item_orcamentario_id
     and sp.controla_material and sp.material_pela_quantidade and sp.material_recurso_id is not null;
  if not found then return null; end if;
  -- já está como deve: nada a fazer (é o que encerra a volta quando este gatilho regrava o material)
  if coalesce(v_prod.quantidade, 0) > 0 then
    if (select count(*) = 1 and bool_and(m.recurso_id = v_par.material_recurso_id and m.quantidade = v_prod.quantidade)
          from public.acompanhamento_producao_material m where m.producao_id = v_id) then
      return null;
    end if;
  elsif not exists (select 1 from public.acompanhamento_producao_material m where m.producao_id = v_id) then
    return null;
  end if;
  delete from public.acompanhamento_producao_material where producao_id = v_id;
  if coalesce(v_prod.quantidade, 0) > 0 then
    insert into public.acompanhamento_producao_material (producao_id, recurso_id, nome, quantidade, unidade)
    values (v_id, v_par.material_recurso_id, '', v_prod.quantidade, v_par.material_unidade);
  end if;
  return null;
end $function$;
revoke execute on function public.fn_acomp_prod_material_pela_qtd() from public, anon, authenticated;

drop trigger if exists trg_acomp_prod_material_pela_qtd on public.acompanhamento_producao;
create constraint trigger trg_acomp_prod_material_pela_qtd
  after insert or update on public.acompanhamento_producao
  deferrable initially deferred
  for each row execute function public.fn_acomp_prod_material_pela_qtd();

drop trigger if exists trg_acomp_prod_mat_pela_qtd on public.acompanhamento_producao_material;
create constraint trigger trg_acomp_prod_mat_pela_qtd
  after insert or update or delete on public.acompanhamento_producao_material
  deferrable initially deferred
  for each row execute function public.fn_acomp_prod_material_pela_qtd();

CREATE OR REPLACE FUNCTION public.conserva_servico_salvar(_obra_id uuid, _servico jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_desc text;
  v_un text;
  v_cod text;
  v_qtd numeric;
  v_serv uuid;
  v_item_id uuid;
  v_desc_atual text;
  v_un_atual text;
  n integer;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para cadastrar serviços nesta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_servico) is distinct from 'object' then
    raise exception '_servico deve ser um objeto com a descrição, a unidade e a forma de medir';
  end if;
  if (select modalidade from public.obras where id = _obra_id) is distinct from 'conserva' then
    raise exception 'Serviço sem composição só é cadastrado em obra de conserva: nas demais, o serviço vem do orçamento';
  end if;
  if nullif(_servico->>'preco_venda', '') is not null or nullif(_servico->>'venda_unitaria', '') is not null then
    raise exception 'O preço de venda não é gravado no serviço: ele fica na planilha de venda do orçamento';
  end if;
  v_id := nullif(_servico->>'id', '')::uuid;
  v_desc := nullif(btrim(_servico->>'descricao'), '');
  v_un := nullif(btrim(_servico->>'unidade'), '');
  v_cod := nullif(btrim(_servico->>'codigo'), '');
  v_qtd := nullif(_servico->>'quantidade', '')::numeric;
  if v_qtd < 0 then raise exception 'A quantidade do serviço não pode ser negativa'; end if;

  if v_id is null then
    if v_desc is null then raise exception 'Informe a descrição do serviço'; end if;
    if v_un is null then raise exception 'Informe a unidade do serviço'; end if;
  else
    select i.id, i.servico_id, i.descricao, i.unidade_referencia into v_item_id, v_serv, v_desc_atual, v_un_atual
      from public.item_orcamentario i
     where i.id = v_id and i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null;
    if v_item_id is null then raise exception 'Serviço não encontrado nesta obra'; end if;
  end if;

  if v_serv is null then
    -- o serviço de custo, sem composição
    if v_cod is null then
      perform pg_advisory_xact_lock(hashtext('conserva_servico:' || _obra_id::text));
      select coalesce(max(substring(codigo from '^CS([0-9]+)$')::integer), 0) + 1 into n
        from public.servico where obra_id = _obra_id;
      v_cod := 'CS' || lpad(n::text, 3, '0');
    elsif exists (select 1 from public.servico where obra_id = _obra_id and codigo = v_cod) then
      raise exception 'Já existe um serviço com o código "%" nesta obra', v_cod;
    end if;
    if coalesce(v_un, v_un_atual) is null then
      raise exception 'Informe a unidade do serviço';
    end if;
    insert into public.servico (obra_id, codigo, nome, unidade)
    values (_obra_id, v_cod, coalesce(v_desc, v_desc_atual), coalesce(v_un, v_un_atual))
    returning id into v_serv;
  elsif not exists (select 1 from public.cpu c where c.servico_id = v_serv)
    and not exists (select 1 from public.servico_cpu_link l where l.servico_id = v_serv) then
    -- serviço sem composição: o nome, a unidade e o código acompanham o cadastro (com composição, não: são dela)
    if v_cod is not null
       and exists (select 1 from public.servico where obra_id = _obra_id and codigo = v_cod and id <> v_serv) then
      raise exception 'Já existe um serviço com o código "%" nesta obra', v_cod;
    end if;
    update public.servico
       set nome = coalesce(v_desc, nome), unidade = coalesce(v_un, unidade), codigo = coalesce(v_cod, codigo)
     where id = v_serv
       and (nome is distinct from coalesce(v_desc, nome) or unidade is distinct from coalesce(v_un, unidade)
            or codigo is distinct from coalesce(v_cod, codigo));
  end if;

  if v_id is null then
    insert into public.item_orcamentario
      (obra_id, tipo, descricao, servico_id, unidade_referencia, qtd_ref_modo, quantidade_referencia)
    values (_obra_id, 'servico_grupo', v_desc, v_serv, v_un, 'manual', coalesce(v_qtd, 0))
    returning id into v_id;
  else
    update public.item_orcamentario
       set descricao = coalesce(v_desc, descricao),
           servico_id = v_serv,
           unidade_referencia = coalesce(v_un, unidade_referencia),
           quantidade_referencia = case when v_qtd is not null and qtd_ref_modo = 'manual' then v_qtd
                                        else quantidade_referencia end
     where id = v_id
       and (descricao is distinct from coalesce(v_desc, descricao)
            or servico_id is distinct from v_serv
            or unidade_referencia is distinct from coalesce(v_un, unidade_referencia)
            or (v_qtd is not null and qtd_ref_modo = 'manual' and quantidade_referencia is distinct from v_qtd));
  end if;

  -- parametrização do lançamento: o que não veio fica como está (ou no padrão, se a linha é nova). Os valores vêm
  -- direto do pedido: num `on conflict`, a linha proposta já teria passado pelo gatilho com a forma padrão.
  if exists (select 1 from public.servico_parametro where item_orcamentario_id = v_id) then
    update public.servico_parametro p set
      modo_medicao = case when _servico ? 'modo_medicao'
                          then coalesce(nullif(_servico->>'modo_medicao', ''), 'quantidade') else p.modo_medicao end,
      medida_fator = case when _servico ? 'medida_fator'
                          then coalesce(nullif(_servico->>'medida_fator', '')::numeric, 1) else p.medida_fator end,
      pede_lado = case when _servico ? 'pede_lado' then coalesce((_servico->>'pede_lado')::boolean, false) else p.pede_lado end,
      pede_faixa = case when _servico ? 'pede_faixa' then coalesce((_servico->>'pede_faixa')::boolean, false) else p.pede_faixa end,
      pede_chuva = case when _servico ? 'pede_chuva' then coalesce((_servico->>'pede_chuva')::boolean, false) else p.pede_chuva end,
      pede_gps = case when _servico ? 'pede_gps' then coalesce((_servico->>'pede_gps')::boolean, false) else p.pede_gps end,
      exige_local = case when _servico ? 'exige_local' then coalesce((_servico->>'exige_local')::boolean, false) else p.exige_local end,
      habilita_obs = case when _servico ? 'habilita_obs' then coalesce((_servico->>'habilita_obs')::boolean, true) else p.habilita_obs end,
      controla_material = case when _servico ? 'controla_material'
                               then coalesce((_servico->>'controla_material')::boolean, false) else p.controla_material end,
      material_recurso_id = case when _servico ? 'material_recurso_id'
                                 then nullif(_servico->>'material_recurso_id', '')::uuid else p.material_recurso_id end,
      material_unidade = case when _servico ? 'material_unidade'
                              then nullif(btrim(_servico->>'material_unidade'), '') else p.material_unidade end,
      material_obrigatorio = case when _servico ? 'material_obrigatorio'
                                  then coalesce((_servico->>'material_obrigatorio')::boolean, true) else p.material_obrigatorio end,
      material_pela_quantidade = case when _servico ? 'material_pela_quantidade'
                                      then coalesce((_servico->>'material_pela_quantidade')::boolean, false)
                                      else p.material_pela_quantidade end,
      meta_diaria = case when _servico ? 'meta_diaria' then nullif(_servico->'meta_diaria', 'null'::jsonb) else p.meta_diaria end,
      texto_diario = case when _servico ? 'texto_diario' then nullif(btrim(_servico->>'texto_diario'), '') else p.texto_diario end
     where p.item_orcamentario_id = v_id;
  else
    insert into public.servico_parametro
      (item_orcamentario_id, obra_id, modo_medicao, medida_fator, pede_lado, pede_faixa, pede_chuva, pede_gps,
       exige_local, habilita_obs, controla_material, material_recurso_id, material_unidade, material_obrigatorio,
       material_pela_quantidade,
       meta_diaria, texto_diario)
    values (
      v_id, _obra_id,
      coalesce(nullif(_servico->>'modo_medicao', ''), 'quantidade'),
      coalesce(nullif(_servico->>'medida_fator', '')::numeric, 1),
      coalesce((_servico->>'pede_lado')::boolean, false),
      coalesce((_servico->>'pede_faixa')::boolean, false),
      coalesce((_servico->>'pede_chuva')::boolean, false),
      coalesce((_servico->>'pede_gps')::boolean, false),
      coalesce((_servico->>'exige_local')::boolean, false),
      coalesce((_servico->>'habilita_obs')::boolean, true),
      coalesce((_servico->>'controla_material')::boolean, false),
      nullif(_servico->>'material_recurso_id', '')::uuid,
      nullif(btrim(_servico->>'material_unidade'), ''),
      coalesce((_servico->>'material_obrigatorio')::boolean, true),
      coalesce((_servico->>'material_pela_quantidade')::boolean, false),
      nullif(_servico->'meta_diaria', 'null'::jsonb),
      nullif(btrim(_servico->>'texto_diario'), ''));
  end if;
  return v_id;
end
$function$;

-- ─── 3. catálogo do app ──────────────────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.campo_catalogo(_obra_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v jsonb;
  v_modo text;
  v_carreteiro text;
  v_parte text;
  v_eqs uuid[];
  v_login text;
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes(_obra_id);
  v_login := case when v_eqs is null then null
                  when exists (select 1 from public.equipe q where q.obra_id = _obra_id and q.user_id = auth.uid()
                                  and q.ativo) then 'equipe'
                  else 'encarregado' end;
  select gravacao, gravacao_carreteiro, gravacao_parte_diaria into v_modo, v_carreteiro, v_parte
    from public.integracao_obra where obra_id = _obra_id;
  with sv as (
    select i.ordem, i.codigo as cod, coalesce(p.modo_medicao, 'quantidade') as modo_medicao,
           jsonb_build_object(
               'id', i.id, 'codigo', i.codigo, 'descricao', i.descricao,
               'unidade', coalesce(s.unidade, i.unidade_referencia),
               'modo_lancamento', coalesce(p.modo_lancamento, 'quantidade'),
               'controla_material', coalesce(p.controla_material, false),
               'material', case when p.controla_material then jsonb_build_object(
                             'id', r.id, 'nome', r.nome, 'unidade', coalesce(p.material_unidade, r.unidade)) end,
               'material_obrigatorio', coalesce(p.material_obrigatorio, true),
               'material_pela_quantidade', coalesce(p.material_pela_quantidade, false),
               'habilita_obs', coalesce(p.habilita_obs, true),
               'exige_local', coalesce(p.exige_local, false),
               'medicao_viagem', coalesce(p.medicao_viagem, 'volume')) as base,
           jsonb_build_object(
               'modo_medicao', p.modo_medicao, 'medida_fator', p.medida_fator,
               'pede_lado', p.pede_lado, 'pede_faixa', p.pede_faixa,
               'pede_chuva', p.pede_chuva, 'pede_gps', p.pede_gps) as medida
      from public.item_orcamentario i
      join public.servico s on s.id = i.servico_id
      left join public.servico_parametro p on p.item_orcamentario_id = i.id
      left join public.recurso r on r.id = p.material_recurso_id
     where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
       and (v_modo is null
            or coalesce(p.modo_lancamento, 'quantidade') = 'viagens'
            or (v_modo <> 'desligada' and exists (
                  select 1 from public.integracao_de_para d
                   where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = i.id and not d.ignorado)))
  )
  select jsonb_build_object(
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome, 'empresa_id', o.empresa_id,
                                      'modalidade', o.modalidade,
                                      'aponta_encarregado', o.aponta_encarregado,
                                      'producao_externa', case when v_modo is not null then 'siga' end,
                                      'gravacao_externa', v_modo,
                                      'carreteiro_externo', v_carreteiro,
                                      'parte_diaria_externa', v_parte,
                                      'organograma', exists (
                                         select 1 from public.equipe q
                                          where q.obra_id = o.id and q.ativo and q.frente_id is not null))
               from public.obras o where o.id = _obra_id),
    'servicos', coalesce((
      select jsonb_agg(sv.base order by sv.ordem, sv.cod) from sv where sv.modo_medicao = 'quantidade'), '[]'::jsonb),
    'servicos_medida', coalesce((
      select jsonb_agg(sv.base || sv.medida order by sv.ordem, sv.cod) from sv where sv.modo_medicao <> 'quantidade'),
      '[]'::jsonb),
    'frentes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id, 'nome', f.nome,
               'contrato', case when c.id is not null then
                             jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome) end,
               'layout', f.layout, 'executor', f.executor,
               'servicos', coalesce((
                 select jsonb_agg(fs.item_orcamentario_id order by fs.ordem, fs.item_orcamentario_id)
                   from public.obra_frente_servico fs where fs.frente_id = f.id), '[]'::jsonb),
               'rotulos', coalesce((
                 select jsonb_object_agg(fs.item_orcamentario_id, fs.rotulo)
                   from public.obra_frente_servico fs where fs.frente_id = f.id and fs.rotulo is not null),
                 '{}'::jsonb))
             order by f.ordem, f.nome)
        from public.obra_frente f
        left join public.obra_contrato c on c.id = f.contrato_id
       where f.obra_id = _obra_id and f.ativa
         and (v_eqs is null
              or f.id in (select q.frente_id from public.equipe q where q.id = any(v_eqs))
              or not exists (select 1 from public.equipe q where q.id = any(v_eqs) and q.frente_id is not null))),
      '[]'::jsonb),
    'equipamentos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'apelido', e.apelido, 'prefixo', fv.prefixo, 'tipo', fv.tipo, 'modelo', fv.modelo,
               'equipe_id', e.equipe_id)
             order by e.apelido)
        from public.obra_equipamento e
        left join public.frota_veiculo fv on fv.id = e.veiculo_id
       where e.obra_id = _obra_id and e.ativo and (v_eqs is null or e.equipe_id = any(v_eqs))), '[]'::jsonb),
    'equipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'nome', e.nome, 'encarregado_id', e.encarregado_id,
               'frente_id', e.frente_id, 'base', e.base,
               'contrato', case when c.id is not null then
                             jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome) end,
               'fiscais', coalesce((
                 select jsonb_agg(jsonb_build_object('nome', fi.nome, 'equipamento_id', fi.equipamento_id)
                                  order by fi.ordem, fi.nome)
                   from public.equipe_fiscal fi where fi.equipe_id = e.id), '[]'::jsonb),
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'equipe' and d.interno_id = e.id))
             order by e.ordem, e.nome)
        from public.equipe e
        left join public.obra_contrato c on c.id = e.contrato_id
       where e.obra_id = _obra_id and e.ativo and not coalesce(e.is_sistema, false)
         and (v_eqs is null or e.id = any(v_eqs))), '[]'::jsonb),
    'encarregados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', en.id, 'nome', en.nome, 'apelido', en.apelido,
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'encarregado' and d.interno_id = en.id))
             order by en.nome)
        from public.encarregado en
       where en.obra_id = _obra_id and en.ativo
         and (v_eqs is null or en.id in (select q.encarregado_id from public.equipe q where q.id = any(v_eqs)))),
      '[]'::jsonb),
    'locais', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'nome', t.nome, 'tipo', t.tipo, 'ordem', t.ordem,
               'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
               'unidade_espaco_padrao', t.unidade_espaco_padrao, 'unidade_custom_label', t.unidade_custom_label,
               'unidade_custom_divisor_m', t.unidade_custom_divisor_m,
               'marcador_valor_inicial', t.marcador_valor_inicial, 'geometry_sentido', t.geometry_sentido,
               'lado_rotulos', t.lado_rotulos,
               'eixo_versao', public.fn_eixo_versao(t.id),
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'local' and d.interno_id = t.id))
             order by t.tipo, t.ordem, t.nome)
        from public.obra_trecho t where t.obra_id = _obra_id), '[]'::jsonb),
    'veiculos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'prefixo', v.prefixo, 'placa', v.placa, 'tipo', v.tipo, 'modelo', v.modelo,
               'proprietario', v.proprietario, 'capacidade_m3', v.capacidade_m3, 'capacidade_t', v.capacidade_t)
             order by v.prefixo)
        from public.veiculos_da_obra(_obra_id) v), '[]'::jsonb),
    'origens_destinos', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'nome', l.nome, 'tipo', l.tipo, 'trecho_id', l.trecho_id,
                                       'estaca_acesso_m', l.estaca_acesso_m, 'distancia_acesso_km', l.distancia_acesso_km)
             order by l.nome)
        from public.transporte_local l where l.obra_id = _obra_id and l.ativo), '[]'::jsonb),
    'rotas', coalesce((
      select jsonb_agg(jsonb_build_object('origem_id', r.origem_id, 'destino_id', r.destino_id, 'dmt_km', r.dmt_km))
        from public.transporte_rota r where r.obra_id = _obra_id), '[]'::jsonb),
    'login', jsonb_build_object('tipo', v_login, 'equipes', to_jsonb(v_eqs))
  ) into v;
  return v || jsonb_build_object('versao', md5(v::text));
end $function$;
