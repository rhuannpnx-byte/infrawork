import { useEffect, useState } from 'react'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { falhaPassageira } from './recusa'

/**
 * Conferência do cabeçalho da ficha: as regras do SIGA (medição do mês gerada, transferência do caminhão, prazo
 * retroativo, vigência do contrato) antes de lançar as viagens e de novo antes de salvar. Não grava nada.
 *
 * Sem rede a conferência vira aviso e não trava: o servidor confere tudo no envio.
 */
export interface PrecheckState {
  status: 'idle' | 'loading' | 'ok' | 'bloqueado' | 'offline' | 'erro'
  bloqueios: { code: string; message: string }[]
  avisos: string[]
  message: string | null
}

const PRECHECK_IDLE: PrecheckState = { status: 'idle', bloqueios: [], avisos: [], message: null }

// O aviso de simulação do servidor repete o que as telas do módulo já dizem.
const AVISO_DE_SIMULACAO = /^obra em simula/i

export async function rodarPrecheck(
  obraId: string,
  obraSigaId: number,
  mveId: number,
  dt: string,
): Promise<PrecheckState> {
  try {
    const r = await sigaCampoEndpoints.carreteiroPrecheck(obraId, obraSigaId, mveId, dt)
    return {
      status: r.ok ? 'ok' : 'bloqueado',
      bloqueios: r.bloqueios,
      avisos: r.avisos.filter((a) => !AVISO_DE_SIMULACAO.test(a)),
      message: null,
    }
  } catch (e) {
    if (e instanceof ApiError && e.isOffline) {
      return {
        ...PRECHECK_IDLE,
        status: 'offline',
        message: 'Sem rede: as regras do SIGA serão conferidas no envio.',
      }
    }
    const msg = e instanceof Error ? e.message : String(e)
    // recusa do servidor (usuário sem vínculo, obra de outro projeto…): o envio seria recusado pelo mesmo motivo
    if (e instanceof ApiError && !falhaPassageira(e)) {
      return {
        ...PRECHECK_IDLE,
        status: 'bloqueado',
        bloqueios: [{ code: e.code ?? `HTTP_${e.status}`, message: msg }],
      }
    }
    return {
      ...PRECHECK_IDLE,
      status: 'erro',
      message: `Não foi possível conferir as regras agora (${msg}). Serão conferidas no envio.`,
    }
  }
}

export function usePrecheckCarreteiro(
  obraId: string | null | undefined,
  obraSigaId: number | null | undefined,
  mveId: number | null | undefined,
  dt: string,
): PrecheckState {
  const [state, setState] = useState<PrecheckState>(PRECHECK_IDLE)

  useEffect(() => {
    if (!obraId || obraSigaId == null || mveId == null) {
      setState(PRECHECK_IDLE)
      return
    }
    let cancelled = false
    setState({ ...PRECHECK_IDLE, status: 'loading' })
    void rodarPrecheck(obraId, obraSigaId, mveId, dt).then((r) => {
      if (!cancelled) setState(r)
    })
    return () => {
      cancelled = true
    }
  }, [obraId, obraSigaId, mveId, dt])

  return state
}
