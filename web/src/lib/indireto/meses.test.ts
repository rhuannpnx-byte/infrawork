import { describe, expect, it } from 'vitest'
import {
  ancoraDoPlano,
  calendarioDoMes,
  mesDaObra,
  mesesEntre,
  planoDosMeses,
  rotuloMes,
  rotuloMesPlanilha,
  type PlanoDosMeses
} from './meses'

const plano = (p: Partial<PlanoDosMeses> & { id: string }): PlanoDosMeses => ({
  is_baseline: false,
  vigente: false,
  vigente_em: null,
  created_at: '2026-01-01T00:00:00Z',
  data_referencia_inicio: '2026-11-03',
  ...p
})

describe('meses da obra do indireto analítico', () => {
  it('o Mês 1 é o mês do início do plano, e o rótulo vira o ano', () => {
    const a = ancoraDoPlano({ data_referencia_inicio: '2026-11-03' })
    expect(a).toEqual({ ano: 2026, mes: 11 })
    expect(rotuloMes(1, a)).toBe('Mês 1 · nov/26')
    expect(rotuloMes(2, a)).toBe('Mês 2 · dez/26')
    expect(rotuloMes(3, a)).toBe('Mês 3 · jan/27')
    expect(rotuloMes(15, a)).toBe('Mês 15 · jan/28')
    expect(rotuloMesPlanilha(1, a)).toBe('Mês 1 (nov/26)')
    expect(calendarioDoMes(14, a)).toBe('dez/27')
  })

  it('sem plano, só o número do mês', () => {
    expect(ancoraDoPlano(null)).toBeNull()
    expect(rotuloMes(4, null)).toBe('Mês 4')
    expect(rotuloMesPlanilha(4, null)).toBe('Mês 4')
  })

  it('o plano em edição vale; sem ele, a linha de base vigente; sem vigente, a última que foi vigente', () => {
    const edicaoVelha = plano({ id: 'e1', created_at: '2026-01-01T00:00:00Z' })
    const edicaoNova = plano({ id: 'e2', created_at: '2026-03-01T00:00:00Z' })
    const lbVigente = plano({
      id: 'b1',
      is_baseline: true,
      vigente: true,
      vigente_em: '2026-02-01T00:00:00Z'
    })
    const lbAntiga = plano({
      id: 'b2',
      is_baseline: true,
      vigente: false,
      vigente_em: '2026-05-01T00:00:00Z'
    })
    const lbNunca = plano({ id: 'b3', is_baseline: true })
    expect(planoDosMeses([lbVigente, edicaoVelha, edicaoNova])?.id).toBe('e2')
    expect(planoDosMeses([lbAntiga, lbVigente, lbNunca])?.id).toBe('b1')
    expect(planoDosMeses([lbAntiga, lbNunca])?.id).toBe('b2')
    expect(planoDosMeses([lbNunca])).toBeNull()
    expect(planoDosMeses([])).toBeNull()
  })

  it('conta os meses do calendário do início ao fim, como o banco', () => {
    expect(mesesEntre('2026-11-03', '2027-12-20')).toBe(14)
    expect(mesesEntre('2026-11-03', '2026-11-30')).toBe(1)
    expect(mesesEntre('2026-11-03', '2026-10-30')).toBeNull()
    expect(mesesEntre('2026-11-03', null)).toBeNull()
    expect(mesesEntre('2020-01-01', '2040-01-01')).toBe(120)
  })

  it('acha o mês da obra de uma data', () => {
    const a = ancoraDoPlano({ data_referencia_inicio: '2026-11-03' })
    expect(mesDaObra('2026-11-30', a)).toBe(1)
    expect(mesDaObra('2027-01-02', a)).toBe(3)
    expect(mesDaObra('2026-10-31', a)).toBe(0)
    expect(mesDaObra('2027-01-02', null)).toBeNull()
  })
})
