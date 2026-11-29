-- 0074: Carreteiro e Parte Diária do SIGA no app de campo (etapa G1 do plano de 29/11/2026).
--   1. Modo por módulo e por obra: a Produção já tem o seu (gravacao); o Carreteiro e a Parte Diária ganham os
--      deles. Cada módulo nasce desligado e passa pela sua simulação.
--   2. integracao_documento: o registro de cada ficha de carreteiro e de cada parte diária enviada pelo app. O SIGA
--      não tem coluna para o id do envio nessas tabelas; com o registro, reenviar o mesmo id não grava de novo.
--   3. Viagens que viram produção: o serviço do carreteiro ligado (de-para) a um serviço do orçamento marcado como
--      "lançado por viagens" alimenta a produção da obra, como as viagens do InfraWork. A fonte é o SIGA, lido na
--      rodada automática: entram as fichas do nosso app, do Monito e do SIGA web, e a ficha excluída lá sai daqui.
-- Os módulos só inserem no SIGA: alterar e excluir continua no SIGA web.

-- ── 1. Modo por módulo ───────────────────────────────────────────────────────────────────────────────────────
alter table public.integracao_obra
  add column gravacao_carreteiro text not null default 'desligada',
  add column gravacao_parte_diaria text not null default 'desligada',
  add constraint chk_integracao_obra_gravacao_carreteiro
    check (gravacao_carreteiro in ('desligada', 'simulacao', 'ligada')),
  add constraint chk_integracao_obra_gravacao_parte_diaria
    check (gravacao_parte_diaria in ('desligada', 'simulacao', 'ligada'));
comment on column public.integracao_obra.gravacao_carreteiro is
  'Carreteiro do SIGA no app de campo: desligada (o cartão não lança), simulacao (confere e calcula, sem gravar), ligada.';
comment on column public.integracao_obra.gravacao_parte_diaria is
  'Parte Diária do SIGA no app de campo: desligada, simulacao ou ligada.';

-- Liga, simula ou desliga um módulo da obra no SIGA: god e administrador da empresa.
drop function public.siga_gravacao_definir(uuid, text);
create function public.siga_gravacao_definir(_obra_id uuid, _modo text, _modulo text default 'producao') returns void
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if not (public.auth_role() in ('god'::public.role_enum, 'adm'::public.role_enum) and public.pode_planejar_obra(_obra_id)) then
    raise exception 'Só o administrador da empresa liga ou desliga a gravação no SIGA' using errcode = '42501';
  end if;
  if _modo not in ('desligada', 'simulacao', 'ligada') then
    raise exception 'Modo de gravação inválido: %', _modo;
  end if;
  if _modulo not in ('producao', 'carreteiro', 'parte_diaria') then
    raise exception 'Módulo inválido: %', _modulo;
  end if;
  update integracao_obra
     set gravacao = case when _modulo = 'producao' then _modo else gravacao end,
         gravacao_carreteiro = case when _modulo = 'carreteiro' then _modo else gravacao_carreteiro end,
         gravacao_parte_diaria = case when _modulo = 'parte_diaria' then _modo else gravacao_parte_diaria end,
         updated_at = now()
   where obra_id = _obra_id;
  if not found then raise exception 'Esta obra não está ligada a um projeto do SIGA'; end if;
end
$$;

-- ── 2. Registro dos envios ───────────────────────────────────────────────────────────────────────────────────
create table public.integracao_documento (
  -- o id gerado no aparelho: é ele que impede o reenvio de gravar de novo
  id uuid primary key,
  obra_id uuid not null references public.obras(id) on delete cascade,
  integracao_id uuid not null references public.integracao(id) on delete cascade,
  tipo text not null,
  usuario_id uuid references public.profiles(id) on delete set null,
  -- quando foi salvo no aparelho (referência do prazo retroativo do SIGA)
  capturado_em timestamptz,
  -- a data do documento (ficha ou parte diária), para a tela
  data date,
  -- o que o app mandou
  payload jsonb not null,
  estado text not null,
  -- o que foi respondido ao app: números no SIGA, número e valor da ficha
  resposta jsonb,
  -- as linhas gravadas (ou, em simulação, as que seriam)
  enviado jsonb,
  rotulo text,
  created_at timestamptz not null default now(),
  processado_em timestamptz,
  constraint chk_integracao_documento_tipo check (tipo in ('carreteiro', 'parte_diaria_mve', 'parte_diaria_epp')),
  constraint chk_integracao_documento_estado check (estado in ('enviado', 'simulado', 'aguardando'))
);
comment on table public.integracao_documento is
  'Fichas de carreteiro e partes diárias enviadas ao sistema externo (SIGA) pelo app de campo, com o que foi gravado lá.';
create index ix_integracao_documento_obra on public.integracao_documento (obra_id, created_at desc);
create index ix_integracao_documento_aguardando on public.integracao_documento (integracao_id) where estado = 'aguardando';

alter table public.integracao_documento enable row level security;
-- leitura: quem acompanha a obra e quem enviou. Gravação: só pelo conector.
create policy integracao_documento_select on public.integracao_documento for select to authenticated
  using (usuario_id = (select auth.uid()) or obra_id in (select public.obras_permitidas('acompanhamento')));
revoke all on table public.integracao_documento from anon, authenticated;
grant select on table public.integracao_documento to authenticated;

create function public.siga_documento_gravar(
  _id uuid, _obra_id uuid, _integracao_id uuid, _tipo text, _usuario_id uuid, _capturado_em timestamptz, _data date,
  _payload jsonb, _estado text, _resposta jsonb, _enviado jsonb, _rotulo text
) returns void
language sql security definer
set search_path to 'public'
as $$
  insert into integracao_documento
    (id, obra_id, integracao_id, tipo, usuario_id, capturado_em, data, payload, estado, resposta, enviado, rotulo, processado_em)
  values (_id, _obra_id, _integracao_id, _tipo, _usuario_id, _capturado_em, _data, _payload, _estado, _resposta, _enviado,
          _rotulo, now())
  on conflict (id) do update
    set estado = excluded.estado, resposta = excluded.resposta, enviado = excluded.enviado, rotulo = excluded.rotulo,
        payload = excluded.payload, processado_em = now()
    -- o que já foi gravado no SIGA não volta a ser simulação nem espera
    where integracao_documento.estado <> 'enviado' or excluded.estado = 'enviado'
$$;
revoke execute on function public.siga_documento_gravar(uuid, uuid, uuid, text, uuid, timestamptz, date, jsonb, text, jsonb, jsonb, text)
  from public, anon, authenticated;

-- ── 3. Viagens do carreteiro que viram produção ──────────────────────────────────────────────────────────────
-- _linhas: [{ data, servico_id, volume, viagens }], uma por dia e serviço do SIGA, com TUDO que vale no projeto
-- (a função troca o conjunto: o que não veio sai). Só entra o serviço com de-para para um serviço do orçamento
-- marcado como "lançado por viagens"; a quantidade é o volume vezes o fator do de-para.
create function public.siga_aplicar_viagens(_obra_id uuid, _linhas jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  r record;
  v_id uuid;
  v_novos integer := 0; v_alterados integer := 0; v_removidos integer := 0;
  v_vivos uuid[] := '{}';
begin
  if not exists (select 1 from integracao_obra where obra_id = _obra_id) then
    raise exception 'Obra sem vínculo com o SIGA';
  end if;
  perform set_config('infrawork.viagens_sync', '1', true);
  perform set_config('infrawork.siga_sync', '1', true);

  for r in
    select (l->>'data')::date as data, d.interno_id as item,
           round(sum((l->>'volume')::numeric * coalesce(d.fator_conversao, 1)), 4) as quantidade,
           sum(coalesce((l->>'viagens')::integer, 1)) as viagens
      from jsonb_array_elements(coalesce(_linhas, '[]'::jsonb)) l
      join integracao_de_para d
        on d.obra_id = _obra_id and d.tipo = 'servico' and not d.ignorado
       and d.externo_id = (l->>'servico_id')::bigint
      join item_orcamentario i
        on i.id = d.interno_id and i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.servico_id is not null
      join servico_parametro p on p.item_orcamentario_id = i.id and p.modo_lancamento = 'viagens'
     where nullif(l->>'data', '') is not null and coalesce((l->>'volume')::numeric, 0) > 0
     group by 1, 2
  loop
    select id into v_id from acompanhamento_producao
     where obra_id = _obra_id and origem = 'viagens' and externo->>'fonte' = 'siga-carreteiro'
       and data = r.data and item_orcamentario_id = r.item;
    if v_id is null then
      insert into acompanhamento_producao (obra_id, data, item_orcamentario_id, servico_nome, quantidade, obs, origem, externo)
      values (_obra_id, r.data, r.item, '', r.quantidade, r.viagens || ' viagens (carreteiro do SIGA)', 'viagens',
              jsonb_build_object('fonte', 'siga-carreteiro', 'viagens', r.viagens))
      returning id into v_id;
      v_novos := v_novos + 1;
    else
      update acompanhamento_producao
         set quantidade = r.quantidade, obs = r.viagens || ' viagens (carreteiro do SIGA)',
             externo = jsonb_build_object('fonte', 'siga-carreteiro', 'viagens', r.viagens)
       where id = v_id and (quantidade is distinct from r.quantidade or (externo->>'viagens')::integer is distinct from r.viagens);
      if found then v_alterados := v_alterados + 1; end if;
    end if;
    v_vivos := v_vivos || v_id;
  end loop;

  delete from acompanhamento_producao
   where obra_id = _obra_id and origem = 'viagens' and externo->>'fonte' = 'siga-carreteiro' and not (id = any (v_vivos));
  get diagnostics v_removidos = row_count;

  perform set_config('infrawork.viagens_sync', '', true);
  perform set_config('infrawork.siga_sync', '', true);
  return jsonb_build_object('novos', v_novos, 'alterados', v_alterados, 'removidos', v_removidos);
end
$$;
revoke execute on function public.siga_aplicar_viagens(uuid, jsonb) from public, anon, authenticated;

-- ── 4. App de campo: o catálogo diz o modo de cada módulo ────────────────────────────────────────────────────
create or replace function public.campo_catalogo(_obra_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v jsonb;
  v_modo text;
  v_carreteiro text;
  v_parte text;
begin
  perform public.campo_assert(_obra_id);
  select gravacao, gravacao_carreteiro, gravacao_parte_diaria into v_modo, v_carreteiro, v_parte
    from public.integracao_obra where obra_id = _obra_id;
  select jsonb_build_object(
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome, 'empresa_id', o.empresa_id,
                                      'aponta_encarregado', o.aponta_encarregado,
                                      'producao_externa', case when v_modo is not null then 'siga' end,
                                      'gravacao_externa', v_modo,
                                      'carreteiro_externo', v_carreteiro,
                                      'parte_diaria_externa', v_parte)
               from public.obras o where o.id = _obra_id),
    'servicos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'codigo', i.codigo, 'descricao', i.descricao,
               'unidade', coalesce(s.unidade, i.unidade_referencia),
               'modo_lancamento', coalesce(p.modo_lancamento, 'quantidade'),
               'controla_material', coalesce(p.controla_material, false),
               'material', case when p.controla_material then jsonb_build_object(
                             'id', r.id, 'nome', r.nome, 'unidade', coalesce(p.material_unidade, r.unidade)) end,
               'material_obrigatorio', coalesce(p.material_obrigatorio, true),
               'habilita_obs', coalesce(p.habilita_obs, true),
               'exige_local', coalesce(p.exige_local, false),
               'medicao_viagem', coalesce(p.medicao_viagem, 'volume'))
             order by i.ordem, i.codigo)
        from public.item_orcamentario i
        join public.servico s on s.id = i.servico_id
        left join public.servico_parametro p on p.item_orcamentario_id = i.id
        left join public.recurso r on r.id = p.material_recurso_id
       where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
         and (v_modo is null
              or coalesce(p.modo_lancamento, 'quantidade') = 'viagens'
              or (v_modo <> 'desligada' and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = i.id and not d.ignorado)))),
      '[]'::jsonb),
    'equipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'nome', e.nome, 'encarregado_id', e.encarregado_id,
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'equipe' and d.interno_id = e.id))
             order by e.ordem, e.nome)
        from public.equipe e
       where e.obra_id = _obra_id and e.ativo and not coalesce(e.is_sistema, false)), '[]'::jsonb),
    'encarregados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', en.id, 'nome', en.nome, 'apelido', en.apelido,
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'encarregado' and d.interno_id = en.id))
             order by en.nome)
        from public.encarregado en
       where en.obra_id = _obra_id and en.ativo), '[]'::jsonb),
    'locais', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'nome', t.nome, 'tipo', t.tipo, 'ordem', t.ordem,
               'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
               'unidade_espaco_padrao', t.unidade_espaco_padrao, 'unidade_custom_label', t.unidade_custom_label,
               'unidade_custom_divisor_m', t.unidade_custom_divisor_m,
               'marcador_valor_inicial', t.marcador_valor_inicial, 'geometry_sentido', t.geometry_sentido,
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
        from public.transporte_rota r where r.obra_id = _obra_id), '[]'::jsonb)
  ) into v;
  return v || jsonb_build_object('versao', md5(v::text));
end $$;
