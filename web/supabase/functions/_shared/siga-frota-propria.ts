// Carreteiro de frota própria (etapa G3): a ficha de viagens do caminhão PRÓPRIO da empresa. No SIGA ela não tem
// cabeçalho em mvt_carreteiro: as viagens são filhas da linha do dia da Parte Diária (mvt_mve). As regras e o SQL são
// os portados em _shared/monito (carreteiro-proprio.ts, carreteiro-cabecalho.ts, siga-db.ts); aqui fica o que é nosso
// por cima deles, no lugar do que o Monito faz em routes/sync/carreteiro.ts e na guarda em arquivos de proprio.ts:
//   - a ficha que chega antes da parte diária do dia NÃO vai para o SIGA: fica em integracao_documento, com o estado
//     'aguardando' e tudo que é preciso para gravar depois (a ficha, a hora da captura e o usuário do SIGA de quem
//     lançou). No Monito essa espera fica em arquivos;
//   - quem espera é reprocessado quando a parte diária do caminhão é gravada pelo app, quando outra ficha do mesmo
//     caminhão e dia entra, quando o apontador abre a lista do Carreteiro e na rodada de 10 minutos (função siga);
//   - 60 dias sem a parte diária (a validade do Monito), ou uma recusa do SIGA na hora de anexar, encerram a espera:
//     o registro passa a 'recusado', com o motivo, e continua à vista no app e no web;
//   - em simulação nada é gravado nem fica esperando: confere, calcula e registra 'simulado', dizendo se a linha do
//     dia existia ou se a ficha ficaria esperando.
// No Monito um processo só reprocessava de cada vez (a promessa `varrendo`). Aqui várias funções rodam ao mesmo tempo,
// então quem vai anexar segura uma trava do próprio MySQL (GET_LOCK), por caminhão e dia: não grava nada no SIGA e
// cai sozinha se a conexão cair.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import { json } from './cors.ts'
import { lerTodas } from './paginar.ts'
import type { PerfilSiga } from './siga-perfil.ts'
import { pool } from './monito/ctx.ts'
import { avaliarCabecalho } from './monito/carreteiro-cabecalho.ts'
import {
  avaliarAnexo,
  escolherLinha,
  esperaExpirada,
  numeroFichaValido,
  tentarAnexar,
  VALIDADE_DIAS,
  type UsuarioFicha
} from './monito/carreteiro-proprio.ts'
import { dataBR, valorFicha } from './monito/carreteiro-regras.ts'
import { fichaCarreteiroSchema, type FichaCarreteiroDto } from './monito/carreteiro-schema.ts'
import { findViagensProprioJaGravadas, getObraResumo, nextCarreteiroFicha } from './monito/siga-db.ts'

/** Quanto o envio espera a trava do caminhão no dia (outra ficha dele sendo anexada), em segundos. */
const ESPERA_DA_TRAVA_S = 8
/** Por quanto tempo a ficha que o servidor não conseguiu gravar continua na lista do apontador (como no Monito). */
const RECUSADAS_DIAS = 30
const DIA_MS = 86_400_000

interface Recusa {
  status: number
  code: string
  message: string
  extra?: { viagemId?: string; campo?: string }
}
/** Recusa de negócio no formato do Monito: `details` repete os extras, que é o que o app lê. */
function recusar(r: Recusa): Response {
  const extra = r.extra ?? {}
  return json({ error: { code: r.code, message: r.message, ...extra, details: extra } }, r.status)
}

/** "29/11/2026 · CB-10 (frota própria) · 2 viagens": o que a lista de lançamentos mostra. */
export const rotuloDaFichaPropria = (dt: string, caminhao: string, viagens: number): string =>
  `${dataBR(dt)} · ${caminhao} (frota própria) · ${viagens} ${viagens === 1 ? 'viagem' : 'viagens'}`

// ── a trava de quem anexa ────────────────────────────────────────────────────────────────────────────────────
const OCUPADA = Symbol('trava ocupada')

/**
 * Roda `f` com a trava do caminhão no dia. Devolve OCUPADA se outra função está anexando uma ficha dele agora e a
 * espera acabou. Se o servidor não der a trava por outro motivo, segue sem ela: a conferência pelo conteúdo e a
 * revalidação da linha dentro da transação continuam valendo.
 */
async function comTrava<T>(mveId: number, dt: string, esperaS: number, f: () => Promise<T>): Promise<T | typeof OCUPADA> {
  const con = pool()
  const nome = `infrawork:ficha-propria:${mveId}:${dt}`
  let minha = false
  try {
    const [linhas] = await con.query('SELECT GET_LOCK(?, ?) AS ok', [nome, esperaS])
    const ok = (linhas as Array<{ ok: unknown }>)[0]?.ok
    if (ok != null && Number(ok) !== 1) return OCUPADA
    minha = Number(ok) === 1
  } catch { /* sem a trava: segue */ }
  try {
    return await f()
  } finally {
    if (minha) await con.query('SELECT RELEASE_LOCK(?)', [nome]).catch(() => undefined)
  }
}

// ── o registro (integracao_documento) ────────────────────────────────────────────────────────────────────────
interface Documento {
  id: string
  obraId: string
  integracaoId: string
  usuarioId: string | null
  capturadoEm: string | null
  data: string | null
  payload: unknown
  rotulo: string | null
}
type Estado = 'enviado' | 'simulado' | 'aguardando' | 'recusado'

async function gravarDocumento(
  admin: SupabaseClient,
  d: Documento,
  estado: Estado,
  resposta: Record<string, unknown>,
  enviado: unknown
): Promise<string | null> {
  const { error } = await admin.rpc('siga_documento_gravar', {
    _id: d.id, _obra_id: d.obraId, _integracao_id: d.integracaoId, _tipo: 'carreteiro', _usuario_id: d.usuarioId,
    _capturado_em: d.capturadoEm, _data: d.data, _payload: d.payload, _estado: estado, _resposta: resposta, _enviado: enviado,
    _rotulo: d.rotulo
  })
  return error ? error.message : null
}

/** O que a ficha levaria de cabeçalho se fosse de terceiro: aqui é só para o registro e para a tela do web. */
const cabecalhoDoRegistro = (ficha: FichaCarreteiroDto, usuario: UsuarioFicha, extra: Record<string, unknown>) => ({
  proprio: true, obraId: ficha.obraId, mveId: ficha.mveId, dtMovimentacao: ficha.dtMovimentacao, cadastradorNome: usuario.nome,
  ...extra
})

// ── envio (carreteiro_enviar com caminhão próprio) ───────────────────────────────────────────────────────────
export interface PedidoFichaPropria {
  admin: SupabaseClient
  /** A obra do InfraWork, o vínculo dela e o projeto do SIGA a que está ligada. */
  obraId: string
  integracaoId: string
  projeto: number
  /** integracao_obra.gravacao_carreteiro (com o módulo desligado o envio nem chega aqui). */
  modo: 'simulacao' | 'ligada'
  /** O usuário do SIGA de quem lança: é o nome dele que vai gravado. */
  usuario: UsuarioFicha
  /** O perfil dele no SIGA, no módulo do Carreteiro (quem recebe as viagens do caminhão próprio). */
  perfil: PerfilSiga
  /** O usuário do InfraWork (integracao_documento.usuario_id). */
  callerId: string
  ficha: FichaCarreteiroDto
  prefixo: string | null
  /** O registro que já existe com este id (nunca 'enviado': esse é respondido antes de chegar aqui). */
  anterior: { estado: string; resposta: unknown } | null
}

/**
 * A ficha do caminhão próprio, como o POST /sync/carreteiro do Monito: se a linha do dia existe em mvt_mve, as viagens
 * são anexadas a ela numa transação; se não existe, a ficha fica guardada à espera da parte diária.
 */
export async function enviarFichaPropria(p: PedidoFichaPropria): Promise<Response> {
  const { ficha, usuario } = p
  const dt = ficha.dtMovimentacao
  const doc: Documento = {
    id: ficha.id, obraId: p.obraId, integracaoId: p.integracaoId, usuarioId: p.callerId, capturadoEm: ficha.capturedAt, data: dt,
    payload: ficha, rotulo: rotuloDaFichaPropria(dt, (p.prefixo ?? '').trim() || `caminhão ${ficha.mveId}`, ficha.viagens.length)
  }
  const agora = (): string => new Date().toISOString()
  const cabecalhoDaFicha = () =>
    avaliarCabecalho({ perfil: p.perfil, obraId: ficha.obraId, mveId: ficha.mveId, dt, capturedAt: ficha.capturedAt, pararNoPrimeiro: true, proprio: true })

  // ── simulação: confere e calcula contra o SIGA, sem gravar e sem deixar nada esperando ──
  if (p.modo === 'simulacao') {
    // a ficha que já espera a parte diária (guardada com o módulo ligado) não vira simulação
    if (p.anterior?.estado === 'aguardando') return json(p.anterior.resposta)
    const cab = await cabecalhoDaFicha()
    if (cab.bloqueios[0]) return recusar(cab.bloqueios[0])
    const av = await avaliarAnexo(ficha)
    if (av.estado === 'IMPOSSIVEL') return recusar(av)
    const total = valorFicha(av.prep.calculos)
    const base = {
      ok: true, proprio: true, simulado: true, appUuid: ficha.id, tipo: ficha.tipo, fichaConcreto: av.prep.fichaConcreto,
      viagensInseridas: av.prep.gravar.length, valorFicha: total
    }
    const chefe = { chefeEquipeId: cab.chefe?.id ?? null, chefeEquipeNome: cab.chefe?.nome ?? null }
    let resposta: Record<string, unknown>
    let cabecalho: Record<string, unknown>
    if (av.estado === 'AGUARDANDO') {
      const numeroFicha = numeroFichaValido(ficha.ficha)
      resposta = { ...base, aguardariaParteDiaria: true, motivo: av.motivo, sigaMveId: null, numeroFicha, syncedAt: agora() }
      cabecalho = cabecalhoDoRegistro(ficha, usuario, {
        ...chefe, sigaMveId: null, ficha: numeroFicha, fichaConcreto: av.prep.fichaConcreto, valorFicha: total, aguardaria: av.motivo
      })
    } else {
      // o número que a ficha receberia: o digitado (app antigo), o que já está na linha ou o próximo da série da
      // frota própria
      const numeroFicha =
        av.numero ?? (av.linha.ficha?.trim() || null) ??
        (await nextCarreteiroFicha(pool(), av.linha.obraId ?? ficha.obraId, Number(dt.slice(0, 4)), 'proprio'))
      resposta = { ...base, aguardariaParteDiaria: false, sigaMveId: av.linha.sigaMveId, numeroFicha, syncedAt: agora() }
      cabecalho = cabecalhoDoRegistro(ficha, usuario, {
        ...chefe, sigaMveId: av.linha.sigaMveId, ficha: numeroFicha, fichaConcreto: av.prep.fichaConcreto, valorFicha: total
      })
    }
    const erro = await gravarDocumento(p.admin, doc, 'simulado', resposta, { cabecalho, viagens: av.prep.gravar })
    if (erro) return recusar({ status: 500, code: 'REGISTRO_FALHOU', message: erro })
    return json(resposta)
  }

  // ── ligada ──
  const feito = await comTrava(ficha.mveId, dt, ESPERA_DA_TRAVA_S, async (): Promise<{ resposta: Response; anexou: boolean }> => {
    // Reenvio reconhecido pelo conteúdo (ficha gravada pelo Monito, ou anexada aqui sem o registro ter ficado). Roda
    // antes das regras, como no Monito: o que já entrou não vira recusa depois.
    const gravadas = await findViagensProprioJaGravadas({ tipo: ficha.tipo, mveId: ficha.mveId, dtMovimentacao: dt, viagens: ficha.viagens })
    if (gravadas) {
      const resposta = {
        ok: true, proprio: true, jaGravado: true, appUuid: ficha.id, sigaMveId: gravadas.sigaMveId, numeroFicha: gravadas.ficha,
        viagensInseridas: ficha.viagens.length, tipo: ficha.tipo, syncedAt: agora()
      }
      await gravarDocumento(p.admin, doc, 'enviado', resposta, null)
      return { resposta: json(resposta), anexou: false }
    }

    // 6.2–6.7 com as regras do caminhão próprio: a lista "M+C" do chefe; medição e transferência são as da linha
    const cab = await cabecalhoDaFicha()
    if (cab.bloqueios[0]) return { resposta: recusar(cab.bloqueios[0]), anexou: false }
    const chefe = { chefeEquipeId: cab.chefe?.id ?? null, chefeEquipeNome: cab.chefe?.nome ?? null }

    const r = await tentarAnexar(ficha, usuario)
    if (r.estado === 'IMPOSSIVEL') return { resposta: recusar(r), anexou: false }
    if (r.estado === 'AGUARDANDO') {
      // Nº da ficha: o servidor numera ao anexar (série da frota própria). App antigo ainda manda o digitado.
      const resposta = {
        ok: true, proprio: true, aguardandoParteDiaria: true, motivo: r.motivo, appUuid: ficha.id, viagensInseridas: 0,
        tipo: ficha.tipo, numeroFicha: numeroFichaValido(ficha.ficha) ?? undefined, syncedAt: agora()
      }
      const erro = await gravarDocumento(p.admin, doc, 'aguardando', resposta, {
        espera: { usuario: { sub: usuario.sub, nome: usuario.nome }, motivo: r.motivo },
        cabecalho: cabecalhoDoRegistro(ficha, usuario, { ...chefe, sigaMveId: null, ficha: numeroFichaValido(ficha.ficha), fichaConcreto: r.fichaConcreto, valorFicha: r.valorFicha }),
        viagens: r.viagens
      })
      // sem o registro a ficha não ficou guardada em lugar nenhum: o app tem de mandar de novo
      if (erro) return { resposta: recusar({ status: 500, code: 'REGISTRO_FALHOU', message: erro }), anexou: false }
      return { resposta: json(resposta), anexou: false }
    }
    const resposta = {
      ok: true, proprio: true, appUuid: ficha.id, sigaMveId: r.sigaMveId, viagensInseridas: r.viagensInseridas, tipo: ficha.tipo,
      fichaConcreto: r.fichaConcreto, numeroFicha: r.numeroFicha, valorFicha: r.valorFicha, syncedAt: agora()
    }
    // se o registro falhar depois de gravado no SIGA, o reenvio é reconhecido pelo conteúdo
    await gravarDocumento(p.admin, doc, 'enviado', resposta, {
      cabecalho: cabecalhoDoRegistro(ficha, usuario, { ...chefe, sigaMveId: r.sigaMveId, ficha: r.numeroFicha, fichaConcreto: r.fichaConcreto, valorFicha: r.valorFicha }),
      viagens: r.viagens
    })
    return { resposta: json(resposta), anexou: true }
  })
  // 5xx: o app tenta de novo daqui a pouco, e a ficha não é recusada
  if (feito === OCUPADA) throw new Error('Outra ficha deste caminhão está sendo gravada no SIGA agora. O envio é tentado de novo sozinho.')
  // Anexou: aproveita para tentar as outras fichas guardadas do mesmo caminhão e dia (sem derrubar a resposta).
  if (feito.anexou)
    await reprocessarFichasProprias(p.admin, { obraId: p.obraId, projeto: p.projeto }, { mveId: ficha.mveId, dt }).catch(() => undefined)
  return feito.resposta
}

// ── reprocessamento do que espera a parte diária (processarPendentes do Monito) ──────────────────────────────
export interface ResumoFrotaPropria {
  /** fichas que entraram no SIGA nesta rodada */
  anexadas: number
  /** fichas que continuam esperando a parte diária */
  aguardando: number
  /** fichas que expiraram ou que o SIGA recusou de vez */
  recusadas: number
  /** fichas que não puderam ser tentadas agora (ficam para a próxima rodada) */
  erros: number
}

interface DocAguardando {
  id: string
  obra_id: string
  integracao_id: string
  usuario_id: string | null
  capturado_em: string | null
  data: string | null
  payload: unknown
  resposta: Record<string, unknown> | null
  enviado: Record<string, unknown> | null
  rotulo: string | null
  created_at: string
}
const COLUNAS_DO_DOC = 'id, obra_id, integracao_id, usuario_id, capturado_em, data, payload, resposta, enviado, rotulo, created_at'
const documentoDe = (d: DocAguardando): Documento => ({
  id: d.id, obraId: d.obra_id, integracaoId: d.integracao_id, usuarioId: d.usuario_id, capturadoEm: d.capturado_em, data: d.data,
  payload: d.payload, rotulo: d.rotulo
})

/** O usuário do SIGA de quem lançou, guardado com a ficha; em registro antigo sem ele, o vínculo atual do usuário. */
async function usuarioDaEspera(admin: SupabaseClient, d: DocAguardando): Promise<UsuarioFicha | null> {
  const u = (d.enviado?.espera as { usuario?: { sub?: unknown; nome?: unknown } } | undefined)?.usuario
  const sub = Number(u?.sub)
  if (Number.isInteger(sub) && sub > 0 && typeof u?.nome === 'string' && u.nome.trim() !== '') return { sub, nome: u.nome }
  if (!d.usuario_id) return null
  const { data } = await admin
    .from('integracao_usuario')
    .select('externo_id, externo_nome')
    .eq('user_id', d.usuario_id)
    .eq('integracao_id', d.integracao_id)
    .maybeSingle()
  return data ? { sub: Number(data.externo_id), nome: String(data.externo_nome) } : null
}

/** De quais (caminhão, dia) já existe linha do dia no SIGA: uma consulta por dia, para não custar uma dezena por ficha. */
async function paresComLinha(pares: Array<{ mveId: number; dt: string }>): Promise<Set<string>> {
  const porDia = new Map<string, Set<number>>()
  for (const p of pares) porDia.set(p.dt, (porDia.get(p.dt) ?? new Set<number>()).add(p.mveId))
  const com = new Set<string>()
  for (const [dt, mves] of porDia) {
    const [linhas] = await pool().query(
      `SELECT DISTINCT mve_mve_id AS mve FROM mvt_mve WHERE mve_deletado = 'N' AND mve_dt_movimentacao = ? AND mve_mve_id IN (?)`,
      [dt, [...mves]]
    )
    for (const l of linhas as Array<{ mve: unknown }>) com.add(`${Number(l.mve)}|${dt}`)
  }
  return com
}

/**
 * Tenta gravar no SIGA as fichas de frota própria da obra que esperam a parte diária. `filtro` restringe a um
 * caminhão e dia (logo depois de gravar a parte diária dele); sem filtro é a varredura da obra. Com `anexar: false`
 * (módulo fora de 'ligada') só a validade é conferida: nada vai para o SIGA.
 *
 * Diferença do Monito: a ficha sem NENHUMA linha do dia no SIGA não é reavaliada a cada rodada (lá, as viagens são
 * validadas de novo a cada varredura); ela é reavaliada inteira quando a linha aparece.
 */
export async function reprocessarFichasProprias(
  admin: SupabaseClient,
  alvo: { obraId: string; projeto: number },
  filtro: { mveId?: number; dt?: string } = {},
  opcoes: { anexar?: boolean } = {}
): Promise<ResumoFrotaPropria> {
  const anexar = opcoes.anexar !== false
  const r: ResumoFrotaPropria = { anexadas: 0, aguardando: 0, recusadas: 0, erros: 0 }
  const { data: docs, error } = await lerTodas<DocAguardando>((de, ate) => {
    let q = admin.from('integracao_documento').select(COLUNAS_DO_DOC).eq('obra_id', alvo.obraId).eq('tipo', 'carreteiro').eq('estado', 'aguardando')
    if (filtro.dt) q = q.eq('data', filtro.dt)
    if (filtro.mveId != null) q = q.eq('payload->>mveId', String(filtro.mveId))
    // as mais antigas primeiro: é a ordem em que disputam a linha do dia
    return q.order('created_at').order('id').range(de, ate)
  })
  if (error) throw new Error(error.message)
  if (docs.length === 0) return r

  const encerrar = async (d: DocAguardando, code: string, message: string, extra: { viagemId?: string; campo?: string } = {}): Promise<void> => {
    const resposta = { ok: false, proprio: true, recusado: true, appUuid: d.id, error: { code, message, ...extra }, encerradaEm: new Date().toISOString() }
    // o que seria gravado continua no registro, para a tela mostrar as viagens da ficha
    if (await gravarDocumento(admin, documentoDe(d), 'recusado', resposta, d.enviado)) r.erros += 1
    else r.recusadas += 1
  }
  /** Continua esperando; o motivo guardado acompanha o que o SIGA diz agora. */
  const esperar = async (d: DocAguardando, motivo: string): Promise<void> => {
    r.aguardando += 1
    if (d.resposta?.motivo === motivo) return
    const espera = { ...((d.enviado?.espera as Record<string, unknown> | undefined) ?? {}), motivo }
    await gravarDocumento(admin, documentoDe(d), 'aguardando', { ...(d.resposta ?? {}), motivo }, { ...(d.enviado ?? {}), espera })
  }

  // 1. validade e leitura da ficha guardada (sem tocar no SIGA)
  const vivas: Array<{ doc: DocAguardando; ficha: FichaCarreteiroDto }> = []
  for (const d of docs) {
    if (esperaExpirada(d.created_at)) {
      await encerrar(d, 'EXPIRADA', `Expirou: ${VALIDADE_DIAS} dias sem a parte diária do dia.`)
      continue
    }
    const lida = fichaCarreteiroSchema.safeParse(d.payload)
    if (!lida.success) {
      await encerrar(d, 'FICHA_ILEGIVEL', 'A ficha guardada não pôde ser lida. Lance as viagens de novo.')
      continue
    }
    vivas.push({ doc: d, ficha: lida.data })
  }
  if (vivas.length === 0) return r
  if (!anexar) {
    r.aguardando += vivas.length
    return r
  }

  // 2. só vale tentar onde já existe linha do dia
  const comLinha = await paresComLinha(vivas.map((v) => ({ mveId: v.ficha.mveId, dt: v.ficha.dtMovimentacao })))
  for (const { doc, ficha } of vivas) {
    const dt = ficha.dtMovimentacao
    try {
      if (!comLinha.has(`${ficha.mveId}|${dt}`)) {
        const semLinha = escolherLinha([], ficha, null)
        await esperar(doc, 'motivo' in semLinha ? semLinha.motivo : String(doc.resposta?.motivo ?? ''))
        continue
      }
      const usuario = await usuarioDaEspera(admin, doc)
      if (!usuario) {
        await encerrar(doc, 'USUARIO_SEM_VINCULO', 'Quem lançou a ficha não está mais ligado a um usuário do SIGA. Lance as viagens de novo.')
        continue
      }
      const feito = await comTrava(ficha.mveId, dt, 0, async (): Promise<void> => {
        // enquanto a trava era de outra função, ela pode ter gravado esta mesma ficha
        const { data: atual } = await admin.from('integracao_documento').select('estado').eq('id', doc.id).maybeSingle()
        if (atual?.estado !== 'aguardando') return
        // a obra da ficha continua sendo do projeto ligado a esta obra do InfraWork
        const obra = await getObraResumo(ficha.obraId)
        if (!obra || obra.projetoId !== alvo.projeto) {
          await encerrar(doc, 'PROJETO_NAO_AUTORIZADO', 'A obra da ficha não é mais do projeto do SIGA ligado a esta obra.')
          return
        }
        const cabecalho = (doc.enviado?.cabecalho as Record<string, unknown> | undefined) ?? cabecalhoDoRegistro(ficha, usuario, {})
        const gravadas = await findViagensProprioJaGravadas({ tipo: ficha.tipo, mveId: ficha.mveId, dtMovimentacao: dt, viagens: ficha.viagens })
        if (gravadas) {
          const resposta = {
            ok: true, proprio: true, jaGravado: true, appUuid: ficha.id, sigaMveId: gravadas.sigaMveId, numeroFicha: gravadas.ficha,
            viagensInseridas: ficha.viagens.length, tipo: ficha.tipo, syncedAt: new Date().toISOString()
          }
          const erro = await gravarDocumento(admin, documentoDe(doc), 'enviado', resposta, {
            cabecalho: { ...cabecalho, sigaMveId: gravadas.sigaMveId, ficha: gravadas.ficha }, viagens: doc.enviado?.viagens ?? []
          })
          if (erro) r.erros += 1
          else r.anexadas += 1
          return
        }
        const res = await tentarAnexar(ficha, usuario)
        if (res.estado === 'IMPOSSIVEL') return await encerrar(doc, res.code, res.message, res.extra)
        if (res.estado === 'AGUARDANDO') return await esperar(doc, res.motivo)
        const resposta = {
          ok: true, proprio: true, appUuid: ficha.id, sigaMveId: res.sigaMveId, viagensInseridas: res.viagensInseridas, tipo: ficha.tipo,
          fichaConcreto: res.fichaConcreto, numeroFicha: res.numeroFicha, valorFicha: res.valorFicha, syncedAt: new Date().toISOString()
        }
        // se o registro falhar depois de gravado no SIGA, a próxima rodada reconhece a ficha pelo conteúdo
        await gravarDocumento(admin, documentoDe(doc), 'enviado', resposta, {
          cabecalho: { ...cabecalho, sigaMveId: res.sigaMveId, ficha: res.numeroFicha, fichaConcreto: res.fichaConcreto, valorFicha: res.valorFicha },
          viagens: res.viagens
        })
        r.anexadas += 1
      })
      // outra função está anexando uma ficha deste caminhão agora: fica para a próxima rodada
      if (feito === OCUPADA) r.aguardando += 1
    } catch (e) {
      r.erros += 1
      console.warn('[frota própria] falha ao reprocessar a ficha guardada', doc.id, e instanceof Error ? e.message : String(e))
    }
  }
  return r
}

// ── a lista do apontador (GET /carreteiro/proprio/pendentes do Monito) ───────────────────────────────────────
export interface FichaNoServidor {
  id: string
  dtMovimentacao: string
  mveId: number
  obraId: number
  ficha: string | null
  viagens: number
  recebidaEm: string
  motivo: string | null
  resultado?: string
  /** "29/11/2026 · CB-10 (frota própria) · 2 viagens" */
  rotulo: string | null
}

/**
 * As fichas de frota própria do usuário nesta obra que o servidor está guardando (a parte diária do dia ainda não
 * existe) e as que ele não conseguiu gravar (últimos 30 dias). `ids` são as fichas que o aparelho tem como "aguardando
 * a parte diária": das que já entraram no SIGA volta a resposta guardada, para o aparelho acertar a situação delas.
 */
export async function fichasPropriasDoUsuario(
  admin: SupabaseClient,
  obraId: string,
  usuarioId: string,
  ids: string[]
): Promise<{ pendentes: FichaNoServidor[]; recusadas: FichaNoServidor[]; gravadas: Array<{ id: string; resposta: Record<string, unknown> }> }> {
  const { data, error } = await admin
    .from('integracao_documento')
    .select('id, estado, data, payload, resposta, rotulo, created_at, processado_em')
    .eq('obra_id', obraId)
    .eq('usuario_id', usuarioId)
    .eq('tipo', 'carreteiro')
    .in('estado', ['aguardando', 'recusado'])
    .order('created_at', { ascending: false })
    .order('id')
    .limit(200)
  if (error) throw new Error(error.message)
  const pendentes: FichaNoServidor[] = []
  const recusadas: FichaNoServidor[] = []
  const limite = Date.now() - RECUSADAS_DIAS * DIA_MS
  for (const d of data ?? []) {
    const p = (d.payload ?? {}) as Partial<FichaCarreteiroDto>
    const resposta = (d.resposta ?? {}) as { motivo?: unknown; error?: { code?: unknown; message?: unknown } }
    const item: FichaNoServidor = {
      id: d.id, dtMovimentacao: String(p.dtMovimentacao ?? d.data ?? ''), mveId: Number(p.mveId ?? 0), obraId: Number(p.obraId ?? 0),
      ficha: numeroFichaValido(p.ficha), viagens: Array.isArray(p.viagens) ? p.viagens.length : 0, recebidaEm: d.created_at,
      motivo: typeof resposta.motivo === 'string' ? resposta.motivo : null, rotulo: d.rotulo
    }
    if (d.estado === 'aguardando') pendentes.push(item)
    else if (!d.processado_em || Date.parse(d.processado_em) >= limite)
      recusadas.push({
        ...item,
        resultado: resposta.error?.message
          ? resposta.error.code === 'EXPIRADA' ? String(resposta.error.message) : `${String(resposta.error.code ?? '')}: ${String(resposta.error.message)}`
          : undefined
      })
  }
  const pedidos = [...new Set(ids)].slice(0, 100)
  let gravadas: Array<{ id: string; resposta: Record<string, unknown> }> = []
  if (pedidos.length) {
    const { data: jaForam, error: gErr } = await admin
      .from('integracao_documento')
      .select('id, resposta')
      .in('id', pedidos)
      .eq('obra_id', obraId)
      .eq('usuario_id', usuarioId)
      .eq('tipo', 'carreteiro')
      .eq('estado', 'enviado')
    if (gErr) throw new Error(gErr.message)
    gravadas = (jaForam ?? []).map((d) => ({ id: d.id as string, resposta: (d.resposta ?? {}) as Record<string, unknown> }))
  }
  const porData = (a: FichaNoServidor, b: FichaNoServidor): number => b.dtMovimentacao.localeCompare(a.dtMovimentacao)
  return { pendentes: pendentes.sort(porData), recusadas: recusadas.sort(porData), gravadas }
}
