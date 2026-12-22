// Classe gerencial dos recursos (migração 0133) no banco: a lista sugerida da empresa, salvar a lista (nome,
// ordem, classe nova, tirar a sem uso, desativar a em uso, trocar nomes entre duas), as recusas (quem não edita o
// orçamento, outra empresa, classe padrão do grupo, nome repetido), definir a classe em lote (também com o orçamento
// travado), a classe de outra empresa recusada, a importação pela coluna "Classe gerencial" e a cópia de composição
// levando a classe para a outra obra.
//
// O e2e-local.mjs chama provarFase13 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE_STAMP=<stamp> \
//   FASE_EMP_A=<4 primeiros do id da empresa> FASE_EMP_B=<4 da outra empresa> node scripts/comercial/fase13-banco.mjs
// Devolve a lista de classes e a classe dos recursos como estavam e apaga o que criou.
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ livre: string, travada: string }} ctx.obras  travada: orçamento travado pela linha de base
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase13({ c, obras, check }) {
  const { admA, cli, admB } = c
  const s = Math.random().toString(36).slice(2, 7)
  const codComp = `IMP-${String(Math.floor(Math.random() * 900000) + 100000)}`
  const { data: obraA } = await admA
    .from('obras')
    .select('empresa_id')
    .eq('id', obras.livre)
    .single()
  const empresa = obraA.empresa_id
  const lista = async () =>
    (
      await admA
        .from('recurso_classe')
        .select('id, nome, ordem, ativo, grupo_padrao')
        .eq('empresa_id', empresa)
        .order('ordem')
        .order('nome')
    ).data ?? []
  const salvar = (cl, classes) =>
    cl.rpc('recurso_classe_salvar', { _empresa_id: empresa, _classes: classes })
  const comoLista = (cs) => cs.map((x) => ({ id: x.id, nome: x.nome, ativo: x.ativo }))
  const recursos = async (obra) =>
    (
      await admA
        .from('recurso')
        .select('id, codigo, grupo, nome, unidade, classe_id')
        .eq('obra_id', obra)
        .order('id')
    ).data ?? []

  const antes = await lista()
  const recAntes = { livre: await recursos(obras.livre), travada: await recursos(obras.travada) }
  const criados = { recursos: [], servicos: [] }
  try {
    // ── a lista sugerida ──
    const padrao = Object.fromEntries(
      antes.filter((x) => x.grupo_padrao).map((x) => [x.grupo_padrao, x.nome])
    )
    check(
      '0133: a empresa tem a lista sugerida, com a classe padrão de MO, equipamento e combustível',
      antes.filter((x) => x.ativo).length >= 33 &&
        padrao.MO === 'Mão de obra' &&
        padrao.MVE === 'Locação de máquinas, equipamentos e veículos' &&
        padrao.COMBUSTIVEL === 'Combustível e lubrificante' &&
        ['Agregados', 'Betuminoso', 'Material de desgaste', 'Serviços de usinagem'].every((n) =>
          antes.some((x) => x.nome === n)
        ),
      JSON.stringify(antes.slice(0, 5))
    )
    const daB = await admB.from('recurso_classe').select('id').eq('empresa_id', empresa)
    check('0133: outra empresa não vê a lista', (daB.data ?? []).length === 0)

    // ── recusas ao salvar ──
    const rCli = await salvar(cli, comoLista(antes))
    check('0133: cliente não salva a lista', !!rCli.error)
    const rB = await salvar(admB, comoLista(antes))
    check('0133: administrador de outra empresa não salva a lista', !!rB.error)
    const aco = antes.find((x) => x.nome === 'Aço')
    const dup = await salvar(admA, [...comoLista(antes), { nome: 'aco' }])
    check(
      '0133: nome repetido (sem acento e maiúscula) é recusado',
      !!aco && !!dup.error && /repetida/i.test(dup.error.message),
      dup.error?.message
    )
    const semPadrao = await salvar(
      admA,
      comoLista(antes).filter((x) => x.nome !== 'Mão de obra')
    )
    check(
      '0133: a classe padrão de um grupo não sai da lista',
      !!semPadrao.error,
      semPadrao.error?.message
    )
    const padraoDesativada = await salvar(
      admA,
      comoLista(antes).map((x) => (x.nome === 'Mão de obra' ? { ...x, ativo: false } : x))
    )
    check('0133: nem é desativada', !!padraoDesativada.error)

    // ── salvar: renomear, reordenar, classe nova, tirar a sem uso ──
    const sem = antes.find((x) => x.nome === 'Material de topografia')
    const agr = antes.find((x) => x.nome === 'Agregados')
    const bet = antes.find((x) => x.nome === 'Betuminoso')
    const nova = comoLista(antes)
      .filter((x) => x.id !== sem?.id)
      .map((x) =>
        x.id === agr.id
          ? { ...x, nome: 'Betuminoso' }
          : x.id === bet.id
            ? { ...x, nome: 'Agregados' }
            : x
      )
    nova.push({ nome: `Classe nova ${s}` })
    const r1 = await salvar(admA, nova)
    const depois1 = await lista()
    check(
      '0133: salvar cria a classe nova e tira a sem uso',
      !r1.error && r1.data?.criadas === 1 && r1.data?.removidas === 1 && r1.data?.desativadas === 0,
      r1.error?.message ?? JSON.stringify(r1.data)
    )
    check(
      '0133: troca de nomes entre duas classes e a ordem da lista',
      depois1.find((x) => x.id === agr.id)?.nome === 'Betuminoso' &&
        depois1.find((x) => x.id === bet.id)?.nome === 'Agregados' &&
        depois1.at(-1)?.nome === `Classe nova ${s}` &&
        !depois1.some((x) => x.id === sem?.id),
      JSON.stringify(depois1.map((x) => x.nome).slice(0, 6))
    )
    // volta os dois nomes trocados
    await salvar(
      admA,
      comoLista(depois1).map((x) =>
        x.id === agr.id
          ? { ...x, nome: 'Agregados' }
          : x.id === bet.id
            ? { ...x, nome: 'Betuminoso' }
            : x
      )
    )

    // ── definir a classe em lote ──
    const classes = await lista()
    const idDe = (nome) => classes.find((x) => x.nome === nome)?.id
    const materiais = recAntes.livre.filter((r) => r.grupo === 'MATERIAL').slice(0, 2)
    const d1 = await admA.rpc('recurso_definir_classe', {
      _obra_id: obras.livre,
      _recurso_ids: materiais.map((r) => r.id),
      _classe_id: idDe('Agregados')
    })
    const recLivre = await recursos(obras.livre)
    check(
      '0133: definir a classe de vários recursos de uma vez',
      materiais.length > 0 &&
        !d1.error &&
        d1.data === materiais.length &&
        materiais.every(
          (m) => recLivre.find((r) => r.id === m.id)?.classe_id === idDe('Agregados')
        ),
      d1.error?.message ?? String(d1.data)
    )
    const vw = await admA
      .from('vw_recurso_com_preco')
      .select('id, classe_id')
      .eq('id', materiais[0]?.id)
      .single()
    check(
      '0133: a lista de recursos com preço traz a classe',
      vw.data?.classe_id === idDe('Agregados')
    )

    const travados = recAntes.travada.slice(0, 1)
    const d2 = await admA.rpc('recurso_definir_classe', {
      _obra_id: obras.travada,
      _recurso_ids: travados.map((r) => r.id),
      _classe_id: idDe('Material de desgaste')
    })
    check(
      '0133: com o orçamento travado, a classe muda (não mexe em valor)',
      travados.length === 1 && !d2.error && d2.data === 1,
      d2.error?.message ?? String(d2.data)
    )
    const direto = await admA
      .from('recurso')
      .update({ classe_id: idDe('Concreto') })
      .eq('id', travados[0]?.id)
      .select('id')
    check(
      '0133: e também direto no recurso, com o orçamento travado',
      !direto.error && (direto.data ?? []).length === 1,
      direto.error?.message
    )
    const outroCampo = await admA
      .from('recurso')
      .update({ classe_id: idDe('Aço'), nome: `${travados[0]?.nome} ${s}` })
      .eq('id', travados[0]?.id)
      .select('id')
    check(
      '0133: com o orçamento travado, mudar outra coisa junto continua recusado',
      !!outroCampo.error
    )

    const { data: classesB } = await admB.from('recurso_classe').select('id').limit(1)
    const deB = await admA.rpc('recurso_definir_classe', {
      _obra_id: obras.livre,
      _recurso_ids: [materiais[0]?.id],
      _classe_id: classesB?.[0]?.id
    })
    check('0133: classe de outra empresa é recusada', !!classesB?.length && !!deB.error)
    const deBDireto = await admA
      .from('recurso')
      .update({ classe_id: classesB?.[0]?.id })
      .eq('id', materiais[0]?.id)
      .select('id')
    check('0133: também direto no recurso', !!deBDireto.error, deBDireto.error?.message)
    const dCli = await cli.rpc('recurso_definir_classe', {
      _obra_id: obras.livre,
      _recurso_ids: [materiais[0]?.id],
      _classe_id: idDe('Aço')
    })
    check('0133: cliente não define a classe', !!dCli.error)
    const dB = await admB.rpc('recurso_definir_classe', {
      _obra_id: obras.livre,
      _recurso_ids: [materiais[0]?.id],
      _classe_id: idDe('Aço')
    })
    check('0133: outra empresa não define a classe', !!dB.error)

    // ── classe em uso fora da lista: fica desativada; nome igual ao dela é recusado ──
    const semAgregados = comoLista(classes).filter((x) => x.nome !== 'Agregados')
    const r2 = await salvar(admA, semAgregados)
    const depois2 = await lista()
    check(
      '0133: a classe em uso que sai da lista fica desativada, não some',
      !r2.error &&
        r2.data?.desativadas === 1 &&
        depois2.find((x) => x.id === idDe('Agregados'))?.ativo === false,
      r2.error?.message ?? JSON.stringify(r2.data)
    )
    const dDesat = await admA.rpc('recurso_definir_classe', {
      _obra_id: obras.livre,
      _recurso_ids: [materiais[0]?.id],
      _classe_id: idDe('Agregados')
    })
    check('0133: classe desativada não é escolhida', !!dDesat.error)
    const homonima = await salvar(admA, [...semAgregados, { nome: 'Agregados' }])
    check(
      '0133: criar outra com o nome da desativada é recusado (reative-a)',
      !!homonima.error && /desativada/i.test(homonima.error.message),
      homonima.error?.message
    )
    const reativa = await salvar(admA, [
      ...comoLista(depois2.filter((x) => x.ativo)),
      { id: idDe('Agregados'), nome: 'Agregados', ativo: true }
    ])
    check(
      '0133: reativar a classe desativada',
      !reativa.error && (await lista()).find((x) => x.id === idDe('Agregados'))?.ativo === true,
      reativa.error?.message
    )

    // ── importação pela coluna "Classe gerencial" ──
    const existente = recAntes.livre.find((r) => r.grupo === 'MATERIAL' && r.codigo)
    const imp = await admA.rpc('importar_recursos', {
      _obra_id: obras.livre,
      _linhas: [
        {
          row: 2,
          grupo: existente?.grupo,
          codigo: existente?.codigo,
          nome: existente?.nome,
          unidade: existente?.unidade,
          classe: 'material de desgaste'
        },
        {
          row: 3,
          grupo: 'MATERIAL',
          codigo: `MC-${s}`,
          nome: `Material classe ${s}`,
          unidade: 'kg',
          preco: 2,
          classe: `Classe importada ${s}`
        }
      ],
      _opcoes: { tudo_ou_nada: true }
    })
    const classesImp = await lista()
    const recImp = await recursos(obras.livre)
    const novoRec = recImp.find((r) => r.codigo === `MC-${s}`)
    if (novoRec) criados.recursos.push(novoRec.id)
    check(
      '0133: a importação casa a classe pelo nome (sem acento e maiúscula) e cria a que falta',
      !imp.error &&
        imp.data?.stats?.classes_criadas === 1 &&
        recImp.find((r) => r.id === existente?.id)?.classe_id === idDe('Material de desgaste') &&
        novoRec?.classe_id === classesImp.find((x) => x.nome === `Classe importada ${s}`)?.id,
      imp.error?.message ?? JSON.stringify(imp.data)
    )

    // ── cópia de composição leva a classe para a outra obra (aqui, a biblioteca da empresa) ──
    const bib = await admA.rpc('biblioteca_da_empresa', { _empresa_id: empresa, _criar: true })
    const comp = await admA.rpc('importar_composicoes', {
      _obra_id: obras.livre,
      _composicoes: [
        {
          row: 2,
          codigo: codComp,
          nome: `Composição classe ${s}`,
          unidade: 'm³',
          producao_qtde: 10,
          itens: [
            { row: 3, grupo: 'MATERIAL', recurso_ref: `MC-${s}`, consumo_material_por_unid: 1 }
          ]
        }
      ],
      _opcoes: { modo_existente: 'erro', tudo_ou_nada: true }
    })
    const servOrigem = comp.data?.resultados?.find((x) => x.servico_id)?.servico_id
    if (servOrigem) criados.servicos.push(servOrigem)
    const copia = await admA.rpc('composicao_copiar', {
      _servico_id: servOrigem,
      _obra_destino: bib.data,
      _codigo: codComp
    })
    if (copia.data?.servico_id) criados.servicos.push(copia.data.servico_id)
    const { data: recBib } = await admA
      .from('recurso')
      .select('id, classe_id')
      .eq('obra_id', bib.data)
      .eq('codigo', `MC-${s}`)
    for (const r of recBib ?? []) criados.recursos.push(r.id)
    check(
      '0133: a cópia de composição para outra obra leva a classe do recurso',
      !bib.error &&
        !comp.error &&
        !copia.error &&
        copia.data?.recursos_criados === 1 &&
        recBib?.[0]?.classe_id === novoRec?.classe_id,
      bib.error?.message ?? comp.error?.message ?? copia.error?.message ?? JSON.stringify(recBib)
    )

    // ── tirar a classe ──
    const limpa = await admA.rpc('recurso_definir_classe', {
      _obra_id: obras.livre,
      _recurso_ids: materiais.map((r) => r.id),
      _classe_id: null
    })
    check(
      '0133: tirar a classe (volta à do grupo)',
      !limpa.error &&
        (await recursos(obras.livre))
          .filter((r) => materiais.some((m) => m.id === r.id))
          .every((r) => r.classe_id === null),
      limpa.error?.message
    )
  } finally {
    // apaga o que o teste criou: as versões das composições (com os itens; apagar a composição só solta a versão),
    // as composições e os recursos
    for (const id of criados.servicos) {
      await admA.from('cpu').delete().eq('servico_id', id)
      await admA.from('servico').delete().eq('id', id)
    }
    for (const id of criados.recursos) {
      const { error } = await admA.from('recurso').delete().eq('id', id)
      check('0133: recurso criado pelo teste apagado', !error, error?.message)
    }
    // a classe de cada recurso como estava (passa mesmo com a obra travada)
    for (const r of [...recAntes.livre, ...recAntes.travada]) {
      await admA.from('recurso').update({ classe_id: r.classe_id }).eq('id', r.id)
    }
    // a lista como estava: as criadas pelo teste saem; a tirada volta como nova com o mesmo nome
    const atual = await lista()
    const volta = antes.map((x) =>
      atual.some((y) => y.id === x.id)
        ? { id: x.id, nome: x.nome, ativo: x.ativo }
        : { nome: x.nome, ativo: x.ativo }
    )
    const r = await salvar(admA, volta)
    const fim = await lista()
    check(
      '0133: a lista volta a ser a de antes',
      !r.error &&
        fim.length === antes.length &&
        fim.every((x, i) => x.nome === antes[i].nome && x.ativo === antes[i].ativo),
      r.error?.message ?? JSON.stringify(fim.map((x) => x.nome).slice(0, 5))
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
  // a obra livre (CP-) some depois de algumas execuções: cria uma provisória, com dois materiais, e apaga no fim
  let livre = id('CP-')
  let provisoria = null
  if (!livre) {
    const { data: e2e } = await c.admA
      .from('obras')
      .select('empresa_id')
      .eq('id', id('E2E-'))
      .single()
    const { data: o, error: eo } = await c.admA
      .from('obras')
      .insert({
        empresa_id: e2e.empresa_id,
        codigo: `F13-${STAMP}`,
        nome: 'Obra provisória da fase 13'
      })
      .select('id')
      .single()
    if (eo) throw eo
    provisoria = livre = o.id
    const { error: er } = await c.admA.from('recurso').insert([
      {
        obra_id: livre,
        grupo: 'MATERIAL',
        codigo: `F13-A-${STAMP}`,
        nome: 'Areia (fase 13)',
        unidade: 'm³'
      },
      {
        obra_id: livre,
        grupo: 'MATERIAL',
        codigo: `F13-B-${STAMP}`,
        nome: 'Brita (fase 13)',
        unidade: 'm³'
      }
    ])
    if (er) throw er
  }
  try {
    await provarFase13({ c, obras: { livre, travada: id('E2E-') }, check })
  } finally {
    if (provisoria) {
      const { error } = await c.admA.from('obras').delete().eq('id', provisoria)
      check('obra provisória apagada', !error, error?.message)
    }
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
