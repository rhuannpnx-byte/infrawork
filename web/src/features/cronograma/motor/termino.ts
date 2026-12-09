/**
 * Término desejado de uma tarefa → número de equipes. No InfraWork a duração vem da produção da composição × equipes,
 * então mudar o término (arraste no Gantt e no tempo-caminho, campo da tarefa, MCP) muda o número de equipes (inteiro,
 * de 1 a 50) e nunca a produtividade (DECISOES D-21). Quando o término pedido não muda o número de equipes, o aviso
 * diz por quê e até quando a tarefa vai, para o término digitado não ser descartado em silêncio.
 */
import { Calendar } from '@apex/calendar'
import { fmtDataHora, fmtNum } from '../visoes/formato'
import type { ResultadoCalculo } from './calculo'
import type { PlanoEntrada } from './tipos'

export const MAX_EQUIPES = 50

/**
 * Equipes para o término desejado: a duração (horas de trabalho no calendário da tarefa) é inversamente proporcional
 * ao número de equipes, então `n' = round(n · duração atual / duração pedida)`, entre 1 e 50. É uma estimativa: esperas
 * por dependências não encolhem com mais equipes (o recálculo mostra o término real).
 */
export function equipesParaTermino(
  r: ResultadoCalculo,
  e: PlanoEntrada,
  tarefaId: string,
  em: number
): number | null {
  const t = e.tarefas.find((x) => x.id === tarefaId)
  const res = r.tarefas.get(tarefaId)
  if (!t || !res) return null
  const spec = r.calendarios[res.calendario_id] ?? r.calendarios[r.calendarioPadraoId]
  if (!spec) return null
  const cal = new Calendar(spec)
  const atual = cal.AS2WS(res.fim) - cal.AS2WS(res.inicio)
  const pedida = cal.AS2WS(em) - cal.AS2WS(res.inicio)
  if (!(atual > 0)) return null
  if (!(pedida > 0)) return MAX_EQUIPES
  const n = Math.max(1, Math.round(t.qtd_equipes || 1))
  return Math.max(1, Math.min(MAX_EQUIPES, Math.round((n * atual) / pedida)))
}

/**
 * O que o término pedido faz com a tarefa:
 * - `equipes`: passa a esse número de equipes;
 * - `minimo` / `maximo`: já está com 1 (ou 50) equipes e o término pedido pediria menos (ou mais);
 * - `mesmas`: o término pedido ainda dá o mesmo número de equipes (arredondamento);
 * - `antes_do_inicio`: o término pedido não passa do início da tarefa.
 */
export type TerminoPedido =
  | { tipo: 'equipes'; equipes: number }
  | { tipo: 'minimo' | 'maximo' | 'mesmas'; equipes: number; fim: number }
  | { tipo: 'antes_do_inicio'; inicio: number }

/** `null`: tarefa fora do cálculo (sem serviço, indireto ou sem produção). */
export function terminoPedido(
  r: ResultadoCalculo,
  e: PlanoEntrada,
  tarefaId: string,
  em: number
): TerminoPedido | null {
  const t = e.tarefas.find((x) => x.id === tarefaId)
  const res = r.tarefas.get(tarefaId)
  if (!t || !res) return null
  if (!(em > res.inicio)) return { tipo: 'antes_do_inicio', inicio: res.inicio }
  const n = equipesParaTermino(r, e, tarefaId, em)
  if (n === null) return null
  const atual = Math.max(1, Math.round(t.qtd_equipes || 1))
  if (n !== atual) return { tipo: 'equipes', equipes: n }
  const tipo =
    em > res.fim && atual === 1
      ? 'minimo'
      : em < res.fim && atual === MAX_EQUIPES
        ? 'maximo'
        : 'mesmas'
  return { tipo, equipes: atual, fim: res.fim }
}

/** Texto para o usuário quando o término pedido não muda o número de equipes; `null` quando muda. */
export function avisoDoTermino(x: TerminoPedido, e: PlanoEntrada, tarefaId: string): string | null {
  if (x.tipo === 'equipes') return null
  if (x.tipo === 'antes_do_inicio')
    return `O término precisa ser depois do início da tarefa (${fmtDataHora(x.inicio)}).`
  const t = e.tarefas.find((y) => y.id === tarefaId)
  const un = (t?.servico_id && e.servicos.find((s) => s.id === t.servico_id)?.unidade) || ''
  const u = un ? ` ${un}` : ''
  const prodEquipe = t?.servico_id
    ? Number(e.equipes.find((q) => q.servico_id === t.servico_id)?.producao_diaria) || 0
    : 0
  const prod = prodEquipe * x.equipes * (t?.coef_producao ?? 1)
  const ritmo =
    t && prod > 0 ? `: ${fmtNum(t.quantidade, 'auto')}${u} a ${fmtNum(prod, 'auto')}${u}/dia` : ''
  const eq = `${x.equipes} ${x.equipes === 1 ? 'equipe' : 'equipes'}`
  const fim = fmtDataHora(x.fim)
  if (x.tipo === 'minimo')
    return (
      `Com ${eq} (o mínimo), a tarefa termina em ${fim}${ritmo}. O término muda o número de equipes, não a ` +
      'produção; para durar mais, aumente a quantidade ou divida a tarefa.'
    )
  if (x.tipo === 'maximo')
    return `Com ${eq} (o máximo), a tarefa termina em ${fim}${ritmo}; não dá para terminar antes.`
  return `Esse término ainda dá ${eq}, que terminam em ${fim}${ritmo}. Afaste mais o término para mudar o número de equipes.`
}
