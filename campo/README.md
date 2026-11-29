# InfraWork Campo (PWA)

App de campo do InfraWork Web — cópia do Monito Mobile (mesmas telas, offline-first, câmera com marca d'água), mas
gravando **direto no banco do InfraWork Web** (Supabase: RLS + RPCs `campo_*`), sem backend intermediário nem SIGA.

Módulos:

- **Produção** — sessão do dia (obra, data, encarregado, equipe) com um apontamento por serviço. Os campos seguem a
  parametrização do serviço (Planejamento › Parametrização no web): quantidade; material controlado (fixo, só a
  quantidade); local e estacas (obrigatórios quando o serviço exige); observação quando habilitada.
- **Viagens** — ficha do caminhão no dia (frota da empresa, motorista, km) com as viagens: serviço lançado por viagens,
  origem, destino, estaca na pista (descarga ou corte), horários, quantidade (padrão = capacidade do caminhão),
  material, DMT (padrão = rota cadastrada) e NF/ticket. A produção do dia do serviço é a soma das viagens (calculada no
  banco).
- **Fotos** — câmera ou galeria, GPS no EXIF e marca d'água (data, serviço, encarregado, equipe, coordenadas).
- **Carreteiro** (só em obra ligada ao SIGA, no lugar de Viagens) — o Carreteiro do Monito, para caminhão de terceiro
  e da frota própria: ficha (obra do SIGA dentro do projeto ligado, chefe de equipe, caminhão), "padrão do dia",
  viagens e revisão, com as regras do SIGA rodando no aparelho (`carreteiroSiga/carreteiroRegras.ts`, cópia idêntica à
  do servidor). Fala só com a Edge Function `siga-campo`, que confere e grava no SIGA. Aparece quando `campo_catalogo`
  diz `carreteiro_externo` = `simulacao` ou `ligada`; em simulação a ficha é conferida e não é gravada lá. Sem sinal,
  usa as últimas listas do SIGA guardadas no aparelho (`cache_siga`); depois de enviada, a ficha só muda no SIGA.
  O caminhão da frota própria vem marcado na lista: as viagens dele entram na linha do dia da Parte Diária (não há
  quilometragem na ficha e o número é dado pelo servidor). Se a parte diária do dia ainda não foi lançada, o servidor
  aceita e guarda a ficha, que aparece como "Aguardando a Parte Diária" (não é recusa nem volta para a fila) e entra
  sozinha depois; ao abrir a lista, o app pergunta ao servidor como estão essas fichas (`carreteiro_pendentes`).
- **Parte Diária** (só em obra ligada ao SIGA) — a Parte Diária do Monito: o dia de uma máquina ou veículo, com
  horímetro ou odômetro (a linha principal e as frações do mesmo dia, cada uma partindo do término da anterior), e o
  período de um equipamento de pequeno porte. Três passos (data e equipamento, linhas ou período, revisão), com as
  regras do SIGA rodando no aparelho (`parteDiariaSiga/parteDiariaRegras.ts`, cópia idêntica à do servidor). Fala só
  com a função `siga-campo` (ações `parte_diaria_*`). Aparece quando `campo_catalogo` diz `parte_diaria_externa` =
  `simulacao` ou `ligada`; desligada, o cartão fica apagado. Lança hoje e ontem. Ao abrir o módulo com rede, o app
  guarda um pacote (equipamentos, obras, equipes, serviços e o horímetro inicial de cada equipamento) para lançar sem
  sinal; o que fica na fila empurra o início do lançamento seguinte do mesmo equipamento. As viagens do caminhão da
  frota própria não são lançadas aqui: a linha dele avisa que a ficha vai pelo Carreteiro, e o servidor pendura as
  viagens (e o número da ficha) na linha do dia.

Quem usa: o papel **apontador** (criado em Gerencial › Usuários e liberado nas obras), além de engenheiro, apoio, adm e
god. O apontador não entra no sistema web.

## Offline

- Catálogo da obra (serviços parametrizados, equipes, encarregados, locais, frota, origens/destinos, rotas) baixado
  para o IndexedDB (Dexie) e renovado a cada ciclo quando muda.
- Lançamentos, fichas e fotos vão para filas locais e sobem sozinhos (ao voltar a rede, ao abrir o app, a cada 60 s).
  Todo envio é idempotente pelo UUID gerado no aparelho — reenviar não duplica.
- Recusa do servidor (ex.: estaca fora do eixo, material obrigatório) vira "recusado" com o motivo; o operador abre,
  corrige e grava de novo. Nos módulos do SIGA, a recusa que o administrador resolve (módulo desligado, usuário sem
  vínculo) deixa enviar de novo o mesmo lançamento, e a que não tem correção (medição gerada) só pode ser descartada.
- Sessão: o Supabase renova o token sozinho com rede; sem rede o app segue lançando e pede novo login só para enviar.

## Rodar

```bash
cd campo
npm install
cp .env.example .env.development.local   # VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
npm run dev                               # http://localhost:5175
```

Local: o stack do `web/` (`supabase start`, API em `http://127.0.0.1:55321`). Para dados de teste, depois do
`web/scripts/seed-cronograma.mjs`, rode `web/scripts/seed-campo.mjs` — cria o apontador
`apontador@infrawork.local` / `Campo-local-2026`, frota, origens/destinos, parâmetros e fichas de exemplo.

Testar no celular pela rede local: `CAMPO_HTTPS=1 npm run dev` (câmera, GPS e service worker exigem HTTPS fora de
localhost; com `dev-cert.pem`/`dev-key.pem` do mkcert o certificado é confiável).

| Comando | Faz |
|---|---|
| `npm run dev` | servidor de desenvolvimento (porta 5175; o web usa a 5174) |
| `npm run build` | `tsc` + build com service worker (`dist/`) |
| `npm run lint` | ESLint (sem avisos) |
| `npm run typecheck` | só o TypeScript |

## Deploy

Vercel, projeto `infrawork-campo` → https://infrawork-campo.vercel.app. O push na `main` publica quando a pasta
`campo/` mudou.

A identidade visual é a mesma do site ("Prancheta técnica", `web/DESIGN.md`): tema claro por padrão, cores por
variável em `src/styles/theme.css`, Archivo servida junto com o app e alvos de toque de 44 px.
`vercel.json` traz o fallback da SPA, o service worker sem cache e a CSP (o `connect-src` libera o Supabase do
InfraWork Web — trocar se o projeto Supabase mudar). Variáveis do projeto: `VITE_SUPABASE_URL` e
`VITE_SUPABASE_ANON_KEY`. No Supabase, Auth › URL Configuration: incluir a URL do app em *Redirect URLs*. No web,
`VITE_CAMPO_URL` faz a tela do apontador mostrar o link do app.

## Estrutura

- `src/core/api` — chamadas ao Supabase (`campo_obras`, `campo_catalogo`, `campo_sync_producao`, `campo_sync_ficha`,
  upload ao bucket `acompanhamento-fotos` + `campo_registrar_foto`) e à função `siga-campo` (`sigaCampoEndpoints`).
- `src/core/db` — Dexie (`infrawork_campo`): catálogo por obra e filas `out_producao`, `out_ficha`, `out_foto`; do
  Carreteiro do SIGA, `draft_carreteiro_siga`, `out_carreteiro_siga` e `cache_siga`; da Parte Diária do SIGA,
  `draft_parte_diaria_siga` e `out_parte_diaria_siga` (as listas dela ficam em `cache_siga`, com a chave `pd:…`).
- `src/core/sync` — motor de envio (`foregroundSync`) e cada fila.
- `src/features`, `src/routes` — Produção, Viagens (`carreteiro`), Fotos, Carreteiro do SIGA (`carreteiroSiga`,
  `carreteiro-siga`) e Parte Diária do SIGA (`parteDiariaSiga`, `parte-diaria-siga`).
- `src/lib/posicao.ts` — estacas (a mesma regra do web).
