import { describe, expect, it } from 'vitest'
import { efetivoPorMes } from './efetivo'

const seg = (iso: string): number => Date.parse(iso + 'T00:00:00Z') / 1000

// calendário de trabalho contínuo: a hora de trabalho é a hora do relógio
const continuo = { AS2WS: (s: number): number => s }
// só dias úteis (segunda a sexta), 24 h por dia
const uteis = {
  AS2WS: (s: number): number => {
    const DIA = 86400
    const dias = Math.floor(s / DIA)
    let w = 0
    for (let d = 0; d < dias; d++) if ((d + 3) % 7 < 5) w += DIA
    if ((dias + 3) % 7 < 5) w += s - dias * DIA
    return w
  }
}

const equipes = [
  {
    servico_id: 's',
    producao_diaria: 100,
    recursos: [
      { recurso_id: 'servente', nome: 'Servente', grupo: 'MO', qtd: 3 },
      { recurso_id: 'encarregado', nome: 'Encarregado', grupo: 'MO', qtd: 1 },
      { recurso_id: 'trator', nome: 'Trator', grupo: 'MVE', qtd: 1 }
    ]
  }
]

describe('efetivo direto por mês', () => {
  it('média do mês: unidades × tempo trabalhado ÷ tempo de trabalho do mês', () => {
    const r = {
      recursos: [
        // 3 serventes o mês de junho inteiro
        {
          recurso_id: 'servente',
          spans: [[seg('2026-06-01'), seg('2026-07-01'), 3]] as [number, number, number][]
        },
        // 2 encarregados metade de junho (15 de 30 dias)
        {
          recurso_id: 'encarregado',
          spans: [[seg('2026-06-01'), seg('2026-06-16'), 2]] as [number, number, number][]
        },
        // equipamento não é pessoa
        {
          recurso_id: 'trator',
          spans: [[seg('2026-06-01'), seg('2026-07-01'), 1]] as [number, number, number][]
        }
      ]
    }
    expect(efetivoPorMes({ equipes }, r, continuo)).toEqual([
      { recurso_id: 'servente', mes: '2026-06-01', pessoas: 3 },
      { recurso_id: 'encarregado', mes: '2026-06-01', pessoas: 1 }
    ])
  })

  it('intervalo que atravessa dois meses é repartido pelo tempo em cada um', () => {
    const r = {
      recursos: [
        {
          recurso_id: 'servente',
          spans: [[seg('2026-06-16'), seg('2026-07-16'), 4]] as [number, number, number][]
        }
      ]
    }
    const out = efetivoPorMes({ equipes }, r, continuo)
    expect(out.map((x) => x.mes)).toEqual(['2026-06-01', '2026-07-01'])
    expect(out[0]!.pessoas).toBe(2) // 15 de 30 dias
    expect(out[1]!.pessoas).toBe(1.935484) // 15 de 31 dias × 4
  })

  it('conta só os dias úteis do calendário (pessoas-dia ÷ dias úteis)', () => {
    // junho/2026: 22 dias úteis; 5 pessoas nos 11 primeiros dias úteis (1 a 15/06) = 2,5 na média do mês
    const r = {
      recursos: [
        {
          recurso_id: 'servente',
          spans: [[seg('2026-06-01'), seg('2026-06-16'), 5]] as [number, number, number][]
        }
      ]
    }
    expect(efetivoPorMes({ equipes }, r, uteis)).toEqual([
      { recurso_id: 'servente', mes: '2026-06-01', pessoas: 2.5 }
    ])
  })
})
