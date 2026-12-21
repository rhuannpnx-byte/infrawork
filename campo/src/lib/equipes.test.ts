import { describe, expect, it } from 'vitest'
import {
  apontaEncarregado,
  encarregadoDaEquipe,
  equipamentosDaEquipe,
  equipePeloEquipamento,
  equipeQueLanca,
  equipesDoEncarregado,
  obraComOrganograma,
  resumoDaEquipe,
  temEquipesVinculadas,
  tipoDaEquipe,
} from './equipes'
import type { CatalogoDto } from '@/types/dtos'

const equipes = [
  { id: 'a', nome: 'Terraplenagem 01', encarregado_id: 'joao' },
  { id: 'b', nome: 'Terraplenagem 02', encarregado_id: 'joao' },
  { id: 'c', nome: 'Drenagem', encarregado_id: 'maria' },
  { id: 'd', nome: 'Apoio', encarregado_id: null },
  { id: 'e', nome: 'Sinalização' },
]
const ids = (l: { id: string }[]) => l.map((e) => e.id)

describe('equipes do encarregado', () => {
  it('mostra só as equipes do encarregado', () => {
    expect(ids(equipesDoEncarregado(equipes, 'joao'))).toEqual(['a', 'b'])
    expect(ids(equipesDoEncarregado(equipes, 'maria'))).toEqual(['c'])
  })
  it('encarregado sem equipe vinculada vê as equipes sem encarregado', () => {
    expect(ids(equipesDoEncarregado(equipes, 'pedro'))).toEqual(['d', 'e'])
    expect(temEquipesVinculadas(equipes, 'pedro')).toBe(false)
    expect(temEquipesVinculadas(equipes, 'joao')).toBe(true)
  })
  it('sem encarregado, as equipes sem encarregado', () => {
    expect(ids(equipesDoEncarregado(equipes, null))).toEqual(['d', 'e'])
  })
  it('catálogo antigo (sem vínculo) mostra todas', () => {
    const antigo = equipes.map(({ id, nome }) => ({ id, nome }))
    expect(ids(equipesDoEncarregado(antigo, 'joao'))).toEqual(['a', 'b', 'c', 'd', 'e'])
  })
})

describe('obra que não aponta o encarregado', () => {
  const catalogo = (aponta?: boolean): CatalogoDto =>
    ({
      obra: { id: 'o', codigo: 'CO', nome: 'Obra', empresa_id: 'e', aponta_encarregado: aponta },
      equipes,
      encarregados: [
        { id: 'joao', nome: 'João', apelido: null },
        { id: 'maria', nome: 'Maria', apelido: 'Mari' },
      ],
    }) as unknown as CatalogoDto

  it('aponta por padrão: sem catálogo, catálogo antigo (sem o campo) e opção ligada', () => {
    expect(apontaEncarregado(null)).toBe(true)
    expect(apontaEncarregado(undefined)).toBe(true)
    expect(apontaEncarregado(catalogo())).toBe(true)
    expect(apontaEncarregado(catalogo(true))).toBe(true)
  })
  it('só deixa de apontar quando a obra desliga a opção', () => {
    expect(apontaEncarregado(catalogo(false))).toBe(false)
  })
  it('o encarregado vem da equipe escolhida, quando ela tem um', () => {
    expect(encarregadoDaEquipe(catalogo(false), 'a')).toEqual({ id: 'joao', nome: 'João' })
    expect(encarregadoDaEquipe(catalogo(false), 'c')).toEqual({ id: 'maria', nome: 'Maria' })
    expect(encarregadoDaEquipe(catalogo(false), 'd')).toBeNull()
    expect(encarregadoDaEquipe(catalogo(false), null)).toBeNull()
    expect(encarregadoDaEquipe(null, 'a')).toBeNull()
  })
})

describe('organograma: a equipe diz o tipo, o contrato e o encarregado', () => {
  const frente = (id: string, nome: string, executor: 'equipe' | 'equipamento') => ({
    id,
    nome,
    layout: 'area_lado' as const,
    executor,
    contrato: null,
    servicos: [],
    rotulos: {},
  })
  const base = {
    obra: { id: 'o', codigo: 'C', nome: 'Conserva', empresa_id: 'x', modalidade: 'conserva' },
    frentes: [
      frente('rm', 'Roçada mecanizada', 'equipamento'),
      frente('cq', 'Capina química', 'equipe'),
    ],
    encarregados: [{ id: 'diego', nome: 'Diego', apelido: null }],
    equipamentos: [
      {
        id: 't1',
        apelido: 'TP 01',
        prefixo: 'MVE.1',
        tipo: 'trator',
        modelo: null,
        equipe_id: 'e1',
      },
      {
        id: 't2',
        apelido: 'TP 02',
        prefixo: 'MVE.2',
        tipo: 'trator',
        modelo: null,
        equipe_id: 'e2',
      },
    ],
  }
  const comEquipes = (equipes: CatalogoDto['equipes'], organograma?: boolean) =>
    ({ ...base, obra: { ...base.obra, organograma }, equipes }) as unknown as CatalogoDto
  const equipesOrg = [
    {
      id: 'e1',
      nome: 'ROÇADA MECANIZADA 01',
      encarregado_id: 'diego',
      frente_id: 'rm',
      contrato: { id: 'c', numero: '010', nome: 'Conserva' },
    },
    {
      id: 'e2',
      nome: 'CAPINA QUIMICA 01',
      encarregado_id: 'diego',
      frente_id: 'cq',
      contrato: null,
    },
    { id: 'e3', nome: 'Sem tipo', encarregado_id: null, frente_id: null },
  ]

  it('a obra é do organograma quando o servidor diz, ou quando uma equipe já tem tipo', () => {
    expect(obraComOrganograma(comEquipes(equipesOrg))).toBe(true)
    expect(obraComOrganograma(comEquipes([{ id: 'x', nome: 'X' }], true))).toBe(true)
    expect(obraComOrganograma(comEquipes([{ id: 'x', nome: 'X' }]))).toBe(false)
    expect(obraComOrganograma(null)).toBe(false)
  })
  it('obra comum (sem frentes) nunca é do organograma', () => {
    const comum = {
      ...comEquipes(equipesOrg),
      obra: { ...base.obra, modalidade: 'obra' },
      frentes: [],
    } as unknown as CatalogoDto
    expect(obraComOrganograma(comum)).toBe(false)
  })
  it('o tipo da equipe é a frente dela; a equipe sem tipo não tem', () => {
    const c = comEquipes(equipesOrg)
    expect(tipoDaEquipe(c, 'e1')?.nome).toBe('Roçada mecanizada')
    expect(tipoDaEquipe(c, 'e3')).toBeNull()
    expect(tipoDaEquipe(c, null)).toBeNull()
  })
  it('os equipamentos da equipe são só os dela', () => {
    expect(equipamentosDaEquipe(comEquipes(equipesOrg), 'e1').map((e) => e.id)).toEqual(['t1'])
    expect(equipamentosDaEquipe(comEquipes(equipesOrg), 'e3')).toEqual([])
  })
  it('o resumo junta o tipo, o contrato e o encarregado', () => {
    const c = comEquipes(equipesOrg)
    expect(resumoDaEquipe(c, 'e1')).toBe('Roçada mecanizada · Contrato 010 · Diego')
    expect(resumoDaEquipe(c, 'e2')).toBe('Capina química · Diego')
    expect(resumoDaEquipe(c, 'e3')).toBe('')
  })
})

describe('equipes em grupo: o trator do grupo atende o trabalho do grupo', () => {
  const eqp = (id: string, equipe_id: string, grupo_id: string | null = null) => ({
    id,
    apelido: id,
    prefixo: null,
    tipo: null,
    modelo: null,
    equipe_id,
    grupo_id,
  })
  const doTp = {
    equipes: [{ id: 'tp01', nome: 'TP 01', grupo_id: 'rm01', grupo_nome: 'ROÇADA MECANIZADA 01' }],
  }

  it('a tarefa do grupo é feita pela equipe do aparelho que faz parte dele', () => {
    expect(equipeQueLanca(doTp, 'tp01')).toBe('tp01')
    expect(equipeQueLanca(doTp, 'rm01')).toBe('tp01')
    expect(equipeQueLanca(doTp, 'cq01')).toBe('cq01')
    expect(equipeQueLanca(doTp, null)).toBe(null)
    // o encarregado tem o grupo e as equipes dele: no item do grupo, lança pelo grupo
    const doEncarregado = {
      equipes: [
        { id: 'rm01', nome: 'RM 01' },
        { id: 'tp01', nome: 'TP 01', grupo_id: 'rm01' },
      ],
    }
    expect(equipeQueLanca(doEncarregado, 'rm01')).toBe('rm01')
  })

  it('o grupo oferece os tratores das equipes dele; a equipe, só o dela', () => {
    const cat = {
      equipamentos: [
        eqp('t1', 'tp01', 'rm01'),
        eqp('t2', 'tp02', 'rm01'),
        eqp('t9', 'rm01'),
        eqp('x', 'cq01'),
      ],
    } as unknown as CatalogoDto
    expect(ids(equipamentosDaEquipe(cat, 'rm01'))).toEqual(['t1', 't2', 't9'])
    expect(ids(equipamentosDaEquipe(cat, 'tp01'))).toEqual(['t1'])
  })

  it('o trator escolhido dá a equipe dele; na conta do grupo, o grupo', () => {
    const doGrupo = [{ id: 'rm01', nome: 'RM 01' }]
    expect(equipePeloEquipamento(doGrupo, eqp('t1', 'tp01', 'rm01'))?.id).toBe('rm01')
    const doEncarregado = [{ id: 'tp01', nome: 'TP 01' }, ...doGrupo]
    expect(equipePeloEquipamento(doEncarregado, eqp('t1', 'tp01', 'rm01'))?.id).toBe('tp01')
    expect(equipePeloEquipamento(doGrupo, eqp('x', 'cq01'))).toBe(null)
  })
})
