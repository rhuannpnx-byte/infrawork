// A FILA DAS EQUIPES do web (Rotinas › Fila das equipes, 0116), de ponta a ponta, no build de produção do web (vite
// preview na 5174, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY do stack local) e o banco local.
//
// Monta uma obra de conserva pelo organograma com três equipes, itens de demanda com prazos diferentes (um vencido e
// um já atendido) e a programação da semana atual (um trecho já concluído pela equipe).
//
// O que prova:
//   - cada equipe tem a sua fila, na ordem do app (prazo; no mesmo prazo a demanda antes do trecho); o item atendido,
//     o trecho concluído e o item sem equipe não aparecem; o resumo conta as tarefas e as vencidas;
//   - arrastar o último trecho para o topo grava a fila da equipe na ordem nova (equipe_tarefa_prioridade) e o app
//     recebe a posição (campo_demandas e campo_programacao); a ordem continua depois de recarregar;
//   - a alça com as setas do teclado muda a ordem e grava quando a pessoa para;
//   - o item que a equipe conclui sai da fila; o item que chega depois de dada a ordem entra no fim, marcado "Nova";
//   - "Ordem pelo prazo" desfaz a ordem dada;
//   - sem erro de página nem resposta com erro da API; axe sem achados nos dois temas;
//   - as ordens de serviço: o PDF (uma folha por equipe, na ordem da fila, a vencida marcada) e o Excel (a aba de
//     todas e uma por equipe), do filtro e de uma equipe pelo menu dela, na identidade da empresa da obra (a logo, a
//     cor de destaque e o nome dela, do Layout);
//   - nas Demandas, o filtro "Atendidas" mostra só os itens atendidos no dia escolhido;
//   - capturas em 1440 × 900 nos dois temas.
// Apaga tudo no fim (E2E_MANTER=1 mantém a obra para olhar à mão).
//
//   npx vite build --outDir <fora do repo>   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   E2E_WEB_DIST=<a mesma pasta> SUPABASE_URL_LOCAL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/web-fila.mjs <pasta>
// O vite preview na 5174 é aberto pelo roteiro se não houver nada nela (e fechado no fim); E2E_URL muda o endereço.
// A senha do god local vem de E2E_SENHA_LOCAL (padrão: a do stack local).
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { createClient } = require('@supabase/supabase-js')
const { AxeBuilder } = require('@axe-core/playwright')
const ExcelJS = require('exceljs')

const [S = 'capturas-fila-web'] = process.argv.slice(2)
const URL_API = process.env.SUPABASE_URL_LOCAL ?? 'http://127.0.0.1:56421'
const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY
const SENHA_GOD = process.env.E2E_SENHA_LOCAL ?? 'InfraWork-local-2026'
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const DIST = process.env.E2E_WEB_DIST
if (!ANON) throw new Error('VITE_SUPABASE_ANON_KEY (a chave anon do stack local) é obrigatória')
if (!/127\.0\.0\.1|localhost/.test(URL_API)) throw new Error(`só contra o stack local (${URL_API})`)
mkdirSync(S, { recursive: true })
const WEB = fileURLToPath(new URL('../../', import.meta.url))
const STAMP = Date.now().toString(36)
const ROTA = '/planejamento/rotinas/fila'
const NOME_EMPRESA = 'Construtora Exemplo'
const COR_EMPRESA = '#0f766e'
const COR_PADRAO_EXCEL = 'FF1F4E99'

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
const GOD = entrada.user.id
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
async function subir(bucket, chave, bytes, tipo) {
  const { error } = await sb.storage.from(bucket).upload(chave, new Blob([bytes], { type: tipo }), { contentType: tipo, upsert: true })
  if (error) throw new Error(`upload ${bucket}/${chave}: ${error.message}`)
  return chave
}
/** A logo de teste da empresa, desenhada no navegador (fundo transparente). */
async function desenharLogo(browser) {
  const p = await browser.newPage({ viewport: { width: 800, height: 220 } })
  await p.setContent(`<html><body style="margin:0"><div style="width:800px;height:220px;display:flex;align-items:center;gap:28px;font:700 74px Arial;color:${COR_EMPRESA}">
    <div style="width:150px;height:150px;border-radius:22px;background:${COR_EMPRESA};color:white;display:flex;align-items:center;justify-content:center;font-size:72px">CE</div>
    <div style="line-height:1">Construtora<br/><span style="font-weight:400;color:#334155">Exemplo</span></div></div></body></html>`)
  const b = await p.screenshot({ type: 'png', omitBackground: true })
  await p.close()
  return b
}

const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
const somar = (dia, n) => {
  const d = new Date(`${dia}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isodow = (dia) => new Date(`${dia}T00:00:00Z`).getUTCDay() || 7
const H = 3_600_000
const AGORA = Date.now()
const HOJE = diaSP(new Date(AGORA))
const SEGUNDA = somar(HOJE, 1 - isodow(HOJE))
if (isodow(HOJE) > 3) throw new Error('a ordem esperada conta com os prazos de segunda a quarta: rode no começo da semana')
const ate = (h) => new Date(AGORA + h * H).toISOString()

const cad = { empresa: null, obra: null, marca: null }
async function cadastrar(browser) {
  cad.empresa = await fn('create-empresa', { nome: `Fila Web E2E ${STAMP}` })
  await q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave: 'conserva', valor: true }).select())
  // o layout da empresa (como a página Layout grava): a logo e a cor
  const versao = `v${STAMP}`
  cad.marca = `${cad.empresa.id}/${versao}`
  await subir('marca', `${cad.marca}/logo.png`, await desenharLogo(browser), 'image/png')
  await rpc('marca_salvar', {
    _empresa_id: cad.empresa.id,
    _nome: NOME_EMPRESA,
    _nome_curto: 'Exemplo',
    _cor: COR_EMPRESA,
    _versao: versao,
    _logo: true,
    _logo_escuro: false,
    _icone: false
  })
  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Conserva com fila (teste ${STAMP})`, codigo: `FILA-${STAMP}` })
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
    rm1: await equipe('ROÇADA MANUAL 01', tRoc, jose.id),
    rm2: await equipe('ROÇADA MANUAL 02', tRoc, jose.id),
    cq1: await equipe('CAPINA QUIMICA 01', tCap, pedro.id)
  }

  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'TRO', descricao: 'Termo de registro de ocorrência', prazo_horas: 24 }] })
  const demanda = (numero, recebida, itens) =>
    rpc('demanda_salvar', { _obra_id: OC, _dados: { tipo: 'TRO', numero, descricao: 'Conserva de rotina', origem: 'Fiscal', recebida_em: recebida, itens } })
  cad.num = { a: `F${STAMP.slice(-4)}A`, b: `F${STAMP.slice(-4)}B`, c: `F${STAMP.slice(-4)}C` }
  // A: a roçada (prazo do tipo, +22 h), a poda (+3 h), a capina (+22 h) e um item já atendido
  cad.dA = await demanda(cad.num.a, ate(-2), [
    { ordem: 1, equipe_id: cad.eq.rm1, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD', 'LE'], km_inicial: 100.2, km_final: 100.9, elemento: 'VEGETAÇÃO ALTA', acao: 'ROÇAR' },
    { ordem: 2, equipe_id: cad.eq.rm1, item_orcamentario_id: cad.sPoda, trecho_id: br.id, lados: ['LD'], km_inicial: 102.5, elemento: 'ÁRVORE', acao: 'PODAR', prazo_em: ate(3) },
    { ordem: 3, equipe_id: cad.eq.cq1, item_orcamentario_id: cad.sCap, trecho_id: br.id, lados: ['LD'], km_inicial: 98, km_final: 99, elemento: 'MATO NA SARJETA', acao: 'CAPINAR' },
    { ordem: 4, equipe_id: cad.eq.rm1, item_orcamentario_id: cad.sPoda, trecho_id: br.id, lados: ['LE'], km_inicial: 101, elemento: 'ÁRVORE', acao: 'PODAR' }
  ])
  // B: recebida ontem, vence antes de agora
  cad.dB = await demanda(cad.num.b, ate(-26), [
    { ordem: 1, equipe_id: cad.eq.rm2, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD'], km_inicial: 105.2, km_final: 105.6, elemento: 'VEGETAÇÃO', acao: 'ROÇAR' }
  ])
  // C: para daqui a dois dias
  cad.dC = await demanda(cad.num.c, ate(-1), [
    { ordem: 1, equipe_id: cad.eq.rm1, item_orcamentario_id: cad.sPoda, trecho_id: br.id, lados: ['LD'], km_inicial: 103.4, elemento: 'ÁRVORE', acao: 'PODAR', prazo_em: ate(46) }
  ])
  const itens = sqlJson(`select json_agg(json_build_object('id', id, 'demanda', demanda_id, 'ordem', ordem))
    from demanda_item where demanda_id in ('${cad.dA}', '${cad.dB}', '${cad.dC}')`)
  const item = (d, o) => itens.find((i) => i.demanda === d && i.ordem === o).id
  cad.it = { roc: item(cad.dA, 1), poda: item(cad.dA, 2), cap: item(cad.dA, 3), feito: item(cad.dA, 4), venc: item(cad.dB, 1), poda2: item(cad.dC, 1) }
  sql(`update demanda_item set situacao = 'atendido', atendido_em = now(), atendido_por = '${GOD}' where id = '${cad.it.feito}'`)

  // a programação da semana atual: a roçada 01 até sexta, a 02 a semana toda, a capina até quarta; e um trecho da
  // roçada 01 que ela já concluiu
  cad.semana = await rpc('programacao_salvar', {
    _obra_id: OC,
    _dados: {
      inicio: SEGUNDA,
      itens: [
        { equipe_id: cad.eq.rm1, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD'], km_inicial: 103, km_final: 104, dias: [1, 2, 3, 4, 5], quantidade_prevista: 0.4, obs: 'rm1' },
        { equipe_id: cad.eq.rm1, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LE'], km_inicial: 96, km_final: 97, dias: [1], quantidade_prevista: 0.4, obs: 'rm1-feito' },
        { equipe_id: cad.eq.rm2, item_orcamentario_id: cad.sRoc, trecho_id: br.id, lados: ['LD'], km_inicial: 103, km_final: 106, dias: [], quantidade_prevista: 1.2, obs: 'rm2' },
        { equipe_id: cad.eq.cq1, item_orcamentario_id: cad.sCap, trecho_id: br.id, lados: ['LD'], km_inicial: 95, km_final: 99, dias: [1, 2, 3], obs: 'cq1' }
      ]
    }
  })
  cad.prog = sqlJson(`select json_object_agg(obs, id) from programacao_item where semana_id = '${cad.semana}'`)
  sql(`update programacao_item set concluido_em = now(), concluido_por = '${GOD}' where id = '${cad.prog['rm1-feito']}'`)
}

const posicoes = (equipe) =>
  sqlJson(`select coalesce(json_agg(coalesce(demanda_item_id, programacao_item_id) order by posicao), '[]')
    from equipe_tarefa_prioridade where equipe_id = '${equipe}'`)

// ── ajudas do navegador ─────────────────────────────────────────────────────────────────────────────────────────
const achadosAxe = []
async function rodarAxe(page, nome) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  for (const v of violations) achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
}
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
  await cadastrar(browser)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  // o PDF sai pela impressão do navegador (um iframe com o HTML): guarda o HTML para conferir e desenhar
  await ctx.addInitScript(() => {
    window.__ordens = []
    new MutationObserver((ms) => {
      for (const m of ms)
        for (const n of m.addedNodes) if (n.tagName === 'IFRAME' && n.srcdoc) window.__ordens.push(n.srcdoc)
    }).observe(document, { childList: true, subtree: true })
  })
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

  const fila = (nome) => page.getByRole('list', { name: `Fila de ${nome}` })
  const linhas = async (nome) =>
    (await fila(nome).locator(':scope > li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  // o título vem em caixa alta pelo CSS: lê o texto como está no HTML
  const titulos = async (nome) =>
    (await fila(nome).locator(':scope > li').allTextContents()).map((t) =>
      /Programação/.test(t) ? 'prog' : (t.match(/TRO (\S+) · item (\d+)/) ?? []).slice(1).join('/')
    )
  await fila('ROÇADA MANUAL 01').waitFor({ timeout: 30000 })
  await dormir(800)

  const resumo = (await page.getByLabel('Resumo da fila').innerText()).replace(/\s+/g, ' ')
  const rm1 = await titulos('ROÇADA MANUAL 01')
  const rm2 = await titulos('ROÇADA MANUAL 02')
  const cq1 = await titulos('CAPINA QUIMICA 01')
  check(
    'cada equipe com a sua fila na ordem do app: prazo, e o atendido e o trecho concluído fora',
    curto(rm1) === curto([`${cad.num.a}/2`, `${cad.num.a}/1`, `${cad.num.c}/1`, 'prog']) &&
      curto(rm2) === curto([`${cad.num.b}/1`, 'prog']) &&
      curto(cq1) === curto([`${cad.num.a}/3`, 'prog']),
    curto({ rm1, rm2, cq1 }, 500)
  )
  const rm2Linhas = await linhas('ROÇADA MANUAL 02')
  check(
    'o resumo conta as tarefas e as vencidas; a vencida e a que vence hoje aparecem com o prazo',
    /Tarefas na fila\s*8/i.test(resumo) && /Vencidas\s*1/i.test(resumo) && /Venceu/.test(rm2Linhas[0]) &&
      /Vence hoje/.test((await linhas('ROÇADA MANUAL 01'))[0]),
    curto({ resumo, rm2: rm2Linhas[0] }, 400)
  )
  await page.screenshot({ path: `${S}/01_fila_claro.png` })
  await rodarAxe(page, 'fila (claro)')

  // arrastar o trecho (último) para o topo da roçada 01
  const lis = fila('ROÇADA MANUAL 01').locator(':scope > li')
  await lis.nth(3).dragTo(lis.nth(0), { targetPosition: { x: 120, y: 4 } })
  const gravou = await esperar(async () => posicoes(cad.eq.rm1).length === 4)
  const ordemGravada = posicoes(cad.eq.rm1)
  const demApp = await rpc('campo_demandas', { _obra_id: cad.obra.id })
  const progApp = await rpc('campo_programacao', { _obra_id: cad.obra.id })
  const prioDe = (id) => demApp.itens.find((i) => i.id === id)?.prioridade
  const prioProg = progApp.semanas.flatMap((s) => s.itens).find((i) => i.id === cad.prog.rm1)?.prioridade
  check(
    'arrastar o trecho para o topo grava a fila inteira da equipe na ordem nova, e o app recebe a posição',
    gravou && curto(ordemGravada) === curto([cad.prog.rm1, cad.it.poda, cad.it.roc, cad.it.poda2]) &&
      prioProg === 1 && prioDe(cad.it.poda) === 2 && prioDe(cad.it.roc) === 3 && prioDe(cad.it.poda2) === 4 &&
      prioDe(cad.it.venc) == null,
    curto({ ordemGravada, prioProg, poda: prioDe(cad.it.poda), roc: prioDe(cad.it.roc) }, 400)
  )
  await page.reload()
  await fila('ROÇADA MANUAL 01').waitFor()
  await dormir(600)
  const rm1Depois = await titulos('ROÇADA MANUAL 01')
  const botaoPrazo = page.getByRole('region', { name: 'ROÇADA MANUAL 01' }).getByRole('button', { name: 'Ordem pelo prazo' })
  check(
    'a ordem continua depois de recarregar, e a equipe ganha "Ordem pelo prazo"',
    curto(rm1Depois) === curto(['prog', `${cad.num.a}/2`, `${cad.num.a}/1`, `${cad.num.c}/1`]) && (await botaoPrazo.count()) === 1,
    curto(rm1Depois)
  )

  // o teclado: na capina, a demanda desce para depois do trecho
  const alca = fila('CAPINA QUIMICA 01').getByRole('button', { name: new RegExp(`Mover TRO ${cad.num.a} · item 3`) })
  await alca.focus()
  await page.keyboard.press('ArrowDown')
  const anuncio = await page.locator('[role=status].sr-only').innerText()
  const focoFicou = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
  const gravouTeclado = await esperar(async () => posicoes(cad.eq.cq1).length === 2, 6000)
  check(
    'a seta para baixo na alça leva a tarefa uma posição abaixo, anuncia a posição, mantém o foco e grava ao parar',
    gravouTeclado && curto(posicoes(cad.eq.cq1)) === curto([cad.prog.cq1, cad.it.cap]) && /posição 2 de 2/.test(anuncio) &&
      /item 3/.test(focoFicou),
    curto({ anuncio, focoFicou, pos: posicoes(cad.eq.cq1) }, 300)
  )

  // a equipe concluiu a roçada; chegou um item novo para ela
  sql(`update demanda_item set situacao = 'atendido', atendido_em = now(), atendido_por = '${GOD}' where id = '${cad.it.roc}'`)
  const [novo] = await q('demanda_item', (t) =>
    t.insert({ demanda_id: cad.dC, obra_id: cad.obra.id, ordem: 2, equipe_id: cad.eq.rm1, item_orcamentario_id: cad.sPoda, trecho_id: cad.br,
      posicao_inicio_m: 2000, elemento: 'ÁRVORE', acao: 'PODAR', prazo_em: ate(1) }).select('id'))
  await page.reload()
  await fila('ROÇADA MANUAL 01').waitFor()
  await dormir(600)
  const rm1Nova = await titulos('ROÇADA MANUAL 01')
  const ultima = (await linhas('ROÇADA MANUAL 01')).at(-1)
  check(
    'o item concluído sai da fila; o que chegou depois entra no fim, marcado "Nova", mesmo vencendo antes',
    curto(rm1Nova) === curto(['prog', `${cad.num.a}/2`, `${cad.num.c}/1`, `${cad.num.c}/2`]) && /nova/i.test(ultima ?? ''),
    curto({ rm1Nova, ultima }, 300)
  )
  await page.screenshot({ path: `${S}/02_fila_ordenada_claro.png` })

  await tema('dark')
  await fila('ROÇADA MANUAL 01').waitFor()
  await dormir(800)
  await page.screenshot({ path: `${S}/03_fila_ordenada_escuro.png` })
  await rodarAxe(page, 'fila (escuro)')

  // "Ordem pelo prazo" desfaz
  await botaoPrazo.click()
  const limpou = await esperar(async () => posicoes(cad.eq.rm1).length === 0)
  await dormir(600)
  const rm1Prazo = await titulos('ROÇADA MANUAL 01')
  check(
    '"Ordem pelo prazo" desfaz a ordem dada: a fila volta ao prazo e o botão some',
    limpou && curto(rm1Prazo) === curto([`${cad.num.c}/2`, `${cad.num.a}/2`, `${cad.num.c}/1`, 'prog']) && (await botaoPrazo.count()) === 0,
    curto(rm1Prazo)
  )
  void novo

  // ── as ordens de serviço ──
  const lerXlsx = async (download) => {
    const destino = `${S}/${download.suggestedFilename()}`
    await download.saveAs(destino)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(destino)
    return { nome: download.suggestedFilename(), wb }
  }
  const menuOrdens = page.getByRole('button', { name: /Ordens de serviço/ })
  await menuOrdens.click()
  await dormir(500) // o menu entra com animação: o axe mede o contraste depois dela
  await rodarAxe(page, 'fila com o menu das ordens de serviço')
  await page.getByRole('menuitem', { name: /PDF para imprimir/ }).click()
  const temPdf = await esperar(async () => (await page.evaluate(() => window.__ordens.length)) > 0, 10000)
  const html = temPdf ? await page.evaluate(() => window.__ordens.at(-1)) : ''
  const folha = await ctx.newPage()
  await folha.setViewportSize({ width: 794, height: 1123 })
  await folha.setContent(html, { waitUntil: 'load' })
  const secoes = await folha.locator('section').evaluateAll((ss) =>
    ss.map((s) => ({
      equipe: s.querySelector('.equipe')?.textContent ?? '',
      tarefas: [...s.querySelectorAll('tbody tr')].map((tr) => {
        const t = tr.querySelector('.tarefa')?.textContent ?? ''
        return /Programação/.test(t) ? 'prog' : (t.match(/TRO (\S+) · item (\d+)/) ?? []).slice(1).join('/')
      }),
      vencidas: s.querySelectorAll('.selo').length
    }))
  )
  const marcaPdf = await folha.evaluate(() => ({
    logos: [...document.querySelectorAll('img.logo')].map((i) => `${i.getAttribute('alt')}|${i.naturalWidth > 0}`),
    destaque: getComputedStyle(document.querySelector('.cab')).borderBottomColor,
    rotulo: getComputedStyle(document.querySelector('.rotulo')).color,
    rodape: document.querySelector('.rodape')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  }))
  const rm1Pdf = secoes.find((x) => x.equipe === 'ROÇADA MANUAL 01')
  check(
    'o PDF das ordens tem uma folha por equipe com tarefa, na ordem da fila, e marca a vencida',
    secoes.length === 3 && curto(rm1Pdf?.tarefas) === curto(rm1Prazo) &&
      secoes.reduce((n, x) => n + x.vencidas, 0) === 1 &&
      secoes.find((x) => x.equipe === 'ROÇADA MANUAL 02')?.vencidas === 1,
    curto({ temPdf, tamanho: html.length, secoes }, 500)
  )
  check(
    'o PDF das ordens na identidade da empresa da obra: a logo dela em cada folha, a cor dela no destaque e o nome no rodapé',
    marcaPdf.logos.length === 3 && marcaPdf.logos.every((l) => l === `${NOME_EMPRESA}|true`) &&
      marcaPdf.destaque === marcaPdf.rotulo && !/rgb\(31, 78, 153\)/.test(marcaPdf.destaque) &&
      marcaPdf.rodape.includes(NOME_EMPRESA),
    curto(marcaPdf, 400)
  )
  await folha.pdf({ path: `${S}/04_ordens_de_servico.pdf`, preferCSSPageSize: true, printBackground: true })
  await folha.screenshot({ path: `${S}/04_ordens_de_servico_pdf.png`, fullPage: true })
  await folha.close()

  await menuOrdens.click()
  const [baixou] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /Planilha do Excel/ }).click()
  ])
  const todas = await lerXlsx(baixou)
  const abas = todas.wb.worksheets.map((w) => w.name)
  const abaTodas = todas.wb.getWorksheet('Todas as equipes')
  const linhasTodas = abaTodas ? abaTodas.rowCount - 4 : 0
  const abaRm1 = todas.wb.getWorksheet('ROÇADA MANUAL 01')
  check(
    'o Excel tem a aba de todas (8 tarefas, com filtro) e uma aba por equipe, a da roçada 01 na ordem da fila',
    abas[0] === 'Todas as equipes' && curto([...abas].sort()) === curto(['CAPINA QUIMICA 01', 'ROÇADA MANUAL 01', 'ROÇADA MANUAL 02', 'Todas as equipes']) &&
      linhasTodas === 8 && !!abaTodas?.autoFilter && abaRm1?.getCell(7, 1).value === 1 &&
      /^Ordens de serviço FILA-/.test(todas.nome),
    curto({ abas, linhasTodas, nome: todas.nome }, 300)
  )
  const corDe = (ws, l, c) => ws?.getCell(l, c).font?.color?.argb ?? null
  const corRm1 = corDe(abaRm1, 1, 3)
  check(
    'o Excel na identidade da empresa: a logo em cada aba e a cor dela nos títulos, no lugar do azul padrão',
    todas.wb.creator === NOME_EMPRESA && todas.wb.worksheets.every((w) => w.getImages().length === 1) &&
      !!corRm1 && corRm1 !== COR_PADRAO_EXCEL && corDe(abaTodas, 1, 1) === corRm1,
    curto({ criador: todas.wb.creator, imagens: todas.wb.worksheets.map((w) => w.getImages().length), corRm1, corTodas: corDe(abaTodas, 1, 1) })
  )

  const regiaoRm2 = page.getByRole('region', { name: 'ROÇADA MANUAL 02' })
  await regiaoRm2.getByRole('button', { name: 'Exportar a ordem de serviço de ROÇADA MANUAL 02' }).click()
  const [baixouUma] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /Planilha do Excel/ }).click()
  ])
  const uma = await lerXlsx(baixouUma)
  check(
    'pelo menu da equipe sai só a ordem dela (uma aba, o nome do arquivo com a equipe)',
    curto(uma.wb.worksheets.map((w) => w.name)) === curto(['ROÇADA MANUAL 02']) &&
      /^Ordem de serviço ROÇADA MANUAL 02 /.test(uma.nome),
    curto({ abas: uma.wb.worksheets.map((w) => w.name), nome: uma.nome })
  )

  // ── Demandas: o filtro "Atendidas" ──
  await page.goto(`${BASE}/planejamento/rotinas/demandas`)
  const filtroAtendidas = page
    .getByRole('group', { name: 'Filtros' })
    .locator('label', { hasText: 'Atendidas' })
    .getByRole('button')
    .first()
  await filtroAtendidas.waitFor({ timeout: 30000 })
  await dormir(600)
  const escolherDia = async (dia) => {
    const botaoDia = page.getByRole('button', { name: String(Number(dia.slice(8, 10))), exact: true })
    await botaoDia.last().click()
    await botaoDia.last().click()
  }
  await filtroAtendidas.click()
  await escolherDia(HOJE)
  await dormir(500)
  const situacaoTodas = (await page.getByRole('button', { name: 'Situação: Todas' }).count()) === 1
  const linhasDemandas = await page.locator('tbody > tr').allInnerTexts()
  const temA = linhasDemandas.some((t) => t.includes(cad.num.a))
  const semBC = !linhasDemandas.some((t) => t.includes(cad.num.b) || t.includes(cad.num.c))
  // a mais urgente começa aberta: os itens da A que aparecem são só os atendidos hoje (1 e 4)
  const tabelaItens = page.locator('table', { has: page.getByRole('columnheader', { name: 'A quem' }) })
  const itensA = (await tabelaItens.count()) ? await tabelaItens.last().locator(':scope > tbody > tr').allInnerTexts() : []
  const ordensA = itensA.map((t) => t.trim().split(/\s+/)[0])
  const hojeBR = `${HOJE.slice(8, 10)}/${HOJE.slice(5, 7)}/${HOJE.slice(0, 4)}`
  check(
    'Demandas: "Atendidas" no dia de hoje mostra só a demanda com item atendido hoje, só com esses itens, e passa a Situação para Todas',
    temA && semBC && curto(ordensA) === curto(['1', '4']) && itensA.every((t) => t.includes(hojeBR)) && situacaoTodas,
    curto({ temA, semBC, ordensA, situacaoTodas, itensA }, 500)
  )
  await page.screenshot({ path: `${S}/05_demandas_atendidas_escuro.png` })
  await rodarAxe(page, 'demandas filtradas por dia de atendimento (escuro)')

  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  check('nenhuma resposta com erro da API', respostasRuins.length === 0, respostasRuins.slice(0, 4).join(' | '))
  check('axe: nenhum achado (página nos dois temas)', achadosAxe.length === 0, achadosAxe.slice(0, 6).join(' | '))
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

/** Apaga o que o roteiro criou no banco local: a obra (com as demandas, a programação e a fila) e a empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (demandas, programação e fila)')
    }
    if (cad.marca) {
      const { data: arquivos } = await sb.storage.from('marca').list(cad.marca)
      if (arquivos?.length) await sb.storage.from('marca').remove(arquivos.map((a) => `${cad.marca}/${a.name}`))
      feito.push('arquivos da marca')
    }
    if (cad.empresa) {
      sql(
        `delete from empresa_marca where empresa_id = '${cad.empresa.id}'; delete from empresa_capacidade where empresa_id = '${cad.empresa.id}'; delete from empresas where id = '${cad.empresa.id}'`
      )
      feito.push('empresa e layout')
    }
    console.log(`limpeza: ${feito.join(', ') || 'nada a apagar'}`)
  } catch (e) {
    falhas++
    console.log(`✗ limpeza (feito: ${feito.join(', ') || 'nada'}): ${e?.message ?? e}`)
  }
}
