import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { db } from '@/core/db/dexie'
import { falhaPassageira } from '@/features/carreteiroSiga/recusa'
import { FRESCO_MS } from '@/features/carreteiroSiga/useCatalogoCarreteiro'
import {
  chaveContexto,
  chaveEquipes,
  chaveModo,
  chaveMves,
  chaveObras,
  chaveServicos,
  gravarCache,
  lerCache,
} from './parteDiariaCache'
import { carregarApoioOffline, servicosDoPacote } from './parteDiariaOffline'
import { useParteDiariaSigaStore } from './parteDiariaSigaStore'
import type {
  ContextoParteDiaria,
  EquipeParte,
  ModoParteDiaria,
  MveParte,
  ObraParte,
  ServicoParteDto,
} from './tipos'

/**
 * Leituras da Parte Diária. Mostram primeiro o que está guardado no aparelho (a pré-carga ou a última visita) e
 * renovam online; sem rede fica o guardado, e a tela diz que é ele. Lista lida há menos de dois minutos não é buscada
 * de novo: cada consulta abre uma conexão com o SIGA, e as telas do lançamento abrem uma atrás da outra.
 *
 * Recusa do servidor (usuário sem vínculo com o SIGA, sem permissão…) não é falta de rede: aparece com o motivo.
 */

const mensagemDe = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// ---- modo do módulo na obra ------------------------------------------------------------------------------------

/**
 * Modo da Parte Diária na obra, lido do aparelho (sem chamar o servidor): o do catálogo da obra (`campo_catalogo`,
 * renovado a cada ciclo de envio) ou o da última leitura do SIGA, o que for mais novo. `undefined` enquanto lê;
 * `null` quando nenhum dos dois diz.
 */
export function useModoParteDiaria(
  obraId: string | null | undefined,
): ModoParteDiaria | null | undefined {
  return useLiveQuery(async (): Promise<ModoParteDiaria | null> => {
    if (!obraId) return null
    const [obra, siga] = await Promise.all([
      db.cat_catalogo.get(obraId),
      db.cache_siga.get(chaveModo(obraId)),
    ])
    const daObra = obra?.obra?.parte_diaria_externa ?? null
    const doSiga = (siga?.value as ModoParteDiaria | undefined) ?? null
    if (obra && siga && daObra && doSiga) return siga.fetchedAt >= obra.fetchedAt ? doSiga : daObra
    return doSiga ?? daObra
  }, [obraId])
}

// ---- equipamentos do mês ---------------------------------------------------------------------------------------

export interface MvesParteState {
  items: MveParte[]
  loading: boolean
  /** live = lido do servidor agora há pouco; cache = o guardado no aparelho; null = nada ainda */
  source: 'live' | 'cache' | null
  fetchedAt: number | null
  /** o servidor recusou (sem permissão, usuário sem vínculo com o SIGA…) */
  recusa: string | null
  /** falha passageira (rede ou servidor) */
  error: string | null
}

const MVES_VAZIO: MvesParteState = {
  items: [],
  loading: false,
  source: null,
  fetchedAt: null,
  recusa: null,
  error: null,
}

export function useMvesParteDiaria(obraId: string | null | undefined, dt: string): MvesParteState {
  const [state, setState] = useState<MvesParteState>(MVES_VAZIO)

  useEffect(() => {
    if (!obraId) {
      setState(MVES_VAZIO)
      return
    }
    let cancelled = false
    setState({ ...MVES_VAZIO, loading: true })
    ;(async () => {
      const key = chaveMves(obraId, dt)
      const previo = await lerCache<MveParte[]>(key)
      if (cancelled) return
      if (previo && Date.now() - previo.fetchedAt < FRESCO_MS) {
        setState({
          ...MVES_VAZIO,
          items: previo.value,
          source: 'live',
          fetchedAt: previo.fetchedAt,
        })
        return
      }
      if (previo) {
        setState({
          ...MVES_VAZIO,
          items: previo.value,
          loading: true,
          source: 'cache',
          fetchedAt: previo.fetchedAt,
        })
      }
      try {
        const res = await sigaCampoEndpoints.parteDiariaMves(obraId, dt)
        if (cancelled) return
        void gravarCache(key, res.items)
        void gravarCache(chaveModo(obraId), res.modo)
        setState({ ...MVES_VAZIO, items: res.items, source: 'live', fetchedAt: Date.now() })
      } catch (err) {
        if (cancelled) return
        if (!falhaPassageira(err)) {
          setState({ ...MVES_VAZIO, source: 'live', recusa: mensagemDe(err) })
          return
        }
        setState(
          previo
            ? {
                ...MVES_VAZIO,
                items: previo.value,
                source: 'cache',
                fetchedAt: previo.fetchedAt,
                error: mensagemDe(err),
              }
            : { ...MVES_VAZIO, error: mensagemDe(err) },
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [obraId, dt])

  return state
}

// ---- contexto do equipamento no dia (a conferência do módulo) ---------------------------------------------------

export interface ContextoState {
  status: 'idle' | 'loading' | 'live' | 'cache' | 'offline' | 'erro'
  contexto: ContextoParteDiaria | null
  /** aviso para a tela (sem rede, contexto guardado…) */
  message: string | null
  /** o servidor recusou montar o contexto (equipamento fora da lista, usuário sem vínculo…) */
  recusa: { code: string; message: string } | null
}

const CTX_IDLE: ContextoState = { status: 'idle', contexto: null, message: null, recusa: null }
const CTX_LOADING: ContextoState = { ...CTX_IDLE, status: 'loading' }

/**
 * Busca o contexto no servidor; sem rede, usa o guardado no aparelho. `frescoMs` > 0 aceita o guardado há menos
 * desse tempo sem consultar (quem acabou de conferir no passo anterior não confere de novo).
 */
export async function buscarContexto(
  obraId: string,
  mveId: number,
  dt: string,
  frescoMs = 0,
): Promise<ContextoState> {
  const key = chaveContexto(obraId, mveId, dt)
  const previo = await lerCache<ContextoParteDiaria>(key)
  if (previo && frescoMs > 0 && Date.now() - previo.fetchedAt < frescoMs) {
    return { status: 'live', contexto: previo.value, message: null, recusa: null }
  }
  try {
    const contexto = await sigaCampoEndpoints.parteDiariaContexto(obraId, mveId, dt)
    void gravarCache(key, contexto)
    void gravarCache(chaveModo(obraId), contexto.modo)
    return { status: 'live', contexto, message: null, recusa: null }
  } catch (err) {
    const message = mensagemDe(err)
    if (!falhaPassageira(err)) {
      const code =
        err instanceof ApiError ? (err.code ?? `HTTP_${err.status}`) : 'RECUSA_DO_SERVIDOR'
      return { status: 'erro', contexto: null, message, recusa: { code, message } }
    }
    if (previo) {
      return {
        status: 'cache',
        contexto: previo.value,
        message:
          'Sem rede: dados do SIGA guardados no aparelho. Bloqueios e horímetro serão conferidos no envio.',
        recusa: null,
      }
    }
    const semRede = err instanceof ApiError && err.isOffline
    return {
      status: semRede ? 'offline' : 'erro',
      contexto: null,
      message: semRede
        ? 'Sem rede e sem os dados deste equipamento no aparelho. Dá para lançar: as regras do SIGA serão conferidas no envio.'
        : `Não foi possível conferir as regras do SIGA agora (${message}). Serão conferidas no envio.`,
      recusa: null,
    }
  }
}

export function useContextoParteDiaria(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
  dt: string,
  frescoMs = 0,
): ContextoState & { recarregar: () => void } {
  // A resposta fica presa ao pedido que a trouxe. Enquanto a do pedido atual não chega, a tela já está em
  // "conferindo", desde o primeiro desenho: sem isso, por um instante, o botão de salvar ficava livre com a
  // conferência anterior (ou com nenhuma).
  const [resposta, setResposta] = useState<{ pedido: string; valor: ContextoState } | null>(null)
  const [nonce, setNonce] = useState(0)
  const recarregar = useCallback(() => setNonce((n) => n + 1), [])
  const pedido = obraId && mveId != null ? `${obraId}:${mveId}:${dt}:${nonce}` : null

  useEffect(() => {
    if (!obraId || mveId == null) return
    let cancelled = false
    const meu = `${obraId}:${mveId}:${dt}:${nonce}`
    // "Tentar de novo" sempre consulta o servidor
    void buscarContexto(obraId, mveId, dt, nonce > 0 ? 0 : frescoMs).then((valor) => {
      if (!cancelled) setResposta({ pedido: meu, valor })
    })
    return () => {
      cancelled = true
    }
  }, [obraId, mveId, dt, frescoMs, nonce])

  const state =
    pedido == null ? CTX_IDLE : resposta?.pedido === pedido ? resposta.valor : CTX_LOADING
  return { ...state, recarregar }
}

/**
 * Contexto do lançamento aberto, mantido no store: o que o servidor disser (ou o guardado, sem rede) passa a valer
 * para a validação das linhas. Falha na consulta não apaga o contexto que o lançamento já tinha. Junto vai o apoio
 * do aparelho (resumo do pacote e o que está na fila), que dá o horímetro inicial e a situação do dia sem rede.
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
  source: 'live' | 'cache' | null
  /** o servidor recusou a consulta */
  recusa: string | null
}

const listaVazia = <T>(): ListaState<T> => ({
  items: [],
  loading: false,
  source: null,
  recusa: null,
})

/** Guardado primeiro, servidor depois. `reserva` monta a lista quando a chave não está guardada (do pacote). */
async function carregarLista<T>(p: {
  key: string
  buscar: () => Promise<T[]>
  reserva?: () => Promise<T[] | null>
  cancelado: () => boolean
  set: (s: ListaState<T>) => void
}): Promise<void> {
  p.set({ ...listaVazia<T>(), loading: true })
  const previo = await lerCache<T[]>(p.key)
  if (p.cancelado()) return
  if (previo && Date.now() - previo.fetchedAt < FRESCO_MS) {
    p.set({ ...listaVazia<T>(), items: previo.value, source: 'live' })
    return
  }
  const local = previo?.value ?? (p.reserva ? await p.reserva() : null)
  if (p.cancelado()) return
  if (local) p.set({ ...listaVazia<T>(), items: local, loading: true, source: 'cache' })
  try {
    const items = await p.buscar()
    if (p.cancelado()) return
    void gravarCache(p.key, items)
    p.set({ ...listaVazia<T>(), items, source: 'live' })
  } catch (err) {
    if (p.cancelado()) return
    if (!falhaPassageira(err)) {
      p.set({ ...listaVazia<T>(), source: 'live', recusa: mensagemDe(err) })
      return
    }
    p.set({ ...listaVazia<T>(), items: local ?? [], source: local ? 'cache' : null })
  }
}

/**
 * Obras do SIGA em que dá para lançar (as do projeto ligado à obra). Só é consultada quando o contexto não as
 * trouxe (`ativo`). `mveId` só muda o resultado para o administrador do SIGA: as obras do chefe do equipamento.
 */
export function useObrasParteDiaria(
  obraId: string | null | undefined,
  ativo: boolean,
  mveId?: number | null,
): ListaState<ObraParte> {
  const [state, setState] = useState<ListaState<ObraParte>>(listaVazia)
  useEffect(() => {
    if (!obraId || !ativo) {
      setState(listaVazia())
      return
    }
    let cancelled = false
    void carregarLista<ObraParte>({
      key: chaveObras(obraId, mveId),
      buscar: () => sigaCampoEndpoints.parteDiariaObras(obraId, mveId ?? undefined),
      // a lista geral da obra (a do pacote) serve enquanto a do equipamento não vem
      reserva: async () => (await lerCache<ObraParte[]>(chaveObras(obraId)))?.value ?? null,
      cancelado: () => cancelled,
      set: setState,
    })
    return () => {
      cancelled = true
    }
  }, [obraId, ativo, mveId])
  return state
}

export function useServicosParteDiaria(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
  obraSigaId: number | null | undefined,
): ListaState<ServicoParteDto> {
  const [state, setState] = useState<ListaState<ServicoParteDto>>(listaVazia)
  useEffect(() => {
    if (!obraId || mveId == null || obraSigaId == null) {
      setState(listaVazia())
      return
    }
    let cancelled = false
    void carregarLista<ServicoParteDto>({
      key: chaveServicos(obraId, mveId, obraSigaId),
      buscar: () => sigaCampoEndpoints.parteDiariaServicos(obraId, mveId, obraSigaId),
      reserva: () => servicosDoPacote(obraId, mveId, obraSigaId),
      cancelado: () => cancelled,
      set: setState,
    })
    return () => {
      cancelled = true
    }
  }, [obraId, mveId, obraSigaId])
  return state
}

export function useEquipesParteDiaria(
  obraId: string | null | undefined,
  obraSigaId: number | null | undefined,
): ListaState<EquipeParte> {
  const [state, setState] = useState<ListaState<EquipeParte>>(listaVazia)
  useEffect(() => {
    if (!obraId || obraSigaId == null) {
      setState(listaVazia())
      return
    }
    let cancelled = false
    void carregarLista<EquipeParte>({
      key: chaveEquipes(obraId, obraSigaId),
      buscar: () => sigaCampoEndpoints.parteDiariaEquipes(obraId, obraSigaId),
      cancelado: () => cancelled,
      set: setState,
    })
    return () => {
      cancelled = true
    }
  }, [obraId, obraSigaId])
  return state
}
