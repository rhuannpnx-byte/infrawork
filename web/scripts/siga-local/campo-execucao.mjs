// A TAREFA EM ANDAMENTO no app de campo (obra de conserva com a capacidade execucao_tarefas), de ponta a ponta, no
// build de produção com o service worker (vite preview na 5184, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
// do stack local) e o banco local. A conta que entra é a da equipe.
//
// O que prova:
//   - a tarefa de demanda ganha a faixa "Toque em Iniciar ao começar o serviço"; iniciada, mostra o cronômetro com
//     Pausar e Retomar (pausada, o tempo para), e a tarefa sobe para o bloco "Em andamento" no alto da entrada,
//     saindo do "Para fazer";
//   - com a tarefa aberta entram vários lançamentos de produção e várias fotos; "Compartilhar fotos" manda só as
//     imagens (sem texto nem link) pelo compartilhamento do aparelho; "Concluir" encerra a contagem;
//   - a produção sem tarefa começa só com o km inicial ("Iniciar agora"): a tarefa fica aberta com o cronômetro, cada
//     lançamento novo já começa onde o anterior parou, as fotos entram ao longo do serviço e "Finalizar" encerra;
//     sem produção nenhuma, "Finalizar" pede o lançamento antes; "O serviço já terminou: lançar direto" continua;
//   - finalizar sem internet fica "aguardando envio" e sobe quando a rede volta;
//   - no banco: as duas execuções finalizadas, com a equipe, o serviço, o tempo efetivo, as pausas e os lançamentos
//     e as fotos ligados; a página do escritório (execucoes_do_periodo) traz as duas com a quantidade lançada;
//   - capturas em 390 px nos dois temas e o axe nelas.
// Cria a empresa, a obra, o organograma, a conta da equipe e a demanda no banco local; apaga tudo no fim.
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   SUPABASE_URL_LOCAL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/campo-execucao.mjs <pasta>
// O vite preview na 5184 é aberto pelo roteiro se não houver nada nela (e fechado no fim); E2E_CAMPO_URL muda o
// endereço. A senha do god local vem de E2E_SENHA_LOCAL (padrão: a do stack local).
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { createClient } = require('@supabase/supabase-js')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-execucao'] = process.argv.slice(2)
const URL_API = process.env.SUPABASE_URL_LOCAL ?? 'http://127.0.0.1:56421'
const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY
const SENHA_GOD = process.env.E2E_SENHA_LOCAL ?? 'InfraWork-local-2026'
const BASE = process.env.E2E_CAMPO_URL ?? 'http://localhost:5184'
const BUCKET = 'acompanhamento-fotos'
if (!ANON) throw new Error('VITE_SUPABASE_ANON_KEY (a chave anon do stack local) é obrigatória')
if (!/127\.0\.0\.1|localhost/.test(URL_API)) throw new Error(`só contra o stack local (${URL_API})`)
mkdirSync(S, { recursive: true })
const CAMPO = fileURLToPath(new URL('../../../campo/', import.meta.url))
const STAMP = Date.now().toString(36)
const NUMERO = `X${STAMP.slice(-5).toUpperCase()}`

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const curto = (v, n = 300) => (typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).slice(0, n)
const sql = (q) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'supabase_db_infrawork-web',
      'psql',
      '-U',
      'postgres',
      '-At',
      '-F',
      '|',
      '-v',
      'ON_ERROR_STOP=1'
    ],
    { input: q, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
  ).trim()
const sqlJson = (q) => JSON.parse(sql(q) || 'null')

// ── o build e o servidor do app ─────────────────────────────────────────────────────────────────────────────────
const bundle = readdirSync(`${CAMPO}dist/assets`).filter((f) => f.endsWith('.js'))
if (!bundle.some((f) => readFileSync(`${CAMPO}dist/assets/${f}`, 'utf8').includes(URL_API)))
  throw new Error(
    `o build em campo/dist não aponta para ${URL_API}: rode o build com VITE_SUPABASE_URL=${URL_API}`
  )
let preview = null
async function noAr() {
  try {
    return (await fetch(BASE)).ok
  } catch {
    return false
  }
}
if (!(await noAr())) {
  const porta = new globalThis.URL(BASE).port || '5184'
  preview = spawn(
    process.execPath,
    [`${CAMPO}node_modules/vite/bin/vite.js`, 'preview', '--port', porta, '--strictPort'],
    { cwd: CAMPO, stdio: 'ignore' }
  )
  for (let i = 0; i < 60 && !(await noAr()); i++) await new Promise((ok) => setTimeout(ok, 250))
  console.log(`vite preview aberto pelo roteiro (pid ${preview.pid}) em ${BASE}`)
}

// ── o cadastro, como o web faz (god do stack local) ─────────────────────────────────────────────────────────────
const sb = createClient(URL_API, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
const { data: entrada, error: erroGod } = await sb.auth.signInWithPassword({
  email: 'god@infrawork.local',
  password: SENHA_GOD
})
if (erroGod) throw erroGod
const TOKEN = entrada.session.access_token
async function fn(nome, corpo) {
  const r = await fetch(`${URL_API}/functions/v1/${nome}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo)
  })
  const t = await r.text()
  if (!r.ok) throw new Error(`${nome} ${r.status}: ${t.slice(0, 300)}`)
  return JSON.parse(t)
}
async function rpc(nome, args, cliente = sb) {
  const { data, error } = await cliente.rpc(nome, args)
  if (error) throw new Error(`${nome}: ${error.message}`)
  return data
}
async function q(tabela, montar) {
  const { data, error } = await montar(sb.from(tabela))
  if (error) throw new Error(`${tabela}: ${error.message}`)
  return data
}

const cad = { empresa: null, obra: null, apontador: null }
/** As placas de km do KMZ do cliente guardadas no arquivo de teste do app: [km, lat, lng]. */
const FIXTURE = JSON.parse(
  readFileSync(`${CAMPO}src/lib/__fixtures__/eixos-br060-br452.json`, 'utf8')
)
const PLACAS = Object.fromEntries(FIXTURE.map((e) => [e.nome, e.placas]))
/** Um ponto na rodovia pelo km, entre as duas placas vizinhas (em linha reta: estradas quase retas em 1 km). */
function pontoNoKm(br, km) {
  const p = PLACAS[br]
  const i = p.findIndex((x) => x[0] > km) - 1
  const a = p[Math.max(0, i)]
  const b = p[Math.max(1, i + 1)]
  const t = (km - a[0]) / (b[0] - a[0])
  return {
    latitude: a[1] + (b[1] - a[1]) * t,
    longitude: a[2] + (b[2] - a[2]) * t,
    accuracy: 5
  }
}

async function cadastrar() {
  cad.empresa = await fn('create-empresa', { nome: `Execução E2E ${STAMP}` })
  await q('empresa_capacidade', (t) =>
    t
      .upsert([
        { empresa_id: cad.empresa.id, chave: 'conserva', valor: true },
        { empresa_id: cad.empresa.id, chave: 'execucao_tarefas', valor: true }
      ])
      .select()
  )
  cad.obra = await fn('create-obra', {
    empresa_id: cad.empresa.id,
    nome: `Conserva com tempo de execução (teste ${STAMP})`,
    codigo: `EXE-${STAMP}`
  })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })

  // a rodovia: o mesmo eixo da cópia local (traçado, comprimento, numeração), com os lados e os marcos das placas
  const origem =
    sqlJson(`select json_build_object('nome', t.nome, 'geometry_geojson', t.geometry_geojson,
      'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
      'unidade_espaco_padrao', t.unidade_espaco_padrao, 'marcador_valor_inicial', t.marcador_valor_inicial,
      'geometry_sentido', t.geometry_sentido)
    from obra_trecho t join obras o on o.id = t.obra_id where o.codigo = '6.508' and t.nome = 'BR-452'`)
  if (!origem) throw new Error('a cópia local da 6.508 não tem o local BR-452')
  const [br] = await q('obra_trecho', (x) =>
    x
      .insert({
        obra_id: OC,
        ordem: 0,
        ...origem,
        lado_rotulos: { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' }
      })
      .select('id')
  )
  cad.br452 = br.id
  await rpc('trecho_marcos_salvar', {
    _trecho_id: br.id,
    _marcos: PLACAS['BR-452'].map(([km, lat, lng]) => ({ km, lat, lng }))
  })

  // o organograma: contrato, serviços, o tipo com o pacote, encarregado e a equipe da conta que entra no app
  const [contrato] = await q('obra_contrato', (t) =>
    t.insert({ obra_id: OC, numero: '10', nome: 'Conserva' }).select()
  )
  const servico = (s) => rpc('conserva_servico_salvar', { _obra_id: OC, _servico: s })
  cad.sRoc = await servico({
    descricao: 'Roçada manual',
    unidade: 'ha',
    modo_medicao: 'extensao_largura',
    medida_fator: 0.0001,
    pede_lado: true
  })
  cad.sPoda = await servico({
    descricao: 'Poda de árvores',
    unidade: 'un',
    modo_medicao: 'contagem'
  })
  const tRoc = await rpc('conserva_tipo_salvar', {
    _obra_id: OC,
    _tipo: {
      nome: 'ROÇADA MANUAL',
      layout: 'area_lado',
      executor: 'equipe',
      servicos: [{ item_orcamentario_id: cad.sRoc }, { item_orcamentario_id: cad.sPoda }]
    }
  })
  const [enc] = await q('encarregado', (t) =>
    t.insert({ obra_id: OC, nome: 'José Encarregado' }).select()
  )
  const email = `equipe.execucao.${STAMP}@e2e.local`
  const senha = `Campo-${STAMP}-123`
  cad.apontador = await fn('create-usuario', {
    email,
    nome: 'Roçada manual 01',
    role: 'apontador',
    empresa_id: cad.empresa.id,
    password: senha
  })
  // a conta nasce com senha provisória (0092): a de teste entra direto, sem a tela de definir a senha
  sql(`update profiles set trocar_senha = false where id = '${cad.apontador.id}'`)
  cad.login = { email, senha }
  cad.equipe = await rpc('conserva_equipe_salvar', {
    _obra_id: OC,
    _equipe: {
      nome: 'ROÇADA MANUAL 01',
      frente_id: tRoc,
      contrato_id: contrato.id,
      encarregado_id: enc.id,
      user_id: cad.apontador.id
    }
  })

  // a demanda: um item da equipe, que pede a roçada nos dois lados da pista
  await rpc('demanda_tipos_salvar', {
    _obra_id: OC,
    _tipos: [{ nome: 'TRO', descricao: 'Termo de registro de ocorrência', prazo_horas: 24 }]
  })
  cad.demanda = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo: 'TRO',
      numero: NUMERO,
      descricao: 'Vegetação',
      origem: 'Fiscal',
      itens: [
        {
          ordem: 1,
          equipe_id: cad.equipe,
          item_orcamentario_id: cad.sRoc,
          trecho_id: br.id,
          lados: ['LD', 'LE'],
          km_inicial: 100.2,
          km_final: 100.9,
          elemento: 'VEGETAÇÃO ALTA',
          acao: 'ROÇAR'
        }
      ]
    }
  })
  cad.item = sql(`select id from demanda_item where demanda_id = '${cad.demanda}'`)
  check(
    'cadastro: obra de conserva com o tempo de execução ligado, a equipe com a conta e uma demanda de um item',
    !!cad.item && sql(`select public.fn_obra_execucao('${OC}')`) === 't'
  )
}

// ── ajudas do navegador ─────────────────────────────────────────────────────────────────────────────────────────
const guardado = (page, tabelas) =>
  page.evaluate(async (nomes) => {
    const banco = await new Promise((ok, erro) => {
      const r = indexedDB.open('infrawork_campo')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => erro(r.error)
    })
    const saida = {}
    for (const nome of nomes)
      saida[nome] = banco.objectStoreNames.contains(nome)
        ? await new Promise((ok) => {
            const c = banco.transaction(nome).objectStore(nome).getAll()
            c.onsuccess = () =>
              ok(
                c.result.map((x) => {
                  // sem os arquivos (não atravessam para o Node)
                  const { fileData, fileBlob, ...resto } = x
                  return { ...resto, temArquivo: !!(fileData || fileBlob) }
                })
              )
          })
        : []
    banco.close()
    return saida
  }, tabelas)
const folha = (page) => page.getByRole('dialog').last()
const achadosAxe = []
async function rodarAxe(page, nome) {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  for (const v of r.violations)
    achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
}
const temas = async (page, nome, { axe = true } = {}) => {
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${S}/${nome}_claro.png` })
  if (axe) await rodarAxe(page, `${nome} (claro)`)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${S}/${nome}_escuro.png` })
  if (axe) await rodarAxe(page, `${nome} (escuro)`)
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
}
const texto = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim()
async function esperar(cond, ms = 20000, passo = 250) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((ok) => setTimeout(ok, passo))
  }
  return false
}
/** "Usar minha posição" num campo do formulário, com o celular num ponto: espera a leitura nova. */
async function usarPosicao(page, ctx, ponto, botao) {
  await ctx.setGeolocation(ponto)
  const b = page.getByRole('button', { name: botao, exact: true })
  const caixa = b.locator('xpath=..')
  const antes = (await caixa.locator('[role=status]').innerText()).trim()
  await b.click()
  for (let i = 0; i < 150; i++) {
    const agora = (await caixa.locator('[role=status]').innerText()).trim()
    if (agora !== antes && /do eixo|Longe|Digite/.test(agora)) break
    await page.waitForTimeout(100)
  }
  return (await caixa.locator('[role=status]').innerText()).trim()
}
const semFolha = (page) => esperar(async () => (await page.getByRole('dialog').count()) === 0, 4000)
/** "0:01:23" → segundos. */
const segundos = (t) =>
  t
    .split(':')
    .map(Number)
    .reduce((a, x) => a * 60 + x, 0)

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
})
let page = null
try {
  await cadastrar()
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    hasTouch: true,
    serviceWorkers: 'allow',
    permissions: ['geolocation', 'camera'],
    geolocation: pontoNoKm('BR-452', 100.3)
  })
  // o compartilhamento do aparelho (Web Share) como num celular: guarda o que o app mandou
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!d })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d) => {
        window.__compartilhado = {
          chaves: Object.keys(d).sort(),
          texto: d.text ?? null,
          titulo: d.title ?? null,
          url: d.url ?? null,
          arquivos: (d.files ?? []).map((f) => ({ nome: f.name, tipo: f.type, tamanho: f.size }))
        }
      }
    })
  })
  page = await ctx.newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.on('dialog', (d) => d.accept())
  page.setDefaultTimeout(15000)
  const URL_ITEM = `${BASE}/demandas/${cad.item}`
  const URL_FOTO = `${BASE}/fotos/capture`
  const tempo = () => texto(page.getByTestId('tempo-da-tarefa'))
  const faixa = () => page.getByTestId('faixa-execucao').getAttribute('data-situacao')
  const linhas = () =>
    page
      .getByTestId('passo-producao')
      .getByTestId('linha-de-producao')
      .evaluateAll((els) =>
        els.map((e) => ({
          lado: e.dataset.lado,
          envio: e.dataset.envio,
          texto: e.innerText.replace(/\s+/g, ' ').trim()
        }))
      )
  const miniaturas = () => page.getByTestId('miniatura-da-foto').count()
  async function abrirFolhaDaProducao() {
    await page.getByTestId('lancar-producao').click()
    await page.getByTestId('salvar-lancamento').waitFor()
    await page.waitForTimeout(300)
  }
  const salvarProducao = async () => {
    await page.getByTestId('salvar-lancamento').click()
    await semFolha(page)
  }
  /** Tira uma foto pela tarefa: a câmera, a conferência sem perguntas e de volta à tarefa. */
  async function fotografar(urlDaTarefa) {
    await page.getByTestId('tirar-foto').click()
    await page.waitForURL(URL_FOTO)
    await page.getByRole('button', { name: 'Tirar foto', exact: true }).click({ timeout: 30000 })
    await page.getByTestId('foto-direta').waitFor()
    await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
    await esperar(async () => !(await page.getByTestId('usar-foto').isDisabled()), 15000)
    await page.getByTestId('usar-foto').click()
    await page.waitForURL(urlDaTarefa)
    await page.getByTestId('tela-tarefa').waitFor()
  }
  const execucoesDoBanco = () =>
    sqlJson(`select coalesce(json_agg(row_to_json(x) order by x.iniciada_em), '[]'::json) from (
      select e.id, e.origem, e.demanda_item_id, e.equipe_id, e.item_orcamentario_id, e.trecho_id, e.posicao_inicio_m,
             e.iniciada_em, e.finalizada_em, e.cancelada_em, e.tempo_efetivo_s, e.tempo_parado_s, e.n_pausas,
             jsonb_array_length(e.pausas) as pausas, cardinality(e.producoes) as producoes, cardinality(e.fotos) as fotos,
             (select count(*) from acompanhamento_producao p where p.app_uuid = any(e.producoes)) as producoes_no_banco,
             (select count(*) from acompanhamento_foto f where f.app_uuid = any(e.fotos)) as fotos_no_banco
        from tarefa_execucao e where e.obra_id = '${cad.obra.id}') x`)

  // ── entrada: a demanda no "Para fazer", nada em andamento ──
  await page.goto(`${BASE}/login`)
  await page.fill('#email', cad.login.email)
  await page.fill('#senha', cad.login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const paraFazer = page.getByTestId('para-fazer')
  await paraFazer.waitFor({ timeout: 30000 })
  await esperar(
    async () =>
      (await page.getByTestId('situacao-sem-sinal').getAttribute('data-situacao')) === 'pronto',
    30000
  )
  await esperar(async () => /Para fazer · 1/i.test(await texto(paraFazer)), 15000)
  check(
    'entrada: a demanda no "Para fazer · 1" e nenhum bloco "Em andamento" antes de iniciar',
    /Para fazer · 1/i.test(await texto(paraFazer)) &&
      (await page.getByTestId('em-andamento').count()) === 0,
    (await texto(paraFazer)).slice(0, 120)
  )

  // ── a tarefa de demanda: a faixa pede "Iniciar" ──
  await page.locator(`[data-testid=item-demanda][data-item="${cad.item}"]`).click()
  await page.waitForURL(URL_ITEM)
  await page.getByTestId('tela-tarefa').waitFor()
  await page.getByTestId('faixa-execucao').waitFor()
  check(
    'tarefa de demanda: a faixa "Toque em Iniciar ao começar o serviço" com o botão Iniciar, sem cronômetro ainda',
    (await faixa()) === 'nao-iniciada' &&
      /Toque em Iniciar/.test(await texto(page.getByTestId('faixa-execucao'))) &&
      (await page.getByTestId('tempo-da-tarefa').count()) === 0,
    await texto(page.getByTestId('faixa-execucao'))
  )
  await temas(page, '01_tarefa_antes_de_iniciar')

  await page.getByTestId('iniciar-tarefa').click()
  await page.getByTestId('tempo-da-tarefa').waitFor()
  await page.waitForTimeout(2200)
  const t1 = await tempo()
  const noAparelho = (await guardado(page, ['out_execucao'])).out_execucao
  check(
    'iniciar: o cronômetro corre ("Em andamento", com Pausar) e a tarefa fica guardada no aparelho, ligada ao item',
    (await faixa()) === 'andamento' &&
      segundos(t1) >= 2 &&
      (await page.getByTestId('pausar-tarefa').count()) === 1 &&
      noAparelho.length === 1 &&
      noAparelho[0].demandaItemId === cad.item &&
      noAparelho[0].equipeId === cad.equipe,
    `${t1} · ${curto(noAparelho.map((e) => ({ origem: e.origem, item: e.demandaItemId, sync: e.syncStatus })))}`
  )
  await temas(page, '02_tarefa_em_andamento')

  // pausar: o tempo para; retomar: volta a correr
  await page.getByTestId('pausar-tarefa').click()
  await page.getByTestId('retomar-tarefa').waitFor()
  const p1 = await tempo()
  await page.waitForTimeout(2300)
  const p2 = await tempo()
  await temas(page, '03_tarefa_pausada')
  await page.getByTestId('retomar-tarefa').click()
  await page.getByTestId('pausar-tarefa').waitFor()
  await page.waitForTimeout(1600)
  const r1 = await tempo()
  check(
    'pausar e retomar: pausada, o tempo fica parado ("Pausada", com Retomar); retomada, volta a correr',
    p1 === p2 && segundos(r1) > segundos(p2) && (await faixa()) === 'andamento',
    `pausada ${p1} → ${p2} · retomada ${r1}`
  )

  // ── a entrada: a tarefa sobe para "Em andamento" e sai do "Para fazer" ──
  await page.goBack()
  await page.waitForURL(`${BASE}/`)
  const bloco = page.getByTestId('em-andamento')
  await bloco.waitFor()
  await esperar(
    async () => /Para fazer · 0/i.test(await texto(page.getByTestId('para-fazer'))),
    5000
  )
  const entradaTexto = await texto(page.getByTestId('para-fazer'))
  // o bloco "Em andamento" abre a lista, antes do título "Para fazer"
  const ordem =
    entradaTexto.search(/Em andamento · 1/i) >= 0 &&
    entradaTexto.search(/Em andamento · 1/i) < entradaTexto.search(/Para fazer · 0/i)
  check(
    'entrada: a tarefa iniciada no bloco "Em andamento · 1", antes do "Para fazer", que não a repete; com o tempo correndo',
    /Em andamento · 1/i.test(await texto(bloco)) &&
      ordem &&
      (await page.locator('[data-testid=item-demanda]').count()) === 0 &&
      (await page.getByTestId('tarefa-em-andamento').getAttribute('data-situacao')) ===
        'andamento' &&
      /\d+:\d{2}:\d{2}/.test(await texto(page.getByTestId('tarefa-em-andamento'))),
    entradaTexto.slice(0, 160)
  )
  await temas(page, '04_entrada_em_andamento')
  await page.getByTestId('tarefa-em-andamento').click()
  await page.waitForURL(URL_ITEM)
  await page.getByTestId('tela-tarefa').waitFor()

  // ── várias produções e várias fotos com a tarefa aberta ──
  await abrirFolhaDaProducao()
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 1, 5000)
  await fotografar(URL_ITEM)
  await fotografar(URL_ITEM)
  await esperar(async () => (await miniaturas()) === 2, 8000)
  await abrirFolhaDaProducao()
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 2, 5000)
  check(
    'com a tarefa aberta: dois lançamentos de produção (um por lado) e duas fotos, e o cronômetro continua',
    (await linhas()).map((l) => l.lado).join() === 'LD,LE' &&
      (await miniaturas()) === 2 &&
      (await faixa()) === 'andamento',
    `${curto(await linhas())} · fotos ${await miniaturas()}`
  )
  await temas(page, '05_tarefa_com_producao_e_fotos')

  // compartilhar só as fotos
  await page.getByTestId('compartilhar-fotos-da-tarefa').click()
  await page.getByTestId('compartilhar-fotos').waitFor()
  await esperar(async () => (await page.getByTestId('foto-para-compartilhar').count()) === 2, 10000)
  const folhaFotos = await texto(page.getByTestId('compartilhar-fotos'))
  await temas(page, '06_compartilhar_fotos')
  // tira a segunda: vai só a primeira
  await page.getByTestId('foto-para-compartilhar').nth(1).click()
  const umaSo = await texto(page.getByTestId('compartilhar-so-fotos'))
  await page.getByTestId('foto-para-compartilhar').nth(1).click()
  await page.getByTestId('compartilhar-so-fotos').click()
  await esperar(async () => !!(await page.evaluate(() => window.__compartilhado ?? null)), 5000)
  const mandado = await page.evaluate(() => window.__compartilhado ?? null)
  check(
    'compartilhar fotos: a folha deixa escolher as fotos e manda só as imagens (JPEG), sem texto, título nem link',
    /Vão só as imagens, sem texto/.test(folhaFotos) &&
      /Compartilhar 1 foto$/.test(umaSo) &&
      mandado?.chaves?.join() === 'files' &&
      mandado.arquivos.length === 2 &&
      mandado.arquivos.every((a) => a.tipo === 'image/jpeg' && a.tamanho > 10000) &&
      mandado.texto === null &&
      mandado.url === null,
    `${umaSo} · ${curto(mandado)}`
  )
  await page.goBack()
  await semFolha(page)

  // as fotos da tarefa aberta ficam no aparelho mesmo depois de enviadas
  await esperar(
    async () =>
      (await guardado(page, ['out_foto'])).out_foto.every((f) => f.syncStatus === 'SYNCED'),
    40000
  )
  const fotosGuardadas = (await guardado(page, ['out_foto'])).out_foto
  check(
    'as fotos da tarefa em andamento sobem para o servidor e continuam no aparelho (para compartilhar até finalizar)',
    fotosGuardadas.length === 2 &&
      fotosGuardadas.every((f) => f.syncStatus === 'SYNCED' && f.temArquivo),
    curto(fotosGuardadas.map((f) => ({ sync: f.syncStatus, arquivo: f.temArquivo })))
  )

  // concluir encerra a contagem
  await esperar(async () => (await linhas()).every((l) => l.envio === 'enviado'), 30000)
  await page.getByTestId('concluir-tarefa').click()
  await page.getByTestId('tarefa-concluida').waitFor()
  await esperar(
    async () => sql(`select situacao from demanda_item where id = '${cad.item}'`) === 'atendido',
    30000
  )
  await esperar(async () => (execucoesDoBanco()[0]?.finalizada_em ?? null) !== null, 30000)
  const b1 = execucoesDoBanco()
  check(
    'concluir a demanda encerra a contagem: no banco, a execução finalizada do item, com a equipe, o serviço, uma pausa, o tempo efetivo e os 2 lançamentos e as 2 fotos ligados',
    b1.length === 1 &&
      b1[0].origem === 'demanda' &&
      b1[0].demanda_item_id === cad.item &&
      b1[0].equipe_id === cad.equipe &&
      b1[0].item_orcamentario_id === cad.sRoc &&
      !!b1[0].finalizada_em &&
      b1[0].n_pausas === 1 &&
      b1[0].tempo_efetivo_s > 0 &&
      b1[0].tempo_parado_s >= 2 &&
      b1[0].producoes === 2 &&
      b1[0].producoes_no_banco === 2 &&
      b1[0].fotos === 2 &&
      b1[0].fotos_no_banco === 2,
    curto(b1, 500)
  )
  await page.getByRole('button', { name: /Voltar para as tarefas/ }).click()
  await page.waitForURL(`${BASE}/`)
  await esperar(async () => (await page.getByTestId('em-andamento').count()) === 0, 8000)
  check(
    'de volta à entrada: nada mais em andamento',
    (await page.getByTestId('em-andamento').count()) === 0
  )

  // ── produção sem tarefa: começa só com o km inicial ──
  await page.getByTestId('lancar-sem-tarefa').click()
  await page.waitForURL(`${BASE}/producao`)
  await page.getByTestId('producao-sem-tarefa').waitFor()
  await esperar(async () => (await page.getByTestId('servico-da-equipe').count()) === 2, 8000)
  await page.locator(`[data-testid=servico-da-equipe][data-servico="${cad.sRoc}"]`).click()
  await page.getByTestId('iniciar-sheet').waitFor()
  await page.waitForTimeout(300)
  const folhaIniciar = await texto(page.getByTestId('iniciar-sheet'))
  // sem o km: o campo diz o que falta
  await page.getByTestId('confirmar-inicio').click()
  await page.waitForTimeout(300)
  const semKm = await texto(page.getByTestId('iniciar-sheet'))
  const lido = await usarPosicao(
    page,
    ctx,
    pontoNoKm('BR-452', 120),
    'Usar minha posição no km inicial'
  )
  const kmInicial = await folha(page).getByRole('textbox').first().inputValue()
  await temas(page, '07_iniciar_com_o_km_inicial')
  check(
    'produção sem tarefa: tocar no serviço abre "Iniciar", que pede só o km inicial (digitado ou pela posição) e oferece "O serviço já terminou: lançar direto"; sem o km, o campo avisa',
    /Roçada manual/.test(folhaIniciar) &&
      /a quantidade entra depois/.test(folhaIniciar) &&
      /Iniciar agora/.test(folhaIniciar) &&
      /O serviço já terminou: lançar direto/.test(folhaIniciar) &&
      !/Largura|Km final|Lado/.test(folhaIniciar) &&
      semKm.length > folhaIniciar.length &&
      /^120\+0\d\d$|^119\+9\d\d$/.test(kmInicial),
    `${folhaIniciar.slice(0, 160)} · km ${kmInicial} · ${lido}`
  )
  await page.getByTestId('confirmar-inicio').click()
  await page.waitForURL(new RegExp(`^${BASE}/execucao/`))
  const URL_EXEC = page.url()
  await page.getByTestId('tela-tarefa').waitFor()
  await page.getByTestId('tempo-da-tarefa').waitFor()
  const resumo = await texto(page.getByTestId('tarefa-em-andamento-resumo'))
  check(
    'iniciada: a tela da tarefa em andamento com o serviço, de onde começou, o cronômetro, 1 Produção, 2 Fotos e "Finalizar" (que avisa que vai pedir a produção)',
    /Roçada manual/.test(resumo) &&
      /começou em/.test(resumo) &&
      (await faixa()) === 'andamento' &&
      (await page.getByTestId('finalizar-tarefa').count()) === 1 &&
      /pede a produção/.test(await texto(page.getByTestId('falta-para-finalizar'))),
    resumo
  )
  await temas(page, '08_tarefa_sem_demanda_em_andamento')

  // finalizar sem produção: pede o lançamento (ou cancelar)
  await page.getByTestId('finalizar-tarefa').click()
  await page.getByTestId('finalizar-sheet').waitFor()
  const semProducao = await texto(page.getByTestId('finalizar-sheet'))
  check(
    'finalizar sem produção: a folha pede "Lançar a produção e finalizar" e oferece cancelar a tarefa iniciada por engano',
    /Falta a produção/.test(semProducao) &&
      /Lançar a produção e finalizar/.test(semProducao) &&
      /Cancelar a tarefa/.test(semProducao) &&
      (await page.getByTestId('confirmar-finalizar').count()) === 0,
    semProducao.slice(0, 200)
  )
  await page.goBack()
  await semFolha(page)

  // o primeiro lançamento começa no km em que a tarefa foi iniciada
  await abrirFolhaDaProducao()
  const ini1 = await page.getByLabel('Km inicial *', { exact: true }).inputValue()
  await usarPosicao(page, ctx, pontoNoKm('BR-452', 120.5), 'Usar minha posição no km final')
  const fim1 = await page.getByLabel('Km final *', { exact: true }).inputValue()
  await folha(page).getByRole('radio', { name: 'Leste' }).click()
  await page.getByLabel('Largura (m) *').fill('4')
  await temas(page, '09_primeiro_lancamento')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 1, 5000)
  await fotografar(URL_EXEC)
  // o segundo já começa onde o primeiro parou
  await abrirFolhaDaProducao()
  const ini2 = await page.getByLabel('Km inicial *', { exact: true }).inputValue()
  await usarPosicao(page, ctx, pontoNoKm('BR-452', 121), 'Usar minha posição no km final')
  await folha(page).getByRole('radio', { name: 'Leste' }).click()
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 2, 5000)
  await fotografar(URL_EXEC)
  await esperar(async () => (await miniaturas()) === 2, 8000)
  check(
    'vários lançamentos ao longo do serviço: o primeiro começa no km do início e o segundo onde o primeiro parou; duas fotos na tarefa',
    ini1 === kmInicial &&
      ini2 === fim1 &&
      (await linhas()).length === 2 &&
      (await miniaturas()) === 2,
    `início ${kmInicial} · 1º ${ini1} a ${fim1} · 2º começa em ${ini2} · ${curto(await linhas())}`
  )
  await temas(page, '10_tarefa_com_dois_lancamentos')

  // a entrada mostra a tarefa sem demanda no "Em andamento" e abre de volta
  await page.goto(`${BASE}/`)
  await page.getByTestId('em-andamento').waitFor()
  const blocoAvulsa = await texto(page.getByTestId('em-andamento'))
  await page.getByTestId('tarefa-em-andamento').click()
  await page.waitForURL(URL_EXEC)
  await page.getByTestId('tela-tarefa').waitFor()
  check(
    'entrada: a tarefa sem demanda também fica em "Em andamento" e abre de volta na mesma tela, com os lançamentos e as fotos',
    /Em andamento · 1/i.test(blocoAvulsa) &&
      /Roçada manual/.test(blocoAvulsa) &&
      (await linhas()).length === 2 &&
      (await miniaturas()) === 2,
    blocoAvulsa
  )

  // ── finalizar sem internet ──
  await esperar(async () => (await linhas()).every((l) => l.envio === 'enviado'), 30000)
  await ctx.setOffline(true)
  await page.getByTestId('pausar-tarefa').click()
  await page.getByTestId('retomar-tarefa').waitFor()
  await page.getByTestId('retomar-tarefa').click()
  await page.getByTestId('pausar-tarefa').waitFor()
  await page.getByTestId('finalizar-tarefa').click()
  await page.getByTestId('finalizar-sheet').waitFor()
  const comProducao = await texto(page.getByTestId('finalizar-sheet'))
  await temas(page, '11_finalizar')
  await page.getByTestId('confirmar-finalizar').click()
  await page.getByTestId('execucao-encerrada').waitFor()
  const encerrada = await texto(page.getByTestId('execucao-encerrada'))
  const envioSemRede = await texto(page.getByTestId('envio-da-execucao'))
  const noBancoSemRede = execucoesDoBanco().find((e) => e.origem === 'avulsa')
  check(
    'finalizar sem internet: a folha resume o tempo, as pausas, os lançamentos e as fotos; a tela "Tarefa finalizada" diz que aguarda o envio e o banco ainda tem a tarefa aberta',
    /Tempo efetivo/.test(comProducao) &&
      /1 pausa/.test(comProducao) &&
      /2 lançamentos/.test(comProducao) &&
      /2 fotos/.test(comProducao) &&
      /Tarefa finalizada/.test(encerrada) &&
      /Roçada manual/.test(encerrada) &&
      !/^Enviado\.$/.test(envioSemRede) &&
      !!noBancoSemRede &&
      noBancoSemRede.finalizada_em === null,
    `${comProducao.slice(0, 120)} · ${envioSemRede} · banco ${curto(noBancoSemRede?.finalizada_em ?? 'aberta')}`
  )
  await temas(page, '12_tarefa_finalizada_sem_rede')
  await ctx.setOffline(false)
  await esperar(
    async () =>
      (execucoesDoBanco().find((e) => e.origem === 'avulsa')?.finalizada_em ?? null) !== null,
    40000
  )
  await esperar(
    async () => (await texto(page.getByTestId('envio-da-execucao'))) === 'Enviado.',
    20000
  )
  const b2 = execucoesDoBanco().find((e) => e.origem === 'avulsa')
  check(
    'com a rede de volta, a tarefa sobe sozinha: no banco, finalizada, sem demanda, com a equipe, o serviço, o km do início, uma pausa e os 2 lançamentos e as 2 fotos; a tela passa a "Enviado."',
    !!b2 &&
      !!b2.finalizada_em &&
      b2.demanda_item_id === null &&
      b2.equipe_id === cad.equipe &&
      b2.item_orcamentario_id === cad.sRoc &&
      b2.trecho_id === cad.br452 &&
      Math.abs(Number(b2.posicao_inicio_m) - 120000) < 60 &&
      b2.n_pausas === 1 &&
      b2.producoes === 2 &&
      b2.producoes_no_banco === 2 &&
      b2.fotos === 2 &&
      b2.fotos_no_banco === 2 &&
      (await texto(page.getByTestId('envio-da-execucao'))) === 'Enviado.',
    curto(b2, 500)
  )

  // ── o atalho: o serviço já terminou ──
  await page.getByTestId('iniciar-outro').click()
  await page.waitForURL(`${BASE}/producao`)
  await esperar(async () => (await page.getByTestId('servico-da-equipe').count()) === 2, 8000)
  await page.locator(`[data-testid=servico-da-equipe][data-servico="${cad.sPoda}"]`).click()
  await page.getByTestId('iniciar-sheet').waitFor()
  await page.waitForTimeout(300)
  await page.getByTestId('lancar-sem-iniciar').click()
  await page.getByTestId('salvar-lancamento').waitFor()
  const direto = await texto(folha(page))
  check(
    '"O serviço já terminou: lançar direto" abre a folha de lançamento de sempre, sem abrir tarefa',
    /Poda de árvores/.test(direto) &&
      (await guardado(page, ['out_execucao'])).out_execucao.filter(
        (e) => !e.finalizadaEm && !e.canceladaEm
      ).length === 0,
    direto.slice(0, 120)
  )
  await page.goBack()
  await semFolha(page)

  // ── o escritório: a página do tempo de execução traz as duas tarefas ──
  const hoje = sql(`select (now() at time zone 'America/Sao_Paulo')::date`)
  const doPeriodo = await rpc('execucoes_do_periodo', {
    _obra_id: cad.obra.id,
    _de: hoje,
    _ate: hoje
  })
  const duas = doPeriodo.execucoes ?? []
  check(
    'escritório: execucoes_do_periodo traz as duas tarefas do dia com a equipe, o tipo, o serviço, o tempo efetivo e a quantidade lançada (ha)',
    duas.length === 2 &&
      duas.every(
        (e) =>
          e.equipe_nome === 'ROÇADA MANUAL 01' &&
          e.tipo_nome === 'ROÇADA MANUAL' &&
          e.servico_nome === 'Roçada manual' &&
          e.servico_unidade === 'ha' &&
          e.lancamentos === 2 &&
          Number(e.quantidade) > 0 &&
          e.tempo_efetivo_s > 0
      ),
    curto(
      duas.map((e) => ({
        o: e.origem,
        q: e.quantidade,
        l: e.lancamentos,
        t: e.tempo_efetivo_s,
        p: e.n_pausas
      })),
      400
    )
  )

  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  check(
    'axe: nenhum achado nas telas capturadas',
    achadosAxe.length === 0,
    achadosAxe.slice(0, 6).join(' | ')
  )
  await ctx.close()
} catch (e) {
  falhas++
  console.log('✗ exceção no roteiro:', String(e?.message ?? e).split('\n')[0])
  // onde parou: a tela e o texto dela
  if (page) {
    try {
      await page.screenshot({ path: `${S}/erro.png` })
      console.log(
        `  tela: ${page.url()} · ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400)}`
      )
    } catch {
      /* a página já fechou */
    }
  }
} finally {
  await browser.close()
  if (!process.env.E2E_MANTER) await limpar()
  else console.log(`E2E_MANTER: obra ${cad.obra?.codigo} mantida no banco local`)
  if (preview) {
    preview.kill()
    console.log(`vite preview (pid ${preview.pid}) fechado`)
  }
}

console.log(
  achadosAxe.length
    ? `axe: ${achadosAxe.length} achado(s)\n  ${achadosAxe.join('\n  ')}`
    : 'axe: nenhum achado nas telas capturadas'
)
console.log(`capturas em ${S}`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)

/** Apaga o que o roteiro criou no banco local: obra (com demandas, lançamentos, fotos e tempos), arquivos, conta e empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      const chaves = sql(
        `select storage_key from acompanhamento_foto where obra_id = '${cad.obra.id}'`
      )
        .split('\n')
        .filter(Boolean)
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (demanda, lançamentos, fotos e tempos)')
      if (chaves.length) await sb.storage.from(BUCKET).remove(chaves)
      feito.push('arquivos do bucket')
    }
    if (cad.apontador) {
      await fn('delete-usuario', { id: cad.apontador.id })
      feito.push('conta da equipe')
    }
    if (cad.empresa) {
      sql(
        `delete from empresa_capacidade where empresa_id = '${cad.empresa.id}'; delete from empresas where id = '${cad.empresa.id}'`
      )
      feito.push('empresa')
    }
    console.log(`limpeza: ${feito.join(', ') || 'nada a apagar'}`)
  } catch (e) {
    falhas++
    console.log(`✗ limpeza (feito: ${feito.join(', ') || 'nada'}): ${e?.message ?? e}`)
  }
}
