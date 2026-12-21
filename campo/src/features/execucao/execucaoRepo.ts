import { v7 as uuidv7 } from 'uuid'
import { db } from '@/core/db/dexie'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutExecucao } from '@/core/db/entities'
import { triggerForegroundSync } from '@/core/sync/foregroundSync'
import {
  FIM_DO_EXPEDIENTE,
  comPausaAutomatica,
  daTarefa,
  doServidor,
  execucaoAberta,
  pausar,
  retomar,
  rotuloDoServidor,
  type TarefaRef,
} from './regras'

/**
 * A tarefa em andamento no aparelho: iniciar, pausar, retomar, finalizar e cancelar. Tudo grava em `out_execucao` (o
 * estado da tarefa, que é também a fila do envio) e pede o envio; funciona sem internet.
 */

export interface InicioDaTarefa {
  obraId: string
  equipeId: string
  equipeNome: string
  equipamentoId?: string | null
  origem: OutExecucao['origem']
  demandaItemId?: string | null
  programacaoItemId?: string | null
  servicoId?: string | null
  servicoNome?: string | null
  rotulo: string
  trechoId?: string | null
  posicaoInicioM?: number | null
  localTexto?: string | null
  lat?: number | null
  lng?: number | null
}

const enviar = () => void triggerForegroundSync('post-save-execucao', { ignoreCooldown: true })

/** A execução aberta da tarefa neste aparelho, ou a que o servidor tem aberta (iniciada em outro aparelho). */
export async function execucaoDaTarefa(obraId: string, tarefa: TarefaRef): Promise<OutExecucao | null> {
  const locais = await db.out_execucao.where('obraId').equals(obraId).toArray()
  const local = locais.find((e) => execucaoAberta(e) && daTarefa(e, tarefa))
  if (local) return local
  const cat = await db.cat_execucao.get(obraId)
  const jaTem = new Set(locais.map((l) => l.id))
  const user = sessionStore.current()
  for (const d of cat?.abertas ?? []) {
    if (jaTem.has(d.id)) continue
    const e = doServidor(d, rotuloDoServidor(d), user?.userNome ?? '')
    if (daTarefa(e, tarefa)) return e
  }
  return null
}

/** Inicia a tarefa (ou devolve a que já está aberta: uma tarefa só tem uma execução em andamento). */
export async function iniciarExecucao(inicio: InicioDaTarefa, agora: number = Date.now()): Promise<OutExecucao> {
  const user = sessionStore.current()
  if (!user) throw new Error('Sem sessão de usuário')
  if (inicio.origem !== 'avulsa') {
    const aberta = await execucaoDaTarefa(inicio.obraId, {
      origem: inicio.origem,
      id: (inicio.demandaItemId ?? inicio.programacaoItemId)!,
      equipeId: inicio.equipeId,
    })
    if (aberta) return aberta
  }
  const quando = new Date(agora).toISOString()
  const e: OutExecucao = {
    id: uuidv7(),
    obraId: inicio.obraId,
    equipeId: inicio.equipeId,
    equipeNome: inicio.equipeNome,
    equipamentoId: inicio.equipamentoId ?? null,
    origem: inicio.origem,
    demandaItemId: inicio.demandaItemId ?? null,
    programacaoItemId: inicio.programacaoItemId ?? null,
    servicoId: inicio.servicoId ?? null,
    servicoNome: inicio.servicoNome ?? null,
    rotulo: inicio.rotulo,
    trechoId: inicio.trechoId ?? null,
    posicaoInicioM: inicio.trechoId ? (inicio.posicaoInicioM ?? null) : null,
    localTexto: inicio.localTexto ?? null,
    lat: inicio.lat ?? null,
    lng: inicio.lng ?? null,
    iniciadaEm: quando,
    pausas: [],
    finalizadaEm: null,
    canceladaEm: null,
    atualizadaEm: quando,
    capturedAt: quando,
    cadastradorNome: user.userNome,
    syncStatus: 'PENDING',
  }
  await db.out_execucao.add(e)
  enviar()
  return e
}

/** Aplica uma mudança à execução (a do servidor que o aparelho ainda não tem é trazida para cá primeiro). */
async function mudar(
  execucao: OutExecucao,
  mudanca: (e: OutExecucao, agora: number, fimExpediente: string) => Partial<OutExecucao> | null,
  agora: number,
): Promise<OutExecucao> {
  const atual = (await db.out_execucao.get(execucao.id)) ?? execucao
  const cat = await db.cat_execucao.get(atual.obraId)
  const fimExpediente = cat?.fimExpediente ?? FIM_DO_EXPEDIENTE
  // a pausa automática do fim do expediente entra antes de qualquer mudança (o tempo da noite não conta)
  const base = { ...atual, pausas: comPausaAutomatica(atual, agora, fimExpediente) }
  const parte = mudanca(base, agora, fimExpediente)
  if (!parte && base.pausas === atual.pausas) return atual
  const nova: OutExecucao = {
    ...base,
    ...(parte ?? {}),
    atualizadaEm: new Date(Math.max(agora, new Date(atual.atualizadaEm).getTime() + 1)).toISOString(),
    syncStatus: 'PENDING',
    failureReason: null,
  }
  await db.out_execucao.put(nova)
  enviar()
  return nova
}

export const pausarExecucao = (e: OutExecucao, agora: number = Date.now()): Promise<OutExecucao> =>
  mudar(e, (x, t) => (execucaoAberta(x) ? { pausas: pausar(x.pausas, t) } : null), agora)

export const retomarExecucao = (e: OutExecucao, agora: number = Date.now()): Promise<OutExecucao> =>
  mudar(e, (x, t) => (execucaoAberta(x) ? { pausas: retomar(x.pausas, t) } : null), agora)

/** Finaliza: fecha a pausa que estiver aberta e marca a hora do fim. */
export const finalizarExecucao = (e: OutExecucao, agora: number = Date.now()): Promise<OutExecucao> =>
  mudar(
    e,
    (x, t) =>
      execucaoAberta(x) ? { pausas: retomar(x.pausas, t), finalizadaEm: new Date(t).toISOString() } : null,
    agora,
  )

/** Cancela a tarefa iniciada por engano (não entra no tempo de execução). */
export const cancelarExecucao = (e: OutExecucao, agora: number = Date.now()): Promise<OutExecucao> =>
  mudar(e, (x, t) => (execucaoAberta(x) ? { canceladaEm: new Date(t).toISOString() } : null), agora)

/** O serviço e o equipamento da tarefa ficam conhecidos no primeiro lançamento (a demanda sem serviço definido). */
export async function completarExecucao(
  id: string,
  dados: Pick<Partial<OutExecucao>, 'servicoId' | 'servicoNome' | 'equipamentoId'>,
): Promise<void> {
  const atual = await db.out_execucao.get(id)
  if (!atual) return
  const falta =
    (!atual.servicoId && dados.servicoId) || (!atual.equipamentoId && dados.equipamentoId)
  if (!falta) return
  await db.out_execucao.put({
    ...atual,
    servicoId: atual.servicoId ?? dados.servicoId ?? null,
    servicoNome: atual.servicoNome ?? dados.servicoNome ?? null,
    equipamentoId: atual.equipamentoId ?? dados.equipamentoId ?? null,
    syncStatus: 'PENDING',
  })
}

/** Finaliza a execução aberta da tarefa, se houver (o "Concluir" da tarefa a encerra junto). */
export async function finalizarDaTarefa(obraId: string, tarefa: TarefaRef, agora: number = Date.now()): Promise<void> {
  const e = await execucaoDaTarefa(obraId, tarefa)
  if (e) await finalizarExecucao(e, agora)
}
