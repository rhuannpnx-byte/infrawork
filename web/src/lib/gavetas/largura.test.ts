import { describe, expect, it } from 'vitest'
import { larguraArrastada, limitarLargura } from './largura'

describe('larguraArrastada', () => {
  it('gaveta à direita cresce quando a borda vai para a esquerda', () => {
    expect(larguraArrastada(420, -100, 'direita')).toBe(520)
    expect(larguraArrastada(420, 60, 'direita')).toBe(360)
  })
  it('gaveta à esquerda cresce quando a borda vai para a direita', () => {
    expect(larguraArrastada(320, 80, 'esquerda')).toBe(400)
  })
})

describe('limitarLargura', () => {
  it('fica entre o mínimo e o máximo', () => {
    expect(limitarLargura(100, 280, 1200)).toBe(280)
    expect(limitarLargura(5000, 280, 1200)).toBe(1200)
    expect(limitarLargura(640.4, 280, 1200)).toBe(640)
  })
  it('em tela estreita (máximo abaixo do mínimo) vale o mínimo', () => {
    expect(limitarLargura(500, 280, 200)).toBe(280)
  })
})
