// Parte Diária do SIGA no app de campo (etapa G2): as rotas do Monito (backend/src/routes/parteDiaria.ts e
// routes/sync/parteDiaria.ts) como ações da função siga-campo, com os mesmos corpos de resposta. As regras e o SQL
// são os portados em _shared/monito; aqui fica só o que é nosso por cima deles:
//   - o módulo tem modo por obra (integracao_obra.gravacao_parte_diaria): desligada recusa o envio, simulacao
//     confere e calcula contra o SIGA sem gravar, ligada grava;
//   - cada envio fica em integracao_documento, e reenviar o mesmo id devolve a resposta guardada;
//   - a obra do InfraWork é ligada a UM projeto do SIGA: as listas só trazem obras dele e o envio recusa as outras;
//   - o item de contrato é o de cada linha (o do projeto da obra dela). Com mais de um item vigente, o registro do
//     envio guarda em cada linha os candidatos e o critério (`contrato`), e a resposta leva `avisos` quando o
//     contrato usado é de outro projeto;
//   - o pacote para uso sem sinal (`parte_diaria_pacote`) leva, além das listas do Monito, o que o app precisa para
//     montar no aparelho o contexto de qualquer equipamento (`_shared/siga-parte-diaria-pacote.ts`).
// Só insere no SIGA (mvt_mve e mvt_equipamento_pequeno); alterar e excluir continua no SIGA web.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import { json } from './cors.ts'
import { pool, withTransaction } from './monito/ctx.ts'
import { getObraResumo } from './monito/siga-db.ts'
import { lancamentoEppSchema, lancamentoMveSchema } from './monito/parte-diaria-schema.ts'
import {
  avaliarInsercaoEpp,
  avaliarInsercaoMve,
  carregarContexto,
  chefeParaObras,
  gravarLinhasMve,
  listarMvesDasSessoes,
  resolverSessoes,
  sessaoDasListas,
  sessaoPublica,
  type ContextoMve,
  type LinhaPreparada,
  type Recusa
} from './monito/parte-diaria-contexto.ts'
import {
  calcularEppMes,
  calcularKmReal,
  dataBR,
  hojeSP,
  primeiroDiaDoMes,
  somarDias,
  ultimoDiaDoMes
} from './monito/parte-diaria-regras.ts'
import {
  getConfiguracoesParteDiaria,
  getKmRealAnterior,
  getMveCadastro,
  getPacoteOfflineParteDiaria,
  getResumoDiaMves,
  getServicoParteDiaria,
  getUltimaTransferenciaCompleta,
  insertEquipamentoPequeno,
  insertMvtMve,
  listEquipesPorObra,
  listLinhasMesEpp,
  listObrasDoChefe,
  listServicosMveObra,
  updateValoresEpp,
  type MveParteDiariaRow
} from './monito/siga-parte-diaria-db.ts'
import { reprocessarFichasProprias } from './siga-frota-propria.ts'
import { detalhesDoPacote } from './siga-parte-diaria-pacote.ts'

export type ModoModulo = 'desligada' | 'simulacao' | 'ligada'

export interface PedidoParteDiaria {
  acao: string
  body: Record<string, unknown>
  /** A obra do InfraWork, o vínculo dela e o projeto do SIGA a que está ligada. */
  obraId: string
  integracaoId: string
  projeto: number
  /** integracao_obra.gravacao_parte_diaria */
  modo: ModoModulo
  /** integracao_obra.gravacao_carreteiro: as fichas de frota própria que esperam a linha do dia só entram com ele ligado */
  modoCarreteiro: ModoModulo
  /** O usuário do SIGA de quem chama: é o nome dele que vai gravado. */
  usuario: { sub: number; nome: string }
  /** O usuário do InfraWork (integracao_documento.usuario_id). */
  callerId: string
  admin: SupabaseClient
}

/** Recusa de negócio no formato do Monito: `details` repete os extras, que é o que o app lê. */
function recusar(r: Recusa): Response {
  const extra = r.extra ?? {}
  return json({ error: { code: r.code, message: r.message, ...extra, details: extra } }, r.status)
}
const data = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : hojeSP())
const inteiro = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}
const comEstado = (m: MveParteDiariaRow) => ({
  ...m,
  estado: m.medicaoGerada ? 'GERADA' : m.qtdMovimentacao > 0 ? 'COM_LANCAMENTO' : 'SEM_LANCAMENTO'
})
const hhmm = (v: string | null | undefined): string => (v ?? '').slice(0, 5)
const diaMes = (iso: string): string => dataBR(iso).slice(0, 5)

/** A obra do SIGA tem de ser do projeto ligado a esta obra do InfraWork (regra nossa, por cima das do Monito). */
async function foraDoProjeto(obraSigaId: number, projeto: number, extra?: Record<string, unknown>): Promise<Response | null> {
  const obra = await getObraResumo(obraSigaId)
  if (!obra) return recusar({ status: 404, code: 'OBRA_NAO_ENCONTRADA', message: `Obra ${obraSigaId} não encontrada.`, extra })
  if (obra.projetoId !== projeto)
    return recusar({
      status: 403,
      code: 'PROJETO_NAO_AUTORIZADO',
      message: 'A obra escolhida não é do projeto do SIGA ligado a esta obra.',
      extra
    })
  return null
}

/**
 * O mesmo id já foi gravado: devolve o que foi respondido, sem tocar no SIGA. O id nasce no aparelho e só vale para
 * a mesma obra e o mesmo tipo: usado em outra obra, é recusado (ninguém lê nem sobrescreve o registro de outra obra).
 */
async function respostaGuardada(p: PedidoParteDiaria, id: string, tipo: 'parte_diaria_mve' | 'parte_diaria_epp'): Promise<Response | null> {
  const { data: anterior } = await p.admin
    .from('integracao_documento')
    .select('estado, resposta, obra_id, tipo')
    .eq('id', id)
    .maybeSingle()
  if (!anterior) return null
  if (anterior.obra_id !== p.obraId || anterior.tipo !== tipo)
    return recusar({ status: 409, code: 'ID_EM_USO', message: 'Este lançamento já foi enviado em outra obra. Lance de novo.' })
  if (anterior.estado !== 'enviado') return null
  return json({ ...(anterior.resposta as Record<string, unknown>), jaGravado: true })
}

const MODULO_DESLIGADO: Recusa = {
  status: 403,
  code: 'MODULO_DESLIGADO',
  message: 'A Parte Diária desta obra ainda não está ligada no InfraWork. Fale com o administrador.'
}

export async function parteDiaria(p: PedidoParteDiaria): Promise<Response> {
  const { acao, body, projeto, modo, usuario } = p

  // ── leituras (GET /parte-diaria/* do Monito). Respondem com o módulo desligado, como as do Carreteiro. ──
  if (acao === 'parte_diaria_mves') {
    const dt = data(body.dt)
    const sessoes = await resolverSessoes(usuario.sub, usuario.nome)
    const sessao = sessaoDasListas(sessoes)
    if ('recusa' in sessao) return recusar(sessao.recusa)
    // a lista de equipamentos é a do chefe da sessão (todos, para o administrador), como no SIGA
    const items = await listarMvesDasSessoes(sessoes, primeiroDiaDoMes(dt), ultimoDiaDoMes(dt))
    return json({ ok: true, modo, hoje: hojeSP(), dt, mes: dt.slice(0, 7), sessao: sessaoPublica(sessao), items: items.map(comEstado) })
  }

  if (acao === 'parte_diaria_contexto') {
    const mveId = inteiro(body.mve_id)
    if (!mveId) return recusar({ status: 400, code: 'MVE_ID_INVALIDO', message: 'Informe o equipamento.' })
    const dt = data(body.dt)
    const ctx = await carregarContexto(await resolverSessoes(usuario.sub, usuario.nome), mveId, dt)
    if ('recusa' in ctx) return recusar(ctx.recusa)
    return json({ ok: true, modo, ...ctx, obras: ctx.obras.filter((o) => o.projetoId === projeto) })
  }

  if (acao === 'parte_diaria_obras') {
    const mveId = body.mve_id == null || body.mve_id === '' ? null : inteiro(body.mve_id)
    const sessoes = await resolverSessoes(usuario.sub, usuario.nome)
    const cad = mveId != null ? await getMveCadastro(mveId) : null
    // a sessão é a do módulo do equipamento; sem equipamento, a das listas
    const sessao = cad ? sessoes[cad.mveTp === 'E' ? 'EPP' : 'MVE'] : sessaoDasListas(sessoes)
    if ('recusa' in sessao) return recusar(sessao.recusa)
    // Admin: obras do chefe responsável pelo equipamento, não as do sistema inteiro (ver chefeParaObras).
    let chefeDoEquipamento: number | null = null
    if (sessao.chefeSessaoId == null && mveId != null) {
      const tr = await getUltimaTransferenciaCompleta(mveId)
      chefeDoEquipamento = tr?.destinoId ?? cad?.chefeEquipeId ?? null
    }
    const items = await listObrasDoChefe(chefeParaObras(sessao, chefeDoEquipamento))
    return json({ ok: true, modo, items: items.filter((o) => o.projetoId === projeto) })
  }

  if (acao === 'parte_diaria_servicos') {
    const mveId = inteiro(body.mve_id)
    const obraSiga = inteiro(body.obra_siga_id)
    if (!mveId || !obraSiga) return recusar({ status: 400, code: 'PARAMETROS', message: 'Informe o equipamento e a obra do SIGA.' })
    const fora = await foraDoProjeto(obraSiga, projeto)
    if (fora) return fora
    return json({ ok: true, modo, items: await listServicosMveObra(mveId, obraSiga) })
  }

  if (acao === 'parte_diaria_equipes') {
    const obraSiga = inteiro(body.obra_siga_id)
    if (!obraSiga) return recusar({ status: 400, code: 'OBRA_ID_INVALIDO', message: 'Informe a obra do SIGA.' })
    const fora = await foraDoProjeto(obraSiga, projeto)
    if (fora) return fora
    return json({ ok: true, modo, items: await listEquipesPorObra(obraSiga) })
  }

  // Pré-carga para uso sem sinal: o app monta localmente as listas de qualquer (equipamento, obra) do chefe.
  // Com `versao: 2` no pedido (o app que guarda o pacote no aparelho), vêm também os detalhes por equipamento, com
  // que o app monta o contexto de qualquer equipamento em qualquer data permitida, e a lista traz só os
  // equipamentos que têm obra para lançar neste projeto (o administrador não recebe a empresa inteira). Sem
  // `versao`, a resposta é a de antes (o app antigo continua funcionando).
  if (acao === 'parte_diaria_pacote') {
    const dt = data(body.dt)
    const sessoes = await resolverSessoes(usuario.sub, usuario.nome)
    const sessao = sessaoDasListas(sessoes)
    if ('recusa' in sessao) return recusar(sessao.recusa)
    const mves = await listarMvesDasSessoes(sessoes, primeiroDiaDoMes(dt), ultimoDiaDoMes(dt))
    // as obras de quem é administrador em algum dos módulos são todas as do projeto ligado
    const adminEmAlgum = Object.values(sessoes).some((s) => !('recusa' in s) && s.admin)
    const obras = (await listObrasDoChefe(adminEmAlgum ? null : sessao.chefeSessaoId)).filter((o) => o.projetoId === projeto)
    const ontem = somarDias(dt, -1)
    const versao2 = Number(body.versao) >= 2
    // versão 2: os detalhes por equipamento, e a lista só com os que têm obra para lançar neste projeto
    const { comObra, ...detalhes } = versao2
      ? await detalhesDoPacote({ sessoes, mves, projeto, temObras: obras.length > 0, dt })
      : { comObra: null }
    const lista = comObra ? mves.filter((m) => comObra.has(m.id)) : mves
    const idsHorimetro = lista.filter((m) => m.tipo !== 'E').map((m) => m.id)
    const pacote = await getPacoteOfflineParteDiaria(lista.map((m) => m.id), obras)
    // Horímetro inicial + modo do dia de todos os equipamentos de horímetro, hoje e "como se fosse ontem".
    const resumoDia = await getResumoDiaMves(idsHorimetro, dt, primeiroDiaDoMes(dt), ultimoDiaDoMes(dt))
    const resumoOntem = await getResumoDiaMves(idsHorimetro, ontem, primeiroDiaDoMes(ontem), ultimoDiaDoMes(ontem))
    const base = {
      ok: true,
      modo,
      hoje: hojeSP(),
      dt,
      mes: dt.slice(0, 7),
      sessao: sessaoPublica(sessao),
      mves: lista.map(comEstado),
      obras,
      resumoDia,
      resumoOntem: { dt: ontem, porMve: resumoOntem },
      ...pacote
    }
    if (!versao2) return json(base)
    // a sessão de cada módulo (são diferentes só para o administrador temporário de um deles) e por que falta
    const sessaoDoModulo = (m: 'MVE' | 'EPP') => {
      const s = sessoes[m]
      return 'recusa' in s ? { recusa: { code: s.recusa.code, message: s.recusa.message } } : sessaoPublica(s)
    }
    return json({
      ...base,
      versao: 2,
      sessoes: { MVE: sessaoDoModulo('MVE'), EPP: sessaoDoModulo('EPP') },
      configs: await getConfiguracoesParteDiaria(),
      // equipamentos que o usuário vê no SIGA e que não têm obra para lançar neste projeto: ficam fora do pacote
      foraDoProjeto: mves.length - lista.length,
      ...detalhes
    })
  }

  if (acao === 'parte_diaria_enviar_mve') return await enviarMve(p)
  if (acao === 'parte_diaria_enviar_epp') return await enviarEpp(p)
  return recusar({ status: 400, code: 'ACAO_DESCONHECIDA', message: 'Ação desconhecida.' })
}

/**
 * km real de cada linha como a gravação o calcularia (gravarLinhasMve), sem inserir: a 1ª linha parte do histórico
 * do SIGA; as seguintes, da linha anterior deste mesmo envio (na gravação é ela a última linha do dia).
 */
async function simularKmReal(ctx: ContextoMve, linhas: LinhaPreparada[]): Promise<number[]> {
  const out: number[] = []
  let anteriorDoEnvio: number | null = null
  for (const [i, l] of linhas.entries()) {
    let anterior: number | null = null
    if (ctx.mve.enviaKmRabbot) {
      anterior =
        i === 0
          ? await getKmRealAnterior(ctx.mve.id, l.input.dtMovimentacao, l.papel === 'PRINCIPAL' ? 'INSERCAO' : 'FRACAO', pool())
          : anteriorDoEnvio
    }
    const kmReal = calcularKmReal(anterior, l.input.medicaoInicio, l.input.medicaoTermino, ctx.mve.enviaKmRabbot)
    out.push(kmReal)
    anteriorDoEnvio = kmReal
  }
  return out
}

// ── POST /sync/parte-diaria/mve: as linhas do dia de uma máquina ou veículo (mvt_mve) ──
async function enviarMve(p: PedidoParteDiaria): Promise<Response> {
  const lida = lancamentoMveSchema.safeParse(p.body.lancamento)
  if (!lida.success)
    return json({ error: { code: 'VALIDATION_ERROR', message: 'Parte diária inválida.', details: lida.error.issues.slice(0, 10) } }, 400)
  const l = lida.data
  if (p.modo === 'desligada') return recusar(MODULO_DESLIGADO)
  const guardada = await respostaGuardada(p, l.id, 'parte_diaria_mve')
  if (guardada) return guardada

  // escopo do projeto: nenhuma linha em obra de outro projeto do SIGA
  const conferidas = new Set<number>()
  for (const linha of l.linhas) {
    if (conferidas.has(linha.obraId)) continue
    const fora = await foraDoProjeto(linha.obraId, p.projeto, { linhaId: linha.id, campo: 'obra' })
    if (fora) return fora
    conferidas.add(linha.obraId)
  }

  const sessoes = await resolverSessoes(p.usuario.sub, p.usuario.nome)
  const ctx = await carregarContexto(sessoes, l.mveId, l.dtMovimentacao)
  if ('recusa' in ctx) return recusar(ctx.recusa)
  const sessao = sessoes.MVE
  if ('recusa' in sessao) return recusar(sessao.recusa)
  if (ctx.tipo !== 'MVE')
    return recusar({ status: 422, code: 'MVE_TIPO_INCOMPATIVEL', message: 'Este equipamento é de pequeno porte (EPP); use o lançamento por período.' })
  ctx.obras = ctx.obras.filter((o) => o.projetoId === p.projeto)

  const rotulo = `${dataBR(l.dtMovimentacao)} · ${ctx.mve.prefixo ?? `equipamento ${l.mveId}`} · ${l.linhas.length} ${l.linhas.length === 1 ? 'linha' : 'linhas'}`
  const registrar = async (estado: 'enviado' | 'simulado', resposta: Record<string, unknown>, enviado: unknown): Promise<string | null> => {
    const { error } = await p.admin.rpc('siga_documento_gravar', {
      _id: l.id, _obra_id: p.obraId, _integracao_id: p.integracaoId, _tipo: 'parte_diaria_mve', _usuario_id: p.callerId,
      _capturado_em: l.capturedAt, _data: l.dtMovimentacao, _payload: l, _estado: estado, _resposta: resposta, _enviado: enviado, _rotulo: rotulo
    })
    return error ? error.message : null
  }

  // Reenvio reconhecido pelo conteúdo (lançado pelo Monito, ou gravado aqui sem o registro ter ficado): as mesmas
  // linhas já estão no dia. Roda antes das regras, como no Monito: o que já entrou não vira recusa depois.
  if (p.modo === 'ligada') {
    const livres = [...ctx.dia.linhasHoje]
    const achadas: number[] = []
    for (const linha of l.linhas) {
      const i = livres.findIndex(
        (x) =>
          x.obraId === linha.obraId &&
          x.servicoId === linha.servicoExecutadoId &&
          Number(x.termino) === Number(linha.medicaoTermino) &&
          hhmm(x.hInicio) === hhmm(linha.hInicio) &&
          hhmm(x.hFim) === hhmm(linha.hFim)
      )
      if (i < 0) break
      achadas.push(livres[i]!.sigaMveId)
      livres.splice(i, 1)
    }
    if (achadas.length === l.linhas.length) {
      const resposta = { ok: true, jaGravado: true, appUuid: l.id, modo: l.modo, sigaMveIds: achadas, syncedAt: new Date().toISOString() }
      await registrar('enviado', resposta, null)
      return json(resposta)
    }
  }

  const av = await avaliarInsercaoMve(sessao, ctx, l)
  if ('recusa' in av) return recusar(av.recusa)
  const cabecalho = {
    mveId: ctx.mve.id, prefixo: ctx.mve.prefixo, dtMovimentacao: l.dtMovimentacao, modo: l.modo, horimetroInicial: av.horimetroInicial,
    chefeEquipeId: av.chefe.id, chefeEquipeNome: av.chefe.nome,
    transferenciaId: av.linhas[0]?.input.transferenciaId ?? null, contratoItemId: av.linhas[0]?.input.contratoItemId ?? null
  }
  const corpo = (sigaMveIds: Array<number | null>, kms: number[]) => ({
    ok: true,
    appUuid: l.id,
    modo: l.modo,
    sigaMveIds: sigaMveIds.filter((id): id is number => id != null),
    linhas: av.linhas.map((x, i) => ({
      id: x.linhaId,
      sigaMveId: sigaMveIds[i] ?? null,
      medicaoInicio: x.input.medicaoInicio ?? null,
      medicaoTermino: x.input.medicaoTermino ?? null,
      kmReal: kms[i] ?? 0,
      // o item de contrato é o da linha (o do projeto da obra dela)
      contratoItemId: x.input.contratoItemId
    })),
    horimetroInicial: av.horimetroInicial,
    chefeEquipeId: av.chefe.id,
    chefeEquipeNome: av.chefe.nome,
    transferenciaId: cabecalho.transferenciaId,
    contratoItemId: cabecalho.contratoItemId,
    // contrato de outro projeto usado numa linha (o equipamento não tem item no projeto da obra)
    ...(av.avisos.length > 0 ? { avisos: av.avisos } : {}),
    syncedAt: new Date().toISOString()
  })
  // com mais de um item de contrato vigente, a linha leva os candidatos e o critério da escolha (`contrato`)
  const linhasEnviadas = (sigaMveIds: Array<number | null>, kms: number[]) =>
    av.linhas.map((x, i) => ({
      linhaId: x.linhaId, papel: x.papel, sigaMveId: sigaMveIds[i] ?? null, ...x.input, kmReal: kms[i] ?? 0,
      ...(x.contrato ? { contrato: x.contrato } : {})
    }))

  if (p.modo === 'simulacao') {
    const kms = await simularKmReal(ctx, av.linhas)
    const semId = av.linhas.map(() => null)
    const resposta = { ...corpo(semId, kms), simulado: true }
    const erro = await registrar('simulado', resposta, { cabecalho, linhas: linhasEnviadas(semId, kms) })
    if (erro) return recusar({ status: 500, code: 'REGISTRO_FALHOU', message: erro })
    return json(resposta)
  }

  const gravadas = await withTransaction((conn) => gravarLinhasMve(conn, ctx, av.linhas, insertMvtMve))
  const ids = gravadas.map((g) => g.sigaMveId)
  const kms = gravadas.map((g) => g.kmReal)
  const resposta = corpo(ids, kms)
  // se o registro falhar depois de gravado no SIGA, o reenvio é reconhecido pelo conteúdo
  await registrar('enviado', resposta, { cabecalho, linhas: linhasEnviadas(ids, kms) })
  // A linha do dia passou a existir: as fichas de carreteiro de frota própria guardadas para este caminhão e dia
  // podem entrar agora (`processarPendentes` do Monito). Aqui é na mesma requisição, e uma falha não derruba a
  // resposta: a parte diária já está gravada e a rodada de 10 minutos tenta as fichas de novo.
  if (ctx.mve.apresentarFicha && p.modoCarreteiro === 'ligada') {
    try {
      const fichas = await reprocessarFichasProprias(p.admin, { obraId: p.obraId, projeto: p.projeto }, { mveId: l.mveId, dt: l.dtMovimentacao })
      if (fichas.anexadas + fichas.aguardando + fichas.recusadas + fichas.erros > 0) return json({ ...resposta, fichasDeViagens: fichas })
    } catch (e) {
      console.warn('[parte diária] anexar as fichas de frota própria falhou:', e instanceof Error ? e.message : String(e))
    }
  }
  return json(resposta)
}

// ── POST /sync/parte-diaria/epp: um período de equipamento de pequeno porte (mvt_equipamento_pequeno) ──
async function enviarEpp(p: PedidoParteDiaria): Promise<Response> {
  const lida = lancamentoEppSchema.safeParse(p.body.lancamento)
  if (!lida.success)
    return json({ error: { code: 'VALIDATION_ERROR', message: 'Parte diária inválida.', details: lida.error.issues.slice(0, 10) } }, 400)
  const l = lida.data
  if (p.modo === 'desligada') return recusar(MODULO_DESLIGADO)
  const guardada = await respostaGuardada(p, l.id, 'parte_diaria_epp')
  if (guardada) return guardada

  const fora = await foraDoProjeto(l.obraId, p.projeto, { campo: 'obra' })
  if (fora) return fora

  const sessoes = await resolverSessoes(p.usuario.sub, p.usuario.nome)
  // o mês do contexto é o da captura (o período tem de ser do mês em que a parte diária foi feita)
  const capturada = new Date(l.capturedAt)
  const dtRef = Number.isNaN(capturada.getTime()) ? hojeSP() : hojeSP(capturada)
  const ctx = await carregarContexto(sessoes, l.mveId, dtRef)
  if ('recusa' in ctx) return recusar(ctx.recusa)
  const sessao = sessoes.EPP
  if ('recusa' in sessao) return recusar(sessao.recusa)
  if (ctx.tipo !== 'EPP')
    return recusar({ status: 422, code: 'MVE_TIPO_INCOMPATIVEL', message: 'Este equipamento é MVE (horímetro/odômetro); use o lançamento diário.' })
  ctx.obras = ctx.obras.filter((o) => o.projetoId === p.projeto)

  const rotulo = `${ctx.mve.prefixo ?? `equipamento ${l.mveId}`} · ${diaMes(l.dtInicial)} a ${diaMes(l.dtFinal)}`
  const registrar = async (estado: 'enviado' | 'simulado', resposta: Record<string, unknown>, enviado: unknown): Promise<string | null> => {
    const { error } = await p.admin.rpc('siga_documento_gravar', {
      _id: l.id, _obra_id: p.obraId, _integracao_id: p.integracaoId, _tipo: 'parte_diaria_epp', _usuario_id: p.callerId,
      _capturado_em: l.capturedAt, _data: l.dtInicial, _payload: l, _estado: estado, _resposta: resposta, _enviado: enviado, _rotulo: rotulo
    })
    return error ? error.message : null
  }

  // reenvio reconhecido pelo conteúdo: o mesmo período, na mesma obra e serviço, já está no mês
  if (p.modo === 'ligada') {
    const igual = ctx.linhasMes.find(
      (x) => x.obraId === l.obraId && x.servicoId === l.servicoExecutadoId && x.dtInicial === l.dtInicial && x.dtFinal === l.dtFinal
    )
    if (igual) {
      const resposta = {
        ok: true, jaGravado: true, appUuid: l.id, sigaEppId: igual.sigaEppId, valor: igual.valor, qr: igual.qr,
        valorRealizadoMes: ctx.valorRealizadoMes, syncedAt: new Date().toISOString()
      }
      await registrar('enviado', resposta, null)
      return json(resposta)
    }
  }

  const av = await avaliarInsercaoEpp(sessao, ctx, l)
  if ('recusa' in av) return recusar(av.recusa)
  const cabecalho = { mveId: ctx.mve.id, prefixo: ctx.mve.prefixo, chefeEquipeId: av.chefe.id, chefeEquipeNome: av.chefe.nome }
  const corpo = (r: { sigaEppId: number | null; valor: number; qr: number; valorRealizadoMes: number }) => ({
    ok: true,
    appUuid: l.id,
    ...r,
    chefeEquipeId: av.chefe.id,
    chefeEquipeNome: av.chefe.nome,
    transferenciaId: av.input.transferenciaId,
    contratoItemId: av.input.contratoItemId,
    // contrato de outro projeto usado no período (o equipamento não tem item no projeto da obra)
    ...(av.avisos.length > 0 ? { avisos: av.avisos } : {}),
    syncedAt: new Date().toISOString()
  })
  // com mais de um item de contrato vigente, o período leva os candidatos e o critério da escolha
  const contratoDoPeriodo = av.contrato ? { contrato: av.contrato } : {}

  if (p.modo === 'simulacao') {
    // O recálculo do mês (§4.7) em memória: as linhas que já estão no SIGA mais a nova, com o isento do serviço e o
    // preço do item de contrato da própria linha, que é o que a consulta depois do INSERT leria. Nada é atualizado.
    const servico = await getServicoParteDiaria(l.servicoExecutadoId)
    const doMes: Array<{ id: number | string; dtInicial: string; dtFinal: string; isento: boolean; pup: number | null }> = [
      ...ctx.linhasMes.map((x) => ({ id: x.sigaEppId, dtInicial: x.dtInicial, dtFinal: x.dtFinal, isento: x.isento, pup: x.pup })),
      { id: 'nova', dtInicial: l.dtInicial, dtFinal: l.dtFinal, isento: servico?.isento ?? false, pup: av.item.pup }
    ]
    // a mesma ordem da leitura do mês: por data inicial (a nova, com o maior número, fica depois das de mesma data)
    doMes.sort((a, b) => (a.dtInicial < b.dtInicial ? -1 : a.dtInicial > b.dtInicial ? 1 : 0))
    const calc = calcularEppMes(
      doMes.filter((x) => x.pup != null).map((x) => ({ id: x.id, dtInicial: x.dtInicial, dtFinal: x.dtFinal, isento: x.isento, pup: x.pup ?? 0 })),
      ctx.diasNoMes
    )
    const nova = calc.linhas.find((x) => x.id === 'nova')
    const valores = { valor: nova?.vr ?? 0, qr: nova?.qrGravar ?? 0 }
    const resposta = { ...corpo({ sigaEppId: null, ...valores, valorRealizadoMes: calc.valorRealizadoMes }), simulado: true }
    const erro = await registrar('simulado', resposta, {
      cabecalho,
      linhas: [{ sigaEppId: null, ...av.input, ...valores, ...contratoDoPeriodo }],
      // o que o recálculo mudaria nas linhas que já estão no SIGA
      recalculo: calc.linhas.filter((x) => x.id !== 'nova').map((x) => ({ sigaEppId: Number(x.id), valor: x.vr, qr: x.qrGravar }))
    })
    if (erro) return recusar({ status: 500, code: 'REGISTRO_FALHOU', message: erro })
    return json(resposta)
  }

  const gravado = await withTransaction(async (conn) => {
    const sigaEppId = await insertEquipamentoPequeno(conn, av.input)
    // §4.7 — recalcula todas as linhas do mês (linha sem item de contrato fica de fora, como no SIGA web)
    const linhas = await listLinhasMesEpp(ctx.mve.id, ctx.diaInicial, ctx.diaFinal, conn)
    const calc = calcularEppMes(
      linhas
        .filter((x) => x.pup != null)
        .map((x) => ({ id: x.sigaEppId, dtInicial: x.dtInicial, dtFinal: x.dtFinal, isento: x.isento, pup: x.pup ?? 0 })),
      ctx.diasNoMes
    )
    const atualizadas = calc.linhas.map((x) => ({ sigaEppId: Number(x.id), valor: x.vr, qr: x.qrGravar }))
    await updateValoresEpp(conn, atualizadas)
    const nova = calc.linhas.find((x) => Number(x.id) === sigaEppId)
    return { sigaEppId, valor: nova?.vr ?? 0, qr: nova?.qrGravar ?? 0, valorRealizadoMes: calc.valorRealizadoMes, atualizadas }
  })
  const { atualizadas, ...resultado } = gravado
  const resposta = corpo(resultado)
  await registrar('enviado', resposta, {
    cabecalho,
    linhas: [{ sigaEppId: resultado.sigaEppId, ...av.input, valor: resultado.valor, qr: resultado.qr, ...contratoDoPeriodo }],
    recalculo: atualizadas.filter((x) => x.sigaEppId !== resultado.sigaEppId)
  })
  return json(resposta)
}
