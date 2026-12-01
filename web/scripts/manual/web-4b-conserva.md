# Obra de conserva

A **obra de conserva** é um contrato recorrente de manutenção de rodovias: roçada, limpeza de drenagem, remendos, poda e serviços parecidos, feitos todo dia ao longo de uma ou mais rodovias. Ela não tem cronograma nem linha de base: o que importa é o que foi feito em cada trecho, em cada lado da pista, dia a dia.

Por isso a obra de conserva trabalha de um jeito próprio:

- a produção é organizada por **frente de serviço** (roçada mecanizada, roçada manual, remendos…), e cada frente pertence a um **contrato**;
- cada lançamento diz a rodovia, o km e o **lado** da pista, com os nomes que a rodovia usa (Sul e Norte, Leste e Oeste);
- a quantidade sai das medidas informadas no campo (extensão, largura, comprimento × largura × espessura) e é sempre **calculada pelo sistema**;
- no aplicativo de campo, o km vem da posição do celular, calculado pelos **marcos de km** da rodovia, inclusive sem internet;
- a produção de cada contrato sai numa planilha com uma aba por frente, e a mesma planilha pode ser importada.

:::nota
A conserva é habilitada por empresa, pelo suporte do InfraWork. Sem ela, a opção de modalidade não aparece na obra e as telas deste capítulo mostram **Conserva não habilitada**.
:::

## Roteiro da obra de conserva

1. **Modalidade.** Marque a obra como conserva (seção 10.2).
2. **Rodovias.** Cadastre os eixos das rodovias em Planejamento › Locais, com o traçado, e dê a cada um os lados e os marcos de km (seção 10.3).
3. **Cadastro.** Em Acompanhamento › Conserva › Cadastro, cadastre os contratos, os serviços com a forma de medir, as frentes de serviço e os equipamentos com o apelido usado no campo (seção 10.4).
4. **Equipes e apontadores.** Cadastre as equipes da obra (seção 8.5) e libere a obra aos apontadores (seção 6.3).
5. **Dia a dia.** A produção chega do aplicativo de campo ou é lançada no web; o escritório confere em **Lançamentos** (seção 10.5) e tira a planilha do contrato (seção 10.6).

A página **Cadastro** tem ao lado o quadro **O que falta para lançar**, com as etapas da obra de conserva: contratos e frentes de serviço, serviços e forma de medir, equipes, locais com eixo e lados, equipamentos, apontadores e produção lançada. Cada etapa diz o que falta e leva à tela onde se resolve, pelo botão [[Resolver]].

## Marcar a obra como conserva

A modalidade é definida pelo administrador, nos dados da obra:

1. Em **Gerencial › Obras**, abra a obra e clique em [[Editar dados]].
2. Em **Modalidade**, escolha **Conserva**. A outra opção, **Obra**, é a obra com orçamento, plano e linha de base.
3. Clique em [[Salvar]].

![Modalidade da obra nos dados da obra](conserva-modalidade.jpg)

Com a obra em conserva, o menu do Acompanhamento ganha o grupo **Conserva**, com as páginas **Lançamentos** e **Cadastro**. As demais páginas do sistema continuam disponíveis, como Produção, Fotos e mapa e Equipes e encarregados.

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

Em **Acompanhamento › Conserva › Cadastro** ficam os contratos, as frentes de serviço, os serviços e os equipamentos da obra. O administrador e o engenheiro alteram o cadastro; o apoio só consulta. O botão [[Locais (rodovias, lados e marcos)]] leva à página de locais.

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
