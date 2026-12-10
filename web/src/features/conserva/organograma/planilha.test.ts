import { describe, expect, it } from 'vitest'
import {
  lancamentoDoTipo,
  lerOrganograma,
  medidaDaUnidade,
  montarPrevia,
  payloadDaPrevia,
  sugerirContrato,
  sugerirEncarregado,
  sugerirEquipes,
  sugerirServico,
  type Existentes
} from './planilha'

const CAB = [
  '',
  'EQUIPE',
  'NUMERAÇÃO DA EQUIPE',
  'ENCARREGADO',
  'FISCAL',
  'IDENTIFICADOR DO EQUIPAMENTO',
  'ATIVIDADES',
  'UNIDADE',
  'CONTRATO'
]
const L = (...c: string[]): string[] => ['', ...c]

const GRADE: string[][] = [
  [],
  CAB,
  L(
    'CAPINA QUIMICA',
    '01',
    'ANA SOUZA',
    'BRUNO',
    '',
    'APLICAÇÃO DE HERBICIDA',
    'km',
    '010/2026 - CONSERVA'
  ),
  L(
    'CAPINA QUIMICA',
    '02',
    'CARLOS LIMA',
    'DANI',
    '',
    'APLICAÇÃO DE HERBICIDA',
    'km',
    '010/2026 - CONSERVA'
  ),
  L('MULTIFUNCIONAL', '01', 'ANA SOUZA', 'EDU', '', 'LIMPEZA DE OAC', 'm', '010/2026 - CONSERVA'),
  L('', '', '', '', '', 'PODA DE ÁRVORES', 'un', ''),
  L('', '', '', '', '', 'CAIAÇÃO', 'm²', ''),
  L(
    'ROÇADA MECANIZADA',
    '01',
    'CARLOS LIMA',
    'FABIO',
    'TP 01',
    'ROÇADA MECANIZADA',
    'ha',
    '010/2026 - CONSERVA'
  ),
  L('', '', '', 'GIL', 'TP 02', 'ROÇADA MECANIZADA', 'ha', ''),
  L(
    'ROÇADA MANUAL',
    '04',
    'CARLOS LIMA',
    'IVO',
    '',
    'ROÇADA MANUAL',
    'ha',
    '011/2026 - CERCA A CERCA'
  ),
  L('', '', 'HELENA DIAS', '', '', '', '', '')
]

describe('lerOrganograma', () => {
  const p = lerOrganograma(GRADE)

  it('lê as equipes com o tipo, o número, o encarregado, o contrato e os fiscais', () => {
    expect(p.avisos).toEqual([])
    expect(p.equipes.map((q) => q.nome)).toEqual([
      'CAPINA QUIMICA 01',
      'CAPINA QUIMICA 02',
      'MULTIFUNCIONAL 01',
      'ROÇADA MECANIZADA 01',
      'ROÇADA MANUAL 04'
    ])
    const mec = p.equipes[3]
    expect(mec.encarregado).toBe('CARLOS LIMA')
    expect(mec.fiscais).toEqual([
      { nome: 'FABIO', equipamento: 'TP 01' },
      { nome: 'GIL', equipamento: 'TP 02' }
    ])
    expect(p.equipes[4].contrato).toBe('011/2026 - CERCA A CERCA')
  })

  it('junta o pacote de cada tipo sem repetir e guarda a lista de encarregados do fim', () => {
    expect(p.tipos.map((t) => [t.nome, t.atividades.map((a) => a.descricao)])).toEqual([
      ['CAPINA QUIMICA', ['APLICAÇÃO DE HERBICIDA']],
      ['MULTIFUNCIONAL', ['LIMPEZA DE OAC', 'PODA DE ÁRVORES', 'CAIAÇÃO']],
      ['ROÇADA MECANIZADA', ['ROÇADA MECANIZADA']],
      ['ROÇADA MANUAL', ['ROÇADA MANUAL']]
    ])
    expect(p.encarregados).toEqual(['ANA SOUZA', 'CARLOS LIMA', 'HELENA DIAS'])
    expect(p.contratos).toEqual(['010/2026 - CONSERVA', '011/2026 - CERCA A CERCA'])
  })

  it('avisa quando não acha o cabeçalho', () => {
    expect(lerOrganograma([['a', 'b']]).avisos[0]).toMatch(/cabeçalho/)
  })

  it('avisa a equipe repetida e a sem contrato', () => {
    const r = lerOrganograma([
      CAB,
      L('CIVIL', '1', 'ANA', 'X', '', 'A', 'm', ''),
      L('CIVIL', '02', 'ANA', 'Z', '', 'A', 'm', 'C1'),
      L('CIVIL', '01', 'ANA', 'Y', '', 'A', 'm', 'C1')
    ])
    expect(r.equipes.map((q) => q.nome)).toEqual(['CIVIL 01', 'CIVIL 02'])
    expect(r.avisos.join(' ')).toMatch(/sem contrato/)
    expect(r.avisos.join(' ')).toMatch(/CIVIL 01 aparece mais de uma vez/)
  })

  it('lê as células mescladas (a equipe e o fiscal repetidos nas linhas de baixo) como a mesma equipe', () => {
    const r = lerOrganograma([
      CAB,
      L('CIVIL', '01', 'ANA', 'FRANCISCO', '', 'RECUPERAÇÃO DE OAC', 'm', 'C1'),
      L('CIVIL', '01', 'ANA', 'FRANCISCO', '', 'MEIOS-FIOS', 'm', 'C1'),
      L('CIVIL', '01', 'ANA', 'FRANCISCO', '', 'ALVENARIA', 'm³', 'C1'),
      L('ROÇADA MECANIZADA', '01', 'ANA', 'DONIZETE', 'TP 01', 'ROÇADA MECANIZADA', 'ha', 'C1'),
      L('ROÇADA MECANIZADA', '01', 'ANA', 'GILBERTO', 'TP 02', 'ROÇADA MECANIZADA', 'ha', 'C1')
    ])
    expect(r.avisos).toEqual([])
    expect(r.equipes.map((q) => [q.nome, q.fiscais.map((f) => f.nome).join()])).toEqual([
      ['CIVIL 01', 'FRANCISCO'],
      ['ROÇADA MECANIZADA 01', 'DONIZETE,GILBERTO']
    ])
    expect(r.tipos[0].atividades.map((a) => a.descricao)).toEqual([
      'RECUPERAÇÃO DE OAC',
      'MEIOS-FIOS',
      'ALVENARIA'
    ])
  })
})

describe('medida e lançamento pela unidade', () => {
  it('leva a unidade à forma de medir', () => {
    expect(medidaDaUnidade('ha')).toEqual({
      modo: 'extensao_largura',
      fator: 0.0001,
      unidade: 'ha'
    })
    expect(medidaDaUnidade('km').modo).toBe('extensao')
    expect(medidaDaUnidade('m²')).toEqual({ modo: 'extensao_largura', fator: 1, unidade: 'm²' })
    expect(medidaDaUnidade('m³').modo).toBe('dimensoes')
    expect(medidaDaUnidade('t')).toEqual({ modo: 'dimensoes', fator: 2.4, unidade: 't' })
    expect(medidaDaUnidade('un').modo).toBe('contagem')
    expect(medidaDaUnidade('vb').modo).toBe('quantidade')
  })

  it('escolhe o desenho do lançamento do tipo', () => {
    const a = (u: string): { descricao: string; unidade: string } => ({
      descricao: 'x',
      unidade: u
    })
    expect(lancamentoDoTipo([a('ha')], true)).toEqual({
      layout: 'area_lado',
      executor: 'equipamento'
    })
    expect(lancamentoDoTipo([a('ha')], false).layout).toBe('area_tres_lados')
    expect(lancamentoDoTipo([a('km')], false).layout).toBe('extensao')
    expect(lancamentoDoTipo([a('t'), a('t')], false).layout).toBe('dimensoes')
    expect(lancamentoDoTipo([a('m'), a('un')], false).layout).toBe('contagem')
  })
})

describe('sugestões contra o que a obra tem', () => {
  it('casa o contrato pelo número', () => {
    const cs = [
      { id: 'c10', numero: '10', nome: '010/2026 Conserva' },
      { id: 'c11', numero: '11', nome: null }
    ]
    expect(sugerirContrato('010/2026 - CONSERVA', cs)).toBe('c10')
    expect(sugerirContrato('011/2026 - CERCA', cs)).toBe('c11')
    expect(sugerirContrato('012/2026', cs)).toBeNull()
  })

  it('casa o encarregado pelas palavras do nome', () => {
    const es = [
      { id: 'e1', nome: 'RV - Ana Maria de Souza', ativo: true },
      { id: 'e2', nome: 'Carlos Lima', ativo: true },
      { id: 'e3', nome: 'RV - Carlos Lima Neto', ativo: false }
    ]
    expect(sugerirEncarregado('ANA SOUZA', es)).toBe('e1')
    expect(sugerirEncarregado('CARLOS LIMA', es)).toBe('e2')
    expect(sugerirEncarregado('JOAO', es)).toBeNull()
  })

  it('casa a equipe pelo número e pelo começo das palavras do tipo, uma vez cada', () => {
    const ex = [
      { id: 'm1', nome: 'Mec 01', ativo: true },
      { id: 'u2', nome: 'Multi 02', ativo: true },
      { id: 'p1', nome: 'EPS 01', ativo: true },
      { id: 'h1', nome: 'Herbicida 01', ativo: true }
    ]
    const r = sugerirEquipes(
      [
        { tipo: 'ROÇADA MECANIZADA', numero: '01', nome: 'ROÇADA MECANIZADA 01' },
        { tipo: 'MULTIFUNCIONAL', numero: '02', nome: 'MULTIFUNCIONAL 02' },
        { tipo: 'EPS - BATE ESTACA', numero: '01', nome: 'EPS - BATE ESTACA 01' },
        { tipo: 'EPS - PINTURA', numero: '01', nome: 'EPS - PINTURA 01' },
        { tipo: 'CAPINA QUIMICA', numero: '01', nome: 'CAPINA QUIMICA 01' }
      ],
      ex
    )
    expect(r).toEqual(['m1', 'u2', 'p1', null, null])
  })
})

describe('sugerirServico', () => {
  const sv = [
    {
      id: 's9',
      descricao: 'Recomposição superficial',
      unidade: 't',
      apelidos: ['Execução de remendo superficial']
    },
    { id: 's6', descricao: 'Limpeza de OAC (un)', unidade: 'un', apelidos: [] },
    { id: 's51', descricao: 'Limpeza de OAC', unidade: 'm' },
    { id: 'a', descricao: 'Serviço A', unidade: 'un', apelidos: ['REPARO'] },
    { id: 'b', descricao: 'Serviço B', unidade: 'un', apelidos: ['Reparo'] }
  ]

  it('casa pelo nome do serviço antes do nome no pacote', () => {
    expect(sugerirServico('LIMPEZA DE OAC', sv)).toBe('s51')
    expect(sugerirServico('EXECUÇÃO DE REMENDO SUPERFICIAL', sv)).toBe('s9')
  })

  it('não escolhe quando o nome no pacote é de mais de um serviço', () => {
    expect(sugerirServico('REPARO', sv)).toBeNull()
    expect(sugerirServico('CAIAÇÃO', sv)).toBeNull()
  })
})

describe('montarPrevia e payload', () => {
  const ex: Existentes = {
    contratos: [{ id: 'c10', numero: '10', nome: null }],
    servicos: [{ id: 's1', descricao: 'Aplicação de herbicida', unidade: 'km' }],
    frentes: [
      { id: 'f1', nome: 'Roçada manual', ativa: true },
      { id: 'f2', nome: 'LIMPEZA DE DRENAGEM', ativa: true },
      { id: 'f3', nome: 'Velha', ativa: false }
    ],
    encarregados: [{ id: 'e1', nome: 'Ana Souza', ativo: true }],
    equipes: [{ id: 'q1', nome: 'Mec 01', ativo: true }],
    equipamentos: [{ id: 'tp1', apelido: 'TP 01' }]
  }
  const pv = montarPrevia(lerOrganograma(GRADE), ex)

  it('aponta o que já existe e o que nasce', () => {
    expect(pv.contratos.map((c) => [c.numero, c.id])).toEqual([
      ['010/2026', 'c10'],
      ['011/2026', null]
    ])
    expect(pv.servicos.find((s) => s.nome === 'APLICAÇÃO DE HERBICIDA')?.id).toBe('s1')
    expect(pv.tipos.find((t) => t.nome === 'ROÇADA MANUAL')?.id).toBe('f1')
    expect(pv.tipos.find((t) => t.nome === 'ROÇADA MECANIZADA')).toMatchObject({
      layout: 'area_lado',
      executor: 'equipamento'
    })
    expect(pv.encarregados.map((e) => e.id)).toEqual(['e1', null, null])
    expect(pv.equipes.find((q) => q.nome === 'ROÇADA MECANIZADA 01')).toMatchObject({
      id: 'q1',
      semEquipamento: ['TP 02']
    })
    expect(pv.desativar).toEqual(['f2'])
  })

  it('o payload liga tudo pelas referências', () => {
    const p = payloadDaPrevia(pv) as {
      equipes: { nome: string; tipo: string; contrato: string; encarregado: string }[]
      tipos: { ref: string; servicos: string[] }[]
      desativar_tipos: string[]
    }
    const q = p.equipes.find((x) => x.nome === 'ROÇADA MANUAL 04')!
    expect(q).toMatchObject({
      tipo: 'rocada manual',
      contrato: '011 2026 cerca a cerca',
      encarregado: 'carlos lima'
    })
    expect(p.tipos.find((t) => t.ref === 'multifuncional')?.servicos).toEqual([
      'limpeza de oac',
      'poda de arvores',
      'caiacao'
    ])
    expect(p.desativar_tipos).toEqual(['f2'])
  })
})
