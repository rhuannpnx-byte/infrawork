import { db } from '@/core/db/dexie'
import { catalogEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import { limparEnviadosDosTrechos } from '@/features/tarefas/limpeza'

/**
 * A programação semanal de cada obra no aparelho (`cat_programacao`): a semana atual e a próxima, com o executado de
 * cada item, para o apontador ver a semana e lançar pelo item sem sinal.
 *
 * Vem de `campo_programacao` com a versão guardada: igual, o servidor responde só "sem mudança" e o aparelho só anota
 * a hora da conferência. É conferida ao entrar no app e ao escolher a obra (junto com o catálogo, em `catalogSync`),
 * no "Atualizar agora", no ciclo de envio (a obra atual a cada poucos minutos e, logo depois de um lançamento de
 * produção aceito, a obra dele: o executado anda) e com a tela da semana aberta. Sem prazo: fica até uma versão nova
 * chegar ou a obra sair do aparelho. Servidor sem a programação (anterior à migração 0083): a obra fica marcada sem
 * suporte (sem cartão e fora da prontidão) e é conferida de novo na próxima vez.
 */

const rodando = new Map<string, Promise<boolean>>()

/**
 * Confere a programação da obra e guarda a nova quando a versão muda. Devolve true quando mudou. Erro de rede não
 * apaga nada: a tela segue com o que está guardado.
 */
export function sincronizarProgramacao(obraId: string): Promise<boolean> {
  const atual = rodando.get(obraId)
  if (atual) return atual
  const p = conferir(obraId)
    .then(async (mudou) => {
      // o trecho que saiu da lista leva junto o que o aparelho guardava dele (obra montada pelo organograma)
      await limparEnviadosDosTrechos(obraId).catch((e) =>
        console.warn('[programação] limpeza dos enviados:', e),
      )
      return mudou
    })
    .finally(() => rodando.delete(obraId))
  rodando.set(obraId, p)
  return p
}

async function conferir(obraId: string): Promise<boolean> {
  const guardada = await db.cat_programacao.get(obraId)
  let r
  try {
    r = await catalogEndpoints.programacao(
      obraId,
      guardada?.semSuporte ? null : (guardada?.versao ?? null),
    )
  } catch (e) {
    // a função não existe no servidor (anterior à 0083): a obra fica sem programação, sem cobrar nada na prontidão
    if (e instanceof ApiError && (e.code === 'PGRST202' || e.status === 404)) {
      await db.cat_programacao.put({
        obraId,
        versao: null,
        semanas: [],
        geradoEm: null,
        fetchedAt: Date.now(),
        semSuporte: true,
      })
      return false
    }
    throw e
  }
  if (r.sem_mudanca && guardada && !guardada.semSuporte) {
    await db.cat_programacao.update(obraId, { fetchedAt: Date.now() })
    return false
  }
  await db.cat_programacao.put({
    obraId,
    versao: r.versao,
    semanas: r.semanas ?? [],
    geradoEm: r.gerado_em ?? null,
    fetchedAt: Date.now(),
  })
  return true
}

let ultimaDaObraAtual = 0

/** A programação da obra atual, no ciclo de envio: no máximo a cada `seMaisAntigoQueMs` (0 = agora). */
export async function sincronizarProgramacaoDaObraAtual(seMaisAntigoQueMs: number): Promise<void> {
  const obraId = sessionStore.current()?.obraAtualId
  if (!obraId) return
  if (seMaisAntigoQueMs > 0 && Date.now() - ultimaDaObraAtual < seMaisAntigoQueMs) return
  ultimaDaObraAtual = Date.now()
  await sincronizarProgramacao(obraId)
}

/** Tira a programação das obras que saíram do aparelho. */
export async function apagarProgramacaoDasObras(obraIds: string[]): Promise<void> {
  if (!obraIds.length) return
  await db.cat_programacao.where('obraId').anyOf(obraIds).delete()
}
