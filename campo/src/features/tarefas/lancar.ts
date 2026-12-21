import { db } from '@/core/db/dexie'
import { sessionStore } from '@/core/auth/SessionStore'
import type { CatCatalogo, CatObra, OutProducao } from '@/core/db/entities'
import { triggerForegroundSync } from '@/core/sync/foregroundSync'
import { ligarProducoesAoItem } from '@/features/demandas/demandaRepo'
import { paraEntidade, type QuemLanca } from '@/features/producao/producaoRepo'
import type { ApontamentoDraft } from '@/features/producao/producaoStore'
import {
  encarregadoDaEquipe,
  equipamentosDaEquipe,
  equipeQueLanca,
  paraProducao,
  tipoDaEquipe,
} from '@/lib/equipes'
import { equipamentosDaObra, rotuloDoEquipamento } from '@/lib/frentes'
import type { EquipamentoDto, FrenteDto } from '@/types/dtos'
import { lancamentoRepetido } from './regras'

/**
 * O lançamento de produção feito pela tela da tarefa (obra montada pelo organograma): salvou, está lançado. Vai direto
 * para a fila de envio (`out_producao`), sem o rascunho de sessão nem "finalizar", e já fica ligado à tarefa.
 */

/** Quem lança na tarefa: tudo vem da equipe (o tipo dela é a frente; o encarregado é o dela). */
export interface EquipeDaTarefa {
  quem: Omit<QuemLanca, 'dt' | 'equipamentoId' | 'equipamentoApelido'>
  /** o tipo da equipe (a frente de serviço): os serviços que ela lança e o desenho do formulário */
  frente: FrenteDto | null
  /**
   * os equipamentos entre os quais a folha escolhe quando o tipo lança por equipamento (a roçada mecanizada escolhe o
   * trator): os da equipe; a equipe sem nenhum cadastrado escolhe entre os da obra
   */
  equipamentos: EquipamentoDto[]
}

/**
 * A equipe da tarefa como o lançamento precisa. Na tarefa de um grupo (equipes em grupo), a equipe do aparelho que faz
 * parte dele. Devolve null quando a equipe não está no catálogo do aparelho (a tarefa é de outra equipe, ou o catálogo
 * ainda não chegou).
 */
export function equipeDaTarefa(
  obra: Pick<CatObra, 'id' | 'codigo'>,
  catalogo: CatCatalogo | null | undefined,
  equipeDoItem: string | null,
  frenteDaTarefa?: string | null,
): EquipeDaTarefa | null {
  const equipeId = equipeQueLanca(catalogo, equipeDoItem)
  const equipe = equipeId
    ? paraProducao(catalogo, catalogo?.equipes ?? []).find((e) => e.id === equipeId)
    : null
  if (!equipe) return null
  const frente =
    (frenteDaTarefa ? (catalogo?.frentes ?? []).find((f) => f.id === frenteDaTarefa) : null) ??
    tipoDaEquipe(catalogo, equipe.id)
  const enc = encarregadoDaEquipe(catalogo, equipe.id)
  return {
    quem: {
      obraId: obra.id,
      obraCodigo: obra.codigo,
      frenteId: frente?.id ?? null,
      frenteNome: frente?.nome ?? null,
      equipeId: equipe.id,
      equipeNome: equipe.nome,
      encarregadoId: enc?.id ?? null,
      encarregadoNome: enc?.nome ?? null,
    },
    frente,
    equipamentos: frente?.executor === 'equipamento' ? equipamentosPara(catalogo, equipe.id) : [],
  }
}

function equipamentosPara(catalogo: CatCatalogo | null | undefined, equipeId: string): EquipamentoDto[] {
  const daObra = equipamentosDaObra(catalogo)
  const daEquipe = new Set(equipamentosDaEquipe(catalogo, equipeId).map((e) => e.id))
  return daEquipe.size ? daObra.filter((e) => daEquipe.has(e.id)) : daObra
}

/** Quem lança, com o dia e o equipamento escolhidos na folha. */
export function quemLanca(
  equipe: EquipeDaTarefa,
  dt: string,
  equipamento: EquipamentoDto | null,
): QuemLanca {
  return {
    ...equipe.quem,
    dt,
    equipamentoId: equipamento?.id ?? null,
    equipamentoApelido: equipamento ? rotuloDoEquipamento(equipamento) : null,
  }
}

/** O que impede de gravar por cima de um lançamento que já está (ou está indo) no servidor. */
export function motivoParaNaoRegravar(atual: Pick<OutProducao, 'syncStatus'> | undefined): string | null {
  if (!atual) return null
  if (atual.syncStatus === 'SYNCED') return 'Este lançamento já foi enviado. A correção é feita no escritório.'
  if (atual.syncStatus === 'SYNCING') return 'Este lançamento está sendo enviado. Tente de novo em instantes.'
  return null
}

/**
 * Grava os lançamentos na fila (um, ou um por lado). O lançamento reaberto (mesmo id) é atualizado; o que já foi
 * enviado não é regravado no aparelho. `ligacao`: o trecho programado em que a equipe está lançando.
 */
export async function gravarLancamentos(
  quem: QuemLanca,
  drafts: ApontamentoDraft[],
  ligacao?: Partial<Pick<OutProducao, 'programacaoItemId' | 'execucaoId'>>,
): Promise<string[]> {
  const user = sessionStore.current()
  if (!user) throw new Error('Sem sessão de usuário')
  if (!quem.obraId) throw new Error('Lançamento sem obra')
  const capturedAt = new Date().toISOString()
  const novas = drafts.map((d) => paraEntidade(d, quem, user.userNome, capturedAt))
  const atuais = await db.out_producao.bulkGet(novas.map((e) => e.id))
  const gravar = novas.map((e, i) => {
    const motivo = motivoParaNaoRegravar(atuais[i])
    if (motivo) throw new Error(motivo)
    return { ...e, ...ligacao, ...(atuais[i] ? { capturedAt: atuais[i]!.capturedAt } : {}) }
  })
  await db.out_producao.bulkPut(gravar)
  return gravar.map((e) => e.id)
}

/**
 * "Salvar produção" na tarefa de um item de demanda: grava os lançamentos, liga cada um ao item (o registro vai depois
 * da produção) e pede o envio. Funciona sem internet: tudo espera a rede na fila.
 */
export async function lancarNaDemanda(
  quem: QuemLanca,
  itemId: string,
  drafts: ApontamentoDraft[],
): Promise<string[]> {
  const ids = await gravarLancamentos(quem, drafts)
  await ligarProducoesAoItem(quem.obraId!, itemId, ids)
  void triggerForegroundSync('post-save-producao', { ignoreCooldown: true })
  return ids
}

/**
 * Exclui um lançamento da tarefa que ainda não foi enviado: sai da fila junto com o registro que o ligava ao item
 * (senão o servidor recusaria a ligação com um lançamento que nunca chegou).
 */
export async function excluirLancamentoDaDemanda(itemId: string, producaoId: string): Promise<void> {
  await db.transaction('rw', db.out_producao, db.out_demanda, async () => {
    const atual = await db.out_producao.get(producaoId)
    const motivo = motivoParaNaoRegravar(atual)
    if (motivo) throw new Error(motivo)
    await db.out_demanda
      .where('itemId')
      .equals(itemId)
      .filter((r) => r.producaoAppUuid === producaoId && r.syncStatus !== 'SYNCED')
      .delete()
    await db.out_producao.delete(producaoId)
  })
}

// ─── o trecho programado ──────────────────────────────────────────────────────

/**
 * "Salvar produção" na tarefa de um trecho programado: grava os lançamentos já ligados ao trecho (o avanço dele conta
 * cada um uma vez) e pede o envio. Funciona sem internet.
 */
export async function lancarNoTrecho(
  quem: QuemLanca,
  itemId: string,
  drafts: ApontamentoDraft[],
): Promise<string[]> {
  const ids = await gravarLancamentos(quem, drafts, { programacaoItemId: itemId })
  void triggerForegroundSync('post-save-producao', { ignoreCooldown: true })
  return ids
}

/** Exclui um lançamento do trecho que ainda não foi enviado. */
export async function excluirLancamentoDoTrecho(producaoId: string): Promise<void> {
  const atual = await db.out_producao.get(producaoId)
  const motivo = motivoParaNaoRegravar(atual)
  if (motivo) throw new Error(motivo)
  await db.out_producao.delete(producaoId)
}

// ─── o lançamento repetido ────────────────────────────────────────────────────

/**
 * O lançamento do aparelho que estes repetem (o mesmo dia, serviço, equipe, equipamento, local, lado e trecho), para a
 * folha perguntar antes de gravar de novo. O lançamento reaberto para corrigir não se compara com ele mesmo.
 */
export async function procurarRepetido(quem: QuemLanca, drafts: ApontamentoDraft[]): Promise<OutProducao | null> {
  if (!quem.obraId) return null
  const doDia = await db.out_producao.where('[obraId+dt]').equals([quem.obraId, quem.dt]).toArray()
  if (!doDia.length) return null
  const agora = new Date().toISOString()
  const ids = new Set(drafts.map((d) => d.id))
  const outros = doDia.filter((p) => !ids.has(p.id))
  for (const d of drafts) {
    if (d.qtd == null) continue
    const repetido = lancamentoRepetido(paraEntidade(d, quem, '', agora), outros)
    if (repetido) return repetido
  }
  return null
}

// ─── a produção sem tarefa ────────────────────────────────────────────────────

/**
 * "Salvar e enviar" na produção sem tarefa (o serviço feito que não veio de uma demanda nem da programação): grava os
 * lançamentos na fila e pede o envio. Não há sessão nem "finalizar".
 */
export async function lancarSemTarefa(quem: QuemLanca, drafts: ApontamentoDraft[]): Promise<string[]> {
  const ids = await gravarLancamentos(quem, drafts)
  void triggerForegroundSync('post-save-producao', { ignoreCooldown: true })
  return ids
}

/** "Salvar produção" na tarefa em andamento iniciada sem demanda nem programação: o lançamento fica ligado a ela. */
export async function lancarNaExecucao(
  quem: QuemLanca,
  execucaoId: string,
  drafts: ApontamentoDraft[],
): Promise<string[]> {
  const ids = await gravarLancamentos(quem, drafts, { execucaoId })
  void triggerForegroundSync('post-save-producao', { ignoreCooldown: true })
  return ids
}

/**
 * Exclui um lançamento sem tarefa que ainda não foi enviado. As fotos dele que também não subiram passam para outro
 * lançamento do mesmo grupo (`herdeiro`); sem herdeiro, saem junto (a foto de um lançamento que não existe não sobe).
 */
export async function excluirLancamentoSemTarefa(producaoId: string, herdeiro: string | null): Promise<void> {
  await db.transaction('rw', db.out_producao, db.out_foto, async () => {
    const atual = await db.out_producao.get(producaoId)
    const motivo = motivoParaNaoRegravar(atual)
    if (motivo) throw new Error(motivo)
    const fotos = db.out_foto.where('producaoId').equals(producaoId)
    if (herdeiro) await fotos.modify({ producaoId: herdeiro })
    else await fotos.filter((f) => f.syncStatus !== 'SYNCED').delete()
    await db.out_producao.delete(producaoId)
  })
}
