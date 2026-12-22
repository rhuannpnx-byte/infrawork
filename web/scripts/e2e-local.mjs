// E2E do backend contra o stack local (supabase start + supabase functions serve).
// Cria empresa/obra de teste, importa recursos/composições/orçamento, monta o cronograma (motor do ApeX, como o
// navegador faz: carrega a entrada, calcula e grava pela RPC), trava a linha de base e lança produção.
//
// Roda com o vite-node (os aliases do app: @apex/*, @/…):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=<publishable> \
//   E2E_EMAIL=god@infrawork.local E2E_PASSWORD=... npx vite-node scripts/e2e-local.mjs
import { readFileSync } from 'node:fs'
import { supabase as sb } from '../src/lib/supabase/client'
import { carregarPlanoEntrada } from '../src/features/cronograma/dados'
import { fetchTemplateAtual } from '../src/features/planejamento/hooks/trechos'
import { calcularPlano, payloadGravacao } from '../src/features/cronograma/motor/calculo'

const URL = process.env.VITE_SUPABASE_URL ?? ''
const ANON = process.env.VITE_SUPABASE_ANON_KEY
const EMAIL = process.env.E2E_EMAIL ?? 'god@infrawork.local'
const PASSWORD = process.env.E2E_PASSWORD
if (!ANON || !PASSWORD) throw new Error('VITE_SUPABASE_ANON_KEY e E2E_PASSWORD são obrigatórios')
if (!/127\.0\.0\.1|localhost/.test(URL))
  throw new Error(`só contra o stack local (VITE_SUPABASE_URL=${URL})`)
if (!sb) throw new Error('cliente do Supabase não configurado')
const MODELO = new Uint8Array(
  readFileSync(
    new globalThis.URL('../src/features/cronograma/motor/modelo/default.dr5', import.meta.url)
  )
)
const STAMP = Date.now().toString(36)

const { data: auth, error: authErr } = await sb.auth.signInWithPassword({
  email: EMAIL,
  password: PASSWORD
})
if (authErr) throw authErr
const token = auth.session.access_token

let falhas = 0
function check(nome, cond, info = '') {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
async function fn(name, body) {
  const r = await fetch(`${URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const text = await r.text()
  let j
  try {
    j = JSON.parse(text)
  } catch {
    j = text
  }
  if (!r.ok) throw new Error(`${name} ${r.status}: ${text.slice(0, 400)}`)
  return j
}
async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data
}
/** Cronograma no motor do ApeX, como o navegador: entrada do banco → cálculo → gravação (confere a revisão). */
async function calcular(planejamentoId) {
  const e = await carregarPlanoEntrada(planejamentoId)
  const r = calcularPlano(e, MODELO).resultado
  const g = await rpc('planejamento_gravar_calculo', {
    _planejamento_id: planejamentoId,
    _dados: payloadGravacao(e, r)
  })
  if (!g.ok) throw new Error(`gravar cálculo: ${JSON.stringify(g)}`)
  return r
}
/** "Restaurar como nova linha de base" (orquestrado no cliente): cópia → cálculo → trava. */
async function restaurar(planejamentoId, nome, marcarVigente) {
  const c = await rpc('planejamento_copiar', {
    _origem_id: planejamentoId,
    _nome: nome,
    _inicio: null
  })
  await calcular(c.novo_id)
  const pr = await rpc('planejamento_promover', {
    _planejamento_id: c.novo_id,
    _marcar_vigente: marcarVigente
  })
  return { novo_id: c.novo_id, vigente: pr.vigente }
}
async function q(table, build) {
  const { data, error } = await build(sb.from(table))
  if (error) throw new Error(`${table}: ${error.message}`)
  return data
}

// ── 1. Empresa ──────────────────────────────────────────────────────────────
const empresa = await fn('create-empresa', { nome: `E2E Construtora ${STAMP}` })
check('create-empresa', !!empresa.id, empresa.id)

// ── 2. Obra ────────────────────────────────────────────────────────────────
const obra = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra E2E ${STAMP}`,
  codigo: `E2E-${STAMP}`
})
check('create-obra', !!obra.id, obra.codigo)
const obraId = obra.id

// ── 3. Recursos + composições (RPC, como o cliente faz) ────────────────────
const rec = await rpc('importar_recursos', {
  _obra_id: obraId,
  _linhas: [
    { row: 2, grupo: 'MO', codigo: 'MO-01', nome: 'Servente', unidade: 'h', preco: 12.5 },
    { row: 3, grupo: 'MO', codigo: 'MO-02', nome: 'Operador de rolo', unidade: 'h', preco: 18 },
    { row: 4, grupo: 'MVE', codigo: 'EQ-01', nome: 'Rolo pé de carneiro', unidade: 'h', preco: 95 },
    { row: 5, grupo: 'MVE', codigo: 'EQ-02', nome: 'Motoniveladora', unidade: 'h', preco: 180 },
    { row: 6, grupo: 'COMBUSTIVEL', codigo: 'CB-01', nome: 'Diesel S10', unidade: 'L', preco: 6.2 },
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
  _opcoes: {}
})
check('importar_recursos', rec.ok && rec.stats.criados === 7, JSON.stringify(rec.stats))
const itensCpu = [
  {
    row: 2,
    grupo: 'EQUIPAMENTO',
    recurso_ref: 'EQ-02',
    quantidade: 1,
    horas_dia: 8,
    consumo_combustivel_lh: 18,
    indice_produtividade: 0.8
  },
  {
    row: 3,
    grupo: 'EQUIPAMENTO',
    recurso_ref: 'EQ-01',
    quantidade: 1,
    horas_dia: 8,
    consumo_combustivel_lh: 12,
    indice_produtividade: 1
  },
  { row: 4, grupo: 'MO', recurso_ref: 'MO-01', quantidade: 4, horas_dia: 8 },
  { row: 5, grupo: 'MO', recurso_ref: 'MO-02', quantidade: 1, horas_dia: 8 },
  { row: 6, grupo: 'MATERIAL', recurso_ref: 'MT-01', consumo_material_por_unid: 1.25 },
  { row: 7, grupo: 'MATERIAL', recurso_ref: 'MT-02', consumo_material_por_unid: 0.1 },
  { row: 8, grupo: 'COMBUSTIVEL', recurso_ref: 'CB-01' }
]
const comp = await rpc('importar_composicoes', {
  _obra_id: obraId,
  _composicoes: [
    { row: 2, codigo: '01', nome: 'PAVIMENTAÇÃO' },
    {
      row: 3,
      codigo: '01.01',
      nome: 'Base de brita graduada',
      unidade: 'm³',
      producao_qtde: 200,
      itens: itensCpu
    }
  ],
  _opcoes: { modo_existente: 'erro' }
})
check(
  'importar_composicoes custo_unit = 128,0172',
  comp.ok && Number(comp.resultados?.[0]?.custo_unit) === 128.0172,
  JSON.stringify(comp.resultados?.[0])
)
const servicoId = comp.resultados?.[0]?.servico_id

// ── 4. Orçamento: planilha de venda intacta + serviços por alocação/rateio ──
const pct = (dest) => dest.map(([servico, valor]) => ({ servico, valor }))
const orc = await fn('import-orcamento', {
  obra_id: obraId,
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
      descricao: 'Sinalização provisória',
      unidade: 'vb',
      quantidade: 1,
      venda_unitaria: 12000
    },
    { row: 5, codigo: '02', descricao: 'REVESTIMENTO' },
    {
      row: 6,
      codigo: '02.01',
      descricao: 'Imprimação',
      unidade: 'm²',
      quantidade: 1000,
      venda_unitaria: 10
    },
    {
      row: 7,
      codigo: '02.02',
      descricao: 'Pintura de ligação',
      unidade: 'm²',
      quantidade: 2000,
      venda_unitaria: 5
    },
    {
      row: 8,
      codigo: '02.03',
      descricao: 'Transp. comercial de material betuminoso',
      unidade: 'tkm',
      quantidade: 1000,
      venda_unitaria: 2
    },
    {
      row: 9,
      codigo: '02.04',
      descricao: 'Desmatamento de jazida',
      unidade: 'vb',
      quantidade: 1,
      venda_unitaria: 900
    },
    {
      row: 10,
      codigo: '02.05',
      descricao: 'Mobilização parcial',
      unidade: 'vb',
      quantidade: 1,
      venda_unitaria: 1000
    },
    {
      row: 11,
      codigo: '02.06',
      descricao: 'Item ainda sem serviço',
      unidade: 'un',
      quantidade: 1,
      venda_unitaria: 500
    }
  ],
  alocacoes: [
    {
      row: 3,
      codigo: '01.01',
      criterio: 'percentual',
      compoe: true,
      destinos: pct([['Base de brita graduada', 100]])
    },
    {
      row: 4,
      codigo: '01.02',
      criterio: 'percentual',
      compoe: true,
      destinos: pct([['Sinalização', 100]])
    },
    {
      row: 6,
      codigo: '02.01',
      criterio: 'percentual',
      compoe: true,
      destinos: pct([['Imprimação', 100]])
    },
    {
      row: 7,
      codigo: '02.02',
      criterio: 'percentual',
      compoe: true,
      destinos: pct([['Pintura', 100]])
    },
    // Rateio B (físico): 300 tkm p/ imprimação, 100 tkm p/ pintura → 75% / 25%
    {
      row: 8,
      codigo: '02.03',
      criterio: 'peso',
      compoe: false,
      destinos: pct([
        ['Imprimação', 300],
        ['Pintura', 100]
      ])
    },
    // Rateio A (venda): base = venda das receitas que compõem cada serviço (10.000 / 10.000)
    {
      row: 9,
      codigo: '02.04',
      criterio: 'venda',
      compoe: false,
      destinos: pct([
        ['Imprimação', null],
        ['Pintura', null]
      ])
    },
    // percentual com saldo: 60% → saldo 40%
    {
      row: 10,
      codigo: '02.05',
      criterio: 'percentual',
      compoe: false,
      destinos: pct([['Pintura', 60]])
    }
  ],
  opcoes: {}
})
check(
  'import v4: 8 receitas, 4 serviços, 2 rateios',
  orc.ok &&
    orc.stats.receitas_criadas === 8 &&
    orc.stats.servicos_criados === 4 &&
    orc.stats.receitas_rateadas === 2,
  JSON.stringify(orc.stats)
)
const itensOrc = await q('item_orcamentario', (t) =>
  t
    .select(
      'id, codigo, descricao, tipo, parent_id, unidade_referencia, qtd_ref_modo, quantidade_referencia, venda_total_calc, custo_total_calc, servico_id, custo_unitario_calc'
    )
    .eq('obra_id', obraId)
    .order('codigo')
)
const porCod = Object.fromEntries(itensOrc.map((i) => [i.codigo, i]))
const servico = (nome) => itensOrc.find((i) => i.tipo === 'servico_grupo' && i.descricao === nome)
check(
  'receitas continuam na etapa original (planilha de venda intacta)',
  porCod['02.03'].parent_id === porCod['02'].id && porCod['01.01'].parent_id === porCod['01'].id
)
check(
  'serviços com código S0x, fora da árvore',
  itensOrc
    .filter((i) => i.tipo === 'servico_grupo')
    .every((g) => /^S\d+$/.test(g.codigo) && g.parent_id === null)
)
const impr = servico('Imprimação')
const pint = servico('Pintura')
check(
  'Imprimação: 10.000 + 75% de 2.000 + 50% de 900 = 11.950',
  Math.abs(Number(impr.venda_total_calc) - 11950) < 0.01,
  String(impr.venda_total_calc)
)
check(
  'Pintura: 10.000 + 25% de 2.000 + 50% de 900 + 60% de 1.000 = 11.550',
  Math.abs(Number(pint.venda_total_calc) - 11050 - 500) < 0.01,
  String(pint.venda_total_calc)
)
check(
  'qtd Imprimação herdada da receita que compõe = 1.000 m²',
  Number(impr.quantidade_referencia) === 1000 &&
    impr.qtd_ref_modo === 'heranca' &&
    impr.unidade_referencia === 'm²',
  JSON.stringify(impr)
)
const sinal = servico('Sinalização')
check('Sinalização: 1 vb herdado', Number(sinal.quantidade_referencia) === 1)
const [cons] = await q('vw_orcamento_consolidado', (t) =>
  t.select('venda_total').eq('obra_id', obraId)
)
const vendaServicos = itensOrc
  .filter((i) => i.tipo === 'servico_grupo')
  .reduce((a, i) => a + Number(i.venda_total_calc), 0)
check(
  'venda total = planilha de venda (317.650)',
  Math.abs(Number(cons.venda_total) - 317650) < 0.01,
  String(cons.venda_total)
)
check(
  'serviços + saldo (400) + sem serviço (500) = venda total',
  Math.abs(vendaServicos + 400 + 500 - 317650) < 0.01,
  String(vendaServicos)
)

// vínculo com a composição é feito no sistema
await q('item_orcamentario', (t) =>
  t
    .update({ servico_id: servicoId, unidade_referencia: 'm³' })
    .eq('id', servico('Base de brita graduada').id)
    .select()
)
const wrapper = (
  await q('item_orcamentario', (t) =>
    t
      .select('id, codigo, custo_unitario_calc, custo_total_calc, servico_id')
      .eq('id', servico('Base de brita graduada').id)
  )
)[0]
const semVinculo = sinal
check(
  'serviço Base vinculado à composição: custo ao vivo 128,0172 (sem recalcular)',
  Math.abs(Number(wrapper?.custo_unitario_calc) - 128.0172) < 0.001,
  String(wrapper?.custo_unitario_calc)
)
const [r0101] = await q('item_orcamentario', (t) =>
  t.select('custo_total_calc').eq('obra_id', obraId).eq('codigo', '01.01')
)
check(
  'custo do serviço apropriado na receita 01.01',
  Math.abs(Number(r0101.custo_total_calc) - Number(wrapper.custo_total_calc)) < 0.01,
  `${r0101.custo_total_calc} vs ${wrapper.custo_total_calc}`
)

// atualização automática: muda a quantidade da receita rateada por peso
await q('item_orcamentario', (t) =>
  t.update({ quantidade: 2000 }).eq('obra_id', obraId).eq('codigo', '02.03').select()
)
const [impr2] = await q('item_orcamentario', (t) => t.select('venda_total_calc').eq('id', impr.id))
check(
  'rateio acompanha a planilha de venda (2.000 tkm → Imprimação 13.450)',
  Math.abs(Number(impr2.venda_total_calc) - 13450) < 0.01,
  String(impr2.venda_total_calc)
)

// receita alocada não pode ser excluída
const delAloc = await sb
  .from('item_orcamentario')
  .delete()
  .eq('obra_id', obraId)
  .eq('codigo', '02.03')
check(
  'excluir receita alocada é recusado',
  !!delAloc.error && /remova a alocação/.test(delAloc.error.message),
  delAloc.error?.message
)

// rateio percentual acima de 100% é recusado
const acima = await sb.rpc('salvar_rateio_receita', {
  _receita_id: porCod['02.05'].id,
  _criterio: 'percentual',
  _destinos: [
    { grupo_id: pint.id, valor: 70 },
    { grupo_id: impr.id, valor: 40 }
  ]
})
check('rateio percentual > 100% é recusado', !!acima.error, acima.error?.message)

// reimportar o mesmo arquivo não duplica
const reimp = await fn('import-orcamento', {
  obra_id: obraId,
  itens: [
    {
      row: 3,
      codigo: '01.01',
      descricao: 'Base',
      unidade: 'm³',
      quantidade: 1500,
      venda_unitaria: 187.5
    }
  ],
  alocacoes: [
    {
      row: 3,
      codigo: '01.01',
      criterio: 'percentual',
      compoe: true,
      destinos: pct([['Base de brita graduada', 100]])
    }
  ],
  opcoes: {}
})
check(
  'reimportar = pulado (receita e alocação)',
  reimp.ok &&
    reimp.stats.pulados === 1 &&
    reimp.stats.alocacoes_puladas === 1 &&
    reimp.stats.servicos_criados === 0,
  JSON.stringify(reimp.stats)
)

// ── 5. Planejamento: calendário, equipe, tarefas, dependência, cronograma (motor do ApeX) ─────────
const [cal] = await q('calendario', (t) => t.select('id').eq('obra_id', obraId).eq('padrao', true))
check('calendário padrão criado com a obra', !!cal?.id)
await q('calendario_definicao', (t) =>
  t
    .insert({
      calendario_id: cal.id,
      tipo: 'feriado',
      nome: 'Finados',
      data_inicio: '2026-11-02',
      data_fim: '2026-11-02',
      todo_ano: false,
      ordem: 0
    })
    .select()
)
const [eqA] = await q('equipe', (t) =>
  t
    .insert({ obra_id: obraId, nome: 'Equipe A', tipo: 'Pavimentação', cor: '#3b82f6', ordem: 1 })
    .select()
)
await q('equipe', (t) =>
  t
    .insert({ obra_id: obraId, nome: 'Equipe B', tipo: 'Pavimentação', cor: '#10b981', ordem: 2 })
    .select()
)
const [plan] = await q('planejamento', (t) =>
  t.insert({ obra_id: obraId, nome: 'Rev 0', data_referencia_inicio: '2026-11-02' }).select()
)
const tarSemVinculo = await sb.from('planejamento_tarefa').insert({
  planejamento_id: plan.id,
  item_orcamentario_id: semVinculo.id,
  quantidade_alocada: 1,
  ordem: 9,
  tipo_no: 'tarefa',
  nivel: 1
})
check(
  'tarefa em agrupamento sem composição é recusada',
  !!tarSemVinculo.error,
  tarSemVinculo.error?.message
)
check('planejamento criado', !!plan?.id)
const [t1] = await q('planejamento_tarefa', (t) =>
  t
    .insert({
      planejamento_id: plan.id,
      item_orcamentario_id: wrapper.id,
      quantidade_alocada: 1000,
      ordem: 0,
      tipo_no: 'tarefa',
      nivel: 1
    })
    .select()
)
await rpc('planejamento_tarefa_equipes_salvar', { _tarefa_id: t1.id, _equipes: [eqA.id] })
let r = await calcular(plan.id)
const [v1] = await q('vw_planejamento_tarefa_completa', (t) =>
  t
    .select('id, data_inicio, data_fim, duracao_dias_uteis_calc, perfil_semanas, equipes')
    .eq('id', t1.id)
)
console.log('tarefa 1:', {
  inicio: v1.data_inicio,
  fim: v1.data_fim,
  du: v1.duracao_dias_uteis_calc,
  perfil: v1.perfil_semanas
})
check(
  '1.000 m³ a 200/dia (composição): 03/11 → 09/11 (5 d.u., feriado 02/11)',
  v1.data_inicio === '2026-11-03' &&
    v1.data_fim === '2026-11-09' &&
    Number(v1.duracao_dias_uteis_calc) === 5,
  `${v1.data_inicio} → ${v1.data_fim} (${v1.duracao_dias_uteis_calc})`
)
const perfil = Object.fromEntries(
  (v1.perfil_semanas ?? []).map((p) => [p.semana_segunda, Number(p.quantidade_planejada)])
)
check(
  'perfil semanal 02/11→800, 09/11→200',
  Math.abs(perfil['2026-11-02'] - 800) < 1e-6 && Math.abs(perfil['2026-11-09'] - 200) < 1e-6,
  JSON.stringify(perfil)
)
check(
  'equipe nomeada na tarefa',
  (v1.equipes ?? []).some((x) => x.id === eqA.id),
  JSON.stringify(v1.equipes)
)

// 2ª tarefa do mesmo serviço: 500 m³ na metade da taxa (coeficiente 0,5 → 100/dia), término-início depois da 1ª
const [t2] = await q('planejamento_tarefa', (t) =>
  t
    .insert({
      planejamento_id: plan.id,
      item_orcamentario_id: wrapper.id,
      quantidade_alocada: 500,
      ordem: 1,
      tipo_no: 'tarefa',
      nivel: 1,
      nome_custom: 'Base — 2º trecho',
      coef_producao: 0.5
    })
    .select()
)
await q('planejamento_dependencia', (t) =>
  t
    .insert({
      planejamento_id: plan.id,
      predecessora_id: t1.id,
      sucessora_id: t2.id,
      tipo: 'FS',
      atraso_min: 0,
      atraso_max: null,
      dias_uteis: true
    })
    .select()
)
r = await calcular(plan.id)
const [v2] = await q('vw_planejamento_tarefa_completa', (t) =>
  t.select('id, data_inicio, data_fim, duracao_dias_uteis_calc').eq('id', t2.id)
)
console.log('tarefa 2:', {
  inicio: v2.data_inicio,
  fim: v2.data_fim,
  du: v2.duracao_dias_uteis_calc
})
check(
  '500 m³ a 100/dia após a 1ª: 10/11 → 16/11',
  v2.data_inicio === '2026-11-10' &&
    v2.data_fim === '2026-11-16' &&
    Number(v2.duracao_dias_uteis_calc) === 5,
  `${v2.data_inicio} → ${v2.data_fim}`
)
check(
  'fim do projeto 16/11',
  new Date(r.fimProjeto * 1000).toISOString().slice(0, 10) === '2026-11-16',
  new Date(r.fimProjeto * 1000).toISOString()
)
const r2 = calcularPlano(await carregarPlanoEntrada(plan.id), MODELO).resultado
check(
  'ponto fixo: recalcular a partir do banco não muda as datas',
  [...r.tarefas.values()].every(
    (x) => r2.tarefas.get(x.id)?.inicio === x.inicio && r2.tarefas.get(x.id)?.fim === x.fim
  )
)
const estouro = await sb.from('planejamento_tarefa').insert({
  planejamento_id: plan.id,
  item_orcamentario_id: wrapper.id,
  quantidade_alocada: 1,
  ordem: 2,
  tipo_no: 'tarefa',
  nivel: 1
})
check(
  'Σ tarefas > quantidade do serviço é recusada (1.000 + 500 + 1 > 1.500)',
  !!estouro.error && /acima do serviço/.test(estouro.error.message),
  estouro.error?.message
)
await q('planejamento_tarefa', (t) => t.update({ prioridade: 510 }).eq('id', t2.id).select())
const promoCedo = await sb.rpc('planejamento_promover', {
  _planejamento_id: plan.id,
  _marcar_vigente: null
})
check(
  'travar exige o cronograma calculado sobre os dados atuais',
  !!promoCedo.error,
  promoCedo.error?.message?.slice(0, 90)
)
await calcular(plan.id)

// ── 6. Baseline + curva-S planejada ────────────────────────────────────────
const prom = await rpc('planejamento_promover', {
  _planejamento_id: plan.id,
  _marcar_vigente: null
})
check('travar como linha de base (vigente por padrão)', prom.vigente === true, JSON.stringify(prom))
const curva = await q('vw_acompanhamento_curva_s', (t) =>
  t
    .select('data, planejado_dia, planejado_acumulado')
    .eq('obra_id', obraId)
    .gte('data', '2026-11-02')
    .lte('data', '2026-11-22')
    .order('data')
)
const planDia = Object.fromEntries(curva.map((c) => [c.data, Number(c.planejado_dia)]))
console.log('curva-S planejado/dia:', planDia)
const soma = (de, ate) =>
  curva
    .filter((c) => c.data >= de && c.data <= ate)
    .reduce((acc, c) => acc + Number(c.planejado_dia), 0)
check(
  'curva-S pelo perfil diário: 02–08/11 = 800 · 09–15/11 = 600 · 16–22/11 = 100',
  Math.abs(soma('2026-11-02', '2026-11-08') - 800) < 0.01 &&
    Math.abs(soma('2026-11-09', '2026-11-15') - 600) < 0.01 &&
    Math.abs(soma('2026-11-16', '2026-11-22') - 100) < 0.01,
  `${soma('2026-11-02', '2026-11-08')} / ${soma('2026-11-09', '2026-11-15')} / ${soma('2026-11-16', '2026-11-22')}`
)
check('dia 02/11 (feriado) sem planejado', !planDia['2026-11-02'], String(planDia['2026-11-02']))

// ── 7. Produção nativa ─────────────────────────────────────────────────────
const [enc] = await q('encarregado', (t) => t.insert({ obra_id: obraId, nome: 'João' }).select())
const hoje = new Date()
const ontem = new Date(hoje)
ontem.setDate(hoje.getDate() - 1)
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const [p1] = await q('acompanhamento_producao', (t) =>
  t
    .insert({
      obra_id: obraId,
      data: iso(ontem),
      item_orcamentario_id: wrapper.id,
      equipe_id: eqA.id,
      encarregado_id: enc.id,
      quantidade: 180,
      frente: 'Km 12+300'
    })
    .select()
)
check(
  'lançamento criado com snapshot do serviço',
  p1.servico_id === servicoId && p1.unidade === 'm³' && p1.servico_nome?.length > 0,
  `${p1.servico_nome} ${p1.unidade}`
)
const prodSemVinculo = await sb
  .from('acompanhamento_producao')
  .insert({ obra_id: obraId, data: iso(ontem), item_orcamentario_id: semVinculo.id, quantidade: 1 })
check(
  'produção em agrupamento sem composição é recusada',
  !!prodSemVinculo.error,
  prodSemVinculo.error?.message
)
const futuro = await sb
  .from('acompanhamento_producao')
  .insert({ obra_id: obraId, data: '2099-01-01', item_orcamentario_id: wrapper.id, quantidade: 1 })
check('data futura é rejeitada', !!futuro.error, futuro.error?.message?.slice(0, 80))
// migração 0057: equipe sem encarregado informado recebe o encarregado da equipe; escolha explícita fica
await q('equipe', (t) => t.update({ encarregado_id: enc.id }).eq('id', eqA.id).select())
const [enc2] = await q('encarregado', (t) => t.insert({ obra_id: obraId, nome: 'Maria' }).select())
const [pSoEquipe] = await q('acompanhamento_producao', (t) =>
  t
    .insert({
      obra_id: obraId,
      data: iso(ontem),
      item_orcamentario_id: wrapper.id,
      equipe_id: eqA.id,
      quantidade: 1
    })
    .select()
)
const [pOutroEnc] = await q('acompanhamento_producao', (t) =>
  t
    .insert({
      obra_id: obraId,
      data: iso(ontem),
      item_orcamentario_id: wrapper.id,
      equipe_id: eqA.id,
      encarregado_id: enc2.id,
      quantidade: 1
    })
    .select()
)
check(
  'encarregado vem da equipe quando não informado',
  pSoEquipe.encarregado_id === enc.id && pOutroEnc.encarregado_id === enc2.id,
  `${pSoEquipe.encarregado_id} / ${pOutroEnc.encarregado_id}`
)
await q('acompanhamento_producao', (t) =>
  t.delete().in('id', [pSoEquipe.id, pOutroEnc.id]).select()
)
// migração 0058: o lote grava tudo ou nada; a edição troca os materiais na mesma transação
const antesLote = await q('acompanhamento_producao', (t) => t.select('id').eq('obra_id', obraId))
const loteRuim = await sb.rpc('producao_salvar', {
  _registros: [
    {
      obra_id: obraId,
      data: iso(ontem),
      item_orcamentario_id: wrapper.id,
      quantidade: 2,
      materiais: [{ nome: 'Brita', quantidade: 1 }]
    },
    { obra_id: obraId, data: '2099-01-01', item_orcamentario_id: wrapper.id, quantidade: 3 }
  ],
  _origem: 'importacao',
  _importacao_id: crypto.randomUUID()
})
const depoisLote = await q('acompanhamento_producao', (t) => t.select('id').eq('obra_id', obraId))
check(
  'lote com uma linha recusada não grava nenhuma',
  !!loteRuim.error && depoisLote.length === antesLote.length,
  loteRuim.error?.message?.slice(0, 60)
)
const okLote = await rpc('producao_salvar', {
  _registros: [
    {
      obra_id: obraId,
      data: iso(ontem),
      item_orcamentario_id: wrapper.id,
      quantidade: 2,
      materiais: [{ nome: 'Brita', quantidade: 1 }]
    }
  ],
  _origem: 'app'
})
const idLote = okLote.ids[0]
const editRuim = await sb.rpc('producao_salvar', {
  _registros: [
    {
      id: idLote,
      obra_id: obraId,
      data: '2099-01-01',
      item_orcamentario_id: wrapper.id,
      quantidade: 2,
      materiais: []
    }
  ],
  _origem: 'app'
})
const matsDepois = await q('acompanhamento_producao_material', (t) =>
  t.select('nome').eq('producao_id', idLote)
)
check(
  'edição recusada não apaga os materiais',
  !!editRuim.error && matsDepois.length === 1,
  `${matsDepois.length} material(is)`
)
await q('acompanhamento_producao', (t) => t.delete().eq('id', idLote).select())
await q('encarregado', (t) => t.delete().eq('id', enc2.id).select())
await q('equipe', (t) => t.update({ encarregado_id: null }).eq('id', eqA.id).select())
const [pe] = await q('vw_acompanhamento_producao_enriquecida', (t) =>
  t
    .select(
      'qtd, qtd_convertida, equipe_display_nome, encarregado_display_nome, servico_display_nome, servico_grupo_codigo, tarefa_baseline_id, fotos_count, origem'
    )
    .eq('id', p1.id)
)
console.log('produção enriquecida:', pe)
check(
  'view enriquecida resolve equipe/encarregado/item',
  pe.equipe_display_nome === 'Equipe A' &&
    pe.encarregado_display_nome === 'João' &&
    pe.servico_grupo_codigo === wrapper.codigo &&
    pe.fotos_count === 0
)
const [pr] = await q('vw_acompanhamento_previsto_x_realizado', (t) =>
  t
    .select('qtd_real, qtd_plan, status, codigo')
    .eq('obra_id', obraId)
    .eq('item_orcamentario_id', wrapper.id)
)
check('previsto × realizado: qtd_real = 180', Number(pr?.qtd_real) === 180, JSON.stringify(pr))
const dash = await fn('acompanhamento-dashboard-resumo', { obra_id: obraId, periodo_dias: 30 })
check(
  'dashboard-resumo',
  dash.ok && dash.resumo?.lancamentos_total === 1,
  JSON.stringify({
    lanc: dash.resumo?.lancamentos_total,
    ultimo: dash.resumo?.ultimo_lancamento_em
  })
)
const alertas = await fn('acompanhamento-alertas-recalcular', { obra_id: obraId })
check('alertas-recalcular', alertas.ok !== false, JSON.stringify(alertas).slice(0, 160))
const fotos = await fn('acompanhamento-fotos-listar', {
  obra_id: obraId,
  filtros: { producao_id: p1.id },
  page: 0,
  page_size: 10,
  with_urls: false
})
check('fotos-listar (vazio)', fotos.ok && fotos.total === 0)

// ── 7b. Linha de base vigente, trava da cadeia e premissas ─────────────────
const recRec = (
  await q('item_orcamentario', (t) =>
    t.select('id, quantidade').eq('obra_id', obraId).eq('codigo', '01.01')
  )
)[0]
const travado = await sb.from('item_orcamentario').update({ quantidade: 1600 }).eq('id', recRec.id)
check(
  'com vigente, o orçamento fica travado',
  !!travado.error && /Orçamento travado/.test(travado.error.message),
  travado.error?.message
)
const [diesel] = await q('recurso', (t) =>
  t.select('id').eq('obra_id', obraId).eq('nome', 'Diesel S10')
)
const precoTravado = await sb.from('recurso_preco').insert({
  recurso_id: diesel.id,
  custo_unitario: 6.5,
  vigencia_inicio: '2026-10-01',
  is_vigente: false
})
check(
  'com vigente, preço de recurso fica travado',
  !!precoTravado.error,
  precoTravado.error?.message
)

await rpc('desmarcar_vigente', { _obra_id: obraId })
const motivo1 = await rpc('cadeia_trava_motivo', { _obra_id: obraId })
check(
  'sem vigente e sem plano em edição: continua travado',
  /plano em edição/.test(motivo1 ?? ''),
  motivo1
)
const ref1 = await rpc('planejamento_referencia', { _obra_id: obraId })
check('sem vigente: a última vigente segue como referência provisória', ref1 === plan.id)

const copia = await rpc('planejamento_copiar', {
  _origem_id: plan.id,
  _nome: 'Rev 1 (edição)',
  _inicio: null
})
const rc = await calcular(copia.novo_id)
const datasCopia = await q('planejamento_tarefa', (t) =>
  t
    .select('quantidade_alocada, inicio_em, fim_em')
    .eq('planejamento_id', copia.novo_id)
    .eq('tipo_no', 'tarefa')
)
const datasLb = await q('planejamento_tarefa', (t) =>
  t
    .select('quantidade_alocada, inicio_em, fim_em')
    .eq('planejamento_id', plan.id)
    .eq('tipo_no', 'tarefa')
)
const chaveDatas = (l) =>
  l
    .map((x) => `${Number(x.quantidade_alocada)}|${x.inicio_em}|${x.fim_em}`)
    .sort()
    .join(';')
check(
  'cópia calculada = linha de base (mesmas datas)',
  rc.tarefas.size === 2 && chaveDatas(datasCopia) === chaveDatas(datasLb),
  chaveDatas(datasCopia)
)
const motivo2 = await rpc('cadeia_trava_motivo', { _obra_id: obraId })
check('com plano em edição: cadeia editável', motivo2 === null, String(motivo2))
const dup = await sb
  .from('planejamento')
  .insert({ obra_id: obraId, nome: 'Outro', data_referencia_inicio: '2026-11-02' })
check('só 1 plano em edição por obra', !!dup.error, dup.error?.message?.slice(0, 80))

const [np] = await q('recurso_preco', (t) =>
  t
    .insert({
      recurso_id: diesel.id,
      custo_unitario: 6.5,
      vigencia_inicio: '2026-10-01',
      is_vigente: false
    })
    .select()
)
await rpc('set_recurso_preco_vigente', { _preco_id: np.id })
const [baseViva] = await q('item_orcamentario', (t) =>
  t.select('custo_unitario_calc').eq('id', wrapper.id)
)
check(
  'preço do diesel → custo do serviço ao vivo (128,0172 → 128,3340)',
  Math.abs(Number(baseViva.custo_unitario_calc) - 128.334) < 0.0001,
  String(baseViva.custo_unitario_calc)
)
const [lbT1] = await q('vw_planejamento_tarefa_completa', (t) =>
  t.select('custo_unit_snapshot').eq('id', t1.id)
)
const [edT1] = await q('vw_planejamento_tarefa_completa', (t) =>
  t
    .select('custo_unit_snapshot')
    .eq('planejamento_id', copia.novo_id)
    .eq('quantidade_alocada', 1000)
)
check(
  'linha de base mantém a premissa (128,0172); plano em edição acompanha (128,3340)',
  Math.abs(Number(lbT1.custo_unit_snapshot) - 128.0172) < 0.0001 &&
    Math.abs(Number(edT1.custo_unit_snapshot) - 128.334) < 0.0001,
  `${lbT1.custo_unit_snapshot} / ${edT1.custo_unit_snapshot}`
)
const [edPlan] = await q('planejamento', (t) =>
  t.select('recalculo_pendente').eq('id', copia.novo_id)
)
check('plano em edição marcado para recalcular o cronograma', edPlan.recalculo_pendente === true)
const diff = await rpc('lb_premissas_diff', { _planejamento_id: plan.id })
check(
  'premissas da LB mudaram (custo unitário)',
  diff.mudou && diff.itens.some((i) => i.custo_unit),
  JSON.stringify(diff.itens?.[0])
)
const vigErr = await sb.rpc('marcar_vigente', { _planejamento_id: plan.id })
check(
  'LB com premissas mudadas não volta a ser vigente',
  !!vigErr.error && /premissas/.test(vigErr.error.message),
  vigErr.error?.message
)

let restErr = null
try {
  await restaurar(plan.id, 'Rev 0 restaurada', null)
} catch (e) {
  restErr = e.message
}
check(
  'restaurar exige não haver plano em edição',
  /plano em edição/.test(restErr ?? ''),
  restErr?.slice(0, 120)
)
await q('planejamento', (t) => t.delete().eq('id', copia.novo_id).select())
const rest = await restaurar(plan.id, 'Rev 0 restaurada', true)
const diffNova = await rpc('lb_premissas_diff', { _planejamento_id: rest.novo_id })
const diffVelha = await rpc('lb_premissas_diff', { _planejamento_id: plan.id })
const lbs = await q('planejamento', (t) =>
  t.select('id, vigente').eq('obra_id', obraId).eq('is_baseline', true)
)
check(
  'restaurar como nova LB: nova vigente em dia, antiga intacta',
  rest.vigente &&
    !diffNova.mudou &&
    diffVelha.mudou &&
    lbs.length === 2 &&
    lbs.find((l) => l.vigente)?.id === rest.novo_id,
  JSON.stringify({ nova: diffNova.mudou, velha: diffVelha.mudou, lbs: lbs.length })
)
const delVig = await sb.from('planejamento').delete().eq('id', rest.novo_id)
check(
  'linha de base vigente não pode ser excluída',
  !!delVig.error,
  delVig.error?.message?.slice(0, 80)
)

// ── 7c. Aditivo com plano vigente: Planilha Inicial, supressão × executado ──
const [vendaAntesAd] = await q('vw_orcamento_consolidado', (t) =>
  t.select('venda_total').eq('obra_id', obraId)
)
const [ad1] = await q('orcamento_aditivo', (t) =>
  t.insert({ obra_id: obraId, data: '2026-12-01', descricao: 'E2E aditivo 1' }).select()
)
const recBase = (
  await q('item_orcamentario', (t) =>
    t.select('id, quantidade').eq('obra_id', obraId).eq('codigo', '01.01')
  )
)[0]
await q('orcamento_aditivo_item', (t) =>
  t
    .insert([
      {
        aditivo_id: ad1.id,
        obra_id: obraId,
        ordem: 0,
        tipo: 'quantidade',
        receita_id: recBase.id,
        codigo: '01.01',
        quantidade_nova: 1800
      },
      {
        aditivo_id: ad1.id,
        obra_id: obraId,
        ordem: 1,
        tipo: 'novo',
        codigo: '01.03',
        descricao: 'Transporte adicional de brita',
        unidade: 'tkm',
        quantidade_nova: 1000,
        venda_unitaria: 2,
        alocacao: {
          criterio: 'percentual',
          compoe: false,
          destinos: [{ grupo_id: wrapper.id, valor: 100 }]
        }
      },
      {
        aditivo_id: ad1.id,
        obra_id: obraId,
        ordem: 2,
        tipo: 'novo',
        codigo: '02.07',
        descricao: 'Item novo em saldo',
        unidade: 'un',
        quantidade_nova: 2,
        venda_unitaria: 300,
        codigo_referencia: 'SICRO 4011276'
      }
    ])
    .select()
)
const apl = await rpc('aplicar_aditivo', { _aditivo_id: ad1.id })
check(
  'aditivo aplicado com plano vigente: Δ venda = 300×187,50 + 1.000×2 + 2×300 = 58.850',
  apl.ok &&
    Math.abs(apl.venda_depois - apl.venda_antes - 58850) < 0.01 &&
    Math.abs(apl.venda_antes - Number(vendaAntesAd.venda_total)) < 0.01,
  JSON.stringify(apl)
)
const [novoComOrgao] = await q('item_orcamentario', (t) =>
  t.select('codigo_referencia').eq('obra_id', obraId).eq('codigo', '02.07')
)
check(
  'item novo do aditivo chega à planilha com o código do órgão (0124)',
  novoComOrgao?.codigo_referencia === 'SICRO 4011276',
  String(novoComOrgao?.codigo_referencia)
)
const [ini] = await q('orcamento_planilha_inicial', (t) =>
  t.select('snapshot').eq('obra_id', obraId)
)
const iniBase = ini?.snapshot?.itens?.find((i) => i.codigo === '01.01')
check(
  'Planilha Inicial arquivada com a quantidade original (1.500)',
  Number(iniBase?.quantidade) === 1500,
  String(iniBase?.quantidade)
)
const [baseAd] = await q('item_orcamentario', (t) =>
  t.select('quantidade_referencia, venda_total_calc').eq('id', wrapper.id)
)
check(
  'serviço Base: qtd 1.800 (compõe) e venda 1.800×187,50 + 1.000×2 = 339.500',
  Number(baseAd.quantidade_referencia) === 1800 &&
    Math.abs(Number(baseAd.venda_total_calc) - 339500) < 0.01,
  JSON.stringify(baseAd)
)
const novoSaldo = (
  await q('item_orcamentario', (t) =>
    t.select('id, aditivo_id').eq('obra_id', obraId).eq('codigo', '02.07')
  )
)[0]
check('item novo nasce com aditivo_id', novoSaldo?.aditivo_id === ad1.id)
await rpc('alocar_receitas', { _grupo_id: wrapper.id, _receita_ids: [novoSaldo.id] })
const nAlocNovo = (
  await q('item_orc_alocacao', (t) => t.select('id').eq('receita_id', novoSaldo.id))
).length
check('com vigente, receita de aditivo pode ser agrupada', nAlocNovo === 1)
const recOutra = (
  await q('item_orcamentario', (t) => t.select('id').eq('obra_id', obraId).eq('codigo', '02.06'))
)[0]
const alocTravada = await sb.rpc('alocar_receitas', {
  _grupo_id: wrapper.id,
  _receita_ids: [recOutra.id]
})
check(
  'com vigente, receita original continua travada',
  !!alocTravada.error,
  alocTravada.error?.message?.slice(0, 90)
)
const diffAd = await rpc('lb_premissas_diff', { _planejamento_id: rest.novo_id })
check(
  'LB vigente acusa premissas mudadas pelo aditivo (quantidade)',
  diffAd.mudou && diffAd.itens.some((i) => i.quantidade),
  JSON.stringify(diffAd.itens?.[0]?.quantidade)
)

const [ad2] = await q('orcamento_aditivo', (t) =>
  t.insert({ obra_id: obraId, data: '2026-12-15', descricao: 'E2E supressão' }).select()
)
await q('orcamento_aditivo_item', (t) =>
  t
    .insert({
      aditivo_id: ad2.id,
      obra_id: obraId,
      tipo: 'quantidade',
      receita_id: recBase.id,
      codigo: '01.01',
      quantidade_nova: 100
    })
    .select()
)
const sup = await sb.rpc('aplicar_aditivo', { _aditivo_id: ad2.id })
check(
  'supressão abaixo do executado é recusada (100 < 180)',
  !!sup.error && /abaixo do executado/.test(sup.error.message),
  sup.error?.message
)

await rpc('desmarcar_vigente', { _obra_id: obraId })
const copia2 = await rpc('planejamento_copiar', {
  _origem_id: rest.novo_id,
  _nome: 'Rev 2 (edição)',
  _inicio: null
})
const direta = await sb.from('item_orcamentario').update({ quantidade: 1900 }).eq('id', recBase.id)
check(
  'depois do 1º aditivo, a planilha de venda não aceita edição direta',
  !!direta.error && /só muda por aditivo/.test(direta.error.message),
  direta.error?.message
)
await q('planejamento', (t) => t.delete().eq('id', copia2.novo_id).select())

// ── 7d. Reajuste anual por grupos (prospectivo) ────────────────────────────
const [rj1] = await q('orcamento_reajuste', (t) =>
  t.insert({ obra_id: obraId, data: '2026-12-01', descricao: 'E2E reajuste 1' }).select()
)
const [gr1] = await q('orcamento_reajuste_grupo', (t) =>
  t
    .insert({
      reajuste_id: rj1.id,
      obra_id: obraId,
      nome: 'Pavimentação',
      indice_anterior: 100,
      indice_atual: 110
    })
    .select()
)
await q('orcamento_reajuste_item', (t) =>
  t
    .insert({ reajuste_id: rj1.id, obra_id: obraId, receita_id: recBase.id, grupo_id: gr1.id })
    .select()
)
const semBase = await sb.rpc('aplicar_reajuste', { _reajuste_id: rj1.id })
check(
  'reajuste exige data-base do orçamento',
  !!semBase.error && /data-base/.test(semBase.error.message),
  semBase.error?.message
)
await rpc('definir_data_base', { _obra_id: obraId, _data: '2026-01-15' })
const cedo = await sb.rpc('aplicar_reajuste', { _reajuste_id: rj1.id })
check(
  '1º reajuste só 12 meses após a data-base',
  !!cedo.error && /12 meses/.test(cedo.error.message),
  cedo.error?.message
)
await q('orcamento_reajuste', (t) => t.update({ data: '2027-01-15' }).eq('id', rj1.id).select())
const rjOk = await rpc('aplicar_reajuste', { _reajuste_id: rj1.id })
check(
  'reajuste de 10% em 01.01: Δ venda = 1.800 × 18,75 = 33.750 (mesmo com vigente/aditivo)',
  rjOk.ok && Math.abs(rjOk.venda_depois - rjOk.venda_antes - 33750) < 0.01,
  JSON.stringify(rjOk)
)
const precoAntes = await rpc('receita_preco_em', { _receita_id: recBase.id, _data: '2027-01-14' })
const precoDepois = await rpc('receita_preco_em', { _receita_id: recBase.id, _data: '2027-01-15' })
check(
  'preço por data: 187,50 até 14/01/2027 e 206,25 a partir de 15/01/2027',
  Number(precoAntes) === 187.5 && Number(precoDepois) === 206.25,
  `${precoAntes} / ${precoDepois}`
)
const [rj2] = await q('orcamento_reajuste', (t) =>
  t.insert({ obra_id: obraId, data: '2027-06-01' }).select()
)
const [gr2] = await q('orcamento_reajuste_grupo', (t) =>
  t
    .insert({
      reajuste_id: rj2.id,
      obra_id: obraId,
      nome: 'Pavimentação',
      indice_anterior: 110,
      indice_atual: 115
    })
    .select()
)
await q('orcamento_reajuste_item', (t) =>
  t
    .insert({ reajuste_id: rj2.id, obra_id: obraId, receita_id: recBase.id, grupo_id: gr2.id })
    .select()
)
const intervalo = await sb.rpc('aplicar_reajuste', { _reajuste_id: rj2.id })
check(
  '2º reajuste só 12 meses após o 1º',
  !!intervalo.error && /12 meses do anterior/.test(intervalo.error.message),
  intervalo.error?.message
)
const baseFixa = await sb.rpc('definir_data_base', { _obra_id: obraId, _data: '2026-02-01' })
check('data-base não muda depois de reajuste aplicado', !!baseFixa.error)
// migração 0060: cópia de reajuste numa transação (índice anterior = atual do copiado, mesma classificação)
const rj3 = await rpc('reajuste_criar', {
  _obra_id: obraId,
  _data: '2028-01-15',
  _descricao: 'E2E cópia',
  _copiar_de: rj1.id
})
const gr3 = await q('orcamento_reajuste_grupo', (t) =>
  t.select('id, nome, indice_anterior, indice_atual').eq('reajuste_id', rj3)
)
const it3 = await q('orcamento_reajuste_item', (t) =>
  t.select('receita_id, grupo_id').eq('reajuste_id', rj3)
)
check(
  'cópia de reajuste traz grupos e classificação',
  gr3.length === 1 &&
    Number(gr3[0].indice_anterior) === 110 &&
    it3.length === 1 &&
    it3[0].grupo_id === gr3[0].id &&
    it3[0].receita_id === recBase.id,
  JSON.stringify({ gr3, it3 })
)
const copiaRuim = await sb.rpc('reajuste_criar', {
  _obra_id: obraId,
  _data: '2028-02-01',
  _copiar_de: crypto.randomUUID()
})
const rascunhos = await q('orcamento_reajuste', (t) =>
  t.select('id').eq('obra_id', obraId).eq('data', '2028-02-01')
)
check(
  'cópia recusada não deixa rascunho',
  !!copiaRuim.error && rascunhos.length === 0,
  copiaRuim.error?.message
)
await q('orcamento_reajuste', (t) => t.delete().eq('id', rj3).select())
const [eqB] = await q('equipe', (t) =>
  t.insert({ obra_id: obraId, nome: 'Equipe ordem E2E', tipo: 'Terraplenagem', ordem: 2 }).select()
)
const nOrd = await rpc('equipes_ordenar', { _obra_id: obraId, _ids: [eqB.id, eqA.id] })
const ordens = await q('equipe', (t) => t.select('id, ordem').in('id', [eqA.id, eqB.id]))
check(
  'equipes reordenadas num único pedido (conta só as que mudaram)',
  nOrd === 1 &&
    ordens.find((e) => e.id === eqB.id)?.ordem === 0 &&
    ordens.find((e) => e.id === eqA.id)?.ordem === 1,
  JSON.stringify(ordens)
)
await q('equipe', (t) => t.delete().eq('id', eqB.id).select())

// ── 8. Rateio por peso na importação (obra sem planejamento) ───────────────
const obraRev = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra rateio ${STAMP}`,
  codigo: `RAT-${STAMP}`
})
await fn('import-orcamento', {
  obra_id: obraRev.id,
  itens: [
    { row: 2, codigo: '01', descricao: 'REVESTIMENTO' },
    {
      row: 3,
      codigo: '01.01',
      descricao: 'Imprimação',
      unidade: 'm²',
      quantidade: 1000,
      venda_unitaria: 10
    },
    {
      row: 4,
      codigo: '01.02',
      descricao: 'Pintura',
      unidade: 'm²',
      quantidade: 2000,
      venda_unitaria: 5
    },
    {
      row: 5,
      codigo: '01.03',
      descricao: 'Transp. betuminoso',
      unidade: 'tkm',
      quantidade: 1000,
      venda_unitaria: 2
    }
  ],
  alocacoes: [
    {
      row: 3,
      codigo: '01.01',
      criterio: 'percentual',
      compoe: true,
      destinos: [{ servico: 'Imprimação', valor: 100 }]
    },
    {
      row: 4,
      codigo: '01.02',
      criterio: 'percentual',
      compoe: true,
      destinos: [{ servico: 'Pintura', valor: 100 }]
    },
    {
      row: 5,
      codigo: '01.03',
      criterio: 'peso',
      compoe: false,
      destinos: [
        { servico: 'Imprimação', valor: 3 },
        { servico: 'Pintura', valor: 1 }
      ]
    }
  ],
  opcoes: {}
})
const vendaServ = async () =>
  Object.fromEntries(
    (
      await q('item_orcamentario', (t) =>
        t
          .select('descricao, venda_total_calc')
          .eq('obra_id', obraRev.id)
          .eq('tipo', 'servico_grupo')
      )
    ).map((g) => [g.descricao, Number(g.venda_total_calc)])
  )
const vendas = await vendaServ()
const nAloc = (await q('item_orc_alocacao', (t) => t.select('id').eq('obra_id', obraRev.id))).length
check(
  'rateio por peso 3:1 do transporte (Imprimação 11.500 · Pintura 10.500)',
  nAloc === 4 && vendas['Imprimação'] === 11500 && vendas['Pintura'] === 10500,
  JSON.stringify({ vendas, nAloc })
)
const semTabela = await sb.from('revisao_orcamento').select('id').limit(1)
check(
  'módulo antigo de revisões do orçamento removido',
  !!semTabela.error,
  semTabela.error?.message
)

// ── 9. Trecho e quantidades por local (obra própria) ───────────────────────
const obraTr = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra trecho ${STAMP}`,
  codigo: `TR-${STAMP}`
})
await rpc('importar_recursos', {
  _obra_id: obraTr.id,
  _linhas: [
    { row: 2, grupo: 'MO', codigo: 'MO-01', nome: 'Servente', unidade: 'h', preco: 12.5 },
    { row: 3, grupo: 'MVE', codigo: 'EQ-01', nome: 'Rolo pé de carneiro', unidade: 'h', preco: 95 },
    { row: 4, grupo: 'COMBUSTIVEL', codigo: 'CB-01', nome: 'Diesel S10', unidade: 'L', preco: 6.2 }
  ],
  _opcoes: {}
})
const compTr = await rpc('importar_composicoes', {
  _obra_id: obraTr.id,
  _composicoes: [
    { row: 2, codigo: '01', nome: 'PAVIMENTAÇÃO' },
    {
      row: 3,
      codigo: '01.01',
      nome: 'Base',
      unidade: 'm³',
      producao_qtde: 100,
      itens: [
        {
          row: 2,
          grupo: 'EQUIPAMENTO',
          recurso_ref: 'EQ-01',
          quantidade: 1,
          horas_dia: 8,
          consumo_combustivel_lh: 12,
          indice_produtividade: 1
        },
        { row: 3, grupo: 'MO', recurso_ref: 'MO-01', quantidade: 2, horas_dia: 8 },
        { row: 4, grupo: 'COMBUSTIVEL', recurso_ref: 'CB-01' }
      ]
    }
  ],
  _opcoes: { modo_existente: 'erro' }
})
await fn('import-orcamento', {
  obra_id: obraTr.id,
  itens: [
    { row: 2, codigo: '01', descricao: 'PAVIMENTAÇÃO' },
    {
      row: 3,
      codigo: '01.01',
      descricao: 'Base',
      unidade: 'm³',
      quantidade: 1500,
      venda_unitaria: 150
    }
  ],
  alocacoes: [
    {
      row: 3,
      codigo: '01.01',
      criterio: 'percentual',
      compoe: true,
      destinos: [{ servico: 'Base', valor: 100 }]
    }
  ],
  opcoes: {}
})
const [svTr] = await q('item_orcamentario', (t) =>
  t.select('id').eq('obra_id', obraTr.id).eq('tipo', 'servico_grupo')
)
await q('item_orcamentario', (t) =>
  t.update({ servico_id: compTr.resultados[0].servico_id }).eq('id', svTr.id).select()
)
const [tr] = await q('obra_trecho', (t) =>
  t
    .insert({
      obra_id: obraTr.id,
      nome: 'Eixo principal',
      unidade_espaco_padrao: 'km',
      comprimento_m: 2000
    })
    .select()
)
const segs = (a, b) => [
  { ini: 0, fim: 1000, label_ini: 'km 0', label_fim: 'km 1', valores: { [svTr.id]: a } },
  { ini: 1000, fim: 2000, label_ini: 'km 1', label_fim: 'km 2', valores: { [svTr.id]: b } }
]
// migração 0067: um eixo com mais de 1.000 faixas é lido inteiro, numa chamada (a leitura pelas tabelas cortava em 1.000)
const faixas1200 = Array.from({ length: 1200 }, (_, i) => ({
  ini: i,
  fim: i + 1,
  label_ini: `m ${i}`,
  label_fim: `m ${i + 1}`,
  valores: { [svTr.id]: 1 }
}))
const salvo1200 = await rpc('trecho_salvar_quantidades', {
  _trecho_id: tr.id,
  _dados: { modo: 'simplificado', servicos: [svTr.id], segmentos: faixas1200 }
})
const lido1200 = await fetchTemplateAtual(tr.id)
const soma1200 = (lido1200?.segmentos ?? []).reduce(
  (t, s) => t + Object.values(s.valores).reduce((a, v) => a + v, 0),
  0
)
check(
  'quantidades do local lidas inteiras numa chamada (1.200 faixas, soma 1.200)',
  salvo1200.segmentos === 1200 &&
    lido1200?.segmentos.length === 1200 &&
    soma1200 === 1200 &&
    lido1200.colunas[0]?.item_orcamentario_id === svTr.id,
  JSON.stringify({ faixas: lido1200?.segmentos.length, soma: soma1200 })
)
const resumo1200 = (await rpc('trechos_quantidades_resumo', { _obra_id: obraTr.id })).find(
  (r) => r.trecho_id === tr.id
)
check(
  'resumo dos locais: versão, faixas, serviços e total por serviço',
  resumo1200?.faixas === 1200 &&
    resumo1200.servicos === 1 &&
    Number(resumo1200.totais[svTr.id]) === 1200 &&
    resumo1200.numero === 1,
  JSON.stringify(resumo1200)
)
const trAcima = await sb.rpc('trecho_salvar_quantidades', {
  _trecho_id: tr.id,
  _dados: { modo: 'analitico', servicos: [svTr.id], segmentos: segs(800, 900) }
})
check(
  'trecho acima do orçamento é recusado (800 + 900 > 1.500)',
  !!trAcima.error && /acima do orçamento/.test(trAcima.error.message),
  trAcima.error?.message
)
const salvo = await rpc('trecho_salvar_quantidades', {
  _trecho_id: tr.id,
  _dados: { modo: 'analitico', servicos: [svTr.id], segmentos: segs(600, 900) }
})
check(
  'template do trecho salvo (2 faixas, 2 valores)',
  salvo.ok && salvo.segmentos === 2 && salvo.celulas === 2,
  JSON.stringify(salvo)
)
const [planTr] = await q('planejamento', (t) =>
  t.insert({ obra_id: obraTr.id, nome: 'Rev 0', data_referencia_inicio: '2026-11-02' }).select()
)
const [tt] = await q('planejamento_tarefa', (t) =>
  t
    .insert({
      planejamento_id: planTr.id,
      item_orcamentario_id: svTr.id,
      quantidade_alocada: 1,
      ordem: 0,
      tipo_no: 'tarefa',
      nivel: 1
    })
    .select()
)
await rpc('planejamento_tarefa_locais_salvar', {
  _tarefa_id: tt.id,
  _locais: [{ trecho_id: tr.id, inicio_m: 500, fim_m: 1500, qtd_origem: 'trecho' }]
})
const qtdTarefa = async () =>
  Number(
    (await q('planejamento_tarefa', (t) => t.select('quantidade_alocada').eq('id', tt.id)))[0]
      .quantidade_alocada
  )
const local = async () =>
  (
    await q('planejamento_tarefa_local', (t) =>
      t.select('id, quantidade, qtd_origem').eq('tarefa_id', tt.id)
    )
  )[0]
let lc = await local()
check(
  'local da tarefa "do trecho": faixa km 0,5 → 1,5 = 300 + 450 = 750 m³ (a tarefa soma os locais)',
  Number(lc.quantidade) === 750 && lc.qtd_origem === 'trecho' && (await qtdTarefa()) === 750,
  JSON.stringify(lc)
)
const rTr = await calcular(planTr.id)
const wpsTr = rTr.tarefas.get(tt.id)?.wps ?? []
check(
  'cronograma: um trecho de tarefa por faixa do template (km 0,5–1 = 300; km 1–1,5 = 450)',
  wpsTr.length === 2 &&
    Math.abs(wpsTr[0].quantidade - 300) < 1e-6 &&
    Math.abs(wpsTr[1].quantidade - 450) < 1e-6,
  JSON.stringify(wpsTr.map((w) => [w.inicio_m, w.fim_m, w.quantidade]))
)
await rpc('trecho_salvar_quantidades', {
  _trecho_id: tr.id,
  _dados: {
    modo: 'analitico',
    servicos: [svTr.id],
    segmentos: segs(400, 900),
    nova_versao: true,
    comentario: 'rev 2'
  }
})
lc = await local()
check(
  'nova versão do template recalcula o local vinculado (200 + 450 = 650)',
  Number(lc.quantidade) === 650 && (await qtdTarefa()) === 650,
  JSON.stringify(lc)
)
const [planTrRev] = await q('planejamento', (t) =>
  t.select('calculo_rev, dados_rev, recalculo_pendente').eq('id', planTr.id)
)
check(
  'mudança do template pede novo cálculo do cronograma',
  planTrRev.calculo_rev !== planTrRev.dados_rev || planTrRev.recalculo_pendente === true,
  JSON.stringify(planTrRev)
)
// migração 0065: excluir as quantidades do local (template e versões) para importar de novo
const exQ = await rpc('trecho_excluir_quantidades', { _trecho_ids: [tr.id] })
const tplsDepois = await q('trecho_quantidade_template', (t) =>
  t.select('id').eq('trecho_id', tr.id)
)
check(
  'excluir quantidades do local apaga o template e as versões',
  exQ.locais === 1 && exQ.versoes >= 2 && tplsDepois.length === 0,
  JSON.stringify(exQ)
)
const reimpQtd = await rpc('trecho_salvar_quantidades', {
  _trecho_id: tr.id,
  _dados: { modo: 'analitico', servicos: [svTr.id], segmentos: segs(400, 900) }
})
lc = await local()
check(
  'depois de excluir, a reimportação grava a versão 1 e o local volta a 650',
  !!reimpQtd.versao_id && Number(lc.quantidade) === 650,
  JSON.stringify({ reimpQtd, lc })
)
// supressão no orçamento abaixo do trecho → "do trecho" indisponível, o local volta para manual
await q('item_orcamentario', (t) =>
  t.update({ quantidade: 1000 }).eq('obra_id', obraTr.id).eq('codigo', '01.01').select()
)
lc = await local()
const disp = await rpc('trecho_servico_disponivel', { _trecho_id: tr.id, _item_id: svTr.id })
check(
  'orçamento abaixo do trecho (1.000 < 1.300): o local volta para manual e o trecho fica indisponível',
  lc.qtd_origem === 'manual' && disp === false && Number(lc.quantidade) === 650,
  JSON.stringify({ lc, disp })
)
const relink = await sb
  .from('planejamento_tarefa_local')
  .update({ qtd_origem: 'trecho' })
  .eq('id', lc.id)
check(
  'com o trecho acima do orçamento, "do trecho" é recusado',
  !!relink.error && /indisponível/.test(relink.error.message),
  relink.error?.message?.slice(0, 90)
)

// ── 9b. Eixos sem mapa, áreas e as operações do ApeX sobre os locais (migração 0031) ────────────────────────
{
  // escopo próprio: nomes locais não colidem com as seções anteriores
  // orçamento de volta a 1.500: o template (1.300) volta a caber e "do template" fica disponível
  await q('item_orcamentario', (t) =>
    t.update({ quantidade: 1500 }).eq('obra_id', obraTr.id).eq('codigo', '01.01').select()
  )
  const semComp = await sb
    .from('obra_trecho')
    .insert({ obra_id: obraTr.id, nome: 'Eixo sem comprimento', unidade_espaco_padrao: 'km' })
  check(
    'eixo sem comprimento é recusado',
    !!semComp.error && /comprimento/i.test(semComp.error.message),
    semComp.error?.message?.slice(0, 90)
  )
  const [eixo2] = await q('obra_trecho', (t) =>
    t
      .insert({
        obra_id: obraTr.id,
        nome: 'Acesso',
        unidade_espaco_padrao: 'm',
        comprimento_m: 800
      })
      .select()
  )
  const [area1] = await q('obra_trecho', (t) =>
    t.insert({ obra_id: obraTr.id, nome: 'OAE Córrego', tipo: 'area' }).select()
  )
  check(
    'eixo sem KML e área criados',
    eixo2.tipo === 'eixo' &&
      Number(eixo2.comprimento_m) === 800 &&
      area1.tipo === 'area' &&
      area1.comprimento_m === null,
    JSON.stringify({ eixo2: eixo2.comprimento_m, area1: area1.comprimento_m })
  )

  // gravar locais: upsert por id; "do template" indisponível é ERRO (não degrada mais em silêncio)
  const r1 = await rpc('planejamento_tarefa_locais_salvar', {
    _tarefa_id: tt.id,
    _locais: [{ id: lc.id, trecho_id: tr.id, inicio_m: 500, fim_m: 1500, qtd_origem: 'trecho' }]
  })
  lc = await local()
  check(
    'local volta a "do template" com o mesmo id: 500–1500 = 200 + 450 = 650',
    r1.ids[0] === lc.id && lc.qtd_origem === 'trecho' && Number(lc.quantidade) === 650,
    JSON.stringify({ r1, lc })
  )
  const semTpl = await sb.rpc('planejamento_tarefa_locais_salvar', {
    _tarefa_id: tt.id,
    _locais: [{ id: lc.id, trecho_id: eixo2.id, inicio_m: 0, fim_m: 800, qtd_origem: 'trecho' }]
  })
  check(
    '"do template" num eixo sem template é erro (a quantidade não zera em silêncio)',
    !!semTpl.error && /indisponível/.test(semTpl.error.message),
    semTpl.error?.message?.slice(0, 110)
  )
  check('depois do erro o local continua como estava', Number((await local()).quantidade) === 650)
  const foraEixo = await sb.rpc('planejamento_tarefa_locais_salvar', {
    _tarefa_id: tt.id,
    _locais: [{ id: lc.id, trecho_id: tr.id, inicio_m: 500, fim_m: 2500, qtd_origem: 'trecho' }]
  })
  check(
    'local além do fim do eixo é recusado',
    !!foraEixo.error && /fora do trecho/.test(foraEixo.error.message),
    foraEixo.error?.message?.slice(0, 110)
  )

  // encurtar o eixo: recusado abaixo do que está em uso (o template vai até 2.000 m)
  const encEixo = await sb.from('obra_trecho').update({ comprimento_m: 1900 }).eq('id', tr.id)
  check(
    'encurtar o eixo abaixo das quantidades por estaca é recusado',
    !!encEixo.error && /quantidades por estaca/.test(encEixo.error.message),
    encEixo.error?.message?.slice(0, 120)
  )
  const t2 = await rpc('planejamento_tarefa_criar', {
    _planejamento_id: planTr.id,
    _campos: { item_orcamentario_id: svTr.id, nome_custom: 'Base acesso' },
    _locais: [
      { trecho_id: eixo2.id, inicio_m: 0, fim_m: 800, quantidade: 150, qtd_origem: 'manual' }
    ]
  })
  check(
    'planejamento_tarefa_criar: tarefa + local numa transação',
    typeof t2 === 'string' &&
      Number(
        (await q('planejamento_tarefa', (t) => t.select('quantidade_alocada').eq('id', t2)))[0]
          .quantidade_alocada
      ) === 150
  )
  const encLocal = await sb.from('obra_trecho').update({ comprimento_m: 500 }).eq('id', eixo2.id)
  check(
    'encurtar o eixo abaixo de um local de tarefa é recusado',
    !!encLocal.error && /locais de tarefa/.test(encLocal.error.message),
    encLocal.error?.message?.slice(0, 120)
  )
  await q('obra_trecho', (t) => t.update({ comprimento_m: 900 }).eq('id', eixo2.id).select())
  check(
    'alongar o eixo é aceito',
    Number(
      (await q('obra_trecho', (t) => t.select('comprimento_m').eq('id', eixo2.id)))[0].comprimento_m
    ) === 900
  )
  await q('planejamento_dependencia', (t) =>
    t
      .insert({
        planejamento_id: planTr.id,
        predecessora_id: tt.id,
        sucessora_id: t2,
        tipo: 'FS',
        atraso_min: 0,
        dias_uteis: true
      })
      .select()
  )

  // dividir por estaca: 500–1500 "do template" cortado em 1.000 → 200 e 450
  const fora = await sb.rpc('planejamento_tarefa_dividir_estaca', {
    _tarefa_id: tt.id,
    _trecho_id: tr.id,
    _estaca_m: 100
  })
  check(
    'dividir fora da faixa da tarefa é recusado',
    !!fora.error && /fora da faixa/.test(fora.error.message),
    fora.error?.message?.slice(0, 100)
  )
  const clone = await rpc('planejamento_tarefa_dividir_estaca', {
    _tarefa_id: tt.id,
    _trecho_id: tr.id,
    _estaca_m: 1000
  })
  const locTt = await q('planejamento_tarefa_local', (t) =>
    t.select('inicio_m, fim_m, quantidade, qtd_origem').eq('tarefa_id', tt.id)
  )
  const locCl = await q('planejamento_tarefa_local', (t) =>
    t.select('inicio_m, fim_m, quantidade, qtd_origem').eq('tarefa_id', clone)
  )
  const [ttRow] = await q('planejamento_tarefa', (t) => t.select('ordem').eq('id', tt.id))
  const [clRow] = await q('planejamento_tarefa', (t) =>
    t.select('ordem, prioridade').eq('id', clone)
  )
  const depsCl = await q('planejamento_dependencia', (t) =>
    t.select('sucessora_id').eq('predecessora_id', clone)
  )
  check(
    'dividir por estaca: 500–1000 = 200 fica; 1000–1500 = 450 vai para a cópia logo abaixo, com a dependência clonada',
    locTt.length === 1 &&
      Number(locTt[0].inicio_m) === 500 &&
      Number(locTt[0].fim_m) === 1000 &&
      Number(locTt[0].quantidade) === 200 &&
      locTt[0].qtd_origem === 'trecho' &&
      locCl.length === 1 &&
      Number(locCl[0].inicio_m) === 1000 &&
      Number(locCl[0].fim_m) === 1500 &&
      Number(locCl[0].quantidade) === 450 &&
      locCl[0].qtd_origem === 'trecho' &&
      clRow.ordem === ttRow.ordem + 1 &&
      depsCl.some((d) => d.sucessora_id === t2),
    JSON.stringify({ locTt, locCl, ttRow, clRow, depsCl })
  )

  // dividir por quantidade: só locais manuais, mesmas estacas
  const [locT2] = await q('planejamento_tarefa_local', (t) => t.select('id').eq('tarefa_id', t2))
  const tplQtd = await sb.rpc('planejamento_tarefa_dividir_quantidade', {
    _tarefa_id: clone,
    _partes: [
      {
        local_id: locCl[0]
          ? (await q('planejamento_tarefa_local', (t) => t.select('id').eq('tarefa_id', clone)))[0]
              .id
          : null,
        quantidade: 100
      }
    ]
  })
  check(
    'local "do template" não se divide por quantidade',
    !!tplQtd.error && /por estaca/.test(tplQtd.error.message),
    tplQtd.error?.message?.slice(0, 90)
  )
  const t2b = await rpc('planejamento_tarefa_dividir_quantidade', {
    _tarefa_id: t2,
    _partes: [{ local_id: locT2.id, quantidade: 50 }]
  })
  const q2 = Number(
    (await q('planejamento_tarefa', (t) => t.select('quantidade_alocada').eq('id', t2)))[0]
      .quantidade_alocada
  )
  const q2b = Number(
    (await q('planejamento_tarefa', (t) => t.select('quantidade_alocada').eq('id', t2b)))[0]
      .quantidade_alocada
  )
  check(
    'dividir por quantidade: 150 → 100 + 50 nas mesmas estacas',
    q2 === 100 && q2b === 50,
    `${q2} / ${q2b}`
  )

  // combinar: as duas metades voltam a ser uma tarefa 500–1500 "do template"
  const difer = await sb.rpc('planejamento_tarefas_combinar', { _ids: [tt.id, t2] })
  check(
    'combinar tarefas em trechos diferentes é recusado',
    !!difer.error && /mesmos trechos/.test(difer.error.message),
    difer.error?.message?.slice(0, 80)
  )
  const kept = await rpc('planejamento_tarefas_combinar', { _ids: [tt.id, clone] })
  const locK = await q('planejamento_tarefa_local', (t) =>
    t.select('inicio_m, fim_m, quantidade, qtd_origem').eq('tarefa_id', kept)
  )
  const cloneResta = await q('planejamento_tarefa', (t) => t.select('id').eq('id', clone))
  check(
    'combinar: fica a primeira, faixa 500–1500 fundida "do template" = 650, a absorvida some',
    kept === tt.id &&
      locK.length === 1 &&
      Number(locK[0].inicio_m) === 500 &&
      Number(locK[0].fim_m) === 1500 &&
      Number(locK[0].quantidade) === 650 &&
      locK[0].qtd_origem === 'trecho' &&
      cloneResta.length === 0,
    JSON.stringify({ kept, locK })
  )

  // dividir em partes (0100): várias partes de uma vez, cada uma com quantidade e início; a original fica com o resto
  const tplPartes = await sb.rpc('planejamento_tarefa_dividir_partes', {
    _tarefa_id: tt.id,
    _partes: [{ quantidade: 10 }]
  })
  check(
    'dividir em partes: local "do template" é recusado',
    !!tplPartes.error && /por estaca/.test(tplPartes.error.message),
    tplPartes.error?.message?.slice(0, 90)
  )
  const tudoPartes = await sb.rpc('planejamento_tarefa_dividir_partes', {
    _tarefa_id: t2,
    _partes: [{ quantidade: 60 }, { quantidade: 40 }]
  })
  check(
    'dividir em partes: a original precisa ficar com alguma quantidade',
    !!tudoPartes.error && /ficar com alguma/.test(tudoPartes.error.message),
    tudoPartes.error?.message?.slice(0, 90)
  )
  const partes = await rpc('planejamento_tarefa_dividir_partes', {
    _tarefa_id: t2,
    _partes: [{ quantidade: 30, inicio_em: '2026-03-02' }, { quantidade: 20 }],
    _inicio_em: null,
    _em_sequencia: true
  })
  const rowsP = await q('planejamento_tarefa', (t) =>
    t
      .select('id, nome_custom, ordem, asap, inicio_em, quantidade_alocada')
      .in('id', [t2, ...partes])
  )
  const deP = (id) => rowsP.find((r) => r.id === id) ?? {}
  const locP = await q('planejamento_tarefa_local', (t) =>
    t
      .select('tarefa_id, trecho_id, inicio_m, fim_m, quantidade, qtd_origem')
      .in('tarefa_id', partes)
  )
  const depP = await q('planejamento_dependencia', (t) =>
    t.select('predecessora_id, sucessora_id, tipo').in('sucessora_id', partes)
  )
  check(
    'dividir em partes: 100 → fica 50; "Base acesso 3" = 30 fixa em 02/03; "Base acesso 4" = 20 depois da 3 (o 2 já existe); mesmas estacas, logo abaixo',
    partes.length === 2 &&
      Number(deP(t2).quantidade_alocada) === 50 &&
      Number(deP(partes[0]).quantidade_alocada) === 30 &&
      Number(deP(partes[1]).quantidade_alocada) === 20 &&
      deP(partes[0]).nome_custom === 'Base acesso 3' &&
      deP(partes[1]).nome_custom === 'Base acesso 4' &&
      deP(partes[0]).asap === false &&
      String(deP(partes[0]).inicio_em).startsWith('2026-03-02') &&
      deP(partes[1]).asap === true &&
      deP(partes[0]).ordem === deP(t2).ordem + 1 &&
      deP(partes[1]).ordem === deP(t2).ordem + 2 &&
      locP.length === 2 &&
      locP.every(
        (l) =>
          l.trecho_id === eixo2.id &&
          Number(l.inicio_m) === 0 &&
          Number(l.fim_m) === 800 &&
          l.qtd_origem === 'manual'
      ) &&
      depP.some(
        (d) => d.predecessora_id === partes[0] && d.sucessora_id === partes[1] && d.tipo === 'FS'
      ) &&
      !depP.some((d) => d.predecessora_id === t2) &&
      depP.some((d) => d.predecessora_id === tt.id && d.sucessora_id === partes[0]),
    JSON.stringify({ partes, rowsP, locP, depP })
  )
  const voltaP = await rpc('planejamento_tarefas_combinar', { _ids: [t2, ...partes] })
  const locVolta = await q('planejamento_tarefa_local', (t) =>
    t.select('quantidade').eq('tarefa_id', t2)
  )
  check(
    'combinar as partes devolve a tarefa inteira (100 no mesmo local)',
    voltaP === t2 && locVolta.length === 1 && Number(locVolta[0].quantidade) === 100,
    JSON.stringify({ voltaP, locVolta })
  )
  const semLoc = await rpc('planejamento_tarefa_criar', {
    _planejamento_id: planTr.id,
    _campos: { item_orcamentario_id: svTr.id, quantidade: 60 }
  })
  const pSem = await rpc('planejamento_tarefa_dividir_partes', {
    _tarefa_id: semLoc,
    _partes: [{ quantidade: 20 }, { quantidade: 20 }],
    _em_sequencia: false
  })
  const rSem = await q('planejamento_tarefa', (t) =>
    t.select('id, quantidade_alocada').in('id', [semLoc, ...pSem])
  )
  const depSem = await q('planejamento_dependencia', (t) =>
    t.select('predecessora_id').in('sucessora_id', pSem)
  )
  check(
    'dividir em partes sem locais e junto com a tarefa: 60 → 20 + 20 + 20, sem ligação entre elas',
    pSem.length === 2 &&
      rSem.length === 3 &&
      rSem.every((r) => Number(r.quantidade_alocada) === 20) &&
      depSem.length === 0,
    JSON.stringify({ rSem, depSem })
  )
  const keptSem = await rpc('planejamento_tarefas_combinar', { _ids: [semLoc, ...pSem] })
  const [qSem] = await q('planejamento_tarefa', (t) =>
    t.select('quantidade_alocada').eq('id', keptSem)
  )
  check(
    'combinar tarefas sem locais soma a quantidade (a das absorvidas não vira saldo)',
    keptSem === semLoc && Number(qSem?.quantidade_alocada) === 60,
    JSON.stringify({ keptSem, qSem })
  )
  await q('planejamento_tarefa', (t) => t.delete().eq('id', semLoc).select('id'))

  // criar das quantidades: o que ainda não está coberto (0–500 e 1500–2000), em janelas de 1 km
  const criadas = await rpc('planejamento_tarefas_criar_das_quantidades', {
    _planejamento_id: planTr.id,
    _parent_id: null,
    _trechos: [tr.id],
    _itens: [svTr.id],
    _opcoes: { modo: 'janela', janela_m: 1000 }
  })
  const locNovas = await q('planejamento_tarefa_local', (t) =>
    t
      .select('tarefa_id, inicio_m, fim_m, quantidade, qtd_origem')
      .in('tarefa_id', criadas)
      .order('inicio_m')
  )
  check(
    'criar das quantidades (janela 1 km): 0–500 = 200 e 1500–2000 = 450, "do template"',
    criadas.length === 2 &&
      locNovas.length === 2 &&
      Number(locNovas[0].inicio_m) === 0 &&
      Number(locNovas[0].fim_m) === 500 &&
      Number(locNovas[0].quantidade) === 200 &&
      Number(locNovas[1].inicio_m) === 1500 &&
      Number(locNovas[1].fim_m) === 2000 &&
      Number(locNovas[1].quantidade) === 450 &&
      locNovas.every((l) => l.qtd_origem === 'trecho'),
    JSON.stringify({ criadas, locNovas })
  )
  const denovo = await rpc('planejamento_tarefas_criar_das_quantidades', {
    _planejamento_id: planTr.id,
    _parent_id: null,
    _trechos: [tr.id],
    _itens: [svTr.id],
    _opcoes: {}
  })
  check(
    'criar das quantidades de novo não cria nada (tudo coberto)',
    denovo.length === 0,
    JSON.stringify(denovo)
  )

  // renomear automaticamente: "Base Eixo principal 1/2/3" em ordem de estaca
  const nRen = await rpc('planejamento_tarefas_renomear_auto', { _planejamento_id: planTr.id })
  const nomes = await q('planejamento_tarefa', (t) =>
    t.select('id, nome_custom').in('id', [tt.id, ...criadas])
  )
  const nomeDe = (id) => nomes.find((x) => x.id === id)?.nome_custom
  const [tarefa0, tarefa1] =
    Number(locNovas[0].inicio_m) === 0
      ? [locNovas[0].tarefa_id, locNovas[1].tarefa_id]
      : [locNovas[1].tarefa_id, locNovas[0].tarefa_id]
  check(
    'renomear: 0–500 → "Base Eixo principal 1", 500–1500 → 2, 1500–2000 → 3',
    nRen >= 2 &&
      nomeDe(tarefa0) === 'Base Eixo principal 1' &&
      nomeDe(tt.id) === 'Base Eixo principal 2' &&
      nomeDe(tarefa1) === 'Base Eixo principal 3',
    JSON.stringify({ nRen, nomes })
  )

  // mudar de trecho: cabe → mesmas estacas (sem template → manual com aviso); para área → um local sem estacas
  const mud = await rpc('planejamento_tarefa_mudar_trecho', {
    _tarefa_id: tarefa0,
    _trecho_id: eixo2.id
  })
  const [locMud] = await q('planejamento_tarefa_local', (t) =>
    t.select('trecho_id, inicio_m, fim_m, quantidade, qtd_origem').eq('tarefa_id', tarefa0)
  )
  check(
    'mudar para eixo de 900 m: faixa 0–500 mantida, vira manual (200) com aviso',
    locMud.trecho_id === eixo2.id &&
      Number(locMud.inicio_m) === 0 &&
      Number(locMud.fim_m) === 500 &&
      Number(locMud.quantidade) === 200 &&
      locMud.qtd_origem === 'manual' &&
      mud.avisos.length === 1,
    JSON.stringify({ mud, locMud })
  )
  await rpc('planejamento_tarefa_mudar_trecho', { _tarefa_id: tarefa0, _trecho_id: area1.id })
  const [locArea] = await q('planejamento_tarefa_local', (t) =>
    t.select('trecho_id, inicio_m, fim_m, quantidade').eq('tarefa_id', tarefa0)
  )
  check(
    'mudar para área: um local sem estacas com a quantidade',
    locArea.trecho_id === area1.id &&
      locArea.inicio_m === null &&
      Number(locArea.quantidade) === 200,
    JSON.stringify(locArea)
  )
  const rArea = await calcular(planTr.id)
  const wpArea = (
    await q('planejamento_tarefa_wp', (t) =>
      t.select('trecho_id, inicio_m, fim_m, quantidade').eq('tarefa_id', tarefa0)
    )
  )[0]
  check(
    'cálculo com tarefa em área: work place da área gravado sem estacas',
    rArea.tarefas.has(tarefa0) &&
      wpArea?.trecho_id === area1.id &&
      wpArea.inicio_m === null &&
      Number(wpArea.quantidade) === 200,
    JSON.stringify(wpArea)
  )

  // produção lançada com local e faixa (controle por estaca)
  const prodFora = await sb.from('acompanhamento_producao').insert({
    obra_id: obraTr.id,
    data: iso(ontem),
    item_orcamentario_id: svTr.id,
    quantidade: 10,
    trecho_id: tr.id,
    posicao_inicio_m: 1800,
    posicao_fim_m: 2500
  })
  check(
    'produção com faixa fora do eixo é recusada',
    !!prodFora.error && /fora do trecho/.test(prodFora.error.message),
    prodFora.error?.message?.slice(0, 80)
  )
  const [prodOk] = await q('acompanhamento_producao', (t) =>
    t
      .insert({
        obra_id: obraTr.id,
        data: iso(ontem),
        item_orcamentario_id: svTr.id,
        quantidade: 10,
        trecho_id: tr.id,
        posicao_inicio_m: 700,
        posicao_fim_m: 600
      })
      .select()
  )
  check(
    'produção com local e faixa (invertida é normalizada)',
    Number(prodOk.posicao_inicio_m) === 600 && Number(prodOk.posicao_fim_m) === 700,
    JSON.stringify([prodOk.posicao_inicio_m, prodOk.posicao_fim_m])
  )
}

// ── 10. Parametrização dos serviços, viagens e o app de campo (migração 0034) ──────────────────────────────────
const obraCampo = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra campo ${STAMP}`,
  codigo: `CP-${STAMP}`
})
{
  await rpc('importar_recursos', {
    _obra_id: obraCampo.id,
    _linhas: [
      { row: 2, grupo: 'MO', codigo: 'MO-01', nome: 'Servente', unidade: 'h', preco: 12.5 },
      {
        row: 3,
        grupo: 'MVE',
        codigo: 'EQ-01',
        nome: 'Caminhão basculante',
        unidade: 'h',
        preco: 120
      },
      {
        row: 4,
        grupo: 'MATERIAL',
        codigo: 'MT-01',
        nome: 'Brita graduada',
        unidade: 'm³',
        preco: 85
      },
      {
        row: 5,
        grupo: 'MATERIAL',
        codigo: 'MT-02',
        nome: 'Solo de jazida',
        unidade: 'm³',
        preco: 10
      }
    ],
    _opcoes: {}
  })
  const compCp = await rpc('importar_composicoes', {
    _obra_id: obraCampo.id,
    _composicoes: [
      { row: 2, codigo: '01', nome: 'TERRAPLENAGEM E PAVIMENTO' },
      {
        row: 3,
        codigo: '01.01',
        nome: 'Base',
        unidade: 'm³',
        producao_qtde: 100,
        itens: [
          { row: 2, grupo: 'MO', recurso_ref: 'MO-01', quantidade: 2, horas_dia: 8 },
          { row: 3, grupo: 'MATERIAL', recurso_ref: 'MT-01', consumo_material_por_unid: 1.2 }
        ]
      },
      {
        row: 4,
        codigo: '01.02',
        nome: 'Aterro',
        unidade: 'm³',
        producao_qtde: 400,
        itens: [
          { row: 2, grupo: 'EQUIPAMENTO', recurso_ref: 'EQ-01', quantidade: 3, horas_dia: 8 },
          { row: 3, grupo: 'MATERIAL', recurso_ref: 'MT-02', consumo_material_por_unid: 1 }
        ]
      }
    ],
    _opcoes: { modo_existente: 'erro' }
  })
  await fn('import-orcamento', {
    obra_id: obraCampo.id,
    itens: [
      { row: 2, codigo: '01', descricao: 'TERRAPLENAGEM E PAVIMENTO' },
      {
        row: 3,
        codigo: '01.01',
        descricao: 'Base',
        unidade: 'm³',
        quantidade: 1000,
        venda_unitaria: 150
      },
      {
        row: 4,
        codigo: '01.02',
        descricao: 'Aterro',
        unidade: 'm³',
        quantidade: 5000,
        venda_unitaria: 30
      }
    ],
    alocacoes: [
      {
        row: 3,
        codigo: '01.01',
        criterio: 'percentual',
        compoe: true,
        destinos: [{ servico: 'Base', valor: 100 }]
      },
      {
        row: 4,
        codigo: '01.02',
        criterio: 'percentual',
        compoe: true,
        destinos: [{ servico: 'Aterro', valor: 100 }]
      }
    ],
    opcoes: {}
  })
  const itensCp = await q('item_orcamentario', (t) =>
    t
      .select('id, descricao, servico_id')
      .eq('obra_id', obraCampo.id)
      .eq('tipo', 'servico_grupo')
      .order('ordem')
  )
  const svBase = itensCp.find((i) => /Base/.test(i.descricao))
  const svAterro = itensCp.find((i) => /Aterro/.test(i.descricao))
  for (const [sv, r] of [
    [svBase, 0],
    [svAterro, 1]
  ])
    if (!sv.servico_id)
      await q('item_orcamentario', (t) =>
        t.update({ servico_id: compCp.resultados[r].servico_id }).eq('id', sv.id).select()
      )
  const recsCp = await q('recurso', (t) => t.select('id, codigo').eq('obra_id', obraCampo.id))
  const recId = (c) => recsCp.find((r) => r.codigo === c).id

  // parametrização
  const parErr = await sb.from('servico_parametro').insert({
    item_orcamentario_id: svBase.id,
    obra_id: obraCampo.id,
    controla_material: true,
    material_recurso_id: recId('EQ-01')
  })
  check(
    'parametrizar material com recurso que não é material é recusado',
    !!parErr.error && /não é um material/.test(parErr.error.message),
    parErr.error?.message
  )
  await q('servico_parametro', (t) =>
    t
      .insert(
        [
          {
            item_orcamentario_id: svBase.id,
            obra_id: obraCampo.id,
            controla_material: true,
            material_recurso_id: recId('MT-01'),
            exige_local: true,
            habilita_obs: false
          },
          {
            item_orcamentario_id: svAterro.id,
            obra_id: obraCampo.id,
            modo_lancamento: 'viagens',
            controla_material: true,
            material_recurso_id: recId('MT-02')
          }
        ],
        { defaultToNull: false }
      )
      .select()
  )
  const [parBase] = await q('servico_parametro', (t) =>
    t.select('material_unidade').eq('item_orcamentario_id', svBase.id)
  )
  check(
    'unidade do material vem do recurso',
    parBase.material_unidade === 'm³',
    parBase.material_unidade
  )

  // locais, origens/destinos, rota e frota
  const [pista] = await q('obra_trecho', (t) =>
    t
      .insert({
        obra_id: obraCampo.id,
        nome: 'Pista',
        unidade_espaco_padrao: 'm',
        comprimento_m: 3000
      })
      .select()
  )
  const [jazida, destPista] = await q('transporte_local', (t) =>
    t
      .insert([
        { obra_id: obraCampo.id, nome: 'Jazida Norte', tipo: 'jazida' },
        { obra_id: obraCampo.id, nome: 'Pista', tipo: 'pista', trecho_id: pista.id }
      ])
      .select()
      .order('nome')
  )
  await q('transporte_rota', (t) =>
    t
      .insert({
        obra_id: obraCampo.id,
        origem_id: jazida.id,
        destino_id: destPista.id,
        dmt_km: 4.2
      })
      .select()
  )
  const [cam] = await q('frota_veiculo', (t) =>
    t
      .insert({
        empresa_id: empresa.id,
        prefixo: `CB-${STAMP}`,
        placa: 'ABC1D23',
        tipo: 'basculante',
        capacidade_m3: 12
      })
      .select()
  )
  check('frota da empresa cadastrada', !!cam.id)

  // regras do lançamento manual
  const manualAterro = await sb.from('acompanhamento_producao').insert({
    obra_id: obraCampo.id,
    data: iso(ontem),
    item_orcamentario_id: svAterro.id,
    quantidade: 10
  })
  check(
    'serviço de viagens recusa lançamento manual',
    !!manualAterro.error && /alimentado por viagens/.test(manualAterro.error.message),
    manualAterro.error?.message
  )
  const semLocal = await sb.from('acompanhamento_producao').insert({
    obra_id: obraCampo.id,
    data: iso(ontem),
    item_orcamentario_id: svBase.id,
    quantidade: 10
  })
  check(
    'serviço com local obrigatório recusa lançamento sem local',
    !!semLocal.error && /local/.test(semLocal.error.message),
    semLocal.error?.message
  )
  const [pBase] = await q('acompanhamento_producao', (t) =>
    t
      .insert({
        obra_id: obraCampo.id,
        data: iso(ontem),
        item_orcamentario_id: svBase.id,
        quantidade: 10,
        trecho_id: pista.id,
        posicao_inicio_m: 0,
        posicao_fim_m: 100,
        obs: 'não fica'
      })
      .select()
  )
  check('observação desabilitada não é gravada', pBase.obs === null)
  const forjado = await sb.from('acompanhamento_producao').insert({
    obra_id: obraCampo.id,
    data: iso(ontem),
    item_orcamentario_id: svBase.id,
    quantidade: 1,
    origem: 'viagens',
    trecho_id: pista.id,
    posicao_inicio_m: 0,
    posicao_fim_m: 1
  })
  check('produção "viagens" não é gravada à mão', !!forjado.error, forjado.error?.message)

  // viagens → produção do dia (Σ das viagens, faixa das estacas de descarga)
  const uuid = () => crypto.randomUUID()
  const fichaId = uuid()
  const vg = [uuid(), uuid(), uuid()]
  const viagemDe = (id, estaca) => ({
    id,
    item_orcamentario_id: svAterro.id,
    origem_id: jazida.id,
    destino_id: destPista.id,
    quantidade: 12,
    estaca_descarga_m: estaca,
    hora_carga: '07:30'
  })
  const ficha = (viagens, data = iso(ontem)) => ({
    id: fichaId,
    obra_id: obraCampo.id,
    data,
    veiculo_id: cam.id,
    motorista: 'Zé',
    viagens
  })
  await rpc('campo_sync_ficha', {
    _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800), viagemDe(vg[2], 1200)])
  })
  await rpc('campo_sync_ficha', {
    _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800), viagemDe(vg[2], 1200)])
  })
  const prodViagens = async () =>
    q('acompanhamento_producao', (t) =>
      t
        .select('id, data, quantidade, trecho_id, posicao_inicio_m, posicao_fim_m, obs, origem')
        .eq('obra_id', obraCampo.id)
        .eq('origem', 'viagens')
    )
  let pv = await prodViagens()
  const nViagens = await q('viagem', (t) => t.select('id, dmt_km').eq('ficha_id', fichaId))
  check(
    'ficha reenviada não duplica (3 viagens, DMT da rota)',
    nViagens.length === 3 && nViagens.every((v) => Number(v.dmt_km) === 4.2),
    JSON.stringify(nViagens.map((v) => v.dmt_km))
  )
  check(
    'produção do dia = Σ viagens (36 m³) na pista, faixa 500–1200',
    pv.length === 1 &&
      Number(pv[0].quantidade) === 36 &&
      pv[0].trecho_id === pista.id &&
      Number(pv[0].posicao_inicio_m) === 500 &&
      Number(pv[0].posicao_fim_m) === 1200 &&
      pv[0].obs === '3 viagens',
    JSON.stringify(pv)
  )
  const matV = await q('acompanhamento_producao_material', (t) =>
    t.select('recurso_id, quantidade, unidade').eq('producao_id', pv[0].id)
  )
  check(
    'material das viagens = quantidade (mesma unidade)',
    matV.length === 1 && matV[0].recurso_id === recId('MT-02') && Number(matV[0].quantidade) === 36,
    JSON.stringify(matV)
  )
  await rpc('campo_sync_ficha', { _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)]) })
  pv = await prodViagens()
  check(
    'viagem removida recompõe (24 m³, faixa 500–800)',
    pv.length === 1 && Number(pv[0].quantidade) === 24 && Number(pv[0].posicao_fim_m) === 800,
    JSON.stringify(pv)
  )
  await rpc('campo_sync_ficha', {
    _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)], iso(hoje))
  })
  pv = await prodViagens()
  check(
    'mudar a data da ficha move a produção',
    pv.length === 1 && pv[0].data === iso(hoje),
    JSON.stringify(pv.map((p) => p.data))
  )
  const vgQtdManual = await sb
    .from('acompanhamento_producao')
    .update({ quantidade: 99 })
    .eq('id', pv[0].id)
  check(
    'produção das viagens não aceita quantidade à mão',
    !!vgQtdManual.error,
    vgQtdManual.error?.message
  )
  // migração 0059: o app reenvia a versão em que se baseou; se o web mudou a ficha depois, o reenvio é recusado
  const v1 = (
    await rpc('campo_sync_ficha', {
      _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)], iso(hoje))
    })
  ).versao
  const v2 = (
    await rpc('campo_sync_ficha', {
      _ficha: {
        ...ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800), viagemDe(vg[2], 900)], iso(hoje)),
        origem: 'web',
        versao: v1
      }
    })
  ).versao
  const velho = await sb.rpc('campo_sync_ficha', {
    _ficha: { ...ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)], iso(hoje)), versao: v1 }
  })
  const aposConflito = await q('viagem', (t) => t.select('id').eq('ficha_id', fichaId))
  check(
    'reenvio com versão velha é recusado e não apaga a viagem do web',
    !!v1 && !!v2 && !!velho.error && aposConflito.length === 3,
    velho.error?.message?.slice(0, 70)
  )
  await rpc('campo_sync_ficha', {
    _ficha: { ...ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)], iso(hoje)), versao: v2 }
  })

  // apontador: só o app de campo, só nas obras liberadas
  const apEmail = `apontador-${STAMP}@e2e.local`
  const apSenha = `Campo-${STAMP}-123`
  const ap = await fn('create-usuario', {
    email: apEmail,
    nome: 'Apontador E2E',
    role: 'apontador',
    empresa_id: empresa.id,
    password: apSenha
  })
  check(
    'create-usuario apontador',
    ap.role === 'apontador' && !ap.engenheiro_id,
    JSON.stringify({ role: ap.role })
  )
  const { createClient } = await import('@supabase/supabase-js')
  const sbAp = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: apLoginErr } = await sbAp.auth.signInWithPassword({
    email: apEmail,
    password: apSenha
  })
  check('apontador faz login', !apLoginErr, apLoginErr?.message)
  const obrasAntes = await sbAp.rpc('campo_obras')
  const catNegado = await sbAp.rpc('campo_catalogo', { _obra_id: obraCampo.id })
  check(
    'apontador sem obra liberada não vê obras nem catálogo',
    obrasAntes.data?.length === 0 && !!catNegado.error,
    catNegado.error?.message
  )
  await fn('grant-obra-permissao', { obra_id: obraCampo.id, user_id: ap.id })
  const obrasDepois = await sbAp.rpc('campo_obras')
  const cat = (await sbAp.rpc('campo_catalogo', { _obra_id: obraCampo.id })).data
  const catBase = cat?.servicos?.find((s) => s.id === svBase.id)
  const catAterro = cat?.servicos?.find((s) => s.id === svAterro.id)
  check(
    'catálogo do campo: serviços parametrizados, local, frota, origens e rota',
    obrasDepois.data?.length === 1 &&
      catBase?.controla_material &&
      catBase?.material?.nome === 'Brita graduada' &&
      !catBase?.habilita_obs &&
      catBase?.exige_local &&
      catAterro?.modo_lancamento === 'viagens' &&
      cat.locais.length === 1 &&
      cat.veiculos.some((v) => v.id === cam.id) &&
      cat.origens_destinos.length === 2 &&
      cat.rotas.length === 1 &&
      typeof cat.versao === 'string',
    JSON.stringify({ servicos: cat?.servicos?.length, versao: cat?.versao })
  )
  const apItens = await sbAp.from('item_orcamentario').select('id').eq('obra_id', obraCampo.id)
  check('apontador não lê o orçamento', (apItens.data ?? []).length === 0)
  const regBase = (u, extra = {}) => ({
    app_uuid: u,
    obra_id: obraCampo.id,
    data: iso(ontem),
    item_orcamentario_id: svBase.id,
    quantidade: 10,
    trecho_id: pista.id,
    posicao_inicio_m: 1000,
    posicao_fim_m: 1100,
    ...extra
  })
  const u1 = uuid()
  const s1 = (
    await sbAp.rpc('campo_sync_producao', {
      _registros: [
        regBase(u1),
        regBase(uuid(), { item_orcamentario_id: svAterro.id, material_qtd: 1 }),
        regBase(uuid(), { material_qtd: 11 })
      ]
    })
  ).data
  check(
    'sync do campo: sem material recusado, serviço de viagens recusado, válido aceito',
    s1?.aceitos?.length === 1 &&
      s1?.rejeitados?.length === 2 &&
      /material/.test(s1.rejeitados[0].motivo) &&
      /viagens/.test(s1.rejeitados[1].motivo),
    JSON.stringify(s1)
  )
  const okUuid = s1?.aceitos?.[0]
  await sbAp.rpc('campo_sync_producao', { _registros: [regBase(okUuid, { material_qtd: 13 })] })
  const campoRows = await q('acompanhamento_producao', (t) =>
    t.select('id, origem, criado_por').eq('app_uuid', okUuid)
  )
  check(
    'reenvio do campo não duplica (upsert por app_uuid)',
    campoRows.length === 1 && campoRows[0].origem === 'campo' && campoRows[0].criado_por === ap.id,
    JSON.stringify(campoRows)
  )
  const [consumo] = await q('vw_servico_consumo_material', (t) =>
    t
      .select('media_por_unidade, material_total, producao_total, lancamentos')
      .eq('item_orcamentario_id', svBase.id)
  )
  check(
    'média de material por unidade (13 m³ ÷ 10 m³ = 1,3)',
    Number(consumo?.media_por_unidade) === 1.3 && Number(consumo?.lancamentos) === 1,
    JSON.stringify(consumo)
  )
  // 0127: material igual à quantidade do serviço (o serviço medido na unidade do material). Ninguém digita: o banco
  // grava o material com a quantidade do lançamento, na criação e na correção; a marca desliga o "obrigatório"
  {
    await q('servico_parametro', (t) =>
      t
        .update({ material_pela_quantidade: true, material_obrigatorio: true })
        .eq('item_orcamentario_id', svBase.id)
        .select()
    )
    const [parIgual] = await q('servico_parametro', (t) =>
      t
        .select('material_obrigatorio, material_pela_quantidade')
        .eq('item_orcamentario_id', svBase.id)
    )
    const catIgual = (
      await sbAp.rpc('campo_catalogo', { _obra_id: obraCampo.id })
    ).data?.servicos?.find((x) => x.id === svBase.id)
    const uIgual = uuid()
    const envioIgual = (
      await sbAp.rpc('campo_sync_producao', { _registros: [regBase(uIgual, { quantidade: 7 })] })
    ).data
    const materialDe = async () => {
      const [l] = await q('acompanhamento_producao', (t) => t.select('id').eq('app_uuid', uIgual))
      if (!l) return null
      const m = await q('acompanhamento_producao_material', (t) =>
        t.select('quantidade, recurso_id').eq('producao_id', l.id)
      )
      return m.map((x) => Number(x.quantidade)).join('+')
    }
    const aoCriar = await materialDe()
    // a correção muda a quantidade e ainda manda um material digitado: vale a quantidade do serviço
    await sbAp.rpc('campo_sync_producao', {
      _registros: [regBase(uIgual, { quantidade: 9, material_qtd: 3 })]
    })
    const aoCorrigir = await materialDe()
    check(
      'material igual à quantidade (0127): a marca desliga o obrigatório, o catálogo do app avisa, o lançamento sem material é aceito e o banco grava o material com a quantidade do serviço, também na correção',
      parIgual?.material_pela_quantidade === true &&
        parIgual?.material_obrigatorio === false &&
        catIgual?.material_pela_quantidade === true &&
        envioIgual?.aceitos?.length === 1 &&
        aoCriar === '7' &&
        aoCorrigir === '9',
      JSON.stringify({
        parIgual,
        cat: catIgual?.material_pela_quantidade,
        envioIgual,
        aoCriar,
        aoCorrigir
      })
    )
    // volta ao que era: os testes seguintes contam os lançamentos e o material deste serviço
    await q('acompanhamento_producao', (t) => t.delete().eq('app_uuid', uIgual).select('id'))
    await q('servico_parametro', (t) =>
      t
        .update({ material_pela_quantidade: false, material_obrigatorio: true })
        .eq('item_orcamentario_id', svBase.id)
        .select()
    )
  }
  const apAlteraOutro = await sbAp
    .from('acompanhamento_producao')
    .update({ quantidade: 1 })
    .eq('id', pBase.id)
    .select()
  check('apontador não altera lançamento de outro usuário', (apAlteraOutro.data ?? []).length === 0)
  // foto: upload direto ao bucket + registro idempotente
  const fotoUuid = uuid()
  const chave = `${empresa.id}/${obraCampo.id}/avulsa/${fotoUuid}.jpg`
  const jpg = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9
  ])
  const up = await sbAp.storage
    .from('acompanhamento-fotos')
    .upload(chave, jpg, { contentType: 'image/jpeg' })
  check('apontador sobe a foto na pasta da obra', !up.error, up.error?.message)
  const meta = {
    app_uuid: fotoUuid,
    obra_id: obraCampo.id,
    producao_app_uuid: okUuid,
    storage_key: chave,
    mime: 'image/jpeg',
    size_bytes: jpg.length,
    lat: -15.6,
    lng: -56.1
  }
  const f1 = (await sbAp.rpc('campo_registrar_foto', { _meta: meta })).data
  const f2 = (await sbAp.rpc('campo_registrar_foto', { _meta: meta })).data
  const [fotoRow] = await q('acompanhamento_foto', (t) =>
    t.select('producao_id, item_orcamentario_id').eq('app_uuid', fotoUuid)
  )
  check(
    'foto registrada uma vez, ligada ao lançamento do campo',
    f1?.duplicada === false &&
      f2?.duplicada === true &&
      fotoRow?.producao_id === campoRows[0].id &&
      fotoRow?.item_orcamentario_id === svBase.id,
    JSON.stringify({ f1, f2, fotoRow })
  )
  // migração 0098: a foto com o local e a estaca; o local que sumiu não segura a foto do app (entra sem ele), e a
  // posição que não cabe no local entra vazia; quem grava direto na tabela (MCP, web) é recusado
  const fotoComLocal = async (extra) => {
    const u = uuid()
    await sbAp.rpc('campo_registrar_foto', {
      _meta: {
        app_uuid: u,
        obra_id: obraCampo.id,
        storage_key: `${empresa.id}/${obraCampo.id}/avulsa/${u}.jpg`,
        ...extra
      }
    })
    return (
      await q('acompanhamento_foto', (t) => t.select('id, trecho_id, posicao_m').eq('app_uuid', u))
    )[0]
  }
  const fLocal = await fotoComLocal({ trecho_id: pista.id, posicao_m: 1050 })
  const fSumiu = await fotoComLocal({ trecho_id: uuid(), posicao_m: 1050 })
  const fFora = await fotoComLocal({ trecho_id: pista.id, posicao_m: 9e7 })
  const [fGaleria] = await q('vw_acompanhamento_foto_enriquecida', (t) =>
    t.select('local_nome, local_km, local_unidade').eq('id', fLocal?.id)
  )
  const fDireta = await sb
    .from('acompanhamento_foto')
    .insert({ obra_id: obraCampo.id, storage_key: 'k-direta', trecho_id: pista.id, posicao_m: 9e7 })
  check(
    'foto do app com o local e a estaca; local que sumiu entra sem local; posição fora entra vazia; gravação direta fora do local é recusada; a galeria traz o local',
    fLocal?.trecho_id === pista.id &&
      Number(fLocal?.posicao_m) === 1050 &&
      fSumiu?.trecho_id === null &&
      fSumiu?.posicao_m === null &&
      fFora?.trecho_id === pista.id &&
      fFora?.posicao_m === null &&
      /fora do local/.test(fDireta.error?.message ?? '') &&
      fGaleria?.local_nome === pista.nome &&
      fGaleria?.local_km != null,
    JSON.stringify({ fLocal, fSumiu, fFora, direta: fDireta.error?.message, fGaleria })
  )
  await sbAp.auth.signOut()

  // migração 0086: o empréstimo é um local por eixo, sem estaca nem acesso; a viagem informa a estaca de carga
  const [emp] = await q('transporte_local', (t) =>
    t
      .insert({
        obra_id: obraCampo.id,
        nome: 'Empréstimo',
        tipo: 'caixa_emprestimo',
        trecho_id: pista.id,
        estaca_acesso_m: 900,
        distancia_acesso_km: 0.3
      })
      .select()
  )
  const empSemEixo = await sb
    .from('transporte_local')
    .insert({ obra_id: obraCampo.id, nome: 'Empréstimo solto', tipo: 'caixa_emprestimo' })
  const [pedreira] = await q('transporte_local', (t) =>
    t
      .insert({
        obra_id: obraCampo.id,
        nome: 'Pedreira Sul',
        tipo: 'pedreira',
        trecho_id: pista.id,
        estaca_acesso_m: 2000,
        distancia_acesso_km: 1.5
      })
      .select()
  )
  check(
    'empréstimo sem estaca nem acesso no cadastro e só em eixo; pedreira é local fixo',
    emp.estaca_acesso_m === null &&
      Number(emp.distancia_acesso_km) === 0 &&
      /precisa de um eixo/.test(empSemEixo.error?.message ?? '') &&
      Number(pedreira.estaca_acesso_m) === 2000,
    JSON.stringify({
      emp: [emp.estaca_acesso_m, emp.distancia_acesso_km],
      semEixo: empSemEixo.error?.message,
      pedreira: pedreira.estaca_acesso_m
    })
  )
  const fichaEmp = uuid()
  const vEmp = {
    id: uuid(),
    item_orcamentario_id: svAterro.id,
    origem_id: emp.id,
    destino_id: destPista.id,
    quantidade: 12,
    estaca_descarga_m: 1200
  }
  const fichaComEmp = (viagens) => ({
    id: fichaEmp,
    obra_id: obraCampo.id,
    data: iso(ontem),
    veiculo_id: cam.id,
    motorista: 'Zé',
    viagens
  })
  const empSemEstaca = await sb.rpc('campo_sync_ficha', { _ficha: fichaComEmp([vEmp]) })
  await rpc('campo_sync_ficha', {
    _ficha: fichaComEmp([
      { ...vEmp, estaca_carga_m: 400 },
      {
        id: uuid(),
        item_orcamentario_id: svAterro.id,
        origem_id: pedreira.id,
        destino_id: destPista.id,
        quantidade: 12,
        estaca_descarga_m: 2500
      }
    ])
  })
  const vsEmp = await q('viagem', (t) =>
    t.select('origem_id, estaca_carga_m, dmt_km, dmt_origem').eq('ficha_id', fichaEmp)
  )
  const dEmp = vsEmp.find((v) => v.origem_id === emp.id)
  const dPed = vsEmp.find((v) => v.origem_id === pedreira.id)
  check(
    'viagem do empréstimo pede a estaca de carga e a DMT é só a diferença das estacas (0,8 km); a pedreira soma o acesso (1,5 + 0,5 = 2,0 km)',
    /estaca de carga/.test(empSemEstaca.error?.message ?? '') &&
      Number(dEmp?.estaca_carga_m) === 400 &&
      Number(dEmp?.dmt_km) === 0.8 &&
      dEmp?.dmt_origem === 'geometria' &&
      dPed?.estaca_carga_m === null &&
      Number(dPed?.dmt_km) === 2,
    JSON.stringify({ semEstaca: empSemEstaca.error?.message?.slice(0, 80), vsEmp })
  )
  await q('viagem_ficha', (t) => t.delete().eq('id', fichaEmp).select())
  await q('transporte_local', (t) => t.delete().in('id', [emp.id, pedreira.id]).select())

  // migração 0091: consumo de materiais e combustível do período. A Base pede 1,2 m³ de brita e 0,05 t de CM-30 por m³;
  // o aterro, 0,1 m³ de brita (sem controlar brita: "outros serviços") e o diesel do equipamento (3 × 10 L/h × 8 h ÷
  // 400 m³/dia = 0,6 L/m³). Estoque: depósito de brita em "m3", tanque de CM-30 com densidade e tanque de diesel.
  {
    await rpc('importar_recursos', {
      _obra_id: obraCampo.id,
      _linhas: [
        {
          row: 2,
          grupo: 'COMBUSTIVEL',
          codigo: 'CB-01',
          nome: 'Diesel S10',
          unidade: 'L',
          preco: 6.4
        },
        {
          row: 3,
          grupo: 'MATERIAL',
          codigo: 'MT-03',
          nome: 'Asfalto diluído CM-30',
          unidade: 't',
          preco: 5200
        }
      ],
      _opcoes: {}
    })
    const recs = await q('recurso', (t) => t.select('id, codigo').eq('obra_id', obraCampo.id))
    const rid = (c) => recs.find((r) => r.codigo === c).id
    const svIds = Object.fromEntries(
      (
        await q('item_orcamentario', (t) =>
          t.select('id, servico_id').in('id', [svBase.id, svAterro.id])
        )
      ).map((i) => [i.id, i.servico_id])
    )
    const cpuDe = async (itemId) =>
      (
        await q('cpu', (t) => t.select('id').eq('servico_id', svIds[itemId]).eq('is_vigente', true))
      )[0].id
    const cpuBase = await cpuDe(svBase.id)
    const cpuAterro = await cpuDe(svAterro.id)
    await q('cpu_item', (t) =>
      t
        .update({ consumo_combustivel_lh: 10 })
        .eq('cpu_id', cpuAterro)
        .eq('grupo', 'EQUIPAMENTO')
        .select()
    )
    await q('cpu_item', (t) =>
      t
        .insert([
          {
            cpu_id: cpuAterro,
            grupo: 'COMBUSTIVEL',
            recurso_id: rid('CB-01'),
            quantidade: 0,
            consumo_material_por_unid: null
          },
          {
            cpu_id: cpuAterro,
            grupo: 'MATERIAL',
            recurso_id: rid('MT-01'),
            quantidade: 0,
            consumo_material_por_unid: 0.1
          },
          {
            cpu_id: cpuBase,
            grupo: 'MATERIAL',
            recurso_id: rid('MT-03'),
            quantidade: 0,
            consumo_material_por_unid: 0.05
          }
        ])
        .select()
    )
    // CM-30 lançado no lançamento do campo (a Base não controla CM-30): 1.100 kg e 0,5 m³ (não converte para t)
    await q('acompanhamento_producao_material', (t) =>
      t
        .insert([
          {
            producao_id: campoRows[0].id,
            nome: 'CM-30',
            recurso_id: rid('MT-03'),
            quantidade: 1100,
            unidade: 'kg'
          },
          {
            producao_id: campoRows[0].id,
            nome: 'CM-30',
            recurso_id: rid('MT-03'),
            quantidade: 0.5,
            unidade: 'm³'
          }
        ])
        .select()
    )
    const tanque = (nome, recurso, extra = {}) => ({
      obra_id: obraCampo.id,
      tipo: 'tanque',
      nome,
      recurso_id: recurso,
      unidade: 'x',
      capacidade: 1,
      lat: -16.5,
      lng: -49.2,
      forma: 'retangular',
      dimensoes: { forma: 'retangular', comprimento: 100, largura: 100, altura: 5 },
      tabela: [0, 1000, 2000, 3000, 4000, 5000],
      tabela_versao: 1,
      ...extra
    })
    await q('estoque_ativo', (t) =>
      t
        .insert(
          [
            tanque('Tanque CM-30', rid('MT-03'), { densidade_kg_l: 0.92 }),
            tanque('Tanque diesel', rid('CB-01')),
            {
              obra_id: obraCampo.id,
              tipo: 'deposito',
              nome: 'Pilha de brita',
              recurso_id: rid('MT-01'),
              unidade: 'm3',
              capacidade: 500,
              lat: -16.5,
              lng: -49.2
            }
          ],
          { defaultToNull: false }
        )
        .select()
    )
    const ativos = await q('estoque_ativo', (t) => t.select('id, nome').eq('obra_id', obraCampo.id))
    const ativo = (n) => ativos.find((a) => a.nome === n).id
    const depDiesel = await sb.from('estoque_ativo').insert({
      obra_id: obraCampo.id,
      tipo: 'deposito',
      nome: 'Diesel no chão',
      recurso_id: rid('CB-01'),
      unidade: 'L',
      capacidade: 100,
      lat: -16.5,
      lng: -49.2
    })
    const dezDias = new Date(hoje)
    dezDias.setDate(hoje.getDate() - 10)
    const as = (d, h) => `${iso(d)}T${h}:00-03:00`
    await q('estoque_movimento', (t) =>
      t
        .insert(
          [
            {
              ativo_id: ativo('Pilha de brita'),
              obra_id: obraCampo.id,
              tipo: 'entrada',
              quantidade: 200,
              momento: as(ontem, '07:00')
            },
            {
              ativo_id: ativo('Pilha de brita'),
              obra_id: obraCampo.id,
              tipo: 'saida',
              quantidade: 30,
              momento: as(ontem, '10:00')
            },
            {
              ativo_id: ativo('Pilha de brita'),
              obra_id: obraCampo.id,
              tipo: 'saida',
              quantidade: 99,
              momento: as(dezDias, '10:00')
            },
            {
              ativo_id: ativo('Tanque CM-30'),
              obra_id: obraCampo.id,
              tipo: 'saida',
              quantidade: 1000,
              densidade_kg_l: 0.9,
              momento: as(ontem, '11:00')
            },
            {
              ativo_id: ativo('Tanque CM-30'),
              obra_id: obraCampo.id,
              tipo: 'saida',
              quantidade: 500,
              momento: as(hoje, '08:00')
            },
            {
              ativo_id: ativo('Tanque diesel'),
              obra_id: obraCampo.id,
              tipo: 'saida',
              quantidade: 20,
              momento: as(hoje, '23:30')
            }
          ],
          { defaultToNull: false }
        )
        .select()
    )

    const prodAterro = (
      await q('acompanhamento_producao', (t) =>
        t
          .select('quantidade, fator_conversao')
          .eq('item_orcamentario_id', svAterro.id)
          .gte('data', iso(ontem))
          .lte('data', iso(hoje))
      )
    ).reduce((s, p) => s + Number(p.quantidade) * Number(p.fator_conversao), 0)
    const cm = await rpc('consumo_materiais', {
      _obra_id: obraCampo.id,
      _de: iso(ontem),
      _ate: iso(hoje)
    })
    const perto = (a, b) => a !== null && a !== undefined && Math.abs(Number(a) - b) < 1e-3
    const mat = (c) => cm.materiais.find((m) => m.codigo === c)
    const brita = mat('MT-01')
    const solo = mat('MT-02')
    const cm30 = mat('MT-03')
    const sBase = brita?.servicos?.find((s) => s.item_orcamentario_id === svBase.id)
    check(
      'consumo: brita da Base = 20 m³ × 1,2 = 24 pela composição, 13 lançados, 1 lançamento sem material; o aterro entra em "outros serviços"; a saída do depósito em "m3" conta só no período',
      prodAterro > 0 &&
        perto(sBase?.produzido, 20) &&
        perto(sBase?.composicao, 24) &&
        perto(sBase?.lancado, 13) &&
        sBase?.producoes === 2 &&
        sBase?.producoes_sem_material === 1 &&
        perto(brita?.outros?.composicao, prodAterro * 0.1) &&
        brita?.outros?.servicos === 1 &&
        perto(brita?.composicao, 24 + prodAterro * 0.1) &&
        perto(brita?.lancado, 13) &&
        perto(brita?.estoque, 30) &&
        brita?.tem_estoque === true,
      JSON.stringify({ prodAterro, brita })
    )
    check(
      'consumo: o solo do aterro, controlado, sem tanque nem depósito',
      perto(solo?.composicao, prodAterro) &&
        solo?.estoque === null &&
        solo?.tem_estoque === false &&
        solo?.servicos?.[0]?.controla === true,
      JSON.stringify(solo)
    )
    check(
      'consumo: CM-30 lançado sem controle entra com o serviço; kg vira t e m³ fica à parte; os litros do tanque viram t pela densidade da saída (0,9) ou do tanque (0,92)',
      perto(cm30?.composicao, 1) &&
        perto(cm30?.lancado, 1.1) &&
        cm30?.servicos?.[0]?.controla === false &&
        cm30?.servicos?.[0]?.lancado_sem_conversao?.[0]?.unidade === 'm³' &&
        perto(cm30?.estoque, 0.9 + 0.46),
      JSON.stringify(cm30)
    )
    const diesel = cm.combustiveis.find((x) => x.codigo === 'CB-01')
    check(
      'consumo: diesel pelas composições = aterro × 0,6 L/m³; a saída das 23h30 de hoje (hora local) conta hoje; depósito de combustível é recusado',
      perto(diesel?.composicao, prodAterro * 0.6) &&
        perto(diesel?.estoque, 20) &&
        diesel?.servicos?.length === 1 &&
        diesel.servicos[0].item_orcamentario_id === svAterro.id &&
        /tanque/.test(depDiesel.error?.message ?? ''),
      JSON.stringify({ diesel, deposito: depDiesel.error?.message })
    )
    const invertido = await sb.rpc('consumo_materiais', {
      _obra_id: obraCampo.id,
      _de: iso(hoje),
      _ate: iso(ontem)
    })
    check(
      'consumo: período invertido é recusado',
      /período/.test(invertido.error?.message ?? ''),
      invertido.error?.message
    )
  }
}

// ── 10b. Indireto analítico (0076 e 0077): composição mês a mês no orçamento e no plano, em obra própria ──────────
const obraInd = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra indireto ${STAMP}`,
  codigo: `IND-${STAMP}`
})
/** Total da grade como o banco calcula: o custo de cada mês arredondado em centavos (meio para cima) e, depois, a soma. */
const totalGrade = (linhas) => {
  const porMes = new Map()
  for (const l of linhas)
    for (const [mes, qtd] of Object.entries(l.qtd))
      porMes.set(
        mes,
        (porMes.get(mes) ?? 0n) + BigInt(Math.round(qtd * 1e4)) * BigInt(Math.round(l.preco * 1e4))
      )
  let centavos = 0n
  for (const v of porMes.values()) centavos += (v + 500000n) / 1000000n
  return Number(centavos) / 100
}
const indItem = async (id) =>
  (
    await q('indireto_item', (t) =>
      t.select('id, modo, meses, grade_rev, valor_total, descricao').eq('id', id)
    )
  )[0]
const gradeSalvar = (id, dados) =>
  sb.rpc('indireto_grade_salvar', { _indireto_id: id, _dados: dados })
await rpc('importar_recursos', {
  _obra_id: obraInd.id,
  _linhas: [
    {
      row: 2,
      grupo: 'ADM',
      codigo: 'AD-01',
      nome: 'Engenheiro residente',
      unidade: 'mês',
      preco: 18500.005
    },
    {
      row: 3,
      grupo: 'MVE',
      codigo: 'VE-01',
      nome: 'Caminhonete 4x4',
      unidade: 'mês',
      preco: 6400.005
    },
    {
      row: 4,
      grupo: 'COMBUSTIVEL',
      codigo: 'CB-01',
      nome: 'Diesel S10',
      unidade: 'L',
      preco: 6.333
    }
  ],
  _opcoes: {}
})
const recInd = Object.fromEntries(
  (await q('recurso', (t) => t.select('id, codigo').eq('obra_id', obraInd.id))).map((r) => [
    r.codigo,
    r.id
  ])
)
const [indA] = await q('indireto_item', (t) =>
  t
    .insert({
      obra_id: obraInd.id,
      codigo: 'IA-01',
      descricao: 'Administração local',
      tipo: 'admin_local',
      valor_total: 999,
      modo: 'analitico'
    })
    .select()
)
const [indV] = await q('indireto_item', (t) =>
  t
    .insert({
      obra_id: obraInd.id,
      codigo: 'IV-01',
      descricao: 'Canteiro de obras',
      tipo: 'outros',
      valor_total: 5000
    })
    .select()
)
check(
  'indireto nasce analítico com total zero e 12 meses (sem plano); o de valor fechado continua como antes',
  indA.modo === 'analitico' &&
    Number(indA.valor_total) === 0 &&
    indA.meses === 12 &&
    Number(indA.grade_rev) === 0 &&
    indV.modo === 'valor' &&
    Number(indV.valor_total) === 5000 &&
    indV.meses === null,
  JSON.stringify({
    a: [indA.modo, indA.valor_total, indA.meses],
    v: [indV.modo, indV.valor_total, indV.meses]
  })
)
const jsonVazio = await rpc('indireto_analitico_json', { _indireto_id: indA.id })
const jsonValor = await rpc('indireto_analitico_json', { _indireto_id: indV.id })
check(
  'leitura da composição: vazia no analítico novo, nula no valor fechado',
  jsonVazio?.meses === 12 && jsonVazio.insumos.length === 0 && jsonValor === null,
  JSON.stringify({ jsonVazio, jsonValor })
)

// grade inteira: 2 recursos do cadastro (por id e por código) e 1 criado com preço
const g1 = await gradeSalvar(indA.id, {
  rev: 0,
  meses: 6,
  modo: 'substituir',
  criar_recursos: true,
  insumos: [
    { recurso_id: recInd['AD-01'], qtd: { 1: 1, 2: 1, 3: 1 } },
    { recurso: { codigo: 'VE-01' }, observacao: 'só na mobilização', qtd: { 1: 1 } },
    {
      recurso: { grupo: 'ADM', codigo: 'AD-09', nome: 'Vigia', unidade: 'mês', preco: 2500 },
      qtd: { 1: 2, 6: 0.5 }
    }
  ]
})
// mês 1 = 18.500,005 + 6.400,005 + 5.000 = 29.900,01 · meses 2 e 3 = 18.500,005 → 18.500,01 · mês 6 = 1.250
// (arredondando só o total daria 68.150,02; célula a célula, 68.150,04)
const itemG1 = await indItem(indA.id)
check(
  'grade gravada: total = soma dos meses, cada mês arredondado em centavos (68.150,03)',
  !g1.error &&
    g1.data?.ok === true &&
    Number(g1.data.rev) === 1 &&
    g1.data.meses === 6 &&
    g1.data.recursos_criados === 1 &&
    Number(g1.data.valor_total) === 68150.03 &&
    Number(itemG1.valor_total) === 68150.03 &&
    itemG1.meses === 6 &&
    Number(itemG1.grade_rev) === 1,
  g1.error?.message ?? JSON.stringify(g1.data)
)
const [vigia] = await q('vw_recurso_com_preco', (t) =>
  t.select('*').eq('obra_id', obraInd.id).eq('codigo', 'AD-09')
)
check(
  'recurso que faltava foi criado no cadastro, com o preço vigente',
  vigia?.nome === 'Vigia' &&
    vigia?.grupo === 'ADM' &&
    vigia?.unidade === 'mês' &&
    Number(vigia?.preco_vigente) === 2500,
  JSON.stringify(vigia)
)
const json1 = await rpc('indireto_analitico_json', { _indireto_id: indA.id })
const j1 = Object.fromEntries((json1?.insumos ?? []).map((i) => [i.codigo, i]))
check(
  'leitura da composição: insumos na ordem, com unidade, preço e quantidade por mês',
  json1?.meses === 6 &&
    json1.insumos.map((i) => i.codigo).join() === 'AD-01,VE-01,AD-09' &&
    JSON.stringify(j1['AD-01'].qtd) === '{"1":1,"2":1,"3":1}' &&
    JSON.stringify(j1['AD-09'].qtd) === '{"1":2,"6":0.5}' &&
    j1['AD-01'].preco === 18500.005 &&
    j1['AD-01'].unidade === 'mês' &&
    j1['AD-01'].grupo === 'ADM' &&
    j1['VE-01'].observacao === 'só na mobilização' &&
    j1['AD-01'].recurso_id === recInd['AD-01'] &&
    !!j1['AD-01'].insumo_id &&
    j1['AD-09'].ordem === 2,
  JSON.stringify(json1)?.slice(0, 400)
)

// versão antiga
const gVelho = await gradeSalvar(indA.id, {
  rev: 0,
  insumos: [{ recurso_id: recInd['AD-01'], qtd: { 4: 9 } }]
})
check(
  'gravar sobre versão antiga é recusado e nada muda',
  !gVelho.error &&
    gVelho.data?.ok === false &&
    gVelho.data.motivo === 'desatualizado' &&
    Number(gVelho.data.rev) === 1 &&
    Number((await indItem(indA.id)).valor_total) === 68150.03,
  JSON.stringify(gVelho.data ?? gVelho.error?.message)
)

// mesclar (padrão): só o que veio muda; zero apaga a célula
const g2 = await gradeSalvar(indA.id, {
  rev: 1,
  insumos: [
    { recurso_id: recInd['AD-01'], qtd: { 2: 0, 4: 3 } },
    { recurso_id: recInd['CB-01'], qtd: { 2: 100.5 } }
  ]
})
const gradeAgora = [
  { preco: 18500.005, qtd: { 1: 1, 3: 1, 4: 3 } },
  { preco: 6400.005, qtd: { 1: 1 } },
  { preco: 2500, qtd: { 1: 2, 6: 0.5 } },
  { preco: 6.333, qtd: { 2: 100.5 } }
]
const json2 = await rpc('indireto_analitico_json', { _indireto_id: indA.id })
const j2 = Object.fromEntries((json2?.insumos ?? []).map((i) => [i.codigo, i]))
check(
  'mesclar: muda só os meses enviados, mantém os outros insumos e põe o insumo novo no fim',
  !g2.error &&
    g2.data?.ok &&
    Number(g2.data.rev) === 2 &&
    Number(g2.data.valor_total) === totalGrade(gradeAgora) &&
    JSON.stringify(j2['AD-01'].qtd) === '{"1":1,"3":1,"4":3}' &&
    JSON.stringify(j2['AD-09'].qtd) === '{"1":2,"6":0.5}' &&
    json2.insumos.map((i) => i.codigo).join() === 'AD-01,VE-01,AD-09,CB-01' &&
    j2['VE-01'].observacao === 'só na mobilização',
  g2.error?.message ??
    `${g2.data?.valor_total} × ${totalGrade(gradeAgora)} ${JSON.stringify(json2)?.slice(0, 300)}`
)

// recusas: nada é gravado pela metade
const [recOutraObra] = await q('recurso', (t) => t.select('id').eq('obra_id', obraId).limit(1))
const recusas = [
  ['mês além do último', { rev: 2, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 7: 1 } }] }],
  [
    'quantidade negativa',
    {
      rev: 2,
      insumos: [
        { recurso_id: recInd['VE-01'], qtd: { 2: 5 } },
        { recurso_id: recInd['AD-01'], qtd: { 1: -1 } }
      ]
    }
  ],
  ['recurso de outra obra', { rev: 2, insumos: [{ recurso_id: recOutraObra.id, qtd: { 1: 1 } }] }],
  [
    'recurso que não existe, sem criar',
    { rev: 2, insumos: [{ recurso: { codigo: 'ZZ-99', nome: 'Não cadastrado' }, qtd: { 1: 1 } }] }
  ],
  [
    'insumo repetido',
    {
      rev: 2,
      insumos: [
        { recurso_id: recInd['AD-01'], qtd: { 1: 1 } },
        { recurso: { codigo: 'AD-01' }, qtd: { 2: 1 } }
      ]
    }
  ],
  ['substituir sem a lista', { rev: 2, modo: 'substituir' }],
  ['sem a versão', { insumos: [] }]
]
for (const [nome, dados] of recusas) {
  const r = await gradeSalvar(indA.id, dados)
  const it = await indItem(indA.id)
  check(
    `grade recusa ${nome}, sem gravar nada`,
    !!r.error && Number(it.grade_rev) === 2 && Number(it.valor_total) === totalGrade(gradeAgora),
    r.error?.message?.slice(0, 90) ?? JSON.stringify(r.data)
  )
}
const semZZ = await q('recurso', (t) =>
  t.select('id').eq('obra_id', obraInd.id).eq('codigo', 'ZZ-99')
)
check('recurso da tentativa recusada não ficou no cadastro', semZZ.length === 0)

// gravação direta: só as funções mexem na composição e no total
const dirTotal = await sb
  .from('indireto_item')
  .update({ valor_total: 1 })
  .eq('id', indA.id)
  .select('id')
const dirModo = await sb
  .from('indireto_item')
  .update({ modo: 'valor', meses: null })
  .eq('id', indA.id)
  .select('id')
const dirMeses = await sb.from('indireto_item').update({ meses: 3 }).eq('id', indA.id).select('id')
const dirRev = await sb
  .from('indireto_item')
  .update({ grade_rev: 0 })
  .eq('id', indA.id)
  .select('id')
const dirVirar = await sb
  .from('indireto_item')
  .update({ modo: 'analitico', meses: 6 })
  .eq('id', indV.id)
  .select('id')
check(
  'update direto do total, do modo, dos meses e da versão do analítico é recusado',
  !!dirTotal.error && !!dirModo.error && !!dirMeses.error && !!dirRev.error && !!dirVirar.error,
  [dirTotal, dirModo, dirMeses, dirRev, dirVirar]
    .map((x) => x.error?.message?.slice(0, 40) ?? 'passou')
    .join(' | ')
)
const dirNome = await sb
  .from('indireto_item')
  .update({
    descricao: 'Administração local da obra',
    valor_total: totalGrade(gradeAgora),
    ordem: 1
  })
  .eq('id', indA.id)
  .select('descricao')
check(
  'editar o nome do analítico continua direto (o total enviado igual não é mudança)',
  !dirNome.error && dirNome.data?.[0]?.descricao === 'Administração local da obra',
  dirNome.error?.message
)
const insumoA = j2['AD-01'].insumo_id
const dirIns = await sb
  .from('indireto_insumo')
  .insert({ indireto_id: indA.id, obra_id: obraInd.id, recurso_id: recInd['VE-01'] })
const dirMes = await sb
  .from('indireto_insumo_mes')
  .insert({ insumo_id: insumoA, obra_id: obraInd.id, mes: 5, quantidade: 1 })
const dirUpd = await sb
  .from('indireto_insumo_mes')
  .update({ quantidade: 99 })
  .eq('insumo_id', insumoA)
  .select('mes')
const dirDel = await sb.from('indireto_insumo').delete().eq('id', insumoA).select('id')
check(
  'insert, update e delete direto na composição e na grade são recusados',
  !!dirIns.error &&
    !!dirMes.error &&
    !!dirUpd.error &&
    !!dirDel.error &&
    Number((await indItem(indA.id)).valor_total) === totalGrade(gradeAgora),
  [dirIns, dirMes, dirUpd, dirDel].map((x) => x.error?.code ?? 'passou').join(' | ')
)
const recEmUso = await sb.from('recurso').delete().eq('id', recInd['AD-01'])
check(
  'recurso usado na composição do indireto não pode ser excluído',
  !!recEmUso.error,
  recEmUso.error?.message?.slice(0, 80)
)

// serviço do orçamento ligado ao item: o custo é o total da composição, sem multiplicar pela quantidade
const [agrA] = await q('item_orcamentario', (t) =>
  t
    .insert({
      obra_id: obraInd.id,
      tipo: 'servico_grupo',
      descricao: 'Administração local',
      qtd_ref_modo: 'manual',
      quantidade_referencia: 6,
      unidade_referencia: 'mês',
      indireto_id: indA.id
    })
    .select()
)
const [agrV] = await q('item_orcamentario', (t) =>
  t
    .insert({
      obra_id: obraInd.id,
      tipo: 'servico_grupo',
      descricao: 'Canteiro de obras',
      qtd_ref_modo: 'manual',
      quantidade_referencia: 6,
      unidade_referencia: 'mês',
      indireto_id: indV.id
    })
    .select()
)
const custoAgr = async (id) =>
  (
    await q('item_orcamentario', (t) =>
      t.select('custo_total_calc, custo_unitario_calc').eq('id', id)
    )
  )[0]
const cA = await custoAgr(agrA.id)
const cV = await custoAgr(agrV.id)
check(
  'serviço com quantidade 6 ligado ao analítico: custo = total da composição; no valor fechado continua 6 × valor',
  Number(cA.custo_total_calc) === totalGrade(gradeAgora) &&
    Math.abs(Number(cA.custo_unitario_calc) - totalGrade(gradeAgora) / 6) < 0.0001 &&
    Number(cV.custo_total_calc) === 30000 &&
    Number(cV.custo_unitario_calc) === 5000,
  JSON.stringify({ cA, cV, total: totalGrade(gradeAgora) })
)
const agrDuplo = await sb.from('item_orcamentario').insert({
  obra_id: obraInd.id,
  tipo: 'servico_grupo',
  descricao: 'Administração (2)',
  qtd_ref_modo: 'manual',
  quantidade_referencia: 1,
  unidade_referencia: 'mês',
  indireto_id: indA.id
})
check(
  'o item analítico aceita um serviço só',
  !!agrDuplo.error && /outro serviço/.test(agrDuplo.error.message),
  agrDuplo.error?.message?.slice(0, 90)
)

// preço novo do recurso recalcula o item e o serviço ligado
const [precoNovo] = await q('recurso_preco', (t) =>
  t
    .insert({
      recurso_id: recInd['AD-01'],
      custo_unitario: 20000,
      vigencia_inicio: '2026-12-01',
      is_vigente: false
    })
    .select()
)
const antesDeValer = Number((await indItem(indA.id)).valor_total)
await rpc('set_recurso_preco_vigente', { _preco_id: precoNovo.id })
const totalPrecoVelho = totalGrade(gradeAgora)
gradeAgora[0].preco = 20000
const itemPreco = await indItem(indA.id)
const cA2 = await custoAgr(agrA.id)
const [consInd] = await q('vw_orcamento_consolidado', (t) =>
  t.select('custo_indireto_vinculado').eq('obra_id', obraInd.id)
)
check(
  'preço novo do recurso recalcula o indireto e o serviço ligado (preço ainda não vigente não muda nada)',
  antesDeValer === totalPrecoVelho &&
    totalGrade(gradeAgora) !== totalPrecoVelho &&
    Number(itemPreco.valor_total) === totalGrade(gradeAgora) &&
    Number(cA2.custo_total_calc) === totalGrade(gradeAgora) &&
    Math.abs(Number(consInd.custo_indireto_vinculado) - (totalGrade(gradeAgora) + 30000)) < 0.005 &&
    Number(itemPreco.grade_rev) === 2,
  JSON.stringify({
    antesDeValer,
    depois: itemPreco.valor_total,
    esperado: totalGrade(gradeAgora),
    agr: cA2.custo_total_calc,
    vinculado: consInd.custo_indireto_vinculado
  })
)

// lucratividade (0090): só entra o indireto ligado à planilha; o solto é informativo e não muda o lucro
const consCols =
  'venda_total, custo_direto_calc, custo_total, custo_indireto_total, custo_indireto_vinculado, custo_indireto_standalone, impostos, lucro_liquido'
const [consAntes] = await q('vw_orcamento_consolidado', (t) =>
  t.select(consCols).eq('obra_id', obraInd.id)
)
const [indSolto] = await q('indireto_item', (t) =>
  t
    .insert({
      obra_id: obraInd.id,
      codigo: 'IS-01',
      descricao: 'Indireto sem ligação',
      tipo: 'outros',
      valor_total: 50000
    })
    .select()
)
const [consSolto] = await q('vw_orcamento_consolidado', (t) =>
  t.select(consCols).eq('obra_id', obraInd.id)
)
await q('indireto_item', (t) => t.delete().eq('id', indSolto.id))
const n2 = (v) => Math.round(Number(v) * 100)
check(
  'lucratividade: o indireto sem ligação com a planilha é informativo; lucro = venda − custo dos serviços − impostos',
  n2(consSolto.custo_indireto_standalone) - n2(consAntes.custo_indireto_standalone) === 5000000 &&
    n2(consSolto.lucro_liquido) === n2(consAntes.lucro_liquido) &&
    n2(consSolto.custo_total) === n2(consSolto.custo_direto_calc) &&
    n2(consSolto.custo_indireto_total) === n2(consSolto.custo_indireto_vinculado) &&
    Math.abs(
      n2(consSolto.lucro_liquido) -
        (n2(consSolto.venda_total) - n2(consSolto.custo_direto_calc) - n2(consSolto.impostos))
    ) <= 1,
  JSON.stringify({ antes: consAntes, solto: consSolto })
)

// plano em edição: os meses padrão vêm dele; item com tarefa no plano não muda de modo
const [planInd] = await q('planejamento', (t) =>
  t
    .insert({
      obra_id: obraInd.id,
      nome: 'Rev 0',
      data_referencia_inicio: '2026-11-02',
      prazo: '2027-06-15'
    })
    .select()
)
const cfgInd = { custo_periodicidade: 'mes', receita_modo: 'mesma_logica_custo' }
const tarefaV = await sb.rpc('criar_tarefa_indireta', {
  p_planejamento_id: planInd.id,
  p_item_orcamentario_id: agrV.id,
  p_indireto_config: cfgInd
})
const tarefaA = await sb.rpc('criar_tarefa_indireta', {
  p_planejamento_id: planInd.id,
  p_item_orcamentario_id: agrA.id,
  p_indireto_config: { ...cfgInd, distribuicao: 'continuo' }
})
const tarefasA = await q('planejamento_tarefa', (t) =>
  t.select('id').eq('planejamento_id', planInd.id).eq('item_orcamentario_id', agrA.id)
)
check(
  'tarefa contínua para item analítico é recusada (a dele é mês a mês, 0077); a do valor fechado é criada',
  !tarefaV.error &&
    !!tarefaV.data &&
    !!tarefaA.error &&
    /mês a mês/.test(tarefaA.error.message) &&
    tarefasA.length === 0,
  tarefaV.error?.message ?? tarefaA.error?.message?.slice(0, 90)
)
const viraComTarefa = await sb.rpc('indireto_definir_modo', {
  _indireto_id: indV.id,
  _modo: 'analitico'
})
check(
  'mudar para composição mês a mês é recusado com tarefa do item no plano em edição',
  !!viraComTarefa.error &&
    /plano em edição/.test(viraComTarefa.error.message) &&
    (await indItem(indV.id)).modo === 'valor',
  viraComTarefa.error?.message?.slice(0, 90)
)
await q('planejamento_tarefa', (t) => t.delete().eq('id', tarefaV.data).select())
const [agrDois] = await q('item_orcamentario', (t) =>
  t
    .insert({
      obra_id: obraInd.id,
      tipo: 'servico_grupo',
      descricao: 'Canteiro (2)',
      qtd_ref_modo: 'manual',
      quantidade_referencia: 1,
      unidade_referencia: 'vb',
      indireto_id: indV.id
    })
    .select()
)
const viraDuplo = await sb.rpc('indireto_definir_modo', {
  _indireto_id: indV.id,
  _modo: 'analitico'
})
check(
  'mudar para composição mês a mês é recusado com o item ligado a dois serviços',
  !!viraDuplo.error && /2 serviços/.test(viraDuplo.error.message),
  viraDuplo.error?.message?.slice(0, 90)
)
await q('item_orcamentario', (t) => t.delete().eq('id', agrDois.id).select())
const vira = await rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'analitico' })
const cV2 = await custoAgr(agrV.id)
check(
  'valor fechado vira composição: total zero até preencher, meses do plano (nov/26 a jun/27 = 8) e o serviço acompanha',
  vira.ok &&
    vira.modo === 'analitico' &&
    vira.meses === 8 &&
    Number(vira.valor_total) === 0 &&
    Number(vira.rev) === 1 &&
    Number(cV2.custo_total_calc) === 0,
  JSON.stringify({ vira, cV2 })
)
const repete = await rpc('indireto_definir_modo', {
  _indireto_id: indV.id,
  _modo: 'analitico',
  _meses: 3
})
check(
  'definir o mesmo modo não muda nada',
  repete.ok && repete.inalterado === true && repete.meses === 8 && Number(repete.rev) === 1,
  JSON.stringify(repete)
)
const gV = await gradeSalvar(indV.id, {
  rev: 1,
  meses: 2,
  insumos: [{ recurso_id: recInd['VE-01'], qtd: { 1: 1, 2: 0.5 } }]
})
const voltaSem = await rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'valor' })
const itemAntesVolta = await indItem(indV.id)
const volta = await rpc('indireto_definir_modo', {
  _indireto_id: indV.id,
  _modo: 'valor',
  _apagar_composicao: true
})
const insumosV = await q('indireto_insumo', (t) => t.select('id').eq('indireto_id', indV.id))
const cV3 = await custoAgr(agrV.id)
// 6.400,005 → 6.400,01 no mês 1 e 3.200,0025 → 3.200,00 no mês 2
check(
  'voltar a valor fechado pede a confirmação de apagar a composição; confirmada, o total fica como o valor e a composição sai',
  gV.data?.ok &&
    Number(gV.data.valor_total) === 9600.01 &&
    voltaSem.ok === false &&
    voltaSem.motivo === 'apagar_composicao' &&
    voltaSem.insumos === 1 &&
    itemAntesVolta.modo === 'analitico' &&
    volta.ok &&
    volta.modo === 'valor' &&
    volta.meses === null &&
    Number(volta.valor_total) === 9600.01 &&
    insumosV.length === 0 &&
    Number(cV3.custo_total_calc) === 57600.06 &&
    (await rpc('indireto_analitico_json', { _indireto_id: indV.id })) === null,
  JSON.stringify({ gV: gV.data ?? gV.error?.message, voltaSem, volta, cV3 })
)
const gradeNoValor = await gradeSalvar(indV.id, { rev: Number(volta.rev), insumos: [] })
check(
  'gravar grade em item de valor fechado é recusado',
  !!gradeNoValor.error && /valor fechado/.test(gradeNoValor.error.message),
  gradeNoValor.error?.message?.slice(0, 80)
)

// grade encurtada e substituída: o que passa do último mês e o insumo fora da lista saem
const g3 = await gradeSalvar(indA.id, {
  rev: 2,
  meses: 3,
  modo: 'substituir',
  insumos: [{ recurso_id: recInd['AD-01'], ordem: 5, qtd: { 1: 1, 3: 2 } }]
})
const json3 = await rpc('indireto_analitico_json', { _indireto_id: indA.id })
check(
  'substituir: a grade fica igual à lista enviada (3 meses, 1 insumo)',
  g3.data?.ok &&
    Number(g3.data.rev) === 3 &&
    g3.data.meses === 3 &&
    Number(g3.data.valor_total) === 60000 &&
    json3.meses === 3 &&
    json3.insumos.length === 1 &&
    JSON.stringify(json3.insumos[0].qtd) === '{"1":1,"3":2}' &&
    json3.insumos[0].ordem === 5,
  g3.error?.message ?? JSON.stringify({ g3: g3.data, json3 })?.slice(0, 300)
)
const [planIndDepois] = await q('planejamento', (t) =>
  t.select('recalculo_pendente').eq('id', planInd.id)
)
check(
  'grade gravada marca o plano em edição para recalcular',
  planIndDepois.recalculo_pendente === true
)

// trava da cadeia: com linha de base vigente, a grade e o modo não mudam
const promInd = await rpc('planejamento_promover', {
  _planejamento_id: planInd.id,
  _marcar_vigente: true
})
const gTravada = await gradeSalvar(indA.id, {
  rev: 3,
  insumos: [{ recurso_id: recInd['AD-01'], qtd: { 2: 1 } }]
})
const modoTravado = await sb.rpc('indireto_definir_modo', {
  _indireto_id: indA.id,
  _modo: 'valor',
  _apagar_composicao: true
})
const itemTravado = await indItem(indA.id)
check(
  'com linha de base vigente, gravar a grade e mudar o modo são recusados (orçamento travado)',
  promInd.vigente === true &&
    !!gTravada.error &&
    /Orçamento travado/.test(gTravada.error.message) &&
    !!modoTravado.error &&
    /Orçamento travado/.test(modoTravado.error.message) &&
    Number(itemTravado.grade_rev) === 3 &&
    Number(itemTravado.valor_total) === 60000 &&
    itemTravado.modo === 'analitico',
  `${gTravada.error?.message?.slice(0, 60)} | ${modoTravado.error?.message?.slice(0, 60)}`
)
await rpc('desmarcar_vigente', { _obra_id: obraInd.id })
await rpc('planejamento_copiar', { _origem_id: planInd.id, _nome: 'Rev 1 (edição)', _inicio: null })
const gLivre = await gradeSalvar(indA.id, {
  rev: 3,
  insumos: [{ recurso_id: recInd['AD-01'], qtd: { 2: 1 } }]
})
check(
  'com plano em edição de novo, a grade volta a gravar',
  gLivre.data?.ok === true &&
    Number(gLivre.data.valor_total) === 80000 &&
    Number(gLivre.data.rev) === 4,
  gLivre.error?.message ?? JSON.stringify(gLivre.data)
)

// 0077: o indireto mês a mês no cronograma. Plano em edição "Rev 1" (início 02/11/2026); item novo, com venda
const [rev1] = await q('planejamento', (t) =>
  t.select('id, data_referencia_inicio').eq('obra_id', obraInd.id).eq('is_baseline', false)
)
const orcInd = await fn('import-orcamento', {
  obra_id: obraInd.id,
  itens: [
    { row: 2, codigo: '01', descricao: 'ADMINISTRAÇÃO' },
    {
      row: 3,
      codigo: '01.01',
      descricao: 'Administração local da obra',
      unidade: 'mês',
      quantidade: 4,
      venda_unitaria: 25000
    }
  ],
  alocacoes: [
    {
      row: 3,
      codigo: '01.01',
      criterio: 'percentual',
      compoe: true,
      destinos: pct([['Administração do plano', 100]])
    }
  ],
  opcoes: {}
})
const [agrP0] = await q('item_orcamentario', (t) =>
  t
    .select('id')
    .eq('obra_id', obraInd.id)
    .eq('tipo', 'servico_grupo')
    .eq('descricao', 'Administração do plano')
)
const [indP] = await q('indireto_item', (t) =>
  t
    .insert({
      obra_id: obraInd.id,
      codigo: 'IP-01',
      descricao: 'Administração do plano',
      tipo: 'admin_local',
      valor_total: 0,
      modo: 'analitico',
      meses: 4
    })
    .select()
)
await q('item_orcamentario', (t) => t.update({ indireto_id: indP.id }).eq('id', agrP0.id).select())
const gradeP = [
  { preco: 20000, qtd: { 1: 1, 2: 1, 4: 0.5 } },
  { preco: 6.333, qtd: { 1: 150.5 } },
  { preco: 6400.005, qtd: { 2: 1 } }
]
const gP = await gradeSalvar(indP.id, {
  rev: 0,
  insumos: [
    { recurso_id: recInd['AD-01'], qtd: gradeP[0].qtd },
    { recurso_id: recInd['CB-01'], qtd: gradeP[1].qtd },
    { recurso_id: recInd['VE-01'], qtd: gradeP[2].qtd }
  ]
})
const [agrP] = await q('item_orcamentario', (t) =>
  t.select('id, venda_total_calc, custo_total_calc').eq('id', agrP0.id)
)
check(
  'item mês a mês do plano: grade de 4 meses e venda de 100.000 no serviço ligado',
  orcInd.ok &&
    gP.data?.ok === true &&
    Number(gP.data.valor_total) === totalGrade(gradeP) &&
    Number(agrP.venda_total_calc) === 100000 &&
    Number(agrP.custo_total_calc) === totalGrade(gradeP),
  JSON.stringify({ g: gP.data ?? gP.error?.message, agrP })
)
const cfgMes = { receita_modo: 'mesma_logica_custo', distribuicao: 'analitico' }
const tarefaP = await sb.rpc('criar_tarefa_indireta', {
  p_planejamento_id: rev1.id,
  p_item_orcamentario_id: agrP.id,
  p_indireto_config: cfgMes
})
const tarefaP2 = await sb.rpc('criar_tarefa_indireta', {
  p_planejamento_id: rev1.id,
  p_item_orcamentario_id: agrP.id,
  p_indireto_config: cfgMes
})
const tarefaVMes = await sb.rpc('criar_tarefa_indireta', {
  p_planejamento_id: rev1.id,
  p_item_orcamentario_id: agrV.id,
  p_indireto_config: cfgMes
})
const tarefaPCont = await sb.rpc('criar_tarefa_indireta', {
  p_planejamento_id: rev1.id,
  p_item_orcamentario_id: agrP.id,
  p_indireto_config: {
    custo_periodicidade: 'mes',
    receita_modo: 'mesma_logica_custo',
    distribuicao: 'continuo'
  }
})
const tarefasP = await q('planejamento_tarefa', (t) =>
  t.select('id').eq('planejamento_id', rev1.id).eq('item_orcamentario_id', agrP.id)
)
check(
  'tarefa mês a mês do item analítico é criada; a segunda do mesmo item, a contínua dele e a mês a mês de item de valor fechado são recusadas',
  !tarefaP.error &&
    !!tarefaP.data &&
    /uma vez só/.test(tarefaP2.error?.message ?? '') &&
    /só vale para indireto em composição/.test(tarefaVMes.error?.message ?? '') &&
    /mês a mês/.test(tarefaPCont.error?.message ?? '') &&
    tarefasP.length === 1,
  [
    tarefaP.error?.message,
    tarefaP2.error?.message,
    tarefaVMes.error?.message,
    tarefaPCont.error?.message
  ]
    .map((x) => (x ?? 'ok').slice(0, 50))
    .join(' | ')
)
const [cfgP] = await q('planejamento_tarefa_indireto', (t) =>
  t
    .select(
      'distribuicao, custo_periodicidade, custo_unitario, offset_dias_antes, parcela_percentual'
    )
    .eq('tarefa_id', tarefaP.data)
)
const semDist = await sb.rpc('criar_tarefa_indireta', {
  p_planejamento_id: rev1.id,
  p_item_orcamentario_id: agrA.id,
  p_indireto_config: { receita_modo: 'mesma_logica_custo' }
})
const [cfgSemDist] = semDist.data
  ? await q('planejamento_tarefa_indireto', (t) =>
      t.select('distribuicao').eq('tarefa_id', semDist.data)
    )
  : [null]
if (semDist.data)
  await q('planejamento_tarefa', (t) => t.delete().eq('id', semDist.data).select('id'))
check(
  'mês a mês: sem periodicidade, folgas, parcela nem custo próprio; sem "distribuicao", o banco escolhe pelo modo do item',
  cfgP?.distribuicao === 'analitico' &&
    cfgP.custo_periodicidade === 'mes' &&
    cfgP.custo_unitario === null &&
    cfgP.offset_dias_antes === 0 &&
    cfgP.parcela_percentual === null &&
    cfgSemDist?.distribuicao === 'analitico',
  JSON.stringify({ cfgP, cfgSemDist, erro: semDist.error?.message })
)

// cálculo: o custo da tarefa é o total da grade ao centavo, e a soma das semanas também
const rP = await calcular(rev1.id)
const vistaP = async (planejamento) =>
  (
    await q('vw_planejamento_tarefa_completa', (t) =>
      t
        .select(
          'id, data_inicio, data_fim, quantidade_alocada, custo_total_calc, receita_total_calc, indireto_config, indireto_analitico, indireto_semanas'
        )
        .eq('planejamento_id', planejamento)
        .eq('item_orcamentario_id', agrP.id)
    )
  )[0]
const vP = await vistaP(rev1.id)
const somaCent = (xs, k) => xs.reduce((a, x) => a + Math.round(Number(x[k]) * 100), 0) / 100
check(
  'cálculo do mês a mês: custo do plano = valor_total do orçamento ao centavo; barra de nov/26 a fev/27 (4 meses); receita = venda do item',
  Number(vP.custo_total_calc) === Number((await indItem(indP.id)).valor_total) &&
    Number(vP.custo_total_calc) === totalGrade(gradeP) &&
    Number(vP.receita_total_calc) === 100000 &&
    vP.data_inicio === '2026-11-02' &&
    vP.data_fim === '2027-02-28' &&
    Number(vP.quantidade_alocada) === 4 &&
    vP.indireto_analitico?.meses === 4 &&
    vP.indireto_config?.distribuicao === 'analitico' &&
    rP.indiretos.length === 1,
  JSON.stringify({
    vP: {
      ...vP,
      indireto_semanas: vP.indireto_semanas?.length,
      indireto_analitico: !!vP.indireto_analitico
    },
    total: totalGrade(gradeP)
  })
)
check(
  'perfil semanal do indireto gravado: a soma das semanas = custo e receita da tarefa; janeiro (mês vazio) sem semana própria',
  vP.indireto_semanas.length > 10 &&
    somaCent(vP.indireto_semanas, 'custo') === totalGrade(gradeP) &&
    somaCent(vP.indireto_semanas, 'receita') === 100000 &&
    !vP.indireto_semanas.some(
      (s) => s.semana_segunda >= '2027-01-04' && s.semana_segunda <= '2027-01-25'
    ),
  `${vP.indireto_semanas.length} semanas · ${somaCent(vP.indireto_semanas, 'custo')} · ${somaCent(vP.indireto_semanas, 'receita')}`
)
const calcVelho = await rpc('planejamento_gravar_calculo', {
  _planejamento_id: rev1.id,
  _dados: {
    dados_rev: (await q('planejamento', (t) => t.select('dados_rev').eq('id', rev1.id)))[0]
      .dados_rev,
    tarefas: [
      { id: tarefaP.data, data_inicio: '2026-11-02', data_fim: '2030-01-01', quantidade: 99 }
    ],
    indiretos: [
      {
        tarefa_id: tarefaP.data,
        custo_total_calc: 1,
        receita_total_calc: 1,
        custo_taxas_calc: 0,
        periodos_calc: 99
      }
    ]
  }
})
const vVelho = await vistaP(rev1.id)
check(
  'navegador antigo (sem a chave do perfil semanal) não apaga o perfil nem regrava a tarefa mês a mês',
  calcVelho.ok &&
    calcVelho.indiretos_semana === null &&
    vVelho.indireto_semanas.length === vP.indireto_semanas.length &&
    Number(vVelho.custo_total_calc) === Number(vP.custo_total_calc) &&
    vVelho.data_fim === vP.data_fim,
  JSON.stringify({ calcVelho, custo: vVelho.custo_total_calc, fim: vVelho.data_fim })
)

// grade mudou: o plano precisa recalcular antes de travar
const gP2 = await gradeSalvar(indP.id, {
  rev: Number(gP.data.rev),
  insumos: [{ recurso_id: recInd['AD-01'], qtd: { 4: 1 } }]
})
gradeP[0].qtd = { 1: 1, 2: 1, 4: 1 }
const [pend] = await q('planejamento', (t) => t.select('recalculo_pendente').eq('id', rev1.id))
const promoVelha = await sb.rpc('planejamento_promover', {
  _planejamento_id: rev1.id,
  _marcar_vigente: false
})
check(
  'grade do mês a mês mudou: o plano fica para recalcular e travar antes disso é recusado',
  gP2.data?.ok === true &&
    pend.recalculo_pendente === true &&
    /desatualizado/.test(promoVelha.error?.message ?? ''),
  promoVelha.error?.message?.slice(0, 80)
)
await calcular(rev1.id)
const promoRev1 = await rpc('planejamento_promover', {
  _planejamento_id: rev1.id,
  _marcar_vigente: false
})
const [premP] = await q('planejamento_lb_premissa', (t) =>
  t.select('indireto_analitico').eq('tarefa_id', tarefaP.data)
)
const jsonP = await rpc('indireto_analitico_json', { _indireto_id: indP.id })
const vLb = await vistaP(rev1.id)
check(
  'promover: a linha de base guarda a composição (quantidades e preço) e o custo recalculado',
  promoRev1.ok &&
    JSON.stringify(
      premP?.indireto_analitico?.insumos?.map((i) => [i.recurso_id, i.preco, i.qtd])
    ) === JSON.stringify(jsonP.insumos.map((i) => [i.recurso_id, i.preco, i.qtd])) &&
    Number(vLb.custo_total_calc) === totalGrade(gradeP),
  JSON.stringify({
    prem: premP?.indireto_analitico?.insumos?.[0],
    custo: vLb.custo_total_calc,
    esperado: totalGrade(gradeP)
  })
)

// linha de base imutável: a configuração do indireto e o perfil semanal
const updLb = await sb
  .from('planejamento_tarefa_indireto')
  .update({ receita_modo: 'percentual_dos_servicos', receita_percentual: 100 })
  .eq('tarefa_id', tarefaP.data)
  .select('tarefa_id')
const rpcLb = await sb.rpc('atualizar_tarefa_indireta', {
  p_tarefa_id: tarefaP.data,
  p_indireto_config: { aplica_taxas: false }
})
const insSem = await sb
  .from('planejamento_tarefa_indireto_semana')
  .insert({ tarefa_id: tarefaP.data, semana_segunda: '2030-01-07', custo: 1, receita: 1 })
const delSem = await sb
  .from('planejamento_tarefa_indireto_semana')
  .delete()
  .eq('tarefa_id', tarefaP.data)
  .select('semana_segunda')
const vLb2 = await vistaP(rev1.id)
check(
  'linha de base: update na configuração do indireto (direto e pela função) e gravação direta no perfil semanal são recusados',
  !!updLb.error &&
    !!rpcLb.error &&
    !!insSem.error &&
    (!!delSem.error || (delSem.data ?? []).length === 0) &&
    vLb2.indireto_config?.receita_modo === 'mesma_logica_custo' &&
    vLb2.indireto_semanas.length === vLb.indireto_semanas.length,
  [
    updLb.error?.message,
    rpcLb.error?.message,
    insSem.error?.code,
    delSem.error?.code ?? `${delSem.data?.length} apagadas`
  ]
    .map((x) => String(x ?? 'passou').slice(0, 40))
    .join(' | ')
)

// grade redistribuída depois de travar (mesmo total; a grade só muda com plano em edição): a linha de base acusa a
// premissa, não volta a ser vigente e segue a grade congelada
const copiaPre = await rpc('planejamento_copiar', {
  _origem_id: rev1.id,
  _nome: 'Rev 1b (edição)',
  _inicio: null
})
const gP3 = await gradeSalvar(indP.id, {
  rev: Number(gP2.data.rev),
  insumos: [{ recurso_id: recInd['AD-01'], qtd: { 3: 1, 4: 0 } }]
})
const diffP = await rpc('lb_premissas_diff', { _planejamento_id: rev1.id })
const vigP = await sb.rpc('marcar_vigente', { _planejamento_id: rev1.id })
const vLb3 = await vistaP(rev1.id)
const eLb = await carregarPlanoEntrada(rev1.id)
const iLb = calcularPlano(eLb, MODELO).resultado.indiretos.find((x) => x.tarefa_id === tarefaP.data)
check(
  'grade mudou depois de travar (mesmo total): a premissa acusa a composição, marcar como vigente é recusado e a linha de base segue a grade congelada',
  gP3.data?.ok === true &&
    Number(gP3.data.valor_total) === totalGrade(gradeP) &&
    diffP.mudou === true &&
    diffP.itens.some(
      (i) => i.item_orcamentario_id === agrP.id && i.grade === true && !i.custo_unit
    ) &&
    !!vigP.error &&
    JSON.stringify(vLb3.indireto_analitico) === JSON.stringify(premP.indireto_analitico) &&
    iLb?.meses?.[2]?.custo === 0 &&
    iLb?.meses?.[3]?.custo === 20000 &&
    iLb?.custo_total === totalGrade(gradeP),
  JSON.stringify({
    g: gP3.data ?? gP3.error?.message,
    diff: diffP.itens,
    vig: vigP.error?.message?.slice(0, 60),
    meses: iLb?.meses?.map((m) => m.custo)
  })
)

// cópia do plano: a distribuição segue o modo atual do item. Na "Rev 1b" o item de valor fechado ganha duas
// parcelas; travada, o item vira mês a mês e o item mês a mês volta a valor fechado (com um plano em edição vazio,
// que a trava do orçamento pede)
const parc = (pct, ancora) => ({
  custo_periodicidade: 'mes',
  receita_modo: 'mesma_logica_custo',
  distribuicao: 'parcela',
  parcela_percentual: pct,
  parcela_ancora: ancora,
  parcela_dias: 10
})
await rpc('criar_tarefa_indireta', {
  p_planejamento_id: copiaPre.novo_id,
  p_item_orcamentario_id: agrV.id,
  p_indireto_config: parc('0.5', 'inicio'),
  p_ordem: 5
})
await rpc('criar_tarefa_indireta', {
  p_planejamento_id: copiaPre.novo_id,
  p_item_orcamentario_id: agrV.id,
  p_indireto_config: parc('0.5', 'fim'),
  p_ordem: 6
})
await calcular(copiaPre.novo_id)
await rpc('planejamento_promover', { _planejamento_id: copiaPre.novo_id, _marcar_vigente: false })
const [rascunho] = await q('planejamento', (t) =>
  t
    .insert({ obra_id: obraInd.id, nome: 'Rascunho', data_referencia_inicio: '2026-11-02' })
    .select('id')
)
const indV2 = await indItem(indV.id)
const viraV = await rpc('indireto_definir_modo', {
  _indireto_id: indV.id,
  _modo: 'analitico',
  _meses: 3
})
await rpc('indireto_grade_salvar', {
  _indireto_id: indV.id,
  _dados: { rev: Number(viraV.rev), insumos: [{ recurso_id: recInd['VE-01'], qtd: { 1: 1 } }] }
})
const voltaP = await rpc('indireto_definir_modo', {
  _indireto_id: indP.id,
  _modo: 'valor',
  _apagar_composicao: true
})
await q('planejamento', (t) => t.delete().eq('id', rascunho.id).select('id'))
const copiaInd = await rpc('planejamento_copiar', {
  _origem_id: copiaPre.novo_id,
  _nome: 'Rev 2 (edição)',
  _inicio: null
})
const tarefas2 = await q('vw_planejamento_tarefa_completa', (t) =>
  t.select('id, item_orcamentario_id, indireto_config').eq('planejamento_id', copiaInd.novo_id)
)
const dist2 = (item) =>
  tarefas2
    .filter((x) => x.item_orcamentario_id === item)
    .map((x) => x.indireto_config?.distribuicao)
const pcfg = tarefas2.find((x) => x.item_orcamentario_id === agrP.id)?.indireto_config
check(
  'copiar o plano: o item que virou mês a mês fica com uma tarefa mês a mês (a outra parcela sai) e o que voltou a valor fechado vira parcela de 100% da obra',
  indV2.modo === 'valor' &&
    viraV.ok &&
    voltaP.ok &&
    copiaInd.ok &&
    copiaInd.indiretos_ajustados === 2 &&
    copiaInd.indiretos_removidos === 1 &&
    JSON.stringify(dist2(agrV.id)) === '["analitico"]' &&
    JSON.stringify(dist2(agrP.id)) === '["parcela"]' &&
    Number(pcfg?.parcela_percentual) === 1 &&
    pcfg?.parcela_ancora === 'inicio' &&
    Number(pcfg?.parcela_dias) === 99999,
  JSON.stringify({ copiaInd, v: dist2(agrV.id), p: pcfg })
)
const rCopia = await calcular(copiaInd.novo_id)
check(
  'a cópia ajustada calcula (o mês a mês do item que virou analítico com a grade nova)',
  rCopia.indiretos.some((x) => x.custo_total === 6400.01),
  JSON.stringify(rCopia.indiretos.map((x) => x.custo_total))
)

// ── 14. Conserva (migrações 0078, 0079 e 0081): modalidade, cadastro, forma de medir, app de campo e prontidão ─
// Fica antes da seção 11 porque ela confere o acesso às funções e tabelas daqui.
const obraCons = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra conserva ${STAMP}`,
  codigo: `CONS-${STAMP}`
})
const consv = {}
{
  const OC = obraCons.id
  // modalidade: exige a capacidade da empresa, pela função e pela tabela
  const semCap = await sb.rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })
  const diretoSemCap = await sb
    .from('obras')
    .update({ modalidade: 'conserva' })
    .eq('id', OC)
    .select('modalidade')
  check(
    'conserva: sem a capacidade da empresa a modalidade é recusada (pela função e direto na tabela)',
    !!semCap.error && /habilitada/.test(semCap.error.message) && !!diretoSemCap.error,
    `${semCap.error?.message} / ${diretoSemCap.error?.message}`
  )
  const svForaDaConserva = await sb.rpc('conserva_servico_salvar', {
    _obra_id: OC,
    _servico: { descricao: 'Roçada', unidade: 'ha' }
  })
  check(
    'conserva: serviço sem composição só é cadastrado em obra de conserva',
    !!svForaDaConserva.error && /conserva/.test(svForaDaConserva.error.message),
    svForaDaConserva.error?.message
  )
  await q('empresa_capacidade', (t) =>
    t.upsert({ empresa_id: empresa.id, chave: 'conserva', valor: true }).select()
  )
  const comCap = await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })
  const modInvalida = await sb.rpc('obra_definir_modalidade', {
    _obra_id: OC,
    _modalidade: 'duplicacao'
  })
  const [obraLida] = await q('obras', (t) => t.select('modalidade').eq('id', OC))
  check(
    'conserva: com a capacidade a obra vira conserva; modalidade que não existe é recusada',
    comCap === 'conserva' && obraLida.modalidade === 'conserva' && !!modInvalida.error,
    `${comCap} / ${modInvalida.error?.message}`
  )

  // local: eixo com lados, traçado pequeno (três pontos para oeste, ≈ 2.130 m) e marcos de km
  const [br] = await q('obra_trecho', (t) =>
    t
      .insert({
        obra_id: OC,
        nome: 'BR-060',
        unidade_espaco_padrao: 'km',
        comprimento_m: 2000,
        marcador_valor_inicial: 190,
        lado_rotulos: { LD: 'Sul', LE: 'Norte' }
      })
      .select()
  )
  const [patioC] = await q('obra_trecho', (t) =>
    t.insert({ obra_id: OC, nome: 'Pátio', tipo: 'area' }).select()
  )
  consv.trecho = br.id
  const ladoRuim = await sb
    .from('obra_trecho')
    .update({ lado_rotulos: { XX: 'Sul' } })
    .eq('id', br.id)
    .select('id')
  const ladoVazio = await sb
    .from('obra_trecho')
    .update({ lado_rotulos: { LD: '' } })
    .eq('id', br.id)
    .select('id')
  check(
    'lados do local: só LD, CC e LE, com nome',
    !!ladoRuim.error && /LD, CC ou LE/.test(ladoRuim.error.message) && !!ladoVazio.error,
    `${ladoRuim.error?.message} / ${ladoVazio.error?.message}`
  )
  await q('obra_trecho', (t) =>
    t
      .update({
        geometry_geojson: {
          type: 'LineString',
          coordinates: [
            [-49.3, -16.7],
            [-49.31, -16.7],
            [-49.32, -16.7]
          ]
        },
        geometry_comprimento_m: 2130.1
      })
      .eq('id', br.id)
      .select('id')
  )
  await sb
    .from('obra_trecho')
    .update({ geometry_campo: { versao: 'forjada', passo_m: 1, pontos: [] } })
    .eq('id', br.id)
  const [brLido] = await q('obra_trecho', (t) =>
    t.select('comprimento_m, geometry_campo').eq('id', br.id)
  )
  const pts = brLido.geometry_campo?.pontos ?? []
  check(
    'eixo do app: o banco reamostra o traçado a cada 50 m com a distância acumulada, guarda o fim e ignora o que a tela mandar',
    Number(brLido.comprimento_m) === 2130.1 &&
      brLido.geometry_campo?.passo_m === 50 &&
      /^[0-9a-f]{12}$/.test(brLido.geometry_campo?.versao ?? '') &&
      pts.length === 44 &&
      pts[0][2] === 0 &&
      pts[1][2] === 50 &&
      pts[42][2] === 2100 &&
      Math.abs(pts[43][2] - 2130.1) < 0.5 &&
      pts[0][0] === -16.7 &&
      pts[0][1] === -49.3 &&
      Math.abs(pts[1][1] - -49.300469) < 0.000002,
    JSON.stringify({
      n: pts.length,
      p1: pts[1],
      fim: pts[pts.length - 1],
      versao: brLido.geometry_campo?.versao
    })
  )
  const marcos = [
    { km: 190, lat: -16.7, lng: -49.3 },
    { km: 191, lat: -16.7001, lng: -49.309389 },
    { km: 192, lat: -16.7, lng: -49.318777 }
  ]
  const nMarcos = await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: marcos })
  const lerMarcos = () =>
    q('obra_trecho_marco', (t) =>
      t.select('km, posicao_m, dist_m, obra_id').eq('trecho_id', br.id).order('km')
    )
  let mk = await lerMarcos()
  check(
    'marcos de km: o banco calcula a posição pela numeração e a distância no traçado',
    nMarcos === 3 &&
      mk.length === 3 &&
      mk.every((m) => m.obra_id === OC) &&
      Number(mk[0].posicao_m) === 0 &&
      Number(mk[0].dist_m) === 0 &&
      Number(mk[1].posicao_m) === 1000 &&
      Math.abs(Number(mk[1].dist_m) - 1000) < 2 &&
      Number(mk[2].posicao_m) === 2000 &&
      Math.abs(Number(mk[2].dist_m) - 2000) < 2,
    JSON.stringify(mk.map((m) => [m.km, m.posicao_m, m.dist_m]))
  )
  const marcoFora = await sb.rpc('trecho_marcos_salvar', {
    _trecho_id: br.id,
    _marcos: [...marcos, { km: 195, lat: -16.7, lng: -49.3195 }]
  })
  const marcoContra = await sb.rpc('trecho_marcos_salvar', {
    _trecho_id: br.id,
    _marcos: [
      { km: 190, lat: -16.7, lng: -49.318777 },
      { km: 191, lat: -16.7, lng: -49.309389 },
      { km: 192, lat: -16.7, lng: -49.3 }
    ]
  })
  const marcoLonge = await sb.rpc('trecho_marcos_salvar', {
    _trecho_id: br.id,
    _marcos: [
      { km: 190, lat: -16.7, lng: -49.3 },
      { km: 191, lat: -16.76, lng: -49.309389 }
    ]
  })
  const marcoRepetido = await sb.rpc('trecho_marcos_salvar', {
    _trecho_id: br.id,
    _marcos: [marcos[0], marcos[0]]
  })
  const marcoEmArea = await sb.rpc('trecho_marcos_salvar', {
    _trecho_id: patioC.id,
    _marcos: marcos
  })
  mk = await lerMarcos()
  check(
    'marcos de km: fora do local, contra o traçado, longe do eixo, repetido e em área são recusados, e os marcos gravados ficam',
    /fora do local/.test(marcoFora.error?.message ?? '') &&
      /não acompanham o traçado/.test(marcoContra.error?.message ?? '') &&
      /m do traçado/.test(marcoLonge.error?.message ?? '') &&
      /repetidos/.test(marcoRepetido.error?.message ?? '') &&
      /só em eixo/.test(marcoEmArea.error?.message ?? '') &&
      mk.length === 3,
    [marcoFora, marcoContra, marcoLonge, marcoRepetido, marcoEmArea]
      .map((r) => r.error?.message?.slice(0, 40) ?? 'passou')
      .join(' | ')
  )
  await q('obra_trecho', (t) =>
    t.update({ marcador_valor_inicial: 189.5 }).eq('id', br.id).select('id')
  )
  const mkDeslocado = await lerMarcos()
  await q('obra_trecho', (t) =>
    t.update({ marcador_valor_inicial: 190 }).eq('id', br.id).select('id')
  )
  mk = await lerMarcos()
  check(
    'marcos de km: mudar a numeração do local refaz a posição dos marcos',
    Number(mkDeslocado[0].posicao_m) === 500 &&
      Number(mkDeslocado[2].posicao_m) === 2500 &&
      Number(mk[0].posicao_m) === 0,
    JSON.stringify(mkDeslocado.map((m) => m.posicao_m))
  )

  // equipe, equipamentos com apelido e contrato
  const [encC] = await q('encarregado', (t) =>
    t.insert({ obra_id: OC, nome: 'Encarregado da roçada' }).select()
  )
  const [eqC] = await q('equipe', (t) =>
    t.insert({ obra_id: OC, nome: 'Roçada 1', tipo: 'Conserva', encarregado_id: encC.id }).select()
  )
  const [eqC2] = await q('equipe', (t) =>
    t.insert({ obra_id: OC, nome: 'Remendo 1', tipo: 'Conserva' }).select()
  )
  const [trator, trator2, trator3] = await q('frota_veiculo', (t) =>
    t
      .insert([
        {
          empresa_id: empresa.id,
          prefixo: `TR1-${STAMP}`,
          tipo: 'trator',
          modelo: 'Trator com roçadeira'
        },
        { empresa_id: empresa.id, prefixo: `TR2-${STAMP}`, tipo: 'trator' },
        { empresa_id: empresa.id, prefixo: `TR3-${STAMP}`, tipo: 'trator' }
      ])
      .select()
      .order('prefixo')
  )
  consv.veiculos = [trator.id, trator2.id, trator3.id]
  const [tp01] = await q('obra_equipamento', (t) =>
    t.insert({ obra_id: OC, veiculo_id: trator.id, apelido: ' TP 01 ', equipe_id: eqC.id }).select()
  )
  const [tpInativo] = await q('obra_equipamento', (t) =>
    t.insert({ obra_id: OC, veiculo_id: trator3.id, apelido: 'TP 09', ativo: false }).select()
  )
  const apelidoRepetido = await sb
    .from('obra_equipamento')
    .insert({ obra_id: OC, veiculo_id: trator2.id, apelido: 'TP 01' })
  const [eqCampo] = await q('equipe', (t) =>
    t.insert({ obra_id: obraCampo.id, nome: 'Equipe de outra obra', tipo: 'Geral' }).select()
  )
  const equipeDeOutraObra = await sb
    .from('obra_equipamento')
    .insert({ obra_id: OC, veiculo_id: trator2.id, apelido: 'TP 02', equipe_id: eqCampo.id })
  const [tpOutraObra] = await q('obra_equipamento', (t) =>
    t.insert({ obra_id: obraCampo.id, veiculo_id: trator2.id, apelido: 'TP 02' }).select()
  )
  const veiculoEmUso = await sb.from('frota_veiculo').delete().eq('id', trator.id).select('id')
  check(
    'equipamento da obra: apelido único (sem espaços nas pontas), equipe da mesma obra, tipo trator na frota e veículo em uso não é excluído',
    tp01.apelido === 'TP 01' &&
      trator.tipo === 'trator' &&
      !!apelidoRepetido.error &&
      /Equipe de outra obra/.test(equipeDeOutraObra.error?.message ?? '') &&
      !!tpOutraObra.id &&
      !!veiculoEmUso.error,
    `${tp01.apelido} / ${apelidoRepetido.error?.code} / ${equipeDeOutraObra.error?.message} / ${veiculoEmUso.error?.code}`
  )
  const [contrato] = await q('obra_contrato', (t) =>
    t
      .insert({
        obra_id: OC,
        numero: '10',
        nome: 'Conserva BR-060',
        vigencia_inicio: '2026-05-01',
        vigencia_fim: '2027-04-30'
      })
      .select()
  )
  const contratoRepetido = await sb.from('obra_contrato').insert({ obra_id: OC, numero: '10' })
  const [contratoCampo] = await q('obra_contrato', (t) =>
    t.insert({ obra_id: obraCampo.id, numero: '99' }).select()
  )

  // serviços lançáveis sem orçamento: item do orçamento + serviço de custo sem composição + forma de medir
  const sv = (s) => rpc('conserva_servico_salvar', { _obra_id: OC, _servico: s })
  const rocada = await sv({
    descricao: 'Roçada mecanizada',
    unidade: 'ha',
    modo_medicao: 'extensao_largura',
    medida_fator: 0.0001,
    pede_lado: true,
    pede_chuva: true,
    pede_gps: true
  })
  const remendo = await sv({
    descricao: 'Remendo profundo',
    unidade: 't',
    modo_medicao: 'dimensoes',
    medida_fator: 2.4,
    pede_lado: true,
    pede_faixa: true
  })
  const drenagem = await sv({
    descricao: 'Limpeza de drenagem',
    unidade: 'm',
    modo_medicao: 'extensao',
    pede_lado: true,
    quantidade: 5000
  })
  const poda = await sv({
    descricao: 'Poda',
    unidade: 'un',
    modo_medicao: 'contagem',
    exige_local: true,
    medida_fator: 7
  })
  const comum = await sv({
    descricao: 'Serviço por quantidade',
    unidade: 'm³',
    pede_lado: true,
    codigo: 'QTD-01'
  })
  consv.servico = rocada
  const svComPreco = await sb.rpc('conserva_servico_salvar', {
    _obra_id: OC,
    _servico: { descricao: 'Com preço', unidade: 'm', preco_venda: 10 }
  })
  const svSemUnidade = await sb.rpc('conserva_servico_salvar', {
    _obra_id: OC,
    _servico: { descricao: 'Sem unidade' }
  })
  const svCodigoRepetido = await sb.rpc('conserva_servico_salvar', {
    _obra_id: OC,
    _servico: { descricao: 'Outro', unidade: 'm', codigo: 'QTD-01' }
  })
  const svViagens = await sb
    .from('servico_parametro')
    .update({ modo_lancamento: 'viagens' })
    .eq('item_orcamentario_id', rocada)
    .select('modo_lancamento')
  const lerServicos = async () => {
    const itens = await q('item_orcamentario', (t) =>
      t
        .select(
          'id, codigo, descricao, tipo, unidade_referencia, qtd_ref_modo, quantidade_referencia, servico:servico_id(codigo, nome, unidade)'
        )
        .eq('obra_id', OC)
        .order('codigo')
    )
    const pars = await q('servico_parametro', (t) =>
      t
        .select(
          'item_orcamentario_id, modo_medicao, medida_fator, pede_lado, pede_faixa, pede_chuva, pede_gps, exige_local, modo_lancamento'
        )
        .eq('obra_id', OC)
    )
    return new Map(
      itens.map((i) => [i.id, { ...i, par: pars.find((p) => p.item_orcamentario_id === i.id) }])
    )
  }
  let svs = await lerServicos()
  check(
    'conserva_servico_salvar: cria o serviço do orçamento com quantidade manual, o serviço de custo sem composição e a forma de medir',
    svs.size === 5 &&
      [...svs.values()].every(
        (s) =>
          s.tipo === 'servico_grupo' &&
          /^S\d+$/.test(s.codigo) &&
          s.qtd_ref_modo === 'manual' &&
          !!s.servico &&
          !!s.par
      ) &&
      svs.get(rocada).servico.codigo === 'CS001' &&
      svs.get(rocada).servico.unidade === 'ha' &&
      svs.get(rocada).unidade_referencia === 'ha' &&
      svs.get(comum).servico.codigo === 'QTD-01' &&
      Number(svs.get(drenagem).quantidade_referencia) === 5000 &&
      Number(svs.get(rocada).quantidade_referencia) === 0,
    JSON.stringify([...svs.values()].map((s) => [s.codigo, s.servico?.codigo, s.par?.modo_medicao]))
  )
  check(
    'forma de medir: extensão e dimensões ligam o local obrigatório; contagem e quantidade não usam fator; quantidade não pede lado',
    svs.get(rocada).par.modo_medicao === 'extensao_largura' &&
      Number(svs.get(rocada).par.medida_fator) === 0.0001 &&
      svs.get(rocada).par.exige_local === true &&
      svs.get(rocada).par.pede_lado === true &&
      svs.get(rocada).par.pede_gps === true &&
      svs.get(remendo).par.exige_local === true &&
      Number(svs.get(remendo).par.medida_fator) === 2.4 &&
      svs.get(remendo).par.pede_faixa === true &&
      svs.get(drenagem).par.exige_local === true &&
      svs.get(poda).par.modo_medicao === 'contagem' &&
      Number(svs.get(poda).par.medida_fator) === 1 &&
      svs.get(comum).par.modo_medicao === 'quantidade' &&
      svs.get(comum).par.pede_lado === false &&
      svs.get(comum).par.exige_local === false,
    JSON.stringify([...svs.values()].map((s) => s.par))
  )
  check(
    'conserva_servico_salvar: preço de venda, serviço sem unidade e código repetido são recusados; viagens não combinam com forma de medir',
    /preço de venda/.test(svComPreco.error?.message ?? '') &&
      /unidade/.test(svSemUnidade.error?.message ?? '') &&
      /Já existe um serviço/.test(svCodigoRepetido.error?.message ?? '') &&
      /viagens/.test(svViagens.error?.message ?? ''),
    [svComPreco, svSemUnidade, svCodigoRepetido, svViagens]
      .map((r) => r.error?.message?.slice(0, 40) ?? 'passou')
      .join(' | ')
  )
  const podaDeNovo = await sv({ id: poda, descricao: 'Poda de árvore', pede_lado: true })
  svs = await lerServicos()
  check(
    'conserva_servico_salvar: na alteração só muda o que veio (descrição e lado; unidade, forma e local ficam)',
    podaDeNovo === poda &&
      svs.size === 5 &&
      svs.get(poda).descricao === 'Poda de árvore' &&
      svs.get(poda).servico.nome === 'Poda de árvore' &&
      svs.get(poda).unidade_referencia === 'un' &&
      svs.get(poda).par.modo_medicao === 'contagem' &&
      svs.get(poda).par.exige_local === true &&
      svs.get(poda).par.pede_lado === true,
    JSON.stringify(svs.get(poda))
  )
  await sv({ id: poda, pede_lado: false })

  // frentes de serviço e os serviços de cada uma
  const [fRocada, fRemendo, fDrenagem] = await q('obra_frente', (t) =>
    t
      .insert(
        [
          {
            obra_id: OC,
            contrato_id: contrato.id,
            nome: 'Roçada mecanizada',
            layout: 'area_lado',
            executor: 'equipamento',
            ordem: 1
          },
          {
            obra_id: OC,
            contrato_id: contrato.id,
            nome: 'Remendos',
            layout: 'dimensoes',
            ordem: 2
          },
          { obra_id: OC, nome: 'Drenagem', layout: 'extensao_lados', ordem: 3 }
        ],
        { defaultToNull: false }
      )
      .select()
      .order('ordem')
  )
  consv.frente = fRocada.id
  const frenteLayoutRuim = await sb
    .from('obra_frente')
    .insert({ obra_id: OC, nome: 'Layout que não existe', layout: 'tabela' })
  const frenteContratoAlheio = await sb.from('obra_frente').insert({
    obra_id: OC,
    nome: 'Contrato de outra obra',
    layout: 'contagem',
    contrato_id: contratoCampo.id
  })
  const frenteRepetida = await sb
    .from('obra_frente')
    .insert({ obra_id: OC, nome: 'Remendos', layout: 'contagem' })
  const fs = (frente, servicos) =>
    rpc('conserva_frente_servicos_salvar', { _frente_id: frente, _servicos: servicos })
  await fs(fRocada.id, [remendo, rocada])
  const nRocada = await fs(fRocada.id, [rocada])
  await fs(fRemendo.id, [{ item_orcamentario_id: remendo, rotulo: 'Remendo' }])
  await fs(fDrenagem.id, [drenagem, poda])
  const [itemDeOutraObra] = await q('item_orcamentario', (t) =>
    t.select('id').eq('obra_id', obraId).eq('tipo', 'servico_grupo').limit(1)
  )
  const servicoAlheio = await sb.rpc('conserva_frente_servicos_salvar', {
    _frente_id: fDrenagem.id,
    _servicos: [drenagem, itemDeOutraObra.id]
  })
  const daFrente = await q('obra_frente_servico', (t) =>
    t
      .select('frente_id, item_orcamentario_id, rotulo, ordem, obra_id')
      .eq('obra_id', OC)
      .order('ordem')
  )
  check(
    'contratos e frentes: número e nome únicos na obra, layout e contrato conferidos; a lista de serviços é trocada inteira e serviço de outra obra desfaz a troca',
    !!contratoRepetido.error &&
      !!frenteLayoutRuim.error &&
      /Contrato de outra obra/.test(frenteContratoAlheio.error?.message ?? '') &&
      !!frenteRepetida.error &&
      nRocada === 1 &&
      /outra obra/.test(servicoAlheio.error?.message ?? '') &&
      daFrente.length === 4 &&
      daFrente.filter((x) => x.frente_id === fRocada.id).length === 1 &&
      daFrente.find((x) => x.frente_id === fRemendo.id)?.rotulo === 'Remendo' &&
      daFrente
        .filter((x) => x.frente_id === fDrenagem.id)
        .map((x) => x.item_orcamentario_id)
        .join() === [drenagem, poda].join(),
    `${frenteLayoutRuim.error?.code} / ${frenteContratoAlheio.error?.message} / ${servicoAlheio.error?.message} / ${daFrente.length}`
  )

  // lançamentos (web e MCP gravam por producao_salvar)
  const reg = (r) => ({ obra_id: OC, data: iso(ontem), trecho_id: br.id, ...r })
  const salvar = async (r, origem = 'app') =>
    (await rpc('producao_salvar', { _registros: [reg(r)], _origem: origem, _importacao_id: null }))
      .ids[0]
  const tentar = (r, origem = 'app') =>
    sb.rpc('producao_salvar', { _registros: [reg(r)], _origem: origem, _importacao_id: null })
  const lerProd = async (id) =>
    (await q('acompanhamento_producao', (t) => t.select('*').eq('id', id)))[0]
  const motivo = (r) => r.error?.message ?? 'passou'

  const idRocada = await salvar({
    item_orcamentario_id: rocada,
    quantidade: 999,
    posicao_inicio_m: 500,
    posicao_fim_m: 1200,
    lado: 'LD',
    largura_m: 4,
    equipamento_id: tp01.id,
    chuva: true,
    gps: {
      inicio: { lat: -16.7, lng: -49.3047, precisao_m: 6, posicao_m: 520 },
      fim: { lat: -16.7, lng: -49.3113, posicao_m: 1190 }
    }
  })
  const pRocada = await lerProd(idRocada)
  check(
    'extensão × largura: a área em hectares é calculada pelo banco mesmo com a quantidade errada (700 m × 4 m = 0,28 ha)',
    Number(pRocada.quantidade) === 0.28 &&
      Number(pRocada.comprimento_m) === 700 &&
      Number(pRocada.largura_m) === 4 &&
      pRocada.unidade === 'ha' &&
      pRocada.lado === 'LD' &&
      pRocada.chuva === true,
    JSON.stringify([pRocada.quantidade, pRocada.comprimento_m, pRocada.unidade])
  )
  check(
    'lançamento por equipamento: a frente única do serviço é preenchida e a equipe e o encarregado vêm do equipamento',
    pRocada.frente_id === fRocada.id &&
      pRocada.equipamento_id === tp01.id &&
      pRocada.equipe_id === eqC.id &&
      pRocada.encarregado_id === encC.id,
    JSON.stringify([
      pRocada.frente_id === fRocada.id,
      pRocada.equipe_id === eqC.id,
      pRocada.encarregado_id === encC.id
    ])
  )
  check(
    'gps_desvio_m: a maior diferença entre o km lançado e o km pelo celular (20 m)',
    Number(pRocada.gps_desvio_m) === 20 && pRocada.gps?.inicio?.precisao_m === 6,
    String(pRocada.gps_desvio_m)
  )
  const idRocInv = await salvar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 1200,
    posicao_fim_m: 500,
    lado: 'LE',
    largura_m: 3.5,
    equipamento_id: tp01.id,
    equipe_id: eqC2.id,
    gps: {
      inicio: { lat: -16.7, lng: -49.31, posicao_m: 1210 },
      fim: { lat: -16.7, lng: -49.3, posicao_m: 470 }
    }
  })
  const pRocInv = await lerProd(idRocInv)
  const idRocSemGps = await salvar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 0,
    posicao_fim_m: 100,
    lado: 'LD',
    largura_m: 4,
    equipamento_id: tp01.id,
    gps: { inicio: { lat: -16.7, lng: -49.3 } }
  })
  const pRocSemGps = await lerProd(idRocSemGps)
  check(
    'lançamento no sentido contrário: a faixa é gravada em ordem crescente, a equipe informada vale e o desvio usa o melhor pareamento; sem posição do celular, desvio nulo',
    Number(pRocInv.posicao_inicio_m) === 500 &&
      Number(pRocInv.posicao_fim_m) === 1200 &&
      Number(pRocInv.quantidade) === 0.245 &&
      pRocInv.equipe_id === eqC2.id &&
      Number(pRocInv.gps_desvio_m) === 30 &&
      pRocSemGps.gps_desvio_m === null &&
      !!pRocSemGps.gps,
    JSON.stringify([
      pRocInv.posicao_inicio_m,
      pRocInv.quantidade,
      pRocInv.gps_desvio_m,
      pRocSemGps.gps_desvio_m
    ])
  )

  const idRemendo = await salvar({
    item_orcamentario_id: remendo,
    quantidade: 0,
    posicao_inicio_m: 1500,
    lado: 'LE',
    faixa: ' F2 ',
    comprimento_m: 3,
    largura_m: 1.2,
    espessura_m: 0.05,
    equipe_id: eqC2.id
  })
  const pRemendo = await lerProd(idRemendo)
  const idRemendoFim = await salvar({
    item_orcamentario_id: remendo,
    posicao_inicio_m: 2129,
    lado: 'LE',
    faixa: 'F1',
    comprimento_m: 10,
    largura_m: 1,
    espessura_m: 0.04
  })
  const pRemendoFim = await lerProd(idRemendoFim)
  check(
    'dimensões: toneladas com fator 2,4 (3 × 1,2 × 0,05 × 2,4 = 0,432 t); a posição final é a inicial mais o comprimento, sem passar do fim do local',
    Number(pRemendo.quantidade) === 0.432 &&
      Number(pRemendo.posicao_fim_m) === 1503 &&
      pRemendo.faixa === 'F2' &&
      pRemendo.frente_id === fRemendo.id &&
      pRemendo.unidade === 't' &&
      Number(pRemendoFim.quantidade) === 0.96 &&
      Number(pRemendoFim.posicao_fim_m) === 2130.1,
    JSON.stringify([
      pRemendo.quantidade,
      pRemendo.posicao_fim_m,
      pRemendoFim.quantidade,
      pRemendoFim.posicao_fim_m
    ])
  )
  const idDren = await salvar({
    item_orcamentario_id: drenagem,
    quantidade: 1,
    posicao_inicio_m: 1350.5,
    posicao_fim_m: 1000,
    lado: 'LD'
  })
  const pDren = await lerProd(idDren)
  const idPoda = await salvar({ item_orcamentario_id: poda, quantidade: 7, posicao_inicio_m: 1800 })
  const pPoda = await lerProd(idPoda)
  check(
    'extensão: metros pela diferença das posições (350,5 m); contagem: a quantidade digitada num ponto do eixo',
    Number(pDren.quantidade) === 350.5 &&
      Number(pDren.comprimento_m) === 350.5 &&
      pDren.frente_id === fDrenagem.id &&
      Number(pPoda.quantidade) === 7 &&
      Number(pPoda.posicao_inicio_m) === 1800 &&
      Number(pPoda.posicao_fim_m) === 1800 &&
      pPoda.comprimento_m === null,
    JSON.stringify([pDren.quantidade, pPoda.quantidade, pPoda.posicao_fim_m])
  )
  const idComum = await salvar({
    item_orcamentario_id: comum,
    quantidade: 12.5,
    trecho_id: null,
    largura_m: 9,
    comprimento_m: 9
  })
  const pComum = await lerProd(idComum)
  check(
    'forma "quantidade": continua a digitada, sem frente, sem lado e sem conta (as medidas enviadas não mudam o número)',
    Number(pComum.quantidade) === 12.5 &&
      pComum.frente_id === null &&
      pComum.lado === null &&
      pComum.chuva === false &&
      pComum.gps_desvio_m === null &&
      pComum.trecho_id === null,
    JSON.stringify([pComum.quantidade, pComum.frente_id])
  )

  const semLado = await tentar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 0,
    posicao_fim_m: 100,
    largura_m: 4,
    equipamento_id: tp01.id
  })
  const ladoQueNaoTem = await tentar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 0,
    posicao_fim_m: 100,
    largura_m: 4,
    lado: 'CC',
    equipamento_id: tp01.id
  })
  const ladoInvalido = await tentar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 0,
    posicao_fim_m: 100,
    largura_m: 4,
    lado: 'Sul',
    equipamento_id: tp01.id
  })
  check(
    'lado: obrigatório quando o serviço pede; lado que o local não tem e lado fora de LD, CC e LE são recusados',
    /Informe o lado/.test(motivo(semLado)) &&
      /não tem o lado CC/.test(motivo(ladoQueNaoTem)) &&
      !!ladoInvalido.error,
    `${motivo(semLado)} / ${motivo(ladoQueNaoTem)} / ${ladoInvalido.error?.code}`
  )
  const semLargura = await tentar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 0,
    posicao_fim_m: 100,
    lado: 'LD',
    equipamento_id: tp01.id
  })
  const semPosFinal = await tentar({
    item_orcamentario_id: drenagem,
    posicao_inicio_m: 100,
    lado: 'LD'
  })
  const mesmaPosicao = await tentar({
    item_orcamentario_id: drenagem,
    posicao_inicio_m: 100,
    posicao_fim_m: 100,
    lado: 'LD'
  })
  const emArea = await tentar({ item_orcamentario_id: drenagem, trecho_id: patioC.id, lado: 'LD' })
  const semDimensao = await tentar({
    item_orcamentario_id: remendo,
    posicao_inicio_m: 100,
    lado: 'LE',
    faixa: 'F1',
    comprimento_m: 3,
    largura_m: 1
  })
  const semFaixa = await tentar({
    item_orcamentario_id: remendo,
    posicao_inicio_m: 100,
    lado: 'LE',
    comprimento_m: 3,
    largura_m: 1,
    espessura_m: 0.05
  })
  const medidaZero = await tentar({
    item_orcamentario_id: remendo,
    posicao_inicio_m: 100,
    lado: 'LE',
    faixa: 'F1',
    comprimento_m: 3,
    largura_m: 0,
    espessura_m: 0.05
  })
  const foraDoLocal = await tentar({
    item_orcamentario_id: drenagem,
    posicao_inicio_m: 2000,
    posicao_fim_m: 2500,
    lado: 'LD'
  })
  const contagemSemQtd = await tentar({ item_orcamentario_id: poda, posicao_inicio_m: 100 })
  check(
    'medida incompleta é recusada: sem largura, sem posição final, posições iguais, local em área, sem espessura, sem faixa, medida zero, fora do local e contagem sem quantidade',
    /largura/.test(motivo(semLargura)) &&
      !!semPosFinal.error &&
      /diferente da inicial/.test(motivo(mesmaPosicao)) &&
      !!emArea.error &&
      /espessura/.test(motivo(semDimensao)) &&
      /faixa/.test(motivo(semFaixa)) &&
      !!medidaZero.error &&
      /fora do trecho/i.test(motivo(foraDoLocal)) &&
      /quantidade/.test(motivo(contagemSemQtd)),
    [
      semLargura,
      semPosFinal,
      mesmaPosicao,
      emArea,
      semDimensao,
      semFaixa,
      medidaZero,
      foraDoLocal,
      contagemSemQtd
    ]
      .map((r) => motivo(r).slice(0, 34))
      .join(' | ')
  )
  const semEquipamento = await tentar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 0,
    posicao_fim_m: 100,
    largura_m: 4,
    lado: 'LD'
  })
  const equipamentoAlheio = await tentar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 0,
    posicao_fim_m: 100,
    largura_m: 4,
    lado: 'LD',
    equipamento_id: tpOutraObra.id
  })
  const equipamentoInativo = await tentar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 0,
    posicao_fim_m: 100,
    largura_m: 4,
    lado: 'LD',
    equipamento_id: tpInativo.id
  })
  check(
    'equipamento: frente que lança por equipamento exige um; o de outra obra e o inativo são recusados',
    /lança por equipamento/.test(motivo(semEquipamento)) &&
      /Equipamento de outra obra/.test(motivo(equipamentoAlheio)) &&
      /inativo/.test(motivo(equipamentoInativo)),
    `${motivo(semEquipamento)} / ${motivo(equipamentoAlheio)} / ${motivo(equipamentoInativo)}`
  )
  // na importação da planilha do cliente, a equipe vale no lugar do equipamento (o histórico foi lançado por equipe)
  const idImportado = await salvar(
    {
      item_orcamentario_id: rocada,
      posicao_inicio_m: 0,
      posicao_fim_m: 100,
      largura_m: 4,
      lado: 'LD',
      equipe_id: eqC.id
    },
    'importacao'
  )
  const pImportado = await lerProd(idImportado)
  const importadoSemEquipe = await tentar(
    {
      item_orcamentario_id: rocada,
      posicao_inicio_m: 0,
      posicao_fim_m: 100,
      largura_m: 4,
      lado: 'LD'
    },
    'importacao'
  )
  check(
    'importação: na frente por equipamento a equipe vale no lugar do equipamento; sem os dois, recusa',
    pImportado.equipe_id === eqC.id &&
      pImportado.equipamento_id === null &&
      pImportado.origem === 'importacao' &&
      /na importação, a equipe/.test(motivo(importadoSemEquipe)),
    `${pImportado.equipe_id === eqC.id} / ${motivo(importadoSemEquipe)}`
  )
  await q('acompanhamento_producao', (t) => t.delete().eq('id', idImportado).select('id'))
  // o mesmo serviço em duas frentes: o lançamento diz a frente
  await q('obra_frente_servico', (t) =>
    t.insert({ frente_id: fRemendo.id, item_orcamentario_id: poda, obra_id: OC }).select()
  )
  const semFrente = await tentar({
    item_orcamentario_id: poda,
    quantidade: 3,
    posicao_inicio_m: 200
  })
  const frenteErrada = await tentar({
    item_orcamentario_id: poda,
    quantidade: 3,
    posicao_inicio_m: 200,
    frente_id: fRocada.id
  })
  const idPodaFrente = await salvar({
    item_orcamentario_id: poda,
    quantidade: 3,
    posicao_inicio_m: 200,
    frente_id: fRemendo.id
  })
  const [frenteCampo] = await q('obra_frente', (t) =>
    t.insert({ obra_id: obraCampo.id, nome: 'Frente de outra obra', layout: 'contagem' }).select()
  )
  const frenteAlheia = await tentar({
    item_orcamentario_id: poda,
    quantidade: 3,
    posicao_inicio_m: 200,
    frente_id: frenteCampo.id
  })
  check(
    'frente: obrigatória quando o serviço está em mais de uma; a que não tem o serviço e a de outra obra são recusadas',
    /mais de uma frente/.test(motivo(semFrente)) &&
      /não está na frente/.test(motivo(frenteErrada)) &&
      /Frente de outra obra/.test(motivo(frenteAlheia)) &&
      (await lerProd(idPodaFrente)).frente_id === fRemendo.id,
    `${motivo(semFrente)} / ${motivo(frenteErrada)} / ${motivo(frenteAlheia)}`
  )
  await q('obra_frente_servico', (t) =>
    t.delete().eq('frente_id', fRemendo.id).eq('item_orcamentario_id', poda).select()
  )
  const impSemLado = await tentar(
    { item_orcamentario_id: drenagem, posicao_inicio_m: 0, posicao_fim_m: 100 },
    'importacao'
  )
  const idImp = await salvar(
    {
      item_orcamentario_id: drenagem,
      quantidade: 77,
      posicao_inicio_m: 0,
      posicao_fim_m: 120,
      lado: 'LE'
    },
    'importacao'
  )
  const pImp = await lerProd(idImp)
  check(
    'importação segue as mesmas regras da medida (sem lado recusa; com as medidas, a quantidade é a calculada)',
    /Informe o lado/.test(motivo(impSemLado)) &&
      pImp.origem === 'importacao' &&
      Number(pImp.quantidade) === 120,
    `${motivo(impSemLado)} / ${pImp.quantidade}`
  )

  // edição: a chave que não vem fica; a que vem nula limpa; a quantidade continua a da medida
  const editar = (id, r) =>
    sb.rpc('producao_salvar', {
      _registros: [{ ...reg(r), id }],
      _origem: 'app',
      _importacao_id: null
    })
  const edSemChaves = await editar(idRocada, {
    item_orcamentario_id: rocada,
    quantidade: 5,
    posicao_inicio_m: 500,
    posicao_fim_m: 1200,
    obs: 'conferido'
  })
  const pEd1 = await lerProd(idRocada)
  const edLargura = await editar(idRocada, {
    item_orcamentario_id: rocada,
    quantidade: 5,
    posicao_inicio_m: 500,
    posicao_fim_m: 1300,
    largura_m: 5,
    chuva: false
  })
  const pEd2 = await lerProd(idRocada)
  const edSemLado = await editar(idRocada, {
    item_orcamentario_id: rocada,
    posicao_inicio_m: 500,
    posicao_fim_m: 1300,
    lado: null
  })
  const edQtdDireta = await sb
    .from('acompanhamento_producao')
    .update({ quantidade: 99 })
    .eq('id', idRocada)
    .select('quantidade')
  const edGps = await editar(idRocada, {
    item_orcamentario_id: rocada,
    posicao_inicio_m: 500,
    posicao_fim_m: 1300,
    gps: null
  })
  const pEd3 = await lerProd(idRocada)
  check(
    'edição sem as chaves novas não apaga a medida (tela antiga) e a quantidade continua a calculada',
    !edSemChaves.error &&
      Number(pEd1.quantidade) === 0.28 &&
      pEd1.lado === 'LD' &&
      Number(pEd1.largura_m) === 4 &&
      pEd1.equipamento_id === tp01.id &&
      pEd1.equipe_id === eqC.id &&
      pEd1.chuva === true &&
      !!pEd1.gps &&
      pEd1.frente_id === fRocada.id &&
      pEd1.obs === 'conferido',
    `${edSemChaves.error?.message ?? ''} ${JSON.stringify([pEd1.quantidade, pEd1.lado, pEd1.largura_m, pEd1.chuva])}`
  )
  check(
    'edição com a medida: a quantidade é refeita (800 m × 5 m = 0,4 ha); lado nulo é recusado; quantidade direta na tabela volta à calculada; gps nulo limpa o desvio',
    !edLargura.error &&
      Number(pEd2.quantidade) === 0.4 &&
      pEd2.chuva === false &&
      Number(pEd2.gps_desvio_m) === 110 &&
      /Informe o lado/.test(motivo(edSemLado)) &&
      Number(edQtdDireta.data?.[0]?.quantidade) === 0.4 &&
      !edGps.error &&
      pEd3.gps === null &&
      pEd3.gps_desvio_m === null &&
      pEd3.lado === 'LD',
    `${motivo(edLargura)} / ${pEd2.quantidade} / ${pEd2.gps_desvio_m} / ${motivo(edSemLado)} / ${edQtdDireta.data?.[0]?.quantidade} / ${motivo(edGps)}`
  )

  // a view que as telas leem: colunas novas no fim, sem o gps
  const [vRocada] = await q('vw_acompanhamento_producao_enriquecida', (t) =>
    t.select('*').eq('id', idRocInv)
  )
  const [vRemendo] = await q('vw_acompanhamento_producao_enriquecida', (t) =>
    t.select('*').eq('id', idRemendo)
  )
  const colunasView = Object.keys(vRocada)
  check(
    'view da produção: frente, contrato, equipamento, lado com o nome da rodovia, faixa, medidas, chuva e desvio do GPS no fim (antes da demanda atendida, da 0082); o gps não sai',
    vRocada.frente_nome === 'Roçada mecanizada' &&
      vRocada.frente_layout === 'area_lado' &&
      vRocada.contrato_numero === '10' &&
      vRocada.equipamento_apelido === 'TP 01' &&
      vRocada.equipamento_prefixo === `TR1-${STAMP}` &&
      vRocada.lado === 'LE' &&
      vRocada.lado_rotulo === 'Norte' &&
      Number(vRocada.largura_m) === 3.5 &&
      vRocada.chuva === false &&
      Number(vRocada.gps_desvio_m) === 30 &&
      vRocada.tem_gps === true &&
      vRemendo.faixa === 'F2' &&
      Number(vRemendo.espessura_m) === 0.05 &&
      vRemendo.tem_gps === false &&
      vRemendo.frente === '(sem frente)' &&
      !colunasView.includes('gps') &&
      colunasView.indexOf('externo_id') < colunasView.indexOf('frente_id') &&
      colunasView.slice(-5).join() ===
        'tem_gps,divergente_siga,demanda_item_id,demanda_tipo,demanda_numero',
    JSON.stringify([
      vRocada.frente_nome,
      vRocada.contrato_numero,
      vRocada.equipamento_apelido,
      vRocada.lado_rotulo,
      colunasView.slice(-3)
    ])
  )

  // app de campo: catálogo, eixos e envio com e sem `medida`
  const cat = await rpc('campo_catalogo', { _obra_id: OC })
  const catRocada = cat.servicos_medida.find((s) => s.id === rocada)
  const catFrente = cat.frentes.find((f) => f.id === fRocada.id)
  const catLocal = cat.locais.find((l) => l.id === br.id)
  check(
    'catálogo do app: o serviço com medida sai da lista antiga e vai para servicos_medida, com a forma, o fator e o que o formulário pede',
    cat.obra.modalidade === 'conserva' &&
      cat.servicos.length === 1 &&
      cat.servicos[0].id === comum &&
      !('modo_medicao' in cat.servicos[0]) &&
      cat.servicos_medida.length === 4 &&
      catRocada?.modo_medicao === 'extensao_largura' &&
      catRocada?.medida_fator === 0.0001 &&
      catRocada?.pede_lado === true &&
      catRocada?.pede_chuva === true &&
      catRocada?.pede_gps === true &&
      catRocada?.pede_faixa === false &&
      catRocada?.unidade === 'ha' &&
      catRocada?.exige_local === true &&
      catRocada?.modo_lancamento === 'quantidade',
    JSON.stringify({
      servicos: cat.servicos.length,
      medida: cat.servicos_medida.map((s) => s.modo_medicao)
    })
  )
  check(
    'catálogo do app: frentes ativas com contrato, layout, executor e serviços; equipamentos ativos com apelido; lados e versão do eixo no local',
    cat.frentes.length === 3 &&
      catFrente?.contrato?.numero === '10' &&
      catFrente?.layout === 'area_lado' &&
      catFrente?.executor === 'equipamento' &&
      catFrente?.servicos.join() === rocada &&
      cat.frentes.find((f) => f.id === fRemendo.id)?.rotulos?.[remendo] === 'Remendo' &&
      cat.frentes.find((f) => f.id === fDrenagem.id)?.contrato === null &&
      cat.equipamentos.length === 1 &&
      cat.equipamentos[0].apelido === 'TP 01' &&
      cat.equipamentos[0].prefixo === `TR1-${STAMP}` &&
      cat.equipamentos[0].tipo === 'trator' &&
      cat.equipamentos[0].equipe_id === eqC.id &&
      catLocal?.lado_rotulos?.LD === 'Sul' &&
      /^[0-9a-f]{12}$/.test(catLocal?.eixo_versao ?? '') &&
      cat.locais.find((l) => l.id === patioC.id)?.eixo_versao === null &&
      !('pontos' in catLocal),
    JSON.stringify({
      frentes: cat.frentes.length,
      equipamentos: cat.equipamentos,
      local: [catLocal?.lado_rotulos, catLocal?.eixo_versao]
    })
  )
  const eixos = await rpc('campo_eixos', { _obra_id: OC })
  check(
    'campo_eixos: o traçado reamostrado e os marcos de cada eixo, com a mesma versão do catálogo',
    eixos.length === 1 &&
      eixos[0].trecho_id === br.id &&
      eixos[0].versao === catLocal.eixo_versao &&
      eixos[0].passo_m === 50 &&
      eixos[0].pontos.length === 44 &&
      eixos[0].comprimento_m === 2130.1 &&
      eixos[0].geometry_sentido === 'natural' &&
      eixos[0].marcos.length === 3 &&
      eixos[0].marcos[1].km === 191 &&
      eixos[0].marcos[1].posicao_m === 1000 &&
      Math.abs(eixos[0].marcos[1].dist_m - 1000) < 2,
    JSON.stringify({ n: eixos.length, versao: eixos[0]?.versao, marcos: eixos[0]?.marcos })
  )
  await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: marcos.slice(0, 2) })
  const catDepois = await rpc('campo_catalogo', { _obra_id: OC })
  await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: marcos })
  check(
    'a versão do eixo muda quando os marcos mudam (o app busca o eixo de novo)',
    catDepois.locais.find((l) => l.id === br.id).eixo_versao !== catLocal.eixo_versao &&
      catDepois.versao !== cat.versao
  )

  const uuid = () => crypto.randomUUID()
  const [u1, u2, u3, u4] = [uuid(), uuid(), uuid(), uuid()]
  const envio = (u, r) => ({ app_uuid: u, obra_id: OC, data: iso(ontem), trecho_id: br.id, ...r })
  const sync = (regs) => rpc('campo_sync_producao', { _registros: regs })
  const lerApp = async (u) =>
    (await q('acompanhamento_producao', (t) => t.select('*').eq('app_uuid', u)))[0]
  const s1 = await sync([
    envio(u1, {
      item_orcamentario_id: rocada,
      quantidade: 1,
      posicao_inicio_m: 0,
      posicao_fim_m: 250,
      medida: {
        lado: 'LE',
        largura_m: 3.5,
        equipamento_id: tp01.id,
        chuva: true,
        gps: { inicio: { lat: -16.7, lng: -49.3, posicao_m: 10 } }
      }
    }),
    envio(u2, {
      item_orcamentario_id: rocada,
      quantidade: 1,
      posicao_inicio_m: 0,
      posicao_fim_m: 250
    }),
    envio(u3, { item_orcamentario_id: comum, quantidade: 8, trecho_id: null }),
    envio(u4, {
      item_orcamentario_id: remendo,
      posicao_inicio_m: 300,
      medida: { lado: 'LD', faixa: 'F1', comprimento_m: 2, largura_m: 1, espessura_m: 0.05 }
    })
  ])
  const a1 = await lerApp(u1)
  const a3 = await lerApp(u3)
  const a4 = await lerApp(u4)
  check(
    'envio do app com `medida`: quantidade calculada, frente, equipamento, lado, chuva e GPS gravados; sem `medida` num serviço com medida é recusado com o motivo',
    s1.aceitos.length === 3 &&
      s1.rejeitados.length === 1 &&
      s1.rejeitados[0].app_uuid === u2 &&
      /Informe (a largura|o lado)/.test(s1.rejeitados[0].motivo) &&
      a1.origem === 'campo' &&
      Number(a1.quantidade) === 0.0875 &&
      a1.lado === 'LE' &&
      Number(a1.largura_m) === 3.5 &&
      a1.frente_id === fRocada.id &&
      a1.equipamento_id === tp01.id &&
      a1.equipe_id === eqC.id &&
      a1.chuva === true &&
      Number(a1.gps_desvio_m) === 10 &&
      Number(a4.quantidade) === 0.24 &&
      Number(a4.posicao_fim_m) === 302 &&
      a4.frente_id === fRemendo.id,
    JSON.stringify({
      s1,
      a1: [a1?.quantidade, a1?.lado, a1?.gps_desvio_m],
      a4: [a4?.quantidade, a4?.posicao_fim_m]
    })
  )
  check(
    'envio do app sem `medida` num serviço de quantidade continua igual',
    a3.origem === 'campo' &&
      Number(a3.quantidade) === 8 &&
      a3.frente_id === null &&
      a3.lado === null &&
      a3.chuva === false &&
      a3.gps === null,
    JSON.stringify([a3?.quantidade, a3?.frente_id])
  )
  const s2 = await sync([
    envio(u1, {
      item_orcamentario_id: rocada,
      quantidade: 5,
      posicao_inicio_m: 0,
      posicao_fim_m: 250,
      obs: 'reenviado pelo app antigo'
    }),
    envio(u3, { item_orcamentario_id: comum, quantidade: 9, trecho_id: null })
  ])
  const b1 = await lerApp(u1)
  const b3 = await lerApp(u3)
  check(
    'reenvio do app sem `medida` não apaga as colunas novas (app antigo) e, no serviço de quantidade, muda a quantidade como sempre',
    s2.aceitos.length === 2 &&
      Number(b1.quantidade) === 0.0875 &&
      b1.lado === 'LE' &&
      Number(b1.largura_m) === 3.5 &&
      b1.equipamento_id === tp01.id &&
      b1.equipe_id === eqC.id &&
      b1.chuva === true &&
      !!b1.gps &&
      b1.obs === 'reenviado pelo app antigo' &&
      b1.id === a1.id &&
      Number(b3.quantidade) === 9,
    JSON.stringify({
      s2,
      b1: [b1?.quantidade, b1?.lado, b1?.largura_m, b1?.chuva],
      b3: b3?.quantidade
    })
  )
  const s3 = await sync([
    envio(u1, {
      item_orcamentario_id: rocada,
      posicao_inicio_m: 0,
      posicao_fim_m: 400,
      medida: { lado: 'LD', largura_m: 2, equipamento_id: tp01.id }
    })
  ])
  const c1 = await lerApp(u1)
  check(
    'reenvio do app com `medida`: as colunas novas são as que vieram (a chuva e o gps que não vieram saem) e a quantidade é refeita',
    s3.aceitos.length === 1 &&
      Number(c1.quantidade) === 0.08 &&
      c1.lado === 'LD' &&
      Number(c1.largura_m) === 2 &&
      c1.chuva === false &&
      c1.gps === null &&
      c1.gps_desvio_m === null,
    JSON.stringify([c1?.quantidade, c1?.lado, c1?.chuva, c1?.gps])
  )

  // cascatas: excluir a frente ou o equipamento só zera a coluna do lançamento
  const [fTemp] = await q('obra_frente', (t) =>
    t.insert({ obra_id: OC, nome: 'Frente temporária', layout: 'contagem' }).select()
  )
  await fs(fTemp.id, [poda])
  const idTemp = await salvar({
    item_orcamentario_id: poda,
    quantidade: 2,
    posicao_inicio_m: 50,
    frente_id: fTemp.id
  })
  await q('obra_frente', (t) => t.delete().eq('id', fTemp.id).select('id'))
  const pTemp = await lerProd(idTemp)
  const [tpTemp] = await q('obra_equipamento', (t) =>
    t.insert({ obra_id: OC, veiculo_id: trator2.id, apelido: 'TP 02', equipe_id: eqC2.id }).select()
  )
  const idTemp2 = await salvar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 1900,
    posicao_fim_m: 2000,
    lado: 'LD',
    largura_m: 4,
    equipamento_id: tpTemp.id
  })
  await q('obra_equipamento', (t) => t.delete().eq('id', tpTemp.id).select('id'))
  const pTemp2 = await lerProd(idTemp2)
  check(
    'excluir a frente ou o equipamento não derruba o lançamento: a coluna fica vazia e a quantidade continua',
    pTemp.frente_id === null &&
      Number(pTemp.quantidade) === 2 &&
      pTemp2.equipamento_id === null &&
      pTemp2.frente_id === fRocada.id &&
      pTemp2.equipe_id === eqC2.id &&
      Number(pTemp2.quantidade) === 0.04,
    JSON.stringify([pTemp.frente_id, pTemp2.equipamento_id, pTemp2.quantidade])
  )
  await q('acompanhamento_producao', (t) => t.delete().in('id', [idTemp, idTemp2]).select('id'))

  // vaga sem trator fixo: o TP existe sem veículo da frota; o app recebe o apelido e o lançamento usa a vaga
  const [tpVaga] = await q('obra_equipamento', (t) =>
    t.insert({ obra_id: OC, veiculo_id: null, apelido: 'TP 05', equipe_id: eqC2.id }).select()
  )
  const catVaga = await rpc('campo_catalogo', { _obra_id: OC })
  const vagaNoApp = catVaga.equipamentos.find((x) => x.id === tpVaga.id)
  const idVaga = await salvar({
    item_orcamentario_id: rocada,
    posicao_inicio_m: 1700,
    posicao_fim_m: 1800,
    lado: 'LD',
    largura_m: 4,
    equipamento_id: tpVaga.id
  })
  const pVaga = await lerProd(idVaga)
  check(
    'equipamento sem veículo fixo: a vaga (TP 05) entra no catálogo do app só com o apelido e o lançamento fica nela, com a equipe dela',
    vagaNoApp?.apelido === 'TP 05' &&
      vagaNoApp?.prefixo === null &&
      vagaNoApp?.tipo === null &&
      vagaNoApp?.equipe_id === eqC2.id &&
      pVaga.equipamento_id === tpVaga.id &&
      pVaga.equipe_id === eqC2.id &&
      Number(pVaga.quantidade) === 0.04,
    JSON.stringify({ vagaNoApp, prod: [pVaga.equipamento_id, pVaga.equipe_id, pVaga.quantidade] })
  )
  await q('acompanhamento_producao', (t) => t.delete().eq('id', idVaga).select('id'))
  await q('obra_equipamento', (t) => t.delete().eq('id', tpVaga.id).select('id'))

  // prontidão da obra de conserva
  const pr = await rpc('obra_prontidao', { _obra_id: OC })
  const et = (k) => pr.etapas.find((e) => e.chave === k)
  check(
    'prontidão da conserva: etapas próprias (frentes, forma de medir, equipes, locais, equipamentos, tipos de demanda), sem planilha de venda, composição, plano nem linha de base',
    pr.etapas.map((e) => e.chave).join() ===
      'frentes,medicao,equipes,locais,equipamentos,demandas,campo,producao' &&
      et('frentes').situacao === 'ok' &&
      et('medicao').situacao === 'aviso' &&
      et('medicao').itens.length === 1 &&
      et('medicao').itens[0].id === comum &&
      et('equipes').situacao === 'aviso' &&
      et('locais').situacao === 'ok' &&
      et('equipamentos').situacao === 'ok' &&
      et('producao').situacao === 'ok' &&
      et('producao').rota === '/acompanhamento/conserva',
    JSON.stringify(pr.etapas.map((e) => [e.chave, e.situacao, e.resumo]))
  )
  await q('obra_trecho', (t) => t.update({ lado_rotulos: null }).eq('id', br.id).select('id'))
  const prSemLados = await rpc('obra_prontidao', { _obra_id: OC })
  await q('obra_trecho', (t) =>
    t
      .update({ lado_rotulos: { LD: 'Sul', LE: 'Norte' } })
      .eq('id', br.id)
      .select('id')
  )
  await q('obra_equipamento', (t) => t.update({ ativo: false }).eq('id', tp01.id).select('id'))
  const prSemEquip = await rpc('obra_prontidao', { _obra_id: OC })
  await q('obra_equipamento', (t) => t.update({ ativo: true }).eq('id', tp01.id).select('id'))
  const etDe = (p, k) => p.etapas.find((e) => e.chave === k)
  check(
    'prontidão da conserva: eixo sem lados com serviço que pede o lado e frente por equipamento sem equipamento ativo são pendências',
    etDe(prSemLados, 'locais').situacao === 'pendente' &&
      /lado/.test(etDe(prSemLados, 'locais').resumo) &&
      etDe(prSemEquip, 'equipamentos').situacao === 'pendente',
    `${etDe(prSemLados, 'locais').resumo} / ${etDe(prSemEquip, 'equipamentos').resumo}`
  )
  const prObra = await rpc('obra_prontidao', { _obra_id: obraId })
  check(
    'prontidão da obra comum não muda (planilha de venda, composições, plano, linha de base)',
    ['orcamento', 'composicoes', 'plano', 'linha_base'].every((k) =>
      prObra.etapas.some((e) => e.chave === k)
    ) && !prObra.etapas.some((e) => ['frentes', 'medicao', 'equipamentos'].includes(e.chave)),
    prObra.etapas.map((e) => e.chave).join()
  )

  Object.assign(consv, {
    equipamento: tp01.id,
    ids: { rocada, remendo, comum, idRocada, br: br.id, fRemendo: fRemendo.id, eqC: eqC.id }
  })
}

// ── 15. Demandas do cliente (migração 0082): tipos, demanda com itens, prazo, importação, atendimento, app e alerta ─
// Na obra de conserva da seção 14 (BR-060, km 190 a 192,13, lados Sul e Norte). Fica antes da seção 11, que confere
// o acesso às tabelas e funções daqui.
const dem = {}
{
  const OC = obraCons.id
  const BR = consv.trecho
  const godId = auth.user.id
  // JPEG de 1 × 1 (o bucket só aceita imagem)
  const JPEG = Uint8Array.from(
    Buffer.from(
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
      'base64'
    )
  )
  const subir = async () => {
    const key = `${empresa.id}/${OC}/demanda/${crypto.randomUUID()}.jpg`
    const up = await sb.storage
      .from('acompanhamento-fotos')
      .upload(key, new Blob([JPEG], { type: 'image/jpeg' }), {
        contentType: 'image/jpeg',
        upsert: false
      })
    if (up.error) throw new Error(`upload da foto: ${up.error.message}`)
    return key
  }
  const motivo = (r) => r.error?.message ?? 'passou'
  const itensDe = (demandaId) =>
    q('vw_demanda_item', (t) => t.select('*').eq('demanda_id', demandaId).order('ordem'))
  const resumo = async (id) => (await q('vw_demanda_resumo', (t) => t.select('*').eq('id', id)))[0]
  const etapaDemandas = async () =>
    (await rpc('obra_prontidao', { _obra_id: OC })).etapas.find((e) => e.chave === 'demandas')
  const isoZ = (v) => (v ? new Date(v).toISOString() : null)

  // tipos de demanda da obra
  const etSemTipo = await etapaDemandas()
  const t1 = await rpc('demanda_tipos_salvar', {
    _obra_id: OC,
    _tipos: [
      { nome: 'TRO', descricao: 'Ocorrência do fiscal', prazo_horas: 24, ordem: 1 },
      { nome: 'RTA', prazo_horas: 72, ordem: 2 },
      { nome: 'CCO', ordem: 3 }
    ]
  })
  const t2 = await rpc('demanda_tipos_salvar', {
    _obra_id: OC,
    _tipos: [{ nome: ' tro ', descricao: 'Termo de registro de ocorrência' }]
  })
  const tipoFracao = await sb.rpc('demanda_tipos_salvar', {
    _obra_id: OC,
    _tipos: [{ nome: 'X', prazo_horas: 1.5 }]
  })
  const tipoSemNome = await sb.rpc('demanda_tipos_salvar', {
    _obra_id: OC,
    _tipos: [{ descricao: 'sem nome' }]
  })
  const tro = t2.find((t) => t.nome === 'TRO')
  const etComTipo = await etapaDemandas()
  check(
    'demandas: tipos da obra (sem id, o mesmo nome em qualquer caixa altera; prazo em horas inteiras; nome obrigatório)',
    t1.length === 3 &&
      t2.length === 3 &&
      tro?.prazo_horas === 24 &&
      tro?.descricao === 'Termo de registro de ocorrência' &&
      /horas inteiras/.test(motivo(tipoFracao)) &&
      /nome/.test(motivo(tipoSemNome)),
    JSON.stringify({
      t2: t2.map((t) => [t.nome, t.prazo_horas]),
      fracao: motivo(tipoFracao),
      semNome: motivo(tipoSemNome)
    })
  )
  check(
    'prontidão da conserva: "Tipos de demanda" é aviso sem tipo e ok com os tipos (nunca pendência)',
    etSemTipo?.situacao === 'aviso' &&
      etComTipo?.situacao === 'ok' &&
      /TRO \(24 h\)/.test(etComTipo?.resumo ?? '') &&
      etComTipo?.rota === '/acompanhamento/conserva/demandas',
    `${etSemTipo?.situacao} / ${etComTipo?.situacao} — ${etComTipo?.resumo}`
  )

  // demanda feita à mão, com itens: posição pelo km, ponto, item sem local
  const ev1 = await subir()
  const idTro = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo: 'tro',
      numero: ' 22712026 ',
      origem: 'Fiscal',
      recebida_em: '2026-11-10',
      prazo_em: '2026-11-11',
      itens: [
        {
          grupo: 'Equipe Roçada',
          equipe_id: consv.ids.eqC,
          trecho_id: BR,
          lado: 'ld',
          lado_texto: 'SUL',
          km_inicial: 190.9,
          km_final: 190.4,
          elemento: 'VEGETAÇÃO ALTA',
          acao: 'ROÇAR',
          evidencias: [{ storage_key: ev1, mime: 'image/jpeg', size_bytes: JPEG.length }]
        },
        {
          grupo: 'Equipe EPS',
          trecho_id: BR,
          km_inicial: 191.25,
          elemento: 'PLACA',
          acao: 'SUBSTITUIÇÃO',
          detalhe: 'Tipo: PARE · Dimensão: 0,60 m',
          extras: { TIPO: 'PARE', DIMENSAO: '0,60' },
          prazo_em: '2030-01-10T10:00:00-03:00'
        },
        { local_texto: 'BR 999', lado_texto: 'NÃO CONSTA', km_texto: '12,5', elemento: 'BURACO' }
      ]
    }
  })
  let [i1, i2, i3] = await itensDe(idTro)
  check(
    'demanda à mão: número sem espaços, posição pelo km na numeração do local (crescente), ponto sem a final, lado com o nome da rodovia, evidência ligada, item sem local guarda o texto',
    i1?.numero === '22712026' &&
      i1?.tipo_nome === 'TRO' &&
      Number(i1?.posicao_inicio_m) === 400 &&
      Number(i1?.posicao_fim_m) === 900 &&
      i1?.km_texto === '190,9 a 190,4' &&
      i1?.lado === 'LD' &&
      i1?.lado_rotulo === 'Sul' &&
      i1?.lado_texto === 'SUL' &&
      i1?.equipe_nome === 'Roçada 1' &&
      i1?.fotos_evidencia === 1 &&
      Number(i2?.posicao_inicio_m) === 1250 &&
      i2?.posicao_fim_m === null &&
      i2?.extras?.TIPO === 'PARE' &&
      i2?.km_texto === '191,25' &&
      i3?.trecho_id === null &&
      i3?.posicao_inicio_m === null &&
      i3?.local_texto === 'BR 999' &&
      i3?.km_texto === '12,5' &&
      i3?.lado === null,
    JSON.stringify([
      i1 && [
        i1.numero,
        i1.posicao_inicio_m,
        i1.posicao_fim_m,
        i1.km_texto,
        i1.lado_rotulo,
        i1.fotos_evidencia
      ],
      i2 && [i2.posicao_inicio_m, i2.km_texto],
      i3 && [i3.local_texto, i3.km_texto]
    ])
  )
  check(
    'prazo: só a data vale até o fim do dia (-03:00) e a chegada só com a data, do começo; o prazo do item sobrepõe o da demanda',
    isoZ(i1.prazo_efetivo) === '2026-11-12T02:59:59.000Z' &&
      i1.prazo_origem === 'demanda' &&
      i1.vencido === true &&
      i1.vencendo === false &&
      isoZ(i1.recebida_em) === '2026-11-10T03:00:00.000Z' &&
      isoZ(i2.prazo_efetivo) === '2030-01-10T13:00:00.000Z' &&
      i2.prazo_origem === 'item' &&
      i2.vencido === false,
    JSON.stringify([i1.prazo_efetivo, i1.recebida_em, i2.prazo_efetivo])
  )
  const recebidaRta = new Date(Date.now() - 70 * 3600 * 1000).toISOString()
  const idRta = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo_id: t2.find((t) => t.nome === 'RTA').id,
      numero: 'RTA-48',
      recebida_em: recebidaRta,
      itens: [
        {
          trecho_id: BR,
          km_inicial: 191.5,
          lado: 'LE',
          elemento: "DESCIDA D'ÁGUA",
          acao: 'LIMPEZA'
        }
      ]
    }
  })
  const idCco = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: { tipo: 'CCO', numero: 'CCO-1', itens: [{ elemento: 'LIXO', acao: 'RECOLHER' }] }
  })
  const [iRta] = await itensDe(idRta)
  const [iCco] = await itensDe(idCco)
  check(
    'prazo pelas horas do tipo: chegada + 72 h (faltam 2 h: vencendo); sem prazo na demanda nem no tipo, o item fica sem prazo',
    Math.abs(
      new Date(iRta.prazo_efetivo).getTime() - (new Date(recebidaRta).getTime() + 72 * 3600 * 1000)
    ) < 1000 &&
      iRta.prazo_origem === 'tipo' &&
      iRta.vencendo === true &&
      iRta.vencido === false &&
      iCco.prazo_efetivo === null &&
      iCco.prazo_origem === null &&
      !iCco.vencido &&
      !iCco.vencendo,
    JSON.stringify([iRta.prazo_efetivo, iRta.vencendo, iCco.prazo_efetivo])
  )
  const rTro = await resumo(idTro)
  check(
    'resumo da demanda: aberta, os totais por situação, o menor prazo dos pendentes e vencida',
    rTro.situacao === 'aberta' &&
      rTro.itens_total === 3 &&
      rTro.itens_abertos === 3 &&
      rTro.itens_vencidos === 2 &&
      rTro.vencida === true &&
      isoZ(rTro.prazo_efetivo) === '2026-11-12T02:59:59.000Z' &&
      rTro.tipo_nome === 'TRO' &&
      rTro.origem === 'Fiscal',
    JSON.stringify(rTro)
  )

  // recusas: lado que o local não tem, fora do local, lado sem local, equipe de outra obra, número repetido, tipo que
  // não existe, número apagado, data inválida; erro num item desfaz a demanda inteira e diz qual item
  const [eqOutra] = await q('equipe', (t) => t.select('id').eq('obra_id', obraCampo.id).limit(1))
  const tentarD = (d) => sb.rpc('demanda_salvar', { _obra_id: OC, _dados: d })
  const recusas = {
    ladoCC: await tentarD({
      tipo: 'TRO',
      numero: 'X1',
      itens: [{ trecho_id: BR, km_inicial: 190.5, lado: 'CC' }]
    }),
    fora: await tentarD({ tipo: 'TRO', numero: 'X1', itens: [{ trecho_id: BR, km_inicial: 195 }] }),
    ladoSemLocal: await tentarD({ tipo: 'TRO', numero: 'X1', itens: [{ lado: 'LD' }] }),
    equipeAlheia: await tentarD({ tipo: 'TRO', numero: 'X1', itens: [{ equipe_id: eqOutra.id }] }),
    repetida: await tentarD({ tipo: 'TRO', numero: '22712026' }),
    tipoNao: await tentarD({ tipo: 'XYZ', numero: '1' }),
    numeroVazio: await tentarD({ id: idTro, numero: ' ' }),
    dataRuim: await tentarD({ tipo: 'TRO', numero: 'X2', prazo_em: 'amanhã' }),
    atomica: await tentarD({
      tipo: 'TRO',
      numero: 'X3',
      itens: [{ elemento: 'ok' }, { trecho_id: BR, km_inicial: 300 }]
    })
  }
  const x3 = await q('demanda', (t) =>
    t.select('id').eq('obra_id', OC).in('numero', ['X1', 'X2', 'X3'])
  )
  check(
    'demanda: lado que o local não tem, fora do local, lado sem local, equipe de outra obra, número repetido, tipo que não existe, número apagado na edição e data inválida são recusados; erro no item desfaz tudo e diz qual',
    /não tem o lado CC/.test(motivo(recusas.ladoCC)) &&
      /fora do local/.test(motivo(recusas.fora)) &&
      /local do item para dizer o lado/.test(motivo(recusas.ladoSemLocal)) &&
      /Equipe de outra obra/.test(motivo(recusas.equipeAlheia)) &&
      /Já existe a demanda TRO 22712026/.test(motivo(recusas.repetida)) &&
      /não cadastrado/.test(motivo(recusas.tipoNao)) &&
      /número da demanda não pode ficar vazio/.test(motivo(recusas.numeroVazio)) &&
      /Data inválida/.test(motivo(recusas.dataRuim)) &&
      /TRO X3, item 2: Posição fora do local/.test(motivo(recusas.atomica)) &&
      x3.length === 0,
    Object.entries(recusas)
      .map(([k, r]) => `${k}: ${motivo(r).slice(0, 45)}`)
      .join(' | ')
  )

  // edição: só muda o que vem; item sem atendimento sai; item novo entra no fim
  await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      id: idTro,
      descricao: 'Vegetação e placas',
      itens: [
        { id: i3.id, remover: true },
        { id: i2.id, acao: 'IMPLANTAÇÃO' },
        { trecho_id: BR, km_inicial: 191.8, lado: 'LE', elemento: 'CANALETA', acao: 'LIMPEZA' }
      ]
    }
  })
  const itensEd = await itensDe(idTro)
  const i2Ed = itensEd.find((i) => i.id === i2.id)
  const i4 = itensEd[2]
  const rTroEd = await resumo(idTro)
  check(
    'edição da demanda: só muda o que veio; o item sem atendimento é excluído; o novo entra no fim',
    itensEd.length === 3 &&
      !itensEd.some((i) => i.id === i3.id) &&
      i2Ed?.acao === 'IMPLANTAÇÃO' &&
      i2Ed?.elemento === 'PLACA' &&
      Number(i2Ed?.posicao_inicio_m) === 1250 &&
      i2Ed?.detalhe === 'Tipo: PARE · Dimensão: 0,60 m' &&
      i4?.elemento === 'CANALETA' &&
      Number(i4?.posicao_inicio_m) === 1800 &&
      i4?.ordem === 4 &&
      rTroEd.descricao === 'Vegetação e placas' &&
      rTroEd.origem === 'Fiscal' &&
      isoZ(rTroEd.prazo_em) === '2026-11-12T02:59:59.000Z',
    JSON.stringify(itensEd.map((i) => [i.ordem, i.elemento, i.acao, i.posicao_inicio_m]))
  )

  // atendimento pelo web: situação, quando e quem; lançamento ligado; foto de correção
  const prodRoc = consv.ids.idRocada
  const cor1 = await subir()
  const at1 = await rpc('demanda_item_atender', {
    _item_id: i1.id,
    _dados: {
      obs: ' Roçado e fotografado ',
      producao_id: prodRoc,
      fotos: [{ storage_key: cor1, mime: 'image/jpeg' }]
    }
  })
  const [pLig] = await q('vw_acompanhamento_producao_enriquecida', (t) =>
    t.select('id, demanda_item_id, demanda_tipo, demanda_numero').eq('id', prodRoc)
  )
  const fotosI1 = await q('vw_acompanhamento_foto_enriquecida', (t) =>
    t
      .select('id, storage_key, demanda_item_id, papel')
      .eq('obra_id', OC)
      .eq('demanda_item_id', i1.id)
  )
  check(
    'atender pelo web: atendido com quando e quem, a observação, o lançamento ligado (a produção mostra a demanda) e a foto de correção (a evidência fica fora da galeria)',
    at1.situacao === 'atendido' &&
      !!at1.atendido_em &&
      at1.atendido_por === godId &&
      at1.obs_atendimento === 'Roçado e fotografado' &&
      at1.fotos_correcao === 1 &&
      at1.fotos_evidencia === 1 &&
      at1.producoes === 1 &&
      at1.atendido_fora_do_prazo === true &&
      pLig.demanda_item_id === i1.id &&
      pLig.demanda_tipo === 'TRO' &&
      pLig.demanda_numero === '22712026' &&
      fotosI1.length === 1 &&
      fotosI1[0].storage_key === cor1 &&
      fotosI1[0].papel === 'correcao',
    JSON.stringify({
      at1: [at1.situacao, at1.atendido_por === godId, at1.fotos_correcao, at1.producoes],
      pLig,
      galeria: fotosI1.map((f) => f.papel)
    })
  )
  const [resumoOC] = await q('vw_acompanhamento_obra_resumo', (t) =>
    t.select('obra_id, fotos_total, fotos_com_geo').eq('obra_id', OC)
  )
  const fotosOC = await q('acompanhamento_foto', (t) =>
    t.select('id, papel').eq('obra_id', OC).is('excluida_em', null)
  )
  check(
    'resumo da obra: o total de fotos e a cobertura deixam de fora a evidência das demandas (é a foto que o cliente mandou)',
    fotosOC.some((f) => f.papel === 'evidencia') &&
      Number(resumoOC?.fotos_total) === fotosOC.filter((f) => f.papel !== 'evidencia').length,
    JSON.stringify({ resumo: resumoOC, fotos: fotosOC.map((f) => f.papel) })
  )
  const [prodAlheia] = await q('acompanhamento_producao', (t) =>
    t.select('id').eq('obra_id', obraId).limit(1)
  )
  const tentarA = (id, d) => sb.rpc('demanda_item_atender', { _item_id: id, _dados: d })
  const recusasA = {
    alheia: await tentarA(i2.id, { producao_id: prodAlheia.id }),
    jaLigada: await tentarA(i2.id, { producao_id: prodRoc }),
    situacao: await tentarA(i2.id, { situacao: 'feito' }),
    futuro: await tentarA(i2.id, { atendido_em: '2031-01-01T00:00:00Z' }),
    removerAtendido: await sb.rpc('demanda_salvar', {
      _obra_id: OC,
      _dados: { id: idTro, itens: [{ id: i1.id, remover: true }] }
    })
  }
  const [i2Depois] = (await itensDe(idTro)).filter((i) => i.id === i2.id)
  check(
    'atender: lançamento de outra obra, lançamento que já atende outro item, situação inválida e data no futuro são recusados (o item fica como estava); item atendido não é excluído',
    /outra obra/.test(motivo(recusasA.alheia)) &&
      /já atende outro item/.test(motivo(recusasA.jaLigada)) &&
      /Situação inválida/.test(motivo(recusasA.situacao)) &&
      /futuro/.test(motivo(recusasA.futuro)) &&
      /cancele-o/.test(motivo(recusasA.removerAtendido)) &&
      i2Depois.situacao === 'aberto' &&
      i2Depois.producoes === 0,
    Object.entries(recusasA)
      .map(([k, r]) => `${k}: ${motivo(r).slice(0, 40)}`)
      .join(' | ')
  )
  const re1 = await rpc('demanda_item_atender', { _item_id: i1.id, _dados: { situacao: 'aberto' } })
  const de1 = await rpc('demanda_item_atender', {
    _item_id: i1.id,
    _dados: { atendido_em: new Date(Date.now() - 3600 * 1000).toISOString() }
  })
  const ca4 = await rpc('demanda_item_atender', {
    _item_id: i4.id,
    _dados: { situacao: 'cancelado', obs: 'Fora do contrato' }
  })
  check(
    'reabrir limpa quando e quem (o lançamento continua ligado); atender de novo com a hora informada; cancelar registra quem encerrou',
    re1.situacao === 'aberto' &&
      re1.atendido_em === null &&
      re1.atendido_por === null &&
      re1.producoes === 1 &&
      de1.situacao === 'atendido' &&
      Math.abs(new Date(de1.atendido_em).getTime() - (Date.now() - 3600 * 1000)) < 60000 &&
      de1.atendido_por === godId &&
      ca4.situacao === 'cancelado' &&
      !!ca4.atendido_em &&
      ca4.obs_atendimento === 'Fora do contrato',
    JSON.stringify([re1.situacao, re1.atendido_em, de1.atendido_em, ca4.situacao])
  )

  // app de campo: a lista, a foto de correção e o atendimento (com o lançamento feito no app), idempotentes
  const cd1 = await rpc('campo_demandas', { _obra_id: OC })
  const cdIgual = await rpc('campo_demandas', { _obra_id: OC, _versao: cd1.versao })
  const cdI1 = cd1.itens.find((i) => i.id === i1.id)
  check(
    'campo_demandas: pendentes e encerrados nos últimos 7 dias, na ordem do prazo, com a evidência, a correção e o lançamento; a mesma versão volta sem o conteúdo',
    /^[0-9a-f]{32}$/.test(cd1.versao) &&
      cd1.sem_mudanca === false &&
      cd1.tipos.length === 3 &&
      cd1.itens.length === 5 &&
      cd1.itens[0].id === i1.id &&
      cdI1?.evidencias?.[0]?.storage_key === ev1 &&
      cdI1?.correcoes?.[0]?.storage_key === cor1 &&
      cdI1?.producoes?.[0]?.id === prodRoc &&
      cdI1?.lado_rotulo === 'Sul' &&
      cdI1?.tipo === 'TRO' &&
      cdI1?.numero === '22712026' &&
      cd1.itens.some((i) => i.id === i4.id && i.situacao === 'cancelado') &&
      cdIgual.sem_mudanca === true &&
      cdIgual.versao === cd1.versao &&
      !('itens' in cdIgual),
    JSON.stringify({
      n: cd1.itens.length,
      ordem: cd1.itens.map((i) => i.numero + ':' + i.situacao),
      igual: cdIgual
    })
  )
  const pu = crypto.randomUUID()
  const fu = crypto.randomUUID()
  const au = crypto.randomUUID()
  await rpc('campo_sync_producao', {
    _registros: [
      {
        app_uuid: pu,
        obra_id: OC,
        data: iso(ontem),
        item_orcamentario_id: consv.ids.comum,
        quantidade: 2,
        trecho_id: null
      }
    ]
  })
  const cor2 = await subir()
  const fotoApp = await rpc('campo_registrar_foto', {
    _meta: {
      app_uuid: fu,
      obra_id: OC,
      demanda_item_id: i2.id,
      storage_key: cor2,
      mime: 'image/jpeg',
      size_bytes: JPEG.length,
      captured_at: new Date().toISOString()
    }
  })
  const fotoDeNovo = await rpc('campo_registrar_foto', {
    _meta: { app_uuid: fu, obra_id: OC, demanda_item_id: i2.id, storage_key: cor2 }
  })
  const [i2Foto] = (await itensDe(idTro)).filter((i) => i.id === i2.id)
  const fotoEvidenciaApp = await sb.rpc('campo_registrar_foto', {
    _meta: {
      app_uuid: crypto.randomUUID(),
      obra_id: OC,
      demanda_item_id: i2.id,
      papel: 'evidencia',
      storage_key: cor2
    }
  })
  const fotoPapelSemItem = await sb.rpc('campo_registrar_foto', {
    _meta: { app_uuid: crypto.randomUUID(), obra_id: OC, papel: 'correcao', storage_key: cor2 }
  })
  check(
    'foto de correção pelo app: ligada ao item (o item aberto passa a em atendimento), reenvio não duplica; evidência pelo app e papel sem item são recusados',
    fotoApp.duplicada === false &&
      fotoDeNovo.duplicada === true &&
      fotoDeNovo.id === fotoApp.id &&
      i2Foto.situacao === 'em_atendimento' &&
      i2Foto.atendido_por === godId &&
      i2Foto.fotos_correcao === 1 &&
      /só entra a foto de correção/.test(motivo(fotoEvidenciaApp)) &&
      /precisa do item da demanda/.test(motivo(fotoPapelSemItem)),
    `${JSON.stringify([fotoApp, fotoDeNovo, i2Foto.situacao])} / ${motivo(fotoEvidenciaApp)} / ${motivo(fotoPapelSemItem)}`
  )
  const quando = new Date(Date.now() - 2 * 3600 * 1000).toISOString()
  const envio = (u, r) => ({ app_uuid: u, obra_id: OC, ...r })
  const s1 = await rpc('campo_sync_demanda', {
    _registros: [
      envio(au, {
        item_id: i2.id,
        situacao: 'atendido',
        atendido_em: quando,
        obs: 'Placa trocada',
        producao_app_uuid: pu
      }),
      envio(crypto.randomUUID(), { item_id: iRta.id, producao_app_uuid: crypto.randomUUID() }),
      envio(crypto.randomUUID(), { item_id: i4.id }),
      envio(crypto.randomUUID(), { item_id: iRta.id, situacao: 'cancelado' })
    ]
  })
  const [i2App] = (await itensDe(idTro)).filter((i) => i.id === i2.id)
  const [prodApp] = await q('acompanhamento_producao', (t) =>
    t.select('id, demanda_item_id').eq('app_uuid', pu)
  )
  const s2 = await rpc('campo_sync_demanda', {
    _registros: [envio(au, { item_id: i2.id, situacao: 'aberto' })]
  })
  const [i2Reenvio] = (await itensDe(idTro)).filter((i) => i.id === i2.id)
  const cd2 = await rpc('campo_demandas', { _obra_id: OC, _versao: cd1.versao })
  const motivos = s1.rejeitados.map((r) => r.motivo)
  check(
    'atendimento pelo app: atendido com a hora do campo, a observação e o lançamento do app ligado; lançamento que ainda não chegou, item cancelado e situação que o app não usa voltam com o motivo',
    s1.aceitos.length === 1 &&
      s1.aceitos[0] === au &&
      s1.rejeitados.length === 3 &&
      i2App.situacao === 'atendido' &&
      isoZ(i2App.atendido_em) === isoZ(quando) &&
      i2App.obs_atendimento === 'Placa trocada' &&
      i2App.app_uuid === au &&
      i2App.producoes === 1 &&
      prodApp?.demanda_item_id === i2.id &&
      motivos.some((m) => /ainda não chegou/.test(m)) &&
      motivos.some((m) => /cancelado pelo escritório/.test(m)) &&
      motivos.some((m) => /Situação inválida pelo app/.test(m)),
    JSON.stringify({ s1, i2: [i2App.situacao, i2App.atendido_em, i2App.producoes] })
  )
  check(
    'reenvio do mesmo registro do app é aceito sem mudar nada; a versão de campo_demandas muda com o atendimento',
    s2.aceitos.length === 1 &&
      s2.rejeitados.length === 0 &&
      i2Reenvio.situacao === 'atendido' &&
      isoZ(i2Reenvio.atendido_em) === isoZ(quando) &&
      cd2.sem_mudanca === false &&
      cd2.versao !== cd1.versao &&
      cd2.itens.find((i) => i.id === i2.id)?.situacao === 'atendido',
    JSON.stringify({ s2, situacao: i2Reenvio.situacao, versoes: [cd1.versao, cd2.versao] })
  )

  // importação em lote: grava tudo ou nada, com as evidências; repetida é recusada ou fica de fora; desfazer
  const evA = await subir()
  const evB = await subir()
  const lote = {
    arquivo_nome: "TRO's - 27-10.xlsx",
    demandas: [
      {
        tipo: 'TRO',
        numero: '23112026',
        prazo_em: '2026-10-30',
        origem: 'Fiscal',
        itens: [
          {
            grupo: 'Equipe EPS',
            local_texto: 'BR-060',
            lado_texto: 'NORTE',
            trecho_id: BR,
            lado: 'LE',
            km_inicial: 190.2,
            elemento: 'PLACA',
            acao: 'REMOVER',
            evidencias: [{ storage_key: evA, mime: 'image/jpeg' }]
          },
          {
            grupo: 'Equipe EPS',
            local_texto: 'BR 452',
            lado_texto: 'CC',
            km_texto: '184,65',
            elemento: 'PLACA',
            acao: 'REMOVER'
          }
        ]
      },
      {
        tipo: 'TRO',
        numero: '22702026',
        prazo_em: '20/11/2026',
        itens: [
          {
            grupo: 'Equipe EPS',
            trecho_id: BR,
            lado: 'LD',
            km_inicial: 191.6,
            elemento: 'PLACA',
            acao: 'IMPLANTAÇÃO',
            detalhe: 'Tipo: PROIBIDO ULTRAPASSAR',
            evidencias: [{ storage_key: evB }]
          }
        ]
      }
    ]
  }
  const imp = await rpc('demandas_importar', { _obra_id: OC, _lote: lote })
  const dImp = await q('vw_demanda_resumo', (t) =>
    t.select('*').eq('importacao_id', imp.importacao_id).order('numero')
  )
  const evImp = await q('acompanhamento_foto', (t) =>
    t.select('id, papel').in(
      'demanda_item_id',
      imp.demandas.flatMap((d) => d.itens)
    )
  )
  const impDeNovo = await sb.rpc('demandas_importar', { _obra_id: OC, _lote: lote })
  const semFotos = lote.demandas.map((d) => ({
    ...d,
    itens: d.itens.map(({ evidencias: _e, ...i }) => i)
  }))
  const impIgnorar = await rpc('demandas_importar', {
    _obra_id: OC,
    _lote: {
      existentes: 'ignorar',
      demandas: [...semFotos, { tipo: 'RTA', numero: 'RTA-49', itens: [{ elemento: 'TALUDE' }] }]
    }
  })
  const impDuplo = await sb.rpc('demandas_importar', {
    _obra_id: OC,
    _lote: {
      demandas: [
        { tipo: 'CCO', numero: 'D1' },
        { tipo: 'CCO', numero: 'D1' }
      ]
    }
  })
  const impRuim = await sb.rpc('demandas_importar', {
    _obra_id: OC,
    _lote: {
      demandas: [
        { tipo: 'CCO', numero: 'D2' },
        { tipo: 'TRO', numero: 'Z1', itens: [{ trecho_id: BR, km_inicial: 500 }] }
      ]
    }
  })
  const restoRuim = await q('demanda', (t) =>
    t.select('id').eq('obra_id', OC).in('numero', ['D1', 'D2', 'Z1'])
  )
  check(
    'importação em lote: grava as demandas com os itens e as evidências num lote (arquivo, prazo DD/MM/AAAA); a repetida recusa o lote ou fica de fora com "ignorar"; repetida no lote e erro num item desfazem tudo',
    imp.demandas.length === 2 &&
      imp.itens === 3 &&
      imp.ignoradas.length === 0 &&
      imp.demandas[0].itens.length === 2 &&
      dImp.length === 2 &&
      dImp.every(
        (d) => d.arquivo_nome === "TRO's - 27-10.xlsx" && d.importacao_id === imp.importacao_id
      ) &&
      isoZ(dImp.find((d) => d.numero === '22702026')?.prazo_em) === '2026-11-21T02:59:59.000Z' &&
      evImp.length === 2 &&
      evImp.every((f) => f.papel === 'evidencia') &&
      /já existe nesta obra/.test(motivo(impDeNovo)) &&
      impIgnorar.ignoradas.length === 2 &&
      impIgnorar.demandas.length === 1 &&
      impIgnorar.demandas[0].numero === 'RTA-49' &&
      /duas vezes no lote/.test(motivo(impDuplo)) &&
      /Demanda 2 do lote: TRO Z1, item 1: Posição fora do local/.test(motivo(impRuim)) &&
      restoRuim.length === 0,
    JSON.stringify({
      imp: [imp.demandas.length, imp.itens],
      ignorar: impIgnorar.ignoradas.length,
      de_novo: motivo(impDeNovo),
      duplo: motivo(impDuplo),
      ruim: motivo(impRuim)
    })
  )
  const desf1 = await rpc('demandas_importacao_desfazer', {
    _obra_id: OC,
    _importacao_id: impIgnorar.importacao_id
  })
  const evC = await subir()
  const impC = await rpc('demandas_importar', {
    _obra_id: OC,
    _lote: {
      demandas: [
        {
          tipo: 'CCO',
          numero: 'CCO-9',
          itens: [{ elemento: 'ANIMAL', evidencias: [{ storage_key: evC }] }]
        }
      ]
    }
  })
  const desf2 = await rpc('demandas_importacao_desfazer', {
    _obra_id: OC,
    _importacao_id: impC.importacao_id
  })
  const [fotoSolta] = await q('acompanhamento_foto', (t) =>
    t.select('id, demanda_item_id, papel, excluida_em').in('id', desf2.fotos)
  )
  const apagou = await fn('acompanhamento-foto-delete', { foto_ids: desf2.fotos })
  const arquivoDepois = await sb.storage.from('acompanhamento-fotos').download(evC)
  const desf3 = await sb.rpc('demandas_importacao_desfazer', {
    _obra_id: OC,
    _importacao_id: impC.importacao_id
  })
  check(
    'desfazer a importação: exclui as demandas do lote e devolve as fotos, que ficam sem item até a exclusão do arquivo; lote já desfeito é recusado',
    desf1.demandas === 1 &&
      desf1.itens === 1 &&
      desf1.fotos.length === 0 &&
      desf2.demandas === 1 &&
      desf2.fotos.length === 1 &&
      fotoSolta?.demanda_item_id === null &&
      fotoSolta?.papel === 'evidencia' &&
      apagou.removidas === 1 &&
      !!arquivoDepois.error &&
      /Nenhuma demanda desta importação/.test(motivo(desf3)),
    JSON.stringify({
      desf1,
      desf2,
      fotoSolta,
      apagou,
      arquivo: arquivoDepois.error?.message ?? 'ainda existe'
    })
  )

  // alerta de prazo: vencido (crítico) e vencendo em menos de 6 h (atenção), um por item; some quando o item é atendido
  const alertasDemanda = () =>
    q('acompanhamento_alerta', (t) => t.select('*').eq('obra_id', OC).eq('tipo', 'demanda_prazo'))
  const r1 = await fn('acompanhamento-alertas-recalcular', { obra_id: OC })
  const al1 = (await alertasDemanda()).filter((a) => a.status === 'aberto')
  const alRta = al1.find((a) => a.chave === `demanda_prazo|item:${iRta.id}`)
  const itensImp = imp.demandas.flatMap((d) => d.itens)
  check(
    'alerta de prazo: um por item pendente, crítico quando vencido e atenção quando vence em menos de 6 h; itens sem prazo, atendidos e cancelados não alertam',
    r1.resultados?.[0]?.erros?.length === 0 &&
      al1.length === 4 &&
      itensImp.every(
        (id) => al1.find((a) => a.chave === `demanda_prazo|item:${id}`)?.severidade === 'critical'
      ) &&
      alRta?.severidade === 'warn' &&
      /^RTA RTA-48 — vence em [12] h: DESCIDA D'ÁGUA — LIMPEZA$/.test(alRta?.titulo ?? '') &&
      alRta?.contexto?.demanda_item_id === iRta.id &&
      /TRO 23112026 — prazo vencido: PLACA — REMOVER/.test(
        al1.find((a) => a.chave === `demanda_prazo|item:${itensImp[0]}`)?.titulo ?? ''
      ),
    JSON.stringify({
      r: r1.resultados?.[0],
      alertas: al1.map((a) => [a.severidade, a.titulo, a.descricao])
    })
  )
  await rpc('demanda_item_atender', { _item_id: iRta.id, _dados: { obs: 'Limpa' } })
  await rpc('demanda_item_atender', {
    _item_id: itensImp[0],
    _dados: { situacao: 'cancelado', obs: 'Placa já removida' }
  })
  const r2 = await fn('acompanhamento-alertas-recalcular', { obra_id: OC })
  const r3 = await fn('acompanhamento-alertas-recalcular', { obra_id: OC })
  const al2 = await alertasDemanda()
  const estado = (id) => al2.find((a) => a.chave === `demanda_prazo|item:${id}`)
  check(
    'alerta de prazo: o item atendido ou cancelado tem o alerta resolvido sozinho; os outros continuam e a rodada seguinte não recria',
    estado(iRta.id)?.status === 'resolvido' &&
      estado(iRta.id)?.resolvido_automaticamente === true &&
      estado(itensImp[0])?.status === 'resolvido' &&
      estado(itensImp[1])?.status === 'aberto' &&
      estado(itensImp[2])?.status === 'aberto' &&
      r2.resultados?.[0]?.resolvidos >= 2 &&
      r3.resultados?.[0]?.inseridos === 0 &&
      al2.filter((a) => a.status === 'aberto').length === 2,
    JSON.stringify({
      r2: r2.resultados?.[0],
      r3: r3.resultados?.[0],
      alertas: al2.map((a) => [a.chave.slice(-8), a.status])
    })
  )
  const desfAtendido = await sb.rpc('demandas_importacao_desfazer', {
    _obra_id: OC,
    _importacao_id: imp.importacao_id
  })
  const rImp = await q('demanda', (t) => t.select('id').eq('importacao_id', imp.importacao_id))
  check(
    'desfazer a importação é recusado quando um item do lote já foi atendido ou mexido',
    /atendidos ou alterados depois dela/.test(motivo(desfAtendido)) && rImp.length === 2,
    motivo(desfAtendido)
  )

  // o tipo com demandas não é excluído; desativado, não recebe demanda nova
  const exTipo = await sb.rpc('demanda_tipos_salvar', {
    _obra_id: OC,
    _tipos: [{ id: tro.id, remover: true }]
  })
  await rpc('demanda_tipos_salvar', {
    _obra_id: OC,
    _tipos: [{ id: t2.find((t) => t.nome === 'CCO').id, ativo: false }]
  })
  const tipoInativo = await sb.rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: { tipo: 'CCO', numero: 'CCO-2' }
  })
  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'CCO', ativo: true }] })
  check(
    'tipo com demandas não é excluído (desative); tipo desativado não recebe demanda nova',
    /desative-o/.test(motivo(exTipo)) && /desativado/.test(motivo(tipoInativo)),
    `${motivo(exTipo)} / ${motivo(tipoInativo)}`
  )

  Object.assign(dem, {
    evidencia: ev1,
    importacao: imp.importacao_id,
    itemAberto: itensImp[1],
    itemGod: i1.id,
    demanda: idTro
  })
}

// ── 16. Programação semanal (migração 0083): semana na segunda, itens validados, executado, sugestão, envio, cópia e app ─
// Obra de conserva própria (a capacidade da empresa ainda está ligada pela seção 14): BR-070 do km 100 ao 120 com os
// três lados, um acesso sem lados, três frentes e lançamentos com datas controladas. Fica antes da seção 11, que
// confere o acesso às tabelas e funções daqui; a semana desta semana fica enviada para a exclusão da obra no fim.
const obraProg = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra programação ${STAMP}`,
  codigo: `PROG-${STAMP}`
})
const prog = { obra: obraProg.id }
{
  const OP = obraProg.id
  const godId = auth.user.id
  const motivo = (r) => r.error?.message ?? 'passou'
  const somaDias = (s, n) => {
    const d = new Date(`${s}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }
  const diaSemana = (s) => new Date(`${s}T12:00:00Z`).getUTCDay() || 7
  const brData = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`
  const T = iso(hoje)
  const S = somaDias(T, 1 - diaSemana(T)) // a segunda desta semana
  const N = somaDias(S, 7) // a da próxima
  const [d1, d2, d3, velho] = [somaDias(T, -1), somaDias(T, -2), somaDias(T, -3), somaDias(T, -20)]

  // cadastro: rodovia com três lados, acesso sem lados, equipes, tratores com apelido, serviços e frentes
  await rpc('obra_definir_modalidade', { _obra_id: OP, _modalidade: 'conserva' })
  const [br] = await q('obra_trecho', (t) =>
    t
      .insert({
        obra_id: OP,
        nome: 'BR-070',
        unidade_espaco_padrao: 'km',
        comprimento_m: 20000,
        marcador_valor_inicial: 100,
        lado_rotulos: { LD: 'Sul', CC: 'Canteiro', LE: 'Norte' }
      })
      .select()
  )
  const [acesso] = await q('obra_trecho', (t) =>
    t
      .insert({ obra_id: OP, nome: 'Acesso', unidade_espaco_padrao: 'km', comprimento_m: 2000 })
      .select()
  )
  const [eRoc, eRocB, e1, e2, e3, eInativa] = await q('equipe', (t) =>
    t
      .insert(
        [
          { obra_id: OP, nome: 'Roçada A', tipo: 'Conserva', ordem: 1 },
          { obra_id: OP, nome: 'Roçada B', tipo: 'Conserva', ordem: 2 },
          { obra_id: OP, nome: 'Drenagem 1', tipo: 'Conserva', ordem: 3 },
          { obra_id: OP, nome: 'Remendo 1', tipo: 'Conserva', ordem: 4 },
          { obra_id: OP, nome: 'Drenagem 3', tipo: 'Conserva', ordem: 5 },
          { obra_id: OP, nome: 'Desativada', tipo: 'Conserva', ordem: 6, ativo: false }
        ],
        { defaultToNull: false }
      )
      .select()
      .order('ordem')
  )
  const letras = ['A', 'B', 'C', 'D', 'E', 'X']
  const veics = await q('frota_veiculo', (t) =>
    t
      .insert(
        letras.map((l) => ({ empresa_id: empresa.id, prefixo: `PG${l}-${STAMP}`, tipo: 'trator' }))
      )
      .select()
      .order('prefixo')
  )
  prog.veiculos = veics.map((v) => v.id)
  const tp = {}
  for (const [i, l] of letras.entries()) {
    const [e] = await q('obra_equipamento', (t) =>
      t
        .insert({
          obra_id: OP,
          veiculo_id: veics[i].id,
          apelido: `TP ${l}`,
          equipe_id: l === 'B' ? eRocB.id : eRoc.id,
          ativo: l !== 'X'
        })
        .select()
    )
    tp[l] = e
  }
  const sv = (s) => rpc('conserva_servico_salvar', { _obra_id: OP, _servico: s })
  const sRoc = await sv({
    descricao: 'Roçada mecanizada',
    unidade: 'ha',
    modo_medicao: 'extensao_largura',
    medida_fator: 0.0001,
    pede_lado: true
  })
  const sDren = await sv({
    descricao: 'Limpeza de drenagem',
    unidade: 'm',
    modo_medicao: 'extensao',
    pede_lado: true
  })
  const sRem = await sv({
    descricao: 'Remendo',
    unidade: 't',
    modo_medicao: 'dimensoes',
    medida_fator: 2.4,
    pede_lado: true
  })
  const [fRoc, fDren, fRem] = await q('obra_frente', (t) =>
    t
      .insert(
        [
          {
            obra_id: OP,
            nome: 'Roçada mecanizada',
            layout: 'area_lado',
            executor: 'equipamento',
            ordem: 1
          },
          { obra_id: OP, nome: 'Limpeza de drenagem', layout: 'extensao_lados', ordem: 2 },
          { obra_id: OP, nome: 'Remendos', layout: 'dimensoes', ordem: 3 }
        ],
        { defaultToNull: false }
      )
      .select()
      .order('ordem')
  )
  for (const [f, s] of [
    [fRoc, sRoc],
    [fDren, sDren],
    [fRem, sRem]
  ])
    await rpc('conserva_frente_servicos_salvar', { _frente_id: f.id, _servicos: [s] })

  // lançamentos: o histórico da sugestão (dias antes de hoje) e o executado desta semana (hoje)
  const roc = (data, l, lado, a, b, extra = {}) => ({
    data,
    item_orcamentario_id: sRoc,
    equipamento_id: tp[l].id,
    lado,
    posicao_inicio_m: a,
    posicao_fim_m: b,
    largura_m: 4,
    ...extra
  })
  const dren = (data, equipe, lado, a, b) => ({
    data,
    item_orcamentario_id: sDren,
    equipe_id: equipe.id,
    lado,
    posicao_inicio_m: a,
    posicao_fim_m: b
  })
  const rem = (data, equipe, lado, a) => ({
    data,
    item_orcamentario_id: sRem,
    equipe_id: equipe.id,
    lado,
    posicao_inicio_m: a,
    comprimento_m: 3,
    largura_m: 1,
    espessura_m: 0.05
  })
  await rpc('producao_salvar', {
    _origem: 'app',
    _importacao_id: null,
    _registros: [
      // TP A avança no km nos dois lados (1.000 m por dia); TP B volta (1.250 m/dia, lançado de trás para a frente); TP C
      // chega ao fim do local; TP D tem um lançamento só, com o GPS do fim para o começo; a Drenagem 3 parou há 20 dias
      roc(d3, 'A', 'LD', 2000, 3000),
      roc(d2, 'A', 'LD', 3000, 4200),
      roc(d2, 'A', 'LE', 3000, 4200),
      roc(d1, 'A', 'LD', 4200, 5000),
      roc(d1, 'A', 'LE', 4200, 5000),
      roc(d2, 'B', 'LE', 15000, 14000),
      roc(d1, 'B', 'LE', 14000, 12500),
      roc(d2, 'C', 'LD', 18000, 18800),
      roc(d1, 'C', 'LD', 18800, 19500),
      roc(d1, 'D', 'CC', 8000, 9000, {
        gps: {
          inicio: { lat: -16.7, lng: -49.3, posicao_m: 9000 },
          fim: { lat: -16.7, lng: -49.31, posicao_m: 8000 }
        }
      }),
      dren(velho, e3, 'LD', 1000, 1500),
      rem(d1, e2, 'LD', 15000),
      // hoje: sobreposição parcial de km e de lados, outro executor e um dia fora da semana
      dren(T, e1, 'LD', 1500, 2500),
      dren(T, e1, 'LD', 1800, 2200),
      dren(T, e1, 'CC', 1000, 2000),
      dren(T, e1, 'LE', 500, 1200),
      dren(T, e2, 'LE', 900, 2000),
      dren(somaDias(S, -1), e1, 'LD', 1000, 2000),
      rem(T, e2, 'LE', 1500),
      rem(T, e2, 'LE', 2900),
      rem(T, e2, 'LD', 2000),
      rem(T, e2, 'LE', 5000),
      roc(T, 'E', 'LD', 0, 600)
    ].map((r) => ({ obra_id: OP, trecho_id: br.id, ...r }))
  })

  // a semana começa na segunda-feira
  const salvarP = (d) => sb.rpc('programacao_salvar', { _obra_id: OP, _dados: d })
  const terca = somaDias(S, 1)
  const naTerca = await salvarP({ inicio: terca })
  const diretoQuarta = await sb
    .from('programacao_semana')
    .insert({ obra_id: OP, inicio: somaDias(S, 2) })
  check(
    'programação: a semana começa na segunda-feira (pela função e direto na tabela), e a recusa diz a segunda a usar',
    motivo(naTerca).includes(
      `começa na segunda-feira: ${brData(terca)} é terça-feira; use ${brData(S)}`
    ) && /segunda-feira/.test(motivo(diretoQuarta)),
    `${motivo(naTerca)} / ${motivo(diretoQuarta)}`
  )

  // itens: lados, km e executor conferidos; erro num item desfaz a semana inteira e diz qual
  const V = somaDias(S, 28)
  const it = (x) => ({
    frente_id: fDren.id,
    equipe_id: e1.id,
    trecho_id: br.id,
    lados: ['LD'],
    km_inicial: 101,
    km_final: 102,
    ...x
  })
  const recP = {
    ladoSemLados: await salvarP({
      inicio: V,
      itens: [it({ trecho_id: acesso.id, lados: ['CC'], km_inicial: 0.5, km_final: 1 })]
    }),
    semLado: await salvarP({ inicio: V, itens: [it({ lados: [] })] }),
    ladoNome: await salvarP({ inicio: V, itens: [it({ lados: ['Oeste'] })] }),
    fora: await salvarP({ inicio: V, itens: [it({ km_final: 130 })] }),
    equipeNaFrenteDeEquip: await salvarP({ inicio: V, itens: [it({ frente_id: fRoc.id })] }),
    equipNaFrenteDeEquipe: await salvarP({
      inicio: V,
      itens: [it({ equipe_id: null, equipamento_id: tp.A.id })]
    }),
    equipInativo: await salvarP({
      inicio: V,
      itens: [it({ frente_id: fRoc.id, equipe_id: null, equipamento_id: tp.X.id })]
    }),
    equipeInativa: await salvarP({ inicio: V, itens: [it({ equipe_id: eInativa.id })] }),
    equipeAlheia: await salvarP({ inicio: V, itens: [it({ equipe_id: consv.ids.eqC })] }),
    semFrente: await salvarP({ inicio: V, itens: [it({ frente_id: undefined })] }),
    dia: await salvarP({ inicio: V, itens: [it({ dias: [8] })] }),
    atomica: await salvarP({ inicio: V, itens: [it({}), it({ lados: ['CC', 'XX'] })] })
  }
  const semanaV = await q('programacao_semana', (t) =>
    t.select('id').eq('obra_id', OP).eq('inicio', V)
  )
  check(
    'itens da programação: lado em local sem lados, sem lado, lado que o local não tem, fora do local, executor que não é o da frente, equipamento ou equipe inativos, equipe de outra obra, sem frente e dia inválido são recusados; erro num item desfaz tudo e diz qual',
    /não tem lados/.test(motivo(recP.ladoSemLados)) &&
      /ao menos um lado do item: o local "BR-070" tem LD \(Sul\), CC \(Canteiro\), LE \(Norte\)/.test(
        motivo(recP.semLado)
      ) &&
      /não tem o lado "Oeste"/.test(motivo(recP.ladoNome)) &&
      /Posição fora do local "BR-070"/.test(motivo(recP.fora)) &&
      /executada por equipamento: escolha o equipamento/.test(motivo(recP.equipeNaFrenteDeEquip)) &&
      /executada por equipe: escolha a equipe/.test(motivo(recP.equipNaFrenteDeEquipe)) &&
      /"TP X" está inativo/.test(motivo(recP.equipInativo)) &&
      /"Desativada" está inativa/.test(motivo(recP.equipeInativa)) &&
      /Equipe de outra obra/.test(motivo(recP.equipeAlheia)) &&
      /Informe a frente/.test(motivo(recP.semFrente)) &&
      /Dia da semana inválido: 8/.test(motivo(recP.dia)) &&
      /^Item 2: O local "BR-070" não tem o lado "XX"/.test(motivo(recP.atomica)) &&
      semanaV.length === 0,
    Object.entries(recP)
      .map(([k, r]) => `${k}: ${motivo(r).slice(0, 50)}`)
      .join(' | ')
  )

  // gravação: data DD/MM/AAAA, lados pelo nome do local, dias normalizados, ordem do km mantida, equipe do equipamento
  // e o item feito para atender uma demanda (o local, o km, o lado, a frente e a equipe vêm dela)
  await rpc('demanda_tipos_salvar', { _obra_id: OP, _tipos: [{ nome: 'TRO', prazo_horas: 24 }] })
  const idDem = await rpc('demanda_salvar', {
    _obra_id: OP,
    _dados: {
      tipo: 'TRO',
      numero: 'P-1',
      itens: [
        {
          trecho_id: br.id,
          km_inicial: 103.5,
          km_final: 103.8,
          lado: 'LE',
          frente_id: fDren.id,
          equipe_id: e1.id,
          elemento: 'CANALETA',
          acao: 'LIMPAR'
        }
      ]
    }
  })
  const [dItem] = await q('demanda_item', (t) => t.select('id').eq('demanda_id', idDem))
  const idV = await rpc('programacao_salvar', {
    _obra_id: OP,
    _dados: {
      inicio: brData(V),
      obs: ' Semana de teste ',
      itens: [
        it({
          lados: ['Norte', 'sul', 'LD'],
          dias: [5, 1, 3, 3],
          km_inicial: 102,
          km_final: 101.5,
          interdicao: ' Acostamento ',
          area: ''
        }),
        it({
          frente_id: fRoc.id,
          equipe_id: undefined,
          equipamento_id: tp.A.id,
          lados: 'Sul / Canteiro',
          dias: [1, 2, 3, 4, 5, 6, 7]
        }),
        { demanda_item_id: dItem.id, obs: 'Atende o TRO P-1' }
      ]
    }
  })
  const lerItens = (semanaId) =>
    q('vw_programacao_item_execucao', (t) => t.select('*').eq('semana_id', semanaId).order('ordem'))
  let [v1, v2, v3] = await lerItens(idV)
  const [semV] = await q('programacao_semana', (t) => t.select('*').eq('id', idV))
  check(
    'programacao_salvar: início em DD/MM/AAAA; lados pelo nome do local, sem repetir e em ordem; dias em ordem (a semana toda vira vazio); km de/até na ordem do trabalho; área padrão; a equipe vem do equipamento; o item da demanda dá local, km, lado, frente e equipe',
    semV.inicio === V &&
      semV.situacao === 'rascunho' &&
      semV.obs === 'Semana de teste' &&
      v1.lados.join() === 'LD,LE' &&
      v1.lados_texto === 'Sul / Norte' &&
      v1.dias.join() === '1,3,5' &&
      Number(v1.posicao_inicio_m) === 2000 &&
      Number(v1.posicao_fim_m) === 1500 &&
      Number(v1.km_inicial) === 102 &&
      Number(v1.km_final) === 101.5 &&
      v1.interdicao === 'Acostamento' &&
      v1.area === 'Conservação' &&
      v1.executor_nome === 'Drenagem 1' &&
      v2.lados.join() === 'LD,CC' &&
      v2.dias.length === 0 &&
      v2.equipamento_id === tp.A.id &&
      v2.equipe_id === eRoc.id &&
      v2.executor_nome === 'TP A' &&
      v3.trecho_id === br.id &&
      Number(v3.posicao_inicio_m) === 3500 &&
      Number(v3.posicao_fim_m) === 3800 &&
      v3.lados.join() === 'LE' &&
      v3.frente_id === fDren.id &&
      v3.equipe_id === e1.id &&
      v3.demanda_tipo === 'TRO' &&
      v3.demanda_numero === 'P-1' &&
      v3.demanda_situacao === 'aberto',
    JSON.stringify([
      semV.inicio,
      semV.obs,
      [v1.lados, v1.dias, v1.posicao_inicio_m, v1.posicao_fim_m, v1.km_inicial, v1.area],
      [v2.lados, v2.dias, v2.equipe_id === eRoc.id],
      [v3.posicao_inicio_m, v3.lados, v3.demanda_numero]
    ])
  )
  const idV2 = await rpc('programacao_salvar', {
    _obra_id: OP,
    _dados: {
      inicio: V,
      itens: [
        { id: v1.id, obs: ' mudou ' },
        { id: v2.id, equipamento_id: tp.B.id },
        { id: v3.id, remover: true },
        it({ km_inicial: 115, km_final: 116 })
      ]
    }
  })
  const itensV = await lerItens(idV)
  ;[v1, v2] = itensV
  check(
    'programacao_salvar sem id usa a semana do mesmo início; no item com id só muda o que veio; trocar o equipamento refaz a equipe; remover exclui; o item novo entra no fim',
    idV2 === idV &&
      itensV.length === 3 &&
      v1.obs === 'mudou' &&
      v1.lados.join() === 'LD,LE' &&
      Number(v1.posicao_fim_m) === 1500 &&
      v2.equipamento_id === tp.B.id &&
      v2.equipe_id === eRocB.id &&
      Number(itensV[2].km_inicial) === 115 &&
      itensV[2].ordem === 4,
    JSON.stringify(
      itensV.map((i) => [i.ordem, i.obs, i.executor_nome, i.equipe_nome, i.km_inicial])
    )
  )

  // executado desta semana: X (extensão, dois lados), Y (remendo: contagem), Z (frente toda), W (um ponto)
  const idS = await rpc('programacao_salvar', {
    _obra_id: OP,
    _dados: {
      inicio: S,
      itens: [
        {
          frente_id: fDren.id,
          equipe_id: e1.id,
          trecho_id: br.id,
          lados: ['LD', 'LE'],
          km_inicial: 101,
          km_final: 102,
          obs: 'X'
        },
        {
          frente_id: fRem.id,
          equipe_id: e2.id,
          trecho_id: br.id,
          lados: ['LE'],
          km_inicial: 101,
          km_final: 103,
          obs: 'Y'
        },
        {
          frente_id: fRoc.id,
          trecho_id: br.id,
          lados: ['LD'],
          km_inicial: 100,
          km_final: 101,
          obs: 'Z'
        },
        {
          frente_id: fDren.id,
          equipe_id: e1.id,
          trecho_id: br.id,
          lados: ['LD'],
          km_inicial: 101.6,
          obs: 'W'
        }
      ]
    }
  })
  const [X, Y, Z, W] = await lerItens(idS)
  check(
    'executado do item: extensão por lado (união das faixas recortadas, sobreposição parcial de km e de lados, sem o outro executor nem o dia fora da semana); remendo e ponto contam os lançamentos; sem executor vale a frente toda',
    X.medida === 'extensao' &&
      Number(X.extensao_programada_m) === 2000 &&
      Number(X.extensao_executada_m) === 700 &&
      Number(X.percentual_executado) === 35 &&
      X.lancamentos === 3 &&
      X.ultimo_lancamento === T &&
      Y.medida === 'contagem' &&
      Y.lancamentos === 2 &&
      Y.percentual_executado === null &&
      Y.extensao_programada_m === null &&
      Z.medida === 'extensao' &&
      Number(Z.extensao_executada_m) === 600 &&
      Number(Z.percentual_executado) === 60 &&
      Z.lancamentos === 1 &&
      Z.executor_nome === null &&
      W.medida === 'contagem' &&
      W.lancamentos === 1 &&
      W.posicao_fim_m === null &&
      Number(W.km_inicial) === 101.6,
    JSON.stringify(
      [X, Y, Z, W].map((i) => [
        i.obs,
        i.medida,
        i.extensao_programada_m,
        i.extensao_executada_m,
        i.percentual_executado,
        i.lancamentos
      ])
    )
  )
  const [rS] = await q('vw_programacao_semana_resumo', (t) => t.select('*').eq('id', idS))
  check(
    'resumo da semana: itens, com execução, concluídos, extensão programada × executada e o % (também por frente)',
    rS.semana_atual === true &&
      rS.fim === somaDias(S, 6) &&
      rS.itens === 4 &&
      rS.itens_com_execucao === 4 &&
      rS.itens_concluidos === 2 &&
      Number(rS.extensao_programada_m) === 3000 &&
      Number(rS.extensao_executada_m) === 1300 &&
      Number(rS.percentual_executado) === 43.3 &&
      rS.lancamentos === 7 &&
      rS.frentes.length === 3 &&
      rS.frentes[0].frente_nome === 'Roçada mecanizada' &&
      Number(rS.frentes[0].percentual_executado) === 60 &&
      rS.frentes[2].itens_com_execucao === 1 &&
      rS.frentes[2].percentual_executado === null,
    JSON.stringify({
      ...rS,
      frentes: rS.frentes.map((f) => [f.frente_nome, f.itens, f.percentual_executado])
    })
  )

  // sugestão da próxima semana: onde parou, o sentido e a média de cada executor
  const sugerir = () => rpc('programacao_sugerir', { _obra_id: OP, _inicio: N })
  let sug = await sugerir()
  const achar = (nome) =>
    sug.sugestoes.find(
      (s) => s.equipamento_apelido === nome || (s.executor === 'equipe' && s.equipe_nome === nome)
    )
  let sA = achar('TP A')
  const sB = achar('TP B')
  const sC = achar('TP C')
  const sD = achar('TP D')
  const s3 = achar('Drenagem 3')
  const sR = sug.sugestoes.find((s) => s.frente_id === fRem.id)
  const km = (s) => s?.proposta && `${s.proposta.km_inicial}>${s.proposta.km_final}`
  check(
    'sugestão: dias de trabalho do calendário e as 2 semanas antes até hoje; TP A segue no km crescente nos dois lados (média 1.000 m × 5 dias), TP B volta (1.250 m), TP C para no fim do local, TP D pelo GPS',
    sug.inicio === N &&
      sug.janela.ate === T &&
      sug.janela.de === somaDias(T, -13) &&
      sug.dias_uteis.join() === '1,2,3,4,5' &&
      sA?.lados.join() === 'LD,LE' &&
      sA?.sentido === 'crescente' &&
      sA?.sentido_origem === 'historico' &&
      Number(sA?.media_diaria_m) === 1000 &&
      sA?.dias_trabalhados === 3 &&
      Number(sA?.onde_parou.km) === 105 &&
      km(sA) === '105>110' &&
      sA?.proposta.extensao_m === 5000 &&
      sA?.proposta.dias.join() === '1,2,3,4,5' &&
      sA?.proposta.limitado_pelo_fim === false &&
      sA?.proposta.equipamento_id === tp.A.id &&
      sA?.ja_programado === false &&
      sB?.lados.join() === 'LE' &&
      sB?.sentido === 'decrescente' &&
      sB?.sentido_origem === 'historico' &&
      Number(sB?.media_diaria_m) === 1250 &&
      km(sB) === '112.5>106.25' &&
      sC?.sentido === 'crescente' &&
      km(sC) === '119.5>120' &&
      sC?.proposta.limitado_pelo_fim === true &&
      sC?.proposta.extensao_m === 500 &&
      sD?.lados.join() === 'CC' &&
      sD?.sentido === 'decrescente' &&
      sD?.sentido_origem === 'gps' &&
      km(sD) === '108>103',
    JSON.stringify(
      [sA, sB, sC, sD].map(
        (s) =>
          s && [
            s.equipamento_apelido,
            s.lados,
            s.sentido,
            s.sentido_origem,
            s.media_diaria_m,
            s.dias_trabalhados,
            s.onde_parou?.km,
            km(s),
            s.motivo
          ]
      )
    )
  )
  check(
    'sugestão: sem produção nas 2 semanas e frente por ponto vêm sem proposta, com o motivo e onde parou',
    s3?.proposta === null &&
      s3?.motivo === 'sem_producao_recente' &&
      Number(s3?.onde_parou.km) === 101.5 &&
      s3?.media_diaria_m === null &&
      sR?.proposta === null &&
      sR?.motivo === 'frente_por_ponto' &&
      sR?.equipe_nome === 'Remendo 1',
    JSON.stringify(
      [s3, sR].map((s) => s && [s.equipe_nome, s.motivo, s.onde_parou, s.media_diaria_m])
    )
  )
  const [cal] = await q('calendario', (t) => t.select('id').eq('obra_id', OP).eq('padrao', true))
  const [feriado] = await q('calendario_definicao', (t) =>
    t
      .insert({
        calendario_id: cal.id,
        tipo: 'feriado',
        nome: 'Feriado e2e',
        data_inicio: somaDias(N, 2),
        data_fim: somaDias(N, 2)
      })
      .select()
  )
  sug = await sugerir()
  const sAFeriado = achar('TP A')
  await q('calendario_definicao', (t) => t.delete().eq('id', feriado.id).select('id'))
  check(
    'sugestão: o feriado do calendário da obra tira o dia da semana (4 dias, 4.000 m)',
    sug.dias_uteis.join() === '1,2,4,5' &&
      km(sAFeriado) === '105>109' &&
      sAFeriado?.proposta.dias.join() === '1,2,4,5',
    `${sug.dias_uteis} / ${km(sAFeriado)}`
  )

  // a proposta aceita entra na semana; a sugestão passa a dizer que o executor já está programado
  const idN = await rpc('programacao_salvar', {
    _obra_id: OP,
    _dados: { inicio: N, itens: [{ ...sA.proposta, interdicao: 'Sem interdição' }] }
  })
  const [nA] = await lerItens(idN)
  sug = await sugerir()
  sA = achar('TP A')
  check(
    'a proposta da sugestão entra direto em programacao_salvar; depois disso o executor aparece como já programado',
    Number(nA.posicao_inicio_m) === 5000 &&
      Number(nA.posicao_fim_m) === 10000 &&
      nA.lados.join() === 'LD,LE' &&
      nA.equipe_id === eRoc.id &&
      nA.dias.join() === '1,2,3,4,5' &&
      sA?.ja_programado === true &&
      achar('TP B')?.ja_programado === false,
    JSON.stringify([nA.posicao_inicio_m, nA.posicao_fim_m, nA.lados, sA?.ja_programado])
  )

  // app de campo: a semana atual e a próxima com o executado; a mesma versão volta sem o conteúdo
  const cp1 = await rpc('campo_programacao', { _obra_id: OP })
  const cpIgual = await rpc('campo_programacao', { _obra_id: OP, _versao: cp1.versao })
  const cpX = cp1.semanas?.[0]?.itens?.find((i) => i.id === X.id)
  const cpA = cp1.semanas?.[1]?.itens?.[0]
  await rpc('programacao_salvar', {
    _obra_id: OP,
    _dados: { id: idN, itens: [{ id: nA.id, obs: 'TP. ROC. ARTICULADA' }] }
  })
  const cp2 = await rpc('campo_programacao', { _obra_id: OP, _versao: cp1.versao })
  check(
    'campo_programacao: semana atual e próxima (não as outras), itens com frente, executor, lados com o nome, km do local, dias, interdição e o executado; versão igual volta sem o conteúdo e muda com a programação',
    /^[0-9a-f]{32}$/.test(cp1.versao) &&
      cp1.sem_mudanca === false &&
      cp1.semanas.length === 2 &&
      cp1.semanas[0].inicio === S &&
      cp1.semanas[0].atual === true &&
      cp1.semanas[1].inicio === N &&
      cp1.semanas[1].atual === false &&
      cp1.semanas[0].itens.length === 4 &&
      cpX?.executor === 'equipe' &&
      cpX?.equipe_nome === 'Drenagem 1' &&
      cpX?.lados?.map((l) => l.rotulo).join() === 'Sul,Norte' &&
      Number(cpX?.km_inicial) === 101 &&
      Number(cpX?.km_final) === 102 &&
      Number(cpX?.executado?.percentual) === 35 &&
      cpX?.executado?.lancamentos === 3 &&
      cpX?.frente_nome === 'Limpeza de drenagem' &&
      cpA?.executor === 'equipamento' &&
      cpA?.equipamento_apelido === 'TP A' &&
      cpA?.interdicao === 'Sem interdição' &&
      cpA?.dias?.join() === '1,2,3,4,5' &&
      cpIgual.sem_mudanca === true &&
      !('semanas' in cpIgual) &&
      cp2.sem_mudanca === false &&
      cp2.versao !== cp1.versao,
    JSON.stringify({
      n: cp1.semanas?.map((s) => [s.inicio, s.atual, s.itens.length]),
      cpX,
      igual: cpIgual,
      mudou: cp2.versao !== cp1.versao
    })
  )

  // envio: exige itens; travada até reabrir (pela função e direto nas tabelas); reabrir volta a rascunho
  const vazia = await rpc('programacao_salvar', {
    _obra_id: OP,
    _dados: { inicio: somaDias(S, 35) }
  })
  const envVazia = await sb.rpc('programacao_enviar', { _semana_id: vazia })
  const env = await rpc('programacao_enviar', { _semana_id: idS })
  const env2 = await rpc('programacao_enviar', { _semana_id: idS })
  const travada = await salvarP({
    id: idS,
    itens: [
      { frente_id: fDren.id, equipe_id: e1.id, trecho_id: br.id, lados: ['LD'], km_inicial: 110 }
    ]
  })
  const obsTravada = await salvarP({ id: idS, obs: 'outra' })
  const diretoIns = await sb.from('programacao_item').insert({
    semana_id: idS,
    obra_id: OP,
    frente_id: fDren.id,
    trecho_id: br.id,
    lados: ['LD'],
    posicao_inicio_m: 100
  })
  const diretoUpd = await sb
    .from('programacao_item')
    .update({ obs: 'x' })
    .eq('id', X.id)
    .select('id')
  const diretoDel = await sb.from('programacao_item').delete().eq('id', X.id).select('id')
  const delSemana = await sb.from('programacao_semana').delete().eq('id', idS).select('id')
  const aindaS = await q('programacao_item', (t) => t.select('id').eq('semana_id', idS))
  check(
    'enviar: semana sem itens é recusada; o banco grava quando e quem; reenviar não muda; enviada não aceita item, observação, alteração nem exclusão (pela função e direto)',
    /não tem itens para enviar/.test(motivo(envVazia)) &&
      env.situacao === 'enviada' &&
      !!env.enviada_em &&
      env.enviada_por === godId &&
      !!env.enviada_por_nome &&
      env2.enviada_em === env.enviada_em &&
      /já foi enviada: reabra-a para alterar/.test(motivo(travada)) &&
      /já foi enviada/.test(motivo(obsTravada)) &&
      !!diretoIns.error &&
      !!diretoUpd.error &&
      !!diretoDel.error &&
      /reabra-a antes de excluir/.test(motivo(delSemana)) &&
      aindaS.length === 4,
    [envVazia, travada, obsTravada, diretoIns, diretoUpd, diretoDel, delSemana]
      .map((r) => motivo(r).slice(0, 40))
      .join(' | ')
  )
  const reab = await rpc('programacao_reabrir', { _semana_id: idS })
  const depoisReabrir = await salvarP({ id: idS, obs: 'Reaberta para incluir o TRO' })
  check(
    'reabrir: volta a rascunho, guarda o último envio e a semana aceita alteração de novo',
    reab.situacao === 'rascunho' && reab.enviada_em === env.enviada_em && !depoisReabrir.error,
    `${reab.situacao} / ${reab.enviada_em} / ${motivo(depoisReabrir)}`
  )

  // cópia: a semana inteira para outra; destino com itens só com substituir; não copia para semana enviada
  const C = somaDias(S, 14)
  const idC = await rpc('programacao_copiar', { _obra_id: OP, _de: S, _para: C })
  const itensC = await lerItens(idC)
  const deNovo = await sb.rpc('programacao_copiar', { _obra_id: OP, _de: S, _para: C })
  const subst = await rpc('programacao_copiar', {
    _obra_id: OP,
    _de: N,
    _para: C,
    _substituir: true
  })
  const itensC2 = await lerItens(idC)
  const naTercaC = await sb.rpc('programacao_copiar', {
    _obra_id: OP,
    _de: S,
    _para: somaDias(C, 1)
  })
  const deVazia = await sb.rpc('programacao_copiar', {
    _obra_id: OP,
    _de: somaDias(S, 35),
    _para: somaDias(S, 42)
  })
  await rpc('programacao_enviar', { _semana_id: idS })
  const paraEnviada = await sb.rpc('programacao_copiar', {
    _obra_id: OP,
    _de: N,
    _para: S,
    _substituir: true
  })
  check(
    'copiar: cria o destino em rascunho com os itens da origem (lados, km, dias e executor); destino com itens só com substituir; dia que não é segunda, origem vazia e destino enviado são recusados',
    !!idC &&
      itensC.length === 4 &&
      itensC.map((i) => i.obs).join() === 'X,Y,Z,W' &&
      itensC[0].lados.join() === 'LD,LE' &&
      Number(itensC[0].km_inicial) === 101 &&
      itensC[0].semana_situacao === 'rascunho' &&
      itensC[0].lancamentos === 0 &&
      /já tem 4 itens: copie com substituir/.test(motivo(deNovo)) &&
      subst === idC &&
      itensC2.length === 1 &&
      itensC2[0].equipamento_id === tp.A.id &&
      /segunda-feira/.test(motivo(naTercaC)) &&
      /não tem programação para copiar/.test(motivo(deVazia)) &&
      /já foi enviada/.test(motivo(paraEnviada)),
    [deNovo, naTercaC, deVazia, paraEnviada].map((r) => motivo(r).slice(0, 50)).join(' | ')
  )

  Object.assign(prog, {
    semana: idS,
    semanaN: idN,
    itemN: nA.id,
    inicioN: N,
    inicioLivre: somaDias(S, 49)
  })
}

// ── 17. Diário de obra (migração 0084): proposta do dia, rascunho com fotos e legendas, aprovação, alerta e conector ─
// Obra de conserva própria (a capacidade `conserva` ainda está ligada pela seção 14): BR-070 do km 100 ao 105 com os
// lados Sul e Norte, roçada por equipamento (TP 01 e TP 02) e drenagem por equipe. O diário é de anteontem (dentro da
// janela do alerta). O conector fala com a API falsa (scripts/diario-local/api-falsa.mjs), que o roteiro sobe se ela não
// estiver no ar; se a função apontar para outro servidor, as conferências do conector falham sem chamar nada lá. Fica
// antes da seção 11, que confere o acesso às tabelas e funções daqui.
const obraDia = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra diário ${STAMP}`,
  codigo: `RDO-${STAMP}`
})
const rdo = { obra: obraDia.id, conectado: false }
let apiDiario = null
{
  const OD = obraDia.id
  const godId = auth.user.id
  const motivo = (r) => r.error?.message ?? 'passou'
  const somaDias = (s, n) => {
    const d = new Date(`${s}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }
  const T = iso(hoje)
  const D = somaDias(T, -2) // o dia do diário
  const D1 = somaDias(T, -3) // o dia anterior: um lançamento que não entra no diário de D
  const em = (dia, hhmm) => `${dia}T${hhmm}:00-03:00`
  const JPEG = Uint8Array.from(
    Buffer.from(
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
      'base64'
    )
  )
  const subir = async (pasta) => {
    const key = `${empresa.id}/${OD}/${pasta}/${crypto.randomUUID()}.jpg`
    const up = await sb.storage
      .from('acompanhamento-fotos')
      .upload(key, new Blob([JPEG], { type: 'image/jpeg' }), {
        contentType: 'image/jpeg',
        upsert: false
      })
    if (up.error) throw new Error(`upload da foto: ${up.error.message}`)
    return key
  }

  // cadastro e lançamentos: roçada com chuva às 8h10 (GPS), trechos encostados (juntam) e separados (duas faixas)
  await rpc('obra_definir_modalidade', { _obra_id: OD, _modalidade: 'conserva' })
  const [br] = await q('obra_trecho', (t) =>
    t
      .insert({
        obra_id: OD,
        nome: 'BR-070',
        unidade_espaco_padrao: 'km',
        comprimento_m: 5000,
        marcador_valor_inicial: 100,
        lado_rotulos: { LD: 'Sul', LE: 'Norte' }
      })
      .select()
  )
  const [eRoc, eDren] = await q('equipe', (t) =>
    t
      .insert(
        [
          { obra_id: OD, nome: 'Roçada A', tipo: 'Conserva', ordem: 1 },
          { obra_id: OD, nome: 'Drenagem 1', tipo: 'Conserva', ordem: 2 }
        ],
        { defaultToNull: false }
      )
      .select()
      .order('ordem')
  )
  const veics = await q('frota_veiculo', (t) =>
    t
      .insert([
        {
          empresa_id: empresa.id,
          prefixo: `RDA-${STAMP}`,
          tipo: 'trator',
          modelo: 'Trator com roçadeira'
        },
        {
          empresa_id: empresa.id,
          prefixo: `RDB-${STAMP}`,
          tipo: 'trator',
          modelo: 'Trator com roçadeira'
        }
      ])
      .select()
      .order('prefixo')
  )
  rdo.veiculos = veics.map((v) => v.id)
  const [tp1] = await q('obra_equipamento', (t) =>
    t
      .insert({ obra_id: OD, veiculo_id: veics[0].id, apelido: 'TP 01', equipe_id: eRoc.id })
      .select()
  )
  const [tp2] = await q('obra_equipamento', (t) =>
    t
      .insert({ obra_id: OD, veiculo_id: veics[1].id, apelido: 'TP 02', equipe_id: eRoc.id })
      .select()
  )
  const sv = (s) => rpc('conserva_servico_salvar', { _obra_id: OD, _servico: s })
  const sRoc = await sv({
    descricao: 'Roçada mecanizada',
    unidade: 'ha',
    modo_medicao: 'extensao_largura',
    medida_fator: 0.0001,
    pede_lado: true,
    pede_chuva: true
  })
  const sDren = await sv({
    descricao: 'Limpeza de drenagem',
    unidade: 'm',
    modo_medicao: 'extensao',
    pede_lado: true
  })
  const [fRoc, fDren] = await q('obra_frente', (t) =>
    t
      .insert(
        [
          {
            obra_id: OD,
            nome: 'Roçada mecanizada',
            layout: 'area_lado',
            executor: 'equipamento',
            ordem: 1
          },
          { obra_id: OD, nome: 'Limpeza de drenagem', layout: 'extensao_lados', ordem: 2 }
        ],
        { defaultToNull: false }
      )
      .select()
      .order('ordem')
  )
  await rpc('conserva_frente_servicos_salvar', { _frente_id: fRoc.id, _servicos: [sRoc] })
  await rpc('conserva_frente_servicos_salvar', { _frente_id: fDren.id, _servicos: [sDren] })
  const lanc = await rpc('producao_salvar', {
    _origem: 'app',
    _importacao_id: null,
    _registros: [
      {
        data: D,
        item_orcamentario_id: sRoc,
        equipamento_id: tp1.id,
        lado: 'LD',
        posicao_inicio_m: 0,
        posicao_fim_m: 500,
        largura_m: 4,
        chuva: true,
        gps: { inicio: { lat: -16.7, lng: -49.3, em: em(D, '08:10') } }
      },
      {
        data: D,
        item_orcamentario_id: sRoc,
        equipamento_id: tp1.id,
        lado: 'LD',
        posicao_inicio_m: 500,
        posicao_fim_m: 1200,
        largura_m: 4
      },
      {
        data: D,
        item_orcamentario_id: sRoc,
        equipamento_id: tp2.id,
        lado: 'LE',
        posicao_inicio_m: 4000,
        posicao_fim_m: 3000,
        largura_m: 4
      },
      {
        data: D,
        item_orcamentario_id: sRoc,
        equipamento_id: tp2.id,
        lado: 'LE',
        posicao_inicio_m: 4500,
        posicao_fim_m: 5000,
        largura_m: 4
      },
      {
        data: D,
        item_orcamentario_id: sDren,
        equipe_id: eDren.id,
        lado: 'LD',
        posicao_inicio_m: 2000,
        posicao_fim_m: 2300
      },
      {
        data: D1,
        item_orcamentario_id: sDren,
        equipe_id: eDren.id,
        lado: 'LD',
        posicao_inicio_m: 2300,
        posicao_fim_m: 2600
      }
    ].map((r) => ({ obra_id: OD, trecho_id: br.id, ...r }))
  })

  // fotos: a do lançamento de roçada, uma geral do dia, uma da véspera (fica fora) e a demanda atendida no dia (a
  // evidência do cliente fica fora; a correção entra)
  const kProd = await subir('rdo')
  const kGeral = await subir('rdo')
  const kVelha = await subir('rdo')
  await q('acompanhamento_foto', (t) =>
    t
      .insert([
        {
          obra_id: OD,
          producao_id: lanc.ids[0],
          storage_key: kProd,
          mime: 'image/jpeg',
          captured_at: em(D, '09:30'),
          lat: -16.7,
          lng: -49.301
        },
        {
          obra_id: OD,
          storage_key: kGeral,
          mime: 'image/jpeg',
          captured_at: em(D, '16:00'),
          servico_nome: 'Vista geral'
        },
        { obra_id: OD, storage_key: kVelha, mime: 'image/jpeg', captured_at: em(D1, '10:00') }
      ])
      .select('id')
  )
  await rpc('demanda_tipos_salvar', { _obra_id: OD, _tipos: [{ nome: 'TRO', prazo_horas: 24 }] })
  const kEvid = await subir('demanda')
  const idDem = await rpc('demanda_salvar', {
    _obra_id: OD,
    _dados: {
      tipo: 'TRO',
      numero: `RDO-${STAMP}`,
      recebida_em: D1,
      itens: [
        {
          trecho_id: br.id,
          lado: 'LD',
          km_inicial: 102,
          elemento: 'SARJETA',
          acao: 'LIMPAR',
          evidencias: [{ storage_key: kEvid, mime: 'image/jpeg' }]
        }
      ]
    }
  })
  const [itemDem] = await q('demanda_item', (t) => t.select('id').eq('demanda_id', idDem))
  const kCorr = await subir('demanda')
  await rpc('demanda_item_atender', {
    _item_id: itemDem.id,
    _dados: {
      situacao: 'atendido',
      atendido_em: em(D, '15:00'),
      producao_id: lanc.ids[4],
      obs: 'Sarjeta limpa',
      fotos: [{ storage_key: kCorr, mime: 'image/jpeg', captured_at: em(D, '14:50') }]
    }
  })
  const fotosObra = await q('acompanhamento_foto', (t) =>
    t.select('id, storage_key').eq('obra_id', OD)
  )
  const fid = (k) => fotosObra.find((f) => f.storage_key === k)?.id
  const [fProd, fGeral, fVelha, fEvid, fCorr] = [kProd, kGeral, kVelha, kEvid, kCorr].map(fid)

  // a proposta do dia
  const [cal] = await q('calendario', (t) =>
    t.select('semana').eq('obra_id', OD).eq('padrao', true)
  )
  const isoDow = (s) => new Date(`${s}T12:00:00Z`).getUTCDay() || 7
  const diaCal = cal?.semana?.[isoDow(D) - 1]
  const hm = (ini, horas) => {
    const [h, m] = ini.split(':').map(Number)
    const t = (h * 60 + m + Math.round(horas * 60)) % 1440
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
  }
  const expIni = Number(diaCal?.horas) > 0 ? diaCal.inicio.slice(0, 5) : null
  const expFim = Number(diaCal?.horas) > 0 ? hm(diaCal.inicio, Number(diaCal.horas)) : null
  const m1 = await rpc('diario_montar', { _obra_id: OD, _data: D })
  const [a1, a2, a3] = m1.atividades
  check(
    'diário/montar: atividades por frente, serviço, local e lado, com a quantidade na unidade do serviço e as faixas de km juntadas (encostadas viram uma; separadas, duas)',
    m1.lancamentos === 5 &&
      m1.diario === null &&
      m1.atividades.length === 3 &&
      a1.frente === 'Roçada mecanizada' &&
      a1.lado === 'LD' &&
      a1.lado_rotulo === 'Sul' &&
      a1.km_texto === '100 a 101,2' &&
      Number(a1.quantidade) === 0.48 &&
      a1.unidade === 'ha' &&
      a1.executor === 'TP 01' &&
      a1.lancamentos === 2 &&
      a1.chuva === true &&
      a1.local === 'BR-070' &&
      a1.frente_id === fRoc.id &&
      a2.lado_rotulo === 'Norte' &&
      a2.km_texto === '103 a 104; 104,5 a 105' &&
      a2.faixas.length === 2 &&
      Number(a2.quantidade) === 0.6 &&
      a2.executor === 'TP 02' &&
      a2.chuva === false &&
      a3.frente === 'Limpeza de drenagem' &&
      a3.km_texto === '102 a 102,3' &&
      Number(a3.quantidade) === 300 &&
      a3.unidade === 'm' &&
      a3.executor === 'Drenagem 1',
    JSON.stringify(
      m1.atividades.map((a) => [
        a.frente,
        a.lado_rotulo,
        a.km_texto,
        a.quantidade,
        a.unidade,
        a.executor,
        a.lancamentos
      ])
    )
  )
  check(
    'diário/montar: clima pela chuva marcada (8h10 = manhã), equipamentos e equipes do dia, efetivo a informar pelas equipes e expediente do calendário',
    m1.clima.manha === 'chuva' &&
      m1.clima.tarde === 'bom' &&
      m1.clima.noite === null &&
      m1.chuva.lancamentos === 1 &&
      m1.chuva.frentes.join() === 'Roçada mecanizada' &&
      m1.equipamentos.length === 2 &&
      m1.equipamentos[0].apelido === 'TP 01' &&
      m1.equipamentos[0].equipamento_id === tp1.id &&
      m1.equipamentos[0].descricao === `Trator com roçadeira (RDA-${STAMP})` &&
      m1.equipamentos[0].lancamentos === 2 &&
      m1.equipes.length === 2 &&
      m1.equipes[0].nome === 'Roçada A' &&
      m1.equipes[0].lancamentos === 4 &&
      m1.efetivo.length === 2 &&
      m1.efetivo.every((e) => e.quantidade === null) &&
      m1.efetivo_origem?.tipo === 'equipes' &&
      m1.expediente_inicio === expIni &&
      m1.expediente_fim === expFim &&
      (expIni ? m1.expediente_origem?.tipo === 'calendario' : m1.expediente_origem === null),
    JSON.stringify({
      clima: m1.clima,
      chuva: m1.chuva,
      eq: m1.equipamentos.map((e) => [e.apelido, e.descricao, e.lancamentos]),
      equipes: m1.equipes.map((e) => [e.nome, e.lancamentos]),
      exp: [m1.expediente_inicio, m1.expediente_fim, expIni, expFim]
    })
  )
  await q('obra_equipamento', (t) => t.update({ veiculo_id: null }).eq('id', tp2.id).select('id'))
  const mVaga = await rpc('diario_montar', { _obra_id: OD, _data: D })
  await q('obra_equipamento', (t) =>
    t.update({ veiculo_id: veics[1].id }).eq('id', tp2.id).select('id')
  )
  check(
    'diário/montar: a vaga sem trator fixo continua na lista de equipamentos do dia, descrita pelo apelido',
    mVaga.equipamentos.length === 2 &&
      mVaga.equipamentos[1].apelido === 'TP 02' &&
      mVaga.equipamentos[1].descricao === 'TP 02' &&
      mVaga.equipamentos[1].equipamento_id === tp2.id,
    JSON.stringify(mVaga.equipamentos.map((e) => [e.apelido, e.descricao]))
  )
  const [dm] = m1.demandas
  check(
    'diário/montar: a demanda atendida no dia (tipo, número, o quê, onde, quem atendeu) e as fotos candidatas na ordem da hora, com a legenda sugerida, sem a evidência do cliente nem a foto da véspera',
    m1.demandas.length === 1 &&
      dm.tipo === 'TRO' &&
      dm.numero === `RDO-${STAMP}` &&
      dm.elemento === 'SARJETA' &&
      dm.acao === 'LIMPAR' &&
      dm.km_texto === '102' &&
      dm.lado_rotulo === 'Sul' &&
      dm.obs === 'Sarjeta limpa' &&
      dm.fotos_correcao === 1 &&
      dm.lancamentos === 1 &&
      !!dm.atendido_por_nome &&
      m1.fotos.map((f) => f.foto_id).join() === [fProd, fCorr, fGeral].join() &&
      m1.fotos_total === 3 &&
      m1.fotos.map((f) => f.papel).join() === 'producao,correcao,producao' &&
      m1.fotos[0].hora === '09:30' &&
      m1.fotos[0].legenda_sugerida === 'Roçada mecanizada · BR-070 km 100 a 100,5 · Sul' &&
      m1.fotos[0].executor === 'TP 01' &&
      m1.fotos[1].legenda_sugerida ===
        `Correção TRO RDO-${STAMP}: SARJETA — LIMPAR · BR-070 km 102 · Sul` &&
      m1.fotos[2].legenda_sugerida === 'Vista geral' &&
      !m1.fotos.some((f) => f.foto_id === fEvid || f.foto_id === fVelha) &&
      m1.fotos.every((f) => f.no_diario === false),
    JSON.stringify({
      dem: m1.demandas,
      fotos: m1.fotos.map((f) => [f.papel, f.hora, f.legenda_sugerida])
    })
  )
  const futuro = await sb.rpc('diario_montar', { _obra_id: OD, _data: somaDias(T, 1) })
  check(
    'diário/montar: dia futuro é recusado',
    /data é futura/.test(motivo(futuro)),
    motivo(futuro)
  )

  // composição do dia: a administração da obra (fora das equipes de campo) e as equipes com os recursos do tipo
  const admSalvar = (itens) =>
    sb.rpc('diario_administracao_salvar', { _obra_id: OD, _itens: itens })
  const admRecusas = {
    categoria: await admSalvar([{ categoria: 'material', descricao: 'Areia' }]),
    vazio: await admSalvar([{ descricao: '  ' }]),
    negativo: await admSalvar([{ descricao: 'Engenheiro', quantidade: -1 }]),
    vinculo: await admSalvar([{ descricao: 'Engenheiro', vinculo: 'cooperado' }])
  }
  const nAdm = await rpc('diario_administracao_salvar', {
    _obra_id: OD,
    _itens: [
      { categoria: 'mao_de_obra', descricao: 'Engenheiro', quantidade: 1 },
      {
        categoria: 'mao_de_obra',
        descricao: 'Motorista de prancha',
        quantidade: 1,
        vinculo: 'terceiros'
      },
      {
        categoria: 'equipamento',
        descricao: 'Caminhão comboio',
        quantidade: 1,
        vinculo: 'terceiros'
      }
    ]
  })
  const admLida = await q('obra_diario_administracao', (t) =>
    t.select('categoria, descricao, quantidade, vinculo, ordem').eq('obra_id', OD).order('ordem')
  )
  check(
    'diário/administração: grava a estrutura padrão da obra (vínculo só na mão de obra, própria por padrão) e recusa categoria, descrição vazia, quantidade negativa e vínculo inválidos',
    nAdm === 3 &&
      admLida.length === 3 &&
      admLida[0].vinculo === 'propria' &&
      admLida[1].vinculo === 'terceiros' &&
      admLida[2].categoria === 'equipamento' &&
      admLida[2].vinculo === null &&
      /categoria/.test(motivo(admRecusas.categoria)) &&
      /informe a função/.test(motivo(admRecusas.vazio)) &&
      /negativa/.test(motivo(admRecusas.negativo)) &&
      /vínculo/.test(motivo(admRecusas.vinculo)),
    JSON.stringify({
      nAdm,
      admLida,
      recusas: Object.fromEntries(
        Object.entries(admRecusas).map(([k, r]) => [k, motivo(r).slice(0, 60)])
      )
    })
  )
  await rpc('conserva_frente_recursos_salvar', {
    _frente_id: fRoc.id,
    _recursos: [
      { categoria: 'mao_de_obra', descricao: 'Operador de trator', quantidade: 2 },
      { categoria: 'mao_de_obra', descricao: 'Sinaleiro', quantidade: 1, vinculo: 'terceiros' },
      { categoria: 'equipamento', descricao: 'Trator com roçadeira', quantidade: 2 }
    ]
  })
  await q('equipe', (t) => t.update({ frente_id: fRoc.id }).eq('id', eRoc.id).select('id'))
  await rpc('conserva_servico_salvar', {
    _obra_id: OD,
    _servico: { id: sRoc, texto_diario: 'Roçada mecanizada da faixa de domínio.' }
  })
  const recRoc = await q('obra_frente_recurso', (t) =>
    t.select('descricao, vinculo').eq('frente_id', fRoc.id).order('ordem')
  )
  const mc = await rpc('diario_montar', { _obra_id: OD, _data: D })
  const eqRoc = mc.equipes_da_obra.find((e) => e.equipe_id === eRoc.id)
  const eqDren = mc.equipes_da_obra.find((e) => e.equipe_id === eDren.id)
  const efAdm = mc.efetivo.filter((e) => e.grupo === 'administracao')
  const efRoc = mc.efetivo.filter((e) => e.grupo === 'equipe' && e.equipe_id === eRoc.id)
  const atRoc = mc.atividades.find((a) => a.item_orcamentario_id === sRoc)
  check(
    'diário/montar com composição: a administração e as equipes que trabalharam no dia (a do trator pelo equipamento), com os recursos do tipo e o vínculo; o serviço leva o texto do diário e a equipe',
    mc.efetivo_origem?.tipo === 'composicao' &&
      mc.administracao.length === 3 &&
      efAdm.map((e) => `${e.funcao}:${e.vinculo}:${e.quantidade}`).join() ===
        'Engenheiro:propria:1,Motorista de prancha:terceiros:1' &&
      eqRoc?.sugerida === true &&
      eqRoc.lancamentos === 4 &&
      eqRoc.recursos.length === 3 &&
      eqDren?.sugerida === true &&
      eqDren.recursos.length === 0 &&
      efRoc.map((e) => `${e.funcao}:${e.vinculo}:${e.quantidade}`).join() ===
        'Operador de trator:propria:2,Sinaleiro:terceiros:1' &&
      efRoc[0].equipe_nome === 'Roçada A' &&
      mc.equipamentos.some(
        (e) => e.grupo === 'administracao' && e.descricao === 'Caminhão comboio'
      ) &&
      mc.equipamentos.some(
        (e) =>
          e.grupo === 'equipe' &&
          e.equipe_id === eRoc.id &&
          e.descricao === 'Trator com roçadeira' &&
          Number(e.quantidade) === 2
      ) &&
      atRoc?.texto_diario === 'Roçada mecanizada da faixa de domínio.' &&
      atRoc?.equipe_nome === 'Roçada A' &&
      Array.isArray(mc.programacao) &&
      recRoc.map((r) => r.vinculo).join() === 'propria,terceiros,propria',
    JSON.stringify({
      origem: mc.efetivo_origem,
      efetivo: mc.efetivo.map((e) => [e.grupo, e.equipe_nome, e.funcao, e.vinculo, e.quantidade]),
      equipes: mc.equipes_da_obra.map((e) => [
        e.nome,
        e.sugerida,
        e.lancamentos,
        e.recursos.length
      ]),
      atRoc: [atRoc?.texto_diario, atRoc?.equipe_nome]
    })
  )
  // volta ao cadastro sem composição: o resto da seção confere o diário montado pelas equipes
  await rpc('diario_administracao_salvar', { _obra_id: OD, _itens: [] })
  await rpc('conserva_frente_recursos_salvar', { _frente_id: fRoc.id, _recursos: [] })
  await q('equipe', (t) => t.update({ frente_id: null }).eq('id', eRoc.id).select('id'))
  await rpc('conserva_servico_salvar', { _obra_id: OD, _servico: { id: sRoc, texto_diario: null } })

  // salvar: as recusas (nada fica gravado) e o rascunho com as fotos e legendas
  const salvar = (d) => sb.rpc('diario_salvar', { _obra_id: OD, _dados: d })
  const [fotoAlheia] = await q('acompanhamento_foto', (t) =>
    t.select('id').eq('obra_id', obraCons.id).is('excluida_em', null).limit(1)
  )
  const [equipAlheio] = await q('obra_equipamento', (t) =>
    t.select('id').eq('obra_id', obraCons.id).limit(1)
  )
  const recusas = {
    clima: await salvar({ data: D, clima: { manha: 'sol' } }),
    periodo: await salvar({ data: D, clima: { madrugada: 'bom' } }),
    funcao: await salvar({ data: D, efetivo: [{ quantidade: 2 }] }),
    pessoas: await salvar({ data: D, efetivo: [{ funcao: 'Ajudante', quantidade: 2.5 }] }),
    atividade: await salvar({ data: D, atividades: [{ quantidade: 3 }] }),
    evidencia: await salvar({ data: D, fotos: [{ foto_id: fEvid }] }),
    alheia: await salvar({ data: D, fotos: [{ foto_id: fotoAlheia?.id ?? crypto.randomUUID() }] }),
    repetida: await salvar({ data: D, fotos: [{ foto_id: fProd }, { foto_id: fProd }] }),
    equipamento: await salvar({
      data: D,
      equipamentos: [
        { descricao: 'Trator', equipamento_id: equipAlheio?.id ?? crypto.randomUUID() }
      ]
    }),
    horario: await salvar({ data: D, expediente_inicio: '25h' }),
    dataRuim: await salvar({ data: '31/02/2026' }),
    futura: await salvar({ data: somaDias(T, 2) }),
    semData: await salvar({ ocorrencias: 'x' })
  }
  const nadaGravado = await q('obra_diario', (t) => t.select('id').eq('obra_id', OD))
  check(
    'diário/salvar: clima, período, função, número de pessoas, atividade vazia, foto de evidência, de outra obra ou repetida, equipamento de outra obra, horário, data inválida, futura ou sem data são recusados, e nada fica gravado',
    /Clima inválido de manha/.test(motivo(recusas.clima)) &&
      /Período do clima inválido/.test(motivo(recusas.periodo)) &&
      /Efetivo, linha 1: informe a função/.test(motivo(recusas.funcao)) &&
      /número de pessoas/.test(motivo(recusas.pessoas)) &&
      /Atividades, linha 1/.test(motivo(recusas.atividade)) &&
      /Foto 1: A foto de evidência/.test(motivo(recusas.evidencia)) &&
      /Foto 1: Foto de outra obra/.test(motivo(recusas.alheia)) &&
      /Foto 2: foto repetida/.test(motivo(recusas.repetida)) &&
      /Equipamentos, linha 1: equipamento de outra obra/.test(motivo(recusas.equipamento)) &&
      /Horário inválido/.test(motivo(recusas.horario)) &&
      /Data inválida/.test(motivo(recusas.dataRuim)) &&
      /data é futura/.test(motivo(recusas.futura)) &&
      /Informe o dia/.test(motivo(recusas.semData)) &&
      nadaGravado.length === 0,
    JSON.stringify(
      Object.fromEntries(Object.entries(recusas).map(([k, r]) => [k, motivo(r).slice(0, 60)]))
    )
  )
  const idD = await rpc('diario_salvar', {
    _obra_id: OD,
    _dados: {
      data: D,
      clima: { manha: 'Chuva', tarde: 'bom', noite: 'Impraticável' },
      chuva_mm: '12,5',
      expediente_inicio: '07:00',
      expediente_fim: '17:00',
      efetivo: [
        { funcao: 'Operador de trator', quantidade: 2 },
        { funcao: ' Ajudante ', quantidade: '3' }
      ],
      equipamentos: m1.equipamentos.map((e) => ({ ...e, horas: 8 })),
      atividades: m1.atividades,
      ocorrencias: '  Chuva das 8h às 9h no km 100.  ',
      fotos: [
        { foto_id: fProd, legenda: m1.fotos[0].legenda_sugerida },
        { foto_id: fCorr, legenda: 'Sarjeta limpa (TRO)' }
      ]
    }
  })
  const lerD = async (id) => (await q('vw_obra_diario', (t) => t.select('*').eq('id', id)))[0]
  const lerF = (id) =>
    q('vw_obra_diario_foto', (t) => t.select('*').eq('diario_id', id).order('ordem'))
  const d1 = await lerD(idD)
  const f1 = await lerF(idD)
  check(
    'diário/salvar: cria o rascunho do dia com o clima normalizado, chuva em mm, expediente, efetivo, equipamentos, atividades, ocorrências sem espaços e as fotos com legenda, na ordem',
    d1.situacao === 'rascunho' &&
      d1.clima.manha === 'chuva' &&
      d1.clima.tarde === 'bom' &&
      d1.clima.noite === 'impraticavel' &&
      Number(d1.chuva_mm) === 12.5 &&
      d1.expediente_inicio === '07:00:00' &&
      d1.expediente_fim === '17:00:00' &&
      d1.efetivo[1].funcao === 'Ajudante' &&
      d1.efetivo[1].quantidade === 3 &&
      Number(d1.efetivo_total) === 5 &&
      Number(d1.equipamentos_total) === 2 &&
      d1.equipamentos[0].horas === 8 &&
      d1.atividades_total === 3 &&
      d1.ocorrencias === 'Chuva das 8h às 9h no km 100.' &&
      d1.fotos_total === 2 &&
      d1.criado_por === godId &&
      !!d1.criado_por_nome &&
      d1.aprovado_em === null &&
      d1.externo === null &&
      d1.dia_semana === isoDow(D) &&
      f1.length === 2 &&
      f1[0].foto_id === fProd &&
      f1[0].legenda === m1.fotos[0].legenda_sugerida &&
      f1[0].papel === 'producao' &&
      f1[0].storage_key === kProd &&
      f1[0].ordem === 1 &&
      f1[1].foto_id === fCorr &&
      f1[1].papel === 'correcao' &&
      f1[1].excluida === false,
    JSON.stringify({
      d1: {
        clima: d1.clima,
        chuva: d1.chuva_mm,
        ef: d1.efetivo,
        exp: [d1.expediente_inicio, d1.expediente_fim],
        oc: d1.ocorrencias
      },
      f1: f1.map((f) => [f.papel, f.ordem, f.legenda])
    })
  )
  const idD2 = await rpc('diario_salvar', {
    _obra_id: OD,
    _dados: { data: D, fotos: [{ foto_id: fCorr, legenda: 'Sarjeta limpa' }, { foto_id: fGeral }] }
  })
  const d2 = await lerD(idD)
  const f2 = await lerF(idD)
  const m2 = await rpc('diario_montar', { _obra_id: OD, _data: D })
  check(
    'diário/salvar: sem id usa o diário do dia; `fotos` troca a lista inteira (sai a que não veio) e o que não veio continua; montar mostra o diário e as fotos já escolhidas',
    idD2 === idD &&
      f2.map((f) => [f.foto_id, f.ordem, f.legenda]).join('|') ===
        [
          [fCorr, 1, 'Sarjeta limpa'],
          [fGeral, 2, null]
        ].join('|') &&
      d2.ocorrencias === d1.ocorrencias &&
      d2.efetivo.length === 2 &&
      m2.diario?.id === idD &&
      m2.diario?.situacao === 'rascunho' &&
      m2.diario?.fotos === 2 &&
      m2.fotos.find((f) => f.foto_id === fCorr)?.no_diario === true &&
      m2.fotos.find((f) => f.foto_id === fCorr)?.legenda === 'Sarjeta limpa' &&
      m2.fotos.find((f) => f.foto_id === fProd)?.no_diario === false,
    JSON.stringify({ f2: f2.map((f) => [f.ordem, f.legenda]), m2: m2.diario })
  )
  const outroDoDia = await sb.from('obra_diario').insert({ obra_id: OD, data: D })
  const jaAprovado = await sb
    .from('obra_diario')
    .insert({ obra_id: OD, data: D1, situacao: 'aprovado' })
  const externoTela = await q('obra_diario', (t) =>
    t
      .update({ externo: { id: 'forjado' } })
      .eq('id', idD)
      .select('externo')
  )
  const outroDia = await sb.from('obra_diario').update({ data: D1 }).eq('id', idD).select('id')
  check(
    'diário: um por dia; nasce em rascunho; o dia não muda; o estado no sistema externo é do conector (o que a tela manda não vale)',
    !!outroDoDia.error &&
      /rascunho e aprove depois/.test(motivo(jaAprovado)) &&
      externoTela[0]?.externo === null &&
      /não muda de dia/.test(motivo(outroDia)),
    [outroDoDia, jaAprovado, outroDia].map((r) => motivo(r).slice(0, 50)).join(' | ')
  )

  // alerta: o dia com rascunho e o dia sem diário; aprovar resolve o do dia
  const alertasDia = async () => {
    await fn('acompanhamento-alertas-recalcular', { obra_id: OD })
    return q('acompanhamento_alerta', (t) =>
      t
        .select('chave, severidade, status, titulo, contexto')
        .eq('obra_id', OD)
        .eq('tipo', 'diario_pendente')
    )
  }
  const al1 = await alertasDia()
  const alD = al1.find((a) => a.chave === `diario_pendente|dia:${D}`)
  const alD1 = al1.find((a) => a.chave === `diario_pendente|dia:${D1}`)
  check(
    'alerta diario_pendente: um por dia com lançamento sem diário aprovado (rascunho: falta aprovar; sem diário: não feito), atenção para os dias antes de ontem',
    al1.length === 2 &&
      alD?.status === 'aberto' &&
      alD.severidade === 'warn' &&
      /em rascunho: falta aprovar/.test(alD.titulo) &&
      alD.contexto?.diario_id === idD &&
      alD1?.status === 'aberto' &&
      /não feito — 1 lançamento/.test(alD1.titulo),
    JSON.stringify(al1.map((a) => [a.chave, a.severidade, a.status, a.titulo]))
  )

  // o retrato: a frente da roçada é do contrato 20; o 21 (ativo, sem frente com atividade no dia) não entra; a tela
  // não grava o retrato (só o banco, na aprovação)
  const [c20] = await q('obra_contrato', (t) =>
    t
      .insert([
        { obra_id: OD, numero: '20', nome: 'Conserva BR-070', cliente: 'DNIT', ordem: 1 },
        { obra_id: OD, numero: '21', nome: 'Outro trecho', ordem: 2 }
      ])
      .select()
      .order('numero')
  )
  await q('obra_frente', (t) => t.update({ contrato_id: c20.id }).eq('id', fRoc.id).select('id'))
  const retratoForjado = await q('obra_diario', (t) =>
    t
      .update({ retrato: { forjado: true } })
      .eq('id', idD)
      .select('retrato')
  )

  // aprovar trava (pela função e direto nas tabelas); reabrir volta a rascunho e guarda a última aprovação
  const ap = await rpc('diario_aprovar', { _diario_id: idD })
  const ap2 = await rpc('diario_aprovar', { _diario_id: idD })
  const travas = {
    funcao: await salvar({ id: idD, ocorrencias: 'outra' }),
    fotos: await salvar({ data: D, fotos: [] }),
    direto: await sb.from('obra_diario').update({ ocorrencias: 'x' }).eq('id', idD).select('id'),
    fotoNova: await sb
      .from('obra_diario_foto')
      .insert({ diario_id: idD, obra_id: OD, foto_id: fProd }),
    fotoSai: await sb.from('obra_diario_foto').delete().eq('diario_id', idD).select('foto_id'),
    legenda: await sb
      .from('obra_diario_foto')
      .update({ legenda: 'x' })
      .eq('diario_id', idD)
      .select('foto_id'),
    exclusao: await sb.from('obra_diario').delete().eq('id', idD).select('id')
  }
  const fAprov = await lerF(idD)
  check(
    'diário/aprovar: o banco grava quando e quem; aprovar de novo não muda; aprovado não aceita conteúdo, foto nem legenda, nem é excluído (pela função e direto)',
    ap.situacao === 'aprovado' &&
      !!ap.aprovado_em &&
      ap.aprovado_por === godId &&
      !!ap.aprovado_por_nome &&
      ap2.aprovado_em === ap.aprovado_em &&
      /já foi aprovado: reabra-o para alterar/.test(motivo(travas.funcao)) &&
      /já foi aprovado/.test(motivo(travas.fotos)) &&
      /já foi aprovado/.test(motivo(travas.direto)) &&
      /reabra-o para alterar as fotos/.test(motivo(travas.fotoNova)) &&
      /reabra-o para alterar as fotos/.test(motivo(travas.fotoSai)) &&
      /reabra-o/.test(motivo(travas.legenda)) &&
      /reabra-o antes de excluir/.test(motivo(travas.exclusao)) &&
      fAprov.length === 2,
    JSON.stringify(
      Object.fromEntries(Object.entries(travas).map(([k, r]) => [k, motivo(r).slice(0, 50)]))
    )
  )
  const rt = ap.retrato
  await q('obra_contrato', (t) =>
    t.update({ nome: 'Conserva BR-070 (renomeado)' }).eq('id', c20.id).select('id')
  )
  const dDepois = await lerD(idD)
  check(
    'diário/aprovar: o banco grava o retrato (obra e empresa, o contrato da frente com atividade no dia, a demanda atendida com a hora e quem aprovou); a tela não o forja e ele não muda quando a obra muda depois',
    retratoForjado[0]?.retrato === null &&
      rt?.versao === 1 &&
      rt.obra?.codigo === `RDO-${STAMP}` &&
      rt.obra?.empresa === `E2E Construtora ${STAMP}` &&
      rt.contratos_origem === 'frentes' &&
      rt.contratos?.map((c) => `${c.numero}|${c.nome}|${c.cliente}`).join() ===
        '20|Conserva BR-070|DNIT' &&
      rt.demandas?.length === 1 &&
      rt.demandas[0].numero === `RDO-${STAMP}` &&
      rt.demandas[0].elemento === 'SARJETA' &&
      rt.demandas[0].acao === 'LIMPAR' &&
      rt.demandas[0].km_texto === '102' &&
      rt.demandas[0].lado_rotulo === 'Sul' &&
      rt.demandas[0].hora === '15:00' &&
      rt.aprovado_em === ap.aprovado_em &&
      rt.aprovado_por === godId &&
      rt.aprovado_por_nome === ap.aprovado_por_nome &&
      JSON.stringify(ap2.retrato) === JSON.stringify(rt) &&
      JSON.stringify(dDepois.retrato) === JSON.stringify(rt),
    JSON.stringify({ forjado: retratoForjado[0]?.retrato, rt })
  )
  const al2 = await alertasDia()
  check(
    'alerta diario_pendente: aprovado o diário, o alerta do dia é resolvido e o do dia sem diário continua',
    al2.find((a) => a.chave === `diario_pendente|dia:${D}`)?.status === 'resolvido' &&
      al2.find((a) => a.chave === `diario_pendente|dia:${D1}`)?.status === 'aberto',
    JSON.stringify(al2.map((a) => [a.chave, a.status]))
  )
  const re = await rpc('diario_reabrir', { _diario_id: idD })
  const depoisReabrir = await salvar({ id: idD, comentarios: 'Reaberto para incluir a foto geral' })
  const ap3 = await rpc('diario_aprovar', { _diario_id: idD })
  check(
    'diário/reabrir: volta a rascunho com a última aprovação guardada e aceita alteração; aprovar de novo grava a nova aprovação',
    re.situacao === 'rascunho' &&
      re.aprovado_em === ap.aprovado_em &&
      !depoisReabrir.error &&
      ap3.situacao === 'aprovado' &&
      ap3.comentarios === 'Reaberto para incluir a foto geral' &&
      new Date(ap3.aprovado_em) >= new Date(ap.aprovado_em),
    `${re.situacao} / ${motivo(depoisReabrir)} / ${ap3.situacao}`
  )

  // a proposta de um dia sem lançamento: efetivo e expediente do último diário
  rdo.rascunho = await rpc('diario_salvar', {
    _obra_id: OD,
    _dados: { data: D1, ocorrencias: 'Rascunho da véspera' }
  })
  const mOntem = await rpc('diario_montar', { _obra_id: OD, _data: somaDias(T, -1) })
  check(
    'diário/montar: dia sem lançamento vem vazio, com o efetivo e o expediente do último diário',
    mOntem.lancamentos === 0 &&
      mOntem.atividades.length === 0 &&
      mOntem.clima.manha === null &&
      mOntem.efetivo_origem?.tipo === 'ultimo_diario' &&
      mOntem.efetivo_origem?.data === D &&
      mOntem.efetivo.map((e) => `${e.funcao}:${e.quantidade}`).join() ===
        'Operador de trator:2,Ajudante:3' &&
      mOntem.expediente_inicio === '07:00' &&
      mOntem.expediente_fim === '17:00' &&
      mOntem.expediente_origem?.tipo === 'ultimo_diario',
    JSON.stringify({
      ef: mOntem.efetivo,
      exp: [mOntem.expediente_inicio, mOntem.expediente_fim],
      o: mOntem.efetivo_origem
    })
  )
  const [rascD1] = await q('vw_obra_diario', (t) => t.select('retrato').eq('id', rdo.rascunho))
  check(
    'diário/retrato: o rascunho não tem retrato novo (o nunca aprovado não tem; o reaberto guarda o da última aprovação) e aprovar de novo refaz o retrato com a obra de agora',
    rascD1?.retrato === null &&
      JSON.stringify(re.retrato) === JSON.stringify(rt) &&
      ap3.retrato?.aprovado_em === ap3.aprovado_em &&
      ap3.retrato?.contratos?.map((c) => c.nome).join() === 'Conserva BR-070 (renomeado)' &&
      ap3.retrato?.demandas?.length === 1,
    JSON.stringify({
      rasc: rascD1?.retrato,
      re: re.retrato?.aprovado_em,
      ap3: ap3.retrato?.aprovado_em,
      contratos: ap3.retrato?.contratos
    })
  )
  Object.assign(rdo, { aprovado: idD, dia: D, diaAnterior: D1, fotoGeral: fGeral })

  // conector do sistema de diário de obra, contra a API falsa (login com e-mail e senha, empresas de lá, prévia e envio)
  const { iniciarApiFalsa, EMAIL_FALSO, SENHA_FALSA, PORTA_PADRAO } =
    await import('./diario-local/api-falsa.mjs')
  try {
    apiDiario = await iniciarApiFalsa(PORTA_PADRAO)
  } catch (e) {
    if (e?.code !== 'EADDRINUSE') throw e // já está no ar (à mão ou por outro roteiro)
  }
  const fnD = async (body, tk = token) => {
    const r = await fetch(`${URL}/functions/v1/diario-obra`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tk}`, apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    let j = null
    try {
      j = await r.json()
    } catch {
      /* corpo vazio */
    }
    return { status: r.status, j }
  }
  // o lado de lá visto daqui, para preparar um relatório "feito no app" e conferir o que o envio gravou
  let tokenLa = null
  const la = async (metodo, caminho, corpo) => {
    const base = `http://127.0.0.1:${PORTA_PADRAO}/v2`
    if (!tokenLa) {
      const r = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: EMAIL_FALSO, senha: SENHA_FALSA })
      })
      tokenLa = (await r.json()).token
    }
    const r = await fetch(`${base}/empresas/emp-teste-1/${caminho}`, {
      method: metodo,
      headers: { token: tokenLa, 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined
    })
    return r.json()
  }
  const dataLa = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`
  const relsDoDiaLa = (dia) =>
    la('GET', `obras/obra-100/relatorios?dataInicio=${dia}&dataFim=${dia}&limite=50`)
  const st0 = await fnD({ acao: 'status', obra_id: OD })
  const servidorLocal = /^(host\.docker\.internal|localhost|127\.0\.0\.1)(:\d+)?$/.test(
    st0.j?.servidor ?? ''
  )
  check(
    'diário/conector: a função aponta para a API falsa do ambiente local (DIARIO_OBRA_API_URL)',
    st0.status === 200 && servidorLocal,
    `${st0.status} ${st0.j?.servidor ?? JSON.stringify(st0.j)}`
  )
  if (servidorLocal) {
    const semCap = await fnD({
      acao: 'conectar',
      empresa_id: empresa.id,
      email: EMAIL_FALSO,
      senha: SENHA_FALSA
    })
    await q('empresa_capacidade', (t) =>
      t.upsert({ empresa_id: empresa.id, chave: 'diario_obra', valor: true }).select()
    )
    const semConexao = await fnD({ acao: 'obras', obra_id: OD })
    const errada = await fnD({
      acao: 'conectar',
      empresa_id: empresa.id,
      email: EMAIL_FALSO,
      senha: 'senha-errada'
    })
    const semEmail = await fnD({
      acao: 'conectar',
      empresa_id: empresa.id,
      email: 'nao-e-email',
      senha: SENHA_FALSA
    })
    const integAntes = await q('integracao', (t) =>
      t.select('id').eq('empresa_id', empresa.id).eq('tipo', 'diario_obra')
    )
    const certo = await fnD({
      acao: 'conectar',
      empresa_id: empresa.id,
      email: ` ${EMAIL_FALSO.toUpperCase()} `,
      senha: SENHA_FALSA
    })
    const [integ] = await q('integracao', (t) =>
      t.select('id, tipo, config, ativa').eq('empresa_id', empresa.id).eq('tipo', 'diario_obra')
    )
    const segredo = await sb
      .from('integracao')
      .select('secret_id')
      .eq('empresa_id', empresa.id)
      .eq('tipo', 'diario_obra')
    check(
      'diário/conector: sem a capacidade é recusado; sem conexão as ações da obra pedem para conectar; senha errada ou e-mail inválido são recusados sem gravar; a conta certa entra, lista as empresas de lá e a senha fica no Vault (a referência não é legível)',
      semCap.status === 403 &&
        /não está habilitado/.test(semCap.j?.error ?? '') &&
        semConexao.status === 400 &&
        /ainda não foi conectado/.test(semConexao.j?.error ?? '') &&
        errada.status === 400 &&
        errada.j?.codigo === 'LOGIN_RECUSADO' &&
        semEmail.status === 400 &&
        integAntes.length === 0 &&
        certo.status === 200 &&
        certo.j?.email === EMAIL_FALSO &&
        certo.j?.empresas?.map((e) => e.id).join() === 'emp-teste-1,emp-teste-2' &&
        integ?.ativa === true &&
        integ?.config?.email === EMAIL_FALSO &&
        integ?.config?.empresas?.length === 2 &&
        !JSON.stringify(integ?.config ?? {}).includes(SENHA_FALSA) &&
        !!segredo.error,
      JSON.stringify({
        semCap: semCap.j?.error,
        semConexao: semConexao.j?.error,
        errada: errada.j,
        semEmail: semEmail.j?.error,
        certo: certo.j,
        config: integ?.config,
        segredo: segredo.error?.message ?? 'leu'
      })
    )
    const diag = await fnD({ acao: 'diagnostico', empresa_id: empresa.id })
    const [execDiag] = await q('integracao_execucao', (t) =>
      t.select('acao, ok, resumo').eq('id', diag.j?.execucao_id ?? crypto.randomUUID())
    )
    check(
      'diário/conector: o diagnóstico entra, lê as empresas, as obras, os cadastros e o desenho de um relatório de lá (sem os valores) e fica no histórico',
      diag.status === 200 &&
        diag.j?.resumo?.empresas?.length === 2 &&
        diag.j?.resumo?.obras?.total === 2 &&
        diag.j?.resumo?.obras?.empresa === 'emp-teste-1' &&
        diag.j?.resumo?.cadastros?.equipamentos === 2 &&
        diag.j?.resumo?.cadastros?.mao_de_obra === 2 &&
        diag.j?.resumo?.relatorio_exemplo?.id === 'obra-100-rel-3' &&
        !!diag.j?.resumo?.relatorio_exemplo?.esqueleto &&
        execDiag?.acao === 'diagnostico' &&
        execDiag?.ok === true,
      JSON.stringify(diag.j?.resumo ?? diag.j).slice(0, 400)
    )
    const emps = await fnD({ acao: 'empresas', obra_id: OD })
    const obras = await fnD({ acao: 'obras', obra_id: OD })
    const obrasEmp2 = await fnD({ acao: 'obras', obra_id: OD, externo_empresa_id: 'emp-teste-2' })
    const empAlheia = await fnD({
      acao: 'obras',
      obra_id: OD,
      externo_empresa_id: 'emp-de-outra-conta'
    })
    const vNao = await fnD({
      acao: 'vincular',
      obra_id: OD,
      externo_empresa_id: 'emp-teste-1',
      externo_obra_id: 'obra-999'
    })
    const vOutraEmp = await fnD({
      acao: 'vincular',
      obra_id: OD,
      externo_empresa_id: 'emp-teste-1',
      externo_obra_id: 'obra-300'
    })
    const vOk = await fnD({
      acao: 'vincular',
      obra_id: OD,
      externo_empresa_id: 'emp-teste-1',
      externo_obra_id: 'obra-100'
    })
    const [vinc] = await q('diario_obra_vinculo', (t) => t.select('*').eq('obra_id', OD))
    const vOutra = await fnD({
      acao: 'vincular',
      obra_id: obraProg.id,
      externo_empresa_id: 'emp-teste-1',
      externo_obra_id: 'obra-100'
    })
    const obras2 = await fnD({ acao: 'obras', obra_id: OD })
    const vincDireto = await sb
      .from('diario_obra_vinculo')
      .update({ externo_obra_id: 'obra-200' })
      .eq('obra_id', OD)
      .select('obra_id')
    check(
      'diário/conector: as empresas e as obras de lá (de cada empresa); vincular confere a obra na empresa escolhida (a que não existe ou é de outra empresa é recusada), grava a empresa e a obra de lá e não deixa a mesma obra de lá em duas obras daqui; o vínculo não é gravado direto',
      emps.status === 200 &&
        emps.j?.empresas?.length === 2 &&
        emps.j?.empresa_login === 'emp-teste-1' &&
        obras.status === 200 &&
        obras.j?.obras?.map((o) => o.id).join() === 'obra-100,obra-200' &&
        obras.j?.obras?.[0]?.modelo === 'RDO Conserva' &&
        obrasEmp2.j?.obras?.map((o) => o.id).join() === 'obra-300' &&
        empAlheia.status === 404 &&
        vNao.status === 404 &&
        /não foi encontrada/.test(vNao.j?.error ?? '') &&
        vOutraEmp.status === 404 &&
        vOk.status === 200 &&
        vinc?.externo_obra_id === 'obra-100' &&
        vinc?.externo_obra_nome === 'Conserva BR-060 (teste)' &&
        vinc?.externo_empresa_id === 'emp-teste-1' &&
        vinc?.externo_empresa_nome === 'Construtora de Teste (diário falso)' &&
        vinc?.ativo === true &&
        vinc?.integracao_id === integ?.id &&
        vOutra.status === 409 &&
        new RegExp(`RDO-${STAMP}`).test(vOutra.j?.error ?? '') &&
        obras2.j?.obras?.[0]?.vinculada_a?.id === OD &&
        obras2.j?.vinculo_atual === 'obra-100' &&
        (!!vincDireto.error || (vincDireto.data ?? []).length === 0),
      JSON.stringify({
        emps: emps.j,
        obras: obras.j?.obras,
        emp2: obrasEmp2.j?.obras,
        alheia: empAlheia.status,
        nao: vNao.j?.error,
        outraEmp: vOutraEmp.status,
        outra: vOutra.j?.error,
        direto: vincDireto.error?.message ?? vincDireto.data?.length
      })
    )
    const rels = await fnD({ acao: 'relatorios', obra_id: OD, limite: 2 })
    const relsAsc = await fnD({ acao: 'relatorios', obra_id: OD, limite: 1, ordem: 'asc' })
    const rel = await fnD({ acao: 'relatorios', obra_id: OD, relatorio_id: 'obra-100-rel-3' })
    check(
      'diário/conector: os relatórios de lá da obra ligada (limite e ordem) e um relatório com o conteúdo',
      rels.status === 200 &&
        rels.j?.relatorios?.map((r) => r.data).join() === '2026-08-30,2026-08-29' &&
        relsAsc.j?.relatorios?.[0]?.data === '2026-08-28' &&
        rel.status === 200 &&
        rel.j?.relatorio?.id === 'obra-100-rel-3' &&
        rel.j?.relatorio?.numero === 3 &&
        !!rel.j?.conteudo?.horarioDeTrabalho,
      JSON.stringify({
        rels: rels.j?.relatorios,
        asc: relsAsc.j?.relatorios,
        rel: rel.j?.relatorio
      })
    )

    // prévia: o relatório do dia como vai lá
    const DV = somaDias(T, -6) // um dia sem diário nem lançamento
    const prev = await fnD({ acao: 'previa', obra_id: OD, diario_id: idD })
    const pr = prev.j?.relatorio
    const prevVazio = await fnD({ acao: 'previa', obra_id: OD, data: DV })
    check(
      'diário/prévia: o diário aprovado no vocabulário de lá (horário com as horas, clima por período, mão de obra ligada ao cadastro de lá, equipamentos que o envio vai criar, atividades com a demanda concluída, ocorrências, comentários e fotos), com o destino, a foto do dia que ficou fora do diário (não vai) e sem gravar nada; o dia sem diário mostra a proposta e avisa',
      prev.status === 200 &&
        prev.j?.origem === 'diario' &&
        prev.j?.diario?.id === idD &&
        prev.j?.vinculada === true &&
        prev.j?.externo?.obra?.id === 'obra-100' &&
        prev.j?.externo?.modelo?.id === 'mod-100' &&
        prev.j?.externo?.relatorios_do_dia?.length === 0 &&
        prev.j?.fora_do_modelo?.length === 0 &&
        pr?.data === dataLa(D) &&
        pr?.horarioDeTrabalho?.expedienteInicio === '07:00' &&
        pr?.horarioDeTrabalho?.horasTrabalhadas === '10:00' &&
        pr?.clima?.indicePluviometrico === 12.5 &&
        pr?.clima?.manha?.clima === 'Chuvoso' &&
        pr?.clima?.tarde?.clima === 'Claro' &&
        pr?.clima?.noite?.condicao === 'Impraticável' &&
        pr?.maoDeObra?.map((l) => `${l.descricao}:${l.quantidade}:${l.cadastro?._id}`).join() ===
          'Operador de trator:2:mdo-1,Ajudante:3:mdo-2' &&
        pr?.equipamentos?.length === 2 &&
        pr.equipamentos.every((l) => l.cadastro === null && l.horas === 8) &&
        pr?.atividades?.length === 4 &&
        pr.atividades.filter((a) => a.status === 3).length === 1 &&
        pr.atividades.some((a) => a.unidade === 'ha' && a.realizado > 0) &&
        pr?.ocorrencias?.join() === 'Chuva das 8h às 9h no km 100.' &&
        pr?.comentarios?.join() === 'Reaberto para incluir a foto geral' &&
        pr?.fotos?.map((f) => f.descricao).join('|') === 'Sarjeta limpa|' &&
        prev.j?.fotos?.every((f) => !!f.storage_key) &&
        prev.j?.fotos_fora?.map((f) => f.foto_id).join() === fProd &&
        prev.j.fotos_fora[0].legenda_sugerida === m1.fotos[0].legenda_sugerida &&
        !!prev.j.fotos_fora[0].storage_key &&
        prevVazio.status === 200 &&
        prevVazio.j?.origem === 'proposta' &&
        prevVazio.j?.diario === null &&
        prevVazio.j?.avisos?.some((a) => /ainda não foi salvo/.test(a)) &&
        prevVazio.j?.fotos_fora?.length === 0 &&
        prevVazio.j?.avisos?.includes('Nenhuma atividade no dia.'),
      JSON.stringify({
        status: prev.status,
        erro: prev.j?.error,
        origem: prev.j?.origem,
        externo: prev.j?.externo,
        mao: pr?.maoDeObra,
        eqp: pr?.equipamentos,
        ativ: pr?.atividades?.map((a) => a.status),
        fotos: pr?.fotos,
        fora: prev.j?.fotos_fora,
        vazio: prevVazio.j?.avisos
      })
    )

    // envio: o dia já tem um relatório feito no app → pergunta; completar grava nele; reenviar atualiza sem duplicar
    const envRasc = await fnD({ acao: 'enviar', obra_id: OD, diario_id: rdo.rascunho })
    const feitoLa = await la('POST', 'obras/obra-100/relatorios', {
      modeloDeRelatorioId: 'mod-100',
      data: dataLa(D)
    })
    const env409 = await fnD({ acao: 'enviar', obra_id: OD, diario_id: idD })
    const prev409 = await fnD({ acao: 'previa', obra_id: OD, diario_id: idD })
    // as fotos sobem em rodadas: com max_fotos 1 a primeira rodada deixa uma pendente e "continuar" sobe o resto
    const env = await fnD({
      acao: 'enviar',
      obra_id: OD,
      diario_id: idD,
      existente: 'usar',
      max_fotos: 1
    })
    const [dEnv1] = await q('obra_diario', (t) => t.select('externo').eq('id', idD))
    const relLa1 = await la('GET', `obras/obra-100/relatorios/${feitoLa._id}`)
    const envC = await fnD({ acao: 'enviar', obra_id: OD, diario_id: idD, continuar: true })
    const [execC] = await q('integracao_execucao', (t) =>
      t.select('resumo').eq('id', envC.j?.execucao_id ?? crypto.randomUUID())
    )
    const relLa = await la('GET', `obras/obra-100/relatorios/${feitoLa._id}`)
    check(
      'diário/envio: as fotos sobem em rodadas (prazo ou max_fotos): a rodada deixa a que faltou como pendente no diário e "continuar" sobe o resto no mesmo relatório, sem refazer as atividades, a ocorrência e o comentário',
      env.status === 200 &&
        env.j?.fotos_enviadas === 1 &&
        env.j?.fotos_pendentes === 1 &&
        dEnv1?.externo?.fotos_pendentes === 1 &&
        relLa1?.galeriaDeFotos?.length === 1 &&
        envC.status === 200 &&
        envC.j?.enviado === true &&
        envC.j?.externo?.id === feitoLa._id &&
        envC.j?.fotos_enviadas === 2 &&
        envC.j?.fotos_pendentes === 0 &&
        envC.j?.externo?.fotos_pendentes === 0 &&
        JSON.stringify(envC.j?.externo?.itens?.atividades) ===
          JSON.stringify(dEnv1?.externo?.itens?.atividades) &&
        execC?.resumo?.continuacao === true &&
        execC?.resumo?.fotos_nesta_rodada === 1 &&
        !(execC?.resumo?.chamadas ?? []).some((c) => /atividade|ocorrencia|comentario/.test(c)),
      JSON.stringify({
        env: [env.status, env.j?.error, env.j?.fotos_enviadas, env.j?.fotos_pendentes],
        envC: [envC.status, envC.j?.error, envC.j?.fotos_enviadas, envC.j?.fotos_pendentes],
        fotos1: relLa1?.galeriaDeFotos?.length,
        resumo: execC?.resumo && { ...execC.resumo, chamadas: undefined }
      })
    )
    const eqpLa = await la('GET', 'equipamentos')
    const [dEnv] = await q('obra_diario', (t) => t.select('situacao, externo').eq('id', idD))
    const [execEnv] = await q('integracao_execucao', (t) =>
      t
        .select('acao, ok, erro, obra_id, resumo')
        .eq('id', env.j?.execucao_id ?? crypto.randomUUID())
    )
    check(
      'diário/envio: só o aprovado vai; o dia com relatório feito lá pede a escolha (409); completar grava nele as atividades (a de produção com a quantidade), a ocorrência, o comentário e as fotos, preenche horário, clima e mão de obra, cria os equipamentos que faltavam no cadastro e fica no diário e no histórico',
      envRasc.status === 400 &&
        /Aprove o diário/.test(envRasc.j?.error ?? '') &&
        env409.status === 409 &&
        env409.j?.codigo === 'RELATORIO_EXISTENTE' &&
        prev409.j?.externo?.relatorios_do_dia?.length === 1 &&
        prev409.j.externo.relatorios_do_dia[0].deste_diario === false &&
        env.status === 200 &&
        env.j?.enviado === true &&
        env.j?.externo?.id === feitoLa._id &&
        env.j?.externo?.numero === feitoLa.numero &&
        env.j?.cadastros_criados?.equipamentos === 2 &&
        env.j?.cadastros_criados?.maoDeObra === 0 &&
        relLa?.atividades?.length === 4 &&
        relLa.atividades.filter((a) => a.status?.id === 3).length === 1 &&
        relLa.atividades.some(
          (a) =>
            a.controleDeProducao?.ativo === true &&
            a.controleDeProducao?.unidade === 'ha' &&
            a.controleDeProducao?.realizado > 0
        ) &&
        relLa?.ocorrencias?.length === 1 &&
        relLa?.comentarios?.length === 1 &&
        relLa?.galeriaDeFotos?.map((f) => f.descricao).join('|') === 'Sarjeta limpa|' &&
        relLa?.horarioDeTrabalho?.expedienteInicio === '07:00' &&
        relLa?.horarioDeTrabalho?.horasTrabalhadas === '10:00' &&
        relLa?.clima?.noite?.condicao === 'Impraticável' &&
        relLa?.clima?.indicePluviometrico === 12.5 &&
        relLa?.maoDeObra?.padrao?.map((l) => `${l._id}:${l.quantidade}`).join() ===
          'mdo-1:2,mdo-2:3' &&
        relLa?.equipamentos?.length === 2 &&
        relLa.equipamentos.every((l) => l._id !== 'eqp-1' && l.horario?.total === '08:00') &&
        eqpLa?.length === 4 &&
        dEnv?.situacao === 'aprovado' &&
        dEnv?.externo?.id === feitoLa._id &&
        dEnv?.externo?.itens?.atividades?.length === 4 &&
        Object.keys(dEnv?.externo?.itens?.fotos ?? {}).length === 2 &&
        dEnv?.externo?.ultima_tentativa?.ok === true &&
        execEnv?.acao === 'envio' &&
        execEnv?.ok === true &&
        execEnv?.obra_id === OD,
      JSON.stringify({
        rasc: envRasc.j?.error,
        e409: env409.j?.codigo,
        env: {
          status: env.status,
          erro: env.j?.error,
          externo: env.j?.externo?.id,
          criados: env.j?.cadastros_criados
        },
        la: {
          ativ: relLa?.atividades?.length,
          fotos: relLa?.galeriaDeFotos,
          mao: relLa?.maoDeObra?.padrao,
          eqp: relLa?.equipamentos
        },
        externo: dEnv?.externo?.ultima_tentativa
      })
    )
    const fotosAntes = (relLa?.galeriaDeFotos ?? []).map((f) => f.arquivo).join()
    const env2 = await fnD({ acao: 'enviar', obra_id: OD, diario_id: idD })
    const relLa2 = await la('GET', `obras/obra-100/relatorios/${feitoLa._id}`)
    const eqpLa2 = await la('GET', 'equipamentos')
    const doDiaLa = await relsDoDiaLa(D)
    const [execEnv2] = await q('integracao_execucao', (t) =>
      t.select('resumo').eq('id', env2.j?.execucao_id ?? crypto.randomUUID())
    )
    check(
      'diário/envio: reenviar atualiza o mesmo relatório (as atividades, a ocorrência e o comentário são trocados, as fotos ficam sem subir de novo e o cadastro não cresce)',
      env2.status === 200 &&
        env2.j?.externo?.id === feitoLa._id &&
        relLa2?.atividades?.length === 4 &&
        relLa2?.ocorrencias?.length === 1 &&
        relLa2?.comentarios?.length === 1 &&
        (relLa2?.galeriaDeFotos ?? []).map((f) => f.arquivo).join() === fotosAntes &&
        eqpLa2?.length === 4 &&
        doDiaLa?.length === 1 &&
        execEnv2?.resumo?.atualizado === true,
      JSON.stringify({
        status: env2.status,
        erro: env2.j?.error,
        ativ: relLa2?.atividades?.length,
        fotos: [fotosAntes, (relLa2?.galeriaDeFotos ?? []).map((f) => f.arquivo).join()],
        eqp: eqpLa2?.length,
        doDia: doDiaLa?.length
      })
    )

    // aprovar e enviar um dia sem diário, com relatório feito lá: criar outro no mesmo dia
    const feitoLaV = await la('POST', 'obras/obra-100/relatorios', {
      modeloDeRelatorioId: 'mod-100',
      data: dataLa(DV)
    })
    const envV = await fnD({ acao: 'enviar', obra_id: OD, data: DV, aprovar: true })
    const [dV] = await q('obra_diario', (t) =>
      t.select('id, situacao, externo').eq('obra_id', OD).eq('data', DV)
    )
    const envV2 = await fnD({ acao: 'enviar', obra_id: OD, data: DV, existente: 'novo' })
    const doDiaV = await relsDoDiaLa(DV)
    check(
      'diário/envio: aprovar salva a proposta do dia e aprova antes (com a sessão de quem pediu); com o dia já ocupado lá, "novo" cria outro relatório no mesmo dia',
      envV.status === 409 &&
        envV.j?.codigo === 'RELATORIO_EXISTENTE' &&
        dV?.situacao === 'aprovado' &&
        dV?.externo === null &&
        envV2.status === 200 &&
        envV2.j?.enviado === true &&
        !!envV2.j?.externo?.id &&
        envV2.j.externo.id !== feitoLaV._id &&
        doDiaV?.length === 2,
      JSON.stringify({
        v: [envV.status, envV.j?.codigo ?? envV.j?.error],
        dV,
        v2: [envV2.status, envV2.j?.error, envV2.j?.externo?.id],
        doDia: doDiaV?.length
      })
    )
    // o diário de DV sai (a seção 11 conta os diários da obra)
    if (dV) {
      await rpc('diario_reabrir', { _diario_id: dV.id })
      await sb.from('obra_diario').delete().eq('id', dV.id)
    }

    const st1 = await fnD({ acao: 'status', obra_id: OD })
    check(
      'diário/conector: o status da obra mostra a conta, o vínculo com a empresa de lá e as últimas execuções (o envio)',
      st1.j?.conectada === true &&
        st1.j?.habilitada === true &&
        st1.j?.conexao?.email === EMAIL_FALSO &&
        st1.j?.conexao?.empresas?.length === 2 &&
        st1.j?.vinculo?.externo_obra_id === 'obra-100' &&
        st1.j?.vinculo?.externo_empresa_id === 'emp-teste-1' &&
        st1.j?.execucoes?.[0]?.acao === 'envio' &&
        !('gravacao_confirmada' in (st1.j ?? {})),
      JSON.stringify({
        conexao: st1.j?.conexao,
        vinculo: st1.j?.vinculo,
        exec: st1.j?.execucoes?.[0]
      })
    )
    if (apiDiario) {
      const daFuncao = apiDiario.chamadas.filter((c) => c.app_iss === 'app-web')
      check(
        'diário/conector: a API falsa recebeu da função o login com a conta e o idioma e, depois, só chamadas com a sessão; as fotos subiram no campo "arquivo"',
        daFuncao.length > 0 &&
          daFuncao.every((c) =>
            c.caminho === '/login'
              ? c.corpo?.email === EMAIL_FALSO && c.corpo?.idioma === 'pt' && !c.com_token
              : c.com_token
          ) &&
          daFuncao.filter((c) => c.corpo?.multipart && c.corpo?.arquivo).length >= 2,
        JSON.stringify(
          daFuncao.map((c) => `${c.metodo} ${c.caminho} ${c.com_token ? 'T' : '-'}`).slice(0, 60)
        )
      )
    }
    rdo.conectado = certo.status === 200
  }
}

// ── 18. Mapa da rodovia (migração 0085): memória de quantidades, meta da frente e mapa por faixa e lado ─────────────
// Obra de conserva própria (a capacidade `conserva` ainda está ligada pela seção 14): BR-X do km 100 ao 110 com os três
// lados, a BR-Y que começa no km 189,5 e um pátio; contratos 10 e 11, frentes por equipe e lançamentos em datas fixas
// (outubro e novembro de 2026). A leitura do sistema externo é simulada pelo psql do container do banco (o mesmo
// desvio que o conector usa); sem docker, essa conferência é pulada. Fica antes da seção 11, que confere o acesso.
const obraMed = await fn('create-obra', {
  empresa_id: empresa.id,
  nome: `Obra mapa ${STAMP}`,
  codigo: `MED-${STAMP}`
})
const med = { obra: obraMed.id }
{
  const OM = obraMed.id
  const motivo = (r) => r.error?.message ?? 'passou'
  await q('empresa_capacidade', (t) =>
    t.upsert({ empresa_id: empresa.id, chave: 'conserva', valor: true }).select()
  )
  await rpc('obra_definir_modalidade', { _obra_id: OM, _modalidade: 'conserva' })
  const [br] = await q('obra_trecho', (t) =>
    t
      .insert({
        obra_id: OM,
        nome: 'BR-X',
        unidade_espaco_padrao: 'km',
        comprimento_m: 10000,
        marcador_valor_inicial: 100,
        lado_rotulos: { LD: 'Sul', CC: 'Canteiro', LE: 'Norte' }
      })
      .select()
  )
  const [brY] = await q('obra_trecho', (t) =>
    t
      .insert({
        obra_id: OM,
        nome: 'BR-Y',
        unidade_espaco_padrao: 'km',
        comprimento_m: 2000,
        marcador_valor_inicial: 189.5,
        lado_rotulos: { LD: 'Leste', LE: 'Oeste' }
      })
      .select()
  )
  const [patio] = await q('obra_trecho', (t) =>
    t.insert({ obra_id: OM, nome: 'Pátio', tipo: 'area' }).select()
  )
  const [e1, e2, e3, e4, e5] = await q('equipe', (t) =>
    t
      .insert(
        [
          { obra_id: OM, nome: 'Mecanizada 1', tipo: 'Conserva', ordem: 1 },
          { obra_id: OM, nome: 'Manual 1', tipo: 'Conserva', ordem: 2 },
          { obra_id: OM, nome: 'Remendo 1', tipo: 'Conserva', ordem: 3 },
          { obra_id: OM, nome: 'Limpa rodas 1', tipo: 'Conserva', ordem: 4 },
          { obra_id: OM, nome: 'Herbicida 1', tipo: 'Conserva', ordem: 5 }
        ],
        { defaultToNull: false }
      )
      .select()
      .order('ordem')
  )
  const [c10, c11] = await q('obra_contrato', (t) =>
    t
      .insert(
        [
          { obra_id: OM, numero: '10', nome: 'Conserva', ordem: 1 },
          { obra_id: OM, numero: '11', nome: 'Emergencial', ordem: 2 }
        ],
        { defaultToNull: false }
      )
      .select()
      .order('ordem')
  )
  const sv = (s) => rpc('conserva_servico_salvar', { _obra_id: OM, _servico: s })
  const sMec = await sv({
    descricao: 'Roçada mecanizada',
    unidade: 'ha',
    modo_medicao: 'extensao_largura',
    medida_fator: 0.0001,
    pede_lado: true
  })
  const sMan = await sv({
    descricao: 'Roçada manual',
    unidade: 'ha',
    modo_medicao: 'extensao_largura',
    medida_fator: 0.0001,
    pede_lado: true
  })
  const sRem = await sv({
    descricao: 'Remendo',
    unidade: 't',
    modo_medicao: 'dimensoes',
    medida_fator: 2.4,
    pede_lado: true
  })
  const sLimpa = await sv({
    descricao: 'Limpa rodas',
    unidade: 'un',
    modo_medicao: 'contagem',
    exige_local: true,
    pede_lado: true
  })
  const sHerb = await sv({
    descricao: 'Herbicida',
    unidade: 'km',
    modo_medicao: 'extensao',
    medida_fator: 0.001,
    pede_lado: true
  })
  const [fMec, fMan, fRem, fLimpa, fHerb] = await q('obra_frente', (t) =>
    t
      .insert(
        [
          {
            obra_id: OM,
            contrato_id: c10.id,
            nome: 'Roçada mecanizada',
            layout: 'area_lado',
            ordem: 1
          },
          {
            obra_id: OM,
            contrato_id: c10.id,
            nome: 'Roçada manual',
            layout: 'area_tres_lados',
            ordem: 2
          },
          { obra_id: OM, contrato_id: c10.id, nome: 'Remendos', layout: 'dimensoes', ordem: 3 },
          { obra_id: OM, contrato_id: c11.id, nome: 'Limpa rodas', layout: 'contagem', ordem: 4 },
          { obra_id: OM, contrato_id: c10.id, nome: 'Herbicida', layout: 'extensao', ordem: 5 }
        ],
        { defaultToNull: false }
      )
      .select()
      .order('ordem')
  )
  for (const [f, s] of [
    [fMec, sMec],
    [fMan, sMan],
    [fRem, sRem],
    [fLimpa, sLimpa],
    [fHerb, sHerb]
  ])
    await rpc('conserva_frente_servicos_salvar', { _frente_id: f.id, _servicos: [s] })

  // memória de quantidades: um km por linha (como as abas de memória), lados pelo nome ou pelo código, área ou largura
  const linhas = []
  for (let km = 100; km < 110; km++) {
    linhas.push({ lado: 'Sul', km, area_m2: 4000, rotulo: 'SUL', origem: 'importacao' })
    linhas.push({ lado: 'CC', km, area_m2: 10000, rotulo: 'Canteiro', origem: 'importacao' })
    linhas.push({ lado: 'norte', km, largura_m: 4, rotulo: 'NORTE', origem: 'importacao' })
  }
  const nMem = await rpc('trecho_memoria_salvar', {
    _trecho_id: br.id,
    _linhas: [...linhas, { lado: 'LD', km: 100, area_m2: 0 }]
  })
  const lerMem = () =>
    q('obra_trecho_memoria', (t) =>
      t.select('*').eq('trecho_id', br.id).order('lado').order('posicao_inicio_m')
    )
  let mem = await lerMem()
  const memLE = mem.filter((m) => m.lado === 'LE')
  check(
    'memória: um km por linha vira a faixa do km ao seguinte; lado pelo nome ("Sul", "norte"); largura vira área; área zero não é gravada; o banco põe a obra',
    nMem === 30 &&
      mem.length === 30 &&
      mem.every(
        (m) => m.obra_id === OM && m.origem === 'importacao' && m.item_orcamentario_id === null
      ) &&
      Number(mem.find((m) => m.lado === 'LD').posicao_inicio_m) === 0 &&
      Number(mem.find((m) => m.lado === 'LD').posicao_fim_m) === 1000 &&
      memLE.length === 10 &&
      memLE.every((m) => Number(m.area_m2) === 4000 && Number(m.largura_m) === 4) &&
      mem.filter((m) => m.lado === 'CC').every((m) => Number(m.area_m2) === 10000),
    JSON.stringify({ nMem, n: mem.length, le: memLE[0] })
  )
  const memSalvar = (l, sub = true, trecho = br.id) =>
    sb.rpc('trecho_memoria_salvar', { _trecho_id: trecho, _linhas: l, _substituir: sub })
  const recM = {
    ladoQueNaoTem: await memSalvar([{ lado: 'Oeste', km: 100, area_m2: 1 }]),
    fora: await memSalvar([{ lado: 'LD', km: 110, area_m2: 1 }]),
    cruza: await memSalvar([
      { lado: 'LD', km_inicial: 100, km_final: 101, area_m2: 1 },
      { lado: 'LD', km_inicial: 100.5, km_final: 101.5, area_m2: 1 }
    ]),
    cruzaGravada: await memSalvar([{ lado: 'LD', km: 105, area_m2: 1 }], false),
    area: await memSalvar([{ lado: 'LD', km: 100, area_m2: 1 }], true, patio.id),
    semArea: await memSalvar([{ lado: 'LD', km: 100 }]),
    semLado: await memSalvar([{ km: 100, area_m2: 1 }])
  }
  mem = await lerMem()
  check(
    'memória: lado que o local não tem, faixa fora do local, faixas que se cruzam (na lista e com a gravada), local em área, sem área nem largura e sem lado são recusados; erro numa linha desfaz tudo e diz qual',
    /não tem o lado "Oeste"/.test(motivo(recM.ladoQueNaoTem)) &&
      /fora do local "BR-X"/.test(motivo(recM.fora)) &&
      /^Linha 2: .*cruza a do km 100 a 101/.test(motivo(recM.cruza)) &&
      /cruza a do km 105 a 106/.test(motivo(recM.cruzaGravada)) &&
      /é uma área/.test(motivo(recM.area)) &&
      /área \(area_m2\) ou a largura/.test(motivo(recM.semArea)) &&
      /Informe o lado/.test(motivo(recM.semLado)) &&
      mem.length === 30,
    Object.entries(recM)
      .map(([k, r]) => `${k}: ${motivo(r).slice(0, 60)}`)
      .join(' | ')
  )
  await rpc('trecho_memoria_salvar', {
    _trecho_id: br.id,
    _linhas: [{ lado: 'LD', km: 100, area_m2: 999, item_orcamentario_id: sHerb }],
    _substituir: false
  })
  const nTroca = await rpc('trecho_memoria_salvar', {
    _trecho_id: br.id,
    _linhas: [
      { lado: 'LD', km: 100, area_m2: 888, item_orcamentario_id: sHerb },
      { lado: 'LD', km: 101, area_m2: 777, item_orcamentario_id: sHerb }
    ]
  })
  mem = await lerMem()
  check(
    'memória: com _substituir troca só a memória dos serviços que vieram (a geral fica); sem ele, acrescenta',
    nTroca === 2 &&
      mem.length === 32 &&
      mem
        .filter((m) => m.item_orcamentario_id === sHerb)
        .map((m) => Number(m.area_m2))
        .sort()
        .join() === '777,888' &&
      mem.filter((m) => m.item_orcamentario_id === null).length === 30,
    JSON.stringify(mem.filter((m) => m.item_orcamentario_id).map((m) => [m.lado, m.area_m2]))
  )

  // meta por dia do serviço (0102), por lado (um número vira o total); o cadastro grava e o null apaga
  const metaServ = (id, meta_diaria) =>
    sb.rpc('conserva_servico_salvar', { _obra_id: OM, _servico: { id, meta_diaria } })
  const metaRuim = await metaServ(sMec, { XX: 1 })
  const metaZero = await metaServ(sMec, { LD: 0 })
  await rpc('conserva_servico_salvar', {
    _obra_id: OM,
    _servico: { id: sMec, meta_diaria: { LD: 960, CC: 5694, LE: 1248 } }
  })
  await rpc('conserva_servico_salvar', { _obra_id: OM, _servico: { id: sMan, meta_diaria: 500 } })
  await rpc('conserva_servico_salvar', {
    _obra_id: OM,
    _servico: { id: sRem, meta_diaria: { total: 3 } }
  })
  await rpc('conserva_servico_salvar', { _obra_id: OM, _servico: { id: sRem, meta_diaria: null } })
  const metas = new Map(
    (
      await q('servico_parametro', (t) =>
        t.select('item_orcamentario_id, meta_diaria').in('item_orcamentario_id', [sMec, sMan, sRem])
      )
    ).map((p) => [p.item_orcamentario_id, p.meta_diaria])
  )
  const semMetaNaFrente = await sb.from('obra_frente').select('meta_diaria').eq('id', fMec.id)
  check(
    'meta por dia do serviço: por lado (LD, CC, LE ou total), números maiores que zero; um número vira {"total": n}; null apaga; a frente não tem mais meta',
    /Lado inválido na meta por dia/.test(motivo(metaRuim)) &&
      /maior que zero/.test(motivo(metaZero)) &&
      metas.get(sMec)?.CC === 5694 &&
      metas.get(sMan)?.total === 500 &&
      metas.get(sRem) === null &&
      !!semMetaNaFrente.error,
    `${motivo(metaRuim)} / ${motivo(metaZero)} / ${JSON.stringify([...metas])}`
  )

  // lançamentos: roçada mecanizada e manual sobrepostas, remendos (pontos), limpa rodas (contrato 11) e herbicida sem preço
  const reg = (data, item, equipe, lado, a, b, extra = {}) => ({
    obra_id: OM,
    trecho_id: br.id,
    data,
    item_orcamentario_id: item,
    equipe_id: equipe.id,
    lado,
    posicao_inicio_m: a,
    posicao_fim_m: b,
    ...extra
  })
  const [lOut5, , lNov10, lNov12, , , , , , , lLimpa] = (
    await rpc('producao_salvar', {
      _origem: 'app',
      _importacao_id: null,
      _registros: [
        reg('2026-10-05', sMec, e1, 'LD', 0, 2500, { largura_m: 4 }), // 1,0 ha
        reg('2026-10-06', sMec, e1, 'LD', 2000, 3000, { largura_m: 4 }), // 0,4 ha (500 m sobre o de ontem)
        reg('2026-11-10', sMec, e1, 'LE', 0, 1000, { largura_m: 4 }), // 0,4 ha
        reg('2026-11-12', sMec, e1, 'CC', 5000, 6000, { largura_m: 10 }), // 1,0 ha
        reg('2026-11-11', sMan, e2, 'LD', 2800, 3500, { largura_m: 4 }), // 0,28 ha
        reg('2026-11-13', sMan, e2, 'LE', 500, 1500, { largura_m: 4 }), // 0,4 ha
        reg('2026-11-14', sRem, e3, 'LD', 4100, null, {
          comprimento_m: 2,
          largura_m: 1,
          espessura_m: 0.05
        }), // 0,24 t
        reg('2026-11-14', sRem, e3, 'LD', 4300, null, {
          comprimento_m: 3,
          largura_m: 1,
          espessura_m: 0.05
        }), // 0,36 t
        reg('2026-11-15', sRem, e3, 'LE', 4700, null, {
          comprimento_m: 4,
          largura_m: 1.5,
          espessura_m: 0.05
        }), // 0,72 t
        reg('2026-11-16', sRem, e3, 'LD', 7200, null, {
          comprimento_m: 2,
          largura_m: 1,
          espessura_m: 0.04
        }), // 0,192 t
        reg('2026-11-15', sLimpa, e4, 'LD', 1000, null, { quantidade: 5 }),
        reg('2026-11-16', sHerb, e5, 'LD', 0, 5000) // 5 km
      ]
    })
  ).ids
  check('lançamentos da medição gravados', [lOut5, lNov10, lNov12, lLimpa].every(Boolean))

  // mapa: faixas de 1 km × lados, executado pela união das faixas, memória coberta, quantidades e meta
  const mapa = (filtro, trecho = br.id) =>
    rpc('conserva_mapa', { _obra_id: OM, _trecho_id: trecho, _filtro: filtro })
  const tentarMapa = (filtro, trecho = br.id) =>
    sb.rpc('conserva_mapa', { _obra_id: OM, _trecho_id: trecho, _filtro: filtro })
  const cel = (m, km, lado) =>
    m.faixas.find((x) => Number(x.km_inicial) === km)?.lados.find((l) => l.lado === lado)
  const lado = (m, l) => m.lados.find((x) => x.lado === l)
  const qtd = (arr, u) => Number((arr ?? []).find((x) => x.unidade === u)?.quantidade ?? 0)
  const mMec = await mapa({ frentes: [fMec.id], ate: '2026-11-30' })
  const k100 = cel(mMec, 100, 'LD')
  const k102 = cel(mMec, 102, 'LD')
  check(
    'mapa: 10 faixas de 1 km alinhadas ao km; na faixa, o executado é a união das faixas lançadas (o trecho repetido conta uma vez), a área da memória coberta, a última execução e a quantidade repartida pela extensão',
    mMec.faixas.length === 10 &&
      Number(mMec.faixas[0].km_inicial) === 100 &&
      Number(mMec.faixas[9].km_final) === 110 &&
      mMec.faixas[0].lados.map((l) => l.lado).join() === 'LD,CC,LE' &&
      Number(k100.extensao_executada_m) === 1000 &&
      Number(k100.area_memoria_m2) === 4000 &&
      Number(k100.area_coberta_m2) === 4000 &&
      Number(k100.percentual_coberto) === 100 &&
      k100.lancamentos === 1 &&
      k100.ultima_execucao === '2026-10-05' &&
      k100.dias_desde_ultima === 56 &&
      Number(k102.extensao_executada_m) === 1000 &&
      k102.lancamentos === 2 &&
      Math.abs(qtd(k102.quantidades, 'ha') - 0.6) < 1e-9,
    JSON.stringify({ k100, k102 })
  )
  const mLD = lado(mMec, 'LD')
  const mCC = lado(mMec, 'CC')
  const mLE = lado(mMec, 'LE')
  check(
    'mapa por lado: executado, memória, % coberto, lançamentos, meta do serviço da frente e dias para completar (o que falta da memória ÷ meta)',
    Number(mLD.extensao_executada_m) === 3000 &&
      Number(mLD.area_memoria_m2) === 40000 &&
      Number(mLD.area_coberta_m2) === 12000 &&
      Number(mLD.percentual_coberto) === 30 &&
      mLD.lancamentos === 2 &&
      Number(mLD.meta_diaria) === 960 &&
      Number(mLD.dias_para_completar) === 30 &&
      Number(mCC.percentual_coberto) === 10 &&
      Number(mCC.dias_para_completar) === 16 &&
      Number(mLE.area_coberta_m2) === 4000 &&
      Number(mLE.dias_para_completar) === 29 &&
      mMec.totais.lancamentos === 4 &&
      Math.abs(qtd(mMec.totais.quantidades, 'ha') - 2.8) < 1e-9 &&
      Number(mMec.totais.extensao_m) === 10000 &&
      Number(mMec.totais.extensao_lados_m) === 30000,
    JSON.stringify({ LD: mLD, totais: mMec.totais })
  )
  const mAcab = await mapa({ frentes: [fMec.id, fMan.id], ate: '2026-11-30' })
  check(
    'mapa "serviço acabado" (mecanizada + manual): a cobertura é a união das duas frentes, sem contar duas vezes o mesmo trecho; as quantidades ficam por serviço',
    Number(lado(mAcab, 'LD').extensao_executada_m) === 3500 &&
      Number(cel(mAcab, 103, 'LD').extensao_executada_m) === 500 &&
      Number(cel(mAcab, 103, 'LD').percentual_coberto) === 50 &&
      Number(lado(mAcab, 'LD').area_coberta_m2) === 14000 &&
      Number(lado(mAcab, 'LE').extensao_executada_m) === 1500 &&
      Number(cel(mAcab, 101, 'LE').extensao_executada_m) === 500 &&
      Math.abs(qtd(mAcab.totais.quantidades, 'ha') - 3.48) < 1e-9 &&
      mAcab.servicos.length === 2 &&
      Number(lado(mAcab, 'LD').meta_diaria) === 960 &&
      mAcab.frentes.length === 2,
    JSON.stringify({ LD: lado(mAcab, 'LD'), LE: lado(mAcab, 'LE'), servicos: mAcab.servicos })
  )
  const mCiclo = await mapa({ frentes: [fMec.id, fMan.id], ate: '2026-11-30', ciclo_dias: 30 })
  check(
    'mapa com ciclo (30 dias até 30/11): só a última passada conta; a última execução continua olhando o período todo',
    mCiclo.filtro.ciclo_de === '2026-11-01' &&
      Number(lado(mCiclo, 'LD').extensao_executada_m) === 700 &&
      Number(cel(mCiclo, 100, 'LD').extensao_executada_m) === 0 &&
      cel(mCiclo, 100, 'LD').lancamentos === 0 &&
      cel(mCiclo, 100, 'LD').ultima_execucao === '2026-10-05' &&
      cel(mCiclo, 100, 'LD').dias_desde_ultima === 56,
    JSON.stringify({ filtro: mCiclo.filtro, LD: lado(mCiclo, 'LD'), k100: cel(mCiclo, 100, 'LD') })
  )
  const mRem = await mapa({ frentes: [fRem.id], ate: '2026-11-30' })
  const mRem500 = await mapa({ frentes: [fRem.id], ate: '2026-11-30', passo_m: 500 })
  const mRem200 = await mapa({
    servicos: [sRem],
    ate: '2026-11-30',
    passo_m: 200,
    km_inicial: 104,
    km_final: 105
  })
  const k104 = cel(mRem, 104, 'LD')
  check(
    'mapa dos remendos (reincidência): lançamentos e toneladas por km e lado; passo de 500 e de 200 m; trecho de km',
    k104.lancamentos === 2 &&
      Math.abs(qtd(k104.quantidades, 't') - 0.6) < 1e-9 &&
      cel(mRem, 104, 'LE').lancamentos === 1 &&
      Math.abs(qtd(cel(mRem, 104, 'LE').quantidades, 't') - 0.72) < 1e-9 &&
      cel(mRem, 107, 'LD').lancamentos === 1 &&
      mRem.totais.lancamentos === 4 &&
      Math.abs(qtd(mRem.totais.quantidades, 't') - 1.512) < 1e-9 &&
      mRem500.faixas.length === 20 &&
      cel(mRem500, 104, 'LD').lancamentos === 2 &&
      cel(mRem500, 104.5, 'LE').lancamentos === 1 &&
      mRem200.faixas.length === 5 &&
      cel(mRem200, 104, 'LD').lancamentos === 1 &&
      cel(mRem200, 104.2, 'LD').lancamentos === 1 &&
      mRem200.totais.lancamentos === 3,
    JSON.stringify({
      k104,
      r500: mRem500.faixas.length,
      r200: mRem200.faixas.map((x) => [x.km_inicial, x.lados.map((l) => l.lancamentos).join('/')])
    })
  )
  const mY = await mapa({}, brY.id)
  const mSul = await mapa({ lados: ['Sul'], frentes: [fMec.id], ate: '2026-11-30' })
  const recMapa = {
    passo: await tentarMapa({ passo_m: 300 }),
    area: await tentarMapa({}, patio.id),
    frenteAlheia: await tentarMapa({ frentes: [consv.frente] }),
    soUmKm: await tentarMapa({ km_inicial: 104 })
  }
  check(
    'mapa: faixas alinhadas à numeração (local do km 189,5: 189,5–190, 190–191, 191–191,5); filtro de lado pelo nome; passo fora de 1.000/500/200, local em área, frente de outra obra e km pela metade recusados',
    mY.faixas.map((x) => `${x.km_inicial}-${x.km_final}`).join() ===
      '189.5-190,190-191,191-191.5' &&
      mY.faixas.map((x) => Number(x.extensao_m)).join() === '500,1000,500' &&
      mSul.lados.length === 1 &&
      mSul.lados[0].lado === 'LD' &&
      mSul.faixas[0].lados.length === 1 &&
      /passo_m/.test(motivo(recMapa.passo)) &&
      /é uma área/.test(motivo(recMapa.area)) &&
      /Frente de outra obra/.test(motivo(recMapa.frenteAlheia)) &&
      /juntos/.test(motivo(recMapa.soUmKm)),
    `${JSON.stringify(mY.faixas.map((x) => [x.km_inicial, x.km_final]))} / ${Object.entries(recMapa)
      .map(([k, r]) => `${k}: ${motivo(r).slice(0, 50)}`)
      .join(' | ')}`
  )

  // a medição da conserva saiu do sistema (0101): o contrato fica sem os campos dela e as funções não existem mais
  const semMedicao = {
    coluna: await sb.from('obra_contrato').select('forma_medicao').eq('id', c10.id),
    funcao: await sb.rpc('conserva_medicao', {
      _obra_id: OM,
      _contrato_id: c10.id,
      _de: '2026-11-01',
      _ate: '2026-11-30'
    }),
    tabela: await sb.from('obra_medicao').select('id').limit(1)
  }
  check(
    'conserva sem medição (0101): o contrato não tem forma_medicao, conserva_medicao e obra_medicao não existem',
    !!semMedicao.coluna.error && !!semMedicao.funcao.error && !!semMedicao.tabela.error,
    Object.entries(semMedicao)
      .map(([k, r]) => `${k}: ${motivo(r).slice(0, 60)}`)
      .join(' | ')
  )

  // ── 18b. Organograma (migração 0103): tipo de equipe com pacote e recursos, encarregado ▸ equipes ▸ fiscais, contrato
  // da equipe (o lançamento leva o contrato da equipe), login do app e a importação da planilha numa transação.
  {
    const godId = auth.user.id
    const [vT] = await q('frota_veiculo', (t) =>
      t.insert({ empresa_id: empresa.id, prefixo: `TX-${STAMP}`, tipo: 'trator' }).select()
    )
    const [eqT] = await q('obra_equipamento', (t) =>
      t.insert({ obra_id: OM, veiculo_id: vT.id, apelido: 'TP X1' }).select()
    )
    const tipoRuim = {
      categoria: await sb.rpc('conserva_tipo_salvar', {
        _obra_id: OM,
        _tipo: {
          nome: 'Tipo ruim',
          recursos: [{ categoria: 'ferramenta', descricao: 'Enxada', quantidade: 1 }]
        }
      }),
      quantidade: await sb.rpc('conserva_tipo_salvar', {
        _obra_id: OM,
        _tipo: {
          nome: 'Tipo ruim',
          recursos: [{ categoria: 'material', descricao: 'Herbicida', quantidade: -1 }]
        }
      }),
      semNome: await sb.rpc('conserva_tipo_salvar', { _obra_id: OM, _tipo: { nome: ' ' } })
    }
    const tipo = await rpc('conserva_tipo_salvar', {
      _obra_id: OM,
      _tipo: {
        nome: 'Roçada mecanizada T',
        layout: 'area_lado',
        executor: 'equipamento',
        servicos: [sMec],
        recursos: [
          { categoria: 'mao_de_obra', descricao: 'Operador', quantidade: 3 },
          { categoria: 'equipamento', descricao: 'Trator com roçadeira', quantidade: 3 },
          { categoria: 'material', descricao: 'Óleo diesel', quantidade: 120.5 }
        ]
      }
    })
    await rpc('conserva_tipo_salvar', {
      _obra_id: OM,
      _tipo: {
        id: tipo,
        recursos: [
          { categoria: 'mao_de_obra', descricao: 'Operador', quantidade: 3 },
          { categoria: 'equipamento', descricao: 'Trator com roçadeira', quantidade: 3 }
        ]
      }
    })
    const [fTipo] = await q('obra_frente', (t) =>
      t.select('nome, layout, executor, ativa, contrato_id').eq('id', tipo)
    )
    const pacote = await q('obra_frente_servico', (t) =>
      t.select('item_orcamentario_id').eq('frente_id', tipo)
    )
    const recursos = await q('obra_frente_recurso', (t) =>
      t
        .select('categoria, descricao, quantidade, ordem, obra_id')
        .eq('frente_id', tipo)
        .order('ordem')
    )
    check(
      'tipo de equipe: nasce com o jeito de lançar, o pacote de serviços e os recursos (sem contrato); salvar de novo troca os recursos; categoria, quantidade e nome são conferidos',
      fTipo.layout === 'area_lado' &&
        fTipo.executor === 'equipamento' &&
        fTipo.ativa &&
        fTipo.contrato_id === null &&
        pacote.length === 1 &&
        pacote[0].item_orcamentario_id === sMec &&
        recursos.length === 2 &&
        recursos.every((r) => r.obra_id === OM) &&
        recursos[1].categoria === 'equipamento' &&
        Number(recursos[1].quantidade) === 3 &&
        Object.values(tipoRuim).every((r) => !!r.error),
      `${JSON.stringify(recursos.map((r) => [r.categoria, r.quantidade]))} / ${Object.entries(
        tipoRuim
      )
        .map(([k, r]) => `${k}: ${motivo(r).slice(0, 50)}`)
        .join(' | ')}`
    )

    const [enc] = await q('encarregado', (t) =>
      t.insert({ obra_id: OM, nome: 'Encarregado T', ativo: true }).select()
    )
    const eqId = await rpc('conserva_equipe_salvar', {
      _obra_id: OM,
      _equipe: {
        nome: 'ROÇADA MECANIZADA 01',
        frente_id: tipo,
        contrato_id: c11.id,
        encarregado_id: enc.id,
        base: '  BR-X ',
        user_id: godId,
        fiscais: [
          { nome: 'Fiscal A', telefone: '62999990000', equipamento_id: eqT.id },
          { nome: 'Fiscal B' }
        ]
      }
    })
    const lerEq = async () =>
      (
        await q('equipe', (t) =>
          t
            .select('nome, frente_id, contrato_id, encarregado_id, base, user_id, ativo, tipo')
            .eq('id', eqId)
        )
      )[0]
    const lerFiscais = () =>
      q('equipe_fiscal', (t) =>
        t
          .select('id, nome, telefone, equipamento_id, ordem, obra_id')
          .eq('equipe_id', eqId)
          .order('ordem')
      )
    const eq0 = await lerEq()
    const fis0 = await lerFiscais()
    const [eqT0] = await q('obra_equipamento', (t) => t.select('equipe_id').eq('id', eqT.id))
    await rpc('conserva_equipe_salvar', {
      _obra_id: OM,
      _equipe: {
        id: eqId,
        fiscais: [{ id: fis0[0].id, nome: 'Fiscal A2', equipamento_id: eqT.id }]
      }
    })
    const fis1 = await lerFiscais()
    const eq1 = await lerEq()
    check(
      'equipe: nasce com tipo, contrato, encarregado, base e login; os fiscais ficam em ordem e o equipamento do fiscal passa a ser da equipe; salvar os fiscais troca a lista e mantém o fiscal pelo id; o resto da equipe fica',
      eq0.frente_id === tipo &&
        eq0.contrato_id === c11.id &&
        eq0.encarregado_id === enc.id &&
        eq0.base === 'BR-X' &&
        eq0.user_id === godId &&
        eq0.ativo &&
        fis0.length === 2 &&
        fis0[0].nome === 'Fiscal A' &&
        fis0[0].equipamento_id === eqT.id &&
        fis0[1].ordem === 2 &&
        fis0.every((f) => f.obra_id === OM) &&
        eqT0.equipe_id === eqId &&
        fis1.length === 1 &&
        fis1[0].id === fis0[0].id &&
        fis1[0].nome === 'Fiscal A2' &&
        fis1[0].telefone === null &&
        eq1.contrato_id === c11.id &&
        eq1.base === 'BR-X',
      JSON.stringify({ eq0, fis0: fis0.map((f) => f.nome), fis1: fis1.map((f) => f.nome) })
    )

    const [ctOutra] = await q('obra_contrato', (t) =>
      t.insert({ obra_id: obraCons.id, numero: `99-${STAMP}`, nome: 'Outra obra' }).select()
    )
    const [eqOutra] = await q('obra_equipamento', (t) =>
      t.select('id').eq('obra_id', obraCons.id).limit(1)
    )
    const eqSalvar = (e) => sb.rpc('conserva_equipe_salvar', { _obra_id: OM, _equipe: e })
    const recEq = {
      tipoOutraObra: await eqSalvar({ id: eqId, frente_id: consv.frente }),
      contratoOutraObra: await eqSalvar({ id: eqId, contrato_id: ctOutra.id }),
      equipamentoOutraObra: await eqSalvar({
        id: eqId,
        fiscais: [{ nome: 'Fiscal X', equipamento_id: eqOutra.id }]
      }),
      semNomeFiscal: await eqSalvar({ id: eqId, fiscais: [{ nome: ' ' }] }),
      loginOutraEquipe: await eqSalvar({ nome: 'Outra equipe', user_id: godId }),
      loginEncarregado: await sb
        .from('encarregado')
        .update({ user_id: godId })
        .eq('id', enc.id)
        .select('id'),
      semNome: await eqSalvar({ nome: '' })
    }
    await q('obra_contrato', (t) => t.delete().eq('id', ctOutra.id).select('id'))
    check(
      'equipe: tipo, contrato e equipamento de outra obra são recusados; fiscal sem nome também; um login é de uma equipe ou de um encarregado da obra, nunca dos dois nem de duas equipes',
      /tipo de equipe é de outra obra/.test(motivo(recEq.tipoOutraObra)) &&
        /contrato é de outra obra/.test(motivo(recEq.contratoOutraObra)) &&
        /equipamento é de outra obra/.test(motivo(recEq.equipamentoOutraObra)) &&
        /nome do fiscal/.test(motivo(recEq.semNomeFiscal)) &&
        /já é de outra equipe/.test(motivo(recEq.loginOutraEquipe)) &&
        /já é de uma equipe/.test(motivo(recEq.loginEncarregado)) &&
        /nome da equipe/.test(motivo(recEq.semNome)) &&
        (await lerFiscais()).length === 1,
      Object.entries(recEq)
        .map(([k, r]) => `${k}: ${motivo(r).slice(0, 60)}`)
        .join(' | ')
    )

    // o lançamento leva o contrato da equipe; o lançamento antigo (equipe sem contrato, frente tirada do serviço quando
    // ele só estava na frente do contrato 10) fica com o contrato da frente
    const [lOrg] = (
      await rpc('producao_salvar', {
        _origem: 'app',
        _importacao_id: null,
        _registros: [
          {
            ...reg('2026-11-20', sMec, { id: eqId }, 'LD', 8000, 8500, { largura_m: 4 }),
            frente_id: fMec.id
          }
        ]
      })
    ).ids
    const [vOrg] = await q('vw_acompanhamento_producao_enriquecida', (t) =>
      t.select('contrato_id').eq('id', lOrg)
    )
    const [vAntigo] = await q('vw_acompanhamento_producao_enriquecida', (t) =>
      t.select('contrato_id').eq('id', lNov10)
    )
    // sem frente, o lançamento vai para o tipo da equipe (o serviço agora está em duas frentes)
    const [lTipo] = (
      await rpc('producao_salvar', {
        _origem: 'app',
        _importacao_id: null,
        _registros: [
          reg('2026-11-21', sMec, { id: eqId }, 'LD', 8500, 9000, {
            largura_m: 4,
            equipamento_id: eqT.id
          })
        ]
      })
    ).ids
    const [pTipo] = await q('acompanhamento_producao', (t) => t.select('frente_id').eq('id', lTipo))
    const semTipo = await sb.rpc('producao_salvar', {
      _origem: 'app',
      _importacao_id: null,
      _registros: [reg('2026-11-21', sMec, e2, 'LD', 9000, 9500, { largura_m: 4 })]
    })
    await q('acompanhamento_producao', (t) => t.delete().in('id', [lOrg, lTipo]).select('id'))
    check(
      'contrato do lançamento: o da equipe vem primeiro; sem contrato na equipe, o da frente (histórico); sem frente, o lançamento vai para o tipo da equipe e a equipe sem tipo segue pedindo a frente quando o serviço está em mais de uma',
      vOrg?.contrato_id === c11.id &&
        vAntigo?.contrato_id === c10.id &&
        pTipo?.frente_id === tipo &&
        /mais de uma frente/.test(motivo(semTipo)),
      JSON.stringify({ vOrg, vAntigo, pTipo, semTipo: motivo(semTipo) })
    )

    const prOrg = await rpc('obra_prontidao', { _obra_id: OM })
    const etOrg = prOrg.etapas.find((e) => e.chave === 'equipes')
    const etTipos = prOrg.etapas.find((e) => e.chave === 'frentes')
    check(
      'prontidão da conserva: o organograma cobra equipe sem tipo, contrato ou encarregado e leva à Parametrização; os contratos e tipos de equipe ficam juntos',
      etOrg.titulo === 'Organograma: encarregados e equipes' &&
        etOrg.situacao === 'aviso' &&
        etOrg.rota === '/planejamento/parametrizacao' &&
        /5 de 6 equipes sem tipo, contrato ou encarregado/.test(etOrg.resumo) &&
        !etOrg.itens.some((i) => i.id === eqId) &&
        etTipos.titulo === 'Contratos e tipos de equipe',
      `${etOrg.resumo} / ${etTipos.titulo}: ${etTipos.resumo}`
    )

    // o organograma montado pelas funções da tela: contrato, serviço, tipo com pacote, encarregado e equipes com fiscais
    const [ct12] = await q('obra_contrato', (t) =>
      t.insert({ obra_id: OM, numero: '12', nome: 'Extra', ordem: 9 }).select('id')
    )
    const svCap = await rpc('conserva_servico_salvar', {
      _obra_id: OM,
      _servico: {
        descricao: 'Capina química T',
        unidade: 'km',
        modo_medicao: 'extensao',
        medida_fator: 0.001
      }
    })
    const tCqId = await rpc('conserva_tipo_salvar', {
      _obra_id: OM,
      _tipo: {
        nome: 'CAPINA QUIMICA',
        layout: 'extensao',
        executor: 'equipe',
        servicos: [{ item_orcamentario_id: svCap }]
      }
    })
    await rpc('conserva_tipo_salvar', {
      _obra_id: OM,
      _tipo: { id: tipo, servicos: [{ item_orcamentario_id: sMec }] }
    })
    const [encNovo] = await q('encarregado', (t) =>
      t.insert({ obra_id: OM, nome: 'Encarregado novo' }).select('id')
    )
    await rpc('conserva_equipe_salvar', {
      _obra_id: OM,
      _equipe: {
        nome: 'CAPINA QUIMICA 01',
        frente_id: tCqId,
        contrato_id: ct12.id,
        encarregado_id: encNovo.id,
        base: 'BR-Y',
        fiscais: [{ nome: 'Fiscal C', equipamento_id: eqT.id }, { nome: 'Fiscal D' }]
      }
    })
    await rpc('conserva_equipe_salvar', {
      _obra_id: OM,
      _equipe: {
        id: eqId,
        nome: 'ROÇADA MECANIZADA 01',
        frente_id: tipo,
        contrato_id: c10.id,
        encarregado_id: enc.id,
        fiscais: [{ nome: 'Fiscal A2', equipamento_id: eqT.id }]
      }
    })
    const [cq] = await q('equipe', (t) =>
      t
        .select('id, frente_id, contrato_id, encarregado_id, base')
        .eq('obra_id', OM)
        .eq('nome', 'CAPINA QUIMICA 01')
    )
    const [tCq] = await q('obra_frente', (t) => t.select('id, layout').eq('id', tCqId))
    const fisCq = await q('equipe_fiscal', (t) =>
      t.select('nome, equipamento_id').eq('equipe_id', cq?.id).order('ordem')
    )
    const pacCq = await q('obra_frente_servico', (t) =>
      t.select('item_orcamentario_id').eq('frente_id', tCqId)
    )
    const [eqTDepois] = await q('obra_equipamento', (t) => t.select('equipe_id').eq('id', eqT.id))
    const eqOrg = await lerEq()
    check(
      'organograma pelas funções da tela: tipo com pacote, equipe com tipo, contrato, encarregado, base e fiscais; o equipamento do fiscal passa para a equipe dele',
      cq?.frente_id === tCqId &&
        tCq?.layout === 'extensao' &&
        cq?.contrato_id === ct12.id &&
        cq?.encarregado_id === encNovo.id &&
        cq?.base === 'BR-Y' &&
        fisCq.length === 2 &&
        fisCq[0].equipamento_id === eqT.id &&
        fisCq[1].equipamento_id === null &&
        pacCq.length === 1 &&
        pacCq[0].item_orcamentario_id === svCap &&
        eqOrg.contrato_id === c10.id &&
        eqOrg.encarregado_id === enc.id &&
        eqTDepois?.equipe_id === eqId,
      JSON.stringify({ cq, fisCq, pacCq, eqT: eqTDepois })
    )
    await q('equipe', (t) => t.update({ user_id: null }).eq('id', eqId).select('id'))
    Object.assign(med, { tipo, sMec })
  }
  Object.assign(med, { trecho: br.id, contrato: c10.id, sHerb, sLimpa })
}

// ── 11. Segurança e papéis (migração 0035): duas empresas, um usuário de cada papel ───────────────────────────
{
  const { createClient: cc } = await import('@supabase/supabase-js')
  const novoCliente = () =>
    cc(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const entrar = async (email, senha) => {
    const c = novoCliente()
    const { data, error } = await c.auth.signInWithPassword({ email, password: senha })
    return { c, token: data?.session?.access_token ?? null, erro: error?.message ?? null }
  }
  const fnComo = async (tk, name, body) => {
    const r = await fetch(`${URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tk}`, apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    let j = null
    try {
      j = await r.json()
    } catch {
      /* corpo vazio */
    }
    return { status: r.status, j }
  }
  const SENHA = 'Senha-e2e-2026'
  const mk = (papel, emp, extra = {}) =>
    fn('create-usuario', {
      email: `${papel}.${STAMP}.${emp.id.slice(0, 4)}@e2e.local`,
      nome: `${papel} E2E`,
      role: papel,
      empresa_id: emp.id,
      password: SENHA,
      ...extra
    })

  const semSenha = await fetch(`${URL}/functions/v1/create-usuario`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `sem.${STAMP}@e2e.local`,
      nome: 'Sem senha',
      role: 'apontador',
      empresa_id: empresa.id
    })
  })
  check('criar usuário sem senha é recusado (sem SMTP não há convite)', semSenha.status === 400)

  const empB = await fn('create-empresa', { nome: `Outra Construtora ${STAMP}` })
  const admA = await mk('adm', empresa)
  const eng = await mk('engenheiro', empresa)
  const cli = await mk('cliente', empresa)
  const apt = await mk('apontador', empresa)
  const admB = await mk('adm', empB)
  const u = {}
  for (const [k, p] of Object.entries({ admA, eng, cli, apt, admB })) {
    u[k] = await entrar(p.email, SENHA)
    check(`login ${k}`, !!u[k].token, u[k].erro ?? '')
  }
  await fn('grant-obra-permissao', { obra_id: obraId, user_id: eng.id })
  await fn('grant-obra-permissao', { obra_id: obraId, user_id: cli.id })

  // fase 2 das demandas comerciais (migração 0117): código do órgão, operador, salário, cópia e biblioteca de equipes
  {
    const { provarFase2 } = await import('./comercial/fase2-banco.mjs')
    await provarFase2({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      empresaA: empresa.id,
      obras: { livre: obraCampo.id, outra: obraTr.id, travada: obraId },
      check
    })
  }

  // fase 3 das demandas comerciais (migração 0118): ordem única dos serviços (EAP, manual) e o realinhamento do plano
  {
    const { provarFase3 } = await import('./comercial/fase3-banco.mjs')
    await provarFase3({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      obras: { livre: obraCampo.id, travada: obraId },
      check
    })
  }

  // fase 4 das demandas comerciais (migração 0119): taxa com componentes sobre a venda ou sobre o custo
  {
    const { provarFase4 } = await import('./comercial/fase4-banco.mjs')
    await provarFase4({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      obras: { livre: obraCampo.id },
      check
    })
  }

  // fase 5 das demandas comerciais (migração 0120): trocar o serviço da tarefa, % a medir e fator de chuva por serviço
  {
    const { provarFase5 } = await import('./comercial/fase5-banco.mjs')
    await provarFase5({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      obras: { livre: obraCampo.id, travada: obraId },
      check
    })
  }

  // fase 6 das demandas comerciais (migração 0121): venda a preços iniciais (PI) e parcela do reajuste (PR)
  {
    const { provarFase6 } = await import('./comercial/fase6-banco.mjs')
    await provarFase6({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      obras: { livre: obraCampo.id, travada: obraId },
      check,
      api: { url: URL, anon: ANON }
    })
  }

  // fase 7 das demandas comerciais (migração 0124): importação de recursos pelo salário e código do órgão no aditivo
  {
    const { provarFase7 } = await import('./comercial/fase7-banco.mjs')
    await provarFase7({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      obras: { livre: obraCampo.id },
      check
    })
  }

  // ordem das composições escolhida à mão (migração 0125)
  {
    const { provarFase8 } = await import('./comercial/fase8-banco.mjs')
    await provarFase8({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      obras: { livre: obraCampo.id, travada: obraId },
      check
    })
  }

  // indireto por grupos: grupos e subgrupos, linha avulsa, o mesmo recurso em dois grupos (migração 0130)
  {
    const { provarFase9 } = await import('./comercial/fase9-banco.mjs')
    await provarFase9({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      obras: { livre: obraCampo.id },
      check
    })
  }

  // linhas do indireto pelo efetivo: refeição do Lote 14, alojamento por unidade, aviso e atualizar (migração 0131)
  {
    const { provarFase10 } = await import('./comercial/fase10-banco.mjs')
    await provarFase10({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c, anon: novoCliente() },
      obras: { livre: obraCampo.id },
      check
    })
  }

  // Lucratividade por ano e mês a mês: meses do plano, pesos das alocações, fora do plano e recusas (migração 0132)
  {
    const { provarFase11 } = await import('./comercial/fase11-banco.mjs')
    await provarFase11({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c, anon: novoCliente() },
      obras: { plano: obraId },
      check
    })
  }

  // classe gerencial dos recursos: lista da empresa, recusas, definir em lote com a obra travada, importação e
  // cópia de composição (migração 0133)
  {
    const { provarFase13 } = await import('./comercial/fase13-banco.mjs')
    await provarFase13({
      c: { admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
      obras: { livre: obraCampo.id, travada: obraId },
      check
    })
  }

  // mês a mês no padrão do painel gerencial: classes da composição conferidas pelas tabelas, taxa com os
  // componentes e a classe definida mudando a divisão sem mudar o custo (migração 0134)
  {
    const { provarFase14 } = await import('./comercial/fase14-banco.mjs')
    await provarFase14({
      c: { admA: u.admA.c, admB: u.admB.c },
      obras: { travada: obraId },
      check
    })
  }

  // autopromoção e promoção pelo adm, direto no banco
  for (const k of ['apt', 'cli', 'eng', 'admA']) {
    const me = { apt, cli, eng, admA }[k].id
    const r = await u[k].c
      .from('profiles')
      .update({ role: 'god', empresa_id: null })
      .eq('id', me)
      .select('role')
    check(`${k} não se promove a god por UPDATE direto`, !!r.error, r.error?.message?.slice(0, 70))
  }
  const promo = await u.admA.c
    .from('profiles')
    .update({ role: 'god', empresa_id: null })
    .eq('id', eng.id)
    .select('role')
  check('adm não promove outro usuário a god por UPDATE direto', !!promo.error)
  const troca = await u.admB.c
    .from('profiles')
    .update({ empresa_id: empresa.id })
    .eq('id', eng.id)
    .select('id')
  check(
    'adm de outra empresa não puxa usuário alheio',
    !troca.error && (troca.data ?? []).length === 0
  )
  const nome = await u.admA.c
    .from('profiles')
    .update({ nome: 'Engenheiro E2E (renomeado)' })
    .eq('id', eng.id)
    .select('nome')
  check(
    'adm ainda edita o nome direto',
    !nome.error && nome.data?.[0]?.nome === 'Engenheiro E2E (renomeado)',
    nome.error?.message
  )

  // views sem vazamento entre empresas
  for (const v of ['vw_acompanhamento_curva_s', 'vw_acompanhamento_previsto_x_realizado']) {
    const a = await u.admA.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    const b = await u.admB.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    check(
      `${v}: a empresa dona vê, a outra não`,
      (a.data ?? []).length > 0 && !b.error && (b.data ?? []).length === 0,
      `A=${a.data?.length} B=${b.data?.length} ${a.error?.message ?? ''}`
    )
  }

  // 0076: indireto analítico. Quem não edita o orçamento da obra não grava a grade nem muda o modo; outra empresa,
  // cliente e apontador (mesmo com a obra liberada) também não leem a composição
  for (const p of [eng, cli, apt])
    await fn('grant-obra-permissao', { obra_id: obraInd.id, user_id: p.id })
  const revInd = Number((await indItem(indA.id)).grade_rev)
  for (const [k, quem] of [
    ['admB', 'adm de outra empresa'],
    ['cli', 'cliente da obra'],
    ['apt', 'apontador da obra'],
    ['anon', 'sem login']
  ]) {
    const c = k === 'anon' ? novoCliente() : u[k].c
    const g = await c.rpc('indireto_grade_salvar', {
      _indireto_id: indA.id,
      _dados: { rev: revInd, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 1: 50 } }] }
    })
    const m = await c.rpc('indireto_definir_modo', {
      _indireto_id: indA.id,
      _modo: 'valor',
      _apagar_composicao: true
    })
    const t1 = await c.from('indireto_insumo').select('id').eq('obra_id', obraInd.id)
    const t2 = await c.from('indireto_insumo_mes').select('insumo_id').eq('obra_id', obraInd.id)
    const j = await c.rpc('indireto_analitico_json', { _indireto_id: indA.id })
    const gravou = await c
      .from('indireto_insumo_mes')
      .insert({ insumo_id: insumoA, obra_id: obraInd.id, mes: 3, quantidade: 1 })
    check(
      `indireto analítico: ${quem} não grava a grade, não muda o modo e não lê a composição`,
      !!g.error &&
        !!m.error &&
        (t1.data ?? []).length === 0 &&
        (t2.data ?? []).length === 0 &&
        j.data == null &&
        !!gravou.error,
      `${g.error?.code ?? 'gravou'} / ${m.error?.code ?? 'mudou'} / ${t1.data?.length ?? t1.error?.code} / ${t2.data?.length ?? t2.error?.code} / ${JSON.stringify(j.data ?? null).slice(0, 30)} / ${gravou.error?.code ?? 'inseriu'}`
    )
  }
  const itemIntacto = await indItem(indA.id)
  check(
    'indireto analítico: as tentativas recusadas não mudaram a grade',
    Number(itemIntacto.grade_rev) === revInd &&
      itemIntacto.modo === 'analitico' &&
      Number(itemIntacto.valor_total) === 80000,
    JSON.stringify(itemIntacto)
  )
  const engLe = await u.eng.c
    .from('indireto_insumo_mes')
    .select('insumo_id')
    .eq('obra_id', obraInd.id)
  const engJson = await u.eng.c.rpc('indireto_analitico_json', { _indireto_id: indA.id })
  const engDireto = await u.eng.c
    .from('indireto_insumo_mes')
    .insert({ insumo_id: insumoA, obra_id: obraInd.id, mes: 3, quantidade: 1 })
  const engInterna = await u.eng.c.rpc('fn_indireto_recalc', { _indireto_id: indA.id })
  const engMeses = await u.eng.c.rpc('fn_indireto_meses_padrao', { _obra_id: obraInd.id })
  const engGrava = await u.eng.c.rpc('indireto_grade_salvar', {
    _indireto_id: indA.id,
    _dados: { rev: revInd, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 3: 1 } }] }
  })
  check(
    'indireto analítico: o engenheiro da obra lê e grava pela função; direto na tabela e pelas funções internas, não',
    (engLe.data ?? []).length > 0 &&
      engJson.data?.insumos?.length === 1 &&
      engGrava.data?.ok === true &&
      Number(engGrava.data.valor_total) === 60000 &&
      !!engDireto.error &&
      !!engInterna.error &&
      !!engMeses.error,
    `${engLe.data?.length} / ${engGrava.error?.message ?? JSON.stringify(engGrava.data)} / ${engDireto.error?.code ?? 'inseriu'} / ${engInterna.error?.code ?? 'chamou'} / ${engMeses.error?.code ?? 'chamou'}`
  )

  // 0077: perfil semanal do indireto mês a mês (linha de base Rev 1 da obra do indireto). Outra empresa, o cliente
  // da obra e quem não entrou não leem; o engenheiro da obra lê, mas não grava direto (só o cálculo grava)
  {
    const ler = (c) =>
      c
        .from('planejamento_tarefa_indireto_semana')
        .select('semana_segunda')
        .eq('tarefa_id', tarefaP.data)
    const [semB, semC, semAnon, semE] = await Promise.all([
      ler(u.admB.c),
      ler(u.cli.c),
      ler(novoCliente()),
      ler(u.eng.c)
    ])
    const semGrava = await u.eng.c
      .from('planejamento_tarefa_indireto_semana')
      .insert({ tarefa_id: tarefaP.data, semana_segunda: '2030-01-07', custo: 1, receita: 1 })
    const assinatura = await u.eng.c.rpc('fn_indireto_grade_assinatura', { _j: { insumos: [] } })
    check(
      'indireto mês a mês: o perfil semanal não é lido por outra empresa, pelo cliente nem sem login; o engenheiro lê e não grava direto nem chama a função interna',
      (semB.data ?? []).length === 0 &&
        (semC.data ?? []).length === 0 &&
        (semAnon.data ?? []).length === 0 &&
        (semE.data ?? []).length > 0 &&
        !!semGrava.error &&
        !!assinatura.error,
      `B=${semB.data?.length ?? semB.error?.code} cli=${semC.data?.length ?? semC.error?.code} anon=${semAnon.data?.length ?? semAnon.error?.code} eng=${semE.data?.length ?? semE.error?.code} grava=${semGrava.error?.code ?? 'gravou'} interna=${assinatura.error?.code ?? 'chamou'}`
    )
  }

  // 0131: efetivo do mês e linhas calculadas. Outra empresa, o cliente e quem não entrou não leem o efetivo nem
  // atualizam ou marcam; o engenheiro da obra lê, mas não chama a função interna nem grava o efetivo direto
  {
    const ler = (c) => c.rpc('indireto_efetivo_json', { _indireto_id: indA.id })
    const aplicar = (c) => c.rpc('indireto_efetivo_aplicar', { _indireto_id: indA.id })
    const marcar = (c) =>
      c.rpc('indireto_efetivo_marcar', {
        _obra_id: obraInd.id,
        _dados: { linhas: [{ insumo_id: insumoA, come_na_obra: false }] }
      })
    const fora = { admB: u.admB.c, cli: u.cli.c, anon: novoCliente() }
    const recusas = {}
    for (const [k, c] of Object.entries(fora)) {
      const [l, ap, mk, tab] = await Promise.all([
        ler(c),
        aplicar(c),
        marcar(c),
        c.from('planejamento_efetivo_mes').select('mes').eq('obra_id', obraInd.id)
      ])
      recusas[k] = {
        le: l.error ? 'erro' : l.data == null ? 'nada' : 'leu',
        aplica: ap.error ? 'erro' : 'aplicou',
        marca: mk.error ? 'erro' : 'marcou',
        tabela: tab.error ? 'erro' : (tab.data ?? []).length
      }
    }
    const engLeEf = await ler(u.eng.c)
    const engInternaEf = await u.eng.c.rpc('fn_indireto_aplicar_regras', {
      _indireto_id: indA.id,
      _meses: 1
    })
    const engGravaEf = await u.eng.c.from('planejamento_efetivo_mes').insert({
      planejamento_id: rev1.id,
      obra_id: obraInd.id,
      recurso_id: recInd['AD-01'],
      mes: '2030-01-01',
      pessoas: 1
    })
    check(
      'efetivo do mês: outra empresa, o cliente e sem login não leem, não atualizam nem marcam; o engenheiro lê e não chama a função interna nem grava o efetivo direto',
      Object.values(recusas).every(
        (r) =>
          r.le !== 'leu' &&
          r.aplica === 'erro' &&
          r.marca === 'erro' &&
          (r.tabela === 'erro' || r.tabela === 0)
      ) &&
        engLeEf.data?.funcoes !== undefined &&
        !!engInternaEf.error &&
        !!engGravaEf.error,
      `${JSON.stringify(recusas)} eng=${engLeEf.error?.message ?? 'leu'} interna=${engInternaEf.error?.code ?? 'chamou'} grava=${engGravaEf.error?.code ?? 'gravou'}`
    )
  }

  // 0078 e 0079: conserva. As funções novas recusam quem não entrou, a outra empresa e quem não planeja a obra;
  // as tabelas novas só são lidas pela equipe da obra; o apontador lança pelo app e lê pelo catálogo.
  {
    const OC = obraCons.id
    for (const p of [eng, cli, apt])
      await fn('grant-obra-permissao', { obra_id: OC, user_id: p.id })
    const novas = [
      ['obra_definir_modalidade', { _obra_id: OC, _modalidade: 'obra' }],
      [
        'conserva_servico_salvar',
        { _obra_id: OC, _servico: { descricao: 'Serviço indevido', unidade: 'm' } }
      ],
      ['conserva_frente_servicos_salvar', { _frente_id: consv.frente, _servicos: [] }],
      ['trecho_marcos_salvar', { _trecho_id: consv.trecho, _marcos: [] }],
      ['campo_eixos', { _obra_id: OC }]
    ]
    for (const [f, a] of novas) {
      const an = await novoCliente().rpc(f, a)
      const ou = await u.admB.c.rpc(f, a)
      const cl = await u.cli.c.rpc(f, a)
      check(
        `${f}: recusa quem não entrou, o adm de outra empresa e o cliente da obra`,
        !!an.error && !!ou.error && !!cl.error,
        `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'} / ${cl.error?.code ?? 'passou'}`
      )
    }
    const aptRecusas = []
    for (const [f, a] of novas.slice(0, 4))
      aptRecusas.push((await u.apt.c.rpc(f, a)).error?.code ?? 'passou')
    const engModalidade = await u.eng.c.rpc('obra_definir_modalidade', {
      _obra_id: OC,
      _modalidade: 'obra'
    })
    const engDireto = await u.eng.c
      .from('obras')
      .update({ modalidade: 'obra' })
      .eq('id', OC)
      .select('modalidade')
    const admVolta = await u.admA.c.rpc('obra_definir_modalidade', {
      _obra_id: OC,
      _modalidade: 'obra'
    })
    const admConserva = await u.admA.c.rpc('obra_definir_modalidade', {
      _obra_id: OC,
      _modalidade: 'conserva'
    })
    check(
      'conserva: o apontador da obra não cadastra nem muda marcos; a modalidade só muda pelo administrador (o engenheiro da obra não)',
      aptRecusas.every((c) => c !== 'passou') &&
        !!engModalidade.error &&
        (engDireto.data ?? []).length === 0 &&
        admVolta.data === 'obra' &&
        admConserva.data === 'conserva',
      `${aptRecusas.join(',')} / ${engModalidade.error?.code ?? 'passou'} / ${engDireto.data?.length ?? engDireto.error?.code} / ${admVolta.data} / ${admConserva.data ?? admConserva.error?.message}`
    )
    const internas = [
      ['fn_eixo_projetar', { _trecho_id: consv.trecho, _lat: -16.7, _lng: -49.3 }],
      ['fn_eixo_projecoes', { _trecho_id: consv.trecho, _pontos: [[-16.7, -49.3]] }],
      ['fn_eixo_versao', { _trecho_id: consv.trecho }],
      [
        'fn_eixo_reamostrar',
        {
          _geo: {
            type: 'LineString',
            coordinates: [
              [-49.3, -16.7],
              [-49.31, -16.7]
            ]
          },
          _passo: 50
        }
      ],
      ['fn_trecho_marcos_projetar', { _trecho_id: consv.trecho }]
    ]
    const internasEng = []
    for (const [f, a] of internas)
      internasEng.push((await u.eng.c.rpc(f, a)).error?.code ?? 'passou')
    check(
      'conserva: as funções internas do eixo não são chamadas nem pelo engenheiro da obra',
      internasEng.every((c) => c !== 'passou'),
      internasEng.join(',')
    )

    // o engenheiro da obra cadastra; tabelas novas: quem lê e quem grava
    const engServico = await u.eng.c.rpc('conserva_servico_salvar', {
      _obra_id: OC,
      _servico: {
        descricao: 'Capina manual',
        unidade: 'm²',
        modo_medicao: 'extensao_largura',
        pede_lado: true
      }
    })
    const engFrente = await u.eng.c
      .from('obra_frente')
      .insert({ obra_id: OC, nome: 'Capina', layout: 'area_lado' })
      .select('id')
      .single()
    const engFs = await u.eng.c.rpc('conserva_frente_servicos_salvar', {
      _frente_id: engFrente.data?.id,
      _servicos: [engServico.data]
    })
    const engMarcos = await u.eng.c.rpc('trecho_marcos_salvar', {
      _trecho_id: consv.trecho,
      _marcos: [
        { km: 190, lat: -16.7, lng: -49.3 },
        { km: 191, lat: -16.7, lng: -49.309389 }
      ]
    })
    check(
      'conserva: o engenheiro da obra cadastra serviço, frente, serviços da frente e marcos',
      !engServico.error && !engFrente.error && engFs.data === 1 && engMarcos.data === 2,
      `${engServico.error?.message ?? 'ok'} / ${engFrente.error?.message ?? 'ok'} / ${engFs.error?.message ?? engFs.data} / ${engMarcos.error?.message ?? engMarcos.data}`
    )
    const tabelas = [
      'obra_contrato',
      'obra_frente',
      'obra_frente_servico',
      'obra_equipamento',
      'obra_trecho_marco'
    ]
    const leitura = {}
    for (const t of tabelas) {
      const le = async (c) => {
        const r = await c.from(t).select('obra_id').eq('obra_id', OC)
        return r.error ? `erro ${r.error.code}` : r.data.length
      }
      leitura[t] = {
        eng: await le(u.eng.c),
        admA: await le(u.admA.c),
        admB: await le(u.admB.c),
        cli: await le(u.cli.c),
        apt: await le(u.apt.c),
        anon: await le(novoCliente())
      }
    }
    check(
      'conserva: contratos, frentes, serviços das frentes, equipamentos e marcos são lidos pela equipe da obra; outra empresa, cliente, apontador e quem não entrou não leem',
      tabelas.every(
        (t) =>
          leitura[t].eng > 0 &&
          leitura[t].admA > 0 &&
          leitura[t].admB === 0 &&
          leitura[t].cli === 0 &&
          leitura[t].apt === 0 &&
          String(leitura[t].anon).startsWith('erro')
      ),
      JSON.stringify(leitura)
    )
    const gravaApt = await u.apt.c
      .from('obra_frente')
      .insert({ obra_id: OC, nome: 'Frente do apontador', layout: 'contagem' })
    const gravaCli = await u.cli.c.from('obra_contrato').insert({ obra_id: OC, numero: '77' })
    const gravaB = await u.admB.c
      .from('obra_equipamento')
      .update({ apelido: 'Invadido' })
      .eq('obra_id', OC)
      .select('id')
    const apagaB = await u.admB.c.from('obra_frente').delete().eq('obra_id', OC).select('id')
    const veiculoB = await q('frota_veiculo', (t) =>
      t.insert({ empresa_id: empB.id, prefixo: `TRB-${STAMP}`, tipo: 'trator' }).select()
    )
    const equipAlheio = await sb
      .from('obra_equipamento')
      .insert({ obra_id: OC, veiculo_id: veiculoB[0].id, apelido: 'TP da outra empresa' })
    await q('frota_veiculo', (t) => t.delete().eq('id', veiculoB[0].id).select('id'))
    check(
      'conserva: apontador e cliente não gravam o cadastro, a outra empresa não altera nem apaga, e veículo de outra empresa não vira equipamento da obra',
      !!gravaApt.error &&
        !!gravaCli.error &&
        (gravaB.data ?? []).length === 0 &&
        (apagaB.data ?? []).length === 0 &&
        /Veículo de outra empresa/.test(equipAlheio.error?.message ?? ''),
      `${gravaApt.error?.code ?? 'gravou'} / ${gravaCli.error?.code ?? 'gravou'} / ${gravaB.data?.length} / ${apagaB.data?.length} / ${equipAlheio.error?.message}`
    )

    // app de campo: o apontador da obra lê o catálogo e os eixos e lança com medida; o que não é da obra, não
    const aptCat = await u.apt.c.rpc('campo_catalogo', { _obra_id: OC })
    const aptEixos = await u.apt.c.rpc('campo_eixos', { _obra_id: OC })
    const aptUuid = crypto.randomUUID()
    const aptSync = await u.apt.c.rpc('campo_sync_producao', {
      _registros: [
        {
          app_uuid: aptUuid,
          obra_id: OC,
          data: iso(ontem),
          item_orcamentario_id: consv.ids.rocada,
          trecho_id: consv.ids.br,
          posicao_inicio_m: 100,
          posicao_fim_m: 300,
          medida: {
            lado: 'LD',
            largura_m: 4,
            equipamento_id: consv.equipamento,
            gps: {
              inicio: { lat: -16.7, lng: -49.301, posicao_m: 100 },
              fim: { lat: -16.7, lng: -49.3028, posicao_m: 650 }
            }
          }
        }
      ]
    })
    const [aptRow] = await q('acompanhamento_producao', (t) =>
      t.select('quantidade, criado_por, origem, gps_desvio_m, equipe_id').eq('app_uuid', aptUuid)
    )
    await fn('revoke-obra-permissao', { obra_id: OC, user_id: apt.id })
    const aptSemObra = await u.apt.c.rpc('campo_eixos', { _obra_id: OC })
    const aptSemObraSync = await u.apt.c.rpc('campo_sync_producao', {
      _registros: [
        {
          app_uuid: crypto.randomUUID(),
          obra_id: OC,
          data: iso(ontem),
          item_orcamentario_id: consv.ids.comum,
          quantidade: 1
        }
      ]
    })
    check(
      'app de campo na conserva: o apontador da obra recebe catálogo e eixos e lança com medida (desvio de 350 m marcado); sem a obra liberada, nada',
      aptCat.data?.servicos_medida?.length >= 4 &&
        aptCat.data?.frentes?.length >= 3 &&
        aptEixos.data?.length === 1 &&
        aptEixos.data[0].marcos.length === 2 &&
        aptSync.data?.aceitos?.length === 1 &&
        Number(aptRow?.quantidade) === 0.08 &&
        aptRow?.criado_por === apt.id &&
        aptRow?.origem === 'campo' &&
        Number(aptRow?.gps_desvio_m) === 350 &&
        aptRow?.equipe_id === consv.ids.eqC &&
        !!aptSemObra.error &&
        aptSemObraSync.data?.rejeitados?.length === 1,
      JSON.stringify({
        sync: aptSync.data ?? aptSync.error?.message,
        row: aptRow,
        semObra: aptSemObra.error?.code,
        semObraSync: aptSemObraSync.data?.rejeitados?.[0]?.motivo
      })
    )

    // o cliente lê a produção pela função dele: recebe as colunas novas e não recebe o gps
    const cliProd = await u.cli.c.rpc('cliente_producao', { _obra_id: OC })
    const cliDireto = await u.cli.c
      .from('acompanhamento_producao')
      .select('id, gps')
      .eq('obra_id', OC)
    const cliLinha = (cliProd.data ?? []).find((l) => l.app_uuid === aptUuid)
    check(
      'cliente_producao: o cliente da obra vê frente, lado, medidas e o desvio, e não recebe a posição do celular',
      !cliProd.error &&
        (cliProd.data ?? []).length > 5 &&
        cliLinha?.frente_nome === 'Roçada mecanizada' &&
        cliLinha?.lado_rotulo === 'Sul' &&
        Number(cliLinha?.largura_m) === 4 &&
        cliLinha?.tem_gps === true &&
        Number(cliLinha?.gps_desvio_m) === 350 &&
        !('gps' in (cliLinha ?? { gps: 1 })) &&
        (cliDireto.data ?? []).length === 0,
      `${cliProd.error?.message ?? cliProd.data?.length} / ${JSON.stringify(cliLinha ? [cliLinha.frente_nome, cliLinha.lado_rotulo, cliLinha.tem_gps, Object.keys(cliLinha).includes('gps')] : null)} / ${cliDireto.data?.length ?? cliDireto.error?.code}`
    )

    // a capacidade sai da empresa (os testes de capacidade abaixo contam as linhas dela): a obra continua de conserva,
    // mas a modalidade não é dada de novo
    await sb
      .from('empresa_capacidade')
      .delete()
      .eq('empresa_id', empresa.id)
      .eq('chave', 'conserva')
    const semCapDeNovo = await u.admA.c.rpc('obra_definir_modalidade', {
      _obra_id: OC,
      _modalidade: 'conserva'
    })
    const [obraAinda] = await q('obras', (t) => t.select('modalidade').eq('id', OC))
    check(
      'conserva: sem a capacidade a modalidade não é dada de novo, e a obra que já é de conserva continua',
      !!semCapDeNovo.error && obraAinda.modalidade === 'conserva',
      `${semCapDeNovo.error?.message} / ${obraAinda.modalidade}`
    )
  }

  // 0082: demandas do cliente. Quem lança na obra lê (o apontador também); o cliente da obra, a outra empresa e quem
  // não entrou, não. Só quem planeja cadastra, importa e cancela; o apontador atende e vê a evidência no bucket.
  {
    const OC = obraCons.id
    await fn('grant-obra-permissao', { obra_id: OC, user_id: apt.id })
    const tabelasD = [
      'obra_demanda_tipo',
      'demanda',
      'demanda_item',
      'vw_demanda_item',
      'vw_demanda_resumo'
    ]
    const leituraD = {}
    for (const t of tabelasD) {
      const le = async (c) => {
        const r = await c.from(t).select('obra_id').eq('obra_id', OC)
        return r.error ? `erro ${r.error.code}` : r.data.length
      }
      leituraD[t] = {
        eng: await le(u.eng.c),
        admA: await le(u.admA.c),
        apt: await le(u.apt.c),
        cli: await le(u.cli.c),
        admB: await le(u.admB.c),
        anon: await le(novoCliente())
      }
    }
    check(
      'demandas: tipos, demandas, itens e as views são lidos por quem lança na obra (engenheiro, adm e apontador); o cliente da obra, a outra empresa e quem não entrou não leem',
      tabelasD.every(
        (t) =>
          leituraD[t].eng > 0 &&
          leituraD[t].admA > 0 &&
          leituraD[t].apt > 0 &&
          leituraD[t].cli === 0 &&
          leituraD[t].admB === 0 &&
          String(leituraD[t].anon).startsWith('erro')
      ),
      JSON.stringify(leituraD)
    )
    const chave = `${empresa.id}/${OC}/demanda/${crypto.randomUUID()}.jpg`
    const fnsD = [
      ['demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'Invasor' }] }],
      ['demanda_salvar', { _obra_id: OC, _dados: { tipo: 'TRO', numero: 'INV-1' } }],
      [
        'demandas_importar',
        { _obra_id: OC, _lote: { demandas: [{ tipo: 'TRO', numero: 'INV-2' }] } }
      ],
      ['demandas_importacao_desfazer', { _obra_id: OC, _importacao_id: dem.importacao }],
      [
        'demanda_item_atender',
        { _item_id: dem.itemAberto, _dados: { situacao: 'em_atendimento' } }
      ],
      ['demanda_foto_registrar', { _item_id: dem.itemAberto, _dados: { storage_key: chave } }],
      ['campo_demandas', { _obra_id: OC }]
    ]
    for (const [f, a] of fnsD) {
      const an = await novoCliente().rpc(f, a)
      const ou = await u.admB.c.rpc(f, a)
      const cl = await u.cli.c.rpc(f, a)
      check(
        `${f}: recusa quem não entrou, o adm de outra empresa e o cliente da obra`,
        !!an.error && !!ou.error && !!cl.error,
        `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'} / ${cl.error?.code ?? 'passou'}`
      )
    }
    const syncReg = [
      { app_uuid: crypto.randomUUID(), item_id: dem.itemAberto, situacao: 'em_atendimento' }
    ]
    const syncAnon = await novoCliente().rpc('campo_sync_demanda', { _registros: syncReg })
    const syncB = await u.admB.c.rpc('campo_sync_demanda', { _registros: syncReg })
    const syncCli = await u.cli.c.rpc('campo_sync_demanda', { _registros: syncReg })
    check(
      'campo_sync_demanda: sem login é recusado; o adm de outra empresa e o cliente da obra têm o registro rejeitado com o motivo',
      !!syncAnon.error &&
        syncB.data?.rejeitados?.length === 1 &&
        /Sem permissão/.test(syncB.data.rejeitados[0].motivo) &&
        syncCli.data?.rejeitados?.length === 1,
      `${syncAnon.error?.code ?? 'passou'} / ${JSON.stringify(syncB.data ?? syncB.error)} / ${JSON.stringify(syncCli.data ?? syncCli.error)}`
    )

    // apontador: atende e lê, não cadastra nem cancela; reabre só o que ele atendeu; vê a evidência no bucket
    const aptRecusas = {
      tipos: await u.apt.c.rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'APT' }] }),
      salvar: await u.apt.c.rpc('demanda_salvar', {
        _obra_id: OC,
        _dados: { tipo: 'TRO', numero: 'APT-1' }
      }),
      importar: await u.apt.c.rpc('demandas_importar', {
        _obra_id: OC,
        _lote: { demandas: [{ tipo: 'TRO', numero: 'APT-2' }] }
      }),
      cancelar: await u.apt.c.rpc('demanda_item_atender', {
        _item_id: dem.itemAberto,
        _dados: { situacao: 'cancelado' }
      }),
      reabrirAlheio: await u.apt.c.rpc('demanda_item_atender', {
        _item_id: dem.itemGod,
        _dados: { situacao: 'aberto' }
      }),
      evidencia: await u.apt.c.rpc('demanda_foto_registrar', {
        _item_id: dem.itemAberto,
        _dados: { storage_key: chave, papel: 'evidencia' }
      }),
      direto: await u.apt.c
        .from('demanda_item')
        .update({ situacao: 'atendido' })
        .eq('id', dem.itemAberto)
        .select('id')
    }
    const aptAtende = await u.apt.c.rpc('demanda_item_atender', {
      _item_id: dem.itemAberto,
      _dados: { situacao: 'em_atendimento', obs: 'A caminho' }
    })
    const aptLista = await u.apt.c.rpc('campo_demandas', { _obra_id: OC })
    const aptEvid = await u.apt.c.storage.from('acompanhamento-fotos').download(dem.evidencia)
    const bEvid = await u.admB.c.storage.from('acompanhamento-fotos').download(dem.evidencia)
    check(
      'apontador: não cadastra tipo, demanda nem importação, não cancela, não reabre o que outro atendeu nem anexa evidência, e não grava direto; atende pela função, recebe a lista do app e baixa a evidência',
      Object.values(aptRecusas)
        .slice(0, 6)
        .every((r) => !!r.error) &&
        (aptRecusas.direto.data ?? []).length === 0 &&
        /Só quem cadastra/.test(aptRecusas.cancelar.error?.message ?? '') &&
        /atendido por outro usuário/.test(aptRecusas.reabrirAlheio.error?.message ?? '') &&
        aptAtende.data?.situacao === 'em_atendimento' &&
        aptAtende.data?.atendido_por === apt.id &&
        aptLista.data?.itens?.length > 0 &&
        !aptEvid.error &&
        !!bEvid.error,
      JSON.stringify({
        recusas: Object.fromEntries(
          Object.entries(aptRecusas).map(([k, r]) => [
            k,
            r.error?.message?.slice(0, 40) ?? r.data?.length ?? 'passou'
          ])
        ),
        atende: aptAtende.data?.situacao ?? aptAtende.error?.message,
        lista: aptLista.data?.itens?.length,
        evid: aptEvid.error?.message ?? 'ok',
        b: bEvid.error?.message ?? 'baixou'
      })
    )

    // engenheiro da obra cadastra; as funções internas não são chamadas por ninguém de fora
    const engTipos = await u.eng.c.rpc('demanda_tipos_salvar', {
      _obra_id: OC,
      _tipos: [{ nome: 'TRO', prazo_horas: 24 }]
    })
    const internasD = [
      [
        'fn_demanda_gravar',
        { _obra_id: OC, _d: { tipo: 'TRO', numero: 'INT-1' }, _importacao_id: null }
      ],
      [
        'fn_demanda_foto_inserir',
        { _item_id: dem.itemAberto, _f: { storage_key: chave }, _papel: 'correcao' }
      ],
      ['fn_demanda_momento', { _v: '2026-11-11', _fim_do_dia: true }],
      ['fn_trecho_posicao_km', { _trecho_id: consv.trecho, _km: 190.5 }]
    ]
    const internasEngD = []
    for (const [f, a] of internasD)
      internasEngD.push((await u.eng.c.rpc(f, a)).error?.code ?? 'passou')
    const gravaCliD = await u.cli.c
      .from('demanda')
      .insert({ obra_id: OC, tipo_id: engTipos.data?.[0]?.id, numero: 'CLI-1' })
    const apagaBD = await u.admB.c.from('demanda').delete().eq('obra_id', OC).select('id')
    check(
      'demandas: o engenheiro da obra cadastra os tipos; as funções internas são recusadas até para ele; o cliente não grava e a outra empresa não apaga',
      Array.isArray(engTipos.data) &&
        engTipos.data.length >= 3 &&
        internasEngD.every((c) => c !== 'passou') &&
        !!gravaCliD.error &&
        (apagaBD.data ?? []).length === 0,
      `${engTipos.error?.message ?? engTipos.data?.length} / ${internasEngD.join(',')} / ${gravaCliD.error?.code ?? 'gravou'} / ${apagaBD.data?.length}`
    )
    await fn('revoke-obra-permissao', { obra_id: OC, user_id: apt.id })
  }

  // 0083: programação semanal. Quem lança na obra lê (o apontador também, e recebe a semana pelo app); o cliente da
  // obra, a outra empresa e quem não entrou, não. Só quem planeja grava, envia, reabre, copia e pede a sugestão.
  {
    const OP = prog.obra
    for (const p of [eng, cli, apt])
      await fn('grant-obra-permissao', { obra_id: OP, user_id: p.id })
    const tabelasP = [
      'programacao_semana',
      'programacao_item',
      'vw_programacao_item_execucao',
      'vw_programacao_semana_resumo'
    ]
    const leituraP = {}
    for (const t of tabelasP) {
      const le = async (c) => {
        const r = await c.from(t).select('obra_id').eq('obra_id', OP)
        return r.error ? `erro ${r.error.code}` : r.data.length
      }
      leituraP[t] = {
        eng: await le(u.eng.c),
        admA: await le(u.admA.c),
        apt: await le(u.apt.c),
        cli: await le(u.cli.c),
        admB: await le(u.admB.c),
        anon: await le(novoCliente())
      }
    }
    // as views juntam o cadastro e a produção, que o apontador não lê pela RLS: ele recebe a semana por campo_programacao
    check(
      'programação: semanas e itens são lidos por quem lança na obra (engenheiro, adm e apontador) e as views pela equipe do escritório; o cliente da obra, a outra empresa e quem não entrou não leem',
      tabelasP.every(
        (t) =>
          leituraP[t].eng > 0 &&
          leituraP[t].admA > 0 &&
          (t.startsWith('vw_') || leituraP[t].apt > 0) &&
          leituraP[t].cli === 0 &&
          leituraP[t].admB === 0 &&
          String(leituraP[t].anon).startsWith('erro')
      ),
      JSON.stringify(leituraP)
    )
    const fnsP = [
      ['programacao_salvar', { _obra_id: OP, _dados: { id: prog.semanaN, obs: 'Invasor' } }],
      ['programacao_enviar', { _semana_id: prog.semanaN }],
      ['programacao_reabrir', { _semana_id: prog.semana }],
      ['programacao_copiar', { _obra_id: OP, _de: prog.inicioN, _para: prog.inicioLivre }],
      ['programacao_sugerir', { _obra_id: OP, _inicio: prog.inicioN }],
      ['programacao_item_reabrir', { _item_id: prog.itemN }],
      ['programacao_item_prever', { _obra_id: OP, _item: {} }],
      ['campo_programacao', { _obra_id: OP }]
    ]
    for (const [f, a] of fnsP) {
      const an = await novoCliente().rpc(f, a)
      const ou = await u.admB.c.rpc(f, a)
      const cl = await u.cli.c.rpc(f, a)
      check(
        `${f}: recusa quem não entrou, o adm de outra empresa e o cliente da obra`,
        !!an.error && !!ou.error && !!cl.error,
        `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'} / ${cl.error?.code ?? 'passou'}`
      )
    }
    const aptP = {}
    for (const [f, a] of fnsP.slice(0, 6))
      aptP[f] = (await u.apt.c.rpc(f, a)).error?.code ?? 'passou'
    const aptDireto = await u.apt.c
      .from('programacao_item')
      .update({ obs: 'apontador' })
      .eq('id', prog.itemN)
      .select('id')
    const aptApp = await u.apt.c.rpc('campo_programacao', { _obra_id: OP })
    check(
      'programação: o apontador não grava, não envia, não reabre (a semana nem o trecho concluído), não copia nem pede sugestão, e não grava direto; recebe a semana atual e a próxima pelo app',
      Object.values(aptP).every((c) => c === '42501') &&
        (aptDireto.data ?? []).length === 0 &&
        aptApp.data?.semanas?.length === 2 &&
        aptApp.data.semanas[0].itens.length === 4,
      JSON.stringify({
        aptP,
        direto: aptDireto.data?.length ?? aptDireto.error?.code,
        app: aptApp.data?.semanas?.map((s) => s.itens.length) ?? aptApp.error?.message
      })
    )
    const engSalva = await u.eng.c.rpc('programacao_salvar', {
      _obra_id: OP,
      _dados: { id: prog.semanaN, obs: 'Programada pelo engenheiro' }
    })
    const engSug = await u.eng.c.rpc('programacao_sugerir', { _obra_id: OP, _inicio: prog.inicioN })
    const internasP = []
    for (const [f, a] of [
      ['fn_calendario_dias_trabalho', { _obra_id: OP, _de: prog.inicioN, _ate: prog.inicioN }],
      ['fn_programacao_segunda_msg', { _d: prog.inicioN }],
      ['fn_programacao_item_previsto', { _i: {} }]
    ])
      internasP.push((await u.eng.c.rpc(f, a)).error?.code ?? 'passou')
    const cliGrava = await u.cli.c
      .from('programacao_semana')
      .insert({ obra_id: OP, inicio: prog.inicioLivre })
    const bApaga = await u.admB.c.from('programacao_item').delete().eq('obra_id', OP).select('id')
    check(
      'programação: o engenheiro da obra grava e pede a sugestão; as funções internas são recusadas até para ele; o cliente não grava e a outra empresa não apaga',
      engSalva.data === prog.semanaN &&
        engSug.data?.sugestoes?.length > 0 &&
        internasP.every((c) => c !== 'passou') &&
        !!cliGrava.error &&
        (bApaga.data ?? []).length === 0,
      `${engSalva.error?.message ?? engSalva.data} / ${engSug.error?.message ?? engSug.data?.sugestoes?.length} / ${internasP.join(',')} / ${cliGrava.error?.code ?? 'gravou'} / ${bApaga.data?.length}`
    )
    for (const p of [eng, cli, apt])
      await fn('revoke-obra-permissao', { obra_id: OP, user_id: p.id })
  }

  // 0084: diário de obra. Quem lança na obra lê todos (o apontador também); o cliente da obra só os aprovados, com as
  // fotos deles; a outra empresa e quem não entrou, nada. Montar: a equipe interna; salvar, aprovar e reabrir: quem
  // planeja. O conector: quem planeja a obra (a conexão, god e adm).
  {
    const OD = rdo.obra
    for (const p of [eng, cli, apt])
      await fn('grant-obra-permissao', { obra_id: OD, user_id: p.id })
    const tabelasR = [
      'obra_diario',
      'obra_diario_foto',
      'vw_obra_diario',
      'vw_obra_diario_foto',
      'diario_obra_vinculo',
      'obra_diario_administracao'
    ]
    const leituraR = {}
    for (const t of tabelasR) {
      const le = async (c) => {
        const r = await c.from(t).select('obra_id').eq('obra_id', OD)
        return r.error ? `erro ${r.error.code}` : r.data.length
      }
      leituraR[t] = {
        eng: await le(u.eng.c),
        admA: await le(u.admA.c),
        apt: await le(u.apt.c),
        cli: await le(u.cli.c),
        admB: await le(u.admB.c),
        anon: await le(novoCliente())
      }
    }
    const cliDiarios = await u.cli.c
      .from('vw_obra_diario')
      .select('id, situacao, atividades_total')
      .eq('obra_id', OD)
    const cliFotos = await u.cli.c
      .from('vw_obra_diario_foto')
      .select('diario_id, storage_key')
      .eq('obra_id', OD)
    const cliArquivo = await u.cli.c.storage
      .from('acompanhamento-fotos')
      .download(cliFotos.data?.find((f) => f.storage_key)?.storage_key ?? 'x')
    check(
      'diário: quem lança na obra lê os dois diários; o cliente da obra lê só o aprovado, com as fotos e o arquivo; a outra empresa e quem não entrou não leem; o vínculo com o sistema de diário não é do cliente',
      leituraR.obra_diario.eng === 2 &&
        leituraR.obra_diario.admA === 2 &&
        leituraR.obra_diario.apt === 2 &&
        leituraR.obra_diario.cli === 1 &&
        leituraR.obra_diario_foto.eng === 2 &&
        leituraR.obra_diario_foto.cli === 2 &&
        leituraR.vw_obra_diario.cli === 1 &&
        leituraR.vw_obra_diario_foto.cli === 2 &&
        tabelasR.every(
          (t) => leituraR[t].admB === 0 && String(leituraR[t].anon).startsWith('erro')
        ) &&
        leituraR.diario_obra_vinculo.cli === 0 &&
        (cliDiarios.data ?? []).every(
          (d) => d.id === rdo.aprovado && d.situacao === 'aprovado' && d.atividades_total === 3
        ) &&
        !cliArquivo.error,
      JSON.stringify({
        leituraR,
        cli: cliDiarios.data,
        arquivo: cliArquivo.error?.message ?? 'baixou'
      })
    )
    const cliRetrato = await u.cli.c
      .from('vw_obra_diario')
      .select('retrato')
      .eq('id', rdo.aprovado)
      .maybeSingle()
    const cliContratos = await u.cli.c.from('obra_contrato').select('id').eq('obra_id', OD)
    const rtCli = cliRetrato.data?.retrato
    check(
      'diário: o cliente da obra lê o retrato do aprovado (contrato, demanda atendida e quem aprovou), o que ele não lê direto (os contratos e a montagem do dia)',
      rtCli?.contratos?.map((c) => c.numero).join() === '20' &&
        rtCli?.demandas?.length === 1 &&
        rtCli?.demandas?.[0]?.elemento === 'SARJETA' &&
        !!rtCli?.aprovado_por_nome &&
        !!rtCli?.obra?.empresa &&
        !cliContratos.error &&
        (cliContratos.data ?? []).length === 0,
      JSON.stringify({
        retrato: rtCli ?? cliRetrato.error?.message,
        contratos: cliContratos.data?.length ?? cliContratos.error?.message
      })
    )
    const fnsR = [
      ['diario_montar', { _obra_id: OD, _data: rdo.dia }],
      [
        'diario_salvar',
        { _obra_id: OD, _dados: { data: rdo.diaAnterior, ocorrencias: 'Invasor' } }
      ],
      ['diario_aprovar', { _diario_id: rdo.rascunho }],
      ['diario_reabrir', { _diario_id: rdo.aprovado }],
      ['diario_administracao_salvar', { _obra_id: OD, _itens: [{ descricao: 'Invasor' }] }]
    ]
    for (const [f, a] of fnsR) {
      const an = await novoCliente().rpc(f, a)
      const ou = await u.admB.c.rpc(f, a)
      const cl = await u.cli.c.rpc(f, a)
      const ap = await u.apt.c.rpc(f, a)
      check(
        `${f}: recusa quem não entrou, o adm de outra empresa, o cliente e o apontador da obra`,
        !!an.error && !!ou.error && !!cl.error && ap.error?.code === '42501',
        `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'} / ${cl.error?.code ?? 'passou'} / ${ap.error?.code ?? 'passou'}`
      )
    }
    const engMonta = await u.eng.c.rpc('diario_montar', { _obra_id: OD, _data: rdo.dia })
    const engSalva = await u.eng.c.rpc('diario_salvar', {
      _obra_id: OD,
      _dados: { data: rdo.diaAnterior, ocorrencias: 'Revisado pelo engenheiro' }
    })
    const internasR = []
    for (const [f, a] of [
      ['fn_diario_numero', { _v: 1, _onde: 'x' }],
      ['fn_diario_num_texto', { _n: 1.5 }],
      ['fn_diario_hora_local', { _txt: '2026-11-25T08:10:00-03:00' }],
      ['fn_diario_demandas', { _obra_id: OD, _data: rdo.dia }],
      [
        'fn_diario_retrato',
        {
          _obra_id: OD,
          _data: rdo.dia,
          _atividades: [],
          _aprovado_em: new Date().toISOString(),
          _aprovado_por: null
        }
      ]
    ])
      internasR.push((await u.eng.c.rpc(f, a)).error?.code ?? 'passou')
    const cliGrava = await u.cli.c.from('obra_diario').insert({ obra_id: OD, data: '2026-01-05' })
    const aptGrava = await u.apt.c
      .from('obra_diario')
      .update({ ocorrencias: 'apontador' })
      .eq('id', rdo.rascunho)
      .select('id')
    const bApaga = await u.admB.c.from('obra_diario').delete().eq('obra_id', OD).select('id')
    const engVinculo = await u.eng.c
      .from('diario_obra_vinculo')
      .insert({ obra_id: OD, integracao_id: crypto.randomUUID(), externo_obra_id: 'x' })
    check(
      'diário: o engenheiro da obra monta e salva; as funções internas são recusadas até para ele; o cliente e o apontador não gravam, a outra empresa não apaga e ninguém grava o vínculo direto',
      engMonta.data?.lancamentos === 5 &&
        engSalva.data === rdo.rascunho &&
        internasR.every((c) => c !== 'passou') &&
        !!cliGrava.error &&
        (aptGrava.data ?? []).length === 0 &&
        (bApaga.data ?? []).length === 0 &&
        !!engVinculo.error,
      `${engMonta.error?.message ?? engMonta.data?.lancamentos} / ${engSalva.error?.message ?? 'salvou'} / ${internasR.join(',')} / ${cliGrava.error?.code ?? 'gravou'} / ${aptGrava.data?.length} / ${bApaga.data?.length} / ${engVinculo.error?.code ?? 'gravou'}`
    )
    if (rdo.conectado) {
      const comoR = {
        cliObras: await fnComo(u.cli.token, 'diario-obra', { acao: 'obras', obra_id: OD }),
        aptEnviar: await fnComo(u.apt.token, 'diario-obra', {
          acao: 'enviar',
          diario_id: rdo.aprovado
        }),
        bObras: await fnComo(u.admB.token, 'diario-obra', { acao: 'obras', obra_id: OD }),
        bStatus: await fnComo(u.admB.token, 'diario-obra', { acao: 'status', obra_id: OD }),
        cliPrevia: await fnComo(u.cli.token, 'diario-obra', {
          acao: 'previa',
          obra_id: OD,
          diario_id: rdo.aprovado
        }),
        aptPrevia: await fnComo(u.apt.token, 'diario-obra', {
          acao: 'previa',
          obra_id: OD,
          diario_id: rdo.aprovado
        }),
        bPrevia: await fnComo(u.admB.token, 'diario-obra', {
          acao: 'previa',
          diario_id: rdo.aprovado
        }),
        engConecta: await fnComo(u.eng.token, 'diario-obra', {
          acao: 'conectar',
          empresa_id: empresa.id,
          email: 'eng@teste.local',
          senha: 'x'
        }),
        engStatus: await fnComo(u.eng.token, 'diario-obra', { acao: 'status', obra_id: OD }),
        engRelatorios: await fnComo(u.eng.token, 'diario-obra', {
          acao: 'relatorios',
          obra_id: OD,
          limite: 1
        }),
        engPrevia: await fnComo(u.eng.token, 'diario-obra', {
          acao: 'previa',
          obra_id: OD,
          diario_id: rdo.aprovado
        })
      }
      check(
        'diario-obra: o cliente, o apontador e a outra empresa são recusados (também na prévia); o engenheiro da obra vê o status, os relatórios de lá e a prévia, mas não conecta',
        comoR.cliObras.status === 403 &&
          comoR.aptEnviar.status === 403 &&
          comoR.bObras.status === 403 &&
          comoR.bStatus.status === 403 &&
          comoR.engConecta.status === 403 &&
          comoR.cliPrevia.status === 403 &&
          comoR.aptPrevia.status === 403 &&
          comoR.bPrevia.status === 403 &&
          comoR.engStatus.status === 200 &&
          comoR.engStatus.j?.vinculo?.externo_obra_id === 'obra-100' &&
          comoR.engRelatorios.status === 200 &&
          comoR.engRelatorios.j?.relatorios?.length === 1 &&
          comoR.engPrevia.status === 200 &&
          comoR.engPrevia.j?.relatorio?.atividades?.length === 4,
        JSON.stringify(Object.fromEntries(Object.entries(comoR).map(([k, r]) => [k, r.status])))
      )
      const desv = await fn('diario-obra', { acao: 'desvincular', obra_id: OD })
      const [vincDesl] = await q('diario_obra_vinculo', (t) => t.select('ativo').eq('obra_id', OD))
      const relSemVinculo = await fnComo(token, 'diario-obra', { acao: 'relatorios', obra_id: OD })
      const desc = await fn('diario-obra', { acao: 'desconectar', empresa_id: empresa.id })
      const semInteg = await q('integracao', (t) =>
        t.select('id').eq('empresa_id', empresa.id).eq('tipo', 'diario_obra')
      )
      const semVinc = await q('diario_obra_vinculo', (t) => t.select('obra_id').eq('obra_id', OD))
      check(
        'diario-obra: desvincular desliga a obra (as ações da obra pedem o vínculo); desconectar apaga a senha e os vínculos',
        desv.vinculada === false &&
          vincDesl?.ativo === false &&
          relSemVinculo.status === 400 &&
          /ainda não está ligada/.test(relSemVinculo.j?.error ?? '') &&
          desc.conectada === false &&
          semInteg.length === 0 &&
          semVinc.length === 0,
        `${JSON.stringify(desv)} / ${relSemVinculo.status} / ${semInteg.length} / ${semVinc.length}`
      )
    }
    await sb
      .from('empresa_capacidade')
      .delete()
      .eq('empresa_id', empresa.id)
      .eq('chave', 'diario_obra')
    await apiDiario?.fechar()
    for (const p of [eng, cli, apt])
      await fn('revoke-obra-permissao', { obra_id: OD, user_id: p.id })
  }

  // 0085: mapa da rodovia. Memória e mapa: quem lança na obra (o apontador também). A outra empresa e quem não
  // entrou, nada. Gravação da memória por quem planeja.
  {
    const OM = med.obra
    for (const p of [eng, cli, apt])
      await fn('grant-obra-permissao', { obra_id: OM, user_id: p.id })
    const le = async (c) => {
      const r = await c.from('obra_trecho_memoria').select('obra_id').eq('obra_id', OM)
      return r.error ? `erro ${r.error.code}` : r.data.length
    }
    const leituraM = {
      eng: await le(u.eng.c),
      admA: await le(u.admA.c),
      apt: await le(u.apt.c),
      cli: await le(u.cli.c),
      admB: await le(u.admB.c),
      anon: await le(novoCliente())
    }
    check(
      'mapa da rodovia: a memória é lida por quem lança (o apontador também), não pelo cliente; a outra empresa e quem não entrou não leem',
      leituraM.admB === 0 &&
        String(leituraM.anon).startsWith('erro') &&
        leituraM.eng > 0 &&
        leituraM.admA > 0 &&
        leituraM.apt > 0 &&
        leituraM.cli === 0,
      JSON.stringify(leituraM)
    )
    const fnsM = [
      ['trecho_memoria_salvar', { _trecho_id: med.trecho, _linhas: [], _substituir: false }],
      ['conserva_mapa', { _obra_id: OM, _trecho_id: med.trecho, _filtro: {} }]
    ]
    for (const [f, a] of fnsM) {
      const an = await novoCliente().rpc(f, a)
      const ou = await u.admB.c.rpc(f, a)
      const cl = await u.cli.c.rpc(f, a)
      check(
        `${f}: recusa quem não entrou, o adm de outra empresa e o cliente da obra`,
        !!an.error && !!ou.error && !!cl.error,
        `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'} / ${cl.error?.code ?? 'passou'}`
      )
    }
    const aptMem = (await u.apt.c.rpc('trecho_memoria_salvar', fnsM[0][1])).error?.code ?? 'passou'
    const aptMapa = await u.apt.c.rpc('conserva_mapa', {
      _obra_id: OM,
      _trecho_id: med.trecho,
      _filtro: { ate: '2026-11-30' }
    })
    check(
      'mapa da rodovia: o apontador vê o mapa (com as faixas e os lançamentos), mas não grava a memória',
      aptMem === '42501' &&
        aptMapa.data?.faixas?.length === 10 &&
        aptMapa.data?.totais?.lancamentos > 0,
      JSON.stringify({ aptMem, mapa: aptMapa.error?.message ?? aptMapa.data?.faixas?.length })
    )
    const engMem = await u.eng.c.rpc('trecho_memoria_salvar', {
      _trecho_id: med.trecho,
      _linhas: [],
      _substituir: false
    })
    const internaData =
      (await u.eng.c.rpc('fn_data_texto', { _txt: '2026-11-01', _campo: 'x' })).error?.code ??
      'passou'
    const bApaga = await u.admB.c
      .from('obra_trecho_memoria')
      .delete()
      .eq('obra_id', OM)
      .select('id')
    check(
      'mapa da rodovia: o engenheiro da obra grava a memória; a função interna é recusada até para ele; a outra empresa não apaga',
      engMem.data === 0 && internaData !== 'passou' && (bApaga.data ?? []).length === 0,
      `${engMem.error?.message ?? engMem.data} / ${internaData} / ${bApaga.data?.length}`
    )
    for (const p of [eng, cli, apt])
      await fn('revoke-obra-permissao', { obra_id: OM, user_id: p.id })
  }

  // 0103: organograma da conserva. Fiscais e recursos do tipo são lidos pela equipe da obra; as funções recusam quem
  // não entrou, a outra empresa, o cliente e o apontador; o engenheiro da obra monta; o login não pode ser de cliente.
  {
    const OM = med.obra
    for (const p of [eng, cli, apt])
      await fn('grant-obra-permissao', { obra_id: OM, user_id: p.id })
    const le = async (c, tabela) => {
      const r = await c.from(tabela).select('obra_id').eq('obra_id', OM)
      return r.error ? `erro ${r.error.code}` : r.data.length
    }
    const leituraO = {}
    for (const tb of ['equipe_fiscal', 'obra_frente_recurso'])
      leituraO[tb] = {
        eng: await le(u.eng.c, tb),
        admB: await le(u.admB.c, tb),
        anon: await le(novoCliente(), tb)
      }
    check(
      'organograma: fiscais e recursos do tipo são lidos pela equipe da obra; a outra empresa e quem não entrou não leem',
      Object.values(leituraO).every(
        (l) => l.eng > 0 && l.admB === 0 && String(l.anon).startsWith('erro')
      ),
      JSON.stringify(leituraO)
    )
    const fnsO = [
      ['conserva_equipe_salvar', { _obra_id: OM, _equipe: { nome: 'Equipe indevida' } }],
      ['conserva_tipo_salvar', { _obra_id: OM, _tipo: { nome: 'Tipo indevido' } }],
      ['conserva_frente_recursos_salvar', { _frente_id: med.tipo, _recursos: [] }]
    ]
    for (const [f, a] of fnsO) {
      const rs = [
        await novoCliente().rpc(f, a),
        await u.admB.c.rpc(f, a),
        await u.cli.c.rpc(f, a),
        await u.apt.c.rpc(f, a)
      ]
      check(
        `${f}: recusa quem não entrou, o adm de outra empresa, o cliente e o apontador da obra`,
        rs.every((r) => !!r.error),
        rs.map((r) => r.error?.code ?? 'passou').join(' / ')
      )
    }
    const internaLogin =
      (
        await u.eng.c.rpc('fn_login_da_obra', {
          _obra_id: OM,
          _user_id: eng.id,
          _tabela: 'equipe',
          _id: null
        })
      ).error?.code ?? 'passou'
    const engCliente = await u.eng.c.rpc('conserva_equipe_salvar', {
      _obra_id: OM,
      _equipe: { nome: 'Equipe do engenheiro', user_id: cli.id }
    })
    const engEquipe = await u.eng.c.rpc('conserva_equipe_salvar', {
      _obra_id: OM,
      _equipe: { nome: 'Equipe do engenheiro', user_id: apt.id }
    })
    const bApagaFiscal = await u.admB.c
      .from('equipe_fiscal')
      .delete()
      .eq('obra_id', OM)
      .select('id')
    check(
      'organograma: o engenheiro da obra cria a equipe com o login do apontador; o login do cliente é recusado; a função do login é interna; a outra empresa não apaga fiscais',
      internaLogin !== 'passou' &&
        /usuário ativo da empresa/.test(engCliente.error?.message ?? '') &&
        !!engEquipe.data &&
        (bApagaFiscal.data ?? []).length === 0,
      `${internaLogin} / ${engCliente.error?.message ?? 'passou'} / ${engEquipe.error?.message ?? engEquipe.data} / ${bApagaFiscal.data?.length}`
    )
    if (engEquipe.data) await q('equipe', (t) => t.delete().eq('id', engEquipe.data).select('id'))
    for (const p of [eng, cli, apt])
      await fn('revoke-obra-permissao', { obra_id: OM, user_id: p.id })
  }

  // 0104: o app distribui o trabalho pelo organograma. O login da equipe vê e lança só pela equipe dele; o do
  // encarregado, pelas equipes dele; quem não é login de equipe nem de encarregado vê tudo. O login dá a obra ao apontador.
  {
    const OM = med.obra
    const [rm] = await q('equipe', (t) =>
      t.select('id, encarregado_id, frente_id').eq('obra_id', OM).eq('nome', 'ROÇADA MECANIZADA 01')
    )
    const [cq] = await q('equipe', (t) =>
      t.select('id, encarregado_id, frente_id').eq('obra_id', OM).eq('nome', 'CAPINA QUIMICA 01')
    )
    const [eqRm] = await q('obra_equipamento', (t) =>
      t.select('id').eq('obra_id', OM).eq('equipe_id', rm.id).limit(1)
    )
    const [dt] = await q('obra_demanda_tipo', (t) =>
      t.insert({ obra_id: OM, nome: `TRO-${STAMP}` }).select('id')
    )
    const [dem] = await q('demanda', (t) =>
      t.insert({ obra_id: OM, tipo_id: dt.id, numero: `ORG-${STAMP}` }).select('id')
    )
    // o item atribuído a uma equipe leva um serviço do pacote do tipo dela (0110)
    const [pacCq] = await q('obra_frente_servico', (t) =>
      t.select('item_orcamentario_id').eq('frente_id', cq.frente_id).limit(1)
    )
    const [itRm, itCq] = await q('demanda_item', (t) =>
      t
        .insert([
          {
            demanda_id: dem.id,
            obra_id: OM,
            ordem: 1,
            equipe_id: rm.id,
            item_orcamentario_id: med.sMec
          },
          {
            demanda_id: dem.id,
            obra_id: OM,
            ordem: 2,
            equipe_id: cq.id,
            item_orcamentario_id: pacCq.item_orcamentario_id
          }
        ])
        .select('id, ordem')
        .order('ordem')
    )
    const seg = new Date()
    seg.setDate(seg.getDate() - ((seg.getDay() + 6) % 7))
    const [sem] = await q('programacao_semana', (t) =>
      t.select('id').eq('obra_id', OM).eq('inicio', iso(seg))
    )
    const semId =
      sem?.id ??
      (
        await q('programacao_semana', (t) =>
          t.insert({ obra_id: OM, inicio: iso(seg) }).select('id')
        )
      )[0].id
    const pis = await q('programacao_item', (t) =>
      t
        .insert([
          {
            semana_id: semId,
            obra_id: OM,
            frente_id: rm.frente_id,
            equipamento_id: eqRm.id,
            item_orcamentario_id: med.sMec,
            trecho_id: med.trecho,
            lados: ['LD'],
            posicao_inicio_m: 0,
            posicao_fim_m: 1000,
            obs: `org-${STAMP}`
          },
          {
            semana_id: semId,
            obra_id: OM,
            frente_id: cq.frente_id,
            equipe_id: cq.id,
            item_orcamentario_id: pacCq.item_orcamentario_id,
            trecho_id: med.trecho,
            lados: ['LD'],
            posicao_inicio_m: 0,
            posicao_fim_m: 1000,
            obs: `org-${STAMP}`
          }
        ])
        .select('id')
    )
    const itensDaSemana = (cp) =>
      (cp.data?.semanas ?? []).flatMap((s) => s.itens).filter((i) => i.obs === `org-${STAMP}`)

    // o apontador ficou sem a obra no bloco anterior
    await q('equipe', (t) => t.update({ user_id: apt.id }).eq('id', rm.id).select('id'))
    const acesso = await q('obra_permissoes', (t) =>
      t.select('id').eq('obra_id', OM).eq('user_id', apt.id)
    )
    const catE = (await u.apt.c.rpc('campo_catalogo', { _obra_id: OM })).data
    const demE = (await u.apt.c.rpc('campo_demandas', { _obra_id: OM })).data
    const progE = itensDaSemana(await u.apt.c.rpc('campo_programacao', { _obra_id: OM }))
    const catGod = (await sb.rpc('campo_catalogo', { _obra_id: OM })).data
    check(
      'app pelo organograma: o login da equipe ganha a obra e vê só a equipe (com tipo, contrato e fiscais), o equipamento, o tipo, as demandas e a programação dela; quem não é login vê tudo',
      acesso.length === 1 &&
        catE?.login?.tipo === 'equipe' &&
        catE.obra.organograma === true &&
        catE.equipes.length === 1 &&
        catE.equipes[0].id === rm.id &&
        catE.equipes[0].frente_id === rm.frente_id &&
        !!catE.equipes[0].contrato?.numero &&
        catE.equipes[0].fiscais.length >= 1 &&
        catE.equipamentos.length >= 1 &&
        catE.equipamentos.every((e) => e.equipe_id === rm.id) &&
        catE.frentes.length === 1 &&
        catE.frentes[0].id === rm.frente_id &&
        catE.encarregados.length === 1 &&
        catE.encarregados[0].id === rm.encarregado_id &&
        demE?.itens?.length === 1 &&
        demE.itens[0].id === itRm.id &&
        progE.length === 1 &&
        progE[0].equipamento_id === eqRm.id &&
        catGod?.login?.tipo === null &&
        catGod.equipes.length > 1,
      JSON.stringify({
        acesso: acesso.length,
        login: catE?.login,
        eq: catE?.equipes?.map((e) => e.id === rm.id),
        fr: catE?.frentes?.length,
        dem: demE?.itens?.length,
        prog: progE.length,
        god: catGod?.equipes?.length
      })
    )

    // 0116: a fila das equipes. Quem planeja a obra dá a ordem das tarefas de cada equipe (equipe_tarefas_ordenar, a
    // lista inteira de uma vez); o app recebe a posição em campo_demandas e campo_programacao. Item de outra equipe é
    // recusado; a tabela é só leitura; lista vazia volta à ordem do prazo.
    {
      const ordenar = (c, equipe, tarefas) =>
        c.rpc('equipe_tarefas_ordenar', { _obra_id: OM, _equipe_id: equipe, _tarefas: tarefas })
      const msg = (r) => r.error?.message ?? 'passou'
      const okRm = await ordenar(u.admA.c, rm.id, [{ tipo: 'demanda', id: itRm.id }])
      const okCq = await ordenar(u.admA.c, cq.id, [
        { tipo: 'programacao', id: pis[1].id },
        { tipo: 'demanda', id: itCq.id }
      ])
      const errada = await ordenar(u.admA.c, rm.id, [{ tipo: 'demanda', id: itCq.id }])
      const tipoRuim = await ordenar(u.admA.c, rm.id, [{ tipo: 'outro', id: itRm.id }])
      const semEquipe = await ordenar(u.admA.c, crypto.randomUUID(), [])
      const recusas = [
        await ordenar(u.apt.c, rm.id, []),
        await ordenar(u.cli.c, rm.id, []),
        await ordenar(u.admB.c, rm.id, []),
        await ordenar(novoCliente(), rm.id, [])
      ]
      const direto = await u.admA.c
        .from('equipe_tarefa_prioridade')
        .insert({ obra_id: OM, equipe_id: rm.id, demanda_item_id: itRm.id, posicao: 9 })
        .select('id')
      const lidas = await u.admA.c
        .from('equipe_tarefa_prioridade')
        .select('equipe_id, demanda_item_id, programacao_item_id, posicao')
        .eq('obra_id', OM)
      const lidasB = await u.admB.c.from('equipe_tarefa_prioridade').select('id').eq('obra_id', OM)
      const demF = (await u.apt.c.rpc('campo_demandas', { _obra_id: OM })).data
      const progF = itensDaSemana(await u.admA.c.rpc('campo_programacao', { _obra_id: OM }))
      const prioDem = demF?.itens?.find((i) => i.id === itRm.id)?.prioridade
      const prioProg = progF.find((i) => i.id === pis[1].id)?.prioridade
      const limpa = await ordenar(u.admA.c, cq.id, [])
      const depois = await q('equipe_tarefa_prioridade', (t) =>
        t.select('id').eq('equipe_id', cq.id)
      )
      check(
        'fila das equipes: quem planeja dá a ordem de cada equipe e o app recebe a posição; item de outra equipe, tipo inválido e equipe de fora são recusados; a conta de campo, o cliente, outra empresa e sem login não ordenam; a tabela é só leitura; lista vazia volta ao prazo',
        okRm.data === 1 &&
          okCq.data === 2 &&
          /não é mais desta equipe/.test(msg(errada)) &&
          msg(tipoRuim) !== 'passou' &&
          msg(semEquipe) !== 'passou' &&
          recusas.every((r) => !!r.error) &&
          !!direto.error &&
          (lidas.data ?? []).length === 3 &&
          (lidasB.data ?? []).length === 0 &&
          prioDem === 1 &&
          prioProg === 1 &&
          limpa.data === 0 &&
          depois.length === 0,
        JSON.stringify({
          okRm: okRm.data ?? msg(okRm),
          okCq: okCq.data ?? msg(okCq),
          errada: msg(errada),
          tipoRuim: msg(tipoRuim),
          semEquipe: msg(semEquipe),
          recusas: recusas.map(msg),
          direto: direto.error?.code ?? 'gravou',
          lidas: lidas.data?.length,
          lidasB: lidasB.data?.length,
          prioDem,
          prioProg,
          limpa: limpa.data ?? msg(limpa),
          depois: depois.length
        })
      )
      await q('equipe_tarefa_prioridade', (t) => t.delete().eq('obra_id', OM).select('id'))
    }

    const regApp = (medida) => ({
      app_uuid: crypto.randomUUID(),
      obra_id: OM,
      data: iso(ontem),
      item_orcamentario_id: med.sMec,
      trecho_id: med.trecho,
      posicao_inicio_m: 9500,
      posicao_fim_m: 9700,
      medida: { lado: 'LD', largura_m: 4, ...medida }
    })
    const okReg = regApp({ equipamento_id: eqRm.id })
    const syncE = (await u.apt.c.rpc('campo_sync_producao', { _registros: [okReg] })).data
    const syncOutra = (
      await u.apt.c.rpc('campo_sync_producao', {
        _registros: [
          { ...regApp({ frente_id: rm.frente_id, equipamento_id: eqRm.id }), equipe_id: cq.id }
        ]
      })
    ).data
    const [pE] = await q('acompanhamento_producao', (t) =>
      t.select('id, equipe_id').eq('app_uuid', okReg.app_uuid)
    )
    const atOutra = (
      await u.apt.c.rpc('campo_sync_demanda', {
        _registros: [
          { app_uuid: crypto.randomUUID(), item_id: itCq.id, situacao: 'em_atendimento' }
        ]
      })
    ).data
    const atPropria = (
      await u.apt.c.rpc('campo_sync_demanda', {
        _registros: [
          { app_uuid: crypto.randomUUID(), item_id: itRm.id, situacao: 'em_atendimento' }
        ]
      })
    ).data
    check(
      'app pelo organograma: o login da equipe lança sem dizer a equipe (vem a dele) e não lança nem atende demanda de outra equipe',
      syncE?.aceitos?.length >= 1 &&
        pE?.equipe_id === rm.id &&
        /não é das suas equipes/.test(syncOutra?.rejeitados?.[0]?.motivo ?? '') &&
        /outra equipe/.test(atOutra?.rejeitados?.[0]?.motivo ?? '') &&
        atPropria?.aceitos?.length === 1,
      JSON.stringify({
        syncE,
        pE,
        outra: syncOutra?.rejeitados?.[0]?.motivo ?? syncOutra,
        atOutra: atOutra?.rejeitados?.[0]?.motivo ?? atOutra,
        atPropria
      })
    )
    if (pE) await q('acompanhamento_producao', (t) => t.delete().eq('id', pE.id).select('id'))

    // o encarregado: as equipes dele (duas, por um momento)
    await q('equipe', (t) => t.update({ user_id: null }).eq('id', rm.id).select('id'))
    await q('equipe', (t) =>
      t.update({ encarregado_id: rm.encarregado_id }).eq('id', cq.id).select('id')
    )
    await q('encarregado', (t) =>
      t.update({ user_id: apt.id }).eq('id', rm.encarregado_id).select('id')
    )
    const catN = (await u.apt.c.rpc('campo_catalogo', { _obra_id: OM })).data
    const demN = (await u.apt.c.rpc('campo_demandas', { _obra_id: OM })).data
    const progN = itensDaSemana(await u.apt.c.rpc('campo_programacao', { _obra_id: OM }))
    check(
      'app pelo organograma: o login do encarregado vê as equipes dele, as demandas e a programação delas',
      catN?.login?.tipo === 'encarregado' &&
        catN.equipes.length === 2 &&
        catN.equipes.every((e) => [rm.id, cq.id].includes(e.id)) &&
        catN.encarregados.length === 1 &&
        demN?.itens?.length === 2 &&
        progN.length === 2,
      JSON.stringify({
        login: catN?.login,
        eq: catN?.equipes?.length,
        dem: demN?.itens?.length,
        prog: progN.length
      })
    )
    await q('encarregado', (t) =>
      t.update({ user_id: null }).eq('id', rm.encarregado_id).select('id')
    )
    await q('equipe', (t) =>
      t.update({ encarregado_id: cq.encarregado_id }).eq('id', cq.id).select('id')
    )

    // 0105: rotinas pela equipe. O tipo da equipe vira a frente da demanda e da programação; no organograma a equipe
    // basta (mesmo no tipo que lança por equipamento); "Trazer o que faltou" absorve o trecho sem lançamento da semana
    // anterior, por lado, sem repetir
    const [itTipo] = await q('demanda_item', (t) =>
      t
        .insert({
          demanda_id: dem.id,
          obra_id: OM,
          ordem: 3,
          equipe_id: cq.id,
          item_orcamentario_id: pacCq.item_orcamentario_id
        })
        .select('frente_id')
    )
    const salvaEq = await sb.rpc('programacao_salvar', {
      _obra_id: OM,
      _dados: {
        inicio: iso(seg).split('-').reverse().join('/'),
        itens: [
          {
            equipe_id: rm.id,
            item_orcamentario_id: med.sMec,
            trecho_id: med.trecho,
            lados: ['LD'],
            posicao_inicio_m: 2000,
            posicao_fim_m: 2500,
            obs: `org-${STAMP}`
          }
        ]
      }
    })
    const [piEq] = await q('programacao_item', (t) =>
      t
        .select('id, frente_id, equipe_id, equipamento_id')
        .eq('semana_id', semId)
        .eq('posicao_inicio_m', 2000)
    )
    const segAnt = new Date(seg)
    segAnt.setDate(segAnt.getDate() - 7)
    const [semAnt] = await q('programacao_semana', (t) =>
      t.insert({ obra_id: OM, inicio: iso(segAnt) }).select('id')
    )
    const [piAnt] = await q('programacao_item', (t) =>
      t
        .insert({
          semana_id: semAnt.id,
          obra_id: OM,
          equipe_id: cq.id,
          item_orcamentario_id: pacCq.item_orcamentario_id,
          trecho_id: med.trecho,
          lados: ['LD', 'LE'],
          posicao_inicio_m: 0,
          posicao_fim_m: 1000,
          obs: `ant-${STAMP}`
        })
        .select('id, frente_id')
    )
    const [svCq] = await q('obra_frente_servico', (t) =>
      t.select('item_orcamentario_id').eq('frente_id', cq.frente_id).limit(1)
    )
    const diaAnt = new Date(segAnt)
    diaAnt.setDate(diaAnt.getDate() + 1)
    const [pAnt] = await q('acompanhamento_producao', (t) =>
      t
        .insert({
          obra_id: OM,
          data: iso(diaAnt),
          item_orcamentario_id: svCq.item_orcamentario_id,
          quantidade: 0.3,
          equipe_id: cq.id,
          trecho_id: med.trecho,
          lado: 'LD',
          posicao_inicio_m: 200,
          posicao_fim_m: 500
        })
        .select('id')
    )
    const previa = await rpc('programacao_absorver', {
      _obra_id: OM,
      _inicio: iso(seg),
      _simular: true
    })
    const absorveu = await rpc('programacao_absorver', { _obra_id: OM, _inicio: iso(seg) })
    const previaDepois = await rpc('programacao_absorver', {
      _obra_id: OM,
      _inicio: iso(seg),
      _simular: true
    })
    const trazidos = await q('programacao_item', (t) =>
      t
        .select(
          'lados, posicao_inicio_m, posicao_fim_m, equipe_id, frente_id, item_orcamentario_id, quantidade_prevista, quantidade_manual'
        )
        .eq('absorvido_de', piAnt.id)
        .order('posicao_inicio_m')
        .order('lados')
    )
    const deNovo = await rpc('programacao_absorver', { _obra_id: OM, _inicio: iso(seg) })
    const absorverB = await u.admB.c.rpc('programacao_absorver', {
      _obra_id: OM,
      _inicio: iso(seg)
    })
    const lacunas = trazidos
      .map((x) => `${x.lados.join('+')}:${Number(x.posicao_inicio_m)}-${Number(x.posicao_fim_m)}`)
      .join(' ')
    // a anterior avançou depois de trazer: o LE foi feito e sai; depois de editar o que veio, ele fica como está
    const [pAnt2] = await q('acompanhamento_producao', (t) =>
      t
        .insert({
          obra_id: OM,
          data: iso(diaAnt),
          item_orcamentario_id: svCq.item_orcamentario_id,
          quantidade: 1,
          equipe_id: cq.id,
          trecho_id: med.trecho,
          lado: 'LE',
          posicao_inicio_m: 0,
          posicao_fim_m: 1000
        })
        .select('id')
    )
    const refez = await rpc('programacao_absorver', { _obra_id: OM, _inicio: iso(seg) })
    const faixas = async () =>
      (
        await q('programacao_item', (t) =>
          t
            .select('lados, posicao_inicio_m, posicao_fim_m')
            .eq('absorvido_de', piAnt.id)
            .order('posicao_inicio_m')
        )
      )
        .map((x) => `${x.lados.join('+')}:${Number(x.posicao_inicio_m)}-${Number(x.posicao_fim_m)}`)
        .join(' ')
    const lacunasDepois = await faixas()
    await q('programacao_item', (t) =>
      t
        .update({ obs: `editado-${STAMP}` })
        .eq('absorvido_de', piAnt.id)
        .eq('posicao_inicio_m', 0)
        .select('id')
    )
    const [pAnt3] = await q('acompanhamento_producao', (t) =>
      t
        .insert({
          obra_id: OM,
          data: iso(diaAnt),
          item_orcamentario_id: svCq.item_orcamentario_id,
          quantidade: 0.5,
          equipe_id: cq.id,
          trecho_id: med.trecho,
          lado: 'LD',
          posicao_inicio_m: 500,
          posicao_fim_m: 1000
        })
        .select('id')
    )
    const refezEditado = await rpc('programacao_absorver', { _obra_id: OM, _inicio: iso(seg) })
    const lacunasEditado = await faixas()
    check(
      'rotinas pela equipe: trazer de novo refaz o que veio com o executado de agora (o feito depois sai) e não mexe no que foi editado',
      refez === -1 &&
        lacunasDepois === 'LD:0-200 LD:500-1000' &&
        refezEditado === 0 &&
        lacunasEditado === lacunasDepois,
      JSON.stringify({ refez, lacunasDepois, refezEditado, lacunasEditado })
    )
    await q('acompanhamento_producao', (t) => t.delete().eq('id', pAnt3.id).select('id'))
    await q('acompanhamento_producao', (t) => t.delete().eq('id', pAnt2.id).select('id'))
    check(
      'rotinas pela equipe: o tipo da equipe vira a frente da demanda e da programação; a programação aceita só a equipe; trazer o que faltou absorve o trecho sem lançamento por lado, sem repetir, a prévia conta o mesmo e a outra empresa não traz',
      itTipo?.frente_id === cq.frente_id &&
        !salvaEq.error &&
        piEq?.frente_id === rm.frente_id &&
        piEq?.equipe_id === rm.id &&
        piEq?.equipamento_id === null &&
        piAnt?.frente_id === cq.frente_id &&
        absorveu === 3 &&
        lacunas === 'LD:0-200 LE:0-1000 LD:500-1000' &&
        trazidos.every((x) => x.equipe_id === cq.id && x.frente_id === cq.frente_id) &&
        deNovo === 0 &&
        !!absorverB.error &&
        previa === 3 &&
        previaDepois === 0 &&
        // 0114: o que veio leva o serviço, e a quantidade prevista é a do trecho que faltou (km × lados)
        trazidos.every(
          (x) =>
            x.item_orcamentario_id === pacCq.item_orcamentario_id && x.quantidade_manual === false
        ) &&
        trazidos.map((x) => Number(x.quantidade_prevista)).join() === '0.2,1,0.5',
      JSON.stringify({
        itTipo,
        salva: salvaEq.error?.message,
        piEq,
        previa,
        absorveu,
        previaDepois,
        lacunas,
        deNovo,
        b: absorverB.error?.code,
        qtd: trazidos.map((x) => x.quantidade_prevista)
      })
    )
    // 0114: programação com serviço e quantidade. O item leva um serviço do pacote do tipo da equipe; a quantidade
    // prevista sai da extensão × lados (m, km) ou das quantidades do local (m², ha); o avanço é pela quantidade
    // lançada; a equipe conclui o trecho pelo app, a foto fica ligada a ele e o concluído sai do app
    {
      const motivo = (r) => r.error?.message ?? 'passou'
      const num = (v) => (v === null || v === undefined ? null : Number(v))
      const salvarPI = (itens) =>
        sb.rpc('programacao_salvar', { _obra_id: OM, _dados: { id: semId, itens } })
      const base = {
        equipe_id: rm.id,
        trecho_id: med.trecho,
        lados: ['LD', 'LE'],
        posicao_inicio_m: 4000,
        posicao_fim_m: 5000,
        obs: `q-${STAMP}`
      }
      const semServ = await salvarPI([base])
      const foraPac = await salvarPI([
        { ...base, item_orcamentario_id: pacCq.item_orcamentario_id }
      ])
      const prever = async (item, c = sb) =>
        (
          await c.rpc('programacao_item_prever', {
            _obra_id: OM,
            _item: { trecho_id: med.trecho, ...item }
          })
        ).data
      const pvKm = await prever({
        item_orcamentario_id: med.sHerb,
        posicao_inicio_m: 0,
        posicao_fim_m: 1500,
        lados: ['LD', 'LE']
      })
      const pvHa = await prever({
        item_orcamentario_id: med.sMec,
        posicao_inicio_m: 2000,
        posicao_fim_m: 500,
        lados: ['LD', 'CC']
      })
      const pvUn = await prever({
        item_orcamentario_id: med.sLimpa,
        posicao_inicio_m: 0,
        posicao_fim_m: 1500,
        lados: ['LD']
      })
      // as quantidades do próprio serviço valem antes das gerais do local
      await rpc('trecho_memoria_salvar', {
        _trecho_id: med.trecho,
        _linhas: [{ lado: 'LD', km: 105, area_m2: 6000, item_orcamentario_id: med.sMec }],
        _substituir: false
      })
      const pvServ = await prever({
        item_orcamentario_id: med.sMec,
        posicao_inicio_m: 5000,
        posicao_fim_m: 6000,
        lados: ['LD']
      })
      await q('obra_trecho_memoria', (t) =>
        t.delete().eq('trecho_id', med.trecho).eq('item_orcamentario_id', med.sMec).select('id')
      )
      const pvB = await u.admB.c.rpc('programacao_item_prever', {
        _obra_id: OM,
        _item: {
          trecho_id: med.trecho,
          item_orcamentario_id: med.sMec,
          posicao_inicio_m: 0,
          posicao_fim_m: 1000
        }
      })
      check(
        'programação com serviço: no organograma o item sem serviço e o serviço fora do pacote do tipo são recusados; a prévia calcula a extensão × lados (km), a área das quantidades do local (ha, as do serviço antes das gerais) e não calcula a contagem; a outra empresa não pede a prévia',
        /Escolha o serviço do item da programação/.test(motivo(semServ)) &&
          /não está no pacote do tipo/.test(motivo(foraPac)) &&
          num(pvKm?.quantidade) === 3 &&
          pvKm?.unidade === 'km' &&
          num(pvHa?.quantidade) === 2.1 &&
          pvHa?.unidade === 'ha' &&
          pvUn?.quantidade === null &&
          pvUn?.unidade === 'un' &&
          num(pvServ?.quantidade) === 0.6 &&
          !!pvB.error,
        JSON.stringify({
          semServ: motivo(semServ).slice(0, 50),
          foraPac: motivo(foraPac).slice(0, 60),
          pvKm,
          pvHa,
          pvUn,
          pvServ,
          b: pvB.error?.code ?? 'passou'
        })
      )

      const okSalva = await salvarPI([{ ...base, item_orcamentario_id: med.sMec }])
      const lerPI = async () =>
        (await q('vw_programacao_item_execucao', (t) => t.select('*').eq('semana_id', semId))).find(
          (x) => x.obs === `q-${STAMP}`
        )
      const v0 = await lerPI()
      const digitada = await salvarPI([{ id: v0?.id, quantidade_prevista: 0.5 }])
      const v1 = await lerPI()
      await salvarPI([{ id: v0?.id, posicao_inicio_m: 4000, posicao_fim_m: 6000 }])
      const v2 = await lerPI()
      await salvarPI([{ id: v0?.id, quantidade_manual: false }])
      const v3 = await lerPI()
      const negativa = await salvarPI([{ id: v0?.id, quantidade_prevista: -1 }])
      check(
        'programação com serviço: o item nasce com a quantidade prevista calculada (0,8 ha nos dois lados), a digitada vale e não é refeita quando o trecho muda, e voltar para a calculada refaz (1,6 ha); negativa é recusada',
        !okSalva.error &&
          v0?.item_orcamentario_id === med.sMec &&
          v0?.servico_unidade === 'ha' &&
          !!v0?.servico_nome &&
          num(v0?.quantidade_prevista) === 0.8 &&
          v0?.quantidade_manual === false &&
          num(v0?.quantidade_executada) === 0 &&
          num(v0?.avanco_percentual) === 0 &&
          v0?.concluido === false &&
          !digitada.error &&
          num(v1?.quantidade_prevista) === 0.5 &&
          v1?.quantidade_manual === true &&
          num(v2?.quantidade_prevista) === 0.5 &&
          num(v2?.posicao_fim_m) === 6000 &&
          num(v3?.quantidade_prevista) === 1.6 &&
          v3?.quantidade_manual === false &&
          /não pode ser negativa/.test(motivo(negativa)),
        JSON.stringify({
          salva: motivo(okSalva),
          v0: v0 && [
            v0.servico_nome,
            v0.servico_unidade,
            v0.quantidade_prevista,
            v0.quantidade_manual,
            v0.avanco_percentual
          ],
          v1: v1?.quantidade_prevista,
          v2: v2?.quantidade_prevista,
          v3: v3?.quantidade_prevista,
          negativa: motivo(negativa).slice(0, 50)
        })
      )

      // o executado: o lançamento que a equipe ligou ao trecho conta inteiro; o solto do mesmo serviço e executor conta
      // na parte que caiu dentro do trecho; o de outro lado ou de outro serviço não conta
      await q('equipe', (t) => t.update({ user_id: apt.id }).eq('id', rm.id).select('id'))
      const lanc = (extra) => ({
        app_uuid: crypto.randomUUID(),
        obra_id: OM,
        data: iso(seg),
        item_orcamentario_id: med.sMec,
        trecho_id: med.trecho,
        ...extra
      })
      const lLig = lanc({
        posicao_inicio_m: 4000,
        posicao_fim_m: 5000,
        programacao_item_id: v0?.id,
        medida: { lado: 'LD', largura_m: 4, equipamento_id: eqRm.id }
      }) // 0,4 ha
      const lSolto = lanc({
        posicao_inicio_m: 5500,
        posicao_fim_m: 6500,
        medida: { lado: 'LE', largura_m: 4, equipamento_id: eqRm.id }
      }) // 0,4 ha, metade dentro
      const lFora = lanc({
        posicao_inicio_m: 4000,
        posicao_fim_m: 5000,
        medida: { lado: 'CC', largura_m: 10, equipamento_id: eqRm.id }
      }) // canteiro: o item é LD e LE
      const syncProg = (
        await u.apt.c.rpc('campo_sync_producao', { _registros: [lLig, lSolto, lFora] })
      ).data
      const lancs = await q('acompanhamento_producao', (t) =>
        t
          .select('id, app_uuid, programacao_item_id, quantidade')
          .in('app_uuid', [lLig.app_uuid, lSolto.app_uuid, lFora.app_uuid])
      )
      const doApp = (id) => lancs.find((l) => l.app_uuid === id)
      const fotoUuid = crypto.randomUUID()
      const fotoTrecho = await u.apt.c.rpc('campo_registrar_foto', {
        _meta: {
          app_uuid: fotoUuid,
          obra_id: OM,
          programacao_item_id: v0?.id,
          item_orcamentario_id: med.sMec,
          storage_key: `${empresa.id}/${OM}/programacao/${fotoUuid}.jpg`,
          mime: 'image/jpeg',
          size_bytes: 14
        }
      })
      const [fotoRow] = await q('acompanhamento_foto', (t) =>
        t.select('id, programacao_item_id').eq('app_uuid', fotoUuid)
      )
      const v4 = await lerPI()
      const noApp = async (c = u.apt.c) =>
        ((await c.rpc('campo_programacao', { _obra_id: OM })).data?.semanas ?? [])
          .flatMap((x) => x.itens)
          .filter((i) => i.id === v0?.id)
      const [appAntes] = await noApp()
      const [resumoAntes] = await q('vw_programacao_semana_resumo', (t) =>
        t.select('itens, itens_concluidos, avanco_percentual').eq('id', semId)
      )
      check(
        'programação com serviço: o lançamento ligado ao trecho pelo app conta inteiro e o solto do mesmo serviço na parte dentro do trecho (0,4 + 0,2 de 1,6 ha = 37,5%); o de outro lado não conta; a foto fica ligada ao trecho; o app recebe o serviço, o previsto, o executado, o avanço, o lançamento ligado e as fotos',
        syncProg?.aceitos?.length === 3 &&
          doApp(lLig.app_uuid)?.programacao_item_id === v0?.id &&
          doApp(lSolto.app_uuid)?.programacao_item_id === null &&
          num(doApp(lLig.app_uuid)?.quantidade) === 0.4 &&
          num(v4?.quantidade_executada) === 0.6 &&
          num(v4?.avanco_percentual) === 37.5 &&
          v4?.concluido === false &&
          fotoTrecho.data?.duplicada === false &&
          fotoRow?.programacao_item_id === v0?.id &&
          num(v4?.fotos) === 1 &&
          appAntes?.servico?.id === med.sMec &&
          appAntes?.servico?.unidade === 'ha' &&
          !!appAntes?.servico?.nome &&
          num(appAntes?.quantidade_prevista) === 1.6 &&
          num(appAntes?.quantidade_executada) === 0.6 &&
          num(appAntes?.avanco_percentual) === 37.5 &&
          appAntes?.concluido === false &&
          num(appAntes?.fotos) === 1 &&
          appAntes?.producoes?.length === 1 &&
          appAntes.producoes[0].app_uuid === lLig.app_uuid &&
          num(appAntes.producoes[0].quantidade) === 0.4 &&
          appAntes.producoes[0].lado === 'LD' &&
          num(resumoAntes?.avanco_percentual) !== null &&
          num(resumoAntes?.itens_concluidos) !== null,
        JSON.stringify({
          sync: syncProg?.rejeitados ?? syncProg,
          lancs: lancs.map((l) => [l.programacao_item_id === v0?.id, l.quantidade]),
          foto: fotoTrecho.error?.message ?? fotoTrecho.data,
          v4: v4 && [v4.quantidade_executada, v4.avanco_percentual, v4.fotos],
          app: appAntes && [
            appAntes.servico,
            appAntes.quantidade_prevista,
            appAntes.quantidade_executada,
            appAntes.avanco_percentual,
            appAntes.fotos
          ],
          resumoAntes
        })
      )

      // a sugestão da semana seguinte já vem com o serviço que o executor lançou por último
      const segSeg = new Date(seg)
      segSeg.setDate(segSeg.getDate() + 7)
      const sugOM = (await sb.rpc('programacao_sugerir', { _obra_id: OM, _inicio: iso(segSeg) }))
        .data
      const sugRm = (sugOM?.sugestoes ?? []).find(
        (x) => x.proposta && (x.equipamento_id === eqRm.id || x.equipe_id === rm.id)
      )
      check(
        'programação com serviço: a proposta da sugestão leva o serviço que o executor lançou por último',
        sugRm?.proposta?.item_orcamentario_id === med.sMec,
        JSON.stringify(
          (sugOM?.sugestoes ?? []).map((x) => [
            x.equipe_nome ?? x.equipamento_apelido,
            x.motivo,
            x.proposta?.item_orcamentario_id === med.sMec
          ])
        )
      )

      // a equipe conclui o trecho pelo app (um toque): só o trecho dela; repetir não faz nada; o que saiu da
      // programação é aceito sem efeito; o concluído sai do app e o escritório reabre
      const concluir = (c, item) =>
        c.rpc('campo_sync_programacao', {
          _registros: [
            {
              app_uuid: crypto.randomUUID(),
              item_id: item,
              obra_id: OM,
              em: new Date().toISOString()
            }
          ]
        })
      const deOutra = (await concluir(u.apt.c, pis[1].id)).data
      const conclOk = (await concluir(u.apt.c, v0?.id)).data
      const [v5] = await q('programacao_item', (t) =>
        t.select('concluido_em, concluido_por').eq('id', v0?.id)
      )
      const conclDeNovo = (await concluir(u.apt.c, v0?.id)).data
      const [v5b] = await q('programacao_item', (t) => t.select('concluido_em').eq('id', v0?.id))
      const sumiu = (await concluir(u.apt.c, crypto.randomUUID())).data
      const conclB = (await concluir(u.admB.c, v0?.id)).data
      const conclAnon = await concluir(novoCliente(), v0?.id)
      const v6 = await lerPI()
      const appDepois = await noApp()
      const appGod = await noApp(sb)
      const reabrirB = await u.admB.c.rpc('programacao_item_reabrir', { _item_id: v0?.id })
      const reabrirApt = await u.apt.c.rpc('programacao_item_reabrir', { _item_id: v0?.id })
      const reabriu = await sb.rpc('programacao_item_reabrir', { _item_id: v0?.id })
      const v7 = await lerPI()
      const appReaberto = await noApp()
      check(
        'concluir o trecho pelo app: o login da equipe conclui o trecho dela (vale 100% mesmo abaixo da quantidade), não o de outra equipe; repetir não muda a hora; o item que saiu é aceito sem efeito; a outra empresa é rejeitada e quem não entrou não chama; o concluído sai do app de todos; o escritório reabre (a outra empresa e a equipe não) e o trecho volta com o avanço lançado',
        /outra equipe/.test(deOutra?.rejeitados?.[0]?.motivo ?? '') &&
          conclOk?.aceitos?.length === 1 &&
          !!v5?.concluido_em &&
          v5?.concluido_por === apt.id &&
          conclDeNovo?.aceitos?.length === 1 &&
          v5b?.concluido_em === v5?.concluido_em &&
          sumiu?.aceitos?.length === 1 &&
          conclB?.aceitos?.length === 0 &&
          conclB?.rejeitados?.length === 1 &&
          !!conclAnon.error &&
          v6?.concluido === true &&
          num(v6?.avanco_percentual) === 100 &&
          num(v6?.quantidade_executada) === 0.6 &&
          appDepois.length === 0 &&
          appGod.length === 0 &&
          !!reabrirB.error &&
          !!reabrirApt.error &&
          !reabriu.error &&
          v7?.concluido === false &&
          v7?.concluido_em === null &&
          num(v7?.avanco_percentual) === 37.5 &&
          appReaberto.length === 1,
        JSON.stringify({
          deOutra: deOutra?.rejeitados?.[0]?.motivo ?? deOutra,
          conclOk,
          v5,
          conclDeNovo,
          sumiu,
          conclB,
          anon: conclAnon.error?.code ?? 'passou',
          v6: v6 && [v6.concluido, v6.avanco_percentual],
          app: [appDepois.length, appGod.length, appReaberto.length],
          reabrir: [
            reabrirB.error?.code ?? 'passou',
            reabrirApt.error?.code ?? 'passou',
            motivo(reabriu)
          ],
          v7: v7 && [v7.concluido, v7.avanco_percentual]
        })
      )
      await q('equipe', (t) => t.update({ user_id: null }).eq('id', rm.id).select('id'))

      // trazer o que faltou não traz o trecho que a equipe concluiu
      await q('programacao_item', (t) => t.delete().eq('absorvido_de', piAnt.id).select('id'))
      const faltaAberto = await rpc('programacao_absorver', {
        _obra_id: OM,
        _inicio: iso(seg),
        _simular: true
      })
      const conclAnt = (await concluir(sb, piAnt.id)).data
      const faltaConcluido = await rpc('programacao_absorver', {
        _obra_id: OM,
        _inicio: iso(seg),
        _simular: true
      })
      check(
        'trazer o que faltou: o trecho que a equipe concluiu na semana anterior não vem',
        faltaAberto === 3 && conclAnt?.aceitos?.length === 1 && faltaConcluido === 0,
        JSON.stringify({ faltaAberto, conclAnt, faltaConcluido })
      )

      // copiar a semana leva o serviço e a quantidade; o serviço que saiu do pacote do tipo não acompanha, e a semana
      // com item sem serviço não é enviada ao app
      const segCopia = new Date(seg)
      segCopia.setDate(segCopia.getDate() + 35)
      const idCopia = await rpc('programacao_copiar', {
        _obra_id: OM,
        _de: iso(seg),
        _para: iso(segCopia)
      })
      const copiados = await q('programacao_item', (t) =>
        t
          .select('obs, item_orcamentario_id, quantidade_prevista, quantidade_manual, concluido_em')
          .eq('semana_id', idCopia)
      )
      const cQ = copiados.find((x) => x.obs === `q-${STAMP}`)
      const enviaCopia = await sb.rpc('programacao_enviar', { _semana_id: idCopia })
      await rpc('programacao_reabrir', { _semana_id: idCopia })
      const [svOutro] = await q('obra_frente_servico', (t) =>
        t.select('item_orcamentario_id').eq('frente_id', cq.frente_id).limit(1)
      )
      await rpc('conserva_tipo_salvar', {
        _obra_id: OM,
        _tipo: { id: med.tipo, servicos: [{ item_orcamentario_id: med.sHerb }] }
      })
      const idCopia2 = await rpc('programacao_copiar', {
        _obra_id: OM,
        _de: iso(seg),
        _para: iso(segCopia),
        _substituir: true
      })
      const copiados2 = await q('programacao_item', (t) =>
        t.select('obs, frente_id, item_orcamentario_id').eq('semana_id', idCopia2)
      )
      const semServCopia = copiados2.filter((x) => x.item_orcamentario_id === null)
      const enviaSemServ = await sb.rpc('programacao_enviar', { _semana_id: idCopia2 })
      await rpc('conserva_tipo_salvar', {
        _obra_id: OM,
        _tipo: { id: med.tipo, servicos: [{ item_orcamentario_id: med.sMec }] }
      })
      check(
        'copiar a semana: o item leva o serviço e a quantidade (a calculada é refeita) e não leva o "concluído"; o serviço que saiu do pacote do tipo não acompanha e a semana com item sem serviço não é enviada',
        copiados.length > 0 &&
          copiados.every((x) => !!x.item_orcamentario_id && x.concluido_em === null) &&
          cQ?.item_orcamentario_id === med.sMec &&
          num(cQ?.quantidade_prevista) === 1.6 &&
          cQ?.quantidade_manual === false &&
          !enviaCopia.error &&
          idCopia2 === idCopia &&
          semServCopia.length > 0 &&
          semServCopia.every((x) => x.frente_id === med.tipo) &&
          copiados2
            .filter((x) => x.frente_id === cq.frente_id)
            .every((x) => x.item_orcamentario_id === svOutro.item_orcamentario_id) &&
          /sem serviço: escolha o serviço antes de enviar/.test(motivo(enviaSemServ)),
        JSON.stringify({
          n: copiados.length,
          cQ,
          envia: motivo(enviaCopia),
          semServ: semServCopia.length,
          enviaSemServ: motivo(enviaSemServ).slice(0, 80)
        })
      )
      await q('programacao_item', (t) => t.delete().eq('semana_id', idCopia).select('id'))
      await q('programacao_semana', (t) => t.delete().eq('id', idCopia).select('id'))
      if (fotoRow) await sb.from('acompanhamento_foto').delete().eq('id', fotoRow.id)
      await q('acompanhamento_producao', (t) =>
        t
          .delete()
          .in(
            'id',
            lancs.map((l) => l.id)
          )
          .select('id')
      )
    }
    await q('acompanhamento_producao', (t) => t.delete().eq('id', pAnt.id).select('id'))
    await q('programacao_item', (t) => t.delete().eq('semana_id', semAnt.id).select('id'))
    await q('programacao_semana', (t) => t.delete().eq('id', semAnt.id).select('id'))
    await q('programacao_item', (t) =>
      t.delete().eq('semana_id', semId).eq('obra_id', OM).select('id')
    )
    await q('demanda', (t) => t.delete().eq('id', dem.id).select('id'))
    await q('obra_demanda_tipo', (t) => t.delete().eq('id', dt.id).select('id'))
    // 0115: a posição dos aparelhos. Só com a capacidade da empresa e na obra de conserva; só a conta de campo
    // (apontador) registra; o envio é idempotente; a página Posições lê por posicoes_mapa (o escritório da obra, até 31
    // dias); a tabela é fechada para leitura e gravação direta
    {
      const motivoP = (r) => r.error?.message ?? 'passou'
      const capPos = (valor) =>
        q('empresa_capacidade', (t) =>
          t.upsert({ empresa_id: empresa.id, chave: 'posicao_aparelhos', valor }).select()
        )
      await q('equipe', (t) => t.update({ user_id: apt.id }).eq('id', rm.id).select('id'))
      await fn('grant-obra-permissao', { obra_id: obraId, user_id: apt.id })
      const aparelho = crypto.randomUUID()
      const agora = Date.now()
      const pos = (extra = {}) => ({
        app_uuid: crypto.randomUUID(),
        obra_id: OM,
        aparelho_id: aparelho,
        em: agora - 60_000,
        lat: -16.7,
        lng: -49.305,
        precisao_m: 8,
        ...extra
      })
      const enviarPos = async (c, regs) => {
        const r = await c.rpc('campo_sync_posicoes', { _registros: regs })
        return r.error ? { erro: r.error.message } : r.data
      }
      const cfg = async (c, obra = OM) => {
        const r = await c.rpc('campo_posicao_config', { _obra_id: obra })
        return r.error ? { erro: r.error.message } : r.data
      }
      const de = new Date(agora - 3_600_000).toISOString()
      const ate = new Date(agora + 60_000).toISOString()
      const mapa = (c, extra = {}) =>
        c.rpc('posicoes_mapa', { _obra_id: OM, _de: de, _ate: ate, ...extra })

      await capPos(false)
      const cfgDesligada = await cfg(u.apt.c)
      const semCap = await enviarPos(u.apt.c, [pos()])
      const mapaSemCap = await mapa(u.admA.c)
      await capPos(true)
      const cfgApt = await cfg(u.apt.c)
      const cfgAdm = await cfg(u.admA.c)
      const cfgObraComum = await cfg(u.apt.c, obraId)
      const p1 = pos({ em: agora - 120_000 })
      const p2 = pos({ em: agora - 60_000, lat: -16.701 })
      const aceitas = await enviarPos(u.apt.c, [p1, p2])
      const repetida = await enviarPos(u.apt.c, [p1])
      const ruins = await enviarPos(u.apt.c, [
        pos({ lat: 95 }),
        pos({ em: agora + 3_600_000 }),
        { app_uuid: 'x', obra_id: OM },
        pos({ obra_id: obraId })
      ])
      const doAdm = await enviarPos(u.admA.c, [pos()])
      const deB = await enviarPos(u.admB.c, [pos()])
      const anonEnvio = await novoCliente().rpc('campo_sync_posicoes', { _registros: [pos()] })
      const lerDireto = await u.admA.c.from('campo_posicao').select('id').limit(1)
      const gravarDireto = await u.apt.c
        .from('campo_posicao')
        .insert({ ...pos(), user_id: apt.id, registrado_em: new Date().toISOString() })
        .select('id')
      const mAdm = await mapa(u.admA.c)
      const mApt = await mapa(u.apt.c)
      const mCli = await mapa(u.cli.c)
      const mB = await mapa(u.admB.c)
      const mAnon = await mapa(novoCliente())
      const mLongo = await mapa(u.admA.c, { _de: new Date(agora - 40 * 86_400_000).toISOString() })
      const mVazio = await mapa(u.admA.c, { _de: ate })
      const interna = await u.admA.c.rpc('fn_obra_registra_posicao', { _obra_id: OM })
      const meu = (mAdm.data?.aparelhos ?? []).find((a) => a.id === `${apt.id}:${aparelho}`)
      const demRm = (mAdm.data?.demandas ?? []).find((d) => d.id === itRm.id)
      check(
        'posição dos aparelhos: sem a capacidade da empresa o app não coleta, o envio é recusado e a página não abre; com ela, a conta de campo coleta (1 min ou 100 m) na obra de conserva e só nela',
        cfgDesligada?.ligado === false &&
          semCap?.aceitos?.length === 0 &&
          /não registra a posição/.test(semCap?.rejeitados?.[0]?.motivo ?? '') &&
          /não registra a posição/.test(motivoP(mapaSemCap)) &&
          cfgApt?.ligado === true &&
          cfgApt?.intervalo_s === 60 &&
          cfgApt?.distancia_m === 100 &&
          cfgAdm?.ligado === false &&
          cfgObraComum?.ligado === false,
        JSON.stringify({
          cfgDesligada,
          semCap,
          mapaSemCap: motivoP(mapaSemCap),
          cfgApt,
          cfgAdm,
          cfgObraComum
        })
      )
      check(
        'posição dos aparelhos: o envio grava pela conta e pelo aparelho, com a equipe do login; repetir não duplica; posição inválida, vencida ou de obra que não registra é recusada; conta de escritório, outra empresa e sem login não registram; a tabela é fechada',
        aceitas?.aceitos?.length === 2 &&
          repetida?.aceitos?.length === 1 &&
          ruins?.aceitos?.length === 0 &&
          (ruins?.rejeitados ?? []).map((r) => r.motivo).join('|') ===
            'Posição inválida|Posição fora do prazo de envio|Posição inválida|A obra não registra a posição dos aparelhos' &&
          /Só a conta de campo/.test(doAdm?.rejeitados?.[0]?.motivo ?? '') &&
          /Só a conta de campo/.test(deB?.rejeitados?.[0]?.motivo ?? '') &&
          !!anonEnvio.error &&
          !!lerDireto.error &&
          !!gravarDireto.error &&
          meu?.tipo === 'equipe' &&
          meu?.equipe_id === rm.id &&
          meu?.nome === 'ROÇADA MECANIZADA 01' &&
          meu?.pontos?.length === 2 &&
          Number(meu?.ultima?.[1]) === -16.701 &&
          meu.pontos[0][0] < meu.pontos[1][0],
        JSON.stringify({
          aceitas,
          repetida,
          ruins: ruins?.rejeitados?.map((r) => r.motivo) ?? ruins,
          doAdm,
          deB,
          anon: anonEnvio.error?.code ?? 'passou',
          lerDireto: lerDireto.error?.code ?? 'leu',
          gravarDireto: gravarDireto.error?.code ?? 'gravou',
          meu
        })
      )
      check(
        'página Posições: o escritório da obra lê os aparelhos, as demandas e a programação do período (até 31 dias); a conta de campo, o cliente, outra empresa e sem login não leem; a função interna fica fechada',
        !mAdm.error &&
          Array.isArray(mAdm.data?.programacao) &&
          demRm?.equipe_id === rm.id &&
          Number(mAdm.data?.passo_s) === 0 &&
          /Sem permissão para ver as posições/.test(motivoP(mApt)) &&
          /Sem permissão para ver as posições/.test(motivoP(mCli)) &&
          /Sem permissão para ver as posições/.test(motivoP(mB)) &&
          !!mAnon.error &&
          /31 dias/.test(motivoP(mLongo)) &&
          /começo e o fim/.test(motivoP(mVazio)) &&
          !!interna.error,
        JSON.stringify({
          mAdm: motivoP(mAdm),
          demRm: !!demRm,
          mApt: motivoP(mApt),
          mCli: motivoP(mCli),
          mB: motivoP(mB),
          mAnon: mAnon.error?.code ?? 'passou',
          mLongo: motivoP(mLongo),
          mVazio: motivoP(mVazio),
          interna: interna.error?.code ?? 'passou'
        })
      )
      await capPos(false)
      await fn('revoke-obra-permissao', { obra_id: obraId, user_id: apt.id })
      await q('equipe', (t) => t.update({ user_id: null }).eq('id', rm.id).select('id'))
    }
    // 0122: a abertura de jornada (scripts/conserva/jornada-banco.mjs). Só com a capacidade da empresa e na obra de
    // conserva; a conta da equipe abre a dela e a do encarregado as das equipes dele; corrigir no dia não duplica; a
    // selfie entra como foto 'jornada'; o escritório lê por jornadas_do_dia; o diário usa o efetivo lançado
    {
      const { provarJornada } = await import('./conserva/jornada-banco.mjs')
      await provarJornada({
        c: { apt: u.apt.c, admA: u.admA.c, cli: u.cli.c, admB: u.admB.c },
        anonimo: novoCliente,
        ids: { obra: OM, obraComum: obraId, empresa: empresa.id, apt: apt.id, rm, cq },
        admin: {
          capacidade: async (valor) => {
            await q('empresa_capacidade', (t) =>
              t.upsert({ empresa_id: empresa.id, chave: 'jornada_equipes', valor }).select()
            )
          },
          equipeDaConta: async (equipe, user) => {
            await q('equipe', (t) => t.update({ user_id: user }).eq('id', equipe).select('id'))
          },
          encarregadoDaConta: async (enc, user) => {
            await q('encarregado', (t) => t.update({ user_id: user }).eq('id', enc).select('id'))
          },
          acesso: async (obra, user, dar) => {
            await fn(dar ? 'grant-obra-permissao' : 'revoke-obra-permissao', {
              obra_id: obra,
              user_id: user
            })
          },
          // a jornada só sai pelo banco (a tabela é fechada para gravação); com a capacidade desligada ela não pesa
          // em mais nada da obra de teste
          limpar: async (_obra, foto) => {
            await sb.from('acompanhamento_foto').delete().eq('app_uuid', foto)
          }
        },
        check
      })
    }
    // 0123: o escritório lança, edita (efetivo, hora, local e a selfie) e exclui a jornada pelo web; o histórico guarda
    // cada mudança do app e do escritório (scripts/conserva/jornada-banco.mjs)
    {
      const { provarJornadaEscritorio } = await import('./conserva/jornada-banco.mjs')
      await provarJornadaEscritorio({
        c: { apt: u.apt.c, admA: u.admA.c, eng: u.eng.c, cli: u.cli.c, admB: u.admB.c },
        anonimo: novoCliente,
        ids: { obra: OM, empresa: empresa.id, apt: apt.id, eng: eng.id, rm, cq },
        admin: {
          capacidade: async (valor) => {
            await q('empresa_capacidade', (t) =>
              t.upsert({ empresa_id: empresa.id, chave: 'jornada_equipes', valor }).select()
            )
          },
          equipeDaConta: async (equipe, user) => {
            await q('equipe', (t) => t.update({ user_id: user }).eq('id', equipe).select('id'))
          },
          acesso: async (obra, user, dar) => {
            await fn(dar ? 'grant-obra-permissao' : 'revoke-obra-permissao', {
              obra_id: obra,
              user_id: user
            })
          },
          limparFotos: async (keys, appUuids) => {
            await sb.storage.from('acompanhamento-fotos').remove(keys)
            await sb.from('acompanhamento_foto').delete().in('storage_key', keys)
            await sb.from('acompanhamento_foto').delete().in('app_uuid', appUuids)
          }
        },
        check
      })
    }
    // 0126: item de padrão zero no tipo de equipe (a retroescavadeira da multifuncional que vem com a minicarregadeira)
    {
      const { provarItemZero } = await import('./conserva/jornada-banco.mjs')
      await provarItemZero({
        c: { apt: u.apt.c, admA: u.admA.c },
        ids: { obra: OM, apt: apt.id, rm },
        admin: {
          capacidade: async (valor) => {
            await q('empresa_capacidade', (t) =>
              t.upsert({ empresa_id: empresa.id, chave: 'jornada_equipes', valor }).select()
            )
          },
          equipeDaConta: async (equipe, user) => {
            await q('equipe', (t) => t.update({ user_id: user }).eq('id', equipe).select('id'))
          },
          jornadaDoDia: async (equipe, data) => {
            const r = await sb
              .from('equipe_jornada')
              .select('id')
              .eq('equipe_id', equipe)
              .eq('data', data)
              .maybeSingle()
            return r.data?.id ?? null
          },
          excluirJornada: async (id) => {
            await sb.from('equipe_jornada').delete().eq('id', id)
          }
        },
        check
      })
    }
    // 0128: a tarefa em andamento e o tempo de execução (scripts/conserva/execucao-banco.mjs). Só com a capacidade da
    // empresa e na obra de conserva; a conta da equipe inicia, pausa, retoma e finaliza; o estado mais novo vale e os
    // lançamentos só se somam; a tarefa esquecida aberta para de contar às 18:00; o escritório lê, ajusta e exclui
    {
      const { provarExecucao } = await import('./conserva/execucao-banco.mjs')
      const { data: itensDaDemanda } = await sb
        .from('demanda_item')
        .select('id')
        .eq('obra_id', OM)
        .order('created_at')
        .limit(1)
      await provarExecucao({
        c: { apt: u.apt.c, admA: u.admA.c, cli: u.cli.c, admB: u.admB.c },
        anonimo: novoCliente,
        ids: { obra: OM, apt: apt.id, rm, cq, demandaItem: itensDaDemanda?.[0]?.id ?? null },
        admin: {
          capacidade: async (valor) => {
            await q('empresa_capacidade', (t) =>
              t.upsert({ empresa_id: empresa.id, chave: 'execucao_tarefas', valor }).select()
            )
          },
          equipeDaConta: async (equipe, user) => {
            await q('equipe', (t) => t.update({ user_id: user }).eq('id', equipe).select('id'))
          },
          limpar: async (obra) => {
            await sb.from('tarefa_execucao').delete().eq('obra_id', obra)
          }
        },
        check
      })
    }
    // 0129: equipes em grupo (scripts/conserva/grupo-banco.mjs). Só com a capacidade; um nível só; o app da equipe
    // do grupo recebe e atende o trecho e o item do grupo, cada uma lança pela sua equipe, a conta do grupo lança com
    // o trator das equipes dele e o avanço do trecho do grupo soma tudo
    {
      const { provarGrupo } = await import('./conserva/grupo-banco.mjs')
      await provarGrupo({
        c: { apt: u.apt.c, admA: u.admA.c },
        ids: { obra: OM, apt: apt.id, admA: admA.id, rm, cq },
        admin: {
          servico: sb,
          capacidade: async (valor) => {
            await q('empresa_capacidade', (t) =>
              t.upsert({ empresa_id: empresa.id, chave: 'equipes_em_grupo', valor }).select()
            )
          }
        },
        check
      })
    }
    // 0127: como a equipe do tipo abre a jornada — começando em zero ou só com a selfie (composição fixa)
    {
      const { provarModoDaJornada } = await import('./conserva/jornada-banco.mjs')
      await provarModoDaJornada({
        c: { apt: u.apt.c, admA: u.admA.c, cli: u.cli.c },
        ids: { obra: OM, apt: apt.id, rm },
        admin: {
          capacidade: async (valor) => {
            await q('empresa_capacidade', (t) =>
              t.upsert({ empresa_id: empresa.id, chave: 'jornada_equipes', valor }).select()
            )
          },
          equipeDaConta: async (equipe, user) => {
            await q('equipe', (t) => t.update({ user_id: user }).eq('id', equipe).select('id'))
          },
          jornadaDoDia: async (equipe, data) => {
            const r = await sb
              .from('equipe_jornada')
              .select('id, efetivo')
              .eq('equipe_id', equipe)
              .eq('data', data)
              .maybeSingle()
            return r.data ?? null
          },
          excluirJornada: async (id) => {
            await sb.from('equipe_jornada').delete().eq('id', id)
          }
        },
        check
      })
    }
    await fn('revoke-obra-permissao', { obra_id: OM, user_id: apt.id })
    const internas = await Promise.all(
      ['fn_login_equipes', 'fn_login_equipes_ver', 'fn_login_garante_acesso'].map((f) =>
        u.eng.c.rpc(
          f,
          f === 'fn_login_garante_acesso' ? { _obra_id: OM, _user_id: eng.id } : { _obra_id: OM }
        )
      )
    )
    check(
      'app pelo organograma: as funções do login são internas',
      internas.every((r) => !!r.error),
      internas.map((r) => r.error?.code ?? 'passou').join(' / ')
    )

    // 0108: a demanda pela equipe e pelo serviço. A avulsa ganha o número da obra (AAAA-NNNN); um item vale para vários
    // lados; o serviço é do pacote do tipo da equipe; no organograma o item pede equipe e serviço e a programação, a equipe
    {
      const motivo = (r) => r.error?.message ?? 'passou'
      const ano = new Date()
        .toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
        .slice(0, 4)
      const nomeTipo = `AV-${STAMP}`
      const [dtA] = await q('obra_demanda_tipo', (t) =>
        t.insert({ obra_id: OM, nome: nomeTipo }).select('id')
      )
      const itemOk = {
        trecho_id: med.trecho,
        km_inicial: 103.2,
        lados: ['LD', 'LE'],
        equipe_id: rm.id,
        item_orcamentario_id: med.sMec,
        elemento: 'ÁRVORE',
        acao: 'PODAR'
      }
      const salvarD = (d) => sb.rpc('demanda_salvar', { _obra_id: OM, _dados: d })
      const d1 = await rpc('demanda_salvar', {
        _obra_id: OM,
        _dados: { tipo_id: dtA.id, itens: [itemOk] }
      })
      const d2 = await rpc('demanda_salvar', {
        _obra_id: OM,
        _dados: { tipo: nomeTipo, itens: [{ ...itemOk, lados: ['Canteiro'] }] }
      })
      const nums = Object.fromEntries(
        (await q('demanda', (t) => t.select('id, numero').in('id', [d1, d2]))).map((d) => [
          d.id,
          d.numero
        ])
      )
      const [iv1] = await q('vw_demanda_item', (t) =>
        t
          .select('id, lado, lados, lado_rotulo, item_orcamentario_id, servico_nome, frente_id')
          .eq('demanda_id', d1)
      )
      const [iv2] = await q('vw_demanda_item', (t) =>
        t.select('lado, lados, lado_rotulo').eq('demanda_id', d2)
      )
      const recD = {
        foraDoPacote: await salvarD({
          tipo_id: dtA.id,
          itens: [{ ...itemOk, item_orcamentario_id: svCq.item_orcamentario_id }]
        }),
        semServico: await salvarD({
          tipo_id: dtA.id,
          itens: [{ ...itemOk, item_orcamentario_id: null }]
        }),
        tirarServico: await salvarD({
          id: d1,
          itens: [{ id: iv1?.id, item_orcamentario_id: null }]
        }),
        outraEmpresa: await u.admB.c.rpc('demanda_salvar', {
          _obra_id: OM,
          _dados: { tipo_id: dtA.id, itens: [itemOk] }
        })
      }
      const d3 = await rpc('demanda_salvar', {
        _obra_id: OM,
        _dados: { tipo_id: dtA.id, itens: [{ ...itemOk, lados: ['LD'] }] }
      })
      const [n3] = await q('demanda', (t) => t.select('numero').eq('id', d3))
      check(
        'demanda avulsa no organograma: número da obra em sequência (AAAA-NNNN); um item em dois lados fica com os dois e o rótulo junta os nomes; o serviço vem com o item; serviço fora do pacote do tipo, item com equipe e sem serviço e outra empresa são recusados, e a recusa não gasta número',
        nums[d1] === `${ano}-0001` &&
          nums[d2] === `${ano}-0002` &&
          n3?.numero === `${ano}-0003` &&
          iv1?.lados?.join() === 'LD,LE' &&
          iv1?.lado === null &&
          iv1?.lado_rotulo === 'Sul e Norte' &&
          iv1?.item_orcamentario_id === med.sMec &&
          !!iv1?.servico_nome &&
          iv1?.frente_id === rm.frente_id &&
          iv2?.lados?.join() === 'CC' &&
          iv2?.lado === 'CC' &&
          iv2?.lado_rotulo === 'Canteiro' &&
          /não está no pacote do tipo/.test(motivo(recD.foraDoPacote)) &&
          /escolha o serviço do item/.test(motivo(recD.semServico)) &&
          /escolha o serviço do item/.test(motivo(recD.tirarServico)) &&
          !!recD.outraEmpresa.error,
        JSON.stringify({
          nums,
          n3: n3?.numero,
          iv1,
          iv2,
          rec: Object.fromEntries(Object.entries(recD).map(([k, r]) => [k, motivo(r).slice(0, 60)]))
        })
      )

      // 0110: o item pode ficar sem equipe; aguarda a atribuição e só aparece no app depois dela
      const noApp = async (id) =>
        ((await sb.rpc('campo_demandas', { _obra_id: OM })).data?.itens ?? []).some(
          (x) => x.id === id
        )
      const d4 = await rpc('demanda_salvar', {
        _obra_id: OM,
        _dados: {
          tipo_id: dtA.id,
          itens: [{ ...itemOk, equipe_id: null, item_orcamentario_id: null }]
        }
      })
      const [iv4] = await q('demanda_item', (t) =>
        t.select('id, equipe_id, item_orcamentario_id').eq('demanda_id', d4)
      )
      const antesApp = await noApp(iv4?.id)
      const atribuiSemServico = await salvarD({
        id: d4,
        itens: [{ id: iv4?.id, equipe_id: rm.id }]
      })
      const atribui = await salvarD({
        id: d4,
        itens: [{ id: iv4?.id, equipe_id: rm.id, item_orcamentario_id: med.sMec }]
      })
      const depoisApp = await noApp(iv4?.id)
      const tiraAberto = await salvarD({ id: d4, itens: [{ id: iv4?.id, equipe_id: null }] })
      const tiradoApp = await noApp(iv4?.id)
      await salvarD({
        id: d4,
        itens: [{ id: iv4?.id, equipe_id: rm.id, item_orcamentario_id: med.sMec }]
      })
      await q('demanda_item', (t) =>
        t.update({ situacao: 'em_atendimento' }).eq('id', iv4?.id).select('id')
      )
      const tiraEmAtendimento = await salvarD({ id: d4, itens: [{ id: iv4?.id, equipe_id: null }] })
      const [n4] = await q('demanda', (t) => t.select('numero').eq('id', d4))
      check(
        'demanda sem atribuição: o item entra sem equipe e fora do app; com equipe pede o serviço; atribuído aparece no app; a equipe sai do item aberto (e ele some do app), não do que está em atendimento',
        n4?.numero === `${ano}-0004` &&
          iv4?.equipe_id === null &&
          iv4?.item_orcamentario_id === null &&
          antesApp === false &&
          /escolha o serviço do item/.test(motivo(atribuiSemServico)) &&
          !atribui.error &&
          depoisApp === true &&
          !tiraAberto.error &&
          tiradoApp === false &&
          /em atendimento pela equipe/.test(motivo(tiraEmAtendimento)),
        JSON.stringify({
          n4: n4?.numero,
          iv4,
          antesApp,
          semServico: motivo(atribuiSemServico).slice(0, 60),
          atribui: motivo(atribui).slice(0, 60),
          depoisApp,
          tiraAberto: motivo(tiraAberto).slice(0, 60),
          tiradoApp,
          emAt: motivo(tiraEmAtendimento).slice(0, 60)
        })
      )

      // 0113: no organograma o app recebe só o que falta fazer (o atendido sai da lista da equipe) e cada lançamento
      // ligado ao item leva o lado, para o app dizer o que falta no item que pede o serviço em mais de um lado
      const pu113 = crypto.randomUUID()
      const sync113 = await rpc('campo_sync_producao', {
        _registros: [
          {
            app_uuid: pu113,
            obra_id: OM,
            data: iso(ontem),
            item_orcamentario_id: med.sMec,
            equipe_id: rm.id,
            trecho_id: med.trecho,
            posicao_inicio_m: 9500,
            posicao_fim_m: 9700,
            medida: { lado: 'LE', largura_m: 4, equipamento_id: eqRm.id }
          }
        ]
      })
      const liga113 = await rpc('campo_sync_demanda', {
        _registros: [
          {
            app_uuid: crypto.randomUUID(),
            obra_id: OM,
            item_id: iv4?.id,
            situacao: 'em_atendimento',
            producao_app_uuid: pu113
          }
        ]
      })
      const antes113 = ((await sb.rpc('campo_demandas', { _obra_id: OM })).data?.itens ?? []).find(
        (x) => x.id === iv4?.id
      )
      const fim113 = await rpc('campo_sync_demanda', {
        _registros: [
          {
            app_uuid: crypto.randomUUID(),
            obra_id: OM,
            item_id: iv4?.id,
            situacao: 'atendido',
            atendido_em: new Date().toISOString()
          }
        ]
      })
      const depois113 = (await sb.rpc('campo_demandas', { _obra_id: OM })).data?.itens ?? []
      const [sit113] = await q('demanda_item', (t) => t.select('situacao').eq('id', iv4?.id))
      check(
        'app no organograma (0113): o lançamento ligado ao item volta com o lado; o item atendido sai da lista do app (fica só o que falta fazer)',
        sync113?.aceitos?.length === 1 &&
          liga113?.aceitos?.length === 1 &&
          antes113?.producoes?.length === 1 &&
          antes113.producoes[0].app_uuid === pu113 &&
          antes113.producoes[0].lado === 'LE' &&
          fim113?.aceitos?.length === 1 &&
          sit113?.situacao === 'atendido' &&
          !depois113.some((x) => x.id === iv4?.id) &&
          depois113.every((x) => ['aberto', 'em_atendimento'].includes(x.situacao)),
        JSON.stringify({
          sync: sync113?.rejeitados ?? sync113,
          liga: liga113?.rejeitados ?? liga113,
          antes: antes113?.producoes,
          fim: fim113?.rejeitados ?? fim113,
          sit: sit113,
          depois: depois113.map((x) => x.situacao)
        })
      )
      await q('acompanhamento_producao', (t) => t.delete().eq('app_uuid', pu113).select('id'))

      const loteOrg = (itens, numero = `IMP-${STAMP}`) => ({
        demandas: [{ tipo: nomeTipo, numero, itens }]
      })
      const itemImp = {
        trecho_id: med.trecho,
        km_inicial: 104,
        lados: ['LD', 'CC'],
        equipe_id: cq.id,
        item_orcamentario_id: svCq.item_orcamentario_id,
        elemento: 'MATO',
        acao: 'CAPINAR'
      }
      const impOrg = await rpc('demandas_importar', { _obra_id: OM, _lote: loteOrg([itemImp]) })
      const [ivImp] = await q('vw_demanda_item', (t) =>
        t.select('lados, equipe_id, item_orcamentario_id, frente_id').in(
          'id',
          impOrg.demandas.flatMap((d) => d.itens)
        )
      )
      const recImp = {
        semNumero: await sb.rpc('demandas_importar', {
          _obra_id: OM,
          _lote: { demandas: [{ tipo: nomeTipo, itens: [itemImp] }] }
        }),
        semServico: await sb.rpc('demandas_importar', {
          _obra_id: OM,
          _lote: loteOrg([{ ...itemImp, item_orcamentario_id: null }], `IMP2-${STAMP}`)
        })
      }
      const impSemEquipe = await rpc('demandas_importar', {
        _obra_id: OM,
        _lote: loteOrg(
          [{ ...itemImp, equipe_id: null, item_orcamentario_id: null }, itemImp],
          `IMP3-${STAMP}`
        )
      })
      const ivSemEq = await q('demanda_item', (t) =>
        t
          .select('id, equipe_id, item_orcamentario_id')
          .in('id', impSemEquipe?.demandas?.flatMap((d) => d.itens) ?? [])
          .order('ordem')
      )
      const appImp = ((await sb.rpc('campo_demandas', { _obra_id: OM })).data?.itens ?? []).map(
        (x) => x.id
      )
      check(
        'importação no organograma: cada item leva a equipe, o serviço e os lados; sem número ou com equipe e sem serviço a importação é recusada inteira; o item sem equipe entra e fica fora do app até ser atribuído',
        ivImp?.lados?.join() === 'LD,CC' &&
          ivImp?.equipe_id === cq.id &&
          ivImp?.item_orcamentario_id === svCq.item_orcamentario_id &&
          ivImp?.frente_id === cq.frente_id &&
          /Informe o número da demanda/.test(motivo(recImp.semNumero)) &&
          /escolha o serviço do item/.test(motivo(recImp.semServico)) &&
          ivSemEq.length === 2 &&
          ivSemEq[0].equipe_id === null &&
          ivSemEq[1].equipe_id === cq.id &&
          !appImp.includes(ivSemEq[0].id) &&
          appImp.includes(ivSemEq[1].id),
        JSON.stringify({
          ivImp,
          ivSemEq,
          appImp: appImp.length,
          rec: Object.fromEntries(
            Object.entries(recImp).map(([k, r]) => [k, motivo(r).slice(0, 60)])
          )
        })
      )

      const segProx = new Date(seg)
      segProx.setDate(segProx.getDate() + 21)
      const progSemEquipe = await sb.rpc('programacao_salvar', {
        _obra_id: OM,
        _dados: {
          inicio: iso(segProx),
          itens: [
            {
              frente_id: cq.frente_id,
              trecho_id: med.trecho,
              lados: ['LD'],
              posicao_inicio_m: 3000,
              posicao_fim_m: 3500
            }
          ]
        }
      })
      const semProx = await q('programacao_semana', (t) =>
        t.select('id').eq('obra_id', OM).eq('inicio', iso(segProx))
      )
      const internas108 = await Promise.all([
        u.eng.c.rpc('fn_demanda_proximo_numero', { _obra_id: OM, _em: new Date().toISOString() }),
        u.eng.c.rpc('fn_obra_tem_organograma', { _obra_id: OM }),
        u.eng.c.rpc('fn_lados_do_texto', { _trecho_id: med.trecho, _v: ['LD'] })
      ])
      check(
        'programação no organograma: item sem equipe é recusado e a semana não nasce; as funções internas da demanda não são chamadas pelo engenheiro',
        /Escolha a equipe do item da programação/.test(motivo(progSemEquipe)) &&
          semProx.length === 0 &&
          internas108.every((r) => !!r.error),
        `${motivo(progSemEquipe).slice(0, 80)} / ${semProx.length} / ${internas108.map((r) => r.error?.code ?? 'passou').join(',')}`
      )
      await q('demanda', (t) => t.delete().eq('tipo_id', dtA.id).select('id'))
      await q('obra_demanda_tipo', (t) => t.delete().eq('id', dtA.id).select('id'))

      // 0112: uma demanda atribuída a uma equipe fica na obra até a exclusão (seção 9). A exclusão desfaz o serviço do
      // item em cascata, e a regra "item com equipe leva o serviço" não pode barrá-la
      const [dtFica] = await q('obra_demanda_tipo', (t) =>
        t.insert({ obra_id: OM, nome: `FICA-${STAMP}` }).select('id')
      )
      await rpc('demanda_salvar', { _obra_id: OM, _dados: { tipo_id: dtFica.id, itens: [itemOk] } })
    }
  }

  // 0069: estoque. O saldo segue a leitura que ajusta; quem é de outra empresa não lê nem lança; o cliente não vê.
  const matEstoque = (
    await u.admA.c
      .from('recurso')
      .select('id')
      .eq('obra_id', obraId)
      .eq('grupo', 'MATERIAL')
      .limit(1)
  ).data?.[0]
  const tanqueE = await u.eng.c
    .from('estoque_ativo')
    .insert({
      obra_id: obraId,
      tipo: 'tanque',
      nome: 'Tanque e2e',
      recurso_id: matEstoque?.id,
      unidade: 'x',
      capacidade: 1,
      lat: -16.5,
      lng: -49.2,
      forma: 'retangular',
      dimensoes: { forma: 'retangular', comprimento: 100, largura: 100, altura: 5 },
      tabela: [0, 100, 200, 300, 400, 500],
      tabela_versao: 1
    })
    .select('id, unidade, capacidade')
    .single()
  check(
    'estoque: engenheiro da obra cadastra o tanque (litros, capacidade pela tabela)',
    !tanqueE.error && tanqueE.data?.unidade === 'L' && Number(tanqueE.data?.capacidade) === 500,
    tanqueE.error?.message
  )
  const idTanque = tanqueE.data?.id
  const movE = await u.eng.c
    .from('estoque_movimento')
    .insert({
      ativo_id: idTanque,
      obra_id: obraId,
      tipo: 'entrada',
      quantidade: 300,
      momento: '2026-11-01T10:00:00-03:00'
    })
    .select('id')
    .single()
  await u.eng.c.from('estoque_leitura').insert({
    ativo_id: idTanque,
    obra_id: obraId,
    leitura_cm: 2,
    quantidade: 0,
    momento: '2026-11-02T08:00:00-03:00'
  })
  await u.eng.c.from('estoque_movimento').insert({
    ativo_id: idTanque,
    obra_id: obraId,
    tipo: 'saida',
    quantidade: 50,
    momento: '2026-11-03T09:00:00-03:00'
  })
  const saldoE = (
    await u.eng.c
      .from('vw_estoque_saldo')
      .select('saldo, leitura_diferenca')
      .eq('id', idTanque)
      .single()
  ).data
  check(
    'estoque: saldo = leitura que ajusta + movimentos depois dela; a diferença é calculada',
    Number(saldoE?.saldo) === 150 && Number(saldoE?.leitura_diferenca) === -100,
    JSON.stringify(saldoE)
  )
  await u.eng.c.from('estoque_movimento').delete().eq('id', movE.data?.id)
  const saldoE2 = (
    await u.eng.c
      .from('vw_estoque_saldo')
      .select('saldo, leitura_diferenca')
      .eq('id', idTanque)
      .single()
  ).data
  check(
    'estoque: apagar um lançamento anterior à leitura muda só a diferença, não o saldo',
    Number(saldoE2?.saldo) === 150 && Number(saldoE2?.leitura_diferenca) === 200,
    JSON.stringify(saldoE2)
  )
  const foraRegua = await u.eng.c
    .from('estoque_leitura')
    .insert({ ativo_id: idTanque, obra_id: obraId, leitura_cm: 9, quantidade: 0 })
  check(
    'estoque: leitura fora da régua é recusada',
    !!foraRegua.error,
    foraRegua.error?.message?.slice(0, 60)
  )
  for (const v of ['vw_estoque_saldo', 'vw_estoque_extrato', 'estoque_ativo']) {
    const a = await u.admA.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    const b = await u.admB.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    const cli = await u.cli.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    check(
      `${v}: a empresa dona vê; a outra empresa e o cliente, não`,
      (a.data ?? []).length > 0 &&
        !b.error &&
        (b.data ?? []).length === 0 &&
        (cli.data ?? []).length === 0,
      `A=${a.data?.length} B=${b.data?.length} cliente=${cli.data?.length} ${a.error?.message ?? ''}`
    )
  }
  // quem é de outra empresa não lança no ativo, nem dizendo que a obra é a dele (a obra vem do ativo)
  const movB = await u.admB.c
    .from('estoque_movimento')
    .insert({ ativo_id: idTanque, obra_id: u.admB.obraId ?? obraId, tipo: 'saida', quantidade: 1 })
  const ativoCli = await u.cli.c
    .from('estoque_ativo')
    .update({ nome: 'x' })
    .eq('id', idTanque)
    .select('id')
  check(
    'estoque: outra empresa não lança e o cliente não altera o cadastro',
    !!movB.error && (ativoCli.data ?? []).length === 0,
    `${movB.error?.code ?? 'passou'} / ${ativoCli.data?.length}`
  )
  await u.eng.c.from('estoque_ativo').delete().eq('id', idTanque)

  // 0091: consumo de materiais. Quem vê a obra lê (menos o cliente); a outra empresa e quem não entrou, não.
  const consumoComo = async (c) =>
    (await c.rpc('consumo_materiais', { _obra_id: obraId, _de: '2026-01-01', _ate: '2026-12-31' }))
      .error?.code ?? 'passou'
  const consumoPor = {
    eng: await consumoComo(u.eng.c),
    cli: await consumoComo(u.cli.c),
    admB: await consumoComo(u.admB.c),
    anon: await consumoComo(novoCliente())
  }
  const consumoInternas = [
    (
      await u.eng.c.rpc('consumo_converter', {
        _q: 1,
        _de: 't',
        _para: 'kg',
        _densidade_kg_l: null
      })
    ).error?.code ?? 'passou',
    (await u.eng.c.rpc('consumo_unidade', { _u: 't' })).error?.code ?? 'passou'
  ]
  check(
    'consumo de materiais: o engenheiro da obra lê; o cliente, a outra empresa e quem não entrou são recusados; as funções internas também',
    consumoPor.eng === 'passou' &&
      ['cli', 'admB', 'anon'].every((k) => consumoPor[k] !== 'passou') &&
      consumoInternas.every((c) => c !== 'passou'),
    JSON.stringify({ consumoPor, consumoInternas })
  )

  // 0070: capacidades e integrações. Só o god liga o que a empresa tem; a conexão com sistema externo é gravada
  // pelo servidor depois de testada, e a credencial não sai por nenhum caminho do usuário.
  const capAdm = await u.admA.c
    .from('empresa_capacidade')
    .insert({ empresa_id: empresa.id, chave: 'integracao_siga', valor: true })
  check(
    'capacidade: o adm da empresa não liga o que não foi contratado',
    !!capAdm.error,
    capAdm.error?.code ?? 'passou'
  )
  const credSiga = {
    acao: 'conectar',
    host: 'siga.exemplo.com',
    banco: 'x',
    usuario: 'u',
    senha: 's'
  }
  const sigaSem = await fnComo(u.admA.token, 'siga', credSiga)
  check(
    'siga: empresa sem a capacidade é recusada',
    sigaSem.status === 403,
    `${sigaSem.status} ${sigaSem.j?.error ?? ''}`
  )
  const capGod = await sb
    .from('empresa_capacidade')
    .upsert(
      { empresa_id: empresa.id, chave: 'integracao_siga', valor: true },
      { onConflict: 'empresa_id,chave' }
    )
  const capA = await u.admA.c
    .from('empresa_capacidade')
    .select('chave')
    .eq('empresa_id', empresa.id)
  const capB = await u.admB.c
    .from('empresa_capacidade')
    .select('chave')
    .eq('empresa_id', empresa.id)
  check(
    'capacidade: o god liga; a empresa lê a sua e a outra empresa, não',
    !capGod.error && (capA.data ?? []).length === 1 && (capB.data ?? []).length === 0,
    `${capGod.error?.message ?? ''} A=${capA.data?.length} B=${capB.data?.length}`
  )
  const sigaEng = await fnComo(u.eng.token, 'siga', credSiga)
  const sigaDiag = await fnComo(u.admA.token, 'siga', { acao: 'diagnostico' })
  check(
    'siga: engenheiro não conecta e o diagnóstico é só do god',
    sigaEng.status === 403 && sigaDiag.status === 403,
    `${sigaEng.status} / ${sigaDiag.status}`
  )
  const sigaInterno = await fnComo(u.admA.token, 'siga', { ...credSiga, host: '10.0.0.5' })
  check(
    'siga: endereço de rede interna é recusado antes de conectar',
    sigaInterno.status === 400 && /rede interna/.test(sigaInterno.j?.error ?? ''),
    `${sigaInterno.status} ${sigaInterno.j?.error ?? ''}`
  )
  const segredo = await u.admA.c.rpc('integracao_segredo', {
    _empresa_id: empresa.id,
    _tipo: 'siga'
  })
  const gravar = await u.admA.c.rpc('integracao_gravar', {
    _empresa_id: empresa.id,
    _tipo: 'siga',
    _config: {},
    _segredo: 'x',
    _por: null
  })
  const direto = await u.admA.c.from('integracao').insert({ empresa_id: empresa.id, tipo: 'siga' })
  const coluna = await u.admA.c.from('integracao').select('secret_id').limit(1)
  check(
    'integração: o usuário não lê nem grava a credencial (função, tabela e coluna)',
    !!segredo.error && !!gravar.error && !!direto.error && !!coluna.error,
    `${segredo.error?.code ?? 'leu'} / ${gravar.error?.code ?? 'gravou'} / ${direto.error?.code ?? 'inseriu'} / ${coluna.error?.code ?? 'leu a coluna'}`
  )
  // 0071: vínculo com o SIGA. Precisa da cópia local do SIGA (MySQL com as tabelas pnj_*/cdt_*), informada em
  // E2E_SIGA=host,banco,usuario,senha,projeto. Sem ela, só as regras que não dependem da conexão.
  const vincSem = await u.eng.c.rpc('siga_vincular_obra', {
    _obra_id: obraId,
    _projeto_id: 1,
    _projeto_codigo: 'x'
  })
  check(
    'siga: sem o SIGA conectado a obra não é vinculada',
    !!vincSem.error && /conectado/.test(vincSem.error.message),
    vincSem.error?.message?.slice(0, 80)
  )
  const aplicarUsuario = await u.admA.c.rpc('siga_aplicar_producao', {
    _obra_id: obraId,
    _linhas: []
  })
  const sigaDireto = await u.eng.c.from('acompanhamento_producao').insert({
    obra_id: obraId,
    data: '2026-10-01',
    servico_nome: 'x',
    quantidade: 1,
    origem: 'siga'
  })
  check(
    'siga: o lote do SIGA só entra pelo conector (função fechada e origem recusada)',
    !!aplicarUsuario.error && !!sigaDireto.error,
    `${aplicarUsuario.error?.code ?? 'aplicou'} / ${sigaDireto.error?.message?.slice(0, 50) ?? 'inseriu'}`
  )
  // 0072: usuários do SIGA. O vínculo e o limite de entrada só são gravados pelo servidor.
  const gravarUsu = await u.admA.c.rpc('siga_usuario_gravar', {
    _user_id: eng.id,
    _integracao_id: empresa.id,
    _externo_id: 1,
    _login: 'x',
    _nome: 'x',
    _origem: 'vinculo',
    _projetos: null,
    _por: null
  })
  const liberadoUsu = await u.admA.c.rpc('siga_login_liberado', { _login: 'x', _origem: 'x' })
  const tentativasUsu = await u.admA.c.from('integracao_login_tentativa').select('id').limit(1)
  const insereVinc = await u.admA.c.from('integracao_usuario').insert({
    user_id: eng.id,
    integracao_id: empresa.id,
    externo_id: 1,
    externo_login: 'x',
    externo_nome: 'x'
  })
  check(
    'siga: vínculo de usuário e limite de entrada só pelo servidor (funções e tabelas fechadas)',
    !!gravarUsu.error && !!liberadoUsu.error && !!tentativasUsu.error && !!insereVinc.error,
    `${gravarUsu.error?.code ?? 'gravou'} / ${liberadoUsu.error?.code ?? 'leu'} / ${tentativasUsu.error?.code ?? 'leu a tabela'} / ${insereVinc.error?.code ?? 'inseriu'}`
  )
  const entradaSem = await fetch(`${URL}/functions/v1/siga-login`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: `ninguem-${STAMP}`, senha: 'x' })
  })
  check(
    'siga-login: usuário desconhecido é recusado',
    [401, 404].includes(entradaSem.status),
    String(entradaSem.status)
  )
  // 0074: Carreteiro e Parte Diária do SIGA. O registro dos envios e as viagens que viram produção só pelo conector.
  const docUsu = await u.admA.c.rpc('siga_documento_gravar', {
    _id: obraId,
    _obra_id: obraId,
    _integracao_id: empresa.id,
    _tipo: 'carreteiro',
    _usuario_id: eng.id,
    _capturado_em: null,
    _data: null,
    _payload: {},
    _estado: 'enviado',
    _resposta: {},
    _enviado: {},
    _rotulo: 'x'
  })
  const viagUsu = await u.admA.c.rpc('siga_aplicar_viagens', { _obra_id: obraId, _linhas: [] })
  const docDireto = await u.admA.c.from('integracao_documento').insert({
    id: obraId,
    obra_id: obraId,
    integracao_id: empresa.id,
    tipo: 'carreteiro',
    payload: {},
    estado: 'enviado'
  })
  check(
    'siga: o registro de fichas e as viagens que viram produção só entram pelo conector',
    !!docUsu.error && !!viagUsu.error && !!docDireto.error,
    `${docUsu.error?.code ?? 'gravou'} / ${viagUsu.error?.code ?? 'aplicou'} / ${docDireto.error?.code ?? 'inseriu'}`
  )
  const campoSem = await fnComo(u.eng.token, 'siga-campo', {
    acao: 'carreteiro_catalogo',
    obra_id: obraId
  })
  const campoB = await fnComo(u.admB.token, 'siga-campo', {
    acao: 'carreteiro_catalogo',
    obra_id: obraId
  })
  check(
    'siga-campo: obra sem vínculo é recusada com o motivo, e outra empresa não passa',
    campoSem.status === 400 &&
      campoSem.j?.error?.code === 'OBRA_SEM_VINCULO' &&
      campoB.status === 403,
    `${campoSem.status} ${campoSem.j?.error?.code ?? ''} / ${campoB.status} ${campoB.j?.error?.code ?? ''}`
  )
  // Parte Diária (etapa G2): as mesmas portas da função valem para as ações novas, leitura e envio
  const parteSem = await fnComo(u.eng.token, 'siga-campo', {
    acao: 'parte_diaria_mves',
    obra_id: obraId
  })
  const parteEnvioSem = await fnComo(u.eng.token, 'siga-campo', {
    acao: 'parte_diaria_enviar_mve',
    obra_id: obraId,
    lancamento: {}
  })
  const parteB = await fnComo(u.admB.token, 'siga-campo', {
    acao: 'parte_diaria_contexto',
    obra_id: obraId,
    mve_id: 1
  })
  const parteEnvioB = await fnComo(u.admB.token, 'siga-campo', {
    acao: 'parte_diaria_enviar_epp',
    obra_id: obraId,
    lancamento: {}
  })
  check(
    'siga-campo (Parte Diária): obra sem vínculo é recusada com o motivo, e outra empresa não passa',
    parteSem.status === 400 &&
      parteSem.j?.error?.code === 'OBRA_SEM_VINCULO' &&
      parteEnvioSem.status === 400 &&
      parteEnvioSem.j?.error?.code === 'OBRA_SEM_VINCULO' &&
      parteB.status === 403 &&
      parteEnvioB.status === 403,
    `${parteSem.status} ${parteSem.j?.error?.code ?? ''} / ${parteEnvioSem.status} ${parteEnvioSem.j?.error?.code ?? ''} / ${parteB.status} ${parteB.j?.error?.code ?? ''} / ${parteEnvioB.status} ${parteEnvioB.j?.error?.code ?? ''}`
  )
  if (process.env.E2E_SIGA) {
    const [host, banco, usuario, senha, projeto] = process.env.E2E_SIGA.split(',')
    const con = await fnComo(token, 'siga', {
      acao: 'conectar',
      empresa_id: empresa.id,
      host,
      banco,
      usuario,
      senha
    })
    check(
      'siga: god conecta a cópia local',
      con.status === 200,
      JSON.stringify(con.j).slice(0, 100)
    )
    const projs = await fnComo(u.eng.token, 'siga', { acao: 'projetos', obra_id: obraId })
    const projsB = await fnComo(u.admB.token, 'siga', { acao: 'projetos', obra_id: obraId })
    check(
      'siga: quem planeja a obra lista os projetos; outra empresa, não',
      projs.status === 200 && (projs.j?.projetos ?? []).length > 0 && projsB.status === 403,
      `${projs.status} / ${projsB.status}`
    )
    const vinc = await u.eng.c.rpc('siga_vincular_obra', {
      _obra_id: obraId,
      _projeto_id: Number(projeto),
      _projeto_codigo: 'E2E'
    })
    check('siga: engenheiro da obra vincula ao projeto', !vinc.error, vinc.error?.message)
    const s1 = await fnComo(u.eng.token, 'siga', { acao: 'sincronizar', obra_id: obraId })
    const s2 = await fnComo(u.eng.token, 'siga', { acao: 'sincronizar', obra_id: obraId })
    check(
      'siga: a primeira leitura traz os lançamentos e a segunda não repete',
      s1.j?.resumo?.novos > 0 &&
        s2.j?.resumo?.novos === 0 &&
        s2.j?.resumo?.iguais === s1.j?.resumo?.novos,
      `${JSON.stringify(s1.j?.resumo ?? s1.j).slice(0, 90)} | ${JSON.stringify(s2.j?.resumo ?? s2.j).slice(0, 70)}`
    )
    const pront = await u.eng.c.rpc('obra_prontidao', { _obra_id: obraId })
    const etapaSiga = (pront.data?.etapas ?? []).find((x) => x.chave === 'siga')
    check(
      'siga: serviço sem vínculo aparece como pendência na prontidão da obra',
      etapaSiga?.situacao === 'pendente' &&
        etapaSiga.itens.length > 0 &&
        etapaSiga.rota === '/acompanhamento/siga',
      `${pront.error?.message ?? ''} ${JSON.stringify(etapaSiga ?? null).slice(0, 120)}`
    )
    const pend = await q('vw_siga_pendencias', (t) =>
      t
        .select('tipo, externo_id, externo_nome, lancamentos')
        .eq('obra_id', obraId)
        .eq('tipo', 'servico')
        .order('lancamentos', { ascending: false })
        .limit(1)
    )
    const grupoComp = (
      await q('item_orcamentario', (t) =>
        t
          .select('id')
          .eq('obra_id', obraId)
          .eq('tipo', 'servico_grupo')
          .not('servico_id', 'is', null)
          .limit(1)
      )
    )[0]
    const dp = await u.eng.c.rpc('siga_de_para_salvar', {
      _obra_id: obraId,
      _linhas: [
        {
          tipo: 'servico',
          externo_id: pend[0].externo_id,
          externo_nome: pend[0].externo_nome,
          interno_id: grupoComp.id,
          fator_conversao: 0.5,
          principal: true
        }
      ]
    })
    const ligados = await q('acompanhamento_producao', (t) =>
      t
        .select('id, quantidade, fator_conversao')
        .eq('obra_id', obraId)
        .eq('origem', 'siga')
        .eq('item_orcamentario_id', grupoComp.id)
        .limit(2)
    )
    check(
      'siga: o de-para vale para os lançamentos que já tinham vindo, com o fator',
      !dp.error && ligados.length > 0 && Number(ligados[0].fator_conversao) === 0.5,
      `${dp.error?.message ?? ''} ${ligados.length}`
    )
    // 0080: a medida que vai ao SIGA só existe em serviço com forma de medir (o da obra de teste mede pela quantidade)
    const dpMedida = await u.eng.c.rpc('siga_de_para_salvar', {
      _obra_id: obraId,
      _linhas: [
        {
          tipo: 'servico',
          externo_id: pend[0].externo_id,
          externo_nome: pend[0].externo_nome,
          interno_id: grupoComp.id,
          fator_conversao: 0.5,
          principal: true,
          medida: 'area'
        }
      ]
    })
    const medidaGravada = (
      await q('integracao_de_para', (t) =>
        t
          .select('medida')
          .eq('obra_id', obraId)
          .eq('tipo', 'servico')
          .eq('externo_id', pend[0].externo_id)
      )
    )[0]?.medida
    check(
      'siga: a área como medida do SIGA é recusada em serviço sem largura, e o de-para fica na quantidade (com a lista de avisos)',
      !!dpMedida.error &&
        /largura/.test(dpMedida.error.message) &&
        medidaGravada === 'quantidade' &&
        Array.isArray(dp.data?.avisos),
      `${dpMedida.error?.message?.slice(0, 80) ?? 'gravou'} / ${medidaGravada} / ${JSON.stringify(dp.data ?? null).slice(0, 80)}`
    )
    // 0093: regra do serviço por local. "Fora do orçamento" só no trecho mais usado do serviço: os lançamentos dele saem
    // do serviço e os dos outros trechos ficam; sem a regra, todos voltam ao vínculo geral.
    const cads = await fnComo(u.eng.token, 'siga', { acao: 'cadastros', obra_id: obraId })
    const locPend = (cads.j?.servicos ?? []).find((s) => s.id === pend[0].externo_id)?.locais?.[0]
    const doServico = async () =>
      (
        await q('acompanhamento_producao', (t) =>
          t
            .select('item_orcamentario_id, externo')
            .eq('obra_id', obraId)
            .eq('origem', 'siga')
            .limit(5000)
        )
      ).filter((p) => Number(p.externo?.servico_id) === pend[0].externo_id)
    const regra = await u.eng.c.rpc('siga_de_para_salvar', {
      _obra_id: obraId,
      _linhas: [
        {
          tipo: 'servico',
          externo_id: pend[0].externo_id,
          externo_nome: pend[0].externo_nome,
          externo_local_id: locPend?.id,
          externo_local_nome: 'E2E',
          ignorado: true
        }
      ]
    })
    const comRegra = await doServico()
    const noLocal = comRegra.filter((p) => Number(p.externo?.trecho_id) === locPend?.id)
    const foraDoLocal = comRegra.filter((p) => Number(p.externo?.trecho_id) !== locPend?.id)
    const regraEquipe = await u.eng.c.rpc('siga_de_para_salvar', {
      _obra_id: obraId,
      _linhas: [{ tipo: 'equipe', externo_id: 1, externo_nome: 'x', externo_local_id: locPend?.id }]
    })
    const semRegra = await u.eng.c.rpc('siga_de_para_salvar', {
      _obra_id: obraId,
      _linhas: [
        {
          tipo: 'servico',
          externo_id: pend[0].externo_id,
          externo_local_id: locPend?.id,
          remover: true
        }
      ]
    })
    const depois = await doServico()
    check(
      'siga: regra por local vale só no trecho dela (só serviço tem), e removida volta ao vínculo geral',
      !!locPend &&
        !regra.error &&
        noLocal.length === locPend.lancamentos &&
        noLocal.every((p) => p.item_orcamentario_id === null) &&
        foraDoLocal.every((p) => p.item_orcamentario_id === grupoComp.id) &&
        !!regraEquipe.error &&
        /serviço/.test(regraEquipe.error.message) &&
        !semRegra.error &&
        depois.every((p) => p.item_orcamentario_id === grupoComp.id),
      `${regra.error?.message ?? ''} ${JSON.stringify(locPend ?? null)} ${noLocal.length}/${foraDoLocal.length} ${regraEquipe.error?.message?.slice(0, 40) ?? 'equipe gravou'}`
    )
    const altera = await u.eng.c
      .from('acompanhamento_producao')
      .update({ quantidade: 1 })
      .eq('id', ligados[0].id)
      .select('id')
    const apaga = await u.eng.c
      .from('acompanhamento_producao')
      .delete()
      .eq('id', ligados[0].id)
      .select('id')
    const lancaAqui = await u.eng.c.from('acompanhamento_producao').insert({
      obra_id: obraId,
      data: '2026-10-01',
      item_orcamentario_id: grupoComp.id,
      servico_nome: 'x',
      quantidade: 1
    })
    check(
      'siga: lançamento do SIGA não se altera nem se exclui aqui, e a obra vinculada não recebe lançamento local',
      !!altera.error && !!apaga.error && !!lancaAqui.error && /SIGA/.test(lancaAqui.error.message),
      `${altera.error?.message?.slice(0, 40) ?? 'alterou'} / ${apaga.error?.message?.slice(0, 40) ?? 'apagou'} / ${lancaAqui.error?.message?.slice(0, 50) ?? 'lançou'}`
    )
    const vincB = await u.admB.c.from('integracao_obra').select('obra_id').eq('obra_id', obraId)
    const dpB = await u.admB.c.rpc('siga_de_para_salvar', { _obra_id: obraId, _linhas: [] })
    const dpCli = await u.cli.c.rpc('siga_desvincular_obra', { _obra_id: obraId })
    check(
      'siga: outra empresa não vê o vínculo nem mexe no de-para; o cliente não desvincula',
      (vincB.data ?? []).length === 0 && !!dpB.error && !!dpCli.error,
      `${vincB.data?.length} / ${dpB.error?.code ?? 'gravou'} / ${dpCli.error?.code ?? 'desvinculou'}`
    )
    const usuariosSiga = await fnComo(u.admA.token, 'siga', { acao: 'usuarios' })
    const usuariosEng = await fnComo(u.eng.token, 'siga', { acao: 'usuarios' })
    check(
      'siga: o adm lista os usuários do SIGA; o engenheiro, não',
      usuariosSiga.status === 200 &&
        (usuariosSiga.j?.usuarios ?? []).length > 0 &&
        usuariosEng.status === 403,
      `${usuariosSiga.status} ${usuariosSiga.j?.error ?? ''} / ${usuariosEng.status}`
    )
    const alvoSiga = usuariosSiga.j?.usuarios?.[0]
    const liga = await fnComo(u.admA.token, 'siga', {
      acao: 'vincular_usuario',
      user_id: eng.id,
      externo_id: alvoSiga?.id,
      nome: 'Nome inventado'
    })
    const ligaOutro = await fnComo(u.admA.token, 'siga', {
      acao: 'vincular_usuario',
      user_id: cli.id,
      externo_id: alvoSiga?.id
    })
    const ligaB = await fnComo(u.admB.token, 'siga', {
      acao: 'vincular_usuario',
      user_id: eng.id,
      externo_id: alvoSiga?.id
    })
    const vincLido = await u.eng.c.from('integracao_usuario').select('externo_nome, origem')
    const vincUsuB = await u.admB.c.from('integracao_usuario').select('user_id')
    check(
      'siga: o usuário é ligado com o nome que está no SIGA; um usuário do SIGA não serve a dois; outra empresa não liga nem vê',
      liga.status === 200 &&
        vincLido.data?.[0]?.externo_nome === alvoSiga?.nome &&
        vincLido.data?.[0]?.origem === 'vinculo' &&
        ligaOutro.status === 400 &&
        ligaB.status >= 400 &&
        (vincUsuB.data ?? []).length === 0,
      `${liga.status} ${liga.j?.error ?? ''} / ${JSON.stringify(vincLido.data ?? vincLido.error?.message)} / ${ligaOutro.status} / ${ligaB.status} / ${vincUsuB.data?.length}`
    )
    // 0073: gravação no SIGA (o engenheiro está ligado a um usuário de lá; o adm, não)
    const modoEng = await u.eng.c.rpc('siga_gravacao_definir', {
      _obra_id: obraId,
      _modo: 'ligada'
    })
    const loteUsu = await u.admA.c.rpc('siga_saida_lote', {})
    const concluirUsu = await u.admA.c.rpc('siga_saida_concluir', { _id: 1, _estado: 'enviado' })
    const filaDireta = await u.admA.c.from('integracao_saida').insert({
      obra_id: obraId,
      integracao_id: empresa.id,
      registro_id: obraId,
      operacao: 'gravar'
    })
    check(
      'siga: só o adm muda a gravação; a fila só é escrita pelos gatilhos e lida pelo conector',
      !!modoEng.error && !!loteUsu.error && !!concluirUsu.error && !!filaDireta.error,
      `${modoEng.error?.code ?? 'mudou'} / ${loteUsu.error?.code ?? 'leu'} / ${concluirUsu.error?.code ?? 'concluiu'} / ${filaDireta.error?.code ?? 'inseriu'}`
    )
    const modoSim = await u.admA.c.rpc('siga_gravacao_definir', {
      _obra_id: obraId,
      _modo: 'simulacao'
    })
    const lancaSim = await u.eng.c.rpc('producao_salvar', {
      _registros: [
        {
          obra_id: obraId,
          data: '2026-10-02',
          item_orcamentario_id: grupoComp.id,
          quantidade: 10,
          obs: 'e2e gravação'
        }
      ]
    })
    const envSim = await fnComo(u.eng.token, 'siga', { acao: 'enviar', obra_id: obraId })
    const filaSim = await u.eng.c
      .from('integracao_saida')
      .select('estado, enviado')
      .eq('obra_id', obraId)
    check(
      'siga: em simulação o lançamento entra, a fila guarda a linha (na unidade do SIGA) e nada é gravado',
      !modoSim.error &&
        !lancaSim.error &&
        envSim.j?.resumo?.simulados === 1 &&
        filaSim.data?.[0]?.estado === 'simulado' &&
        Number(filaSim.data[0].enviado?.servico_executado_qtd) === 20,
      `${modoSim.error?.message ?? ''} ${lancaSim.error?.message ?? ''} ${JSON.stringify(envSim.j).slice(0, 110)} ${JSON.stringify(filaSim.data?.[0] ?? filaSim.error?.message).slice(0, 110)}`
    )
    // o que a linha leva do cadastro do SIGA, como o SIGA web grava: a prioridade do serviço no projeto e o material do
    // serviço (com 0,00 quando o lançamento não tem quantidade; nunca um nome de material sem o código)
    const linhaSim = filaSim.data?.[0]?.enviado ?? {}
    const cadSiga = await fnComo(u.eng.token, 'siga', { acao: 'cadastros', obra_id: obraId })
    const servSiga = (cadSiga.j?.servicos ?? []).find(
      (s) => Number(s.id) === Number(linhaSim.servico_executado_id)
    )
    check(
      'siga: a linha leva a prioridade e o material do cadastro de lá (material só com o código, quantidade 0,00 sem lançamento)',
      ['S', 'N'].includes(linhaSim.servico_executado_prioridade) &&
        linhaSim.material_qtd === 0 &&
        (linhaSim.material_id == null) === (linhaSim.material_nome == null) &&
        !!servSiga &&
        (linhaSim.material_nome ?? null) === (servSiga.material ?? null),
      `${linhaSim.servico_executado_prioridade} / ${linhaSim.material_id} ${linhaSim.material_nome} ${linhaSim.material_qtd} / cadastro: ${JSON.stringify(servSiga ?? cadSiga.j?.error ?? null).slice(0, 120)}`
    )
    await u.admA.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'ligada' })
    const semLigacao = await u.admA.c.rpc('producao_salvar', {
      _registros: [
        { obra_id: obraId, data: '2026-10-03', item_orcamentario_id: grupoComp.id, quantidade: 1 }
      ]
    })
    const lancaLig = await u.eng.c.rpc('producao_salvar', {
      _registros: [
        {
          obra_id: obraId,
          data: '2026-10-03',
          item_orcamentario_id: grupoComp.id,
          quantidade: 7,
          obs: 'e2e gravação'
        }
      ]
    })
    const envLig = await fnComo(u.eng.token, 'siga', { acao: 'enviar', obra_id: obraId })
    const gravado = lancaLig.data?.ids?.[0]
      ? await q('acompanhamento_producao', (t) =>
          t.select('id, externo_id').eq('id', lancaLig.data.ids[0])
        )
      : []
    check(
      'siga: com a gravação ligada, quem não está ligado ao SIGA é recusado e o lançamento de quem está vai para lá',
      !!semLigacao.error &&
        /usuário do SIGA/.test(semLigacao.error.message) &&
        envLig.j?.resumo?.enviados === 1 &&
        Number(gravado[0]?.externo_id) > 0,
      `${semLigacao.error?.message?.slice(0, 60) ?? 'lançou'} / ${lancaLig.error?.message ?? ''} ${JSON.stringify(envLig.j).slice(0, 120)} / ${JSON.stringify(gravado)}`
    )
    const apagaLig = gravado[0]
      ? await u.eng.c.from('acompanhamento_producao').delete().eq('id', gravado[0].id).select('id')
      : { error: { message: 'sem lançamento' } }
    const envDel = await fnComo(u.eng.token, 'siga', { acao: 'enviar', obra_id: obraId })
    const filaDel = await u.eng.c
      .from('integracao_saida')
      .select('operacao, estado')
      .eq('obra_id', obraId)
      .eq('operacao', 'excluir')
    const filaB = await u.admB.c.from('integracao_saida').select('id')
    check(
      'siga: excluir aqui vira marca de exclusão no SIGA; outra empresa não vê a fila',
      !apagaLig.error &&
        envDel.j?.resumo?.enviados === 1 &&
        filaDel.data?.[0]?.estado === 'enviado' &&
        (filaB.data ?? []).length === 0,
      `${apagaLig.error?.message ?? ''} ${JSON.stringify(envDel.j).slice(0, 110)} ${JSON.stringify(filaDel.data)} B=${filaB.data?.length}`
    )
    if (lancaSim.data?.ids?.[0])
      await u.eng.c.from('acompanhamento_producao').delete().eq('id', lancaSim.data.ids[0])
    await u.admA.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'desligada' })
    // 0074: modo por módulo, e o catálogo do Carreteiro para quem está ligado ao SIGA
    const modEng = await u.eng.c.rpc('siga_gravacao_definir', {
      _obra_id: obraId,
      _modo: 'simulacao',
      _modulo: 'carreteiro'
    })
    const modAdm = await u.admA.c.rpc('siga_gravacao_definir', {
      _obra_id: obraId,
      _modo: 'simulacao',
      _modulo: 'carreteiro'
    })
    const modos = await q('integracao_obra', (t) =>
      t.select('gravacao, gravacao_carreteiro, gravacao_parte_diaria').eq('obra_id', obraId)
    )
    check(
      'siga: o modo é por módulo (o do Carreteiro muda sem mexer nos outros) e só o adm muda',
      !!modEng.error &&
        !modAdm.error &&
        modos[0]?.gravacao === 'desligada' &&
        modos[0]?.gravacao_carreteiro === 'simulacao' &&
        modos[0]?.gravacao_parte_diaria === 'desligada',
      `${modEng.error?.code ?? 'mudou'} / ${modAdm.error?.message ?? ''} ${JSON.stringify(modos[0] ?? null)}`
    )
    const catCampo = await fnComo(u.eng.token, 'siga-campo', {
      acao: 'carreteiro_catalogo',
      obra_id: obraId
    })
    const catAdm = await fnComo(u.admA.token, 'siga-campo', {
      acao: 'carreteiro_catalogo',
      obra_id: obraId
    })
    check(
      'siga-campo: quem lança na obra e está ligado ao SIGA recebe o catálogo; quem não está ligado, não',
      catCampo.status === 200 &&
        Array.isArray(catCampo.j?.obras) &&
        catCampo.j.modo === 'simulacao' &&
        catAdm.status === 403 &&
        catAdm.j?.error?.code === 'USUARIO_SEM_VINCULO',
      `${catCampo.status} ${JSON.stringify(catCampo.j).slice(0, 120)} / ${catAdm.status} ${catAdm.j?.error?.code ?? ''}`
    )
    // Parte Diária: nasce desligada (o envio é recusado sem ler nem gravar nada no SIGA) e pede usuário ligado ao SIGA
    const parteDesligada = await fnComo(u.eng.token, 'siga-campo', {
      acao: 'parte_diaria_enviar_mve',
      obra_id: obraId,
      lancamento: {
        id: globalThis.crypto.randomUUID(),
        mveId: 1,
        dtMovimentacao: '2026-01-01',
        capturedAt: new Date().toISOString(),
        modo: 'DIA_NOVO',
        linhas: [
          {
            id: globalThis.crypto.randomUUID(),
            obraId: 1,
            servicoExecutadoId: 1,
            medicaoTermino: 1,
            hInicio: '07:00',
            hFim: '08:00'
          }
        ]
      }
    })
    const parteRuim = await fnComo(u.eng.token, 'siga-campo', {
      acao: 'parte_diaria_enviar_epp',
      obra_id: obraId,
      lancamento: { id: 'x' }
    })
    const parteAdm = await fnComo(u.admA.token, 'siga-campo', {
      acao: 'parte_diaria_mves',
      obra_id: obraId
    })
    check(
      'siga-campo (Parte Diária): módulo desligado recusa o envio, corpo malformado não passa e quem não está ligado ao SIGA não lê',
      parteDesligada.status === 403 &&
        parteDesligada.j?.error?.code === 'MODULO_DESLIGADO' &&
        parteRuim.status === 400 &&
        parteRuim.j?.error?.code === 'VALIDATION_ERROR' &&
        parteAdm.status === 403 &&
        parteAdm.j?.error?.code === 'USUARIO_SEM_VINCULO',
      `${parteDesligada.status} ${parteDesligada.j?.error?.code ?? ''} / ${parteRuim.status} ${parteRuim.j?.error?.code ?? ''} / ${parteAdm.status} ${parteAdm.j?.error?.code ?? ''}`
    )
    await u.admA.c.rpc('siga_gravacao_definir', {
      _obra_id: obraId,
      _modo: 'desligada',
      _modulo: 'carreteiro'
    })
    const desfazUsu = await fnComo(u.admA.token, 'siga', {
      acao: 'vincular_usuario',
      user_id: eng.id,
      externo_id: null
    })
    const semVincUsu = await u.eng.c.from('integracao_usuario').select('user_id')
    check(
      'siga: desfazer o vínculo do usuário',
      desfazUsu.status === 200 && (semVincUsu.data ?? []).length === 0,
      `${desfazUsu.status} ${desfazUsu.j?.error ?? ''}`
    )
    const desv = await u.eng.c.rpc('siga_desvincular_obra', { _obra_id: obraId })
    const resto = await q('acompanhamento_producao', (t) =>
      t.select('id').eq('obra_id', obraId).eq('origem', 'siga').limit(1)
    )
    check(
      'siga: desfazer o vínculo tira o espelho da obra',
      !desv.error && resto.length === 0,
      desv.error?.message
    )
    const desc = await fnComo(token, 'siga', { acao: 'desconectar', empresa_id: empresa.id })
    const semCred = await q('integracao', (t) => t.select('id').eq('empresa_id', empresa.id))
    check(
      'siga: desconectar apaga a integração da empresa de teste',
      desc.status === 200 && semCred.length === 0,
      `${desc.status} ${semCred.length}`
    )
  }
  await sb.from('empresa_capacidade').delete().eq('empresa_id', empresa.id)

  // funções do app fechadas para anônimo
  const anon = await novoCliente().rpc('campo_obras')
  check('campo_obras recusa chamada anônima', !!anon.error, anon.error?.message?.slice(0, 60))

  // migração 0053: sem login nada do banco fica exposto; função sensível confere a permissão na obra
  const api = await (await fetch(`${URL}/rest/v1/`, { headers: { apikey: ANON } })).json()
  const exposto = Object.keys(api.paths ?? {}).filter((p) => p !== '/')
  check(
    'sem login a API não expõe tabela nem função',
    !!api.paths && exposto.length === 0,
    exposto.slice(0, 5).join(', ')
  )
  const semLogin = novoCliente()
  const tabAnon = await semLogin.from('obras').select('id').limit(1)
  check('anônimo não lê tabela', !!tabAnon.error, tabAnon.error?.message?.slice(0, 60))
  const sensiveis = [
    ['snapshot_orcamento_atual', { _obra_id: obraId }],
    ['recalcular_orcamento', { _obra_id: obraId }],
    ['trecho_sync_tarefas', { _obra_id: obraId }],
    ['trecho_excluir_quantidades', { _trecho_ids: [tr.id] }],
    ['trecho_quantidades_atual', { _trecho_id: tr.id }],
    ['lb_premissas_diff', { _planejamento_id: plan.id }],
    ['set_recurso_preco_vigente', { _preco_id: np.id }],
    ['obra_prontidao', { _obra_id: obraId }],
    ['obra_definir_aponta_encarregado', { _obra_id: obraId, _aponta: false }],
    ['planejamento_tarefa_dividir_partes', { _tarefa_id: tt.id, _partes: [{ quantidade: 1 }] }],
    [
      'importar_orcamento',
      { _obra_id: obraId, _itens: [], _alocacoes: [], _servicos: [], _opcoes: {} }
    ]
  ]
  for (const [f, a] of sensiveis) {
    const an = await semLogin.rpc(f, a)
    const ou = await u.admB.c.rpc(f, a)
    check(
      `${f}: recusa anônimo e adm de outra empresa`,
      !!an.error && !!ou.error,
      `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'}`
    )
  }
  for (const f of ['recalcular_orcamento', 'lb_premissas_diff', 'obra_prontidao']) {
    const a = sensiveis.find((s) => s[0] === f)[1]
    const daObra = await u.eng.c.rpc(f, a)
    const cliente = await u.cli.c.rpc(f, a)
    check(
      `${f}: engenheiro da obra chama, cliente não`,
      !daObra.error && !!cliente.error,
      daObra.error?.message?.slice(0, 80)
    )
  }
  // 0068: a obra decide se o lançamento aponta o encarregado (quem planeja a obra muda; o catálogo do app leva)
  const apPadrao = await u.eng.c.rpc('campo_catalogo', { _obra_id: obraId })
  const apCliente = await u.cli.c.rpc('obra_definir_aponta_encarregado', {
    _obra_id: obraId,
    _aponta: false
  })
  const apEng = await u.eng.c.rpc('obra_definir_aponta_encarregado', {
    _obra_id: obraId,
    _aponta: false
  })
  const apDepois = await u.eng.c.rpc('campo_catalogo', { _obra_id: obraId })
  check(
    'apontar o encarregado: padrão ligado; o engenheiro da obra desliga, o cliente não, e o catálogo do app acompanha',
    apPadrao.data?.obra?.aponta_encarregado === true &&
      !!apCliente.error &&
      !apEng.error &&
      apDepois.data?.obra?.aponta_encarregado === false,
    `${apPadrao.data?.obra?.aponta_encarregado} / ${apCliente.error?.code ?? 'passou'} / ${apEng.error?.message ?? 'ok'} / ${apDepois.data?.obra?.aponta_encarregado}`
  )
  await u.eng.c.rpc('obra_definir_aponta_encarregado', { _obra_id: obraId, _aponta: true })
  const precoA = await u.admA.c.rpc('receita_preco_em', {
    _receita_id: recBase.id,
    _data: '2026-01-01'
  })
  const precoB = await u.admB.c.rpc('receita_preco_em', {
    _receita_id: recBase.id,
    _data: '2026-01-01'
  })
  check(
    'receita_preco_em: a outra empresa recebe vazio',
    precoA.data != null && !precoB.error && precoB.data == null,
    `A=${precoA.data} B=${precoB.data}`
  )
  const resumoAnon = await semLogin.rpc('trechos_quantidades_resumo', { _obra_id: obraTr.id })
  const resumoB = await u.admB.c.rpc('trechos_quantidades_resumo', { _obra_id: obraTr.id })
  check(
    'trechos_quantidades_resumo: recusa anônimo e a outra empresa recebe vazio',
    !!resumoAnon.error &&
      !resumoB.error &&
      Array.isArray(resumoB.data) &&
      resumoB.data.length === 0,
    `${resumoAnon.error?.code ?? 'passou'} / ${JSON.stringify(resumoB.data)?.slice(0, 60)}`
  )
  const travaB = await u.admB.c.rpc('cadeia_trava_motivo', { _obra_id: obraId })
  check(
    'cadeia_trava_motivo: a outra empresa recebe vazio',
    !travaB.error && travaB.data == null,
    String(travaB.data)
  )

  // engenheiro: libera e revoga obra do apontador, redefine a senha dele; não a de outros
  const lib = await fnComo(u.eng.token, 'grant-obra-permissao', {
    obra_id: obraId,
    user_id: apt.id
  })
  check(
    'engenheiro libera a obra para o apontador',
    lib.status >= 200 && lib.status < 300,
    JSON.stringify(lib.j).slice(0, 100)
  )
  const vis = await u.eng.c.from('obra_permissoes').select('obra_id').eq('user_id', apt.id)
  check(
    'engenheiro vê as obras liberadas ao apontador',
    (vis.data ?? []).some((x) => x.obra_id === obraId),
    vis.error?.message
  )
  const nova = 'Nova-senha-2026-x'
  const red = await fnComo(u.eng.token, 'update-usuario', { id: apt.id, senha: nova })
  check(
    'engenheiro redefine a senha do apontador da obra dele',
    red.status === 200,
    JSON.stringify(red.j).slice(0, 100)
  )
  const comNova = await entrar(apt.email, nova)
  check('apontador entra com a senha redefinida', !!comNova.token, comNova.erro ?? '')
  const outra = await fnComo(u.eng.token, 'update-usuario', { id: admA.id, senha: nova })
  check(
    'engenheiro não redefine a senha de outro papel',
    outra.status === 403,
    String(outra.status)
  )
  const papel = await fnComo(u.eng.token, 'update-usuario', { id: apt.id, role: 'adm' })
  check('engenheiro não muda papel pela função', papel.status === 403, String(papel.status))
  const obrasApt = await comNova.c.rpc('campo_obras')
  check(
    'apontador liberado vê a obra no app',
    (obrasApt.data ?? []).some((o) => o.id === obraId),
    JSON.stringify(obrasApt.error ?? obrasApt.data).slice(0, 120)
  )

  // desativar: sessão aberta perde o acesso e o login é recusado; reativar devolve
  const des = await fnComo(u.admA.token, 'update-usuario', { id: apt.id, ativo: false })
  check('adm desativa o apontador', des.status === 200, JSON.stringify(des.j).slice(0, 100))
  const aberta = await comNova.c.rpc('campo_obras')
  check(
    'sessão aberta do inativo não vê obras',
    !!aberta.error || (aberta.data ?? []).length === 0,
    JSON.stringify(aberta.error ?? aberta.data).slice(0, 100)
  )
  const bloqueado = await entrar(apt.email, nova)
  check('inativo não consegue entrar', !bloqueado.token, bloqueado.erro ?? '')
  await fnComo(u.admA.token, 'update-usuario', { id: apt.id, ativo: true })
  const devolta = await entrar(apt.email, nova)
  check('reativado entra de novo', !!devolta.token, devolta.erro ?? '')
  const rev = await fnComo(u.eng.token, 'revoke-obra-permissao', {
    obra_id: obraId,
    user_id: apt.id
  })
  const semObra = await devolta.c.rpc('campo_obras')
  check(
    'engenheiro revoga e o apontador deixa de ver a obra',
    rev.status === 200 && !(semObra.data ?? []).some((o) => o.id === obraId),
    JSON.stringify(rev.j).slice(0, 80)
  )

  // 0092: senha provisória e troca da própria senha (Edge Function trocar-senha)
  {
    const marca = async (id) =>
      (await q('profiles', (t) => t.select('trocar_senha').eq('id', id).single())).trocar_senha
    const pessoa = await mk('apoio', empresa, { engenheiro_id: eng.id })
    check('criado com senha provisória', (await marca(pessoa.id)) === true)
    const semLoginTroca = await fnComo('x', 'trocar-senha', { senha_nova: 'Qualquer-2026-x' })
    check(
      'trocar-senha recusa sem sessão válida',
      semLoginTroca.status === 401,
      String(semLoginTroca.status)
    )
    const s1 = await entrar(pessoa.email, SENHA)
    const curta = await fnComo(s1.token, 'trocar-senha', { senha_nova: 'curta' })
    check(
      'senha nova curta é recusada',
      curta.status === 400 && curta.j?.code === 'senha_curta',
      JSON.stringify(curta.j)
    )
    const burla = await s1.c
      .from('profiles')
      .update({ trocar_senha: false })
      .eq('id', pessoa.id)
      .select('id')
    check(
      'o usuário não tira a marca direto no banco',
      !!burla.error && (await marca(pessoa.id)) === true,
      burla.error?.message?.slice(0, 60)
    )
    const N1 = 'Minha-senha-2026-a'
    const def = await fnComo(s1.token, 'trocar-senha', { senha_nova: N1 })
    check(
      'no lugar da provisória basta a nova, e a marca sai',
      def.status === 200 && (await marca(pessoa.id)) === false,
      JSON.stringify(def.j)
    )
    check('a provisória deixa de valer', !(await entrar(pessoa.email, SENHA)).token)
    const s2 = await entrar(pessoa.email, N1)
    const semAtual = await fnComo(s2.token, 'trocar-senha', { senha_nova: 'Outra-senha-2026-b' })
    check(
      'trocar sem a senha atual é recusado',
      semAtual.status === 400 && semAtual.j?.code === 'senha_atual_faltando',
      JSON.stringify(semAtual.j)
    )
    const errada = await fnComo(s2.token, 'trocar-senha', {
      senha_atual: 'errada-errada',
      senha_nova: 'Outra-senha-2026-b'
    })
    check(
      'senha atual errada é recusada',
      errada.status === 400 && errada.j?.code === 'senha_atual_errada',
      JSON.stringify(errada.j)
    )
    const igual = await fnComo(s2.token, 'trocar-senha', { senha_atual: N1, senha_nova: N1 })
    check(
      'nova igual à atual é recusada',
      igual.status === 400 && igual.j?.code === 'senha_igual',
      JSON.stringify(igual.j)
    )
    const tro = await fnComo(s2.token, 'trocar-senha', {
      senha_atual: N1,
      senha_nova: 'Outra-senha-2026-b'
    })
    check(
      'troca com a senha atual',
      tro.status === 200 && !!(await entrar(pessoa.email, 'Outra-senha-2026-b')).token,
      JSON.stringify(tro.j)
    )
    const antiga = await s2.c.auth.getUser(s2.token)
    check(
      'trocar a senha encerra as sessões abertas (os outros aparelhos saem)',
      !!antiga.error,
      antiga.error?.message ?? 'continuou'
    )
    const red = await fnComo(u.eng.token, 'update-usuario', { id: pessoa.id, senha: SENHA })
    check(
      'redefinida pelo engenheiro, volta a ser provisória',
      red.status === 200 && (await marca(pessoa.id)) === true,
      JSON.stringify(red.j).slice(0, 80)
    )
    for (const s of [s1, s2]) await s.c.auth.signOut({ scope: 'local' })
  }

  // cliente e outra empresa
  const cliOrc = await u.cli.c.from('item_orcamentario').select('id').eq('obra_id', obraId).limit(1)
  check('cliente não lê o orçamento (preços)', (cliOrc.data ?? []).length === 0)
  const bObra = await u.admB.c.from('obras').select('id').eq('id', obraId)
  check('adm de outra empresa não vê a obra', (bObra.data ?? []).length === 0)
  for (const k of Object.keys(u)) await u[k].c.auth.signOut()
}

// ── 12. Visão estratégica no app (campo_painel, migração 0037): quem vê e se os números batem com o web ─────────
{
  const { createClient: cc } = await import('@supabase/supabase-js')
  const { criarValorizacao, montarComparativoPorServico } =
    await import('../src/features/acompanhamento/lib/valor-agregado-calc')
  const entrar = async (email, senha) => {
    const c = cc(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
    await c.auth.signInWithPassword({ email, password: senha })
    return c
  }
  const SENHA = 'Senha-e2e-2026'
  const mk = (papel, emp, extra = {}) =>
    fn('create-usuario', {
      email: `p12.${papel}.${STAMP}.${Math.random().toString(36).slice(2, 7)}@e2e.local`,
      nome: `${papel} painel`,
      role: papel,
      empresa_id: emp.id,
      password: SENHA,
      ...extra
    })
  const empOutra = await fn('create-empresa', { nome: `Outra do painel ${STAMP}` })
  const eng = await mk('engenheiro', empresa)
  const engSem = await mk('engenheiro', empresa)
  const apt = await mk('apontador', empresa)
  const cli = await mk('cliente', empresa)
  const apo = await mk('apoio', empresa, { engenheiro_id: eng.id })
  const admOutra = await mk('adm', empOutra)
  for (const u of [eng, apt, cli])
    await fn('grant-obra-permissao', { obra_id: obraId, user_id: u.id })
  const painelComo = async (u) =>
    (await entrar(u.email, SENHA)).rpc('campo_painel', { _obra_id: obraId })

  const okEng = await painelComo(eng)
  check(
    'engenheiro com a obra recebe o painel',
    !okEng.error && !!okEng.data?.versao,
    okEng.error?.message
  )
  for (const [nome, u] of [
    ['apontador', apt],
    ['apoio', apo],
    ['cliente', cli],
    ['engenheiro sem a obra', engSem],
    ['adm de outra empresa', admOutra]
  ]) {
    const r = await painelComo(u)
    check(`${nome} não recebe o painel`, !!r.error, r.error?.message?.slice(0, 60))
  }
  const anon = await cc(URL, ANON, { auth: { persistSession: false } }).rpc('campo_painel', {
    _obra_id: obraId
  })
  check('anônimo não recebe o painel', !!anon.error)
  const preco = await (
    await entrar(eng.email, SENHA)
  ).rpc('fn_valor_servico_em', { _grupo_id: obraId, _data: '2026-01-01' })
  check('a função de valor não é chamável direto', !!preco.error)

  const p = okEng.data
  const outra = (await painelComo(eng)).data
  check('versão estável sem mudança de dados', outra?.versao === p.versao)

  // números físicos = view do web
  const pxr = await q('vw_acompanhamento_previsto_x_realizado', (t) =>
    t.select('item_orcamentario_id, qtd_real, qtd_plan, pct_avanco, status').eq('obra_id', obraId)
  )
  const difFis = pxr.filter((r) => {
    const s = p.servicos.find((x) => x.id === r.item_orcamentario_id)
    return (
      !s ||
      Number(s.qtd_real) !== Number(r.qtd_real) ||
      Number(s.qtd_plan) !== Number(r.qtd_plan) ||
      s.status !== r.status
    )
  })
  check(
    'serviços do painel = previsto × realizado do web',
    pxr.length > 0 && difFis.length === 0 && p.servicos.length === pxr.length,
    `${pxr.length} serviços; ${difFis.length} divergentes`
  )
  const [resumo] = await q('vw_acompanhamento_obra_resumo', (t) =>
    t.select('avanco_pct').eq('obra_id', obraId)
  )
  check(
    'avanço físico = dashboard do web',
    Math.abs(Number(p.resumo.avanco) - Number(resumo.avanco_pct)) < 0.00005,
    `${p.resumo.avanco} × ${resumo.avanco_pct}`
  )

  // valor executado e previsto = Valor Agregado do web (mesma regra, com o reajuste da seção 7d)
  const ref = (
    await q('planejamento', (t) =>
      t
        .select('id, travada_em, vigente')
        .eq('obra_id', obraId)
        .eq('is_baseline', true)
        .not('vigente_em', 'is', null)
        .order('vigente', { ascending: false })
        .order('vigente_em', { ascending: false })
        .limit(1)
    )
  )[0]
  const tarefas = await q('vw_planejamento_tarefa_completa', (t) =>
    t.select('*').eq('planejamento_id', ref.id)
  )
  const curvaSRows = await q('vw_acompanhamento_curva_s', (t) =>
    t
      .select('item_orcamentario_id, data, planejado_dia, realizado_dia')
      .eq('obra_id', obraId)
      .limit(20000)
  )
  const itens = await q('item_orcamentario', (t) =>
    t
      .select(
        'id, codigo, descricao, tipo, quantidade, venda_unitaria, quantidade_referencia, unidade, unidade_referencia, custo_unitario_calc'
      )
      .eq('obra_id', obraId)
      .in('tipo', ['servico_grupo', 'receita'])
  )
  const alocs = await q('item_orc_alocacao', (t) =>
    t.select('grupo_id, receita_id, fracao').eq('obra_id', obraId)
  )
  const receitas = new Map(itens.filter((i) => i.tipo === 'receita').map((r) => [r.id, r]))
  const grupos = itens
    .filter((i) => i.tipo === 'servico_grupo')
    .map((g) => ({
      id: g.id,
      codigo: g.codigo ?? '',
      descricao: g.descricao ?? '',
      quantidade_referencia: Number(g.quantidade_referencia ?? 0),
      unidade_referencia: g.unidade_referencia ?? '',
      custo_unitario: Number(g.custo_unitario_calc ?? 0),
      filhos: alocs
        .filter((a) => a.grupo_id === g.id && receitas.has(a.receita_id))
        .map((a) => {
          const c = receitas.get(a.receita_id)
          return {
            id: c.id,
            codigo: c.codigo ?? '',
            descricao: c.descricao ?? '',
            unidade: c.unidade ?? '',
            quantidade: Number(c.quantidade ?? 0) * Number(a.fracao ?? 0),
            venda_unitaria: Number(c.venda_unitaria ?? 0)
          }
        })
    }))
  const rjs = await q('orcamento_reajuste', (t) =>
    t.select('id, data').eq('obra_id', obraId).eq('status', 'aplicado')
  )
  const rjItens = await q('orcamento_reajuste_item', (t) =>
    t
      .select('reajuste_id, receita_id, preco_antes')
      .eq('obra_id', obraId)
      .not('preco_antes', 'is', null)
  )
  const dataDe = new Map(rjs.map((r) => [r.id, r.data]))
  const hist = new Map()
  for (const i of rjItens) {
    const d = dataDe.get(i.reajuste_id)
    if (!d) continue
    hist.set(i.receita_id, [
      ...(hist.get(i.receita_id) ?? []),
      { data: d, preco_antes: Number(i.preco_antes) }
    ])
  }
  for (const a of hist.values()) a.sort((x, y) => (x.data < y.data ? -1 : 1))
  const val = criarValorizacao(grupos, hist, ref.travada_em?.slice(0, 10) ?? null)
  const comp = montarComparativoPorServico({
    tarefas,
    curvaSRows,
    de: '0000-01-01',
    ate: p.hoje,
    valorizacao: val
  })
  const webExec = comp.reduce((a, c) => a + c.projetado, 0)
  const webPrev = comp.reduce((a, c) => a + c.planejado, 0)
  check(
    'reajuste aplicado na obra do teste (paridade com preço do dia)',
    rjs.length > 0,
    `${rjs.length} reajuste(s)`
  )
  check(
    'valor executado = Valor Agregado do web',
    Math.abs(webExec - Number(p.financeiro.executado)) < 0.05 && webExec > 0,
    `web ${webExec.toFixed(2)} × painel ${p.financeiro.executado}`
  )
  check(
    'valor previsto até hoje = Valor Agregado do web',
    Math.abs(webPrev - Number(p.financeiro.previsto)) < 0.05,
    `web ${webPrev.toFixed(2)} × painel ${p.financeiro.previsto}`
  )
  const porServ = comp.filter((c) => {
    const s = p.servicos.find((x) => x.id === c.item_orcamentario_id)
    return (
      !s ||
      Math.abs(Number(s.valor_executado) - c.projetado) >= 0.01 ||
      Math.abs(Number(s.valor_previsto) - c.planejado) >= 0.01
    )
  })
  check('valores por serviço = web', porServ.length === 0, JSON.stringify(porServ.slice(0, 2)))
  check(
    'equipes e encarregados presentes',
    Array.isArray(p.equipes) && Array.isArray(p.encarregados) && p.equipes.length > 0,
    `${p.equipes.length} equipe(s), ${p.encarregados.length} encarregado(s)`
  )

  // meta da produção diária (migração 0094) = produção diária da composição, a mesma da aderência do web
  const prodServ = Object.entries(p.producao?.servicos ?? {})
  const metasWeb = await q('vw_acompanhamento_produtividade_equipe', (t) =>
    t.select('item_orcamentario_id, producao_diaria_meta').eq('obra_id', obraId)
  )
  const difMeta = prodServ.filter(([id, s]) => {
    const w = metasWeb.find((m) => m.item_orcamentario_id === id)
    return !('meta' in s) || (w && Number(w.producao_diaria_meta ?? 0) !== Number(s.meta ?? 0))
  })
  check(
    'produção diária do painel traz a meta da composição (= aderência do web)',
    prodServ.length > 0 && prodServ.some(([, s]) => Number(s.meta) > 0) && difMeta.length === 0,
    `${prodServ.length} serviço(s); ${difMeta.length} divergente(s) ${JSON.stringify(difMeta.slice(0, 2))}`
  )
}

// ── 13. Recurso criado por código na importação de composições (migração 0061) ──────────────────────────────
{
  const c = await rpc('importar_composicoes', {
    _obra_id: obraTr.id,
    _composicoes: [
      { row: 2, codigo: '91', nome: 'SICRO' },
      {
        row: 3,
        codigo: '91.01',
        nome: 'Escavação SICRO',
        unidade: 'm³',
        producao_qtde: 100,
        itens: [
          {
            row: 2,
            grupo: 'EQUIPAMENTO',
            recurso_ref: 'E9571',
            recurso_nome: 'Escavadeira hidráulica',
            recurso_unidade: 'h',
            quantidade: 1,
            horas_dia: 8
          },
          {
            row: 3,
            grupo: 'MO',
            recurso_ref: 'P9824',
            recurso_unidade: 'h',
            quantidade: 1,
            horas_dia: 8
          }
        ]
      }
    ],
    _opcoes: { modo_existente: 'erro' }
  })
  const recs = await q('recurso', (t) =>
    t.select('codigo, nome').eq('obra_id', obraTr.id).in('codigo', ['E9571', 'P9824'])
  )
  const de = (cod) => recs.find((r) => r.codigo === cod)?.nome
  check(
    'composição cria o recurso com o código e o nome da planilha',
    c.ok && de('E9571') === 'Escavadeira hidráulica' && de('P9824') === 'P9824',
    JSON.stringify(recs)
  )
  const r = await rpc('importar_recursos', {
    _obra_id: obraTr.id,
    _linhas: [{ row: 2, grupo: 'MO', codigo: 'P9824', nome: 'Ajudante SICRO', unidade: 'h' }],
    _opcoes: {}
  })
  const depois = await q('recurso', (t) =>
    t.select('nome').eq('obra_id', obraTr.id).eq('codigo', 'P9824')
  )
  check(
    'importação de recursos dá o nome pelo código, sem duplicar',
    r.stats.criados === 0 && depois.length === 1 && depois[0].nome === 'Ajudante SICRO',
    JSON.stringify({ stats: r.stats, erros: r.erros, depois })
  )
}

// ── 19. Permissões por perfil (migração 0089): a matriz da empresa vale no banco, nas funções e nas Edge Functions ─
{
  const { createClient: cc } = await import('@supabase/supabase-js')
  const novoCliente = () =>
    cc(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const entrar = async (email, senha) => {
    const c = novoCliente()
    const { data, error } = await c.auth.signInWithPassword({ email, password: senha })
    if (error) throw new Error(`login ${email}: ${error.message}`)
    return { c, token: data.session.access_token }
  }
  const fnComo = async (tk, name, body) => {
    const r = await fetch(`${URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tk}`, apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {})
    })
    let j = null
    try {
      j = await r.json()
    } catch {
      /* corpo vazio */
    }
    return { status: r.status, j }
  }
  const SENHA = 'Senha-e2e-2026'
  const mk = (papel, emp, extra = {}) =>
    fn('create-usuario', {
      email: `perm.${papel}.${STAMP}.${emp.id.slice(0, 4)}@e2e.local`,
      nome: `${papel} permissões E2E`,
      role: papel,
      empresa_id: emp.id,
      password: SENHA,
      ...extra
    })
  const admP = await mk('adm', empresa)
  const engP = await mk('engenheiro', empresa)
  const apoioP = await mk('apoio', empresa, { engenheiro_id: engP.id })
  const aptP = await mk('apontador', empresa)
  const cliP = await mk('cliente', empresa)
  const empOutra = await fn('create-empresa', { nome: `Permissões Outra ${STAMP}` })
  const admOutra = await mk('adm', empOutra)
  for (const p of [engP, aptP, cliP])
    await fn('grant-obra-permissao', { obra_id: obraId, user_id: p.id })
  const u = {}
  for (const [k, p] of Object.entries({ admP, engP, apoioP, aptP, cliP, admOutra }))
    u[k] = await entrar(p.email, SENHA)
  const niveis = async (k) => (await u[k].c.rpc('minhas_permissoes')).data
  const definir = (celulas) =>
    u.admP.c.rpc('permissoes_salvar', { _empresa_id: empresa.id, _celulas: celulas })
  const PADRAO = {
    engP: {
      orcamento: 'editar',
      planejamento: 'editar',
      acompanhamento: 'editar',
      gerencial: 'equipe'
    },
    apoioP: {
      orcamento: 'ver',
      planejamento: 'ver',
      acompanhamento: 'lancar',
      gerencial: 'nenhum'
    },
    aptP: {
      orcamento: 'nenhum',
      planejamento: 'nenhum',
      acompanhamento: 'lancar',
      gerencial: 'nenhum'
    },
    cliP: {
      orcamento: 'nenhum',
      planejamento: 'nenhum',
      acompanhamento: 'ver',
      gerencial: 'nenhum'
    },
    admP: {
      orcamento: 'editar',
      planejamento: 'editar',
      acompanhamento: 'editar',
      gerencial: 'total'
    }
  }
  const ordenado = (o) =>
    JSON.stringify(
      Object.fromEntries(Object.entries(o ?? {}).sort(([a], [b]) => a.localeCompare(b)))
    )
  const igual = (a, b) => ordenado(a) === ordenado(b)

  // 1. sem configuração, cada perfil recebe o padrão (o comportamento de antes da matriz); o /me também devolve
  const semConfig = {}
  for (const k of Object.keys(PADRAO)) semConfig[k] = await niveis(k)
  const meEng = await fnComo(u.engP.token, 'me')
  check(
    'permissões: sem configuração cada perfil recebe o padrão, e o /me devolve os níveis',
    Object.entries(PADRAO).every(([k, v]) => igual(semConfig[k], v)) &&
      igual(meEng.j?.permissoes, PADRAO.engP),
    JSON.stringify({ semConfig, me: meEng.j?.permissoes })
  )

  // 2. quem não é o administrador da empresa não lê nem muda a matriz; nível ou perfil que não vale é recusado
  const celEng = [{ perfil: 'engenheiro', modulo: 'orcamento', nivel: 'ver' }]
  const anonS = await novoCliente().rpc('permissoes_salvar', {
    _empresa_id: empresa.id,
    _celulas: celEng
  })
  const anonL = await novoCliente().rpc('permissoes_empresa', { _empresa_id: empresa.id })
  const anonN = await novoCliente().rpc('minhas_permissoes')
  const outraS = await u.admOutra.c.rpc('permissoes_salvar', {
    _empresa_id: empresa.id,
    _celulas: celEng
  })
  const outraL = await u.admOutra.c.rpc('permissoes_empresa', { _empresa_id: empresa.id })
  const engS = await u.engP.c.rpc('permissoes_salvar', {
    _empresa_id: empresa.id,
    _celulas: celEng
  })
  const engDireto = await u.engP.c
    .from('empresa_permissao')
    .insert({ empresa_id: empresa.id, perfil: 'engenheiro', modulo: 'orcamento', nivel: 'ver' })
  const admDireto = await u.admP.c
    .from('empresa_permissao')
    .insert({ empresa_id: empresa.id, perfil: 'engenheiro', modulo: 'orcamento', nivel: 'ver' })
  const invalido = await definir([{ perfil: 'apoio', modulo: 'gerencial', nivel: 'equipe' }])
  const aptPerfil = await definir([
    { perfil: 'apontador', modulo: 'acompanhamento', nivel: 'nenhum' }
  ])
  const cliPerfil = await definir([
    { perfil: 'cliente', modulo: 'acompanhamento', nivel: 'nenhum' }
  ])
  const perfilNivelAnon = await novoCliente().rpc('nivel_modulo', { _modulo: 'orcamento' })
  const perfilNivelEng = await u.engP.c.rpc('perfil_nivel', {
    _empresa: empresa.id,
    _perfil: 'engenheiro',
    _modulo: 'orcamento'
  })
  check(
    'permissões: sem login, outra empresa, o engenheiro, gravação direta, nível e perfil que não valem são recusados',
    [
      anonS,
      anonL,
      anonN,
      outraS,
      outraL,
      engS,
      engDireto,
      admDireto,
      invalido,
      aptPerfil,
      cliPerfil,
      perfilNivelAnon,
      perfilNivelEng
    ].every((r) => !!r.error),
    [
      anonS,
      anonL,
      anonN,
      outraS,
      outraL,
      engS,
      engDireto,
      admDireto,
      invalido,
      aptPerfil,
      cliPerfil,
      perfilNivelAnon,
      perfilNivelEng
    ]
      .map((r) => r.error?.code ?? 'passou')
      .join(',')
  )

  // 3. engenheiro visualizador do Orçamento e do Planejamento: lê, mas não grava (tabela, função e Edge Function)
  const s3 = await definir([
    { perfil: 'engenheiro', modulo: 'orcamento', nivel: 'ver' },
    { perfil: 'engenheiro', modulo: 'planejamento', nivel: 'ver' }
  ])
  const n3 = await niveis('engP')
  const itemUpd = await u.engP.c
    .from('item_orcamentario')
    .update({ descricao: 'mudou' })
    .eq('id', wrapper.id)
    .select('id')
  const [recO] = await q('recurso', (t) => t.select('id, nome').eq('obra_id', obraId).limit(1))
  const recUpd = await u.engP.c
    .from('recurso')
    .update({ nome: 'mudou' })
    .eq('id', recO.id)
    .select('id')
  const planIns = await u.engP.c
    .from('planejamento')
    .insert({
      obra_id: obraId,
      nome: 'Plano do visualizador',
      data_referencia_inicio: '2026-11-02'
    })
    .select('id')
  const planCop = await u.engP.c.rpc('planejamento_copiar', {
    _origem_id: plan.id,
    _nome: 'Cópia do visualizador',
    _inicio: null
  })
  const impOrc = await fnComo(u.engP.token, 'import-orcamento', {
    obra_id: obraId,
    itens: [{ codigo: '9.9', descricao: 'x', unidade: 'm', quantidade: 1 }]
  })
  const leItem = await u.engP.c
    .from('item_orcamentario')
    .select('id')
    .eq('obra_id', obraId)
    .limit(1)
  const lePlano = await u.engP.c.from('planejamento').select('id').eq('obra_id', obraId).limit(1)
  const leRec = await u.engP.c.from('recurso').select('id').eq('obra_id', obraId).limit(1)
  check(
    'permissões: engenheiro visualizador do Orçamento e do Planejamento lê, mas não grava (tabela, função e importação)',
    !s3.error &&
      n3.orcamento === 'ver' &&
      n3.planejamento === 'ver' &&
      (itemUpd.error || (itemUpd.data ?? []).length === 0) &&
      (recUpd.error || (recUpd.data ?? []).length === 0) &&
      !!planIns.error &&
      !!planCop.error &&
      impOrc.status === 403 &&
      (leItem.data ?? []).length === 1 &&
      (lePlano.data ?? []).length === 1 &&
      (leRec.data ?? []).length === 1,
    JSON.stringify({
      s3: s3.error?.message,
      n3,
      item: itemUpd.data?.length ?? itemUpd.error?.code,
      rec: recUpd.data?.length ?? recUpd.error?.code,
      plano: planIns.error?.code ?? 'gravou',
      copia: planCop.error?.code ?? 'copiou',
      imp: impOrc.status
    })
  )
  // a Lucratividade (vw_orcamento_consolidado, 0090) roda com a permissão de quem lê: o visualizador e o apoio leem a
  // taxa e o indireto da obra como antes da 0089 e veem o mesmo resultado do administrador
  const colsLucro =
    'custo_total, custo_indireto_total, custo_indireto_standalone, impostos, lucro_liquido'
  const lucroComo = async (c) =>
    (await c.from('vw_orcamento_consolidado').select(colsLucro).eq('obra_id', obraId).single()).data
  const [lucroGod] = await q('vw_orcamento_consolidado', (t) =>
    t.select(colsLucro).eq('obra_id', obraId)
  )
  const lucros = {
    adm: await lucroComo(u.admP.c),
    eng: await lucroComo(u.engP.c),
    apoio: await lucroComo(u.apoioP.c)
  }
  check(
    'permissões: o visualizador do Orçamento e o apoio veem a mesma Lucratividade do administrador',
    Object.values(lucros).every((l) => JSON.stringify(l) === JSON.stringify(lucroGod)),
    JSON.stringify({ god: lucroGod, ...lucros })
  )

  // 4. o mesmo engenheiro continua editor do Acompanhamento: equipe, frente, demanda, programação
  const eqIns = await u.engP.c
    .from('equipe')
    .insert({ obra_id: obraId, nome: `Equipe perm ${STAMP}`, tipo: 'Pavimentação', ordem: 99 })
    .select('id')
    .single()
  const frIns = await u.engP.c
    .from('obra_frente')
    .insert({ obra_id: obraId, nome: `Frente perm ${STAMP}`, layout: 'contagem' })
    .select('id')
    .single()
  const tipoIns = await u.engP.c.rpc('demanda_tipos_salvar', {
    _obra_id: obraId,
    _tipos: [{ nome: `PERM${STAMP}`.slice(0, 20) }]
  })
  const seg = new Date()
  seg.setDate(seg.getDate() + ((8 - seg.getDay()) % 7 || 7))
  const progIns = await u.engP.c.rpc('programacao_salvar', {
    _obra_id: obraId,
    _dados: { inicio: iso(seg) }
  })
  check(
    'permissões: o mesmo engenheiro ainda grava o que é do Acompanhamento (equipe, frente, tipo de demanda, programação)',
    !eqIns.error && !frIns.error && !tipoIns.error && !progIns.error,
    [eqIns.error?.message, frIns.error?.message, tipoIns.error?.message, progIns.error?.message]
      .map((x) => x ?? 'ok')
      .join(' / ')
  )
  if (eqIns.data) await sb.from('equipe').delete().eq('id', eqIns.data.id)
  if (frIns.data) await sb.from('obra_frente').delete().eq('id', frIns.data.id)
  if (progIns.data) await sb.from('programacao_semana').delete().eq('id', progIns.data)
  const tipoCriado = (tipoIns.data ?? []).find((t) => t.nome?.startsWith('PERM'))
  if (tipoCriado)
    await sb.rpc('demanda_tipos_salvar', {
      _obra_id: obraId,
      _tipos: [{ id: tipoCriado.id, remover: true }]
    })

  // 5. lançador: lança, não programa nem cadastra frente, e só altera o que lançou
  await definir([{ perfil: 'engenheiro', modulo: 'acompanhamento', nivel: 'lancar' }])
  const reg = {
    obra_id: obraId,
    data: iso(ontem),
    item_orcamentario_id: wrapper.id,
    equipe_id: eqA.id,
    quantidade: 1,
    obs: `perm-${STAMP}`
  }
  const meuLanc = await u.engP.c.rpc('producao_salvar', {
    _registros: [reg],
    _origem: 'app',
    _importacao_id: null
  })
  const [doGod] = await q('acompanhamento_producao', (t) =>
    t.insert({ ...reg, quantidade: 3 }).select('id')
  )
  const meuId = meuLanc.data?.ids?.[0]
  const altMeu = await u.engP.c
    .from('acompanhamento_producao')
    .update({ quantidade: 2 })
    .eq('id', meuId)
    .select('id')
  const altOutro = await u.engP.c
    .from('acompanhamento_producao')
    .update({ quantidade: 9 })
    .eq('id', doGod.id)
    .select('id')
  const exOutro = await u.engP.c
    .from('acompanhamento_producao')
    .delete()
    .eq('id', doGod.id)
    .select('id')
  const progLanc = await u.engP.c.rpc('programacao_salvar', {
    _obra_id: obraId,
    _dados: { inicio: iso(seg) }
  })
  const frLanc = await u.engP.c
    .from('obra_frente')
    .insert({ obra_id: obraId, nome: `Frente lançador ${STAMP}`, layout: 'contagem' })
  check(
    'permissões: lançador lança, altera o que lançou, não altera o dos outros, não programa nem cadastra frente',
    !meuLanc.error &&
      !!meuId &&
      (altMeu.data ?? []).length === 1 &&
      (altOutro.data ?? []).length === 0 &&
      (exOutro.data ?? []).length === 0 &&
      !!progLanc.error &&
      !!frLanc.error,
    JSON.stringify({
      lanc: meuLanc.error?.message ?? meuId,
      meu: altMeu.data?.length,
      outro: altOutro.data?.length ?? altOutro.error?.code,
      ex: exOutro.data?.length,
      prog: progLanc.error?.code ?? 'gravou',
      frente: frLanc.error?.code ?? 'gravou'
    })
  )
  await sb.from('acompanhamento_producao').delete().in('id', [meuId, doGod.id].filter(Boolean))

  // 6. visualizador do Acompanhamento (o apoio): lê, não lança e o app de campo não mostra a obra
  const appAntes = (await u.apoioP.c.rpc('campo_obras')).data ?? []
  await definir([{ perfil: 'apoio', modulo: 'acompanhamento', nivel: 'ver' }])
  const leProd = await u.apoioP.c
    .from('acompanhamento_producao')
    .select('id')
    .eq('obra_id', obraId)
    .limit(1)
  const lancApoio = await u.apoioP.c.rpc('producao_salvar', {
    _registros: [reg],
    _origem: 'app',
    _importacao_id: null
  })
  const appDepois = (await u.apoioP.c.rpc('campo_obras')).data ?? []
  check(
    'permissões: visualizador do Acompanhamento lê, não lança e a obra some do app de campo',
    (leProd.data ?? []).length === 1 &&
      !!lancApoio.error &&
      appAntes.some((o) => o.id === obraId) &&
      !appDepois.some((o) => o.id === obraId),
    JSON.stringify({
      le: leProd.data?.length,
      lanc: lancApoio.error?.code ?? 'lançou',
      antes: appAntes.length,
      depois: appDepois.length
    })
  )

  // 7. engenheiro sem o Gerencial: não cria usuário, não libera apontador na obra, não mexe na frota
  await definir([{ perfil: 'engenheiro', modulo: 'gerencial', nivel: 'nenhum' }])
  const criaApt = await fnComo(u.engP.token, 'create-usuario', {
    email: `perm.apt2.${STAMP}@e2e.local`,
    nome: 'Apontador 2',
    role: 'apontador',
    empresa_id: empresa.id,
    password: SENHA
  })
  const libera = await fnComo(u.engP.token, 'grant-obra-permissao', {
    obra_id: obraId,
    user_id: aptP.id
  })
  const revoga = await fnComo(u.engP.token, 'revoke-obra-permissao', {
    obra_id: obraId,
    user_id: aptP.id
  })
  const frotaSem = await u.engP.c
    .from('frota_veiculo')
    .insert({ empresa_id: empresa.id, prefixo: `PERM-${STAMP}`, tipo: 'basculante' })
  await definir([{ perfil: 'engenheiro', modulo: 'gerencial', nivel: 'equipe' }])
  const frotaCom = await u.engP.c
    .from('frota_veiculo')
    .insert({ empresa_id: empresa.id, prefixo: `PERM-${STAMP}`, tipo: 'basculante' })
    .select('id')
    .single()
  check(
    'permissões: engenheiro sem o Gerencial não cria usuário, não libera nem revoga apontador e não grava frota; com ele, grava',
    criaApt.status === 403 &&
      libera.status === 403 &&
      revoga.status === 403 &&
      !!frotaSem.error &&
      !frotaCom.error,
    JSON.stringify({
      cria: criaApt.status,
      libera: libera.status,
      revoga: revoga.status,
      sem: frotaSem.error?.code ?? 'gravou',
      com: frotaCom.error?.message ?? 'ok'
    })
  )
  if (frotaCom.data) await sb.from('frota_veiculo').delete().eq('id', frotaCom.data.id)

  // 8. apoio promovido a editor do Planejamento grava o plano
  await definir([{ perfil: 'apoio', modulo: 'planejamento', nivel: 'editar' }])
  const planApoio = await u.apoioP.c
    .from('planejamento')
    .insert({
      obra_id: obraId,
      nome: `Plano do apoio ${STAMP}`,
      data_referencia_inicio: '2026-11-02'
    })
    .select('id')
    .single()
  check(
    'permissões: apoio promovido a editor do Planejamento grava o plano',
    !planApoio.error,
    planApoio.error?.message
  )
  if (planApoio.data) await sb.from('planejamento').delete().eq('id', planApoio.data.id)

  // 9. apontador e cliente não mudam com a configuração dos outros perfis
  const [ap9, cl9] = [await niveis('aptP'), await niveis('cliP')]
  check(
    'permissões: apontador e cliente seguem fixos',
    igual(ap9, PADRAO.aptP) && igual(cl9, PADRAO.cliP),
    JSON.stringify({ ap9, cl9 })
  )

  // 10. voltar ao padrão apaga as linhas: tudo como antes da matriz
  const linhasAntes =
    (
      await u.admP.c
        .from('empresa_permissao')
        .select('perfil, modulo, nivel')
        .eq('empresa_id', empresa.id)
    ).data ?? []
  const volta = await definir([
    { perfil: 'engenheiro', modulo: 'orcamento', nivel: 'editar' },
    { perfil: 'engenheiro', modulo: 'planejamento', nivel: 'editar' },
    { perfil: 'engenheiro', modulo: 'acompanhamento', nivel: 'editar' },
    { perfil: 'apoio', modulo: 'acompanhamento', nivel: 'lancar' },
    { perfil: 'apoio', modulo: 'planejamento', nivel: 'ver' }
  ])
  const linhasDepois =
    (await u.admP.c.from('empresa_permissao').select('perfil').eq('empresa_id', empresa.id)).data ??
    []
  const fim = {}
  for (const k of Object.keys(PADRAO)) fim[k] = await niveis(k)
  check(
    'permissões: voltar ao padrão apaga as linhas e devolve o padrão a todos',
    !volta.error &&
      linhasAntes.length === 5 &&
      linhasDepois.length === 0 &&
      Object.entries(PADRAO).every(([k, v]) => igual(fim[k], v)),
    JSON.stringify({
      erro: volta.error?.message,
      antes: linhasAntes.length,
      depois: linhasDepois.length
    })
  )

  // ── Layout da empresa (migração 0097): link próprio, só o administrador da empresa grava, leitura pelo link ──────
  const slugDe = async (id) =>
    (await sb.from('empresas').select('slug').eq('id', id).single()).data?.slug
  const slug = await slugDe(empresa.id)
  const slugOutra = await slugDe(empOutra.id)
  check(
    'layout: toda empresa nasce com link próprio (/e/<slug>), sem repetir',
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug ?? '') && !!slugOutra && slug !== slugOutra,
    JSON.stringify({ slug, slugOutra })
  )
  const VERSAO = `e2e${STAMP.toLowerCase().replace(/[^a-z0-9]/g, '')}`.slice(0, 32)
  const argsMarca = {
    _empresa_id: empresa.id,
    _nome: 'Construtora Layout E2E',
    _nome_curto: 'Layout',
    _cor: '#E30613',
    _versao: VERSAO,
    _logo: false,
    _logo_escuro: false,
    _icone: false
  }
  const png = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' })
  const caminho = `${empresa.id}/${VERSAO}/icone-192.png`
  const anonM = await novoCliente().rpc('marca_salvar', argsMarca)
  const outraM = await u.admOutra.c.rpc('marca_salvar', argsMarca)
  const engM = await u.engP.c.rpc('marca_salvar', argsMarca)
  const engR = await u.engP.c.rpc('marca_remover', { _empresa_id: empresa.id })
  const admDiretoM = await u.admP.c
    .from('empresa_marca')
    .insert({ empresa_id: empresa.id, nome: 'x', nome_curto: 'x', cor: '#000000', versao: VERSAO })
  const corRuim = await u.admP.c.rpc('marca_salvar', { ...argsMarca, _cor: 'vermelho' })
  const anonAtual = await novoCliente().rpc('marca_atual')
  const upOutra = await u.admOutra.c.storage
    .from('marca')
    .upload(caminho, png, { contentType: 'image/png', upsert: true })
  const upEng = await u.engP.c.storage
    .from('marca')
    .upload(caminho, png, { contentType: 'image/png', upsert: true })
  check(
    'layout: sem login, outra empresa, o engenheiro, gravação direta e cor inválida são recusados (banco e imagens)',
    [anonM, outraM, engM, engR, admDiretoM, corRuim, anonAtual, upOutra, upEng].every(
      (r) => !!r.error
    ),
    [anonM, outraM, engM, engR, admDiretoM, corRuim, anonAtual, upOutra, upEng]
      .map((r) => r.error?.code ?? r.error?.statusCode ?? (r.error ? 'erro' : 'passou'))
      .join(',')
  )

  const upAdm = await u.admP.c.storage
    .from('marca')
    .upload(caminho, png, { contentType: 'image/png', upsert: true })
  const salvo = await u.admP.c.rpc('marca_salvar', argsMarca)
  const atualEng = (await u.engP.c.rpc('marca_atual')).data
  const atualOutra = (await u.admOutra.c.rpc('marca_atual')).data
  const lidaOutra =
    (await u.admOutra.c.from('empresa_marca').select('empresa_id').eq('empresa_id', empresa.id))
      .data ?? []
  const publico = await fetch(`${URL}/functions/v1/marca?slug=${slug}`).then((r) => r.json())
  const manifest = await fetch(`${URL}/functions/v1/marca?slug=${slug}&o=manifest`).then((r) =>
    r.json()
  )
  const imagem = await fetch(`${URL}/storage/v1/object/public/marca/${caminho}`)
  check(
    'layout: o administrador grava; a empresa vê o link e a marca; outra empresa não; a tela de entrada e o manifest leem pelo link',
    !upAdm.error &&
      !salvo.error &&
      salvo.data?.cor === '#e30613' &&
      atualEng?.slug === slug &&
      atualEng?.marca?.nome === 'Construtora Layout E2E' &&
      atualOutra?.slug === slugOutra &&
      atualOutra?.marca === null &&
      lidaOutra.length === 0 &&
      publico?.marca?.versao === VERSAO &&
      manifest?.start_url === `/e/${slug}` &&
      manifest?.short_name === 'Layout' &&
      manifest?.id === '/' &&
      String(manifest?.icons?.[1]?.src ?? '').endsWith(
        `/marca/${empresa.id}/${VERSAO}/icone-192.png`
      ) &&
      imagem.ok,
    JSON.stringify({
      up: upAdm.error?.message,
      salvo: salvo.error?.message,
      atualEng,
      atualOutra,
      publico,
      manifest: manifest?.start_url,
      imagem: imagem.status
    })
  )

  const removido = await u.admP.c.rpc('marca_remover', { _empresa_id: empresa.id })
  await u.admP.c.storage.from('marca').remove([caminho])
  const depoisRem = (await u.engP.c.rpc('marca_atual')).data
  const semLink = await fetch(
    `${URL}/functions/v1/marca?slug=nao-existe-${STAMP.toLowerCase().replace(/[^a-z0-9]/g, '')}`
  )
  const manifestPadrao = await fetch(`${URL}/functions/v1/marca?slug=../x&o=manifest`).then((r) =>
    r.json()
  )
  check(
    'layout: voltar ao padrão tira a marca e mantém o link; link inexistente dá 404 e o manifest cai no padrão',
    !removido.error &&
      depoisRem?.slug === slug &&
      depoisRem?.marca === null &&
      semLink.status === 404 &&
      manifestPadrao?.start_url === '/' &&
      manifestPadrao?.name === 'InfraWork',
    JSON.stringify({
      removido: removido.error?.message,
      depoisRem,
      semLink: semLink.status,
      manifestPadrao: manifestPadrao?.start_url
    })
  )
}

// ── 9. Excluir obra inteira: as travas de exclusão (aditivo aplicado, linha de base, cadeia) não impedem ────────
const recDireto = await sb.from('recurso').delete().eq('obra_id', obraTr.id)
check(
  'fora da exclusão da obra, recurso usado em composição continua protegido',
  !!recDireto.error,
  recDireto.error?.message?.slice(0, 90)
)
const atribuidos = await q('demanda_item', (t) =>
  t
    .select('id')
    .eq('obra_id', obraMed.id)
    .not('equipe_id', 'is', null)
    .not('item_orcamentario_id', 'is', null)
)
check(
  'a obra do organograma chega à exclusão com item de demanda atribuído a uma equipe, com serviço (0112)',
  atribuidos.length >= 1,
  String(atribuidos.length)
)
for (const o of [obraRev, obraTr, obraCampo, obraInd, obraCons, obraProg, obraDia, obraMed]) {
  const del = await fn('delete-obra', { obra_id: o.id })
  const resto = await q('obras', (t) => t.select('id').eq('id', o.id))
  check(
    `excluir obra ${o.codigo} (composições, orçamento, planos)`,
    del.ok === true && resto.length === 0,
    JSON.stringify(del).slice(0, 120)
  )
}

// os tratores da conserva só saem da frota depois das obras em que tinham apelido
const tratores = await sb
  .from('frota_veiculo')
  .delete()
  .in('id', consv.veiculos ?? [])
  .select('id')
check(
  'veículo que foi equipamento de obra sai da frota depois que a obra é excluída',
  (tratores.data ?? []).length === 3,
  tratores.error?.message ?? String(tratores.data?.length)
)
// os da programação (a obra saiu com a semana enviada)
await sb
  .from('frota_veiculo')
  .delete()
  .in('id', prog.veiculos ?? [])
// os do diário de obra (a obra saiu com o diário aprovado)
await sb
  .from('frota_veiculo')
  .delete()
  .in('id', rdo.veiculos ?? [])

console.log(
  `\n${falhas === 0 ? 'TUDO OK' : `${falhas} falha(s)`} — obra ${obra.codigo} (${obraId}) mantida no stack local para inspeção.`
)
process.exit(falhas === 0 ? 0 : 1)
