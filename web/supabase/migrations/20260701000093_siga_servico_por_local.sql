-- 0093 — Vínculo do serviço do SIGA por local.
--
-- Até aqui um serviço do SIGA ia para UM serviço do orçamento, qualquer que fosse o local do lançamento. Há obra em
-- que o mesmo serviço de lá ("Infraestrutura - OAE", em %) é lançado em locais diferentes (uma ponte e outra) e, aqui,
-- cada local é um serviço do orçamento (a infraestrutura de cada ponte). Agora o vínculo do serviço pode ter uma regra
-- por local:
--
--   1. integracao_de_para.externo_local_id: o trecho do SIGA em que a regra vale (só em serviço). Sem ele, é o vínculo
--      geral, como sempre. A chave passa a ser (obra, tipo, código, local): um serviço de lá pode ter o vínculo geral e
--      uma regra para cada local, cada um com o seu serviço daqui, o seu fator e a sua medida.
--   2. Leitura (siga_aplicar_producao, siga_reaplicar): vale a regra do local do lançamento; sem ela, o vínculo
--      geral. Regra "fora do orçamento" num local deixa só os lançamentos daquele local fora.
--   3. Gravação (siga_saida_lote): o serviço daqui ligado só por regra leva ao SIGA o serviço E o local da regra; o
--      lançamento não precisa de local. A trava (siga_exige_de_para) recusa o lançamento num local daqui ligado a
--      outro trecho do SIGA ("este serviço é lançado no SIGA no local X").
--   4. As viagens do carreteiro (sem local) usam só o vínculo geral (com regras por local, juntar só pelo código
--      contaria a mesma viagem mais de uma vez).
--   5. Pendências (vw_siga_pendencias): "fora do orçamento" é o da regra que vale para o lançamento.
--
-- Obra sem regra por local (todas até aqui) lê e grava exatamente como antes: em cada consulta há um só candidato,
-- o vínculo geral, escolhido pelos mesmos critérios. Nenhum lançamento muda por esta migração.

-- ── 1. A coluna e a chave ────────────────────────────────────────────────────────────────────────────────────
alter table public.integracao_de_para
  add column externo_local_id bigint,
  add column externo_local_nome text,
  add constraint chk_integracao_de_para_local check (externo_local_id is null or tipo = 'servico');
comment on column public.integracao_de_para.externo_local_id is
  'Serviço: o trecho do SIGA em que este vínculo vale. Nulo = vínculo geral (os locais sem regra própria).';
comment on column public.integracao_de_para.externo_local_nome is
  'Serviço com regra por local: o nome do trecho no SIGA (para mostrar; a gravação lê o nome atual lá).';

alter table public.integracao_de_para drop constraint uq_integracao_de_para;
create unique index uq_integracao_de_para
  on public.integracao_de_para (obra_id, tipo, externo_id, coalesce(externo_local_id, 0));

-- ── 2. Gravar o de-para ──────────────────────────────────────────────────────────────────────────────────────
-- Como na 0080, mais `externo_local_id` (e `externo_local_nome`) na linha: a regra do serviço para aquele trecho do
-- SIGA. `remover: true` apaga só a linha do mesmo local (a regra de um local, ou o vínculo geral).
create or replace function public.siga_de_para_salvar(_obra_id uuid, _linhas jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  l jsonb;
  v_tipo text;
  v_ext bigint;
  v_local bigint;
  v_nome text;
  v_interno uuid;
  v_gravados integer := 0;
  v_criados integer := 0;
  v_enc uuid;
  v_pedida text;
  v_medida text;
  v_atual record;
  v_modo text;
  v_servico text;
  v_un text;
  v_ok boolean;
  v_avisos jsonb := '[]'::jsonb;
begin
  if not public.pode_gerir_acompanhamento(_obra_id) then
    raise exception 'Sem permissão para alterar os vínculos desta obra' using errcode = '42501';
  end if;
  if not exists (select 1 from public.integracao_obra where obra_id = _obra_id) then
    raise exception 'Ligue a obra a um projeto do SIGA antes de vincular os cadastros';
  end if;

  for l in select * from jsonb_array_elements(coalesce(_linhas, '[]'::jsonb)) loop
    v_tipo := l->>'tipo';
    v_ext := (l->>'externo_id')::bigint;
    v_local := nullif(l->>'externo_local_id', '')::bigint;
    v_nome := nullif(trim(l->>'externo_nome'), '');
    v_interno := nullif(l->>'interno_id', '')::uuid;
    if v_tipo is null or v_ext is null then raise exception 'De-para sem tipo ou sem o código do SIGA'; end if;
    if v_local is not null and v_tipo <> 'servico' then
      raise exception 'Só o serviço tem vínculo por local ("%" é %)', coalesce(v_nome, v_ext::text), v_tipo;
    end if;

    if coalesce((l->>'remover')::boolean, false) then
      delete from public.integracao_de_para
       where obra_id = _obra_id and tipo = v_tipo and externo_id = v_ext and externo_local_id is not distinct from v_local;
      continue;
    end if;
    if v_nome is null then raise exception 'De-para sem o nome que veio do SIGA'; end if;

    if v_interno is null and coalesce((l->>'criar')::boolean, false) then
      if v_tipo = 'encarregado' then
        select id into v_interno from public.encarregado where obra_id = _obra_id and lower(nome) = lower(v_nome);
        if v_interno is null then
          insert into public.encarregado (obra_id, nome) values (_obra_id, v_nome) returning id into v_interno;
          v_criados := v_criados + 1;
        end if;
      elsif v_tipo = 'equipe' then
        select id into v_interno from public.equipe where obra_id = _obra_id and lower(nome) = lower(v_nome);
        if v_interno is null then
          insert into public.equipe (obra_id, nome, tipo, ordem)
          values (_obra_id, v_nome, coalesce(nullif(l->>'equipe_tipo', ''), 'Geral'),
                  coalesce((select max(ordem) + 1 from public.equipe where obra_id = _obra_id), 0))
          returning id into v_interno;
          v_criados := v_criados + 1;
        end if;
      else
        raise exception 'Só equipe e encarregado podem ser criados a partir do SIGA';
      end if;
    end if;

    if v_interno is not null then
      if v_tipo = 'servico' and not exists (
           select 1 from public.item_orcamentario where id = v_interno and obra_id = _obra_id and tipo = 'servico_grupo') then
        raise exception 'O serviço "%" precisa ser ligado a um serviço (agrupador) do orçamento desta obra', v_nome;
      elsif v_tipo = 'equipe' and not exists (
           select 1 from public.equipe where id = v_interno and obra_id = _obra_id) then
        raise exception 'A equipe ligada a "%" não é desta obra', v_nome;
      elsif v_tipo = 'encarregado' and not exists (
           select 1 from public.encarregado where id = v_interno and obra_id = _obra_id) then
        raise exception 'O encarregado ligado a "%" não é desta obra', v_nome;
      elsif v_tipo = 'local' and not exists (
           select 1 from public.obra_trecho where id = v_interno and obra_id = _obra_id) then
        raise exception 'O local ligado a "%" não é desta obra', v_nome;
      end if;
    end if;

    -- a medida que vai ao SIGA (só serviço ligado a um serviço daqui com forma de medir tem outra além da quantidade)
    v_pedida := nullif(btrim(l->>'medida'), '');
    if v_pedida is not null and v_pedida not in ('quantidade', 'comprimento', 'area', 'volume') then
      raise exception 'Medida inválida para "%": % (use quantidade, comprimento, area ou volume)', v_nome, v_pedida;
    end if;
    select medida, externo_unidade into v_atual
      from public.integracao_de_para
     where obra_id = _obra_id and tipo = v_tipo and externo_id = v_ext and externo_local_id is not distinct from v_local;
    v_medida := coalesce(v_pedida, v_atual.medida, 'quantidade');
    if v_medida <> 'quantidade' then
      if v_tipo <> 'servico' then
        if v_pedida is not null then
          raise exception 'A medida que vai ao SIGA só vale para serviço ("%" é %)', v_nome, v_tipo;
        end if;
        v_medida := 'quantidade';
      elsif v_interno is null or coalesce((l->>'ignorado')::boolean, false) then
        if v_pedida is not null then
          raise exception 'Ligue "%" a um serviço daqui antes de escolher a medida que vai ao SIGA', v_nome;
        end if;
        v_medida := 'quantidade';
      else
        select coalesce(p.modo_medicao, 'quantidade'), i.descricao into v_modo, v_servico
          from public.item_orcamentario i
          left join public.servico_parametro p on p.item_orcamentario_id = i.id
         where i.id = v_interno;
        v_ok := case v_medida
                  when 'comprimento' then v_modo in ('extensao', 'extensao_largura', 'dimensoes')
                  when 'area' then v_modo in ('extensao_largura', 'dimensoes')
                  when 'volume' then v_modo = 'dimensoes'
                  else true end;
        if not v_ok then
          if v_pedida is null then
            -- a forma de medir do serviço mudou (ou o vínculo foi trocado): a medida guardada não serve mais
            v_medida := 'quantidade';
          elsif v_medida = 'comprimento' then
            raise exception 'O serviço "%" não é medido por extensão (forma de medir: %): o comprimento só vai ao SIGA de serviço medido por extensão, extensão × largura ou dimensões',
              v_servico, v_modo;
          elsif v_medida = 'area' then
            raise exception 'A área precisa da largura: o serviço "%" é medido por % (só extensão × largura e dimensões têm largura)',
              v_servico, v_modo;
          else
            raise exception 'O volume precisa do comprimento, da largura e da espessura: só serviço medido por dimensões manda o volume (o serviço "%" é medido por %)',
              v_servico, v_modo;
          end if;
        end if;
        if v_medida <> 'quantidade' then
          -- a unidade de lá é texto livre: avisa, não recusa
          v_un := lower(regexp_replace(translate(coalesce(nullif(trim(l->>'externo_unidade'), ''), v_atual.externo_unidade, ''),
                                                 '²³', '23'), '[\s.]', '', 'g'));
          if not (case v_medida
                    when 'comprimento' then v_un in ('m', 'ml', 'metro', 'metros', 'metrolinear')
                    when 'area' then v_un in ('m2', 'mq', 'metroquadrado', 'metrosquadrados')
                    else v_un in ('m3', 'metrocubico', 'metroscubicos') end) then
            v_avisos := v_avisos || to_jsonb(format(
              'O serviço "%s" está em "%s" no SIGA e vai receber %s: confira se é essa a unidade de lá.',
              v_nome, coalesce(nullif(coalesce(nullif(trim(l->>'externo_unidade'), ''), v_atual.externo_unidade), ''), 'sem unidade'),
              case v_medida when 'comprimento' then 'o comprimento em m' when 'area' then 'a área em m²'
                            else 'o volume em m³' end));
          end if;
        end if;
      end if;
    end if;

    insert into public.integracao_de_para (obra_id, tipo, externo_id, externo_local_id, externo_nome, externo_local_nome,
                                           externo_unidade, interno_id, fator_conversao, medida, principal, ignorado,
                                           dados, atualizado_por, updated_at)
    values (_obra_id, v_tipo, v_ext, v_local, v_nome, nullif(trim(l->>'externo_local_nome'), ''),
            nullif(trim(l->>'externo_unidade'), ''), v_interno,
            coalesce((l->>'fator_conversao')::numeric, 1), v_medida, coalesce((l->>'principal')::boolean, false),
            coalesce((l->>'ignorado')::boolean, false), l->'dados', auth.uid(), now())
    on conflict (obra_id, tipo, externo_id, (coalesce(externo_local_id, 0))) do update
      set externo_nome = excluded.externo_nome,
          externo_local_nome = coalesce(excluded.externo_local_nome, integracao_de_para.externo_local_nome),
          externo_unidade = coalesce(excluded.externo_unidade, integracao_de_para.externo_unidade),
          interno_id = excluded.interno_id,
          fator_conversao = excluded.fator_conversao,
          medida = excluded.medida,
          principal = excluded.principal,
          ignorado = excluded.ignorado,
          dados = coalesce(excluded.dados, integracao_de_para.dados),
          atualizado_por = auth.uid(),
          updated_at = now();
    v_gravados := v_gravados + 1;

    -- um só "de gravação" por registro do InfraWork
    if v_interno is not null and coalesce((l->>'principal')::boolean, false) then
      update public.integracao_de_para set principal = false
       where obra_id = _obra_id and tipo = v_tipo and interno_id = v_interno and principal
         and not (externo_id = v_ext and externo_local_id is not distinct from v_local);
    end if;
  end loop;

  -- a equipe que veio do SIGA com encarregado ganha o encarregado, se ainda não tem
  for l in select * from jsonb_array_elements(coalesce(_linhas, '[]'::jsonb)) loop
    if l->>'tipo' = 'equipe' and nullif(l->'dados'->>'encarregado_id', '') is not null then
      select d.interno_id into v_enc from public.integracao_de_para d
       where d.obra_id = _obra_id and d.tipo = 'encarregado'
         and d.externo_id = (l->'dados'->>'encarregado_id')::bigint;
      if v_enc is not null then
        update public.equipe e set encarregado_id = v_enc
          from public.integracao_de_para d
         where d.obra_id = _obra_id and d.tipo = 'equipe' and d.externo_id = (l->>'externo_id')::bigint
           and e.id = d.interno_id and e.encarregado_id is null;
      end if;
    end if;
  end loop;

  return jsonb_build_object('gravados', v_gravados, 'criados', v_criados,
                            'reaplicados', public.siga_reaplicar(_obra_id), 'avisos', v_avisos);
end
$$;

-- ── 3. Reaplicar o de-para no que já veio ────────────────────────────────────────────────────────────────────
-- Como na 0071; o serviço é o da regra do local do lançamento (sem regra, o vínculo geral). A regra escolhida que
-- está "fora do orçamento", ou cujo serviço daqui não tem composição, deixa o lançamento sem serviço, como antes.
create or replace function public.siga_reaplicar(_obra_id uuid) returns integer
language plpgsql security definer
set search_path to 'public'
as $$
declare v_n integer;
begin
  perform set_config('infrawork.siga_sync', '1', true);
  update public.acompanhamento_producao p
     set item_orcamentario_id = s.item_id,
         -- o serviço de custo é reescolhido pela regra da produção, a partir do agrupador
         servico_id = null,
         fator_conversao = coalesce(s.fator, 1),
         equipe_id = e.equipe_id,
         encarregado_id = en.encarregado_id,
         trecho_id = t.trecho_id,
         posicao_inicio_m = case when t.trecho_id is not distinct from p.trecho_id then p.posicao_inicio_m end,
         posicao_fim_m = case when t.trecho_id is not distinct from p.trecho_id then p.posicao_fim_m end,
         externo = p.externo - 'assinatura'
    from public.acompanhamento_producao q
    left join lateral (
      select case when not d.ignorado then i.id end as item_id,
             case when not d.ignorado and i.id is not null then d.fator_conversao end as fator
        from public.integracao_de_para d
        left join public.item_orcamentario i
          on i.id = d.interno_id and i.obra_id = d.obra_id and i.tipo = 'servico_grupo' and i.servico_id is not null
       where d.obra_id = q.obra_id and d.tipo = 'servico'
         and d.externo_id = nullif(q.externo->>'servico_id', '')::bigint
         and (d.externo_local_id is null or d.externo_local_id = nullif(q.externo->>'trecho_id', '')::bigint)
       order by d.externo_local_id is null
       limit 1
    ) s on true
    left join lateral (
      select eq.id as equipe_id
        from public.integracao_de_para d join public.equipe eq on eq.id = d.interno_id and eq.obra_id = d.obra_id
       where d.obra_id = q.obra_id and d.tipo = 'equipe'
         and d.externo_id = nullif(q.externo->>'equipe_id', '')::bigint
    ) e on true
    left join lateral (
      select enc.id as encarregado_id
        from public.integracao_de_para d
        join public.encarregado enc on enc.id = d.interno_id and enc.obra_id = d.obra_id
       where d.obra_id = q.obra_id and d.tipo = 'encarregado'
         and d.externo_id = nullif(q.externo->>'encarregado_id', '')::bigint
    ) en on true
    left join lateral (
      select tr.id as trecho_id
        from public.integracao_de_para d join public.obra_trecho tr on tr.id = d.interno_id and tr.obra_id = d.obra_id
       where d.obra_id = q.obra_id and d.tipo = 'local'
         and d.externo_id = nullif(q.externo->>'trecho_id', '')::bigint
    ) t on true
   where q.id = p.id and p.obra_id = _obra_id and p.origem = 'siga';
  get diagnostics v_n = row_count;
  perform set_config('infrawork.siga_sync', '', true);
  return v_n;
end
$$;

-- ── 4. A trava da gravação ───────────────────────────────────────────────────────────────────────────────────
-- Como na 0073, mais: o serviço daqui ligado ao SIGA só por regra de local, lançado num local daqui que está ligado a
-- outro trecho do SIGA, é recusado (lá ele seria gravado no trecho da regra). Sem local, passa: o trecho vai da regra.
create or replace function public.siga_exige_de_para(
  _obra_id uuid, _item uuid, _equipe uuid, _encarregado uuid, _trecho uuid
) returns void
language plpgsql stable security definer
set search_path to 'public'
as $$
begin
  if _item is null then
    raise exception 'Em obra do SIGA o lançamento precisa de um serviço do orçamento.';
  end if;
  if not exists (select 1 from integracao_de_para
                  where obra_id = _obra_id and tipo = 'servico' and interno_id = _item and not ignorado) then
    raise exception 'O serviço "%" não está ligado a um serviço do SIGA (Acompanhamento › Vínculo com o SIGA).',
      (select descricao from item_orcamentario where id = _item);
  end if;
  if _equipe is not null and not exists (select 1 from integracao_de_para
                  where obra_id = _obra_id and tipo = 'equipe' and interno_id = _equipe) then
    raise exception 'A equipe "%" não está ligada a uma equipe do SIGA (Acompanhamento › Vínculo com o SIGA).',
      (select nome from equipe where id = _equipe);
  end if;
  if _encarregado is not null and not exists (select 1 from integracao_de_para
                  where obra_id = _obra_id and tipo = 'encarregado' and interno_id = _encarregado) then
    raise exception 'O encarregado "%" não está ligado a um encarregado do SIGA (Acompanhamento › Vínculo com o SIGA).',
      (select nome from encarregado where id = _encarregado);
  end if;
  if _trecho is not null and not exists (select 1 from integracao_de_para
                  where obra_id = _obra_id and tipo = 'local' and interno_id = _trecho) then
    raise exception 'O local "%" não está ligado a um trecho do SIGA (Acompanhamento › Vínculo com o SIGA).',
      (select nome from obra_trecho where id = _trecho);
  end if;
  if _trecho is not null
     and not exists (select 1 from integracao_de_para d
                      where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = _item and not d.ignorado
                        and d.externo_local_id is null)
     and not exists (select 1 from integracao_de_para d
                       join integracao_de_para dl
                         on dl.obra_id = d.obra_id and dl.tipo = 'local' and dl.interno_id = _trecho
                        and dl.externo_id = d.externo_local_id
                      where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = _item and not d.ignorado) then
    raise exception 'O serviço "%" é lançado no SIGA só no local "%": escolha esse local no lançamento, ou deixe sem local.',
      (select descricao from item_orcamentario where id = _item),
      (select string_agg(distinct coalesce(dl.externo_nome, d.externo_local_nome, d.externo_local_id::text), '" ou "')
         from integracao_de_para d
         left join integracao_de_para dl on dl.obra_id = d.obra_id and dl.tipo = 'local' and dl.externo_id = d.externo_local_id
        where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = _item and not d.ignorado);
  end if;
end
$$;

-- ── 5. O lote de envio ───────────────────────────────────────────────────────────────────────────────────────
-- Como na 0080. O vínculo do serviço é escolhido pelos mesmos critérios, com um a mais entre o serviço de lá e o
-- "principal": a regra do local do lançamento (o trecho de lá, ou o ligado ao local daqui). Se o vínculo escolhido é
-- uma regra de local, o trecho que vai ao SIGA é o dela (e o eixo, para a estaca, só quando o local do lançamento é o
-- ligado a esse trecho). Sem regra, o local sai do vínculo do local daqui, como antes.
create or replace function public.siga_saida_lote(
  _integracao_id uuid default null, _obra_id uuid default null, _limite integer default 50
) returns jsonb
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(x.item order by x.id), '[]'::jsonb)
  from (
    select s.id, jsonb_build_object(
      'id', s.id, 'obra_id', s.obra_id, 'integracao_id', s.integracao_id, 'empresa_id', i.empresa_id,
      'projeto_id', io.externo_projeto_id, 'operacao', s.operacao,
      'simulacao', s.simulacao or io.gravacao = 'simulacao',
      'registro_id', s.registro_id, 'externo_id', coalesce(p.externo_id, s.externo_id),
      -- lançamento que nasceu no SIGA é alterado pelo número de lá; o que nasceu aqui, pelo nosso id (app_uuid)
      'nasceu_no_siga', coalesce(p.origem = 'siga', false),
      'usuario', (select jsonb_build_object('externo_id', iu.externo_id, 'nome', iu.externo_nome, 'ativo', iu.ativo)
                    from integracao_usuario iu
                   where iu.user_id = s.usuario_id and iu.integracao_id = s.integracao_id),
      'producao', case when p.id is not null then jsonb_build_object(
        'data', p.data, 'quantidade', p.quantidade, 'fator_conversao', p.fator_conversao, 'obs', p.obs,
        'estaca_inicial', p.estaca_inicial, 'estaca_final', p.estaca_final, 'externo_estaca', p.externo->>'estaca',
        'posicao_inicio_m', p.posicao_inicio_m, 'posicao_fim_m', p.posicao_fim_m,
        'chuva', case when p.origem = 'siga' then coalesce((p.externo->>'chuva')::boolean, false) else p.chuva end,
        'lado', p.lado, 'lado_rotulo', tr.lado_rotulos ->> p.lado, 'faixa', p.faixa,
        'comprimento_m', p.comprimento_m, 'largura_m', p.largura_m, 'espessura_m', p.espessura_m,
        'equipamento', case when oe.id is not null then
                         jsonb_build_object('apelido', oe.apelido, 'prefixo', fv.prefixo) end,
        'frente', fr.nome, 'contrato', ct.numero) end,
      'servico', case when sv.externo_id is not null then jsonb_build_object(
                   'externo_id', sv.externo_id, 'fator', sv.fator_conversao, 'medida', sv.medida,
                   'modo_medicao', coalesce((select sp.modo_medicao from servico_parametro sp
                                              where sp.item_orcamentario_id = p.item_orcamentario_id),
                                            'quantidade')) end,
      'equipe', (select jsonb_build_object('externo_id', d.externo_id, 'nome', d.externo_nome)
                   from integracao_de_para d
                  where d.obra_id = s.obra_id and d.tipo = 'equipe' and d.interno_id = p.equipe_id
                  order by (d.externo_id = nullif(p.externo->>'equipe_id', '')::bigint) desc nulls last,
                           d.principal desc, d.externo_id limit 1),
      'encarregado', (select jsonb_build_object('externo_id', d.externo_id, 'nome', d.externo_nome)
                        from integracao_de_para d
                       where d.obra_id = s.obra_id and d.tipo = 'encarregado' and d.interno_id = p.encarregado_id
                       order by (d.externo_id = nullif(p.externo->>'encarregado_id', '')::bigint) desc nulls last,
                                d.principal desc, d.externo_id limit 1),
      'local', case
        when sv.externo_local_id is not null then jsonb_build_object(
          'externo_id', sv.externo_local_id,
          'nome', coalesce((select dl.externo_nome from integracao_de_para dl
                             where dl.obra_id = s.obra_id and dl.tipo = 'local' and dl.externo_id = sv.externo_local_id),
                           sv.externo_local_nome, 'Trecho ' || sv.externo_local_id),
          'eixo', (select case when t.tipo = 'eixo' then jsonb_build_object(
                            'unidade', t.unidade_espaco_padrao,
                            'marcador_inicial', coalesce(t.marcador_valor_inicial, 0),
                            'sentido', case when t.geometry_sentido = 'invertido' then 'invertido' else 'natural' end) end
                     from integracao_de_para dl
                     join obra_trecho t on t.id = dl.interno_id
                    where dl.obra_id = s.obra_id and dl.tipo = 'local' and dl.externo_id = sv.externo_local_id
                      and dl.interno_id = p.trecho_id
                    limit 1))
        else (select jsonb_build_object(
                       'externo_id', d.externo_id, 'nome', d.externo_nome,
                       'eixo', case when t.tipo = 'eixo' then jsonb_build_object(
                                 'unidade', t.unidade_espaco_padrao,
                                 'marcador_inicial', coalesce(t.marcador_valor_inicial, 0),
                                 'sentido', case when t.geometry_sentido = 'invertido' then 'invertido' else 'natural' end) end)
                from integracao_de_para d
                join obra_trecho t on t.id = d.interno_id
               where d.obra_id = s.obra_id and d.tipo = 'local' and d.interno_id = p.trecho_id
               order by (d.externo_id = nullif(p.externo->>'trecho_id', '')::bigint) desc nulls last,
                        d.principal desc, d.externo_id limit 1) end,
      'material', (select jsonb_build_object('nome', m.nome, 'quantidade', m.quantidade, 'unidade', m.unidade)
                     from acompanhamento_producao_material m
                    where m.producao_id = p.id and coalesce(m.quantidade, 0) > 0
                    order by m.id limit 1)
    ) as item
    from integracao_saida s
    join integracao_obra io on io.obra_id = s.obra_id and io.gravacao <> 'desligada'
    join integracao i on i.id = s.integracao_id and i.ativa
    left join acompanhamento_producao p on p.id = s.registro_id
    left join obra_trecho tr on tr.id = p.trecho_id
    left join obra_equipamento oe on oe.id = p.equipamento_id
    left join frota_veiculo fv on fv.id = oe.veiculo_id
    left join obra_frente fr on fr.id = p.frente_id
    left join obra_contrato ct on ct.id = fr.contrato_id
    left join lateral (
      select d.externo_id, d.fator_conversao, d.medida, d.externo_local_id, d.externo_local_nome
        from integracao_de_para d
       where d.obra_id = s.obra_id and d.tipo = 'servico' and d.interno_id = p.item_orcamentario_id
         and not d.ignorado
       -- a regra do local do lançamento vem antes do vínculo geral, e o geral antes da regra de outro local
       order by (d.externo_id = nullif(p.externo->>'servico_id', '')::bigint) desc nulls last,
                case when d.externo_local_id is null then 1
                     when d.externo_local_id = nullif(p.externo->>'trecho_id', '')::bigint
                       or d.externo_local_id in (select dl.externo_id from integracao_de_para dl
                                                  where dl.obra_id = s.obra_id and dl.tipo = 'local'
                                                    and dl.interno_id = p.trecho_id) then 2
                     else 0 end desc,
                d.principal desc, d.externo_id, d.externo_local_id nulls first
       limit 1
    ) sv on true
    where (s.estado = 'pendente' or (s.estado = 'erro' and s.tentativas < 5))
      and (_integracao_id is null or s.integracao_id = _integracao_id)
      and (_obra_id is null or s.obra_id = _obra_id)
    order by s.id
    limit greatest(1, least(coalesce(_limite, 50), 200))
  ) x
$$;

-- ── 6. A leitura ─────────────────────────────────────────────────────────────────────────────────────────────
-- Como na 0080; o vínculo do serviço é o da regra do local do lançamento (sem regra, o geral). Na conferência do
-- serviço com forma de medir, a regra do trecho de lá vem antes das outras.
create or replace function public.siga_aplicar_producao(_obra_id uuid, _linhas jsonb, _vivos bigint[] default null)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  l jsonb;
  v_ext bigint;
  v_id uuid;
  v_atual record;
  v_item uuid; v_fator numeric; v_medida text; v_equipe uuid; v_enc uuid; v_trecho uuid;
  v_ini numeric; v_fim numeric; v_comp numeric; v_tipo_tr text;
  v_externo jsonb;
  v_nosso boolean; v_medido boolean; v_obs text;
  v_sig numeric; v_ref numeric; v_dp record; v_div jsonb;
  v_novos integer := 0; v_alterados integer := 0; v_removidos integer := 0; v_iguais integer := 0;
  v_erros jsonb := '[]'::jsonb;
  v_n integer;
begin
  if not exists (select 1 from public.integracao_obra where obra_id = _obra_id) then
    raise exception 'Obra sem vínculo com o SIGA';
  end if;
  perform set_config('infrawork.siga_sync', '1', true);

  for l in select * from jsonb_array_elements(coalesce(_linhas, '[]'::jsonb)) loop
    v_ext := (l->>'externo_id')::bigint;
    begin
      -- o nosso lançamento que foi para o SIGA volta com o nosso id no app_uuid: é a mesma linha
      select p.id, p.origem, p.externo, p.item_orcamentario_id, p.trecho_id, p.quantidade, p.fator_conversao,
             p.comprimento_m, p.largura_m, p.espessura_m,
             (p.lado is not null or p.faixa is not null or p.largura_m is not null or p.equipamento_id is not null
              or exists (select 1 from public.obra_frente f where f.id = p.frente_id and f.contrato_id is not null))
               as tem_resumo
        into v_atual from public.acompanhamento_producao p
       where p.obra_id = _obra_id and p.externo_id = v_ext;
      if v_atual.id is null and nullif(l->>'app_uuid', '') is not null then
        select p.id, p.origem, p.externo, p.item_orcamentario_id, p.trecho_id, p.quantidade, p.fator_conversao,
               p.comprimento_m, p.largura_m, p.espessura_m,
               (p.lado is not null or p.faixa is not null or p.largura_m is not null or p.equipamento_id is not null
                or exists (select 1 from public.obra_frente f where f.id = p.frente_id and f.contrato_id is not null))
                 as tem_resumo
          into v_atual from public.acompanhamento_producao p
         where p.obra_id = _obra_id and p.id::text = l->>'app_uuid';
      end if;

      if coalesce((l->>'excluido')::boolean, false) then
        if v_atual.id is not null then
          delete from public.acompanhamento_producao where id = v_atual.id;
          v_removidos := v_removidos + 1;
        end if;
        continue;
      end if;

      -- alteração feita aqui que ainda não chegou ao SIGA: a leitura não passa por cima dela
      if v_atual.id is not null and exists (select 1 from public.integracao_saida s
                                             where s.registro_id = v_atual.id and s.estado in ('pendente', 'erro')) then
        v_iguais := v_iguais + 1;
        continue;
      end if;

      if v_atual.id is not null and v_atual.externo->>'assinatura' is not distinct from l->>'assinatura' then
        v_iguais := v_iguais + 1;
        continue;
      end if;

      -- de-para (o que não tem vínculo, ou cujo registro daqui sumiu, fica em branco e vira pendência). O serviço:
      -- a regra do trecho do lançamento, senão o vínculo geral; a escolhida "fora do orçamento" deixa sem serviço.
      v_item := null; v_fator := 1; v_medida := null; v_equipe := null; v_enc := null; v_trecho := null;
      v_ini := null; v_fim := null;
      select case when not d.ignorado then i.id end,
             case when not d.ignorado and i.id is not null then d.fator_conversao end,
             case when not d.ignorado and i.id is not null then d.medida end
        into v_item, v_fator, v_medida
        from public.integracao_de_para d
        left join public.item_orcamentario i
          on i.id = d.interno_id and i.obra_id = d.obra_id and i.tipo = 'servico_grupo' and i.servico_id is not null
       where d.obra_id = _obra_id and d.tipo = 'servico'
         and d.externo_id = nullif(l->>'servico_id', '')::bigint
         and (d.externo_local_id is null or d.externo_local_id = nullif(l->>'trecho_id', '')::bigint)
       order by d.externo_local_id is null
       limit 1;
      v_fator := coalesce(v_fator, 1);
      select eq.id into v_equipe
        from public.integracao_de_para d join public.equipe eq on eq.id = d.interno_id and eq.obra_id = d.obra_id
       where d.obra_id = _obra_id and d.tipo = 'equipe' and d.externo_id = nullif(l->>'equipe_id', '')::bigint;
      select en.id into v_enc
        from public.integracao_de_para d join public.encarregado en on en.id = d.interno_id and en.obra_id = d.obra_id
       where d.obra_id = _obra_id and d.tipo = 'encarregado'
         and d.externo_id = nullif(l->>'encarregado_id', '')::bigint;
      select tr.id, tr.tipo, tr.comprimento_m into v_trecho, v_tipo_tr, v_comp
        from public.integracao_de_para d join public.obra_trecho tr on tr.id = d.interno_id and tr.obra_id = d.obra_id
       where d.obra_id = _obra_id and d.tipo = 'local' and d.externo_id = nullif(l->>'trecho_id', '')::bigint;
      -- posição no eixo: só quando o conector conseguiu ler a estaca e ela cabe no local
      if v_trecho is not null and v_tipo_tr = 'eixo'
         and nullif(l->>'pos_inicio_m', '') is not null and nullif(l->>'pos_fim_m', '') is not null then
        v_ini := least((l->>'pos_inicio_m')::numeric, (l->>'pos_fim_m')::numeric);
        v_fim := greatest((l->>'pos_inicio_m')::numeric, (l->>'pos_fim_m')::numeric);
        if v_ini < 0 or v_comp is null or v_fim > v_comp + 0.005 then v_ini := null; v_fim := null; end if;
      end if;

      v_externo := jsonb_strip_nulls(jsonb_build_object(
        'servico_id', nullif(l->>'servico_id', '')::bigint, 'servico', l->>'servico',
        'equipe_id', nullif(l->>'equipe_id', '')::bigint, 'equipe', l->>'equipe',
        'encarregado_id', nullif(l->>'encarregado_id', '')::bigint, 'encarregado', l->>'encarregado',
        'trecho_id', nullif(l->>'trecho_id', '')::bigint, 'trecho', l->>'trecho',
        'estaca', l->>'estaca', 'cadastrador', l->>'cadastrador',
        'chuva', (l->>'chuva')::boolean, 'assinatura', l->>'assinatura'));

      v_nosso := v_atual.id is not null and v_atual.origem <> 'siga';
      v_medido := v_nosso and exists (select 1 from public.servico_parametro sp
                                       where sp.item_orcamentario_id = v_atual.item_orcamentario_id
                                         and sp.modo_medicao <> 'quantidade');
      -- a observação daqui não leva o resumo que o conector pôs no começo
      v_obs := case when v_nosso and v_atual.tem_resumo and nullif(l->>'obs_resumo', '') is not null
                    then nullif(l->>'obs_texto', '')
                    else nullif(l->>'obs', '') end;

      if v_atual.id is null then
        insert into public.acompanhamento_producao (
          obra_id, data, item_orcamentario_id, servico_nome, unidade, equipe_id, encarregado_id, quantidade,
          fator_conversao, estaca_inicial, estaca_final, obs, origem, trecho_id, posicao_inicio_m, posicao_fim_m,
          externo_id, externo)
        values (
          _obra_id, (l->>'data')::date, v_item, coalesce(nullif(trim(l->>'servico'), ''), 'Serviço do SIGA'),
          l->>'unidade', v_equipe, v_enc, coalesce((l->>'quantidade')::numeric, 0), v_fator,
          coalesce(nullif(l->>'estaca_inicial', ''), nullif(l->>'estaca', '')), nullif(l->>'estaca_final', ''),
          nullif(l->>'obs', ''), 'siga', v_trecho, v_ini, v_fim, v_ext, v_externo)
        returning id into v_id;
        v_novos := v_novos + 1;
      elsif v_medido then
        -- serviço com forma de medir: a medida é daqui. Confere o número de lá com o que foi enviado.
        v_id := v_atual.id;
        v_sig := coalesce((l->>'quantidade')::numeric, 0);
        v_ref := nullif(v_atual.externo->>'enviado_qtd', '')::numeric;
        if v_ref is null then
          select d.medida, d.fator_conversao into v_dp
            from public.integracao_de_para d
           where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = v_atual.item_orcamentario_id
             and not d.ignorado
           order by (d.externo_id = nullif(l->>'servico_id', '')::bigint) desc,
                    case when d.externo_local_id is null then 1
                         when d.externo_local_id = nullif(l->>'trecho_id', '')::bigint then 2
                         else 0 end desc,
                    d.principal desc, d.externo_id, d.externo_local_id nulls first
           limit 1;
          v_ref := round(case coalesce(v_dp.medida, 'quantidade')
                           when 'comprimento' then v_atual.comprimento_m
                           when 'area' then v_atual.comprimento_m * v_atual.largura_m
                           when 'volume' then v_atual.comprimento_m * v_atual.largura_m * v_atual.espessura_m
                           else v_atual.quantidade * coalesce(v_atual.fator_conversao, 1)
                                / coalesce(nullif(v_dp.fator_conversao, 0), 1) end, 2);
        end if;
        v_div := null;
        if v_ref is null or abs(v_sig - v_ref) > 0.0051
           or v_item is distinct from v_atual.item_orcamentario_id
           or v_trecho is distinct from v_atual.trecho_id then
          v_div := jsonb_strip_nulls(jsonb_build_object(
            -- a data em que a diferença apareceu (fica a primeira enquanto o número de lá não muda)
            'em', case when (v_atual.externo->'divergente_siga'->>'qtd')::numeric = v_sig
                       then v_atual.externo->'divergente_siga'->'em' else to_jsonb(now()) end,
            'qtd', v_sig, 'enviado', v_ref,
            'servico', case when v_item is distinct from v_atual.item_orcamentario_id then l->>'servico' end,
            'trecho', case when v_trecho is distinct from v_atual.trecho_id then l->>'trecho' end));
        end if;
        update public.acompanhamento_producao
           set data = (l->>'data')::date,
               equipe_id = v_equipe,
               encarregado_id = v_enc,
               obs = v_obs,
               chuva = coalesce((l->>'chuva')::boolean, false),
               externo_id = v_ext,
               externo = v_externo || jsonb_strip_nulls(jsonb_build_object(
                           'enviado_qtd', v_atual.externo->'enviado_qtd', 'divergente_siga', v_div))
         where id = v_id;
        v_alterados := v_alterados + 1;
        continue;
      else
        v_id := v_atual.id;
        update public.acompanhamento_producao
           set data = (l->>'data')::date,
               item_orcamentario_id = v_item,
               servico_id = null,
               servico_nome = coalesce(nullif(trim(l->>'servico'), ''), servico_nome),
               unidade = l->>'unidade',
               equipe_id = v_equipe,
               encarregado_id = v_enc,
               quantidade = coalesce((l->>'quantidade')::numeric, 0),
               fator_conversao = v_fator,
               estaca_inicial = coalesce(nullif(l->>'estaca_inicial', ''), nullif(l->>'estaca', '')),
               estaca_final = nullif(l->>'estaca_final', ''),
               obs = v_obs,
               -- a chuva do lançamento daqui é a de lá (a do que nasceu no SIGA fica só em `externo`)
               chuva = case when origem <> 'siga' then coalesce((l->>'chuva')::boolean, false) else chuva end,
               trecho_id = v_trecho,
               -- lançamento que saiu daqui: se a estaca não voltou legível, fica a posição que foi lançada
               posicao_inicio_m = case when v_ini is null and origem <> 'siga' and trecho_id is not distinct from v_trecho
                                       then posicao_inicio_m else v_ini end,
               posicao_fim_m = case when v_ini is null and origem <> 'siga' and trecho_id is not distinct from v_trecho
                                    then posicao_fim_m else v_fim end,
               externo_id = v_ext, externo = v_externo
         where id = v_id;
        v_alterados := v_alterados + 1;
      end if;

      delete from public.acompanhamento_producao_material where producao_id = v_id;
      if nullif(trim(l->'material'->>'nome'), '') is not null
         and coalesce((l->'material'->>'quantidade')::numeric, 0) > 0 then
        insert into public.acompanhamento_producao_material (producao_id, nome, quantidade, unidade)
        values (v_id, trim(l->'material'->>'nome'), (l->'material'->>'quantidade')::numeric,
                nullif(l->'material'->>'unidade', ''));
      end if;
    exception when others then
      -- uma linha ruim não derruba o lote: fica registrada e as outras entram
      if jsonb_array_length(v_erros) < 20 then
        v_erros := v_erros || jsonb_build_object('externo_id', v_ext, 'erro', sqlerrm);
      end if;
    end;
  end loop;

  if _vivos is not null then
    delete from public.acompanhamento_producao
     where obra_id = _obra_id and origem = 'siga' and not (externo_id = any (_vivos));
    get diagnostics v_n = row_count;
    v_removidos := v_removidos + v_n;
  end if;

  perform set_config('infrawork.siga_sync', '', true);
  return jsonb_build_object('novos', v_novos, 'alterados', v_alterados, 'iguais', v_iguais,
                            'removidos', v_removidos, 'erros', v_erros);
end
$$;

-- ── 7. As viagens do carreteiro ──────────────────────────────────────────────────────────────────────────────
-- Como na 0074; só o vínculo geral do serviço (a viagem não tem local, e com regras por local juntar só pelo código
-- contaria a mesma viagem uma vez por regra).
create or replace function public.siga_aplicar_viagens(_obra_id uuid, _linhas jsonb) returns jsonb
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
        on d.obra_id = _obra_id and d.tipo = 'servico' and not d.ignorado and d.externo_local_id is null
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

-- ── 8. Pendências ────────────────────────────────────────────────────────────────────────────────────────────
-- Como na 0071; o lançamento sem serviço só deixa de ser pendência se o vínculo que vale para ele (a regra do trecho,
-- senão o geral) está "fora do orçamento".
create or replace view public.vw_siga_pendencias with (security_invoker = 'true') as
select p.obra_id, 'servico'::text as tipo, (p.externo->>'servico_id')::bigint as externo_id,
       max(p.externo->>'servico') as externo_nome, count(*)::integer as lancamentos, max(p.data) as ultimo
  from public.acompanhamento_producao p
 where p.origem = 'siga' and p.item_orcamentario_id is null and p.externo ? 'servico_id'
   and not coalesce((select d.ignorado from public.integracao_de_para d
                      where d.obra_id = p.obra_id and d.tipo = 'servico'
                        and d.externo_id = (p.externo->>'servico_id')::bigint
                        and (d.externo_local_id is null
                             or d.externo_local_id = nullif(p.externo->>'trecho_id', '')::bigint)
                      order by d.externo_local_id is null
                      limit 1), false)
 group by 1, 3
union all
select p.obra_id, 'equipe', (p.externo->>'equipe_id')::bigint, max(p.externo->>'equipe'), count(*)::integer, max(p.data)
  from public.acompanhamento_producao p
 where p.origem = 'siga' and p.equipe_id is null and p.externo ? 'equipe_id'
 group by 1, 3
union all
select p.obra_id, 'encarregado', (p.externo->>'encarregado_id')::bigint, max(p.externo->>'encarregado'),
       count(*)::integer, max(p.data)
  from public.acompanhamento_producao p
 where p.origem = 'siga' and p.encarregado_id is null and p.externo ? 'encarregado_id'
 group by 1, 3
union all
select p.obra_id, 'local', (p.externo->>'trecho_id')::bigint, max(p.externo->>'trecho'), count(*)::integer, max(p.data)
  from public.acompanhamento_producao p
 where p.origem = 'siga' and p.trecho_id is null and p.externo ? 'trecho_id'
 group by 1, 3;
