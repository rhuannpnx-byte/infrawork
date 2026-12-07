-- 0089 — Permissões por perfil, configuráveis por empresa (Gerencial › Configurações › Permissões).
--
-- Cada empresa define, para o engenheiro e para o apoio, o nível em cada módulo:
--   orcamento e planejamento: nenhum | ver | editar
--   acompanhamento:           nenhum | ver | lancar | editar   (lancar = lança e altera só o que lançou)
--   gerencial (engenheiro):   nenhum | equipe                  (equipe = cuida do apoio e dos apontadores dele)
-- O administrador fica no máximo, o cliente só acompanha e o apontador só lança pelo app: não se configuram.
-- Sem linha na tabela vale o padrão, que é o comportamento de antes desta migração.
--
-- O nível decide quem grava. A leitura continua pela participação na obra (os módulos leem uns dos outros), então
-- "sem acesso" esconde o módulo e recusa gravação, mas não é sigilo de dados.
--
-- Cada tela obedece ao módulo do menu onde está: o que fica no Acompanhamento (programação, demandas, diário,
-- medição e cadastros da conserva, estoque, transporte, alertas, vínculos do SIGA) deixa de usar a permissão do
-- cronograma ou do orçamento e passa à chave 'gerir' (Acompanhamento em editor). Equipes e encarregados, que estão
-- nos dois menus, usam 'cadastro' (editor do Planejamento ou do Acompanhamento).

-- ── 1. Tabela ────────────────────────────────────────────────────────────────────────────────────────────────
create function public.permissao_nivel_valido(_perfil text, _modulo text, _nivel text)
returns boolean
language sql immutable
set search_path to 'public'
as $$
  select case
           when _modulo in ('orcamento', 'planejamento') then _nivel in ('nenhum', 'ver', 'editar')
           when _modulo = 'acompanhamento' then _nivel in ('nenhum', 'ver', 'lancar', 'editar')
           when _modulo = 'gerencial' and _perfil = 'engenheiro' then _nivel in ('nenhum', 'equipe')
           when _modulo = 'gerencial' and _perfil = 'apoio' then _nivel = 'nenhum'
           else false
         end
$$;

create table public.empresa_permissao (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  perfil public.role_enum not null,
  modulo text not null,
  nivel text not null,
  atualizado_por uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (empresa_id, perfil, modulo),
  constraint chk_empresa_permissao_perfil check (perfil in ('engenheiro', 'apoio')),
  constraint chk_empresa_permissao_nivel check (public.permissao_nivel_valido(perfil::text, modulo, nivel))
);
comment on table public.empresa_permissao is
  'Nível do engenheiro e do apoio em cada módulo, por empresa. Sem linha vale o padrão (permissao_padrao). Grava só por permissoes_salvar.';

alter table public.empresa_permissao enable row level security;
create policy empresa_permissao_select on public.empresa_permissao for select to authenticated
  using ((select public.auth_role()) = 'god' or empresa_id = (select public.auth_empresa_id()));

-- ── 2. Nível do usuário ──────────────────────────────────────────────────────────────────────────────────────
-- O padrão de cada perfil (é o que valia antes da matriz).
create function public.permissao_padrao(_perfil public.role_enum, _modulo text)
returns text
language sql immutable
set search_path to 'public'
as $$
  select case _perfil::text
           when 'god'        then case _modulo when 'gerencial' then 'total' else 'editar' end
           when 'adm'        then case _modulo when 'gerencial' then 'total' else 'editar' end
           when 'engenheiro' then case _modulo when 'gerencial' then 'equipe' else 'editar' end
           when 'apoio'      then case _modulo when 'acompanhamento' then 'lancar' when 'gerencial' then 'nenhum'
                                               else 'ver' end
           when 'cliente'    then case _modulo when 'acompanhamento' then 'ver' else 'nenhum' end
           when 'apontador'  then case _modulo when 'acompanhamento' then 'lancar' else 'nenhum' end
           else 'nenhum'
         end
$$;

-- O nível de um perfil numa empresa: a linha da tabela ou o padrão.
create function public.perfil_nivel(_empresa_id uuid, _perfil public.role_enum, _modulo text)
returns text
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce(
    (select ep.nivel from public.empresa_permissao ep
      where ep.empresa_id = _empresa_id and ep.perfil = _perfil and ep.modulo = _modulo),
    public.permissao_padrao(_perfil, _modulo))
$$;
revoke execute on function public.perfil_nivel(uuid, public.role_enum, text) from authenticated;

-- O nível de quem está logado (as regras de acesso chamam: só revela o do próprio usuário).
create function public.nivel_modulo(_modulo text)
returns text
language sql stable security definer
set search_path to 'public'
as $$
  select case when public.auth_role() is null then 'nenhum'
              else public.perfil_nivel(public.auth_empresa_id(), public.auth_role(), _modulo) end
$$;

-- ── 3. As permissões da obra passam a olhar o nível ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pode_editar_orcamento(_obra_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  select coalesce((
    case public.auth_role()
      when 'god'        then true
      when 'adm'        then public.obra_empresa(_obra_id) = public.auth_empresa_id()
      when 'engenheiro' then public.has_obra_permissao(_obra_id, auth.uid())
                             and public.nivel_modulo('orcamento') = 'editar'
      when 'apoio'      then public.has_obra_permissao(_obra_id, public.auth_engenheiro_id())
                             and public.nivel_modulo('orcamento') = 'editar'
      else false
    end
  ), false)
$$;

CREATE OR REPLACE FUNCTION public.pode_planejar_obra(_obra_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  select coalesce((
    case public.auth_role()
      when 'god'        then true
      when 'adm'        then public.obra_empresa(_obra_id) = public.auth_empresa_id()
      when 'engenheiro' then public.has_obra_permissao(_obra_id, auth.uid())
                             and public.nivel_modulo('planejamento') = 'editar'
      when 'apoio'      then public.has_obra_permissao(_obra_id, public.auth_engenheiro_id())
                             and public.nivel_modulo('planejamento') = 'editar'
      else false
    end
  ), false)
$$;

-- Quem participa da operação da obra (é a regra de pode_lancar_producao antes da matriz): lê o que o
-- Acompanhamento mostra (demandas, programação, diário) mesmo como visualizador.
create function public.pode_operar_obra(_obra_id uuid)
returns boolean
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce((
    case public.auth_role()
      when 'god'        then true
      when 'adm'        then public.obra_empresa(_obra_id) = public.auth_empresa_id()
      when 'engenheiro' then public.has_obra_permissao(_obra_id, auth.uid())
      when 'apoio'      then public.has_obra_permissao(_obra_id, public.auth_engenheiro_id())
      when 'apontador'  then public.has_obra_permissao(_obra_id, auth.uid())
      else false
    end
  ), false)
$$;

CREATE OR REPLACE FUNCTION public.pode_lancar_producao(_obra_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  select coalesce((
    case public.auth_role()
      when 'god'        then true
      when 'adm'        then public.obra_empresa(_obra_id) = public.auth_empresa_id()
      when 'engenheiro' then public.has_obra_permissao(_obra_id, auth.uid())
                             and public.nivel_modulo('acompanhamento') in ('lancar', 'editar')
      when 'apoio'      then public.has_obra_permissao(_obra_id, public.auth_engenheiro_id())
                             and public.nivel_modulo('acompanhamento') in ('lancar', 'editar')
      when 'apontador'  then public.has_obra_permissao(_obra_id, auth.uid())
      else false
    end
  ), false)
$$;

-- Quem cuida do Acompanhamento da obra: programa, cadastra demandas, aprova o diário, mede a conserva.
create function public.pode_gerir_acompanhamento(_obra_id uuid)
returns boolean
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce((
    case public.auth_role()
      when 'god'        then true
      when 'adm'        then public.obra_empresa(_obra_id) = public.auth_empresa_id()
      when 'engenheiro' then public.has_obra_permissao(_obra_id, auth.uid())
                             and public.nivel_modulo('acompanhamento') = 'editar'
      when 'apoio'      then public.has_obra_permissao(_obra_id, public.auth_engenheiro_id())
                             and public.nivel_modulo('acompanhamento') = 'editar'
      else false
    end
  ), false)
$$;

-- 'gerir' = editor do Acompanhamento; 'cadastro' = editor do Planejamento ou do Acompanhamento (equipes e
-- encarregados, que estão nos dois menus); 'operacao' = leitura do Acompanhamento pela participação na obra.
create or replace function public.chamada_autorizada(_obra_id uuid, _permissao text)
returns boolean
language sql stable
set search_path to 'public'
as $$
  select pg_trigger_depth() > 0
      or coalesce(auth.role(), '') not in ('anon', 'authenticated')
      or coalesce(case _permissao
           when 'ver'       then public.pode_ver_obra(_obra_id) and public.auth_role() <> 'cliente'
           when 'orcamento' then public.pode_editar_orcamento(_obra_id)
           when 'planejar'  then public.pode_planejar_obra(_obra_id)
           when 'lancar'    then public.pode_lancar_producao(_obra_id)
           when 'gerir'     then public.pode_gerir_acompanhamento(_obra_id)
           when 'cadastro'  then public.pode_planejar_obra(_obra_id) or public.pode_gerir_acompanhamento(_obra_id)
           when 'operacao'  then public.pode_operar_obra(_obra_id)
         end, false)
$$;

create or replace function public.obras_permitidas(_permissao text)
returns setof uuid
language sql stable security definer
set search_path to 'public'
as $$
  select o.id from public.obras o
   where case _permissao
           when 'ver'            then public.pode_ver_obra(o.id)
           when 'equipe'         then public.pode_ver_obra(o.id) and public.auth_role() <> 'cliente'
           when 'acompanhamento' then public.pode_ver_acompanhamento(o.id)
           when 'planejar'       then public.pode_planejar_obra(o.id)
           when 'orcamento'      then public.pode_editar_orcamento(o.id)
           when 'lancar'         then public.pode_lancar_producao(o.id)
           when 'gerir'          then public.pode_gerir_acompanhamento(o.id)
           when 'cadastro'       then public.pode_planejar_obra(o.id) or public.pode_gerir_acompanhamento(o.id)
           when 'operacao'       then public.pode_operar_obra(o.id)
           else false
         end
$$;

-- ── 4. A tela de permissões ──────────────────────────────────────────────────────────────────────────────────
-- Os níveis de quem está logado, por módulo.
create function public.minhas_permissoes()
returns jsonb
language sql stable security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'orcamento', public.nivel_modulo('orcamento'),
    'planejamento', public.nivel_modulo('planejamento'),
    'acompanhamento', public.nivel_modulo('acompanhamento'),
    'gerencial', public.nivel_modulo('gerencial'))
$$;

-- A matriz da empresa: administrador (fixo), engenheiro e apoio × módulos, com o nível, o padrão, se foi mudado e
-- quem mudou. Só o administrador da empresa e o administrador geral.
create function public.permissoes_empresa(_empresa_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
begin
  if not (public.auth_role() = 'god'
          or (public.auth_role() = 'adm' and public.auth_empresa_id() = _empresa_id)) then
    raise exception 'Só o administrador da empresa vê e altera as permissões dela' using errcode = '42501';
  end if;
  if not exists (select 1 from public.empresas where id = _empresa_id) then
    raise exception 'Empresa não encontrada';
  end if;
  return jsonb_build_object(
    'empresa_id', _empresa_id,
    'niveis', jsonb_build_object(
      'orcamento', jsonb_build_array('nenhum', 'ver', 'editar'),
      'planejamento', jsonb_build_array('nenhum', 'ver', 'editar'),
      'acompanhamento', jsonb_build_array('nenhum', 'ver', 'lancar', 'editar'),
      'gerencial', jsonb_build_array('nenhum', 'equipe')),
    'celulas', (
      select jsonb_agg(jsonb_build_object(
               'perfil', p.perfil,
               'modulo', m.modulo,
               'nivel', public.perfil_nivel(_empresa_id, p.perfil::public.role_enum, m.modulo),
               'padrao', public.permissao_padrao(p.perfil::public.role_enum, m.modulo),
               'editavel', p.perfil <> 'adm' and not (p.perfil = 'apoio' and m.modulo = 'gerencial'),
               'alterado_por', pr.nome,
               'alterado_em', ep.updated_at)
             order by p.ordem, m.ordem)
        from (values ('adm', 1), ('engenheiro', 2), ('apoio', 3)) p(perfil, ordem)
        cross join (values ('orcamento', 1), ('planejamento', 2), ('acompanhamento', 3), ('gerencial', 4)) m(modulo, ordem)
        left join public.empresa_permissao ep
          on ep.empresa_id = _empresa_id and ep.perfil::text = p.perfil and ep.modulo = m.modulo
        left join public.profiles pr on pr.id = ep.atualizado_por));
end
$$;

-- Grava a matriz: _celulas = [{ perfil, modulo, nivel }] (só engenheiro e apoio). O nível igual ao padrão apaga a
-- linha (volta a seguir o padrão); para restaurar tudo, mande o padrão de cada célula. Devolve a matriz.
create function public.permissoes_salvar(_empresa_id uuid, _celulas jsonb)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  c jsonb;
  v_perfil text;
  v_modulo text;
  v_nivel text;
begin
  if not (public.auth_role() = 'god'
          or (public.auth_role() = 'adm' and public.auth_empresa_id() = _empresa_id)) then
    raise exception 'Só o administrador da empresa vê e altera as permissões dela' using errcode = '42501';
  end if;
  if not exists (select 1 from public.empresas where id = _empresa_id) then
    raise exception 'Empresa não encontrada';
  end if;
  if jsonb_typeof(_celulas) is distinct from 'array' then
    raise exception '_celulas deve ser a lista [{ perfil, modulo, nivel }]';
  end if;
  for c in select * from jsonb_array_elements(_celulas) loop
    v_perfil := c->>'perfil';
    v_modulo := c->>'modulo';
    v_nivel := c->>'nivel';
    if v_perfil is null or v_perfil not in ('engenheiro', 'apoio') then
      raise exception 'Só o engenheiro e o apoio se configuram (recebido: %)', coalesce(v_perfil, 'vazio');
    end if;
    if v_modulo is null or v_modulo not in ('orcamento', 'planejamento', 'acompanhamento', 'gerencial') then
      raise exception 'Módulo inválido: % (use orcamento, planejamento, acompanhamento ou gerencial)',
        coalesce(v_modulo, 'vazio');
    end if;
    if not coalesce(public.permissao_nivel_valido(v_perfil, v_modulo, v_nivel), false) then
      raise exception 'Nível "%" não vale para % em %', coalesce(v_nivel, 'vazio'), v_perfil, v_modulo;
    end if;
    if v_nivel = public.permissao_padrao(v_perfil::public.role_enum, v_modulo) then
      delete from public.empresa_permissao
       where empresa_id = _empresa_id and perfil = v_perfil::public.role_enum and modulo = v_modulo;
    else
      insert into public.empresa_permissao (empresa_id, perfil, modulo, nivel, atualizado_por, updated_at)
      values (_empresa_id, v_perfil::public.role_enum, v_modulo, v_nivel, auth.uid(), now())
      on conflict (empresa_id, perfil, modulo) do update
         set nivel = excluded.nivel, atualizado_por = excluded.atualizado_por, updated_at = excluded.updated_at
       where public.empresa_permissao.nivel is distinct from excluded.nivel;
    end if;
  end loop;
  return public.permissoes_empresa(_empresa_id);
end
$$;

-- ── 5. Funções do Acompanhamento passam à chave dele ─────────────────────────────────────────────────────────
-- Troca só a chave da checagem, no corpo vigente de cada função (lista fechada; falha se o trecho não estiver lá
-- exatamente o número de vezes esperado). Quem redefinir uma destas funções depois mantém a chave nova:
-- mcp/permissoes-banco.test.ts confere.
do $$
declare
  t record;
  v_def text;
  v_n integer;
begin
  for t in
    select * from (values
      -- demandas, programação, diário e memória do trecho: eram de quem planeja a obra
      ('demanda_tipos_salvar',          $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('demanda_salvar',                $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('demandas_importar',             $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('demandas_importacao_desfazer',  $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('demanda_item_atender',          $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('demanda_foto_registrar',        $p$then 'planejar' else 'lancar'$p$,              $s$then 'gerir' else 'lancar'$s$,        1),
      ('programacao_salvar',            $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('programacao_enviar',            $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('programacao_reabrir',           $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('programacao_copiar',            $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('programacao_sugerir',           $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('diario_salvar',                 $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('diario_aprovar',                $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('diario_reabrir',                $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('trecho_memoria_salvar',         $p$chamada_autorizada\(([^,()]+), 'planejar'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      -- preços e medição da conserva: eram de quem edita o orçamento
      ('contrato_precos_salvar',        $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('medicao_salvar',                $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('medicao_fechar',                $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('medicao_reabrir',               $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('contrato_medicao_itens_salvar', $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('contrato_presenca_salvar',      $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('contrato_presenca_preencher',   $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('contrato_material_salvar',      $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('contrato_rateio_salvar',        $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      ('contrato_bm_importar',          $p$chamada_autorizada\(([^,()]+), 'orcamento'\)$p$, $s$chamada_autorizada(\1, 'gerir')$s$, 1),
      -- cadastros da conserva, foto de evidência e vínculos do SIGA
      ('conserva_frente_servicos_salvar', $p$pode_planejar_obra\($p$,    $s$pode_gerir_acompanhamento($s$, 1),
      ('conserva_servico_salvar',       $p$public\.pode_editar_orcamento\(([^()]+)\)$p$, $s$public.chamada_autorizada(\1, 'gerir')$s$, 1),
      ('fn_acomp_foto_demanda',         $p$pode_planejar_obra\($p$,      $s$pode_gerir_acompanhamento($s$, 1),
      ('siga_vincular_obra',            $p$pode_planejar_obra\($p$,      $s$pode_gerir_acompanhamento($s$, 1),
      ('siga_desvincular_obra',         $p$pode_planejar_obra\($p$,      $s$pode_gerir_acompanhamento($s$, 1),
      ('siga_saida_descartar',          $p$pode_planejar_obra\($p$,      $s$pode_gerir_acompanhamento($s$, 1),
      ('siga_de_para_salvar',           $p$pode_planejar_obra\($p$,      $s$pode_gerir_acompanhamento($s$, 1),
      -- equipes e encarregados: editor do Planejamento ou do Acompanhamento
      ('obra_definir_aponta_encarregado', $p$public\.pode_planejar_obra\(([^()]+)\)$p$, $s$public.chamada_autorizada(\1, 'cadastro')$s$, 1),
      -- leitura do mapa da conserva: quem participa da obra, mesmo como visualizador
      ('conserva_mapa',                 $p$chamada_autorizada\(([^,()]+), 'lancar'\)$p$,  $s$chamada_autorizada(\1, 'operacao')$s$, 1),
      -- "só o que lançou": vale para quem não é editor do Acompanhamento (o apontador, sempre)
      ('demanda_item_atender',          $p$coalesce\(public\.auth_role\(\)::text, ''\) in \('apoio', 'apontador'\)$p$,
                                        $s$(public.nivel_modulo('acompanhamento') <> 'editar')$s$, 1),
      ('campo_sync_demanda',            $p$coalesce\(public\.auth_role\(\)::text, ''\) in \('apoio', 'apontador'\)$p$,
                                        $s$(public.nivel_modulo('acompanhamento') <> 'editar')$s$, 1),
      ('campo_sync_ficha',              $p$public\.auth_role\(\) in \('apoio', 'apontador'\)$p$,
                                        $s$(public.nivel_modulo('acompanhamento') <> 'editar')$s$, 1),
      ('campo_sync_producao',           $p$public\.auth_role\(\) in \('apoio', 'apontador'\)$p$,
                                        $s$(public.nivel_modulo('acompanhamento') <> 'editar')$s$, 1),
      -- copiar e travar planos: basta planejar a obra (o perfil fixo impedia o apoio que a empresa promover)
      ('planejamento_copiar',           $p$if public\.auth_role\(\) not in \('god', 'adm', 'engenheiro'\) then raise exception '[^']*'; end if;$p$, '', 1),
      ('planejamento_promover',         $p$if public\.auth_role\(\) not in \('god', 'adm', 'engenheiro'\) then raise exception '[^']*'; end if;$p$, '', 1)
    ) as x(fn, padrao, troca, esperado)
  loop
    v_def := pg_get_functiondef(('public.' || t.fn)::regproc);
    select count(*) into v_n from regexp_matches(v_def, t.padrao, 'g');
    if v_n <> t.esperado then
      raise exception '0089: % tem % ocorrência(s) de "%", esperado %', t.fn, v_n, t.padrao, t.esperado;
    end if;
    execute regexp_replace(v_def, t.padrao, t.troca, 'g');
  end loop;
end
$$;

-- O serviço da conserva grava no orçamento (agrupador e serviço de custo) e na parametrização do lançamento:
-- passa a rodar com o dono e confere a chave do Acompanhamento (tudo o que grava é da obra pedida).
alter function public.conserva_servico_salvar(uuid, jsonb) security definer;

-- ── 6. Regras de acesso que já usam os conjuntos: troca a chave ──────────────────────────────────────────────
do $$
declare
  a record;
  r record;
  v_de text;
  v_para text;
  v_using text;
  v_check text;
  v_n integer;
begin
  for a in
    select * from (values
      -- gravação do Acompanhamento
      ('obra_demanda_tipo', 'g', 'planejar', 'gerir', 3),
      ('demanda', 'g', 'planejar', 'gerir', 3),
      ('demanda_item', 'g', 'planejar', 'gerir', 3),
      ('programacao_semana', 'g', 'planejar', 'gerir', 3),
      ('programacao_item', 'g', 'planejar', 'gerir', 3),
      ('obra_diario', 'g', 'planejar', 'gerir', 3),
      ('obra_diario_foto', 'g', 'planejar', 'gerir', 3),
      ('obra_contrato', 'g', 'planejar', 'gerir', 3),
      ('obra_frente', 'g', 'planejar', 'gerir', 3),
      ('obra_frente_servico', 'g', 'planejar', 'gerir', 3),
      ('obra_equipamento', 'g', 'planejar', 'gerir', 3),
      ('obra_trecho_memoria', 'g', 'planejar', 'gerir', 3),
      ('estoque_ativo', 'g', 'planejar', 'gerir', 3),
      ('obra_contrato_item', 'g', 'orcamento', 'gerir', 3),
      ('obra_medicao', 'g', 'orcamento', 'gerir', 3),
      ('contrato_medicao_grupo', 'g', 'orcamento', 'gerir', 3),
      ('contrato_medicao_item', 'g', 'orcamento', 'gerir', 3),
      ('contrato_presenca', 'g', 'orcamento', 'gerir', 3),
      ('contrato_material', 'g', 'orcamento', 'gerir', 3),
      ('obra_contrato_rateio', 'g', 'orcamento', 'gerir', 3),
      -- leitura do Acompanhamento: quem participa da obra, mesmo sem lançar
      ('obra_demanda_tipo', 'l', 'lancar', 'operacao', 1),
      ('demanda', 'l', 'lancar', 'operacao', 1),
      ('demanda_item', 'l', 'lancar', 'operacao', 1),
      ('programacao_semana', 'l', 'lancar', 'operacao', 1),
      ('programacao_item', 'l', 'lancar', 'operacao', 1),
      ('obra_diario', 'l', 'lancar', 'operacao', 1),
      ('obra_diario_foto', 'l', 'lancar', 'operacao', 1),
      ('diario_obra_vinculo', 'l', 'lancar', 'operacao', 1),
      ('obra_trecho_memoria', 'l', 'lancar', 'operacao', 1)
    ) as x(tabela, tipo, de, para, esperado)
  loop
    v_de := format('obras_permitidas(%L::text)', a.de);
    v_para := format('obras_permitidas(%L::text)', a.para);
    v_n := 0;
    for r in
      select p.schemaname, p.tablename, p.policyname, p.cmd, p.qual, p.with_check
        from pg_policies p
       where p.schemaname = 'public' and p.tablename = a.tabela
         and ((a.tipo = 'g' and p.cmd in ('INSERT', 'UPDATE', 'DELETE'))
              or (a.tipo = 'l' and p.cmd = 'SELECT'))
         and (strpos(coalesce(p.qual, ''), v_de) > 0 or strpos(coalesce(p.with_check, ''), v_de) > 0)
    loop
      v_using := replace(r.qual, v_de, v_para);
      v_check := replace(r.with_check, v_de, v_para);
      execute format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename)
        || case when v_using is null then '' else format(' using (%s)', v_using) end
        || case when v_check is null then '' else format(' with check (%s)', v_check) end;
      v_n := v_n + 1;
    end loop;
    if v_n <> a.esperado then
      raise exception '0089: % (%→%): % regra(s), esperado %', a.tabela, a.de, a.para, v_n, a.esperado;
    end if;
  end loop;
end
$$;

-- "Só o que lançou" nas regras de acesso: quem não é editor do Acompanhamento altera e exclui só o próprio.
do $$
declare
  r record;
  v_n integer := 0;
  c_de1 constant text := $t$(auth_role() <> ALL (ARRAY['apoio'::role_enum, 'apontador'::role_enum]))$t$;
  c_para1 constant text := $t$(nivel_modulo('acompanhamento'::text) = 'editar'::text)$t$;
  c_de2 constant text := $t$(( SELECT auth_role() AS auth_role) <> ALL (ARRAY['apoio'::role_enum, 'apontador'::role_enum]))$t$;
  c_para2 constant text := $t$(( SELECT nivel_modulo('acompanhamento'::text) AS nivel_modulo) = 'editar'::text)$t$;
begin
  for r in
    select p.schemaname, p.tablename, p.policyname, p.qual, p.with_check
      from pg_policies p
     where p.schemaname = 'public'
       and (coalesce(p.qual, '') || coalesce(p.with_check, '')) ~ $t$'apoio'::role_enum, 'apontador'::role_enum$t$
  loop
    execute format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename)
      || case when r.qual is null then ''
              else format(' using (%s)', replace(replace(r.qual, c_de1, c_para1), c_de2, c_para2)) end
      || case when r.with_check is null then ''
              else format(' with check (%s)', replace(replace(r.with_check, c_de1, c_para1), c_de2, c_para2)) end;
    v_n := v_n + 1;
  end loop;
  if v_n <> 12 then
    raise exception '0089: % regras com "só o que lançou", esperado 12', v_n;
  end if;
  if exists (select 1 from pg_policies p
              where p.schemaname = 'public'
                and (coalesce(p.qual, '') || coalesce(p.with_check, '')) ~ $t$'apoio'::role_enum, 'apontador'::role_enum$t$) then
    raise exception '0089: sobrou regra com o perfil apoio/apontador escrito';
  end if;
end
$$;

-- ── 7. Regras escritas com o perfil: passam ao nível ─────────────────────────────────────────────────────────
-- transporte (Acompanhamento › Transporte): era god/adm/engenheiro que lançasse na obra
alter policy transp_local_select on public.transporte_local
  using (obra_id in (select public.obras_permitidas('acompanhamento'))
         or obra_id in (select public.obras_permitidas('operacao')));
alter policy transp_rota_select on public.transporte_rota
  using (obra_id in (select public.obras_permitidas('acompanhamento'))
         or obra_id in (select public.obras_permitidas('operacao')));
drop policy transp_local_write on public.transporte_local;
drop policy transp_rota_write on public.transporte_rota;
create policy transp_local_insert on public.transporte_local for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('gerir')));
create policy transp_local_update on public.transporte_local for update to authenticated
  using (obra_id in (select public.obras_permitidas('gerir')))
  with check (obra_id in (select public.obras_permitidas('gerir')));
create policy transp_local_delete on public.transporte_local for delete to authenticated
  using (obra_id in (select public.obras_permitidas('gerir')));
create policy transp_rota_insert on public.transporte_rota for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('gerir')));
create policy transp_rota_update on public.transporte_rota for update to authenticated
  using (obra_id in (select public.obras_permitidas('gerir')))
  with check (obra_id in (select public.obras_permitidas('gerir')));
create policy transp_rota_delete on public.transporte_rota for delete to authenticated
  using (obra_id in (select public.obras_permitidas('gerir')));

-- alertas do Acompanhamento: a equipe lê, o editor do Acompanhamento silencia (o gatilho limita as colunas)
drop policy acomp_alerta_god_select on public.acompanhamento_alerta;
drop policy acomp_alerta_adm_select on public.acompanhamento_alerta;
drop policy acomp_alerta_eng_select on public.acompanhamento_alerta;
drop policy acomp_alerta_apoio_select on public.acompanhamento_alerta;
drop policy acomp_alerta_god_update on public.acompanhamento_alerta;
drop policy acomp_alerta_adm_update on public.acompanhamento_alerta;
drop policy acomp_alerta_eng_update on public.acompanhamento_alerta;
create policy acomp_alerta_select on public.acompanhamento_alerta for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy acomp_alerta_update on public.acompanhamento_alerta for update to authenticated
  using (obra_id in (select public.obras_permitidas('gerir')))
  with check (obra_id in (select public.obras_permitidas('gerir')));

-- encarregado: lançar cria e corrige; excluir é de quem cadastra equipes
alter policy encarregado_delete on public.encarregado
  using (obra_id in (select public.obras_permitidas('cadastro')));

-- parametrização do lançamento (Planejamento › Parametrização e o serviço da conserva)
alter policy sp_select on public.servico_parametro
  using (obra_id in (select public.obras_permitidas('ver'))
         or obra_id in (select public.obras_permitidas('operacao')));
drop policy sp_write on public.servico_parametro;
create policy sp_insert on public.servico_parametro for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('cadastro')));
create policy sp_update on public.servico_parametro for update to authenticated
  using (obra_id in (select public.obras_permitidas('cadastro')))
  with check (obra_id in (select public.obras_permitidas('cadastro')));
create policy sp_delete on public.servico_parametro for delete to authenticated
  using (obra_id in (select public.obras_permitidas('cadastro')));

-- vínculo da frota com a obra: leitura de quem participa
alter policy obra_fleet_select on public.obra_fleet_obra
  using (obra_id in (select public.obras_permitidas('ver'))
         or obra_id in (select public.obras_permitidas('operacao')));

-- fotos de demanda no armazenamento: quem participa da obra
alter policy acomp_fotos_storage_select_demanda on storage.objects
  using (bucket_id = 'acompanhamento-fotos'
         and split_part(name, '/', 3) = 'demanda'
         and public.pode_operar_obra((split_part(name, '/', 2))::uuid));

-- frota da empresa (Gerencial › Frota): o engenheiro só com o Gerencial liberado
drop policy frota_write on public.frota_veiculo;
create policy frota_insert on public.frota_veiculo for insert to authenticated
  with check ((select public.auth_role()) = 'god'
              or (empresa_id = (select public.auth_empresa_id())
                  and (select public.nivel_modulo('gerencial')) <> 'nenhum'));
create policy frota_update on public.frota_veiculo for update to authenticated
  using ((select public.auth_role()) = 'god'
         or (empresa_id = (select public.auth_empresa_id())
             and (select public.nivel_modulo('gerencial')) <> 'nenhum'))
  with check ((select public.auth_role()) = 'god'
              or (empresa_id = (select public.auth_empresa_id())
                  and (select public.nivel_modulo('gerencial')) <> 'nenhum'));
create policy frota_delete on public.frota_veiculo for delete to authenticated
  using ((select public.auth_role()) = 'god'
         or (empresa_id = (select public.auth_empresa_id())
             and (select public.nivel_modulo('gerencial')) <> 'nenhum'));

-- o engenheiro cadastra o apoio dele só com o Gerencial liberado
alter policy profiles_engenheiro_insert_apoio on public.profiles
  with check (public.auth_role() = 'engenheiro'
              and role = 'apoio'
              and engenheiro_id = auth.uid()
              and empresa_id = public.auth_empresa_id()
              and public.nivel_modulo('gerencial') <> 'nenhum');

-- ── 8. Tabelas antigas do Orçamento e do Planejamento ────────────────────────────────────────────────────────
-- Saem das quatro regras por perfil (god/adm/eng/apoio) para a leitura da equipe e a gravação pela chave do
-- módulo, em regras separadas por comando.
do $$
declare
  a record;
  v_ler text;
  v_gravar text;
begin
  for a in
    select * from (values
      ('cpu', 'cpu', 'obra_id', 'orcamento'),
      ('cpu_item', 'cpu_item', 'public.cpu_obra(cpu_id)', 'orcamento'),
      ('recurso', 'recurso', 'obra_id', 'orcamento'),
      ('recurso_preco', 'recurso_preco', 'public.recurso_obra(recurso_id)', 'orcamento'),
      ('servico', 'servico', 'obra_id', 'orcamento'),
      ('servico_cpu_link', 'servico_cpu_link', 'public.servico_obra(servico_id)', 'orcamento'),
      ('encargos_sociais_regime', 'encargos', 'obra_id', 'orcamento'),
      ('indireto_item', 'indireto', 'obra_id', 'orcamento'),
      ('memoria_calculo_item', 'memoria', 'obra_id', 'orcamento'),
      ('anexo', 'anexo', 'obra_id', 'orcamento'),
      ('item_orc_alocacao', 'item_orc_aloc', 'obra_id', 'orcamento'),
      ('obra_produtividade_mes', 'obra_prod', 'obra_id', 'planejar'),
      ('planejamento_dependencia', 'plan_dep', 'plano', 'planejar'),
      ('planejamento_tarefa_equipe', 'plan_tar_eq', 'tarefa', 'planejar'),
      ('planejamento_tarefa_indireto', 'pti', 'tarefa', 'planejar'),
      ('equipe', 'equipe', 'obra_id', 'cadastro')
    ) as x(tabela, prefixo, obra, chave)
  loop
    if a.obra = 'plano' then
      v_ler := 'planejamento_id in (select public.planos_permitidos(''equipe''))';
      v_gravar := format('planejamento_id in (select public.planos_permitidos(%L))', a.chave);
    elsif a.obra = 'tarefa' then
      v_ler := 'tarefa_id in (select public.tarefas_permitidas(''equipe''))';
      v_gravar := format('tarefa_id in (select public.tarefas_permitidas(%L))', a.chave);
    else
      v_ler := format('%s in (select public.obras_permitidas(''equipe''))', a.obra);
      v_gravar := format('%s in (select public.obras_permitidas(%L))', a.obra, a.chave);
    end if;
    execute format('drop policy %I on public.%I', a.prefixo || '_god_all', a.tabela);
    execute format('drop policy %I on public.%I', a.prefixo || '_adm_all', a.tabela);
    execute format('drop policy %I on public.%I', a.prefixo || '_eng_all', a.tabela);
    execute format('drop policy %I on public.%I', a.prefixo || '_apoio_select', a.tabela);
    execute format('create policy %I on public.%I for select to authenticated using (%s)',
                   a.prefixo || '_select', a.tabela, v_ler);
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)',
                   a.prefixo || '_insert', a.tabela, v_gravar);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)',
                   a.prefixo || '_update', a.tabela, v_gravar, v_gravar);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)',
                   a.prefixo || '_delete', a.tabela, v_gravar);
  end loop;
end
$$;

-- arquivos do orçamento (pasta = obra): a equipe lê, quem edita o orçamento grava
drop policy orcamento_storage_god_select on storage.objects;
drop policy orcamento_storage_god_write on storage.objects;
drop policy orcamento_storage_adm_select on storage.objects;
drop policy orcamento_storage_adm_write on storage.objects;
drop policy orcamento_storage_eng_select on storage.objects;
drop policy orcamento_storage_eng_write on storage.objects;
drop policy orcamento_storage_apoio_select on storage.objects;
create policy orcamento_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'orcamento'
         and ((select public.auth_role()) = 'god'
              or split_part(name, '/', 1) in (select o::text from public.obras_permitidas('equipe') o)));
create policy orcamento_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'orcamento'
              and split_part(name, '/', 1) in (select o::text from public.obras_permitidas('orcamento') o));
create policy orcamento_storage_update on storage.objects for update to authenticated
  using (bucket_id = 'orcamento'
         and split_part(name, '/', 1) in (select o::text from public.obras_permitidas('orcamento') o))
  with check (bucket_id = 'orcamento'
              and split_part(name, '/', 1) in (select o::text from public.obras_permitidas('orcamento') o));
create policy orcamento_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'orcamento'
         and split_part(name, '/', 1) in (select o::text from public.obras_permitidas('orcamento') o));
