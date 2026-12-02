/**
 * O executado de um item da programação na tela: quais lançamentos caíram nele (a mesma regra da view
 * `vw_programacao_item_execucao`, migração 0083) e o texto da coluna de execução.
 *
 * Lançamento do item = da semana (segunda a domingo, qualquer dia), da mesma frente e local, do mesmo executor quando
 * o item tem (equipamento; sem ele, a equipe), com lado do item (sem lado vale para todos) e com a faixa dentro da do
 * item: no item de extensão, encostar na ponta não conta; no ponto (e na contagem), tocar basta; no local em área, a
 * posição não conta. O percentual e as extensões vêm prontos da view; aqui só a lista e o texto.
 */
import { formatNumber } from '@/lib/format'
import { contar } from '@/lib/rotulos'
import type { ProgramacaoItemExecucao } from '@/types/programacao'

export type ItemParaExecucao = Pick<
  ProgramacaoItemExecucao,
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
}

/** O lançamento caiu no item? */
export function lancamentoNoItem(i: ItemParaExecucao, p: LancamentoParaExecucao): boolean {
  if (p.frente_id !== i.frente_id || p.trecho_id !== i.trecho_id) return false
  if (p.data < i.semana_inicio || p.data > i.semana_fim) return false
  if (i.equipamento_id != null && p.equipamento_id !== i.equipamento_id) return false
  if (i.equipamento_id == null && i.equipe_id != null && p.equipe_id !== i.equipe_id) return false
  if (p.lado != null && i.lados.length > 0 && !i.lados.includes(p.lado as never)) return false
  if (i.trecho_tipo === 'area') return true
  if (p.posicao_inicio_m == null || i.posicao_inicio_m == null) return false
  const ini = Number(i.posicao_inicio_m)
  const fim = i.posicao_fim_m == null ? ini : Number(i.posicao_fim_m)
  const lo = Math.min(ini, fim)
  const hi = Math.max(ini, fim)
  const pi = Number(p.posicao_inicio_m)
  const pf = p.posicao_fim_m == null ? pi : Number(p.posicao_fim_m)
  return i.medida === 'extensao' ? pi < hi && pf > lo : pi <= hi && pf >= lo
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

export interface ExecucaoNaTela {
  /** 0 a 1 (só na medida extensão) */
  fracao: number | null
  /** "0,7 de 1,4 km" ou "3 lançamentos" */
  texto: string
  /** "50%" (extensão) */
  percentual: string | null
  tom: 'accent' | 'success' | 'warn'
}

/** A coluna de execução do item. */
export function execucaoDoItem(
  i: Pick<
    ProgramacaoItemExecucao,
    | 'medida'
    | 'extensao_programada_m'
    | 'extensao_executada_m'
    | 'percentual_executado'
    | 'lancamentos'
  >
): ExecucaoNaTela {
  if (i.medida === 'extensao') {
    const pct = Number(i.percentual_executado ?? 0)
    return {
      fracao: pct / 100,
      texto: `${km(i.extensao_executada_m)} de ${km(i.extensao_programada_m)} km`,
      percentual: `${formatNumber(pct, pct > 0 && pct < 10 ? 1 : 0)}%`,
      tom: pct >= 99.95 ? 'success' : 'accent'
    }
  }
  return {
    fracao: null,
    texto: contar(i.lancamentos, 'lançamento', 'lançamentos'),
    percentual: null,
    tom: i.lancamentos > 0 ? 'success' : 'warn'
  }
}
