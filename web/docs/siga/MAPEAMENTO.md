# SIGA: mapeamento das tabelas e regras do conector

Fonte: a leitura da estrutura feita pela conexão da empresa em 27/11/2026 (guardada em
`integracao_execucao.resumo`) e o código do Monito Mobile, que é quem grava nessas tabelas hoje. O SIGA é um
MySQL 5.7 (`sigaobras_producao`); não alteramos tabela nem cadastro dele. Não há gatilhos nas tabelas abaixo.

## Produção: `pnj_controle_producao`

Todas as colunas têm o prefixo `controle_producao_`. A linha guarda o código **e o nome** de cada cadastro.

| Coluna do SIGA | No InfraWork | Regra |
|---|---|---|
| `_id` | `acompanhamento_producao.externo_id` | chave do espelho, única por obra |
| `_app_uuid` (único) | o `id` do nosso lançamento, quando ele nasceu aqui | impede duplicar na gravação e reconhece a linha na volta |
| `_projeto_id` | `integracao_obra.externo_projeto_id` | o vínculo da obra |
| `_dt` | `data` | lida como texto, para o fuso não mudar o dia |
| `_servico_executado_id` | de-para `servico` → agrupador do orçamento | o nome vem de `cdt_servico_executado` |
| `_servico_executado_qtd` | `quantidade` | na unidade do SIGA; `fator_conversao` do de-para leva à unidade do plano |
| `_servico_executado_unidade_nome` | `unidade` | |
| `_equipe_id`, `_equipe_nome` | de-para `equipe` → `equipe_id` | sem vínculo, o nome fica em `externo.equipe` |
| `_encarregado_id`, `_encarregado_nome` | de-para `encarregado` → `encarregado_id` | idem. Na gravação vai o encarregado da equipe no projeto (`cdt_projeto_tem_equipe`), como no SIGA web |
| `_trecho_id`, `_trecho_nome` | de-para `local` → `trecho_id` | idem |
| `_estaca`, `_estaca_inicial`, `_estaca_final` | `estaca_inicial`, `estaca_final`, `posicao_inicio_m`, `posicao_fim_m` | texto livre; ver "Estaca" |
| `_material_id`, `_material_nome`, `_material_qtd`, `_material_unidade_*` | `acompanhamento_producao_material` | na leitura, só quando há nome e quantidade maior que zero. Na gravação vai o material do serviço (`cdt_servico_executado`), com a quantidade lançada ou 0,00 |
| `_obs` | `obs` | no lançamento feito aqui, sem o resumo `[…]` que a gravação põe no começo (ver "Gravação") |
| `_chuva` (`'S'`/`'N'`) | `externo.chuva`; no lançamento feito aqui, também `chuva` | a gravação leva a `chuva` do lançamento daqui |
| `_cadastrador_nome` | `externo.cadastrador` | é o **nome** do usuário do SIGA; não há id |
| `_deletado`, `_inativo` (`'S'`/`'N'`) | a linha sai do espelho | |
| `_servico_executado_prioridade` | não usado na leitura | na gravação, a do serviço no projeto (`cdt_projeto_tem_servico_executado`); `'N'` se o serviço não está ligado ao projeto |
| `_altura_media`, `_material_rede_*`, `_diametro_*`, `_tp_rede_*` | não usados | obras de rede |

O que ainda não tem vínculo não se perde: o lançamento entra com o nome que veio do SIGA (em `externo`) e
aparece em `vw_siga_pendencias`. Um serviço pode ser marcado como fora do orçamento (`ignorado`).

## Cadastros

| Tabela | Uso |
|---|---|
| `cdt_projeto` (`projeto_id`, `projeto_codigo`) | lista para vincular a obra; o nome das obras vem de `cdt_obra.obra_projeto_id` |
| `cdt_projeto_tem_servico_executado` | serviços do projeto |
| `cdt_servico_executado` | nome, unidade (`_unidade_id` → `cdt_unidade`) e material (`_material_id` → `cdt_material`) |
| `cdt_projeto_tem_equipe` (`_equipe_id`, `_encarregado_id`, `_producao`) | equipes do projeto e o encarregado de cada uma |
| `cdt_equipe`, `cdt_encarregado` | nomes |
| `cdt_projeto_tem_trecho` (`projeto_tem_trecho_id`, `projeto_tem_techo_trecho`) | trechos do projeto; "techo" é o nome real da coluna |

A tela de vínculo junta o cadastro do projeto com o que já apareceu em algum lançamento dele, porque o histórico
tem equipe e trecho que saíram do cadastro.

## Estaca

O texto é digitado à mão: `KM INICIAL 45+390 > KM FINAL 46+429`, `ESTACA INICIAL 38+800 > ESTACA FINAL 41+226`,
`INÍCIO > 68+798 | FINAL > 66+820`, ou só `178+220`. O conector (`_shared/siga-estaca.ts`) procura as posições
`N+M` e, com o local vinculado a um eixo, converte em metros internos pelo marcador inicial e pelo sentido do
eixo. Precisa de duas posições; com mais de duas (dois sentidos no mesmo texto), vale da menor à maior. O que
não dá para ler, ou cai fora do eixo, fica sem posição e com o texto original em `estaca_inicial`.

Na 6.508, 286 dos 1.080 lançamentos ganharam posição: boa parte dos textos traz km que não está no eixo
cadastrado do local.

## Usuários (para a gravação)

- `sys_usuario` (`usuario_id`, `usuario_login`, `usuario_nome`, `usuario_senha`, `usuario_inativo`,
  `usuario_deletado`). A senha tem formato próprio do SIGA: quem confere é a tela de login dele
  (`POST https://sigaobras.com.br/action/action.php`, `pacote=sys`, `modulo=login`,
  `metodo=AutenticarAcesso`, `login_login`, `login_senha`; `code === 1030` é sucesso).
- Perfil do usuário: `sys_empresa_tem_usuario.empresa_tem_usuario_tp_acesso`, lido por `_shared/siga-perfil.ts`
  (a única leitura de perfil do conector):

  | Perfil | O que é | Chefe que vale | Projetos |
  |---|---|---|---|
  | `AS`, `AC` | administrador do sistema e do contratante | nenhum | todos |
  | `CE` | chefe de equipe | ele mesmo | os dele em `sys_usuario_tem_projeto` |
  | `SU` | apoio de um chefe | o primeiro chefe ligado em `sys_usuario_tem_usuario` (o SIGA fixa esse ao entrar; a tela de lá só deixa ligar um) | os do chefe; sem chefe, nenhum |
  | `AD`, `UC`, sem vínculo | não usados pelo SIGA | — | nenhum |

  O SIGA só define o perfil de quem está em exatamente uma empresa: com dois vínculos o usuário fica sem perfil, e
  aqui sem projeto. O nome gravado em `*_cadastrador_nome` é o `usuario_nome` sem os espaços das pontas e sem
  espaço repetido, como o SIGA o guarda na sessão.
- Permissão por método: `sys_usuario_tem_permissao` → `sys_permissao_tem_metodo` → `sys_metodo`, na empresa do
  vínculo, com a permissão em algum plano ativo (`temMetodo`, a mesma consulta com que o SIGA monta as permissões
  do usuário). O SIGA web não confere os métodos que gravam a parte diária, a ficha e as viagens do carreteiro: a
  barreira é o método do formulário de cada tela.

  | Módulo | Método exigido | Permissões do SIGA que o trazem |
  |---|---|---|
  | Carreteiro de terceiros | `mvtCarreteiroActionIncluirFormulario` | Inserir, Editar, Clonar e as de administrador da tela Carreteiros |
  | Carreteiro de caminhão próprio | `mvtMveActionIncluirFormulario` (as viagens saem da linha do dia, na tela MVE) | Inserir, Editar, Clonar e as de administrador da tela MVE |
  | Parte Diária de máquina e veículo | `mvtMveActionIncluirFormulario` | as mesmas |
  | Parte Diária de pequeno porte | `mvtEquipamentoPequenoActionInserir` (este o SIGA confere) | Inserir, Clonar e as de administrador da tela Equipamento pequeno porte |
  | Produção | nenhum | — |

  A produção não pede permissão de método: o app de campo é o canal de lançamento de produção combinado com a
  empresa, e quase nenhum chefe de equipe tem a permissão da tela de produção do SIGA web.
- Administrador temporário: quem tem `mvtCarreteiroActionAdministradorTemporario`,
  `mvtMveActionAdministradorTemporario` ou `mvtEquipamentoPequenoActionAdministradorTemporario` age como `AS`
  naquele módulo (e só nele): transferência 2, sem prazo retroativo, sem bloqueio de chefe. A permissão do
  formulário continua exigida dele, como no SIGA, que a confere antes de trocar o perfil.

## Gravação

Como o conector faz (`_shared/siga-saida.ts`; o que sai do cadastro, em `_shared/siga-producao-regras.ts`):

- `INSERT ... ON DUPLICATE KEY UPDATE` pela chave `controle_producao_app_uuid`;
- nomes e códigos juntos, copiados do cadastro; `_cadastrador_nome` com o nome do usuário do SIGA;
- `_estaca` como `"inicial - final"` e os dois campos separados; `_chuva` `'S'`/`'N'`;
- serviço com forma de medir (conserva): `_servico_executado_qtd` pela medida do de-para (quantidade ÷ fator, ou o
  comprimento, a área ou o volume do lançamento); posição única (contagem) só em `_estaca` e `_estaca_inicial`;
  `_obs` começando pelo resumo `[lado · faixa · largura ou C × L × E · equipamento · ctr N]` no lançamento feito
  aqui, com o texto do usuário cortado para caber em 65.535 bytes;
- três campos saem do cadastro do SIGA, como o SIGA web os grava, na inclusão e na alteração:
  - **encarregado**: o da equipe naquele projeto (`cdt_projeto_tem_equipe` → `cdt_encarregado`, a primeira linha).
    O encarregado escolhido no lançamento só vai quando o SIGA não tem esse vínculo (equipe fora do projeto, ou
    lançamento sem equipe), pelo de-para;
  - **prioridade**: a do serviço no projeto (`cdt_projeto_tem_servico_executado`); `'N'` sem o vínculo;
  - **material**: o do serviço (código, nome e unidade), sempre que o serviço tem material, com a quantidade
    lançada ou 0,00. Serviço sem material no SIGA vai sem material e com 0,00: o nome do material do InfraWork
    não é gravado sem o código de lá;
- exclusão é `_deletado = 'S'` com `_excluidor_nome` e `_excluidor_dh`; nada é apagado;
- lançamento que nasceu no SIGA é alterado pelo `_id`, só nas colunas que mudaram aqui: data, quantidade,
  observação, serviço (com a unidade e a prioridade, que acompanham o código), equipe (com o encarregado dela no
  projeto), trecho (cada um com o nome), estaca (quando a posição foi mudada aqui) e quantidade de material
  (quando o lançamento tem material). Com a equipe igual, o encarregado que está na linha não é reescrito.
  `_cadastrador_nome`, a prioridade e o material de quem não trocou de serviço e o texto da estaca que não mudou
  ficam como estão;
- diferente do Monito, a alteração também leva a data e o serviço, porque aqui eles podem ser editados;
- tamanhos respeitados: `_equipe_nome` 30, `_encarregado_nome` 50, `_unidade_nome` 60, `_cadastrador_nome` 100,
  quantidades com duas casas.

## Fotos: `pnj_foto`

`foto_app_uuid` (único), projeto, serviço, encarregado e equipe (código e nome), `foto_lat`, `foto_lng`,
`foto_accuracy`, `foto_captured_at`, `foto_mime`, `foto_size_bytes`, `foto_storage_bucket` (`monito-fotos`) e
`foto_storage_key` (`fotos/AAAA/MM/DD/<uuid>.jpg`). O arquivo fica no Storage do projeto Supabase do desktop,
não no do web. `foto_controle_producao_id` é sempre nulo: a foto não é ligada ao lançamento.

## Carreteiro: `mvt_carreteiro`, `mvt_carreteiro_rodoviario`, `mvt_carreteiro_urbana`

Estrutura pelos documentos e pelo código do Monito (que grava nessas tabelas em produção), conferida com a leitura
da estrutura real de 29/11/2026 (ver "Conferência com a estrutura real", no fim).

| Tabela | O que é | Quem preenche |
|---|---|---|
| `mvt_carreteiro` | a ficha: caminhão de terceiro (`cdt_mve.mve_tp = 'C'`), obra, data | `siga-campo` (`insertCarreteiro`) |
| `mvt_carreteiro_rodoviario` | cada viagem de obra rodoviária | `insertViagensRodoviario` |
| `mvt_carreteiro_urbana` | cada viagem de obra urbana (bairro e rua no lugar das estacas) | `insertViagensUrbana` |

No cabeçalho: `_chefe_equipe_id` e `_nome` são o chefe do projeto da obra na data
(`vw_sys_usuario_tem_projeto_historico`); `_transferencia_id` é a última transferência do caminhão (2 para
administrador, pelo cadastro ou pela permissão de administrador temporário do módulo); `_ficha` é o maior
`carreteiro_ficha` numérico das fichas de terceiro da obra no ano, mais um, com cinco dígitos (a frota própria tem
a série dela, em `mvt_mve.mve_ficha`, e uma não olha a outra; no SIGA web o número é digitado, aqui é o sistema que
numera); `_valor_ficha` é a soma do valor das viagens; `_cadastrador_nome` é o nome do usuário do SIGA de quem
lançou; `_medicao_gerada` nasce `'N'`.

Na viagem: `_contrato_item_id` é o item de contrato de carreteiro vigente do caminhão para o serviço (o de maior
número); `_dtcalc` é a distância pelas estacas (diferença × 20 m) mais o DT fixo; `_dtpg` é o maior entre o DT
calculado e a garantia do contrato; `_producao` é volume × DT pago; `_vpgcar` é volume × DT pago × preço; `_qde_vg`
é sempre 1. A hora de cadastro é o `NOW()` do servidor do SIGA, no cabeçalho e nas viagens.

| Coluna da viagem | O que vai |
|---|---|
| `_volume` | o volume informado. Em serviço com `cdt_servico_executado.servico_executado_bloqueio_cubagem = 'S'`, a capacidade de carga do caminhão da ficha (`cdt_mve.mve_capacidade_carga`), seja o que for que o app mandou; caminhão sem capacidade (vazia ou zero) tem a viagem recusada, como no SIGA web |
| `_carga_dt_fixo` | o DT fixo; `NULL` quando não foi informado (não 0,00). Na urbana é obrigatório |
| `_descarga_largura`, `_descarga_comprimento` | só na ficha com NF. No rodoviário, `NULL` quando vazios e 0,00 (o padrão da coluna) na ficha sem NF; na urbana, sempre 0,00 quando vazios (as colunas não aceitam nulo) |
| `_mve_id` | o **equipamento de carga** (a máquina que carregou o caminhão; "PF Equip Carga" na tela do SIGA web), não o caminhão: o caminhão está no cabeçalho (`carreteiro_mve_id`) ou na linha do dia (`mvt_mve.mve_mve_id`). O app não pergunta e a coluna vai nula |

Leitura para a produção por viagens: as viagens não excluídas do projeto, do terceiro (pela ficha) e da frota
própria (pela linha do dia em `mvt_mve`), somadas por dia e por serviço.

### Frota própria: viagens com o pai `mvt_mve`

O caminhão próprio (`cdt_mve.mve_tp` diferente de `'C'`, com contrato de locação e de produção no mês: o `M+C`) não
tem ficha em `mvt_carreteiro`. As viagens dele vão para as mesmas `mvt_carreteiro_rodoviario` e
`mvt_carreteiro_urbana`, penduradas na **linha do dia da Parte Diária**. Quem decide o caminho é o cadastro do
caminhão no SIGA, nunca uma marca vinda do app. O conector só insere as viagens e marca a linha
(`siga-campo`, ação `carreteiro_enviar`; regras em `_shared/monito/carreteiro-proprio.ts`).

| Coluna | O que vai | Quem preenche |
|---|---|---|
| `carreteiro_rodoviario_mvt_mve_id`, `carreteiro_urbana_mvt_mve_id` | o número da linha do dia (`mvt_mve.mve_id`) que recebe a ficha | conector |
| `carreteiro_*_carreteiro_id` | nulo (a coluna não entra no `INSERT`): nenhuma viagem tem os dois pais | conector |
| `carreteiro_*_mve_id` | nulo, como no terceiro: é o equipamento de carga, que o app não pergunta (o caminhão é o da linha, `mvt_mve.mve_mve_id`) | conector |
| `carreteiro_*_contrato_item_id` | item de contrato de produção (forma `C`) vigente do caminhão para o serviço, o de maior número; o item de locação não tem serviço e não entra | conector |
| as demais colunas da viagem | as mesmas do terceiro, com as mesmas validações e o mesmo cálculo (`_dtcalc`, `_dtpg`, `_producao`, `_vpgcar`, `_mtransp`, `_qde_vg`), inclusive o volume travado na capacidade do caminhão (o da linha do dia) e o campo vazio gravado `NULL` | o app e o conector |
| `mvt_mve.mve_ficha` | o número da ficha: o que a linha já tiver (posto no SIGA web ou vindo de app antigo); senão, o próximo da série da frota própria da obra no ano: o maior `mve_ficha` numérico, em linha não excluída, mais um, com cinco dígitos. As fichas de terceiro (`carreteiro_ficha`) são outra série e não entram na conta | conector |
| `mvt_mve.mve_ficha_concreto` | `'S'` se as viagens são com NF, `'N'` se não (a ficha é toda de um tipo) | conector |
| `mvt_mve.mve_alterador_nome`, `mve_alterador_dh` | nome do usuário do SIGA de quem lançou a ficha e o `NOW()` do servidor, ao marcar a linha | conector |

A linha que recebe a ficha é a primeira do caminhão no dia que seja da obra da ficha, de obra do mesmo tipo
(rodoviária ou urbana), com serviço produtivo (fora dos grupos improdutividade e manutenção), sem viagens e sem a
medição gerada. Cada linha recebe uma ficha: a segunda ficha do dia precisa de uma fração. A linha é relida e
travada dentro da transação antes de receber as viagens. `mve_valor_ficha` não é gravado (no SIGA ele não é lido
por nada: o total da produção do próprio é a soma de `_vpgcar`).

Se não há linha que sirva, **nada é gravado no SIGA**: a ficha fica guardada no InfraWork
(`integracao_documento`, estado `aguardando`) e entra quando a linha aparecer. Quem anexa segura uma trava de
sessão do MySQL (`GET_LOCK`, por caminhão e dia), que não grava nada e serve só para duas funções não anexarem a
mesma ficha ao mesmo tempo.

## Parte Diária: `mvt_mve` e `mvt_equipamento_pequeno`

Estrutura pelo dump de produção transcrito no estudo do Monito (`ESTUDO-LANCAMENTO-MVE-EPP-APP.md`, Anexo C) e
pelo código dele, que grava nessas tabelas em produção. O conector só insere (`siga-campo`, ações
`parte_diaria_enviar_mve` e `parte_diaria_enviar_epp`); alterar, excluir e gerar a medição continua no SIGA web.
Quem lança precisa do perfil de chefe de equipe, apoio com chefe ou administrador e da permissão do método no SIGA
(`mvtMveActionIncluirFormulario` na máquina e no veículo, `mvtEquipamentoPequenoActionInserir` no pequeno porte):
ver "Usuários". O perfil vale por módulo, por causa do administrador temporário.

Que equipamento entra em qual tabela sai dos contratos do mês (`cdt_contrato_item` → `cdt_forma_remuneracao`):
só `MVE` é máquina ou veículo (`M`); `C` + `MVE` é o caminhão próprio (`M+C`); só `EPP` é pequeno porte (`E`). O
caminhão de terceiro (`cdt_mve.mve_tp = 'C'`) fica no Carreteiro.

### `mvt_mve`: uma linha por dia e por fração

Não há chave única: a primeira linha do dia é a principal e as frações são outras linhas com o mesmo
equipamento e a mesma data.

| Coluna | De onde vem | Quem preenche |
|---|---|---|
| `mve_mve_id` | o equipamento (`cdt_mve`) | o app escolhe; o conector confere se é do chefe no mês |
| `mve_dt_movimentacao` | a data do lançamento | o app; só o dia da captura ou o anterior |
| `mve_obra_id`, `mve_servico_executado_id`, `mve_equipe_id` | obra do projeto ligado, serviço do equipamento na obra, equipe do projeto | o app; o conector confere cada um. A equipe é obrigatória em toda linha, principal ou fração: o SIGA web exige equipe em todas as linhas ao salvar a grade do mês |
| `mve_contrato_item_id` | item de contrato `MVE` do equipamento vigente na data, escolhido **por linha, pelo projeto da obra** (ver "Item de contrato pelo projeto da obra", abaixo) | conector |
| `mve_chefe_equipe_id`, `mve_chefe_equipe_nome` | chefe do projeto da obra na data (`vw_sys_usuario_tem_projeto_historico`); se o projeto não tem chefe na data, o chefe do cadastro do equipamento (`cdt_mve.mve_chefe_equipe_id`), como no SIGA web; o nome corta em 40 | conector |
| `mve_transferencia_id`, `mve_transferencia_insercao_id` | a última transferência do equipamento (`cdt_mve_transferencia`); 2 para administrador | conector |
| `mve_medicao_inicio` (inteiro) | horímetro ou km inicial: o maior entre o último término lançado até a data e o da última transferência ativa; se zero, o primeiro horímetro do cadastro. As linhas seguintes do envio começam no término da anterior. Zero na medição por produção | conector (o app só confirma o que viu; se mudou, `HORIMETRO_INICIAL_DIVERGENTE`) |
| `mve_medicao_termino` | horímetro ou km final (inteiro), ou a produção (decimal) quando a forma de remuneração mede por produção (`forma_remuneracao_formulario_medicao = 'P'`) | o app |
| `mve_km_real` | km real da linha anterior (`mvt_movimentacao_historico`) mais a diferença, só em equipamento com `cdt_mve.envia_km_rabbot = 'S'` e com histórico; senão 0 | conector |
| `mve_chapa` | chapa do operador; vazia vira `000000` | o app |
| `mve_h_inicio`, `mve_h_fim` | horário trabalhado (`HH:MM`) | o app |
| `mve_ficha` | número da ficha de viagens, só no caminhão próprio (`M+C`); nos outros fica nulo. Nasce nulo na parte diária (o app não digita; o conector ainda aceita o número de um app antigo) e é preenchido quando a ficha do Carreteiro é pendurada na linha | conector (ver "Frota própria: viagens com o pai `mvt_mve`") |
| `mve_observacao` | texto livre, gravado sem acento | o app |
| `mve_medicao_gerada` | `'N'` | conector |
| `mve_cadastrador_nome`, `mve_cadastrador_dh` | nome do usuário do SIGA de quem lançou (corta em 100) e o `NOW()` do servidor do SIGA | conector |
| `mve_deletado` | `'N'` | conector |
| `mve_ficha_concreto` | nulo na inserção; `'S'` ou `'N'` quando o caminhão próprio recebe as viagens na linha do dia | conector, ao pendurar a ficha |
| `mve_valor_ficha` | no SIGA não é lido por nada | não gravada |
| `mve_ca` … `mve_vr`, `mve_fr` | o cálculo da medição do SIGA | não gravadas aqui (ficam no padrão) |
| `mve_chapa_encarregado`, `mve_alterador_*`, `mve_excluidor_*` | edição e exclusão no SIGA web | não gravadas aqui (o `mve_alterador_*` só é gravado ao pendurar a ficha do caminhão próprio) |

### `mvt_equipamento_pequeno`: um período por linha

| Coluna | De onde vem | Quem preenche |
|---|---|---|
| `equipamento_pequeno_mve_id`, `_obra_id`, `_servico_executado_id` | o equipamento, a obra do projeto ligado e o serviço | o app; o conector confere |
| `_dt_inicial`, `_dt_final` | o período: dentro do mês da captura, até o dia dela, sem sobrepor outro período do mês | o app |
| `_contrato_item_id` | item de contrato `EPP` vigente na data inicial, o do projeto da obra (tem de ser o mesmo na final) | conector |
| `_chefe_equipe_id`, `_chefe_equipe_nome` | chefe do projeto da obra na data inicial; se o projeto não tem chefe na data, o chefe do cadastro do equipamento | conector |
| `_transferencia_id`, `_transferencia_insercao_id` | a última transferência do equipamento; 2 para administrador | conector |
| `equipamento_valor`, `equipamento_pequeno_qr` | nascem zerados e, na mesma transação, o conector recalcula **todos os períodos do mês** do equipamento pela fórmula do SIGA (`calcularEppMes`): em geral, dias do período × preço do item de contrato da linha ÷ 30; com o mês todo lançado, ÷ dias do mês; serviço isento vale zero | conector |
| `_observacao` | texto livre, gravado sem acento | o app |
| `_medicao_gerada`, `_deletado` | `'N'` | conector |
| `_cadastrador_nome`, `_cadastrador_dh` | nome do usuário do SIGA de quem lançou e o `NOW()` do servidor do SIGA | conector |

### Item de contrato pelo projeto da obra

Todo item de contrato pertence a um projeto (`cdt_contrato_item.contrato_item_projeto_id`). O equipamento que
trabalha em obras de projetos diferentes tem um item por projeto, e os preços podem ser diferentes. O conector
escolhe o item de **cada linha**, pela obra e pelo serviço dela, entre os itens do equipamento ativos, não
excluídos, do tipo do módulo e vigentes na data. A regra é a da área de equipamentos da empresa (2026-12-02): **o
item do projeto da obra do lançamento; sem ele, o do projeto 0.034 - NFT** (`projeto_id` 52, o preço padrão da
empresa). As procedures com que o SIGA acerta o item das linhas (`proc_mvt_mve_transferir_id_contrato_2` e
`proc_mvt_epp_transferir_id_contrato_2`) também põem o projeto da obra primeiro, mas a da máquina cai em qualquer
projeto da central de máquinas (`cdt_projeto.projeto_cmve = 'S'`) e a do pequeno porte não tem alternativa.

| Módulo | Regra |
|---|---|
| Máquina e veículo (`MVE`) | Só entre os itens sem serviço ou com o serviço da linha. O item do mesmo projeto da obra; sem ele, o do 0.034. No grupo escolhido: primeiro o item com o serviço da linha, depois o de início de vigência mais recente, depois o de maior número |
| Pequeno porte (`EPP`) | O item do mesmo projeto da obra; sem ele, o do 0.034 (o serviço não tira ninguém); havendo mais de um no grupo, o de maior número. Tem de ser o mesmo nas duas pontas do período |
| Os dois | Um item só que sirva, é ele. Nenhum do projeto da obra nem do 0.034: o de menor número entre os vigentes (o que o SIGA web grava ao inserir, por não ordenar a consulta), com aviso na resposta de que o contrato é de outro projeto |

Com mais de um item vigente, o registro do envio (`integracao_documento.enviado.linhas[].contrato`) guarda o
critério e os candidatos. O SIGA troca o item de linhas já gravadas (edição da linha, "Corrigir movimentações",
manutenção de vigência, medição do pequeno porte): `mve_contrato_item_id` não é definitivo.

Confirmado pela leitura de 29/11/2026: `cdt_grupo` tem `grupo_id` e `grupo_nome` (os grupos 3 e 4, improdutividade
e manutenção, exigem horímetro inicial igual ao final), e `cdt_forma_remuneracao.forma_remuneracao_tp` é
`enum('C','MVE','A','EPP')`: a lista de equipamentos junta os tipos dos contratos em ordem e espera `C` antes de
`MVE`, como a consulta do SIGA web e a do Monito.

## Conferência com a estrutura real (29/11/2026)

A leitura ampliada (Gerencial › Integrações › Ler a estrutura) trouxe as tabelas `mvt_*`, as visões, os cadastros que
os dois módulos usam e uma amostra do projeto 174. O que ela confirmou:

- **Colunas**: nenhuma coluna citada pelo SQL do conector falta no SIGA, e cada `INSERT` cobre as colunas
  obrigatórias de `mvt_carreteiro`, `mvt_carreteiro_rodoviario`, `mvt_carreteiro_urbana`, `mvt_mve` e
  `mvt_equipamento_pequeno`.
- **Servidor**: MySQL 5.7 no fuso `-03` (o `NOW()` dos carimbos é a hora de São Paulo) e em modo estrito
  (`STRICT_TRANS_TABLES`): texto maior que a coluna e valor fora da lista dão erro, em vez de serem cortados. O
  conector corta os nomes (40 e 100 caracteres) e o esquema do envio limita os campos nos tamanhos reais.
- **Listas de valores**: posição da descarga (10 valores no rodoviário, 4 na urbana), tipo do equipamento
  (`M`, `V`, `E`, `C`) e perfis (`AC`, `AD`, `AS`, `SU`, `UC`, `CE`) são os que as regras usam.
- **Chaves estrangeiras**: equipamento, obra, serviço, item de contrato, transferência, chefe (`sys_usuario`),
  equipe e local de descarga. A viagem aponta para a ficha (`mvt_carreteiro`) ou para a linha do dia (`mvt_mve`); a
  outra coluna fica nula.
- **Sem gatilhos e sem índice único** nas tabelas `mvt_*`: quem evita a duplicata é o conector.

Os lançamentos reais da amostra foram recalculados com as regras do conector, sem gravar nada:

| O que | Resultado |
|---|---|
| Viagens rodoviárias (67) | iguais em todas depois do ajuste de arredondamento abaixo (65 antes) |
| Parte diária, início encadeado (219 pares de linhas) | iguais em todos |
| Parte diária, km real (206 pares) | iguais em 191; os outros 15 são de um equipamento sem rastreio cujas linhas têm km real acumulado (a procedure `proc_km_real_atualiza`, que roda em alteração e exclusão, não olha a marca de rastreio) |
| Pequeno porte (75 períodos) | iguais em 69; os outros vêm de mês incompleto na amostra ou de preço de contrato alterado depois |

**Arredondamento da viagem.** O SIGA web manda a produção e o valor com 4 casas e a coluna, que tem 2, arredonda de
novo, sempre meio para cima. O Monito arredondava direto para 2 casas e ficava 1 centavo diferente quando a conta
caía no meio (21,25 × 90,38 = 1920,575). O conector segue o SIGA web (`arred2Siga`, em `carreteiro-regras.ts`); é o
único ponto em que essas regras deixaram de ser as do Monito. O valor da ficha é a soma das viagens sem arredondar,
arredondada uma vez, como está gravado no SIGA (pode ficar 1 centavo abaixo da soma dos valores gravados).

