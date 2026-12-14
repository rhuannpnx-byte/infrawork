// A POSIÇÃO DOS APARELHOS no app de campo (0115), de ponta a ponta, no build de produção com o service worker (vite
// preview na 5184, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY do stack local) e o banco local, com o GPS
// simulado pelo navegador. A conta que entra é a da equipe, numa obra de conserva montada pelo organograma.
//
// O que prova:
//   - sem a capacidade `posicao_aparelhos` da empresa o app nem liga o GPS: nada na fila do aparelho, nada no banco;
//   - com ela, a primeira posição sobe logo, com a equipe do login e o aparelho;
//   - parado ou andando pouco (30 m) não registra; andou 100 m, registra;
//   - sem rede: a posição fica na fila do aparelho (pela distância e, parado, pelo minuto) e sobe quando a rede volta;
//   - desligada a capacidade com o app aberto, o servidor recusa, o app confere a obra, para de coletar e a fila esvazia;
//   - o app não muda nada na tela: o texto da entrada é o mesmo com e sem a coleta, e nenhum erro de página.
// Cria a empresa, a obra, o organograma e a conta da equipe no banco local; apaga tudo no fim.
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   SUPABASE_URL_LOCAL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/campo-posicoes.mjs <pasta>
// O vite preview na 5184 é aberto pelo roteiro se não houver nada nela (e fechado no fim); E2E_CAMPO_URL muda o
// endereço. A senha do god local vem de E2E_SENHA_LOCAL (padrão: a do stack local). Leva uns 3 minutos: a regra do
// minuto é esperada no relógio de verdade.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { createClient } = require('@supabase/supabase-js')

const [S = 'capturas-posicoes'] = process.argv.slice(2)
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
    encoding: 'utf8'
  }).trim()
const sqlJson = (q) => JSON.parse(sql(q) || 'null')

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
const capacidade = (chave, valor) => q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave, valor }).select())

const cad = { empresa: null, obra: null, apontador: null }
async function cadastrar() {
  cad.empresa = await fn('create-empresa', { nome: `Posições E2E ${STAMP}` })
  await capacidade('conserva', true)
  await capacidade('posicao_aparelhos', false)
  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Conserva com posição (teste ${STAMP})`, codigo: `POS-${STAMP}` })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })
  const [contrato] = await q('obra_contrato', (t) => t.insert({ obra_id: OC, numero: '10', nome: 'Conserva' }).select())
  const sRoc = await rpc('conserva_servico_salvar', { _obra_id: OC, _servico: { descricao: 'Roçada manual', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true } })
  const tRoc = await rpc('conserva_tipo_salvar', { _obra_id: OC, _tipo: { nome: 'ROÇADA MANUAL', layout: 'area_lado', executor: 'equipe', servicos: [{ item_orcamentario_id: sRoc }] } })
  const [enc] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'José Encarregado' }).select())
  const email = `equipe.posicoes.${STAMP}@e2e.local`
  const senha = `Campo-${STAMP}-123`
  cad.apontador = await fn('create-usuario', { email, nome: 'Roçada manual 01', role: 'apontador', empresa_id: cad.empresa.id, password: senha })
  sql(`update profiles set trocar_senha = false where id = '${cad.apontador.id}'`)
  cad.login = { email, senha }
  cad.equipe = await rpc('conserva_equipe_salvar', { _obra_id: OC, _equipe: {
    nome: 'ROÇADA MANUAL 01', frente_id: tRoc, contrato_id: contrato.id, encarregado_id: enc.id, user_id: cad.apontador.id } })
}

// ── ajudas ──────────────────────────────────────────────────────────────────────────────────────────────────────
async function esperar(cond, ms = 20000, passo = 500) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((ok) => setTimeout(ok, passo))
  }
  return false
}
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))
/** As posições da obra no banco (a tabela é fechada para a API: lê como postgres). */
const noBanco = () =>
  sqlJson(`select coalesce(json_agg(json_build_object('lat', lat, 'lng', lng, 'equipe_id', equipe_id, 'user_id', user_id,
      'aparelho_id', aparelho_id, 'em', registrado_em) order by registrado_em), '[]') from campo_posicao where obra_id = '${cad.obra.id}'`)
/** A fila do aparelho (Dexie, tabela out_posicao). */
const naFila = (page) =>
  page.evaluate(async () => {
    const banco = await new Promise((ok, erro) => {
      const r = indexedDB.open('infrawork_campo')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => erro(r.error)
    })
    const linhas = banco.objectStoreNames.contains('out_posicao')
      ? await new Promise((ok) => {
          const c = banco.transaction('out_posicao').objectStore('out_posicao').getAll()
          c.onsuccess = () => ok(c.result)
        })
      : []
    banco.close()
    return linhas
  })
const gps = (page) => page.evaluate(() => ({ ...window.__gps }))
// sem os horários ("dados de 14/12 às 09:44", "Sincronizado às 09:47"), que andam sozinhos
const textoDaEntrada = async (page) =>
  (await page.locator('main').innerText()).replace(/\s+/g, ' ').replace(/\d{2}:\d{2}/g, 'hh:mm').trim()
/** Um ponto a tantos metros ao norte de A (1° de latitude ≈ 111.195 m). */
const A = { latitude: -16.7, longitude: -49.3, accuracy: 5 }
const aoNorte = (m) => ({ ...A, latitude: A.latitude + m / 111195 })

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch()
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
    permissions: ['geolocation'],
    geolocation: A
  })
  // conta quantas vezes o app pede o GPS (o coletor acompanha com watchPosition e, parado, pede getCurrentPosition)
  await ctx.addInitScript(() => {
    const g = navigator.geolocation
    window.__gps = { watch: 0, get: 0, clear: 0 }
    const w = g.watchPosition.bind(g)
    const c = g.getCurrentPosition.bind(g)
    const x = g.clearWatch.bind(g)
    g.watchPosition = (...a) => (window.__gps.watch++, w(...a))
    g.getCurrentPosition = (...a) => (window.__gps.get++, c(...a))
    g.clearWatch = (...a) => (window.__gps.clear++, x(...a))
  })
  page = await ctx.newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.setDefaultTimeout(15000)

  // ── sem a capacidade ──
  await page.goto(`${BASE}/login`)
  await page.fill('#email', cad.login.email)
  await page.fill('#senha', cad.login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  await page.getByTestId('para-fazer').waitFor({ timeout: 30000 })
  await esperar(async () => (await page.getByTestId('situacao-sem-sinal').getAttribute('data-situacao')) === 'pronto', 30000)
  const cfgDesligada = await esperar(
    async () => (await page.evaluate((k) => localStorage.getItem(k), `campo.posicao.cfg.${cad.apontador.id}.${cad.obra.id}`)) != null,
    15000
  )
  await dormir(16000) // um tique do coletor
  const entradaSem = await textoDaEntrada(page)
  await page.screenshot({ path: `${S}/01_entrada_sem_a_capacidade.png` })
  const gpsSem = await gps(page)
  const cfgSem = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), `campo.posicao.cfg.${cad.apontador.id}.${cad.obra.id}`)) ?? 'null')
  check(
    'sem a capacidade da empresa: o app pergunta à obra, não liga o GPS e não guarda nem envia posição',
    cfgDesligada && cfgSem?.ligado === false && gpsSem.watch === 0 && gpsSem.get === 0 && (await naFila(page)).length === 0 && noBanco().length === 0,
    curto({ cfgSem, gpsSem })
  )

  // ── com a capacidade: a configuração guardada é conferida ao abrir o app (aqui, sem esperar os 10 min) ──
  await capacidade('posicao_aparelhos', true)
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('campo.posicao.cfg.')).forEach((k) => localStorage.removeItem(k)))
  await page.reload()
  await page.getByTestId('para-fazer').waitFor({ timeout: 30000 })
  const t0 = Date.now()
  const subiu = await esperar(async () => noBanco().length >= 1, 25000)
  const primeira = noBanco()
  const aparelho = await page.evaluate(() => localStorage.getItem('campo.aparelhoId'))
  check(
    'com a capacidade: a primeira posição sobe logo, com a conta, a equipe do login e o aparelho',
    subiu && primeira.length === 1 && primeira[0].equipe_id === cad.equipe && primeira[0].user_id === cad.apontador.id &&
      primeira[0].aparelho_id === aparelho && Math.abs(primeira[0].lat - A.latitude) < 1e-6 && (await gps(page)).watch === 1,
    `${Math.round((Date.now() - t0) / 1000)} s · ${curto(primeira)}`
  )

  // ── a regra do minuto ou dos 100 m ──
  await ctx.setGeolocation(aoNorte(30))
  await dormir(15000)
  const pouco = noBanco().length + (await naFila(page)).length
  await ctx.setGeolocation(aoNorte(150))
  const andou = await esperar(async () => noBanco().length >= 2, 30000)
  const depois = noBanco()
  check(
    'andou 30 m em menos de um minuto: não registra; andou 150 m: registra e sobe',
    pouco === 1 && andou && depois.length === 2 && Math.abs(depois[1].lat - aoNorte(150).latitude) < 1e-6 && (await naFila(page)).length === 0,
    curto({ pouco, depois: depois.length })
  )

  // ── sem rede: guarda no aparelho e sobe quando a rede volta ──
  await ctx.setOffline(true)
  await ctx.setGeolocation(aoNorte(350))
  const guardouPelaDistancia = await esperar(async () => (await naFila(page)).length === 1, 15000)
  // parado: passado o minuto, o relógio do coletor pede uma leitura e guarda
  const guardouPeloMinuto = await esperar(async () => (await naFila(page)).length === 2, 95000, 1000)
  const filaSemRede = await naFila(page)
  const bancoSemRede = noBanco().length
  await page.screenshot({ path: `${S}/02_entrada_sem_rede_com_a_coleta.png` })
  await ctx.setOffline(false)
  const esvaziou = await esperar(async () => noBanco().length === 4 && (await naFila(page)).length === 0, 20000)
  const tudo = noBanco()
  check(
    'sem rede: a posição fica na fila do aparelho (pela distância e, parado, pelo minuto) e sobe quando a rede volta',
    guardouPelaDistancia && guardouPeloMinuto && bancoSemRede === 2 && filaSemRede.every((p) => p.userId === cad.apontador.id && p.obraId === cad.obra.id) &&
      esvaziou && tudo.length === 4 && new Date(tudo[3].em) - new Date(tudo[2].em) >= 59000,
    curto({ fila: filaSemRede.length, bancoSemRede, banco: tudo.length, intervalo_s: tudo[3] ? (new Date(tudo[3].em) - new Date(tudo[2].em)) / 1000 : null })
  )

  // ── a tela não muda ──
  const entradaCom = await textoDaEntrada(page)
  await page.screenshot({ path: `${S}/03_entrada_com_a_coleta.png` })
  check('o app não muda nada na tela: o texto da entrada é o mesmo com e sem a coleta', entradaCom === entradaSem, curto({ entradaSem, entradaCom }, 400))

  // ── desligada com o app aberto: o servidor recusa, o app confere e para ──
  const antesDeDesligar = noBanco().length
  await capacidade('posicao_aparelhos', false)
  await dormir(20000) // o intervalo entre envios
  await ctx.setGeolocation(aoNorte(600))
  const parou = await esperar(async () => {
    const c = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), `campo.posicao.cfg.${cad.apontador.id}.${cad.obra.id}`)) ?? 'null')
    return c?.ligado === false && (await naFila(page)).length === 0
  }, 30000)
  const gpsParou = await gps(page)
  await ctx.setGeolocation(aoNorte(900))
  await dormir(5000)
  check(
    'capacidade desligada com o app aberto: a posição é recusada, o app confere a obra, desliga o GPS e a fila esvazia',
    parou && gpsParou.clear >= 1 && (await naFila(page)).length === 0 && noBanco().length === antesDeDesligar,
    curto({ gpsParou, banco: noBanco().length })
  )

  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  await ctx.close()
} catch (e) {
  falhas++
  console.log('✗ exceção no roteiro:', String(e?.message ?? e).split('\n')[0])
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

console.log(`capturas em ${S}`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)

/** Apaga o que o roteiro criou no banco local: obra (com as posições), conta da equipe e empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (com as posições)')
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
