// FASE 5 das demandas do InfraWork comercial (cronograma e parâmetros do serviço, migração 0120), de ponta a ponta
// no web local contra o banco local, com um adm das fixtures do e2e-local e uma obra editável dele (2 serviços na
// mesma unidade, sem plano em edição).
//
// O que prova:
//   - a Parametrização tem as colunas "Fator de chuva" e "% a medir"; desmarcar e digitar gravam no banco;
//     % fora de 0 a 100 avisa e volta ao valor anterior;
//   - Calendários › Fatores mensais lista os serviços em que o fator não vale, com o link para a Parametrização;
//   - no cronograma, a janela da tarefa tem "Trocar serviço…"; a troca grava o serviço novo e mantém a quantidade;
//   - sem erro de página; axe sem achados na Parametrização e na janela de troca.
// Cria um plano e uma tarefa só para o roteiro e desfaz tudo no fim (plano, tarefa e parâmetros).
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   VITE_SUPABASE_ANON_KEY=… E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele> \
//     node scripts/comercial/fase5-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const { createClient } = require('@supabase/supabase-js')

const [S = 'capturas-comercial-fase5'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const URL_SB = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:55321'
const ANON = process.env.VITE_SUPABASE_ANON_KEY
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
if (!/127\.0\.0\.1|localhost/.test(URL_SB)) throw new Error('só contra o stack local')
if (!EMAIL || !OBRA || !ANON)
  throw new Error('E2E_EMAIL (adm das fixtures), E2E_OBRA_ID (obra dele) e VITE_SUPABASE_ANON_KEY são obrigatórios')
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
const esperar = async (cond, ms = 8000) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((r) => setTimeout(r, 300))
  }
  return cond()
}

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
const servicos = sql(
  `select id, codigo, unidade_referencia from item_orcamentario where obra_id = '${OBRA}' and tipo = 'servico_grupo'
     and servico_id is not null and indireto_id is null order by codigo`
)
  .split('\n')
  .filter(Boolean)
  .map((l) => {
    const [id, codigo, unidade] = l.split('|')
    return { id, codigo, unidade }
  })
const [s1, s2] = servicos
if (!s1 || !s2 || s1.unidade !== s2.unidade) throw new Error('a obra precisa de 2 serviços com composição na mesma unidade')
if (sql(`select count(*) from planejamento where obra_id = '${OBRA}' and not is_baseline`) !== '0')
  throw new Error('a obra precisa começar sem plano em edição')
const paramAntes = sql(
  `select item_orcamentario_id, medicao_perc, sofre_fator_mes from servico_parametro where item_orcamentario_id in ('${s1.id}', '${s2.id}')`
)
const param = (id) => sql(`select medicao_perc, sofre_fator_mes from servico_parametro where item_orcamentario_id = '${id}'`)

// plano e tarefa do roteiro, pela sessão do adm
const sb = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
{
  const { error } = await sb.auth.signInWithPassword({ email: EMAIL, password: SENHA })
  if (error) throw new Error(error.message)
}
const hoje = new Date().toISOString().slice(0, 10)
const { data: planoNovo, error: ePlano } = await sb
  .from('planejamento')
  .insert({ obra_id: OBRA, nome: 'Plano do roteiro (fase 5)', data_referencia_inicio: hoje })
  .select('id')
if (ePlano) throw new Error(ePlano.message)
const PLANO = planoNovo[0].id
const NOME_TAREFA = 'Troca (roteiro)'
const { data: TAREFA, error: eTarefa } = await sb.rpc('planejamento_tarefa_criar', {
  _planejamento_id: PLANO,
  _campos: { item_orcamentario_id: s1.id, quantidade: 100, nome_custom: NOME_TAREFA }
})
if (eTarefa) throw new Error(eTarefa.message)

const desfazer = () => {
  sql(`delete from planejamento where id = '${PLANO}'`)
  // os parâmetros voltam aos valores de antes; a linha que o roteiro criou sai
  const antes = new Map(
    paramAntes
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [id, med, fator] = l.split('|')
        return [id, { med, fator: fator === 't' }]
      })
  )
  for (const id of [s1.id, s2.id]) {
    const a = antes.get(id)
    sql(
      a
        ? `update servico_parametro set medicao_perc = ${a.med}, sofre_fator_mes = ${a.fator} where item_orcamentario_id = '${id}'`
        : `delete from servico_parametro where item_orcamentario_id = '${id}'`
    )
  }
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
      r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`).join(', ')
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

  // ── Parametrização: fator de chuva e % a medir ─────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/planejamento/parametrizacao`)
  const marca2 = page.getByRole('checkbox', { name: `Fator de chuva vale para o serviço ${s2.codigo}` })
  await marca2.waitFor()
  check(
    'colunas "Fator de chuva" e "% a medir" na Parametrização',
    (await page.getByRole('columnheader', { name: /Fator de chuva/ }).count()) > 0 &&
      (await page.getByRole('columnheader', { name: /% a medir/ }).count()) > 0
  )
  await marca2.click()
  check(
    'desmarcar o fator de chuva grava no banco',
    await esperar(async () => param(s2.id).endsWith('|f')),
    param(s2.id)
  )
  const perc1 = page.getByRole('textbox', { name: `Percentual a medir do serviço ${s1.codigo}` })
  await perc1.fill('80')
  await perc1.press('Tab')
  check('o % a medir grava no banco (80)', await esperar(async () => param(s1.id).startsWith('80.00|')), param(s1.id))
  await perc1.fill('150')
  await perc1.press('Tab')
  const aviso = page.getByText('O % a medir vai de 0 a 100.')
  check(
    '% acima de 100 avisa e volta ao valor anterior',
    (await esperar(async () => (await aviso.count()) > 0, 4000)) &&
      /^80/.test(await perc1.inputValue()) &&
      param(s1.id).startsWith('80.00|'),
    `${await perc1.inputValue()} · ${param(s1.id)}`
  )
  await page.waitForTimeout(600) // o aviso termina de entrar antes da captura e do axe
  await page.screenshot({ path: `${S}/parametrizacao-fator-medir-${TEMA}.png` })
  await axe('Parametrização com as colunas novas')

  // ── Calendários: quais serviços ficam fora do fator ────────────────────────────────────────────────────────
  await page.goto(`${BASE}/planejamento/calendario`)
  await page.getByText(/^Fatores mensais/).first().click()
  const fora = page.getByText(/Não valem para 1 serviço/)
  await fora.waitFor()
  const textoFora = (await fora.locator('xpath=..').innerText()).replace(/\s+/g, ' ')
  check(
    'Fatores mensais lista o serviço em que o fator não vale, com o link para a Parametrização',
    textoFora.includes(s2.codigo) &&
      (await page.getByRole('link', { name: /Escolher em Parametrização/ }).count()) > 0,
    textoFora
  )
  await page.screenshot({ path: `${S}/calendario-fatores-fora-${TEMA}.png` })

  // ── cronograma: trocar o serviço da tarefa ─────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/planejamento/cronograma`)
  const linha = page.locator('[data-linha]').filter({ hasText: NOME_TAREFA }).first()
  await linha.waitFor()
  await linha.click({ button: 'right' })
  await page.getByText('Propriedades…').first().click()
  const tarefaDlg = page.getByRole('dialog').filter({ hasText: NOME_TAREFA }).first()
  await tarefaDlg.getByRole('button', { name: 'Trocar serviço…' }).click()
  const troca = page.getByRole('dialog', { name: /^Trocar serviço/ })
  await troca.waitFor()
  await troca.getByRole('button', { name: /^Serviço novo(:|$)/ }).click()
  await page.getByRole('combobox', { name: 'Buscar: Serviço novo' }).fill(s2.codigo)
  await page.getByRole('option', { name: new RegExp(s2.codigo) }).first().click()
  await page.screenshot({ path: `${S}/trocar-servico-${TEMA}.png` })
  await axe('janela de troca do serviço')
  await troca.getByRole('button', { name: 'Trocar serviço', exact: true }).click()
  await troca.waitFor({ state: 'detached' })
  const gravada = sql(`select item_orcamentario_id, quantidade_alocada from planejamento_tarefa where id = '${TAREFA}'`)
  const [itemGravado, qtdGravada] = gravada.split('|')
  check(
    'a troca grava o serviço novo e mantém a quantidade',
    itemGravado === s2.id && Number(qtdGravada) === 100,
    gravada
  )

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  desfazer()
  await browser.close()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
