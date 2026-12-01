import { db } from '@/core/db/dexie'
import { catalogEndpoints } from '@/core/api/endpoints'
import type { CatEixo } from '@/core/db/entities'
import { locaisComEixo, precisaDosEixos } from '@/lib/frentes'
import type { CatalogoDto } from '@/types/dtos'

/**
 * Os eixos dos locais no aparelho (`cat_eixo`), para o km pela posição do celular sem internet.
 *
 * O catálogo da obra traz só a versão do eixo de cada local (`locais[].eixo_versao`, que muda com o traçado e com os
 * marcos de km). Quando alguma versão guardada não bate (ou falta), o app busca todos os eixos da obra
 * (`campo_eixos`) e troca os guardados numa transação. Sem prazo, como os pacotes do SIGA: o eixo fica até uma
 * versão nova chegar, até o local perder o traçado ou até a obra sair do aparelho. Obra que não usa o km pela posição
 * (`precisaDosEixos`) não baixa nada.
 */

export interface PlanoDosEixos {
  /** alguma versão mudou ou falta: buscar `campo_eixos` */
  baixar: boolean
  /** locais cujo eixo guardado não serve mais (o local perdeu o traçado, ou a obra deixou de usar) */
  apagar: string[]
}

export function planoDosEixos(
  catalogo: CatalogoDto,
  guardados: Pick<CatEixo, 'trechoId' | 'versao'>[],
): PlanoDosEixos {
  if (!precisaDosEixos(catalogo)) return { baixar: false, apagar: guardados.map((g) => g.trechoId) }
  const locais = locaisComEixo(catalogo)
  const versao = new Map(guardados.map((g) => [g.trechoId, g.versao]))
  const ids = new Set(locais.map((l) => l.id))
  return {
    baixar: locais.some((l) => versao.get(l.id) !== l.eixo_versao),
    apagar: guardados.filter((g) => !ids.has(g.trechoId)).map((g) => g.trechoId),
  }
}

/** Deixa os eixos da obra em dia com o catálogo. Devolve true quando baixou eixos novos. */
export async function sincronizarEixos(obraId: string, catalogo: CatalogoDto): Promise<boolean> {
  const guardados = await db.cat_eixo.where('obraId').equals(obraId).toArray()
  const plano = planoDosEixos(catalogo, guardados)
  if (plano.apagar.length)
    await db.cat_eixo.bulkDelete(plano.apagar.map((t) => [obraId, t] as [string, string]))
  if (!plano.baixar) return false
  const eixos = await catalogEndpoints.eixos(obraId)
  const ids = new Set(locaisComEixo(catalogo).map((l) => l.id))
  const agora = Date.now()
  const linhas: CatEixo[] = eixos
    .filter((e) => ids.has(e.trecho_id) && Array.isArray(e.pontos) && e.pontos.length >= 2)
    .map((e) => ({ ...e, obraId, trechoId: e.trecho_id, fetchedAt: agora }))
  await db.transaction('rw', db.cat_eixo, async () => {
    await db.cat_eixo.where('obraId').equals(obraId).delete()
    await db.cat_eixo.bulkPut(linhas)
  })
  return true
}

/** Tira os eixos das obras que saíram do aparelho. */
export async function apagarEixosDasObras(obraIds: string[]): Promise<void> {
  if (obraIds.length) await db.cat_eixo.where('obraId').anyOf(obraIds).delete()
}
