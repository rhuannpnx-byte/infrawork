/**
 * Os lançamentos do contrato no período para as abas de memória do boletim (a tela e o MCP leem a mesma view e
 * passam por aqui): a regra do contrato do lançamento é a do banco (fn_producao_contrato) — o da frente; sem frente,
 * o das frentes que têm o serviço, quando todas são do mesmo contrato — e só entram os de dentro da vigência.
 */
import { kmDaPosicao, type NumeracaoLocal } from '@/lib/xlsx/conserva/layouts'
import type { LancamentoBoletim } from './boletim'

export interface FrenteDoContrato {
  id: string
  contrato_id: string | null
  servicos: { item_orcamentario_id: string }[]
}

/** O contrato do lançamento (null quando não dá para saber). */
export function contratoDoLancamento(
  l: { frente_id: string | null; item_orcamentario_id: string | null },
  frentes: readonly FrenteDoContrato[]
): string | null {
  if (l.frente_id) return frentes.find((f) => f.id === l.frente_id)?.contrato_id ?? null
  if (!l.item_orcamentario_id) return null
  const com = frentes.filter((f) =>
    f.servicos.some((s) => s.item_orcamentario_id === l.item_orcamentario_id)
  )
  if (!com.length || com.some((f) => !f.contrato_id)) return null
  const contratos = new Set(com.map((f) => f.contrato_id))
  return contratos.size === 1 ? com[0]!.contrato_id : null
}

/** As colunas da `vw_acompanhamento_producao_enriquecida` que a memória usa. */
export const COLUNAS_MEMORIA_BOLETIM =
  'id, data, item_orcamentario_id, frente_id, frente_nome, equipamento_apelido, equipe_display_nome, trecho_id, ' +
  'trecho_nome, lado, lado_rotulo, posicao_inicio_m, posicao_fim_m, comprimento_m, largura_m, espessura_m, ' +
  'qtd_convertida, obs'

/** Os lançamentos da view que são do contrato, por serviço, no formato da memória do boletim. */
export function lancamentosDoBoletim(
  linhas: readonly Record<string, unknown>[],
  p: {
    contratoId: string
    vigencia: { inicio: string | null; fim: string | null }
    frentes: readonly FrenteDoContrato[]
    locais: readonly (NumeracaoLocal & { id: string })[]
  }
): Record<string, LancamentoBoletim[]> {
  const out: Record<string, LancamentoBoletim[]> = {}
  for (const l of linhas) {
    const contrato = contratoDoLancamento(
      {
        frente_id: (l.frente_id as string | null) ?? null,
        item_orcamentario_id: (l.item_orcamentario_id as string | null) ?? null
      },
      p.frentes
    )
    if (contrato !== p.contratoId) continue
    const data = String(l.data).slice(0, 10)
    if (p.vigencia.inicio && data < p.vigencia.inicio) continue
    if (p.vigencia.fim && data > p.vigencia.fim) continue
    const local = p.locais.find((x) => x.id === l.trecho_id)
    const km = (v: unknown): number | null =>
      v == null || !local ? null : Math.round(kmDaPosicao(Number(v), local) * 1000) / 1000
    const kmI = km(l.posicao_inicio_m)
    const kmF = km(l.posicao_fim_m)
    const equipe = l.equipe_display_nome as string | null
    const item = String(l.item_orcamentario_id)
    ;(out[item] ??= []).push({
      id: String(l.id),
      data,
      frente: (l.frente_nome as string | null) ?? null,
      executor:
        (l.equipamento_apelido as string | null) ?? (equipe && equipe !== '—' ? equipe : null),
      local: (l.trecho_nome as string | null) ?? null,
      lado: (l.lado_rotulo as string | null) ?? (l.lado as string | null) ?? null,
      km_inicial: kmI != null && kmF != null ? Math.min(kmI, kmF) : kmI,
      km_final: kmI != null && kmF != null ? Math.max(kmI, kmF) : null,
      comprimento_m: l.comprimento_m == null ? null : Number(l.comprimento_m),
      largura_m: l.largura_m == null ? null : Number(l.largura_m),
      espessura_m: l.espessura_m == null ? null : Number(l.espessura_m),
      quantidade: Number(l.qtd_convertida ?? 0),
      obs: (l.obs as string | null) ?? null
    })
  }
  return out
}
