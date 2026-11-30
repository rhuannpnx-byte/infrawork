import { create } from 'zustand'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import { db } from '@/core/db/dexie'
import { requestPersistentStorage } from '@/core/platform/persistStorage'
import {
  itensDoPacoteCarreteiro,
  partesDoPacoteCarreteiro,
} from '@/features/carreteiroSiga/pacoteCarreteiro'
import { falhaPassageira } from '@/features/carreteiroSiga/recusa'
import { itensDoPacotePd, partesDoPacotePd } from '@/features/parteDiariaSiga/pacoteParteDiaria'
import { hojeSP } from '@/features/parteDiariaSiga/parteDiariaRegras'
import {
  MODULOS_DE_PACOTE,
  apagarPacote,
  guardarPacote,
  moduloLigado,
  registrarFalha,
  type ModuloPacote,
  type PacoteEstado,
} from './pacotes'

export { moduloLigado }

/**
 * QUEM BAIXA OS PACOTES DO SIGA, E QUANDO (a outra metade de `pacotes.ts`).
 *
 * O app baixa sozinho, sem o operador abrir tela nenhuma: ao entrar, ao abrir o app com rede, quando a rede volta e
 * no ciclo de envio (`foregroundSync`, a cada minuto com o app visível). Para cada obra liberada ao usuário, depois
 * do catálogo geral dela, baixa o pacote de cada módulo do SIGA que está ligado ou em simulação na obra. Módulo
 * desligado não é baixado, e o que estiver guardado dele sai; obra que deixou de ser do usuário também.
 *
 * Um pacote é UMA chamada à função `siga-campo` (que abre uma conexão com o SIGA). Para não gastar dados nem
 * carregar o SIGA à toa, cada pacote só é renovado quando vence:
 *   - Parte Diária da obra atual: a cada 30 minutos (o horímetro inicial e as linhas do dia mudam conforme a obra
 *     lança); 2 horas quando o pacote é grande (quem vê a empresa inteira);
 *   - Carreteiro da obra atual: a cada 4 horas (são cadastros);
 *   - as outras obras do usuário: a cada 12 horas;
 *   - virou o dia: renova na primeira oportunidade (chefe, caminhões e medição são os da data), respeitado um
 *     intervalo mínimo de 15 minutos;
 *   - abrir o módulo renova o que tem mais de 15 minutos, e "Atualizar agora" renova na hora.
 * Tentativa que falha é repetida com espera crescente (1, 5, 15, 30 e 60 minutos); recusa do servidor (usuário sem
 * vínculo com o SIGA, sem permissão), a cada 30 minutos. O pacote guardado nunca é apagado por uma falha.
 */

const MIN = 60_000

export const INTERVALO = {
  parteDiariaDaObraAtual: 30 * MIN,
  parteDiariaGrande: 120 * MIN,
  carreteiroDaObraAtual: 4 * 60 * MIN,
  outrasObras: 12 * 60 * MIN,
  /** virou o dia, mas o pacote acabou de ser baixado (ou o relógio do aparelho está em outro dia) */
  minimoNoOutroDia: 15 * MIN,
  /** o módulo foi aberto: renova o que tem mais do que isto */
  aoAbrirOModulo: 15 * MIN,
  /** o servidor disse que o módulo está desligado (o catálogo da obra ainda dizia ligado) */
  semPacote: 30 * MIN,
} as const

/**
 * Acima disto o pacote da Parte Diária é renovado com menos frequência. É o caso do administrador do SIGA, que vê a
 * empresa inteira: medido na cópia local com 1.200 equipamentos a mais, o pacote tem uns 850 KB e custa ao SIGA
 * alguns segundos de consulta (`web/scripts/siga-local/pacotes-teste.mjs`). O do apontador de uma obra tem uns 16 KB.
 */
export const PACOTE_GRANDE_BYTES = 400_000

const ESPERA_DE_REDE = [1 * MIN, 5 * MIN, 15 * MIN, 30 * MIN, 60 * MIN]
const ESPERA_DE_RECUSA = 30 * MIN

/** Quanto esperar antes de tentar de novo depois de `falhas` tentativas seguidas sem sucesso. */
export function esperaDepoisDeFalha(falhas: number, tipo: 'rede' | 'recusa'): number {
  if (tipo === 'recusa') return ESPERA_DE_RECUSA
  const i = Math.min(Math.max(falhas, 1), ESPERA_DE_REDE.length) - 1
  return ESPERA_DE_REDE[i]!
}

function intervaloDoPacote(modulo: ModuloPacote, obraAtual: boolean, bytes: number | null): number {
  if (!obraAtual) return INTERVALO.outrasObras
  if (modulo === 'carreteiro') return INTERVALO.carreteiroDaObraAtual
  return (bytes ?? 0) > PACOTE_GRANDE_BYTES
    ? INTERVALO.parteDiariaGrande
    : INTERVALO.parteDiariaDaObraAtual
}

export interface CriterioDeDownload {
  modulo: ModuloPacote
  obraAtual: boolean
  agora: number
  /** hoje, no fuso de São Paulo */
  hoje: string
  /** ignora intervalos e esperas ("Atualizar agora") */
  forcar?: boolean
  /** renova o que tiver mais do que isto (ao abrir o módulo) */
  idadeMaximaMs?: number
}

/** O pacote precisa ser baixado agora? Lógica pura. */
export function precisaBaixar(e: PacoteEstado | undefined, c: CriterioDeDownload): boolean {
  if (c.forcar) return true
  const desdeATentativa = e?.tentativaEm != null ? c.agora - e.tentativaEm : Infinity
  // relógio do aparelho voltou no tempo: não dá para confiar nas esperas
  if (desdeATentativa < 0) return true
  if (e?.erro) return desdeATentativa >= esperaDepoisDeFalha(e.falhas, e.erro.tipo)
  if (!e || e.baixadoEm == null) return desdeATentativa >= INTERVALO.semPacote
  const idade = c.agora - e.baixadoEm
  if (idade < 0) return true
  if (c.idadeMaximaMs != null && idade >= c.idadeMaximaMs) return true
  if (e.dataRef !== c.hoje && idade >= INTERVALO.minimoNoOutroDia) return true
  return idade >= intervaloDoPacote(c.modulo, c.obraAtual, e.bytes)
}

// ---------------------------------------------------------------------------
//  Andamento (para a tela inicial dizer que está baixando)
// ---------------------------------------------------------------------------

export interface AndamentoDosPacotes {
  rodando: boolean
  /** o pacote que está sendo baixado agora */
  atual: { obraId: string; modulo: ModuloPacote } | null
  /** pacotes desta rodada e quantos já terminaram */
  total: number
  feitos: number
  /** os que ainda vão ser baixados nesta rodada (inclui o atual) */
  fila: Array<{ obraId: string; modulo: ModuloPacote }>
}

const PARADO: AndamentoDosPacotes = { rodando: false, atual: null, total: 0, feitos: 0, fila: [] }

export const usePacotesAndamento = create<AndamentoDosPacotes>(() => PARADO)

// ---------------------------------------------------------------------------
//  Rodada
// ---------------------------------------------------------------------------

export interface PedidoDeSincronia {
  /** baixa agora, sem olhar intervalo nem espera ("Atualizar agora") */
  forcar?: boolean
  /** só esta obra (a que acabou de ser escolhida, ou a do módulo aberto) */
  obraId?: string | null
  /** só estes módulos */
  modulos?: ModuloPacote[]
  /** renova o que tiver mais do que isto */
  idadeMaximaMs?: number
  motivo?: string
}

let fila: Promise<void> = Promise.resolve()
let simplesEsperando = false
let persistenciaPedida = false

/**
 * Baixa os pacotes que venceram. Uma rodada de cada vez; a rodada simples (a do ciclo de envio) não se acumula. A
 * promessa termina quando a rodada pedida termina, com sucesso ou não: nunca rejeita.
 */
export function sincronizarPacotes(p: PedidoDeSincronia = {}): Promise<void> {
  const simples = !p.forcar && !p.obraId && !p.modulos && p.idadeMaximaMs == null
  if (simples) {
    if (simplesEsperando) return fila
    simplesEsperando = true
  }
  const rodada = fila
    .then(() => {
      if (simples) simplesEsperando = false
      return rodar(p)
    })
    .catch((e) => {
      console.warn('[pacotesSync] rodada falhou:', e)
      usePacotesAndamento.setState(PARADO)
    })
  fila = rodada
  return rodada
}

async function rodar(p: PedidoDeSincronia): Promise<void> {
  const sessao = sessionStore.current()
  if (!sessao || sessionStore.serverRejectedToken()) return
  const [obras, catalogos, estados] = await Promise.all([
    db.cat_obra.toArray(),
    db.cat_catalogo.toArray(),
    db.pacote_estado.toArray(),
  ])
  const catalogoDe = new Map(catalogos.map((c) => [c.obraId, c]))
  const obraIds = new Set(obras.map((o) => o.id))

  // O que não é mais para estar guardado: pacote de obra que saiu da lista do usuário, de módulo que foi desligado
  // na obra (só quando o catálogo dela diz) ou de outro usuário.
  for (const e of estados) {
    const catalogo = catalogoDe.get(e.obraId)
    const sobra =
      !obraIds.has(e.obraId) ||
      e.usuarioId !== sessao.userId ||
      (catalogo != null && !moduloLigado(catalogo, e.modulo))
    if (sobra) await apagarPacote(e.obraId, e.modulo)
  }

  const agora = Date.now()
  const hoje = hojeSP(new Date(agora))
  const estadoDe = new Map(
    estados.map((e) => [`${e.obraId}|${e.modulo}`, e.usuarioId === sessao.userId ? e : undefined]),
  )
  // a obra atual primeiro: é nela que o operador vai lançar
  const ordem = [...obras].sort((a, b) =>
    a.id === sessao.obraAtualId ? -1 : b.id === sessao.obraAtualId ? 1 : 0,
  )
  const devidos: Array<{ obraId: string; modulo: ModuloPacote }> = []
  for (const obra of ordem) {
    if (p.obraId && obra.id !== p.obraId) continue
    const catalogo = catalogoDe.get(obra.id)
    // sem o catálogo da obra não se sabe quais módulos ela tem: ele é baixado antes (catalogSync)
    if (!catalogo) continue
    for (const modulo of MODULOS_DE_PACOTE) {
      if (p.modulos && !p.modulos.includes(modulo)) continue
      if (!moduloLigado(catalogo, modulo)) continue
      const devido = precisaBaixar(estadoDe.get(`${obra.id}|${modulo}`), {
        modulo,
        obraAtual: obra.id === sessao.obraAtualId,
        agora,
        hoje,
        forcar: p.forcar,
        idadeMaximaMs: p.idadeMaximaMs,
      })
      if (devido) devidos.push({ obraId: obra.id, modulo })
    }
  }
  if (devidos.length === 0) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return

  console.info('[pacotesSync]', p.motivo ?? 'rodada', '→', devidos.length, 'pacote(s)')
  usePacotesAndamento.setState({
    rodando: true,
    atual: null,
    total: devidos.length,
    feitos: 0,
    fila: devidos,
  })
  try {
    for (const [i, alvo] of devidos.entries()) {
      usePacotesAndamento.setState({ atual: alvo, fila: devidos.slice(i) })
      const fim = await baixar(alvo.obraId, alvo.modulo, sessao.userId)
      usePacotesAndamento.setState({ feitos: i + 1 })
      // sem rede (ou sem sessão) as próximas falhariam igual
      if (fim === 'parar') break
    }
  } finally {
    usePacotesAndamento.setState(PARADO)
  }
}

/** Baixa e guarda um pacote. 'parar' = não adianta tentar os próximos agora. */
async function baixar(
  obraId: string,
  modulo: ModuloPacote,
  usuarioId: string,
): Promise<'ok' | 'falhou' | 'parar'> {
  try {
    const guardado =
      modulo === 'carreteiro' ? await baixarCarreteiro(obraId) : await baixarParteDiaria(obraId)
    const agora = Date.now()
    // quem saiu ou trocou de usuário no meio do download não recebe o pacote do outro
    if (sessionStore.current()?.userId !== usuarioId) return 'parar'
    if (guardado.modo === 'desligada') {
      // o servidor diz que o módulo está desligado (o catálogo da obra ainda não soube): nada a guardar
      await apagarPacote(obraId, modulo)
      await db.pacote_estado.put({
        obraId,
        modulo,
        usuarioId,
        baixadoEm: null,
        dataRef: null,
        bytes: null,
        modo: 'desligada',
        itens: null,
        tentativaEm: agora,
        falhas: 0,
        erro: null,
      })
      return 'ok'
    }
    await guardarPacote({ obraId, modulo, usuarioId, agora, ...guardado })
    if (!persistenciaPedida) {
      // com dados guardados, pede de novo ao navegador que não os apague (ele pode ter negado antes)
      persistenciaPedida = true
      void requestPersistentStorage()
    }
    return 'ok'
  } catch (err) {
    const agora = Date.now()
    const mensagem = err instanceof Error ? err.message : String(err)
    if (falhaPassageira(err)) {
      const api = err instanceof ApiError ? err : null
      if (api?.isUnauthorized) sessionStore.markTokenExpired()
      await registrarFalha(obraId, modulo, usuarioId, { tipo: 'rede', mensagem }, agora).catch(
        () => undefined,
      )
      // erro do servidor pode ser só deste pacote; sem rede e sem sessão, é de todos
      return !api || api.isOffline || api.isUnauthorized ? 'parar' : 'falhou'
    }
    const code = err instanceof ApiError ? (err.code ?? `HTTP_${err.status}`) : null
    await registrarFalha(obraId, modulo, usuarioId, { tipo: 'recusa', mensagem, code }, agora).catch(
      () => undefined,
    )
    return 'falhou'
  }
}

type Baixado = Pick<
  Parameters<typeof guardarPacote>[0],
  'dataRef' | 'bytes' | 'modo' | 'itens' | 'partes'
>

async function baixarCarreteiro(obraId: string): Promise<Baixado> {
  const { pacote, bytes } = await sigaCampoEndpoints.carreteiroPacote(obraId)
  return {
    dataRef: pacote.base.dt,
    bytes,
    modo: pacote.base.modo,
    itens: itensDoPacoteCarreteiro(pacote),
    partes: partesDoPacoteCarreteiro(pacote),
  }
}

async function baixarParteDiaria(obraId: string): Promise<Baixado> {
  const { pacote, bytes } = await sigaCampoEndpoints.parteDiariaPacote(obraId)
  return {
    dataRef: pacote.base.dt,
    bytes,
    modo: pacote.base.modo,
    itens: itensDoPacotePd(pacote),
    partes: partesDoPacotePd(pacote),
  }
}
