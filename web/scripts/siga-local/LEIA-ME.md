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
   produção (1006), que é o que o põe na lista do Carreteiro como frota própria. Os usuários são o chefe de equipe
   (2, com os projetos 174 e 999) e o apoio dele (1, o `apontador01`), os dois com a permissão de inserir nas três
   telas; a obra urbana tem outro chefe administrativo, que não é o chefe de equipe. Pode ser aplicado de novo:
   repõe os cadastros de teste e não apaga lançamento.
   `docker exec -i sigateste mysql -uroot -p<senha> siga < scripts/siga-local/mvt-local.sql`
4. `node scripts/siga-local/login-falso.mjs 5599`: a tela de login de mentira do SIGA (senha `senha-certa`).
5. Uma obra local ligada ao projeto do SIGA de teste, com o usuário `apontador01` entrando pelo SIGA.

## Roteiros

| Roteiro | O que prova |
|---|---|
| `node scripts/siga-local/perfil-teste.mjs <obra>` | O perfil do usuário no SIGA, na entrada (`siga-login`) e na conferência da rodada automática: o apoio recebe as obras do chefe, o chefe as dos projetos dele, o administrador todas; apoio sem chefe, chefe sem projeto, perfil que o SIGA não usa, usuário sem empresa ou em duas entram e não recebem obra; o nome vai sem espaço repetido. Muda o cadastro dos usuários 1 e 2 e o repõe |
| `node scripts/siga-local/producao-teste.mjs <obra>` | Gravação da produção: o encarregado da equipe no projeto, a prioridade do serviço no projeto e o material do serviço, em simulação e gravados em `pnj_controle_producao`, na inclusão, na alteração e no lançamento que nasceu no SIGA (só muda o que foi alterado); o perfil de quem lança conferido de novo antes de gravar. Pede a obra com o de-para feito; cria um engenheiro de teste e apaga o que criou |
| `node scripts/siga-local/carreteiro-teste.mjs <obra>` | Carreteiro de terceiros: catálogos (a lista de caminhões traz também o próprio, marcado), conferência, modo desligado, simulação, gravação com os cálculos do SIGA, numeração da ficha, reenvio sem duplicar, ficha urbana e cada recusa. A ficha do caminhão próprio só é conferida como aceita e esperando. Quem pode lançar: apoio sem chefe recusado, obras só dos projetos do chefe, permissão do formulário (em plano ativo) e administrador temporário (transferência 2, sem prazo retroativo) |
| `node scripts/siga-local/viagens-producao-teste.mjs <obra>` | As viagens do SIGA de um serviço marcado como "lançado por viagens" viram produção (roda depois do anterior) |
| `node scripts/siga-local/parte-diaria-teste.mjs <obra>` | Parte Diária: equipamentos do chefe por tipo, obras só do projeto ligado, serviços, equipes, pacote para uso sem sinal, contexto (horímetro inicial, bloqueios), modo desligado, simulação (calcula e registra sem gravar), gravação em `mvt_mve` com as colunas conferidas (início encadeado, km real, chefe, transferência, contrato, quem lançou), frações, caminhão próprio com a ficha, medição por produção, pequeno porte com o recálculo do mês, reenvio pelo id e pelo conteúdo sem duplicar e cada recusa com o seu código; apoio sem chefe, a permissão do formulário da MVE (só com Editar, lança) e o administrador temporário da MVE, que vale só nesse módulo. Para se os equipamentos de teste já tiverem lançamento no mês e, no fim, apaga só o que criou |
| `node scripts/siga-local/frota-propria-teste.mjs <obra>` | Carreteiro de frota própria: o caminhão próprio na lista, a ficha que chega antes da parte diária (aceita, guardada como `aguardando`, nada no SIGA), a parte diária do mesmo caminhão que faz a ficha entrar sozinha (viagens com o pai `mvt_mve`, colunas e cálculos conferidos, número da ficha na linha), a ficha com a linha já lançada, a rodada automática (ação `sincronizar` da função `siga`, com a chave de serviço do stack local, lida do runtime das funções), a simulação, o reenvio pelo id e pelo conteúdo, dois envios ao mesmo tempo, ficha urbana, cada recusa com o seu código e a espera que termina sem gravar (60 dias, ou medição gerada). Para se o CB-10 já tiver lançamento no mês ou ficha esperando e, no fim, apaga só o que criou |
| `node scripts/siga-local/campo-carreteiro.mjs <obra> <simulacao\|ligada\|reenvio> <pasta>` | O app de campo de ponta a ponta, no navegador: entra com o usuário do SIGA, lança a ficha e confere o que ficou no InfraWork e no SIGA. Pede o app no ar (`npm run dev -- --port 5183` em `campo/`, com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do stack local) |
| `node scripts/siga-local/campo-frota-propria.mjs <obra> <pasta>` | O dia de um caminhão próprio no app de campo, de ponta a ponta, no navegador: a ficha do CB-10 pelo Carreteiro fica "Aguardando a Parte Diária"; a Parte Diária do CB-10 é lançada pelo app; as viagens entram no SIGA, na linha do dia, e a ficha sai das que esperam. Pede o app no ar, como o anterior. Apaga no fim o que gravou |
| `node scripts/siga-local/campo-parte-diaria.mjs <obra> <simulacao\|ligada> <pasta>` | A Parte Diária no app de campo de ponta a ponta, no navegador: a linha do dia de uma máquina e o período de um equipamento de pequeno porte, com o que ficou no InfraWork e no SIGA. Pede o app no ar, como o anterior |

Ordem: `viagens-producao-teste.mjs` roda depois de `carreteiro-teste.mjs` (usa as fichas que ele deixa) e conta todas as
viagens do projeto, então os roteiros de frota própria não podem deixar viagem para trás (eles apagam o que criam).
Os roteiros que mudam o cadastro do SIGA de teste (perfil, chefe do apoio, projetos do chefe, permissões) o repõem
no fim; se um deles for interrompido no meio, reaplique o `mvt-local.sql`.

`mvt-local.sql` tem a estrutura das tabelas `mvt_*` tirada dos documentos do Monito e conferida com a leitura da
estrutura real de 29/11/2026 (ver `docs/siga/MAPEAMENTO.md`): as colunas que o conector usa e as listas de valores
são as de produção. `cdt_grupo`, `cdt_forma_remuneracao` e as tabelas de permissão têm só as colunas que as
consultas usam. A cópia é MySQL 8 sem chaves estrangeiras; produção é 5.7 com elas.
