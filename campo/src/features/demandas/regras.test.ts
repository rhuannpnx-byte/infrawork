import { describe, expect, it } from 'vitest'
import type { OutDemanda } from '@/core/db/entities'
import type { DemandaItemDto } from '@/types/demandas'
import {
  SEM_GRUPO,
  comoCompartilhar,
  gruposDosItens,
  itemNoAparelho,
  nomeDoArquivo,
  oQueFazer,
  ondeFica,
  ordenarPorPrazo,
  passaNoFiltro,
  prazoRelativo,
  resumoDasDemandas,
  rotuloDoItem,
  textoParaCompartilhar,
} from './regras'

/** O 1º item do exemplo real de `campo_demandas` (TRO 22712026). */
const item = (p: Partial<DemandaItemDto> = {}): DemandaItemDto => ({
  id: 'd3887e47',
  demanda_id: '86371300',
  tipo_id: 'tro',
  tipo: 'TRO',
  numero: '22712026',
  demanda_descricao: 'Vegetação e pavimento',
  origem: 'Fiscal',
  recebida_em: '2026-12-01T10:00:00.000Z',
  prazo_em: '2026-12-02T10:00:00.000Z',
  ordem: 1,
  grupo: 'Equipe Roçada',
  equipe_id: 'eq1',
  equipe_nome: 'Equipe Roçada',
  frente_id: null,
  frente_nome: null,
  trecho_id: 'br452',
  trecho_nome: 'BR-452',
  lado: 'LD',
  lado_rotulo: 'Leste',
  posicao_inicio_m: 16000,
  posicao_fim_m: 17000,
  local_texto: 'BR 452',
  lado_texto: 'LESTE',
  km_texto: '196 a 197',
  elemento: 'VEGETAÇÃO ALTA',
  acao: 'ROÇAR',
  detalhe: null,
  extras: null,
  situacao: 'aberto',
  atendido_em: null,
  atendido_por: null,
  atendido_por_nome: null,
  obs_atendimento: null,
  app_uuid: null,
  evidencias: [],
  correcoes: [],
  producoes: [],
  ...p,
})

const registro = (p: Partial<OutDemanda> = {}): OutDemanda => ({
  id: 'r1',
  obraId: 'o1',
  itemId: 'd3887e47',
  situacao: 'atendido',
  atendidoEm: '2026-12-01T14:32:00.000Z',
  obs: 'Roçado',
  producaoAppUuid: null,
  rotulo: 'TRO 22712026 · item 1',
  resumo: 'VEGETAÇÃO ALTA — ROÇAR',
  capturedAt: '2026-12-01T14:32:00.000Z',
  cadastradorNome: 'Apontador',
  syncStatus: 'PENDING',
  ...p,
})

const H = 3_600_000
const AGORA = new Date('2026-12-01T12:00:00.000Z').getTime()

describe('textos do item', () => {
  it('rótulo, o que fazer e onde fica, como o cliente escreveu', () => {
    expect(rotuloDoItem(item())).toBe('TRO 22712026 · item 1')
    expect(oQueFazer(item())).toBe('VEGETAÇÃO ALTA — ROÇAR')
    expect(oQueFazer(item({ acao: null, elemento: 'DEPRESSÃO' }))).toBe('DEPRESSÃO')
    expect(oQueFazer(item({ acao: null, elemento: null, detalhe: 'Tipo: PARE' }))).toBe('Tipo: PARE')
    expect(ondeFica(item())).toBe('BR-452 · km 196 a 197 · Leste')
    // sem lado ("NÃO CONSTA") nem local cadastrado: o texto que veio
    expect(
      ondeFica(item({ trecho_nome: null, lado_rotulo: null, lado_texto: 'NÃO CONSTA', km_texto: '182' })),
    ).toBe('BR 452 · km 182')
    // sem o km em texto: o km calculado pela posição
    expect(ondeFica(item({ km_texto: null }), 'km 196,000')).toBe('BR-452 · km 196,000 · Leste')
  })
})

describe('prazo em contagem regressiva (a régua do banco: vencendo = próximas 6 h)', () => {
  it('vence em…, vencido há…, sem prazo', () => {
    expect(prazoRelativo(new Date(AGORA + 3 * H + 20 * 60_000).toISOString(), AGORA)).toMatchObject({
      tom: 'vencendo',
      texto: 'vence em 3 h',
    })
    expect(prazoRelativo(new Date(AGORA - 2 * H - 5 * 60_000).toISOString(), AGORA)).toMatchObject({
      tom: 'vencido',
      texto: 'vencido há 2 h',
    })
    expect(prazoRelativo(new Date(AGORA + 6 * H).toISOString(), AGORA).tom).toBe('no_prazo')
    expect(prazoRelativo(new Date(AGORA + 6 * H - 1).toISOString(), AGORA).tom).toBe('vencendo')
    expect(prazoRelativo(new Date(AGORA + 45 * 60_000).toISOString(), AGORA).texto).toBe('vence em 45 min')
    expect(prazoRelativo(new Date(AGORA + 30_000).toISOString(), AGORA).texto).toBe('vence em menos de 1 min')
    expect(prazoRelativo(new Date(AGORA + 50 * H).toISOString(), AGORA).texto).toBe('vence em 2 dias')
    expect(prazoRelativo(new Date(AGORA - 20 * 24 * H).toISOString(), AGORA).texto).toBe('vencido há 20 dias')
    expect(prazoRelativo(null, AGORA)).toEqual({ tom: 'sem_prazo', texto: 'sem prazo', ms: null })
  })

  it('a lista: vencido em cima, pelo prazo; sem prazo no fim', () => {
    const lista = [
      { item: item({ id: 'a', ordem: 1, prazo_em: new Date(AGORA + 24 * H).toISOString() }) },
      { item: item({ id: 'b', ordem: 2, prazo_em: null }) },
      { item: item({ id: 'c', ordem: 3, prazo_em: new Date(AGORA - 3 * H).toISOString() }) },
      { item: item({ id: 'd', ordem: 4, prazo_em: new Date(AGORA + 3 * H).toISOString() }) },
    ]
    expect(ordenarPorPrazo(lista).map((x) => x.item.id)).toEqual(['c', 'd', 'a', 'b'])
  })

  it('resumo do cartão: pendentes, vencidos e vencendo (o atendido não conta)', () => {
    const x = (prazo: number, situacao: DemandaItemDto['situacao'] = 'aberto') => ({
      item: item({ prazo_em: new Date(AGORA + prazo).toISOString() }),
      situacao,
    })
    expect(
      resumoDasDemandas([x(-H), x(2 * H, 'em_atendimento'), x(30 * H), x(-H, 'atendido'), x(-H, 'cancelado')], AGORA),
    ).toEqual({ pendentes: 3, vencidos: 1, vencendo: 1 })
  })
})

describe('o item no aparelho: o servidor + o que o aparelho fez e ainda não chegou lá', () => {
  it('sem nada no aparelho, vale o servidor', () => {
    const r = itemNoAparelho(item(), [], [], 0)
    expect(r).toMatchObject({ situacao: 'aberto', doAparelho: false, aguardandoEnvio: 0, recusa: null })
  })

  it('atendido no aparelho, esperando a rede: aparece atendido, com a hora e a observação do aparelho', () => {
    const r = itemNoAparelho(item(), [registro({ situacao: 'em_atendimento', id: 'r0', capturedAt: '2026-12-01T14:00:00.000Z', atendidoEm: null }), registro()], [], 0)
    expect(r).toMatchObject({
      situacao: 'atendido',
      atendidoEm: '2026-12-01T14:32:00.000Z',
      obs: 'Roçado',
      doAparelho: true,
      aguardandoEnvio: 2,
    })
  })

  it('enviado e já na lista do servidor (o app_uuid do item é o do registro): vale o servidor, mesmo reaberto pelo escritório', () => {
    const enviado = registro({ syncStatus: 'SYNCED', lastSyncAttempt: 1_000 })
    expect(itemNoAparelho(item({ situacao: 'atendido', app_uuid: 'r1', atendido_em: 'X' }), [enviado], [], 500))
      .toMatchObject({ situacao: 'atendido', atendidoEm: 'X', doAparelho: false })
    // o escritório reabriu: o app_uuid continua o do registro, a situação é a do servidor
    expect(itemNoAparelho(item({ situacao: 'aberto', app_uuid: 'r1' }), [enviado], [], 500).situacao).toBe('aberto')
  })

  it('enviado, mas a lista guardada é de antes do envio: o aparelho ainda vale; lista pedida depois: vale o servidor', () => {
    const enviado = registro({ syncStatus: 'SYNCED', lastSyncAttempt: 1_000 })
    expect(itemNoAparelho(item(), [enviado], [], 900).situacao).toBe('atendido')
    expect(itemNoAparelho(item(), [enviado], [], 1_100).situacao).toBe('aberto')
  })

  it('cancelado pelo escritório fica cancelado, mesmo com o atendimento esperando a rede', () => {
    const r = itemNoAparelho(item({ situacao: 'cancelado', obs_atendimento: 'Fora do contrato' }), [registro()], [], 0)
    expect(r).toMatchObject({ situacao: 'cancelado', obs: 'Fora do contrato', aguardandoEnvio: 1 })
  })

  it('recusado: a recusa aparece até o operador gravar algo mais novo para o item', () => {
    const recusado = registro({ syncStatus: 'REJEITADA', failureReason: 'O item foi cancelado pelo escritório' })
    const r = itemNoAparelho(item(), [recusado], [], 0)
    expect(r.recusa?.failureReason).toBe('O item foi cancelado pelo escritório')
    expect(r.situacao).toBe('aberto')
    const depois = registro({ id: 'r2', capturedAt: '2026-12-01T15:00:00.000Z' })
    expect(itemNoAparelho(item(), [recusado, depois], [], 0).recusa).toBeNull()
  })

  it('foto da correção no aparelho num item aberto: em atendimento; fotos e lançamentos contam aparelho + servidor', () => {
    const r = itemNoAparelho(
      item({
        correcoes: [{ id: 's1', storage_key: 'k', app_uuid: 'f1', captured_at: null, enviado_por: null }],
        producoes: [{ id: 'p', app_uuid: 'prod-1', data: '2026-12-01', servico_nome: 'Roçada', quantidade: 1, unidade: 'ha' }],
      }),
      [registro({ situacao: 'em_atendimento', atendidoEm: null, producaoAppUuid: 'prod-2' })],
      [
        { id: 'f1', syncStatus: 'SYNCED', demandaItemId: 'd3887e47' },
        { id: 'f2', syncStatus: 'PENDING', demandaItemId: 'd3887e47' },
        { id: 'f3', syncStatus: 'PENDING', demandaItemId: 'outro' },
      ],
      0,
    )
    expect(r.situacao).toBe('em_atendimento')
    expect(r.fotosCorrecao).toEqual({ aparelho: 2, servidor: 1, total: 2, aguardandoEnvio: 1 })
    expect(r.producoesLigadas).toBe(2)
    expect(itemNoAparelho(item(), [], [{ id: 'f9', syncStatus: 'PENDING', demandaItemId: 'd3887e47' }], 0).situacao).toBe(
      'em_atendimento',
    )
  })
})

describe('filtros por grupo/equipe e por tipo', () => {
  const itens = [
    item({ id: 'a' }),
    item({ id: 'b', equipe_id: null, equipe_nome: null, grupo: 'Equipe Pavimento', tipo_id: 'rta' }),
    item({ id: 'c', equipe_id: null, equipe_nome: null, grupo: null }),
  ]
  it('as opções do grupo (com "Sem grupo" no fim) e o filtro', () => {
    expect(gruposDosItens(itens).map((g) => `${g.nome}:${g.n}`)).toEqual([
      'Equipe Pavimento:1',
      'Equipe Roçada:1',
      'Sem grupo:1',
    ])
    expect(itens.filter((i) => passaNoFiltro(i, { grupo: 'Equipe Roçada', tipo: null })).map((i) => i.id)).toEqual(['a'])
    expect(itens.filter((i) => passaNoFiltro(i, { grupo: SEM_GRUPO, tipo: null })).map((i) => i.id)).toEqual(['c'])
    expect(itens.filter((i) => passaNoFiltro(i, { grupo: null, tipo: 'rta' })).map((i) => i.id)).toEqual(['b'])
    expect(itens.filter((i) => passaNoFiltro(i, { grupo: null, tipo: null }))).toHaveLength(3)
  })
})

describe('compartilhar', () => {
  it('o texto: tipo e número, item, rodovia, km e lado, o que foi feito e quando', () => {
    const quando = new Date(2026, 11, 1, 14, 32).toISOString()
    expect(textoParaCompartilhar(item(), quando)).toBe(
      'TRO 22712026 · item 1 · BR-452 km 196 a 197 Leste · VEGETAÇÃO ALTA — ROÇAR · atendido em 01/12/2026 14:32',
    )
    // sem local, lado nem ação: só o que existe
    expect(
      textoParaCompartilhar(
        item({ ordem: 2, trecho_nome: null, local_texto: null, lado_rotulo: null, lado_texto: 'NÃO CONSTA', acao: null, elemento: 'DEPRESSÃO', km_texto: '182' }),
        quando,
      ),
    ).toBe('TRO 22712026 · item 2 · km 182 · DEPRESSÃO · atendido em 01/12/2026 14:32')
  })

  it('com arquivo quando o aparelho aceita; senão só o texto; sem Web Share, nada', () => {
    const foto = [new File([new Uint8Array([1])], 'a.jpg', { type: 'image/jpeg' })]
    const share = async () => undefined
    expect(comoCompartilhar({ share, canShare: () => true }, foto)).toBe('arquivos')
    expect(comoCompartilhar({ share, canShare: () => false }, foto)).toBe('texto')
    expect(comoCompartilhar({ share } as unknown as Navigator, foto)).toBe('texto')
    expect(comoCompartilhar({ share, canShare: () => true }, [])).toBe('texto')
    expect(comoCompartilhar({} as Navigator, foto)).toBe('nenhum')
    expect(comoCompartilhar(undefined, foto)).toBe('nenhum')
  })

  it('o nome do arquivo da foto', () => {
    expect(nomeDoArquivo(item(), 0, 1)).toBe('TRO-22712026-item-1.jpg')
    expect(nomeDoArquivo(item({ numero: '2271/2026' }), 1, 2)).toBe('TRO-2271-2026-item-1-2.jpg')
  })
})
