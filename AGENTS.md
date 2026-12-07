# InfraWork — instruções para agentes

## MCP do InfraWork Web — sempre adaptado ao sistema

O `web/` tem um servidor MCP (`web/mcp/`, publicado em `https://infrawork-web.vercel.app/mcp`) que deixa qualquer
LLM operar o sistema como o usuário. **Toda mudança no web ou no banco precisa vir com o MCP adaptado no mesmo
trabalho** — não é tarefa opcional nem para depois.

Ao mexer em qualquer um destes pontos:

- migração (`web/supabase/migrations/`): tabela, view, coluna, RPC, regra de gatilho;
- Edge Function (`web/supabase/functions/`);
- hook ou lib que grava dados no web (`web/src/features/**/hooks/`, `web/src/lib/`), parsers de planilha, motor do
  cronograma, cálculos de medição;

faça também:

1. Ajuste ou crie a ferramenta em `web/mcp/ferramentas/` (campos, ações, descrição e o `cobre` com as tabelas/RPCs/
   Edge Functions que ela usa). Mantenha no máximo 40 ferramentas: prefira nova `acao` numa ferramenta existente.
2. Se a regra de negócio mudou, atualize o guia (`web/mcp/guia.ts`) e, se for o caso, os prompts (`web/mcp/prompts.ts`).
3. O que não deve passar pela IA vai para `web/mcp/cobertura.ts` com o motivo.
4. Rode `npm test` no `web/` — `mcp/cobertura.test.ts` falha se algo do banco ficou sem ferramenta ou sem motivo, ou
   se uma ferramenta chama RPC com parâmetro que não existe.
5. Para mudanças de fluxo, rode o e2e do MCP no stack local: `npm run mcp:build:local` e
   `E2E_EMAIL=… E2E_PASSWORD=… node mcp/e2e-mcp.mjs` (e acrescente o caso novo nele).
6. O bundle do MCP é gerado no `npm run build` e vai junto no deploy do web.

Detalhes (conexão dos clientes, login OAuth/token, ferramentas): `web/docs/MCP.md`.

## Empresas com soluções diferentes: capacidade ou conector, nunca versão por cliente

O web e o app de campo atendem todas as empresas com o mesmo código e o mesmo banco (`web/docs/INTEGRACOES.md`):

- o banco do InfraWork é o modelo: nenhuma tela lê ou grava em sistema externo;
- dado que mora em outro sistema (o SIGA, por exemplo) entra e sai por um **conector** no servidor (`integracao`,
  `integracao_execucao`, Edge Function própria, credencial no Vault);
- o que muda por empresa é uma **capacidade** (`web/src/config/capacidades.ts`, tabela `empresa_capacidade`,
  `empresa_tem(...)` no banco, `useCapacidades` na tela). Não escreva `se a empresa for X`: crie a capacidade;
- funcionalidade nova nasce sobre o modelo único, para valer para quem está no nosso banco e para quem tem conector.

## Funções do banco: quem pode chamar

Desde a migração 0053 o papel `anon` não tem acesso a nada do esquema `public`, e função nova nasce executável só por
`authenticated` e `service_role`. Toda função `security definer` nova precisa de uma destas três coisas:

- **o usuário chama** (web, campo ou MCP): confira a permissão na obra no começo — `pode_*`, ou
  `chamada_autorizada(obra, 'ver' | 'orcamento' | 'planejar')` quando a mesma função também roda por gatilho ou pelo
  serviço;
- **só outra função `security definer` chama**: `revoke execute … from authenticated`;
- **só o serviço chama** (Edge Function com a service key, pg_cron): `revoke execute … from authenticated`.

Política nova usa `to authenticated` e, em tabela que cresce, compara com o conjunto calculado uma vez por consulta
(`obra_id in (select public.obras_permitidas('equipe' | 'ver' | 'acompanhamento' | 'planejar' | 'orcamento' |
'lancar'))`, ou `planos_permitidos`/`tarefas_permitidas`), nunca `pode_x(obra_id)` por linha. Regra de gravação é
`for insert/update/delete`, não `for all` (o `for all` também entra na leitura). Edge Function confere a obra com
`assertObraAccess` (`_shared/orc.ts`), que pergunta ao banco com a sessão do usuário — não reescreva a regra no TS.
Gravação em vários passos (cabeçalho + filhos) vai numa função do banco, numa transação (ex.: `producao_salvar`). O `scripts/e2e-local.mjs` (seção 11) confere que sem login a API não expõe nada
e que as funções sensíveis recusam quem não é da obra — acrescente lá a função nova.

## Frontend do web

A identidade visual é a "Prancheta técnica" (claro por padrão, escuro como variante), descrita em `web/DESIGN.md`.
Ao mexer em tela do `web/`:

- cor só por token (`bg-bg-panel`, `text-text-muted`, `bg-danger/10`…); nada de cor literal nem classe da paleta
  padrão do Tailwind, fora das exceções listadas em `web/src/styles/cores.test.ts` (que cobra);
- token novo entra nos dois temas em `web/src/styles/theme.css` (`theme.test.ts` cobra);
- ícone chamado pelo nome entra no mapa de `web/src/components/layout/IconRenderer.tsx` (`icones.test.ts` cobra);
- página nova entra em `web/src/config/modules.ts` (menu) e em `web/scripts/rotas-telas.mjs` (fumaça e capturas);
- bloco, indicador, filtro, estado de consulta, campo e curva S usam os componentes de `web/src/components/ui/` e
  `charts/` (tabela em `web/DESIGN.md`), não uma cópia feita na tela;
- número que junta serviços de unidades diferentes vai em valor (R$) ou em dias, nunca somando m², m³ e metros;
- texto de tela segue o glossário do `web/DESIGN.md` (linha de base, plano, lançamento); código do banco e plural
  passam por `web/src/lib/rotulos.ts`;
- todo campo tem nome, botão só com ícone tem `aria-label`, erro de formulário aparece no campo e controle
  desabilitado diz o motivo;
- campo de número usa a máscara (`Input mascara="decimal" casas={n}` ou `mascara="inteiro"`; em célula de tabela,
  `InputMascara`) e nasce de `numeroParaCampo`, nunca de `fmtQtd`/`fmtNum`/`formatNumber` nem de `type="number"`;
  telefone, CNPJ, CPF e placa também têm máscara (`web/DESIGN.md`);
- confira nos dois temas com `node scripts/capturas-telas.mjs`, rode `node scripts/fumaca-telas.mjs` e o axe
  (`node scripts/acessibilidade-telas.mjs` nas rotas, `node scripts/acessibilidade-dialogos.mjs` nos diálogos;
  diálogo novo entra na lista deste último). A tabela dos roteiros está em `web/DESIGN.md`;
- o app de campo (`campo/`) segue a mesma identidade, com os tokens em `campo/src/styles/theme.css`.

## Publicação na Vercel

Os projetos `infrawork-web` (raiz `web/`) e `infrawork-campo` (raiz `campo/`) estão ligados ao GitHub
(`rhuannpnx-byte/infrawork`): **push na `main` publica em produção**; outras branches geram preview. Cada projeto só
reconstrói quando a própria pasta mudou desde o último deploy (`ignoreCommand` no `vercel.json`). Não use mais
`vercel deploy` de dentro de `web/` ou `campo/` — com a raiz configurada, o deploy manual sai da raiz do repositório.
As migrações anteriores à 0052 estão consolidadas em `web/supabase/migrations/20260701000052_base.sql` (as originais
ficam na tag `pre-consolidacao-migracoes`); as novas seguem a numeração `20260701000053_…`.
Migrações e Edge Functions do Supabase continuam manuais e pedem autorização: migração por
`npx -y supabase@3.0.0 db query --remote --yes --workdir . -f arquivo.sql`; Edge Functions, dentro de `web/`, com a CLI
2.x do projeto (a 3.x recusa o `config.toml`):
`npx supabase functions deploy <nomes> --project-ref ysvcyfmcdlwfjeqzocpa --use-api`.
