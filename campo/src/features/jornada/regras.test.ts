import { describe, expect, it } from 'vitest'
import type { CatJornada, OutJornada } from '@/core/db/entities'
import type { EquipeJornadaDto, LinhaPadraoDto } from '@/types/jornada'
import {
  efetivoInicial,
  efetivoVazio,
  faltas,
  jornadasDoDia,
  modoDaJornada,
  quantidadeValida,
  resumoDasEquipes,
  resumoDoEfetivo,
  textoDaJornada,
  totais,
} from './regras'

const padrao: LinhaPadraoDto[] = [
  { categoria: 'mao_de_obra', descricao: 'Encarregado', quantidade: 1, vinculo: 'propria' },
  { categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 8, vinculo: 'propria' },
  { categoria: 'equipamento', descricao: 'Trator roçadeira', quantidade: 1, vinculo: 'terceiros' },
]

const equipe = (id: string, extra: Partial<EquipeJornadaDto> = {}): EquipeJornadaDto => ({
  equipe_id: id,
  nome: `Roçada ${id}`,
  tipo: 'Roçada',
  encarregado: 'José',
  padrao,
  jornada: null,
  ...extra,
})

const naFila = (extra: Partial<OutJornada>): OutJornada => ({
  id: 'j-local',
  obraId: 'o',
  equipeId: '02',
  equipeNome: 'Roçada 02',
  encarregadoNome: 'José',
  data: '2026-12-15',
  abertaEm: '2026-12-15T10:12:00.000Z',
  efetivo: efetivoInicial(padrao),
  fotoId: 'f1',
  lat: null,
  lng: null,
  trechoId: null,
  posicaoM: null,
  localTexto: 'BR-452 km 196,4',
  capturedAt: '2026-12-15T10:12:00.000Z',
  cadastradorNome: 'José',
  syncStatus: 'PENDING',
  ...extra,
})

describe('efetivo da jornada', () => {
  it('abre com o padrão todo presente, ou com o que já foi lançado hoje', () => {
    const e = efetivoInicial(padrao)
    expect(e.map((l) => [l.descricao, l.quantidade, l.padrao])).toEqual([
      ['Encarregado', 1, 1],
      ['Roçador', 8, 8],
      ['Trator roçadeira', 1, 1],
    ])
    const lancado = [{ ...e[1], quantidade: 6 }]
    expect(efetivoInicial(padrao, lancado)).toEqual(lancado)
    expect(efetivoInicial(padrao, lancado)).not.toBe(lancado)
  })

  it('equipe que começa em zero: nada sugerido, o padrão segue junto para o escritório ver as faltas', () => {
    const e = efetivoInicial(padrao, null, 'zero')
    expect(e.map((l) => [l.descricao, l.quantidade, l.padrao])).toEqual([
      ['Encarregado', 0, 1],
      ['Roçador', 0, 8],
      ['Trator roçadeira', 0, 1],
    ])
    expect(efetivoVazio(e)).toBe(true)
    expect(efetivoVazio(e.map((l, i) => (i === 1 ? { ...l, quantidade: 5 } : l)))).toBe(false)
    // corrigindo no mesmo dia, volta o que foi lançado (não o zero)
    const lancado = [{ ...e[1]!, quantidade: 6 }]
    expect(efetivoInicial(padrao, lancado, 'zero')).toEqual(lancado)
  })

  it('equipe de composição fixa: sempre o cadastro, mesmo com algo lançado antes', () => {
    const lancado = [
      { categoria: 'mao_de_obra' as const, descricao: 'Roçador', quantidade: 2, padrao: 8 },
    ]
    expect(
      efetivoInicial(padrao, lancado, 'automatica').map((l) => [l.descricao, l.quantidade]),
    ).toEqual([
      ['Encarregado', 1],
      ['Roçador', 8],
      ['Trator roçadeira', 1],
    ])
  })

  it('o modo da equipe: resposta antiga do servidor (sem o campo) vale o padrão', () => {
    expect(modoDaJornada({})).toBe('padrao')
    expect(modoDaJornada(null)).toBe('padrao')
    expect(modoDaJornada({ modo: 'zero' })).toBe('zero')
    expect(modoDaJornada({ modo: 'automatica' })).toBe('automatica')
    expect(modoDaJornada({ modo: 'outro' as never })).toBe('padrao')
  })

  it('conta pessoas e equipamentos e aponta quem faltou', () => {
    const e = efetivoInicial(padrao).map((l) => (l.descricao === 'Roçador' ? { ...l, quantidade: 6 } : l))
    expect(totais(e)).toEqual({ pessoas: 7, pessoasPadrao: 9, equipamentos: 1, equipamentosPadrao: 1 })
    expect(faltas(e).map((l) => l.descricao)).toEqual(['Roçador'])
    expect(resumoDoEfetivo(e)).toBe('7 pessoas · 1 equipamento')
  })

  it('aceita só número inteiro de 0 a 999', () => {
    expect([0, 1, 999].every(quantidadeValida)).toBe(true)
    expect([-1, 1.5, 1000, Number.NaN].some(quantidadeValida)).toBe(false)
  })
})

describe('texto do compartilhar', () => {
  it('leva a data, a equipe, o local e o efetivo do dia, sem o padrão e sem as linhas em zero', () => {
    const e = [
      ...efetivoInicial(padrao).map((l) => (l.descricao === 'Roçador' ? { ...l, quantidade: 6 } : l)),
      { categoria: 'mao_de_obra' as const, descricao: 'Operador de retroescavadeira', quantidade: 0, padrao: 0, vinculo: 'propria' as const },
      { categoria: 'equipamento' as const, descricao: 'Retroescavadeira', quantidade: 0, padrao: 0, vinculo: 'propria' as const },
    ]
    expect(
      textoDaJornada({
        data: '2026-12-15',
        hora: '07:12',
        equipe: 'Roçada 02',
        encarregado: 'José',
        local: 'BR-452 km 196,4',
        efetivo: e,
      }),
    ).toBe(
      [
        'Abertura de jornada · 15/12/2026 07:12',
        'Equipe Roçada 02 · Encarregado José',
        'Local: BR-452 km 196,4',
        'Efetivo: 7 pessoas',
        '• Encarregado: 1',
        '• Roçador: 6',
        'Equipamentos: Trator roçadeira: 1',
      ].join('\n'),
    )
  })

  it('sem local e sem encarregado, essas partes saem', () => {
    const t = textoDaJornada({
      data: '2026-12-15',
      hora: '07:12',
      equipe: 'Roçada 02',
      encarregado: null,
      local: null,
      efetivo: efetivoInicial(padrao.slice(0, 1)),
    })
    expect(t).toBe(['Abertura de jornada · 15/12/2026 07:12', 'Equipe Roçada 02', 'Efetivo: 1 pessoa', '• Encarregado: 1'].join('\n'))
  })
})

describe('jornada de cada equipe hoje', () => {
  const hoje = '2026-12-15'
  const cat = (equipes: EquipeJornadaDto[], diaDoServidor = hoje): Pick<CatJornada, 'ligado' | 'hoje' | 'equipes'> => ({
    ligado: true,
    hoje: diaDoServidor,
    equipes,
  })
  const doServidor = {
    id: 'j-srv',
    obra_id: 'o',
    equipe_id: '01',
    data: hoje,
    aberta_em: '2026-12-15T10:00:00Z',
    hora: '07:00',
    aberta_por: 'José',
    efetivo: efetivoInicial(padrao),
    foto_app_uuid: 'f-srv',
    lat: null,
    lng: null,
    trecho_id: null,
    posicao_m: null,
    local_texto: 'km 10',
    corrigida_em: null,
  }

  it('sem a capacidade (ou sem a lista) não há nada a abrir', () => {
    expect(jornadasDoDia(undefined, [], hoje)).toEqual([])
    expect(jornadasDoDia({ ligado: false, hoje, equipes: [equipe('01')] }, [], hoje)).toEqual([])
  })

  it('junta o servidor e a fila do aparelho; a fila vale sobre o servidor', () => {
    const l = jornadasDoDia(
      cat([equipe('01', { jornada: doServidor }), equipe('02'), equipe('03')]),
      [naFila({}), naFila({ id: 'x', equipeId: '03', syncStatus: 'REJEITADA', failureReason: 'Data futura' })],
      hoje,
    )
    expect(l.map((j) => [j.equipe.equipe_id, j.situacao, j.id])).toEqual([
      ['01', 'aberta', 'j-srv'],
      ['02', 'na_fila', 'j-local'],
      ['03', 'recusada', 'x'],
    ])
    expect(l[2].recusa).toBe('Data futura')
    expect(resumoDasEquipes(l)).toBe('2 de 3 equipes abertas')
  })

  it('a jornada guardada de outro dia não conta: a equipe volta a ter de abrir', () => {
    const l = jornadasDoDia(cat([equipe('01', { jornada: { ...doServidor, data: '2026-12-14' } })], '2026-12-14'), [], hoje)
    expect(l[0].situacao).toBe('pendente')
    const ontemNaFila = jornadasDoDia(cat([equipe('02')]), [naFila({ data: '2026-12-14' })], hoje)
    expect(ontemNaFila[0].situacao).toBe('pendente')
  })

  it('a enviada vale até a leitura do servidor pedida depois do envio; daí vale o servidor (edição ou exclusão do escritório)', () => {
    const enviada = naFila({ id: 'j-srv', equipeId: '01', syncStatus: 'SYNCED', lastSyncAttempt: 1_000 })
    const editadaNoEscritorio = { ...doServidor, hora: '06:30', efetivo: [{ ...doServidor.efetivo[0], quantidade: 3 }] }
    // a leitura é de antes do envio: vale o que o aparelho mandou
    const antes = jornadasDoDia({ ...cat([equipe('01', { jornada: editadaNoEscritorio })]), fetchedAt: 900 }, [enviada], hoje)
    expect(antes[0].hora).toBe('07:12')
    // pedida depois: vale o servidor, com a edição do escritório
    const depois = jornadasDoDia({ ...cat([equipe('01', { jornada: editadaNoEscritorio })]), fetchedAt: 1_100 }, [enviada], hoje)
    expect([depois[0].situacao, depois[0].hora, depois[0].efetivo?.[0].quantidade]).toEqual(['aberta', '06:30', 3])
    // o escritório excluiu: a equipe volta a ter de abrir
    const excluida = jornadasDoDia({ ...cat([equipe('01')]), fetchedAt: 1_100 }, [enviada], hoje)
    expect(excluida[0].situacao).toBe('pendente')
    // a reabertura na fila (mais nova) vale sobre a enviada antiga
    const reaberta = jornadasDoDia(
      { ...cat([equipe('01')]), fetchedAt: 1_100 },
      [enviada, naFila({ id: 'j-nova', equipeId: '01', capturedAt: '2026-12-15T13:00:00.000Z' })],
      hoje,
    )
    expect([reaberta[0].situacao, reaberta[0].id]).toEqual(['na_fila', 'j-nova'])
  })

  it('a correção na fila sem selfie nova mantém a do servidor', () => {
    const l = jornadasDoDia(
      cat([equipe('01', { jornada: doServidor })]),
      [naFila({ id: 'j-srv', equipeId: '01', fotoId: null, localTexto: null })],
      hoje,
    )
    expect(l[0].fotoId).toBe('f-srv')
    expect(l[0].localTexto).toBe('km 10')
  })
})
