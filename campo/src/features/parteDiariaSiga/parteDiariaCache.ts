import { db } from '@/core/db/dexie'
import { gravarCache, lerCache } from '@/features/carreteiroSiga/carreteiroCache'

/**
 * Cache das listas do SIGA que a Parte Diária usa. Fica na mesma tabela do Carreteiro (`cache_siga`), com a chave
 * começando por `pd:`: a última resposta de cada consulta fica no aparelho, para o operador lançar sem sinal. Tudo é
 * conferido de novo pelo servidor no envio.
 *
 * Chaves (`obra` é a do InfraWork; `dia` é YYYY-MM-DD; `mês` é YYYY-MM):
 *  - `pd:modo:<obra>`                          modo do módulo na obra, como a última leitura disse
 *  - `pd:mves:<obra>:<mês>`                    equipamentos do mês
 *  - `pd:contexto:<obra>:<equipamento>:<dia>`  contexto do equipamento no dia (contrato, dia, horímetro, bloqueios)
 *  - `pd:obras:<obra>`                         obras do SIGA do projeto ligado (`…:m<equipamento>` na do administrador)
 *  - `pd:servicos:<obra>:<equipamento>:<obraSiga>`  serviços do equipamento na obra do SIGA
 *  - `pd:equipes:<obra>:<obraSiga>`            equipes do projeto da obra do SIGA
 *  - `pd:pacote:servicos:<obra>`               serviços fatorados do pacote (monta a lista de qualquer par sem sinal)
 *  - `pd:pacote:resumo:<obra>`                 resumo do dia por equipamento (horímetro inicial e situação)
 *  - `pd:precarga:<obra>`                      quando e como terminou a última pré-carga
 */
export { gravarCache, lerCache }
export { quandoGuardado, type Guardado } from '@/features/carreteiroSiga/carreteiroCache'

export const chaveModo = (obraId: string): string => `pd:modo:${obraId}`
export const chaveMves = (obraId: string, dt: string): string =>
  `pd:mves:${obraId}:${dt.slice(0, 7)}`
export const prefixoContextos = (obraId: string): string => `pd:contexto:${obraId}:`
export const chaveContexto = (obraId: string, mveId: number, dt: string): string =>
  `${prefixoContextos(obraId)}${mveId}:${dt}`
export const chaveObras = (obraId: string, mveId?: number | null): string =>
  mveId != null ? `pd:obras:${obraId}:m${mveId}` : `pd:obras:${obraId}`
export const chaveServicos = (obraId: string, mveId: number, obraSigaId: number): string =>
  `pd:servicos:${obraId}:${mveId}:${obraSigaId}`
export const chaveEquipes = (obraId: string, obraSigaId: number): string =>
  `pd:equipes:${obraId}:${obraSigaId}`
export const chavePacoteServicos = (obraId: string): string => `pd:pacote:servicos:${obraId}`
export const chavePacoteResumo = (obraId: string): string => `pd:pacote:resumo:${obraId}`
export const chavePreCarga = (obraId: string): string => `pd:precarga:${obraId}`

/**
 * Tira os contextos de dias que o app não lança mais (a chave leva o dia, então eles se acumulariam). `manter` são
 * os dias que ainda valem: hoje e ontem.
 */
export async function limparContextosAntigos(obraId: string, manter: string[]): Promise<void> {
  try {
    await db.cache_siga
      .where('key')
      .startsWith(prefixoContextos(obraId))
      .filter((r) => !manter.some((dia) => r.key.endsWith(`:${dia}`)))
      .delete()
  } catch (e) {
    console.warn('[parteDiariaCache] falha ao limpar', e)
  }
}
