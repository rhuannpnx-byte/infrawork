/**
 * O aviso curto de "falta preencher" que aparece perto do botão de salvar quando o formulário tem campo com erro.
 * O erro continua embaixo de cada campo; o aviso é para quem tocou em salvar e não viu o campo (fora da tela,
 * atrás do teclado). Some em poucos segundos.
 */

/** Quanto tempo o aviso de falta fica na tela. */
export const AVISO_FALTA_MS = 3000

/** O texto do aviso: o primeiro erro e quantos campos mais faltam. */
export function textoDaFalta(mensagens: readonly string[]): string {
  const unicas = [...new Set(mensagens.map((m) => m.trim()).filter(Boolean))]
  if (unicas.length === 0) return 'Preencha os campos marcados.'
  const primeira = /[.!?]$/.test(unicas[0]) ? unicas[0] : `${unicas[0]}.`
  const resto = unicas.length - 1
  if (resto === 0) return primeira
  return `${primeira} Falta${resto === 1 ? '' : 'm'} mais ${resto} ${resto === 1 ? 'campo' : 'campos'}.`
}

/** A frase de erro de um campo marcado como inválido (a do `aria-describedby`, a dele mesmo ou a de baixo dele). */
export function mensagemDoInvalido(el: HTMLElement): string {
  const doc = el.ownerDocument
  const descritos = (alvo: Element | null): string => {
    const ids = alvo?.getAttribute('aria-describedby')?.split(/\s+/).filter(Boolean) ?? []
    return ids
      .map((id) => doc.getElementById(id)?.textContent?.trim() ?? '')
      .filter(Boolean)
      .join(' ')
  }
  const proprio = descritos(el)
  if (proprio) return proprio
  if (el.getAttribute('role') === 'alert') return el.textContent?.trim() ?? ''
  const doGrupo = descritos(el.parentElement?.closest('[aria-describedby]') ?? null)
  if (doGrupo) return doGrupo
  const apoio = el.parentElement?.querySelector<HTMLElement>('[id$="-apoio"]')
  return apoio?.textContent?.trim() ?? ''
}
