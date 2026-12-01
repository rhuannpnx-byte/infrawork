-- Cadastro do projeto 175 (6.509 - CON, a conserva da Rota Verde) na cópia local do SIGA, como está no dump de
-- produção de 12/08/2026 (sistema/database/sigaobras_producao.sql): os trechos BR-452 (327) e BR-060 (328), os
-- serviços do projeto e três equipes com o encarregado. A recuperação de drenagem (838, m) e a roçada cerca a cerca
-- (874, m2) existem no SIGA, mas ainda não estão ligadas ao projeto em produção: aqui já ficam ligadas, como o
-- usuário vai fazer lá, para o roteiro conserva-siga.mjs lançar extensão e área nelas.
-- Pode ser aplicado de novo (repõe o cadastro, não apaga lançamento):
--   docker exec -i sigateste mysql -uroot -p<senha> siga < scripts/siga-local/conserva-175.sql

replace into cdt_projeto_tem_trecho
  (projeto_tem_trecho_id, projeto_tem_trecho_projeto_id, projeto_tem_techo_trecho, projeto_tem_trecho_cadastrador_nome,
   projeto_tem_trecho_cadastrador_dh, projeto_tem_trecho_alterador_nome, projeto_tem_trecho_alterador_dh,
   projeto_tem_trecho_excluidor_nome, projeto_tem_trecho_excluidor_dh, projeto_tem_trecho_inativo,
   projeto_tem_trecho_deletado)
values
  (327, 175, 'BR-452', 'Lucas Felipe Oliveira Araujo', '2026-06-10 19:26:45', NULL, NULL, NULL, NULL, 'N', 'N'),
  (328, 175, 'BR-060', 'Lucas Felipe Oliveira Araujo', '2026-06-10 19:26:51', NULL, NULL, NULL, NULL, 'N', 'N');

replace into cdt_servico_executado
  (servico_executado_id, servico_executado_unidade_id, servico_executado_material_id, servico_executado_grupo_servico_id,
   servico_executado_grupo_id, servico_executado_tp, servico_executado_bloqueio_cubagem,
   servico_executado_servico_coringa, servico_executado_nome, servico_executado_isento, servico_executado_formulario,
   servico_executado_data, servico_executado_equipe, servico_executado_encarregado, servico_executado_qtd_executada,
   servico_executado_qtd_material, servico_executado_altura_media, servico_executado_material_rede,
   servico_executado_dn, servico_executado_tp_rede, servico_executado_identificador,
   servico_executado_dt_lancamento, servico_executado_cadastrador_nome, servico_executado_cadastrador_dh,
   servico_executado_alterador_nome, servico_executado_alterador_dh, servico_executado_excluidor_nome,
   servico_executado_excluidor_dh, servico_executado_inativo, servico_executado_deletado)
values
  (393, 3, 8, 12, 1, 'MVE', 'N', 'N', 'Reparo localizado superficial', 'N', NULL, 'S', 'S', 'N', 'S', 'S', 'N', 'N', 'N', 'N', 'N', 'N', NULL, NULL, 'Lucas Felipe Oliveira Araujo', '2024-06-03 12:47:52', NULL, NULL, 'N', 'N'),
  (398, 3, NULL, 13, 1, 'MVE', 'N', 'N', 'Rocada manual', 'N', NULL, 'S', 'S', 'N', 'S', 'N', 'N', 'N', 'N', 'N', 'N', 'N', NULL, NULL, 'Lucas Felipe Oliveira Araujo', '2025-06-18 13:11:30', NULL, NULL, 'N', 'N'),
  (399, 3, NULL, 13, 1, 'T', 'N', 'N', 'Rocada mecanizada', 'N', NULL, 'S', 'S', 'N', 'S', 'N', 'N', 'N', 'N', 'N', 'N', 'N', NULL, NULL, 'Lucas Felipe Oliveira Araujo', '2025-06-12 14:48:01', NULL, NULL, 'N', 'N'),
  (423, 1, NULL, 7, 6, 'T', 'N', 'N', 'Mobilizacao/Desmobilizacao', 'N', NULL, 'S', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', NULL, NULL, 'Luis Naves', '2023-11-21 12:34:06', NULL, NULL, 'N', 'N'),
  (677, 1, NULL, 1, 1, 'T', 'N', 'N', 'Servicos de manuntencao e conserva de vias', 'N', NULL, 'S', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'Anderson Ferraz', '2023-03-01 11:50:43', NULL, NULL, NULL, NULL, 'N', 'N'),
  (801, 2, 6, 12, 1, 'MVE', 'N', 'N', 'Reparo Profundo', 'N', NULL, 'S', 'S', 'N', 'S', 'S', 'N', 'N', 'N', 'N', 'N', 'N', 'Rhuann Felipe Nunes Xavier', '2024-10-25 13:58:22', 'Rhuann Felipe Nunes Xavier', '2026-07-09 12:54:19', NULL, NULL, 'N', 'N'),
  (838, 12, NULL, 12, 1, 'MVE', 'N', 'N', 'Recuperacao de drenagem superficial', 'N', NULL, 'S', 'S', 'N', 'S', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'Lucas Felipe Oliveira Araujo', '2025-07-10 17:46:47', NULL, NULL, NULL, NULL, 'N', 'N'),
  (874, 3, NULL, 13, 1, 'MVE', 'N', 'N', 'Rocada cerca a cerca', 'S', NULL, 'S', 'S', 'N', 'S', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'Rhuann Felipe Nunes Xavier', '2026-07-09 12:53:02', 'Luis Naves', '2026-08-06 20:52:02', NULL, NULL, 'N', 'N');

-- os serviços do projeto 175 em produção, mais 838 e 874 (que o usuário vai ligar lá)
delete from cdt_projeto_tem_servico_executado where projeto_tem_servico_executado_projeto_id = 175;
insert into cdt_projeto_tem_servico_executado
  (projeto_tem_servico_executado_projeto_id, projeto_tem_servico_executado_servico_executado_id,
   projeto_tem_servico_executado_prioridade)
values (175, 399, 'N'), (175, 398, 'N'), (175, 393, 'N'), (175, 801, 'N'), (175, 423, 'N'), (175, 677, 'N'),
       (175, 838, 'N'), (175, 874, 'N');

-- três das equipes do projeto em produção, com o encarregado de cada uma
replace into cdt_encarregado (encarregado_id, encarregado_nome, encarregado_inativo, encarregado_deletado)
values (115, 'RV - Encarregado 115 (teste)', 'N', 'N'), (116, 'RV - Encarregado 116 (teste)', 'N', 'N');
replace into cdt_equipe (equipe_id, equipe_nome, equipe_inativo, equipe_deletado)
values (140, 'Manual 01', 'N', 'N'), (141, 'Manual 02', 'N', 'N'), (143, 'Mec 01', 'N', 'N');
delete from cdt_projeto_tem_equipe where projeto_tem_equipe_projeto_id = 175 and projeto_tem_equipe_equipe_id in (140, 141, 143);
insert into cdt_projeto_tem_equipe
  (projeto_tem_equipe_projeto_id, projeto_tem_equipe_equipe_id, projeto_tem_equipe_encarregado_id,
   projeto_tem_equipe_producao)
values (175, 140, 115, 'S'), (175, 141, 116, 'S'), (175, 143, 115, 'S');
