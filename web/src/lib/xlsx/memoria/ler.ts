/**
 * Memória de quantidades a partir da planilha do cliente: uma aba por rodovia com uma linha por km (a área roçável
 * de cada km em cada coluna: canteiro, um lado, o outro) e, acima dos dados, as linhas de rótulo "Unidade",
 * "Quantidade" (o total da coluna) e "Meta/Dia" (a produção esperada por dia de trabalho em cada coluna).
 *
 * A leitura não depende do nome da aba nem do nome das colunas: acha a linha de títulos acima do primeiro bloco de
 * linhas com o km numérico na coluna A. Cada aba vai para um local da obra (sugerido pelo número no nome da aba e no
 * nome do local: "…060" → "BR-060") e cada coluna para um lado (pelo nome do lado no local, ou por "canteiro",
 * "esquerda", "direita"); quem importa confere tudo na prévia.
 *
 * Cada linha de km vira a faixa do km até o km da linha seguinte (o passo da aba, em geral 1 km). Faixa fora do
 * local não entra; faixa que passa do fim do local é cortada e a área, reduzida na mesma proporção.
 */
import type ExcelJS from 'exceljs'
import { abrirPlanilhaConserva } from '@/lib/xlsx/conserva/abrir'
import { rawValue } from '@/lib/xlsx/parse-sheet'
import { kmDaPosicao, type NumeracaoLocal } from '@/lib/xlsx/conserva/layouts'
import type { Lado, LadoRotulos } from '@/types/conserva'
import type { LinhaMemoriaInput, MetaDiaria } from '@/types/conserva-medicao'

/** Uma coluna de área da aba. */
export interface ColunaMemoria {
  /** índice da coluna na aba (1 = A) */
  coluna: number
  /** o título ("Canteiro", "NORTE") */
  rotulo: string
  unidade: string | null
  /** a linha "Quantidade" (o total que a planilha dá para a coluna) */
  quantidade: number | null
  /** a linha "Meta/Dia" */
  meta: number | null
}

/** Uma linha de km: as áreas na ordem das colunas (null = vazia). */
export interface LinhaKmMemoria {
  /** linha da planilha (1 = primeira) */
  linha: number
  km: number
  /** o km seguinte (o fim da faixa desta linha) */
  kmFinal: number
  valores: (number | null)[]
}

export interface AbaMemoria {
  nome: string
  colunas: ColunaMemoria[]
  linhas: LinhaKmMemoria[]
  /** a distância entre os km das linhas (1 = um km por linha) */
  passo: number
}

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Sem acento, minúsculo, pontuação vira espaço. */
export const normalizarRotulo = (s: string | null | undefined): string =>
  semAcento(String(s ?? ''))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const numero = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string') {
    const t = v.trim().replace(/\s/g, '')
    if (!t) return null
    const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
    return Number.isFinite(n) ? n : null
  }
  return null
}
const texto = (v: unknown): string =>
  v == null || v instanceof Date ? '' : typeof v === 'object' ? '' : String(v).trim()

const ROTULO_TITULO = /^(tarefa|km|quilometro|quilometros|local|descricao|segmento)$/
const ROTULO_UNIDADE = /^(unidade|und|un)$/
const ROTULO_QUANTIDADE = /^(quantidade|qtd|qtde|total)$/
const ROTULO_META = /^meta/

/**
 * Lê uma aba já em linhas (cada linha é a lista dos valores das células, a coluna A no índice 0). Devolve null
 * quando a aba não tem o desenho de uma memória (títulos acima de um bloco de km numérico).
 */
export function lerAbaMemoria(
  nome: string,
  linhas: readonly (readonly unknown[])[]
): AbaMemoria | null {
  const kmDa = (i: number): number | null => numero(linhas[i]?.[0])
  // o começo dos dados: três linhas seguidas com o km numérico
  let ini = -1
  for (let i = 0; i < linhas.length - 2; i++)
    if (kmDa(i) != null && kmDa(i + 1) != null && kmDa(i + 2) != null) {
      ini = i
      break
    }
  if (ini < 1) return null
  // a linha de títulos: a mais perto acima dos dados com a coluna A de título ("Tarefa", "Km") ou, sem ela, a mais
  // perto com texto nas colunas seguintes que não seja uma linha de rótulo
  let tit = -1
  for (let i = ini - 1; i >= 0; i--) {
    const a = normalizarRotulo(texto(linhas[i]?.[0]))
    if (ROTULO_TITULO.test(a)) {
      tit = i
      break
    }
  }
  if (tit < 0)
    for (let i = ini - 1; i >= 0; i--) {
      const a = normalizarRotulo(texto(linhas[i]?.[0]))
      if (ROTULO_UNIDADE.test(a) || ROTULO_QUANTIDADE.test(a) || ROTULO_META.test(a) || a === 'cor')
        continue
      if (texto(linhas[i]?.[1])) {
        tit = i
        break
      }
    }
  if (tit < 0) return null
  const colunas: ColunaMemoria[] = []
  for (let c = 1; c < (linhas[tit]?.length ?? 0); c++) {
    const r = texto(linhas[tit]![c])
    if (!r) break
    colunas.push({ coluna: c + 1, rotulo: r, unidade: null, quantidade: null, meta: null })
  }
  if (!colunas.length) return null
  // as linhas de rótulo entre os títulos e os dados
  for (let i = tit + 1; i < ini; i++) {
    const a = normalizarRotulo(texto(linhas[i]?.[0]))
    for (const col of colunas) {
      const v = linhas[i]?.[col.coluna - 1]
      if (ROTULO_UNIDADE.test(a)) col.unidade = texto(v) || null
      else if (ROTULO_QUANTIDADE.test(a)) col.quantidade = numero(v)
      else if (ROTULO_META.test(a)) col.meta = numero(v)
    }
  }
  // os dados: enquanto a coluna A for número (uma linha vazia no meio não para; duas seguidas, sim)
  const brutas: { linha: number; km: number; valores: (number | null)[] }[] = []
  let vazias = 0
  for (let i = ini; i < linhas.length; i++) {
    const km = kmDa(i)
    if (km == null) {
      if (++vazias >= 2) break
      continue
    }
    vazias = 0
    brutas.push({
      linha: i + 1,
      km,
      valores: colunas.map((c) => {
        const v = numero(linhas[i]?.[c.coluna - 1])
        return v == null ? null : v
      })
    })
  }
  if (brutas.length < 2) return null
  // o passo: a diferença mais comum entre os km das linhas
  const difs = new Map<number, number>()
  for (let i = 1; i < brutas.length; i++) {
    const d = Math.round((brutas[i]!.km - brutas[i - 1]!.km) * 1000) / 1000
    if (d > 0) difs.set(d, (difs.get(d) ?? 0) + 1)
  }
  const passo = [...difs.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1
  const out: LinhaKmMemoria[] = brutas.map((b, i) => {
    const prox = brutas[i + 1]?.km
    const kmFinal =
      prox != null && prox > b.km && prox - b.km <= passo * 2 + 1e-9 ? prox : b.km + passo
    return { ...b, kmFinal: Math.round(kmFinal * 1e6) / 1e6 }
  })
  return { nome, colunas, linhas: out, passo }
}

/** As linhas de uma aba do ExcelJS (até a coluna 30), com o valor das fórmulas já calculado. */
export function linhasDaAba(ws: ExcelJS.Worksheet): unknown[][] {
  const out: unknown[][] = []
  const n = Math.min(ws.rowCount, 20000)
  for (let r = 1; r <= n; r++) {
    const row = ws.getRow(r)
    const vals: unknown[] = []
    for (let c = 1; c <= 30; c++) vals.push(rawValue(row.getCell(c)))
    out.push(vals)
  }
  return out
}

/** As abas da planilha com o desenho de memória de quantidades. */
export async function lerPlanilhaMemoria(
  buf: ArrayBuffer | Uint8Array
): Promise<{ abas: AbaMemoria[]; outras: string[] }> {
  const wb = await abrirPlanilhaConserva(buf)
  const abas: AbaMemoria[] = []
  const outras: string[] = []
  for (const ws of wb.worksheets) {
    const a = lerAbaMemoria(ws.name, linhasDaAba(ws))
    if (a) abas.push(a)
    else outras.push(ws.name)
  }
  return { abas, outras }
}

// ── Associação: aba → local, coluna → lado ──

export interface LocalMemoria extends NumeracaoLocal {
  id: string
  nome: string
  tipo: 'eixo' | 'area'
  comprimento_m: number | null
  lado_rotulos: LadoRotulos | null
}

const numerosDoTexto = (s: string): number[] =>
  (s.match(/\d+/g) ?? []).map(Number).filter((n) => Number.isFinite(n))

/** O local da aba: o eixo cujo nome tem o mesmo número que o nome da aba ("…060" e "BR-060"); um eixo só, ele. */
export function sugerirLocal(aba: string, locais: readonly LocalMemoria[]): string | null {
  const eixos = locais.filter((l) => l.tipo === 'eixo')
  const nums = numerosDoTexto(aba)
  const porNumero = eixos.filter((l) => numerosDoTexto(l.nome).some((n) => nums.includes(n)))
  if (porNumero.length === 1) return porNumero[0]!.id
  const porNome = eixos.filter(
    (l) =>
      normalizarRotulo(aba).includes(normalizarRotulo(l.nome)) ||
      normalizarRotulo(l.nome).includes(normalizarRotulo(aba))
  )
  if (porNome.length === 1) return porNome[0]!.id
  return eixos.length === 1 ? eixos[0]!.id : null
}

const GENERICO: [RegExp, Lado][] = [
  [/^(cc|canteiro|canteiro central|central|centro)\b/, 'CC'],
  [/^(le|esquerd|lado esquerdo)/, 'LE'],
  [/^(ld|direit|lado direito)/, 'LD']
]

/**
 * O lado da coluna no local: o nome do lado no local ("NORTE" e "Norte", "Canteiro" e "Canteiro C.") ou, sem ele,
 * a palavra genérica (canteiro, esquerda, direita). Só lados que o local tem; null = não associada.
 */
export function ladoDaColuna(rotulo: string, ladoRotulos: LadoRotulos | null): Lado | null {
  const r = normalizarRotulo(rotulo)
  if (!r) return null
  const lados = (Object.keys(ladoRotulos ?? {}) as Lado[]).filter((l) => ladoRotulos?.[l])
  for (const l of lados) {
    const n = normalizarRotulo(ladoRotulos![l])
    if (n && (n === r || n.startsWith(r) || r.startsWith(n))) return l
  }
  for (const [re, l] of GENERICO) if (re.test(r) && (!ladoRotulos || lados.includes(l))) return l
  return null
}

// ── Linhas para gravar ──

export interface MapeamentoAba {
  trecho_id: string | null
  /** o lado de cada coluna, na ordem das colunas (null = não importar) */
  lados: (Lado | null)[]
  /** a memória de um serviço com área própria; null = a geral do local */
  item_orcamentario_id: string | null
}

export interface ResultadoMemoria {
  linhas: LinhaMemoriaInput[]
  /** km das linhas fora do local (não entram) */
  fora: number[]
  /** km das linhas cortadas no fim do local (a área foi reduzida na mesma proporção) */
  cortadas: number[]
  /** linhas sem área em nenhuma coluna importada */
  vazias: number
  /** por lado: a área (m²) e o número de faixas que vão ser gravadas */
  porLado: Partial<Record<Lado, { area_m2: number; faixas: number; rotulo: string }>>
  area_total_m2: number
  /** o km de início e de fim do local */
  kmLocal: [number, number]
  /** a meta por lado (a linha Meta/Dia das colunas associadas) */
  meta: MetaDiaria | null
  /** duas colunas no mesmo lado */
  ladosRepetidos: Lado[]
}

const arred = (v: number, casas = 3): number => Math.round(v * 10 ** casas) / 10 ** casas

/** As faixas da memória que a aba dá para o local, com a conferência (o que fica de fora e os totais). */
export function montarMemoria(
  aba: AbaMemoria,
  local: LocalMemoria,
  mapa: MapeamentoAba
): ResultadoMemoria {
  const k0 = kmDaPosicao(0, local)
  const k1 = kmDaPosicao(Number(local.comprimento_m ?? 0), local)
  const lo = Math.min(k0, k1)
  const hi = Math.max(k0, k1)
  const linhas: LinhaMemoriaInput[] = []
  const fora: number[] = []
  const cortadas: number[] = []
  let vazias = 0
  const porLado: ResultadoMemoria['porLado'] = {}
  const vistos = new Map<Lado, number>()
  mapa.lados.forEach((l) => l && vistos.set(l, (vistos.get(l) ?? 0) + 1))
  const ladosRepetidos = [...vistos.entries()].filter(([, n]) => n > 1).map(([l]) => l)
  for (const li of aba.linhas) {
    const temArea = aba.colunas.some((_, i) => mapa.lados[i] && (li.valores[i] ?? 0) > 0)
    if (!temArea) {
      vazias++
      continue
    }
    const a = Math.max(li.km, lo)
    const b = Math.min(li.kmFinal, hi)
    if (b <= a + 1e-9) {
      fora.push(li.km)
      continue
    }
    const fracao = (b - a) / (li.kmFinal - li.km)
    if (fracao < 1 - 1e-9) cortadas.push(li.km)
    aba.colunas.forEach((col, i) => {
      const lado = mapa.lados[i]
      const v = li.valores[i]
      if (!lado || v == null || v <= 0) return
      const area = arred(v * fracao)
      if (area <= 0) return
      linhas.push({
        lado,
        km_inicial: arred(a, 6),
        km_final: arred(b, 6),
        area_m2: area,
        rotulo: col.rotulo.slice(0, 60),
        origem: 'importacao',
        item_orcamentario_id: mapa.item_orcamentario_id
      })
      const t = porLado[lado] ?? { area_m2: 0, faixas: 0, rotulo: col.rotulo }
      t.area_m2 += area
      t.faixas++
      porLado[lado] = t
    })
  }
  const meta: MetaDiaria = {}
  aba.colunas.forEach((c, i) => {
    const lado = mapa.lados[i]
    if (lado && c.meta != null && c.meta > 0) meta[lado] = c.meta
  })
  for (const t of Object.values(porLado)) if (t) t.area_m2 = arred(t.area_m2, 2)
  return {
    linhas,
    fora,
    cortadas,
    vazias,
    porLado,
    area_total_m2: arred(
      Object.values(porLado).reduce((s, t) => s + (t?.area_m2 ?? 0), 0),
      2
    ),
    kmLocal: [lo, hi],
    meta: Object.keys(meta).length ? meta : null,
    ladosRepetidos
  }
}
