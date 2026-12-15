// Fase 5 das demandas comerciais (migração 0120) no banco: trocar o serviço de uma tarefa do plano em edição (mesma
// unidade, outra unidade pedindo a quantidade, limite do orçamento, o que não troca e quem pode), o % a medir e o
// fator de chuva por serviço (faixa do %, efeito na receita da tarefa) e a linha de base que guarda o % e o fator da
// época e avisa quando mudam.
//
// O e2e-local.mjs chama provarFase5 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase5-banco.mjs
// Grava só nas obras de teste e desfaz o que cria (plano, serviço temporário e parâmetros).
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string, travada: string }} ctx.obras  livre: planilha editável com 2 serviços em m³;
 *   travada: obra com linha de base
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase5({ c, obras, check }) {
  const { admA, cli, admB } = c
  const hoje = new Date().toISOString().slice(0, 10)
  const um = async (p) => {
    const { data, error } = await p
    if (error) throw new Error(error.message)
    return data
  }
  const troca = (cl, tarefa, item, quantidade) =>
    cl.rpc('planejamento_tarefa_trocar_servico', {
      _tarefa_id: tarefa,
      _item_id: item,
      ...(quantidade != null ? { _quantidade: quantidade } : {})
    })

  const itens = await um(
    admA
      .from('item_orcamentario')
      .select('id, codigo, tipo, servico_id, unidade_referencia, quantidade_referencia, venda_total_calc, indireto_id')
      .eq('obra_id', obras.livre)
      .order('codigo')
  )
  const servicos = itens.filter((i) => i.tipo === 'servico_grupo' && i.servico_id && !i.indireto_id)
  const [s1, s2] = servicos
  const etapa = itens.find((i) => i.tipo === 'etapa')
  if (!s1 || !s2 || s1.unidade_referencia !== s2.unidade_referencia) {
    check('a obra livre tem dois serviços com composição na mesma unidade', false, servicos.map((s) => s.codigo).join(' '))
    return
  }

  let planoCriado = null
  let tarefa = null
  let temp = null
  const paramAntes = await um(
    admA.from('servico_parametro').select('item_orcamentario_id, medicao_perc, sofre_fator_mes').eq('item_orcamentario_id', s1.id)
  )
  let paramLbCriado = null
  try {
    // ── plano em edição na obra livre (usa o que houver ou cria um só para o teste) ──
    const planos = await um(admA.from('planejamento').select('id, is_baseline').eq('obra_id', obras.livre))
    let plano = planos.find((p) => !p.is_baseline)?.id
    if (!plano) {
      const novo = await um(
        admA
          .from('planejamento')
          .insert({ obra_id: obras.livre, nome: 'Trocar serviço (teste)', data_referencia_inicio: hoje })
          .select('id')
      )
      plano = planoCriado = novo[0].id
    }
    const criada = await admA.rpc('planejamento_tarefa_criar', {
      _planejamento_id: plano,
      _campos: { item_orcamentario_id: s1.id, quantidade: 100, nome_custom: 'Troca (teste)' }
    })
    tarefa = typeof criada.data === 'string' ? criada.data : null
    check('cria a tarefa do teste no plano em edição', !!tarefa, criada.error?.message)
    if (!tarefa) return
    const lerTarefa = async () =>
      (await um(admA.from('planejamento_tarefa').select('item_orcamentario_id, quantidade_alocada').eq('id', tarefa)))[0]

    // ── mesma unidade: troca direta, a quantidade fica ──
    const t1 = await troca(admA, tarefa, s2.id)
    const r1 = await lerTarefa()
    check(
      'troca para outro serviço da mesma unidade; a quantidade fica',
      !t1.error && r1.item_orcamentario_id === s2.id && Number(r1.quantidade_alocada) === 100,
      t1.error?.message ?? JSON.stringify(r1)
    )

    // ── outra unidade: pede a quantidade ──
    const ins = await admA
      .from('item_orcamentario')
      .insert({
        obra_id: obras.livre,
        tipo: 'servico_grupo',
        codigo: `S9${Date.now() % 1000000}`,
        descricao: 'Serviço em m² (teste)',
        servico_id: s1.servico_id,
        unidade_referencia: 'm²',
        qtd_ref_modo: 'manual',
        quantidade_referencia: 500
      })
      .select('id')
    temp = ins.data?.[0]?.id ?? null
    check('cria um serviço temporário em outra unidade', !!temp, ins.error?.message)
    if (temp) {
      const semQtd = await troca(admA, tarefa, temp)
      check(
        'outra unidade sem quantidade é recusada',
        !!semQtd.error && /outra unidade/.test(semQtd.error.message),
        semQtd.error?.message ?? 'aceitou'
      )
      const comQtd = await troca(admA, tarefa, temp, 50)
      const r2 = await lerTarefa()
      check(
        'outra unidade com a quantidade informada troca e grava a quantidade nova',
        !comQtd.error && r2.item_orcamentario_id === temp && Number(r2.quantidade_alocada) === 50,
        comQtd.error?.message ?? JSON.stringify(r2)
      )
    }

    // ── limite do orçamento ──
    const acima = await troca(admA, tarefa, s1.id, Number(s1.quantidade_referencia) * 2)
    check(
      'quantidade acima do serviço no orçamento é recusada',
      !!acima.error && /acima do serviço/.test(acima.error.message),
      acima.error?.message ?? 'aceitou'
    )
    const volta = await troca(admA, tarefa, s1.id, 100)
    const r3 = await lerTarefa()
    check(
      'volta ao serviço original com 100',
      !volta.error && r3.item_orcamentario_id === s1.id && Number(r3.quantidade_alocada) === 100,
      volta.error?.message ?? JSON.stringify(r3)
    )

    // ── o que não troca ──
    if (etapa) {
      const grupo = await troca(admA, tarefa, etapa.id)
      check(
        'etapa da planilha não serve de serviço',
        !!grupo.error && /serviço da planilha/.test(grupo.error.message),
        grupo.error?.message ?? 'aceitou'
      )
    }
    const negCli = await troca(cli, tarefa, s2.id)
    check('cliente não troca o serviço', !!negCli.error, negCli.error?.message?.slice(0, 70))
    const negB = await troca(admB, tarefa, s2.id)
    check('outra empresa não troca o serviço', !!negB.error, negB.error?.message?.slice(0, 70))
    check('a tarefa continua no serviço original', (await lerTarefa()).item_orcamentario_id === s1.id)

    // ── % a medir e fator de chuva por serviço ──
    const fora = await admA.from('servico_parametro').upsert({ item_orcamentario_id: s1.id, obra_id: obras.livre, medicao_perc: 150 })
    check('% a medir acima de 100 é recusado', !!fora.error, fora.error?.message?.slice(0, 70) ?? 'aceitou')
    const grava = await admA
      .from('servico_parametro')
      .upsert({ item_orcamentario_id: s1.id, obra_id: obras.livre, medicao_perc: 80, sofre_fator_mes: false })
      .select('medicao_perc, sofre_fator_mes')
    check(
      'grava o % a medir e o fator de chuva do serviço',
      !grava.error && Number(grava.data?.[0]?.medicao_perc) === 80 && grava.data?.[0]?.sofre_fator_mes === false,
      grava.error?.message
    )
    const negParam = await cli
      .from('servico_parametro')
      .update({ medicao_perc: 10 })
      .eq('item_orcamentario_id', s1.id)
      .select('medicao_perc')
    check('cliente não muda o % a medir', !!negParam.error || (negParam.data ?? []).length === 0)
    const [v] = await um(
      admA
        .from('vw_planejamento_tarefa_completa')
        .select('medicao_perc, sofre_fator_mes, receita_total_calc')
        .eq('id', tarefa)
    )
    const esperado = (Number(s1.venda_total_calc) / Number(s1.quantidade_referencia)) * 100 * 0.8
    check(
      'plano em edição: a receita da tarefa sai × o % a medir e o serviço fica fora do fator',
      Number(v?.medicao_perc) === 80 &&
        v?.sofre_fator_mes === false &&
        Math.abs(Number(v?.receita_total_calc) - esperado) < 0.011,
      `${JSON.stringify(v)} esperado ${esperado}`
    )

    // ── linha de base: guarda o % e o fator da época e avisa a mudança ──
    const lbs = await um(
      admA.from('planejamento').select('id').eq('obra_id', obras.travada).eq('is_baseline', true).order('created_at')
    )
    let lbTarefa = null
    let lbId = null
    for (const p of lbs) {
      const ts = await um(
        admA
          .from('planejamento_tarefa')
          .select('id, item_orcamentario_id')
          .eq('planejamento_id', p.id)
          .eq('tipo_no', 'tarefa')
          .not('item_orcamentario_id', 'is', null)
          .limit(1)
      )
      if (ts[0]) {
        lbTarefa = ts[0]
        lbId = p.id
        break
      }
    }
    if (!lbTarefa) {
      check('a obra travada tem linha de base com tarefa de serviço', false)
    } else {
      const negLb = await troca(admA, lbTarefa.id, lbTarefa.item_orcamentario_id, 1)
      check('tarefa da linha de base não troca de serviço', !!negLb.error, negLb.error?.message?.slice(0, 70) ?? 'aceitou')

      const [ja] = await um(
        admA
          .from('servico_parametro')
          .select('item_orcamentario_id, medicao_perc, sofre_fator_mes')
          .eq('item_orcamentario_id', lbTarefa.item_orcamentario_id)
      ).then((r) => [r[0] ?? null])
      const lbParam = await admA
        .from('servico_parametro')
        .upsert({
          item_orcamentario_id: lbTarefa.item_orcamentario_id,
          obra_id: obras.travada,
          medicao_perc: 90,
          sofre_fator_mes: false
        })
        .select('item_orcamentario_id')
      paramLbCriado = { item: lbTarefa.item_orcamentario_id, antes: ja }
      check('muda o % e o fator do serviço da linha de base', !lbParam.error, lbParam.error?.message)
      const [vLb] = await um(
        admA.from('vw_planejamento_tarefa_completa').select('medicao_perc, sofre_fator_mes').eq('id', lbTarefa.id)
      )
      check(
        'a linha de base continua com o % e o fator da época',
        Number(vLb?.medicao_perc) === 100 && vLb?.sofre_fator_mes === true,
        JSON.stringify(vLb)
      )
      const diff = await admA.rpc('lb_premissas_diff', { _planejamento_id: lbId })
      const item = (diff.data?.itens ?? []).find((x) => x.item_orcamentario_id === lbTarefa.item_orcamentario_id)
      check(
        'o aviso da linha de base mostra o % a medir e o fator que mudaram',
        !diff.error &&
          diff.data?.mudou === true &&
          JSON.stringify(item?.medicao?.map(Number)) === '[100,90]' &&
          JSON.stringify(item?.fator) === '[true,false]',
        diff.error?.message ?? JSON.stringify(item)
      )
      const negDiff = await admB.rpc('lb_premissas_diff', { _planejamento_id: lbId })
      check('outra empresa não lê o aviso da linha de base', !!negDiff.error, negDiff.error?.message?.slice(0, 70) ?? 'leu')
    }
  } finally {
    if (paramLbCriado) {
      if (paramLbCriado.antes)
        await admA
          .from('servico_parametro')
          .update({ medicao_perc: paramLbCriado.antes.medicao_perc, sofre_fator_mes: paramLbCriado.antes.sofre_fator_mes })
          .eq('item_orcamentario_id', paramLbCriado.item)
      else await admA.from('servico_parametro').delete().eq('item_orcamentario_id', paramLbCriado.item)
    }
    if (paramAntes[0])
      await admA
        .from('servico_parametro')
        .update({ medicao_perc: paramAntes[0].medicao_perc, sofre_fator_mes: paramAntes[0].sofre_fator_mes })
        .eq('item_orcamentario_id', s1.id)
    else await admA.from('servico_parametro').delete().eq('item_orcamentario_id', s1.id)
    if (tarefa) await admA.from('planejamento_tarefa').delete().eq('id', tarefa)
    if (planoCriado) await admA.from('planejamento').delete().eq('id', planoCriado)
    if (temp) await admA.from('item_orcamentario').delete().eq('id', temp)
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
  await provarFase5({ c, obras: { livre: id('CP'), travada: id('E2E') }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
