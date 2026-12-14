/**
 * O que a página Posições lê: `posicoes_mapa` devolve, de uma vez, os aparelhos com a trilha do período, os itens de
 * demanda e os trechos programados com os lançamentos de cada um. Ao vivo, a consulta se renova a cada minuto.
 */
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import type { Aparelho, DemandaMapa, MapaPosicoes, Ponto, TrechoMapa } from './calculo'

/** O período da página em instantes: do começo do primeiro dia ao fim do último (ou agora, o que vier antes). */
export function instantesDoPeriodo(de: string, ate: string, agora = Date.now()): [Date, Date] {
  const ini = new Date(`${de}T00:00:00-03:00`)
  const fim = new Date(`${ate}T23:59:59-03:00`)
  return [ini, new Date(Math.min(fim.getTime(), Math.max(agora, ini.getTime() + 1000)))]
}

const num = (v: unknown): number | null => (v == null ? null : Number(v))
const txt = (v: unknown): string | null => (v == null || v === '' ? null : String(v))

function lerMapa(bruto: unknown): MapaPosicoes {
  const r = (bruto ?? {}) as Record<string, unknown>
  const lista = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? (v as Record<string, unknown>[]) : []
  return {
    de: Number(r.de ?? 0),
    ate: Number(r.ate ?? 0),
    agora: Number(r.agora ?? 0),
    passo_s: Number(r.passo_s ?? 0),
    aparelhos: lista(r.aparelhos).map((a): Aparelho => {
      const u = (a.ultima ?? []) as unknown[]
      return {
        id: String(a.id),
        tipo: (a.tipo as Aparelho['tipo']) ?? 'usuario',
        equipe_id: txt(a.equipe_id),
        encarregado_id: txt(a.encarregado_id),
        nome: String(a.nome ?? 'Aparelho'),
        ultima: [Number(u[0]), Number(u[1]), Number(u[2]), num(u[3])],
        pontos: ((a.pontos ?? []) as unknown[][]).map((p): Ponto => [
          Number(p[0]),
          Number(p[1]),
          Number(p[2])
        ])
      }
    }),
    demandas: lista(r.demandas).map((d): DemandaMapa => ({
      id: String(d.id),
      numero: txt(d.numero),
      tipo: txt(d.tipo),
      ordem: Number(d.ordem ?? 0),
      titulo: txt(d.titulo),
      servico: txt(d.servico),
      unidade: txt(d.unidade),
      equipe_id: txt(d.equipe_id),
      equipe: txt(d.equipe),
      encarregado_id: txt(d.encarregado_id),
      trecho_id: txt(d.trecho_id),
      trecho: txt(d.trecho),
      pi: num(d.pi),
      pf: num(d.pf),
      km_ini: num(d.km_ini),
      km_fim: num(d.km_fim),
      lados: txt(d.lados),
      recebida: Number(d.recebida ?? 0),
      prazo: num(d.prazo),
      atendido: num(d.atendido),
      lancamentos: ((d.lancamentos ?? []) as unknown[][]).map((l) => [Number(l[0]), Number(l[1])])
    })),
    programacao: lista(r.programacao).map((p): TrechoMapa => ({
      id: String(p.id),
      semana: String(p.semana),
      servico: txt(p.servico),
      unidade: txt(p.unidade),
      equipe_id: txt(p.equipe_id),
      executor: txt(p.executor),
      encarregado_id: txt(p.encarregado_id),
      trecho_id: txt(p.trecho_id),
      trecho: txt(p.trecho),
      pi: num(p.pi),
      pf: num(p.pf),
      km_ini: num(p.km_ini),
      km_fim: num(p.km_fim),
      lados: txt(p.lados),
      n_lados: Number(p.n_lados ?? 0),
      medida: p.medida === 'extensao' ? 'extensao' : 'contagem',
      previsto: num(p.previsto),
      concluido: num(p.concluido),
      demanda_item_id: txt(p.demanda_item_id),
      lancamentos: ((p.lancamentos ?? []) as unknown[][]).map((l) => [
        Number(l[0]),
        Number(l[1]),
        num(l[2]),
        num(l[3]),
        txt(l[4])
      ])
    }))
  }
}

export function usePosicoesMapa(
  obraId: string | null | undefined,
  de: string,
  ate: string,
  aoVivo: boolean,
  ligado = true
): ReturnType<typeof useQuery<MapaPosicoes>> {
  return useQuery({
    queryKey: ['conserva', 'posicoes', obraId, de, ate],
    enabled: ligado && !!obraId && !!de && !!ate && de <= ate,
    refetchInterval: aoVivo ? 60_000 : false,
    staleTime: 30_000,
    queryFn: async (): Promise<MapaPosicoes> => {
      const [ini, fim] = instantesDoPeriodo(de, ate)
      const { data, error } = await supabase.rpc('posicoes_mapa', {
        _obra_id: obraId!,
        _de: ini.toISOString(),
        _ate: fim.toISOString()
      })
      if (error) throw new Error(error.message)
      return lerMapa(data)
    }
  })
}
