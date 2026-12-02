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
if (!/127\.0\.0\.1|localhost/.test(URL)) throw new Error(`só contra o stack local (VITE_SUPABASE_URL=${URL})`)
if (!sb) throw new Error('cliente do Supabase não configurado')
const MODELO = new Uint8Array(readFileSync(new globalThis.URL('../src/features/cronograma/motor/modelo/default.dr5', import.meta.url)))
const STAMP = Date.now().toString(36)

const { data: auth, error: authErr } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD })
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
  const g = await rpc('planejamento_gravar_calculo', { _planejamento_id: planejamentoId, _dados: payloadGravacao(e, r) })
  if (!g.ok) throw new Error(`gravar cálculo: ${JSON.stringify(g)}`)
  return r
}
/** "Restaurar como nova linha de base" (orquestrado no cliente): cópia → cálculo → trava. */
async function restaurar(planejamentoId, nome, marcarVigente) {
  const c = await rpc('planejamento_copiar', { _origem_id: planejamentoId, _nome: nome, _inicio: null })
  await calcular(c.novo_id)
  const pr = await rpc('planejamento_promover', { _planejamento_id: c.novo_id, _marcar_vigente: marcarVigente })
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
const obra = await fn('create-obra', { empresa_id: empresa.id, nome: `Obra E2E ${STAMP}`, codigo: `E2E-${STAMP}` })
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
    { row: 7, grupo: 'MATERIAL', codigo: 'MT-01', nome: 'Brita graduada', unidade: 'm³', preco: 85 },
    { row: 8, grupo: 'MATERIAL', codigo: 'MT-02', nome: 'Água', unidade: 'm³', preco: 15 }
  ],
  _opcoes: {}
})
check('importar_recursos', rec.ok && rec.stats.criados === 7, JSON.stringify(rec.stats))
const itensCpu = [
  { row: 2, grupo: 'EQUIPAMENTO', recurso_ref: 'EQ-02', quantidade: 1, horas_dia: 8, consumo_combustivel_lh: 18, indice_produtividade: 0.8 },
  { row: 3, grupo: 'EQUIPAMENTO', recurso_ref: 'EQ-01', quantidade: 1, horas_dia: 8, consumo_combustivel_lh: 12, indice_produtividade: 1 },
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
    { row: 3, codigo: '01.01', nome: 'Base de brita graduada', unidade: 'm³', producao_qtde: 200, itens: itensCpu }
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
    { row: 3, codigo: '01.01', descricao: 'Base de brita graduada', unidade: 'm³', quantidade: 1500, venda_unitaria: 187.5 },
    { row: 4, codigo: '01.02', descricao: 'Sinalização provisória', unidade: 'vb', quantidade: 1, venda_unitaria: 12000 },
    { row: 5, codigo: '02', descricao: 'REVESTIMENTO' },
    { row: 6, codigo: '02.01', descricao: 'Imprimação', unidade: 'm²', quantidade: 1000, venda_unitaria: 10 },
    { row: 7, codigo: '02.02', descricao: 'Pintura de ligação', unidade: 'm²', quantidade: 2000, venda_unitaria: 5 },
    { row: 8, codigo: '02.03', descricao: 'Transp. comercial de material betuminoso', unidade: 'tkm', quantidade: 1000, venda_unitaria: 2 },
    { row: 9, codigo: '02.04', descricao: 'Desmatamento de jazida', unidade: 'vb', quantidade: 1, venda_unitaria: 900 },
    { row: 10, codigo: '02.05', descricao: 'Mobilização parcial', unidade: 'vb', quantidade: 1, venda_unitaria: 1000 },
    { row: 11, codigo: '02.06', descricao: 'Item ainda sem serviço', unidade: 'un', quantidade: 1, venda_unitaria: 500 }
  ],
  alocacoes: [
    { row: 3, codigo: '01.01', criterio: 'percentual', compoe: true, destinos: pct([['Base de brita graduada', 100]]) },
    { row: 4, codigo: '01.02', criterio: 'percentual', compoe: true, destinos: pct([['Sinalização', 100]]) },
    { row: 6, codigo: '02.01', criterio: 'percentual', compoe: true, destinos: pct([['Imprimação', 100]]) },
    { row: 7, codigo: '02.02', criterio: 'percentual', compoe: true, destinos: pct([['Pintura', 100]]) },
    // Rateio B (físico): 300 tkm p/ imprimação, 100 tkm p/ pintura → 75% / 25%
    { row: 8, codigo: '02.03', criterio: 'peso', compoe: false, destinos: pct([['Imprimação', 300], ['Pintura', 100]]) },
    // Rateio A (venda): base = venda das receitas que compõem cada serviço (10.000 / 10.000)
    { row: 9, codigo: '02.04', criterio: 'venda', compoe: false, destinos: pct([['Imprimação', null], ['Pintura', null]]) },
    // percentual com saldo: 60% → saldo 40%
    { row: 10, codigo: '02.05', criterio: 'percentual', compoe: false, destinos: pct([['Pintura', 60]]) }
  ],
  opcoes: {}
})
check(
  'import v4: 8 receitas, 4 serviços, 2 rateios',
  orc.ok && orc.stats.receitas_criadas === 8 && orc.stats.servicos_criados === 4 && orc.stats.receitas_rateadas === 2,
  JSON.stringify(orc.stats)
)
const itensOrc = await q('item_orcamentario', (t) =>
  t
    .select('id, codigo, descricao, tipo, parent_id, unidade_referencia, qtd_ref_modo, quantidade_referencia, venda_total_calc, custo_total_calc, servico_id, custo_unitario_calc')
    .eq('obra_id', obraId)
    .order('codigo')
)
const porCod = Object.fromEntries(itensOrc.map((i) => [i.codigo, i]))
const servico = (nome) => itensOrc.find((i) => i.tipo === 'servico_grupo' && i.descricao === nome)
check('receitas continuam na etapa original (planilha de venda intacta)', porCod['02.03'].parent_id === porCod['02'].id && porCod['01.01'].parent_id === porCod['01'].id)
check('serviços com código S0x, fora da árvore', itensOrc.filter((i) => i.tipo === 'servico_grupo').every((g) => /^S\d+$/.test(g.codigo) && g.parent_id === null))
const impr = servico('Imprimação')
const pint = servico('Pintura')
check('Imprimação: 10.000 + 75% de 2.000 + 50% de 900 = 11.950', Math.abs(Number(impr.venda_total_calc) - 11950) < 0.01, String(impr.venda_total_calc))
check('Pintura: 10.000 + 25% de 2.000 + 50% de 900 + 60% de 1.000 = 11.550', Math.abs(Number(pint.venda_total_calc) - 11050 - 500) < 0.01, String(pint.venda_total_calc))
check('qtd Imprimação herdada da receita que compõe = 1.000 m²', Number(impr.quantidade_referencia) === 1000 && impr.qtd_ref_modo === 'heranca' && impr.unidade_referencia === 'm²', JSON.stringify(impr))
const sinal = servico('Sinalização')
check('Sinalização: 1 vb herdado', Number(sinal.quantidade_referencia) === 1)
const [cons] = await q('vw_orcamento_consolidado', (t) => t.select('venda_total').eq('obra_id', obraId))
const vendaServicos = itensOrc.filter((i) => i.tipo === 'servico_grupo').reduce((a, i) => a + Number(i.venda_total_calc), 0)
check('venda total = planilha de venda (317.650)', Math.abs(Number(cons.venda_total) - 317650) < 0.01, String(cons.venda_total))
check('serviços + saldo (400) + sem serviço (500) = venda total', Math.abs(vendaServicos + 400 + 500 - 317650) < 0.01, String(vendaServicos))

// vínculo com a composição é feito no sistema
await q('item_orcamentario', (t) => t.update({ servico_id: servicoId, unidade_referencia: 'm³' }).eq('id', servico('Base de brita graduada').id).select())
const wrapper = (await q('item_orcamentario', (t) => t.select('id, codigo, custo_unitario_calc, custo_total_calc, servico_id').eq('id', servico('Base de brita graduada').id)))[0]
const semVinculo = sinal
check(
  'serviço Base vinculado à composição: custo ao vivo 128,0172 (sem recalcular)',
  Math.abs(Number(wrapper?.custo_unitario_calc) - 128.0172) < 0.001,
  String(wrapper?.custo_unitario_calc)
)
const [r0101] = await q('item_orcamentario', (t) => t.select('custo_total_calc').eq('obra_id', obraId).eq('codigo', '01.01'))
check('custo do serviço apropriado na receita 01.01', Math.abs(Number(r0101.custo_total_calc) - Number(wrapper.custo_total_calc)) < 0.01, `${r0101.custo_total_calc} vs ${wrapper.custo_total_calc}`)

// atualização automática: muda a quantidade da receita rateada por peso
await q('item_orcamentario', (t) => t.update({ quantidade: 2000 }).eq('obra_id', obraId).eq('codigo', '02.03').select())
const [impr2] = await q('item_orcamentario', (t) => t.select('venda_total_calc').eq('id', impr.id))
check('rateio acompanha a planilha de venda (2.000 tkm → Imprimação 13.450)', Math.abs(Number(impr2.venda_total_calc) - 13450) < 0.01, String(impr2.venda_total_calc))

// receita alocada não pode ser excluída
const delAloc = await sb.from('item_orcamentario').delete().eq('obra_id', obraId).eq('codigo', '02.03')
check('excluir receita alocada é recusado', !!delAloc.error && /remova a alocação/.test(delAloc.error.message), delAloc.error?.message)

// rateio percentual acima de 100% é recusado
const acima = await sb.rpc('salvar_rateio_receita', {
  _receita_id: porCod['02.05'].id,
  _criterio: 'percentual',
  _destinos: [{ grupo_id: pint.id, valor: 70 }, { grupo_id: impr.id, valor: 40 }]
})
check('rateio percentual > 100% é recusado', !!acima.error, acima.error?.message)

// reimportar o mesmo arquivo não duplica
const reimp = await fn('import-orcamento', {
  obra_id: obraId,
  itens: [{ row: 3, codigo: '01.01', descricao: 'Base', unidade: 'm³', quantidade: 1500, venda_unitaria: 187.5 }],
  alocacoes: [{ row: 3, codigo: '01.01', criterio: 'percentual', compoe: true, destinos: pct([['Base de brita graduada', 100]]) }],
  opcoes: {}
})
check(
  'reimportar = pulado (receita e alocação)',
  reimp.ok && reimp.stats.pulados === 1 && reimp.stats.alocacoes_puladas === 1 && reimp.stats.servicos_criados === 0,
  JSON.stringify(reimp.stats)
)

// ── 5. Planejamento: calendário, equipe, tarefas, dependência, cronograma (motor do ApeX) ─────────
const [cal] = await q('calendario', (t) => t.select('id').eq('obra_id', obraId).eq('padrao', true))
check('calendário padrão criado com a obra', !!cal?.id)
await q('calendario_definicao', (t) =>
  t.insert({ calendario_id: cal.id, tipo: 'feriado', nome: 'Finados', data_inicio: '2026-11-02', data_fim: '2026-11-02', todo_ano: false, ordem: 0 }).select()
)
const [eqA] = await q('equipe', (t) => t.insert({ obra_id: obraId, nome: 'Equipe A', tipo: 'Pavimentação', cor: '#3b82f6', ordem: 1 }).select())
await q('equipe', (t) => t.insert({ obra_id: obraId, nome: 'Equipe B', tipo: 'Pavimentação', cor: '#10b981', ordem: 2 }).select())
const [plan] = await q('planejamento', (t) => t.insert({ obra_id: obraId, nome: 'Rev 0', data_referencia_inicio: '2026-11-02' }).select())
const tarSemVinculo = await sb.from('planejamento_tarefa').insert({ planejamento_id: plan.id, item_orcamentario_id: semVinculo.id, quantidade_alocada: 1, ordem: 9, tipo_no: 'tarefa', nivel: 1 })
check('tarefa em agrupamento sem composição é recusada', !!tarSemVinculo.error, tarSemVinculo.error?.message)
check('planejamento criado', !!plan?.id)
const [t1] = await q('planejamento_tarefa', (t) =>
  t.insert({ planejamento_id: plan.id, item_orcamentario_id: wrapper.id, quantidade_alocada: 1000, ordem: 0, tipo_no: 'tarefa', nivel: 1 }).select()
)
await rpc('planejamento_tarefa_equipes_salvar', { _tarefa_id: t1.id, _equipes: [eqA.id] })
let r = await calcular(plan.id)
const [v1] = await q('vw_planejamento_tarefa_completa', (t) =>
  t.select('id, data_inicio, data_fim, duracao_dias_uteis_calc, perfil_semanas, equipes').eq('id', t1.id)
)
console.log('tarefa 1:', { inicio: v1.data_inicio, fim: v1.data_fim, du: v1.duracao_dias_uteis_calc, perfil: v1.perfil_semanas })
check(
  '1.000 m³ a 200/dia (composição): 03/11 → 09/11 (5 d.u., feriado 02/11)',
  v1.data_inicio === '2026-11-03' && v1.data_fim === '2026-11-09' && Number(v1.duracao_dias_uteis_calc) === 5,
  `${v1.data_inicio} → ${v1.data_fim} (${v1.duracao_dias_uteis_calc})`
)
const perfil = Object.fromEntries((v1.perfil_semanas ?? []).map((p) => [p.semana_segunda, Number(p.quantidade_planejada)]))
check('perfil semanal 02/11→800, 09/11→200', Math.abs(perfil['2026-11-02'] - 800) < 1e-6 && Math.abs(perfil['2026-11-09'] - 200) < 1e-6, JSON.stringify(perfil))
check('equipe nomeada na tarefa', (v1.equipes ?? []).some((x) => x.id === eqA.id), JSON.stringify(v1.equipes))

// 2ª tarefa do mesmo serviço: 500 m³ na metade da taxa (coeficiente 0,5 → 100/dia), término-início depois da 1ª
const [t2] = await q('planejamento_tarefa', (t) =>
  t
    .insert({ planejamento_id: plan.id, item_orcamentario_id: wrapper.id, quantidade_alocada: 500, ordem: 1, tipo_no: 'tarefa', nivel: 1, nome_custom: 'Base — 2º trecho', coef_producao: 0.5 })
    .select()
)
await q('planejamento_dependencia', (t) =>
  t.insert({ planejamento_id: plan.id, predecessora_id: t1.id, sucessora_id: t2.id, tipo: 'FS', atraso_min: 0, atraso_max: null, dias_uteis: true }).select()
)
r = await calcular(plan.id)
const [v2] = await q('vw_planejamento_tarefa_completa', (t) => t.select('id, data_inicio, data_fim, duracao_dias_uteis_calc').eq('id', t2.id))
console.log('tarefa 2:', { inicio: v2.data_inicio, fim: v2.data_fim, du: v2.duracao_dias_uteis_calc })
check(
  '500 m³ a 100/dia após a 1ª: 10/11 → 16/11',
  v2.data_inicio === '2026-11-10' && v2.data_fim === '2026-11-16' && Number(v2.duracao_dias_uteis_calc) === 5,
  `${v2.data_inicio} → ${v2.data_fim}`
)
check('fim do projeto 16/11', new Date(r.fimProjeto * 1000).toISOString().slice(0, 10) === '2026-11-16', new Date(r.fimProjeto * 1000).toISOString())
const r2 = calcularPlano(await carregarPlanoEntrada(plan.id), MODELO).resultado
check('ponto fixo: recalcular a partir do banco não muda as datas', [...r.tarefas.values()].every((x) => r2.tarefas.get(x.id)?.inicio === x.inicio && r2.tarefas.get(x.id)?.fim === x.fim))
const estouro = await sb.from('planejamento_tarefa').insert({ planejamento_id: plan.id, item_orcamentario_id: wrapper.id, quantidade_alocada: 1, ordem: 2, tipo_no: 'tarefa', nivel: 1 })
check('Σ tarefas > quantidade do serviço é recusada (1.000 + 500 + 1 > 1.500)', !!estouro.error && /acima do serviço/.test(estouro.error.message), estouro.error?.message)
await q('planejamento_tarefa', (t) => t.update({ prioridade: 510 }).eq('id', t2.id).select())
const promoCedo = await sb.rpc('planejamento_promover', { _planejamento_id: plan.id, _marcar_vigente: null })
check('travar exige o cronograma calculado sobre os dados atuais', !!promoCedo.error, promoCedo.error?.message?.slice(0, 90))
await calcular(plan.id)

// ── 6. Baseline + curva-S planejada ────────────────────────────────────────
const prom = await rpc('planejamento_promover', { _planejamento_id: plan.id, _marcar_vigente: null })
check('travar como linha de base (vigente por padrão)', prom.vigente === true, JSON.stringify(prom))
const curva = await q('vw_acompanhamento_curva_s', (t) =>
  t.select('data, planejado_dia, planejado_acumulado').eq('obra_id', obraId).gte('data', '2026-11-02').lte('data', '2026-11-22').order('data')
)
const planDia = Object.fromEntries(curva.map((c) => [c.data, Number(c.planejado_dia)]))
console.log('curva-S planejado/dia:', planDia)
const soma = (de, ate) => curva.filter((c) => c.data >= de && c.data <= ate).reduce((acc, c) => acc + Number(c.planejado_dia), 0)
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
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const [p1] = await q('acompanhamento_producao', (t) =>
  t
    .insert({ obra_id: obraId, data: iso(ontem), item_orcamentario_id: wrapper.id, equipe_id: eqA.id, encarregado_id: enc.id, quantidade: 180, frente: 'Km 12+300' })
    .select()
)
check('lançamento criado com snapshot do serviço', p1.servico_id === servicoId && p1.unidade === 'm³' && p1.servico_nome?.length > 0, `${p1.servico_nome} ${p1.unidade}`)
const prodSemVinculo = await sb.from('acompanhamento_producao').insert({ obra_id: obraId, data: iso(ontem), item_orcamentario_id: semVinculo.id, quantidade: 1 })
check('produção em agrupamento sem composição é recusada', !!prodSemVinculo.error, prodSemVinculo.error?.message)
const futuro = await sb.from('acompanhamento_producao').insert({ obra_id: obraId, data: '2099-01-01', item_orcamentario_id: wrapper.id, quantidade: 1 })
check('data futura é rejeitada', !!futuro.error, futuro.error?.message?.slice(0, 80))
// migração 0057: equipe sem encarregado informado recebe o encarregado da equipe; escolha explícita fica
await q('equipe', (t) => t.update({ encarregado_id: enc.id }).eq('id', eqA.id).select())
const [enc2] = await q('encarregado', (t) => t.insert({ obra_id: obraId, nome: 'Maria' }).select())
const [pSoEquipe] = await q('acompanhamento_producao', (t) =>
  t.insert({ obra_id: obraId, data: iso(ontem), item_orcamentario_id: wrapper.id, equipe_id: eqA.id, quantidade: 1 }).select()
)
const [pOutroEnc] = await q('acompanhamento_producao', (t) =>
  t.insert({ obra_id: obraId, data: iso(ontem), item_orcamentario_id: wrapper.id, equipe_id: eqA.id, encarregado_id: enc2.id, quantidade: 1 }).select()
)
check('encarregado vem da equipe quando não informado', pSoEquipe.encarregado_id === enc.id && pOutroEnc.encarregado_id === enc2.id, `${pSoEquipe.encarregado_id} / ${pOutroEnc.encarregado_id}`)
await q('acompanhamento_producao', (t) => t.delete().in('id', [pSoEquipe.id, pOutroEnc.id]).select())
// migração 0058: o lote grava tudo ou nada; a edição troca os materiais na mesma transação
const antesLote = await q('acompanhamento_producao', (t) => t.select('id').eq('obra_id', obraId))
const loteRuim = await sb.rpc('producao_salvar', {
  _registros: [
    { obra_id: obraId, data: iso(ontem), item_orcamentario_id: wrapper.id, quantidade: 2, materiais: [{ nome: 'Brita', quantidade: 1 }] },
    { obra_id: obraId, data: '2099-01-01', item_orcamentario_id: wrapper.id, quantidade: 3 }
  ],
  _origem: 'importacao',
  _importacao_id: crypto.randomUUID()
})
const depoisLote = await q('acompanhamento_producao', (t) => t.select('id').eq('obra_id', obraId))
check('lote com uma linha recusada não grava nenhuma', !!loteRuim.error && depoisLote.length === antesLote.length, loteRuim.error?.message?.slice(0, 60))
const okLote = await rpc('producao_salvar', {
  _registros: [{ obra_id: obraId, data: iso(ontem), item_orcamentario_id: wrapper.id, quantidade: 2, materiais: [{ nome: 'Brita', quantidade: 1 }] }],
  _origem: 'app'
})
const idLote = okLote.ids[0]
const editRuim = await sb.rpc('producao_salvar', {
  _registros: [{ id: idLote, obra_id: obraId, data: '2099-01-01', item_orcamentario_id: wrapper.id, quantidade: 2, materiais: [] }],
  _origem: 'app'
})
const matsDepois = await q('acompanhamento_producao_material', (t) => t.select('nome').eq('producao_id', idLote))
check('edição recusada não apaga os materiais', !!editRuim.error && matsDepois.length === 1, `${matsDepois.length} material(is)`)
await q('acompanhamento_producao', (t) => t.delete().eq('id', idLote).select())
await q('encarregado', (t) => t.delete().eq('id', enc2.id).select())
await q('equipe', (t) => t.update({ encarregado_id: null }).eq('id', eqA.id).select())
const [pe] = await q('vw_acompanhamento_producao_enriquecida', (t) =>
  t
    .select('qtd, qtd_convertida, equipe_display_nome, encarregado_display_nome, servico_display_nome, servico_grupo_codigo, tarefa_baseline_id, fotos_count, origem')
    .eq('id', p1.id)
)
console.log('produção enriquecida:', pe)
check(
  'view enriquecida resolve equipe/encarregado/item',
  pe.equipe_display_nome === 'Equipe A' && pe.encarregado_display_nome === 'João' && pe.servico_grupo_codigo === wrapper.codigo && pe.fotos_count === 0
)
const [pr] = await q('vw_acompanhamento_previsto_x_realizado', (t) =>
  t.select('qtd_real, qtd_plan, status, codigo').eq('obra_id', obraId).eq('item_orcamentario_id', wrapper.id)
)
check('previsto × realizado: qtd_real = 180', Number(pr?.qtd_real) === 180, JSON.stringify(pr))
const dash = await fn('acompanhamento-dashboard-resumo', { obra_id: obraId, periodo_dias: 30 })
check('dashboard-resumo', dash.ok && dash.resumo?.lancamentos_total === 1, JSON.stringify({ lanc: dash.resumo?.lancamentos_total, ultimo: dash.resumo?.ultimo_lancamento_em }))
const alertas = await fn('acompanhamento-alertas-recalcular', { obra_id: obraId })
check('alertas-recalcular', alertas.ok !== false, JSON.stringify(alertas).slice(0, 160))
const fotos = await fn('acompanhamento-fotos-listar', { obra_id: obraId, filtros: { producao_id: p1.id }, page: 0, page_size: 10, with_urls: false })
check('fotos-listar (vazio)', fotos.ok && fotos.total === 0)

// ── 7b. Linha de base vigente, trava da cadeia e premissas ─────────────────
const recRec = (await q('item_orcamentario', (t) => t.select('id, quantidade').eq('obra_id', obraId).eq('codigo', '01.01')))[0]
const travado = await sb.from('item_orcamentario').update({ quantidade: 1600 }).eq('id', recRec.id)
check('com vigente, o orçamento fica travado', !!travado.error && /Orçamento travado/.test(travado.error.message), travado.error?.message)
const [diesel] = await q('recurso', (t) => t.select('id').eq('obra_id', obraId).eq('nome', 'Diesel S10'))
const precoTravado = await sb.from('recurso_preco').insert({ recurso_id: diesel.id, custo_unitario: 6.5, vigencia_inicio: '2026-10-01', is_vigente: false })
check('com vigente, preço de recurso fica travado', !!precoTravado.error, precoTravado.error?.message)

await rpc('desmarcar_vigente', { _obra_id: obraId })
const motivo1 = await rpc('cadeia_trava_motivo', { _obra_id: obraId })
check('sem vigente e sem plano em edição: continua travado', /plano em edição/.test(motivo1 ?? ''), motivo1)
const ref1 = await rpc('planejamento_referencia', { _obra_id: obraId })
check('sem vigente: a última vigente segue como referência provisória', ref1 === plan.id)

const copia = await rpc('planejamento_copiar', { _origem_id: plan.id, _nome: 'Rev 1 (edição)', _inicio: null })
const rc = await calcular(copia.novo_id)
const datasCopia = await q('planejamento_tarefa', (t) => t.select('quantidade_alocada, inicio_em, fim_em').eq('planejamento_id', copia.novo_id).eq('tipo_no', 'tarefa'))
const datasLb = await q('planejamento_tarefa', (t) => t.select('quantidade_alocada, inicio_em, fim_em').eq('planejamento_id', plan.id).eq('tipo_no', 'tarefa'))
const chaveDatas = (l) => l.map((x) => `${Number(x.quantidade_alocada)}|${x.inicio_em}|${x.fim_em}`).sort().join(';')
check('cópia calculada = linha de base (mesmas datas)', rc.tarefas.size === 2 && chaveDatas(datasCopia) === chaveDatas(datasLb), chaveDatas(datasCopia))
const motivo2 = await rpc('cadeia_trava_motivo', { _obra_id: obraId })
check('com plano em edição: cadeia editável', motivo2 === null, String(motivo2))
const dup = await sb.from('planejamento').insert({ obra_id: obraId, nome: 'Outro', data_referencia_inicio: '2026-11-02' })
check('só 1 plano em edição por obra', !!dup.error, dup.error?.message?.slice(0, 80))

const [np] = await q('recurso_preco', (t) => t.insert({ recurso_id: diesel.id, custo_unitario: 6.5, vigencia_inicio: '2026-10-01', is_vigente: false }).select())
await rpc('set_recurso_preco_vigente', { _preco_id: np.id })
const [baseViva] = await q('item_orcamentario', (t) => t.select('custo_unitario_calc').eq('id', wrapper.id))
check('preço do diesel → custo do serviço ao vivo (128,0172 → 128,3340)', Math.abs(Number(baseViva.custo_unitario_calc) - 128.334) < 0.0001, String(baseViva.custo_unitario_calc))
const [lbT1] = await q('vw_planejamento_tarefa_completa', (t) => t.select('custo_unit_snapshot').eq('id', t1.id))
const [edT1] = await q('vw_planejamento_tarefa_completa', (t) => t.select('custo_unit_snapshot').eq('planejamento_id', copia.novo_id).eq('quantidade_alocada', 1000))
check(
  'linha de base mantém a premissa (128,0172); plano em edição acompanha (128,3340)',
  Math.abs(Number(lbT1.custo_unit_snapshot) - 128.0172) < 0.0001 && Math.abs(Number(edT1.custo_unit_snapshot) - 128.334) < 0.0001,
  `${lbT1.custo_unit_snapshot} / ${edT1.custo_unit_snapshot}`
)
const [edPlan] = await q('planejamento', (t) => t.select('recalculo_pendente').eq('id', copia.novo_id))
check('plano em edição marcado para recalcular o cronograma', edPlan.recalculo_pendente === true)
const diff = await rpc('lb_premissas_diff', { _planejamento_id: plan.id })
check('premissas da LB mudaram (custo unitário)', diff.mudou && diff.itens.some((i) => i.custo_unit), JSON.stringify(diff.itens?.[0]))
const vigErr = await sb.rpc('marcar_vigente', { _planejamento_id: plan.id })
check('LB com premissas mudadas não volta a ser vigente', !!vigErr.error && /premissas/.test(vigErr.error.message), vigErr.error?.message)

let restErr = null
try {
  await restaurar(plan.id, 'Rev 0 restaurada', null)
} catch (e) {
  restErr = e.message
}
check('restaurar exige não haver plano em edição', /plano em edição/.test(restErr ?? ''), restErr?.slice(0, 120))
await q('planejamento', (t) => t.delete().eq('id', copia.novo_id).select())
const rest = await restaurar(plan.id, 'Rev 0 restaurada', true)
const diffNova = await rpc('lb_premissas_diff', { _planejamento_id: rest.novo_id })
const diffVelha = await rpc('lb_premissas_diff', { _planejamento_id: plan.id })
const lbs = await q('planejamento', (t) => t.select('id, vigente').eq('obra_id', obraId).eq('is_baseline', true))
check(
  'restaurar como nova LB: nova vigente em dia, antiga intacta',
  rest.vigente && !diffNova.mudou && diffVelha.mudou && lbs.length === 2 && lbs.find((l) => l.vigente)?.id === rest.novo_id,
  JSON.stringify({ nova: diffNova.mudou, velha: diffVelha.mudou, lbs: lbs.length })
)
const delVig = await sb.from('planejamento').delete().eq('id', rest.novo_id)
check('linha de base vigente não pode ser excluída', !!delVig.error, delVig.error?.message?.slice(0, 80))

// ── 7c. Aditivo com plano vigente: Planilha Inicial, supressão × executado ──
const [vendaAntesAd] = await q('vw_orcamento_consolidado', (t) => t.select('venda_total').eq('obra_id', obraId))
const [ad1] = await q('orcamento_aditivo', (t) => t.insert({ obra_id: obraId, data: '2026-12-01', descricao: 'E2E aditivo 1' }).select())
const recBase = (await q('item_orcamentario', (t) => t.select('id, quantidade').eq('obra_id', obraId).eq('codigo', '01.01')))[0]
await q('orcamento_aditivo_item', (t) =>
  t
    .insert([
      { aditivo_id: ad1.id, obra_id: obraId, ordem: 0, tipo: 'quantidade', receita_id: recBase.id, codigo: '01.01', quantidade_nova: 1800 },
      {
        aditivo_id: ad1.id, obra_id: obraId, ordem: 1, tipo: 'novo', codigo: '01.03', descricao: 'Transporte adicional de brita',
        unidade: 'tkm', quantidade_nova: 1000, venda_unitaria: 2,
        alocacao: { criterio: 'percentual', compoe: false, destinos: [{ grupo_id: wrapper.id, valor: 100 }] }
      },
      { aditivo_id: ad1.id, obra_id: obraId, ordem: 2, tipo: 'novo', codigo: '02.07', descricao: 'Item novo em saldo', unidade: 'un', quantidade_nova: 2, venda_unitaria: 300 }
    ])
    .select()
)
const apl = await rpc('aplicar_aditivo', { _aditivo_id: ad1.id })
check(
  'aditivo aplicado com plano vigente: Δ venda = 300×187,50 + 1.000×2 + 2×300 = 58.850',
  apl.ok && Math.abs(apl.venda_depois - apl.venda_antes - 58850) < 0.01 && Math.abs(apl.venda_antes - Number(vendaAntesAd.venda_total)) < 0.01,
  JSON.stringify(apl)
)
const [ini] = await q('orcamento_planilha_inicial', (t) => t.select('snapshot').eq('obra_id', obraId))
const iniBase = ini?.snapshot?.itens?.find((i) => i.codigo === '01.01')
check('Planilha Inicial arquivada com a quantidade original (1.500)', Number(iniBase?.quantidade) === 1500, String(iniBase?.quantidade))
const [baseAd] = await q('item_orcamentario', (t) => t.select('quantidade_referencia, venda_total_calc').eq('id', wrapper.id))
check(
  'serviço Base: qtd 1.800 (compõe) e venda 1.800×187,50 + 1.000×2 = 339.500',
  Number(baseAd.quantidade_referencia) === 1800 && Math.abs(Number(baseAd.venda_total_calc) - 339500) < 0.01,
  JSON.stringify(baseAd)
)
const novoSaldo = (await q('item_orcamentario', (t) => t.select('id, aditivo_id').eq('obra_id', obraId).eq('codigo', '02.07')))[0]
check('item novo nasce com aditivo_id', novoSaldo?.aditivo_id === ad1.id)
await rpc('alocar_receitas', { _grupo_id: wrapper.id, _receita_ids: [novoSaldo.id] })
const nAlocNovo = (await q('item_orc_alocacao', (t) => t.select('id').eq('receita_id', novoSaldo.id))).length
check('com vigente, receita de aditivo pode ser agrupada', nAlocNovo === 1)
const recOutra = (await q('item_orcamentario', (t) => t.select('id').eq('obra_id', obraId).eq('codigo', '02.06')))[0]
const alocTravada = await sb.rpc('alocar_receitas', { _grupo_id: wrapper.id, _receita_ids: [recOutra.id] })
check('com vigente, receita original continua travada', !!alocTravada.error, alocTravada.error?.message?.slice(0, 90))
const diffAd = await rpc('lb_premissas_diff', { _planejamento_id: rest.novo_id })
check('LB vigente acusa premissas mudadas pelo aditivo (quantidade)', diffAd.mudou && diffAd.itens.some((i) => i.quantidade), JSON.stringify(diffAd.itens?.[0]?.quantidade))

const [ad2] = await q('orcamento_aditivo', (t) => t.insert({ obra_id: obraId, data: '2026-12-15', descricao: 'E2E supressão' }).select())
await q('orcamento_aditivo_item', (t) =>
  t.insert({ aditivo_id: ad2.id, obra_id: obraId, tipo: 'quantidade', receita_id: recBase.id, codigo: '01.01', quantidade_nova: 100 }).select()
)
const sup = await sb.rpc('aplicar_aditivo', { _aditivo_id: ad2.id })
check('supressão abaixo do executado é recusada (100 < 180)', !!sup.error && /abaixo do executado/.test(sup.error.message), sup.error?.message)

await rpc('desmarcar_vigente', { _obra_id: obraId })
const copia2 = await rpc('planejamento_copiar', { _origem_id: rest.novo_id, _nome: 'Rev 2 (edição)', _inicio: null })
const direta = await sb.from('item_orcamentario').update({ quantidade: 1900 }).eq('id', recBase.id)
check('depois do 1º aditivo, a planilha de venda não aceita edição direta', !!direta.error && /só muda por aditivo/.test(direta.error.message), direta.error?.message)
await q('planejamento', (t) => t.delete().eq('id', copia2.novo_id).select())

// ── 7d. Reajuste anual por grupos (prospectivo) ────────────────────────────
const [rj1] = await q('orcamento_reajuste', (t) => t.insert({ obra_id: obraId, data: '2026-12-01', descricao: 'E2E reajuste 1' }).select())
const [gr1] = await q('orcamento_reajuste_grupo', (t) => t.insert({ reajuste_id: rj1.id, obra_id: obraId, nome: 'Pavimentação', indice_anterior: 100, indice_atual: 110 }).select())
await q('orcamento_reajuste_item', (t) => t.insert({ reajuste_id: rj1.id, obra_id: obraId, receita_id: recBase.id, grupo_id: gr1.id }).select())
const semBase = await sb.rpc('aplicar_reajuste', { _reajuste_id: rj1.id })
check('reajuste exige data-base do orçamento', !!semBase.error && /data-base/.test(semBase.error.message), semBase.error?.message)
await rpc('definir_data_base', { _obra_id: obraId, _data: '2026-01-15' })
const cedo = await sb.rpc('aplicar_reajuste', { _reajuste_id: rj1.id })
check('1º reajuste só 12 meses após a data-base', !!cedo.error && /12 meses/.test(cedo.error.message), cedo.error?.message)
await q('orcamento_reajuste', (t) => t.update({ data: '2027-01-15' }).eq('id', rj1.id).select())
const rjOk = await rpc('aplicar_reajuste', { _reajuste_id: rj1.id })
check(
  'reajuste de 10% em 01.01: Δ venda = 1.800 × 18,75 = 33.750 (mesmo com vigente/aditivo)',
  rjOk.ok && Math.abs(rjOk.venda_depois - rjOk.venda_antes - 33750) < 0.01,
  JSON.stringify(rjOk)
)
const precoAntes = await rpc('receita_preco_em', { _receita_id: recBase.id, _data: '2027-01-14' })
const precoDepois = await rpc('receita_preco_em', { _receita_id: recBase.id, _data: '2027-01-15' })
check('preço por data: 187,50 até 14/01/2027 e 206,25 a partir de 15/01/2027', Number(precoAntes) === 187.5 && Number(precoDepois) === 206.25, `${precoAntes} / ${precoDepois}`)
const [rj2] = await q('orcamento_reajuste', (t) => t.insert({ obra_id: obraId, data: '2027-06-01' }).select())
const [gr2] = await q('orcamento_reajuste_grupo', (t) => t.insert({ reajuste_id: rj2.id, obra_id: obraId, nome: 'Pavimentação', indice_anterior: 110, indice_atual: 115 }).select())
await q('orcamento_reajuste_item', (t) => t.insert({ reajuste_id: rj2.id, obra_id: obraId, receita_id: recBase.id, grupo_id: gr2.id }).select())
const intervalo = await sb.rpc('aplicar_reajuste', { _reajuste_id: rj2.id })
check('2º reajuste só 12 meses após o 1º', !!intervalo.error && /12 meses do anterior/.test(intervalo.error.message), intervalo.error?.message)
const baseFixa = await sb.rpc('definir_data_base', { _obra_id: obraId, _data: '2026-02-01' })
check('data-base não muda depois de reajuste aplicado', !!baseFixa.error)
// migração 0060: cópia de reajuste numa transação (índice anterior = atual do copiado, mesma classificação)
const rj3 = await rpc('reajuste_criar', { _obra_id: obraId, _data: '2028-01-15', _descricao: 'E2E cópia', _copiar_de: rj1.id })
const gr3 = await q('orcamento_reajuste_grupo', (t) => t.select('id, nome, indice_anterior, indice_atual').eq('reajuste_id', rj3))
const it3 = await q('orcamento_reajuste_item', (t) => t.select('receita_id, grupo_id').eq('reajuste_id', rj3))
check(
  'cópia de reajuste traz grupos e classificação',
  gr3.length === 1 && Number(gr3[0].indice_anterior) === 110 && it3.length === 1 && it3[0].grupo_id === gr3[0].id && it3[0].receita_id === recBase.id,
  JSON.stringify({ gr3, it3 })
)
const copiaRuim = await sb.rpc('reajuste_criar', { _obra_id: obraId, _data: '2028-02-01', _copiar_de: crypto.randomUUID() })
const rascunhos = await q('orcamento_reajuste', (t) => t.select('id').eq('obra_id', obraId).eq('data', '2028-02-01'))
check('cópia recusada não deixa rascunho', !!copiaRuim.error && rascunhos.length === 0, copiaRuim.error?.message)
await q('orcamento_reajuste', (t) => t.delete().eq('id', rj3).select())
const [eqB] = await q('equipe', (t) => t.insert({ obra_id: obraId, nome: 'Equipe ordem E2E', tipo: 'Terraplenagem', ordem: 2 }).select())
const nOrd = await rpc('equipes_ordenar', { _obra_id: obraId, _ids: [eqB.id, eqA.id] })
const ordens = await q('equipe', (t) => t.select('id, ordem').in('id', [eqA.id, eqB.id]))
check('equipes reordenadas num único pedido (conta só as que mudaram)', nOrd === 1 && ordens.find((e) => e.id === eqB.id)?.ordem === 0 && ordens.find((e) => e.id === eqA.id)?.ordem === 1, JSON.stringify(ordens))
await q('equipe', (t) => t.delete().eq('id', eqB.id).select())

// ── 8. Rateio por peso na importação (obra sem planejamento) ───────────────
const obraRev = await fn('create-obra', { empresa_id: empresa.id, nome: `Obra rateio ${STAMP}`, codigo: `RAT-${STAMP}` })
await fn('import-orcamento', {
  obra_id: obraRev.id,
  itens: [
    { row: 2, codigo: '01', descricao: 'REVESTIMENTO' },
    { row: 3, codigo: '01.01', descricao: 'Imprimação', unidade: 'm²', quantidade: 1000, venda_unitaria: 10 },
    { row: 4, codigo: '01.02', descricao: 'Pintura', unidade: 'm²', quantidade: 2000, venda_unitaria: 5 },
    { row: 5, codigo: '01.03', descricao: 'Transp. betuminoso', unidade: 'tkm', quantidade: 1000, venda_unitaria: 2 }
  ],
  alocacoes: [
    { row: 3, codigo: '01.01', criterio: 'percentual', compoe: true, destinos: [{ servico: 'Imprimação', valor: 100 }] },
    { row: 4, codigo: '01.02', criterio: 'percentual', compoe: true, destinos: [{ servico: 'Pintura', valor: 100 }] },
    { row: 5, codigo: '01.03', criterio: 'peso', compoe: false, destinos: [{ servico: 'Imprimação', valor: 3 }, { servico: 'Pintura', valor: 1 }] }
  ],
  opcoes: {}
})
const vendaServ = async () =>
  Object.fromEntries(
    (await q('item_orcamentario', (t) => t.select('descricao, venda_total_calc').eq('obra_id', obraRev.id).eq('tipo', 'servico_grupo'))).map((g) => [g.descricao, Number(g.venda_total_calc)])
  )
const vendas = await vendaServ()
const nAloc = (await q('item_orc_alocacao', (t) => t.select('id').eq('obra_id', obraRev.id))).length
check(
  'rateio por peso 3:1 do transporte (Imprimação 11.500 · Pintura 10.500)',
  nAloc === 4 && vendas['Imprimação'] === 11500 && vendas['Pintura'] === 10500,
  JSON.stringify({ vendas, nAloc })
)
const semTabela = await sb.from('revisao_orcamento').select('id').limit(1)
check('módulo antigo de revisões do orçamento removido', !!semTabela.error, semTabela.error?.message)

// ── 9. Trecho e quantidades por local (obra própria) ───────────────────────
const obraTr = await fn('create-obra', { empresa_id: empresa.id, nome: `Obra trecho ${STAMP}`, codigo: `TR-${STAMP}` })
await rpc('importar_recursos', { _obra_id: obraTr.id, _linhas: [
  { row: 2, grupo: 'MO', codigo: 'MO-01', nome: 'Servente', unidade: 'h', preco: 12.5 },
  { row: 3, grupo: 'MVE', codigo: 'EQ-01', nome: 'Rolo pé de carneiro', unidade: 'h', preco: 95 },
  { row: 4, grupo: 'COMBUSTIVEL', codigo: 'CB-01', nome: 'Diesel S10', unidade: 'L', preco: 6.2 }
], _opcoes: {} })
const compTr = await rpc('importar_composicoes', { _obra_id: obraTr.id, _composicoes: [
  { row: 2, codigo: '01', nome: 'PAVIMENTAÇÃO' },
  { row: 3, codigo: '01.01', nome: 'Base', unidade: 'm³', producao_qtde: 100, itens: [
    { row: 2, grupo: 'EQUIPAMENTO', recurso_ref: 'EQ-01', quantidade: 1, horas_dia: 8, consumo_combustivel_lh: 12, indice_produtividade: 1 },
    { row: 3, grupo: 'MO', recurso_ref: 'MO-01', quantidade: 2, horas_dia: 8 },
    { row: 4, grupo: 'COMBUSTIVEL', recurso_ref: 'CB-01' }
  ] }
], _opcoes: { modo_existente: 'erro' } })
await fn('import-orcamento', { obra_id: obraTr.id, itens: [
  { row: 2, codigo: '01', descricao: 'PAVIMENTAÇÃO' },
  { row: 3, codigo: '01.01', descricao: 'Base', unidade: 'm³', quantidade: 1500, venda_unitaria: 150 }
], alocacoes: [{ row: 3, codigo: '01.01', criterio: 'percentual', compoe: true, destinos: [{ servico: 'Base', valor: 100 }] }], opcoes: {} })
const [svTr] = await q('item_orcamentario', (t) => t.select('id').eq('obra_id', obraTr.id).eq('tipo', 'servico_grupo'))
await q('item_orcamentario', (t) => t.update({ servico_id: compTr.resultados[0].servico_id }).eq('id', svTr.id).select())
const [tr] = await q('obra_trecho', (t) => t.insert({ obra_id: obraTr.id, nome: 'Eixo principal', unidade_espaco_padrao: 'km', comprimento_m: 2000 }).select())
const segs = (a, b) => [
  { ini: 0, fim: 1000, label_ini: 'km 0', label_fim: 'km 1', valores: { [svTr.id]: a } },
  { ini: 1000, fim: 2000, label_ini: 'km 1', label_fim: 'km 2', valores: { [svTr.id]: b } }
]
// migração 0067: um eixo com mais de 1.000 faixas é lido inteiro, numa chamada (a leitura pelas tabelas cortava em 1.000)
const faixas1200 = Array.from({ length: 1200 }, (_, i) => ({ ini: i, fim: i + 1, label_ini: `m ${i}`, label_fim: `m ${i + 1}`, valores: { [svTr.id]: 1 } }))
const salvo1200 = await rpc('trecho_salvar_quantidades', { _trecho_id: tr.id, _dados: { modo: 'simplificado', servicos: [svTr.id], segmentos: faixas1200 } })
const lido1200 = await fetchTemplateAtual(tr.id)
const soma1200 = (lido1200?.segmentos ?? []).reduce((t, s) => t + Object.values(s.valores).reduce((a, v) => a + v, 0), 0)
check(
  'quantidades do local lidas inteiras numa chamada (1.200 faixas, soma 1.200)',
  salvo1200.segmentos === 1200 && lido1200?.segmentos.length === 1200 && soma1200 === 1200 && lido1200.colunas[0]?.item_orcamentario_id === svTr.id,
  JSON.stringify({ faixas: lido1200?.segmentos.length, soma: soma1200 })
)
const resumo1200 = (await rpc('trechos_quantidades_resumo', { _obra_id: obraTr.id })).find((r) => r.trecho_id === tr.id)
check(
  'resumo dos locais: versão, faixas, serviços e total por serviço',
  resumo1200?.faixas === 1200 && resumo1200.servicos === 1 && Number(resumo1200.totais[svTr.id]) === 1200 && resumo1200.numero === 1,
  JSON.stringify(resumo1200)
)
const trAcima = await sb.rpc('trecho_salvar_quantidades', { _trecho_id: tr.id, _dados: { modo: 'analitico', servicos: [svTr.id], segmentos: segs(800, 900) } })
check('trecho acima do orçamento é recusado (800 + 900 > 1.500)', !!trAcima.error && /acima do orçamento/.test(trAcima.error.message), trAcima.error?.message)
const salvo = await rpc('trecho_salvar_quantidades', { _trecho_id: tr.id, _dados: { modo: 'analitico', servicos: [svTr.id], segmentos: segs(600, 900) } })
check('template do trecho salvo (2 faixas, 2 valores)', salvo.ok && salvo.segmentos === 2 && salvo.celulas === 2, JSON.stringify(salvo))
const [planTr] = await q('planejamento', (t) => t.insert({ obra_id: obraTr.id, nome: 'Rev 0', data_referencia_inicio: '2026-11-02' }).select())
const [tt] = await q('planejamento_tarefa', (t) =>
  t.insert({ planejamento_id: planTr.id, item_orcamentario_id: svTr.id, quantidade_alocada: 1, ordem: 0, tipo_no: 'tarefa', nivel: 1 }).select()
)
await rpc('planejamento_tarefa_locais_salvar', { _tarefa_id: tt.id, _locais: [{ trecho_id: tr.id, inicio_m: 500, fim_m: 1500, qtd_origem: 'trecho' }] })
const qtdTarefa = async () => Number((await q('planejamento_tarefa', (t) => t.select('quantidade_alocada').eq('id', tt.id)))[0].quantidade_alocada)
const local = async () => (await q('planejamento_tarefa_local', (t) => t.select('id, quantidade, qtd_origem').eq('tarefa_id', tt.id)))[0]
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
  wpsTr.length === 2 && Math.abs(wpsTr[0].quantidade - 300) < 1e-6 && Math.abs(wpsTr[1].quantidade - 450) < 1e-6,
  JSON.stringify(wpsTr.map((w) => [w.inicio_m, w.fim_m, w.quantidade]))
)
await rpc('trecho_salvar_quantidades', { _trecho_id: tr.id, _dados: { modo: 'analitico', servicos: [svTr.id], segmentos: segs(400, 900), nova_versao: true, comentario: 'rev 2' } })
lc = await local()
check('nova versão do template recalcula o local vinculado (200 + 450 = 650)', Number(lc.quantidade) === 650 && (await qtdTarefa()) === 650, JSON.stringify(lc))
const [planTrRev] = await q('planejamento', (t) => t.select('calculo_rev, dados_rev, recalculo_pendente').eq('id', planTr.id))
check('mudança do template pede novo cálculo do cronograma', planTrRev.calculo_rev !== planTrRev.dados_rev || planTrRev.recalculo_pendente === true, JSON.stringify(planTrRev))
// migração 0065: excluir as quantidades do local (template e versões) para importar de novo
const exQ = await rpc('trecho_excluir_quantidades', { _trecho_ids: [tr.id] })
const tplsDepois = await q('trecho_quantidade_template', (t) => t.select('id').eq('trecho_id', tr.id))
check('excluir quantidades do local apaga o template e as versões', exQ.locais === 1 && exQ.versoes >= 2 && tplsDepois.length === 0, JSON.stringify(exQ))
const reimpQtd = await rpc('trecho_salvar_quantidades', { _trecho_id: tr.id, _dados: { modo: 'analitico', servicos: [svTr.id], segmentos: segs(400, 900) } })
lc = await local()
check('depois de excluir, a reimportação grava a versão 1 e o local volta a 650', !!reimpQtd.versao_id && Number(lc.quantidade) === 650, JSON.stringify({ reimpQtd, lc }))
// supressão no orçamento abaixo do trecho → "do trecho" indisponível, o local volta para manual
await q('item_orcamentario', (t) => t.update({ quantidade: 1000 }).eq('obra_id', obraTr.id).eq('codigo', '01.01').select())
lc = await local()
const disp = await rpc('trecho_servico_disponivel', { _trecho_id: tr.id, _item_id: svTr.id })
check(
  'orçamento abaixo do trecho (1.000 < 1.300): o local volta para manual e o trecho fica indisponível',
  lc.qtd_origem === 'manual' && disp === false && Number(lc.quantidade) === 650,
  JSON.stringify({ lc, disp })
)
const relink = await sb.from('planejamento_tarefa_local').update({ qtd_origem: 'trecho' }).eq('id', lc.id)
check('com o trecho acima do orçamento, "do trecho" é recusado', !!relink.error && /indisponível/.test(relink.error.message), relink.error?.message?.slice(0, 90))

// ── 9b. Eixos sem mapa, áreas e as operações do ApeX sobre os locais (migração 0031) ────────────────────────
{ // escopo próprio: nomes locais não colidem com as seções anteriores
// orçamento de volta a 1.500: o template (1.300) volta a caber e "do template" fica disponível
await q('item_orcamentario', (t) => t.update({ quantidade: 1500 }).eq('obra_id', obraTr.id).eq('codigo', '01.01').select())
const semComp = await sb.from('obra_trecho').insert({ obra_id: obraTr.id, nome: 'Eixo sem comprimento', unidade_espaco_padrao: 'km' })
check('eixo sem comprimento é recusado', !!semComp.error && /comprimento/i.test(semComp.error.message), semComp.error?.message?.slice(0, 90))
const [eixo2] = await q('obra_trecho', (t) => t.insert({ obra_id: obraTr.id, nome: 'Acesso', unidade_espaco_padrao: 'm', comprimento_m: 800 }).select())
const [area1] = await q('obra_trecho', (t) => t.insert({ obra_id: obraTr.id, nome: 'OAE Córrego', tipo: 'area' }).select())
check('eixo sem KML e área criados', eixo2.tipo === 'eixo' && Number(eixo2.comprimento_m) === 800 && area1.tipo === 'area' && area1.comprimento_m === null, JSON.stringify({ eixo2: eixo2.comprimento_m, area1: area1.comprimento_m }))

// gravar locais: upsert por id; "do template" indisponível é ERRO (não degrada mais em silêncio)
const r1 = await rpc('planejamento_tarefa_locais_salvar', { _tarefa_id: tt.id, _locais: [{ id: lc.id, trecho_id: tr.id, inicio_m: 500, fim_m: 1500, qtd_origem: 'trecho' }] })
lc = await local()
check('local volta a "do template" com o mesmo id: 500–1500 = 200 + 450 = 650', r1.ids[0] === lc.id && lc.qtd_origem === 'trecho' && Number(lc.quantidade) === 650, JSON.stringify({ r1, lc }))
const semTpl = await sb.rpc('planejamento_tarefa_locais_salvar', { _tarefa_id: tt.id, _locais: [{ id: lc.id, trecho_id: eixo2.id, inicio_m: 0, fim_m: 800, qtd_origem: 'trecho' }] })
check('"do template" num eixo sem template é erro (a quantidade não zera em silêncio)', !!semTpl.error && /indisponível/.test(semTpl.error.message), semTpl.error?.message?.slice(0, 110))
check('depois do erro o local continua como estava', Number((await local()).quantidade) === 650)
const foraEixo = await sb.rpc('planejamento_tarefa_locais_salvar', { _tarefa_id: tt.id, _locais: [{ id: lc.id, trecho_id: tr.id, inicio_m: 500, fim_m: 2500, qtd_origem: 'trecho' }] })
check('local além do fim do eixo é recusado', !!foraEixo.error && /fora do trecho/.test(foraEixo.error.message), foraEixo.error?.message?.slice(0, 110))

// encurtar o eixo: recusado abaixo do que está em uso (o template vai até 2.000 m)
const encEixo = await sb.from('obra_trecho').update({ comprimento_m: 1900 }).eq('id', tr.id)
check('encurtar o eixo abaixo das quantidades por estaca é recusado', !!encEixo.error && /quantidades por estaca/.test(encEixo.error.message), encEixo.error?.message?.slice(0, 120))
const t2 = await rpc('planejamento_tarefa_criar', { _planejamento_id: planTr.id, _campos: { item_orcamentario_id: svTr.id, nome_custom: 'Base acesso' }, _locais: [{ trecho_id: eixo2.id, inicio_m: 0, fim_m: 800, quantidade: 150, qtd_origem: 'manual' }] })
check('planejamento_tarefa_criar: tarefa + local numa transação', typeof t2 === 'string' && Number((await q('planejamento_tarefa', (t) => t.select('quantidade_alocada').eq('id', t2)))[0].quantidade_alocada) === 150)
const encLocal = await sb.from('obra_trecho').update({ comprimento_m: 500 }).eq('id', eixo2.id)
check('encurtar o eixo abaixo de um local de tarefa é recusado', !!encLocal.error && /locais de tarefa/.test(encLocal.error.message), encLocal.error?.message?.slice(0, 120))
await q('obra_trecho', (t) => t.update({ comprimento_m: 900 }).eq('id', eixo2.id).select())
check('alongar o eixo é aceito', Number((await q('obra_trecho', (t) => t.select('comprimento_m').eq('id', eixo2.id)))[0].comprimento_m) === 900)
await q('planejamento_dependencia', (t) => t.insert({ planejamento_id: planTr.id, predecessora_id: tt.id, sucessora_id: t2, tipo: 'FS', atraso_min: 0, dias_uteis: true }).select())

// dividir por estaca: 500–1500 "do template" cortado em 1.000 → 200 e 450
const fora = await sb.rpc('planejamento_tarefa_dividir_estaca', { _tarefa_id: tt.id, _trecho_id: tr.id, _estaca_m: 100 })
check('dividir fora da faixa da tarefa é recusado', !!fora.error && /fora da faixa/.test(fora.error.message), fora.error?.message?.slice(0, 100))
const clone = await rpc('planejamento_tarefa_dividir_estaca', { _tarefa_id: tt.id, _trecho_id: tr.id, _estaca_m: 1000 })
const locTt = await q('planejamento_tarefa_local', (t) => t.select('inicio_m, fim_m, quantidade, qtd_origem').eq('tarefa_id', tt.id))
const locCl = await q('planejamento_tarefa_local', (t) => t.select('inicio_m, fim_m, quantidade, qtd_origem').eq('tarefa_id', clone))
const [ttRow] = await q('planejamento_tarefa', (t) => t.select('ordem').eq('id', tt.id))
const [clRow] = await q('planejamento_tarefa', (t) => t.select('ordem, prioridade').eq('id', clone))
const depsCl = await q('planejamento_dependencia', (t) => t.select('sucessora_id').eq('predecessora_id', clone))
check(
  'dividir por estaca: 500–1000 = 200 fica; 1000–1500 = 450 vai para a cópia logo abaixo, com a dependência clonada',
  locTt.length === 1 && Number(locTt[0].inicio_m) === 500 && Number(locTt[0].fim_m) === 1000 && Number(locTt[0].quantidade) === 200 && locTt[0].qtd_origem === 'trecho' &&
    locCl.length === 1 && Number(locCl[0].inicio_m) === 1000 && Number(locCl[0].fim_m) === 1500 && Number(locCl[0].quantidade) === 450 && locCl[0].qtd_origem === 'trecho' &&
    clRow.ordem === ttRow.ordem + 1 && depsCl.some((d) => d.sucessora_id === t2),
  JSON.stringify({ locTt, locCl, ttRow, clRow, depsCl })
)

// dividir por quantidade: só locais manuais, mesmas estacas
const [locT2] = await q('planejamento_tarefa_local', (t) => t.select('id').eq('tarefa_id', t2))
const tplQtd = await sb.rpc('planejamento_tarefa_dividir_quantidade', { _tarefa_id: clone, _partes: [{ local_id: locCl[0] ? (await q('planejamento_tarefa_local', (t) => t.select('id').eq('tarefa_id', clone)))[0].id : null, quantidade: 100 }] })
check('local "do template" não se divide por quantidade', !!tplQtd.error && /por estaca/.test(tplQtd.error.message), tplQtd.error?.message?.slice(0, 90))
const t2b = await rpc('planejamento_tarefa_dividir_quantidade', { _tarefa_id: t2, _partes: [{ local_id: locT2.id, quantidade: 50 }] })
const q2 = Number((await q('planejamento_tarefa', (t) => t.select('quantidade_alocada').eq('id', t2)))[0].quantidade_alocada)
const q2b = Number((await q('planejamento_tarefa', (t) => t.select('quantidade_alocada').eq('id', t2b)))[0].quantidade_alocada)
check('dividir por quantidade: 150 → 100 + 50 nas mesmas estacas', q2 === 100 && q2b === 50, `${q2} / ${q2b}`)

// combinar: as duas metades voltam a ser uma tarefa 500–1500 "do template"
const difer = await sb.rpc('planejamento_tarefas_combinar', { _ids: [tt.id, t2] })
check('combinar tarefas em trechos diferentes é recusado', !!difer.error && /mesmos trechos/.test(difer.error.message), difer.error?.message?.slice(0, 80))
const kept = await rpc('planejamento_tarefas_combinar', { _ids: [tt.id, clone] })
const locK = await q('planejamento_tarefa_local', (t) => t.select('inicio_m, fim_m, quantidade, qtd_origem').eq('tarefa_id', kept))
const cloneResta = await q('planejamento_tarefa', (t) => t.select('id').eq('id', clone))
check(
  'combinar: fica a primeira, faixa 500–1500 fundida "do template" = 650, a absorvida some',
  kept === tt.id && locK.length === 1 && Number(locK[0].inicio_m) === 500 && Number(locK[0].fim_m) === 1500 && Number(locK[0].quantidade) === 650 && locK[0].qtd_origem === 'trecho' && cloneResta.length === 0,
  JSON.stringify({ kept, locK })
)

// criar das quantidades: o que ainda não está coberto (0–500 e 1500–2000), em janelas de 1 km
const criadas = await rpc('planejamento_tarefas_criar_das_quantidades', { _planejamento_id: planTr.id, _parent_id: null, _trechos: [tr.id], _itens: [svTr.id], _opcoes: { modo: 'janela', janela_m: 1000 } })
const locNovas = await q('planejamento_tarefa_local', (t) => t.select('tarefa_id, inicio_m, fim_m, quantidade, qtd_origem').in('tarefa_id', criadas).order('inicio_m'))
check(
  'criar das quantidades (janela 1 km): 0–500 = 200 e 1500–2000 = 450, "do template"',
  criadas.length === 2 && locNovas.length === 2 && Number(locNovas[0].inicio_m) === 0 && Number(locNovas[0].fim_m) === 500 && Number(locNovas[0].quantidade) === 200 &&
    Number(locNovas[1].inicio_m) === 1500 && Number(locNovas[1].fim_m) === 2000 && Number(locNovas[1].quantidade) === 450 && locNovas.every((l) => l.qtd_origem === 'trecho'),
  JSON.stringify({ criadas, locNovas })
)
const denovo = await rpc('planejamento_tarefas_criar_das_quantidades', { _planejamento_id: planTr.id, _parent_id: null, _trechos: [tr.id], _itens: [svTr.id], _opcoes: {} })
check('criar das quantidades de novo não cria nada (tudo coberto)', denovo.length === 0, JSON.stringify(denovo))

// renomear automaticamente: "Base Eixo principal 1/2/3" em ordem de estaca
const nRen = await rpc('planejamento_tarefas_renomear_auto', { _planejamento_id: planTr.id })
const nomes = await q('planejamento_tarefa', (t) => t.select('id, nome_custom').in('id', [tt.id, ...criadas]))
const nomeDe = (id) => nomes.find((x) => x.id === id)?.nome_custom
const [tarefa0, tarefa1] = Number(locNovas[0].inicio_m) === 0 ? [locNovas[0].tarefa_id, locNovas[1].tarefa_id] : [locNovas[1].tarefa_id, locNovas[0].tarefa_id]
check(
  'renomear: 0–500 → "Base Eixo principal 1", 500–1500 → 2, 1500–2000 → 3',
  nRen >= 2 && nomeDe(tarefa0) === 'Base Eixo principal 1' && nomeDe(tt.id) === 'Base Eixo principal 2' && nomeDe(tarefa1) === 'Base Eixo principal 3',
  JSON.stringify({ nRen, nomes })
)

// mudar de trecho: cabe → mesmas estacas (sem template → manual com aviso); para área → um local sem estacas
const mud = await rpc('planejamento_tarefa_mudar_trecho', { _tarefa_id: tarefa0, _trecho_id: eixo2.id })
const [locMud] = await q('planejamento_tarefa_local', (t) => t.select('trecho_id, inicio_m, fim_m, quantidade, qtd_origem').eq('tarefa_id', tarefa0))
check('mudar para eixo de 900 m: faixa 0–500 mantida, vira manual (200) com aviso', locMud.trecho_id === eixo2.id && Number(locMud.inicio_m) === 0 && Number(locMud.fim_m) === 500 && Number(locMud.quantidade) === 200 && locMud.qtd_origem === 'manual' && mud.avisos.length === 1, JSON.stringify({ mud, locMud }))
await rpc('planejamento_tarefa_mudar_trecho', { _tarefa_id: tarefa0, _trecho_id: area1.id })
const [locArea] = await q('planejamento_tarefa_local', (t) => t.select('trecho_id, inicio_m, fim_m, quantidade').eq('tarefa_id', tarefa0))
check('mudar para área: um local sem estacas com a quantidade', locArea.trecho_id === area1.id && locArea.inicio_m === null && Number(locArea.quantidade) === 200, JSON.stringify(locArea))
const rArea = await calcular(planTr.id)
const wpArea = (await q('planejamento_tarefa_wp', (t) => t.select('trecho_id, inicio_m, fim_m, quantidade').eq('tarefa_id', tarefa0)))[0]
check('cálculo com tarefa em área: work place da área gravado sem estacas', rArea.tarefas.has(tarefa0) && wpArea?.trecho_id === area1.id && wpArea.inicio_m === null && Number(wpArea.quantidade) === 200, JSON.stringify(wpArea))

// produção lançada com local e faixa (controle por estaca)
const prodFora = await sb.from('acompanhamento_producao').insert({ obra_id: obraTr.id, data: iso(ontem), item_orcamentario_id: svTr.id, quantidade: 10, trecho_id: tr.id, posicao_inicio_m: 1800, posicao_fim_m: 2500 })
check('produção com faixa fora do eixo é recusada', !!prodFora.error && /fora do trecho/.test(prodFora.error.message), prodFora.error?.message?.slice(0, 80))
const [prodOk] = await q('acompanhamento_producao', (t) => t.insert({ obra_id: obraTr.id, data: iso(ontem), item_orcamentario_id: svTr.id, quantidade: 10, trecho_id: tr.id, posicao_inicio_m: 700, posicao_fim_m: 600 }).select())
check('produção com local e faixa (invertida é normalizada)', Number(prodOk.posicao_inicio_m) === 600 && Number(prodOk.posicao_fim_m) === 700, JSON.stringify([prodOk.posicao_inicio_m, prodOk.posicao_fim_m]))
}

// ── 10. Parametrização dos serviços, viagens e o app de campo (migração 0034) ──────────────────────────────────
const obraCampo = await fn('create-obra', { empresa_id: empresa.id, nome: `Obra campo ${STAMP}`, codigo: `CP-${STAMP}` })
{
await rpc('importar_recursos', { _obra_id: obraCampo.id, _linhas: [
  { row: 2, grupo: 'MO', codigo: 'MO-01', nome: 'Servente', unidade: 'h', preco: 12.5 },
  { row: 3, grupo: 'MVE', codigo: 'EQ-01', nome: 'Caminhão basculante', unidade: 'h', preco: 120 },
  { row: 4, grupo: 'MATERIAL', codigo: 'MT-01', nome: 'Brita graduada', unidade: 'm³', preco: 85 },
  { row: 5, grupo: 'MATERIAL', codigo: 'MT-02', nome: 'Solo de jazida', unidade: 'm³', preco: 10 }
], _opcoes: {} })
const compCp = await rpc('importar_composicoes', { _obra_id: obraCampo.id, _composicoes: [
  { row: 2, codigo: '01', nome: 'TERRAPLENAGEM E PAVIMENTO' },
  { row: 3, codigo: '01.01', nome: 'Base', unidade: 'm³', producao_qtde: 100, itens: [
    { row: 2, grupo: 'MO', recurso_ref: 'MO-01', quantidade: 2, horas_dia: 8 },
    { row: 3, grupo: 'MATERIAL', recurso_ref: 'MT-01', consumo_material_por_unid: 1.2 }
  ] },
  { row: 4, codigo: '01.02', nome: 'Aterro', unidade: 'm³', producao_qtde: 400, itens: [
    { row: 2, grupo: 'EQUIPAMENTO', recurso_ref: 'EQ-01', quantidade: 3, horas_dia: 8 },
    { row: 3, grupo: 'MATERIAL', recurso_ref: 'MT-02', consumo_material_por_unid: 1 }
  ] }
], _opcoes: { modo_existente: 'erro' } })
await fn('import-orcamento', { obra_id: obraCampo.id, itens: [
  { row: 2, codigo: '01', descricao: 'TERRAPLENAGEM E PAVIMENTO' },
  { row: 3, codigo: '01.01', descricao: 'Base', unidade: 'm³', quantidade: 1000, venda_unitaria: 150 },
  { row: 4, codigo: '01.02', descricao: 'Aterro', unidade: 'm³', quantidade: 5000, venda_unitaria: 30 }
], alocacoes: [
  { row: 3, codigo: '01.01', criterio: 'percentual', compoe: true, destinos: [{ servico: 'Base', valor: 100 }] },
  { row: 4, codigo: '01.02', criterio: 'percentual', compoe: true, destinos: [{ servico: 'Aterro', valor: 100 }] }
], opcoes: {} })
const itensCp = await q('item_orcamentario', (t) => t.select('id, descricao, servico_id').eq('obra_id', obraCampo.id).eq('tipo', 'servico_grupo').order('ordem'))
const svBase = itensCp.find((i) => /Base/.test(i.descricao))
const svAterro = itensCp.find((i) => /Aterro/.test(i.descricao))
for (const [sv, r] of [[svBase, 0], [svAterro, 1]])
  if (!sv.servico_id) await q('item_orcamentario', (t) => t.update({ servico_id: compCp.resultados[r].servico_id }).eq('id', sv.id).select())
const recsCp = await q('recurso', (t) => t.select('id, codigo').eq('obra_id', obraCampo.id))
const recId = (c) => recsCp.find((r) => r.codigo === c).id

// parametrização
const parErr = await sb.from('servico_parametro').insert({ item_orcamentario_id: svBase.id, obra_id: obraCampo.id, controla_material: true, material_recurso_id: recId('EQ-01') })
check('parametrizar material com recurso que não é material é recusado', !!parErr.error && /não é um material/.test(parErr.error.message), parErr.error?.message)
await q('servico_parametro', (t) => t.insert([
  { item_orcamentario_id: svBase.id, obra_id: obraCampo.id, controla_material: true, material_recurso_id: recId('MT-01'), exige_local: true, habilita_obs: false },
  { item_orcamentario_id: svAterro.id, obra_id: obraCampo.id, modo_lancamento: 'viagens', controla_material: true, material_recurso_id: recId('MT-02') }
], { defaultToNull: false }).select())
const [parBase] = await q('servico_parametro', (t) => t.select('material_unidade').eq('item_orcamentario_id', svBase.id))
check('unidade do material vem do recurso', parBase.material_unidade === 'm³', parBase.material_unidade)

// locais, origens/destinos, rota e frota
const [pista] = await q('obra_trecho', (t) => t.insert({ obra_id: obraCampo.id, nome: 'Pista', unidade_espaco_padrao: 'm', comprimento_m: 3000 }).select())
const [jazida, destPista] = await q('transporte_local', (t) => t.insert([
  { obra_id: obraCampo.id, nome: 'Jazida Norte', tipo: 'jazida' },
  { obra_id: obraCampo.id, nome: 'Pista', tipo: 'pista', trecho_id: pista.id }
]).select().order('nome'))
await q('transporte_rota', (t) => t.insert({ obra_id: obraCampo.id, origem_id: jazida.id, destino_id: destPista.id, dmt_km: 4.2 }).select())
const [cam] = await q('frota_veiculo', (t) => t.insert({ empresa_id: empresa.id, prefixo: `CB-${STAMP}`, placa: 'ABC1D23', tipo: 'basculante', capacidade_m3: 12 }).select())
check('frota da empresa cadastrada', !!cam.id)

// regras do lançamento manual
const manualAterro = await sb.from('acompanhamento_producao').insert({ obra_id: obraCampo.id, data: iso(ontem), item_orcamentario_id: svAterro.id, quantidade: 10 })
check('serviço de viagens recusa lançamento manual', !!manualAterro.error && /alimentado por viagens/.test(manualAterro.error.message), manualAterro.error?.message)
const semLocal = await sb.from('acompanhamento_producao').insert({ obra_id: obraCampo.id, data: iso(ontem), item_orcamentario_id: svBase.id, quantidade: 10 })
check('serviço com local obrigatório recusa lançamento sem local', !!semLocal.error && /local/.test(semLocal.error.message), semLocal.error?.message)
const [pBase] = await q('acompanhamento_producao', (t) => t.insert({ obra_id: obraCampo.id, data: iso(ontem), item_orcamentario_id: svBase.id, quantidade: 10, trecho_id: pista.id, posicao_inicio_m: 0, posicao_fim_m: 100, obs: 'não fica' }).select())
check('observação desabilitada não é gravada', pBase.obs === null)
const forjado = await sb.from('acompanhamento_producao').insert({ obra_id: obraCampo.id, data: iso(ontem), item_orcamentario_id: svBase.id, quantidade: 1, origem: 'viagens', trecho_id: pista.id, posicao_inicio_m: 0, posicao_fim_m: 1 })
check('produção "viagens" não é gravada à mão', !!forjado.error, forjado.error?.message)

// viagens → produção do dia (Σ das viagens, faixa das estacas de descarga)
const uuid = () => crypto.randomUUID()
const fichaId = uuid()
const vg = [uuid(), uuid(), uuid()]
const viagemDe = (id, estaca) => ({ id, item_orcamentario_id: svAterro.id, origem_id: jazida.id, destino_id: destPista.id, quantidade: 12, estaca_descarga_m: estaca, hora_carga: '07:30' })
const ficha = (viagens, data = iso(ontem)) => ({ id: fichaId, obra_id: obraCampo.id, data, veiculo_id: cam.id, motorista: 'Zé', viagens })
await rpc('campo_sync_ficha', { _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800), viagemDe(vg[2], 1200)]) })
await rpc('campo_sync_ficha', { _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800), viagemDe(vg[2], 1200)]) })
const prodViagens = async () => q('acompanhamento_producao', (t) => t.select('id, data, quantidade, trecho_id, posicao_inicio_m, posicao_fim_m, obs, origem').eq('obra_id', obraCampo.id).eq('origem', 'viagens'))
let pv = await prodViagens()
const nViagens = (await q('viagem', (t) => t.select('id, dmt_km').eq('ficha_id', fichaId)))
check('ficha reenviada não duplica (3 viagens, DMT da rota)', nViagens.length === 3 && nViagens.every((v) => Number(v.dmt_km) === 4.2), JSON.stringify(nViagens.map((v) => v.dmt_km)))
check('produção do dia = Σ viagens (36 m³) na pista, faixa 500–1200', pv.length === 1 && Number(pv[0].quantidade) === 36 && pv[0].trecho_id === pista.id && Number(pv[0].posicao_inicio_m) === 500 && Number(pv[0].posicao_fim_m) === 1200 && pv[0].obs === '3 viagens', JSON.stringify(pv))
const matV = await q('acompanhamento_producao_material', (t) => t.select('recurso_id, quantidade, unidade').eq('producao_id', pv[0].id))
check('material das viagens = quantidade (mesma unidade)', matV.length === 1 && matV[0].recurso_id === recId('MT-02') && Number(matV[0].quantidade) === 36, JSON.stringify(matV))
await rpc('campo_sync_ficha', { _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)]) })
pv = await prodViagens()
check('viagem removida recompõe (24 m³, faixa 500–800)', pv.length === 1 && Number(pv[0].quantidade) === 24 && Number(pv[0].posicao_fim_m) === 800, JSON.stringify(pv))
await rpc('campo_sync_ficha', { _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)], iso(hoje)) })
pv = await prodViagens()
check('mudar a data da ficha move a produção', pv.length === 1 && pv[0].data === iso(hoje), JSON.stringify(pv.map((p) => p.data)))
const vgQtdManual = await sb.from('acompanhamento_producao').update({ quantidade: 99 }).eq('id', pv[0].id)
check('produção das viagens não aceita quantidade à mão', !!vgQtdManual.error, vgQtdManual.error?.message)
// migração 0059: o app reenvia a versão em que se baseou; se o web mudou a ficha depois, o reenvio é recusado
const v1 = (await rpc('campo_sync_ficha', { _ficha: ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)], iso(hoje)) })).versao
const v2 = (await rpc('campo_sync_ficha', { _ficha: { ...ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800), viagemDe(vg[2], 900)], iso(hoje)), origem: 'web', versao: v1 } })).versao
const velho = await sb.rpc('campo_sync_ficha', { _ficha: { ...ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)], iso(hoje)), versao: v1 } })
const aposConflito = await q('viagem', (t) => t.select('id').eq('ficha_id', fichaId))
check('reenvio com versão velha é recusado e não apaga a viagem do web', !!v1 && !!v2 && !!velho.error && aposConflito.length === 3, velho.error?.message?.slice(0, 70))
await rpc('campo_sync_ficha', { _ficha: { ...ficha([viagemDe(vg[0], 500), viagemDe(vg[1], 800)], iso(hoje)), versao: v2 } })

// apontador: só o app de campo, só nas obras liberadas
const apEmail = `apontador-${STAMP}@e2e.local`
const apSenha = `Campo-${STAMP}-123`
const ap = await fn('create-usuario', { email: apEmail, nome: 'Apontador E2E', role: 'apontador', empresa_id: empresa.id, password: apSenha })
check('create-usuario apontador', ap.role === 'apontador' && !ap.engenheiro_id, JSON.stringify({ role: ap.role }))
const { createClient } = await import('@supabase/supabase-js')
const sbAp = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
const { error: apLoginErr } = await sbAp.auth.signInWithPassword({ email: apEmail, password: apSenha })
check('apontador faz login', !apLoginErr, apLoginErr?.message)
const obrasAntes = await sbAp.rpc('campo_obras')
const catNegado = await sbAp.rpc('campo_catalogo', { _obra_id: obraCampo.id })
check('apontador sem obra liberada não vê obras nem catálogo', obrasAntes.data?.length === 0 && !!catNegado.error, catNegado.error?.message)
await fn('grant-obra-permissao', { obra_id: obraCampo.id, user_id: ap.id })
const obrasDepois = await sbAp.rpc('campo_obras')
const cat = (await sbAp.rpc('campo_catalogo', { _obra_id: obraCampo.id })).data
const catBase = cat?.servicos?.find((s) => s.id === svBase.id)
const catAterro = cat?.servicos?.find((s) => s.id === svAterro.id)
check('catálogo do campo: serviços parametrizados, local, frota, origens e rota', obrasDepois.data?.length === 1 && catBase?.controla_material && catBase?.material?.nome === 'Brita graduada' && !catBase?.habilita_obs && catBase?.exige_local && catAterro?.modo_lancamento === 'viagens' && cat.locais.length === 1 && cat.veiculos.some((v) => v.id === cam.id) && cat.origens_destinos.length === 2 && cat.rotas.length === 1 && typeof cat.versao === 'string', JSON.stringify({ servicos: cat?.servicos?.length, versao: cat?.versao }))
const apItens = await sbAp.from('item_orcamentario').select('id').eq('obra_id', obraCampo.id)
check('apontador não lê o orçamento', (apItens.data ?? []).length === 0)
const regBase = (u, extra = {}) => ({ app_uuid: u, obra_id: obraCampo.id, data: iso(ontem), item_orcamentario_id: svBase.id, quantidade: 10, trecho_id: pista.id, posicao_inicio_m: 1000, posicao_fim_m: 1100, ...extra })
const u1 = uuid()
const s1 = (await sbAp.rpc('campo_sync_producao', { _registros: [regBase(u1), regBase(uuid(), { item_orcamentario_id: svAterro.id, material_qtd: 1 }), regBase(uuid(), { material_qtd: 11 })] })).data
check('sync do campo: sem material recusado, serviço de viagens recusado, válido aceito', s1?.aceitos?.length === 1 && s1?.rejeitados?.length === 2 && /material/.test(s1.rejeitados[0].motivo) && /viagens/.test(s1.rejeitados[1].motivo), JSON.stringify(s1))
const okUuid = s1?.aceitos?.[0]
await sbAp.rpc('campo_sync_producao', { _registros: [regBase(okUuid, { material_qtd: 13 })] })
const campoRows = await q('acompanhamento_producao', (t) => t.select('id, origem, criado_por').eq('app_uuid', okUuid))
check('reenvio do campo não duplica (upsert por app_uuid)', campoRows.length === 1 && campoRows[0].origem === 'campo' && campoRows[0].criado_por === ap.id, JSON.stringify(campoRows))
const [consumo] = await q('vw_servico_consumo_material', (t) => t.select('media_por_unidade, material_total, producao_total, lancamentos').eq('item_orcamentario_id', svBase.id))
check('média de material por unidade (13 m³ ÷ 10 m³ = 1,3)', Number(consumo?.media_por_unidade) === 1.3 && Number(consumo?.lancamentos) === 1, JSON.stringify(consumo))
const apAlteraOutro = await sbAp.from('acompanhamento_producao').update({ quantidade: 1 }).eq('id', pBase.id).select()
check('apontador não altera lançamento de outro usuário', (apAlteraOutro.data ?? []).length === 0)
// foto: upload direto ao bucket + registro idempotente
const fotoUuid = uuid()
const chave = `${empresa.id}/${obraCampo.id}/avulsa/${fotoUuid}.jpg`
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9])
const up = await sbAp.storage.from('acompanhamento-fotos').upload(chave, jpg, { contentType: 'image/jpeg' })
check('apontador sobe a foto na pasta da obra', !up.error, up.error?.message)
const meta = { app_uuid: fotoUuid, obra_id: obraCampo.id, producao_app_uuid: okUuid, storage_key: chave, mime: 'image/jpeg', size_bytes: jpg.length, lat: -15.6, lng: -56.1 }
const f1 = (await sbAp.rpc('campo_registrar_foto', { _meta: meta })).data
const f2 = (await sbAp.rpc('campo_registrar_foto', { _meta: meta })).data
const [fotoRow] = await q('acompanhamento_foto', (t) => t.select('producao_id, item_orcamentario_id').eq('app_uuid', fotoUuid))
check('foto registrada uma vez, ligada ao lançamento do campo', f1?.duplicada === false && f2?.duplicada === true && fotoRow?.producao_id === campoRows[0].id && fotoRow?.item_orcamentario_id === svBase.id, JSON.stringify({ f1, f2, fotoRow }))
await sbAp.auth.signOut()
}

// ── 10b. Indireto analítico (0076 e 0077): composição mês a mês no orçamento e no plano, em obra própria ──────────
const obraInd = await fn('create-obra', { empresa_id: empresa.id, nome: `Obra indireto ${STAMP}`, codigo: `IND-${STAMP}` })
/** Total da grade como o banco calcula: o custo de cada mês arredondado em centavos (meio para cima) e, depois, a soma. */
const totalGrade = (linhas) => {
  const porMes = new Map()
  for (const l of linhas)
    for (const [mes, qtd] of Object.entries(l.qtd))
      porMes.set(mes, (porMes.get(mes) ?? 0n) + BigInt(Math.round(qtd * 1e4)) * BigInt(Math.round(l.preco * 1e4)))
  let centavos = 0n
  for (const v of porMes.values()) centavos += (v + 500000n) / 1000000n
  return Number(centavos) / 100
}
const indItem = async (id) => (await q('indireto_item', (t) => t.select('id, modo, meses, grade_rev, valor_total, descricao').eq('id', id)))[0]
const gradeSalvar = (id, dados) => sb.rpc('indireto_grade_salvar', { _indireto_id: id, _dados: dados })
await rpc('importar_recursos', {
  _obra_id: obraInd.id,
  _linhas: [
    { row: 2, grupo: 'ADM', codigo: 'AD-01', nome: 'Engenheiro residente', unidade: 'mês', preco: 18500.005 },
    { row: 3, grupo: 'MVE', codigo: 'VE-01', nome: 'Caminhonete 4x4', unidade: 'mês', preco: 6400.005 },
    { row: 4, grupo: 'COMBUSTIVEL', codigo: 'CB-01', nome: 'Diesel S10', unidade: 'L', preco: 6.333 }
  ],
  _opcoes: {}
})
const recInd = Object.fromEntries((await q('recurso', (t) => t.select('id, codigo').eq('obra_id', obraInd.id))).map((r) => [r.codigo, r.id]))
const [indA] = await q('indireto_item', (t) =>
  t.insert({ obra_id: obraInd.id, codigo: 'IA-01', descricao: 'Administração local', tipo: 'admin_local', valor_total: 999, modo: 'analitico' }).select()
)
const [indV] = await q('indireto_item', (t) =>
  t.insert({ obra_id: obraInd.id, codigo: 'IV-01', descricao: 'Canteiro de obras', tipo: 'outros', valor_total: 5000 }).select()
)
check(
  'indireto nasce analítico com total zero e 12 meses (sem plano); o de valor fechado continua como antes',
  indA.modo === 'analitico' && Number(indA.valor_total) === 0 && indA.meses === 12 && Number(indA.grade_rev) === 0 &&
    indV.modo === 'valor' && Number(indV.valor_total) === 5000 && indV.meses === null,
  JSON.stringify({ a: [indA.modo, indA.valor_total, indA.meses], v: [indV.modo, indV.valor_total, indV.meses] })
)
const jsonVazio = await rpc('indireto_analitico_json', { _indireto_id: indA.id })
const jsonValor = await rpc('indireto_analitico_json', { _indireto_id: indV.id })
check('leitura da composição: vazia no analítico novo, nula no valor fechado', jsonVazio?.meses === 12 && jsonVazio.insumos.length === 0 && jsonValor === null, JSON.stringify({ jsonVazio, jsonValor }))

// grade inteira: 2 recursos do cadastro (por id e por código) e 1 criado com preço
const g1 = await gradeSalvar(indA.id, {
  rev: 0,
  meses: 6,
  modo: 'substituir',
  criar_recursos: true,
  insumos: [
    { recurso_id: recInd['AD-01'], qtd: { 1: 1, 2: 1, 3: 1 } },
    { recurso: { codigo: 'VE-01' }, observacao: 'só na mobilização', qtd: { 1: 1 } },
    { recurso: { grupo: 'ADM', codigo: 'AD-09', nome: 'Vigia', unidade: 'mês', preco: 2500 }, qtd: { 1: 2, 6: 0.5 } }
  ]
})
// mês 1 = 18.500,005 + 6.400,005 + 5.000 = 29.900,01 · meses 2 e 3 = 18.500,005 → 18.500,01 · mês 6 = 1.250
// (arredondando só o total daria 68.150,02; célula a célula, 68.150,04)
const itemG1 = await indItem(indA.id)
check(
  'grade gravada: total = soma dos meses, cada mês arredondado em centavos (68.150,03)',
  !g1.error && g1.data?.ok === true && Number(g1.data.rev) === 1 && g1.data.meses === 6 && g1.data.recursos_criados === 1 &&
    Number(g1.data.valor_total) === 68150.03 && Number(itemG1.valor_total) === 68150.03 && itemG1.meses === 6 && Number(itemG1.grade_rev) === 1,
  g1.error?.message ?? JSON.stringify(g1.data)
)
const [vigia] = await q('vw_recurso_com_preco', (t) => t.select('*').eq('obra_id', obraInd.id).eq('codigo', 'AD-09'))
check('recurso que faltava foi criado no cadastro, com o preço vigente', vigia?.nome === 'Vigia' && vigia?.grupo === 'ADM' && vigia?.unidade === 'mês' && Number(vigia?.preco_vigente) === 2500, JSON.stringify(vigia))
const json1 = await rpc('indireto_analitico_json', { _indireto_id: indA.id })
const j1 = Object.fromEntries((json1?.insumos ?? []).map((i) => [i.codigo, i]))
check(
  'leitura da composição: insumos na ordem, com unidade, preço e quantidade por mês',
  json1?.meses === 6 && json1.insumos.map((i) => i.codigo).join() === 'AD-01,VE-01,AD-09' &&
    JSON.stringify(j1['AD-01'].qtd) === '{"1":1,"2":1,"3":1}' && JSON.stringify(j1['AD-09'].qtd) === '{"1":2,"6":0.5}' &&
    j1['AD-01'].preco === 18500.005 && j1['AD-01'].unidade === 'mês' && j1['AD-01'].grupo === 'ADM' && j1['VE-01'].observacao === 'só na mobilização' &&
    j1['AD-01'].recurso_id === recInd['AD-01'] && !!j1['AD-01'].insumo_id && j1['AD-09'].ordem === 2,
  JSON.stringify(json1)?.slice(0, 400)
)

// versão antiga
const gVelho = await gradeSalvar(indA.id, { rev: 0, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 4: 9 } }] })
check('gravar sobre versão antiga é recusado e nada muda', !gVelho.error && gVelho.data?.ok === false && gVelho.data.motivo === 'desatualizado' && Number(gVelho.data.rev) === 1 && Number((await indItem(indA.id)).valor_total) === 68150.03, JSON.stringify(gVelho.data ?? gVelho.error?.message))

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
  !g2.error && g2.data?.ok && Number(g2.data.rev) === 2 && Number(g2.data.valor_total) === totalGrade(gradeAgora) &&
    JSON.stringify(j2['AD-01'].qtd) === '{"1":1,"3":1,"4":3}' && JSON.stringify(j2['AD-09'].qtd) === '{"1":2,"6":0.5}' &&
    json2.insumos.map((i) => i.codigo).join() === 'AD-01,VE-01,AD-09,CB-01' && j2['VE-01'].observacao === 'só na mobilização',
  g2.error?.message ?? `${g2.data?.valor_total} × ${totalGrade(gradeAgora)} ${JSON.stringify(json2)?.slice(0, 300)}`
)

// recusas: nada é gravado pela metade
const [recOutraObra] = await q('recurso', (t) => t.select('id').eq('obra_id', obraId).limit(1))
const recusas = [
  ['mês além do último', { rev: 2, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 7: 1 } }] }],
  ['quantidade negativa', { rev: 2, insumos: [{ recurso_id: recInd['VE-01'], qtd: { 2: 5 } }, { recurso_id: recInd['AD-01'], qtd: { 1: -1 } }] }],
  ['recurso de outra obra', { rev: 2, insumos: [{ recurso_id: recOutraObra.id, qtd: { 1: 1 } }] }],
  ['recurso que não existe, sem criar', { rev: 2, insumos: [{ recurso: { codigo: 'ZZ-99', nome: 'Não cadastrado' }, qtd: { 1: 1 } }] }],
  ['insumo repetido', { rev: 2, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 1: 1 } }, { recurso: { codigo: 'AD-01' }, qtd: { 2: 1 } }] }],
  ['substituir sem a lista', { rev: 2, modo: 'substituir' }],
  ['sem a versão', { insumos: [] }]
]
for (const [nome, dados] of recusas) {
  const r = await gradeSalvar(indA.id, dados)
  const it = await indItem(indA.id)
  check(`grade recusa ${nome}, sem gravar nada`, !!r.error && Number(it.grade_rev) === 2 && Number(it.valor_total) === totalGrade(gradeAgora), r.error?.message?.slice(0, 90) ?? JSON.stringify(r.data))
}
const semZZ = await q('recurso', (t) => t.select('id').eq('obra_id', obraInd.id).eq('codigo', 'ZZ-99'))
check('recurso da tentativa recusada não ficou no cadastro', semZZ.length === 0)

// gravação direta: só as funções mexem na composição e no total
const dirTotal = await sb.from('indireto_item').update({ valor_total: 1 }).eq('id', indA.id).select('id')
const dirModo = await sb.from('indireto_item').update({ modo: 'valor', meses: null }).eq('id', indA.id).select('id')
const dirMeses = await sb.from('indireto_item').update({ meses: 3 }).eq('id', indA.id).select('id')
const dirRev = await sb.from('indireto_item').update({ grade_rev: 0 }).eq('id', indA.id).select('id')
const dirVirar = await sb.from('indireto_item').update({ modo: 'analitico', meses: 6 }).eq('id', indV.id).select('id')
check(
  'update direto do total, do modo, dos meses e da versão do analítico é recusado',
  !!dirTotal.error && !!dirModo.error && !!dirMeses.error && !!dirRev.error && !!dirVirar.error,
  [dirTotal, dirModo, dirMeses, dirRev, dirVirar].map((x) => x.error?.message?.slice(0, 40) ?? 'passou').join(' | ')
)
const dirNome = await sb.from('indireto_item').update({ descricao: 'Administração local da obra', valor_total: totalGrade(gradeAgora), ordem: 1 }).eq('id', indA.id).select('descricao')
check('editar o nome do analítico continua direto (o total enviado igual não é mudança)', !dirNome.error && dirNome.data?.[0]?.descricao === 'Administração local da obra', dirNome.error?.message)
const insumoA = j2['AD-01'].insumo_id
const dirIns = await sb.from('indireto_insumo').insert({ indireto_id: indA.id, obra_id: obraInd.id, recurso_id: recInd['VE-01'] })
const dirMes = await sb.from('indireto_insumo_mes').insert({ insumo_id: insumoA, obra_id: obraInd.id, mes: 5, quantidade: 1 })
const dirUpd = await sb.from('indireto_insumo_mes').update({ quantidade: 99 }).eq('insumo_id', insumoA).select('mes')
const dirDel = await sb.from('indireto_insumo').delete().eq('id', insumoA).select('id')
check(
  'insert, update e delete direto na composição e na grade são recusados',
  !!dirIns.error && !!dirMes.error && !!dirUpd.error && !!dirDel.error && Number((await indItem(indA.id)).valor_total) === totalGrade(gradeAgora),
  [dirIns, dirMes, dirUpd, dirDel].map((x) => x.error?.code ?? 'passou').join(' | ')
)
const recEmUso = await sb.from('recurso').delete().eq('id', recInd['AD-01'])
check('recurso usado na composição do indireto não pode ser excluído', !!recEmUso.error, recEmUso.error?.message?.slice(0, 80))

// serviço do orçamento ligado ao item: o custo é o total da composição, sem multiplicar pela quantidade
const [agrA] = await q('item_orcamentario', (t) =>
  t.insert({ obra_id: obraInd.id, tipo: 'servico_grupo', descricao: 'Administração local', qtd_ref_modo: 'manual', quantidade_referencia: 6, unidade_referencia: 'mês', indireto_id: indA.id }).select()
)
const [agrV] = await q('item_orcamentario', (t) =>
  t.insert({ obra_id: obraInd.id, tipo: 'servico_grupo', descricao: 'Canteiro de obras', qtd_ref_modo: 'manual', quantidade_referencia: 6, unidade_referencia: 'mês', indireto_id: indV.id }).select()
)
const custoAgr = async (id) => (await q('item_orcamentario', (t) => t.select('custo_total_calc, custo_unitario_calc').eq('id', id)))[0]
const cA = await custoAgr(agrA.id)
const cV = await custoAgr(agrV.id)
check(
  'serviço com quantidade 6 ligado ao analítico: custo = total da composição; no valor fechado continua 6 × valor',
  Number(cA.custo_total_calc) === totalGrade(gradeAgora) && Math.abs(Number(cA.custo_unitario_calc) - totalGrade(gradeAgora) / 6) < 0.0001 &&
    Number(cV.custo_total_calc) === 30000 && Number(cV.custo_unitario_calc) === 5000,
  JSON.stringify({ cA, cV, total: totalGrade(gradeAgora) })
)
const agrDuplo = await sb.from('item_orcamentario').insert({ obra_id: obraInd.id, tipo: 'servico_grupo', descricao: 'Administração (2)', qtd_ref_modo: 'manual', quantidade_referencia: 1, unidade_referencia: 'mês', indireto_id: indA.id })
check('o item analítico aceita um serviço só', !!agrDuplo.error && /outro serviço/.test(agrDuplo.error.message), agrDuplo.error?.message?.slice(0, 90))

// preço novo do recurso recalcula o item e o serviço ligado
const [precoNovo] = await q('recurso_preco', (t) => t.insert({ recurso_id: recInd['AD-01'], custo_unitario: 20000, vigencia_inicio: '2026-12-01', is_vigente: false }).select())
const antesDeValer = Number((await indItem(indA.id)).valor_total)
await rpc('set_recurso_preco_vigente', { _preco_id: precoNovo.id })
const totalPrecoVelho = totalGrade(gradeAgora)
gradeAgora[0].preco = 20000
const itemPreco = await indItem(indA.id)
const cA2 = await custoAgr(agrA.id)
const [consInd] = await q('vw_orcamento_consolidado', (t) => t.select('custo_indireto_vinculado').eq('obra_id', obraInd.id))
check(
  'preço novo do recurso recalcula o indireto e o serviço ligado (preço ainda não vigente não muda nada)',
  antesDeValer === totalPrecoVelho && totalGrade(gradeAgora) !== totalPrecoVelho &&
    Number(itemPreco.valor_total) === totalGrade(gradeAgora) && Number(cA2.custo_total_calc) === totalGrade(gradeAgora) &&
    Math.abs(Number(consInd.custo_indireto_vinculado) - (totalGrade(gradeAgora) + 30000)) < 0.005 && Number(itemPreco.grade_rev) === 2,
  JSON.stringify({ antesDeValer, depois: itemPreco.valor_total, esperado: totalGrade(gradeAgora), agr: cA2.custo_total_calc, vinculado: consInd.custo_indireto_vinculado })
)

// plano em edição: os meses padrão vêm dele; item com tarefa no plano não muda de modo
const [planInd] = await q('planejamento', (t) => t.insert({ obra_id: obraInd.id, nome: 'Rev 0', data_referencia_inicio: '2026-11-02', prazo: '2027-06-15' }).select())
const cfgInd = { custo_periodicidade: 'mes', receita_modo: 'mesma_logica_custo' }
const tarefaV = await sb.rpc('criar_tarefa_indireta', { p_planejamento_id: planInd.id, p_item_orcamentario_id: agrV.id, p_indireto_config: cfgInd })
const tarefaA = await sb.rpc('criar_tarefa_indireta', { p_planejamento_id: planInd.id, p_item_orcamentario_id: agrA.id, p_indireto_config: { ...cfgInd, distribuicao: 'continuo' } })
const tarefasA = await q('planejamento_tarefa', (t) => t.select('id').eq('planejamento_id', planInd.id).eq('item_orcamentario_id', agrA.id))
check(
  'tarefa contínua para item analítico é recusada (a dele é mês a mês, 0077); a do valor fechado é criada',
  !tarefaV.error && !!tarefaV.data && !!tarefaA.error && /mês a mês/.test(tarefaA.error.message) && tarefasA.length === 0,
  tarefaV.error?.message ?? tarefaA.error?.message?.slice(0, 90)
)
const viraComTarefa = await sb.rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'analitico' })
check('mudar para composição mês a mês é recusado com tarefa do item no plano em edição', !!viraComTarefa.error && /plano em edição/.test(viraComTarefa.error.message) && (await indItem(indV.id)).modo === 'valor', viraComTarefa.error?.message?.slice(0, 90))
await q('planejamento_tarefa', (t) => t.delete().eq('id', tarefaV.data).select())
const [agrDois] = await q('item_orcamentario', (t) =>
  t.insert({ obra_id: obraInd.id, tipo: 'servico_grupo', descricao: 'Canteiro (2)', qtd_ref_modo: 'manual', quantidade_referencia: 1, unidade_referencia: 'vb', indireto_id: indV.id }).select()
)
const viraDuplo = await sb.rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'analitico' })
check('mudar para composição mês a mês é recusado com o item ligado a dois serviços', !!viraDuplo.error && /2 serviços/.test(viraDuplo.error.message), viraDuplo.error?.message?.slice(0, 90))
await q('item_orcamentario', (t) => t.delete().eq('id', agrDois.id).select())
const vira = await rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'analitico' })
const cV2 = await custoAgr(agrV.id)
check(
  'valor fechado vira composição: total zero até preencher, meses do plano (nov/26 a jun/27 = 8) e o serviço acompanha',
  vira.ok && vira.modo === 'analitico' && vira.meses === 8 && Number(vira.valor_total) === 0 && Number(vira.rev) === 1 && Number(cV2.custo_total_calc) === 0,
  JSON.stringify({ vira, cV2 })
)
const repete = await rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'analitico', _meses: 3 })
check('definir o mesmo modo não muda nada', repete.ok && repete.inalterado === true && repete.meses === 8 && Number(repete.rev) === 1, JSON.stringify(repete))
const gV = await gradeSalvar(indV.id, { rev: 1, meses: 2, insumos: [{ recurso_id: recInd['VE-01'], qtd: { 1: 1, 2: 0.5 } }] })
const voltaSem = await rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'valor' })
const itemAntesVolta = await indItem(indV.id)
const volta = await rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'valor', _apagar_composicao: true })
const insumosV = await q('indireto_insumo', (t) => t.select('id').eq('indireto_id', indV.id))
const cV3 = await custoAgr(agrV.id)
// 6.400,005 → 6.400,01 no mês 1 e 3.200,0025 → 3.200,00 no mês 2
check(
  'voltar a valor fechado pede a confirmação de apagar a composição; confirmada, o total fica como o valor e a composição sai',
  gV.data?.ok && Number(gV.data.valor_total) === 9600.01 && voltaSem.ok === false && voltaSem.motivo === 'apagar_composicao' && voltaSem.insumos === 1 &&
    itemAntesVolta.modo === 'analitico' && volta.ok && volta.modo === 'valor' && volta.meses === null && Number(volta.valor_total) === 9600.01 &&
    insumosV.length === 0 && Number(cV3.custo_total_calc) === 57600.06 && (await rpc('indireto_analitico_json', { _indireto_id: indV.id })) === null,
  JSON.stringify({ gV: gV.data ?? gV.error?.message, voltaSem, volta, cV3 })
)
const gradeNoValor = await gradeSalvar(indV.id, { rev: Number(volta.rev), insumos: [] })
check('gravar grade em item de valor fechado é recusado', !!gradeNoValor.error && /valor fechado/.test(gradeNoValor.error.message), gradeNoValor.error?.message?.slice(0, 80))

// grade encurtada e substituída: o que passa do último mês e o insumo fora da lista saem
const g3 = await gradeSalvar(indA.id, { rev: 2, meses: 3, modo: 'substituir', insumos: [{ recurso_id: recInd['AD-01'], ordem: 5, qtd: { 1: 1, 3: 2 } }] })
const json3 = await rpc('indireto_analitico_json', { _indireto_id: indA.id })
check(
  'substituir: a grade fica igual à lista enviada (3 meses, 1 insumo)',
  g3.data?.ok && Number(g3.data.rev) === 3 && g3.data.meses === 3 && Number(g3.data.valor_total) === 60000 && json3.meses === 3 &&
    json3.insumos.length === 1 && JSON.stringify(json3.insumos[0].qtd) === '{"1":1,"3":2}' && json3.insumos[0].ordem === 5,
  g3.error?.message ?? JSON.stringify({ g3: g3.data, json3 })?.slice(0, 300)
)
const [planIndDepois] = await q('planejamento', (t) => t.select('recalculo_pendente').eq('id', planInd.id))
check('grade gravada marca o plano em edição para recalcular', planIndDepois.recalculo_pendente === true)

// trava da cadeia: com linha de base vigente, a grade e o modo não mudam
const promInd = await rpc('planejamento_promover', { _planejamento_id: planInd.id, _marcar_vigente: true })
const gTravada = await gradeSalvar(indA.id, { rev: 3, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 2: 1 } }] })
const modoTravado = await sb.rpc('indireto_definir_modo', { _indireto_id: indA.id, _modo: 'valor', _apagar_composicao: true })
const itemTravado = await indItem(indA.id)
check(
  'com linha de base vigente, gravar a grade e mudar o modo são recusados (orçamento travado)',
  promInd.vigente === true && !!gTravada.error && /Orçamento travado/.test(gTravada.error.message) && !!modoTravado.error && /Orçamento travado/.test(modoTravado.error.message) &&
    Number(itemTravado.grade_rev) === 3 && Number(itemTravado.valor_total) === 60000 && itemTravado.modo === 'analitico',
  `${gTravada.error?.message?.slice(0, 60)} | ${modoTravado.error?.message?.slice(0, 60)}`
)
await rpc('desmarcar_vigente', { _obra_id: obraInd.id })
await rpc('planejamento_copiar', { _origem_id: planInd.id, _nome: 'Rev 1 (edição)', _inicio: null })
const gLivre = await gradeSalvar(indA.id, { rev: 3, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 2: 1 } }] })
check('com plano em edição de novo, a grade volta a gravar', gLivre.data?.ok === true && Number(gLivre.data.valor_total) === 80000 && Number(gLivre.data.rev) === 4, gLivre.error?.message ?? JSON.stringify(gLivre.data))

// 0077: o indireto mês a mês no cronograma. Plano em edição "Rev 1" (início 02/11/2026); item novo, com venda
const [rev1] = await q('planejamento', (t) => t.select('id, data_referencia_inicio').eq('obra_id', obraInd.id).eq('is_baseline', false))
const orcInd = await fn('import-orcamento', {
  obra_id: obraInd.id,
  itens: [
    { row: 2, codigo: '01', descricao: 'ADMINISTRAÇÃO' },
    { row: 3, codigo: '01.01', descricao: 'Administração local da obra', unidade: 'mês', quantidade: 4, venda_unitaria: 25000 }
  ],
  alocacoes: [{ row: 3, codigo: '01.01', criterio: 'percentual', compoe: true, destinos: pct([['Administração do plano', 100]]) }],
  opcoes: {}
})
const [agrP0] = await q('item_orcamentario', (t) => t.select('id').eq('obra_id', obraInd.id).eq('tipo', 'servico_grupo').eq('descricao', 'Administração do plano'))
const [indP] = await q('indireto_item', (t) =>
  t.insert({ obra_id: obraInd.id, codigo: 'IP-01', descricao: 'Administração do plano', tipo: 'admin_local', valor_total: 0, modo: 'analitico', meses: 4 }).select()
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
const [agrP] = await q('item_orcamentario', (t) => t.select('id, venda_total_calc, custo_total_calc').eq('id', agrP0.id))
check(
  'item mês a mês do plano: grade de 4 meses e venda de 100.000 no serviço ligado',
  orcInd.ok && gP.data?.ok === true && Number(gP.data.valor_total) === totalGrade(gradeP) && Number(agrP.venda_total_calc) === 100000 && Number(agrP.custo_total_calc) === totalGrade(gradeP),
  JSON.stringify({ g: gP.data ?? gP.error?.message, agrP })
)
const cfgMes = { receita_modo: 'mesma_logica_custo', distribuicao: 'analitico' }
const tarefaP = await sb.rpc('criar_tarefa_indireta', { p_planejamento_id: rev1.id, p_item_orcamentario_id: agrP.id, p_indireto_config: cfgMes })
const tarefaP2 = await sb.rpc('criar_tarefa_indireta', { p_planejamento_id: rev1.id, p_item_orcamentario_id: agrP.id, p_indireto_config: cfgMes })
const tarefaVMes = await sb.rpc('criar_tarefa_indireta', { p_planejamento_id: rev1.id, p_item_orcamentario_id: agrV.id, p_indireto_config: cfgMes })
const tarefaPCont = await sb.rpc('criar_tarefa_indireta', { p_planejamento_id: rev1.id, p_item_orcamentario_id: agrP.id, p_indireto_config: { custo_periodicidade: 'mes', receita_modo: 'mesma_logica_custo', distribuicao: 'continuo' } })
const tarefasP = await q('planejamento_tarefa', (t) => t.select('id').eq('planejamento_id', rev1.id).eq('item_orcamentario_id', agrP.id))
check(
  'tarefa mês a mês do item analítico é criada; a segunda do mesmo item, a contínua dele e a mês a mês de item de valor fechado são recusadas',
  !tarefaP.error && !!tarefaP.data && /uma vez só/.test(tarefaP2.error?.message ?? '') && /só vale para indireto em composição/.test(tarefaVMes.error?.message ?? '') &&
    /mês a mês/.test(tarefaPCont.error?.message ?? '') && tarefasP.length === 1,
  [tarefaP.error?.message, tarefaP2.error?.message, tarefaVMes.error?.message, tarefaPCont.error?.message].map((x) => (x ?? 'ok').slice(0, 50)).join(' | ')
)
const [cfgP] = await q('planejamento_tarefa_indireto', (t) => t.select('distribuicao, custo_periodicidade, custo_unitario, offset_dias_antes, parcela_percentual').eq('tarefa_id', tarefaP.data))
const semDist = await sb.rpc('criar_tarefa_indireta', { p_planejamento_id: rev1.id, p_item_orcamentario_id: agrA.id, p_indireto_config: { receita_modo: 'mesma_logica_custo' } })
const [cfgSemDist] = semDist.data ? await q('planejamento_tarefa_indireto', (t) => t.select('distribuicao').eq('tarefa_id', semDist.data)) : [null]
if (semDist.data) await q('planejamento_tarefa', (t) => t.delete().eq('id', semDist.data).select('id'))
check(
  'mês a mês: sem periodicidade, folgas, parcela nem custo próprio; sem "distribuicao", o banco escolhe pelo modo do item',
  cfgP?.distribuicao === 'analitico' && cfgP.custo_periodicidade === 'mes' && cfgP.custo_unitario === null && cfgP.offset_dias_antes === 0 && cfgP.parcela_percentual === null &&
    cfgSemDist?.distribuicao === 'analitico',
  JSON.stringify({ cfgP, cfgSemDist, erro: semDist.error?.message })
)

// cálculo: o custo da tarefa é o total da grade ao centavo, e a soma das semanas também
const rP = await calcular(rev1.id)
const vistaP = async (planejamento) =>
  (await q('vw_planejamento_tarefa_completa', (t) =>
    t.select('id, data_inicio, data_fim, quantidade_alocada, custo_total_calc, receita_total_calc, indireto_config, indireto_analitico, indireto_semanas').eq('planejamento_id', planejamento).eq('item_orcamentario_id', agrP.id)
  ))[0]
const vP = await vistaP(rev1.id)
const somaCent = (xs, k) => xs.reduce((a, x) => a + Math.round(Number(x[k]) * 100), 0) / 100
check(
  'cálculo do mês a mês: custo do plano = valor_total do orçamento ao centavo; barra de nov/26 a fev/27 (4 meses); receita = venda do item',
  Number(vP.custo_total_calc) === Number((await indItem(indP.id)).valor_total) && Number(vP.custo_total_calc) === totalGrade(gradeP) &&
    Number(vP.receita_total_calc) === 100000 && vP.data_inicio === '2026-11-02' && vP.data_fim === '2027-02-28' && Number(vP.quantidade_alocada) === 4 &&
    vP.indireto_analitico?.meses === 4 && vP.indireto_config?.distribuicao === 'analitico' && rP.indiretos.length === 1,
  JSON.stringify({ vP: { ...vP, indireto_semanas: vP.indireto_semanas?.length, indireto_analitico: !!vP.indireto_analitico }, total: totalGrade(gradeP) })
)
check(
  'perfil semanal do indireto gravado: a soma das semanas = custo e receita da tarefa; janeiro (mês vazio) sem semana própria',
  vP.indireto_semanas.length > 10 && somaCent(vP.indireto_semanas, 'custo') === totalGrade(gradeP) && somaCent(vP.indireto_semanas, 'receita') === 100000 &&
    !vP.indireto_semanas.some((s) => s.semana_segunda >= '2027-01-04' && s.semana_segunda <= '2027-01-25'),
  `${vP.indireto_semanas.length} semanas · ${somaCent(vP.indireto_semanas, 'custo')} · ${somaCent(vP.indireto_semanas, 'receita')}`
)
const calcVelho = await rpc('planejamento_gravar_calculo', {
  _planejamento_id: rev1.id,
  _dados: { dados_rev: (await q('planejamento', (t) => t.select('dados_rev').eq('id', rev1.id)))[0].dados_rev, tarefas: [{ id: tarefaP.data, data_inicio: '2026-11-02', data_fim: '2030-01-01', quantidade: 99 }], indiretos: [{ tarefa_id: tarefaP.data, custo_total_calc: 1, receita_total_calc: 1, custo_taxas_calc: 0, periodos_calc: 99 }] }
})
const vVelho = await vistaP(rev1.id)
check(
  'navegador antigo (sem a chave do perfil semanal) não apaga o perfil nem regrava a tarefa mês a mês',
  calcVelho.ok && calcVelho.indiretos_semana === null && vVelho.indireto_semanas.length === vP.indireto_semanas.length && Number(vVelho.custo_total_calc) === Number(vP.custo_total_calc) && vVelho.data_fim === vP.data_fim,
  JSON.stringify({ calcVelho, custo: vVelho.custo_total_calc, fim: vVelho.data_fim })
)

// grade mudou: o plano precisa recalcular antes de travar
const gP2 = await gradeSalvar(indP.id, { rev: Number(gP.data.rev), insumos: [{ recurso_id: recInd['AD-01'], qtd: { 4: 1 } }] })
gradeP[0].qtd = { 1: 1, 2: 1, 4: 1 }
const [pend] = await q('planejamento', (t) => t.select('recalculo_pendente').eq('id', rev1.id))
const promoVelha = await sb.rpc('planejamento_promover', { _planejamento_id: rev1.id, _marcar_vigente: false })
check('grade do mês a mês mudou: o plano fica para recalcular e travar antes disso é recusado', gP2.data?.ok === true && pend.recalculo_pendente === true && /desatualizado/.test(promoVelha.error?.message ?? ''), promoVelha.error?.message?.slice(0, 80))
await calcular(rev1.id)
const promoRev1 = await rpc('planejamento_promover', { _planejamento_id: rev1.id, _marcar_vigente: false })
const [premP] = await q('planejamento_lb_premissa', (t) => t.select('indireto_analitico').eq('tarefa_id', tarefaP.data))
const jsonP = await rpc('indireto_analitico_json', { _indireto_id: indP.id })
const vLb = await vistaP(rev1.id)
check(
  'promover: a linha de base guarda a composição (quantidades e preço) e o custo recalculado',
  promoRev1.ok && JSON.stringify(premP?.indireto_analitico?.insumos?.map((i) => [i.recurso_id, i.preco, i.qtd])) === JSON.stringify(jsonP.insumos.map((i) => [i.recurso_id, i.preco, i.qtd])) &&
    Number(vLb.custo_total_calc) === totalGrade(gradeP),
  JSON.stringify({ prem: premP?.indireto_analitico?.insumos?.[0], custo: vLb.custo_total_calc, esperado: totalGrade(gradeP) })
)

// linha de base imutável: a configuração do indireto e o perfil semanal
const updLb = await sb.from('planejamento_tarefa_indireto').update({ receita_modo: 'percentual_dos_servicos', receita_percentual: 100 }).eq('tarefa_id', tarefaP.data).select('tarefa_id')
const rpcLb = await sb.rpc('atualizar_tarefa_indireta', { p_tarefa_id: tarefaP.data, p_indireto_config: { aplica_taxas: false } })
const insSem = await sb.from('planejamento_tarefa_indireto_semana').insert({ tarefa_id: tarefaP.data, semana_segunda: '2030-01-07', custo: 1, receita: 1 })
const delSem = await sb.from('planejamento_tarefa_indireto_semana').delete().eq('tarefa_id', tarefaP.data).select('semana_segunda')
const vLb2 = await vistaP(rev1.id)
check(
  'linha de base: update na configuração do indireto (direto e pela função) e gravação direta no perfil semanal são recusados',
  !!updLb.error && !!rpcLb.error && !!insSem.error && (!!delSem.error || (delSem.data ?? []).length === 0) &&
    vLb2.indireto_config?.receita_modo === 'mesma_logica_custo' && vLb2.indireto_semanas.length === vLb.indireto_semanas.length,
  [updLb.error?.message, rpcLb.error?.message, insSem.error?.code, delSem.error?.code ?? `${delSem.data?.length} apagadas`].map((x) => String(x ?? 'passou').slice(0, 40)).join(' | ')
)

// grade redistribuída depois de travar (mesmo total; a grade só muda com plano em edição): a linha de base acusa a
// premissa, não volta a ser vigente e segue a grade congelada
const copiaPre = await rpc('planejamento_copiar', { _origem_id: rev1.id, _nome: 'Rev 1b (edição)', _inicio: null })
const gP3 = await gradeSalvar(indP.id, { rev: Number(gP2.data.rev), insumos: [{ recurso_id: recInd['AD-01'], qtd: { 3: 1, 4: 0 } }] })
const diffP = await rpc('lb_premissas_diff', { _planejamento_id: rev1.id })
const vigP = await sb.rpc('marcar_vigente', { _planejamento_id: rev1.id })
const vLb3 = await vistaP(rev1.id)
const eLb = await carregarPlanoEntrada(rev1.id)
const iLb = calcularPlano(eLb, MODELO).resultado.indiretos.find((x) => x.tarefa_id === tarefaP.data)
check(
  'grade mudou depois de travar (mesmo total): a premissa acusa a composição, marcar como vigente é recusado e a linha de base segue a grade congelada',
  gP3.data?.ok === true && Number(gP3.data.valor_total) === totalGrade(gradeP) && diffP.mudou === true &&
    diffP.itens.some((i) => i.item_orcamentario_id === agrP.id && i.grade === true && !i.custo_unit) && !!vigP.error &&
    JSON.stringify(vLb3.indireto_analitico) === JSON.stringify(premP.indireto_analitico) &&
    iLb?.meses?.[2]?.custo === 0 && iLb?.meses?.[3]?.custo === 20000 && iLb?.custo_total === totalGrade(gradeP),
  JSON.stringify({ g: gP3.data ?? gP3.error?.message, diff: diffP.itens, vig: vigP.error?.message?.slice(0, 60), meses: iLb?.meses?.map((m) => m.custo) })
)

// cópia do plano: a distribuição segue o modo atual do item. Na "Rev 1b" o item de valor fechado ganha duas
// parcelas; travada, o item vira mês a mês e o item mês a mês volta a valor fechado (com um plano em edição vazio,
// que a trava do orçamento pede)
const parc = (pct, ancora) => ({ custo_periodicidade: 'mes', receita_modo: 'mesma_logica_custo', distribuicao: 'parcela', parcela_percentual: pct, parcela_ancora: ancora, parcela_dias: 10 })
await rpc('criar_tarefa_indireta', { p_planejamento_id: copiaPre.novo_id, p_item_orcamentario_id: agrV.id, p_indireto_config: parc('0.5', 'inicio'), p_ordem: 5 })
await rpc('criar_tarefa_indireta', { p_planejamento_id: copiaPre.novo_id, p_item_orcamentario_id: agrV.id, p_indireto_config: parc('0.5', 'fim'), p_ordem: 6 })
await calcular(copiaPre.novo_id)
await rpc('planejamento_promover', { _planejamento_id: copiaPre.novo_id, _marcar_vigente: false })
const [rascunho] = await q('planejamento', (t) => t.insert({ obra_id: obraInd.id, nome: 'Rascunho', data_referencia_inicio: '2026-11-02' }).select('id'))
const indV2 = await indItem(indV.id)
const viraV = await rpc('indireto_definir_modo', { _indireto_id: indV.id, _modo: 'analitico', _meses: 3 })
await rpc('indireto_grade_salvar', { _indireto_id: indV.id, _dados: { rev: Number(viraV.rev), insumos: [{ recurso_id: recInd['VE-01'], qtd: { 1: 1 } }] } })
const voltaP = await rpc('indireto_definir_modo', { _indireto_id: indP.id, _modo: 'valor', _apagar_composicao: true })
await q('planejamento', (t) => t.delete().eq('id', rascunho.id).select('id'))
const copiaInd = await rpc('planejamento_copiar', { _origem_id: copiaPre.novo_id, _nome: 'Rev 2 (edição)', _inicio: null })
const tarefas2 = await q('vw_planejamento_tarefa_completa', (t) => t.select('id, item_orcamentario_id, indireto_config').eq('planejamento_id', copiaInd.novo_id))
const dist2 = (item) => tarefas2.filter((x) => x.item_orcamentario_id === item).map((x) => x.indireto_config?.distribuicao)
const pcfg = tarefas2.find((x) => x.item_orcamentario_id === agrP.id)?.indireto_config
check(
  'copiar o plano: o item que virou mês a mês fica com uma tarefa mês a mês (a outra parcela sai) e o que voltou a valor fechado vira parcela de 100% da obra',
  indV2.modo === 'valor' && viraV.ok && voltaP.ok && copiaInd.ok && copiaInd.indiretos_ajustados === 2 && copiaInd.indiretos_removidos === 1 &&
    JSON.stringify(dist2(agrV.id)) === '["analitico"]' && JSON.stringify(dist2(agrP.id)) === '["parcela"]' &&
    Number(pcfg?.parcela_percentual) === 1 && pcfg?.parcela_ancora === 'inicio' && Number(pcfg?.parcela_dias) === 99999,
  JSON.stringify({ copiaInd, v: dist2(agrV.id), p: pcfg })
)
const rCopia = await calcular(copiaInd.novo_id)
check('a cópia ajustada calcula (o mês a mês do item que virou analítico com a grade nova)', rCopia.indiretos.some((x) => x.custo_total === 6400.01), JSON.stringify(rCopia.indiretos.map((x) => x.custo_total)))

// ── 14. Conserva (migrações 0078, 0079 e 0081): modalidade, cadastro, forma de medir, app de campo e prontidão ─
// Fica antes da seção 11 porque ela confere o acesso às funções e tabelas daqui.
const obraCons = await fn('create-obra', { empresa_id: empresa.id, nome: `Obra conserva ${STAMP}`, codigo: `CONS-${STAMP}` })
const consv = {}
{
  const OC = obraCons.id
  // modalidade: exige a capacidade da empresa, pela função e pela tabela
  const semCap = await sb.rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })
  const diretoSemCap = await sb.from('obras').update({ modalidade: 'conserva' }).eq('id', OC).select('modalidade')
  check('conserva: sem a capacidade da empresa a modalidade é recusada (pela função e direto na tabela)', !!semCap.error && /habilitada/.test(semCap.error.message) && !!diretoSemCap.error, `${semCap.error?.message} / ${diretoSemCap.error?.message}`)
  const svForaDaConserva = await sb.rpc('conserva_servico_salvar', { _obra_id: OC, _servico: { descricao: 'Roçada', unidade: 'ha' } })
  check('conserva: serviço sem composição só é cadastrado em obra de conserva', !!svForaDaConserva.error && /conserva/.test(svForaDaConserva.error.message), svForaDaConserva.error?.message)
  await q('empresa_capacidade', (t) => t.upsert({ empresa_id: empresa.id, chave: 'conserva', valor: true }).select())
  const comCap = await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })
  const modInvalida = await sb.rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'duplicacao' })
  const [obraLida] = await q('obras', (t) => t.select('modalidade').eq('id', OC))
  check('conserva: com a capacidade a obra vira conserva; modalidade que não existe é recusada', comCap === 'conserva' && obraLida.modalidade === 'conserva' && !!modInvalida.error, `${comCap} / ${modInvalida.error?.message}`)

  // local: eixo com lados, traçado pequeno (três pontos para oeste, ≈ 2.130 m) e marcos de km
  const [br] = await q('obra_trecho', (t) => t.insert({ obra_id: OC, nome: 'BR-060', unidade_espaco_padrao: 'km', comprimento_m: 2000, marcador_valor_inicial: 190, lado_rotulos: { LD: 'Sul', LE: 'Norte' } }).select())
  const [patioC] = await q('obra_trecho', (t) => t.insert({ obra_id: OC, nome: 'Pátio', tipo: 'area' }).select())
  consv.trecho = br.id
  const ladoRuim = await sb.from('obra_trecho').update({ lado_rotulos: { XX: 'Sul' } }).eq('id', br.id).select('id')
  const ladoVazio = await sb.from('obra_trecho').update({ lado_rotulos: { LD: '' } }).eq('id', br.id).select('id')
  check('lados do local: só LD, CC e LE, com nome', !!ladoRuim.error && /LD, CC ou LE/.test(ladoRuim.error.message) && !!ladoVazio.error, `${ladoRuim.error?.message} / ${ladoVazio.error?.message}`)
  await q('obra_trecho', (t) => t.update({ geometry_geojson: { type: 'LineString', coordinates: [[-49.3, -16.7], [-49.31, -16.7], [-49.32, -16.7]] }, geometry_comprimento_m: 2130.1 }).eq('id', br.id).select('id'))
  await sb.from('obra_trecho').update({ geometry_campo: { versao: 'forjada', passo_m: 1, pontos: [] } }).eq('id', br.id)
  const [brLido] = await q('obra_trecho', (t) => t.select('comprimento_m, geometry_campo').eq('id', br.id))
  const pts = brLido.geometry_campo?.pontos ?? []
  check(
    'eixo do app: o banco reamostra o traçado a cada 50 m com a distância acumulada, guarda o fim e ignora o que a tela mandar',
    Number(brLido.comprimento_m) === 2130.1 && brLido.geometry_campo?.passo_m === 50 && /^[0-9a-f]{12}$/.test(brLido.geometry_campo?.versao ?? '') &&
      pts.length === 44 && pts[0][2] === 0 && pts[1][2] === 50 && pts[42][2] === 2100 && Math.abs(pts[43][2] - 2130.1) < 0.5 &&
      pts[0][0] === -16.7 && pts[0][1] === -49.3 && Math.abs(pts[1][1] - -49.300469) < 0.000002,
    JSON.stringify({ n: pts.length, p1: pts[1], fim: pts[pts.length - 1], versao: brLido.geometry_campo?.versao })
  )
  const marcos = [{ km: 190, lat: -16.7, lng: -49.3 }, { km: 191, lat: -16.7001, lng: -49.309389 }, { km: 192, lat: -16.7, lng: -49.318777 }]
  const nMarcos = await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: marcos })
  const lerMarcos = () => q('obra_trecho_marco', (t) => t.select('km, posicao_m, dist_m, obra_id').eq('trecho_id', br.id).order('km'))
  let mk = await lerMarcos()
  check(
    'marcos de km: o banco calcula a posição pela numeração e a distância no traçado',
    nMarcos === 3 && mk.length === 3 && mk.every((m) => m.obra_id === OC) && Number(mk[0].posicao_m) === 0 && Number(mk[0].dist_m) === 0 &&
      Number(mk[1].posicao_m) === 1000 && Math.abs(Number(mk[1].dist_m) - 1000) < 2 && Number(mk[2].posicao_m) === 2000 && Math.abs(Number(mk[2].dist_m) - 2000) < 2,
    JSON.stringify(mk.map((m) => [m.km, m.posicao_m, m.dist_m]))
  )
  const marcoFora = await sb.rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: [...marcos, { km: 195, lat: -16.7, lng: -49.3195 }] })
  const marcoContra = await sb.rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: [{ km: 190, lat: -16.7, lng: -49.318777 }, { km: 191, lat: -16.7, lng: -49.309389 }, { km: 192, lat: -16.7, lng: -49.3 }] })
  const marcoLonge = await sb.rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: [{ km: 190, lat: -16.7, lng: -49.3 }, { km: 191, lat: -16.76, lng: -49.309389 }] })
  const marcoRepetido = await sb.rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: [marcos[0], marcos[0]] })
  const marcoEmArea = await sb.rpc('trecho_marcos_salvar', { _trecho_id: patioC.id, _marcos: marcos })
  mk = await lerMarcos()
  check(
    'marcos de km: fora do local, contra o traçado, longe do eixo, repetido e em área são recusados, e os marcos gravados ficam',
    /fora do local/.test(marcoFora.error?.message ?? '') && /não acompanham o traçado/.test(marcoContra.error?.message ?? '') && /m do traçado/.test(marcoLonge.error?.message ?? '') &&
      /repetidos/.test(marcoRepetido.error?.message ?? '') && /só em eixo/.test(marcoEmArea.error?.message ?? '') && mk.length === 3,
    [marcoFora, marcoContra, marcoLonge, marcoRepetido, marcoEmArea].map((r) => r.error?.message?.slice(0, 40) ?? 'passou').join(' | ')
  )
  await q('obra_trecho', (t) => t.update({ marcador_valor_inicial: 189.5 }).eq('id', br.id).select('id'))
  const mkDeslocado = await lerMarcos()
  await q('obra_trecho', (t) => t.update({ marcador_valor_inicial: 190 }).eq('id', br.id).select('id'))
  mk = await lerMarcos()
  check('marcos de km: mudar a numeração do local refaz a posição dos marcos', Number(mkDeslocado[0].posicao_m) === 500 && Number(mkDeslocado[2].posicao_m) === 2500 && Number(mk[0].posicao_m) === 0, JSON.stringify(mkDeslocado.map((m) => m.posicao_m)))

  // equipe, equipamentos com apelido e contrato
  const [encC] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'Encarregado da roçada' }).select())
  const [eqC] = await q('equipe', (t) => t.insert({ obra_id: OC, nome: 'Roçada 1', tipo: 'Conserva', encarregado_id: encC.id }).select())
  const [eqC2] = await q('equipe', (t) => t.insert({ obra_id: OC, nome: 'Remendo 1', tipo: 'Conserva' }).select())
  const [trator, trator2, trator3] = await q('frota_veiculo', (t) => t.insert([
    { empresa_id: empresa.id, prefixo: `TR1-${STAMP}`, tipo: 'trator', modelo: 'Trator com roçadeira' },
    { empresa_id: empresa.id, prefixo: `TR2-${STAMP}`, tipo: 'trator' },
    { empresa_id: empresa.id, prefixo: `TR3-${STAMP}`, tipo: 'trator' }
  ]).select().order('prefixo'))
  consv.veiculos = [trator.id, trator2.id, trator3.id]
  const [tp01] = await q('obra_equipamento', (t) => t.insert({ obra_id: OC, veiculo_id: trator.id, apelido: ' TP 01 ', equipe_id: eqC.id }).select())
  const [tpInativo] = await q('obra_equipamento', (t) => t.insert({ obra_id: OC, veiculo_id: trator3.id, apelido: 'TP 09', ativo: false }).select())
  const apelidoRepetido = await sb.from('obra_equipamento').insert({ obra_id: OC, veiculo_id: trator2.id, apelido: 'TP 01' })
  const [eqCampo] = await q('equipe', (t) => t.insert({ obra_id: obraCampo.id, nome: 'Equipe de outra obra', tipo: 'Geral' }).select())
  const equipeDeOutraObra = await sb.from('obra_equipamento').insert({ obra_id: OC, veiculo_id: trator2.id, apelido: 'TP 02', equipe_id: eqCampo.id })
  const [tpOutraObra] = await q('obra_equipamento', (t) => t.insert({ obra_id: obraCampo.id, veiculo_id: trator2.id, apelido: 'TP 02' }).select())
  const veiculoEmUso = await sb.from('frota_veiculo').delete().eq('id', trator.id).select('id')
  check(
    'equipamento da obra: apelido único (sem espaços nas pontas), equipe da mesma obra, tipo trator na frota e veículo em uso não é excluído',
    tp01.apelido === 'TP 01' && trator.tipo === 'trator' && !!apelidoRepetido.error && /Equipe de outra obra/.test(equipeDeOutraObra.error?.message ?? '') && !!tpOutraObra.id && !!veiculoEmUso.error,
    `${tp01.apelido} / ${apelidoRepetido.error?.code} / ${equipeDeOutraObra.error?.message} / ${veiculoEmUso.error?.code}`
  )
  const [contrato] = await q('obra_contrato', (t) => t.insert({ obra_id: OC, numero: '10', nome: 'Conserva BR-060', vigencia_inicio: '2026-05-01', vigencia_fim: '2027-04-30' }).select())
  const contratoRepetido = await sb.from('obra_contrato').insert({ obra_id: OC, numero: '10' })
  const [contratoCampo] = await q('obra_contrato', (t) => t.insert({ obra_id: obraCampo.id, numero: '99' }).select())

  // serviços lançáveis sem orçamento: item do orçamento + serviço de custo sem composição + forma de medir
  const sv = (s) => rpc('conserva_servico_salvar', { _obra_id: OC, _servico: s })
  const rocada = await sv({ descricao: 'Roçada mecanizada', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true, pede_chuva: true, pede_gps: true })
  const remendo = await sv({ descricao: 'Remendo profundo', unidade: 't', modo_medicao: 'dimensoes', medida_fator: 2.4, pede_lado: true, pede_faixa: true })
  const drenagem = await sv({ descricao: 'Limpeza de drenagem', unidade: 'm', modo_medicao: 'extensao', pede_lado: true, quantidade: 5000 })
  const poda = await sv({ descricao: 'Poda', unidade: 'un', modo_medicao: 'contagem', exige_local: true, medida_fator: 7 })
  const comum = await sv({ descricao: 'Serviço por quantidade', unidade: 'm³', pede_lado: true, codigo: 'QTD-01' })
  consv.servico = rocada
  const svComPreco = await sb.rpc('conserva_servico_salvar', { _obra_id: OC, _servico: { descricao: 'Com preço', unidade: 'm', preco_venda: 10 } })
  const svSemUnidade = await sb.rpc('conserva_servico_salvar', { _obra_id: OC, _servico: { descricao: 'Sem unidade' } })
  const svCodigoRepetido = await sb.rpc('conserva_servico_salvar', { _obra_id: OC, _servico: { descricao: 'Outro', unidade: 'm', codigo: 'QTD-01' } })
  const svViagens = await sb.from('servico_parametro').update({ modo_lancamento: 'viagens' }).eq('item_orcamentario_id', rocada).select('modo_lancamento')
  const lerServicos = async () => {
    const itens = await q('item_orcamentario', (t) => t.select('id, codigo, descricao, tipo, unidade_referencia, qtd_ref_modo, quantidade_referencia, servico:servico_id(codigo, nome, unidade)').eq('obra_id', OC).order('codigo'))
    const pars = await q('servico_parametro', (t) => t.select('item_orcamentario_id, modo_medicao, medida_fator, pede_lado, pede_faixa, pede_chuva, pede_gps, exige_local, modo_lancamento').eq('obra_id', OC))
    return new Map(itens.map((i) => [i.id, { ...i, par: pars.find((p) => p.item_orcamentario_id === i.id) }]))
  }
  let svs = await lerServicos()
  check(
    'conserva_servico_salvar: cria o serviço do orçamento com quantidade manual, o serviço de custo sem composição e a forma de medir',
    svs.size === 5 && [...svs.values()].every((s) => s.tipo === 'servico_grupo' && /^S\d+$/.test(s.codigo) && s.qtd_ref_modo === 'manual' && !!s.servico && !!s.par) &&
      svs.get(rocada).servico.codigo === 'CS001' && svs.get(rocada).servico.unidade === 'ha' && svs.get(rocada).unidade_referencia === 'ha' && svs.get(comum).servico.codigo === 'QTD-01' &&
      Number(svs.get(drenagem).quantidade_referencia) === 5000 && Number(svs.get(rocada).quantidade_referencia) === 0,
    JSON.stringify([...svs.values()].map((s) => [s.codigo, s.servico?.codigo, s.par?.modo_medicao]))
  )
  check(
    'forma de medir: extensão e dimensões ligam o local obrigatório; contagem e quantidade não usam fator; quantidade não pede lado',
    svs.get(rocada).par.modo_medicao === 'extensao_largura' && Number(svs.get(rocada).par.medida_fator) === 0.0001 && svs.get(rocada).par.exige_local === true && svs.get(rocada).par.pede_lado === true && svs.get(rocada).par.pede_gps === true &&
      svs.get(remendo).par.exige_local === true && Number(svs.get(remendo).par.medida_fator) === 2.4 && svs.get(remendo).par.pede_faixa === true && svs.get(drenagem).par.exige_local === true &&
      svs.get(poda).par.modo_medicao === 'contagem' && Number(svs.get(poda).par.medida_fator) === 1 &&
      svs.get(comum).par.modo_medicao === 'quantidade' && svs.get(comum).par.pede_lado === false && svs.get(comum).par.exige_local === false,
    JSON.stringify([...svs.values()].map((s) => s.par))
  )
  check(
    'conserva_servico_salvar: preço de venda, serviço sem unidade e código repetido são recusados; viagens não combinam com forma de medir',
    /preço de venda/.test(svComPreco.error?.message ?? '') && /unidade/.test(svSemUnidade.error?.message ?? '') && /Já existe um serviço/.test(svCodigoRepetido.error?.message ?? '') && /viagens/.test(svViagens.error?.message ?? ''),
    [svComPreco, svSemUnidade, svCodigoRepetido, svViagens].map((r) => r.error?.message?.slice(0, 40) ?? 'passou').join(' | ')
  )
  const podaDeNovo = await sv({ id: poda, descricao: 'Poda de árvore', pede_lado: true })
  svs = await lerServicos()
  check(
    'conserva_servico_salvar: na alteração só muda o que veio (descrição e lado; unidade, forma e local ficam)',
    podaDeNovo === poda && svs.size === 5 && svs.get(poda).descricao === 'Poda de árvore' && svs.get(poda).servico.nome === 'Poda de árvore' && svs.get(poda).unidade_referencia === 'un' &&
      svs.get(poda).par.modo_medicao === 'contagem' && svs.get(poda).par.exige_local === true && svs.get(poda).par.pede_lado === true,
    JSON.stringify(svs.get(poda))
  )
  await sv({ id: poda, pede_lado: false })

  // frentes de serviço e os serviços de cada uma
  const [fRocada, fRemendo, fDrenagem] = await q('obra_frente', (t) => t.insert([
    { obra_id: OC, contrato_id: contrato.id, nome: 'Roçada mecanizada', layout: 'area_lado', executor: 'equipamento', ordem: 1 },
    { obra_id: OC, contrato_id: contrato.id, nome: 'Remendos', layout: 'dimensoes', ordem: 2 },
    { obra_id: OC, nome: 'Drenagem', layout: 'extensao_lados', ordem: 3 }
  ], { defaultToNull: false }).select().order('ordem'))
  consv.frente = fRocada.id
  const frenteLayoutRuim = await sb.from('obra_frente').insert({ obra_id: OC, nome: 'Layout que não existe', layout: 'tabela' })
  const frenteContratoAlheio = await sb.from('obra_frente').insert({ obra_id: OC, nome: 'Contrato de outra obra', layout: 'contagem', contrato_id: contratoCampo.id })
  const frenteRepetida = await sb.from('obra_frente').insert({ obra_id: OC, nome: 'Remendos', layout: 'contagem' })
  const fs = (frente, servicos) => rpc('conserva_frente_servicos_salvar', { _frente_id: frente, _servicos: servicos })
  await fs(fRocada.id, [remendo, rocada])
  const nRocada = await fs(fRocada.id, [rocada])
  await fs(fRemendo.id, [{ item_orcamentario_id: remendo, rotulo: 'Remendo' }])
  await fs(fDrenagem.id, [drenagem, poda])
  const [itemDeOutraObra] = await q('item_orcamentario', (t) => t.select('id').eq('obra_id', obraId).eq('tipo', 'servico_grupo').limit(1))
  const servicoAlheio = await sb.rpc('conserva_frente_servicos_salvar', { _frente_id: fDrenagem.id, _servicos: [drenagem, itemDeOutraObra.id] })
  const daFrente = await q('obra_frente_servico', (t) => t.select('frente_id, item_orcamentario_id, rotulo, ordem, obra_id').eq('obra_id', OC).order('ordem'))
  check(
    'contratos e frentes: número e nome únicos na obra, layout e contrato conferidos; a lista de serviços é trocada inteira e serviço de outra obra desfaz a troca',
    !!contratoRepetido.error && !!frenteLayoutRuim.error && /Contrato de outra obra/.test(frenteContratoAlheio.error?.message ?? '') && !!frenteRepetida.error && nRocada === 1 && /outra obra/.test(servicoAlheio.error?.message ?? '') &&
      daFrente.length === 4 && daFrente.filter((x) => x.frente_id === fRocada.id).length === 1 && daFrente.find((x) => x.frente_id === fRemendo.id)?.rotulo === 'Remendo' &&
      daFrente.filter((x) => x.frente_id === fDrenagem.id).map((x) => x.item_orcamentario_id).join() === [drenagem, poda].join(),
    `${frenteLayoutRuim.error?.code} / ${frenteContratoAlheio.error?.message} / ${servicoAlheio.error?.message} / ${daFrente.length}`
  )

  // lançamentos (web e MCP gravam por producao_salvar)
  const reg = (r) => ({ obra_id: OC, data: iso(ontem), trecho_id: br.id, ...r })
  const salvar = async (r, origem = 'app') => (await rpc('producao_salvar', { _registros: [reg(r)], _origem: origem, _importacao_id: null })).ids[0]
  const tentar = (r, origem = 'app') => sb.rpc('producao_salvar', { _registros: [reg(r)], _origem: origem, _importacao_id: null })
  const lerProd = async (id) => (await q('acompanhamento_producao', (t) => t.select('*').eq('id', id)))[0]
  const motivo = (r) => r.error?.message ?? 'passou'

  const idRocada = await salvar({
    item_orcamentario_id: rocada, quantidade: 999, posicao_inicio_m: 500, posicao_fim_m: 1200, lado: 'LD', largura_m: 4, equipamento_id: tp01.id, chuva: true,
    gps: { inicio: { lat: -16.7, lng: -49.3047, precisao_m: 6, posicao_m: 520 }, fim: { lat: -16.7, lng: -49.3113, posicao_m: 1190 } }
  })
  const pRocada = await lerProd(idRocada)
  check(
    'extensão × largura: a área em hectares é calculada pelo banco mesmo com a quantidade errada (700 m × 4 m = 0,28 ha)',
    Number(pRocada.quantidade) === 0.28 && Number(pRocada.comprimento_m) === 700 && Number(pRocada.largura_m) === 4 && pRocada.unidade === 'ha' && pRocada.lado === 'LD' && pRocada.chuva === true,
    JSON.stringify([pRocada.quantidade, pRocada.comprimento_m, pRocada.unidade])
  )
  check(
    'lançamento por equipamento: a frente única do serviço é preenchida e a equipe e o encarregado vêm do equipamento',
    pRocada.frente_id === fRocada.id && pRocada.equipamento_id === tp01.id && pRocada.equipe_id === eqC.id && pRocada.encarregado_id === encC.id,
    JSON.stringify([pRocada.frente_id === fRocada.id, pRocada.equipe_id === eqC.id, pRocada.encarregado_id === encC.id])
  )
  check('gps_desvio_m: a maior diferença entre o km lançado e o km pelo celular (20 m)', Number(pRocada.gps_desvio_m) === 20 && pRocada.gps?.inicio?.precisao_m === 6, String(pRocada.gps_desvio_m))
  const idRocInv = await salvar({ item_orcamentario_id: rocada, posicao_inicio_m: 1200, posicao_fim_m: 500, lado: 'LE', largura_m: 3.5, equipamento_id: tp01.id, equipe_id: eqC2.id, gps: { inicio: { lat: -16.7, lng: -49.31, posicao_m: 1210 }, fim: { lat: -16.7, lng: -49.3, posicao_m: 470 } } })
  const pRocInv = await lerProd(idRocInv)
  const idRocSemGps = await salvar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, lado: 'LD', largura_m: 4, equipamento_id: tp01.id, gps: { inicio: { lat: -16.7, lng: -49.3 } } })
  const pRocSemGps = await lerProd(idRocSemGps)
  check(
    'lançamento no sentido contrário: a faixa é gravada em ordem crescente, a equipe informada vale e o desvio usa o melhor pareamento; sem posição do celular, desvio nulo',
    Number(pRocInv.posicao_inicio_m) === 500 && Number(pRocInv.posicao_fim_m) === 1200 && Number(pRocInv.quantidade) === 0.245 && pRocInv.equipe_id === eqC2.id && Number(pRocInv.gps_desvio_m) === 30 &&
      pRocSemGps.gps_desvio_m === null && !!pRocSemGps.gps,
    JSON.stringify([pRocInv.posicao_inicio_m, pRocInv.quantidade, pRocInv.gps_desvio_m, pRocSemGps.gps_desvio_m])
  )

  const idRemendo = await salvar({ item_orcamentario_id: remendo, quantidade: 0, posicao_inicio_m: 1500, lado: 'LE', faixa: ' F2 ', comprimento_m: 3, largura_m: 1.2, espessura_m: 0.05, equipe_id: eqC2.id })
  const pRemendo = await lerProd(idRemendo)
  const idRemendoFim = await salvar({ item_orcamentario_id: remendo, posicao_inicio_m: 2129, lado: 'LE', faixa: 'F1', comprimento_m: 10, largura_m: 1, espessura_m: 0.04 })
  const pRemendoFim = await lerProd(idRemendoFim)
  check(
    'dimensões: toneladas com fator 2,4 (3 × 1,2 × 0,05 × 2,4 = 0,432 t); a posição final é a inicial mais o comprimento, sem passar do fim do local',
    Number(pRemendo.quantidade) === 0.432 && Number(pRemendo.posicao_fim_m) === 1503 && pRemendo.faixa === 'F2' && pRemendo.frente_id === fRemendo.id && pRemendo.unidade === 't' &&
      Number(pRemendoFim.quantidade) === 0.96 && Number(pRemendoFim.posicao_fim_m) === 2130.1,
    JSON.stringify([pRemendo.quantidade, pRemendo.posicao_fim_m, pRemendoFim.quantidade, pRemendoFim.posicao_fim_m])
  )
  const idDren = await salvar({ item_orcamentario_id: drenagem, quantidade: 1, posicao_inicio_m: 1350.5, posicao_fim_m: 1000, lado: 'LD' })
  const pDren = await lerProd(idDren)
  const idPoda = await salvar({ item_orcamentario_id: poda, quantidade: 7, posicao_inicio_m: 1800 })
  const pPoda = await lerProd(idPoda)
  check(
    'extensão: metros pela diferença das posições (350,5 m); contagem: a quantidade digitada num ponto do eixo',
    Number(pDren.quantidade) === 350.5 && Number(pDren.comprimento_m) === 350.5 && pDren.frente_id === fDrenagem.id &&
      Number(pPoda.quantidade) === 7 && Number(pPoda.posicao_inicio_m) === 1800 && Number(pPoda.posicao_fim_m) === 1800 && pPoda.comprimento_m === null,
    JSON.stringify([pDren.quantidade, pPoda.quantidade, pPoda.posicao_fim_m])
  )
  const idComum = await salvar({ item_orcamentario_id: comum, quantidade: 12.5, trecho_id: null, largura_m: 9, comprimento_m: 9 })
  const pComum = await lerProd(idComum)
  check(
    'forma "quantidade": continua a digitada, sem frente, sem lado e sem conta (as medidas enviadas não mudam o número)',
    Number(pComum.quantidade) === 12.5 && pComum.frente_id === null && pComum.lado === null && pComum.chuva === false && pComum.gps_desvio_m === null && pComum.trecho_id === null,
    JSON.stringify([pComum.quantidade, pComum.frente_id])
  )

  const semLado = await tentar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, largura_m: 4, equipamento_id: tp01.id })
  const ladoQueNaoTem = await tentar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, largura_m: 4, lado: 'CC', equipamento_id: tp01.id })
  const ladoInvalido = await tentar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, largura_m: 4, lado: 'Sul', equipamento_id: tp01.id })
  check('lado: obrigatório quando o serviço pede; lado que o local não tem e lado fora de LD, CC e LE são recusados', /Informe o lado/.test(motivo(semLado)) && /não tem o lado CC/.test(motivo(ladoQueNaoTem)) && !!ladoInvalido.error, `${motivo(semLado)} / ${motivo(ladoQueNaoTem)} / ${ladoInvalido.error?.code}`)
  const semLargura = await tentar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, lado: 'LD', equipamento_id: tp01.id })
  const semPosFinal = await tentar({ item_orcamentario_id: drenagem, posicao_inicio_m: 100, lado: 'LD' })
  const mesmaPosicao = await tentar({ item_orcamentario_id: drenagem, posicao_inicio_m: 100, posicao_fim_m: 100, lado: 'LD' })
  const emArea = await tentar({ item_orcamentario_id: drenagem, trecho_id: patioC.id, lado: 'LD' })
  const semDimensao = await tentar({ item_orcamentario_id: remendo, posicao_inicio_m: 100, lado: 'LE', faixa: 'F1', comprimento_m: 3, largura_m: 1 })
  const semFaixa = await tentar({ item_orcamentario_id: remendo, posicao_inicio_m: 100, lado: 'LE', comprimento_m: 3, largura_m: 1, espessura_m: 0.05 })
  const medidaZero = await tentar({ item_orcamentario_id: remendo, posicao_inicio_m: 100, lado: 'LE', faixa: 'F1', comprimento_m: 3, largura_m: 0, espessura_m: 0.05 })
  const foraDoLocal = await tentar({ item_orcamentario_id: drenagem, posicao_inicio_m: 2000, posicao_fim_m: 2500, lado: 'LD' })
  const contagemSemQtd = await tentar({ item_orcamentario_id: poda, posicao_inicio_m: 100 })
  check(
    'medida incompleta é recusada: sem largura, sem posição final, posições iguais, local em área, sem espessura, sem faixa, medida zero, fora do local e contagem sem quantidade',
    /largura/.test(motivo(semLargura)) && !!semPosFinal.error && /diferente da inicial/.test(motivo(mesmaPosicao)) && !!emArea.error && /espessura/.test(motivo(semDimensao)) && /faixa/.test(motivo(semFaixa)) &&
      !!medidaZero.error && /fora do trecho/i.test(motivo(foraDoLocal)) && /quantidade/.test(motivo(contagemSemQtd)),
    [semLargura, semPosFinal, mesmaPosicao, emArea, semDimensao, semFaixa, medidaZero, foraDoLocal, contagemSemQtd].map((r) => motivo(r).slice(0, 34)).join(' | ')
  )
  const semEquipamento = await tentar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, largura_m: 4, lado: 'LD' })
  const equipamentoAlheio = await tentar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, largura_m: 4, lado: 'LD', equipamento_id: tpOutraObra.id })
  const equipamentoInativo = await tentar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, largura_m: 4, lado: 'LD', equipamento_id: tpInativo.id })
  check(
    'equipamento: frente que lança por equipamento exige um; o de outra obra e o inativo são recusados',
    /lança por equipamento/.test(motivo(semEquipamento)) && /Equipamento de outra obra/.test(motivo(equipamentoAlheio)) && /inativo/.test(motivo(equipamentoInativo)),
    `${motivo(semEquipamento)} / ${motivo(equipamentoAlheio)} / ${motivo(equipamentoInativo)}`
  )
  // na importação da planilha do cliente, a equipe vale no lugar do equipamento (o histórico foi lançado por equipe)
  const idImportado = await salvar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, largura_m: 4, lado: 'LD', equipe_id: eqC.id }, 'importacao')
  const pImportado = await lerProd(idImportado)
  const importadoSemEquipe = await tentar({ item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 100, largura_m: 4, lado: 'LD' }, 'importacao')
  check(
    'importação: na frente por equipamento a equipe vale no lugar do equipamento; sem os dois, recusa',
    pImportado.equipe_id === eqC.id && pImportado.equipamento_id === null && pImportado.origem === 'importacao' && /na importação, a equipe/.test(motivo(importadoSemEquipe)),
    `${pImportado.equipe_id === eqC.id} / ${motivo(importadoSemEquipe)}`
  )
  await q('acompanhamento_producao', (t) => t.delete().eq('id', idImportado).select('id'))
  // o mesmo serviço em duas frentes: o lançamento diz a frente
  await q('obra_frente_servico', (t) => t.insert({ frente_id: fRemendo.id, item_orcamentario_id: poda, obra_id: OC }).select())
  const semFrente = await tentar({ item_orcamentario_id: poda, quantidade: 3, posicao_inicio_m: 200 })
  const frenteErrada = await tentar({ item_orcamentario_id: poda, quantidade: 3, posicao_inicio_m: 200, frente_id: fRocada.id })
  const idPodaFrente = await salvar({ item_orcamentario_id: poda, quantidade: 3, posicao_inicio_m: 200, frente_id: fRemendo.id })
  const [frenteCampo] = await q('obra_frente', (t) => t.insert({ obra_id: obraCampo.id, nome: 'Frente de outra obra', layout: 'contagem' }).select())
  const frenteAlheia = await tentar({ item_orcamentario_id: poda, quantidade: 3, posicao_inicio_m: 200, frente_id: frenteCampo.id })
  check(
    'frente: obrigatória quando o serviço está em mais de uma; a que não tem o serviço e a de outra obra são recusadas',
    /mais de uma frente/.test(motivo(semFrente)) && /não está na frente/.test(motivo(frenteErrada)) && /Frente de outra obra/.test(motivo(frenteAlheia)) && (await lerProd(idPodaFrente)).frente_id === fRemendo.id,
    `${motivo(semFrente)} / ${motivo(frenteErrada)} / ${motivo(frenteAlheia)}`
  )
  await q('obra_frente_servico', (t) => t.delete().eq('frente_id', fRemendo.id).eq('item_orcamentario_id', poda).select())
  const impSemLado = await tentar({ item_orcamentario_id: drenagem, posicao_inicio_m: 0, posicao_fim_m: 100 }, 'importacao')
  const idImp = await salvar({ item_orcamentario_id: drenagem, quantidade: 77, posicao_inicio_m: 0, posicao_fim_m: 120, lado: 'LE' }, 'importacao')
  const pImp = await lerProd(idImp)
  check('importação segue as mesmas regras da medida (sem lado recusa; com as medidas, a quantidade é a calculada)', /Informe o lado/.test(motivo(impSemLado)) && pImp.origem === 'importacao' && Number(pImp.quantidade) === 120, `${motivo(impSemLado)} / ${pImp.quantidade}`)

  // edição: a chave que não vem fica; a que vem nula limpa; a quantidade continua a da medida
  const editar = (id, r) => sb.rpc('producao_salvar', { _registros: [{ ...reg(r), id }], _origem: 'app', _importacao_id: null })
  const edSemChaves = await editar(idRocada, { item_orcamentario_id: rocada, quantidade: 5, posicao_inicio_m: 500, posicao_fim_m: 1200, obs: 'conferido' })
  const pEd1 = await lerProd(idRocada)
  const edLargura = await editar(idRocada, { item_orcamentario_id: rocada, quantidade: 5, posicao_inicio_m: 500, posicao_fim_m: 1300, largura_m: 5, chuva: false })
  const pEd2 = await lerProd(idRocada)
  const edSemLado = await editar(idRocada, { item_orcamentario_id: rocada, posicao_inicio_m: 500, posicao_fim_m: 1300, lado: null })
  const edQtdDireta = await sb.from('acompanhamento_producao').update({ quantidade: 99 }).eq('id', idRocada).select('quantidade')
  const edGps = await editar(idRocada, { item_orcamentario_id: rocada, posicao_inicio_m: 500, posicao_fim_m: 1300, gps: null })
  const pEd3 = await lerProd(idRocada)
  check(
    'edição sem as chaves novas não apaga a medida (tela antiga) e a quantidade continua a calculada',
    !edSemChaves.error && Number(pEd1.quantidade) === 0.28 && pEd1.lado === 'LD' && Number(pEd1.largura_m) === 4 && pEd1.equipamento_id === tp01.id && pEd1.equipe_id === eqC.id && pEd1.chuva === true &&
      !!pEd1.gps && pEd1.frente_id === fRocada.id && pEd1.obs === 'conferido',
    `${edSemChaves.error?.message ?? ''} ${JSON.stringify([pEd1.quantidade, pEd1.lado, pEd1.largura_m, pEd1.chuva])}`
  )
  check(
    'edição com a medida: a quantidade é refeita (800 m × 5 m = 0,4 ha); lado nulo é recusado; quantidade direta na tabela volta à calculada; gps nulo limpa o desvio',
    !edLargura.error && Number(pEd2.quantidade) === 0.4 && pEd2.chuva === false && Number(pEd2.gps_desvio_m) === 110 && /Informe o lado/.test(motivo(edSemLado)) &&
      Number(edQtdDireta.data?.[0]?.quantidade) === 0.4 && !edGps.error && pEd3.gps === null && pEd3.gps_desvio_m === null && pEd3.lado === 'LD',
    `${motivo(edLargura)} / ${pEd2.quantidade} / ${pEd2.gps_desvio_m} / ${motivo(edSemLado)} / ${edQtdDireta.data?.[0]?.quantidade} / ${motivo(edGps)}`
  )

  // a view que as telas leem: colunas novas no fim, sem o gps
  const [vRocada] = await q('vw_acompanhamento_producao_enriquecida', (t) => t.select('*').eq('id', idRocInv))
  const [vRemendo] = await q('vw_acompanhamento_producao_enriquecida', (t) => t.select('*').eq('id', idRemendo))
  const colunasView = Object.keys(vRocada)
  check(
    'view da produção: frente, contrato, equipamento, lado com o nome da rodovia, faixa, medidas, chuva e desvio do GPS no fim (antes da demanda atendida, da 0082); o gps não sai',
    vRocada.frente_nome === 'Roçada mecanizada' && vRocada.frente_layout === 'area_lado' && vRocada.contrato_numero === '10' && vRocada.equipamento_apelido === 'TP 01' && vRocada.equipamento_prefixo === `TR1-${STAMP}` &&
      vRocada.lado === 'LE' && vRocada.lado_rotulo === 'Norte' && Number(vRocada.largura_m) === 3.5 && vRocada.chuva === false && Number(vRocada.gps_desvio_m) === 30 && vRocada.tem_gps === true &&
      vRemendo.faixa === 'F2' && Number(vRemendo.espessura_m) === 0.05 && vRemendo.tem_gps === false && vRemendo.frente === '(sem frente)' &&
      !colunasView.includes('gps') && colunasView.indexOf('externo_id') < colunasView.indexOf('frente_id') && colunasView.slice(-5).join() === 'tem_gps,divergente_siga,demanda_item_id,demanda_tipo,demanda_numero',
    JSON.stringify([vRocada.frente_nome, vRocada.contrato_numero, vRocada.equipamento_apelido, vRocada.lado_rotulo, colunasView.slice(-3)])
  )

  // app de campo: catálogo, eixos e envio com e sem `medida`
  const cat = await rpc('campo_catalogo', { _obra_id: OC })
  const catRocada = cat.servicos_medida.find((s) => s.id === rocada)
  const catFrente = cat.frentes.find((f) => f.id === fRocada.id)
  const catLocal = cat.locais.find((l) => l.id === br.id)
  check(
    'catálogo do app: o serviço com medida sai da lista antiga e vai para servicos_medida, com a forma, o fator e o que o formulário pede',
    cat.obra.modalidade === 'conserva' && cat.servicos.length === 1 && cat.servicos[0].id === comum && !('modo_medicao' in cat.servicos[0]) && cat.servicos_medida.length === 4 &&
      catRocada?.modo_medicao === 'extensao_largura' && catRocada?.medida_fator === 0.0001 && catRocada?.pede_lado === true && catRocada?.pede_chuva === true && catRocada?.pede_gps === true && catRocada?.pede_faixa === false &&
      catRocada?.unidade === 'ha' && catRocada?.exige_local === true && catRocada?.modo_lancamento === 'quantidade',
    JSON.stringify({ servicos: cat.servicos.length, medida: cat.servicos_medida.map((s) => s.modo_medicao) })
  )
  check(
    'catálogo do app: frentes ativas com contrato, layout, executor e serviços; equipamentos ativos com apelido; lados e versão do eixo no local',
    cat.frentes.length === 3 && catFrente?.contrato?.numero === '10' && catFrente?.layout === 'area_lado' && catFrente?.executor === 'equipamento' && catFrente?.servicos.join() === rocada &&
      cat.frentes.find((f) => f.id === fRemendo.id)?.rotulos?.[remendo] === 'Remendo' && cat.frentes.find((f) => f.id === fDrenagem.id)?.contrato === null &&
      cat.equipamentos.length === 1 && cat.equipamentos[0].apelido === 'TP 01' && cat.equipamentos[0].prefixo === `TR1-${STAMP}` && cat.equipamentos[0].tipo === 'trator' && cat.equipamentos[0].equipe_id === eqC.id &&
      catLocal?.lado_rotulos?.LD === 'Sul' && /^[0-9a-f]{12}$/.test(catLocal?.eixo_versao ?? '') && cat.locais.find((l) => l.id === patioC.id)?.eixo_versao === null && !('pontos' in catLocal),
    JSON.stringify({ frentes: cat.frentes.length, equipamentos: cat.equipamentos, local: [catLocal?.lado_rotulos, catLocal?.eixo_versao] })
  )
  const eixos = await rpc('campo_eixos', { _obra_id: OC })
  check(
    'campo_eixos: o traçado reamostrado e os marcos de cada eixo, com a mesma versão do catálogo',
    eixos.length === 1 && eixos[0].trecho_id === br.id && eixos[0].versao === catLocal.eixo_versao && eixos[0].passo_m === 50 && eixos[0].pontos.length === 44 && eixos[0].comprimento_m === 2130.1 &&
      eixos[0].geometry_sentido === 'natural' && eixos[0].marcos.length === 3 && eixos[0].marcos[1].km === 191 && eixos[0].marcos[1].posicao_m === 1000 && Math.abs(eixos[0].marcos[1].dist_m - 1000) < 2,
    JSON.stringify({ n: eixos.length, versao: eixos[0]?.versao, marcos: eixos[0]?.marcos })
  )
  await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: marcos.slice(0, 2) })
  const catDepois = await rpc('campo_catalogo', { _obra_id: OC })
  await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: marcos })
  check('a versão do eixo muda quando os marcos mudam (o app busca o eixo de novo)', catDepois.locais.find((l) => l.id === br.id).eixo_versao !== catLocal.eixo_versao && catDepois.versao !== cat.versao)

  const uuid = () => crypto.randomUUID()
  const [u1, u2, u3, u4] = [uuid(), uuid(), uuid(), uuid()]
  const envio = (u, r) => ({ app_uuid: u, obra_id: OC, data: iso(ontem), trecho_id: br.id, ...r })
  const sync = (regs) => rpc('campo_sync_producao', { _registros: regs })
  const lerApp = async (u) => (await q('acompanhamento_producao', (t) => t.select('*').eq('app_uuid', u)))[0]
  const s1 = await sync([
    envio(u1, { item_orcamentario_id: rocada, quantidade: 1, posicao_inicio_m: 0, posicao_fim_m: 250, medida: { lado: 'LE', largura_m: 3.5, equipamento_id: tp01.id, chuva: true, gps: { inicio: { lat: -16.7, lng: -49.3, posicao_m: 10 } } } }),
    envio(u2, { item_orcamentario_id: rocada, quantidade: 1, posicao_inicio_m: 0, posicao_fim_m: 250 }),
    envio(u3, { item_orcamentario_id: comum, quantidade: 8, trecho_id: null }),
    envio(u4, { item_orcamentario_id: remendo, posicao_inicio_m: 300, medida: { lado: 'LD', faixa: 'F1', comprimento_m: 2, largura_m: 1, espessura_m: 0.05 } })
  ])
  const a1 = await lerApp(u1)
  const a3 = await lerApp(u3)
  const a4 = await lerApp(u4)
  check(
    'envio do app com `medida`: quantidade calculada, frente, equipamento, lado, chuva e GPS gravados; sem `medida` num serviço com medida é recusado com o motivo',
    s1.aceitos.length === 3 && s1.rejeitados.length === 1 && s1.rejeitados[0].app_uuid === u2 && /Informe (a largura|o lado)/.test(s1.rejeitados[0].motivo) &&
      a1.origem === 'campo' && Number(a1.quantidade) === 0.0875 && a1.lado === 'LE' && Number(a1.largura_m) === 3.5 && a1.frente_id === fRocada.id && a1.equipamento_id === tp01.id && a1.equipe_id === eqC.id &&
      a1.chuva === true && Number(a1.gps_desvio_m) === 10 && Number(a4.quantidade) === 0.24 && Number(a4.posicao_fim_m) === 302 && a4.frente_id === fRemendo.id,
    JSON.stringify({ s1, a1: [a1?.quantidade, a1?.lado, a1?.gps_desvio_m], a4: [a4?.quantidade, a4?.posicao_fim_m] })
  )
  check('envio do app sem `medida` num serviço de quantidade continua igual', a3.origem === 'campo' && Number(a3.quantidade) === 8 && a3.frente_id === null && a3.lado === null && a3.chuva === false && a3.gps === null, JSON.stringify([a3?.quantidade, a3?.frente_id]))
  const s2 = await sync([
    envio(u1, { item_orcamentario_id: rocada, quantidade: 5, posicao_inicio_m: 0, posicao_fim_m: 250, obs: 'reenviado pelo app antigo' }),
    envio(u3, { item_orcamentario_id: comum, quantidade: 9, trecho_id: null })
  ])
  const b1 = await lerApp(u1)
  const b3 = await lerApp(u3)
  check(
    'reenvio do app sem `medida` não apaga as colunas novas (app antigo) e, no serviço de quantidade, muda a quantidade como sempre',
    s2.aceitos.length === 2 && Number(b1.quantidade) === 0.0875 && b1.lado === 'LE' && Number(b1.largura_m) === 3.5 && b1.equipamento_id === tp01.id && b1.equipe_id === eqC.id && b1.chuva === true && !!b1.gps &&
      b1.obs === 'reenviado pelo app antigo' && b1.id === a1.id && Number(b3.quantidade) === 9,
    JSON.stringify({ s2, b1: [b1?.quantidade, b1?.lado, b1?.largura_m, b1?.chuva], b3: b3?.quantidade })
  )
  const s3 = await sync([envio(u1, { item_orcamentario_id: rocada, posicao_inicio_m: 0, posicao_fim_m: 400, medida: { lado: 'LD', largura_m: 2, equipamento_id: tp01.id } })])
  const c1 = await lerApp(u1)
  check(
    'reenvio do app com `medida`: as colunas novas são as que vieram (a chuva e o gps que não vieram saem) e a quantidade é refeita',
    s3.aceitos.length === 1 && Number(c1.quantidade) === 0.08 && c1.lado === 'LD' && Number(c1.largura_m) === 2 && c1.chuva === false && c1.gps === null && c1.gps_desvio_m === null,
    JSON.stringify([c1?.quantidade, c1?.lado, c1?.chuva, c1?.gps])
  )

  // cascatas: excluir a frente ou o equipamento só zera a coluna do lançamento
  const [fTemp] = await q('obra_frente', (t) => t.insert({ obra_id: OC, nome: 'Frente temporária', layout: 'contagem' }).select())
  await fs(fTemp.id, [poda])
  const idTemp = await salvar({ item_orcamentario_id: poda, quantidade: 2, posicao_inicio_m: 50, frente_id: fTemp.id })
  await q('obra_frente', (t) => t.delete().eq('id', fTemp.id).select('id'))
  const pTemp = await lerProd(idTemp)
  const [tpTemp] = await q('obra_equipamento', (t) => t.insert({ obra_id: OC, veiculo_id: trator2.id, apelido: 'TP 02', equipe_id: eqC2.id }).select())
  const idTemp2 = await salvar({ item_orcamentario_id: rocada, posicao_inicio_m: 1900, posicao_fim_m: 2000, lado: 'LD', largura_m: 4, equipamento_id: tpTemp.id })
  await q('obra_equipamento', (t) => t.delete().eq('id', tpTemp.id).select('id'))
  const pTemp2 = await lerProd(idTemp2)
  check(
    'excluir a frente ou o equipamento não derruba o lançamento: a coluna fica vazia e a quantidade continua',
    pTemp.frente_id === null && Number(pTemp.quantidade) === 2 && pTemp2.equipamento_id === null && pTemp2.frente_id === fRocada.id && pTemp2.equipe_id === eqC2.id && Number(pTemp2.quantidade) === 0.04,
    JSON.stringify([pTemp.frente_id, pTemp2.equipamento_id, pTemp2.quantidade])
  )
  await q('acompanhamento_producao', (t) => t.delete().in('id', [idTemp, idTemp2]).select('id'))

  // prontidão da obra de conserva
  const pr = await rpc('obra_prontidao', { _obra_id: OC })
  const et = (k) => pr.etapas.find((e) => e.chave === k)
  check(
    'prontidão da conserva: etapas próprias (frentes, forma de medir, equipes, locais, equipamentos, tipos de demanda), sem planilha de venda, composição, plano nem linha de base',
    pr.etapas.map((e) => e.chave).join() === 'frentes,medicao,equipes,locais,equipamentos,demandas,campo,producao' &&
      et('frentes').situacao === 'ok' && et('medicao').situacao === 'aviso' && et('medicao').itens.length === 1 && et('medicao').itens[0].id === comum &&
      et('equipes').situacao === 'aviso' && et('locais').situacao === 'ok' && et('equipamentos').situacao === 'ok' && et('producao').situacao === 'ok' && et('producao').rota === '/acompanhamento/conserva',
    JSON.stringify(pr.etapas.map((e) => [e.chave, e.situacao, e.resumo]))
  )
  await q('obra_trecho', (t) => t.update({ lado_rotulos: null }).eq('id', br.id).select('id'))
  const prSemLados = await rpc('obra_prontidao', { _obra_id: OC })
  await q('obra_trecho', (t) => t.update({ lado_rotulos: { LD: 'Sul', LE: 'Norte' } }).eq('id', br.id).select('id'))
  await q('obra_equipamento', (t) => t.update({ ativo: false }).eq('id', tp01.id).select('id'))
  const prSemEquip = await rpc('obra_prontidao', { _obra_id: OC })
  await q('obra_equipamento', (t) => t.update({ ativo: true }).eq('id', tp01.id).select('id'))
  const etDe = (p, k) => p.etapas.find((e) => e.chave === k)
  check(
    'prontidão da conserva: eixo sem lados com serviço que pede o lado e frente por equipamento sem equipamento ativo são pendências',
    etDe(prSemLados, 'locais').situacao === 'pendente' && /lado/.test(etDe(prSemLados, 'locais').resumo) && etDe(prSemEquip, 'equipamentos').situacao === 'pendente',
    `${etDe(prSemLados, 'locais').resumo} / ${etDe(prSemEquip, 'equipamentos').resumo}`
  )
  const prObra = await rpc('obra_prontidao', { _obra_id: obraId })
  check('prontidão da obra comum não muda (planilha de venda, composições, plano, linha de base)', ['orcamento', 'composicoes', 'plano', 'linha_base'].every((k) => prObra.etapas.some((e) => e.chave === k)) && !prObra.etapas.some((e) => ['frentes', 'medicao', 'equipamentos'].includes(e.chave)), prObra.etapas.map((e) => e.chave).join())

  Object.assign(consv, { equipamento: tp01.id, ids: { rocada, remendo, comum, idRocada, br: br.id, fRemendo: fRemendo.id, eqC: eqC.id } })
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
    const up = await sb.storage.from('acompanhamento-fotos').upload(key, new Blob([JPEG], { type: 'image/jpeg' }), { contentType: 'image/jpeg', upsert: false })
    if (up.error) throw new Error(`upload da foto: ${up.error.message}`)
    return key
  }
  const motivo = (r) => r.error?.message ?? 'passou'
  const itensDe = (demandaId) => q('vw_demanda_item', (t) => t.select('*').eq('demanda_id', demandaId).order('ordem'))
  const resumo = async (id) => (await q('vw_demanda_resumo', (t) => t.select('*').eq('id', id)))[0]
  const etapaDemandas = async () => (await rpc('obra_prontidao', { _obra_id: OC })).etapas.find((e) => e.chave === 'demandas')
  const isoZ = (v) => (v ? new Date(v).toISOString() : null)

  // tipos de demanda da obra
  const etSemTipo = await etapaDemandas()
  const t1 = await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [
    { nome: 'TRO', descricao: 'Ocorrência do fiscal', prazo_horas: 24, ordem: 1 },
    { nome: 'RTA', prazo_horas: 72, ordem: 2 },
    { nome: 'CCO', ordem: 3 }
  ] })
  const t2 = await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: ' tro ', descricao: 'Termo de registro de ocorrência' }] })
  const tipoFracao = await sb.rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'X', prazo_horas: 1.5 }] })
  const tipoSemNome = await sb.rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ descricao: 'sem nome' }] })
  const tro = t2.find((t) => t.nome === 'TRO')
  const etComTipo = await etapaDemandas()
  check(
    'demandas: tipos da obra (sem id, o mesmo nome em qualquer caixa altera; prazo em horas inteiras; nome obrigatório)',
    t1.length === 3 && t2.length === 3 && tro?.prazo_horas === 24 && tro?.descricao === 'Termo de registro de ocorrência' &&
      /horas inteiras/.test(motivo(tipoFracao)) && /nome/.test(motivo(tipoSemNome)),
    JSON.stringify({ t2: t2.map((t) => [t.nome, t.prazo_horas]), fracao: motivo(tipoFracao), semNome: motivo(tipoSemNome) })
  )
  check(
    'prontidão da conserva: "Tipos de demanda" é aviso sem tipo e ok com os tipos (nunca pendência)',
    etSemTipo?.situacao === 'aviso' && etComTipo?.situacao === 'ok' && /TRO \(24 h\)/.test(etComTipo?.resumo ?? '') && etComTipo?.rota === '/acompanhamento/conserva/demandas',
    `${etSemTipo?.situacao} / ${etComTipo?.situacao} — ${etComTipo?.resumo}`
  )

  // demanda feita à mão, com itens: posição pelo km, ponto, item sem local
  const ev1 = await subir()
  const idTro = await rpc('demanda_salvar', { _obra_id: OC, _dados: {
    tipo: 'tro', numero: ' 22712026 ', origem: 'Fiscal', recebida_em: '2026-11-10', prazo_em: '2026-11-11',
    itens: [
      { grupo: 'Equipe Roçada', equipe_id: consv.ids.eqC, trecho_id: BR, lado: 'ld', lado_texto: 'SUL', km_inicial: 190.9, km_final: 190.4,
        elemento: 'VEGETAÇÃO ALTA', acao: 'ROÇAR', evidencias: [{ storage_key: ev1, mime: 'image/jpeg', size_bytes: JPEG.length }] },
      { grupo: 'Equipe EPS', trecho_id: BR, km_inicial: 191.25, elemento: 'PLACA', acao: 'SUBSTITUIÇÃO', detalhe: 'Tipo: PARE · Dimensão: 0,60 m',
        extras: { TIPO: 'PARE', DIMENSAO: '0,60' }, prazo_em: '2030-01-10T10:00:00-03:00' },
      { local_texto: 'BR 999', lado_texto: 'NÃO CONSTA', km_texto: '12,5', elemento: 'BURACO' }
    ] } })
  let [i1, i2, i3] = await itensDe(idTro)
  check(
    'demanda à mão: número sem espaços, posição pelo km na numeração do local (crescente), ponto sem a final, lado com o nome da rodovia, evidência ligada, item sem local guarda o texto',
    i1?.numero === '22712026' && i1?.tipo_nome === 'TRO' && Number(i1?.posicao_inicio_m) === 400 && Number(i1?.posicao_fim_m) === 900 && i1?.km_texto === '190,9 a 190,4' &&
      i1?.lado === 'LD' && i1?.lado_rotulo === 'Sul' && i1?.lado_texto === 'SUL' && i1?.equipe_nome === 'Roçada 1' && i1?.fotos_evidencia === 1 &&
      Number(i2?.posicao_inicio_m) === 1250 && i2?.posicao_fim_m === null && i2?.extras?.TIPO === 'PARE' && i2?.km_texto === '191,25' &&
      i3?.trecho_id === null && i3?.posicao_inicio_m === null && i3?.local_texto === 'BR 999' && i3?.km_texto === '12,5' && i3?.lado === null,
    JSON.stringify([i1 && [i1.numero, i1.posicao_inicio_m, i1.posicao_fim_m, i1.km_texto, i1.lado_rotulo, i1.fotos_evidencia], i2 && [i2.posicao_inicio_m, i2.km_texto], i3 && [i3.local_texto, i3.km_texto]])
  )
  check(
    'prazo: só a data vale até o fim do dia (-03:00) e a chegada só com a data, do começo; o prazo do item sobrepõe o da demanda',
    isoZ(i1.prazo_efetivo) === '2026-11-12T02:59:59.000Z' && i1.prazo_origem === 'demanda' && i1.vencido === true && i1.vencendo === false &&
      isoZ(i1.recebida_em) === '2026-11-10T03:00:00.000Z' && isoZ(i2.prazo_efetivo) === '2030-01-10T13:00:00.000Z' && i2.prazo_origem === 'item' && i2.vencido === false,
    JSON.stringify([i1.prazo_efetivo, i1.recebida_em, i2.prazo_efetivo])
  )
  const recebidaRta = new Date(Date.now() - 70 * 3600 * 1000).toISOString()
  const idRta = await rpc('demanda_salvar', { _obra_id: OC, _dados: { tipo_id: t2.find((t) => t.nome === 'RTA').id, numero: 'RTA-48', recebida_em: recebidaRta,
    itens: [{ trecho_id: BR, km_inicial: 191.5, lado: 'LE', elemento: 'DESCIDA D\'ÁGUA', acao: 'LIMPEZA' }] } })
  const idCco = await rpc('demanda_salvar', { _obra_id: OC, _dados: { tipo: 'CCO', numero: 'CCO-1', itens: [{ elemento: 'LIXO', acao: 'RECOLHER' }] } })
  const [iRta] = await itensDe(idRta)
  const [iCco] = await itensDe(idCco)
  check(
    'prazo pelas horas do tipo: chegada + 72 h (faltam 2 h: vencendo); sem prazo na demanda nem no tipo, o item fica sem prazo',
    Math.abs(new Date(iRta.prazo_efetivo).getTime() - (new Date(recebidaRta).getTime() + 72 * 3600 * 1000)) < 1000 && iRta.prazo_origem === 'tipo' &&
      iRta.vencendo === true && iRta.vencido === false && iCco.prazo_efetivo === null && iCco.prazo_origem === null && !iCco.vencido && !iCco.vencendo,
    JSON.stringify([iRta.prazo_efetivo, iRta.vencendo, iCco.prazo_efetivo])
  )
  const rTro = await resumo(idTro)
  check(
    'resumo da demanda: aberta, os totais por situação, o menor prazo dos pendentes e vencida',
    rTro.situacao === 'aberta' && rTro.itens_total === 3 && rTro.itens_abertos === 3 && rTro.itens_vencidos === 2 && rTro.vencida === true &&
      isoZ(rTro.prazo_efetivo) === '2026-11-12T02:59:59.000Z' && rTro.tipo_nome === 'TRO' && rTro.origem === 'Fiscal',
    JSON.stringify(rTro)
  )

  // recusas: lado que o local não tem, fora do local, lado sem local, equipe de outra obra, número repetido, tipo que
  // não existe, sem número, data inválida; erro num item desfaz a demanda inteira e diz qual item
  const [eqOutra] = await q('equipe', (t) => t.select('id').eq('obra_id', obraCampo.id).limit(1))
  const tentarD = (d) => sb.rpc('demanda_salvar', { _obra_id: OC, _dados: d })
  const recusas = {
    ladoCC: await tentarD({ tipo: 'TRO', numero: 'X1', itens: [{ trecho_id: BR, km_inicial: 190.5, lado: 'CC' }] }),
    fora: await tentarD({ tipo: 'TRO', numero: 'X1', itens: [{ trecho_id: BR, km_inicial: 195 }] }),
    ladoSemLocal: await tentarD({ tipo: 'TRO', numero: 'X1', itens: [{ lado: 'LD' }] }),
    equipeAlheia: await tentarD({ tipo: 'TRO', numero: 'X1', itens: [{ equipe_id: eqOutra.id }] }),
    repetida: await tentarD({ tipo: 'TRO', numero: '22712026' }),
    tipoNao: await tentarD({ tipo: 'XYZ', numero: '1' }),
    semNumero: await tentarD({ tipo: 'TRO' }),
    dataRuim: await tentarD({ tipo: 'TRO', numero: 'X2', prazo_em: 'amanhã' }),
    atomica: await tentarD({ tipo: 'TRO', numero: 'X3', itens: [{ elemento: 'ok' }, { trecho_id: BR, km_inicial: 300 }] })
  }
  const x3 = await q('demanda', (t) => t.select('id').eq('obra_id', OC).in('numero', ['X1', 'X2', 'X3']))
  check(
    'demanda: lado que o local não tem, fora do local, lado sem local, equipe de outra obra, número repetido, tipo que não existe, sem número e data inválida são recusados; erro no item desfaz tudo e diz qual',
    /não tem o lado CC/.test(motivo(recusas.ladoCC)) && /fora do local/.test(motivo(recusas.fora)) && /local do item para dizer o lado/.test(motivo(recusas.ladoSemLocal)) &&
      /Equipe de outra obra/.test(motivo(recusas.equipeAlheia)) && /Já existe a demanda TRO 22712026/.test(motivo(recusas.repetida)) && /não cadastrado/.test(motivo(recusas.tipoNao)) &&
      /número/.test(motivo(recusas.semNumero)) && /Data inválida/.test(motivo(recusas.dataRuim)) && /TRO X3, item 2: Posição fora do local/.test(motivo(recusas.atomica)) && x3.length === 0,
    Object.entries(recusas).map(([k, r]) => `${k}: ${motivo(r).slice(0, 45)}`).join(' | ')
  )

  // edição: só muda o que vem; item sem atendimento sai; item novo entra no fim
  await rpc('demanda_salvar', { _obra_id: OC, _dados: { id: idTro, descricao: 'Vegetação e placas', itens: [
    { id: i3.id, remover: true },
    { id: i2.id, acao: 'IMPLANTAÇÃO' },
    { trecho_id: BR, km_inicial: 191.8, lado: 'LE', elemento: 'CANALETA', acao: 'LIMPEZA' }
  ] } })
  const itensEd = await itensDe(idTro)
  const i2Ed = itensEd.find((i) => i.id === i2.id)
  const i4 = itensEd[2]
  const rTroEd = await resumo(idTro)
  check(
    'edição da demanda: só muda o que veio; o item sem atendimento é excluído; o novo entra no fim',
    itensEd.length === 3 && !itensEd.some((i) => i.id === i3.id) && i2Ed?.acao === 'IMPLANTAÇÃO' && i2Ed?.elemento === 'PLACA' && Number(i2Ed?.posicao_inicio_m) === 1250 &&
      i2Ed?.detalhe === 'Tipo: PARE · Dimensão: 0,60 m' && i4?.elemento === 'CANALETA' && Number(i4?.posicao_inicio_m) === 1800 && i4?.ordem === 4 &&
      rTroEd.descricao === 'Vegetação e placas' && rTroEd.origem === 'Fiscal' && isoZ(rTroEd.prazo_em) === '2026-11-12T02:59:59.000Z',
    JSON.stringify(itensEd.map((i) => [i.ordem, i.elemento, i.acao, i.posicao_inicio_m]))
  )

  // atendimento pelo web: situação, quando e quem; lançamento ligado; foto de correção
  const prodRoc = consv.ids.idRocada
  const cor1 = await subir()
  const at1 = await rpc('demanda_item_atender', { _item_id: i1.id, _dados: { obs: ' Roçado e fotografado ', producao_id: prodRoc, fotos: [{ storage_key: cor1, mime: 'image/jpeg' }] } })
  const [pLig] = await q('vw_acompanhamento_producao_enriquecida', (t) => t.select('id, demanda_item_id, demanda_tipo, demanda_numero').eq('id', prodRoc))
  const fotosI1 = await q('vw_acompanhamento_foto_enriquecida', (t) => t.select('id, storage_key, demanda_item_id, papel').eq('obra_id', OC).eq('demanda_item_id', i1.id))
  check(
    'atender pelo web: atendido com quando e quem, a observação, o lançamento ligado (a produção mostra a demanda) e a foto de correção (a evidência fica fora da galeria)',
    at1.situacao === 'atendido' && !!at1.atendido_em && at1.atendido_por === godId && at1.obs_atendimento === 'Roçado e fotografado' && at1.fotos_correcao === 1 && at1.fotos_evidencia === 1 &&
      at1.producoes === 1 && at1.atendido_fora_do_prazo === true && pLig.demanda_item_id === i1.id && pLig.demanda_tipo === 'TRO' && pLig.demanda_numero === '22712026' &&
      fotosI1.length === 1 && fotosI1[0].storage_key === cor1 && fotosI1[0].papel === 'correcao',
    JSON.stringify({ at1: [at1.situacao, at1.atendido_por === godId, at1.fotos_correcao, at1.producoes], pLig, galeria: fotosI1.map((f) => f.papel) })
  )
  const [prodAlheia] = await q('acompanhamento_producao', (t) => t.select('id').eq('obra_id', obraId).limit(1))
  const tentarA = (id, d) => sb.rpc('demanda_item_atender', { _item_id: id, _dados: d })
  const recusasA = {
    alheia: await tentarA(i2.id, { producao_id: prodAlheia.id }),
    jaLigada: await tentarA(i2.id, { producao_id: prodRoc }),
    situacao: await tentarA(i2.id, { situacao: 'feito' }),
    futuro: await tentarA(i2.id, { atendido_em: '2031-01-01T00:00:00Z' }),
    removerAtendido: await sb.rpc('demanda_salvar', { _obra_id: OC, _dados: { id: idTro, itens: [{ id: i1.id, remover: true }] } })
  }
  const [i2Depois] = (await itensDe(idTro)).filter((i) => i.id === i2.id)
  check(
    'atender: lançamento de outra obra, lançamento que já atende outro item, situação inválida e data no futuro são recusados (o item fica como estava); item atendido não é excluído',
    /outra obra/.test(motivo(recusasA.alheia)) && /já atende outro item/.test(motivo(recusasA.jaLigada)) && /Situação inválida/.test(motivo(recusasA.situacao)) &&
      /futuro/.test(motivo(recusasA.futuro)) && /cancele-o/.test(motivo(recusasA.removerAtendido)) && i2Depois.situacao === 'aberto' && i2Depois.producoes === 0,
    Object.entries(recusasA).map(([k, r]) => `${k}: ${motivo(r).slice(0, 40)}`).join(' | ')
  )
  const re1 = await rpc('demanda_item_atender', { _item_id: i1.id, _dados: { situacao: 'aberto' } })
  const de1 = await rpc('demanda_item_atender', { _item_id: i1.id, _dados: { atendido_em: new Date(Date.now() - 3600 * 1000).toISOString() } })
  const ca4 = await rpc('demanda_item_atender', { _item_id: i4.id, _dados: { situacao: 'cancelado', obs: 'Fora do contrato' } })
  check(
    'reabrir limpa quando e quem (o lançamento continua ligado); atender de novo com a hora informada; cancelar registra quem encerrou',
    re1.situacao === 'aberto' && re1.atendido_em === null && re1.atendido_por === null && re1.producoes === 1 &&
      de1.situacao === 'atendido' && Math.abs(new Date(de1.atendido_em).getTime() - (Date.now() - 3600 * 1000)) < 60000 && de1.atendido_por === godId &&
      ca4.situacao === 'cancelado' && !!ca4.atendido_em && ca4.obs_atendimento === 'Fora do contrato',
    JSON.stringify([re1.situacao, re1.atendido_em, de1.atendido_em, ca4.situacao])
  )

  // app de campo: a lista, a foto de correção e o atendimento (com o lançamento feito no app), idempotentes
  const cd1 = await rpc('campo_demandas', { _obra_id: OC })
  const cdIgual = await rpc('campo_demandas', { _obra_id: OC, _versao: cd1.versao })
  const cdI1 = cd1.itens.find((i) => i.id === i1.id)
  check(
    'campo_demandas: pendentes e encerrados nos últimos 7 dias, na ordem do prazo, com a evidência, a correção e o lançamento; a mesma versão volta sem o conteúdo',
    /^[0-9a-f]{32}$/.test(cd1.versao) && cd1.sem_mudanca === false && cd1.tipos.length === 3 && cd1.itens.length === 5 && cd1.itens[0].id === i1.id &&
      cdI1?.evidencias?.[0]?.storage_key === ev1 && cdI1?.correcoes?.[0]?.storage_key === cor1 && cdI1?.producoes?.[0]?.id === prodRoc && cdI1?.lado_rotulo === 'Sul' &&
      cdI1?.tipo === 'TRO' && cdI1?.numero === '22712026' && cd1.itens.some((i) => i.id === i4.id && i.situacao === 'cancelado') &&
      cdIgual.sem_mudanca === true && cdIgual.versao === cd1.versao && !('itens' in cdIgual),
    JSON.stringify({ n: cd1.itens.length, ordem: cd1.itens.map((i) => i.numero + ':' + i.situacao), igual: cdIgual })
  )
  const pu = crypto.randomUUID()
  const fu = crypto.randomUUID()
  const au = crypto.randomUUID()
  await rpc('campo_sync_producao', { _registros: [{ app_uuid: pu, obra_id: OC, data: iso(ontem), item_orcamentario_id: consv.ids.comum, quantidade: 2, trecho_id: null }] })
  const cor2 = await subir()
  const fotoApp = await rpc('campo_registrar_foto', { _meta: { app_uuid: fu, obra_id: OC, demanda_item_id: i2.id, storage_key: cor2, mime: 'image/jpeg', size_bytes: JPEG.length, captured_at: new Date().toISOString() } })
  const fotoDeNovo = await rpc('campo_registrar_foto', { _meta: { app_uuid: fu, obra_id: OC, demanda_item_id: i2.id, storage_key: cor2 } })
  const [i2Foto] = (await itensDe(idTro)).filter((i) => i.id === i2.id)
  const fotoEvidenciaApp = await sb.rpc('campo_registrar_foto', { _meta: { app_uuid: crypto.randomUUID(), obra_id: OC, demanda_item_id: i2.id, papel: 'evidencia', storage_key: cor2 } })
  const fotoPapelSemItem = await sb.rpc('campo_registrar_foto', { _meta: { app_uuid: crypto.randomUUID(), obra_id: OC, papel: 'correcao', storage_key: cor2 } })
  check(
    'foto de correção pelo app: ligada ao item (o item aberto passa a em atendimento), reenvio não duplica; evidência pelo app e papel sem item são recusados',
    fotoApp.duplicada === false && fotoDeNovo.duplicada === true && fotoDeNovo.id === fotoApp.id && i2Foto.situacao === 'em_atendimento' && i2Foto.atendido_por === godId &&
      i2Foto.fotos_correcao === 1 && /só entra a foto de correção/.test(motivo(fotoEvidenciaApp)) && /precisa do item da demanda/.test(motivo(fotoPapelSemItem)),
    `${JSON.stringify([fotoApp, fotoDeNovo, i2Foto.situacao])} / ${motivo(fotoEvidenciaApp)} / ${motivo(fotoPapelSemItem)}`
  )
  const quando = new Date(Date.now() - 2 * 3600 * 1000).toISOString()
  const envio = (u, r) => ({ app_uuid: u, obra_id: OC, ...r })
  const s1 = await rpc('campo_sync_demanda', { _registros: [
    envio(au, { item_id: i2.id, situacao: 'atendido', atendido_em: quando, obs: 'Placa trocada', producao_app_uuid: pu }),
    envio(crypto.randomUUID(), { item_id: iRta.id, producao_app_uuid: crypto.randomUUID() }),
    envio(crypto.randomUUID(), { item_id: i4.id }),
    envio(crypto.randomUUID(), { item_id: iRta.id, situacao: 'cancelado' })
  ] })
  const [i2App] = (await itensDe(idTro)).filter((i) => i.id === i2.id)
  const [prodApp] = await q('acompanhamento_producao', (t) => t.select('id, demanda_item_id').eq('app_uuid', pu))
  const s2 = await rpc('campo_sync_demanda', { _registros: [envio(au, { item_id: i2.id, situacao: 'aberto' })] })
  const [i2Reenvio] = (await itensDe(idTro)).filter((i) => i.id === i2.id)
  const cd2 = await rpc('campo_demandas', { _obra_id: OC, _versao: cd1.versao })
  const motivos = s1.rejeitados.map((r) => r.motivo)
  check(
    'atendimento pelo app: atendido com a hora do campo, a observação e o lançamento do app ligado; lançamento que ainda não chegou, item cancelado e situação que o app não usa voltam com o motivo',
    s1.aceitos.length === 1 && s1.aceitos[0] === au && s1.rejeitados.length === 3 && i2App.situacao === 'atendido' && isoZ(i2App.atendido_em) === isoZ(quando) &&
      i2App.obs_atendimento === 'Placa trocada' && i2App.app_uuid === au && i2App.producoes === 1 && prodApp?.demanda_item_id === i2.id &&
      motivos.some((m) => /ainda não chegou/.test(m)) && motivos.some((m) => /cancelado pelo escritório/.test(m)) && motivos.some((m) => /Situação inválida pelo app/.test(m)),
    JSON.stringify({ s1, i2: [i2App.situacao, i2App.atendido_em, i2App.producoes] })
  )
  check(
    'reenvio do mesmo registro do app é aceito sem mudar nada; a versão de campo_demandas muda com o atendimento',
    s2.aceitos.length === 1 && s2.rejeitados.length === 0 && i2Reenvio.situacao === 'atendido' && isoZ(i2Reenvio.atendido_em) === isoZ(quando) &&
      cd2.sem_mudanca === false && cd2.versao !== cd1.versao && cd2.itens.find((i) => i.id === i2.id)?.situacao === 'atendido',
    JSON.stringify({ s2, situacao: i2Reenvio.situacao, versoes: [cd1.versao, cd2.versao] })
  )

  // importação em lote: grava tudo ou nada, com as evidências; repetida é recusada ou fica de fora; desfazer
  const evA = await subir()
  const evB = await subir()
  const lote = { arquivo_nome: "TRO's - 27-10.xlsx", demandas: [
    { tipo: 'TRO', numero: '23112026', prazo_em: '2026-10-30', origem: 'Fiscal', itens: [
      { grupo: 'Equipe EPS', local_texto: 'BR-060', lado_texto: 'NORTE', trecho_id: BR, lado: 'LE', km_inicial: 190.2, elemento: 'PLACA', acao: 'REMOVER', evidencias: [{ storage_key: evA, mime: 'image/jpeg' }] },
      { grupo: 'Equipe EPS', local_texto: 'BR 452', lado_texto: 'CC', km_texto: '184,65', elemento: 'PLACA', acao: 'REMOVER' }
    ] },
    { tipo: 'TRO', numero: '22702026', prazo_em: '20/11/2026', itens: [
      { grupo: 'Equipe EPS', trecho_id: BR, lado: 'LD', km_inicial: 191.6, elemento: 'PLACA', acao: 'IMPLANTAÇÃO', detalhe: 'Tipo: PROIBIDO ULTRAPASSAR', evidencias: [{ storage_key: evB }] }
    ] }
  ] }
  const imp = await rpc('demandas_importar', { _obra_id: OC, _lote: lote })
  const dImp = await q('vw_demanda_resumo', (t) => t.select('*').eq('importacao_id', imp.importacao_id).order('numero'))
  const evImp = await q('acompanhamento_foto', (t) => t.select('id, papel').in('demanda_item_id', imp.demandas.flatMap((d) => d.itens)))
  const impDeNovo = await sb.rpc('demandas_importar', { _obra_id: OC, _lote: lote })
  const semFotos = lote.demandas.map((d) => ({ ...d, itens: d.itens.map(({ evidencias: _e, ...i }) => i) }))
  const impIgnorar = await rpc('demandas_importar', { _obra_id: OC, _lote: { existentes: 'ignorar', demandas: [...semFotos, { tipo: 'RTA', numero: 'RTA-49', itens: [{ elemento: 'TALUDE' }] }] } })
  const impDuplo = await sb.rpc('demandas_importar', { _obra_id: OC, _lote: { demandas: [{ tipo: 'CCO', numero: 'D1' }, { tipo: 'CCO', numero: 'D1' }] } })
  const impRuim = await sb.rpc('demandas_importar', { _obra_id: OC, _lote: { demandas: [{ tipo: 'CCO', numero: 'D2' }, { tipo: 'TRO', numero: 'Z1', itens: [{ trecho_id: BR, km_inicial: 500 }] }] } })
  const restoRuim = await q('demanda', (t) => t.select('id').eq('obra_id', OC).in('numero', ['D1', 'D2', 'Z1']))
  check(
    'importação em lote: grava as demandas com os itens e as evidências num lote (arquivo, prazo DD/MM/AAAA); a repetida recusa o lote ou fica de fora com "ignorar"; repetida no lote e erro num item desfazem tudo',
    imp.demandas.length === 2 && imp.itens === 3 && imp.ignoradas.length === 0 && imp.demandas[0].itens.length === 2 && dImp.length === 2 &&
      dImp.every((d) => d.arquivo_nome === "TRO's - 27-10.xlsx" && d.importacao_id === imp.importacao_id) &&
      isoZ(dImp.find((d) => d.numero === '22702026')?.prazo_em) === '2026-11-21T02:59:59.000Z' && evImp.length === 2 && evImp.every((f) => f.papel === 'evidencia') &&
      /já existe nesta obra/.test(motivo(impDeNovo)) && impIgnorar.ignoradas.length === 2 && impIgnorar.demandas.length === 1 && impIgnorar.demandas[0].numero === 'RTA-49' &&
      /duas vezes no lote/.test(motivo(impDuplo)) && /Demanda 2 do lote: TRO Z1, item 1: Posição fora do local/.test(motivo(impRuim)) && restoRuim.length === 0,
    JSON.stringify({ imp: [imp.demandas.length, imp.itens], ignorar: impIgnorar.ignoradas.length, de_novo: motivo(impDeNovo), duplo: motivo(impDuplo), ruim: motivo(impRuim) })
  )
  const desf1 = await rpc('demandas_importacao_desfazer', { _obra_id: OC, _importacao_id: impIgnorar.importacao_id })
  const evC = await subir()
  const impC = await rpc('demandas_importar', { _obra_id: OC, _lote: { demandas: [{ tipo: 'CCO', numero: 'CCO-9', itens: [{ elemento: 'ANIMAL', evidencias: [{ storage_key: evC }] }] }] } })
  const desf2 = await rpc('demandas_importacao_desfazer', { _obra_id: OC, _importacao_id: impC.importacao_id })
  const [fotoSolta] = await q('acompanhamento_foto', (t) => t.select('id, demanda_item_id, papel, excluida_em').in('id', desf2.fotos))
  const apagou = await fn('acompanhamento-foto-delete', { foto_ids: desf2.fotos })
  const arquivoDepois = await sb.storage.from('acompanhamento-fotos').download(evC)
  const desf3 = await sb.rpc('demandas_importacao_desfazer', { _obra_id: OC, _importacao_id: impC.importacao_id })
  check(
    'desfazer a importação: exclui as demandas do lote e devolve as fotos, que ficam sem item até a exclusão do arquivo; lote já desfeito é recusado',
    desf1.demandas === 1 && desf1.itens === 1 && desf1.fotos.length === 0 && desf2.demandas === 1 && desf2.fotos.length === 1 && fotoSolta?.demanda_item_id === null &&
      fotoSolta?.papel === 'evidencia' && apagou.removidas === 1 && !!arquivoDepois.error && /Nenhuma demanda desta importação/.test(motivo(desf3)),
    JSON.stringify({ desf1, desf2, fotoSolta, apagou, arquivo: arquivoDepois.error?.message ?? 'ainda existe' })
  )

  // alerta de prazo: vencido (crítico) e vencendo em menos de 6 h (atenção), um por item; some quando o item é atendido
  const alertasDemanda = () => q('acompanhamento_alerta', (t) => t.select('*').eq('obra_id', OC).eq('tipo', 'demanda_prazo'))
  const r1 = await fn('acompanhamento-alertas-recalcular', { obra_id: OC })
  const al1 = (await alertasDemanda()).filter((a) => a.status === 'aberto')
  const alRta = al1.find((a) => a.chave === `demanda_prazo|item:${iRta.id}`)
  const itensImp = imp.demandas.flatMap((d) => d.itens)
  check(
    'alerta de prazo: um por item pendente, crítico quando vencido e atenção quando vence em menos de 6 h; itens sem prazo, atendidos e cancelados não alertam',
    r1.resultados?.[0]?.erros?.length === 0 && al1.length === 4 && itensImp.every((id) => al1.find((a) => a.chave === `demanda_prazo|item:${id}`)?.severidade === 'critical') &&
      alRta?.severidade === 'warn' && /^RTA RTA-48 — vence em [12] h: DESCIDA D'ÁGUA — LIMPEZA$/.test(alRta?.titulo ?? '') && alRta?.contexto?.demanda_item_id === iRta.id &&
      /TRO 23112026 — prazo vencido: PLACA — REMOVER/.test(al1.find((a) => a.chave === `demanda_prazo|item:${itensImp[0]}`)?.titulo ?? ''),
    JSON.stringify({ r: r1.resultados?.[0], alertas: al1.map((a) => [a.severidade, a.titulo, a.descricao]) })
  )
  await rpc('demanda_item_atender', { _item_id: iRta.id, _dados: { obs: 'Limpa' } })
  await rpc('demanda_item_atender', { _item_id: itensImp[0], _dados: { situacao: 'cancelado', obs: 'Placa já removida' } })
  const r2 = await fn('acompanhamento-alertas-recalcular', { obra_id: OC })
  const r3 = await fn('acompanhamento-alertas-recalcular', { obra_id: OC })
  const al2 = await alertasDemanda()
  const estado = (id) => al2.find((a) => a.chave === `demanda_prazo|item:${id}`)
  check(
    'alerta de prazo: o item atendido ou cancelado tem o alerta resolvido sozinho; os outros continuam e a rodada seguinte não recria',
    estado(iRta.id)?.status === 'resolvido' && estado(iRta.id)?.resolvido_automaticamente === true && estado(itensImp[0])?.status === 'resolvido' &&
      estado(itensImp[1])?.status === 'aberto' && estado(itensImp[2])?.status === 'aberto' && r2.resultados?.[0]?.resolvidos >= 2 && r3.resultados?.[0]?.inseridos === 0 &&
      al2.filter((a) => a.status === 'aberto').length === 2,
    JSON.stringify({ r2: r2.resultados?.[0], r3: r3.resultados?.[0], alertas: al2.map((a) => [a.chave.slice(-8), a.status]) })
  )
  const desfAtendido = await sb.rpc('demandas_importacao_desfazer', { _obra_id: OC, _importacao_id: imp.importacao_id })
  const rImp = await q('demanda', (t) => t.select('id').eq('importacao_id', imp.importacao_id))
  check('desfazer a importação é recusado quando um item do lote já foi atendido ou mexido', /atendidos ou alterados depois dela/.test(motivo(desfAtendido)) && rImp.length === 2, motivo(desfAtendido))

  // o tipo com demandas não é excluído; desativado, não recebe demanda nova
  const exTipo = await sb.rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ id: tro.id, remover: true }] })
  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ id: t2.find((t) => t.nome === 'CCO').id, ativo: false }] })
  const tipoInativo = await sb.rpc('demanda_salvar', { _obra_id: OC, _dados: { tipo: 'CCO', numero: 'CCO-2' } })
  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'CCO', ativo: true }] })
  check('tipo com demandas não é excluído (desative); tipo desativado não recebe demanda nova', /desative-o/.test(motivo(exTipo)) && /desativado/.test(motivo(tipoInativo)), `${motivo(exTipo)} / ${motivo(tipoInativo)}`)

  Object.assign(dem, { evidencia: ev1, importacao: imp.importacao_id, itemAberto: itensImp[1], itemGod: i1.id, demanda: idTro })
}

// ── 11. Segurança e papéis (migração 0035): duas empresas, um usuário de cada papel ───────────────────────────
{
  const { createClient: cc } = await import('@supabase/supabase-js')
  const novoCliente = () => cc(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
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
    body: JSON.stringify({ email: `sem.${STAMP}@e2e.local`, nome: 'Sem senha', role: 'apontador', empresa_id: empresa.id })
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

  // autopromoção e promoção pelo adm, direto no banco
  for (const k of ['apt', 'cli', 'eng', 'admA']) {
    const me = { apt, cli, eng, admA }[k].id
    const r = await u[k].c.from('profiles').update({ role: 'god', empresa_id: null }).eq('id', me).select('role')
    check(`${k} não se promove a god por UPDATE direto`, !!r.error, r.error?.message?.slice(0, 70))
  }
  const promo = await u.admA.c.from('profiles').update({ role: 'god', empresa_id: null }).eq('id', eng.id).select('role')
  check('adm não promove outro usuário a god por UPDATE direto', !!promo.error)
  const troca = await u.admB.c.from('profiles').update({ empresa_id: empresa.id }).eq('id', eng.id).select('id')
  check('adm de outra empresa não puxa usuário alheio', !troca.error && (troca.data ?? []).length === 0)
  const nome = await u.admA.c.from('profiles').update({ nome: 'Engenheiro E2E (renomeado)' }).eq('id', eng.id).select('nome')
  check('adm ainda edita o nome direto', !nome.error && nome.data?.[0]?.nome === 'Engenheiro E2E (renomeado)', nome.error?.message)

  // views sem vazamento entre empresas
  for (const v of ['vw_acompanhamento_curva_s', 'vw_acompanhamento_previsto_x_realizado']) {
    const a = await u.admA.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    const b = await u.admB.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    check(`${v}: a empresa dona vê, a outra não`, (a.data ?? []).length > 0 && !b.error && (b.data ?? []).length === 0, `A=${a.data?.length} B=${b.data?.length} ${a.error?.message ?? ''}`)
  }

  // 0076: indireto analítico. Quem não edita o orçamento da obra não grava a grade nem muda o modo; outra empresa,
  // cliente e apontador (mesmo com a obra liberada) também não leem a composição
  for (const p of [eng, cli, apt]) await fn('grant-obra-permissao', { obra_id: obraInd.id, user_id: p.id })
  const revInd = Number((await indItem(indA.id)).grade_rev)
  for (const [k, quem] of [['admB', 'adm de outra empresa'], ['cli', 'cliente da obra'], ['apt', 'apontador da obra'], ['anon', 'sem login']]) {
    const c = k === 'anon' ? novoCliente() : u[k].c
    const g = await c.rpc('indireto_grade_salvar', { _indireto_id: indA.id, _dados: { rev: revInd, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 1: 50 } }] } })
    const m = await c.rpc('indireto_definir_modo', { _indireto_id: indA.id, _modo: 'valor', _apagar_composicao: true })
    const t1 = await c.from('indireto_insumo').select('id').eq('obra_id', obraInd.id)
    const t2 = await c.from('indireto_insumo_mes').select('insumo_id').eq('obra_id', obraInd.id)
    const j = await c.rpc('indireto_analitico_json', { _indireto_id: indA.id })
    const gravou = await c.from('indireto_insumo_mes').insert({ insumo_id: insumoA, obra_id: obraInd.id, mes: 3, quantidade: 1 })
    check(
      `indireto analítico: ${quem} não grava a grade, não muda o modo e não lê a composição`,
      !!g.error && !!m.error && (t1.data ?? []).length === 0 && (t2.data ?? []).length === 0 && j.data == null && !!gravou.error,
      `${g.error?.code ?? 'gravou'} / ${m.error?.code ?? 'mudou'} / ${t1.data?.length ?? t1.error?.code} / ${t2.data?.length ?? t2.error?.code} / ${JSON.stringify(j.data ?? null).slice(0, 30)} / ${gravou.error?.code ?? 'inseriu'}`
    )
  }
  const itemIntacto = await indItem(indA.id)
  check('indireto analítico: as tentativas recusadas não mudaram a grade', Number(itemIntacto.grade_rev) === revInd && itemIntacto.modo === 'analitico' && Number(itemIntacto.valor_total) === 80000, JSON.stringify(itemIntacto))
  const engLe = await u.eng.c.from('indireto_insumo_mes').select('insumo_id').eq('obra_id', obraInd.id)
  const engJson = await u.eng.c.rpc('indireto_analitico_json', { _indireto_id: indA.id })
  const engDireto = await u.eng.c.from('indireto_insumo_mes').insert({ insumo_id: insumoA, obra_id: obraInd.id, mes: 3, quantidade: 1 })
  const engInterna = await u.eng.c.rpc('fn_indireto_recalc', { _indireto_id: indA.id })
  const engMeses = await u.eng.c.rpc('fn_indireto_meses_padrao', { _obra_id: obraInd.id })
  const engGrava = await u.eng.c.rpc('indireto_grade_salvar', { _indireto_id: indA.id, _dados: { rev: revInd, insumos: [{ recurso_id: recInd['AD-01'], qtd: { 3: 1 } }] } })
  check(
    'indireto analítico: o engenheiro da obra lê e grava pela função; direto na tabela e pelas funções internas, não',
    (engLe.data ?? []).length > 0 && engJson.data?.insumos?.length === 1 && engGrava.data?.ok === true && Number(engGrava.data.valor_total) === 60000 &&
      !!engDireto.error && !!engInterna.error && !!engMeses.error,
    `${engLe.data?.length} / ${engGrava.error?.message ?? JSON.stringify(engGrava.data)} / ${engDireto.error?.code ?? 'inseriu'} / ${engInterna.error?.code ?? 'chamou'} / ${engMeses.error?.code ?? 'chamou'}`
  )

  // 0077: perfil semanal do indireto mês a mês (linha de base Rev 1 da obra do indireto). Outra empresa, o cliente
  // da obra e quem não entrou não leem; o engenheiro da obra lê, mas não grava direto (só o cálculo grava)
  {
    const ler = (c) => c.from('planejamento_tarefa_indireto_semana').select('semana_segunda').eq('tarefa_id', tarefaP.data)
    const [semB, semC, semAnon, semE] = await Promise.all([ler(u.admB.c), ler(u.cli.c), ler(novoCliente()), ler(u.eng.c)])
    const semGrava = await u.eng.c.from('planejamento_tarefa_indireto_semana').insert({ tarefa_id: tarefaP.data, semana_segunda: '2030-01-07', custo: 1, receita: 1 })
    const assinatura = await u.eng.c.rpc('fn_indireto_grade_assinatura', { _j: { insumos: [] } })
    check(
      'indireto mês a mês: o perfil semanal não é lido por outra empresa, pelo cliente nem sem login; o engenheiro lê e não grava direto nem chama a função interna',
      (semB.data ?? []).length === 0 && (semC.data ?? []).length === 0 && (semAnon.data ?? []).length === 0 && (semE.data ?? []).length > 0 && !!semGrava.error &&
        !!assinatura.error,
      `B=${semB.data?.length ?? semB.error?.code} cli=${semC.data?.length ?? semC.error?.code} anon=${semAnon.data?.length ?? semAnon.error?.code} eng=${semE.data?.length ?? semE.error?.code} grava=${semGrava.error?.code ?? 'gravou'} interna=${assinatura.error?.code ?? 'chamou'}`
    )
  }

  // 0078 e 0079: conserva. As funções novas recusam quem não entrou, a outra empresa e quem não planeja a obra;
  // as tabelas novas só são lidas pela equipe da obra; o apontador lança pelo app e lê pelo catálogo.
  {
    const OC = obraCons.id
    for (const p of [eng, cli, apt]) await fn('grant-obra-permissao', { obra_id: OC, user_id: p.id })
    const novas = [
      ['obra_definir_modalidade', { _obra_id: OC, _modalidade: 'obra' }],
      ['conserva_servico_salvar', { _obra_id: OC, _servico: { descricao: 'Serviço indevido', unidade: 'm' } }],
      ['conserva_frente_servicos_salvar', { _frente_id: consv.frente, _servicos: [] }],
      ['trecho_marcos_salvar', { _trecho_id: consv.trecho, _marcos: [] }],
      ['campo_eixos', { _obra_id: OC }]
    ]
    for (const [f, a] of novas) {
      const an = await novoCliente().rpc(f, a)
      const ou = await u.admB.c.rpc(f, a)
      const cl = await u.cli.c.rpc(f, a)
      check(`${f}: recusa quem não entrou, o adm de outra empresa e o cliente da obra`, !!an.error && !!ou.error && !!cl.error, `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'} / ${cl.error?.code ?? 'passou'}`)
    }
    const aptRecusas = []
    for (const [f, a] of novas.slice(0, 4)) aptRecusas.push((await u.apt.c.rpc(f, a)).error?.code ?? 'passou')
    const engModalidade = await u.eng.c.rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'obra' })
    const engDireto = await u.eng.c.from('obras').update({ modalidade: 'obra' }).eq('id', OC).select('modalidade')
    const admVolta = await u.admA.c.rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'obra' })
    const admConserva = await u.admA.c.rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })
    check(
      'conserva: o apontador da obra não cadastra nem muda marcos; a modalidade só muda pelo administrador (o engenheiro da obra não)',
      aptRecusas.every((c) => c !== 'passou') && !!engModalidade.error && (engDireto.data ?? []).length === 0 && admVolta.data === 'obra' && admConserva.data === 'conserva',
      `${aptRecusas.join(',')} / ${engModalidade.error?.code ?? 'passou'} / ${engDireto.data?.length ?? engDireto.error?.code} / ${admVolta.data} / ${admConserva.data ?? admConserva.error?.message}`
    )
    const internas = [
      ['fn_eixo_projetar', { _trecho_id: consv.trecho, _lat: -16.7, _lng: -49.3 }],
      ['fn_eixo_projecoes', { _trecho_id: consv.trecho, _pontos: [[-16.7, -49.3]] }],
      ['fn_eixo_versao', { _trecho_id: consv.trecho }],
      ['fn_eixo_reamostrar', { _geo: { type: 'LineString', coordinates: [[-49.3, -16.7], [-49.31, -16.7]] }, _passo: 50 }],
      ['fn_trecho_marcos_projetar', { _trecho_id: consv.trecho }]
    ]
    const internasEng = []
    for (const [f, a] of internas) internasEng.push((await u.eng.c.rpc(f, a)).error?.code ?? 'passou')
    check('conserva: as funções internas do eixo não são chamadas nem pelo engenheiro da obra', internasEng.every((c) => c !== 'passou'), internasEng.join(','))

    // o engenheiro da obra cadastra; tabelas novas: quem lê e quem grava
    const engServico = await u.eng.c.rpc('conserva_servico_salvar', { _obra_id: OC, _servico: { descricao: 'Capina manual', unidade: 'm²', modo_medicao: 'extensao_largura', pede_lado: true } })
    const engFrente = await u.eng.c.from('obra_frente').insert({ obra_id: OC, nome: 'Capina', layout: 'area_lado' }).select('id').single()
    const engFs = await u.eng.c.rpc('conserva_frente_servicos_salvar', { _frente_id: engFrente.data?.id, _servicos: [engServico.data] })
    const engMarcos = await u.eng.c.rpc('trecho_marcos_salvar', { _trecho_id: consv.trecho, _marcos: [{ km: 190, lat: -16.7, lng: -49.3 }, { km: 191, lat: -16.7, lng: -49.309389 }] })
    check('conserva: o engenheiro da obra cadastra serviço, frente, serviços da frente e marcos', !engServico.error && !engFrente.error && engFs.data === 1 && engMarcos.data === 2, `${engServico.error?.message ?? 'ok'} / ${engFrente.error?.message ?? 'ok'} / ${engFs.error?.message ?? engFs.data} / ${engMarcos.error?.message ?? engMarcos.data}`)
    const tabelas = ['obra_contrato', 'obra_frente', 'obra_frente_servico', 'obra_equipamento', 'obra_trecho_marco']
    const leitura = {}
    for (const t of tabelas) {
      const le = async (c) => {
        const r = await c.from(t).select('obra_id').eq('obra_id', OC)
        return r.error ? `erro ${r.error.code}` : r.data.length
      }
      leitura[t] = { eng: await le(u.eng.c), admA: await le(u.admA.c), admB: await le(u.admB.c), cli: await le(u.cli.c), apt: await le(u.apt.c), anon: await le(novoCliente()) }
    }
    check(
      'conserva: contratos, frentes, serviços das frentes, equipamentos e marcos são lidos pela equipe da obra; outra empresa, cliente, apontador e quem não entrou não leem',
      tabelas.every((t) => leitura[t].eng > 0 && leitura[t].admA > 0 && leitura[t].admB === 0 && leitura[t].cli === 0 && leitura[t].apt === 0 && String(leitura[t].anon).startsWith('erro')),
      JSON.stringify(leitura)
    )
    const gravaApt = await u.apt.c.from('obra_frente').insert({ obra_id: OC, nome: 'Frente do apontador', layout: 'contagem' })
    const gravaCli = await u.cli.c.from('obra_contrato').insert({ obra_id: OC, numero: '77' })
    const gravaB = await u.admB.c.from('obra_equipamento').update({ apelido: 'Invadido' }).eq('obra_id', OC).select('id')
    const apagaB = await u.admB.c.from('obra_frente').delete().eq('obra_id', OC).select('id')
    const veiculoB = await q('frota_veiculo', (t) => t.insert({ empresa_id: empB.id, prefixo: `TRB-${STAMP}`, tipo: 'trator' }).select())
    const equipAlheio = await sb.from('obra_equipamento').insert({ obra_id: OC, veiculo_id: veiculoB[0].id, apelido: 'TP da outra empresa' })
    await q('frota_veiculo', (t) => t.delete().eq('id', veiculoB[0].id).select('id'))
    check(
      'conserva: apontador e cliente não gravam o cadastro, a outra empresa não altera nem apaga, e veículo de outra empresa não vira equipamento da obra',
      !!gravaApt.error && !!gravaCli.error && (gravaB.data ?? []).length === 0 && (apagaB.data ?? []).length === 0 && /Veículo de outra empresa/.test(equipAlheio.error?.message ?? ''),
      `${gravaApt.error?.code ?? 'gravou'} / ${gravaCli.error?.code ?? 'gravou'} / ${gravaB.data?.length} / ${apagaB.data?.length} / ${equipAlheio.error?.message}`
    )

    // app de campo: o apontador da obra lê o catálogo e os eixos e lança com medida; o que não é da obra, não
    const aptCat = await u.apt.c.rpc('campo_catalogo', { _obra_id: OC })
    const aptEixos = await u.apt.c.rpc('campo_eixos', { _obra_id: OC })
    const aptUuid = crypto.randomUUID()
    const aptSync = await u.apt.c.rpc('campo_sync_producao', { _registros: [{
      app_uuid: aptUuid, obra_id: OC, data: iso(ontem), item_orcamentario_id: consv.ids.rocada, trecho_id: consv.ids.br, posicao_inicio_m: 100, posicao_fim_m: 300,
      medida: { lado: 'LD', largura_m: 4, equipamento_id: consv.equipamento, gps: { inicio: { lat: -16.7, lng: -49.301, posicao_m: 100 }, fim: { lat: -16.7, lng: -49.3028, posicao_m: 650 } } }
    }] })
    const [aptRow] = await q('acompanhamento_producao', (t) => t.select('quantidade, criado_por, origem, gps_desvio_m, equipe_id').eq('app_uuid', aptUuid))
    await fn('revoke-obra-permissao', { obra_id: OC, user_id: apt.id })
    const aptSemObra = await u.apt.c.rpc('campo_eixos', { _obra_id: OC })
    const aptSemObraSync = await u.apt.c.rpc('campo_sync_producao', { _registros: [{ app_uuid: crypto.randomUUID(), obra_id: OC, data: iso(ontem), item_orcamentario_id: consv.ids.comum, quantidade: 1 }] })
    check(
      'app de campo na conserva: o apontador da obra recebe catálogo e eixos e lança com medida (desvio de 350 m marcado); sem a obra liberada, nada',
      aptCat.data?.servicos_medida?.length >= 4 && aptCat.data?.frentes?.length >= 3 && aptEixos.data?.length === 1 && aptEixos.data[0].marcos.length === 2 &&
        aptSync.data?.aceitos?.length === 1 && Number(aptRow?.quantidade) === 0.08 && aptRow?.criado_por === apt.id && aptRow?.origem === 'campo' && Number(aptRow?.gps_desvio_m) === 350 && aptRow?.equipe_id === consv.ids.eqC &&
        !!aptSemObra.error && aptSemObraSync.data?.rejeitados?.length === 1,
      JSON.stringify({ sync: aptSync.data ?? aptSync.error?.message, row: aptRow, semObra: aptSemObra.error?.code, semObraSync: aptSemObraSync.data?.rejeitados?.[0]?.motivo })
    )

    // o cliente lê a produção pela função dele: recebe as colunas novas e não recebe o gps
    const cliProd = await u.cli.c.rpc('cliente_producao', { _obra_id: OC })
    const cliDireto = await u.cli.c.from('acompanhamento_producao').select('id, gps').eq('obra_id', OC)
    const cliLinha = (cliProd.data ?? []).find((l) => l.app_uuid === aptUuid)
    check(
      'cliente_producao: o cliente da obra vê frente, lado, medidas e o desvio, e não recebe a posição do celular',
      !cliProd.error && (cliProd.data ?? []).length > 5 && cliLinha?.frente_nome === 'Roçada mecanizada' && cliLinha?.lado_rotulo === 'Sul' && Number(cliLinha?.largura_m) === 4 && cliLinha?.tem_gps === true &&
        Number(cliLinha?.gps_desvio_m) === 350 && !('gps' in (cliLinha ?? { gps: 1 })) && (cliDireto.data ?? []).length === 0,
      `${cliProd.error?.message ?? cliProd.data?.length} / ${JSON.stringify(cliLinha ? [cliLinha.frente_nome, cliLinha.lado_rotulo, cliLinha.tem_gps, Object.keys(cliLinha).includes('gps')] : null)} / ${cliDireto.data?.length ?? cliDireto.error?.code}`
    )

    // a capacidade sai da empresa (os testes de capacidade abaixo contam as linhas dela): a obra continua de conserva,
    // mas a modalidade não é dada de novo
    await sb.from('empresa_capacidade').delete().eq('empresa_id', empresa.id).eq('chave', 'conserva')
    const semCapDeNovo = await u.admA.c.rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })
    const [obraAinda] = await q('obras', (t) => t.select('modalidade').eq('id', OC))
    check('conserva: sem a capacidade a modalidade não é dada de novo, e a obra que já é de conserva continua', !!semCapDeNovo.error && obraAinda.modalidade === 'conserva', `${semCapDeNovo.error?.message} / ${obraAinda.modalidade}`)
  }

  // 0082: demandas do cliente. Quem lança na obra lê (o apontador também); o cliente da obra, a outra empresa e quem
  // não entrou, não. Só quem planeja cadastra, importa e cancela; o apontador atende e vê a evidência no bucket.
  {
    const OC = obraCons.id
    await fn('grant-obra-permissao', { obra_id: OC, user_id: apt.id })
    const tabelasD = ['obra_demanda_tipo', 'demanda', 'demanda_item', 'vw_demanda_item', 'vw_demanda_resumo']
    const leituraD = {}
    for (const t of tabelasD) {
      const le = async (c) => {
        const r = await c.from(t).select('obra_id').eq('obra_id', OC)
        return r.error ? `erro ${r.error.code}` : r.data.length
      }
      leituraD[t] = { eng: await le(u.eng.c), admA: await le(u.admA.c), apt: await le(u.apt.c), cli: await le(u.cli.c), admB: await le(u.admB.c), anon: await le(novoCliente()) }
    }
    check(
      'demandas: tipos, demandas, itens e as views são lidos por quem lança na obra (engenheiro, adm e apontador); o cliente da obra, a outra empresa e quem não entrou não leem',
      tabelasD.every((t) => leituraD[t].eng > 0 && leituraD[t].admA > 0 && leituraD[t].apt > 0 && leituraD[t].cli === 0 && leituraD[t].admB === 0 && String(leituraD[t].anon).startsWith('erro')),
      JSON.stringify(leituraD)
    )
    const chave = `${empresa.id}/${OC}/demanda/${crypto.randomUUID()}.jpg`
    const fnsD = [
      ['demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'Invasor' }] }],
      ['demanda_salvar', { _obra_id: OC, _dados: { tipo: 'TRO', numero: 'INV-1' } }],
      ['demandas_importar', { _obra_id: OC, _lote: { demandas: [{ tipo: 'TRO', numero: 'INV-2' }] } }],
      ['demandas_importacao_desfazer', { _obra_id: OC, _importacao_id: dem.importacao }],
      ['demanda_item_atender', { _item_id: dem.itemAberto, _dados: { situacao: 'em_atendimento' } }],
      ['demanda_foto_registrar', { _item_id: dem.itemAberto, _dados: { storage_key: chave } }],
      ['campo_demandas', { _obra_id: OC }]
    ]
    for (const [f, a] of fnsD) {
      const an = await novoCliente().rpc(f, a)
      const ou = await u.admB.c.rpc(f, a)
      const cl = await u.cli.c.rpc(f, a)
      check(`${f}: recusa quem não entrou, o adm de outra empresa e o cliente da obra`, !!an.error && !!ou.error && !!cl.error, `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'} / ${cl.error?.code ?? 'passou'}`)
    }
    const syncReg = [{ app_uuid: crypto.randomUUID(), item_id: dem.itemAberto, situacao: 'em_atendimento' }]
    const syncAnon = await novoCliente().rpc('campo_sync_demanda', { _registros: syncReg })
    const syncB = await u.admB.c.rpc('campo_sync_demanda', { _registros: syncReg })
    const syncCli = await u.cli.c.rpc('campo_sync_demanda', { _registros: syncReg })
    check(
      'campo_sync_demanda: sem login é recusado; o adm de outra empresa e o cliente da obra têm o registro rejeitado com o motivo',
      !!syncAnon.error && syncB.data?.rejeitados?.length === 1 && /Sem permissão/.test(syncB.data.rejeitados[0].motivo) && syncCli.data?.rejeitados?.length === 1,
      `${syncAnon.error?.code ?? 'passou'} / ${JSON.stringify(syncB.data ?? syncB.error)} / ${JSON.stringify(syncCli.data ?? syncCli.error)}`
    )

    // apontador: atende e lê, não cadastra nem cancela; reabre só o que ele atendeu; vê a evidência no bucket
    const aptRecusas = {
      tipos: await u.apt.c.rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'APT' }] }),
      salvar: await u.apt.c.rpc('demanda_salvar', { _obra_id: OC, _dados: { tipo: 'TRO', numero: 'APT-1' } }),
      importar: await u.apt.c.rpc('demandas_importar', { _obra_id: OC, _lote: { demandas: [{ tipo: 'TRO', numero: 'APT-2' }] } }),
      cancelar: await u.apt.c.rpc('demanda_item_atender', { _item_id: dem.itemAberto, _dados: { situacao: 'cancelado' } }),
      reabrirAlheio: await u.apt.c.rpc('demanda_item_atender', { _item_id: dem.itemGod, _dados: { situacao: 'aberto' } }),
      evidencia: await u.apt.c.rpc('demanda_foto_registrar', { _item_id: dem.itemAberto, _dados: { storage_key: chave, papel: 'evidencia' } }),
      direto: await u.apt.c.from('demanda_item').update({ situacao: 'atendido' }).eq('id', dem.itemAberto).select('id')
    }
    const aptAtende = await u.apt.c.rpc('demanda_item_atender', { _item_id: dem.itemAberto, _dados: { situacao: 'em_atendimento', obs: 'A caminho' } })
    const aptLista = await u.apt.c.rpc('campo_demandas', { _obra_id: OC })
    const aptEvid = await u.apt.c.storage.from('acompanhamento-fotos').download(dem.evidencia)
    const bEvid = await u.admB.c.storage.from('acompanhamento-fotos').download(dem.evidencia)
    check(
      'apontador: não cadastra tipo, demanda nem importação, não cancela, não reabre o que outro atendeu nem anexa evidência, e não grava direto; atende pela função, recebe a lista do app e baixa a evidência',
      Object.values(aptRecusas).slice(0, 6).every((r) => !!r.error) && (aptRecusas.direto.data ?? []).length === 0 &&
        /Só quem cadastra/.test(aptRecusas.cancelar.error?.message ?? '') && /atendido por outro usuário/.test(aptRecusas.reabrirAlheio.error?.message ?? '') &&
        aptAtende.data?.situacao === 'em_atendimento' && aptAtende.data?.atendido_por === apt.id && aptLista.data?.itens?.length > 0 && !aptEvid.error && !!bEvid.error,
      JSON.stringify({ recusas: Object.fromEntries(Object.entries(aptRecusas).map(([k, r]) => [k, r.error?.message?.slice(0, 40) ?? r.data?.length ?? 'passou'])), atende: aptAtende.data?.situacao ?? aptAtende.error?.message, lista: aptLista.data?.itens?.length, evid: aptEvid.error?.message ?? 'ok', b: bEvid.error?.message ?? 'baixou' })
    )

    // engenheiro da obra cadastra; as funções internas não são chamadas por ninguém de fora
    const engTipos = await u.eng.c.rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'TRO', prazo_horas: 24 }] })
    const internasD = [
      ['fn_demanda_gravar', { _obra_id: OC, _d: { tipo: 'TRO', numero: 'INT-1' }, _importacao_id: null }],
      ['fn_demanda_foto_inserir', { _item_id: dem.itemAberto, _f: { storage_key: chave }, _papel: 'correcao' }],
      ['fn_demanda_momento', { _v: '2026-11-11', _fim_do_dia: true }],
      ['fn_trecho_posicao_km', { _trecho_id: consv.trecho, _km: 190.5 }]
    ]
    const internasEngD = []
    for (const [f, a] of internasD) internasEngD.push((await u.eng.c.rpc(f, a)).error?.code ?? 'passou')
    const gravaCliD = await u.cli.c.from('demanda').insert({ obra_id: OC, tipo_id: engTipos.data?.[0]?.id, numero: 'CLI-1' })
    const apagaBD = await u.admB.c.from('demanda').delete().eq('obra_id', OC).select('id')
    check(
      'demandas: o engenheiro da obra cadastra os tipos; as funções internas são recusadas até para ele; o cliente não grava e a outra empresa não apaga',
      Array.isArray(engTipos.data) && engTipos.data.length >= 3 && internasEngD.every((c) => c !== 'passou') && !!gravaCliD.error && (apagaBD.data ?? []).length === 0,
      `${engTipos.error?.message ?? engTipos.data?.length} / ${internasEngD.join(',')} / ${gravaCliD.error?.code ?? 'gravou'} / ${apagaBD.data?.length}`
    )
    await fn('revoke-obra-permissao', { obra_id: OC, user_id: apt.id })
  }

  // 0069: estoque. O saldo segue a leitura que ajusta; quem é de outra empresa não lê nem lança; o cliente não vê.
  const matEstoque = (await u.admA.c.from('recurso').select('id').eq('obra_id', obraId).eq('grupo', 'MATERIAL').limit(1)).data?.[0]
  const tanqueE = await u.eng.c
    .from('estoque_ativo')
    .insert({
      obra_id: obraId, tipo: 'tanque', nome: 'Tanque e2e', recurso_id: matEstoque?.id, unidade: 'x', capacidade: 1,
      lat: -16.5, lng: -49.2, forma: 'retangular', dimensoes: { forma: 'retangular', comprimento: 100, largura: 100, altura: 5 },
      tabela: [0, 100, 200, 300, 400, 500], tabela_versao: 1
    })
    .select('id, unidade, capacidade')
    .single()
  check('estoque: engenheiro da obra cadastra o tanque (litros, capacidade pela tabela)',
    !tanqueE.error && tanqueE.data?.unidade === 'L' && Number(tanqueE.data?.capacidade) === 500, tanqueE.error?.message)
  const idTanque = tanqueE.data?.id
  const movE = await u.eng.c.from('estoque_movimento').insert({ ativo_id: idTanque, obra_id: obraId, tipo: 'entrada', quantidade: 300, momento: '2026-11-01T10:00:00-03:00' }).select('id').single()
  await u.eng.c.from('estoque_leitura').insert({ ativo_id: idTanque, obra_id: obraId, leitura_cm: 2, quantidade: 0, momento: '2026-11-02T08:00:00-03:00' })
  await u.eng.c.from('estoque_movimento').insert({ ativo_id: idTanque, obra_id: obraId, tipo: 'saida', quantidade: 50, momento: '2026-11-03T09:00:00-03:00' })
  const saldoE = (await u.eng.c.from('vw_estoque_saldo').select('saldo, leitura_diferenca').eq('id', idTanque).single()).data
  check('estoque: saldo = leitura que ajusta + movimentos depois dela; a diferença é calculada',
    Number(saldoE?.saldo) === 150 && Number(saldoE?.leitura_diferenca) === -100, JSON.stringify(saldoE))
  await u.eng.c.from('estoque_movimento').delete().eq('id', movE.data?.id)
  const saldoE2 = (await u.eng.c.from('vw_estoque_saldo').select('saldo, leitura_diferenca').eq('id', idTanque).single()).data
  check('estoque: apagar um lançamento anterior à leitura muda só a diferença, não o saldo',
    Number(saldoE2?.saldo) === 150 && Number(saldoE2?.leitura_diferenca) === 200, JSON.stringify(saldoE2))
  const foraRegua = await u.eng.c.from('estoque_leitura').insert({ ativo_id: idTanque, obra_id: obraId, leitura_cm: 9, quantidade: 0 })
  check('estoque: leitura fora da régua é recusada', !!foraRegua.error, foraRegua.error?.message?.slice(0, 60))
  for (const v of ['vw_estoque_saldo', 'vw_estoque_extrato', 'estoque_ativo']) {
    const a = await u.admA.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    const b = await u.admB.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    const cli = await u.cli.c.from(v).select('*').eq('obra_id', obraId).limit(5)
    check(`${v}: a empresa dona vê; a outra empresa e o cliente, não`,
      (a.data ?? []).length > 0 && !b.error && (b.data ?? []).length === 0 && (cli.data ?? []).length === 0,
      `A=${a.data?.length} B=${b.data?.length} cliente=${cli.data?.length} ${a.error?.message ?? ''}`)
  }
  // quem é de outra empresa não lança no ativo, nem dizendo que a obra é a dele (a obra vem do ativo)
  const movB = await u.admB.c.from('estoque_movimento').insert({ ativo_id: idTanque, obra_id: u.admB.obraId ?? obraId, tipo: 'saida', quantidade: 1 })
  const ativoCli = await u.cli.c.from('estoque_ativo').update({ nome: 'x' }).eq('id', idTanque).select('id')
  check('estoque: outra empresa não lança e o cliente não altera o cadastro',
    !!movB.error && (ativoCli.data ?? []).length === 0, `${movB.error?.code ?? 'passou'} / ${ativoCli.data?.length}`)
  await u.eng.c.from('estoque_ativo').delete().eq('id', idTanque)

  // 0070: capacidades e integrações. Só o god liga o que a empresa tem; a conexão com sistema externo é gravada
  // pelo servidor depois de testada, e a credencial não sai por nenhum caminho do usuário.
  const capAdm = await u.admA.c.from('empresa_capacidade').insert({ empresa_id: empresa.id, chave: 'integracao_siga', valor: true })
  check('capacidade: o adm da empresa não liga o que não foi contratado', !!capAdm.error, capAdm.error?.code ?? 'passou')
  const credSiga = { acao: 'conectar', host: 'siga.exemplo.com', banco: 'x', usuario: 'u', senha: 's' }
  const sigaSem = await fnComo(u.admA.token, 'siga', credSiga)
  check('siga: empresa sem a capacidade é recusada', sigaSem.status === 403, `${sigaSem.status} ${sigaSem.j?.error ?? ''}`)
  const capGod = await sb.from('empresa_capacidade').upsert({ empresa_id: empresa.id, chave: 'integracao_siga', valor: true }, { onConflict: 'empresa_id,chave' })
  const capA = await u.admA.c.from('empresa_capacidade').select('chave').eq('empresa_id', empresa.id)
  const capB = await u.admB.c.from('empresa_capacidade').select('chave').eq('empresa_id', empresa.id)
  check('capacidade: o god liga; a empresa lê a sua e a outra empresa, não',
    !capGod.error && (capA.data ?? []).length === 1 && (capB.data ?? []).length === 0,
    `${capGod.error?.message ?? ''} A=${capA.data?.length} B=${capB.data?.length}`)
  const sigaEng = await fnComo(u.eng.token, 'siga', credSiga)
  const sigaDiag = await fnComo(u.admA.token, 'siga', { acao: 'diagnostico' })
  check('siga: engenheiro não conecta e o diagnóstico é só do god', sigaEng.status === 403 && sigaDiag.status === 403, `${sigaEng.status} / ${sigaDiag.status}`)
  const sigaInterno = await fnComo(u.admA.token, 'siga', { ...credSiga, host: '10.0.0.5' })
  check('siga: endereço de rede interna é recusado antes de conectar',
    sigaInterno.status === 400 && /rede interna/.test(sigaInterno.j?.error ?? ''), `${sigaInterno.status} ${sigaInterno.j?.error ?? ''}`)
  const segredo = await u.admA.c.rpc('integracao_segredo', { _empresa_id: empresa.id, _tipo: 'siga' })
  const gravar = await u.admA.c.rpc('integracao_gravar', { _empresa_id: empresa.id, _tipo: 'siga', _config: {}, _segredo: 'x', _por: null })
  const direto = await u.admA.c.from('integracao').insert({ empresa_id: empresa.id, tipo: 'siga' })
  const coluna = await u.admA.c.from('integracao').select('secret_id').limit(1)
  check('integração: o usuário não lê nem grava a credencial (função, tabela e coluna)',
    !!segredo.error && !!gravar.error && !!direto.error && !!coluna.error,
    `${segredo.error?.code ?? 'leu'} / ${gravar.error?.code ?? 'gravou'} / ${direto.error?.code ?? 'inseriu'} / ${coluna.error?.code ?? 'leu a coluna'}`)
  // 0071: vínculo com o SIGA. Precisa da cópia local do SIGA (MySQL com as tabelas pnj_*/cdt_*), informada em
  // E2E_SIGA=host,banco,usuario,senha,projeto. Sem ela, só as regras que não dependem da conexão.
  const vincSem = await u.eng.c.rpc('siga_vincular_obra', { _obra_id: obraId, _projeto_id: 1, _projeto_codigo: 'x' })
  check('siga: sem o SIGA conectado a obra não é vinculada', !!vincSem.error && /conectado/.test(vincSem.error.message), vincSem.error?.message?.slice(0, 80))
  const aplicarUsuario = await u.admA.c.rpc('siga_aplicar_producao', { _obra_id: obraId, _linhas: [] })
  const sigaDireto = await u.eng.c.from('acompanhamento_producao').insert({ obra_id: obraId, data: '2026-10-01', servico_nome: 'x', quantidade: 1, origem: 'siga' })
  check('siga: o lote do SIGA só entra pelo conector (função fechada e origem recusada)',
    !!aplicarUsuario.error && !!sigaDireto.error, `${aplicarUsuario.error?.code ?? 'aplicou'} / ${sigaDireto.error?.message?.slice(0, 50) ?? 'inseriu'}`)
  // 0072: usuários do SIGA. O vínculo e o limite de entrada só são gravados pelo servidor.
  const gravarUsu = await u.admA.c.rpc('siga_usuario_gravar', {
    _user_id: eng.id, _integracao_id: empresa.id, _externo_id: 1, _login: 'x', _nome: 'x', _origem: 'vinculo', _projetos: null, _por: null
  })
  const liberadoUsu = await u.admA.c.rpc('siga_login_liberado', { _login: 'x', _origem: 'x' })
  const tentativasUsu = await u.admA.c.from('integracao_login_tentativa').select('id').limit(1)
  const insereVinc = await u.admA.c.from('integracao_usuario').insert({ user_id: eng.id, integracao_id: empresa.id, externo_id: 1, externo_login: 'x', externo_nome: 'x' })
  check('siga: vínculo de usuário e limite de entrada só pelo servidor (funções e tabelas fechadas)',
    !!gravarUsu.error && !!liberadoUsu.error && !!tentativasUsu.error && !!insereVinc.error,
    `${gravarUsu.error?.code ?? 'gravou'} / ${liberadoUsu.error?.code ?? 'leu'} / ${tentativasUsu.error?.code ?? 'leu a tabela'} / ${insereVinc.error?.code ?? 'inseriu'}`)
  const entradaSem = await fetch(`${URL}/functions/v1/siga-login`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: `ninguem-${STAMP}`, senha: 'x' })
  })
  check('siga-login: usuário desconhecido é recusado', [401, 404].includes(entradaSem.status), String(entradaSem.status))
  // 0074: Carreteiro e Parte Diária do SIGA. O registro dos envios e as viagens que viram produção só pelo conector.
  const docUsu = await u.admA.c.rpc('siga_documento_gravar', {
    _id: obraId, _obra_id: obraId, _integracao_id: empresa.id, _tipo: 'carreteiro', _usuario_id: eng.id, _capturado_em: null, _data: null,
    _payload: {}, _estado: 'enviado', _resposta: {}, _enviado: {}, _rotulo: 'x'
  })
  const viagUsu = await u.admA.c.rpc('siga_aplicar_viagens', { _obra_id: obraId, _linhas: [] })
  const docDireto = await u.admA.c.from('integracao_documento').insert({ id: obraId, obra_id: obraId, integracao_id: empresa.id, tipo: 'carreteiro', payload: {}, estado: 'enviado' })
  check('siga: o registro de fichas e as viagens que viram produção só entram pelo conector',
    !!docUsu.error && !!viagUsu.error && !!docDireto.error,
    `${docUsu.error?.code ?? 'gravou'} / ${viagUsu.error?.code ?? 'aplicou'} / ${docDireto.error?.code ?? 'inseriu'}`)
  const campoSem = await fnComo(u.eng.token, 'siga-campo', { acao: 'carreteiro_catalogo', obra_id: obraId })
  const campoB = await fnComo(u.admB.token, 'siga-campo', { acao: 'carreteiro_catalogo', obra_id: obraId })
  check('siga-campo: obra sem vínculo é recusada com o motivo, e outra empresa não passa',
    campoSem.status === 400 && campoSem.j?.error?.code === 'OBRA_SEM_VINCULO' && campoB.status === 403,
    `${campoSem.status} ${campoSem.j?.error?.code ?? ''} / ${campoB.status} ${campoB.j?.error?.code ?? ''}`)
  // Parte Diária (etapa G2): as mesmas portas da função valem para as ações novas, leitura e envio
  const parteSem = await fnComo(u.eng.token, 'siga-campo', { acao: 'parte_diaria_mves', obra_id: obraId })
  const parteEnvioSem = await fnComo(u.eng.token, 'siga-campo', { acao: 'parte_diaria_enviar_mve', obra_id: obraId, lancamento: {} })
  const parteB = await fnComo(u.admB.token, 'siga-campo', { acao: 'parte_diaria_contexto', obra_id: obraId, mve_id: 1 })
  const parteEnvioB = await fnComo(u.admB.token, 'siga-campo', { acao: 'parte_diaria_enviar_epp', obra_id: obraId, lancamento: {} })
  check('siga-campo (Parte Diária): obra sem vínculo é recusada com o motivo, e outra empresa não passa',
    parteSem.status === 400 && parteSem.j?.error?.code === 'OBRA_SEM_VINCULO' && parteEnvioSem.status === 400 && parteEnvioSem.j?.error?.code === 'OBRA_SEM_VINCULO' &&
      parteB.status === 403 && parteEnvioB.status === 403,
    `${parteSem.status} ${parteSem.j?.error?.code ?? ''} / ${parteEnvioSem.status} ${parteEnvioSem.j?.error?.code ?? ''} / ${parteB.status} ${parteB.j?.error?.code ?? ''} / ${parteEnvioB.status} ${parteEnvioB.j?.error?.code ?? ''}`)
  if (process.env.E2E_SIGA) {
    const [host, banco, usuario, senha, projeto] = process.env.E2E_SIGA.split(',')
    const con = await fnComo(token, 'siga', { acao: 'conectar', empresa_id: empresa.id, host, banco, usuario, senha })
    check('siga: god conecta a cópia local', con.status === 200, JSON.stringify(con.j).slice(0, 100))
    const projs = await fnComo(u.eng.token, 'siga', { acao: 'projetos', obra_id: obraId })
    const projsB = await fnComo(u.admB.token, 'siga', { acao: 'projetos', obra_id: obraId })
    check('siga: quem planeja a obra lista os projetos; outra empresa, não',
      projs.status === 200 && (projs.j?.projetos ?? []).length > 0 && projsB.status === 403, `${projs.status} / ${projsB.status}`)
    const vinc = await u.eng.c.rpc('siga_vincular_obra', { _obra_id: obraId, _projeto_id: Number(projeto), _projeto_codigo: 'E2E' })
    check('siga: engenheiro da obra vincula ao projeto', !vinc.error, vinc.error?.message)
    const s1 = await fnComo(u.eng.token, 'siga', { acao: 'sincronizar', obra_id: obraId })
    const s2 = await fnComo(u.eng.token, 'siga', { acao: 'sincronizar', obra_id: obraId })
    check('siga: a primeira leitura traz os lançamentos e a segunda não repete',
      s1.j?.resumo?.novos > 0 && s2.j?.resumo?.novos === 0 && s2.j?.resumo?.iguais === s1.j?.resumo?.novos,
      `${JSON.stringify(s1.j?.resumo ?? s1.j).slice(0, 90)} | ${JSON.stringify(s2.j?.resumo ?? s2.j).slice(0, 70)}`)
    const pront = await u.eng.c.rpc('obra_prontidao', { _obra_id: obraId })
    const etapaSiga = (pront.data?.etapas ?? []).find((x) => x.chave === 'siga')
    check('siga: serviço sem vínculo aparece como pendência na prontidão da obra',
      etapaSiga?.situacao === 'pendente' && etapaSiga.itens.length > 0 && etapaSiga.rota === '/acompanhamento/siga',
      `${pront.error?.message ?? ''} ${JSON.stringify(etapaSiga ?? null).slice(0, 120)}`)
    const pend = await q('vw_siga_pendencias', (t) => t.select('tipo, externo_id, externo_nome, lancamentos').eq('obra_id', obraId).eq('tipo', 'servico').order('lancamentos', { ascending: false }).limit(1))
    const grupoComp = (await q('item_orcamentario', (t) => t.select('id').eq('obra_id', obraId).eq('tipo', 'servico_grupo').not('servico_id', 'is', null).limit(1)))[0]
    const dp = await u.eng.c.rpc('siga_de_para_salvar', {
      _obra_id: obraId,
      _linhas: [{ tipo: 'servico', externo_id: pend[0].externo_id, externo_nome: pend[0].externo_nome, interno_id: grupoComp.id, fator_conversao: 0.5, principal: true }]
    })
    const ligados = await q('acompanhamento_producao', (t) => t.select('id, quantidade, fator_conversao').eq('obra_id', obraId).eq('origem', 'siga').eq('item_orcamentario_id', grupoComp.id).limit(2))
    check('siga: o de-para vale para os lançamentos que já tinham vindo, com o fator',
      !dp.error && ligados.length > 0 && Number(ligados[0].fator_conversao) === 0.5, `${dp.error?.message ?? ''} ${ligados.length}`)
    // 0080: a medida que vai ao SIGA só existe em serviço com forma de medir (o da obra de teste mede pela quantidade)
    const dpMedida = await u.eng.c.rpc('siga_de_para_salvar', {
      _obra_id: obraId,
      _linhas: [{ tipo: 'servico', externo_id: pend[0].externo_id, externo_nome: pend[0].externo_nome, interno_id: grupoComp.id, fator_conversao: 0.5, principal: true, medida: 'area' }]
    })
    const medidaGravada = (await q('integracao_de_para', (t) => t.select('medida').eq('obra_id', obraId).eq('tipo', 'servico').eq('externo_id', pend[0].externo_id)))[0]?.medida
    check('siga: a área como medida do SIGA é recusada em serviço sem largura, e o de-para fica na quantidade (com a lista de avisos)',
      !!dpMedida.error && /largura/.test(dpMedida.error.message) && medidaGravada === 'quantidade' && Array.isArray(dp.data?.avisos),
      `${dpMedida.error?.message?.slice(0, 80) ?? 'gravou'} / ${medidaGravada} / ${JSON.stringify(dp.data ?? null).slice(0, 80)}`)
    const altera = await u.eng.c.from('acompanhamento_producao').update({ quantidade: 1 }).eq('id', ligados[0].id).select('id')
    const apaga = await u.eng.c.from('acompanhamento_producao').delete().eq('id', ligados[0].id).select('id')
    const lancaAqui = await u.eng.c.from('acompanhamento_producao').insert({ obra_id: obraId, data: '2026-10-01', item_orcamentario_id: grupoComp.id, servico_nome: 'x', quantidade: 1 })
    check('siga: lançamento do SIGA não se altera nem se exclui aqui, e a obra vinculada não recebe lançamento local',
      !!altera.error && !!apaga.error && !!lancaAqui.error && /SIGA/.test(lancaAqui.error.message),
      `${altera.error?.message?.slice(0, 40) ?? 'alterou'} / ${apaga.error?.message?.slice(0, 40) ?? 'apagou'} / ${lancaAqui.error?.message?.slice(0, 50) ?? 'lançou'}`)
    const vincB = await u.admB.c.from('integracao_obra').select('obra_id').eq('obra_id', obraId)
    const dpB = await u.admB.c.rpc('siga_de_para_salvar', { _obra_id: obraId, _linhas: [] })
    const dpCli = await u.cli.c.rpc('siga_desvincular_obra', { _obra_id: obraId })
    check('siga: outra empresa não vê o vínculo nem mexe no de-para; o cliente não desvincula',
      (vincB.data ?? []).length === 0 && !!dpB.error && !!dpCli.error, `${vincB.data?.length} / ${dpB.error?.code ?? 'gravou'} / ${dpCli.error?.code ?? 'desvinculou'}`)
    const usuariosSiga = await fnComo(u.admA.token, 'siga', { acao: 'usuarios' })
    const usuariosEng = await fnComo(u.eng.token, 'siga', { acao: 'usuarios' })
    check('siga: o adm lista os usuários do SIGA; o engenheiro, não',
      usuariosSiga.status === 200 && (usuariosSiga.j?.usuarios ?? []).length > 0 && usuariosEng.status === 403,
      `${usuariosSiga.status} ${usuariosSiga.j?.error ?? ''} / ${usuariosEng.status}`)
    const alvoSiga = usuariosSiga.j?.usuarios?.[0]
    const liga = await fnComo(u.admA.token, 'siga', { acao: 'vincular_usuario', user_id: eng.id, externo_id: alvoSiga?.id, nome: 'Nome inventado' })
    const ligaOutro = await fnComo(u.admA.token, 'siga', { acao: 'vincular_usuario', user_id: cli.id, externo_id: alvoSiga?.id })
    const ligaB = await fnComo(u.admB.token, 'siga', { acao: 'vincular_usuario', user_id: eng.id, externo_id: alvoSiga?.id })
    const vincLido = await u.eng.c.from('integracao_usuario').select('externo_nome, origem')
    const vincUsuB = await u.admB.c.from('integracao_usuario').select('user_id')
    check('siga: o usuário é ligado com o nome que está no SIGA; um usuário do SIGA não serve a dois; outra empresa não liga nem vê',
      liga.status === 200 && vincLido.data?.[0]?.externo_nome === alvoSiga?.nome && vincLido.data?.[0]?.origem === 'vinculo' &&
        ligaOutro.status === 400 && ligaB.status >= 400 && (vincUsuB.data ?? []).length === 0,
      `${liga.status} ${liga.j?.error ?? ''} / ${JSON.stringify(vincLido.data ?? vincLido.error?.message)} / ${ligaOutro.status} / ${ligaB.status} / ${vincUsuB.data?.length}`)
    // 0073: gravação no SIGA (o engenheiro está ligado a um usuário de lá; o adm, não)
    const modoEng = await u.eng.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'ligada' })
    const loteUsu = await u.admA.c.rpc('siga_saida_lote', {})
    const concluirUsu = await u.admA.c.rpc('siga_saida_concluir', { _id: 1, _estado: 'enviado' })
    const filaDireta = await u.admA.c.from('integracao_saida').insert({ obra_id: obraId, integracao_id: empresa.id, registro_id: obraId, operacao: 'gravar' })
    check('siga: só o adm muda a gravação; a fila só é escrita pelos gatilhos e lida pelo conector',
      !!modoEng.error && !!loteUsu.error && !!concluirUsu.error && !!filaDireta.error,
      `${modoEng.error?.code ?? 'mudou'} / ${loteUsu.error?.code ?? 'leu'} / ${concluirUsu.error?.code ?? 'concluiu'} / ${filaDireta.error?.code ?? 'inseriu'}`)
    const modoSim = await u.admA.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'simulacao' })
    const lancaSim = await u.eng.c.rpc('producao_salvar', { _registros: [{ obra_id: obraId, data: '2026-10-02', item_orcamentario_id: grupoComp.id, quantidade: 10, obs: 'e2e gravação' }] })
    const envSim = await fnComo(u.eng.token, 'siga', { acao: 'enviar', obra_id: obraId })
    const filaSim = await u.eng.c.from('integracao_saida').select('estado, enviado').eq('obra_id', obraId)
    check('siga: em simulação o lançamento entra, a fila guarda a linha (na unidade do SIGA) e nada é gravado',
      !modoSim.error && !lancaSim.error && envSim.j?.resumo?.simulados === 1 && filaSim.data?.[0]?.estado === 'simulado' &&
        Number(filaSim.data[0].enviado?.servico_executado_qtd) === 20,
      `${modoSim.error?.message ?? ''} ${lancaSim.error?.message ?? ''} ${JSON.stringify(envSim.j).slice(0, 110)} ${JSON.stringify(filaSim.data?.[0] ?? filaSim.error?.message).slice(0, 110)}`)
    // o que a linha leva do cadastro do SIGA, como o SIGA web grava: a prioridade do serviço no projeto e o material do
    // serviço (com 0,00 quando o lançamento não tem quantidade; nunca um nome de material sem o código)
    const linhaSim = filaSim.data?.[0]?.enviado ?? {}
    const cadSiga = await fnComo(u.eng.token, 'siga', { acao: 'cadastros', obra_id: obraId })
    const servSiga = (cadSiga.j?.servicos ?? []).find((s) => Number(s.id) === Number(linhaSim.servico_executado_id))
    check('siga: a linha leva a prioridade e o material do cadastro de lá (material só com o código, quantidade 0,00 sem lançamento)',
      ['S', 'N'].includes(linhaSim.servico_executado_prioridade) && linhaSim.material_qtd === 0 &&
        (linhaSim.material_id == null) === (linhaSim.material_nome == null) && !!servSiga && (linhaSim.material_nome ?? null) === (servSiga.material ?? null),
      `${linhaSim.servico_executado_prioridade} / ${linhaSim.material_id} ${linhaSim.material_nome} ${linhaSim.material_qtd} / cadastro: ${JSON.stringify(servSiga ?? cadSiga.j?.error ?? null).slice(0, 120)}`)
    await u.admA.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'ligada' })
    const semLigacao = await u.admA.c.rpc('producao_salvar', { _registros: [{ obra_id: obraId, data: '2026-10-03', item_orcamentario_id: grupoComp.id, quantidade: 1 }] })
    const lancaLig = await u.eng.c.rpc('producao_salvar', { _registros: [{ obra_id: obraId, data: '2026-10-03', item_orcamentario_id: grupoComp.id, quantidade: 7, obs: 'e2e gravação' }] })
    const envLig = await fnComo(u.eng.token, 'siga', { acao: 'enviar', obra_id: obraId })
    const gravado = lancaLig.data?.ids?.[0]
      ? await q('acompanhamento_producao', (t) => t.select('id, externo_id').eq('id', lancaLig.data.ids[0]))
      : []
    check('siga: com a gravação ligada, quem não está ligado ao SIGA é recusado e o lançamento de quem está vai para lá',
      !!semLigacao.error && /usuário do SIGA/.test(semLigacao.error.message) && envLig.j?.resumo?.enviados === 1 && Number(gravado[0]?.externo_id) > 0,
      `${semLigacao.error?.message?.slice(0, 60) ?? 'lançou'} / ${lancaLig.error?.message ?? ''} ${JSON.stringify(envLig.j).slice(0, 120)} / ${JSON.stringify(gravado)}`)
    const apagaLig = gravado[0] ? await u.eng.c.from('acompanhamento_producao').delete().eq('id', gravado[0].id).select('id') : { error: { message: 'sem lançamento' } }
    const envDel = await fnComo(u.eng.token, 'siga', { acao: 'enviar', obra_id: obraId })
    const filaDel = await u.eng.c.from('integracao_saida').select('operacao, estado').eq('obra_id', obraId).eq('operacao', 'excluir')
    const filaB = await u.admB.c.from('integracao_saida').select('id')
    check('siga: excluir aqui vira marca de exclusão no SIGA; outra empresa não vê a fila',
      !apagaLig.error && envDel.j?.resumo?.enviados === 1 && filaDel.data?.[0]?.estado === 'enviado' && (filaB.data ?? []).length === 0,
      `${apagaLig.error?.message ?? ''} ${JSON.stringify(envDel.j).slice(0, 110)} ${JSON.stringify(filaDel.data)} B=${filaB.data?.length}`)
    if (lancaSim.data?.ids?.[0]) await u.eng.c.from('acompanhamento_producao').delete().eq('id', lancaSim.data.ids[0])
    await u.admA.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'desligada' })
    // 0074: modo por módulo, e o catálogo do Carreteiro para quem está ligado ao SIGA
    const modEng = await u.eng.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'simulacao', _modulo: 'carreteiro' })
    const modAdm = await u.admA.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'simulacao', _modulo: 'carreteiro' })
    const modos = await q('integracao_obra', (t) => t.select('gravacao, gravacao_carreteiro, gravacao_parte_diaria').eq('obra_id', obraId))
    check('siga: o modo é por módulo (o do Carreteiro muda sem mexer nos outros) e só o adm muda',
      !!modEng.error && !modAdm.error && modos[0]?.gravacao === 'desligada' && modos[0]?.gravacao_carreteiro === 'simulacao' && modos[0]?.gravacao_parte_diaria === 'desligada',
      `${modEng.error?.code ?? 'mudou'} / ${modAdm.error?.message ?? ''} ${JSON.stringify(modos[0] ?? null)}`)
    const catCampo = await fnComo(u.eng.token, 'siga-campo', { acao: 'carreteiro_catalogo', obra_id: obraId })
    const catAdm = await fnComo(u.admA.token, 'siga-campo', { acao: 'carreteiro_catalogo', obra_id: obraId })
    check('siga-campo: quem lança na obra e está ligado ao SIGA recebe o catálogo; quem não está ligado, não',
      catCampo.status === 200 && Array.isArray(catCampo.j?.obras) && catCampo.j.modo === 'simulacao' && catAdm.status === 403 && catAdm.j?.error?.code === 'USUARIO_SEM_VINCULO',
      `${catCampo.status} ${JSON.stringify(catCampo.j).slice(0, 120)} / ${catAdm.status} ${catAdm.j?.error?.code ?? ''}`)
    // Parte Diária: nasce desligada (o envio é recusado sem ler nem gravar nada no SIGA) e pede usuário ligado ao SIGA
    const parteDesligada = await fnComo(u.eng.token, 'siga-campo', {
      acao: 'parte_diaria_enviar_mve', obra_id: obraId,
      lancamento: {
        id: globalThis.crypto.randomUUID(), mveId: 1, dtMovimentacao: '2026-01-01', capturedAt: new Date().toISOString(), modo: 'DIA_NOVO',
        linhas: [{ id: globalThis.crypto.randomUUID(), obraId: 1, servicoExecutadoId: 1, medicaoTermino: 1, hInicio: '07:00', hFim: '08:00' }]
      }
    })
    const parteRuim = await fnComo(u.eng.token, 'siga-campo', { acao: 'parte_diaria_enviar_epp', obra_id: obraId, lancamento: { id: 'x' } })
    const parteAdm = await fnComo(u.admA.token, 'siga-campo', { acao: 'parte_diaria_mves', obra_id: obraId })
    check('siga-campo (Parte Diária): módulo desligado recusa o envio, corpo malformado não passa e quem não está ligado ao SIGA não lê',
      parteDesligada.status === 403 && parteDesligada.j?.error?.code === 'MODULO_DESLIGADO' && parteRuim.status === 400 && parteRuim.j?.error?.code === 'VALIDATION_ERROR' &&
        parteAdm.status === 403 && parteAdm.j?.error?.code === 'USUARIO_SEM_VINCULO',
      `${parteDesligada.status} ${parteDesligada.j?.error?.code ?? ''} / ${parteRuim.status} ${parteRuim.j?.error?.code ?? ''} / ${parteAdm.status} ${parteAdm.j?.error?.code ?? ''}`)
    await u.admA.c.rpc('siga_gravacao_definir', { _obra_id: obraId, _modo: 'desligada', _modulo: 'carreteiro' })
    const desfazUsu = await fnComo(u.admA.token, 'siga', { acao: 'vincular_usuario', user_id: eng.id, externo_id: null })
    const semVincUsu = await u.eng.c.from('integracao_usuario').select('user_id')
    check('siga: desfazer o vínculo do usuário', desfazUsu.status === 200 && (semVincUsu.data ?? []).length === 0, `${desfazUsu.status} ${desfazUsu.j?.error ?? ''}`)
    const desv = await u.eng.c.rpc('siga_desvincular_obra', { _obra_id: obraId })
    const resto = await q('acompanhamento_producao', (t) => t.select('id').eq('obra_id', obraId).eq('origem', 'siga').limit(1))
    check('siga: desfazer o vínculo tira o espelho da obra', !desv.error && resto.length === 0, desv.error?.message)
    const desc = await fnComo(token, 'siga', { acao: 'desconectar', empresa_id: empresa.id })
    const semCred = await q('integracao', (t) => t.select('id').eq('empresa_id', empresa.id))
    check('siga: desconectar apaga a integração da empresa de teste', desc.status === 200 && semCred.length === 0, `${desc.status} ${semCred.length}`)
  }
  await sb.from('empresa_capacidade').delete().eq('empresa_id', empresa.id)

  // funções do app fechadas para anônimo
  const anon = await novoCliente().rpc('campo_obras')
  check('campo_obras recusa chamada anônima', !!anon.error, anon.error?.message?.slice(0, 60))

  // migração 0053: sem login nada do banco fica exposto; função sensível confere a permissão na obra
  const api = await (await fetch(`${URL}/rest/v1/`, { headers: { apikey: ANON } })).json()
  const exposto = Object.keys(api.paths ?? {}).filter((p) => p !== '/')
  check('sem login a API não expõe tabela nem função', !!api.paths && exposto.length === 0, exposto.slice(0, 5).join(', '))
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
    ['importar_orcamento', { _obra_id: obraId, _itens: [], _alocacoes: [], _servicos: [], _opcoes: {} }]
  ]
  for (const [f, a] of sensiveis) {
    const an = await semLogin.rpc(f, a)
    const ou = await u.admB.c.rpc(f, a)
    check(`${f}: recusa anônimo e adm de outra empresa`, !!an.error && !!ou.error, `${an.error?.code ?? 'passou'} / ${ou.error?.code ?? 'passou'}`)
  }
  for (const f of ['recalcular_orcamento', 'lb_premissas_diff', 'obra_prontidao']) {
    const a = sensiveis.find((s) => s[0] === f)[1]
    const daObra = await u.eng.c.rpc(f, a)
    const cliente = await u.cli.c.rpc(f, a)
    check(`${f}: engenheiro da obra chama, cliente não`, !daObra.error && !!cliente.error, daObra.error?.message?.slice(0, 80))
  }
  // 0068: a obra decide se o lançamento aponta o encarregado (quem planeja a obra muda; o catálogo do app leva)
  const apPadrao = await u.eng.c.rpc('campo_catalogo', { _obra_id: obraId })
  const apCliente = await u.cli.c.rpc('obra_definir_aponta_encarregado', { _obra_id: obraId, _aponta: false })
  const apEng = await u.eng.c.rpc('obra_definir_aponta_encarregado', { _obra_id: obraId, _aponta: false })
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
  const precoA = await u.admA.c.rpc('receita_preco_em', { _receita_id: recBase.id, _data: '2026-01-01' })
  const precoB = await u.admB.c.rpc('receita_preco_em', { _receita_id: recBase.id, _data: '2026-01-01' })
  check('receita_preco_em: a outra empresa recebe vazio', precoA.data != null && !precoB.error && precoB.data == null, `A=${precoA.data} B=${precoB.data}`)
  const resumoAnon = await semLogin.rpc('trechos_quantidades_resumo', { _obra_id: obraTr.id })
  const resumoB = await u.admB.c.rpc('trechos_quantidades_resumo', { _obra_id: obraTr.id })
  check(
    'trechos_quantidades_resumo: recusa anônimo e a outra empresa recebe vazio',
    !!resumoAnon.error && !resumoB.error && Array.isArray(resumoB.data) && resumoB.data.length === 0,
    `${resumoAnon.error?.code ?? 'passou'} / ${JSON.stringify(resumoB.data)?.slice(0, 60)}`
  )
  const travaB = await u.admB.c.rpc('cadeia_trava_motivo', { _obra_id: obraId })
  check('cadeia_trava_motivo: a outra empresa recebe vazio', !travaB.error && travaB.data == null, String(travaB.data))

  // engenheiro: libera e revoga obra do apontador, redefine a senha dele; não a de outros
  const lib = await fnComo(u.eng.token, 'grant-obra-permissao', { obra_id: obraId, user_id: apt.id })
  check('engenheiro libera a obra para o apontador', lib.status >= 200 && lib.status < 300, JSON.stringify(lib.j).slice(0, 100))
  const vis = await u.eng.c.from('obra_permissoes').select('obra_id').eq('user_id', apt.id)
  check('engenheiro vê as obras liberadas ao apontador', (vis.data ?? []).some((x) => x.obra_id === obraId), vis.error?.message)
  const nova = 'Nova-senha-2026-x'
  const red = await fnComo(u.eng.token, 'update-usuario', { id: apt.id, senha: nova })
  check('engenheiro redefine a senha do apontador da obra dele', red.status === 200, JSON.stringify(red.j).slice(0, 100))
  const comNova = await entrar(apt.email, nova)
  check('apontador entra com a senha redefinida', !!comNova.token, comNova.erro ?? '')
  const outra = await fnComo(u.eng.token, 'update-usuario', { id: admA.id, senha: nova })
  check('engenheiro não redefine a senha de outro papel', outra.status === 403, String(outra.status))
  const papel = await fnComo(u.eng.token, 'update-usuario', { id: apt.id, role: 'adm' })
  check('engenheiro não muda papel pela função', papel.status === 403, String(papel.status))
  const obrasApt = await comNova.c.rpc('campo_obras')
  check('apontador liberado vê a obra no app', (obrasApt.data ?? []).some((o) => o.id === obraId), JSON.stringify(obrasApt.error ?? obrasApt.data).slice(0, 120))

  // desativar: sessão aberta perde o acesso e o login é recusado; reativar devolve
  const des = await fnComo(u.admA.token, 'update-usuario', { id: apt.id, ativo: false })
  check('adm desativa o apontador', des.status === 200, JSON.stringify(des.j).slice(0, 100))
  const aberta = await comNova.c.rpc('campo_obras')
  check('sessão aberta do inativo não vê obras', !!aberta.error || (aberta.data ?? []).length === 0, JSON.stringify(aberta.error ?? aberta.data).slice(0, 100))
  const bloqueado = await entrar(apt.email, nova)
  check('inativo não consegue entrar', !bloqueado.token, bloqueado.erro ?? '')
  await fnComo(u.admA.token, 'update-usuario', { id: apt.id, ativo: true })
  const devolta = await entrar(apt.email, nova)
  check('reativado entra de novo', !!devolta.token, devolta.erro ?? '')
  const rev = await fnComo(u.eng.token, 'revoke-obra-permissao', { obra_id: obraId, user_id: apt.id })
  const semObra = await devolta.c.rpc('campo_obras')
  check('engenheiro revoga e o apontador deixa de ver a obra', rev.status === 200 && !(semObra.data ?? []).some((o) => o.id === obraId), JSON.stringify(rev.j).slice(0, 80))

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
  const { criarValorizacao, montarComparativoPorServico } = await import('../src/features/acompanhamento/lib/valor-agregado-calc')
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
  for (const u of [eng, apt, cli]) await fn('grant-obra-permissao', { obra_id: obraId, user_id: u.id })
  const painelComo = async (u) => (await entrar(u.email, SENHA)).rpc('campo_painel', { _obra_id: obraId })

  const okEng = await painelComo(eng)
  check('engenheiro com a obra recebe o painel', !okEng.error && !!okEng.data?.versao, okEng.error?.message)
  for (const [nome, u] of [['apontador', apt], ['apoio', apo], ['cliente', cli], ['engenheiro sem a obra', engSem], ['adm de outra empresa', admOutra]]) {
    const r = await painelComo(u)
    check(`${nome} não recebe o painel`, !!r.error, r.error?.message?.slice(0, 60))
  }
  const anon = await cc(URL, ANON, { auth: { persistSession: false } }).rpc('campo_painel', { _obra_id: obraId })
  check('anônimo não recebe o painel', !!anon.error)
  const preco = await (await entrar(eng.email, SENHA)).rpc('fn_valor_servico_em', { _grupo_id: obraId, _data: '2026-01-01' })
  check('a função de valor não é chamável direto', !!preco.error)

  const p = okEng.data
  const outra = (await painelComo(eng)).data
  check('versão estável sem mudança de dados', outra?.versao === p.versao)

  // números físicos = view do web
  const pxr = await q('vw_acompanhamento_previsto_x_realizado', (t) => t.select('item_orcamentario_id, qtd_real, qtd_plan, pct_avanco, status').eq('obra_id', obraId))
  const difFis = pxr.filter((r) => {
    const s = p.servicos.find((x) => x.id === r.item_orcamentario_id)
    return !s || Number(s.qtd_real) !== Number(r.qtd_real) || Number(s.qtd_plan) !== Number(r.qtd_plan) || s.status !== r.status
  })
  check('serviços do painel = previsto × realizado do web', pxr.length > 0 && difFis.length === 0 && p.servicos.length === pxr.length, `${pxr.length} serviços; ${difFis.length} divergentes`)
  const [resumo] = await q('vw_acompanhamento_obra_resumo', (t) => t.select('avanco_pct').eq('obra_id', obraId))
  check('avanço físico = dashboard do web', Math.abs(Number(p.resumo.avanco) - Number(resumo.avanco_pct)) < 0.00005, `${p.resumo.avanco} × ${resumo.avanco_pct}`)

  // valor executado e previsto = Valor Agregado do web (mesma regra, com o reajuste da seção 7d)
  const ref = (await q('planejamento', (t) => t.select('id, travada_em, vigente').eq('obra_id', obraId).eq('is_baseline', true).not('vigente_em', 'is', null).order('vigente', { ascending: false }).order('vigente_em', { ascending: false }).limit(1)))[0]
  const tarefas = await q('vw_planejamento_tarefa_completa', (t) => t.select('*').eq('planejamento_id', ref.id))
  const curvaSRows = await q('vw_acompanhamento_curva_s', (t) => t.select('item_orcamentario_id, data, planejado_dia, realizado_dia').eq('obra_id', obraId).limit(20000))
  const itens = await q('item_orcamentario', (t) => t.select('id, codigo, descricao, tipo, quantidade, venda_unitaria, quantidade_referencia, unidade, unidade_referencia, custo_unitario_calc').eq('obra_id', obraId).in('tipo', ['servico_grupo', 'receita']))
  const alocs = await q('item_orc_alocacao', (t) => t.select('grupo_id, receita_id, fracao').eq('obra_id', obraId))
  const receitas = new Map(itens.filter((i) => i.tipo === 'receita').map((r) => [r.id, r]))
  const grupos = itens.filter((i) => i.tipo === 'servico_grupo').map((g) => ({
    id: g.id, codigo: g.codigo ?? '', descricao: g.descricao ?? '', quantidade_referencia: Number(g.quantidade_referencia ?? 0),
    unidade_referencia: g.unidade_referencia ?? '', custo_unitario: Number(g.custo_unitario_calc ?? 0),
    filhos: alocs.filter((a) => a.grupo_id === g.id && receitas.has(a.receita_id)).map((a) => {
      const c = receitas.get(a.receita_id)
      return { id: c.id, codigo: c.codigo ?? '', descricao: c.descricao ?? '', unidade: c.unidade ?? '', quantidade: Number(c.quantidade ?? 0) * Number(a.fracao ?? 0), venda_unitaria: Number(c.venda_unitaria ?? 0) }
    })
  }))
  const rjs = await q('orcamento_reajuste', (t) => t.select('id, data').eq('obra_id', obraId).eq('status', 'aplicado'))
  const rjItens = await q('orcamento_reajuste_item', (t) => t.select('reajuste_id, receita_id, preco_antes').eq('obra_id', obraId).not('preco_antes', 'is', null))
  const dataDe = new Map(rjs.map((r) => [r.id, r.data]))
  const hist = new Map()
  for (const i of rjItens) {
    const d = dataDe.get(i.reajuste_id)
    if (!d) continue
    hist.set(i.receita_id, [...(hist.get(i.receita_id) ?? []), { data: d, preco_antes: Number(i.preco_antes) }])
  }
  for (const a of hist.values()) a.sort((x, y) => (x.data < y.data ? -1 : 1))
  const val = criarValorizacao(grupos, hist, ref.travada_em?.slice(0, 10) ?? null)
  const comp = montarComparativoPorServico({ tarefas, curvaSRows, de: '0000-01-01', ate: p.hoje, valorizacao: val })
  const webExec = comp.reduce((a, c) => a + c.projetado, 0)
  const webPrev = comp.reduce((a, c) => a + c.planejado, 0)
  check('reajuste aplicado na obra do teste (paridade com preço do dia)', rjs.length > 0, `${rjs.length} reajuste(s)`)
  check('valor executado = Valor Agregado do web', Math.abs(webExec - Number(p.financeiro.executado)) < 0.05 && webExec > 0, `web ${webExec.toFixed(2)} × painel ${p.financeiro.executado}`)
  check('valor previsto até hoje = Valor Agregado do web', Math.abs(webPrev - Number(p.financeiro.previsto)) < 0.05, `web ${webPrev.toFixed(2)} × painel ${p.financeiro.previsto}`)
  const porServ = comp.filter((c) => {
    const s = p.servicos.find((x) => x.id === c.item_orcamentario_id)
    return !s || Math.abs(Number(s.valor_executado) - c.projetado) >= 0.01 || Math.abs(Number(s.valor_previsto) - c.planejado) >= 0.01
  })
  check('valores por serviço = web', porServ.length === 0, JSON.stringify(porServ.slice(0, 2)))
  check('equipes e encarregados presentes', Array.isArray(p.equipes) && Array.isArray(p.encarregados) && p.equipes.length > 0, `${p.equipes.length} equipe(s), ${p.encarregados.length} encarregado(s)`)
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
          { row: 2, grupo: 'EQUIPAMENTO', recurso_ref: 'E9571', recurso_nome: 'Escavadeira hidráulica', recurso_unidade: 'h', quantidade: 1, horas_dia: 8 },
          { row: 3, grupo: 'MO', recurso_ref: 'P9824', recurso_unidade: 'h', quantidade: 1, horas_dia: 8 }
        ]
      }
    ],
    _opcoes: { modo_existente: 'erro' }
  })
  const recs = await q('recurso', (t) => t.select('codigo, nome').eq('obra_id', obraTr.id).in('codigo', ['E9571', 'P9824']))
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
  const depois = await q('recurso', (t) => t.select('nome').eq('obra_id', obraTr.id).eq('codigo', 'P9824'))
  check(
    'importação de recursos dá o nome pelo código, sem duplicar',
    r.stats.criados === 0 && depois.length === 1 && depois[0].nome === 'Ajudante SICRO',
    JSON.stringify({ stats: r.stats, erros: r.erros, depois })
  )
}

// ── 9. Excluir obra inteira: as travas de exclusão (aditivo aplicado, linha de base, cadeia) não impedem ────────
const recDireto = await sb.from('recurso').delete().eq('obra_id', obraTr.id)
check('fora da exclusão da obra, recurso usado em composição continua protegido', !!recDireto.error, recDireto.error?.message?.slice(0, 90))
for (const o of [obraRev, obraTr, obraCampo, obraInd, obraCons]) {
  const del = await fn('delete-obra', { obra_id: o.id })
  const resto = await q('obras', (t) => t.select('id').eq('id', o.id))
  check(`excluir obra ${o.codigo} (composições, orçamento, planos)`, del.ok === true && resto.length === 0, JSON.stringify(del).slice(0, 120))
}

// os tratores da conserva só saem da frota depois das obras em que tinham apelido
const tratores = await sb.from('frota_veiculo').delete().in('id', consv.veiculos ?? []).select('id')
check('veículo que foi equipamento de obra sai da frota depois que a obra é excluída', (tratores.data ?? []).length === 3, tratores.error?.message ?? String(tratores.data?.length))

console.log(`\n${falhas === 0 ? 'TUDO OK' : `${falhas} falha(s)`} — obra ${obra.codigo} (${obraId}) mantida no stack local para inspeção.`)
process.exit(falhas === 0 ? 0 : 1)
