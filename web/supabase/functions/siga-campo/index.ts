// POST /functions/v1/siga-campo — os módulos do SIGA no app de campo: Carreteiro e Parte Diária.
// O app fala só com esta função; ela é quem fala com o SIGA, com as regras portadas do Monito (_shared/monito).
// Toda ação leva `obra_id` (a obra do InfraWork, ligada a um projeto do SIGA) e exige: poder lançar na obra e
// estar ligado a um usuário do SIGA. O que esse usuário pode lá sai do perfil dele no cadastro do SIGA
// (_shared/siga-perfil.ts): administrador, chefe de equipe ou apoio de um chefe, e as permissões por método.
//   { acao: 'carreteiro_catalogo', dt? }                       obras do projeto, locais de carga e destinos
//   { acao: 'carreteiro_caminhoes', obra_siga_id, dt? }        chefe da obra na data e os caminhões dele: os de
//                                                              terceiro e os da frota própria (`proprio: true`),
//                                                              com a capacidade de carga de cada um
//   { acao: 'carreteiro_servicos', mve_id, dt? }               serviços do caminhão por contrato; cada um diz se
//                                                              trava o volume na capacidade do caminhão
//                                                              (`bloqueioCubagem`, `capacidadeCarga`)
//   { acao: 'carreteiro_pacote', dt? }                         tudo de uma vez, numa conexão, para uso sem sinal:
//                                                              obras, chefe e caminhões de cada obra, os serviços de
//                                                              cada caminhão com a vigência do contrato, locais de
//                                                              carga, destinos e os equipamentos de carga
//                                                              (_shared/siga-carreteiro-pacote.ts)
//   { acao: 'carreteiro_precheck', obra_siga_id, mve_id, dt? } as regras de cabeçalho, sem gravar
//   { acao: 'carreteiro_enviar', ficha }                       grava a ficha (ou simula, conforme o modo da obra).
//                                                              Na ficha sem NF a viagem pode levar o equipamento de
//                                                              carga (`equipamentoCargaId`), conferido contra o
//                                                              cadastro de MVE ativo do SIGA.
//                                                              Caminhão próprio: as viagens entram na linha do dia
//                                                              da Parte Diária; sem ela, a ficha fica guardada
//                                                              (`aguardandoParteDiaria`) e entra sozinha depois
//   { acao: 'carreteiro_pendentes', ids? }                     fichas de frota própria de quem chama que esperam a
//                                                              parte diária e as que o servidor não conseguiu gravar
// Parte Diária (_shared/siga-parte-diaria.ts), com os corpos das rotas do Monito mais `ok` e, nas leituras, `modo`:
//   { acao: 'parte_diaria_mves', dt? }                         equipamentos do chefe no mês, com o estado
//   { acao: 'parte_diaria_contexto', mve_id, dt? }             tudo que o formulário precisa e os bloqueios
//   { acao: 'parte_diaria_obras', mve_id? }                    obras do chefe no projeto ligado
//   { acao: 'parte_diaria_servicos', mve_id, obra_siga_id }    serviços do equipamento na obra
//   { acao: 'parte_diaria_equipes', obra_siga_id }             equipes do projeto da obra, com o encarregado
//   { acao: 'parte_diaria_pacote', dt?, versao? }              tudo de uma vez, para uso sem sinal. Com `versao: 2`:
//                                                              só os equipamentos com obra neste projeto e, de cada
//                                                              um, o que monta o contexto no aparelho
//                                                              (_shared/siga-parte-diaria-pacote.ts)
//   { acao: 'parte_diaria_enviar_mve', lancamento }            linhas do dia de máquina ou veículo (mvt_mve)
//   { acao: 'parte_diaria_enviar_epp', lancamento }            período de pequeno porte (mvt_equipamento_pequeno)
// Recusa de negócio: HTTP 4xx com { error: { code, message, viagemId?, linhaId?, campo?, details } }, como no Monito.
// Só insere no SIGA; alterar e excluir continua no SIGA web.

import { handlePreflight, json } from '../_shared/cors.ts'
import { resolveCaller } from '../_shared/auth.ts'
import { abrirSiga, consultar, motivoDoErroSiga, segredoParaCredencial, type ConexaoSiga } from '../_shared/siga.ts'
import {
  destinosDoProjeto,
  locaisDeCarga,
  obrasDoProjeto,
  servicosDoCaminhao
} from '../_shared/siga-carreteiro-catalogo.ts'
import { pacoteDoCarreteiro } from '../_shared/siga-carreteiro-pacote.ts'
import { comConexao, pool, withTransaction } from '../_shared/monito/ctx.ts'
import { fichaCarreteiroSchema } from '../_shared/monito/carreteiro-schema.ts'
import {
  autorizarObra,
  avaliarCabecalho,
  avisosContratoDuplicado,
  perfilDoCarreteiro
} from '../_shared/monito/carreteiro-cabecalho.ts'
import { prepararViagens } from '../_shared/monito/carreteiro-viagens.ts'
import { dataBR, hojeSP, valorFicha } from '../_shared/monito/carreteiro-regras.ts'
import { primeiroDiaDoMes, ultimoDiaDoMes } from '../_shared/monito/parte-diaria-regras.ts'
import {
  findFichaCarreteiroJaGravada,
  getCapacidadesCarga,
  getChefeObraNaData,
  getMveTp,
  getObraResumo,
  getPlacasMves,
  insertCarreteiro,
  insertViagensRodoviario,
  insertViagensUrbana,
  listLinhasDoDiaParaFicha,
  listMvesDoChefeNaData,
  nextCarreteiroFicha
} from '../_shared/monito/siga-db.ts'
import { listMvesParteDiaria } from '../_shared/monito/siga-parte-diaria-db.ts'
import { enviarFichaPropria, fichasPropriasDoUsuario, reprocessarFichasProprias } from '../_shared/siga-frota-propria.ts'
import { parteDiaria, type ModoModulo } from '../_shared/siga-parte-diaria.ts'

type Modo = ModoModulo

const recusa = (status: number, code: string, message: string, extra: { viagemId?: string; campo?: string } = {}) =>
  json({ error: { code, message, ...extra, details: extra } }, status)
const data = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : hojeSP())
const inteiro = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

/**
 * O caminhão tem, na data, serviço que trava o volume na capacidade de carga e não tem a capacidade no cadastro:
 * a frase para a conferência (null quando não é o caso).
 */
async function avisoSemCapacidade(con: ConexaoSiga, mveId: number, dt: string): Promise<string | null> {
  const travados = (await servicosDoCaminhao(con, mveId, dt)).filter((s) => s.bloqueioCubagem && !((s.capacidadeCarga ?? 0) > 0))
  if (travados.length === 0) return null
  const nomes = travados.map((s) => s.nome).join(', ')
  return `O caminhão está sem capacidade de carga no cadastro do SIGA. ${travados.length === 1 ? `O serviço ${nomes} usa` : `Os serviços ${nomes} usam`} a capacidade como volume e não ${travados.length === 1 ? 'pode ser lançado' : 'podem ser lançados'} até o cadastro ser acertado.`
}

Deno.serve(async (req) => {
  const pre = handlePreflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json({ error: { code: 'METODO', message: 'Use POST' } }, 405)
  let body: Record<string, unknown> = {}
  try {
    body = await req.json()
  } catch { /* sem corpo */ }
  const acao = String(body.acao ?? '')
  const obraId = String(body.obra_id ?? '')
  if (!obraId) return recusa(400, 'OBRA_NAO_INFORMADA', 'Informe a obra.')

  const ctx = await resolveCaller(req)
  if (ctx instanceof Response) return ctx
  const { caller, admin } = ctx

  // quem pode: lança produção na obra (a regra é a do banco, com a sessão do usuário)
  const { data: pode, error: podeErr } = await ctx.authed.rpc('pode_lancar_producao', { _obra_id: obraId })
  if (podeErr) return recusa(500, 'ERRO_INTERNO', podeErr.message)
  if (pode !== true) return recusa(403, 'SEM_PERMISSAO', 'Sem permissão para lançar nesta obra.')

  const { data: vinc } = await admin
    .from('integracao_obra')
    .select('integracao_id, externo_projeto_id, gravacao_carreteiro, gravacao_parte_diaria, integracao:integracao_id ( empresa_id, ativa )')
    .eq('obra_id', obraId)
    .maybeSingle()
  if (!vinc) return recusa(400, 'OBRA_SEM_VINCULO', 'Esta obra não está ligada a um projeto do SIGA.')
  const integracao = (vinc as unknown as { integracao: { empresa_id: string; ativa: boolean } | null }).integracao
  if (!integracao?.ativa) return recusa(400, 'SIGA_NAO_CONECTADO', 'O SIGA não está conectado para esta empresa.')
  const { data: tem } = await admin.rpc('empresa_tem', {
    _empresa_id: integracao.empresa_id,
    _chave: 'integracao_siga',
    _padrao: false
  })
  if (!tem) return recusa(403, 'SEM_INTEGRACAO', 'A integração com o SIGA não está habilitada para esta empresa.')
  const projeto = Number(vinc.externo_projeto_id)
  const modo = vinc.gravacao_carreteiro as Modo

  // quem lança é um usuário do SIGA: é o nome dele que vai gravado
  const { data: quem } = await admin
    .from('integracao_usuario')
    .select('externo_id, externo_nome, ativo')
    .eq('user_id', caller.id)
    .eq('integracao_id', vinc.integracao_id)
    .maybeSingle()
  if (!quem)
    return recusa(403, 'USUARIO_SEM_VINCULO', 'O seu usuário precisa estar ligado ao usuário do SIGA (Gerencial › Usuários).')
  if (!quem.ativo) return recusa(403, 'USUARIO_INATIVO', 'O seu usuário está inativo no SIGA.')
  const usuario = { sub: Number(quem.externo_id), nome: String(quem.externo_nome) }

  const { data: seg, error: segErr } = await admin
    .rpc('integracao_segredo', { _empresa_id: integracao.empresa_id, _tipo: 'siga' })
    .maybeSingle()
  if (segErr || !seg) return recusa(400, 'SIGA_NAO_CONECTADO', 'O SIGA não está conectado para esta empresa.')

  /** A obra do SIGA tem de ser do projeto ligado a esta obra do InfraWork. */
  const obraDoProjeto = async (obraSigaId: number): Promise<Response | null> => {
    const obra = await getObraResumo(obraSigaId)
    if (!obra) return recusa(404, 'OBRA_NAO_ENCONTRADA', `Obra ${obraSigaId} não encontrada.`)
    if (obra.projetoId !== projeto)
      return recusa(403, 'PROJETO_NAO_AUTORIZADO', 'A obra escolhida não é do projeto do SIGA ligado a esta obra.')
    return null
  }

  let con: ConexaoSiga | null = null
  try {
    con = await abrirSiga(segredoParaCredencial((seg as { segredo: string }).segredo))
    const conexao = con
    return await comConexao(conexao, async () => {
      if (acao === 'carreteiro_catalogo') {
        const [obras, locais, rodoviario, urbana] = [
          await obrasDoProjeto(conexao, projeto, await perfilDoCarreteiro(usuario.sub)),
          await locaisDeCarga(conexao, projeto),
          await destinosDoProjeto(conexao, projeto, 'rodoviario'),
          await destinosDoProjeto(conexao, projeto, 'urbana')
        ]
        return json({ ok: true, projeto_id: projeto, modo, hoje: hojeSP(), obras, locais_carga: locais, destinos_rodoviario: rodoviario, destinos_urbana: urbana })
      }

      if (acao === 'carreteiro_caminhoes') {
        const obraSiga = inteiro(body.obra_siga_id)
        if (!obraSiga) return recusa(400, 'OBRA_ID_INVALIDO', 'Informe a obra do SIGA.')
        const fora = await obraDoProjeto(obraSiga)
        if (fora) return fora
        const auth = await autorizarObra(await perfilDoCarreteiro(usuario.sub), obraSiga)
        if ('recusa' in auth) return recusa(auth.recusa.status, auth.recusa.code, auth.recusa.message)
        const dt = data(body.dt)
        const chefe = await getChefeObraNaData(obraSiga, dt)
        if (!chefe)
          return recusa(422, 'OBRA_SEM_CHEFE', `A obra selecionada não possue chefe de equipe vinculado, no dia ${dataBR(dt)}`)
        // Terceiros (mve_tp 'C', contrato 'C') e FROTA PRÓPRIA ("M+C" do mês: mve_tp != 'C' com contratos de locação
        // e de produção). O operador lança os dois no mesmo módulo; quem decide o destino da gravação é o cadastro do
        // caminhão no SIGA.
        const caminhoes = await listMvesDoChefeNaData(chefe.id, dt)
        const proprios = await listMvesParteDiaria(chefe.id, primeiroDiaDoMes(dt), ultimoDiaDoMes(dt), { tipos: ['M+C'] })
        const placas = await getPlacasMves(proprios.map((m) => m.id))
        const capacidades = await getCapacidadesCarga(proprios.map((m) => m.id))
        return json({
          ok: true,
          dt,
          chefe,
          caminhoes: [
            ...caminhoes.map((m) => ({
              id: m.id, prefixo: m.prefixo, placa: m.placa, marca: m.marca, modelo: m.modelo, proprio: false, capacidadeCarga: m.capacidadeCarga
            })),
            ...proprios.map((m) => ({
              id: m.id, prefixo: m.prefixo, placa: placas.get(m.id) ?? null, marca: m.marca, modelo: m.modelo, proprio: true,
              capacidadeCarga: capacidades.get(m.id) ?? null
            }))
          ]
        })
      }

      if (acao === 'carreteiro_servicos') {
        const mveId = inteiro(body.mve_id)
        if (!mveId) return recusa(400, 'MVE_ID_INVALIDO', 'Informe o caminhão.')
        return json({ ok: true, servicos: await servicosDoCaminhao(conexao, mveId, data(body.dt)) })
      }

      // Tudo que o Carreteiro lê do SIGA, numa conexão: o app guarda no aparelho e trabalha sem sinal. As
      // conferências de quem pode são as das leituras acima (perfil do cadastro, projetos do chefe, obra do projeto).
      if (acao === 'carreteiro_pacote') {
        const pacote = await pacoteDoCarreteiro(conexao, { projeto, usuarioSiga: usuario.sub, dt: data(body.dt) })
        return json({ ok: true, modo, hoje: hojeSP(), ...pacote })
      }

      if (acao === 'carreteiro_precheck') {
        const obraSiga = inteiro(body.obra_siga_id)
        const mveId = inteiro(body.mve_id)
        if (!obraSiga || !mveId) return recusa(400, 'PARAMETROS', 'Informe a obra do SIGA e o caminhão.')
        const dt = data(body.dt)
        const fora = await obraDoProjeto(obraSiga)
        if (fora) return fora
        const perfil = await perfilDoCarreteiro(usuario.sub)
        const auth = await autorizarObra(perfil, obraSiga)
        if ('recusa' in auth)
          return json({ ok: false, chefe: null, transferenciaId: null, bloqueios: [{ code: auth.recusa.code, message: auth.recusa.message }], avisos: [] })
        const proprio = ((await getMveTp(mveId)) ?? 'C') !== 'C'
        const cab = await avaliarCabecalho({ perfil, obraId: obraSiga, mveId, dt, pararNoPrimeiro: false, proprio })
        const avisos = await avisosContratoDuplicado(mveId, dt)
        // serviço que trava o volume na capacidade do caminhão, em caminhão sem capacidade no cadastro: a viagem
        // desse serviço seria recusada no envio. A conferência avisa antes.
        const semCapacidade = await avisoSemCapacidade(conexao, mveId, dt)
        if (semCapacidade) avisos.push(semCapacidade)
        if (proprio) {
          const linhas = await listLinhasDoDiaParaFicha(mveId, dt)
          // os avisos são os do Monito; em simulação nada fica guardado, então a frase diz o que aconteceria
          cab.avisos.push(
            linhas.length > 0
              ? `Frota própria: as viagens entram na linha da parte diária de ${dataBR(dt)} (já lançada).`
              : modo === 'simulacao'
                ? `Frota própria: a parte diária deste caminhão em ${dataBR(dt)} ainda não foi lançada. Com o módulo ligado, as viagens ficariam guardadas no servidor e entrariam sozinhas quando ela fosse lançada.`
                : `Frota própria: a parte diária deste caminhão em ${dataBR(dt)} ainda não foi lançada. As viagens ficam guardadas no servidor e entram sozinhas quando ela for lançada.`
          )
        }
        return json({
          ok: cab.bloqueios.length === 0,
          proprio,
          chefe: cab.chefe,
          transferenciaId: cab.transferenciaId,
          bloqueios: cab.bloqueios.map((b) => ({ code: b.code, message: b.message })),
          avisos: [...cab.avisos, ...avisos, ...(modo === 'simulacao' ? ['Obra em simulação: a ficha é conferida e calculada, mas não é gravada no SIGA.'] : [])]
        })
      }

      // Frota própria: o que o servidor está guardando à espera da parte diária e o que ele não conseguiu gravar
      // (GET /carreteiro/proprio/pendentes do Monito). Quem consulta quer ver a situação de agora: com o módulo
      // ligado, tenta anexar antes de listar.
      if (acao === 'carreteiro_pendentes') {
        const ids = Array.isArray(body.ids) ? body.ids.filter((v): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)) : []
        let reprocessadas = null
        try {
          reprocessadas = await reprocessarFichasProprias(admin, { obraId, projeto }, {}, { anexar: modo === 'ligada' })
        } catch (e) {
          console.warn('[siga-campo] reprocessar as fichas de frota própria falhou:', e instanceof Error ? e.message : String(e))
        }
        return json({ ok: true, modo, ...(await fichasPropriasDoUsuario(admin, obraId, caller.id, ids)), reprocessadas })
      }

      // a Parte Diária tem o seu modo e as suas ações
      if (acao.startsWith('parte_diaria_'))
        return await parteDiaria({
          acao, body, obraId, integracaoId: vinc.integracao_id, projeto, modo: vinc.gravacao_parte_diaria as Modo,
          modoCarreteiro: modo, usuario, callerId: caller.id, admin
        })

      if (acao !== 'carreteiro_enviar') return recusa(400, 'ACAO_DESCONHECIDA', 'Ação desconhecida.')

      // ── envio da ficha ──
      const lida = fichaCarreteiroSchema.safeParse(body.ficha)
      if (!lida.success)
        return json({ error: { code: 'VALIDATION_ERROR', message: 'Ficha inválida.', details: lida.error.issues.slice(0, 10) } }, 400)
      const ficha = lida.data
      const dt = ficha.dtMovimentacao
      if (modo === 'desligada')
        return recusa(403, 'MODULO_DESLIGADO', 'O Carreteiro desta obra ainda não está ligado no InfraWork. Fale com o administrador.')

      // o mesmo id já foi gravado: devolve o que foi respondido, sem tocar no SIGA. O id nasce no aparelho e só vale
      // para a mesma obra e o mesmo tipo (ninguém lê nem sobrescreve o registro de outra obra)
      const { data: anterior } = await admin
        .from('integracao_documento')
        .select('estado, resposta, obra_id, tipo')
        .eq('id', ficha.id)
        .maybeSingle()
      if (anterior && (anterior.obra_id !== obraId || anterior.tipo !== 'carreteiro'))
        return recusa(409, 'ID_EM_USO', 'Esta ficha já foi enviada em outra obra. Lance de novo.')
      if (anterior?.estado === 'enviado') return json({ ...(anterior.resposta as Record<string, unknown>), jaGravado: true })

      const fora = await obraDoProjeto(ficha.obraId)
      if (fora) return fora
      // 6.1 obra e acesso ao projeto, pelo perfil de quem lança no SIGA
      const perfil = await perfilDoCarreteiro(usuario.sub)
      const auth = await autorizarObra(perfil, ficha.obraId)
      if ('recusa' in auth) return recusa(auth.recusa.status, auth.recusa.code, auth.recusa.message)
      if (ficha.viagens.length === 0) return recusa(422, 'VIAGEM_INVALIDA', 'Ficha sem viagens.')
      // o tipo da ficha é o da obra (no Monito o servidor aceitava o que o app mandava)
      const [tp] = await consultar<{ tp: unknown }>(conexao, 'select obra_obra_tp_projeto_id as tp from cdt_obra where obra_id = ?', [ficha.obraId])
      const tipoDaObra = Number(tp?.tp) === 1 ? 'U' : Number(tp?.tp) === 2 ? 'R' : null
      if (tipoDaObra !== ficha.tipo)
        return recusa(422, 'TIPO_DIFERENTE_DA_OBRA', 'O tipo da ficha (rodoviária ou urbana) não é o da obra escolhida.')

      const [caminhao] = await consultar<{ prefixo: unknown }>(conexao, 'select mve_prefixo as prefixo from cdt_mve where mve_id = ?', [ficha.mveId])
      // Frota própria (mve_tp != 'C'): as viagens são filhas da linha do dia da Parte Diária, não de uma ficha em
      // mvt_carreteiro. Quem decide é o cadastro do caminhão no SIGA, nunca uma marca vinda do app.
      const mveTp = await getMveTp(ficha.mveId)
      if (mveTp != null && mveTp !== 'C')
        return await enviarFichaPropria({
          admin, obraId, integracaoId: vinc.integracao_id, projeto, modo, usuario, perfil, callerId: caller.id, ficha,
          prefixo: caminhao?.prefixo != null ? String(caminhao.prefixo) : null,
          anterior: anterior ? { estado: String(anterior.estado), resposta: anterior.resposta } : null
        })

      const rotulo = `${dataBR(dt)} · ${String(caminhao?.prefixo ?? `caminhão ${ficha.mveId}`).trim()} · ${ficha.viagens.length} ${ficha.viagens.length === 1 ? 'viagem' : 'viagens'}`
      const registrar = async (estado: 'enviado' | 'simulado', resposta: Record<string, unknown>, enviado: unknown): Promise<string | null> => {
        const { error } = await admin.rpc('siga_documento_gravar', {
          _id: ficha.id, _obra_id: obraId, _integracao_id: vinc.integracao_id, _tipo: 'carreteiro', _usuario_id: caller.id,
          _capturado_em: ficha.capturedAt, _data: dt, _payload: ficha, _estado: estado, _resposta: resposta, _enviado: enviado, _rotulo: rotulo
        })
        return error ? error.message : null
      }

      // reenvio reconhecido pelo conteúdo (ficha gravada pelo Monito, ou gravada aqui sem o registro ter ficado)
      if (modo === 'ligada') {
        const jaGravada = await findFichaCarreteiroJaGravada({
          tipo: ficha.tipo, obraId: ficha.obraId, mveId: ficha.mveId, dtMovimentacao: dt, cadastradorNome: usuario.nome, viagens: ficha.viagens
        })
        if (jaGravada) {
          const resposta = {
            ok: true, jaGravado: true, appUuid: ficha.id, carreteiroId: jaGravada.carreteiroId, viagensInseridas: ficha.viagens.length,
            tipo: ficha.tipo, numeroFicha: jaGravada.numeroFicha, syncedAt: new Date().toISOString()
          }
          await registrar('enviado', resposta, null)
          return json(resposta)
        }
      }

      // 6.2–6.7 cabeçalho: chefe, caminhão, medição, transferência, retroativo, vigência
      const cab = await avaliarCabecalho({ perfil, obraId: ficha.obraId, mveId: ficha.mveId, dt, capturedAt: ficha.capturedAt, pararNoPrimeiro: true })
      const bloqueio = cab.bloqueios[0]
      if (bloqueio) return recusa(bloqueio.status, bloqueio.code, bloqueio.message)
      const chefe = cab.chefe!

      // 6.8–6.10, normalização e cálculo
      const prep = await prepararViagens({ tipo: ficha.tipo, mveId: ficha.mveId, dt, viagens: ficha.viagens })
      if ('recusa' in prep) return recusa(prep.recusa.status, prep.recusa.code, prep.recusa.message, prep.recusa.extra)
      const { fichaConcreto, gravar, calculos } = prep
      const total = valorFicha(calculos)
      const cabecalho = {
        obraId: ficha.obraId, mveId: ficha.mveId, chefeEquipeId: chefe.id, chefeEquipeNome: chefe.nome, dtMovimentacao: dt,
        kmInicial: ficha.kmInicial ?? null, kmFinal: ficha.kmFinal ?? null, chapaEncarregado: ficha.chapaEncarregado ?? null,
        fichaConcreto, transferenciaId: cab.transferenciaId, valorFicha: total, cadastradorNome: usuario.nome
      }
      const base = {
        ok: true, appUuid: ficha.id, tipo: ficha.tipo, fichaConcreto, chefeEquipeId: chefe.id, chefeEquipeNome: chefe.nome,
        transferenciaId: cab.transferenciaId, valorFicha: total
      }

      if (modo === 'simulacao') {
        const numeroFicha = await nextCarreteiroFicha(pool(), ficha.obraId, Number(dt.slice(0, 4)), 'terceiro')
        const resposta = { ...base, simulado: true, carreteiroId: null, viagensInseridas: gravar.length, numeroFicha, syncedAt: new Date().toISOString() }
        const erro = await registrar('simulado', resposta, { cabecalho: { ...cabecalho, ficha: numeroFicha }, viagens: gravar })
        if (erro) return recusa(500, 'REGISTRO_FALHOU', erro)
        return json(resposta)
      }

      const gravado = await withTransaction(async (conn) => {
        // o SIGA não numera sozinho: o número é o maior das fichas de terceiro da obra no ano, mais um (a frota
        // própria tem a série dela, em mvt_mve)
        const numeroFicha = await nextCarreteiroFicha(conn, ficha.obraId, Number(dt.slice(0, 4)), 'terceiro')
        const carreteiroId = await insertCarreteiro(conn, { ...cabecalho, ficha: numeroFicha })
        const viagensInseridas =
          ficha.tipo === 'R'
            ? await insertViagensRodoviario(conn, carreteiroId, gravar, usuario.nome)
            : await insertViagensUrbana(conn, carreteiroId, gravar, usuario.nome)
        return { carreteiroId, viagensInseridas, numeroFicha }
      })
      const resposta = { ...base, ...gravado, syncedAt: new Date().toISOString() }
      // se o registro falhar depois de gravado no SIGA, o reenvio é reconhecido pelo conteúdo
      await registrar('enviado', resposta, { cabecalho: { ...cabecalho, ficha: gravado.numeroFicha }, viagens: gravar })
      return json(resposta)
    })
  } catch (e) {
    const mensagem = (e as { code?: string })?.code ? motivoDoErroSiga(e) : e instanceof Error ? e.message : String(e)
    // 5xx: o app tenta de novo; a ficha (ou a parte diária) não é recusada
    const code =
      acao === 'carreteiro_enviar' ? 'CARRETEIRO_INSERT_FAILED' : acao.startsWith('parte_diaria_enviar_') ? 'PARTE_DIARIA_INSERT_FAILED' : 'SIGA_INDISPONIVEL'
    return json({ error: { code, message: mensagem } }, 502)
  } finally {
    await con?.end().catch(() => undefined)
  }
})
