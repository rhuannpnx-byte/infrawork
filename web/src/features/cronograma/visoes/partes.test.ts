import { describe, expect, it } from 'vitest'
import { mesesEntre, partesIguais, partesPorMes, resumoPartes } from './partes'

describe('dividir em partes', () => {
  it('partes iguais: N contando a tarefa; o resto do arredondamento vai para a última parte', () => {
    const d = partesIguais(929803.1, 3)!
    expect(d.fica).toBe(309934.3666)
    expect(d.partes.map((p) => p.quantidade)).toEqual([309934.3666, 309934.3668])
    const r = resumoPartes(
      929803.1,
      d.fica,
      d.partes.map((x) => x.quantidade)
    )
    expect(r.ultima).toBe(309934.3668)
    expect(r.fica + r.nasNovas).toBeCloseTo(929803.1, 6)
    expect(r.motivo).toBeNull()
    expect(partesIguais(100, 1)).toBeNull()
    expect(partesIguais(0, 3)).toBeNull()
  })

  it('duas partes: digito o que fica e a parte nova recebe o resto', () => {
    const r = resumoPartes(1000, 350, [null])
    expect(r).toEqual({ fica: 350, nasNovas: 650, ultima: 650, motivo: null })
  })

  it('meses entre dois meses, virando o ano', () => {
    expect(mesesEntre('2027-11', '2028-02')).toEqual(['2027-11', '2027-12', '2028-01', '2028-02'])
    expect(mesesEntre('2027-05', '2027-04')).toEqual([])
    expect(mesesEntre('2027-5', '2027-06')).toEqual([])
  })

  it('uma por mês: a tarefa fica com o primeiro mês, cada parte começa no dia 1, a última leva o resto', () => {
    const r = partesPorMes(1000, '2027-04', '2027-06')!
    expect(r.inicioTarefa).toBe('2027-04-01')
    expect(r.fica).toBe(333.3333)
    expect(r.partes).toEqual([
      { quantidade: 333.3333, inicio: '2027-05-01' },
      { quantidade: 333.3334, inicio: '2027-06-01' }
    ])
    expect(partesPorMes(1200, '2027-04', '2027-04')).toBeNull()
  })

  it('não divide sem parte, sem o que fica, com parte do meio vazia ou sem sobrar nada para a última', () => {
    expect(resumoPartes(100, 50, []).motivo).toMatch(/ao menos uma/)
    expect(resumoPartes(100, null, [null]).motivo).toMatch(/ficar com alguma/)
    expect(resumoPartes(100, 0, [null]).motivo).toMatch(/ficar com alguma/)
    expect(resumoPartes(100, 10, [null, 5]).motivo).toMatch(/maior que zero/)
    expect(resumoPartes(100, 10, [0, 5]).motivo).toMatch(/maior que zero/)
    expect(resumoPartes(100, 60, [40, null]).motivo).toMatch(/última parte/)
    expect(resumoPartes(100, 100, [null]).motivo).toMatch(/última parte/)
    expect(resumoPartes(100, 60, [39.9999, 7])).toEqual({
      fica: 60,
      nasNovas: 40,
      ultima: 0.0001,
      motivo: null
    })
  })
})
