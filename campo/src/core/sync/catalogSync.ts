import { db } from '@/core/db/dexie'
import { catalogEndpoints } from '@/core/api/endpoints'
import { sessionStore } from '@/core/auth/SessionStore'
import { apagarEixosDasObras, sincronizarEixos } from './eixoSync'
import { apagarDemandasDasObras, sincronizarDemandas } from './demandaListaSync'
import { apagarProgramacaoDasObras, sincronizarProgramacao } from './programacaoSync'
import { apagarJornadaDasObras, sincronizarJornada } from './jornadaSync'
import { apagarExecucoesDasObras, sincronizarExecucoes } from './execucaoSync'

/**
 * Catálogos do InfraWork Web: as obras liberadas ao usuário e, por obra, o snapshot de `campo_catalogo` (serviços
 * parametrizados, equipes, encarregados, locais, frota, origens/destinos, rotas). O snapshot só é regravado quando a
 * `versao` (hash do conteúdo) muda. Erro de rede não apaga nada: o app segue com o que tem guardado.
 * Depois do catálogo, os eixos dos locais (o km pela posição do celular, `eixoSync.ts`), a lista de demandas do
 * cliente da obra (`demandaListaSync.ts`) e a programação semanal (`programacaoSync.ts`): só quando a versão muda.
 */
let running: Promise<void> | null = null

export async function refreshObras(): Promise<void> {
  const obras = await catalogEndpoints.obras()
  await db.transaction(
    'rw',
    [
      db.cat_obra,
      db.cat_catalogo,
      db.cat_eixo,
      db.cat_demandas,
      db.cat_demanda_foto,
      db.cat_programacao,
      db.cat_jornada,
    ],
    async () => {
      const ids = new Set(obras.map((o) => o.id))
      const antigas = (await db.cat_obra.toArray()).filter((o) => !ids.has(o.id)).map((o) => o.id)
      if (antigas.length) {
        await db.cat_obra.bulkDelete(antigas)
        await db.cat_catalogo.bulkDelete(antigas)
        await apagarEixosDasObras(antigas)
        await apagarDemandasDasObras(antigas)
        await apagarProgramacaoDasObras(antigas)
        await apagarJornadaDasObras(antigas)
        await apagarExecucoesDasObras(antigas)
      }
      await db.cat_obra.bulkPut(obras)
    },
  )
}

export async function refreshCatalogo(obraId: string): Promise<boolean> {
  const c = await catalogEndpoints.catalogo(obraId)
  const atual = await db.cat_catalogo.get(obraId)
  const mudou = atual?.versao !== c.versao
  if (mudou) await db.cat_catalogo.put({ ...c, obraId, fetchedAt: Date.now() })
  else await db.cat_catalogo.update(obraId, { fetchedAt: Date.now() })
  // os eixos também quando o catálogo não mudou: um download de eixo que falhou antes é tentado de novo
  try {
    await sincronizarEixos(obraId, c)
  } catch (e) {
    console.warn('[catalogSync] eixos da obra', obraId, 'falharam:', e)
  }
  // a lista de demandas do cliente (o cartão Demandas e o que ele lê sem sinal)
  try {
    await sincronizarDemandas(obraId)
  } catch (e) {
    console.warn('[catalogSync] demandas da obra', obraId, 'falharam:', e)
  }
  // a programação semanal (o cartão Programação e a semana sem sinal)
  try {
    await sincronizarProgramacao(obraId)
  } catch (e) {
    console.warn('[catalogSync] programação da obra', obraId, 'falhou:', e)
  }
  // a abertura de jornada (o cartão da tela inicial, migração 0122)
  try {
    await sincronizarJornada(obraId)
  } catch (e) {
    console.warn('[catalogSync] jornada da obra', obraId, 'falhou:', e)
  }
  // as tarefas em andamento (a obra que registra o tempo de execução, migração 0128)
  try {
    await sincronizarExecucoes(obraId)
  } catch (e) {
    console.warn('[catalogSync] tarefas em andamento da obra', obraId, 'falharam:', e)
  }
  return mudou
}

let ultimoAt = 0

/**
 * Obras + catálogo da obra atual (e das demais, para o operador trocar de obra sem sinal).
 * `seMaisAntigoQueMs`: o ciclo de envio (a cada 60 s) só renova se a última renovação passou desse prazo — o
 * catálogo inteiro de cada obra custava dados móveis e bateria a cada minuto.
 */
export async function refreshAllCatalogs(opts?: { seMaisAntigoQueMs?: number }): Promise<void> {
  if (running) return running
  if (opts?.seMaisAntigoQueMs && Date.now() - ultimoAt < opts.seMaisAntigoQueMs) return
  running = (async () => {
    await refreshObras()
    const atual = sessionStore.current()?.obraAtualId ?? null
    const obras = await db.cat_obra.toArray()
    const ordem = [...obras.map((o) => o.id)].sort((a, b) =>
      a === atual ? -1 : b === atual ? 1 : 0,
    )
    for (const id of ordem) {
      try {
        await refreshCatalogo(id)
      } catch (e) {
        console.warn('[catalogSync] catálogo da obra', id, 'falhou:', e)
      }
    }
    ultimoAt = Date.now()
  })().finally(() => {
    running = null
  })
  return running
}
