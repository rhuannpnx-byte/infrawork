-- 0080 — Envio das medidas ao SIGA (conserva, etapa 1). Vem depois da 0079 (forma de medir do serviço).
--
--   1. integracao_de_para.medida: o número que vai ao SIGA para um serviço com forma de medir. 'quantidade' (padrão,
--      como sempre: a quantidade daqui ÷ o fator do de-para); 'comprimento', 'area' ou 'volume': a medida em m, m² ou
--      m³ tirada das colunas do lançamento (área = comprimento × largura; volume = comprimento × largura ×
--      espessura), sem o fator. É para quando a unidade de lá não é proporcional à daqui (reparo superficial: m² no
--      SIGA, toneladas aqui). siga_de_para_salvar confere a medida contra a forma de medir do serviço e avisa quando
--      a unidade do serviço no SIGA não é a esperada (m, m², m³).
--   2. siga_saida_lote leva ao conector o lado (e o nome dele no local), a faixa, as medidas, o apelido e o prefixo do
--      equipamento, a frente, o contrato e a chuva do lançamento; e, do serviço, a medida do de-para e a forma de medir.
--   3. fn_acomp_prod_siga e fn_acomp_prod_saida: lado, faixa, medidas, chuva, frente e equipamento mudam a linha do
--      SIGA (a chuva, e o resumo no começo da observação), então mudá-los reenvia.
--   4. A leitura (siga_aplicar_producao) do lançamento que nasceu aqui:
--        - a observação volta sem o resumo que o conector pôs no começo (senão ele se repetiria a cada leitura);
--        - a chuva do SIGA passa a ser a do lançamento (é ela que vai no próximo envio);
--        - serviço com forma de medir: a leitura não reescreve a quantidade, as medidas, o serviço, o local nem as
--          posições daqui. Se a quantidade de lá não é a que foi enviada (ou o serviço ou o trecho mudaram lá), fica a
--          marca externo.divergente_siga { em, qtd, enviado, servico?, trecho? }, que a view mostra como
--          divergente_siga. A marca sai quando os dois voltam a bater (alguém corrige lá, ou o lançamento é alterado
--          aqui e reenviado).
--      siga_saida_concluir guarda em externo.enviado_qtd o número que foi gravado no SIGA (só em serviço com forma
--      de medir): é a referência da conferência.
--   5. Data de corte: o lançamento daqui com data anterior a integracao_obra.data_corte, que nunca foi ao SIGA, é só
--      do InfraWork, como na leitura (que não traz o que é anterior ao corte). Ele entra, muda e sai sem as exigências
--      do SIGA e não vai para a fila. É o histórico carregado na obra antes (ou depois) do vínculo. Obra sem data de
--      corte (a 6.508 em produção) não muda.
-- Serviço sem forma de medir (a forma "quantidade", todos os da 6.508) vai e volta exatamente como antes.

-- ── 1. A medida do de-para ───────────────────────────────────────────────────────────────────────────────────
alter table public.integracao_de_para
  add column medida text not null default 'quantidade',
  add constraint chk_integracao_de_para_medida check (medida in ('quantidade', 'comprimento', 'area', 'volume'));
comment on column public.integracao_de_para.medida is
  'Serviço: o número que vai ao SIGA. quantidade = quantidade daqui ÷ fator; comprimento, area ou volume = a medida do lançamento em m, m² ou m³ (sem o fator), para serviço com forma de medir.';

-- Grava um lote de de-para. Cada linha: { tipo, externo_id, externo_nome, externo_unidade?, interno_id?,
-- fator_conversao?, medida?, principal?, ignorado?, dados?, criar? }. `criar` (equipe e encarregado) cria o registro
-- no InfraWork com o nome de fora quando não há um com esse nome. `remover: true` apaga o de-para.
-- `medida` (serviço): quantidade | comprimento | area | volume. A que não vem fica como estava; serviço sem vínculo,
-- fora do orçamento ou cuja forma de medir não tem a medida guardada volta a 'quantidade'. A pedida é conferida
-- contra a forma de medir do serviço daqui (comprimento: extensão, extensão × largura ou dimensões; área: as que têm
-- largura; volume: dimensões) e recusada se não couber. Unidade do SIGA diferente da esperada (m, m², m³) não
-- recusa: volta em `avisos` (o nome da unidade lá é texto livre).
create or replace function public.siga_de_para_salvar(_obra_id uuid, _linhas jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  l jsonb;
  v_tipo text;
  v_ext bigint;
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
  if not public.pode_planejar_obra(_obra_id) then
    raise exception 'Sem permissão para alterar os vínculos desta obra' using errcode = '42501';
  end if;
  if not exists (select 1 from public.integracao_obra where obra_id = _obra_id) then
    raise exception 'Ligue a obra a um projeto do SIGA antes de vincular os cadastros';
  end if;

  for l in select * from jsonb_array_elements(coalesce(_linhas, '[]'::jsonb)) loop
    v_tipo := l->>'tipo';
    v_ext := (l->>'externo_id')::bigint;
    v_nome := nullif(trim(l->>'externo_nome'), '');
    v_interno := nullif(l->>'interno_id', '')::uuid;
    if v_tipo is null or v_ext is null then raise exception 'De-para sem tipo ou sem o código do SIGA'; end if;

    if coalesce((l->>'remover')::boolean, false) then
      delete from public.integracao_de_para where obra_id = _obra_id and tipo = v_tipo and externo_id = v_ext;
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
      from public.integracao_de_para where obra_id = _obra_id and tipo = v_tipo and externo_id = v_ext;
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

    insert into public.integracao_de_para (obra_id, tipo, externo_id, externo_nome, externo_unidade, interno_id,
                                           fator_conversao, medida, principal, ignorado, dados, atualizado_por,
                                           updated_at)
    values (_obra_id, v_tipo, v_ext, v_nome, nullif(trim(l->>'externo_unidade'), ''), v_interno,
            coalesce((l->>'fator_conversao')::numeric, 1), v_medida, coalesce((l->>'principal')::boolean, false),
            coalesce((l->>'ignorado')::boolean, false), l->'dados', auth.uid(), now())
    on conflict (obra_id, tipo, externo_id) do update
      set externo_nome = excluded.externo_nome,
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
       where obra_id = _obra_id and tipo = v_tipo and interno_id = v_interno and externo_id <> v_ext and principal;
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

-- ── 2. A chuva do lançamento daqui ───────────────────────────────────────────────────────────────────────────
-- Até aqui a chuva que ia ao SIGA era a guardada em `externo` (o que a leitura trouxe). Agora o lançamento daqui
-- leva a dele (coluna chuva, da 0079), e a leitura a atualiza com a de lá. O que já voltou do SIGA com chuva passa
-- para a coluna, para o próximo envio levar o mesmo de antes. Sem gatilho de saída: nada muda no SIGA.
do $$
begin
  perform set_config('infrawork.siga_sync', '1', true);
  update public.acompanhamento_producao
     set chuva = true
   where origem not in ('siga', 'viagens') and not chuva and coalesce((externo->>'chuva')::boolean, false);
  perform set_config('infrawork.siga_sync', '', true);
end
$$;

-- ── 3. A trava da produção, com a data de corte e as colunas novas ───────────────────────────────────────────
-- Como na 0073, mais:
--   * antes da data de corte da obra, o lançamento daqui que nunca foi ao SIGA (sem externo_id) é só do InfraWork:
--     entra, muda e sai sem as exigências do SIGA (usuário ligado, de-para, gravação ligada);
--   * lado, faixa, medidas, chuva, frente e equipamento contam como mudança da linha do SIGA (frente e equipamento
--     só quando trocam por outro: as cascatas que zeram passam).
create or replace function public.fn_acomp_prod_siga() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_modo text;
  v_corte date;
  v_mudou boolean;
begin
  if coalesce(current_setting('infrawork.siga_sync', true), '') = '1'
     or coalesce(current_setting('infrawork.excluindo_obra', true), '') = '1' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  select gravacao, data_corte into v_modo, v_corte from public.integracao_obra
   where obra_id = case when tg_op = 'DELETE' then old.obra_id else new.obra_id end;

  if tg_op = 'DELETE' then
    if old.origem = 'siga' and coalesce(v_modo, 'desligada') <> 'ligada' then
      raise exception 'Este lançamento vem do SIGA: a exclusão é feita lá';
    end if;
    -- antes do corte, o que nunca foi ao SIGA é só daqui
    if old.origem <> 'siga' and old.externo_id is null and old.data < v_corte then
      return old;
    end if;
    if v_modo in ('simulacao', 'ligada') and old.origem <> 'viagens' then
      perform public.siga_exige_usuario(old.obra_id);
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.origem = 'siga' then
      raise exception 'Lançamento do SIGA só entra pela sincronização';
    end if;
    if new.origem <> 'viagens' and v_modo is not null
       and not coalesce(new.externo_id is null and new.data < v_corte, false) then
      if v_modo = 'desligada' then
        raise exception 'A produção desta obra vem do SIGA. O lançamento pelo InfraWork ainda não está ligado para ela';
      end if;
      perform public.siga_exige_usuario(new.obra_id);
      perform public.siga_exige_de_para(new.obra_id, new.item_orcamentario_id, new.equipe_id, new.encarregado_id, new.trecho_id);
    end if;
    return new;
  end if;

  if new.origem = 'siga' and old.origem <> 'siga' then
    raise exception 'Lançamento do SIGA só entra pela sincronização';
  end if;
  v_mudou := new.origem is distinct from old.origem
    or new.externo_id is distinct from old.externo_id
    or new.quantidade is distinct from old.quantidade
    or new.data is distinct from old.data
    or new.unidade is distinct from old.unidade
    or new.fator_conversao is distinct from old.fator_conversao
    or new.obs is distinct from old.obs
    or new.posicao_inicio_m is distinct from old.posicao_inicio_m
    or new.posicao_fim_m is distinct from old.posicao_fim_m
    or new.estaca_inicial is distinct from old.estaca_inicial
    or new.estaca_final is distinct from old.estaca_final
    or new.lado is distinct from old.lado
    or new.faixa is distinct from old.faixa
    or new.comprimento_m is distinct from old.comprimento_m
    or new.largura_m is distinct from old.largura_m
    or new.espessura_m is distinct from old.espessura_m
    or new.chuva is distinct from old.chuva
    or (new.item_orcamentario_id is not null and new.item_orcamentario_id is distinct from old.item_orcamentario_id)
    or (new.equipe_id is not null and new.equipe_id is distinct from old.equipe_id)
    or (new.encarregado_id is not null and new.encarregado_id is distinct from old.encarregado_id)
    or (new.trecho_id is not null and new.trecho_id is distinct from old.trecho_id)
    or (new.frente_id is not null and new.frente_id is distinct from old.frente_id)
    or (new.equipamento_id is not null and new.equipamento_id is distinct from old.equipamento_id);
  if not v_mudou or old.origem = 'viagens' then return new; end if;

  if old.origem = 'siga' then
    if coalesce(v_modo, 'desligada') <> 'ligada' or new.origem is distinct from old.origem
       or new.externo_id is distinct from old.externo_id then
      raise exception 'Este lançamento vem do SIGA: a alteração é feita lá';
    end if;
  elsif v_modo is null or v_modo = 'desligada' then
    return new;
  elsif new.externo_id is null and new.data < v_corte then
    -- continua antes do corte e nunca foi ao SIGA: é só daqui
    return new;
  end if;
  perform public.siga_exige_usuario(new.obra_id);
  perform public.siga_exige_de_para(new.obra_id, new.item_orcamentario_id, new.equipe_id, new.encarregado_id, new.trecho_id);
  return new;
end $$;

-- ── 4. Enfileirar ────────────────────────────────────────────────────────────────────────────────────────────
-- Como na 0073; o lançamento daqui anterior ao corte, que nunca foi ao SIGA, não entra na fila (e o envio que
-- esperava, de quando a data era outra, é descartado).
create or replace function public.siga_enfileirar(_producao_id uuid) returns void
language plpgsql security definer
set search_path to 'public'
as $$
declare
  p public.acompanhamento_producao%rowtype;
  v record;
  v_rotulo text;
begin
  select * into p from acompanhamento_producao where id = _producao_id;
  if not found or p.origem = 'viagens' then return; end if;
  select integracao_id, gravacao, data_corte into v from integracao_obra where obra_id = p.obra_id;
  if not found or v.gravacao = 'desligada' then return; end if;
  if p.origem <> 'siga' and p.externo_id is null and p.data < v.data_corte then
    update integracao_saida set estado = 'descartado', processado_em = now()
     where registro_id = p.id and operacao = 'gravar' and estado in ('pendente', 'erro');
    return;
  end if;
  v_rotulo := to_char(p.data, 'DD/MM/YYYY') || ' · ' || p.servico_nome || ' · '
              || rtrim(translate(to_char(p.quantidade, 'FM999G999G990D9999'), ',.', '.,'), ',') || coalesce(' ' || p.unidade, '');

  update integracao_saida
     set usuario_id = coalesce(auth.uid(), usuario_id), rotulo = v_rotulo, erro = null, estado = 'pendente',
         tentativas = 0, simulacao = (v.gravacao = 'simulacao'), externo_id = p.externo_id
   where registro_id = p.id and operacao = 'gravar' and estado in ('pendente', 'erro');
  if not found then
    insert into integracao_saida (obra_id, integracao_id, registro_id, operacao, externo_id, usuario_id, simulacao, rotulo)
    values (p.obra_id, v.integracao_id, p.id, 'gravar', p.externo_id, auth.uid(), v.gravacao = 'simulacao', v_rotulo);
  end if;
end
$$;

-- As colunas novas que mudam a linha do SIGA também enfileiram.
create or replace function public.fn_acomp_prod_saida() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v record;
begin
  if coalesce(current_setting('infrawork.siga_sync', true), '') = '1'
     or coalesce(current_setting('infrawork.excluindo_obra', true), '') = '1' then
    return null;
  end if;

  if tg_op = 'DELETE' then
    if old.origem = 'viagens' then return null; end if;
    select integracao_id, gravacao into v from integracao_obra where obra_id = old.obra_id;
    if not found or v.gravacao = 'desligada' then return null; end if;
    update integracao_saida set estado = 'descartado', processado_em = now()
     where registro_id = old.id and estado in ('pendente', 'erro');
    -- só há o que excluir lá se o lançamento chegou ao SIGA
    if old.externo_id is not null
       or exists (select 1 from integracao_saida where registro_id = old.id and estado = 'enviado') then
      insert into integracao_saida (obra_id, integracao_id, registro_id, operacao, externo_id, usuario_id, simulacao, rotulo)
      values (old.obra_id, v.integracao_id, old.id, 'excluir', old.externo_id, auth.uid(), v.gravacao = 'simulacao',
              to_char(old.data, 'DD/MM/YYYY') || ' · ' || old.servico_nome || ' · '
              || rtrim(translate(to_char(old.quantidade, 'FM999G999G990D9999'), ',.', '.,'), ',') || coalesce(' ' || old.unidade, ''));
    end if;
    return null;
  end if;

  if tg_op = 'UPDATE' and not (
       new.quantidade is distinct from old.quantidade
    or new.data is distinct from old.data
    or new.fator_conversao is distinct from old.fator_conversao
    or new.obs is distinct from old.obs
    or new.posicao_inicio_m is distinct from old.posicao_inicio_m
    or new.posicao_fim_m is distinct from old.posicao_fim_m
    or new.estaca_inicial is distinct from old.estaca_inicial
    or new.estaca_final is distinct from old.estaca_final
    or new.lado is distinct from old.lado
    or new.faixa is distinct from old.faixa
    or new.comprimento_m is distinct from old.comprimento_m
    or new.largura_m is distinct from old.largura_m
    or new.espessura_m is distinct from old.espessura_m
    or new.chuva is distinct from old.chuva
    or (new.item_orcamentario_id is not null and new.item_orcamentario_id is distinct from old.item_orcamentario_id)
    or (new.equipe_id is not null and new.equipe_id is distinct from old.equipe_id)
    or (new.encarregado_id is not null and new.encarregado_id is distinct from old.encarregado_id)
    or (new.trecho_id is not null and new.trecho_id is distinct from old.trecho_id)
    or (new.frente_id is not null and new.frente_id is distinct from old.frente_id)
    or (new.equipamento_id is not null and new.equipamento_id is distinct from old.equipamento_id)) then
    return null;
  end if;
  perform public.siga_enfileirar(new.id);
  return null;
end
$$;

-- ── 5. O que o conector lê e grava ───────────────────────────────────────────────────────────────────────────
-- Como na 0073, mais: na produção, o lado (e o nome dele no local), a faixa, as medidas, o equipamento (apelido e
-- prefixo), a frente e o contrato; a chuva é a do lançamento daqui (a do que nasceu no SIGA continua a de lá,
-- guardada em `externo`). No serviço, a medida do de-para e a forma de medir.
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
      'servico', (select jsonb_build_object(
                           'externo_id', d.externo_id, 'fator', d.fator_conversao, 'medida', d.medida,
                           'modo_medicao', coalesce((select sp.modo_medicao from servico_parametro sp
                                                      where sp.item_orcamentario_id = p.item_orcamentario_id),
                                                    'quantidade'))
                    from integracao_de_para d
                   where d.obra_id = s.obra_id and d.tipo = 'servico' and d.interno_id = p.item_orcamentario_id
                     and not d.ignorado
                   order by (d.externo_id = nullif(p.externo->>'servico_id', '')::bigint) desc nulls last,
                            d.principal desc, d.externo_id limit 1),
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
      'local', (select jsonb_build_object(
                         'externo_id', d.externo_id, 'nome', d.externo_nome,
                         'eixo', case when t.tipo = 'eixo' then jsonb_build_object(
                                   'unidade', t.unidade_espaco_padrao,
                                   'marcador_inicial', coalesce(t.marcador_valor_inicial, 0),
                                   'sentido', case when t.geometry_sentido = 'invertido' then 'invertido' else 'natural' end) end)
                  from integracao_de_para d
                  join obra_trecho t on t.id = d.interno_id
                 where d.obra_id = s.obra_id and d.tipo = 'local' and d.interno_id = p.trecho_id
                 order by (d.externo_id = nullif(p.externo->>'trecho_id', '')::bigint) desc nulls last,
                          d.principal desc, d.externo_id limit 1),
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
    where (s.estado = 'pendente' or (s.estado = 'erro' and s.tentativas < 5))
      and (_integracao_id is null or s.integracao_id = _integracao_id)
      and (_obra_id is null or s.obra_id = _obra_id)
    order by s.id
    limit greatest(1, least(coalesce(_limite, 50), 200))
  ) x
$$;
revoke execute on function public.siga_saida_lote(uuid, uuid, integer) from public, anon, authenticated;

-- O resultado de um envio. Gravado com sucesso, o lançamento daqui passa a conhecer o número dele no SIGA; o de
-- serviço com forma de medir guarda também o número que foi gravado lá (externo.enviado_qtd), que a leitura usa
-- para saber se alguém o mudou no SIGA web.
create or replace function public.siga_saida_concluir(
  _id bigint, _estado text, _externo_id bigint default null, _enviado jsonb default null, _erro text default null
) returns void
language plpgsql security definer
set search_path to 'public'
as $$
declare
  s record;
begin
  if _estado not in ('enviado', 'simulado', 'erro', 'descartado') then
    raise exception 'estado inválido: %', _estado;
  end if;
  update integracao_saida
     set estado = _estado, enviado = coalesce(_enviado, enviado), erro = _erro,
         externo_id = coalesce(_externo_id, externo_id),
         tentativas = tentativas + case when _estado = 'erro' then 1 else 0 end,
         processado_em = now()
   where id = _id and estado in ('pendente', 'erro')
   returning registro_id, operacao into s;
  if not found then return; end if;
  if _estado = 'enviado' and s.operacao = 'gravar' and _externo_id is not null then
    -- sem a assinatura, a próxima leitura traz a linha como ficou no SIGA
    perform set_config('infrawork.siga_sync', '1', true);
    update acompanhamento_producao p
       set externo_id = _externo_id,
           externo = case
             when p.origem <> 'siga' and jsonb_typeof(_enviado->'servico_executado_qtd') = 'number'
                  and exists (select 1 from servico_parametro sp
                               where sp.item_orcamentario_id = p.item_orcamentario_id and sp.modo_medicao <> 'quantidade')
               then (coalesce(p.externo, '{}'::jsonb) - 'assinatura')
                    || jsonb_build_object('enviado_qtd', _enviado->'servico_executado_qtd')
             else p.externo - 'assinatura' end
     where p.id = s.registro_id;
    perform set_config('infrawork.siga_sync', '', true);
  end if;
end
$$;
revoke execute on function public.siga_saida_concluir(bigint, text, bigint, jsonb, text) from public, anon, authenticated;

-- ── 6. A leitura ─────────────────────────────────────────────────────────────────────────────────────────────
-- Como na 0073, mais (só no lançamento que nasceu aqui; o que nasceu no SIGA não muda):
--   * a linha vem com `obs_texto` e `obs_resumo` (o conector separa o resumo que pôs no começo da observação). Se
--     o lançamento tem o que entra no resumo (lado, faixa, largura, equipamento ou contrato), a observação daqui é
--     o texto sem o resumo; senão, a de lá inteira, como sempre;
--   * a chuva de lá passa para a coluna chuva;
--   * serviço com forma de medir: quantidade, fator, unidade, serviço, local, posições, estacas, medidas e material
--     ficam como estão aqui; vêm do SIGA a data, a equipe, o encarregado, a observação e a chuva. A quantidade de lá
--     é comparada com a enviada (externo.enviado_qtd; sem ela, a que a medida do de-para daria hoje): diferente (mais
--     de meio centésimo), ou com outro serviço ou trecho lá, fica a marca externo.divergente_siga.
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

      -- de-para (o que não tem vínculo, ou cujo registro daqui sumiu, fica em branco e vira pendência)
      v_item := null; v_fator := 1; v_medida := null; v_equipe := null; v_enc := null; v_trecho := null;
      v_ini := null; v_fim := null;
      select i.id, d.fator_conversao, d.medida into v_item, v_fator, v_medida
        from public.integracao_de_para d
        join public.item_orcamentario i
          on i.id = d.interno_id and i.obra_id = d.obra_id and i.tipo = 'servico_grupo' and i.servico_id is not null
       where d.obra_id = _obra_id and d.tipo = 'servico' and not d.ignorado
         and d.externo_id = nullif(l->>'servico_id', '')::bigint;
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
           order by (d.externo_id = nullif(l->>'servico_id', '')::bigint) desc, d.principal desc, d.externo_id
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
revoke execute on function public.siga_aplicar_producao(uuid, jsonb, bigint[]) from public, anon, authenticated;

-- ── 7. O que a tela lê ───────────────────────────────────────────────────────────────────────────────────────
-- A view da 0079 com uma coluna no fim: divergente_siga, a marca do lançamento daqui (serviço com forma de medir)
-- que alguém alterou no SIGA web: { em, qtd (a quantidade lá), enviado (a que foi daqui), servico?, trecho? }.
create or replace view public.vw_acompanhamento_producao_enriquecida with (security_invoker = 'true') as
 select p.id,
    p.obra_id,
    p.data,
    p.item_orcamentario_id,
    p.servico_id,
    p.servico_id as servico_planejamento_id,
    p.servico_nome,
    p.quantidade as qtd,
    ((p.quantidade * p.fator_conversao))::numeric(14,4) as qtd_convertida,
    p.fator_conversao,
    p.unidade,
    coalesce(s.unidade, io.unidade_referencia, p.unidade) as unidade_plano,
    coalesce(nullif(trim(both from p.frente), ''::text), '(sem frente)'::text) as frente,
    p.frente as frente_raw,
    p.estaca_inicial,
    p.estaca_final,
    p.obs,
    p.origem,
    p.importacao_id,
    p.criado_por,
    coalesce(pr.nome, p.externo->>'cadastrador') as criado_por_nome,
    p.created_at,
    p.updated_at,
    p.equipe_id,
    p.equipe_id as equipe_planejamento_id,
    coalesce(e.nome, p.externo->>'equipe', '—'::text) as equipe_display_nome,
    coalesce(e.cor, '#94a3b8'::text) as equipe_display_cor,
    e.tipo as equipe_tipo,
    p.encarregado_id,
    coalesce(en.apelido, en.nome, p.externo->>'encarregado') as encarregado_display_nome,
    s.codigo as servico_codigo,
    coalesce(s.nome, p.servico_nome) as servico_display_nome,
    s.unidade as servico_unidade,
    io.codigo as servico_grupo_codigo,
    io.descricao as servico_grupo_descricao,
    pta.tarefa_id as tarefa_baseline_id,
    pta.data_inicio as tarefa_data_inicio,
    pta.data_fim as tarefa_data_fim,
    ( select count(*) as count
           from public.acompanhamento_foto f
          where ((f.producao_id = p.id) and (f.excluida_em is null))) as fotos_count,
    p.trecho_id,
    p.posicao_inicio_m,
    p.posicao_fim_m,
    coalesce(tr.nome, p.externo->>'trecho') as trecho_nome,
    tr.tipo as trecho_tipo,
    ( select string_agg(trim(both from concat_ws(' '::text, to_char(m.quantidade, 'FM999999990.####'::text), m.unidade, m.nome)), '; '::text order by m.nome) as string_agg
           from public.acompanhamento_producao_material m
          where (m.producao_id = p.id)) as material_resumo,
    p.app_uuid,
    p.externo_id,
    p.frente_id,
    fr.nome as frente_nome,
    fr.layout as frente_layout,
    fr.contrato_id,
    ct.numero as contrato_numero,
    ct.nome as contrato_nome,
    p.equipamento_id,
    oe.apelido as equipamento_apelido,
    fv.prefixo as equipamento_prefixo,
    p.lado,
    (tr.lado_rotulos ->> p.lado) as lado_rotulo,
    p.faixa,
    p.comprimento_m,
    p.largura_m,
    p.espessura_m,
    (p.chuva or coalesce((p.externo->>'chuva')::boolean, false)) as chuva,
    p.gps_desvio_m,
    (p.gps is not null) as tem_gps,
    (p.externo -> 'divergente_siga') as divergente_siga
   from ((((((((((((public.acompanhamento_producao p
     left join public.equipe e on ((e.id = p.equipe_id)))
     left join public.encarregado en on ((en.id = p.encarregado_id)))
     left join public.item_orcamentario io on ((io.id = p.item_orcamentario_id)))
     left join public.servico s on ((s.id = p.servico_id)))
     left join public.profiles pr on ((pr.id = p.criado_por)))
     left join public.obra_trecho tr on ((tr.id = p.trecho_id)))
     left join public.planejamento pl on (((pl.obra_id = p.obra_id) and (pl.id = public.planejamento_referencia(p.obra_id)))))
     left join ( select pt.planejamento_id,
            pt.item_orcamentario_id,
            min(pt.data_inicio) as data_inicio,
            max(pt.data_fim) as data_fim,
            (array_agg(pt.id order by pt.data_inicio))[1] as tarefa_id
           from public.planejamento_tarefa pt
          where (pt.item_orcamentario_id is not null)
          group by pt.planejamento_id, pt.item_orcamentario_id) pta on (((pta.planejamento_id = pl.id) and (pta.item_orcamentario_id = p.item_orcamentario_id))))
     left join public.obra_frente fr on ((fr.id = p.frente_id)))
     left join public.obra_contrato ct on ((ct.id = fr.contrato_id)))
     left join public.obra_equipamento oe on ((oe.id = p.equipamento_id)))
     left join public.frota_veiculo fv on ((fv.id = oe.veiculo_id)));
