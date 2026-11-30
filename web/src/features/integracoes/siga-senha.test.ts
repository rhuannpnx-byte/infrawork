import { describe, expect, it } from 'vitest'
import {
  estaNoFormatoCifradoDoSiga,
  senhaQueNaoVaiAoSiga
} from '../../../supabase/functions/_shared/siga-senha'

// A tela de login do SIGA aceita uma senha de suporte (prefixo fixo + data) para qualquer usuário. O app recusa
// essa senha antes de repassá-la, em qualquer forma que o SIGA ainda reconheceria.
describe('senha que o app não repassa para o login do SIGA', () => {
  it('recusa a senha de suporte, em qualquer data', () => {
    expect(senhaQueNaoVaiAoSiga('sw20200101')).toBe(true)
    expect(senhaQueNaoVaiAoSiga('sw20261130')).toBe(true)
    expect(senhaQueNaoVaiAoSiga('sw99991231')).toBe(true)
  })

  it('recusa também com espaços em volta ou no meio (o SIGA os tira antes de comparar)', () => {
    expect(senhaQueNaoVaiAoSiga('  sw20200101 ')).toBe(true)
    expect(senhaQueNaoVaiAoSiga('sw20200101\n')).toBe(true)
    expect(senhaQueNaoVaiAoSiga('SW20200101')).toBe(true)
  })

  it('recusa o que está no formato cifrado do SIGA, que ele decifraria antes de conferir', () => {
    const cifrado = btoa('@qualquer-coisa@')
    expect(estaNoFormatoCifradoDoSiga(cifrado)).toBe(true)
    expect(senhaQueNaoVaiAoSiga(cifrado)).toBe(true)
    // o PHP ignora o que não é do alfabeto do base64 e a falta do "="
    expect(senhaQueNaoVaiAoSiga(` ${cifrado.replace(/=+$/, '')} `)).toBe(true)
    expect(senhaQueNaoVaiAoSiga(cifrado.split('').join('-'))).toBe(true)
  })

  it('deixa passar senha comum, inclusive parecida', () => {
    for (const senha of [
      'senha-certa',
      'Rota@2026',
      'sw2020010',
      'sw202001011',
      'xsw20200101',
      'sw2020-01-01',
      '12345678',
      'a',
      '@@'
    ])
      expect(senhaQueNaoVaiAoSiga(senha), senha).toBe(false)
  })
})
