// Ordem das composições escolhida à mão (migração 0125) e o "Dividir em partes" digitando o que fica, de ponta a
// ponta no web local contra o banco local, com um adm das fixtures do e2e-local e uma obra editável dele (ao menos 2
// composições, sem plano em edição).
//
// O que prova:
//   - Composições tem a alça ⋮⋮ em cada linha; a seta para cima leva a composição uma posição acima, grava a ordem
//     manual e a lista mostra a ordem nova; arrastar pela alça também muda a ordem;
//   - com a ordem manual aparece "Ordem dos serviços", que volta ao automático;
//   - Dividir em partes: digito o que fica na tarefa e a última parte recebe o resto; "Adicionar parte" divide o resto
//     entre a parte que era a última e a nova; dividir grava o que fica na tarefa e o resto na parte nova;
//   - sem erro de página; axe sem achados em Composições e no diálogo.
// Cria um plano e uma tarefa só para o roteiro e desfaz tudo no fim (plano, tarefas e a ordem das composições).
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   VITE_SUPABASE_ANON_KEY=… E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele> \
//     node scripts/comercial/fase8-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const { createClient } = require('@supabase/supabase-js')

const [S = 'capturas-comercial-fase8'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const URL_SB = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:55321'
const ANON = process.env.VITE_SUPABASE_ANON_KEY
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
if (!/127\.0\.0\.1|localhost/.test(URL_SB)) throw new Error('só contra o stack local')
if (!EMAIL || !OBRA || !ANON)
  throw new Error(
    'E2E_EMAIL (adm das fixtures), E2E_OBRA_ID (obra dele) e VITE_SUPABASE_ANON_KEY são obrigatórios'
  )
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
const [s1] = sql(
  `select id from item_orcamentario where obra_id = '${OBRA}' and tipo = 'servico_grupo'
     and servico_id is not null and indireto_id is null order by codigo limit 1`
).split('\n')
if (!s1) throw new Error('a obra precisa de um serviço com composição')
if (Number(sql(`select count(*) from cpu where obra_id = '${OBRA}' and is_vigente`)) < 2)
  throw new Error('a obra precisa de ao menos 2 composições')
if (sql(`select count(*) from planejamento where obra_id = '${OBRA}' and not is_baseline`) !== '0')
  throw new Error('a obra precisa começar sem plano em edição')
const ordemAntes = sql(`select id, ordem from servico where obra_id = '${OBRA}'`)
const manualAntes = sql(`select composicoes_ordem_manual from obras where id = '${OBRA}'`)
const manual = () => sql(`select composicoes_ordem_manual from obras where id = '${OBRA}'`) === 't'

// plano e tarefa do roteiro, pela sessão do adm
const sb = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
{
  const { error } = await sb.auth.signInWithPassword({ email: EMAIL, password: SENHA })
  if (error) throw new Error(error.message)
}
const hoje = new Date().toISOString().slice(0, 10)
const { data: planoNovo, error: ePlano } = await sb
  .from('planejamento')
  .insert({
    obra_id: OBRA,
    nome: 'Plano do roteiro (ordem e partes)',
    data_referencia_inicio: hoje
  })
  .select('id')
if (ePlano) throw new Error(ePlano.message)
const PLANO = planoNovo[0].id
const NOME_TAREFA = 'Partes (roteiro)'
const { data: TAREFA, error: eTarefa } = await sb.rpc('planejamento_tarefa_criar', {
  _planejamento_id: PLANO,
  _campos: { item_orcamentario_id: s1, quantidade: 100, nome_custom: NOME_TAREFA }
})
if (eTarefa) throw new Error(eTarefa.message)

const desfazer = () => {
  sql(`delete from planejamento where id = '${PLANO}'`)
  for (const l of ordemAntes.split('\n').filter(Boolean)) {
    const [id, ordem] = l.split('|')
    sql(`update servico set ordem = ${ordem} where id = '${id}'`)
  }
  sql(`update obras set composicoes_ordem_manual = ${manualAntes === 't'} where id = '${OBRA}'`)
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

  // ── Composições: a alça muda a ordem ──────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/composicoes`)
  const alcas = page.getByRole('button', { name: /^Mover .*: use as setas/ })
  await alcas.nth(1).waitFor()
  const nomeDe = async (i) =>
    ((await alcas.nth(i).getAttribute('aria-label')) ?? '').replace(
      /^Mover (.*): use as setas.*/,
      '$1'
    )
  const primeiraLinha = async () =>
    (await page.locator('tbody tr').first().innerText()).replace(/\s+/g, ' ')
  const segunda = await nomeDe(1)
  check(
    'cada composição tem a alça de ordem e a lista começa na ordem dos serviços',
    (await alcas.count()) >= 2 &&
      !manual() &&
      (await page.getByText('Ordem dos serviços', { exact: true }).count()) > 0,
    segunda
  )
  await alcas.nth(1).focus()
  await page.keyboard.press('ArrowUp')
  check(
    'a seta para cima grava a ordem manual',
    await esperar(async () => manual()),
    sql(`select composicoes_ordem_manual from obras where id = '${OBRA}'`)
  )
  const codSegunda = segunda.split(' ')[0]
  check(
    'a lista mostra a composição uma posição acima',
    await esperar(async () => (await primeiraLinha()).includes(codSegunda)),
    await primeiraLinha()
  )
  const voltar = page.getByRole('button', { name: 'Ordem dos serviços' })
  check('com a ordem manual aparece "Ordem dos serviços"', (await voltar.count()) > 0)
  await page.screenshot({ path: `${S}/composicoes-ordem-${TEMA}.png` })
  await axe('Composições com a alça de ordem')

  // arrastar a última para o topo
  const n = await alcas.count()
  const ultimaNome = await nomeDe(n - 1)
  const box = await page.locator('tbody tr').first().boundingBox()
  await alcas.nth(n - 1).hover()
  await page.mouse.down()
  await page.mouse.move(box.x + 40, box.y + 3, { steps: 8 })
  await page.mouse.up()
  const arrastou = await esperar(async () =>
    (await primeiraLinha()).includes(ultimaNome.split(' ')[0])
  )
  if (!arrastou) {
    // o arrastar nativo do navegador nem sempre sai pelo mouse simulado: tenta pelo dragTo
    await alcas.nth(n - 1).dragTo(page.locator('tbody tr').first(), {
      targetPosition: { x: 40, y: 3 }
    })
  }
  check(
    'arrastar pela alça leva a composição para o topo',
    await esperar(async () => (await primeiraLinha()).includes(ultimaNome.split(' ')[0])),
    await primeiraLinha()
  )

  await voltar.click()
  check('"Ordem dos serviços" volta ao automático', await esperar(async () => !manual()))

  // ── Dividir em partes digitando o que fica ────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/planejamento/cronograma`)
  const linha = page.locator('[data-linha]').filter({ hasText: NOME_TAREFA }).first()
  await linha.waitFor()
  await linha.click({ button: 'right' })
  await page.getByText('Dividir em partes…').filter({ visible: true }).first().click()
  const dlg = page.getByRole('dialog', { name: /^Dividir em partes/ })
  await dlg.waitFor()
  const fica = dlg.getByRole('textbox', { name: 'Quantidade que fica nesta tarefa' })
  const ultimaParte = async () =>
    (await dlg.locator('tbody tr').last().innerText()).replace(/\s+/g, ' ')
  check(
    'o diálogo abre com o que fica preenchido (metade)',
    /^50$/.test(await fica.inputValue()),
    await fica.inputValue()
  )
  await fica.fill('30')
  check(
    'digito o que fica (30) e a última parte recebe o resto (70)',
    await esperar(async () => /recebe o que sobrar 70\b/.test(await ultimaParte()), 4000),
    await ultimaParte()
  )
  await dlg.getByRole('button', { name: 'Adicionar parte' }).click()
  const parte2 = dlg.getByRole('textbox', { name: 'Quantidade da parte 2' })
  check(
    '"Adicionar parte" divide o resto entre a parte que era a última e a nova',
    (await parte2.inputValue()) === '35' &&
      /3 · Parte nova recebe o que sobrar 35\b/.test(await ultimaParte()),
    `${await parte2.inputValue()} · ${await ultimaParte()}`
  )
  await page.screenshot({ path: `${S}/dividir-partes-fica-${TEMA}.png` })
  await axe('Dividir em partes com o que fica')
  await dlg.getByRole('button', { name: 'Tirar a parte 3' }).click()
  check(
    'tirar a última parte devolve o resto à parte de cima',
    await esperar(
      async () => /2 · Parte nova recebe o que sobrar 70\b/.test(await ultimaParte()),
      4000
    ),
    await ultimaParte()
  )
  await dlg.getByRole('button', { name: 'Dividir', exact: true }).click()
  await dlg.waitFor({ state: 'detached' })
  const tarefas = sql(
    `select id, quantidade_alocada from planejamento_tarefa where planejamento_id = '${PLANO}'
       and item_orcamentario_id = '${s1}' order by created_at`
  )
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('|'))
  const original = tarefas.find(([id]) => id === TAREFA)
  const nova = tarefas.find(([id]) => id !== TAREFA)
  check(
    'dividir grava o que fica na tarefa (30) e o resto na parte nova (70)',
    tarefas.length === 2 && Number(original?.[1]) === 30 && Number(nova?.[1]) === 70,
    JSON.stringify(tarefas)
  )

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  desfazer()
  await browser.close()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
