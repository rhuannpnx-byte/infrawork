/**
 * Marcos de km de um eixo a partir dos pontos de um KMZ: o km pelo nome do ponto ("KM=164+000", "km 164", "164",
 * "KM 164+000", "Km 164,5") e só os pontos perto do traçado do local. O arquivo do cliente junta as duas rodovias
 * e outros pontos (placas, OAE): a prévia fica com os pontos a menos de `maxAfastamentoM` do eixo, dentro da
 * numeração do local, um por km, em ordem no traçado, e diz quantos descartou e por quê.
 *
 * O banco recalcula a posição e a distância de cada marco ao gravar (`trecho_marcos_salvar`); aqui é a mesma
 * conta, aproximada no plano local, só para a prévia.
 */
import type { PontoKml } from './parse'

export interface NumeracaoEixo {
  unidade_espaco_padrao: 'km' | 'm' | 'estaca' | 'custom'
  unidade_custom_divisor_m?: number | null
  marcador_valor_inicial?: number | null
  geometry_sentido?: 'natural' | 'invertido' | null
  comprimento_m?: number | null
}

/** O km pelo nome do ponto; null quando o nome não é de marco de km. */
export function kmDoNome(nome: string | null | undefined): number | null {
  if (!nome) return null
  const t = nome.trim()
  const temKm = /\bkm\b|^km/i.test(t)
  if (!temKm && !/^\d+(?:[.,]\d+)?$/.test(t) && !/^\d+\s*\+\s*\d+(?:[.,]\d+)?$/.test(t)) return null
  const mais = /(\d+)\s*\+\s*(\d{1,3}(?:[.,]\d+)?)/.exec(t)
  if (mais) return Number(mais[1]) + Number(mais[2]!.replace(',', '.')) / 1000
  const n = /(\d+(?:[.,]\d+)?)/.exec(t)
  return n ? Number(n[1]!.replace(',', '.')) : null
}

const R = 6371008.8
const rad = (g: number): number => (g * Math.PI) / 180

/** Projeção de um ponto no traçado ([lng, lat]): distância ao longo do traçado e afastamento, em metros. */
export function projetarNoEixo(
  coords: readonly (readonly number[])[],
  lat: number,
  lng: number
): { dist_m: number; afast_m: number } | null {
  if (coords.length < 2) return null
  const c = Math.cos(rad(lat))
  let melhor: { dist_m: number; afast_m: number } | null = null
  let melhorD2 = Infinity
  let acum = 0
  for (let i = 0; i < coords.length - 1; i++) {
    const [x1, y1] = coords[i] as [number, number]
    const [x2, y2] = coords[i + 1] as [number, number]
    // comprimento do segmento (haversine, como o banco)
    const dLat = rad(y2 - y1)
    const dLng = rad(x2 - x1)
    const h =
      Math.sin(dLat / 2) ** 2 + Math.cos(rad(y1)) * Math.cos(rad(y2)) * Math.sin(dLng / 2) ** 2
    const seg = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
    // projeção no plano local (graus, longitude encolhida pelo cosseno)
    const ax = (x2 - x1) * c
    const ay = y2 - y1
    const px = (lng - x1) * c
    const py = lat - y1
    const l2 = ax * ax + ay * ay
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, (px * ax + py * ay) / l2))
    const dx = px - t * ax
    const dy = py - t * ay
    const d2 = dx * dx + dy * dy
    if (d2 < melhorD2) {
      melhorD2 = d2
      melhor = { dist_m: acum + t * seg, afast_m: Math.sqrt(d2) * 111195.0797 }
    }
    acum += seg
  }
  return melhor
}

export interface MarcoPrevia {
  km: number
  lat: number
  lng: number
  nome: string
  dist_m: number
  afast_m: number
}

export type MotivoDescarte = 'sem_km' | 'longe' | 'fracao' | 'fora' | 'repetido' | 'ordem'

export const ROTULO_DESCARTE: Record<MotivoDescarte, string> = {
  sem_km: 'nome sem km',
  longe: 'longe do eixo',
  fracao: 'km quebrado',
  fora: 'fora da numeração do local',
  repetido: 'km repetido',
  ordem: 'fora de ordem no traçado'
}

export interface ResultadoMarcos {
  aceitos: MarcoPrevia[]
  descartados: { nome: string; km: number | null; motivo: MotivoDescarte }[]
  porMotivo: Partial<Record<MotivoDescarte, number>>
}

export interface OpcoesMarcos {
  /** padrão 150 m */
  maxAfastamentoM?: number
  /** só km inteiros (padrão) */
  soInteiros?: boolean
}

/** Filtra os pontos do arquivo para os marcos de um eixo. */
export function marcosDoEixo(
  pontos: readonly PontoKml[],
  eixo: GeoJSON.LineString,
  local: NumeracaoEixo,
  opcoes: OpcoesMarcos = {}
): ResultadoMarcos {
  const max = opcoes.maxAfastamentoM ?? 150
  const soInteiros = opcoes.soInteiros ?? true
  const coords = eixo.coordinates
  const descartados: ResultadoMarcos['descartados'] = []
  // caixa do traçado com folga (~1 km): corta cedo os pontos da outra rodovia
  const lats = coords.map((p) => p[1]!)
  const lngs = coords.map((p) => p[0]!)
  const caixa = {
    s: Math.min(...lats) - 0.01,
    n: Math.max(...lats) + 0.01,
    o: Math.min(...lngs) - 0.01,
    l: Math.max(...lngs) + 0.01
  }
  const div =
    local.unidade_espaco_padrao === 'km'
      ? 1000
      : local.unidade_espaco_padrao === 'estaca'
        ? 20
        : local.unidade_espaco_padrao === 'm'
          ? 1
          : Number(local.unidade_custom_divisor_m) || 1
  const ini = Number(local.marcador_valor_inicial ?? 0)
  const comp = Number(local.comprimento_m ?? 0)
  const posicao = (km: number): number =>
    (local.geometry_sentido === 'invertido' ? ini - km : km - ini) * div

  const candidatos: MarcoPrevia[] = []
  for (const p of pontos) {
    const km = kmDoNome(p.nome)
    if (km == null) {
      descartados.push({ nome: p.nome, km: null, motivo: 'sem_km' })
      continue
    }
    if (p.lat < caixa.s || p.lat > caixa.n || p.lng < caixa.o || p.lng > caixa.l) {
      descartados.push({ nome: p.nome, km, motivo: 'longe' })
      continue
    }
    if (soInteiros && Math.abs(km - Math.round(km)) > 1e-6) {
      descartados.push({ nome: p.nome, km, motivo: 'fracao' })
      continue
    }
    const pr = projetarNoEixo(coords, p.lat, p.lng)
    if (!pr || pr.afast_m > max) {
      descartados.push({ nome: p.nome, km, motivo: 'longe' })
      continue
    }
    const pos = posicao(km)
    if (comp > 0 && (pos < -0.5 || pos > comp + 0.5)) {
      descartados.push({ nome: p.nome, km, motivo: 'fora' })
      continue
    }
    candidatos.push({ km, lat: p.lat, lng: p.lng, nome: p.nome, ...pr })
  }
  // um por km: o mais perto do eixo
  const porKm = new Map<number, MarcoPrevia>()
  for (const c of candidatos) {
    const k = Math.round(c.km * 1000) / 1000
    const atual = porKm.get(k)
    if (!atual) porKm.set(k, c)
    else {
      const [fica, sai] = c.afast_m < atual.afast_m ? [c, atual] : [atual, c]
      porKm.set(k, fica)
      descartados.push({ nome: sai.nome, km: sai.km, motivo: 'repetido' })
    }
  }
  // em ordem no traçado: a maior sequência em que a distância cresce com a posição pela numeração
  const lista = [...porKm.values()].sort((a, b) => posicao(a.km) - posicao(b.km))
  const n = lista.length
  const tam = new Array<number>(n).fill(1)
  const ant = new Array<number>(n).fill(-1)
  for (let i = 0; i < n; i++)
    for (let j = Math.max(0, i - 400); j < i; j++)
      if (lista[j]!.dist_m < lista[i]!.dist_m && tam[j]! + 1 > tam[i]!) {
        tam[i] = tam[j]! + 1
        ant[i] = j
      }
  let fim = -1
  for (let i = 0; i < n; i++) if (fim < 0 || tam[i]! > tam[fim]!) fim = i
  const fica = new Set<number>()
  for (let i = fim; i >= 0; i = ant[i]!) fica.add(i)
  const aceitos: MarcoPrevia[] = []
  lista.forEach((m, i) => {
    if (fica.has(i)) aceitos.push(m)
    else descartados.push({ nome: m.nome, km: m.km, motivo: 'ordem' })
  })
  const porMotivo: ResultadoMarcos['porMotivo'] = {}
  for (const d of descartados) porMotivo[d.motivo] = (porMotivo[d.motivo] ?? 0) + 1
  return { aceitos, descartados, porMotivo }
}
