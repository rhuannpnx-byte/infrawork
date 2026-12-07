// Parte Diária do SIGA no app de campo, de ponta a ponta no stack local: app (vite na 5183, com VITE_SUPABASE_URL do
// stack local) → função siga-campo → cópia local do SIGA (MySQL sigateste). Entra com o usuário do SIGA (login falso
// na 5599). Dois cenários: simulacao (confere e não grava) e ligada (grava a linha do dia de uma máquina e um período
// de pequeno porte, e confere as colunas). O que o roteiro grava, ele apaga no fim; com E2E_MANTER=1 os registros do
// InfraWork ficam (para conferir a tela Lançamentos no SIGA do web).
//   node scripts/siga-local/campo-parte-diaria.mjs <obra> <simulacao|ligada> <pasta das capturas>
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')

const [OBRA, MODO, S] = process.argv.slice(2)
const BASE = process.env.E2E_CAMPO_URL ?? 'http://localhost:5183'
const sql = (q) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'supabase_db_infrawork-web',
      'psql',
      '-U',
      'postgres',
      '-At',
      '-F',
      '|',
      '-c',
      q
    ],
    {
      encoding: 'utf8'
    }
  ).trim()
const mysql = (q) =>
  execFileSync(
    'docker',
    ['exec', 'sigateste', 'mysql', '-uroot', '-praiz-de-teste', 'siga', '-N', '-e', q],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }
  ).trim()
let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? 'ok    ' : 'FALHOU'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const maior = (tabela, coluna) => Number(mysql(`select coalesce(max(${coluna}), 0) from ${tabela}`))
const contagem = () =>
  mysql(
    'select concat((select count(*) from mvt_mve), "/", (select count(*) from mvt_equipamento_pequeno))'
  )
const modoNoServidor = (m) =>
  sql(`update integracao_obra set gravacao_parte_diaria = '${m}' where obra_id = '${OBRA}'`)

sql('delete from integracao_login_tentativa')
modoNoServidor(MODO)
const docsAntes = new Set(
  sql(`select id from integracao_documento where obra_id = '${OBRA}'`).split('\n').filter(Boolean)
)
const antes = contagem()
const mveAntes = maior('mvt_mve', 'mve_id')
const eppAntes = maior('mvt_equipamento_pequeno', 'equipamento_pequeno_id')

const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
  hasTouch: true
})
const page = await ctx.newPage()
const erros = []
page.on('pageerror', (e) => erros.push(String(e)))
page.on('dialog', (d) => d.accept())
page.setDefaultTimeout(15000)
const foto = (nome) => page.screenshot({ path: `${S}/pd_${MODO}_${nome}.png` })
const visivel = async (texto, timeout = 15000) => {
  try {
    await page.getByText(texto, { exact: false }).first().waitFor({ state: 'visible', timeout })
    return true
  } catch {
    return false
  }
}
const folha = () => page.getByRole('dialog').first()
const seletor = () => page.getByRole('dialog').last()
async function escolher(campo, item, raiz = page) {
  await raiz.getByRole('button', { name: campo }).first().click()
  await seletor().getByRole('button', { name: item }).first().click()
}
const axe = async (nome) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  const graves = r.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
  check(
    `axe: ${nome}`,
    graves.length === 0,
    graves.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target}`).join('; ')
  )
}
const tela = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ')

try {
  await page.goto(`${BASE}/login`)
  await page.fill('#email', 'apontador01')
  await page.fill('#senha', 'senha-certa')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  if (!(await visivel('Funciona sem sinal', 4000))) {
    await page.getByText('Selecionar obra').first().click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /6\.508/ })
      .first()
      .click()
  }
  const cartao = page.getByTestId('card-parte-diaria-siga')
  await cartao.waitFor()
  check(
    'home: cartão Parte Diária habilitado',
    await cartao.isEnabled(),
    (await cartao.innerText()).replace(/\s+/g, ' ')
  )
  await foto('1_home')
  await cartao.click()
  await page.waitForURL(`${BASE}/parte-diaria-siga`)
  if (MODO === 'simulacao') check('lista: aviso de simulação', await visivel('Simulação'))
  await axe('lista')

  // ── máquina por horímetro (MN-07: o SIGA sugere o início a partir do histórico) ──
  await page.getByRole('button', { name: 'Nova parte diária' }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step0`)
  await page.getByRole('button', { name: /^Equipamento/ }).click()
  await seletor().getByRole('button', { name: /MN-07/ }).waitFor()
  check(
    'equipamentos: os do chefe, de horímetro e de pequeno porte, sem o caminhão de terceiro',
    (await seletor().getByRole('button', { name: /PV-30/ }).count()) === 1 &&
      (await seletor().getByRole('button', { name: /CT-01/ }).count()) === 0
  )
  await foto('2_equipamentos')
  await seletor().getByRole('button', { name: /MN-07/ }).click()
  const continuar = page.getByRole('button', { name: /^Continuar para/ })
  await continuar.waitFor()
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].some(
        (b) => /^Continuar/.test(b.textContent ?? '') && b.disabled
      ),
    null,
    {
      timeout: 20000
    }
  )
  await foto('3_equipamento')
  await axe('equipamento')
  await continuar.click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step1`)
  await page.getByRole('button', { name: 'Adicionar linha' }).click()
  await folha().waitFor()
  // o início não é campo: é o que o SIGA sugere, só para ler
  const medicao = (await folha().innerText()).replace(/\s+/g, ' ')
  check(
    'linha: o início é o que o SIGA sugere (520)',
    /Início 520 /i.test(medicao) && /Sugerido pelo SIGA/.test(medicao),
    medicao.slice(-200)
  )
  await escolher(/^Obra/, /6\.508(?!-)/, folha())
  await escolher(/^Serviço/, /Escavacao de material/, folha())
  await escolher(/^Equipe/, /Escavacao 01/, folha())
  await page.getByLabel('Término').fill('528')
  await page.getByLabel('Hora de início').fill('07:00')
  await page.getByLabel('Hora de fim').fill('16:00')
  await foto('4_linha')
  await axe('linha')
  await folha()
    .getByRole('button', { name: /^Adicionar linha$/ })
    .click()
  check(
    'linhas: a linha entrou com a diferença',
    (await visivel('520 → 528')) && (await visivel('diferença 8')),
    (await tela()).slice(0, 240)
  )
  await foto('5_linhas')

  // A equipe é obrigatória em toda linha, também na fração (o SIGA exige ao salvar a grade do mês). A fração nova
  // herda a equipe da linha anterior; trocar a obra limpa o serviço e a equipe, e a linha não entra sem ela.
  await page.getByRole('button', { name: 'Adicionar fração do dia' }).click()
  await folha().waitFor()
  await escolher(/^Obra/, /Travessia urbana/, folha())
  await escolher(/^Serviço/, /Regularizacao de subleito/, folha())
  await page.getByLabel('Término').fill('533')
  await page.getByLabel('Hora de fim').fill('17:00')
  const equipe = folha().getByRole('button', { name: /^Equipe/ })
  check(
    'fração: a equipe é obrigatória (o rótulo leva o asterisco e não há mais "opcional na fração")',
    (await folha()
      .getByRole('button', { name: /^Equipe \*/ })
      .count()) === 1 &&
      (await equipe.innerText()).trim() === 'Selecionar…' &&
      (await folha().getByText('Opcional na fração').count()) === 0,
    (await equipe.innerText()).trim()
  )
  await folha()
    .getByRole('button', { name: /^Adicionar linha$/ })
    .click()
  const erroDaEquipe = folha().getByRole('alert').filter({ hasText: 'Escolha a equipe.' })
  check(
    'fração sem equipe: a linha não entra, e o erro aparece no campo da equipe',
    (await erroDaEquipe.count()) === 1 &&
      (await folha().getByRole('alert').count()) === 1 &&
      (await equipe.getAttribute('data-invalido')) === 'true' &&
      (await page.getByRole('button', { name: 'Excluir a linha 2' }).count()) === 0,
    (await folha().innerText()).replace(/\s+/g, ' ').slice(0, 260)
  )
  await equipe.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await foto('5b_fracao_sem_equipe')
  await axe('fração sem equipe')
  // com a equipe escolhida o erro some; a fração do roteiro não fica (o dia segue com a linha principal)
  await escolher(/^Equipe/, /Escavacao 01/, folha())
  check(
    'fração: com a equipe escolhida o erro some',
    (await folha().getByRole('alert').count()) === 0
  )
  await folha().getByRole('button', { name: 'Fechar' }).click()
  await folha().waitFor({ state: 'detached' })

  await page.getByRole('button', { name: /^Revisar e salvar/ }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step2`)
  const salvar = page.getByRole('button', { name: /^Salvar o (dia|período)/ })
  await salvar.waitFor()
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].some(
        (b) => /^Salvar o/.test(b.textContent ?? '') && b.disabled
      ),
    null,
    {
      timeout: 30000
    }
  )
  await foto('6_revisao')
  await axe('revisão')
  await salvar.click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/success`)
  const titulo = MODO === 'ligada' ? 'Parte diária gravada' : 'Parte diária simulada'
  check(`sucesso: "${titulo}"`, await visivel(titulo, 30000), (await tela()).slice(0, 220))
  await foto('7_sucesso')
  await axe('sucesso')

  // ── pequeno porte (PV-30): um período ──
  await page.getByRole('button', { name: 'Lançar outro equipamento' }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step0`)
  await escolher(/^Equipamento/, /PV-30/)
  await continuar.waitFor()
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].some(
        (b) => /^Continuar/.test(b.textContent ?? '') && b.disabled
      ),
    null,
    {
      timeout: 20000
    }
  )
  await continuar.click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step1`)
  await escolher(/^Obra/, /6\.508(?!-)/)
  await escolher(/^Serviço/, /Compactacao manual/)
  await foto('8_periodo')
  await axe('período')
  await page.getByRole('button', { name: /^Revisar e salvar/ }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step2`)
  await salvar.waitFor()
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].some(
        (b) => /^Salvar o/.test(b.textContent ?? '') && b.disabled
      ),
    null,
    {
      timeout: 30000
    }
  )
  await foto('9_periodo_revisao')
  await salvar.click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/success`)
  check(
    `sucesso do período: "${titulo}"`,
    await visivel(titulo, 30000),
    (await tela()).slice(0, 220)
  )
  await foto('10_periodo_sucesso')
} catch (e) {
  falhas++
  await page.screenshot({ path: `${S}/pd_${MODO}_erro.png` })
  console.log('FALHOU (exceção)', String(e.message).split('\n')[0])
  console.log('tela:', (await tela()).slice(0, 800))
}
await browser.close()

// o que ficou no servidor
const novos = sql(
  `select id || '|' || tipo || '|' || estado || '|' || coalesce(rotulo,'') from integracao_documento where obra_id = '${OBRA}' order by created_at`
)
  .split('\n')
  .filter(Boolean)
  .filter((l) => !docsAntes.has(l.split('|')[0]))
console.log('documentos novos:', novos)
const depois = contagem()
const tipos = novos
  .map((l) => l.split('|').slice(1, 3).join(':'))
  .sort()
  .join(',')
if (MODO !== 'ligada') {
  check(
    'servidor: os dois lançamentos ficaram registrados como simulados e nada foi gravado no SIGA',
    tipos === 'parte_diaria_epp:simulado,parte_diaria_mve:simulado' && antes === depois,
    `${tipos} | ${antes} → ${depois}`
  )
} else {
  check(
    'servidor: os dois lançamentos ficaram registrados como enviados',
    tipos === 'parte_diaria_epp:enviado,parte_diaria_mve:enviado',
    tipos
  )
  const linha = mysql(
    `select concat_ws('|', mve_mve_id, mve_obra_id, mve_servico_executado_id, mve_medicao_inicio, mve_medicao_termino, mve_km_real, mve_chefe_equipe_nome, mve_h_inicio, mve_h_fim, mve_cadastrador_nome, mve_deletado) from mvt_mve where mve_id > ${mveAntes} order by mve_id`
  )
  check(
    'SIGA: a linha do dia entrou com a máquina, a obra, o serviço, o início sugerido, o km real, o chefe e quem lançou',
    /^702\|1\|911\|520\|528\|[\d.]+\|Chefe Administrativo\|07:00:00\|16:00:00\|Apontador01-6\.508\|N$/.test(
      linha
    ),
    linha
  )
  const periodo = mysql(
    `select concat_ws('|', equipamento_pequeno_mve_id, equipamento_pequeno_obra_id, equipamento_pequeno_servico_executado_id, equipamento_pequeno_chefe_equipe_nome, cast(equipamento_valor as double), equipamento_pequeno_cadastrador_nome) from mvt_equipamento_pequeno where equipamento_pequeno_id > ${eppAntes} order by equipamento_pequeno_id`
  )
  check(
    'SIGA: o período do pequeno porte entrou com o valor calculado e quem lançou',
    /^801\|1\|914\|Chefe Administrativo\|[\d.]+\|Apontador01-6\.508$/.test(periodo) &&
      Number(periodo.split('|')[4]) > 0,
    periodo
  )
  // limpeza do que este roteiro gravou na cópia local
  mysql(
    `delete from mvt_mve where mve_id > ${mveAntes}; delete from mvt_equipamento_pequeno where equipamento_pequeno_id > ${eppAntes}`
  )
}
if (!process.env.E2E_MANTER)
  for (const l of novos) sql(`delete from integracao_documento where id = '${l.split('|')[0]}'`)
modoNoServidor('desligada')
console.log('erros de página', erros.slice(0, 3), '| SIGA no fim', contagem())
process.exit(falhas ? 1 : 0)
