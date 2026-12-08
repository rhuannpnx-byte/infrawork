-- 0099: mensagens do banco sem o nome do sistema. Com o layout da empresa (0097) o nome que o usuário vê é o que
-- o administrador escolheu; as duas mensagens de erro que ainda citavam o nome padrão passam a dizer "sistema".
-- Só o texto muda: o corpo é o de produção (conferido pelo md5 do prosrc antes de gerar).

CREATE OR REPLACE FUNCTION public.fn_acomp_prod_siga()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        raise exception 'A produção desta obra vem do SIGA. O lançamento por este sistema ainda não está ligado para ela';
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
end $function$

;

CREATE OR REPLACE FUNCTION public.siga_usuario_gravar(_user_id uuid, _integracao_id uuid, _externo_id bigint, _login text, _nome text, _origem text, _projetos bigint[], _por uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_empresa uuid;
begin
  select empresa_id into v_empresa from integracao where id = _integracao_id;
  if v_empresa is null then raise exception 'Integração não encontrada'; end if;
  if not exists (select 1 from profiles where id = _user_id and empresa_id = v_empresa) then
    raise exception 'O usuário não é da empresa desta integração';
  end if;
  if exists (select 1 from integracao_usuario
              where integracao_id = _integracao_id and externo_id = _externo_id and user_id <> _user_id) then
    raise exception 'Este usuário do SIGA já está ligado a outro usuário do sistema' using errcode = '23505';
  end if;
  if coalesce(btrim(_nome), '') = '' or coalesce(btrim(_login), '') = '' then
    raise exception 'O usuário do SIGA veio sem nome ou sem login';
  end if;

  insert into integracao_usuario
    (user_id, integracao_id, externo_id, externo_login, externo_nome, origem, ativo, projetos, conferido_em, criado_por)
  values (_user_id, _integracao_id, _externo_id, btrim(_login), btrim(_nome), _origem, true, _projetos, now(), _por)
  on conflict (user_id) do update
    set integracao_id = excluded.integracao_id, externo_id = excluded.externo_id,
        externo_login = excluded.externo_login, externo_nome = excluded.externo_nome,
        ativo = true, projetos = excluded.projetos, conferido_em = now(), updated_at = now();
  perform siga_usuario_permissoes(_user_id);
end
$function$

;

