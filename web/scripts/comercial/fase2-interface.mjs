// FASE 2 das demandas do InfraWork comercial (cadastro do orçamento, migração 0117), de ponta a ponta no web local
// contra o banco local, com um adm das fixtures do e2e-local e uma obra dele sem linha de base vigente.
//
// O que prova:
//   - equipamento com o operador: o cadastro do recurso liga a mão de obra e a lista mostra "com 2 × …"; no editor
//     da composição, incluir o equipamento traz a linha do operador, com o aviso;
//   - mão de obra pelo salário: o diálogo mostra o custo mensal e o valor por hora e grava o preço com a memória;
//   - trocar o código da composição (e voltar ao de antes) e duplicar na mesma obra com o código sugerido;
//   - biblioteca de equipes: enviar pelo editor, trazer em Composições, a página da biblioteca, a faixa, o menu sem
//     as telas que ela não tem, o aviso nessas telas e a volta para a obra; o engenheiro lê e não edita;
//   - código do órgão na planilha orçamentária, editado na célula;
//   - sem erro de página; axe sem achados nos diálogos e nas telas novas.
// Grava no banco local e desfaz tudo no fim (composições, recursos e preços criados, operador e código do órgão).
//
//   (web local na 5174: VITE_SUPABASE_URL=http://127.0.0.1:55321 npx vite --port 5174)
//   E2E_EMAIL=adm.<stamp>.<4>@e2e.local E2E_OBRA_ID=<obra dele, sem linha de base vigente>
//   [E2E_EMAIL_LEITOR=engenheiro.<stamp>.<4>@e2e.local] node scripts/comercial/fase2-interface.mjs [pasta]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-comercial-fase2'] = process.argv.slice(2)
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const EMAIL = process.env.E2E_EMAIL
const LEITOR = process.env.E2E_EMAIL_LEITOR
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
const lista = (q) => sql(q).split('\n').filter(Boolean)
const limpo = (t) => t.replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim()
const semAcento = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '')
const re = (t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

// ── o que a obra tem ─────────────────────────────────────────────────────────────────────────────────────────
const [EMPRESA, NOME_OBRA] = sql(`select empresa_id || '|' || nome from obras where id = '${OBRA}'`).split('|')
const [CPU, SERV, COD, PAI] = sql(
  `select c.id || '|' || s.id || '|' || s.codigo || '|' || coalesce(s.parent_id::text, '')
     from cpu c join servico s on s.id = c.servico_id
    where c.obra_id = '${OBRA}' and c.is_vigente order by s.codigo limit 1`
).split('|')
const naCpu = new Set(lista(`select recurso_id from cpu_item where cpu_id = '${CPU}'`))
const recursos = lista(
  `select id || '|' || grupo || '|' || nome || '|' || lower(unidade) || '|' ||
          coalesce(operador_recurso_id::text, '') || '|' || operador_quantidade
     from recurso where obra_id = '${OBRA}' and ativo order by nome`
).map((l) => {
  const [id, grupo, nome, unidade, opId, opQtd] = l.split('|')
  return { id, grupo, nome, unidade, opId, opQtd }
})
const op = recursos.find((r) => r.grupo === 'MO' && r.unidade === 'h' && !naCpu.has(r.id))
const eq = recursos.find((r) => r.grupo === 'MVE' && !naCpu.has(r.id)) ?? recursos.find((r) => r.grupo === 'MVE')
const [REC_ID, REC_COD, REC_REF] = sql(
  `select id || '|' || codigo || '|' || coalesce(codigo_referencia, '')
     from item_orcamentario where obra_id = '${OBRA}' and tipo = 'receita' order by codigo limit 1`
).split('|')
if (!CPU || !op || !eq || !REC_ID)
  throw new Error('a obra precisa de uma composição, de uma mão de obra por hora fora dela, de um equipamento e de uma receita')

// próximo código livre na obra, no mesmo nível (01.02 → 01.03…), para trocar o código e voltar
const codigosObra = new Set(lista(`select codigo from servico where obra_id = '${OBRA}'`))
const partes = COD.split('.')
let LIVRE = null
for (let n = Number(partes.at(-1)) + 1; n < 1000 && !LIVRE; n++) {
  const c = [...partes.slice(0, -1), String(n).padStart(partes.at(-1).length, '0')].join('.')
  if (!codigosObra.has(c)) LIVRE = c
}

// para desfazer no fim
const BIB_ANTES = sql(`select id from obras where empresa_id = '${EMPRESA}' and modalidade = 'biblioteca'`) || null
const ids = (tabela, obra) => new Set(obra ? lista(`select id from ${tabela} where obra_id = '${obra}'`) : [])
const antes = {
  serv: ids('servico', OBRA),
  rec: ids('recurso', OBRA),
  servBib: ids('servico', BIB_ANTES),
  recBib: ids('recurso', BIB_ANTES),
  precos: new Set(lista(`select id from recurso_preco where recurso_id = '${op.id}'`)),
  vigente: sql(`select id from recurso_preco where recurso_id = '${op.id}' and is_vigente`)
}
const desfazer = () => {
  const bib = sql(`select id from obras where empresa_id = '${EMPRESA}' and modalidade = 'biblioteca'`)
  const q = [
    // a composição volta ao código e ao grupo de antes (se o roteiro parou no meio da troca)
    `update servico set codigo = '${COD}', parent_id = ${PAI ? `'${PAI}'` : 'null'}
      where id = '${SERV}' and codigo <> '${COD}';`
  ]
  const novos = (tabela, obra, ja) => [...ids(tabela, obra)].filter((id) => !ja.has(id)).map((id) => `'${id}'`)
  const servNovos = [...novos('servico', OBRA, antes.serv), ...(bib && BIB_ANTES ? novos('servico', bib, antes.servBib) : [])]
  if (servNovos.length)
    q.push(
      `delete from cpu where servico_id in (${servNovos});`,
      `delete from servico where id in (${servNovos});`
    )
  if (bib && !BIB_ANTES) q.push(`delete from obras where id = '${bib}';`)
  const recNovos = [...novos('recurso', OBRA, antes.rec), ...(bib && BIB_ANTES ? novos('recurso', bib, antes.recBib) : [])]
  if (recNovos.length) q.push(`delete from recurso where id in (${recNovos});`)
  const precosNovos = lista(`select id from recurso_preco where recurso_id = '${op.id}'`)
    .filter((id) => !antes.precos.has(id))
    .map((id) => `'${id}'`)
  if (precosNovos.length) q.push(`delete from recurso_preco where id in (${precosNovos});`)
  if (antes.vigente)
    q.push(
      `update recurso_preco set is_vigente = false where recurso_id = '${op.id}' and id <> '${antes.vigente}';`,
      `update recurso_preco set is_vigente = true where id = '${antes.vigente}';`
    )
  q.push(
    `update recurso set operador_recurso_id = ${eq.opId ? `'${eq.opId}'` : 'null'},
       operador_quantidade = ${eq.opQtd || 1} where id = '${eq.id}';`,
    `update item_orcamentario set codigo_referencia = ${REC_REF ? `'${REC_REF}'` : 'null'} where id = '${REC_ID}';`
  )
  sql(q.join('\n'))
}

const browser = await chromium.launch()
let page = null
try {
  const contexto = () =>
    browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  page = await (await contexto()).newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.on('dialog', (d) => void d.accept()) // sair do editor com a linha nova: o navegador pergunta
  page.setDefaultTimeout(20000)
  const axe = async (nome, soDialogo = false) => {
    let b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    if (soDialogo) b = b.include('[role="dialog"]')
    const r = await b.analyze()
    check(`axe sem achados: ${nome}`, r.violations.length === 0, r.violations.map((v) => `${v.id} (${v.nodes.length})`).join(', '))
  }
  const entrar = async (pg, email) => {
    await pg.goto(BASE)
    await pg.locator('input[type="email"]').fill(email)
    await pg.locator('input[type="password"]').fill(SENHA)
    await pg.locator('button[type="submit"]').click()
    await pg.waitForFunction(() => !document.querySelector('input[type="password"]'), null, { timeout: 30000 })
    await pg.evaluate(
      ([empresa, obra]) => {
        const auth = Object.keys(localStorage).find((k) => k.endsWith('.auth.v1'))
        const prefixo = auth.slice(0, -'.auth.v1'.length)
        localStorage.setItem(`${prefixo}.scope.empresaId`, empresa)
        localStorage.setItem(`${prefixo}.scope.obraId`, obra)
        localStorage.removeItem(`${prefixo}.scope.obraAntesDaBiblioteca`)
        localStorage.setItem('infrawork.ui.theme', 'light')
      },
      [EMPRESA, OBRA]
    )
  }
  // a lista pesquisável pelo rótulo (com valor, o nome é "rótulo: valor"); ultima = a da linha que acabou de entrar
  const escolher = async (rotulo, texto, ultima = false) => {
    const listas = page.getByRole('button', { name: new RegExp(`^${rotulo.replace(/[()]/g, '\\$&')}(:|$)`) })
    await (ultima ? listas.last() : listas.first()).click()
    await page.getByRole('combobox', { name: `Buscar: ${rotulo}` }).fill(semAcento(texto))
    await page.getByRole('option', { name: re(texto) }).first().click()
  }
  await entrar(page, EMAIL)

  // ── 7. equipamento com o operador ──────────────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/orcamento/recursos`)
  await page.getByRole('button', { name: `Editar ${eq.nome}`, exact: true }).click()
  const dEq = page.getByRole('dialog').last()
  await escolher('Operador ou motorista', op.nome)
  await dEq.getByLabel('Por equipamento').fill('2')
  await page.screenshot({ path: `${S}/recurso-operador.png` })
  await axe('editar equipamento com o operador', true)
  await dEq.getByRole('button', { name: 'Salvar', exact: true }).click()
  await dEq.waitFor({ state: 'detached' })
  const linhaEq = page.getByRole('row').filter({ has: page.getByRole('button', { name: `Editar ${eq.nome}`, exact: true }) })
  await page.waitForTimeout(600)
  check('a lista de recursos mostra o operador do equipamento', limpo(await linhaEq.innerText()).includes(`com 2 × ${op.nome}`), limpo(await linhaEq.innerText()))
  const [opGravado, qtdGravada] = sql(`select operador_recurso_id || '|' || operador_quantidade from recurso where id = '${eq.id}'`).split('|')
  check('o operador ficou gravado no equipamento (2 por máquina)', opGravado === op.id && Number(qtdGravada) === 2, `${opGravado} × ${qtdGravada}`)

  // ── 5. mão de obra pelo salário ────────────────────────────────────────────────────────────────────────────
  await page.getByRole('button', { name: `Histórico de preços de ${op.nome}`, exact: true }).click()
  await page.getByRole('dialog').last().getByRole('button', { name: 'Novo preço' }).click()
  const dPreco = page.getByRole('dialog').last()
  await dPreco.getByRole('radio', { name: 'Calcular pelo salário' }).click()
  await dPreco.getByLabel('Salário mensal (R$)').fill('2800')
  await dPreco.getByLabel('Horas normais por mês').fill('220')
  await dPreco.getByLabel('Horas extras a 50% por mês').fill('20')
  await dPreco.getByLabel('Horas extras a 100% por mês').fill('8')
  await dPreco.getByLabel('Encargos (%)').fill('85')
  await dPreco.getByLabel('Encargos (%)').press('Tab')
  const conta = limpo(await dPreco.innerText())
  check('a conta aparece no diálogo: custo mensal 6.263,09 e valor por hora 25,25', conta.includes('6.263,09') && conta.includes('25,25'), conta.slice(0, 400))
  await page.screenshot({ path: `${S}/preco-pelo-salario.png` })
  await axe('novo preço pelo salário', true)
  await dPreco.getByRole('button', { name: 'Registrar preço' }).click()
  await page.waitForTimeout(1000)
  const [custo, salario, vigente] = sql(
    `select custo_unitario || '|' || coalesce(memoria->>'salario', '') || '|' || is_vigente
       from recurso_preco where recurso_id = '${op.id}' order by created_at desc limit 1`
  ).split('|')
  check('preço gravado pelo salário (25,2544), vigente, com a memória', Math.abs(Number(custo) - 25.2544) < 0.0001 && Number(salario) === 2800 && ['t', 'true'].includes(vigente), `${custo} | ${salario} | ${vigente}`)
  const hist = limpo(await page.getByRole('dialog').last().innerText())
  check('o histórico diz que o preço veio do salário', /salário/i.test(hist), hist.slice(0, 300))
  await page.screenshot({ path: `${S}/historico-salario.png` })
  await page.keyboard.press('Escape')

  // ── 6. trocar o código e voltar; enviar para a biblioteca; o operador entra com o equipamento ─────────────
  await page.goto(`${BASE}/orcamento/composicoes/${CPU}`)
  await page.locator('#c-prod').waitFor()
  const trocar = async (de, para, nome) => {
    await page.getByRole('button', { name: 'Trocar o código', exact: true }).first().click()
    const d = page.getByRole('dialog').last()
    await d.getByLabel('Código novo').fill(para)
    if (nome) {
      await page.screenshot({ path: `${S}/trocar-codigo.png` })
      await axe('trocar o código', true)
    }
    await d.getByRole('button', { name: 'Trocar o código', exact: true }).click()
    await page.getByText(`Código trocado de ${de} para ${para}.`).first().waitFor()
  }
  await trocar(COD, LIVRE, true)
  check('trocar o código grava sem criar outra composição', sql(`select codigo from servico where id = '${SERV}'`) === LIVRE && sql(`select count(*) from servico where obra_id = '${OBRA}' and codigo = '${COD}'`) === '0', LIVRE)
  await trocar(LIVRE, COD)
  check('e volta ao código de antes', sql(`select codigo from servico where id = '${SERV}'`) === COD)

  await page.getByRole('button', { name: 'Enviar para a biblioteca', exact: true }).click()
  const dEnv = page.getByRole('dialog').last()
  await dEnv.getByRole('heading', { name: 'Enviar para a biblioteca' }).waitFor()
  await page.waitForTimeout(1200) // confere os códigos da biblioteca
  const codBib = await dEnv.getByLabel('Código no destino').inputValue()
  await page.screenshot({ path: `${S}/enviar-biblioteca.png` })
  await axe('enviar para a biblioteca', true)
  await dEnv.getByRole('button', { name: 'Enviar para a biblioteca', exact: true }).click()
  await page.getByText(`Composição ${codBib} criada na biblioteca de equipes.`, { exact: false }).first().waitFor()
  const BIB = sql(`select id from obras where empresa_id = '${EMPRESA}' and modalidade = 'biblioteca'`)
  check(
    'enviar para a biblioteca grava a equipe lá, com os insumos',
    sql(
      `select count(*) from cpu_item ci join cpu c on c.id = ci.cpu_id join servico s on s.id = c.servico_id
        where s.obra_id = '${BIB}' and s.codigo = '${codBib}' and c.is_vigente`
    ) === String(naCpu.size),
    codBib
  )

  await page.getByRole('button', { name: 'Equipamento', exact: true }).first().click()
  await escolher('Recurso (equipamento)', eq.nome, true)
  await page.getByText(`${op.nome} entrou na mão de obra, junto com o equipamento.`).first().waitFor()
  const qtdOp = await page.getByLabel(`Quantidade de ${op.nome}`).first().inputValue()
  check('incluir o equipamento traz o operador (2 por máquina), com o aviso', Number(qtdOp.replace(/\./g, '').replace(',', '.')) === 2, qtdOp)
  await page.screenshot({ path: `${S}/editor-operador.png` })

  // ── 6. duplicar na lista de Composições (sai do editor sem salvar a linha nova) ──────────────────────────
  await page.goto(`${BASE}/orcamento/composicoes`)
  const linhaComp = page.getByRole('row').filter({ has: page.getByRole('cell', { name: COD, exact: true }) }).first()
  await linhaComp.getByRole('checkbox', { name: 'Selecionar a linha' }).click()
  await page.getByRole('button', { name: 'Duplicar', exact: true }).click()
  const dDup = page.getByRole('dialog').last()
  await page.waitForTimeout(1200)
  const sugerido = await dDup.getByLabel('Código no destino').inputValue()
  check('duplicar sugere o próximo código livre da obra', !!sugerido && sugerido !== COD && !codigosObra.has(sugerido), sugerido)
  await page.screenshot({ path: `${S}/duplicar.png` })
  await axe('duplicar composição', true)
  await dDup.getByRole('button', { name: 'Duplicar', exact: true }).click()
  await page.getByText(`Composição ${sugerido} criada nesta obra.`, { exact: false }).first().waitFor()
  check('a cópia ficou na obra com os mesmos insumos', sql(
    `select count(*) from cpu_item ci join cpu c on c.id = ci.cpu_id join servico s on s.id = c.servico_id
      where s.obra_id = '${OBRA}' and s.codigo = '${sugerido}' and c.is_vigente`
  ) === String(naCpu.size), sugerido)

  // ── 8. trazer da biblioteca ────────────────────────────────────────────────────────────────────────────────
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Trazer da biblioteca', exact: true }).click()
  const dTraz = page.getByRole('dialog').last()
  await dTraz.getByRole('textbox', { name: 'Buscar equipe na biblioteca' }).fill(codBib)
  await dTraz.getByRole('checkbox', { name: new RegExp(`^${codBib.replace(/\./g, '\\.')} `) }).first().check()
  const codObra = await dTraz.getByLabel(`Código na obra de ${codBib}`).inputValue()
  check('trazer sugere um código livre na obra', !!codObra && sql(`select count(*) from servico where obra_id = '${OBRA}' and codigo = '${codObra}'`) === '0', codObra)
  await page.screenshot({ path: `${S}/trazer-biblioteca.png` })
  await axe('trazer da biblioteca', true)
  await dTraz.getByRole('button', { name: 'Trazer 1 equipe' }).click()
  await page.getByText('1 composição trazida da biblioteca.', { exact: false }).first().waitFor()
  check('a equipe trazida ficou na obra, usando os recursos dela', sql(`select count(*) from servico where obra_id = '${OBRA}' and codigo = '${codObra}'`) === '1' && ids('recurso', OBRA).size === antes.rec.size, codObra)

  // ── 8. a página da biblioteca, a faixa, o menu e as telas que ela não tem ─────────────────────────────────
  const menuAntes = await page.getByRole('link', { name: 'Lucratividade', exact: true }).count()
  await page.goto(`${BASE}/orcamento/biblioteca`)
  await page.getByRole('button', { name: 'Abrir a biblioteca' }).waitFor()
  await page.waitForTimeout(800)
  check('a página da biblioteca conta equipes e recursos', /Equipes \(composições\)/i.test(limpo(await page.locator('body').innerText())))
  await page.screenshot({ path: `${S}/pagina-biblioteca.png` })
  await axe('página da biblioteca')
  await page.getByRole('button', { name: 'Abrir a biblioteca' }).click()
  await page.waitForURL(/\/orcamento\/composicoes$/)
  const faixa = page.getByRole('status').filter({ hasText: 'Biblioteca de equipes da empresa.' })
  await faixa.waitFor()
  check('na biblioteca, a faixa avisa e oferece a volta para a obra', limpo(await faixa.innerText()).includes(`Voltar para a obra ${NOME_OBRA}`), limpo(await faixa.innerText()))
  await page.waitForTimeout(600)
  const menuDepois = await page.getByRole('link', { name: 'Lucratividade', exact: true }).count()
  check('o menu esconde as telas que a biblioteca não tem', menuAntes > 0 && menuDepois === 0, `${menuAntes} → ${menuDepois}`)
  await page.screenshot({ path: `${S}/biblioteca-composicoes.png` })
  await axe('composições da biblioteca')
  await page.goto(`${BASE}/orcamento/obra/plan-orc`)
  await page.getByText('Esta tela não existe na biblioteca').first().waitFor()
  await page.screenshot({ path: `${S}/fora-da-biblioteca.png` })
  await axe('tela que a biblioteca não tem')
  await page.getByRole('button', { name: `Voltar para a obra ${NOME_OBRA}` }).first().click()
  const celula = page.getByLabel(`Código do órgão de ${REC_COD}`)
  await celula.waitFor()
  check('voltar sai da biblioteca e devolve a planilha da obra', (await page.getByText('Biblioteca de equipes da empresa.').count()) === 0)

  // ── 13. código do órgão na célula da planilha ──────────────────────────────────────────────────────────────
  await celula.fill('SICRO 4011276')
  await celula.press('Enter')
  await page.waitForTimeout(1000)
  check('código do órgão gravado pela célula da planilha', sql(`select codigo_referencia from item_orcamentario where id = '${REC_ID}'`) === 'SICRO 4011276')
  await page.screenshot({ path: `${S}/planilha-codigo-orgao.png` })
  await axe('planilha com o código do órgão')

  check('sem erro de página (adm)', erros.length === 0, erros.join(' | '))

  // ── 8. o engenheiro lê a biblioteca e não edita ────────────────────────────────────────────────────────────
  if (LEITOR) {
    const ctx2 = await contexto()
    const p2 = await ctx2.newPage()
    const erros2 = []
    p2.on('pageerror', (e) => erros2.push(String(e).slice(0, 200)))
    p2.setDefaultTimeout(20000)
    const anterior = page
    page = p2
    await entrar(p2, LEITOR)
    await p2.goto(`${BASE}/orcamento/biblioteca`)
    await p2.getByRole('button', { name: 'Abrir a biblioteca' }).click()
    const f2 = p2.getByRole('status').filter({ hasText: 'Biblioteca de equipes da empresa.' })
    await f2.waitFor()
    check('o engenheiro lê a biblioteca e é avisado de que só o administrador edita', limpo(await f2.innerText()).includes('Só o administrador da empresa edita a biblioteca'))
    await p2.waitForTimeout(800)
    const nova = p2.getByRole('button', { name: 'Nova composição' })
    check('o engenheiro não cria composição na biblioteca', (await nova.count()) === 0 || !(await nova.first().isEnabled()))
    await p2.screenshot({ path: `${S}/biblioteca-engenheiro.png` })
    check('sem erro de página (engenheiro)', erros2.length === 0, erros2.join(' | '))
    page = anterior
    await ctx2.close()
  }
} catch (e) {
  falhas++
  console.log(`✗ roteiro parou: ${String(e).slice(0, 400)}`)
  if (page) await page.screenshot({ path: `${S}/erro.png` }).catch(() => {})
} finally {
  await browser.close()
  desfazer()
  const sobra = [
    sql(`select count(*) from servico where obra_id = '${OBRA}'`) === String(antes.serv.size),
    sql(`select count(*) from recurso_preco where recurso_id = '${op.id}'`) === String(antes.precos.size),
    sql(`select codigo from servico where id = '${SERV}'`) === COD
  ]
  check('desfeito no fim: composições, preços e código como antes', sobra.every(Boolean), sobra.join(' '))
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
