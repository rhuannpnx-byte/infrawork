// Tarefa em andamento e tempo de execução (migração 0128) no banco: a capacidade, quem inicia (a conta da equipe),
// pausar, retomar e finalizar, o estado mais novo que vale, os lançamentos e as fotos que só se somam, a pausa
// automática no fim do expediente, uma execução aberta por item de demanda, a página do escritório
// (execucoes_do_periodo) e o escritório ajustando e excluindo o tempo.
//
// O e2e-local.mjs chama provarExecucao na seção 11, com a obra de conserva e os usuários que ele cria. Sozinho, usa a
// obra de conserva e as contas que uma execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… EXECUCAO_STAMP=<stamp> \
//   EXECUCAO_EMP_A=<4 do id da empresa> EXECUCAO_EMP_B=<4 da outra empresa> node scripts/conserva/execucao-banco.mjs
// O que o usuário não pode fazer (ligar a capacidade, ligar a equipe à conta) vai pelo psql do contêiner local.
// Grava só na obra de teste e desfaz o que cria.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'apt'|'admA'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {() => import('@supabase/supabase-js').SupabaseClient} ctx.anonimo  cliente sem login
 * @param {{ obra: string, apt: string, rm: { id: string }, cq: { id: string }, demandaItem: string|null }} ctx.ids
 * @param {{ capacidade: (ligada: boolean) => Promise<void>, equipeDaConta: (equipe: string, user: string|null) => Promise<void>,
 *   limpar: (obra: string) => Promise<void> }} ctx.admin
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarExecucao({ c, anonimo, ids, admin, check }) {
  const { apt, admA, cli, admB } = c
  const { obra: OM, rm, cq } = ids
  const agora = Date.now()
  const iso = (ms) => new Date(ms).toISOString()
  const h = 3_600_000
  const hojeSP = new Date(agora - 3 * h).toISOString().slice(0, 10)
  const diaMenos = (n) =>
    new Date(Date.parse(`${hojeSP}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
  const idA = crypto.randomUUID()
  const prod1 = crypto.randomUUID()
  const prod2 = crypto.randomUUID()
  const foto1 = crypto.randomUUID()
  const exe = (extra = {}) => ({
    id: idA,
    obra_id: OM,
    equipe_id: rm.id,
    origem: 'avulsa',
    iniciada_em: iso(agora - 2 * h),
    pausas: [],
    finalizada_em: null,
    cancelada_em: null,
    local_texto: 'km 196,4',
    producoes: [],
    fotos: [],
    atualizada_em: iso(agora - 2 * h),
    ...extra
  })
  // o envio é em lote (a fila do aparelho): uma tarefa por vez aqui, a aceita ou o motivo da recusa
  const enviar = async (cl, x) => {
    const r = await cl.rpc('campo_sync_execucao', { _execucoes: [x] })
    if (r.error) return { erro: r.error.message }
    return r.data.aceitos[0] ?? { erro: r.data.rejeitados[0]?.motivo }
  }
  const abertas = async (cl) => {
    const r = await cl.rpc('campo_execucoes', { _obra_id: OM })
    return r.error ? { erro: r.error.message } : r.data
  }
  const periodo = (cl, de = diaMenos(6), ate = hojeSP) =>
    cl.rpc('execucoes_do_periodo', { _obra_id: OM, _de: de, _ate: ate })
  const motivo = (r) => r.error?.message ?? 'passou'

  try {
    await admin.equipeDaConta(rm.id, ids.apt)

    // ── sem a capacidade, nada muda ──
    await admin.capacidade(false)
    const lerDesligada = await abertas(apt)
    const iniciarDesligada = await enviar(apt, exe())
    const periodoDesligada = await periodo(admA)
    check(
      'tempo de execução (0128): sem a capacidade o app não inicia tarefa e a página do escritório não abre',
      lerDesligada.ligado === false &&
        /não registra/.test(iniciarDesligada.erro ?? '') &&
        !!periodoDesligada.error,
      JSON.stringify({ lerDesligada, iniciarDesligada, periodo: motivo(periodoDesligada) })
    )

    // ── a equipe inicia, pausa e retoma ──
    await admin.capacidade(true)
    const iniciada = await enviar(apt, exe())
    const lista = await abertas(apt)
    const repetida = await enviar(apt, exe())
    const pausa = { de: iso(agora - 90 * 60_000), ate: iso(agora - 60 * 60_000) }
    const pausada = await enviar(
      apt,
      exe({ pausas: [pausa], producoes: [prod1], atualizada_em: iso(agora - 60 * 60_000) })
    )
    // o envio antigo (outro aparelho, fila atrasada) não desfaz a pausa, mas o lançamento dele entra
    const antigo = await enviar(
      apt,
      exe({
        pausas: [],
        producoes: [prod2],
        fotos: [foto1],
        atualizada_em: iso(agora - 100 * 60_000)
      })
    )
    const depois = (await admA.from('tarefa_execucao').select('*').eq('id', idA).maybeSingle()).data
    check(
      'tempo de execução: a conta da equipe inicia a tarefa, o reenvio não duplica, a pausa entra e o envio mais antigo não a desfaz; os lançamentos e as fotos só se somam',
      iniciada.id === idA &&
        lista.ligado === true &&
        lista.fim_expediente === '18:00' &&
        (lista.abertas ?? []).some((e) => e.id === idA) &&
        repetida.id === idA &&
        pausada.n_pausas === 1 &&
        antigo.n_pausas === 1 &&
        (depois?.pausas ?? []).length === 1 &&
        (depois?.producoes ?? []).length === 2 &&
        (depois?.fotos ?? []).length === 1,
      JSON.stringify({ iniciada, lista, pausada, antigo, depois })
    )

    // ── recusas ──
    const ruins = {}
    for (const [nome, x] of Object.entries({
      outraEquipe: exe({ id: crypto.randomUUID(), equipe_id: cq.id }),
      futuro: exe({ id: crypto.randomUUID(), iniciada_em: iso(agora + h) }),
      origem: exe({ id: crypto.randomUUID(), origem: 'qualquer' }),
      vencida: exe({ id: crypto.randomUUID(), iniciada_em: iso(agora - 31 * 24 * h) }),
      pausaCruzada: exe({
        id: crypto.randomUUID(),
        pausas: [
          { de: iso(agora - 80 * 60_000), ate: iso(agora - 40 * 60_000) },
          { de: iso(agora - 50 * 60_000), ate: iso(agora - 30 * 60_000) }
        ]
      }),
      pausaAntes: exe({
        id: crypto.randomUUID(),
        pausas: [{ de: iso(agora - 3 * h), ate: iso(agora - h) }]
      }),
      demandaSemItem: exe({ id: crypto.randomUUID(), origem: 'demanda' })
    }))
      ruins[nome] = await enviar(apt, x)
    const doAdm = await enviar(admA, exe({ id: crypto.randomUUID() }))
    const deB = await enviar(admB, exe({ id: crypto.randomUUID() }))
    const anon = await anonimo().rpc('campo_sync_execucao', { _execucoes: [exe()] })
    const anonLer = await anonimo().rpc('campo_execucoes', { _obra_id: OM })
    const gravarDireto = await admA
      .from('tarefa_execucao')
      .insert({ id: crypto.randomUUID(), obra_id: OM, equipe_id: rm.id, iniciada_em: iso(agora) })
      .select('id')
    const mudarDireto = await admA
      .from('tarefa_execucao')
      .update({ finalizada_em: iso(agora) })
      .eq('id', idA)
      .select('id')
    const lerDiretoB = await admB.from('tarefa_execucao').select('id').eq('id', idA)
    // a recusa de uma não segura a outra do mesmo lote
    const lote = await apt.rpc('campo_sync_execucao', {
      _execucoes: [
        exe({ id: crypto.randomUUID(), equipe_id: cq.id }),
        exe({ pausas: [pausa], atualizada_em: iso(agora - 59 * 60_000) })
      ]
    })
    check(
      'tempo de execução: recusa a equipe de outra conta, o início no futuro ou vencido, a origem inválida, a pausa cruzada ou antes do início e a demanda sem o item; quem não é da equipe, outra empresa e sem login não iniciam; a tabela não aceita gravação direta',
      Object.values(ruins).every((r) => !!r.erro) &&
        /conta da equipe/.test(ruins.outraEquipe.erro ?? '') &&
        /futuro/.test(ruins.futuro.erro ?? '') &&
        !!doAdm.erro &&
        !!deB.erro &&
        !!anon.error &&
        !!anonLer.error &&
        (!!gravarDireto.error || (gravarDireto.data ?? []).length === 0) &&
        (!!mudarDireto.error || (mudarDireto.data ?? []).length === 0) &&
        (lerDiretoB.data ?? []).length === 0 &&
        (lote.data?.aceitos ?? []).length === 1 &&
        (lote.data?.rejeitados ?? []).length === 1,
      JSON.stringify({
        ruins,
        doAdm,
        deB,
        anon: motivo(anon),
        anonLer: motivo(anonLer),
        gravarDireto: motivo(gravarDireto),
        mudarDireto: mudarDireto.error?.message ?? mudarDireto.data,
        lerDiretoB: lerDiretoB.data,
        lote: lote.error?.message ?? lote.data
      })
    )

    // ── finalizar: o tempo efetivo é o corrido sem as pausas ──
    const finalizada = await enviar(
      apt,
      exe({
        pausas: [pausa],
        finalizada_em: iso(agora - 60_000),
        atualizada_em: iso(agora - 30_000)
      })
    )
    const listaDepois = await abertas(apt)
    const corrido = Math.round((2 * h - 60_000) / 1000)
    check(
      'tempo de execução: finalizada, a tarefa sai do "em andamento" e o tempo efetivo é o corrido sem a pausa',
      finalizada.tempo_efetivo_s === corrido - 1800 &&
        finalizada.tempo_parado_s === 1800 &&
        finalizada.n_pausas === 1 &&
        !(listaDepois.abertas ?? []).some((e) => e.id === idA),
      JSON.stringify({ finalizada, corrido, listaDepois })
    )

    // ── a tarefa esquecida aberta para de contar às 18:00 ──
    // começa às 16:00 de anteontem (Brasília) e só é finalizada às 23:00: valem as 2 horas até o fim do expediente
    const anteontem = diaMenos(2)
    const idB = crypto.randomUUID()
    const esquecida = await enviar(
      apt,
      exe({
        id: idB,
        iniciada_em: `${anteontem}T16:00:00-03:00`,
        finalizada_em: `${anteontem}T23:00:00-03:00`,
        atualizada_em: iso(agora)
      })
    )
    // retomou no dia seguinte: a pausa automática (fim_expediente) não entra no número de pausas
    const idC = crypto.randomUUID()
    const retomada = await enviar(
      apt,
      exe({
        id: idC,
        iniciada_em: `${anteontem}T16:00:00-03:00`,
        pausas: [
          {
            de: `${anteontem}T18:00:00-03:00`,
            ate: `${diaMenos(1)}T07:00:00-03:00`,
            motivo: 'fim_expediente'
          }
        ],
        finalizada_em: `${diaMenos(1)}T09:30:00-03:00`,
        atualizada_em: iso(agora)
      })
    )
    check(
      'tempo de execução: a tarefa esquecida aberta conta só até as 18:00; retomada no dia seguinte, soma os dois trechos e a pausa automática não entra no número de pausas',
      esquecida.tempo_efetivo_s === 7200 &&
        esquecida.tempo_parado_s === 5 * 3600 &&
        retomada.tempo_efetivo_s === 7200 + 9000 &&
        retomada.n_pausas === 0,
      JSON.stringify({ esquecida, retomada })
    )

    // ── um item de demanda tem uma execução aberta só ──
    let demanda = 'sem item de demanda na obra de teste'
    if (ids.demandaItem) {
      const d1 = await enviar(
        apt,
        exe({
          id: crypto.randomUUID(),
          origem: 'demanda',
          demanda_item_id: ids.demandaItem,
          iniciada_em: iso(agora - 20 * 60_000),
          atualizada_em: iso(agora)
        })
      )
      const d2 = await enviar(
        apt,
        exe({
          id: crypto.randomUUID(),
          origem: 'demanda',
          demanda_item_id: ids.demandaItem,
          iniciada_em: iso(agora - 10 * 60_000),
          atualizada_em: iso(agora)
        })
      )
      demanda = { d1, d2 }
      check(
        'tempo de execução: o item de demanda já iniciado em um aparelho não é iniciado de novo em outro',
        !!d1.id && /outro aparelho/.test(d2.erro ?? ''),
        JSON.stringify(demanda)
      )
    }

    // ── o escritório lê, ajusta e exclui ──
    const lido = await periodo(admA)
    const daA = (lido.data?.execucoes ?? []).find((e) => e.id === idA)
    const longo = await periodo(admA, diaMenos(100), hojeSP)
    const deOutraEmpresa = await periodo(admB)
    const semLogin = await anonimo().rpc('execucoes_do_periodo', {
      _obra_id: OM,
      _de: diaMenos(6),
      _ate: hojeSP
    })
    const ajusteCli = await cli.rpc('execucao_ajustar', {
      _id: idA,
      _dados: { iniciada_em: iso(agora - 3 * h) }
    })
    const ajusteApt = await apt.rpc('execucao_ajustar', {
      _id: idA,
      _dados: { iniciada_em: iso(agora - 3 * h) }
    })
    const ajusteB = await admB.rpc('execucao_ajustar', {
      _id: idA,
      _dados: { iniciada_em: iso(agora - 3 * h) }
    })
    const ajusteFuturo = await admA.rpc('execucao_ajustar', {
      _id: idA,
      _dados: { iniciada_em: iso(agora - 3 * h), finalizada_em: iso(agora + h), pausas: [] }
    })
    const ajusteInvertido = await admA.rpc('execucao_ajustar', {
      _id: idA,
      _dados: { iniciada_em: iso(agora - h), finalizada_em: iso(agora - 2 * h), pausas: [] }
    })
    const ajuste = await admA.rpc('execucao_ajustar', {
      _id: idA,
      _dados: { iniciada_em: iso(agora - 3 * h), finalizada_em: iso(agora - h), pausas: [] }
    })
    const ajustada = (await admA.from('tarefa_execucao').select('*').eq('id', idA).maybeSingle())
      .data
    // depois do ajuste, o app não muda mais os horários (mas o lançamento novo entra)
    const prod3 = crypto.randomUUID()
    await enviar(
      apt,
      exe({
        pausas: [pausa],
        finalizada_em: iso(agora - 60_000),
        producoes: [prod3],
        atualizada_em: iso(agora + 60_000)
      })
    )
    const aposApp = (await admA.from('tarefa_execucao').select('*').eq('id', idA).maybeSingle())
      .data
    const excluirCli = await cli.rpc('execucao_excluir', { _id: idA })
    const excluirB = await admB.rpc('execucao_excluir', { _id: idA })
    const excluir = await admA.rpc('execucao_excluir', { _id: idA })
    const sumiu = (await admA.from('tarefa_execucao').select('id').eq('id', idA)).data ?? []
    check(
      'tempo de execução: o escritório vê as tarefas do período (até 93 dias) e só quem gere o acompanhamento ajusta e exclui; o ajuste recalcula o tempo, recusa horário no futuro ou invertido, e depois dele o app não muda mais os horários',
      !lido.error &&
        lido.data?.pode_ajustar === true &&
        !!daA &&
        daA.equipe_id === rm.id &&
        !!longo.error &&
        !!deOutraEmpresa.error &&
        !!semLogin.error &&
        !!ajusteCli.error &&
        !!ajusteApt.error &&
        !!ajusteB.error &&
        !!ajusteFuturo.error &&
        !!ajusteInvertido.error &&
        !ajuste.error &&
        ajustada?.tempo_efetivo_s === 7200 &&
        ajustada?.n_pausas === 0 &&
        !!ajustada?.ajustada_em &&
        aposApp?.tempo_efetivo_s === 7200 &&
        (aposApp?.producoes ?? []).includes(prod3) &&
        !!excluirCli.error &&
        !!excluirB.error &&
        !excluir.error &&
        sumiu.length === 0,
      JSON.stringify({
        lido: lido.error?.message ?? {
          pode_ajustar: lido.data?.pode_ajustar,
          n: lido.data?.execucoes?.length
        },
        daA,
        longo: motivo(longo),
        deOutraEmpresa: motivo(deOutraEmpresa),
        semLogin: motivo(semLogin),
        ajusteCli: motivo(ajusteCli),
        ajusteApt: motivo(ajusteApt),
        ajusteB: motivo(ajusteB),
        ajusteFuturo: motivo(ajusteFuturo),
        ajusteInvertido: motivo(ajusteInvertido),
        ajuste: motivo(ajuste),
        ajustada,
        aposApp,
        excluirCli: motivo(excluirCli),
        excluirB: motivo(excluirB),
        excluir: motivo(excluir),
        sumiu
      })
    )
  } finally {
    await admin.limpar(OM)
    await admin.equipeDaConta(rm.id, null)
    await admin.capacidade(false)
  }
}

// ── sozinho, sobre as fixtures do banco local ──
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { createClient } = await import('@supabase/supabase-js')
  const URL = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:55321'
  const ANON = process.env.VITE_SUPABASE_ANON_KEY
  const STAMP = process.env.EXECUCAO_STAMP
  const EA = process.env.EXECUCAO_EMP_A
  const EB = process.env.EXECUCAO_EMP_B
  const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
  if (!ANON || !STAMP || !EA || !EB) {
    throw new Error(
      'VITE_SUPABASE_ANON_KEY, EXECUCAO_STAMP, EXECUCAO_EMP_A e EXECUCAO_EMP_B são obrigatórios'
    )
  }
  const sql = (q) =>
    execFileSync(
      'docker',
      [
        'exec',
        '-i',
        'supabase_db_infrawork-web',
        'psql',
        '-U',
        'postgres',
        '-At',
        '-F',
        '|',
        '-v',
        'ON_ERROR_STOP=1'
      ],
      { input: q, encoding: 'utf8' }
    ).trim()
  const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`)
  const anonimo = () =>
    createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const entrar = async (email) => {
    const cl = anonimo()
    const { error } = await cl.auth.signInWithPassword({ email, password: SENHA })
    if (error) throw new Error(`${email}: ${error.message}`)
    return cl
  }
  const c = {
    apt: await entrar(`apontador.${STAMP}.${EA}@e2e.local`),
    admA: await entrar(`adm.${STAMP}.${EA}@e2e.local`),
    cli: await entrar(`cliente.${STAMP}.${EA}@e2e.local`),
    admB: await entrar(`adm.${STAMP}.${EB}@e2e.local`)
  }
  const aptId = (await c.apt.auth.getUser()).data.user.id
  const [obra, empresa] = sql(
    `select o.id, o.empresa_id from obras o where o.nome = ${lit(`Obra mapa ${STAMP}`)} and o.modalidade = 'conserva'`
  ).split('|')
  const equipe = (nome) =>
    sql(`select id from equipe where obra_id = ${lit(obra)} and nome = ${lit(nome)}`)
  const rmId = equipe('ROÇADA MECANIZADA 01')
  const cqId = equipe('CAPINA QUIMICA 01')
  if (!obra || !rmId || !cqId)
    throw new Error('Obra de conserva do e2e-local não encontrada para esse stamp')
  const demandaItem =
    sql(`select id from demanda_item where obra_id = ${lit(obra)} order by created_at limit 1`) ||
    null
  // a conta de campo precisa da obra de conserva (o e2e-local dá e tira o acesso em volta da chamada)
  const tinhaAcesso =
    sql(
      `select count(*) from obra_permissoes where obra_id = ${lit(obra)} and user_id = ${lit(aptId)}`
    ) !== '0'
  const tinhaCapacidade = sql(
    `select coalesce((select valor::text from empresa_capacidade where empresa_id = ${lit(empresa)} and chave = 'execucao_tarefas'), '')`
  )
  if (!tinhaAcesso)
    sql(
      `insert into obra_permissoes (obra_id, user_id, concedido_por) values (${lit(obra)}, ${lit(aptId)}, ${lit(aptId)})`
    )
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${cond ? '' : ` — ${info}`}`)
    if (!cond) falhas++
  }
  try {
    await provarExecucao({
      c,
      anonimo,
      ids: { obra, apt: aptId, rm: { id: rmId }, cq: { id: cqId }, demandaItem },
      admin: {
        capacidade: async (ligada) => {
          sql(`insert into empresa_capacidade (empresa_id, chave, valor) values (${lit(empresa)}, 'execucao_tarefas', '${ligada}'::jsonb)
               on conflict (empresa_id, chave) do update set valor = excluded.valor`)
        },
        equipeDaConta: async (equipe, user) => {
          sql(`update equipe set user_id = ${lit(user)} where id = ${lit(equipe)}`)
        },
        limpar: async (o) => {
          sql(`delete from tarefa_execucao where obra_id = ${lit(o)}`)
        }
      },
      check
    })
  } finally {
    if (!tinhaAcesso)
      sql(`delete from obra_permissoes where obra_id = ${lit(obra)} and user_id = ${lit(aptId)}`)
    if (tinhaCapacidade === '')
      sql(
        `delete from empresa_capacidade where empresa_id = ${lit(empresa)} and chave = 'execucao_tarefas'`
      )
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
  process.exit(falhas ? 1 : 0)
}
