// Linhas do indireto calculadas pelo efetivo do mês (migração 0131) no banco: o efetivo do Lote 14 (458,066667
// pessoas × mês nas linhas de pessoas) faz a alimentação fechar R$ 590.903,31 (café 100%, almoço 100%, jantar 80%,
// 26 dias, mais supermercado e integração); alojamento 1 a cada 10, para cima e com mínimo; a quantidade digitada
// na linha calculada é ignorada; mudou o efetivo, as linhas calculadas ficam até "atualizar" (com a versão da
// grade); "não come na obra" tira da refeição e não do alojamento; parâmetro inválido é recusado; voltar a digitar
// mantém as quantidades; e quem não edita o orçamento da obra não lê, não atualiza nem marca.
//
// O e2e-local.mjs chama provarFase10 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> [FASE_OBRA=<id>] \
//   node scripts/comercial/fase10-banco.mjs
// Cria um item de indireto (e, se a obra não tiver plano em edição, um plano temporário) e apaga tudo no fim.
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

/** Efetivo do Lote 14 por mês (média de pessoas): soma 458,066667 pessoas × mês. */
export const PESSOAS_LOTE14 = [20, 30, 38, 42, 45, 45, 45, 45, 44, 40, 35, 29.066667]

const seis = (v) => Math.round(v * 1e6) / 1e6
const qtdRefeicao = (comem, dias, pct) => seis((comem * dias * pct) / 100)
const qtdPorUnidade = (todos, porUnidade, pct, minimo) =>
  todos <= 0 ? 0 : Math.max(Math.ceil(seis((todos * pct) / 100 / porUnidade)), minimo)

/** Subtotal de linhas: Σ quantidade × preço de todos os meses, arredondado no fim (a regra da tela). */
function subtotal(linhas) {
  let s = 0
  for (const l of linhas)
    for (const q of Object.values(l.qtd ?? {})) s += Number(q) * (l.preco ?? 0)
  return Math.round((s + Number.EPSILON) * 100) / 100
}

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB'|'anon', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string }} ctx.obras  livre: obra cujo orçamento pode ser editado (com plano em edição, ou ele é criado)
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase10({ c, obras, check }) {
  const { admA, eng, cli, admB, anon } = c
  const obra = obras.livre
  const sufixo = randomUUID().slice(0, 6)

  // a trava do orçamento pede um plano em edição; sem ele, um temporário (apagado no fim)
  let planoTemp = null
  const { data: planos } = await admA
    .from('planejamento')
    .select('id, is_baseline')
    .eq('obra_id', obra)
  if (!(planos ?? []).some((p) => !p.is_baseline)) {
    const { data: p, error } = await admA
      .from('planejamento')
      .insert({
        obra_id: obra,
        nome: `Plano temporário F10-${sufixo}`,
        data_referencia_inicio: '2027-04-01'
      })
      .select('id')
      .single()
    check('0131: plano temporário em edição', !error && !!p, error?.message)
    if (!p) return
    planoTemp = p.id
  }

  const { data: item, error: errItem } = await admA
    .from('indireto_item')
    .insert({
      obra_id: obra,
      codigo: `F10-${sufixo}`,
      descricao: 'Administração local pelo efetivo (teste 0131)',
      tipo: 'admin_local',
      valor_total: 0,
      distribuicao_perc: 1,
      modo: 'analitico',
      meses: 12
    })
    .select('id, grade_rev')
    .single()
  check('0131: cria o item de indireto mês a mês', !errItem && !!item, errItem?.message)
  if (!item) {
    if (planoTemp) await admA.from('planejamento').delete().eq('id', planoTemp)
    return
  }
  const ler = async () => {
    const [{ data: it }, { data: j }] = await Promise.all([
      admA.from('indireto_item').select('grade_rev, valor_total').eq('id', item.id).single(),
      admA.rpc('indireto_analitico_json', { _indireto_id: item.id })
    ])
    const porId = new Map((j?.insumos ?? []).map((l) => [l.insumo_id, l]))
    return { rev: Number(it?.grade_rev), total: Number(it?.valor_total), json: j, porId }
  }
  const efetivo = async () => {
    const { data, error } = await admA.rpc('indireto_efetivo_json', { _indireto_id: item.id })
    if (error) throw error
    return data
  }
  const salvar = (cl, dados) =>
    cl.rpc('indireto_grade_salvar', { _indireto_id: item.id, _dados: dados })
  const aplicar = (cl, rev) =>
    cl.rpc('indireto_efetivo_aplicar', { _indireto_id: item.id, _rev: rev ?? null })
  const marcar = (cl, dados) => cl.rpc('indireto_efetivo_marcar', { _obra_id: obra, _dados: dados })

  let recursoMarcado = null
  try {
    // efetivo de antes: a obra de teste não tem pessoas (sem diretos calculados e sem outras linhas de pessoas)
    const ef0 = await efetivo()
    const base = Object.values(ef0.meses ?? {}).reduce((s, m) => s + Number(m.todos), 0)
    check(
      '0131: o efetivo da obra de teste começa vazio (o teste do Lote 14 depende disso)',
      base === 0 && ef0.tem_regras === false && ef0.usado === null,
      JSON.stringify(ef0.meses)
    )

    const g = { mo: randomUUID(), alim: randomUUID(), alug: randomUUID() }
    const l = {
      equipe: randomUUID(),
      cafe: randomUUID(),
      almoco: randomUUID(),
      jantar: randomUUID(),
      mercado: randomUUID(),
      integracao: randomUUID(),
      aloj: randomUUID()
    }
    const pessoas = Object.fromEntries(PESSOAS_LOTE14.map((v, i) => [String(i + 1), v]))
    const refeicao = (id, descricao, preco, percentual) => ({
      insumo_id: id,
      descricao,
      unidade: 'refeição',
      preco,
      grupo_id: g.alim,
      regra: 'refeicao',
      regra_param: { dias_mes: 26, percentual },
      // a quantidade da linha calculada é ignorada
      qtd: { 1: 999 }
    })
    const r1 = await salvar(admA, {
      rev: Number(item.grade_rev),
      modo: 'mesclar',
      grupos: [
        { id: g.mo, parent_id: null, nome: 'Mão de obra indireta', ordem: 0 },
        { id: g.alim, parent_id: null, nome: 'Alimentação', ordem: 1 },
        { id: g.alug, parent_id: null, nome: 'Aluguéis', ordem: 2 }
      ],
      insumos: [
        {
          insumo_id: l.equipe,
          descricao: 'Equipe do Lote 14 (pessoas)',
          unidade: 'mês',
          preco: 1,
          grupo_id: g.mo,
          conta_efetivo: true,
          qtd: pessoas
        },
        refeicao(l.cafe, 'Café da manhã', 8, 100),
        refeicao(l.almoco, 'Almoço', 22, 100),
        refeicao(l.jantar, 'Jantar', 22, 80),
        {
          insumo_id: l.mercado,
          descricao: 'Supermercado',
          unidade: 'vb',
          preco: 12000,
          grupo_id: g.alim,
          qtd: { 1: 1 }
        },
        {
          insumo_id: l.integracao,
          descricao: 'Integração',
          unidade: 'vb',
          preco: 12000,
          grupo_id: g.alim,
          qtd: { 1: 1 }
        },
        {
          insumo_id: l.aloj,
          descricao: 'Alojamento',
          unidade: 'mês',
          preco: 12000,
          grupo_id: g.alug,
          regra: 'por_unidade',
          regra_param: { pessoas_por_unidade: 10, minimo: 1 }
        }
      ]
    })
    const s1 = await ler()
    const ef1 = await efetivo()
    const q = (id, k) => Number(s1.porId.get(id)?.qtd?.[String(k)] ?? 0)
    const meses = PESSOAS_LOTE14.map((_, i) => i + 1)
    const refeicoesOk = meses.every(
      (k) =>
        Math.abs(q(l.cafe, k) - qtdRefeicao(PESSOAS_LOTE14[k - 1], 26, 100)) < 1e-9 &&
        Math.abs(q(l.almoco, k) - qtdRefeicao(PESSOAS_LOTE14[k - 1], 26, 100)) < 1e-9 &&
        Math.abs(q(l.jantar, k) - qtdRefeicao(PESSOAS_LOTE14[k - 1], 26, 80)) < 1e-9
    )
    const alimentacao = subtotal(
      [l.cafe, l.almoco, l.jantar, l.mercado, l.integracao].map((id) => s1.porId.get(id))
    )
    check(
      '0131: com o efetivo do Lote 14 a alimentação fecha R$ 590.903,31 (café e almoço 100%, jantar 80%, 26 dias; a quantidade digitada é ignorada)',
      !r1.error && r1.data?.ok === true && refeicoesOk && alimentacao === 590903.31,
      r1.error?.message ?? `alimentação ${alimentacao}`
    )
    const alojEsperado = PESSOAS_LOTE14.map((p) => qtdPorUnidade(p, 10, 100, 1))
    check(
      '0131: alojamento 1 a cada 10 pessoas, para cima (45 → 5, 29,07 → 3), com o mínimo',
      meses.every((k) => q(l.aloj, k) === alojEsperado[k - 1]) &&
        alojEsperado.join(',') === '2,3,4,5,5,5,5,5,5,4,4,3',
      meses.map((k) => q(l.aloj, k)).join(',')
    )
    check(
      '0131: a primeira linha calculada guarda o efetivo usado; o efetivo do mês soma as linhas de pessoas',
      ef1.tem_regras === true &&
        ef1.mudou === false &&
        Number(ef1.meses['5'].indiretos) === 45 &&
        Number(ef1.meses['12'].todos) === 29.066667 &&
        Number(ef1.usado?.meses?.['12']?.comem) === 29.066667 &&
        ef1.linhas.some((x) => x.insumo_id === l.equipe && x.no_efetivo === true),
      JSON.stringify({ mudou: ef1.mudou, m5: ef1.meses['5'], usado: ef1.usado?.meses?.['12'] })
    )
    check(
      '0131: a grade devolve a regra e os parâmetros completos da linha',
      s1.porId.get(l.jantar)?.regra === 'refeicao' &&
        Number(s1.porId.get(l.jantar)?.regra_param?.percentual) === 80 &&
        Number(s1.porId.get(l.aloj)?.regra_param?.pessoas_por_unidade) === 10 &&
        Number(s1.porId.get(l.aloj)?.regra_param?.percentual) === 100 &&
        s1.porId.get(l.equipe)?.conta_efetivo === true,
      JSON.stringify(s1.porId.get(l.aloj)?.regra_param)
    )

    // o efetivo muda (mês 12 com 30 pessoas): as linhas calculadas ficam até atualizar
    const r2 = await salvar(admA, {
      rev: s1.rev,
      modo: 'mesclar',
      insumos: [{ insumo_id: l.equipe, qtd: { 12: 30 } }]
    })
    const s2 = await ler()
    const ef2 = await efetivo()
    const velho = await aplicar(admA, s1.rev)
    const at = await aplicar(admA, s2.rev)
    const s3 = await ler()
    const ef3 = await efetivo()
    check(
      '0131: mudou o efetivo, as linhas calculadas ficam e o aviso aparece; atualizar com a versão antiga não grava; com a atual refaz',
      !r2.error &&
        ef2.mudou === true &&
        Number(s2.porId.get(l.almoco)?.qtd?.['12']) === 755.733342 &&
        velho.data?.ok === false &&
        velho.data?.motivo === 'desatualizado' &&
        at.data?.ok === true &&
        Number(s3.porId.get(l.almoco)?.qtd?.['12']) === 780 &&
        Number(s3.porId.get(l.jantar)?.qtd?.['12']) === 624 &&
        ef3.mudou === false &&
        s3.total > s2.total,
      JSON.stringify({ r2: r2.error?.message, velho: velho.data, at: at.data ?? at.error?.message })
    )

    // a equipe não come na obra: sai da refeição, não do alojamento
    const mk = await marcar(admA, { linhas: [{ insumo_id: l.equipe, come_na_obra: false }] })
    const ef4 = await efetivo()
    const at2 = await aplicar(admA, s3.rev)
    const s4 = await ler()
    check(
      '0131: "não come na obra" tira a linha da refeição e não do alojamento',
      mk.data?.ok === true &&
        ef4.mudou === true &&
        Number(ef4.meses['5'].comem) === 0 &&
        Number(ef4.meses['5'].todos) === 45 &&
        at2.data?.ok === true &&
        Object.keys(s4.porId.get(l.almoco)?.qtd ?? {}).length === 0 &&
        Number(s4.porId.get(l.aloj)?.qtd?.['5']) === 5,
      JSON.stringify({ mk: mk.data ?? mk.error?.message, at2: at2.data ?? at2.error?.message })
    )

    // função direta (recurso de mão de obra da obra) que não come na obra; recurso de fora é recusado
    const { data: recMo } = await admA
      .from('recurso')
      .select('id, come_na_obra')
      .eq('obra_id', obra)
      .eq('grupo', 'MO')
      .limit(1)
    const rec = recMo?.[0]
    if (rec) {
      recursoMarcado = rec
      const mr = await marcar(admA, { recursos: [{ id: rec.id, come_na_obra: false }] })
      const { data: depois } = await admA
        .from('recurso')
        .select('come_na_obra')
        .eq('id', rec.id)
        .single()
      const fora = await marcar(admA, { recursos: [{ id: randomUUID(), come_na_obra: false }] })
      check(
        '0131: a função direta é marcada no recurso da obra; recurso de fora é recusado',
        mr.data?.ok === true && depois?.come_na_obra === false && !!fora.error,
        JSON.stringify({ mr: mr.data ?? mr.error?.message, fora: fora.error?.message })
      )
    }

    // parâmetro inválido e voltar a digitar
    const ruim = await salvar(admA, {
      rev: s4.rev,
      modo: 'mesclar',
      insumos: [{ insumo_id: l.cafe, regra: 'refeicao', regra_param: { dias_mes: 40 } }]
    })
    const s5 = await ler()
    const volta = await salvar(admA, {
      rev: s5.rev,
      modo: 'mesclar',
      insumos: [{ insumo_id: l.aloj, regra: null }]
    })
    const s6 = await ler()
    const digita = await salvar(admA, {
      rev: s6.rev,
      modo: 'mesclar',
      insumos: [{ insumo_id: l.aloj, qtd: { 1: 7 } }]
    })
    const s7 = await ler()
    check(
      '0131: parâmetro fora do limite é recusado; voltar a digitar mantém as quantidades e aceita digitar',
      !!ruim.error &&
        /dias por m[eê]s/i.test(ruim.error.message) &&
        s5.rev === s4.rev &&
        !volta.error &&
        s6.porId.get(l.aloj)?.regra === null &&
        Number(s6.porId.get(l.aloj)?.qtd?.['5']) === 5 &&
        !digita.error &&
        Number(s7.porId.get(l.aloj)?.qtd?.['1']) === 7,
      JSON.stringify({ ruim: ruim.error?.message, volta: volta.error?.message })
    )

    // quem não edita o orçamento da obra
    const recusas = {}
    for (const [k, cl] of Object.entries({ cli, admB, anon })) {
      if (!cl) continue
      const [lj, ap, mk2] = await Promise.all([
        cl.rpc('indireto_efetivo_json', { _indireto_id: item.id }),
        aplicar(cl, s7.rev),
        marcar(cl, { linhas: [{ insumo_id: l.equipe, come_na_obra: true }] })
      ])
      recusas[k] = {
        le: lj.error ? 'erro' : lj.data == null ? 'nada' : 'leu',
        aplica: ap.error ? 'erro' : 'aplicou',
        marca: mk2.error ? 'erro' : 'marcou'
      }
    }
    const engLe = eng ? await eng.rpc('indireto_efetivo_json', { _indireto_id: item.id }) : null
    const engInterna = eng
      ? await eng.rpc('fn_indireto_aplicar_regras', { _indireto_id: item.id, _meses: 12 })
      : null
    check(
      '0131: cliente, outra empresa e sem login não leem o efetivo, não atualizam nem marcam; o engenheiro lê e não chama a função interna',
      Object.values(recusas).every(
        (r) => r.le !== 'leu' && r.aplica === 'erro' && r.marca === 'erro'
      ) &&
        (!eng || (!engLe.error && Array.isArray(engLe.data?.linhas) && !!engInterna.error)),
      JSON.stringify({ recusas, eng: engLe?.error?.message, interna: engInterna?.error?.code })
    )
  } finally {
    if (recursoMarcado)
      await admA
        .from('recurso')
        .update({ come_na_obra: recursoMarcado.come_na_obra })
        .eq('id', recursoMarcado.id)
    await admA.from('indireto_item').delete().eq('id', item.id)
    if (planoTemp) await admA.from('planejamento').delete().eq('id', planoTemp)
    const { data: fim } = await admA.from('indireto_item').select('id').eq('id', item.id)
    check('0131: o item de teste foi apagado', (fim ?? []).length === 0)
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
    .in('codigo', [`CP-${STAMP}`, `E2E-${STAMP}`])
  if (error) throw error
  const livre =
    process.env.FASE_OBRA ??
    obras.find((o) => o.codigo.startsWith('CP-'))?.id ??
    obras.find((o) => o.codigo.startsWith('E2E-'))?.id
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase10({ c, obras: { livre }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
