/**
 * O km pela posição do celular: projeta (lat, lng) no eixo do local e converte a distância no traçado na posição em
 * metros internos do local (a mesma régua de `posicao_inicio_m`/`posicao_fim_m` e de `lib/posicao.ts`).
 *
 * O eixo vem de `campo_eixos` (migração 0078) e fica guardado no aparelho (`cat_eixo`), sem prazo:
 *  - `pontos`: o traçado reamostrado a cada 50 m, cada ponto com a distância acumulada no traçado original
 *    (`[lat, lng, dist_m]`);
 *  - `marcos`: os marcos de km, com a distância no traçado (`dist_m`) e a posição pela numeração (`posicao_m`).
 *
 * Projeção: a mesma conta do banco (`fn_eixo_projecoes`): plano local em graus, longitude encolhida pelo cosseno da
 * latitude do ponto, projeção presa às pontas de cada segmento, o segmento mais perto vence (no empate, o primeiro).
 *
 * Distância no traçado → posição:
 *  - com dois ou mais marcos, interpolação linear entre os marcos vizinhos; antes do primeiro ou depois do último,
 *    extrapola pelo trecho de marcos mais próximo (os dois primeiros ou os dois últimos);
 *  - com um marco só, a escala do local (comprimento ÷ distância do último ponto) a partir dele;
 *  - sem marcos, `posicao = dist × comprimento_m ÷ distância do último ponto`.
 * A posição fica dentro do local (0 a comprimento): o banco recusa posição fora dele.
 *
 * Convenção de sentido: a posição em metros internos cresce no sentido do desenho do traçado nos dois sentidos de
 * numeração (`geometry_sentido` só muda o km mostrado: `metrosToMarcador`). O marco grava `posicao_m` pela numeração
 * (natural: (km − inicial) × 1000; invertido: (inicial − km) × 1000), que também cresce com o desenho.
 *
 * Sem dependência (o app não tem turf); `eixoGps.test.ts` faz a ida e volta pela regra do mapa do web e confere com
 * os eixos e marcos reais da BR-060 e da BR-452.
 */
import type { EixoDto } from '@/types/dtos'

/** Acima disto do eixo, a posição não serve para dar o km ("longe da rodovia"). */
export const LONGE_DA_RODOVIA_M = 300

/** Metros por grau de latitude, o mesmo fator do banco. */
const METROS_POR_GRAU = 111195.0797

export type EixoGeo = Pick<
  EixoDto,
  'pontos' | 'marcos' | 'comprimento_m' | 'geometry_comprimento_m'
>

export interface ProjecaoNoEixo {
  /** distância no traçado original do ponto do eixo mais perto */
  dist_m: number
  /** quanto o celular está afastado do eixo */
  afastamento_m: number
  /** posição em metros internos do local (dentro dele) */
  posicao_m: number
}

/** O comprimento do local (a régua das posições). */
export function comprimentoDoEixo(eixo: EixoGeo): number {
  const ultimo = eixo.pontos[eixo.pontos.length - 1]?.[2] ?? 0
  const c = Number(eixo.comprimento_m ?? eixo.geometry_comprimento_m ?? ultimo)
  return Number.isFinite(c) && c > 0 ? c : ultimo
}

/** Distância no traçado e afastamento do ponto do eixo mais perto de (lat, lng). `null` = eixo sem traçado. */
export function projetarNoTracado(
  eixo: Pick<EixoDto, 'pontos'>,
  lat: number,
  lng: number,
): { dist_m: number; afastamento_m: number } | null {
  const p = eixo.pontos
  if (!p || p.length < 2) return null
  const c = Math.cos((lat * Math.PI) / 180) ** 2
  let melhorA2 = Infinity
  let melhorDist = 0
  for (let i = 0; i < p.length - 1; i++) {
    const [lat1, lng1, d1] = p[i]!
    const [lat2, lng2, d2] = p[i + 1]!
    const dlat = lat2 - lat1
    const dlng = lng2 - lng1
    const den = dlat * dlat + c * dlng * dlng
    let t = den === 0 ? 0 : ((lat - lat1) * dlat + c * (lng - lng1) * dlng) / den
    if (t < 0) t = 0
    else if (t > 1) t = 1
    const a = lat1 + t * dlat - lat
    const b = lng1 + t * dlng - lng
    const a2 = a * a + c * b * b
    // no empate vale o primeiro segmento (o banco ordena pela distância e depois pelo início do segmento)
    if (a2 < melhorA2) {
      melhorA2 = a2
      melhorDist = d1 + t * (d2 - d1)
    }
  }
  return { dist_m: melhorDist, afastamento_m: Math.sqrt(melhorA2) * METROS_POR_GRAU }
}

/** Distância no traçado → posição em metros internos do local, pelos marcos de km (ver o topo do arquivo). */
export function posicaoPelaDistancia(eixo: EixoGeo, dist: number): number {
  const comprimento = comprimentoDoEixo(eixo)
  const ultimo = eixo.pontos[eixo.pontos.length - 1]?.[2] ?? 0
  const escala = ultimo > 0 ? comprimento / ultimo : 1
  const m = [...(eixo.marcos ?? [])]
    .filter((x) => Number.isFinite(x.dist_m) && Number.isFinite(x.posicao_m))
    .sort((a, b) => a.dist_m - b.dist_m)
  let pos: number
  if (m.length >= 2) {
    let i = 0
    // o par de marcos que cerca a distância (ou o mais próximo dela, nas pontas)
    while (i < m.length - 2 && dist > m[i + 1]!.dist_m) i++
    const a = m[i]!
    const b = m[i + 1]!
    const dd = b.dist_m - a.dist_m
    pos = dd > 0 ? a.posicao_m + ((dist - a.dist_m) * (b.posicao_m - a.posicao_m)) / dd : a.posicao_m
  } else if (m.length === 1) pos = m[0]!.posicao_m + (dist - m[0]!.dist_m) * escala
  else pos = dist * escala
  return Math.min(Math.max(pos, 0), comprimento)
}

/**
 * A conta de `posicaoPelaDistancia` ao contrário: posição em metros internos do local → distância no traçado. Pelos
 * mesmos pares de marcos (entre eles interpola; fora deles, o par mais perto), por um marco só com a escala do local,
 * ou sem marcos pela escala. A posição fica dentro do local e a distância dentro do traçado.
 */
export function distanciaPelaPosicao(eixo: EixoGeo, posicao: number): number {
  const comprimento = comprimentoDoEixo(eixo)
  const ultimo = eixo.pontos[eixo.pontos.length - 1]?.[2] ?? 0
  const escala = ultimo > 0 && comprimento > 0 ? comprimento / ultimo : 1
  const pos = Math.min(Math.max(posicao, 0), comprimento)
  const m = [...(eixo.marcos ?? [])]
    .filter((x) => Number.isFinite(x.dist_m) && Number.isFinite(x.posicao_m))
    .sort((a, b) => a.dist_m - b.dist_m)
  let dist: number
  if (m.length >= 2) {
    let i = 0
    // o mesmo par de marcos da ida: a posição cresce com a distância no traçado (ver o topo do arquivo)
    while (i < m.length - 2 && pos > m[i + 1]!.posicao_m) i++
    const a = m[i]!
    const b = m[i + 1]!
    const dp = b.posicao_m - a.posicao_m
    dist = dp !== 0 ? a.dist_m + ((pos - a.posicao_m) * (b.dist_m - a.dist_m)) / dp : a.dist_m
  } else if (m.length === 1) dist = m[0]!.dist_m + (pos - m[0]!.posicao_m) / escala
  else dist = pos / escala
  return Math.min(Math.max(dist, 0), ultimo)
}

/**
 * Onde fica no mapa uma posição do local (metros internos): a distância no traçado (`distanciaPelaPosicao`) e o
 * ponto do eixo nessa distância, entre os dois pontos vizinhos (a cada 50 m). `null` = eixo sem traçado. Serve ao
 * "Abrir no mapa" do item de demanda, sem internet.
 */
export function latLngDaPosicao(
  eixo: EixoGeo,
  posicao: number,
): { lat: number; lng: number } | null {
  const p = eixo.pontos
  if (!p || p.length < 2 || !Number.isFinite(posicao)) return null
  const dist = distanciaPelaPosicao(eixo, posicao)
  let lo = 0
  let hi = p.length - 1
  while (hi - lo > 1) {
    const meio = (lo + hi) >> 1
    if (p[meio]![2] <= dist) lo = meio
    else hi = meio
  }
  const [lat1, lng1, d1] = p[lo]!
  const [lat2, lng2, d2] = p[hi]!
  const t = d2 > d1 ? Math.min(Math.max((dist - d1) / (d2 - d1), 0), 1) : 0
  return { lat: lat1 + t * (lat2 - lat1), lng: lng1 + t * (lng2 - lng1) }
}

/** Onde o celular está no eixo do local. `null` = eixo sem traçado. */
export function projetarNoEixo(eixo: EixoGeo, lat: number, lng: number): ProjecaoNoEixo | null {
  const p = projetarNoTracado(eixo, lat, lng)
  if (!p) return null
  return {
    dist_m: Math.round(p.dist_m * 100) / 100,
    afastamento_m: Math.round(p.afastamento_m * 10) / 10,
    posicao_m: Math.round(posicaoPelaDistancia(eixo, p.dist_m) * 10) / 10,
  }
}

/** Entre vários locais, o eixo mais perto do celular. `null` = nenhum local com traçado. */
export function eixoMaisPerto<T extends EixoGeo>(
  eixos: T[],
  lat: number,
  lng: number,
): { eixo: T; projecao: ProjecaoNoEixo } | null {
  let melhor: { eixo: T; projecao: ProjecaoNoEixo } | null = null
  for (const eixo of eixos) {
    const projecao = projetarNoEixo(eixo, lat, lng)
    if (projecao && (!melhor || projecao.afastamento_m < melhor.projecao.afastamento_m))
      melhor = { eixo, projecao }
  }
  return melhor
}

/** Longe demais do eixo para a posição dar o km. */
export const longeDaRodovia = (p: Pick<ProjecaoNoEixo, 'afastamento_m'>): boolean =>
  p.afastamento_m > LONGE_DA_RODOVIA_M
