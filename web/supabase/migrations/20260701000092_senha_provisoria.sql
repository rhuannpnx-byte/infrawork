-- 0092: senha provisória e troca da própria senha.
-- Quem cria o usuário, ou redefine a senha de outra pessoa, passa a ela uma senha provisória. No próximo acesso (web
-- ou app de campo) a pessoa define a dela antes de qualquer tela; depois disso, só ela conhece a senha e pode trocá-la
-- quando quiser (Edge Function trocar-senha). Quem entra com o usuário do sistema da empresa (SIGA, origem 'login' em
-- integracao_usuario) não tem senha no InfraWork: troca lá.
--
-- Gravado só pelas Edge Functions create-usuario e update-usuario (marca) e trocar-senha (desmarca), com a chave de
-- serviço: o gatilho fn_profiles_protege recusa a mudança feita com a sessão de quem não é god.
-- Usuários que já existiam ficam sem a marca: trocam a senha quando quiserem.

alter table public.profiles add column trocar_senha boolean not null default false;

comment on column public.profiles.trocar_senha is
  'A senha foi dada por outra pessoa (criação ou redefinição): no próximo acesso o usuário define a dele. '
  'Marcada por create-usuario e update-usuario, desmarcada por trocar-senha.';

-- A marca não muda pela API com a sessão do usuário: cada um edita o próprio perfil (profiles_self_update), e sem isto
-- quem recebeu a senha provisória podia desmarcá-la sem trocar a senha. Só as Edge Functions (chave de serviço) e o god.
create or replace function public.fn_profiles_protege()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if current_user in ('authenticated', 'anon')
     and coalesce(public.auth_role()::text, '') <> 'god'
     and (new.id is distinct from old.id
          or new.role is distinct from old.role
          or new.empresa_id is distinct from old.empresa_id
          or new.engenheiro_id is distinct from old.engenheiro_id
          or new.ativo is distinct from old.ativo
          or new.email is distinct from old.email
          or new.trocar_senha is distinct from old.trocar_senha) then
    raise exception 'Papel, empresa, vínculo, situação, e-mail e senha provisória do usuário só mudam em Gerencial › Usuários';
  end if;
  return new;
end $function$;
