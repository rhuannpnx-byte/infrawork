import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { guardarPosicao, pushPosicoesOutbox, config } = vi.hoisted(() => ({
  guardarPosicao: vi.fn(async () => {}),
  pushPosicoesOutbox: vi.fn(async () => ({
    enviadas: 0,
    aceitas: 0,
    recusadas: 0,
    obrasRecusadas: [] as string[],
  })),
  config: {
    guardada: null as null | { ligado: boolean; intervaloS: number; distanciaM: number; lidoEm: number },
    doServidor: null as null | { ligado: boolean; intervaloS: number; distanciaM: number; lidoEm: number },
    atualizar: vi.fn(),
  },
}))
vi.mock('@/core/sync/posicaoSync', () => ({ guardarPosicao, pushPosicoesOutbox }))
vi.mock('./posicaoConfig', () => ({
  configGuardada: () => config.guardada,
  configVelha: (c: { lidoEm: number } | null, agora: number, validade = 6 * 3_600_000) =>
    !c || agora - c.lidoEm >= validade,
  atualizarConfig: config.atualizar,
}))
vi.mock('./aparelho', () => ({ aparelhoId: () => 'aparelho-1' }))
vi.mock('@/lib/uuidv7', () => {
  let n = 0
  return { uuidv7: () => `uuid-${++n}` }
})

import { iniciarColetaDePosicao } from './posicaoColetor'

const T0 = Date.UTC(2026, 11, 12, 12, 0, 0)
/** cerca de 100 m de latitude */
const GRAU_100M = 0.0009

/** o GPS do navegador, de mentira: o teste entrega as leituras */
const gps = {
  ouvinte: null as null | ((p: GeolocationPosition) => void),
  watchPosition: vi.fn(
    (ok: (p: GeolocationPosition) => void, _erro?: () => void, _opcoes?: PositionOptions) => {
      gps.ouvinte = ok
      return 7
    },
  ),
  clearWatch: vi.fn(() => {
    gps.ouvinte = null
  }),
  getCurrentPosition: vi.fn(),
}
const tela = {
  visibilityState: 'visible' as 'visible' | 'hidden',
  ouvintes: new Map<string, () => void>(),
  addEventListener: (e: string, f: () => void) => void tela.ouvintes.set(e, f),
  removeEventListener: (e: string) => void tela.ouvintes.delete(e),
}
const janela = {
  ouvintes: new Map<string, () => void>(),
  addEventListener: (e: string, f: () => void) => void janela.ouvintes.set(e, f),
  removeEventListener: (e: string) => void janela.ouvintes.delete(e),
}

const leitura = (dLat = 0, precisao = 8): GeolocationPosition =>
  ({
    timestamp: Date.now(),
    coords: { latitude: -16.5 + dLat, longitude: -49.3, accuracy: precisao, speed: null, heading: null },
  }) as unknown as GeolocationPosition

/** deixa as promessas pendentes andarem */
const assentar = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

const LIGADA = { ligado: true, intervaloS: 60, distanciaM: 100, lidoEm: T0 }

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  vi.stubGlobal('navigator', { onLine: true, geolocation: gps })
  vi.stubGlobal('document', tela)
  vi.stubGlobal('window', janela)
  tela.visibilityState = 'visible'
  tela.ouvintes.clear()
  janela.ouvintes.clear()
  gps.ouvinte = null
  gps.watchPosition.mockClear()
  gps.clearWatch.mockClear()
  gps.getCurrentPosition.mockReset()
  guardarPosicao.mockClear()
  pushPosicoesOutbox.mockClear()
  config.guardada = { ...LIGADA }
  config.doServidor = { ...LIGADA }
  config.atualizar.mockReset()
  config.atualizar.mockImplementation(async () => config.doServidor)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a coleta da posição do aparelho', () => {
  it('na obra que registra, liga o GPS e guarda a primeira leitura com a conta, a obra e o aparelho', async () => {
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    expect(gps.watchPosition).toHaveBeenCalledTimes(1)
    expect(gps.watchPosition.mock.calls[0]![2]).toMatchObject({ enableHighAccuracy: true })
    gps.ouvinte!(leitura())
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(1)
    expect(guardarPosicao).toHaveBeenCalledWith({
      id: expect.stringMatching(/^uuid-/),
      userId: 'u1',
      obraId: 'o1',
      aparelhoId: 'aparelho-1',
      em: T0,
      lat: -16.5,
      lng: -49.3,
      precisaoM: 8,
      velocidadeMs: null,
      rumo: null,
    })
    parar()
  })

  it('guarda uma posição a cada minuto ou a cada 100 m, não a cada leitura', async () => {
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    gps.ouvinte!(leitura())
    // 10 s depois, 50 m adiante: ainda não
    vi.setSystemTime(T0 + 10_000)
    gps.ouvinte!(leitura(GRAU_100M / 2))
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(1)
    // 20 s depois da primeira, 100 m adiante: entra
    vi.setSystemTime(T0 + 20_000)
    gps.ouvinte!(leitura(GRAU_100M))
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(2)
    // parado: 59 s depois não, 60 s depois sim
    vi.setSystemTime(T0 + 79_000)
    gps.ouvinte!(leitura(GRAU_100M))
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(2)
    vi.setSystemTime(T0 + 80_000)
    gps.ouvinte!(leitura(GRAU_100M))
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(3)
    parar()
  })

  it('com rede, a posição sobe logo depois de guardada (um envio a cada 20 s no máximo)', async () => {
    const levou = { enviadas: 1, aceitas: 1, recusadas: 0, obrasRecusadas: [] as string[] }
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    await assentar()
    // ao abrir, manda o que tinha ficado na fila (aqui, nada)
    expect(pushPosicoesOutbox).toHaveBeenCalledTimes(1)
    // a primeira posição, logo depois, não espera os 20 s: o envio da fila vazia não conta
    pushPosicoesOutbox.mockResolvedValueOnce(levou)
    vi.setSystemTime(T0 + 1_000)
    gps.ouvinte!(leitura())
    await assentar()
    expect(pushPosicoesOutbox).toHaveBeenCalledTimes(2)
    // em movimento rápido: posição nova 6 s depois é guardada, o envio espera
    vi.setSystemTime(T0 + 7_000)
    gps.ouvinte!(leitura(2 * GRAU_100M))
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(2)
    expect(pushPosicoesOutbox).toHaveBeenCalledTimes(2)
    // passados 20 s do envio que levou posição, a próxima sobe
    vi.setSystemTime(T0 + 22_000)
    gps.ouvinte!(leitura(4 * GRAU_100M))
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(3)
    expect(pushPosicoesOutbox).toHaveBeenCalledTimes(3)
    parar()
  })

  it('sem rede, guarda na fila e não tenta enviar; quando a rede volta, envia na hora', async () => {
    vi.stubGlobal('navigator', { onLine: false, geolocation: gps })
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    gps.ouvinte!(leitura())
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(1)
    expect(pushPosicoesOutbox).not.toHaveBeenCalled()
    vi.stubGlobal('navigator', { onLine: true, geolocation: gps })
    janela.ouvintes.get('online')!()
    await assentar()
    expect(pushPosicoesOutbox).toHaveBeenCalledTimes(1)
    parar()
  })

  it('na obra que não registra, o GPS nem é ligado e nada é guardado', async () => {
    config.guardada = null
    config.doServidor = { ...LIGADA, ligado: false }
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    await assentar()
    expect(config.atualizar).toHaveBeenCalledWith('u1', 'o1')
    expect(gps.watchPosition).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(gps.watchPosition).not.toHaveBeenCalled()
    expect(gps.getCurrentPosition).not.toHaveBeenCalled()
    expect(guardarPosicao).not.toHaveBeenCalled()
    parar()
  })

  it('sem resposta guardada, começa a coletar quando o servidor diz que a obra registra', async () => {
    config.guardada = null
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    expect(gps.watchPosition).not.toHaveBeenCalled()
    await assentar()
    expect(gps.watchPosition).toHaveBeenCalledTimes(1)
    parar()
  })

  it('o servidor recusa a posição da obra: confere de novo e para de coletar', async () => {
    pushPosicoesOutbox.mockResolvedValueOnce({ enviadas: 0, aceitas: 0, recusadas: 0, obrasRecusadas: [] })
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    await assentar()
    expect(gps.watchPosition).toHaveBeenCalledTimes(1)
    config.doServidor = { ...LIGADA, ligado: false }
    pushPosicoesOutbox.mockResolvedValueOnce({ enviadas: 1, aceitas: 0, recusadas: 1, obrasRecusadas: ['o1'] })
    vi.setSystemTime(T0 + 30_000)
    gps.ouvinte!(leitura())
    await assentar()
    await assentar()
    expect(config.atualizar).toHaveBeenCalled()
    expect(gps.clearWatch).toHaveBeenCalledWith(7)
    parar()
  })

  it('com o app fora da tela o GPS é desligado; de volta, recomeça', async () => {
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    tela.visibilityState = 'hidden'
    tela.ouvintes.get('visibilitychange')!()
    expect(gps.clearWatch).toHaveBeenCalledWith(7)
    // fora da tela o relógio não pede leitura
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(gps.getCurrentPosition).not.toHaveBeenCalled()
    tela.visibilityState = 'visible'
    tela.ouvintes.get('visibilitychange')!()
    expect(gps.watchPosition).toHaveBeenCalledTimes(2)
    parar()
  })

  it('parado, sem o GPS avisar, pede uma leitura quando o minuto passa', async () => {
    gps.getCurrentPosition.mockImplementation((ok: (p: GeolocationPosition) => void) => ok(leitura()))
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    gps.ouvinte!(leitura())
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(45_000)
    expect(gps.getCurrentPosition).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(gps.getCurrentPosition).toHaveBeenCalledTimes(1)
    expect(guardarPosicao).toHaveBeenCalledTimes(2)
    parar()
  })

  it('parado, o GPS devolve a mesma leitura já guardada: vale como a posição de agora', async () => {
    const primeira = leitura()
    gps.getCurrentPosition.mockImplementation((ok: (p: GeolocationPosition) => void) => ok(primeira))
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    gps.ouvinte!(primeira)
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(gps.getCurrentPosition).toHaveBeenCalledTimes(1)
    expect(guardarPosicao).toHaveBeenCalledTimes(2)
    expect((guardarPosicao.mock.calls[1] as unknown[])[0]).toMatchObject({ em: T0 + 60_000, lat: -16.5 })
    // a mesma leitura entregue pelo acompanhamento (não pedida) não vira posição nova
    gps.ouvinte!(primeira)
    await assentar()
    expect(guardarPosicao).toHaveBeenCalledTimes(2)
    parar()
  })

  it('ao encerrar (saiu da conta, trocou de obra), desliga o GPS e o relógio', async () => {
    const parar = iniciarColetaDePosicao({ userId: 'u1', obraId: 'o1' })
    parar()
    expect(gps.clearWatch).toHaveBeenCalledWith(7)
    expect(tela.ouvintes.size).toBe(0)
    expect(janela.ouvintes.size).toBe(0)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(gps.getCurrentPosition).not.toHaveBeenCalled()
  })
})
