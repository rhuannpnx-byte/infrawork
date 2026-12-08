-- 0097: identidade visual por empresa (Gerencial › Layout).
--
-- Cada empresa ganha um link próprio (/e/<slug>) e pode trocar a cor predominante, a logo, o ícone e o nome que os
-- usuários dela veem no sistema web e no app de campo (aba do navegador, tela de entrada, ícone do celular). Sem
-- linha em empresa_marca vale o padrão do sistema. Só o administrador da empresa (ou o god) altera.
--
-- As imagens ficam no bucket público `marca`, em <empresa_id>/<versao>/…: cada gravação usa uma pasta nova, então o
-- endereço de uma imagem nunca muda de conteúdo (o aparelho guarda a cópia até a versão mudar).

-- ── 1. Link da empresa ──────────────────────────────────────────────────────────────────────────────────────────
alter table public.empresas add column if not exists slug text;

-- Nome → trecho de endereço: sem acento, minúsculo, só letras, números e hífen, até 40 caracteres.
create or replace function public.empresa_slug_base(_nome text)
returns text
language sql stable
set search_path to 'public'
as $$
  select coalesce(
    nullif(left(trim(both '-' from regexp_replace(lower(extensions.unaccent(coalesce(_nome, ''))), '[^a-z0-9]+', '-', 'g')), 40), ''),
    'empresa')
$$;

-- Primeiro slug livre a partir do nome: o próprio, depois -2, -3…
create or replace function public.empresa_slug_livre(_nome text, _id uuid)
returns text
language plpgsql stable
set search_path to 'public'
as $$
declare
  v_base text := trim(both '-' from public.empresa_slug_base(_nome));
  v_slug text := v_base;
  v_n integer := 1;
begin
  while exists (select 1 from public.empresas where slug = v_slug and id is distinct from _id) loop
    v_n := v_n + 1;
    v_slug := left(v_base, 36) || '-' || v_n;
  end loop;
  return v_slug;
end
$$;

-- O link nasce com a empresa e não muda com o nome (já foi distribuído em QR code e no ícone do celular).
create or replace function public.empresa_slug_gatilho()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    if new.slug is null or new.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
      new.slug := public.empresa_slug_livre(new.nome, new.id);
    end if;
  elsif new.slug is distinct from old.slug then
    if new.slug is null or new.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(new.slug) > 40 then
      raise exception 'Link da empresa inválido: use letras minúsculas, números e hífen (até 40)';
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists trg_empresa_slug on public.empresas;
create trigger trg_empresa_slug before insert or update of slug on public.empresas
  for each row execute function public.empresa_slug_gatilho();

do $$
declare
  e record;
begin
  for e in select id, nome from public.empresas where slug is null order by created_at, id loop
    update public.empresas set slug = public.empresa_slug_livre(e.nome, e.id) where id = e.id;
  end loop;
end
$$;

alter table public.empresas alter column slug set not null;
create unique index if not exists empresas_slug_key on public.empresas (slug);

revoke execute on function public.empresa_slug_base(text) from authenticated;
revoke execute on function public.empresa_slug_livre(text, uuid) from authenticated;
revoke execute on function public.empresa_slug_gatilho() from authenticated;

-- ── 2. Identidade da empresa ────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.empresa_marca (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  nome text not null,
  nome_curto text not null,
  cor text not null,
  versao text not null,
  logo boolean not null default false,
  logo_escuro boolean not null default false,
  icone boolean not null default false,
  atualizado_por uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint chk_empresa_marca_nome check (char_length(btrim(nome)) between 1 and 40),
  constraint chk_empresa_marca_nome_curto check (char_length(btrim(nome_curto)) between 1 and 12),
  constraint chk_empresa_marca_cor check (cor ~ '^#[0-9a-f]{6}$'),
  constraint chk_empresa_marca_versao check (versao ~ '^[a-z0-9]{6,32}$')
);
comment on table public.empresa_marca is
  'Identidade visual da empresa (Gerencial › Layout): nome, nome no ícone do celular, cor predominante, a versão '
  'das imagens no bucket marca (<empresa_id>/<versao>/) e quais delas a empresa enviou (logo, logo do tema escuro, '
  'ícone; sem ícone enviado ele sai da logo ou das iniciais). Sem linha vale o padrão do sistema. Grava só por marca_salvar.';

alter table public.empresa_marca enable row level security;
drop policy if exists empresa_marca_select on public.empresa_marca;
create policy empresa_marca_select on public.empresa_marca for select to authenticated
  using ((select public.auth_role()) = 'god' or empresa_id = (select public.auth_empresa_id()));

revoke all on table public.empresa_marca from anon;
grant select on table public.empresa_marca to authenticated;
grant all on table public.empresa_marca to service_role;

-- Identidade de quem está logado: o link da empresa e a marca (null = padrão). O god não tem empresa: padrão.
create or replace function public.marca_atual()
returns jsonb
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce(
    (select jsonb_build_object(
              'empresa_id', e.id,
              'slug', e.slug,
              'marca', case when m.empresa_id is null then null else jsonb_build_object(
                'nome', m.nome, 'nome_curto', m.nome_curto, 'cor', m.cor, 'versao', m.versao,
                'logo', m.logo, 'logo_escuro', m.logo_escuro, 'icone', m.icone, 'updated_at', m.updated_at) end)
       from public.empresas e
       left join public.empresa_marca m on m.empresa_id = e.id
      where e.id = public.auth_empresa_id() and public.auth_role() <> 'god'),
    jsonb_build_object('empresa_id', null, 'slug', null, 'marca', null))
$$;

-- Grava a identidade. As imagens já estão no bucket, na pasta da versão nova (o cliente envia antes de chamar).
create or replace function public.marca_salvar(
  _empresa_id uuid, _nome text, _nome_curto text, _cor text, _versao text, _logo boolean, _logo_escuro boolean,
  _icone boolean)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if not (public.auth_role() = 'god'
          or (public.auth_role() = 'adm' and public.auth_empresa_id() = _empresa_id)) then
    raise exception 'Só o administrador da empresa altera o layout dela' using errcode = '42501';
  end if;
  if not exists (select 1 from public.empresas where id = _empresa_id) then
    raise exception 'Empresa não encontrada';
  end if;
  if char_length(btrim(coalesce(_nome, ''))) not between 1 and 40 then
    raise exception 'O nome tem de 1 a 40 caracteres';
  end if;
  if char_length(btrim(coalesce(_nome_curto, ''))) not between 1 and 12 then
    raise exception 'O nome no ícone do celular tem de 1 a 12 caracteres';
  end if;
  if lower(coalesce(_cor, '')) !~ '^#[0-9a-f]{6}$' then
    raise exception 'Cor inválida: use #rrggbb';
  end if;
  if coalesce(_versao, '') !~ '^[a-z0-9]{6,32}$' then
    raise exception 'Versão inválida';
  end if;
  insert into public.empresa_marca as m
    (empresa_id, nome, nome_curto, cor, versao, logo, logo_escuro, icone, atualizado_por, updated_at)
  values (_empresa_id, btrim(_nome), btrim(_nome_curto), lower(_cor), _versao, coalesce(_logo, false),
          coalesce(_logo_escuro, false), coalesce(_icone, false), auth.uid(), now())
  on conflict (empresa_id) do update
     set nome = excluded.nome, nome_curto = excluded.nome_curto, cor = excluded.cor, versao = excluded.versao,
         logo = excluded.logo, logo_escuro = excluded.logo_escuro, icone = excluded.icone, atualizado_por = excluded.atualizado_por,
         updated_at = excluded.updated_at;
  return (select to_jsonb(m) from public.empresa_marca m where m.empresa_id = _empresa_id);
end
$$;

-- Volta ao padrão do sistema (as imagens antigas o cliente apaga do bucket).
create or replace function public.marca_remover(_empresa_id uuid)
returns void
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if not (public.auth_role() = 'god'
          or (public.auth_role() = 'adm' and public.auth_empresa_id() = _empresa_id)) then
    raise exception 'Só o administrador da empresa altera o layout dela' using errcode = '42501';
  end if;
  delete from public.empresa_marca where empresa_id = _empresa_id;
end
$$;

-- ── 3. Imagens ──────────────────────────────────────────────────────────────────────────────────────────────────
-- Público para leitura (tela de entrada e ícone do celular abrem sem sessão); grava só o administrador da empresa.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marca', 'marca', true, 2097152, array['image/png', 'image/webp', 'image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "marca_storage_select" on storage.objects;
create policy "marca_storage_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'marca' and (public.auth_role() = 'god'
         or (public.auth_role() = 'adm' and split_part(name, '/', 1) = public.auth_empresa_id()::text)));

drop policy if exists "marca_storage_insert" on storage.objects;
create policy "marca_storage_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'marca' and (public.auth_role() = 'god'
              or (public.auth_role() = 'adm' and split_part(name, '/', 1) = public.auth_empresa_id()::text)));

drop policy if exists "marca_storage_update" on storage.objects;
create policy "marca_storage_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'marca' and (public.auth_role() = 'god'
         or (public.auth_role() = 'adm' and split_part(name, '/', 1) = public.auth_empresa_id()::text)));

drop policy if exists "marca_storage_delete" on storage.objects;
create policy "marca_storage_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'marca' and (public.auth_role() = 'god'
         or (public.auth_role() = 'adm' and split_part(name, '/', 1) = public.auth_empresa_id()::text)));
