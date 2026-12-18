/**
 * Compartilhar pelo próprio aparelho (Web Share). Com a foto, o texto é copiado antes: em celular antigo o WhatsApp
 * recebe a foto sem a legenda, e aí basta colar o texto na conversa.
 */

type Aparelho = {
  share?: Navigator['share']
  clipboard?: Pick<Clipboard, 'writeText'>
}

/** Copia o texto sem segurar o compartilhar: desiste em 800 ms (área de transferência que não responde). */
export async function copiarTexto(nav: Aparelho | undefined, texto: string, limiteMs = 800): Promise<boolean> {
  const escrever = nav?.clipboard?.writeText
  if (typeof escrever !== 'function') return false
  let relogio: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      escrever.call(nav!.clipboard, texto).then(() => true),
      new Promise<boolean>((r) => {
        relogio = setTimeout(() => r(false), limiteMs)
      }),
    ])
  } catch {
    return false
  } finally {
    clearTimeout(relogio)
  }
}

/**
 * Manda a foto (ou só o texto) para o compartilhamento do aparelho. Devolve se o texto ficou copiado, para a tela
 * avisar que dá para colar. Cancelar o compartilhamento não é erro (AbortError sobe para quem chamou).
 */
export async function compartilharNoAparelho(
  nav: Aparelho,
  modo: 'arquivos' | 'texto',
  arquivos: File[],
  texto: string,
): Promise<{ copiado: boolean }> {
  const copiado = modo === 'arquivos' ? await copiarTexto(nav, texto) : false
  if (modo === 'arquivos') await nav.share!({ files: arquivos, text: texto })
  else await nav.share!({ text: texto })
  return { copiado }
}

/** O aviso que fica na tela depois de compartilhar com a foto e o texto copiado. */
export const AVISO_TEXTO_COPIADO =
  'O texto também foi copiado. Se a foto chegar sem ele, toque e segure no campo da mensagem e escolha Colar.'
