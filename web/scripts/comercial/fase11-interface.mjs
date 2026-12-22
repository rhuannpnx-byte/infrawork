// Lucratividade por ano e mês a mês (migração 0132) de ponta a ponta no web local contra o banco local, com um adm
// das fixtures do e2e-local e a obra dele com linha de base calculada.
//
// O que prova:
//   - na aba "Resultado", a visão "Itens da planilha" tem o seletor "Orçamento inteiro | <anos do plano>";
//   - no orçamento inteiro, o total da tabela é a venda da Lucratividade; o item com itens dentro abre e fecha;
//   - no ano, a tabela mostra a venda e o custo dos meses do ano (o total do ano = a soma dos meses no banco), diz de
//     qual plano vêm os meses e quanto fica fora do plano;
//   - a aba "Mês a mês" tem os meses, o total do ano, fora do plano e total; o faturamento total = a venda da obra e
//     os meses mais o fora do plano dão o total; "Exportar Excel" baixa a planilha com os mesmos números;
//   - o endereço com ?aba=mes abre direto no mês a mês;
//   - sem erro de página; axe sem achados nas duas abas.
// Só leitura (tira e devolve a troca de senha pendente da conta das fixtures).
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   VITE_SUPABASE_ANON_KEY=… E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra com plano calculado> \
//     [E2E_TEMA=dark] node scripts/comercial/fase11-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const ExcelJS = require('exceljs')

const [S = 'capturas-comercial-fase11'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const URL_SB = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:55321'
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
if (!/127\.0\.0\.1|localhost/.test(URL_SB)) throw new Error('só contra o stack local')
if (!EMAIL || !OBRA) throw new Error('E2E_EMAIL (adm das fixtures) e E2E_OBRA_ID são obrigatórios')
mkdirSync(S, { recursive: true })

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const sql = (q) =>
  execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-F', '|'],
    { input: q, encoding: 'utf8' }
  ).trim()
const esperar = async (cond, ms = 10000) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((r) => setTimeout(r, 300))
  }
  return cond()
}
const brl = (v) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(v)
    .replace(/\s/g, ' ')
const num2 = (v) =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)
const semEspacos = (t) => t.replace(/\s+/g, ' ').trim()

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
const VENDA = Number(
  sql(`select venda_total from vw_orcamento_consolidado where obra_id = '${OBRA}'`)
)
// o plano da Lucratividade: o em edição mais recente; sem ele, a linha de base de referência
const PLANO =
  sql(`select coalesce((select id from planejamento where obra_id = '${OBRA}' and not is_baseline
                    order by created_at desc limit 1), public.planejamento_referencia('${OBRA}'))`)
const ANO = sql(`select extract(year from min(d.dia))::int from planejamento_tarefa t
                   join planejamento_tarefa_perfil_dia d on d.tarefa_id = t.id where t.planejamento_id = '${PLANO}'`)
if (!PLANO || !ANO) throw new Error('a obra precisa de um plano calculado (perfil diário gravado)')
// venda do ano pela regra do banco (o direto pela parte planejada no ano)
const VENDA_ANO = Number(
  sql(`with q as (
         select t.item_orcamentario_id sid, sum(d.quantidade) filter (where extract(year from d.dia) = ${ANO}) qa,
                sum(d.quantidade) qt
           from planejamento_tarefa t join planejamento_tarefa_perfil_dia d on d.tarefa_id = t.id
          where t.planejamento_id = '${PLANO}' group by 1)
       select round(coalesce(sum(i.venda_total_calc * coalesce(q.qa, 0) / greatest(i.quantidade_referencia, q.qt)), 0), 2)
         from q join item_orcamentario i on i.id = q.sid and i.indireto_id is null`)
)
const ID_USUARIO = sql(`select id from auth.users where email = '${EMAIL}'`)
const trocaAntes = sql(`select trocar_senha from profiles where id = '${ID_USUARIO}'`)
sql(`update profiles set trocar_senha = false where id = '${ID_USUARIO}'`)
const desfazer = () =>
  sql(`update profiles set trocar_senha = ${trocaAntes === 't'} where id = '${ID_USUARIO}'`)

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
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((x) => x.finished.catch(() => null)))
    )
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

  // ── Por item: orçamento inteiro ───────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/lucratividade`)
  const abaResultado = page.getByRole('tab', { name: 'Resultado', exact: true })
  await abaResultado.waitFor()
  await page
    .getByRole('radiogroup', { name: 'Visão do resultado' })
    .getByRole('radio', { name: 'Itens da planilha' })
    .click()
  const periodo = page.getByRole('radiogroup', { name: 'Período do resultado' })
  await periodo.waitFor()
  const opcoes = await periodo.getByRole('radio').allInnerTexts()
  check(
    'na aba "Resultado", a visão por item tem o seletor "Orçamento inteiro" e os anos do plano',
    (await abaResultado.getAttribute('aria-selected')) === 'true' &&
      opcoes[0] === 'Orçamento inteiro' &&
      opcoes.includes(String(ANO)),
    JSON.stringify(opcoes)
  )
  const tabela = page.getByRole('region', { name: 'Tabela do resultado por item' })
  const linhaTotal = () => tabela.locator('tfoot tr').last()
  check(
    'no orçamento inteiro, o total da tabela é a venda da Lucratividade',
    await esperar(async () => semEspacos(await linhaTotal().innerText()).includes(brl(VENDA))),
    `${semEspacos(await linhaTotal().innerText())} × ${brl(VENDA)}`
  )
  const linhasAntes = await tabela.locator('tbody tr').count()
  const abrir = tabela.getByRole('button', { name: /^Abrir o item / }).first()
  await abrir.click()
  const fechar = tabela.getByRole('button', { name: /^Fechar o item / }).first()
  const linhasDepois = await tabela.locator('tbody tr').count()
  check(
    'o item com itens dentro abre (mostra os de dentro) e fecha',
    linhasDepois > linhasAntes && (await fechar.getAttribute('aria-expanded')) === 'true',
    `${linhasAntes} → ${linhasDepois}`
  )
  await axe('Lucratividade, por item (orçamento inteiro)')

  // ── Por item: um ano ──────────────────────────────────────────────────────────────────────────────────────
  await periodo.getByRole('radio', { name: String(ANO) }).click()
  check(
    `no ano ${ANO}, o total é a venda dos meses do ano no plano`,
    await esperar(async () =>
      semEspacos(await linhaTotal().innerText()).startsWith(`Total de ${ANO} ${brl(VENDA_ANO)}`)
    ),
    `${semEspacos(await linhaTotal().innerText())} × ${brl(VENDA_ANO)}`
  )
  const secaoItem = page.getByRole('region', { name: 'Resultado por item', exact: true })
  const textoSecao = semEspacos(await secaoItem.innerText())
  check(
    'no ano, diz de qual plano vêm os meses e quanto fica fora do plano',
    /Meses (da linha de base|do plano em edição) “/.test(textoSecao) &&
      (VENDA_ANO >= VENDA - 0.01 || textoSecao.includes('Fora do plano:')),
    textoSecao.slice(0, 400)
  )
  await page.screenshot({ path: join(S, `por-item-ano-${TEMA}.png`), fullPage: true })
  await axe(`Lucratividade, por item (${ANO})`)

  // ── Mês a mês ─────────────────────────────────────────────────────────────────────────────────────────────
  await page.getByRole('tab', { name: 'Mês a mês', exact: true }).click()
  const grade = page.getByRole('region', { name: 'Tabela do mês a mês' })
  await grade.waitFor()
  const cab = (await grade.locator('thead th').allTextContents()).map((t) => t.trim())
  check(
    'o mês a mês tem os meses, o total do ano, fora do plano e total',
    cab[0] === 'Descrição' &&
      cab.some((t) => /^[a-z]{3}\/\d{2}$/.test(t)) &&
      cab.includes(`Total ${ANO}`) &&
      cab.at(-2) === 'Fora do plano' &&
      cab.at(-1) === 'Total',
    JSON.stringify(cab)
  )
  const celulas = async (rotulo) =>
    grade
      .locator('tbody tr')
      .filter({ has: page.getByRole('rowheader', { name: rotulo, exact: true }) })
      .locator('td')
      .allInnerTexts()
  const fat = await celulas('Faturamento')
  const lerNum = (t) => (t.trim() === '—' ? 0 : Number(t.replace(/\./g, '').replace(',', '.')))
  const iMeses = cab
    .slice(1)
    .map((t, i) => (/^[a-z]{3}\/\d{2}$/.test(t) ? i : -1))
    .filter((i) => i >= 0)
  const somaMeses = iMeses.reduce((a, i) => a + lerNum(fat[i]), 0)
  check(
    'faturamento: o total é a venda da obra e os meses mais o fora do plano dão o total',
    fat.at(-1) === num2(VENDA) && Math.abs(somaMeses + lerNum(fat.at(-2)) - VENDA) < 0.05,
    JSON.stringify({ fat, VENDA })
  )
  const linhasEsperadas = [
    'Mão de obra',
    'Equipamentos',
    'Combustível',
    'Materiais',
    'Subtotal custo direto',
    'Subtotal custo indireto',
    'Taxas',
    'Custo total',
    'Lucro (R$)',
    'Lucro (%)'
  ]
  const tamanhos = await Promise.all(linhasEsperadas.map(async (r) => (await celulas(r)).length))
  check(
    'o mês a mês tem custo direto por natureza, indireto, taxas, custo total e lucro',
    tamanhos.every((n) => n === cab.length - 1),
    JSON.stringify(Object.fromEntries(linhasEsperadas.map((r, i) => [r, tamanhos[i]])))
  )
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar Excel' }).click()
  ])
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(await baixado.path())
  const ws = wb.getWorksheet('Mês a mês')
  let totalPlanilha = null
  for (let r = 5; r <= ws.rowCount; r++)
    if (ws.getRow(r).getCell(1).value === 'Faturamento')
      totalPlanilha = ws.getRow(r).getCell(cab.length).value
  check(
    '"Exportar Excel" baixa a planilha do mês a mês com o mesmo faturamento total',
    /^Mês a mês .+\.xlsx$/.test(baixado.suggestedFilename()) &&
      Math.abs(Number(totalPlanilha) - VENDA) < 0.01,
    `${baixado.suggestedFilename()} ${totalPlanilha}`
  )
  await page.screenshot({ path: join(S, `mes-a-mes-${TEMA}.png`), fullPage: true })
  await axe('Lucratividade, mês a mês')

  // ── endereço direto ───────────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/lucratividade?aba=mes`)
  await page.getByRole('region', { name: 'Tabela do mês a mês' }).waitFor()
  check(
    'o endereço com ?aba=mes abre direto no mês a mês',
    (await page
      .getByRole('tab', { name: 'Mês a mês', exact: true })
      .getAttribute('aria-selected')) === 'true'
  )

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  await browser.close()
  desfazer()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
