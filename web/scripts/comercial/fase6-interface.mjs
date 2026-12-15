// FASE 6 das demandas do InfraWork comercial (PI/PR e lucratividade por período, migração 0121), de ponta a ponta no
// web local contra o banco local, com um adm das fixtures do e2e-local e uma obra dele com reajuste aplicado e linha
// de base.
//
// O que prova:
//   - Lucratividade: o cartão da venda mostra PI + PR; a tabela por etapa tem "Venda PI" e "PR" e o PI das etapas
//     soma o PI da obra; a seção "Resultado por período" tem previsto e executado, com lucro = venda − custos − taxas;
//   - Valor agregado: com reajuste no que foi medido, a tabela da medição e a planilha exportada têm "Valor PI" e
//     "PR", e PI + PR = total medido;
//   - sem erro de página; axe sem achados nas duas telas.
// Para a medição do mês ter preço reajustado, antecipa a data do primeiro reajuste aplicado para o dia 1º do mês
// durante o roteiro e devolve a data original no fim (é a única gravação).
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   VITE_SUPABASE_ANON_KEY=… E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra com reajuste> \
//     node scripts/comercial/fase6-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const ExcelJS = require('exceljs')

const [S = 'capturas-comercial-fase6'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const URL_SB = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:55321'
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
if (!/127\.0\.0\.1|localhost/.test(URL_SB)) throw new Error('só contra o stack local')
if (!EMAIL || !OBRA)
  throw new Error('E2E_EMAIL (adm das fixtures) e E2E_OBRA_ID (obra dele) são obrigatórios')
mkdirSync(S, { recursive: true })

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const sql = (q) =>
  execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-F', '|'],
    { input: q, encoding: 'utf8' }
  ).trim()
// "R$ 1.234,56" → 1234.56 (aceita sinal e espaço sem quebra)
const brl = (t) => {
  const m = String(t)
    .replace(/\s/g, ' ')
    .match(/-?\s?R\$\s?-?[\d.]+,\d{2}/)
  if (!m) return NaN
  const neg = m[0].includes('-')
  const v = Number(m[0].replace(/[^\d,]/g, '').replace(',', '.'))
  return neg ? -v : v
}
const perto = (a, b) => Math.abs(a - b) < 0.011

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
const [vendaPi, vendaPr] = sql(
  `select venda_pi, venda_pr from vw_orcamento_consolidado where obra_id = '${OBRA}'`
)
  .split('|')
  .map(Number)
if (!(Math.abs(vendaPr) >= 0.005))
  throw new Error('a obra precisa ter reajuste aplicado (PR diferente de zero)')
const hojeIso = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
const [REAJ, DATA_REAJ] = sql(
  `select id, data from orcamento_reajuste where obra_id = '${OBRA}' and status = 'aplicado' order by data, numero limit 1`
).split('|')
// primeiro dia com previsto na linha de base e último dia com produção: o período do roteiro vai de um ao outro
const [PREV_INI, PROD_FIM] = sql(
  `select min(data) filter (where planejado_dia > 0), max(data) filter (where realizado_dia > 0)
     from vw_acompanhamento_curva_s where obra_id = '${OBRA}'`
).split('|')
if (!PREV_INI || !PROD_FIM || PROD_FIM.slice(0, 7) !== hojeIso.slice(0, 7))
  throw new Error('a obra precisa de previsto na linha de base e de produção no mês atual')
// o gatilho só deixa mudar a descrição de um reajuste aplicado: no banco local, a troca passa por fora dele
const dataReajuste = (d) =>
  sql(
    `set session_replication_role = replica; update orcamento_reajuste set data = '${d}' where id = '${REAJ}';`
  )
dataReajuste(`${hojeIso.slice(0, 8)}01`)
const desfazer = () => dataReajuste(DATA_REAJ)

const browser = await chromium.launch()
try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    acceptDownloads: true
  })
  const page = await ctx.newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.setDefaultTimeout(20000)
  const axe = async (nome) => {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    check(
      `axe sem achados: ${nome}`,
      r.violations.length === 0,
      r.violations
        .map(
          (v) =>
            `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`
        )
        .join(', ')
    )
  }
  await page.goto(BASE)
  await page.locator('input[type="email"]').fill(EMAIL)
  await page.locator('input[type="password"]').fill(SENHA)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !document.querySelector('input[type="password"]'), null, {
    timeout: 30000
  })
  await page.evaluate(
    ([empresa, obra, tema]) => {
      const auth = Object.keys(localStorage).find((k) => k.endsWith('.auth.v1'))
      const prefixo = auth.slice(0, -'.auth.v1'.length)
      localStorage.setItem(`${prefixo}.scope.empresaId`, empresa)
      localStorage.setItem(`${prefixo}.scope.obraId`, obra)
      localStorage.setItem('infrawork.ui.theme', tema)
    },
    [EMPRESA, OBRA, TEMA]
  )

  // ── Lucratividade ────────────────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/lucratividade`)
  const cartao = page.getByText(/a preços iniciais \(PI\)/).first()
  await cartao.waitFor()
  const txtCartao = await cartao.innerText()
  check(
    'o cartão da venda mostra o PI e o PR da obra',
    perto(brl(txtCartao), vendaPi) && txtCartao.includes('de reajuste (PR)'),
    `${txtCartao} (banco: PI ${vendaPi}, PR ${vendaPr})`
  )
  const etapas = page.getByRole('region', { name: 'Tabela do resultado por etapa' })
  await etapas.getByRole('columnheader', { name: 'Venda PI' }).waitFor()
  const nomesCab = (await etapas.locator('thead th').allInnerTexts()).map((t) =>
    t.trim().toUpperCase()
  )
  check(
    'a tabela por etapa tem as colunas "Venda PI" e "PR"',
    nomesCab.includes('VENDA PI') && nomesCab.includes('PR'),
    nomesCab.join(' | ')
  )
  // espera o PI das etapas carregar (sai o "…")
  await page.waitForFunction(
    () =>
      !document
        .querySelector('[aria-label="Tabela do resultado por etapa"]')
        ?.textContent?.includes('…'),
    null,
    { timeout: 20000 }
  )
  const cab = await etapas.locator('thead th').allInnerTexts()
  const iPi = cab.findIndex((t) => /Venda PI/i.test(t))
  const piEtapas = (await etapas.locator(`tbody tr td:nth-child(${iPi + 1})`).allInnerTexts()).map(
    brl
  )
  check(
    'o PI das etapas soma o PI da obra',
    piEtapas.length > 0 &&
      perto(
        piEtapas.reduce((a, b) => a + b, 0),
        vendaPi
      ),
    `${piEtapas.join(' + ')} × ${vendaPi}`
  )

  // período: do primeiro dia com previsto até hoje, pelo seletor da seção
  const mesesAtras =
    (Number(hojeIso.slice(0, 4)) - Number(PREV_INI.slice(0, 4))) * 12 +
    Number(hojeIso.slice(5, 7)) -
    Number(PREV_INI.slice(5, 7))
  await page.getByRole('button', { name: /Mês atual/ }).click()
  for (let i = 0; i < mesesAtras; i++)
    await page.getByRole('button', { name: 'Mês anterior' }).click()
  await page
    .getByRole('button', { name: String(Number(PREV_INI.slice(8))), exact: true })
    .first()
    .click()
  for (let i = 0; i < mesesAtras; i++)
    await page.getByRole('button', { name: 'Próximo mês' }).click()
  await page
    .getByRole('button', { name: String(Number(hojeIso.slice(8))), exact: true })
    .first()
    .click()
  const br = (iso) => iso.split('-').reverse().join('/')
  await page
    .getByText(`${br(PREV_INI)} a ${br(hojeIso)}`)
    .first()
    .waitFor()
  const periodo = page.getByRole('region', { name: 'Tabela do resultado por período' })
  await periodo.waitFor()
  const linha = async (rotulo) =>
    (
      await periodo
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: rotulo, exact: true }) })
        .locator('td')
        .allInnerTexts()
    ).map(brl)
  const [vP, vE] = await linha('Venda')
  const [cdP, cdE] = await linha('Custo direto')
  const [ciP, ciE] = await linha('Custo indireto')
  const [tP, tE] = await linha('Taxas')
  const [lP, lE, lD] = await linha('Lucro')
  check(
    'resultado por período: lucro = venda − custos − taxas, previsto e executado, e a diferença',
    perto(lP, vP - cdP - ciP - tP) && perto(lE, vE - cdE - ciE - tE) && perto(lD, lE - lP),
    JSON.stringify({ vP, cdP, ciP, tP, lP, vE, cdE, ciE, tE, lE, lD })
  )
  check(
    'resultado por período: do início do previsto até hoje, há previsto e executado',
    vP > 0 && vE > 0,
    `${vP} / ${vE}`
  )
  await page.screenshot({ path: `${S}/lucratividade-${TEMA}.png`, fullPage: true })
  await axe('Lucratividade')

  // ── Valor agregado: medição com PI e PR ──────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/acompanhamento/valor-agregado`)
  const med = page.getByRole('region', { name: 'Tabela da medição unitária do período' })
  await med.waitFor()
  const temPiMed = (await med.getByRole('columnheader', { name: 'Valor PI' }).count()) === 1
  check('a medição do período mostra "Valor PI" e "PR" (há reajuste no que foi medido)', temPiMed)
  if (temPiMed) {
    const tot = (await med.locator('tfoot td').allInnerTexts())
      .map(brl)
      .filter((v) => !Number.isNaN(v))
    const [total, pi, pr] = tot
    check(
      'na medição, PI + PR = total medido',
      perto(pi + pr, total) && Math.abs(pr) >= 0.005,
      tot.join(' | ')
    )
    const ind = await page
      .getByRole('region', { name: 'Valor agregado' })
      .getByText(/a preços iniciais \(PI\)/)
      .first()
      .innerText()
    check('o indicador "Medição do período" separa PI e PR', perto(brl(ind), pi), ind)

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar para Excel' }).click()
    ])
    const arq = `${S}/medicao-${TEMA}.xlsx`
    await download.saveAs(arq)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(arq)
    const ws = wb.getWorksheet('Medição')
    let cabecalho = null
    ws.eachRow((row) => {
      const v = row.values
      if (!cabecalho && Array.isArray(v) && v.includes('Valor medido')) cabecalho = v
    })
    check(
      'a planilha da medição tem as colunas "Valor PI" e "PR"',
      !!cabecalho && cabecalho.includes('Valor PI') && cabecalho.includes('PR'),
      JSON.stringify(cabecalho)
    )
  }
  await page.screenshot({ path: `${S}/valor-agregado-${TEMA}.png`, fullPage: true })
  await axe('Valor agregado')

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  desfazer()
  await browser.close()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
