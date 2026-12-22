// Lucratividade por ano e mês a mês (migração 0132) no banco: orcamento_mes_a_mes devolve a venda e o custo de cada
// serviço por mês do plano (o em edição; sem ele, a linha de base de referência) e a planilha de venda com os pesos
// das alocações. Confere que:
//   * os pesos refazem o custo de cada linha da planilha que recalcular_orcamento grava (a mesma regra), e a soma dos
//     pesos de cada serviço com venda é 1;
//   * nenhum serviço passa do total nos meses (o fora do plano nunca é negativo) e o indireto distribuído fecha;
//   * o serviço direto tem nos meses a parte da quantidade planejada no perfil diário do plano;
//   * venda, custo e taxas da obra batem com vw_orcamento_consolidado (a Lucratividade);
//   * outra empresa, o cliente e quem não entrou são recusados.
//
// O e2e-local.mjs chama provarFase11 na seção 11. Sozinho, com as contas que uma execução anterior do e2e-local deixou
// no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> [FASE_OBRA=<id>] \
//   node scripts/comercial/fase11-banco.mjs
// Só leitura: não grava nada.
import { pathToFileURL } from 'node:url'

const perto = (a, b, tol = 0.011) => Math.abs(Number(a) - Number(b)) < tol

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB'|'anon', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ plano: string }} ctx.obras  plano: obra com plano calculado (perfil diário gravado)
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase11({ c, obras, check }) {
  const { admA, eng, cli, admB, anon } = c
  const O = obras.plano
  const { data: d, error } = await admA.rpc('orcamento_mes_a_mes', { _obra_id: O })
  check('0132: a equipe da obra lê o mês a mês', !error && !!d, error?.message)
  if (error || !d) return

  const servicos = d.servicos ?? []
  const meses = d.meses ?? []
  const itens = d.itens ?? []
  const aloc = d.alocacoes ?? []
  const { data: agr } = await admA
    .from('item_orcamentario')
    .select('id')
    .eq('obra_id', O)
    .eq('tipo', 'servico_grupo')
  check(
    '0132: um registro por serviço da obra, com o plano de onde vêm os meses',
    servicos.length === (agr ?? []).length && !!d.plano?.id && meses.length > 0,
    JSON.stringify({
      servicos: servicos.length,
      tabela: agr?.length,
      plano: d.plano,
      meses: meses.length
    })
  )

  // os pesos refazem o custo de cada linha da planilha (regra de recalcular_orcamento)
  const sv = new Map(servicos.map((s) => [s.id, s]))
  const custoPeloPeso = new Map()
  const somaPeso = new Map()
  for (const a of aloc) {
    const s = sv.get(a.s)
    custoPeloPeso.set(a.r, (custoPeloPeso.get(a.r) ?? 0) + Number(s?.custo ?? 0) * Number(a.peso))
    somaPeso.set(a.s, (somaPeso.get(a.s) ?? 0) + Number(a.peso))
  }
  const receitas = itens.filter((i) => i.tipo === 'receita')
  const difCusto = receitas.filter((r) => !perto(custoPeloPeso.get(r.id) ?? 0, r.custo, 0.05))
  const difPeso = servicos.filter(
    (s) => Number(s.venda) > 0 && !perto(somaPeso.get(s.id) ?? 0, 1, 1e-6)
  )
  check(
    '0132: os pesos das alocações refazem o custo de cada linha da planilha e somam 1 em cada serviço com venda',
    receitas.length > 0 && difCusto.length === 0 && difPeso.length === 0,
    JSON.stringify({
      linhas: difCusto.slice(0, 3).map((r) => [r.codigo, r.custo, custoPeloPeso.get(r.id)]),
      pesos: difPeso.slice(0, 3).map((s) => [s.codigo, somaPeso.get(s.id)])
    })
  )

  // nenhum serviço passa do total nos meses
  const noPlano = new Map()
  for (const m of meses) {
    const x = noPlano.get(m.s) ?? { v: 0, c: 0 }
    noPlano.set(m.s, { v: x.v + Number(m.v), c: x.c + Number(m.c) })
  }
  const passou = servicos.filter((s) => {
    const x = noPlano.get(s.id) ?? { v: 0, c: 0 }
    return x.v > Number(s.venda) + 0.01 || x.c > Number(s.custo) + 0.01
  })
  check(
    '0132: nenhum serviço passa do total nos meses (fora do plano nunca negativo)',
    passou.length === 0,
    JSON.stringify(passou.map((s) => [s.codigo, s.venda, noPlano.get(s.id)]))
  )

  // o direto tem nos meses a parte da quantidade planejada
  const diretos = servicos.filter((s) => s.tipo === 'direto' && noPlano.has(s.id))
  const conferidos = []
  for (const s of diretos.slice(0, 3)) {
    const [{ data: it }, { data: tarefas }] = await Promise.all([
      admA.from('item_orcamentario').select('quantidade_referencia').eq('id', s.id).single(),
      admA
        .from('planejamento_tarefa')
        .select('id')
        .eq('planejamento_id', d.plano.id)
        .eq('item_orcamentario_id', s.id)
    ])
    const ids = (tarefas ?? []).map((t) => t.id)
    const { data: perfil } = ids.length
      ? await admA.from('planejamento_tarefa_perfil_dia').select('quantidade').in('tarefa_id', ids)
      : { data: [] }
    const planejado = (perfil ?? []).reduce((a, p) => a + Number(p.quantidade), 0)
    const qtd = Number(it?.quantidade_referencia ?? 0)
    const parte = Math.max(qtd, planejado) > 0 ? planejado / Math.max(qtd, planejado) : 0
    conferidos.push({
      codigo: s.codigo,
      ok:
        perto(noPlano.get(s.id).v, Number(s.venda) * parte, 0.05) &&
        perto(noPlano.get(s.id).c, Number(s.custo) * parte, 0.05),
      parte,
      venda: s.venda,
      meses: noPlano.get(s.id)
    })
  }
  check(
    '0132: o serviço direto tem nos meses a parte da quantidade planejada no perfil diário do plano',
    conferidos.length > 0 && conferidos.every((x) => x.ok),
    JSON.stringify(conferidos)
  )

  // venda, custo e taxas da obra = Lucratividade
  const { data: cons } = await admA
    .from('vw_orcamento_consolidado')
    .select('venda_total, custo_total, impostos, aliquota_total_perc, aliquota_custo_perc')
    .eq('obra_id', O)
    .single()
  const vendaObra = itens.filter((i) => !i.parent_id).reduce((a, i) => a + Number(i.venda), 0)
  const custoObra = servicos.reduce((a, s) => a + Number(s.custo), 0)
  const av = Number(d.aliquotas?.venda ?? -1)
  const ac = Number(d.aliquotas?.custo ?? -1)
  check(
    '0132: venda, custo, alíquotas e taxas da obra batem com a Lucratividade',
    perto(vendaObra, cons.venda_total) &&
      perto(custoObra, cons.custo_total) &&
      perto(av, cons.aliquota_total_perc, 1e-9) &&
      perto(ac, cons.aliquota_custo_perc, 1e-9) &&
      perto(vendaObra * av + custoObra * ac, cons.impostos, 0.02),
    JSON.stringify({ vendaObra, custoObra, av, ac, cons })
  )

  // por ano: a soma dos anos com o fora do plano fecha com a obra
  const porAno = new Map()
  for (const m of meses) {
    const ano = String(m.m).slice(0, 4)
    const x = porAno.get(ano) ?? { v: 0, c: 0 }
    porAno.set(ano, { v: x.v + Number(m.v), c: x.c + Number(m.c) })
  }
  const somaAnos = [...porAno.values()].reduce((a, x) => ({ v: a.v + x.v, c: a.c + x.c }), {
    v: 0,
    c: 0
  })
  const fora = { v: vendaObra - somaAnos.v, c: custoObra - somaAnos.c }
  check(
    '0132: os anos com o fora do plano fecham com a venda e o custo da obra (fora ≥ 0)',
    porAno.size > 0 &&
      fora.v > -0.01 &&
      fora.c > -0.01 &&
      perto(somaAnos.v + fora.v, cons.venda_total),
    JSON.stringify({ anos: Object.fromEntries(porAno), fora })
  )

  // segurança
  const recusas = {}
  for (const [k, cl] of Object.entries({ admB, cli, anon })) {
    const r = await cl.rpc('orcamento_mes_a_mes', { _obra_id: O })
    recusas[k] = r.error ? (r.error.code ?? 'erro') : 'leu'
  }
  let engOk = true
  let engInfo = 'sem engenheiro'
  if (eng) {
    const { data: vejo } = await eng.from('obras').select('id').eq('id', O)
    const r = await eng.rpc('orcamento_mes_a_mes', { _obra_id: O })
    engOk = (vejo ?? []).length ? !r.error : !!r.error
    engInfo = `vê a obra: ${(vejo ?? []).length > 0}; ${r.error?.code ?? 'leu'}`
  }
  check(
    '0132: outra empresa, o cliente e sem login são recusados; o engenheiro lê só a obra que vê',
    Object.values(recusas).every((x) => x !== 'leu') && recusas.cli === '42501' && engOk,
    JSON.stringify({ recusas, eng: engInfo })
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
  const novo = () =>
    createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const entrar = async (email) => {
    const cl = novo()
    const { error } = await cl.auth.signInWithPassword({ email, password: SENHA })
    if (error) throw new Error(`${email}: ${error.message}`)
    return cl
  }
  const c = {
    admA: await entrar(`adm.${STAMP}.${A}@e2e.local`),
    eng: await entrar(`engenheiro.${STAMP}.${A}@e2e.local`),
    cli: await entrar(`cliente.${STAMP}.${A}@e2e.local`),
    admB: await entrar(`adm.${STAMP}.${B}@e2e.local`),
    anon: novo()
  }
  const { data: obras, error } = await c.admA
    .from('obras')
    .select('id, codigo')
    .eq('codigo', `E2E-${STAMP}`)
  if (error) throw error
  const plano = process.env.FASE_OBRA ?? obras[0]?.id
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase11({ c, obras: { plano }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
