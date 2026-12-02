import { useEffect, useMemo } from 'react'
import { useSession } from '@/core/auth/SessionStore'
import { useProgramacao } from '@/core/db/daos'
import type { CatProgramacao } from '@/core/db/entities'
import { sincronizarProgramacao } from '@/core/sync/programacaoSync'
import { hojeLocal } from '@/lib/datas'
import type { SemanaProgramadaDto } from '@/types/programacao'
import { chaveDoFiltro, filtroDe, useFiltrosProgramacao } from './filtrosStore'
import {
  filtrarItens,
  semanasDoAparelho,
  temProgramacao,
  type FiltroDaProgramacao,
  type QualSemana,
} from './regras'

export interface ProgramacaoDaObra {
  /** a programação guardada (null = ainda não baixada; undefined = lendo) */
  guardada: CatProgramacao | null | undefined
  semanas: Record<QualSemana, SemanaProgramadaDto | null>
  /** a obra tem itens na semana atual ou na próxima (o cartão da tela inicial só aparece assim) */
  tem: boolean
  /** o filtro lembrado do usuário nesta obra */
  filtro: FiltroDaProgramacao
  definirFiltro: (f: Partial<FiltroDaProgramacao>) => void
  /** os itens da semana que passam no filtro */
  itensDe: (semana: SemanaProgramadaDto | null) => SemanaProgramadaDto['itens']
}

/** A programação da obra no aparelho, a semana atual e a próxima pela data de hoje, e o filtro lembrado. */
export function useProgramacaoDaObra(obraId: string | null | undefined, hoje = hojeLocal()): ProgramacaoDaObra {
  const session = useSession()
  const guardada = useProgramacao(obraId)
  const chave = chaveDoFiltro(session?.userId, obraId)
  const filtro = useFiltrosProgramacao((s) => filtroDe(s, chave))
  const definir = useFiltrosProgramacao((s) => s.definir)
  const semanas = useMemo(
    () =>
      guardada && !guardada.semSuporte
        ? semanasDoAparelho(guardada.semanas, hoje)
        : { atual: null, proxima: null },
    [guardada, hoje],
  )
  return {
    guardada,
    semanas,
    tem: temProgramacao(semanas),
    filtro,
    definirFiltro: (f) => definir(chave, f),
    itensDe: (semana) => filtrarItens(semana?.itens ?? [], filtro),
  }
}

/**
 * Com a tela da semana aberta: confere a programação ao entrar e a cada 3 min com o app visível e com rede (a versão
 * guardada faz o servidor responder "sem mudança" quando nada mudou).
 */
export function useRenovarProgramacao(obraId: string | null | undefined): void {
  useEffect(() => {
    if (!obraId) return
    const renovar = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return
      void sincronizarProgramacao(obraId).catch(() => undefined)
    }
    renovar()
    const t = setInterval(renovar, 3 * 60_000)
    return () => clearInterval(t)
  }, [obraId])
}
