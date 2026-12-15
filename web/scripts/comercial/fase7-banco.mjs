// Fase 7 das demandas comerciais (migração 0124) no banco: a importação de recursos com o preço da mão de obra pelo
// salário (a memória fica guardada com o preço; mesma conta não cria preço novo; só Mão de obra; quem pode) e o
// código do órgão no item novo do aditivo (grava, limite de 40 caracteres, quem pode).
//
// O e2e-local.mjs chama provarFase7 na seção 11, com os usuários que ele cria (o aditivo aplicado com o código do
// órgão é conferido na seção 7c dele). Sozinho, usa as contas que uma execução anterior do e2e-local deixou no banco
// local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase7-banco.mjs
// Grava só na obra livre de teste e desfaz o que cria (recursos e o aditivo em rascunho).
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string }} ctx.obras  livre: planilha editável, sem aditivo aplicado
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase7({ c, obras, check }) {
  const { admA, cli, admB } = c
  const obra = obras.livre
  const sufixo = Date.now().toString(36).slice(-5).toUpperCase()
  const COD = `MO-F7${sufixo}`
  const memoria = {
    tipo: 'salario',
    salario: 2800,
    horas_normais: 220,
    he50: 20,
    he100: 8,
    encargos_perc: 85
  }
  const linha = (extra = {}) => ({
    row: 2,
    grupo: 'MO',
    codigo: COD,
    nome: `Pedreiro fase 7 ${sufixo}`,
    unidade: 'h',
    preco: 25.2544,
    memoria,
    ...extra
  })
  const importar = (cl, linhas) =>
    cl.rpc('importar_recursos', {
      _obra_id: obra,
      _linhas: linhas,
      _opcoes: { atualizar_existentes: true, atualizar_precos: true }
    })
  const precos = async () => {
    const { data: rec } = await admA
      .from('recurso')
      .select('id')
      .eq('obra_id', obra)
      .eq('codigo', COD)
    if (!rec?.[0]) return []
    const { data } = await admA
      .from('recurso_preco')
      .select('custo_unitario, is_vigente, memoria')
      .eq('recurso_id', rec[0].id)
      .order('created_at')
    return data ?? []
  }

  let aditivo = null
  try {
    // ── importação com a memória do salário ──
    const r1 = await importar(admA, [linha()])
    let ps = await precos()
    check(
      '0124: a importação cria a mão de obra com o preço e a memória do salário',
      !r1.error &&
        r1.data?.ok &&
        ps.length === 1 &&
        Number(ps[0].custo_unitario) === 25.2544 &&
        ps[0].memoria?.tipo === 'salario' &&
        Number(ps[0].memoria?.encargos_perc) === 85,
      r1.error?.message ?? JSON.stringify({ r: r1.data, ps })
    )
    const r2 = await importar(admA, [linha()])
    ps = await precos()
    check(
      '0124: reimportar a mesma conta não cria preço novo',
      !r2.error && r2.data?.stats?.precos_criados === 0 && ps.length === 1,
      JSON.stringify(r2.data?.stats)
    )
    const r3 = await importar(admA, [linha({ memoria: { ...memoria, he50: 10, he100: 18 } })])
    ps = await precos()
    check(
      '0124: mesma conta com outros números grava um preço novo, com a memória nova vigente',
      !r3.error &&
        r3.data?.stats?.precos_criados === 1 &&
        ps.length === 2 &&
        ps.filter((p) => p.is_vigente).length === 1 &&
        Number(ps.find((p) => p.is_vigente)?.memoria?.he100) === 18,
      JSON.stringify(ps.map((p) => [p.custo_unitario, p.is_vigente, p.memoria?.he100]))
    )
    const r4 = await importar(admA, [
      linha({ row: 3, grupo: 'MVE', codigo: `EQ-F7${sufixo}`, nome: `Rolo fase 7 ${sufixo}` }),
      linha({ row: 4, codigo: `MO-F7B${sufixo}`, nome: `Servente fase 7 ${sufixo}`, preco: null })
    ])
    const msgs = (r4.data?.erros ?? []).map((e) => `${e.row}: ${e.msg}`)
    check(
      '0124: memória do salário fora da Mão de obra ou sem o preço calculado é recusada',
      !r4.error &&
        r4.data?.ok === false &&
        msgs.some((m) => m.startsWith('3:') && /Mão de obra/.test(m)) &&
        msgs.some((m) => m.startsWith('4:') && /valor calculado/.test(m)),
      msgs.join(' | ')
    )
    for (const [quem, cl] of [
      ['o cliente', cli],
      ['outra empresa', admB]
    ]) {
      const r = await importar(cl, [linha({ codigo: `MO-F7X${sufixo}`, nome: `X ${sufixo}` })])
      check(`0124: ${quem} não importa recursos`, !!r.error, r.error?.message ?? 'importou')
    }

    // ── código do órgão no item novo do aditivo (rascunho) ──
    const { data: ad, error: eAd } = await admA
      .from('orcamento_aditivo')
      .insert({
        obra_id: obra,
        data: new Date().toISOString().slice(0, 10),
        descricao: `Aditivo fase 7 ${sufixo}`
      })
      .select('id')
    if (eAd) throw new Error(eAd.message)
    aditivo = ad[0].id
    const item = (extra) => ({
      aditivo_id: aditivo,
      obra_id: obra,
      ordem: 0,
      tipo: 'novo',
      codigo: '99.01',
      descricao: 'Item novo fase 7',
      unidade: 'un',
      quantidade_nova: 1,
      venda_unitaria: 10,
      ...extra
    })
    const okIns = await admA
      .from('orcamento_aditivo_item')
      .insert(item({ codigo_referencia: 'SICRO 4011276' }))
      .select('codigo_referencia')
    check(
      '0124: o item novo do aditivo guarda o código do órgão',
      !okIns.error && okIns.data?.[0]?.codigo_referencia === 'SICRO 4011276',
      okIns.error?.message
    )
    const longo = await admA
      .from('orcamento_aditivo_item')
      .insert(item({ ordem: 1, codigo: '99.02', codigo_referencia: 'X'.repeat(41) }))
    check('0124: código do órgão com mais de 40 caracteres é recusado', !!longo.error, 'gravou')
    const deB = await admB
      .from('orcamento_aditivo_item')
      .insert(item({ ordem: 2, codigo: '99.03', codigo_referencia: 'B' }))
      .select('id')
    check(
      '0124: outra empresa não grava item no aditivo',
      !!deB.error || (deB.data ?? []).length === 0,
      'gravou'
    )
  } finally {
    if (aditivo) await admA.from('orcamento_aditivo').delete().eq('id', aditivo)
    const { data: recs } = await admA
      .from('recurso')
      .select('id')
      .eq('obra_id', obra)
      .ilike('codigo', `%F7%${sufixo}`)
    for (const r of recs ?? []) {
      await admA.from('recurso_preco').delete().eq('recurso_id', r.id)
      await admA.from('recurso').delete().eq('id', r.id)
    }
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
    .eq('codigo', `CP-${STAMP}`)
  if (error) throw error
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase7({ c, obras: { livre: obras[0].id }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
