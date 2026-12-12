// AS TAREFAS no app de campo, na obra de conserva montada pelo organograma (encarregado ▸ equipes), de ponta a
// ponta, no build de produção com o service worker (vite preview na 5184, feito com VITE_SUPABASE_URL e
// VITE_SUPABASE_ANON_KEY do stack local) e o banco local. A conta que entra é a da equipe.
//
// O que prova:
//   - a entrada do app é a lista do que falta fazer ("Para fazer"), no lugar dos cartões Produção, Demandas,
//     Programação e Fotos, sem campo de equipe quando não há o que escolher e sem os atendidos (fica o contador
//     "Enviados hoje"); o botão "Lançar produção sem tarefa" fica no rodapé;
//   - a tarefa é uma tela só, sem rolagem (medida em 360 × 640, com a foto do pedido, vários lançamentos, o lado que
//     falta e várias fotos): o pedido em cima, 1 Produção, 2 Fotos e "Concluir", que diz o que falta;
//   - a produção abre numa folha por cima da tarefa (o endereço não muda): o serviço, o km e os lados são os do item,
//     já no lado que falta; "Salvar produção" lança e fecha. Vários lançamentos na mesma tarefa; o que ainda não foi
//     enviado abre para corrigir ou excluir; o voltar do aparelho só fecha a folha;
//   - a foto não pergunta nada ("Refazer" ou "Usar foto"), volta para a tarefa, e a tarefa aceita várias; a foto ainda
//     não enviada pode ser excluída;
//   - "Concluir" é um toque: a tela "Concluído" compartilha as fotos com o texto (Web Share) e volta para a entrada,
//     de onde a tarefa saiu;
//   - uma tarefa inteira sem internet (produção, foto, concluir): fica "aguardando envio" e sobe quando a rede volta;
//   - no banco: os itens atendidos pela conta da equipe, sem observação, com os lançamentos (com o lado) e as fotos da
//     correção (no serviço do item) ligados; a lista do app deixa de trazer os atendidos (0113);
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

  // a demanda: 2 itens da equipe, cada um com o seu serviço; o 1º pede a roçada nos dois lados da pista
  cad.demanda = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo: 'TRO',
      numero: NUMERO,
      descricao: 'Vegetação',
      origem: 'Fiscal',
      itens: [
        { ordem: 1, equipe_id: cad.equipe, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD', 'LE'], km_inicial: 100.2, km_final: 100.9,
          elemento: 'VEGETAÇÃO ALTA', acao: 'ROÇAR', evidencias: [{ storage_key: key, mime: 'image/jpeg', size_bytes: corpo.length, width: 1200, height: 900 }] },
        { ordem: 2, equipe_id: cad.equipe, item_orcamentario_id: cad.sPoda, trecho_id: br.id, lados: ['LD'], km_inicial: 50.3,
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
/** "Usar minha posição" num campo do formulário, com o celular num ponto: espera a leitura nova (o eixo, "longe" ou o motivo). */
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
async function abrirItem(page, ordem) {
  await page.locator(`[data-testid=item-demanda][data-item="${cad.itens[ordem].id}"]`).click()
  await page.waitForURL(`${BASE}/demandas/${cad.itens[ordem].id}`)
  await page.getByTestId('tela-tarefa').waitFor()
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
  const URL_LISTA = `${BASE}/`
  const URL_ITEM = `${BASE}/demandas/${cad.itens[1].id}`
  const URL_ITEM2 = `${BASE}/demandas/${cad.itens[2].id}`
  const URL_FOTO = `${BASE}/fotos/capture`
  const GRANDE = { width: 390, height: 844 }
  const PEQUENO = { width: 360, height: 640 }

  const concluir = page.getByTestId('concluir-tarefa')
  const falta = async () => ((await page.getByTestId('falta-para-concluir').count()) ? await texto(page.getByTestId('falta-para-concluir')) : '')
  const linhas = () =>
    page.getByTestId('passo-producao').getByTestId('linha-de-producao').evaluateAll((els) => els.map((e) => ({ lado: e.dataset.lado, envio: e.dataset.envio, texto: e.innerText.replace(/\s+/g, ' ').trim() })))
  const ladosQueFaltam = () => page.getByTestId('lado-que-falta').evaluateAll((els) => els.map((e) => e.dataset.lado))
  const miniaturas = () => page.getByTestId('miniatura-da-foto').count()
  const fotosEnviadas = () => page.getByTestId('miniatura-da-foto').evaluateAll((els) => els.every((e) => e.dataset.envio === 'enviado'))
  const passo = async (id) => ({ atual: await page.getByTestId(id).getAttribute('data-atual'), feito: await page.getByTestId(id).getAttribute('data-feito') })
  /** A tela da tarefa cabe na janela: a página não rola, o miolo não rola e "Concluir" está à vista. */
  const medir = (ultimo = '[data-testid=concluir-tarefa]') =>
    page.evaluate((ultimo) => {
      const corpo = document.querySelector('[data-testid=corpo-da-tarefa]')
      const botao = document.querySelector(ultimo)?.getBoundingClientRect()
      // texto cortado com reticências: o que não coube na largura
      const cortado = (el) => !!el && el.scrollWidth > el.clientWidth + 1
      return {
        tituloCortado: cortado(document.querySelector('[data-testid=tela-tarefa] h1')),
        fotoCortado: cortado(document.querySelector('[data-testid=tirar-foto] span')),
        janela: [window.innerWidth, window.innerHeight],
        pagina: document.documentElement.scrollHeight,
        corpo: corpo ? [corpo.scrollHeight, corpo.clientHeight] : null,
        concluirAte: botao ? Math.round(botao.bottom) : null
      }
    }, ultimo)
  const cabe = (m) =>
    m.pagina <= m.janela[1] && !!m.corpo && m.corpo[0] <= m.corpo[1] && m.concluirAte != null && m.concluirAte <= m.janela[1] &&
    !m.tituloCortado && !m.fotoCortado
  async function noCelularPequeno(nome, ultimo) {
    await page.setViewportSize(PEQUENO)
    await page.waitForTimeout(300)
    const m = await medir(ultimo)
    await page.screenshot({ path: `${S}/${nome}_360x640.png` })
    await page.setViewportSize(GRANDE)
    await page.waitForTimeout(200)
    return m
  }
  /** Abre a folha da produção pela tarefa (o endereço não muda). */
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
  async function fotografar(urlDaTarefa, { capturar = null } = {}) {
    await page.getByTestId('tirar-foto').click()
    await page.waitForURL(URL_FOTO)
    await page.getByRole('button', { name: 'Tirar foto', exact: true }).click({ timeout: 30000 })
    await page.getByTestId('foto-direta').waitFor()
    await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
    await esperar(async () => !(await page.getByTestId('usar-foto').isDisabled()), 15000)
    if (capturar) await capturar()
    await page.getByTestId('usar-foto').click()
    await page.waitForURL(urlDaTarefa)
    await page.getByTestId('tela-tarefa').waitFor()
  }

  // ── entrada: a lista do que falta fazer, no lugar dos cartões ──
  await page.goto(`${BASE}/login`)
  await page.fill('#email', cad.login.email)
  await page.fill('#senha', cad.login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const paraFazer = page.getByTestId('para-fazer')
  await paraFazer.waitFor({ timeout: 30000 })
  await esperar(async () => (await page.getByTestId('situacao-sem-sinal').getAttribute('data-situacao')) === 'pronto', 30000)
  await esperar(async () => /Para fazer · 2/i.test(await texto(paraFazer)), 15000)
  await page.locator('[data-testid=item-demanda]').first().waitFor()
  const inicio = await texto(page.locator('main'))
  const botaoSemTarefa = page.getByTestId('lancar-sem-tarefa')
  check(
    'entrada: a lista "Para fazer · 2" no lugar dos cartões (nem Produção, nem Demandas, nem Programação, nem Fotos, nem Viagens)',
    /Para fazer · 2/i.test(inicio) && (await page.locator('[data-testid^="card-"]').count()) === 0 && !/Viagens|Fotos|Serviços executados no dia/.test(inicio) &&
      (await page.getByTestId('tarefa').count()) === 2,
    inicio.slice(0, 260)
  )
  check(
    'entrada: sem campo de equipe (a conta vê uma só), sem a seção dos atendidos, sem contador ainda; o botão "Lançar produção sem tarefa" no rodapé',
    !/Atendidos nos últimos 7 dias/.test(inicio) && (await page.getByRole('button', { name: /^(Grupo \/ equipe|Equipe|Tipo)/ }).count()) === 0 &&
      (await page.getByTestId('enviados-hoje').count()) === 0 && /^Lançar produção sem tarefa$/.test(await texto(botaoSemTarefa)) && (await botaoSemTarefa.isEnabled()),
    await texto(botaoSemTarefa)
  )
  await temas(page, '01_entrada_para_fazer')

  // ── a tarefa: uma tela, os dois passos e "Concluir" dizendo o que falta ──
  await abrirItem(page, 1)
  await page.getByTestId('foto-evidencia').waitFor({ timeout: 20000 })
  const tarefa0 = await texto(page.getByTestId('tela-tarefa'))
  const mapa = page.getByTestId('abrir-no-mapa')
  const ponto = { lat: Number(await mapa.getAttribute('data-lat')), lng: Number(await mapa.getAttribute('data-lng')) }
  const esperado = pontoNoKm('BR-452', 100.2)
  const longe = metros(ponto, { lat: esperado.latitude, lng: esperado.longitude })
  check(
    'tarefa: o pedido (foto, o que fazer, onde, mapa no km do item), 1 Produção em destaque, 2 Fotos e "Concluir" travado dizendo o que falta; nada de "Iniciar atendimento", "Marcar como atendido" ou situação',
    /ROÇAR/i.test(await texto(page.getByTestId('o-que-fazer'))) && /BR-452/.test(await texto(page.getByTestId('onde-fica'))) && longe < 150 &&
      (await passo('passo-producao')).atual === 'sim' && (await passo('passo-fotos')).atual === 'nao' &&
      (await concluir.isDisabled()) && (await falta()) === 'Falta lançar a produção e tirar a foto.' &&
      !/Iniciar atendimento|Marcar como atendido|Fotografar a correção|Situação|Em atendimento/i.test(tarefa0) &&
      (await ladosQueFaltam()).join() === 'LD,LE',
    `${Math.round(longe)} m · ${tarefa0.slice(0, 260)}`
  )
  await temas(page, '03_tarefa_o_que_falta')
  const m0 = await noCelularPequeno('03_tarefa_o_que_falta')
  check('sem rolagem em 360 × 640: a tarefa por começar cabe na tela', cabe(m0), curto(m0))

  // ── detalhes: a folha por cima; o voltar do aparelho só fecha a folha ──
  await page.getByTestId('abrir-detalhes').click()
  await page.getByTestId('detalhes-da-tarefa').waitFor()
  await page.waitForTimeout(300)
  const detalhes = await texto(page.getByTestId('detalhes-da-tarefa'))
  await temas(page, '04_detalhes')
  await page.goBack()
  await semFolha(page)
  check(
    'detalhes: o pedido inteiro (prazo, de quem veio, serviço) numa folha por cima; o voltar do aparelho fecha a folha e fica na tarefa',
    /Prazo/.test(detalhes) && /Fiscal/.test(detalhes) && /Roçada manual/.test(detalhes) && page.url() === URL_ITEM && (await page.getByRole('dialog').count()) === 0,
    detalhes.slice(0, 200)
  )

  // ── a produção: folha por cima da tarefa, com o que o item já sabe ──
  await abrirFolhaDaProducao()
  const form = {
    url: page.url(),
    titulo: (await texto(folha(page))).slice(0, 60),
    kmIni: await page.getByLabel('Km inicial *', { exact: true }).inputValue(),
    kmFim: await page.getByLabel('Km final *', { exact: true }).inputValue(),
    lados: await folha(page).getByRole('radiogroup', { name: 'Lado *' }).getByRole('radio').allInnerTexts(),
    leste: await folha(page).getByRole('radio', { name: 'Leste' }).getAttribute('aria-checked'),
    dias: await folha(page).getByRole('radiogroup', { name: 'Dia' }).getByRole('radio').allInnerTexts(),
    hoje: await folha(page).getByRole('radio', { name: 'Hoje' }).getAttribute('aria-checked'),
    semSessao: (await page.getByRole('button', { name: /Adicionar serviço|Finalizar sessão|Continuar/ }).count()) === 0
  }
  check(
    'produção: a folha abre por cima da tarefa (o endereço não muda) com o serviço do item, o km dele, só os lados dele (já no que falta) e o dia de hoje',
    form.url === URL_ITEM && /Roçada manual/.test(form.titulo) && form.kmIni === '100+200' && form.kmFim === '100+900' &&
      form.lados.join('|') === 'Leste|Oeste' && form.leste === 'true' && form.dias.length === 2 && form.dias[0] === 'Hoje' && /^Ontem/.test(form.dias[1]) && form.hoje === 'true' && form.semSessao,
    curto(form)
  )
  await temas(page, '05_folha_da_producao')
  await page.goBack()
  await semFolha(page)
  check('o voltar do aparelho fecha a folha da produção e fica na tarefa, sem lançar nada', page.url() === URL_ITEM && (await linhas()).length === 0 && (await page.getByTestId('tela-tarefa').count()) === 1)

  await abrirFolhaDaProducao()
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 1, 5000)
  const l1 = await linhas()
  check(
    'salvar lança e volta para a tarefa: uma linha (Leste · 0,28 ha), "Oeste" falta lançar, a produção com o visto e a vez da foto',
    page.url() === URL_ITEM && l1.length === 1 && l1[0].lado === 'LD' && /Leste/.test(l1[0].texto) && /0,28\s*ha/.test(l1[0].texto) &&
      (await ladosQueFaltam()).join() === 'LE' && (await passo('passo-producao')).feito === 'sim' && (await passo('passo-fotos')).atual === 'sim' &&
      (await falta()) === 'Falta tirar a foto.',
    `${curto(l1)} · ${await falta()}`
  )
  const fila1 = await guardado(page, ['out_producao', 'out_demanda'])
  check(
    'no aparelho: o lançamento foi direto para a fila de envio, ligado ao item (sem sessão de produção)',
    fila1.out_producao.length === 1 && fila1.out_demanda.some((r) => r.itemId === cad.itens[1].id && r.producaoAppUuid === fila1.out_producao[0].id),
    curto({ p: fila1.out_producao.length, d: fila1.out_demanda.map((r) => r.situacao) })
  )

  // o segundo lado: a folha já abre nele e marca o que está feito
  await abrirFolhaDaProducao()
  const form2 = {
    lados: await folha(page).getByRole('radiogroup', { name: 'Lado *' }).getByRole('radio').allInnerTexts(),
    oeste: await folha(page).getByRole('radio', { name: 'Oeste' }).getAttribute('aria-checked')
  }
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 2, 5000)
  check(
    'mais de uma produção na mesma tarefa: a folha abre no lado que falta ("Leste · feito"), e com os dois lados lançados nada mais falta',
    form2.lados.join('|') === 'Leste · feito|Oeste' && form2.oeste === 'true' && (await linhas()).map((l) => l.lado).join() === 'LD,LE' && (await ladosQueFaltam()).length === 0,
    `${curto(form2)} · ${curto(await linhas())}`
  )
  await esperar(async () => (await linhas()).every((l) => l.envio === 'enviado'), 30000)
  check(
    'com internet os lançamentos sobem sozinhos: as linhas passam a "Enviado" e não abrem mais para corrigir',
    (await linhas()).every((l) => l.envio === 'enviado') && (await page.getByTestId('passo-producao').locator('button[data-testid=linha-de-producao]').count()) === 0,
    curto(await linhas())
  )

  // ── a foto: sem perguntas; a seta da câmera volta para a tarefa ──
  await page.getByTestId('tirar-foto').click()
  await page.waitForURL(URL_FOTO)
  await seta(page).click()
  await page.waitForURL(URL_ITEM)
  await page.getByTestId('tela-tarefa').waitFor()
  await ctx.setGeolocation(pontoNoKm('BR-452', 100.3))
  let conferencia = null
  await fotografar(URL_ITEM, {
    capturar: async () => {
      conferencia = {
        texto: await texto(page.getByTestId('foto-direta')),
        campos: await page.getByRole('button', { name: /^(Serviço|Equipe|Local|Encarregado)/ }).count(),
        obs: await page.getByLabel('Observações').count()
      }
      await temas(page, '06_foto_sem_perguntas', { axe: false })
    }
  })
  await esperar(async () => (await miniaturas()) === 1, 5000)
  check(
    'foto: a conferência não pergunta nada (sem serviço, equipe, local ou observação), só "Refazer" e "Usar foto"; volta para a tarefa com a miniatura',
    conferencia?.campos === 0 && conferencia.obs === 0 && /Refazer/.test(conferencia.texto) && /Usar foto/.test(conferencia.texto) &&
      new RegExp(`TRO ${NUMERO} · item 1`).test(conferencia.texto) && (await miniaturas()) === 1 && (await passo('passo-fotos')).feito === 'sim',
    curto(conferencia)
  )
  await fotografar(URL_ITEM)
  await esperar(async () => (await miniaturas()) === 2, 5000)
  const liberou = await esperar(async () => !(await concluir.isDisabled()), 8000)
  check('mais de uma foto na mesma tarefa; com a produção e a foto, "Concluir" libera e não sobra aviso', (await miniaturas()) === 2 && liberou && (await falta()) === '')
  await temas(page, '07_tarefa_pronta')

  // ── sem internet: mais lançamentos e fotos; o que não foi enviado abre para corrigir e pode ser excluído ──
  await esperar(fotosEnviadas, 30000)
  await ctx.setOffline(true)
  await page.waitForTimeout(400)
  await abrirFolhaDaProducao()
  await folha(page).getByRole('radio', { name: /^Leste/ }).click()
  await page.getByLabel('Km final *', { exact: true }).fill('100+500')
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await abrirFolhaDaProducao()
  await folha(page).getByRole('radio', { name: /^Oeste/ }).click()
  await page.getByLabel('Km final *', { exact: true }).fill('100+400')
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await fotografar(URL_ITEM)
  await fotografar(URL_ITEM)
  await esperar(async () => (await page.getByTestId('fotos-a-mais').count()) === 1, 5000)
  const cheia = await texto(page.getByTestId('tela-tarefa'))
  check(
    'tela cheia: 4 lançamentos viram o total com "Ver todos" e os dois últimos (aguardando); 4 fotos viram 2 miniaturas e "+2", com o botão "Outra foto" inteiro',
    /4 lançamentos · 0,76\s*ha/.test(cheia) && /Ver todos/.test(cheia) && (await linhas()).length === 2 && (await linhas()).every((l) => l.envio === 'aguardando') &&
      (await miniaturas()) === 2 && /\+2/.test(await texto(page.getByTestId('fotos-a-mais'))) && /4 fotos/.test(await texto(page.getByTestId('passo-fotos'))),
    cheia.slice(0, 300)
  )
  await temas(page, '08_tarefa_cheia')
  const m1 = await noCelularPequeno('08_tarefa_cheia')
  check('sem rolagem em 360 × 640: a tarefa cheia (foto do pedido, 4 lançamentos, 4 fotos) cabe na tela', cabe(m1), curto(m1))

  await page.getByTestId('ver-todos-os-lancamentos').click()
  await page.getByTestId('lancamentos-da-tarefa').waitFor()
  await page.waitForTimeout(300)
  const todos = await page.getByTestId('lancamentos-da-tarefa').getByTestId('linha-de-producao').count()
  await temas(page, '09_todos_os_lancamentos')
  await page.goBack()
  await semFolha(page)
  // corrige o 3º (ainda no aparelho) e exclui o 4º
  await page.getByRole('button', { name: /^Leste.*corrigir$/ }).click()
  await page.getByTestId('salvar-lancamento').waitFor()
  await page.waitForTimeout(300)
  const larguraAntes = await page.getByLabel('Largura (m) *').inputValue()
  await page.getByLabel('Largura (m) *').fill('5')
  await salvarProducao()
  await esperar(async () => (await linhas()).some((l) => /0,15\s*ha/.test(l.texto)), 5000)
  const corrigido = await linhas()
  await page.getByRole('button', { name: /^Oeste.*corrigir$/ }).click()
  await page.getByTestId('salvar-lancamento').waitFor()
  await folha(page).getByRole('button', { name: 'Excluir lançamento' }).click()
  await semFolha(page)
  await esperar(async () => !/Ver todos/.test(await texto(page.getByTestId('passo-producao'))), 5000)
  const depoisDeExcluir = await linhas()
  check(
    'o lançamento ainda não enviado abre para corrigir (0,12 → 0,15 ha) e pode ser excluído; "Ver todos" lista os 4; o voltar do aparelho fecha a lista',
    todos === 4 && larguraAntes === '4' && corrigido.some((l) => l.lado === 'LD' && /0,15\s*ha/.test(l.texto)) &&
      depoisDeExcluir.length === 3 && depoisDeExcluir.filter((l) => l.envio === 'aguardando').length === 1,
    `${todos} · ${curto(corrigido)} · ${curto(depoisDeExcluir)}`
  )
  // a foto ainda não enviada pode ser excluída
  await page.getByTestId('miniatura-da-foto').last().click()
  await folha(page).waitFor()
  await page.waitForTimeout(300)
  await temas(page, '10_foto_aberta', { axe: false })
  await folha(page).getByRole('button', { name: 'Excluir esta foto' }).click()
  await semFolha(page)
  await esperar(async () => /3 fotos/.test(await texto(page.getByTestId('passo-fotos'))), 5000)
  check(
    'a foto ainda não enviada abre em tela cheia e pode ser excluída: ficam 3',
    (await miniaturas()) === 2 && /\+1/.test(await texto(page.getByTestId('fotos-a-mais'))) && /3 fotos/.test(await texto(page.getByTestId('passo-fotos')))
  )
  await ctx.setOffline(false)
  await esperar(async () => (await linhas()).every((l) => l.envio === 'enviado'), 30000)
  await esperar(fotosEnviadas, 30000)

  // ── concluir em um toque ──
  await concluir.click()
  const tela = page.getByTestId('tarefa-concluida')
  await tela.waitFor()
  await esperar(async () => /Compartilhar com as 3 fotos/.test(await texto(tela)), 8000)
  const concluido = await texto(tela)
  const envio = await texto(page.getByTestId('envio-da-tarefa'))
  check(
    'um toque: sem folha de observação; a tela "Concluído" diz o envio e oferece compartilhar com as 3 fotos (sem "Copiar o texto")',
    /Concluído/i.test(concluido) && (await page.getByLabel('Observação').count()) === 0 && /^(Enviado\.|Enviando agora\.)$/.test(envio) &&
      /Compartilhar com as 3 fotos/.test(concluido) && /Voltar para as tarefas/.test(concluido) && !/Copiar o texto/.test(concluido),
    concluido.slice(0, 200)
  )
  await temas(page, '11_concluido')
  await tela.getByRole('button', { name: /^Compartilhar com as 3 fotos/ }).click()
  await esperar(async () => !!(await page.evaluate(() => window.__compartilhado ?? null)), 5000)
  const compartilhado = await page.evaluate(() => window.__compartilhado ?? null)
  check(
    'compartilhar (Web Share): as 3 fotos da correção (JPEG) e o texto do item',
    compartilhado?.arquivos?.length === 3 && compartilhado.arquivos.every((a) => a.tipo === 'image/jpeg' && a.tamanho > 10000) &&
      new RegExp(`^TRO ${NUMERO} · item 1 · BR-452 km 100,2 a 100,9 `).test(compartilhado.texto ?? ''),
    curto(compartilhado)
  )
  // a tela "Concluído" continua de pé depois que o servidor recebe e a tarefa sai da lista
  await esperar(async () => sql(`select situacao from demanda_item where id = '${cad.itens[1].id}'`) === 'atendido', 30000)
  await esperar(async () => (await texto(page.getByTestId('envio-da-tarefa'))) === 'Enviado.', 15000)
  check(
    'a tela "Concluído" fica de pé depois que o servidor recebe (a tarefa já saiu da lista) e passa a "Enviado."',
    (await tela.count()) === 1 && (await texto(page.getByTestId('envio-da-tarefa'))) === 'Enviado.'
  )
  await tela.getByRole('button', { name: 'Voltar para as tarefas' }).click()
  await page.waitForURL(URL_LISTA)
  await esperar(async () => /Para fazer · 1/i.test(await texto(page.locator('main'))), 15000)
  const lista2 = await texto(page.locator('main'))
  check(
    'a tarefa concluída sai da lista: "Para fazer · 1" e o contador "Enviados hoje: 1"',
    /Para fazer · 1/i.test(lista2) && (await page.locator(`[data-testid=item-demanda][data-item="${cad.itens[1].id}"]`).count()) === 0 &&
      /^Enviados hoje: 1$/.test(await texto(page.getByTestId('enviados-hoje'))) && !/Atendido/.test(lista2),
    lista2.slice(0, 220)
  )
  await temas(page, '12_lista_com_enviados')

  // ── no banco ──
  await esperar(async () => Number(sql(`select count(*) from acompanhamento_foto where demanda_item_id = '${cad.itens[1].id}' and papel = 'correcao'`)) === 3, 30000)
  const b = sqlJson(`select json_build_object('situacao', i.situacao, 'obs', i.obs_atendimento, 'por', i.atendido_por,
      'producoes', (select coalesce(json_agg(json_build_object('lado', p.lado, 'q', p.quantidade, 'equipe', p.equipe_id, 'servico', p.item_orcamentario_id) order by p.created_at), '[]'::json)
                      from acompanhamento_producao p where p.demanda_item_id = i.id),
      'fotos', (select coalesce(json_agg(f.item_orcamentario_id), '[]'::json) from acompanhamento_foto f where f.demanda_item_id = i.id and f.papel = 'correcao'))
    from demanda_item i where i.id = '${cad.itens[1].id}'`)
  check(
    'no banco: o item atendido pela conta da equipe, sem observação, com 3 lançamentos (Leste 0,28, Oeste 0,28, Leste 0,15) da equipe no serviço do item e 3 fotos da correção no serviço do item',
    b.situacao === 'atendido' && !b.obs && b.por === cad.apontador.id && b.producoes.length === 3 &&
      b.producoes.map((x) => `${x.lado}:${Number(x.q).toFixed(2)}`).join() === 'LD:0.28,LE:0.28,LD:0.15' &&
      b.producoes.every((x) => x.equipe === cad.equipe && x.servico === cad.sRoc) && b.fotos.length === 3 && b.fotos.every((x) => x === cad.sRoc),
    curto(b)
  )
  const listaDoApp = (await guardado(page, ['cat_demandas'])).cat_demandas[0]
  check(
    'a lista que o servidor manda ao app tem só o que falta fazer (0113): o item atendido não vem mais',
    listaDoApp?.itens?.length === 1 && listaDoApp.itens[0].id === cad.itens[2].id,
    curto(listaDoApp?.itens?.map((i) => i.situacao))
  )
  await page.goto(URL_ITEM, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('tarefa-fora-da-lista').waitFor()
  // a tela abre lendo o aparelho ("Lendo…") antes de dizer que a tarefa saiu
  await esperar(async () => /saiu da lista/.test(await texto(page.getByTestId('tarefa-fora-da-lista'))), 10000)
  check('abrir de novo a tarefa concluída: "saiu da lista", com o caminho de volta', /saiu da lista/.test(await texto(page.getByTestId('tarefa-fora-da-lista'))))
  await page.getByRole('button', { name: 'Voltar para as tarefas' }).click()
  await page.waitForURL(URL_LISTA)
  // o endereço aberto direto deixou a pilha do navegador torta: recomeça pela entrada, como a pessoa faz
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await paraFazer.waitFor()
  const pilhaAntesDaTarefa2 = await page.evaluate(() => window.history.state?.idx ?? null)

  // ── a tarefa 2, inteira sem internet (contagem, sem lado) ──
  await ctx.setGeolocation(pontoNoKm('BR-452', 50.3))
  await page.locator('[data-testid=item-demanda]').first().waitFor()
  await ctx.setOffline(true)
  await page.waitForTimeout(400)
  await abrirItem(page, 2)
  const tarefa2 = await texto(page.getByTestId('tela-tarefa'))
  check(
    'tarefa 2 (contagem, sem foto do pedido): não há lado para faltar; "Concluir" travado com o que falta',
    (await ladosQueFaltam()).length === 0 && (await page.getByTestId('foto-evidencia').count()) === 0 && /PODAR/i.test(tarefa2) &&
      (await concluir.isDisabled()) && (await falta()) === 'Falta lançar a produção e tirar a foto.',
    tarefa2.slice(0, 200)
  )
  await abrirFolhaDaProducao()
  await page.getByLabel('Quantidade (un) *').fill('3')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 1, 5000)
  await fotografar(URL_ITEM2)
  await esperar(async () => !(await concluir.isDisabled()), 8000)
  const l2 = await linhas()
  await concluir.click()
  await tela.waitFor()
  await esperar(async () => /Compartilhar com a foto/.test(await texto(tela)), 8000)
  const envio2 = await texto(page.getByTestId('envio-da-tarefa'))
  await temas(page, '13_concluido_sem_internet')
  await tela.getByRole('button', { name: 'Voltar para as tarefas' }).click()
  await page.waitForURL(URL_LISTA)
  await esperar(async () => /Nada para fazer agora/.test(await texto(page.locator('main'))), 8000)
  const lista3 = await texto(page.locator('main'))
  check(
    'sem internet, a tarefa inteira: produção (3 un, aguardando), foto e concluir; "Guardado no aparelho"; a tarefa sai da lista e o contador diz "1 aguardando envio"',
    l2.length === 1 && /3\s*un/.test(l2[0].texto) && l2[0].envio === 'aguardando' && /Guardado no aparelho/.test(envio2) &&
      /Para fazer · 0/i.test(lista3) && /Nada para fazer agora/.test(lista3) && /^Enviados hoje: 1 · 1 aguardando envio$/.test(await texto(page.getByTestId('enviados-hoje'))),
    `${curto(l2)} · ${envio2} · ${lista3.slice(0, 160)}`
  )
  await temas(page, '14_lista_aguardando_envio')
  await ctx.setOffline(false)
  await esperar(async () => sql(`select situacao from demanda_item where id = '${cad.itens[2].id}'`) === 'atendido', 60000)
  await esperar(async () => /^Enviados hoje: 2$/.test(await texto(page.getByTestId('enviados-hoje'))), 30000)
  const b2 = sqlJson(`select json_build_object('situacao', i.situacao, 'por', i.atendido_por,
      'producoes', (select coalesce(json_agg(p.quantidade), '[]'::json) from acompanhamento_producao p where p.demanda_item_id = i.id),
      'fotos', (select count(*) from acompanhamento_foto f where f.demanda_item_id = i.id and f.papel = 'correcao'))
    from demanda_item i where i.id = '${cad.itens[2].id}'`)
  check(
    'a rede volta: a produção, a foto e a conclusão sobem sozinhas (item atendido, 3 un, 1 foto) e o contador passa a "Enviados hoje: 2"',
    b2.situacao === 'atendido' && b2.por === cad.apontador.id && b2.producoes.length === 1 && Number(b2.producoes[0]) === 3 && b2.fotos === 1 &&
      /^Enviados hoje: 2$/.test(await texto(page.getByTestId('enviados-hoje'))),
    curto(b2)
  )

  // ── voltar: a tarefa concluída devolve a pessoa à entrada (nenhuma tela de produção ou de câmera ficou na pilha) ──
  const pilhaDepoisDaTarefa2 = await page.evaluate(() => window.history.state?.idx ?? null)
  check(
    'a tarefa concluída volta para a entrada, na mesma posição da pilha de antes de abrir; a lista está vazia e não há cartão Fotos',
    page.url() === `${BASE}/` && pilhaDepoisDaTarefa2 === pilhaAntesDaTarefa2 && /Nada para fazer agora/.test(await texto(page.getByTestId('nada-para-fazer'))) &&
      (await page.getByTestId('card-fotos').count()) === 0,
    `pilha ${pilhaAntesDaTarefa2} → ${pilhaDepoisDaTarefa2}`
  )

  // ── produção sem tarefa: o serviço feito que não veio de uma demanda nem da programação ──
  const URL_PRODUCAO = `${BASE}/producao`
  const lancada = page.getByTestId('tela-tarefa')
  const pendentes = () =>
    page.getByTestId('lancamento-pendente').evaluateAll((els) => els.map((e) => ({ envio: e.dataset.envio, texto: e.innerText.replace(/\s+/g, ' ').trim() })))
  const abrirServico = async (id) => {
    await page.locator(`[data-testid=servico-da-equipe][data-servico="${id}"]`).click()
    await page.getByTestId('salvar-lancamento').waitFor()
    await page.waitForTimeout(300)
  }
  /** A roçada num trecho da BR-452: o km pela posição do celular (que também escolhe a rodovia), o lado e a largura. */
  const preencherRocada = async (kmIni, kmFim, lado, largura) => {
    await usarPosicao(page, ctx, pontoNoKm('BR-452', kmIni), 'Usar minha posição no km inicial')
    await usarPosicao(page, ctx, pontoNoKm('BR-452', kmFim), 'Usar minha posição no km final')
    await folha(page).getByRole('radio', { name: lado }).click()
    await page.getByLabel('Largura (m) *').fill(String(largura))
  }

  /** A área da linha ("Leste 0,1992 ha"): o km vem da posição do celular, então confere com folga. */
  const haPerto = (t, alvo) => {
    const m = /(\d+(?:,\d+)?)\s*ha/.exec(t)
    return !!m && Math.abs(Number(m[1].replace(',', '.')) - alvo) < 0.006
  }
  /** A posição da tela na pilha do navegador: igual à de antes quer dizer que nenhuma tela ficou para trás. */
  const posicaoNaPilha = () => page.evaluate(() => window.history.state?.idx ?? null)
  const pilhaNaEntrada = await posicaoNaPilha()

  await botaoSemTarefa.click()
  await page.waitForURL(URL_PRODUCAO)
  await page.getByTestId('producao-sem-tarefa').waitFor()
  await esperar(async () => (await page.getByTestId('servico-da-equipe').count()) === 2, 8000)
  const escolha = await texto(page.locator('main'))
  const oferecidos = (await page.getByTestId('servico-da-equipe').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  check(
    'produção sem tarefa: a tela pergunta "O que foi feito?" e oferece só os serviços da equipe; não há sessão para abrir nem finalizar',
    /Lançar produção/.test(escolha) && /O que foi feito\?/i.test(escolha) && /ROÇADA MANUAL 01/.test(await texto(page.getByTestId('equipe-da-producao'))) &&
      oferecidos.join('|') === 'Roçada manual ha|Poda de árvores un' && !/sess[ãa]o/i.test(escolha) && (await pendentes()).length === 0,
    `${oferecidos.join('|')} · ${escolha.slice(0, 160)}`
  )
  await temas(page, '15_producao_o_que_foi_feito')

  // a folha do serviço por cima da tela (o endereço não muda)
  await abrirServico(cad.sRoc)
  const formA = {
    url: page.url(),
    botao: await texto(page.getByTestId('salvar-lancamento')),
    dias: await folha(page).getByRole('radiogroup', { name: 'Dia' }).getByRole('radio').allInnerTexts(),
    hoje: await folha(page).getByRole('radio', { name: 'Hoje' }).getAttribute('aria-checked')
  }
  await preencherRocada(120, 120.5, 'Leste', 4)
  formA.lados = await folha(page).getByRole('radiogroup', { name: 'Lado *' }).getByRole('radio').allInnerTexts()
  await temas(page, '16_producao_folha')
  await page.getByTestId('salvar-lancamento').click()
  await page.waitForURL(new RegExp(`^${BASE}/producao/lancado/`))
  await lancada.waitFor()
  const URL_LANCADA = page.url()
  await esperar(async () => (await linhas()).length === 1, 5000)
  const la = await linhas()
  const telaLancada = await texto(lancada)
  check(
    '"Salvar e enviar" lança sem "finalizar" e cai na tela do que foi lançado: Roçada manual, Leste 0,20 ha, com a vez da foto',
    formA.url === URL_PRODUCAO && formA.botao === 'Salvar e enviar' && formA.dias[0] === 'Hoje' && formA.hoje === 'true' &&
      formA.lados.join('|') === 'Leste|Canteiro central|Oeste' && /Produção lançada/.test(telaLancada) &&
      /Roçada manual/.test(await texto(page.getByTestId('o-que-foi-lancado'))) && la.length === 1 && la[0].lado === 'LD' && haPerto(la[0].texto, 0.2) &&
      (await passo('passo-producao')).feito === 'sim' && (await passo('passo-fotos')).atual === 'sim',
    `${curto(formA)} · ${curto(la)} · ${telaLancada.slice(0, 120)}`
  )
  await temas(page, '17_producao_lancada')

  // as fotos do lançamento: o botão tem nome, a conferência não pergunta nada, cabem várias
  await fotografar(URL_LANCADA)
  await esperar(async () => (await miniaturas()) === 1, 5000)
  await fotografar(URL_LANCADA)
  await esperar(async () => (await miniaturas()) === 2, 5000)
  check(
    'fotos do lançamento sem tarefa: "Tirar foto" com nome, conferência sem perguntas, duas fotos; a tela volta para o mesmo lançamento',
    page.url() === URL_LANCADA && (await miniaturas()) === 2 && /2 fotos/.test(await texto(page.getByTestId('passo-fotos'))) && (await passo('passo-fotos')).feito === 'sim'
  )

  // o outro lado, na mesma tela
  await page.getByTestId('lancar-producao').click()
  await page.getByTestId('salvar-lancamento').waitFor()
  await preencherRocada(120, 120.5, 'Oeste', 4)
  await page.getByTestId('salvar-lancamento').click()
  await semFolha(page)
  await esperar(async () => (await linhas()).length === 2, 5000)
  const lb = await linhas()
  check(
    'o outro lado na mesma tela: "Lançar produção" abre a folha do mesmo serviço e as duas linhas ficam juntas (Leste e Oeste)',
    lb.map((l) => l.lado).join() === 'LD,LE' && lb.every((l) => haPerto(l.texto, 0.2)) && new RegExp(`^${BASE}/producao/lancado/[^/]+,[^/]+$`).test(page.url()),
    `${curto(lb)} · ${page.url().slice(-80)}`
  )
  const URL_LANCADA2 = page.url()

  // o mesmo lançamento de novo: a folha pergunta antes de gravar
  await page.getByTestId('lancar-producao').click()
  await page.getByTestId('salvar-lancamento').waitFor()
  await preencherRocada(120, 120.5, 'Oeste', 5)
  await page.getByTestId('salvar-lancamento').click()
  await page.getByTestId('lancamento-repetido').waitFor()
  const aviso = await texto(page.getByTestId('aviso-de-repetido'))
  await temas(page, '18_lancar_de_novo')
  await page.getByTestId('nao-lancar-de-novo').click()
  await esperar(async () => (await page.getByTestId('lancamento-repetido').count()) === 0, 3000)
  const ficouNaFolha = (await page.getByTestId('salvar-lancamento').count()) === 1 && (await linhas()).length === 2
  await page.getByTestId('salvar-lancamento').click()
  await page.getByTestId('lancamento-repetido').waitFor()
  await page.getByTestId('lancar-de-novo').click()
  await semFolha(page)
  await esperar(async () => (await linhas()).length === 3, 5000)
  check(
    'lançamento repetido (mesmo dia, serviço, lado e trecho): "Este lançamento já foi feito hoje às HH:MM"; "Não" volta para a folha sem gravar; "Lançar de novo" grava',
    /^Este lançamento já foi feito hoje às \d\d:\d\d\.$/.test(aviso) && ficouNaFolha && (await linhas()).length === 3,
    `${aviso} · ${ficouNaFolha}`
  )

  // sem rolagem no celular pequeno, com 3 lançamentos e 2 fotos
  await temas(page, '19_producao_lancada_cheia')
  const m2 = await noCelularPequeno('19_producao_lancada_cheia', '[data-testid=voltar-para-o-inicio]')
  check('sem rolagem em 360 × 640: a tela do que foi lançado (3 lançamentos, 2 fotos) cabe na tela', cabe(m2), curto(m2))

  // sem internet: o lançamento ainda não enviado pode ser excluído (a foto dele passa para outro do grupo)
  await esperar(async () => (await linhas()).every((l) => l.envio === 'enviado'), 30000)
  await ctx.setOffline(true)
  await page.waitForTimeout(400)
  await page.getByTestId('lancar-producao').click()
  await page.getByTestId('salvar-lancamento').waitFor()
  await preencherRocada(121, 121.2, 'Canteiro central', 3)
  await page.getByTestId('salvar-lancamento').click()
  await semFolha(page)
  await esperar(async () => (await linhas()).some((l) => l.envio === 'aguardando'), 5000)
  await page.getByText('Ver todos').click()
  await folha(page).waitFor()
  const todosB = (await folha(page).getByTestId('linha-de-producao').count())
  await folha(page).getByRole('button', { name: /^Canteiro central.*corrigir$/ }).click()
  await page.getByTestId('salvar-lancamento').waitFor()
  await page.getByRole('button', { name: 'Excluir lançamento' }).click()
  await esperar(
    async () => page.url().split('/').pop().split(',').length === 3 && (await page.getByRole('dialog').count()) === 0 && (await linhas()).length === 3,
    8000
  )
  check(
    'sem internet, o lançamento ainda não enviado abre para corrigir e pode ser excluído: voltam os 3, as 2 fotos ficam e o endereço acompanha',
    todosB === 4 && (await linhas()).length === 3 && (await miniaturas()) === 2 && page.url().split('/').pop().split(',').length === 3 &&
      URL_LANCADA2.split('/').pop().split(',').length === 2,
    `${todosB} · ${page.url().slice(-120)}`
  )

  // "Lançar outro serviço" volta para a pergunta; sem internet o lançamento fica na lista "Aguardando envio"
  await page.getByTestId('lancar-outro').click()
  await page.waitForURL(URL_PRODUCAO)
  await page.getByTestId('producao-sem-tarefa').waitFor()
  const pilhaLancarOutro = await posicaoNaPilha()
  check(
    '"Lançar outro" volta para a pergunta "O que foi feito?" pela pilha: a tela do lançamento não fica para o voltar do aparelho',
    pilhaLancarOutro === pilhaNaEntrada + 1,
    `pilha ${pilhaNaEntrada} → ${pilhaLancarOutro}`
  )
  await abrirServico(cad.sPoda)
  await usarPosicao(page, ctx, pontoNoKm('BR-452', 60), 'Usar minha posição no km')
  await page.getByLabel('Quantidade (un) *').fill('2')
  await page.getByTestId('salvar-lancamento').click()
  await page.waitForURL(new RegExp(`^${BASE}/producao/lancado/`))
  await lancada.waitFor()
  const envioSemRede = await texto(page.getByTestId('envio-do-lancamento'))
  await page.getByRole('button', { name: 'Voltar', exact: true }).click()
  await page.waitForURL(URL_PRODUCAO)
  await esperar(async () => (await pendentes()).length === 1, 5000)
  const pend = await pendentes()
  const contadorSemRede = await texto(page.getByTestId('enviados-hoje'))
  check(
    'sem internet: "Guardado no aparelho"; na escolha do serviço aparece só o que ainda não subiu ("Aguardando envio · 1": Poda de árvores, 2 un) e o contador do dia',
    /Guardado no aparelho/.test(envioSemRede) && pend.length === 1 && pend[0].envio === 'aguardando' && /Poda de árvores/.test(pend[0].texto) && /2\s*un/.test(pend[0].texto) &&
      /^Enviados hoje: 3 · 1 aguardando envio$/.test(contadorSemRede),
    `${envioSemRede} · ${curto(pend)} · ${contadorSemRede}`
  )
  await temas(page, '20_producao_aguardando_envio')

  // o que aguarda envio abre de novo; "Voltar ao início" cai na entrada sem deixar tela para o voltar do aparelho
  await page.getByTestId('lancamento-pendente').click()
  await page.waitForURL(new RegExp(`^${BASE}/producao/lancado/[^/,]+$`))
  await lancada.waitFor()
  const reaberto = await texto(page.getByTestId('o-que-foi-lancado'))
  await page.getByTestId('voltar-para-o-inicio').click()
  await page.waitForURL(`${BASE}/`)
  await botaoSemTarefa.waitFor()
  const pilhaDepoisDoInicio = await posicaoNaPilha()
  check(
    'o lançamento que aguarda envio abre de novo pela lista; "Voltar ao início" cai na entrada e nenhuma tela de produção fica na pilha',
    /Poda de árvores/.test(reaberto) && page.url() === `${BASE}/` && pilhaDepoisDoInicio === pilhaNaEntrada,
    `${reaberto.slice(0, 60)} · pilha ${pilhaNaEntrada} → ${pilhaDepoisDoInicio}`
  )
  await botaoSemTarefa.click()
  await page.waitForURL(URL_PRODUCAO)
  await page.getByTestId('producao-sem-tarefa').waitFor()

  await ctx.setOffline(false)
  await esperar(async () => (await pendentes()).length === 0, 60000)
  await esperar(async () => /^Enviados hoje: 4$/.test(await texto(page.getByTestId('enviados-hoje'))), 30000)
  await esperar(
    async () => Number(sql(`select count(*) from acompanhamento_foto f join acompanhamento_producao p on p.id = f.producao_id where p.obra_id = '${cad.obra.id}' and p.demanda_item_id is null`)) === 2,
    60000
  )
  const bp = sqlJson(`select coalesce(json_agg(json_build_object('servico', p.item_orcamentario_id, 'lado', p.lado, 'q', p.quantidade, 'equipe', p.equipe_id,
      'fotos', (select count(*) from acompanhamento_foto f where f.producao_id = p.id)) order by p.created_at), '[]'::json)
    from acompanhamento_producao p where p.obra_id = '${cad.obra.id}' and p.demanda_item_id is null`)
  check(
    'a rede volta: o que esperava sobe sozinho, a lista "Aguardando envio" some e o contador passa a "Enviados hoje: 4"; no banco, 3 roçadas e 1 poda da equipe, com as 2 fotos no primeiro lançamento',
    (await pendentes()).length === 0 && bp.length === 4 && bp.every((x) => x.equipe === cad.equipe) &&
      bp.filter((x) => x.servico === cad.sRoc).map((x) => `${x.lado}:${Number(x.q).toFixed(2)}`).join() === 'LD:0.20,LE:0.20,LE:0.25' &&
      bp.filter((x) => x.servico === cad.sPoda).length === 1 && Number(bp.find((x) => x.servico === cad.sPoda).q) === 2 && bp[0].fotos === 2,
    curto(bp, 500)
  )

  // voltar: da escolha do serviço, o voltar do aparelho cai na entrada
  await page.goBack()
  await page.waitForURL(`${BASE}/`)
  const pilhaNoFim = await posicaoNaPilha()
  check(
    'da produção sem tarefa, o voltar do aparelho cai na entrada (nenhuma tela de câmera, de folha ou de lançamento ficou na pilha)',
    page.url() === `${BASE}/` && pilhaNoFim === pilhaNaEntrada,
    `pilha ${pilhaNaEntrada} → ${pilhaNoFim}`
  )
  await esperar(async () => /^Enviados hoje: 6$/.test(await texto(page.getByTestId('enviados-hoje'))), 15000).catch(() => undefined)
  check(
    'o contador da entrada soma o dia: 2 tarefas concluídas e 4 lançamentos sem tarefa ("Enviados hoje: 6")',
    /^Enviados hoje: 6$/.test(await texto(page.getByTestId('enviados-hoje'))),
    await texto(page.getByTestId('enviados-hoje'))
  )
  await temas(page, '21_entrada_no_fim_do_dia')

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
