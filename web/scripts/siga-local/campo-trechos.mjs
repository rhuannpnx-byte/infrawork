// O TRECHO PROGRAMADO como tarefa no app de campo, na obra de conserva montada pelo organograma, de ponta a ponta, no
// build de produção com o service worker (vite preview na 5184, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
// do stack local) e o banco local (migração 0114). A conta que entra é a da equipe; no fim, a do encarregado.
//
// O que prova:
//   - a programação nasce com serviço e quantidade prevista;
//   - a entrada do app é a lista do que falta fazer: os trechos da semana e os itens de demanda juntos, pela ordem do
//     prazo; o trecho que atende uma demanda não aparece em separado; a tarefa aberta por ela volta para ela; a semana
//     que vem fica num atalho ("Próxima semana: 1 trecho") que abre a programação; o contador "Enviados hoje" soma o
//     dia, e o lançamento de um trecho não conta como produção sem tarefa;
//   - a conta do encarregado vê as tarefas das equipes dele, com o campo "Equipe" para ficar numa só (lembrado);
//   - a lista é só o que falta fazer ("Para fazer"), só da equipe da conta, com o serviço, o lugar, o prazo e o avanço
//     pela quantidade; o campo de semana só aparece porque as duas semanas têm trechos, e o de equipe não aparece;
//   - o trecho que atende uma demanda abre a tarefa da demanda (uma tarefa só) e a seta volta para a programação;
//   - o trecho é uma tela só, sem rolagem (medida em 360 × 640, com lançamentos e fotos): o trecho em cima, 1 Produção,
//     2 Fotos e "Concluir", que diz o que falta;
//   - a produção abre numa folha por cima do trecho (o endereço não muda), com o serviço e os lados do trecho; vários
//     lançamentos no mesmo trecho; o avanço anda pela quantidade, contando a fila do aparelho;
//   - a foto não pergunta nada e volta para o trecho; o trecho aceita várias;
//   - "Concluir" é um toque: a tela "Concluído" compartilha as fotos com o texto e volta para a lista, de onde o
//     trecho saiu ("Enviados hoje");
//   - um trecho inteiro sem internet (produção, foto, concluir): fica aguardando e sobe quando a rede volta;
//   - a semana que ainda não começou não lança;
//   - no banco: os lançamentos e as fotos ligados ao trecho, o trecho concluído pela conta da equipe, e a programação
//     que o app recebe sem os concluídos;
//   - capturas em 390 px nos dois temas e o axe nelas.
// Cria a empresa, a obra, o organograma, as contas (da equipe e do encarregado), a demanda e a programação no banco
// local; apaga tudo no fim.
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   SUPABASE_URL_LOCAL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/campo-trechos.mjs <pasta>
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

const [S = 'capturas-trechos'] = process.argv.slice(2)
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
const NUMERO = `R${STAMP.slice(-5).toUpperCase()}`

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

const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
const HOJE = diaSP(new Date())
const somar = (dia, n) => {
  const d = new Date(`${dia}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isodow = (dia) => new Date(`${dia}T00:00:00Z`).getUTCDay() || 7
const SEGUNDA = somar(HOJE, 1 - isodow(HOJE))
const PROXIMA = somar(SEGUNDA, 7)

async function cadastrar() {
  cad.empresa = await fn('create-empresa', { nome: `Trechos E2E ${STAMP}` })
  await q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave: 'conserva', valor: true }).select())
  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Programação pelo organograma (teste ${STAMP})`, codigo: `TRE-${STAMP}` })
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

  const email = `equipe.trechos.${STAMP}@e2e.local`
  const senha = `Campo-${STAMP}-123`
  cad.apontador = await fn('create-usuario', { email, nome: 'Roçada manual 01', role: 'apontador', empresa_id: cad.empresa.id, password: senha })
  // a conta nasce com senha provisória (0092): a de teste entra direto, sem a tela de definir a senha
  sql(`update profiles set trocar_senha = false where id = '${cad.apontador.id}'`)
  cad.login = { email, senha }
  cad.equipe = await rpc('conserva_equipe_salvar', { _obra_id: OC, _equipe: {
    nome: 'ROÇADA MANUAL 01', frente_id: tRoc, contrato_id: contrato.id, encarregado_id: enc.id, user_id: cad.apontador.id } })
  cad.equipeCap = await rpc('conserva_equipe_salvar', { _obra_id: OC, _equipe: { nome: 'CAPINA QUIMICA 01', frente_id: tCap, contrato_id: contrato.id, encarregado_id: enc.id } })
  // a conta do encarregado vê as duas equipes: a entrada dela ganha o campo "Equipe"
  const emailEnc = `encarregado.trechos.${STAMP}@e2e.local`
  cad.contaDoEncarregado = await fn('create-usuario', { email: emailEnc, nome: 'José Encarregado', role: 'apontador', empresa_id: cad.empresa.id, password: senha })
  sql(`update profiles set trocar_senha = false where id = '${cad.contaDoEncarregado.id}'`)
  await q('encarregado', (t) => t.update({ user_id: cad.contaDoEncarregado.id }).eq('id', enc.id).select())
  cad.loginEnc = { email: emailEnc, senha }

  // uma demanda da equipe: o trecho programado que a atende é a tarefa da demanda
  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'TRO', descricao: 'Termo de registro de ocorrência', prazo_horas: 72 }] })
  cad.demanda = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo: 'TRO',
      numero: NUMERO,
      descricao: 'Árvore',
      origem: 'Fiscal',
      itens: [{ ordem: 1, equipe_id: cad.equipe, item_orcamentario_id: cad.sPoda, trecho_id: br.id, lados: ['LD'], km_inicial: 20.3, elemento: 'ÁRVORE', acao: 'PODAR' }]
    }
  })
  const itens = sqlJson(`select json_agg(json_build_object('id', id, 'ordem', ordem) order by ordem) from demanda_item where demanda_id = '${cad.demanda}'`)
  cad.itens = Object.fromEntries(itens.map((i) => [i.ordem, i]))

  // a semana atual, enviada: 3 trechos da equipe (um atende a demanda) e 1 da outra equipe; a próxima, com 1
  cad.semana = await rpc('programacao_salvar', {
    _obra_id: OC,
    _dados: {
      inicio: SEGUNDA,
      itens: [
        { equipe_id: cad.equipe, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD', 'LE'], km_inicial: 100, km_final: 101, dias: [],
          quantidade_prevista: 0.8, obs: 'roc' },
        { equipe_id: cad.equipe, item_orcamentario_id: cad.sPoda, trecho_id: br.id, lados: ['LD'], km_inicial: 50, km_final: 51, dias: [],
          quantidade_prevista: 6, obs: 'poda' },
        { equipe_id: cad.equipe, item_orcamentario_id: cad.sPoda, demanda_item_id: cad.itens[1].id, trecho_id: br.id, lados: ['LD'], km_inicial: 20.3, km_final: 20.4, dias: [],
          quantidade_prevista: 1, obs: 'demanda' },
        { equipe_id: cad.equipeCap, item_orcamentario_id: cad.sCap, trecho_id: br.id, lados: ['LD'], km_inicial: 10, km_final: 12, dias: [], obs: 'cap' }
      ]
    }
  })
  await rpc('programacao_enviar', { _semana_id: cad.semana })
  cad.proxima = await rpc('programacao_salvar', {
    _obra_id: OC,
    _dados: {
      inicio: PROXIMA,
      itens: [{ equipe_id: cad.equipe, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD'], km_inicial: 101, km_final: 102, dias: [], quantidade_prevista: 0.4, obs: 'prox' }]
    }
  })
  const trechos = sqlJson(`select json_agg(json_build_object('id', id, 'obs', obs, 'servico', servico_nome, 'unidade', servico_unidade,
      'prevista', quantidade_prevista, 'manual', quantidade_manual)) from vw_programacao_item_execucao where semana_id in ('${cad.semana}', '${cad.proxima}')`)
  cad.trechos = Object.fromEntries(trechos.map((t) => [t.obs, t]))
  check(
    'cadastro: a programação nasce com serviço e quantidade prevista (a digitada: 0,8 ha e 6 un; a da extensão, calculada: 2 km)',
    trechos.length === 5 && cad.trechos.roc.servico === 'Roçada manual' && cad.trechos.roc.unidade === 'ha' && Number(cad.trechos.roc.prevista) === 0.8 &&
      cad.trechos.roc.manual === true && Number(cad.trechos.poda.prevista) === 6 && Number(cad.trechos.cap.prevista) === 2 && cad.trechos.cap.manual === false,
    curto(trechos.map((t) => [t.obs, t.servico, t.prevista, t.manual]))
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
  const URL_PROG = `${BASE}/programacao`
  const URL_ROC = `${BASE}/programacao/${cad.trechos.roc.id}`
  const URL_PODA = `${BASE}/programacao/${cad.trechos.poda.id}`
  const URL_PROX = `${BASE}/programacao/${cad.trechos.prox.id}`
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

  const cartoes = () =>
    page.getByTestId('trecho-programado').evaluateAll((els) => els.map((e) => ({ id: e.dataset.item, texto: e.innerText.replace(/\s+/g, ' ').trim() })))
  const cartaoDe = (obs) => page.locator(`[data-testid=trecho-programado][data-item="${cad.trechos[obs].id}"]`)
  const avanco = async () => ({
    texto: await texto(page.getByTestId('avanco-em-quantidade').first()),
    pct: Number(await page.getByTestId('avanco-do-trecho').first().getAttribute('data-percentual'))
  })
  const contador = async () => ((await page.getByTestId('enviados-hoje').count()) ? await texto(page.getByTestId('enviados-hoje')) : '')
  const noBanco = (id) =>
    sqlJson(`select json_build_object(
      'producoes', (select count(*) from acompanhamento_producao where programacao_item_id = '${id}'),
      'quantidade', (select coalesce(sum(quantidade), 0) from acompanhamento_producao where programacao_item_id = '${id}'),
      'lados', (select coalesce(string_agg(distinct lado, ',' order by lado), '') from acompanhamento_producao where programacao_item_id = '${id}'),
      'fotos', (select count(*) from acompanhamento_foto where programacao_item_id = '${id}'),
      'executada', (select quantidade_executada from vw_programacao_item_execucao where id = '${id}'),
      'pct', (select avanco_percentual from vw_programacao_item_execucao where id = '${id}'),
      'concluido', (select concluido from vw_programacao_item_execucao where id = '${id}'),
      'concluido_em', (select concluido_em is not null from programacao_item where id = '${id}'),
      'concluido_por', (select concluido_por from programacao_item where id = '${id}'))`)
  async function abrirTrecho(obs, url) {
    await cartaoDe(obs).click()
    await page.waitForURL(url)
    await page.getByTestId('tela-tarefa').waitFor()
  }

  // ── entrada: a lista do que falta fazer junta a programação e a demanda ──
  await page.goto(`${BASE}/login`)
  await page.fill('#email', cad.login.email)
  await page.fill('#senha', cad.login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const paraFazer = page.getByTestId('para-fazer')
  await paraFazer.waitFor({ timeout: 30000 })
  await esperar(async () => (await page.getByTestId('situacao-sem-sinal').getAttribute('data-situacao')) === 'pronto', 30000)
  await esperar(async () => /Para fazer · 3/i.test(await texto(paraFazer)), 15000)
  const tarefasDaEntrada = (pg = page) =>
    pg.getByTestId('tarefa').evaluateAll((els) =>
      els.map((e) => ({ tipo: e.dataset.tipo, id: e.querySelector('[data-item]')?.dataset.item ?? null, texto: e.innerText.replace(/\s+/g, ' ').trim() }))
    )
  const posicaoNaPilha = () => page.evaluate(() => window.history.state?.idx ?? null)
  const linkDaProxima = page.getByTestId('proxima-semana')
  // a ordem é a do prazo: os trechos valem até o fim do domingo; o item do TRO, 72 h depois da chegada
  const fimDoDomingo = Date.parse(`${somar(SEGUNDA, 6)}T23:59:59-03:00`)
  const prazoDaDemanda = Number(sql(`select (extract(epoch from prazo_efetivo) * 1000)::bigint from vw_demanda_item where id = '${cad.itens[1].id}'`))
  const ordemEsperada = prazoDaDemanda <= fimDoDomingo ? 'demanda,trecho,trecho' : 'trecho,trecho,demanda'
  const e0 = await tarefasDaEntrada()
  const inicio = await texto(page.locator('main'))
  check(
    'entrada: "Para fazer · 3" junta a programação e a demanda pela ordem do prazo (os 2 trechos da semana e o item do TRO); o trecho que atende a demanda não aparece em separado e o da outra equipe não vem',
    e0.length === 3 && e0.map((t) => t.tipo).join() === ordemEsperada &&
      [cad.trechos.roc.id, cad.trechos.poda.id, cad.itens[1].id].every((id) => e0.some((t) => t.id === id)) &&
      !e0.some((t) => t.id === cad.trechos.demanda.id || t.id === cad.trechos.cap.id),
    `${ordemEsperada} · ${curto(e0.map((t) => `${t.tipo}: ${t.texto.slice(0, 44)}`))}`
  )
  check(
    'entrada: sem os cartões Produção, Demandas, Programação e Fotos e sem campo de equipe (a conta vê uma só); o atalho "Próxima semana (…): 1 trecho" e o botão "Lançar produção sem tarefa"',
    (await page.locator('[data-testid^="card-"]').count()) === 0 && (await page.getByRole('button', { name: /^Equipe/ }).count()) === 0 &&
      /^Próxima semana \(\d\d\/\d\d a \d\d\/\d\d\): 1 trecho$/.test(await texto(linkDaProxima)) && (await page.getByTestId('lancar-sem-tarefa').isEnabled()) &&
      (await contador()) === '',
    `${await texto(linkDaProxima)} · ${inicio.slice(0, 140)}`
  )
  await temas(page, '01_entrada_para_fazer')

  // ── da entrada, o trecho abre a tarefa dele e a seta volta para a entrada ──
  const pilhaNaEntrada = await posicaoNaPilha()
  await page.locator(`[data-testid=trecho-programado][data-item="${cad.trechos.roc.id}"]`).click()
  await page.waitForURL(URL_ROC)
  await page.getByTestId('tela-tarefa').waitFor()
  await seta(page).click()
  await page.waitForURL(`${BASE}/`)
  await paraFazer.waitFor()
  check(
    'da entrada, o trecho abre a tarefa dele e a seta volta para a entrada, sem deixar tela na pilha',
    page.url() === `${BASE}/` && (await posicaoNaPilha()) === pilhaNaEntrada,
    `pilha ${pilhaNaEntrada} → ${await posicaoNaPilha()}`
  )

  // ── a programação (as duas semanas): o atalho da entrada abre já na semana que vem ──
  await linkDaProxima.click()
  await page.waitForURL(URL_PROG)
  await esperar(async () => (await cartoes()).some((c) => c.id === cad.trechos.prox.id), 8000)
  const naProxima = await cartoes()
  check(
    'o atalho da entrada abre a programação já na próxima semana: só o trecho dela, avisando que ainda não começou',
    naProxima.length === 1 && naProxima[0].id === cad.trechos.prox.id && /ainda não começou/.test(await texto(page.getByTestId('semana-fora'))),
    curto(naProxima)
  )

  // ── a lista da semana atual: só o que falta fazer, só da equipe ──
  await escolher(page, /^Semana/, /Semana atual/)
  await esperar(async () => (await cartoes()).length === 3, 8000)
  await page.getByTestId('trecho-programado').first().waitFor()
  const lista1 = await texto(page.locator('main'))
  const c1 = await cartoes()
  const doRoc = c1.find((c) => c.id === cad.trechos.roc.id)?.texto ?? ''
  const daDemanda = c1.find((c) => c.id === cad.trechos.demanda.id)?.texto ?? ''
  check(
    'lista: "Para fazer · 3" (o trecho da outra equipe não vem), com o campo Semana (as duas têm trechos) e sem o de equipe',
    /Para fazer · 3/i.test(lista1) && c1.length === 3 && !c1.some((c) => c.id === cad.trechos.cap.id) &&
      (await page.getByRole('button', { name: /^Semana/ }).count()) === 1 && (await page.getByRole('button', { name: /^Equipe/ }).count()) === 0 &&
      (await contador()) === '' && !/Lançar aqui|executado/i.test(lista1),
    lista1.slice(0, 220)
  )
  check(
    'cartão do trecho: o serviço, o lugar com os lados, o prazo e o avanço pela quantidade ("0 de 0,8 ha"); o que atende a demanda diz de qual',
    /Roçada manual/.test(doRoc) && /BR-452/.test(doRoc) && /km 100/.test(doRoc) && /Leste/.test(doRoc) && /até|hoje/i.test(doRoc) && /0 de 0,8 ha/.test(doRoc) &&
      new RegExp(`Programação · TRO ${NUMERO}`, 'i').test(daDemanda),
    `${doRoc} ‖ ${daDemanda}`
  )
  await temas(page, '02_lista_para_fazer')

  // ── o trecho que atende uma demanda é a tarefa da demanda ──
  await cartaoDe('demanda').click()
  await page.waitForURL(`${BASE}/demandas/${cad.itens[1].id}`)
  await page.getByTestId('tela-tarefa').waitFor()
  const naDemanda = await texto(page.getByTestId('tela-tarefa'))
  await seta(page).click()
  await page.waitForURL(URL_PROG)
  check('o trecho que atende uma demanda abre a tarefa da demanda (uma tarefa só), e a seta volta para a programação', /PODAR/i.test(naDemanda) && page.url() === URL_PROG, naDemanda.slice(0, 120))

  // ── o trecho: uma tela, os dois passos e "Concluir" dizendo o que falta ──
  await page.getByTestId('trecho-programado').first().waitFor()
  await abrirTrecho('roc', URL_ROC)
  const t0 = await texto(page.getByTestId('tela-tarefa'))
  const a0 = await avanco()
  check(
    'trecho: o serviço, o lugar, os lados, o prazo e o avanço (0 de 0,8 ha); 1 Produção em destaque, 2 Fotos e "Concluir" travado dizendo o que falta; nada de "Lançar aqui" nem de sessão',
    /Roçada manual/.test(await texto(page.getByTestId('o-que-fazer'))) && /BR-452/.test(await texto(page.getByTestId('onde-fica'))) && /Leste \/ Oeste/.test(t0) &&
      a0.texto === '0 de 0,8 ha' && a0.pct === 0 && (await passo('passo-producao')).atual === 'sim' && (await passo('passo-fotos')).atual === 'nao' &&
      (await concluir.isDisabled()) && (await falta()) === 'Falta lançar a produção e tirar a foto.' && !/Lançar aqui|Nova sessão|Finalizar/i.test(t0),
    `${curto(a0)} · ${t0.slice(0, 240)}`
  )
  await temas(page, '03_trecho_o_que_falta')
  const m0 = await noCelularPequeno('03_trecho_o_que_falta')
  check('sem rolagem em 360 × 640: o trecho por começar cabe na tela', cabe(m0), curto(m0))

  // ── a produção: folha por cima do trecho, com o que o trecho já sabe ──
  await abrirFolhaDaProducao()
  const form = {
    url: page.url(),
    titulo: (await texto(folha(page))).slice(0, 60),
    kmIni: await page.getByLabel('Km inicial *', { exact: true }).inputValue(),
    lados: await folha(page).getByRole('radiogroup', { name: 'Lado *' }).getByRole('radio').allInnerTexts(),
    semEscolhas: (await folha(page).getByRole('button', { name: /^(Serviço|Equipe|Encarregado)/ }).count()) === 0
  }
  check(
    'produção: a folha abre por cima do trecho (o endereço não muda) com o serviço dele, o km onde começa e só os lados dele, sem perguntar serviço, equipe ou encarregado',
    form.url === URL_ROC && /Roçada manual/.test(form.titulo) && form.kmIni === '100+000' && form.lados.map((l) => l.replace(/ · feito$/, '')).join('|') === 'Leste|Oeste' && form.semEscolhas,
    curto(form)
  )
  await temas(page, '04_folha_da_producao')
  await page.goBack()
  await semFolha(page)
  check('o voltar do aparelho fecha a folha e fica no trecho, sem lançar nada', page.url() === URL_ROC && (await linhas()).length === 0 && (await page.getByTestId('tela-tarefa').count()) === 1)

  await abrirFolhaDaProducao()
  await folha(page).getByRole('radio', { name: /^Leste/ }).click()
  await page.getByLabel('Km final *', { exact: true }).fill('100+500')
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 1, 5000)
  const l1 = await linhas()
  const a1 = await avanco()
  check(
    'salvar lança e volta para o trecho: a linha com o dia e o lado (Leste · 0,2 ha), o avanço anda pela quantidade (0,2 de 0,8 ha, 25%) e é a vez da foto',
    page.url() === URL_ROC && l1.length === 1 && /Leste/.test(l1[0].texto) && /0,2\d?\s*ha/.test(l1[0].texto) && /^(seg|ter|qua|qui|sex|sáb|dom)/i.test(l1[0].texto) &&
      a1.texto === '0,2 de 0,8 ha' && a1.pct === 25 && (await passo('passo-fotos')).atual === 'sim' && (await falta()) === 'Falta tirar a foto.',
    `${curto(l1)} · ${curto(a1)}`
  )
  const fila1 = await guardado(page, ['out_producao'])
  check('no aparelho: o lançamento foi direto para a fila de envio, ligado ao trecho', fila1.out_producao.length === 1 && fila1.out_producao[0].programacaoItemId === cad.trechos.roc.id, curto(fila1.out_producao.map((p) => p.programacaoItemId)))

  await abrirFolhaDaProducao()
  await folha(page).getByRole('radio', { name: /^Oeste/ }).click()
  await page.waitForTimeout(200)
  await page.getByLabel('Km inicial *', { exact: true }).fill('100+000')
  await page.getByLabel('Km final *', { exact: true }).fill('100+500')
  await page.getByLabel('Largura (m) *').fill('4')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 2, 5000)
  const a2 = await avanco()
  check('mais de uma produção no mesmo trecho: duas linhas (Leste e Oeste) e o avanço em 0,4 de 0,8 ha (50%)', (await linhas()).length === 2 && a2.texto === '0,4 de 0,8 ha' && a2.pct === 50, `${curto(await linhas())} · ${curto(a2)}`)
  await esperar(async () => (await linhas()).every((l) => l.envio === 'enviado'), 30000)
  await esperar(async () => Number(noBanco(cad.trechos.roc.id).producoes) === 2, 15000)
  const b1 = noBanco(cad.trechos.roc.id)
  check(
    'com internet os lançamentos sobem sozinhos; no banco estão ligados ao trecho (2, nos dois lados) e a execução do trecho conta 0,4 ha (50%)',
    (await linhas()).every((l) => l.envio === 'enviado') && Number(b1.producoes) === 2 && b1.lados === 'LD,LE' && Math.abs(Number(b1.quantidade) - 0.4) < 1e-6 &&
      Math.abs(Number(b1.executada) - 0.4) < 1e-6 && Math.round(Number(b1.pct)) === 50 && b1.concluido === false,
    curto(b1)
  )

  // ── a foto: sem perguntas; a seta da câmera volta para o trecho ──
  await page.getByTestId('tirar-foto').click()
  await page.waitForURL(URL_FOTO)
  await seta(page).click()
  await page.waitForURL(URL_ROC)
  await page.getByTestId('tela-tarefa').waitFor()
  let conferencia = null
  await fotografar(URL_ROC, {
    capturar: async () => {
      conferencia = {
        texto: await texto(page.getByTestId('foto-direta')),
        campos: await page.getByRole('button', { name: /^(Serviço|Equipe|Local|Encarregado)/ }).count()
      }
      await temas(page, '05_foto_sem_perguntas', { axe: false })
    }
  })
  await fotografar(URL_ROC)
  await esperar(async () => (await miniaturas()) === 2, 8000)
  check(
    'a foto do trecho não pergunta nada (leva "Programação" e o serviço), volta para o trecho, e o trecho aceita várias (2); a seta da câmera também volta para ele',
    conferencia?.campos === 0 && /Programação/.test(conferencia?.texto ?? '') && (await miniaturas()) === 2 && page.url() === URL_ROC && !(await concluir.isDisabled()),
    `${curto(conferencia)} · ${await miniaturas()} fotos`
  )
  await temas(page, '06_trecho_pronto_para_concluir')
  const m1 = await noCelularPequeno('06_trecho_pronto_para_concluir')
  check('sem rolagem em 360 × 640: o trecho com 2 lançamentos e 2 fotos cabe na tela, com "Concluir" à vista', cabe(m1), curto(m1))
  await esperar(async () => Number(noBanco(cad.trechos.roc.id).fotos) === 2, 30000)

  // ── concluir: um toque ──
  await concluir.click()
  const tela = page.getByTestId('tarefa-concluida')
  await tela.waitFor()
  await esperar(async () => /Compartilhar com as 2 fotos/.test(await texto(tela)), 8000)
  const concluido = await texto(tela)
  check(
    'concluir é um toque: a tela "Concluído" com o trecho, "Compartilhar com as 2 fotos" e "Voltar para a programação", sem pedir observação',
    /Concluído/.test(concluido) && /Roçada manual/.test(concluido) && /Compartilhar com as 2 fotos/.test(concluido) && /Voltar para a programação/.test(concluido) &&
      (await page.getByLabel(/Observa/).count()) === 0 && !/Copiar o texto/.test(concluido),
    concluido.slice(0, 200)
  )
  await temas(page, '07_concluido')
  await tela.getByRole('button', { name: /^Compartilhar com as 2 fotos/ }).click()
  await esperar(async () => !!(await page.evaluate(() => window.__compartilhado ?? null)), 5000)
  const compartilhado = await page.evaluate(() => window.__compartilhado ?? null)
  check(
    'compartilhar manda as 2 fotos e o texto do trecho (a semana, o serviço, o lugar e o executado)',
    compartilhado?.arquivos?.length === 2 && /Programação/.test(compartilhado?.texto ?? '') && /Roçada manual/.test(compartilhado?.texto ?? '') &&
      /executado: 0,4 de 0,8 ha/.test(compartilhado?.texto ?? '') && /concluído em/.test(compartilhado?.texto ?? ''),
    curto(compartilhado)
  )
  await esperar(async () => noBanco(cad.trechos.roc.id).concluido_em === true, 30000)
  await esperar(async () => (await texto(page.getByTestId('envio-da-tarefa'))) === 'Enviado.', 15000)
  const b2 = noBanco(cad.trechos.roc.id)
  check(
    'no banco: o trecho concluído pela conta da equipe, com as 2 fotos ligadas a ele; a tela diz "Enviado."',
    b2.concluido_em === true && b2.concluido_por === cad.apontador.id && b2.concluido === true && Number(b2.fotos) === 2 && (await texto(page.getByTestId('envio-da-tarefa'))) === 'Enviado.',
    curto(b2)
  )
  await tela.getByRole('button', { name: 'Voltar para a programação' }).click()
  await page.waitForURL(URL_PROG)
  await esperar(async () => (await cartoes()).length === 2, 8000)
  const lista2 = await texto(page.locator('main'))
  check('o trecho concluído sai da lista ("Para fazer · 2") e vira o contador "Enviados hoje: 1"', /Para fazer · 2/i.test(lista2) && (await contador()) === 'Enviados hoje: 1', `${lista2.slice(0, 160)} · ${await contador()}`)
  await temas(page, '08_lista_com_enviados')
  await page.getByRole('button', { name: 'Atualizar a programação' }).click()
  await page.waitForTimeout(1500)
  const doServidor = (await guardado(page, ['cat_programacao'])).cat_programacao[0]?.semanas?.flatMap((s) => s.itens.map((i) => i.id)) ?? []
  check(
    'depois de atualizar, o servidor já não manda o trecho concluído (nem o da outra equipe): ficam os 2 por fazer e o da próxima semana',
    doServidor.length === 3 && !doServidor.includes(cad.trechos.roc.id) && !doServidor.includes(cad.trechos.cap.id) && (await cartoes()).length === 2,
    curto(doServidor)
  )

  // ── um trecho inteiro sem internet (contagem, um lado) ──
  await ctx.setGeolocation(pontoNoKm('BR-452', 50.3))
  await ctx.setOffline(true)
  await page.waitForTimeout(400)
  await abrirTrecho('poda', URL_PODA)
  await abrirFolhaDaProducao()
  await page.getByLabel('Quantidade (un) *').fill('3')
  await salvarProducao()
  await esperar(async () => (await linhas()).length === 1, 5000)
  const l3 = await linhas()
  const a3 = await avanco()
  await fotografar(URL_PODA)
  await esperar(async () => !(await concluir.isDisabled()), 8000)
  await temas(page, '09_trecho_sem_internet')
  await concluir.click()
  await tela.waitFor()
  await esperar(async () => /Compartilhar com a foto/.test(await texto(tela)), 8000)
  const envio3 = await texto(page.getByTestId('envio-da-tarefa'))
  await temas(page, '10_concluido_sem_internet')
  await tela.getByRole('button', { name: 'Voltar para a programação' }).click()
  await page.waitForURL(URL_PROG)
  await esperar(async () => (await cartoes()).length === 1, 8000)
  const lista3 = await texto(page.locator('main'))
  check(
    'sem internet, o trecho inteiro: produção (3 un, aguardando; 3 de 6 un, 50%), foto e concluir; "Guardado no aparelho"; o trecho sai da lista e o contador diz "1 aguardando envio"',
    l3.length === 1 && /3\s*un/.test(l3[0].texto) && l3[0].envio === 'aguardando' && a3.texto === '3 de 6 un' && a3.pct === 50 && /Guardado no aparelho/.test(envio3) &&
      /Para fazer · 1/i.test(lista3) && (await contador()) === 'Enviados hoje: 1 · 1 aguardando envio',
    `${curto(l3)} · ${curto(a3)} · ${envio3} · ${await contador()}`
  )
  await temas(page, '11_lista_aguardando_envio')
  await ctx.setOffline(false)
  await esperar(async () => noBanco(cad.trechos.poda.id).concluido_em === true, 60000)
  await esperar(async () => (await contador()) === 'Enviados hoje: 2', 30000)
  const b3 = noBanco(cad.trechos.poda.id)
  check(
    'a rede volta: o lançamento, a foto e o "concluir" sobem; no banco o trecho está concluído com 3 un e 1 foto, e o contador passa a "Enviados hoje: 2"',
    b3.concluido_em === true && b3.concluido_por === cad.apontador.id && Number(b3.producoes) === 1 && Number(b3.quantidade) === 3 && Number(b3.fotos) === 1 && (await contador()) === 'Enviados hoje: 2',
    `${curto(b3)} · ${await contador()}`
  )
  // o trecho concluído neste aparelho reabre na tela "Concluído", não como tarefa por fazer
  await page.goto(URL_PODA)
  await tela.waitFor()
  check('o trecho já concluído neste aparelho abre na tela "Concluído"', /Concluído/.test(await texto(tela)) && (await page.getByTestId('lancar-producao').count()) === 0)
  // aberto pelo endereço (sem tela de origem), o voltar leva à entrada do app; de lá, o atalho da semana que vem
  await tela.getByRole('button', { name: 'Voltar para as tarefas' }).click()
  await page.waitForURL(`${BASE}/`)
  await paraFazer.waitFor()
  check('a tarefa aberta pelo endereço, sem tela de origem, volta para a entrada ("Voltar para as tarefas")', page.url() === `${BASE}/`)
  await linkDaProxima.click()
  await page.waitForURL(URL_PROG)

  // ── a próxima semana: aparece, mas ainda não lança ──
  await page.getByTestId('trecho-programado').first().waitFor()
  await escolher(page, /^Semana/, /Próxima semana/)
  await esperar(async () => (await cartoes()).some((c) => c.id === cad.trechos.prox.id), 5000)
  const fora = (await page.getByTestId('semana-fora').count()) ? await texto(page.getByTestId('semana-fora')) : ''
  await temas(page, '12_proxima_semana')
  await abrirTrecho('prox', URL_PROX)
  const tProx = await texto(page.getByTestId('passo-producao'))
  check(
    'a próxima semana aparece na lista avisando que ainda não começou, e o trecho dela não lança ("A semana deste trecho ainda não começou")',
    /ainda não começou/.test(fora) && (await page.getByTestId('lancar-producao').isDisabled()) && /A semana deste trecho ainda não começou/.test(tProx),
    `${fora} · ${tProx.slice(0, 140)}`
  )
  const mProx = await noCelularPequeno('13_trecho_da_proxima_semana')
  check('sem rolagem em 360 × 640: o trecho da próxima semana (com o motivo) cabe na tela', cabe(mProx), curto(mProx))
  await seta(page).click()
  await page.waitForURL(URL_PROG)

  // ── a entrada depois: sobra a tarefa da demanda, e o contador soma os dois trechos concluídos ──
  await seta(page).click()
  await page.waitForURL(`${BASE}/`)
  await esperar(async () => /Para fazer · 1/i.test(await texto(paraFazer)), 8000)
  await esperar(async () => (await contador()) === 'Enviados hoje: 2', 15000)
  const e1 = await tarefasDaEntrada()
  check(
    'entrada depois: "Para fazer · 1" (a tarefa da demanda, que o trecho programado atende) e o contador "Enviados hoje: 2": os lançamentos dos trechos não contam como produção sem tarefa',
    e1.length === 1 && e1[0].tipo === 'demanda' && e1[0].id === cad.itens[1].id && (await contador()) === 'Enviados hoje: 2',
    `${curto(e1.map((t) => t.texto.slice(0, 60)))} · ${await contador()}`
  )
  await temas(page, '14_entrada_depois')
  const pilhaAntesDaDemanda = await posicaoNaPilha()
  await page.locator(`[data-testid=item-demanda][data-item="${cad.itens[1].id}"]`).click()
  await page.waitForURL(`${BASE}/demandas/${cad.itens[1].id}`)
  await page.getByTestId('tela-tarefa').waitFor()
  await seta(page).click()
  await page.waitForURL(`${BASE}/`)
  check(
    'da entrada, a tarefa da demanda abre e a seta volta para a entrada, sem deixar tela na pilha',
    page.url() === `${BASE}/` && (await posicaoNaPilha()) === pilhaAntesDaDemanda,
    `pilha ${pilhaAntesDaDemanda} → ${await posicaoNaPilha()}`
  )

  // ── a conta do encarregado: as tarefas das equipes dele, com o campo "Equipe" ──
  const ctxEnc = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    hasTouch: true,
    serviceWorkers: 'allow'
  })
  const pEnc = await ctxEnc.newPage()
  pEnc.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  pEnc.setDefaultTimeout(15000)
  await pEnc.goto(`${BASE}/login`)
  await pEnc.fill('#email', cad.loginEnc.email)
  await pEnc.fill('#senha', cad.loginEnc.senha)
  await pEnc.getByRole('button', { name: 'Entrar' }).click()
  await pEnc.waitForURL(`${BASE}/`)
  const listaEnc = pEnc.getByTestId('para-fazer')
  await listaEnc.waitFor({ timeout: 30000 })
  await esperar(async () => /Para fazer · 2/i.test(await texto(listaEnc)), 20000)
  const campoEquipe = pEnc.getByRole('button', { name: /^Equipe/ })
  const eEnc = await tarefasDaEntrada(pEnc)
  check(
    'conta do encarregado: a entrada traz as tarefas das duas equipes ("Para fazer · 2": a demanda da Roçada e o trecho da Capina, com o nome da equipe), e o campo "Equipe" em "Todas"',
    eEnc.length === 2 && eEnc.some((t) => t.id === cad.itens[1].id) && eEnc.some((t) => t.id === cad.trechos.cap.id && /CAPINA QUIMICA 01/.test(t.texto)) &&
      (await campoEquipe.count()) === 1 && /Todas/.test(await texto(campoEquipe)),
    `${curto(eEnc.map((t) => t.texto.slice(0, 70)))} · ${(await campoEquipe.count()) ? await texto(campoEquipe) : 'sem o campo'}`
  )
  await temas(pEnc, '15_entrada_do_encarregado')
  await escolher(pEnc, /^Equipe/, /CAPINA QUIMICA 01/)
  await esperar(async () => /Para fazer \(filtrados\) · 1/i.test(await texto(listaEnc)), 5000)
  const eCap = await tarefasDaEntrada(pEnc)
  await pEnc.reload({ waitUntil: 'domcontentloaded' })
  await listaEnc.waitFor({ timeout: 30000 })
  await esperar(async () => /Para fazer \(filtrados\) · 1/i.test(await texto(listaEnc)), 15000)
  check(
    'o campo "Equipe" deixa a lista numa equipe só ("Para fazer (filtrados) · 1": o trecho da Capina química), e a escolha continua depois de o app ser aberto de novo',
    eCap.length === 1 && eCap[0].id === cad.trechos.cap.id && /Para fazer \(filtrados\) · 1/i.test(await texto(listaEnc)) && /CAPINA QUIMICA 01/.test(await texto(campoEquipe)),
    `${curto(eCap.map((t) => t.texto.slice(0, 60)))} · ${await texto(campoEquipe)}`
  )
  await escolher(pEnc, /^Equipe/, /^Todas/)
  await esperar(async () => /Para fazer · 2/i.test(await texto(listaEnc)), 5000)
  check('"Todas" volta a mostrar as tarefas das duas equipes', /Para fazer · 2/i.test(await texto(listaEnc)) && (await tarefasDaEntrada(pEnc)).length === 2)
  await ctxEnc.close()

  // ── o que o app recebe do servidor, pela conta da equipe ──
  const daEquipe = createClient(URL_API, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: erroEquipe } = await daEquipe.auth.signInWithPassword({ email: cad.login.email, password: cad.login.senha })
  if (erroEquipe) throw erroEquipe
  const recebido = await rpc('campo_programacao', { _obra_id: cad.obra.id }, daEquipe)
  const idsRecebidos = (recebido?.semanas ?? []).flatMap((s) => s.itens.map((i) => i.id))
  check(
    'a programação que o app recebe: só o que falta fazer da equipe (o da demanda e o da próxima semana), com serviço, unidade e quantidade prevista',
    idsRecebidos.length === 2 && idsRecebidos.includes(cad.trechos.demanda.id) && idsRecebidos.includes(cad.trechos.prox.id) &&
      (recebido.semanas ?? []).every((s) => s.itens.every((i) => !!i.servico?.nome && !!i.servico?.unidade && Number(i.quantidade_prevista) > 0)),
    curto(idsRecebidos)
  )
  check('nenhum erro de página durante o roteiro', erros.length === 0, erros.join(' | '))
} catch (e) {
  falhas++
  console.log(`✗ o roteiro parou: ${e?.stack ?? e}`)
  if (page) {
    try {
      await page.screenshot({ path: `${S}/zz_onde_parou.png` })
      console.log(`  em ${page.url()}: ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400)}`)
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

/** Apaga o que o roteiro criou no banco local: obra (com programação, demanda, lançamentos e fotos), arquivos, conta e empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      // as fotos registradas saem com a obra (delete-obra); as que só subiram ao bucket saem aqui
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (programação, demanda, lançamentos e fotos)')
      const resto = [...cad.arquivos]
      for (const pasta of ['demanda', 'programacao', 'campo', 'avulsa']) {
        const { data: sobra } = await sb.storage.from(BUCKET).list(`${cad.empresa.id}/${cad.obra.id}/${pasta}`, { limit: 1000 })
        for (const o of sobra ?? []) resto.push(`${cad.empresa.id}/${cad.obra.id}/${pasta}/${o.name}`)
      }
      if (resto.length) await sb.storage.from(BUCKET).remove([...new Set(resto)])
      feito.push('arquivos do bucket')
    }
    if (cad.apontador) {
      await fn('delete-usuario', { id: cad.apontador.id })
      feito.push('conta da equipe')
    }
    if (cad.contaDoEncarregado) {
      await fn('delete-usuario', { id: cad.contaDoEncarregado.id })
      feito.push('conta do encarregado')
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
