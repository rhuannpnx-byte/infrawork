/**
 * Leitura crua das partes XML de um .xlsx (sem DOM: roda no navegador, no Node dos testes e no MCP). Só o que a
 * planilha de demandas usa: atributos, texto com entidades, caminhos relativos e as relações de cada parte.
 */
import type JSZip from 'jszip'

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** Texto do XML com as entidades resolvidas (&amp;, &#233;, &#xE9;…). */
export function textoXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#')
      return String.fromCodePoint(
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      )
    return ENTIDADES[e.toLowerCase()] ?? m
  })
}

/** Atributos de uma tag (`r="A1" s="3"`), com e sem prefixo (`r:id` fica como `r:id`). */
export function atributos(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g))
    out[m[1]!] = textoXml(m[3] ?? m[4] ?? '')
  return out
}

/** O atributo de id de relação (`r:id`, ou outro prefixo ligado ao mesmo esquema). */
export function idRelacao(attrs: Record<string, string>, nome = 'id'): string | null {
  if (attrs[`r:${nome}`]) return attrs[`r:${nome}`]!
  for (const [k, v] of Object.entries(attrs)) if (k.endsWith(`:${nome}`)) return v
  return null
}

/** Junta um alvo relativo ao diretório da parte (`xl/richData/` + `../media/a.png` → `xl/media/a.png`). */
export function resolverCaminho(dirBase: string, alvo: string): string {
  if (alvo.startsWith('/')) return alvo.slice(1)
  const partes = `${dirBase.replace(/\/?$/, '/')}${alvo}`.split('/')
  const out: string[] = []
  for (const p of partes) {
    if (p === '' || p === '.') continue
    if (p === '..') out.pop()
    else out.push(p)
  }
  return out.join('/')
}

/** Diretório de uma parte (`xl/worksheets/sheet1.xml` → `xl/worksheets/`). */
export const dirDe = (parte: string): string => parte.slice(0, parte.lastIndexOf('/') + 1)

/** As relações de uma parte (`xl/_rels/workbook.xml.rels`): Id → { alvo resolvido, tipo }. */
export async function relacoes(
  zip: JSZip,
  parte: string
): Promise<Map<string, { alvo: string; tipo: string }>> {
  const dir = dirDe(parte)
  const nome = parte.slice(dir.length)
  const xml = await lerParte(zip, `${dir}_rels/${nome}.rels`)
  const out = new Map<string, { alvo: string; tipo: string }>()
  if (!xml) return out
  for (const m of xml.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = atributos(m[1]!)
    if (!a.Id || !a.Target) continue
    out.set(a.Id, {
      alvo: a.TargetMode === 'External' ? a.Target : resolverCaminho(dir, a.Target),
      tipo: a.Type ?? ''
    })
  }
  return out
}

/** Uma parte do pacote como texto (sem diferença de maiúsculas no nome); null se não existe. */
export async function lerParte(zip: JSZip, caminho: string): Promise<string | null> {
  const f = zip.file(caminho) ?? zip.file(new RegExp(`^${escapar(caminho)}$`, 'i'))[0] ?? null
  return f ? f.async('string') : null
}

const escapar = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** "A" → 0, "AA" → 26. */
export function indiceDaColuna(letras: string): number {
  let n = 0
  for (const c of letras.toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64)
  return n - 1
}

/** 0 → "A", 26 → "AA". */
export function letraDaColuna(indice: number): string {
  let n = indice + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

/** "F12" → { coluna: 5, linha: 12 }. */
export function referencia(ref: string): { coluna: number; linha: number } | null {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref.trim())
  return m ? { coluna: indiceDaColuna(m[1]!), linha: Number(m[2]) } : null
}
