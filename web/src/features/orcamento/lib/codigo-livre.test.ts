import { describe, expect, it } from 'vitest'
import { proximoCodigoLivre } from './codigo-livre'

describe('próximo código livre da composição copiada', () => {
  it('mantém o código quando está livre no destino', () => {
    expect(proximoCodigoLivre('02.03.05', new Set(['01']))).toBe('02.03.05')
  })

  it('avança no mesmo nível, com a mesma largura', () => {
    expect(proximoCodigoLivre('02.03.05', new Set(['02.03.05', '02.03.06']))).toBe('02.03.07')
    expect(proximoCodigoLivre('7', new Set(['7']))).toBe('8')
    expect(proximoCodigoLivre('09', new Set(['09']))).toBe('10')
  })

  it('avança o número do código gerado pelo sistema', () => {
    expect(proximoCodigoLivre('IMP-007', new Set(['IMP-007', 'IMP-008']))).toBe('IMP-009')
  })

  it('sem vaga no nível ou com código fora do padrão, não sugere', () => {
    expect(proximoCodigoLivre('01.999', new Set(['01.999']))).toBeNull()
    expect(proximoCodigoLivre('ABC', new Set(['ABC']))).toBeNull()
  })
})
