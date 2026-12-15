import { describe, expect, it } from 'vitest'
import { sincronizarOperador, type LinhaComOperador } from './operador'

const recursos = new Map([
  ['esc', { id: 'esc', nome: 'Escavadeira', operador_recurso_id: 'opr', operador_quantidade: 1 }],
  ['cam', { id: 'cam', nome: 'Caminhão', operador_recurso_id: 'mot', operador_quantidade: 1.5 }],
  ['rolo', { id: 'rolo', nome: 'Rolo', operador_recurso_id: null }],
  ['opr', { id: 'opr', nome: 'Operador de escavadeira' }],
  ['mot', { id: 'mot', nome: 'Motorista' }]
])
let n = 0
const criar = (c: Omit<LinhaComOperador, 'key' | 'grupo'>): LinhaComOperador => ({
  key: `novo-${n++}`,
  grupo: 'MO',
  ...c
})
const equip = (
  key: string,
  recurso_id: string,
  quantidade = '1',
  horas_dia = '8'
): LinhaComOperador => ({
  key,
  grupo: 'EQUIPAMENTO',
  recurso_id,
  quantidade,
  horas_dia
})

describe('equipamento traz o operador', () => {
  it('ao escolher o equipamento, entra o operador com as mesmas horas e quantidade × operadores', () => {
    const r = sincronizarOperador([equip('e1', 'cam', '4', '9')], 'e1', recursos, criar)
    expect(r.entrou).toBe('Motorista')
    expect(r.lista[1]).toMatchObject({
      grupo: 'MO',
      recurso_id: 'mot',
      quantidade: '6',
      horas_dia: '9',
      doEquipamento: 'e1'
    })
  })

  it('a linha do operador acompanha a quantidade e as horas do equipamento', () => {
    let l = sincronizarOperador([equip('e1', 'esc')], 'e1', recursos, criar).lista
    l = l.map((it) => (it.key === 'e1' ? { ...it, quantidade: '2', horas_dia: '10' } : it))
    const r = sincronizarOperador(l, 'e1', recursos, criar)
    expect(r.entrou).toBeNull()
    expect(r.lista).toHaveLength(2)
    expect(r.lista[1]).toMatchObject({ recurso_id: 'opr', quantidade: '2', horas_dia: '10' })
  })

  it('trocar o equipamento troca o operador; equipamento sem operador tira a linha', () => {
    let l = sincronizarOperador([equip('e1', 'esc')], 'e1', recursos, criar).lista
    l = l.map((it) => (it.key === 'e1' ? { ...it, recurso_id: 'cam' } : it))
    let r = sincronizarOperador(l, 'e1', recursos, criar)
    expect(r.lista.map((it) => it.recurso_id)).toEqual(['cam', 'mot'])
    l = r.lista.map((it) => (it.key === 'e1' ? { ...it, recurso_id: 'rolo' } : it))
    r = sincronizarOperador(l, 'e1', recursos, criar)
    expect(r.lista.map((it) => it.recurso_id)).toEqual(['rolo'])
  })

  it('não repete o operador que já está na composição', () => {
    const l: LinhaComOperador[] = [
      { key: 'm1', grupo: 'MO', recurso_id: 'opr', quantidade: '1', horas_dia: '8' },
      equip('e1', 'esc')
    ]
    const r = sincronizarOperador(l, 'e1', recursos, criar)
    expect(r.entrou).toBeNull()
    expect(r.lista).toHaveLength(2)
  })

  it('equipamento excluído leva junto a linha que ele pôs', () => {
    const l = sincronizarOperador([equip('e1', 'esc')], 'e1', recursos, criar).lista
    const r = sincronizarOperador(
      l.filter((it) => it.key !== 'e1'),
      'e1',
      recursos,
      criar
    )
    expect(r.lista).toHaveLength(0)
  })
})
