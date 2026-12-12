// AS TAREFAS no app de campo, na obra de conserva montada pelo organograma (encarregado ▸ equipes), de ponta a
// ponta, no build de produção com o service worker (vite preview na 5184, feito com VITE_SUPABASE_URL e
// VITE_SUPABASE_ANON_KEY do stack local) e o banco local. A conta que entra é a da equipe.
//
// O que prova:
//   - a entrada não tem o cartão Fotos (toda foto nasce de uma tarefa ou de uma produção);
//   - o item de demanda: não há "Iniciar atendimento" nem folha de observação; "Concluir" fica travado e diz o que
//     falta ("Falta lançar a produção e tirar a foto"), e libera com uma produção lançada e uma foto;
//   - voltar: do preparo e da sessão de produção abertos pelo item, a seta volta para o item (não para a lista de
//     produção), e o voltar do aparelho, dali, cai na lista de demandas e depois na entrada, sem tela repetida; com
//     uma folha aberta (lista de serviços, formulário, compartilhar), o voltar do aparelho só fecha a folha;
//   - os serviços da produção e da foto são só os do pacote do tipo da equipe; a foto tirada pelo item já vem com o
//     serviço dele;
//   - "Concluir" é um toque: a tela "Concluído" diz se já foi enviado, compartilha a foto com o texto (Web Share) e
//     volta para as demandas; não há "Copiar o texto";
//   - no banco: o item atendido pela conta da equipe, sem observação, com o lançamento e a foto da correção (no
//     serviço do item) ligados;
//   - capturas em 390 px nos dois temas e o axe nelas.
// Cria a empresa, a obra, o organograma, a conta da equipe e a demanda no banco local; apaga tudo no fim.
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   SUPABASE_URL_LOCAL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/campo-tarefas.mjs <pasta>
// O vite preview na 5184 é aberto pelo roteiro se não houver nada nela (e fechado no fim); E2E_CAMPO_URL muda o
// endereço. A senha do god local vem de E2E_SENHA_LOCAL (padrão: a do stack local).
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { createClient } = require('@supabase/supabase-js')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-tarefas'] = process.argv.slice(2)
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
const NUMERO = `T${STAMP.slice(-5).toUpperCase()}`

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const curto = (v, n = 300) => (typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).slice(0, n)
const sql = (q) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-F', '|', '-v', 'ON_ERROR_STOP=1'], {
    input: q,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024
  }).trim()
const sqlJson = (q) => JSON.parse(sql(q) || 'null')
const H = 3_600_000

// ── o build e o servidor do app ─────────────────────────────────────────────────────────────────────────────────
const bundle = readdirSync(`${CAMPO}dist/assets`).filter((f) => f.endsWith('.js'))
const feitoParaOLocal = bundle.some((f) => readFileSync(`${CAMPO}dist/assets/${f}`, 'utf8').includes(URL_API))
if (!feitoParaOLocal) throw new Error(`o build em campo/dist não aponta para ${URL_API}: rode o build com VITE_SUPABASE_URL=${URL_API}`)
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
  preview = spawn(process.execPath, [`${CAMPO}node_modules/vite/bin/vite.js`, 'preview', '--port', porta, '--strictPort'], {
    cwd: CAMPO,
    stdio: 'ignore'
  })
  for (let i = 0; i < 60 && !(await noAr()); i++) await new Promise((ok) => setTimeout(ok, 250))
  console.log(`vite preview aberto pelo roteiro (pid ${preview.pid}) em ${BASE}`)
}

// ── o cadastro, como o web faz (god do stack local) ─────────────────────────────────────────────────────────────
const sb = createClient(URL_API, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
const { data: entrada, error: erroGod } = await sb.auth.signInWithPassword({ email: 'god@infrawork.local', password: SENHA_GOD })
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

const cad = { empresa: null, obra: null, apontador: null, arquivos: [] }
/** As placas de km do KMZ do cliente guardadas no arquivo de teste do app: [km, lat, lng]. */
const FIXTURE = JSON.parse(readFileSync(`${CAMPO}src/lib/__fixtures__/eixos-br060-br452.json`, 'utf8'))
const PLACAS = Object.fromEntries(FIXTURE.map((e) => [e.nome, e.placas]))
/** Um ponto na rodovia pelo km, entre as duas placas vizinhas (em linha reta: estradas quase retas em 1 km). */
function pontoNoKm(br, km) {
  const p = PLACAS[br]
  const i = p.findIndex((x) => x[0] > km) - 1
  const a = p[Math.max(0, i)]
  const b = p[Math.max(1, i + 1)]
  const t = (km - a[0]) / (b[0] - a[0])
  return { latitude: a[1] + (b[1] - a[1]) * t, longitude: a[2] + (b[2] - a[2]) * t, accuracy: 5 }
}
function metros(a, b) {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371008.8 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

/** Uma foto de evidência de mentira (JPEG feito no navegador, com o texto escrito nela). */
async function jpeg(page, texto, cor) {
  const b64 = await page.evaluate(
    async ([t, c]) => {
      const canvas = new OffscreenCanvas(1200, 900)
      const g = canvas.getContext('2d')
      g.fillStyle = c
      g.fillRect(0, 0, 1200, 900)
      g.fillStyle = '#ffffff'
      g.font = 'bold 72px sans-serif'
      g.fillText(t, 60, 450)
      g.font = '36px sans-serif'
      g.fillText('foto de evidência do cliente (teste)', 60, 530)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (const x of bytes) s += String.fromCharCode(x)
      return btoa(s)
    },
    [texto, cor]
  )
  return Buffer.from(b64, 'base64')
}

async function cadastrar(page) {
  cad.empresa = await fn('create-empresa', { nome: `Tarefas E2E ${STAMP}` })
  await q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave: 'conserva', valor: true }).select())
  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Conserva pelo organograma (teste ${STAMP})`, codigo: `TAR-${STAMP}` })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })

  // a rodovia: o mesmo eixo da cópia local (traçado, comprimento, numeração), com os lados e os marcos das placas
  const origem = sqlJson(`select json_build_object('nome', t.nome, 'geometry_geojson', t.geometry_geojson,
      'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
      'unidade_espaco_padrao', t.unidade_espaco_padrao, 'marcador_valor_inicial', t.marcador_valor_inicial,
      'geometry_sentido', t.geometry_sentido)
    from obra_trecho t join obras o on o.id = t.obra_id where o.codigo = '6.508' and t.nome = 'BR-452'`)
  if (!origem) throw new Error('a cópia local da 6.508 não tem o local BR-452')
  const [br] = await q('obra_trecho', (x) =>
    x.insert({ obra_id: OC, ordem: 0, ...origem, lado_rotulos: { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' } }).select('id')
  )
  cad.br452 = br.id
  await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: PLACAS['BR-452'].map(([km, lat, lng]) => ({ km, lat, lng })) })

  // o organograma: contrato, serviços, dois tipos (cada um com o seu pacote), encarregado e duas equipes; a conta
  // que entra no app é a da primeira equipe
  const [contrato] = await q('obra_contrato', (t) => t.insert({ obra_id: OC, numero: '10', nome: 'Conserva' }).select())
  const servico = (s) => rpc('conserva_servico_salvar', { _obra_id: OC, _servico: s })
  cad.sRoc = await servico({ descricao: 'Roçada manual', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true })
  cad.sPoda = await servico({ descricao: 'Poda de árvores', unidade: 'un', modo_medicao: 'contagem' })
  cad.sCap = await servico({ descricao: 'Capina química', unidade: 'km', modo_medicao: 'extensao', medida_fator: 0.001 })
  const tRoc = await rpc('conserva_tipo_salvar', { _obra_id: OC, _tipo: {
    nome: 'ROÇADA MANUAL', layout: 'area_lado', executor: 'equipe', servicos: [{ item_orcamentario_id: cad.sRoc }, { item_orcamentario_id: cad.sPoda }] } })
  const tCap = await rpc('conserva_tipo_salvar', { _obra_id: OC, _tipo: {
    nome: 'CAPINA QUIMICA', layout: 'extensao', executor: 'equipe', servicos: [{ item_orcamentario_id: cad.sCap }] } })
  const [enc] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'José Encarregado' }).select())

  const email = `equipe.tarefas.${STAMP}@e2e.local`
  const senha = `Campo-${STAMP}-123`
  cad.apontador = await fn('create-usuario', { email, nome: 'Roçada manual 01', role: 'apontador', empresa_id: cad.empresa.id, password: senha })
  // a conta nasce com senha provisória (0092): a de teste entra direto, sem a tela de definir a senha
  sql(`update profiles set trocar_senha = false where id = '${cad.apontador.id}'`)
  cad.login = { email, senha }
  cad.equipe = await rpc('conserva_equipe_salvar', { _obra_id: OC, _equipe: {
    nome: 'ROÇADA MANUAL 01', frente_id: tRoc, contrato_id: contrato.id, encarregado_id: enc.id, user_id: cad.apontador.id } })
  await rpc('conserva_equipe_salvar', { _obra_id: OC, _equipe: { nome: 'CAPINA QUIMICA 01', frente_id: tCap, contrato_id: contrato.id, encarregado_id: enc.id } })
  const acesso = Number(sql(`select count(*) from obra_permissoes where obra_id = '${OC}' and user_id = '${cad.apontador.id}'`))
  check('cadastro: organograma com 2 tipos e 2 equipes; a conta da equipe ganha a obra', acesso === 1)

  // o tipo de demanda e a foto de evidência no bucket
  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'TRO', descricao: 'Termo de registro de ocorrência', prazo_horas: 24 }] })
  const key = `${cad.empresa.id}/${OC}/demanda/${randomUUID()}.jpg`
  const corpo = await jpeg(page, 'ITEM 1 · VEGETAÇÃO', '#2f6b3a')
  const { error } = await sb.storage.from(BUCKET).upload(key, corpo, { contentType: 'image/jpeg' })
  if (error) throw new Error(`upload da evidência: ${error.message}`)
  cad.arquivos.push(key)

  // a demanda: 2 itens da equipe, cada um com o seu serviço; o 2º vale para os dois lados
  cad.demanda = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo: 'TRO',
      numero: NUMERO,
      descricao: 'Vegetação',
      origem: 'Fiscal',
      itens: [
        { ordem: 1, equipe_id: cad.equipe, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD'], km_inicial: 100.2, km_final: 100.9,
          elemento: 'VEGETAÇÃO ALTA', acao: 'ROÇAR', evidencias: [{ storage_key: key, mime: 'image/jpeg', size_bytes: corpo.length, width: 1200, height: 900 }] },
        { ordem: 2, equipe_id: cad.equipe, item_orcamentario_id: cad.sPoda, trecho_id: br.id, lados: ['LD', 'LE'], km_inicial: 50.3,
          elemento: 'ÁRVORE', acao: 'PODAR' }
      ]
    }
  })
  const itens = sqlJson(`select json_agg(json_build_object('id', id, 'ordem', ordem) order by ordem) from demanda_item where demanda_id = '${cad.demanda}'`)
  cad.itens = Object.fromEntries(itens.map((i) => [i.ordem, i]))
  check('cadastro: demanda com 2 itens da equipe, cada um com o seu serviço', itens.length === 2)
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
              ok(c.result.map((x) => {
                // sem os arquivos (não atravessam para o Node)
                const { fileData, fileBlob, ...resto } = x
                return { ...resto, temArquivo: !!(fileData || fileBlob), bytes: fileData?.byteLength ?? x.bytes }
              }))
          })
        : []
    banco.close()
    return saida
  }, tabelas)
const folha = (page) => page.getByRole('dialog').last()
async function escolher(page, campo, item) {
  await page.getByRole('button', { name: campo }).first().click()
  const f = folha(page)
  await f.waitFor()
  await page.waitForTimeout(250)
  await f.getByRole('button', { name: item }).first().click()
  await page.waitForTimeout(200)
}
const achadosAxe = []
async function rodarAxe(page, nome) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  for (const v of r.violations) achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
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
async function abrirItem(page, ordem) {
  await page.locator(`[data-testid=item-demanda][data-item="${cad.itens[ordem].id}"]`).click()
  await page.waitForURL(`${BASE}/demandas/${cad.itens[ordem].id}`)
  await page.getByTestId('situacao-do-atendimento').waitFor()
}
const semFolha = (page) => esperar(async () => (await page.getByRole('dialog').count()) === 0, 4000)
const seta = (page) => page.getByRole('button', { name: 'Voltar', exact: true }).first()

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
let page = null
try {
  const rascunho = await browser.newPage()
  await cadastrar(rascunho)
  await rascunho.close()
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
          texto: d.text,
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
  const URL_LISTA = `${BASE}/demandas`
  const URL_ITEM = `${BASE}/demandas/${cad.itens[1].id}`
  const URL_SESSAO = `${BASE}/producao/session`
  const URL_FOTO = `${BASE}/fotos/capture`

  // ── entrada: sem o cartão Fotos ──
  await page.goto(`${BASE}/login`)
  await page.fill('#email', cad.login.email)
  await page.fill('#senha', cad.login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const cartao = page.getByTestId('card-demandas')
  await cartao.waitFor({ timeout: 30000 })
  await esperar(async () => (await page.getByTestId('situacao-sem-sinal').getAttribute('data-situacao')) === 'pronto', 30000)
  await esperar(async () => /2 itens pendentes/.test(await texto(cartao)), 15000)
  const inicio = await texto(page.locator('main'))
  check(
    'entrada: sem o cartão Fotos; Produção e Demandas (2 pendentes) continuam',
    (await page.getByTestId('card-fotos').count()) === 0 && !/Fotos/.test(inicio) && /Produção/.test(inicio) && /2 itens pendentes/.test(await texto(cartao)),
    inicio.slice(0, 220)
  )
  await temas(page, '01_entrada')

  // ── o item: sem "Iniciar atendimento"; "Concluir" diz o que falta ──
  await cartao.click()
  await page.waitForURL(URL_LISTA)
  await abrirItem(page, 1)
  const concluir = page.getByTestId('concluir-tarefa')
  const falta = async () => ((await page.getByTestId('falta-para-concluir').count()) ? await texto(page.getByTestId('falta-para-concluir')) : '')
  check(
    'item: não há "Iniciar atendimento" nem "Marcar como atendido"; "Concluir" travado diz o que falta',
    (await page.getByRole('button', { name: 'Iniciar atendimento' }).count()) === 0 &&
      (await page.getByRole('button', { name: 'Marcar como atendido' }).count()) === 0 &&
      (await concluir.isDisabled()) && (await falta()) === 'Falta lançar a produção e tirar a foto.',
    await falta()
  )
  await temas(page, '02_item_o_que_falta')

  // ── voltar no meio da produção: sempre para o item ──
  await page.getByRole('button', { name: 'Lançar a produção' }).click()
  await page.waitForURL(`${BASE}/producao/setup`)
  await seta(page).click()
  await page.waitForURL(URL_ITEM)
  await page.getByRole('button', { name: 'Lançar a produção' }).click()
  await page.waitForURL(`${BASE}/producao/setup`)
  const preparo = await texto(page.locator('main'))
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.waitForURL(URL_SESSAO)
  // a sessão aberta pelo item já abre o formulário do serviço dele, com o km e o lado do item
  await page.getByLabel('Km inicial *', { exact: true }).waitFor()
  const form = {
    kmIni: await page.getByLabel('Km inicial *', { exact: true }).inputValue(),
    kmFim: await page.getByLabel('Km final *', { exact: true }).inputValue(),
    leste: await folha(page).getByRole('radio', { name: 'Leste' }).getAttribute('aria-checked')
  }
  await page.waitForTimeout(300)
  await page.goBack()
  await semFolha(page)
  check(
    'a sessão do item abre o formulário do serviço dele com o km e o lado; o voltar do aparelho fecha o formulário e fica na sessão',
    form.kmIni === '100+200' && form.kmFim === '100+900' && form.leste === 'true' && (await page.getByRole('dialog').count()) === 0 && page.url() === URL_SESSAO,
    curto(form)
  )
  await seta(page).click()
  await page.waitForURL(URL_ITEM)
  await page.getByTestId('situacao-do-atendimento').waitFor()
  await page.goBack()
  await page.waitForURL(URL_LISTA)
  await page.goBack()
  await page.waitForURL(`${BASE}/`)
  check(
    'voltar: do preparo e da sessão de produção (sem lançar) a seta cai no item; o voltar do aparelho, dali, cai na lista e depois na entrada',
    page.url() === `${BASE}/` && /ROÇADA MANUAL 01/i.test(preparo) && new RegExp(`TRO ${NUMERO} · item 1`, 'i').test(preparo),
    preparo.slice(0, 200)
  )
  await cartao.click()
  await page.waitForURL(URL_LISTA)
  await seta(page).click()
  await page.waitForURL(`${BASE}/`)
  const pilha = await page.evaluate(() => window.history.length)
  await cartao.click()
  await page.waitForURL(URL_LISTA)
  check('a seta da lista volta no histórico: abrir a lista de novo não empilha telas', (await page.evaluate(() => window.history.length)) === pilha, `${pilha}`)

  // ── a produção pelo item: serviços do pacote, o voltar do aparelho fecha as folhas ──
  await abrirItem(page, 1)
  await page.getByRole('button', { name: 'Lançar a produção' }).click()
  await page.waitForURL(`${BASE}/producao/setup`)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.waitForURL(URL_SESSAO)
  await page.getByLabel('Km inicial *', { exact: true }).waitFor()
  await folha(page).getByRole('button', { name: 'Fechar' }).first().click()
  await semFolha(page)
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  await folha(page).waitFor()
  await page.waitForTimeout(300)
  const servicosDaSessao = await texto(folha(page))
  await page.goBack()
  await semFolha(page)
  check(
    'produção: a lista de serviços é o pacote do tipo da equipe; o voltar do aparelho fecha a lista e fica na sessão',
    /Roçada manual/.test(servicosDaSessao) && /Poda de árvores/.test(servicosDaSessao) && !/Capina química/.test(servicosDaSessao) &&
      (await page.getByRole('dialog').count()) === 0 && page.url() === URL_SESSAO,
    servicosDaSessao.slice(0, 160)
  )
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  await folha(page).getByRole('button', { name: /Roçada manual/ }).click()
  await page.getByLabel('Largura (m) *').fill('4')
  await folha(page).getByRole('button', { name: 'Adicionar lançamento' }).click()
  await page.getByRole('button', { name: /Finalizar sessão \(1\)/ }).click()
  await page.waitForURL(URL_ITEM)
  await page.getByTestId('producoes-ligadas').waitFor()
  check(
    'ao finalizar volta ao item com o lançamento ligado; agora falta só a foto',
    /1 lançamento de produção ligado/.test(await texto(page.getByTestId('producoes-ligadas'))) && (await concluir.isDisabled()) && (await falta()) === 'Falta tirar a foto.',
    await falta()
  )
  await page.goBack()
  await page.waitForURL(URL_LISTA)
  check('depois de lançar, o voltar do aparelho cai na lista de demandas (nenhuma tela de produção fica na pilha)', page.url() === URL_LISTA)
  await abrirItem(page, 1)

  // ── a foto pelo item: a seta volta para o item; o serviço já vem; a lista é o pacote da equipe ──
  await page.getByRole('button', { name: 'Fotografar a correção' }).first().click()
  await page.waitForURL(URL_FOTO)
  await seta(page).click()
  await page.waitForURL(URL_ITEM)
  await page.getByRole('button', { name: 'Fotografar a correção' }).first().click()
  await page.waitForURL(URL_FOTO)
  await ctx.setGeolocation(pontoNoKm('BR-452', 100.3))
  await page.waitForTimeout(3500)
  await page.getByRole('button', { name: 'Tirar foto', exact: true }).click()
  await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
  await page.waitForTimeout(900)
  const campoServico = page.getByRole('button', { name: /^Serviço/ }).first()
  const servicoDaFoto = await texto(campoServico)
  await campoServico.click()
  await folha(page).waitFor()
  await page.waitForTimeout(300)
  const servicosDaFoto = await texto(folha(page))
  await page.goBack()
  await semFolha(page)
  check(
    'foto: o serviço do item já vem escolhido; a lista de serviços é o pacote da equipe; o voltar do aparelho fecha a lista e a foto continua na tela',
    /Roçada manual/.test(servicoDaFoto) && /Roçada manual/.test(servicosDaFoto) && /Poda de árvores/.test(servicosDaFoto) && !/Capina química/.test(servicosDaFoto) &&
      page.url() === URL_FOTO && (await page.getByAltText("Foto com marca d'água").count()) === 1,
    `${servicoDaFoto} · ${servicosDaFoto.slice(0, 120)}`
  )
  await temas(page, '03_foto_com_o_servico', { axe: false })
  await page.getByRole('button', { name: 'Salvar foto' }).click()
  await page.waitForURL(URL_ITEM)
  await page.getByTestId('situacao-do-atendimento').waitFor()

  // ── concluir em um toque ──
  const liberou = await esperar(async () => !(await concluir.isDisabled()), 8000)
  check('com a produção e a foto, "Concluir" libera e não sobra aviso do que falta', liberou && (await falta()) === '')
  await temas(page, '04_item_pronto')
  await concluir.click()
  const tela = page.getByTestId('tarefa-concluida')
  await tela.waitFor()
  await esperar(async () => /Compartilhar com a foto/.test(await texto(tela)), 8000)
  const concluido = await texto(tela)
  const envio = await texto(page.getByTestId('envio-da-tarefa'))
  check(
    'um toque: sem folha de observação; a tela "Concluído" diz o envio e oferece compartilhar com a foto (sem "Copiar o texto")',
    /Concluído/i.test(concluido) && (await page.getByLabel('Observação').count()) === 0 && /^(Enviado\.|Enviando agora\.)$/.test(envio) &&
      /Compartilhar com a foto/.test(concluido) && /Voltar para as demandas/.test(concluido) && !/Copiar o texto/.test(concluido),
    concluido.slice(0, 200)
  )
  await temas(page, '05_concluido')
  await tela.getByRole('button', { name: /^Compartilhar com a foto/ }).click()
  await esperar(async () => !!(await page.evaluate(() => window.__compartilhado ?? null)), 5000)
  const compartilhado = await page.evaluate(() => window.__compartilhado ?? null)
  check(
    'compartilhar (Web Share): a foto da correção (JPEG) e o texto do item',
    compartilhado?.arquivos?.length === 1 && compartilhado.arquivos[0].tipo === 'image/jpeg' && compartilhado.arquivos[0].tamanho > 10000 &&
      new RegExp(`^TRO ${NUMERO} · item 1 · BR-452 km 100,2 a 100,9 Leste · `).test(compartilhado.texto ?? ''),
    curto(compartilhado)
  )
  await tela.getByRole('button', { name: 'Voltar para as demandas' }).click()
  await page.waitForURL(URL_LISTA)
  await page.goBack()
  await page.waitForURL(`${BASE}/`)
  check('"Voltar para as demandas" cai na lista; o voltar do aparelho, dali, cai na entrada', page.url() === `${BASE}/`)

  // ── no banco ──
  await esperar(async () => sql(`select situacao from demanda_item where id = '${cad.itens[1].id}'`) === 'atendido', 30000)
  await esperar(async () => Number(sql(`select count(*) from acompanhamento_foto where demanda_item_id = '${cad.itens[1].id}' and papel = 'correcao'`)) === 1, 30000)
  const b = sqlJson(`select json_build_object('situacao', i.situacao, 'obs', i.obs_atendimento, 'por', i.atendido_por,
      'producoes', (select count(*) from acompanhamento_producao p where p.demanda_item_id = i.id),
      'fotos', (select coalesce(json_agg(f.item_orcamentario_id), '[]'::json) from acompanhamento_foto f where f.demanda_item_id = i.id and f.papel = 'correcao'))
    from demanda_item i where i.id = '${cad.itens[1].id}'`)
  check(
    'no banco: o item atendido pela conta da equipe, sem observação, com 1 lançamento e a foto da correção no serviço do item',
    b.situacao === 'atendido' && !b.obs && b.por === cad.apontador.id && b.producoes === 1 && b.fotos.length === 1 && b.fotos[0] === cad.sRoc,
    curto(b)
  )

  // ── o item atendido: compartilhar de novo, sem "Copiar o texto"; o voltar do aparelho fecha a folha ──
  await cartao.waitFor()
  await cartao.click()
  await page.waitForURL(URL_LISTA)
  await abrirItem(page, 1)
  await page.getByRole('button', { name: 'Compartilhar', exact: true }).click()
  await folha(page).waitFor()
  await esperar(async () => /Compartilhar com a foto/.test(await texto(folha(page))), 8000)
  const folhaComp = await texto(folha(page))
  await page.goBack()
  await semFolha(page)
  check(
    'item atendido: a folha de compartilhar não tem "Copiar o texto"; o voltar do aparelho fecha a folha e fica no item',
    /Compartilhar com a foto/.test(folhaComp) && !/Copiar o texto/.test(folhaComp) && (await page.getByRole('dialog').count()) === 0 && page.url() === URL_ITEM,
    folhaComp.slice(0, 160)
  )

  // ── o item 2 (dois lados, outro serviço): "Concluir" travado até lançar e fotografar ──
  await seta(page).click()
  await page.waitForURL(URL_LISTA)
  await abrirItem(page, 2)
  check('item 2: "Concluir" travado com o que falta', (await concluir.isDisabled()) && (await falta()) === 'Falta lançar a produção e tirar a foto.', await falta())

  // ── a entrada continua sem o cartão Fotos depois de enviar ──
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await cartao.waitFor()
  await esperar(async () => /1 item pendente/.test(await texto(cartao)), 15000)
  check('entrada depois do envio: 1 item pendente e nenhum cartão Fotos', /1 item pendente/.test(await texto(cartao)) && (await page.getByTestId('card-fotos').count()) === 0, await texto(cartao))

  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  check('axe: nenhum achado nas telas capturadas', achadosAxe.length === 0, achadosAxe.slice(0, 6).join(' | '))
  await ctx.close()
} catch (e) {
  falhas++
  console.log('✗ exceção no roteiro:', String(e?.message ?? e).split('\n')[0])
  // onde parou: a tela e o texto dela
  if (page) {
    try {
      await page.screenshot({ path: `${S}/erro.png` })
      console.log(`  tela: ${page.url()} · ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400)}`)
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

console.log(achadosAxe.length ? `axe: ${achadosAxe.length} achado(s)\n  ${achadosAxe.join('\n  ')}` : 'axe: nenhum achado nas telas capturadas')
console.log(`capturas em ${S}`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)

/** Apaga o que o roteiro criou no banco local: obra (com demandas, lançamentos e fotos), arquivos, apontador e empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      // as fotos registradas saem com a obra (delete-obra); as que só subiram ao bucket saem aqui
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (demandas, lançamentos e fotos)')
      const { data: sobra } = await sb.storage.from(BUCKET).list(`${cad.empresa.id}/${cad.obra.id}/demanda`, { limit: 1000 })
      const resto = [...new Set([...cad.arquivos, ...(sobra ?? []).map((o) => `${cad.empresa.id}/${cad.obra.id}/demanda/${o.name}`)])]
      if (resto.length) await sb.storage.from(BUCKET).remove(resto)
      feito.push('arquivos do bucket')
    }
    if (cad.apontador) {
      await fn('delete-usuario', { id: cad.apontador.id })
      feito.push('conta da equipe')
    }
    if (cad.empresa) {
      sql(`delete from empresa_capacidade where empresa_id = '${cad.empresa.id}'; delete from empresas where id = '${cad.empresa.id}'`)
      feito.push('empresa')
    }
    console.log(`limpeza: ${feito.join(', ') || 'nada a apagar'}`)
  } catch (e) {
    falhas++
    console.log(`✗ limpeza (feito: ${feito.join(', ') || 'nada'}): ${e?.message ?? e}`)
  }
}
