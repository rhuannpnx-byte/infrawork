import { describe, expect, it } from 'vitest'
import type { CatCatalogo, PacoteEstado } from '@/core/db/entities'
import type { ModuloPacote } from './pacotes'
import { prontidaoDaObra, situacaoDoEstado } from './prontidao'

const catalogo = (obra: Partial<CatCatalogo['obra']> = {}, fetchedAt = 1_000): CatCatalogo =>
  ({
    obraId: 'obra-1',
    fetchedAt,
    versao: 'v',
    obra: {
      id: 'obra-1',
      codigo: '6.508',
      nome: 'Obra',
      empresa_id: 'e',
      producao_externa: 'siga',
      carreteiro_externo: 'ligada',
      parte_diaria_externa: 'simulacao',
      ...obra,
    },
  }) as unknown as CatCatalogo

const estado = (modulo: ModuloPacote, p: Partial<PacoteEstado> = {}): PacoteEstado => ({
  obraId: 'obra-1',
  modulo,
  usuarioId: 'u1',
  baixadoEm: 2_000,
  dataRef: '2026-11-30',
  bytes: 10,
  modo: 'ligada',
  itens: null,
  tentativaEm: 2_000,
  falhas: 0,
  erro: null,
  ...p,
})

const ninguem = () => false

describe('a obra funciona sem sinal?', () => {
  it('obra do SIGA: só com o catálogo e os pacotes dos dois módulos guardados; os dados são da parte mais antiga', () => {
    const r = prontidaoDaObra({
      catalogo: catalogo({}, 5_000),
      estados: [estado('carreteiro', { baixadoEm: 3_000 }), estado('parte_diaria', { baixadoEm: 9_000 })],
      baixandoCatalogo: false,
      baixando: ninguem,
    })
    expect(r.situacao).toBe('pronto')
    expect(r.pecas.map((p) => p.chave)).toEqual(['catalogo', 'carreteiro', 'parte_diaria'])
    expect(r.desde).toBe(3_000)
    expect(r.atualizando).toBe(false)
  })

  it('falta um pacote: não está pronto, e diz o que falta', () => {
    const r = prontidaoDaObra({
      catalogo: catalogo(),
      estados: [estado('carreteiro')],
      baixandoCatalogo: false,
      baixando: ninguem,
    })
    expect(r.situacao).toBe('faltando')
    expect(r.pecas.filter((p) => p.guardadoEm == null).map((p) => p.nome)).toEqual([
      'as listas da Parte Diária',
    ])
  })

  it('o que falta está sendo baixado: baixando', () => {
    const r = prontidaoDaObra({
      catalogo: catalogo(),
      estados: [],
      baixandoCatalogo: false,
      baixando: (m) => m === 'carreteiro',
    })
    expect(r.situacao).toBe('baixando')
    expect(r.pecas.filter((p) => p.guardadoEm == null)).toHaveLength(2)
  })

  it('tudo guardado e um pacote sendo renovado: continua pronto, e avisa que está atualizando', () => {
    const r = prontidaoDaObra({
      catalogo: catalogo(),
      estados: [estado('carreteiro'), estado('parte_diaria')],
      baixandoCatalogo: false,
      baixando: (m) => m === 'parte_diaria',
    })
    expect([r.situacao, r.atualizando]).toEqual(['pronto', true])
  })

  it('pacote que falhou mas tem um antigo guardado continua valendo; sem nenhum, falta', () => {
    const comAntigo = prontidaoDaObra({
      catalogo: catalogo(),
      estados: [
        estado('carreteiro', { erro: { tipo: 'rede', mensagem: 'x' }, falhas: 3 }),
        estado('parte_diaria'),
      ],
      baixandoCatalogo: false,
      baixando: ninguem,
    })
    expect(comAntigo.situacao).toBe('pronto')
    const recusado = prontidaoDaObra({
      catalogo: catalogo(),
      estados: [
        estado('carreteiro', {
          baixadoEm: null,
          erro: { tipo: 'recusa', mensagem: 'O seu usuário precisa estar ligado ao usuário do SIGA.' },
        }),
        estado('parte_diaria'),
      ],
      baixandoCatalogo: false,
      baixando: ninguem,
    })
    expect(recusado.situacao).toBe('faltando')
    expect(recusado.pecas.find((p) => p.chave === 'carreteiro')?.motivo).toBe(
      'Carreteiro: O seu usuário precisa estar ligado ao usuário do SIGA.',
    )
  })

  it('módulo desligado e obra que não é do SIGA não pedem pacote: basta o catálogo', () => {
    const semCarreteiro = prontidaoDaObra({
      catalogo: catalogo({ carreteiro_externo: 'desligada' }),
      estados: [estado('parte_diaria')],
      baixandoCatalogo: false,
      baixando: ninguem,
    })
    expect(semCarreteiro.pecas.map((p) => p.chave)).toEqual(['catalogo', 'parte_diaria'])
    expect(semCarreteiro.situacao).toBe('pronto')
    const semSiga = prontidaoDaObra({
      catalogo: catalogo({ producao_externa: null }),
      estados: [],
      baixandoCatalogo: false,
      baixando: ninguem,
    })
    expect(semSiga.pecas.map((p) => p.chave)).toEqual(['catalogo'])
    expect(semSiga.situacao).toBe('pronto')
  })

  it('sem o catálogo da obra: falta (ou baixando, se ele está a caminho), e os módulos ainda não se sabem', () => {
    const p = { estados: [estado('carreteiro')], baixando: ninguem }
    expect(prontidaoDaObra({ ...p, catalogo: null, baixandoCatalogo: false })).toMatchObject({
      situacao: 'faltando',
      desde: null,
      pecas: [{ chave: 'catalogo', nome: 'os dados da obra', guardadoEm: null }],
    })
    expect(prontidaoDaObra({ ...p, catalogo: null, baixandoCatalogo: true }).situacao).toBe('baixando')
  })

  it('pacote de outra obra não conta para esta', () => {
    const r = prontidaoDaObra({
      catalogo: catalogo(),
      estados: [
        { ...estado('carreteiro'), obraId: 'obra-2' },
        { ...estado('parte_diaria'), obraId: 'obra-2' },
      ],
      baixandoCatalogo: false,
      baixando: ninguem,
    })
    expect(r.situacao).toBe('faltando')
  })
})

describe('situação das listas de um módulo', () => {
  it('guardado hoje, guardado em outro dia, nunca baixado e ainda lendo', () => {
    expect(situacaoDoEstado(estado('carreteiro'), false, '2026-11-30')).toMatchObject({
      lendo: false,
      tem: true,
      deHoje: true,
      guardadoEm: 2_000,
      recusa: null,
      semRede: false,
    })
    expect(situacaoDoEstado(estado('carreteiro'), false, '2026-12-01')).toMatchObject({
      tem: true,
      deHoje: false,
      dataRef: '2026-11-30',
    })
    expect(situacaoDoEstado(null, true, '2026-11-30')).toMatchObject({
      lendo: false,
      tem: false,
      baixando: true,
      deHoje: false,
    })
    expect(situacaoDoEstado(undefined, false, '2026-11-30').lendo).toBe(true)
  })

  it('a última tentativa: recusa do servidor ou falta de rede', () => {
    const recusa = estado('parte_diaria', { erro: { tipo: 'recusa', mensagem: 'Sem permissão.' } })
    expect(situacaoDoEstado(recusa, false, '2026-11-30')).toMatchObject({
      recusa: 'Sem permissão.',
      semRede: false,
    })
    const rede = estado('parte_diaria', { erro: { tipo: 'rede', mensagem: 'Sem conexão' } })
    expect(situacaoDoEstado(rede, false, '2026-11-30')).toMatchObject({ recusa: null, semRede: true })
  })
})

describe('obra de conserva: o eixo de cada local entra no "funciona sem sinal"', () => {
  const conserva = (fetchedAt = 1_000) =>
    ({
      ...catalogo({ producao_externa: null, modalidade: 'conserva' }, fetchedAt),
      locais: [
        { id: 'br060', tipo: 'eixo', eixo_versao: 'v1' },
        { id: 'br452', tipo: 'eixo', eixo_versao: 'v2' },
        { id: 'patio', tipo: 'area', eixo_versao: null },
        { id: 'sem-tracado', tipo: 'eixo', eixo_versao: null },
      ],
    }) as unknown as CatCatalogo
  const eixo = (trechoId: string, fetchedAt: number, obraId = 'obra-1') => ({ obraId, trechoId, fetchedAt })
  // a lista de demandas e a programação da obra guardadas (vazias: a conserva sem nada também precisa delas)
  const demandas = { fetchedAt: 6_000, tipos: [], itens: [] }
  const programacao = { fetchedAt: 6_500, semanas: [] }

  it('com os eixos dos dois locais com traçado guardados: pronto, com a data do mais antigo', () => {
    const r = prontidaoDaObra({
      catalogo: conserva(5_000),
      estados: [],
      baixandoCatalogo: false,
      baixando: ninguem,
      eixos: [eixo('br060', 3_000), eixo('br452', 4_000)],
      demandas,
      programacao,
    })
    expect(r.situacao).toBe('pronto')
    expect(r.pecas.map((p) => p.chave)).toEqual(['catalogo', 'eixos', 'demandas', 'programacao'])
    expect(r.desde).toBe(3_000)
  })

  it('falta o eixo de um local (ou é de outra obra): não está pronto, e diz o que falta', () => {
    for (const eixos of [[eixo('br060', 3_000)], [eixo('br060', 3_000), eixo('br452', 4_000, 'obra-2')]]) {
      const r = prontidaoDaObra({ catalogo: conserva(), estados: [], baixandoCatalogo: false, baixando: ninguem, eixos, demandas, programacao })
      expect(r.situacao).toBe('faltando')
      expect(r.pecas.filter((p) => p.guardadoEm == null).map((p) => p.nome)).toEqual(['os eixos das rodovias'])
    }
    const baixando = prontidaoDaObra({ catalogo: conserva(), estados: [], baixandoCatalogo: true, baixando: ninguem, eixos: [] })
    expect(baixando.situacao).toBe('baixando')
  })

  it('obra comum sem frentes nem serviço que pede o GPS: os eixos não contam', () => {
    const comum = { ...conserva(), obra: { ...conserva().obra, modalidade: 'obra' }, frentes: [] } as unknown as CatCatalogo
    const r = prontidaoDaObra({ catalogo: comum, estados: [], baixandoCatalogo: false, baixando: ninguem, eixos: [] })
    expect(r.pecas.map((p) => p.chave)).toEqual(['catalogo'])
    expect(r.situacao).toBe('pronto')
  })
})

describe('demandas do cliente no "funciona sem sinal"', () => {
  const conserva = { ...catalogo({ producao_externa: null, modalidade: 'conserva' }, 5_000), locais: [] } as unknown as CatCatalogo
  const comum = { ...catalogo({ producao_externa: null, modalidade: 'obra' }, 5_000), locais: [] } as unknown as CatCatalogo
  const base = { estados: [], baixandoCatalogo: false, baixando: ninguem, eixos: [], programacao: { fetchedAt: 6_000, semanas: [] } }
  const item = { id: 'i1' } as unknown as CatCatalogo['servicos'][number]

  it('obra de conserva: a lista de demandas é uma peça (mesmo vazia); sem ela, falta "a lista de demandas"', () => {
    const sem = prontidaoDaObra({ ...base, catalogo: conserva, demandas: null })
    expect(sem.situacao).toBe('faltando')
    expect(sem.pecas.filter((p) => p.guardadoEm == null).map((p) => p.nome)).toEqual(['a lista de demandas'])
    const com = prontidaoDaObra({ ...base, catalogo: conserva, demandas: { fetchedAt: 7_000, tipos: [], itens: [] } })
    expect(com.situacao).toBe('pronto')
    expect(com.desde).toBe(5_000)
  })

  it('obra comum: só conta quando tem tipos ou itens de demanda; servidor sem as demandas não cobra nada', () => {
    const vazia = prontidaoDaObra({ ...base, catalogo: comum, demandas: { fetchedAt: 7_000, tipos: [], itens: [] } })
    expect(vazia.pecas.map((p) => p.chave)).toEqual(['catalogo'])
    const comItens = prontidaoDaObra({
      ...base,
      catalogo: comum,
      demandas: { fetchedAt: 7_000, tipos: [], itens: [item as never] },
    })
    expect(comItens.pecas.map((p) => p.chave)).toEqual(['catalogo', 'demandas'])
    const semSuporte = prontidaoDaObra({
      ...base,
      catalogo: conserva,
      demandas: { fetchedAt: 7_000, tipos: [], itens: [], semSuporte: true },
    })
    // a conserva continua pedindo a programação (a base do teste a tem guardada)
    expect(semSuporte.pecas.map((p) => p.chave)).toEqual(['catalogo', 'programacao'])
    expect(semSuporte.situacao).toBe('pronto')
  })
})


describe('programação semanal no "funciona sem sinal"', () => {
  const conserva = { ...catalogo({ producao_externa: null, modalidade: 'conserva' }, 5_000), locais: [] } as unknown as CatCatalogo
  const comum = { ...catalogo({ producao_externa: null, modalidade: 'obra' }, 5_000), locais: [] } as unknown as CatCatalogo
  const base = { estados: [], baixandoCatalogo: false, baixando: ninguem, eixos: [], demandas: { fetchedAt: 6_000, tipos: [], itens: [] } }
  const semana = (itens: number) =>
    ({ id: 's', inicio: '2026-11-30', fim: '2026-12-06', itens: Array.from({ length: itens }, (_, i) => ({ id: `i${i}` })) }) as never

  it('obra de conserva: a programação é uma peça (mesmo sem itens); sem ela, falta "a programação da semana"', () => {
    const sem = prontidaoDaObra({ ...base, catalogo: conserva, programacao: null })
    expect(sem.situacao).toBe('faltando')
    expect(sem.pecas.filter((p) => p.guardadoEm == null).map((p) => p.nome)).toEqual(['a programação da semana'])
    const com = prontidaoDaObra({ ...base, catalogo: conserva, programacao: { fetchedAt: 4_000, semanas: [] } })
    expect(com.situacao).toBe('pronto')
    expect(com.pecas.map((p) => p.chave)).toEqual(['catalogo', 'demandas', 'programacao'])
    // os dados são da peça mais antiga
    expect(com.desde).toBe(4_000)
  })

  it('obra comum: só conta com itens programados; servidor sem a programação não cobra nada', () => {
    const vazia = prontidaoDaObra({ ...base, catalogo: comum, programacao: { fetchedAt: 7_000, semanas: [semana(0)] } })
    expect(vazia.pecas.map((p) => p.chave)).toEqual(['catalogo'])
    const comItens = prontidaoDaObra({ ...base, catalogo: comum, programacao: { fetchedAt: 7_000, semanas: [semana(2)] } })
    expect(comItens.pecas.map((p) => p.chave)).toEqual(['catalogo', 'programacao'])
    const semSuporte = prontidaoDaObra({
      ...base,
      catalogo: conserva,
      programacao: { fetchedAt: 7_000, semanas: [], semSuporte: true },
    })
    expect(semSuporte.pecas.map((p) => p.chave)).toEqual(['catalogo', 'demandas'])
    expect(semSuporte.situacao).toBe('pronto')
  })
})
