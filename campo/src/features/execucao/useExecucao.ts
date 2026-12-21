import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/core/db/dexie'
import type { OutExecucao } from '@/core/db/entities'
import { sincronizarExecucoes } from '@/core/sync/execucaoSync'
import { FIM_DO_EXPEDIENTE, daTarefa, execucoesAbertas, type TarefaRef } from './regras'

export interface ExecucoesDaObra {
  /** a obra registra o tempo de execução e esta conta inicia tarefas */
  ligado: boolean
  fimExpediente: string
  /** as tarefas em andamento: as deste aparelho e as abertas em outro */
  abertas: OutExecucao[]
}

const NADA: ExecucoesDaObra = { ligado: false, fimExpediente: FIM_DO_EXPEDIENTE, abertas: [] }

/**
 * As tarefas em andamento da obra no aparelho (`cat_execucao` + `out_execucao`). Sem a capacidade da empresa (ou em
 * servidor anterior à migração 0128) vem desligado e o app segue como era. `undefined` enquanto lê o aparelho.
 */
export function useExecucoesDaObra(obraId: string | null | undefined): ExecucoesDaObra | undefined {
  return useLiveQuery(async () => {
    if (!obraId) return NADA
    const [cat, locais] = await Promise.all([
      db.cat_execucao.get(obraId),
      db.out_execucao.where('obraId').equals(obraId).toArray(),
    ])
    if (!cat?.ligado) return NADA
    return {
      ligado: true,
      fimExpediente: cat.fimExpediente || FIM_DO_EXPEDIENTE,
      abertas: execucoesAbertas(locais, cat.abertas),
    }
  }, [obraId])
}

/** A execução aberta de uma tarefa (null = não iniciada; undefined = lendo ou a obra não registra o tempo). */
export function useExecucaoDaTarefa(
  execucoes: ExecucoesDaObra | undefined,
  tarefa: TarefaRef | null,
): OutExecucao | null | undefined {
  if (!execucoes?.ligado || !tarefa) return undefined
  return execucoes.abertas.find((e) => daTarefa(e, tarefa)) ?? null
}

/** Confere as tarefas em andamento no servidor ao abrir a tela (com rede; sem ela fica o que está guardado). */
export function useRenovarExecucoes(obraId: string | null | undefined): void {
  useEffect(() => {
    if (obraId && navigator.onLine) void sincronizarExecucoes(obraId).catch(() => undefined)
  }, [obraId])
}

/** A hora de agora, de segundo em segundo, só enquanto `ativo` (o cronômetro da tarefa em andamento). */
export function useRelogio(ativo: boolean, passoMs = 1000): number {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    if (!ativo) return
    setAgora(Date.now())
    const id = setInterval(() => setAgora(Date.now()), passoMs)
    return () => clearInterval(id)
  }, [ativo, passoMs])
  return agora
}
