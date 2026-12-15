// Fase 6 das demandas comerciais (migração 0121) no banco: a venda a preços iniciais (PI) e a parcela do reajuste
// (PR) por item da planilha (vw_receita_preco_inicial) e no consolidado da obra (vw_orcamento_consolidado), e quem
// pode ler.
//
// O e2e-local.mjs chama provarFase6 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase6-banco.mjs
// Só lê.
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string, travada: string }} ctx.obras  livre: sem reajuste; travada: com reajuste aplicado
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 * @param {{ url: string, anon: string }} [ctx.api]  para conferir que sem login não se lê nada
 */
export async function provarFase6({ c, obras, check, api }) {
  const { admA, admB } = c
  const um = async (p) => {
    const { data, error } = await p
    if (error) throw new Error(error.message)
    return data
  }
  const n = (v) => Number(v ?? 0)
  const perto = (a, b) => Math.abs(a - b) < 0.011

  for (const [rotulo, obra] of [
    ['com reajuste', obras.travada],
    ['sem reajuste', obras.livre]
  ]) {
    const reajustes = await um(
      admA.from('orcamento_reajuste').select('id, numero, data, status').eq('obra_id', obra)
    )
    const aplicados = reajustes
      .filter((r) => r.status === 'aplicado')
      .sort((a, b) => (a.data === b.data ? a.numero - b.numero : a.data < b.data ? -1 : 1))
    const [cons] = await um(
      admA
        .from('vw_orcamento_consolidado')
        .select('venda_total, venda_pi, venda_pr')
        .eq('obra_id', obra)
    )
    const linhas = await um(
      admA
        .from('vw_receita_preco_inicial')
        .select(
          'receita_id, quantidade, preco_inicial, preco_atual, venda_pi, venda_atual, reajustado'
        )
        .eq('obra_id', obra)
    )
    check(
      `0121 (${rotulo}): PI + PR = venda da obra`,
      perto(n(cons?.venda_pi) + n(cons?.venda_pr), n(cons?.venda_total)),
      JSON.stringify(cons)
    )
    const somaPi = linhas.reduce((s, l) => s + n(l.venda_pi), 0)
    check(
      `0121 (${rotulo}): o PI da obra é a soma do PI dos itens`,
      perto(somaPi, n(cons?.venda_pi)),
      `${somaPi} × ${cons?.venda_pi}`
    )
    check(
      `0121 (${rotulo}): PI de cada item = quantidade × preço inicial`,
      linhas.every((l) =>
        perto(n(l.venda_pi), Math.round(n(l.quantidade) * n(l.preco_inicial) * 100) / 100)
      )
    )

    if (aplicados.length === 0) {
      check(
        `0121 (${rotulo}): sem reajuste aplicado, PR = 0 e o preço inicial é o atual`,
        perto(n(cons?.venda_pr), 0) &&
          linhas.every((l) => !l.reajustado && n(l.preco_inicial) === n(l.preco_atual))
      )
      continue
    }
    const primeiro = aplicados[0].id
    const itensDoPrimeiro = await um(
      admA
        .from('orcamento_reajuste_item')
        .select('receita_id, preco_antes')
        .eq('reajuste_id', primeiro)
    )
    const antes = new Map(itensDoPrimeiro.map((i) => [i.receita_id, n(i.preco_antes)]))
    const reajustadas = linhas.filter((l) => l.reajustado)
    check(
      `0121 (${rotulo}): o preço inicial é o de antes do primeiro reajuste aplicado`,
      reajustadas.length > 0 &&
        reajustadas.every(
          (l) => !antes.has(l.receita_id) || perto(n(l.preco_inicial), antes.get(l.receita_id))
        ),
      `${reajustadas.length} itens reajustados`
    )
    check(
      `0121 (${rotulo}): com reajuste aplicado, o PR não é zero`,
      !perto(n(cons?.venda_pr), 0),
      String(cons?.venda_pr)
    )
  }

  // ── quem pode ler ──
  const deB = await admB
    .from('vw_receita_preco_inicial')
    .select('receita_id')
    .eq('obra_id', obras.travada)
  check(
    '0121: outra empresa não lê o preço inicial dos itens',
    !deB.error && (deB.data ?? []).length === 0,
    deB.error?.message ?? `${deB.data?.length} linhas`
  )
  if (api) {
    const { createClient } = await import('@supabase/supabase-js')
    const anon = createClient(api.url, api.anon, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
    const r = await anon.from('vw_receita_preco_inicial').select('receita_id').limit(1)
    check(
      '0121: sem login, o preço inicial dos itens não abre',
      !!r.error || (r.data ?? []).length === 0,
      `${r.data?.length ?? 0} linhas`
    )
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
    .in('codigo', [`CP-${STAMP}`, `E2E-${STAMP}`])
  if (error) throw error
  const id = (pref) => obras.find((o) => o.codigo === `${pref}-${STAMP}`)?.id
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase6({
    c,
    obras: { livre: id('CP'), travada: id('E2E') },
    check,
    api: { url: URL, anon: ANON }
  })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
