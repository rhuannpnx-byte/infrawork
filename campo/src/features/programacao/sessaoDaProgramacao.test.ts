import { describe, expect, it } from 'vitest'
import type { LocalDto } from '@/types/dtos'
import type { ItemProgramadoDto } from '@/types/programacao'
import { juntarLancamentos, lancamentosDaSessao, sugestaoDaProgramacao } from './sessaoDaProgramacao'

/** A BR-060 de teste: numeração em km a partir do 385, crescente; lados Sul e Norte. */
const br060: LocalDto = {
  id: 'br060',
  nome: 'BR-060',
  tipo: 'eixo',
  ordem: 1,
  comprimento_m: 20_000,
  geometry_comprimento_m: 20_000,
  unidade_espaco_padrao: 'km',
  unidade_custom_label: null,
  unidade_custom_divisor_m: null,
  marcador_valor_inicial: 385,
  geometry_sentido: 'natural',
  lado_rotulos: { LD: 'Sul', CC: 'Canteiro central', LE: 'Norte' },
}

const item: ItemProgramadoDto = {
  id: 'i1',
  ordem: 1,
  frente_id: 'rocada',
  frente_nome: 'Roçada mecanizada',
  frente_layout: 'area_lado',
  executor: 'equipamento',
  equipamento_id: 'tp03',
  equipamento_apelido: 'TP 03',
  equipe_id: 'eq1',
  equipe_nome: 'Roçada 1',
  trecho_id: 'br060',
  trecho_nome: 'BR-060',
  trecho_unidade: 'km',
  lados: [
    { lado: 'LD', rotulo: 'Sul' },
    { lado: 'LE', rotulo: 'Norte' },
  ],
  lados_texto: 'Sul / Norte',
  // do km 393,6 ao 385: decrescente
  posicao_inicio_m: 8600,
  posicao_fim_m: 0,
  km_inicial: 393.6,
  km_final: 385,
  dias: [],
  area: 'Conservação',
  interdicao: null,
  obs: null,
  demanda: null,
  executado: {
    medida: 'extensao',
    extensao_programada_m: 17200,
    extensao_executada_m: 0,
    percentual: 0,
    lancamentos: 0,
    ultimo_lancamento: null,
  },
}

const prog = { lado: 'LD' as const, semanaInicio: '2026-11-30', semanaFim: '2026-12-06' }
const sessao = { dt: '2026-12-01', frenteId: 'rocada', equipamentoId: 'tp03', equipeId: 'eq1' }

describe('"Lançar aqui": o formulário vem com o local, o lado e o km onde a execução parou', () => {
  it('nada executado: o km inicial do item no texto que o campo aceita, o primeiro lado e o km de cada lado', () => {
    expect(sugestaoDaProgramacao(prog, item, [br060], [])).toEqual({
      localId: 'br060',
      localNome: 'BR-060 (km 385 – km 405)',
      estacaInicial: '393+600',
      estacaFinal: '',
      lado: 'LD',
      ladoNome: 'Sul',
      kmPorLado: { LD: '393+600', LE: '393+600' },
    })
  })

  it('o lançamento desta sessão (ainda não finalizada) já conta: o próximo começa onde ele terminou', () => {
    const daSessao = lancamentosDaSessao(sessao, [
      { id: 'a', servico: {} as never, qtd: 1, localId: 'br060', localNome: null, estacaInicial: '393+600', estacaFinal: '392+100', posicaoInicioM: 8600, posicaoFimM: 7100, materialQtd: null, obs: null, lado: 'LD' },
    ])
    const r = sugestaoDaProgramacao(prog, item, [br060], juntarLancamentos([], daSessao))
    expect(r).toMatchObject({ estacaInicial: '392+100', lado: 'LD', kmPorLado: { LD: '392+100', LE: '393+600' } })
  })

  it('o lado escolhido que o local não tem cai no primeiro; um lado só não leva o km por lado', () => {
    const umLado = { ...item, lados: [{ lado: 'LE' as const, rotulo: 'Norte' }] }
    expect(sugestaoDaProgramacao({ ...prog, lado: 'CC' }, umLado, [br060], [])).toMatchObject({
      lado: 'LE',
      ladoNome: 'Norte',
      kmPorLado: undefined,
    })
  })

  it('o local que o catálogo não tem: nada a sugerir', () => {
    expect(sugestaoDaProgramacao(prog, { ...item, trecho_id: 'outro' }, [br060], [])).toBeNull()
  })

  it('a fila e a sessão juntas: o lançamento reaberto na sessão vale (pode ter sido editado)', () => {
    const fila = [
      { id: 'a', dt: '2026-12-01', equipeId: 'eq1', localId: 'br060', posicaoInicioM: 1, posicaoFimM: 2 },
      { id: 'b', dt: '2026-12-01', equipeId: 'eq1', localId: 'br060', posicaoInicioM: 3, posicaoFimM: 4 },
    ]
    const daSessao = [{ id: 'a', dt: '2026-12-01', equipeId: 'eq1', localId: 'br060', posicaoInicioM: 5, posicaoFimM: 6 }]
    expect(juntarLancamentos(fila, daSessao).map((l) => [l.id, l.posicaoInicioM])).toEqual([
      ['b', 3],
      ['a', 5],
    ])
  })
})
