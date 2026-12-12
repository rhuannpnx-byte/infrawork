// O app de campo na obra de CONSERVA, de ponta a ponta, no build de produção com o service worker (vite preview na
// 5184, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY do stack local) e o banco local (migrações 0078/0079).
//
// O que prova (etapa 1C do módulo de conserva):
//   - a obra de conserva: frente de serviço, trator pelo apelido (a equipe vem dele) e só os serviços da frente;
//   - o km pela posição do celular, com os EIXOS REAIS da BR-060 e da BR-452 (copiados da 6.508 local) e os marcos de
//     km das placas: "Usar minha posição" preenche o km esperado (erro < 20 m) e escolhe a rodovia mais perta;
//   - as duas fotos de campo do cliente (pontos de aceite, a câmera deles carimba o km): o km do app contra o das
//     placas e contra o carimbo;
//   - lançar roçada mecanizada (um lado), roçada manual (três lados → três lançamentos), remendo (C × L × E em t) e
//     limpeza de drenagem (extensão); a quantidade aparece calculada e não se edita;
//   - a foto do lançamento com a linha "BR-060 km 251,2xx Norte" na marca d'água;
//   - sem rede: lançar mais um, reabrir o app sem rede (service worker), a rede volta e a fila sobe sozinha;
//   - no banco: as medidas, a quantidade do banco = a do app, o gps gravado e gps_desvio_m pequeno; a foto ligada;
//   - reabrir um lançamento com medida mostra os campos certos;
//   - o tamanho da resposta de campo_eixos e o tempo da projeção no celular simulado;
//   - capturas em 390 px nos dois temas (setup com frente e trator, cada forma do formulário, lista) e o axe nelas.
// Cria a empresa, a obra, os locais, o apontador e o resto do cadastro no banco local; apaga tudo no fim.
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:56421 e VITE_SUPABASE_ANON_KEY do local)
//   VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/campo-conserva.mjs <pasta das capturas>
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

const [S = 'capturas-conserva'] = process.argv.slice(2)
const URL_API = process.env.SUPABASE_URL_LOCAL ?? 'http://127.0.0.1:56421'
const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY
const SENHA_GOD = process.env.E2E_SENHA_LOCAL ?? 'InfraWork-local-2026'
const BASE = process.env.E2E_CAMPO_URL ?? 'http://localhost:5184'
if (!ANON) throw new Error('VITE_SUPABASE_ANON_KEY (a chave anon do stack local) é obrigatória')
if (!/127\.0\.0\.1|localhost/.test(URL_API)) throw new Error(`só contra o stack local (${URL_API})`)
mkdirSync(S, { recursive: true })
const CAMPO = fileURLToPath(new URL('../../../campo/', import.meta.url))
const STAMP = Date.now().toString(36)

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
const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
const HOJE = diaSP(new Date())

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
async function rpc(nome, args) {
  const { data, error } = await sb.rpc(nome, args)
  if (error) throw new Error(`${nome}: ${error.message}`)
  return data
}
async function q(tabela, montar) {
  const { data, error } = await montar(sb.from(tabela))
  if (error) throw new Error(`${tabela}: ${error.message}`)
  return data
}

const cad = { empresa: null, obra: null, apontador: null, veiculos: [] }
/** As placas de km (do KMZ do cliente) guardadas no arquivo de teste do app: [km, lat, lng]. */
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
/** "251+237" → 251,237 */
const kmDoTexto = (t) => {
  const m = /^(\d+)\+(\d+(?:,\d+)?)$/.exec(t.trim())
  return m ? Number(m[1]) + Number(m[2].replace(',', '.')) / 1000 : NaN
}

async function cadastrar() {
  cad.empresa = await fn('create-empresa', { nome: `Conserva E2E ${STAMP}` })
  await q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave: 'conserva', valor: true }).select())
  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Conserva (teste ${STAMP})`, codigo: `CONS-${STAMP}` })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })

  // as rodovias: os mesmos eixos da 6.508 local (traçado, comprimento, numeração), com os lados de cada uma
  const origem = sqlJson(`select json_agg(json_build_object('nome', t.nome, 'geometry_geojson', t.geometry_geojson,
      'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
      'unidade_espaco_padrao', t.unidade_espaco_padrao, 'marcador_valor_inicial', t.marcador_valor_inicial,
      'geometry_sentido', t.geometry_sentido) order by t.nome)
    from obra_trecho t join obras o on o.id = t.obra_id where o.codigo = '6.508' and t.nome in ('BR-060', 'BR-452')`)
  if (origem?.length !== 2) throw new Error('a cópia local da 6.508 não tem os locais BR-060 e BR-452')
  const LADOS = {
    'BR-060': { LD: 'Sul', CC: 'Canteiro central', LE: 'Norte' },
    'BR-452': { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' }
  }
  cad.locais = {}
  for (const [i, o] of origem.entries()) {
    const [t] = await q('obra_trecho', (x) => x.insert({ obra_id: OC, ordem: i, ...o, lado_rotulos: LADOS[o.nome] }).select('id, nome'))
    cad.locais[o.nome] = t.id
    const n = await rpc('trecho_marcos_salvar', { _trecho_id: t.id, _marcos: PLACAS[o.nome].map(([km, lat, lng]) => ({ km, lat, lng })) })
    check(`cadastro: ${o.nome} com o traçado da 6.508 (${o.geometry_geojson.coordinates.length} vértices) e ${n} marcos de km das placas`, n === PLACAS[o.nome].length)
  }

  // equipes, encarregado, tratores com apelido e contrato
  const [enc] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'José da Roçada' }).select())
  const [encRem] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'Paulo do Remendo' }).select())
  const equipes = await q('equipe', (t) =>
    t.insert([
      { obra_id: OC, nome: 'Roçada 1', tipo: 'Conserva', encarregado_id: enc.id, ordem: 1 },
      { obra_id: OC, nome: 'Roçada manual 1', tipo: 'Conserva', encarregado_id: enc.id, ordem: 2 },
      { obra_id: OC, nome: 'Remendo 1', tipo: 'Conserva', encarregado_id: encRem.id, ordem: 3 },
      { obra_id: OC, nome: 'Drenagem 1', tipo: 'Conserva', encarregado_id: encRem.id, ordem: 4 }
    ]).select().order('ordem')
  )
  cad.equipes = Object.fromEntries(equipes.map((e) => [e.nome, e.id]))
  cad.enc = { [enc.nome]: enc.id, [encRem.nome]: encRem.id }
  const tratores = await q('frota_veiculo', (t) =>
    t.insert([
      { empresa_id: cad.empresa.id, prefixo: `TR-${STAMP}-1`, tipo: 'trator', modelo: 'Trator com roçadeira' },
      { empresa_id: cad.empresa.id, prefixo: `TR-${STAMP}-3`, tipo: 'trator', modelo: 'Trator com roçadeira articulada' }
    ]).select().order('prefixo')
  )
  cad.veiculos = tratores.map((t) => t.id)
  const equipamentos = await q('obra_equipamento', (t) =>
    t.insert([
      { obra_id: OC, veiculo_id: tratores[0].id, apelido: 'TP 01', equipe_id: cad.equipes['Roçada 1'] },
      { obra_id: OC, veiculo_id: tratores[1].id, apelido: 'TP 03', equipe_id: cad.equipes['Roçada 1'] }
    ]).select().order('apelido')
  )
  cad.equipamentos = Object.fromEntries(equipamentos.map((e) => [e.apelido, e.id]))
  const [contrato] = await q('obra_contrato', (t) => t.insert({ obra_id: OC, numero: '10', nome: 'Conserva BR-060 e BR-452' }).select())

  // serviços com forma de medir e frentes
  const sv = (s) => rpc('conserva_servico_salvar', { _obra_id: OC, _servico: s })
  cad.servicos = {
    rocada: await sv({ descricao: 'Roçada mecanizada', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true, pede_chuva: true, pede_gps: true }),
    manual: await sv({ descricao: 'Roçada manual', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true, pede_gps: true }),
    remendo: await sv({ descricao: 'Remendo profundo', unidade: 't', modo_medicao: 'dimensoes', medida_fator: 2.4, pede_lado: true, pede_faixa: true }),
    drenagem: await sv({ descricao: 'Limpeza de drenagem', unidade: 'm', modo_medicao: 'extensao', pede_lado: true, pede_chuva: true, pede_gps: true })
  }
  const frentes = await q('obra_frente', (t) =>
    t.insert([
      { obra_id: OC, contrato_id: contrato.id, nome: 'Roçada mecanizada', layout: 'area_lado', executor: 'equipamento', ordem: 1 },
      { obra_id: OC, contrato_id: contrato.id, nome: 'Roçada manual', layout: 'area_tres_lados', executor: 'equipe', ordem: 2 },
      { obra_id: OC, contrato_id: contrato.id, nome: 'Remendos', layout: 'dimensoes', executor: 'equipe', ordem: 3 },
      { obra_id: OC, contrato_id: contrato.id, nome: 'Limpeza de drenagem', layout: 'extensao_lados', executor: 'equipe', ordem: 4 }
    ]).select().order('ordem')
  )
  cad.frentes = Object.fromEntries(frentes.map((f) => [f.nome, f.id]))
  await rpc('conserva_frente_servicos_salvar', { _frente_id: frentes[0].id, _servicos: [cad.servicos.rocada] })
  await rpc('conserva_frente_servicos_salvar', { _frente_id: frentes[1].id, _servicos: [cad.servicos.manual] })
  await rpc('conserva_frente_servicos_salvar', { _frente_id: frentes[2].id, _servicos: [{ item_orcamentario_id: cad.servicos.remendo, rotulo: 'Remendo' }] })
  await rpc('conserva_frente_servicos_salvar', { _frente_id: frentes[3].id, _servicos: [cad.servicos.drenagem] })

  // o apontador, só com esta obra
  const email = `apontador.conserva.${STAMP}@e2e.local`
  const senha = `Campo-${STAMP}-123`
  cad.apontador = await fn('create-usuario', { email, nome: 'Apontador da Conserva', role: 'apontador', empresa_id: cad.empresa.id, password: senha })
  await fn('grant-obra-permissao', { obra_id: OC, user_id: cad.apontador.id })
  // a conta nasce com senha provisória (0092): a de teste entra direto, sem a tela de definir a senha
  sql(`update profiles set trocar_senha = false where id = '${cad.apontador.id}'`)
  cad.login = { email, senha }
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
            c.onsuccess = () => ok(c.result)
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
  const opcoes = (await f.getByRole('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t && t !== 'Fechar')
  await f.getByRole('button', { name: item }).first().click()
  await page.waitForTimeout(200)
  return opcoes
}
const temas = async (page, nome, axe = []) => {
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${S}/${nome}_claro.png` })
  if (axe) await rodarAxe(page, `${nome} (claro)`)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${S}/${nome}_escuro.png` })
  if (axe) await rodarAxe(page, `${nome} (escuro)`)
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
}
const achadosAxe = []
async function rodarAxe(page, nome) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  for (const v of r.violations) achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
}
/** "Usar minha posição" num campo, com o celular num ponto; devolve o km preenchido e o tempo da projeção. */
async function usarPosicao(page, ctx, ponto, botao) {
  await ctx.setGeolocation(ponto)
  const b = page.getByRole('button', { name: botao })
  const caixa = b.locator('xpath=..')
  const antes = (await caixa.locator('[role=status]').innerText()).trim()
  await b.click()
  // espera a leitura nova (o texto muda e diz o eixo, "longe" ou o motivo)
  for (let i = 0; i < 150; i++) {
    const agora = (await caixa.locator('[role=status]').innerText()).trim()
    if (agora !== antes && /do eixo|Longe|Digite/.test(agora)) break
    await page.waitForTimeout(100)
  }
  return {
    status: (await caixa.locator('[role=status]').innerText()).trim(),
    ms: Number(await caixa.getAttribute('data-ms'))
  }
}
const valorDo = (page, rotulo) => page.getByLabel(rotulo, { exact: true }).inputValue()

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const resultados = { app: {}, kms: [], aceite: [], tempos: [] }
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
    geolocation: pontoNoKm('BR-060', 250)
  })
  const page = await ctx.newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.on('dialog', (d) => d.accept())
  page.setDefaultTimeout(15000)
  let eixosResposta = null
  page.on('response', async (r) => {
    if (!r.url().includes('/rpc/campo_eixos')) return
    try {
      const corpo = await r.body()
      const tam = await r.request().sizes()
      eixosResposta = { bytes: corpo.length, transferidos: tam.responseBodySize, gzip: r.headers()['content-encoding'] ?? null, ms: r.request().timing().responseEnd }
    } catch {
      /* a página fechou */
    }
  })

  // entrada: a tela inicial só diz "Funciona sem sinal" com o catálogo E os eixos guardados
  await page.goto(`${BASE}/login`)
  await page.fill('#email', cad.login.email)
  await page.fill('#senha', cad.login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const situacao = page.getByTestId('situacao-sem-sinal')
  await situacao.waitFor({ timeout: 30000 })
  for (let i = 0; i < 200 && (await situacao.getAttribute('data-situacao')) !== 'pronto'; i++) await page.waitForTimeout(150)
  const g0 = await guardado(page, ['cat_eixo', 'cat_catalogo'])
  check(
    'entrada: "Funciona sem sinal" só com o catálogo e os eixos das duas rodovias guardados (traçado a cada 50 m e marcos)',
    (await situacao.getAttribute('data-situacao')) === 'pronto' && g0.cat_eixo.length === 2 &&
      g0.cat_eixo.every((e) => e.pontos.length > 3500 && e.marcos.length > 190) && g0.cat_catalogo[0]?.obra?.modalidade === 'conserva',
    `${(await situacao.innerText()).replace(/\s+/g, ' ')} · ${g0.cat_eixo.map((e) => `${e.pontos.length} pontos/${e.marcos.length} marcos`).join(', ')}`
  )
  resultados.eixos = eixosResposta
  check('campo_eixos: o tamanho da resposta', !!eixosResposta, curto(eixosResposta))
  await temas(page, '01_inicio')

  // ── 1. roçada mecanizada pelo trator (um lado) ──
  await page.getByText('Produção', { exact: true }).first().click()
  await page.waitForURL(`${BASE}/producao`)
  await page.getByRole('button', { name: /Nova sessão/ }).click()
  await page.waitForURL(`${BASE}/producao/setup`)
  const frentes = await escolher(page, /Frente de serviço/, /^Roçada mecanizada/)
  const tratores = await escolher(page, /^Equipamento/, /^TP 01/)
  const setupTexto = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
  check(
    'setup: as frentes da obra, o trator pelo apelido e a equipe e o encarregado vindo do trator',
    frentes.length === 4 && tratores.length === 2 && /Equipe \(do equipamento\) Roçada 1/i.test(setupTexto) && /José da Roçada/.test(setupTexto),
    `${frentes.length} frentes, ${tratores.length} tratores · ${setupTexto.slice(0, 260)}`
  )
  await temas(page, '02_setup_frente_trator')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.waitForURL(`${BASE}/producao/session`)
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  await folha(page).waitFor()
  const servicosDaFrente = (await folha(page).getByRole('button').allInnerTexts()).map((t) => t.trim()).filter((t) => t && !/Fechar/.test(t))
  check('sessão: só os serviços da frente', servicosDaFrente.length === 1 && /Roçada mecanizada/.test(servicosDaFrente[0]), servicosDaFrente.join(' | '))
  await folha(page).getByRole('button', { name: /Roçada mecanizada/ }).click()
  await page.getByRole('dialog').waitFor()

  // aceite: a foto de campo "BR-060 km 388,200" (a câmera do cliente carimba o km)
  for (const f of [
    { br: 'BR-060', ponto: { latitude: -17.824594, longitude: -50.956719, accuracy: 5 }, carimbo: 388.2 },
    { br: 'BR-452', ponto: { latitude: -18.3838563, longitude: -49.34387268, accuracy: 5 }, carimbo: 184.65 }
  ]) {
    const r = await usarPosicao(page, ctx, f.ponto, 'Usar minha posição no km inicial')
    const km = kmDoTexto(await valorDo(page, 'Km inicial *'))
    const local = (await page.getByRole('button', { name: /^Local/ }).first().innerText()).replace(/\s+/g, ' ')
    resultados.aceite.push({ ...f, km, local, status: r.status, erroCarimbo_m: Math.round(Math.abs(km - f.carimbo) * 1000 * 10) / 10 })
    resultados.tempos.push(r.ms)
  }
  // o km das placas nesses pontos (conta independente, no Node, pelas placas vizinhas)
  for (const a of resultados.aceite) {
    const p = PLACAS[a.br]
    const lat = a.ponto.latitude
    const c = Math.cos((lat * Math.PI) / 180)
    const d = (x) => Math.hypot((x[2] - a.ponto.longitude) * c, x[1] - lat)
    let k = 0
    for (let i = 1; i < p.length; i++) if (d(p[i]) < d(p[k])) k = i
    const v = [p[k - 1], p[k + 1]].filter(Boolean).sort((x, y) => d(x) - d(y))[0]
    const [px, py, vx, vy] = [(p[k][2] - a.ponto.longitude) * c, p[k][1] - lat, (v[2] - a.ponto.longitude) * c, v[1] - lat]
    const t = (-px * (vx - px) - py * (vy - py)) / ((vx - px) ** 2 + (vy - py) ** 2)
    a.kmPlacas = Math.round((p[k][0] + t * (v[0] - p[k][0])) * 1000) / 1000
    a.erroPlacas_m = Math.round(Math.abs(a.km - a.kmPlacas) * 1000 * 10) / 10
  }
  check(
    'aceite (fotos de campo do cliente): o app escolhe a rodovia certa e dá o km das placas (erro < 30 m); a diferença para o carimbo da câmera fica no relatório',
    resultados.aceite.every((a) => a.local.includes(a.br) && a.erroPlacas_m < 30),
    resultados.aceite.map((a) => `${a.br}: app km ${a.km.toFixed(3)} · placas ${a.kmPlacas.toFixed(3)} (${a.erroPlacas_m} m) · carimbo ${a.carimbo.toFixed(3)} (${a.erroCarimbo_m} m) · ${a.status}`).join(' | ')
  )
  // a roçada de verdade: do km 250 ao km 251,3 na BR-060, lado Norte, 4 m, com chuva
  await escolher(page, /^Local/, /^BR-060/)
  const ini = await usarPosicao(page, ctx, pontoNoKm('BR-060', 250), 'Usar minha posição no km inicial')
  const fim = await usarPosicao(page, ctx, pontoNoKm('BR-060', 251.3), 'Usar minha posição no km final')
  resultados.tempos.push(ini.ms, fim.ms)
  const kmIni = kmDoTexto(await valorDo(page, 'Km inicial *'))
  const kmFim = kmDoTexto(await valorDo(page, 'Km final *'))
  resultados.kms.push({ esperado: 250, km: kmIni }, { esperado: 251.3, km: kmFim })
  check(
    '"Usar minha posição" preenche o km esperado (erro < 20 m), mostra a precisão e a distância ao eixo',
    Math.abs(kmIni - 250) * 1000 < 20 && Math.abs(kmFim - 251.3) * 1000 < 20 && /precisão ±5 m · a \d+ m do eixo/.test(ini.status),
    `km ${kmIni.toFixed(3)} (erro ${(Math.abs(kmIni - 250) * 1000).toFixed(1)} m), km ${kmFim.toFixed(3)} (erro ${(Math.abs(kmFim - 251.3) * 1000).toFixed(1)} m) · ${ini.status}`
  )
  await folha(page).getByRole('radio', { name: 'Norte' }).click()
  await page.getByLabel('Largura (m) *').fill('4')
  await folha(page).getByRole('switch', { name: /Choveu/ }).click()
  const qtdRocada = Number(await page.getByTestId('quantidade-calculada').locator('[data-quantidade]').getAttribute('data-quantidade'))
  const caixaQtd = (await page.getByTestId('quantidade-calculada').innerText()).replace(/\s+/g, ' ')
  check(
    'roçada mecanizada: a quantidade é calculada ao vivo (extensão × largura em ha) e não há campo de quantidade',
    qtdRocada > 0.5 && qtdRocada < 0.53 && (await page.getByLabel(/^Quantidade/).count()) === 0,
    caixaQtd
  )
  await temas(page, '03_form_extensao_largura')
  await folha(page).getByRole('button', { name: 'Adicionar lançamento' }).click()
  await page.getByTestId('lancamento').first().waitFor()

  // a foto do lançamento, com a linha do km
  await page.getByRole('button', { name: /Foto do lançamento de Roçada mecanizada/ }).click()
  await page.waitForURL(`${BASE}/fotos/capture`)
  await ctx.setGeolocation(pontoNoKm('BR-060', 251.2))
  await page.waitForTimeout(3500)
  await page.getByRole('button', { name: 'Tirar foto', exact: true }).click()
  await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
  const linhaKm = (await page.getByTestId('linha-km').innerText()).trim()
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${S}/04_foto_com_km_claro.png` })
  check('foto do lançamento: a marca d\'água ganha a linha "BR-060 km 251,2xx Norte" (o km onde a foto foi tirada)', /^BR-060 km 251,(1[89]\d|2[01]\d) Norte$/.test(linhaKm), linhaKm)
  await (await page.getByRole('button', { name: 'Salvar foto' })).click()
  await page.waitForURL(`${BASE}/producao/session`)
  await page.getByRole('button', { name: /Finalizar sessão \(1\)/ }).click()
  await page.waitForURL(`${BASE}/producao`)

  // ── 2. roçada manual, três lados na mesma passada (BR-452, o local vem da posição) ──
  await page.getByRole('button', { name: /Nova sessão/ }).click()
  await escolher(page, /Frente de serviço/, /^Roçada manual/)
  await escolher(page, /^Encarregado/, /José da Roçada/)
  await escolher(page, /^Equipe/, /^Roçada manual 1/)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  await folha(page).getByRole('button', { name: /Roçada manual/ }).click()
  await page.getByRole('dialog').waitFor()
  const m1 = await usarPosicao(page, ctx, pontoNoKm('BR-452', 100.2), 'Usar minha posição no km inicial')
  const m2 = await usarPosicao(page, ctx, pontoNoKm('BR-452', 100.9), 'Usar minha posição no km final')
  resultados.tempos.push(m1.ms, m2.ms)
  const localManual = (await page.getByRole('button', { name: /^Local/ }).first().innerText()).replace(/\s+/g, ' ')
  const k1 = kmDoTexto(await valorDo(page, 'Km inicial *'))
  const k2 = kmDoTexto(await valorDo(page, 'Km final *'))
  resultados.kms.push({ esperado: 100.2, km: k1 }, { esperado: 100.9, km: k2 })
  check(
    'roçada manual: sem local escolhido, a posição escolhe a BR-452 e preenche os dois km (erro < 20 m)',
    /BR-452/.test(localManual) && Math.abs(k1 - 100.2) * 1000 < 20 && Math.abs(k2 - 100.9) * 1000 < 20,
    `${localManual} · km ${k1.toFixed(3)} e ${k2.toFixed(3)}`
  )
  await page.getByLabel('Leste (m)').fill('4')
  await page.getByLabel('Canteiro central (m)').fill('2,5')
  await page.getByLabel('Oeste (m)').fill('4')
  const qtdManual = Number(await page.getByTestId('quantidade-calculada').locator('[data-quantidade]').getAttribute('data-quantidade'))
  await temas(page, '05_form_tres_lados')
  await folha(page).getByRole('button', { name: 'Adicionar lançamento' }).click()
  await page.waitForTimeout(300)
  const cartoes = await page.getByTestId('lancamento').allInnerTexts()
  check(
    'roçada manual em três lados: três lançamentos, um por lado, cada um com a sua área',
    cartoes.length === 3 && ['Leste', 'Canteiro central', 'Oeste'].every((l) => cartoes.some((c) => c.includes(l))),
    cartoes.map((c) => c.replace(/\s+/g, ' ').slice(0, 90)).join(' | ')
  )
  await temas(page, '06_sessao_tres_lados')
  await page.getByRole('button', { name: /Finalizar sessão \(3\)/ }).click()
  await page.waitForURL(`${BASE}/producao`)

  // ── 3. remendo: km, lado, faixa e C × L × E (toneladas) ──
  await page.getByRole('button', { name: /Nova sessão/ }).click()
  await escolher(page, /Frente de serviço/, /^Remendos/)
  await escolher(page, /^Encarregado/, /Paulo do Remendo/)
  await escolher(page, /^Equipe/, /^Remendo 1/)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  const nomeRemendo = (await folha(page).getByRole('button').allInnerTexts()).find((t) => /Remendo/.test(t)) ?? ''
  await folha(page).getByRole('button', { name: /Remendo/ }).click()
  await page.getByRole('dialog').waitFor()
  const r1 = await usarPosicao(page, ctx, pontoNoKm('BR-060', 300.45), 'Usar minha posição no km')
  resultados.tempos.push(r1.ms)
  const kRem = kmDoTexto(await valorDo(page, 'Km *'))
  resultados.kms.push({ esperado: 300.45, km: kRem })
  await folha(page).getByRole('radio', { name: 'Sul' }).click()
  await folha(page).getByRole('radio', { name: '2ª faixa' }).click()
  await page.getByLabel('Comprimento (m) *').fill('3')
  await page.getByLabel('Largura (m) *').fill('1,2')
  await page.getByLabel('Espessura (m) *').fill('0,05')
  const qtdRemendo = Number(await page.getByTestId('quantidade-calculada').locator('[data-quantidade]').getAttribute('data-quantidade'))
  check(
    'remendo: o nome do serviço na frente ("Remendo"), o km pela posição e 3 × 1,2 × 0,05 × 2,4 = 0,432 t',
    /^S\d+ Remendo$/.test(nomeRemendo.split(/\n/)[0].trim()) && Math.abs(kRem - 300.45) * 1000 < 20 && qtdRemendo === 0.432,
    `${nomeRemendo.replace(/\s+/g, ' ')} · km ${kRem.toFixed(3)} · ${qtdRemendo} t`
  )
  await temas(page, '07_form_dimensoes')
  await folha(page).getByRole('button', { name: 'Adicionar lançamento' }).click()
  await page.getByRole('button', { name: /Finalizar sessão \(1\)/ }).click()
  await page.waitForURL(`${BASE}/producao`)

  // a fila sobe com rede: espera o envio das três sessões e da foto
  const FILAS = ['out_producao', 'out_foto']
  const pendentes = (g) => FILAS.flatMap((t) => g[t].filter((x) => x.syncStatus !== 'SYNCED').map((x) => `${t}:${x.syncStatus}:${x.failureReason ?? ''}`))
  let g1 = await guardado(page, FILAS)
  for (let i = 0; i < 60 && pendentes(g1).length; i++) {
    await page.waitForTimeout(1000)
    if (i % 10 === 9) await page.evaluate(() => window.dispatchEvent(new Event('online')))
    g1 = await guardado(page, FILAS)
  }
  check('com rede: as três sessões e a foto foram enviadas', pendentes(g1).length === 0 && g1.out_producao.length === 5, pendentes(g1).join(', ') || `${g1.out_producao.length} lançamentos`)

  // ── 4. sem rede: limpeza de drenagem (extensão), reabrir o app sem rede, a rede volta ──
  await page.evaluate(async () => {
    await navigator.serviceWorker?.ready
  })
  await page.waitForTimeout(1200)
  await ctx.setOffline(true)
  await page.getByRole('button', { name: /Nova sessão/ }).click()
  await escolher(page, /Frente de serviço/, /^Limpeza de drenagem/)
  await escolher(page, /^Encarregado/, /Paulo do Remendo/)
  await escolher(page, /^Equipe/, /^Drenagem 1/)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  await folha(page).getByRole('button', { name: /Limpeza de drenagem/ }).click()
  await page.getByRole('dialog').waitFor()
  const d1 = await usarPosicao(page, ctx, pontoNoKm('BR-452', 50.1), 'Usar minha posição no km inicial')
  const d2 = await usarPosicao(page, ctx, pontoNoKm('BR-452', 50.6), 'Usar minha posição no km final')
  resultados.tempos.push(d1.ms, d2.ms)
  const kd1 = kmDoTexto(await valorDo(page, 'Km inicial *'))
  const kd2 = kmDoTexto(await valorDo(page, 'Km final *'))
  resultados.kms.push({ esperado: 50.1, km: kd1 }, { esperado: 50.6, km: kd2 })
  await folha(page).getByRole('radio', { name: 'Oeste' }).click()
  await folha(page).getByRole('switch', { name: /Choveu/ }).click()
  const qtdDren = Number(await page.getByTestId('quantidade-calculada').locator('[data-quantidade]').getAttribute('data-quantidade'))
  check('sem rede: o km pela posição continua (eixo guardado no aparelho) e a extensão é calculada', Math.abs(kd1 - 50.1) * 1000 < 20 && Math.abs(kd2 - 50.6) * 1000 < 20 && qtdDren > 480 && qtdDren < 520, `km ${kd1} → ${kd2} · ${qtdDren} m`)
  await temas(page, '08_form_extensao')
  await folha(page).getByRole('button', { name: 'Adicionar lançamento' }).click()
  await page.getByRole('button', { name: /Finalizar sessão \(1\)/ }).click()
  await page.waitForURL(`${BASE}/producao`)
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await situacao.waitFor()
  await page.waitForTimeout(800)
  const semRede = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
  const g2 = await guardado(page, ['out_producao'])
  check(
    'sem rede: o app reabre pelo service worker, continua "Funciona sem sinal" e o lançamento fica na fila',
    (await situacao.getAttribute('data-situacao')) === 'pronto' && /1 lançamento de produção aguardando rede/.test(semRede) &&
      g2.out_producao.filter((x) => x.syncStatus !== 'SYNCED').length === 1,
    semRede.slice(0, 200)
  )
  await page.getByText('Produção', { exact: true }).first().click()
  await page.waitForURL(`${BASE}/producao`)
  await page.waitForTimeout(500)
  await temas(page, '09_lista_sessoes')
  const lista = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
  check(
    'lista: cada sessão mostra a frente, o executor (trator ou equipe), o lado e o km dos lançamentos',
    /Roçada mecanizada · TP 01/.test(lista) && /Norte/.test(lista) && /km 2(49,9|50,0)\d\d → km 251,[23]\d\d/.test(lista) && /Limpeza de drenagem/.test(lista) && /Oeste/.test(lista),
    lista.slice(0, 400)
  )
  await ctx.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  let g3 = await guardado(page, FILAS)
  for (let i = 0; i < 60 && pendentes(g3).length; i++) {
    await page.waitForTimeout(1000)
    g3 = await guardado(page, FILAS)
  }
  check('a rede volta e a fila sobe sozinha', pendentes(g3).length === 0 && g3.out_producao.length === 6, pendentes(g3).join(', ') || 'tudo enviado')

  // ── 5. reabrir um lançamento com medida: os campos certos ──
  await page.reload()
  await page.getByText(/Remendos/).first().click()
  await page.waitForURL(`${BASE}/producao/session`)
  await page.getByTestId('lancamento').first().locator('button').first().click()
  await page.getByRole('dialog').waitFor()
  const reaberto = {
    km: await valorDo(page, 'Km *'),
    sul: await folha(page).getByRole('radio', { name: 'Sul' }).getAttribute('aria-checked'),
    faixa: await folha(page).getByRole('radio', { name: '2ª faixa' }).getAttribute('aria-checked'),
    c: await valorDo(page, 'Comprimento (m) *'),
    l: await valorDo(page, 'Largura (m) *'),
    e: await valorDo(page, 'Espessura (m) *'),
    botao: await folha(page).getByRole('button', { name: 'Atualizar lançamento' }).count()
  }
  check(
    'editar: o remendo reabre com o km, o lado, a faixa e C × L × E',
    reaberto.sul === 'true' && reaberto.faixa === 'true' && reaberto.c === '3' && reaberto.l === '1,2' && reaberto.e === '0,05' && reaberto.botao === 1 && !!reaberto.km,
    curto(reaberto)
  )
  await temas(page, '10_editar_remendo')
  await folha(page).getByRole('button', { name: 'Fechar' }).click()

  // ── 6. o que ficou no banco ──
  const app = Object.fromEntries((await guardado(page, ['out_producao'])).out_producao.map((x) => [x.id, x]))
  const linhas = sqlJson(`select json_agg(json_build_object('app_uuid', app_uuid, 'servico', servico_nome, 'quantidade', quantidade,
      'lado', lado, 'faixa', faixa, 'comprimento_m', comprimento_m, 'largura_m', largura_m, 'espessura_m', espessura_m,
      'chuva', chuva, 'gps', gps, 'gps_desvio_m', gps_desvio_m, 'frente_id', frente_id, 'equipamento_id', equipamento_id,
      'equipe_id', equipe_id, 'encarregado_id', encarregado_id, 'trecho_id', trecho_id, 'posicao_inicio_m', posicao_inicio_m,
      'posicao_fim_m', posicao_fim_m, 'origem', origem, 'fotos', (select count(*) from acompanhamento_foto f where f.producao_id = p.id and f.excluida_em is null))
      order by created_at) from acompanhamento_producao p where obra_id = '${cad.obra.id}'`) ?? []
  const deApp = linhas.filter((l) => app[l.app_uuid])
  const iguais = deApp.every((l) => Number(l.quantidade) === app[l.app_uuid].quantidade)
  check(
    'banco: os 6 lançamentos do app, com a quantidade do banco igual à mostrada no app',
    linhas.length === 6 && deApp.length === 6 && iguais && linhas.every((l) => l.origem === 'campo'),
    deApp.map((l) => `${l.servico} ${l.lado}: banco ${l.quantidade} / app ${app[l.app_uuid].quantidade}`).join(' | ')
  )
  const roc = linhas.find((l) => l.servico === 'Roçada mecanizada')
  check(
    'banco: roçada mecanizada com a frente, o trator, a equipe e o encarregado do trator, lado LE, 4 m, chuva, gps e desvio pequeno',
    roc && roc.frente_id === cad.frentes['Roçada mecanizada'] && roc.equipamento_id === cad.equipamentos['TP 01'] && roc.equipe_id === cad.equipes['Roçada 1'] &&
      roc.encarregado_id === cad.enc['José da Roçada'] && roc.lado === 'LE' && Number(roc.largura_m) === 4 && roc.chuva === true && roc.trecho_id === cad.locais['BR-060'] &&
      roc.gps?.inicio?.posicao_m != null && roc.gps?.fim?.posicao_m != null && Number(roc.gps_desvio_m) < 2 && roc.quantidade === qtdRocada && roc.fotos === 1,
    curto({ ...roc, gps: roc?.gps && Object.keys(roc.gps) }, 400)
  )
  const manuais = linhas.filter((l) => l.servico === 'Roçada manual')
  check(
    'banco: roçada manual em três linhas (LD, CC, LE) com a largura de cada lado; a soma é a área mostrada no app',
    manuais.length === 3 && ['LD', 'CC', 'LE'].every((x) => manuais.some((m) => m.lado === x)) &&
      Math.abs(manuais.reduce((s, m) => s + Number(m.quantidade), 0) - qtdManual) < 0.00015 && manuais.every((m) => m.trecho_id === cad.locais['BR-452'] && Number(m.gps_desvio_m) < 2),
    manuais.map((m) => `${m.lado} ${m.largura_m} m → ${m.quantidade} ha (desvio ${m.gps_desvio_m})`).join(' | ') + ` · app ${qtdManual}`
  )
  const rem = linhas.find((l) => l.servico === 'Remendo profundo')
  check(
    'banco: remendo LD, faixa F2, 3 × 1,2 × 0,05 → 0,432 t; a posição final é a inicial + 3 m; gps e desvio pequeno',
    rem && rem.lado === 'LD' && rem.faixa === 'F2' && Number(rem.comprimento_m) === 3 && Number(rem.largura_m) === 1.2 && Number(rem.espessura_m) === 0.05 &&
      Number(rem.quantidade) === 0.432 && Math.abs(Number(rem.posicao_fim_m) - Number(rem.posicao_inicio_m) - 3) < 0.001 && Number(rem.gps_desvio_m) < 2,
    curto({ ...rem, gps: !!rem?.gps }, 400)
  )
  const dren = linhas.find((l) => l.servico === 'Limpeza de drenagem')
  check(
    'banco: limpeza de drenagem lançada sem rede: LE, chuva, a extensão em metros = a do app, gps e desvio pequeno',
    dren && dren.lado === 'LE' && dren.chuva === true && Number(dren.quantidade) === qtdDren && Number(dren.comprimento_m) === qtdDren && Number(dren.gps_desvio_m) < 2,
    curto({ ...dren, gps: !!dren?.gps }, 400)
  )
  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  await ctx.close()
} catch (e) {
  falhas++
  console.log('✗ exceção no roteiro:', String(e?.message ?? e).split('\n')[0])
} finally {
  await browser.close()
  if (!process.env.E2E_MANTER) await limpar()
  else console.log(`E2E_MANTER: obra ${cad.obra?.codigo} mantida no banco local`)
  if (preview) {
    preview.kill()
    console.log(`vite preview (pid ${preview.pid}) fechado`)
  }
}

// ── resumo ──
const erros = resultados.kms.map((k) => Math.abs(k.km - k.esperado) * 1000)
if (erros.length)
  console.log(`\nkm pela posição: ${erros.length} leituras, erro médio ${(erros.reduce((s, x) => s + x, 0) / erros.length).toFixed(1)} m, maior ${Math.max(...erros).toFixed(1)} m`)
const ms = resultados.tempos.filter((x) => Number.isFinite(x))
if (ms.length) console.log(`projeção no celular simulado (escolher a rodovia e projetar): ${ms.map((x) => x.toFixed(2)).join(', ')} ms`)
if (resultados.eixos)
  console.log(`campo_eixos: ${resultados.eixos.bytes.toLocaleString('pt-BR')} bytes de JSON; transferidos ${resultados.eixos.transferidos?.toLocaleString('pt-BR')} bytes (${resultados.eixos.gzip ?? 'sem compressão'})`)
for (const a of resultados.aceite)
  console.log(`aceite ${a.br}: app km ${a.km.toFixed(3)} · placas km ${a.kmPlacas?.toFixed(3)} (${a.erroPlacas_m} m) · carimbo km ${a.carimbo.toFixed(3)} (${a.erroCarimbo_m} m)`)
console.log(achadosAxe.length ? `axe: ${achadosAxe.length} achado(s)\n  ${achadosAxe.join('\n  ')}` : 'axe: nenhum achado nas telas capturadas')
console.log(`capturas em ${S}`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)

/** Apaga o que o roteiro criou no banco local: obra (com lançamentos e fotos), apontador, tratores e empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (lançamentos e fotos)')
    }
    if (cad.apontador) {
      await fn('delete-usuario', { id: cad.apontador.id })
      feito.push('apontador')
    }
    if (cad.veiculos.length) {
      await q('frota_veiculo', (t) => t.delete().in('id', cad.veiculos).select('id'))
      feito.push('tratores')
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
