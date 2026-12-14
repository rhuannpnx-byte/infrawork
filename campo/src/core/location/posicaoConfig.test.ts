import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { posicaoConfig } = vi.hoisted(() => ({ posicaoConfig: vi.fn() }))
vi.mock('@/core/api/endpoints', () => ({ catalogEndpoints: { posicaoConfig } }))

import { VALIDADE_MS, atualizarConfig, configGuardada, configVelha } from './posicaoConfig'

const AGORA = Date.UTC(2026, 11, 12, 12, 0, 0)

beforeEach(() => {
  const guardado = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  })
  vi.useFakeTimers()
  vi.setSystemTime(AGORA)
  posicaoConfig.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a configuração da posição do aparelho', () => {
  it('sem resposta guardada, a obra não registra', () => {
    expect(configGuardada('u1', 'o1')).toBeNull()
    expect(configVelha(null, AGORA)).toBe(true)
  })

  it('guarda a resposta do servidor por conta e obra', async () => {
    posicaoConfig.mockResolvedValue({ ligado: true, intervalo_s: 60, distancia_m: 100 })
    expect(await atualizarConfig('u1', 'o1')).toEqual({
      ligado: true,
      intervaloS: 60,
      distanciaM: 100,
      lidoEm: AGORA,
    })
    expect(posicaoConfig).toHaveBeenCalledWith('o1')
    expect(configGuardada('u1', 'o1')?.ligado).toBe(true)
    // outra conta no mesmo aparelho, outra obra: nada guardado
    expect(configGuardada('u2', 'o1')).toBeNull()
    expect(configGuardada('u1', 'o2')).toBeNull()
  })

  it('sem rede, vale o que estava guardado', async () => {
    posicaoConfig.mockResolvedValueOnce({ ligado: true, intervalo_s: 60, distancia_m: 100 })
    await atualizarConfig('u1', 'o1')
    posicaoConfig.mockRejectedValueOnce(new Error('Sem conexão com o servidor'))
    expect((await atualizarConfig('u1', 'o1'))?.ligado).toBe(true)
    // e sem nada guardado, continua sem registrar
    posicaoConfig.mockRejectedValueOnce(new Error('Sem conexão com o servidor'))
    expect(await atualizarConfig('u9', 'o1')).toBeNull()
  })

  it('o servidor desligou: a coleta para na próxima conferência', async () => {
    posicaoConfig.mockResolvedValueOnce({ ligado: true, intervalo_s: 60, distancia_m: 100 })
    await atualizarConfig('u1', 'o1')
    posicaoConfig.mockResolvedValueOnce({ ligado: false, intervalo_s: 60, distancia_m: 100 })
    expect((await atualizarConfig('u1', 'o1'))?.ligado).toBe(false)
    expect(configGuardada('u1', 'o1')?.ligado).toBe(false)
  })

  it('intervalo e distância ficam dentro de limites seguros', async () => {
    posicaoConfig.mockResolvedValue({ ligado: true, intervalo_s: 1, distancia_m: 999_999 })
    expect(await atualizarConfig('u1', 'o1')).toMatchObject({ intervaloS: 15, distanciaM: 5000 })
    posicaoConfig.mockResolvedValue({ ligado: true })
    expect(await atualizarConfig('u1', 'o1')).toMatchObject({ intervaloS: 60, distanciaM: 100 })
  })

  it('a resposta vale seis horas', async () => {
    posicaoConfig.mockResolvedValue({ ligado: true, intervalo_s: 60, distancia_m: 100 })
    const c = await atualizarConfig('u1', 'o1')
    expect(configVelha(c, AGORA + VALIDADE_MS - 1)).toBe(false)
    expect(configVelha(c, AGORA + VALIDADE_MS)).toBe(true)
  })
})
