// FASE 1 das demandas do InfraWork comercial (interface, sem banco), de ponta a ponta no web local contra o banco
// local, com um adm das fixtures do e2e-local e uma obra dele (a planilha e a composição que o e2e-local deixa).
//
// O que prova:
//   - soma dos itens marcados na planilha orçamentária: venda, custo e quantidade; unidades diferentes não somam a
//     quantidade; a etapa marcada não conta de novo o que está dentro dela;
//   - busca sem acento e com várias palavras: no painel de serviços e na lista de recurso da composição;
//   - aviso de alteração não salva: navegar pelo menu (fica ou sai), voltar do navegador (a URL volta), recarregar
//     (o navegador pergunta) e sair da conta (fica logado ao continuar editando);
//   - sem erro de página; axe sem achados na planilha com itens marcados e no editor com a lista aberta.
// Não grava nada: a composição alterada é descartada.
//
//   (web local na 5174: VITE_SUPABASE_URL=http://127.0.0.1:55321 npx vite --port 5174)
//   E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele> node scripts/comercial/fase1-interface.mjs [pasta das capturas]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-comercial-fase1'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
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

const obra = sql(`select empresa_id || '|' || codigo from obras where id = '${OBRA}'`).split('|')
const EMPRESA = obra[0]
const receitas = sql(
  `select codigo || '|' || unidade || '|' || venda_total_calc || '|' || custo_total_calc || '|' || quantidade
     from item_orcamentario where obra_id = '${OBRA}' and tipo = 'receita' order by codigo`
)
  .split('\n')
  .map((l) => {
    const [codigo, unidade, venda, custo, qtd] = l.split('|')
    return { codigo, unidade, venda: Number(venda), custo: Number(custo), qtd: Number(qtd) }
  })
const cpu = sql(`select id from cpu where obra_id = '${OBRA}' and is_vigente order by created_at limit 1`)
if (receitas.length < 2 || !cpu) throw new Error('a obra precisa de duas receitas e de uma composição')
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/[\u00a0\u202f]/g, ' ')
const num2 = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const limpo = (t) => t.replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()

const browser = await chromium.launch()
let page = null
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  page = await ctx.newPage()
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
    ([empresa, obra]) => {
      const auth = Object.keys(localStorage).find((k) => k.endsWith('.auth.v1'))
      const prefixo = auth.slice(0, -'.auth.v1'.length)
      localStorage.setItem(`${prefixo}.scope.empresaId`, empresa)
      localStorage.setItem(`${prefixo}.scope.obraId`, obra)
      localStorage.setItem('infrawork.ui.theme', 'light')
    },
    [EMPRESA, OBRA]
  )

  // ── 3. soma dos itens marcados ─────────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/plan-orc`)
  const [a, b] = receitas.filter((r) => r.unidade !== receitas[0].unidade).length
    ? [receitas[0], receitas.find((r) => r.unidade !== receitas[0].unidade)]
    : [receitas[0], receitas[1]]
  await page.getByRole('checkbox', { name: `Selecionar ${a.codigo}`, exact: true }).click()
  const faixa = page.locator('dl').filter({ hasText: 'Venda' }).first()
  await faixa.waitFor()
  let texto = limpo(await faixa.innerText())
  check('um item marcado: venda, custo e quantidade com a unidade', texto.includes(brl(a.venda)) && texto.includes(brl(a.custo)) && texto.includes(`${num2(a.qtd)} ${a.unidade}`), texto)
  await page.getByRole('checkbox', { name: `Selecionar ${b.codigo}`, exact: true }).click()
  texto = limpo(await faixa.innerText())
  if (a.unidade !== b.unidade)
    check('dois itens de unidades diferentes: somam venda e custo, quantidade fica —', texto.includes(brl(a.venda + b.venda)) && texto.includes(brl(a.custo + b.custo)) && /Quantidade\s*—/.test(texto), texto)
  else
    check('dois itens da mesma unidade: somam venda, custo e quantidade', texto.includes(brl(a.venda + b.venda)) && texto.includes(brl(a.custo + b.custo)) && texto.includes(`${num2(a.qtd + b.qtd)} ${a.unidade}`), texto)
  await page.screenshot({ path: `${S}/planilha-marcados.png` })
  await axe('planilha com itens marcados')
  // a etapa do primeiro item marca o grupo e não soma em dobro
  const etapa = a.codigo.split('.').slice(0, -1).join('.')
  const doGrupo = receitas.filter((r) => r.codigo.startsWith(`${etapa}.`))
  await page.getByRole('button', { name: 'Desmarcar' }).click()
  await page.getByRole('checkbox', { name: `Selecionar o grupo ${etapa}`, exact: true }).click()
  texto = limpo(await faixa.innerText())
  check('a etapa marcada soma cada receita do grupo uma vez', texto.includes(brl(doGrupo.reduce((s, r) => s + r.venda, 0))), texto)
  await page.getByRole('button', { name: 'Desmarcar' }).click()

  // ── 11. busca sem acento e com várias palavras ─────────────────────────────────────────────────────────────
  const servicos = sql(`select codigo || '|' || nome from servico where obra_id = '${OBRA}' and unidade is not null order by codigo`)
    .split('\n')
    .map((l) => l.split('|'))
  const [codServ, nomeServ] = servicos[0]
  const palavra = nomeServ.split(/\s+/).find((p) => p.length > 3) ?? nomeServ
  const semAcento = palavra.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  await page.goto(`${BASE}/orcamento/composicoes`)
  const busca = page.getByRole('textbox', { name: 'Buscar composição' })
  await busca.fill(`${semAcento} ${codServ}`)
  await page.waitForTimeout(300)
  const linhasTabela = page.locator('tbody tr')
  check('tabela de composições acha pelo nome sem acento + código, em qualquer ordem', (await linhasTabela.count()) >= 1 && limpo(await linhasTabela.first().innerText()).includes(nomeServ), `"${semAcento} ${codServ}"`)
  await busca.fill(`${semAcento} palavra-que-nao-existe`)
  await page.waitForTimeout(300)
  check('palavra que não está na linha tira a linha', !limpo(await page.locator('tbody').innerText()).includes(nomeServ))
  await busca.fill('')

  // ── 10. aviso de alteração não salva ───────────────────────────────────────────────────────────────────────
  // abre o editor pela lista (navegação dentro do app, para o Voltar do navegador ficar no mesmo documento)
  await busca.fill(codServ)
  await page.waitForTimeout(300)
  await page.locator('tbody tr').first().click()
  await page.waitForURL(new RegExp(`/orcamento/composicoes/${cpu}`))
  const prod = page.locator('#c-prod')
  await prod.waitFor()
  // a lista de recurso: abre, busca sem acento e fecha sem escolher
  const listaRecurso = page.getByRole('button', { name: /^Recurso \(/ }).first()
  if (await listaRecurso.count()) {
    await listaRecurso.click()
    const caixa = page.getByRole('combobox', { name: /^Buscar: Recurso/ })
    const nomes = await page.getByRole('option').allInnerTexts()
    const alvo = nomes.map((n) => limpo(n)).find((n) => /[a-zà-ú]{4}/i.test(n)) ?? ''
    const termo = (alvo.match(/[A-Za-zÀ-ú]{4,}/)?.[0] ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    await caixa.fill(termo)
    const achadas = (await page.getByRole('option').allInnerTexts()).map(limpo)
    check('lista de recurso acha sem acento', achadas.some((n) => n.includes(alvo.split(' ').slice(-1)[0] ?? '')), `"${termo}" → ${achadas.length} opção(ões)`)
    await page.screenshot({ path: `${S}/composicao-lista-recurso.png` })
    await axe('editor com a lista de recurso aberta')
    await caixa.press('Escape')
  } else check('a composição tem linha de recurso', false)

  const original = await prod.inputValue()
  await prod.fill('123,45')
  await page.getByText('Alterações não salvas').first().waitFor()
  const pergunta = page.getByRole('dialog').filter({ hasText: 'Sair sem salvar?' })

  // navegar pelo menu do módulo: continuar editando fica; sair sem salvar sai
  await page.getByRole('link', { name: 'Planilha orçamentária' }).first().click()
  await pergunta.waitFor()
  check('menu com alteração por salvar pergunta', limpo(await pergunta.innerText()).includes('a composição'))
  await page.waitForTimeout(400) // a animação de entrada do diálogo
  await page.screenshot({ path: `${S}/aviso-sair.png` })
  await axe('pergunta de sair sem salvar')
  await pergunta.getByRole('button', { name: 'Continuar editando' }).click()
  await page.waitForTimeout(400)
  check('continuar editando fica no editor com o valor digitado', page.url().includes(`/orcamento/composicoes/${cpu}`) && (await prod.inputValue()) === '123,45', page.url())

  // voltar do navegador: pergunta e a URL volta para o editor
  await page.goBack()
  await pergunta.waitFor()
  await pergunta.getByRole('button', { name: 'Continuar editando' }).click()
  await page.waitForTimeout(400)
  check('voltar do navegador e continuar editando: a URL volta para o editor', page.url().includes(`/orcamento/composicoes/${cpu}`) && (await prod.inputValue()) === '123,45', page.url())

  // recarregar: o navegador pergunta (beforeunload) e a pessoa fica
  let perguntouAoRecarregar = false
  page.once('dialog', async (d) => {
    perguntouAoRecarregar = d.type() === 'beforeunload'
    await d.dismiss()
  })
  await page.evaluate(() => setTimeout(() => location.reload(), 0))
  await page.waitForTimeout(1200)
  check('recarregar com alteração por salvar: o navegador pergunta', perguntouAoRecarregar)

  // sair da conta: pergunta; continuar editando mantém a sessão
  await page.getByRole('button', { name: 'Menu do usuário' }).click()
  await page.getByRole('menuitem', { name: 'Sair' }).click()
  await pergunta.waitFor()
  await pergunta.getByRole('button', { name: 'Continuar editando' }).click()
  await page.waitForTimeout(400)
  check('sair da conta com alteração: continuar editando mantém a sessão', (await page.locator('input[type="password"]').count()) === 0 && (await prod.inputValue()) === '123,45')

  // por fim, sair sem salvar pelo menu: navega e nada foi gravado
  await page.getByRole('link', { name: 'Planilha orçamentária' }).first().click()
  await pergunta.waitFor()
  await pergunta.getByRole('button', { name: 'Sair sem salvar' }).click()
  await page.waitForURL(/\/orcamento\/obra\/plan-orc/)
  check('sair sem salvar navega para o destino', page.url().includes('/orcamento/obra/plan-orc'))
  const gravada = sql(`select producao_diaria_qtde from cpu where id = '${cpu}'`)
  check('nada foi gravado na composição', Number(gravada) !== 123.45, `produção ${gravada} (antes ${original})`)

  // depois de salvar não pergunta: Salvar na composição sem mudança não existe; confere só que sem alteração não pergunta
  await page.goto(`${BASE}/orcamento/composicoes/${cpu}`)
  await prod.waitFor()
  await page.getByRole('link', { name: 'Planilha orçamentária' }).first().click()
  await page.waitForURL(/\/orcamento\/obra\/plan-orc/)
  check('sem alteração, navegar não pergunta', (await pergunta.count()) === 0)

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} catch (e) {
  falhas++
  console.error('✗ roteiro parou:', e)
  if (page) await page.screenshot({ path: `${S}/erro.png` }).catch(() => {})
} finally {
  await browser.close()
}
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
