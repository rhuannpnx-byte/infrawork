/** O documento do atendimento: o modelo do item, a entrada do mapa e o HTML (marca, situação, fotos, lançamentos). */
import { describe, expect, it } from 'vitest'
import type { DemandaItemVista } from '@/types/demandas'
import type { ObraTrecho } from '@/types/gerencial'
import { mapaDoItem } from './mapa-do-item'
import {
  itemDoAtendimento,
  lancamentoDoAtendimento,
  montarHtmlAtendimento,
  ondeDoItem,
  tituloDoAtendimento,
  type DocumentoAtendimento
} from './pdf-atendimento'

const item = (x: Partial<DemandaItemVista> = {}): DemandaItemVista => ({
  id: 'i-1',
  demanda_id: 'd-1',
  obra_id: 'o-1',
  ordem: 2,
  grupo: null,
  equipe_id: 'e-1',
  frente_id: null,
  trecho_id: 'l-1',
  lado: 'LE',
  lados: ['LE'],
  item_orcamentario_id: 's-1',
  posicao_inicio_m: 1000,
  posicao_fim_m: 1500,
  local_texto: null,
  lado_texto: null,
  km_texto: null,
  elemento: 'Árvore caída',
  acao: 'Remover',
  detalhe: 'Bloqueando o acostamento',
  extras: null,
  prazo_em: null,
  situacao: 'atendido',
  atendido_em: '2026-12-14T13:32:00Z',
  atendido_por: 'u-1',
  obs_atendimento: null,
  app_uuid: null,
  created_at: '2026-12-13T11:00:00Z',
  updated_at: '2026-12-14T13:32:00Z',
  tipo_id: 't-1',
  tipo_nome: 'TRO',
  numero: '25322026',
  demanda_descricao: 'Pedido do fiscal',
  origem: 'Fiscal',
  recebida_em: '2026-12-13T11:00:00Z',
  importacao_id: null,
  equipe_nome: 'Roçada manual 01',
  frente_nome: null,
  trecho_nome: 'Rodovia A',
  trecho_tipo: 'eixo',
  lado_rotulo: 'Norte',
  servico_nome: 'Remoção de árvore',
  servico_unidade: 'un',
  prazo_efetivo: '2026-12-15T20:00:00Z',
  prazo_origem: 'tipo',
  vencido: false,
  vencendo: false,
  atendido_fora_do_prazo: false,
  atendido_por_nome: 'Ana Souza',
  fotos_evidencia: 1,
  fotos_correcao: 2,
  producoes: 1,
  ...x
})

const LOCAIS = [
  {
    id: 'l-1',
    unidade_espaco_padrao: 'km' as const,
    marcador_valor_inicial: 0,
    geometry_sentido: 'natural' as const
  }
]

const extra = {
  locais: LOCAIS,
  mapa: null,
  evidencias: [],
  correcoes: [],
  lancamentos: []
}

const MARCA = {
  nome: 'Construtora Exemplo',
  logo: 'data:image/png;base64,AAAA',
  icone: null,
  acento: 'oklch(45% 0.15 30)',
  acentoHex: '#a0442c'
}

const doc = (itens: ReturnType<typeof itemDoAtendimento>[]): DocumentoAtendimento => ({
  marca: MARCA,
  obra: { codigo: '1.234', nome: 'Obra de teste' },
  demanda: {
    tipo: 'TRO',
    numero: '25322026',
    descricao: 'Pedido do fiscal',
    origem: 'Fiscal',
    recebida: '13/12/2026 08:00'
  },
  itens,
  emitidoEm: Date.parse('2026-12-14T15:00:00Z')
})

describe('documento do atendimento', () => {
  it('o item: situação, no prazo, onde pelo km do local, equipe, serviço e quem atendeu', () => {
    const i = itemDoAtendimento(item(), extra)
    expect(i).toMatchObject({
      titulo: 'TRO 25322026 · item 2',
      situacao: 'atendido',
      noPrazo: true,
      oQue: 'Árvore caída — Remover',
      onde: 'Rodovia A · km 1 a 1,5 · Norte',
      equipe: 'Roçada manual 01',
      servico: 'Remoção de árvore (un)',
      quando: { rotulo: 'Atendido em', valor: '14/12/2026 10:32' },
      por: { rotulo: 'Por', valor: 'Ana Souza' },
      prazo: '15/12/2026 17:00 · Prazo padrão do tipo'
    })
    expect(itemDoAtendimento(item({ atendido_fora_do_prazo: true }), extra).noPrazo).toBe(false)
    expect(itemDoAtendimento(item({ situacao: 'aberto', atendido_em: null }), extra)).toMatchObject(
      {
        noPrazo: null,
        quando: null
      }
    )
    expect(
      itemDoAtendimento(item({ situacao: 'em_atendimento', atendido_em: null }), extra).por
    ).toEqual({ rotulo: 'Pego por', valor: 'Ana Souza' })
  })

  it('sem local: o texto do pedido e o motivo de não ter mapa', () => {
    const sem = item({ trecho_id: null, trecho_nome: null, local_texto: 'BR 060', km_texto: '82' })
    expect(ondeDoItem(sem, LOCAIS)).toBe('BR 060 · km 82 · Norte')
    expect(itemDoAtendimento(sem, extra).semMapa).toBe('Item sem local: sem mapa.')
  })

  it('lançamento: data, quantidade com a unidade e o km pela numeração do local', () => {
    expect(
      lancamentoDoAtendimento(
        {
          data: '2026-12-14',
          servico_display_nome: 'Remoção de árvore',
          qtd: 2,
          unidade: 'un',
          equipe_display_nome: 'Roçada manual 01',
          trecho_id: 'l-1',
          trecho_nome: 'Rodovia A',
          posicao_inicio_m: 1200,
          posicao_fim_m: null,
          lado_rotulo: 'Norte',
          criado_por_nome: 'Ana Souza'
        },
        LOCAIS
      )
    ).toEqual({
      data: '14/12/2026',
      servico: 'Remoção de árvore',
      quantidade: '2,00 un',
      onde: 'Rodovia A · km 1,2 · Norte',
      equipe: 'Roçada manual 01',
      por: 'Ana Souza'
    })
  })

  it('HTML de um item: a marca da empresa, a cor de destaque, a situação, fotos e lançamentos', () => {
    const i = itemDoAtendimento(item(), {
      ...extra,
      mapa: {
        src: 'data:image/jpeg;base64,MAPA',
        legenda: 'Rodovia A · km 1 a 1,5 · Norte',
        comSatelite: true
      },
      evidencias: [{ src: 'data:image/jpeg;base64,EV', quando: '13/12/2026 07:50', obs: null }],
      correcoes: [
        { src: 'data:image/jpeg;base64,C1', quando: '14/12/2026 10:20', obs: null },
        { src: null, quando: '14/12/2026 10:25', obs: 'depois' }
      ],
      lancamentos: [
        {
          data: '14/12/2026',
          servico: 'Remoção de árvore',
          quantidade: '1,00 un',
          onde: null,
          equipe: 'Roçada manual 01',
          por: null
        }
      ]
    })
    const d = doc([i])
    expect(tituloDoAtendimento(d)).toBe('Atendimento TRO 25322026 item 2')
    const html = montarHtmlAtendimento(d)
    expect(html).toContain('<title>Atendimento TRO 25322026 item 2</title>')
    expect(html).toContain('alt="Construtora Exemplo"')
    expect(html).toContain('border-bottom: 2px solid oklch(45% 0.15 30)')
    expect(html).toContain('class="faixa s-atendido"')
    expect(html).toContain('No prazo')
    expect(html).toContain('por <b>Ana Souza</b>')
    expect(html).toContain('data:image/jpeg;base64,MAPA')
    expect(html).toContain('imagem de satélite: Esri')
    expect(html).toContain('2 fotos')
    expect(html).toContain('Foto indisponível')
    expect(html).toContain('<td class="num">1,00 un</td>')
    // um item só: sem a folha de resumo
    expect(html).not.toContain('um por folha a seguir')
    expect(html).not.toContain('class="quebra"')
  })

  it('HTML da demanda inteira: resumo na primeira folha e um item por folha; fora do prazo em destaque', () => {
    const d = doc([
      itemDoAtendimento(item({ ordem: 1, atendido_fora_do_prazo: true }), extra),
      itemDoAtendimento(item({ id: 'i-2', ordem: 2, situacao: 'aberto', atendido_em: null }), extra)
    ])
    expect(tituloDoAtendimento(d)).toBe('Atendimento TRO 25322026')
    const html = montarHtmlAtendimento(d)
    expect(html).toContain('2 itens, um por folha a seguir')
    expect(html).toContain('1 de 2 atendidos')
    expect(html).toContain('(fora do prazo)')
    expect(html).toContain('class="faixa s-fora"')
    expect(html).toContain('class="faixa s-pendente"')
    expect(html.match(/class="quebra"/g)).toHaveLength(2)
  })

  it('empresa sem logo: o ícone e o nome no cabeçalho', () => {
    const html = montarHtmlAtendimento({
      ...doc([itemDoAtendimento(item(), extra)]),
      marca: { ...MARCA, logo: null, icone: 'data:image/png;base64,ICONE' }
    })
    expect(html).not.toContain('class="logo"')
    expect(html).toContain('<img class="icone" src="data:image/png;base64,ICONE" alt=""/>')
    expect(html).toContain('<div class="empresa">Construtora Exemplo</div>')
  })

  it('escapa o texto do pedido', () => {
    const html = montarHtmlAtendimento(
      doc([itemDoAtendimento(item({ detalhe: '<script>x</script>' }), extra)])
    )
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('mapa do item', () => {
  const trecho = {
    id: 'l-1',
    nome: 'Rodovia A',
    geometry_geojson: {
      type: 'LineString',
      coordinates: [
        [-49.0, -16.0],
        [-49.0, -16.02]
      ]
    },
    geometry_comprimento_m: 2224,
    unidade_espaco_padrao: 'km',
    unidade_custom_label: null,
    unidade_custom_divisor_m: null,
    marcador_valor_inicial: 0,
    geometry_sentido: 'natural'
  } as unknown as ObraTrecho

  it('trecho do pedido, alfinete no início e as marcações de km', () => {
    const m = mapaDoItem(item(), [trecho], LOCAIS)!
    expect(m.legenda).toBe('Rodovia A · km 1 a 1,5 · Norte')
    expect(m.pedido.trecho.length).toBeGreaterThan(2)
    expect(m.pedido.alfinete!.lat).toBeCloseTo(m.pedido.trecho[0]!.lat, 6)
    expect(m.pedido.marcacoes.map((x) => x.label)).toEqual(['km 0', 'km 1', 'km 2'])
  })

  it('pedido do km maior para o menor: o alfinete vai no km maior', () => {
    const m = mapaDoItem(item({ km_texto: '1,5 a 1' }), [trecho], LOCAIS)!
    const ultimo = m.pedido.trecho[m.pedido.trecho.length - 1]!
    expect(m.pedido.alfinete!.lat).toBeCloseTo(ultimo.lat, 6)
  })

  it('sem traçado ou sem km: sem mapa', () => {
    expect(mapaDoItem(item({ posicao_inicio_m: null }), [trecho], LOCAIS)).toBeNull()
    expect(mapaDoItem(item({ trecho_id: 'outro' }), [trecho], LOCAIS)).toBeNull()
  })
})
