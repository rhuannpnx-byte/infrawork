// Mês a mês no padrão do painel gerencial (migração 0134) no banco. orcamento_mes_a_mes devolve:
//   - a lista de classes gerenciais da empresa, na ordem;
//   - em cada serviço direto, a parte de cada classe no custo da composição, conferida aqui contra uma conta feita
//     pelas tabelas (cpu_item × fator do vínculo ÷ produção da CPU; a classe do recurso ou a padrão do grupo);
//   - a taxa vigente com os componentes, que somam as alíquotas.
// Definir a classe de um recurso (vale com o orçamento travado) muda a divisão e não muda o custo; outra empresa é
// recusada.
//
// O e2e-local.mjs chama provarFase14 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase14-banco.mjs
// Apaga a taxa provisória e devolve a classe dos recursos como estava.
import { pathToFileURL } from 'node:url'

const TOL = 1e-6

/**
 * @param {object} ctx
 * @param {Record<'admA'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ travada: string }} ctx.obras  obra com composição (o orçamento travado pela linha de base)
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase14({ c, obras, check }) {
  const { admA, admB } = c
  const obra = obras.travada
  const ler = async (cl = admA) => cl.rpc('orcamento_mes_a_mes', { _obra_id: obra })
  const { data: o } = await admA.from('obras').select('empresa_id').eq('id', obra).single()
  const empresa = o.empresa_id
  const classes =
    (
      await admA
        .from('recurso_classe')
        .select('id, nome, ordem, ativo, grupo_padrao')
        .eq('empresa_id', empresa)
        .order('ordem')
        .order('nome')
    ).data ?? []
  const padrao = Object.fromEntries(
    classes.filter((x) => x.grupo_padrao).map((x) => [x.grupo_padrao, x.id])
  )

  /** A parte de cada classe no custo da composição de cada item direto, pelas tabelas. */
  async function esperado() {
    const itens =
      (
        await admA
          .from('item_orcamentario')
          .select('id, servico_id, indireto_id')
          .eq('obra_id', obra)
          .eq('tipo', 'servico_grupo')
      ).data ?? []
    const servicos = [...new Set(itens.map((i) => i.servico_id).filter(Boolean))]
    const links =
      (
        await admA
          .from('servico_cpu_link')
          .select('servico_id, cpu_id, fator, operacao')
          .in('servico_id', servicos.length ? servicos : ['00000000-0000-0000-0000-000000000000'])
      ).data ?? []
    const cpus =
      (
        await admA
          .from('cpu')
          .select('id, servico_id, is_vigente, producao_diaria_qtde')
          .eq('obra_id', obra)
      ).data ?? []
    const cpuItens =
      (
        await admA
          .from('cpu_item')
          .select('cpu_id, grupo, recurso_id, custo_total_calc')
          .in(
            'cpu_id',
            cpus.length ? cpus.map((x) => x.id) : ['00000000-0000-0000-0000-000000000000']
          )
      ).data ?? []
    const recursos = Object.fromEntries(
      (
        (await admA.from('recurso').select('id, grupo, classe_id').eq('obra_id', obra)).data ?? []
      ).map((r) => [r.id, r])
    )
    const prod = (cpu) => Number(cpu?.producao_diaria_qtde) || 1
    const fator = (l) =>
      !l.fator || Number(l.fator) === 0
        ? 0
        : l.operacao === 'multiplicar'
          ? Number(l.fator)
          : 1 / Number(l.fator)
    const out = {}
    for (const it of itens) {
      if (it.indireto_id || !it.servico_id) continue
      let base = links
        .filter((l) => l.servico_id === it.servico_id)
        .map((l) => ({ cpu: cpus.find((x) => x.id === l.cpu_id), k: fator(l) }))
      if (!base.length)
        base = cpus
          .filter((x) => x.servico_id === it.servico_id && x.is_vigente)
          .map((cpu) => ({ cpu, k: 1 }))
      const soma = new Map()
      for (const { cpu, k } of base) {
        if (!cpu) continue
        for (const ci of cpuItens.filter((x) => x.cpu_id === cpu.id)) {
          const v = Number(ci.custo_total_calc ?? 0)
          if (!v) continue
          const r = recursos[ci.recurso_id]
          const grupo = r?.grupo ?? (ci.grupo === 'EQUIPAMENTO' ? 'MVE' : ci.grupo)
          const classe = r?.classe_id ?? padrao[grupo] ?? null
          soma.set(classe, (soma.get(classe) ?? 0) + (v * k) / prod(cpu))
        }
      }
      const tot = [...soma.values()].reduce((a, b) => a + b, 0)
      out[it.id] =
        tot > 0 ? Object.fromEntries([...soma].map(([k, v]) => [String(k), v / tot])) : null
    }
    return out
  }

  /** {classe: fração} de cada item direto, como a função devolve. */
  const partes = (dados) =>
    Object.fromEntries(
      (dados.servicos ?? [])
        .filter((s) => s.tipo === 'direto')
        .map((s) => [
          s.id,
          Array.isArray(s.classes)
            ? Object.fromEntries(s.classes.map((p) => [String(p.c), Number(p.f)]))
            : null
        ])
    )
  const iguais = (a, b) => {
    const ka = Object.keys(a ?? {})
    const kb = Object.keys(b ?? {})
    if (!a || !b) return a === b
    if (ka.length !== kb.length) return false
    return ka.every((k) => Math.abs((a[k] ?? NaN) - (b[k] ?? NaN)) < TOL)
  }

  let taxaId = null
  let recursoMudado = null
  try {
    // ── a lista de classes e a divisão do custo ──
    const r0 = await ler()
    const d0 = r0.data ?? {}
    check(
      '0134: a função devolve a lista de classes da empresa, na ordem',
      !r0.error &&
        Array.isArray(d0.lista_classes) &&
        d0.lista_classes.length === classes.length &&
        d0.lista_classes.every((x, i) => x.id === classes[i].id && x.nome === classes[i].nome),
      r0.error?.message ?? JSON.stringify((d0.lista_classes ?? []).slice(0, 3))
    )
    const conta = await esperado()
    const dela = partes(d0)
    const diretos = Object.keys(conta)
    const comComposicao = diretos.filter((k) => conta[k])
    check(
      '0134: a parte de cada classe no custo da composição bate com a conta pelas tabelas (fator ÷ produção)',
      comComposicao.length > 0 && diretos.every((k) => iguais(dela[k], conta[k])),
      JSON.stringify({ dela, conta })
    )
    check(
      '0134: as partes de cada serviço somam 1 e as classes são da empresa (ou nenhuma)',
      Object.values(dela)
        .filter(Boolean)
        .every(
          (p) =>
            Math.abs(Object.values(p).reduce((a, b) => a + b, 0) - 1) < TOL &&
            Object.keys(p).every((k) => k === 'null' || classes.some((x) => x.id === k))
        )
    )
    check('0134: sem taxa vigente, a taxa vem vazia', d0.taxa === null, JSON.stringify(d0.taxa))
    const rB = await ler(admB)
    check(
      '0134: outra empresa não lê o mês a mês',
      !!rB.error,
      JSON.stringify(rB.data)?.slice(0, 80)
    )

    // ── a taxa com os componentes ──
    const hoje = new Date().toISOString().slice(0, 10)
    const componentes = [
      { nome: 'Imposto sobre faturamento', perc: 0.0865, base: 'venda' },
      { nome: 'Taxa de ADM', perc: 0.04, base: 'custo' }
    ]
    const { data: t, error: et } = await admA
      .from('encargos_sociais_regime')
      .insert({
        obra_id: obra,
        nome: 'Taxa provisória (fase 14)',
        ativo: true,
        vigencia_inicio: hoje,
        componentes
      })
      .select('id')
      .single()
    taxaId = t?.id ?? null
    const d1 = (await ler()).data ?? {}
    check(
      '0134: a taxa vigente vem com os componentes, que somam as alíquotas',
      !et &&
        d1.taxa?.nome === 'Taxa provisória (fase 14)' &&
        Array.isArray(d1.taxa.componentes) &&
        d1.taxa.componentes.length === componentes.length &&
        componentes.every(
          (x, i) =>
            d1.taxa.componentes[i].nome === x.nome &&
            d1.taxa.componentes[i].base === x.base &&
            Math.abs(Number(d1.taxa.componentes[i].perc) - x.perc) < TOL
        ) &&
        Math.abs(Number(d1.aliquotas?.venda) - 0.0865) < TOL &&
        Math.abs(Number(d1.aliquotas?.custo) - 0.04) < TOL,
      et?.message ?? JSON.stringify({ taxa: d1.taxa, aliquotas: d1.aliquotas })
    )

    // ── a classe definida no recurso muda a divisão, não o custo ──
    const material = ((
      await admA
        .from('recurso')
        .select('id, nome, grupo, classe_id')
        .eq('obra_id', obra)
        .eq('grupo', 'MATERIAL')
        .is('classe_id', null)
    ).data ?? [])[0]
    const agregados = classes.find((x) => x.nome === 'Agregados')
    if (!material || !agregados) {
      check('0134: há material sem classe e a classe Agregados na obra de teste', false)
    } else {
      const rDef = await admA.rpc('recurso_definir_classe', {
        _obra_id: obra,
        _recurso_ids: [material.id],
        _classe_id: agregados.id
      })
      recursoMudado = material.id
      const d2 = (await ler()).data ?? {}
      const conta2 = await esperado()
      const custo = (d) =>
        Object.fromEntries((d.servicos ?? []).map((s) => [s.id, Number(s.custo)]))
      const c0 = custo(d1)
      const c2 = custo(d2)
      const dela2 = partes(d2)
      check(
        '0134: com a classe definida no material, a parte dele vai para Agregados e o custo não muda',
        !rDef.error &&
          Object.values(dela2).some((p) => p && (p[agregados.id] ?? 0) > 0) &&
          Object.keys(conta2).every((k) => iguais(dela2[k], conta2[k])) &&
          Object.keys(c0).every((k) => Math.abs(c0[k] - c2[k]) < 0.005),
        rDef.error?.message ?? JSON.stringify({ dela2, conta2 })
      )
    }
  } finally {
    if (recursoMudado) {
      const r = await admA.rpc('recurso_definir_classe', {
        _obra_id: obra,
        _recurso_ids: [recursoMudado],
        _classe_id: null
      })
      check('0134: a classe do recurso volta a ser a de antes', !r.error, r.error?.message)
    }
    if (taxaId) {
      const r = await admA.from('encargos_sociais_regime').delete().eq('id', taxaId)
      check('0134: a taxa provisória foi apagada', !r.error, r.error?.message)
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
    admB: await entrar(`adm.${STAMP}.${B}@e2e.local`)
  }
  const { data: obras, error } = await c.admA
    .from('obras')
    .select('id')
    .eq('codigo', `E2E-${STAMP}`)
    .single()
  if (error) throw error
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase14({ c, obras: { travada: obras.id }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
