// Mês a mês no padrão do painel gerencial (migração 0134) de ponta a ponta no web local contra o banco local, com um
// adm das fixtures do e2e-local e a obra dele com plano calculado.
//
// O que prova, na aba "Mês a mês" da Lucratividade:
//   - os blocos na ordem Custo indireto, Custo direto e Resultado;
//   - o custo direto por classe gerencial: só classes da empresa, "Material sem classe" e "Outros custos diretos",
//     somando o subtotal do direto;
//   - com uma taxa provisória de dois componentes (um sobre a venda, um sobre o custo), uma linha por componente no
//     indireto, antes do subtotal, com os valores da conta (venda × % e custo × %);
//   - despesas = subtotal do indireto + subtotal do direto; resultado = receitas − despesas, e as receitas = a venda;
//   - com a classe Agregados definida num material, a linha Agregados aparece no direto e o subtotal não muda;
//   - "Exportar Excel" leva as mesmas linhas (componentes da taxa, Agregados, Receitas, Despesas, Resultado);
//   - sem erro de página; axe sem achados.
// Cria a taxa provisória e a classe do material e desfaz no fim (também a troca de senha pendente da conta).
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra com plano calculado> \
//     [E2E_TEMA=dark] node scripts/comercial/fase14-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const ExcelJS = require('exceljs')

const [S = 'capturas-comercial-fase14'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const URL_SB = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:55321'
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
const OBRA = process.env.E2E_OBRA_ID
const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
if (!/127\.0\.0\.1|localhost/.test(URL_SB)) throw new Error('só contra o stack local')
if (!EMAIL || !OBRA) throw new Error('E2E_EMAIL (adm das fixtures) e E2E_OBRA_ID são obrigatórios')
if (!/^[0-9a-f-]{36}$/.test(OBRA)) throw new Error('E2E_OBRA_ID inválido')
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
const perto = (a, b, tol = 0.05) => Math.abs(a - b) <= tol
const lerNum = (t) => {
  const x = (t ?? '').trim()
  if (x === '' || x === '—') return 0
  return Number(x.replace(/\./g, '').replace(',', '.').replace('−', '-'))
}

const ID_USUARIO = sql(`select id from auth.users where email = '${EMAIL.replace(/'/g, "''")}'`)
if (!/^[0-9a-f-]{36}$/.test(ID_USUARIO)) throw new Error('conta das fixtures não encontrada')
const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
const VENDA = Number(
  sql(`select venda_total from vw_orcamento_consolidado where obra_id = '${OBRA}'`)
)
const CUSTO = Number(
  sql(`select coalesce(sum(custo_total_calc), 0) from item_orcamentario
        where obra_id = '${OBRA}' and tipo = 'servico_grupo'`)
)
const CLASSES = sql(
  `select nome from recurso_classe where empresa_id = '${EMPRESA}' order by ordem, nome`
)
  .split('\n')
  .filter(Boolean)
const AGREGADOS = sql(
  `select id from recurso_classe where empresa_id = '${EMPRESA}' and nome = 'Agregados'`
)
// um material da composição da obra, sem classe
const MATERIAL = sql(`select r.id from recurso r
  where r.obra_id = '${OBRA}' and r.grupo = 'MATERIAL' and r.classe_id is null
    and exists (select 1 from cpu_item ci where ci.recurso_id = r.id and coalesce(ci.custo_total_calc, 0) > 0)
  order by r.id limit 1`)
if (!AGREGADOS || !MATERIAL)
  throw new Error(
    'a obra precisa de um material na composição sem classe e a empresa da classe Agregados'
  )
if (sql(`select count(*) from taxa_vigente('${OBRA}')`) !== '0')
  throw new Error('a obra de teste já tem taxa vigente: o roteiro espera nenhuma')

const comoUsuario = (q) =>
  sql(`begin;
select set_config('request.jwt.claims', json_build_object('sub', '${ID_USUARIO}', 'role', 'authenticated')::text, true);
set local role authenticated;
${q};
commit;`)
const definirClasse = (classe) =>
  comoUsuario(
    `select public.recurso_definir_classe('${OBRA}', array['${MATERIAL}']::uuid[], ${classe ? `'${classe}'` : 'null'})`
  )

const trocaAntes = sql(`select trocar_senha from profiles where id = '${ID_USUARIO}'`)
sql(`update profiles set trocar_senha = false where id = '${ID_USUARIO}'`)
const TAXA = 'Taxa provisória (fase 14 tela)'
const desfazer = () => {
  sql(`delete from encargos_sociais_regime where obra_id = '${OBRA}' and nome = '${TAXA}'`)
  definirClasse(null)
  sql(`update profiles set trocar_senha = ${trocaAntes === 't'} where id = '${ID_USUARIO}'`)
}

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

  /** Abre o mês a mês e devolve as linhas: rótulo, tipo (secao | linha) e a célula do Total. */
  const lerGrade = async () => {
    await page.goto(`${BASE}/orcamento/obra/lucratividade?aba=mes`)
    const grade = page.getByRole('region', { name: 'Tabela do mês a mês' })
    await grade.waitFor()
    await grade.getByRole('rowheader', { name: 'Resultado (%)', exact: true }).waitFor()
    return grade.locator('tbody tr').evaluateAll((trs) =>
      trs.map((tr) => {
        const th = tr.querySelector('th')
        const tds = [...tr.querySelectorAll('td')]
        return {
          rotulo: (th?.textContent ?? '').trim(),
          secao: th?.getAttribute('scope') === 'rowgroup',
          total: (tds.at(-1)?.textContent ?? '').trim()
        }
      })
    )
  }
  const total = (linhas, rotulo) => lerNum(linhas.find((l) => l.rotulo === rotulo)?.total)
  const bloco = (linhas, de, ate) => {
    const i = linhas.findIndex((l) => l.rotulo === de)
    const j = linhas.findIndex((l) => l.rotulo === ate)
    return i >= 0 && j > i ? linhas.slice(i + 1, j) : []
  }

  // ── a grade sem taxa ──────────────────────────────────────────────────────────────────────────────────────
  let linhas = await lerGrade()
  const secoes = linhas.filter((l) => l.secao).map((l) => l.rotulo)
  check(
    'os blocos vêm na ordem Custo indireto, Custo direto e Resultado',
    JSON.stringify(secoes) === JSON.stringify(['Custo indireto', 'Custo direto', 'Resultado']),
    JSON.stringify(secoes)
  )
  const diretas = bloco(linhas, 'Custo direto', 'Subtotal custo direto')
  const extras = ['Material sem classe', 'Outros custos diretos']
  check(
    'o custo direto é por classe gerencial (as da empresa, sem classe e outros) e soma o subtotal',
    diretas.length > 0 &&
      diretas.every((l) => CLASSES.includes(l.rotulo) || extras.includes(l.rotulo)) &&
      perto(
        diretas.reduce((a, l) => a + lerNum(l.total), 0),
        total(linhas, 'Subtotal custo direto')
      ),
    JSON.stringify(diretas)
  )
  const subDireto = total(linhas, 'Subtotal custo direto')
  check(
    'sem taxa: despesas = indireto + direto e as receitas são a venda da obra',
    perto(
      total(linhas, 'Despesas'),
      total(linhas, 'Subtotal custo indireto') + total(linhas, 'Subtotal custo direto')
    ) &&
      perto(total(linhas, 'Receitas'), VENDA) &&
      perto(total(linhas, 'Despesas'), CUSTO),
    JSON.stringify({ linhas, VENDA, CUSTO })
  )

  // ── com a taxa de dois componentes e a classe Agregados num material ──────────────────────────────────────
  sql(`insert into encargos_sociais_regime (obra_id, nome, ativo, vigencia_inicio, componentes)
       values ('${OBRA}', '${TAXA}', true, current_date,
               '[{"nome":"Imposto sobre faturamento","perc":0.0865,"base":"venda"},
                 {"nome":"Taxa de ADM","perc":0.04,"base":"custo"}]'::jsonb)`)
  definirClasse(AGREGADOS)
  linhas = await lerGrade()
  const indiretas = bloco(linhas, 'Custo indireto', 'Subtotal custo indireto').map((l) => l.rotulo)
  check(
    'com a taxa, uma linha por componente no indireto, antes do subtotal',
    indiretas.slice(-2).join('|') === 'Imposto sobre faturamento|Taxa de ADM',
    JSON.stringify(indiretas)
  )
  check(
    'cada componente é a conta dele: venda × 8,65% e custo × 4%',
    perto(total(linhas, 'Imposto sobre faturamento'), VENDA * 0.0865) &&
      perto(total(linhas, 'Taxa de ADM'), CUSTO * 0.04),
    JSON.stringify({
      imposto: total(linhas, 'Imposto sobre faturamento'),
      adm: total(linhas, 'Taxa de ADM'),
      VENDA,
      CUSTO
    })
  )
  const taxas = VENDA * 0.0865 + CUSTO * 0.04
  check(
    'despesas = indireto (com as taxas) + direto; resultado = receitas − despesas = venda − custo − taxas',
    perto(
      total(linhas, 'Despesas'),
      total(linhas, 'Subtotal custo indireto') + total(linhas, 'Subtotal custo direto')
    ) &&
      perto(
        total(linhas, 'Resultado (R$)'),
        total(linhas, 'Receitas') - total(linhas, 'Despesas')
      ) &&
      perto(total(linhas, 'Resultado (R$)'), VENDA - CUSTO - taxas, 0.1),
    JSON.stringify({ res: total(linhas, 'Resultado (R$)'), esperado: VENDA - CUSTO - taxas })
  )
  const diretas2 = bloco(linhas, 'Custo direto', 'Subtotal custo direto')
  check(
    'com a classe no material, a linha Agregados aparece no direto e o subtotal não muda',
    diretas2.some((l) => l.rotulo === 'Agregados' && lerNum(l.total) > 0) &&
      perto(total(linhas, 'Subtotal custo direto'), subDireto),
    JSON.stringify(diretas2)
  )
  await page.screenshot({ path: join(S, `mes-a-mes-classes-${TEMA}.png`), fullPage: true })
  await axe(`Lucratividade, mês a mês por classe e com as taxas (${TEMA})`)

  // ── Excel ─────────────────────────────────────────────────────────────────────────────────────────────────
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar Excel' }).click()
  ])
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(await baixado.path())
  const ws = wb.getWorksheet('Mês a mês')
  const rotulos = []
  let recPlanilha = null
  for (let r = 5; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const rot = row.getCell(1).value
    rotulos.push(rot)
    if (rot === 'Receitas') recPlanilha = Number(row.getCell(row.cellCount).value)
  }
  check(
    '"Exportar Excel" leva os componentes da taxa, as classes, receitas, despesas e resultado',
    [
      'Imposto sobre faturamento',
      'Taxa de ADM',
      'Agregados',
      'Receitas',
      'Despesas',
      'Resultado (R$)',
      'Resultado (%)'
    ].every((r) => rotulos.includes(r)) && perto(recPlanilha ?? NaN, VENDA, 0.01),
    JSON.stringify({ rotulos, recPlanilha })
  )

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  await browser.close()
  desfazer()
}
const sobras =
  sql(`select (select count(*) from encargos_sociais_regime where obra_id = '${OBRA}' and nome = '${TAXA}')
                        || '|' || (select count(*) from recurso where id = '${MATERIAL}' and classe_id is not null)`)
check('a taxa provisória e a classe do material foram desfeitas', sobras === '0|0', sobras)
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
