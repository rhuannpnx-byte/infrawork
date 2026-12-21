// As DEMANDAS DO CLIENTE no app de campo (conserva, etapa 2), de ponta a ponta, no build de produção com o service
// worker (vite preview na 5184, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY do stack local) e o banco local
// (migrações 0078–0082).
//
// O que prova:
//   - a obra de conserva com o tipo "TRO" (24 h) e uma demanda de 3 itens com foto de evidência no bucket: o cartão
//     Demandas na tela inicial (pendentes e o selo do vencido), a lista pelo prazo (o vencido em cima), o filtro por
//     grupo/equipe numa folha, e as fotos de evidência guardadas no aparelho;
//   - o item: a evidência em tela cheia com zoom, "Abrir no mapa" pelo km no eixo guardado (o ponto confere com as
//     placas), e SEM REDE: iniciar o atendimento, fotografar a correção (marca d'água com "TRO … · item 1" e a linha do
//     km), lançar a produção (o formulário vem com o local, o km e o lado do item) e marcar como atendido; compartilhar
//     (o texto e a foto pela Web Share); atender um segundo item; o "atendido" sem foto pede o motivo;
//   - reabrir o app sem rede (service worker): a lista, o cartão e a fila continuam; a rede volta e tudo sobe na ordem
//     (produção → fotos → atendimentos);
//   - no banco: situação, atendido_por (o apontador), a observação, as fotos de correção com o item e o papel na pasta
//     demanda/, o lançamento ligado ao item; o terceiro item (vencido) continua aberto e em cima da lista;
//   - o reenvio dos mesmos atendimentos (mesmos app_uuid) é aceito sem mudar nada;
//   - o item cancelado pelo escritório enquanto o atendimento (sem foto, com o motivo) esperava a rede: o envio é
//     recusado com o motivo do banco, a lista mostra a recusa e o item cancelado, e o operador descarta a recusa;
//   - "Dados no aparelho" mostra a lista de demandas e as fotos do pedido guardadas;
//   - capturas em 390 px nos dois temas (lista, item, evidência com zoom, foto com a marca d'água, atender,
//     compartilhar) e o axe nelas.
// Cria a empresa, a obra, o local, o apontador e a demanda no banco local; apaga tudo no fim.
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:56421 e VITE_SUPABASE_ANON_KEY do local)
//   VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/campo-demandas.mjs <pasta das capturas>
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

const [S = 'capturas-demandas'] = process.argv.slice(2)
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
const NUMERO = `E2E${STAMP.slice(-5).toUpperCase()}`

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
  cad.empresa = await fn('create-empresa', { nome: `Demandas E2E ${STAMP}` })
  await q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave: 'conserva', valor: true }).select())
  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Conserva com demandas (teste ${STAMP})`, codigo: `DEM-${STAMP}` })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })

  // a rodovia: o mesmo eixo da 6.508 local (traçado, comprimento, numeração), com os lados e os marcos das placas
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
  const n = await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: PLACAS['BR-452'].map(([km, lat, lng]) => ({ km, lat, lng })) })
  check(`cadastro: BR-452 com o traçado da 6.508 e ${n} marcos de km das placas`, n === PLACAS['BR-452'].length)

  // equipe da roçada (com encarregado), contrato, serviço e frente
  const [enc] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'José da Roçada' }).select())
  const [equipe] = await q('equipe', (t) => t.insert({ obra_id: OC, nome: 'Equipe Roçada', tipo: 'Conserva', encarregado_id: enc.id, ordem: 1 }).select())
  cad.equipe = equipe.id
  const [contrato] = await q('obra_contrato', (t) => t.insert({ obra_id: OC, numero: '10', nome: 'Conserva BR-452' }).select())
  cad.servico = await rpc('conserva_servico_salvar', {
    _obra_id: OC,
    _servico: { descricao: 'Roçada manual', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true }
  })
  const [frente] = await q('obra_frente', (t) =>
    t.insert({ obra_id: OC, contrato_id: contrato.id, nome: 'Roçada manual', layout: 'area_lado', executor: 'equipe', ordem: 1 }).select()
  )
  await rpc('conserva_frente_servicos_salvar', { _frente_id: frente.id, _servicos: [cad.servico] })

  // o tipo de demanda da obra e as fotos de evidência no bucket
  const tipos = await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'TRO', descricao: 'Termo de registro de ocorrência', prazo_horas: 24 }] })
  check('cadastro: tipo de demanda "TRO" com prazo de 24 h', tipos.length === 1 && tipos[0].prazo_horas === 24, curto(tipos))
  const evid = []
  for (const [i, [texto, cor]] of [
    ['ITEM 1 · VEGETAÇÃO', '#2f6b3a'],
    ['ITEM 2 · PLACA', '#7a3b1d'],
    ['ITEM 3 · DEPRESSÃO', '#3b3b6b']
  ].entries()) {
    const key = `${cad.empresa.id}/${OC}/demanda/${randomUUID()}.jpg`
    const corpo = await jpeg(page, texto, cor)
    const { error } = await sb.storage.from(BUCKET).upload(key, corpo, { contentType: 'image/jpeg' })
    if (error) throw new Error(`upload da evidência ${i + 1}: ${error.message}`)
    cad.arquivos.push(key)
    evid.push({ storage_key: key, mime: 'image/jpeg', size_bytes: corpo.length, width: 1200, height: 900 })
  }

  // a demanda: 3 itens; o 1º no prazo do tipo (24 h), o 2º vence em 3 h, o 3º venceu há 2 h
  const agora = Date.now()
  cad.demanda = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo: 'TRO',
      numero: NUMERO,
      descricao: 'Vegetação, sinalização e pavimento',
      origem: 'Fiscal',
      itens: [
        { ordem: 1, grupo: 'Equipe Roçada', equipe_id: equipe.id, trecho_id: br.id, lado: 'LD', km_inicial: 100.2, km_final: 100.9,
          local_texto: 'BR 452', lado_texto: 'LESTE', km_texto: '100,2 a 100,9', elemento: 'VEGETAÇÃO ALTA', acao: 'ROÇAR', evidencias: [evid[0]] },
        { ordem: 2, grupo: 'Equipe Pavimento', trecho_id: br.id, lado: 'LE', km_inicial: 50.3, local_texto: 'BR 452', km_texto: '50,3',
          elemento: 'PLACA', acao: 'SUBSTITUIÇÃO', detalhe: 'Tipo: PARE · Dimensão: 0,60 m', extras: { TIPO: 'PARE', DIMENSAO: '0,60 m' },
          prazo_em: new Date(agora + 3 * H).toISOString(), evidencias: [evid[1]] },
        { ordem: 3, grupo: 'Equipe Pavimento', trecho_id: br.id, km_inicial: 60, local_texto: 'BR 452', km_texto: '60',
          elemento: 'DEPRESSÃO', acao: 'REMENDAR', prazo_em: new Date(agora - 2 * H).toISOString(), evidencias: [evid[2]] }
      ]
    }
  })
  const itens = sqlJson(`select json_agg(json_build_object('id', id, 'ordem', ordem, 'posicao_inicio_m', posicao_inicio_m, 'posicao_fim_m', posicao_fim_m) order by ordem)
    from demanda_item where demanda_id = '${cad.demanda}'`)
  cad.itens = Object.fromEntries(itens.map((i) => [i.ordem, i]))
  check('cadastro: demanda TRO com 3 itens e uma foto de evidência em cada', itens.length === 3 &&
    Number(sql(`select count(*) from acompanhamento_foto where demanda_item_id in (select id from demanda_item where demanda_id = '${cad.demanda}') and papel = 'evidencia'`)) === 3,
    itens.map((i) => `item ${i.ordem}: ${i.posicao_inicio_m}${i.posicao_fim_m ? `→${i.posicao_fim_m}` : ''} m`).join(' · '))

  // o apontador, só com esta obra
  const email = `apontador.demandas.${STAMP}@e2e.local`
  const senha = `Campo-${STAMP}-123`
  cad.apontador = await fn('create-usuario', { email, nome: 'Apontador das Demandas', role: 'apontador', empresa_id: cad.empresa.id, password: senha })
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
/** Tira a foto da correção pela câmera do app (fake) e grava; volta ao item. Devolve as linhas da marca d'água. */
async function fotografarCorrecao(page, ctx, ponto, captura) {
  await page.getByRole('button', { name: 'Fotografar a correção' }).first().click()
  await page.waitForURL(`${BASE}/fotos/capture`)
  await ctx.setGeolocation(ponto)
  await page.waitForTimeout(3500)
  await page.getByRole('button', { name: 'Tirar foto', exact: true }).click()
  await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
  await page.waitForTimeout(900)
  const linhas = {
    demanda: (await page.getByTestId('linha-demanda').innerText()).trim(),
    km: (await page.getByTestId('linha-km').innerText()).trim(),
    titulo: (await page.locator('h1').innerText()).trim()
  }
  if (captura) await temas(page, captura, { axe: false })
  await page.getByRole('button', { name: 'Salvar foto' }).click()
  await page.getByTestId('situacao-do-atendimento').waitFor()
  return linhas
}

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

  // ── entrada: o cartão Demandas, "funciona sem sinal" e as fotos de evidência guardadas ──
  await page.goto(`${BASE}/login`)
  await page.fill('#email', cad.login.email)
  await page.fill('#senha', cad.login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const cartao = page.getByTestId('card-demandas')
  await cartao.waitFor({ timeout: 30000 })
  const situacao = page.getByTestId('situacao-sem-sinal')
  await esperar(async () => (await situacao.getAttribute('data-situacao')) === 'pronto', 30000)
  const fotosGuardadas = await esperar(async () => (await guardado(page, ['cat_demanda_foto'])).cat_demanda_foto.length === 3, 30000)
  const g0 = await guardado(page, ['cat_demandas', 'cat_demanda_foto'])
  check(
    'entrada: o cartão Demandas com os 3 pendentes e o selo "1 vencido"; "funciona sem sinal" com a lista guardada',
    /Demandas/.test(await texto(cartao)) && /3 itens pendentes do cliente/.test(await texto(cartao)) &&
      (await texto(page.getByTestId('card-demandas-selo'))).toLowerCase() === '1 vencido' && (await situacao.getAttribute('data-situacao')) === 'pronto',
    `${await texto(cartao)} · ${await texto(situacao)}`
  )
  check(
    'as 3 fotos de evidência ficam no aparelho (o arquivo, para abrir sem sinal)',
    fotosGuardadas && g0.cat_demanda_foto.every((f) => f.temArquivo && f.bytes > 5000) && g0.cat_demandas[0]?.itens?.length === 3,
    g0.cat_demanda_foto.map((f) => `${Math.round(f.bytes / 1024)} KB`).join(', ')
  )
  await temas(page, '01_inicio')
  // "Dados no aparelho": a lista de demandas e as fotos do pedido
  await situacao.click()
  await folha(page).waitFor()
  // as obras e as listas são lidas do aparelho logo depois de a folha abrir
  await esperar(async () => /fotos do pedido: 3 de 3/.test(await texto(folha(page))), 5000)
  const dados = await texto(folha(page))
  await temas(page, '01b_dados_no_aparelho')
  check('"Dados no aparelho" mostra a lista de demandas, os pendentes e as fotos do pedido guardadas', /Demandas do cliente/.test(dados) && /3 itens pendentes/.test(dados) && /fotos do pedido: 3 de 3/.test(dados), dados.slice(0, 260))
  await folha(page).getByRole('button', { name: 'Fechar' }).click()

  // ── a lista pelo prazo ──
  await cartao.click()
  await page.waitForURL(`${BASE}/demandas`)
  await page.getByTestId('item-demanda').first().waitFor()
  const ordem = await page.getByTestId('item-demanda').evaluateAll((els) => els.map((e) => e.getAttribute('data-item')))
  const cartoes = (await page.getByTestId('item-demanda').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
  check(
    'lista: pelo prazo, o vencido em cima (item 3), depois o que vence em 3 h (item 2) e o do prazo do tipo (item 1)',
    ordem.join() === [cad.itens[3].id, cad.itens[2].id, cad.itens[1].id].join() &&
      /vencido há 2 h/i.test(cartoes[0]) && /vence em 2 h/i.test(cartoes[1]) && /vence em 23 h/i.test(cartoes[2]),
    cartoes.map((c) => c.slice(0, 110)).join(' | ')
  )
  check(
    'lista: cada item com o tipo e o número, o que fazer, a rodovia, o km e o lado',
    new RegExp(`TRO ${NUMERO} · item 1`, 'i').test(cartoes[2]) && /VEGETAÇÃO ALTA — ROÇAR/.test(cartoes[2]) && /BR-452 · km 100,2 a 100,9 · Leste/.test(cartoes[2]) &&
      /PLACA — SUBSTITUIÇÃO/.test(cartoes[1]),
    cartoes[2]
  )
  await temas(page, '02_lista')
  // filtro por grupo/equipe: PickerField que abre a folha
  await escolher(page, /^Grupo \/ equipe/, /^Equipe Pavimento/)
  const filtrados = await page.getByTestId('item-demanda').count()
  await temas(page, '02b_lista_filtrada', { axe: false })
  await escolher(page, /^Grupo \/ equipe/, /^Todos/)
  check('filtro por grupo/equipe numa folha: "Equipe Pavimento" mostra 2 itens; "Todos" volta aos 3', filtrados === 2 && (await page.getByTestId('item-demanda').count()) === 3)

  // ── o item 1: evidência com zoom e o mapa ──
  await abrirItem(page, 1)
  await page.getByTestId('foto-evidencia').waitFor()
  const mapa = page.getByTestId('abrir-no-mapa')
  const pm = { lat: Number(await mapa.getAttribute('data-lat')), lng: Number(await mapa.getAttribute('data-lng')) }
  const esperado = pontoNoKm('BR-452', 100.2)
  const distMapa = metros(pm, { lat: esperado.latitude, lng: esperado.longitude })
  check(
    '"Abrir no mapa": o ponto do km 100,2 pelo eixo guardado fica a menos de 30 m do km das placas; o link é o do app de mapas',
    distMapa < 30 && /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=-?\d+\.\d{6},-?\d+\.\d{6}$/.test(await mapa.getAttribute('href')),
    `${distMapa.toFixed(1)} m · ${await mapa.getAttribute('href')}`
  )
  await temas(page, '03_item')
  await page.getByTestId('foto-evidencia').click()
  await page.getByTestId('visor-de-foto').waitFor()
  await page.getByRole('button', { name: 'Aumentar o zoom' }).click()
  await page.getByRole('button', { name: 'Aumentar o zoom' }).click()
  const zoom = await texto(page.getByTestId('visor-de-foto').locator('[aria-live]'))
  const topoDoVisor = await page.getByTestId('visor-de-foto').evaluate((v) => v.getBoundingClientRect().top)
  const larguraImg = await page.getByTestId('visor-de-foto').locator('img').evaluate((i) => i.getBoundingClientRect().width)
  await temas(page, '04_evidencia_zoom')
  check('evidência em tela cheia (do topo da tela) com zoom (2 toques em +: 2,3×, a foto mais larga que a tela)', topoDoVisor === 0 && zoom === '2,3×' && larguraImg > 390 * 2, `topo ${topoDoVisor} · ${zoom} · ${Math.round(larguraImg)} px`)
  await page.getByRole('button', { name: 'Fechar a foto' }).click()

  // ── sem rede: atender o item 1 com foto, lançamento ligado e compartilhar ──
  await page.evaluate(async () => {
    await navigator.serviceWorker?.ready
  })
  await page.waitForTimeout(1200)
  await ctx.setOffline(true)
  await page.getByRole('button', { name: 'Iniciar atendimento' }).click()
  await esperar(async () => (await page.getByTestId('situacao-do-atendimento').getAttribute('data-situacao')) === 'em_atendimento', 5000)
  const iniciou = await texto(page.getByTestId('situacao-do-atendimento'))
  check('sem rede: "Iniciar atendimento" põe o item em atendimento, aguardando a rede', /Em atendimento/i.test(iniciou) && /Aguardando rede/i.test(iniciou), iniciou.slice(0, 120))

  const linhas1 = await fotografarCorrecao(page, ctx, pontoNoKm('BR-452', 100.3), '05_foto_correcao')
  check(
    'foto da correção: a marca d\'água com "TRO … · item 1" e a linha do km onde a foto foi tirada',
    linhas1.demanda === `TRO ${NUMERO} · item 1` && /^BR-452 km 100,(2[6-9]\d|3[0-4]\d) Leste$/.test(linhas1.km) && linhas1.titulo === 'Foto da correção',
    `${linhas1.demanda} · ${linhas1.km}`
  )

  // lançar a produção pelo item: a sessão vem com a equipe do item; o formulário com o local, o km e o lado
  await page.getByRole('button', { name: 'Lançar a produção' }).click()
  await page.waitForURL(`${BASE}/producao/setup`)
  await page.getByTestId('sessao-da-demanda').waitFor()
  await escolher(page, /Frente de serviço/, /^Roçada manual/)
  const setup = await texto(page.locator('main'))
  check('lançar a produção: a sessão diz para qual item é, com a equipe e o encarregado do item', new RegExp(`TRO ${NUMERO} · item 1`, 'i').test(setup) && /Equipe Roçada/.test(setup) && /José da Roçada/.test(setup), setup.slice(0, 220))
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.waitForURL(`${BASE}/producao/session`)
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  await folha(page).getByRole('button', { name: /Roçada manual/ }).click()
  await page.getByRole('dialog').waitFor()
  const form = {
    kmIni: await page.getByLabel('Km inicial *', { exact: true }).inputValue(),
    kmFim: await page.getByLabel('Km final *', { exact: true }).inputValue(),
    local: await texto(page.getByRole('button', { name: /^Local/ }).first()),
    leste: await folha(page).getByRole('radio', { name: 'Leste' }).getAttribute('aria-checked')
  }
  check('o formulário vem com o local, o km inicial e final e o lado do item', form.kmIni === '100+200' && form.kmFim === '100+900' && /BR-452/.test(form.local) && form.leste === 'true', curto(form))
  await page.getByLabel('Largura (m) *').fill('4')
  await temas(page, '06_producao_da_demanda', { axe: false })
  await folha(page).getByRole('button', { name: 'Adicionar lançamento' }).click()
  await page.getByRole('button', { name: /Finalizar sessão \(1\)/ }).click()
  await page.waitForURL(`${BASE}/demandas/${cad.itens[1].id}`)
  await page.getByTestId('producoes-ligadas').waitFor()
  check('ao finalizar, volta ao item com o lançamento ligado', /1 lançamento de produção ligado/.test(await texto(page.getByTestId('producoes-ligadas'))))

  // marcar como atendido (com observação) e compartilhar
  await page.getByRole('button', { name: 'Marcar como atendido' }).click()
  await folha(page).waitFor()
  const fotosNaFolha = await texto(page.getByTestId('fotos-da-correcao'))
  await folha(page).getByLabel('Observação').fill('Roçado e limpo')
  await temas(page, '07_atender')
  await folha(page).getByRole('button', { name: 'Marcar como atendido' }).click()
  await page.getByTestId('texto-compartilhar').waitFor()
  const textoComp = await texto(page.getByTestId('texto-compartilhar'))
  check(
    'atender: a folha conta a foto da correção; depois, o texto de compartilhar no formato do cliente',
    /1 foto da correção/.test(fotosNaFolha) &&
      new RegExp(`^TRO ${NUMERO} · item 1 · BR-452 km 100,2 a 100,9 Leste · VEGETAÇÃO ALTA — ROÇAR · atendido em \\d\\d/\\d\\d/\\d{4} \\d\\d:\\d\\d$`).test(textoComp),
    textoComp
  )
  await page.waitForTimeout(400)
  await temas(page, '08_compartilhar')
  await folha(page).getByRole('button', { name: /^Compartilhar com a foto/ }).click()
  // o app copia o texto antes de abrir o compartilhamento do aparelho (0126): espera a chamada
  await page.waitForFunction(() => !!window.__compartilhado, null, { timeout: 8000 }).catch(() => null)
  const compartilhado = await page.evaluate(() => window.__compartilhado ?? null)
  check(
    'compartilhar (Web Share): a foto da correção (JPEG) e o texto',
    compartilhado?.texto === textoComp && compartilhado.arquivos.length === 1 && compartilhado.arquivos[0].tipo === 'image/jpeg' &&
      compartilhado.arquivos[0].nome === `TRO-${NUMERO}-item-1.jpg` && compartilhado.arquivos[0].tamanho > 10000,
    curto(compartilhado)
  )
  await folha(page).getByRole('button', { name: 'Fechar' }).click()
  await temas(page, '09_item_atendido_sem_rede')

  // o item 2: foto e atendido (sem lançamento)
  await page.getByRole('button', { name: 'Voltar' }).first().click()
  await page.waitForURL(`${BASE}/demandas`)
  await abrirItem(page, 2)
  const linhas2 = await fotografarCorrecao(page, ctx, pontoNoKm('BR-452', 50.3))
  await page.getByRole('button', { name: 'Marcar como atendido' }).click()
  await folha(page).getByRole('button', { name: 'Marcar como atendido' }).click()
  await page.getByTestId('texto-compartilhar').waitFor()
  await folha(page).getByRole('button', { name: 'Fechar' }).click()
  check('item 2: foto com "… · item 2" e atendido sem rede', linhas2.demanda === `TRO ${NUMERO} · item 2` && /Atendido/i.test(await texto(page.getByTestId('situacao-do-atendimento'))), linhas2.demanda)

  // o item 3: "atendido" sem foto pede o motivo
  await page.getByRole('button', { name: 'Voltar' }).first().click()
  await abrirItem(page, 3)
  await page.getByRole('button', { name: 'Marcar como atendido' }).click()
  await folha(page).getByRole('button', { name: 'Marcar como atendido' }).click()
  const semFoto = await texto(folha(page))
  await temas(page, '10_atender_sem_foto')
  check('atender sem foto: a folha pede a foto ou "Atender sem foto" com o motivo (e não grava)', /Fotografe a correção ou marque "Atender sem foto"/.test(semFoto), semFoto.slice(0, 160))
  await folha(page).getByRole('button', { name: 'Fechar' }).click()

  // ── reabrir o app sem rede ──
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await cartao.waitFor()
  await page.waitForTimeout(800)
  const inicioSemRede = await texto(page.locator('main'))
  const g1 = await guardado(page, ['out_demanda', 'out_foto', 'out_producao'])
  check(
    'sem rede: o app reabre pelo service worker; o cartão mostra 1 pendente (o vencido) e a fila espera a rede',
    /1 item pendente do cliente/.test(await texto(cartao)) && /atendimentos de demanda/.test(inicioSemRede) && /aguardando rede/.test(inicioSemRede) &&
      g1.out_demanda.length === 4 && g1.out_demanda.every((r) => r.syncStatus === 'PENDING') && g1.out_foto.filter((f) => f.demandaItemId).length === 2 &&
      g1.out_producao.length === 1,
    `${inicioSemRede.slice(0, 160)} · fila: ${g1.out_demanda.map((r) => r.situacao + (r.producaoAppUuid ? '+lançamento' : '')).join(', ')}`
  )
  await cartao.click()
  await page.waitForURL(`${BASE}/demandas`)
  await page.getByTestId('item-demanda').first().waitFor()
  const semRede = (await page.getByTestId('item-demanda').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
  const ordemSemRede = await page.getByTestId('item-demanda').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-item')}:${e.getAttribute('data-situacao')}`))
  check(
    'sem rede: a lista tem o vencido em cima (pendente) e os dois atendidos embaixo, aguardando a rede',
    ordemSemRede[0] === `${cad.itens[3].id}:aberto` && ordemSemRede.slice(1).every((x) => x.endsWith(':atendido')) &&
      semRede.slice(1).every((t) => /Aguardando rede/i.test(t)),
    ordemSemRede.join(' ')
  )
  await temas(page, '11_lista_sem_rede')
  await page.locator(`[data-testid=item-demanda][data-item="${cad.itens[1].id}"]`).click()
  await page.getByTestId('foto-evidencia').waitFor()
  check('sem rede: a foto de evidência abre do aparelho', await page.getByTestId('foto-evidencia').locator('img').evaluate((i) => i.complete && i.naturalWidth > 0))
  await page.getByRole('button', { name: 'Voltar' }).first().click()

  // ── a rede volta: produção → fotos → atendimentos ──
  await ctx.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const FILAS = ['out_producao', 'out_foto', 'out_demanda']
  const pend = (g) => FILAS.flatMap((t) => g[t].filter((x) => x.syncStatus !== 'SYNCED').map((x) => `${t}:${x.syncStatus}:${x.failureReason ?? ''}`))
  let g2 = await guardado(page, FILAS)
  for (let i = 0; i < 90 && pend(g2).length; i++) {
    await page.waitForTimeout(1000)
    if (i % 10 === 9) await page.evaluate(() => window.dispatchEvent(new Event('online')))
    g2 = await guardado(page, FILAS)
  }
  check('a rede volta e a fila sobe sozinha (produção, 2 fotos e 4 atendimentos)', pend(g2).length === 0, pend(g2).join(', ') || 'tudo enviado')
  const enviados = Object.fromEntries(g2.out_demanda.map((r) => [r.id, r]))

  // ── o banco ──
  const it = sqlJson(`select json_object_agg(ordem, json_build_object('situacao', situacao, 'atendido_por', atendido_por, 'atendido_em', atendido_em,
      'obs', obs_atendimento, 'app_uuid', app_uuid, 'updated_at', updated_at)) from demanda_item where demanda_id = '${cad.demanda}'`)
  const ultimo1 = g2.out_demanda.filter((r) => r.itemId === cad.itens[1].id).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)).at(-1)
  const atendido1 = g2.out_demanda.find((r) => r.itemId === cad.itens[1].id && r.situacao === 'atendido')
  check(
    'banco: item 1 atendido pelo apontador, com a observação e a hora do aparelho (não a da chegada)',
    it[1].situacao === 'atendido' && it[1].atendido_por === cad.apontador.id && it[1].obs === 'Roçado e limpo' && it[1].app_uuid === ultimo1.id &&
      Math.abs(new Date(it[1].atendido_em).getTime() - new Date(atendido1.atendidoEm).getTime()) < 1000,
    curto(it[1])
  )
  check('banco: item 2 atendido pelo apontador; item 3 (vencido) continua aberto', it[2].situacao === 'atendido' && it[2].atendido_por === cad.apontador.id && it[3].situacao === 'aberto', `${it[2].situacao} / ${it[3].situacao}`)
  const fotos = sqlJson(`select json_agg(json_build_object('item', i.ordem, 'papel', f.papel, 'storage_key', f.storage_key, 'enviado_por', f.enviado_por,
      'app_uuid', f.app_uuid, 'arquivo', exists (select 1 from storage.objects o where o.bucket_id = '${BUCKET}' and o.name = f.storage_key)) order by i.ordem)
    from acompanhamento_foto f join demanda_item i on i.id = f.demanda_item_id where i.demanda_id = '${cad.demanda}' and f.papel = 'correcao'`) ?? []
  const pasta = `${cad.empresa.id}/${cad.obra.id}/demanda/`
  check(
    'banco: as fotos de correção dos itens 1 e 2 com o item, o papel "correcao", na pasta demanda/ e com o arquivo no bucket',
    fotos.length === 2 && fotos.map((f) => f.item).join() === '1,2' &&
      fotos.every((f) => f.papel === 'correcao' && f.storage_key.startsWith(pasta) && f.storage_key.endsWith(`${f.app_uuid}.jpg`) && f.arquivo && f.enviado_por === cad.apontador.id),
    fotos.map((f) => `item ${f.item}: ${f.storage_key.replace(pasta, 'demanda/')}`).join(' · ')
  )
  const prod = sqlJson(`select json_agg(json_build_object('app_uuid', app_uuid, 'item', demanda_item_id, 'quantidade', quantidade, 'lado', lado,
      'trecho', trecho_id, 'ini', posicao_inicio_m, 'fim', posicao_fim_m)) from acompanhamento_producao where obra_id = '${cad.obra.id}'`) ?? []
  check(
    'banco: o lançamento feito pelo item ficou ligado a ele (demanda_item_id), no local, no km e no lado do item',
    prod.length === 1 && prod[0].item === cad.itens[1].id && prod[0].app_uuid === g2.out_producao[0].id && prod[0].lado === 'LD' &&
      prod[0].trecho === cad.br452 && Math.abs(Number(prod[0].ini) - Number(cad.itens[1].posicao_inicio_m)) < 0.01 &&
      Math.abs(Number(prod[0].fim) - Number(cad.itens[1].posicao_fim_m)) < 0.01,
    curto(prod)
  )

  // ── reenvio: os mesmos app_uuid são aceitos sem mudar nada ──
  const ap = createClient(URL_API, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: erroAp } = await ap.auth.signInWithPassword({ email: cad.login.email, password: cad.login.senha })
  if (erroAp) throw erroAp
  const registros = Object.values(enviados)
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
    .map((r) => ({
      app_uuid: r.id, item_id: r.itemId, obra_id: r.obraId, situacao: r.situacao,
      ...(r.situacao === 'atendido' && r.atendidoEm ? { atendido_em: r.atendidoEm } : {}),
      ...(r.obs ? { obs: r.obs } : {}),
      ...(r.producaoAppUuid ? { producao_app_uuid: r.producaoAppUuid } : {})
    }))
  // só o último de cada item é o "já aplicado"; os anteriores mudariam a situação: o app nunca os reenvia
  const ultimos = Object.values(Object.fromEntries(registros.map((r) => [r.item_id, r])))
  const reenvio = await rpc('campo_sync_demanda', { _registros: ultimos }, ap)
  const depois = sqlJson(`select json_object_agg(ordem, json_build_object('situacao', situacao, 'updated_at', updated_at, 'atendido_em', atendido_em))
    from demanda_item where demanda_id = '${cad.demanda}'`)
  check(
    'reenvio do mesmo atendimento (mesmo app_uuid): aceito, e o item não muda (nem a hora)',
    reenvio.aceitos.length === ultimos.length && reenvio.rejeitados.length === 0 &&
      [1, 2].every((o) => depois[o].updated_at === it[o].updated_at && depois[o].atendido_em === it[o].atendido_em),
    curto(reenvio)
  )

  // ── a lista depois do envio: o servidor diz atendido; o vencido continua em cima ──
  await page.getByRole('button', { name: 'Atualizar a lista' }).click()
  await esperar(async () => (await page.getByTestId('item-demanda').count()) === 3 && !(await page.getByText('Aguardando rede').count()), 15000)
  const ordemDepois = await page.getByTestId('item-demanda').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-item')}:${e.getAttribute('data-situacao')}`))
  const listaDepois = (await page.getByTestId('item-demanda').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
  check(
    'depois do envio: o item 3 vencido continua em cima; os atendidos vêm do servidor (sem "aguardando rede")',
    ordemDepois[0] === `${cad.itens[3].id}:aberto` && /vencido há 2 h/i.test(listaDepois[0]) && ordemDepois.slice(1).every((x) => x.endsWith(':atendido')) &&
      listaDepois.slice(1).every((t) => /Atendido em/i.test(t) && !/Aguardando rede/i.test(t)),
    ordemDepois.join(' ')
  )
  await temas(page, '12_lista_depois_do_envio')
  await abrirItem(page, 1)
  const detalheDepois = await texto(page.getByTestId('situacao-do-atendimento'))
  await temas(page, '13_item_atendido')
  check('o item 1 depois do envio: atendido, a foto da correção e o lançamento ligado', /Atendido/i.test(detalheDepois) && /1 foto da correção/.test(detalheDepois) && /1 lançamento de produção ligado/.test(detalheDepois), detalheDepois.slice(0, 200))

  // ── o escritório cancela o item 3 enquanto o atendimento dele (sem foto, com o motivo) espera a rede ──
  await page.getByRole('button', { name: 'Voltar' }).first().click()
  await page.waitForURL(`${BASE}/demandas`)
  await ctx.setOffline(true)
  await abrirItem(page, 3)
  await page.getByRole('button', { name: 'Marcar como atendido' }).click()
  await folha(page).getByRole('switch', { name: 'Atender sem foto' }).click()
  await folha(page).getByLabel('Por que sem foto? *').fill('Câmera sem bateria; o fiscal acompanhou')
  await folha(page).getByRole('button', { name: 'Marcar como atendido' }).click()
  await page.getByTestId('texto-compartilhar').waitFor()
  await folha(page).getByRole('button', { name: 'Fechar' }).click()
  const semFotoLocal = (await guardado(page, ['out_demanda'])).out_demanda.find((r) => r.itemId === cad.itens[3].id)
  await rpc('demanda_item_atender', { _item_id: cad.itens[3].id, _dados: { situacao: 'cancelado', obs: 'Fora do contrato' } })
  await ctx.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const recusou = await esperar(async () => (await guardado(page, ['out_demanda'])).out_demanda.find((r) => r.id === semFotoLocal?.id)?.syncStatus === 'REJEITADA', 40000, 1000)
  const recusado = (await guardado(page, ['out_demanda'])).out_demanda.find((r) => r.id === semFotoLocal?.id)
  check(
    'atendido sem foto: o motivo vai na observação; o item cancelado pelo escritório recusa o envio com o motivo do banco',
    semFotoLocal?.semFoto === true && semFotoLocal.obs === 'Sem foto: Câmera sem bateria; o fiscal acompanhou' && recusou &&
      recusado.failureReason === 'O item foi cancelado pelo escritório' && sql(`select situacao from demanda_item where id = '${cad.itens[3].id}'`) === 'cancelado',
    `${semFotoLocal?.obs} · ${recusado?.syncStatus}: ${recusado?.failureReason}`
  )
  await page.getByTestId('item-cancelado').waitFor({ timeout: 20000 })
  const cancelado = await texto(page.getByTestId('item-cancelado'))
  await page.getByTestId('recusa-demanda').waitFor()
  const recusaNoItem = await texto(page.getByTestId('recusa-demanda'))
  await temas(page, '14_item_cancelado_recusado')
  check('o item mostra "Cancelado pelo escritório" com o motivo e a recusa do envio', /Cancelado pelo escritório/.test(cancelado) && /Motivo: Fora do contrato/.test(cancelado) && /recusado: O item foi cancelado pelo escritório/.test(recusaNoItem), `${cancelado} | ${recusaNoItem}`)
  await page.getByRole('button', { name: 'Voltar' }).first().click()
  await page.waitForURL(`${BASE}/demandas`)
  await page.getByTestId('recusa-demanda').waitFor()
  const listaRecusa = await texto(page.locator('main'))
  await temas(page, '15_lista_com_recusa')
  check('a lista mostra a recusa em cima, com o motivo, e o item 3 entre os encerrados como cancelado', /Recusados pelo servidor/i.test(listaRecusa) && /O item foi cancelado pelo escritório/.test(listaRecusa) &&
    (await page.locator(`[data-testid=item-demanda][data-item="${cad.itens[3].id}"]`).getAttribute('data-situacao')) === 'cancelado', listaRecusa.slice(0, 260))
  await page.getByTestId('recusa-demanda').getByRole('button', { name: 'Descartar' }).click()
  await esperar(async () => (await page.getByTestId('recusa-demanda').count()) === 0, 5000)
  check('"Descartar" tira a recusa da lista e da fila', (await page.getByTestId('recusa-demanda').count()) === 0 && !(await guardado(page, ['out_demanda'])).out_demanda.some((r) => r.id === semFotoLocal?.id))

  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  check('axe: nenhum achado nas telas novas (lista, item, evidência, atender, compartilhar, recusa)', achadosAxe.length === 0, achadosAxe.slice(0, 6).join(' | '))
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
      feito.push('apontador')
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
