import { describe, expect, it } from 'vitest'
import {
  FILTRO_VAZIO,
  SEM_ENCARREGADO,
  comparar,
  faltas,
  filtrar,
  formMudou,
  formParaEditar,
  horaDoInstante,
  lerHistorico,
  lerJornadas,
  linhaExtra,
  paraEnvio,
  resumoDaMudanca,
  validarJornada,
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

  it('o item de padrão zero só aparece quando a equipe usou', () => {
    const e = equipes()[1]!
    const retro = {
      categoria: 'equipamento' as const,
      descricao: 'Retroescavadeira',
      quantidade: 0,
      vinculo: null
    }
    e.padrao = [...e.padrao, retro]
    e.jornada!.efetivo = [
      { categoria: 'mao_de_obra', descricao: 'Capinador', quantidade: 5, padrao: 5, vinculo: null },
      {
        categoria: 'equipamento',
        descricao: 'Retroescavadeira',
        quantidade: 0,
        padrao: 0,
        vinculo: null
      }
    ]
    expect(comparar(e).map((c) => c.descricao)).toEqual(['Capinador'])
    expect(situacao(e)).toBe('completa')
    e.jornada!.efetivo[1]!.quantidade = 1
    expect(comparar(e).map((c) => [c.descricao, c.padrao, c.lancado])).toEqual([
      ['Capinador', 5, 5],
      ['Retroescavadeira', 0, 1]
    ])
    expect(situacao(e)).toBe('completa')
    // sem jornada: o padrão de hoje sem o item em zero
    e.jornada = null
    expect(comparar(e).map((c) => c.descricao)).toEqual(['Capinador'])
    // o formulário do escritório traz o item em zero, para lançar a quantidade do dia
    expect(formParaEditar(e, '08:00').efetivo.map((l) => [l.descricao, l.quantidade])).toEqual([
      ['Capinador', '5'],
      ['Retroescavadeira', '0']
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

describe('o escritório lança ou edita a jornada', () => {
  const equipes = lerJornadas(bruto()).equipes
  const aberta = equipes[0]
  const semAbrir = equipes.find((e) => e.equipe_id === 'e3')

  it('lê a origem e a última edição (a jornada sem o campo é do app)', () => {
    expect(aberta!.jornada!.origem).toBe('app')
    expect(aberta!.jornada!.editada_em).toBeNull()
    const web = lerJornadas({
      data: '2026-12-15',
      equipes: [
        {
          equipe_id: 'e9',
          nome: 'X',
          padrao: [],
          jornada: {
            id: 'j9',
            origem: 'web',
            editada_em: '2026-12-16T12:40:00Z',
            editada_por: 'Ana',
            efetivo: []
          }
        }
      ]
    }).equipes[0]!.jornada!
    expect(web.origem).toBe('web')
    expect(web.editada_por).toBe('Ana')
  })

  it('edita a partir das linhas da jornada; lança a partir do padrão cheio, com a hora de agora', () => {
    const editar = formParaEditar(aberta!, '09:00')
    expect(editar.hora).toBe('07:12')
    expect(editar.local).toBe('BR-452 km 196,4')
    expect(editar.efetivo.map((l) => [l.descricao, l.quantidade, l.padrao, l.extra])).toEqual([
      ['Encarregado', '1', 1, false],
      ['Roçador', '6', 8, false],
      ['Trator roçadeira', '1', 1, false]
    ])
    const lancar = formParaEditar(semAbrir!, '09:00')
    expect(lancar.hora).toBe('09:00')
    expect(lancar.local).toBe('')
    expect(lancar.efetivo.map((l) => [l.descricao, l.quantidade, l.padrao])).toEqual([
      ['Pedreiro', '2', 2],
      ['Servente', '5', 5]
    ])
  })

  it('cobra a hora (formato e não depois de agora), o nome da linha incluída, repetição e a quantidade', () => {
    const f = formParaEditar(aberta!, '')
    expect(validarJornada(f, '08:00')).toEqual({})
    expect(validarJornada({ ...f, hora: '' }, null).hora).toMatch(/Informe a hora/)
    expect(validarJornada({ ...f, hora: '7h' }, null).hora).toMatch(/07:30/)
    expect(validarJornada(f, '07:00').hora).toMatch(/ainda não chegou/)
    expect(validarJornada(f, null)).toEqual({})
    const extra = linhaExtra('mao_de_obra')
    const repetida = { ...linhaExtra('mao_de_obra'), descricao: ' roçador ' }
    const ruim = { ...f.efetivo[1]!, quantidade: '1000' }
    const erros = validarJornada({ ...f, efetivo: [f.efetivo[0]!, ruim, extra, repetida] }, null)
    expect(erros[`linha:${ruim.chave}`]).toMatch(/0 a 999/)
    expect(erros[`linha:${extra.chave}`]).toMatch(/Informe o nome/)
    expect(
      validarJornada({ ...f, efetivo: [...f.efetivo, repetida] }, null)[`linha:${repetida.chave}`]
    ).toMatch(/Já está na lista/)
    expect(validarJornada({ ...f, efetivo: [] }, null).efetivo).toMatch(/ao menos uma/)
  })

  it('manda o efetivo com números e o nome limpo; percebe o que mudou', () => {
    const f = formParaEditar(aberta!, '')
    const extra = { ...linhaExtra('equipamento'), descricao: ' Caminhão pipa ', quantidade: '2' }
    const novo = { ...f, local: ' km 197 ', efetivo: [...f.efetivo, extra] }
    const envio = paraEnvio(novo, 'e1', '2026-12-15')
    expect(envio.local_texto).toBe('km 197')
    expect(envio.efetivo.at(-1)).toEqual({
      categoria: 'equipamento',
      descricao: 'Caminhão pipa',
      quantidade: 2,
      padrao: null,
      vinculo: null
    })
    expect(formMudou(f, formParaEditar(aberta!, ''))).toBe(false)
    expect(formMudou(f, novo)).toBe(true)
  })

  it('o histórico: a hora no fuso da obra e o resumo do que mudou', () => {
    expect(horaDoInstante('2026-12-15T10:12:00Z')).toBe('07:12')
    const [aberturaApp, edicao, remocao] = lerHistorico([
      {
        acao: 'aberta',
        origem: 'app',
        por_nome: 'Conta da equipe',
        em: '2026-12-15T10:12:00Z',
        antes: null,
        depois: {}
      },
      {
        acao: 'editada',
        origem: 'web',
        por_nome: 'Ana',
        em: '2026-12-16T12:40:00Z',
        antes: {
          aberta_em: '2026-12-15T10:12:00Z',
          efetivo: [{ categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 8 }],
          foto_app_uuid: 'a',
          local_texto: 'km 196'
        },
        depois: {
          aberta_em: '2026-12-15T10:30:00Z',
          efetivo: [{ categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 6 }],
          foto_app_uuid: 'b',
          local_texto: 'km 197'
        }
      },
      {
        acao: 'editada',
        origem: 'web',
        em: '2026-12-16T12:50:00Z',
        antes: { aberta_em: '2026-12-15T10:30:00Z', efetivo: [], foto_app_uuid: 'b' },
        depois: { aberta_em: '2026-12-15T10:30:00Z', efetivo: [], foto_app_uuid: null }
      }
    ])
    expect(aberturaApp!.acao).toBe('aberta')
    expect(resumoDaMudanca(aberturaApp!)).toBe('')
    expect(edicao!.por).toBe('Ana')
    expect(resumoDaMudanca(edicao!)).toBe('Roçador 8 → 6 · hora 07:12 → 07:30 · local · foto')
    expect(resumoDaMudanca(remocao!)).toBe('foto removida')
  })
})
