import { db } from '@/core/db/dexie'
import { catalogEndpoints } from '@/core/api/endpoints'
import { sessionStore } from '@/core/auth/SessionStore'
import { podeVerPainel } from '@/features/painel/papel'

/**
 * Visão estratégica: último retrato da obra (`campo_painel`) guardado no aparelho. Só regrava quando a `versao`
 * (hash do conteúdo) muda; erro de rede não apaga nada — a tela mostra o retrato guardado com a data dele.
 * Recusa do servidor (perdeu o acesso / papel mudou) apaga o retrato e as séries daquela obra.
 *
 * As séries dos serviços (`acompanhamento_series`, o painel do serviço) vêm junto, só quando o retrato muda, quando
 * não há cópia delas ou no Atualizar. Falha nas séries não derruba o retrato: fica a cópia anterior.
 */
export const PAINEL_INTERVALO_MS = 5 * 60_000

const emAndamento = new Map<string, Promise<boolean>>()

function recusaDeAcesso(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '')
  return /visão estratégica|sem acesso/i.test(msg)
}

/** Busca e guarda as séries. Nunca lança: a recusa apaga a cópia, o resto mantém a anterior. */
async function renovarSeries(obraId: string, versaoPainel: string): Promise<void> {
  try {
    const series = await catalogEndpoints.series(obraId)
    await db.cat_painel_series.put({ ...series, obraId, versaoPainel, fetchedAt: Date.now() })
  } catch (e) {
    if (recusaDeAcesso(e)) await db.cat_painel_series.delete(obraId)
    console.warn('[painel] séries não vieram:', e)
  }
}

/**
 * Busca o retrato. `true` = mudou. `seMaisAntigoQueMs` pula se o guardado é mais novo que isso; `renovarSeries`
 * busca as séries mesmo sem o retrato mudar (o botão Atualizar).
 */
export async function refreshPainel(
  obraId: string,
  opts?: { seMaisAntigoQueMs?: number; renovarSeries?: boolean },
): Promise<boolean> {
  const atual = emAndamento.get(obraId)
  if (atual) return atual
  const p = (async () => {
    const guardado = await db.cat_painel.get(obraId)
    const series = await db.cat_painel_series.get(obraId)
    if (
      opts?.seMaisAntigoQueMs &&
      guardado &&
      Date.now() - guardado.fetchedAt < opts.seMaisAntigoQueMs
    ) {
      if (!series) await renovarSeries(obraId, guardado.versao)
      return false
    }
    let novo
    try {
      novo = await catalogEndpoints.painel(obraId)
    } catch (e) {
      if (recusaDeAcesso(e))
        await Promise.all([db.cat_painel.delete(obraId), db.cat_painel_series.delete(obraId)])
      throw e
    }
    const mudou = guardado?.versao !== novo.versao
    if (mudou) await db.cat_painel.put({ ...novo, obraId, fetchedAt: Date.now() })
    else await db.cat_painel.update(obraId, { fetchedAt: Date.now() })
    if (
      opts?.renovarSeries ||
      !series ||
      series.versaoPainel !== novo.versao ||
      series.hoje !== novo.hoje
    )
      await renovarSeries(obraId, novo.versao)
    return mudou
  })().finally(() => emAndamento.delete(obraId))
  emAndamento.set(obraId, p)
  return p
}

/** Ciclo em primeiro plano: só para quem vê o painel e só a obra atual. */
export async function refreshPainelDaObraAtual(forcar: boolean): Promise<void> {
  const s = sessionStore.current()
  if (!s?.obraAtualId || !podeVerPainel(s.role)) return
  await refreshPainel(s.obraAtualId, { seMaisAntigoQueMs: forcar ? 0 : PAINEL_INTERVALO_MS })
}
