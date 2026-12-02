-- Cópia local do SIGA (MySQL de teste): as tabelas do Carreteiro e da Parte Diária que o diagnóstico de 27/11 não
-- leu. A estrutura veio dos documentos do Monito (Anexo C do estudo, notas de schema, schema Prisma) e foi conferida
-- com a leitura da estrutura real de 29/11/2026: as colunas que o conector usa batem, e os tipos que mudam o
-- comportamento (as listas de valores abaixo) seguem os de produção. Os dados são de teste.
-- Vêm do dump de produção citado no estudo (ESTUDO-LANCAMENTO-MVE-EPP-APP.md, Anexos C e D): mvt_mve,
-- mvt_equipamento_pequeno, cdt_mve_transferencia e as visões. O resto (cdt_grupo, cdt_forma_remuneracao, sys_*)
-- tem só as colunas que as consultas usam.
-- Aplicar depois de siga_copia_local.sql:  docker exec -i sigateste mysql -uroot -p... siga < mvt-local.sql
-- Pode ser aplicado de novo: não apaga lançamento, só repõe os cadastros de teste.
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
  mve_capacidade_carga decimal(10,2) default '0.00', mve_primeiro_horimetro int null, envia_km_rabbot enum('N','S') not null default 'N',
  mve_inativo enum('N','S') not null default 'N', mve_deletado enum('N','S') not null default 'N');
-- A ordem do tipo importa: a lista de equipamentos da Parte Diária junta os tipos dos contratos do mês em ordem
-- (GROUP_CONCAT ... ORDER BY) e espera 'CMVE' para o caminhão próprio. Em produção 'C' vem antes de 'MVE' (a consulta
-- do SIGA web e a do Monito dependem disso); o tipo real da coluna ainda não foi lido pelo diagnóstico.
create table if not exists cdt_forma_remuneracao (
  forma_remuneracao_id int primary key auto_increment, forma_remuneracao_unidade_contrato_id int null,
  forma_remuneracao_tp enum('C','MVE','A','EPP') not null, forma_remuneracao_formulario_medicao enum('MVE','P') null,
  forma_remuneracao_nome varchar(60) null);
-- cópia criada antes da Parte Diária tinha 'MVE' na frente: a troca preserva os valores pelo nome
-- a ordem é a de produção: a lista de equipamentos junta os tipos em ordem e espera 'CMVE' para o caminhão próprio
alter table cdt_forma_remuneracao modify forma_remuneracao_tp enum('C','MVE','A','EPP') not null;
create table if not exists cdt_contrato_item (
  contrato_item_id int primary key auto_increment, contrato_item_mve_id int null, contrato_item_projeto_id int null,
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
  carreteiro_rodoviario_carga_dt_fixo decimal(10,2) default '0.00', carreteiro_rodoviario_carga_estaca_origem char(6) null,
  carreteiro_rodoviario_carga_chapa_apontador char(6) null, carreteiro_rodoviario_descarga_hora time null,
  carreteiro_rodoviario_descarga_estaca_descarga char(6) null, carreteiro_rodoviario_descarga_largura decimal(10,2) default '0.00',
  carreteiro_rodoviario_descarga_comprimento decimal(10,2) default '0.00',
  carreteiro_rodoviario_descarga_posicao enum('LD','LE','PD-LD','PD-LE','3-FX-LD','3-FX-LE','AC-PD-LD','AC-PD-LE','AC-LD','AC-LE') null, carreteiro_rodoviario_descarga_chapa_apontador char(6) null,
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
  carreteiro_urbana_carga_dt_fixo decimal(10,2) default '0.00', carreteiro_urbana_carga_chapa_apontador char(6) null,
  carreteiro_urbana_descarga_hora time null, carreteiro_urbana_descarga_bairro varchar(50) null,
  carreteiro_urbana_descarga_rua varchar(50) null, carreteiro_urbana_descarga_largura decimal(10,2) not null default 0,
  carreteiro_urbana_descarga_comprimento decimal(10,2) not null default 0, carreteiro_urbana_descarga_posicao enum('LD','LE','PD-LD','PD-LE') null,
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

-- ── Parte Diária (etapa G2) ──
-- Anexo C: período de equipamento de pequeno porte. O valor e o QR são recalculados para o mês inteiro a cada inserção.
create table if not exists mvt_equipamento_pequeno (
  equipamento_pequeno_id int primary key auto_increment, equipamento_pequeno_mve_id int not null,
  equipamento_pequeno_contrato_item_id int null, equipamento_pequeno_obra_id int not null,
  equipamento_pequeno_servico_executado_id int not null, equipamento_pequeno_chefe_equipe_id int null,
  equipamento_pequeno_transferencia_id int null, equipamento_pequeno_transferencia_insercao_id int null,
  equipamento_pequeno_chefe_equipe_nome char(40) null, equipamento_pequeno_dt_inicial date not null,
  equipamento_pequeno_dt_final date not null, equipamento_valor decimal(13,4) not null default '0.0000',
  equipamento_pequeno_observacao text, equipamento_pequeno_medicao_gerada enum('S','N') not null default 'N',
  equipamento_pequeno_qr decimal(13,4) not null default '0.0000',
  equipamento_pequeno_cadastrador_nome varchar(100) null, equipamento_pequeno_cadastrador_dh timestamp null,
  equipamento_pequeno_alterador_nome varchar(100) null, equipamento_pequeno_alterador_dh timestamp null,
  equipamento_pequeno_excluidor_nome varchar(100) null, equipamento_pequeno_excluidor_dh timestamp null,
  equipamento_pequeno_deletado enum('N','S') not null default 'N');
-- PROVISÓRIA: o estudo só cita grupo_id e grupo_nome (3 = improdutividade, 4 = manutencao-e-mecanica).
create table if not exists cdt_grupo (
  grupo_id int primary key auto_increment, grupo_nome varchar(100) not null,
  grupo_inativo enum('N','S') not null default 'N', grupo_deletado enum('N','S') not null default 'N');

-- Colunas do Anexo C que a primeira versão desta cópia não tinha (o MySQL não tem "add column if not exists").
drop procedure if exists _coluna_se_faltar;
delimiter //
create procedure _coluna_se_faltar(in tabela varchar(64), in coluna varchar(64), in definicao varchar(255))
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = database() and table_name = tabela and column_name = coluna) then
    set @ddl = concat('alter table ', tabela, ' add column ', coluna, ' ', definicao);
    prepare comando from @ddl;
    execute comando;
    deallocate prepare comando;
  end if;
end//
delimiter ;
-- mvt_mve: colunas preenchidas pelo cálculo da medição do SIGA (o lançamento não as informa; ficam no padrão)
call _coluna_se_faltar('mvt_mve', 'mve_ca', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_capm', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_cahg', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_cahi', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_hia', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_n', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_qr', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_fr', 'char(50) default null');
call _coluna_se_faltar('mvt_mve', 'mve_pup', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_sca', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_scahim0', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_scahi', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_scapm', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_shia', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_scahg', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_vp', "decimal(16,4) default '0.0000'");
call _coluna_se_faltar('mvt_mve', 'mve_vr', "decimal(16,4) default '0.0000'");
-- cdt_mve_transferencia: colunas que o lançamento não usa
call _coluna_se_faltar('cdt_mve_transferencia', 'mve_transferencia_dt_recebimento', 'date default null');
call _coluna_se_faltar('cdt_mve_transferencia', 'mve_transferencia_rabbot_integracao', "enum('S','N') not null default 'N'");
call _coluna_se_faltar('cdt_mve_transferencia', 'mve_transferencia_rabbot_log', 'text');
call _coluna_se_faltar('cdt_mve_transferencia', 'mve_transferencia_ip_remoto', 'varchar(20) default null');
call _coluna_se_faltar('cdt_mve_transferencia', 'mve_transferencia_host_remoto', 'varchar(60) default null');
call _coluna_se_faltar('cdt_mve_transferencia', 'mve_transferencia_email_enviado', "enum('S','N') default 'N'");
call _coluna_se_faltar('cdt_mve_transferencia', 'mve_transferencia_email_enviado_dh', 'datetime default null');
drop procedure _coluna_se_faltar;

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
-- Anexo D.4: de onde sai o km real da linha anterior (só equipamento com envia_km_rabbot = 'S')
create or replace view mvt_movimentacao_historico as
  select mm.mve_id, mm.mve_mve_id, mm.mve_dt_movimentacao, mm.mve_medicao_inicio, mm.mve_medicao_termino,
         (mm.mve_medicao_termino - mm.mve_medicao_inicio) as mve_medicao_diferenca, mm.mve_km_real
    from mvt_mve mm
   where mm.mve_deletado = 'N'
   order by mm.mve_dt_movimentacao, mm.mve_id;

-- Em cópia criada antes da conferência de 29/11/2026 a posição era texto livre: em produção é lista de valores, e
-- o servidor (modo estrito) recusa o que não está nela.
alter table mvt_carreteiro_rodoviario modify carreteiro_rodoviario_descarga_posicao
  enum('LD','LE','PD-LD','PD-LE','3-FX-LD','3-FX-LE','AC-PD-LD','AC-PD-LE','AC-LD','AC-LE') null;
alter table mvt_carreteiro_urbana modify carreteiro_urbana_descarga_posicao enum('LD','LE','PD-LD','PD-LE') null;
-- Em cópia criada antes de 30/11/2026 estas colunas não seguiam o dump de produção (sigaobras_producao.sql). Lá o DT
-- fixo, a largura e o comprimento da viagem rodoviária aceitam NULL com o padrão 0,00 (na urbana, largura e
-- comprimento são NOT NULL), a capacidade de carga do equipamento tem o padrão 0,00 e o projeto do item de contrato
-- aceita NULL. O SIGA web grava NULL no campo opcional que veio vazio; o conector faz o mesmo.
alter table mvt_carreteiro_rodoviario modify carreteiro_rodoviario_carga_dt_fixo decimal(10,2) default '0.00';
alter table mvt_carreteiro_rodoviario modify carreteiro_rodoviario_descarga_largura decimal(10,2) default '0.00';
alter table mvt_carreteiro_rodoviario modify carreteiro_rodoviario_descarga_comprimento decimal(10,2) default '0.00';
alter table mvt_carreteiro_urbana modify carreteiro_urbana_carga_dt_fixo decimal(10,2) default '0.00';
alter table cdt_mve modify mve_capacidade_carga decimal(10,2) default '0.00';
alter table cdt_contrato_item modify contrato_item_projeto_id int null;

-- ── dados de teste (projeto 174) ──
replace into cdt_obra_tp_projeto (obra_tp_projeto_id, obra_tp_projeto_nome) values (1, 'Pavimentação urbana'), (2, 'Pavimentação rodoviária');
update cdt_obra set obra_obra_tp_projeto_id = 2, obra_chefe_administrativo_id = 2 where obra_id = 1;
insert ignore into cdt_obra (obra_id, obra_projeto_id, obra_obra_tp_projeto_id, obra_chefe_administrativo_id, obra_codigo, obra_nome, obra_status)
values (2, 174, 1, 2, '6.508-U', 'Travessia urbana (teste)', 'A'), (3, 999, 2, 2, '9.999', 'Obra de outro projeto (teste)', 'A');
-- O chefe administrativo da obra é um cargo, não o chefe de equipe: a obra urbana tem outro, e continua sendo
-- oferecida a quem é do projeto (as obras do usuário saem de sys_usuario_tem_projeto, pelo chefe dele).
update cdt_obra set obra_chefe_administrativo_id = 4 where obra_id = 2;
replace into sys_usuario_tem_projeto_historico values (1, 174, 2, '2026-01-01', null, now());
replace into sys_empresa (empresa_id, empresa_tp) values (1, 'c');
replace into sys_empresa_tem_usuario values (1, 1, 'SU'), (1, 2, 'CE');
-- Os usuários de teste e o perfil de cada um no SIGA (sys_empresa_tem_usuario.empresa_tem_usuario_tp_acesso):
--   1 apontador01, apoio (SU) do chefe 2; 2 chefe, chefe de equipe (CE) com os projetos 174 e 999;
--   4 engenheiro, sem vínculo de empresa (sem perfil: não lança). Os roteiros mudam esse cadastro e o repõem.
insert ignore into sys_usuario (usuario_id, usuario_login, usuario_nome) values (4, 'engenheiro', 'Engenheiro Residente');
delete from sys_empresa_tem_usuario where empresa_tem_usuario_usuario_id = 4;
insert into sys_usuario_tem_usuario (usuario_tem_usuario_usuario_id, usuario_tem_usuario_chefe_equipe_id)
  select 1, 2 from dual where not exists (select 1 from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = 1);
insert into sys_usuario_tem_projeto (usuario_tem_projeto_usuario_id, usuario_tem_projeto_projeto_id)
  select 2, 174 from dual
   where not exists (select 1 from sys_usuario_tem_projeto where usuario_tem_projeto_usuario_id = 2 and usuario_tem_projeto_projeto_id = 174);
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

-- ── dados de teste da Parte Diária (projeto 174; o chefe é o usuário 2 e o apontador01, usuário 1, é o apoio dele) ──
-- O chefe também responde por outro projeto: a lista de obras dele traz a obra 3, que o conector tem de esconder.
insert ignore into cdt_projeto (projeto_id, projeto_codigo) values (999, '9.999 - TESTE');
insert into sys_usuario_tem_projeto (usuario_tem_projeto_usuario_id, usuario_tem_projeto_projeto_id)
  select 2, 999 from dual
   where not exists (select 1 from sys_usuario_tem_projeto where usuario_tem_projeto_usuario_id = 2 and usuario_tem_projeto_projeto_id = 999);
replace into sys_configuracao (configuracao_id, configuracao_chave, configuracao_valor) values
  (2, 'MVT_MVE_CONSISTENCIA_CAMPO_HORA_INICIO_FIM', '24'), (3, 'MVT_MVE_CONSISTENCIA_CAMPO_DIFERENCA_KM', '1600'),
  (4, 'MVT_MVE_CONSISTENCIA_CAMPO_DIFERENCA_HORA', '22');
-- Permissões por método, com os números de produção (sys_modulo, sys_metodo, sys_permissao e
-- sys_permissao_tem_metodo; das permissões, só os métodos que o conector confere):
--   módulos    35 MVE, 36 Carreteiros, 38 Equipamento pequeno porte;
--   permissões 190 Inserir, 191 Editar e 192 Clonar (MVE); 197, 198 e 199 (Carreteiros); 211, 212 e 213 (pequeno
--              porte); 346, 347 e 348 Administrador temporário (MVE, pequeno porte, Carreteiros); 419 e 420 "Inibe
--              configuração 8" (a 419 traz também o administrador temporário da MVE).
-- O SIGA web não confere o método que grava a parte diária (mvtMveActionInserir) nem os que gravam a ficha e as
-- viagens do carreteiro: a barreira é o método do formulário (…ActionIncluirFormulario). No pequeno porte o
-- método que grava é conferido.
-- O chefe (2) e o apoio dele (1) têm Inserir nos três módulos. Ninguém tem administrador temporário nem a isenção
-- do prazo retroativo: os roteiros dão e tiram.
replace into sys_pacote (pacote_id) values (1);
delete from sys_modulo where modulo_id in (1, 2);
replace into sys_modulo (modulo_id, modulo_pacote_id) values (35, 1), (36, 1), (38, 1);
delete from sys_metodo where metodo_id in (1, 2, 3);
replace into sys_metodo (metodo_id, metodo_modulo_id, metodo_nome) values
  (350, 35, 'mvtMveActionInserir'), (352, 35, 'mvtMveActionIncluirFormulario'), (355, 35, 'mvtMveActionEditar'),
  (364, 36, 'mvtCarreteiroActionIncluirFormulario'),
  (386, 38, 'mvtEquipamentoPequenoActionInserir'), (388, 38, 'mvtEquipamentoPequenoActionIncluirFormulario'),
  (646, 35, 'mvtMveActionAdministradorTemporario'), (647, 38, 'mvtEquipamentoPequenoActionAdministradorTemporario'),
  (648, 36, 'mvtCarreteiroActionAdministradorTemporario'),
  (814, 35, 'mvtMveActionInibirDataRetroativa'), (815, 36, 'mvtCarreteiroActionInibirDataRetroativa');
replace into sys_plano (plano_id) values (1);
delete from sys_permissao where permissao_id in (1, 2, 3);
replace into sys_permissao (permissao_id) values
  (190), (191), (192), (197), (198), (199), (211), (212), (213), (346), (347), (348), (419), (420);
delete from sys_permissao_tem_metodo;
insert into sys_permissao_tem_metodo (permissao_tem_metodo_permissao_id, permissao_tem_metodo_metodo_id) values
  (190, 350), (190, 352), (191, 352), (191, 355), (192, 350), (192, 352),
  (197, 364), (198, 364), (199, 364),
  (211, 386), (211, 388), (212, 388), (213, 386), (213, 388),
  (346, 350), (346, 352), (346, 355), (346, 646), (347, 386), (347, 388), (347, 647), (348, 364), (348, 648),
  (419, 646), (419, 814), (420, 815);
delete from sys_plano_tem_permissao where plano_tem_permissao_plano_id = 1;
insert into sys_plano_tem_permissao (plano_tem_permissao_plano_id, plano_tem_permissao_permissao_id) values
  (1, 190), (1, 191), (1, 192), (1, 197), (1, 198), (1, 199), (1, 211), (1, 212), (1, 213),
  (1, 346), (1, 347), (1, 348), (1, 419), (1, 420);
delete from sys_usuario_tem_permissao where usuario_tem_permissao_usuario_id in (1, 2);
insert into sys_usuario_tem_permissao (usuario_tem_permissao_usuario_id, usuario_tem_permissao_empresa_id, usuario_tem_permissao_permissao_id) values
  (1, 1, 190), (1, 1, 197), (1, 1, 211), (2, 1, 190), (2, 1, 197), (2, 1, 211);

replace into cdt_subgrupo (subgrupo_id, subgrupo_nome) values
  (2, 'Escavadeira hidráulica'), (3, 'Motoniveladora'), (4, 'Placa vibratória'), (5, 'Rolo compactador');
replace into cdt_grupo (grupo_id, grupo_nome) values (1, 'producao'), (3, 'improdutividade'), (4, 'manutencao-e-mecanica');
-- 911–916: serviços de subgrupo; 921 e 922: grupos que exigem diferença zero (922 é isento); 923: coringa.
replace into cdt_servico_executado (servico_executado_id, servico_executado_unidade_id, servico_executado_grupo_id, servico_executado_tp, servico_executado_servico_coringa, servico_executado_nome, servico_executado_isento, servico_executado_inativo) values
  (911, (select min(unidade_id) from cdt_unidade), 1, 'MVE', 'N', 'Escavacao de material de 1a categoria', 'N', 'N'),
  (912, (select min(unidade_id) from cdt_unidade), 1, 'MVE', 'N', 'Regularizacao de subleito', 'N', 'N'),
  (913, (select min(unidade_id) from cdt_unidade), 1, 'T', 'N', 'Transporte com caminhao proprio', 'N', 'N'),
  (914, (select min(unidade_id) from cdt_unidade), 1, 'EPP', 'N', 'Compactacao manual', 'N', 'N'),
  (915, (select min(unidade_id) from cdt_unidade), 1, 'MVE', 'N', 'Servico do subgrupo fora da obra (teste)', 'N', 'N'),
  (916, (select min(unidade_id) from cdt_unidade), 1, 'MVE', 'N', 'Servico inativo (teste)', 'N', 'S'),
  (921, (select min(unidade_id) from cdt_unidade), 3, 'MVE', 'N', 'Equipamento parado por chuva', 'N', 'N'),
  (922, (select min(unidade_id) from cdt_unidade), 4, 'MVE', 'N', 'Manutencao mecanica', 'S', 'N'),
  (923, (select min(unidade_id) from cdt_unidade), 1, 'MVE', 'S', 'A disposicao da obra', 'N', 'N');
delete from cdt_subgrupo_tem_servico_executado where subgrupo_tem_servico_executado_servico_executado_id between 911 and 923;
insert into cdt_subgrupo_tem_servico_executado (subgrupo_tem_servico_executado_subgrupo_id, subgrupo_tem_servico_executado_servico_executado_id) values
  (2, 911), (2, 912), (2, 915), (2, 916), (3, 911), (3, 912), (5, 912), (1, 913), (4, 914);
delete from cdt_obra_tem_servico_executado where obra_tem_servico_executado_servico_executado_id between 911 and 923;
insert into cdt_obra_tem_servico_executado (obra_tem_servico_executado_obra_id, obra_tem_servico_executado_servico_executado_id) values
  (1, 911), (1, 912), (1, 913), (1, 914), (1, 916), (2, 912), (2, 914);

-- 701 ES-12: máquina por horímetro ("M"); a transferência traz o horímetro 1250
-- 702 MN-07: com km real (envia_km_rabbot) e uma linha de histórico
-- 703 RC-03: medida por produção (formulário P: sem início, término decimal)
-- 704 ES-14: o roteiro de teste gera a medição do mês nela
-- 705 ES-15: transferida em junho para outro chefe, fora da lista
-- 801 PV-30: pequeno porte ("E")
replace into cdt_mve (mve_id, mve_subgrupo_id, mve_chefe_equipe_id, mve_tp, mve_prefixo, mve_marca, mve_modelo, mve_primeiro_horimetro, envia_km_rabbot) values
  (701, 2, 2, 'M', 'ES-12', 'Caterpillar', '320', 1200, 'N'),
  (702, 3, 2, 'M', 'MN-07', 'Caterpillar', '140K', 500, 'S'),
  (703, 5, 2, 'M', 'RC-03', 'Dynapac', 'CA250', 0, 'N'),
  (704, 2, 2, 'M', 'ES-14', 'Komatsu', 'PC200', 300, 'N'),
  (705, 2, 2, 'M', 'ES-15', 'Volvo', 'EC210', 100, 'N'),
  (801, 4, 2, 'E', 'PV-30', 'Wacker', 'DPU 6555', null, 'N');
-- o caminhão próprio ("M+C") é o CB-10 da etapa G1: contratos 1005 (MVE, por km) e 1006 (carreteiro)
-- Etapa G3 (viagens de frota própria na linha do dia): os roteiros frota-propria-teste.mjs e campo-frota-propria.mjs
-- usam só o que já está aqui. O CB-10 lança o serviço 901 pelo item 1006 (R$ 2,40, sem garantia), a linha do dia dele
-- usa o 913 (produtivo), o 921 (improdutividade: não recebe viagem) ou o 923 (coringa, na obra urbana 2), e a
-- escavadeira 701, só de locação, é o equipamento próprio que NÃO lança viagem.
update cdt_mve set mve_primeiro_horimetro = 45000 where mve_id = 601;
replace into cdt_mve_transferencia (mve_transferencia_id, mve_transferencia_mve_id, mve_transferencia_chefe_equipe_destino_id, mve_transferencia_situacao, mve_transferencia_dt, mve_transferencia_ultimo_hodometro) values
  (20, 701, 2, 'S', '2026-01-01', 1250.00), (21, 702, 2, 'S', '2026-01-01', null), (22, 703, 2, 'S', '2026-01-01', null),
  (23, 704, 2, 'S', '2026-01-01', null), (24, 705, 2, 'S', '2026-01-01', null), (25, 705, 4, 'S', '2026-06-01', null),
  (26, 801, 2, 'S', '2026-01-01', null);
replace into cdt_unidade_contrato (unidade_contrato_id, unidade_contrato_nome) values (2, 'h'), (3, 'mês'), (4, 'km'), (5, 'm3');
update cdt_forma_remuneracao set forma_remuneracao_formulario_medicao = 'MVE', forma_remuneracao_unidade_contrato_id = 4 where forma_remuneracao_id = 2;
replace into cdt_forma_remuneracao (forma_remuneracao_id, forma_remuneracao_unidade_contrato_id, forma_remuneracao_tp, forma_remuneracao_formulario_medicao, forma_remuneracao_nome) values
  (4, 2, 'MVE', 'MVE', 'Locação por hora'), (5, 3, 'EPP', null, 'Locação mensal'), (6, 5, 'MVE', 'P', 'Produção');
replace into cdt_contrato_item (contrato_item_id, contrato_item_mve_id, contrato_item_projeto_id, contrato_item_forma_remuneracao_id, contrato_item_preco_unitario_produtivo, contrato_item_preco_unitario_improdutivo, contrato_item_dt_inicio, contrato_item_dt_final, contrato_item_garantia) values
  (1101, 701, 174, 4, 180.00, 90.00, '2026-01-01', '2027-12-31', 0.00),
  (1102, 702, 174, 4, 210.00, 105.00, '2026-01-01', '2027-12-31', 0.00),
  (1103, 703, 174, 6, 12.00, 0.00, '2026-01-01', '2027-12-31', 0.00),
  (1104, 704, 174, 4, 180.00, 90.00, '2026-01-01', '2027-12-31', 0.00),
  (1105, 705, 174, 4, 180.00, 90.00, '2026-01-01', '2027-12-31', 0.00),
  (1106, 801, 174, 5, 3000.00, 0.00, '2026-01-01', '2027-12-31', 0.00);
-- histórico da MN-07: é dele que saem o horímetro inicial (520) e o km real da próxima linha (20 + diferença)
replace into mvt_mve (mve_id, mve_mve_id, mve_contrato_item_id, mve_obra_id, mve_servico_executado_id, mve_chefe_equipe_id, mve_transferencia_id, mve_equipe_id, mve_transferencia_insercao_id, mve_chefe_equipe_nome, mve_dt_movimentacao, mve_medicao_inicio, mve_medicao_termino, mve_km_real, mve_chapa, mve_h_inicio, mve_h_fim, mve_medicao_gerada, mve_cadastrador_nome, mve_cadastrador_dh, mve_deletado) values
  (1, 702, 1102, 1, 911, 2, 21, 5, 21, 'Chefe Administrativo', '2026-01-10', 500, 520, 20, '000000', '07:00', '17:00', 'S', 'carga de teste', '2026-01-10 18:00:00', 'N');

-- ── Carreteiro igual ao SIGA web: volume travado na capacidade do caminhão e rótulos das siglas ──
-- Capacidade de carga (cdt_mve.mve_capacidade_carga): CT-01 com 14,00 e CB-10 com 12,00. O CT-02 fica sem (0,00, o
-- padrão da coluna): nele a viagem de serviço com a cubagem travada é recusada.
update cdt_mve set mve_capacidade_carga = 14.00 where mve_id = 501;
update cdt_mve set mve_capacidade_carga = 0.00 where mve_id = 502;
update cdt_mve set mve_capacidade_carga = 12.00 where mve_id = 601;
-- 904: serviço com a cubagem travada (servico_executado_bloqueio_cubagem = 'S'): o volume da viagem é a capacidade do
-- caminhão. Em contrato no CT-01 (1007), no CT-02 (1008) e no CB-10 (1009, produção própria).
replace into cdt_servico_executado (servico_executado_id, servico_executado_unidade_id, servico_executado_tp, servico_executado_bloqueio_cubagem, servico_executado_nome) values
  (904, (select min(unidade_id) from cdt_unidade), 'C', 'S', 'Transporte de cascalho');
replace into cdt_contrato_item (contrato_item_id, contrato_item_mve_id, contrato_item_projeto_id, contrato_item_forma_remuneracao_id, contrato_item_servico_executado_id, contrato_item_preco_unitario_produtivo, contrato_item_dt_inicio, contrato_item_dt_final, contrato_item_garantia) values
  (1007, 501, 174, 1, 904, 3.00, '2026-01-01', '2027-12-31', 0.00),
  (1008, 502, 174, 1, 904, 3.00, '2026-01-01', '2027-12-31', 0.00),
  (1009, 601, 174, 3, 904, 2.80, '2026-01-01', '2027-12-31', 0.00);
-- Locais com as siglas do SIGA: na origem, C cascalheira, CE caixa de empréstimo, A areial, SE subempreiteiro (e P
-- pista, o 303); no destino rodoviário, CE e SE sem complemento (o nome é o próprio rótulo); no urbano, A avenida.
replace into cdt_local_carga (local_carga_id, local_carga_projeto_id, local_carga_fornecedor_id, local_carga_origem, local_carga_complemento) values
  (305, 174, null, 'C', 'Km 30'), (306, 174, null, 'CE', 'Lado direito'), (307, 174, null, 'A', 'Rio Verde'), (308, 174, null, 'SE', 'Britagem Sul');
replace into cdt_local_descarga_pavimento_rodoviario (local_descarga_pavimento_rodoviario_id, local_descarga_pavimento_rodoviario_projeto_id, local_descarga_pavimento_rodoviario_deposito, local_descarga_pavimento_rodoviario_complemento) values
  (403, 174, 'CE', null), (404, 174, 'SE', null);
insert ignore into cdt_local_descarga_pavimento_urbana (local_descarga_pavimento_urbana_id, local_descarga_pavimento_urbana_projeto_id, local_descarga_pavimento_urbana_deposito)
values (452, 174, 'A');

-- ── Parte Diária igual ao SIGA web: o item de contrato é o do projeto da obra ──
-- Todo item de contrato é de um projeto (contrato_item_projeto_id). O equipamento que trabalha em obras de projetos
-- diferentes tem um item por projeto, com preços que podem ser diferentes. O 52 é projeto da central de máquinas
-- (projeto_cmve = 'S': frota própria) e o 0.034, o preço padrão da empresa: sem item no projeto da obra, vale o dele;
-- o 175 é outro projeto normal.
insert ignore into cdt_projeto (projeto_id, projeto_codigo, projeto_cmve) values (52, '034 - CMVE', 'S');
update cdt_projeto set projeto_cmve = 'S' where projeto_id = 52;
-- 706 ES-16: item do projeto 175 (1111, o de menor número) e do projeto 174 (1112): a linha em obra do 174 usa o
--            1112. O 1119, também do 174, é só do serviço 912: a linha com esse serviço usa ele
-- 707 ES-17: item do projeto 175 (1113) e da central de máquinas (1114): sem item no projeto da obra, vale o 1114
-- 708 ES-18: itens dos projetos 175 (1115) e 999 (1116): nenhum serve à obra do 174; vale o de menor número, com aviso
-- 802 PV-31: pequeno porte com item do projeto 175 (1117, R$ 2.400) e do 174 (1118, R$ 3.000)
replace into cdt_mve (mve_id, mve_subgrupo_id, mve_chefe_equipe_id, mve_tp, mve_prefixo, mve_marca, mve_modelo, mve_primeiro_horimetro, envia_km_rabbot) values
  (706, 2, 2, 'M', 'ES-16', 'Hyundai', 'R220', 800, 'N'),
  (707, 2, 2, 'M', 'ES-17', 'Hyundai', 'R220', 900, 'N'),
  (708, 2, 2, 'M', 'ES-18', 'Hyundai', 'R220', 950, 'N'),
  (802, 4, 2, 'E', 'PV-31', 'Wacker', 'DPU 4545', null, 'N');
replace into cdt_mve_transferencia (mve_transferencia_id, mve_transferencia_mve_id, mve_transferencia_chefe_equipe_destino_id, mve_transferencia_situacao, mve_transferencia_dt, mve_transferencia_ultimo_hodometro) values
  (27, 706, 2, 'S', '2026-01-01', null), (28, 707, 2, 'S', '2026-01-01', null), (29, 708, 2, 'S', '2026-01-01', null),
  (30, 802, 2, 'S', '2026-01-01', null);
replace into cdt_contrato_item (contrato_item_id, contrato_item_mve_id, contrato_item_projeto_id, contrato_item_forma_remuneracao_id, contrato_item_servico_executado_id, contrato_item_preco_unitario_produtivo, contrato_item_preco_unitario_improdutivo, contrato_item_dt_inicio, contrato_item_dt_final, contrato_item_garantia) values
  (1111, 706, 175, 4, null, 150.00, 75.00, '2026-01-01', '2027-12-31', 0.00),
  (1112, 706, 174, 4, null, 180.00, 90.00, '2026-01-01', '2027-12-31', 0.00),
  (1119, 706, 174, 4, 912, 200.00, 100.00, '2026-01-01', '2027-12-31', 0.00),
  (1113, 707, 175, 4, null, 150.00, 75.00, '2026-01-01', '2027-12-31', 0.00),
  (1114, 707, 52, 4, null, 120.00, 60.00, '2026-01-01', '2027-12-31', 0.00),
  (1115, 708, 175, 4, null, 150.00, 75.00, '2026-01-01', '2027-12-31', 0.00),
  (1116, 708, 999, 4, null, 160.00, 80.00, '2026-01-01', '2027-12-31', 0.00),
  (1117, 802, 175, 5, null, 2400.00, 0.00, '2026-01-01', '2027-12-31', 0.00),
  (1118, 802, 174, 5, null, 3000.00, 0.00, '2026-01-01', '2027-12-31', 0.00);
