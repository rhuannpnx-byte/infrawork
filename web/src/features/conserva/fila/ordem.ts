/**
 * A fila de cada equipe (Rotinas › Fila das equipes): os itens de demanda por fazer e os trechos programados da
 * semana, na ordem em que aparecem na lista "Para fazer" do app da equipe. A regra é a mesma do app
 * (`campo/src/features/tarefas/entrada.ts`): primeiro as tarefas com posição, na ordem dada pelo escritório; depois as
 * sem posição, pelo prazo (o vencido em cima); no mesmo prazo, a demanda antes do trecho e, entre demandas, o número e
 * a ordem do item. O trecho que atende um item de demanda por fazer da mesma equipe não entra: é uma tarefa só, a da
 * demanda. Regras puras.
 */
import { somarDias } from '../programacao/semana'
import type { DemandaItemVista } from '@/types/demandas'
import type { ProgramacaoItemExecucao } from '@/types/programacao'

export type TipoTarefa = 'demanda' | 'programacao'

/** O que a fila precisa do item de demanda. */
export type DemandaDaFila = Pick<
  DemandaItemVista,
  | 'id'
  | 'equipe_id'
  | 'situacao'
  | 'tipo_nome'
  | 'numero'
  | 'ordem'
  | 'prazo_efetivo'
  | 'servico_nome'
  | 'elemento'
  | 'acao'
  | 'detalhe'
  | 'trecho_nome'
  | 'local_texto'
  | 'km_texto'
  | 'lado_rotulo'
  | 'lado_texto'
>

/** O que a fila precisa do trecho programado. */
export type TrechoDaFila = Pick<
  ProgramacaoItemExecucao,
  | 'id'
  | 'equipe_id'
  | 'dias'
  | 'servico_nome'
  | 'trecho_nome'
  | 'km_inicial'
  | 'km_final'
  | 'lados_texto'
  | 'avanco_percentual'
  | 'concluido'
  | 'demanda_item_id'
  | 'quantidade_prevista'
  | 'quantidade_executada'
  | 'servico_unidade'
  | 'obs'
>

/** A posição gravada de uma tarefa na fila da equipe. */
export interface PosicaoGravada {
  equipe_id: string
  demanda_item_id: string | null
  programacao_item_id: string | null
  posicao: number
}

interface TarefaComum {
  id: string
  equipeId: string
  /** a posição dada pelo escritório; null = ainda não foi posta na fila */
  prioridade: number | null
  /** até quando, em ms; Infinity sem prazo */
  prazo: number
}

export type TarefaDaFila =
  | (TarefaComum & { tipo: 'demanda'; demanda: DemandaDaFila })
  | (TarefaComum & { tipo: 'programacao'; trecho: TrechoDaFila })

const PENDENTE = new Set(['aberto', 'em_atendimento'])

/** O fim do dia ("2026-12-18" → 23:59:59 do navegador), em ms. */
function fimDoDia(dia: string): number {
  const [a, m, d] = dia.split('-').map(Number)
  return new Date(a!, m! - 1, d!, 23, 59, 59).getTime()
}

/** O último dia em que o trecho está programado na semana (sem dias, o domingo). */
export function ultimoDiaDoTrecho(dias: readonly number[], inicioSemana: string): string {
  const validos = dias.filter((x) => x >= 1 && x <= 7)
  return somarDias(inicioSemana, (validos.length ? Math.max(...validos) : 7) - 1)
}

const chave = (tipo: TipoTarefa, id: string): string => `${tipo}:${id}`

/** A ordem do app: posição, prazo, demanda antes do trecho, número e ordem do item. */
export function compararTarefas(a: TarefaDaFila, b: TarefaDaFila): number {
  const pa = a.prioridade ?? Infinity
  const pb = b.prioridade ?? Infinity
  if (pa !== pb) return pa < pb ? -1 : 1
  if (a.prazo !== b.prazo) return a.prazo < b.prazo ? -1 : 1
  if (a.tipo !== b.tipo) return a.tipo === 'demanda' ? -1 : 1
  if (a.tipo === 'demanda' && b.tipo === 'demanda')
    return (
      a.demanda.numero.localeCompare(b.demanda.numero, 'pt-BR', { numeric: true }) ||
      a.demanda.ordem - b.demanda.ordem
    )
  return 0
}

/**
 * As filas das equipes: para cada equipe, as tarefas por fazer na ordem do app. O trecho concluído (pela equipe ou a
 * 100%) e o item de demanda atendido ou cancelado não entram: somem da fila.
 */
export function filasDasEquipes(
  demandas: readonly DemandaDaFila[],
  trechos: readonly TrechoDaFila[],
  posicoes: readonly PosicaoGravada[],
  inicioSemana: string | null
): Map<string, TarefaDaFila[]> {
  // a posição só vale para a equipe em que o item está agora
  const pos = new Map<string, number>()
  for (const p of posicoes) {
    if (p.demanda_item_id)
      pos.set(`${chave('demanda', p.demanda_item_id)}@${p.equipe_id}`, p.posicao)
    if (p.programacao_item_id)
      pos.set(`${chave('programacao', p.programacao_item_id)}@${p.equipe_id}`, p.posicao)
  }
  const posicaoDe = (tipo: TipoTarefa, id: string, equipe: string): number | null =>
    pos.get(`${chave(tipo, id)}@${equipe}`) ?? null

  const porFazer = demandas.filter((d) => d.equipe_id && PENDENTE.has(d.situacao))
  const demandaDaEquipe = new Set(porFazer.map((d) => `${d.id}@${d.equipe_id}`))
  const tarefas: TarefaDaFila[] = [
    ...porFazer.map((d) => {
      const t = d.prazo_efetivo ? new Date(d.prazo_efetivo).getTime() : NaN
      return {
        tipo: 'demanda' as const,
        id: d.id,
        equipeId: d.equipe_id!,
        prioridade: posicaoDe('demanda', d.id, d.equipe_id!),
        prazo: Number.isNaN(t) ? Infinity : t,
        demanda: d
      }
    }),
    ...(inicioSemana ? trechos : [])
      .filter(
        (i) =>
          i.equipe_id &&
          !i.concluido &&
          !(i.demanda_item_id && demandaDaEquipe.has(`${i.demanda_item_id}@${i.equipe_id}`))
      )
      .map((i) => ({
        tipo: 'programacao' as const,
        id: i.id,
        equipeId: i.equipe_id!,
        prioridade: posicaoDe('programacao', i.id, i.equipe_id!),
        prazo: fimDoDia(ultimoDiaDoTrecho(i.dias, inicioSemana!)),
        trecho: i
      }))
  ]
  const filas = new Map<string, TarefaDaFila[]>()
  for (const t of tarefas) {
    const l = filas.get(t.equipeId)
    if (l) l.push(t)
    else filas.set(t.equipeId, [t])
  }
  for (const l of filas.values()) l.sort(compararTarefas)
  return filas
}

/** A lista com o item da posição `de` levado para a posição `para` (índices a partir de 0). */
export function mover<T>(lista: readonly T[], de: number, para: number): T[] {
  const out = [...lista]
  if (de < 0 || de >= out.length) return out
  const [x] = out.splice(de, 1)
  out.splice(Math.max(0, Math.min(para, out.length)), 0, x!)
  return out
}

/** A fila como a função do banco recebe: [{ tipo, id }] na ordem. */
export const filaParaGravar = (fila: readonly TarefaDaFila[]): { tipo: TipoTarefa; id: string }[] =>
  fila.map((t) => ({ tipo: t.tipo, id: t.id }))

/** A fila tem tarefa ainda sem posição depois de outras já postas em ordem (chegou depois). */
export const temNovas = (fila: readonly TarefaDaFila[]): boolean =>
  fila.some((t) => t.prioridade != null) && fila.some((t) => t.prioridade == null)

const fmtKm = (v: number): string =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })

/** "TRO 25322026 · item 1" ou "Programação". */
export function tituloDaTarefa(t: TarefaDaFila): string {
  if (t.tipo === 'programacao') return 'Programação'
  return `${t.demanda.tipo_nome} ${t.demanda.numero} · item ${t.demanda.ordem}`
}

/** O que fazer: o serviço; sem ele, o elemento e a ação do pedido. */
export function oQueDaTarefa(t: TarefaDaFila): string {
  if (t.tipo === 'programacao') return t.trecho.servico_nome ?? 'Sem serviço'
  const d = t.demanda
  return d.servico_nome ?? ([d.elemento, d.acao].filter(Boolean).join(' – ') || 'Sem serviço')
}

/** Onde, em partes: o local, o km ("km 393,6 → 385") e os lados. */
export function partesDoOnde(t: TarefaDaFila): {
  local: string | null
  km: string | null
  lado: string | null
} {
  if (t.tipo === 'programacao') {
    const i = t.trecho
    const km =
      i.km_inicial == null
        ? null
        : i.km_final == null || i.km_final === i.km_inicial
          ? `km ${fmtKm(i.km_inicial)}`
          : `km ${fmtKm(i.km_inicial)} → ${fmtKm(i.km_final)}`
    return { local: i.trecho_nome || null, km, lado: i.lados_texto || null }
  }
  const d = t.demanda
  return {
    local: d.trecho_nome ?? d.local_texto ?? null,
    km: d.km_texto ? `km ${d.km_texto}` : null,
    lado: d.lado_rotulo ?? d.lado_texto ?? null
  }
}

/** Onde: o local, o km e os lados ("BR-060 · km 252,7 · Norte"). */
export function ondeDaTarefa(t: TarefaDaFila): string {
  const o = partesDoOnde(t)
  return [o.local, o.km, o.lado].filter(Boolean).join(' · ')
}

export type TomPrazo = 'normal' | 'atencao' | 'vencido'

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

/** O prazo em texto curto ("Venceu 12/12", "Vence hoje 17:00", "Vence 16/12", "Até sexta") e o tom. */
export function prazoDaTarefa(
  t: TarefaDaFila,
  agora: number
): { texto: string; tom: TomPrazo } | null {
  if (!Number.isFinite(t.prazo)) return null
  const p = new Date(t.prazo)
  const hoje = new Date(agora)
  const mesmoDia = p.toDateString() === hoje.toDateString()
  const dia = p.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  if (t.tipo === 'programacao') {
    if (t.prazo < agora) return { texto: `Era até ${DIAS[p.getDay()]}`, tom: 'vencido' }
    return {
      texto: mesmoDia ? 'Até hoje' : `Até ${DIAS[p.getDay()]}`,
      tom: mesmoDia ? 'atencao' : 'normal'
    }
  }
  if (t.prazo < agora) return { texto: `Venceu ${dia}`, tom: 'vencido' }
  if (mesmoDia) {
    const hora = p.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    return { texto: `Vence hoje ${hora}`, tom: 'atencao' }
  }
  return { texto: `Vence ${dia}`, tom: 'normal' }
}
