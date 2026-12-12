-- 0111 · o prazo da demanda passa a ser do item
--
-- O que importa é quando cada item tem de estar atendido. A tela de Nova demanda deixou de pedir o "Prazo da demanda"
-- (ficava redundante com o do item): o prazo é do item e, sem ele, vale a chegada mais o prazo do tipo.
--
-- Aqui só os dados: o prazo que estava na demanda passa para os itens que não tinham o seu, e o da demanda fica vazio.
-- O prazo que vale para cada item não muda (vw_demanda_item e campo_demandas continuam lendo item → demanda → chegada
-- + prazo do tipo); a coluna demanda.prazo_em fica, vazia, para quem ainda a lê.
--
-- O gatilho do item é desligado só durante a cópia: ele confere regras de cadastro (lado, local, serviço do pacote)
-- que não têm a ver com o prazo e poderiam recusar um item antigo.

alter table public.demanda_item disable trigger trg_demanda_item_antes;

update public.demanda_item i
   set prazo_em = d.prazo_em,
       updated_at = now()
  from public.demanda d
 where d.id = i.demanda_id
   and i.prazo_em is null
   and d.prazo_em is not null;

alter table public.demanda_item enable trigger trg_demanda_item_antes;

update public.demanda set prazo_em = null where prazo_em is not null;

comment on column public.demanda.prazo_em is
  'Sem uso desde a 0111: o prazo é do item (demanda_item.prazo_em); vazio, vale a chegada mais o prazo do tipo.';
