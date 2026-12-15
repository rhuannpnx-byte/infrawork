import { describe, expect, it } from 'vitest'
import {
  calcularSalario,
  errosDaMemoria,
  memoriaDoPreco,
  precoPeloSalario,
  unidadeDoSalario,
  type MemoriaSalario
} from './salario'

const base: MemoriaSalario = {
  tipo: 'salario',
  salario: 2800,
  horas_normais: 220,
  he50: 20,
  he100: 8,
  encargos_perc: 85
}

describe('calcularSalario', () => {
  it('soma as horas extras a 50% e 100% e aplica os encargos sobre tudo', () => {
    const r = calcularSalario(base)
    // hora normal 12,7273; HE50 = 20 × 12,7273 × 1,5 = 381,82; HE100 = 8 × 12,7273 × 2 = 203,64
    expect(r.horaNormal).toBeCloseTo(12.7273, 4)
    expect(r.remuneracao).toBeCloseTo(3385.45, 2)
    expect(r.custoMensal).toBeCloseTo(6263.09, 2)
    expect(r.horasPagas).toBe(248)
    expect(r.valorHora).toBeCloseTo(25.2544, 4)
  })

  it('sem horas extras, o valor por hora é a hora normal com encargos', () => {
    const r = calcularSalario({ ...base, he50: 0, he100: 0, encargos_perc: 100 })
    expect(r.custoMensal).toBe(5600)
    expect(r.valorHora).toBeCloseTo(25.4545, 4)
  })
})

describe('preço pela unidade do recurso', () => {
  it('hora recebe o valor por hora; mês, o custo mensal; outra unidade, nada', () => {
    expect(unidadeDoSalario('H')).toBe('hora')
    expect(unidadeDoSalario('mês')).toBe('mes')
    expect(unidadeDoSalario('un')).toBeNull()
    expect(precoPeloSalario(base, 'h')).toBeCloseTo(25.2544, 4)
    expect(precoPeloSalario(base, 'mês')).toBeCloseTo(6263.09, 2)
    expect(precoPeloSalario(base, 'dia')).toBeNull()
  })
})

describe('memória', () => {
  it('cobra salário, horas normais e encargos; aceita horas extras zeradas', () => {
    expect(errosDaMemoria({ salario: 0, horas_normais: 220, encargos_perc: 80 })).toHaveProperty(
      'salario'
    )
    expect(errosDaMemoria({ salario: 2000, horas_normais: 0, encargos_perc: 80 })).toHaveProperty(
      'horas_normais'
    )
    expect(
      errosDaMemoria({ salario: 2000, horas_normais: 220, he50: 0, he100: 0, encargos_perc: 0 })
    ).toEqual({})
  })

  it('lê a memória gravada e ignora preço digitado', () => {
    expect(memoriaDoPreco(null)).toBeNull()
    expect(memoriaDoPreco({ tipo: 'outro' })).toBeNull()
    expect(memoriaDoPreco({ ...base, salario: '2800' })).toEqual(base)
  })
})
