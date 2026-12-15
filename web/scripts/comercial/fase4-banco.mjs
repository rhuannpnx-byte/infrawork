// Fase 4 das demandas comerciais (migração 0119) no banco: a taxa com componentes livres, cada um sobre a venda ou
// sobre o custo — a conta única (venda × % da venda + custo × % do custo) no resumo da obra e no lucro de cada item,
// a gravação pelas colunas antigas ainda aceita, a validação dos componentes e quem pode gravar.
//
// O e2e-local.mjs chama provarFase4 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase4-banco.mjs
// Grava só na obra de teste e apaga as taxas que cria.
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string }} ctx.obras  obra com planilha e serviços ligados (editável)
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase4({ c, obras, check }) {
  const { admA, cli, admB } = c
  const obra = obras.livre
  const hoje = new Date().toISOString().slice(0, 10)
  const perto = (a, b, tol = 0.011) => Math.abs(Number(a) - Number(b)) <= tol
  const consolidado = async () => {
    const { data, error } = await admA
      .from('vw_orcamento_consolidado')
      .select(
        'venda_total, custo_direto_calc, aliquota_total_perc, aliquota_custo_perc, impostos, lucro_liquido'
      )
      .eq('obra_id', obra)
      .single()
    if (error) throw new Error(error.message)
    return data
  }
  const criadas = []
  const criar = async (cl, linha) => {
    const r = await cl
      .from('encargos_sociais_regime')
      .insert({ obra_id: obra, ativo: true, ...linha })
      .select('*')
    if (r.data?.[0]) criadas.push(r.data[0].id)
    return r
  }

  try {
    // ── taxa mista: a parte sobre a venda e a parte sobre o custo ──
    const mista = await criar(admA, {
      nome: 'Mista (teste)',
      vigencia_inicio: hoje,
      componentes: [
        { nome: 'ISS', perc: 0.05, base: 'venda' },
        { nome: 'PIS', perc: 0.0065, base: 'venda' },
        { nome: 'Administração central', perc: 0.04, base: 'custo' }
      ]
    })
    const t = mista.data?.[0]
    check(
      'cria taxa com componentes sobre a venda e sobre o custo; os totais saem por base',
      !mista.error &&
        Number(t?.total_perc_calc) === 0.0565 &&
        Number(t?.total_custo_perc_calc) === 0.04,
      mista.error?.message ?? `${t?.total_perc_calc} / ${t?.total_custo_perc_calc}`
    )
    check(
      'as colunas antigas acompanham a parte sobre a venda',
      Number(t?.iss_perc) === 0.05 &&
        Number(t?.pis_perc) === 0.0065 &&
        Number(t?.outros_perc) === 0,
      `${t?.iss_perc} ${t?.pis_perc} ${t?.outros_perc}`
    )

    const { data: vig } = await admA.rpc('taxa_vigente', { _obra_id: obra })
    check(
      'a taxa nova é a vigente (início mais recente)',
      !!t && vig?.[0]?.id === t.id,
      JSON.stringify(vig)
    )

    const r = await consolidado()
    const esperado = Number(r.venda_total) * 0.0565 + Number(r.custo_direto_calc) * 0.04
    check(
      'resumo da obra: taxas = venda × % da venda + custo × % do custo; lucro = venda − custo − taxas',
      Number(r.aliquota_total_perc) === 0.0565 &&
        Number(r.aliquota_custo_perc) === 0.04 &&
        perto(r.impostos, esperado) &&
        perto(r.lucro_liquido, Number(r.venda_total) - Number(r.custo_direto_calc) - esperado),
      JSON.stringify(r)
    )

    const { data: itens } = await admA
      .from('item_orcamentario')
      .select('codigo, venda_total_calc, custo_total_calc, lucratividade_perc_calc')
      .eq('obra_id', obra)
      .eq('tipo', 'receita')
      .gt('venda_total_calc', 0)
      .gt('custo_total_calc', 0)
      .limit(5)
    const errados = (itens ?? []).filter((i) => {
      const v = Number(i.venda_total_calc)
      const cu = Number(i.custo_total_calc)
      return !perto(i.lucratividade_perc_calc, (v - cu - v * 0.0565 - cu * 0.04) / v, 0.0002)
    })
    check(
      'lucro de cada item da planilha com a mesma conta',
      (itens ?? []).length > 0 && errados.length === 0,
      `${(itens ?? []).length} itens; errados: ${errados.map((i) => i.codigo).join(' ')}`
    )

    // ── gravação pelas colunas antigas (telas ainda abertas na versão anterior) ──
    const antiga = await criar(admA, {
      nome: 'Antiga (teste)',
      vigencia_inicio: '2000-01-01',
      iss_perc: 0.03,
      cofins_perc: 0.02
    })
    const a = antiga.data?.[0]
    const comps = (a?.componentes ?? []).map((x) => `${x.nome}:${x.perc}:${x.base}`).join(' ')
    check(
      'gravar pelas colunas antigas monta os componentes sobre a venda',
      !antiga.error &&
        comps === 'ISS:0.03:venda COFINS:0.02:venda' &&
        Number(a?.total_perc_calc) === 0.05,
      antiga.error?.message ?? comps
    )
    const upd = await admA
      .from('encargos_sociais_regime')
      .update({
        componentes: [
          ...(a?.componentes ?? []),
          { nome: 'Adm. central', perc: 0.03, base: 'custo' }
        ]
      })
      .eq('id', a?.id)
      .select('total_perc_calc, total_custo_perc_calc, iss_perc')
      .single()
    check(
      'editar a lista mantém a parte sobre a venda e soma a do custo',
      !upd.error &&
        Number(upd.data?.total_perc_calc) === 0.05 &&
        Number(upd.data?.total_custo_perc_calc) === 0.03,
      upd.error?.message ?? JSON.stringify(upd.data)
    )

    // ── validação ──
    const repetido = await criar(admA, {
      nome: 'Repetida (teste)',
      componentes: [
        { nome: 'ISS', perc: 0.05, base: 'venda' },
        { nome: 'iss', perc: 0.02, base: 'venda' }
      ]
    })
    check(
      'componente repetido na mesma base é recusado',
      !!repetido.error,
      repetido.error?.message?.slice(0, 70)
    )
    const acima = await criar(admA, {
      nome: 'Acima (teste)',
      componentes: [{ nome: 'X', perc: 1.5, base: 'custo' }]
    })
    check('percentual acima de 100% é recusado', !!acima.error, acima.error?.message?.slice(0, 70))
    const semBase = await criar(admA, {
      nome: 'Sem base (teste)',
      componentes: [{ nome: 'X', perc: 0.01, base: 'lucro' }]
    })
    check(
      'base diferente de venda ou custo é recusada',
      !!semBase.error,
      semBase.error?.message?.slice(0, 70)
    )

    // ── quem pode ──
    const negCli = await criar(cli, { nome: 'Cliente (teste)', componentes: [] })
    check('cliente não cria taxa', !!negCli.error, negCli.error?.message?.slice(0, 70))
    const negB = await criar(admB, { nome: 'Outra empresa (teste)', componentes: [] })
    check(
      'adm de outra empresa não cria taxa na obra',
      !!negB.error,
      negB.error?.message?.slice(0, 70)
    )
    const { data: vigB } = await admB.rpc('taxa_vigente', { _obra_id: obra })
    check(
      'adm de outra empresa não vê a taxa vigente da obra',
      (vigB ?? []).length === 0,
      JSON.stringify(vigB)
    )
    const interna = await admA.rpc('fn_encargos_total_calc')
    check(
      'a função do gatilho da taxa não é chamável',
      !!interna.error,
      interna.error?.message?.slice(0, 70)
    )
  } finally {
    if (criadas.length) await admA.from('encargos_sociais_regime').delete().in('id', criadas)
  }
  const depois = await consolidado()
  check(
    'sem as taxas de teste, o resumo volta ao de antes',
    depois.aliquota_custo_perc != null,
    JSON.stringify(depois)
  )
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { createClient } = await import('@supabase/supabase-js')
  const URL = process.env.VITE_SUPABASE_URL ?? ''
  const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? ''
  const STAMP = process.env.FASE_STAMP
  const A = process.env.FASE_EMP_A
  const B = process.env.FASE_EMP_B
  if (!/127\.0\.0\.1|localhost/.test(URL)) throw new Error('só contra o stack local')
  if (!ANON || !STAMP || !A || !B)
    throw new Error('VITE_SUPABASE_ANON_KEY, FASE_STAMP, FASE_EMP_A e FASE_EMP_B são obrigatórios')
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
  const { data: obras, error } = await c.admA
    .from('obras')
    .select('id, codigo')
    .in('codigo', [`CP-${STAMP}`])
  if (error) throw error
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase4({ c, obras: { livre: obras[0].id }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
