// FASE 3 das demandas do InfraWork comercial (ordem única dos serviços, migração 0118), de ponta a ponta no web
// local contra o banco local, com um adm das fixtures do e2e-local e uma obra dele com serviços (pode estar travada).
//
// O que prova:
//   - o painel Serviços da planilha orçamentária mostra a ordem da EAP e a lista segue a ordem gravada no banco;
//   - a alça com as setas muda a ordem (vale com a planilha travada) e a obra passa à ordem manual;
//   - arrastar pela alça também muda a ordem;
//   - "Ordem da EAP" volta ao padrão;
//   - o menu do plano no cronograma tem "Ordenar pela ordem dos serviços";
//   - sem erro de página; axe sem achados na planilha com o painel.
// Grava no banco local e desfaz no fim (a obra volta à ordem da EAP).
//
//   (web local na 5174: VITE_SUPABASE_URL=http://127.0.0.1:55321 npx vite --port 5174)
//   E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele> node scripts/comercial/fase3-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-comercial-fase3'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
if (!EMAIL || !OBRA) throw new Error('E2E_EMAIL (adm das fixtures) e E2E_OBRA_ID (obra dele) são obrigatórios')
mkdirSync(S, { recursive: true })

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const sql = (q) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-F', '|'], {
    input: q,
    encoding: 'utf8'
  }).trim()
const lista = (q) => sql(q).split('\n').filter(Boolean)
const ordemNoBanco = () =>
  lista(`select codigo from item_orcamentario where obra_id = '${OBRA}' and tipo = 'servico_grupo' order by ordem, codigo`)
const manual = () => sql(`select servicos_ordem_manual from obras where id = '${OBRA}'`) === 't'
const esperar = async (cond, ms = 8000) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (cond()) return true
    await new Promise((r) => setTimeout(r, 300))
  }
  return cond()
}

const esperarTela = async (cond, ms = 8000) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((r) => setTimeout(r, 400))
  }
  return cond()
}

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
const eapInicial = ordemNoBanco()
if (eapInicial.length < 3) throw new Error('a obra precisa de ao menos 3 serviços')
if (manual()) throw new Error('a obra precisa começar na ordem da EAP')

const browser = await chromium.launch()
let page = null
try {
  page = await (
    await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  ).newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.setDefaultTimeout(20000)
  const axe = async (nome) => {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    check(`axe sem achados: ${nome}`, r.violations.length === 0, r.violations.map((v) => `${v.id} (${v.nodes.length})`).join(', '))
  }
  await page.goto(BASE)
  await page.locator('input[type="email"]').fill(EMAIL)
  await page.locator('input[type="password"]').fill(SENHA)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !document.querySelector('input[type="password"]'), null, { timeout: 30000 })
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

  // ── painel Serviços: a ordem da EAP ───────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/plan-orc`)
  const painel = page.getByRole('complementary', { name: 'Serviços' })
  await painel.waitFor()
  const alcas = painel.getByRole('button', { name: /^Mover / })
  await alcas.first().waitFor()
  const naTela = async () =>
    (await alcas.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))).map(
      (t) => t.replace(/^Mover /, '').split(' ')[0]
    )
  check('o painel diz que segue a ordem da EAP', (await painel.getByText('Ordem da EAP', { exact: true }).count()) === 1)
  check('a lista do painel segue a ordem gravada', (await naTela()).join(' ') === eapInicial.join(' '), (await naTela()).join(' '))
  await page.screenshot({ path: `${S}/servicos-ordem-eap-${TEMA}.png` })
  await axe('planilha com o painel de serviços')

  // ── setas na alça: o primeiro desce uma posição (com a planilha travada também) ───────────────────────────
  await alcas.first().focus()
  await page.keyboard.press('ArrowDown')
  const esperado1 = [eapInicial[1], eapInicial[0], ...eapInicial.slice(2)]
  check('a seta muda a ordem na tela na hora', (await naTela()).join(' ') === esperado1.join(' '), (await naTela()).join(' '))
  const gravou = await esperar(() => ordemNoBanco().join(' ') === esperado1.join(' '))
  check('a ordem das setas é gravada e a obra passa à ordem manual', gravou && manual(), ordemNoBanco().join(' '))
  const anuncio = await page.getByRole('status').filter({ hasText: 'na posição' }).first().innerText().catch(() => '')
  check('o leitor de tela ouve a nova posição', /na posição 2 de/.test(anuncio), anuncio)
  const voltar = painel.getByRole('button', { name: 'Ordem da EAP' })
  await voltar.waitFor()
  await page.screenshot({ path: `${S}/servicos-ordem-manual-${TEMA}.png` })

  // ── arrastar: o último vai para o topo ─────────────────────────────────────────────────────────────────────
  const antesArrasto = await naTela()
  const linhas = painel.locator('div[tabindex="0"]')
  await alcas.last().dragTo(linhas.first(), { targetPosition: { x: 40, y: 3 } })
  const esperado2 = [antesArrasto.at(-1), ...antesArrasto.slice(0, -1)]
  const arrastou = await esperar(() => ordemNoBanco().join(' ') === esperado2.join(' '))
  check('arrastar pela alça muda a ordem', arrastou, ordemNoBanco().join(' '))

  // ── voltar à EAP ───────────────────────────────────────────────────────────────────────────────────────────
  await voltar.click()
  const voltou = await esperar(() => !manual() && ordemNoBanco().join(' ') === eapInicial.join(' '))
  check('"Ordem da EAP" volta ao padrão', voltou, ordemNoBanco().join(' '))
  await page.waitForTimeout(800)
  check('a tela volta à ordem da EAP', (await naTela()).join(' ') === eapInicial.join(' '), (await naTela()).join(' '))

  // ── cronograma: o comando no menu do plano ────────────────────────────────────────────────────────────────
  const nomePlano = sql(
    `select nome from planejamento where obra_id = '${OBRA}' order by vigente desc, is_baseline, created_at desc limit 1`
  )
  if (nomePlano) {
    await page.goto(`${BASE}/planejamento/cronograma`)
    // a linha do plano no topo da grade (o seletor de plano, no cabeçalho, também tem o nome)
    const nomes = page.getByText(nomePlano, { exact: true })
    await esperarTela(async () => (await nomes.count()) >= 2, 40000)
    await nomes.last().click({ button: 'right' })
    const item = page.getByRole('menuitem', { name: 'Ordenar pela ordem dos serviços' })
    check('o menu do plano tem "Ordenar pela ordem dos serviços"', (await item.count()) === 1)
    await page.screenshot({ path: `${S}/cronograma-menu-ordenar-${TEMA}.png` })
    await page.keyboard.press('Escape')
  }
  check('sem erro de página', erros.length === 0, erros.join(' | '))
} catch (e) {
  falhas++
  console.log(`✗ roteiro parou: ${String(e).slice(0, 400)}`)
  if (page) await page.screenshot({ path: `${S}/erro.png` }).catch(() => {})
} finally {
  await browser.close()
  // desfaz: a obra volta à ordem da EAP
  sql(`update obras set servicos_ordem_manual = false where id = '${OBRA}';
       select public.servicos_ordem_recalcular('${OBRA}');`)
  check('desfeito no fim: obra na ordem da EAP', !manual() && ordemNoBanco().join(' ') === eapInicial.join(' '))
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
