import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { PRAZO_CONFERENCIA, sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { db } from '@/core/db/dexie'
import { quandoGuardado } from '@/core/offline/pacotes'
import {
  useParteDoPacote,
  useSituacaoDasListas,
  type SituacaoDasListas,
} from '@/core/offline/usePacotes'
import { falhaPassageira } from '@/features/carreteiroSiga/recusa'
import { montarContextoLocal } from './contextoLocal'
import {
  PARTE_BASE,
  PARTE_MVES,
  equipesDaObra,
  parteDoDetalhe,
  servicosDoPar,
  type BaseDoPacotePd,
  type DetalheDoEquipamento,
  type MveDoPacote,
} from './pacoteParteDiaria'
import { carregarApoioOffline } from './parteDiariaOffline'
import { hojeSP, mesDe } from './parteDiariaRegras'
import { useParteDiariaSigaStore } from './parteDiariaSigaStore'
import type {
  ContextoParteDiaria,
  EquipeParte,
  LinhaEppSiga,
  ModoParteDiaria,
  ObraParte,
  ServicoParteDto,
} from './tipos'

/**
 * Leituras da Parte Diária. As LISTAS (equipamentos, obras, serviços, equipes) vêm sempre do pacote guardado no
 * aparelho (`core/offline`): a tela não consulta o SIGA para abrir um seletor, e funciona igual com rede e sem ela.
 *
 * O CONTEXTO do equipamento na data (contrato, horímetro inicial, dia novo ou frações, bloqueios) é montado no
 * aparelho, com o detalhe do equipamento que o pacote traz e as regras do SIGA (`contextoLocal.ts`). A conferência
 * no servidor (`parte_diaria_contexto`) é de MELHOR ESFORÇO: com rede, a resposta dele passa a valer (ele sabe o que
 * foi lançado depois do pacote); sem rede, ou com o sinal fraco, o lançamento segue com o do aparelho. O servidor
 * confere tudo de novo no envio.
 *
 * Recusa do servidor (usuário sem vínculo com o SIGA, equipamento fora da lista…) não é falta de rede: aparece com o
 * motivo.
 */

/** Contexto conferido no servidor há menos do que isto não é pedido de novo (os passos abrem um atrás do outro). */
export const FRESCO_MS = 2 * 60_000

const mensagemDe = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// ---- modo do módulo na obra ------------------------------------------------------------------------------------

/**
 * Modo da Parte Diária na obra, lido do aparelho (sem chamar o servidor): o do catálogo da obra (`campo_catalogo`,
 * renovado a cada ciclo de envio) ou o que o SIGA disse no último pacote, o que for mais novo. `undefined` enquanto
 * lê; `null` quando nenhum dos dois diz.
 */
export function useModoParteDiaria(
  obraId: string | null | undefined,
): ModoParteDiaria | null | undefined {
  return useLiveQuery(async (): Promise<ModoParteDiaria | null> => {
    if (!obraId) return null
    const [obra, pacote] = await Promise.all([
      db.cat_catalogo.get(obraId),
      db.pacote_estado.get([obraId, 'parte_diaria']),
    ])
    const daObra = obra?.obra?.parte_diaria_externa ?? null
    const doSiga = pacote?.modo ?? null
    const quando = pacote?.baixadoEm ?? pacote?.tentativaEm ?? 0
    if (obra && daObra && doSiga) return quando >= obra.fetchedAt ? doSiga : daObra
    return doSiga ?? daObra
  }, [obraId])
}

// ---- o pacote guardado -----------------------------------------------------------------------------------------

export interface ListasParteDiariaState {
  base: BaseDoPacotePd | null
  /** lendo do aparelho, ou baixando pela primeira vez */
  loading: boolean
  listas: SituacaoDasListas
  /** o SIGA não liberou a Parte Diária ao usuário (sem vínculo, sem permissão, apoio sem chefe…) */
  recusa: string | null
}

/** A base do pacote (obras, serviços, equipes, sessão) e a situação das listas guardadas. */
export function useListasParteDiaria(obraId: string | null | undefined): ListasParteDiariaState {
  const lida = useParteDoPacote<BaseDoPacotePd>(obraId, 'parte_diaria', PARTE_BASE)
  const listas = useSituacaoDasListas(obraId, 'parte_diaria')
  const base = lida ?? null
  return {
    base,
    loading: !!obraId && (lida === undefined || listas.lendo || (!base && listas.baixando)),
    listas,
    recusa: listas.recusa,
  }
}

// ---- equipamentos do mês ---------------------------------------------------------------------------------------

export interface MvesParteState {
  items: MveDoPacote[]
  loading: boolean
  /** há lista guardada no aparelho */
  tem: boolean
  listas: SituacaoDasListas
  /** o servidor recusou (sem permissão, usuário sem vínculo com o SIGA…) */
  recusa: string | null
  /**
   * Equipamentos que o usuário vê no SIGA e que não estão na lista porque não têm obra para lançar neste projeto
   * (estão com um chefe de equipe que não tem o projeto). Acontece com o administrador, que vê a empresa inteira.
   */
  foraDoProjeto: number
}

/**
 * Os equipamentos que o usuário pode lançar nesta obra, do pacote guardado: os que o SIGA libera para ele e que têm
 * obra no projeto ligado.
 */
export function useMvesParteDiaria(obraId: string | null | undefined): MvesParteState {
  const mves = useParteDoPacote<MveDoPacote[]>(obraId, 'parte_diaria', PARTE_MVES)
  const base = useParteDoPacote<BaseDoPacotePd>(obraId, 'parte_diaria', PARTE_BASE)
  const listas = useSituacaoDasListas(obraId, 'parte_diaria')
  return useMemo(
    () => ({
      items: mves ?? [],
      loading: !!obraId && (mves === undefined || listas.lendo || (mves == null && listas.baixando)),
      tem: mves != null,
      listas,
      recusa: listas.recusa,
      foraDoProjeto: base?.foraDoProjeto ?? 0,
    }),
    [obraId, mves, base, listas],
  )
}

// ---- contexto do equipamento no dia (a conferência do módulo) ---------------------------------------------------

export interface ContextoState {
  /**
   * loading = ainda sem contexto nenhum; live = conferido no servidor; cache = o montado no aparelho, com o pacote
   * guardado; offline e erro = sem contexto (o equipamento não está no pacote e o servidor não respondeu)
   */
  status: 'idle' | 'loading' | 'live' | 'cache' | 'offline' | 'erro'
  contexto: ContextoParteDiaria | null
  /** a conferência no servidor está em curso (já pode haver o contexto do aparelho) */
  conferindo: boolean
  /** aviso para a tela (sem rede, contexto do aparelho…) */
  message: string | null
  /** o servidor recusou montar o contexto (equipamento fora da lista, usuário sem vínculo…) */
  recusa: { code: string; message: string } | null
}

const CTX_IDLE: ContextoState = {
  status: 'idle',
  contexto: null,
  conferindo: false,
  message: null,
  recusa: null,
}

type Conferencia =
  | { tipo: 'ok'; contexto: ContextoParteDiaria }
  | { tipo: 'recusa'; code: string; message: string }
  /** sem resposta: sem rede, sinal fraco ou servidor fora */
  | { tipo: 'falha'; semRede: boolean; message: string }

// O último contexto conferido no servidor de cada (obra, equipamento, data): quem acabou de conferir no passo
// anterior não confere de novo. É só para não repetir a consulta; o que vale sem rede é o pacote guardado.
const conferidos = new Map<string, { contexto: ContextoParteDiaria; em: number }>()

/** Esquece as conferências guardadas (logout, testes). */
export function esquecerConferencias(): void {
  conferidos.clear()
}

/** Pergunta o contexto ao servidor, com prazo curto. `frescoMs` > 0 aceita o conferido há menos desse tempo. */
export async function conferirContexto(
  obraId: string,
  mveId: number,
  dt: string,
  frescoMs = 0,
): Promise<Conferencia> {
  const chave = `${obraId}:${mveId}:${dt}`
  const previo = conferidos.get(chave)
  if (previo && frescoMs > 0 && Date.now() - previo.em < frescoMs) {
    return { tipo: 'ok', contexto: previo.contexto }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { tipo: 'falha', semRede: true, message: 'Sem conexão com o servidor' }
  }
  try {
    const contexto = await sigaCampoEndpoints.parteDiariaContexto(
      obraId,
      mveId,
      dt,
      PRAZO_CONFERENCIA,
    )
    conferidos.set(chave, { contexto, em: Date.now() })
    return { tipo: 'ok', contexto }
  } catch (err) {
    const message = mensagemDe(err)
    if (!falhaPassageira(err)) {
      const code =
        err instanceof ApiError ? (err.code ?? `HTTP_${err.status}`) : 'RECUSA_DO_SERVIDOR'
      return { tipo: 'recusa', code, message }
    }
    return { tipo: 'falha', semRede: err instanceof ApiError && err.isOffline, message }
  }
}

/** Períodos de pequeno porte deste equipamento que estão na fila do aparelho (o SIGA ainda não os tem). */
function usePeriodosNaFila(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
): LinhaEppSiga[] | undefined {
  return useLiveQuery(async (): Promise<LinhaEppSiga[]> => {
    if (!obraId || mveId == null) return []
    const fila = await db.out_parte_diaria_siga.where('mveId').equals(mveId).toArray()
    return fila
      .filter(
        (f) =>
          f.obraId === obraId &&
          f.epp != null &&
          f.syncStatus !== 'SYNCED' &&
          f.syncStatus !== 'REJEITADA',
      )
      .map((f, i) => ({
        sigaEppId: -(i + 1),
        obraId: f.epp!.obraId,
        obraCodigo: null,
        servicoId: f.epp!.servicoExecutadoId,
        servicoNome: null,
        dtInicial: f.epp!.dtInicial,
        dtFinal: f.epp!.dtFinal,
        valor: 0,
        isento: false,
        pup: null,
      }))
  }, [obraId, mveId])
}

/** O contexto montado no aparelho, com o pacote guardado. `undefined` enquanto lê; `null` = não dá para montar. */
function useContextoLocal(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
  dt: string,
): { contexto: ContextoParteDiaria | null | undefined; guardadoEm: number | null } {
  const ativo = !!obraId && mveId != null
  const base = useParteDoPacote<BaseDoPacotePd>(obraId, 'parte_diaria', PARTE_BASE, ativo)
  const mves = useParteDoPacote<MveDoPacote[]>(obraId, 'parte_diaria', PARTE_MVES, ativo)
  const detalhe = useParteDoPacote<DetalheDoEquipamento>(
    obraId,
    'parte_diaria',
    mveId != null ? parteDoDetalhe(mveId) : null,
    ativo,
  )
  const naFila = usePeriodosNaFila(obraId, mveId)
  const listas = useSituacaoDasListas(obraId, 'parte_diaria')
  const hoje = hojeSP()
  const contexto = useMemo(() => {
    if (!ativo) return null
    if (base === undefined || mves === undefined || detalhe === undefined || naFila === undefined) {
      return undefined
    }
    const mve = (mves ?? []).find((m) => m.id === mveId)
    if (!base || !mve || !detalhe) return null
    const local = montarContextoLocal({ base, mve, detalhe, dt, hoje })
    // pequeno porte: os períodos deste equipamento que ainda estão na fila do aparelho contam como lançados (o
    // novo período não pode se sobrepor a eles)
    if (local?.tipo === 'EPP') {
      const doMes = naFila.filter((p) => mesDe(p.dtInicial) === mesDe(dt))
      if (doMes.length > 0) return { ...local, linhasMes: [...local.linhasMes, ...doMes] }
    }
    return local
  }, [ativo, base, mves, detalhe, naFila, mveId, dt, hoje])
  return { contexto, guardadoEm: listas.guardadoEm }
}

export function useContextoParteDiaria(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
  dt: string,
  frescoMs = 0,
): ContextoState & { recarregar: () => void } {
  const local = useContextoLocal(obraId, mveId, dt)
  // A resposta do servidor fica presa ao pedido que a trouxe: enquanto a do pedido atual não chega, a tela não usa
  // a conferência anterior (de outro equipamento ou de outra data).
  const [resposta, setResposta] = useState<{ pedido: string; valor: Conferencia } | null>(null)
  const [nonce, setNonce] = useState(0)
  const recarregar = useCallback(() => setNonce((n) => n + 1), [])
  const pedido = obraId && mveId != null ? `${obraId}:${mveId}:${dt}:${nonce}` : null

  useEffect(() => {
    if (!obraId || mveId == null) return
    let cancelled = false
    const meu = `${obraId}:${mveId}:${dt}:${nonce}`
    // "Tentar de novo" sempre consulta o servidor
    void conferirContexto(obraId, mveId, dt, nonce > 0 ? 0 : frescoMs).then((valor) => {
      if (!cancelled) setResposta({ pedido: meu, valor })
    })
    return () => {
      cancelled = true
    }
  }, [obraId, mveId, dt, frescoMs, nonce])

  const state = useMemo((): ContextoState => {
    if (pedido == null) return CTX_IDLE
    const conf = resposta?.pedido === pedido ? resposta.valor : null
    const doAparelho = local.contexto
    if (conf?.tipo === 'ok') {
      return { ...CTX_IDLE, status: 'live', contexto: conf.contexto }
    }
    if (conf?.tipo === 'recusa') {
      return {
        ...CTX_IDLE,
        status: 'erro',
        message: conf.message,
        recusa: { code: conf.code, message: conf.message },
      }
    }
    if (doAparelho) {
      const de = local.guardadoEm != null ? ` em ${quandoGuardado(local.guardadoEm)}` : ''
      return {
        ...CTX_IDLE,
        status: 'cache',
        contexto: doAparelho,
        conferindo: conf == null,
        message:
          conf == null
            ? null
            : `${conf.semRede ? 'Sem rede' : 'Sem resposta do servidor'}: dados do SIGA guardados no aparelho${de}. Bloqueios e horímetro serão conferidos no envio.`,
      }
    }
    // sem contexto do aparelho: espera a leitura do pacote e a resposta do servidor
    if (doAparelho === undefined || conf == null) return { ...CTX_IDLE, status: 'loading' }
    return {
      ...CTX_IDLE,
      status: conf.semRede ? 'offline' : 'erro',
      message: conf.semRede
        ? 'Sem rede e sem os dados deste equipamento no aparelho. Dá para lançar: as regras do SIGA serão conferidas no envio.'
        : `Não foi possível conferir as regras do SIGA agora (${conf.message}). Serão conferidas no envio.`,
    }
  }, [pedido, resposta, local.contexto, local.guardadoEm])

  return { ...state, recarregar }
}

/**
 * Contexto do lançamento aberto, mantido no store: o que o servidor disser, ou o montado no aparelho, passa a valer
 * para a validação das linhas. Falha na consulta não apaga o contexto que o lançamento já tinha. Junto vai o apoio do
 * aparelho (o que está na fila), que encadeia o horímetro inicial e a situação do dia com o que ainda não subiu.
 */
export function useContextoDoLancamento(
  ativo: boolean,
  frescoMs = 0,
): ContextoState & { recarregar: () => void } {
  const obraId = useParteDiariaSigaStore((s) => s.obraId)
  const mveId = useParteDiariaSigaStore((s) => s.mveId)
  const dt = useParteDiariaSigaStore((s) => s.dt)
  const setContexto = useParteDiariaSigaStore((s) => s.setContexto)
  const setApoio = useParteDiariaSigaStore((s) => s.setApoio)
  const ctx = useContextoParteDiaria(ativo ? obraId : null, mveId, dt, frescoMs)

  useEffect(() => {
    if ((ctx.status === 'live' || ctx.status === 'cache') && ctx.contexto) {
      setContexto(ctx.contexto, ctx.status)
    }
  }, [ctx.status, ctx.contexto, setContexto])

  useEffect(() => {
    if (!ativo || !obraId || mveId == null) return
    let cancelled = false
    void carregarApoioOffline(obraId, mveId, dt).then((a) => {
      if (!cancelled) setApoio(a)
    })
    return () => {
      cancelled = true
    }
  }, [ativo, obraId, mveId, dt, setApoio])

  return ctx
}

// ---- listas por obra do SIGA -----------------------------------------------------------------------------------

export interface ListaState<T> {
  items: T[]
  loading: boolean
  /** a lista está no pacote guardado (vazia ou não); false = o aparelho não tem como montá-la */
  tem: boolean
}

const semLista = <T>(loading = false): ListaState<T> => ({ items: [], loading, tem: false })

/**
 * Obras do SIGA em que dá para lançar (as do projeto ligado à obra), do pacote. Só é usada quando o contexto do
 * equipamento não as trouxe (`ativo`).
 */
export function useObrasParteDiaria(
  obraId: string | null | undefined,
  ativo: boolean,
): ListaState<ObraParte> {
  const base = useParteDoPacote<BaseDoPacotePd>(obraId, 'parte_diaria', PARTE_BASE, ativo)
  return useMemo(() => {
    if (!obraId || !ativo) return semLista<ObraParte>()
    if (base === undefined) return semLista<ObraParte>(true)
    return base ? { items: base.obras, loading: false, tem: true } : semLista<ObraParte>()
  }, [obraId, ativo, base])
}

/** Serviços do equipamento na obra do SIGA: (subgrupo do equipamento ∩ obra) ∪ universais, montados do pacote. */
export function useServicosParteDiaria(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
  obraSigaId: number | null | undefined,
): ListaState<ServicoParteDto> {
  const ativo = !!obraId && mveId != null && obraSigaId != null
  const base = useParteDoPacote<BaseDoPacotePd>(obraId, 'parte_diaria', PARTE_BASE, ativo)
  return useMemo(() => {
    if (!ativo || mveId == null || obraSigaId == null) return semLista<ServicoParteDto>()
    if (base === undefined) return semLista<ServicoParteDto>(true)
    const items = base ? servicosDoPar(base, mveId, obraSigaId) : null
    return items ? { items, loading: false, tem: true } : semLista<ServicoParteDto>()
  }, [ativo, base, mveId, obraSigaId])
}

/** Equipes do projeto da obra do SIGA, com o encarregado de cada uma, do pacote. */
export function useEquipesParteDiaria(
  obraId: string | null | undefined,
  obraSigaId: number | null | undefined,
): ListaState<EquipeParte> {
  const ativo = !!obraId && obraSigaId != null
  const base = useParteDoPacote<BaseDoPacotePd>(obraId, 'parte_diaria', PARTE_BASE, ativo)
  return useMemo(() => {
    if (!ativo || obraSigaId == null) return semLista<EquipeParte>()
    if (base === undefined) return semLista<EquipeParte>(true)
    const items = base ? equipesDaObra(base, obraSigaId) : null
    return items ? { items, loading: false, tem: true } : semLista<EquipeParte>()
  }, [ativo, base, obraSigaId])
}
