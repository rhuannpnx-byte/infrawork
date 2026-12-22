// Lucratividade por serviço (sem migração; usa `orcamento_mes_a_mes`) de ponta a ponta no web local contra o banco
// local, com um adm das fixtures do e2e-local e a obra dele com plano calculado.
//
// O que prova:
//   - a aba "Resultado" abre na visão "Serviços": uma linha por serviço com venda ou custo, o total = a venda da
//     Lucratividade; no ano, o total = a venda dos meses do ano no plano (a mesma da visão por item);
//   - "Itens da planilha" troca para a tabela por item, com o mesmo total;
//   - a aba "Mês a mês por serviço" tem uma linha por serviço, os meses, o total do ano, fora do plano e total; o total
//     do faturamento = a venda, o do custo = o custo e o do resultado = o lucro líquido da Lucratividade;
//   - "Exportar Excel" baixa as três abas (Faturamento, Custo, Resultado) com os mesmos totais;
//   - o endereço com ?aba=servicos abre direto no mês a mês por serviço;
//   - sem erro de página; axe sem achados nas visões novas.
// Só leitura (tira e devolve a troca de senha pendente da conta das fixtures).
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra com plano calculado> \
//     [E2E_TEMA=dark] node scripts/comercial/fase12-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const ExcelJS = require('exceljs')

const [S = 'capturas-comercial-fase12'] = process.argv.slice(2)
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
const lerNum = (t) => (t.trim() === '—' ? 0 : Number(t.replace(/\./g, '').replace(',', '.')))

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
const [VENDA, CUSTO, LUCRO] = sql(
  `select venda_total, custo_total, lucro_liquido from vw_orcamento_consolidado where obra_id = '${OBRA}'`
)
  .split('|')
  .map(Number)
// serviços com venda ou custo: as linhas da tabela por serviço no orçamento inteiro
const N_SERVICOS = Number(
  sql(`select count(*) from item_orcamentario where obra_id = '${OBRA}' and tipo = 'servico_grupo'
         and (abs(coalesce(venda_total_calc, 0)) >= 0.005 or abs(coalesce(custo_total_calc, 0)) >= 0.005)`)
)
const PLANO =
  sql(`select coalesce((select id from planejamento where obra_id = '${OBRA}' and not is_baseline
                    order by created_at desc limit 1), public.planejamento_referencia('${OBRA}'))`)
const ANO = sql(`select extract(year from min(d.dia))::int from planejamento_tarefa t
                   join planejamento_tarefa_perfil_dia d on d.tarefa_id = t.id where t.planejamento_id = '${PLANO}'`)
if (!PLANO || !ANO) throw new Error('a obra precisa de um plano calculado (perfil diário gravado)')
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
  const semTransicoes = () =>
    page.evaluate(() =>
      Promise.all(document.getAnimations().map((x) => x.finished.catch(() => null)))
    )
  const foto = async (nome) => {
    await semTransicoes()
    await page.screenshot({ path: join(S, `${nome}-${TEMA}.png`), fullPage: true })
  }
  const axe = async (nome) => {
    await semTransicoes()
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

  // ── Resultado por serviço ─────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/lucratividade`)
  const visao = page.getByRole('radiogroup', { name: 'Visão do resultado' })
  await visao.waitFor()
  const tabela = page.getByRole('region', { name: 'Tabela do resultado por serviço' })
  await tabela.waitFor()
  const linhaTotal = () => tabela.locator('tfoot tr').last()
  check(
    'a aba "Resultado" abre na visão "Serviços"',
    (await page
      .getByRole('tab', { name: 'Resultado', exact: true })
      .getAttribute('aria-selected')) === 'true' &&
      (await visao.getByRole('radio', { name: 'Serviços' }).getAttribute('aria-checked')) === 'true'
  )
  check(
    'uma linha por serviço com venda ou custo; o total é a venda da Lucratividade',
    (await esperar(async () => semEspacos(await linhaTotal().innerText()).includes(brl(VENDA)))) &&
      (await tabela.locator('tbody tr').count()) === N_SERVICOS,
    `${semEspacos(await linhaTotal().innerText())} × ${brl(VENDA)}; ${await tabela.locator('tbody tr').count()} × ${N_SERVICOS}`
  )
  await foto('resultado-servicos')
  await axe('Lucratividade, resultado por serviço')

  const periodo = page.getByRole('radiogroup', { name: 'Período do resultado' })
  await periodo.getByRole('radio', { name: String(ANO) }).click()
  check(
    `no ano ${ANO}, o total por serviço é a venda dos meses do ano no plano`,
    await esperar(async () =>
      semEspacos(await linhaTotal().innerText()).startsWith(`Total de ${ANO} ${brl(VENDA_ANO)}`)
    ),
    `${semEspacos(await linhaTotal().innerText())} × ${brl(VENDA_ANO)}`
  )
  await periodo.getByRole('radio', { name: 'Orçamento inteiro' }).click()

  await visao.getByRole('radio', { name: 'Itens da planilha' }).click()
  const tabelaItem = page.getByRole('region', { name: 'Tabela do resultado por item' })
  await tabelaItem.waitFor()
  check(
    '"Itens da planilha" troca para a tabela por item, com o mesmo total',
    semEspacos(await tabelaItem.locator('tfoot tr').last().innerText()).includes(brl(VENDA)) &&
      (await page.getByRole('region', { name: 'Resultado por item', exact: true }).count()) === 1
  )

  // ── Mês a mês por serviço ─────────────────────────────────────────────────────────────────────────────────
  await page.getByRole('tab', { name: 'Mês a mês por serviço' }).click()
  const grade = page.getByRole('region', { name: 'Tabela do mês a mês por serviço' })
  await grade.waitFor()
  const cab = (await grade.locator('thead th').allTextContents()).map((t) => t.trim())
  const linhasGrade = await grade.locator('tbody tr').count()
  check(
    'o mês a mês por serviço tem os serviços, os meses, o total do ano, fora do plano e total',
    cab[0] === 'Serviço' &&
      cab.some((t) => /^[a-z]{3}\/\d{2}$/.test(t)) &&
      cab.includes(`Total ${ANO}`) &&
      cab.at(-2) === 'Fora do plano' &&
      cab.at(-1) === 'Total' &&
      linhasGrade >= N_SERVICOS + 1,
    JSON.stringify({ cab, linhasGrade })
  )
  const total = async () =>
    grade
      .locator('tbody tr')
      .filter({ has: page.getByRole('rowheader', { name: 'Total', exact: true }) })
      .locator('td')
      .allInnerTexts()
  const medida = page.getByRole('radiogroup', { name: 'Medida do mês a mês por serviço' })
  const totFat = await total()
  await medida.getByRole('radio', { name: 'Custo' }).click()
  const totCusto = await esperar(async () => (await total()).at(-1) === num2(CUSTO))
  await medida.getByRole('radio', { name: 'Resultado' }).click()
  const totRes = await esperar(async () => (await total()).at(-1) === num2(LUCRO))
  check(
    'totais: faturamento = venda, custo = custo e resultado = lucro líquido da Lucratividade',
    totFat.at(-1) === num2(VENDA) && totCusto && totRes,
    JSON.stringify({ fat: totFat.at(-1), custo: (await total()).at(-1), VENDA, CUSTO, LUCRO })
  )
  const iMeses = cab
    .slice(1)
    .map((t, i) => (/^[a-z]{3}\/\d{2}$/.test(t) ? i : -1))
    .filter((i) => i >= 0)
  const res = await total()
  check(
    'no resultado, os meses mais o fora do plano dão o total',
    Math.abs(iMeses.reduce((a, i) => a + lerNum(res[i]), 0) + lerNum(res.at(-2)) - LUCRO) < 0.05,
    JSON.stringify(res)
  )
  await foto('mes-a-mes-servico')
  await axe('Lucratividade, mês a mês por serviço')

  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar Excel' }).click()
  ])
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(await baixado.path())
  const totalDaAba = (nome) => {
    const ws = wb.getWorksheet(nome)
    if (!ws) return null
    for (let r = 5; r <= ws.rowCount; r++)
      if (ws.getRow(r).getCell(1).value === 'Total')
        return Number(ws.getRow(r).getCell(cab.length).value)
    return null
  }
  check(
    '"Exportar Excel" baixa Faturamento, Custo e Resultado com os mesmos totais',
    /^Mês a mês por serviço .+\.xlsx$/.test(baixado.suggestedFilename()) &&
      wb.worksheets.map((w) => w.name).join(',') === 'Faturamento,Custo,Resultado' &&
      Math.abs(totalDaAba('Faturamento') - VENDA) < 0.01 &&
      Math.abs(totalDaAba('Custo') - CUSTO) < 0.01 &&
      Math.abs(totalDaAba('Resultado') - LUCRO) < 0.01,
    `${baixado.suggestedFilename()} ${wb.worksheets.map((w) => w.name)} ${totalDaAba('Resultado')}`
  )

  // ── endereço direto ───────────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/lucratividade?aba=servicos`)
  await page.getByRole('region', { name: 'Tabela do mês a mês por serviço' }).waitFor()
  check(
    'o endereço com ?aba=servicos abre direto no mês a mês por serviço',
    (await page
      .getByRole('tab', { name: 'Mês a mês por serviço' })
      .getAttribute('aria-selected')) === 'true'
  )

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  await browser.close()
  desfazer()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
