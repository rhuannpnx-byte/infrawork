// Abertura de jornada das equipes (migrações 0122 e 0123) no banco: a capacidade, quem abre (a conta da equipe e a do
// encarregado), a correção no dia, as recusas, a selfie como foto 'jornada', a página do escritório (jornadas_do_dia),
// o efetivo que o diário propõe e o escritório lançando, editando e excluindo a jornada, com o histórico.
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

/**
 * O escritório (migração 0123): lança pelo web a jornada da equipe que não abriu, edita a que veio do app (efetivo,
 * hora, local e a selfie, trocada por uma foto enviada; a antiga sai), remove a foto e exclui; o histórico guarda cada
 * mudança, do app e do escritório. Só quem gere o acompanhamento da obra; a conta da equipe, o cliente, outra
 * empresa e sem login não. Usa o engenheiro (não o adm): a troca da selfie passa pela regra de foto dele.
 *
 * @param {object} ctx
 * @param {Record<'apt'|'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {() => import('@supabase/supabase-js').SupabaseClient} ctx.anonimo
 * @param {{ obra: string, empresa: string, apt: string, eng: string, rm: { id: string }, cq: { id: string } }} ctx.ids
 * @param {{ capacidade: (ligada: boolean) => Promise<void>, equipeDaConta: (equipe: string, user: string|null) => Promise<void>,
 *   acesso: (obra: string, user: string, dar: boolean) => Promise<void>, limparFotos: (keys: string[], appUuids: string[]) => Promise<void> }} ctx.admin
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarJornadaEscritorio({ c, anonimo, ids, admin, check }) {
  const { apt, admA, eng, cli, admB } = c
  const { obra: OM, empresa, rm, cq } = ids
  const motivo = (r) => r.error?.message ?? 'passou'
  const hojeSP = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const D = new Date(Date.parse(`${hojeSP}T12:00:00Z`) - 2 * 86_400_000).toISOString().slice(0, 10)
  const amanha = new Date(Date.parse(`${hojeSP}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  const pasta = `${empresa}/${OM}/jornada`
  const keys = [`${pasta}/${crypto.randomUUID()}.jpg`, `${pasta}/${crypto.randomUUID()}.jpg`]
  const fotoApp = crypto.randomUUID()
  const jpeg = new Blob(
    [Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9])],
    {
      type: 'image/jpeg'
    }
  )
  const salvar = (cl, j) => cl.rpc('jornada_salvar', { _obra_id: OM, _jornada: j })
  const dia = (data) => admA.rpc('jornadas_do_dia', { _obra_id: OM, _data: data })
  const daEquipe = async (data, equipe) =>
    ((await dia(data)).data?.equipes ?? []).find((e) => e.equipe_id === equipe)?.jornada ?? null
  const historico = async (cl, jornada) =>
    (
      await cl
        .from('equipe_jornada_historico')
        .select('acao, origem, por, por_nome, antes, depois')
        .eq('jornada_id', jornada)
        .order('em')
    ).data ?? []
  const efetivoCq = [
    { categoria: 'mao_de_obra', descricao: 'Aplicador', quantidade: 3, padrao: 4 },
    { categoria: 'equipamento', descricao: 'Pulverizador', quantidade: 1, padrao: 1 }
  ]
  const efetivoRm = [
    { categoria: 'mao_de_obra', descricao: 'Encarregado', quantidade: 1, padrao: 1 },
    { categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 8, padrao: 8 }
  ]
  const ids0 = { cqD: null, rmHoje: null }

  try {
    await admin.capacidade(true)
    await admin.acesso(OM, ids.eng, true)
    await admin.equipeDaConta(rm.id, ids.apt)
    // o que uma rodada anterior deixou nessas equipes e dias sai pelo próprio escritório
    for (const [data, eq] of [
      [D, cq.id],
      [hojeSP, rm.id]
    ]) {
      const j = await daEquipe(data, eq)
      if (j) await admA.rpc('jornada_excluir', { _jornada_id: j.id })
    }
    const subidas = await Promise.all(
      keys.map((k) =>
        eng.storage.from('acompanhamento-fotos').upload(k, jpeg, { contentType: 'image/jpeg' })
      )
    )

    // lançar a jornada de quem não abriu, com a foto enviada
    const lancada = await salvar(eng, {
      equipe_id: cq.id,
      data: D,
      hora: '07:10',
      efetivo: efetivoCq,
      local_texto: 'BR-452 km 200',
      foto: { storage_key: keys[0], width: 4, height: 3, size_bytes: jpeg.size }
    })
    ids0.cqD = lancada.data?.id ?? null
    const ruins = await Promise.all([
      salvar(eng, { equipe_id: cq.id, data: diaAntes(D, 1), efetivo: efetivoCq }),
      salvar(eng, { equipe_id: cq.id, data: amanha, hora: '07:00', efetivo: efetivoCq }),
      salvar(eng, { equipe_id: cq.id, data: diaAntes(D, 1), hora: '7h', efetivo: efetivoCq }),
      salvar(eng, {
        equipe_id: cq.id,
        data: diaAntes(D, 1),
        hora: '07:00',
        efetivo: [{ categoria: 'mao_de_obra', descricao: 'Aplicador', quantidade: 2.5 }]
      }),
      salvar(eng, {
        equipe_id: cq.id,
        data: diaAntes(D, 1),
        hora: '07:00',
        efetivo: efetivoCq,
        foto: { storage_key: `${empresa}/${OM}/demanda/x.jpg` }
      }),
      salvar(eng, {
        equipe_id: cq.id,
        data: diaAntes(D, 1),
        hora: '07:00',
        efetivo: efetivoCq,
        foto: { storage_key: `${pasta}/nao-subiu.jpg` }
      }),
      salvar(eng, {
        equipe_id: cq.id,
        data: diaAntes(D, 1),
        hora: '07:00',
        efetivo: efetivoCq,
        foto: { storage_key: keys[0] }
      }),
      salvar(eng, { equipe_id: crypto.randomUUID(), data: D, hora: '07:00', efetivo: efetivoCq })
    ])
    const recusas = await Promise.all([
      salvar(cli, { equipe_id: cq.id, data: D, hora: '07:00', efetivo: efetivoCq }),
      salvar(apt, { equipe_id: cq.id, data: D, hora: '07:00', efetivo: efetivoCq }),
      salvar(admB, { equipe_id: cq.id, data: D, hora: '07:00', efetivo: efetivoCq }),
      anonimo().rpc('jornada_salvar', {
        _obra_id: OM,
        _jornada: { equipe_id: cq.id, data: D, hora: '07:00', efetivo: efetivoCq }
      }),
      admB.rpc('jornada_excluir', { _jornada_id: ids0.cqD }),
      cli.rpc('jornada_excluir', { _jornada_id: ids0.cqD })
    ])

    // a equipe abre no app; o escritório edita (efetivo, hora, local e a selfie); a equipe corrige depois
    const aberta = await apt.rpc('campo_sync_jornada', {
      _jornadas: [
        {
          id: crypto.randomUUID(),
          obra_id: OM,
          equipe_id: rm.id,
          data: hojeSP,
          aberta_em: new Date(Date.now() - 60_000).toISOString(),
          efetivo: efetivoRm,
          foto_app_uuid: fotoApp,
          local_texto: 'km 196,4'
        }
      ]
    })
    const rmJ = aberta.data?.aceitos?.[0]
    ids0.rmHoje = rmJ?.id ?? null
    const selfieApp = await apt.rpc('campo_registrar_foto', {
      _meta: {
        app_uuid: fotoApp,
        obra_id: OM,
        storage_key: `${pasta}/${fotoApp}.jpg`,
        mime: 'image/jpeg',
        papel: 'jornada'
      }
    })
    const efetivoEditado = efetivoRm.map((l) =>
      l.descricao === 'Roçador' ? { ...l, quantidade: 6 } : l
    )
    const editada = await salvar(eng, {
      equipe_id: rm.id,
      data: hojeSP,
      hora: '00:01',
      efetivo: efetivoEditado,
      local_texto: 'BR-452 km 197',
      foto: { storage_key: keys[1], width: 4, height: 3 }
    })
    const semMudanca = await salvar(eng, {
      equipe_id: rm.id,
      data: hojeSP,
      hora: '00:01',
      efetivo: efetivoEditado,
      local_texto: 'BR-452 km 197'
    })
    const fotoAppDepois = (
      await admA.from('acompanhamento_foto').select('excluida_em').eq('app_uuid', fotoApp)
    ).data?.[0]
    const corrigidaApp = await apt.rpc('campo_sync_jornada', {
      _jornadas: [
        {
          id: ids0.rmHoje,
          obra_id: OM,
          equipe_id: rm.id,
          data: hojeSP,
          aberta_em: new Date().toISOString(),
          efetivo: efetivoRm.map((l) => (l.descricao === 'Roçador' ? { ...l, quantidade: 7 } : l))
        }
      ]
    })
    const rmDepois = await daEquipe(hojeSP, rm.id)
    const diario = await admA.rpc('diario_montar', { _obra_id: OM, _data: hojeSP })
    const fotosDiario = (diario.data?.fotos ?? []).filter((f) => f.papel === 'jornada')

    // remover a foto, o histórico e a exclusão
    const semFoto = await salvar(eng, {
      equipe_id: cq.id,
      data: D,
      efetivo: efetivoCq,
      remover_foto: true
    })
    const foto0 = (
      await admA.from('acompanhamento_foto').select('excluida_em').eq('storage_key', keys[0])
    ).data?.[0]
    const histRm = await historico(admA, ids0.rmHoje)
    const histRmB = await historico(admB, ids0.rmHoje)
    const gravarHist = await admA
      .from('equipe_jornada_historico')
      .insert({
        jornada_id: ids0.rmHoje,
        obra_id: OM,
        data: hojeSP,
        acao: 'editada',
        origem: 'web'
      })
      .select('id')
    const excluida = await eng.rpc('jornada_excluir', { _jornada_id: ids0.cqD })
    const cqDepois = await daEquipe(D, cq.id)
    const histCq = await historico(admA, ids0.cqD)
    const internas = await Promise.all([
      eng.rpc('fn_jornada_efetivo', { _ef: efetivoCq }),
      eng.rpc('fn_equipe_jornada_historico')
    ])
    const engNome = lancada.data?.aberta_por

    check(
      'jornada pelo escritório: quem gere o acompanhamento lança a jornada de quem não abriu, com a hora, o local e a foto enviada (origem escritório); sem hora, data futura, hora inválida, quantidade fracionada, foto fora da pasta da jornada, que não subiu ou já registrada e equipe de outra obra são recusados; cliente, conta da equipe, outra empresa e sem login não lançam nem excluem',
      subidas.every((r) => !r.error) &&
        !lancada.error &&
        lancada.data?.origem === 'web' &&
        lancada.data?.hora === '07:10' &&
        lancada.data?.local_texto === 'BR-452 km 200' &&
        lancada.data?.foto?.storage_key === keys[0] &&
        !!engNome &&
        lancada.data?.editada_em === null &&
        /Informe a hora/.test(motivo(ruins[0])) &&
        /data é futura/.test(motivo(ruins[1])) &&
        /HH:MM/.test(motivo(ruins[2])) &&
        /número inteiro/.test(motivo(ruins[3])) &&
        /pasta da jornada/.test(motivo(ruins[4])) &&
        /não chegou ao armazenamento/.test(motivo(ruins[5])) &&
        /já está registrada/.test(motivo(ruins[6])) &&
        /outra obra/.test(motivo(ruins[7])) &&
        recusas.every((r) => !!r.error) &&
        /Sem permissão/.test(motivo(recusas[0])) &&
        /Sem permissão/.test(motivo(recusas[1])),
      JSON.stringify({
        subidas: subidas.map((r) => r.error?.message ?? 'ok'),
        lancada: motivo(lancada) === 'passou' ? lancada.data : motivo(lancada),
        ruins: ruins.map(motivo),
        recusas: recusas.map(motivo)
      })
    )
    check(
      'jornada pelo escritório: o engenheiro edita a que veio do app (efetivo, hora, local e a selfie trocada: a do app sai); salvar sem mudança não conta como edição; a correção do app depois vale para o efetivo e mantém a hora do escritório; o diário oferece só a selfie atual',
      !aberta.error &&
        !!rmJ?.id &&
        rmJ.origem === 'app' &&
        !selfieApp.error &&
        !editada.error &&
        editada.data?.origem === 'app' &&
        editada.data?.hora === '00:01' &&
        editada.data?.local_texto === 'BR-452 km 197' &&
        Number(editada.data?.efetivo?.[1]?.quantidade) === 6 &&
        editada.data?.foto?.storage_key === keys[1] &&
        editada.data?.editada_por === engNome &&
        !!editada.data?.editada_em &&
        !semMudanca.error &&
        semMudanca.data?.editada_em === editada.data?.editada_em &&
        !!fotoAppDepois?.excluida_em &&
        !corrigidaApp.error &&
        corrigidaApp.data?.aceitos?.length === 1 &&
        rmDepois?.hora === '00:01' &&
        Number(rmDepois?.efetivo?.[1]?.quantidade) === 7 &&
        rmDepois?.foto?.storage_key === keys[1] &&
        !diario.error &&
        fotosDiario.length === 1 &&
        fotosDiario[0].storage_key === keys[1],
      JSON.stringify({
        aberta: motivo(aberta),
        rmJ: rmJ?.origem,
        selfieApp: motivo(selfieApp),
        editada: motivo(editada) === 'passou' ? editada.data : motivo(editada),
        semMudanca: semMudanca.data?.editada_em ?? motivo(semMudanca),
        fotoAppDepois,
        corrigidaApp: corrigidaApp.error?.message ?? corrigidaApp.data,
        rmDepois: rmDepois && {
          hora: rmDepois.hora,
          ef: rmDepois.efetivo,
          foto: rmDepois.foto?.storage_key
        },
        diario: motivo(diario),
        fotosDiario: fotosDiario.map((f) => f.storage_key)
      })
    )
    check(
      'jornada pelo escritório: remover a foto tira a selfie (marcada como excluída); o histórico guarda abertura, edição e correção com a origem e quem fez, só para quem vê a obra, e é fechado para gravação; excluir tira a jornada do dia e fica no histórico; as funções internas ficam fechadas',
      !semFoto.error &&
        semFoto.data?.foto === null &&
        !!foto0?.excluida_em &&
        histRm.map((h) => `${h.acao}:${h.origem}`).join(',') ===
          'aberta:app,editada:web,corrigida:app' &&
        histRm[1]?.por === ids.eng &&
        histRm[1]?.por_nome === engNome &&
        histRm[1]?.antes?.local_texto === 'km 196,4' &&
        histRm[1]?.depois?.local_texto === 'BR-452 km 197' &&
        histRmB.length === 0 &&
        !!gravarHist.error &&
        !excluida.error &&
        excluida.data?.excluida === ids0.cqD &&
        cqDepois === null &&
        histCq.map((h) => h.acao).join(',') === 'lancada,editada,excluida' &&
        histCq[2]?.origem === 'web' &&
        !!histCq[2]?.antes &&
        internas.every((r) => !!r.error),
      JSON.stringify({
        semFoto: motivo(semFoto) === 'passou' ? semFoto.data?.foto : motivo(semFoto),
        foto0,
        histRm: histRm.map((h) => `${h.acao}:${h.origem}:${h.por === ids.eng ? 'eng' : h.por}`),
        histRmB: histRmB.length,
        gravarHist: gravarHist.error?.code ?? 'gravou',
        excluida: motivo(excluida),
        cqDepois: cqDepois?.id ?? null,
        histCq: histCq.map((h) => `${h.acao}:${h.origem}`),
        internas: internas.map((r) => r.error?.code ?? 'passou')
      })
    )
  } finally {
    for (const id of [ids0.cqD, ids0.rmHoje])
      if (id) await admA.rpc('jornada_excluir', { _jornada_id: id })
    await admin.limparFotos(keys, [fotoApp])
    await admin.equipeDaConta(rm.id, null)
    await admin.acesso(OM, ids.eng, false)
    await admin.capacidade(false)
  }
}

/** O dia `n` dias antes de `iso` (AAAA-MM-DD). */
function diaAntes(iso, n) {
  return new Date(Date.parse(`${iso}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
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
    eng: await entrar(`engenheiro.${STAMP}.${EA}@e2e.local`),
    admB: await entrar(`adm.${STAMP}.${EB}@e2e.local`)
  }
  const aptId = (await c.apt.auth.getUser()).data.user.id
  const engId = (await c.eng.auth.getUser()).data.user.id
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
  const engTinha =
    sql(
      `select count(*) from obra_permissoes where obra_id = ${lit(obra)} and user_id = ${lit(engId)}`
    ) !== '0'
  await provarJornadaEscritorio({
    c,
    anonimo,
    ids: { obra, empresa, apt: aptId, eng: engId, rm: { id: rmId }, cq: { id: cqId } },
    admin: {
      capacidade: async (ligada) => {
        sql(`insert into empresa_capacidade (empresa_id, chave, valor) values (${lit(empresa)}, 'jornada_equipes', '${ligada}'::jsonb)
             on conflict (empresa_id, chave) do update set valor = excluded.valor`)
      },
      equipeDaConta: async (equipe, user) => {
        sql(`update equipe set user_id = ${lit(user)} where id = ${lit(equipe)}`)
      },
      acesso: async (o, user, dar) => {
        if (engTinha && user === engId) return
        sql(
          dar
            ? `insert into obra_permissoes (obra_id, user_id, concedido_por) values (${lit(o)}, ${lit(user)}, ${lit(user)}) on conflict (obra_id, user_id) do nothing`
            : `delete from obra_permissoes where obra_id = ${lit(o)} and user_id = ${lit(user)}`
        )
      },
      // os arquivos saem pela API (o banco não deixa apagar do storage direto); o histórico, pelo psql
      limparFotos: async (keys, appUuids) => {
        await c.admA.storage.from('acompanhamento-fotos').remove(keys)
        sql(
          `delete from acompanhamento_foto where storage_key in (${keys.map(lit).join(',')}) or app_uuid in (${appUuids.map(lit).join(',')});
           delete from equipe_jornada_historico where obra_id = ${lit(obra)}`
        )
      }
    },
    check
  })
  await provarModoDaJornada({
    c,
    ids: { obra, apt: aptId, rm: { id: rmId, frente_id: rmFrente } },
    admin: {
      capacidade: async (ligada) => {
        sql(`insert into empresa_capacidade (empresa_id, chave, valor) values (${lit(empresa)}, 'jornada_equipes', '${ligada}'::jsonb)
             on conflict (empresa_id, chave) do update set valor = excluded.valor`)
      },
      equipeDaConta: async (equipe, user) => {
        sql(`update equipe set user_id = ${lit(user)} where id = ${lit(equipe)}`)
      },
      jornadaDoDia: async (equipe, data) => {
        const r = sql(
          `select json_build_object('id', id, 'efetivo', efetivo) from equipe_jornada where equipe_id = ${lit(equipe)} and data = ${lit(data)}`
        )
        return r ? JSON.parse(r) : null
      },
      excluirJornada: async (id) => {
        sql(`delete from equipe_jornada where id = ${lit(id)}`)
      }
    },
    check
  })
  sql(
    `delete from empresa_capacidade where empresa_id = ${lit(empresa)} and chave = 'jornada_equipes'`
  )
  if (!tinhaAcesso)
    sql(`delete from obra_permissoes where obra_id = ${lit(obra)} and user_id = ${lit(aptId)}`)
  console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
  process.exit(falhas ? 1 : 0)
}

/**
 * Item de padrão zero no tipo de equipe (migração 0126): a multifuncional que vem com a minicarregadeira ou com a
 * retroescavadeira cadastra a retro e o operador dela com zero. O tipo aceita zero (negativo não); o app recebe o item
 * em zero para lançar no dia; o diário de quem não abriu deixa o item em zero de fora, e o de quem abriu traz o que a
 * equipe lançou (a retro no lugar da minicarregadeira).
 *
 * @param {object} ctx
 * @param {Record<'apt'|'admA', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ obra: string, apt: string, rm: { id: string, frente_id: string } }} ctx.ids
 * @param {{ capacidade: (ligada: boolean) => Promise<void>, equipeDaConta: (equipe: string, user: string|null) => Promise<void>,
 *   jornadaDoDia: (equipe: string, data: string) => Promise<string|null>, excluirJornada: (id: string) => Promise<void> }} ctx.admin
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarItemZero({ c, ids, admin, check }) {
  const { apt, admA } = c
  const { obra: OM, rm } = ids
  const hojeSP = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const diaPassado = new Date(Date.parse(`${hojeSP}T12:00:00Z`) - 10 * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const antes =
    (
      await admA
        .from('obra_frente_recurso')
        .select('categoria, descricao, quantidade, vinculo')
        .eq('frente_id', rm.frente_id)
        .order('ordem')
    ).data ?? []
  const jornadaAntes = await admin.jornadaDoDia(rm.id, hojeSP)
  const comZero = [
    { categoria: 'mao_de_obra', descricao: 'Operador de minicarregadeira', quantidade: 1 },
    { categoria: 'mao_de_obra', descricao: 'Operador de retroescavadeira', quantidade: 0 },
    { categoria: 'equipamento', descricao: 'Minicarregadeira', quantidade: 1 },
    { categoria: 'equipamento', descricao: 'Retroescavadeira', quantidade: 0 }
  ]
  const doDiario = (r) =>
    (r.data?.equipes_da_obra ?? []).find((e) => e.equipe_id === rm.id)?.recursos ?? null
  const resumo = (l) => (l ?? []).map((x) => `${x.descricao}=${Number(x.quantidade)}`).join(', ')
  let aberta = null
  try {
    const negativo = await admA.rpc('conserva_frente_recursos_salvar', {
      _frente_id: rm.frente_id,
      _recursos: [{ categoria: 'equipamento', descricao: 'Retroescavadeira', quantidade: -1 }]
    })
    const salvo = await admA.rpc('conserva_frente_recursos_salvar', {
      _frente_id: rm.frente_id,
      _recursos: comZero
    })
    await admin.capacidade(true)
    await admin.equipeDaConta(rm.id, ids.apt)
    const lido = await apt.rpc('campo_jornada', { _obra_id: OM })
    const padrao = (lido.data?.equipes ?? []).find((e) => e.equipe_id === rm.id)?.padrao ?? []
    const semJornada = doDiario(
      await admA.rpc('diario_montar', { _obra_id: OM, _data: diaPassado })
    )
    const envio = await apt.rpc('campo_sync_jornada', {
      _jornadas: [
        {
          id: crypto.randomUUID(),
          obra_id: OM,
          equipe_id: rm.id,
          data: hojeSP,
          aberta_em: new Date().toISOString(),
          efetivo: [
            {
              categoria: 'mao_de_obra',
              descricao: 'Operador de minicarregadeira',
              quantidade: 0,
              padrao: 1
            },
            {
              categoria: 'mao_de_obra',
              descricao: 'Operador de retroescavadeira',
              quantidade: 1,
              padrao: 0
            },
            { categoria: 'equipamento', descricao: 'Minicarregadeira', quantidade: 0, padrao: 1 },
            { categoria: 'equipamento', descricao: 'Retroescavadeira', quantidade: 1, padrao: 0 }
          ],
          foto_app_uuid: crypto.randomUUID()
        }
      ]
    })
    aberta = envio.data?.aceitos?.[0]?.id ?? null
    const comJornada = doDiario(await admA.rpc('diario_montar', { _obra_id: OM, _data: hojeSP }))
    check(
      'item de padrão zero (0126): o tipo de equipe aceita zero e recusa negativo; o app recebe o item em zero para lançar; o diário de quem não abriu deixa o zero de fora e o de quem abriu traz a retroescavadeira lançada no lugar da minicarregadeira',
      !!negativo.error &&
        !salvo.error &&
        padrao.length === 4 &&
        padrao.filter((p) => Number(p.quantidade) === 0).length === 2 &&
        resumo(semJornada) === 'Operador de minicarregadeira=1, Minicarregadeira=1' &&
        !!aberta &&
        resumo(comJornada) === 'Operador de retroescavadeira=1, Retroescavadeira=1',
      JSON.stringify({
        negativo: negativo.error?.message ?? 'passou',
        salvo: salvo.error?.message ?? 'passou',
        padrao: resumo(padrao),
        semJornada: resumo(semJornada),
        envio: envio.error?.message ?? envio.data?.rejeitados ?? aberta,
        comJornada: resumo(comJornada)
      })
    )
  } finally {
    // o tipo de equipe volta primeiro (o resto da obra de teste depende dele)
    await admA.rpc('conserva_frente_recursos_salvar', {
      _frente_id: rm.frente_id,
      _recursos: antes
    })
    if (aberta && !jornadaAntes) await admin.excluirJornada(aberta)
    await admin.equipeDaConta(rm.id, null)
    await admin.capacidade(false)
  }
}

/**
 * Modo da abertura de jornada por tipo de equipe (migração 0127). `zero`: nada vem sugerido e a jornada toda em zero
 * é recusada. `automatica`: a composição é fixa, a equipe só tira a selfie e o banco grava a composição do tipo, seja
 * o que for que o app mande. Só quem gere o acompanhamento muda o modo.
 *
 * @param {object} ctx
 * @param {Record<'apt'|'admA'|'cli', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {{ obra: string, apt: string, rm: { id: string, frente_id: string } }} ctx.ids
 * @param {{ capacidade: (ligada: boolean) => Promise<void>, equipeDaConta: (equipe: string, user: string|null) => Promise<void>,
 *   jornadaDoDia: (equipe: string, data: string) => Promise<{ id: string, efetivo: unknown[] }|null>,
 *   excluirJornada: (id: string) => Promise<void> }} ctx.admin
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarModoDaJornada({ c, ids, admin, check }) {
  const { apt, admA, cli } = c
  const { obra: OM, rm } = ids
  const hojeSP = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const modo = (m) =>
    admA.rpc('conserva_tipo_salvar', { _obra_id: OM, _tipo: { id: rm.frente_id, jornada_modo: m } })
  const doApp = async () =>
    ((await apt.rpc('campo_jornada', { _obra_id: OM })).data?.equipes ?? []).find(
      (e) => e.equipe_id === rm.id
    )
  const enviar = async (id, efetivo) =>
    (
      await apt.rpc('campo_sync_jornada', {
        _jornadas: [
          {
            id,
            obra_id: OM,
            equipe_id: rm.id,
            data: hojeSP,
            aberta_em: new Date().toISOString(),
            efetivo,
            foto_app_uuid: crypto.randomUUID()
          }
        ]
      })
    ).data
  const resumo = (l) => (l ?? []).map((x) => `${x.descricao}=${Number(x.quantidade)}`).join(', ')
  const antes = await admin.jornadaDoDia(rm.id, hojeSP)
  let criada = null
  try {
    await admin.capacidade(true)
    await admin.equipeDaConta(rm.id, ids.apt)
    const padrao = (await doApp())?.padrao ?? []
    const invalido = await modo('qualquer')
    const semPermissao = await cli.rpc('conserva_tipo_salvar', {
      _obra_id: OM,
      _tipo: { id: rm.frente_id, jornada_modo: 'zero' }
    })
    // ── começa em zero ──
    const paraZero = await modo('zero')
    const modoZero = (await doApp())?.modo
    const idJornada = antes?.id ?? crypto.randomUUID()
    const tudoZero = await enviar(
      idJornada,
      padrao.map((p) => ({ ...p, quantidade: 0, padrao: Number(p.quantidade) }))
    )
    const comGente = await enviar(
      idJornada,
      padrao.map((p, i) => ({ ...p, quantidade: i === 0 ? 2 : 0, padrao: Number(p.quantidade) }))
    )
    criada = comGente?.aceitos?.[0]?.id ?? null
    const gravadaZero = resumo((await admin.jornadaDoDia(rm.id, hojeSP))?.efetivo)
    // ── só a selfie: o que o app mandar é trocado pela composição do tipo ──
    const paraFixa = await modo('automatica')
    const modoFixa = (await doApp())?.modo
    const fixa = await enviar(idJornada, [
      { categoria: 'mao_de_obra', descricao: 'Função que não existe', quantidade: 9, padrao: 0 }
    ])
    criada = fixa?.aceitos?.[0]?.id ?? criada
    const gravadaFixa = resumo((await admin.jornadaDoDia(rm.id, hojeSP))?.efetivo)
    check(
      'modo da jornada (0127): só quem gere muda e o modo inválido é recusado; em zero a jornada toda zerada é recusada e a informada entra; na composição fixa o banco grava a composição do tipo',
      !!invalido.error &&
        !!semPermissao.error &&
        !paraZero.error &&
        modoZero === 'zero' &&
        (tudoZero?.aceitos ?? []).length === 0 &&
        /zero/.test(tudoZero?.rejeitados?.[0]?.motivo ?? '') &&
        (comGente?.aceitos ?? []).length === 1 &&
        /=2/.test(gravadaZero) &&
        !paraFixa.error &&
        modoFixa === 'automatica' &&
        (fixa?.aceitos ?? []).length === 1 &&
        padrao.length > 0 &&
        gravadaFixa === resumo(padrao),
      JSON.stringify({
        invalido: invalido.error?.message ?? 'passou',
        semPermissao: semPermissao.error?.code ?? 'passou',
        modoZero,
        tudoZero,
        comGente,
        gravadaZero,
        modoFixa,
        fixa,
        gravadaFixa,
        padrao: resumo(padrao)
      })
    )
  } finally {
    await modo('padrao')
    if (criada && !antes) await admin.excluirJornada(criada)
    await admin.equipeDaConta(rm.id, null)
    await admin.capacidade(false)
  }
}
