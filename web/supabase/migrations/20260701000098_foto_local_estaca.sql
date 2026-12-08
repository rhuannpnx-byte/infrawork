-- 0098 — Local e estaca na foto
--
-- A equipe quer ver em que estaca cada foto foi tirada. No app, a tela da foto ganha o seletor do local, a estaca
-- (digitada ou pela posição da foto projetada no eixo, como no lançamento da conserva) e a linha na marca d'água; a
-- foto grava o local e a posição, e a galeria do web mostra e filtra por eles.
--
--   1. acompanhamento_foto.trecho_id (o local, obra_trecho) e posicao_m (a posição no eixo, em metros internos, a
--      mesma régua de posicao_inicio_m da produção). Fotos de antes ficam sem local.
--   2. fn_acompanhamento_foto_local (gatilho): o local é da obra; área não tem posição; a posição cabe no local;
--      sem local, sem posição. Vale para o app, o web e o MCP (que grava na tabela).
--   3. campo_registrar_foto: aceita trecho_id e posicao_m (o resto como na 0082). O app manda as duas chaves sempre;
--      o banco anterior a esta migração as ignora. A foto espera na fila do aparelho, então o local que sumiu não a
--      recusa: ela entra sem local (e sem a posição que não cabe mais no local).
--   4. vw_acompanhamento_foto_enriquecida: o local, a posição, o km na unidade do local e a unidade, no fim.

-- ── 1. As colunas ────────────────────────────────────────────────────────────────────────────────────────────
alter table public.acompanhamento_foto
  add column trecho_id uuid references public.obra_trecho(id) on delete set null,
  add column posicao_m numeric(14,3);
comment on column public.acompanhamento_foto.trecho_id is
  'Local da foto (escolhido no app ou pela posição da foto no eixo). Null = sem local (fotos de antes da 0098 também).';
comment on column public.acompanhamento_foto.posicao_m is
  'Posição da foto no eixo do local, em metros internos (a régua de posicao_inicio_m). Null em área ou sem estaca.';
create index idx_acomp_foto_trecho on public.acompanhamento_foto (trecho_id) where trecho_id is not null;

-- ── 2. A regra do local ──────────────────────────────────────────────────────────────────────────────────────
create function public.fn_acompanhamento_foto_local() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  tr record;
begin
  if new.trecho_id is null then
    new.posicao_m := null;
    return new;
  end if;
  select t.id, t.obra_id, t.nome, t.tipo, coalesce(t.comprimento_m, t.geometry_comprimento_m) as comprimento_m
    into tr from public.obra_trecho t where t.id = new.trecho_id;
  if tr.id is null or tr.obra_id <> new.obra_id then raise exception 'Local de outra obra'; end if;
  if tr.tipo = 'area' then
    new.posicao_m := null;
  elsif new.posicao_m is not null and (new.posicao_m < -0.005 or new.posicao_m > tr.comprimento_m + 0.005) then
    raise exception 'Posição fora do local "%" (0 a % m)', tr.nome, round(tr.comprimento_m, 2);
  end if;
  return new;
end
$$;
revoke execute on function public.fn_acompanhamento_foto_local() from public, anon, authenticated;
create trigger trg_acompanhamento_foto_local before insert or update of trecho_id, posicao_m, obra_id
  on public.acompanhamento_foto for each row execute function public.fn_acompanhamento_foto_local();

-- ── 3. O registro da foto do app ─────────────────────────────────────────────────────────────────────────────
-- Como na 0082, com o local e a posição.
create or replace function public.campo_registrar_foto(_meta jsonb) returns jsonb
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_uuid uuid := (_meta->>'app_uuid')::uuid; v_obra uuid := (_meta->>'obra_id')::uuid;
  v_id uuid; v_prod uuid; v_item uuid; v_nome text;
  v_dem uuid := nullif(_meta->>'demanda_item_id', '')::uuid; v_papel text := nullif(btrim(_meta->>'papel'), '');
  v_trecho uuid := nullif(_meta->>'trecho_id', '')::uuid; v_pos numeric := nullif(_meta->>'posicao_m', '')::numeric;
  v_tr record;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if v_uuid is null or v_obra is null or nullif(_meta->>'storage_key', '') is null then
    raise exception 'app_uuid, obra_id e storage_key são obrigatórios';
  end if;
  perform public.campo_assert(v_obra);
  if split_part(_meta->>'storage_key', '/', 2) <> v_obra::text then
    raise exception 'Arquivo fora da pasta da obra';
  end if;
  select id into v_id from public.acompanhamento_foto where app_uuid = v_uuid;
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicada', true); end if;
  if v_dem is not null then
    if not exists (select 1 from public.demanda_item where id = v_dem and obra_id = v_obra) then
      raise exception 'Item de demanda de outra obra';
    end if;
    v_papel := coalesce(v_papel, 'correcao');
    if v_papel <> 'correcao' then raise exception 'Pelo app só entra a foto de correção da demanda'; end if;
  elsif v_papel is not null then
    raise exception 'A foto de correção precisa do item da demanda (demanda_item_id)';
  end if;
  v_prod := coalesce(nullif(_meta->>'producao_id', '')::uuid,
                     (select id from public.acompanhamento_producao
                       where app_uuid = nullif(_meta->>'producao_app_uuid', '')::uuid));
  v_item := nullif(_meta->>'item_orcamentario_id', '')::uuid;
  if v_item is not null then
    select descricao into v_nome from public.item_orcamentario where id = v_item and obra_id = v_obra;
    if v_nome is null then raise exception 'Serviço de outra obra'; end if;
  end if;
  -- a foto espera na fila do aparelho: o local apagado (ou que não é da obra) depois que o app baixou o catálogo não
  -- a segura, ela entra sem ele; a posição que não cabe mais no local (traçado trocado) entra vazia
  if v_trecho is null then
    v_pos := null;
  else
    select t.tipo, coalesce(t.comprimento_m, t.geometry_comprimento_m) as comprimento_m into v_tr
      from public.obra_trecho t where t.id = v_trecho and t.obra_id = v_obra;
    if not found then
      v_trecho := null;
      v_pos := null;
    elsif v_tr.tipo = 'area' or v_pos < -0.005 or v_pos > v_tr.comprimento_m + 0.005 then
      v_pos := null;
    end if;
  end if;
  insert into public.acompanhamento_foto
    (app_uuid, obra_id, producao_id, item_orcamentario_id, servico_nome, encarregado_id, lat, lng, captured_at,
     storage_key, mime, size_bytes, width, height, obs, demanda_item_id, papel, trecho_id, posicao_m)
  values
    (v_uuid, v_obra, v_prod, v_item, v_nome, nullif(_meta->>'encarregado_id', '')::uuid,
     nullif(_meta->>'lat', '')::numeric, nullif(_meta->>'lng', '')::numeric,
     coalesce(nullif(_meta->>'captured_at', '')::timestamptz, now()),
     _meta->>'storage_key', nullif(_meta->>'mime', ''), nullif(_meta->>'size_bytes', '')::bigint,
     nullif(_meta->>'width', '')::int, nullif(_meta->>'height', '')::int, nullif(_meta->>'obs', ''),
     v_dem, v_papel, v_trecho, v_pos)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'duplicada', false);
end $$;

-- ── 4. A galeria ─────────────────────────────────────────────────────────────────────────────────────────────
-- Como na 0082, com o local da foto no fim: o id e a posição (o web escreve a estaca pelo local), o nome, o km na
-- unidade do local e a unidade (para quem lê sem o cadastro do local, como o MCP).
create or replace view public.vw_acompanhamento_foto_enriquecida with (security_invoker = 'true') as
 select f.id,
    f.obra_id,
    f.producao_id,
    f.item_orcamentario_id,
    f.lat,
    f.lng,
    f.captured_at,
    ((f.captured_at at time zone 'America/Sao_Paulo'::text))::date as captured_date,
    f.storage_bucket,
    f.storage_key,
    f.obs,
    f.size_bytes,
    f.mime,
    f.width,
    f.height,
    f.enviado_por,
    f.created_at,
    f.servico_nome,
    coalesce(s.nome, f.servico_nome) as servico_display_nome,
    s.codigo as servico_codigo,
    f.encarregado_id,
    coalesce(en.apelido, en.nome) as encarregado_display_nome,
    p.equipe_id,
    coalesce(e.nome, '—'::text) as equipe_display_nome,
    coalesce(e.cor, '#94a3b8'::text) as equipe_display_cor,
        case
            when (f.producao_id is not null) then 'direto'::text
            when (inf.id is not null) then 'inferido'::text
            else 'avulso'::text
        end as correlacao_producao,
    inf.id as producao_inferida_id,
    coalesce(nullif(trim(both from p.frente), ''::text), nullif(trim(both from inf.frente), ''::text), '(sem frente)'::text) as frente,
    f.demanda_item_id,
    f.papel,
    f.trecho_id,
    f.posicao_m,
    t.nome as local_nome,
    public.fn_posicao_para_km(f.posicao_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                              t.unidade_custom_divisor_m, t.geometry_sentido) as local_km,
    case when t.unidade_espaco_padrao = 'custom' then coalesce(nullif(btrim(t.unidade_custom_label), ''), 'ref')
         else t.unidade_espaco_padrao end as local_unidade
   from public.acompanhamento_foto f
     left join public.acompanhamento_producao p on p.id = f.producao_id
     left join public.equipe e on e.id = p.equipe_id
     left join public.encarregado en on en.id = f.encarregado_id
     left join public.item_orcamentario io on io.id = f.item_orcamentario_id
     left join public.servico s on s.id = io.servico_id
     left join public.obra_trecho t on t.id = f.trecho_id
     left join lateral ( select p2.id,
            p2.frente
           from public.acompanhamento_producao p2
          where ((f.producao_id is null) and (f.item_orcamentario_id is not null) and (p2.obra_id = f.obra_id) and (p2.item_orcamentario_id = f.item_orcamentario_id) and ((p2.data >= (((f.captured_at at time zone 'America/Sao_Paulo'::text))::date - 1)) and (p2.data <= (((f.captured_at at time zone 'America/Sao_Paulo'::text))::date + 1))))
          order by (abs(extract(epoch from (((p2.data)::timestamp without time zone)::timestamp with time zone - f.captured_at))))
         limit 1) inf on true
  where f.excluida_em is null and f.papel is distinct from 'evidencia';
