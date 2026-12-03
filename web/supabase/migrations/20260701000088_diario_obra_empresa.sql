-- 0088 — O sistema de diário de obra (diariodeobra.app) pela conta de lá: o conector diario-obra entra com o e-mail e
-- a senha (no Vault, como a FleetHub) e uma conta pode acessar mais de uma empresa lá. O vínculo da obra passa a
-- guardar também a empresa de lá em que a obra está; a mesma obra de lá não fica em duas obras daqui.
--
-- Só o servidor grava o vínculo (como na 0084); a leitura segue a da 0084 (quem lança produção na obra).

alter table public.diario_obra_vinculo
  add column if not exists externo_empresa_id text,
  add column if not exists externo_empresa_nome text;

alter table public.diario_obra_vinculo
  drop constraint if exists chk_diario_obra_vinculo_empresa;
alter table public.diario_obra_vinculo
  add constraint chk_diario_obra_vinculo_empresa check (
    (externo_empresa_id is null or (btrim(externo_empresa_id) <> '' and char_length(externo_empresa_id) <= 100))
    and char_length(coalesce(externo_empresa_nome, '')) <= 300
  );

drop index if exists public.uq_diario_obra_vinculo_externo;
create unique index uq_diario_obra_vinculo_externo
  on public.diario_obra_vinculo (integracao_id, coalesce(externo_empresa_id, ''), externo_obra_id) where ativo;

comment on table public.diario_obra_vinculo is
  'Obra do InfraWork ligada a uma obra do sistema externo de diário de obra (integracao tipo diario_obra), na empresa de lá (externo_empresa_id). Gravada só pela Edge Function diario-obra, que confere a obra lá.';
comment on column public.diario_obra_vinculo.externo_empresa_id is
  'A empresa do sistema de diário em que a obra está (a conta conectada pode acessar mais de uma).';
