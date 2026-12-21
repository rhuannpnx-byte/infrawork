// EQUIPES EM GRUPO no app de campo (obra de conserva com as capacidades equipes_em_grupo e execucao_tarefas), no
// build de produção com o service worker (vite preview na 5184, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
// do stack local) e o banco local.
//
// O organograma: o grupo ROÇADA MECANIZADA 01 (com a conta do grupo) e, dentro dele, TP 01 (com a conta do trator) e
// TP 02 (sem conta), cada um com o seu trator. A programação da semana tem um trecho para o grupo.
//
// O que prova:
//   - a conta do TP 01 vê o trecho do grupo no "Para fazer", inicia a tarefa e lança como TP 01, com o trator dela
//     (sem escolher trator: só tem um);
//   - a conta do grupo vê o mesmo trecho, inicia a própria tarefa e lança como o grupo, escolhendo entre os tratores
//     dos TPs (TP 01 e TP 02);
//   - no banco: os dois lançamentos ligados ao trecho, com a equipe e o trator certos, duas tarefas abertas (uma do
//     TP 01, outra do grupo) e o executado do trecho somando os dois;
//   - capturas em 390 px nos dois temas e o axe nelas.
// Cria a empresa, a obra, o organograma, as contas e a programação no banco local; apaga tudo no fim.
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   SUPABASE_URL_LOCAL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/campo-grupo.mjs <pasta>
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

const [S = 'capturas-grupo'] = process.argv.slice(2)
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
const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
const HOJE = diaSP(new Date())
const somar = (dia, n) => {
  const d = new Date(`${dia}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isodow = (dia) => new Date(`${dia}T00:00:00Z`).getUTCDay() || 7
const SEGUNDA = somar(HOJE, 1 - isodow(HOJE))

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
    {
      cwd: CAMPO,
      stdio: 'ignore'
    }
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

const cad = { empresa: null, obra: null, contas: [], veiculos: [] }
const FIXTURE = JSON.parse(
  readFileSync(`${CAMPO}src/lib/__fixtures__/eixos-br060-br452.json`, 'utf8')
)
const PLACAS = Object.fromEntries(FIXTURE.map((e) => [e.nome, e.placas]))

async function conta(nome) {
  const email = `grupo.${nome.toLowerCase().replace(/\W+/g, '')}.${STAMP}@e2e.local`
  const senha = `Campo-${STAMP}-123`
  const u = await fn('create-usuario', {
    email,
    nome,
    role: 'apontador',
    empresa_id: cad.empresa.id,
    password: senha
  })
  // a conta nasce com senha provisória (0092): a de teste entra direto, sem a tela de definir a senha
  sql(`update profiles set trocar_senha = false where id = '${u.id}'`)
  cad.contas.push(u.id)
  return { id: u.id, email, senha }
}

async function cadastrar() {
  cad.empresa = await fn('create-empresa', { nome: `Grupo E2E ${STAMP}` })
  await q('empresa_capacidade', (t) =>
    t
      .upsert(
        ['conserva', 'execucao_tarefas', 'equipes_em_grupo'].map((chave) => ({
          empresa_id: cad.empresa.id,
          chave,
          valor: true
        }))
      )
      .select()
  )
  cad.obra = await fn('create-obra', {
    empresa_id: cad.empresa.id,
    nome: `Conserva com equipes em grupo (teste ${STAMP})`,
    codigo: `GRP-${STAMP}`
  })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })

  const origem =
    sqlJson(`select json_build_object('nome', t.nome, 'geometry_geojson', t.geometry_geojson,
      'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
      'unidade_espaco_padrao', t.unidade_espaco_padrao, 'marcador_valor_inicial', t.marcador_valor_inicial,
      'geometry_sentido', t.geometry_sentido)
    from obra_trecho t join obras o on o.id = t.obra_id where o.codigo = '6.508' and t.nome = 'BR-060'`)
  if (!origem) throw new Error('a cópia local da 6.508 não tem o local BR-060')
  const [br] = await q('obra_trecho', (x) =>
    x
      .insert({
        obra_id: OC,
        ordem: 0,
        ...origem,
        lado_rotulos: { LD: 'Sul', CC: 'Canteiro central', LE: 'Norte' }
      })
      .select('id')
  )
  cad.br060 = br.id
  await rpc('trecho_marcos_salvar', {
    _trecho_id: br.id,
    _marcos: PLACAS['BR-060'].map(([km, lat, lng]) => ({ km, lat, lng }))
  })

  const [contrato] = await q('obra_contrato', (t) =>
    t.insert({ obra_id: OC, numero: '10', nome: 'Conserva' }).select()
  )
  cad.sRoc = await rpc('conserva_servico_salvar', {
    _obra_id: OC,
    _servico: {
      descricao: 'Roçada mecanizada',
      unidade: 'ha',
      modo_medicao: 'extensao_largura',
      medida_fator: 0.0001,
      pede_lado: true
    }
  })
  cad.tipo = await rpc('conserva_tipo_salvar', {
    _obra_id: OC,
    _tipo: {
      nome: 'ROÇADA MECANIZADA',
      layout: 'area_lado',
      executor: 'equipamento',
      servicos: [{ item_orcamentario_id: cad.sRoc }]
    }
  })
  const [enc] = await q('encarregado', (t) =>
    t.insert({ obra_id: OC, nome: 'Diego Encarregado' }).select()
  )
  cad.loginGrupo = await conta('Roçada mecanizada 01')
  cad.loginTp = await conta('TP 01')
  const equipe = (nome, extra) =>
    rpc('conserva_equipe_salvar', {
      _obra_id: OC,
      _equipe: {
        nome,
        frente_id: cad.tipo,
        contrato_id: contrato.id,
        encarregado_id: enc.id,
        ...extra
      }
    })
  cad.grupo = await equipe('ROÇADA MECANIZADA 01', { user_id: cad.loginGrupo.id })
  cad.tp1 = await equipe('ROÇADA MECANIZADA TP 01', {
    user_id: cad.loginTp.id,
    grupo_id: cad.grupo
  })
  cad.tp2 = await equipe('ROÇADA MECANIZADA TP 02', { grupo_id: cad.grupo })
  const tratores = await q('frota_veiculo', (t) =>
    t
      .insert([
        {
          empresa_id: cad.empresa.id,
          prefixo: `TR-${STAMP}-1`,
          tipo: 'trator',
          modelo: 'Trator com roçadeira'
        },
        {
          empresa_id: cad.empresa.id,
          prefixo: `TR-${STAMP}-2`,
          tipo: 'trator',
          modelo: 'Trator com roçadeira'
        }
      ])
      .select()
      .order('prefixo')
  )
  cad.veiculos = tratores.map((t) => t.id)
  const eqs = await q('obra_equipamento', (t) =>
    t
      .insert([
        { obra_id: OC, veiculo_id: tratores[0].id, apelido: 'TP 01', equipe_id: cad.tp1 },
        { obra_id: OC, veiculo_id: tratores[1].id, apelido: 'TP 02', equipe_id: cad.tp2 }
      ])
      .select()
      .order('apelido')
  )
  cad.trator = Object.fromEntries(eqs.map((e) => [e.apelido, e.id]))

  // a semana atual com um trecho para o grupo (sem trator: quem vai é escolha do encarregado)
  cad.semana = await rpc('programacao_salvar', {
    _obra_id: OC,
    _dados: {
      inicio: SEGUNDA,
      itens: [
        {
          frente_id: cad.tipo,
          equipe_id: cad.grupo,
          item_orcamentario_id: cad.sRoc,
          trecho_id: br.id,
          lados: ['LD'],
          km_inicial: 372,
          km_final: 380,
          dias: []
        }
      ]
    }
  })
  await rpc('programacao_enviar', { _semana_id: cad.semana })
  cad.item = sql(`select id from programacao_item where semana_id = '${cad.semana}'`)
  const grupoDe = sqlJson(
    `select json_object_agg(nome, grupo_id) from equipe where obra_id = '${OC}'`
  )
  check(
    'cadastro: o grupo com a conta dele, TP 01 (com conta) e TP 02 no grupo, cada um com o seu trator, e o trecho da semana para o grupo',
    !!cad.item &&
      grupoDe['ROÇADA MECANIZADA TP 01'] === cad.grupo &&
      grupoDe['ROÇADA MECANIZADA TP 02'] === cad.grupo &&
      grupoDe['ROÇADA MECANIZADA 01'] === null,
    curto(grupoDe)
  )
}

// ── ajudas do navegador ─────────────────────────────────────────────────────────────────────────────────────────
const guardado = (page, nome) =>
  page.evaluate(async (tabela) => {
    const banco = await new Promise((ok, erro) => {
      const r = indexedDB.open('infrawork_campo')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => erro(r.error)
    })
    const linhas = banco.objectStoreNames.contains(tabela)
      ? await new Promise((ok) => {
          const c = banco.transaction(tabela).objectStore(tabela).getAll()
          c.onsuccess = () =>
            ok(
              c.result.map(({ id, syncStatus, failureReason }) => ({
                id,
                syncStatus,
                failureReason
              }))
            )
        })
      : []
    banco.close()
    return linhas
  }, nome)
const folha = (page) => page.getByRole('dialog').last()
const achadosAxe = []
async function rodarAxe(page, nome) {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  for (const v of r.violations)
    achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
}
const temas = async (page, nome) => {
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${S}/${nome}_claro.png` })
  await rodarAxe(page, `${nome} (claro)`)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${S}/${nome}_escuro.png` })
  await rodarAxe(page, `${nome} (escuro)`)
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
const semFolha = (page) => esperar(async () => (await page.getByRole('dialog').count()) === 0, 4000)

/** Entra com a conta, espera a lista baixada e devolve a página na entrada. */
async function entrar(browser, login) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    hasTouch: true,
    serviceWorkers: 'allow'
  })
  const page = await ctx.newPage()
  page.erros = []
  page.on('pageerror', (e) => page.erros.push(String(e).slice(0, 200)))
  page.on('dialog', (d) => d.accept())
  page.setDefaultTimeout(15000)
  await page.goto(`${BASE}/login`)
  await page.fill('#email', login.email)
  await page.fill('#senha', login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  await page.getByTestId('para-fazer').waitFor({ timeout: 30000 })
  await esperar(
    async () =>
      (await page.getByTestId('situacao-sem-sinal').getAttribute('data-situacao')) === 'pronto',
    30000
  )
  await esperar(
    async () => (await page.locator('[data-testid=tarefa][data-tipo=trecho]').count()) > 0,
    15000
  )
  return { ctx, page }
}

/** Abre o trecho pela entrada, inicia a tarefa e lança de 372 a `kmFinal`, com o trator dado (se houver escolha). */
async function lancarNoTrecho(page, kmFinal, trator) {
  await page.locator('[data-testid=tarefa][data-tipo=trecho]').first().click()
  await page.waitForURL(`${BASE}/programacao/${cad.item}`)
  await page.getByTestId('tela-tarefa').waitFor()
  await page.getByTestId('iniciar-tarefa').click()
  await esperar(
    async () =>
      (await page.getByTestId('faixa-execucao').getAttribute('data-situacao')) === 'andamento',
    8000
  )
  await page.getByTestId('lancar-producao').click()
  await page.getByTestId('salvar-lancamento').waitFor()
  await page.waitForTimeout(300)
  const tratores = await folha(page)
    .getByRole('radio')
    .evaluateAll((els) =>
      els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter((t) => /^TP \d/.test(t))
    )
  if (trator) await folha(page).getByRole('radio', { name: trator, exact: true }).click()
  await page.getByLabel('Km final *', { exact: true }).fill(kmFinal)
  await page.getByLabel('Largura (m) *').fill('3')
  await page.getByTestId('salvar-lancamento').click()
  await semFolha(page)
  let fila = await guardado(page, 'out_producao')
  for (
    let i = 0;
    i < 60 && (fila.length === 0 || fila.some((p) => p.syncStatus !== 'SYNCED'));
    i++
  ) {
    await page.waitForTimeout(1000)
    if (i % 10 === 9) await page.evaluate(() => window.dispatchEvent(new Event('online')))
    fila = await guardado(page, 'out_producao')
  }
  return { tratores, fila }
}

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch()
try {
  await cadastrar()

  // ── a conta do TP 01 ──
  const tp = await entrar(browser, cad.loginTp)
  const entradaTp = await texto(tp.page.getByTestId('para-fazer'))
  check(
    'TP 01: o trecho do grupo aparece no "Para fazer" da conta do trator',
    /Para fazer · 1/i.test(entradaTp) &&
      /km 372/.test(entradaTp) &&
      (await tp.page.locator('[data-testid=tarefa][data-tipo=trecho]').count()) === 1,
    entradaTp.slice(0, 200)
  )
  await temas(tp.page, '01_tp_entrada')
  const l1 = await lancarNoTrecho(tp.page, '374+000', null)
  check(
    'TP 01: inicia a tarefa e lança sem escolher trator (só o dele), e o lançamento sobe',
    l1.tratores.length === 0 && l1.fila.length === 1 && l1.fila[0].syncStatus === 'SYNCED',
    curto(l1)
  )
  await temas(tp.page, '02_tp_tarefa_lancada')

  // ── a conta do grupo ──
  const gr = await entrar(browser, cad.loginGrupo)
  const entradaGr = await texto(gr.page.getByTestId('para-fazer'))
  check(
    'grupo: o mesmo trecho no "Para fazer" da conta do grupo',
    /Para fazer · 1/i.test(entradaGr) && /km 372/.test(entradaGr),
    entradaGr.slice(0, 200)
  )
  const l2 = await lancarNoTrecho(gr.page, '376+000', 'TP 02')
  check(
    'grupo: inicia a própria tarefa e lança escolhendo o trator entre os dos TPs (TP 01 e TP 02)',
    l2.tratores.join() === 'TP 01,TP 02' &&
      l2.fila.length === 1 &&
      l2.fila[0].syncStatus === 'SYNCED',
    curto(l2)
  )
  const linhasGr = await gr.page
    .getByTestId('linha-de-producao')
    .evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
  check(
    'grupo: a tarefa lista os dois lançamentos com o trator de cada um (o do TP 01 veio do outro celular)',
    linhasGr.length === 2 && /TP 01/.test(linhasGr[0]) && /TP 02/.test(linhasGr[1]),
    curto(linhasGr)
  )
  await temas(gr.page, '03_grupo_tarefa_lancada')

  // ── o banco ──
  const prod =
    sqlJson(`select json_agg(json_build_object('equipe', equipe_id, 'trator', equipamento_id, 'item', programacao_item_id,
      'ini', posicao_inicio_m, 'fim', posicao_fim_m) order by created_at) from acompanhamento_producao where obra_id = '${cad.obra.id}'`) ??
    []
  check(
    'banco: o lançamento do TP 01 com a equipe TP 01 e o trator dele; o do grupo com a equipe do grupo e o TP 02; os dois ligados ao trecho',
    prod.length === 2 &&
      prod[0].equipe === cad.tp1 &&
      prod[0].trator === cad.trator['TP 01'] &&
      prod[0].item === cad.item &&
      prod[1].equipe === cad.grupo &&
      prod[1].trator === cad.trator['TP 02'] &&
      prod[1].item === cad.item,
    curto(prod)
  )
  const exec =
    sqlJson(`select json_agg(json_build_object('equipe', equipe_id, 'producoes', cardinality(producoes)) order by iniciada_em)
    from tarefa_execucao where obra_id = '${cad.obra.id}' and finalizada_em is null and cancelada_em is null`) ??
    []
  check(
    'banco: duas tarefas abertas no mesmo trecho, uma do TP 01 e outra do grupo, cada uma com o seu lançamento',
    exec.length === 2 &&
      exec[0].equipe === cad.tp1 &&
      exec[1].equipe === cad.grupo &&
      exec.every((e) => e.producoes === 1),
    curto(exec)
  )
  const vw =
    sqlJson(`select json_build_object('lancamentos', lancamentos, 'executada_m', extensao_executada_m,
      'percentual', percentual_executado) from vw_programacao_item_execucao where id = '${cad.item}'`)
  check(
    'banco: o executado do trecho do grupo soma os dois lançamentos (372 → 376: 4 km de 8, 50%)',
    vw?.lancamentos === 2 && Math.abs(Number(vw.executada_m) - 4000) < 1,
    curto(vw)
  )
  check(
    'nenhum erro de página',
    !tp.page.erros.length && !gr.page.erros.length,
    curto([...tp.page.erros, ...gr.page.erros])
  )
} catch (e) {
  falhas++
  console.log(`✗ roteiro interrompido: ${e?.stack ?? e}`)
} finally {
  await browser.close()
  await limpar()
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

/** Apaga o que o roteiro criou no banco local: obra (com programação, lançamentos e tarefas), tratores, contas e empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra')
    }
    if (cad.veiculos.length) {
      sql(`delete from frota_veiculo where id in (${cad.veiculos.map((v) => `'${v}'`).join(',')})`)
      feito.push('tratores')
    }
    for (const id of cad.contas) await fn('delete-usuario', { id })
    if (cad.contas.length) feito.push('contas')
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
