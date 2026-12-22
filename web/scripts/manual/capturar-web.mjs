// Capturas de tela do manual do sistema web. Cada captura é uma rota e, se preciso, os passos até o estado da tela.
//   MANUAL_EMAIL=… MANUAL_SENHA=… MANUAL_EMPRESA=… MANUAL_OBRA=… node scripts/manual/capturar-web.mjs [fase] [nomes]
// A fase "base" pede a obra com linha de base vigente; a fase "edicao", um plano em edição sem vigente (é quando o
// orçamento e o cronograma aceitam alterações); a fase "conserva", a obra de conserva montada por demo-conserva.mjs.
// Sem nomes, tira todas as capturas da fase.
import { mkdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { abrir, login, URL, assentar } from './navegador.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const SAIDA = join(AQUI, 'imagens/web')
const ARQUIVOS = join(AQUI, 'saida')
mkdirSync(SAIDA, { recursive: true })
const [fase = 'base', filtro] = process.argv.slice(2)
const pedidas = filtro ? new Set(filtro.split(',')) : null

const ir = async (page, rota) => {
  await page.goto(`${URL}${rota}`)
  await assentar(page, 1600)
}
const dialogo = (page) => page.getByRole('dialog').last()
/** A grade da composição mês a mês da "Administração local" (indireto analítico do seed-cronograma.mjs). */
const abrirAdministracaoLocal = async (page) => {
  await ir(page, '/orcamento/obra/indireto')
  await page.getByRole('button', { name: 'Administração local', exact: true }).first().click()
  await page.getByRole('region', { name: 'Grade da composição mês a mês' }).waitFor({ timeout: 20000 })
  await assentar(page, 1500)
}
/** A caixa do diálogo ou do painel lateral, sem o fundo da página (recorte mais legível no PDF). */
const caixa = (page) => dialogo(page).locator('[tabindex="-1"]').first()
const clicar = async (page, nome, opcoes = {}) => {
  await page.getByRole('button', { name: nome, exact: opcoes.exact ?? false }).first().click()
  await page.waitForTimeout(opcoes.espera ?? 900)
}
/** Captura a tela inteira, ou só o elemento (diálogo, painel) com uma margem. */
async function foto(page, nome, alvo, { ateOConteudo = false } = {}) {
  const arquivo = join(SAIDA, `${nome}.jpg`)
  if (!alvo) {
    await page.screenshot({ path: arquivo, type: 'jpeg', quality: 88 })
    return
  }
  const caixa = await alvo.boundingBox()
  // painel lateral mais alto que o conteúdo: corta logo abaixo do último elemento
  if (ateOConteudo)
    caixa.height = await alvo.evaluate((el) => {
      const topo = el.getBoundingClientRect().top
      const fim = Math.max(...[...el.querySelectorAll('*')].map((x) => x.getBoundingClientRect().bottom))
      return Math.min(el.getBoundingClientRect().height, fim - topo + 12)
    })
  const m = 10
  await page.screenshot({
    path: arquivo,
    type: 'jpeg',
    quality: 90,
    clip: {
      x: Math.max(0, caixa.x - m),
      y: Math.max(0, caixa.y - m),
      width: caixa.width + 2 * m,
      height: caixa.height + 2 * m
    }
  })
}

const BASE = {
  inicio: async (p) => {
    await ir(p, '/')
    await foto(p, 'inicio')
  },
  'seletor-obra': async (p) => {
    await ir(p, '/')
    await p.locator('button[title*="trocar empresa ou obra"], button[title="Trocar empresa ou obra"]').first().click()
    await p.waitForTimeout(900)
    await foto(p, 'seletor-obra', dialogo(p))
  },
  busca: async (p) => {
    await ir(p, '/')
    await p.keyboard.press('Control+k')
    await p.waitForTimeout(500)
    await p.keyboard.type('prod')
    await p.waitForTimeout(700)
    await foto(p, 'busca', dialogo(p))
  },
  configuracoes: async (p) => {
    await ir(p, '/')
    await clicar(p, 'Configurações', { exact: true })
    await foto(p, 'configuracoes', dialogo(p))
  },
  'conectar-ia': async (p) => {
    await ir(p, '/')
    await clicar(p, 'Menu do usuário')
    await p.getByText('Conectar IA, tokens e status').click()
    await p.waitForTimeout(1500)
    await foto(p, 'conectar-ia', dialogo(p))
  },
  usuarios: async (p) => {
    await ir(p, '/gerencial/usuarios')
    await foto(p, 'usuarios')
  },
  'usuario-novo': async (p) => {
    await ir(p, '/gerencial/usuarios')
    await clicar(p, 'Novo usuário')
    await foto(p, 'usuario-novo', dialogo(p))
  },
  obras: async (p) => {
    await ir(p, '/gerencial/obras')
    await foto(p, 'obras')
  },
  'obra-detalhe': async (p) => {
    await ir(p, `/gerencial/obras/${process.env.MANUAL_OBRA}`)
    await foto(p, 'obra-detalhe')
  },
  frota: async (p) => {
    await ir(p, '/gerencial/frota')
    await foto(p, 'frota')
  },
  permissoes: async (p) => {
    // uma mudança escolhida e não salva, para a lista "O que muda ao salvar" aparecer; nada é gravado
    await ir(p, '/gerencial/permissoes')
    await p.getByLabel('Engenheiro em Orçamento').selectOption('ver')
    await p.waitForTimeout(400)
    await foto(p, 'permissoes')
  },
  'planejamento-visao': async (p) => {
    await ir(p, '/planejamento')
    await foto(p, 'planejamento-visao')
  },
  parametrizacao: async (p) => {
    await ir(p, '/planejamento/parametrizacao')
    await foto(p, 'parametrizacao')
  },
  calendario: async (p) => {
    await ir(p, '/planejamento/calendario')
    await foto(p, 'calendario')
  },
  equipes: async (p) => {
    await ir(p, '/planejamento/equipes')
    await foto(p, 'equipes')
  },
  locais: async (p) => {
    await ir(p, '/planejamento/trechos')
    await foto(p, 'locais')
  },
  quantidades: async (p) => {
    await ir(p, '/planejamento/trechos')
    await p.getByRole('button', { name: /serviços, versão/ }).first().click()
    await p.waitForTimeout(1800)
    await foto(p, 'quantidades', dialogo(p))
  },
  cronograma: async (p) => {
    await ir(p, '/planejamento/cronograma')
    await p.getByText('Cronograma em dia').first().waitFor({ timeout: 120000 })
    await assentar(p, 1500)
    await foto(p, 'cronograma')
  },
  tarefa: async (p) => {
    await ir(p, '/planejamento/cronograma')
    await p.getByText('Cronograma em dia').first().waitFor({ timeout: 120000 })
    await assentar(p, 1000)
    await p.getByText('Base T1', { exact: true }).first().click({ button: 'right' })
    await p.waitForTimeout(500)
    await p.getByText('Propriedades…').first().click()
    await p.waitForTimeout(1500)
    await foto(p, 'tarefa', dialogo(p))
  },
  'tempo-caminho': async (p) => {
    await ir(p, '/planejamento/tempo-caminho')
    await p.getByText('Cronograma em dia').first().waitFor({ timeout: 120000 }).catch(() => {})
    await assentar(p, 2000)
    await foto(p, 'tempo-caminho')
  },
  'curva-s': async (p) => {
    await ir(p, '/planejamento/curva-s')
    await foto(p, 'curva-s')
  },
  histograma: async (p) => {
    await ir(p, '/planejamento/recursos')
    await assentar(p, 2500)
    await foto(p, 'histograma')
  },
  comparar: async (p) => {
    await ir(p, '/planejamento/comparar')
    const selects = p.locator('main select:visible')
    await selects.nth(0).selectOption({ label: 'Plano executivo — rev. (linha de base)' })
    await selects.nth(1).selectOption({ label: 'Plano executivo (linha de base)' })
    await assentar(p, 2000)
    await foto(p, 'comparar')
  },
  // o lançamento é um modal da página Produção
  lancar: async (p) => {
    await ir(p, '/acompanhamento/producao')
    await clicar(p, 'Lançar produção', { espera: 1500 })
    await foto(p, 'lancar')
  },
  'lancar-lote': async (p) => {
    await ir(p, '/acompanhamento/producao')
    await clicar(p, 'Lançar produção', { espera: 1500 })
    await p.getByRole('tab', { name: 'Em lote' }).click()
    await p.waitForTimeout(1200)
    await foto(p, 'lancar-lote')
  },
  'importar-producao': async (p) => {
    const arquivo = join(ARQUIVOS, 'producao-exemplo.xlsx')
    if (!existsSync(arquivo)) throw new Error('falta saida/producao-exemplo.xlsx (gerar-planilhas.py)')
    await ir(p, '/acompanhamento/producao')
    await clicar(p, 'Importar planilha')
    await dialogo(p).locator('input[type="file"]').setInputFiles(arquivo)
    await p.waitForTimeout(2500)
    await foto(p, 'importar-producao', dialogo(p))
  },
  producao: async (p) => {
    await ir(p, '/acompanhamento/producao')
    await foto(p, 'producao')
  },
  viagens: async (p) => {
    await ir(p, '/acompanhamento/viagens')
    await foto(p, 'viagens')
  },
  'ficha-viagens': async (p) => {
    await ir(p, '/acompanhamento/viagens')
    await p.getByRole('row').nth(1).click()
    await p.waitForTimeout(1800)
    await foto(p, 'ficha-viagens', dialogo(p))
  },
  dashboard: async (p) => {
    await ir(p, '/acompanhamento')
    await assentar(p, 2500)
    await foto(p, 'dashboard')
  },
  // a seção aberta é mais alta que a tela: janela alta e a seção no meio, abaixo da barra de filtros
  'dashboard-consumo': async (p) => {
    await p.setViewportSize({ width: 1440, height: 1800 })
    await ir(p, '/acompanhamento')
    await p.getByRole('radio', { name: '90 dias' }).click()
    const bloco = p.locator('section[aria-label="Materiais e combustível"]')
    await bloco.scrollIntoViewIfNeeded()
    await assentar(p, 2500)
    // abre o detalhe de cada linha (o botão aberto passa a se chamar "Fechar o detalhe…")
    const abrir = bloco.getByRole('button', { name: /^Abrir o detalhe/ })
    for (let i = 0; i < 8 && (await abrir.count()) > 0; i++) {
      await abrir.first().click()
      await p.waitForTimeout(300)
    }
    await bloco.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await p.waitForTimeout(400)
    await foto(p, 'dashboard-consumo', bloco)
    await p.setViewportSize({ width: 1440, height: 900 })
  },
  'calendario-producao': async (p) => {
    await ir(p, '/acompanhamento/calendario')
    await foto(p, 'calendario-producao')
  },
  comparativo: async (p) => {
    await ir(p, '/acompanhamento/comparativo')
    await foto(p, 'comparativo')
  },
  'curva-servico': async (p) => {
    await ir(p, '/acompanhamento/comparativo')
    await p.getByText(/Compactação de aterros/).first().click()
    await p.waitForTimeout(1800)
    await foto(p, 'curva-servico')
  },
  'valor-agregado': async (p) => {
    await ir(p, '/acompanhamento/valor-agregado')
    await assentar(p, 2000)
    await foto(p, 'valor-agregado')
  },
  fotos: async (p) => {
    await ir(p, '/acompanhamento/fotos')
    await p
      .waitForFunction(
        () =>
          [...document.querySelectorAll('main img:not(.leaflet-tile)')].filter((i) => i.naturalWidth > 0).length >= 6,
        null,
        { timeout: 30000 }
      )
      .catch(() => console.log('  (miniaturas não carregaram)'))
    await assentar(p, 2500)
    await foto(p, 'fotos')
  },
  performance: async (p) => {
    await ir(p, '/acompanhamento/performance')
    await assentar(p, 2000)
    await foto(p, 'performance')
  },
  transporte: async (p) => {
    await ir(p, '/acompanhamento/transporte')
    await foto(p, 'transporte')
  },
  alertas: async (p) => {
    await ir(p, '/acompanhamento/alertas')
    await clicar(p, 'Recalcular', { espera: 4000 })
    await assentar(p, 1500)
    await foto(p, 'alertas')
  },
  // linha de base no modo Controle: só nome e quantidade na grade, para caberem "% exec." e "Prev. término"
  'cronograma-controle': async (p) => {
    await ir(p, '/planejamento/cronograma')
    const chave = await p.evaluate(() => {
      const auth = Object.keys(localStorage).find((k) => k.endsWith('.auth.v1'))
      return auth.slice(0, -'.auth.v1'.length) + '.cronograma.ui.v2'
    })
    const antes = await p.evaluate((k) => localStorage.getItem(k), chave)
    await p.evaluate(
      ([k, v]) => {
        const s = JSON.parse(v ?? '{"state":{},"version":4}')
        s.state.colunas = ['nome', 'quantidade']
        s.state.larguraGrade = null
        localStorage.setItem(k, JSON.stringify(s))
      },
      [chave, antes]
    )
    await ir(p, '/planejamento/cronograma')
    await p.getByText('Cronograma em dia').first().waitFor({ timeout: 120000 })
    await assentar(p, 1500)
    await foto(p, 'cronograma-controle')
    // devolve a grade ao que era, para as capturas seguintes
    await p.evaluate(
      ([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)),
      [chave, antes]
    )
  }
}

const EDICAO = {
  'orcamento-visao': async (p) => {
    await ir(p, '/orcamento/obra')
    await foto(p, 'orcamento-visao')
  },
  'plan-orc': async (p) => {
    await ir(p, '/orcamento/obra/plan-orc')
    await assentar(p, 1500)
    await foto(p, 'plan-orc')
  },
  'importar-orcamento': async (p) => {
    const arquivo = join(ARQUIVOS, 'orcamento-exemplo.xlsx')
    if (!existsSync(arquivo)) throw new Error('falta saida/orcamento-exemplo.xlsx')
    await ir(p, '/orcamento/obra/plan-orc')
    await clicar(p, 'Importar planilha')
    await dialogo(p).locator('input[type="file"]').setInputFiles(arquivo)
    await p.waitForTimeout(2500)
    await foto(p, 'importar-orcamento', dialogo(p))
  },
  rateio: async (p) => {
    await ir(p, '/orcamento/obra/plan-orc')
    await p.getByText('Sarjeta triangular de concreto STC 02').first().hover()
    await p.getByRole('button', { name: 'Mais ações de 03.01' }).first().click({ force: true })
    await p.waitForTimeout(500)
    await p.getByRole('menuitem', { name: /Ratear|rateio/ }).first().click()
    await p.waitForTimeout(1200)
    await foto(p, 'rateio', dialogo(p))
  },
  'servico-painel': async (p) => {
    await ir(p, '/orcamento/obra/plan-orc')
    await p.getByText('Compactação de aterros a 100% PN', { exact: true }).first().dblclick()
    await p.waitForTimeout(1500)
    await foto(p, 'servico-painel', dialogo(p))
  },
  /** A aba Resultado, que abre na visão por serviço. */
  lucratividade: async (p) => {
    await ir(p, '/orcamento/obra/lucratividade')
    await p.getByRole('region', { name: 'Tabela do resultado por serviço' }).waitFor({ timeout: 20000 })
    await assentar(p, 900)
    await foto(p, 'lucratividade')
  },
  /** A visão por item no recorte de um ano (o último do plano), com o primeiro item aberto. */
  'lucratividade-ano': async (p) => {
    await ir(p, '/orcamento/obra/lucratividade')
    await p
      .getByRole('radiogroup', { name: 'Visão do resultado' })
      .getByRole('radio', { name: 'Itens da planilha' })
      .click()
    const periodo = p.getByRole('radiogroup', { name: 'Período do resultado' })
    await periodo.getByRole('radio').last().click()
    await p.getByRole('button', { name: /^Abrir o item / }).first().click()
    await assentar(p, 900)
    await foto(p, 'lucratividade-ano', p.getByRole('region', { name: 'Resultado por item', exact: true }))
  },
  'lucratividade-mes-a-mes': async (p) => {
    await ir(p, '/orcamento/obra/lucratividade?aba=mes')
    await p.getByRole('region', { name: 'Tabela do mês a mês' }).waitFor({ timeout: 20000 })
    await assentar(p, 900)
    await foto(p, 'lucratividade-mes-a-mes', p.getByRole('region', { name: 'Mês a mês', exact: true }))
  },
  /** O mês a mês por serviço na medida Resultado (com a linha Resultado %). */
  'lucratividade-mes-a-mes-servico': async (p) => {
    await ir(p, '/orcamento/obra/lucratividade?aba=servicos')
    await p.getByRole('region', { name: 'Tabela do mês a mês por serviço' }).waitFor({ timeout: 20000 })
    await p
      .getByRole('radiogroup', { name: 'Medida do mês a mês por serviço' })
      .getByRole('radio', { name: 'Resultado' })
      .click()
    await assentar(p, 900)
    await foto(
      p,
      'lucratividade-mes-a-mes-servico',
      p.getByRole('region', { name: 'Mês a mês por serviço', exact: true })
    )
  },
  recursos: async (p) => {
    await ir(p, '/orcamento/recursos')
    await foto(p, 'recursos')
  },
  // classe gerencial: a sugestão pela descrição (prévia, sem gravar) e a lista da empresa
  'recursos-sugerir': async (p) => {
    await ir(p, '/orcamento/recursos')
    await clicar(p, 'Sugerir classes')
    const d = p.getByRole('dialog', { name: 'Sugerir classes pela descrição' })
    await d.waitFor({ timeout: 10000 })
    await assentar(p, 700)
    await foto(p, 'recursos-sugerir', d)
    await p.keyboard.press('Escape')
  },
  'recursos-classes': async (p) => {
    await ir(p, '/orcamento/recursos')
    await clicar(p, 'Classes gerenciais')
    const d = p.getByRole('dialog', { name: 'Classes gerenciais' })
    await d.getByRole('textbox', { name: 'Nome da classe 1', exact: true }).waitFor({ timeout: 10000 })
    await assentar(p, 700)
    await foto(p, 'recursos-classes', d)
    await p.keyboard.press('Escape')
  },
  composicoes: async (p) => {
    await ir(p, '/orcamento/composicoes')
    await foto(p, 'composicoes')
  },
  'composicao-editor': async (p) => {
    await ir(p, '/orcamento/composicoes')
    await p.getByText(/Base de brita graduada/).first().click()
    await assentar(p, 1800)
    await foto(p, 'composicao-editor')
  },
  servicos: async (p) => {
    await ir(p, '/orcamento/servicos')
    await p.getByText(/Base de brita graduada/).first().click().catch(() => {})
    await assentar(p, 1500)
    await foto(p, 'servicos')
  },
  indireto: async (p) => {
    await ir(p, '/orcamento/obra/indireto')
    await foto(p, 'indireto')
  },
  // composição mês a mês da "Administração local" (indireto analítico do seed-cronograma.mjs)
  'indireto-grade': async (p) => {
    await abrirAdministracaoLocal(p)
    await foto(p, 'indireto-grade')
  },
  // linhas calculadas pelo efetivo (café, almoço, jantar e alojamento do seed-cronograma.mjs), com o plano calculado
  'indireto-efetivo': async (p) => {
    await abrirAdministracaoLocal(p)
    await clicar(p, 'Recolher todos', { exact: true })
    for (const g of ['Aluguéis', 'Alimentação'])
      await p.getByRole('button', { name: new RegExp(`^Expandir o grupo \\d+ ${g}$`) }).click()
    await assentar(p, 900)
    await foto(p, 'indireto-efetivo')
  },
  'indireto-regra': async (p) => {
    await abrirAdministracaoLocal(p)
    await p.getByRole('button', { name: /^Ações da linha [\d.]+ Almoço$/ }).click()
    await p.getByRole('menuitem', { name: 'Mudar a conta pelo efetivo…' }).click()
    await assentar(p, 900)
    await foto(p, 'indireto-regra', caixa(p))
    await p.keyboard.press('Escape')
  },
  'indireto-efetivo-dialogo': async (p) => {
    await abrirAdministracaoLocal(p)
    await clicar(p, 'Efetivo…', { exact: true })
    await foto(p, 'indireto-efetivo-dialogo', caixa(p))
    await p.keyboard.press('Escape')
  },
  // aba Indireto das propriedades da tarefa mês a mês
  'indireto-tarefa': async (p) => {
    await ir(p, '/planejamento/cronograma')
    await p.getByText('Cronograma em dia').first().waitFor({ timeout: 120000 })
    await assentar(p, 1000)
    await p.getByText('Administração local', { exact: true }).first().click({ button: 'right' })
    await p.waitForTimeout(500)
    await p.getByText('Propriedades…').first().click()
    await p.waitForTimeout(1500)
    await dialogo(p).getByRole('tab', { name: 'Indireto' }).click()
    await p.waitForTimeout(900)
    await foto(p, 'indireto-tarefa', dialogo(p))
  },
  taxas: async (p) => {
    await ir(p, '/orcamento/taxas')
    if (await p.getByText('Ativa', { exact: true }).count() === 0) {
      await clicar(p, 'Nova taxa')
      await dialogo(p).getByRole('button', { name: 'Criar taxa' }).click()
      await assentar(p, 1500)
    }
    await foto(p, 'taxas')
  },
  aditivos: async (p) => {
    await ir(p, '/orcamento/obra/aditivos')
    await p.getByText(/Aditivo 1/).first().click().catch(() => {})
    await assentar(p, 1500)
    await foto(p, 'aditivos')
  },
  reajustes: async (p) => {
    await ir(p, '/orcamento/obra/reajustes')
    await p.getByText(/Reajuste 1|Reajuste anual/).first().click().catch(() => {})
    await assentar(p, 1500)
    await foto(p, 'reajustes')
  },
  'criar-tarefas': async (p) => {
    await ir(p, '/planejamento/cronograma')
    await p.getByText('Cronograma em dia').first().waitFor({ timeout: 120000 })
    await clicar(p, 'Criar tarefas', { espera: 1800 })
    await foto(p, 'criar-tarefas', dialogo(p))
  },
  escopo: async (p) => {
    await ir(p, '/planejamento/cronograma')
    await p.getByText('Cronograma em dia').first().waitFor({ timeout: 120000 })
    await clicar(p, 'Escopo', { exact: true })
    await p.getByText('do valor orçado já está em tarefas').waitFor({ timeout: 20000 })
    // abre um serviço que ainda tem quantidade a distribuir, para mostrar as tarefas dele
    await p.getByRole('complementary', { name: 'Escopo distribuído' }).getByText(/Imprimação/).first().click()
    await assentar(p, 900)
    await foto(p, 'escopo')
    await clicar(p, 'Recolher o escopo')
  },
  'travar-linha-de-base': async (p) => {
    await ir(p, '/planejamento/cronograma')
    await p.getByText('Cronograma em dia').first().waitFor({ timeout: 120000 })
    await clicar(p, 'Travar como linha de base', { espera: 1200 })
    await foto(p, 'travar-linha-de-base', dialogo(p))
  },
  'importar-quantidades': async (p) => {
    const arquivo = join(ARQUIVOS, 'quantidades-exemplo.xlsx')
    if (!existsSync(arquivo)) throw new Error('falta saida/quantidades-exemplo.xlsx')
    await ir(p, '/planejamento/trechos')
    await clicar(p, 'Importar quantidades')
    const escolha = p.waitForEvent('filechooser')
    await dialogo(p).getByRole('button', { name: 'Escolher planilha' }).click()
    await (await escolha).setFiles(arquivo)
    await p.waitForTimeout(2500)
    await clicar(p, /Continuar|Avançar|Próximo/, { espera: 1500 }).catch(() => {})
    await foto(p, 'importar-quantidades', dialogo(p))
  }
}

// Obra de conserva (demo-conserva.mjs): MANUAL_OBRA é a obra "Conserva de exemplo", com os lançamentos de novembro
// de 2026. A planilha da importação é a exportada pela própria tela, com três linhas mexidas para a prévia mostrar
// um aviso, um nome fora do padrão e um erro.
const MES_CONSERVA = '2026-11'
async function mesConserva(p) {
  await ir(p, '/acompanhamento/conserva')
  await p.locator('input[type="month"]').fill(MES_CONSERVA)
  await assentar(p, 1500)
}
const CONSERVA = {
  'conserva-modalidade': async (p) => {
    await ir(p, `/gerencial/obras/${process.env.MANUAL_OBRA}`)
    await clicar(p, 'Editar dados', { espera: 1500 })
    await foto(p, 'conserva-modalidade', dialogo(p))
  },
  'conserva-cadastro': async (p) => {
    await ir(p, '/planejamento/parametrizacao')
    await assentar(p, 1500)
    await foto(p, 'conserva-cadastro')
  },
  'conserva-frente': async (p) => {
    await ir(p, '/planejamento/parametrizacao')
    await p.getByRole('button', { name: 'Editar a frente Remendos' }).click()
    await p.waitForTimeout(1200)
    await foto(p, 'conserva-frente', dialogo(p))
  },
  'conserva-servico': async (p) => {
    await ir(p, '/planejamento/parametrizacao')
    await p.getByRole('button', { name: 'Editar o serviço Roçada mecanizada' }).click()
    await p.waitForTimeout(1200)
    await foto(p, 'conserva-servico', dialogo(p))
  },
  'conserva-lados-marcos': async (p) => {
    await ir(p, '/planejamento/trechos')
    await p.getByRole('button', { name: 'Lados e marcos de km de BR-060' }).click()
    await p.getByText(/marcos gravados/).first().waitFor({ timeout: 20000 })
    await assentar(p, 3500)
    await foto(p, 'conserva-lados-marcos', dialogo(p))
  },
  // as colunas da forma de medir, na parametrização da obra de conserva (recorte até a coluna "Pede")
  'parametrizacao-medida': async (p) => {
    await p.setViewportSize({ width: 2200, height: 900 })
    await ir(p, '/planejamento/parametrizacao')
    await assentar(p, 1500)
    const tabela = p.locator('main table').first()
    const caixa = await tabela.boundingBox()
    const fim = await tabela.locator('th', { hasText: /^Pede$/ }).boundingBox()
    const linhas = await tabela.locator('tbody tr').count()
    const ultima = await tabela.locator('tbody tr').nth(linhas - 1).boundingBox()
    await p.screenshot({
      path: join(SAIDA, 'parametrizacao-medida.jpg'),
      type: 'jpeg',
      quality: 90,
      clip: { x: caixa.x, y: caixa.y, width: fim.x + fim.width - caixa.x + 8, height: ultima.y + ultima.height - caixa.y }
    })
    await p.setViewportSize({ width: 1440, height: 900 })
  },
  // a grade da roçada mecanizada é larga: a tela um pouco maior mostra até a coluna Situação (selo "Conferir")
  'conserva-lancamentos': async (p) => {
    await p.setViewportSize({ width: 1720, height: 900 })
    await mesConserva(p)
    await p.locator('main h1').first().click()
    await foto(p, 'conserva-lancamentos')
    await p.setViewportSize({ width: 1440, height: 900 })
  },
  'conserva-lancar': async (p) => {
    await ir(p, '/acompanhamento/conserva')
    await p.getByRole('button', { name: 'Lançar produção', exact: true }).click()
    await p.waitForTimeout(1500)
    await p.locator('button[aria-labelledby^="lc-servico-rotulo"]').click()
    await p.keyboard.type('Roçada mecanizada')
    await p.waitForTimeout(500)
    await p.keyboard.press('Enter')
    await p.waitForTimeout(600)
    const br060 = await p.locator('#lc-local option').filter({ hasText: 'BR-060' }).first().getAttribute('value')
    await p.locator('#lc-local').selectOption(br060)
    await p.locator('#lc-est-i').fill('296+400')
    await p.locator('#lc-est-f').fill('298+900')
    await p.locator('#lc-lado').selectOption('LE')
    await p.locator('#lc-equipamento').selectOption({ label: 'TP 03' })
    await p.locator('#lc-largura').fill('4')
    await p.locator('#lc-largura').blur()
    await p.getByText('Quantidade calculada').scrollIntoViewIfNeeded()
    await p.waitForTimeout(800)
    await foto(p, 'conserva-lancar', dialogo(p))
    await p.keyboard.press('Escape')
  },
  'conserva-importar': async (p) => {
    // a planilha do mês, exportada pela tela
    await mesConserva(p)
    await p.getByRole('button', { name: /Exportar/ }).click()
    const baixar = p.waitForEvent('download')
    await p.getByText('Só o mês escolhido').click()
    const arquivo = join(ARQUIVOS, 'conserva-exemplo.xlsx')
    await (await baixar).saveAs(arquivo)
    // três linhas mexidas: data em branco (vale a de cima), equipe com outra grafia e km fora da rodovia
    const { default: ExcelJS } = await import('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(arquivo)
    const manual = wb.getWorksheet('Roçada manual')
    const dren = wb.getWorksheet('Limpeza de drenagem')
    const acharColuna = (ws, linha, titulo) => {
      let col = null
      ws.getRow(linha).eachCell((c, n) => {
        if (String(c.value ?? '').trim().toUpperCase() === titulo) col = n
      })
      return col
    }
    manual.getRow(4).getCell(acharColuna(manual, 1, 'DATA') ?? 1).value = null
    const eqDren = acharColuna(dren, 2, 'EQUIPE')
    if (eqDren) dren.getRow(4).getCell(eqDren).value = 'Eq 04'
    const kmDren = acharColuna(dren, 2, 'KM INICIAL')
    if (kmDren) dren.getRow(6).getCell(kmDren).value = 250.4
    await wb.xlsx.writeFile(arquivo)
    await p.getByRole('button', { name: 'Importar' }).click()
    await p.waitForTimeout(800)
    await p.locator('input[type="file"][aria-label^="Planilha de produção"]').setInputFiles(arquivo)
    await p.getByText('Abas e frentes').first().waitFor({ timeout: 60000 })
    await assentar(p, 1200)
    await foto(p, 'conserva-importar')
    // as linhas com erro ou aviso, no fim da prévia
    await p.getByLabel('Só com erro ou aviso').check()
    const linhas = p.getByRole('region', { name: 'Lançamentos da prévia' })
    await linhas.scrollIntoViewIfNeeded()
    await p.waitForTimeout(900)
    await foto(p, 'conserva-importar-linhas', p.locator('section[aria-label="Lançamentos da prévia"]'))
    await p.keyboard.press('Escape')
  },

  // ── demandas do cliente ──
  'conserva-demandas': async (p) => {
    await ir(p, '/acompanhamento/conserva/demandas')
    await foto(p, 'conserva-demandas')
  },
  'conserva-demanda-nova': async (p) => {
    await p.setViewportSize({ width: 1440, height: 1300 })
    await ir(p, '/acompanhamento/conserva/demandas')
    await clicar(p, 'Nova demanda', { espera: 1200 })
    const d = dialogo(p)
    await d.getByLabel(/^Tipo/).selectOption({ label: 'Ocorrência (24 h)' })
    await d.getByLabel(/^Número/).fill('1004/2026')
    await d.getByLabel('Quem mandou').fill('Fiscal do contrato')
    await d.getByLabel('Grupo').fill('Equipe de roçada')
    await d.getByLabel('Local').selectOption({ label: 'BR-060' })
    await d.getByLabel('KM inicial').fill('292,5')
    await d.getByLabel('KM final').fill('293')
    await d.getByLabel('Lado').selectOption({ label: 'Norte' })
    await d.getByLabel('Elemento').fill('VEGETAÇÃO ALTA')
    await d.getByLabel('Ação').fill('ROÇAR')
    await d.getByLabel('Ação').blur()
    await p.waitForTimeout(600)
    await foto(p, 'conserva-demanda-nova', caixa(p))
    await p.keyboard.press('Escape')
    await p.setViewportSize({ width: 1440, height: 900 })
  },
  'conserva-demandas-importar': async (p) => {
    const arquivo = join(ARQUIVOS, 'demandas-exemplo.xlsx')
    if (!existsSync(arquivo)) throw new Error('falta saida/demandas-exemplo.xlsx (demo-conserva.mjs)')
    await ir(p, '/acompanhamento/conserva/demandas')
    await clicar(p, 'Importar planilha', { espera: 1000 })
    await dialogo(p).locator('input[type="file"]').setInputFiles(arquivo)
    await dialogo(p).getByText('Abas (grupos) e a quem atribuir').waitFor({ timeout: 30000 })
    await dialogo(p).getByLabel(/^Tipo das demandas/).selectOption({ label: 'Levantamento (168 h)' })
    await dialogo(p).getByLabel('Quem mandou').fill('Fiscal do contrato')
    await assentar(p, 1500)
    await foto(p, 'conserva-demandas-importar', caixa(p))
    await p.keyboard.press('Escape')
  },
  // o item já atendido: a foto do pedido e a da correção lado a lado
  'conserva-demanda-item': async (p) => {
    await p.setViewportSize({ width: 1440, height: 1200 })
    await ir(p, '/acompanhamento/conserva/demandas')
    await p.getByRole('button', { name: 'Situação: Pendentes' }).click()
    await p.getByRole('option', { name: 'Atendidas' }).click()
    await assentar(p, 1200)
    // com uma demanda só na lista, ela já vem aberta
    const mostrar = p.getByRole('button', { name: 'Mostrar os itens de Ocorrência 0981/2026' })
    if (await mostrar.count()) await mostrar.click()
    await p.waitForTimeout(800)
    await p.getByRole('button', { name: 'Abrir o item 2 de Ocorrência 0981/2026' }).click()
    await assentar(p, 2500)
    await dialogo(p).getByText(/^Evidência/i).first().scrollIntoViewIfNeeded()
    await assentar(p, 1500)
    await foto(p, 'conserva-demanda-item', caixa(p))
    await p.keyboard.press('Escape')
    await p.setViewportSize({ width: 1440, height: 900 })
  },
  'conserva-demanda-atender': async (p) => {
    const arquivo = join(ARQUIVOS, 'correcao-exemplo.jpg')
    await ir(p, '/acompanhamento/conserva/demandas')
    await p.getByRole('button', { name: 'Mostrar os itens de Levantamento 12/2026' }).click()
    await p.waitForTimeout(800)
    await p.getByRole('button', { name: 'Atender o item 3 de Levantamento 12/2026' }).click()
    await p.waitForTimeout(1200)
    if (existsSync(arquivo)) await dialogo(p).locator('input[type="file"]').setInputFiles(arquivo)
    await dialogo(p).getByLabel('Lançamento que atendeu').selectOption({ index: 0 })
    const obs = dialogo(p).getByLabel(/Observação/)
    if (await obs.count()) await obs.fill('Placa substituída por uma nova, no mesmo poste.')
    await assentar(p, 1500)
    await foto(p, 'conserva-demanda-atender', caixa(p))
    await p.keyboard.press('Escape')
  },
  'conserva-tipos-demanda': async (p) => {
    await ir(p, '/planejamento/parametrizacao')
    const secao = p.getByRole('region', { name: 'Tipos de demanda', exact: true })
    await secao.scrollIntoViewIfNeeded()
    await p.waitForTimeout(600)
    await foto(p, 'conserva-tipos-demanda', secao)
  },

  // ── programação semanal ──
  'conserva-programacao': async (p) => {
    await ir(p, '/acompanhamento/conserva/programacao')
    await foto(p, 'conserva-programacao')
  },
  'conserva-programacao-sugerir': async (p) => {
    await ir(p, '/acompanhamento/conserva/programacao')
    await p.getByRole('button', { name: 'Ir para a próxima' }).click()
    await assentar(p, 1200)
    await clicar(p, /Montar a semana/, { espera: 600 })
    await p.getByRole('menuitem', { name: /Sugerir a partir de onde cada um parou/ }).click()
    await dialogo(p).getByText('Proposta').first().waitFor({ timeout: 30000 })
    await assentar(p, 1200)
    await foto(p, 'conserva-programacao-sugerir', caixa(p))
    await p.keyboard.press('Escape')
  },
  'conserva-programado-executado': async (p) => {
    await ir(p, '/acompanhamento/conserva/programacao')
    await p.getByRole('tab', { name: /Programado × executado/ }).click()
    await assentar(p, 2000)
    await foto(p, 'conserva-programado-executado')
  },

  // ── diário de obra: o mês de novembro, o dia 27 aprovado e as fotos do dia 30 (rascunho) ──
  'conserva-diario': async (p) => {
    await p.setViewportSize({ width: 1440, height: 1000 })
    await ir(p, '/acompanhamento/conserva/diario')
    await p.getByRole('button', { name: 'Mês anterior' }).click()
    await assentar(p, 1500)
    await p.getByRole('button', { name: /^27\/11\/2026/ }).first().click()
    await assentar(p, 2000)
    await foto(p, 'conserva-diario')
    await p.setViewportSize({ width: 1440, height: 900 })
  },
  'conserva-diario-fotos': async (p) => {
    await p.setViewportSize({ width: 1440, height: 1200 })
    await ir(p, '/acompanhamento/conserva/diario')
    await p.getByRole('button', { name: 'Mês anterior' }).click()
    await assentar(p, 1500)
    await p.getByRole('button', { name: /^30\/11\/2026/ }).first().click()
    await assentar(p, 2000)
    const secao = p.getByRole('region', { name: 'Fotos', exact: true }).last()
    await secao.scrollIntoViewIfNeeded()
    await p
      .waitForFunction(() => [...document.querySelectorAll('main img')].filter((i) => i.naturalWidth > 0).length >= 3, null, { timeout: 30000 })
      .catch(() => console.log('  (miniaturas do diário não carregaram)'))
    await assentar(p, 1500)
    await foto(p, 'conserva-diario-fotos', secao)
    await p.setViewportSize({ width: 1440, height: 900 })
  },

  // ── diagrama da rodovia: o trecho com memória, por % coberto, e o painel de uma faixa ──
  'conserva-mapa': async (p) => {
    await p.setViewportSize({ width: 1440, height: 1100 })
    await ir(p, '/acompanhamento/conserva/mapa')
    await p.getByLabel('Recorte: km de início').fill('245')
    await p.getByLabel('Recorte: km de fim').fill('335')
    await p.getByLabel('Recorte: km de fim').blur()
    await p.getByRole('radio', { name: '% coberto' }).click().catch(() => p.getByRole('button', { name: '% coberto' }).click())
    await assentar(p, 2000)
    await foto(p, 'conserva-mapa')
    await p.setViewportSize({ width: 1440, height: 900 })
  },
  'conserva-mapa-faixa': async (p) => {
    await ir(p, '/acompanhamento/conserva/mapa')
    await p.getByLabel('Recorte: km de início').fill('245')
    await p.getByLabel('Recorte: km de fim').fill('335')
    await p.getByLabel('Recorte: km de fim').blur()
    await assentar(p, 1500)
    // a faixa do km 262 no lado Norte (a primeira linha do diagrama é o Norte, 30 faixas por linha)
    await p.locator('[role="group"][aria-label^="Diagrama de"] button').nth(17).click()
    await assentar(p, 1500)
    await foto(p, 'conserva-mapa-faixa', caixa(p), { ateOConteudo: true })
    await p.keyboard.press('Escape')
  },
  'conserva-memoria': async (p) => {
    await ir(p, '/planejamento/parametrizacao')
    const secao = p.getByRole('region', { name: 'Memória de quantidades', exact: true })
    await secao.scrollIntoViewIfNeeded()
    await p.waitForTimeout(600)
    await foto(p, 'conserva-memoria', secao)
  }
}

const capturas = fase === 'edicao' ? EDICAO : fase === 'conserva' ? CONSERVA : BASE
const { browser, page } = await abrir({ escala: 1.5 })
let falhas = 0
for (const [nome, fazer] of Object.entries(capturas)) {
  if (pedidas && !pedidas.has(nome)) continue
  try {
    await fazer(page)
    console.log(`ok   ${nome}`)
  } catch (e) {
    falhas++
    console.log(`FALHA ${nome}: ${String(e.message).split('\n')[0].slice(0, 160)}`)
    await page.keyboard.press('Escape').catch(() => {})
  }
}
await browser.close()
if (falhas) process.exitCode = 1
export { login }
