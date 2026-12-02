// E2E do MCP do InfraWork contra o stack local: um cliente MCP de verdade (stdio) monta uma obra do zero só pelas
// ferramentas — recursos, composição, orçamento com rateio, plano, cronograma (motor), linha de base, produção,
// transporte e viagens (com a medição em QDM) — confere confirmação, papéis e exclui a obra no fim. Inclui o indireto
// analítico: a grade mês a mês no orçamento e a tarefa mês a mês no cronograma. E a obra de conserva (contratos,
// frentes, serviços com a forma de medir, equipamentos, marcos de km e o lançamento por medida): como a capacidade
// da empresa não é ligada pela IA, esse caso roda inteiro com um usuário god e E2E_ANON (a chave pública do stack
// local); sem isso, confere só as recusas. E as demandas do cliente (tipos, demanda com itens, importação, atendimento
// com o lançamento e a foto, alerta de prazo e exclusão), na obra principal.
//
//   node mcp/build.mjs --modo=local
//   E2E_EMAIL=<adm> E2E_PASSWORD=<senha> [E2E_APONTADOR=<email> E2E_APONTADOR_SENHA=<senha>] [E2E_ANON=<chave>] //     node mcp/e2e-mcp.mjs
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import ExcelJS from 'exceljs'
import { fileURLToPath } from 'node:url'

const BUNDLE = fileURLToPath(new URL('./dist/stdio.mjs', import.meta.url))
const URL_LOCAL = process.env.INFRAWORK_SUPABASE_URL ?? 'http://127.0.0.1:55321'
if (!/127\.0\.0\.1|localhost/.test(URL_LOCAL)) throw new Error('só contra o stack local')
const EMAIL = process.env.E2E_EMAIL
const SENHA = process.env.E2E_PASSWORD
if (!EMAIL || !SENHA)
  throw new Error('E2E_EMAIL e E2E_PASSWORD (usuário adm ou god) são obrigatórios')

let falhas = 0
function check(nome, cond, info = '') {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}

async function conectar(email, senha) {
  const t = new StdioClientTransport({
    command: process.execPath,
    args: [BUNDLE],
    env: { ...process.env, INFRAWORK_EMAIL: email, INFRAWORK_SENHA: senha },
    stderr: 'inherit'
  })
  const c = new Client({ name: 'e2e-mcp', version: '1' })
  await c.connect(t)
  const chamar = async (nome, args = {}) => {
    const r = await c.callTool({ name: nome, arguments: args })
    const txt = r.content.map((x) => x.text).join('\n')
    if (r.isError) throw new Error(`${nome}.${args.acao ?? ''}: ${txt}`)
    return JSON.parse(txt)
  }
  const tentar = async (nome, args) => {
    const r = await c.callTool({ name: nome, arguments: args })
    return { erro: !!r.isError, texto: r.content.map((x) => x.text).join('\n') }
  }
  return { c, chamar, tentar }
}

const { c, chamar, tentar } = await conectar(EMAIL, SENHA)
const STAMP = Date.now().toString(36).slice(-5).toUpperCase()

// ── 0. Descoberta ──────────────────────────────────────────────────────────────────────────────────
const { tools } = await c.listTools()
check('lista de ferramentas (≤ 40)', tools.length >= 30 && tools.length <= 40, String(tools.length))
const guia = await c.readResource({ uri: 'infrawork://guia' })
check('guia disponível', guia.contents[0].text.length > 500)
const eu = await chamar('quem_sou')
check('quem_sou', !!eu.usuario?.id && ['adm', 'god'].includes(eu.usuario.role), eu.usuario?.role)

// ── 1. Obra e local ────────────────────────────────────────────────────────────────────────────────
const obra = await chamar('obras', {
  acao: 'criar',
  nome: `MCP E2E ${STAMP}`,
  codigo: `MCP-${STAMP}`,
  empresa_id: eu.usuario.empresa_id ?? eu.empresas[0]?.id
})
const O = obra.id
check('obra criada', !!O)

try {
  const principal = await chamar('trechos', {
    acao: 'criar',
    obra_id: O,
    nome: 'Eixo principal',
    tipo: 'eixo',
    comprimento_m: 5000,
    unidade_espaco_padrao: 'km'
  })
  check('eixo de 5 km criado', !!principal?.id)
  const patio = await chamar('trechos', { acao: 'criar', obra_id: O, nome: 'Pátio', tipo: 'area' })
  const contorno = await chamar('trechos', {
    acao: 'geometria',
    obra_id: O,
    id: patio.id,
    coordenadas: [
      [-49.25, -16.68],
      [-49.24, -16.68],
      [-49.24, -16.67],
      [-49.25, -16.67]
    ]
  })
  check(
    'área recebe o contorno (polígono fechado) pelo MCP',
    contorno.contorno === 5 && contorno.limites.north === -16.67,
    JSON.stringify(contorno)
  )

  // ── 2. Recursos e composições ──────────────────────────────────────────────────────────────────
  const imp = await chamar('recursos', {
    acao: 'importar',
    obra_id: O,
    linhas: [
      { row: 2, grupo: 'MO', codigo: 'MO-01', nome: 'Servente', unidade: 'h', preco: 12.5 },
      { row: 3, grupo: 'MO', codigo: 'MO-02', nome: 'Operador de rolo', unidade: 'h', preco: 18 },
      {
        row: 4,
        grupo: 'MVE',
        codigo: 'EQ-01',
        nome: 'Rolo pé de carneiro',
        unidade: 'h',
        preco: 95
      },
      { row: 5, grupo: 'MVE', codigo: 'EQ-02', nome: 'Motoniveladora', unidade: 'h', preco: 180 },
      {
        row: 6,
        grupo: 'COMBUSTIVEL',
        codigo: 'CB-01',
        nome: 'Diesel S10',
        unidade: 'L',
        preco: 6.2
      },
      {
        row: 7,
        grupo: 'MATERIAL',
        codigo: 'MT-01',
        nome: 'Brita graduada',
        unidade: 'm³',
        preco: 85
      },
      { row: 8, grupo: 'MATERIAL', codigo: 'MT-02', nome: 'Água', unidade: 'm³', preco: 15 }
    ]
  })
  check('importar sem confirmar só mostra a prévia', imp.precisa_confirmar === true)
  const rec = await chamar('recursos', {
    acao: 'importar',
    obra_id: O,
    linhas: [
      { row: 2, grupo: 'MO', codigo: 'MO-01', nome: 'Servente', unidade: 'h', preco: 12.5 },
      { row: 3, grupo: 'MO', codigo: 'MO-02', nome: 'Operador de rolo', unidade: 'h', preco: 18 },
      {
        row: 4,
        grupo: 'MVE',
        codigo: 'EQ-01',
        nome: 'Rolo pé de carneiro',
        unidade: 'h',
        preco: 95
      },
      { row: 5, grupo: 'MVE', codigo: 'EQ-02', nome: 'Motoniveladora', unidade: 'h', preco: 180 },
      {
        row: 6,
        grupo: 'COMBUSTIVEL',
        codigo: 'CB-01',
        nome: 'Diesel S10',
        unidade: 'L',
        preco: 6.2
      },
      {
        row: 7,
        grupo: 'MATERIAL',
        codigo: 'MT-01',
        nome: 'Brita graduada',
        unidade: 'm³',
        preco: 85
      },
      { row: 8, grupo: 'MATERIAL', codigo: 'MT-02', nome: 'Água', unidade: 'm³', preco: 15 }
    ],
    confirmar: true
  })
  check('recursos importados (7)', rec.ok && rec.stats.criados === 7, JSON.stringify(rec.stats))
  const recursos = await chamar('recursos', { acao: 'listar', obra_id: O })
  const rid = (cod) => recursos.find((r) => r.codigo === cod)?.id
  const base = await chamar('composicoes', {
    acao: 'salvar',
    obra_id: O,
    codigo: '01.01',
    nome: 'Base de brita graduada',
    unidade: 'm³',
    producao_qtde: 200,
    itens: [
      {
        grupo: 'EQUIPAMENTO',
        recurso_id: rid('EQ-02'),
        quantidade: 1,
        horas_dia: 8,
        consumo_combustivel_lh: 18,
        indice_produtividade: 0.8
      },
      {
        grupo: 'EQUIPAMENTO',
        recurso_id: rid('EQ-01'),
        quantidade: 1,
        horas_dia: 8,
        consumo_combustivel_lh: 12,
        indice_produtividade: 1
      },
      { grupo: 'MO', recurso_id: rid('MO-01'), quantidade: 4, horas_dia: 8 },
      { grupo: 'MO', recurso_id: rid('MO-02'), quantidade: 1, horas_dia: 8 },
      {
        grupo: 'MATERIAL',
        recurso_id: rid('MT-01'),
        quantidade: null,
        consumo_material_por_unid: 1.25
      },
      {
        grupo: 'MATERIAL',
        recurso_id: rid('MT-02'),
        quantidade: null,
        consumo_material_por_unid: 0.1
      },
      { grupo: 'COMBUSTIVEL', recurso_id: rid('CB-01'), quantidade: null }
    ]
  })
  check(
    'composição Base: custo 128,0172 (mesmo do web)',
    Number(base.custo_unit) === 128.0172,
    String(base.custo_unit)
  )
  const escav = await chamar('composicoes', {
    acao: 'salvar',
    obra_id: O,
    codigo: '02.01',
    nome: 'Escavação e transporte',
    unidade: 'm³',
    producao_qtde: 300,
    itens: [{ grupo: 'MO', recurso_id: rid('MO-01'), quantidade: 2, horas_dia: 8 }]
  })
  check('composição Escavação', !!escav.servico_id)

  // ── 3. Orçamento com rateio ────────────────────────────────────────────────────────────────────
  const pct = (d) => d.map(([servico, valor]) => ({ servico, valor }))
  const orc = await chamar('orcamento_importar', {
    acao: 'importar',
    obra_id: O,
    itens: [
      { row: 2, codigo: '01', descricao: 'PAVIMENTAÇÃO' },
      {
        row: 3,
        codigo: '01.01',
        descricao: 'Base de brita graduada',
        unidade: 'm³',
        quantidade: 1500,
        venda_unitaria: 187.5
      },
      {
        row: 4,
        codigo: '01.02',
        descricao: 'Transporte de brita',
        unidade: 'tkm',
        quantidade: 1000,
        venda_unitaria: 2
      },
      { row: 5, codigo: '02', descricao: 'TERRAPLENAGEM' },
      {
        row: 6,
        codigo: '02.01',
        descricao: 'Escavação 1ª categoria',
        unidade: 'm³',
        quantidade: 2000,
        venda_unitaria: 20
      }
    ],
    alocacoes: [
      {
        row: 3,
        codigo: '01.01',
        criterio: 'percentual',
        compoe: true,
        destinos: pct([['Base', 100]])
      },
      {
        row: 4,
        codigo: '01.02',
        criterio: 'percentual',
        compoe: false,
        destinos: pct([['Base', 100]])
      },
      {
        row: 6,
        codigo: '02.01',
        criterio: 'percentual',
        compoe: true,
        destinos: pct([['Escavação', 100]])
      }
    ],
    confirmar: true
  })
  check(
    'orçamento importado (3 receitas, 2 serviços)',
    orc.ok && orc.stats.receitas_criadas === 3 && orc.stats.servicos_criados === 2,
    JSON.stringify(orc.stats)
  )
  const ag = await chamar('agrupadores', { acao: 'listar', obra_id: O })
  const sBase = ag.servicos.find((s) => s.descricao === 'Base')
  const sEsc = ag.servicos.find((s) => s.descricao === 'Escavação')
  check(
    'Base: venda 281.250 + 2.000 = 283.250',
    Math.abs(Number(sBase.venda_total_calc) - 283250) < 0.01,
    String(sBase.venda_total_calc)
  )
  await chamar('agrupadores', { acao: 'editar', id: sBase.id, servico_id: base.servico_id })
  await chamar('agrupadores', { acao: 'editar', id: sEsc.id, servico_id: escav.servico_id })
  const ag2 = await chamar('agrupadores', { acao: 'listar', obra_id: O })
  const sBase2 = ag2.servicos.find((s) => s.id === sBase.id)
  check(
    'custo ao vivo da composição no serviço (128,0172)',
    Math.abs(Number(sBase2.custo_unitario_calc) - 128.0172) < 0.001,
    String(sBase2.custo_unitario_calc)
  )

  // ── 3b. Indireto em composição mês a mês (migração 0076) ───────────────────────────────────────
  const ind = await chamar('indiretos', {
    acao: 'salvar',
    obra_id: O,
    codigo: 'IA-01',
    descricao: 'Administração local',
    tipo: 'admin_local',
    modo: 'analitico',
    meses: 4
  })
  check(
    'indireto criado em composição mês a mês (total zero, 4 meses)',
    ind.modo === 'analitico' && ind.meses === 4 && Number(ind.valor_total) === 0,
    JSON.stringify([ind.modo, ind.meses, ind.valor_total])
  )
  const g0 = await chamar('indiretos', { acao: 'grade', id: ind.id })
  const gs = await chamar('indiretos', {
    acao: 'grade_salvar',
    id: ind.id,
    rev: g0.rev,
    criar_recursos: true,
    insumos: [
      {
        recurso: {
          grupo: 'ADM',
          codigo: 'ADM-01',
          nome: 'Engenheiro residente',
          unidade: 'mês',
          preco: 18500.005
        },
        qtd: { 1: 1, 2: 1, 3: 1 }
      },
      {
        recurso: {
          grupo: 'MVE',
          codigo: 'VEI-01',
          nome: 'Caminhonete',
          unidade: 'mês',
          preco: 6400.005
        },
        qtd: { 1: 1 }
      }
    ]
  })
  // mês 1 = 24.900,01 · meses 2 e 3 = 18.500,01 (só o total arredondado daria 61.900,02)
  check(
    'grade_salvar: total = soma dos meses em centavos (61.900,03), com os 2 recursos criados',
    gs.ok === true && Number(gs.valor_total) === 61900.03 && gs.recursos_criados === 2,
    JSON.stringify(gs)
  )
  const g1 = await chamar('indiretos', { acao: 'grade', id: ind.id })
  check(
    'grade: insumos, custo de cada mês, total e versão',
    g1.total === 61900.03 &&
      Number(g1.valor_total) === 61900.03 &&
      g1.custo_por_mes.map((m) => m.custo).join() === '24900.01,18500.01,18500.01,0' &&
      g1.rev === gs.rev &&
      g1.insumos.length === 2 &&
      g1.insumos[0].codigo === 'ADM-01' &&
      g1.insumos[0].custo === 55500.02 &&
      g1.insumos[0].qtd['2'] === 1,
    JSON.stringify(g1).slice(0, 300)
  )
  const gVelho = await chamar('indiretos', {
    acao: 'grade_salvar',
    id: ind.id,
    rev: g0.rev,
    insumos: [{ recurso: { codigo: 'ADM-01' }, qtd: { 4: 9 } }]
  })
  check(
    'grade_salvar com versão antiga não grava e orienta a ler de novo',
    gVelho.ok === false && gVelho.motivo === 'desatualizado' && !!gVelho.instrucao,
    JSON.stringify(gVelho)
  )
  const gSubst = await chamar('indiretos', {
    acao: 'grade_salvar',
    id: ind.id,
    rev: g1.rev,
    modo_grade: 'substituir',
    insumos: []
  })
  check(
    'substituir a grade inteira pede confirmação',
    gSubst.precisa_confirmar === true && gSubst.impacto?.insumos_na_grade === 2,
    JSON.stringify(gSubst.impacto)
  )
  const totalDireto = await tentar('indiretos', { acao: 'salvar', id: ind.id, valor_total: 10 })
  check(
    'o total do indireto em composição não se edita',
    totalDireto.erro && /soma da composição/.test(totalDireto.texto),
    totalDireto.texto.slice(0, 120)
  )
  const volta0 = await chamar('indiretos', { acao: 'definir_modo', id: ind.id, modo: 'valor' })
  check(
    'voltar a valor fechado pede confirmação e mostra o que apaga',
    volta0.precisa_confirmar === true && volta0.impacto?.insumos_apagados === 2,
    JSON.stringify(volta0.impacto)
  )
  const volta = await chamar('indiretos', {
    acao: 'definir_modo',
    id: ind.id,
    modo: 'valor',
    confirmar: true
  })
  const semGrade = await chamar('indiretos', { acao: 'grade', id: ind.id })
  check(
    'confirmado: valor fechado com o total da composição, sem grade',
    volta.ok === true &&
      volta.modo === 'valor' &&
      Number(volta.valor_total) === 61900.03 &&
      semGrade.modo === 'valor' &&
      !!semGrade.aviso,
    JSON.stringify(volta)
  )
  await chamar('indiretos', { acao: 'excluir', id: ind.id, confirmar: true })

  // ── 4. Planejamento e cronograma ───────────────────────────────────────────────────────────────
  const cals = await chamar('calendarios', { acao: 'listar', obra_id: O })
  const cal = cals.calendarios.find((x) => x.padrao)
  await chamar('calendarios', {
    acao: 'definicao',
    obra_id: O,
    definicao: {
      calendario_id: cal.id,
      tipo: 'feriado',
      nome: 'Finados',
      data_inicio: '2026-11-02',
      data_fim: '2026-11-02',
      todo_ano: false,
      dia_semana: null,
      semana: null
    }
  })
  const enc = await chamar('equipes', { acao: 'criar_encarregado', obra_id: O, nome: 'João' })
  const eqA = await chamar('equipes', {
    acao: 'criar_equipe',
    obra_id: O,
    nome: 'Equipe A',
    tipo: 'Pavimentação',
    encarregado_id: enc.id
  })
  // a obra decide se o lançamento aponta o encarregado (padrão sim); desligar e religar pela ferramenta
  const apPadrao = await chamar('equipes', { acao: 'listar', obra_id: O })
  const apOff = await chamar('equipes', { acao: 'apontar_encarregado', obra_id: O, aponta: false })
  const apLido = await chamar('equipes', { acao: 'listar', obra_id: O })
  await chamar('equipes', { acao: 'apontar_encarregado', obra_id: O, aponta: true })
  check(
    'equipes: apontar o encarregado vem ligado, desliga pela ferramenta e o listar acompanha',
    apPadrao.aponta_encarregado === true &&
      apOff.aponta_encarregado === false &&
      apLido.aponta_encarregado === false,
    `${apPadrao.aponta_encarregado} / ${apOff.aponta_encarregado} / ${apLido.aponta_encarregado}`
  )

  // estoque: tanque pelas medidas, entrada em toneladas, leitura que ajusta, saída e o saldo pela regra da âncora
  const material = recursos.find((r) => r.grupo === 'MATERIAL')
  const calc = await chamar('estoque', {
    acao: 'calcular',
    dimensoes: {
      forma: 'cilindrico_horizontal',
      diametro: 200,
      comprimento: 600,
      tampo: { tipo: 'plano' }
    }
  })
  check(
    'estoque: cilindro de 2 m × 6 m tem 18.849,56 L',
    Math.abs(calc.capacidade_litros - 18849.56) < 0.01 && calc.altura_cm === 200,
    `${calc.capacidade_litros} L, ${calc.altura_cm} cm`
  )
  const tanque = await chamar('estoque', {
    acao: 'salvar_tanque',
    obra_id: O,
    nome: 'Tanque e2e',
    recurso_id: material.id,
    lat: -16.5,
    lng: -49.2,
    estoque_minimo: 3000,
    densidade_kg_l: 1.02,
    dimensoes: {
      forma: 'cilindrico_horizontal',
      diametro: 200,
      comprimento: 600,
      tampo: { tipo: 'plano' }
    }
  })
  await chamar('estoque', {
    acao: 'entrada',
    id: tanque.id,
    quantidade: 5,
    unidade: 't',
    documento: 'NF 1',
    momento: '2026-11-02T10:00:00-03:00'
  })
  const leit = await chamar('estoque', {
    acao: 'leitura',
    id: tanque.id,
    leitura_cm: 100,
    momento: '2026-11-03T08:00:00-03:00'
  })
  await chamar('estoque', {
    acao: 'saida',
    id: tanque.id,
    quantidade: 1000,
    terceiro: 'Usina',
    momento: '2026-11-04T09:00:00-03:00'
  })
  const [saldoT] = (await chamar('estoque', { acao: 'listar', obra_id: O })).filter(
    (x) => x.id === tanque.id
  )
  // meia altura do cilindro = metade da capacidade; a entrada de 5 t (4.901,96 L) é anterior à leitura
  check(
    'estoque: a leitura vira o saldo, a diferença é calculada e a saída desconta dela',
    Math.abs(Number(leit.quantidade) - 9424.78) < 0.01 &&
      Math.abs(Number(leit.diferenca) - (9424.78 - 4901.96)) < 0.01 &&
      Math.abs(Number(saldoT.saldo) - 8424.78) < 0.01 &&
      saldoT.status === 'normal',
    `leitura ${leit.quantidade} L, diferença ${leit.diferenca}, saldo ${saldoT.saldo}, ${saldoT.status}`
  )
  const foraRegua = await tentar('estoque', { acao: 'leitura', id: tanque.id, leitura_cm: 250 })
  check(
    'estoque: leitura fora da régua é recusada',
    foraRegua.erro && /régua/i.test(foraRegua.texto),
    foraRegua.texto.slice(0, 90)
  )
  const tabela = await chamar('estoque', { acao: 'tabela', id: tanque.id, passo_cm: 50 })
  check(
    'estoque: tabela do tanque em resumo',
    tabela.tabela.length === 5 &&
      tabela.tabela[2].altura_cm === 100 &&
      tabela.tabela[4].altura_cm === 200,
    JSON.stringify(tabela.tabela)
  )
  const semConf = await chamar('estoque', { acao: 'excluir_ativo', id: tanque.id })
  check(
    'estoque: excluir pede confirmação',
    semConf.precisa_confirmar === true,
    JSON.stringify(semConf).slice(0, 80)
  )
  await chamar('estoque', { acao: 'excluir_ativo', id: tanque.id, confirmar: true })
  const plano = await chamar('planos', {
    acao: 'criar',
    obra_id: O,
    nome: 'Rev 0',
    data_referencia_inicio: '2026-11-02'
  })
  const t1 = await chamar('tarefas', {
    acao: 'criar',
    planejamento_id: plano.id,
    item_orcamentario_id: sBase.id,
    quantidade: 1000
  })
  await chamar('tarefas', {
    acao: 'equipes',
    planejamento_id: plano.id,
    id: t1.resultado.id,
    equipes: [eqA.id]
  })
  const t2 = await chamar('tarefas', {
    acao: 'criar',
    planejamento_id: plano.id,
    item_orcamentario_id: sBase.id,
    quantidade: 500,
    nome: 'Base — 2º trecho',
    campos: { coef_producao: 0.5 }
  })
  await chamar('dependencias_marcos', {
    acao: 'dependencia',
    planejamento_id: plano.id,
    predecessora_id: t1.resultado.id,
    sucessora_id: t2.resultado.id,
    tipo: 'FS'
  })
  const lista = await chamar('tarefas', { acao: 'listar', planejamento_id: plano.id })
  const v1 = lista.find((t) => t.id === t1.resultado.id)
  const v2 = lista.find((t) => t.id === t2.resultado.id)
  check(
    't1: 03/11 → 09/11 (5 d.u., feriado 02/11)',
    v1.data_inicio === '2026-11-03' && v1.data_fim === '2026-11-09',
    `${v1.data_inicio} → ${v1.data_fim}`
  )
  check(
    't2 depois da t1: 10/11 → 16/11',
    v2.data_inicio === '2026-11-10' && v2.data_fim === '2026-11-16',
    `${v2.data_inicio} → ${v2.data_fim}`
  )
  const leitura = await chamar('cronograma', { acao: 'ler', planejamento_id: plano.id })
  check('cronograma.ler devolve as 2 tarefas', leitura.tarefas.length === 2)

  // ── 4b. Indireto mês a mês no cronograma (migração 0077) ───────────────────────────────────────
  const indM = await chamar('indiretos', {
    acao: 'salvar',
    obra_id: O,
    codigo: 'IM-01',
    descricao: 'Administração mês a mês',
    tipo: 'admin_local',
    modo: 'analitico',
    meses: 3
  })
  const gm0 = await chamar('indiretos', { acao: 'grade', id: indM.id })
  const gm = await chamar('indiretos', {
    acao: 'grade_salvar',
    id: indM.id,
    rev: gm0.rev,
    insumos: [{ recurso: { codigo: 'ADM-01' }, qtd: { 1: 1, 2: 1, 3: 0.5 } }]
  })
  const agM = await chamar('agrupadores', {
    acao: 'criar',
    obra_id: O,
    descricao: 'Administração mês a mês',
    qtd_ref_modo: 'manual',
    quantidade_referencia: 1,
    unidade_referencia: 'vb'
  })
  await chamar('agrupadores', { acao: 'editar', id: agM.id, indireto_id: indM.id })
  const cfgM = { distribuicao: 'analitico', receita_modo: 'mesma_logica_custo' }
  const tM = await chamar('tarefas', {
    acao: 'indireta',
    planejamento_id: plano.id,
    item_orcamentario_id: agM.id,
    indireto_config: cfgM
  })
  const tM2 = await tentar('tarefas', {
    acao: 'indireta',
    planejamento_id: plano.id,
    item_orcamentario_id: agM.id,
    indireto_config: cfgM
  })
  const tCont = await tentar('tarefas', {
    acao: 'indireta',
    planejamento_id: plano.id,
    item_orcamentario_id: agM.id,
    indireto_config: { ...cfgM, distribuicao: 'continuo', custo_periodicidade: 'mes' }
  })
  check(
    'tarefa mês a mês criada pelo MCP; a segunda do mesmo item e a contínua dele são recusadas',
    !!tM.resultado?.id &&
      tM.calculo?.recalculado === true &&
      tM2.erro &&
      /uma vez só/.test(tM2.texto) &&
      tCont.erro &&
      /mês a mês/.test(tCont.texto),
    `${tM2.texto.slice(0, 80)} | ${tCont.texto.slice(0, 80)}`
  )
  const lerM = await chamar('cronograma', { acao: 'ler', planejamento_id: plano.id })
  const iM = lerM.indiretos?.find((x) => x.tarefa_id === tM.resultado.id)
  // 18.500,005 → 18.500,01 nos meses 1 e 2; 9.250,0025 → 9.250,00 no mês 3
  check(
    'cronograma.ler: o mês a mês com o custo da grade ao centavo e a abertura por mês (Mês 1 = nov/26)',
    gm.ok === true &&
      Number(gm.valor_total) === 46250.02 &&
      iM?.distribuicao === 'analitico' &&
      iM.custo === 46250.02 &&
      iM.meses.map((m) => m.custo).join() === '18500.01,18500.01,9250' &&
      iM.meses[0].mes === 'Mês 1 · nov/26' &&
      iM.inicio === '2026-11-02' &&
      iM.fim === '2027-01-31' &&
      lerM.tarefas.length === 2,
    JSON.stringify(iM).slice(0, 300)
  )
  const listaM = await chamar('tarefas', {
    acao: 'listar',
    planejamento_id: plano.id,
    filtro_servico: agM.id
  })
  check(
    'tarefas.listar traz a configuração mês a mês, com a barra gravada pelo cálculo',
    listaM.length === 1 &&
      listaM[0].indireto_config?.distribuicao === 'analitico' &&
      listaM[0].data_inicio === '2026-11-02' &&
      listaM[0].data_fim === '2027-01-31',
    JSON.stringify(listaM[0]?.indireto_config)
  )
  const escopo = await chamar('planos', { acao: 'escopo', planejamento_id: plano.id })
  check(
    'planos.escopo soma as tarefas de cada serviço do orçamento',
    Array.isArray(escopo.servicos) &&
      escopo.servicos.length > 0 &&
      escopo.servicos.every((x) => Math.abs(x.orcado - x.distribuido - x.saldo) < 1e-6) &&
      escopo.servicos.some((x) => x.tarefas.length > 0),
    JSON.stringify(escopo).slice(0, 300)
  )
  const prev = await chamar('planos', { acao: 'promover', planejamento_id: plano.id })
  check('promover sem confirmar não trava', prev.precisa_confirmar === true)
  const lb = await chamar('planos', {
    acao: 'promover',
    planejamento_id: plano.id,
    confirmar: true
  })
  check('linha de base travada e vigente', lb.vigente === true, JSON.stringify(lb))
  const ctl = await chamar('cronograma', { acao: 'controle', planejamento_id: plano.id })
  check(
    'plano travado fica em controle: executado e término previsto por tarefa',
    !!ctl.obra &&
      ctl.tarefas.length === 2 &&
      ctl.tarefas.every((t) => 'grau' in t && 'fim_previsto' in t),
    JSON.stringify({ obra: ctl.obra, extra: ctl.indireto_a_mais_total })
  )
  const trava = await chamar('planos', { acao: 'trava', obra_id: O })
  check('trava da cadeia cita o plano vigente', String(trava).includes('vigente'), String(trava))
  const diff = await chamar('planos', { acao: 'premissas_diff', planejamento_id: plano.id })
  check('premissas da linha de base sem mudança', diff.mudou === false, JSON.stringify(diff))
  const orcRecalc = await chamar('orcamento_resumo', { acao: 'recalcular', obra_id: O })
  check('recálculo do orçamento pelo MCP', orcRecalc.ok === true, JSON.stringify(orcRecalc))
  const pront = await chamar('obras', { acao: 'prontidao', obra_id: O })
  const etapa = (k) => pront.etapas.find((e) => e.chave === k)?.situacao
  check(
    'prontidão: composições e linha de base ok, produção pendente',
    etapa('composicoes') === 'ok' &&
      etapa('linha_base') === 'ok' &&
      etapa('producao') === 'pendente',
    pront.etapas.map((e) => `${e.chave}:${e.situacao}`).join(' ')
  )
  const exVigente = await tentar('quantidades_locais', {
    acao: 'excluir',
    trecho_id: principal.id,
    confirmar: true
  })
  check(
    'excluir quantidades é recusado com plano vigente',
    exVigente.erro && /vigente/.test(exVigente.texto),
    exVigente.texto.slice(0, 160)
  )
  const totais = await chamar('quantidades_locais', { acao: 'totais', obra_id: O })
  check(
    'totais nos trechos: um por serviço, numa chamada',
    totais.length > 0 && totais.every((s) => typeof s.distribuido_nos_trechos === 'number'),
    JSON.stringify(totais.map((s) => [s.codigo, s.distribuido_nos_trechos]))
  )
  check(
    'totais: saldo sem local e divisão por trecho de cada serviço',
    totais.every(
      (s) =>
        typeof s.sem_local === 'number' &&
        Math.abs(
          Object.values(s.por_trecho).reduce((t, v) => t + v, 0) - s.distribuido_nos_trechos
        ) < 0.001
    ),
    JSON.stringify(totais.map((s) => [s.codigo, s.sem_local, s.por_trecho]))
  )
  const qtdLocal = await chamar('quantidades_locais', { acao: 'ler', trecho_id: principal.id })
  check(
    'quantidades do local lidas numa chamada (faixas com os valores por serviço)',
    Array.isArray(qtdLocal.segmentos) &&
      qtdLocal.segmentos.every((f) => typeof f.ini === 'number' && typeof f.valores === 'object'),
    JSON.stringify({ modo: qtdLocal.modo, faixas: qtdLocal.segmentos.length })
  )

  // ── 5. Produção ────────────────────────────────────────────────────────────────────────────────
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  const prod = await chamar('producao', {
    acao: 'lancar',
    obra_id: O,
    lancamento: {
      data: ontem,
      item_orcamentario_id: sBase.id,
      quantidade: 150,
      equipe_id: eqA.id,
      encarregado_id: enc.id
    }
  })
  check('produção lançada', !!prod.id)
  const futura = await tentar('producao', {
    acao: 'lancar',
    obra_id: O,
    lancamento: { data: '2099-01-01', item_orcamentario_id: sBase.id, quantidade: 1 }
  })
  check(
    'produção no futuro é recusada (regra do banco chega à IA)',
    futura.erro,
    futura.texto.slice(0, 90)
  )

  // ── 6. Transporte e viagens ────────────────────────────────────────────────────────────────────
  // quantidade lançada pelo usuário; DMT pelo eixo (acesso + estacas) e por distância fixa; peso exige ticket
  await chamar('parametros_servico', {
    acao: 'salvar',
    obra_id: O,
    item_orcamentario_id: sEsc.id,
    modo_lancamento: 'viagens',
    medicao_viagem: 'volume'
  })
  const pista = await chamar('transporte', {
    acao: 'salvar_local',
    obra_id: O,
    nome: 'Pista (corte/aterro)',
    tipo: 'pista',
    trecho_id: principal.id
  })
  const jaz = await chamar('transporte', {
    acao: 'salvar_local',
    obra_id: O,
    nome: 'Jazida J1',
    tipo: 'jazida',
    trecho_id: principal.id,
    estaca_acesso_m: 1000,
    distancia_acesso_km: 2.5
  })
  const caixa = await chamar('transporte', {
    acao: 'salvar_local',
    obra_id: O,
    nome: 'Caixa de empréstimo CE-1',
    tipo: 'caixa_emprestimo',
    trecho_id: principal.id,
    estaca_acesso_m: 4000,
    distancia_acesso_km: 0.3
  })
  const bf = await chamar('transporte', {
    acao: 'salvar_local',
    obra_id: O,
    nome: 'Bota-fora',
    tipo: 'bota_fora'
  })
  await chamar('transporte', {
    acao: 'rota',
    obra_id: O,
    origem_id: pista.id,
    destino_id: bf.id,
    dmt_km: 2.5
  })
  const semDmt = await tentar('viagens', {
    acao: 'salvar',
    obra_id: O,
    data: ontem,
    viagens: [
      { item_orcamentario_id: sEsc.id, origem_id: jaz.id, destino_id: bf.id, quantidade: 12 }
    ]
  })
  check(
    'viagem sem DMT possível (sem estaca de acesso nem distância fixa) é recusada',
    semDmt.erro && /DMT/.test(semDmt.texto),
    semDmt.texto.slice(0, 120)
  )
  const ficha = await chamar('viagens', {
    acao: 'salvar',
    obra_id: O,
    data: ontem,
    motorista: 'Zé',
    equipe_id: eqA.id,
    encarregado_id: enc.id,
    viagens: [
      // jazida (acesso 2,5 km na estaca 1000 m) → aterro na estaca 3000 m: 2,5 + 2,0 = 4,5 km
      {
        item_orcamentario_id: sEsc.id,
        origem_id: jaz.id,
        destino_id: pista.id,
        estaca_descarga_m: 3000,
        quantidade: 12
      },
      // corte 1500 → aterro 2700: 1,2 km
      {
        item_orcamentario_id: sEsc.id,
        origem_id: pista.id,
        destino_id: pista.id,
        estaca_carga_m: 1500,
        estaca_descarga_m: 2700,
        quantidade: 12
      },
      // caixa de empréstimo (0,3 km na estaca 4000) → aterro 3500: 0,8 km
      {
        item_orcamentario_id: sEsc.id,
        origem_id: caixa.id,
        destino_id: pista.id,
        estaca_descarga_m: 3500,
        quantidade: 12
      },
      // corte 1000 → bota-fora pela distância fixa
      {
        item_orcamentario_id: sEsc.id,
        origem_id: pista.id,
        destino_id: bf.id,
        estaca_carga_m: 1000,
        quantidade: 12
      }
    ]
  })
  await chamar('parametros_servico', {
    acao: 'salvar',
    obra_id: O,
    item_orcamentario_id: sEsc.id,
    medicao_viagem: 'peso'
  })
  const semTicket = await tentar('viagens', {
    acao: 'salvar',
    obra_id: O,
    data: ontem,
    viagens: [
      {
        item_orcamentario_id: sEsc.id,
        origem_id: pista.id,
        destino_id: pista.id,
        estaca_carga_m: 100,
        estaca_descarga_m: 200,
        quantidade: 20
      }
    ]
  })
  check(
    'serviço medido por peso exige o ticket',
    semTicket.erro && /ticket/.test(semTicket.texto),
    semTicket.texto.slice(0, 120)
  )
  const pv = await chamar('producao', { acao: 'listar', obra_id: O, item_orcamentario_id: sEsc.id })
  const somaPv = pv.reduce((t, x) => t + Number(x.qtd ?? x.quantidade), 0)
  check(
    'viagens viram produção com equipe (4 × 12 = 48)',
    Math.abs(somaPv - 48) < 1e-6 && pv.every((x) => x.equipe_id === eqA.id),
    JSON.stringify(pv.map((x) => [x.qtd ?? x.quantidade, x.equipe_id, x.posicao_inicio_m]))
  )
  const fichas = await chamar('viagens', { acao: 'listar', obra_id: O })
  const vs = (fichas.find((f) => f.id === ficha.id)?.viagens ?? []).sort(
    (a, b) => a.ordem - b.ordem
  )
  check(
    'DMT pelo eixo e pela distância fixa (4,5 · 1,2 · 0,8 · 2,5 km)',
    JSON.stringify(vs.map((v) => [Number(v.dmt_km), v.dmt_origem])) ===
      JSON.stringify([
        [4.5, 'geometria'],
        [1.2, 'geometria'],
        [0.8, 'geometria'],
        [2.5, 'rota']
      ]),
    JSON.stringify(vs.map((v) => [v.dmt_km, v.dmt_origem, v.quantidade]))
  )

  // ── 7. Medição (QDM das viagens) ───────────────────────────────────────────────────────────────
  const med = await chamar('analises', {
    acao: 'medicao_xlsx',
    obra_id: O,
    de: '2026-11-01',
    ate: ontem,
    incluir_fotos: false
  })
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(Buffer.from(med.base64, 'base64'))
  const abaQdm = wb.worksheets.find((w) =>
    String(w.getCell(1, 1).value).includes('quadro de distribuição')
  )
  check(
    'medição em xlsx com a aba do QDM',
    !!abaQdm && med.total_medido > 0,
    `${wb.worksheets.map((w) => w.name).join(', ')}`
  )

  // ── 8. Alertas ─────────────────────────────────────────────────────────────────────────────────
  // chave estável: a rodada seguinte não recria; silenciado continua calado; "sem foto" é um por serviço
  const recalc = async () =>
    (await chamar('alertas', { acao: 'recalcular', obra_id: O })).resultados[0]
  const ra = await recalc()
  const rb = await recalc()
  check(
    'alertas: a rodada seguinte não recria nem resolve',
    rb.inseridos === 0 && rb.resolvidos === 0 && rb.abertos === ra.abertos && ra.abertos > 0,
    JSON.stringify(rb)
  )
  const abertos = await chamar('alertas', { acao: 'listar', obra_id: O, status: 'aberto' })
  const semFoto = abertos.filter((a) => a.tipo === 'sem_foto_periodo')
  check(
    'sem foto: um alerta por serviço, sem a produção das viagens',
    semFoto.length === 1 && semFoto[0].contexto?.item_orcamentario_id === sBase.id,
    JSON.stringify(semFoto.map((a) => a.titulo))
  )
  if (semFoto[0]) {
    const amanha = new Date(Date.now() + 86400000).toISOString()
    await chamar('alertas', { acao: 'silenciar', obra_id: O, id: semFoto[0].id, ate: amanha })
    const rc = await recalc()
    const todos = await chamar('alertas', { acao: 'listar', obra_id: O })
    check(
      'alerta silenciado não reabre na rodada seguinte',
      todos.find((a) => a.id === semFoto[0].id)?.status === 'silenciado' &&
        rc.inseridos === 0 &&
        !todos.some((a) => a.status === 'aberto' && a.tipo === 'sem_foto_periodo'),
      JSON.stringify(rc)
    )
  }

  // integrações: obra sem vínculo; sem o SIGA conectado na empresa, vincular é recusado com o motivo
  const semVinculo = await chamar('integracoes', { acao: 'status', obra_id: O })
  const vincular = await tentar('integracoes', {
    acao: 'vincular',
    obra_id: O,
    projeto_id: 1,
    projeto_codigo: 'E2E'
  })
  check(
    'integracoes: obra sem vínculo e vincular sem o SIGA conectado é recusado com o motivo',
    semVinculo.vinculada === false && vincular.erro && /SIGA/.test(vincular.texto),
    `${JSON.stringify(semVinculo)} / ${vincular.texto.slice(0, 100)}`
  )
  const gravacaoSem = await tentar('integracoes', {
    acao: 'gravacao',
    obra_id: O,
    modo: 'simulacao'
  })
  const filaSem = await chamar('integracoes', { acao: 'fila', obra_id: O })
  check(
    'integracoes: obra sem vínculo não tem gravação a ligar e a fila vem vazia',
    gravacaoSem.erro &&
      /SIGA/.test(gravacaoSem.texto) &&
      Array.isArray(filaSem) &&
      filaSem.length === 0,
    `${gravacaoSem.texto.slice(0, 80)} / ${JSON.stringify(filaSem).slice(0, 40)}`
  )
  const documentosSem = await chamar('integracoes', { acao: 'documentos', obra_id: O })
  const carreteiroSem = await tentar('integracoes', {
    acao: 'gravacao',
    obra_id: O,
    modo: 'simulacao',
    modulo: 'carreteiro'
  })
  check(
    'integracoes: obra sem vínculo não tem documento enviado ao SIGA nem Carreteiro a ligar',
    Array.isArray(documentosSem) &&
      documentosSem.length === 0 &&
      carreteiroSem.erro &&
      /SIGA/.test(carreteiroSem.texto),
    `${JSON.stringify(documentosSem).slice(0, 40)} / ${carreteiroSem.texto.slice(0, 80)}`
  )
  const usuariosSiga = await tentar('integracoes', { acao: 'usuarios', obra_id: O })
  check(
    'integracoes: usuários do SIGA em empresa sem a integração é recusado com o motivo',
    usuariosSiga.erro && /SIGA/.test(usuariosSiga.texto),
    usuariosSiga.texto.slice(0, 100)
  )

  // ── 8b. Conserva (migrações 0078, 0079 e 0081) ─────────────────────────────────────────────────
  // Obra própria. A capacidade `conserva` da empresa não é ligada pela IA (é o que foi contratado): com E2E_ANON
  // (a chave pública do stack local) e um usuário god, o roteiro liga a capacidade por fora, cobre a obra de
  // conserva inteira e desfaz no fim; sem isso, confere só as recusas.
  {
    const EMP = eu.usuario.empresa_id ?? eu.empresas[0]?.id
    const obraC = await chamar('obras', {
      acao: 'criar',
      nome: `MCP conserva ${STAMP}`,
      codigo: `MCC-${STAMP}`,
      empresa_id: EMP
    })
    const OC = obraC.id
    let trator = null
    let sbGod = null
    let ligouCapacidade = false
    try {
      const capAntes = await chamar('consultar', {
        tabela: 'empresa_capacidade',
        filtros: [
          { coluna: 'empresa_id', op: 'eq', valor: EMP },
          { coluna: 'chave', op: 'eq', valor: 'conserva' }
        ]
      })
      const jaTem = capAntes.linhas.some((l) => l.valor === true)
      if (!jaTem) {
        const semCap = await tentar('obras', {
          acao: 'definir_modalidade',
          obra_id: OC,
          modalidade: 'conserva'
        })
        check(
          'conserva: sem a capacidade da empresa a modalidade é recusada com o motivo',
          semCap.erro && /habilitada/.test(semCap.texto),
          semCap.texto.slice(0, 90)
        )
      }
      const foraDaConserva = await tentar('conserva', {
        acao: 'servico_salvar',
        obra_id: OC,
        servico: { descricao: 'Roçada mecanizada', unidade: 'ha' }
      })
      check(
        'conserva: serviço sem composição só é cadastrado em obra de conserva',
        foraDaConserva.erro && /conserva/.test(foraDaConserva.texto),
        foraDaConserva.texto.slice(0, 90)
      )

      if (!jaTem && process.env.E2E_ANON && eu.usuario.role === 'god') {
        const { createClient } = await import('@supabase/supabase-js')
        sbGod = createClient(URL_LOCAL, process.env.E2E_ANON, {
          auth: { persistSession: false, autoRefreshToken: false }
        })
        await sbGod.auth.signInWithPassword({ email: EMAIL, password: SENHA })
        const { error } = await sbGod
          .from('empresa_capacidade')
          .upsert({ empresa_id: EMP, chave: 'conserva', valor: true })
        ligouCapacidade = !error
      }

      if (jaTem || ligouCapacidade) {
        const mod = await chamar('obras', {
          acao: 'definir_modalidade',
          obra_id: OC,
          modalidade: 'conserva'
        })
        check('conserva: com a capacidade a obra vira conserva', mod.modalidade === 'conserva')

        // rodovia com lados, traçado (≈ 2,13 km para oeste) e marcos de km
        const br = await chamar('trechos', {
          acao: 'criar',
          obra_id: OC,
          nome: 'BR-060',
          tipo: 'eixo',
          comprimento_m: 2000,
          unidade_espaco_padrao: 'km',
          marcador_valor_inicial: 190,
          lado_rotulos: { LD: 'Sul', LE: 'Norte' }
        })
        await chamar('trechos', {
          acao: 'geometria',
          obra_id: OC,
          id: br.id,
          coordenadas: [
            [-49.3, -16.7],
            [-49.31, -16.7],
            [-49.32, -16.7]
          ]
        })
        const marcosPedido = await chamar('trechos', {
          acao: 'marcos_salvar',
          obra_id: OC,
          id: br.id,
          marcos: [
            { km: 190, lat: -16.7, lng: -49.3 },
            { km: 191, lat: -16.7001, lng: -49.309389 },
            { km: 192, lat: -16.7, lng: -49.318777 }
          ]
        })
        const marcosGravados = await chamar('trechos', {
          acao: 'marcos_salvar',
          obra_id: OC,
          id: br.id,
          confirmar: true,
          marcos: [
            { km: 190, lat: -16.7, lng: -49.3 },
            { km: 191, lat: -16.7001, lng: -49.309389 },
            { km: 192, lat: -16.7, lng: -49.318777 }
          ]
        })
        const marcos = await chamar('trechos', { acao: 'marcos', obra_id: OC, id: br.id })
        const locais = await chamar('trechos', { acao: 'listar', obra_id: OC })
        const m191 = marcos.find((m) => Number(m.km) === 191)
        check(
          'trechos: marcos de km gravados com confirmação; o banco calcula a posição e a distância no traçado',
          marcosPedido.precisa_confirmar === true &&
            marcosGravados.marcos === 3 &&
            marcos.length === 3 &&
            Number(m191?.posicao_m) === 1000 &&
            Math.abs(Number(m191?.dist_m) - 1000) < 2 &&
            locais[0]?.lado_rotulos?.LD === 'Sul' &&
            typeof locais[0]?.eixo_versao === 'string',
          JSON.stringify({ m191, eixo: locais[0]?.eixo_versao, lados: locais[0]?.lado_rotulos })
        )
        const marcosTrocados = await tentar('trechos', {
          acao: 'marcos_salvar',
          obra_id: OC,
          id: br.id,
          confirmar: true,
          marcos: [
            { km: 190, lat: -16.7, lng: -49.318777 },
            { km: 191, lat: -16.7, lng: -49.309389 },
            { km: 192, lat: -16.7, lng: -49.3 }
          ]
        })
        const marcosDepois = await chamar('trechos', { acao: 'marcos', obra_id: OC, id: br.id })
        check(
          'trechos: marcos contra o sentido do traçado são recusados e os anteriores ficam',
          marcosTrocados.erro && /traçado/.test(marcosTrocados.texto) && marcosDepois.length === 3,
          marcosTrocados.texto.slice(0, 90)
        )

        // equipe, trator da frota e o equipamento da obra com apelido
        const eqC = await chamar('equipes', {
          acao: 'criar_equipe',
          obra_id: OC,
          nome: 'Roçada 1',
          tipo: 'Conserva'
        })
        trator = await chamar('frota', {
          acao: 'salvar',
          empresa_id: EMP,
          prefixo: `TR-${STAMP}`,
          tipo: 'trator',
          modelo: 'Trator com roçadeira'
        })
        const tp01 = await chamar('conserva', {
          acao: 'equipamento_salvar',
          obra_id: OC,
          veiculo_id: trator.id,
          apelido: 'TP 01',
          equipe_id: eqC.id
        })
        const apelidoRepetido = await tentar('conserva', {
          acao: 'equipamento_salvar',
          obra_id: OC,
          veiculo_id: trator.id,
          apelido: 'TP 01'
        })
        const equipamentos = await chamar('conserva', { acao: 'equipamentos', obra_id: OC })
        check(
          'conserva: equipamento da obra com apelido, veículo da frota (tipo trator) e equipe; apelido não repete',
          trator.tipo === 'trator' &&
            !!tp01.id &&
            apelidoRepetido.erro &&
            equipamentos.length === 1 &&
            equipamentos[0].veiculo?.prefixo === `TR-${STAMP}` &&
            equipamentos[0].equipe?.nome === 'Roçada 1',
          JSON.stringify(equipamentos[0])
        )

        // contrato, serviços com a forma de medir e frentes
        const contrato = await chamar('conserva', {
          acao: 'contrato_salvar',
          obra_id: OC,
          numero: '10',
          nome: 'Conserva BR-060',
          vigencia_inicio: '2026-05-01'
        })
        const rocada = await chamar('conserva', {
          acao: 'servico_salvar',
          obra_id: OC,
          servico: {
            descricao: 'Roçada mecanizada',
            unidade: 'ha',
            modo_medicao: 'extensao_largura',
            medida_fator: 0.0001,
            pede_lado: true,
            pede_chuva: true,
            pede_gps: true
          }
        })
        const remendo = await chamar('conserva', {
          acao: 'servico_salvar',
          obra_id: OC,
          servico: {
            descricao: 'Remendo profundo',
            unidade: 't',
            modo_medicao: 'dimensoes',
            medida_fator: 2.4,
            pede_lado: true,
            pede_faixa: true
          }
        })
        const comPreco = await tentar('conserva', {
          acao: 'servico_salvar',
          obra_id: OC,
          servico: { descricao: 'Com preço', unidade: 'm', preco_venda: 10 }
        })
        const fRocada = await chamar('conserva', {
          acao: 'frente_salvar',
          obra_id: OC,
          nome: 'Roçada mecanizada',
          layout: 'area_lado',
          executor: 'equipamento',
          contrato_id: contrato.id
        })
        const fRemendo = await chamar('conserva', {
          acao: 'frente_salvar',
          obra_id: OC,
          nome: 'Remendos',
          layout: 'dimensoes'
        })
        await chamar('conserva', {
          acao: 'frente_servicos',
          obra_id: OC,
          id: fRocada.id,
          servicos: [rocada.id]
        })
        const nRemendo = await chamar('conserva', {
          acao: 'frente_servicos',
          obra_id: OC,
          id: fRemendo.id,
          servicos: [{ item_orcamentario_id: remendo.id, rotulo: 'Remendo' }]
        })
        const frentes = await chamar('conserva', { acao: 'frentes', obra_id: OC })
        const servicos = await chamar('conserva', { acao: 'servicos', obra_id: OC })
        const sRocada = servicos.find((s) => s.id === rocada.id)
        check(
          'conserva: contrato, serviços com a forma de medir (sem preço de venda) e frentes com os serviços',
          !!contrato.id &&
            comPreco.erro &&
            /preco_venda|preço/.test(comPreco.texto) &&
            nRemendo.servicos === 1 &&
            frentes.length === 2 &&
            frentes.find((f) => f.id === fRemendo.id)?.servicos[0]?.rotulo === 'Remendo' &&
            servicos.length === 2 &&
            sRocada?.parametro?.modo_medicao === 'extensao_largura' &&
            Number(sRocada?.parametro?.medida_fator) === 0.0001 &&
            sRocada?.parametro?.exige_local === true &&
            sRocada?.frentes[0] === fRocada.id,
          JSON.stringify({
            frentes: frentes.length,
            servicos: servicos.length,
            par: sRocada?.parametro
          })
        )

        // lançamento por medida: a quantidade enviada é ignorada
        const hojeC = new Date().toISOString().slice(0, 10)
        const lRocada = await chamar('producao', {
          acao: 'lancar',
          obra_id: OC,
          lancamento: {
            data: hojeC,
            item_orcamentario_id: rocada.id,
            quantidade: 999,
            trecho_id: br.id,
            posicao_inicio_m: 500,
            posicao_fim_m: 1200,
            lado: 'LD',
            largura_m: 4,
            equipamento_id: tp01.id,
            chuva: true,
            gps: {
              inicio: { lat: -16.7, lng: -49.3047, posicao_m: 520 },
              fim: { lat: -16.7, lng: -49.3113, posicao_m: 1190 }
            }
          }
        })
        const lRemendo = await chamar('producao', {
          acao: 'lancar',
          obra_id: OC,
          lancamento: {
            data: hojeC,
            item_orcamentario_id: remendo.id,
            trecho_id: br.id,
            posicao_inicio_m: 1500,
            lado: 'LE',
            faixa: 'F2',
            comprimento_m: 3,
            largura_m: 1.2,
            espessura_m: 0.05,
            equipe_id: eqC.id
          }
        })
        const semLado = await tentar('producao', {
          acao: 'lancar',
          obra_id: OC,
          lancamento: {
            data: hojeC,
            item_orcamentario_id: rocada.id,
            trecho_id: br.id,
            posicao_inicio_m: 0,
            posicao_fim_m: 100,
            largura_m: 4,
            equipamento_id: tp01.id
          }
        })
        const ladoQueNaoTem = await tentar('producao', {
          acao: 'lancar',
          obra_id: OC,
          lancamento: {
            data: hojeC,
            item_orcamentario_id: rocada.id,
            trecho_id: br.id,
            posicao_inicio_m: 0,
            posicao_fim_m: 100,
            largura_m: 4,
            lado: 'CC',
            equipamento_id: tp01.id
          }
        })
        const semEquipamento = await tentar('producao', {
          acao: 'lancar',
          obra_id: OC,
          lancamento: {
            data: hojeC,
            item_orcamentario_id: rocada.id,
            trecho_id: br.id,
            posicao_inicio_m: 0,
            posicao_fim_m: 100,
            largura_m: 4,
            lado: 'LD'
          }
        })
        // editar sem as chaves de medida: o que não vai fica; a quantidade continua a da medida
        await chamar('producao', {
          acao: 'editar',
          obra_id: OC,
          id: lRocada.id,
          lancamento: {
            data: hojeC,
            item_orcamentario_id: rocada.id,
            quantidade: 5,
            trecho_id: br.id,
            posicao_inicio_m: 500,
            posicao_fim_m: 1200,
            obs: 'conferido'
          }
        })
        const lista = await chamar('producao', { acao: 'listar', obra_id: OC })
        const vRocada = lista.find((l) => l.id === lRocada.id)
        const vRemendo = lista.find((l) => l.id === lRemendo.id)
        check(
          'produção por medida: área em ha e peso em t calculados pelo banco, com frente, equipamento, equipe e lado',
          Number(vRocada?.qtd) === 0.28 &&
            Number(vRocada?.comprimento_m) === 700 &&
            vRocada?.frente_nome === 'Roçada mecanizada' &&
            vRocada?.contrato_numero === '10' &&
            vRocada?.equipamento_apelido === 'TP 01' &&
            vRocada?.equipe_id === eqC.id &&
            vRocada?.lado === 'LD' &&
            vRocada?.lado_rotulo === 'Sul' &&
            vRocada?.chuva === true &&
            Number(vRocada?.gps_desvio_m) === 20 &&
            vRocada?.tem_gps === true &&
            !('gps' in vRocada) &&
            vRocada?.obs === 'conferido' &&
            Number(vRemendo?.qtd) === 0.432 &&
            Number(vRemendo?.posicao_fim_m) === 1503 &&
            vRemendo?.frente_nome === 'Remendos' &&
            vRemendo?.faixa === 'F2' &&
            vRemendo?.lado_rotulo === 'Norte',
          JSON.stringify({
            rocada: [
              vRocada?.qtd,
              vRocada?.frente_nome,
              vRocada?.equipamento_apelido,
              vRocada?.lado_rotulo,
              vRocada?.gps_desvio_m
            ],
            remendo: [vRemendo?.qtd, vRemendo?.posicao_fim_m, vRemendo?.faixa]
          })
        )
        check(
          'produção por medida: sem lado, lado que o local não tem e frente por equipamento sem equipamento são recusados',
          semLado.erro &&
            /lado/.test(semLado.texto) &&
            ladoQueNaoTem.erro &&
            /não tem o lado/.test(ladoQueNaoTem.texto) &&
            semEquipamento.erro &&
            /equipamento/.test(semEquipamento.texto),
          `${semLado.texto.slice(0, 50)} / ${ladoQueNaoTem.texto.slice(0, 50)} / ${semEquipamento.texto.slice(0, 60)}`
        )

        // a forma de medir também se muda pela parametrização; viagens não combinam com medida
        const parRemendo = await chamar('parametros_servico', {
          acao: 'salvar',
          obra_id: OC,
          item_orcamentario_id: remendo.id,
          medida_fator: 2.5
        })
        const viagensComMedida = await tentar('parametros_servico', {
          acao: 'salvar',
          obra_id: OC,
          item_orcamentario_id: remendo.id,
          modo_lancamento: 'viagens'
        })
        check(
          'parametros_servico: forma de medir e fator pela parametrização; viagens com medida é recusado',
          parRemendo.modo_medicao === 'dimensoes' &&
            Number(parRemendo.medida_fator) === 2.5 &&
            parRemendo.pede_faixa === true &&
            viagensComMedida.erro &&
            /viagens/.test(viagensComMedida.texto),
          `${parRemendo.modo_medicao} ${parRemendo.medida_fator} / ${viagensComMedida.texto.slice(0, 70)}`
        )

        const pront = await chamar('obras', { acao: 'prontidao', obra_id: OC })
        const chaves = pront.etapas.map((e) => e.chave)
        check(
          'prontidão da conserva: etapas próprias, sem orçamento, plano nem linha de base',
          ['frentes', 'medicao', 'equipes', 'locais', 'equipamentos', 'producao'].every((k) =>
            chaves.includes(k)
          ) &&
            !chaves.some((k) => ['orcamento', 'composicoes', 'plano', 'linha_base'].includes(k)) &&
            pront.etapas.find((e) => e.chave === 'frentes')?.situacao === 'ok' &&
            pront.etapas.find((e) => e.chave === 'locais')?.situacao === 'ok' &&
            pront.etapas.find((e) => e.chave === 'producao')?.situacao === 'ok',
          chaves.join(', ')
        )

        // serviço por contagem numa frente de extensão (a poda numa aba de limpeza de drenagem): a quantidade vai
        // digitada na coluna de produção da planilha e volta na importação
        const poda = await chamar('conserva', {
          acao: 'servico_salvar',
          obra_id: OC,
          servico: {
            descricao: 'Poda de árvores',
            unidade: 'un',
            modo_medicao: 'contagem',
            medida_fator: 1,
            pede_lado: true
          }
        })
        const fLimpeza = await chamar('conserva', {
          acao: 'frente_salvar',
          obra_id: OC,
          nome: 'Limpeza de drenagem',
          layout: 'extensao',
          contrato_id: contrato.id
        })
        await chamar('conserva', {
          acao: 'frente_servicos',
          obra_id: OC,
          id: fLimpeza.id,
          servicos: [poda.id]
        })
        await chamar('producao', {
          acao: 'lancar',
          obra_id: OC,
          lancamento: {
            data: hojeC,
            item_orcamentario_id: poda.id,
            quantidade: 3,
            trecho_id: br.id,
            posicao_inicio_m: 800,
            posicao_fim_m: 800,
            lado: 'LE',
            equipe_id: eqC.id
          }
        })

        // planilha de produção do contrato: exporta e importa o mesmo arquivo (prévia, gravação e desfazer)
        const planilha = await chamar('conserva', {
          acao: 'planilha_exportar',
          obra_id: OC,
          numero: '10'
        })
        const previaPl = await chamar('conserva', {
          acao: 'planilha_importar',
          obra_id: OC,
          numero: '10',
          arquivo_base64: planilha.base64
        })
        const totalRocada = previaPl.impacto?.totais?.find((t) => t.aba === 'Roçada mecanizada')
        const totalLimpeza = previaPl.impacto?.totais?.find((t) => t.aba === 'Limpeza de drenagem')
        const gravadoPl = await chamar('conserva', {
          acao: 'planilha_importar',
          obra_id: OC,
          numero: '10',
          arquivo_base64: planilha.base64,
          confirmar: true
        })
        const podaImportada = (
          await chamar('producao', {
            acao: 'listar',
            obra_id: OC,
            item_orcamentario_id: poda.id
          })
        ).find((l) => l.importacao_id === gravadoPl.importacao_id)
        const desfeitoPl = await chamar('producao', {
          acao: 'desfazer_importacao',
          obra_id: OC,
          importacao_id: gravadoPl.importacao_id,
          confirmar: true
        })
        check(
          'conserva: planilha de produção do contrato; a contagem na aba de extensão volta com a quantidade; importar mostra a prévia, grava e desfaz',
          /^Produção diária .+ contrato 10\.xlsx$/.test(planilha.arquivo) &&
            planilha.abas.some((a) => a.aba === 'Roçada mecanizada' && a.linhas === 1) &&
            planilha.abas.some((a) => a.aba === 'Limpeza de drenagem' && a.linhas === 1) &&
            planilha.base64.length > 1000 &&
            previaPl.precisa_confirmar === true &&
            previaPl.impacto.lancamentos_para_gravar === 2 &&
            previaPl.impacto.recusados === 0 &&
            Math.abs(Number(totalRocada?.totalPlanilha) - 0.28) < 1e-6 &&
            Math.abs(Number(totalRocada?.totalInfraWork) - 0.28) < 1e-6 &&
            Math.abs(Number(totalLimpeza?.totalPlanilha) - Number(totalLimpeza?.totalInfraWork)) <
              1e-6 &&
            gravadoPl.inseridos === 2 &&
            Number(podaImportada?.qtd) === 3 &&
            desfeitoPl.removidos === 2,
          JSON.stringify({
            arquivo: planilha.arquivo,
            abas: planilha.abas,
            previa: previaPl.impacto?.lancamentos_para_gravar,
            erros: previaPl.impacto?.erros?.slice(0, 2),
            total: totalRocada,
            limpeza: totalLimpeza,
            poda: podaImportada?.qtd,
            gravado: gravadoPl.inseridos,
            desfeito: desfeitoPl.removidos
          })
        )

        const exFrente = await chamar('conserva', {
          acao: 'frente_excluir',
          obra_id: OC,
          id: fRemendo.id
        })
        check(
          'conserva: excluir frente sem confirmar mostra os lançamentos que ficam sem frente',
          exFrente.precisa_confirmar === true &&
            exFrente.impacto.lancamentos_que_ficam_sem_frente === 1 &&
            exFrente.impacto.servicos_na_frente === 1,
          JSON.stringify(exFrente.impacto)
        )
      } else {
        console.log(
          '· conserva: caso completo pulado (rode como god com E2E_ANON=<chave pública do stack local> para ligar a capacidade da empresa)'
        )
      }
    } finally {
      await chamar('obras', { acao: 'excluir', obra_id: OC, confirmar: true })
      if (trator) await tentar('frota', { acao: 'excluir', id: trator.id, confirmar: true })
      // sem signOut: sair derrubaria todas as sessões do usuário, inclusive a do servidor MCP deste roteiro
      if (ligouCapacidade)
        await sbGod
          .from('empresa_capacidade')
          .delete()
          .eq('empresa_id', EMP)
          .eq('chave', 'conserva')
    }
  }

  // ── 8c. Demandas do cliente (migração 0082) ────────────────────────────────────────────────────
  // Na obra principal (o eixo de 5 km): tipos, demanda com itens pelo km, prazo, importação com prévia e desfazer,
  // atendimento com o lançamento e a foto de correção, reabrir, alerta de prazo e exclusão com confirmação.
  {
    const JPEG_B64 =
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='
    const tiposD = await chamar('demandas', {
      acao: 'tipos_salvar',
      obra_id: O,
      tipos: [
        { nome: 'TRO', prazo_horas: 24, descricao: 'Ocorrência do fiscal' },
        { nome: 'RTA', prazo_horas: 72 }
      ]
    })
    const semNome = await tentar('demandas', {
      acao: 'tipos_salvar',
      obra_id: O,
      tipos: [{ descricao: 'x' }]
    })
    const criada = await chamar('demandas', {
      acao: 'salvar',
      obra_id: O,
      demanda: {
        tipo: 'TRO',
        numero: `T-${STAMP}`,
        origem: 'Fiscal',
        prazo_em: '2026-11-11',
        itens: [
          {
            grupo: 'Equipe Roçada',
            trecho_id: principal.id,
            km_inicial: 1.5,
            km_final: 1.2,
            elemento: 'VEGETAÇÃO ALTA',
            acao: 'ROÇAR'
          },
          {
            trecho_id: principal.id,
            km_inicial: 3,
            elemento: 'PLACA',
            acao: 'REMOVER',
            prazo_em: '2030-01-10'
          }
        ]
      }
    })
    const [it1, it2] = criada.itens
    check(
      'demandas: tipos da obra e demanda com itens (posição pelo km, prazo só com a data até o fim do dia, o do item vale para ele)',
      tiposD.length === 2 &&
        semNome.erro &&
        /nome/.test(semNome.texto) &&
        criada.demanda?.situacao === 'aberta' &&
        criada.demanda?.vencida === true &&
        Number(it1?.posicao_inicio_m) === 1200 &&
        Number(it1?.posicao_fim_m) === 1500 &&
        it1?.km_texto === '1,5 a 1,2' &&
        new Date(it1?.prazo_efetivo).toISOString() === '2026-11-12T02:59:59.000Z' &&
        it1?.prazo_origem === 'demanda' &&
        new Date(it2?.prazo_efetivo).toISOString() === '2030-01-11T02:59:59.000Z' &&
        it2?.prazo_origem === 'item',
      JSON.stringify({ demanda: criada.demanda?.situacao, itens: criada.itens })
    )
    const vencendoD = await chamar('demandas', { acao: 'itens', obra_id: O, vencendo: true })
    const listaD = await chamar('demandas', {
      acao: 'listar',
      obra_id: O,
      tipo: 'tro',
      vencendo: true
    })
    const repetida = await tentar('demandas', {
      acao: 'salvar',
      obra_id: O,
      demanda: { tipo: 'TRO', numero: `T-${STAMP}` }
    })
    check(
      'demandas: itens vencidos ou vencendo e a lista com o filtro de tipo; número repetido é recusado com o motivo',
      vencendoD.length === 1 &&
        vencendoD[0].id === it1.id &&
        vencendoD[0].vencido === true &&
        listaD.length === 1 &&
        listaD[0].numero === `T-${STAMP}` &&
        repetida.erro &&
        /Já existe a demanda TRO/.test(repetida.texto),
      `${vencendoD.length} / ${listaD.length} / ${repetida.texto.slice(0, 80)}`
    )

    // importação: prévia, gravação, repetição recusada e desfazer
    const loteD = {
      arquivo_nome: 'Pedidos.xlsx',
      demandas: [
        {
          tipo: 'RTA',
          numero: `R-${STAMP}`,
          recebida_em: '2026-11-29',
          itens: [
            {
              grupo: 'Equipe Drenagem',
              local_texto: 'Eixo principal',
              km_texto: '2,3',
              elemento: 'CANALETA',
              acao: 'LIMPEZA'
            },
            { trecho_id: principal.id, km_inicial: 2.4, elemento: 'BUEIRO', acao: 'DESOBSTRUIR' }
          ]
        }
      ]
    }
    const previaD = await chamar('demandas', { acao: 'importar', obra_id: O, lote: loteD })
    const gravadoD = await chamar('demandas', {
      acao: 'importar',
      obra_id: O,
      lote: loteD,
      confirmar: true
    })
    const previaDeNovo = await chamar('demandas', { acao: 'importar', obra_id: O, lote: loteD })
    const deNovo = await tentar('demandas', {
      acao: 'importar',
      obra_id: O,
      lote: loteD,
      confirmar: true
    })
    const desfazerPedido = await chamar('demandas', {
      acao: 'desfazer_importacao',
      obra_id: O,
      importacao_id: gravadoD.importacao_id
    })
    const desfeitoD = await chamar('demandas', {
      acao: 'desfazer_importacao',
      obra_id: O,
      importacao_id: gravadoD.importacao_id,
      confirmar: true
    })
    check(
      'demandas: importar mostra a prévia, grava o lote, recusa a repetida e desfaz com confirmação',
      previaD.precisa_confirmar === true &&
        previaD.impacto.demandas === 1 &&
        previaD.impacto.itens === 2 &&
        previaD.impacto.ja_existem.length === 0 &&
        gravadoD.demandas.length === 1 &&
        gravadoD.itens === 2 &&
        previaDeNovo.impacto.ja_existem[0] === `RTA R-${STAMP}` &&
        deNovo.erro &&
        /já existe/.test(deNovo.texto) &&
        desfazerPedido.precisa_confirmar === true &&
        desfeitoD.demandas === 1 &&
        desfeitoD.itens === 2,
      JSON.stringify({ previa: previaD.impacto, gravado: gravadoD.itens, desfeito: desfeitoD })
    )

    // atender: o lançamento e a foto de correção; a produção mostra a demanda; reabrir; evidência pela ação foto
    const atendido = await chamar('demandas', {
      acao: 'atender',
      obra_id: O,
      item_id: it1.id,
      obs: 'Roçado',
      producao_id: prod.id,
      foto_base64: JPEG_B64
    })
    const prodLigada = (await chamar('producao', { acao: 'listar', obra_id: O })).find(
      (l) => l.id === prod.id
    )
    const reaberto = await chamar('demandas', { acao: 'reabrir', obra_id: O, item_id: it1.id })
    const evidencia = await chamar('demandas', {
      acao: 'foto',
      obra_id: O,
      item_id: it2.id,
      papel: 'evidencia',
      arquivo_base64: JPEG_B64
    })
    const detalheD = await chamar('demandas', { acao: 'detalhe', obra_id: O, id: criada.id })
    check(
      'demandas: atender liga o lançamento e a foto de correção (a produção mostra a demanda), reabrir limpa quem e quando, a evidência entra pela ação foto e o detalhe traz tudo',
      atendido.situacao === 'atendido' &&
        atendido.obs_atendimento === 'Roçado' &&
        atendido.fotos_correcao === 1 &&
        atendido.producoes === 1 &&
        prodLigada?.demanda_numero === `T-${STAMP}` &&
        prodLigada?.demanda_tipo === 'TRO' &&
        reaberto.situacao === 'aberto' &&
        reaberto.atendido_em === null &&
        evidencia.duplicada === false &&
        detalheD.itens.length === 2 &&
        detalheD.fotos.filter((f) => f.papel === 'correcao').length === 1 &&
        detalheD.fotos.filter((f) => f.papel === 'evidencia').length === 1 &&
        detalheD.producoes.length === 1,
      JSON.stringify({
        atendido: [atendido.situacao, atendido.fotos_correcao, atendido.producoes],
        prod: prodLigada?.demanda_numero,
        reaberto: reaberto.situacao,
        fotos: detalheD.fotos.map((f) => f.papel)
      })
    )

    // alerta de prazo: o item vencido alerta (crítico) e o alerta some quando a demanda sai
    const rAl = (await chamar('alertas', { acao: 'recalcular', obra_id: O })).resultados[0]
    const alD = (await chamar('alertas', { acao: 'listar', obra_id: O, status: 'aberto' })).filter(
      (a) => a.tipo === 'demanda_prazo'
    )
    const exPedido = await chamar('demandas', { acao: 'excluir', obra_id: O, id: criada.id })
    const exFeito = await chamar('demandas', {
      acao: 'excluir',
      obra_id: O,
      id: criada.id,
      confirmar: true
    })
    await chamar('alertas', { acao: 'recalcular', obra_id: O })
    const alDepois = (await chamar('alertas', { acao: 'listar', obra_id: O })).filter(
      (a) => a.tipo === 'demanda_prazo'
    )
    check(
      'demandas: o item vencido gera o alerta crítico; excluir sem confirmar mostra o impacto, com confirmação apaga as fotos e o alerta é resolvido',
      rAl.erros.length === 0 &&
        alD.length === 1 &&
        alD[0].severidade === 'critical' &&
        alD[0].contexto?.demanda_item_id === it1.id &&
        exPedido.precisa_confirmar === true &&
        exPedido.impacto.itens === 2 &&
        exPedido.impacto.fotos_apagadas === 2 &&
        exPedido.impacto.lancamentos_que_ficam_sem_demanda === 1 &&
        exFeito.excluida === criada.id &&
        exFeito.fotos_apagadas === 2 &&
        alDepois.every((a) => a.status === 'resolvido'),
      JSON.stringify({
        alertas: alD.map((a) => [a.severidade, a.titulo]),
        impacto: exPedido.impacto,
        feito: exFeito,
        depois: alDepois.map((a) => a.status)
      })
    )
  }

  // ── 9. Papéis ──────────────────────────────────────────────────────────────────────────────────
  if (process.env.E2E_APONTADOR && process.env.E2E_APONTADOR_SENHA) {
    const apt = await conectar(process.env.E2E_APONTADOR, process.env.E2E_APONTADOR_SENHA)
    const r = await apt.tentar('equipes', { acao: 'criar_equipe', obra_id: O, nome: 'X' })
    check(
      'apontador não cria equipe (permissão do banco)',
      r.erro && /permiss|policy|row-level|security/i.test(r.texto),
      r.texto.slice(0, 120)
    )
    await apt.c.close()
  }
} finally {
  // ── 10. Exclusão com confirmação ────────────────────────────────────────────────────────────────
  const p = await chamar('obras', { acao: 'excluir', obra_id: O })
  check(
    'excluir obra sem confirmar mostra o impacto',
    p.precisa_confirmar === true,
    JSON.stringify(p.impacto?.obra)
  )
  const ex = await chamar('obras', { acao: 'excluir', obra_id: O, confirmar: true })
  check('obra excluída', ex.ok === true)
}

await c.close()
console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
