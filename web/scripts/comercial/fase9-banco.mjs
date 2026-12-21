// Indireto por grupos (migração 0130) no banco: a composição mês a mês com grupos e subgrupos (um nível), linha
// avulsa (descrição, unidade e preço próprios), o mesmo recurso em dois grupos, quantidade com 6 casas, a versão da
// grade, a remoção de grupo (com as linhas), "substituir" que mantém o grupo achado pelo nome, a volta a valor
// fechado que apaga os grupos, e quem não edita o orçamento da obra recusado (nem lê os grupos).
//
// O e2e-local.mjs chama provarFase9 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase9-banco.mjs
// Cria um item de indireto na obra livre e o apaga no fim.
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

/** Custo do item pela regra do banco: cada mês = round(Σ quantidade × preço, 2); total = soma dos meses. */
function totalPelaRegra(linhas, meses) {
  let total = 0
  for (let m = 1; m <= meses; m++) {
    let mes = 0
    for (const l of linhas) mes += (l.qtd[String(m)] ?? 0) * (l.preco ?? 0)
    total += Math.round((mes + Number.EPSILON) * 100) / 100
  }
  return Math.round(total * 100) / 100
}

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string }} ctx.obras  livre: orçamento sem trava
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase9({ c, obras, check }) {
  const { admA, cli, admB } = c
  const obra = obras.livre
  const sufixo = randomUUID().slice(0, 6)
  const { data: item, error: errItem } = await admA
    .from('indireto_item')
    .insert({
      obra_id: obra,
      codigo: `F9-${sufixo}`,
      descricao: 'Administração local por grupos (teste 0130)',
      tipo: 'admin_local',
      valor_total: 0,
      distribuicao_perc: 1,
      modo: 'analitico',
      meses: 12
    })
    .select('id, grade_rev')
    .single()
  check('0130: cria o item de indireto mês a mês', !errItem && !!item, errItem?.message)
  if (!item) return
  const ler = async () => {
    const [{ data: it }, { data: j }] = await Promise.all([
      admA.from('indireto_item').select('grade_rev, valor_total, modo').eq('id', item.id).single(),
      admA.rpc('indireto_analitico_json', { _indireto_id: item.id })
    ])
    return { rev: Number(it?.grade_rev), total: Number(it?.valor_total), modo: it?.modo, json: j }
  }
  const salvar = (cl, dados) =>
    cl.rpc('indireto_grade_salvar', { _indireto_id: item.id, _dados: dados })
  const codRec = `F9-ENG-${sufixo}`
  try {
    // grupos: Mão de obra indireta › Topografia, Alimentação; linhas: o mesmo recurso em dois grupos e avulsas
    const g = { mo: randomUUID(), topo: randomUUID(), alim: randomUUID() }
    const l = {
      eng: randomUUID(),
      engTopo: randomUUID(),
      almoco: randomUUID(),
      jantar: randomUUID(),
      seguro: randomUUID()
    }
    const meses12 = (v) =>
      Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), v]))
    const almoco = 992.477778 // 458,066667 pessoas-mês × 26 dias ÷ 12 meses
    const jantar = 793.982222 // 80% do almoço
    const r1 = await salvar(admA, {
      rev: Number(item.grade_rev),
      modo: 'mesclar',
      criar_recursos: true,
      grupos: [
        { id: g.mo, parent_id: null, nome: 'Mão de obra indireta', ordem: 0 },
        { id: g.topo, parent_id: g.mo, nome: 'Topografia', ordem: 0 },
        { id: g.alim, parent_id: null, nome: 'Alimentação', ordem: 1 }
      ],
      insumos: [
        {
          insumo_id: l.eng,
          recurso: {
            grupo: 'MO',
            codigo: codRec,
            nome: 'Engenheiro F9',
            unidade: 'mês',
            preco: 20000
          },
          grupo_id: g.mo,
          qtd: meses12(1)
        },
        {
          insumo_id: l.engTopo,
          recurso: { codigo: codRec },
          grupo_id: g.topo,
          qtd: { 1: 0.5, 2: 0.5 }
        },
        {
          insumo_id: l.almoco,
          descricao: 'Alimentação - Almoço',
          unidade: 'und',
          preco: 22,
          grupo_id: g.alim,
          qtd: meses12(almoco)
        },
        {
          insumo_id: l.jantar,
          descricao: 'Alimentação - Jantar',
          unidade: 'und',
          preco: 22,
          grupo_id: g.alim,
          qtd: meses12(jantar)
        },
        {
          insumo_id: l.seguro,
          descricao: 'Seguro da obra',
          unidade: 'vb',
          preco: 5000,
          grupo_id: null,
          qtd: { 1: 1 }
        }
      ]
    })
    check(
      '0130: grava grupos, subgrupo, linhas avulsas e o mesmo recurso em dois grupos',
      !r1.error && r1.data?.ok === true && r1.data.recursos_criados === 1,
      r1.error?.message ?? JSON.stringify(r1.data)
    )
    let e = await ler()
    const linhas = e.json?.insumos ?? []
    const porId = new Map(linhas.map((x) => [x.insumo_id, x]))
    check(
      '0130: a composição devolve os grupos (o subgrupo com o grupo de cima) e cada linha no seu grupo',
      (e.json?.grupos ?? []).length === 3 &&
        e.json.grupos.find((x) => x.id === g.topo)?.parent_id === g.mo &&
        porId.get(l.eng)?.grupo_id === g.mo &&
        porId.get(l.engTopo)?.grupo_id === g.topo &&
        porId.get(l.seguro)?.grupo_id === null,
      JSON.stringify(e.json?.grupos)
    )
    check(
      '0130: as duas linhas do mesmo recurso ficam no cadastro, ao preço vigente',
      porId.get(l.eng)?.recurso_id &&
        porId.get(l.eng).recurso_id === porId.get(l.engTopo)?.recurso_id &&
        Number(porId.get(l.engTopo).preco) === 20000 &&
        porId.get(l.engTopo).avulsa === false,
      JSON.stringify(porId.get(l.engTopo))
    )
    check(
      '0130: a linha avulsa leva descrição, unidade e preço próprios',
      porId.get(l.almoco)?.avulsa === true &&
        porId.get(l.almoco).recurso_id === null &&
        porId.get(l.almoco).nome === 'Alimentação - Almoço' &&
        porId.get(l.almoco).unidade === 'und' &&
        Number(porId.get(l.almoco).preco) === 22,
      JSON.stringify(porId.get(l.almoco))
    )
    check(
      '0130: a quantidade guarda 6 casas',
      Number(porId.get(l.almoco)?.qtd?.['1']) === almoco &&
        Number(porId.get(l.jantar)?.qtd?.['12']) === jantar,
      JSON.stringify(porId.get(l.almoco)?.qtd)
    )
    const esperado = totalPelaRegra(
      linhas.map((x) => ({
        preco: Number(x.preco),
        qtd: Object.fromEntries(Object.entries(x.qtd).map(([k, v]) => [k, Number(v)]))
      })),
      12
    )
    check(
      '0130: o total do item é a soma dos meses (cada mês em centavos)',
      Math.abs(e.total - esperado) < 0.005 && Math.abs(esperado - 736625.44) < 0.005,
      `${e.total} × ${esperado}`
    )

    // versão velha não grava
    const velho = await salvar(admA, {
      rev: Number(item.grade_rev),
      insumos: [{ insumo_id: l.seguro, qtd: { 2: 1 } }]
    })
    check(
      '0130: com a versão velha da grade nada é gravado',
      !velho.error && velho.data?.ok === false && velho.data.motivo === 'desatualizado',
      velho.error?.message ?? JSON.stringify(velho.data)
    )

    // regras da linha e do grupo
    const neto = await salvar(admA, {
      rev: e.rev,
      grupos: [{ id: randomUUID(), parent_id: g.topo, nome: 'Nível 3' }],
      insumos: []
    })
    check(
      '0130: subgrupo de subgrupo é recusado (um nível só)',
      !!neto.error,
      neto.data && 'gravou'
    )
    const semUnidade = await salvar(admA, {
      rev: e.rev,
      insumos: [{ insumo_id: randomUUID(), descricao: 'Água', preco: 2200, qtd: { 1: 1 } }]
    })
    check('0130: linha avulsa sem unidade é recusada', !!semUnidade.error)
    const misturada = await salvar(admA, {
      rev: e.rev,
      insumos: [
        {
          insumo_id: randomUUID(),
          recurso: { codigo: codRec },
          descricao: 'Engenheiro com outro preço',
          unidade: 'mês',
          preco: 1,
          qtd: { 1: 1 }
        }
      ]
    })
    check('0130: linha do cadastro não leva preço próprio', !!misturada.error)
    const repetidoSemId = await salvar(admA, {
      rev: e.rev,
      insumos: [{ recurso: { codigo: codRec }, qtd: { 3: 2 } }]
    })
    check(
      '0130: sem o id da linha, recurso que está em duas linhas é recusado',
      !!repetidoSemId.error
    )
    check(
      '0130: as recusas não mudaram a grade',
      (await ler()).rev === e.rev,
      String((await ler()).rev)
    )

    // direto na tabela, não
    const direto = await admA
      .from('indireto_grupo')
      .insert({ indireto_id: item.id, obra_id: obra, nome: 'Direto', ordem: 9 })
    check('0130: grupo direto na tabela é recusado (só pela função)', !!direto.error)

    // quem não edita o orçamento da obra
    for (const [cl, quem] of [
      [cli, 'cliente da obra'],
      [admB, 'adm de outra empresa']
    ]) {
      const tenta = await salvar(cl, {
        rev: e.rev,
        grupos: [{ id: randomUUID(), nome: 'Invasor' }],
        insumos: []
      })
      const leGrupos = await cl.from('indireto_grupo').select('id').eq('indireto_id', item.id)
      check(
        `0130: ${quem} não grava grupos nem lê os grupos`,
        !!tenta.error && (leGrupos.data ?? []).length === 0,
        `${tenta.error?.code ?? 'gravou'} / ${leGrupos.data?.length ?? leGrupos.error?.code}`
      )
    }

    // mover a linha para fora do grupo e remover o grupo na mesma chamada: a linha movida fica
    const mover = await salvar(admA, {
      rev: e.rev,
      grupos: [{ id: g.topo, remover: true }],
      insumos: [{ insumo_id: l.engTopo, grupo_id: null }]
    })
    e = await ler()
    const restantes = new Map((e.json?.insumos ?? []).map((x) => [x.insumo_id, x]))
    check(
      '0130: remover o grupo leva só as linhas que ficaram nele (a movida na mesma chamada fica)',
      !mover.error &&
        mover.data?.ok === true &&
        (e.json?.grupos ?? []).every((x) => x.id !== g.topo) &&
        restantes.get(l.engTopo)?.grupo_id === null,
      mover.error?.message ?? JSON.stringify(e.json?.grupos)
    )

    // substituir com o grupo pelo nome: o grupo achado pelo nome não é apagado no fim
    const subst = await salvar(admA, {
      rev: e.rev,
      modo: 'substituir',
      grupos: [{ id: g.mo, parent_id: null, nome: 'Mão de obra indireta', ordem: 0 }],
      insumos: [
        {
          insumo_id: l.eng,
          recurso_id: restantes.get(l.eng)?.recurso_id,
          grupo_id: g.mo,
          qtd: meses12(1)
        },
        {
          insumo_id: l.almoco,
          descricao: 'Alimentação - Almoço',
          unidade: 'und',
          preco: 22,
          grupo: 'Alimentação',
          qtd: meses12(almoco)
        }
      ]
    })
    e = await ler()
    const nomes = (e.json?.grupos ?? []).map((x) => x.nome).sort()
    check(
      '0130: "substituir" deixa só o que foi enviado e mantém o grupo achado pelo nome',
      !subst.error &&
        subst.data?.ok === true &&
        (e.json?.insumos ?? []).length === 2 &&
        JSON.stringify(nomes) === JSON.stringify(['Alimentação', 'Mão de obra indireta']) &&
        (e.json?.insumos ?? []).find((x) => x.insumo_id === l.almoco)?.grupo_id === g.alim,
      subst.error?.message ?? JSON.stringify({ nomes, n: e.json?.insumos?.length })
    )

    // voltar a valor fechado apaga a composição e os grupos
    const valor = await admA.rpc('indireto_definir_modo', {
      _indireto_id: item.id,
      _modo: 'valor',
      _apagar_composicao: true
    })
    const { data: sobra } = await admA
      .from('indireto_grupo')
      .select('id')
      .eq('indireto_id', item.id)
    check(
      '0130: voltar a valor fechado apaga os grupos junto com as linhas',
      !valor.error && valor.data?.ok === true && (sobra ?? []).length === 0,
      valor.error?.message ?? JSON.stringify(valor.data)
    )
  } finally {
    await admA.from('indireto_item').delete().eq('id', item.id)
    await admA.from('recurso').delete().eq('obra_id', obra).eq('codigo', codRec)
    const { data: fim } = await admA.from('indireto_item').select('id').eq('id', item.id)
    check('0130: o item de teste foi apagado', (fim ?? []).length === 0)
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
  const livre = process.env.FASE_OBRA ?? obras.find((o) => o.codigo.startsWith('CP-'))?.id
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase9({ c, obras: { livre }, check })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
