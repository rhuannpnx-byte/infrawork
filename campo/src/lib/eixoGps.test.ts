import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  LONGE_DA_RODOVIA_M,
  distanciaPelaPosicao,
  eixoMaisPerto,
  latLngDaPosicao,
  longeDaRodovia,
  posicaoPelaDistancia,
  projetarNoEixo,
  projetarNoTracado,
  type EixoGeo,
} from './eixoGps'
import { metrosToMarcador, type TrechoCtx } from './posicao'
import type { EixoDto } from '@/types/dtos'

// ── a regra do web, copiada (web/src/features/planejamento/lib/marcadores-mapa.ts: metros → lat/lng) ─────────────
const RAIO_TERRA_M = 6371008.8
function distanciaM(a: number[], b: number[]): number {
  const rad = Math.PI / 180
  const dLat = (b[1]! - a[1]!) * rad
  const dLng = (b[0]! - a[0]!) * rad
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1]! * rad) * Math.cos(b[1]! * rad) * Math.sin(dLng / 2) ** 2
  return 2 * RAIO_TERRA_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}
function posicionarMarcadores<T extends { posicaoM: number }>(
  coords: number[][],
  marcadores: T[],
): Array<T & { lat: number; lng: number }> {
  const out: Array<T & { lat: number; lng: number }> = []
  if (coords.length < 2) return out
  let seg = 0
  let inicioSeg = 0
  let tamSeg = distanciaM(coords[0]!, coords[1]!)
  for (const m of marcadores) {
    while (m.posicaoM > inicioSeg + tamSeg && seg < coords.length - 2) {
      inicioSeg += tamSeg
      seg++
      tamSeg = distanciaM(coords[seg]!, coords[seg + 1]!)
    }
    const f = tamSeg > 0 ? Math.min(1, Math.max(0, (m.posicaoM - inicioSeg) / tamSeg)) : 0
    const [lng0, lat0] = coords[seg]!
    const [lng1, lat1] = coords[seg + 1]!
    out.push({ ...m, lat: lat0! + (lat1! - lat0!) * f, lng: lng0! + (lng1! - lng0!) * f })
  }
  return out
}
const coordDaPosicao = (coords: number[][], posicaoM: number) =>
  posicionarMarcadores(coords, [{ posicaoM }])[0]!

// ── o eixo do app como o banco monta (fn_eixo_reamostrar, migração 0078), copiado ─────────────────────────────────
function reamostrar(coords: number[][], passo = 50): [number, number, number][] {
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6
  const r2 = (v: number) => Math.round(v * 100) / 100
  let [lng1, lat1] = coords[0]!
  const pts: [number, number, number][] = [[r6(lat1!), r6(lng1!), 0]]
  let acum = 0
  let prox = passo
  let ultimo = 0
  for (let i = 1; i < coords.length; i++) {
    const [lng2, lat2] = coords[i]!
    const rad = Math.PI / 180
    const seg =
      2 *
      RAIO_TERRA_M *
      Math.asin(
        Math.min(
          1,
          Math.sqrt(
            Math.sin(((lat2! - lat1!) * rad) / 2) ** 2 +
              Math.cos(lat1! * rad) * Math.cos(lat2! * rad) * Math.sin(((lng2! - lng1!) * rad) / 2) ** 2,
          ),
        ),
      )
    while (seg > 0 && acum + seg >= prox) {
      const f = (prox - acum) / seg
      pts.push([r6(lat1! + (lat2! - lat1!) * f), r6(lng1! + (lng2! - lng1!) * f), r2(prox)])
      ultimo = prox
      prox += passo
    }
    acum += seg
    lat1 = lat2
    lng1 = lng2
  }
  if (acum - ultimo > 0.01) pts.push([r6(lat1!), r6(lng1!), r2(acum)])
  return pts
}

/** Um eixo pequeno com curvas (≈ 3,2 km, para oeste e depois para o sul), em [lng, lat] como o GeoJSON. */
const TRACADO: number[][] = [
  [-49.3, -16.7],
  [-49.305, -16.7004],
  [-49.31, -16.7015],
  [-49.314, -16.7035],
  [-49.3165, -16.7068],
  [-49.3175, -16.711],
  [-49.318, -16.716],
  [-49.3185, -16.721],
]
const comprimentoDoTracado = TRACADO.slice(1).reduce(
  (s, c, i) => s + distanciaM(TRACADO[i]!, c),
  0,
)
const PONTOS = reamostrar(TRACADO)

/** O marco como o banco grava: posição pela numeração e a distância no traçado do ponto mais perto. */
function marco(km: number, lat: number, lng: number, ctx: TrechoCtx) {
  const ini = Number(ctx.marcador_valor_inicial ?? 0)
  const posicao_m = (ctx.geometry_sentido === 'invertido' ? ini - km : km - ini) * 1000
  return { km, posicao_m, dist_m: Math.round(projetarNoTracado({ pontos: PONTOS }, lat, lng)!.dist_m * 100) / 100 }
}

const posicoesDeTeste = (c: number) => [0, 7.5, 123.4, 499.9, 1000, 1234.5, 1777, 2501.2, c - 30, c]

describe('eixoGps: ida e volta pela regra do mapa do web (erro < 2 m)', () => {
  it('sem marcos: posição = distância no traçado × comprimento ÷ distância do último ponto', () => {
    const eixo: EixoGeo = {
      pontos: PONTOS,
      marcos: [],
      comprimento_m: comprimentoDoTracado,
      geometry_comprimento_m: comprimentoDoTracado,
    }
    for (const pos of posicoesDeTeste(comprimentoDoTracado)) {
      const { lat, lng } = coordDaPosicao(TRACADO, pos)
      const p = projetarNoEixo(eixo, lat, lng)!
      expect(Math.abs(p.posicao_m - pos), `posição ${pos}`).toBeLessThan(2)
      expect(p.afastamento_m).toBeLessThan(2)
    }
  })

  for (const sentido of ['natural', 'invertido'] as const) {
    it(`com marcos de km, sentido ${sentido}: o km volta igual`, () => {
      const ctx: TrechoCtx = {
        unidade_espaco_padrao: 'km',
        marcador_valor_inicial: sentido === 'natural' ? 190 : 193.2,
        geometry_sentido: sentido,
        geometry_comprimento_m: comprimentoDoTracado,
      }
      // os marcos de km 190, 191, 192 e 193 postos pela regra do web
      const kms = [190, 191, 192, 193]
      const marcos = kms.map((km) => {
        const pos = (sentido === 'natural' ? km - 190 : 193.2 - km) * 1000
        const { lat, lng } = coordDaPosicao(TRACADO, pos)
        return marco(km, lat, lng, ctx)
      })
      const eixo: EixoGeo = {
        pontos: PONTOS,
        marcos: [...marcos].sort((a, b) => a.dist_m - b.dist_m),
        comprimento_m: comprimentoDoTracado,
        geometry_comprimento_m: comprimentoDoTracado,
      }
      for (const pos of posicoesDeTeste(comprimentoDoTracado)) {
        const { lat, lng } = coordDaPosicao(TRACADO, pos)
        const p = projetarNoEixo(eixo, lat, lng)!
        expect(Math.abs(p.posicao_m - pos), `posição ${pos}`).toBeLessThan(2)
        const km = metrosToMarcador(p.posicao_m, ctx)
        expect(Math.abs(km - metrosToMarcador(pos, ctx)) * 1000).toBeLessThan(2)
      }
    })
  }

  it('os marcos corrigem o km da placa: entre eles interpola, fora deles extrapola pelo par mais perto', () => {
    // a placa do km 191 está a 1.050 m do início do traçado e a do km 192 a 2.080 m
    const eixo: EixoGeo = {
      pontos: PONTOS,
      marcos: [
        { km: 190, dist_m: 0, posicao_m: 0 },
        { km: 191, dist_m: 1050, posicao_m: 1000 },
        { km: 192, dist_m: 2080, posicao_m: 2000 },
      ],
      comprimento_m: comprimentoDoTracado,
      geometry_comprimento_m: comprimentoDoTracado,
    }
    expect(posicaoPelaDistancia(eixo, 1050)).toBeCloseTo(1000, 6)
    expect(posicaoPelaDistancia(eixo, 525)).toBeCloseTo(500, 6)
    expect(posicaoPelaDistancia(eixo, 1565)).toBeCloseTo(1500, 6)
    // depois do último marco: a escala do último par (1.000 m de numeração em 1.030 m de traçado)
    expect(posicaoPelaDistancia(eixo, 2080 + 103)).toBeCloseTo(2100, 6)
    // um marco só: a escala do local a partir dele; posição sempre dentro do local
    const umMarco = { ...eixo, marcos: [{ km: 191, dist_m: 1050, posicao_m: 1000 }] }
    expect(posicaoPelaDistancia(umMarco, 1050)).toBeCloseTo(1000, 6)
    expect(posicaoPelaDistancia(umMarco, 0)).toBe(0)
    expect(posicaoPelaDistancia(eixo, 99999)).toBeCloseTo(comprimentoDoTracado, 6)
  })

  it('longe do eixo: o afastamento passa de 300 m e vira "longe da rodovia"', () => {
    const eixo: EixoGeo = { pontos: PONTOS, marcos: [], comprimento_m: null, geometry_comprimento_m: null }
    const perto = projetarNoEixo(eixo, -16.7012, -49.305)!
    const longe = projetarNoEixo(eixo, -16.69, -49.305)!
    expect(longeDaRodovia(perto)).toBe(false)
    expect(longe.afastamento_m).toBeGreaterThan(LONGE_DA_RODOVIA_M)
    expect(longeDaRodovia(longe)).toBe(true)
    expect(projetarNoEixo({ ...eixo, pontos: [] }, -16.7, -49.3)).toBeNull()
  })
})

// ── os eixos reais da conserva (BR-060 e BR-452 da 6.508) com os marcos de km reais ───────────────────────────────
// Gerado do banco local: `campo_eixos` depois de `trecho_marcos_salvar` com os marcos das placas (numa transação
// desfeita). `__fixtures__/eixos-br060-br452.json`.
type EixoReal = EixoDto & {
  nome: string
  /** as placas de km como vieram do KMZ: [km, lat, lng] */
  placas: [number, number, number][]
  marcador_valor_inicial: number
  unidade_espaco_padrao: 'km'
  lado_rotulos: Record<string, string>
}
const REAIS: EixoReal[] = JSON.parse(
  readFileSync(new URL('./__fixtures__/eixos-br060-br452.json', import.meta.url), 'utf8'),
)
const ctxReal = (e: EixoReal): TrechoCtx => ({
  unidade_espaco_padrao: 'km',
  marcador_valor_inicial: Number(e.marcador_valor_inicial),
  geometry_sentido: e.geometry_sentido,
  geometry_comprimento_m: e.comprimento_m,
})
const kmPeloCelular = (lat: number, lng: number) => {
  const r = eixoMaisPerto(REAIS, lat, lng)!
  return { nome: r.eixo.nome, afastamento: r.projecao.afastamento_m, km: metrosToMarcador(r.projecao.posicao_m, ctxReal(r.eixo)) }
}

describe('eixoGps: BR-060 e BR-452 reais', () => {
  it('o arquivo de teste tem os dois eixos, com o traçado a cada 50 m e os marcos das placas', () => {
    const [br060, br452] = REAIS
    expect([br060?.nome, br452?.nome]).toEqual(['BR-060', 'BR-452'])
    expect(br060!.pontos.length).toBeGreaterThan(4500)
    expect(br452!.pontos.length).toBeGreaterThan(3900)
    expect(br060!.marcos).toHaveLength(229)
    expect(br452!.marcos).toHaveLength(196)
  })

  /**
   * O km pelas placas, por uma conta que não usa o eixo: a placa mais perto da posição e a vizinha do lado dela,
   * projeção no segmento entre as duas (plano local). Confere a projeção no eixo + interpolação dos marcos.
   */
  function kmPelasPlacas(e: EixoReal, lat: number, lng: number): number {
    const placas = e.placas
    const c = Math.cos((lat * Math.PI) / 180)
    const xy = (la: number, ln: number) => [(ln - lng) * c, la - lat] as const
    const d = (p: (typeof placas)[number]) => Math.hypot(...xy(p[1], p[2]))
    let k = 0
    for (let i = 1; i < placas.length; i++) if (d(placas[i]!) < d(placas[k]!)) k = i
    const vizinhas = [placas[k - 1], placas[k + 1]].filter(Boolean) as typeof placas
    const v = vizinhas.sort((a, b) => d(a) - d(b))[0]!
    const [px, py] = xy(placas[k]![1], placas[k]![2])
    const [vx, vy] = xy(v[1], v[2])
    const t = (-px * (vx - px) + -py * (vy - py)) / ((vx - px) ** 2 + (vy - py) ** 2)
    return placas[k]![0] + t * (v[0] - placas[k]![0])
  }

  // As duas fotos de campo que o cliente mandou (a câmera deles carimba o km). O carimbo NÃO bate com as placas do
  // KMZ do próprio cliente: pelas placas, a foto "km 388,200" está no km 388,03 e a "km 184,650" no km 181,30 (a
  // 40 m da placa interpolada 181,3). O teste confere o app contra as placas (tolerância de 30 m) e mostra a
  // diferença para o carimbo; ela é do dado de aceite, não da conta (ver o relatório da etapa 1C).
  const FOTOS = [
    { nome: 'BR-060', lat: -17.824594, lng: -50.956719, carimbo: 388.2 },
    { nome: 'BR-452', lat: -18.3838563, lng: -49.34387268, carimbo: 184.65 },
  ]

  for (const f of FOTOS)
    it(`foto de campo ${f.nome} (carimbo km ${f.carimbo}): o eixo certo e o km das placas, erro < 30 m`, () => {
      const r = kmPeloCelular(f.lat, f.lng)
      const eixo = REAIS.find((e) => e.nome === f.nome)!
      const placas = kmPelasPlacas(eixo, f.lat, f.lng)
      const erroPlacas = Math.abs(r.km - placas) * 1000
      const erroCarimbo = Math.abs(r.km - f.carimbo) * 1000
      console.info(
        `[aceite] ${f.nome}: app km ${r.km.toFixed(3)} (a ${r.afastamento} m do eixo) · placas km ${placas.toFixed(3)} ` +
          `(diferença ${erroPlacas.toFixed(1)} m) · carimbo da câmera km ${f.carimbo.toFixed(3)} (diferença ${erroCarimbo.toFixed(1)} m)`,
      )
      expect(r.nome).toBe(f.nome)
      expect(r.afastamento).toBeLessThan(30)
      expect(erroPlacas).toBeLessThan(30)
    })

  it('sem marcos, o km pela distância no traçado erraria (o que os marcos corrigem)', () => {
    const semMarcos = REAIS.map((e) => ({ ...e, marcos: [] }))
    let pior = 0
    for (const e of semMarcos)
      for (const [km, lat, lng] of e.placas) {
        const p = projetarNoEixo(e, lat, lng)!
        pior = Math.max(pior, Math.abs(metrosToMarcador(p.posicao_m, ctxReal(e)) - km) * 1000)
      }
    console.info(`[aceite] sem os marcos, o km na placa erraria até ${pior.toFixed(0)} m`)
    expect(pior).toBeGreaterThan(50)
  })

  // o banco gravou a distância de cada marco projetando a placa (fn_eixo_projecoes); a projeção do app, no mesmo
  // ponto, tem de dar a mesma distância e, portanto, o km da placa
  it('a mesma projeção do banco: no ponto de cada uma das 425 placas, o km é o da placa', () => {
    let pior = 0
    for (const e of REAIS)
      for (const [km, lat, lng] of e.placas) {
        const p = projetarNoEixo(e, lat, lng)!
        pior = Math.max(pior, Math.abs(metrosToMarcador(p.posicao_m, ctxReal(e)) - km) * 1000)
      }
    console.info(`[aceite] com os marcos, o km no ponto de cada placa erra no máximo ${pior.toFixed(2)} m`)
    // a posição sai arredondada a 0,1 m
    expect(pior).toBeLessThan(0.1)
  })

  it('desempenho: escolher o eixo e projetar nos dois (≈ 8.500 pontos) é instantâneo', () => {
    const n = 500
    const t0 = performance.now()
    for (let i = 0; i < n; i++) eixoMaisPerto(REAIS, -17.5 - (i % 50) * 0.02, -50.5 + (i % 37) * 0.04)
    const ms = (performance.now() - t0) / n
    console.info(`[desempenho] ${ms.toFixed(3)} ms por posição (BR-060 + BR-452, ${REAIS.reduce((s, e) => s + e.pontos.length, 0)} pontos)`)
    expect(ms).toBeLessThan(20)
  })
})

// ── a volta: posição (metros internos) → ponto no mapa ("Abrir no mapa" do item de demanda) ─────────────────────────
describe('eixoGps: posição → lat/lng e de volta (ida e volta)', () => {
  /** distância entre dois pontos em metros (haversine) */
  const metros = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
    distanciaM([a.lng, a.lat], [b.lng, b.lat])

  it('sem marcos: o ponto da posição projeta de volta na mesma posição (erro < 1 m) e cai no eixo', () => {
    const eixo: EixoGeo = {
      pontos: PONTOS,
      marcos: [],
      comprimento_m: comprimentoDoTracado,
      geometry_comprimento_m: comprimentoDoTracado,
    }
    for (const pos of posicoesDeTeste(comprimentoDoTracado)) {
      const ponto = latLngDaPosicao(eixo, pos)!
      const volta = projetarNoEixo(eixo, ponto.lat, ponto.lng)!
      expect(Math.abs(volta.posicao_m - pos), `posição ${pos}`).toBeLessThan(1)
      expect(volta.afastamento_m).toBeLessThan(0.5)
      // e o ponto é o da regra do mapa do web (o mesmo lugar, a menos da reamostragem a cada 50 m)
      expect(metros(ponto, coordDaPosicao(TRACADO, pos))).toBeLessThan(2)
    }
  })

  for (const sentido of ['natural', 'invertido'] as const)
    it(`com marcos de km, sentido ${sentido}: distância ↔ posição são a mesma conta ao contrário`, () => {
      const ctx: TrechoCtx = {
        unidade_espaco_padrao: 'km',
        marcador_valor_inicial: sentido === 'natural' ? 190 : 193.2,
        geometry_sentido: sentido,
        geometry_comprimento_m: comprimentoDoTracado,
      }
      const marcos = [190, 191, 192, 193].map((km) => {
        const pos = (sentido === 'natural' ? km - 190 : 193.2 - km) * 1000
        const { lat, lng } = coordDaPosicao(TRACADO, pos)
        return marco(km, lat, lng, ctx)
      })
      const eixo: EixoGeo = {
        pontos: PONTOS,
        marcos: [...marcos].sort((a, b) => a.dist_m - b.dist_m),
        comprimento_m: comprimentoDoTracado,
        geometry_comprimento_m: comprimentoDoTracado,
      }
      for (const pos of posicoesDeTeste(comprimentoDoTracado)) {
        // nas duas pontas a ida prende a posição ao local (e a volta, a distância ao traçado): 10 cm de folga
        const folga = pos === 0 || pos === comprimentoDoTracado ? 0.1 : 1e-6
        expect(Math.abs(posicaoPelaDistancia(eixo, distanciaPelaPosicao(eixo, pos)) - pos)).toBeLessThan(folga)
        const ponto = latLngDaPosicao(eixo, pos)!
        expect(Math.abs(projetarNoEixo(eixo, ponto.lat, ponto.lng)!.posicao_m - pos), `posição ${pos}`).toBeLessThan(1)
      }
    })

  it('um marco só e as pontas: a posição fica dentro do local e o ponto dentro do traçado', () => {
    const eixo: EixoGeo = {
      pontos: PONTOS,
      marcos: [{ km: 191, dist_m: 1050, posicao_m: 1000 }],
      comprimento_m: comprimentoDoTracado,
      geometry_comprimento_m: comprimentoDoTracado,
    }
    expect(distanciaPelaPosicao(eixo, 1000)).toBeCloseTo(1050, 6)
    // antes do início do local: a posição 0, que é onde a ida chega
    expect(posicaoPelaDistancia(eixo, distanciaPelaPosicao(eixo, -50))).toBeCloseTo(0, 6)
    const fim = latLngDaPosicao(eixo, 1e9)!
    const ultimo = PONTOS[PONTOS.length - 1]!
    expect(metros(fim, { lat: ultimo[0], lng: ultimo[1] })).toBeLessThan(0.01)
    expect(latLngDaPosicao({ ...eixo, pontos: [] }, 100)).toBeNull()
  })

  it('BR-060 e BR-452 reais: no km de cada uma das 425 placas, o ponto do mapa fica onde a placa projeta no eixo', () => {
    let piorPosicao = 0
    let piorPonto = 0
    for (const e of REAIS)
      for (const [, lat, lng] of e.placas) {
        const p = projetarNoEixo(e, lat, lng)!
        const ponto = latLngDaPosicao(e, p.posicao_m)!
        const volta = projetarNoEixo(e, ponto.lat, ponto.lng)!
        piorPosicao = Math.max(piorPosicao, Math.abs(volta.posicao_m - p.posicao_m))
        // o ponto do mapa está no eixo, à distância da placa igual ao afastamento dela
        piorPonto = Math.max(piorPonto, Math.abs(metros(ponto, { lat, lng }) - p.afastamento_m))
      }
    console.info(`[ida e volta] placas reais: posição volta com erro máximo de ${piorPosicao.toFixed(2)} m; ponto do mapa a ${piorPonto.toFixed(2)} m do pé da placa no eixo`)
    expect(piorPosicao).toBeLessThan(1)
    expect(piorPonto).toBeLessThan(2)
  })
})
