# Planejamento

O módulo **Planejamento** transforma o orçamento num cronograma executável. Os serviços do orçamento recebem quantidades por local, viram tarefas, e o sistema calcula a duração de cada tarefa a partir da produção da composição e do número de equipes. O plano aprovado é travado como **linha de base**, e é ela que alimenta o previsto de todo o acompanhamento.

A ordem recomendada de trabalho é:

1. **Parametrização**: como cada serviço será lançado em campo.
2. **Calendário**: dias e horas de trabalho, feriados e fatores de chuva.
3. **Equipes**: as equipes que executam, na ordem de prioridade.
4. **Locais**: os eixos e as áreas da obra, com as quantidades de cada serviço.
5. **Cronograma**: as tarefas, as dependências e o cálculo.
6. **Linha de base**: travar o plano aprovado e torná-lo vigente.

## Conceitos do planejamento

### Plano em edição e linhas de base

Um **plano** é uma versão do cronograma. A obra tem no máximo **um plano em edição** e até **20 linhas de base**.

- O **plano em edição** é o rascunho de trabalho: pode ser alterado à vontade.
- Uma **linha de base** é um plano travado, somente leitura. Ao travar, ficam congelados as tarefas, as datas, as equipes e as premissas: quantidades, valores, produção de cada serviço e calendário.
- A **linha de base vigente** é a régua do acompanhamento. Só uma pode ser vigente por vez. A curva S, o previsto e realizado, o avanço físico e os alertas de prazo vêm dela.

:::atencao
Sem linha de base vigente, o acompanhamento não tem previsto: as telas mostram **Sem linha de base vigente** e os indicadores de prazo ficam vazios. Durante um replanejamento, a última linha de base vigente continua como referência, com o selo **provisória**.
:::

Enquanto houver linha de base vigente, o orçamento, as composições, os recursos e as quantidades por local ficam somente leitura, para que o previsto não mude sem registro. Para replanejar, veja a seção 8.8.

### Produtividade e equipes

A produção por dia de uma tarefa é a **produção da composição** do serviço multiplicada pelo número de **Equipes** da tarefa (de 1 a 50). A duração é a quantidade dividida pela produção por dia, contada nos dias e horas do calendário.

:::nota
Arrastar o término de uma barra no cronograma **muda o número de equipes**, nunca a produtividade da composição. Se o arraste não chega a mudar o número de equipes, o sistema avisa quantas equipes aquele término ainda dá. Para mudar a produtividade, altere a composição no Orçamento.
:::

### Datas, restrições e dependências

- **O mais cedo possível:** a tarefa começa no início do plano ou assim que as suas dependências permitem. Mover o início de uma tarefa desliga essa opção e fixa a data desejada.
- **Restrições de data** (Não antes de, Exatamente em, Não depois de): não empurram a tarefa. Quando a data não é respeitada, a tarefa ganha a marca ⚑ de violação, para você decidir o ajuste.
- **Dependências:** término → início, início → início, término → término, início → término e **por estacas**, em que a tarefa sucessora passa em cada estaca depois da predecessora. Cada dependência pode ter atraso mínimo e máximo, em dias corridos ou úteis.
- **Equipes nomeadas:** a mesma equipe não trabalha em duas tarefas ao mesmo tempo. O cálculo sequencia as tarefas pela prioridade, que é a ordem das equipes.

## Visão geral

A página **Planejamento › Visão geral** mostra o plano em edição, a linha de base vigente (ou a referência provisória), as equipes e quantas linhas de base já foram usadas, das 20 permitidas.

![Visão geral do planejamento, com o que falta na obra](planejamento-visao.jpg)

O painel **O que falta nesta obra** percorre as etapas da implantação, da planilha de venda até a produção lançada, e indica as pendências e os avisos de cada uma. Quando tudo está certo, ele mostra **Obra pronta**.

## Parametrização dos serviços

Em **Planejamento › Parametrização** você define como cada serviço será lançado em campo. Faça isso antes de montar o cronograma e de levar os apontadores a campo. Na obra de conserva, esta página traz a parametrização da conserva: contratos, frentes, serviços, equipamentos, memória de quantidades e tipos de demanda (seção 10.4).

![Parametrização dos serviços](parametrizacao.jpg)

Para cada serviço com composição, a tabela tem:

| Coluna | O que define |
|---|---|
| Lançamento | **Quantidade:** o apontador informa a produção do dia. **Viagens:** a produção do dia é a soma das viagens dos caminhões. |
| Medição da viagem | **Volume** ou **Peso**. Por peso, o ticket da balança passa a ser obrigatório em cada viagem. |
| Forma de medir | **Quantidade** (o padrão): a quantidade é digitada. **Extensão**, **Extensão × largura** e **Dimensões**: o lançamento informa as medidas e o sistema calcula a quantidade. **Contagem**: a quantidade é digitada, com o km e o lado. |
| Fator | Nas formas por medida, leva a medida em metros, m² ou m³ à unidade do serviço. |
| Pede | **Lado**, **Faixa**, **Chuva** e **GPS**: o que o lançamento pede além das medidas. |
| Controla material | Pede, em cada lançamento, a quantidade de um material, para comparar o consumo com o previsto. |
| Material controlado e unidade | O material acompanhado. O sugerido é o da composição do serviço. |
| Material obrigatório | Torna obrigatório informar a quantidade de material. |
| Observação | Mostra ou esconde o campo de observação no lançamento. |
| Local obrigatório | Exige o local e as estacas em cada lançamento. |
| Consumo | Compara o material lançado com o previsto. |
| Fator de chuva | Marcado (o padrão), o fator mensal do calendário reduz a produção do serviço nos meses de chuva. Desmarque nos serviços que a chuva não atrapalha, como os de ambiente fechado ou de fornecimento. |
| % a medir | Quanto do serviço será de fato medido, de 0 a 100% (padrão 100%). Abaixo de 100%, a venda prevista (cronograma e curva S) e a executada (valor agregado e medição) saem reduzidas nessa proporção. |

As alterações são gravadas na hora, sem botão de salvar.

:::dica
Marque **Local obrigatório** nos serviços lineares (terraplenagem, pavimentação, drenagem). Com o local e as estacas, a produção cai na tarefa certa do cronograma e aparece no tempo-caminho e na faixa da obra.
:::

O material só pode ser controlado se estiver cadastrado nos recursos da obra, no grupo Material. Nos serviços por viagens, o local vem da própria viagem (a estaca de carga ou de descarga na pista).

### Forma de medir

A forma de medir diz como sai a quantidade de cada lançamento do serviço. No padrão, **Quantidade**, o apontador digita o número. Nas formas por medida, ele informa as medidas, e o sistema calcula a quantidade, sempre da mesma forma no aplicativo de campo, no web e na importação:

| Forma de medir | O que o lançamento informa | Quantidade |
|---|---|---|
| Quantidade | A quantidade | Digitada |
| Extensão | Estaca (ou km) inicial e final | Extensão em metros × fator |
| Extensão × largura | Estaca inicial e final e a largura | Área em m² × fator |
| Dimensões | Estaca, comprimento, largura e espessura | Volume em m³ × fator |
| Contagem | Estaca e a quantidade | Digitada |

O **Fator** converte a medida para a unidade do serviço: 0,0001 para hectares, 0,001 para km, 2,4 para toneladas de massa asfáltica e 1 quando a unidade já é m, m² ou m³. Nas formas por medida, o serviço é medido no eixo: o lançamento exige um local com estacas.

Na coluna **Pede**:

- **Lado:** o lançamento exige o lado da pista, entre os lados com nome do local (seção 10.3);
- **Faixa:** o lançamento exige a faixa da pista;
- **Chuva:** o lançamento ganha a opção de marcar que choveu durante o serviço;
- **GPS:** o aplicativo de campo guarda o traçado dos eixos e oferece **Usar minha posição** para preencher o km.

![Forma de medir, fator e o que o lançamento pede, na Parametrização](parametrizacao-medida.jpg)

O serviço lançado por viagens não tem forma de medir: a quantidade é a das viagens. Na obra de conserva, os mesmos campos estão no cadastro do serviço (seção 10.4).

## Calendário

Em **Planejamento › Calendário** ficam os calendários de trabalho usados pelo cronograma: a semana padrão, os feriados, os períodos sem trabalho e os fatores mensais de produtividade.

![Calendário de trabalho com a prévia do ano](calendario.jpg)

### Montar o calendário da obra

1. Clique em [[Novo calendário]], ou use o calendário padrão da obra, marcado com ★.
2. Em **Semana padrão**, informe o início e as horas de cada dia, ou use **Aplicar modelo…** (por exemplo, Seg–Sex 8 h ou Seg–Sex 8 h, Sáb 4 h). Clique em [[Salvar semana]].
3. Clique em [[Nacionais]] para incluir os feriados nacionais fixos e os móveis.
4. Use [[Incluir]] para acrescentar:
   - **Feriado ou período sem trabalho**, como feriados municipais ou uma paralisação;
   - **Feriados móveis**, como Carnaval, Sexta-feira Santa e Corpus Christi;
   - **Folga anual num dia da semana**;
   - **Horário excepcional**, outra semana de trabalho num período.
5. Na aba **Fatores mensais**, informe os meses em que a produção cai, com o **Fator** e o motivo. Por exemplo, 0,6 num mês de chuvas significa 60% das horas produtivas. O fator vale para os serviços marcados na coluna **Fator de chuva** da Parametrização; a aba lista os que ficam de fora, com o atalho para a Parametrização.

A **Prévia** mostra o ano inteiro: dia cheio, jornada reduzida, dia de trabalho perdido e dia sem trabalho. Clique ou arraste sobre os dias da prévia para marcar um período sem trabalho, um horário diferente ou um fator.

:::nota
Cada tarefa usa o calendário padrão do plano ou um calendário próprio. O apoio e o cliente apenas consultam os calendários.
:::

## Equipes e encarregados

Em **Planejamento › Equipes** (a mesma tela de **Acompanhamento › Equipes e encarregados**) ficam as equipes que executam a obra e os encarregados que respondem pelos lançamentos.

![Equipes e encarregados da obra](equipes.jpg)

### Equipes

1. Clique em [[Nova equipe]].
2. Informe o **Nome** (por exemplo, Pavimentação 01), o **Tipo**, o **Encarregado** e a **Cor no cronograma**.
3. Clique em [[Criar equipe]].

A **ordem** das equipes na tabela é a prioridade no cronograma; use as setas para reordenar. A tabela também mostra quantas tarefas e lançamentos cada equipe tem. Para tirar uma equipe de uso, desmarque **Equipe ativa** em vez de excluir.

### Encarregados

Clique em [[Novo encarregado]] e informe nome, apelido, telefone e as **Equipes** dele. No aplicativo de campo, o apontador escolhe o encarregado e vê só as equipes dele.

Se na obra o apontador não deve escolher encarregado, desmarque **Apontar o encarregado no lançamento do app de campo**, no bloco **Encarregados**. O aplicativo passa a pedir só a equipe na produção, na ficha de viagens e na foto. Quando a equipe tem encarregado, ele entra no lançamento sozinho. A opção vale para a obra e chega ao aplicativo na próxima vez que ele baixar os dados da obra.

## Locais e quantidades

Em **Planejamento › Locais** ficam os eixos e as áreas da obra, cada um com a sua planilha de quantidades por serviço. É daqui que as tarefas tiram a posição e a quantidade.

![Eixos e áreas da obra, com as quantidades](locais.jpg)

### Criar um eixo ou uma área

1. Clique em [[Novo eixo]] ou em [[Nova área]].
2. Informe o **Nome** e, no eixo, a **Unidade** do estaqueamento: Quilômetro, Estaca (20 m), Metro ou uma unidade personalizada.
3. No eixo, informe a **Estaca inicial** e a **Estaca final**. Se a final for menor que a inicial, a numeração é decrescente. O comprimento é calculado.
4. Escolha a cor e clique em [[Criar eixo]].

O botão **Vincular mapa** liga o eixo ao traçado num arquivo .kml ou .kmz, para mostrar a obra no mapa de fotos.

A área também pode ter mapa. Na tabela de áreas, **Vincular mapa** abre a janela **Mapa da área**, que lê o contorno de um arquivo .kmz ou .kml (um polígono desenhado no Google Earth; se o arquivo tiver mais de um, vale o primeiro). Confira o contorno e salve. Depois de vinculado, o botão passa a mostrar **Contorno**, e na mesma janela dá para trocar o arquivo ou remover o contorno. O contorno aparece no mapa de fotos, preenchido na cor do local.

### Lados e marcos de km

Na tabela de eixos, a coluna **Lados e marcos** dá a cada eixo o nome dos lados da pista (lado direito, canteiro central e lado esquerdo, como Sul e Norte) e os marcos de km, importados dos pontos de um arquivo .kmz. Os lados são pedidos no lançamento dos serviços que medem por lado; os marcos permitem ao aplicativo de campo calcular o km pela posição do celular. Os dois são usados sobretudo na obra de conserva e estão descritos na seção 10.3.

### Informar as quantidades

1. Na coluna **Quantidades** do local, clique no botão do local.
2. À esquerda, marque os serviços do orçamento que acontecem nesse local. Cada um vira uma coluna.
3. Escolha as **Faixas**: a cada estaca, a cada N estacas, a cada N metros ou faixas livres.
4. Digite as quantidades de cada faixa. O rodapé mostra o total no local, o que já está em tarefas, o que está em outros locais, o orçado e o disponível.
5. Clique em [[Salvar quantidades]]. Cada gravação cria uma nova versão, e as anteriores podem ser restauradas em **Versões**.

![Quantidades de um eixo por faixa de estacas](quantidades.jpg)

:::atencao
A soma das quantidades de um serviço em todos os locais não pode passar da quantidade orçada. Locais usados por tarefas do cronograma não podem ser removidos.
:::

:::nota
Quando as quantidades foram informadas direto nas tarefas do cronograma (por exemplo, num cronograma importado), o local não tem grade e o botão mostra **N serviços nas tarefas**. Ele abre, só para leitura, as quantidades de cada serviço somadas das tarefas do plano em uso, com as faixas que elas ocupam. Para mudá-las, edite as tarefas no cronograma, num plano em edição.
:::

### Conferir as quantidades por local

Abaixo das tabelas de eixos e de áreas, a seção **Quantidades por local** reúne tudo numa tabela só: uma linha por serviço, uma coluna por local e, ao fim, **Nos locais** (a soma do serviço em todos os locais), **Orçado** e **Sem local** (o que ainda não foi para nenhum local). O saldo sem local aparece em amarelo; quando os locais passam do orçado, em vermelho. Clique num número para abrir a grade daquele local.

Como cada serviço tem a sua unidade, a tabela não soma serviços diferentes.

### Excluir as quantidades

Para refazer as quantidades do zero, por exemplo antes de importar outra planilha:

- [[Excluir quantidades…]], no topo da página, apaga as quantidades de todos os locais que têm quantidade;
- [[Excluir quantidades]], dentro da grade de um local, apaga só as daquele local.

:::atencao
A exclusão não tem volta: saem as quantidades e todas as versões guardadas. As tarefas do plano em edição que tiram a quantidade desses locais ficam com zero até a nova importação, que as recalcula. Com linha de base vigente, as quantidades ficam somente leitura e a exclusão não é permitida.
:::

### Importar as quantidades por planilha

Para obras grandes, as quantidades vêm de uma planilha, como a nota de serviço ou a planilha de volumes do projeto:

1. Clique em [[Exportar planilha]] para baixar o modelo já com os locais e os serviços da obra, e preencha-o. As regras do arquivo estão no capítulo 11.
2. Clique em [[Importar quantidades…]] e em [[Escolher planilha]].
3. No passo **Locais e serviços**, confira para qual local vai cada aba da planilha (um local existente, um eixo novo ou não importar) e para qual serviço vai cada coluna. O sistema sugere pelo nome e lembra as escolhas para a próxima vez.
4. No passo **Prévia**, confira, por local e serviço, o importado, o atual, os outros locais e o orçado.
5. Clique em [[Importar para N locais]].

![Importação das quantidades: ligação das abas e das colunas](importar-quantidades.jpg)

Cada local importado recebe uma nova versão das quantidades. Um local que já existe e não tem quantidade na planilha nem no sistema fica de fora, porque não há o que gravar. As tarefas cuja quantidade vem **Do template** são recalculadas sozinhas.

## Cronograma

O **Cronograma** é o gráfico de Gantt do plano: a grade de tarefas à esquerda e as barras no tempo à direita.

![Cronograma da obra](cronograma.jpg)

No topo ficam o estado do cálculo (**Cronograma em dia**, **Calculando…**), o seletor do plano e o botão [[Travar como linha de base]]. A barra de ferramentas tem o modo do ponteiro (**Selecionar** ou **Dependências**), o zoom, os filtros por local, serviço e equipe, o menu **Exibir**, que escolhe as colunas da grade e o que as barras mostram, e os botões [[Escopo]] e [[Plano]]. O rodapé resume o início, o término, o prazo, as tarefas com violação e as tarefas sem produção; numa linha de base, mostra também o término previsto da obra (seção 8.8).

O cálculo roda sozinho ao abrir a tela e a cada alteração.

### Criar o plano

1. Sem plano, clique em [[Criar plano]].
2. Informe o **Nome**, o **Início da obra** e, se quiser, copie as tarefas de um plano existente.
3. Clique em [[Criar plano]].

### Criar as tarefas

O jeito mais rápido é criar as tarefas a partir das quantidades por local:

1. Clique em [[Criar tarefas]] e use a aba **Das quantidades por local**.
2. Na matriz de serviços × locais, marque as células com quantidade livre.
3. Escolha a tarefa-resumo de destino, o **Sentido** de execução (crescente ou decrescente) e como dividir: uma tarefa por sequência contígua, por local ou por janela de N metros.
4. Confira a prévia e clique em [[Criar N tarefas]].

![Criação de tarefas a partir das quantidades por local](criar-tarefas.jpg)

A aba **Manual** cria tarefas uma a uma, escolhendo serviço, local, estacas e quantidade. É nela também que os custos indiretos viram tarefas.

As tarefas novas entram na ordem dos serviços do orçamento (seção 7.3), e não na ordem em que você marcou. Para realinhar as que já existem, clique com o botão direito no fundo do cronograma, ou numa tarefa-resumo, e escolha [[Ordenar pela ordem dos serviços]]. Só as tarefas de serviço trocam de lugar entre si; tarefas-resumo e marcos ficam onde estão. Como a posição desempata as datas no cálculo, o plano é recalculado.

### Custos indiretos no cronograma

Na aba **Manual**, os custos indiretos do orçamento aparecem na lista com o selo **indireto**. A tarefa de indireto não tem local nem equipes: a janela dela vem das tarefas dos serviços diretos. Ao marcar um indireto, escolha a **Distribuição do custo**:

- **Contínuo**, para custos que duram a obra toda, como a administração local. Informe a **Periodicidade do custo orçado** (dia útil, mês ou ano): o custo total é o valor orçado por período vezes os períodos cobertos pelo cronograma. Se preciso, informe quantos dias úteis a tarefa começa antes e termina depois das diretas.
- **Pontual**, para um custo que entra de uma vez, como o canteiro. Informe **Quando** (Primeiros ou Últimos) e os **Dias úteis**: o valor total orçado do item entra nesse período, repartido por igual nos dias úteis.
- **Parcelado**, para custos em parcelas, como a mobilização no início e a desmobilização no fim. Informe, em cada parcela, o percentual, **Quando** e os **Dias úteis**. O botão [[Parcela]] acrescenta outra. Cada parcela vira uma tarefa do mesmo item, com a parcela no nome.

Os dias são contados na janela dos serviços diretos: "primeiros 30" começa no início da primeira tarefa direta, e "últimos 30" termina no fim da última. As parcelas de um item somam no máximo 100%, e o mesmo item não pode ser contínuo e parcelado ao mesmo tempo.

No contínuo, a **Receita** segue a mesma lógica do custo ou o ritmo do faturamento dos serviços diretos. Em qualquer distribuição, a opção **Aplicar taxas (regime) sobre o faturamento e o custo da janela como custo** cobra a taxa escolhida: a parte sobre a venda incide no faturamento da janela da tarefa, e a parte sobre o custo, no custo dos serviços dessa janela somado ao do próprio indireto.

Depois de criada, a tarefa de indireto tem a aba **Indireto** nas propriedades, com os mesmos campos.

#### Indireto mês a mês

O custo indireto em **composição mês a mês** no orçamento (seção 7.8) aparece na lista com o selo **indireto mês a mês** e tem uma quarta distribuição, **Mês a mês**, a única que ele aceita. Não há periodicidade, folgas nem parcelas: o custo de cada mês vem da grade do orçamento.

- O **Mês 1** é o mês da data de início do plano. Num plano que começa em 3 de novembro, o Mês 1 é novembro, e os custos dele começam no dia 3.
- A barra vai do primeiro ao último mês com quantidade na grade. A tarefa é calculada mesmo sem tarefas diretas, porque a grade já diz quando é cada custo.
- O custo do mês é a soma de quantidade × preço dos insumos, arredondada em centavos, e o custo da tarefa é o total do item no orçamento, ao centavo.
- Na **Receita**, **Mesma lógica do custo** reparte a venda orçada do item na proporção do custo de cada mês; **No ritmo dos serviços diretos** segue o faturamento dos serviços diretos de cada mês. As taxas funcionam como nas outras distribuições.
- A composição entra uma vez só no plano: o item que já tem tarefa não pode ser marcado e mostra o aviso **Já está no plano**.

Na aba **Indireto** das propriedades, a tarefa mês a mês mostra os **Meses**, o **Custo**, a **Receita** e as **Taxas** do cálculo, a tabela com o custo e a receita de cada mês e o link **Abrir a composição mês a mês**. As quantidades e os insumos mudam só na composição, no orçamento.

![Aba Indireto de uma tarefa mês a mês](indireto-tarefa.jpg)

A mesma aba e o rodapé do cronograma avisam o que merece atenção: meses com serviço direto depois do último mês com quantidade na grade (o indireto termina antes da obra), insumo sem preço no cadastro de recursos e composição vazia, que fica sem barra e com custo zero. No rodapé, **Indireto mês a mês** soma o custo e os meses das tarefas mês a mês, com o sinal de alerta quando há aviso; a dica da barra mostra a distribuição, o período e os meses.

### Conferir o escopo

O botão [[Escopo]] abre uma gaveta ao lado do Gantt que mostra quanto do orçamento já virou tarefa:

- no topo, o percentual do **valor orçado** que já está em tarefas e quantos serviços ainda têm quantidade a distribuir;
- para cada serviço, a quantidade em tarefas, a orçada e a situação. Os botões **Todos**, **Falta** e **Completos** filtram a lista, e **Acima** aparece quando algum serviço passa do orçado;
- clicar num serviço lista as tarefas dele, e clicar numa tarefa leva até ela no cronograma.

![Gaveta de escopo ao lado do cronograma](escopo.jpg)

A gaveta acompanha a edição do plano. Como cada serviço tem a sua unidade, o total da obra sai em valor de venda, e não em quantidade.

### Ajustar uma tarefa

Clique duas vezes numa barra para abrir as propriedades. As abas são:

- **Geral:** início, término, **O mais cedo possível**, restrições de data, calendário e prioridade.
- **Locais:** o sentido de execução e os trechos da tarefa, com as estacas e as quantidades.
- **Equipes:** a produção por dia da composição, o número de **Equipes**, a produção efetiva, os recursos e as equipes nomeadas.
- **Dependências:** as predecessoras e as sucessoras.
- **Indireto:** só nas tarefas de custo indireto, com a distribuição, a receita e as taxas.
- **Aparência** e **Comentário.**

![Propriedades de uma tarefa](tarefa.jpg)

Também é possível:

- **arrastar** a barra para mover o início, ou a borda direita para mudar o término, o que muda as equipes;
- editar na grade o nome, o local, as equipes e a prioridade;
- usar o menu da barra (botão direito) para dividir por estaca ou em partes, combinar tarefas do mesmo serviço, mudar de trecho ou criar dependências.

### Trocar o serviço de uma tarefa

Para mudar o serviço de uma tarefa sem refazê-la, abra as propriedades e clique em **Trocar serviço…**, ao lado do nome do serviço. Só aparece no plano em edição e em tarefa de serviço (não na de indireto nem na tarefa-resumo).

1. Escolha o **Serviço novo**. A lista mostra a unidade e o saldo de cada serviço no orçamento.
2. Se o serviço novo usa outra unidade, informe a **Quantidade da tarefa** na unidade dele. Na mesma unidade, a quantidade continua a mesma, e você pode mudá-la se quiser.
3. Clique em [[Trocar serviço]].

A tarefa mantém as dependências, as restrições de data, o número de equipes e os locais; a duração passa a vir da produção da composição do serviço novo. As quantidades por local que vêm da planilha de quantidades são recalculadas para o serviço novo; quando o local não tem quantidade desse serviço, a quantidade passa a ser digitada e o sistema avisa. A troca é recusada se passar do saldo do serviço novo no orçamento.

### Dividir uma tarefa em partes

Use **Dividir em partes…** (botão direito na barra) para espalhar um serviço no tempo, por exemplo uma parte por mês. Você digita quanto fica na tarefa, e a última parte nova recebe o que sobrar, então a soma sempre fecha com o que a tarefa tinha.

1. Na linha **1 · Esta tarefa**, digite a quantidade que fica nela. A parte nova mostra o que sobra.
2. Para mais partes, use **Adicionar parte**: a parte que era a última passa a ter quantidade digitada (começa com a metade do que recebia) e a nova recebe o resto. Digite o início de cada parte, se quiser.
3. Ou use um atalho: **Partes iguais** divide em N partes contando a própria tarefa; **Uma por mês** cria uma parte para cada mês do intervalo, começando no dia 1, e a tarefa fica com o primeiro mês.
4. Escolha como começa a parte sem início: **depois da anterior** (uma em seguida da outra) ou **junto com a tarefa**.
5. Confira o total no rodapé e clique em **Dividir**.

A duração de cada parte continua vindo da produção das equipes. Se a tarefa tem vários locais, cada parte leva a mesma fração de cada um. Local com quantidades da planilha se divide por estaca. Para desfazer, selecione as partes e use **Combinar**.

### Ligar as tarefas

1. Mude o ponteiro para **Dependências**.
2. Arraste de uma barra até a outra: do fim para o início cria término → início; do início para o início, início → início; do meio da barra, uma dependência **por estacas**.
3. Na janela **Nova dependência**, confira o tipo e informe os atrasos mínimo e máximo, se houver.

Marque **Valer para todas as tarefas** para transformar a dependência numa **regra entre serviços**, que vale para todos os planos da obra (por exemplo, a base sempre depois da sub-base, em cada estaca).

### Marcos e propriedades do plano

- **Marcos** são janelas de datas em que um conjunto de tarefas deve caber, como a entrega de um trecho. Tarefas que passam do marco ficam marcadas.
- O botão [[Plano]] abre as propriedades: nome, início, **Prazo** (quem terminar depois recebe ⚑) e calendário padrão. O campo **Modo** é só informativo: o plano em edição está em **Programação** e, ao ser travado como linha de base, passa sozinho para **Controle** (seção 8.8).
- **Mais › Compactar o cronograma** traz as tarefas para o início mais cedo possível e refaz as prioridades pela folga.

### Relatório de viabilidade

Com o cronograma calculado, **Mais › Relatório de viabilidade (Excel)** gera uma planilha que reúne o plano e o orçamento num arquivo só. Ela tem nove abas, e uma décima quando o plano tem indireto mês a mês:

| Aba | Conteúdo |
|---|---|
| Gantt | A estrutura de tópicos do plano, com duração, início, término e predecessoras, e a grade de tempo com as barras e as setas das ligações. A aba é protegida, só para visualização. |
| Premissas | Datas e calendário do plano, as taxas que entram no resultado e o custo indireto, cadastrado e no plano. |
| Orçamento | O resultado da obra (venda, custo direto, indireto, impostos, lucro e margem) e a planilha orçamentária com o resultado e a margem de cada item. |
| Agrupadores | Os serviços do orçamento, com as receitas que cada um reúne, o rateio e a composição que o executa. |
| Composições | Cada composição com a produção diária, o custo unitário e os recursos, com preço e custo por dia. |
| Indireto mês a mês | Só quando o plano tem indireto mês a mês: o custo e a receita de cada mês da obra por item (Mês 1, Mês 2… com o mês do calendário) e, abaixo, os insumos de cada item com o preço e a quantidade de cada mês. |
| Mão de obra, Equipamentos, Materiais e Combustíveis | Uma tabela por tipo de recurso, com a necessidade de cada recurso semana a semana. |

O relatório usa o plano inteiro, mesmo com filtro aplicado na tela. Quando o plano tem tarefas-resumo, o Gantt segue a estrutura delas; sem tarefas-resumo, segue o agrupamento por local e serviço escolhido na tela.

No Gantt do relatório, as tarefas do **caminho crítico** aparecem em vermelho. São as de menor folga total, que definem o término do plano, contando também as que passam dessa folga em menos de um dia útil. O cálculo mede a folga até o prazo do contrato; quando o plano termina antes do prazo, as tarefas críticas ficam com a folga igual a essa distância. Se o prazo estourar, é crítica toda tarefa sem folga. Atrasar uma tarefa crítica atrasa o término do plano. A mesma regra vale para a opção **Destacar o caminho crítico** do Gantt da tela.

:::nota
Nas abas de materiais, as linhas não são somadas, porque cada material tem a sua unidade. Em mão de obra e equipamentos, a última linha soma a necessidade da semana.
:::

## Linha de base e replanejamento

### Travar a linha de base

1. Com o plano pronto e o cálculo em dia, clique em [[Travar como linha de base]].
2. Mantenha marcada a opção **Tornar vigente**.
3. Confirme.

![Travar o plano como linha de base](travar-linha-de-base.jpg){pequena}

O plano deixa de ser editável e passa a ser a referência do acompanhamento. O seletor do plano, no topo do cronograma, alterna entre o plano em edição e as linhas de base.

A linha de base guarda também o **% a medir** e o **Fator de chuva** de cada serviço no momento de travar: mudar a Parametrização depois não muda a linha de base, e ela passa a mostrar o aviso **Premissas mudaram**.

A linha de base guarda também a composição de cada indireto mês a mês: os insumos, o preço vigente e a quantidade de cada mês no momento de travar. Depois disso, mudar a grade ou o preço de um insumo no orçamento não muda o custo nem as curvas da linha de base. No plano em edição, cada gravação da grade marca o cronograma para recalcular: abra o cronograma e aguarde o cálculo antes de travar, senão o sistema recusa a linha de base.

### Acompanhar o plano travado (controle)

Uma linha de base aberta no cronograma fica sozinha no modo **Controle**, que mostra o realizado e a previsão a partir da produção lançada:

- a grade ganha as colunas **% exec.**, o grau de execução de cada tarefa, e **Prev. término**, o término previsto pelo ritmo realizado e pelo planejado;
- o rodapé mostra **Previsto**, o maior término previsto das tarefas diretas, com a diferença em dias para o término do plano; em vermelho quando a obra está atrasada;
- em [[Plano]], a **Data de controle** define até que dia vale o realizado; a previsão parte dela. Vazia, vale hoje. É o único campo que pode mudar numa linha de base, e o apoio e o cliente não o alteram.

![Linha de base no modo Controle, com o executado e o término previsto de cada tarefa](cronograma-controle.jpg)

No gráfico, a parte executada aparece destacada dentro de cada barra, a linha tracejada com o losango leva ao término previsto, e a linha vermelha liga, de barra em barra, até onde cada tarefa chegou na data de controle.

Quando a previsão passa do término planejado, o indireto **contínuo** continua correndo até o término previsto: a barra dele ganha um complemento hachurado em vermelho, a dica mostra os períodos e o custo a mais, e o rodapé soma o **Indireto a mais**. O pontual e o parcelado têm valor fechado e não mudam.

No indireto **mês a mês**, o atraso é contado do término planejado das diretas até o término previsto, e cada mês de atraso custa o mesmo que o **último mês cheio** da grade antes do mês do término planejado. Por exemplo, numa obra planejada até 14 de abril, com a grade de outubro a abril, uma previsão até 6 de maio dá 22 dias de atraso, cerca de 0,74 mês, ao custo de março. Abril fica de fora da conta porque é parcial e concentra o encerramento (desmobilização, rescisões). O fim da grade não muda a conta: os dias de abril depois do dia 14 já estão pagos pelo que foi planejado para eles. A dica da barra diz qual mês serve de referência.

:::nota
No plano em edição (modo **Programação**), as colunas de execução e o término previsto não aparecem.
:::

### Excluir um plano ou uma linha de base

O seletor do plano lista o plano em edição e as linhas de base. Nele:

- [[Excluir plano em edição]] apaga o rascunho, com as tarefas e as dependências dele;
- a lixeira ao lado de cada linha de base exclui aquela linha de base e as premissas guardadas. A **vigente** não pode ser excluída: desmarque-a como vigente antes.

As duas exclusões não têm volta. Se a linha de base excluída for a referência provisória do acompanhamento, o previsto passa a vir da linha de base anterior.

### Replanejar

Quando o plano precisa mudar, por exemplo depois de um aditivo:

1. Abra a linha de base vigente no seletor e clique em [[Desmarcar vigente]]. O orçamento volta a ser editável, e esta linha de base continua como referência provisória do acompanhamento.
2. Clique em [[Editar a partir desta]]. Um novo plano em edição é criado com as tarefas dela, ajustadas às quantidades atuais do orçamento.
3. Faça os ajustes, aguarde o cálculo e trave de novo como linha de base vigente.

Quando o orçamento ou o calendário mudam depois de uma linha de base ser travada, ela mostra o aviso **Premissas mudaram**, com a lista do que mudou. Isso vale também para a composição de um indireto mês a mês: quantidades ou preço diferentes dos guardados aparecem como **A composição mês a mês do indireto mudou (quantidades ou preço)**, mesmo que o total seja igual. Uma linha de base com premissas mudadas não pode voltar a ser vigente: o botão **Restaurar com premissas atuais** cria uma linha de base nova, recalculada, sem alterar a original.

Ao criar um plano em edição a partir de uma linha de base, a tarefa de cada indireto segue o modo atual do item no orçamento: se o item virou composição mês a mês, a primeira tarefa dele passa a ser mês a mês e as outras (como as parcelas) ficam fora do plano novo; se voltou a valor fechado, a tarefa mês a mês vira uma parcela de 100% da obra inteira. A mensagem de criação diz quantas tarefas de indireto foram ajustadas.

:::nota
Cada linha de base travada é uma revisão do planejamento e fica guardada para consulta e comparação. Use a página **Comparar planos** para ver o que mudou entre duas revisões.
:::

## Tempo-caminho

O **Tempo-caminho** mostra o plano num gráfico de estacas no eixo horizontal e tempo no vertical: cada tarefa é uma linha que avança pelo eixo ao longo do tempo. É a forma mais clara de ver a sequência de ataque da obra e os conflitos entre frentes de serviço.

![Diagrama tempo-caminho](tempo-caminho.jpg)

O diagrama tem os mesmos filtros e as mesmas janelas do cronograma. Arraste o começo de uma linha para mover o início ou o fim para mudar o término. O modo **Dividir** corta as tarefas que cruzam a estaca clicada. Tarefas sem local não aparecem aqui.

## Curva S do plano

A página **Curva S** mostra o custo e a receita acumulados do plano escolhido, comparados com a linha de base, além da margem, do início e do término. A tabela **Distribuição semanal** detalha os valores semana a semana.

![Curva S do plano comparada com a linha de base](curva-s.jpg)

O indireto mês a mês entra na curva pelo custo de cada mês da grade: o cálculo do cronograma reparte o custo e a receita do mês pelas semanas, na proporção das horas de trabalho de cada dia no calendário padrão do plano (um mês sem expediente é repartido pelos dias corridos), e a curva muda de inclinação de um mês para o outro. As taxas do indireto e os indiretos contínuos, pontuais e parcelados são repartidos por igual entre as semanas da barra.

## Histograma de recursos

O **Histograma de recursos** mostra a demanda semanal de mão de obra, equipamentos, combustível e materiais, calculada pelo cronograma (composição × equipes), em quantidade de recursos, dias ou horas.

![Histograma de recursos por semana](histograma.jpg)

A aba **Uso contínuo e limites** permite informar um **Limite** por recurso, por exemplo o número de motoniveladoras disponíveis. O cálculo atrasa as tarefas que passariam do limite. O botão [[Exportar Excel]] gera a planilha do histograma.

## Comparar planos

A página **Comparar planos** mostra, tarefa por tarefa, a diferença de datas entre dois planos: por padrão, a linha de base vigente e o plano em edição. Atrasos aparecem em vermelho, como **+N d**, e adiantamentos em verde. A curva S dos dois planos aparece no topo.

![Comparação entre dois planos](comparar.jpg)
