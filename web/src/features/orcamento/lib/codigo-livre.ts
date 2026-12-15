// Código da composição na cópia (Duplicar, Trazer da biblioteca): o mesmo código quando está livre no destino; se
// já existe, o próximo livre no mesmo nível ("02.03.05" → "02.03.06", "IMP-007" → "IMP-008").

/** O próximo código livre a partir de `codigo` (ele mesmo, se estiver livre). null se o nível não tem vaga. */
export function proximoCodigoLivre(codigo: string, existentes: ReadonlySet<string>): string | null {
  const c = codigo.trim()
  if (!existentes.has(c)) return c
  const imp = /^IMP-(\d{1,6})$/.exec(c)
  if (imp) {
    const largura = imp[1]!.length
    for (let n = Number(imp[1]) + 1; n <= 999_999; n++) {
      const cand = `IMP-${String(n).padStart(largura, '0')}`
      if (!existentes.has(cand)) return cand
    }
    return null
  }
  if (!/^\d{1,3}(\.\d{1,3})*$/.test(c)) return null
  const partes = c.split('.')
  const ultimo = partes.pop()!
  const largura = ultimo.length
  const prefixo = partes.length ? `${partes.join('.')}.` : ''
  for (let n = Number(ultimo) + 1; n <= 999; n++) {
    const cand = `${prefixo}${String(n).padStart(largura, '0')}`
    if (!existentes.has(cand)) return cand
  }
  return null
}
