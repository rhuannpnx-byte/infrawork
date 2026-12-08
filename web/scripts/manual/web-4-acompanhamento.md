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
4. Em cada viagem, informe o serviço, a origem, a estaca de carga (quando a origem é a pista ou o empréstimo), o destino, a estaca de descarga (quando o destino é a pista ou o empréstimo), a máquina que carregou, os horários, a quantidade, o material (quando a unidade dele é diferente da do serviço) e a nota ou o ticket.
5. Confira a **DMT (km)** e clique em [[Gravar ficha]].

![Ficha de viagens de um caminhão](ficha-viagens.jpg)

### Como a DMT é calculada

1. Se existe uma **distância fixa** cadastrada para o par origem → destino, ela vale. O par tem sentido: A → B não vale para B → A.
2. Se não, e se a origem e o destino estão no mesmo eixo, a DMT é o acesso da origem, mais a distância entre as estacas ao longo do eixo, mais o acesso do destino. A pista e o empréstimo entram com a estaca da própria viagem e acesso zero.
3. Se nenhum dos dois casos se aplica, a viagem fica **sem DMT**.

O lápis **Ajustar a DMT** permite digitar outra distância numa viagem; a calculada continua guardada ao lado, e a viagem aparece como **ajustada**. Os cadastros que alimentam a DMT ficam em **Origens e destinos** (seção 9.14).

## Estoque

A página **Estoque** controla o material e o combustível guardados na obra: os **tanques** de material betuminoso ou de combustível e os **depósitos** de agregado, solo e outros materiais a granel. Cada um fica num ponto do mapa.

A tela tem o resumo no alto (quantos estão em uso, quantos estão abaixo do mínimo, quantos estão zerados e a menor autonomia em dias), o mapa à esquerda e a lista à direita, com a barra de nível de cada um. No mapa, cada tanque aparece desenhado no formato do cadastro e cada depósito, como um monte; o desenho fica cheio na proporção do estoque e toma a cor da situação: verde com folga, amarelo quando o saldo está até 20% acima do estoque mínimo e vermelho quando está no mínimo ou abaixo dele. Quando tanques ou depósitos ficam tão perto que os desenhos se cobririam (como os tanques de uma usina), eles se afastam em volta do local, em fileiras, e cada um fica ligado ao seu ponto por uma linha; aproximando o mapa até haver espaço, cada desenho volta para cima do seu ponto. A barra da lista e a ficha usam as mesmas cores. O traçado da obra aparece ao fundo com as marcações definidas em cada local (km, estaca ou a unidade própria), que se adensam conforme o mapa é aproximado; elas também aparecem no mapa de marcar o ponto, no cadastro. Clicar num nome ou num desenho abre a ficha, com o saldo, os botões de lançamento e o extrato.

### Cadastrar um tanque

1. Clique em [[Novo tanque]].
2. Informe o **Nome** e o **Material ou combustível guardado**, entre os recursos da obra (Orçamento › Recursos). Combustível fica sempre em tanque.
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

O estoque não baixa sozinho pela produção nem pelas viagens: as saídas são lançadas nesta página. O que a produção pede pela composição, comparado com as saídas, aparece no Dashboard, no bloco **Materiais e combustível**.

## Dashboard

O **Dashboard** é o painel gerencial da obra.

![Dashboard da obra](dashboard.jpg)

- **Filtros:** período (7, 30 ou 90 dias, ou outro) e serviço. O período é o mesmo no Dashboard, no Previsto e realizado e na Performance.
- **Indicadores:** avanço físico, dias com produção, equipes que lançaram hoje e na semana, cobertura de fotos e alertas críticos.
- **Prazo e avanço:** a curva S da obra em valor, com a faixa do período em destaque; embaixo dela, o **Acumulado** (do início da obra até o fim do período) e o **Período**, executado contra previsto, em reais. Ao lado, os alertas abertos; embaixo, a faixa da obra, que mostra onde cada serviço já foi executado ao longo do eixo.
- **Serviços:** a lista dos serviços com os sinais de cada um, do mais atrasado para o menos atrasado (veja Previsto e realizado). Clique num serviço para abrir o painel dele.
- **Materiais e combustível:** o consumo pela composição, o lançado e o que saiu do estoque (veja abaixo).
- **Equipes:** a produtividade de cada equipe, pela média por dia trabalhado, contra a meta da composição.
- **Registros de campo:** os últimos lançamentos, o calendário de cobertura de fotos e o mapa das fotos.

Com um serviço escolhido no filtro, o grupo **Serviço** mostra o painel do serviço (veja Previsto e realizado) no lugar da curva S da obra e da lista.

O que junta serviços diferentes fica sempre em reais ou em dias: a quantidade de um serviço em m³ não se soma à de outro em metros.

:::nota
Na produtividade contra a meta, entre 90% e 110% a equipe está no alvo (verde); entre 70% e 89% ou entre 111% e 130%, pede atenção (amarelo); abaixo de 70% ou acima de 130%, vermelho. Acima de 130%, vale revisar a produtividade da composição.
:::

### Materiais e combustível

O bloco **Materiais e combustível** compara, no período do filtro, o que a produção deveria ter consumido com o que a obra consumiu.

![Materiais e combustível no Dashboard](dashboard-consumo.jpg)

- **Materiais:** os materiais dos serviços com **controle de material** (Planejamento › Parametrização), um por linha. **Pela composição** é o que a produção do período pede pela composição de cada serviço; **Lançado** é o material informado nos lançamentos de produção; **Saiu do estoque** são as saídas dos tanques e depósitos desse material. As duas últimas colunas dão a diferença do lançado e do estoque sobre a composição.
- **Combustível:** o que as composições de todos os serviços produzidos pedem e o que saiu dos tanques de combustível.

Clique na seta ao lado do nome para abrir o detalhe: os serviços, com a quantidade produzida, os lançamentos sem o material e o que cada um pede pela composição; os outros serviços que consomem o material pela composição sem controlá-lo; e cada tanque ou depósito, com a saída.

Como as contas são feitas:

- A conta da composição é a mesma do custo do serviço. No material, o consumo por unidade informado na composição ou, sem ele, a quantidade por dia dividida pela produção diária. No combustível, os litros por dia do item de combustível ou, sem quantidade nele, os dos equipamentos (quantidade × consumo em L/h × horas por dia × índice), divididos pela produção diária.
- A saída do estoque não diz para qual serviço foi. Por isso a comparação com o estoque é por material e soma os serviços que controlam o material e os outros que o consomem pela composição.
- Tudo fica na unidade do material: toneladas e quilos se convertem entre si, assim como metros cúbicos e litros. A saída do tanque, em litros, vira massa pela densidade informada na saída ou, sem ela, pela do tanque; sem densidade, a saída aparece à parte, em litros.
- A saída de combustível inclui o que não passa pela produção, como os veículos de apoio e da administração.

:::nota
Até 5% de diferença sobre a composição, o número fica neutro; acima de 5%, para mais ou para menos, aparece em amarelo; acima de 10%, em vermelho.
:::

## Calendário de produção

O **Calendário** mostra, mês a mês, o previsto e o realizado de cada serviço, dia a dia, com o total do mês. O dia de hoje fica em destaque.

![Calendário de previsto e realizado](calendario-producao.jpg)

O botão [[Exportar para Excel]] gera a **Programação Mensal** do período escolhido (a obra toda, o mês do calendário ou os meses marcados), com as linhas de previsto e realizado de cada atividade. É a programação que costuma ir para a fiscalização e para as equipes.

## Previsto e realizado

A página **Previsto e realizado** responde, serviço a serviço, como cada um vai: se termina no prazo, quanto andou e onde perdeu produção. No alto ficam o **Período** e o **Serviço**; sem serviço escolhido, aparece a curva S da obra em valor e, embaixo, a lista dos serviços.

![Lista dos serviços com os sinais de cada um](comparativo.jpg)

A lista traz, para cada serviço:

- **Situação:** sem plano, não iniciado, em andamento, no prazo, em risco, atrasado, adiantado ou concluído, pela posição acumulada até hoje;
- **Atraso previsto:** quantos dias depois do fim da linha de base o serviço termina se mantiver o ritmo de agora, com a seta de quanto isso mudou nos últimos 15 dias de trabalho;
- **Acumulado** e **Período:** o executado contra o previsto, em percentual do total do serviço;
- **Produtividade:** a produção por equipe por dia trabalhado contra a meta;
- **Perda no período:** quanto do previsto do período ficou sem fazer, numa barra de três partes: dia parado, equipe a menos e rendimento.

A lista vem do serviço mais atrasado para o menos atrasado. Clique num serviço para abrir o painel dele; [[Ver todos os serviços]] volta à lista. A exportação gera um PDF com um relatório por serviço, uma planilha .xlsx com uma aba por serviço ou um CSV, com os mesmos números da tela.

### O painel do serviço

O painel junta numa tela a resposta para um serviço: prazo, avanço, onde se perdeu produção e o ritmo dia a dia. Ele aparece aqui, no Dashboard com um serviço no filtro e no aplicativo de campo, sempre com a mesma conta. Cada número tem um botão (i) que explica de onde ele vem.

![Painel de um serviço](curva-servico.jpg)

- **Atraso previsto**, no alto: fim projetado menos fim do plano, em dias corridos. O fim projetado consome o que falta do serviço no ritmo da **média de 15 dias** (a produção dos últimos 15 dias em que o serviço podia trabalhar, dividida por esses dias; dia parado conta como zero), andando só pelos dias em que o serviço pode trabalhar: os dias programados na linha de base e, depois do fim previsto, os dias úteis do calendário da obra. Sem nenhuma produção nesses 15 dias, o painel diz **parado** em vez de inventar uma data.
- **Curva S** do serviço, em quantidade, com o previsto, o executado, a projeção, o fim do plano, o fim projetado e a faixa do período.
- **Acumulado** e **Período**, real contra previsto: a barra é o executado e o traço, o previsto.
- **Produtividade**, real contra meta. A **meta** é a produção diária da composição, de uma equipe; o que a linha de base pede é o **previsto**.
- **Do plano ao real:** a diferença entre o previsto e o executado no período, em quantidade, em degraus. **Dia parado** é o previsto dos dias programados em que não houve produção; **Equipe a menos** (ou a mais) é o que muda por trabalhar com menos equipes do que o plano previa; **Meta das equipes** é a meta vezes as equipes que trabalharam, nos dias com produção; **Rendimento** é o produzido menos a meta das equipes. Quando o plano pede por equipe um valor diferente da meta (coeficiente da tarefa, jornada parcial, fator do mês), aparece o degrau **Plano acima** ou **abaixo da meta**, que não é perda. Os dias em que o serviço já estava concluído e os dias com produção que o plano não programava também aparecem à parte. A soma sempre fecha.
- **Ritmo:** uma coluna por dia de trabalho. O contorno é a meta das equipes que trabalharam; o preenchido é o produzido, um bloco por equipe; o tracejado é o que o plano pede; a linha é a média de 15 dias. Coluna vazia é dia parado. Em período de mais de 60 dias, as colunas são por semana.

| Cor | Acumulado e Período (contra o previsto) | Produtividade (contra a meta) | Atraso previsto |
|---|---|---|---|
| Verde | 95% ou mais | de 90% a 110% | no prazo ou adiantado |
| Amarelo | de 70% a 94% | de 70% a 89% ou de 111% a 130% | até 7 dias |
| Vermelho | abaixo de 70% | abaixo de 70% ou acima de 130% | mais de 7 dias, parado ou sem previsão |

:::nota
Hoje só entra na conta depois que tiver lançamento: o lançamento costuma chegar no fim do dia, e contar hoje como parado faria a média e o atraso mudarem ao longo do dia. A **Situação** e o **Atraso previsto** respondem perguntas diferentes (onde o serviço está e onde ele termina no ritmo de agora) e podem divergir.
:::

:::nota
O cliente vê esta página na versão simples: a quantidade prevista e a realizada de cada serviço e a curva S do serviço escolhido, sem a situação, o atraso previsto e os valores em reais.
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

A página **Performance** mostra quem produziu num serviço e quanto rendeu contra a meta, no período. É o degrau **Rendimento** do painel do serviço aberto por equipe ou por encarregado.

![Performance das equipes num serviço](performance.jpg)

Escolha o **Serviço**, o **Período** e **Abrir por** (equipes ou encarregados). A tela mostra:

- a **Produtividade** do serviço, real contra meta, e o **Rendimento** do período, em quantidade;
- uma linha por equipe (ou encarregado), com a média por dia trabalhado contra a meta, os dias trabalhados, a parte dela no rendimento e a seta de quanto a média mudou nos últimos 15 dias trabalhados em relação aos 15 anteriores. A soma das partes é o Rendimento do serviço;
- o **Ritmo** do serviço, dia a dia, e o mapa de calor da produção.

Cada equipe que trabalhou num dia tem a meta de uma equipe. O encarregado leva a parte da meta da equipe proporcional ao que lançou com ela naquele dia.

Clique numa equipe para destacá-la no ritmo e no mapa de calor; clique de novo para tirar o destaque. O mapa de calor mostra um mês de calendário por vez; quando o período passa de um mês, as setas levam ao mês anterior ou ao seguinte, e os dias fora do período aparecem apagados.

## Equipes e encarregados

É a mesma tela descrita na seção 8.5, com as equipes, a ordem de prioridade, os encarregados e o número de lançamentos de cada um.

## Origens e destinos

Em **Acompanhamento › Origens e destinos** ficam os locais de carga e de descarga das viagens e as distâncias usadas no cálculo da DMT.

![Locais de carga e descarga e distâncias fixas](transporte.jpg)

### Locais de carga e descarga

1. Clique em [[Criar pista e empréstimo dos eixos]] para criar, de uma vez, um local **Pista** e um local **Empréstimo** para cada eixo da obra. Neles, a estaca é informada em cada viagem e não há distância de acesso: o empréstimo não precisa de cadastro por caixa.
2. Para os locais fixos, informe o **Nome** (por exemplo, Jazida km 8), o **Tipo** (jazida, pedreira, areal, usina, central de concreto, bota-fora, depósito ou outro), o **Trecho**, a **Estaca do acesso**, onde o acesso encontra o eixo, e o **Acesso (km)**, a distância do local até o eixo.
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
- **Previsto e realizado**, na versão simples: sem a situação, o atraso previsto, o painel do serviço e os valores em reais.

Na obra de conserva, o cliente vê também os diários de obra aprovados, com o PDF (seção 10.9), e as medições fechadas, com o boletim (seção 10.11). Ele não vê as demandas, a programação semanal nem o mapa da rodovia.
