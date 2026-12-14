/** A ordem de serviço das equipes: o texto de cada linha, o PDF (uma folha por equipe) e a planilha lida de volta. */
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { filasDasEquipes, type DemandaDaFila, type TrechoDaFila } from './ordem'
import {
  diasTexto,
  linhaDaOrdem,
  nomeDoArquivo,
  ordensDasEquipes,
  quantidadeDoTrecho,
  resumoDaOrdem,
  type CabecalhoOrdens
} from './ordem-servico'
import { montarHtmlOrdens } from './ordem-servico-pdf'
import { gerarXlsxOrdens, nomeDaAba } from './ordem-servico-xlsx'

const SEMANA = '2026-12-14' // segunda
const EMITIDA = Date.parse('2026-12-16T13:00:00Z') // qua 16/12 10:00 em Brasília

const demanda = (x: Partial<DemandaDaFila> & { id: string }): DemandaDaFila => ({
  equipe_id: 'e1',
  situacao: 'aberto',
  tipo_nome: 'TRO',
  numero: '2532',
  ordem: 5,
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
  dias: [1, 2, 3, 4, 5],
  servico_nome: 'Roçada manual',
  trecho_nome: 'BR-060',
  km_inicial: 393.6,
  km_final: 385,
  lados_texto: 'Sul / Norte',
  avanco_percentual: 44,
  concluido: false,
  demanda_item_id: null,
  quantidade_prevista: 3.4,
  quantidade_executada: 1.5,
  servico_unidade: 'ha',
  obs: null,
  ...x
})

const CAB: CabecalhoOrdens = {
  obra: { codigo: '6.509', nome: 'Conserva teste' },
  semanaInicio: SEMANA,
  emitidaEm: EMITIDA
}

/** Um PNG só com o cabeçalho (largura × altura): basta para o tamanho e para a planilha guardar a imagem. */
function pngFalso(largura: number, altura: number): string {
  const b = new Uint8Array(33)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, largura)
  new DataView(b.buffer).setUint32(20, altura)
  return `data:image/png;base64,${btoa(String.fromCharCode(...b))}`
}

const CAB_MARCA: CabecalhoOrdens = {
  ...CAB,
  marca: {
    nome: 'Construtora Exemplo',
    logo: pngFalso(800, 200),
    icone: null,
    acento: 'oklch(51.1% 0.086 186.4)',
    acentoHex: '#0f766e'
  }
}

function exemplo(): ReturnType<typeof ordensDasEquipes> {
  const filas = filasDasEquipes(
    [
      demanda({
        id: 'd1',
        prazo_efetivo: '2026-12-16T20:00:00Z',
        detalhe: 'Árvore <caída> na pista'
      }),
      demanda({
        id: 'd2',
        ordem: 6,
        prazo_efetivo: '2026-12-15T12:00:00Z',
        elemento: 'ÁRVORE',
        acao: 'PODAR'
      }),
      demanda({ id: 'd3', equipe_id: 'e2', prazo_efetivo: '2026-12-18T02:59:59Z' })
    ],
    [trecho({ id: 't1' })],
    [],
    SEMANA
  )
  return ordensDasEquipes(
    [
      { id: 'e1', nome: 'Roçada manual 01', tipo: 'Roçada manual', encarregado: 'João' },
      { id: 'e3', nome: 'Sem tarefa', tipo: null, encarregado: null },
      { id: 'e2', nome: 'Poda 01', tipo: null, encarregado: null }
    ],
    filas,
    EMITIDA
  )
}

describe('ordem de serviço: as linhas', () => {
  it('os dias programados em texto curto', () => {
    expect(diasTexto([])).toBe('a semana toda')
    expect(diasTexto([1, 2, 3, 4, 5, 6, 7])).toBe('a semana toda')
    expect(diasTexto([3])).toBe('qua')
    expect(diasTexto([1, 2, 3, 4, 5])).toBe('seg a sex')
    expect(diasTexto([1, 2])).toBe('seg e ter')
    expect(diasTexto([5, 1, 3, 3])).toBe('seg, qua e sex')
  })

  it('a quantidade do trecho: prevista, feita e avanço; sem prevista, só o avanço', () => {
    expect(quantidadeDoTrecho(trecho({ id: 't' }))).toBe('3,4 ha previstos, 1,5 feitos (44%)')
    expect(quantidadeDoTrecho(trecho({ id: 't', quantidade_executada: 0 }))).toBe(
      '3,4 ha previstos'
    )
    expect(quantidadeDoTrecho(trecho({ id: 't', quantidade_prevista: null }))).toBe('44% feito')
    expect(
      quantidadeDoTrecho(trecho({ id: 't', quantidade_prevista: null, avanco_percentual: 0 }))
    ).toBeNull()
  })

  it('o prazo da demanda em dia e hora de Brasília (sem a hora quando vale o dia todo) e o vencido marcado', () => {
    const [e1] = exemplo()
    const d1 = e1!.linhas.find((l) => l.tarefa === 'TRO 2532 · item 5')!
    expect(d1.prazoTexto).toBe('qua 16/12 17:00')
    expect(d1.vencida).toBe(false)
    expect(d1.prazoPlanilha?.toISOString()).toBe('2026-12-16T17:00:00.000Z')
    expect(d1.onde).toBe('BR-060 · km 249,7 · Sul')
    expect(d1.detalhe).toBe('Árvore <caída> na pista')
    const d2 = e1!.linhas.find((l) => l.tarefa === 'TRO 2532 · item 6')!
    expect(d2.prazoTexto).toBe('ter 15/12 09:00')
    expect(d2.detalhe).toBe('ÁRVORE – PODAR')
    expect(d2.vencida).toBe(true)
    const t = linhaDaOrdem(
      {
        tipo: 'demanda',
        id: 'x',
        equipeId: 'e1',
        prioridade: null,
        prazo: Date.parse('2026-12-18T02:59:59Z'),
        demanda: demanda({ id: 'x' })
      },
      1,
      EMITIDA
    )
    expect(t.prazoTexto).toBe('qui 17/12')
    // sem serviço, o pedido já é o "o que fazer": não repete no detalhe
    const semServico = linhaDaOrdem(
      {
        tipo: 'demanda',
        id: 'y',
        equipeId: 'e1',
        prioridade: null,
        prazo: Infinity,
        demanda: demanda({
          id: 'y',
          servico_nome: null,
          elemento: 'BURACO',
          acao: 'TAPAR',
          detalhe: 'Fundo'
        })
      },
      1,
      EMITIDA
    )
    expect([semServico.servico, semServico.detalhe, semServico.prazoTexto]).toEqual([
      'BURACO – TAPAR',
      'Fundo',
      null
    ])
  })

  it('o trecho programado leva os dias, a quantidade e o prazo do último dia', () => {
    const [e1] = exemplo()
    const t1 = e1!.linhas.find((l) => l.tipo === 'programacao')!
    expect(t1.tarefa).toBe('Programação')
    expect(t1.servico).toBe('Roçada manual')
    expect(t1.dias).toBe('seg a sex')
    expect(t1.prazoTexto).toBe('até sex 18/12')
    expect(t1.km).toBe('km 393,6 → 385')
    expect(t1.lado).toBe('Sul / Norte')
    expect(t1.quantidade).toBe('3,4 ha previstos, 1,5 feitos (44%)')
    expect(t1.previsto).toBe(3.4)
    expect(t1.avanco).toBe(44)
  })

  it('as ordens seguem a fila (a mesma ordem do app) e equipe sem tarefa não sai', () => {
    const ordens = exemplo()
    expect(ordens.map((o) => o.equipe)).toEqual(['Roçada manual 01', 'Poda 01'])
    const [e1] = ordens
    expect(e1!.linhas.map((l) => [l.posicao, l.tarefa])).toEqual([
      [1, 'TRO 2532 · item 6'],
      [2, 'TRO 2532 · item 5'],
      [3, 'Programação']
    ])
    expect(resumoDaOrdem(e1!)).toBe(
      '3 tarefas · 2 itens de demanda · 1 trecho programado · 1 vencida'
    )
    expect(resumoDaOrdem(ordens[1]!)).toBe('1 tarefa · 1 item de demanda')
  })

  it('o nome do arquivo: a equipe quando é uma, a obra quando são várias, e a data', () => {
    const ordens = exemplo()
    expect(nomeDoArquivo(ordens.slice(0, 1), CAB)).toBe(
      'Ordem de serviço Roçada manual 01 16-12-2026'
    )
    expect(nomeDoArquivo(ordens, CAB)).toBe('Ordens de serviço 6.509 16-12-2026')
    expect(nomeDoArquivo([{ ...ordens[0]!, equipe: 'A/B: 1' }], CAB)).toBe(
      'Ordem de serviço A-B- 1 16-12-2026'
    )
  })
})

describe('ordem de serviço: PDF e planilha', () => {
  it('o PDF tem uma folha por equipe, escapa o texto e marca a vencida', () => {
    const html = montarHtmlOrdens(exemplo(), CAB, 'Ordens')
    expect(html.match(/<section/g)).toHaveLength(2)
    expect(html.match(/class="quebra"/g)).toHaveLength(1)
    expect(html).toContain('Árvore &lt;caída&gt; na pista')
    expect(html).not.toContain('<caída>')
    expect(html.match(/>VENCIDA</g)).toHaveLength(1)
    expect(html).toContain('Encarregado: João')
    expect(html).toContain('Semana de 14/12 a 20/12/2026')
    expect(html).toContain('<span class="aviso">1 vencida</span>')
  })

  it('a planilha tem a aba de todas (com filtro) e uma por equipe, com o prazo como data', async () => {
    const blob = await gerarXlsxOrdens(exemplo(), CAB)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Todas as equipes',
      'Roçada manual 01',
      'Poda 01'
    ])
    const todas = wb.getWorksheet('Todas as equipes')!
    expect(todas.getCell(4, 1).value).toBe('Equipe')
    expect(todas.getCell(5, 3).value).toBe('TRO 2532 · item 6')
    expect(todas.getCell(5, 10).value).toBe('Sim')
    expect((todas.getCell(6, 9).value as Date).toISOString()).toBe('2026-12-16T17:00:00.000Z')
    expect(todas.getCell(7, 12).value).toBe(3.4)
    expect(todas.autoFilter).toBeTruthy()
    const e1 = wb.getWorksheet('Roçada manual 01')!
    expect(e1.getCell(2, 3).value).toBe('Roçada manual 01')
    expect(e1.getCell(7, 1).value).toBe(1)
    expect(e1.getCell(7, 6).value).toBe('☐')
    // equipe sozinha: sem a aba de todas
    const so = await gerarXlsxOrdens(exemplo().slice(1), CAB)
    const wb2 = new ExcelJS.Workbook()
    await wb2.xlsx.load(await so.arrayBuffer())
    expect(wb2.worksheets.map((w) => w.name)).toEqual(['Poda 01'])
  })

  it('na identidade da empresa da obra: a logo, a cor de destaque e o nome no rodapé', async () => {
    const html = montarHtmlOrdens(exemplo(), CAB_MARCA, 'Ordens')
    expect(html).toContain('alt="Construtora Exemplo"')
    expect(html).toContain('border-bottom: 2px solid oklch(51.1% 0.086 186.4)')
    expect(html).toContain('ordem da Fila das equipes · Construtora Exemplo · emitida')
    // sem a marca: o destaque padrão e nenhuma logo
    expect(montarHtmlOrdens(exemplo(), CAB, 'Ordens')).not.toContain('class="marca"')

    const blob = await gerarXlsxOrdens(exemplo(), CAB_MARCA)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    expect(wb.creator).toBe('Construtora Exemplo')
    const e1 = wb.getWorksheet('Roçada manual 01')!
    expect(e1.getCell(1, 3).font.color?.argb).toBe('FF0F766E')
    expect(e1.getCell(4, 3).border.bottom?.color?.argb).toBe('FF0F766E')
    expect(e1.getCell(1, 5).value).toBe('6.509 — Conserva teste')
    const [logo] = e1.getImages()
    expect(logo).toBeTruthy()
    // a logo cabe sem deformar (4 : 1) e encosta à direita, nas colunas F e G
    expect(logo!.range.tl.nativeCol).toBeGreaterThanOrEqual(5)
    const todas = wb.getWorksheet('Todas as equipes')!
    expect(todas.getImages()).toHaveLength(1)
    expect(todas.getCell(1, 1).font.color?.argb).toBe('FF0F766E')
  })

  it('o nome da aba respeita o limite do Excel e não repete', () => {
    const usados = new Set<string>()
    expect(nomeDaAba('Roçada: 01/02', usados)).toBe('Roçada- 01-02')
    expect(nomeDaAba('x'.repeat(40), usados)).toHaveLength(31)
    expect(nomeDaAba('x'.repeat(40), usados)).toBe(`${'x'.repeat(27)} (2)`)
  })
})
