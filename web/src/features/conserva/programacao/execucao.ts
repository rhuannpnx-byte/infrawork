/**
 * O executado de um item da programação na tela: quais lançamentos caíram nele (a mesma regra da view
 * `vw_programacao_item_execucao`, migrações 0083 e 0114) e o texto da coluna de execução.
 *
 * Item com serviço: conta o lançamento que a equipe ligou ao trecho pelo app (em qualquer dia) e o lançamento solto
 * do mesmo serviço, local e executor, na semana, no lado do item e encostando na faixa dele. Item sem serviço (antigo):
 * o lançamento da semana da mesma frente e local, do mesmo executor quando o item tem (equipamento; sem ele, a
 * equipe), com lado do item (sem lado vale para todos) e com a faixa dentro da do item: no item de extensão, encostar
 * na ponta não conta; no ponto (e na contagem), tocar basta; no local em área, a posição não conta. O avanço, as
 * quantidades e as extensões vêm prontos da view; aqui só a lista e o texto.
 */
import { formatNumber } from '@/lib/format'
import { contar } from '@/lib/rotulos'
import type { ProgramacaoItemExecucao } from '@/types/programacao'

export type ItemParaExecucao = Pick<
  ProgramacaoItemExecucao,
  | 'id'
  | 'item_orcamentario_id'
  | 'frente_id'
  | 'trecho_id'
  | 'trecho_tipo'
  | 'equipamento_id'
  | 'equipe_id'
  | 'lados'
  | 'posicao_inicio_m'
  | 'posicao_fim_m'
  | 'medida'
  | 'semana_inicio'
  | 'semana_fim'
>

export interface LancamentoParaExecucao {
  id: string
  data: string
  frente_id: string | null
  trecho_id: string | null
  equipamento_id: string | null
  equipe_id: string | null
  lado: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  item_orcamentario_id?: string | null
  /** o trecho programado a que a equipe ligou o lançamento pelo app */
  programacao_item_id?: string | null
}

/** O lançamento caiu no item? */
export function lancamentoNoItem(i: ItemParaExecucao, p: LancamentoParaExecucao): boolean {
  const comServico = i.item_orcamentario_id != null
  if (comServico) {
    // o que a equipe ligou a um trecho conta só nele
    if (p.programacao_item_id != null)
      return p.programacao_item_id === i.id && p.item_orcamentario_id === i.item_orcamentario_id
    if (p.item_orcamentario_id !== i.item_orcamentario_id || p.trecho_id !== i.trecho_id)
      return false
  } else if (p.frente_id !== i.frente_id || p.trecho_id !== i.trecho_id) return false
  if (p.data < i.semana_inicio || p.data > i.semana_fim) return false
  if (i.equipamento_id != null && p.equipamento_id !== i.equipamento_id) return false
  if (i.equipamento_id == null && i.equipe_id != null && p.equipe_id !== i.equipe_id) return false
  if (p.lado != null && i.lados.length > 0 && !i.lados.includes(p.lado as never)) return false
  if (i.trecho_tipo === 'area') return true
  if (p.posicao_inicio_m == null) return comServico
  if (i.posicao_inicio_m == null) return false
  const ini = Number(i.posicao_inicio_m)
  const fim = i.posicao_fim_m == null ? ini : Number(i.posicao_fim_m)
  const lo = Math.min(ini, fim)
  const hi = Math.max(ini, fim)
  const a = Number(p.posicao_inicio_m)
  const b = p.posicao_fim_m == null ? a : Number(p.posicao_fim_m)
  const pi = Math.min(a, b)
  const pf = Math.max(a, b)
  return !comServico && i.medida === 'extensao' ? pi < hi && pf > lo : pi <= hi && pf >= lo
}

/** Os lançamentos com o trecho programado a que a equipe os ligou pelo app (id do lançamento → id do item). */
export function comLigacoes<T extends { id: string }>(
  lancamentos: readonly T[],
  ligados: ReadonlyMap<string, string> | null | undefined
): (T & { programacao_item_id: string | null })[] {
  return lancamentos.map((l) => ({ ...l, programacao_item_id: ligados?.get(l.id) ?? null }))
}

/** Os lançamentos que caíram no item, na ordem da data. */
export function lancamentosDoItem<T extends LancamentoParaExecucao>(
  i: ItemParaExecucao,
  lancamentos: readonly T[]
): T[] {
  return lancamentos
    .filter((p) => lancamentoNoItem(i, p))
    .sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id))
}

const KM2 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
const KM1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

/** Metros → km com até 2 casas ("1,4"; "0,25"; de 10 km para cima, 1 casa). */
export const km = (m: number | null | undefined): string => {
  const v = Math.round(Number(m ?? 0)) / 1000
  return (v >= 10 ? KM1 : KM2).format(v)
}

const QTD = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

/** "3,4 ha" (até 2 casas; a unidade só quando há). */
export const quantidadeTexto = (v: number | null | undefined, unidade?: string | null): string =>
  `${QTD.format(Number(v ?? 0))}${unidade ? ` ${unidade}` : ''}`

/** "44%" (uma casa abaixo de 10%). */
export const avancoTexto = (pct: number | null | undefined): string => {
  const v = Number(pct ?? 0)
  return `${formatNumber(v, v > 0 && v < 10 ? 1 : 0)}%`
}

export interface ExecucaoNaTela {
  /** 0 a 1 (com quantidade prevista ou na medida extensão) */
  fracao: number | null
  /** "1,5 de 3,4 ha", "0,7 de 1,4 km", "12 un lançados" ou "3 lançamentos" */
  texto: string
  /** "44%" (quando há o que medir) */
  percentual: string | null
  tom: 'accent' | 'success' | 'warn'
  /** a equipe concluiu o trecho pelo app */
  pelaEquipe: boolean
}

export type ItemParaTexto = Pick<
  ProgramacaoItemExecucao,
  | 'medida'
  | 'extensao_programada_m'
  | 'extensao_executada_m'
  | 'lancamentos'
  | 'item_orcamentario_id'
  | 'servico_unidade'
  | 'quantidade_prevista'
  | 'quantidade_executada'
  | 'avanco_percentual'
  | 'concluido'
  | 'concluido_em'
>

/**
 * A coluna de execução do item, pela regra única do banco (`avanco_percentual` e `concluido`): com serviço e
 * quantidade prevista, a quantidade lançada sobre ela; sem quantidade, o trecho coberto (extensão); sem trecho, se
 * houve lançamento.
 */
export function execucaoDoItem(i: ItemParaTexto): ExecucaoNaTela {
  const pct = Number(i.avanco_percentual ?? 0)
  const pelaEquipe = i.concluido_em != null
  const tom = i.concluido ? 'success' : 'accent'
  if (i.item_orcamentario_id != null && Number(i.quantidade_prevista ?? 0) > 0)
    return {
      fracao: pct / 100,
      texto: `${quantidadeTexto(i.quantidade_executada)} de ${quantidadeTexto(i.quantidade_prevista, i.servico_unidade)}`,
      percentual: avancoTexto(pct),
      tom,
      pelaEquipe
    }
  if (i.medida === 'extensao')
    return {
      fracao: pct / 100,
      texto: `${km(i.extensao_executada_m)} de ${km(i.extensao_programada_m)} km`,
      percentual: avancoTexto(pct),
      tom,
      pelaEquipe
    }
  if (i.item_orcamentario_id != null && Number(i.quantidade_executada ?? 0) > 0)
    return {
      fracao: null,
      texto: `${quantidadeTexto(i.quantidade_executada, i.servico_unidade)} lançados`,
      percentual: null,
      tom: 'success',
      pelaEquipe
    }
  return {
    fracao: null,
    texto: contar(i.lancamentos, 'lançamento', 'lançamentos'),
    percentual: null,
    tom: i.concluido ? 'success' : 'warn',
    pelaEquipe
  }
}

/** O programado do item em texto: "3,4 ha", "1,4 km", "Sem quantidade" (serviço sem prevista) ou "Contagem". */
export function programadoTexto(
  i: Pick<
    ProgramacaoItemExecucao,
    | 'medida'
    | 'extensao_programada_m'
    | 'item_orcamentario_id'
    | 'servico_unidade'
    | 'quantidade_prevista'
  >
): string {
  if (i.item_orcamentario_id != null && Number(i.quantidade_prevista ?? 0) > 0)
    return quantidadeTexto(i.quantidade_prevista, i.servico_unidade)
  if (i.medida === 'extensao') return `${km(i.extensao_programada_m)} km`
  return i.item_orcamentario_id != null ? 'Sem quantidade' : 'Contagem'
}

/** O executado do item em texto: "1,5 ha", "0,7 km" ou "3 lançamentos". */
export function executadoTexto(
  i: Pick<
    ProgramacaoItemExecucao,
    | 'medida'
    | 'extensao_executada_m'
    | 'lancamentos'
    | 'item_orcamentario_id'
    | 'servico_unidade'
    | 'quantidade_prevista'
    | 'quantidade_executada'
  >
): string {
  if (
    i.item_orcamentario_id != null &&
    (Number(i.quantidade_prevista ?? 0) > 0 || Number(i.quantidade_executada ?? 0) > 0)
  )
    return quantidadeTexto(i.quantidade_executada, i.servico_unidade)
  if (i.medida === 'extensao') return `${km(i.extensao_executada_m)} km`
  return contar(i.lancamentos, 'lançamento', 'lançamentos')
}
