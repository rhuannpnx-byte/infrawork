// Classe gerencial dos recursos (migração 0133) de ponta a ponta no web local contra o banco local, com um adm das
// fixtures do e2e-local e a obra dele travada pela linha de base (a classe não muda valor: vale também travada).
//
// O que prova:
//   - a coluna "Classe gerencial": mão de obra, equipamento e combustível sem classe aparecem "(pelo grupo)", com a
//     classe padrão do grupo; material sem classe aparece "Sem classe";
//   - o filtro "Classe gerencial › Sem classe" deixa só os materiais sem classe;
//   - com a obra travada não há "Novo recurso", mas há "Classes gerenciais", "Sugerir classes" e a seleção de linhas;
//   - "Sugerir classes" mostra a prévia (brita → Agregados; água sem sugestão, com a nota) e grava ao aplicar;
//   - "Definir classe" nos marcados grava a classe; "Tirar a classe" volta à do grupo;
//   - "Classes gerenciais": nome repetido mostra o erro no campo e não grava; classe nova grava no fim da lista;
//     "Subir" muda a ordem; tirar a classe sem uso a apaga; a classe padrão do grupo não sai (botão desabilitado,
//     com o motivo);
//   - sem erro de página; axe sem achados na tela e nos três diálogos.
// Devolve a classe dos recursos e a lista da empresa como estavam (tira e devolve a troca de senha pendente).
//
//   (web local: E2E_URL=http://127.0.0.1:5184, com o build apontando para o stack local)
//   E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra travada com material sem classe> \
//     [E2E_TEMA=dark] node scripts/comercial/fase13-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-comercial-fase13'] = process.argv.slice(2)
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
const esperar = async (cond, ms = 10000) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((r) => setTimeout(r, 300))
  }
  return cond()
}
const NOVA = 'Classe UI e2e'

const [EMPRESA] = sql(`select empresa_id from obras where id = '${OBRA}'`).split('|')
if (!/^[0-9a-f-]{36}$/.test(EMPRESA ?? '')) throw new Error('obra não encontrada')
const travada = sql(`select public.cadeia_trava_motivo('${OBRA}') is not null`) === 't'
const recursos = sql(
  `select id, grupo, nome, coalesce(classe_id::text, '') from recurso where obra_id = '${OBRA}' order by nome`
)
  .split('\n')
  .filter(Boolean)
  .map((l) => {
    const [id, grupo, nome, classe] = l.split('|')
    return { id, grupo, nome, classe }
  })
const brita = recursos.find((r) => r.nome === 'Brita graduada')
const agua = recursos.find((r) => r.nome === 'Água')
if (!brita || !agua || brita.classe || agua.classe)
  throw new Error('a obra precisa de "Brita graduada" e "Água" (material) sem classe')
const classesAntes = sql(
  `select id, ordem from recurso_classe where empresa_id = '${EMPRESA}' order by ordem`
)
  .split('\n')
  .filter(Boolean)
  .map((l) => l.split('|'))
const classeId = (nome) =>
  sql(
    `select id from recurso_classe where empresa_id = '${EMPRESA}' and nome = '${nome.replace(/'/g, "''")}'`
  )
const classeDe = (id) =>
  sql(
    `select coalesce(c.nome, '') from recurso r left join recurso_classe c on c.id = r.classe_id where r.id = '${id}'`
  )

const ID_USUARIO = sql(`select id from auth.users where email = '${EMAIL}'`)
const trocaAntes = sql(`select trocar_senha from profiles where id = '${ID_USUARIO}'`)
sql(`update profiles set trocar_senha = false where id = '${ID_USUARIO}'`)
const desfazer = () => {
  sql(`update profiles set trocar_senha = ${trocaAntes === 't'} where id = '${ID_USUARIO}'`)
  // a classe dos recursos e a lista da empresa voltam como estavam
  for (const r of recursos)
    sql(
      `update recurso set classe_id = ${r.classe ? `'${r.classe}'` : 'null'} where id = '${r.id}'`
    )
  sql(`delete from recurso_classe where empresa_id = '${EMPRESA}' and nome = '${NOVA}'`)
  for (const [id, ordem] of classesAntes)
    sql(`update recurso_classe set ordem = ${ordem} where id = '${id}'`)
}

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
  const semTransicoes = () =>
    page.evaluate(() =>
      Promise.all(document.getAnimations().map((x) => x.finished.catch(() => null)))
    )
  const foto = async (nome) => {
    await semTransicoes()
    await page.screenshot({ path: join(S, `${nome}-${TEMA}.png`), fullPage: true })
  }
  const axe = async (nome, dentro) => {
    await semTransicoes()
    let b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    if (dentro) b = b.include(dentro)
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

  // ── a coluna e o filtro ───────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/recursos`)
  const linha = (nome) => page.getByRole('row').filter({ hasText: nome }).first()
  await linha('Brita graduada').waitFor()
  check(
    'a tabela tem a coluna "Classe gerencial"',
    (await page.getByRole('columnheader', { name: /Classe gerencial/ }).count()) > 0
  )
  const textoDe = async (nome) => (await linha(nome).innerText()).replace(/\s+/g, ' ')
  check(
    'sem classe: mão de obra, equipamento e combustível vão "(pelo grupo)"; material fica "Sem classe"',
    (await textoDe('Servente')).includes('Mão de obra (pelo grupo)') &&
      (await textoDe('Motoniveladora')).includes(
        'Locação de máquinas, equipamentos e veículos (pelo grupo)'
      ) &&
      (await textoDe('Diesel S10')).includes('Combustível e lubrificante (pelo grupo)') &&
      /sem classe/i.test(await textoDe('Brita graduada')),
    (
      await Promise.all(['Servente', 'Motoniveladora', 'Diesel S10', 'Brita graduada'].map(textoDe))
    ).join(' / ')
  )
  check(
    `obra ${travada ? 'travada' : 'livre'}: "Classes gerenciais" e "Sugerir classes" à mão${travada ? ', sem "Novo recurso"' : ''}`,
    (await page.getByRole('button', { name: 'Classes gerenciais' }).count()) === 1 &&
      (await page.getByRole('button', { name: 'Sugerir classes' }).count()) === 1 &&
      (!travada || (await page.getByRole('button', { name: 'Novo recurso' }).count()) === 0)
  )
  await page.getByRole('button', { name: 'Classe gerencial: Todas' }).click()
  await page.getByRole('option', { name: 'Sem classe' }).click()
  await page.keyboard.press('Escape')
  const corpo = page.locator('table tbody tr')
  check(
    'o filtro "Sem classe" deixa só os materiais sem classe',
    await esperar(async () => (await corpo.count()) === 2),
    `${await corpo.count()} linhas`
  )
  await foto('recursos-filtro-sem-classe')
  await axe('Recursos com a coluna e o filtro da classe')
  await page.getByRole('button', { name: /^Classe gerencial: / }).click()
  await page.getByRole('option', { name: 'Sem classe' }).click()
  await page.keyboard.press('Escape')
  await esperar(async () => (await corpo.count()) === recursos.length)

  // ── sugerir pela descrição ────────────────────────────────────────────────────────────────────────────────
  await page.getByRole('button', { name: 'Sugerir classes' }).click()
  const dlgSug = page.getByRole('dialog', { name: 'Sugerir classes pela descrição' })
  await dlgSug.waitFor()
  const selBrita = dlgSug.getByRole('combobox', { name: 'Classe de Brita graduada' })
  check(
    'a prévia sugere Agregados para a brita e avisa que a água ficou sem sugestão',
    (await selBrita.locator('option:checked').innerText()) === 'Agregados' &&
      (await dlgSug.getByRole('combobox', { name: 'Classe de Água' }).count()) === 0 &&
      (await dlgSug.getByText('1 recurso sem classe ficou sem sugestão').count()) === 1
  )
  await foto('sugerir-classes')
  await axe('diálogo Sugerir classes', '[role="dialog"]')
  await dlgSug.getByRole('button', { name: 'Aplicar em 1 recurso' }).click()
  check(
    'aplicar grava a classe sugerida (obra travada inclusive)',
    await esperar(() => classeDe(brita.id) === 'Agregados'),
    classeDe(brita.id)
  )
  await esperar(async () => !/sem classe/i.test(await textoDe('Brita graduada')))
  check(
    'a linha da brita passa a mostrar Agregados',
    (await textoDe('Brita graduada')).includes('Agregados')
  )

  // ── definir em lote ───────────────────────────────────────────────────────────────────────────────────────
  await linha('Água').getByRole('checkbox', { name: 'Selecionar a linha' }).check()
  await page.getByRole('button', { name: 'Definir classe' }).click()
  const dlgDef = page.getByRole('dialog', { name: 'Definir classe gerencial' })
  await dlgDef.waitFor()
  await dlgDef.getByRole('combobox', { name: 'Classe gerencial' }).selectOption({
    label: 'Material complementar'
  })
  await axe('diálogo Definir classe', '[role="dialog"]')
  await dlgDef.getByRole('button', { name: 'Definir classe' }).click()
  check(
    '"Definir classe" grava a classe nos marcados',
    await esperar(() => classeDe(agua.id) === 'Material complementar'),
    classeDe(agua.id)
  )
  await dlgDef.waitFor({ state: 'detached' })
  await linha('Água').getByRole('checkbox', { name: 'Selecionar a linha' }).check()
  await linha('Brita graduada').getByRole('checkbox', { name: 'Selecionar a linha' }).check()
  await page.getByRole('button', { name: 'Definir classe' }).click()
  await dlgDef.waitFor()
  await dlgDef.getByRole('combobox', { name: 'Classe gerencial' }).selectOption({ value: '' })
  await dlgDef.getByRole('button', { name: 'Definir classe' }).click()
  check(
    '"Tirar a classe" nos dois marcados volta a "Sem classe"',
    await esperar(() => classeDe(agua.id) === '' && classeDe(brita.id) === ''),
    `${classeDe(agua.id)} / ${classeDe(brita.id)}`
  )
  await dlgDef.waitFor({ state: 'detached' })

  // ── a lista da empresa ────────────────────────────────────────────────────────────────────────────────────
  const abrirLista = async () => {
    await page.getByRole('button', { name: 'Classes gerenciais' }).click()
    const d = page.getByRole('dialog', { name: 'Classes gerenciais' })
    await d.getByRole('textbox', { name: 'Nome da classe 1', exact: true }).waitFor()
    return d
  }
  let dlg = await abrirLista()
  const n0 = await dlg.getByRole('textbox', { name: /^Nome da classe / }).count()
  check(
    'a lista abre com as classes da empresa; a padrão do grupo não sai (botão desabilitado)',
    n0 === classesAntes.length &&
      (await dlg.getByRole('button', { name: 'Tirar Mão de obra', exact: true }).isDisabled()),
    `${n0} × ${classesAntes.length}`
  )
  await dlg.getByRole('button', { name: 'Nova classe' }).click()
  const novoCampo = dlg.getByRole('textbox', { name: `Nome da classe ${n0 + 1}` })
  check(
    '"Nova classe" põe uma linha no fim com o foco no nome',
    await esperar(async () => novoCampo.evaluate((el) => el === document.activeElement))
  )
  await novoCampo.fill('agregados')
  await dlg.getByRole('button', { name: 'Salvar lista' }).click()
  check(
    'nome repetido mostra o erro no campo e não grava',
    (await dlg.getByText(/^Repetido: igual à linha \d+\.$/).count()) === 1 &&
      (await novoCampo.getAttribute('aria-invalid')) === 'true' &&
      classeId('agregados') === ''
  )
  await foto('classes-gerenciais-erro')
  await axe('diálogo Classes gerenciais', '[role="dialog"]')
  await novoCampo.fill(NOVA)
  await dlg.getByRole('button', { name: 'Salvar lista' }).click()
  await dlg.waitFor({ state: 'detached' })
  const ordemDe = (nome) =>
    Number(
      sql(
        `select ordem from recurso_classe where empresa_id = '${EMPRESA}' and nome = '${nome}'`
      ) || 0
    )
  const ultimaAntes = sql(
    `select nome from recurso_classe where empresa_id = '${EMPRESA}' and ativo and nome <> '${NOVA}'
      order by ordem desc limit 1`
  )
  check(
    'a classe nova grava no fim da lista',
    !!classeId(NOVA) && ordemDe(NOVA) > ordemDe(ultimaAntes),
    `${ordemDe(NOVA)} × ${ultimaAntes} ${ordemDe(ultimaAntes)}`
  )
  dlg = await abrirLista()
  await dlg.getByRole('button', { name: `Subir ${NOVA}` }).click()
  await dlg.getByRole('button', { name: 'Salvar lista' }).click()
  await dlg.waitFor({ state: 'detached' })
  check(
    '"Subir" troca a ordem com a de cima',
    await esperar(() => ordemDe(NOVA) < ordemDe(ultimaAntes)),
    `${ordemDe(NOVA)} × ${ordemDe(ultimaAntes)}`
  )
  dlg = await abrirLista()
  await dlg.getByRole('button', { name: `Tirar ${NOVA}` }).click()
  await dlg.getByRole('button', { name: 'Salvar lista' }).click()
  await dlg.waitFor({ state: 'detached' })
  check('a classe sem uso que sai da lista é apagada', await esperar(() => classeId(NOVA) === ''))

  check('sem erro de página', erros.length === 0, erros.join(' | '))
} finally {
  await browser.close()
  desfazer()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
