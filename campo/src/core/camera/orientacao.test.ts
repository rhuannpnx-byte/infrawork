import { describe, expect, it, vi } from 'vitest'
import {
  desenharGirado,
  dimensoesGiradas,
  giroDaFoto,
  giroDaTela,
  giroDoAparelho,
  giroDoIcone,
} from './orientacao'

describe('giro do aparelho pelo sensor', () => {
  it('em pé, deitado para cada lado e de cabeça para baixo', () => {
    expect(giroDoAparelho(90, 0)).toBe(0)
    // o lado direito do aparelho para cima (girado para a esquerda)
    expect(giroDoAparelho(0, -90)).toBe(90)
    // o lado esquerdo para cima (girado para a direita)
    expect(giroDoAparelho(0, 90)).toBe(270)
    expect(giroDoAparelho(-90, 0)).toBe(180)
  })

  it('segurando o celular um pouco inclinado para trás, como quem fotografa', () => {
    expect(giroDoAparelho(70, 5)).toBe(0)
    expect(giroDoAparelho(10, -75)).toBe(90)
    expect(giroDoAparelho(-8, 80)).toBe(270)
  })

  it('deitado na mesa ou apontado para o chão: fica o giro que estava', () => {
    expect(giroDoAparelho(2, 3, 90)).toBe(90)
    expect(giroDoAparelho(178, 4, 270)).toBe(270)
    expect(giroDoAparelho(5, -10, 0)).toBe(0)
  })

  it('na diagonal não fica alternando: só troca depois de passar da metade com folga', () => {
    // 50° para o lado, vindo de em pé: ainda em pé
    expect(giroDoAparelho(40, -50, 0)).toBe(0)
    // os mesmos 50°, vindo de deitado: continua deitado
    expect(giroDoAparelho(40, -50, 90)).toBe(90)
    // passou dos 55°: troca
    expect(giroDoAparelho(25, -65, 0)).toBe(90)
  })

  it('sem leitura do sensor, fica o giro que estava', () => {
    expect(giroDoAparelho(null, null, 90)).toBe(90)
    expect(giroDoAparelho(undefined, 10)).toBe(0)
    expect(giroDoAparelho(Number.NaN, 0, 270)).toBe(270)
  })
})

describe('giro da foto', () => {
  it('tela travada em pé: a foto gira o que o aparelho girou', () => {
    expect(giroDaFoto(0, 0, 'environment')).toBe(0)
    expect(giroDaFoto(90, 0, 'environment')).toBe(90)
    expect(giroDaFoto(270, 0, 'environment')).toBe(270)
    expect(giroDaFoto(180, 0, 'environment')).toBe(180)
  })

  it('tela que girou junto com o aparelho: o quadro já vem certo', () => {
    expect(giroDaFoto(90, 90, 'environment')).toBe(0)
    expect(giroDaFoto(270, 270, 'user')).toBe(0)
  })

  it('câmera da frente: o quadro é o espelho, o giro vai para o outro lado', () => {
    expect(giroDaFoto(90, 0, 'user')).toBe(270)
    expect(giroDaFoto(270, 0, 'user')).toBe(90)
    expect(giroDaFoto(180, 0, 'user')).toBe(180)
    expect(giroDaFoto(0, 0, 'user')).toBe(0)
  })

  it('giro da tela e do ícone', () => {
    expect(giroDaTela(90)).toBe(90)
    expect(giroDaTela(-90)).toBe(270)
    expect(giroDaTela(undefined)).toBe(0)
    expect(giroDoIcone(90, 0)).toBe(90)
    expect(giroDoIcone(90, 90)).toBe(0)
  })
})

describe('desenho girado', () => {
  it('a foto deitada troca a largura pela altura', () => {
    expect(dimensoesGiradas(1440, 1920, 0)).toEqual({ largura: 1440, altura: 1920 })
    expect(dimensoesGiradas(1440, 1920, 90)).toEqual({ largura: 1920, altura: 1440 })
    expect(dimensoesGiradas(1440, 1920, 180)).toEqual({ largura: 1440, altura: 1920 })
    expect(dimensoesGiradas(1440, 1920, 270)).toEqual({ largura: 1920, altura: 1440 })
  })

  /** Onde um ponto do quadro vai parar no canvas, pela mesma transformação que o canvas aplica. */
  function destino(
    giro: 0 | 90 | 180 | 270,
    x: number,
    y: number,
    w: number,
    h: number,
  ): [number, number] {
    let tx = 0
    let ty = 0
    let ang = 0
    const ctx = {
      translate: (a: number, b: number) => {
        tx = a
        ty = b
      },
      rotate: (a: number) => {
        ang = a
      },
      drawImage: vi.fn(),
    }
    desenharGirado(ctx as never, {} as CanvasImageSource, w, h, giro)
    expect(ctx.drawImage).toHaveBeenCalledWith({}, 0, 0, w, h)
    const rx = x * Math.cos(ang) - y * Math.sin(ang) + tx
    const ry = x * Math.sin(ang) + y * Math.cos(ang) + ty
    return [Math.round(rx), Math.round(ry)]
  }

  it('aparelho deitado para a esquerda: o lado direito do quadro vira o topo da foto', () => {
    // canto superior direito do quadro (w, 0) → canto superior esquerdo da foto
    expect(destino(90, 4, 0, 4, 3)).toEqual([0, 0])
    // canto inferior direito (w, h) → canto superior direito
    expect(destino(90, 4, 3, 4, 3)).toEqual([3, 0])
  })

  it('aparelho deitado para a direita: o lado esquerdo do quadro vira o topo da foto', () => {
    expect(destino(270, 0, 3, 4, 3)).toEqual([0, 0])
    expect(destino(270, 0, 0, 4, 3)).toEqual([3, 0])
  })

  it('de cabeça para baixo e em pé', () => {
    expect(destino(180, 4, 3, 4, 3)).toEqual([0, 0])
    expect(destino(0, 4, 3, 4, 3)).toEqual([4, 3])
  })
})
