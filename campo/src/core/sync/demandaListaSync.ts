import { db } from '@/core/db/dexie'
import { catalogEndpoints, syncEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { CatDemandas } from '@/core/db/entities'
import { limparEnviadosDasTarefas, limparProducaoEnviada } from '@/features/tarefas/limpeza'
import type { DemandaItemDto } from '@/types/demandas'

/**
 * A lista de demandas de cada obra no aparelho (`cat_demandas`) e as fotos de evidência dos itens pendentes
 * (`cat_demanda_foto`), para abrir sem sinal.
 *
 * A lista vem de `campo_demandas` com a versão guardada: igual, o servidor responde só "sem mudança" e o aparelho só
 * anota a hora da conferência. É conferida ao entrar no app e ao escolher a obra (junto com o catálogo, em
 * `catalogSync`), no ciclo de envio (a obra atual, a cada poucos minutos, e logo depois de um atendimento aceito), com
 * a tela das demandas aberta e no "Atualizar agora". Sem prazo: fica até uma versão nova chegar ou a obra sair do
 * aparelho. Servidor sem as demandas (anterior à migração 0082): a obra fica marcada sem suporte (sem cartão e fora
 * da prontidão) e é conferida de novo na próxima vez.
 *
 * As fotos de evidência: só as dos itens pendentes, a obra atual primeiro e, em cada obra, pela ordem do prazo, até o
 * limite de espaço (`LIMITE_EVIDENCIAS`); a que sai da lista (o item foi atendido, cancelado ou excluído) é apagada.
 */

/** Espaço máximo das fotos de evidência guardadas no aparelho, somando todas as obras. */
export const LIMITE_EVIDENCIAS = 80 * 1024 * 1024
/** Foto maior que isto não é guardada (o bucket aceita até 15 MB). */
export const MAX_POR_FOTO = 15 * 1024 * 1024
/** Foto que falhou ao baixar espera isto antes de ser tentada de novo. */
const ESPERA_FALHA_MS = 10 * 60_000

const rodando = new Map<string, Promise<boolean>>()

/**
 * Confere a lista de demandas da obra e guarda a nova quando a versão muda. Devolve true quando mudou. Erro de rede
 * não apaga nada: a tela segue com o que está guardado. Depois, em segundo plano, as fotos de evidência.
 */
export function sincronizarDemandas(obraId: string): Promise<boolean> {
  const atual = rodando.get(obraId)
  if (atual) return atual
  const p = conferir(obraId).finally(() => rodando.delete(obraId))
  rodando.set(obraId, p)
  return p
}

async function conferir(obraId: string): Promise<boolean> {
  const guardada = await db.cat_demandas.get(obraId)
  const pedidoEm = Date.now()
  let r
  try {
    r = await catalogEndpoints.demandas(obraId, guardada?.semSuporte ? null : (guardada?.versao ?? null))
  } catch (e) {
    // a função não existe no servidor (anterior à 0082): a obra fica sem demandas, sem cobrar nada na prontidão
    if (e instanceof ApiError && (e.code === 'PGRST202' || e.status === 404)) {
      await db.cat_demandas.put({
        obraId,
        versao: null,
        tipos: [],
        itens: [],
        geradoEm: null,
        pedidoEm,
        fetchedAt: Date.now(),
        semSuporte: true,
      })
      return false
    }
    throw e
  }
  let mudou = false
  if (r.sem_mudanca && guardada && !guardada.semSuporte) {
    await db.cat_demandas.update(obraId, { fetchedAt: Date.now(), pedidoEm })
  } else {
    mudou = true
    await db.cat_demandas.put({
      obraId,
      versao: r.versao,
      tipos: r.tipos ?? [],
      itens: r.itens ?? [],
      geradoEm: r.gerado_em ?? null,
      pedidoEm,
      fetchedAt: Date.now(),
    })
  }
  await limparEnviadosAntigos(obraId)
  // obra montada pelo organograma: o que foi enviado das tarefas encerradas sai do aparelho
  await limparEnviadosDasTarefas(obraId).catch((e) => console.warn('[demandas] limpeza dos enviados:', e))
  await limparProducaoEnviada(obraId).catch((e) => console.warn('[demandas] limpeza da produção enviada:', e))
  // as fotos de evidência em segundo plano (a tela já tem a lista)
  void baixarEvidencias().catch((e) => console.warn('[demandas] fotos de evidência:', e))
  return mudou
}

let ultimaDaObraAtual = 0

/** A lista da obra atual, no ciclo de envio: no máximo a cada `seMaisAntigoQueMs` (0 = agora). */
export async function sincronizarDemandasDaObraAtual(seMaisAntigoQueMs: number): Promise<void> {
  const obraId = sessionStore.current()?.obraAtualId
  if (!obraId) return
  if (seMaisAntigoQueMs > 0 && Date.now() - ultimaDaObraAtual < seMaisAntigoQueMs) return
  ultimaDaObraAtual = Date.now()
  await sincronizarDemandas(obraId)
}

/** Atendimentos enviados há mais de 14 dias saem da fila (o item já saiu da lista do servidor). */
async function limparEnviadosAntigos(obraId: string): Promise<void> {
  const limite = new Date(Date.now() - 14 * 86_400_000).toISOString()
  await db.out_demanda
    .where('obraId')
    .equals(obraId)
    .filter((r) => r.syncStatus === 'SYNCED' && r.capturedAt < limite)
    .delete()
}

/** Tira a lista e as fotos das obras que saíram do aparelho (a fila de atendimentos fica: nunca se apaga envio). */
export async function apagarDemandasDasObras(obraIds: string[]): Promise<void> {
  if (!obraIds.length) return
  await db.cat_demandas.where('obraId').anyOf(obraIds).delete()
  await db.cat_demanda_foto.where('obraId').anyOf(obraIds).delete()
}

// ─── fotos de evidência ───────────────────────────────────────────────────────

export interface EvidenciaDesejada {
  id: string
  obraId: string
  itemId: string
  storageKey: string
  mime: string
}

export interface PlanoDasEvidencias {
  /** guardadas que não servem mais (o item saiu da lista ou deixou de estar pendente) */
  apagar: string[]
  /** as que faltam, na ordem em que devem ser baixadas */
  baixar: EvidenciaDesejada[]
  /** espaço das guardadas que ficam */
  bytesQueFicam: number
  /** quantas o aparelho quer ter (as dos itens pendentes) */
  desejadas: number
}

const pendenteNoServidor = (i: DemandaItemDto) =>
  i.situacao === 'aberto' || i.situacao === 'em_atendimento'
const prazoDe = (i: DemandaItemDto) => (i.prazo_em ? new Date(i.prazo_em).getTime() : Infinity)

/**
 * O que guardar das fotos de evidência: as dos itens pendentes, a obra atual primeiro e, em cada obra, pela ordem do
 * prazo (o vencido primeiro). O limite de espaço é aplicado no download (o tamanho só se sabe ao baixar).
 */
export function planoDasEvidencias(
  listas: Pick<CatDemandas, 'obraId' | 'itens'>[],
  obraAtual: string | null,
  guardadas: { id: string; bytes: number }[],
): PlanoDasEvidencias {
  const ordem = [...listas].sort((a, b) =>
    a.obraId === obraAtual ? -1 : b.obraId === obraAtual ? 1 : 0,
  )
  const desejadas: EvidenciaDesejada[] = []
  for (const l of ordem) {
    const itens = l.itens.filter(pendenteNoServidor).sort((a, b) => prazoDe(a) - prazoDe(b))
    for (const i of itens)
      for (const e of i.evidencias ?? [])
        desejadas.push({
          id: e.id,
          obraId: l.obraId,
          itemId: i.id,
          storageKey: e.storage_key,
          mime: e.mime || 'image/jpeg',
        })
  }
  const ids = new Set(desejadas.map((d) => d.id))
  const tem = new Set(guardadas.map((g) => g.id))
  return {
    apagar: guardadas.filter((g) => !ids.has(g.id)).map((g) => g.id),
    baixar: desejadas.filter((d) => !tem.has(d.id)),
    bytesQueFicam: guardadas.filter((g) => ids.has(g.id)).reduce((s, g) => s + g.bytes, 0),
    desejadas: desejadas.length,
  }
}

const falhas = new Map<string, number>()
let baixando: Promise<void> | null = null

/** Deixa as fotos de evidência em dia com as listas guardadas (uma rodada por vez). */
export function baixarEvidencias(): Promise<void> {
  if (baixando) return baixando
  baixando = rodadaDeEvidencias().finally(() => {
    baixando = null
  })
  return baixando
}

async function rodadaDeEvidencias(): Promise<void> {
  const listas = (await db.cat_demandas.toArray()).filter((l) => !l.semSuporte)
  const guardadas: { id: string; bytes: number }[] = []
  // sem carregar os arquivos para a memória
  await db.cat_demanda_foto.each((f) => guardadas.push({ id: f.id, bytes: f.bytes }))
  const plano = planoDasEvidencias(listas, sessionStore.current()?.obraAtualId ?? null, guardadas)
  if (plano.apagar.length) await db.cat_demanda_foto.bulkDelete(plano.apagar)
  let total = plano.bytesQueFicam
  const agora = Date.now()
  for (const f of plano.baixar) {
    if (total >= LIMITE_EVIDENCIAS) break
    if (agora - (falhas.get(f.id) ?? 0) < ESPERA_FALHA_MS) continue
    try {
      const n = await guardarEvidencia(f, LIMITE_EVIDENCIAS - total)
      total += n
    } catch (e) {
      if (e instanceof ApiError && (e.isOffline || e.isUnauthorized)) return
      falhas.set(f.id, Date.now())
      console.warn('[demandas] foto de evidência', f.id, 'não baixou:', e)
    }
  }
}

/** Baixa e guarda uma foto de evidência; devolve o tamanho (0 = não coube). */
async function guardarEvidencia(f: EvidenciaDesejada, cabe: number): Promise<number> {
  const blob = await syncEndpoints.baixarFoto(f.storageKey)
  if (blob.size > MAX_POR_FOTO || blob.size > cabe) return 0
  await db.cat_demanda_foto.put({
    id: f.id,
    obraId: f.obraId,
    itemId: f.itemId,
    storageKey: f.storageKey,
    mime: blob.type || f.mime,
    bytes: blob.size,
    fileData: await blob.arrayBuffer(),
    fetchedAt: Date.now(),
  })
  return blob.size
}

/** "Baixar agora" na tela do item: a foto de evidência dele, fora do limite (o operador pediu). */
export async function baixarEvidenciaAgora(f: EvidenciaDesejada): Promise<void> {
  await guardarEvidencia(f, MAX_POR_FOTO)
  falhas.delete(f.id)
}
