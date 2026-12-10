import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { CatCatalogo } from '@/core/db/entities'
import { useProducaoStore } from '@/features/producao/producaoStore'
import type { LocalDto } from '@/types/dtos'
import type { DemandaItemDto } from '@/types/demandas'
import { abrirSessaoDaDemanda, sugestaoDaDemanda } from './sessaoDaDemanda'

const br452: LocalDto = {
  id: 'br452',
  nome: 'BR-452',
  tipo: 'eixo',
  ordem: 1,
  comprimento_m: 200_000,
  geometry_comprimento_m: 200_000,
  unidade_espaco_padrao: 'km',
  unidade_custom_label: null,
  unidade_custom_divisor_m: null,
  marcador_valor_inicial: 0,
  geometry_sentido: 'natural',
  lado_rotulos: { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' },
}

describe('"Lançar a produção" do item: o formulário vem com o local, o km e o lado', () => {
  it('faixa: km inicial e final no texto que o campo aceita; o lado com o nome do local', () => {
    expect(
      sugestaoDaDemanda(
        { trechoId: 'br452', posicaoInicioM: 100_200, posicaoFimM: 100_900, lado: 'LD' },
        [br452],
      ),
    ).toEqual({
      localId: 'br452',
      // o nome do local como o formulário mostra (com o intervalo de km)
      localNome: 'BR-452 (km 0 – km 200)',
      estacaInicial: '100+200',
      estacaFinal: '100+900',
      lado: 'LD',
      ladoNome: 'Leste',
    })
  })

  it('ponto (sem o km final) e lado que o local não tem: só o que vale', () => {
    const r = sugestaoDaDemanda(
      { trechoId: 'br452', posicaoInicioM: 50_300, posicaoFimM: null, lado: 'CC' },
      [{ ...br452, lado_rotulos: { LD: 'Leste', LE: 'Oeste' } }],
    )
    expect(r).toMatchObject({
      estacaInicial: '50+300',
      estacaFinal: '',
      lado: null,
      ladoNome: null,
    })
  })

  it('item sem local, ou local que o catálogo não tem: nada a sugerir', () => {
    expect(
      sugestaoDaDemanda({ trechoId: null, posicaoInicioM: 1, posicaoFimM: null, lado: null }, [
        br452,
      ]),
    ).toBeNull()
    expect(
      sugestaoDaDemanda({ trechoId: 'outro', posicaoInicioM: 1, posicaoFimM: null, lado: null }, [
        br452,
      ]),
    ).toBeNull()
    expect(sugestaoDaDemanda(null, [br452])).toBeNull()
  })
})

describe('"Lançar a produção" na obra do organograma: a equipe do item manda', () => {
  // a sessão guarda o rascunho no aparelho; no teste não há onde guardar (o aviso do zustand não interessa)
  beforeAll(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
  const frente = (id: string, nome: string, executor: 'equipe' | 'equipamento') => ({
    id,
    nome,
    layout: 'area_lado',
    executor,
    contrato: null,
    servicos: [],
    rotulos: {},
  })
  const catalogo = {
    obra: {
      id: 'o',
      codigo: 'C',
      nome: 'Conserva',
      empresa_id: 'x',
      modalidade: 'conserva',
      organograma: true,
    },
    frentes: [
      frente('rm', 'Roçada mecanizada', 'equipamento'),
      frente('cq', 'Capina química', 'equipe'),
    ],
    encarregados: [{ id: 'diego', nome: 'Diego', apelido: null }],
    equipes: [
      { id: 'e1', nome: 'ROÇADA MECANIZADA 01', encarregado_id: 'diego', frente_id: 'rm' },
      { id: 'e2', nome: 'CAPINA QUIMICA 01', encarregado_id: 'diego', frente_id: 'cq' },
    ],
    equipamentos: [
      {
        id: 't1',
        apelido: 'TP 01',
        prefixo: 'MVE.1',
        tipo: 'trator',
        modelo: null,
        equipe_id: 'e1',
      },
    ],
    locais: [],
  } as unknown as CatCatalogo
  const item = (equipe_id: string | null, frente_id: string | null = null) =>
    ({
      id: 'i1',
      numero: '1',
      tipo: 'TRO',
      equipe_id,
      frente_id,
      trecho_id: null,
      lado: null,
    }) as unknown as DemandaItemDto

  it('o tipo da equipe vira a frente, o encarregado vem dela e o único equipamento da equipe entra sozinho', () => {
    abrirSessaoDaDemanda({ id: 'o', codigo: 'C' }, item('e1'), catalogo)
    const s = useProducaoStore.getState()
    expect([s.frenteId, s.equipeId, s.encarregadoId, s.equipamentoId]).toEqual([
      'rm',
      'e1',
      'diego',
      't1',
    ])
    expect(s.demanda?.itemId).toBe('i1')
  })
  it('na equipe que lança por equipe, sem equipamento', () => {
    abrirSessaoDaDemanda({ id: 'o', codigo: 'C' }, item('e2'), catalogo)
    const s = useProducaoStore.getState()
    expect([s.frenteId, s.equipeId, s.equipamentoId]).toEqual(['cq', 'e2', null])
  })
  it('item sem equipe abre a sessão sem escolher nada', () => {
    abrirSessaoDaDemanda({ id: 'o', codigo: 'C' }, item(null), catalogo)
    const s = useProducaoStore.getState()
    expect([s.frenteId, s.equipeId]).toEqual([null, null])
  })
})
