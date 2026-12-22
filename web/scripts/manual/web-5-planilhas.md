# Modelos de planilha (Excel)

O InfraWork importa nove tipos de planilha. Nos sete primeiros, o modelo é baixado no próprio sistema, já com o nome da empresa, a obra e a data; as planilhas de demandas e de memória de quantidades vêm do cliente, no layout dele. Em todos, a importação passa por uma **prévia** antes de gravar qualquer coisa.

| Planilha | Onde importar | Modelo |
|---|---|---|
| Planilha orçamentária | Orçamento › Planilha orçamentária › Importar planilha | Baixar modelo (.xlsx), ou Baixar planilha atual |
| Composições e insumos | Orçamento › Composições › Importar planilha | Baixar modelo (.xlsx) |
| Recursos e preços | Orçamento › Recursos › Importar planilha | Baixar modelo (.xlsx) |
| Indireto mês a mês | Orçamento › Indireto › composição mês a mês do item › Importar | Baixar modelo (.xlsx), ou Exportar a grade atual |
| Quantidades por local | Planejamento › Locais › Importar quantidades… | Exportar planilha |
| Produção diária | Acompanhamento › Produção › Importar planilha | Baixar modelo (.xlsx) |
| Produção da conserva | Acompanhamento › Conserva › Lançamentos › Importar | Exportar (a planilha do próprio contrato) |
| Demandas do cliente | Acompanhamento › Conserva › Demandas › Importar planilha | A planilha do cliente; a resposta sai em Exportar resposta |
| Memória de quantidades | Planejamento › Parametrização › Importar memória | A planilha de áreas por km do cliente |

## Regras comuns

- Use sempre o modelo baixado do sistema e **não altere os nomes das colunas nem das abas**. Colunas marcadas com asterisco (*) são obrigatórias.
- Cada modelo tem uma aba **Instruções** e uma aba **Exemplo**, que não são importadas.
- O cabeçalho pode estar em qualquer uma das 10 primeiras linhas da aba.
- Cada importação aceita até 5.000 linhas.
- Digite números como números, e não como texto. Quando um número vem como texto, a prévia avisa como ele foi lido.
- Os arquivos aceitos são .xlsx e .xlsm.

### Como ler a prévia

A prévia mostra cada linha com a ação que será feita (**Criar**, **Atualizar**, **Ignorar** ou **Erro**) e as mensagens da linha. O resumo no topo conta as linhas válidas, os erros e os avisos, e a caixa **Só linhas com erro ou aviso** filtra o que pede atenção.

- **Erro:** a linha não será importada. Corrija no arquivo e envie de novo.
- **Aviso:** a linha será importada, mas algo merece conferência, como um encarregado que será criado ou um serviço que ficará sem quantidade.

Linhas com erro nunca são gravadas. O botão de importar grava só as linhas válidas.

## Planilha orçamentária

Arquivo **modelo-orcamento.xlsx**. A aba lida é **Orçamento**; a aba **Agrupamentos** é calculada pelas fórmulas do próprio arquivo e serve só de conferência. As colunas de rateio ficam agrupadas e podem ser abertas pelo botão ⊞ do Excel.

| Coluna | Como preencher |
|---|---|
| Código * | Hierárquico, com pontos: 1, 1.1, 1.1.3. O prefixo define o item pai. Só números e pontos. |
| Descrição * | Texto do item. |
| Unidade | Unidade da receita. Unidade e quantidade vazias juntas indicam um índice (título). |
| Quantidade | Maior que zero nas receitas. |
| Preço unitário de venda | Preço de venda por unidade, como no contrato. Obrigatório nas receitas. |
| Total | Fórmula. Não preencha. |
| Serviço | O serviço em que a receita será agrupada. Aceita um nome novo, que será criado. Vazio deixa a receita sem serviço. |
| Compõe a quantidade | Sim ou Não: se a quantidade da receita forma a quantidade do serviço. |
| Alocado | Fórmula de conferência: verde em 100%, amarelo quando parcial. |
| Rateio por | %, Peso ou Venda. Obrigatório quando a receita vai para mais de um serviço. |
| Parte 1 a 5 e Serviço 2 a 5 | Até cinco destinos do rateio. Em %, a parte é o percentual; em Peso, a quantidade física; em Venda, deixe vazio. |
| Qtd. manual do serviço e Unidade do serviço | Quantidade fixa para o serviço da coluna Serviço, como 1 vb. Prevalece sobre a coluna Compõe. |
| Código do órgão | Opcional, até 40 caracteres: o código do serviço na tabela de referência do órgão (SICRO, SINAPI). É a última coluna; ao atualizar um item, em branco mantém o código que ele já tem. |

Na janela de importação, a opção **Códigos que já existem na planilha** decide entre ignorar os itens que já estão no sistema ou atualizar a descrição, a quantidade, o preço e os serviços deles.

Ao importar, o sistema cria os índices, as receitas e os serviços, faz os agrupamentos e os rateios e recalcula o orçamento. Os serviços novos nascem sem composição: o vínculo é feito depois, na planilha orçamentária (seção 7.3).

:::nota
Erros comuns nesta planilha: código repetido, receita com quantidade mas sem unidade, rateio acima de 100%, o mesmo serviço duas vezes na mesma linha e receita com mais de um serviço sem a coluna **Rateio por**.
:::

## Composições

Arquivo **modelo-composicoes.xlsx**, com duas abas de dados.

**Aba Composições**

| Coluna | Como preencher |
|---|---|
| Código * | 01, 01.02 (de um a três algarismos por nível). Linha sem unidade é um grupo. |
| Nome do serviço * | Nome da composição e do serviço. |
| Unidade | Unidade produzida. A unidade DIA não é aceita. |
| Produção por dia | Maior que zero nas composições. |
| Observações | Notas livres. |

**Aba Insumos** (uma linha por insumo de cada composição)

| Coluna | Como preencher |
|---|---|
| Código da composição * | Precisa existir na aba Composições. |
| Tipo * | Equipamento, Mão de obra, Material ou Combustível. |
| Recurso * | Código ou nome do recurso. |
| Nome do recurso | Nome a usar quando o recurso for informado pelo código e ainda não existir. |
| Unidade do recurso e Preço unitário | Usados só ao criar um recurso novo. |
| Quantidade | Equipamento e mão de obra: número de unidades (padrão 1). Material: quantidade por dia. Combustível: litros por dia (vazio = calculado). |
| Horas por dia | De 0 a 24 (padrão 8). |
| Consumo | Equipamento: litros por hora. Material: consumo por unidade produzida. |
| Índice produtivo | De 0 a 1 (aceita de 0 a 100). Padrão 1. |

Opções da importação:

- **Composições que já existem:** substituir os insumos na mesma versão, criar uma versão nova vigente, ignorar ou tratar como erro.
- **Combustível padrão:** o combustível incluído nas composições com equipamentos que consomem combustível.
- **Criar os recursos que ainda não existem.**

## Recursos

Arquivo **modelo-recursos.xlsx**, aba **Recursos**.

| Coluna | Como preencher |
|---|---|
| Grupo * | Mão de obra, Equipamento, Combustível, Material ou Administrativo. Mão de obra e equipamento com preço por hora. |
| Código | Opcional e único na obra. Quando existe, é a chave para atualizar o recurso. |
| Nome * | Único dentro do grupo. |
| Unidade * | h, L, m³, kg, t, un… |
| Preço unitário | Passa a ser o preço vigente. Em branco, mantém o preço atual. |
| Observação | Fonte da cotação, fornecedor. |
| Classe gerencial | Opcional: o nome de uma classe da lista da empresa (Agregados, Betuminoso…), sem diferenciar acentos e maiúsculas. Um nome que não está na lista cria a classe. Em branco, não muda a classe do recurso que já existe. |
| Operador (código) | Só em Equipamento, opcional: o código da mão de obra que opera o equipamento. A mão de obra pode estar numa linha abaixo, na mesma planilha. |
| Operadores por equipamento | Quantos operadores vão por máquina, de mais de 0 a 99. Em branco, 1. |
| Salário (R$/mês) | Só em Mão de obra com unidade h ou mês, opcional: com o salário, o preço é calculado como em **Calcular pelo salário** e substitui o **Preço unitário**. |
| Horas normais por mês | Em branco, 220. |
| Horas extras a 50% por mês | Em branco, 0. |
| Horas extras a 100% por mês | Em branco, 0. |
| Encargos (%) | Obrigatório quando há salário. Ex.: 85 para 85%. |

Com o salário preenchido, a prévia mostra o preço calculado e, na coluna **Pelo salário**, o salário e os encargos usados. Se a linha também tiver um **Preço unitário** diferente, ela avisa que ele foi trocado pelo calculado. A conta fica no histórico de preços do recurso, como quando o preço é calculado pela tela. Salário numa linha que não é mão de obra, ou com unidade diferente de hora e mês, é recusado.

A prévia avisa quando a classe vai ser criada ou quando uma classe desativada volta a ficar ativa.

Opções: **Atualizar nome, unidade, código e classe dos recursos que já existem** e **O preço informado vira o preço vigente**. O preço anterior fica no histórico do recurso.

## Indireto mês a mês

Arquivo **modelo-indireto-mes-a-mes.xlsx**, aba **Indireto**, com os grupos e as linhas da composição mês a mês de um custo indireto (seção 7.8), na ordem da grade. O modelo sai da janela de importação da própria composição, já com uma coluna para cada mês da grade. [[Exportar a grade atual]], na mesma janela, e o botão [[Exportar]] da composição geram o mesmo arquivo já preenchido, com as linhas de título dos grupos em destaque, o subtotal de cada grupo e a linha TOTAL, para editar e importar de volta.

| Coluna | Como preencher |
|---|---|
| Item | Numeração da planilha: 4 para o grupo, 4.1 para o subgrupo, 4.1.2 para a linha. A quantidade de pontos diz o nível de uma linha de título. |
| Descrição * | Nome do grupo, do subgrupo ou da linha. Na linha do cadastro, o nome do recurso, como no cadastro (sem diferenciar acentos e maiúsculas). |
| Origem | **Cadastro** (recurso do cadastro de recursos) ou **Avulsa** (linha com descrição, unidade e preço próprios). Em branco numa linha sem unidade e sem código, a linha é título de grupo. |
| Código do recurso | Código do recurso no cadastro da obra. Com ele, a linha acha o recurso; sem ele, valem o nome e o grupo do recurso. |
| Grupo do recurso | Administrativo, Mão de obra, Equipamento, Combustível ou Material, para achar o recurso pelo nome ou criá-lo. |
| Und * | Unidade da linha: mês, h, L, un, refeição… As quantidades estão nesta unidade. Linha de título fica sem unidade. |
| Preço unitário (R$) | Na linha avulsa, o preço da linha. Na linha do cadastro, só vale para o recurso criado pela importação: o recurso que já existe usa o preço vigente do cadastro, e a prévia avisa se o valor da planilha for outro. |
| Mês 1, Mês 2… | A quantidade em cada mês da obra. O mês do calendário vem entre parênteses, como Mês 1 (nov/26), só para leitura. Em branco ou zero, o mês fica sem quantidade. Na linha calculada pelo efetivo, os meses são só conferência e não são importados. |
| Quant. e Total (R$) | Fórmulas de conferência. Não são importadas; o total do item é calculado pelo sistema, mês a mês. |
| Conta pelo efetivo | **Refeição** ou **Por unidade** para a linha calculada pelo efetivo do mês (seção 7.8). Em branco, a quantidade dos meses é digitada. |
| Dias por mês | Refeição: dias de refeição no mês (em branco, 26). |
| % do efetivo | Percentual do efetivo que entra na conta (em branco, 100). Exemplo: jantar 80. |
| Pessoas por unidade | Por unidade: quantas pessoas cabem em uma unidade (em branco, 10). |
| Mínimo | Por unidade: mínimo de unidades nos meses com gente (em branco, 0). |
| Conta no efetivo | **Sim** soma a linha no efetivo do mês (pessoas em mês ou un; em horas, ÷ 220); **Não** tira. Em branco, automático: soma a linha do cadastro de mão de obra. |
| Come na obra | **Não** tira as pessoas da linha da conta da refeição. Em branco, Sim. |

Regras do arquivo:

- As linhas SUB-TOTAL e TOTAL são ignoradas.
- O mesmo recurso pode aparecer em grupos diferentes. Nome que acha mais de um recurso, linha avulsa sem unidade, grupo do recurso fora da lista e número negativo ou inválido são erros. Linha avulsa sem preço entra com aviso e conta zero.
- **Mês além da grade é erro:** uma quantidade num mês depois do último mês da grade é recusada. Para mais meses, aumente a grade com [[+ Mês]] antes de importar.
- Unidade ou preço diferentes do cadastro geram aviso, e vale o cadastro.
- O arquivo do modelo anterior, sem grupos (colunas Grupo, Código, Insumo, Unidade e Custo unitário), continua sendo aceito: cada linha entra como linha do cadastro.
- Um arquivo sem as colunas da conta pelo efetivo não muda a conta nem as marcas das linhas que já estão na grade.

### Planilha de planejamento

A mesma janela lê a aba de indireto de uma planilha de planejamento de obra, com as colunas ITEM, DESCRIÇÃO, UND, QUANT., o valor unitário, o total e a distribuição por mês. A prévia diz **Arquivo lido como: Planilha de planejamento (aba do indireto)**. A leitura segue estas regras:

- **Grupos:** a linha de título com total vira grupo; a linha de título sem total, logo abaixo, vira subgrupo.
- **Meses:** os meses saem das datas do cabeçalho, e o primeiro mês com valor vira o Mês 1. Se a planilha tem mais meses do que a grade, a grade aumenta, e a prévia avisa.
- **Distribuição:** cada mês recebe a sua fração da quantidade total; o último mês fica com o resto da divisão, para o total da linha bater com a planilha.
- **Preço:** com valor unitário, a linha entra com esse preço e a quantidade total vem do total ÷ unitário. Sem valor unitário (a linha de mão de obra que traz só o total), a linha entra com a unidade **mês**, a quantidade é o número de pessoas em cada mês e o preço é o valor de uma pessoa por mês. Essas linhas de pessoas do grupo de mão de obra já entram contando no efetivo do mês.
- **Fica de fora:** taxa de administração, impostos, fundo de reserva e BDI (estão em Orçamento › Taxas, e a prévia avisa uma vez), as linhas SUB-TOTAL e TOTAL e as linhas zeradas.
- Todas as linhas entram como avulsas. Quando uma linha tem o mesmo nome de um recurso de mão de obra ou equipamento do cadastro, aparece a opção **Ligar mão de obra e equipamento ao cadastro**: com ela, essas linhas entram como linhas do cadastro, ao preço vigente do recurso.

Opções da importação:

- **Substituir a grade inteira** (marcada ao abrir): a grade fica igual ao arquivo, e as linhas e os grupos que não estão nele saem da composição; a janela diz quais linhas saem. Se o arquivo tem linhas com erro, a substituição é recusada, para uma linha não sair da grade por engano: corrija o arquivo ou desmarque a opção.
- Com a opção desmarcada, a importação **mescla**: só as linhas do arquivo mudam, cada uma com todos os meses da linha (mês em branco fica sem quantidade), e as outras ficam como estão. Uma linha do arquivo é a mesma da grade quando tem o mesmo grupo e o mesmo recurso ou a mesma descrição.
- **Criar os recursos que faltam:** o recurso que não está no cadastro é criado com o grupo, a unidade e o preço da planilha. Sem esta opção, essas linhas aparecem na prévia como **Ignorar**.

O resultado mostra os grupos, as linhas gravadas, os recursos criados, as linhas que saíram e as linhas ignoradas. Se a grade foi alterada por outra pessoa enquanto a importação era preparada, nada é gravado: feche a janela, confira a grade e importe de novo.

## Quantidades por local

O modelo das quantidades é a própria planilha exportada pelo sistema em **Planejamento › Locais › Exportar planilha**, já com os locais e os serviços da obra. O diálogo de quantidades de um local também exporta só aquele local.

- **Uma aba por eixo**, com o nome do local e uma linha por faixa de estacas.
- **Aba Áreas**, com uma linha por área.
- **Aba oculta Servicos**, que liga cada coluna ao serviço do orçamento. Não altere nem apague essa aba.

| Aba | Coluna | Como preencher |
|---|---|---|
| Eixo | Início (m) e Fim (m) | Início e fim da faixa, em metros desde o começo do eixo. Sem "(m)" no cabeçalho, o valor é lido como estaca na unidade do eixo (1,5 km; 125; 125+10). |
| Eixo | Unid inicial e Unid final | Rótulos das estacas, só para leitura. A importação usa as colunas de metros. |
| Eixo e Áreas | Uma coluna por serviço | A quantidade do serviço naquela faixa ou área. Vazio = sem quantidade. Não aceita valores negativos. |
| Áreas | Área | Nome da área. |

A planilha também aceita o formato **por estaca**, com uma coluna **Estaca** e uma linha por estaca em ordem crescente, como nos programas de projeto rodoviário. Nesse formato, a quantidade de cada estaca vale até o meio do caminho para as estacas vizinhas.

:::atencao
Não deixe linhas de total abaixo ou dentro da tabela: a importação acusa o erro "Linha de soma". A soma de cada serviço em todos os locais não pode passar da quantidade orçada.
:::

Ao importar, cada aba é ligada a um local (existente, novo ou não importar) e cada coluna a um serviço. Essa ligação fica salva na obra para as próximas importações. Nos serviços importados, a planilha substitui todas as quantidades daquele local, e cada local importado ganha uma nova versão das quantidades. Um local que já existe e não tem quantidade na planilha nem no sistema fica de fora da importação. Para recomeçar do zero, use antes **Excluir quantidades…** (seção 8.6).

## Produção diária

Arquivo **modelo-producao.xlsx**, aba **Produção**, uma linha por lançamento.

| Coluna | Obrigatória | Como preencher |
|---|---|---|
| Data | Sim | dd/mm/aaaa ou célula de data do Excel. Datas futuras não são aceitas. |
| Código do item | Sim | O código do serviço no orçamento. O serviço precisa ter composição. |
| Equipe | Não | Nome de uma equipe cadastrada na obra. |
| Encarregado | Não | Nome ou apelido. Nomes novos podem ser criados na importação. |
| Quantidade | Sim | Número maior ou igual a zero, na unidade do serviço. |
| Frente | Não | Texto livre. |
| Local | Quando o serviço exige | Nome do eixo ou da área cadastrados em Planejamento › Locais. |
| Estaca inicial e Estaca final | Quando o local é um eixo | No padrão do eixo, como 12+300. Precisam estar dentro do eixo e ser diferentes. |
| Obs | Não | Observação. |

Serviços lançados por viagens não entram por esta planilha: as viagens são lançadas pelo aplicativo de campo ou em **Acompanhamento › Viagens**.

Os lançamentos importados ficam com a origem **Importação** e formam um lote, que pode ser desfeito por inteiro logo após a importação.

## Produção da conserva

Na obra de conserva (capítulo 10), o modelo é a própria planilha do contrato, gerada em **Acompanhamento › Conserva › Lançamentos › Exportar**:

- **Uma aba por frente de serviço** do contrato, com o nome da frente e as colunas do layout dela (seção 10.4).
- As colunas de lado levam os nomes dos lados das rodovias, como Sul e Norte.
- As linhas acima do cabeçalho ou entre ele e os dados trazem as larguras dos lados ou os totais. Elas não são lançamento: a prévia avisa e as deixa de fora.

| Coluna | Como preencher |
|---|---|
| Data | dd/mm/aaaa ou célula de data do Excel. Em branco, vale a data da linha de cima, com aviso. |
| Descrição ou Equipe | O serviço da frente e a equipe ou o equipamento (pelo apelido). Nomes com outra grafia são reconhecidos, com aviso. |
| BR | O número da rodovia, ligado a um local da obra na prévia. |
| Km inicial e Km final | O km, como número (250,4). Km em texto é lido como número, com aviso. |
| Sentido | O lado da pista, pelo nome que a rodovia usa. |
| Medidas | Largura de cada lado, comprimento, largura e espessura ou quantidade, conforme o layout. |

As quantidades da planilha servem só de conferência: o sistema recalcula cada lançamento pelas medidas, e a prévia compara os totais de cada aba. A linha com a largura de mais de um lado vira um lançamento por lado.

## Demandas do cliente

A planilha de pedidos do cliente, importada em **Conserva › Demandas › Importar planilha** (seção 10.7):

- **Uma aba por equipe ou grupo**, que vira o grupo dos itens; na prévia, cada aba recebe a equipe e a frente que vão atender.
- **Uma linha por item**, com o cabeçalho reconhecido pelo nome: Nº, RODOVIA, SENTIDO, KM INICIAL, KM FINAL, ELEMENTO, AÇÃO, DATA LIMITE, EVIDÊNCIA e CORREÇÃO. As demais colunas, como TIPO e DIMENSÃO, vão para o detalhe do item.
- **As fotos** dentro da célula da EVIDÊNCIA (a foto do pedido) e da CORREÇÃO (o item que já veio atendido), ou sobre a célula.

O mesmo número em abas diferentes é uma demanda só. O tipo da demanda, quem mandou e a data da chegada são escolhidos na prévia. A planilha de resposta (**Exportar resposta**) volta no mesmo layout, com a foto da correção e as colunas SITUAÇÃO e ATENDIDO EM.

## Memória de quantidades

A planilha da área de cada km da rodovia, importada em **Planejamento › Parametrização › Memória de quantidades** (seção 10.10):

- **Uma aba por rodovia**, ligada a um local da obra na prévia.
- **Uma linha por km**, com o km como número na primeira coluna e uma coluna com a área de cada lado.
- Acima dos dados, as linhas **Unidade**, **Quantidade** (o total da coluna) e **Meta/Dia** (a produção esperada por dia de trabalho em cada coluna).

Cada linha vale do km dela até o km da linha seguinte. A meta por dia vai para a frente escolhida na prévia.

<!-- quebra -->

# Integração com assistentes de IA

O InfraWork pode ser ligado a assistentes de inteligência artificial, como o Claude e o ChatGPT, por meio do protocolo MCP. Com a ligação feita, o assistente consulta e opera o sistema em seu nome, **sempre com as permissões do seu usuário**: ele vê as mesmas obras que você e faz apenas o que o seu papel permite. Ações que apagam dados ou mexem em muitos registros pedem a sua confirmação.

Exemplos do que se pode pedir ao assistente:

- "Quais serviços da obra BR-000 estão atrasados e quanto falta de cada um?"
- "Monte a programação da próxima semana com as equipes disponíveis."
- "Lance a produção desta planilha."

## Conectar um assistente

1. Clique no seu avatar e em **Conectar IA, tokens e status**.
2. Confira se o servidor está no ar e copie o **Endereço do servidor**.
3. Em **Como conectar**, escolha o assistente (Claude, ChatGPT, Claude Code, Cursor ou agentes como o n8n) e siga as instruções da aba.
4. Na primeira conexão, o assistente abre a tela **Conectar IA ao InfraWork**. Confira o nome do aplicativo e o usuário e clique em [[Permitir]].

![Conexão de assistentes de IA ao InfraWork](conectar-ia.jpg)

## Tokens pessoais

Ferramentas que não usam o login pelo navegador, como agentes de automação, usam um **token pessoal**:

1. Em **Tokens pessoais**, informe o **Nome do novo token** e a **Validade** (30 dias, 90 dias, 1 ano ou sem validade).
2. Clique em [[Gerar token]] e copie o token na hora: ele não aparece de novo.
3. Para cortar o acesso, clique em [[Revogar]] na linha do token.

:::atencao
Um token dá acesso ao sistema com as suas permissões. Guarde-o como uma senha e revogue os tokens que não usa mais.
:::

<!-- quebra -->

# Perguntas frequentes

### O previsto, o avanço e a curva S aparecem vazios.

A obra não tem linha de base vigente. No Planejamento, abra o cronograma, aguarde o cálculo e use **Travar como linha de base** com a opção **Tornar vigente** (seção 8.8).

### Não consigo editar o orçamento: aparece "Somente leitura".

Há uma linha de base vigente, ou não há plano em edição. Para alterar, desmarque a linha de base vigente e crie um plano em edição a partir dela; para mudar o contrato, lance um aditivo.

### Um serviço não aparece para lançar produção.

O serviço precisa ter composição vinculada no orçamento. Se ele é lançado por viagens, aparece em Viagens, e não no formulário de produção.

### O cronograma mostra tarefas "sem produção".

A composição do serviço não tem produção por dia, ou o serviço não está ligado a uma composição. Confira em Orçamento › Composições e no painel do serviço na planilha orçamentária.

### Arrastei a barra e a produtividade não mudou.

É o comportamento esperado: o término muda o número de equipes, e a produtividade vem da composição. Para mudar a produtividade, altere a composição.

### O cronograma não mostra o % executado nem o término previsto.

Essas colunas aparecem só no plano travado, que fica no modo Controle. Abra a linha de base no seletor do plano, no topo do cronograma. No plano em edição, o modo é Programação (seção 8.8).

### A tarefa do indireto mês a mês avisa meses de serviço sem indireto planejado.

A composição mês a mês termina antes do último serviço direto do plano. Abra a composição no orçamento, use **Ajustar ao plano** ou **+ Mês**, preencha os meses novos e abra o cronograma para recalcular.

### Um serviço aparece com saldo "Sem local" em Planejamento › Locais.

Parte da quantidade orçada do serviço ainda não foi informada em nenhum local. Abra a grade do local e complete, ou confira se a coluna do serviço veio preenchida na planilha importada. Um serviço que não acontece num lugar específico, como um projeto, pode ficar sem local.

### A produção lançada não aparece no tempo-caminho.

O lançamento foi feito sem local e estacas. Edite o lançamento em Acompanhamento › Produção e informe o local e as estacas. Para evitar, marque **Local obrigatório** na parametrização do serviço.

### Uma viagem ficou sem DMT.

Falta a estaca de acesso de um dos locais (no mesmo eixo) ou a distância fixa do par origem → destino. Complete o cadastro em Acompanhamento › Origens e destinos, ou ajuste a DMT na viagem.

### Um caminhão não aparece nas viagens.

O veículo precisa estar ativo em Gerencial › Frota. Se a empresa usa a FleetHub, confira as obras da FleetHub marcadas em Gerencial › Obras › Editar dados.

### O apontador não vê a obra no aplicativo.

Libere a obra para ele em Gerencial › Usuários, no ícone de prédio da linha dele. Depois, ele toca em Atualizar no aplicativo.

### Esqueci a senha.

Use **Esqueci minha senha** na tela de acesso ou peça ao administrador para redefinir em Gerencial › Usuários.

### Um lançamento da conserva aparece com o selo Conferir.

O lançamento veio do aplicativo sem a posição do celular, ou o km lançado está a mais de 300 m do km calculado pela posição. Passe o mouse sobre o selo para ver o motivo, confira o km e corrija o lançamento se preciso (seção 10.5).

### O menu Conserva não aparece no Acompanhamento.

A obra não está na modalidade conserva, ou a conserva não está habilitada para a empresa. O administrador muda a modalidade em Gerencial › Obras › Editar dados (seção 10.2).

### O apontador não vê a programação nem as demandas no aplicativo.

O aplicativo mostra o cartão **Programação** só quando a semana atual ou a próxima têm itens, e o cartão **Demandas** só quando a obra tem tipos de demanda ou itens. Confira a programação em Conserva › Programação e os tipos em Planejamento › Parametrização (seções 10.7 e 10.8), e peça ao apontador para abrir o aplicativo com internet.

### Importei uma planilha de produção errada.

Logo depois da importação, use **Desfazer importação** na página Produção para remover o lote inteiro.

<!-- quebra -->

# Glossário

| Termo | Significado |
|---|---|
| Aditivo | Alteração formal da planilha de venda do contrato: quantidades, exclusões e itens novos. |
| Agrupar | Ligar receitas da planilha orçamentária a um serviço. |
| Área | Local da obra sem estaqueamento, como uma obra de arte ou um pátio. |
| Composição | Receita de custo de um serviço: recursos, consumos e produção da equipe por dia. |
| Conserva | Obra de contrato recorrente de manutenção de rodovias, sem cronograma: a produção é lançada por frente de serviço, com o km e o lado. |
| Controle | Modo do plano travado: mostra o executado e o término previsto a partir da produção lançada. |
| Curva S | Gráfico do avanço acumulado no tempo, previsto e realizado. |
| Demanda | Pedido formal do cliente com prazo, como o termo de ocorrência do fiscal. Tem um ou mais itens, cada um com o local, o que fazer e a foto do pedido. |
| Dependência | Ligação entre tarefas que define a ordem de execução. |
| Diário de obra | O relatório de cada dia da obra: clima, expediente, efetivo, equipamentos, atividades, demandas atendidas, ocorrências e fotos. Montado a partir dos lançamentos e aprovado. |
| DMT | Distância média de transporte entre a origem e o destino de uma viagem, em km. |
| Efetivo do mês | Média de pessoas trabalhando no mês: a mão de obra das equipes no plano mais as linhas de pessoas das composições mês a mês do indireto. É a base das linhas calculadas pelo efetivo (refeição, alojamento). |
| Eixo | Local linear da obra, com estaqueamento. |
| Encarregado | Responsável por uma ou mais equipes e pelos lançamentos delas. |
| Equipamento de carga | A máquina que carrega o caminhão numa viagem, como uma escavadeira ou uma carregadeira. |
| Equipes (na tarefa) | Quantas equipes executam a tarefa ao mesmo tempo. Multiplica a produção da composição. |
| Escopo | Quanto da quantidade orçada de cada serviço já está em tarefas do plano. |
| Estaca | Posição ao longo do eixo. |
| Faixa da obra | Representação do eixo que mostra onde cada serviço já foi executado. |
| Forma de medir | Como sai a quantidade de um lançamento: digitada (quantidade e contagem) ou calculada pelas medidas (extensão, extensão × largura e dimensões), vezes o fator. |
| Frente de serviço | Na conserva, o grupo de serviços lançados juntos por uma equipe ou por um equipamento; é uma aba da planilha de produção do contrato. |
| Índice | Item-título da planilha orçamentária, sem valor próprio. |
| Indireto | Custos da obra que não pertencem a um serviço: mobilização, administração local. |
| Indireto analítico | Custo indireto em composição mês a mês: grupos de linhas (recursos do cadastro ou linhas avulsas, com preço próprio), com a quantidade de cada mês da obra e o subtotal de cada grupo. O total é a soma dos meses. |
| Lado | O lado da pista: lado direito (LD), canteiro central (CC) ou lado esquerdo (LE), com o nome que a rodovia usa, como Sul e Norte. |
| Lançamento | Registro da produção de um serviço num dia. |
| Linha de base | Plano travado e aprovado, referência do previsto. |
| Linha de base vigente | A linha de base em uso pelo acompanhamento. |
| Marco de km | Ponto do traçado de uma rodovia com o km dele. Com os marcos, o aplicativo de campo calcula o km pela posição do celular. |
| Medição | Apuração do valor executado num período, por item da planilha de venda. |
| Memória de quantidades | A área de cada faixa de km em cada lado da rodovia, como a área roçável. É a base do % coberto no diagrama da rodovia. |
| Mês da obra | Contagem dos meses do indireto mês a mês: o Mês 1 é o mês do calendário da data de início do plano, e os seguintes vêm em ordem (Mês 1 · nov/26, Mês 2 · dez/26…). |
| Parametrização | Configuração de como cada serviço é lançado em campo. |
| Plano em edição | Versão do cronograma ainda aberta a alterações. |
| Prazo (da demanda) | O limite para atender um item de demanda: o prazo do item, o da demanda ou a chegada mais o prazo padrão do tipo. |
| Produção por dia | Quanto uma equipe executa por dia, segundo a composição. |
| Programação semanal | O que cada frente de serviço da obra de conserva vai fazer na semana: o executor, a rodovia, o trecho de km, os lados e os dias. Vai ao centro de operação do cliente. |
| Rateio | Divisão de uma receita entre dois ou mais serviços. |
| Receita | Item cobrado do cliente na planilha de venda. |
| Recurso | Insumo: mão de obra, equipamento, combustível, material ou administrativo. |
| Serviço | Unidade de trabalho do sistema: reúne receitas, tem composição, entra no cronograma e recebe produção. |
| Tempo-caminho | Diagrama de estacas por tempo que mostra o avanço das frentes de serviço. |
| Tipo de demanda | A classe do pedido do cliente na obra, com o prazo padrão em horas, como um pedido com prazo de 24 h. |
| Valor agregado | Valor do que foi executado, pelos preços do contrato. |
| Viagem | Transporte de uma carga por um caminhão, com origem, destino, quantidade e DMT. |
