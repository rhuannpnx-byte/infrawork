# Obra de conserva

A **obra de conserva** é um contrato recorrente de manutenção de rodovias: roçada, limpeza de drenagem, remendos, poda e serviços parecidos, feitos todo dia ao longo de uma ou mais rodovias. Ela não tem cronograma nem linha de base: o que importa é o que foi feito em cada trecho, em cada lado da pista, dia a dia.

Por isso a obra de conserva trabalha de um jeito próprio:

- a produção é organizada por **frente de serviço** (roçada mecanizada, roçada manual, remendos…), e cada frente pertence a um **contrato**;
- cada lançamento diz a rodovia, o km e o **lado** da pista, com os nomes que a rodovia usa (Sul e Norte, Leste e Oeste);
- a quantidade sai das medidas informadas no campo (extensão, largura, comprimento × largura × espessura) e é sempre **calculada pelo sistema**;
- no aplicativo de campo, o km vem da posição do celular, calculado pelos **marcos de km** da rodovia, inclusive sem internet;
- a produção de cada contrato sai numa planilha com uma aba por frente, e a mesma planilha pode ser importada;
- os pedidos do cliente chegam como **demandas**, com prazo, e são atendidos pelo campo com a foto da correção;
- a semana de cada frente vai ao cliente na **programação semanal**, o dia vira o **diário de obra** e o mês vira a **medição** do contrato.

:::nota
A conserva é habilitada por empresa, pelo suporte do InfraWork. Sem ela, a opção de modalidade não aparece na obra e as telas deste capítulo mostram **Conserva não habilitada**.
:::

## Roteiro da obra de conserva

1. **Modalidade.** Marque a obra como conserva (seção 10.2).
2. **Rodovias.** Cadastre os eixos das rodovias em Planejamento › Locais, com o traçado, e dê a cada um os lados e os marcos de km (seção 10.3).
3. **Cadastro.** Em Acompanhamento › Conserva › Cadastro, cadastre os contratos, os serviços com a forma de medir, as frentes de serviço e os equipamentos com o apelido usado no campo (seção 10.4).
4. **Equipes e apontadores.** Cadastre as equipes da obra (seção 8.5) e libere a obra aos apontadores (seção 6.3).
5. **Dia a dia.** A produção chega do aplicativo de campo ou é lançada no web; o escritório confere em **Lançamentos** (seção 10.5) e tira a planilha do contrato (seção 10.6).
6. **Demandas.** Cadastre os tipos de demanda, registre ou importe os pedidos do cliente e acompanhe os prazos; o campo atende pelo aplicativo (seção 10.7).
7. **Semana.** Monte a programação de cada semana, marque como enviada e confira o programado × executado (seção 10.8).
8. **Diário.** Monte e aprove o diário de obra de cada dia (seção 10.9).
9. **Mapa e medição.** Acompanhe a cobertura no mapa da rodovia (seção 10.10) e feche a medição de cada contrato com os preços vigentes (seção 10.11).

A página **Cadastro** tem ao lado o quadro **O que falta para lançar**, com as etapas da obra de conserva: contratos e frentes de serviço, serviços e forma de medir, equipes, locais com eixo e lados, equipamentos, tipos de demanda, apontadores e produção lançada. Cada etapa diz o que falta e leva à tela onde se resolve, pelo botão [[Resolver]].

## Marcar a obra como conserva

A modalidade é definida pelo administrador, nos dados da obra:

1. Em **Gerencial › Obras**, abra a obra e clique em [[Editar dados]].
2. Em **Modalidade**, escolha **Conserva**. A outra opção, **Obra**, é a obra com orçamento, plano e linha de base.
3. Clique em [[Salvar]].

![Modalidade da obra nos dados da obra](conserva-modalidade.jpg)

Com a obra em conserva, o menu do Acompanhamento ganha o grupo **Conserva**, com as páginas **Lançamentos**, **Demandas**, **Programação**, **Diário**, **Mapa da rodovia**, **Medição** e **Cadastro**. As demais páginas do sistema continuam disponíveis, como Produção, Fotos e mapa e Equipes e encarregados.

## Rodovias: lados e marcos de km

As rodovias da obra de conserva são eixos cadastrados em **Planejamento › Locais**, como em qualquer obra (seção 8.6), com a numeração em km e o traçado vinculado por um arquivo .kml ou .kmz. Na tabela de eixos, a coluna **Lados e marcos** abre a janela de cada eixo; enquanto o eixo não tem lados, o botão mostra **Sem lados**.

![Lados e marcos de km de uma rodovia](conserva-lados-marcos.jpg)

### Lados

1. Em **Lados**, dê o nome que a rodovia usa para o **Lado direito (LD)**, o **Canteiro central (CC)** e o **Lado esquerdo (LE)**. Os atalhos **Sul / Norte**, **Leste / Oeste** e **Direito / Esquerdo** preenchem os três de uma vez.
2. Deixe em branco o lado que a rodovia não tem, como o canteiro de uma pista simples.
3. Clique em [[Salvar os lados]].

Os nomes aparecem na escolha do lado, no web e no aplicativo, e nos títulos das colunas da planilha. O lançamento por lado só aceita os lados que têm nome.

### Marcos de km

Os marcos ligam cada km ao seu ponto no traçado. São eles que permitem ao aplicativo de campo calcular o km pela posição do celular.

1. Clique em [[Importar marcos do KMZ]] e escolha o arquivo .kmz ou .kml com os pontos de km da rodovia. O nome de cada ponto diz o km, como "km 164" ou "KM=164+000".
2. Confira a prévia: quantos marcos ficaram a menos de 150 m do traçado, de que km a que km, e quantos pontos foram descartados e por quê. Com **Só km inteiros** marcado, fica um marco por km.
3. Clique em [[Gravar N marcos]], ou em [[Descartar a prévia]].

O mapa mostra os marcos sobre o traçado, e a lista abaixo dele traz o km, a distância no traçado e as coordenadas de cada um. Gravar outra vez substitui os marcos do eixo. [[Apagar os marcos]] tira todos, e o aplicativo deixa de calcular o km pela posição naquele eixo.

:::atencao
Os marcos precisam do traçado do eixo. Sem o mapa vinculado, a janela pede para vincular o mapa antes de importar os marcos.
:::

## Cadastro da conserva

Em **Acompanhamento › Conserva › Cadastro** ficam os contratos e os preços de cada um, as frentes de serviço, os serviços, os equipamentos, a memória de quantidades e os tipos de demanda da obra. O administrador e o engenheiro alteram o cadastro; o apoio só consulta. O botão [[Locais (rodovias, lados e marcos)]] leva à página de locais.

![Cadastro da conserva: contratos, frentes de serviço e serviços](conserva-cadastro.jpg)

### Contratos

Clique em [[Novo contrato]] e informe o **Número** (obrigatório), o **Nome**, o **Cliente** e o início e o fim da vigência. Desmarque **Contrato ativo** quando ele terminar. Cada frente de serviço aponta o seu contrato, e a planilha de produção sai por contrato. Excluir um contrato deixa as frentes dele sem contrato; os lançamentos não mudam.

### Serviços e forma de medir

Na obra de conserva, os serviços lançáveis são cadastrados aqui, sem composição. Clique em [[Novo serviço]] e informe:

- **Descrição** e **Unidade** (ha, km, t, m, un…), obrigatórias;
- **Código**: sem ele, o sistema numera (CS001, CS002…);
- **Quantidade do contrato**, opcional;
- **Forma de medir**, que diz o que o lançamento informa e como a quantidade é calculada;
- **Fator**, nas formas por medida;
- **O lançamento pede**: **Lado (LD, CC, LE)**, **Faixa da pista**, **Chuva** e **Posição do celular**.

![Serviço com a forma de medir e o fator](conserva-servico.jpg)

| Forma de medir | O que o lançamento informa | Quantidade |
|---|---|---|
| Quantidade | A quantidade | Digitada |
| Extensão | Km inicial e km final | Extensão em metros × fator |
| Extensão × largura | Km inicial, km final e largura | Área em m² × fator |
| Dimensões | Km, comprimento, largura e espessura | Volume em m³ × fator |
| Contagem | Km e a quantidade | Digitada |

O **Fator** leva a medida em metros, m² ou m³ à unidade do serviço. Os atalhos ao lado do campo preenchem os casos comuns: **ha** (0,0001), **km** (0,001), **t** (2,4, a massa asfáltica em toneladas por m³), **m²** e **m** (1). Por exemplo, uma roçada de 2.500 m com 4 m de largura dá 10.000 m², que vezes 0,0001 são 1 ha.

O que o lançamento pede:

- **Lado:** o lançamento exige o lado da pista, entre os lados com nome do local.
- **Faixa da pista:** o lançamento exige a faixa (1ª, 2ª ou 3ª), como nos remendos.
- **Chuva:** o lançamento mostra a opção **Choveu durante o serviço**.
- **Posição do celular:** o aplicativo oferece **Usar minha posição** para preencher o km.

:::nota
A quantidade das formas por medida é sempre calculada pelo sistema a partir das medidas. O aplicativo, o web e a importação chegam ao mesmo número, e uma quantidade digitada é ignorada. O preço de venda do serviço fica na planilha de venda do orçamento.
:::

A forma de medir também aparece em **Planejamento › Parametrização** (seção 8.3), que vale para qualquer obra.

### Frentes de serviço

A frente agrupa os serviços lançados juntos por uma equipe ou por um equipamento e corresponde a uma aba da planilha de produção do contrato. Clique em [[Nova frente]] e informe:

1. **Nome**, que é o nome da aba na planilha (até 31 caracteres na exportação), o **Contrato** e a **Ordem** das abas.
2. **Layout da aba**: as colunas que a aba da frente tem na planilha e na grade da tela (tabela abaixo).
3. **O lançamento escolhe**: **Equipe** ou **Equipamento**. Na frente por equipamento, o lançamento escolhe o equipamento pelo apelido, e a equipe vem dele.
4. **Serviços da frente**: marque os serviços. Em **Nome na planilha (opcional)**, informe o nome que o serviço tem na coluna de descrição da planilha, quando for diferente da descrição do cadastro.
5. Clique em [[Salvar frente]].

![Frente de serviço com o layout da aba e os serviços](conserva-frente.jpg)

| Layout da aba | Uso típico | O que a aba traz |
|---|---|---|
| Área por lado | Roçada mecanizada, um lado por linha | Executor, km inicial e final, metragem, sentido, a área de cada lado e o total |
| Área nos três lados | Roçada manual, os três lados na mesma linha | Equipe, km inicial e final, metragem, a largura e a área de cada lado e o total do dia |
| Extensão | Limpeza de drenagem | Serviço, equipe, km inicial e final, produção em km e sentido |
| Extensão por lado | Roçada entre as cercas | Serviço, km inicial e final, metragem, uma coluna por lado com nome e o total |
| Dimensões (C × L × E) | Remendos | Serviço, km, comprimento, largura, espessura, sentido, faixa, volume e toneladas |
| Ponto | Reparos em dispositivos de drenagem | Sentido, ponto, km inicial e final, produção e o tipo de dispositivo |
| Contagem | Serviços contados num km | Serviço, sentido, km e quantidade |

A frente sem serviço não aparece no lançamento. Para parar de lançar numa frente, desmarque **Frente ativa** em vez de excluir: a exclusão deixa os lançamentos dela sem frente e fora da planilha.

### Equipamentos da obra

Os equipamentos são os veículos da frota da empresa (cadastrados em **Gerencial › Frota**, seção 6.5) com o apelido usado no campo. Clique em [[Novo equipamento]] e informe o **Veículo da frota**, o **Apelido no campo** (até 30 caracteres, como TP 01, sem repetir na obra) e a **Equipe** do equipamento. O equipamento inativo não aparece no lançamento; prefira desmarcar **Ativo nesta obra** a excluir.

Na frente que lança por equipamento, o equipamento é obrigatório no lançamento, e a equipe dele, com o encarregado da equipe, entra no lançamento sozinha.

### Preços, memória e tipos de demanda

As outras seções do cadastro são explicadas junto com as páginas que as usam:

- **Preços do contrato:** o preço unitário de cada serviço, com a vigência, usado na medição (seção 10.11);
- **Memória de quantidades** e **Meta por dia das frentes:** a área de cada km e lado da rodovia e a produção esperada por dia, usadas no mapa da rodovia (seção 10.10);
- **Tipos de demanda:** os tipos de pedido do cliente, com o prazo padrão (seção 10.7).

## Lançamentos da conserva

A página **Acompanhamento › Conserva › Lançamentos** mostra a produção do mês por frente, nas colunas da aba da planilha de cada frente.

![Lançamentos da conserva: a grade de uma frente, com o selo Conferir](conserva-lancamentos.jpg)

- **Contrato e Mês:** o contrato aparece quando a obra tem mais de um; o mês vai até o mês atual.
- **Indicadores:** o total do mês em cada unidade (ha, km, t, un…), sem somar unidades diferentes, o número de lançamentos e quantos estão **A conferir**.
- **Abas:** uma por frente do contrato, com o número de lançamentos do mês. As colunas de lado levam os nomes dos lados das rodovias.
- **Situação:** o selo **Conferir** marca o lançamento que veio do aplicativo sem a posição do celular, ou cujo km lançado está a mais de 300 m do km pela posição do celular. Passe o mouse sobre o selo para ver o motivo.
- **Corrigir:** o lápis abre o lançamento para editar e a lixeira o exclui. Quando a linha junta mais de um lançamento, como os três lados da roçada manual, o botão **…** lista cada lado para editar ou excluir.

O selo **Conferir** não bloqueia nada: ele só aponta o lançamento para o escritório confirmar o local e o km. Os lançamentos da conserva também aparecem em **Acompanhamento › Produção**, com os demais.

Para lançar no web, clique em [[Lançar produção]]. A janela é a mesma da página Produção (seção 9.2): ao escolher um serviço com forma de medir, ela mostra o bloco **Medida do serviço**, com a frente, o equipamento, o lado, as medidas e a quantidade calculada. O apoio consulta a página sem lançar.

## Planilha de produção do contrato

A produção de cada contrato sai numa planilha .xlsx com uma aba por frente de serviço, nas colunas do layout de cada frente. A mesma planilha pode ser importada, por exemplo para carregar a produção de meses anteriores.

### Exportar

Clique em [[Exportar]] e escolha **Só o mês escolhido** ou **Todo o contrato**. O arquivo traz o código da obra e o número do contrato no nome. As abas seguem a ordem das frentes, e as linhas acima dos dados trazem as larguras dos lados ou os totais, conforme o layout.

### Importar

1. Clique em [[Importar]] e em [[Escolher arquivo]]. As frentes do contrato são associadas às abas pelo nome.
2. Confira a **prévia**. Nada é gravado antes de você confirmar.
3. Clique em [[Importar N lançamentos]].

![Prévia da importação: abas, rodovias, nomes de equipe e equipamento](conserva-importar.jpg)

A prévia tem:

- **Resumo:** os lançamentos para importar, os recusados com erro, os que ficam fora da importação e os avisos, além dos avisos de cada aba, como as linhas de totais acima dos dados, que não são lançamento.
- **Abas e frentes:** a frente de cada aba (ou **Não importar esta aba**), o layout lido e a **Equipe das linhas sem equipe**, para as abas que não têm coluna de equipe.
- **Rodovias (coluna BR):** o local de cada rodovia da planilha.
- **Nomes de equipe e trator:** a equipe ou o equipamento de cada nome da planilha. Grafias diferentes do mesmo nome aparecem juntas, com o aviso **grafias diferentes**.
- **Descrições e serviços:** o serviço da frente de cada descrição, ou **Não importar estas linhas**.
- **Totais: planilha × InfraWork:** por aba, o total da planilha, as linhas recusadas, o total recalculado pelas medidas e a diferença.
- **Lançamentos:** cada linha com a situação (**Importar**, **Recusada** ou **Não importar**), a medida, a quantidade calculada e as mensagens. **Só com erro ou aviso** filtra o que pede atenção.

![Linhas da prévia com erro ou aviso](conserva-importar-linhas.jpg)

A linha com a largura de mais de um lado vira um lançamento por lado. A quantidade de cada lançamento é recalculada pelas medidas, como em qualquer lançamento da conserva.

| Mensagem | O que significa |
|---|---|
| Data em branco: vale a da linha de cima | A linha não tem data; vale a da linha anterior. Confira. |
| Nome fora do padrão | O nome da equipe ou do equipamento foi reconhecido com outra grafia. |
| Km fora do local | O km não está no trecho da rodovia: a linha é recusada. |
| Ano diferente do resto da aba | A data parece digitada com o ano errado: a linha é recusada. |
| Km em texto | O km veio como texto e foi lido como número. Confira o valor lido. |
| Sentido não reconhecido | O lado da linha não corresponde a nenhum lado com nome do local: a linha é recusada. |

Depois de importar, o botão [[Desfazer esta importação]] remove o lote inteiro, se algo não bater.

:::atencao
A importação não confere se os lançamentos já estão no sistema. Importar duas vezes o mesmo período duplica a produção; nesse caso, desfaça a importação repetida.
:::

## Demandas do cliente

A **demanda** é um pedido formal do cliente com prazo: o termo de ocorrência do fiscal, o levantamento de pontos a corrigir, o pedido urgente do centro de operação. Cada demanda tem um ou mais **itens**, e cada item diz onde (a rodovia, o km e o lado), o que fazer (o elemento e a ação, como "vegetação alta" e "roçar") e traz a **foto de evidência**, a foto do pedido. O escritório registra as demandas e acompanha os prazos; o campo atende pelo aplicativo, com a **foto da correção** (veja o manual do aplicativo de campo).

A página fica em **Acompanhamento › Conserva › Demandas**. Quem lança na obra atende; quem planeja a obra também cadastra, edita, cancela e exclui. O cliente da obra não vê as demandas.

### Tipos de demanda e prazos

Cada obra tem os seus tipos de demanda, cadastrados em **Conserva › Cadastro › Tipos de demanda**:

1. Clique em [[Novo tipo de demanda]].
2. Informe o **Nome curto**, como "Ocorrência", e o **Prazo (horas)**, como 24 para um pedido com prazo de 24 h. Vazio, o tipo não tem prazo padrão.
3. Se quiser, informe a **Ordem** na lista e a **Descrição**.
4. Clique em [[Salvar o tipo]].

![Tipos de demanda no cadastro, com o prazo padrão](conserva-tipos-demanda.jpg)

Um nome que já existe na obra, mesmo com outras maiúsculas, altera o tipo existente. O tipo com demandas não pode ser excluído: desmarque **Tipo ativo**, e ele deixa de receber demandas novas.

O prazo de cada item é, nesta ordem:

1. o **prazo do item**, quando informado;
2. senão, o **prazo da demanda**;
3. senão, a hora em que a demanda chegou mais o **prazo padrão do tipo**.

O prazo informado só com a data vale até o fim do dia. O item pendente com o prazo já passado está **vencido**; o que vence nas próximas 6 horas está **vencendo**.

| Situação do item | Quando |
|---|---|
| Aberto | O item chegou e ninguém começou a atender. |
| Em atendimento | Alguém iniciou o atendimento ou mandou a foto da correção. |
| Atendido | O serviço foi feito. O sistema grava quando e quem. |
| Cancelado | O item não vai ser feito, com o motivo. Só quem planeja a obra cancela e reabre. |

A situação da demanda vem dos itens: **Atendida** sem item pendente (ou **Cancelada**, se todos foram cancelados), **Em atendimento** quando algum já foi atendido ou começado, e **Aberta** nos demais casos. O prazo da demanda é o menor prazo entre os itens pendentes.

### O painel de prazos

![Demandas do cliente: os indicadores e as demandas na ordem do prazo](conserva-demandas.jpg)

- **Filtros:** **Tipo**, **Situação** (pendentes, vencidas ou vencendo em 6 h, abertas, em atendimento, atendidas, canceladas ou todas), **Grupo**, o período em que foram **Recebidas** e o **Número**.
- **Indicadores:** os itens **Pendentes**, **Vencidos** e **Vencendo em 6 h**, e os atendidos **no prazo**, **fora do prazo** e **sem foto**.
- **Demandas:** na ordem do prazo, com a chegada, o prazo, quantos itens já foram atendidos e a situação. A seta abre os itens, com a quem o pedido foi endereçado, onde, o quê, o prazo, a situação e as fotos, e os botões [[Abrir]] e [[Atender]].

### Nova demanda

Para o pedido que chega por mensagem ou em papel:

1. Clique em [[Nova demanda]].
2. Escolha o **Tipo** e informe o **Número**, que não se repete no mesmo tipo, **Quem mandou** e **Recebida em**.
3. Se o pedido tem um prazo próprio, informe o **Prazo da demanda**. Vazio, vale a chegada mais o prazo do tipo.
4. Em cada item, informe:
   - **Grupo**, a quem o pedido foi endereçado, como veio;
   - **Equipe** e **Frente** que vão atender, se já se sabe;
   - **Local**, **KM inicial** e **KM final** (vazio, o item é um ponto) e **Lado**, com os nomes dos lados da rodovia;
   - **Elemento**, **Ação** e **Detalhe**;
   - **Prazo do item**, quando for diferente do da demanda;
   - a **Foto de evidência**.
5. Use [[Adicionar item]] para os demais pontos e clique em [[Criar a demanda]].

![Nova demanda com um item](conserva-demanda-nova.jpg)

O item sem local guarda o texto como veio. Para mudar uma demanda, use o botão **…** da linha e [[Editar a demanda]]; o item já atendido não pode ser tirado da demanda.

### Importar a planilha de demandas

O pedido que chega em planilha .xlsx entra de uma vez, com as fotos. A planilha tem uma aba por equipe ou grupo, uma linha por item, e as colunas são reconhecidas pelo nome do cabeçalho:

| Coluna | O que vira |
|---|---|
| Nº | O número da demanda. O mesmo número em abas diferentes é uma demanda só. |
| RODOVIA | O local do item, associado na prévia. |
| SENTIDO | O lado: Leste e Sul são o lado direito, Oeste e Norte o esquerdo, CC ou canteiro o canteiro central. Os nomes dos lados da rodovia valem primeiro. "Não consta" fica sem lado, com o texto. |
| KM INICIAL e KM FINAL | O km do item, na numeração do local. Sem o final, um ponto. |
| ELEMENTO e AÇÃO | O que fazer. |
| DATA LIMITE | O prazo do item. |
| EVIDÊNCIA | A foto do pedido, dentro da célula ou sobre ela. |
| CORREÇÃO | A foto da correção, quando o item já veio atendido. |
| Outras, como TIPO e DIMENSÃO | O detalhe do item. |

1. Clique em [[Importar planilha]] e em [[Escolher arquivo]].
2. Na prévia, escolha o **Tipo das demandas** e informe **Quem mandou** e **Recebida em**.
3. Em **Abas (grupos) e a quem atribuir**, escolha a **Equipe** e a **Frente** de cada aba, ou desmarque **Importar**.
4. Em **Rodovias (coluna RODOVIA)**, confira o local de cada rodovia da planilha.
5. Confira as demandas e os itens. **Só com erro ou aviso** mostra só as linhas que pedem atenção.
6. Clique em [[Importar N demandas]].

![Prévia da importação: as abas, as rodovias, as demandas e os itens com a foto](conserva-demandas-importar.jpg)

Nada é gravado antes de importar. Os indicadores da prévia dizem quantas demandas são novas, quantos itens e fotos entram, quantos itens já vieram atendidos, quantas demandas já existem e quantas linhas foram recusadas. A demanda que já existe fica de fora. O item que veio com a foto de correção entra atendido, na hora da chegada da demanda, com a observação "Atendido antes da importação".

A importação forma um lote: o botão **…** da demanda importada tem [[Desfazer a importação]], que retira o lote inteiro enquanto nenhum item foi atendido ou alterado.

### Atender um item

[[Abrir]] mostra o painel do item: o prazo e de onde ele vem, o local no mapa, o que fazer, a equipe e a frente, as fotos de evidência e de correção e os lançamentos ligados ao item.

![Painel do item: a foto do pedido e a da correção](conserva-demanda-item.jpg)

[[Iniciar]] põe o item em atendimento, e o botão **…** do painel cancela o item, com o motivo, reabre, edita ou exclui. Para atender pelo web:

1. Clique em [[Atender…]], no painel, ou em [[Atender]], na linha do item.
2. Em **Fotos da correção**, clique em [[Escolher fotos]]. As fotos em JPEG ou PNG viram JPEG com o lado maior até 1.920 px.
3. Confira **Atendido em**.
4. Em **Lançamento que atendeu**, escolha o lançamento de produção que fez o serviço, entre os dos últimos 30 dias no mesmo local que ainda não atendem outra demanda.
5. Escreva a **Observação** e clique em [[Atender com N fotos]]. Sem foto, o botão é [[Atender sem foto]], e o item conta como atendido sem foto.

![Atender um item: a foto da correção, a hora e o lançamento](conserva-demanda-atender.jpg)

O lançamento ligado passa a mostrar a demanda em **Lançamentos** e em **Produção**. A foto da correção entra em **Fotos e mapa** como as demais fotos da obra; a foto de evidência não, e também não conta no total de fotos da obra.

### A resposta ao cliente

- [[Copiar resposta]], no painel do item, copia o texto para colar na mensagem ao cliente: o tipo, o número e o item, onde, o que foi feito e quando foi atendido.
- [[Exportar resposta]] gera a planilha no layout do cliente, das **Demandas marcadas**, dos **Itens pendentes da lista** ou de **Toda a lista**. O ícone de planilha na linha exporta só aquela demanda.

A planilha de resposta tem uma aba por grupo, uma linha por item, a foto de evidência e a da correção nas células e, no fim, as colunas **SITUAÇÃO** e **ATENDIDO EM**.

### Alerta de prazo

A página **Alertas** do Acompanhamento ganha o alerta **Prazo de demanda**, um por item pendente: atenção quando o item vence em menos de 6 horas, crítico quando venceu. Ele some sozinho quando o item é atendido ou cancelado.

## Programação semanal

A **programação semanal** diz o que cada frente de serviço vai fazer na semana: o executor, a rodovia, o trecho de km, os lados e os dias. É o cronograma que vai ao centro de operação do cliente, para ele avisar a sinalização. Ela é indicativa: uma demanda urgente pode mudar a semana. A página fica em **Acompanhamento › Conserva › Programação**.

![Programação da semana por frente, com o executado de cada trecho](conserva-programacao.jpg)

- **Semana:** a semana começa na segunda-feira, e a obra tem uma programação por semana. As setas e a data trocam a semana. De quinta a domingo a página abre na próxima semana; de segunda a quarta, na atual.
- **Situação:** **Rascunho** enquanto a semana é montada, e **Enviada**, com a data do envio.
- **Indicadores:** os trechos programados, o executado pela extensão, os trechos com execução, os lançamentos que caíram nos itens e os itens ligados a demandas.
- **Grade:** por frente, cada item com o **Executor**, a **Rodovia**, o **Km** na ordem do trabalho, os **Lados**, os **Dias** (com o selo **Hoje**), a **Área**, a **Interdição**, a **Observação**, a **Demanda** e a barra da **Execução**.

### Montar a semana

O botão [[Montar a semana]] oferece três caminhos, que aparecem também na semana ainda vazia:

- **Sugerir a partir de onde cada um parou:** para cada executor que lançou na frente nos últimos 60 dias, o sistema mostra onde ele parou em cada local e lado, o sentido em que vinha, a produção média por dia nas duas semanas anteriores e a proposta: do ponto onde parou, no mesmo sentido, a média vezes os dias de trabalho da semana no calendário da obra, sem passar do fim do local. Marque as propostas e clique em [[Programar N sugestões]].
- **Copiar a semana anterior:** traz os itens da semana anterior. Na semana que já tem itens, eles são substituídos, depois de confirmar. Itens de frente, equipamento ou equipe inativos ficam de fora.
- **Programar as demandas pendentes:** lista os itens de demanda abertos ou em atendimento com prazo até o domingo da semana, os vencidos também, que ainda não estão na programação. Escolha a frente de cada um e clique em [[Programar N demandas]]. O item entra com o local, o km e o lado da demanda.

![Sugestão a partir de onde cada um parou](conserva-programacao-sugerir.jpg)

O sentido sai dos dias anteriores em que o executor trabalhou perto; sem eles, da posição do celular no último lançamento; sem ela, vale o km crescente. A frente medida por ponto, contagem ou dimensões, como os remendos, não tem trecho contínuo a seguir: ela aparece sem proposta, e os locais são programados à mão. A sugestão não grava nada até você programar.

Para incluir um item à mão, clique em [[Novo item]] e informe:

- **Frente de serviço** e **Executor**: o equipamento, na frente que lança por equipamento, a equipe, na que lança por equipe, ou **A frente toda**;
- **Demanda que o item atende**, se houver: escolher a demanda preenche o local, o km e o lado;
- **Local**, **Km inicial** e **Km final** na ordem do trabalho (do km 393,6 ao 385 é o sentido decrescente; sem o final, um ponto) e os **Lados**;
- **Dias**: nenhum marcado vale a semana toda;
- **Área**, como o centro de operação classifica o serviço, **Interdição** e **Observação**.

Clique em [[Acrescentar o item]]. O lápis da linha edita o item, e o botão **…** muda a ordem ou o exclui.

### Enviar e exportar

[[Exportar planilha]] gera a planilha da semana no formato do centro de operação: o título com a semana e uma seção por frente, com o executor, a **RODOVIA**, o **KM INICIAL** e o **KM FINAL** na ordem do trabalho, o **SENTIDO** com os nomes dos lados, a **ÁREA**, a **INTERDIÇÃO** e as **OBS.** (a observação, a demanda ligada e os dias, quando não é a semana toda).

Depois de mandar a planilha ao cliente pelo canal de sempre, clique em [[Marcar como enviada]]. O sistema não manda nada ao cliente: ele só trava a semana e grava quem marcou e quando. A semana enviada não muda nem é excluída; para corrigir, clique em [[Reabrir]], altere e marque como enviada de novo.

### Programado × executado

O executado de cada item vem dos lançamentos de produção da semana, de segunda a domingo: da mesma frente, do mesmo executor quando o item tem um, no mesmo local, no lado do item (o lançamento sem lado vale para todos) e dentro do trecho programado.

- Nas frentes medidas pela extensão, como a roçada e a limpeza de drenagem, o programado é a extensão vezes o número de lados, e o executado é o trecho lançado em cada lado, recortado ao do item. O mesmo trecho lançado duas vezes conta uma.
- Nas frentes por contagem, dimensões ou ponto, e no item que é um ponto, o executado é o número de lançamentos no trecho.

A aba **Programado × executado** abre na semana passada, a última que terminou. Ela mostra, por frente, cada item com os dias, o programado, o executado, o percentual e os lançamentos que caíram nele, e também os **Lançamentos fora da programação**.

![Programado × executado da semana passada](conserva-programado-executado.jpg)

O apontador vê a semana atual e a próxima no aplicativo de campo e lança direto no trecho programado. O cliente da obra não vê a programação.

## Diário de obra

O **diário de obra** é o relatório de cada dia da obra: o clima, o expediente, o efetivo, os equipamentos, as atividades, as demandas atendidas, as ocorrências e as fotos. Ele é montado a partir dos lançamentos, aprovado e impresso em PDF. A página fica em **Acompanhamento › Conserva › Diário**.

![Diário de obra: o mês e o diário aprovado de um dia](conserva-diario.jpg)

### O mês

À esquerda, o mês em **Calendário** ou **Lista**, com as setas para trocar o mês. Os indicadores contam os diários **Aprovados**, **Em rascunho**, os dias **Pendentes** e os **Dias com lançamento**. Cada dia mostra a situação pela cor (aprovado, rascunho ou pendente: com lançamento e sem diário aprovado), o número de lançamentos e o sinal de chuva. Clique no dia para abrir o diário dele.

### Montar o dia

No dia sem diário, clique em [[Montar a partir dos lançamentos]] ou em [[Começar em branco]]. A montagem propõe:

- as **atividades** agrupadas por frente, serviço, local e lado, com a quantidade na unidade de cada serviço (unidades diferentes nunca se somam) e os trechos de km juntados, como "190,4 a 191,2; 195 a 196";
- o **clima** de manhã e de tarde, pela chuva marcada nos lançamentos;
- os **equipamentos** e as equipes com lançamento no dia;
- as **demandas atendidas** no dia;
- as **fotos** do dia, todas já no diário (até 300), com a legenda sugerida: as tiradas no dia, as ligadas a um lançamento do dia e as de correção dos itens atendidos no dia;
- o **efetivo** e o **expediente** do último diário; sem ele, as equipes do dia, com o número de pessoas a informar, e o horário do calendário da obra.

### Editar e salvar

O diário tem as seções:

- **Clima e expediente:** o tempo de **Manhã**, **Tarde** e **Noite** (bom, nublado, chuva ou impraticável), a **Chuva (mm)** do pluviômetro e o início e o fim do expediente;
- **Efetivo:** cada função com o número de pessoas, e o total;
- **Equipamentos:** a descrição, o apelido, a quantidade e as horas;
- **Atividades:** frente, serviço, local, lado, km, quantidade, unidade, executor e observação;
- **Demandas atendidas no dia**, que vêm do atendimento das demandas;
- **Ocorrências** e **Comentários**, em texto livre;
- **Fotos**.

Clique em [[Salvar]] para gravar o rascunho. A equipe interna da obra monta o diário; salvar, aprovar e reabrir é de quem planeja a obra. Os demais usuários da obra leem.

### Fotos e legendas

Em **Fotos**, as fotos **No diário** aparecem na ordem do relatório, com a legenda editável e os botões para subir, descer e tirar: a montagem já traz todas as do dia, então tire as que não devem ir. Abaixo ficam as outras fotos do dia (as que chegaram depois da montagem e as que saíram do diário), para incluir com a legenda sugerida. Qualquer foto amplia com um clique. A foto de evidência que veio do cliente nunca entra no diário.

![Fotos do diário, na ordem do relatório e com a legenda](conserva-diario-fotos.jpg)

### Aprovar e reabrir

[[Aprovar]] trava o conteúdo e as fotos do diário e grava quem aprovou e quando, junto com o retrato do dia: a obra, os contratos das frentes do dia e as demandas atendidas. O PDF do diário aprovado sai desse retrato e não muda depois. O diário aprovado ganha o número dele no mês (**RDO nº**, de relatório diário de obra) e não pode ser excluído.

Para corrigir, clique em [[Reabrir]]: o diário volta a rascunho até a próxima aprovação.

A página **Alertas** do Acompanhamento ganha o alerta **Diário de obra pendente**, um por dia dos últimos 7 dias com lançamento e sem diário aprovado. O de ontem é informativo; os mais antigos pedem atenção. Ele some quando o diário do dia é aprovado.

### O PDF do dia e do período

- [[Prévia do PDF]], no rascunho, e [[Baixar PDF]], no aprovado, geram o diário do dia em A4: o cabeçalho com a empresa, a obra, os contratos, a data e o número do diário, o clima e a chuva, o expediente, o efetivo, os equipamentos, as atividades, as demandas atendidas, as ocorrências, os comentários, as fotos em duas colunas com a legenda e os campos de assinatura.
- [[PDF do período]] junta os diários aprovados entre duas datas, um por página, com o sumário na primeira.

### O que o cliente vê

O cliente da obra abre **Conserva › Diário** e vê só os diários aprovados, com o botão para baixar o PDF do dia e do período. Os rascunhos não aparecem para ele.

### Sistema externo de diário de obra

A empresa que também registra o diário num sistema externo de diário de obra pode ter a conexão com ele habilitada pelo suporte do InfraWork. Nesse caso:

1. O administrador conecta a empresa em **Gerencial › Integrações**, com o token gerado no sistema externo (seção 6.6).
2. Na página do diário, quem planeja a obra usa o botão **Sistema de diário** para ligar a obra do InfraWork à obra correspondente de lá e conferir os relatórios de lá.
3. No diário aprovado, o botão [[Enviar ao sistema de diário]] manda o diário para lá. O envio só fica disponível quando o sistema externo aceita a gravação para a conexão da empresa, e cada tentativa fica registrada no diário.

Os diários continuam no InfraWork com ou sem a conexão.

## Mapa da rodovia

O **mapa da rodovia** mostra onde o serviço passou ao longo de cada rodovia, em faixas de km e por lado: há quantos dias, quanto da área foi coberto e onde ele se repete. A página fica em **Acompanhamento › Conserva › Mapa da rodovia**.

![Mapa da rodovia: o % coberto por faixa de 1 km e por lado](conserva-mapa.jpg)

### O filtro

- **Local:** a rodovia.
- **Frentes** e **Serviços:** com mais de uma frente marcada, como a roçada mecanizada e a manual, a cobertura é a união das duas: é o **serviço acabado** na faixa.
- **Período** e **Ciclo (dias):** o ciclo considera só a última passada, os lançamentos dos últimos N dias até o fim do período.
- **1 km**, **500 m** ou **200 m:** o tamanho da faixa. As faixas seguem a numeração da rodovia (km 164 a 165); a rodovia que começa no km 189,5 tem a primeira faixa até o km 190.
- **Do km** e **ao:** o recorte do trecho mostrado.

### Ver por

- **Dias desde a última:** há quantos dias o serviço passou na faixa, em cores de até 20 dias a mais de 90 dias. A última execução olha o período todo, mesmo com o ciclo.
- **% coberto:** quanto da área da memória de quantidades da faixa foi coberta. Sem memória na faixa, o percentual é pela extensão. A largura lançada não entra na cobertura.
- **Lançamentos:** quantos lançamentos tocaram a faixa.
- **Quantidade:** a quantidade lançada, repartida pela extensão de cada lançamento, uma unidade por vez. O lançamento num ponto vai inteiro para a faixa onde cai.

Acima do diagrama ficam os totais do trecho: o % coberto, o executado, os lançamentos e a última execução. O mesmo trecho lançado duas vezes conta uma vez no executado.

Clique numa faixa para ver o detalhe de cada lado: o executado, o % coberto, a memória, a última execução, os serviços e os lançamentos que tocam a faixa, com o atalho para os **Lançamentos** da conserva já filtrados. No teclado, as setas andam entre as faixas e os lados, e Enter abre.

![Detalhe de uma faixa do mapa](conserva-mapa-faixa.jpg)

### Por lado, repetição e demandas

- **Por lado:** o executado, o % coberto, a memória e a área coberta de cada lado, a meta por dia das frentes do filtro e os **dias para completar**: o que falta da memória na última passada, dividido pela soma das metas por dia.
- **Pontos com mais repetição:** os km com mais lançamentos ou mais quantidade. Com o filtro na frente dos remendos, mostra onde os buracos voltam.
- **Pontos de demanda agrupados:** os itens de demanda pendentes da rodovia, juntos pela distância (1, 2 ou 5 km), para programar o atendimento de uma vez.

### Memória de quantidades e meta por dia

A **memória de quantidades** é a área de cada faixa de km em cada lado da rodovia, como a área roçável entre a pista e a cerca. Ela é a base do % coberto e dos dias para completar. Fica em **Conserva › Cadastro › Memória de quantidades**, por local e lado, com a área, o número de faixas e o trecho de km.

![Memória de quantidades e meta por dia das frentes](conserva-memoria.jpg)

Para carregar a memória, clique em [[Importar memória]] e em [[Escolher planilha]]. A planilha tem uma aba por rodovia, uma linha por km e uma coluna de área por lado (canteiro, um lado, o outro). Acima dos dados ficam as linhas **Unidade**, **Quantidade** (o total da coluna) e **Meta/Dia** (a produção esperada por dia de trabalho em cada coluna). Na prévia, confira:

- o local de cada aba, sugerido pelo número da rodovia no nome da aba;
- o lado de cada coluna, pelo nome do lado no local ou por "canteiro", "esquerda" e "direita";
- o serviço, opcional: sem ele, é a memória geral do local, a que o mapa usa;
- a frente que recebe a **Meta/Dia** da aba.

Cada linha vira a faixa do km dela até o km da linha seguinte. O que fica fora do local não entra, e a faixa que passa do fim do local é cortada, com a área reduzida na mesma proporção. Importar de novo troca a memória do local. Clique em [[Gravar memória]].

A **meta por dia** de cada frente, por lado, também pode ser editada no lápis de **Meta por dia das frentes**, na unidade da forma de medir: m² nos serviços por área, metros nos por extensão.

## Preços e medição do contrato

A **medição** apura o valor executado de um contrato num período: a quantidade de cada serviço, vezes o preço vigente na data de cada lançamento. O resultado é o **boletim de medição**.

### Preços do contrato

Os preços ficam em **Conserva › Cadastro › Preços do contrato**, por contrato:

1. Escolha o contrato e clique em [[Novo preço]].
2. Escolha o **Serviço** e informe o **Preço unitário (R$)**.
3. Em **Vigência a partir de**, informe a data em que o preço passa a valer. Vazio, o preço vale desde sempre.
4. Clique em [[Salvar]].

![Preços do contrato, com a vigência](conserva-precos.jpg)

Para um reajuste, inclua o preço novo com a vigência nova: o anterior continua valendo até a véspera. Cada serviço tem um preço por vigência, maior que zero. A seção avisa os serviços que estão **sem preço ativo** no contrato.

### O boletim

A página **Acompanhamento › Conserva › Medição** mostra, por contrato, a lista das medições (número, período, situação, total, quem fechou e quando) e o boletim da medição escolhida.

![Boletim da medição: período, anterior e acumulado por serviço](conserva-medicao.jpg)

- Os lançamentos do contrato são os das frentes dele, dentro da vigência do contrato. O lançamento sem frente entra quando todas as frentes do serviço são do contrato.
- Cada lançamento usa o preço vigente na data dele. Quando o preço muda no período, o boletim mostra cada faixa de preço usada.
- Por serviço: a unidade, o preço, a quantidade e o valor do **período**, o **anterior** (tudo antes do período) e o **acumulado**.
- A quantidade fica na unidade de cada serviço; só os valores em reais somam entre serviços.
- **Serviços sem preço:** o serviço sem preço, ou com lançamento antes da primeira vigência, aparece com a quantidade e sem o valor.

### Nova medição

1. Clique em [[Nova medição]].
2. Informe o período em **De** e **Até**. O número é o seguinte do contrato, e o período não pode cruzar o de outra medição do mesmo contrato. A prévia mostra o valor e o número de lançamentos.
3. Se quiser, escreva a **Observação** e clique em [[Criar medição]].

A medição aberta é recalculada cada vez que é aberta. [[Período]] muda as datas, e [[Excluir]] apaga a medição aberta.

### Fechar e reabrir

[[Fechar]] grava o retrato da medição: os itens, os totais e o contrato. Só fecha a medição com o período já terminado e sem outra medição aberta antes dela no mesmo contrato. Depois de fechada:

- os lançamentos do contrato com data no período não podem ser incluídos, alterados (nem a observação) ou excluídos;
- os preços que a medição usou não mudam;
- a frente com lançamento no período não troca de contrato nem é excluída, a vigência do contrato não muda de modo a alterar o que entrou, e o contrato não é excluído.

Para corrigir, clique em [[Reabrir]], que destrava a última medição fechada do contrato. Fechar de novo refaz o retrato.

:::nota
Na obra que recebe lançamentos de um sistema externo, a leitura automática não é bloqueada pela medição fechada. Se ela mudar um lançamento do período, a medição aparece como **Alterada depois do fechamento**, e [[Ver as alterações]] lista o que mudou. O boletim continua sendo o do fechamento.
:::

### Exportar o boletim

[[Boletim]] gera:

- **Planilha (.xlsx):** a aba **Boletim** e uma aba de memória por serviço, com os lançamentos do período, o preço da data e o valor. A medição fechada sai do retrato do fechamento.
- **PDF (imprimir):** o boletim em A4 paisagem, com o cabeçalho da obra e do contrato, a tabela por serviço, o total em reais, os avisos e os campos de assinatura.

### O que o cliente vê

O cliente da obra abre **Conserva › Medição** e vê só as medições fechadas, com o boletim em planilha e em PDF. A planilha dele sai sem as abas de memória.
