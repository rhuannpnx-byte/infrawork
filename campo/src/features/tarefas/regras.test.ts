import { describe, expect, it } from 'vitest'
import { TEXTO_DO_ENVIO, envioDaTarefa, oQueFaltaParaConcluir } from './regras'

describe('oQueFaltaParaConcluir', () => {
  it('pede a produção e a foto quando não há nenhuma', () => {
    expect(oQueFaltaParaConcluir({ producoes: 0, fotos: 0, lancaProducao: true })).toBe(
      'Falta lançar a produção e tirar a foto',
    )
  })
  it('pede só o que falta', () => {
    expect(oQueFaltaParaConcluir({ producoes: 0, fotos: 2, lancaProducao: true })).toBe(
      'Falta lançar a produção',
    )
    expect(oQueFaltaParaConcluir({ producoes: 1, fotos: 0, lancaProducao: true })).toBe(
      'Falta tirar a foto',
    )
  })
  it('libera com uma produção e uma foto', () => {
    expect(oQueFaltaParaConcluir({ producoes: 1, fotos: 1, lancaProducao: true })).toBeNull()
    expect(oQueFaltaParaConcluir({ producoes: 3, fotos: 4, lancaProducao: true })).toBeNull()
  })
  it('não pede a produção na obra em que ela é lançada em outro sistema', () => {
    expect(oQueFaltaParaConcluir({ producoes: 0, fotos: 1, lancaProducao: false })).toBeNull()
    expect(oQueFaltaParaConcluir({ producoes: 0, fotos: 0, lancaProducao: false })).toBe(
      'Falta tirar a foto',
    )
  })
})

describe('envioDaTarefa', () => {
  it('diz enviado quando nada espera, enviando com rede e guardado sem rede', () => {
    expect(envioDaTarefa(0, false)).toBe('enviado')
    expect(envioDaTarefa(2, true)).toBe('enviando')
    expect(envioDaTarefa(1, false)).toBe('guardado')
    expect(TEXTO_DO_ENVIO.guardado).toMatch(/quando tiver internet/)
  })
})
