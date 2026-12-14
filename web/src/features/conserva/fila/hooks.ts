/**
 * O que a Fila das equipes lê e grava (migração 0116): os itens de demanda por fazer com equipe (`vw_demanda_item`),
 * os trechos da semana atual da programação (`vw_programacao_item_execucao`), as posições gravadas
 * (`equipe_tarefa_prioridade`) e a nova ordem de uma equipe (`equipe_tarefas_ordenar`). A leitura se renova a cada
 * minuto: o que a equipe conclui no app sai da fila sem recarregar a página.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import { carregarItensSemana } from '../programacao/hooks'
import type { DemandaDaFila, PosicaoGravada, TipoTarefa, TrechoDaFila } from './ordem'

const CHAVE = ['conserva', 'fila'] as const

export interface DadosFila {
  /** a semana atual da programação (null = ainda não foi montada) */
  semana: { id: string; inicio: string; situacao: string } | null
  demandas: DemandaDaFila[]
  trechos: TrechoDaFila[]
  posicoes: PosicaoGravada[]
}

const CAMPOS_DEMANDA =
  'id, equipe_id, situacao, tipo_nome, numero, ordem, prazo_efetivo, servico_nome, elemento, acao, detalhe, trecho_nome, local_texto, km_texto, lado_rotulo, lado_texto'

export function useDadosFila(
  obraId: string | null | undefined,
  inicioSemana: string
): ReturnType<typeof useQuery<DadosFila>> {
  return useQuery({
    queryKey: [...CHAVE, obraId, inicioSemana],
    enabled: !!obraId,
    refetchInterval: 60_000,
    queryFn: async () => {
      const [s, demandas, posicoes] = await Promise.all([
        supabase
          .from('programacao_semana')
          .select('id, inicio, situacao')
          .eq('obra_id', obraId!)
          .eq('inicio', inicioSemana)
          .maybeSingle(),
        lerTodas<DemandaDaFila>((a, b) =>
          supabase
            .from('vw_demanda_item')
            .select(CAMPOS_DEMANDA)
            .eq('obra_id', obraId!)
            .in('situacao', ['aberto', 'em_atendimento'])
            .not('equipe_id', 'is', null)
            .order('id')
            .range(a, b)
        ),
        lerTodas<PosicaoGravada>((a, b) =>
          supabase
            .from('equipe_tarefa_prioridade')
            .select('equipe_id, demanda_item_id, programacao_item_id, posicao')
            .eq('obra_id', obraId!)
            .order('id')
            .range(a, b)
        )
      ])
      if (s.error) throw s.error
      const semana = (s.data as DadosFila['semana']) ?? null
      const trechos = semana ? await carregarItensSemana(semana.id) : []
      return {
        semana,
        demandas: demandas.map((d) => ({ ...d, ordem: Number(d.ordem ?? 0) })),
        trechos,
        posicoes: posicoes.map((p) => ({ ...p, posicao: Number(p.posicao) }))
      }
    }
  })
}

/** Grava a ordem da fila de uma equipe: a lista inteira, na ordem em que deve aparecer no app. */
export function useOrdenarFila(): ReturnType<
  typeof useMutation<
    number,
    Error,
    { obraId: string; equipeId: string; tarefas: { tipo: TipoTarefa; id: string }[] }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obraId, equipeId, tarefas }) => {
      const { data, error } = await supabase.rpc('equipe_tarefas_ordenar', {
        _obra_id: obraId,
        _equipe_id: equipeId,
        _tarefas: tarefas
      })
      if (error) throw new Error(error.message)
      return Number(data ?? 0)
    },
    // a fila já aparece na ordem nova enquanto grava; se a gravação falhar, a releitura desfaz
    onMutate: async ({ obraId, equipeId, tarefas }) => {
      await qc.cancelQueries({ queryKey: [...CHAVE, obraId] })
      const nos = new Set(tarefas.map((t) => `${t.tipo}:${t.id}`))
      qc.setQueriesData<DadosFila>({ queryKey: [...CHAVE, obraId] }, (d) =>
        d
          ? {
              ...d,
              posicoes: [
                ...d.posicoes.filter(
                  (p) =>
                    p.equipe_id !== equipeId &&
                    !nos.has(`demanda:${p.demanda_item_id}`) &&
                    !nos.has(`programacao:${p.programacao_item_id}`)
                ),
                ...tarefas.map((t, k) => ({
                  equipe_id: equipeId,
                  demanda_item_id: t.tipo === 'demanda' ? t.id : null,
                  programacao_item_id: t.tipo === 'programacao' ? t.id : null,
                  posicao: k + 1
                }))
              ]
            }
          : d
      )
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: CHAVE })
    }
  })
}
