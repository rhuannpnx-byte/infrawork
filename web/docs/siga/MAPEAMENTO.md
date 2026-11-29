# SIGA: mapeamento das tabelas e regras do conector

Fonte: a leitura da estrutura feita pela conexão da Tecpav em 27/11/2026 (guardada em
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
| `_encarregado_id`, `_encarregado_nome` | de-para `encarregado` → `encarregado_id` | idem |
| `_trecho_id`, `_trecho_nome` | de-para `local` → `trecho_id` | idem |
| `_estaca`, `_estaca_inicial`, `_estaca_final` | `estaca_inicial`, `estaca_final`, `posicao_inicio_m`, `posicao_fim_m` | texto livre; ver "Estaca" |
| `_material_nome`, `_material_qtd`, `_material_unidade_nome` | `acompanhamento_producao_material` | só quando o lançamento tem material |
| `_obs` | `obs` | |
| `_chuva` (`'S'`/`'N'`) | `externo.chuva` | |
| `_cadastrador_nome` | `externo.cadastrador` | é o **nome** do usuário do SIGA; não há id |
| `_deletado`, `_inativo` (`'S'`/`'N'`) | a linha sai do espelho | |
| `_servico_executado_prioridade` | não usado na leitura | o Monito grava sempre `'N'` |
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
- Projetos do usuário: `sys_usuario_tem_projeto`. Usuário de apoio herda os do chefe
  (`sys_usuario_tem_usuario.usuario_tem_usuario_chefe_equipe_id`); sem projeto nenhum, vê todos.

## Gravação

Como o Monito faz, e como o conector faz (`_shared/siga-saida.ts`):

- `INSERT ... ON DUPLICATE KEY UPDATE` pela chave `controle_producao_app_uuid`;
- nomes e códigos juntos, copiados do cadastro; `_cadastrador_nome` com o nome do usuário do SIGA;
- `_estaca` como `"inicial - final"` e os dois campos separados; `_prioridade` `'N'`; `_chuva` `'S'`/`'N'`;
- exclusão é `_deletado = 'S'` com `_excluidor_nome` e `_excluidor_dh`; nada é apagado;
- lançamento que nasceu no SIGA é alterado pelo `_id`, só nas colunas que mudaram aqui: data, quantidade,
  observação, serviço (com a unidade), equipe, encarregado, trecho (cada um com o nome), estaca (quando a posição
  foi mudada aqui) e quantidade de material. `_cadastrador_nome`, `_prioridade` e o texto da estaca que não
  mudou ficam como estão;
- diferente do Monito, a alteração também leva a data e o serviço, porque aqui eles podem ser editados;
- tamanhos respeitados: `_equipe_nome` 30, `_encarregado_nome` 50, `_unidade_nome` 60, `_cadastrador_nome` 100,
  quantidades com duas casas.

## Fotos: `pnj_foto`

`foto_app_uuid` (único), projeto, serviço, encarregado e equipe (código e nome), `foto_lat`, `foto_lng`,
`foto_accuracy`, `foto_captured_at`, `foto_mime`, `foto_size_bytes`, `foto_storage_bucket` (`monito-fotos`) e
`foto_storage_key` (`fotos/AAAA/MM/DD/<uuid>.jpg`). O arquivo fica no Storage do projeto Supabase do desktop,
não no do web. `foto_controle_producao_id` é sempre nulo: a foto não é ligada ao lançamento.

## Carreteiro: `mvt_carreteiro`, `mvt_carreteiro_rodoviario`, `mvt_carreteiro_urbana`

Estrutura pelos documentos e pelo código do Monito (que grava nessas tabelas em produção); os tipos exatos das
colunas das viagens serão conferidos com o diagnóstico ampliado antes de ligar a gravação.

| Tabela | O que é | Quem preenche |
|---|---|---|
| `mvt_carreteiro` | a ficha: caminhão de terceiro (`cdt_mve.mve_tp = 'C'`), obra, data | `siga-campo` (`insertCarreteiro`) |
| `mvt_carreteiro_rodoviario` | cada viagem de obra rodoviária | `insertViagensRodoviario` |
| `mvt_carreteiro_urbana` | cada viagem de obra urbana (bairro e rua no lugar das estacas) | `insertViagensUrbana` |

No cabeçalho: `_chefe_equipe_id` e `_nome` são o chefe do projeto da obra na data
(`vw_sys_usuario_tem_projeto_historico`); `_transferencia_id` é a última transferência do caminhão (2 para
administrador); `_ficha` é o maior número da obra no ano mais um, com cinco dígitos; `_valor_ficha` é a soma do
valor das viagens; `_cadastrador_nome` é o nome do usuário do SIGA de quem lançou; `_medicao_gerada` nasce `'N'`.

Na viagem: `_contrato_item_id` é o item de contrato de carreteiro vigente do caminhão para o serviço (o de maior
número); `_dtcalc` é a distância pelas estacas (diferença × 20 m) mais o DT fixo; `_dtpg` é o maior entre o DT
calculado e a garantia do contrato; `_producao` é volume × DT pago; `_vpgcar` é volume × DT pago × preço; `_qde_vg`
é sempre 1. A hora de cadastro é o `NOW()` do servidor do SIGA, no cabeçalho e nas viagens.

Leitura para a produção por viagens: as viagens não excluídas do projeto, do terceiro (pela ficha) e da frota
própria (pela linha do dia em `mvt_mve`), somadas por dia e por serviço.

## Parte Diária: `mvt_mve` e `mvt_equipamento_pequeno`

Estrutura pelo dump de produção transcrito no estudo do Monito (`ESTUDO-LANCAMENTO-MVE-EPP-APP.md`, Anexo C) e
pelo código dele, que grava nessas tabelas em produção. O conector só insere (`siga-campo`, ações
`parte_diaria_enviar_mve` e `parte_diaria_enviar_epp`); alterar, excluir e gerar a medição continua no SIGA web.
Quem lança precisa do perfil de chefe de equipe, apoio ou administrador (`sys_empresa_tem_usuario`) e da permissão
do método no SIGA (`mvtMveActionInserir`, `mvtEquipamentoPequenoActionInserir`).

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
| `mve_obra_id`, `mve_servico_executado_id`, `mve_equipe_id` | obra do projeto ligado, serviço do equipamento na obra, equipe do projeto | o app; o conector confere cada um (a equipe é obrigatória só na linha principal) |
| `mve_contrato_item_id` | item de contrato `MVE` do equipamento vigente na data (o de menor número) | conector |
| `mve_chefe_equipe_id`, `mve_chefe_equipe_nome` | chefe do projeto da obra na data (`vw_sys_usuario_tem_projeto_historico`); o nome corta em 40 | conector |
| `mve_transferencia_id`, `mve_transferencia_insercao_id` | a última transferência do equipamento (`cdt_mve_transferencia`); 2 para administrador | conector |
| `mve_medicao_inicio` (inteiro) | horímetro ou km inicial: o maior entre o último término lançado até a data e o da última transferência ativa; se zero, o primeiro horímetro do cadastro. As linhas seguintes do envio começam no término da anterior. Zero na medição por produção | conector (o app só confirma o que viu; se mudou, `HORIMETRO_INICIAL_DIVERGENTE`) |
| `mve_medicao_termino` | horímetro ou km final (inteiro), ou a produção (decimal) quando a forma de remuneração mede por produção (`forma_remuneracao_formulario_medicao = 'P'`) | o app |
| `mve_km_real` | km real da linha anterior (`mvt_movimentacao_historico`) mais a diferença, só em equipamento com `cdt_mve.envia_km_rabbot = 'S'` e com histórico; senão 0 | conector |
| `mve_chapa` | chapa do operador; vazia vira `000000` | o app |
| `mve_h_inicio`, `mve_h_fim` | horário trabalhado (`HH:MM`) | o app |
| `mve_ficha` | número da ficha de papel, só no caminhão próprio (`M+C`); nos outros fica nulo | o app |
| `mve_observacao` | texto livre, gravado sem acento | o app |
| `mve_medicao_gerada` | `'N'` | conector |
| `mve_cadastrador_nome`, `mve_cadastrador_dh` | nome do usuário do SIGA de quem lançou (corta em 100) e o `NOW()` do servidor do SIGA | conector |
| `mve_deletado` | `'N'` | conector |
| `mve_ficha_concreto`, `mve_valor_ficha` | preenchidas quando o caminhão próprio recebe as viagens na linha do dia (etapa G3) | não gravadas aqui |
| `mve_ca` … `mve_vr`, `mve_fr` | o cálculo da medição do SIGA | não gravadas aqui (ficam no padrão) |
| `mve_chapa_encarregado`, `mve_alterador_*`, `mve_excluidor_*` | edição e exclusão no SIGA web | não gravadas aqui |

### `mvt_equipamento_pequeno`: um período por linha

| Coluna | De onde vem | Quem preenche |
|---|---|---|
| `equipamento_pequeno_mve_id`, `_obra_id`, `_servico_executado_id` | o equipamento, a obra do projeto ligado e o serviço | o app; o conector confere |
| `_dt_inicial`, `_dt_final` | o período: dentro do mês da captura, até o dia dela, sem sobrepor outro período do mês | o app |
| `_contrato_item_id` | item de contrato `EPP` vigente na data inicial (tem de ser o mesmo na final) | conector |
| `_chefe_equipe_id`, `_chefe_equipe_nome` | chefe do projeto da obra na data inicial | conector |
| `_transferencia_id`, `_transferencia_insercao_id` | a última transferência do equipamento; 2 para administrador | conector |
| `equipamento_valor`, `equipamento_pequeno_qr` | nascem zerados e, na mesma transação, o conector recalcula **todos os períodos do mês** do equipamento pela fórmula do SIGA (`calcularEppMes`): em geral, dias do período × preço do item de contrato da linha ÷ 30; com o mês todo lançado, ÷ dias do mês; serviço isento vale zero | conector |
| `_observacao` | texto livre, gravado sem acento | o app |
| `_medicao_gerada`, `_deletado` | `'N'` | conector |
| `_cadastrador_nome`, `_cadastrador_dh` | nome do usuário do SIGA de quem lançou e o `NOW()` do servidor do SIGA | conector |

O que ainda depende do diagnóstico ampliado em produção, antes de ligar a gravação: a estrutura de `cdt_grupo`
(o conector usa `grupo_id` e `grupo_nome`; os grupos 3 e 4, improdutividade e manutenção, exigem horímetro
inicial igual ao final) e o tipo de `cdt_forma_remuneracao.forma_remuneracao_tp`: a lista de equipamentos junta
os tipos dos contratos em ordem e espera `C` antes de `MVE`, como a consulta do SIGA web e a do Monito.

