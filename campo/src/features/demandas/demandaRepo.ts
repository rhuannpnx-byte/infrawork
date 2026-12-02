import { db } from '@/core/db/dexie'
import { sessionStore } from '@/core/auth/SessionStore'
import { syncEndpoints } from '@/core/api/endpoints'
import type { OutDemanda } from '@/core/db/entities'
import { triggerForegroundSync } from '@/core/sync/foregroundSync'
import { uuidv7 } from '@/lib/uuidv7'
import type { DemandaItemDto, SituacaoAtendimento } from '@/types/demandas'
import { itemNoAparelho, nomeDoArquivo, oQueFazer, rotuloDoItem } from './regras'

/**
 * O que a tela das demandas grava: cada toque vira um registro novo na fila (`out_demanda`, idempotente pelo id) e
 * pede um ciclo de envio (que manda a produção e as fotos antes). Funciona sem internet: o registro espera a rede.
 */

/** O texto da observação tem o tamanho da coluna do banco. */
export const MAX_OBS = 2000

export interface NovoAtendimento {
  situacao: SituacaoAtendimento
  obs?: string | null
  /** atendido sem foto da correção (o motivo vai na observação) */
  semFoto?: boolean
  producaoAppUuid?: string | null
  /** quando foi atendido (o "atendido" repetido para ligar um lançamento mantém o horário do primeiro) */
  atendidoEm?: string | null
}

export async function registrarAtendimento(
  obraId: string,
  item: DemandaItemDto,
  n: NovoAtendimento,
): Promise<OutDemanda> {
  const user = sessionStore.current()
  if (!user) throw new Error('Sem sessão de usuário')
  const agora = new Date().toISOString()
  const obs = n.obs?.trim() ? n.obs.trim().slice(0, MAX_OBS) : null
  const reg: OutDemanda = {
    id: uuidv7(),
    obraId,
    itemId: item.id,
    situacao: n.situacao,
    atendidoEm: n.situacao === 'atendido' ? (n.atendidoEm ?? agora) : null,
    obs,
    semFoto: n.semFoto || undefined,
    producaoAppUuid: n.producaoAppUuid ?? null,
    rotulo: rotuloDoItem(item),
    resumo: oQueFazer(item),
    capturedAt: agora,
    cadastradorNome: user.userNome,
    syncStatus: 'PENDING',
    failureReason: null,
  }
  await db.out_demanda.add(reg)
  void triggerForegroundSync('post-save-demanda', { ignoreCooldown: true })
  return reg
}

/**
 * Liga ao item os lançamentos feitos pelo "Lançar a produção" dele: um registro por lançamento (o banco liga um por
 * registro), com a situação que o item tem no aparelho (em atendimento, ou atendido se já foi; nunca volta).
 */
export async function ligarProducoesAoItem(
  obraId: string,
  itemId: string,
  producaoIds: string[],
): Promise<number> {
  const user = sessionStore.current()
  if (!user || producaoIds.length === 0) return 0
  const lista = await db.cat_demandas.get(obraId)
  const item = lista?.itens.find((i) => i.id === itemId)
  if (!item) return 0
  const producoes = (await db.out_producao.bulkGet(producaoIds)).filter(
    (p): p is NonNullable<typeof p> => !!p && !p.excluir,
  )
  if (producoes.length === 0) return 0
  const registros = await db.out_demanda.where('itemId').equals(itemId).toArray()
  const fotos = await db.out_foto.where('demandaItemId').equals(itemId).toArray()
  const noAparelho = itemNoAparelho(item, registros, fotos, lista!.pedidoEm)
  const ja = new Set(registros.map((r) => r.producaoAppUuid).filter(Boolean))
  const atendido = noAparelho.situacao === 'atendido'
  const base = Date.now()
  const novos: OutDemanda[] = producoes
    .filter((p) => !ja.has(p.id))
    .map((p, i) => ({
      id: uuidv7(),
      obraId,
      itemId,
      situacao: atendido ? 'atendido' : 'em_atendimento',
      atendidoEm: atendido ? (noAparelho.atendidoEm ?? new Date(base).toISOString()) : null,
      obs: null,
      producaoAppUuid: p.id,
      rotulo: rotuloDoItem(item),
      resumo: oQueFazer(item),
      // um milissegundo entre eles: a fila manda na ordem em que foram gravados
      capturedAt: new Date(base + i).toISOString(),
      cadastradorNome: user.userNome,
      syncStatus: 'PENDING',
      failureReason: null,
    }))
  if (novos.length) {
    await db.out_demanda.bulkAdd(novos)
    void triggerForegroundSync('post-save-demanda', { ignoreCooldown: true })
  }
  return novos.length
}

/** O operador leu a recusa e desistiu desse envio: o registro sai da fila. */
export async function descartarRecusa(id: string): Promise<void> {
  const r = await db.out_demanda.get(id)
  if (r?.syncStatus === 'REJEITADA') await db.out_demanda.delete(id)
}

/** Manda de novo um envio recusado (o lançamento que faltava chegou, por exemplo). */
export async function tentarDeNovo(id: string): Promise<void> {
  await db.out_demanda.update(id, { syncStatus: 'PENDING', failureReason: null })
  void triggerForegroundSync('tentar-demanda', { ignoreCooldown: true })
}

/**
 * As fotos da correção do item como arquivos, para compartilhar: as do aparelho (guardadas uns dias depois de
 * enviadas) e, com rede, as que só estão no servidor (de outro aparelho, ou que o aparelho já apagou).
 */
export async function arquivosDaCorrecao(item: DemandaItemDto): Promise<File[]> {
  const locais = (await db.out_foto.where('demandaItemId').equals(item.id).sortBy('capturedAt'))
    .map((f) => ({
      id: f.id,
      blob: f.fileData
        ? new Blob([f.fileData], { type: f.mime || 'image/jpeg' })
        : (f.fileBlob ?? null),
    }))
  const blobs: Blob[] = locais.flatMap((l) => (l.blob ? [l.blob] : []))
  const noAparelho = new Set(locais.filter((l) => l.blob).map((l) => l.id))
  const faltam = item.correcoes.filter((c) => !c.app_uuid || !noAparelho.has(c.app_uuid))
  if (faltam.length && typeof navigator !== 'undefined' && navigator.onLine !== false) {
    for (const c of faltam) {
      try {
        blobs.push(await syncEndpoints.baixarFoto(c.storage_key))
      } catch (e) {
        console.warn('[demandas] foto da correção não baixou:', e)
      }
    }
  }
  return blobs.map(
    (b, i) =>
      new File([b], nomeDoArquivo(item, i, blobs.length), { type: b.type || 'image/jpeg' }),
  )
}
