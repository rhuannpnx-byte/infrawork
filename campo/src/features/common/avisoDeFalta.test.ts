import { describe, expect, it } from 'vitest'
import { textoDaFalta } from './avisoDeFalta'

describe('textoDaFalta', () => {
  it('um campo: a frase dele', () => {
    expect(textoDaFalta(['Informe a quantidade executada.'])).toBe(
      'Informe a quantidade executada.',
    )
  })

  it('põe o ponto final quando falta', () => {
    expect(textoDaFalta(['Escolha o lado'])).toBe('Escolha o lado.')
  })

  it('vários campos: o primeiro e quantos mais faltam', () => {
    expect(
      textoDaFalta(['Informe a quantidade executada.', 'Escolha o local: este serviço exige.']),
    ).toBe('Informe a quantidade executada. Falta mais 1 campo.')
    expect(textoDaFalta(['Informe o km inicial.', 'Informe o km final.', 'Escolha o lado.'])).toBe(
      'Informe o km inicial. Faltam mais 2 campos.',
    )
  })

  it('a mesma frase repetida conta uma vez', () => {
    expect(textoDaFalta(['Informe a largura.', 'Informe a largura.'])).toBe('Informe a largura.')
  })

  it('sem frase: o texto genérico', () => {
    expect(textoDaFalta([])).toBe('Preencha os campos marcados.')
    expect(textoDaFalta(['', '  '])).toBe('Preencha os campos marcados.')
  })
})
