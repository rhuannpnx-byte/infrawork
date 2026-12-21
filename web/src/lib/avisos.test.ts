import { describe, expect, it } from 'vitest'
import { textoDaFalta } from './avisos'

describe('textoDaFalta', () => {
  it('um campo: a frase dele, com ponto final', () => {
    expect(textoDaFalta(['Escolha o serviço.'])).toBe('Escolha o serviço.')
    expect(textoDaFalta(['Escolha o lado'])).toBe('Escolha o lado.')
  })

  it('vários campos: o primeiro e quantos mais faltam', () => {
    expect(textoDaFalta(['Escolha o serviço.', 'Informe a quantidade.'])).toBe(
      'Escolha o serviço. Falta mais 1 campo.'
    )
    expect(textoDaFalta(['Escolha o serviço.', 'Informe a quantidade.', 'Escolha o lado.'])).toBe(
      'Escolha o serviço. Faltam mais 2 campos.'
    )
  })

  it('sem frase: o texto genérico', () => {
    expect(textoDaFalta([])).toBe('Preencha os campos marcados.')
  })
})
