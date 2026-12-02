# Acompanhamento

O módulo **Acompanhamento** recebe a produção da obra e a compara com o planejado. A produção chega de três formas: do aplicativo de campo, digitada no próprio web ou importada de uma planilha. Com ela, o sistema mostra o avanço físico, o valor agregado, a medição, a curva S, a produtividade das equipes, as fotos no mapa e os alertas da obra.

## Como a produção é registrada

Cada **lançamento** registra a data, o serviço, a equipe, o encarregado, a quantidade executada e, quando o serviço pede, o material aplicado, o local e as estacas. Só recebem produção os serviços que têm composição vinculada no orçamento; na obra de conserva, os serviços do cadastro da conserva (seção 10.4).

O comportamento de cada serviço segue a **Parametrização** (seção 8.3):

- **Por quantidade:** a produção do dia é informada diretamente.
- **Forma de medir:** nas formas por medida (extensão, extensão × largura e dimensões), o lançamento informa as medidas e o sistema calcula a quantidade.
- **Por viagens:** a produção do dia é a soma das viagens dos caminhões. O serviço não aparece no formulário de lançamento nem na importação; ele é lançado em **Viagens**, no web ou no aplicativo.
- **Local obrigatório:** o lançamento sem local e sem estacas é recusado.
- **Material controlado:** o lançamento pede a quantidade do material, e a tela mostra o consumo previsto por unidade produzida.

### Onde a produção cai no cronograma

Com o local e as estacas, o sistema converte as estacas em metros e lança o realizado na tarefa do cronograma que cobre aquela faixa. Sem local, o realizado vai para as tarefas do serviço pela ordem de início, sem posição no tempo-caminho.

### De onde vem o previsto

O previsto de todas as telas vem da **linha de base vigente** (seção 8.8). Sem ela, as telas avisam **Sem linha de base vigente** e oferecem o botão [[Abrir o cronograma]].

## Lançar produção

A produção é digitada no web pela página **Acompanhamento › Produção**, que fica na seção **Controles** do menu, junto de **Viagens** e **Estoque**. Clique em [[Lançar produção]], no alto da página: o lançamento abre numa janela sobre a lista, para um serviço de cada vez ou vários de uma só vez. A janela fecha no **X** ou na tecla Esc; clicar fora dela não fecha, para não perder o que já foi digitado.

![Lançamento de produção](lancar.jpg)

### Um lançamento

1. Confira a **Data**. Datas futuras não são aceitas.
2. Escolha a **Equipe**. O encarregado dela é preenchido sozinho; ajuste o **Encarregado** se precisar.
3. Escolha o **Serviço**. Abaixo dele aparece quanto já foi executado do total. Se o serviço tem tarefa num único local, o local é preenchido sozinho.
4. Digite a **Quantidade**, com vírgula para as casas decimais, como 1.250,5.
5. Escolha o **Local** e, num eixo, a **Estaca inicial** e a **Estaca final**. Os locais em que o serviço tem tarefa aparecem marcados com **no cronograma**.
6. Se quiser, preencha a **Frente**, anexe **Fotos** (até 20) e abra **Mais detalhes** para a observação e os materiais aplicados.
7. Clique em [[Lançar produção]], no pé do formulário.

O lançamento aparece na lista **Lançamentos do dia**, ao lado do formulário, e na lista da página **Produção** ao fechar a janela. O formulário guarda a equipe, o encarregado, a frente e o local para o próximo lançamento.

:::atencao
Se já existe um lançamento do mesmo serviço, para a mesma equipe, no mesmo dia, o sistema avisa antes de gravar: salvar cria um registro adicional. Confira para não duplicar a produção.
:::

### Serviço com forma de medir

Quando o serviço tem forma de medir (seção 8.3), o campo **Quantidade** sai do formulário e aparece o bloco **Medida do serviço**:

- **Frente de serviço** e **Equipamento**, na obra de conserva. A frente vem sozinha quando o serviço está numa frente só; na frente que lança por equipamento, o equipamento é obrigatório;
- **Lado**, com os nomes dos lados do local escolhido, e **Faixa**, quando o serviço pede;
- as medidas em metros: a **Largura** (extensão × largura) ou o **Comprimento**, a **Largura** e a **Espessura** (dimensões);
- **Choveu no serviço**, quando o serviço pede;
- **Quantidade calculada**, com a conta que deu o resultado.

Na extensão e na extensão × largura, a extensão é a distância entre a estaca inicial e a final. Nas dimensões e na contagem, o lançamento pede uma estaca só, **Estaca (km)**.

![Lançamento de um serviço medido por extensão × largura](conserva-lancar.jpg)

### Vários lançamentos de uma vez

A aba **Em lote** lança a produção de vários serviços do mesmo dia numa tabela:

1. No cabeçalho, informe a **Data** e os valores padrão: **Equipe padrão**, **Encarregado padrão**, **Frente padrão** e **Local padrão**.
2. Digite a **Quantidade** de cada serviço. Enter e as setas andam pela coluna, e é possível colar uma coluna copiada de uma planilha.
3. Ajuste, linha a linha, a equipe, o encarregado, o local e as estacas que forem diferentes do padrão.
4. Clique em [[Registrar N lançamentos]].

![Lançamento em lote](lancar-lote.jpg)

Linhas sem quantidade são ignoradas. O lote é gravado por inteiro ou não é gravado: se uma linha for recusada, nenhuma entra, e a tela mostra o que corrigir.

### Corrigir e excluir

Na lista do dia, clique em [[Editar]] para corrigir um lançamento ou em [[Excluir]] para apagá-lo. O administrador e o engenheiro corrigem qualquer lançamento; o apoio corrige só os que ele criou. Lançamentos que vêm das viagens só mudam pelas viagens.

### Modo campo

O botão [[Modo campo]] abre uma versão do lançamento feita para o celular, sem os menus do sistema. É útil para quem lança pelo navegador do celular, sem o aplicativo de campo.

## Importar produção por planilha

Para trazer a produção de controles em Excel, use a importação:

1. Na página **Produção**, clique em [[Importar planilha]].
2. Clique em [[Baixar modelo (.xlsx)]] e preencha a aba **Produção**, uma linha por lançamento. As colunas estão no capítulo 11.
3. Clique em [[Escolher arquivo]] e escolha o arquivo.
4. Confira a **prévia**: cada linha aparece como **Criar** ou **Erro**, com as mensagens. Nada é gravado antes de você confirmar.
5. Deixe marcada a opção **Criar os encarregados que ainda não existem**, se quiser que os nomes novos virem encarregados da obra.
6. Clique em [[Importar N linhas válidas]].

![Prévia da importação de produção](importar-producao.jpg)

As linhas válidas entram num único lote, com a origem **Importação**. Logo depois, o botão [[Desfazer importação]] remove o lote inteiro, caso algo tenha saído errado.

## Produção

A página **Acompanhamento › Produção** lista todos os lançamentos da obra, de todas as origens: o site, o aplicativo de campo, as viagens e as importações.

![Lista de lançamentos da obra](producao.jpg)

- **Filtros:** período, serviços, equipes, encarregados e origem, além da busca.
- **Detalhe:** clique numa linha para ver o item do orçamento, a equipe, o local e as estacas, os materiais, a tarefa da linha de base e as fotos do lançamento.
- **Corrigir:** no detalhe, [[Editar]] abre o lançamento no formulário; [[Excluir]] apaga, deixando as fotos como avulsas.
- **Exportar:** o botão [[Exportar]] gera uma planilha .xlsx ou um CSV com os lançamentos filtrados.

O cliente vê esta página apenas para consulta.

## Viagens

A página **Acompanhamento › Viagens** reúne as fichas de viagens dos caminhões: uma ficha por veículo e por dia, com as viagens feitas. Nos serviços lançados por viagens, a produção do dia é a soma das viagens.

![Fichas e viagens do período](viagens.jpg)

A tabela mostra cada viagem com o veículo, o motorista, o equipamento de carga (a máquina que carregou o caminhão), o serviço, a origem e o destino com as estacas, o horário, a quantidade, a **DMT** e a nota ou o ticket, além de quem lançou. O topo traz o total do período por serviço.

O botão [[Exportar]] leva as viagens filtradas para uma planilha. No Excel, a aba **Por equip. de carga** soma, para cada equipamento de carga e serviço, as viagens, o volume, a DMT média e o momento de transporte.

### Lançar ou corrigir uma ficha

1. Clique em [[Nova ficha]], ou clique numa linha para abrir a ficha existente.
2. Informe a **Data**, o **Veículo**, o **Motorista**, o **Encarregado** e a **Equipe**.
3. Clique em [[Adicionar viagem]] para cada carga. A nova viagem repete os dados da anterior.
4. Em cada viagem, informe o serviço, a origem, a estaca de carga (quando a origem é a pista), o destino, a estaca de descarga (quando o destino é a pista), a máquina que carregou, os horários, a quantidade, o material (quando a unidade dele é diferente da do serviço) e a nota ou o ticket.
5. Confira a **DMT (km)** e clique em [[Gravar ficha]].

![Ficha de viagens de um caminhão](ficha-viagens.jpg)

### Como a DMT é calculada

1. Se existe uma **distância fixa** cadastrada para o par origem → destino, ela vale. O par tem sentido: A → B não vale para B → A.
2. Se não, e se a origem e o destino estão no mesmo eixo, a DMT é o acesso da origem, mais a distância entre as estacas ao longo do eixo, mais o acesso do destino. A pista entra com a estaca da própria viagem e acesso zero.
3. Se nenhum dos dois casos se aplica, a viagem fica **sem DMT**.

O lápis **Ajustar a DMT** permite digitar outra distância numa viagem; a calculada continua guardada ao lado, e a viagem aparece como **ajustada**. Os cadastros que alimentam a DMT ficam em **Origens e destinos** (seção 9.14).

## Estoque

A página **Estoque** controla o material guardado na obra: os **tanques** de material betuminoso e os **depósitos** de agregado, solo e outros materiais a granel. Cada um fica num ponto do mapa.

A tela tem o resumo no alto (quantos estão em uso, quantos estão abaixo do mínimo, quantos estão zerados e a menor autonomia em dias), o mapa à esquerda e a lista à direita, com a barra de nível de cada um. No mapa, cada tanque aparece desenhado no formato do cadastro e cada depósito, como um monte; o desenho fica cheio na proporção do estoque e toma a cor da situação: verde com folga, amarelo quando o saldo está até 20% acima do estoque mínimo e vermelho quando está no mínimo ou abaixo dele. A barra da lista e a ficha usam as mesmas cores. O traçado da obra aparece ao fundo com as marcações definidas em cada local (km, estaca ou a unidade própria), que se adensam conforme o mapa é aproximado; elas também aparecem no mapa de marcar o ponto, no cadastro. Clicar num nome ou num desenho abre a ficha, com o saldo, os botões de lançamento e o extrato.

### Cadastrar um tanque

1. Clique em [[Novo tanque]].
2. Informe o **Nome** e o **Material guardado**, entre os materiais da obra (Orçamento › Recursos).
3. Escolha o **Formato do tanque** pelo desenho, informe as medidas **internas**, em centímetros, e escolha também pelo desenho os **Tampos** (as pontas do tanque deitado) ou o **Fundo** (do tanque em pé).
4. Confira a **Capacidade calculada** com a placa do tanque.
5. Em **A régua mede**, diga se a régua mede o líquido (do fundo para cima) ou o vazio (da boca de medição para baixo). No segundo caso, informe a altura da boca até o fundo.
6. Se quiser, informe o **Estoque mínimo** e a **Densidade**.
7. Clique no mapa para marcar onde o tanque fica. O alfinete pode ser arrastado.
8. Clique em [[Cadastrar tanque]].

Formatos aceitos:

| Formato | Medidas | Tampos ou fundo |
|---|---|---|
| Cilíndrico horizontal | diâmetro e comprimento do costado | planos, abaulados (informando a flecha), semielípticos 2:1, hemisféricos ou torisféricos |
| Cilíndrico vertical | diâmetro e altura do costado | fundo plano, cônico ou abaulado |
| Elíptico horizontal | largura, altura e comprimento | planos ou abaulados |
| Oval (lados retos com semicírculos) | largura, altura e comprimento | planos ou abaulados |
| Retangular | comprimento, largura e altura | não se aplica |
| Tabela do fabricante | pares altura × volume, colados da planilha | cobre qualquer outro tanque |

:::nota
A capacidade depende das medidas informadas. Use as medidas internas: o diâmetro externo dá cerca de 1% a mais. Tanque desnivelado ou com serpentina deve ser cadastrado pela tabela do fabricante.
:::

### Cadastrar um depósito

Clique em [[Novo depósito]] e informe o nome, o material, a unidade de controle, a capacidade, o estoque mínimo e o ponto no mapa.

### O saldo

O saldo do tanque é em litros. O do depósito é na unidade do material.

A **leitura** é o ponto de partida do saldo: o saldo é a quantidade da última leitura marcada para ajustar, mais as entradas e menos as saídas lançadas depois dela. A primeira leitura de um tanque que já tem produto é o saldo inicial.

- **Registrar leitura:** no tanque, digite o número lido na régua, em centímetros; o sistema converte em litros. No depósito, digite a quantidade medida no monte. A tela mostra o medido, o saldo pelos lançamentos e a diferença. Deixe marcado **Ajustar o saldo para o medido**; desmarque para registrar só uma conferência.
- **Lançar entrada:** a quantidade recebida, a nota ou o ticket e o fornecedor. No tanque, a quantidade pode ser informada em toneladas, e o sistema converte em litros pela densidade.
- **Lançar saída:** a quantidade e o destino.

A diferença de cada leitura é calculada e aparece no extrato. Corrigir ou excluir um lançamento antigo não altera o saldo atual quando há uma leitura depois dele: muda só a diferença apurada naquela leitura.

Os status são **Normal**, **Baixo** (saldo no estoque mínimo ou abaixo), **Zerado**, **Negativo** e **Sem saldo** (cadastrado e ainda sem leitura nem lançamento). O saldo negativo não é bloqueado, porque a nota costuma chegar depois; ele indica que falta lançar uma entrada ou uma leitura.

A **autonomia** é o saldo dividido pela média diária das saídas dos últimos 14 dias.

### Tabela de controle do tanque

Na ficha do tanque, clique em [[Imprimir tabela]]. Sai uma folha de uma página só, para ficar ao lado do tanque, com as medidas, o ábaco (a curva da régua pelos litros) e a tabela centímetro a centímetro, com os litros acumulados e os litros por centímetro. Em tanque muito alto a tabela sai de 2 em 2 cm, para caber na página. Quando a régua mede o vazio, a tabela é montada pelo número do vazio.

O estoque não baixa sozinho pela produção nem pelas viagens: as saídas são lançadas nesta página.

## Dashboard

O **Dashboard** é o painel gerencial da obra.

![Dashboard da obra](dashboard.jpg)

- **Filtros:** período (7, 30 ou 90 dias, ou outro) e serviço.
- **Indicadores:** avanço físico, dias com produção, equipes que lançaram hoje e na semana, cobertura de fotos e alertas críticos. Com um serviço escolhido, aparecem a produção no período e o ritmo por dia.
- **Prazo e avanço:** a curva S, os alertas abertos e a faixa da obra, que mostra onde cada serviço já foi executado ao longo do eixo.
- **Serviços:** o previsto e realizado até hoje e no período, a aderência de cada serviço ao plano e o quadro de previsto e realizado por serviço, com a quantidade total, a planejada e a realizada.
- **Equipes:** a produtividade de cada equipe contra a meta da composição.
- **Registros de campo:** os últimos lançamentos, o calendário de cobertura de fotos e o mapa das fotos.

:::nota
Na aderência à meta, entre 90% e 110% a equipe está no alvo; entre 70% e 89% ou entre 111% e 130%, pede atenção; abaixo de 70%, está atrasada; acima de 130%, vale revisar a produtividade da composição.
:::

## Calendário de produção

O **Calendário** mostra, mês a mês, o previsto e o realizado de cada serviço, dia a dia, com o total do mês. O dia de hoje fica em destaque.

![Calendário de previsto e realizado](calendario-producao.jpg)

O botão [[Exportar para Excel]] gera a **Programação Mensal** do período escolhido (a obra toda, o mês do calendário ou os meses marcados), com as linhas de previsto e realizado de cada atividade. É a programação que costuma ir para a fiscalização e para as equipes.

## Previsto e realizado

A página **Previsto e realizado** compara, serviço a serviço, a quantidade prevista com a realizada.

![Previsto e realizado por serviço](comparativo.jpg)

A tabela traz a quantidade prevista no total e até hoje, a realizada, o avanço, os dias previstos e realizados, o **Desvio (dias)** e a **Situação**: sem plano, não iniciado, em andamento, no prazo, em risco, atrasado, adiantado ou concluído.

Ao clicar num serviço, a curva S dele aparece com duas projeções:

- **Média atual:** quando o serviço termina se mantiver a produção média dos últimos 15 dias trabalhados;
- **Média necessária:** a produção por dia necessária para terminar no prazo da linha de base.

![Curva S de um serviço com as projeções](curva-servico.jpg)

A exportação gera um PDF com um relatório por serviço, uma planilha .xlsx com uma aba por serviço ou um CSV.

:::nota
O cliente vê esta página sem o desvio, a situação, as projeções e os valores em reais.
:::

## Valor agregado e medição

A página **Valor agregado** mostra quanto a obra executou em valor e prepara a medição do período.

![Valor agregado e medição do período](valor-agregado.jpg)

- **Indicadores:** receita executada, custo executado (produzido, indireto e impostos), margem e medição do período.
- **Curva S** da receita e do custo, previstos e executados.
- **Previsto e executado por serviço** no período.
- **Medição unitária do período:** para cada item da planilha, a quantidade contratual, o avanço no período, a quantidade medida, a venda unitária e o valor medido.

O avanço de um serviço no período é a produção do período dividida pela quantidade do serviço. Esse percentual é aplicado à quantidade contratual de cada receita ligada ao serviço. O que passa de 100% do serviço não agrega valor até um aditivo, e aparece separado como **Executado além do contrato**.

Os serviços ligados ao indireto são medidos pelo tempo da tarefa de indireto na linha de base, e não por produção. O percentual também é aplicado à quantidade contratual de cada receita do serviço:

| Tarefa de indireto | Avanço no período |
|---|---|
| Contínuo com a receita na mesma lógica do custo, pontual e parcelado | As semanas da barra que caem no período, divididas pelo total de semanas da barra. |
| Mês a mês com a receita na mesma lógica do custo | A receita planejada das semanas do período dividida pela receita total da tarefa (sem receita, pelo custo). Um mês com mais insumos na grade mede mais. |
| Contínuo ou mês a mês com a receita no ritmo dos serviços diretos | A medição dos serviços diretos no período dividida pela venda total deles no contrato. |

Na curva S do valor agregado, o indireto mês a mês segue o custo e a receita de cada mês da grade, repartidos pelas semanas no cálculo do cronograma (seção 8.10); os outros indiretos são repartidos por igual entre as semanas da barra.

### Exportar a medição

1. Escolha o **Período** e, se quiser, um serviço.
2. Clique em [[Exportar para Excel]].

A planilha da medição tem:

- a aba **Medição**, com o resumo por serviço e o total medido;
- uma aba de **memória de cálculo** por item, com a produção dia a dia, as estacas, os materiais, as equipes e as observações;
- nos serviços lançados por viagens, a memória vira o **quadro de distribuição das viagens**: origem e destino com as estacas, número de viagens, volume, DMT, momento de transporte e faixa de DMT, com o resumo por faixa, o **Total por equipamento de carga** e a relação das viagens uma a uma, com o equipamento que carregou cada uma;
- a aba **Equip. de carga**, quando há viagens no período, com o total de cada equipamento de carga por serviço;
- a aba **Fotos**, com o relatório fotográfico do período.

## Fotos e mapa

A página **Fotos e mapa** mostra as fotos da obra em grade, no mapa ou nas duas formas lado a lado.

![Fotos da obra no mapa](fotos.jpg)

- **Filtros:** período, serviços e **Só fotos com GPS**.
- **Mapa:** camadas de satélite, rodovias, os trechos da obra e a **Sequência de ataque**, que liga a primeira à última foto do dia de cada frente. Os trechos são os eixos com traçado e as áreas com contorno vinculados em **Planejamento › Locais** (seção 8.6); as áreas aparecem preenchidas na cor do local. Os pontos das fotos ficam sempre por cima do traçado e podem ter a cor da equipe ou do serviço. Fotos muito próximas se juntam num círculo com a contagem; clique nele para aproximar.
- Clique numa foto para ampliá-la.

As fotos chegam do aplicativo de campo e do lançamento no web. O administrador pode excluir fotos.

## Performance de equipes

A página **Performance** analisa a produtividade das equipes e dos encarregados num serviço.

![Performance das equipes num serviço](performance.jpg)

Escolha **Agrupar por** (equipes ou encarregados), o **Serviço** e o **Período**. A tela mostra a média, a mediana e o melhor dia, os dias trabalhados, a **Aderência à meta** da composição e a **Tendência**, além da produção diária, do mapa de calor, do ranking e do comparativo entre equipes. Clicar numa equipe põe o foco nela. O mapa de calor mostra um mês de calendário por vez; quando o período passa de um mês, as setas levam ao mês anterior ou ao seguinte, e os dias fora do período aparecem apagados.

:::dica
A média também é comparada com a mediana histórica de outras obras da empresa no mesmo serviço, o que ajuda a revisar a produtividade usada nas composições.
:::

## Equipes e encarregados

É a mesma tela descrita na seção 8.5, com as equipes, a ordem de prioridade, os encarregados e o número de lançamentos de cada um.

## Origens e destinos

Em **Acompanhamento › Origens e destinos** ficam os locais de carga e de descarga das viagens e as distâncias usadas no cálculo da DMT.

![Locais de carga e descarga e distâncias fixas](transporte.jpg)

### Locais de carga e descarga

1. Clique em [[Criar pista dos eixos]] para criar, de uma vez, um local **Pista** para cada eixo da obra. Na pista, a estaca é informada em cada viagem.
2. Para os demais locais, informe o **Nome** (por exemplo, Jazida km 8), o **Tipo** (jazida, caixa de empréstimo, usina, central de concreto, bota-fora, depósito ou outro), o **Trecho**, a **Estaca do acesso**, onde o acesso encontra o eixo, e o **Acesso (km)**, a distância do local até o eixo.
3. Clique em [[Incluir local]].

As alterações na tabela são gravadas ao sair do campo. Local que saiu de uso deve ser desmarcado em **Ativo**, para não perder o histórico das viagens.

### Distâncias fixas

Para os pares que não se ligam pelo eixo, como uma usina distante ou um local de outro trecho, cadastre a distância fixa: escolha a **Origem** e o **Destino**, informe a **Distância (km)** e clique em [[Incluir distância]]. A distância fixa vale no lugar do cálculo pelo eixo, só no sentido cadastrado.

## Alertas

A página **Alertas** reúne os pontos que pedem atenção na obra, calculados a partir do plano e da produção.

![Alertas da obra](alertas.jpg)

| Alerta | Gravidade | Quando aparece |
|---|---|---|
| Desvio de quantidade | Crítico abaixo de 40% do esperado; aviso abaixo de 70% | Avanço do serviço comparado com o esperado para hoje. |
| Desvio de prazo | Crítico | Projeção de atraso maior que 7 dias. |
| Produtividade abaixo da meta | Aviso | Equipe com 5 ou mais dias trabalhados e produção típica abaixo de 60% da meta da composição. |
| Sem evidência fotográfica | Informativo | Lançamentos dos últimos 7 dias sem foto. |
| Lançamentos sem equipe | Informativo | Lançamentos sem equipe nos últimos 7 dias. |
| Prazo de demanda | Atenção quando vence em menos de 6 h; crítico quando venceu | Um por item de demanda do cliente pendente. Some quando o item é atendido ou cancelado (seção 10.7). |
| Diário de obra pendente | Informativo para ontem; atenção para os dias anteriores | Um por dia dos últimos 7 com lançamento e sem diário aprovado, na obra de conserva e na que já tem diário. Some quando o diário é aprovado (seção 10.9). |

Em cada alerta é possível [[Silenciar por 7 dias]], [[Resolver]] ou [[Reabrir]]. O botão [[Recalcular]] confere a obra de novo na hora. Os filtros separam os alertas abertos, silenciados e resolvidos, e os críticos, os avisos e os informativos.

## O que o cliente vê

O usuário com papel Cliente acompanha a obra sem lançar nada e sem ver valores. No Acompanhamento ele tem acesso a:

- **Calendário** de previsto e realizado;
- **Produção**, para consulta;
- **Fotos e mapa**;
- **Previsto e realizado**, sem desvios, situação, projeções e valores em reais.

Na obra de conserva, o cliente vê também os diários de obra aprovados, com o PDF (seção 10.9), e as medições fechadas, com o boletim (seção 10.11). Ele não vê as demandas, a programação semanal nem o mapa da rodovia.

## Vínculo com o SIGA

Esta página só aparece para empresa que tem a integração com o SIGA habilitada (Gerencial › Integrações). Nela você diz de qual projeto do SIGA vem a produção da obra e a que cadastro do InfraWork corresponde cada cadastro de lá.

Com a obra vinculada, a produção é lançada no SIGA e o InfraWork a lê sozinho a cada 10 minutos. Na página **Produção** aparece o selo **Fonte: SIGA**. Enquanto a gravação no SIGA estiver desligada, os botões de lançar e importar ficam desligados e os lançamentos que vieram de lá não são alterados nem excluídos aqui.

### Ligar a obra a um projeto

1. Em **Acompanhamento › Vínculo com o SIGA**, escolha o **Projeto**.
2. Se quiser trazer só a produção a partir de uma data, informe **Trazer a partir de**.
3. Clique em [[Vincular]].

Use [[Atualizar agora]] para ler o SIGA na hora. [[Trocar projeto]] e [[Desfazer o vínculo]] tiram da obra a produção que veio do projeto atual; os lançamentos continuam no SIGA.

### Vincular serviços, equipes, encarregados e locais

A seção **Cadastros** lista o que o projeto usa no SIGA, com quantos lançamentos cada item tem, em quatro abas:

| Aba | Liga a | Observação |
|---|---|---|
| Serviços | um serviço do orçamento que tenha composição | o **Fator** converte a unidade do SIGA para a do plano (quantidade aqui = quantidade do SIGA × fator) |
| Equipes | uma equipe da obra | [[Trazer equipes e encarregados do SIGA]] cria as que faltam, já vinculadas |
| Encarregados | um encarregado da obra | |
| Locais | um local da obra | com o local vinculado a um eixo, a estaca digitada no SIGA vira posição quando o texto permite |

Escolha o registro do InfraWork na linha; a mudança é gravada na hora e vale também para os lançamentos que já tinham vindo. O que está sem vínculo aparece com **Sem vínculo**, e o número ao lado do nome da aba diz quantos faltam.

Um serviço do SIGA que não faz parte do orçamento pode ser marcado como **Fora do orçamento**: a produção dele continua aparecendo, mas não conta como pendência.

Os serviços com o selo **Carreteiro** são os das fichas de carreteiro, e o número ao lado conta viagens. Eles não são pendência: ficam como **Só no SIGA** até você decidir acompanhar algum por viagem. Para as viagens de um deles virarem produção da obra:

1. Em **Planejamento › Parametrização**, marque o serviço do orçamento como **lançado por viagens**.
2. Aqui, na aba Serviços, ligue o serviço do carreteiro a esse serviço do orçamento e informe o **Fator**, se as unidades forem diferentes.

A situação passa a **Vira produção**: a cada leitura, a produção do dia é a soma dos volumes das viagens daquele serviço vezes o fator. Contam as fichas lançadas pelo aplicativo de campo e as lançadas direto no SIGA; ficha excluída lá deixa de contar. **Não vira produção** avisa que o serviço do orçamento ligado ainda não está marcado como lançado por viagens.

:::atencao
Produção de serviço sem vínculo entra com o nome que veio do SIGA e não conta no previsto e realizado. Vincule os serviços antes de analisar o avanço.
:::

### Gravação no SIGA

A seção **Gravação no SIGA** diz o que a obra grava no SIGA pelo InfraWork. Cada módulo tem o seu modo, e só o administrador da empresa muda:

| Módulo | O que é |
|---|---|
| Produção | O lançamento de produção, no web e no aplicativo de campo |
| Carreteiro | A ficha do caminhão com as viagens do dia, no aplicativo de campo. A do caminhão de terceiro serve ao pagamento do carreteiro; as viagens do caminhão da frota própria entram na linha do dia da Parte Diária dele |
| Parte Diária | O boletim diário do equipamento, no aplicativo de campo: as linhas do dia da máquina ou do veículo (por horímetro ou odômetro) e o período do equipamento de pequeno porte. Serve à medição de locação |

Na Produção:

| Modo | O que acontece |
|---|---|
| Desligada | A produção é lançada no SIGA. O web e o aplicativo de campo só consultam |
| Simulação | O web e o aplicativo aceitam lançamento, mas nada vai para o SIGA: a lista mostra a linha que seria gravada. Serve para conferir antes de ligar |
| Ligada | O que é lançado, alterado ou excluído aqui é gravado no SIGA, com o nome do usuário de lá |

No Carreteiro e na Parte Diária:

| Modo | O que acontece |
|---|---|
| Desligada | O cartão do módulo fica apagado no aplicativo de campo |
| Simulação | O aplicativo confere o lançamento no SIGA e calcula os valores, mas não grava. O resultado aparece em **Lançamentos no SIGA** |
| Ligada | O que o aplicativo envia é gravado no SIGA, com o que é calculado lá (número e valor da ficha, medição inicial, km real, valor do período) |

Um módulo não depende do outro: a obra pode ter o Carreteiro ligado e a Produção ainda lançada no SIGA.

Na Parte Diária valem o perfil e as permissões que a pessoa tem no SIGA: lançam o chefe de equipe, o suporte ligado a um chefe e os administradores, e cada um vê os equipamentos transferidos para o seu chefe.

Para lançar em obra com a gravação ligada ou em simulação:

- o seu usuário precisa estar ligado ao usuário do SIGA (veja **Usuário no SIGA**, em Gerencial › Usuários);
- o serviço, a equipe, o encarregado e o local do lançamento precisam estar vinculados na seção **Cadastros**.

Se faltar algum desses, o lançamento é recusado na hora, com o que falta.

A lista da seção mostra cada envio:

| Situação | Significado |
|---|---|
| A enviar | Está na fila. Vai sozinho em instantes; [[Enviar agora]] adianta |
| Gravado no SIGA | Foi. **ver a linha inteira** mostra o que foi gravado; no lançamento que nasceu no SIGA, só o que mudou, com o antes e o depois |
| Simulado | Em simulação: é o que seria gravado |
| Não foi | Falhou, com o motivo. O sistema tenta de novo sozinho; depois de 5 tentativas, use a seta para tentar de novo |

A lixeira de um envio que falhou **desiste do envio**: o lançamento que nunca chegou ao SIGA é excluído do InfraWork, e o que já existe lá volta a ser o que está lá.

:::nota
Nada é apagado no SIGA. Excluir um lançamento aqui marca o lançamento como excluído lá, com o nome de quem excluiu.
:::

:::atencao
Em simulação o lançamento fica só no InfraWork e conta na produção da obra. Exclua os lançamentos de teste depois de conferir.
:::

## Lançamentos no SIGA

Em **Acompanhamento › Lançamentos no SIGA** (só em empresa com a integração) ficam as fichas de carreteiro e as partes diárias que o aplicativo de campo enviou nesta obra: quando, quem lançou, o número e o valor (quando houver) e a situação. O filtro do alto separa **Carreteiro** e **Parte Diária**.

| Situação | Significado |
|---|---|
| Gravado no SIGA | O lançamento está no SIGA, com os valores mostrados |
| Simulado | O módulo está em simulação: o lançamento foi conferido e calculado, sem gravar |
| Aguardando | Ficha de caminhão da frota própria que chegou antes da parte diária do caminhão no dia. Está guardada no InfraWork e entra sozinha no SIGA quando a parte diária for lançada; a linha diz o que falta |
| Não gravado | A ficha esperou a parte diária e não entrou: passou de 60 dias, ou o SIGA recusou na hora de entrar (a linha diz o motivo). As viagens precisam ser lançadas de novo |

As viagens do caminhão da frota própria não têm ficha de carreteiro no SIGA: ficam na linha do dia da parte diária do caminhão, e o número da ficha vai nessa linha. O lançamento aparece aqui com **(frota própria)** ao lado do caminhão. A ficha que espera é gravada quando a parte diária é enviada pelo aplicativo ou, se a parte diária for lançada no SIGA, na leitura automática de 10 minutos.

**ver as viagens** mostra cada viagem com o volume, o DT calculado, o DT pago e o valor, como foram gravados (ou como seriam, em simulação). Na parte diária, **ver as linhas** mostra o horário, a medição inicial e a final e o km real de cada linha do dia; no pequeno porte, **ver o período** mostra as datas, o valor e a quantidade de dias. **Linha completa** traz todos os campos. A página é só de consulta: depois de enviado, o lançamento é alterado ou excluído no SIGA.
