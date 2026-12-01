# Testes do conector do SIGA contra uma cópia local

O SIGA não tem base de homologação. Antes de qualquer gravação em produção, o conector é provado numa cópia local
em MySQL, com as mesmas tabelas. Estes roteiros só rodam contra o stack local (`127.0.0.1`).

## O que é preciso

1. O stack local do Supabase no ar, com as funções servidas e a variável
   `SIGA_LOGIN_URL=http://host.docker.internal:5599/action/action.php` (arquivo passado em `functions serve --env-file`).
2. Um MySQL de teste na rede do Docker do stack (container `sigateste`, banco `siga`), com a estrutura lida do SIGA
   pelo diagnóstico e os lançamentos de um projeto.
3. `mvt-local.sql` aplicado nesse banco: cria as tabelas do Carreteiro e da Parte Diária e os dados de teste
   (um chefe, um apoio, caminhões com e sem contrato, locais de carga e destinos; para a Parte Diária, máquinas
   por horímetro, o caminhão próprio, um equipamento de pequeno porte, serviços, equipes e as permissões de
   método, com os números de produção). O caminhão próprio é o CB-10 (601): contrato de locação (1005) e de
   produção (1006), que é o que o põe na lista do Carreteiro como frota própria. Para o volume travado, o serviço
   904 (Transporte de cascalho) tem a marca de cubagem travada, o CT-01 tem capacidade de 14,00, o CB-10 de 12,00
   e o CT-02 fica sem capacidade. Para o item de contrato por projeto, há equipamentos com itens de projetos
   diferentes na mesma data (706 ES-16, 707 ES-17, 708 ES-18 e o pequeno porte 802 PV-31), e o projeto 52 é da
   central de máquinas (`projeto_cmve = 'S'`). Os usuários são o chefe de equipe
   (2, com os projetos 174 e 999) e o apoio dele (1, o `apontador01`), os dois com a permissão de inserir nas três
   telas; a obra urbana tem outro chefe administrativo, que não é o chefe de equipe. Pode ser aplicado de novo:
   repõe os cadastros de teste e não apaga lançamento.
   `docker exec -i sigateste mysql -uroot -p<senha> siga < scripts/siga-local/mvt-local.sql`
4. `node scripts/siga-local/login-falso.mjs 5599`: a tela de login de mentira do SIGA (senha `senha-certa`).
5. Uma obra local ligada ao projeto do SIGA de teste, com o usuário `apontador01` entrando pelo SIGA.
6. Para a conserva, `conserva-175.sql` aplicado na cópia: o projeto 175 (6.509 - CON) como no dump de produção, com
   os trechos BR-452 (327) e BR-060 (328), os serviços da conserva (roçada manual 398 e mecanizada 399 em m2, reparo
   superficial 393 em m2 com CBUQ, reparo profundo 801 em m3, recuperação de drenagem 838 em m e cerca a cerca 874
   em m2; os dois últimos já ligados ao projeto, como o usuário vai fazer lá) e as equipes Manual 01 (140), Manual
   02 (141) e Mec 01 (143). Pode ser aplicado de novo; o `conserva-siga.mjs` o aplica no começo.
   `docker exec -i sigateste mysql -uroot -p<senha> --default-character-set=utf8mb4 siga < scripts/siga-local/conserva-175.sql`

## Roteiros

| Roteiro | O que prova |
|---|---|
| `node scripts/siga-local/perfil-teste.mjs <obra>` | O perfil do usuário no SIGA, na entrada (`siga-login`) e na conferência da rodada automática: o apoio recebe as obras do chefe, o chefe as dos projetos dele, o administrador todas; apoio sem chefe, chefe sem projeto, perfil que o SIGA não usa, usuário sem empresa ou em duas entram e não recebem obra; o nome vai sem espaço repetido. Muda o cadastro dos usuários 1 e 2 e o repõe |
| `node scripts/siga-local/producao-teste.mjs <obra>` | Gravação da produção: o encarregado da equipe no projeto, a prioridade do serviço no projeto e o material do serviço, em simulação e gravados em `pnj_controle_producao`, na inclusão, na alteração e no lançamento que nasceu no SIGA (só muda o que foi alterado); o perfil de quem lança conferido de novo antes de gravar. Pede a obra com o de-para feito; cria um engenheiro de teste e apaga o que criou |
| `node scripts/siga-local/carreteiro-teste.mjs <obra>` | Carreteiro de terceiros: catálogos (a lista de caminhões traz também o próprio, marcado; os rótulos das siglas de origem e de destino; a marca de volume travado de cada serviço e a capacidade do caminhão), conferência, modo desligado, simulação, gravação com os cálculos do SIGA, numeração da ficha (a série dos terceiros, com a frota própria da obra em outra faixa), volume travado na capacidade do caminhão (e a recusa do caminhão sem capacidade), DT fixo, largura e comprimento vazios gravados `NULL`, reenvio sem duplicar, ficha urbana e cada recusa. A ficha do caminhão próprio só é conferida como aceita e esperando. Quem pode lançar: apoio sem chefe recusado, obras só dos projetos do chefe, permissão do formulário (em plano ativo) e administrador temporário (transferência 2, sem prazo retroativo). O pacote para uso sem sinal (`carreteiro_pacote`: igual às leituras, com a vigência dos contratos numa janela à frente e os equipamentos de carga, e as mesmas recusas de perfil) e o equipamento de carga da viagem (a coluna `carreteiro_rodoviario_mve_id` / `carreteiro_urbana_mve_id`, `NULL` em branco e na ficha com NF, e a recusa do equipamento inativo ou inexistente) |
| `node scripts/siga-local/viagens-producao-teste.mjs <obra>` | As viagens do SIGA de um serviço marcado como "lançado por viagens" viram produção (roda depois do anterior) |
| `node scripts/siga-local/conserva-siga.mjs` | A conserva no SIGA (projeto 175), numa obra de conserva que o roteiro monta na empresa da cópia da 6.508 e apaga no fim: a medida do de-para conferida contra a forma de medir (e o aviso de unidade); o número que vai (área, volume, comprimento ou a quantidade), a chuva, a estaca como o app antigo (só a inicial na contagem num ponto) e o resumo no começo da observação, em simulação e gravados; duas leituras sem duplicar o resumo nem mexer nas medidas; a quantidade mudada no SIGA web, que fica marcada (`divergente_siga`); a largura mudada aqui, que reenvia e tira a marca; o histórico anterior à data de corte, que não vai ao SIGA em nenhum modo; e a observação do lançamento do SIGA web, que chega inteira. Pede o projeto 175 livre no InfraWork local |
| `node scripts/siga-local/parte-diaria-teste.mjs <obra>` | Parte Diária: equipamentos do chefe por tipo, obras só do projeto ligado, serviços, equipes, pacote para uso sem sinal, contexto (horímetro inicial, bloqueios), modo desligado, simulação (calcula e registra sem gravar), gravação em `mvt_mve` com as colunas conferidas (início encadeado, km real, chefe, transferência, contrato, quem lançou), frações, a equipe obrigatória em toda linha, caminhão próprio com a ficha, medição por produção, pequeno porte com o recálculo do mês, reenvio pelo id e pelo conteúdo sem duplicar e cada recusa com o seu código; o item de contrato de cada linha pelo projeto da obra (projeto da obra, central de máquinas, serviço da linha, nenhum que sirva com o aviso, e os candidatos no registro do envio), também no pequeno porte, e o chefe do cadastro do equipamento quando o projeto não tem chefe na data; apoio sem chefe, a permissão do formulário da MVE (só com Editar, lança) e o administrador temporário da MVE, que vale só nesse módulo. O pacote completo para uso sem sinal (versão 2) e, em quatro estados do roteiro (antes de lançar, com as linhas gravadas, com o projeto sem chefe e como administrador temporário), que o contexto montado no aparelho com o pacote é igual ao do servidor, em cada equipamento, hoje e ontem. Para se os equipamentos de teste já tiverem lançamento no mês e, no fim, apaga só o que criou |
| `node scripts/siga-local/frota-propria-teste.mjs <obra>` | Carreteiro de frota própria: o caminhão próprio na lista, a ficha que chega antes da parte diária (aceita, guardada como `aguardando`, nada no SIGA), a parte diária do mesmo caminhão que faz a ficha entrar sozinha (viagens com o pai `mvt_mve`, colunas e cálculos conferidos, número da ficha na linha, pela série da frota própria, com os terceiros da obra em outra faixa), o volume travado na capacidade do caminhão, a ficha com a linha já lançada, a rodada automática (ação `sincronizar` da função `siga`, com a chave de serviço do stack local, lida do runtime das funções), a simulação, o reenvio pelo id e pelo conteúdo, dois envios ao mesmo tempo, ficha urbana, cada recusa com o seu código e a espera que termina sem gravar (60 dias, ou medição gerada). Para se o CB-10 já tiver lançamento no mês ou ficha esperando e, no fim, apaga só o que criou |
| `node scripts/siga-local/campo-carreteiro.mjs <obra> <simulacao\|ligada\|reenvio\|travado> <pasta>` | O app de campo de ponta a ponta, no navegador: entra com o usuário do SIGA, lança a ficha e confere o que ficou no InfraWork e no SIGA. O cenário `travado` usa o serviço que trava a quantidade na capacidade do caminhão: padrão do dia, viagem rápida, formulário completo e repetir a última. Pede o app no ar (`npm run dev -- --port 5183` em `campo/`, com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do stack local) |
| `node scripts/siga-local/campo-frota-propria.mjs <obra> <pasta>` | O dia de um caminhão próprio no app de campo, de ponta a ponta, no navegador: a ficha do CB-10 pelo Carreteiro fica "Aguardando a Parte Diária"; a Parte Diária do CB-10 é lançada pelo app; as viagens entram no SIGA, na linha do dia, e a ficha sai das que esperam. Pede o app no ar, como o anterior. Apaga no fim o que gravou |
| `node scripts/siga-local/campo-parte-diaria.mjs <obra> <simulacao\|ligada> <pasta>` | A Parte Diária no app de campo de ponta a ponta, no navegador: a linha do dia de uma máquina (com a fração que não entra sem equipe) e o período de um equipamento de pequeno porte, com o que ficou no InfraWork e no SIGA. Pede o app no ar, como o anterior |
| `node scripts/siga-local/pacotes-teste.mjs <obra> [equipamentos de mentira]` | Os pacotes para uso sem sinal: o que o aparelho monta com eles (o código do app, empacotado na hora por `regras-do-app.mjs`) é igual ao que o servidor responde em `carreteiro_caminhoes`, `carreteiro_servicos` e `parte_diaria_contexto`, para hoje, para ontem, com o pacote baixado na véspera e em estados montados (transferência de hoje com horímetro, contrato que acabou ontem, linha de ontem de outro chefe). E a escala: o administrador do SIGA, com 1.200 equipamentos de mentira (tamanho, tempo, a lista só com quem tem obra no projeto, o teto do detalhe). Não grava lançamento e repõe o cadastro |
| `node scripts/siga-local/campo-sem-rede.mjs <obra> <pasta> [hoje,amanha,mes,sem-siga]` | O app sem internet, de ponta a ponta, no **build de produção com o service worker** (`vite build` com as variáveis do stack local e `vite preview` na 5184; `E2E_CAMPO_URL` muda o endereço). Entra com rede, espera a tela inicial dizer "Funciona sem sinal" (uma chamada à função por módulo), não abre módulo nenhum, corta a rede e monta até a fila de envio uma sessão de produção, uma ficha do Carreteiro com equipamento de carga e uma parte diária (máquina e pequeno porte); a rede volta, as filas sobem e o que ficou no InfraWork e no SIGA local é conferido. O mesmo com o relógio do aparelho um dia e um mês adiante (até a fila; no dia seguinte a rede volta e as listas se renovam sozinhas). E a obra que não é do SIGA (a de demonstração, com o usuário local): Produção, Viagens e Fotos chegam à fila sem rede, no dia seguinte. Guarda as capturas da tela inicial (baixando, pronta, sem rede) e de "Dados no aparelho". Apaga o que gravou e devolve o modo dos módulos |

O `campo-carreteiro.mjs` também confere o campo "Equipamento de carga" (some na ficha com NF; no cenário
`ligada`, o escolhido vai para a coluna do SIGA).

Ordem: `viagens-producao-teste.mjs` roda depois de `carreteiro-teste.mjs` (usa as fichas que ele deixa) e conta todas as
viagens do projeto, então os roteiros de frota própria não podem deixar viagem para trás (eles apagam o que criam).
Os roteiros que mudam o cadastro do SIGA de teste (perfil, chefe do apoio, projetos do chefe, permissões) o repõem
no fim; se um deles for interrompido no meio, reaplique o `mvt-local.sql`.

`mvt-local.sql` tem a estrutura das tabelas `mvt_*` tirada dos documentos do Monito e conferida com a leitura da
estrutura real de 29/11/2026 (ver `docs/siga/MAPEAMENTO.md`): as colunas que o conector usa e as listas de valores
são as de produção. As colunas que aceitam `NULL` em produção (DT fixo, largura e comprimento da viagem rodoviária,
o projeto do item de contrato) aceitam aqui também. `cdt_grupo`, `cdt_forma_remuneracao` e as tabelas de permissão têm só as colunas que as
consultas usam. A cópia é MySQL 8 sem chaves estrangeiras; produção é 5.7 com elas.
