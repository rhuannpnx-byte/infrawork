import { describe, expect, it } from 'vitest'
import type { RecursoClasse } from '@/types/orcamento'
import {
  casaFiltroClasse,
  classeDoRecurso,
  FILTRO_SEM_CLASSE,
  pedeSugestao,
  rotuloClasse,
  sugerirClasse
} from './classe-gerencial'

const NOMES: Array<[string, RecursoClasse['grupo_padrao']]> = [
  ['Mão de obra', 'MO'],
  ['Combustível e lubrificante', 'COMBUSTIVEL'],
  ['Locação de máquinas, equipamentos e veículos', 'MVE'],
  ['Agregados', null],
  ['Betuminoso', null],
  ['Cimento', null],
  ['Aço', null],
  ['Concreto', null],
  ['Material complementar', null],
  ['Material elétrico', null],
  ['Material da rede GAP', null],
  ['Material da rede de água', null],
  ['Material de paisagismo', null],
  ['Material de desgaste', null],
  ['Material de topografia', null],
  ['Transporte de agregados', null],
  ['Transporte de material de jazida', null],
  ['Serviços de usinagem', null],
  ['Serviços de fresagem', null],
  ['Serviços de sinalização', null]
]
const CLASSES: RecursoClasse[] = NOMES.map(([nome, grupo_padrao], i) => ({
  id: `c${i}`,
  empresa_id: 'e',
  nome,
  ordem: i + 1,
  ativo: true,
  grupo_padrao
}))
const id = (nome: string): string => CLASSES.find((c) => c.nome === nome)!.id

describe('classeDoRecurso', () => {
  it('a classe escolhida vale sobre a do grupo', () => {
    const c = classeDoRecurso({ grupo: 'MO', classe_id: id('Serviços de usinagem') }, CLASSES)
    expect(c).toEqual({
      tipo: 'propria',
      classe: CLASSES.find((x) => x.nome === 'Serviços de usinagem')
    })
    expect(rotuloClasse(c)).toBe('Serviços de usinagem')
  })
  it('sem classe escolhida, mão de obra, equipamento e combustível vão pela classe padrão do grupo', () => {
    expect(rotuloClasse(classeDoRecurso({ grupo: 'MO', classe_id: null }, CLASSES))).toBe(
      'Mão de obra (pelo grupo)'
    )
    expect(rotuloClasse(classeDoRecurso({ grupo: 'MVE' }, CLASSES))).toBe(
      'Locação de máquinas, equipamentos e veículos (pelo grupo)'
    )
    expect(rotuloClasse(classeDoRecurso({ grupo: 'COMBUSTIVEL' }, CLASSES))).toBe(
      'Combustível e lubrificante (pelo grupo)'
    )
  })
  it('material e administrativo sem classe ficam "Sem classe"', () => {
    expect(classeDoRecurso({ grupo: 'MATERIAL', classe_id: null }, CLASSES)).toEqual({
      tipo: 'sem'
    })
    expect(rotuloClasse(classeDoRecurso({ grupo: 'ADM' }, CLASSES))).toBe('Sem classe')
  })
})

describe('casaFiltroClasse', () => {
  it('sem nada marcado, todos entram; a classe pelo grupo conta como a classe', () => {
    const mo = classeDoRecurso({ grupo: 'MO' }, CLASSES)
    const sem = classeDoRecurso({ grupo: 'MATERIAL' }, CLASSES)
    expect(casaFiltroClasse(mo, [])).toBe(true)
    expect(casaFiltroClasse(mo, [id('Mão de obra')])).toBe(true)
    expect(casaFiltroClasse(mo, [FILTRO_SEM_CLASSE])).toBe(false)
    expect(casaFiltroClasse(sem, [FILTRO_SEM_CLASSE])).toBe(true)
  })
})

describe('sugerirClasse', () => {
  const sugestao = (nome: string): string | null => sugerirClasse(nome, CLASSES)?.nome ?? null
  it('agregados, betuminoso, cimento, aço e concreto pela descrição', () => {
    expect(sugestao('Areia média lavada (m³)')).toBe('Agregados')
    expect(sugestao('BRITA 1')).toBe('Agregados')
    expect(sugestao('Pó de pedra')).toBe('Agregados')
    expect(sugestao('CAP 50/70')).toBe('Betuminoso')
    expect(sugestao('Emulsão asfáltica RR-1C')).toBe('Betuminoso')
    expect(sugestao('CBUQ c/ aditivo')).toBe('Betuminoso')
    expect(sugestao('Cimento Portland CP II')).toBe('Cimento')
    expect(sugestao('Aço CA-50')).toBe('Aço')
    expect(sugestao('Arame recozido BWG 14')).toBe('Aço')
    expect(sugestao('Concreto fck 25 MPa')).toBe('Concreto')
  })
  it('a regra mais específica vem antes', () => {
    expect(sugestao('Usinagem de CBUQ')).toBe('Serviços de usinagem')
    expect(sugestao('Tubo de concreto armado D=60 cm')).toBe('Material da rede GAP')
    expect(sugestao('Transporte de brita')).toBe('Transporte de agregados')
    expect(sugestao('Transporte de material de jazida')).toBe('Transporte de material de jazida')
    expect(sugestao('Piquete de madeira')).toBe('Material de topografia')
  })
  it('desgaste, paisagismo, sinalização e fresagem', () => {
    expect(sugestao('Dentes de escavadeira')).toBe('Material de desgaste')
    expect(sugestao('Bits para fresadora')).toBe('Material de desgaste')
    expect(sugestao('Grama esmeralda em placas')).toBe('Material de paisagismo')
    expect(sugestao('Tachas refletivas bidirecionais')).toBe('Serviços de sinalização')
    expect(sugestao('Fresagem a frio')).toBe('Serviços de fresagem')
  })
  it('sem regra, ou com a classe fora da lista ou desativada, não sugere', () => {
    expect(sugestao('Água')).toBeNull()
    expect(sugestao('Capim-limão')).toBeNull()
    expect(
      sugerirClasse(
        'Areia',
        CLASSES.filter((c) => c.nome !== 'Agregados')
      )
    ).toBeNull()
    expect(
      sugerirClasse(
        'Areia',
        CLASSES.map((c) => (c.nome === 'Agregados' ? { ...c, ativo: false } : c))
      )
    ).toBeNull()
  })
  it('só material e administrativo sem classe pedem sugestão', () => {
    expect(pedeSugestao({ grupo: 'MATERIAL', classe_id: null })).toBe(true)
    expect(pedeSugestao({ grupo: 'ADM', classe_id: null })).toBe(true)
    expect(pedeSugestao({ grupo: 'MATERIAL', classe_id: 'x' })).toBe(false)
    expect(pedeSugestao({ grupo: 'MO', classe_id: null })).toBe(false)
  })
})
