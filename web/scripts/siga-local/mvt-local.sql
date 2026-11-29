-- Cópia local do SIGA (MySQL de teste): as tabelas do Carreteiro e da Parte Diária que o diagnóstico de 27/11 não
-- leu. Estrutura PROVISÓRIA, tirada dos documentos do Monito (Anexo C do estudo, notas de schema, schema Prisma);
-- será trocada pela real quando o diagnóstico ampliado rodar em produção. Os dados são de teste.
-- Aplicar depois de siga_copia_local.sql:  docker exec -i sigateste mysql -uroot -p... siga < mvt-local.sql
set names utf8mb4;
set sql_mode = '';
use siga;

create table if not exists cdt_subgrupo (
  subgrupo_id int primary key auto_increment, subgrupo_nome varchar(100) not null,
  subgrupo_inativo enum('N','S') not null default 'N', subgrupo_deletado enum('N','S') not null default 'N');
create table if not exists cdt_mve (
  mve_id int primary key auto_increment, mve_fornecedor_id int null, mve_subgrupo_id int null,
  mve_chefe_equipe_id int not null default 0, mve_tp enum('M','V','E','C') not null default 'M',
  mve_prefixo varchar(45) null, mve_marca varchar(45) null, mve_modelo varchar(45) null, mve_chassi varchar(45) null,
  mve_capacidade_carga decimal(10,2) null, mve_primeiro_horimetro int null, envia_km_rabbot enum('N','S') not null default 'N',
  mve_inativo enum('N','S') not null default 'N', mve_deletado enum('N','S') not null default 'N');
create table if not exists cdt_forma_remuneracao (
  forma_remuneracao_id int primary key auto_increment, forma_remuneracao_unidade_contrato_id int null,
  forma_remuneracao_tp enum('MVE','EPP','C','A') not null, forma_remuneracao_formulario_medicao enum('MVE','P') null,
  forma_remuneracao_nome varchar(60) null);
create table if not exists cdt_contrato_item (
  contrato_item_id int primary key auto_increment, contrato_item_mve_id int null, contrato_item_projeto_id int not null,
  contrato_item_forma_remuneracao_id int null, contrato_item_unidade_contrato_id int null,
  contrato_item_servico_executado_id int null, contrato_item_preco_unitario_produtivo decimal(10,2) null,
  contrato_item_preco_unitario_improdutivo decimal(10,2) null, contrato_item_dt_inicio date null,
  contrato_item_dt_final date null, contrato_item_garantia decimal(10,2) null,
  contrato_item_inativo enum('N','S') not null default 'N', contrato_item_deletado enum('N','S') not null default 'N');
create table if not exists cdt_mve_transferencia (
  mve_transferencia_id int primary key auto_increment, mve_transferencia_mve_id int not null,
  mve_transferencia_chefe_equipe_destino_id int not null, mve_transferencia_cadastrador_id int null,
  mve_transferencia_cadastrador_nome char(40) null, mve_transferencia_situacao enum('S','N') not null default 'N',
  mve_transferencia_dt date not null, mve_transferencia_ultimo_hodometro decimal(15,2) null,
  mve_transferencia_dh_cadastro timestamp not null default current_timestamp);
create table if not exists sys_usuario_tem_projeto_historico (
  usuario_tem_projeto_historico_id int primary key auto_increment, usuario_tem_projeto_historico_projeto_id int not null,
  usuario_tem_projeto_historico_chefe_equipe_id int not null, usuario_tem_projeto_historico_dt_inicial date not null,
  usuario_tem_projeto_historico_dt_final date null,
  usuario_tem_projeto_historico_dh_cadastro timestamp not null default current_timestamp);
create table if not exists sys_empresa (
  empresa_id int primary key auto_increment, empresa_tp varchar(10) null,
  empresa_inativo enum('N','S') not null default 'N', empresa_deletado enum('N','S') not null default 'N');
create table if not exists sys_empresa_tem_usuario (
  empresa_tem_usuario_empresa_id int not null, empresa_tem_usuario_usuario_id int not null,
  empresa_tem_usuario_tp_acesso enum('AC','AD','AS','SU','UC','CE') not null,
  primary key (empresa_tem_usuario_empresa_id, empresa_tem_usuario_usuario_id));
create table if not exists sys_configuracao (
  configuracao_id int primary key auto_increment, configuracao_chave varchar(100) not null, configuracao_valor varchar(255) null,
  configuracao_inativo enum('N','S') not null default 'N', configuracao_deletado enum('N','S') not null default 'N');
create table if not exists sys_plano (plano_id int primary key auto_increment, plano_inativo enum('N','S') not null default 'N', plano_deletado enum('N','S') not null default 'N');
create table if not exists sys_pacote (pacote_id int primary key auto_increment, pacote_inativo enum('N','S') not null default 'N', pacote_deletado enum('N','S') not null default 'N');
create table if not exists sys_modulo (modulo_id int primary key auto_increment, modulo_pacote_id int not null, modulo_inativo enum('N','S') not null default 'N', modulo_deletado enum('N','S') not null default 'N');
create table if not exists sys_metodo (metodo_id int primary key auto_increment, metodo_modulo_id int not null, metodo_nome varchar(120) not null, metodo_deletado enum('N','S') not null default 'N');
create table if not exists sys_permissao (permissao_id int primary key auto_increment, permissao_inativo enum('N','S') not null default 'N', permissao_deletado enum('N','S') not null default 'N');
create table if not exists sys_permissao_tem_metodo (permissao_tem_metodo_permissao_id int not null, permissao_tem_metodo_metodo_id int not null);
create table if not exists sys_plano_tem_permissao (plano_tem_permissao_plano_id int not null, plano_tem_permissao_permissao_id int not null);
create table if not exists sys_usuario_tem_permissao (usuario_tem_permissao_usuario_id int not null, usuario_tem_permissao_empresa_id int not null, usuario_tem_permissao_permissao_id int not null);
create table if not exists sys_pessoa (
  pessoa_id int primary key auto_increment, pessoa_tp varchar(5) not null default 'J', pessoa_nome varchar(100) not null,
  pessoa_nome_fantasia varchar(100) null);
create table if not exists cdt_fornecedor (
  fornecedor_id int primary key auto_increment, fornecedor_pessoa_id int not null,
  fornecedor_inativo enum('N','S') not null default 'N', fornecedor_deletado enum('N','S') not null default 'N');
create table if not exists cdt_local_carga (
  local_carga_id int primary key auto_increment, local_carga_projeto_id int not null, local_carga_fornecedor_id int null,
  local_carga_mve_id int null, local_carga_obra_id int null,
  local_carga_origem enum('C','CE','D','J','P','O','PE','U','A','SE','AV','R') null, local_carga_complemento varchar(50) null,
  local_carga_inativo enum('N','S') not null default 'N', local_carga_deletado enum('N','S') not null default 'N');
create table if not exists cdt_local_descarga_pavimento_rodoviario (
  local_descarga_pavimento_rodoviario_id int primary key auto_increment, local_descarga_pavimento_rodoviario_projeto_id int null,
  local_descarga_pavimento_rodoviario_mve_id int null, local_descarga_pavimento_rodoviario_fornecedor_id int null,
  local_descarga_pavimento_rodoviario_obra_id int null,
  local_descarga_pavimento_rodoviario_deposito enum('P','U','D','BF','SE','CE','O') null,
  local_descarga_pavimento_rodoviario_complemento varchar(50) null,
  local_descarga_pavimento_rodoviario_inativo enum('N','S') not null default 'N',
  local_descarga_pavimento_rodoviario_deletado enum('N','S') not null default 'N');

create table if not exists mvt_carreteiro (
  carreteiro_id int primary key auto_increment, carreteiro_mve_id int not null, carreteiro_obra_id int not null,
  carreteiro_chefe_equipe_id int null, carreteiro_chefe_equipe_nome char(40) null, carreteiro_transferencia_id int null,
  carreteiro_transferencia_insercao_id int null, carreteiro_dt_movimentacao date null, carreteiro_ficha varchar(50) null,
  carreteiro_km_inicial int null, carreteiro_km_final int null, carreteiro_chapa_encarregado char(11) null,
  carreteiro_chapa_motorista char(11) null, carreteiro_valor_ficha decimal(10,2) null,
  carreteiro_valor_ficha_liquida decimal(10,2) null, carreteiro_descontado decimal(13,4) null,
  carreteiro_nao_descontado decimal(13,4) null, carreteiro_ficha_concreto enum('S','N') null,
  carreteiro_medicao_gerada enum('S','N') not null default 'N',
  carreteiro_cadastrador_nome varchar(100) null, carreteiro_cadastrador_dh timestamp null,
  carreteiro_alterador_nome varchar(100) null, carreteiro_alterador_dh timestamp null,
  carreteiro_excluidor_nome varchar(100) null, carreteiro_excluidor_dh timestamp null,
  carreteiro_deletado enum('S','N') not null default 'N');
create table if not exists mvt_carreteiro_rodoviario (
  carreteiro_rodoviario_id int primary key auto_increment, carreteiro_rodoviario_carreteiro_id int null,
  carreteiro_rodoviario_mvt_mve_id int null, carreteiro_rodoviario_servico_executado_id int not null,
  carreteiro_rodoviario_mve_id int null, carreteiro_rodoviario_contrato_item_id int null,
  carreteiro_rodoviario_local_carga_id int null, carreteiro_rodoviario_local_descarga_pavimento_rodoviario_id int null,
  carreteiro_rodoviario_concreto enum('S','N') null, carreteiro_rodoviario_nf char(10) null,
  carreteiro_rodoviario_volume decimal(10,2) null, carreteiro_rodoviario_carga_hora time null,
  carreteiro_rodoviario_carga_dt_fixo decimal(10,2) null, carreteiro_rodoviario_carga_estaca_origem char(6) null,
  carreteiro_rodoviario_carga_chapa_apontador char(6) null, carreteiro_rodoviario_descarga_hora time null,
  carreteiro_rodoviario_descarga_estaca_descarga char(6) null, carreteiro_rodoviario_descarga_largura decimal(10,2) not null default 0,
  carreteiro_rodoviario_descarga_comprimento decimal(10,2) not null default 0,
  carreteiro_rodoviario_descarga_posicao varchar(10) null, carreteiro_rodoviario_descarga_chapa_apontador char(6) null,
  carreteiro_rodoviario_qde_vg int null, carreteiro_rodoviario_producao decimal(10,2) null,
  carreteiro_rodoviario_dtcalc decimal(13,4) null, carreteiro_rodoviario_dtpg decimal(13,4) null,
  carreteiro_rodoviario_vpgcar decimal(10,2) null, carreteiro_rodoviario_mtransp decimal(13,4) not null default 0,
  carreteiro_rodoviario_cadastrador_nome varchar(100) null, carreteiro_rodoviario_cadastrador_dh timestamp null,
  carreteiro_rodoviario_alterador_nome varchar(100) null, carreteiro_rodoviario_alterador_dh timestamp null,
  carreteiro_rodoviario_excluidor_nome varchar(100) null, carreteiro_rodoviario_excluidor_dh timestamp null,
  carreteiro_rodoviario_deletado enum('S','N') not null default 'N');
create table if not exists mvt_carreteiro_urbana (
  carreteiro_urbana_id int primary key auto_increment, carreteiro_urbana_carreteiro_id int null,
  carreteiro_urbana_mvt_mve_id int null, carreteiro_urbana_servico_executado_id int not null,
  carreteiro_urbana_mve_id int null, carreteiro_urbana_contrato_item_id int null,
  carreteiro_urbana_local_carga_id int null, carreteiro_urbana_local_descarga_pavimento_urbana_id int null,
  carreteiro_urbana_concreto enum('S','N') null, carreteiro_urbana_nf char(10) null,
  carreteiro_urbana_volume decimal(10,2) null, carreteiro_urbana_carga_hora time null,
  carreteiro_urbana_carga_dt_fixo decimal(10,2) null, carreteiro_urbana_carga_chapa_apontador char(6) null,
  carreteiro_urbana_descarga_hora time null, carreteiro_urbana_descarga_bairro varchar(50) null,
  carreteiro_urbana_descarga_rua varchar(50) null, carreteiro_urbana_descarga_largura decimal(10,2) not null default 0,
  carreteiro_urbana_descarga_comprimento decimal(10,2) not null default 0, carreteiro_urbana_descarga_posicao varchar(10) null,
  carreteiro_urbana_descarga_chapa_apontador char(6) null, carreteiro_urbana_qde_vg int null,
  carreteiro_urbana_producao decimal(10,2) null, carreteiro_urbana_dtcalc decimal(13,4) null,
  carreteiro_urbana_dtpg decimal(13,4) null, carreteiro_urbana_vpgcar decimal(10,2) null,
  carreteiro_urbana_cadastrador_nome varchar(100) null, carreteiro_urbana_cadastrador_dh timestamp null,
  carreteiro_urbana_alterador_nome varchar(100) null, carreteiro_urbana_alterador_dh timestamp null,
  carreteiro_urbana_excluidor_nome varchar(100) null, carreteiro_urbana_excluidor_dh timestamp null,
  carreteiro_urbana_deletado enum('S','N') not null default 'N');
create table if not exists mvt_mve (
  mve_id int primary key auto_increment, mve_mve_id int default 0, mve_contrato_item_id int null, mve_obra_id int null,
  mve_servico_executado_id int null, mve_chefe_equipe_id int null, mve_transferencia_id int null, mve_equipe_id int null,
  mve_transferencia_insercao_id int null, mve_chefe_equipe_nome char(40) null, mve_dt_movimentacao date null,
  mve_ficha char(10) null, mve_medicao_inicio int not null default 0, mve_medicao_termino float not null default 0,
  mve_km_real float not null default 0, mve_chapa char(10) null, mve_chapa_encarregado char(10) null,
  mve_h_inicio time null, mve_h_fim time null, mve_ficha_concreto enum('S','N') null,
  mve_medicao_gerada enum('S','N') not null default 'N', mve_observacao text, mve_valor_ficha decimal(10,2) not null default 0,
  mve_cadastrador_nome varchar(100) null, mve_cadastrador_dh timestamp null,
  mve_alterador_nome varchar(100) null, mve_alterador_dh timestamp null,
  mve_excluidor_nome varchar(100) null, mve_excluidor_dh timestamp null, mve_deletado enum('S','N') default 'N');

create or replace view vw_cdt_mve_transferencia as (
  select t.mve_transferencia_id, cm.mve_id, cm.mve_prefixo, cm.mve_marca, cm.mve_modelo, g.subgrupo_nome,
         t.mve_transferencia_chefe_equipe_destino_id,
         t.mve_transferencia_dt as mve_transferencia_dt_inicial,
         ifnull((select tt.mve_transferencia_dt from cdt_mve_transferencia tt
                  where tt.mve_transferencia_mve_id = t.mve_transferencia_mve_id
                    and tt.mve_transferencia_id > t.mve_transferencia_id
                  order by tt.mve_transferencia_id asc limit 1),
                adddate(date(now()), interval 1 month)) as mve_transferencia_dt_final,
         t.mve_transferencia_situacao
    from cdt_mve_transferencia t
         inner join cdt_mve cm on cm.mve_id = t.mve_transferencia_mve_id
         inner join cdt_subgrupo g on g.subgrupo_id = cm.mve_subgrupo_id
   where cm.mve_inativo = 'N' and cm.mve_deletado = 'N');
create or replace view vw_sys_usuario_tem_projeto_historico as
  select h.usuario_tem_projeto_historico_id, h.usuario_tem_projeto_historico_projeto_id,
         h.usuario_tem_projeto_historico_chefe_equipe_id, h.usuario_tem_projeto_historico_dt_inicial,
         ifnull(h.usuario_tem_projeto_historico_dt_final, date(now())) as usuario_tem_projeto_historico_dt_final,
         h.usuario_tem_projeto_historico_dh_cadastro
    from sys_usuario_tem_projeto_historico h;

-- ── dados de teste (projeto 174) ──
replace into cdt_obra_tp_projeto (obra_tp_projeto_id, obra_tp_projeto_nome) values (1, 'Pavimentação urbana'), (2, 'Pavimentação rodoviária');
update cdt_obra set obra_obra_tp_projeto_id = 2, obra_chefe_administrativo_id = 2 where obra_id = 1;
insert ignore into cdt_obra (obra_id, obra_projeto_id, obra_obra_tp_projeto_id, obra_chefe_administrativo_id, obra_codigo, obra_nome, obra_status)
values (2, 174, 1, 2, '6.508-U', 'Travessia urbana (teste)', 'A'), (3, 999, 2, 2, '9.999', 'Obra de outro projeto (teste)', 'A');
replace into sys_usuario_tem_projeto_historico values (1, 174, 2, '2026-01-01', null, now());
replace into sys_empresa (empresa_id, empresa_tp) values (1, 'c');
replace into sys_empresa_tem_usuario values (1, 1, 'SU'), (1, 2, 'CE');
replace into sys_configuracao (configuracao_id, configuracao_chave, configuracao_valor) values (1, 'MVT_PADRAO_QUANTIDADE_DIA_RETROATIVO_LANCAMENTO', '270');
replace into cdt_subgrupo (subgrupo_id, subgrupo_nome) values (1, 'Caminhão basculante');
replace into cdt_mve (mve_id, mve_subgrupo_id, mve_chefe_equipe_id, mve_tp, mve_prefixo, mve_marca, mve_modelo, mve_chassi) values
  (501, 1, 2, 'C', 'CT-01', 'Volvo', 'FMX 500', 'abc1d23'), (502, 1, 2, 'C', 'CT-02', 'Scania', 'G 440', 'XYZ9K88'),
  (503, 1, 2, 'C', 'CT-03', 'Mercedes', 'Actros', 'SEM0C00'), (601, 1, 2, 'V', 'CB-10', 'VW', '26.280', 'PRO1P10');
replace into cdt_mve_transferencia (mve_transferencia_id, mve_transferencia_mve_id, mve_transferencia_chefe_equipe_destino_id, mve_transferencia_situacao, mve_transferencia_dt) values
  (2, 0, 0, 'S', '2000-01-01'), (10, 501, 2, 'S', '2026-01-01'), (11, 502, 2, 'S', '2026-01-01'), (12, 503, 2, 'S', '2026-01-01'), (13, 601, 2, 'S', '2026-01-01');
replace into cdt_unidade_contrato (unidade_contrato_id, unidade_contrato_nome) values (1, 'm3.km');
replace into cdt_forma_remuneracao (forma_remuneracao_id, forma_remuneracao_unidade_contrato_id, forma_remuneracao_tp, forma_remuneracao_nome) values
  (1, 1, 'C', 'Carreteiro'), (2, 1, 'MVE', 'Locação'), (3, 1, 'C', 'Produção própria');
replace into cdt_servico_executado (servico_executado_id, servico_executado_unidade_id, servico_executado_tp, servico_executado_nome) values
  (901, (select min(unidade_id) from cdt_unidade), 'C', 'Transporte de material de jazida'),
  (902, (select min(unidade_id) from cdt_unidade), 'C', 'Transporte de CBUQ ate 10 km'),
  (903, (select min(unidade_id) from cdt_unidade), 'C', 'Transporte de brita');
replace into cdt_contrato_item (contrato_item_id, contrato_item_mve_id, contrato_item_projeto_id, contrato_item_forma_remuneracao_id, contrato_item_servico_executado_id, contrato_item_preco_unitario_produtivo, contrato_item_dt_inicio, contrato_item_dt_final, contrato_item_garantia) values
  (1001, 501, 174, 1, 901, 2.50, '2026-01-01', '2027-12-31', 5.00),
  (1002, 501, 174, 1, 902, 1.80, '2026-01-01', '2027-12-31', 0.00),
  (1003, 502, 174, 1, 901, 2.60, '2026-01-01', '2027-12-31', 5.00),
  (1004, 503, 174, 1, 901, 2.60, '2025-01-01', '2025-12-31', 5.00),
  (1005, 601, 174, 2, 901, 90.00, '2026-01-01', '2027-12-31', 0.00),
  (1006, 601, 174, 3, 901, 2.40, '2026-01-01', '2027-12-31', 0.00);
replace into sys_pessoa (pessoa_id, pessoa_nome, pessoa_nome_fantasia) values (1, 'Pedreira Boa Vista Ltda', 'Pedreira Boa Vista');
replace into cdt_fornecedor (fornecedor_id, fornecedor_pessoa_id) values (1, 1);
replace into cdt_local_carga (local_carga_id, local_carga_projeto_id, local_carga_fornecedor_id, local_carga_origem, local_carga_complemento) values
  (301, 174, null, 'J', 'Jazida J1'), (302, 174, 1, 'PE', null), (303, 174, null, 'P', 'Pista'), (304, 999, null, 'J', 'De outro projeto');
replace into cdt_local_descarga_pavimento_rodoviario (local_descarga_pavimento_rodoviario_id, local_descarga_pavimento_rodoviario_projeto_id, local_descarga_pavimento_rodoviario_deposito, local_descarga_pavimento_rodoviario_complemento) values
  (401, 174, 'P', 'Pista BR-452'), (402, 174, 'BF', 'Bota-fora 1');
insert ignore into cdt_local_descarga_pavimento_urbana (local_descarga_pavimento_urbana_id, local_descarga_pavimento_urbana_projeto_id, local_descarga_pavimento_urbana_deposito, local_descarga_pavimento_urbana_bairro, local_descarga_pavimento_urbana_rua)
values (451, 174, 'R', 'Centro', 'Rua das Acácias');
