// Acessibilidade dos diálogos: abre cada um pelo botão da tela, roda o axe só dentro dele e confere o teclado
// (o foco entra no diálogo, o Esc fecha e o foco volta ao botão). Não grava nada.
//   E2E_EMAIL=… E2E_PASSWORD=… E2E_EMPRESA_ID=… E2E_OBRA_ID=… [E2E_URL=…] [E2E_TEMA=light|dark]
//   [E2E_SAIDA=pasta-das-capturas] [E2E_INDIRETO_ID=indireto analítico da obra] [E2E_TAREFA_DIVIDIR=nome da tarefa]
//   [E2E_CPU_ID=composição da obra, para os diálogos do editor]
//   [E2E_ROTAS=/planejamento/parametrizacao,/planejamento/trechos] (só os diálogos dessas rotas)
//   node scripts/acessibilidade-dialogos.mjs
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import { ESTADOS, URL_BASE, abrirSessao } from './sessao-telas.mjs'

// rota e nome acessível do botão que abre o diálogo (texto ou aria-label); `menu` = abre antes esse menu (com
// `menuExato: false`, basta o começo do nome) e o gatilho é um item dele; `aba` = clica antes nessa aba da tela;
// `estado` = o diálogo é aberto e levado ao ponto a conferir por ESTADOS (sessao-telas.mjs); `esc` = quantos Esc
// fecham tudo (padrão 1)
const CENARIOS = [
  ['/', 'Buscar páginas, obras e ações', { exato: false }],
  ['/', 'App de campo (celular)…', { menu: 'Menu do usuário' }],
  ['/', 'Configurações'],
  ['/', 'Atalhos de teclado'],
  ['/gerencial/empresas', 'Nova empresa'],
  ['/gerencial/usuarios', 'Novo usuário'],
  ['/gerencial/obras', 'Nova obra'],
  ['/orcamento/taxas', 'Nova taxa'],
  // orçamento: só abre em obra sem linha de base vigente (rode também com E2E_OBRA_ID de uma obra destravada)
  ['/orcamento/recursos', 'Novo recurso'],
  // equipamento com o operador ou motorista; preço da mão de obra pelo salário (por cima do histórico)
  ['/orcamento/recursos', 'Editar equipamento', { estado: 'editar-equipamento' }],
  ['/orcamento/recursos', 'Novo preço pelo salário', { estado: 'preco-pelo-salario', esc: 2 }],
  // classe gerencial: também com o orçamento travado (não muda valor)
  ['/orcamento/recursos', 'Classes gerenciais'],
  ['/orcamento/recursos', 'Sugerir classes'],
  ['/orcamento/recursos', 'Definir classe', { estado: 'definir-classe' }],
  ['/orcamento/composicoes', 'Trazer da biblioteca'],
  // editor de uma composição da obra (E2E_CPU_ID): duplicar, trocar o código e, para o adm, enviar à biblioteca
  ...['Duplicar', 'Trocar o código', 'Enviar para a biblioteca'].map((botao) => [
    `/orcamento/composicoes/${process.env.E2E_CPU_ID ?? '00000000-0000-0000-0000-000000000000'}`,
    botao
  ]),
  ['/orcamento/servicos', 'Novo serviço'],
  ['/orcamento/obra/plan-orc', 'Novo item'],
  ['/orcamento/obra/plan-orc', 'Importar planilha'],
  ['/orcamento/obra/indireto', 'Novo custo indireto'],
  // composição mês a mês de um indireto analítico da obra: passe o id em E2E_INDIRETO_ID (sem ele, não há botão)
  [
    `/orcamento/obra/indireto/${process.env.E2E_INDIRETO_ID ?? '00000000-0000-0000-0000-000000000000'}`,
    'Importar'
  ],
  // repartir a quantidade de uma linha da composição (o menu da primeira linha)
  [
    `/orcamento/obra/indireto/${process.env.E2E_INDIRETO_ID ?? '00000000-0000-0000-0000-000000000000'}`,
    'Repartir a quantidade…',
    { menu: 'Ações da linha ', menuExato: false }
  ],
  // calcular a primeira linha pelo efetivo (refeição ou por unidade) e o efetivo do mês (pessoas e quem come na obra)
  [
    `/orcamento/obra/indireto/${process.env.E2E_INDIRETO_ID ?? '00000000-0000-0000-0000-000000000000'}`,
    'Calcular pelo efetivo…',
    { menu: 'Ações da linha ', menuExato: false }
  ],
  [
    `/orcamento/obra/indireto/${process.env.E2E_INDIRETO_ID ?? '00000000-0000-0000-0000-000000000000'}`,
    'Efetivo…'
  ],
  ['/orcamento/obra/aditivos', 'Novo aditivo'],
  ['/orcamento/obra/reajustes', 'Novo reajuste'],
  ['/acompanhamento/estoque', 'Novo tanque'],
  ['/acompanhamento/estoque', 'Novo depósito'],
  ['/planejamento/trechos', 'Novo eixo'],
  ['/planejamento/trechos', 'Nova área'],
  // mapa de uma área ainda sem contorno
  ['/planejamento/trechos', 'Vincular mapa da área', { exato: false }],
  ['/planejamento/trechos', 'Excluir quantidades…'],
  // só aparece em local sem grade com quantidade nas tarefas (cronograma importado)
  ['/planejamento/trechos', 'nas tarefas', { exato: false }],
  // grade de quantidades de um local (só em local que já tem quantidades)
  ['/planejamento/trechos', ', versão', { exato: false }],
  ['/planejamento/cronograma', 'Plano'],
  ['/planejamento/cronograma', 'Marcos'],
  ['/planejamento/cronograma', 'Criar tarefas'],
  // com um indireto mês a mês marcado: obra com item analítico ainda sem tarefa no plano
  [
    '/planejamento/cronograma',
    'Criar tarefas › indireto mês a mês',
    { estado: 'criar-tarefas-mes-a-mes' }
  ],
  // aba Indireto de uma tarefa mês a mês (E2E_TAREFA_INDIRETO = nome da tarefa; padrão "Administração local")
  ['/planejamento/cronograma', 'Propriedades › Indireto', { estado: 'tarefa-indireto' }],
  // Dividir em partes (E2E_TAREFA_DIVIDIR = nome de uma tarefa com locais manuais ou sem locais)
  ['/planejamento/cronograma', 'Dividir em partes', { estado: 'dividir-partes' }],
  // trocar o serviço da tarefa (E2E_TAREFA_TROCAR = nome de uma tarefa de serviço do plano em edição)
  ['/planejamento/cronograma', 'Trocar serviço', { estado: 'trocar-servico', esc: 2 }],
  ['/planejamento/cronograma', 'Filtro'],
  ['/planejamento/cronograma', 'Exibir'],
  ['/planejamento/equipes', 'Nova equipe'],
  ['/planejamento/equipes', 'Novo encarregado'],
  ['/acompanhamento/viagens', 'Nova ficha'],
  ['/acompanhamento/producao', 'Importar planilha'],
  ['/acompanhamento/producao', 'Lançar produção'],
  // conserva: só em obra de conserva (empresa com a capacidade `conserva`)
  // Parametrização da conserva: organograma (encarregado e equipe) e as abas dos cadastros
  ['/planejamento/parametrizacao', 'Encarregado', { aba: 'Organograma' }],
  ['/planejamento/parametrizacao', 'Editar o encarregado ', { aba: 'Organograma', exato: false }],
  ['/planejamento/parametrizacao', 'Nova equipe', { aba: 'Organograma', exato: false }],
  ['/planejamento/parametrizacao', 'Editar a equipe ', { aba: 'Organograma', exato: false }],
  ['/planejamento/parametrizacao', 'Novo tipo', { aba: 'Tipos de equipe' }],
  ['/planejamento/parametrizacao', 'Editar o tipo ', { aba: 'Tipos de equipe', exato: false }],
  ['/planejamento/parametrizacao', 'Novo contrato', { aba: 'Contratos' }],
  ['/planejamento/trechos', 'Novo serviço'],
  ['/planejamento/trechos', 'Editar o serviço ', { exato: false }],
  ['/planejamento/parametrizacao', 'Novo equipamento', { aba: 'Equipamentos' }],
  ['/planejamento/parametrizacao', 'Editar', { aba: 'Administração' }],
  ['/acompanhamento/conserva', 'Importar'],
  ['/acompanhamento/conserva', 'Lançar produção'],
  // demandas do cliente: o item e o atender só aparecem com uma demanda pendente (a mais urgente abre sozinha)
  ['/planejamento/parametrizacao', 'Novo tipo de demanda', { aba: 'Tipos de demanda' }],
  ['/planejamento/rotinas/demandas', 'Nova demanda'],
  ['/planejamento/rotinas/demandas', 'Importar planilha'],
  ['/planejamento/rotinas/demandas', 'Abrir o item', { exato: false }],
  ['/planejamento/rotinas/demandas', 'Atender o item', { exato: false }],
  // programação semanal: editar e ver os lançamentos só aparecem com itens na semana que a tela abre
  ['/planejamento/rotinas/programacao', 'Novo item'],
  [
    '/planejamento/rotinas/programacao',
    'Sugerir a partir de onde cada um parou',
    { menu: 'Montar a semana' }
  ],
  [
    '/planejamento/rotinas/programacao',
    'Programar as demandas pendentes',
    { menu: 'Montar a semana' }
  ],
  ['/planejamento/rotinas/programacao', 'Editar ', { exato: false }],
  ['/planejamento/rotinas/programacao', 'Ver os lançamentos de ', { exato: false }],
  // diário de obra: o PDF do período e, com a capacidade diario_obra, o sistema de diário (vínculo e relatórios)
  ['/acompanhamento/conserva/diario', 'PDF do período'],
  ['/acompanhamento/conserva/diario', 'Sistema de diário', { exato: false }],
  // jornada das equipes (capacidade jornada_equipes): a abertura ampliada de uma equipe que abriu no dia
  ['/acompanhamento/conserva/jornadas', 'Ver a abertura de jornada de ', { exato: false }],
  ['/acompanhamento/conserva/jornadas', 'Lançar a jornada de ', { exato: false }],
  // tempo de execução (capacidade execucao_tarefas): os horários e as pausas de uma tarefa iniciada no app
  ['/acompanhamento/conserva/tempos', 'Ver o tempo de ', { exato: false }],
  // dashboard da conserva: o filtro, o painel de uma faixa do diagrama (na aba Geral) e o dia a dia de uma equipe;
  // em Locais e serviços, as quantidades de um eixo (ver, importar pelo modelo do sistema e pela planilha do cliente)
  ['/acompanhamento/conserva/painel', 'Filtros', { exato: false }],
  ['/acompanhamento/conserva/painel', 'última execução em', { exato: false }],
  ['/acompanhamento/conserva/painel', 'Ver o dia a dia de ', { exato: false, aba: 'Equipes' }],
  ['/planejamento/trechos', 'Quantidades de ', { exato: false }],
  // a importação abre por cima das quantidades: o 1º Esc volta à lista, o 2º fecha
  [
    '/planejamento/trechos',
    'Quantidades › importar o modelo',
    { estado: 'quantidades-modelo', esc: 2 }
  ],
  [
    '/planejamento/trechos',
    'Quantidades › planilha do cliente',
    { estado: 'quantidades-cliente', esc: 2 }
  ],
  // demandas: a importação com a árvore TRO › aba › itens (equipe e serviço por item)
  ['/planejamento/rotinas/demandas', 'Importar planilha › árvore', { estado: 'importar-demandas' }],
  // lados e marcos de km de um eixo
  ['/planejamento/trechos', 'Lados e marcos de km de', { exato: false }],
  // só aparece em empresa com a integração do SIGA habilitada
  ['/gerencial/integracoes', 'Conectar SIGA'],
  // só com a capacidade diario_obra: conectar (sem conta) ou trocar a conta (já conectado)
  ['/gerencial/integracoes', 'Conectar sistema de diário'],
  ['/gerencial/integracoes', 'Trocar a conta'],
  ['/gerencial/usuarios', ' no SIGA', { exato: false }]
]

const TEMA = process.env.E2E_TEMA === 'dark' ? 'dark' : 'light'
const SAIDA = process.env.E2E_SAIDA
if (SAIDA) mkdirSync(SAIDA, { recursive: true })
const { browser, page } = await abrirSessao({ tema: TEMA })

let falhas = 0
let rotaAberta = null
const SO_ROTAS = process.env.E2E_ROTAS ? process.env.E2E_ROTAS.split(',') : null
for (const [rota, botao, opcoes] of CENARIOS) {
  if (SO_ROTAS && !SO_ROTAS.includes(rota)) continue
  if (rota !== rotaAberta) {
    await page.goto(`${URL_BASE}${rota}`)
    await page.waitForTimeout(2200)
    rotaAberta = rota
  }
  if (opcoes?.estado) {
    if (!(await ESTADOS[opcoes.estado](page).catch(() => false))) {
      console.log(`? ${rota} › ${botao} — a obra não tem o que o cenário precisa`)
      await page.keyboard.press('Escape')
      rotaAberta = null
      continue
    }
  } else {
    if (opcoes?.aba) {
      const aba = page.getByRole('tab', { name: opcoes.aba, exact: true }).first()
      if (!(await aba.count())) {
        console.log(`? ${rota} › ${botao} — aba "${opcoes.aba}" ausente`)
        continue
      }
      await aba.click()
      await page.waitForTimeout(400)
    }
    if (opcoes?.menu) {
      const menu = page
        .getByRole('button', { name: opcoes.menu, exact: opcoes.menuExato ?? true })
        .first()
      if (!(await menu.count()) || !(await menu.isEnabled().catch(() => false))) {
        console.log(`? ${rota} › ${botao} — menu "${opcoes.menu}" ausente ou desabilitado`)
        continue
      }
      await menu.click()
      await page.waitForTimeout(300)
    }
    const gatilho = page
      .getByRole(opcoes?.menu ? 'menuitem' : 'button', {
        name: botao,
        exact: opcoes?.exato ?? true
      })
      .first()
    if (!(await gatilho.count()) || !(await gatilho.isEnabled().catch(() => false))) {
      console.log(`? ${rota} › ${botao} — botão ausente ou desabilitado`)
      continue
    }
    await gatilho.click()
  }
  await page.waitForTimeout(500)
  // diálogo, painel lateral ou popover (o último que abriu)
  const camada = page.locator('[role="dialog"], [data-portal-popover]').last()
  if (!(await camada.count())) {
    console.log(`? ${rota} › ${botao} — nada abriu`)
    continue
  }
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .include('[role="dialog"], [data-portal-popover]')
    .analyze()
  const focoDentro = await page.evaluate(() => {
    const c = [...document.querySelectorAll('[role="dialog"], [data-portal-popover]')].pop()
    return !!c && c.contains(document.activeElement)
  })
  if (SAIDA) {
    const nome = `${TEMA}__${rota.slice(1).replace(/\//g, '_') || 'inicio'}__${botao.toLowerCase().replace(/[^a-z0-9à-ú]+/gi, '-')}`
    await page.screenshot({ path: join(SAIDA, `${nome}.png`) })
  }
  for (let i = 0; i < (opcoes?.esc ?? 1); i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
  const fechou = (await page.locator('[role="dialog"], [data-portal-popover]').count()) === 0
  const ok = violations.length === 0 && fechou
  if (!ok) falhas++
  console.log(
    `${ok ? '✓' : '✗'} ${rota} › ${botao}${focoDentro ? '' : ' (foco não entrou)'}${fechou ? '' : ' — Esc não fechou'}${violations.length ? ` — ${violations.map((v) => `${v.id}×${v.nodes.length}`).join(', ')}` : ''}`
  )
  for (const v of violations)
    console.log(
      `    ${v.id}: ${v.nodes
        .slice(0, 2)
        .map((n) => n.target.join(' '))
        .join(' | ')}`
    )
  if (!fechou) {
    await page.goto(`${URL_BASE}${rota}`)
    await page.waitForTimeout(2000)
  }
}
await browser.close()
console.log(falhas ? `\n${falhas} diálogo(s) com problema` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
