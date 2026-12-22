// E2E do MCP do InfraWork contra o stack local: um cliente MCP de verdade (stdio) monta uma obra do zero só pelas
// ferramentas — recursos, composição, orçamento com rateio, plano, cronograma (motor), linha de base, produção,
// transporte e viagens (com a medição em QDM) — confere confirmação, papéis e exclui a obra no fim. Inclui o indireto
// analítico: a grade mês a mês no orçamento e a tarefa mês a mês no cronograma. E a obra de conserva (contratos,
// frentes, serviços com a forma de medir, equipamentos, marcos de km, o lançamento por medida, a memória de
// quantidades, o mapa da rodovia, os preços e a medição do contrato com a trava do fechamento): como a capacidade
// da empresa não é ligada pela IA, esse caso roda inteiro com um usuário god e E2E_ANON (a chave pública do stack
// local); sem isso, confere só as recusas. E as demandas do cliente (tipos, demanda com itens, importação, atendimento
// com o lançamento e a foto, alerta de prazo e exclusão), na obra principal. E o diário de obra (proposta, rascunho,
// aprovação, reabertura e exclusão; o conector do sistema de diário contra a API falsa, com god e E2E_ANON). E as
// permissões por perfil (Gerencial › Permissões): os níveis no quem_sou, a matriz da empresa, definir com
// confirmação (e voltar ao que estava) e, com o apontador, a ferramenta de módulo sem acesso recusada.
// E o cadastro do orçamento: o operador do equipamento, o preço da mão de obra pelo salário, copiar e trocar o
// código da composição, a biblioteca de equipes da empresa e o código do órgão editado com a planilha travada.
// E a ordem única dos serviços: a EAP por padrão, a ordem manual, a volta à EAP e as tarefas realinhadas.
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
check(
  'quem_sou: nível em cada módulo',
  ['orcamento', 'planejamento', 'acompanhamento', 'gerencial'].every(
    (m) => typeof eu.permissoes?.[m] === 'string'
  ),
  JSON.stringify(eu.permissoes)
)

// ── 0b. Permissões por perfil da empresa ──────────────────────────────────────────────────────────
{
  const EMPP = eu.usuario.empresa_id ?? eu.empresas[0]?.id
  const m = await chamar('usuarios', { acao: 'permissoes', empresa_id: EMPP })
  check(
    'usuarios.permissoes: a matriz da empresa (3 perfis × 4 módulos)',
    m.celulas?.length === 12,
    String(m.celulas?.length)
  )
  const antes = m.celulas.find((x) => x.perfil === 'engenheiro' && x.modulo === 'orcamento')
  const outro = antes.nivel === 'ver' ? 'editar' : 'ver'
  const pedido = {
    acao: 'permissoes_definir',
    empresa_id: EMPP,
    celulas: [{ perfil: 'engenheiro', modulo: 'orcamento', nivel: outro }]
  }
  const p = await chamar('usuarios', pedido)
  const semMudar = await chamar('usuarios', { acao: 'permissoes', empresa_id: EMPP })
  check(
    'usuarios.permissoes_definir sem confirmar mostra o que muda e não grava',
    p.precisa_confirmar === true &&
      p.impacto?.mudancas?.length === 1 &&
      semMudar.celulas.find((x) => x.perfil === 'engenheiro' && x.modulo === 'orcamento').nivel ===
        antes.nivel,
    JSON.stringify(p.impacto?.mudancas)
  )
  const g = await chamar('usuarios', { ...pedido, confirmar: true })
  check(
    'usuarios.permissoes_definir com confirmar grava',
    g.celulas.find((x) => x.perfil === 'engenheiro' && x.modulo === 'orcamento').nivel === outro
  )
  const volta = await chamar('usuarios', {
    ...pedido,
    celulas: [{ perfil: 'engenheiro', modulo: 'orcamento', nivel: antes.nivel }],
    confirmar: true
  })
  check(
    'usuarios.permissoes_definir volta ao que estava',
    volta.celulas.find((x) => x.perfil === 'engenheiro' && x.modulo === 'orcamento').nivel ===
      antes.nivel
  )
  const inval = await tentar('usuarios', {
    acao: 'permissoes_definir',
    empresa_id: EMPP,
    celulas: [{ perfil: 'apoio', modulo: 'gerencial', nivel: 'equipe' }],
    confirmar: true
  })
  check(
    'usuarios.permissoes_definir recusa nível que não vale',
    inval.erro && /não vale/.test(inval.texto),
    inval.texto.slice(0, 120)
  )
}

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

  // ── 2a. Cadastro do orçamento (0117): operador, salário, copiar, trocar código e biblioteca ─────────
  {
    // o operador vem numa linha abaixo do equipamento: a planilha liga os dois numa segunda passada
    const impOp = await chamar('recursos', {
      acao: 'importar',
      obra_id: O,
      linhas: [
        {
          row: 2,
          grupo: 'MVE',
          codigo: 'EQ-09',
          nome: 'Caminhão basculante',
          unidade: 'h',
          preco: 150,
          operador_codigo: 'MO-09',
          operador_quantidade: 1
        },
        {
          row: 3,
          grupo: 'MO',
          codigo: 'MO-09',
          nome: 'Motorista de caminhão',
          unidade: 'h',
          preco: 20
        }
      ],
      confirmar: true
    })
    const lista = await chamar('recursos', { acao: 'listar', obra_id: O })
    const r = (cod) => lista.find((x) => x.codigo === cod)
    check(
      'planilha de recursos liga o operador ao equipamento',
      impOp.ok &&
        r('EQ-09')?.operador_recurso_id === r('MO-09')?.id &&
        Number(r('EQ-09')?.operador_quantidade) === 1,
      JSON.stringify(impOp.stats)
    )
    const opRuim = await tentar('recursos', {
      acao: 'editar',
      id: r('EQ-02').id,
      operador_recurso_id: r('MT-01').id
    })
    check('operador que não é mão de obra é recusado', opRuim.erro, opRuim.texto.slice(0, 100))

    // mão de obra pelo salário: 2.800 + 20 h a 50% + 8 h a 100%, encargos de 85% → R$ 25,2544 por hora
    const SAL = { salario: 2800, horas_normais: 220, he50: 20, he100: 8, encargos_perc: 85 }
    const sal = await chamar('recursos', { acao: 'preco', id: r('MO-09').id, salario: SAL })
    check(
      'preço pelo salário (25,2544 por hora), com a memória guardada',
      Math.abs(Number(sal.custo_unitario) - 25.2544) < 0.0001 && sal.memoria?.salario === 2800,
      JSON.stringify({ custo: sal.custo_unitario, memoria: sal.memoria })
    )
    const salRuim = await tentar('recursos', { acao: 'preco', id: r('MT-01').id, salario: SAL })
    check('salário só vale para mão de obra', salRuim.erro, salRuim.texto.slice(0, 100))

    // importação com o salário (0124): a linha em JSON traz salario e o preço sai da mesma conta, com a memória
    const impSal = await chamar('recursos', {
      acao: 'importar',
      obra_id: O,
      linhas: [
        {
          row: 2,
          grupo: 'MO',
          codigo: 'MO-10',
          nome: 'Encarregado de turma',
          unidade: 'mês',
          salario: { salario: 5000, encargos_perc: 80 }
        }
      ],
      atualizar_precos: true,
      confirmar: true
    })
    const mo10 = (await chamar('recursos', { acao: 'listar', obra_id: O })).find(
      (x) => x.codigo === 'MO-10'
    )
    const precoMo10 = (
      await chamar('consultar', {
        tabela: 'recurso_preco',
        filtros: [
          { coluna: 'recurso_id', op: 'eq', valor: mo10?.id },
          { coluna: 'is_vigente', op: 'eq', valor: true }
        ]
      })
    ).linhas[0]
    check(
      'importação pelo salário: 5.000 × 1,8 = 9.000 por mês, com a memória (220 h por padrão)',
      impSal.ok &&
        Number(mo10?.preco_vigente) === 9000 &&
        precoMo10?.memoria?.tipo === 'salario' &&
        precoMo10?.memoria?.horas_normais === 220,
      JSON.stringify({ stats: impSal.stats, mo10: mo10?.preco_vigente, mem: precoMo10?.memoria })
    )
    const impSalRuim = await tentar('recursos', {
      acao: 'importar',
      obra_id: O,
      linhas: [
        {
          row: 2,
          grupo: 'MATERIAL',
          nome: 'Areia',
          unidade: 'm³',
          salario: { salario: 1, encargos_perc: 0 }
        }
      ],
      confirmar: true
    })
    check(
      'importação: salário fora da mão de obra é recusado',
      impSalRuim.erro,
      impSalRuim.texto.slice(0, 100)
    )
    await chamar('recursos', { acao: 'excluir', id: mo10.id, confirmar: true })

    // classe gerencial (0133): lista da empresa, sugestão pela descrição, definir em lote, importar pelo nome
    {
      const classes = await chamar('recursos', { acao: 'classes', obra_id: O })
      const agreg = classes.find((c) => c.nome === 'Agregados')
      check(
        'lista de classes gerenciais da empresa, com a padrão de cada grupo',
        classes.length >= 33 && classes.filter((c) => c.grupo_padrao).length === 3 && !!agreg,
        String(classes.length)
      )
      const sug = await chamar('recursos', { acao: 'sugerir_classes', obra_id: O })
      check(
        'sugestão pela descrição: brita graduada → Agregados',
        sug.sugestoes.find((s) => s.recurso_id === r('MT-01').id)?.classe_id === agreg?.id,
        JSON.stringify(sug.sugestoes.slice(0, 3))
      )
      const def = await chamar('recursos', {
        acao: 'definir_classe',
        obra_id: O,
        ids: [r('MT-01').id],
        classe_id: agreg.id
      })
      const mt01 = (await chamar('recursos', { acao: 'listar', obra_id: O })).find(
        (x) => x.codigo === 'MT-01'
      )
      check(
        'definir classe em lote',
        def.alterados === 1 && mt01?.classe_id === agreg.id,
        JSON.stringify(def)
      )
      const alheia = await tentar('recursos', {
        acao: 'definir_classe',
        obra_id: O,
        ids: [r('MT-01').id],
        classe_id: '00000000-0000-4000-8000-000000000000'
      })
      check('classe que não é da empresa é recusada', alheia.erro, alheia.texto.slice(0, 100))

      const lista0 = classes.map((c) => ({ id: c.id, nome: c.nome, ativo: c.ativo }))
      const previaCl = await chamar('recursos', {
        acao: 'classes',
        obra_id: O,
        classes: [...lista0, { nome: 'Classe e2e' }]
      })
      check(
        'salvar a lista sem confirmar só mostra a prévia',
        previaCl.precisa_confirmar === true && previaCl.impacto?.novas?.[0] === 'Classe e2e'
      )
      const salvaCl = await chamar('recursos', {
        acao: 'classes',
        obra_id: O,
        classes: [...lista0, { nome: 'Classe e2e' }],
        confirmar: true
      })
      const impCl = await chamar('recursos', {
        acao: 'importar',
        obra_id: O,
        linhas: [
          {
            row: 2,
            grupo: 'MATERIAL',
            codigo: 'MT-02',
            nome: 'Água',
            unidade: 'm³',
            classe: 'classe E2E'
          }
        ],
        atualizar_existentes: true,
        confirmar: true
      })
      const mt02 = (await chamar('recursos', { acao: 'listar', obra_id: O })).find(
        (x) => x.codigo === 'MT-02'
      )
      const nova = (await chamar('recursos', { acao: 'classes', obra_id: O })).find(
        (c) => c.nome === 'Classe e2e'
      )
      check(
        'lista salva; a importação casa a classe pelo nome e conta o recurso como atualizado',
        salvaCl.criadas === 1 &&
          impCl.ok &&
          impCl.stats.atualizados === 1 &&
          !!nova &&
          mt02?.classe_id === nova.id,
        JSON.stringify({ salvaCl, stats: impCl.stats })
      )
      // devolve: tira as classes dos dois recursos e a classe de teste sai da lista (sem uso, é apagada)
      await chamar('recursos', {
        acao: 'definir_classe',
        obra_id: O,
        ids: [r('MT-01').id, r('MT-02').id],
        classe_id: null
      })
      const volta = await chamar('recursos', {
        acao: 'classes',
        obra_id: O,
        classes: lista0,
        confirmar: true
      })
      check('classe sem uso sai da lista', volta.removidas === 1, JSON.stringify(volta))
    }

    // código do órgão no item novo do aditivo (0124): grava no rascunho e volta em itens
    const adRasc = await chamar('aditivos', {
      acao: 'criar',
      obra_id: O,
      data: '2026-12-01',
      descricao: 'Aditivo e2e (código do órgão)'
    })
    await chamar('aditivos', {
      acao: 'salvar_item',
      id: adRasc.id,
      tipo: 'novo',
      codigo: '09.01',
      descricao: 'Item novo com código do órgão',
      unidade: 'un',
      quantidade_nova: 1,
      venda_unitaria: 10,
      codigo_referencia: 'SICRO 4011276'
    })
    const itensAd = await chamar('aditivos', { acao: 'itens', id: adRasc.id })
    check(
      'aditivo: o item novo guarda o código do órgão',
      itensAd[0]?.codigo_referencia === 'SICRO 4011276',
      JSON.stringify(itensAd[0])
    )
    await chamar('aditivos', { acao: 'excluir', id: adRasc.id, confirmar: true })

    // copiar na mesma obra (outro código), trocar o código e recusar código repetido ou fora do padrão
    const copia = await chamar('composicoes', {
      acao: 'copiar',
      servico_id: base.servico_id,
      codigo: '01.02'
    })
    const det = await chamar('composicoes', { acao: 'detalhe', servico_id: copia.servico_id })
    check(
      'copiar na mesma obra: outro código, os mesmos insumos e o mesmo custo',
      copia.codigo === '01.02' &&
        copia.recursos_criados === 0 &&
        det.itens.length === 7 &&
        Math.abs(Number(det.custo_ao_vivo?.custo_unit) - 128.0172) < 0.001,
      JSON.stringify({
        codigo: copia.codigo,
        itens: det.itens.length,
        custo: det.custo_ao_vivo?.custo_unit
      })
    )
    const dup = await tentar('composicoes', {
      acao: 'copiar',
      servico_id: base.servico_id,
      codigo: '01.01'
    })
    check('copiar com código já usado na obra é recusado', dup.erro, dup.texto.slice(0, 100))
    const troca = await chamar('composicoes', {
      acao: 'trocar_codigo',
      servico_id: copia.servico_id,
      codigo: '01.03'
    })
    const depois = await chamar('composicoes', { acao: 'listar', obra_id: O })
    check(
      'trocar_codigo muda o código sem criar outra composição',
      troca.codigo_antigo === '01.02' &&
        troca.codigo === '01.03' &&
        depois.some((s) => s.id === copia.servico_id && s.codigo === '01.03') &&
        !depois.some((s) => s.codigo === '01.02'),
      JSON.stringify(troca)
    )
    const codRuim = await tentar('composicoes', {
      acao: 'trocar_codigo',
      servico_id: copia.servico_id,
      codigo: 'Base nova'
    })
    check('código fora do padrão é recusado', codRuim.erro, codRuim.texto.slice(0, 100))

    // ordem das composições escolhida à mão (0125): listar segue a ordem nova; ordem_servicos volta ao automático
    const antesOrdem = await chamar('composicoes', { acao: 'listar', obra_id: O })
    const ultima = antesOrdem.at(-1)
    const reord = await chamar('composicoes', {
      acao: 'reordenar',
      obra_id: O,
      servico_ids: [ultima.id]
    })
    const aposOrdem = await chamar('composicoes', { acao: 'listar', obra_id: O })
    check(
      'reordenar põe a composição escolhida no começo da lista',
      antesOrdem.length > 1 && reord.ordem_manual === true && aposOrdem[0]?.id === ultima.id,
      JSON.stringify(aposOrdem.map((s) => s.codigo))
    )
    const volta = await chamar('composicoes', { acao: 'ordem_servicos', obra_id: O })
    const automatica = await chamar('composicoes', { acao: 'listar', obra_id: O })
    check(
      'ordem_servicos volta a lista à ordem automática',
      volta.ordem_manual === false &&
        JSON.stringify(automatica.map((s) => s.id)) === JSON.stringify(antesOrdem.map((s) => s.id)),
      JSON.stringify(automatica.map((s) => s.codigo))
    )
    const ordRuim = await tentar('composicoes', {
      acao: 'reordenar',
      obra_id: O,
      servico_ids: [crypto.randomUUID()]
    })
    check(
      'reordenar com composição de fora da obra é recusado',
      ordRuim.erro,
      ordRuim.texto.slice(0, 100)
    )

    // copiar para outra obra: os recursos que faltam nascem lá com o preço da origem
    const obraB = await chamar('obras', {
      acao: 'criar',
      nome: `MCP E2E ${STAMP} cópia`,
      codigo: `MCP-${STAMP}-B`,
      empresa_id: eu.usuario.empresa_id ?? eu.empresas[0]?.id
    })
    const outra = await chamar('composicoes', {
      acao: 'copiar',
      servico_id: base.servico_id,
      obra_destino: obraB.id
    })
    const detB = await chamar('composicoes', { acao: 'detalhe', servico_id: outra.servico_id })
    check(
      'copiar para outra obra cria os 7 recursos que faltam, com o mesmo custo',
      outra.obra_id === obraB.id &&
        outra.codigo === '01.01' &&
        outra.recursos_criados === 7 &&
        Math.abs(Number(detB.custo_ao_vivo?.custo_unit) - 128.0172) < 0.001,
      JSON.stringify({ ...outra, custo: detB.custo_ao_vivo?.custo_unit })
    )
    await chamar('obras', { acao: 'excluir', obra_id: obraB.id, confirmar: true })

    // biblioteca de equipes: o administrador cria; fica fora da lista de obras; enviar e trazer de volta
    const bib = await chamar('composicoes', { acao: 'biblioteca', obra_id: O, criar: true })
    const obrasVis = await chamar('obras', { acao: 'listar' })
    check(
      'biblioteca de equipes da empresa, fora da lista de obras',
      !!bib.obra_id && !JSON.stringify(obrasVis).includes(bib.obra_id),
      JSON.stringify(bib)
    )
    const limparBiblioteca = async () => {
      const doBib = await chamar('composicoes', { acao: 'listar', obra_id: bib.obra_id })
      for (const cod of ['99.01', '99']) {
        const s = doBib.find((x) => x.codigo === cod)
        if (s) await chamar('composicoes', { acao: 'excluir', servico_id: s.id, confirmar: true })
      }
    }
    await limparBiblioteca() // sobra de uma rodada interrompida
    const env = await chamar('composicoes', {
      acao: 'copiar',
      servico_id: base.servico_id,
      para_biblioteca: true,
      codigo: '99.01',
      nome: `Base padrão ${STAMP}`
    })
    check(
      'enviar para a biblioteca',
      env.obra_id === bib.obra_id && env.codigo === '99.01',
      JSON.stringify(env)
    )
    const trazida = await chamar('composicoes', {
      acao: 'copiar',
      servico_id: env.servico_id,
      obra_destino: O,
      codigo: '01.04'
    })
    check(
      'trazer da biblioteca: usa os recursos da obra (nenhum criado)',
      trazida.obra_id === O && trazida.codigo === '01.04' && trazida.recursos_criados === 0,
      JSON.stringify(trazida)
    )
    await limparBiblioteca()

    // desfaz, para o resto do roteiro conferir os totais de antes
    for (const s of [copia, trazida])
      await chamar('composicoes', { acao: 'excluir', servico_id: s.servico_id, confirmar: true })
    for (const cod of ['EQ-09', 'MO-09'])
      await chamar('recursos', { acao: 'excluir', id: r(cod).id, confirmar: true })
  }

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

  // ── 2b. Ordem única dos serviços (0118): EAP por padrão, ordem manual e volta à EAP ─────────────
  {
    const pos = (l, id) => l.servicos.findIndex((x) => x.id === id)
    const o1 = await chamar('agrupadores', { acao: 'listar', obra_id: O })
    check(
      'agrupadores.listar na ordem da EAP (Base, da receita 01.01, antes de Escavação, da 02.01)',
      o1.ordem === 'eap' && pos(o1, sBase.id) < pos(o1, sEsc.id),
      o1.servicos.map((x) => `${x.codigo}:${x.ordem}`).join(' ')
    )
    await chamar('agrupadores', { acao: 'reordenar', obra_id: O, ids: [sEsc.id, sBase.id] })
    const o2 = await chamar('agrupadores', { acao: 'listar', obra_id: O })
    check(
      'agrupadores.reordenar grava a ordem manual (Escavação antes de Base)',
      o2.ordem === 'manual' && pos(o2, sEsc.id) < pos(o2, sBase.id),
      o2.servicos.map((x) => x.descricao).join(', ')
    )
    await chamar('agrupadores', { acao: 'ordem_eap', obra_id: O })
    const o3 = await chamar('agrupadores', { acao: 'listar', obra_id: O })
    check(
      'agrupadores.ordem_eap volta à EAP',
      o3.ordem === 'eap' && pos(o3, sBase.id) < pos(o3, sEsc.id),
      o3.servicos.map((x) => x.descricao).join(', ')
    )
  }

  // ── 3a. Ordem natural dos códigos e agrupar a etapa inteira (etapa_ids) ─────────────────────────
  {
    const item = (args) => chamar('orcamento_itens', { acao: 'criar', obra_id: O, ...args })
    const receita = (codigo, descricao, parent_id, quantidade) =>
      item({
        tipo: 'receita',
        codigo,
        descricao,
        parent_id,
        unidade: 'm',
        quantidade,
        venda_unitaria: 1
      })
    const e9 = await item({ tipo: 'etapa', codigo: '9', descricao: 'Etapa da ordem' })
    const r10 = await receita('9.10', 'Receita dez', e9.id, 10)
    const r2 = await receita('9.2', 'Receita dois', e9.id, 2)
    const e911 = await item({
      tipo: 'etapa',
      codigo: '9.11',
      descricao: 'Subetapa',
      parent_id: e9.id
    })
    const r111 = await receita('9.11.1', 'Receita da subetapa', e911.id, 1)
    const lista = await chamar('orcamento_itens', { acao: 'listar', obra_id: O })
    const ordem = lista.itens.map((i) => i.codigo).filter((cod) => cod.startsWith('9'))
    check(
      'listar: código em ordem natural (9.2 antes de 9.10 e 9.11)',
      ordem.join(' ') === '9 9.2 9.10 9.11 9.11.1',
      ordem.join(' ')
    )
    const sEtapa = await chamar('agrupadores', {
      acao: 'criar',
      obra_id: O,
      descricao: 'Serviço da etapa'
    })
    const al = await chamar('agrupadores', { acao: 'alocar', id: sEtapa.id, etapa_ids: [e9.id] })
    check(
      'alocar por etapa_ids leva as 3 receitas da etapa (também a da subetapa)',
      al.alocadas === 3,
      JSON.stringify(al)
    )
    // o id de um serviço não é etapa da planilha de venda: nada a agrupar
    const semReceita = await tentar('agrupadores', {
      acao: 'alocar',
      id: sEtapa.id,
      etapa_ids: [sEtapa.id]
    })
    check(
      'alocar por etapa sem receitas é recusado',
      semReceita.erro,
      semReceita.texto.slice(0, 80)
    )
    // desfaz, para o resto do roteiro conferir os totais de antes
    await chamar('agrupadores', { acao: 'excluir', id: sEtapa.id, confirmar: true })
    for (const r of [r10, r2, r111, e911, e9])
      await chamar('orcamento_itens', { acao: 'excluir', id: r.id, confirmar: true })
  }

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

  // ── 3c. Só o indireto ligado à planilha entra no lucro (migração 0090) ──────────────────────────
  {
    const r0 = await chamar('orcamento_resumo', { obra_id: O })
    const l0 = await chamar('indiretos', { acao: 'listar', obra_id: O })
    const i0 = l0.itens.find((i) => i.id === ind.id)
    check(
      'indireto sem ligação: fora do lucro no resumo e marcado no listar',
      !!r0.regra &&
        r0.indireto_sem_ligacao.entra_no_lucro === false &&
        r0.indireto_sem_ligacao.itens.some(
          (i) => i.codigo === 'IA-01' && i.valor_na_obra === 61900.03
        ) &&
        Math.abs(r0.lucro - (r0.venda - r0.custo_da_planilha - r0.impostos)) <= 0.01 &&
        i0.ligado_a_planilha === false &&
        i0.entra_no_lucro === false &&
        l0.totais.sem_ligacao_fora_do_lucro >= 61900.03,
      JSON.stringify({ r0, i0 }).slice(0, 300)
    )
    const sInd = await chamar('agrupadores', {
      acao: 'criar',
      obra_id: O,
      descricao: 'Administração local',
      qtd_ref_modo: 'manual',
      quantidade_referencia: 2,
      unidade_referencia: 'mês'
    })
    await chamar('agrupadores', { acao: 'editar', id: sInd.id, indireto_id: ind.id })
    const r1 = await chamar('orcamento_resumo', { obra_id: O })
    const i1 = (await chamar('indiretos', { acao: 'listar', obra_id: O })).itens.find(
      (i) => i.id === ind.id
    )
    // valor fechado: custo do serviço = 2 × 61.900,03; o lucro cai exatamente isso
    check(
      'ligado a um serviço: entra no custo da planilha e no lucro, e sai do aviso',
      i1.ligado_a_planilha === true &&
        i1.custo_na_planilha === 123800.06 &&
        Math.abs(r1.indireto_ligado_a_planilha - r0.indireto_ligado_a_planilha - 123800.06) <=
          0.01 &&
        Math.abs(r0.lucro - r1.lucro - 123800.06) <= 0.01 &&
        !r1.indireto_sem_ligacao.itens.some((i) => i.codigo === 'IA-01'),
      JSON.stringify({ i1, r0: r0.lucro, r1: r1.lucro }).slice(0, 300)
    )
    await chamar('agrupadores', { acao: 'excluir', id: sInd.id, confirmar: true })
  }
  await chamar('indiretos', { acao: 'excluir', id: ind.id, confirmar: true })

  // ── 3c2. Indireto por grupos e importação da planilha de planejamento (0130) ───────────────────
  {
    const { randomUUID } = await import('node:crypto')
    const indG = await chamar('indiretos', {
      acao: 'salvar',
      obra_id: O,
      codigo: 'IG-01',
      descricao: 'Administração local por grupos',
      tipo: 'admin_local',
      modo: 'analitico',
      meses: 3
    })
    const gg0 = await chamar('indiretos', { acao: 'grade', id: indG.id })
    const gMo = randomUUID()
    const gTopo = randomUUID()
    const gsG = await chamar('indiretos', {
      acao: 'grade_salvar',
      id: indG.id,
      rev: gg0.rev,
      grupos: [
        { id: gMo, parent_id: null, nome: 'Mão de obra indireta', ordem: 0 },
        { id: gTopo, parent_id: gMo, nome: 'Topografia', ordem: 0 }
      ],
      insumos: [
        {
          insumo_id: randomUUID(),
          recurso: { codigo: 'ADM-01' },
          grupo_id: gMo,
          qtd: { 1: 1, 2: 1, 3: 1 }
        },
        {
          insumo_id: randomUUID(),
          recurso: { codigo: 'ADM-01' },
          grupo_id: gTopo,
          qtd: { 1: 0.5 }
        },
        {
          insumo_id: randomUUID(),
          descricao: 'Aluguel do canteiro',
          unidade: 'mês',
          preco: 6500,
          grupo: 'Aluguéis',
          qtd: { 1: 1, 2: 1, 3: 1 }
        }
      ]
    })
    const gg1 = await chamar('indiretos', { acao: 'grade', id: indG.id })
    const subMo = gg1.grupos?.find((g) => g.id === gMo)
    check(
      'indireto por grupos: grupo, subgrupo pelo id e grupo pelo nome; o mesmo recurso em dois grupos e a linha avulsa',
      gsG.ok === true &&
        gg1.grupos?.length === 3 &&
        gg1.grupos.find((g) => g.id === gTopo)?.numero === '1.2' &&
        gg1.insumos.filter((i) => i.codigo === 'ADM-01').length === 2 &&
        gg1.insumos.some((i) => i.avulsa && i.nome === 'Aluguel do canteiro' && i.preco === 6500) &&
        Math.abs(subMo?.subtotal - 3.5 * Number(gg1.insumos[0].preco)) < 0.02,
      JSON.stringify({ gsG, grupos: gg1.grupos }).slice(0, 300)
    )

    // planilha de planejamento (aba do indireto): cabeçalho em duas linhas, meses em data, taxas no topo
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Indireto')
    const cel = (r, c, v) => (ws.getRow(r).getCell(c).value = v)
    ;['ITEM', 'DESCRIÇÃO', 'UND', 'QUANT', 'VALOR R$'].forEach((t, i) => cel(5, 2 + i, t))
    cel(6, 6, 'UNITÁRIO')
    cel(6, 7, 'TOTAL')
    cel(6, 8, 'Total')
    for (let m = 0; m < 3; m++) {
      cel(6, 9 + m, new Date(Date.UTC(2027, m, 1)))
      ws.getRow(6).getCell(9 + m).numFmt = 'mmm/yy'
    }
    const linhaP = (r, item, desc, und, quant, unit, total, dist) => {
      ;[item, desc, und, quant, unit, total].forEach((v, i) => cel(r, 2 + i, v))
      if (dist) {
        cel(r, 8, 1)
        dist.forEach((v, i) => cel(r, 9 + i, v))
      }
    }
    linhaP(7, 1, 'TAXA DE ADM', 'Tx %', 0.075, null, 1000, null)
    linhaP(9, 8, 'ALUGUÉIS', null, null, null, 39000, null)
    linhaP(10, '8.1', 'Canteiro / Escritório', 'mês', 3, 6500, 19500, [1 / 3, 1 / 3, 1 / 3])
    linhaP(11, '8.2', 'Alojamento', 'mês', 3, 6500, 19500, [1 / 3, 1 / 3, 1 / 3])
    linhaP(12, 13, 'ALIMENTAÇÃO', null, null, null, 6600, null)
    linhaP(13, '13.1', 'Almoço', 'und', 300, 22, 6600, [1 / 3, 1 / 3, 1 / 3])
    linhaP(14, 'TOTAL', null, null, null, null, 45600, null)
    const b64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64')
    const previaG = await chamar('indiretos', {
      acao: 'importar',
      id: indG.id,
      arquivo_base64: b64
    })
    const impG = await chamar('indiretos', {
      acao: 'importar',
      id: indG.id,
      arquivo_base64: b64,
      confirmar: true
    })
    const gg2 = await chamar('indiretos', { acao: 'grade', id: indG.id })
    check(
      'importar a aba do indireto da planilha de planejamento: prévia com os grupos, taxas de fora e a grade igual à planilha',
      previaG.precisa_confirmar === true &&
        previaG.impacto?.formato === 'planejamento' &&
        previaG.impacto.linhas_que_entram === 3 &&
        previaG.impacto.linhas_que_saem?.length === 3 &&
        JSON.stringify(previaG.impacto).includes('Taxas') &&
        impG.ok === true &&
        gg2.grupos.map((g) => g.nome).join('|') === 'ALUGUÉIS|ALIMENTAÇÃO' &&
        gg2.grupos.map((g) => g.subtotal).join('|') === '39000|6600' &&
        gg2.total === 45600,
      JSON.stringify({ previa: previaG.impacto, grupos: gg2.grupos, total: gg2.total }).slice(
        0,
        400
      )
    )
    await chamar('indiretos', { acao: 'excluir', id: indG.id, confirmar: true })
  }

  // ── 3c3. Linhas calculadas pelo efetivo do mês (0131) ──────────────────────────────────────────
  {
    const { randomUUID } = await import('node:crypto')
    const seis = (v) => Math.round(v * 1e6) / 1e6
    const indE = await chamar('indiretos', {
      acao: 'salvar',
      obra_id: O,
      codigo: 'IE-01',
      descricao: 'Administração local pelo efetivo',
      tipo: 'admin_local',
      modo: 'analitico',
      meses: 3
    })
    const ge0 = await chamar('indiretos', { acao: 'grade', id: indE.id })
    const idVigia = randomUUID()
    const idAloj = randomUUID()
    const idJantar = randomUUID()
    const gsE = await chamar('indiretos', {
      acao: 'grade_salvar',
      id: indE.id,
      rev: ge0.rev,
      insumos: [
        {
          insumo_id: idVigia,
          descricao: 'Vigia',
          unidade: 'mês',
          preco: 3000,
          grupo: 'Mão de obra indireta',
          conta_efetivo: true,
          qtd: { 1: 10, 2: 20, 3: 47 }
        },
        {
          insumo_id: idAloj,
          descricao: 'Alojamento',
          unidade: 'mês',
          preco: 1000,
          grupo: 'Aluguéis',
          regra: 'por_unidade',
          regra_param: { pessoas_por_unidade: 10, minimo: 1 }
        },
        {
          insumo_id: idJantar,
          descricao: 'Jantar',
          unidade: 'refeição',
          preco: 20,
          grupo: 'Alimentação',
          regra: 'refeicao',
          regra_param: { dias_mes: 26, percentual: 80 }
        }
      ]
    })
    const ef1 = await chamar('indiretos', { acao: 'efetivo', id: indE.id })
    const ge1 = await chamar('indiretos', { acao: 'grade', id: indE.id })
    const linha = (g, id) => g.insumos.find((i) => i.insumo_id === id)
    const confere = (g, ef) =>
      [1, 2, 3].every((k) => {
        const m = ef.usado?.meses?.[k] ?? ef.meses[k] ?? { todos: 0, comem: 0 }
        const aloj = m.todos > 0 ? Math.max(Math.ceil(seis(m.todos / 10)), 1) : 0
        const jantar = seis(m.comem * 26 * 0.8)
        return (
          Math.abs((linha(g, idAloj).qtd[k] ?? 0) - aloj) < 1e-6 &&
          Math.abs((linha(g, idJantar).qtd[k] ?? 0) - jantar) < 1e-5
        )
      })
    check(
      'linha pelo efetivo: alojamento 1 a cada 10 (para cima, mínimo 1) e jantar 80% × 26 dias com o efetivo do mês',
      gsE.ok === true &&
        ef1.tem_regras === true &&
        ef1.mudou === false &&
        Number(ef1.meses['3']?.indiretos) >= 47 &&
        linha(ge1, idAloj).regra === 'por_unidade' &&
        typeof linha(ge1, idJantar).conta === 'string' &&
        confere(ge1, ef1),
      JSON.stringify({ gsE, meses: ef1.meses, aloj: linha(ge1, idAloj)?.qtd }).slice(0, 400)
    )

    // o vigia não come na obra: o efetivo muda, as linhas calculadas só mudam ao atualizar
    const mk = await chamar('indiretos', {
      acao: 'efetivo_marcar',
      obra_id: O,
      linhas: [{ insumo_id: idVigia, come_na_obra: false }]
    })
    const ef2 = await chamar('indiretos', { acao: 'efetivo', id: indE.id })
    const ge2 = await chamar('indiretos', { acao: 'grade', id: indE.id })
    const semConfirmar = await chamar('indiretos', { acao: 'efetivo_atualizar', id: indE.id })
    const at = await chamar('indiretos', {
      acao: 'efetivo_atualizar',
      id: indE.id,
      rev: ge2.rev,
      confirmar: true
    })
    const ef3 = await chamar('indiretos', { acao: 'efetivo', id: indE.id })
    const ge3 = await chamar('indiretos', { acao: 'grade', id: indE.id })
    check(
      'efetivo_marcar muda o efetivo e avisa; efetivo_atualizar pede confirmar e refaz as linhas calculadas',
      mk.ok === true &&
        ef2.mudou === true &&
        typeof ef2.aviso === 'string' &&
        Math.abs(ef2.meses['3'].comem - (ef1.meses['3'].comem - 47)) < 1e-6 &&
        JSON.stringify(linha(ge2, idJantar).qtd) === JSON.stringify(linha(ge1, idJantar).qtd) &&
        semConfirmar.precisa_confirmar === true &&
        at.ok === true &&
        ef3.mudou === false &&
        confere(ge3, ef3) &&
        ge3.total < ge1.total,
      JSON.stringify({ mk, ef2: ef2.meses, at, total: [ge1.total, ge3.total] }).slice(0, 400)
    )

    // voltar a digitar: regra null, as quantidades ficam
    const gv = await chamar('indiretos', {
      acao: 'grade_salvar',
      id: indE.id,
      rev: ge3.rev,
      insumos: [{ insumo_id: idJantar, regra: null }]
    })
    const ge4 = await chamar('indiretos', { acao: 'grade', id: indE.id })
    check(
      'regra null volta a digitar e mantém as quantidades',
      gv.ok === true &&
        linha(ge4, idJantar).regra === null &&
        JSON.stringify(linha(ge4, idJantar).qtd) === JSON.stringify(linha(ge3, idJantar).qtd),
      JSON.stringify(linha(ge4, idJantar)).slice(0, 300)
    )
    await chamar('indiretos', { acao: 'excluir', id: indE.id, confirmar: true })
  }

  // ── 3d. Taxas com componentes sobre a venda ou sobre o custo (0119) ────────────────────────────
  {
    const hoje = new Date().toISOString().slice(0, 10)
    const tx = await chamar('taxas', {
      acao: 'criar',
      obra_id: O,
      nome: 'Taxa mista (e2e)',
      vigencia_inicio: hoje,
      componentes: [
        { nome: 'ISS', perc: 5, base: 'venda' },
        { nome: 'PIS', perc: 0.65, base: 'venda' },
        { nome: 'Administração central', perc: 4, base: 'custo' }
      ]
    })
    check(
      'taxas.criar: componentes em % e os totais por base (5,65% da venda, 4% do custo)',
      tx.total_sobre_venda_perc === 5.65 &&
        tx.total_sobre_custo_perc === 4 &&
        tx.componentes.some(
          (c) => c.nome === 'Administração central' && c.perc === 4 && c.base === 'custo'
        ),
      JSON.stringify(tx)
    )
    const vig = await chamar('taxas', { acao: 'vigente', obra_id: O })
    const r = await chamar('orcamento_resumo', { obra_id: O })
    const esperado = r.venda * 0.0565 + r.custo_da_planilha * 0.04
    check(
      'orcamento_resumo: impostos = venda × % da venda + custo da planilha × % do custo',
      vig.id === tx.id &&
        r.aliquota_impostos_perc === 5.65 &&
        r.aliquota_sobre_custo_perc === 4 &&
        Math.abs(r.impostos - esperado) <= 0.02 &&
        Math.abs(r.lucro - (r.venda - r.custo_da_planilha - r.impostos)) <= 0.01,
      JSON.stringify({ vig, r: { ...r, indireto_sem_ligacao: undefined } }).slice(0, 300)
    )
    const dup = await tentar('taxas', {
      acao: 'editar',
      id: tx.id,
      componentes: [
        { nome: 'ISS', perc: 5, base: 'venda' },
        { nome: 'iss', perc: 2, base: 'venda' }
      ]
    })
    check('taxas.editar recusa componente repetido na mesma base', dup.erro, dup.texto.slice(0, 80))
    const ed = await chamar('taxas', {
      acao: 'editar',
      id: tx.id,
      componentes: [{ nome: 'ISS', perc: 3, base: 'venda' }]
    })
    check(
      'taxas.editar troca a lista inteira',
      ed.total_sobre_venda_perc === 3 &&
        ed.total_sobre_custo_perc === 0 &&
        ed.componentes.length === 1,
      JSON.stringify(ed)
    )
    await chamar('taxas', { acao: 'ativar', id: tx.id, ativo: false })
    const r2 = await chamar('orcamento_resumo', { obra_id: O })
    check(
      'taxa desativada sai do lucro',
      r2.aliquota_sobre_custo_perc === 0 && r2.aliquota_impostos_perc === 0,
      JSON.stringify({ a: r2.aliquota_impostos_perc, c: r2.aliquota_sobre_custo_perc })
    )
  }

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
  // folga em dias pela jornada do calendário (folga_total_h é em horas de trabalho, não em horas corridas)
  const l2 = leitura.tarefas.find((t) => t.id === t2.resultado.id)
  const jornadaFolga = Number(v2.folga_total_h) / l2.folga_total_dias
  check(
    'cronograma.ler: folga em dias de trabalho (horas ÷ jornada, não ÷ 24)',
    l2.folga_total_dias > 0 && jornadaFolga > 6 && jornadaFolga < 12,
    `${v2.folga_total_h} h → ${l2.folga_total_dias} d`
  )
  // término desejado → nº de equipes, como no Gantt; o que não muda as equipes volta como aviso
  const fimLonge = await chamar('cronograma', {
    acao: 'comando',
    planejamento_id: plano.id,
    comando: 'fim',
    tarefa_id: t1.resultado.id,
    em: '2027-12-31'
  })
  const fimMeio = await chamar('cronograma', {
    acao: 'comando',
    planejamento_id: plano.id,
    comando: 'fim',
    tarefa_id: t1.resultado.id,
    em: '2026-11-05T12:00'
  })
  const t1Meio = (await chamar('tarefas', { acao: 'listar', planejamento_id: plano.id })).find(
    (t) => t.id === t1.resultado.id
  )
  check(
    'cronograma.comando fim: término impossível devolve aviso com o término possível; metade da duração dá 2 equipes',
    fimLonge.nada_mudou === true &&
      /Com 1 equipe \(o mínimo\)/.test(fimLonge.aviso) &&
      fimMeio.mudancas?.tarefas?.[0]?.qtd_equipes === 2 &&
      t1Meio.qtd_equipes === 2 &&
      Number(t1Meio.coef_producao) === 1,
    `${String(fimLonge.aviso).slice(0, 90)} | ${t1Meio.qtd_equipes} equipes`
  )
  // volta a 1 equipe: os casos seguintes contam com as datas da t1 e da t2
  await chamar('tarefas', {
    acao: 'editar',
    planejamento_id: plano.id,
    id: t1.resultado.id,
    campos: { qtd_equipes: 1 }
  })
  // dividir em partes (0100): 500 → fica 300 e duas partes de 100, uma depois da outra; combinar junta de volta
  const dp = await chamar('tarefas', {
    acao: 'dividir_partes',
    planejamento_id: plano.id,
    id: t2.resultado.id,
    partes: [{ quantidade: 100 }, { quantidade: 100 }]
  })
  const listaP = await chamar('tarefas', { acao: 'listar', planejamento_id: plano.id })
  const ps = (dp.resultado?.partes ?? []).map((id) => listaP.find((t) => t.id === id))
  const origP = listaP.find((t) => t.id === t2.resultado.id)
  check(
    'tarefas.dividir_partes: 500 → fica 300; as duas partes de 100 vêm uma depois da outra',
    ps.length === 2 &&
      Number(origP.quantidade_alocada) === 300 &&
      ps.every((t) => t && Number(t.quantidade_alocada) === 100) &&
      ps[0].data_inicio >= origP.data_fim &&
      ps[1].data_inicio >= ps[0].data_fim,
    JSON.stringify(ps.map((t) => [t?.nome_custom, t?.data_inicio, t?.data_fim]))
  )
  const combP = await chamar('tarefas', {
    acao: 'combinar',
    planejamento_id: plano.id,
    ids: [t2.resultado.id, ...dp.resultado.partes]
  })
  const t2Volta = (await chamar('tarefas', { acao: 'listar', planejamento_id: plano.id })).find(
    (t) => t.id === t2.resultado.id
  )
  check(
    'tarefas.combinar junta as partes de volta (500 e as mesmas datas)',
    combP.resultado?.fica === t2.resultado.id &&
      Number(t2Volta.quantidade_alocada) === 500 &&
      t2Volta.data_inicio === '2026-11-10' &&
      t2Volta.data_fim === '2026-11-16',
    `${t2Volta.quantidade_alocada} ${t2Volta.data_inicio} → ${t2Volta.data_fim}`
  )

  // ── 4a. Tarefas na ordem dos serviços (0118): realinhar e desfazer ─────────────────────────────
  {
    const t3 = await chamar('tarefas', {
      acao: 'criar',
      planejamento_id: plano.id,
      item_orcamentario_id: sEsc.id,
      quantidade: 100
    })
    await chamar('agrupadores', { acao: 'reordenar', obra_id: O, ids: [sEsc.id, sBase.id] })
    const ord = await chamar('tarefas', { acao: 'ordenar_por_servico', planejamento_id: plano.id })
    const raiz = (await chamar('tarefas', { acao: 'listar', planejamento_id: plano.id }))
      .filter((t) => !t.parent_id && t.item_orcamentario_id)
      .sort((a, b) => a.ordem - b.ordem)
    check(
      'tarefas.ordenar_por_servico põe a tarefa da Escavação antes das da Base',
      raiz[0]?.id === t3.resultado.id && Number(ord.resultado?.reposicionadas) > 0,
      raiz.map((t) => `${t.servico_grupo_descricao}:${t.ordem}`).join(' ')
    )
    // desfaz: a EAP de volta, as tarefas realinhadas e a tarefa de teste removida
    await chamar('agrupadores', { acao: 'ordem_eap', obra_id: O })
    await chamar('tarefas', { acao: 'ordenar_por_servico', planejamento_id: plano.id })
    await chamar('tarefas', {
      acao: 'excluir',
      planejamento_id: plano.id,
      ids: [t3.resultado.id],
      confirmar: true
    })
    const volta = (await chamar('tarefas', { acao: 'listar', planejamento_id: plano.id })).find(
      (t) => t.id === t2.resultado.id
    )
    check(
      'depois de desfazer, a t2 volta às mesmas datas (10/11 → 16/11)',
      volta.data_inicio === '2026-11-10' && volta.data_fim === '2026-11-16',
      `${volta.data_inicio} → ${volta.data_fim}`
    )
  }

  // ── 4a'. Trocar o serviço da tarefa; % a medir e fator de chuva por serviço (0120) ─────────────
  {
    const t4 = await chamar('tarefas', {
      acao: 'criar',
      planejamento_id: plano.id,
      item_orcamentario_id: sEsc.id,
      quantidade: 100
    })
    // a Base já está toda programada (1.000 + 500): a troca para ela passa do orçamento ou pede a quantidade
    const cheia = await tentar('tarefas', {
      acao: 'trocar_servico',
      planejamento_id: plano.id,
      id: t4.resultado.id,
      item_orcamentario_id: sBase.id
    })
    check(
      'tarefas.trocar_servico recusa a troca que passa do orçamento do serviço',
      cheia.erro && /acima do serviço|outra unidade/.test(cheia.texto),
      cheia.texto?.slice(0, 120)
    )
    // um serviço temporário em m² com a composição da escavação: outra unidade pede a quantidade
    const sM2 = await chamar('agrupadores', {
      acao: 'criar',
      obra_id: O,
      descricao: 'Regularização (e2e)',
      qtd_ref_modo: 'manual',
      quantidade_referencia: 500,
      unidade_referencia: 'm²'
    })
    await chamar('agrupadores', { acao: 'editar', id: sM2.id, servico_id: escav.servico_id })
    const semQtd = await tentar('tarefas', {
      acao: 'trocar_servico',
      planejamento_id: plano.id,
      id: t4.resultado.id,
      item_orcamentario_id: sM2.id
    })
    check(
      'tarefas.trocar_servico para outra unidade sem quantidade é recusado',
      semQtd.erro && /outra unidade/.test(semQtd.texto),
      semQtd.texto?.slice(0, 120)
    )
    await chamar('tarefas', {
      acao: 'trocar_servico',
      planejamento_id: plano.id,
      id: t4.resultado.id,
      item_orcamentario_id: sM2.id,
      quantidade: 50
    })
    const trocada = (await chamar('tarefas', { acao: 'listar', planejamento_id: plano.id })).find(
      (t) => t.id === t4.resultado.id
    )
    check(
      'tarefas.trocar_servico com a quantidade: a tarefa passa para o serviço novo com 50',
      trocada?.item_orcamentario_id === sM2.id && Number(trocada?.quantidade_alocada) === 50,
      JSON.stringify({ item: trocada?.item_orcamentario_id, q: trocada?.quantidade_alocada })
    )
    const grupo = await tentar('tarefas', {
      acao: 'trocar_servico',
      planejamento_id: plano.id,
      id: t4.resultado.id
    })
    check('trocar_servico sem o serviço novo é recusado', grupo.erro, grupo.texto?.slice(0, 80))

    const par = await chamar('parametros_servico', {
      acao: 'salvar',
      obra_id: O,
      item_orcamentario_id: sM2.id,
      medicao_perc: 80,
      sofre_fator_mes: false
    })
    const comPerc = (await chamar('tarefas', { acao: 'listar', planejamento_id: plano.id })).find(
      (t) => t.id === t4.resultado.id
    )
    check(
      'parametros_servico grava % a medir e fator de chuva; a tarefa mostra o % a medir',
      Number(par.medicao_perc) === 80 &&
        par.sofre_fator_mes === false &&
        Number(comPerc?.medicao_perc) === 80 &&
        comPerc?.sofre_fator_mes === false,
      JSON.stringify({
        par: [par.medicao_perc, par.sofre_fator_mes],
        t: [comPerc?.medicao_perc, comPerc?.sofre_fator_mes]
      })
    )
    const fora = await tentar('parametros_servico', {
      acao: 'salvar',
      obra_id: O,
      item_orcamentario_id: sM2.id,
      medicao_perc: 120
    })
    check('% a medir acima de 100 é recusado', fora.erro, fora.texto?.slice(0, 80))
    // desfaz: a tarefa e o serviço temporário saem (os parâmetros do serviço vão junto)
    await chamar('tarefas', {
      acao: 'excluir',
      planejamento_id: plano.id,
      ids: [t4.resultado.id],
      confirmar: true
    })
    await chamar('agrupadores', { acao: 'excluir', id: sM2.id, confirmar: true })
  }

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
  {
    // o código do órgão não muda valor: pode ser editado com a planilha travada (a descrição não)
    const itens = await chamar('orcamento_itens', { acao: 'listar', obra_id: O })
    const it = itens.itens.find((i) => i.codigo === '01.01')
    const cr = await chamar('orcamento_itens', {
      acao: 'editar',
      id: it.id,
      codigo_referencia: 'SICRO 4011276'
    })
    const desc = await tentar('orcamento_itens', {
      acao: 'editar',
      id: it.id,
      descricao: 'Outra descrição'
    })
    check(
      'código do órgão muda com a planilha travada (a descrição não)',
      cr.codigo_referencia === 'SICRO 4011276' && desc.erro,
      JSON.stringify({ codigo: cr.codigo_referencia, desc: desc.texto?.slice(0, 80) })
    )
  }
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

  // 0098: foto com o local e a estaca (no padrão do local); a galeria devolve o local e filtra por ele
  const JPEG_1PX =
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0' +
    'Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8A' +
    'Kp//2Q=='
  const fotoLocal = await chamar('fotos', {
    acao: 'enviar',
    obra_id: O,
    arquivo_base64: JPEG_1PX,
    trecho_id: principal.id,
    estaca: '2+500'
  })
  const fotoFora = await tentar('fotos', {
    acao: 'enviar',
    obra_id: O,
    arquivo_base64: JPEG_1PX,
    trecho_id: principal.id,
    estaca: '9+000'
  })
  const fotoArea = await chamar('fotos', {
    acao: 'enviar',
    obra_id: O,
    arquivo_base64: JPEG_1PX,
    trecho_id: patio.id,
    estaca: '1+000'
  })
  const galeria = await chamar('fotos', { acao: 'listar', obra_id: O, trecho_ids: [principal.id] })
  const naGaleria = galeria.fotos.find((f) => f.id === fotoLocal.id)
  check(
    'fotos: enviar com o local e a estaca (km 2+500 → 2.500 m); fora do eixo recusa; área fica sem posição; listar filtra por local e traz local_nome e local_km',
    Number(fotoLocal.posicao_m) === 2500 &&
      fotoLocal.trecho_id === principal.id &&
      fotoFora.erro &&
      /fora do local/i.test(fotoFora.texto) &&
      fotoArea.trecho_id === patio.id &&
      fotoArea.posicao_m === null &&
      galeria.fotos.every((f) => f.trecho_id === principal.id) &&
      naGaleria?.local_nome === 'Eixo principal' &&
      Number(naGaleria?.local_km) === 2.5 &&
      naGaleria?.local_unidade === 'km',
    JSON.stringify({
      pos: fotoLocal.posicao_m,
      fora: fotoFora.texto?.slice(0, 80),
      area: fotoArea.posicao_m,
      galeria: naGaleria && [naGaleria.local_nome, naGaleria.local_km, naGaleria.local_unidade],
      n: galeria.fotos.length
    })
  )
  await chamar('fotos', {
    acao: 'excluir',
    obra_id: O,
    foto_ids: [fotoLocal.id, fotoArea.id],
    confirmar: true
  })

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
  // o empréstimo é um local por eixo, sem estaca nem acesso: a viagem informa a estaca (o que vier é ignorado)
  const caixa = await chamar('transporte', {
    acao: 'salvar_local',
    obra_id: O,
    nome: 'Empréstimo do eixo',
    tipo: 'caixa_emprestimo',
    trecho_id: principal.id,
    estaca_acesso_m: 4000,
    distancia_acesso_km: 0.3
  })
  check(
    'empréstimo sem estaca nem acesso no cadastro',
    caixa.estaca_acesso_m == null && Number(caixa.distancia_acesso_km) === 0,
    JSON.stringify([caixa.estaca_acesso_m, caixa.distancia_acesso_km])
  )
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
      // empréstimo na estaca 4300 (estaca livre, sem acesso) → aterro 3500: 0,8 km
      {
        item_orcamentario_id: sEsc.id,
        origem_id: caixa.id,
        destino_id: pista.id,
        estaca_carga_m: 4300,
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

  // PI e PR (0121): a medição e o resumo separam a venda a preços iniciais da parcela do reajuste
  const perto = (x, y) => Math.abs(Number(x) - Number(y)) < 0.011
  check(
    'medição: valor a preços iniciais (PI) + reajuste (PR) = total medido',
    typeof med.total_pi === 'number' && perto(med.total_pi + med.total_pr, med.total_medido),
    JSON.stringify({ t: med.total_medido, pi: med.total_pi, pr: med.total_pr })
  )
  const resPi = await chamar('orcamento_resumo', { obra_id: O })
  check(
    'orcamento_resumo: venda_pi + venda_pr = venda',
    typeof resPi.venda_pi === 'number' && perto(resPi.venda_pi + resPi.venda_pr, resPi.venda),
    JSON.stringify({ v: resPi.venda, pi: resPi.venda_pi, pr: resPi.venda_pr })
  )
  // resultado por período (0121): previsto pela linha de base × executado pela produção, com a taxa vigente
  const rp = await chamar('analises', {
    acao: 'resultado_periodo',
    obra_id: O,
    de: '2026-11-01',
    ate: ontem
  })
  const fecha = (v) =>
    perto(v.lucro, v.venda - v.custo_direto - v.custo_indireto - v.taxas) &&
    (v.venda > 0
      ? perto(v.margem_perc, Math.round((v.lucro / v.venda) * 1e4) / 100)
      : v.margem_perc === null)
  check(
    'resultado_periodo: lucro = venda − custos − taxas, no previsto e no executado',
    !!rp.previsto &&
      !!rp.executado &&
      fecha(rp.previsto) &&
      fecha(rp.executado) &&
      rp.executado.venda > 0,
    JSON.stringify({ p: rp.previsto, e: rp.executado })
  )
  const rpFuturo = await chamar('analises', {
    acao: 'resultado_periodo',
    obra_id: O,
    de: '2099-01-01',
    ate: '2099-01-31'
  })
  check(
    'resultado_periodo: período futuro não tem executado',
    rpFuturo.executado.venda === 0 && rpFuturo.executado.margem_perc === null,
    JSON.stringify(rpFuturo.executado)
  )

  // Lucratividade por ano, por serviço e mês a mês (0132): os anos mais o fora do plano fecham com a Lucratividade
  {
    const resumo = await chamar('orcamento_resumo', { obra_id: O })
    const tudo = await chamar('analises', { acao: 'lucratividade_ano', obra_id: O })
    check(
      'lucratividade_ano: abre por serviço; o orçamento inteiro tem a venda e o lucro da Lucratividade',
      tudo.por === 'servico' &&
        perto(tudo.total.venda, resumo.venda) &&
        perto(tudo.total.lucro, resumo.lucro) &&
        tudo.servicos.length > 0 &&
        tudo.servicos.every((x) => typeof x.sem_custo === 'boolean'),
      JSON.stringify({ total: tudo.total, venda: resumo.venda, lucro: resumo.lucro })
    )
    const porItemTudo = await chamar('analises', {
      acao: 'lucratividade_ano',
      obra_id: O,
      por: 'item'
    })
    check(
      'lucratividade_ano por=item: os itens da planilha, com o mesmo total da visão por serviço',
      porItemTudo.por === 'item' &&
        porItemTudo.itens.length > 0 &&
        perto(porItemTudo.total.venda, tudo.total.venda) &&
        perto(porItemTudo.total.lucro, tudo.total.lucro),
      JSON.stringify({ item: porItemTudo.total, servico: tudo.total })
    )
    const anos = []
    for (const ano of tudo.anos)
      anos.push(await chamar('analises', { acao: 'lucratividade_ano', obra_id: O, ano }))
    const fora = anos[0]?.fora_do_plano ?? { venda: resumo.venda, custo: tudo.total.custo }
    const somaVenda = anos.reduce((a, r) => a + r.total.venda, 0) + fora.venda
    const somaCusto = anos.reduce((a, r) => a + r.total.custo, 0) + fora.custo
    check(
      'lucratividade_ano: a soma dos anos com o fora do plano fecha com o orçamento inteiro',
      tudo.anos.length > 0 &&
        Math.abs(somaVenda - tudo.total.venda) < 0.05 &&
        Math.abs(somaCusto - tudo.total.custo) < 0.05,
      JSON.stringify({ anos: tudo.anos, somaVenda, somaCusto, total: tudo.total })
    )
    const anoErrado = await tentar('analises', { acao: 'lucratividade_ano', obra_id: O, ano: 1990 })
    check(
      'lucratividade_ano: ano sem meses no plano é recusado com os anos certos',
      anoErrado.erro && /não tem meses em 1990/.test(anoErrado.texto),
      anoErrado.texto
    )
    const mm = await chamar('analises', { acao: 'mes_a_mes', obra_id: O })
    const lin = (r) => mm.linhas.find((l) => l.rotulo === r)
    const meses = mm.colunas.filter((c) => /^\d{4}-\d{2}$/.test(c.chave)).map((c) => c.chave)
    const fat = lin('Receitas')
    check(
      'mes_a_mes: receitas e resultado do total = Lucratividade; meses + fora do plano = total',
      !!fat &&
        perto(fat.valores.total, resumo.venda) &&
        perto(lin('Resultado (R$)').valores.total, resumo.lucro) &&
        Math.abs(
          meses.reduce((a, m) => a + fat.valores[m], 0) + fat.valores.fora - fat.valores.total
        ) < 0.05 &&
        !!lin('Subtotal custo direto') &&
        !!lin('Subtotal custo indireto'),
      JSON.stringify({ fat: fat?.valores, colunas: mm.colunas.length })
    )
    {
      // o direto por classe soma o subtotal; despesas = indireto (com as taxas) + direto; receitas − despesas
      const iInd = mm.linhas.findIndex((l) => l.rotulo === 'Subtotal custo indireto')
      const iDir = mm.linhas.findIndex((l) => l.rotulo === 'Subtotal custo direto')
      const classes = mm.linhas.slice(iInd + 1, iDir)
      const v = (r, k = 'total') => lin(r)?.valores[k] ?? NaN
      check(
        'mes_a_mes: o custo direto por classe soma o subtotal; despesas = indireto + direto; resultado = receitas − despesas',
        iInd >= 0 &&
          iDir > iInd &&
          classes.length > 0 &&
          perto(
            classes.reduce((a, l) => a + l.valores.total, 0),
            v('Subtotal custo direto')
          ) &&
          perto(v('Despesas'), v('Subtotal custo indireto') + v('Subtotal custo direto')) &&
          perto(v('Resultado (R$)'), v('Receitas') - v('Despesas')) &&
          meses.every((m) =>
            perto(v('Despesas', m), v('Subtotal custo indireto', m) + v('Subtotal custo direto', m))
          ),
        JSON.stringify(classes.map((l) => [l.rotulo, l.valores.total]))
      )
    }
    const porSrv = {}
    for (const medida of ['faturamento', 'custo', 'resultado'])
      porSrv[medida] = await chamar('analises', { acao: 'mes_a_mes_servico', obra_id: O, medida })
    const totalDe = (g) => g.linhas.find((l) => l.rotulo === 'Total')?.valores ?? {}
    const linhasSrv = porSrv.resultado.linhas.filter((l) => l.tipo === 'valor')
    check(
      'mes_a_mes_servico: uma linha por serviço; faturamento e custo totais da obra; resultado = lucro, mês a mês',
      perto(totalDe(porSrv.faturamento).total, resumo.venda) &&
        perto(totalDe(porSrv.custo).total, tudo.total.custo) &&
        perto(totalDe(porSrv.resultado).total, resumo.lucro) &&
        meses.every((m) => perto(totalDe(porSrv.resultado)[m], lin('Resultado (R$)').valores[m])) &&
        Math.abs(
          linhasSrv.reduce((a, l) => a + l.valores.total, 0) - totalDe(porSrv.resultado).total
        ) < 0.05 &&
        !!porSrv.resultado.linhas.find((l) => l.rotulo === 'Resultado (%)'),
      JSON.stringify({
        fat: totalDe(porSrv.faturamento).total,
        res: totalDe(porSrv.resultado).total,
        linhas: linhasSrv.length
      })
    )
  }

  // consumo de materiais e combustível (0091): tanque de diesel pela ferramenta estoque e a ação consumo_materiais.
  // Base: (1 × 8 h × 18 L/h × 0,8 + 1 × 8 h × 12 L/h) ÷ 200 m³/dia = 1,056 L/m³ × 150 m³ = 158,4 L
  const dieselRec = recursos.find((r) => r.codigo === 'CB-01')
  const tqDiesel = await chamar('estoque', {
    acao: 'salvar_tanque',
    obra_id: O,
    nome: 'Tanque de diesel e2e',
    recurso_id: dieselRec.id,
    lat: -16.5,
    lng: -49.2,
    dimensoes: { forma: 'retangular', comprimento: 200, largura: 100, altura: 100 }
  })
  await chamar('estoque', {
    acao: 'saida',
    id: tqDiesel.id,
    quantidade: 170,
    terceiro: 'Rolo e motoniveladora',
    momento: `${ontem}T12:00:00-03:00`
  })
  const consumo = await chamar('analises', {
    acao: 'consumo_materiais',
    obra_id: O,
    de: ontem,
    ate: ontem
  })
  const cDiesel = consumo.combustiveis?.find((c) => c.recurso_id === dieselRec.id)
  const cDieselBase = cDiesel?.servicos?.find((x) => x.item_orcamentario_id === sBase.id)
  check(
    'consumo: o tanque aceita diesel; a Base pede 158,4 L pela composição e a saída de 170 L entra no estoque',
    tqDiesel.unidade === 'L' &&
      Math.abs(Number(cDieselBase?.composicao) - 158.4) < 0.01 &&
      Math.abs(Number(cDiesel?.estoque) - 170) < 0.01,
    JSON.stringify(cDiesel)
  )
  await chamar('estoque', { acao: 'excluir_ativo', id: tqDiesel.id, confirmar: true })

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
  // 0093: o de-para traz a regra por local (o trecho do SIGA em que o vínculo do serviço vale)
  const deParaSem = await chamar('integracoes', { acao: 'de_para', obra_id: O })
  check(
    'integracoes: o de-para lê o vínculo com o local da regra (obra sem vínculo vem vazia)',
    Array.isArray(deParaSem) && deParaSem.length === 0,
    JSON.stringify(deParaSem).slice(0, 100)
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
    let ligouJornada = false
    let ligouExecucao = false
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

        // abertura de jornada (0122): só com a capacidade jornada_equipes; a IA só lê (a equipe abre no app)
        const jornadaAntes = await chamar('consultar', {
          tabela: 'empresa_capacidade',
          filtros: [
            { coluna: 'empresa_id', op: 'eq', valor: EMP },
            { coluna: 'chave', op: 'eq', valor: 'jornada_equipes' }
          ]
        })
        const jaTemJornada = jornadaAntes.linhas.some((l) => l.valor === true)
        if (!jaTemJornada) {
          const semJornada = await tentar('conserva', { acao: 'jornadas', obra_id: OC })
          check(
            'conserva: jornadas sem a capacidade da empresa é recusada com o motivo',
            semJornada.erro && /abertura de jornada/.test(semJornada.texto),
            semJornada.texto.slice(0, 90)
          )
          if (sbGod) {
            const { error } = await sbGod
              .from('empresa_capacidade')
              .upsert({ empresa_id: EMP, chave: 'jornada_equipes', valor: true })
            ligouJornada = !error
          }
        }
        if (jaTemJornada || ligouJornada) {
          const hojeJ = await chamar('conserva', { acao: 'jornadas', obra_id: OC })
          const r1 = hojeJ.equipes.find((e) => e.nome === 'Roçada 1')
          const antigo = await chamar('conserva', {
            acao: 'jornadas',
            obra_id: OC,
            dia: '2026-01-05'
          })
          check(
            'conserva: jornadas lista as equipes ativas com a situação e o efetivo padrão; ninguém abriu (só a equipe abre, pelo app)',
            /^\d{4}-\d{2}-\d{2}$/.test(hojeJ.dia) &&
              !!r1 &&
              r1.jornada === null &&
              ['nao_abriu', 'trabalhou_sem_abrir'].includes(r1.situacao) &&
              r1.faltas.length === 0 &&
              hojeJ.resumo.abertas === 0 &&
              hojeJ.resumo.equipes === hojeJ.equipes.length &&
              antigo.dia === '2026-01-05' &&
              antigo.equipes.some((e) => e.nome === 'Roçada 1' && e.situacao === 'nao_abriu'),
            JSON.stringify({ r1, resumo: hojeJ.resumo }).slice(0, 220)
          )

          // 0123: o escritório (e a IA, quando o usuário pede) lança a jornada de quem não abriu, corrige e exclui
          const efetivoJ = [
            { categoria: 'mao_de_obra', descricao: 'Operador', quantidade: 2, padrao: 3 },
            { categoria: 'equipamento', descricao: 'Trator com roçadeira', quantidade: 1 }
          ]
          const semHoraJ = await tentar('conserva', {
            acao: 'jornada_salvar',
            obra_id: OC,
            equipe_id: r1.equipe_id,
            dia: '2026-01-06',
            efetivo: efetivoJ
          })
          const lancadaJ = await chamar('conserva', {
            acao: 'jornada_salvar',
            obra_id: OC,
            equipe_id: r1.equipe_id,
            dia: '2026-01-05',
            hora: '07:20',
            efetivo: efetivoJ,
            local_texto: 'BR-060 km 10'
          })
          const corrigidaJ = await chamar('conserva', {
            acao: 'jornada_salvar',
            obra_id: OC,
            equipe_id: r1.equipe_id,
            dia: '2026-01-05',
            efetivo: efetivoJ.map((l) => (l.descricao === 'Operador' ? { ...l, quantidade: 3 } : l))
          })
          const doDiaJ = (
            await chamar('conserva', { acao: 'jornadas', obra_id: OC, dia: '2026-01-05' })
          ).equipes.find((e) => e.equipe_id === r1.equipe_id)
          const historicoJ = await chamar('consultar', {
            tabela: 'equipe_jornada_historico',
            filtros: [{ coluna: 'jornada_id', op: 'eq', valor: lancadaJ.id }],
            ordem: [{ coluna: 'em', asc: true }]
          })
          const pedidoJ = await chamar('conserva', {
            acao: 'jornada_excluir',
            obra_id: OC,
            id: lancadaJ.id
          })
          const excluidaJ = await chamar('conserva', {
            acao: 'jornada_excluir',
            obra_id: OC,
            id: lancadaJ.id,
            confirmar: true
          })
          const depoisJ = (
            await chamar('conserva', { acao: 'jornadas', obra_id: OC, dia: '2026-01-05' })
          ).equipes.find((e) => e.equipe_id === r1.equipe_id)
          check(
            'conserva: jornada_salvar lança a de quem não abriu (origem escritório, hora e local), sem hora é recusada, corrige o efetivo; o histórico guarda; jornada_excluir pede confirmação e tira a jornada do dia',
            semHoraJ.erro &&
              /hora/.test(semHoraJ.texto) &&
              lancadaJ.origem === 'web' &&
              lancadaJ.hora === '07:20' &&
              lancadaJ.local_texto === 'BR-060 km 10' &&
              Number(corrigidaJ.efetivo?.[0]?.quantidade) === 3 &&
              !!corrigidaJ.editada_em &&
              doDiaJ?.situacao === 'completa' &&
              doDiaJ?.jornada?.origem === 'web' &&
              !!doDiaJ?.jornada?.editada_por &&
              historicoJ.linhas.map((h) => h.acao).join(',') === 'lancada,editada' &&
              pedidoJ.precisa_confirmar === true &&
              excluidaJ.excluida === lancadaJ.id &&
              depoisJ?.jornada === null,
            JSON.stringify({
              semHora: semHoraJ.texto.slice(0, 80),
              lancada: lancadaJ.origem,
              corrigida: corrigidaJ.editada_em,
              doDia: doDiaJ?.situacao,
              hist: historicoJ.linhas.map((h) => h.acao),
              pedido: pedidoJ.precisa_confirmar,
              depois: depoisJ?.jornada ?? null
            }).slice(0, 260)
          )
        }

        // tempo de execução (0128): só com a capacidade execucao_tarefas; a equipe cronometra no app, a IA lê e ajusta
        const execucaoAntes = await chamar('consultar', {
          tabela: 'empresa_capacidade',
          filtros: [
            { coluna: 'empresa_id', op: 'eq', valor: EMP },
            { coluna: 'chave', op: 'eq', valor: 'execucao_tarefas' }
          ]
        })
        const jaTemExecucao = execucaoAntes.linhas.some((l) => l.valor === true)
        if (!jaTemExecucao) {
          const semExecucao = await tentar('conserva', { acao: 'tempos', obra_id: OC })
          check(
            'conserva: tempos sem a capacidade da empresa é recusada com o motivo',
            semExecucao.erro && /tempo de execução/.test(semExecucao.texto),
            semExecucao.texto.slice(0, 90)
          )
          if (sbGod) {
            const { error } = await sbGod
              .from('empresa_capacidade')
              .upsert({ empresa_id: EMP, chave: 'execucao_tarefas', valor: true })
            ligouExecucao = !error
          }
        }
        if (jaTemExecucao || ligouExecucao) {
          const tempos = await chamar('conserva', { acao: 'tempos', obra_id: OC })
          const longo = await tentar('conserva', {
            acao: 'tempos',
            obra_id: OC,
            de: '2026-01-01',
            ate: '2026-06-30'
          })
          const semCampos = await tentar('conserva', {
            acao: 'tempo_ajustar',
            obra_id: OC,
            id: '00000000-0000-4000-8000-000000000000'
          })
          const semTarefa = await tentar('conserva', {
            acao: 'tempo_excluir',
            obra_id: OC,
            id: '00000000-0000-4000-8000-000000000000'
          })
          check(
            'conserva: tempos traz o período (padrão 7 dias), o resumo e as tarefas (nenhuma: só a equipe inicia, pelo app); período maior que 93 dias, ajuste sem horário e tarefa que não existe são recusados',
            /^\d{4}-\d{2}-\d{2}$/.test(tempos.de) &&
              /^\d{4}-\d{2}-\d{2}$/.test(tempos.ate) &&
              tempos.fim_expediente === '18:00' &&
              tempos.pode_ajustar === true &&
              Array.isArray(tempos.tarefas) &&
              tempos.tarefas.length === 0 &&
              tempos.por_equipe_e_servico.length === 0 &&
              longo.erro &&
              /93 dias/.test(longo.texto) &&
              semCampos.erro &&
              semTarefa.erro &&
              /não encontrada/.test(semTarefa.texto),
            JSON.stringify({
              de: tempos.de,
              ate: tempos.ate,
              resumo: tempos.resumo,
              longo: longo.texto.slice(0, 60),
              semCampos: semCampos.texto.slice(0, 60),
              semTarefa: semTarefa.texto.slice(0, 60)
            }).slice(0, 320)
          )
        }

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

        // programação semanal (migração 0083): a semana do lançamento do TP 01 com o executado, a sugestão da próxima
        // (o lado Norte avançou em dois dias antes de hoje, fora da faixa do item), envio, reabertura, cópia e exclusão
        const maisDias = (s, n) => {
          const x = new Date(`${s}T12:00:00Z`)
          x.setUTCDate(x.getUTCDate() + n)
          return x.toISOString().slice(0, 10)
        }
        const SEM = maisDias(hojeC, -((new Date(`${hojeC}T12:00:00Z`).getUTCDay() + 6) % 7))
        const PROX = maisDias(SEM, 7)
        const hojeSP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
          new Date()
        )
        for (const [data, a, b] of [
          [maisDias(hojeSP, -2), 1300, 1500],
          [maisDias(hojeSP, -1), 1500, 1800]
        ])
          await chamar('producao', {
            acao: 'lancar',
            obra_id: OC,
            lancamento: {
              data,
              item_orcamentario_id: rocada.id,
              trecho_id: br.id,
              posicao_inicio_m: a,
              posicao_fim_m: b,
              lado: 'LE',
              largura_m: 4,
              equipamento_id: tp01.id
            }
          })
        const progSalva = await chamar('programacao', {
          acao: 'salvar',
          obra_id: OC,
          programacao: {
            inicio: SEM,
            itens: [
              {
                frente_id: fRocada.id,
                equipamento_id: tp01.id,
                trecho_id: br.id,
                lados: ['Sul', 'Norte'],
                km_inicial: 190.5,
                km_final: 191.2,
                interdicao: 'Sem interdição',
                obs: 'TP. ROC. ARTICULADA'
              }
            ]
          }
        })
        const naTerca = await tentar('programacao', {
          acao: 'salvar',
          obra_id: OC,
          programacao: { inicio: maisDias(SEM, 1) }
        })
        const exec = await chamar('programacao', { acao: 'execucao', obra_id: OC, inicio: SEM })
        const it0 = exec.itens[0]
        check(
          'programacao: semana na segunda com item por equipamento (lados pelo nome do local, km na numeração, equipe do equipamento); o executado sai dos lançamentos; outro dia é recusado',
          progSalva.itens.length === 1 &&
            progSalva.itens[0].lados.join() === 'LD,LE' &&
            progSalva.itens[0].equipe_nome === 'Roçada 1' &&
            Number(progSalva.itens[0].km_inicial) === 190.5 &&
            Number(it0?.extensao_programada_m) === 1400 &&
            Number(it0?.extensao_executada_m) === 700 &&
            Number(it0?.percentual_executado) === 50 &&
            it0?.lancamentos === 1 &&
            Number(exec.semana.percentual_executado) === 50 &&
            naTerca.erro &&
            /segunda-feira/.test(naTerca.texto),
          JSON.stringify({ item: it0, semana: exec.semana, terca: naTerca.texto.slice(0, 80) })
        )
        const sug = await chamar('programacao', { acao: 'sugerir', obra_id: OC, inicio: PROX })
        const sNorte = sug.sugestoes.find(
          (s) => s.equipamento_apelido === 'TP 01' && s.lados.join() === 'LE'
        )
        check(
          'programacao: sugestão de onde o TP 01 parou no lado Norte, no sentido dos dias anteriores, com a média × 5 dias, parando no fim do local',
          sug.dias_uteis.join() === '1,2,3,4,5' &&
            sNorte?.sentido === 'crescente' &&
            sNorte?.sentido_origem === 'historico' &&
            Number(sNorte?.media_diaria_m) === 250 &&
            Number(sNorte?.onde_parou?.km) === 191.8 &&
            Number(sNorte?.proposta?.km_inicial) === 191.8 &&
            // o local mede 2.130,1 m (o comprimento do traçado importado): a proposta para no fim dele
            Number(sNorte?.proposta?.posicao_fim_m) === 2130.1 &&
            Number(sNorte?.proposta?.km_final) === 192.1301 &&
            sNorte?.proposta?.limitado_pelo_fim === true,
          JSON.stringify(sNorte ?? sug.sugestoes)
        )
        const env = await chamar('programacao', {
          acao: 'enviar',
          obra_id: OC,
          semana_id: progSalva.id
        })
        const travada = await tentar('programacao', {
          acao: 'salvar',
          obra_id: OC,
          programacao: { id: progSalva.id, obs: 'mudança' }
        })
        const reab = await chamar('programacao', {
          acao: 'reabrir',
          obra_id: OC,
          semana_id: progSalva.id
        })
        const copia = await chamar('programacao', {
          acao: 'copiar',
          obra_id: OC,
          de: SEM,
          para: PROX
        })
        const semanas = await chamar('programacao', { acao: 'semanas', obra_id: OC })
        const exPedido = await chamar('programacao', {
          acao: 'excluir',
          obra_id: OC,
          semana_id: copia.id
        })
        const exFeito = await chamar('programacao', {
          acao: 'excluir',
          obra_id: OC,
          semana_id: copia.id,
          confirmar: true
        })
        const detalhe = await chamar('programacao', { acao: 'detalhe', obra_id: OC, inicio: SEM })
        check(
          'programacao: enviar trava a semana até reabrir; copiar para a semana seguinte; excluir pede confirmação; semanas e detalhe',
          env.situacao === 'enviada' &&
            !!env.enviada_em &&
            travada.erro &&
            /já foi enviada/.test(travada.texto) &&
            reab.situacao === 'rascunho' &&
            reab.enviada_em === env.enviada_em &&
            copia.copiados === 1 &&
            copia.fora_da_copia === 0 &&
            semanas.length === 2 &&
            exPedido.precisa_confirmar === true &&
            exPedido.impacto.itens === 1 &&
            exFeito.excluida === copia.id &&
            detalhe.itens.length === 1 &&
            detalhe.semana.inicio === SEM,
          JSON.stringify({
            env: env.situacao,
            travada: travada.texto.slice(0, 60),
            reab: reab.situacao,
            copia: [copia.copiados, copia.fora_da_copia],
            semanas: semanas.length,
            excluir: exPedido.impacto
          })
        )
        // a planilha no formato do centro de operação: título com a semana, a seção da frente com o cabeçalho e a
        // linha do item (rodovia pelo número do local, km na ordem, sentido pelos nomes dos lados, executor à esquerda)
        const progXlsx = await chamar('programacao', {
          acao: 'planilha_xlsx',
          obra_id: OC,
          inicio: SEM
        })
        const wbProg = new ExcelJS.Workbook()
        await wbProg.xlsx.load(Buffer.from(progXlsx.base64, 'base64'))
        const abaProg = wbProg.worksheets[0]
        const dmaSem = `${SEM.slice(8, 10)}/${SEM.slice(5, 7)}/${SEM.slice(0, 4)}`
        const linhaProg = [1, 2, 3, 4, 5, 6, 7, 8].map((c) => abaProg?.getCell(6, c).value ?? null)
        check(
          'programacao: planilha_xlsx no formato do centro de operação (seção por frente, RODOVIA … OBS., executor à esquerda)',
          progXlsx.itens === 1 &&
            progXlsx.arquivo.startsWith('Programação ') &&
            progXlsx.arquivo.endsWith(
              ` semana ${SEM.slice(8, 10)}-${SEM.slice(5, 7)}-${SEM.slice(0, 4)}.xlsx`
            ) &&
            String(abaProg?.getCell(1, 1).value).includes(`SEMANA DE ${dmaSem}`) &&
            abaProg?.getCell(4, 2).value === 'ROÇADA MECANIZADA' &&
            abaProg?.getCell(5, 2).value === 'RODOVIA' &&
            abaProg?.getCell(5, 8).value === 'OBS.' &&
            linhaProg[0] === 'TP 01' &&
            linhaProg[1] === 60 &&
            linhaProg[2] === 190.5 &&
            linhaProg[3] === 191.2 &&
            linhaProg[4] === 'SUL/NORTE' &&
            linhaProg[5] === 'CONSERVAÇÃO' &&
            linhaProg[6] === 'SEM INTERDIÇÃO' &&
            linhaProg[7] === 'TP. ROC. ARTICULADA',
          JSON.stringify({ arquivo: progXlsx.arquivo, linha: linhaProg })
        )

        // mapa da rodovia (migração 0085): memória por km e lado, meta da frente e mapa com a cobertura
        const memGravada = await chamar('conserva', {
          acao: 'memoria_salvar',
          obra_id: OC,
          trecho_id: br.id,
          linhas: [
            { lado: 'Sul', km: 190, area_m2: 4000 },
            { lado: 'Norte', km: 190, largura_m: 4 },
            { lado: 'LD', km: 191, area_m2: 4000 },
            { lado: 'LE', km: 191, area_m2: 4000 }
          ]
        })
        const memPedido = await chamar('conserva', {
          acao: 'memoria_salvar',
          obra_id: OC,
          trecho_id: br.id,
          linhas: [{ lado: 'LD', km: 190, area_m2: 1 }]
        })
        const memForaDoLocal = await tentar('conserva', {
          acao: 'memoria_salvar',
          obra_id: OC,
          trecho_id: br.id,
          substituir: false,
          linhas: [{ lado: 'LD', km: 195, area_m2: 1 }]
        })
        const memoria = await chamar('conserva', { acao: 'memoria', obra_id: OC, trecho_id: br.id })
        const fMeta = await chamar('conserva', {
          acao: 'frente_salvar',
          obra_id: OC,
          id: fRocada.id,
          meta_diaria: { LD: 960, LE: 1248 }
        })
        check(
          'conserva: memória de quantidades por km e lado (nome do lado no local, largura vira área); trocar a memória pede confirmação; fora do local é recusado; meta diária da frente por lado',
          memGravada.gravadas === 4 &&
            memPedido.precisa_confirmar === true &&
            memPedido.impacto.faixas_gravadas_no_local === 4 &&
            memForaDoLocal.erro &&
            /fora do local/.test(memForaDoLocal.texto) &&
            memoria.linhas.length === 4 &&
            memoria.resumo.length === 2 &&
            memoria.resumo.every((r) => r.area_m2 === 8000 && r.faixas === 2) &&
            fMeta.meta_diaria?.LD === 960,
          JSON.stringify({
            gravadas: memGravada.gravadas,
            resumo: memoria.resumo,
            meta: fMeta.meta_diaria
          })
        )
        const mapaRoc = await chamar('conserva', {
          acao: 'mapa',
          obra_id: OC,
          trecho_id: br.id,
          filtro: { frentes: [fRocada.id], ate: hojeC }
        })
        const mLD = mapaRoc.lados.find((l) => l.lado === 'LD')
        const mLE = mapaRoc.lados.find((l) => l.lado === 'LE')
        const k191 = mapaRoc.faixas.find((f) => Number(f.km_inicial) === 191)
        const mapaNada = await chamar('conserva', {
          acao: 'mapa',
          obra_id: OC,
          trecho_id: br.id,
          filtro: { frentes: [fRocada.id] },
          faixas: 'nenhuma'
        })
        const mapaRem = await chamar('conserva', {
          acao: 'mapa',
          obra_id: OC,
          trecho_id: br.id,
          filtro: { frentes: [fRemendo.id], ate: hojeC },
          ordem_faixas: 'lancamentos'
        })
        check(
          'conserva: mapa da rodovia — o executado pela união das faixas lançadas, a memória coberta, o % e os dias para completar pela meta; só as faixas com lançamento por padrão; a reincidência ordena pelos lançamentos',
          Number(mLE?.extensao_executada_m) === 500 &&
            Number(mLE?.area_coberta_m2) === 2000 &&
            Number(mLE?.percentual_coberto) === 25 &&
            Number(mLE?.meta_diaria) === 1248 &&
            Number(mLE?.dias_para_completar) === 5 &&
            Number(mLD?.extensao_executada_m) === 700 &&
            Number(mLD?.percentual_coberto) === 35 &&
            !!k191?.lados.some((l) => l.lado === 'LE' && Number(l.percentual_coberto) === 50) &&
            mapaRoc.faixas.every((f) => f.lados.every((l) => l.lancamentos > 0)) &&
            mapaRoc.faixas_no_mapa === 3 &&
            mapaNada.faixas.length === 0 &&
            mapaNada.faixas_no_mapa === 3 &&
            mapaRem.faixas[0]?.lados[0]?.lancamentos === 1 &&
            Number(mapaRem.faixas[0]?.km_inicial) === 191,
          JSON.stringify({ LD: mLD, LE: mLE, k191, rem: mapaRem.faixas[0] })
        )

        // a medição da conserva saiu do sistema (0101): a ferramenta não tem mais as ações dela
        const semMedicao = await tentar('conserva', { acao: 'medicao', obra_id: OC })
        const contratoLido = await chamar('conserva', { acao: 'contratos', obra_id: OC })
        check(
          'conserva: sem medição — a ação medicao é recusada e o contrato não tem os campos da medição',
          semMedicao.erro &&
            contratoLido.length > 0 &&
            contratoLido.every((c) => !('forma_medicao' in c) && !('etapa_id' in c)),
          semMedicao.texto.slice(0, 90)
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
      if (ligouJornada)
        await sbGod
          .from('empresa_capacidade')
          .delete()
          .eq('empresa_id', EMP)
          .eq('chave', 'jornada_equipes')
      if (ligouExecucao)
        await sbGod
          .from('empresa_capacidade')
          .delete()
          .eq('empresa_id', EMP)
          .eq('chave', 'execucao_tarefas')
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

    // resposta no layout do fiscal: uma aba por grupo, as fotos (evidência e correção) sobre as células
    const resp = await chamar('demandas', { acao: 'resposta_xlsx', obra_id: O, id: criada.id })
    const wbResp = new ExcelJS.Workbook()
    await wbResp.xlsx.load(Buffer.from(resp.base64, 'base64'))
    const abaRoc = wbResp.worksheets.find((w) => w.name === 'Equipe Roçada')
    const cabResp = (abaRoc?.getRow(1).values ?? []).filter(Boolean)
    const fotosResp = wbResp.worksheets.reduce((s, w) => s + w.getImages().length, 0)
    check(
      'demandas: resposta_xlsx devolve a planilha no layout do fiscal (uma aba por grupo, Nº do tipo, situação e atendido em) com as fotos nas células',
      resp.arquivo === `TRO T-${STAMP}.xlsx` &&
        resp.itens === 2 &&
        resp.fotos === 2 &&
        wbResp.worksheets.length === 2 &&
        !!abaRoc &&
        cabResp.includes('Nº TRO') &&
        cabResp.includes('EVIDÊNCIA') &&
        cabResp.includes('CORREÇÃO') &&
        cabResp.at(-2) === 'SITUAÇÃO' &&
        cabResp.at(-1) === 'ATENDIDO EM' &&
        fotosResp === 2,
      JSON.stringify({
        arquivo: resp.arquivo,
        itens: resp.itens,
        fotos: resp.fotos,
        abas: wbResp.worksheets.map((w) => [w.name, w.getImages().length]),
        cab: cabResp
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

  // ── 8d. Diário de obra (migração 0084) ─────────────────────────────────────────────────────────
  // Na obra principal: a proposta do dia do lançamento de produção, o rascunho, a recusa do banco, aprovar (trava),
  // reabrir, listar, detalhe e excluir com confirmação. O conector do sistema de diário de obra: o status diz se está
  // habilitado; com E2E_ANON e um god, e a função apontando para a API falsa (scripts/diario-local/api-falsa.mjs), o
  // roteiro liga a capacidade e conecta por fora (a senha não passa pela IA), confere empresas, obras, vincular (trocar
  // pede confirmação), relatórios, a prévia e o envio (pede confirmação; o dia já ocupado lá volta como escolha e
  // "usar" completa o relatório de lá), e desfaz no fim.
  {
    const mont = await chamar('diario', { acao: 'montar', obra_id: O, data: ontem })
    const ativ = mont.atividades.find((x) => Number(x.quantidade) === 150)
    const salvo = await chamar('diario', {
      acao: 'salvar',
      obra_id: O,
      diario: {
        data: ontem,
        clima: { manha: 'bom', tarde: 'nublado' },
        efetivo: [
          { funcao: 'Encarregado', quantidade: 1 },
          { funcao: 'Ajudante', quantidade: 4 }
        ],
        equipamentos: mont.equipamentos,
        atividades: mont.atividades,
        ocorrencias: 'Sem ocorrências',
        ...(mont.fotos[0]
          ? { fotos: [{ foto_id: mont.fotos[0].foto_id, legenda: mont.fotos[0].legenda_sugerida }] }
          : {})
      }
    })
    const semFuncao = await tentar('diario', {
      acao: 'salvar',
      obra_id: O,
      diario: { data: ontem, efetivo: [{ funcao: ' ', quantidade: 2 }] }
    })
    const aprov = await chamar('diario', { acao: 'aprovar', obra_id: O, diario_id: salvo.id })
    const travado = await tentar('diario', {
      acao: 'salvar',
      obra_id: O,
      diario: { id: salvo.id, ocorrencias: 'outra' }
    })
    const exAprovado = await chamar('diario', { acao: 'excluir', obra_id: O, diario_id: salvo.id })
    const reab = await chamar('diario', { acao: 'reabrir', obra_id: O, diario_id: salvo.id })
    const listaR = await chamar('diario', { acao: 'listar', obra_id: O })
    const det = await chamar('diario', { acao: 'detalhe', obra_id: O, data: ontem })
    check(
      'diario: montar propõe o dia pelos lançamentos; salvar grava o rascunho; o banco recusa a função vazia; aprovar trava (salvar e excluir pedem reabrir) e grava o retrato; reabrir, listar e detalhe (com o retrato da última aprovação)',
      mont.lancamentos >= 1 &&
        !!ativ &&
        !!ativ.executor &&
        salvo.diario?.situacao === 'rascunho' &&
        salvo.diario?.clima?.tarde === 'nublado' &&
        Number(salvo.diario?.efetivo_total) === 5 &&
        semFuncao.erro &&
        /informe a função/.test(semFuncao.texto) &&
        aprov.situacao === 'aprovado' &&
        !!aprov.aprovado_em &&
        aprov.retrato?.aprovado_em === aprov.aprovado_em &&
        Array.isArray(aprov.retrato?.demandas) &&
        det.diario?.retrato?.aprovado_em === aprov.aprovado_em &&
        travado.erro &&
        /já foi aprovado: reabra-o/.test(travado.texto) &&
        exAprovado.precisa_confirmar === true &&
        /reabra-o/.test(exAprovado.impacto?.aviso ?? '') &&
        reab.situacao === 'rascunho' &&
        reab.aprovado_em === aprov.aprovado_em &&
        listaR.length === 1 &&
        listaR[0].id === salvo.id &&
        det.diario?.id === salvo.id &&
        det.diario?.atividades?.length === mont.atividades.length &&
        det.fotos.length === (mont.fotos[0] ? 1 : 0),
      JSON.stringify({
        ativ,
        salvo: salvo.diario?.situacao,
        semFuncao: semFuncao.texto.slice(0, 80),
        travado: travado.texto.slice(0, 80),
        lista: listaR.length,
        fotos: det.fotos.length
      })
    )

    // conector
    const st0 = await chamar('diario', { acao: 'status', obra_id: O })
    const local = /^(host\.docker\.internal|localhost|127\.0\.0\.1)(:\d+)?$/.test(
      st0.servidor ?? ''
    )
    if (!st0.habilitada) {
      const semCap = await tentar('diario', { acao: 'obras', obra_id: O })
      check(
        'diario: sem a capacidade da empresa o conector recusa com o motivo',
        semCap.erro && /não está habilitado/.test(semCap.texto),
        semCap.texto.slice(0, 90)
      )
    }
    if (!st0.conectada && local && process.env.E2E_ANON && eu.usuario.role === 'god') {
      const { iniciarApiFalsa, EMAIL_FALSO, SENHA_FALSA, PORTA_PADRAO } =
        await import('../scripts/diario-local/api-falsa.mjs')
      let api = null
      try {
        api = await iniciarApiFalsa(PORTA_PADRAO)
      } catch (e) {
        if (e?.code !== 'EADDRINUSE') throw e
      }
      const { createClient } = await import('@supabase/supabase-js')
      const sbG = createClient(URL_LOCAL, process.env.E2E_ANON, {
        auth: { persistSession: false, autoRefreshToken: false }
      })
      const { data: ses } = await sbG.auth.signInWithPassword({ email: EMAIL, password: SENHA })
      const [{ empresa_id: EMPD }] = (
        await chamar('consultar', {
          tabela: 'obras',
          filtros: [{ coluna: 'id', op: 'eq', valor: O }]
        })
      ).linhas
      const fnG = async (body) => {
        const r = await fetch(`${URL_LOCAL}/functions/v1/diario-obra`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ses.session.access_token}`,
            apikey: process.env.E2E_ANON,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(body)
        })
        return { status: r.status, j: await r.json().catch(() => null) }
      }
      const ligou = !st0.habilitada
      try {
        if (ligou)
          await sbG
            .from('empresa_capacidade')
            .upsert({ empresa_id: EMPD, chave: 'diario_obra', valor: true })
        const con = await fnG({
          acao: 'conectar',
          empresa_id: EMPD,
          email: EMAIL_FALSO,
          senha: SENHA_FALSA
        })
        const emps = await chamar('diario', { acao: 'empresas', obra_id: O })
        const obrasL = await chamar('diario', { acao: 'obras', obra_id: O })
        const obras2 = await chamar('diario', {
          acao: 'obras',
          obra_id: O,
          externo_empresa_id: 'emp-teste-2'
        })
        const vinc = await chamar('diario', {
          acao: 'vincular',
          obra_id: O,
          externo_empresa_id: 'emp-teste-1',
          externo_obra_id: 'obra-100'
        })
        const trocar = await chamar('diario', {
          acao: 'vincular',
          obra_id: O,
          externo_empresa_id: 'emp-teste-1',
          externo_obra_id: 'obra-200'
        })
        const trocou = await chamar('diario', {
          acao: 'vincular',
          obra_id: O,
          externo_empresa_id: 'emp-teste-1',
          externo_obra_id: 'obra-200',
          confirmar: true
        })
        const rels = await chamar('diario', { acao: 'relatorios', obra_id: O, limite: 2 })
        const st1 = await chamar('diario', { acao: 'status', obra_id: O })
        await chamar('diario', { acao: 'aprovar', obra_id: O, diario_id: salvo.id })
        const prev = await chamar('diario', { acao: 'previa', obra_id: O, diario_id: salvo.id })
        const pedido = await chamar('diario', { acao: 'enviar', obra_id: O, diario_id: salvo.id })
        // o dia ganha um relatório feito no app (o envio tem de perguntar)
        const baseLa = `http://127.0.0.1:${PORTA_PADRAO}/v2`
        const login = await fetch(`${baseLa}/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: EMAIL_FALSO, senha: SENHA_FALSA })
        }).then((r) => r.json())
        const dataLa = `${ontem.slice(8, 10)}/${ontem.slice(5, 7)}/${ontem.slice(0, 4)}`
        await fetch(`${baseLa}/empresas/emp-teste-1/obras/obra-200/relatorios`, {
          method: 'POST',
          headers: { token: login.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ modeloDeRelatorioId: 'mod-200', data: dataLa })
        })
        const env409 = await chamar('diario', {
          acao: 'enviar',
          obra_id: O,
          diario_id: salvo.id,
          confirmar: true
        })
        const env = await chamar('diario', {
          acao: 'enviar',
          obra_id: O,
          diario_id: salvo.id,
          existente: 'usar',
          confirmar: true
        })
        await chamar('diario', { acao: 'reabrir', obra_id: O, diario_id: salvo.id })
        check(
          'diario: conector com a API falsa — empresas e obras de lá, vincular (trocar pede confirmação), relatórios, status, a prévia (com as fotos do dia fora do diário), o envio que pede confirmação, o dia ocupado lá que volta como escolha e "usar" que grava com as fotos do diário',
          con.status === 200 &&
            emps.empresas?.length === 2 &&
            obrasL.obras?.length === 2 &&
            obras2.obras?.map((o) => o.id).join() === 'obra-300' &&
            vinc.vinculada === true &&
            vinc.vinculo?.externo_obra_nome === 'Conserva BR-060 (teste)' &&
            trocar.precisa_confirmar === true &&
            trocou.vinculo?.externo_obra_id === 'obra-200' &&
            Array.isArray(rels.relatorios) &&
            st1.conectada === true &&
            st1.vinculo?.externo_obra_id === 'obra-200' &&
            st1.vinculo?.externo_empresa_id === 'emp-teste-1' &&
            prev.externo?.obra?.id === 'obra-200' &&
            prev.relatorio?.data === dataLa &&
            prev.relatorio?.maoDeObra?.length === 2 &&
            (mont.equipamentos.length === 0 || prev.fora_do_modelo?.includes('Equipamentos')) &&
            prev.fotos_fora?.length === Math.max(0, mont.fotos.length - 1) &&
            pedido.precisa_confirmar === true &&
            pedido.impacto?.relatorio?.data === dataLa &&
            Array.isArray(pedido.impacto?.fotos_fora_do_diario) &&
            env409.enviado === false &&
            env409.codigo === 'RELATORIO_EXISTENTE' &&
            env.enviado === true &&
            !!env.externo?.id &&
            env.fotos_enviadas === (mont.fotos[0] ? 1 : 0) &&
            env.fotos_pendentes === 0,
          JSON.stringify({
            con: con.status,
            obras: obrasL.obras?.length,
            trocar: trocar.impacto,
            prev: [
              prev.relatorio?.data,
              prev.fora_do_modelo,
              prev.avisos,
              prev.fotos_fora?.length,
              mont.fotos.length
            ],
            e409: env409,
            env: [env.enviado, env.externo?.id, env.error, env.fotos_enviadas, env.fotos_pendentes]
          })
        )
      } finally {
        await fnG({ acao: 'desconectar', empresa_id: EMPD })
        if (ligou)
          await sbG
            .from('empresa_capacidade')
            .delete()
            .eq('empresa_id', EMPD)
            .eq('chave', 'diario_obra')
        await api?.fechar()
      }
    } else if (!local) {
      console.log(
        `· diario: conector pulado (a função aponta para ${st0.servidor}; no stack local use DIARIO_OBRA_API_URL=http://host.docker.internal:5598/)`
      )
    }

    const exPedido = await chamar('diario', { acao: 'excluir', obra_id: O, diario_id: salvo.id })
    const exFeito = await chamar('diario', {
      acao: 'excluir',
      obra_id: O,
      diario_id: salvo.id,
      confirmar: true
    })
    const depois = await chamar('diario', { acao: 'listar', obra_id: O })
    check(
      'diario: excluir o rascunho pede confirmação e exclui',
      exPedido.precisa_confirmar === true && exFeito.excluido === salvo.id && depois.length === 0,
      JSON.stringify({ pedido: exPedido.impacto, feito: exFeito })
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
    // o apontador não tem o Orçamento (fixo): a ferramenta do módulo recusa antes de ler
    const o = await apt.tentar('orcamento_resumo', { obra_id: O })
    check(
      'apontador: ferramenta de módulo sem acesso recusada',
      o.erro && /não está liberado/.test(o.texto),
      o.texto.slice(0, 120)
    )
    const eu2 = await apt.chamar('quem_sou')
    check(
      'apontador: quem_sou com o Orçamento em nenhum',
      eu2.permissoes?.orcamento === 'nenhum',
      JSON.stringify(eu2.permissoes)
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
