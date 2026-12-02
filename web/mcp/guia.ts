/** Guia do domínio para a IA (recurso infrawork://guia). Atualize junto com as ferramentas. */
export const GUIA = `# InfraWork — guia para a IA

O InfraWork planeja e acompanha obras rodoviárias (terraplenagem, pavimentação, drenagem). Você age como o usuário
conectado: o banco aplica as permissões dele (papel e obras liberadas). Mensagens de erro do banco explicam a regra
violada — repasse-as ao usuário em vez de tentar contornar.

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
    medição em xlsx).

Obra de conserva (contrato recorrente) segue outra ordem: obras.criar → obras.definir_modalidade → trechos (as
rodovias, com lados, traçado e marcos de km) → equipes → frota e conserva.equipamento_salvar → conserva
(contratos, serviços com a forma de medir, frentes e os serviços de cada uma) → producao → demandas (os tipos de
demanda do cliente e os pedidos com prazo).

## Regras do domínio
- **Cadeia viva**: o custo de cada serviço do orçamento vem ao vivo da composição; mudar preço de recurso ou
  composição recalcula o orçamento no banco.
- **Travas**: com LB vigente o orçamento fica travado; depois do 1º aditivo a planilha de venda só muda por
  **aditivos**. Reajuste por índices em **reajustes** (12 meses da data-base e entre reajustes).
- **Modo do plano**: não se escolhe. Plano em edição = programação; plano travado (linha de base) = controle, em
  que a produção lançada vira executado e término previsto (cronograma, acao "controle"). Se a obra for terminar
  depois do planejado, o indireto contínuo é projetado até o término previsto ("indireto a mais") e o mês a mês
  repete o custo do último mês da grade a cada mês que o término previsto passa dela; o pontual e o parcelado não
  mudam.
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
  atrasada (controle): cada mês que o término previsto passa do último mês da grade repete o custo desse mês ("indireto a mais"); grade que já cobre o término previsto não gera indireto a mais.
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
  **Situação do item**: aberto → em_atendimento → atendido, ou cancelado (só quem planeja cancela e reabre o
  cancelado). O banco grava quando e quem na mudança; reabrir (demandas.reabrir) limpa os dois. Foto de correção
  num item aberto o põe em atendimento. **Situação da demanda** (derivada): sem pendentes = atendida (ou cancelada,
  se todos foram cancelados); pendentes com algum atendido ou em atendimento = em_atendimento; senão aberta. O prazo
  da demanda é o menor entre os itens pendentes; vencido = antes de agora, vencendo = nas próximas 6 h. Atender
  (demandas.atender): obs, a foto de correção (foto_base64) e o lançamento feito para atender (producao_id: o
  lançamento passa a mostrar demanda_tipo e demanda_numero em producao.listar). A importação (demandas.importar)
  recebe o lote já lido da planilha do cliente, mostra a prévia e grava tudo ou nada num lote (importacao_id);
  demanda que já existe recusa o lote, ou fica de fora com existentes "ignorar". demandas.desfazer_importacao
  exclui o lote se nenhum item foi atendido ou mexido depois. Fotos: a evidência (a foto do pedido) não aparece na
  galeria; a correção sim. O apontador vê e atende no app; o cliente da obra não lê as demandas.
- **Estoque** (ferramenta estoque): tanques de material betuminoso e depósitos da obra, cada um num ponto do mapa.
  O saldo do tanque é em litros; o do depósito, na unidade do material. A leitura que ajusta é o ponto de partida:
  saldo = quantidade dessa leitura + entradas − saídas depois dela. A diferença de cada leitura (medido − o que os
  movimentos davam) é calculada, nunca lançada: não crie "ajuste" como entrada ou saída. A primeira leitura dá o
  saldo inicial. No tanque, a leitura é o número da régua (leitura_cm) e o banco converte em litros pela tabela de
  arqueação, calculada das medidas internas. Nota em toneladas: lance a entrada com unidade "t" e a densidade.
  O estoque não baixa sozinho pela produção nem pelas viagens.
- **Encarregado**: com a equipe informada e sem encarregado, o banco grava o encarregado da equipe (produção e
  ficha de viagens). Informe o encarregado só quando for outro. A obra pode desligar o apontamento do encarregado
  (equipes, acao "apontar_encarregado", aponta false): o app de campo passa a pedir só a equipe no lançamento, e a
  prontidão da obra deixa de avisar sobre equipe sem encarregado.
- **Viagens**: origem e destino obrigatórios. DMT = acesso da origem + |estaca de carga − estaca de descarga| +
  acesso do destino, pelo eixo do mesmo trecho. Local pista entra com a estaca da viagem (estaca_carga_m /
  estaca_descarga_m); jazida, caixa de empréstimo, bota-fora etc. entram com estaca_acesso_m + distancia_acesso_km
  do cadastro (transporte). A distância fixa do par (transporte.rota) prevalece — use para pares fora do eixo.
  Sem nenhum dos dois, o banco recusa. DMT ajustada (dmt_manual) guarda a calculada ao lado. A quantidade é a que
  o usuário informa, na unidade do serviço: o sistema não aplica empolamento nem densidade (variam por material e
  ensaio) — pergunte, não presuma. Serviço medido por peso (parametros_servico.medicao_viagem) exige o ticket.
- **Alertas**: recalculados de hora em hora. Cada um tem uma chave (tipo + tarefa/serviço/equipe + semana, mês ou
  episódio): o que continua mantém a data de abertura e só atualiza os números; o que sumiu fica "resolvido"
  automaticamente. Silenciado (até a data) ou resolvido à mão não reabre com a mesma chave. "Sem foto" é um por
  serviço nos últimos 7 dias e ignora produção importada e de viagens (a evidência é a planilha/ficha).
  "Prazo de demanda" (demanda_prazo) é um por item pendente: vence em menos de 6 h (atenção) ou vencido
  (crítico); some sozinho quando o item é atendido ou cancelado.
  Não há hodômetro. A medição desses serviços sai como quadro de distribuição (origem → destino com as estacas,
  DMT, momento).
- **Empresas com soluções diferentes**: o sistema é um só; o que muda por empresa está em empresa_capacidade
  (leia pela consultar; sem linha vale o padrão). Empresa com integracao_siga tem a produção vinda do SIGA por um
  conector (ferramenta integracoes): a obra é ligada a um projeto de lá e cada serviço, equipe, encarregado e
  local do SIGA é ligado ao do InfraWork (de-para; o serviço tem fator de conversão para a unidade do plano).
  O SIGA é a verdade: lançamento de origem "siga" não se altera nem se exclui aqui, e nessa obra o lançamento
  feito pelo InfraWork só entra quando a gravação estiver ligada. Sem de-para a produção entra com o nome do SIGA
  e vira pendência (integracoes.status). A conexão e a credencial são feitas só na tela Gerencial › Integrações.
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
  diferentes): o do mesmo projeto; sem ele, na máquina e no veículo, o de projeto da central de máquinas; se
  nenhum servir, o de menor número, e a resposta do envio leva avisos dizendo que o contrato usado é de outro
  projeto. Com mais de um item vigente, cada linha de enviado.linhas guarda contrato (o critério e os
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
