# Empresas com soluções diferentes: modelo único, conectores e capacidades

O InfraWork Web e o app de campo atendem todas as empresas com o mesmo código, o mesmo banco e a mesma publicação.
O que muda de uma empresa para outra é configuração, nunca uma versão própria.

## As três regras

1. **Um modelo só.** O banco do InfraWork é o modelo do sistema. Toda tela, view, função, alerta e ferramenta do
   MCP lê e grava nele. Nenhuma tela fala com sistema externo.
2. **Conector por empresa.** Quando a fonte de um dado é outro sistema, um conector no servidor (Edge Function)
   traz o dado para o nosso modelo e leva de volta o que é lançado aqui. Só o conector conhece o sistema externo.
3. **Capacidades por empresa.** O que está ligado para cada empresa (um módulo, uma regra, um conector) é uma
   capacidade registrada. Não existe `se a empresa for X` no código.

Um pedido de cliente cai sempre em um destes lugares:

| O pedido é… | Vai para… |
|---|---|
| ligar, desligar ou parametrizar um comportamento | uma capacidade |
| usar dado que mora em outro sistema | um conector |
| uma tela ou relatório só dele | um módulo atrás de uma capacidade |

## Capacidades

- Catálogo: `src/config/capacidades.ts` (chave, rótulo, descrição e o padrão de quem não tem configuração).
- Banco: `empresa_capacidade` guarda só o que foge do padrão. A empresa lê as suas; só o god altera.
- No banco e nas Edge Functions: `empresa_tem(empresa, chave, padrão)` (o padrão é o mesmo do catálogo).
- Na tela: `useCapacidades(empresaId)` (`src/features/integracoes/hooks.ts`).
- Onde se altera: **Gerencial › Integrações**, seção "Habilitado para a empresa" (só o god vê).

Capacidade nova: uma entrada no catálogo; se o banco precisa conferir, a chamada a `empresa_tem`.

## Conectores

- `integracao`: uma linha por empresa e tipo. `config` tem o que pode aparecer na tela; a credencial fica no Vault
  (`secret_id`, coluna que o usuário não lê).
- `integracao_execucao`: histórico de cada rodada (ação, quando, se deu certo, resumo, erro).
- Gravação só pelo servidor: `integracao_gravar`, `integracao_remover` e `integracao_segredo` são fechadas para o
  usuário. A Edge Function testa a conexão antes de guardar a credencial.
- A FleetHub nasceu antes dessas tabelas e continua nas dela (`fleethub_config`, `fleet_sync_execucao`).

## SIGA

O SIGA é um MySQL que não podemos alterar. A produção e as fotos da empresa moram nele
(`pnj_controle_producao`, `pnj_foto`, cadastros `cdt_*`); orçamento, cronograma, equipes e viagens continuam no
InfraWork. O app de campo é o mesmo de todas as empresas: quem leva o lançamento ao SIGA é o conector.

| Etapa | O que entrega | Situação |
|---|---|---|
| Reconhecimento | Estrutura real das tabelas e como o Monito as preenche (`docs/siga/MAPEAMENTO.md`) | feito |
| Fundação | Capacidades, integrações, conexão e diagnóstico do SIGA | feita (migração 0070, função `siga`) |
| A. Vínculos | Obra ↔ projeto; de-para de serviço, equipe, encarregado e local; tela e ferramenta do MCP | em produção (migração 0071) |
| B. Carga do desktop | `scripts/importar-do-desktop.mjs` traz uma obra do InfraWork desktop para o local; `scripts/transferir-obra.py` leva a obra conferida para produção | feita (6.508 em produção desde 28/11/2026) |
| C. Leitura | Produção do SIGA copiada para o InfraWork a cada 10 minutos | em produção (migração 0071) |
| D. Usuários | Apontador entra no app com o usuário do SIGA; usuário do web ligado ao do SIGA | em produção (migração 0072, função `siga-login`) |
| E. Gravação | Fila de saída que grava no SIGA o que é lançado no web e no app | em produção desde 29/11/2026 (migração 0073), com a gravação desligada; falta o piloto na 6.508 |
| F. Fotos | Fotos do SIGA para cá e daqui para lá; alerta de falha | a fazer |
| G0. Reconhecimento | Diagnóstico lê as tabelas de movimentação (`mvt_*`), as visões e uma amostra do projeto | concluída: leitura rodada em 29/11/2026 e conferida com o conector (ver `docs/siga/MAPEAMENTO.md`) |
| G1. Carreteiro de terceiros | Ficha e viagens pelo app de campo, gravadas no SIGA como o Monito; viagens que viram produção | em produção desde 29/11/2026 (migração 0074, funções `siga` e `siga-campo`, web e app), com o módulo desligado; simulado na 6.508 em 29/11/2026 com os lançamentos conferidos, falta ligar |
| G2. Parte Diária | Boletim de máquina e veículo por horímetro (`mvt_mve`) e período de pequeno porte (`mvt_equipamento_pequeno`) | em produção desde 29/11/2026 (ações `parte_diaria_*` da função `siga-campo`, app e web, sem migração nova), com o módulo desligado; simulado na 6.508 em 29/11/2026 com os lançamentos conferidos, falta ligar |
| G3. Frota própria | Viagens do caminhão próprio na linha do dia da Parte Diária; a ficha que chega antes da parte diária fica guardada e entra sozinha | em produção desde 29/11/2026 (migração 0075, funções `siga` e `siga-campo`, app e web), com o Carreteiro desligado; simulado na 6.508 em 29/11/2026 com os lançamentos conferidos, falta ligar |
| H. Igual ao SIGA web | O conector passa a seguir o que o SIGA web faz (lido no código-fonte dele), e não mais só o Monito: perfil e permissões, encarregado da produção, número da ficha, volume travado, campo vazio gravado NULL, item de contrato por projeto, equipe em toda linha e chefe do cadastro do equipamento | em produção desde 30/11/2026 (funções `siga-login`, `siga` e `siga-campo`, web e app, sem migração nova); lançamentos refeitos em simulação na 6.508 no mesmo dia; o estudo do código do SIGA fica fora do repositório |

### Vínculos

- `integracao_obra`: a obra ligada a um projeto do SIGA, a data de corte e o modo de gravação (`desligada`,
  `simulacao`, `ligada`). Enquanto a gravação não está ligada, a obra não recebe lançamento feito aqui.
- `integracao_de_para`: serviço, equipe, encarregado e local do SIGA ↔ os do InfraWork, por obra. O serviço tem
  fator de conversão (quantidade aqui = quantidade do SIGA × fator) e pode ficar "fora do orçamento".
- Vínculo do serviço por local (0093): `externo_local_id` é o trecho do SIGA em que a linha vale. Um serviço de lá
  pode ter o vínculo geral (sem local) e uma regra por trecho, cada uma com o seu serviço daqui, fator e medida —
  para o caso em que o SIGA lança um serviço genérico (a infraestrutura de OAE, em %) e o local diz a que serviço
  daqui ele pertence (a infraestrutura de cada ponte). Na leitura vale a regra do trecho do lançamento, senão o
  geral. Na gravação, o serviço daqui ligado só por regra vai ao SIGA no trecho da regra (lançado sem local, ou no
  local daqui ligado a esse trecho; em outro local a trava recusa). As viagens do carreteiro usam só o geral. A
  divisão entre as tarefas do serviço continua sendo a do plano. Na tela, "Vincular por local" abre uma linha por
  trecho em que o serviço foi lançado (o conector devolve `servicos[].locais`).
- A produção do SIGA entra em `acompanhamento_producao` com `origem = 'siga'`, `externo_id` e `externo` (o que
  veio em texto). Só `siga_aplicar_producao`, chamada pelo conector, grava essas linhas; o usuário não as
  altera nem exclui.
- Criar um de-para reaplica nos lançamentos que já vieram. O que está sem vínculo aparece em
  `vw_siga_pendencias` e na tela **Acompanhamento › Vínculo com o SIGA** (item de menu com `requer`).
- Funções do usuário: `siga_vincular_obra`, `siga_desvincular_obra`, `siga_de_para_salvar` (quem gere o
  Acompanhamento da obra, desde a 0089). No MCP: ferramenta `integracoes`.

### Usuários

O lançamento do SIGA guarda o **nome** de quem cadastrou, não um id. Para gravar lá, quem lança precisa ser um
usuário do SIGA (`integracao_usuario`: usuário do InfraWork ↔ id, login e nome de lá).

- **Apontador (`origem = 'login'`)**: entra no app de campo com o usuário e a senha do SIGA. A função
  `siga-login` acha o usuário no cadastro do SIGA, manda a senha para a tela de login do próprio SIGA (não
  reproduzimos o formato da senha nem a guardamos), cria a conta no primeiro acesso (papel apontador) e devolve
  uma sessão normal do InfraWork. As obras são as ligadas a um projeto que o SIGA libera para ele, gravadas em
  `obra_permissoes` por `siga_usuario_permissoes`.
- **Perfil**: quem o usuário é para o SIGA sai do cadastro de lá
  (`sys_empresa_tem_usuario.empresa_tem_usuario_tp_acesso`), lido num lugar só (`_shared/siga-perfil.ts`) e usado
  na entrada, na conferência automática, na produção, no Carreteiro e na Parte Diária:

  | Perfil no SIGA | Projetos e obras | Chefe que vale |
  |---|---|---|
  | `AS`, `AC` (administrador) | todos | nenhum |
  | `CE` (chefe de equipe) | os dele em `sys_usuario_tem_projeto` | ele mesmo |
  | `SU` (apoio) | os do chefe ligado em `sys_usuario_tem_usuario`; apoio sem chefe não tem projeto nem obra | o chefe ligado (o primeiro) |
  | `AD`, `UC`, sem vínculo de empresa ou com mais de um | nenhum | — |

  Quem fica sem projeto continua entrando (a senha é a do SIGA), mas não recebe obra e não lança. O vínculo guarda
  os projetos em `integracao_usuario.projetos`: nulo é "todos"; lista vazia, "nenhum".
- **Engenheiro, apoio e adm (`origem = 'vinculo'`)**: continuam com a conta do InfraWork; o administrador liga a
  conta ao usuário do SIGA em **Gerencial › Usuários**. Essa conta não entra por `siga-login`.
- A rodada automática confere, a cada 10 minutos, quem continua ativo no SIGA e com quais projetos, pelo mesmo
  perfil (`siga_usuarios_conferir`): o desligado, o apoio que ficou sem chefe e o chefe que perdeu o projeto perdem
  as obras com a sessão aberta.
- O nome gravado no SIGA como quem cadastrou é o `usuario_nome` de lá sem os espaços das pontas e sem espaço
  repetido, como o SIGA o guarda ao entrar.
- Limite de entrada: 8 senhas erradas por usuário e 40 por origem em 15 minutos (`integracao_login_tentativa`).
- A conta de quem entra pelo SIGA tem um endereço interno (`siga-<id>@<empresa>.siga.infrawork-web.vercel.app`)
  e uma senha que ninguém conhece: ela só entra por `siga-login`.
- O endereço da tela de login é `https://<servidor da conexão>/action/action.php`; outro endereço vai em
  `integracao.config.login_url`. No ambiente local, `SIGA_LOGIN_URL` aponta para um login de teste.

### Gravação

Cada obra ligada ao SIGA tem um modo (`integracao_obra.gravacao`, mudado por `siga_gravacao_definir`, só god e
adm):

| Modo | O que acontece |
|---|---|
| `desligada` | Só leitura. A obra não recebe lançamento feito aqui (web, app e MCP recusam) |
| `simulacao` | A obra recebe lançamento, que fica só aqui; a fila guarda a linha que seria gravada. O que veio do SIGA continua só de leitura |
| `ligada` | Lançar, alterar e excluir aqui grava no SIGA, inclusive no lançamento que nasceu lá |

- **Fila de saída** (`integracao_saida`): o gatilho da produção põe um envio por lançamento mudado; o conector
  (`siga`, ação `enviar`) lê o lote (`siga_saida_lote`), grava e marca o resultado (`siga_saida_concluir`). O
  banco avisa o conector quando algo entra na fila (pg_net) e a rodada de 10 minutos envia o que sobrou.
- **Como grava**: `INSERT ... ON DUPLICATE KEY UPDATE` pela chave `app_uuid`, que leva o `id` do nosso
  lançamento, então repetir o envio não duplica. Código e nome vão juntos, lidos do cadastro do SIGA; a
  quantidade vai na unidade de lá (quantidade daqui ÷ fator do de-para); a estaca vai como `"45+390 - 46+429"`;
  `cadastrador_nome` é o nome do usuário do SIGA de quem lançou.
- **O que sai do cadastro do SIGA**, como o SIGA web grava, na inclusão e na alteração
  (`_shared/siga-producao-regras.ts`):
  - o **encarregado** é o da equipe naquele projeto (`cdt_projeto_tem_equipe`), não o escolhido no lançamento. O
    do lançamento só vai, pelo de-para, quando o SIGA não tem esse vínculo. Na leitura seguinte o lançamento
    daqui passa a mostrar o encarregado que ficou no SIGA;
  - a **prioridade** é a do serviço no projeto (`cdt_projeto_tem_servico_executado`); `'N'` sem o vínculo;
  - o **material** é o do serviço (código, nome e unidade), sempre que o serviço tem material, com a quantidade
    lançada ou 0,00. Serviço que no SIGA não tem material vai sem material: o nome do material daqui não é
    gravado sem o código de lá, e na leitura seguinte o material aplicado sai também do lançamento daqui.
- **Lançamento que nasceu no SIGA**: alterado pelo número dele, e só nas colunas que mudaram (a fila guarda o
  antes e o depois). Trocar a equipe leva o encarregado dela no projeto; trocar o serviço leva a unidade e a
  prioridade dele. Texto da estaca, material e quem cadastrou não são reescritos.
- **Serviço com forma de medir** (conserva, migração 0080; `_shared/siga-obs-medida.ts`): a produção do SIGA não
  tem lado, largura, km nem equipamento.
  - O número que vai é o da **medida do de-para** (`integracao_de_para.medida`): `quantidade` (a daqui ÷ fator, como
    nos demais) ou a medida do lançamento sem fator — `comprimento` (m), `area` (m², precisa de largura) ou `volume`
    (m³, só dimensões). `siga_de_para_salvar` recusa a medida que a forma de medir do serviço não dá e só avisa
    (`avisos`) quando a unidade do serviço lá não é m, m² ou m³: o nome da unidade no SIGA é texto livre.
  - Vai a **chuva** do lançamento; a estaca como o app antigo (`"190+500 - 191+200"` e as pontas; na contagem num
    ponto, só a inicial); e, no começo da observação, o **resumo** do que o SIGA não tem:
    `[Sul · 4,00 m · TP 03 · ctr 10] texto` (lado pelo nome no local, faixa, largura ou C × L × E, apelido do
    equipamento, contrato da frente). O texto do usuário é cortado para caber na coluna (`text`, 65.535 bytes); o
    resumo, nunca. O lançamento que nasceu no SIGA vai sem resumo.
  - Na **leitura**, o lançamento feito aqui volta sem o resumo (a observação não duplica) e com a chuva de lá. Nos de
    serviço com forma de medir, a leitura não reescreve a quantidade, as medidas, o serviço nem o local: se o número
    lá não é o enviado (`externo.enviado_qtd`), ou o serviço ou o trecho mudaram lá, o lançamento ganha
    `externo.divergente_siga` `{ em, qtd, enviado, servico?, trecho? }`, que a view mostra como `divergente_siga` (o
    selo "alterado no SIGA"). Alterar o lançamento aqui reenvia; a marca sai quando os dois batem.
- **Data de corte**: a leitura não traz o que é anterior a ela, e o lançamento feito aqui com data anterior, que
  nunca foi ao SIGA, fica só no InfraWork em qualquer modo de gravação (entra, muda e sai sem fila e sem exigir
  usuário ou de-para do SIGA). É o histórico carregado na obra antes do vínculo. Mover a data de corte para trás
  depois disso faz a leitura trazer o período de lá também: o histórico daqui e o de lá se somariam.
- **Exclusão**: `deletado = 'S'` com quem excluiu. Nada é apagado.
- **Quem pode**: o usuário precisa estar ligado a um usuário ativo do SIGA com perfil para lançar e com o projeto
  da obra (ver "Usuários"), e o serviço, a equipe, o encarregado e o local do lançamento precisam ter de-para. A
  recusa acontece na hora de lançar, com o motivo; o conector confere o perfil de novo no SIGA antes de gravar, e o
  envio de quem perdeu o perfil fica com o motivo. A produção não pede permissão de método do SIGA: o app de
  campo é o canal de lançamento combinado com a empresa, e quase nenhum chefe tem a permissão da tela de produção
  do SIGA web.
- **Vários cadastros do SIGA para um daqui**: vale o que o lançamento já tem lá; no lançamento novo, o marcado
  como principal.
- **Falha**: o lançamento fica aqui, o envio fica com o motivo e é tentado de novo (5 vezes; depois, só com
  "tentar de novo"). A leitura não passa por cima de um lançamento com envio pendente. Desistir do envio
  (`siga_saida_descartar`) devolve a verdade ao SIGA: o lançamento que nunca chegou lá é excluído daqui.
- A produção das viagens fica só no InfraWork.
- No app de campo, `campo_catalogo` diz o modo da obra e marca as equipes, os encarregados e os locais que têm
  de-para (`externa`): são os que a Produção oferece. Com a gravação desligada o app não lança produção na obra.

### Carreteiro e Parte Diária

No Monito o apontador tinha quatro módulos: Produção, Fotos, Carreteiro e Parte Diária. Os dois últimos gravam em
tabelas de movimentação do SIGA que alimentam o pagamento do carreteiro e a medição de locação. Aqui eles são
módulos do app de campo que só aparecem em obra ligada ao SIGA, com as mesmas regras e a mesma gravação do Monito.

- **Função `siga-campo`**: o app fala só com ela. Catálogos (obras do projeto, caminhões do chefe, serviços por
  contrato, locais de carga e destinos; o app os baixa de uma vez, no pacote de cada módulo, ver "App sem
  internet"), conferência do cabeçalho e envio, na hora, com a resposta que o app
  precisa para reabrir a ficha no campo certo. Exige poder lançar na obra e estar ligado a um usuário do SIGA.
  Os locais de carga e os destinos vêm com o nome por extenso da sigla do SIGA (`C` cascalheira, `CE` caixa de
  empréstimo, `P` pista, `SE` subempreiteiro, `BF` bota-fora; `A` é areial no local de carga e avenida no destino
  urbano).
- **Quem pode lançar** é o que o SIGA web deixa (perfil em "Usuários"; os métodos, em `docs/siga/MAPEAMENTO.md`):
  - apoio sem chefe e perfil sem acesso são recusados (`PERFIL_NAO_SUPORTADO`, com o motivo);
  - as obras do Carreteiro são as ativas dos projetos do chefe de quem lança (`sys_usuario_tem_projeto`), dentro
    do projeto ligado; o administrador vê todas as do projeto ligado. O chefe administrativo da obra
    (`cdt_obra.obra_chefe_administrativo_id`) é outro cargo e não entra na conta. Obra de projeto que o chefe não
    tem é recusada (`PROJETO_NAO_AUTORIZADO`);
  - a permissão exigida é a do formulário da tela, que é a barreira do SIGA web (ele não confere os métodos que
    gravam a parte diária, a ficha e as viagens): Carreteiros para o caminhão de terceiro, MVE para a parte
    diária e para as viagens do caminhão próprio; no pequeno porte, a de inserir. No Carreteiro ela é pedida de
    quem não é administrador pelo cadastro; na Parte Diária, de todos. Sem ela, a conferência e o envio recusam
    (`SEM_PERMISSAO_METODO`) dizendo o que falta;
  - quem tem a permissão de administrador temporário do módulo age nele como administrador: transferência 2, sem
    prazo retroativo, sem bloqueio de chefe. Vale só naquele módulo (Carreteiro, MVE ou pequeno porte).
- **Regras portadas**, não reescritas: `_shared/monito/` é o código do Monito (`backend/src/carreteiro`,
  `parteDiaria`, `db/sigaWrite.ts`, `db/sigaParteDiaria.ts`) com o encanamento trocado (uma conexão por
  requisição, entregue por `ctx.ts`) e, no que o Monito divergia do SIGA web, a regra do SIGA (o perfil e as
  permissões de quem lança, o número da ficha, o volume travado, o campo vazio, o item de contrato, a equipe e o
  chefe da linha: ver abaixo). As regras de tela têm uma cópia idêntica no app
  (`campo/src/features/carreteiroSiga/carreteiroRegras.ts`) e um teste compara as duas.
- **Só insere.** Alterar e excluir depois de enviado continua no SIGA web.
- **Registro de cada envio** em `integracao_documento` (id gerado no aparelho, o que veio, o que foi gravado, os
  números no SIGA). O SIGA não tem coluna para o id do envio: reenviar o mesmo id devolve a resposta guardada, e a
  conferência pelo conteúdo, que o Monito já fazia, cobre o resto. Estados: `enviado`, `simulado`, `aguardando` e
  `recusado` (os dois últimos são da frota própria, abaixo).
- **Modo por módulo e por obra** (`integracao_obra.gravacao_carreteiro`, `gravacao_parte_diaria`; mudados por
  `siga_gravacao_definir` com o módulo): desligada, simulacao (confere e calcula contra o SIGA de verdade, guarda
  as linhas, não grava) ou ligada. Cada módulo nasce desligado, mesmo em obra com a Produção ligada.
- **Carreteiro de terceiros**: cabeçalho em `mvt_carreteiro` (chefe da obra na data, transferência, número e valor
  da ficha) e viagens em `mvt_carreteiro_rodoviario` ou `_urbana` (item de contrato, DT calculado e pago, valor
  por viagem), numa transação.
- **Número da ficha**: quem numera é o sistema (o app não tem campo para ele), em duas séries por obra e ano, que
  não se olham, como no SIGA: a do caminhão de terceiro é o maior `mvt_carreteiro.carreteiro_ficha` mais um; a da
  frota própria, o maior `mvt_mve.mve_ficha` (em linha não excluída) mais um. Cinco dígitos, com zeros à
  esquerda.
- **Volume travado**: serviço com `cdt_servico_executado.servico_executado_bloqueio_cubagem = 'S'` não tem volume
  digitado: o volume é a capacidade de carga do caminhão da ficha (`cdt_mve.mve_capacidade_carga`).
  `carreteiro_servicos` diz, em cada serviço, se ele trava o volume (`bloqueioCubagem`) e a capacidade do
  caminhão (`capacidadeCarga`, que `carreteiro_caminhoes` também traz); o app guarda isso com o serviço, para uso
  sem sinal, e mostra a quantidade preenchida e sem edição. Na conferência e no envio, do terceiro e da frota
  própria, o conector grava a capacidade, seja o que for que o app mandou (o registro do envio marca a viagem
  com `volumeTravado`). Caminhão sem capacidade no cadastro (vazia ou zero) não lança esse serviço: a viagem é
  recusada (`VIAGEM_INVALIDA`, campo `volume`), como no SIGA web, onde o campo fica travado em 0,00; a
  conferência do cabeçalho avisa antes.
- **Equipamento de carga** (opcional): a máquina que carregou o caminhão, que o SIGA web pergunta na ficha sem NF
  (`ficha_concreto = 'N'`), rodoviária ou urbana, de terceiro ou de frota própria. Vai em
  `carreteiro_rodoviario_mve_id` / `carreteiro_urbana_mve_id` (`equipamentoCargaId` de cada viagem); em branco
  fica `NULL`, e na ficha com NF é sempre `NULL`. A lista que o app oferece são os equipamentos da obra: os ativos
  que estão com um chefe de equipe do projeto (`cdt_mve.mve_chefe_equipe_id` entre os usuários do projeto em
  `sys_usuario_tem_projeto`), por prefixo; ela vem no pacote do Carreteiro (`equipamentos_carga`). O SIGA web
  oferece o cadastro inteiro (mais de 2.800 equipamentos), e o conector aceita no envio, como ele, qualquer
  equipamento ativo e não excluído: um equipamento transferido depois que o aparelho baixou a lista não derruba a
  ficha. O que não está ativo é recusado (`EQUIPAMENTO_CARGA_INVALIDO`, 422, com a viagem e o campo
  `equipamentoCarga`). No app, o campo aparece no padrão do dia, na viagem rápida, no formulário
  completo e ao repetir a última, só na ficha sem NF, com seletor em folha.
- **Campo opcional vazio vai `NULL`**, como o SIGA web grava: o DT fixo que não foi informado e, na ficha
  rodoviária com NF, a largura e o comprimento. A conta não muda (vazio vale zero). Na urbana o DT fixo é
  obrigatório e a largura e o comprimento continuam 0,00 (as colunas de lá não aceitam nulo).
- **Carreteiro de frota própria** (etapa G3; regras portadas em `_shared/monito/carreteiro-proprio.ts`, o que é
  nosso em `_shared/siga-frota-propria.ts`). O caminhão próprio (`mve_tp` diferente de `'C'`, com contrato de
  locação e de produção no mês: o "M+C" da Parte Diária) não tem ficha em `mvt_carreteiro`: as viagens são filhas
  da **linha do dia** em `mvt_mve`, que a Parte Diária grava. Quem decide é o cadastro do caminhão no SIGA.
  - `carreteiro_caminhoes` traz os caminhões de terceiro e os próprios do chefe (`proprio: true`);
    `carreteiro_servicos` e `carreteiro_precheck` valem para os dois (a conferência do próprio usa a lista "M+C"
    do chefe no mês e avisa se a parte diária do dia já foi lançada);
  - `carreteiro_enviar` com caminhão próprio: se existe linha do dia que sirva (da obra da ficha, do mesmo tipo,
    com serviço produtivo, sem viagens e sem medição gerada), as viagens são anexadas a ela numa transação, e a
    linha recebe o número da ficha (`mve_ficha`: o que ela já tiver ou o próximo da série da frota própria da
    obra no ano) e o tipo (`mve_ficha_concreto`). A resposta é a do Monito: `proprio`, `sigaMveId`,
    `numeroFicha`, `viagensInseridas`, `valorFicha`. A ficha não leva quilometragem e o app não digita o número;
  - se não há linha que sirva, **nada vai para o SIGA**: a ficha fica em `integracao_documento` com o estado
    `aguardando` (a ficha, a hora da captura e o usuário do SIGA de quem lançou) e a resposta é
    `{ ok, proprio, aguardandoParteDiaria: true, motivo }`. Para o app o envio terminou. No Monito essa espera
    ficava em arquivos;
  - a ficha que espera é tentada de novo: quando `parte_diaria_enviar_mve` grava a linha do dia do caminhão (na
    mesma requisição, sem derrubar a resposta), quando outra ficha do mesmo caminhão e dia entra, quando o
    apontador abre a lista do Carreteiro (`carreteiro_pendentes`) e na rodada de 10 minutos (`sincronizar` da
    função `siga`, depois da leitura da produção: cobre a linha lançada no SIGA web). Só com o Carreteiro da
    obra ligado. Quem anexa segura uma trava de sessão do MySQL (`GET_LOCK`, por caminhão e dia), no lugar do
    processo único do Monito;
  - a espera termina sem gravar em dois casos, e o registro passa a `recusado`, com o motivo em `resposta.error`:
    60 dias sem a parte diária do dia (`EXPIRADA`, a validade do Monito) ou recusa do SIGA na hora de anexar
    (medição do mês gerada, serviço sem contrato). Aparece no app ("O servidor não conseguiu gravar") e em
    Lançamentos no SIGA ("Não gravado"); as viagens precisam ser lançadas de novo;
  - simulação: confere e calcula, registra `simulado` e diz se a ficha entraria numa linha (`sigaMveId`) ou se
    ficaria esperando (`aguardariaParteDiaria`, `motivo`); nada é gravado e nada fica esperando;
  - reenvio: o mesmo id já enviado devolve a resposta guardada; as mesmas viagens já penduradas numa linha do dia
    são reconhecidas pelo conteúdo, com a gravação ligada.
- **Parte Diária** (ações `parte_diaria_*`, em `_shared/siga-parte-diaria.ts`; regras e SQL portados em
  `_shared/monito/parte-diaria-*.ts` e `siga-parte-diaria-db.ts`). As respostas são as das rotas do Monito, mais
  `ok` e, nas leituras, o `modo` do módulo:
  - leituras: `parte_diaria_mves` (equipamentos do chefe de quem lança no mês, com o tipo: `M` máquina ou
    veículo, `M+C` caminhão próprio, `E` pequeno porte), `parte_diaria_contexto` (tudo que o formulário precisa:
    contrato do mês, horímetro inicial, linhas do mês, dias bloqueados e os bloqueios), `parte_diaria_obras`,
    `parte_diaria_servicos`, `parte_diaria_equipes` e `parte_diaria_pacote` (tudo de uma vez, para uso sem sinal;
    o app pede a versão 2, descrita em "App sem internet");
  - máquina e veículo (`parte_diaria_enviar_mve`): as linhas do dia em `mvt_mve`, numa transação. Quem decide é o
    conector: o início (o horímetro sugerido, e cada linha começa onde a anterior terminou), o item de contrato
    de cada linha, o chefe, a transferência e o km real. A primeira linha do dia é a principal; com o dia já
    lançado, entram frações. Só o dia da captura e o anterior;
  - pequeno porte (`parte_diaria_enviar_epp`): um período em `mvt_equipamento_pequeno` e, na mesma transação, o
    valor e o QR de todos os períodos do mês recalculados;
  - **equipe em toda linha**: principal ou fração, a linha sem equipe é recusada (`CAMPOS_OBRIGATORIOS`, com a
    linha e o campo `equipe`). O SIGA web exige equipe em todas as linhas ao salvar a grade do mês: uma fração
    gravada sem equipe travaria lá o salvamento do mês inteiro do equipamento;
  - **chefe da linha**: o chefe do projeto da obra na data; se o projeto não tem chefe na data, o chefe do
    cadastro do equipamento (`cdt_mve.mve_chefe_equipe_id`), como o SIGA web grava. Só sem nenhum dos dois o
    lançamento é recusado (`OBRA_SEM_CHEFE`). Vale para a máquina, o veículo e o pequeno porte;
  - **item de contrato pelo projeto da obra, por linha**. Todo item de contrato é de um projeto
    (`cdt_contrato_item.contrato_item_projeto_id`), e o equipamento que trabalha em obras de projetos diferentes
    tem um item por projeto, com preços que podem ser diferentes. Entre os itens do equipamento ativos, não
    excluídos, do tipo do módulo e vigentes na data (`escolherItemDeContrato`, nas regras). A regra é a da área
    de equipamentos da empresa (2026-12-02): **o item do projeto da obra do lançamento; sem ele, o do projeto
    0.034 - NFT** (`PROJETO_CONTRATO_PADRAO = 52`, o preço padrão da empresa). As procedures com que o SIGA
    acerta o item das linhas também põem o projeto da obra primeiro, mas a da máquina cai em qualquer projeto da
    central de máquinas (`cdt_projeto.projeto_cmve = 'S'`, mais de dez) e a do pequeno porte não tem alternativa:
    - máquina e veículo, só entre os itens sem serviço ou com o serviço da linha. No grupo escolhido vem
      primeiro o item com o serviço da linha, depois o de início de vigência mais recente, depois o de maior
      número;
    - pequeno porte: o serviço não tira ninguém e, havendo mais de um no grupo, vale o de maior número. O item
      tem de ser o mesmo nas duas pontas do período;
    - um item só que sirva, é ele; nenhum do projeto da obra nem do 0.034, vale o de menor número entre os
      vigentes (o que era feito antes) e a resposta leva `avisos` dizendo que o contrato usado é de outro
      projeto (o app mostra na tela final);
    - com mais de um item vigente, o registro do envio guarda, em cada linha de `enviado.linhas`, `contrato`
      com o critério (`UNICO`, `PROJETO_DA_OBRA`, `PROJETO_PADRAO` ou `MENOR_ID`; os envios de antes de
      2026-12-02 podem trazer `PROJETO_CMVE` e `ALTERNATIVA_CMVE`, da regra anterior) e os candidatos (número,
      projeto, se é da central, serviço, vigência e preço): é por ele que a simulação é conferida;
    - `parte_diaria_contexto` continua trazendo o contrato "do mês" e "do dia" de antes de a obra ser escolhida
      (o de menor número) e passa a trazer `contratos`, os itens do mês com o projeto de cada um: a prévia do
      valor do pequeno porte no app usa o do projeto da obra escolhida;
  - escopo: a obra do InfraWork é ligada a um projeto do SIGA. As listas de obras só trazem as desse projeto e o
    envio com obra de outro é recusado (`PROJETO_NAO_AUTORIZADO`). Os equipamentos são os do chefe de quem lança
    (todos, para o administrador), como no SIGA;
  - simulação: confere tudo contra o SIGA e guarda as linhas que seriam gravadas (com o início encadeado, o km
    real e, no pequeno porte, o recálculo do mês feito em memória), sem inserir nem atualizar nada;
  - reenvio: o mesmo id devolve a resposta guardada; as mesmas linhas já gravadas (pelo Monito ou sem o registro
    ter ficado) são reconhecidas pelo conteúdo, com a gravação ligada;
  - as regras de tela têm cópia idêntica no app (`campo/src/features/parteDiariaSiga/parteDiariaRegras.ts`), com
    teste que compara as duas.
- **Viagens que viram produção**: o serviço do carreteiro ligado, na aba Serviços do vínculo, a um serviço do
  orçamento parametrizado como "lançado por viagens" alimenta a produção da obra (origem `viagens`): a soma dos
  volumes do dia vezes o fator. A fonte é o SIGA, lido a cada 10 minutos (`siga_aplicar_viagens`): entram as
  fichas do nosso app, do Monito e do SIGA web, e a ficha excluída lá sai daqui. O "Viagens" do InfraWork não
  aparece em obra do SIGA.
- **No app** (`campo/src/features/carreteiroSiga/`, `routes/carreteiro-siga/`): em obra do SIGA o cartão Carreteiro
  entra no lugar de Viagens. Lista, ficha, viagens (padrão do dia, viagem rápida, repetir última) e revisão, com
  rascunho automático, fila local e as listas do SIGA guardadas para uso sem sinal. Recusa corrigível reabre a
  ficha no campo; recusa que o administrador resolve (módulo desligado, usuário sem vínculo; no SIGA, apoio sem
  chefe ou falta da permissão da tela) deixa reenviar a mesma ficha. O caminhão da frota própria vem marcado; a ficha que o servidor guardou aparece como "Aguardando a
  Parte Diária", com o que falta, e sai da lista quando entra. Em serviço que trava o volume, a quantidade aparece
  preenchida com a capacidade do caminhão e sem edição, com a frase que diz por quê (no padrão do dia, na viagem
  rápida, no formulário completo e ao repetir a última); trocar para um serviço sem a marca devolve o campo. Na
  Parte Diária, a equipe é obrigatória em toda linha, e a linha do caminhão com viagens avisa que a ficha é
  lançada no Carreteiro.
- **No web**: uma linha por módulo na seção Gravação no SIGA, o selo Carreteiro na aba Serviços (com "Vira
  produção" ou "Não vira produção") e a consulta Acompanhamento › Lançamentos no SIGA.
- Roteiros de teste contra a cópia local: `scripts/siga-local/` (o perfil na entrada e na conferência, a
  produção, o Carreteiro, a Parte Diária, a frota própria, os pacotes para uso sem sinal e o app sem rede de
  ponta a ponta).

### App sem internet: a memória persistente

O apontador entra uma vez com rede e, sem abrir tela nenhuma, o aparelho passa a ter o que precisa para lançar
tudo sem sinal, hoje, amanhã e na virada do mês. Código em `campo/src/core/offline/` (o cabeçalho de `pacotes.ts`
descreve o desenho).

- **O que é baixado**: para cada obra liberada, o catálogo geral (Produção, Viagens e Fotos, que já era baixado);
  para obra do SIGA com o módulo em simulação ou ligado, um **pacote por módulo, numa chamada** à `siga-campo`:
  - `carreteiro_pacote { dt? }` (`_shared/siga-carreteiro-pacote.ts`): obras do projeto, locais de carga e
    destinos, o chefe e os caminhões de cada obra, os itens de contrato de cada caminhão com a vigência (numa
    janela da véspera a 62 dias à frente; preço, garantia, a marca de volume travado e a capacidade), a medição
    gerada, a última transferência, as permissões de quem lança e os equipamentos de carga. O aparelho monta com
    isso, para a data da ficha, o que `carreteiro_caminhoes` e `carreteiro_servicos` respondem;
  - `parte_diaria_pacote { dt?, versao: 2 }` (`_shared/siga-parte-diaria-pacote.ts`): as listas de antes e, para
    cada equipamento, o **detalhe** que deixa lançar qualquer um sem sinal (dia novo, frações, período de pequeno
    porte): contratos do mês da véspera ao fim do mês seguinte, as transferências, a base do horímetro, as linhas
    recentes, os períodos do mês; mais a sessão de cada módulo (perfil e permissões), as configurações e os
    chefes do projeto. O aparelho monta o contexto (`contextoLocal.ts`) com as regras que são cópia idêntica das
    do servidor. Sem `versao`, a resposta é a antiga (versões do app já instaladas).
  As conferências de perfil e de permissão são as mesmas das leituras; nenhuma foi afrouxada.
- **Quando**: ao entrar, ao abrir o app com rede, quando a rede volta e no ciclo de sincronização, só o que
  venceu: Parte Diária da obra atual a cada 30 minutos (2 horas se o pacote passa de 400 KB), Carreteiro da obra
  atual a cada 4 horas, as outras obras a cada 12 horas; virou o dia, renova na primeira oportunidade; abrir o
  módulo renova o que tem mais de 15 minutos; "Atualizar agora" renova na hora. Falha de rede é repetida com
  espera crescente (1, 5, 15, 30 e 60 minutos) e recusa do servidor, a cada 30 minutos. Módulo desligado não é
  baixado.
- **Onde fica**: no IndexedDB do aparelho (`pacote_siga`, em partes, e `pacote_estado`, com a data a que o pacote
  se refere, quando foi baixado e o tamanho), sem validade e sem data na chave. Só sai quando chega um pacote
  mais novo (troca numa transação), na saída do usuário, quando a obra deixa de estar liberada ou o módulo é
  desligado. O app pede armazenamento persistente ao navegador e mostra se foi concedido.
- **Sem rede**: as telas leem sempre do aparelho, para qualquer data permitida (hoje e ontem), e dizem de quando
  são as listas quando não são de hoje. O que depende do dia é estimado pelo retrato guardado mais a fila do
  próprio aparelho. `carreteiro_precheck` e `parte_diaria_contexto` são conferências de melhor esforço (8
  segundos); o servidor confere tudo no envio. Sem rede nenhuma chamada é tentada: o lançamento vai direto para
  a fila (o token de acesso vence em uma hora, e a renovação sem rota segurava o "Salvando…").
- **Quando a rede volta**: as filas sobem sozinhas; a gravação aceita é incorporada ao pacote guardado (a próxima
  linha parte do término gravado) e os pacotes vencidos são baixados de novo.
- **Tela inicial**: "Funciona sem sinal · dados de …" só com tudo que os cartões da obra precisam guardado;
  "Baixando…" com o andamento; "Ainda não funciona sem sinal: falta baixar …". Tocar abre "Dados no aparelho"
  (por obra e módulo, a data e a hora, o tamanho, o armazenamento e "Atualizar agora").
- **Quem vê a empresa inteira** (administrador do SIGA): a lista do pacote traz só os equipamentos com obra a
  lançar no projeto ligado e conta os outros (`foraDoProjeto`); o detalhe tem teto de 600 equipamentos, os de
  mais lançamentos primeiro (`detalhesCortados`). Medido na cópia local com 1.200 equipamentos a mais: 847 KB
  (25 KB comprimido), 4 segundos. O pacote do apontador da obra de teste tem 16 KB, e o do Carreteiro, 5 KB.
- **Limites conhecidos**: mais de um mês sem rede nenhuma passa da janela de contratos; o aparelho diz que as
  listas não cobrem a data e pede para atualizar. Na publicação, a função vai antes do app (o app novo, com a
  função antiga, baixa só as listas e fica sem o detalhe por equipamento).
- **Roteiros**: `scripts/siga-local/pacotes-teste.mjs` (o que o aparelho monta é igual ao que o servidor
  responde, e a medida de escala) e `scripts/siga-local/campo-sem-rede.mjs` (o app sem rede de ponta a ponta, no
  build com o service worker).

Regras que valem sempre:

- **O SIGA é a verdade.** Em conflito, vale o que está lá.
- **A escrita segue o SIGA web**, e o Monito onde os dois fazem igual: no que o Monito divergia (o perfil de quem
  lança; o encarregado, a prioridade e o material da produção; no Carreteiro, o volume travado e o campo vazio
  gravado `NULL`; na Parte Diária, o item de contrato pelo projeto da obra, a equipe em toda linha e o chefe do
  cadastro do equipamento), vale o SIGA web. O número da ficha é a exceção combinada: no SIGA web ele é digitado
  (é o do bloco de papel) e aqui é o sistema que numera. O conector só inclui e altera
  linhas de `pnj_controle_producao`, nunca apaga e nunca toca em cadastro. Não há base de homologação do SIGA: a gravação é provada numa cópia local e, em
  produção, em simulação e depois numa obra piloto.
- **De-para obrigatório.** Para gravar é preciso o código do SIGA do serviço, da equipe, do encarregado e do
  local.

### Função `siga`

`POST /functions/v1/siga`, com `acao`:

- `conectar` (`host`, `porta`, `banco`, `usuario`, `senha`): god ou adm. Testa a conexão, confere que o banco tem
  `pnj_controle_producao` e guarda a credencial no Vault. Endereço de rede interna é recusado.
- `desconectar`: apaga a credencial.
- `projetos`, `cadastros`, `sincronizar` (com `obra_id`): quem planeja a obra. Lista os projetos, os cadastros do
  projeto (com quantos lançamentos usam cada um) e lê a produção agora. Sem `obra_id` e com a chave de serviço
  (o `pg_cron`, a cada 10 minutos), `sincronizar` percorre todas as obras vinculadas. Depois da leitura de cada
  obra, tenta gravar as fichas de carreteiro de frota própria que esperam a parte diária; o resumo da obra traz
  `frota_propria` (`anexadas`, `aguardando`, `recusadas`, `erros`) e a resposta da rodada, a soma. Uma falha
  aqui não desfaz a leitura.
- `enviar` (com `obra_id`): quem lança na obra. Processa a fila de saída da obra agora. Com a chave de serviço
  (o aviso da fila), envia o que está pendente em todas as empresas.
- `usuarios`, `vincular_usuario` (`user_id`, `externo_id` ou nulo para desfazer): god ou adm. O nome e o login
  gravados são os lidos do SIGA, não os que vêm da tela.
- `diagnostico`: só o god. Lê, sem gravar nada, as tabelas `pnj_*` e `cdt_*`, as colunas, as chaves estrangeiras,
  os gatilhos, as permissões do usuário e como as últimas linhas estão preenchidas. O resultado fica em
  `integracao_execucao.resumo` e pode ser baixado na tela.

A empresa precisa ter a capacidade `integracao_siga`. No ambiente local, o MySQL de teste fica na rede do Docker
(`SIGA_PERMITIR_REDE_LOCAL=1` libera endereços internos, se for preciso).

## Sistema de diário de obra (diariodeobra.app)

O diário de obra (relatório diário, "RDO"; migração 0084) é do InfraWork e vale para todas as empresas: montado a
partir dos lançamentos e das fotos do dia, aprovado por quem planeja a obra e impresso em PDF pelo web. A empresa com
a capacidade `diario_obra` pode, além disso, gravar o diário aprovado no sistema externo de diário de obra que ela
já usa. Só a função `diario-obra` fala com ele, pela mesma API que o app web de lá usa (`https://api.diariodeobra.app/v2`,
cabeçalhos `token` e `App-Iss: app-web`; as fotos sobem em `https://upload.diariodeobra.app/v2`).

| Parte | O que é |
|---|---|
| Credencial | O e-mail e a senha da conta de lá (como a FleetHub), testados com o login antes de gravar e guardados no Vault por `integracao_gravar` (integração do tipo `diario_obra`). A `config` guarda o e-mail e as empresas que a conta acessa; a senha não sai do Vault. Cada chamada entra de novo (a sessão não é guardada) |
| Vínculo | `diario_obra_vinculo` (0088): a obra daqui ↔ a empresa e a obra em andamento de lá (gravado só pela função, que confere a obra lá); uma obra de lá só fica ligada a uma obra daqui |
| Prévia | O relatório do dia como vai lá (`_shared/diario-app.ts`, lógica pura testada no vitest): horário de trabalho, clima por período (Claro, Nublado ou Chuvoso; Praticável ou Impraticável), mão de obra e equipamentos ligados ao cadastro de lá pela descrição, atividades (as demandas atendidas como Concluída), ocorrências e comentários por parágrafo e as fotos com legenda. Diz o que falta no cadastro de lá, o relatório que já existe lá no dia e as seções que o modelo de relatório da obra de lá não tem. No web: Acompanhamento › Conserva › Diário, aba Envio ao diário |
| Gravação | Cria o relatório do dia lá (no modelo principal da obra de lá), o que falta no cadastro, as atividades, as ocorrências, os comentários e as fotos, e salva no relatório o horário, o clima, a mão de obra e os equipamentos. O que foi criado fica em `obra_diario.externo.itens`: reenviar troca esses itens no mesmo relatório (sem duplicar) e sobe só as fotos novas. Falha no meio deixa gravado o que já foi e o reenvio completa |
| Histórico | Cada diagnóstico e cada envio em `integracao_execucao` (ação `diagnostico` ou `envio`, com as chamadas feitas lá); a última tentativa também fica em `obra_diario.externo.ultima_tentativa` |

### Função `diario-obra`

`POST /functions/v1/diario-obra`, com `acao`:

- `conectar` (`email`, `senha`), `desconectar`, `diagnostico`: god ou adm da empresa (o god informa `empresa_id`). O
  diagnóstico entra e lê as empresas, as obras, os cadastros e o desenho (chaves e tipos, sem os valores) de um
  relatório que já existe lá.
- `status` (com `obra_id`, quem planeja a obra; sem ela, god ou adm): habilitada, conectada, o servidor, a conta
  (e-mail e empresas), o vínculo da obra e as últimas execuções. Responde sem a capacidade.
- Quem planeja a obra: `empresas`; `obras` (`externo_empresa_id` opcional); `vincular` (`externo_empresa_id`,
  `externo_obra_id`); `desvincular`; `relatorios` (`limite`, `ordem` asc ou desc, `relatorio_id`); `previa` (`data`
  ou `diario_id`; do diário salvo ou, sem ele, da proposta dos lançamentos); `enviar` (`diario_id` ou `data`;
  `aprovar: true` salva a proposta, se o dia não tem diário, e aprova antes, com a sessão de quem pediu; o dia que
  já tem relatório lá feito por outro caminho responde 409 `RELATORIO_EXISTENTE` e `existente: 'usar'` completa
  esse relatório, `'novo'` cria outro no dia).
- Erros com `codigo`: `LOGIN_RECUSADO` (400), `SESSAO_RECUSADA`, `RELATORIO_EXISTENTE` (409), `SEM_MODELO`,
  `NAO_ENCONTRADO` (404), `LIMITE` (429), `SEM_CONEXAO` e `ERRO_EXTERNO` (502), `FOTO`, `DIARIO`.
- A URL base vem de `DIARIO_OBRA_API_URL` (padrão `https://api.diariodeobra.app/v2/`) e a das fotos de
  `DIARIO_OBRA_UPLOAD_URL` (sem ela, a da API quando a da API foi trocada; senão `https://upload.diariodeobra.app/v2/`).
  No ambiente local, `DIARIO_OBRA_API_URL=http://host.docker.internal:5598/` e
  `node scripts/diario-local/api-falsa.mjs 5598` (conta `diario@teste.local`, senha `Senha-diario-1`; duas empresas,
  três obras, cadastros e três relatórios); o `scripts/e2e-local.mjs` (seção 17) sobe a API falsa sozinho e não chama
  o conector se a função apontar para outro servidor.
