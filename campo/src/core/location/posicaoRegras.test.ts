import { describe, expect, it } from 'vitest'
import {
  ESPACO_MINIMO_MS,
  deveRegistrar,
  distanciaM,
  horaDaLeitura,
  type LeituraGps,
} from './posicaoRegras'

const REGRA = { intervaloS: 60, distanciaM: 100 }
const T0 = Date.UTC(2026, 11, 12, 12, 0, 0)
/** um milésimo de grau de latitude: cerca de 111 m */
const GRAU_100M = 0.0009

const leitura = (p: Partial<LeituraGps> = {}): LeituraGps => ({
  em: T0,
  lat: -16.5,
  lng: -49.3,
  precisaoM: 8,
  velocidadeMs: null,
  rumo: null,
  ...p,
})

describe('distância entre duas posições', () => {
  it('um milésimo de grau de latitude dá cerca de 111 m', () => {
    expect(distanciaM({ lat: -16, lng: -49 }, { lat: -16.001, lng: -49 })).toBeCloseTo(111.2, 0)
    expect(distanciaM({ lat: -16, lng: -49 }, { lat: -16, lng: -49 })).toBe(0)
  })
})

describe('quando a leitura do GPS vira posição registrada', () => {
  it('a primeira leitura entra', () => {
    expect(deveRegistrar(null, leitura(), REGRA)).toBe(true)
  })

  it('parado, entra uma por minuto', () => {
    const ultima = leitura()
    expect(deveRegistrar(ultima, leitura({ em: T0 + 30_000 }), REGRA)).toBe(false)
    expect(deveRegistrar(ultima, leitura({ em: T0 + 59_000 }), REGRA)).toBe(false)
    expect(deveRegistrar(ultima, leitura({ em: T0 + 60_000 }), REGRA)).toBe(true)
  })

  it('andando, entra a cada 100 m, mesmo antes do minuto', () => {
    const ultima = leitura()
    expect(
      deveRegistrar(ultima, leitura({ em: T0 + 10_000, lat: -16.5 + GRAU_100M / 2 }), REGRA),
    ).toBe(false)
    expect(
      deveRegistrar(ultima, leitura({ em: T0 + 10_000, lat: -16.5 + GRAU_100M }), REGRA),
    ).toBe(true)
  })

  it('duas posições nunca ficam a menos de cinco segundos', () => {
    const ultima = leitura()
    expect(
      deveRegistrar(
        ultima,
        leitura({ em: T0 + ESPACO_MINIMO_MS - 1, lat: -16.5 + 5 * GRAU_100M }),
        REGRA,
      ),
    ).toBe(false)
  })

  it('o tremor do GPS parado não conta como andar', () => {
    const ultima = leitura()
    // 110 m de diferença numa leitura com 150 m de precisão: pode ser só o erro
    expect(
      deveRegistrar(
        ultima,
        leitura({ em: T0 + 20_000, lat: -16.5 + GRAU_100M, precisaoM: 150 }),
        REGRA,
      ),
    ).toBe(false)
  })

  it('leitura ruim (só a rede) fica de fora, até passar muito tempo sem uma boa', () => {
    const ultima = leitura()
    const ruim = { precisaoM: 800 }
    expect(deveRegistrar(ultima, leitura({ em: T0 + 90_000, ...ruim }), REGRA)).toBe(false)
    expect(deveRegistrar(ultima, leitura({ em: T0 + 5 * 60_000, ...ruim }), REGRA)).toBe(true)
    // ruim demais não entra nunca
    expect(deveRegistrar(ultima, leitura({ em: T0 + 3_600_000, precisaoM: 5000 }), REGRA)).toBe(false)
    expect(deveRegistrar(null, leitura({ precisaoM: 5000 }), REGRA)).toBe(false)
  })

  it('leitura sem coordenada não entra; relógio que voltou recomeça a contagem', () => {
    expect(deveRegistrar(null, leitura({ lat: Number.NaN }), REGRA)).toBe(false)
    expect(deveRegistrar(leitura(), leitura({ em: T0 - 3_600_000 }), REGRA)).toBe(true)
  })

  it('leitura um pouco mais velha que a última guardada (a mesma, ou atrasada) não entra', () => {
    expect(deveRegistrar(leitura(), leitura({ em: T0 - 1 }), REGRA)).toBe(false)
    expect(deveRegistrar(leitura(), leitura({ em: T0 - 60_000, lat: -16.5 + 3 * GRAU_100M }), REGRA)).toBe(false)
  })

  it('segue o intervalo e a distância que o servidor mandar', () => {
    const regra = { intervaloS: 120, distanciaM: 300 }
    const ultima = leitura()
    expect(deveRegistrar(ultima, leitura({ em: T0 + 60_000 }), regra)).toBe(false)
    expect(deveRegistrar(ultima, leitura({ em: T0 + 120_000 }), regra)).toBe(true)
    expect(
      deveRegistrar(ultima, leitura({ em: T0 + 10_000, lat: -16.5 + 2 * GRAU_100M }), regra),
    ).toBe(false)
    expect(
      deveRegistrar(ultima, leitura({ em: T0 + 10_000, lat: -16.5 + 3 * GRAU_100M }), regra),
    ).toBe(true)
  })
})

describe('a hora da leitura', () => {
  it('é a do GPS quando bate com o relógio do aparelho', () => {
    expect(horaDaLeitura(T0 - 8_000.4, T0)).toBe(T0 - 8_000)
  })

  it('é a do aparelho quando a do GPS foge do relógio', () => {
    expect(horaDaLeitura(T0 - 3_600_000, T0)).toBe(T0)
    expect(horaDaLeitura(Number.NaN, T0)).toBe(T0)
  })
})
