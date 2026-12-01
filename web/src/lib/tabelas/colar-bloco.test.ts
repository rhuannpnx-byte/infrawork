import { describe, expect, it } from 'vitest'
import { ehBloco, lerBloco, linhasDoBloco } from './colar-bloco'

describe('colar bloco de planilha', () => {
  it('um valor só não é bloco; tabulação ou quebra de linha é', () => {
    expect(ehBloco('1.234,56')).toBe(false)
    expect(ehBloco('')).toBe(false)
    expect(ehBloco('1\t2')).toBe(true)
    expect(ehBloco('1\n2')).toBe(true)
    // célula única copiada do Excel vem com a quebra no fim
    expect(ehBloco('7\r\n')).toBe(true)
  })

  it('separa as linhas (CRLF ou LF) e as células por tabulação', () => {
    expect(lerBloco('1\t2\t3\r\n4\t5\t6\r\n')).toEqual([
      ['1', '2', '3'],
      ['4', '5', '6']
    ])
    expect(lerBloco('1\n2')).toEqual([['1'], ['2']])
  })

  it('célula vazia no meio da linha continua no lugar', () => {
    expect(lerBloco('1\t\t3')).toEqual([['1', '', '3']])
    expect(lerBloco('\t2')).toEqual([['', '2']])
  })

  it('linha em branco sai do bloco e as de baixo sobem (padrão)', () => {
    expect(lerBloco('1\n\n3\n')).toEqual([['1'], ['3']])
    // linha só de tabulações (células vazias na planilha) também é em branco
    expect(lerBloco('1\t2\n\t\n3\t4')).toEqual([
      ['1', '2'],
      ['3', '4']
    ])
  })

  it('com linhasVazias "manter", a linha em branco guarda o lugar; as do fim saem', () => {
    expect(lerBloco('1\n\n3\n\n', { linhasVazias: 'manter' })).toEqual([['1'], [''], ['3']])
    expect(lerBloco('1\t2\r\n\t\r\n3\t4\r\n', { linhasVazias: 'manter' })).toEqual([
      ['1', '2'],
      ['', ''],
      ['3', '4']
    ])
    expect(lerBloco('\n\n', { linhasVazias: 'manter' })).toEqual([])
  })

  it('o bloco entra a partir da célula em foco, com os números lidos em pt-BR', () => {
    expect(linhasDoBloco('10\t20,5\r\n1.000,25\t\r\n', 2, 1, 10, 5)).toEqual([
      {
        r: 2,
        celulas: [
          { c: 1, texto: '10', valor: 10 },
          { c: 2, texto: '20,5', valor: 20.5 }
        ]
      },
      {
        r: 3,
        celulas: [
          { c: 1, texto: '1.000,25', valor: 1000.25 },
          { c: 2, texto: '', valor: null }
        ]
      }
    ])
  })

  it('o que passa da última linha ou coluna da grade é ignorado', () => {
    const linhas = linhasDoBloco('1\t2\t3\n4\t5\t6\n7\t8\t9', 1, 1, 3, 3)
    expect(linhas.map((l) => l.r)).toEqual([1, 2])
    expect(linhas[0]!.celulas.map((c) => [c.c, c.valor])).toEqual([
      [1, 1],
      [2, 2]
    ])
    expect(linhas[1]!.celulas.map((c) => [c.c, c.valor])).toEqual([
      [1, 4],
      [2, 5]
    ])
    // colado na última coluna: só a primeira célula de cada linha cabe
    expect(linhasDoBloco('1\t2\n3\t4', 0, 2, 2, 3).map((l) => l.celulas.length)).toEqual([1, 1])
  })

  it('texto que não é número chega com valor nulo (quem cola decide o que fazer)', () => {
    expect(linhasDoBloco('abc\t-3\t1,5 ', 0, 0, 1, 3)[0]!.celulas).toEqual([
      { c: 0, texto: 'abc', valor: null },
      { c: 1, texto: '-3', valor: -3 },
      { c: 2, texto: '1,5 ', valor: 1.5 }
    ])
  })

  it('com a linha em branco mantida, o bloco continua alinhado com a grade', () => {
    const linhas = linhasDoBloco('1\n\n3', 0, 0, 5, 1, { linhasVazias: 'manter' })
    expect(linhas.map((l) => [l.r, l.celulas[0]!.valor])).toEqual([
      [0, 1],
      [1, null],
      [2, 3]
    ])
  })
})
