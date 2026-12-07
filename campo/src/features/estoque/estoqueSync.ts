import { db } from '@/core/db/dexie'
import { catalogEndpoints } from '@/core/api/endpoints'

/**
 * Estoque da Visão estratégica: os tanques e depósitos e o consumo do período, guardados no aparelho. Erro de rede
 * não apaga nada (a tela mostra o que está guardado, com a data); recusa de acesso apaga o da obra.
 */

const emAndamento = new Map<string, Promise<void>>()

function recusaDeAcesso(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '')
  return /sem acesso/i.test(msg)
}

/** Busca os tanques e o consumo de `de` a `ate`. Uma busca por obra e período de cada vez. */
export async function refreshEstoque(obraId: string, de: string, ate: string): Promise<void> {
  const chave = `${obraId}|${de}|${ate}`
  const atual = emAndamento.get(chave)
  if (atual) return atual
  const p = (async () => {
    try {
      const [ativos, consumo] = await Promise.all([
        catalogEndpoints.estoque(obraId),
        catalogEndpoints.consumo(obraId, de, ate),
      ])
      await db.cat_estoque.put({ obraId, ativos, consumo, fetchedAt: Date.now() })
    } catch (e) {
      if (recusaDeAcesso(e)) await db.cat_estoque.delete(obraId)
      throw e
    }
  })().finally(() => emAndamento.delete(chave))
  emAndamento.set(chave, p)
  return p
}
