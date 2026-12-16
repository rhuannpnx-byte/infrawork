// Ordem das composições escolhida à mão (migração 0125) no banco: reordenar liga a ordem manual e grava a posição
// (as informadas primeiro, as demais depois), vale com o orçamento travado pela linha de base, voltar à ordem dos
// serviços desliga a ordem manual, e quem não edita o orçamento da obra é recusado.
//
// O e2e-local.mjs chama provarFase8 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase8-banco.mjs
// Devolve a ordem e a marca de ordem manual de cada obra como estavam.
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string, travada: string }} ctx.obras  travada: orçamento travado pela linha de base
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase8({ c, obras, check }) {
  const { admA, cli, admB } = c
  const estado = async (obra) => {
    const [{ data: o }, { data: s }] = await Promise.all([
      admA.from('obras').select('composicoes_ordem_manual').eq('id', obra).single(),
      admA.from('servico').select('id, codigo, ordem, descricao').eq('obra_id', obra).order('id')
    ])
    return { manual: !!o?.composicoes_ordem_manual, servicos: s ?? [] }
  }
  const antes = { livre: await estado(obras.livre), travada: await estado(obras.travada) }
  try {
    for (const [nome, obra] of [
      ['livre', obras.livre],
      ['travada', obras.travada]
    ]) {
      const ss = antes[nome].servicos
      if (ss.length < 2) {
        check(
          `0125 ${nome}: a obra tem ao menos 2 composições para reordenar`,
          false,
          String(ss.length)
        )
        continue
      }
      // as últimas pelo código (duas, ou uma se a obra só tem duas) vão para o começo, invertidas; as demais ficam
      // depois, na ordem em que estavam
      const porCodigo = [...ss].sort((a, b) =>
        a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })
      )
      const escolhidas = porCodigo
        .slice(ss.length >= 3 ? -2 : -1)
        .reverse()
        .map((s) => s.id)
      const { error } = await admA.rpc('composicoes_reordenar', { _obra: obra, _ids: escolhidas })
      check(`0125 ${nome}: quem edita o orçamento reordena as composições`, !error, error?.message)
      const depois = await estado(obra)
      check(`0125 ${nome}: reordenar liga a ordem manual`, depois.manual === true)
      const ordem = new Map(depois.servicos.map((s) => [s.id, s.ordem]))
      const outras = depois.servicos.filter((s) => !escolhidas.includes(s.id)).map((s) => s.ordem)
      check(
        `0125 ${nome}: as informadas vêm primeiro, na ordem dada, e as demais depois`,
        escolhidas.every((id, i) => ordem.get(id) === (i + 1) * 10) &&
          outras.every((o) => o > escolhidas.length * 10) &&
          new Set(depois.servicos.map((s) => s.ordem)).size === depois.servicos.length,
        JSON.stringify([...escolhidas.map((id) => ordem.get(id)), Math.min(...outras)])
      )
      const v = await admA.rpc('composicoes_ordem_servicos', { _obra: obra })
      check(
        `0125 ${nome}: voltar à ordem dos serviços`,
        !v.error && v.data === true,
        v.error?.message
      )
      check(`0125 ${nome}: voltar desliga a ordem manual`, (await estado(obra)).manual === false)
    }

    const alheio = antes.livre.servicos[0]?.id
    const fora = await admA.rpc('composicoes_reordenar', { _obra: obras.travada, _ids: [alheio] })
    check('0125: composição de outra obra é recusada', !!fora.error)
    const vazio = await admA.rpc('composicoes_reordenar', { _obra: obras.livre, _ids: [] })
    check('0125: lista vazia é recusada', !!vazio.error)
    const r1 = await cli.rpc('composicoes_reordenar', { _obra: obras.livre, _ids: [alheio] })
    check('0125: cliente não reordena', !!r1.error)
    const r2 = await admB.rpc('composicoes_reordenar', { _obra: obras.livre, _ids: [alheio] })
    check('0125: administrador de outra empresa não reordena', !!r2.error)
    const r3 = await admB.rpc('composicoes_ordem_servicos', { _obra: obras.livre })
    check('0125: outra empresa não mexe na ordem', !!r3.error)
    const { data: semMarca } = await admA
      .from('obras')
      .select('composicoes_ordem_manual')
      .eq('id', obras.livre)
      .single()
    check(
      '0125: as recusas não ligaram a ordem manual',
      semMarca?.composicoes_ordem_manual === false
    )

    // a exceção da trava vale só para a ordem: mudar outra coisa da composição continua recusado
    const s0 = antes.travada.servicos[0]
    const { error: errOutro } = await admA
      .from('servico')
      .update({ descricao: 'teste-0125', ordem: (s0.ordem ?? 0) + 1 })
      .eq('id', s0.id)
    check(
      '0125: com o orçamento travado, mudar outra coisa da composição continua recusado',
      !!errOutro
    )
    if (!errOutro) await admA.from('servico').update({ descricao: s0.descricao }).eq('id', s0.id)
  } finally {
    // devolve como estava (só a ordem muda: passa mesmo com a obra travada)
    for (const [nome, obra] of [
      ['livre', obras.livre],
      ['travada', obras.travada]
    ]) {
      for (const s of antes[nome].servicos) {
        await admA.from('servico').update({ ordem: s.ordem }).eq('id', s.id)
      }
      if (antes[nome].manual) {
        const ids = [...antes[nome].servicos].sort((a, b) => a.ordem - b.ordem).map((s) => s.id)
        if (ids.length) await admA.rpc('composicoes_reordenar', { _obra: obra, _ids: ids })
      }
    }
    const fim = await estado(obras.travada)
    check(
      '0125: mudar só a ordem da composição passa com o orçamento travado',
      fim.servicos.every((s, i) => s.ordem === antes.travada.servicos[i].ordem)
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
  const id = (pre) => obras.find((o) => o.codigo.startsWith(pre))?.id
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase8({ c, obras: { livre: id('CP-'), travada: id('E2E-') }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
