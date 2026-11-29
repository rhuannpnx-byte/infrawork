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
   método). Pode ser aplicado de novo: repõe os cadastros de teste e não apaga lançamento.
   `docker exec -i sigateste mysql -uroot -p<senha> siga < scripts/siga-local/mvt-local.sql`
4. `node scripts/siga-local/login-falso.mjs 5599`: a tela de login de mentira do SIGA (senha `senha-certa`).
5. Uma obra local ligada ao projeto do SIGA de teste, com o usuário `apontador01` entrando pelo SIGA.

## Roteiros

| Roteiro | O que prova |
|---|---|
| `node scripts/siga-local/carreteiro-teste.mjs <obra>` | Carreteiro de terceiros: catálogos, conferência, modo desligado, simulação, gravação com os cálculos do SIGA, numeração da ficha, reenvio sem duplicar, ficha urbana e cada recusa |
| `node scripts/siga-local/viagens-producao-teste.mjs <obra>` | As viagens do SIGA de um serviço marcado como "lançado por viagens" viram produção (roda depois do anterior) |
| `node scripts/siga-local/parte-diaria-teste.mjs <obra>` | Parte Diária: equipamentos do chefe por tipo, obras só do projeto ligado, serviços, equipes, pacote para uso sem sinal, contexto (horímetro inicial, bloqueios), modo desligado, simulação (calcula e registra sem gravar), gravação em `mvt_mve` com as colunas conferidas (início encadeado, km real, chefe, transferência, contrato, quem lançou), frações, caminhão próprio com a ficha, medição por produção, pequeno porte com o recálculo do mês, reenvio pelo id e pelo conteúdo sem duplicar e cada recusa com o seu código. Para se os equipamentos de teste já tiverem lançamento no mês e, no fim, apaga só o que criou |
| `node scripts/siga-local/campo-carreteiro.mjs <obra> <simulacao\|ligada\|reenvio> <pasta>` | O app de campo de ponta a ponta, no navegador: entra com o usuário do SIGA, lança a ficha e confere o que ficou no InfraWork e no SIGA. Pede o app no ar (`npm run dev -- --port 5183` em `campo/`, com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do stack local) |
| `node scripts/siga-local/campo-parte-diaria.mjs <obra> <simulacao\|ligada> <pasta>` | A Parte Diária no app de campo de ponta a ponta, no navegador: a linha do dia de uma máquina e o período de um equipamento de pequeno porte, com o que ficou no InfraWork e no SIGA. Pede o app no ar, como o anterior |

`mvt-local.sql` tem a estrutura **provisória** das tabelas `mvt_*`, tirada dos documentos do Monito. `mvt_mve`,
`mvt_equipamento_pequeno`, `cdt_mve_transferencia` e as visões seguem o dump de produção citado no estudo do
Monito; `cdt_grupo`, `cdt_forma_remuneracao` e as tabelas de permissão têm só as colunas que as consultas usam.
Quando o diagnóstico ampliado rodar em produção, a estrutura passa a ser a real (ver `docs/siga/MAPEAMENTO.md`).
