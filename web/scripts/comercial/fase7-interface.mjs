// FASE 7 das demandas do InfraWork comercial (migração 0124), de ponta a ponta no web local contra o banco local,
// com um adm das fixtures do e2e-local e uma obra editável dele (sem aditivo aplicado).
//
// O que prova:
//   - Recursos › Importar planilha: a linha de mão de obra com salário mostra o preço calculado e "Pelo salário" na
//     prévia, e a importação grava o preço com a memória da conta;
//   - Aditivos › Incluir item novo: o campo "Código do órgão" grava no item e aparece na lista do aditivo;
//   - sem erro de página; axe sem achados na prévia da importação e na janela do item novo.
// Cria um recurso e um aditivo em rascunho só para o roteiro e apaga os dois no fim.
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele> node scripts/comercial/fase7-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const ExcelJS = require('exceljs')

const [S = 'capturas-comercial-fase7'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const URL_SB = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:55321'
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
if (!/127\.0\.0\.1|localhost/.test(URL_SB)) throw new Error('só contra o stack local')
if (!EMAIL || !OBRA) throw new Error('E2E_EMAIL (adm das fixtures) e E2E_OBRA_ID (obra dele) são obrigatórios')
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
const esperar = async (cond, ms = 10000) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((r) => setTimeout(r, 300))
  }
  return cond()
}

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
if (sql(`select count(*) from orcamento_aditivo where obra_id = '${OBRA}' and status = 'aplicado'`) !== '0')
  throw new Error('a obra precisa estar sem aditivo aplicado')
const SUF = Date.now().toString(36).slice(-4).toUpperCase()
const COD_MO = `MO-R7${SUF}`
const DESC_AD = `Aditivo do roteiro ${SUF}`

// planilha preenchida: uma linha de mão de obra pelo salário
const arquivo = `${S}/recursos-salario-${TEMA}.xlsx`
{
  // os cabeçalhos do modelo (RECURSOS_SPEC em src/lib/xlsx/templates/recursos.ts)
  const cab = [
    'Grupo',
    'Código',
    'Nome',
    'Unidade',
    'Preço unitário',
    'Observação',
    'Operador (código)',
    'Operadores por equipamento',
    'Salário (R$/mês)',
    'Horas normais por mês',
    'Horas extras a 50% por mês',
    'Horas extras a 100% por mês',
    'Encargos (%)'
  ]
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Recursos')
  ws.addRow(cab)
  const valores = {
    Grupo: 'Mão de obra',
    Código: COD_MO,
    Nome: `Pedreiro do roteiro ${SUF}`,
    Unidade: 'h',
    'Salário (R$/mês)': 2800,
    'Horas normais por mês': 220,
    'Horas extras a 50% por mês': 20,
    'Horas extras a 100% por mês': 8,
    'Encargos (%)': 85
  }
  ws.addRow(cab.map((h) => valores[h] ?? null))
  await wb.xlsx.writeFile(arquivo)
}

const desfazer = () => {
  sql(`delete from orcamento_aditivo where obra_id = '${OBRA}' and descricao = '${DESC_AD}'`)
  sql(
    `delete from recurso_preco where recurso_id in (select id from recurso where obra_id = '${OBRA}' and codigo = '${COD_MO}');
     delete from recurso where obra_id = '${OBRA}' and codigo = '${COD_MO}';`
  )
}

const browser = await chromium.launch()
try {
  const page = await (
    await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'pt-BR',
      timezoneId: 'America/Sao_Paulo'
    })
  ).newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.setDefaultTimeout(20000)
  const axe = async (nome) => {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    check(
      `axe sem achados: ${nome}`,
      r.violations.length === 0,
      r.violations
        .map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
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

  // ── Recursos: importar a planilha com o salário ─────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/recursos`)
  await page.getByRole('button', { name: 'Importar planilha' }).click()
  const dlg = page.getByRole('dialog', { name: 'Importar recursos' })
  await dlg.waitFor()
  await dlg.getByLabel('Arquivo preenchido (.xlsx)').setInputFiles(arquivo)
  const previa = dlg.getByRole('region', { name: 'Prévia das linhas do arquivo' })
  await previa.waitFor()
  const txtPrevia = (await previa.innerText()).replace(/\s+/g, ' ')
  check(
    'a prévia mostra o preço calculado pelo salário e a conta',
    txtPrevia.includes('25,2544') && txtPrevia.includes('R$ 2.800,00 · 85% de encargos'),
    txtPrevia.slice(0, 300)
  )
  await page.screenshot({ path: `${S}/importar-recursos-salario-${TEMA}.png` })
  await axe('prévia da importação de recursos')
  await dlg.getByRole('button', { name: /^Importar 1 linha válida/ }).click()
  await dlg.getByRole('button', { name: 'Fechar' }).last().waitFor()
  const gravado = () =>
    sql(
      `select p.custo_unitario, p.memoria->>'tipo', p.memoria->>'encargos_perc' from recurso r
         join recurso_preco p on p.recurso_id = r.id and p.is_vigente
        where r.obra_id = '${OBRA}' and r.codigo = '${COD_MO}'`
    )
  check(
    'a importação grava o preço com a memória do salário',
    await esperar(async () => gravado().startsWith('25.2544|salario|85')),
    gravado()
  )
  await dlg.getByRole('button', { name: 'Fechar' }).last().click()

  // ── Aditivos: item novo com o código do órgão ───────────────────────────────────────────────────────────────
  sql(
    `insert into orcamento_aditivo (obra_id, data, descricao) values ('${OBRA}', current_date, '${DESC_AD}')`
  )
  await page.goto(`${BASE}/orcamento/obra/aditivos`)
  await page.getByRole('button', { name: new RegExp(DESC_AD) }).first().click()
  await page.getByRole('button', { name: 'Incluir item novo' }).click()
  const novo = page.getByRole('dialog', { name: 'Incluir item novo' })
  await novo.waitFor()
  await novo.getByRole('textbox', { name: /^Código$|^Código \*/ }).first().fill('99.01')
  await novo.getByRole('textbox', { name: /Código do órgão/ }).fill('SICRO 4011276')
  await novo.getByRole('textbox', { name: /^Descrição/ }).fill('Item novo do roteiro')
  await novo.getByRole('textbox', { name: /^Unidade/ }).fill('un')
  await novo.getByRole('textbox', { name: /^Quantidade/ }).fill('2')
  await novo.getByRole('textbox', { name: /^Preço unitário/ }).fill('15')
  await page.screenshot({ path: `${S}/aditivo-item-novo-${TEMA}.png` })
  await axe('janela do item novo do aditivo')
  await novo.getByRole('button', { name: 'Incluir no aditivo' }).click()
  await novo.waitFor({ state: 'detached' })
  const item = sql(
    `select i.codigo, i.codigo_referencia from orcamento_aditivo_item i join orcamento_aditivo a on a.id = i.aditivo_id
      where a.obra_id = '${OBRA}' and a.descricao = '${DESC_AD}'`
  )
  check('o item novo grava o código do órgão', item === '99.01|SICRO 4011276', item)
  check(
    'a lista do aditivo mostra o código do órgão',
    (await page.getByText('código do órgão SICRO 4011276').count()) > 0
  )

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  desfazer()
  await browser.close()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
