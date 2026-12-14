/**
 * Quando uma leitura do GPS vira posição registrada (obra que registra a posição dos aparelhos): passou o intervalo
 * (um minuto) ou o aparelho andou a distância (100 m) desde a última registrada. Tudo puro.
 */

export interface LeituraGps {
  /** a hora da leitura, em ms */
  em: number
  lat: number
  lng: number
  precisaoM: number | null
  velocidadeMs: number | null
  rumo: number | null
}

export interface RegraDeColeta {
  intervaloS: number
  distanciaM: number
}

/** Duas posições registradas nunca ficam mais perto que isto no tempo (um veículo rápido não enche a fila). */
export const ESPACO_MINIMO_MS = 5_000
/** Leitura de GPS: entra sempre. */
export const PRECISAO_BOA_M = 200
/** Leitura só da rede (sem GPS): entra quando não há uma boa há cinco intervalos. */
export const PRECISAO_ACEITAVEL_M = 1_500
/** leitura mais velha que a última guardada além disto: o relógio do aparelho voltou */
export const RELOGIO_VOLTOU_MS = 2 * 60_000

const RAIO_DA_TERRA_M = 6_371_000
const rad = (graus: number): number => (graus * Math.PI) / 180

/** Distância em metros entre dois pontos (haversine). */
export function distanciaM(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * RAIO_DA_TERRA_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** A leitura `atual` entra na fila? `ultima` é a última posição registrada (null = nenhuma ainda). */
export function deveRegistrar(
  ultima: LeituraGps | null,
  atual: LeituraGps,
  regra: RegraDeColeta,
): boolean {
  if (!Number.isFinite(atual.lat) || !Number.isFinite(atual.lng)) return false
  const precisao = atual.precisaoM ?? 0
  if (!ultima) return precisao <= PRECISAO_ACEITAVEL_M
  const dt = atual.em - ultima.em
  // mais velha que a última guardada: até 2 min é a mesma leitura (ou uma atrasada) e não entra; além disso, o
  // relógio do aparelho voltou e a contagem recomeça daqui
  if (dt < 0) return dt < -RELOGIO_VOLTOU_MS && precisao <= PRECISAO_ACEITAVEL_M
  if (dt < ESPACO_MINIMO_MS) return false
  const intervalo = regra.intervaloS * 1000
  if (precisao > (dt >= 5 * intervalo ? PRECISAO_ACEITAVEL_M : PRECISAO_BOA_M)) return false
  if (dt >= intervalo) return true
  // o tremor do GPS parado não é andar: a distância tem de passar também da precisão da leitura
  return distanciaM(ultima, atual) >= Math.max(regra.distanciaM, precisao)
}

/** A hora da leitura: a do GPS, a não ser que fuja do relógio do aparelho (há aparelho que devolve hora errada). */
export function horaDaLeitura(timestamp: number, agora: number): number {
  return Number.isFinite(timestamp) && Math.abs(agora - timestamp) <= 2 * 60_000
    ? Math.round(timestamp)
    : agora
}
