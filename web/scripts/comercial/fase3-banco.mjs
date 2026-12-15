// Fase 3 das demandas comerciais (migração 0118) no banco: a ordem única dos serviços — a EAP por padrão, a ordem
// manual que persiste depois do recálculo, a volta à EAP, quem pode reordenar e o realinhamento das tarefas do plano.
//
// O e2e-local.mjs chama provarFase3 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase3-banco.mjs
// Grava só nas obras de teste e desfaz o que cria.
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string, travada: string }} ctx.obras  livre editável; travada com plano vigente (e um em edição)
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase3({ c, obras, check }) {
  const { admA, eng, cli, admB } = c
  const um = async (q) => {
    const { data, error } = await q
    if (error) throw new Error(error.message)
    return data
  }
  const servicosDe = async (obra) =>
    um(
      admA
        .from('item_orcamentario')
        .select('id, codigo, ordem')
        .eq('obra_id', obra)
        .eq('tipo', 'servico_grupo')
        .order('ordem')
        .order('id')
    )
  const manual = async (obra) =>
    (await um(admA.from('obras').select('servicos_ordem_manual').eq('id', obra).single())).servicos_ordem_manual

  // ── a migração e o recálculo dão ordem a todos os serviços, seguindo a EAP ──
  const trav = await servicosDe(obras.travada)
  check(
    'todo serviço tem posição única (EAP)',
    trav.length > 0 && trav.every((s) => s.ordem > 0) && new Set(trav.map((s) => s.ordem)).size === trav.length,
    trav.map((s) => `${s.codigo}:${s.ordem}`).join(' ')
  )
  const aloc = await um(
    admA.from('item_orc_alocacao').select('grupo_id, receita:receita_id(codigo)').eq('obra_id', obras.travada)
  )
  // a posição da primeira receita (código em ordem natural) decide a ordem quando ninguém usou Subir/Descer
  const nat = new Intl.Collator('pt-BR', { numeric: true })
  const primeira = new Map()
  for (const a of aloc) {
    const cod = a.receita?.codigo ?? ''
    const atual = primeira.get(a.grupo_id)
    if (atual == null || nat.compare(cod, atual) < 0) primeira.set(a.grupo_id, cod)
  }
  const comReceita = trav.filter((s) => primeira.has(s.id))
  const esperado = [...comReceita].sort((x, y) => nat.compare(primeira.get(x.id), primeira.get(y.id)) || nat.compare(x.codigo, y.codigo))
  check(
    'serviços na ordem da primeira receita alocada na planilha de venda',
    comReceita.map((s) => s.id).join() === esperado.map((s) => s.id).join(),
    comReceita.map((s) => s.codigo).join(' ')
  )

  // ── reordenar à mão: vale com a planilha travada, só para quem edita o orçamento ──
  const ids = trav.map((s) => s.id).reverse()
  const negCli = await cli.rpc('servicos_reordenar', { _obra: obras.travada, _ids: ids })
  check('cliente não reordena os serviços', !!negCli.error, negCli.error?.message?.slice(0, 70))
  const negB = await admB.rpc('servicos_reordenar', { _obra: obras.travada, _ids: ids })
  check('adm de outra empresa não reordena os serviços', !!negB.error, negB.error?.message?.slice(0, 70))
  const reo = await eng.rpc('servicos_reordenar', { _obra: obras.travada, _ids: ids })
  const depois = await servicosDe(obras.travada)
  check(
    'engenheiro reordena com a planilha travada e a obra passa à ordem manual',
    !reo.error && depois.map((s) => s.id).join() === ids.join() && (await manual(obras.travada)),
    reo.error?.message
  )
  const alheio = await eng.rpc('servicos_reordenar', { _obra: obras.travada, _ids: [obras.livre] })
  check('reordenar com id que não é serviço da obra é recusado', !!alheio.error, alheio.error?.message?.slice(0, 70))
  const interna = await admA.rpc('servicos_ordem_recalcular', { _obra: obras.travada })
  check('a função interna da ordem não é chamável pelo usuário', !!interna.error, interna.error?.message?.slice(0, 70))

  // ── tarefas do plano em edição: realinhar pela ordem dos serviços ──
  const planos = await um(
    admA.from('planejamento').select('id, is_baseline').eq('obra_id', obras.travada).order('created_at')
  )
  const lb = planos.find((p) => p.is_baseline)
  let edicao = planos.find((p) => !p.is_baseline)
  let copiaTemporaria = null
  if (!edicao && lb) {
    // sem plano em edição: uma cópia da linha de base só para o teste (apagada no fim)
    const cp = await eng.rpc('planejamento_copiar', { _origem_id: lb.id, _nome: 'Ordem dos serviços (teste)', _inicio: null })
    copiaTemporaria = cp.data?.novo_id ?? null
    if (copiaTemporaria) edicao = { id: copiaTemporaria, is_baseline: false }
  }
  if (edicao) {
    const negOrd = await cli.rpc('planejamento_ordenar_por_servico', { _planejamento_id: edicao.id, _resumo: null })
    check('cliente não reordena as tarefas', !!negOrd.error, negOrd.error?.message?.slice(0, 70))
    const ord = await eng.rpc('planejamento_ordenar_por_servico', { _planejamento_id: edicao.id, _resumo: null })
    const tarefas = await um(
      admA
        .from('planejamento_tarefa')
        .select('id, parent_id, ordem, item_orcamentario_id')
        .eq('planejamento_id', edicao.id)
    )
    const pos = new Map(ids.map((id, i) => [id, i]))
    // dentro de cada grupo de irmãs, as tarefas de serviço seguem a ordem manual gravada acima
    const porPai = new Map()
    for (const t of tarefas.filter((x) => pos.has(x.item_orcamentario_id))) {
      const k = t.parent_id ?? ''
      porPai.set(k, [...(porPai.get(k) ?? []), t])
    }
    let alinhado = true
    for (const l of porPai.values()) {
      const s = [...l].sort((a, b) => a.ordem - b.ordem).map((t) => pos.get(t.item_orcamentario_id))
      for (let i = 1; i < s.length; i++) if (s[i] < s[i - 1]) alinhado = false
    }
    check('tarefas de serviço realinhadas pela ordem dos serviços', !ord.error && alinhado, ord.error?.message ?? `${ord.data} reposicionada(s)`)
  } else check('a obra travada tem plano em edição para o teste', false)
  if (copiaTemporaria) await admA.from('planejamento').delete().eq('id', copiaTemporaria)
  if (lb) {
    const negLb = await eng.rpc('planejamento_ordenar_por_servico', { _planejamento_id: lb.id, _resumo: null })
    check('linha de base não é reordenada', !!negLb.error, negLb.error?.message?.slice(0, 70))
  }

  // ── voltar à EAP ──
  const eap = await eng.rpc('servicos_ordem_eap', { _obra: obras.travada })
  const volta = await servicosDe(obras.travada)
  check(
    'voltar à ordem da EAP desliga a ordem manual e refaz a ordem',
    !eap.error && !(await manual(obras.travada)) && volta.map((s) => s.id).join() === trav.map((s) => s.id).join(),
    eap.error?.message
  )

  // ── ordem manual persiste depois de um recálculo; serviço novo entra no fim ──
  const sorteio = String(100 + Math.floor(Math.random() * 900))
  const criados = []
  for (const k of ['A', 'B']) {
    const [n] = await um(
      admA
        .from('item_orcamentario')
        .insert({ obra_id: obras.livre, tipo: 'servico_grupo', descricao: `Ordem ${sorteio} ${k}`, qtd_ref_modo: 'manual', quantidade_referencia: 0 })
        .select('id')
    )
    criados.push(n.id)
  }
  try {
    const livre0 = await servicosDe(obras.livre)
    const manualIds = livre0.map((s) => s.id).reverse()
    await um(admA.rpc('servicos_reordenar', { _obra: obras.livre, _ids: manualIds }))
    const [novo] = await um(
      admA
        .from('item_orcamentario')
        .insert({ obra_id: obras.livre, tipo: 'servico_grupo', descricao: `Ordem ${sorteio} C`, qtd_ref_modo: 'manual', quantidade_referencia: 0 })
        .select('id')
    )
    criados.push(novo.id)
    const livre1 = await servicosDe(obras.livre)
    check(
      'ordem manual persiste depois do recálculo e o serviço novo entra no fim',
      livre1.map((s) => s.id).join() === [...manualIds, novo.id].join(),
      livre1.map((s) => s.codigo).join(' ')
    )
  } finally {
    await admA.from('item_orcamentario').delete().in('id', criados)
    await admA.rpc('servicos_ordem_eap', { _obra: obras.livre })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { createClient } = await import('@supabase/supabase-js')
  const URL = process.env.VITE_SUPABASE_URL ?? ''
  const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? ''
  const STAMP = process.env.FASE_STAMP
  const A = process.env.FASE_EMP_A
  const B = process.env.FASE_EMP_B
  if (!/127\.0\.0\.1|localhost/.test(URL)) throw new Error('só contra o stack local')
  if (!ANON || !STAMP || !A || !B) throw new Error('VITE_SUPABASE_ANON_KEY, FASE_STAMP, FASE_EMP_A e FASE_EMP_B são obrigatórios')
  const SENHA = process.env.E2E_PASSWORD_FIXTURE ?? 'Senha-e2e-2026'
  const entrar = async (email) => {
    const cl = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
    const { error } = await cl.auth.signInWithPassword({ email, password: SENHA })
    if (error) throw new Error(`${email}: ${error.message}`)
    return cl
  }
  const c = {
    admA: await entrar(`adm.${STAMP}.${A}@e2e.local`),
    eng: await entrar(`engenheiro.${STAMP}.${A}@e2e.local`),
    cli: await entrar(`cliente.${STAMP}.${A}@e2e.local`),
    admB: await entrar(`adm.${STAMP}.${B}@e2e.local`)
  }
  const { data: obras, error } = await c.admA.from('obras').select('id, codigo').in('codigo', [`CP-${STAMP}`, `E2E-${STAMP}`])
  if (error) throw error
  const de = (pre) => obras.find((o) => o.codigo === `${pre}-${STAMP}`)
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase3({ c, obras: { livre: de('CP').id, travada: de('E2E').id }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
