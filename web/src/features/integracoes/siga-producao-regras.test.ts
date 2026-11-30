// O que a linha da produção leva do cadastro do SIGA (_shared/siga-producao-regras.ts): o encarregado da equipe no
// projeto, a prioridade do serviço no projeto e o material do serviço, como o SIGA web grava. A gravação de verdade
// é provada contra a cópia local (scripts/siga-local/producao-teste.mjs).
import { describe, expect, it } from 'vitest'
import {
  colunasQueMudam,
  encarregadoDaLinha,
  igual,
  materialDaLinha,
  prioridadeDaLinha,
  type ServicoDoCatalogo
} from '../../../supabase/functions/_shared/siga-producao-regras'

const comMaterial: ServicoDoCatalogo = {
  unidade_id: 3,
  unidade: 'm3',
  material_id: 12,
  material: 'CBUQ faixa C',
  material_unidade_id: 5,
  material_unidade: 'ton'
}
const semMaterial: ServicoDoCatalogo = {
  unidade_id: 3,
  unidade: 'm3',
  material_id: null,
  material: null,
  material_unidade_id: null,
  material_unidade: null
}

describe('encarregado da linha', () => {
  it('é sempre o da equipe no projeto, mesmo que o lançamento aponte outro', () => {
    expect(
      encarregadoDaLinha({ id: 33, nome: 'Da equipe' }, { id: 99, nome: 'Escolhido' })
    ).toEqual({
      id: 33,
      nome: 'Da equipe',
      daEquipe: true
    })
    expect(encarregadoDaLinha({ id: 33, nome: 'Da equipe' }, null)).toMatchObject({
      id: 33,
      daEquipe: true
    })
  })

  it('sem o vínculo da equipe no SIGA, vai o do lançamento', () => {
    expect(encarregadoDaLinha(null, { id: 99, nome: 'Escolhido' })).toEqual({
      id: 99,
      nome: 'Escolhido',
      daEquipe: false
    })
  })

  it('sem equipe e sem encarregado, fica vazio', () => {
    expect(encarregadoDaLinha(null, null)).toEqual({ id: null, nome: null, daEquipe: false })
  })
})

describe('prioridade da linha', () => {
  it('é a do serviço no projeto; sem o vínculo, N', () => {
    expect(prioridadeDaLinha('S')).toBe('S')
    expect(prioridadeDaLinha('N')).toBe('N')
    expect(prioridadeDaLinha(undefined)).toBe('N')
    expect(prioridadeDaLinha(null)).toBe('N')
    expect(prioridadeDaLinha(' s ')).toBe('S')
    expect(prioridadeDaLinha('X')).toBe('N')
  })
})

describe('material da linha', () => {
  it('serviço com material: código, nome e unidade do serviço, com a quantidade lançada', () => {
    expect(materialDaLinha(comMaterial, 12.345)).toEqual({
      material_id: 12,
      material_nome: 'CBUQ faixa C',
      material_qtd: 12.35,
      material_unidade_id: 5,
      material_unidade_nome: 'ton'
    })
  })

  it('serviço com material e lançamento sem quantidade: o material vai, com 0,00', () => {
    expect(materialDaLinha(comMaterial, null)).toEqual({
      material_id: 12,
      material_nome: 'CBUQ faixa C',
      material_qtd: 0,
      material_unidade_id: 5,
      material_unidade_nome: 'ton'
    })
  })

  it('serviço sem material no SIGA: nenhum material, nem que o lançamento tenha um (nome sem código não é gravado)', () => {
    const vazio = {
      material_id: null,
      material_nome: null,
      material_qtd: 0,
      material_unidade_id: null,
      material_unidade_nome: null
    }
    expect(materialDaLinha(semMaterial, null)).toEqual(vazio)
    expect(materialDaLinha(semMaterial, 40)).toEqual(vazio)
  })
})

describe('comparação com o que está no SIGA', () => {
  it('número com duas casas, texto sem as pontas e vazio igual a nulo', () => {
    expect(igual('10.00', 10)).toBe(true)
    expect(igual('10.00', 10.01)).toBe(false)
    expect(igual(' CBUQ ', 'CBUQ')).toBe(true)
    expect(igual('', null)).toBe(true)
    expect(igual(null, 0)).toBe(false)
  })
})

describe('lançamento que nasceu no SIGA: só muda o que foi alterado aqui', () => {
  const noSiga: Record<string, unknown> = {
    dt: '2026-11-20',
    servico_executado_id: 534,
    servico_executado_qtd: '100.00',
    servico_executado_prioridade: 'S',
    servico_executado_unidade_id: 3,
    servico_executado_unidade_nome: 'm3',
    equipe_id: 5,
    equipe_nome: 'Escavacao 01',
    encarregado_id: 33,
    encarregado_nome: 'Da equipe 5',
    trecho_id: 7,
    trecho_nome: 'Lote 1',
    obs: null,
    material_id: 12,
    material_nome: 'CBUQ faixa C',
    material_qtd: '0.00',
    material_unidade_id: 5,
    material_unidade_nome: 'ton'
  }
  const atual = (c: string): unknown => noSiga[c]
  const linha = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    ...noSiga,
    ...extra
  })
  const nada = { estacaMudou: false, encarregadoDaEquipe: true, temMaterial: false }

  it('nada mudou: nenhuma coluna', () => {
    expect(colunasQueMudam(atual, linha(), nada)).toEqual([])
  })

  it('a equipe mudou: vão a equipe e o encarregado dela no projeto', () => {
    const mudou = colunasQueMudam(
      atual,
      linha({
        equipe_id: 6,
        equipe_nome: 'Escavacao 02',
        encarregado_id: 38,
        encarregado_nome: 'Da equipe 6'
      }),
      nada
    )
    expect(mudou).toEqual(['equipe_id', 'equipe_nome', 'encarregado_id', 'encarregado_nome'])
  })

  it('a equipe mudou para uma sem encarregado no SIGA: vai o encarregado do lançamento', () => {
    const mudou = colunasQueMudam(
      atual,
      linha({
        equipe_id: 6,
        equipe_nome: 'Escavacao 02',
        encarregado_id: 99,
        encarregado_nome: 'Escolhido'
      }),
      { ...nada, encarregadoDaEquipe: false }
    )
    expect(mudou).toEqual(['equipe_id', 'equipe_nome', 'encarregado_id', 'encarregado_nome'])
  })

  it('a equipe não mudou: o encarregado da equipe que está no SIGA não é reescrito, mesmo que o cadastro de lá tenha mudado', () => {
    expect(
      colunasQueMudam(
        atual,
        linha({ encarregado_id: 40, encarregado_nome: 'Novo da equipe 5' }),
        nada
      )
    ).toEqual([])
  })

  it('a equipe não mudou e o SIGA não tem encarregado para ela: vai o do lançamento, se for outro', () => {
    const o = { ...nada, encarregadoDaEquipe: false }
    expect(
      colunasQueMudam(atual, linha({ encarregado_id: 99, encarregado_nome: 'Escolhido' }), o)
    ).toEqual(['encarregado_id', 'encarregado_nome'])
    expect(colunasQueMudam(atual, linha(), o)).toEqual([])
  })

  it('o serviço mudou: a unidade e a prioridade acompanham o código', () => {
    const mudou = colunasQueMudam(
      atual,
      linha({
        servico_executado_id: 666,
        servico_executado_unidade_id: 4,
        servico_executado_unidade_nome: 'm2',
        servico_executado_prioridade: 'N'
      }),
      nada
    )
    expect(mudou).toEqual([
      'servico_executado_id',
      'servico_executado_unidade_id',
      'servico_executado_unidade_nome',
      'servico_executado_prioridade'
    ])
  })

  it('a prioridade do cadastro mudou e o serviço não: a que está no SIGA fica', () => {
    expect(colunasQueMudam(atual, linha({ servico_executado_prioridade: 'N' }), nada)).toEqual([])
  })

  it('lançamento sem material não mexe na quantidade de material que está lá', () => {
    const comQtd = (c: string): unknown => (c === 'material_qtd' ? '7.50' : noSiga[c])
    expect(colunasQueMudam(comQtd, linha({ material_qtd: 0 }), nada)).toEqual([])
    const nulo = (c: string): unknown => (c === 'material_qtd' ? null : noSiga[c])
    expect(colunasQueMudam(nulo, linha({ material_qtd: 0 }), nada)).toEqual([])
  })

  it('lançamento com material: muda a quantidade; o material só entra onde não havia', () => {
    const o = { ...nada, temMaterial: true }
    expect(colunasQueMudam(atual, linha({ material_qtd: 8 }), o)).toEqual(['material_qtd'])
    const semNada = (c: string): unknown => (c.startsWith('material_') ? null : noSiga[c])
    expect(colunasQueMudam(semNada, linha({ material_qtd: 8 }), o)).toEqual([
      'material_qtd',
      'material_id',
      'material_nome',
      'material_unidade_id',
      'material_unidade_nome'
    ])
  })

  it('data, quantidade, observação, local e estaca seguem a regra de sempre', () => {
    const mudou = colunasQueMudam(
      atual,
      linha({
        dt: '2026-11-21',
        servico_executado_qtd: 101,
        obs: 'x',
        trecho_id: 8,
        trecho_nome: 'Lote 2'
      }),
      { ...nada, estacaMudou: true }
    )
    expect(mudou).toEqual([
      'dt',
      'servico_executado_qtd',
      'obs',
      'trecho_id',
      'trecho_nome',
      'estaca',
      'estaca_inicial',
      'estaca_final'
    ])
  })
})
