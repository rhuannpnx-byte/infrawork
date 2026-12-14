import { describe, expect, it } from 'vitest'
import {
  equipesDasTarefas,
  somarEnviados,
  tarefasDaEntrada,
  tarefasDaEquipe,
  type DemandaDaEntrada,
  type TrechoDaEntrada,
} from './entrada'

const SEMANA = { inicio: '2026-12-07' } // segunda

function demanda(
  id: string,
  prazo: string | null,
  mais: Partial<DemandaDaEntrada['item']> & { situacao?: DemandaDaEntrada['situacao'] } = {},
): DemandaDaEntrada {
  const { situacao = 'aberto', ...item } = mais
  return {
    situacao,
    item: {
      id,
      prazo_em: prazo,
      numero: '100',
      ordem: 1,
      equipe_id: 'eq-1',
      equipe_nome: 'Roçada manual 01',
      ...item,
    },
  }
}

function trecho(id: string, dias: number[], mais: Partial<TrechoDaEntrada> = {}): TrechoDaEntrada {
  return { id, dias, equipe_id: 'eq-1', equipe_nome: 'Roçada manual 01', demanda: null, ...mais }
}

const ids = (t: { id: string }[]) => t.map((x) => x.id)

describe('tarefasDaEntrada', () => {
  it('junta demandas e trechos pela ordem do prazo, com o sem prazo no fim', () => {
    const lista = tarefasDaEntrada(
      [
        demanda('d-sem-prazo', null),
        demanda('d-quinta', '2026-12-10T12:00:00'),
        demanda('d-vencida', '2026-12-01T08:00:00'),
      ],
      [trecho('t-sexta', [1, 2, 3, 4, 5]), trecho('t-terca', [1, 2])],
      SEMANA,
    )
    expect(ids(lista)).toEqual(['d-vencida', 't-terca', 'd-quinta', 't-sexta', 'd-sem-prazo'])
    expect(lista.map((t) => t.tipo)).toEqual(['demanda', 'trecho', 'demanda', 'trecho', 'demanda'])
  })

  it('o trecho vale até o fim do último dia programado; sem dias, até domingo', () => {
    const lista = tarefasDaEntrada(
      [demanda('d-sexta-noite', '2026-12-11T22:00:00'), demanda('d-sabado', '2026-12-12T00:30:00')],
      [trecho('t-sexta', [5]), trecho('t-semana', [])],
      SEMANA,
    )
    expect(ids(lista)).toEqual(['d-sexta-noite', 't-sexta', 'd-sabado', 't-semana'])
  })

  it('só entram os itens de demanda por fazer', () => {
    const lista = tarefasDaEntrada(
      [
        demanda('aberto', null),
        demanda('andando', null, { situacao: 'em_atendimento', ordem: 2 }),
        demanda('atendido', null, { situacao: 'atendido' }),
        demanda('cancelado', null, { situacao: 'cancelado' }),
      ],
      [],
      SEMANA,
    )
    expect(ids(lista)).toEqual(['aberto', 'andando'])
  })

  it('o trecho que atende uma demanda por fazer não aparece: é a tarefa da demanda', () => {
    const liga = (item_id: string) => ({ demanda: { item_id } as TrechoDaEntrada['demanda'] })
    const lista = tarefasDaEntrada(
      [demanda('d-1', null), demanda('d-2', null, { situacao: 'atendido' })],
      [trecho('t-da-d1', [5], liga('d-1')), trecho('t-da-d2', [5], liga('d-2')), trecho('t-solto', [5])],
      SEMANA,
    )
    expect(ids(lista)).toEqual(['t-da-d2', 't-solto', 'd-1'])
  })

  it('no mesmo prazo a demanda vem antes do trecho, e as demandas vão pelo número e pela ordem', () => {
    const fimDeSexta = new Date(2026, 11, 11, 23, 59, 59).toISOString()
    const lista = tarefasDaEntrada(
      [
        demanda('n10-item2', fimDeSexta, { numero: '10', ordem: 2 }),
        demanda('n9', fimDeSexta, { numero: '9' }),
        demanda('n10-item1', fimDeSexta, { numero: '10', ordem: 1 }),
      ],
      [trecho('t-sexta', [5])],
      SEMANA,
    )
    expect(ids(lista)).toEqual(['n9', 'n10-item1', 'n10-item2', 't-sexta'])
  })

  it('sem a semana atual guardada, os trechos ficam de fora', () => {
    expect(ids(tarefasDaEntrada([demanda('d', null)], [trecho('t', [1])], null))).toEqual(['d'])
  })

  it('prazo ilegível conta como sem prazo', () => {
    const lista = tarefasDaEntrada([demanda('ruim', 'ontem'), demanda('boa', '2026-12-08T10:00:00')], [], SEMANA)
    expect(ids(lista)).toEqual(['boa', 'ruim'])
  })

  it('a ordem dada pelo escritório vem primeiro; o que não tem posição vem depois, pelo prazo', () => {
    const lista = tarefasDaEntrada(
      [
        demanda('d-vencida', '2026-12-01T08:00:00'),
        demanda('d-segunda', '2026-12-12T10:00:00', { prioridade: 2 }),
        demanda('d-quinta', '2026-12-10T12:00:00'),
        demanda('d-posicao-ruim', '2026-12-09T12:00:00', { prioridade: 0 }),
      ],
      [trecho('t-primeiro', [], { prioridade: 1 }), trecho('t-terca', [1, 2], { prioridade: null })],
      SEMANA,
    )
    expect(ids(lista)).toEqual(['t-primeiro', 'd-segunda', 'd-vencida', 't-terca', 'd-posicao-ruim', 'd-quinta'])
  })
})

describe('equipes da entrada', () => {
  const lista = tarefasDaEntrada(
    [
      demanda('d-1', null),
      demanda('d-2', null, { equipe_id: 'eq-2', equipe_nome: 'Roçada manual 02', ordem: 2 }),
      demanda('d-3', null, { equipe_id: 'eq-10', equipe_nome: 'Roçada manual 10', ordem: 3 }),
    ],
    [trecho('t-1', [5]), trecho('t-2', [5], { equipe_id: null, equipe_nome: null })],
    SEMANA,
  )

  it('lista as equipes com tarefa, pelo nome (o número conta como número)', () => {
    expect(equipesDasTarefas(lista)).toEqual([
      { id: 'eq-1', nome: 'Roçada manual 01', n: 2 },
      { id: 'eq-2', nome: 'Roçada manual 02', n: 1 },
      { id: 'eq-10', nome: 'Roçada manual 10', n: 1 },
    ])
  })

  it('filtra pela equipe; sem equipe escolhida, vão todas', () => {
    expect(ids(tarefasDaEquipe(lista, 'eq-1'))).toEqual(['t-1', 'd-1'])
    expect(tarefasDaEquipe(lista, null)).toHaveLength(5)
    expect(tarefasDaEquipe(lista, 'eq-99')).toEqual([])
  })
})

describe('somarEnviados', () => {
  it('soma as tarefas concluídas e os lançamentos sem tarefa', () => {
    expect(
      somarEnviados(
        { enviadosHoje: 2, aguardando: 1 },
        { enviadosHoje: 1, aguardando: 0 },
        { enviadosHoje: 3, aguardando: 2 },
      ),
    ).toEqual({ enviadosHoje: 6, aguardando: 3 })
    expect(somarEnviados()).toEqual({ enviadosHoje: 0, aguardando: 0 })
  })
})
