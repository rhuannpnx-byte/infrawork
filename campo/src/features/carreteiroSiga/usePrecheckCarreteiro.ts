import { useEffect, useState } from 'react'
import { PRAZO_CONFERENCIA, sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { lerParte } from '@/core/offline/pacotes'
import {
  PARTE_BASE,
  PARTE_CAMINHOES,
  conferenciaLocal,
  type BaseDoPacoteCarreteiro,
  type CaminhaoDoPacote,
} from './pacoteCarreteiro'
import { falhaPassageira } from './recusa'

/**
 * Conferência do cabeçalho da ficha: as regras do SIGA (medição do mês gerada, transferência do caminhão, prazo
 * retroativo, vigência do contrato) antes de lançar as viagens e de novo antes de salvar. Não grava nada.
 *
 * É de MELHOR ESFORÇO: com rede, pergunta ao servidor (com prazo curto); sem rede, ou com o sinal fraco, a ficha
 * segue com o que está guardado no aparelho: os avisos do que o SIGA deve recusar (`conferenciaLocal`) e a
 * validação das viagens pelas regras. Sem rede nada trava: o servidor confere tudo no envio.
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

/** Os avisos tirados do pacote guardado, para a conferência sem rede. */
async function avisosDoAparelho(obraId: string, mveId: number, dt: string): Promise<string[]> {
  const [base, caminhoes] = await Promise.all([
    lerParte<BaseDoPacoteCarreteiro>(obraId, 'carreteiro', PARTE_BASE),
    lerParte<CaminhaoDoPacote[]>(obraId, 'carreteiro', PARTE_CAMINHOES),
  ])
  if (!base) return []
  return conferenciaLocal(
    base,
    (caminhoes ?? []).find((c) => c.id === mveId),
    dt,
  )
}

export async function rodarPrecheck(
  obraId: string,
  obraSigaId: number,
  mveId: number,
  dt: string,
): Promise<PrecheckState> {
  const semRede = async (): Promise<PrecheckState> => ({
    ...PRECHECK_IDLE,
    status: 'offline',
    avisos: await avisosDoAparelho(obraId, mveId, dt),
    message: 'Sem rede: as regras do SIGA serão conferidas no envio.',
  })
  // sem rede nem tenta: a ficha segue na hora
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return semRede()
  try {
    const r = await sigaCampoEndpoints.carreteiroPrecheck(
      obraId,
      obraSigaId,
      mveId,
      dt,
      PRAZO_CONFERENCIA,
    )
    return {
      status: r.ok ? 'ok' : 'bloqueado',
      bloqueios: r.bloqueios,
      avisos: r.avisos.filter((a) => !AVISO_DE_SIMULACAO.test(a)),
      message: null,
    }
  } catch (e) {
    if (e instanceof ApiError && e.isOffline) return semRede()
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
      avisos: await avisosDoAparelho(obraId, mveId, dt),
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
