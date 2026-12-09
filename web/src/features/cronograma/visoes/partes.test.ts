import { describe, expect, it } from 'vitest'
import { mesesEntre, partesIguais, partesPorMes, resumoPartes } from './partes'

describe('dividir em partes', () => {
  it('partes iguais: N contando a tarefa; o resto do arredondamento fica nela', () => {
    const p = partesIguais(929803.1, 3)
    expect(p).toHaveLength(2)
    expect(p[0]!.quantidade).toBe(309934.3666)
    const r = resumoPartes(
      929803.1,
      p.map((x) => x.quantidade)
    )
    expect(r.fica).toBe(309934.3668)
    expect(r.nasNovas + r.fica).toBeCloseTo(929803.1, 6)
    expect(r.motivo).toBeNull()
    expect(partesIguais(100, 1)).toEqual([])
    expect(partesIguais(0, 3)).toEqual([])
  })

  it('meses entre dois meses, virando o ano', () => {
    expect(mesesEntre('2027-11', '2028-02')).toEqual(['2027-11', '2027-12', '2028-01', '2028-02'])
    expect(mesesEntre('2027-05', '2027-04')).toEqual([])
    expect(mesesEntre('2027-5', '2027-06')).toEqual([])
  })

  it('uma por mês: a tarefa fica com o primeiro mês, cada parte começa no dia 1', () => {
    const r = partesPorMes(1200, '2027-04', '2027-06')!
    expect(r.inicioTarefa).toBe('2027-04-01')
    expect(r.partes).toEqual([
      { quantidade: 400, inicio: '2027-05-01' },
      { quantidade: 400, inicio: '2027-06-01' }
    ])
    expect(partesPorMes(1200, '2027-04', '2027-04')).toBeNull()
  })

  it('não divide sem parte, com parte vazia ou sem sobrar nada na tarefa', () => {
    expect(resumoPartes(100, []).motivo).toMatch(/ao menos uma/)
    expect(resumoPartes(100, [10, null]).motivo).toMatch(/maior que zero/)
    expect(resumoPartes(100, [10, 0]).motivo).toMatch(/maior que zero/)
    expect(resumoPartes(100, [60, 40]).motivo).toMatch(/ficar com alguma/)
    expect(resumoPartes(100, [60, 39.9999])).toEqual({
      nasNovas: 99.9999,
      fica: 0.0001,
      motivo: null
    })
  })
})
