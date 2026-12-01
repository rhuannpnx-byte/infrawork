import { describe, expect, it } from 'vitest'
import {
  CAMPOS_DA_MEDIDA,
  MODOS_MEDICAO,
  calcularMedida,
  desvioGps,
  quantidadeDigitada
} from './calculo'

describe('calcularMedida', () => {
  it('extensão × largura: área em hectares, pelas posições', () => {
    const r = calcularMedida({
      modo: 'extensao_largura',
      fator: 0.0001,
      posicao_inicio_m: 500,
      posicao_fim_m: 1200,
      largura_m: 4,
      quantidade: 999
    })
    expect(r).toEqual({ comprimento_m: 700, area_m2: 2800, volume_m3: null, quantidade: 0.28 })
  })

  it('extensão × largura: a ordem das posições não importa', () => {
    const a = calcularMedida({
      modo: 'extensao_largura',
      fator: 0.0001,
      posicao_inicio_m: 1200,
      posicao_fim_m: 500,
      largura_m: 4
    })
    expect(a.quantidade).toBe(0.28)
  })

  it('dimensões: toneladas com fator 2,4', () => {
    const r = calcularMedida({
      modo: 'dimensoes',
      fator: 2.4,
      comprimento_m: 3,
      largura_m: 1.2,
      espessura_m: 0.05
    })
    expect(r.comprimento_m).toBe(3)
    expect(r.area_m2).toBe(3.6)
    expect(r.volume_m3).toBe(0.18)
    expect(r.quantidade).toBe(0.432)
  })

  it('dimensões: as posições não entram na conta', () => {
    const r = calcularMedida({
      modo: 'dimensoes',
      fator: 1,
      comprimento_m: 2,
      largura_m: 2,
      espessura_m: 0.1,
      posicao_inicio_m: 0,
      posicao_fim_m: 5000
    })
    expect(r.quantidade).toBe(0.4)
  })

  it('extensão: metros e quilômetros', () => {
    expect(
      calcularMedida({ modo: 'extensao', posicao_inicio_m: 1000, posicao_fim_m: 1350 }).quantidade
    ).toBe(350)
    expect(
      calcularMedida({
        modo: 'extensao',
        fator: 0.001,
        posicao_inicio_m: 1000,
        posicao_fim_m: 1350
      }).quantidade
    ).toBe(0.35)
  })

  it('contagem e quantidade: a digitada, com 4 casas', () => {
    expect(calcularMedida({ modo: 'contagem', quantidade: 7, fator: 2.4 }).quantidade).toBe(7)
    expect(calcularMedida({ modo: 'quantidade', quantidade: 12.34565 }).quantidade).toBe(12.3457)
    expect(calcularMedida({ modo: 'quantidade' }).quantidade).toBeNull()
  })

  it('arredonda as medidas como o banco guarda antes de multiplicar', () => {
    // largura 4,0005 → 4,001; 100 × 4,001 = 400,1 m²
    const r = calcularMedida({
      modo: 'extensao_largura',
      posicao_inicio_m: 0,
      posicao_fim_m: 100,
      largura_m: 4.0005
    })
    expect(r.area_m2).toBe(400.1)
    expect(r.quantidade).toBe(400.1)
    // espessura com 4 casas: 0,03755 → 0,0376
    expect(
      calcularMedida({
        modo: 'dimensoes',
        comprimento_m: 10,
        largura_m: 1,
        espessura_m: 0.03755
      }).quantidade
    ).toBe(0.376)
  })

  it('quantidade com 4 casas, meio para cima', () => {
    // 0,5 m × 0,0001 = 0,00005 ha → 0,0001
    expect(
      calcularMedida({
        modo: 'extensao',
        fator: 0.0001,
        posicao_inicio_m: 0,
        posicao_fim_m: 0.5
      }).quantidade
    ).toBe(0.0001)
    // 0,4 m × 0,0001 = 0,00004 → 0
    expect(
      calcularMedida({
        modo: 'extensao',
        fator: 0.0001,
        posicao_inicio_m: 0,
        posicao_fim_m: 0.4
      }).quantidade
    ).toBe(0)
  })

  it('sem erro de ponto flutuante', () => {
    // 0,1 × 0,2 × 0,3 em binário daria 0,006000000000000001
    const r = calcularMedida({
      modo: 'dimensoes',
      comprimento_m: 0.1,
      largura_m: 0.2,
      espessura_m: 0.3
    })
    expect(r.volume_m3).toBe(0.006)
    expect(r.quantidade).toBe(0.006)
  })

  it('falta medida: quantidade nula', () => {
    expect(
      calcularMedida({ modo: 'extensao_largura', posicao_inicio_m: 0, posicao_fim_m: 100 })
        .quantidade
    ).toBeNull()
    expect(
      calcularMedida({ modo: 'extensao', posicao_inicio_m: 100, posicao_fim_m: 100 }).quantidade
    ).toBeNull()
    expect(
      calcularMedida({ modo: 'dimensoes', comprimento_m: 3, largura_m: 1.2 }).quantidade
    ).toBeNull()
    expect(
      calcularMedida({ modo: 'dimensoes', comprimento_m: 3, largura_m: 0, espessura_m: 0.05 })
        .quantidade
    ).toBeNull()
  })

  it('fator ausente ou inválido vale 1', () => {
    for (const fator of [undefined, null, 0, -2])
      expect(
        calcularMedida({ modo: 'extensao', fator, posicao_inicio_m: 0, posicao_fim_m: 10 })
          .quantidade
      ).toBe(10)
  })
})

describe('formas de medir', () => {
  it('toda forma tem os campos do formulário', () => {
    for (const m of MODOS_MEDICAO) {
      expect(CAMPOS_DA_MEDIDA[m]).toBeDefined()
      expect(CAMPOS_DA_MEDIDA[m].quantidade).toBe(quantidadeDigitada(m))
    }
  })
})

describe('desvioGps', () => {
  it('maior diferença entre a posição do lançamento e a do celular', () => {
    expect(desvioGps(500, 1200, 520, 1190)).toBe(20)
  })
  it('vale o melhor pareamento (início e fim trocados)', () => {
    expect(desvioGps(500, 1200, 1190, 520)).toBe(20)
  })
  it('só uma ponta com posição do celular', () => {
    expect(desvioGps(500, 1200, null, 1500)).toBe(300)
    expect(desvioGps(4000, null, 4012.5, null)).toBe(12.5)
  })
  it('sem posição do celular ou sem posição do lançamento: nulo', () => {
    expect(desvioGps(500, 1200, null, null)).toBeNull()
    expect(desvioGps(null, null, 500, 1200)).toBeNull()
  })
})
