import { describe, expect, it } from 'vitest'
import {
  FILTRO_VAZIO,
  SEM_ENCARREGADO,
  comparar,
  faltas,
  filtrar,
  lerJornadas,
  opcoesDosFiltros,
  resumoDoDia,
  resumoDoEfetivo,
  rotuloDoDia,
  situacao,
  textoDasFaltas,
  type EquipeDoDia
} from './calculo'

const PADRAO = [
  { categoria: 'mao_de_obra', descricao: 'Encarregado', quantidade: 1, vinculo: 'propria' },
  { categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 8, vinculo: 'propria' },
  { categoria: 'equipamento', descricao: 'Trator roçadeira', quantidade: 1, vinculo: null }
]

function bruto(): unknown {
  return {
    data: '2026-12-15',
    equipes: [
      {
        equipe_id: 'e1',
        nome: 'Roçada 02',
        tipo: 'Roçada mecanizada',
        encarregado_id: 'enc1',
        encarregado: 'José',
        padrao: PADRAO,
        lancamentos: 2,
        demandas: 0,
        jornada: {
          id: 'j1',
          data: '2026-12-15',
          aberta_em: '2026-12-15T10:12:00Z',
          hora: '07:12',
          aberta_por: 'Conta da equipe',
          efetivo: [
            { categoria: 'mao_de_obra', descricao: 'Encarregado', quantidade: 1, padrao: 1 },
            { categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 6, padrao: 8 },
            { categoria: 'equipamento', descricao: 'Trator roçadeira', quantidade: 1, padrao: 1 }
          ],
          foto: { id: 'f1', storage_bucket: 'fotos', storage_key: 'a/b/jornada/j1.jpg' },
          local_texto: 'BR-452 km 196,4'
        }
      },
      {
        equipe_id: 'e2',
        nome: 'Capina 01',
        tipo: 'Capina',
        encarregado_id: 'enc1',
        encarregado: 'José',
        padrao: [{ categoria: 'mao_de_obra', descricao: 'Capinador', quantidade: 5 }],
        lancamentos: 0,
        demandas: 0,
        jornada: {
          id: 'j2',
          hora: '07:31',
          efetivo: [{ categoria: 'mao_de_obra', descricao: 'Capinador', quantidade: 5, padrao: 5 }],
          foto: null
        }
      },
      {
        equipe_id: 'e3',
        nome: 'Drenagem 01',
        tipo: 'Drenagem',
        encarregado_id: 'enc2',
        encarregado: 'Rui',
        padrao: [
          { categoria: 'mao_de_obra', descricao: 'Pedreiro', quantidade: 2 },
          { categoria: 'mao_de_obra', descricao: 'Servente', quantidade: 5 }
        ],
        lancamentos: 1,
        demandas: 1,
        jornada: null
      },
      {
        equipe_id: 'e4',
        nome: 'Sinalização 01',
        tipo: null,
        encarregado_id: null,
        encarregado: null,
        padrao: [],
        lancamentos: 0,
        demandas: 0,
        jornada: null
      }
    ]
  }
}

const equipes = (): EquipeDoDia[] => lerJornadas(bruto()).equipes

describe('jornada das equipes: leitura e situação', () => {
  it('lê a resposta do banco e diz a situação de cada equipe', () => {
    const [e1, e2, e3, e4] = equipes()
    expect(e1!.jornada?.foto?.storage_key).toBe('a/b/jornada/j1.jpg')
    expect(e2!.jornada?.foto).toBeNull()
    expect(situacao(e1!)).toBe('com_faltas')
    expect(situacao(e2!)).toBe('completa')
    expect(situacao(e3!)).toBe('trabalhou_sem_abrir')
    expect(situacao(e4!)).toBe('nao_abriu')
  })

  it('compara o lançado com o padrão da época da abertura', () => {
    const [e1, , e3] = equipes()
    expect(comparar(e1!)).toEqual([
      { categoria: 'mao_de_obra', descricao: 'Encarregado', padrao: 1, lancado: 1 },
      { categoria: 'mao_de_obra', descricao: 'Roçador', padrao: 8, lancado: 6 },
      { categoria: 'equipamento', descricao: 'Trator roçadeira', padrao: 1, lancado: 1 }
    ])
    expect(faltas(e1!).map((f) => f.descricao)).toEqual(['Roçador'])
    expect(textoDasFaltas(e1!)).toBe('Roçador 6 (padrão 8)')
    // sem jornada: o padrão de hoje, lançado zero, e nenhuma "falta" (ela não abriu)
    expect(comparar(e3!).map((c) => [c.descricao, c.padrao, c.lancado])).toEqual([
      ['Pedreiro', 2, 0],
      ['Servente', 5, 0]
    ])
    expect(faltas(e3!)).toEqual([])
  })

  it('usa o padrão de hoje quando a linha da jornada não guardou o da época', () => {
    const e = equipes()[0]!
    e.jornada!.efetivo = [
      { categoria: 'mao_de_obra', descricao: 'roçador', quantidade: 7, padrao: null, vinculo: null }
    ]
    expect(comparar(e)).toEqual([
      { categoria: 'mao_de_obra', descricao: 'roçador', padrao: 8, lancado: 7 }
    ])
  })

  it('resume o efetivo no cartão', () => {
    const [e1, e2, e3, e4] = equipes()
    expect(resumoDoEfetivo(e1!)).toBe('7 de 9 pessoas · 1 equipamento')
    expect(resumoDoEfetivo(e2!)).toBe('5 pessoas')
    expect(resumoDoEfetivo(e3!)).toBe('padrão: 7 pessoas')
    expect(resumoDoEfetivo(e4!)).toBe('sem efetivo padrão')
  })
})

describe('jornada das equipes: resumo do dia e filtros', () => {
  it('soma pessoas e equipamentos só das equipes que abriram', () => {
    expect(resumoDoDia(equipes())).toEqual({
      equipes: 4,
      abertas: 2,
      semAbertura: 2,
      trabalhouSemAbrir: 1,
      comFaltas: 1,
      pessoas: 12,
      pessoasPadrao: 14,
      equipamentos: 1,
      equipamentosPadrao: 1
    })
  })

  it('filtra por encarregado, tipo e situação', () => {
    const lista = equipes()
    const ids = (f: Partial<typeof FILTRO_VAZIO>): string[] =>
      filtrar(lista, { ...FILTRO_VAZIO, ...f }).map((e) => e.equipe_id)
    expect(ids({})).toEqual(['e1', 'e2', 'e3', 'e4'])
    expect(ids({ encarregado: 'enc1' })).toEqual(['e1', 'e2'])
    expect(ids({ encarregado: SEM_ENCARREGADO })).toEqual(['e4'])
    expect(ids({ tipo: 'Drenagem' })).toEqual(['e3'])
    expect(ids({ situacao: 'abriram' })).toEqual(['e1', 'e2'])
    expect(ids({ situacao: 'com_faltas' })).toEqual(['e1'])
    expect(ids({ situacao: 'sem_abertura' })).toEqual(['e3', 'e4'])
  })

  it('monta as opções dos filtros a partir das equipes', () => {
    const o = opcoesDosFiltros(equipes())
    expect(o.encarregados.map((x) => x.rotulo)).toEqual(['José', 'Rui', 'Sem encarregado'])
    expect(o.tipos.map((x) => x.valor)).toEqual(['Capina', 'Drenagem', 'Roçada mecanizada'])
  })

  it('escreve o dia com a semana', () => {
    expect(rotuloDoDia('2026-12-15')).toBe('ter 15/12/2026')
    expect(rotuloDoDia('2026-12-20')).toBe('dom 20/12/2026')
  })
})
