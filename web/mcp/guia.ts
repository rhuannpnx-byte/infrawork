/** Guia do domínio para a IA (recurso infrawork://guia). Atualize junto com as ferramentas. */
export const GUIA = `# InfraWork — guia para a IA

O InfraWork planeja e acompanha obras rodoviárias (terraplenagem, pavimentação, drenagem). Você age como o usuário
conectado: o banco aplica as permissões dele (papel, obras liberadas e o nível do perfil em cada módulo). Mensagens
de erro do banco explicam a regra violada — repasse-as ao usuário em vez de tentar contornar.

## Permissões por perfil (Gerencial › Permissões)
- Cada empresa define o nível do **engenheiro** e do **apoio** em cada módulo: Orçamento e Planejamento
  (nenhum | ver | editar), Acompanhamento (nenhum | ver | lancar | editar) e Gerencial (só o engenheiro: nenhum |
  equipe). Sem configuração vale o padrão: engenheiro edita os três e cuida da própria equipe; apoio vê Orçamento e
  Planejamento, lança no Acompanhamento e não entra no Gerencial. Administrador fica no máximo; cliente (vê o
  Acompanhamento) e apontador (lança pelo app) não se configuram.
- **quem_sou** devolve os níveis (permissoes). Módulo em "nenhum": as ferramentas dele recusam. Em "ver": só
  consulta; a gravação o banco recusa. "lancar": lança produção, viagens, fotos e o diário, e altera só o que lançou;
  "editar": altera tudo, programa a semana, cadastra demandas, aprova o diário e mede a conserva.
- Telas do Acompanhamento (programação, demandas, diário, medição e cadastros da conserva, estoque, transporte,
  vínculo com o SIGA) seguem o nível do Acompanhamento, não o do Planejamento ou do Orçamento. Equipes e
  encarregados aceitam o editor do Planejamento ou do Acompanhamento.
- "nenhum" não é sigilo: o Acompanhamento em R$ continua lendo valores do orçamento.
- Só o administrador da empresa (ou o geral) lê e muda a matriz: **usuarios** acao permissoes / permissoes_definir.
  O engenheiro com o Gerencial em "nenhum" não cria apoio nem apontador, não libera apontador na obra e não mexe na
  frota.
- Senha: a que você define ao criar (usuarios criar) ou redefinir (usuarios editar com senha) é provisória. No próximo
  acesso, no web ou no app, a pessoa cria a dela antes de qualquer tela (listar mostra trocar_senha=true enquanto
  isso). A troca da própria senha é só na tela do próprio usuário: você não troca a senha de quem está conectado.
  Quem entra no app com o usuário do SIGA não tem senha no InfraWork (troca no SIGA).

## Ordem para montar uma obra do zero
Para saber o que falta numa obra que já existe, use **obras.prontidao**: lista as etapas abaixo com a situação
(ok, pendente, aviso, opcional), o resumo e os itens pendentes (ex.: serviços sem composição, equipes sem encarregado,
locais de transporte sem estaca de acesso). Comece por ela antes de sugerir próximos passos ao usuário.

1. **obras.criar** (nome, código). Cria o calendário padrão.
2. **trechos.criar**: eixos (estaqueamento; posições em metros internos a partir do início) e áreas. Ajuste o comprimento
   ou importe a geometria (KML/KMZ ou coordenadas).
3. **recursos**: insumos com preço (MO, MVE, COMBUSTIVEL, MATERIAL, ADM). Importe em lote quando possível.
4. **composicoes**: serviço de custo + CPU (insumos × horas/consumo) e a produção diária da equipe.
5. **orcamento_importar**: a planilha de venda (etapas e receitas) e o agrupamento das receitas em serviços
   (agrupadores) com rateio (percentual, peso ou venda). Peça o modelo (acao "modelo") se o usuário tiver planilha.
6. **agrupadores.editar** com servico_id: liga cada serviço à composição. Serviço sem composição não tem custo,
   não entra no cronograma e não recebe produção.
7. **calendarios**, **equipes** (equipes e encarregados).
8. **planos.criar** → **quantidades_locais** (quanto de cada serviço em cada trecho/faixa) → **tarefas** (criar ou
   quantidades_locais.criar_tarefas) → **dependencias_marcos** → o cronograma é recalculado sozinho a cada mudança.
9. **planos.promover** trava o plano como linha de base (LB). A LB vigente é a régua do previsto.
10. Execução: **parametros_servico** (como cada serviço é lançado), **producao**, **transporte** (origens/destinos e
    DMT), **viagens** (fichas), **fotos**. Análises: **analises** (previsto × realizado, curva S, valor agregado,
    medição em xlsx, consumo de materiais e combustível).

Obra de conserva (contrato recorrente) segue outra ordem: obras.criar → obras.definir_modalidade → trechos (as
rodovias, com lados, traçado e marcos de km) → equipes → frota e conserva.equipamento_salvar → conserva
(contratos, serviços com a forma de medir, frentes e os serviços de cada uma) → producao → demandas (os tipos de
demanda do cliente e os pedidos com prazo) → programacao (a semana de cada frente, com o programado × executado) →
conserva.memoria_salvar (a área de cada km e lado), conserva.mapa, conserva.precos_salvar e as medições do contrato.
Contrato medido por disponibilidade (equipes à disposição com preço por mês): conserva.contrato_salvar com
forma_medicao "disponibilidade" → conserva.bm_importar (o boletim do cliente carrega itens, orçamento, presença e a
medição do mês) ou conserva.itens_medicao_salvar → presença do mês (presenca_preencher e presenca_salvar) → medição.

## Regras do domínio
- **Cadeia viva**: o custo de cada serviço do orçamento vem ao vivo da composição; mudar preço de recurso ou
  composição recalcula o orçamento no banco.
- **Lucro da obra** (o mesmo na página Lucratividade, no rodapé da planilha e no relatório): lucro = venda − custo
  da planilha − impostos da taxa vigente. O custo da planilha é o custo dos serviços (agrupadores) e já inclui o
  indireto ligado a um serviço (agrupador com indireto_id). **Só entra o indireto ligado à planilha**: o item de
  indireto sem ligação é só cadastro, não entra no custo nem no lucro; não some nem subtraia esse valor (nem quando
  ler indireto_item ou a vw_orcamento_consolidado pelo consultar). Para lucro e margem use **orcamento_resumo**
  (devolve lucro, margem_perc e, à parte, indireto_sem_ligacao); **indiretos.listar** marca cada item com
  ligado_a_planilha. Para o indireto passar a contar, ligue-o a um serviço (agrupadores.editar com indireto_id).
- **Travas**: com LB vigente o orçamento fica travado; depois do 1º aditivo a planilha de venda só muda por
  **aditivos**. Reajuste por índices em **reajustes** (12 meses da data-base e entre reajustes).
- **Modo do plano**: não se escolhe. Plano em edição = programação; plano travado (linha de base) = controle, em
  que a produção lançada vira executado e término previsto (cronograma, acao "controle"). Se a obra for terminar
  depois do planejado, o indireto contínuo é projetado até o término previsto ("indireto a mais") e o mês a mês
  soma, por mês de atraso da obra, o custo do último mês cheio da grade antes do mês do término planejado; o
  pontual e o parcelado não mudam.
- **Indireto** (valor fechado): três distribuições; o analítico tem a quarta, mês a mês (abaixo). *Contínuo* (administração, padrão): custo = valor unitário × períodos enquanto
  durarem as diretas (± folgas). Receita: a mesma lógica (R$ por período) ou no ritmo dos serviços diretos
  (receita_modo "percentual_dos_servicos"): em cada período, a receita orçada do indireto × faturamento direto do
  período ÷ faturamento direto total. *Pontual* (canteiro): uma tarefa com distribuicao "parcela" e
  parcela_percentual 1, nos primeiros ou últimos N dias úteis das diretas. *Parcelado* (mobilização/desmobilização):
  uma tarefa por parcela do mesmo item (ex.: 0,5 nos primeiros 30 dias e 0,5 nos últimos 30); custo e receita da
  parcela = percentual × valor total orçado do item, repartido por igual nos dias úteis; soma ≤ 100%.
- **Indireto analítico (composição mês a mês)**: no orçamento, o item de indireto tem dois modos. *Valor fechado*
  (padrão): o valor é informado. *Composição mês a mês* (indiretos.definir_modo com modo "analitico", ou já na
  criação): o item é uma lista de insumos do cadastro de recursos (qualquer grupo e unidade: engenheiro em mês,
  caminhonete em mês, diesel em litro), cada um com a quantidade de cada mês da obra. Mês 1 é o mês do início do
  plano em edição (sem ele, o da linha de base de referência); a tela e a planilha mostram o mês do calendário
  ("Mês 1 · nov/26"). indiretos.grade lê a composição e indiretos.grade_salvar grava, sempre com a versão lida
  (rev): se outra pessoa gravou antes, o banco recusa e é preciso ler de novo. Planilha: indiretos.modelo devolve o
  .xlsx da grade (o modelo já preenchido com a grade atual, que é também a exportação) e indiretos.importar lê o
  arquivo e devolve a prévia (erros por linha: linha repetida, mês além do último da grade, número inválido) antes
  de gravar com confirmar; o padrão substitui a grade inteira, e o custo unitário da planilha só vale para recurso
  novo (criar_recursos): o recurso que já existe usa o preço do cadastro. O custo vem do cadastro: custo do mês = soma de
  quantidade × preço vigente do recurso, arredondada em centavos; o total do item é a soma dos meses. O total é
  calculado pelo banco (não se informa nem se edita) e é refeito quando a grade muda ou quando o preço de um
  recurso da composição muda. Recurso sem preço conta zero: cadastre o preço em recursos. O serviço do orçamento
  ligado a um item analítico tem como custo o total da composição, sem multiplicar pela quantidade do serviço, e o
  item aceita um serviço só. Vale a trava do orçamento (com linha de base vigente a grade não muda). Mudar o modo
  é recusado se o item tem tarefa no plano em edição, porque o valor do item muda de sentido: por período no valor
  fechado, total na composição. No cronograma o item analítico tem a quarta distribuição, *mês a mês*
  (tarefas.indireta com indireto_config distribuicao "analitico", ou sem distribuicao: o banco escolhe pelo modo
  do item): uma tarefa só por item, sem periodicidade, folgas nem parcelas (só receita e taxas); as outras três valem
  só para o valor fechado, e o banco recusa as combinações erradas. Mês 1 = mês do calendário da data de início do
  plano (mudar o início muda o Mês 1). Custo do mês = round(Σ quantidade × preço, 2): o custo da tarefa é o total
  do item ao centavo. A barra vai do primeiro ao último mês com quantidade; receita "mesma lógica" = a venda orçada
  do item na proporção do custo de cada mês; "no ritmo dos serviços" como no contínuo. O cálculo grava o custo e a
  receita por semana (curva S, valor agregado e medição usam esse perfil; a medição do mês a mês = receita
  planejada das semanas do período ÷ receita total). cronograma.ler traz o custo e a receita de cada mês e os
  avisos (meses de serviço sem indireto planejado, insumo sem preço, grade vazia). A linha de base congela a
  composição e o preço; mudou a grade depois de promover, a linha de base não volta a ser vigente (restaure-a). Obra
  atrasada (controle): o atraso conta do término planejado das diretas ao previsto, em meses como no contínuo (o
  fim da grade não entra: o que ela tem depois do término é o planejado para depois da obra, não folga), e cada
  mês de atraso custa o mês de referência, o último com custo antes do mês do término planejado (o mês do término é
  parcial e concentra o encerramento) ("indireto a mais"; controle devolve mes_repetido = esse mês).
- **Rateio**: a receita pode ir para vários serviços; "compõe" diz se a quantidade dela forma a quantidade do serviço.
  Receita agrupada não pode ser excluída sem remover a alocação.
- **Cronograma (motor do ApeX/DynaRoad)**: duração = quantidade ÷ (produção da composição × coef_producao × nº de
  equipes). Arrastar o término muda o nº de equipes, nunca o coeficiente. "Não antes de" (restricao_inicio) só alerta;
  para fixar o início use asap=false + inicio_em (ou cronograma.comando "inicio"). Promover a LB exige o cálculo em
  dia (as ferramentas recalculam sozinhas; em lote passe recalcular=false e chame cronograma.calcular no fim).
- **Previsto**: vem do perfil semanal da LB vigente (planejamento_tarefa_perfil_semana).
- **Produção**: sem data futura; serviço lançado por viagens não aceita produção manual (a produção vem das fichas,
  uma por dia/serviço/local/equipe/encarregado — equipe e encarregado vêm da ficha); serviço com exige_local pede
  trecho e faixa.
- **Forma de medir** (parametros_servico.modo_medicao; vale para qualquer obra): *quantidade* (padrão) = a
  quantidade é digitada, como sempre. Nas demais o banco calcula a quantidade pelas medidas e ignora a que for
  enviada, então app, web e MCP dão o mesmo número: *extensao* = |posição final − posição inicial| × fator;
  *extensao_largura* = extensão × largura × fator; *dimensoes* = comprimento × largura × espessura × fator (pede
  também a posição inicial; sem a final, ela é a inicial + o comprimento); *contagem* = quantidade digitada, com
  posição e lado. As medidas são em metros (comprimento e largura com 3 casas, espessura com 4) e a quantidade sai
  com 4 casas. medida_fator leva metros, m² ou m³ à unidade do serviço: hectare 0,0001; km 0,001; tonelada de massa
  asfáltica 2,4 (pergunte a densidade ao usuário, não presuma). Extensão e dimensões só em local do tipo eixo.
  pede_lado e pede_faixa são cobrados pelo banco; pede_chuva e pede_gps dizem o que o formulário do app pede.
- **Lados do local**: trechos.editar com lado_rotulos dá nome aos lados do eixo (LD direito, CC canteiro central,
  LE esquerdo: {"LD":"Sul","LE":"Norte"}). O lançamento leva um lado só (LD, CC ou LE) e o local tem de ter esse
  lado: serviço feito nos dois lados são dois lançamentos, e larguras diferentes no mesmo lado também são
  lançamentos separados. listar devolve lado e lado_rotulo.
- **Obra de conserva** (contrato recorrente de manutenção de rodovia): obras.definir_modalidade "conserva" (só god
  e adm; a empresa precisa da capacidade conserva em empresa_capacidade). Não tem planilha de venda com
  composição, cronograma nem linha de base; obras.prontidao responde com as etapas dela. Cadastro pela ferramenta
  **conserva**: contratos (a obra pode ter mais de um), frentes de serviço (cada uma com o layout da aba na
  planilha de produção e o executor: equipe ou equipamento), os serviços de cada frente, o serviço lançável
  (servico_salvar cria o serviço do orçamento sem composição já com a forma de medir; preço de venda não entra) e
  os equipamentos da obra (veículo da frota com o apelido do campo, ex. "TP 01", e a equipe dele). No lançamento
  (producao): frente_id é exigida quando o serviço está em mais de uma frente ativa (numa só, o banco preenche);
  frente com executor equipamento exige equipamento_id (na importação, origem importacao, a equipe vale no lugar:
  o histórico anterior foi lançado por equipe); sem equipe informada vale a do equipamento. O app de campo
  calcula o km pela posição do celular com o traçado do eixo (trechos.geometria) e os marcos de km
  (trechos.marcos_salvar, [{km, lat, lng}]); o lançamento guarda a posição do celular e gps_desvio_m é a maior
  diferença, em metros, entre o km lançado e o km pelo celular (null = lançado sem GPS): mais de 300 m merece
  conferência. Planilha de produção do contrato ("Produção diária <obra> contrato <número>"), uma aba por frente:
  conserva.planilha_exportar gera o arquivo do contrato com as colunas, fórmulas e totais do layout de cada frente;
  conserva.planilha_importar lê a planilha de produção (prévia sem confirmar: associações sugeridas, totais da
  planilha × recalculados e os problemas de cada linha, como km em texto, data só na primeira linha do dia, ano
  errado, equipe sem padrão e fórmula errada da planilha). Serviço por contagem numa aba de extensão (poda numa
  aba de limpeza de drenagem): a exportação põe a quantidade digitada na coluna de produção da linha e a
  importação a lê de volta; sem número digitado ali (só a fórmula do km), conta 1 por linha. O total da aba
  continua em km. Um lançamento por lado: "NORTE/SUL" vira dois. O
  InfraWork recalcula as quantidades pelas medidas e não copia o total da planilha; mostre ao usuário as
  diferenças antes de confirmar. Desfaz com producao.desfazer_importacao.
- **Demandas do cliente** (ferramenta demandas; vale para qualquer obra, a prontidão cobra só na conserva): pedido
  formal com prazo (o termo de ocorrência do fiscal, o levantamento de pontos a corrigir, o pedido do centro de
  operação). Nada por cliente: cada obra tem os seus tipos (demandas.tipos_salvar: nome curto, ex. "TRO", e o prazo
  padrão em horas). A demanda tem tipo, número (único por tipo na obra), quem enviou, a chegada e o prazo; cada item
  diz onde (local, lado, km — km_inicial/km_final na unidade do local, que o banco converte; sem local, o texto
  como veio em local_texto, lado_texto e km_texto), o quê (elemento, ação, detalhe) e pode ter prazo próprio.
  **Prazo efetivo do item** = o do item; sem ele, o da demanda; sem ele, a chegada + o prazo padrão do tipo. Prazo
  informado só com a data vale até o fim do dia (23:59:59, -03:00); a chegada só com a data vale do começo do dia.
  **Situação do item**: aberto → em_atendimento → atendido, ou cancelado (só o editor do Acompanhamento cancela e
  reabre o cancelado). O banco grava quando e quem na mudança; reabrir (demandas.reabrir) limpa os dois. Foto de correção
  num item aberto o põe em atendimento. **Situação da demanda** (derivada): sem pendentes = atendida (ou cancelada,
  se todos foram cancelados); pendentes com algum atendido ou em atendimento = em_atendimento; senão aberta. O prazo
  da demanda é o menor entre os itens pendentes; vencido = antes de agora, vencendo = nas próximas 6 h. Atender
  (demandas.atender): obs, a foto de correção (foto_base64) e o lançamento feito para atender (producao_id: o
  lançamento passa a mostrar demanda_tipo e demanda_numero em producao.listar). A importação (demandas.importar)
  recebe o lote já lido da planilha do cliente, mostra a prévia e grava tudo ou nada num lote (importacao_id);
  demanda que já existe recusa o lote, ou fica de fora com existentes "ignorar". demandas.desfazer_importacao
  exclui o lote se nenhum item foi atendido ou mexido depois. Fotos: a evidência (a foto do pedido) não aparece na
  galeria nem conta no total e na cobertura de fotos da obra; a correção sim. O apontador vê e atende no app; o
  cliente da obra não lê as demandas. Planilha do fiscal (o web lê e o MCP recebe já lida): uma aba por equipe (o
  grupo do item), uma linha por item, o "Nº" agrupa os itens (o mesmo número em abas diferentes é uma demanda só),
  SENTIDO LESTE/SUL = LD, OESTE/NORTE = LE, CC/CANTEIRO = CC e "NÃO CONSTA" fica sem lado (o texto em lado_texto),
  DATA LIMITE = prazo do item, TIPO e DIMENSÃO vão para extras e detalhe. Item que já veio com a foto de correção
  entra atendido na chegada da demanda, com a observação "Atendido antes da importação". A resposta ao cliente
  (demandas.resposta_xlsx) devolve a planilha nesse layout, com as fotos de evidência e de correção nas células e
  SITUAÇÃO e ATENDIDO EM no fim.
- **Programação semanal** (ferramenta programacao; feita sobre as frentes da obra): o que cada frente vai fazer na
  semana, o cronograma que vai ao centro de operação do cliente para ele avisar a sinalização. É indicativa: demanda
  urgente muda a semana. A semana começa na segunda-feira (outro dia é recusado com a segunda a usar) e é única por
  obra; rascunho → enviada (programacao.enviar exige itens; o banco grava quando e quem) → reabrir volta a rascunho
  (enviada_em fica com o último envio). Semana enviada é travada: itens, início e observação só mudam depois de
  reabrir, e ela não é excluída. Cada item: frente; executor coerente com a frente (frente por equipamento recebe o
  equipamento_id, e a equipe vem dele; frente por equipe recebe a equipe_id; sem executor = a frente toda); local;
  lados (ao menos um quando o local tem lados; aceita o código ou o nome do lado no local, "Sul"); km_inicial e
  km_final na unidade do local na ordem do trabalho (km 393,6 → 385 é o sentido decrescente; sem o final = um
  ponto); dias (1 = segunda … 7 = domingo; vazio = a semana toda); área (padrão "Conservação"), interdição e
  observação; e o item de demanda que ele atende (sem local, o banco copia da demanda o local, o km e o lado).
  **Executado** (programacao.execucao): lançamentos de produção da semana (de segunda a domingo, qualquer dia) da
  mesma frente, do mesmo executor quando o item tem, no mesmo local, no lado do item (lançamento sem lado vale para
  todos) e dentro da faixa do item. Em frente de extensão (roçada, limpeza, herbicida, cerca a cerca): programado =
  extensão × nº de lados; executado = soma, por lado, da união das faixas lançadas recortadas à do item (o mesmo
  trecho lançado duas vezes conta uma); % = executado ÷ programado. Nas frentes por contagem, dimensões ou ponto (e
  no item num ponto), o executado é o número de lançamentos na faixa. **Sugestão** (programacao.sugerir, não grava):
  por executor que lançou na frente nos últimos 60 dias, onde parou (o último lançamento de cada local e lado dos
  dois últimos dias dele), o sentido (comparado com o dia anterior em que trabalhou perto, até o dobro da média e
  no mínimo 2 km; sem ele, o GPS do último lançamento; sem ele, km crescente) e a produção média diária (a união das
  faixas de cada dia nas 2 semanas antes da semana, até hoje, na média dos dias trabalhados); proposta = a partir de
  onde parou, no mesmo sentido, média × dias de trabalho da semana no calendário padrão da obra, sem passar do fim do
  local). Sem proposta, vem o motivo (sem produção recente, frente por ponto, semana sem dia de trabalho, fim do
  local). Mostre as propostas ao usuário e grave só as que ele aceitar (programacao.salvar com os itens). O apontador
  vê a semana atual e a próxima no app; o cliente da obra não lê a programação. A planilha que vai ao centro de
  operação (programacao.planilha_xlsx) tem o título com a semana e uma seção por frente com RODOVIA (o número do
  local), KM INICIAL e KM FINAL na ordem do trabalho, SENTIDO (os nomes dos lados), ÁREA, INTERDIÇÃO e OBS. (a
  observação, a demanda ligada e os dias quando não é a semana toda), com o executor na coluna da esquerda. Marcar
  como enviada (programacao.enviar) não manda nada ao cliente: só trava a semana e registra quem e quando; a
  planilha segue pelo canal de sempre.
- **Diário de obra** (ferramenta diario; o relatório diário, "RDO"; vale para qualquer obra): um por obra e dia, com
  clima por período (manhã, tarde, noite: bom, nublado, chuva ou impraticável), índice de chuva em mm, expediente,
  efetivo (função e número de pessoas), equipamentos (descrição, apelido, quantidade, horas), atividades,
  ocorrências, comentários e as fotos escolhidas com legenda (da obra: de produção ou de correção de demanda; nunca a
  evidência que veio do cliente; até 300). **Montar** (diario.montar, não grava) dá a proposta do dia: as atividades
  agrupadas por frente, serviço, local, lado e unidade — a quantidade na unidade do serviço (unidades diferentes nunca
  se somam) e as faixas de km juntadas ("190,4 a 191,2; 195 a 196") —, o clima pela chuva marcada nos lançamentos (na
  hora do GPS; sem hora, manhã e tarde), os equipamentos e as equipes com lançamento, as demandas atendidas no dia e as
  fotos candidatas (tiradas no dia, ligadas a um lançamento do dia ou de correção de item atendido no dia) com a
  legenda sugerida. O efetivo e o expediente vêm do último diário; sem ele, as equipes do dia (quantidade a informar)
  e o calendário padrão da obra. Mostre a proposta, ajuste com o usuário (o número de pessoas não existe no sistema:
  pergunte) e grave com diario.salvar (rascunho; "fotos" troca a lista inteira; todas as fotos do dia vão no diário,
  até 300, salvo as que o usuário tirar — como na tela, que já monta o diário com todas). Aprovar trava conteúdo e fotos (o
  banco grava quem e quando e o retrato — obra, contratos das frentes do dia, demandas atendidas e quem aprovou —, de
  onde sai o PDF do aprovado para todos, sem mudar depois); reabrir volta a rascunho (o retrato fica até a próxima
  aprovação). Diário aprovado não é excluído. O cliente da obra lê só os
  aprovados. Montar é de quem lança; salvar, aprovar e reabrir, do editor do Acompanhamento. O PDF do diário (um dia
  ou o período, com sumário) sai do web, em Acompanhamento › Conserva › Diário (a tela abre também na obra que já
  tem diário; o cliente da obra baixa ali o PDF dos aprovados). Empresa com a capacidade diario_obra tem o conector do sistema externo de diário de obra (diariodeobra.app):
  a conta de lá (e-mail e senha) é conectada só na tela Gerencial › Integrações e pode acessar mais de uma empresa
  lá (diario.empresas); a obra é ligada a uma obra em andamento de uma empresa de lá (diario.obras →
  diario.vincular com externo_empresa_id e externo_obra_id; a mesma obra de lá não fica em duas obras daqui) e os
  relatórios de lá podem ser conferidos (diario.relatorios). **Prévia** (diario.previa, não grava): o relatório do
  dia como vai lá, com as seções de lá — horário de trabalho, condição climática por período (Claro, Nublado ou
  Chuvoso; Praticável ou Impraticável), mão de obra, equipamentos ("Modelo (PREFIXO)"), atividades (Em andamento;
  as demandas atendidas como Concluída), ocorrências, comentários e as fotos com legenda —, o que ainda não existe
  no cadastro de lá (o envio cria), as seções que o modelo de relatório da obra de lá não tem, o relatório que já
  existe lá no dia e os avisos. Do diário salvo; sem ele, da proposta dos lançamentos (com todas as fotos do dia).
  Foto do dia que não está no diário salvo (tirada ou sincronizada depois, ou tirada dele) NÃO vai: a prévia lista
  em fotos_fora; avise o usuário e, se ele quiser, inclua com diario.salvar (as fotos do diário + estas; o aprovado
  é reaberto antes e aprovado depois). **Envio** (diario.enviar):
  mostre a prévia e só grave com o ok do usuário (sem confirmar a ferramenta devolve a prévia e não grava nada); o
  diário precisa estar aprovado, ou aprovar: true salva a proposta (se o dia ainda não tem diário) e aprova antes,
  com as regras do banco. O envio cria o relatório do dia lá, o que falta no cadastro, as atividades, as
  ocorrências, os comentários e as fotos, e preenche horário, clima, mão de obra e equipamentos; reenviar atualiza o
  mesmo relatório (o que o envio anterior criou é trocado, sem duplicar). As fotos sobem uma a uma e, quando são
  muitas, em rodadas (a função tem tempo limitado): a ferramenta continua sozinha até subir todas e a resposta diz
  fotos_enviadas, fotos_pendentes (o que ficou para enviar de novo) e fotos_sem_arquivo. Se o dia já tem relatório lá feito por
  outro caminho, a resposta é enviado=false com codigo RELATORIO_EXISTENTE: pergunte ao usuário e repita com
  existente "usar" (completa esse) ou "novo" (cria outro). Falha no meio deixa lá o que já foi gravado e fica na
  última tentativa do diário: reenviar completa. Cada envio fica no histórico da integração. No web, a tela é
  Acompanhamento › Conserva › Envio ao diário.
- **Mapa da rodovia** (conserva.memoria*, conserva.mapa; vale para qualquer obra com frentes): a *memória de
  quantidades* é a área (m²) de cada faixa de km em cada lado do local — a área roçável que as abas de memória da
  planilha do cliente dão por km (canteiro, norte, sul). memoria_salvar recebe um km por linha (km = a faixa até o km
  seguinte; ou km_inicial/km_final, ou a posição), o lado pelo código ou pelo nome no local, e a área (ou a largura:
  área = extensão × largura); faixas do mesmo local, lado e serviço não se cruzam e área zero não é gravada. Sem
  serviço é a memória geral do local (a que o mapa usa); com serviço, a de um serviço com área própria (cerca a
  cerca). substituir (padrão) troca a memória do local nos serviços que vieram. A **meta diária** fica na frente, por
  lado (frente_salvar meta_diaria {"LD":960,"CC":5694,"LE":1248}), na unidade da forma de medir (m² na área, m na
  extensão). O **mapa** divide o local em faixas de 1.000, 500 ou 200 m alinhadas à numeração (km 164–165; local que
  começa no km 189,5: a primeira vai até o 190) e dá, por faixa e lado: o executado = a união das faixas lançadas no
  período (o mesmo trecho lançado duas vezes conta uma; com mais de uma frente no filtro — mecanizada + manual — a
  cobertura é a união das duas: o "serviço acabado"), a área da memória e a área dela coberta, o % coberto (sem memória
  na faixa, pela extensão), a última execução (olha o período todo, mesmo com ciclo), os lançamentos e a quantidade de
  cada unidade repartida pela extensão (o ponto vai inteiro para a faixa em que cai) — nunca some unidades
  diferentes. A largura lançada não entra na cobertura. ciclo_dias = só a última passada (os lançamentos dos últimos N
  dias até "ate"). Por lado vêm os totais, a meta das frentes do filtro e os dias para completar (o que falta ÷ meta).
  Lançamento sem frente (o que veio do SIGA) conta na frente única do serviço; sem lado, no grupo "sem lado". Para a
  **reincidência dos remendos**, filtre a frente dos remendos e use ordem_faixas "lancamentos": os km com mais
  lançamentos e toneladas. Em local longo, recorte com km_inicial/km_final ou peça faixas "com_lancamento".
- **Preços e medição do contrato** (conserva.precos*, conserva.medicao*): preço unitário por serviço no contrato com
  vigência (vazia = desde sempre; único por serviço e vigência; maior que zero). Na medição cada lançamento usa o preço
  vigente na data dele (o de maior vigência até a data). Os lançamentos do contrato são os das frentes dele (sem frente,
  os do serviço cujas frentes são todas do contrato), dentro da vigência do contrato; quantidade = a do lançamento na
  unidade do serviço. conserva.medicao (não grava) dá, por serviço: quantidade, lançamentos e valor do período (com as
  faixas de preço usadas), o anterior (tudo antes do período), o acumulado (anterior + período) e o aviso: sem_preco
  (nenhum preço ativo) ou lancamentos_sem_preco (lançamento antes da primeira vigência) — a quantidade aparece, o valor
  não; só os valores (R$) somam entre serviços. A medição gravada tem número sequencial por contrato, período que não
  cruza o de outra do mesmo contrato e é aberta ou fechada. medicao_salvar sem periodo_inicio começa no dia seguinte à
  última. **Fechar** (medicao_fechar, mostre a prévia antes) exige o período terminado e nenhuma medição aberta do
  contrato antes dela; grava o retrato (itens, totais, contrato) e **trava**: incluir, alterar (até a observação) ou
  excluir lançamento do contrato com data no período é recusado, assim como mudar o preço que ela usou, excluir ou
  trocar o contrato de uma frente com lançamento nela, mudar a vigência do contrato de modo que mude o que entrou e
  excluir o contrato. A leitura automática do SIGA não é recusada: a medição fica "alterada depois do fechamento"
  (alterada_em e a lista do que mudou). **Reabrir** (só a última fechada do contrato) destrava; fechar de novo refaz o
  retrato e limpa a marca. Lê preços e medição a equipe interna da obra (não o apontador); o cliente da obra vê só as
  medições fechadas. Preços, medição e memória são gravados pelo editor do Acompanhamento. O
  **boletim de medição** em planilha sai por conserva.medicao_xlsx (aba Boletim + uma aba de memória por serviço com os
  lançamentos do período, o preço da data e o valor; a fechada sai do retrato) — o mesmo arquivo de Conserva › Medição
  no web, onde também sai o PDF. No web: Conserva › Mapa da rodovia (o mapa, os pontos com mais repetição e os itens
  de demanda pendentes agrupados pela distância), Conserva › Medição e, no Cadastro, os preços, a memória e a meta.
- **Medição por disponibilidade** (obra_contrato.forma_medicao = "disponibilidade"; a padrão é "producao", a regra
  acima). É uma capacidade da empresa (conserva_disponibilidade, ligada pelo suporte; a IA não liga): sem ela o
  contrato não vira "por disponibilidade" e o painel do contrato, o medido no Início e o menu sem as telas do plano não
  aparecem. O contrato é uma planilha de grupos (equipes) com itens (pessoa, equipamento, kit) de preço por mês, com até
  6 casas (o exato do contrato; o orçamento da obra guarda a receita com 2 casas e o contratado segue os aditivos da
  receita). **Presença** (contrato_presenca): quantos do item estavam à disposição em cada dia; o peso do dia é 1 no dia
  útil, peso_sabado (1,5), peso_domingo (2) e peso_feriado (2) do contrato (sábado e domingo pelo dia da semana;
  feriado = dia de semana sem trabalho no calendário da obra); peso próprio do dia na linha vence o do dia ("2 × 1,54").
  **Quantidade do período** = Σ presença × peso ÷ dias úteis do período (segunda a sexta de trabalho; medicao_salvar
  com dias_uteis substitui quando o cliente contar outro número); item por quantidade (modo "quantidade", km ou un) soma a
  presença do período sem peso. Valor = quantidade × preço exato. Anterior = acumulado_inicial (o medido antes do
  sistema) + medições fechadas. **Extras**: grupos extra (equipes à parte, sem contratado) na mesma regra, e materiais
  (contrato_material: custo × (1 + bdi_materiais)); entram como EXTRA, fora do valor do contrato. Rateios: por projeto
  (a apropriação de cada grupo) e por município (obra_contrato_rateio: percentual fixo, ou produção = a parte de cada
  município é a proporção dos dias com lançamento no intervalo de km do local; o boletim importado pode trazer o rateio
  informado da medição, que prevalece). Avisos (não bloqueiam): item ou contrato acima do contratado, medição depois do
  fim da vigência. Numeração: a primeira medição do contrato no sistema recebe medicao_numero_inicial (continua a do
  cliente). Fechar trava a presença e os materiais do período e, nos itens do contrato, o preço, o modo e o
  medido antes do sistema (preço novo entra por reajuste ou aditivo no orçamento, ou reabra a medição). conserva.bm_importar lê o
  boletim do cliente (Planilha, Memoria, Memoria extras, MATERIAIS, RATEIO): mostre a prévia (totais lidos × do
  arquivo, avisos) antes de confirmar; acumulado_inicial só no primeiro boletim lançado. conserva.painel dá o painel dos
  contratos (o Dashboard da obra de conserva no web): contratado, medido, saldo, prazo decorrido, média mensal e quantos
  meses o saldo dura, a série das medições, a prévia do mês com a disponibilidade por grupo (medido nos dias úteis ÷
  equipe completa), extras, a produção das equipes ligadas aos grupos (equipe_id) e os alertas. Com a capacidade, na
  obra de conserva o menu esconde cronograma, curva S, valor agregado e previsto e realizado.
- **Estoque** (ferramenta estoque): tanques de material betuminoso ou de combustível e depósitos da obra, cada um
  num ponto do mapa. Combustível (recurso do grupo COMBUSTIVEL) só em tanque; o depósito guarda material.
  O saldo do tanque é em litros; o do depósito, na unidade do material. A leitura que ajusta é o ponto de partida:
  saldo = quantidade dessa leitura + entradas − saídas depois dela. A diferença de cada leitura (medido − o que os
  movimentos davam) é calculada, nunca lançada: não crie "ajuste" como entrada ou saída. A primeira leitura dá o
  saldo inicial. No tanque, a leitura é o número da régua (leitura_cm) e o banco converte em litros pela tabela de
  arqueação, calculada das medidas internas. Nota em toneladas: lance a entrada com unidade "t" e a densidade.
  O estoque não baixa sozinho pela produção nem pelas viagens.
- **Consumo de materiais e combustível** (analises, acao consumo_materiais; bloco "Materiais e combustível" do
  dashboard): para o material dos serviços com controle de material (parametros_servico), compara no período o que o
  produzido pede pela composição, o material lançado na produção e as saídas do estoque daquele material. Produzido =
  quantidade × fator de conversão; composição = as vinculadas ao serviço (fator e operação) ou a vigente; por unidade,
  a conta do custo: material = consumo por unidade ou quantidade ÷ produção diária; combustível = litros por dia do
  item (a quantidade informada nele ou Σ equipamentos quantidade × L/h × horas/dia × índice) ÷ produção diária. A
  saída do estoque não diz o serviço: a comparação com o estoque é por material, e os serviços que consomem o material
  pela composição sem controlá-lo aparecem como "outros serviços". Tudo na unidade do recurso (t↔kg, m³↔L; litros do
  tanque viram massa pela densidade do movimento ou do tanque; sem densidade, a saída fica à parte). Combustível: as
  composições de todos os serviços produzidos × as saídas dos tanques de combustível (que incluem apoio e
  administração). Diferença acima de 5% pede atenção; acima de 10%, alerta.
- **Meta de produção**: a meta é a produção diária da composição do serviço (vw_servico_vivo), de UMA equipe por
  dia. Com várias equipes, a meta do dia = meta × equipes que produziram naquele dia (produção sem equipe conta uma);
  a do período soma os dias com produção. Desvio à meta = produzido ÷ meta − 1. Cor: verde de 90% a 110% da meta,
  âmbar de 70% a 130%, vermelho fora (bem acima também chama atenção: a composição pode estar fora da realidade).
  analises.painel traz a meta em producao.servicos[id].meta. Meta nunca é o ritmo do plano: o que a linha de base
  pede é o **plano** (ou previsto).
- **Painel do serviço** (analises, acao servicos; a mesma conta no web, no app e aqui, sobre
  acompanhamento_series): a análise é de UM serviço; vários serviços aparecem como lista com os mesmos sinais.
  - **Dia elegível**: dia em que a linha de base programa o serviço; dia com produção; ou, depois do fim previsto e
    com o serviço incompleto, dia útil do calendário padrão. Quebra prevista não é elegível. Hoje só conta depois do
    lançamento; depois de concluído, só os dias com produção.
  - **Média de 15 dias**: realizado nos últimos 15 dias elegíveis ÷ esses dias (dia parado conta zero).
  - **Atraso previsto** = fim projetado − fim do plano, em dias corridos (positivo é atraso). O fim projetado consome
    o saldo no ritmo da média, andando pelos dias elegíveis futuros (começou antes do início previsto: dias úteis até
    lá). Ao lado, a variação contra a mesma conta 15 dias elegíveis atrás. Sem produção nos 15 dias: "parado" (ou
    "não começou"), sem data inventada. A Situação (atrasado, em risco, no prazo) é outra regra, pela posição
    acumulada.
  - **Pares real | previsto**: Acumulado (até o fim do período) e Período. **Produtividade** = realizado ÷
    equipes-dia, contra a meta.
  - **Do plano ao real** (o período, em quantidade, sempre fecha): Plano → Dia parado (plano de dia sem produção) →
    Já concluído (plano depois da conclusão) → Dia a mais (produção em dia sem plano) → Equipe a mais/a menos (equipes que trabalharam × equipes do plano no
    dia, o pico de equipes simultâneas) → Plano acima/abaixo da meta (coeficiente, dia parcial) → Meta das equipes →
    Rendimento (real − meta × equipes) → Real. Sem meta, a régua é o plano por equipe.
  - **Rendimento por equipe ou encarregado** (acao performance, com servico_id e por): cada equipe que trabalhou no
    dia tem a meta de uma equipe; o encarregado leva a parte proporcional ao que lançou com ela no dia. A soma fecha
    com o degrau Rendimento.
  No app, a Produção diária e o Serviço são o mesmo painel; no web, Previsto e realizado, Dashboard e Performance.
- **Encarregado**: com a equipe informada e sem encarregado, o banco grava o encarregado da equipe (produção e
  ficha de viagens). Informe o encarregado só quando for outro. A obra pode desligar o apontamento do encarregado
  (equipes, acao "apontar_encarregado", aponta false): o app de campo passa a pedir só a equipe no lançamento, e a
  prontidão da obra deixa de avisar sobre equipe sem encarregado.
- **Viagens**: origem e destino obrigatórios. DMT = acesso da origem + |estaca de carga − estaca de descarga| +
  acesso do destino, pelo eixo do mesmo trecho. Pista e empréstimo entram com a estaca da viagem (estaca_carga_m /
  estaca_descarga_m), sem acesso: o empréstimo não tem cadastro de cada caixa, é um local por eixo
  (caixa_emprestimo) e a viagem informa a estaca de carga. Jazida, pedreira, areal, usina, bota-fora etc. entram
  com estaca_acesso_m + distancia_acesso_km do cadastro (transporte). A distância fixa do par (transporte.rota)
  prevalece — use para pares fora do eixo.
  Sem nenhum dos dois, o banco recusa. DMT ajustada (dmt_manual) guarda a calculada ao lado. A quantidade é a que
  o usuário informa, na unidade do serviço: o sistema não aplica empolamento nem densidade (variam por material e
  ensaio) — pergunte, não presuma. Serviço medido por peso (parametros_servico.medicao_viagem) exige o ticket.
- **Alertas**: recalculados de hora em hora. Cada um tem uma chave (tipo + tarefa/serviço/equipe + semana, mês ou
  episódio): o que continua mantém a data de abertura e só atualiza os números; o que sumiu fica "resolvido"
  automaticamente. Silenciado (até a data) ou resolvido à mão não reabre com a mesma chave. "Sem foto" é um por
  serviço nos últimos 7 dias e ignora produção importada e de viagens (a evidência é a planilha/ficha).
  "Prazo de demanda" (demanda_prazo) é um por item pendente: vence em menos de 6 h (atenção) ou vencido
  (crítico); some sozinho quando o item é atendido ou cancelado.
  "Diário de obra pendente" (diario_pendente), nas obras de conserva e nas que já têm diário, é um por dia dos 7
  anteriores a hoje com lançamento e sem diário aprovado (o de ontem é informativo; os mais antigos, atenção); some
  quando o diário do dia é aprovado.
  Não há hodômetro. A medição desses serviços sai como quadro de distribuição (origem → destino com as estacas,
  DMT, momento).
- **Empresas com soluções diferentes**: o sistema é um só; o que muda por empresa está em empresa_capacidade
  (leia pela consultar; sem linha vale o padrão). Empresa com integracao_siga tem a produção vinda do SIGA por um
  conector (ferramenta integracoes): a obra é ligada a um projeto de lá e cada serviço, equipe, encarregado e
  local do SIGA é ligado ao do InfraWork (de-para; o serviço tem fator de conversão para a unidade do plano).
  O SIGA é a verdade: lançamento de origem "siga" não se altera nem se exclui aqui, e nessa obra o lançamento
  feito pelo InfraWork só entra quando a gravação estiver ligada. Sem de-para a produção entra com o nome do SIGA
  e vira pendência (integracoes.status). A conexão e a credencial são feitas só na tela Gerencial › Integrações.
  Quando o mesmo serviço do SIGA é lançado em locais que aqui são serviços diferentes (a infraestrutura de cada
  ponte lançada lá como um serviço só, em %, e o local dizendo a ponte), o vínculo do serviço ganha uma regra por
  local (salvar_de_para com externo_local_id): o lançamento daquele trecho do SIGA vai para o serviço, o fator e a
  medida da regra; os outros seguem o vínculo geral. A divisão entre as tarefas do serviço continua sendo a do
  plano (posição no local, ou a ordem de início). Não crie serviços genéricos no orçamento para espelhar o SIGA.
  Quem lança em obra do SIGA precisa ser usuário de lá (o lançamento guarda o nome): o apontador entra no app de
  campo com o usuário e a senha do SIGA e recebe as obras dos projetos liberados para ele lá; engenheiro e apoio
  usam a conta do InfraWork ligada ao usuário do SIGA (integracoes.usuarios e integracoes.vincular_usuario).
  Os projetos de cada um saem do perfil dele no cadastro do SIGA: administrador (AS, AC) tem todos; chefe de
  equipe (CE), os dele; apoio (SU), os do chefe a que está ligado. Apoio sem chefe, perfil que o SIGA não usa
  (AD, UC) e usuário sem empresa lá não têm projeto: entram, mas não recebem obra nem lançam, e ligar um usuário
  do InfraWork a um deles não o deixa lançar ("não tem o projeto desta obra"). A conferência de 10 minutos
  refaz essa conta: quem perde o chefe ou o projeto no SIGA perde a obra aqui.
  A obra ligada ao SIGA tem um modo de gravação (integracoes.gravacao): desligada (só leitura), simulacao (aceita o
  lançamento e mostra o que gravaria) ou ligada (lançar, alterar e excluir aqui grava no SIGA, por uma fila:
  integracoes.fila). Com a gravação ligada ou em simulação, o lançamento exige de-para do serviço, da equipe, do
  encarregado e do local, e quem lança precisa estar ligado a um usuário ativo do SIGA; a recusa diz o que falta.
  Três campos da linha gravada saem do cadastro do SIGA, como o SIGA web grava, e não do lançamento: o
  encarregado é o da equipe naquele projeto (o escolhido no lançamento só vai se o SIGA não tiver encarregado
  para a equipe), a prioridade é a do serviço no projeto e o material é o do serviço (com a quantidade lançada,
  ou zero; serviço sem material no SIGA vai sem material). Como o SIGA é a verdade, depois da leitura seguinte
  o lançamento daqui mostra o encarregado e o material que ficaram lá. A produção não pede permissão de tela
  do SIGA; o envio de quem perdeu o perfil fica na fila com o motivo.
  Serviço com forma de medir (conserva) no SIGA: a produção de lá não tem lado, largura, km nem equipamento. O
  de-para do serviço diz o número que vai (integracoes.salvar_de_para, medida): quantidade (a daqui ÷ fator, como
  nos demais) ou a medida do lançamento sem fator — comprimento (m), área (m², precisa de largura) ou volume (m³,
  só dimensões) —, para quando a unidade de lá não acompanha a daqui (reparo superficial: m² lá, t aqui). A medida
  que a forma de medir não dá é recusada; unidade de lá diferente de m, m² ou m³ só gera aviso (o nome lá é livre).
  A linha leva a chuva do lançamento, a estaca como o app antigo ("190+500 - 191+200"; contagem num ponto, só a
  inicial) e, no começo da observação, o resumo do que o SIGA não tem: "[Sul · 4,00 m · TP 03 · ctr 10] texto"
  (lado, faixa, largura ou C × L × E, apelido do equipamento, contrato). A leitura tira o resumo (não duplica) e,
  nesses lançamentos feitos aqui, não reescreve a quantidade, as medidas, o serviço nem o local: se o número lá
  não é o que foi enviado, o lançamento ganha divergente_siga ({ em, qtd lá, enviado }, em producao.listar) — o
  selo "alterado no SIGA". Altere o lançamento aqui (ele é reenviado) ou corrija lá; a marca sai quando batem.
  Data de corte do vínculo: a leitura não traz o que é anterior a ela, e o lançamento feito aqui com data anterior
  (o histórico, que nunca foi ao SIGA) fica só no InfraWork, em qualquer modo de gravação: não vai para a fila nem
  pede usuário ou de-para do SIGA.
  O Carreteiro (ficha do caminhão e viagens, para pagar o carreteiro) e a Parte Diária (boletim do equipamento)
  dessas obras são lançados no app de campo e gravados direto no SIGA, com as regras de lá; cada módulo tem o seu
  modo (integracoes.gravacao com modulo: desligada recusa o envio, simulacao confere e calcula contra o SIGA sem
  gravar, ligada grava) e o que foi enviado fica em integracoes.documentos (tipo carreteiro, parte_diaria_mve ou
  parte_diaria_epp, com as linhas gravadas ou, em simulação, as que seriam). O Carreteiro atende caminhão de
  terceiro (ficha com cabeçalho e viagens) e caminhão da frota própria: as viagens do próprio não têm ficha no
  SIGA, são penduradas na linha do dia da Parte Diária do caminhão. O número da ficha é dado pelo sistema, em duas
  séries por obra e ano que não se olham (a dos terceiros e a da frota própria). Em serviço que trava o volume na
  capacidade do caminhão (marca do cadastro do SIGA), o volume gravado é a capacidade, seja o que for que foi
  digitado (a viagem vem com volumeTravado em enviado.viagens); caminhão sem capacidade no cadastro tem a viagem
  recusada. DT fixo, largura e comprimento que não foram informados vão vazios (NULL), não zero. Na ficha sem NF a
  viagem pode levar o equipamento de carga (a máquina que carregou o caminhão; opcional, equipamentoCargaId em
  enviado.viagens), que tem de estar ativo no cadastro de equipamentos do SIGA. O app guarda as listas do SIGA no
  aparelho e lança sem internet: o envio sobe quando a rede volta, então o documento pode aparecer horas depois
  do lançamento (a data do lançamento é a de quando foi feito). Se a parte diária do dia ainda não foi
  lançada, a ficha é aceita e fica com o estado aguardando (resposta.motivo diz o que falta); ela entra sozinha
  quando a parte diária é lançada pelo app ou, se for lançada no SIGA web, na leitura de 10 minutos. Depois de 60
  dias esperando, ou se o SIGA recusar na hora de anexar (medição do mês gerada, contrato que deixou de valer), o
  estado passa a recusado (resposta.error) e as viagens precisam ser lançadas de novo. A Parte Diária tem dois lançamentos:
  máquina e veículo, por dia (linhas com obra, serviço, equipe, horário e horímetro ou km final; o inicial é o
  último do SIGA, a primeira linha do dia é a principal e as outras são frações; a equipe é obrigatória em toda
  linha; só hoje e ontem), e equipamento de pequeno porte, por período dentro do mês (o valor de todos os
  períodos do mês é recalculado a cada inserção). O item de contrato é o de cada linha, pelo projeto da obra dela
  (o equipamento que trabalha em obras de projetos diferentes tem um item por projeto, com preços que podem ser
  diferentes): o do mesmo projeto; sem ele, o do projeto 0.034 - NFT (o preço padrão da empresa), na máquina,
  no veículo e no pequeno porte; se nenhum servir, o de menor número, e a resposta do envio leva avisos dizendo
  que o contrato usado é de outro projeto. Com mais de um item vigente, cada linha de enviado.linhas guarda contrato (o critério e os
  candidatos), que é por onde a simulação é conferida. O chefe da linha é o do projeto da obra na data ou, se o
  projeto não tem chefe na data, o do cadastro do equipamento.
  Os equipamentos são os do chefe de equipe de quem lança, e as obras, só as do projeto do SIGA ligado à obra do
  InfraWork (as dos projetos do chefe dele; o administrador do SIGA vê todas as do projeto ligado). No Carreteiro
  e na Parte Diária vale o que o SIGA web deixa: além do perfil, a permissão do formulário da tela (Carreteiros
  para caminhão de terceiro; MVE para a parte diária e para as viagens do caminhão próprio; inserir, no pequeno
  porte), e quem tem a permissão de administrador temporário do módulo age nele como administrador (sem prazo
  retroativo nem bloqueio de chefe). A recusa vem com o código (PERFIL_NAO_SUPORTADO, SEM_PERMISSAO_METODO,
  PROJETO_NAO_AUTORIZADO) e diz o que falta; quem resolve é o administrador do SIGA.
  Esses módulos só inserem, e só pelo app: não há lançamento, alteração nem exclusão deles pelo MCP
  (alterar e excluir é no SIGA web). Um serviço do
  orçamento parametrizado como lançado por viagens recebe como produção as viagens do carreteiro do SIGA ligadas a
  ele (de-para de serviço): a soma dos volumes do dia, lida do SIGA a cada 10 minutos.
- **Estacas**: as posições são metros internos do eixo; o rótulo (km, estaca, custom) depende da unidade do trecho.

## Como usar as ferramentas
- Quase tudo pede obra_id: comece por **quem_sou**.
- Ferramentas por área com o campo "acao". Ações destrutivas ou em massa devolvem "precisa_confirmar" e o impacto:
  mostre ao usuário e só repita com confirmar=true se ele concordar.
- **consultar** lê qualquer tabela/view permitida (paginando) quando nenhuma ferramenta responde.
- Planilhas entram em base64 (arquivo_base64) ou por URL; arquivos gerados (modelos, medição) voltam em base64.
`
