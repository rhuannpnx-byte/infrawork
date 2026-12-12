import { useMemo } from 'react'
import { useSession } from '@/core/auth/SessionStore'
import type { OutDemanda, OutProgramacao } from '@/core/db/entities'
import { ultimaRecusaPorItem, type ItemNoAparelho } from '@/features/demandas/regras'
import type { DemandasDaObra } from '@/features/demandas/useDemandas'
import { chaveDoFiltro } from '@/features/programacao/filtrosStore'
import type { ProgramacaoDaObra } from '@/features/programacao/useProgramacao'
import {
  equipesDasTarefas,
  somarEnviados,
  tarefasDaEntrada,
  tarefasDaEquipe,
  type EquipeDaEntrada,
  type TarefaDaEntrada,
} from '@/features/tarefas/entrada'
import { useEquipeDaEntrada, type EquipeEscolhida } from '@/features/tarefas/equipeDaEntrada'
import {
  inicioDoDia,
  resumoDosConcluidos,
  textoDosConcluidos,
  trechosPorFazer,
} from '@/features/tarefas/regras'
import {
  useFilaDosTrechos,
  useLancamentosSemTarefa,
  type FilaDosTrechos,
} from '@/features/tarefas/useTarefa'
import type { ItemProgramadoDto, SemanaProgramadaDto } from '@/types/programacao'

export type Tarefa = TarefaDaEntrada<ItemNoAparelho, ItemProgramadoDto>

export interface EntradaDasTarefas {
  /** as listas ainda estão sendo lidas do aparelho */
  lendo: boolean
  /** nem as demandas nem a programação foram baixadas neste aparelho */
  nadaBaixado: boolean
  /** a semana atual da programação (os trechos da lista são dela) */
  semana: SemanaProgramadaDto | null
  /** as equipes com tarefa (o campo só aparece com mais de uma) */
  equipes: EquipeDaEntrada[]
  equipe: EquipeEscolhida | null
  definirEquipe: (equipe: EquipeEscolhida | null) => void
  /** o que falta fazer, pela ordem do prazo, já na equipe escolhida */
  tarefas: Tarefa[]
  /** o que o aparelho tem de cada trecho da lista (lançamentos e fotos) */
  fila: FilaDosTrechos
  /** trechos cuja conclusão o servidor recusou (voltaram para a lista) */
  trechosRecusados: Set<string>
  /** recusas de itens de demanda que já saíram da lista */
  recusasFora: OutDemanda[]
  /** os trechos por fazer da semana que vem, na equipe escolhida */
  proximaSemana: { semana: SemanaProgramadaDto; trechos: number } | null
  /** "Enviados hoje: 5 · 1 aguardando envio": tarefas concluídas e lançamentos sem tarefa */
  enviados: string | null
}

/**
 * A entrada do app na obra montada pelo organograma: as demandas e a programação da semana numa lista só. `obraId`
 * nulo (obra sem organograma, ou nenhuma obra) não lê nada e devolve a lista vazia.
 */
export function useEntradaDasTarefas({
  obraId,
  demandas,
  programacao,
  conclusoes,
}: {
  obraId: string | null
  demandas: DemandasDaObra
  programacao: ProgramacaoDaObra
  conclusoes: OutProgramacao[]
}): EntradaDasTarefas {
  const session = useSession()
  const chave = chaveDoFiltro(session?.userId, obraId)
  const equipe = useEquipeDaEntrada((s) => s.porChave[chave] ?? null)
  const definir = useEquipeDaEntrada((s) => s.definir)
  const semana = obraId ? programacao.semanas.atual : null
  const proxima = obraId ? programacao.semanas.proxima : null
  const todas = useMemo(
    () =>
      obraId
        ? tarefasDaEntrada(demandas.itens, trechosPorFazer(semana?.itens ?? [], conclusoes), semana)
        : [],
    [obraId, demandas.itens, semana, conclusoes],
  )
  const tarefas = useMemo(() => tarefasDaEquipe(todas, equipe?.id ?? null), [todas, equipe])
  const fila = useFilaDosTrechos(tarefas.filter((t) => t.tipo === 'trecho').map((t) => t.id))
  const semTarefa = useLancamentosSemTarefa(obraId)

  const inicio = inicioDoDia()
  const naLista = new Set(demandas.itens.map((x) => x.item.id))
  const trechosDaProxima = proxima
    ? tarefasDaEquipe(
        trechosPorFazer(proxima.itens, conclusoes).map((i) => ({ equipeId: i.equipe_id })),
        equipe?.id ?? null,
      ).length
    : 0
  return {
    lendo: !!obraId && (demandas.lendo || programacao.guardada === undefined),
    nadaBaixado: !!obraId && demandas.lista === null && programacao.guardada === null,
    semana,
    equipes: equipesDasTarefas(todas),
    equipe,
    definirEquipe: (e) => definir(chave, e),
    tarefas,
    fila,
    trechosRecusados: new Set(
      conclusoes.filter((c) => c.syncStatus === 'REJEITADA').map((c) => c.itemId),
    ),
    recusasFora: obraId
      ? ultimaRecusaPorItem(demandas.registros.filter((r) => !naLista.has(r.itemId)))
      : [],
    proximaSemana:
      proxima && trechosDaProxima > 0 ? { semana: proxima, trechos: trechosDaProxima } : null,
    enviados: obraId
      ? textoDosConcluidos(
          somarEnviados(
            resumoDosConcluidos(demandas.registros, inicio),
            resumoDosConcluidos(
              conclusoes.map((c) => ({
                itemId: c.itemId,
                situacao: 'atendido',
                capturedAt: c.capturedAt,
                syncStatus: c.syncStatus,
              })),
              inicio,
            ),
            semTarefa?.resumo ?? { enviadosHoje: 0, aguardando: 0 },
          ),
        )
      : null,
  }
}
