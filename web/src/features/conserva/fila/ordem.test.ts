import { describe, expect, it } from 'vitest'
import {
  filaParaGravar,
  filasDasEquipes,
  mover,
  ondeDaTarefa,
  oQueDaTarefa,
  prazoDaTarefa,
  temNovas,
  tituloDaTarefa,
  ultimoDiaDoTrecho,
  type DemandaDaFila,
  type PosicaoGravada,
  type TarefaDaFila,
  type TrechoDaFila
} from './ordem'

const SEMANA = '2026-12-14' // segunda

const demanda = (x: Partial<DemandaDaFila> & { id: string }): DemandaDaFila => ({
  equipe_id: 'e1',
  situacao: 'aberto',
  tipo_nome: 'TRO',
  numero: '2026-0001',
  ordem: 1,
  prazo_efetivo: null,
  servico_nome: 'Poda de árvores',
  elemento: null,
  acao: null,
  detalhe: null,
  trecho_nome: 'BR-060',
  local_texto: null,
  km_texto: '249,7',
  lado_rotulo: 'Sul',
  lado_texto: null,
  ...x
})

const trecho = (x: Partial<TrechoDaFila> & { id: string }): TrechoDaFila => ({
  equipe_id: 'e1',
  dias: [],
  servico_nome: 'Roçada manual',
  trecho_nome: 'BR-060',
  km_inicial: 393.6,
  km_final: 385,
  lados_texto: 'Sul / Norte',
  avanco_percentual: 0,
  concluido: false,
  demanda_item_id: null,
  quantidade_prevista: null,
  quantidade_executada: null,
  servico_unidade: null,
  obs: null,
  ...x
})

const posicao = (x: Partial<PosicaoGravada> & { posicao: number }): PosicaoGravada => ({
  equipe_id: 'e1',
  demanda_item_id: null,
  programacao_item_id: null,
  ...x
})

const ids = (l: { id: string }[] | undefined): string[] => (l ?? []).map((t) => t.id)

describe('ultimoDiaDoTrecho', () => {
  it('é o maior dia programado; sem dias, o domingo', () => {
    expect(ultimoDiaDoTrecho([1, 3, 5], SEMANA)).toBe('2026-12-18')
    expect(ultimoDiaDoTrecho([], SEMANA)).toBe('2026-12-20')
    expect(ultimoDiaDoTrecho([9, 0], SEMANA)).toBe('2026-12-20')
  })
})

describe('filasDasEquipes', () => {
  it('sem posição, segue a ordem do app: prazo, demanda antes do trecho, número e ordem do item', () => {
    const filas = filasDasEquipes(
      [
        demanda({ id: 'd-sem-prazo' }),
        demanda({ id: 'd2', numero: '2026-0010', prazo_efetivo: '2026-12-16T12:00:00-03:00' }),
        demanda({ id: 'd1b', numero: '2026-0002', ordem: 2, prazo_efetivo: '2026-12-18T23:59:59' }),
        demanda({ id: 'd1a', numero: '2026-0002', ordem: 1, prazo_efetivo: '2026-12-18T23:59:59' })
      ],
      [trecho({ id: 't-sexta', dias: [1, 2, 3, 4, 5] }), trecho({ id: 't-domingo' })],
      [],
      SEMANA
    )
    expect(ids(filas.get('e1'))).toEqual([
      'd2',
      'd1a',
      'd1b',
      't-sexta',
      't-domingo',
      'd-sem-prazo'
    ])
  })

  it('a posição dada pelo escritório vem antes de tudo, e o que não tem posição vem depois pelo prazo', () => {
    const filas = filasDasEquipes(
      [
        demanda({ id: 'd-vencida', prazo_efetivo: '2026-12-10T12:00:00-03:00' }),
        demanda({ id: 'd-depois', prazo_efetivo: '2026-12-19T12:00:00-03:00' })
      ],
      [trecho({ id: 't1' })],
      [
        posicao({ programacao_item_id: 't1', posicao: 1 }),
        posicao({ demanda_item_id: 'd-depois', posicao: 2 })
      ],
      SEMANA
    )
    expect(ids(filas.get('e1'))).toEqual(['t1', 'd-depois', 'd-vencida'])
    expect(temNovas(filas.get('e1')!)).toBe(true)
  })

  it('a posição gravada para outra equipe não vale depois que o item mudou de equipe', () => {
    const filas = filasDasEquipes(
      [
        demanda({ id: 'd1', equipe_id: 'e2' }),
        demanda({ id: 'd2', equipe_id: 'e2', numero: '2026-0009' })
      ],
      [],
      [posicao({ equipe_id: 'e1', demanda_item_id: 'd2', posicao: 1 })],
      SEMANA
    )
    const fila = filas.get('e2')!
    expect(ids(fila)).toEqual(['d1', 'd2'])
    expect(fila.every((t) => t.prioridade == null)).toBe(true)
  })

  it('o concluído some: item atendido ou cancelado, trecho concluído, e o que não tem equipe não entra', () => {
    const filas = filasDasEquipes(
      [
        demanda({ id: 'feito', situacao: 'atendido' }),
        demanda({ id: 'cancelado', situacao: 'cancelado' }),
        demanda({ id: 'em-atendimento', situacao: 'em_atendimento' }),
        demanda({ id: 'sem-equipe', equipe_id: null })
      ],
      [trecho({ id: 't-feito', concluido: true }), trecho({ id: 't-sem-equipe', equipe_id: null })],
      [],
      SEMANA
    )
    expect([...filas.keys()]).toEqual(['e1'])
    expect(ids(filas.get('e1'))).toEqual(['em-atendimento'])
  })

  it('o trecho que atende um item por fazer da mesma equipe é uma tarefa só, a da demanda', () => {
    const filas = filasDasEquipes(
      [demanda({ id: 'd1' }), demanda({ id: 'd-outra', equipe_id: 'e2' })],
      [
        trecho({ id: 't-da-d1', demanda_item_id: 'd1' }),
        trecho({ id: 't-da-outra', demanda_item_id: 'd-outra' }),
        trecho({ id: 't-de-atendida', demanda_item_id: 'atendida' })
      ],
      [],
      SEMANA
    )
    expect(ids(filas.get('e1'))).toEqual(['t-da-outra', 't-de-atendida', 'd1'])
  })

  it('sem a semana da programação, só as demandas', () => {
    const filas = filasDasEquipes([demanda({ id: 'd1' })], [trecho({ id: 't1' })], [], null)
    expect(ids(filas.get('e1'))).toEqual(['d1'])
  })
})

describe('mover e gravar', () => {
  it('leva o item para a posição pedida, sem sair dos limites', () => {
    expect(mover(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(mover(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(mover(['a', 'b', 'c'], 1, 99)).toEqual(['a', 'c', 'b'])
    expect(mover(['a', 'b', 'c'], 5, 0)).toEqual(['a', 'b', 'c'])
  })

  it('manda tipo e id na ordem da fila', () => {
    const filas = filasDasEquipes([demanda({ id: 'd1' })], [trecho({ id: 't1' })], [], SEMANA)
    expect(filaParaGravar(filas.get('e1')!)).toEqual([
      { tipo: 'programacao', id: 't1' },
      { tipo: 'demanda', id: 'd1' }
    ])
  })
})

describe('textos da tarefa', () => {
  const filas = filasDasEquipes(
    [
      demanda({ id: 'd1', numero: '25322026', ordem: 5, prazo_efetivo: '2026-12-15T17:00:00' }),
      demanda({
        id: 'd2',
        servico_nome: null,
        elemento: 'Placa',
        acao: 'Implantar',
        trecho_nome: null,
        local_texto: 'BR-452',
        lado_rotulo: null,
        lado_texto: 'Leste'
      })
    ],
    [trecho({ id: 't1', dias: [1, 2, 3, 4, 5] }), trecho({ id: 't2', km_final: 393.6 })],
    [],
    SEMANA
  )
  const fila = filas.get('e1')!
  const de = (id: string): TarefaDaFila => fila.find((t) => t.id === id)!

  it('título, o quê e onde', () => {
    expect(tituloDaTarefa(de('d1'))).toBe('TRO 25322026 · item 5')
    expect(oQueDaTarefa(de('d1'))).toBe('Poda de árvores')
    expect(ondeDaTarefa(de('d1'))).toBe('BR-060 · km 249,7 · Sul')
    expect(oQueDaTarefa(de('d2'))).toBe('Placa – Implantar')
    expect(ondeDaTarefa(de('d2'))).toBe('BR-452 · km 249,7 · Leste')
    expect(tituloDaTarefa(de('t1'))).toBe('Programação')
    expect(ondeDaTarefa(de('t1'))).toBe('BR-060 · km 393,6 → 385 · Sul / Norte')
    expect(ondeDaTarefa(de('t2'))).toBe('BR-060 · km 393,6 · Sul / Norte')
  })

  it('prazo com o tom', () => {
    const segunda10h = new Date(2026, 11, 14, 10, 0).getTime()
    const terca10h = new Date(2026, 11, 15, 10, 0).getTime()
    const sabado = new Date(2026, 11, 19, 10, 0).getTime()
    expect(prazoDaTarefa(de('d1'), segunda10h)).toEqual({ texto: 'Vence 15/12', tom: 'normal' })
    expect(prazoDaTarefa(de('d1'), terca10h)).toEqual({ texto: 'Vence hoje 17:00', tom: 'atencao' })
    expect(prazoDaTarefa(de('d1'), sabado)).toEqual({ texto: 'Venceu 15/12', tom: 'vencido' })
    expect(prazoDaTarefa(de('t1'), segunda10h)).toEqual({ texto: 'Até sexta', tom: 'normal' })
    expect(prazoDaTarefa(de('t1'), sabado)).toEqual({ texto: 'Era até sexta', tom: 'vencido' })
    expect(prazoDaTarefa(de('d2'), segunda10h)).toBeNull()
  })
})
