// Sessão do navegador para os roteiros de tela: abre o web, entra e grava o escopo (empresa e obra).
//   E2E_EMAIL=… E2E_PASSWORD=… E2E_EMPRESA_ID=… E2E_OBRA_ID=… [E2E_URL=http://localhost:5174]
import ExcelJS from 'exceljs'
import { chromium } from 'playwright'

export const URL_BASE = process.env.E2E_URL ?? 'http://localhost:5174'

export async function abrirSessao({ largura = 1440, altura = 900, tema = 'light' } = {}) {
  const browser = await chromium.launch()
  // contexto explícito: o axe abre uma página auxiliar no mesmo contexto
  const contexto = await browser.newContext({ viewport: { width: largura, height: altura } })
  const page = await contexto.newPage()
  await page.addInitScript((t) => localStorage.setItem('infrawork.ui.theme', t), tema)
  await page.goto(URL_BASE)
  await page.locator('input[type="email"]').fill(process.env.E2E_EMAIL)
  await page.locator('input[type="password"]').fill(process.env.E2E_PASSWORD)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !document.querySelector('input[type="password"]'), null, {
    timeout: 20000
  })
  if (process.env.E2E_EMPRESA_ID && process.env.E2E_OBRA_ID) {
    await page.evaluate(
      ([empresa, obra]) => {
        const auth = Object.keys(localStorage).find((k) => k.endsWith('.auth.v1'))
        const prefixo = auth.slice(0, -'.auth.v1'.length)
        localStorage.setItem(`${prefixo}.scope.empresaId`, empresa)
        localStorage.setItem(`${prefixo}.scope.obraId`, obra)
      },
      [process.env.E2E_EMPRESA_ID, process.env.E2E_OBRA_ID]
    )
  }
  return { browser, page }
}

/**
 * Estados de tela que não são uma rota: o diálogo aberto até o ponto a conferir. O layout-telas.mjs os pede como
 * "rota#estado" e o acessibilidade-dialogos.mjs como cenário. Cada um parte da rota já aberta e devolve `false`
 * quando a obra não tem o que ele precisa.
 */
export const ESTADOS = {
  // Criar tarefas › Manual com um indireto mês a mês marcado (obra com item analítico ainda sem tarefa no plano)
  'criar-tarefas-mes-a-mes': async (page) => {
    const botao = page
      .getByRole('button', { name: 'Criar tarefas', exact: true })
      .filter({ visible: true })
      .first()
    await botao.waitFor({ timeout: 120000 })
    await botao.click()
    const dialogo = page.getByRole('dialog').last()
    await dialogo.getByRole('tab', { name: 'Manual' }).click()
    const caixa = dialogo
      .getByRole('row')
      .filter({ hasText: 'indireto mês a mês' })
      .getByRole('checkbox')
      .first()
    await caixa.waitFor({ timeout: 15000 }).catch(() => {})
    if (!(await caixa.count()) || !(await caixa.isEnabled())) return false
    await caixa.check()
    await dialogo
      .getByText(/indiretos? mês a mês selecionados?/)
      .first()
      .waitFor({ timeout: 5000 })
    return true
  },
  // Dividir em partes de uma tarefa (E2E_TAREFA_DIVIDIR = nome de uma tarefa com locais manuais ou sem locais)
  'dividir-partes': async (page) => {
    const nome = process.env.E2E_TAREFA_DIVIDIR
    if (!nome) return false
    await page
      .getByText('Cronograma em dia')
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 120000 })
    const tarefa = page.getByText(nome, { exact: true }).filter({ visible: true }).first()
    if (!(await tarefa.count())) return false
    await tarefa.click({ button: 'right' })
    await page.getByText('Dividir em partes…').filter({ visible: true }).first().click()
    await page.getByRole('dialog').last().getByText('1 · Esta tarefa').waitFor({ timeout: 10000 })
    return true
  },
  // trocar o serviço de uma tarefa de plano em edição (E2E_TAREFA_TROCAR = nome da tarefa no cronograma)
  'trocar-servico': async (page) => {
    const nome = process.env.E2E_TAREFA_TROCAR
    if (!nome) return false
    await page
      .getByText('Cronograma em dia')
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 120000 })
    const tarefa = page.getByText(nome, { exact: true }).filter({ visible: true }).first()
    if (!(await tarefa.count())) return false
    await tarefa.click({ button: 'right' })
    await page.getByText('Propriedades…').filter({ visible: true }).first().click()
    const botao = page.getByRole('dialog').last().getByRole('button', { name: 'Trocar serviço…' })
    await botao.waitFor({ timeout: 10000 })
    await botao.click()
    await page.getByRole('dialog', { name: /^Trocar serviço/ }).waitFor({ timeout: 10000 })
    return true
  },
  // aba Indireto das propriedades da tarefa mês a mês (E2E_TAREFA_INDIRETO = nome da tarefa no cronograma)
  'tarefa-indireto': async (page) => {
    // as páginas de outros módulos ficam vivas (escondidas): só o que está à vista
    const emDia = page.getByText('Cronograma em dia').filter({ visible: true }).first()
    await emDia.waitFor({ timeout: 120000 })
    const tarefa = page
      .getByText(process.env.E2E_TAREFA_INDIRETO ?? 'Administração local', { exact: true })
      .filter({ visible: true })
      .first()
    if (!(await tarefa.count())) return false
    await tarefa.click({ button: 'right' })
    await page.getByText('Propriedades…').filter({ visible: true }).first().click()
    const aba = page.getByRole('dialog').last().getByRole('tab', { name: 'Indireto' })
    await aba.waitFor({ timeout: 10000 })
    await aba.click()
    await page.waitForTimeout(600)
    return true
  },
  // importação de demandas com a árvore montada: uma planilha de TRO pequena, gerada aqui (duas abas, três itens)
  'importar-demandas': async (page) => {
    const botao = page.getByRole('button', { name: 'Importar planilha', exact: true }).first()
    if (!(await botao.count()) || !(await botao.isEnabled().catch(() => false))) return false
    await botao.click()
    const wb = new ExcelJS.Workbook()
    const cab = ['RODOVIA', 'SENTIDO', 'KM INICIAL', 'ELEMENTO', 'AÇÃO', 'Nº TRO', 'DATA LIMITE']
    const abas = {
      'Equipe Roçada': [['BR 060', 'NORTE', 165.2, 'VEGETAÇÃO', 'ROÇAR', 91000001, '20/12/2026']],
      'Equipe Poda': [
        ['BR 060', 'SUL', 170.4, 'ÁRVORE', 'PODAR', 91000001, '20/12/2026'],
        ['BR 060', 'CC', 171.1, 'ÁRVORE', 'PODAR', 91000002, '22/12/2026']
      ]
    }
    for (const [nome, linhas] of Object.entries(abas)) {
      const ws = wb.addWorksheet(nome)
      ws.addRow(cab)
      for (const l of linhas) ws.addRow(l)
    }
    const buffer = Buffer.from(await wb.xlsx.writeBuffer())
    await page.getByRole('dialog').last().locator('input[type="file"]').setInputFiles({
      name: 'TROs-axe.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer
    })
    await page.getByRole('dialog').last().getByRole('table').first().waitFor({ timeout: 15000 })
    await page.waitForTimeout(500)
    return true
  },
  // edição de um equipamento: o campo do operador ou motorista (só aparece em recurso do grupo Equipamento)
  'editar-equipamento': async (page) => {
    const linha = page.getByRole('row').filter({ hasText: 'Equipamento' }).first()
    await linha.waitFor({ timeout: 20000 }).catch(() => {})
    const editar = linha.getByRole('button', { name: 'Editar ', exact: false }).first()
    if (!(await editar.count())) return false
    await editar.click()
    await page
      .getByRole('dialog')
      .last()
      .getByText('Operador ou motorista')
      .first()
      .waitFor({ timeout: 10000 })
    return true
  },
  // novo preço de uma mão de obra por hora, no modo "Calcular pelo salário" (abre por cima do histórico)
  'preco-pelo-salario': async (page) => {
    const linha = page.getByRole('row').filter({ hasText: 'Mão de obra' }).first()
    await linha.waitFor({ timeout: 20000 }).catch(() => {})
    const historico = linha.getByRole('button', { name: 'Histórico de preços de ', exact: false })
    if (!(await historico.count())) return false
    await historico.first().click()
    const novo = page.getByRole('dialog').last().getByRole('button', { name: 'Novo preço' })
    await novo.waitFor({ timeout: 10000 })
    if (!(await novo.isEnabled().catch(() => false))) return false
    await novo.click()
    const modo = page
      .getByRole('dialog')
      .last()
      .getByRole('radio', { name: 'Calcular pelo salário' })
    await modo.waitFor({ timeout: 10000 }).catch(() => {})
    if (!(await modo.count())) return false
    await modo.click()
    await page.waitForTimeout(300)
    return true
  },
  // "Definir classe" nos recursos marcados: marca a primeira linha e abre pela barra da seleção
  'definir-classe': async (page) => {
    const caixa = page.getByRole('checkbox', { name: 'Selecionar a linha' }).first()
    await caixa.waitFor({ timeout: 20000 }).catch(() => {})
    if (!(await caixa.count())) return false
    await caixa.check()
    await page.getByRole('button', { name: 'Definir classe' }).click()
    await page
      .getByRole('dialog')
      .getByText('Definir classe gerencial')
      .first()
      .waitFor({ timeout: 10000 })
    return true
  },
  // a janela de quantidades de um eixo, aberta num dos modos de importação ('Importar modelo…' ou 'Planilha do cliente…')
  ...Object.fromEntries(
    [
      ['quantidades-modelo', 'Importar modelo…'],
      ['quantidades-cliente', 'Planilha do cliente…']
    ].map(([chave, rotulo]) => [
      chave,
      async (page) => {
        const abrir = page.getByRole('button', { name: 'Quantidades de ', exact: false }).first()
        if (!(await abrir.count())) return false
        await abrir.click()
        const modo = page
          .getByRole('dialog')
          .last()
          .getByRole('button', { name: rotulo, exact: true })
        await modo.waitFor({ timeout: 10000 })
        if (!(await modo.isEnabled().catch(() => false))) return false
        await modo.click()
        await page.waitForTimeout(500)
        return true
      }
    ])
  )
}
