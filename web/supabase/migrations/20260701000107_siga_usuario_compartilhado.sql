-- 0107: um usuário do SIGA para vários usuários do InfraWork
--
-- A empresa não precisa criar no SIGA uma conta para cada login do InfraWork: várias contas daqui (as equipes de um
-- encarregado, por exemplo) podem ser ligadas ao mesmo usuário de lá, e o que todas lançam vai para o SIGA com o nome
-- dele. Continua valendo um vínculo por usuário do InfraWork (a chave da tabela é o user_id).
--
-- A conta criada pela entrada com o usuário do SIGA (origem 'login') continua sendo uma só por usuário de lá: é por
-- ela que a função siga-login abre a sessão.

alter table public.integracao_usuario drop constraint if exists uq_integracao_usuario_externo;

create unique index if not exists uq_integracao_usuario_login
  on public.integracao_usuario (integracao_id, externo_id) where origem = 'login';

create index if not exists ix_integracao_usuario_externo
  on public.integracao_usuario (integracao_id, externo_id);

create or replace function public.siga_usuario_gravar(_user_id uuid, _integracao_id uuid, _externo_id bigint,
  _login text, _nome text, _origem text, _projetos bigint[], _por uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_empresa uuid;
begin
  select empresa_id into v_empresa from integracao where id = _integracao_id;
  if v_empresa is null then raise exception 'Integração não encontrada'; end if;
  if not exists (select 1 from profiles where id = _user_id and empresa_id = v_empresa) then
    raise exception 'O usuário não é da empresa desta integração';
  end if;
  -- várias contas daqui podem usar o mesmo usuário de lá; só a conta de entrada pelo SIGA é única
  if _origem = 'login' and exists (select 1 from integracao_usuario
              where integracao_id = _integracao_id and externo_id = _externo_id and origem = 'login'
                and user_id <> _user_id) then
    raise exception 'Este usuário do SIGA já tem a sua conta de entrada no sistema' using errcode = '23505';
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
$function$;
