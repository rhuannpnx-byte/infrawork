/**
 * Manifesto de cobertura do MCP. Junto com o `cobre` de cada ferramenta, diz como o MCP trata cada objeto do banco:
 *  - tabela: escrita por alguma ferramenta (cobre.tabelas) ou ignorada com motivo;
 *  - tabela/view: legível pela ferramenta `consultar` (LEGIVEIS) ou fora dela com motivo (NAO_LEGIVEIS);
 *  - RPC (função que não é de gatilho) e Edge Function: chamada por alguma ferramenta ou ignorada com motivo.
 *
 * O teste cobertura.test.ts lê as migrações e as Edge Functions e falha se algo novo não estiver aqui ou numa
 * ferramenta. Ao mudar o sistema: crie/ajuste a ferramenta (cobre) ou registre o motivo de ignorar.
 */

export const LEGIVEIS: string[] = [
  'acompanhamento_alerta',
  'acompanhamento_foto',
  'acompanhamento_producao',
  'acompanhamento_producao_material',
  'anexo',
  'calendario',
  'calendario_definicao',
  'comentario_item',
  'demanda',
  'demanda_item',
  'diario_obra_vinculo',
  'cpu',
  'cpu_item',
  'empresas',
  'encargos_sociais_regime',
  'equipe_jornada',
  'equipe_jornada_historico',
  'tarefa_execucao',
  'empresa_capacidade',
  'empresa_permissao',
  'empresa_marca',
  'encarregado',
  'equipe',
  'equipe_fiscal',
  'equipe_tarefa_prioridade',
  'fleet_obra',
  'fleet_sync_execucao',
  'frota_veiculo',
  'indireto_grupo',
  'indireto_insumo',
  'indireto_insumo_mes',
  'indireto_item',
  'integracao_de_para',
  'integracao_documento',
  'integracao_obra',
  'integracao_saida',
  'integracao_usuario',
  'item_orc_alocacao',
  'item_orcamentario',
  'memoria_calculo_item',
  'obra_contrato',
  'obra_demanda_tipo',
  'obra_diario',
  'obra_diario_administracao',
  'obra_diario_foto',
  'obra_equipamento',
  'obra_fleet_obra',
  'obra_frente',
  'obra_frente_recurso',
  'obra_frente_servico',
  'obra_permissoes',
  'obra_produtividade_mes',
  'obra_trecho',
  'obra_trecho_marco',
  'obra_trecho_memoria',
  'obras',
  'orcamento_aditivo',
  'orcamento_aditivo_item',
  'orcamento_planilha_inicial',
  'orcamento_reajuste',
  'orcamento_reajuste_grupo',
  'orcamento_reajuste_item',
  'planejamento',
  'planejamento_dependencia',
  'planejamento_efetivo_mes',
  'planejamento_lb_premissa',
  'planejamento_marco',
  'planejamento_recurso_limite',
  'planejamento_tarefa',
  'planejamento_tarefa_equipe',
  'planejamento_tarefa_indireto',
  'planejamento_tarefa_indireto_semana',
  'planejamento_tarefa_local',
  'planejamento_tarefa_perfil_dia',
  'planejamento_tarefa_perfil_semana',
  'planejamento_tarefa_wp',
  'profiles',
  'programacao_item',
  'programacao_semana',
  'recurso',
  'recurso_classe',
  'recurso_preco',
  'servico',
  'servico_cpu_link',
  'servico_dependencia',
  'servico_parametro',
  'transporte_local',
  'transporte_rota',
  'trecho_quantidade_celula',
  'trecho_quantidade_coluna',
  'trecho_quantidade_mapeamento',
  'trecho_quantidade_segmento',
  'trecho_quantidade_template',
  'trecho_quantidade_versao',
  'estoque_leitura',
  'estoque_movimento',
  'viagem',
  'viagem_ficha',
  'vw_acompanhamento_curva_s',
  'vw_acompanhamento_foto_enriquecida',
  'vw_acompanhamento_frente_kpis',
  'vw_acompanhamento_obra_resumo',
  'vw_acompanhamento_previsto_x_realizado',
  'vw_acompanhamento_producao_enriquecida',
  'vw_acompanhamento_produtividade_equipe',
  'vw_demanda_item',
  'vw_demanda_resumo',
  'vw_programacao_item_execucao',
  'vw_programacao_semana_resumo',
  'vw_obra_diario',
  'vw_obra_diario_foto',
  'vw_estoque_extrato',
  'vw_estoque_saldo',
  'vw_siga_pendencias',
  'vw_orcamento_consolidado',
  'vw_planejamento_tarefa_completa',
  'vw_receita_preco_inicial',
  'vw_recurso_com_preco',
  'vw_servico_consumo_material',
  'vw_servico_vivo'
]

/** Tabelas/views fora da `consultar`, com o motivo. */
export const NAO_LEGIVEIS: Record<string, string> = {
  campo_posicao:
    'posição dos aparelhos do app de campo (milhares de pontos por dia): fechada para leitura direta; a página Posições lê por posicoes_mapa',
  demanda_item_registro:
    'controle interno do envio do app (só app_uuid e item): não tem leitura para o usuário',
  estoque_ativo:
    'traz a tabela de arqueação do tanque (centenas de números por linha): os ativos são lidos por vw_estoque_saldo e a tabela, em resumo, pela ferramenta estoque',
  fleethub_config: 'credencial da FleetHub (só o status de conexão aparece pela ferramenta frota)',
  integracao:
    'conexão da empresa com um sistema externo (SIGA): a referência à credencial não é legível; a conexão é vista na tela Integrações',
  integracao_execucao:
    'histórico dos conectores: o diagnóstico traz a estrutura inteira do banco externo (milhares de linhas); visto na tela Integrações',
  integracao_login_tentativa:
    'tentativas de entrada pelo SIGA (limite por usuário e por origem): só o servidor lê',
  mcp_token: 'hash dos tokens pessoais (gerenciados no web)',
  orcamento_recalculo_pendente: 'fila interna de recálculo (sem acesso do usuário)',
  servicos_ordem_pendente:
    'fila interna: refaz a ordem dos serviços quando a EAP muda (sem acesso do usuário)',
  mcp_oauth_cliente: 'clientes OAuth do próprio MCP (infraestrutura de login)',
  mcp_oauth_codigo: 'códigos de autorização OAuth (infraestrutura de login)'
}

/** Tabelas que nenhuma ferramenta grava, com o motivo. */
export const TABELAS_IGNORADAS: Record<string, string> = {
  campo_posicao:
    'posição dos aparelhos: só o app de campo grava, por campo_sync_posicoes (a IA não informa posição de aparelho)',
  demanda_item_registro:
    'controle interno do envio do app (app_uuid já aplicado): só campo_sync_demanda grava; o atendimento passa pela ferramenta demandas',
  fleethub_config: 'credencial da FleetHub: só pela tela do web (nunca passa pela IA)',
  empresa_capacidade:
    'o que a empresa tem habilitado é o que foi contratado: só o suporte altera, na tela Integrações (a IA lê, não muda)',
  integracao:
    'credencial de sistema externo (SIGA): só pela tela Integrações (nunca passa pela IA)',
  integracao_execucao: 'gravada pelos conectores no servidor',
  integracao_login_tentativa: 'gravada pela função de entrada (siga-login) no servidor',
  mcp_token: 'tokens pessoais: criados e revogados só na tela do web',
  empresa_marca:
    'layout da empresa (cor, logo, ícone, nome): só o administrador, pela tela Gerencial › Layout, que prepara as imagens no navegador (a IA lê por consultar)',
  orcamento_recalculo_pendente: 'fila interna do banco (processada por recalcular_orcamento)',
  servicos_ordem_pendente:
    'fila interna do banco (processada no commit por servicos_ordem_recalcular)',
  mcp_oauth_cliente: 'registro dinâmico de clientes OAuth (servidor do MCP, /oauth/registrar)',
  mcp_oauth_codigo: 'códigos OAuth (tela de consentimento do web e /oauth/token)',
  equipe_fiscal:
    'PENDENTE da atualização do MCP desta rodada (organograma da conserva): vai para a ferramenta conserva',
  obra_frente_recurso:
    'PENDENTE da atualização do MCP desta rodada (organograma da conserva): vai para a ferramenta conserva',
  obra_diario_administracao:
    'PENDENTE da atualização do MCP desta rodada (composição do diário): vai para a ferramenta do diário',
  equipe_jornada:
    'a abertura de jornada: gravada só pelas funções — a equipe pelo app (campo_sync_jornada, com a selfie), o escritório e a IA por jornada_salvar e jornada_excluir (conserva.jornada_salvar e jornada_excluir); a IA lê por conserva.jornadas',
  equipe_jornada_historico:
    'o histórico da jornada: gravado pelo gatilho da própria jornada (cada abertura, correção, lançamento, edição e exclusão); a IA lê por consultar',
  tarefa_execucao:
    'a tarefa em andamento e o tempo de execução: gravada só pelas funções — a equipe pelo app (campo_sync_execucao: iniciar, pausar, retomar, finalizar), o escritório e a IA por execucao_ajustar e execucao_excluir (conserva.tempo_ajustar e tempo_excluir); a IA lê por conserva.tempos',
  equipe_tarefa_prioridade:
    'PENDENTE da atualização do MCP desta rodada (fila das equipes): a ordem da fila vai para a ferramenta da programação, por equipe_tarefas_ordenar'
}

/** RPCs que as ferramentas acionam por outro caminho (Edge Function ou módulo do web), com o caminho. */
export const RPCS_INDIRETAS: Record<string, string> = {
  importar_orcamento: 'Edge Function import-orcamento (orcamento_importar)',
  excluir_obra: 'Edge Function delete-obra (obras.excluir)',
  planejamento_gravar_calculo: 'mcp/lib/motor.ts (recalcularPlano)',
  obra_equipes_vivas: 'carregarPlanoEntrada do web, dentro do motor',
  minhas_permissoes:
    'mcp/contexto.ts (minhasPermissoes): quem_sou e a checagem do módulo antes de cada ferramenta',
  acompanhamento_alertas_sincronizar:
    'Edge Function acompanhamento-alertas-recalcular (alertas.recalcular)'
}

const RLS = 'auxiliar de RLS/permissão usada pelas políticas do banco'
const INTERNA = 'função interna do banco (chamada por gatilhos/outras funções)'
const CAMPO = 'API do app de campo; o MCP grava as mesmas tabelas pelas ferramentas próprias'

/** RPCs que nenhuma ferramenta chama, com o motivo. */
export const RPCS_IGNORADAS: Record<string, string> = {
  estoque_volume_na_tabela: INTERNA,
  consumo_unidade: INTERNA,
  consumo_converter: INTERNA,
  auth_role: RLS,
  auth_empresa_id: RLS,
  auth_engenheiro_id: RLS,
  obra_empresa: RLS,
  has_obra_permissao: RLS,
  pode_editar_orcamento: RLS,
  pode_editar_classes: INTERNA,
  recurso_classe_semear: INTERNA,
  pode_planejar_obra: RLS,
  pode_lancar_producao: RLS,
  pode_ver_acompanhamento: RLS,
  pode_ver_obra: RLS,
  pode_operar_obra: RLS,
  pode_gerir_acompanhamento: RLS,
  nivel_modulo: RLS,
  perfil_nivel: INTERNA,
  permissao_padrao: INTERNA,
  permissao_nivel_valido: INTERNA,
  recurso_obra: RLS,
  servico_obra: RLS,
  cpu_obra: RLS,
  planejamento_obra: RLS,
  tarefa_obra: RLS,
  acomp_producao_obra: RLS,
  calendario_obra: RLS,
  chamada_autorizada: 'checagem de permissão dentro das funções que o usuário chama',
  obras_permitidas: RLS,
  planos_permitidos: RLS,
  tarefas_permitidas: RLS,
  trechos_servico_total:
    'soma de um serviço nos trechos; a ferramenta usa trechos_servico_totais (todos de uma vez)',
  preco_vigente_recurso: INTERNA,
  fn_cpu_recalc: INTERNA,
  snapshot_orcamento_atual: INTERNA,
  norm_txt: INTERNA,
  imp_grupo_recurso: INTERNA,
  imp_definir_preco_vigente: INTERNA,
  get_or_create_indireto_resources: INTERNA,
  fn_item_orc_aloc_recalcular: INTERNA,
  fn_item_orc_aloc_sync_modo: INTERNA,
  servico_custo_unit: INTERNA,
  fn_orc_marcar_recalculo: INTERNA,
  servicos_ordem_recalcular:
    'interna: renumera a ordem dos serviços (EAP ou manual) no recálculo do orçamento; a IA usa agrupadores.reordenar/ordem_eap',
  codigo_natural:
    'auxiliar de ordenação (código em ordem natural) usada pelas funções da ordem dos serviços',
  taxas_valor:
    'auxiliar da conta das taxas (venda × % sobre a venda + custo × % sobre o custo) usada pelo recálculo e pela vw_orcamento_consolidado; a IA lê o resultado por orcamento_resumo',
  fn_indireto_recalc:
    'interna: refaz o total do indireto analítico (soma da grade) quando a grade ou o preço de um recurso muda',
  fn_indireto_meses_padrao:
    'interna: meses do plano, usados quando o indireto vira composição mês a mês sem o número de meses',
  fn_indireto_grade_assinatura:
    'interna: o que da composição mês a mês conta para a linha de base (lb_premissas_diff compara)',
  fn_indireto_efetivo:
    'interna: o efetivo do mês da obra (diretos do plano + linhas de pessoas); a IA lê por indiretos.efetivo',
  fn_indireto_efetivo_retrato:
    'interna: o efetivo guardado no item pelas linhas calculadas (indiretos.efetivo devolve "usado")',
  fn_indireto_regra_param:
    'interna: confere os parâmetros da regra da linha e completa os padrões (indireto_grade_salvar)',
  fn_indireto_regra_qtd:
    'interna: quantidade do mês da linha calculada pelo efetivo (refeição e por unidade)',
  fn_indireto_aplicar_regras:
    'interna: grava as quantidades das linhas calculadas (indireto_grade_salvar e indireto_efetivo_aplicar)',
  calendario_fingerprint: INTERNA,
  lb_capturar_premissas: 'chamada por planejamento_promover',
  obra_tem_aditivo: INTERNA,
  trecho_versao_atual: INTERNA,
  fn_trecho_assert_editavel: INTERNA,
  fn_semana_valida: INTERNA,
  fn_semana_tem_trabalho: INTERNA,
  servico_equipe_viva: 'usada pelas views e pela carga do motor',
  servico_dependencias_fingerprint: INTERNA,
  planejamento_tarefa_valores_vivos: 'usada pela view vw_planejamento_tarefa_completa',
  excluindo_obra: INTERNA,
  fn_locais_validar: INTERNA,
  fn_plano_assert_editavel: INTERNA,
  fn_tarefa_assert_editavel: INTERNA,
  fn_tarefa_trecho_principal: INTERNA,
  fn_tarefa_prefixo_nome: INTERNA,
  fn_tarefa_clonar: INTERNA,
  fn_valor_servico_em: INTERNA,
  fn_viagens_recompor: 'recompõe a produção das viagens (gatilho de viagem)',
  campo_painel_base: 'base de campo_painel',
  campo_assert: CAMPO,
  campo_assert_painel: CAMPO,
  campo_obras: CAMPO,
  campo_catalogo: CAMPO,
  campo_sync_producao: CAMPO,
  campo_registrar_foto: CAMPO,
  campo_eixos:
    'API do app de campo: o traçado reamostrado e os marcos de cada eixo, para o app dar o km pela posição do celular; a IA lê os marcos por trechos.marcos e o traçado em obra_trecho',
  fn_eixo_reamostrar:
    'interna: reamostra o traçado do local a cada 50 m para o app de campo (gatilho de obra_trecho)',
  fn_eixo_projecoes:
    'interna: projeta pontos no eixo do local (distância no traçado e afastamento); usada ao gravar os marcos',
  fn_eixo_projetar: 'interna: a distância no traçado do ponto do eixo mais perto de uma coordenada',
  fn_eixo_versao:
    'interna: a versão do eixo (traçado + marcos) que o catálogo do app e campo_eixos devolvem',
  fn_trecho_marcos_projetar:
    'interna: refaz a posição e a distância de todos os marcos do local quando o traçado ou a numeração muda',
  campo_demandas:
    'API do app de campo: os itens de demanda pendentes (e os encerrados há até 7 dias) com as fotos, para o apontador atender; a IA lê por demandas.itens e demandas.detalhe',
  campo_sync_demanda:
    'API do app de campo: atendimentos feitos no app (idempotentes pelo app_uuid); a IA atende por demandas.atender',
  fn_demanda_gravar:
    'interna: grava a demanda com os itens para demanda_salvar e demandas_importar (que conferem a permissão)',
  fn_demanda_foto_inserir:
    'interna: registra a foto de evidência ou de correção de um item (usada por demanda_salvar, demandas_importar, demanda_item_atender e demanda_foto_registrar)',
  fn_demanda_momento:
    'interna: converte a data informada (só a data vale o fim do dia no prazo e o começo na chegada, -03:00)',
  fn_demanda_proximo_numero:
    'interna: o número da demanda avulsa (ano e sequência da obra, AAAA-NNNN), dado por fn_demanda_gravar',
  fn_lados_rotulo:
    'interna: o nome dos lados de um item ("Sul e Norte"), usado pelas views e pelo diário',
  fn_lados_do_texto:
    'interna: os lados de um item a partir dos códigos ou dos nomes do local, usada por fn_demanda_gravar',
  fn_obra_tem_organograma:
    'interna: se a obra distribui o trabalho pelas equipes do organograma (exige equipe e serviço no item)',
  fn_trecho_posicao_km:
    'interna: a posição (metros internos) de um km na numeração do local, para os itens de demanda informados por km',
  campo_programacao:
    'API do app de campo: a programação da semana atual e da próxima com o executado, para a equipe ver o que fazer; a IA lê por programacao.detalhe e programacao.execucao',
  fn_posicao_para_km:
    'auxiliar das views da programação: converte a posição (metros internos) no km da numeração do local (só conta, não lê tabela)',
  fn_calendario_dias_trabalho:
    'interna: os dias de trabalho do calendário padrão da obra numa faixa de datas (usada por programacao_sugerir)',
  fn_programacao_segunda_msg:
    'interna: a mensagem de recusa da semana que não começa na segunda-feira (diz a segunda a usar)',
  fn_diario_numero:
    'interna: lê o número de um campo do diário de obra (número ou texto "1234,5") e recusa o inválido com o lugar dele (gatilho de obra_diario e diario_salvar)',
  fn_diario_num_texto:
    'interna: o número em texto com vírgula (km e quantidades da proposta do diário de obra)',
  fn_diario_hora_local:
    'interna: a hora (fuso -03:00) do GPS de um lançamento, para a proposta do clima do diário de obra',
  fn_diario_demandas:
    'interna: as demandas atendidas no dia, para diario_montar e o retrato da aprovação (não confere permissão; a IA lê por diario.montar e diario.detalhe)',
  fn_diario_retrato:
    'interna: o retrato do diário na aprovação (obra, contratos, demandas e quem aprovou), gravado pelo gatilho de obra_diario; a IA lê em diario.detalhe',
  fn_data_texto:
    'interna: lê a data informada em texto (AAAA-MM-DD ou DD/MM/AAAA) no diagrama da rodovia',
  registrar_acesso: 'presença no web (contagem de acessos)',
  registrar_presenca: 'presença no web (último visto)',
  diagnostico_cron: 'diagnóstico de administração do banco',
  fleethub_gravar_credencial: 'credencial da FleetHub: só pela tela do web',
  fleethub_credencial: 'credencial da FleetHub: só a Edge Function lê',
  fleethub_remover_credencial: 'credencial da FleetHub: só pela tela do web',
  integracao_gravar:
    'credencial de sistema externo (SIGA, sistema de diário de obra): só a Edge Function, depois de testar a conexão',
  integracao_remover:
    'credencial de sistema externo (SIGA, sistema de diário de obra): só pela tela Integrações',
  integracao_segredo:
    'credencial de sistema externo (SIGA, sistema de diário de obra): só a Edge Function lê',
  empresa_tem:
    'capacidade da empresa conferida por funções do banco e do servidor; a IA lê empresa_capacidade',
  siga_reaplicar:
    'chamada por siga_de_para_salvar (reaplica o de-para nos lançamentos que já vieram)',
  siga_aplicar_producao: 'lote lido do SIGA: só o conector (Edge Function siga) aplica',
  siga_usuario_gravar:
    'vínculo de usuário com o SIGA: só o conector grava (o nome e o login vêm do SIGA); a IA usa integracoes.vincular_usuario',
  siga_usuario_remover: 'só o conector chama (integracoes.vincular_usuario com externo_id nulo)',
  siga_usuario_permissoes:
    'interna: recalcula as obras de quem entra pelo SIGA a partir dos projetos liberados lá',
  siga_usuarios_conferir:
    'rodada automática do conector: quem continua ativo no SIGA e com quais projetos',
  siga_login_liberado: 'limite de tentativas da entrada pelo SIGA: só a função siga-login',
  siga_exige_usuario:
    'interna: a trava da produção confere se quem lança está ligado a um usuário ativo do SIGA com o projeto da obra',
  siga_exige_de_para:
    'interna: a trava da produção confere o de-para do serviço, da equipe, do encarregado e do local',
  siga_enfileirar:
    'interna: os gatilhos da produção e do material põem o lançamento na fila de saída',
  siga_saida_lote: 'fila de saída: só o conector (Edge Function siga) lê o lote a enviar',
  siga_saida_concluir:
    'fila de saída: só o conector (Edge Function siga) grava o resultado do envio',
  siga_documento_gravar:
    'registro das fichas de carreteiro e partes diárias: só o conector grava (Edge Function siga-campo; a siga também, quando a rodada de 10 minutos grava uma ficha de frota própria que esperava a parte diária); a IA lê por integracoes.documentos',
  siga_aplicar_viagens:
    'viagens do carreteiro lidas do SIGA que viram produção: só o conector (Edge Function siga) aplica, na leitura',
  siga_login_registrar: 'limite de tentativas da entrada pelo SIGA: só a função siga-login',
  mcp_token_criar: 'tokens pessoais: só pela tela do web',
  mcp_token_revogar: 'tokens pessoais: só pela tela do web',
  mcp_oauth_cliente_info: 'login OAuth: tela de consentimento do web',
  mcp_oauth_autorizar: 'login OAuth: tela de consentimento do web',
  empresa_slug_base: INTERNA,
  empresa_slug_livre: INTERNA,
  marca_atual:
    'layout da empresa de quem está logado: o web e o app de campo leem ao abrir para guardar no aparelho',
  marca_salvar:
    'grava o layout da empresa depois de a tela Gerencial › Layout enviar as imagens ao bucket: não passa pela IA',
  marca_remover:
    'volta ao layout padrão: só pela tela Gerencial › Layout (apaga as imagens no bucket)',
  fn_login_da_obra:
    'interna: confere o login do encarregado ou da equipe (gatilhos do organograma)',
  fn_login_equipes:
    'interna: as equipes que o login atende no app (organograma da conserva), usada pelas funções campo_*',
  fn_login_garante_acesso:
    'interna: dá a obra ao apontador que vira login de equipe ou encarregado (gatilhos do organograma)',
  conserva_equipe_salvar:
    'PENDENTE da atualização do MCP desta rodada (organograma da conserva, inclusive o grupo da equipe): vai para a ferramenta conserva',
  conserva_tipo_salvar:
    'PENDENTE da atualização do MCP desta rodada (organograma da conserva): vai para a ferramenta conserva',
  conserva_frente_recursos_salvar:
    'PENDENTE da atualização do MCP desta rodada (organograma da conserva): vai para a ferramenta conserva',
  fn_tipo_da_equipe:
    'interna: o tipo da equipe (ou do equipamento) que vira a frente da demanda e da programação (gatilhos)',
  fn_programacao_item_lacunas:
    'interna: os trechos que o item da programação não executou, por lado (usada por programacao_absorver)',
  programacao_absorver:
    'PENDENTE da atualização do MCP desta rodada (rotinas por equipe): vai para a ferramenta da programação',
  fn_programacao_item_previsto:
    'interna: a quantidade prevista do item da programação (extensão × lados, ou a área cadastrada em Locais e serviços); usada pelo gatilho do item e por programacao_item_prever',
  programacao_item_prever:
    'PENDENTE da atualização do MCP desta rodada (programação com serviço e quantidade): a prévia da quantidade prevista vai para a ferramenta da programação',
  programacao_item_reabrir:
    'PENDENTE da atualização do MCP desta rodada (programação com serviço e quantidade): desfazer o "concluído" da equipe vai para a ferramenta da programação',
  campo_sync_programacao:
    'API do app de campo: a equipe conclui o trecho programado pelo app (idempotente); a IA não conclui pela equipe',
  diario_administracao_salvar:
    'PENDENTE da atualização do MCP desta rodada (composição do diário): vai para a ferramenta do diário',
  fn_obra_registra_posicao:
    'interna: a obra de conserva da empresa com a posição dos aparelhos ligada; usada pelas funções da posição',
  campo_posicao_config:
    'API do app de campo: diz ao app se a obra registra a posição do aparelho e de quanto em quanto tempo',
  campo_sync_posicoes:
    'API do app de campo: o aparelho envia as posições guardadas (idempotente); a IA não informa posição de aparelho',
  posicoes_mapa:
    'PENDENTE da atualização do MCP desta rodada (posição dos aparelhos): a leitura das posições, das demandas e da programação do período vai para uma ferramenta da conserva',
  equipe_tarefas_ordenar:
    'PENDENTE da atualização do MCP desta rodada (fila das equipes): a ordem das tarefas de uma equipe no app vai para a ferramenta da programação',
  campo_jornada:
    'API do app de campo: as equipes da conta com o efetivo padrão e a jornada de hoje (a IA lê por conserva.jornadas)',
  campo_sync_jornada:
    'API do app de campo: a equipe abre ou corrige a jornada do dia com a selfie (idempotente); a IA não abre a jornada pela equipe',
  fn_jornada_gravar:
    'interna: grava uma jornada do lote de campo_sync_jornada (confere a conta, o dia e o efetivo)',
  fn_obra_jornada:
    'interna: a obra de conserva da empresa com a abertura de jornada ligada; usada pelas funções da jornada e por diario_montar',
  fn_equipe_padrao: 'interna: o efetivo padrão do tipo da equipe, para a jornada',
  fn_jornada_json: 'interna: a jornada como o app e o web a leem',
  fn_jornada_efetivo:
    'interna: valida e limpa o efetivo da jornada (a mesma regra para o app e para o escritório)',
  campo_execucoes:
    'API do app de campo: as tarefas em andamento das equipes da conta, para o "Em andamento" do app (a IA lê por conserva.tempos)',
  campo_sync_execucao:
    'API do app de campo: a equipe inicia, pausa, retoma e finaliza a tarefa (idempotente, o estado mais novo vale); a IA não cronometra pela equipe',
  fn_execucao_gravar:
    'interna: grava uma tarefa do lote de campo_sync_execucao (confere a conta, a equipe e a ordem dos horários)',
  fn_obra_execucao:
    'interna: a obra de conserva da empresa com a tarefa em andamento ligada; usada pelas funções da execução',
  fn_execucao_fim_expediente:
    'interna: a hora do fim do expediente (18:00), em que a tarefa aberta para de contar o tempo',
  fn_execucao_pausas: 'interna: valida e ordena as pausas de uma tarefa',
  fn_execucao_tempos:
    'interna: o tempo efetivo, o tempo parado e o número de pausas de uma tarefa (a mesma conta para o app, o web e o gatilho)',
  fn_execucao_json: 'interna: a tarefa em andamento como o app e o web a leem',
  fn_login_equipes_ver:
    'interna: o trabalho que o login vê no app (as equipes dele e os grupos delas, capacidade equipes_em_grupo), usada pelas funções campo_*'
}

/** Edge Functions que nenhuma ferramenta chama, com o motivo. */
export const FUNCOES_IGNORADAS: Record<string, string> = {
  me: 'perfil da sessão do web; o MCP usa quem_sou',
  marca:
    'layout da empresa pelo link (/e/<slug>) e o manifest do app de campo, sem sessão: é a tela de entrada e o ícone do celular, não operação de IA',
  'siga-campo':
    'Carreteiro (terceiro e frota própria) e Parte Diária do SIGA no app de campo (catálogos, os pacotes que o app guarda para lançar sem internet — carreteiro_pacote e parte_diaria_pacote —, conferência, envio com as regras do SIGA, incluído o equipamento de carga da viagem, e a consulta das fichas de frota própria que esperam a parte diária): são lançados pelo apontador no app; a IA lê os documentos por integracoes.documentos',
  'siga-login':
    'entrada do apontador no app de campo com o usuário e a senha do SIGA: não é operação de IA (e a senha nunca passa por ela)',
  'trocar-senha':
    'a própria senha (no lugar da provisória ou na troca): só na tela do próprio usuário, no web ou no app; a senha nunca passa pela IA'
}
