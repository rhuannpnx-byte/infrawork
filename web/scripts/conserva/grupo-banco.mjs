// Equipes em grupo (migração 0129) no banco: a capacidade, as regras do grupo (um nível só), o que a equipe do grupo
// vê no app (o trecho programado e o item de demanda do grupo), o que ela atende (conclui o trecho, inicia o item),
// o catálogo da conta do grupo com os tratores das equipes dele, os lançamentos (cada um pela sua equipe) e o avanço
// do trecho do grupo somando o que as equipes dele lançaram.
//
// O e2e-local.mjs chama provarGrupo na seção 11, com a obra de conserva e os usuários que ele cria. Sozinho, usa a
// obra de conserva e as contas que uma execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   GRUPO_STAMP=<stamp> GRUPO_EMP_A=<4 do id da empresa> node scripts/conserva/grupo-banco.mjs
// O que o usuário não pode fazer (ligar a capacidade, criar o trator, montar a semana) vai pelo cliente de serviço do
// banco local. Grava só na obra de teste e desfaz o que cria.
import { execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'apt'|'admA', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ obra: string, apt: string, admA: string, rm: { id: string }, cq: { id: string } }} ctx.ids
 * @param {{ capacidade: (ligada: boolean) => Promise<void>, servico: import('@supabase/supabase-js').SupabaseClient }} ctx.admin
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarGrupo({ c, ids, admin, check }) {
  const { apt, admA } = c
  const { obra: OM, rm, cq } = ids
  const sv = admin.servico
  const hojeSP = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const d = new Date(`${hojeSP}T12:00:00Z`)
  const segunda = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const unico = async (p) => {
    const r = await p
    if (r.error) throw new Error(r.error.message)
    return r.data
  }
  const motivo = (r) => r.error?.message ?? 'passou'
  const salvarEquipe = (cl, equipe) =>
    cl.rpc('conserva_equipe_salvar', { _obra_id: OM, _equipe: equipe })

  const criados = { equipe: null, trator: null, semana: null, item: null, producoes: [] }
  const doRm = await unico(
    sv
      .from('equipe')
      .select('frente_id, encarregado_id, contrato_id, user_id')
      .eq('id', rm.id)
      .single()
  )
  const doCq = await unico(sv.from('equipe').select('user_id').eq('id', cq.id).single())
  const servicoRm = (
    await unico(
      sv
        .from('obra_frente_servico')
        .select('item_orcamentario_id')
        .eq('frente_id', doRm.frente_id)
        .limit(1)
    )
  )[0]?.item_orcamentario_id
  const eixo = (
    await unico(
      sv
        .from('obra_trecho')
        .select('id')
        .eq('obra_id', OM)
        .eq('tipo', 'eixo')
        .order('ordem')
        .limit(1)
    )
  )[0]?.id
  const demRm = (
    await unico(
      sv.from('demanda_item').select('id, situacao, equipe_id').eq('obra_id', OM).limit(1)
    )
  )[0]
  if (!doRm.frente_id || !servicoRm || !eixo || !demRm)
    throw new Error(
      'A obra de conserva do teste está sem o tipo, o serviço, o eixo ou o item de demanda'
    )

  try {
    // ── sem a capacidade a equipe não ganha grupo ──
    await admin.capacidade(false)
    const base = {
      nome: `TP GRUPO ${Date.now().toString(36)}`,
      frente_id: doRm.frente_id,
      encarregado_id: doRm.encarregado_id,
      contrato_id: doRm.contrato_id
    }
    const semCapacidade = await salvarEquipe(admA, { ...base, grupo_id: rm.id })
    const semGrupo = await salvarEquipe(admA, base)
    criados.equipe = semGrupo.data
    check(
      'equipes em grupo (0129): sem a capacidade a equipe não entra em grupo; sem o grupo ela é criada como sempre',
      /não usa equipes em grupo/.test(motivo(semCapacidade)) && !!semGrupo.data,
      JSON.stringify({ semCapacidade: motivo(semCapacidade), semGrupo: motivo(semGrupo) })
    )
    const TP = criados.equipe

    // ── com a capacidade: entra no grupo; um nível só ──
    await admin.capacidade(true)
    const entrou = await salvarEquipe(admA, { id: TP, grupo_id: rm.id })
    const gravado = await unico(sv.from('equipe').select('grupo_id').eq('id', TP).single())
    const ruins = {
      propria: motivo(await salvarEquipe(admA, { id: cq.id, grupo_id: cq.id })),
      dentroDeOutro: motivo(await salvarEquipe(admA, { id: cq.id, grupo_id: TP })),
      grupoEmGrupo: motivo(await salvarEquipe(admA, { id: rm.id, grupo_id: cq.id }))
    }
    check(
      'equipes em grupo: a equipe entra no grupo pelo organograma; recusa a própria equipe, o grupo que já é de outro grupo e o grupo entrando em grupo',
      !entrou.error &&
        gravado.grupo_id === rm.id &&
        /dela mesma/.test(ruins.propria) &&
        /já faz parte de outro grupo/.test(ruins.dentroDeOutro) &&
        /é o grupo de outras equipes/.test(ruins.grupoEmGrupo),
      JSON.stringify({ entrou: motivo(entrou), gravado, ruins })
    )

    // o trator da equipe do grupo, a conta dela (apontador) e a do grupo (o adm, só no teste)
    criados.trator = (
      await unico(
        sv
          .from('obra_equipamento')
          .insert({
            obra_id: OM,
            apelido: `TP-G ${Date.now().toString(36)}`,
            equipe_id: TP,
            ativo: true
          })
          .select('id')
          .single()
      )
    ).id
    await unico(sv.from('equipe').update({ user_id: ids.apt }).eq('id', TP).select('id'))
    await unico(sv.from('equipe').update({ user_id: ids.admA }).eq('id', rm.id).select('id'))

    // ── o trecho e o item de demanda do grupo aparecem no app da equipe do grupo ──
    const semanaAntes = (
      await unico(
        sv.from('programacao_semana').select('id').eq('obra_id', OM).eq('inicio', segunda).limit(1)
      )
    )[0]?.id
    criados.semana = semanaAntes
      ? null
      : (
          await unico(
            sv
              .from('programacao_semana')
              .insert({ obra_id: OM, inicio: segunda })
              .select('id')
              .single()
          )
        ).id
    const semana = semanaAntes ?? criados.semana
    criados.item = (
      await unico(
        sv
          .from('programacao_item')
          .insert({
            semana_id: semana,
            obra_id: OM,
            frente_id: doRm.frente_id,
            equipe_id: rm.id,
            trecho_id: eixo,
            posicao_inicio_m: 0,
            posicao_fim_m: 1000,
            item_orcamentario_id: servicoRm,
            lados: ['LD'],
            ordem: 99
          })
          .select('id')
          .single()
      )
    ).id
    await unico(
      sv
        .from('demanda_item')
        .update({ equipe_id: rm.id, situacao: 'aberto' })
        .eq('id', demRm.id)
        .select('id')
    )
    const prog = await apt.rpc('campo_programacao', { _obra_id: OM })
    const dem = await apt.rpc('campo_demandas', { _obra_id: OM })
    const itensProg = (prog.data?.semanas ?? []).flatMap((s) => s.itens ?? [])
    const itensDem = dem.data?.itens ?? []
    check(
      'equipes em grupo: o app da equipe do grupo recebe o trecho programado e o item de demanda do grupo, e não o de outra equipe',
      itensProg.some((i) => i.id === criados.item && i.equipe_id === rm.id) &&
        itensDem.some((i) => i.id === demRm.id) &&
        !itensDem.some((i) => i.equipe_id === cq.id),
      JSON.stringify({
        prog: motivo(prog),
        itensProg: itensProg.map((i) => i.id),
        dem: motivo(dem),
        itensDem: itensDem.map((i) => [i.id, i.equipe_id])
      })
    )

    // ── os catálogos: a equipe sabe o grupo; a conta do grupo recebe os tratores das equipes dele ──
    const catTp = await apt.rpc('campo_catalogo', { _obra_id: OM })
    const catRm = await admA.rpc('campo_catalogo', { _obra_id: OM })
    const eqTp = (catTp.data?.equipes ?? []).find((e) => e.id === TP)
    const traTp = (catTp.data?.equipamentos ?? []).map((e) => e.id)
    const traRm = catRm.data?.equipamentos ?? []
    check(
      'equipes em grupo: o catálogo da equipe traz o grupo dela e só o trator dela; o da conta do grupo traz o trator das equipes do grupo',
      eqTp?.grupo_id === rm.id &&
        !!eqTp?.grupo_nome &&
        traTp.length === 1 &&
        traTp[0] === criados.trator &&
        traRm.some((e) => e.id === criados.trator && e.equipe_id === TP && e.grupo_id === rm.id),
      JSON.stringify({ eqTp, traTp, traRm, catTp: motivo(catTp), catRm: motivo(catRm) })
    )

    // ── os lançamentos: cada um pela sua equipe; o do grupo com o trator de uma equipe dele ──
    const lancar = (cl, equipe, ini, fim, extra = {}) => {
      const id = crypto.randomUUID()
      return cl
        .rpc('campo_sync_producao', {
          _registros: [
            {
              app_uuid: id,
              obra_id: OM,
              data: hojeSP,
              item_orcamentario_id: servicoRm,
              equipe_id: equipe,
              quantidade: 1,
              trecho_id: eixo,
              posicao_inicio_m: ini,
              posicao_fim_m: fim,
              medida: {
                frente_id: doRm.frente_id,
                equipamento_id: criados.trator,
                lado: 'LD',
                faixa: null,
                comprimento_m: null,
                largura_m: 3,
                espessura_m: null,
                chuva: false,
                gps: null
              },
              ...extra
            }
          ]
        })
        .then((r) => ({ id, r }))
    }
    const doTp = await lancar(apt, TP, 100, 400)
    const tpComoGrupo = await lancar(apt, rm.id, 400, 500)
    const doGrupo = await lancar(admA, rm.id, 500, 600)
    const gravados = await unico(
      sv
        .from('acompanhamento_producao')
        .select('app_uuid, equipe_id, equipamento_id')
        .in('app_uuid', [doTp.id, tpComoGrupo.id, doGrupo.id])
    )
    for (const g of gravados) criados.producoes.push(g.app_uuid)
    const porUuid = Object.fromEntries(gravados.map((g) => [g.app_uuid, g]))
    const avanco = await unico(
      sv
        .from('vw_programacao_item_execucao')
        .select('extensao_executada_m, lancamentos')
        .eq('id', criados.item)
        .single()
    )
    check(
      'equipes em grupo: a equipe lança por ela no trecho do grupo (e não como o grupo); a conta do grupo lança com o trator da equipe; o avanço do trecho do grupo soma os dois',
      doTp.r.data?.aceitos?.length === 1 &&
        porUuid[doTp.id]?.equipe_id === TP &&
        (tpComoGrupo.r.data?.rejeitados?.length ?? 0) === 1 &&
        !porUuid[tpComoGrupo.id] &&
        doGrupo.r.data?.aceitos?.length === 1 &&
        porUuid[doGrupo.id]?.equipe_id === rm.id &&
        porUuid[doGrupo.id]?.equipamento_id === criados.trator &&
        Number(avanco.extensao_executada_m) === 400,
      JSON.stringify({
        doTp: doTp.r.data ?? motivo(doTp.r),
        tpComoGrupo: tpComoGrupo.r.data ?? motivo(tpComoGrupo.r),
        doGrupo: doGrupo.r.data ?? motivo(doGrupo.r),
        gravados,
        avanco
      })
    )

    // ── a equipe do grupo atende: inicia o item de demanda e conclui o trecho ──
    const atende = await apt.rpc('campo_sync_demanda', {
      _registros: [
        {
          app_uuid: crypto.randomUUID(),
          item_id: demRm.id,
          obra_id: OM,
          situacao: 'em_atendimento'
        }
      ]
    })
    const conclui = await apt.rpc('campo_sync_programacao', {
      _registros: [
        { app_uuid: crypto.randomUUID(), item_id: criados.item, obra_id: OM, tipo: 'concluir' }
      ]
    })
    const situacao = await unico(
      sv.from('demanda_item').select('situacao').eq('id', demRm.id).single()
    )
    const concluido = await unico(
      sv.from('programacao_item').select('concluido_em').eq('id', criados.item).single()
    )
    check(
      'equipes em grupo: a equipe do grupo inicia o item de demanda do grupo e conclui o trecho do grupo',
      atende.data?.aceitos?.length === 1 &&
        situacao.situacao === 'em_atendimento' &&
        conclui.data?.aceitos?.length === 1 &&
        !!concluido.concluido_em,
      JSON.stringify({
        atende: atende.data ?? motivo(atende),
        conclui: conclui.data ?? motivo(conclui),
        situacao,
        concluido
      })
    )

    // ── fora do grupo, nada: a equipe que sai do grupo deixa de ver o trabalho dele ──
    await unico(sv.from('equipe').update({ grupo_id: null }).eq('id', TP).select('id'))
    const depois = await apt.rpc('campo_demandas', { _obra_id: OM })
    const outro = await apt.rpc('campo_sync_demanda', {
      _registros: [
        { app_uuid: crypto.randomUUID(), item_id: demRm.id, obra_id: OM, situacao: 'aberto' }
      ]
    })
    check(
      'equipes em grupo: fora do grupo a equipe não vê nem atende o item do grupo',
      !(depois.data?.itens ?? []).some((i) => i.id === demRm.id) &&
        /de outra equipe/.test(outro.data?.rejeitados?.[0]?.motivo ?? ''),
      JSON.stringify({
        depois: (depois.data?.itens ?? []).map((i) => i.id),
        outro: outro.data ?? motivo(outro)
      })
    )
  } finally {
    if (criados.producoes.length)
      await sv.from('acompanhamento_producao').delete().in('app_uuid', criados.producoes)
    await sv
      .from('demanda_item_registro')
      .delete()
      .eq('demanda_item_id', demRm.id)
      .eq('obra_id', OM)
    await sv
      .from('demanda_item')
      .update({ equipe_id: demRm.equipe_id, situacao: demRm.situacao })
      .eq('id', demRm.id)
    if (criados.item) await sv.from('programacao_item').delete().eq('id', criados.item)
    if (criados.semana) await sv.from('programacao_semana').delete().eq('id', criados.semana)
    await sv.from('equipe').update({ user_id: doRm.user_id }).eq('id', rm.id)
    await sv.from('equipe').update({ user_id: doCq.user_id }).eq('id', cq.id)
    if (criados.equipe) {
      await sv.from('equipe').update({ user_id: null, grupo_id: null }).eq('id', criados.equipe)
      if (criados.trator) await sv.from('obra_equipamento').delete().eq('id', criados.trator)
      await sv.from('equipe').delete().eq('id', criados.equipe)
    }
    await admin.capacidade(false)
  }
}

// ── sozinho, sobre as fixtures do banco local ──
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { createClient } = await import('@supabase/supabase-js')
  const STAMP = process.env.GRUPO_STAMP
  const EA = process.env.GRUPO_EMP_A
  const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
  if (!STAMP || !EA) throw new Error('GRUPO_STAMP e GRUPO_EMP_A são obrigatórios')
  // as chaves do banco local (as de demonstração do Supabase local)
  const env = Object.fromEntries(
    execSync('npx supabase status -o env', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
      .split(/\r?\n/)
      .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]])
  )
  const URL = env.API_URL ?? 'http://127.0.0.1:55321'
  const sem = { auth: { persistSession: false, autoRefreshToken: false } }
  const servico = createClient(URL, env.SERVICE_ROLE_KEY, sem)
  const entrar = async (email) => {
    const cl = createClient(URL, env.ANON_KEY, sem)
    const { error } = await cl.auth.signInWithPassword({ email, password: SENHA })
    if (error) throw new Error(`${email}: ${error.message}`)
    return cl
  }
  const c = {
    apt: await entrar(`apontador.${STAMP}.${EA}@e2e.local`),
    admA: await entrar(`adm.${STAMP}.${EA}@e2e.local`)
  }
  const aptId = (await c.apt.auth.getUser()).data.user.id
  const admId = (await c.admA.auth.getUser()).data.user.id
  const { data: obra } = await servico
    .from('obras')
    .select('id, empresa_id')
    .eq('nome', `Obra mapa ${STAMP}`)
    .eq('modalidade', 'conserva')
    .single()
  const equipe = async (nome) =>
    (await servico.from('equipe').select('id').eq('obra_id', obra.id).eq('nome', nome).single())
      .data?.id
  const rmId = await equipe('ROÇADA MECANIZADA 01')
  const cqId = await equipe('CAPINA QUIMICA 01')
  if (!obra || !rmId || !cqId)
    throw new Error('Obra de conserva do e2e-local não encontrada para esse stamp')
  const tinha = (
    await servico
      .from('obra_permissoes')
      .select('user_id')
      .eq('obra_id', obra.id)
      .in('user_id', [aptId])
  ).data.length
  if (!tinha)
    await servico
      .from('obra_permissoes')
      .insert({ obra_id: obra.id, user_id: aptId, concedido_por: admId })
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${cond ? '' : ` — ${info}`}`)
    if (!cond) falhas++
  }
  try {
    await provarGrupo({
      c,
      ids: { obra: obra.id, apt: aptId, admA: admId, rm: { id: rmId }, cq: { id: cqId } },
      admin: {
        servico,
        capacidade: async (ligada) => {
          await servico
            .from('empresa_capacidade')
            .upsert({ empresa_id: obra.empresa_id, chave: 'equipes_em_grupo', valor: ligada })
        }
      },
      check
    })
  } finally {
    if (!tinha)
      await servico.from('obra_permissoes').delete().eq('obra_id', obra.id).eq('user_id', aptId)
    await servico
      .from('empresa_capacidade')
      .delete()
      .eq('empresa_id', obra.empresa_id)
      .eq('chave', 'equipes_em_grupo')
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
  process.exit(falhas ? 1 : 0)
}
