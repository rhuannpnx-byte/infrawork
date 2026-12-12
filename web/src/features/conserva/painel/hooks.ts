/**
 * O que o dashboard da conserva lê: os lançamentos do período (`vw_acompanhamento_producao_enriquecida`), os itens de
 * demanda recebidos até o fim do período e ainda não atendidos antes dele (`vw_demanda_item`) e os itens das semanas
 * de programação que tocam o período (`vw_programacao_item_execucao`). As contas ficam em `calculo.ts`.
 */
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import {
  segundaDaData,
  type DemandaPainel,
  type ItemProgPainel,
  type LadoPainel,
  type LancPainel
} from './calculo'

const num = (v: unknown): number | null => (v == null ? null : Number(v))

export function useLancamentosPainel(
  obraId: string | null | undefined,
  de: string,
  ate: string
): ReturnType<typeof useQuery<LancPainel[]>> {
  return useQuery({
    queryKey: ['conserva', 'painel', 'lancamentos', obraId, de, ate],
    enabled: !!obraId && !!de && !!ate,
    queryFn: async () => {
      const r = await lerTodas<Record<string, unknown>>((a, b) =>
        supabase
          .from('vw_acompanhamento_producao_enriquecida')
          .select(
            'id, data, item_orcamentario_id, servico_nome, unidade, qtd, equipe_id, encarregado_id, frente_id, ' +
              'contrato_id, trecho_id, posicao_inicio_m, posicao_fim_m, lado, demanda_item_id'
          )
          .eq('obra_id', obraId!)
          .not('frente_id', 'is', null)
          .gte('data', de)
          .lte('data', ate)
          .order('data')
          .order('id')
          .range(a, b)
      )
      return r.map((l): LancPainel => ({
        id: String(l.id),
        data: String(l.data),
        item_orcamentario_id: (l.item_orcamentario_id as string | null) ?? null,
        servico_nome: String(l.servico_nome ?? ''),
        unidade: (l.unidade as string | null) ?? null,
        qtd: Number(l.qtd ?? 0),
        equipe_id: (l.equipe_id as string | null) ?? null,
        encarregado_id: (l.encarregado_id as string | null) ?? null,
        frente_id: (l.frente_id as string | null) ?? null,
        contrato_id: (l.contrato_id as string | null) ?? null,
        trecho_id: (l.trecho_id as string | null) ?? null,
        posicao_inicio_m: num(l.posicao_inicio_m),
        posicao_fim_m: num(l.posicao_fim_m),
        lado: (l.lado as LadoPainel | null) ?? null,
        demanda_item_id: (l.demanda_item_id as string | null) ?? null
      }))
    }
  })
}

/** Os itens de demanda recebidos até o fim do período e não atendidos antes do começo dele. */
export function useDemandasPainel(
  obraId: string | null | undefined,
  de: string,
  ate: string
): ReturnType<typeof useQuery<DemandaPainel[]>> {
  return useQuery({
    queryKey: ['conserva', 'painel', 'demandas', obraId, de, ate],
    enabled: !!obraId && !!de && !!ate,
    queryFn: async () => {
      const r = await lerTodas<Record<string, unknown>>((a, b) =>
        supabase
          .from('vw_demanda_item')
          .select(
            'id, tipo_id, tipo_nome, numero, ordem, equipe_id, frente_id, trecho_id, posicao_inicio_m, ' +
              'posicao_fim_m, recebida_em, prazo_efetivo, situacao, atendido_em, atendido_fora_do_prazo'
          )
          .eq('obra_id', obraId!)
          .lte('recebida_em', `${ate}T23:59:59.999-03:00`)
          .or(`atendido_em.is.null,atendido_em.gte.${de}T00:00:00-03:00`)
          .order('recebida_em')
          .order('id')
          .range(a, b)
      )
      return r.map((d): DemandaPainel => ({
        id: String(d.id),
        tipo_id: String(d.tipo_id),
        tipo_nome: String(d.tipo_nome ?? ''),
        numero: String(d.numero ?? ''),
        ordem: Number(d.ordem ?? 0),
        equipe_id: (d.equipe_id as string | null) ?? null,
        frente_id: (d.frente_id as string | null) ?? null,
        trecho_id: (d.trecho_id as string | null) ?? null,
        posicao_inicio_m: num(d.posicao_inicio_m),
        posicao_fim_m: num(d.posicao_fim_m),
        recebida_em: String(d.recebida_em),
        prazo_efetivo: (d.prazo_efetivo as string | null) ?? null,
        situacao: String(d.situacao),
        atendido_em: (d.atendido_em as string | null) ?? null,
        atendido_fora_do_prazo: (d.atendido_fora_do_prazo as boolean | null) ?? null
      }))
    }
  })
}

/** Os itens das semanas de programação que tocam o período. */
export function useProgramacaoPainel(
  obraId: string | null | undefined,
  de: string,
  ate: string
): ReturnType<typeof useQuery<ItemProgPainel[]>> {
  return useQuery({
    queryKey: ['conserva', 'painel', 'programacao', obraId, de, ate],
    enabled: !!obraId && !!de && !!ate,
    queryFn: async () => {
      const r = await lerTodas<Record<string, unknown>>((a, b) =>
        supabase
          .from('vw_programacao_item_execucao')
          .select(
            'id, semana_inicio, frente_id, equipe_id, trecho_id, medida, extensao_programada_m, ' +
              'extensao_executada_m, percentual_executado, lancamentos, absorvido_de, ' +
              'avanco_percentual, concluido'
          )
          .eq('obra_id', obraId!)
          .gte('semana_inicio', segundaDaData(de))
          .lte('semana_inicio', ate)
          .order('semana_inicio')
          .order('id')
          .range(a, b)
      )
      return r.map((i): ItemProgPainel => ({
        id: String(i.id),
        semana_inicio: String(i.semana_inicio),
        frente_id: String(i.frente_id),
        equipe_id: (i.equipe_id as string | null) ?? null,
        trecho_id: String(i.trecho_id),
        medida: String(i.medida),
        extensao_programada_m: num(i.extensao_programada_m),
        extensao_executada_m: num(i.extensao_executada_m),
        percentual_executado: num(i.percentual_executado),
        lancamentos: Number(i.lancamentos ?? 0),
        absorvido_de: (i.absorvido_de as string | null) ?? null,
        avanco_percentual: num(i.avanco_percentual),
        concluido: i.concluido == null ? null : !!i.concluido
      }))
    }
  })
}
