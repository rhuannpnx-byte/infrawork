// Linhas do indireto calculadas pelo efetivo (migração 0131) de ponta a ponta no web local contra o banco local, com
// um adm das fixtures do e2e-local e uma obra dele (sem plano em edição).
//
// O que prova:
//   - a faixa "Efetivo do mês (pessoas)" da grade mostra as pessoas de cada mês (aqui, de uma linha de pessoas);
//   - "Calcular pelo efetivo…" no almoço abre a conta de refeição (26 dias, 100%) com a prévia, e grava 25 × 26 =
//     650 refeições no mês com 25 pessoas; a célula vira texto (não se digita) com a conta na dica;
//   - no alojamento abre a conta por unidade: 1 a cada 10, para cima, mínimo 1 (12 → 2, 25 → 3, 10 → 1);
//   - mudar a linha de pessoas (25 → 31) faz aparecer o aviso "O efetivo mudou…", e Atualizar refaz (806 e 4);
//   - "Efetivo…" mostra as pessoas por mês e as linhas; "Come na obra" desmarcado na linha de pessoas e gravado
//     tira a refeição (aviso → Atualizar → almoço zerado) e deixa o alojamento;
//   - sem erro de página; axe sem achados na grade, no "Calcular pelo efetivo" e no "Efetivo".
// Cria um plano em edição e um item de indireto só para o roteiro e apaga os dois no fim.
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   VITE_SUPABASE_ANON_KEY=… E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele> \
//     [E2E_TEMA=dark] node scripts/comercial/fase10-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const { createClient } = require('@supabase/supabase-js')

const [S = 'capturas-comercial-fase10'] = process.argv.slice(2)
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

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
if (sql(`select count(*) from planejamento where obra_id = '${OBRA}' and not is_baseline`) !== '0')
  throw new Error('a obra precisa começar sem plano em edição')
const outrosAnaliticos = Number(
  sql(`select count(*) from indireto_item where obra_id = '${OBRA}' and modo = 'analitico'`)
)
if (outrosAnaliticos > 0)
  throw new Error('a obra precisa começar sem composição mês a mês (o efetivo soma todas)')

// plano em edição (destrava o orçamento) e o item do roteiro, pela sessão do adm
const sb = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
{
  const { error } = await sb.auth.signInWithPassword({ email: EMAIL, password: SENHA })
  if (error) throw new Error(error.message)
}
const hoje = new Date()
const inicio = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-01`
const { data: planoNovo, error: ePlano } = await sb
  .from('planejamento')
  .insert({ obra_id: OBRA, nome: 'Plano do roteiro (efetivo)', data_referencia_inicio: inicio })
  .select('id')
if (ePlano) throw new Error(ePlano.message)
const PLANO = planoNovo[0].id
const { data: itemNovo, error: eItem } = await sb
  .from('indireto_item')
  .insert({
    obra_id: OBRA,
    codigo: 'F10-UI',
    descricao: 'Administração local (roteiro do efetivo)',
    tipo: 'admin_local',
    valor_total: 0,
    distribuicao_perc: 1,
    modo: 'analitico',
    meses: 6
  })
  .select('id, grade_rev')
if (eItem) {
  sql(`delete from planejamento where id = '${PLANO}'`)
  throw new Error(eItem.message)
}
const ITEM = itemNovo[0].id
const ID_USUARIO = sql(`select id from auth.users where email = '${EMAIL}'`)
const trocaAntes = sql(`select trocar_senha from profiles where id = '${ID_USUARIO}'`)
sql(`update profiles set trocar_senha = false where id = '${ID_USUARIO}'`)
const desfazer = () => {
  sql(`delete from indireto_item where id = '${ITEM}'`)
  sql(`delete from planejamento where id = '${PLANO}'`)
  sql(`update profiles set trocar_senha = ${trocaAntes === 't'} where id = '${ID_USUARIO}'`)
}

// a composição: uma linha de pessoas (12, 18, 25, 25, 18, 10), o almoço e o alojamento ainda digitados
const g = { mo: randomUUID(), alim: randomUUID(), alug: randomUUID() }
const L = { equipe: randomUUID(), almoco: randomUUID(), aloj: randomUUID() }
const PESSOAS = [12, 18, 25, 25, 18, 10]
{
  const { error } = await sb.rpc('indireto_grade_salvar', {
    _indireto_id: ITEM,
    _dados: {
      rev: Number(itemNovo[0].grade_rev),
      modo: 'mesclar',
      grupos: [
        { id: g.mo, parent_id: null, nome: 'Mão de obra indireta', ordem: 0 },
        { id: g.alim, parent_id: null, nome: 'Alimentação', ordem: 1 },
        { id: g.alug, parent_id: null, nome: 'Aluguéis', ordem: 2 }
      ],
      insumos: [
        {
          insumo_id: L.equipe,
          descricao: 'Equipe de apoio',
          unidade: 'mês',
          preco: 4500,
          grupo_id: g.mo,
          conta_efetivo: true,
          qtd: Object.fromEntries(PESSOAS.map((v, i) => [String(i + 1), v]))
        },
        {
          insumo_id: L.almoco,
          descricao: 'Almoço',
          unidade: 'refeição',
          preco: 22,
          grupo_id: g.alim,
          qtd: {}
        },
        {
          insumo_id: L.aloj,
          descricao: 'Alojamento',
          unidade: 'mês',
          preco: 12000,
          grupo_id: g.alug,
          qtd: {}
        }
      ]
    }
  })
  if (error) {
    desfazer()
    throw new Error(error.message)
  }
}
const qtdDb = (insumo) =>
  sql(
    `select coalesce(string_agg(m.mes || ':' || m.quantidade::float8, ',' order by m.mes), '')
       from indireto_insumo_mes m where m.insumo_id = '${insumo}'`
  )
const regraDb = (insumo) =>
  sql(
    `select coalesce(regra, ''), coalesce(regra_param::text, ''), come_na_obra::text
       from indireto_insumo where id = '${insumo}'`
  ).split('|')

const browser = await chromium.launch()
try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo'
  })
  const page = await ctx.newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.setDefaultTimeout(20000)
  const axe = async (nome, incluir) => {
    // espera a abertura das janelas (animação de opacidade) para o contraste ser medido com a cor final
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((x) => x.finished.catch(() => null)))
    )
    let b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    if (incluir) b = b.include(incluir)
    const r = await b.analyze()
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

  // ── faixa do efetivo ──────────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/indireto/${ITEM}`)
  const grade = page.getByRole('table', { name: /^Quantidade de cada linha/ })
  await grade.waitFor()
  const faixa = grade.locator('tr').filter({ hasText: 'Efetivo do mês (pessoas)' })
  check(
    'a faixa "Efetivo do mês (pessoas)" mostra as pessoas de cada mês',
    await esperar(async () => {
      const t = (await faixa.innerText()).replace(/\s+/g, ' ')
      return /12,00 18,00 25,00 25,00 18,00 10,00 108,00/.test(t)
    }),
    (await faixa.innerText().catch(() => '')).replace(/\s+/g, ' ')
  )

  const numeroDaLinha = async (descricao) =>
    (
      (await page
        .locator('input[data-desc]')
        .evaluateAll(
          (els, d) => els.find((e) => e.value === d)?.getAttribute('aria-label'),
          descricao
        )) ?? ''
    ).replace('Descrição da linha ', '')

  // ── almoço pela refeição ──────────────────────────────────────────────────────────────────────────────────
  const nAlmoco = await numeroDaLinha('Almoço')
  await page.getByRole('button', { name: `Ações da linha ${nAlmoco} Almoço` }).click()
  await page.getByRole('menuitem', { name: 'Calcular pelo efetivo…' }).click()
  const dlg = page.getByRole('dialog', { name: 'Calcular pelo efetivo' })
  await dlg.waitFor()
  const previa = dlg.getByRole('table', { name: 'Prévia da quantidade de cada mês' })
  check(
    'o almoço abre na conta de refeição (26 dias, 100%) com a prévia de 650 refeições no mês com 25 pessoas',
    (await dlg.getByRole('radio', { name: 'Refeição' }).getAttribute('aria-checked')) === 'true' &&
      (await dlg.getByRole('textbox', { name: /^Dias por mês/ }).inputValue()) === '26' &&
      /650,00/.test(await previa.innerText()),
    (await previa.innerText().catch(() => '')).replace(/\s+/g, ' ')
  )
  await axe('Calcular pelo efetivo (refeição)', '[role="dialog"]')
  await page.screenshot({ path: join(S, `calcular-pelo-efetivo-${TEMA}.png`) })
  await dlg.getByRole('button', { name: 'Calcular pelo efetivo', exact: true }).click()
  await dlg.waitFor({ state: 'detached' })
  check(
    'grava a regra e as quantidades do almoço (pessoas × 26)',
    await esperar(
      async () =>
        regraDb(L.almoco)[0] === 'refeicao' &&
        qtdDb(L.almoco) === '1:312,2:468,3:650,4:650,5:468,6:260'
    ),
    `${regraDb(L.almoco).join(' | ')} · ${qtdDb(L.almoco)}`
  )
  const linhaAlmoco = grade.locator('tr').filter({
    has: page.locator(`input[aria-label="Descrição da linha ${nAlmoco}"]`)
  })
  check(
    'a linha calculada mostra a conta e o mês vira texto (sem campo de quantidade)',
    (await linhaAlmoco.getByRole('img', { name: /^Calculada pelo efetivo: / }).count()) === 1 &&
      (await linhaAlmoco.getByRole('textbox', { name: /^Quantidade de / }).count()) === 0 &&
      /650,00/.test(await linhaAlmoco.innerText())
  )

  // ── alojamento por unidade ────────────────────────────────────────────────────────────────────────────────
  const nAloj = await numeroDaLinha('Alojamento')
  await page.getByRole('button', { name: `Ações da linha ${nAloj} Alojamento` }).click()
  await page.getByRole('menuitem', { name: 'Calcular pelo efetivo…' }).click()
  await dlg.waitFor()
  check(
    'o alojamento abre na conta por unidade',
    (await dlg.getByRole('radio', { name: 'Por unidade' }).getAttribute('aria-checked')) === 'true'
  )
  const porUnidade = dlg.getByRole('textbox', { name: /^Pessoas por unidade/ })
  await porUnidade.fill('10')
  const minimo = dlg.getByRole('textbox', { name: /^Mínimo de unidades/ })
  await minimo.fill('1')
  await axe('Calcular pelo efetivo (por unidade)', '[role="dialog"]')
  await dlg.getByRole('button', { name: 'Calcular pelo efetivo', exact: true }).click()
  await dlg.waitFor({ state: 'detached' })
  check(
    'alojamento 1 a cada 10, para cima, mínimo 1 (12 → 2, 25 → 3, 10 → 1)',
    await esperar(async () => qtdDb(L.aloj) === '1:2,2:2,3:3,4:3,5:2,6:1'),
    `${regraDb(L.aloj).join(' | ')} · ${qtdDb(L.aloj)}`
  )
  await page.screenshot({ path: join(S, `grade-pelo-efetivo-${TEMA}.png`) })
  await axe('grade com linhas calculadas')

  // ── mudou o efetivo: aviso e Atualizar ────────────────────────────────────────────────────────────────────
  const nEquipe = await numeroDaLinha('Equipe de apoio')
  const celula = page.getByRole('textbox', { name: /^Quantidade de .*Equipe de apoio.*Mês 3/ })
  await celula.click()
  await celula.fill('31')
  await celula.press('Enter')
  const aviso = page.getByRole('status').filter({ hasText: 'O efetivo mudou desde a última conta' })
  check(
    'mudar a linha de pessoas faz aparecer o aviso "O efetivo mudou…" com o botão Atualizar',
    await esperar(async () => (await aviso.count()) === 1, 15000),
    `${nEquipe} · ${qtdDb(L.equipe)}`
  )
  check(
    'as linhas calculadas ficam como estavam até atualizar',
    qtdDb(L.almoco).includes('3:650'),
    qtdDb(L.almoco)
  )
  await page.screenshot({ path: join(S, `aviso-efetivo-${TEMA}.png`) })
  await aviso.getByRole('button', { name: 'Atualizar' }).click()
  check(
    'Atualizar refaz as linhas calculadas (31 pessoas → 806 almoços e 4 alojamentos) e o aviso some',
    await esperar(
      async () =>
        qtdDb(L.almoco).includes('3:806') &&
        qtdDb(L.aloj).includes('3:4') &&
        (await aviso.count()) === 0,
      15000
    ),
    `${qtdDb(L.almoco)} · ${qtdDb(L.aloj)}`
  )

  // ── Efetivo…: quem come na obra ───────────────────────────────────────────────────────────────────────────
  await page.getByRole('button', { name: 'Efetivo…' }).click()
  const ef = page.getByRole('dialog', { name: /^Efetivo/ })
  await ef.waitFor()
  check(
    'a janela Efetivo mostra as pessoas por mês e a linha de pessoas contando no efetivo',
    /31,00/.test(await ef.getByRole('region', { name: 'Pessoas por mês' }).innerText()) &&
      (await ef
        .getByRole('combobox', { name: 'Conta no efetivo: Equipe de apoio' })
        .inputValue()) === 'sim'
  )
  await ef.getByRole('checkbox', { name: 'Come na obra: Equipe de apoio' }).uncheck()
  await axe('Efetivo', '[role="dialog"]')
  await page.screenshot({ path: join(S, `efetivo-${TEMA}.png`) })
  await ef.getByRole('button', { name: 'Gravar as marcas' }).click()
  await ef.waitFor({ state: 'detached' })
  check(
    '"Come na obra" desmarcado é gravado na linha',
    await esperar(async () => regraDb(L.equipe)[2] === 'false'),
    regraDb(L.equipe).join(' | ')
  )
  check(
    'o aviso volta e Atualizar zera a refeição e mantém o alojamento',
    (await esperar(async () => (await aviso.count()) === 1, 15000)) &&
      (await aviso.getByRole('button', { name: 'Atualizar' }).click(), true) &&
      (await esperar(async () => qtdDb(L.almoco) === '' && qtdDb(L.aloj).includes('3:4'), 15000)),
    `${qtdDb(L.almoco)} · ${qtdDb(L.aloj)}`
  )

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  desfazer()
  await browser.close()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
