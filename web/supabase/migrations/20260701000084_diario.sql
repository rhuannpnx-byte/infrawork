-- 0084 — Diário de obra (o relatório diário, "RDO"; conserva, etapa 4): o relatório de cada dia da obra — clima,
-- expediente, efetivo, equipamentos, atividades por frente/serviço/local/lado com a faixa de km, ocorrências,
-- comentários e as fotos escolhidas com legenda —, montado a partir dos lançamentos do dia e aprovado por quem planeja
-- a obra. Vale para qualquer obra (o menu fica na conserva por enquanto). E a base do conector com o sistema externo
-- de diário de obra (diariodeobra.app), que só a Edge Function diario-obra conhece.
--
--   1. obra_diario: um por obra e dia; rascunho → aprovado (diario_aprovar; o banco grava quando, quem e o retrato) →
--      rascunho de novo (diario_reabrir; aprovado_em/aprovado_por e o retrato ficam com a última aprovação). Aprovado
--      é travado.
--   2. obra_diario_foto: as fotos do dia escolhidas para o diário (acompanhamento_foto da obra: de produção ou de
--      correção de demanda, nunca a evidência que veio do cliente), com legenda e ordem.
--   3. vw_obra_diario (o diário com os totais e os nomes de quem aprovou) e vw_obra_diario_foto (as fotos com o
--      arquivo, para a tela e o PDF).
--   4. diario_montar (não grava): a proposta do dia a partir dos lançamentos, da chuva marcada neles, dos equipamentos
--      e das equipes com lançamento, das demandas atendidas no dia e das fotos do dia; diario_salvar, diario_aprovar e
--      diario_reabrir.
--   5. Conector: integracao.tipo aceita 'diario_obra' (o token fica no Vault, como a credencial do SIGA, gravado por
--      integracao_gravar) e diario_obra_vinculo liga a obra do InfraWork à obra de lá (gravado só pela Edge Function,
--      que confere a obra no sistema externo). A capacidade da empresa é `diario_obra` (web/src/config/capacidades.ts).
--   6. Alerta diario_pendente: a Edge Function de alertas gera um por dia (ver as regras).
--
-- Regras:
--   * Data: um diário por obra e dia; o dia não muda depois de criado e não pode ser futuro (fuso -03:00).
--   * Clima: { manha, tarde, noite }, cada um bom | nublado | chuva | impraticavel | null. chuva_mm (0 a 1.000) é o
--     índice do pluviômetro, quando houver.
--   * efetivo: [{ funcao, quantidade (pessoas, inteiro) }]; equipamentos: [{ descricao (ou apelido), apelido?,
--     equipamento_id? (equipamento da obra), quantidade (padrão 1), horas? }]; atividades: [{ frente?, servico?,
--     local?, km_texto?, lado_rotulo?, quantidade?, unidade?, executor?, obs?, … }] (ao menos frente, serviço ou
--     observação; os ids e as faixas que diario_montar devolve podem seguir junto). O banco confere e normaliza no
--     gatilho, para a função e para a gravação direta.
--   * Aprovado é travado: conteúdo e fotos só mudam depois de reabrir, e o diário aprovado não é excluído. O estado no
--     sistema externo (externo) é do conector: só o servidor o grava (o que a tela mandar nessa coluna não vale) e
--     ele muda mesmo com o diário aprovado.
--   * Retrato (retrato; só o banco grava, no gatilho, pela função ou pela gravação direta que aprova): na aprovação, o
--     que o PDF do aprovado precisa e o cliente da obra não lê — a obra (código, nome, empresa), os contratos das
--     frentes com atividade no dia (as das atividades do diário, pelo id ou pelo nome, e as dos lançamentos do dia;
--     sem contrato nelas, os ativos da obra, ou todos se nenhum estiver ativo), as demandas atendidas no dia (como em
--     diario_montar) e quem aprovou e quando. O PDF do aprovado sai dele, para todos os papéis, e não muda depois.
--     Reabrir mantém o retrato da última aprovação (como aprovado_em) até a próxima, que o refaz; o rascunho não usa o
--     retrato (o PDF dele é montado na hora).
--   * Fotos: da mesma obra, não excluídas, nunca a de evidência; até 300 por diário. diario_salvar com `fotos` troca
--     a lista inteira (a ordem padrão é a da lista).
--   * Proposta (diario_montar): atividades agrupadas por frente, serviço, local, lado e unidade (a unidade entra no
--     grupo: nunca se somam unidades diferentes), com a quantidade na unidade do serviço e as faixas de km juntadas
--     (o mesmo trecho lançado duas vezes aparece uma vez; trechos separados viram faixas separadas). Clima: chuva no
--     período em que um lançamento com chuva foi feito (pela hora do GPS; sem hora, manhã e tarde), "bom" nos períodos
--     de trabalho sem chuva marcada, noite vazia sem chuva. Efetivo e expediente: os do último diário da obra; sem
--     ele, as equipes com lançamento no dia (quantidade a informar) e o horário do calendário padrão da obra.
--     Demandas: os itens atendidos no dia. Fotos candidatas: as tiradas no dia, as ligadas a um lançamento do dia e as
--     de correção de um item atendido no dia (até 500), cada uma com a legenda sugerida.
--   * Leitura: quem lança produção na obra (god, adm, engenheiro, apoio e apontador) lê todos os diários; o cliente
--     da obra lê só os aprovados, com as fotos deles (o arquivo, pela regra do bucket, que já é dele). Gravação
--     (pelas funções ou direto, com as regras dos gatilhos): quem planeja a obra. Montar: a equipe interna da obra
--     (god, adm, engenheiro e apoio). Vínculo com o sistema externo: lido por quem lança; gravado só pelo servidor.
--   * Alerta diario_pendente (Edge Function acompanhamento-alertas-recalcular): nas obras de conserva e nas que já
--     têm algum diário, um por dia dos 7 anteriores a hoje com lançamento e sem diário aprovado (chave
--     diario_pendente|dia:AAAA-MM-DD); o de ontem é informativo e os mais antigos, atenção. Some ao aprovar.

-- ── 1. Diário ────────────────────────────────────────────────────────────────────────────────────────────────
create table public.obra_diario (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  data date not null,
  situacao text not null default 'rascunho',
  -- { manha, tarde, noite }: bom | nublado | chuva | impraticavel | null
  clima jsonb not null default '{"manha": null, "tarde": null, "noite": null}'::jsonb,
  -- índice do pluviômetro, em mm
  chuva_mm numeric(6,1),
  expediente_inicio time,
  expediente_fim time,
  -- [{ funcao, quantidade }]
  efetivo jsonb not null default '[]'::jsonb,
  -- [{ descricao, apelido?, equipamento_id?, quantidade, horas? }]
  equipamentos jsonb not null default '[]'::jsonb,
  -- [{ frente, servico, local, km_texto, lado_rotulo, quantidade, unidade, executor, obs, … }]
  atividades jsonb not null default '[]'::jsonb,
  ocorrencias text,
  comentarios text,
  -- a última aprovação (o banco grava); em rascunho com aprovado_em = reaberto depois de aprovado
  aprovado_em timestamptz,
  aprovado_por uuid references public.profiles(id) on delete set null,
  -- o diário no sistema externo (só o conector grava): { id?, situacao?, enviado_em?, obra_externa?,
  -- ultima_tentativa?: { em, ok, codigo?, erro?, execucao_id } }
  externo jsonb,
  -- o que o PDF do aprovado precisa, gravado pelo banco na aprovação (ver fn_diario_retrato)
  retrato jsonb,
  criado_por uuid references public.profiles(id) on delete set null,
  atualizado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_obra_diario unique (obra_id, data),
  constraint chk_obra_diario_situacao check (situacao in ('rascunho', 'aprovado')),
  constraint chk_obra_diario_chuva check (chuva_mm is null or chuva_mm between 0 and 1000),
  constraint chk_obra_diario_json check (
    jsonb_typeof(clima) = 'object' and jsonb_typeof(efetivo) = 'array' and jsonb_typeof(equipamentos) = 'array'
    and jsonb_typeof(atividades) = 'array' and (externo is null or jsonb_typeof(externo) = 'object')
    and (retrato is null or jsonb_typeof(retrato) = 'object')),
  constraint chk_obra_diario_tamanho check (
    length(efetivo::text) <= 100000 and length(equipamentos::text) <= 200000 and length(atividades::text) <= 800000
    and length(coalesce(externo::text, '')) <= 20000),
  constraint chk_obra_diario_textos check (
    char_length(coalesce(ocorrencias, '')) <= 20000 and char_length(coalesce(comentarios, '')) <= 20000)
);
comment on table public.obra_diario is
  'Diário de obra (relatório diário, RDO): um por obra e dia; rascunho ou aprovado (travado até reabrir). As fotos escolhidas estão em obra_diario_foto.';
comment on column public.obra_diario.aprovado_em is
  'Última aprovação (gravada pelo banco). Em rascunho com aprovado_em preenchida: reaberto depois de aprovado.';
comment on column public.obra_diario.externo is
  'O diário no sistema externo de diário de obra (só o conector grava): id, situação, quando foi enviado e a última tentativa.';
comment on column public.obra_diario.retrato is
  'Gravado pelo banco na aprovação (o PDF do aprovado sai dele): obra, contratos, demandas atendidas no dia e quem aprovou. Fica com a última aprovação até a próxima.';
create index idx_obra_diario_obra on public.obra_diario (obra_id, data desc);

-- Número de um campo JSON (número ou texto "1234,5"); vazio = null. _onde vai na mensagem de recusa.
create function public.fn_diario_numero(_v jsonb, _onde text) returns numeric
language plpgsql immutable
set search_path to 'public'
as $$
declare
  v_txt text;
begin
  if _v is null or _v = 'null'::jsonb then return null; end if;
  if jsonb_typeof(_v) = 'number' then return (_v #>> '{}')::numeric; end if;
  if jsonb_typeof(_v) = 'string' then
    v_txt := btrim(_v #>> '{}');
    if v_txt = '' then return null; end if;
    -- "1.234,5" → 1234.5 (com vírgula, o ponto é o separador de milhar)
    if v_txt like '%,%' then v_txt := replace(replace(v_txt, '.', ''), ',', '.'); end if;
    begin
      return v_txt::numeric;
    exception when others then
      raise exception '%: número inválido (%)', _onde, _v #>> '{}';
    end;
  end if;
  raise exception '%: use um número', _onde;
end
$$;
revoke execute on function public.fn_diario_numero(jsonb, text) from public, anon, authenticated;

-- Número em texto com vírgula, até 3 casas, sem zeros à direita (km 190,4; 0,48).
create function public.fn_diario_num_texto(_n numeric) returns text
language sql immutable
set search_path to 'public'
as $$
  select case when _n is null then null else replace(trim_scale(round(_n, 3))::text, '.', ',') end
$$;
revoke execute on function public.fn_diario_num_texto(numeric) from public, anon, authenticated;

-- A hora (0 a 23, fuso -03:00) de um instante em texto ISO, ou null se não der para ler.
create function public.fn_diario_hora_local(_txt text) returns integer
language plpgsql stable
set search_path to 'public'
as $$
begin
  if _txt is null or _txt !~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}' then return null; end if;
  return extract(hour from (_txt::timestamptz at time zone 'America/Sao_Paulo'))::integer;
exception when others then
  return null;
end
$$;
revoke execute on function public.fn_diario_hora_local(text) from public, anon, authenticated;

-- As demandas atendidas no dia (os itens, na ordem do atendimento), para a proposta (diario_montar) e o retrato da
-- aprovação. Interna: não confere permissão (quem chama confere).
create function public.fn_diario_demandas(_obra_id uuid, _data date) returns jsonb
language sql stable security definer
set search_path to 'public'
as $$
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
           'lado', i.lado, 'lado_rotulo', coalesce(t.lado_rotulos ->> i.lado, i.lado_texto, i.lado),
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
   where i.obra_id = _obra_id and i.situacao = 'atendido'
     and (i.atendido_em at time zone 'America/Sao_Paulo')::date = _data
$$;
revoke execute on function public.fn_diario_demandas(uuid, date) from public, anon, authenticated;

-- O retrato do diário na aprovação (o gatilho de obra_diario grava; interna). Devolve:
-- { versao: 1, obra: { id, codigo, nome, empresa }, contratos: [{ id, numero, nome, cliente }],
--   contratos_origem: 'frentes' (os das frentes com atividade no dia) | 'ativos' (sem como saber: os ativos da obra,
--   ou todos se nenhum estiver ativo) | null (a obra não tem contrato), demandas: [como em diario_montar.demandas],
--   aprovado_em, aprovado_por, aprovado_por_nome }
create function public.fn_diario_retrato(_obra_id uuid, _data date, _atividades jsonb, _aprovado_em timestamptz,
                                         _aprovado_por uuid) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_obra jsonb;
  v_contratos jsonb;
  v_origem text;
begin
  select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome, 'empresa', e.nome)
    into v_obra
    from public.obras o
    left join public.empresas e on e.id = o.empresa_id
   where o.id = _obra_id;

  -- as frentes com atividade no dia: as das atividades do diário (pelo id ou pelo nome) e as dos lançamentos do dia
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome, 'cliente', c.cliente)
                            order by c.ordem, c.numero), '[]'::jsonb)
    into v_contratos
    from public.obra_contrato c
   where c.obra_id = _obra_id
     and exists (
       select 1 from public.obra_frente f
        where f.obra_id = _obra_id and f.contrato_id = c.id
          and (exists (select 1 from public.acompanhamento_producao p
                        where p.obra_id = _obra_id and p.data = _data and p.frente_id = f.id)
               or exists (select 1
                            from jsonb_array_elements(case when jsonb_typeof(_atividades) = 'array'
                                                           then _atividades else '[]'::jsonb end) a(v)
                           where a.v ->> 'frente_id' = f.id::text
                              or lower(btrim(a.v ->> 'frente')) = lower(btrim(f.nome)))));
  v_origem := case when jsonb_array_length(v_contratos) > 0 then 'frentes' end;
  if v_origem is null then
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome, 'cliente', c.cliente)
                              order by c.ordem, c.numero), '[]'::jsonb)
      into v_contratos
      from public.obra_contrato c
     where c.obra_id = _obra_id
       and (c.ativo or not exists (select 1 from public.obra_contrato x where x.obra_id = _obra_id and x.ativo));
    v_origem := case when jsonb_array_length(v_contratos) > 0 then 'ativos' end;
  end if;

  return jsonb_build_object(
    'versao', 1,
    'obra', v_obra,
    'contratos', v_contratos,
    'contratos_origem', v_origem,
    'demandas', public.fn_diario_demandas(_obra_id, _data),
    'aprovado_em', _aprovado_em,
    'aprovado_por', _aprovado_por,
    'aprovado_por_nome', (select p.nome from public.profiles p where p.id = _aprovado_por));
end
$$;
revoke execute on function public.fn_diario_retrato(uuid, date, jsonb, timestamptz, uuid) from public, anon, authenticated;

-- Confere e normaliza o diário; trava o aprovado; grava quando e quem aprovou e o retrato.
create function public.fn_obra_diario_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_dia text := to_char(new.data, 'DD/MM/YYYY');
  v_conteudo boolean;
  v_servico boolean;
  r record;
  e jsonb;
  n bigint;
  v_lista jsonb;
  v_num numeric;
  v_txt text;
begin
  v_servico := coalesce(auth.role(), '') <> 'authenticated';
  if tg_op = 'UPDATE' then
    if new.obra_id <> old.obra_id then raise exception 'O diário não muda de obra'; end if;
    if new.data <> old.data then
      raise exception 'O diário não muda de dia: exclua o rascunho de % e faça o do dia certo', to_char(old.data, 'DD/MM/YYYY');
    end if;
  elsif new.data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'O diário de % ainda não pode ser feito: a data é futura', v_dia;
  end if;

  -- o estado no sistema externo é do conector (o servidor)
  if not v_servico then
    new.externo := case when tg_op = 'INSERT' then null else old.externo end;
  end if;

  v_conteudo := tg_op = 'INSERT'
    or (new.clima, new.chuva_mm, new.expediente_inicio, new.expediente_fim, new.efetivo, new.equipamentos,
        new.atividades, new.ocorrencias, new.comentarios)
       is distinct from
       (old.clima, old.chuva_mm, old.expediente_inicio, old.expediente_fim, old.efetivo, old.equipamentos,
        old.atividades, old.ocorrencias, old.comentarios);

  if tg_op = 'INSERT' then
    if new.situacao = 'aprovado' then
      raise exception 'Crie o diário como rascunho e aprove depois';
    end if;
    new.aprovado_em := null;
    new.aprovado_por := null;
    new.criado_por := coalesce(new.criado_por, auth.uid());
  else
    if old.situacao = 'aprovado' and new.situacao = 'aprovado' and v_conteudo then
      raise exception 'O diário de % já foi aprovado: reabra-o para alterar', v_dia;
    end if;
    if new.situacao = 'aprovado' and old.situacao <> 'aprovado' then
      new.aprovado_em := now();
      new.aprovado_por := auth.uid();
    else
      -- quando e quem aprovou são do banco (a cascata da exclusão do usuário, que só zera a coluna, passa)
      new.aprovado_em := old.aprovado_em;
      if not (new.aprovado_por is null and old.aprovado_por is not null
              and not exists (select 1 from public.profiles where id = old.aprovado_por)) then
        new.aprovado_por := old.aprovado_por;
      end if;
    end if;
    if not (new.criado_por is null and old.criado_por is not null
            and not exists (select 1 from public.profiles where id = old.criado_por)) then
      new.criado_por := old.criado_por;
    end if;
  end if;
  if tg_op = 'INSERT' or v_conteudo or new.situacao is distinct from old.situacao then
    new.atualizado_por := coalesce(auth.uid(), new.atualizado_por);
  end if;

  if v_conteudo then
    -- clima
    if new.clima is null or new.clima = 'null'::jsonb then new.clima := '{}'::jsonb; end if;
    if jsonb_typeof(new.clima) <> 'object' then
      raise exception 'clima deve ser um objeto { manha, tarde, noite }';
    end if;
    v_lista := '{}'::jsonb;
    for r in select key, value from jsonb_each(new.clima) loop
      if r.key not in ('manha', 'tarde', 'noite') then
        raise exception 'Período do clima inválido: % (use manha, tarde ou noite)', r.key;
      end if;
      v_txt := case when r.value = 'null'::jsonb then null
                    when jsonb_typeof(r.value) = 'string' then nullif(replace(lower(btrim(r.value #>> '{}')), 'á', 'a'), '')
                    else '?' end;
      if v_txt is not null and v_txt not in ('bom', 'nublado', 'chuva', 'impraticavel') then
        raise exception 'Clima inválido de %: % (use bom, nublado, chuva ou impraticavel)', r.key, r.value #>> '{}';
      end if;
      v_lista := v_lista || jsonb_build_object(r.key, v_txt);
    end loop;
    new.clima := jsonb_build_object('manha', v_lista->'manha', 'tarde', v_lista->'tarde', 'noite', v_lista->'noite');

    -- efetivo
    if new.efetivo is null or new.efetivo = 'null'::jsonb then new.efetivo := '[]'::jsonb; end if;
    if jsonb_typeof(new.efetivo) <> 'array' then
      raise exception 'efetivo deve ser a lista { funcao, quantidade }';
    end if;
    if jsonb_array_length(new.efetivo) > 300 then raise exception 'Efetivo: até 300 linhas'; end if;
    v_lista := '[]'::jsonb;
    for e, n in select x.v, x.o from jsonb_array_elements(new.efetivo) with ordinality as x(v, o) loop
      if jsonb_typeof(e) <> 'object' then
        raise exception 'Efetivo, linha %: cada linha é um objeto { funcao, quantidade }', n;
      end if;
      v_txt := nullif(btrim(e->>'funcao'), '');
      if v_txt is null then raise exception 'Efetivo, linha %: informe a função', n; end if;
      if char_length(v_txt) > 120 then raise exception 'Efetivo, linha %: função com mais de 120 caracteres', n; end if;
      v_num := public.fn_diario_numero(e->'quantidade', format('Efetivo, linha %s, quantidade', n));
      if v_num is not null and (v_num < 0 or v_num <> trunc(v_num) or v_num > 100000) then
        raise exception 'Efetivo, linha %: a quantidade é o número de pessoas (inteiro, 0 ou mais)', n;
      end if;
      v_lista := v_lista || jsonb_build_array(e || jsonb_build_object('funcao', v_txt, 'quantidade', v_num));
    end loop;
    new.efetivo := v_lista;

    -- equipamentos
    if new.equipamentos is null or new.equipamentos = 'null'::jsonb then new.equipamentos := '[]'::jsonb; end if;
    if jsonb_typeof(new.equipamentos) <> 'array' then
      raise exception 'equipamentos deve ser a lista { descricao, apelido?, equipamento_id?, quantidade, horas? }';
    end if;
    if jsonb_array_length(new.equipamentos) > 500 then raise exception 'Equipamentos: até 500 linhas'; end if;
    v_lista := '[]'::jsonb;
    for e, n in select x.v, x.o from jsonb_array_elements(new.equipamentos) with ordinality as x(v, o) loop
      if jsonb_typeof(e) <> 'object' then
        raise exception 'Equipamentos, linha %: cada linha é um objeto { descricao, quantidade, horas? }', n;
      end if;
      v_txt := coalesce(nullif(btrim(e->>'descricao'), ''), nullif(btrim(e->>'apelido'), ''));
      if v_txt is null then raise exception 'Equipamentos, linha %: informe a descrição do equipamento', n; end if;
      if char_length(v_txt) > 200 or char_length(coalesce(e->>'apelido', '')) > 60 then
        raise exception 'Equipamentos, linha %: descrição com mais de 200 caracteres ou apelido com mais de 60', n;
      end if;
      if nullif(e->>'equipamento_id', '') is not null then
        if (e->>'equipamento_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           or not exists (select 1 from public.obra_equipamento oe
                           where oe.id = (e->>'equipamento_id')::uuid and oe.obra_id = new.obra_id) then
          raise exception 'Equipamentos, linha %: equipamento de outra obra', n;
        end if;
      end if;
      v_num := coalesce(public.fn_diario_numero(e->'quantidade', format('Equipamentos, linha %s, quantidade', n)), 1);
      if v_num < 0 or v_num > 10000 then raise exception 'Equipamentos, linha %: quantidade inválida', n; end if;
      e := e || jsonb_build_object('descricao', v_txt, 'quantidade', v_num,
                                   'horas', public.fn_diario_numero(e->'horas', format('Equipamentos, linha %s, horas', n)));
      if (e->>'horas')::numeric < 0 or (e->>'horas')::numeric > 100000 then
        raise exception 'Equipamentos, linha %: horas inválidas', n;
      end if;
      v_lista := v_lista || jsonb_build_array(e);
    end loop;
    new.equipamentos := v_lista;

    -- atividades
    if new.atividades is null or new.atividades = 'null'::jsonb then new.atividades := '[]'::jsonb; end if;
    if jsonb_typeof(new.atividades) <> 'array' then
      raise exception 'atividades deve ser a lista { frente, servico, local, km_texto, lado_rotulo, quantidade, unidade, executor, obs }';
    end if;
    if jsonb_array_length(new.atividades) > 1000 then raise exception 'Atividades: até 1.000 linhas'; end if;
    v_lista := '[]'::jsonb;
    for e, n in select x.v, x.o from jsonb_array_elements(new.atividades) with ordinality as x(v, o) loop
      if jsonb_typeof(e) <> 'object' then
        raise exception 'Atividades, linha %: cada linha é um objeto { frente, servico, … }', n;
      end if;
      if coalesce(nullif(btrim(e->>'servico'), ''), nullif(btrim(e->>'frente'), ''), nullif(btrim(e->>'obs'), '')) is null then
        raise exception 'Atividades, linha %: informe o serviço, a frente ou a observação', n;
      end if;
      if char_length(coalesce(e->>'servico', '')) > 300 or char_length(coalesce(e->>'frente', '')) > 200
         or char_length(coalesce(e->>'local', '')) > 200 or char_length(coalesce(e->>'km_texto', '')) > 1000
         or char_length(coalesce(e->>'lado_rotulo', '')) > 60 or char_length(coalesce(e->>'unidade', '')) > 20
         or char_length(coalesce(e->>'executor', '')) > 1000 or char_length(coalesce(e->>'obs', '')) > 4000 then
        raise exception 'Atividades, linha %: texto longo demais', n;
      end if;
      e := e || jsonb_build_object('quantidade',
                                   public.fn_diario_numero(e->'quantidade', format('Atividades, linha %s, quantidade', n)));
      v_lista := v_lista || jsonb_build_array(e);
    end loop;
    new.atividades := v_lista;

    new.ocorrencias := nullif(btrim(new.ocorrencias), '');
    new.comentarios := nullif(btrim(new.comentarios), '');
  end if;

  -- o retrato é do banco: refeito a cada aprovação (com o conteúdo já conferido); reabrir o mantém até a próxima
  if tg_op = 'INSERT' then
    new.retrato := null;
  elsif new.situacao = 'aprovado' and old.situacao <> 'aprovado' then
    new.retrato := public.fn_diario_retrato(new.obra_id, new.data, new.atividades, new.aprovado_em, new.aprovado_por);
  else
    new.retrato := old.retrato;
  end if;

  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_obra_diario_antes() from public, anon, authenticated;
create trigger trg_obra_diario_antes before insert or update on public.obra_diario
  for each row execute function public.fn_obra_diario_antes();

-- O diário aprovado não é excluído (reabra antes); a exclusão da obra passa.
create function public.fn_obra_diario_excluir() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if old.situacao = 'aprovado' and not public.excluindo_obra()
     and exists (select 1 from public.obras where id = old.obra_id) then
    raise exception 'O diário de % já foi aprovado: reabra-o antes de excluir', to_char(old.data, 'DD/MM/YYYY');
  end if;
  return old;
end
$$;
revoke execute on function public.fn_obra_diario_excluir() from public, anon, authenticated;
create trigger trg_obra_diario_excluir before delete on public.obra_diario
  for each row execute function public.fn_obra_diario_excluir();

-- ── 2. Fotos do diário ───────────────────────────────────────────────────────────────────────────────────────
create table public.obra_diario_foto (
  diario_id uuid not null references public.obra_diario(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  foto_id uuid not null references public.acompanhamento_foto(id) on delete cascade,
  legenda text,
  ordem integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (diario_id, foto_id),
  constraint chk_obra_diario_foto_legenda check (char_length(coalesce(legenda, '')) <= 500)
);
comment on table public.obra_diario_foto is
  'Fotos escolhidas para o diário de obra (da obra; de produção ou de correção de demanda, nunca a evidência do cliente), com legenda e ordem.';
create index idx_obra_diario_foto_foto on public.obra_diario_foto (foto_id);
create index idx_obra_diario_foto_obra on public.obra_diario_foto (obra_id);

create function public.fn_obra_diario_foto_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_d record;
  v_f record;
begin
  if tg_op = 'UPDATE' and (new.diario_id <> old.diario_id or new.foto_id <> old.foto_id) then
    raise exception 'A foto do diário não muda de diário nem de arquivo: tire-a e escolha a outra';
  end if;
  select obra_id, data, situacao into v_d from public.obra_diario where id = new.diario_id;
  if v_d.obra_id is null then raise exception 'Diário inexistente'; end if;
  if v_d.situacao = 'aprovado' then
    raise exception 'O diário de % já foi aprovado: reabra-o para alterar as fotos', to_char(v_d.data, 'DD/MM/YYYY');
  end if;
  new.obra_id := v_d.obra_id;
  if tg_op = 'INSERT' then
    select obra_id, papel, excluida_em into v_f from public.acompanhamento_foto where id = new.foto_id;
    if v_f.obra_id is null or v_f.obra_id <> v_d.obra_id then raise exception 'Foto de outra obra'; end if;
    if v_f.excluida_em is not null then raise exception 'A foto foi excluída da galeria'; end if;
    if v_f.papel = 'evidencia' then
      raise exception 'A foto de evidência é a que veio do cliente com o pedido: escolha uma foto da obra';
    end if;
  end if;
  new.legenda := nullif(btrim(new.legenda), '');
  return new;
end
$$;
revoke execute on function public.fn_obra_diario_foto_antes() from public, anon, authenticated;
create trigger trg_obra_diario_foto_antes before insert or update on public.obra_diario_foto
  for each row execute function public.fn_obra_diario_foto_antes();

-- Foto do diário aprovado só sai com a reabertura; a exclusão do diário, da foto (em cascata) e da obra passam.
create function public.fn_obra_diario_foto_excluir() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_d record;
begin
  select data, situacao into v_d from public.obra_diario where id = old.diario_id;
  if v_d.situacao = 'aprovado' and not public.excluindo_obra()
     and exists (select 1 from public.acompanhamento_foto where id = old.foto_id) then
    raise exception 'O diário de % já foi aprovado: reabra-o para alterar as fotos', to_char(v_d.data, 'DD/MM/YYYY');
  end if;
  return old;
end
$$;
revoke execute on function public.fn_obra_diario_foto_excluir() from public, anon, authenticated;
create trigger trg_obra_diario_foto_excluir before delete on public.obra_diario_foto
  for each row execute function public.fn_obra_diario_foto_excluir();

-- ── 3. Views ─────────────────────────────────────────────────────────────────────────────────────────────────
-- O diário com os totais, quem aprovou, o estado no sistema externo e o retrato da aprovação.
create view public.vw_obra_diario with (security_invoker = 'true') as
 select d.id,
    d.obra_id,
    d.data,
    extract(isodow from d.data)::integer as dia_semana,
    d.situacao,
    d.clima,
    d.chuva_mm,
    d.expediente_inicio,
    d.expediente_fim,
    d.efetivo,
    d.equipamentos,
    d.atividades,
    d.ocorrencias,
    d.comentarios,
    jsonb_array_length(d.atividades) as atividades_total,
    ( select coalesce(sum(nullif(x.v ->> 'quantidade', '')::numeric), 0)
        from jsonb_array_elements(d.efetivo) as x(v)) as efetivo_total,
    ( select coalesce(sum(coalesce(nullif(x.v ->> 'quantidade', '')::numeric, 1)), 0)
        from jsonb_array_elements(d.equipamentos) as x(v)) as equipamentos_total,
    ( select count(*) from public.obra_diario_foto f where f.diario_id = d.id) as fotos_total,
    d.aprovado_em,
    d.aprovado_por,
    pa.nome as aprovado_por_nome,
    d.externo,
    d.externo ->> 'id' as externo_id,
    d.externo ->> 'situacao' as externo_situacao,
    d.criado_por,
    pc.nome as criado_por_nome,
    d.atualizado_por,
    pu.nome as atualizado_por_nome,
    d.created_at,
    d.updated_at,
    d.retrato
   from public.obra_diario d
     left join public.profiles pa on pa.id = d.aprovado_por
     left join public.profiles pc on pc.id = d.criado_por
     left join public.profiles pu on pu.id = d.atualizado_por;

-- As fotos do diário com o arquivo (o PDF e a tela assinam a URL pelo storage_key).
create view public.vw_obra_diario_foto with (security_invoker = 'true') as
 select df.diario_id,
    df.obra_id,
    d.data,
    d.situacao as diario_situacao,
    df.foto_id,
    df.legenda,
    df.ordem,
    f.storage_bucket,
    f.storage_key,
    f.mime,
    f.width,
    f.height,
    f.captured_at,
    f.lat,
    f.lng,
    coalesce(f.papel, 'producao') as papel,
    f.producao_id,
    f.demanda_item_id,
    f.servico_nome,
    (f.excluida_em is not null) as excluida
   from public.obra_diario_foto df
     join public.obra_diario d on d.id = df.diario_id
     left join public.acompanhamento_foto f on f.id = df.foto_id;

-- ── 4. Funções ───────────────────────────────────────────────────────────────────────────────────────────────
-- A proposta do diário do dia (não grava). Ver as regras no cabeçalho. Devolve:
-- { obra, data, dia_semana, diario (o já salvo do dia: id, situacao, aprovado_em, fotos) | null, lancamentos,
--   clima, chuva { lancamentos, frentes, locais }, chuva_mm, expediente_inicio, expediente_fim, expediente_origem,
--   efetivo, efetivo_origem, equipes, equipamentos, atividades, demandas, fotos, fotos_total, avisos }.
create function public.diario_montar(_obra_id uuid, _data date) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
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
             'descricao', coalesce(nullif(btrim(v.modelo), ''), initcap(v.tipo)) || ' (' || v.prefixo || ')',
             'apelido', oe.apelido, 'equipamento_id', oe.id, 'quantidade', 1, 'horas', null, 'lancamentos', x.n,
             'frentes', x.frentes)
             order by oe.apelido), '[]'::jsonb) as lista
      from (select equipamento_id, count(*) as n,
                   coalesce(to_jsonb(array_agg(distinct frente) filter (where frente is not null)), '[]'::jsonb) as frentes
              from p where equipamento_id is not null group by equipamento_id) x
      join public.obra_equipamento oe on oe.id = x.equipamento_id
      join public.frota_veiculo v on v.id = oe.veiculo_id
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
           coalesce(tp.lado_rotulos ->> pp.lado, pp.lado, td.lado_rotulos ->> di.lado, di.lado_texto, di.lado) as lado_rotulo,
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
$$;

-- Cria ou altera o diário do dia, com as fotos escolhidas, numa transação. _dados: { id? | data (AAAA-MM-DD ou
-- DD/MM/AAAA), clima?, chuva_mm?, expediente_inicio? (HH:MM), expediente_fim?, efetivo?, equipamentos?,
-- atividades?, ocorrencias?, comentarios?, fotos?: [{ foto_id, legenda?, ordem? }] }. Chave que não vem fica como
-- está; nula limpa. Sem id, o diário do mesmo dia é usado (ou criado em rascunho). `fotos` troca a lista inteira.
-- Devolve o id.
create function public.diario_salvar(_obra_id uuid, _dados jsonb) returns uuid
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_data date;
  v_txt text;
  v_d record;
  v_ini time;
  v_fim time;
  f jsonb;
  n bigint;
  v_foto uuid;
  v_ids uuid[] := '{}';
  v_msg text;
  v_code text;
begin
  if not public.chamada_autorizada(_obra_id, 'planejar') then
    raise exception 'Sem permissão para fazer o diário desta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_dados) is distinct from 'object' then
    raise exception 'Mande o diário como um objeto { data, clima?, efetivo?, equipamentos?, atividades?, ocorrencias?, comentarios?, fotos? }';
  end if;
  v_id := case when nullif(_dados->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               then (_dados->>'id')::uuid
               when nullif(_dados->>'id', '') is not null then '00000000-0000-0000-0000-000000000000'::uuid end;
  v_txt := nullif(btrim(_dados->>'data'), '');
  if v_txt is not null then
    begin
      v_data := case when v_txt ~ '^\d{1,2}/\d{1,2}/\d{4}$' then to_date(v_txt, 'DD/MM/YYYY') else v_txt::date end;
    exception when others then
      raise exception 'Data inválida: % (use AAAA-MM-DD ou DD/MM/AAAA)', v_txt;
    end;
  end if;
  foreach v_txt in array array['expediente_inicio', 'expediente_fim'] loop
    if nullif(btrim(_dados->>v_txt), '') is not null then
      begin
        if v_txt = 'expediente_inicio' then v_ini := (_dados->>v_txt)::time; else v_fim := (_dados->>v_txt)::time; end if;
      exception when others then
        raise exception 'Horário inválido em %: % (use HH:MM)', v_txt, _dados->>v_txt;
      end;
    end if;
  end loop;

  if v_id is not null then
    select id, data, situacao into v_d from public.obra_diario where id = v_id and obra_id = _obra_id;
    if v_d.id is null then raise exception 'Diário não encontrado nesta obra'; end if;
    if v_data is not null and v_data <> v_d.data then
      raise exception 'O diário não muda de dia: exclua o rascunho de % e faça o do dia certo', to_char(v_d.data, 'DD/MM/YYYY');
    end if;
  else
    if v_data is null then raise exception 'Informe o dia do diário (data: AAAA-MM-DD)'; end if;
    select id, data, situacao into v_d from public.obra_diario where obra_id = _obra_id and data = v_data;
    if v_d.id is null then
      insert into public.obra_diario (obra_id, data) values (_obra_id, v_data) returning id, data, situacao into v_d;
    end if;
    v_id := v_d.id;
  end if;
  if v_d.situacao = 'aprovado'
     and _dados ?| array['clima', 'chuva_mm', 'expediente_inicio', 'expediente_fim', 'efetivo', 'equipamentos',
                         'atividades', 'ocorrencias', 'comentarios', 'fotos'] then
    raise exception 'O diário de % já foi aprovado: reabra-o para alterar', to_char(v_d.data, 'DD/MM/YYYY');
  end if;

  update public.obra_diario set
    clima = case when _dados ? 'clima' then coalesce(_dados->'clima', '{}'::jsonb) else clima end,
    chuva_mm = case when _dados ? 'chuva_mm' then public.fn_diario_numero(_dados->'chuva_mm', 'chuva_mm') else chuva_mm end,
    expediente_inicio = case when _dados ? 'expediente_inicio' then v_ini else expediente_inicio end,
    expediente_fim = case when _dados ? 'expediente_fim' then v_fim else expediente_fim end,
    efetivo = case when _dados ? 'efetivo' then coalesce(_dados->'efetivo', '[]'::jsonb) else efetivo end,
    equipamentos = case when _dados ? 'equipamentos' then coalesce(_dados->'equipamentos', '[]'::jsonb) else equipamentos end,
    atividades = case when _dados ? 'atividades' then coalesce(_dados->'atividades', '[]'::jsonb) else atividades end,
    ocorrencias = case when _dados ? 'ocorrencias' then _dados->>'ocorrencias' else ocorrencias end,
    comentarios = case when _dados ? 'comentarios' then _dados->>'comentarios' else comentarios end
   where id = v_id;

  if _dados ? 'fotos' then
    if _dados->'fotos' = 'null'::jsonb then
      delete from public.obra_diario_foto where diario_id = v_id;
    else
      if jsonb_typeof(_dados->'fotos') <> 'array' then
        raise exception 'fotos deve ser a lista { foto_id, legenda?, ordem? } das fotos escolhidas';
      end if;
      if jsonb_array_length(_dados->'fotos') > 300 then raise exception 'Até 300 fotos por diário'; end if;
      for f, n in select x.v, x.o from jsonb_array_elements(_dados->'fotos') with ordinality as x(v, o) loop
        begin
          v_txt := case when jsonb_typeof(f) = 'string' then f #>> '{}'
                        when jsonb_typeof(f) = 'object' then f->>'foto_id' end;
          if v_txt is null or v_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
            raise exception 'informe o foto_id (o id da foto)';
          end if;
          v_foto := v_txt::uuid;
          if v_foto = any(v_ids) then raise exception 'foto repetida na lista'; end if;
          v_ids := v_ids || v_foto;
          insert into public.obra_diario_foto (diario_id, obra_id, foto_id, legenda, ordem)
          values (v_id, _obra_id, v_foto,
                  case when jsonb_typeof(f) = 'object' then f->>'legenda' end,
                  coalesce(case when jsonb_typeof(f) = 'object' then public.fn_diario_numero(f->'ordem', 'ordem')::integer end,
                           n::integer))
          on conflict (diario_id, foto_id) do update set legenda = excluded.legenda, ordem = excluded.ordem;
        exception when others then
          get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
          raise exception using message = format('Foto %s: %s', n, v_msg), errcode = v_code;
        end;
      end loop;
      delete from public.obra_diario_foto where diario_id = v_id and not (foto_id = any(v_ids));
    end if;
  end if;
  return v_id;
end
$$;

-- Aprova o diário (o banco grava quando, quem e o retrato; trava conteúdo e fotos). Já aprovado: devolve como está.
-- Devolve o diário como em vw_obra_diario.
create function public.diario_aprovar(_diario_id uuid) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v record;
  v_res jsonb;
begin
  select id, obra_id, situacao into v from public.obra_diario where id = _diario_id;
  if v.id is null or not public.chamada_autorizada(v.obra_id, 'planejar') then
    raise exception 'Diário não encontrado ou sem permissão para aprovar' using errcode = '42501';
  end if;
  if v.situacao <> 'aprovado' then
    update public.obra_diario set situacao = 'aprovado' where id = _diario_id;
  end if;
  select to_jsonb(r) into v_res from public.vw_obra_diario r where r.id = _diario_id;
  return v_res;
end
$$;

-- Reabre o diário aprovado (volta a rascunho; aprovado_em/aprovado_por e o retrato ficam com a última aprovação até a
-- próxima; o estado no sistema externo fica como está). Devolve o diário como em vw_obra_diario.
create function public.diario_reabrir(_diario_id uuid) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v record;
  v_res jsonb;
begin
  select id, obra_id, situacao into v from public.obra_diario where id = _diario_id;
  if v.id is null or not public.chamada_autorizada(v.obra_id, 'planejar') then
    raise exception 'Diário não encontrado ou sem permissão para reabrir' using errcode = '42501';
  end if;
  if v.situacao <> 'rascunho' then
    update public.obra_diario set situacao = 'rascunho' where id = _diario_id;
  end if;
  select to_jsonb(r) into v_res from public.vw_obra_diario r where r.id = _diario_id;
  return v_res;
end
$$;

-- ── 5. Conector do sistema de diário de obra ─────────────────────────────────────────────────────────────────
-- O tipo novo de integração (mantém os que já existem).
do $$
declare
  v_def text;
  v_tipos text[];
begin
  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c
   where c.conrelid = 'public.integracao'::regclass and c.conname = 'chk_integracao_tipo';
  select array_agg(m[1]) into v_tipos from regexp_matches(coalesce(v_def, ''), '''([a-z_]+)''', 'g') as m;
  if not ('diario_obra' = any(coalesce(v_tipos, '{}'))) then
    if v_def is not null then
      alter table public.integracao drop constraint chk_integracao_tipo;
    end if;
    execute format('alter table public.integracao add constraint chk_integracao_tipo check (tipo = any (%L::text[]))',
                   coalesce(v_tipos, '{}') || 'diario_obra'::text);
  end if;
end
$$;

create table public.diario_obra_vinculo (
  obra_id uuid primary key references public.obras(id) on delete cascade,
  integracao_id uuid not null references public.integracao(id) on delete cascade,
  externo_obra_id text not null,
  externo_obra_nome text,
  ativo boolean not null default true,
  vinculado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_diario_obra_vinculo_externo check (btrim(externo_obra_id) <> '' and char_length(externo_obra_id) <= 100),
  constraint chk_diario_obra_vinculo_nome check (char_length(coalesce(externo_obra_nome, '')) <= 300)
);
comment on table public.diario_obra_vinculo is
  'Obra do InfraWork ligada a uma obra do sistema externo de diário de obra (integracao tipo diario_obra). Gravada só pela Edge Function diario-obra, que confere a obra lá.';
create unique index uq_diario_obra_vinculo_externo on public.diario_obra_vinculo (integracao_id, externo_obra_id) where ativo;
create trigger trg_diario_obra_vinculo_touch before update on public.diario_obra_vinculo
  for each row execute function public.fn_touch_updated_at();

-- ── 6. Alertas: o tipo novo (mantém os que já existem) ───────────────────────────────────────────────────────
do $$
declare
  v_def text;
  v_tipos text[];
begin
  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c
   where c.conrelid = 'public.acompanhamento_alerta'::regclass and c.conname = 'chk_acomp_alerta_tipo';
  select array_agg(m[1]) into v_tipos from regexp_matches(coalesce(v_def, ''), '''([a-z_]+)''', 'g') as m;
  if not ('diario_pendente' = any(coalesce(v_tipos, '{}'))) then
    if v_def is not null then
      alter table public.acompanhamento_alerta drop constraint chk_acomp_alerta_tipo;
    end if;
    execute format('alter table public.acompanhamento_alerta add constraint chk_acomp_alerta_tipo check (tipo = any (%L::text[]))',
                   coalesce(v_tipos, '{}') || 'diario_pendente'::text);
  end if;
end
$$;

-- ── 7. Regras de acesso ──────────────────────────────────────────────────────────────────────────────────────
-- Leitura: quem lança produção na obra lê todos; o cliente da obra, só os aprovados (e as fotos deles). Gravação:
-- quem planeja a obra. Vínculo com o sistema externo: lido por quem lança; gravado só pelo servidor.
alter table public.obra_diario enable row level security;
alter table public.obra_diario_foto enable row level security;
alter table public.diario_obra_vinculo enable row level security;

create policy obra_diario_select on public.obra_diario for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar'))
         or (situacao = 'aprovado' and obra_id in (select public.obras_permitidas('acompanhamento'))));
create policy obra_diario_insert on public.obra_diario for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_diario_update on public.obra_diario for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_diario_delete on public.obra_diario for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy obra_diario_foto_select on public.obra_diario_foto for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar'))
         or diario_id in (select d.id from public.obra_diario d
                           where d.situacao = 'aprovado'
                             and d.obra_id in (select public.obras_permitidas('acompanhamento'))));
create policy obra_diario_foto_insert on public.obra_diario_foto for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_diario_foto_update on public.obra_diario_foto for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_diario_foto_delete on public.obra_diario_foto for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy diario_obra_vinculo_select on public.diario_obra_vinculo for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar')));
revoke insert, update, delete on table public.diario_obra_vinculo from authenticated;

revoke all on table public.obra_diario, public.obra_diario_foto, public.diario_obra_vinculo, public.vw_obra_diario,
  public.vw_obra_diario_foto from anon;
