// FASE 4 das demandas do InfraWork comercial (taxa com componentes sobre a venda ou sobre o custo, migração 0119),
// de ponta a ponta no web local contra o banco local, com um adm das fixtures do e2e-local e uma obra editável dele.
//
// O que prova:
//   - o diálogo de taxa nova vem com os impostos usuais, todos sobre a venda, e mostra os totais por base;
//   - trocar a base de um componente e incluir outro sobre o custo muda os totais;
//   - nome repetido na mesma base mostra o erro no próprio campo e não grava;
//   - a taxa gravada tem os componentes e os dois totais; a tabela mostra "Sobre a venda" e "Sobre o custo";
//   - fechar com alteração pergunta "Sair sem salvar?";
//   - a planilha orçamentária e a Lucratividade descontam as duas partes;
//   - sem erro de página; axe sem achados no diálogo e na tela de Taxas.
// Grava no banco local e apaga a taxa no fim.
//
//   (web local na 5174: VITE_SUPABASE_URL=http://127.0.0.1:55321 npx vite --port 5174)
//   E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele, sem taxa> node scripts/comercial/fase4-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-comercial-fase4'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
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
    {
      input: q,
      encoding: 'utf8'
    }
  ).trim()
const NOME = 'Taxa mista (roteiro)'
const apagar = () =>
  sql(`delete from encargos_sociais_regime where obra_id = '${OBRA}' and nome = '${NOME}'`)
const esperar = async (cond, ms = 8000) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((r) => setTimeout(r, 300))
  }
  return cond()
}

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
if (sql(`select count(*) from encargos_sociais_regime where obra_id = '${OBRA}'`) !== '0')
  throw new Error('a obra precisa começar sem taxa (a do roteiro vira a vigente)')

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
      r.violations.map((v) => `${v.id} (${v.nodes.length})`).join(', ')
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

  // ── taxa nova: os impostos usuais, todos sobre a venda ─────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/taxas`)
  await page.getByRole('button', { name: 'Nova taxa' }).first().click()
  const dlg = page.getByRole('dialog', { name: 'Nova taxa' })
  await dlg.waitFor()
  const totais = () => dlg.getByText(/^Sobre a venda/).innerText()
  check(
    'vem com 6 componentes',
    (await dlg.getByRole('button', { name: /^Remover / }).count()) === 6
  )
  check(
    'totais: 15,43% sobre a venda e nada sobre o custo',
    /15,43%[\s\S]*Sobre o custo\s*0,00%/.test(await totais()),
    await totais()
  )
  await page.screenshot({ path: `${S}/taxa-nova-${TEMA}.png` })
  await axe('diálogo de taxa nova')

  // ── CPRB passa ao custo e entra a administração central ────────────────────────────────────────────────────
  await dlg.getByLabel('Base de CPRB').selectOption('custo')
  await dlg.getByRole('button', { name: 'Componente', exact: true }).click()
  const nomes = dlg.locator('[data-nome-componente]')
  await nomes.last().fill('Administração central')
  await dlg.getByLabel('Percentual de Administração central').fill('2')
  await dlg.getByLabel('Base de Administração central').selectOption('custo')
  check(
    'totais por base depois das mudanças (10,93% da venda, 6,50% do custo)',
    /10,93%[\s\S]*Sobre o custo\s*6,50%/.test(await totais()),
    await totais()
  )

  // ── nome repetido na mesma base: erro no campo, nada gravado ───────────────────────────────────────────────
  await dlg.getByRole('button', { name: 'Componente', exact: true }).click()
  await nomes.last().fill('ISS')
  await dlg.getByRole('textbox', { name: 'Nome', exact: true }).fill(NOME)
  await dlg.getByRole('button', { name: 'Criar taxa' }).click()
  const erroRepetido = dlg.getByText('Repete o componente 1 sobre a venda.')
  await erroRepetido.waitFor()
  check(
    'nome repetido: erro no próprio campo, com o campo marcado',
    (await nomes.last().getAttribute('aria-invalid')) === 'true' &&
      sql(`select count(*) from encargos_sociais_regime where obra_id = '${OBRA}'`) === '0'
  )
  await page.screenshot({ path: `${S}/taxa-erro-campo-${TEMA}.png` })
  await dlg.getByRole('button', { name: 'Remover ISS' }).last().click()

  await dlg.getByRole('button', { name: 'Criar taxa' }).click()
  await dlg.waitFor({ state: 'detached' })
  const gravada = sql(
    `select jsonb_array_length(componentes), total_perc_calc, total_custo_perc_calc from encargos_sociais_regime where obra_id = '${OBRA}' and nome = '${NOME}'`
  )
  check(
    'a taxa gravada tem 7 componentes, 10,93% da venda e 6,50% do custo',
    gravada === '7|0.1093|0.0650',
    gravada
  )

  const linha = page.getByRole('row').filter({ hasText: NOME })
  await linha.waitFor()
  const textoLinha = await linha.innerText()
  check(
    'a tabela mostra os componentes e as duas colunas de total',
    /Administração central 2,00% \(custo\)/.test(textoLinha) &&
      /10,93%/.test(textoLinha) &&
      /6,50%/.test(textoLinha),
    textoLinha.replace(/\s+/g, ' ')
  )
  const rodape = page.getByRole('region', { name: 'Resultado com a taxa em vigor' })
  check(
    'o rodapé mostra a taxa em vigor com as duas partes',
    /10,93% da venda \+ 6,50% do custo/.test(await rodape.innerText().catch(() => '')),
    (await rodape.innerText().catch(() => '(sem rodapé)')).replace(/\s+/g, ' ')
  )
  await page.screenshot({ path: `${S}/taxas-tabela-${TEMA}.png` })
  await axe('tela de Taxas')

  // ── editar e fechar com alteração: pergunta antes ──────────────────────────────────────────────────────────
  await page.getByRole('button', { name: `Editar a taxa ${NOME}` }).click()
  const ed = page.getByRole('dialog', { name: 'Editar taxa' })
  await ed.waitFor()
  check(
    'o editar abre com os 7 componentes',
    (await ed.getByRole('button', { name: /^Remover / }).count()) === 7
  )
  await ed.getByLabel('Percentual de ISS').fill('4')
  await page.keyboard.press('Escape')
  const pergunta = page
    .getByRole('alertdialog')
    .or(page.getByRole('dialog', { name: 'Sair sem salvar?' }))
  check(
    'fechar com alteração pergunta "Sair sem salvar?"',
    await esperar(async () => (await pergunta.count()) > 0, 4000)
  )
  await page.getByRole('button', { name: 'Sair sem salvar' }).click()
  await ed.waitFor({ state: 'detached' })
  check(
    'sair sem salvar não muda a taxa',
    sql(
      `select total_perc_calc from encargos_sociais_regime where obra_id = '${OBRA}' and nome = '${NOME}'`
    ) === '0.1093'
  )

  // ── planilha e Lucratividade descontam as duas partes ──────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/plan-orc`)
  const rodapePlanilha = page.getByText(`Taxa ${NOME}:`)
  await rodapePlanilha.waitFor()
  check(
    'rodapé da planilha: a taxa com a parte da venda e a do custo',
    /10,93% da venda \+ 6,50% do custo/.test(await rodapePlanilha.innerText()),
    await rodapePlanilha.innerText()
  )
  await page.goto(`${BASE}/orcamento/obra/lucratividade`)
  const cartao = page.getByRole('region', { name: 'Resumo da lucratividade' })
  await cartao.waitFor()
  const [venda, custo, impostos] = sql(
    `select venda_total, custo_direto_calc, impostos from vw_orcamento_consolidado where obra_id = '${OBRA}'`
  )
    .split('|')
    .map(Number)
  check(
    'Lucratividade: taxas = venda × 10,93% + custo × 6,50%',
    Math.abs(impostos - (venda * 0.1093 + custo * 0.065)) <= 0.01 &&
      /6,50% do custo/.test(await cartao.innerText()),
    `${impostos} · ${(await cartao.innerText()).replace(/\s+/g, ' ').slice(0, 200)}`
  )
  await page.screenshot({ path: `${S}/lucratividade-taxas-${TEMA}.png` })

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  apagar()
  await browser.close()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
