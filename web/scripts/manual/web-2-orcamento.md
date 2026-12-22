# Orçamento

O módulo **Orçamento** guarda a planilha de venda da obra, os catálogos de custo (recursos, composições e serviços), os custos indiretos e as taxas. Dele saem o custo de cada serviço, a lucratividade da obra e, principalmente, a **produção por dia** de cada serviço, que o Planejamento usa para calcular o cronograma.

## Como o orçamento é organizado

A planilha orçamentária tem dois tipos de item:

- **Índices:** os títulos e as etapas, como TERRAPLENAGEM ou PAVIMENTAÇÃO. Não têm valor próprio.
- **Receitas:** as linhas cobradas do cliente, com unidade, quantidade e preço unitário de venda.

As receitas são reunidas em **serviços**, que são a unidade de trabalho do sistema: é o serviço que recebe uma composição de custo, entra no cronograma e recebe os lançamentos de produção. Um serviço pode reunir várias receitas (por exemplo, duas faixas de distância da mesma escavação), e uma receita pode ser dividida entre vários serviços, num **rateio**.

O custo de cada serviço vem de uma **composição**, que lista os recursos usados (equipamentos, mão de obra, materiais e combustível) e a produção da equipe por dia:

| Tipo de recurso | Como entra no custo por dia |
|---|---|
| Equipamento e mão de obra | quantidade × preço por hora × horas por dia |
| Material | consumo por unidade × produção por dia × preço, ou quantidade × preço |
| Combustível | litros por hora de cada equipamento × horas por dia × índice produtivo × preço, ou os litros por dia informados |

O **custo unitário** do serviço é o custo por dia dividido pela produção por dia. O custo total do serviço é o custo unitário vezes a quantidade do serviço, e ele é distribuído de volta às receitas na proporção da venda.

:::nota
A venda vem da planilha e é gravada exatamente como foi informada. O sistema não aplica BDI sobre o custo: o resultado da obra é a venda menos o custo dos serviços da planilha (com o indireto ligado a eles) e os impostos.
:::

### Quando o orçamento fica somente leitura

Para proteger o que já foi planejado, a planilha, os recursos, os serviços, as composições e o indireto ficam **somente leitura** quando a obra tem uma linha de base vigente ou quando não há nenhum plano em edição. A tela mostra uma faixa amarela com o motivo e o link **Ver linhas de base no cronograma**. Depois do primeiro aditivo, a venda só muda por meio de novos aditivos.

O **código do órgão** dos itens da planilha continua editável nesses casos, porque não muda valor. Duplicar uma composição para outra obra também continua possível: quem barra a cópia é a trava da obra de destino.

Quem edita o orçamento são o administrador e o engenheiro; o apoio apenas consulta.

## Visão geral

A página **Orçamento › Visão geral** resume a obra: **Venda total**, **Lucratividade** (com a margem e o aviso de margem baixa abaixo de 10%), **Indireto** e **Itens da planilha**. Os indicadores levam às telas correspondentes.

![Visão geral do orçamento](orcamento-visao.jpg)

A seção **O que falta nesta obra** lista as pendências do orçamento, como receitas sem serviço ou serviços sem composição, cada uma com o botão [[Resolver]].

## Planilha orçamentária

A **Planilha orçamentária** é a tela principal do módulo: à esquerda, a árvore da planilha de venda; à direita, o painel **Serviços**.

![Planilha orçamentária com o painel de serviços](plan-orc.jpg)

As colunas mostram item, **Código** do órgão, unidade, quantidade, venda unitária, venda total, custo total e **Lucro %**, que fica vermelho abaixo de zero e amarelo abaixo de 10%. A faixa **Agrupado em serviços** mostra quanto da venda já está ligado a serviços, e o rodapé traz venda, custo, impostos, lucro e margem líquida.

### Somar itens marcados

Marque as linhas pela caixa à esquerda. A faixa acima da planilha passa a mostrar quantos itens estão marcados e a soma da **Venda**, do **Custo** e da **Quantidade** deles. Marcar uma etapa marca tudo o que está dentro dela, e cada receita entra na soma uma vez só. A quantidade só é somada quando todos os itens marcados têm a mesma unidade; com unidades diferentes (m², m³ e metros, por exemplo) ela aparece como um traço. [[Desmarcar]] limpa a seleção.

Dá para marcar e somar mesmo com o orçamento em somente leitura. Agrupar e excluir os itens marcados continuam pedindo a permissão de editar a planilha.

### Importar a planilha do contrato

O caminho mais rápido para montar a planilha é importar o arquivo do contrato no modelo do InfraWork:

1. Clique em [[Importar planilha]].
2. Clique em [[Baixar modelo (.xlsx)]] e preencha a aba **Orçamento** com a planilha do contrato. As colunas estão descritas no capítulo 11.
3. Volte à janela, clique em [[Escolher arquivo]] e escolha o arquivo preenchido.
4. Confira a **prévia**. Nada é gravado antes de você confirmar. Cada linha aparece com a ação prevista (**Criar**, **Atualizar**, **Ignorar** ou **Erro**) e as mensagens dela; a caixa **Só linhas com erro ou aviso** filtra o que pede atenção.
5. Em **Códigos que já existem na planilha**, escolha entre ignorar ou atualizar os itens que já estão no sistema.
6. Clique em [[Importar]]. O resultado mostra quantos índices, receitas e serviços foram criados.

![Prévia da importação da planilha orçamentária](importar-orcamento.jpg)

:::dica
O modelo já permite indicar o **Serviço** de cada receita e o rateio entre serviços. Assim, a planilha chega agrupada e só falta ligar cada serviço à sua composição. Quando a obra já tem planilha, o botão **Baixar planilha atual** exporta o que está no sistema no mesmo formato, para revisar e reimportar.
:::

### Incluir e editar itens

- **Novo item:** clique em [[Novo item]], escolha o **Tipo** (Receita ou Índice), preencha descrição, unidade, quantidade e venda unitária e confirme. O botão **+** ao lado de um índice cria um item dentro dele.
- **Editar:** a quantidade e a venda unitária são editadas direto na célula. Clicar no item abre o painel com as abas **Geral**, **Composição**, **Comentários**, **Memória** e **Anexos**.
- **Código do órgão:** a coluna **Código** guarda o código do serviço na tabela de referência do órgão (SICRO, SINAPI ou outra), além do número do item (01.02.03). Digite direto na célula e confirme com Enter, ou preencha o campo **Código do órgão** ao criar o item. A busca da planilha também acha o item por esse código.
- **Organizar:** o menu ⋮ de cada linha tem **Subir**, **Descer**, **Mover para…** e **Excluir**.

Uma receita ligada a um serviço não pode ser excluída antes de remover a alocação. Excluir um índice apaga tudo o que está dentro dele.

### Agrupar receitas em serviços

Há três formas de ligar receitas a um serviço:

1. Marque as receitas, clique em [[Agrupar em um serviço]] e escolha um serviço existente ou digite o nome de um novo.
2. Arraste as receitas da planilha para um serviço do painel.
3. Digite o nome no campo **Novo serviço** do painel e tecle Enter; depois agrupe as receitas nele.

A opção **Compõe** marca as receitas cuja quantidade forma a quantidade do serviço. Por exemplo, as duas receitas de escavação em faixas de distância diferentes compõem o serviço de escavação, que soma as duas quantidades.

### Ratear uma receita entre serviços

Quando uma receita é executada por mais de um serviço, use o menu ⋮ › [[Ratear…]]:

1. Escolha o **Critério do rateio**:
   - **Percentual:** cada serviço recebe uma parte em %. Abaixo de 100% fica saldo; acima não é permitido.
   - **Quantidade física:** cada serviço recebe uma parte na unidade da receita; o total sempre fecha 100%.
   - **Proporcional à venda:** a divisão é automática, pela venda das receitas que compõem cada serviço.
2. Em cada linha, escolha o serviço, informe a parte e marque **Compõe** quando a quantidade daquela parte formar a do serviço.
3. Use [[Adicionar linha]] para mais serviços e [[Pôr o restante na última linha]] para fechar a conta.
4. Confira **Alocado** e **Saldo** e clique em [[Salvar rateio]].

![Rateio de uma receita entre serviços](rateio.jpg){pequena}

### Ligar o serviço à composição

1. No painel **Serviços**, clique duas vezes no serviço.
2. Em **Custo vem de**, escolha:
   - **Composição**, e escolha a composição em **Composição de custo**; ou
   - **Indireto**, e escolha o item do indireto, para serviços cobrados como verba de administração. Com um item em composição mês a mês, o custo do serviço é o total da composição (seção 7.8).
3. Confira a **Quantidade de referência**: **Automática** soma as receitas que compõem o serviço; **Manual** usa um valor fixo.
4. Clique em [[Salvar alterações]].

![Painel de um serviço, com a composição de custo](servico-painel.jpg){pequena}

:::atencao
Um serviço **sem composição** soma a venda, mas fica fora do custo, do cronograma e da produção. Todo serviço que será executado precisa da sua composição.
:::

### Ordem dos serviços

Os serviços aparecem na mesma ordem em todo o sistema: no painel **Serviços**, nas composições (enquanto você não mudar a ordem delas), no cronograma, no lançamento da produção, na medição, nos relatórios e no app de campo.

- **Ordem da EAP (padrão):** cada serviço fica na posição da primeira receita agrupada nele, de cima para baixo na planilha de venda. Serviço sem receita vai para o fim, pelo código. Quando a planilha muda de ordem ([[Subir]], [[Descer]]) ou uma receita passa para outro serviço, a ordem acompanha sozinha.
- **Mudar à mão:** no painel **Serviços**, arraste o serviço pela alça ⋮⋮ à esquerda do código, ou clique na alça e use as setas para cima e para baixo (Home e End levam ao começo e ao fim). Daí em diante a ordem é a sua: a planilha não reordena mais e um serviço novo entra no fim.
- **Voltar à EAP:** clique em [[Ordem da EAP]], no topo do painel.

Mudar a ordem não altera nenhum valor e funciona mesmo com o orçamento somente leitura por causa da linha de base. Para arrastar, a busca do painel precisa estar vazia.

## Lucratividade

A página **Lucratividade** mostra o resultado previsto da obra em três abas: **Resultado**, **Mês a mês** e **Mês a mês por serviço**. No alto da aba **Resultado** ficam os cartões **Venda total**, **Custo direto** (dos serviços), **Custo indireto**, **Taxas** e **Lucro líquido**, com a margem.

![Lucratividade, aba Resultado](lucratividade.jpg)

O lucro líquido é a venda menos o custo dos serviços da planilha e menos as taxas da taxa em vigor (a parte sobre a venda e a parte sobre o custo); é o mesmo resultado do rodapé da planilha orçamentária. O **Custo indireto** é só o indireto ligado a um serviço da planilha: o lançado em **Orçamento › Indireto** sem essa ligação não entra no resultado, e o cartão avisa quanto ficou de fora.

### Resultado por serviço e por item

A tabela da aba **Resultado** mostra a venda, o custo, as taxas e o lucro (em reais e em %) em duas visões, escolhidas no seletor do alto dela:

- **Serviços** (a visão que abre): uma linha por serviço do orçamento (S01, S02…), os mesmos do cronograma, com a venda ligada a ele e o custo dele;
- **Itens da planilha**: uma linha por item de primeiro nível da planilha orçamentária, como no contrato. A seta ao lado de um item abre os itens de dentro dele.

As duas visões fecham no mesmo total. A diferença está na leitura da margem. A planilha do contrato costuma ter itens pagos à parte mas executados dentro de outros serviços, como o transporte e o material betuminoso. Por item, a venda fica num item e o custo em outro, e esses itens aparecem com margens que a obra não tem: alta num, negativa no outro. Por serviço, a venda e o custo de cada frente de trabalho ficam juntos: é a margem do que a equipe executa e a que acompanha o cronograma.

Na visão por serviço:

- a etiqueta **Sem custo** marca o serviço com venda e sem custo (falta a composição). A margem dele aparece cheia e puxa o lucro da obra para cima; a nota embaixo da tabela diz quantos são e quanto vendem;
- a etiqueta **Fora do cronograma** marca o serviço que não está em nenhuma tarefa do plano. No mês a mês ele fica em **Fora do plano**;
- o rodapé traz o **Total** e, quando existe, a **Venda sem serviço** (itens da planilha que não estão agrupados em nenhum serviço).

Na visão por item, o rodapé traz o **Total** e, quando existem, os **Custos sem item da planilha** (serviços com custo que não estão em nenhum item de venda).

O outro seletor troca o período: **Orçamento inteiro** ou um dos anos do plano. No ano, cada linha mostra só a venda e o custo dos meses daquele ano:

![Visão por item no recorte de um ano](lucratividade-ano.jpg)

A distribuição no tempo vem do **plano em edição** (sem ele, da linha de base em vigor), aos preços de hoje do orçamento:

- **serviço direto:** a parte da quantidade que o plano programa em cada mês;
- **indireto em composição mês a mês:** o custo de cada mês da composição (o Mês 1 é o mês do início do plano);
- **indireto de valor fechado:** por igual nos dias da barra da tarefa no cronograma;
- **venda ligada a um indireto:** acompanha o custo dele, ou o faturamento dos serviços diretos quando a receita da tarefa é um percentual dos serviços.

Na visão por item, cada item da planilha recebe de cada serviço a parte dele, na mesma proporção da venda alocada que o orçamento usa. Nas duas visões, o que não cai em nenhum mês do plano (serviço fora do cronograma, quantidade planejada menor que a do orçamento, item de venda sem serviço) aparece embaixo da tabela como **Fora do plano**: somado aos anos, fecha com o orçamento inteiro. As taxas de cada ano são a taxa em vigor sobre a venda e o custo do ano.

Abaixo da tabela, uma linha diz de qual plano vêm os meses e quando ele foi calculado. Se o plano mudou depois do último cálculo, aparece **Plano mudou**: abra o cronograma, que ele calcula de novo. Plano que nunca foi calculado deixa tudo fora do plano.

### Mês a mês

A aba **Mês a mês** monta a obra mês a mês no formato de um painel gerencial, em três blocos:

- **Custo indireto:** uma linha por grupo da composição mês a mês (seção 7.8), uma por indireto de valor fechado e uma por componente da taxa da obra (seção 7.9). O componente sobre a venda é a venda do mês vezes o percentual; o componente sobre o custo é o custo do mês vezes o percentual. O **Subtotal custo indireto** já inclui as taxas;
- **Custo direto:** uma linha por **classe gerencial** dos recursos (seção 7.5), na ordem da lista da empresa: Mão de obra, Combustível e lubrificante, Locação de máquinas, equipamentos e veículos, Agregados, Betuminoso… O custo de cada serviço é dividido pela parte que cada classe tem no custo da composição dele. Material sem classe entra em **Material sem classe**, e serviço sem composição entra em **Outros custos diretos**. Só aparecem as classes que têm valor na obra;
- **Resultado:** **Receitas** (a venda), **Despesas** (o custo indireto com as taxas mais o custo direto), **Resultado (R$)** e **Resultado (%)**.

As colunas são os meses do plano, o **Total** de cada ano depois dos meses dele, o **Fora do plano** e o **Total** do orçamento. O resultado total bate com o lucro líquido dos cartões da aba **Resultado**.

Muito valor em **Material sem classe** quer dizer que há materiais sem classe gerencial no cadastro de recursos. Classifique-os em **Orçamento › Recursos** (o botão [[Sugerir classes]] ajuda) para o custo direto abrir em Agregados, Betuminoso, Cimento e as demais classes.

![Lucratividade, aba Mês a mês](lucratividade-mes-a-mes.jpg)

[[Exportar Excel]] baixa a mesma tabela em planilha, com os valores em número para continuar a conta.

### Mês a mês por serviço

A aba **Mês a mês por serviço** mostra uma linha por serviço, com as mesmas colunas do mês a mês: os meses do plano, o **Total** de cada ano, o **Fora do plano** e o **Total**. O seletor do alto escolhe a medida:

- **Faturamento:** a venda de cada serviço em cada mês;
- **Custo:** o custo de cada serviço em cada mês;
- **Resultado:** venda menos custo menos taxas, com a linha **Resultado (%)** no fim. Valor negativo fica em vermelho.

Quando há venda sem serviço, o faturamento e o resultado ganham a linha **Venda sem serviço**. A linha **Total** de cada medida bate com a aba **Mês a mês** e com os cartões. É aqui que se vê, mês a mês, qual frente de trabalho dá ou tira resultado da obra.

![Lucratividade, aba Mês a mês por serviço](lucratividade-mes-a-mes-servico.jpg)

[[Exportar Excel]] baixa as três medidas numa planilha só, uma por aba: **Faturamento**, **Custo** e **Resultado**.

### PI e PR

Depois de um reajuste aplicado, a venda se divide em duas partes:

- **PI** (preços iniciais): a venda pelo preço de cada item antes do primeiro reajuste;
- **PR** (parcela do reajuste): o que os reajustes acrescentaram, ou seja, a venda menos o PI.

O cartão **Venda total** mostra as duas partes, e a tabela na visão **Itens da planilha**, no **Orçamento inteiro**, ganha as colunas **Venda PI** e **PR**. Sem reajuste aplicado, a venda é toda PI e as colunas não aparecem. A visão por serviço, o recorte por ano e as duas abas mês a mês usam os preços de hoje, sem separar PI e PR.

### Resultado por período

A seção **Resultado por período** mostra a venda, o custo direto, o custo indireto, as taxas, o lucro e a margem de um intervalo de datas, lado a lado:

- **Previsto:** o que a linha de base vigente programa para o período, a preço de venda;
- **Executado:** a produção lançada no período, a preço de venda, com o indireto do período;
- **Diferença:** executado menos previsto (na margem, em pontos percentuais).

Escolha o intervalo no seletor da seção; sem escolha, vale o mês atual. Se o período passa de hoje, o executado conta até hoje e o previsto até o fim do período. As taxas usam a taxa em vigor. Sem linha de base vigente não há previsto, e a seção avisa.

## Recursos

Em **Orçamento › Recursos** fica o catálogo de insumos da obra, agrupados em **Mão de obra**, **Equipamento**, **Combustível**, **Material** e **Administrativo**, cada um com código, unidade e preço vigente.

![Catálogo de recursos da obra](recursos.jpg)

- **Novo recurso:** clique em [[Novo recurso]] e informe nome, grupo, unidade, código, preço inicial e, se quiser, a **Classe gerencial** (seção abaixo). Mão de obra e equipamento têm preço por hora.
- **Mudar o preço:** clique no ícone de relógio (**Histórico de preços**), em [[Novo preço]], informe o custo unitário e a data a partir da qual ele vale e marque-o como vigente. O histórico fica guardado.
- **Operador ou motorista do equipamento:** no cadastro de um equipamento, escolha a mão de obra que o opera e quantos vão **Por equipamento** (em branco, 1). A lista de recursos mostra o operador ao lado do nome, como "com 2 × Motorista". Na composição, ao incluir esse equipamento, a linha do operador entra junto na mão de obra (seção 7.6).
- **Desativar:** recursos fora de uso podem ser desativados sem perder o histórico.
- **Importar:** [[Importar planilha]] cria e atualiza recursos e preços em lote (capítulo 11).

### Classe gerencial

A **classe gerencial** diz em que linha do custo direto o recurso aparece no mês a mês da Lucratividade: Mão de obra, Locação de máquinas, equipamentos e veículos, Combustível e lubrificante, Agregados, Betuminoso, Cimento, Aço, Concreto, os materiais e os serviços terceirizados de cada tipo. Ela não muda nenhum preço nem custo, por isso pode ser definida mesmo com o orçamento somente leitura.

A coluna **Classe gerencial** da lista mostra a classe de cada recurso:

- **Classe escolhida:** o nome da classe.
- **"(pelo grupo)":** mão de obra, equipamento e combustível sem classe escolhida vão para a classe do seu grupo (Mão de obra; Locação de máquinas, equipamentos e veículos; Combustível e lubrificante).
- **Sem classe:** material e administrativo sem classe escolhida. No mês a mês, entram na linha **Material sem classe** até serem classificados.

O filtro **Classe gerencial**, ao lado da busca, mostra só os recursos de uma ou mais classes; a opção **Sem classe** separa o que falta classificar.

- **Um recurso:** escolha a classe no cadastro dele ([[Novo recurso]] ou o lápis de editar). Em branco, vale a classe do grupo.
- **Vários de uma vez:** marque os recursos na lista e clique em [[Definir classe]]. Escolha **Tirar a classe** para voltar à classe do grupo.
- **Pela descrição:** [[Sugerir classes]] lê o nome dos materiais e administrativos sem classe e sugere uma: areia, brita e rachão em Agregados; CAP, emulsão e CBUQ em Betuminoso; e ainda cimento, aço, concreto, peças de drenagem, dentes e lâminas (material de desgaste) e outros. Confira cada linha, troque a classe ou escolha **Não aplicar**, e confirme em [[Aplicar em … recursos]]. Nada é gravado antes disso. O que não tiver sugestão fica para o [[Definir classe]].

![Sugestão de classes pela descrição, para conferir antes de gravar](recursos-sugerir.jpg)

A lista de classes é da empresa e vale para todas as obras. Ela começa com 33 classes, e quem edita o orçamento pode mudá-la em [[Classes gerenciais]]:

- **Nome e ordem:** a ordem da lista é a ordem das linhas do custo direto no mês a mês. Use as setas para subir ou descer uma classe.
- **Nova classe:** entra no fim da lista.
- **Tirar:** a classe sem nenhum recurso sai da lista. A que algum recurso usa fica **desativada**: some das escolhas, mas os recursos continuam nela até você trocar.
- **Classes dos grupos:** Mão de obra, Locação de máquinas, equipamentos e veículos e Combustível e lubrificante recebem os recursos sem classe do grupo. Por isso só mudam de nome: não saem nem ficam desativadas.

![Lista de classes gerenciais da empresa](recursos-classes.jpg)

Na planilha de importação de recursos, a coluna **Classe gerencial** casa pelo nome, sem diferenciar acentos e maiúsculas; um nome que não está na lista cria a classe. Ao copiar uma composição para outra empresa, a classe dos recursos criados lá casa pelo nome.

### Preço da mão de obra pelo salário

No [[Novo preço]] de uma mão de obra com preço por hora ou por mês, escolha **Calcular pelo salário** e informe o **Salário mensal**, as **Horas normais por mês** (220, se não houver outra jornada), as **Horas extras a 50%** e **a 100%** feitas no mês e os **Encargos (%)**. O diálogo mostra o resultado enquanto você digita:

| Valor | Conta |
|---|---|
| Hora normal | salário ÷ horas normais |
| Custo mensal | (salário + horas a 50% × hora normal × 1,5 + horas a 100% × hora normal × 2) × (1 + encargos) |
| Valor por hora | custo mensal ÷ (horas normais + horas extras) |

Por exemplo: salário de R$ 2.800,00, 220 horas normais, 20 horas a 50%, 8 horas a 100% e encargos de 85% dão custo mensal de R$ 6.263,09 e valor por hora de R$ 25,2544 (248 horas pagas no mês). O preço gravado é o valor por hora; se a unidade do recurso for mês, é o custo mensal. A conta fica no histórico de preços, na coluna **Origem**, e o próximo preço já abre com ela preenchida, para ajustar só o que mudou. Para digitar o preço pronto, escolha **Digitar o valor**.

Para atualizar muitas mãos de obra de uma vez, a planilha de importação de recursos tem as mesmas colunas: salário, horas normais, horas extras a 50% e a 100% e encargos. Veja o capítulo *Modelos de planilha*.
:::nota
Mudar o preço de um recurso muda o custo de todas as composições que o usam e o total dos custos indiretos em composição mês a mês que o têm como insumo.
:::

## Composições

Em **Orçamento › Composições** ficam as composições de custo, com código, serviço, unidade, **Produção/dia**, **Custo unitário** e versão.

![Lista de composições](composicoes.jpg)

### Ordem das composições

Por padrão, a lista segue a ordem dos serviços: cada composição fica na posição do primeiro serviço que a usa, e as que nenhum serviço usa vão para o fim, pelo código. Na biblioteca de equipes, que não tem serviços, a ordem é pelo código.

- **Mudar à mão:** arraste a composição pela alça ⋮⋮ no começo da linha, ou clique na alça e use as setas para cima e para baixo (Home e End levam ao começo e ao fim). Daí em diante a ordem é a sua, e uma composição nova entra no fim.
- **Voltar ao automático:** clique em [[Ordem dos serviços]], ao lado da busca.

Mudar a ordem não altera nenhum valor e funciona mesmo com o orçamento somente leitura por causa da linha de base. Para mudar a ordem, a busca precisa estar vazia e a tabela sem ordenação por coluna.

### Criar ou editar uma composição

![Editor de composição, com os insumos e o custo](composicao-editor.jpg)

1. Clique em [[Nova composição]], ou abra uma composição da lista.
2. Preencha **Código**, **Nome do serviço**, **Unidade** e **Produção por dia**. A varinha ao lado do código sugere o próximo número.
3. Em **Insumos**, use [[+ Equipamento]], [[+ Mão de obra]] e [[+ Material]] para incluir os recursos. Para cada um, informe a quantidade, as horas por dia, o consumo em litros por hora (equipamentos), o **Índice** produtivo e o consumo por unidade (materiais). Se o recurso não existir, use **Cadastrar recurso**. Quando o equipamento tem operador ou motorista no cadastro, a linha dele entra junto na mão de obra, com as mesmas horas por dia e a quantidade de equipamentos × operadores por equipamento, e um aviso confirma. Se essa mão de obra já estiver na composição, nada é duplicado; depois de incluída, a linha é comum e pode ser mudada ou removida.
4. Em **Combustível**, escolha o combustível dos equipamentos. O consumo é calculado sozinho; marque **Informar os litros por dia** para digitar o valor.
5. Confira o custo por dia e o custo unitário, calculados enquanto você digita.
6. Clique em [[Criar composição]] ou [[Salvar]].

Para mudar uma composição já usada sem perder o histórico, use [[Salvar como nova versão]]. Uma versão antiga pode voltar a valer com **Tornar vigente**.

:::nota
O **Índice** produtivo reduz só o consumo de combustível do equipamento; o custo horário do equipamento não muda. A unidade **DIA** não é aceita na composição, e a produção por dia precisa ser maior que zero.
:::

As composições também podem ser importadas em lote por planilha, com os insumos de cada uma, pelo botão [[Importar planilha]] (capítulo 11).

### Duplicar uma composição e trocar o código

- **Duplicar:** na lista, marque uma composição e clique em [[Duplicar]], ou use [[Duplicar]] no editor, com tudo salvo. Escolha o **Destino**: esta obra, outra obra da empresa em que você edita o orçamento ou, para o administrador, a **Biblioteca de equipes**. O **Código no destino** vem sugerido (o próximo livre lá) e pode ser mudado, assim como o nome. Os insumos vão junto: no destino, o recurso com o mesmo código fica com o preço de lá; o que faltar é criado com o preço da origem. Depois de copiada, a composição é independente da original.
- **Trocar o código:** no editor, o lápis ao lado do código abre **Trocar o código**. A composição continua a mesma, com as versões, a planilha orçamentária e o cronograma ligados a ela; só o código muda, e o grupo acompanha o código novo.

:::nota
O histórico de produtividade entre obras compara as composições pelo código. Ao trocar o código, a composição passa a ser comparada com as obras que usam o código novo.
:::

### Biblioteca de equipes

Em **Orçamento › Biblioteca de equipes** ficam as equipes padrão da empresa, como "1 escavadeira e 4 caminhões", prontas para trazer para uma obra nova e adotar como estão ou adaptar. Cada equipe é uma composição: recursos, horas e produção por dia. O custo e o histograma da obra continuam saindo da composição vezes o número de equipes de cada tarefa do cronograma.

- **Criar:** na primeira vez, o administrador clica em [[Criar a biblioteca]]. Há uma biblioteca por empresa, e ela não aparece na lista de obras nem no app de campo.
- **Montar:** [[Abrir a biblioteca]] leva às **Composições** da biblioteca. Uma faixa no topo avisa onde você está e tem **Voltar para a obra**. Monte as equipes como numa obra, com **Recursos**, **Serviços** e **Composições**, ou envie uma composição pronta de uma obra pelo botão [[Enviar para a biblioteca]] do editor. Planilha, indireto, taxas, cronograma e acompanhamento não existem na biblioteca.
- **Trazer para a obra:** em **Composições** da obra, clique em [[Trazer da biblioteca]]. A lista mostra cada equipe com a produção e o custo por dia; busque por código ou nome, marque uma ou várias, confira o **Código na obra** de cada uma e clique em **Trazer**. O recurso que a obra já tem, pelo código, fica com o preço da obra; o que faltar entra com o preço da biblioteca.
- **Depois de trazida**, a equipe é da obra: mudar a obra não muda a biblioteca, e mudar a biblioteca não muda as obras que já trouxeram a equipe.

Só o administrador edita a biblioteca. Engenheiro e apoio consultam as equipes; trazer uma equipe para a obra pede a permissão de editar o orçamento dela.

## Serviços (catálogo)

Em **Orçamento › Serviços** fica a árvore de grupos e serviços do catálogo da obra, cada serviço com a sua unidade. Ao clicar num serviço, aparecem o **Custo unitário do serviço**, a **Produção diária** e as **Composições vinculadas**.

![Catálogo de serviços](servicos.jpg)

Um serviço pode usar uma composição ou a soma de várias, cada uma com um **Fator** e a operação de dividir ou multiplicar. Use [[Vincular outra composição]] para somar composições, por exemplo uma de escavação e outra de transporte. Serviços em uso na planilha orçamentária não podem ser excluídos.

:::dica
Os serviços do catálogo são criados automaticamente ao importar as composições. O botão [[Novo serviço]] permite criar um serviço do zero ou a partir de uma composição existente.
:::

## Indireto

Em **Orçamento › Indireto** ficam os custos indiretos da obra, como mobilização, desmobilização e administração local.

![Custos indiretos da obra, um em composição mês a mês e um de valor fechado](indireto.jpg)

Com o orçamento somente leitura (seção 7.1), a página só mostra os custos, com a faixa do motivo. Com um plano em edição, ela tem o botão de cadastro:

1. Clique em [[Novo custo indireto]].
2. Informe **Código**, **Tipo** (Mobilização, Desmobilização, Administração local ou Outros), **Descrição** e **Distribuição (%)**.
3. Em **Como o custo é informado**, escolha:
   - **Valor fechado**, e informe o **Valor total (R$)**; ou
   - **Composição mês a mês**, para montar o custo em grupos de linhas, com a quantidade de cada mês. Em **Meses da grade**, informe quantos meses a grade terá; em branco, valem os meses do plano (do mês do início ao mês do término das tarefas ou, sem tarefas, do prazo) e, sem plano com datas, 12 meses.
4. Clique em [[Criar custo indireto]] ou, na composição mês a mês, em [[Criar e abrir a grade]].

A coluna **Modo** da lista mostra **Valor fechado** ou **Composição mês a mês**, com o número de meses. O **Valor efetivo** é o valor total vezes a distribuição. O custo indireto só entra na lucratividade da obra quando está ligado a um serviço da planilha (o serviço com o custo vindo do indireto, seção 7.3): aí o custo é calculado pelo serviço e aparece na planilha. O indireto sem essa ligação fica só no cadastro e no cronograma.

Para corrigir um custo indireto, clique no lápis da linha: ele abre o mesmo formulário preenchido; altere e clique em [[Salvar alterações]]. A lixeira da linha exclui o custo; na composição mês a mês, sai também a composição, e os recursos continuam no cadastro.

No cronograma, cada custo indireto vira uma tarefa, que distribui o valor no tempo de forma contínua, pontual, parcelada ou, na composição, mês a mês (seção 8.7).

### Composição mês a mês

Na **composição mês a mês** (o indireto analítico), o custo é montado em linhas, com a quantidade de cada linha em cada mês da obra, organizadas em grupos com subtotal, como a aba de indireto de uma planilha de planejamento (mão de obra indireta, aluguéis, alimentação, segurança do trabalho…). O custo de cada mês é a soma de quantidade × preço das linhas, arredondada em centavos, e o **total do item** é a soma dos meses: ele não é digitado.

Para abrir a grade, clique na descrição do item na lista ou no ícone de tabela da linha.

![Composição mês a mês da administração local](indireto-grade.jpg)

- **Grupos:** [[Novo grupo]] cria um grupo, e o menu de ações do grupo cria um **subgrupo** dentro dele (um nível, como Mão de obra indireta › Laboratório). Numa grade vazia, [[Começar com os grupos sugeridos]] cria os grupos usuais de uma administração local, com café, almoço e jantar já calculados pelo efetivo em Alimentação (falta só o preço), e [[Grupos sugeridos]] acrescenta os que faltam. O nome do grupo é editado na própria linha. O menu de ações do grupo também sobe, desce e exclui o grupo; se ele tem linhas ou subgrupos, a tela pede confirmação, e as linhas saem da composição. A seta ao lado do número recolhe e expande o grupo, e [[Recolher todos]] fecha a grade inteira nos títulos.
- **Numeração e subtotal:** os grupos e as linhas são numerados como numa planilha (4, 4.1, 4.1.2). A linha do grupo mostra o subtotal em reais no total e em cada mês, somando os subgrupos.
- **Linhas do cadastro:** escolha o recurso no campo **Adicionar do cadastro…**, que procura no cadastro de recursos, com o grupo, a unidade e o preço de cada um. O preço é o preço vigente do cadastro e não é editado na linha: um preço novo no cadastro recalcula o total do item. Se o recurso não existe, [[Novo recurso]] cadastra-o e já o põe na composição. O mesmo recurso pode estar em mais de um grupo (o mesmo motorista no laboratório e na topografia).
- **Linhas avulsas:** [[Linha avulsa]] cria uma linha com descrição, unidade e preço próprios, editados na própria linha, para o que não é recurso do cadastro (aluguel do canteiro, refeição, conta de energia). Linha avulsa sem preço conta zero.
- **Onde entram as linhas novas:** o campo **Novas linhas em** escolhe o grupo que recebe as linhas novas. O menu de ações do grupo tem também **Adicionar do cadastro aqui** e **Linha avulsa aqui**.
- **Organizar:** o menu de ações da linha sobe, desce, **Move para** outro grupo e tira a linha da composição (o recurso continua no cadastro).
- **Quantidades:** digite a quantidade do mês na unidade da linha (mês, hora, litro, refeição). Enter e ↓ gravam e descem, ↑ sobe, ← e → mudam de mês, Esc desfaz o que foi digitado e Ctrl+R copia o valor para os meses seguintes da linha. Um bloco copiado de uma planilha entra a partir da célula em foco. A quantidade aceita até 6 casas decimais.
- **Repartir a quantidade:** no menu de ações da linha, **Repartir a quantidade…** pede a quantidade total e os meses (do mês, até o mês) e divide por igual entre eles; o último mês fica com o resto da divisão, para a soma bater com o total digitado.
- **Totais:** cada linha tem o **Total (qtd)** e o **Total (R$)**, e a última linha traz o **Custo do mês (R$)**. No topo ficam o **Total do item**, os **Meses**, as **Linhas** e o **Maior mês**.
- **Número de meses:** [[+ Mês]] acrescenta um mês no fim e [[Remover o último mês]] tira o último. [[Ajustar ao plano]] iguala a grade aos meses do plano. Quando a grade e o plano têm números de meses diferentes, a tela avisa. Se os meses que saem têm quantidade, a tela pede confirmação antes de apagá-las. A grade vai até 120 meses.
- **Gravação:** cada alteração é gravada sozinha, sem botão de salvar; o topo da página mostra o estado da gravação.
- **Planilha:** [[Importar]] e [[Exportar]] usam o modelo do indireto mês a mês, com os grupos, e a importação também lê a aba de indireto de uma planilha de planejamento (capítulo 11).

:::nota
Taxa de administração, impostos e fundo de reserva não entram na composição: ficam em Orçamento › Taxas (seção 7.9).
:::

Com o orçamento somente leitura (seção 7.1), a grade também fica só para consulta, com a faixa do motivo.

:::atencao
Uma linha do cadastro cujo recurso está sem preço vigente aparece com o selo **sem preço** e conta zero no custo, e o indicador **Linhas** diz quantas estão assim. Cadastre o preço em Orçamento › Recursos. No cronograma, a tarefa do indireto avisa o mesmo.
:::

#### Linhas calculadas pelo efetivo

Refeição, alojamento, ônibus, EPI, uniforme e exames acompanham o número de pessoas da obra. Em vez de digitar a quantidade de cada mês, a linha pode ser **calculada pelo efetivo do mês**.

O **efetivo do mês** é a média de pessoas trabalhando no mês, somando:

- **Diretos:** a mão de obra das equipes do plano (as funções de mão de obra das composições vezes o número de equipes, nos dias trabalhados). Ela é gravada quando o plano é calculado no cronograma. Vale o plano em edição mais recente; sem ele, a linha de base.
- **Indiretos:** as linhas de pessoas das composições mês a mês da obra. A linha do cadastro de mão de obra conta sozinha; uma linha avulsa de pessoas ou um cargo do cadastro administrativo conta quando marcado em [[Efetivo…]]. Em mês ou un, a quantidade da linha é o número de pessoas; em horas, as horas divididas por 220.

A faixa **Efetivo do mês (pessoas)**, logo abaixo do cabeçalho da grade, mostra o efetivo de cada mês e, no fim, as pessoas × mês. Passe o mouse no mês para ver os diretos, os indiretos e quantos comem na obra.

![Linhas calculadas pelo efetivo e a faixa do efetivo do mês](indireto-efetivo.jpg)

Para calcular uma linha pelo efetivo, abra o menu de ações da linha e escolha **Calcular pelo efetivo…**. A janela tem duas contas:

- **Refeição:** pessoas que comem na obra × dias por mês × percentual. Exemplo: almoço e café a 100% e jantar a 80%, com 26 dias por mês.
- **Por unidade:** efetivo × percentual ÷ pessoas por unidade, sempre arredondado para cima e nunca abaixo do mínimo nos meses com gente. Exemplos: alojamento 1 a cada 10 pessoas (47 pessoas = 5 alojamentos), ônibus, kits de EPI, uniformes e exames.

![Calcular pelo efetivo: a conta de refeição com a prévia de cada mês](indireto-regra.jpg)

A janela mostra a prévia da quantidade de cada mês antes de aplicar. Na grade, a linha calculada tem o ícone de calculadora e os meses com fundo destacado: a quantidade não é digitada, e a dica do mês mostra a conta. O preço continua o da linha avulsa ou o do cadastro. Para mudar os dias, o percentual ou as pessoas por unidade, use **Mudar a conta pelo efetivo…**; nessa janela, [[Voltar a digitar]] desliga a conta e deixa as quantidades de agora na linha.

**Quando o efetivo muda.** As linhas calculadas guardam o efetivo com que foram calculadas. Quando o plano é calculado de novo ou uma linha de pessoas muda, a faixa destaca os meses diferentes e aparece o aviso **O efetivo mudou desde a última conta das linhas calculadas**, com o botão [[Atualizar]]. O custo do orçamento só muda quando alguém clica em Atualizar, e todas as linhas calculadas do custo são refeitas juntas. Com o orçamento somente leitura, o aviso aparece com o motivo, sem o botão.

**Quem entra na conta.** [[Efetivo…]] abre a janela com as pessoas de cada mês (diretos, indiretos, efetivo e quantos comem na obra), as funções das equipes do plano e as linhas das composições mês a mês da obra:

- **Come na obra:** desmarque a função ou a linha de quem não faz as refeições na obra. Ela sai da conta da refeição e continua no alojamento e nas outras contas por unidade. A marca da função fica no recurso e vale para a obra inteira.
- **Conta no efetivo:** **Automático** segue a regra (a mão de obra do cadastro conta); **Sim** inclui uma linha avulsa de pessoas ou um cargo administrativo; **Não** tira uma linha de mão de obra que não é gente na obra.

[[Gravar as marcas]] grava as mudanças. Se elas mudarem o efetivo, a grade mostra o aviso, e Atualizar refaz as linhas calculadas.

![Efetivo do mês: pessoas por mês, funções das equipes e linhas das composições](indireto-efetivo-dialogo.jpg)

:::nota
O efetivo das equipes é gravado no cálculo do plano. Um plano calculado antes desta versão precisa ser calculado de novo no cronograma para trazer os diretos; até lá, a janela Efetivo avisa, e só as linhas de pessoas do indireto entram na conta.
:::

#### Mudar o modo de um item

O lápis da linha permite trocar o **Como o custo é informado** de um item que já existe:

- **De valor fechado para composição mês a mês:** o valor deixa de ser informado e passa a ser a soma da grade, que começa vazia; o total fica zero até a grade ser preenchida.
- **De composição mês a mês para valor fechado:** o sistema pede confirmação para apagar os insumos e as quantidades de todos os meses. O total de agora fica como o valor fechado, que pode ser ajustado.

:::nota
A troca é recusada quando o item tem tarefa no plano em edição, porque o valor muda de sentido: no contínuo ele é por período, e na composição é o total. Exclua a tarefa, troque o modo e crie a tarefa de novo. Um item ligado a mais de um serviço da planilha também não vira composição mês a mês, porque o total entraria uma vez em cada serviço.
:::

#### Serviço ligado a uma composição mês a mês

Quando o serviço da planilha tem o custo vindo de um indireto em composição mês a mês (seção 7.3, **Custo vem de** › **Indireto**), o custo do serviço é o **total da composição**, sem multiplicar pela quantidade de referência. No valor fechado, o custo é o valor do item vezes a quantidade de referência. A aba **Composição** do serviço mostra os insumos com o custo unitário, a quantidade total e o total, e o botão [[Abrir a composição mês a mês]]. Uma composição mês a mês só pode estar ligada a um serviço.

## Taxas

Em **Orçamento › Taxas** fica o que é descontado do lucro além do custo. A taxa é uma lista de componentes, e cada componente tem nome, percentual e a base sobre a qual incide:

- **Venda:** os impostos sobre o faturamento, como ISS, PIS, COFINS, CSLL, IRPJ e CPRB;
- **Custo:** o que se cobra sobre o custo da planilha, como a administração central.

O desconto é a venda × o total dos componentes sobre a venda, mais o custo × o total dos componentes sobre o custo. Com uma taxa de 10% sobre a venda e 4% sobre o custo, numa obra com venda de R$ 1.000.000,00 e custo de R$ 700.000,00, as taxas somam R$ 128.000,00 e o lucro fica em R$ 172.000,00.

![Taxa com componentes sobre a venda e sobre o custo](taxas.jpg)

1. Clique em [[Nova taxa]]. A lista já vem com os impostos usuais de obra pública, todos sobre a venda.
2. Ajuste os percentuais aos da sua empresa. Para incluir um componente, clique em [[Componente]]; para tirar, clique na lixeira da linha. Em **Incide sobre**, escolha **Venda** ou **Custo**.
3. Confira o **Total descontado**, com a parte sobre a venda e a parte sobre o custo.
4. Clique em [[Criar taxa]].

O mesmo nome não pode aparecer duas vezes sobre a mesma base, e nenhum componente passa de 100%; o erro aparece na linha. A tabela mostra os componentes de cada taxa e os totais **Sobre a venda** e **Sobre o custo**. No mês a mês da Lucratividade, cada componente vira uma linha do custo indireto (seção 7.4).

Vale uma única taxa por vez, a que estiver **Ativa**; se houver mais de uma ativa, vale a criada por último. Para corrigir o nome ou os componentes de uma taxa, clique no lápis da linha, altere e clique em [[Salvar alterações]]. O outro botão da linha desativa ou reativa a taxa. Sem taxa ativa, a planilha avisa que o lucro está sem as taxas. A página de taxas não aparece para o apoio.

## Aditivos

Um **aditivo** muda a planilha de venda do contrato: altera quantidades, exclui itens ou inclui itens novos.

![Aditivo em rascunho, com a variação da venda](aditivos.jpg)

1. Em **Orçamento › Aditivos**, clique em [[Novo aditivo]], informe a **Data do aditivo** e a **Descrição** e clique em [[Criar rascunho]].
2. Monte o aditivo com os botões:
   - [[Alterar quantidade]]: escolha a receita e digite a nova quantidade;
   - [[Excluir item]]: escolha a receita a retirar;
   - [[Incluir item novo]]: informe código, descrição, unidade, quantidade, preço e, se quiser, o **Código do órgão** (SICRO, SINAPI) e o serviço. Ao aplicar o aditivo, o item entra na planilha orçamentária com esse código.
3. Confira a tabela e o total **Variação da venda com o aditivo**.
4. Clique em [[Aplicar aditivo]].

:::atencao
Aplicar um aditivo não pode ser desfeito. No primeiro aditivo, o sistema guarda a planilha original como **Planilha inicial**, e as linhas de base passam a avisar que as premissas mudaram. Uma quantidade não pode ser reduzida abaixo do que já foi executado.
:::

Enquanto estiver em rascunho, o aditivo pode ser alterado ou excluído com [[Excluir rascunho]].

## Planilha inicial

A **Planilha inicial** é a cópia congelada da planilha de venda, guardada automaticamente quando o primeiro aditivo é aplicado. A tela compara a venda inicial com a atual, item a item, e marca os itens excluídos e os incluídos por aditivo. A caixa **Só o que mudou** mostra apenas as diferenças.

## Reajustes

Em **Orçamento › Reajustes** é feita a correção anual dos preços de venda pelos índices do contrato.

![Reajuste com os grupos de índices](reajustes.jpg)

1. Defina a **Data-base do orçamento**. Ela fica fixa depois do primeiro reajuste.
2. Clique em [[Novo reajuste]], informe a **Data do reajuste** e a **Descrição** e clique em [[Criar rascunho]].
3. Em **Grupos de índices**, clique em [[Adicionar grupo]] e informe o nome do grupo, o **Índice anterior** e o **Índice atual**. O percentual de reajuste é calculado.
4. Em **Classificação das receitas**, ponha cada receita no seu grupo. A opção **Mostrar só as receitas sem grupo** ajuda a achar as que faltam.
5. Confira o **Preço reajustado** e a variação da venda e clique em [[Aplicar reajuste]].

O primeiro reajuste exige 12 meses desde a data-base, e os seguintes, 12 meses desde o anterior; a tela mostra a partir de quando o próximo é possível. Receitas sem grupo ficam sem reajuste, e o que foi executado antes da data do reajuste mantém o preço anterior.

Depois do reajuste, a Lucratividade e a medição separam a venda em **PI** (a preços iniciais) e **PR** (a parcela do reajuste); veja a seção **PI e PR** em Lucratividade.

## Exportar

As telas de Recursos, Composições, Indireto e Taxas têm o botão [[Exportar]], que gera uma planilha .xlsx ou um arquivo CSV. A composição mês a mês de um custo indireto tem o próprio [[Exportar]], que gera a grade no modelo de importação (capítulo 11). A planilha orçamentária é exportada pelo botão **Baixar planilha atual**, dentro da janela de importação. Na Lucratividade, o [[Exportar Excel]] da aba **Mês a mês** baixa a tabela mês a mês da obra, e o da aba **Mês a mês por serviço** baixa o faturamento, o custo e o resultado de cada serviço, um por aba (seção 7.4).
