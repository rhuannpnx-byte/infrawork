// A PÁGINA POSIÇÕES do web (0115), de ponta a ponta, no build de produção do web (vite preview na 5174, feito com
// VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY do stack local) e o banco local.
//
// Monta uma obra de conserva pelo organograma com um dia de trabalho de três equipes: as posições a cada minuto (uma
// equipe fica meia hora sem sinal), duas demandas atendidas com os lançamentos, uma vencida e uma em aberto, e dois
// trechos da programação da semana com lançamentos ao longo do dia.
//
// O que prova:
//   - "Agora": os três aparelhos no mapa, o resumo (aparelhos com sinal, demandas em aberto e atendidas, programação
//     da semana) e a lista com as abas Equipes, Demandas e Programação;
//   - "Linha do tempo": começa um minuto antes do primeiro movimento; no meio do dia a primeira demanda ainda está em
//     atendimento e a programação vai pela metade do que fica no fim; no fim, as duas demandas atendidas; a equipe sem
//     sinal aparece como tal no meio do buraco; "Reproduzir" anda o instante;
//   - a seleção na lista centra o mapa; o filtro "No mapa" esconde as camadas;
//   - sem erro de página nem resposta com erro da API; axe sem achados nos dois temas, na página e na folha de filtros;
//   - capturas em 1440 × 900 nos dois temas.
// Apaga tudo no fim (E2E_MANTER=1 mantém a obra para olhar à mão).
//
//   npx vite build --outDir <fora do repo>   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   E2E_WEB_DIST=<a mesma pasta> SUPABASE_URL_LOCAL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/web-posicoes.mjs <pasta>
// O vite preview na 5174 é aberto pelo roteiro se não houver nada nela (e fechado no fim); E2E_URL muda o endereço.
// A senha do god local vem de E2E_SENHA_LOCAL (padrão: a do stack local).
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { createClient } = require('@supabase/supabase-js')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-posicoes-web'] = process.argv.slice(2)
const URL_API = process.env.SUPABASE_URL_LOCAL ?? 'http://127.0.0.1:56421'
const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY
const SENHA_GOD = process.env.E2E_SENHA_LOCAL ?? 'InfraWork-local-2026'
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const DIST = process.env.E2E_WEB_DIST
if (!ANON) throw new Error('VITE_SUPABASE_ANON_KEY (a chave anon do stack local) é obrigatória')
if (!/127\.0\.0\.1|localhost/.test(URL_API)) throw new Error(`só contra o stack local (${URL_API})`)
mkdirSync(S, { recursive: true })
const WEB = fileURLToPath(new URL('../../', import.meta.url))
const CAMPO = fileURLToPath(new URL('../../../campo/', import.meta.url))
const STAMP = Date.now().toString(36)
const ROTA = '/acompanhamento/conserva/posicoes'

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
    maxBuffer: 64 * 1024 * 1024
  }).trim()
const sqlJson = (q) => JSON.parse(sql(q) || 'null')

// ── o servidor do web ───────────────────────────────────────────────────────────────────────────────────────────
let preview = null
async function noAr() {
  try {
    return (await fetch(BASE)).ok
  } catch {
    return false
  }
}
if (!(await noAr())) {
  if (!DIST) throw new Error(`nada em ${BASE}: rode o build do web (fora do repo) e passe a pasta em E2E_WEB_DIST`)
  const porta = new globalThis.URL(BASE).port || '5174'
  preview = spawn(process.execPath, [`${WEB}node_modules/vite/bin/vite.js`, 'preview', '--port', porta, '--strictPort', '--outDir', DIST], {
    cwd: WEB,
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

/** As placas de km do KMZ do cliente guardadas no arquivo de teste do app: [km, lat, lng]. */
const FIXTURE = JSON.parse(readFileSync(`${CAMPO}src/lib/__fixtures__/eixos-br060-br452.json`, 'utf8'))
const PLACAS = Object.fromEntries(FIXTURE.map((e) => [e.nome, e.placas]))
function pontoNoKm(km) {
  const p = PLACAS['BR-452']
  const i = p.findIndex((x) => x[0] > km) - 1
  const a = p[Math.max(0, i)]
  const b = p[Math.max(1, i + 1)]
  const t = (km - a[0]) / (b[0] - a[0])
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
const somar = (dia, n) => {
  const d = new Date(`${dia}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isodow = (dia) => new Date(`${dia}T00:00:00Z`).getUTCDay() || 7
const MIN = 60_000
/** O dia de trabalho: começa 3h35 antes de agora (minuto cheio); os horários abaixo são minutos depois disso. */
const T0 = Math.floor((Date.now() - 215 * MIN) / MIN) * MIN
const em = (min) => new Date(T0 + min * MIN)
const HOJE = diaSP(em(0))
const SEGUNDA = somar(HOJE, 1 - isodow(HOJE))
if (diaSP(new Date()) !== HOJE) throw new Error('o dia de trabalho de mentira atravessa a meia-noite: rode depois das 04:00')

/** Por onde cada equipe andou: [minuto, km]; `null` é o buraco sem sinal. */
const ROTEIROS = {
  'ROÇADA MANUAL 01': [[0, 95], [25, 100.2], [100, 100.9], [150, 100.2], [152, 100.2], [162, 102.5], [215, 102.5]],
  'ROÇADA MANUAL 02': [[10, 95], [40, 103], [120, 104], [125, 104], [205, 104.6], [215, 104.6]],
  'CAPINA QUIMICA 01': [[0, 95], [30, 95], [90, 96.5], [110, 96.5], null, [140, 96.5], [200, 97.8], [215, 97.8]]
}

const cad = { empresa: null, obra: null }
async function cadastrar() {
  cad.empresa = await fn('create-empresa', { nome: `Posições Web E2E ${STAMP}` })
  for (const chave of ['conserva', 'posicao_aparelhos'])
    await q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave, valor: true }).select())
  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Conserva com posições (teste ${STAMP})`, codigo: `POSW-${STAMP}` })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })

  const origem = sqlJson(`select json_build_object('nome', t.nome, 'geometry_geojson', t.geometry_geojson,
      'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
      'unidade_espaco_padrao', t.unidade_espaco_padrao, 'marcador_valor_inicial', t.marcador_valor_inicial,
      'geometry_sentido', t.geometry_sentido)
    from obra_trecho t join obras o on o.id = t.obra_id where o.codigo = '6.508' and t.nome = 'BR-452'`)
  if (!origem) throw new Error('a cópia local da 6.508 não tem o local BR-452')
  const [br] = await q('obra_trecho', (x) =>
    x.insert({ obra_id: OC, ordem: 0, ...origem, lado_rotulos: { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' } }).select('id')
  )
  cad.br = br.id
  await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: PLACAS['BR-452'].map(([km, lat, lng]) => ({ km, lat, lng })) })

  const [contrato] = await q('obra_contrato', (t) => t.insert({ obra_id: OC, numero: '10', nome: 'Conserva' }).select())
  const servico = (s) => rpc('conserva_servico_salvar', { _obra_id: OC, _servico: s })
  cad.sRoc = await servico({ descricao: 'Roçada manual', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true })
  cad.sPoda = await servico({ descricao: 'Poda de árvores', unidade: 'un', modo_medicao: 'contagem' })
  cad.sCap = await servico({ descricao: 'Capina química', unidade: 'km', modo_medicao: 'extensao', medida_fator: 0.001 })
  const tRoc = await rpc('conserva_tipo_salvar', { _obra_id: OC, _tipo: {
    nome: 'ROÇADA MANUAL', layout: 'area_lado', executor: 'equipe', servicos: [{ item_orcamentario_id: cad.sRoc }, { item_orcamentario_id: cad.sPoda }] } })
  const tCap = await rpc('conserva_tipo_salvar', { _obra_id: OC, _tipo: {
    nome: 'CAPINA QUIMICA', layout: 'extensao', executor: 'equipe', servicos: [{ item_orcamentario_id: cad.sCap }] } })
  const [jose] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'José Encarregado' }).select())
  const [pedro] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'Pedro Encarregado' }).select())
  const equipe = (nome, frente, enc) =>
    rpc('conserva_equipe_salvar', { _obra_id: OC, _equipe: { nome, frente_id: frente, contrato_id: contrato.id, encarregado_id: enc } })
  cad.eq = {
    'ROÇADA MANUAL 01': await equipe('ROÇADA MANUAL 01', tRoc, jose.id),
    'ROÇADA MANUAL 02': await equipe('ROÇADA MANUAL 02', tRoc, jose.id),
    'CAPINA QUIMICA 01': await equipe('CAPINA QUIMICA 01', tCap, pedro.id)
  }

  // a demanda: 4 itens; o 1º e o 2º a equipe 01 atende hoje, o 3º (de ontem) vence, o 4º fica em aberto
  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'TRO', descricao: 'Termo de registro de ocorrência', prazo_horas: 24 }] })
  const demanda = (numero, recebida, itens) =>
    rpc('demanda_salvar', { _obra_id: OC, _dados: { tipo: 'TRO', numero, descricao: 'Conserva de rotina', origem: 'Fiscal', recebida_em: recebida.toISOString(), itens } })
  const d1 = await demanda(`P${STAMP.slice(-4)}A`, em(-30), [
    { ordem: 1, equipe_id: cad.eq['ROÇADA MANUAL 01'], item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD', 'LE'], km_inicial: 100.2, km_final: 100.9, elemento: 'VEGETAÇÃO ALTA', acao: 'ROÇAR' },
    { ordem: 2, equipe_id: cad.eq['ROÇADA MANUAL 01'], item_orcamentario_id: cad.sPoda, trecho_id: br.id, lados: ['LD'], km_inicial: 102.5, elemento: 'ÁRVORE', acao: 'PODAR' },
    { ordem: 3, equipe_id: cad.eq['CAPINA QUIMICA 01'], item_orcamentario_id: cad.sCap, trecho_id: br.id, lados: ['LD'], km_inicial: 98, km_final: 99, elemento: 'MATO NA SARJETA', acao: 'CAPINAR' }
  ])
  const d2 = await demanda(`P${STAMP.slice(-4)}B`, new Date(T0 - 26 * 60 * MIN), [
    { ordem: 1, equipe_id: cad.eq['ROÇADA MANUAL 02'], item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD'], km_inicial: 105.2, km_final: 105.6, elemento: 'VEGETAÇÃO', acao: 'ROÇAR' }
  ])
  const itens = sqlJson(`select json_agg(json_build_object('id', id, 'demanda', demanda_id, 'ordem', ordem, 'pi', posicao_inicio_m, 'pf', posicao_fim_m))
    from vw_demanda_item where demanda_id in ('${d1}', '${d2}')`)
  const item = (d, o) => itens.find((i) => i.demanda === d && i.ordem === o)
  cad.itens = { rocada: item(d1, 1), poda: item(d1, 2), capina: item(d1, 3), vencida: item(d2, 1) }

  // a programação da semana, enviada: a equipe 02 roça do km 103 ao 106 e a capina vai do 95 ao 99
  cad.semana = await rpc('programacao_salvar', {
    _obra_id: OC,
    _dados: {
      inicio: SEGUNDA,
      itens: [
        { equipe_id: cad.eq['ROÇADA MANUAL 02'], item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD'], km_inicial: 103, km_final: 106, dias: [], quantidade_prevista: 1.2, obs: 'roc' },
        { equipe_id: cad.eq['CAPINA QUIMICA 01'], item_orcamentario_id: cad.sCap, trecho_id: br.id, lados: ['LD'], km_inicial: 95, km_final: 99, dias: [], obs: 'cap' }
      ]
    }
  })
  await rpc('programacao_enviar', { _semana_id: cad.semana })
  const prog = sqlJson(`select json_object_agg(obs, json_build_object('id', id, 'pi', posicao_inicio_m, 'pf', posicao_fim_m))
    from programacao_item where semana_id = '${cad.semana}'`)
  cad.prog = prog

  // os lançamentos do dia, cada um na hora em que a equipe terminou o pedaço
  const lancamentos = []
  const lancar = (min, equipe, servico, pi, pf, quantidade, lado, extra = {}) => {
    const app_uuid = randomUUID()
    lancamentos.push({ app_uuid, min })
    return {
      app_uuid, obra_id: OC, data: HOJE, item_orcamentario_id: servico, equipe_id: cad.eq[equipe], trecho_id: br.id,
      posicao_inicio_m: pi, posicao_fim_m: pf, quantidade, medida: { lado, largura_m: servico === cad.sRoc ? 4 : null }, ...extra
    }
  }
  const metade = (a, b, f) => Number(a) + (Number(b) - Number(a)) * f
  const ir = cad.itens.rocada
  const ip = cad.itens.poda
  const pr = prog.roc
  const pc = prog.cap
  const regs = [
    lancar(100, 'ROÇADA MANUAL 01', cad.sRoc, Number(ir.pi), Number(ir.pf), 0.28, 'LD'),
    lancar(150, 'ROÇADA MANUAL 01', cad.sRoc, Number(ir.pf), Number(ir.pi), 0.28, 'LE'),
    lancar(190, 'ROÇADA MANUAL 01', cad.sPoda, Number(ip.pi), null, 3, 'LD'),
    lancar(120, 'ROÇADA MANUAL 02', cad.sRoc, Number(pr.pi), metade(pr.pi, pr.pf, 1 / 3), 0.4, 'LD'),
    lancar(205, 'ROÇADA MANUAL 02', cad.sRoc, metade(pr.pi, pr.pf, 1 / 3), metade(pr.pi, pr.pf, 1.6 / 3), 0.24, 'LD'),
    lancar(90, 'CAPINA QUIMICA 01', cad.sCap, Number(pc.pi), metade(pc.pi, pc.pf, 1.5 / 4), 1.5, 'LD'),
    lancar(200, 'CAPINA QUIMICA 01', cad.sCap, metade(pc.pi, pc.pf, 1.5 / 4), metade(pc.pi, pc.pf, 2.8 / 4), 1.3, 'LD')
  ]
  const r = await rpc('campo_sync_producao', { _registros: regs })
  if ((r?.aceitos?.length ?? 0) !== regs.length) throw new Error(`lançamentos: ${curto(r)}`)
  // os da demanda ligados aos itens, e os itens atendidos
  const ligar = (item, idx, situacao, quando) =>
    rpc('campo_sync_demanda', { _registros: [{ app_uuid: randomUUID(), obra_id: OC, item_id: item.id, situacao,
      ...(idx != null ? { producao_app_uuid: regs[idx].app_uuid } : {}), ...(quando ? { atendido_em: quando.toISOString() } : {}) }] })
  await ligar(ir, 0, 'em_atendimento')
  await ligar(ir, 1, 'em_atendimento')
  await ligar(ir, null, 'atendido', em(153))
  await ligar(ip, 2, 'em_atendimento')
  await ligar(ip, null, 'atendido', em(192))
  sql(lancamentos.map((l) => `update acompanhamento_producao set created_at = '${em(l.min).toISOString()}' where app_uuid = '${l.app_uuid}';`).join('\n'))

  // as posições: a cada minuto, com um tremor de poucos metros e a precisão do GPS
  const linhas = []
  for (const [nome, roteiro] of Object.entries(ROTEIROS)) {
    const aparelho = randomUUID()
    const usuario = randomUUID()
    let antes = null
    for (const passo of roteiro) {
      if (!passo) {
        antes = null
        continue
      }
      if (antes) {
        for (let m = antes[0] + 1; m <= passo[0]; m++) {
          const km = antes[1] + ((passo[1] - antes[1]) * (m - antes[0])) / (passo[0] - antes[0])
          const [lat, lng] = pontoNoKm(km)
          const tremor = () => ((Math.sin(m * 12.9898 + km) * 43758.5453) % 1) * 0.00004
          linhas.push(`('${randomUUID()}', '${OC}', '${usuario}', '${aparelho}', '${cad.eq[nome]}', '${em(m).toISOString()}', ${lat + tremor()}, ${lng + tremor()}, ${6 + (m % 7)})`)
        }
      } else {
        const [lat, lng] = pontoNoKm(passo[1])
        linhas.push(`('${randomUUID()}', '${OC}', '${usuario}', '${aparelho}', '${cad.eq[nome]}', '${em(passo[0]).toISOString()}', ${lat}, ${lng}, 8)`)
      }
      antes = passo
    }
  }
  sql(`insert into campo_posicao (app_uuid, obra_id, user_id, aparelho_id, equipe_id, registrado_em, lat, lng, precisao_m) values\n${linhas.join(',\n')};`)
  const resumo = sqlJson(`select json_build_object(
      'posicoes', (select count(*) from campo_posicao where obra_id = '${OC}'),
      'atendidos', (select count(*) from demanda_item where demanda_id = '${d1}' and situacao = 'atendido'),
      'lancamentos', (select count(*) from acompanhamento_producao where obra_id = '${OC}'),
      'prog', (select json_agg(json_build_object('obs', obs, 'prev', quantidade_prevista, 'pct', percentual_executado)) from vw_programacao_item_execucao where semana_id = '${cad.semana}'))`)
  check(
    'cadastro: 3 equipes com um dia de posições, 2 itens atendidos, 7 lançamentos e 2 trechos programados com avanço',
    resumo.posicoes > 500 && resumo.atendidos === 2 && resumo.lancamentos === 7 && resumo.prog.every((p) => Number(p.pct) > 0),
    curto(resumo)
  )
}

// ── ajudas do navegador ─────────────────────────────────────────────────────────────────────────────────────────
const achadosAxe = []
async function rodarAxe(page, nome, incluir = null) {
  let b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa'])
  if (incluir) b = b.include(incluir)
  const { violations } = await b.analyze()
  for (const v of violations) achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
}
const texto = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim()
const esperar = async (cond, ms = 15000, passo = 250) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((ok) => setTimeout(ok, passo))
  }
  return false
}
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch()
let page = null
try {
  await cadastrar()
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  page = await ctx.newPage()
  const erros = []
  const respostasRuins = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith(URL_API)) respostasRuins.push(`${r.status()} ${r.url().replace(URL_API, '').slice(0, 120)}`)
  })
  page.setDefaultTimeout(20000)

  await page.goto(BASE)
  await page.locator('input[type="email"]').fill('god@infrawork.local')
  await page.locator('input[type="password"]').fill(SENHA_GOD)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !document.querySelector('input[type="password"]'), null, { timeout: 30000 })
  await page.evaluate(
    ([empresa, obra]) => {
      const auth = Object.keys(localStorage).find((k) => k.endsWith('.auth.v1'))
      const prefixo = auth.slice(0, -'.auth.v1'.length)
      localStorage.setItem(`${prefixo}.scope.empresaId`, empresa)
      localStorage.setItem(`${prefixo}.scope.obraId`, obra)
    },
    [cad.empresa.id, cad.obra.id]
  )
  const tema = async (t) => {
    await page.evaluate((t) => localStorage.setItem('infrawork.ui.theme', t), t)
    await page.reload()
  }
  await tema('light')
  await page.goto(`${BASE}${ROTA}`)

  // ── Agora ──
  const resumo = page.getByRole('region', { name: 'Resumo do instante' }).or(page.getByLabel('Resumo do instante')).first()
  const lista = page.getByLabel('Equipes, demandas e programação')
  const mapa = page.getByLabel('Mapa das posições das equipes, das demandas e da programação')
  await mapa.waitFor({ timeout: 30000 })
  await esperar(async () => (await page.locator('.leaflet-marker-icon').count()) >= 3, 20000)
  await dormir(1500)
  const resumoAgora = await texto(resumo)
  const listaAgora = await texto(lista)
  check(
    'Agora: os 3 aparelhos no mapa e na lista; o resumo conta os aparelhos com sinal, as demandas e a programação',
    (await page.locator('.leaflet-marker-icon').count()) >= 3 && /ROÇADA MANUAL 01/.test(listaAgora) && /ROÇADA MANUAL 02/.test(listaAgora) &&
      /CAPINA QUIMICA 01/.test(listaAgora) && /Aparelhos com sinal\s*3/i.test(resumoAgora),
    curto({ resumoAgora, listaAgora }, 500)
  )
  // o mapa abre onde as equipes estão (o eixo tem 196 km; as equipes, uns 7 km entre a primeira e a última)
  const caixas = await page.locator('.leaflet-marker-icon[title]').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left))
  const espalhadas = Math.max(...caixas) - Math.min(...caixas)
  check('Agora: o mapa abre enquadrado nas equipes, não na rodovia inteira', caixas.length === 3 && espalhadas > 200, `${caixas.length} aparelhos, ${Math.round(espalhadas)} px entre o primeiro e o último`)
  await page.screenshot({ path: `${S}/01_agora_claro.png` })
  await rodarAxe(page, 'agora (claro)')
  const abas = lista.getByRole('radiogroup').first()
  await abas.getByRole('radio', { name: /Demandas/ }).click()
  await dormir(400)
  const listaDemandas = await texto(lista)
  await page.screenshot({ path: `${S}/02_agora_demandas_claro.png` })
  await abas.getByRole('radio', { name: /Programação/ }).click()
  await dormir(400)
  const listaProg = await texto(lista)
  await page.screenshot({ path: `${S}/03_agora_programacao_claro.png` })
  check(
    'Agora: a aba Demandas mostra as atendidas de hoje, a vencida e a aberta; a aba Programação, os 2 trechos com o avanço',
    /Atendid/i.test(listaDemandas) && /Vencid/i.test(listaDemandas) && /Roçada manual/.test(listaProg) && /Capina química/.test(listaProg) && /%/.test(listaProg),
    curto({ listaDemandas, listaProg }, 500)
  )

  // a seleção na lista centra o mapa
  // onde o mapa está: o deslocamento do painel (arrastar) e a posição dos marcadores (o zoom refaz as posições)
  const centro = () =>
    page.evaluate(() =>
      [document.querySelector('.leaflet-map-pane'), ...document.querySelectorAll('.leaflet-marker-icon')].map((el) => el?.style.transform ?? '').join(' ')
    )
  const antesDaSelecao = await centro()
  await lista.getByRole('button', { name: /Capina química/ }).first().click()
  await dormir(1200)
  check('a seleção na lista centra o mapa no trecho', (await centro()) !== antesDaSelecao, curto([antesDaSelecao, await centro()]))

  // ── a folha de filtros ──
  await page.getByRole('button', { name: /^Filtros/ }).click()
  const folha = page.getByRole('dialog').last()
  await folha.waitFor()
  await dormir(500)
  await page.screenshot({ path: `${S}/04_filtros_claro.png` })
  await rodarAxe(page, 'folha de filtros (claro)', '[role=dialog]')
  await page.keyboard.press('Escape')
  await esperar(async () => (await page.getByRole('dialog').count()) === 0, 4000)

  // ── Linha do tempo ──
  await page.getByRole('radiogroup', { name: 'O que mostrar' }).getByRole('radio', { name: 'Linha do tempo' }).click()
  const barra = page.getByRole('region', { name: 'Linha do tempo' }).or(page.getByLabel('Linha do tempo', { exact: true })).first()
  await barra.waitFor()
  const instante = page.getByLabel('Instante mostrado no mapa')
  const deslizar = page.getByLabel('Instante da linha do tempo')
  const valores = async () => deslizar.evaluate((el) => ({ min: Number(el.min), max: Number(el.max), valor: Number(el.value) }))
  const irPara = (t) =>
    deslizar.evaluate((el, v) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      set.call(el, String(v))
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }, t)
  const v0 = await valores()
  const textoInicio = await texto(instante)
  // o primeiro acontecimento do dia é a chegada da demanda, meia hora antes das equipes saírem
  check(
    'Linha do tempo: começa um minuto antes do primeiro acontecimento do dia (a chegada da demanda), parada',
    Math.abs(v0.valor - (T0 / 1000 - 31 * 60)) <= 60 && /Reproduzir/.test(await texto(barra)),
    `${textoInicio} · ${v0.valor - T0 / 1000} s de T0`
  )
  // no meio do dia (2h10 depois): a 1ª demanda em atendimento (falta o LE), a capina sem sinal
  await irPara(Math.round(T0 / 1000 + 130 * 60))
  await dormir(800)
  const resumoMeio = await texto(resumo)
  await abas.getByRole('radio', { name: /Equipes/ }).click()
  await dormir(300)
  const equipesMeio = await texto(lista)
  await page.screenshot({ path: `${S}/05_linha_do_tempo_meio_claro.png` })
  await abas.getByRole('radio', { name: /Demandas/ }).click()
  await dormir(300)
  const demandasMeio = await texto(lista)
  check(
    'no meio do dia: a capina aparece sem sinal; nenhuma demanda atendida ainda, a de roçada em atendimento',
    /Aparelhos com sinal\s*2/i.test(resumoMeio) && /sem sinal/i.test(equipesMeio) && /Demandas atendidas\s*0/i.test(resumoMeio) && /Em atendimento/i.test(demandasMeio),
    curto({ resumoMeio, equipesMeio, demandasMeio }, 600)
  )
  // no fim: as duas atendidas e a programação com o avanço do dia
  await irPara(v0.max)
  await dormir(800)
  const resumoFim = await texto(resumo)
  await abas.getByRole('radio', { name: /Programação/ }).click()
  await dormir(300)
  const progFim = await texto(lista)
  await page.screenshot({ path: `${S}/06_linha_do_tempo_fim_claro.png` })
  check(
    'no fim do período: as 2 demandas atendidas, e o avanço da programação (roçada 53%, capina 70%)',
    /Demandas atendidas\s*2/i.test(resumoFim) && /53\s*%/.test(progFim) && /70\s*%/.test(progFim) && /Repetir/.test(await texto(barra)),
    curto({ resumoFim, progFim }, 500)
  )
  // reproduzir anda o instante
  await irPara(v0.min)
  await barra.getByRole('button', { name: 'Reproduzir' }).click()
  await dormir(2500)
  const andando = await valores()
  await barra.getByRole('button', { name: 'Pausar' }).click()
  check('Reproduzir anda o instante e Pausar para', andando.valor > v0.min + 60, `${Math.round((andando.valor - v0.min) / 60)} min em 2,5 s`)

  // o filtro "No mapa" esconde as camadas
  await irPara(Math.round(T0 / 1000 + 130 * 60))
  await dormir(500)
  const marcadoresAntes = await page.locator('.leaflet-marker-icon').count()
  const camadas = page.getByRole('group', { name: 'No mapa' }).or(page.getByLabel('No mapa')).first()
  await camadas.getByRole('button', { name: /Equipes/ }).or(camadas.getByRole('checkbox', { name: /Equipes/ })).first().click()
  await dormir(500)
  const marcadoresSem = await page.locator('.leaflet-marker-icon').count()
  await camadas.getByRole('button', { name: /Equipes/ }).or(camadas.getByRole('checkbox', { name: /Equipes/ })).first().click()
  check('o filtro "No mapa" tira as equipes do mapa e põe de volta', marcadoresSem < marcadoresAntes, `${marcadoresAntes} → ${marcadoresSem}`)
  await rodarAxe(page, 'linha do tempo (claro)')

  // ── escuro ──
  await tema('dark')
  await page.goto(`${BASE}${ROTA}`)
  await mapa.waitFor({ timeout: 30000 })
  await esperar(async () => (await page.locator('.leaflet-marker-icon').count()) >= 3, 20000)
  await dormir(1500)
  await page.screenshot({ path: `${S}/07_agora_escuro.png` })
  await rodarAxe(page, 'agora (escuro)')
  await page.getByRole('radiogroup', { name: 'O que mostrar' }).getByRole('radio', { name: 'Linha do tempo' }).click()
  await barra.waitFor()
  await irPara(Math.round(T0 / 1000 + 130 * 60))
  await dormir(800)
  await page.screenshot({ path: `${S}/08_linha_do_tempo_meio_escuro.png` })
  await rodarAxe(page, 'linha do tempo (escuro)')
  await page.getByRole('button', { name: /^Filtros/ }).click()
  await page.getByRole('dialog').last().waitFor()
  await dormir(500)
  await rodarAxe(page, 'folha de filtros (escuro)', '[role=dialog]')
  await page.keyboard.press('Escape')

  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  check('nenhuma resposta com erro da API', respostasRuins.length === 0, respostasRuins.slice(0, 4).join(' | '))
  check('axe: nenhum achado (página nos dois temas e folha de filtros)', achadosAxe.length === 0, achadosAxe.slice(0, 6).join(' | '))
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

console.log(achadosAxe.length ? `axe: ${achadosAxe.length} achado(s)\n  ${achadosAxe.join('\n  ')}` : 'axe: nenhum achado')
console.log(`capturas em ${S}`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)

/** Apaga o que o roteiro criou no banco local: a obra (com as posições, demandas, programação e lançamentos) e a empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (posições, demandas, programação e lançamentos)')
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
