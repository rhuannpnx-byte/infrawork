/**
 * Solicita storage persistente — IndexedDB (Dexie) sobrevive a memory pressure.
 *
 * Sem isto, o browser pode evictar IndexedDB quando precisa de espaço — perdendo
 * fotos e produção pendentes no outbox e as listas guardadas para trabalhar sem
 * internet (`core/offline`). Cenário típico: device Android com pouca memória,
 * operador no campo o dia todo, várias abas/apps abertos.
 *
 * Comportamento por browser:
 *  - **Chrome Android/Desktop**: aceita automaticamente se o PWA está instalado,
 *    se o site é frequentemente visitado, ou se push notifications foram
 *    permitidas. Sem prompt visível ao usuário.
 *  - **Firefox**: pede prompt explícito ao usuário.
 *  - **iOS Safari**: API existe mas comportamento é menos confiável; chamamos
 *    mesmo assim — não dá erro.
 *
 * Quando é chamado: ao entrar (login), ao abrir o app já autenticado (App.tsx) e
 * depois que um pacote do SIGA é guardado (o navegador pode ter negado antes e
 * aceitar agora). Idempotente: chamar várias vezes não causa efeito colateral.
 * O resultado aparece em "Dados no aparelho", na tela inicial.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false
  }
  try {
    // Se já é persistente, evita re-prompt em Firefox
    const already = await navigator.storage.persisted?.()
    if (already) {
      console.info('[storage] já persistente')
      return true
    }
    const granted = await navigator.storage.persist()
    console.info(`[storage] persist() → ${granted}`)
    return granted
  } catch (err) {
    console.warn('[storage] persist() falhou:', err)
    return false
  }
}

export interface EstadoDoArmazenamento {
  /** o navegador prometeu não apagar os dados sozinho; null = o navegador não diz */
  persistente: boolean | null
  /** bytes em uso e o limite que o navegador dá ao app; null = o navegador não diz */
  usado: number | null
  limite: number | null
}

/** Como está o armazenamento do app no aparelho, para a tela "Dados no aparelho". Não pede nada ao navegador. */
export async function estadoDoArmazenamento(): Promise<EstadoDoArmazenamento> {
  const vazio: EstadoDoArmazenamento = { persistente: null, usado: null, limite: null }
  if (typeof navigator === 'undefined' || !navigator.storage) return vazio
  try {
    const [persistente, estimativa] = await Promise.all([
      navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(null),
      navigator.storage.estimate ? navigator.storage.estimate() : Promise.resolve(null),
    ])
    return {
      persistente,
      usado: estimativa?.usage ?? null,
      limite: estimativa?.quota ?? null,
    }
  } catch {
    return vazio
  }
}
