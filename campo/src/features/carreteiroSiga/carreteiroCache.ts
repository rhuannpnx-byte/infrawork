import { db } from '@/core/db/dexie'

/**
 * Cache das listas do SIGA que o Carreteiro usa (tabela `cache_siga`): a última resposta de cada consulta fica no
 * aparelho, para o operador lançar sem sinal. Tudo é conferido de novo pelo servidor no envio.
 *
 * Chaves:
 *  - `catalogo:<obra>`                    obras do SIGA, locais de carga, destinos e o modo do módulo
 *  - `caminhoes:<obra>:<obraSiga>:<dia>`  chefe da obra do SIGA no dia e os caminhões dele
 *  - `servicos:<caminhão>:<dia>`          serviços do caminhão por contrato
 * (`obra` é a do InfraWork; `dia` é YYYY-MM-DD.)
 */
export const chaveCatalogo = (obraId: string): string => `catalogo:${obraId}`
export const prefixoCaminhoes = (obraId: string, obraSigaId: number): string =>
  `caminhoes:${obraId}:${obraSigaId}:`
export const chaveCaminhoes = (obraId: string, obraSigaId: number, dt: string): string =>
  `${prefixoCaminhoes(obraId, obraSigaId)}${dt}`
export const prefixoServicos = (mveId: number): string => `servicos:${mveId}:`
export const chaveServicos = (mveId: number, dt: string): string => `${prefixoServicos(mveId)}${dt}`

export interface Guardado<T> {
  key: string
  value: T
  fetchedAt: number
}

export async function lerCache<T>(key: string): Promise<Guardado<T> | null> {
  try {
    const row = await db.cache_siga.get(key)
    return row ? { key: row.key, value: row.value as T, fetchedAt: row.fetchedAt } : null
  } catch {
    return null
  }
}

/**
 * O guardado mais recente entre as chaves de um prefixo. Serve quando falta a lista do dia e não há rede: a de
 * ontem, da mesma obra ou do mesmo caminhão, ainda permite lançar (a tela diz de quando ela é).
 */
export async function lerCacheMaisRecente<T>(prefixo: string): Promise<Guardado<T> | null> {
  try {
    const rows = await db.cache_siga.where('key').startsWith(prefixo).toArray()
    const row = rows.sort((a, b) => b.fetchedAt - a.fetchedAt)[0]
    return row ? { key: row.key, value: row.value as T, fetchedAt: row.fetchedAt } : null
  } catch {
    return null
  }
}

export async function gravarCache(key: string, value: unknown): Promise<void> {
  try {
    await db.cache_siga.put({ key, value, fetchedAt: Date.now() })
  } catch (e) {
    console.warn('[carreteiroCache] falha ao gravar', key, e)
  }
}

/**
 * Tira as listas por dia (caminhões e serviços) guardadas há mais de `dias`: a chave leva o dia, então elas se
 * acumulariam. O catálogo da obra fica (é uma chave só, regravada).
 */
export async function limparCacheAntigo(dias = 15): Promise<void> {
  const limite = Date.now() - dias * 86_400_000
  try {
    await db.cache_siga
      .filter(
        (r) =>
          r.fetchedAt < limite && (r.key.startsWith('caminhoes:') || r.key.startsWith('servicos:')),
      )
      .delete()
  } catch (e) {
    console.warn('[carreteiroCache] falha ao limpar', e)
  }
}

/** "12/03 às 07:40": de quando é um dado guardado. */
export function quandoGuardado(fetchedAt: number): string {
  const d = new Date(fetchedAt)
  const dia = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${dia} às ${hora}`
}
