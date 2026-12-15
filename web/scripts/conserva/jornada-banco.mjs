// Abertura de jornada das equipes (migração 0122) no banco: a capacidade, quem abre (a conta da equipe e a do
// encarregado), a correção no dia, as recusas, a selfie como foto 'jornada', a página do escritório (jornadas_do_dia)
// e o efetivo que o diário propõe.
//
// O e2e-local.mjs chama provarJornada na seção 11, com a obra de conserva e os usuários que ele cria. Sozinho, usa a
// obra de conserva e as contas que uma execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… JORNADA_STAMP=<stamp> \
//   JORNADA_EMP_A=<4 do id da empresa> JORNADA_EMP_B=<4 da outra empresa> node scripts/conserva/jornada-banco.mjs
// O que o usuário não pode fazer (ligar a capacidade, ligar a equipe à conta) vai pelo psql do contêiner local.
// Grava só na obra de teste e desfaz o que cria.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/**
 * @param {object} ctx
 * @param {Record<'apt'|'admA'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {() => import('@supabase/supabase-js').SupabaseClient} ctx.anonimo  cliente sem login
 * @param {{ obra: string, obraComum: string, empresa: string, apt: string, rm: { id: string, frente_id: string, encarregado_id: string }, cq: { id: string } }} ctx.ids
 * @param {{ capacidade: (ligada: boolean) => Promise<void>, equipeDaConta: (equipe: string, user: string|null) => Promise<void>,
 *   encarregadoDaConta: (enc: string, user: string|null) => Promise<void>, acesso: (obra: string, user: string, dar: boolean) => Promise<void>,
 *   limpar: (obra: string, fotoAppUuid: string) => Promise<void> }} ctx.admin
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarJornada({ c, anonimo, ids, admin, check }) {
  const { apt, admA, cli, admB } = c
  const { obra: OM, obraComum, empresa, rm, cq } = ids
  const motivo = (r) => r.error?.message ?? 'passou'
  const padraoRm = [
    { categoria: 'mao_de_obra', descricao: 'Encarregado', quantidade: 1 },
    { categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 8 },
    { categoria: 'equipamento', descricao: 'Trator roçadeira', quantidade: 1 }
  ]
  const antesRm =
    (
      await admA
        .from('obra_frente_recurso')
        .select('categoria, descricao, quantidade, vinculo')
        .eq('frente_id', rm.frente_id)
        .order('ordem')
    ).data ?? []
  const salvarPadrao = await admA.rpc('conserva_frente_recursos_salvar', {
    _frente_id: rm.frente_id,
    _recursos: padraoRm
  })
  await admin.equipeDaConta(rm.id, ids.apt)
  await admin.acesso(obraComum, ids.apt, true)
  // o dia de hoje em Brasília (o banco usa o mesmo fuso)
  const hojeSP = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const diaMenos = (n) =>
    new Date(Date.parse(`${hojeSP}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
  const jornadaId = crypto.randomUUID()
  const fotoUuid = crypto.randomUUID()
  const efetivo = [
    { categoria: 'mao_de_obra', descricao: 'Encarregado', quantidade: 1, padrao: 1 },
    { categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 6, padrao: 8 },
    { categoria: 'equipamento', descricao: 'Trator roçadeira', quantidade: 1, padrao: 1 }
  ]
  const jor = (extra = {}) => ({
    id: jornadaId,
    obra_id: OM,
    equipe_id: rm.id,
    data: hojeSP,
    aberta_em: new Date().toISOString(),
    efetivo,
    foto_app_uuid: fotoUuid,
    lat: -16.7,
    lng: -49.3,
    local_texto: 'km 196,4',
    ...extra
  })
  // o envio é em lote (a fila do aparelho): uma jornada por vez aqui, a aceita ou o motivo da recusa
  const abrir = async (cl, j) => {
    const r = await cl.rpc('campo_sync_jornada', { _jornadas: [j] })
    if (r.error) return { erro: r.error.message }
    return r.data.aceitos[0] ?? { erro: r.data.rejeitados[0]?.motivo }
  }
  const ler = async (cl, obra = OM) => {
    const r = await cl.rpc('campo_jornada', { _obra_id: obra })
    return r.error ? { erro: r.error.message } : r.data
  }
  const dia = (cl, data = hojeSP) => cl.rpc('jornadas_do_dia', { _obra_id: OM, _data: data })

  try {
    await admin.capacidade(false)
    const lerDesligada = await ler(apt)
    const abrirDesligada = await abrir(apt, jor())
    const diaDesligada = await dia(admA)
    await admin.capacidade(true)
    const lerApt = await ler(apt)
    const lerAdm = await ler(admA)
    const lerObraComum = await ler(apt, obraComum)
    const aberta = await abrir(apt, jor())
    const repetida = await abrir(apt, jor({ id: crypto.randomUUID() }))
    const efetivoCorrigido = efetivo.map((x) =>
      x.descricao === 'Roçador' ? { ...x, quantidade: 7 } : x
    )
    const corrigida = await abrir(apt, jor({ efetivo: efetivoCorrigido }))
    const ruins = []
    for (const j of [
      jor({ id: crypto.randomUUID(), equipe_id: cq.id }),
      jor({ id: crypto.randomUUID(), data: diaMenos(-1) }),
      jor({ id: crypto.randomUUID(), data: diaMenos(4) }),
      jor({ efetivo: [{ categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 1.5 }] }),
      jor({ efetivo: [{ categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: -1 }] }),
      jor({ efetivo: [] })
    ])
      ruins.push(await abrir(apt, j))
    const doAdm = await abrir(admA, jor())
    const deB = await abrir(admB, jor())
    const anon = await anonimo().rpc('campo_sync_jornada', { _jornadas: [jor()] })
    // a recusa de uma não segura a outra do mesmo lote
    const lote = await apt.rpc('campo_sync_jornada', {
      _jornadas: [
        jor({ id: crypto.randomUUID(), equipe_id: cq.id }),
        jor({ efetivo: efetivoCorrigido })
      ]
    })
    const gravarDireto = await admA
      .from('equipe_jornada')
      .insert({ ...jor({ id: crypto.randomUUID(), data: diaMenos(1) }) })
      .select('id')
    const lerDireto = await admA.from('equipe_jornada').select('id, efetivo').eq('id', jornadaId)
    const lerDiretoB = await admB.from('equipe_jornada').select('id').eq('id', jornadaId)
    // a selfie: foto 'jornada' sem demanda, ligada à jornada pelo app_uuid (as filas do aparelho chegam em qualquer ordem)
    const selfie = await apt.rpc('campo_registrar_foto', {
      _meta: {
        app_uuid: fotoUuid,
        obra_id: OM,
        storage_key: `${empresa}/${OM}/jornada/${fotoUuid}.jpg`,
        mime: 'image/jpeg',
        papel: 'jornada'
      }
    })
    const selfieOutraObra = await apt.rpc('campo_registrar_foto', {
      _meta: {
        app_uuid: crypto.randomUUID(),
        obra_id: obraComum,
        storage_key: `${empresa}/${obraComum}/jornada/x.jpg`,
        papel: 'jornada'
      }
    })
    // a conta do encarregado abre a jornada das equipes dele (a de outra equipe fica de fora)
    await admin.equipeDaConta(rm.id, null)
    await admin.encarregadoDaConta(rm.encarregado_id, ids.apt)
    const lerEnc = await ler(apt)
    const eqsEnc =
      (
        await admA
          .from('equipe')
          .select('id')
          .eq('obra_id', OM)
          .eq('encarregado_id', rm.encarregado_id)
          .eq('ativo', true)
          .eq('is_sistema', false)
      ).data ?? []
    const outraEq = (
      await admA
        .from('equipe')
        .select('id')
        .eq('obra_id', OM)
        .eq('ativo', true)
        .neq('encarregado_id', rm.encarregado_id)
        .limit(1)
    ).data?.[0]
    const encOutra = outraEq
      ? await abrir(apt, jor({ id: crypto.randomUUID(), equipe_id: outraEq.id }))
      : {
          erro: 'Só a conta da equipe ou do encarregado dela abre a jornada (sem outra equipe na obra)'
        }
    await admin.encarregadoDaConta(rm.encarregado_id, null)

    const dAdm = await dia(admA)
    const dApt = await dia(apt)
    const dCli = await dia(cli)
    const dB = await dia(admB)
    const dAnon = await dia(anonimo())
    const diario = await admA.rpc('diario_montar', { _obra_id: OM, _data: hojeSP })
    const internas = await Promise.all([
      admA.rpc('fn_obra_jornada', { _obra_id: OM }),
      admA.rpc('fn_equipe_padrao', { _equipe_id: rm.id })
    ])
    const doDia = (dAdm.data?.equipes ?? []).find((e) => e.equipe_id === rm.id)
    const noDiario = (diario.data?.equipes_da_obra ?? []).find((e) => e.equipe_id === rm.id)
    const fotoDiario = (diario.data?.fotos ?? []).find((f) => f.foto_id === selfie.data?.id)

    check(
      'abertura de jornada: sem a capacidade o app não mostra, o envio é recusado e a página não abre; com ela, a conta da equipe vê a dela com o padrão do tipo, na obra de conserva e só nela; a conta de escritório não abre',
      lerDesligada?.ligado === false &&
        /não registra a abertura/.test(abrirDesligada?.erro ?? '') &&
        /não registra a abertura/.test(motivo(diaDesligada)) &&
        !salvarPadrao.error &&
        lerApt?.ligado === true &&
        lerApt?.hoje === hojeSP &&
        lerApt?.equipes?.length === 1 &&
        lerApt.equipes[0].equipe_id === rm.id &&
        lerApt.equipes[0].padrao?.length === 3 &&
        Number(lerApt.equipes[0].padrao[1].quantidade) === 8 &&
        lerApt.equipes[0].jornada === null &&
        lerAdm?.ligado === false &&
        lerObraComum?.ligado === false,
      JSON.stringify({
        lerDesligada,
        abrirDesligada,
        diaDesligada: motivo(diaDesligada),
        salvarPadrao: motivo(salvarPadrao),
        lerApt,
        lerAdm,
        lerObraComum
      })
    )
    check(
      'abertura de jornada: a equipe abre e corrige no dia (uma por equipe e dia, vale o último efetivo); equipe que não é da conta, data futura ou vencida (3 dias), quantidade fracionada ou negativa e efetivo vazio são recusados; escritório, outra empresa e sem login não abrem; a tabela é fechada para gravação',
      aberta?.id === jornadaId &&
        aberta?.corrigida_em === null &&
        repetida?.id === jornadaId &&
        repetida?.corrigida_em === null &&
        corrigida?.id === jornadaId &&
        !!corrigida?.corrigida_em &&
        Number(corrigida?.efetivo?.[1]?.quantidade) === 7 &&
        Number(corrigida?.efetivo?.[1]?.padrao) === 8 &&
        /Só a conta da equipe/.test(ruins[0]?.erro ?? '') &&
        /data é futura/.test(ruins[1]?.erro ?? '') &&
        /prazo de envio/.test(ruins[2]?.erro ?? '') &&
        /número inteiro/.test(ruins[3]?.erro ?? '') &&
        /número inteiro/.test(ruins[4]?.erro ?? '') &&
        /Informe o efetivo/.test(ruins[5]?.erro ?? '') &&
        /Só a conta da equipe/.test(doAdm?.erro ?? '') &&
        !!deB?.erro &&
        !!anon.error &&
        lote.data?.aceitos?.length === 1 &&
        lote.data.aceitos[0].id === jornadaId &&
        lote.data?.rejeitados?.length === 1 &&
        /Só a conta da equipe/.test(lote.data.rejeitados[0].motivo) &&
        !!gravarDireto.error &&
        lerDireto.data?.length === 1 &&
        (lerDiretoB.data ?? []).length === 0,
      JSON.stringify({
        aberta: aberta?.id ?? aberta,
        repetida: repetida?.corrigida_em ?? repetida,
        corrigida: corrigida?.corrigida_em ?? corrigida,
        ruins: ruins.map((r) => r?.erro ?? 'passou'),
        doAdm,
        deB,
        anon: anon.error?.code ?? 'passou',
        lote: lote.error?.message ?? lote.data,
        gravarDireto: gravarDireto.error?.code ?? 'gravou',
        lerDireto: lerDireto.data?.length ?? lerDireto.error?.code,
        lerDiretoB: lerDiretoB.data?.length ?? lerDiretoB.error?.code
      })
    )
    check(
      'abertura de jornada: o encarregado vê e abre as das equipes dele; a selfie entra como foto da jornada (só em obra que registra); a página lê as equipes do dia (só o escritório da obra); o diário usa o efetivo lançado e oferece a selfie; as funções internas ficam fechadas',
      lerEnc?.ligado === true &&
        lerEnc.equipes.length === eqsEnc.length &&
        lerEnc.equipes.find((e) => e.equipe_id === rm.id)?.jornada?.id === jornadaId &&
        /Só a conta da equipe/.test(encOutra?.erro ?? '') &&
        !selfie.error &&
        selfie.data?.duplicada === false &&
        /não registra a abertura/.test(motivo(selfieOutraObra)) &&
        !dAdm.error &&
        doDia?.jornada?.id === jornadaId &&
        doDia?.jornada?.foto?.id === selfie.data?.id &&
        doDia?.padrao?.length === 3 &&
        /Sem permissão para ver a jornada/.test(motivo(dApt)) &&
        /Sem permissão para ver a jornada/.test(motivo(dCli)) &&
        /Sem permissão para ver a jornada/.test(motivo(dB)) &&
        !!dAnon.error &&
        !diario.error &&
        noDiario?.jornada?.id === jornadaId &&
        noDiario?.sugerida === true &&
        noDiario?.sem_jornada === false &&
        noDiario?.recursos?.length === 3 &&
        Number(noDiario.recursos.find((r) => r.descricao === 'Roçador')?.quantidade) === 7 &&
        /Abertura de jornada/.test(fotoDiario?.servico ?? '') &&
        internas.every((r) => !!r.error),
      JSON.stringify({
        lerEnc: lerEnc?.equipes?.length ?? lerEnc,
        eqsEnc: eqsEnc.length,
        encOutra,
        selfie: selfie.error?.message ?? selfie.data,
        selfieOutraObra: motivo(selfieOutraObra),
        dAdm: motivo(dAdm),
        doDia: doDia?.jornada?.foto ?? null,
        dApt: motivo(dApt),
        dCli: motivo(dCli),
        dB: motivo(dB),
        dAnon: dAnon.error?.code ?? 'passou',
        diario: motivo(diario),
        noDiario: noDiario && {
          jornada: noDiario.jornada?.id,
          sugerida: noDiario.sugerida,
          sem: noDiario.sem_jornada,
          rec: noDiario.recursos
        },
        fotoDiario: fotoDiario?.servico ?? null,
        internas: internas.map((r) => r.error?.code ?? 'passou')
      })
    )
  } finally {
    await admin.capacidade(false)
    await admin.limpar(OM, fotoUuid)
    await admin.equipeDaConta(rm.id, null)
    await admin.encarregadoDaConta(rm.encarregado_id, null)
    await admin.acesso(obraComum, ids.apt, false)
    await admA.rpc('conserva_frente_recursos_salvar', {
      _frente_id: rm.frente_id,
      _recursos: antesRm
    })
  }
}

// ── sozinho, sobre as fixtures do banco local ──
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { createClient } = await import('@supabase/supabase-js')
  const URL = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:55321'
  const ANON = process.env.VITE_SUPABASE_ANON_KEY
  const STAMP = process.env.JORNADA_STAMP
  const EA = process.env.JORNADA_EMP_A
  const EB = process.env.JORNADA_EMP_B
  const SENHA = process.env.E2E_PASSWORD ?? 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
  if (!ANON || !STAMP || !EA || !EB) {
    throw new Error(
      'VITE_SUPABASE_ANON_KEY, JORNADA_STAMP, JORNADA_EMP_A e JORNADA_EMP_B são obrigatórios'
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
      {
        input: q,
        encoding: 'utf8'
      }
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
  const obraComum = sql(`select id from obras where nome = ${lit(`Obra E2E ${STAMP}`)}`)
  const linha = (nome) =>
    sql(
      `select id, frente_id, encarregado_id from equipe where obra_id = ${lit(obra)} and nome = ${lit(nome)}`
    ).split('|')
  const [rmId, rmFrente, rmEnc] = linha('ROÇADA MECANIZADA 01')
  const [cqId] = linha('CAPINA QUIMICA 01')
  if (!obra || !rmId || !cqId)
    throw new Error('Obra de conserva do e2e-local não encontrada para esse stamp')
  // a conta de campo precisa da obra de conserva (o e2e-local dá e tira o acesso em volta da chamada)
  const tinhaAcesso =
    sql(
      `select count(*) from obra_permissoes where obra_id = ${lit(obra)} and user_id = ${lit(aptId)}`
    ) !== '0'
  if (!tinhaAcesso)
    sql(
      `insert into obra_permissoes (obra_id, user_id, concedido_por) values (${lit(obra)}, ${lit(aptId)}, ${lit(aptId)})`
    )
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${cond ? '' : ` — ${info}`}`)
    if (!cond) falhas++
  }
  await provarJornada({
    c,
    anonimo,
    ids: {
      obra,
      obraComum,
      empresa,
      apt: aptId,
      rm: { id: rmId, frente_id: rmFrente, encarregado_id: rmEnc },
      cq: { id: cqId }
    },
    admin: {
      capacidade: async (ligada) => {
        sql(`insert into empresa_capacidade (empresa_id, chave, valor) values (${lit(empresa)}, 'jornada_equipes', '${ligada}'::jsonb)
             on conflict (empresa_id, chave) do update set valor = excluded.valor`)
      },
      equipeDaConta: async (equipe, user) => {
        sql(`update equipe set user_id = ${lit(user)} where id = ${lit(equipe)}`)
      },
      encarregadoDaConta: async (enc, user) => {
        sql(`update encarregado set user_id = ${lit(user)} where id = ${lit(enc)}`)
      },
      acesso: async (o, user, dar) => {
        sql(
          dar
            ? `insert into obra_permissoes (obra_id, user_id, concedido_por) values (${lit(o)}, ${lit(user)}, ${lit(user)}) on conflict (obra_id, user_id) do nothing`
            : `delete from obra_permissoes where obra_id = ${lit(o)} and user_id = ${lit(user)}`
        )
      },
      limpar: async (o, foto) => {
        sql(
          `delete from acompanhamento_foto where app_uuid = ${lit(foto)}; delete from equipe_jornada where obra_id = ${lit(o)}`
        )
      }
    },
    check
  })
  if (!tinhaAcesso)
    sql(`delete from obra_permissoes where obra_id = ${lit(obra)} and user_id = ${lit(aptId)}`)
  console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
  process.exit(falhas ? 1 : 0)
}
