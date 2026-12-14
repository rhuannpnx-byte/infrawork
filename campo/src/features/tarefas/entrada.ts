import { pendente } from '@/features/demandas/regras'
import { ultimoDiaDoTrecho } from '@/features/programacao/regras'
import type { DemandaItemDto, SituacaoItemDemanda } from '@/types/demandas'
import type { ItemProgramadoDto, SemanaProgramadaDto } from '@/types/programacao'

/**
 * A entrada do app na obra montada pelo organograma: uma lista só, "Para fazer", com os itens de demanda e os trechos
 * programados da semana. Primeiro o que o escritório pôs em ordem (Fila das equipes, no web), na ordem dada; depois o
 * resto, pela ordem do prazo. Regras puras (a tela está em `routes/entrada`).
 */

/** O que a lista precisa de um item de demanda no aparelho. */
export interface DemandaDaEntrada {
  item: Pick<
    DemandaItemDto,
    'id' | 'prazo_em' | 'numero' | 'ordem' | 'equipe_id' | 'equipe_nome' | 'prioridade'
  >
  situacao: SituacaoItemDemanda
}

/** O que a lista precisa de um trecho programado. */
export type TrechoDaEntrada = Pick<
  ItemProgramadoDto,
  'id' | 'dias' | 'equipe_id' | 'equipe_nome' | 'demanda' | 'prioridade'
>

interface TarefaComum {
  id: string
  /** a posição dada pelo escritório na fila da equipe; Infinity = sem posição (vai pelo prazo) */
  prioridade: number
  /** até quando, em ms (o fim do último dia programado, no trecho); Infinity sem prazo */
  prazo: number
  equipeId: string | null
  equipeNome: string | null
}

export type TarefaDaEntrada<D extends DemandaDaEntrada, T extends TrechoDaEntrada> =
  | (TarefaComum & { tipo: 'demanda'; demanda: D })
  | (TarefaComum & { tipo: 'trecho'; trecho: T })

/** O fim do dia ("2026-12-11" → 23:59:59 do aparelho), em ms. */
function fimDoDia(dia: string): number {
  const [a, m, d] = dia.split('-').map(Number)
  return new Date(a!, m! - 1, d!, 23, 59, 59).getTime()
}

const posicao = (p: number | null | undefined): number => (p != null && p >= 1 ? p : Infinity)

/**
 * As tarefas da entrada: os itens de demanda por fazer e os trechos por fazer da semana. Primeiro as que têm posição
 * na fila da equipe, na ordem dada pelo escritório; depois as outras pela ordem do prazo (o vencido em cima, o sem
 * prazo no fim). O trecho que atende uma demanda por fazer não entra: é uma tarefa só, a da demanda. No mesmo prazo,
 * a demanda vem antes do trecho; entre demandas, o número e a ordem do item.
 */
export function tarefasDaEntrada<D extends DemandaDaEntrada, T extends TrechoDaEntrada>(
  demandas: readonly D[],
  trechos: readonly T[],
  semana: Pick<SemanaProgramadaDto, 'inicio'> | null,
): TarefaDaEntrada<D, T>[] {
  const porFazer = demandas.filter((x) => pendente(x.situacao))
  const comDemanda = new Set(porFazer.map((x) => x.item.id))
  const tarefas: TarefaDaEntrada<D, T>[] = [
    ...porFazer.map((x) => {
      const t = x.item.prazo_em ? new Date(x.item.prazo_em).getTime() : NaN
      return {
        tipo: 'demanda' as const,
        id: x.item.id,
        prioridade: posicao(x.item.prioridade),
        prazo: Number.isNaN(t) ? Infinity : t,
        equipeId: x.item.equipe_id,
        equipeNome: x.item.equipe_nome,
        demanda: x,
      }
    }),
    ...(semana ? trechos : [])
      .filter((i) => !(i.demanda && comDemanda.has(i.demanda.item_id)))
      .map((i) => ({
        tipo: 'trecho' as const,
        id: i.id,
        prioridade: posicao(i.prioridade),
        prazo: fimDoDia(ultimoDiaDoTrecho(i, semana!)),
        equipeId: i.equipe_id,
        equipeNome: i.equipe_nome,
        trecho: i,
      })),
  ]
  const ordem = (t: TarefaDaEntrada<D, T>) => (t.tipo === 'demanda' ? 0 : 1)
  return tarefas.sort((a, b) => {
    if (a.prioridade !== b.prioridade) return a.prioridade < b.prioridade ? -1 : 1
    if (a.prazo !== b.prazo) return a.prazo < b.prazo ? -1 : 1
    if (ordem(a) !== ordem(b)) return ordem(a) - ordem(b)
    if (a.tipo === 'demanda' && b.tipo === 'demanda')
      return (
        a.demanda.item.numero.localeCompare(b.demanda.item.numero, 'pt-BR', { numeric: true }) ||
        a.demanda.item.ordem - b.demanda.item.ordem
      )
    return 0
  })
}

export interface EquipeDaEntrada {
  id: string
  nome: string
  /** quantas tarefas por fazer ela tem */
  n: number
}

/** As equipes que têm tarefa na lista, pelo nome (o campo "Equipe" só aparece quando há mais de uma). */
export function equipesDasTarefas(
  tarefas: readonly Pick<TarefaComum, 'equipeId' | 'equipeNome'>[],
): EquipeDaEntrada[] {
  const por = new Map<string, EquipeDaEntrada>()
  for (const t of tarefas) {
    if (!t.equipeId) continue
    const e = por.get(t.equipeId) ?? { id: t.equipeId, nome: t.equipeNome ?? 'Equipe', n: 0 }
    e.n++
    por.set(t.equipeId, e)
  }
  return [...por.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))
}

/** As tarefas de uma equipe (null = todas). */
export const tarefasDaEquipe = <X extends Pick<TarefaComum, 'equipeId'>>(
  tarefas: readonly X[],
  equipeId: string | null,
): X[] => (equipeId ? tarefas.filter((t) => t.equipeId === equipeId) : [...tarefas])

/** O contador da entrada: as tarefas concluídas e os lançamentos sem tarefa, somados. */
export function somarEnviados(
  ...partes: readonly { enviadosHoje: number; aguardando: number }[]
): { enviadosHoje: number; aguardando: number } {
  return partes.reduce(
    (s, p) => ({
      enviadosHoje: s.enviadosHoje + p.enviadosHoje,
      aguardando: s.aguardando + p.aguardando,
    }),
    { enviadosHoje: 0, aguardando: 0 },
  )
}
