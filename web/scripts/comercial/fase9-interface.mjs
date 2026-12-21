// Indireto por grupos (migração 0130) de ponta a ponta no web local contra o banco local, com um adm das fixtures do
// e2e-local e uma obra dele (com recurso de preço vigente e sem plano em edição).
//
// O que prova:
//   - a composição vazia oferece os grupos sugeridos, que são gravados (14 grupos);
//   - linha avulsa no grupo escolhido em "Novas linhas em": descrição, unidade e preço na própria linha, e o
//     "Repartir a quantidade" (6 por igual do Mês 1 ao Mês 6) grava 1 em cada mês; o subtotal do grupo aparece;
//   - linha do cadastro no grupo escolhido, ao preço vigente;
//   - "Mover para" leva a linha para outro grupo; excluir um grupo pede confirmação e o tira;
//   - recolher o grupo esconde as linhas;
//   - importar a aba do indireto de uma planilha de planejamento (montada aqui): prévia "Planilha de planejamento",
//     grava os grupos e as linhas da planilha;
//   - exportar baixa a planilha com as linhas de título dos grupos e a fórmula do subtotal;
//   - sem erro de página; axe sem achados na tela, no "Repartir" e na prévia da importação.
// Cria um plano em edição e um item de indireto só para o roteiro e apaga os dois no fim.
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   VITE_SUPABASE_ANON_KEY=… E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele> \
//     node scripts/comercial/fase9-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const { createClient } = require('@supabase/supabase-js')
const ExcelJS = require('exceljs')

const [S = 'capturas-comercial-fase9'] = process.argv.slice(2)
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
const recurso = sql(
  `select id, codigo, nome, preco_vigente from vw_recurso_com_preco where obra_id = '${OBRA}'
     and preco_vigente > 0 and grupo in ('MO', 'ADM') order by codigo limit 1`
).split('|')
if (!recurso[0]) throw new Error('a obra precisa de um recurso de mão de obra com preço vigente')
if (sql(`select count(*) from planejamento where obra_id = '${OBRA}' and not is_baseline`) !== '0')
  throw new Error('a obra precisa começar sem plano em edição')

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
  .insert({
    obra_id: OBRA,
    nome: 'Plano do roteiro (indireto por grupos)',
    data_referencia_inicio: inicio
  })
  .select('id')
if (ePlano) throw new Error(ePlano.message)
const PLANO = planoNovo[0].id
const { data: itemNovo, error: eItem } = await sb
  .from('indireto_item')
  .insert({
    obra_id: OBRA,
    codigo: 'F9-UI',
    descricao: 'Administração local (roteiro)',
    tipo: 'admin_local',
    valor_total: 0,
    distribuicao_perc: 1,
    modo: 'analitico',
    meses: 6
  })
  .select('id')
if (eItem) {
  sql(`delete from planejamento where id = '${PLANO}'`)
  throw new Error(eItem.message)
}
const ITEM = itemNovo[0].id
// a conta das fixtures pode estar com a troca de senha pendente (senha provisória): tira durante o roteiro e devolve
const ID_USUARIO = sql(`select id from auth.users where email = '${EMAIL}'`)
const trocaAntes = sql(`select trocar_senha from profiles where id = '${ID_USUARIO}'`)
sql(`update profiles set trocar_senha = false where id = '${ID_USUARIO}'`)
const desfazer = () => {
  sql(`delete from indireto_item where id = '${ITEM}'`)
  sql(`delete from planejamento where id = '${PLANO}'`)
  sql(`update profiles set trocar_senha = ${trocaAntes === 't'} where id = '${ID_USUARIO}'`)
}
const nGrupos = () =>
  Number(sql(`select count(*) from indireto_grupo where indireto_id = '${ITEM}'`))
const linhaDb = (filtro) =>
  sql(
    `select s.id, coalesce(g.nome, ''), coalesce(s.preco::text, ''), coalesce(s.unidade, ''),
            coalesce((select string_agg(m.mes || ':' || m.quantidade::float8, ',' order by m.mes)
                        from indireto_insumo_mes m where m.insumo_id = s.id), '')
       from indireto_insumo s left join indireto_grupo g on g.id = s.grupo_id
      where s.indireto_id = '${ITEM}' and ${filtro}`
  ).split('|')

/** Aba do indireto de uma planilha de planejamento: cabeçalho em duas linhas, meses em data, taxa no topo. */
async function planilhaDePlanejamento(caminho) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Indireto')
  const cel = (r, c, v) => (ws.getRow(r).getCell(c).value = v)
  ;['ITEM', 'DESCRIÇÃO', 'UND', 'QUANT', 'VALOR R$'].forEach((t, i) => cel(5, 2 + i, t))
  cel(6, 6, 'UNITÁRIO')
  cel(6, 7, 'TOTAL')
  cel(6, 8, 'Total')
  for (let m = 0; m < 6; m++) {
    cel(6, 9 + m, new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth() + m, 1)))
    ws.getRow(6).getCell(9 + m).numFmt = 'mmm/yy'
  }
  const linha = (r, item, desc, und, quant, unit, total, dist) => {
    ;[item, desc, und, quant, unit, total].forEach((v, i) => cel(r, 2 + i, v))
    if (dist) {
      cel(r, 8, 1)
      dist.forEach((v, i) => cel(r, 9 + i, v))
    }
  }
  const sexto = [1, 1, 1, 1, 1, 1].map((v) => v / 6)
  linha(7, 1, 'TAXA DE ADM', 'Tx %', 0.075, null, 1000, null)
  linha(9, 4, 'MÃO DE OBRA', null, null, null, 60000, null)
  linha(10, 1, 'ADM / APOIO', null, null, null, null, null)
  linha(11, '1.1', 'Encarregado geral', null, 1, null, 60000, sexto)
  linha(12, 8, 'ALUGUÉIS', null, null, null, 39000, null)
  linha(13, '8.1', 'Canteiro / Escritório', 'mês', 6, 6500, 39000, sexto)
  linha(14, 13, 'ALIMENTAÇÃO', null, null, null, 13200, null)
  linha(15, '13.1', 'Almoço', 'und', 600, 22, 13200, sexto)
  linha(16, 'TOTAL', null, null, null, null, 112200, null)
  writeFileSync(caminho, Buffer.from(await wb.xlsx.writeBuffer()))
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
  const axe = async (nome, incluir) => {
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

  // ── grupos sugeridos ──────────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/obra/indireto/${ITEM}`)
  const comecar = page.getByRole('button', { name: 'Começar com os grupos sugeridos' })
  await comecar.waitFor()
  check('a composição vazia oferece os grupos sugeridos', (await comecar.count()) === 1)
  await comecar.click()
  check(
    'os 14 grupos sugeridos são gravados',
    await esperar(async () => nGrupos() === 14),
    String(nGrupos())
  )
  const nomeGrupo1 = page.getByRole('textbox', { name: 'Nome do grupo 1', exact: true })
  check(
    'o grupo 1 aparece com o nome editável',
    (await nomeGrupo1.inputValue()) === 'Mão de obra indireta',
    await nomeGrupo1.inputValue()
  )

  // ── linha avulsa em Aluguéis, com o "Repartir" ────────────────────────────────────────────────────────────
  const destino = page.getByLabel('Novas linhas em')
  const valorAluguel = await destino
    .locator('option')
    .filter({ hasText: 'Aluguéis' })
    .first()
    .getAttribute('value')
  await destino.selectOption(valorAluguel)
  await page.getByRole('button', { name: 'Linha avulsa', exact: true }).click()
  const desc = page.locator('input[data-desc]:focus')
  await desc.waitFor()
  await desc.fill('Aluguel do canteiro')
  await desc.press('Enter')
  // o número da linha nova (ex.: 5.1) vem do rótulo do campo da descrição
  const rotuloDesc = async () =>
    page
      .locator('input[data-desc]')
      .evaluateAll(
        (els) =>
          els.find((e) => e.value === 'Aluguel do canteiro')?.getAttribute('aria-label') ?? ''
      )
  await esperar(async () => (await rotuloDesc()) !== '')
  const n = (await rotuloDesc()).replace('Descrição da linha ', '')
  check('a linha avulsa nasce no grupo escolhido, com o foco na descrição', /^\d+\.\d+$/.test(n), n)
  const und = page.getByRole('textbox', { name: `Unidade da linha ${n}`, exact: true })
  await und.fill('mês')
  await und.press('Enter')
  const preco = page.getByRole('textbox', {
    name: new RegExp(`^Preço unitário da linha ${n.replace('.', '\\.')},`)
  })
  await preco.click()
  await preco.fill('6500')
  await preco.press('Enter')
  await page.getByRole('button', { name: `Ações da linha ${n} Aluguel do canteiro` }).click()
  await page.getByRole('menuitem', { name: 'Repartir a quantidade…' }).click()
  const rep = page.getByRole('dialog', { name: 'Repartir a quantidade' })
  await rep.waitFor()
  await rep.getByRole('textbox', { name: /^Quantidade total/ }).fill('6')
  const ate = rep.getByLabel('Até o mês')
  await ate.selectOption({ index: (await ate.locator('option').count()) - 1 })
  await page.screenshot({ path: join(S, `repartir-${TEMA}.png`) })
  await axe('Repartir a quantidade', '[role="dialog"]')
  await rep.getByRole('button', { name: 'Repartir', exact: true }).click()
  await rep.waitFor({ state: 'detached' })
  const gravouAvulsa = await esperar(async () => {
    const l = linhaDb(`s.descricao = 'Aluguel do canteiro'`)
    return (
      l[1] === 'Aluguéis' &&
      Number(l[2]) === 6500 &&
      l[3] === 'mês' &&
      l[4] === '1:1,2:1,3:1,4:1,5:1,6:1'
    )
  })
  check(
    'a linha avulsa grava descrição, unidade, preço e 1 em cada mês (Repartir 6 do Mês 1 ao Mês 6)',
    gravouAvulsa,
    linhaDb(`s.descricao = 'Aluguel do canteiro'`).join(' | ')
  )
  const grade = page.getByRole('table', { name: /^Quantidade de cada linha/ })
  const linhaGrupoAluguel = grade.locator('tr').filter({
    has: page.locator('input[value="Aluguéis"]')
  })
  check(
    'o subtotal do grupo Aluguéis aparece (R$ 39.000,00)',
    await esperar(async () => (await linhaGrupoAluguel.innerText()).includes('39.000,00')),
    (await linhaGrupoAluguel.innerText()).replace(/\s+/g, ' ')
  )

  // ── linha do cadastro em Mão de obra indireta ─────────────────────────────────────────────────────────────
  const valorMo = await destino
    .locator('option')
    .filter({ hasText: 'Mão de obra indireta' })
    .first()
    .getAttribute('value')
  await destino.selectOption(valorMo)
  await page.getByRole('button', { name: 'Adicionar do cadastro de recursos', exact: true }).click()
  const busca = page.getByRole('combobox', { name: 'Buscar: Adicionar do cadastro de recursos' })
  await busca.fill(recurso[2])
  await busca.press('Enter')
  const celMes1 = page
    .getByRole('textbox', {
      name: new RegExp(
        `^Quantidade de .*${recurso[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*Mês 1`
      )
    })
    .first()
  await celMes1.waitFor()
  await celMes1.click()
  await celMes1.fill('1')
  await celMes1.press('Enter')
  const gravouCadastro = await esperar(async () => {
    const l = linhaDb(`s.recurso_id = '${recurso[0]}'`)
    return l[1] === 'Mão de obra indireta' && l[2] === '' && l[4] === '1:1'
  })
  check(
    'a linha do cadastro entra no grupo escolhido, sem preço próprio (vale o do cadastro)',
    gravouCadastro,
    linhaDb(`s.recurso_id = '${recurso[0]}'`).join(' | ')
  )

  // ── mover a linha e excluir um grupo ──────────────────────────────────────────────────────────────────────
  const acoesLinha = page.getByRole('button', {
    name: new RegExp(`^Ações da linha .* ${recurso[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
  })
  await acoesLinha.click()
  await page
    .getByRole('menuitem', { name: /Controle tecnológico/ })
    .first()
    .click()
  check(
    '"Mover para" leva a linha para outro grupo',
    await esperar(async () =>
      /Controle tecnológico/.test(linhaDb(`s.recurso_id = '${recurso[0]}'`)[1])
    ),
    linhaDb(`s.recurso_id = '${recurso[0]}'`).join(' | ')
  )
  const numeroDoGrupo = async (nome) =>
    (
      (await page
        .locator('input[data-grupo]')
        .evaluateAll(
          (els, nm) => els.find((e) => e.value === nm)?.getAttribute('aria-label'),
          nome
        )) ?? ''
    ).replace('Nome do grupo ', '')
  // grupo com linha: pede confirmação e leva a linha
  const nControle = await numeroDoGrupo('Controle tecnológico')
  await page
    .getByRole('button', { name: `Ações do grupo ${nControle} Controle tecnológico` })
    .click()
  await page.getByRole('menuitem', { name: 'Excluir o grupo' }).click()
  const conf = page
    .getByRole('alertdialog')
    .or(page.getByRole('dialog', { name: /^Excluir o grupo/ }))
  await conf.first().waitFor()
  const textoConf = (await conf.first().innerText()).replace(/\s+/g, ' ')
  await conf.first().getByRole('button', { name: 'Excluir o grupo' }).click()
  check(
    'excluir o grupo com linha pede confirmação (diz o que sai) e leva a linha',
    /1 linha sai da composição/.test(textoConf) &&
      (await esperar(async () => nGrupos() === 13)) &&
      linhaDb(`s.recurso_id = '${recurso[0]}'`)[0] === '',
    `${textoConf} · ${nGrupos()}`
  )
  // grupo vazio: sai sem perguntar
  const nCursos = await numeroDoGrupo('Cursos e treinamentos')
  await page
    .getByRole('button', { name: `Ações do grupo ${nCursos} Cursos e treinamentos` })
    .click()
  await page.getByRole('menuitem', { name: 'Excluir o grupo' }).click()
  check(
    'o grupo vazio sai sem pedir confirmação',
    await esperar(async () => nGrupos() === 12),
    String(nGrupos())
  )

  // ── recolher ──────────────────────────────────────────────────────────────────────────────────────────────
  const recolher = page.getByRole('button', { name: /^Recolher o grupo \d+ Aluguéis$/ })
  await recolher.click()
  check(
    'recolher o grupo esconde as linhas',
    await esperar(
      async () =>
        (await page
          .locator('input[data-desc]')
          .evaluateAll((els) => els.some((e) => e.value === 'Aluguel do canteiro'))) === false
    )
  )
  await page.getByRole('button', { name: /^Expandir o grupo \d+ Aluguéis$/ }).click()
  await page.screenshot({ path: join(S, `grade-grupos-${TEMA}.png`), fullPage: false })
  await axe('composição mês a mês com grupos')

  // ── exportar ──────────────────────────────────────────────────────────────────────────────────────────────
  const [baixa] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar', exact: true }).click()
  ])
  const arqExport = join(S, `exportado-${TEMA}.xlsx`)
  await baixa.saveAs(arqExport)
  {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(readFileSync(arqExport))
    const ws = wb.getWorksheet('Indireto')
    const linhas = []
    ws.eachRow((row, r) =>
      linhas.push([r, String(row.getCell(2).value ?? ''), row.getCell(9).value])
    )
    const aluguel = linhas.find((l) => l[1] === 'Aluguéis')
    const total = linhas.find((l) => l[1] === 'TOTAL')
    check(
      'exportar: linha de título do grupo com a fórmula do subtotal e a linha de TOTAL',
      !!aluguel &&
        /^SUM\(/.test(aluguel[2]?.formula ?? '') &&
        !!total &&
        /^SUM\(/.test(total[2]?.formula ?? ''),
      JSON.stringify(linhas.slice(0, 6))
    )
  }

  // ── importar a aba do indireto de uma planilha de planejamento ────────────────────────────────────────────
  const arqPlan = join(S, 'planejamento-indireto.xlsx')
  await planilhaDePlanejamento(arqPlan)
  await page.getByRole('button', { name: 'Importar', exact: true }).click()
  const imp = page.getByRole('dialog', { name: 'Importar a composição mês a mês' })
  await imp.waitFor()
  await imp.locator('input[type="file"]').setInputFiles(arqPlan)
  await imp
    .getByText('Arquivo lido como: Planilha de planejamento', { exact: false })
    .first()
    .waitFor()
  check(
    'a prévia diz que leu a planilha de planejamento e que as taxas ficaram de fora',
    (await imp
      .getByText('Taxa de administração, impostos e fundo de reserva ficaram de fora', {
        exact: false
      })
      .count()) > 0
  )
  await page.screenshot({ path: join(S, `importar-planejamento-${TEMA}.png`) })
  await axe('prévia da importação da planilha de planejamento', '[role="dialog"]')
  await imp.getByRole('button', { name: /^Importar \d+ linhas? válidas?$/ }).click()
  await imp.getByText('Fechar', { exact: true }).waitFor()
  const grupos = () =>
    sql(
      `select string_agg(nome, '|' order by ordem, nome) from indireto_grupo where indireto_id = '${ITEM}' and parent_id is null`
    )
  const totalItem = () => Number(sql(`select valor_total from indireto_item where id = '${ITEM}'`))
  check(
    'importar grava os grupos e as linhas da planilha (total R$ 112.200,00)',
    await esperar(
      async () => grupos() === 'MÃO DE OBRA|ALUGUÉIS|ALIMENTAÇÃO' && totalItem() === 112200
    ),
    `${grupos()} · ${totalItem()}`
  )
  await imp.getByText('Fechar', { exact: true }).click()

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  desfazer()
  await browser.close()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
