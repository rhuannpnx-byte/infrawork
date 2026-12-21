import type { OutExecucao } from '@/core/db/entities'
import type { ExecucaoDto, Pausa } from '@/types/execucao'

/**
 * As regras da tarefa em andamento, sem tela nem banco: a situação, o tempo efetivo (o que o banco calcula em
 * `fn_execucao_tempos`, igual aqui para o cronômetro) e as mudanças de estado (pausar, retomar, finalizar).
 *
 * Um trecho de trabalho vai até a pausa seguinte, mas nunca passa do fim do expediente do dia em que começou (ou da
 * meia-noite, se começou depois dele): quem esqueceu de pausar não soma a noite.
 */

export const FIM_DO_EXPEDIENTE = '18:00'
export const MOTIVO_FIM_DO_EXPEDIENTE = 'fim_expediente'

export type SituacaoDaExecucao = 'andamento' | 'pausada' | 'finalizada' | 'cancelada'

type Tempos = Pick<OutExecucao, 'iniciadaEm' | 'pausas' | 'finalizadaEm' | 'canceladaEm'>

const ms = (iso: string): number => new Date(iso).getTime()

export function pausaAberta(pausas: Pausa[]): Pausa | null {
  const ultima = pausas[pausas.length - 1]
  return ultima && !ultima.ate ? ultima : null
}

export function situacaoDaExecucao(e: Tempos): SituacaoDaExecucao {
  if (e.canceladaEm) return 'cancelada'
  if (e.finalizadaEm) return 'finalizada'
  return pausaAberta(e.pausas) ? 'pausada' : 'andamento'
}

export const execucaoAberta = (e: Tempos): boolean => !e.finalizadaEm && !e.canceladaEm

/** Até onde vai o trecho de trabalho que começou em `inicioMs`: o fim do expediente daquele dia, ou a meia-noite. */
export function limiteDoTrecho(inicioMs: number, fimExpediente: string = FIM_DO_EXPEDIENTE): number {
  const [h, m] = fimExpediente.split(':').map(Number)
  const d = new Date(inicioMs)
  const fim = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h ?? 18, m ?? 0, 0, 0).getTime()
  if (inicioMs < fim) return fim
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime()
}

/** O tempo efetivo, em ms, até `agora` (ou até a finalização). */
export function tempoEfetivoMs(e: Tempos, agora: number, fimExpediente: string = FIM_DO_EXPEDIENTE): number {
  const fim = e.finalizadaEm ? ms(e.finalizadaEm) : e.canceladaEm ? ms(e.canceladaEm) : agora
  let a = ms(e.iniciadaEm)
  let total = 0
  const pausas = [...e.pausas].sort((x, y) => ms(x.de) - ms(y.de))
  for (const p of pausas) {
    const b = Math.min(ms(p.de), fim)
    if (b > a) total += Math.max(0, Math.min(b, limiteDoTrecho(a, fimExpediente)) - a)
    a = Math.max(a, p.ate ? ms(p.ate) : fim)
  }
  if (fim > a) total += Math.max(0, Math.min(fim, limiteDoTrecho(a, fimExpediente)) - a)
  return total
}

/** Quantas pausas a equipe fez (a automática do fim do expediente não conta). */
export const pausasDaEquipe = (pausas: Pausa[]): number =>
  pausas.filter((p) => p.motivo !== MOTIVO_FIM_DO_EXPEDIENTE).length

/**
 * A tarefa que ficou rodando além do fim do expediente ganha a pausa automática naquela hora (aberta: a equipe toca
 * em "Retomar" quando voltar). Devolve as pausas como estão quando não há o que fazer.
 */
export function comPausaAutomatica(e: Tempos, agora: number, fimExpediente: string = FIM_DO_EXPEDIENTE): Pausa[] {
  if (!execucaoAberta(e) || pausaAberta(e.pausas)) return e.pausas
  const ultima = e.pausas[e.pausas.length - 1]
  const inicioDoTrecho = ultima?.ate ? ms(ultima.ate) : ms(e.iniciadaEm)
  const limite = limiteDoTrecho(inicioDoTrecho, fimExpediente)
  if (agora <= limite) return e.pausas
  return [...e.pausas, { de: new Date(limite).toISOString(), motivo: MOTIVO_FIM_DO_EXPEDIENTE }]
}

export function pausar(pausas: Pausa[], agora: number): Pausa[] {
  if (pausaAberta(pausas)) return pausas
  return [...pausas, { de: new Date(agora).toISOString() }]
}

export function retomar(pausas: Pausa[], agora: number): Pausa[] {
  const aberta = pausaAberta(pausas)
  if (!aberta) return pausas
  // a pausa não termina antes de começar (relógio do aparelho acertado no meio)
  const ate = new Date(Math.max(agora, ms(aberta.de))).toISOString()
  return [...pausas.slice(0, -1), { ...aberta, ate }]
}

/** "01:23:45": o cronômetro. */
export function relogio(msTotal: number): string {
  const s = Math.max(0, Math.floor(msTotal / 1000))
  const dois = (n: number) => String(n).padStart(2, '0')
  return `${dois(Math.floor(s / 3600))}:${dois(Math.floor((s % 3600) / 60))}:${dois(s % 60)}`
}

/** "1 h 23 min", "45 min", "menos de 1 min": o tempo por extenso. */
export function duracaoPorExtenso(msTotal: number): string {
  const min = Math.floor(Math.max(0, msTotal) / 60_000)
  if (min < 1) return 'menos de 1 min'
  const h = Math.floor(min / 60)
  const m = min % 60
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`
}

/** A execução do servidor (aberta em outro aparelho) como o registro local, para continuar daqui. */
export function doServidor(
  d: ExecucaoDto,
  rotulo: string,
  cadastradorNome: string,
): OutExecucao {
  return {
    id: d.id,
    obraId: d.obra_id,
    equipeId: d.equipe_id,
    equipeNome: d.equipe_nome ?? '',
    equipamentoId: d.equipamento_id,
    origem: d.origem,
    demandaItemId: d.demanda_item_id,
    programacaoItemId: d.programacao_item_id,
    servicoId: d.item_orcamentario_id,
    servicoNome: d.servico_nome,
    rotulo,
    trechoId: d.trecho_id,
    posicaoInicioM: d.posicao_inicio_m,
    localTexto: d.local_texto,
    lat: d.lat,
    lng: d.lng,
    iniciadaEm: d.iniciada_em,
    pausas: d.pausas ?? [],
    finalizadaEm: d.finalizada_em,
    canceladaEm: d.cancelada_em,
    atualizadaEm: d.atualizada_em,
    capturedAt: d.iniciada_em,
    cadastradorNome,
    syncStatus: 'SYNCED',
  }
}

/** O título de uma execução que só veio do servidor (o aparelho não tem a tarefa na lista). */
export function rotuloDoServidor(d: Pick<ExecucaoDto, 'origem' | 'servico_nome'>): string {
  if (d.servico_nome) return d.servico_nome
  return d.origem === 'demanda' ? 'Demanda' : d.origem === 'programacao' ? 'Trecho programado' : 'Produção sem tarefa'
}

/**
 * As tarefas em andamento que o app mostra: as deste aparelho mais as abertas no servidor que ele não tem (iniciadas
 * em outro aparelho). A local vale sobre a do servidor, a não ser que a do servidor seja mais nova e a local já
 * tenha sido enviada.
 */
export function execucoesAbertas(
  locais: OutExecucao[],
  servidor: ExecucaoDto[],
  cadastradorNome = '',
): OutExecucao[] {
  const porId = new Map(locais.map((l) => [l.id, l]))
  const saida = locais.filter(execucaoAberta)
  for (const d of servidor) {
    const local = porId.get(d.id)
    if (!local) {
      saida.push(doServidor(d, rotuloDoServidor(d), cadastradorNome))
      continue
    }
    if (local.syncStatus === 'SYNCED' && ms(d.atualizada_em) > ms(local.atualizadaEm)) {
      const i = saida.findIndex((x) => x.id === d.id)
      const nova = doServidor(d, local.rotulo, local.cadastradorNome)
      if (i >= 0) saida[i] = nova
      else if (execucaoAberta(nova)) saida.push(nova)
    }
  }
  return saida.sort((a, b) => ms(a.iniciadaEm) - ms(b.iniciadaEm))
}

/** A chave da tarefa a que a execução pertence: uma tarefa só tem uma execução aberta. */
export interface TarefaRef {
  origem: OutExecucao['origem']
  /** o item da demanda, o trecho programado, ou o id da própria execução (sem tarefa) */
  id: string
  equipeId?: string | null
}

export function daTarefa(e: OutExecucao, t: TarefaRef): boolean {
  if (t.origem === 'demanda') return e.demandaItemId === t.id
  if (t.origem === 'programacao')
    return e.programacaoItemId === t.id && (!t.equipeId || e.equipeId === t.equipeId)
  return e.id === t.id
}

/** O endereço da tela da tarefa a que a execução pertence. */
export function telaDaExecucao(e: Pick<OutExecucao, 'origem' | 'demandaItemId' | 'programacaoItemId' | 'id'>): string {
  if (e.origem === 'demanda' && e.demandaItemId) return `/demandas/${e.demandaItemId}`
  if (e.origem === 'programacao' && e.programacaoItemId) return `/programacao/${e.programacaoItemId}`
  return `/execucao/${e.id}`
}
