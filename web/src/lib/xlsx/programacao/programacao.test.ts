/**
 * Planilha da programação semanal no formato do centro de operação: seções por frente, cabeçalho, executor mesclado,
 * valores (rodovia, km na ordem do trabalho, sentido pelos lados, área, interdição, observação com a demanda e os
 * dias) e a ida e volta dos valores.
 */
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { diasDoTexto, textoDosDias } from './dias'
import {
  COLUNAS_PROGRAMACAO,
  gerarPlanilhaProgramacao,
  lerPlanilhaProgramacao,
  nomeDaProgramacao,
  obsDaPlanilha,
  secoesDaProgramacao,
  tituloDaProgramacao,
  type ItemPlanilhaProgramacao
} from './planilha'

const BR060 = { LD: 'Sul', CC: 'Canteiro C.', LE: 'Norte' } as const
const BR452 = { LD: 'Leste', CC: 'Canteiro C.', LE: 'Oeste' } as const

const item = (x: Partial<ItemPlanilhaProgramacao>): ItemPlanilhaProgramacao => ({
  frente_id: 'f-mec',
  frente_nome: 'Roçada mecanizada',
  frente_ordem: 1,
  ordem: 1,
  executor_nome: 'TP 01',
  trecho_nome: 'BR-060',
  lado_rotulos: BR060,
  lados: ['LD', 'LE'],
  km_inicial: 393.6,
  km_final: 385,
  dias: [],
  area: 'Conservação',
  interdicao: 'Sem interdição',
  obs: 'TP. ROC. ARTICULADA',
  ...x
})

const ITENS: ItemPlanilhaProgramacao[] = [
  item({}),
  item({ ordem: 2, km_inicial: 385, km_final: 365, lados: ['CC'], obs: null, dias: [1, 2, 3] }),
  item({
    ordem: 3,
    executor_nome: 'TP 03',
    trecho_nome: 'BR-452',
    lado_rotulos: BR452,
    lados: ['LD', 'LE', 'CC'],
    km_inicial: 133,
    km_final: 90,
    interdicao: 'Acostamento'
  }),
  // outra frente (vem antes pela ordem), item num ponto, sem executor, com demanda e dias salteados
  item({
    frente_id: 'f-man',
    frente_nome: 'Roçada manual',
    frente_ordem: 0,
    ordem: 1,
    executor_nome: null,
    trecho_nome: 'BR-452',
    lado_rotulos: BR452,
    lados: ['LE'],
    km_inicial: 187.9,
    km_final: null,
    obs: 'SAU 04',
    demanda_tipo: 'TRO',
    demanda_numero: '23112026',
    dias: [1, 3, 5]
  })
]

describe('dias da semana em texto', () => {
  it('faixas, salteados e a semana toda, ida e volta', () => {
    expect(textoDosDias([1, 2, 3])).toBe('Seg a Qua')
    expect(textoDosDias([1, 3, 5])).toBe('Seg, Qua, Sex')
    expect(textoDosDias([1, 2, 3, 5])).toBe('Seg a Qua, Sex')
    expect(textoDosDias([1, 2])).toBe('Seg, Ter')
    expect(textoDosDias([6, 7], 'alta')).toBe('SÁB, DOM')
    expect(textoDosDias([])).toBe('Semana toda')
    expect(textoDosDias([1, 2, 3, 4, 5, 6, 7])).toBe('Semana toda')
    for (const ds of [[1], [1, 2, 3], [1, 3, 5], [1, 2, 3, 5], [6, 7], [2, 4, 5, 6]])
      expect(diasDoTexto(textoDosDias(ds, 'alta'))).toEqual(ds)
    expect(diasDoTexto('SAU 04')).toBeNull()
    expect(diasDoTexto('TREVO')).toBeNull()
  })
})

describe('planilha da programação', () => {
  it('seções por frente na ordem da frente, valores no formato do centro de operação', () => {
    const s = secoesDaProgramacao(ITENS)
    expect(s.map((x) => x.frente)).toEqual(['Roçada manual', 'Roçada mecanizada'])
    expect(s[1]!.linhas[0]).toEqual({
      executor: 'TP 01',
      rodovia: 60,
      km_inicial: 393.6,
      km_final: 385,
      sentido: 'SUL/NORTE',
      area: 'CONSERVAÇÃO',
      interdicao: 'SEM INTERDIÇÃO',
      obs: 'TP. ROC. ARTICULADA'
    })
    expect(s[1]!.linhas[1]!.sentido).toBe('CANTEIRO C.')
    expect(s[1]!.linhas[1]!.obs).toBe('SEG A QUA')
    expect(s[1]!.linhas[2]!.sentido).toBe('LESTE/OESTE/CANTEIRO C.')
    expect(s[0]!.linhas[0]).toMatchObject({
      executor: null,
      rodovia: 452,
      km_inicial: 187.9,
      km_final: null,
      sentido: 'OESTE',
      obs: 'SAU 04 · TRO 23112026 · SEG, QUA, SEX'
    })
    expect(
      obsDaPlanilha({ obs: '  ', dias: [], demanda_tipo: null, demanda_numero: null })
    ).toBeNull()
  })

  it('título, nome do arquivo, cabeçalho de cada seção e o executor mesclado', async () => {
    expect(tituloDaProgramacao('2026-12-07')).toBe(
      'PROGRAMAÇÃO SEMANAL · SEMANA DE 07/12/2026 A 13/12/2026'
    )
    expect(nomeDaProgramacao('6.509', '2026-12-07')).toBe(
      'Programação 6.509 semana 07-12-2026.xlsx'
    )
    expect(nomeDaProgramacao('A/B', '2026-12-28')).toBe('Programação A-B semana 28-12-2026.xlsx')

    const buf = await gerarPlanilhaProgramacao({
      obra: { codigo: '6.509', nome: 'Conserva' },
      inicio: '2026-12-07',
      itens: ITENS,
      situacao: 'Enviada',
      geradaEm: '03/12/2026 10:00'
    })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
    )
    const ws = wb.worksheets[0]!
    expect(ws.getCell('A1').value).toBe('PROGRAMAÇÃO SEMANAL · SEMANA DE 07/12/2026 A 13/12/2026')
    // o visual do cronograma do cliente: Calibri 11, título da frente em 14, executor sem negrito
    expect(ws.getCell('B4').font).toMatchObject({ name: 'Calibri', size: 14, bold: true })
    expect(ws.getCell('B5').font).toMatchObject({ size: 11, bold: true })
    expect(ws.getCell('C6').font).toMatchObject({ name: 'Calibri', size: 11 })
    expect(ws.getCell('A10').font?.bold).toBeFalsy()
    expect(String(ws.getCell('A2').value)).toContain('Obra 6.509 Conserva')
    // primeira seção: título na linha 4, cabeçalho na 5, um item na 6
    expect(ws.getCell('B4').value).toBe('ROÇADA MANUAL')
    expect([2, 3, 4, 5, 6, 7, 8].map((c) => ws.getCell(5, c).value)).toEqual([
      ...COLUNAS_PROGRAMACAO
    ])
    expect(ws.getCell('C6').numFmt).toBe('#,##0.000')
    // segunda seção: título na 8, cabeçalho na 9, itens de 10 a 12; o TP 01 mesclado em A10:A11
    expect(ws.getCell('B8').value).toBe('ROÇADA MECANIZADA')
    expect(ws.getCell('B9').value).toBe('RODOVIA')
    expect(ws.getCell('A10').value).toBe('TP 01')
    expect(ws.getCell('A11').isMerged).toBe(true)
    expect(ws.getCell('A11').master.address).toBe('A10')
    expect(ws.getCell('A12').value).toBe('TP 03')
    expect(ws.getCell('C10').value).toBe(393.6)
    expect(ws.getCell('D10').value).toBe(385)
    expect(ws.pageSetup.orientation).toBe('landscape')
  })

  it('ida e volta dos valores', async () => {
    const buf = await gerarPlanilhaProgramacao({
      obra: { codigo: '6.509' },
      inicio: '2026-12-07',
      itens: ITENS
    })
    const lida = await lerPlanilhaProgramacao(buf, [BR060, BR452])
    expect(lida.inicio).toBe('2026-12-07')
    const secoes = secoesDaProgramacao(ITENS)
    expect(lida.secoes.map((s) => s.frente)).toEqual(secoes.map((s) => s.frente.toUpperCase()))
    const ordenados = [ITENS[3]!, ...ITENS.slice(0, 3)]
    const linhas = lida.secoes.flatMap((s) => s.linhas)
    expect(linhas).toHaveLength(ITENS.length)
    linhas.forEach((l, k) => {
      const o = ordenados[k]!
      const esperada = secoes.flatMap((s) => s.linhas)[k]!
      expect(l.executor).toBe(esperada.executor)
      expect(l.rodovia).toBe(esperada.rodovia)
      expect(l.km_inicial).toBe(o.km_inicial)
      expect(l.km_final).toBe(o.km_final)
      expect(l.sentido).toBe(esperada.sentido)
      expect(l.area).toBe('CONSERVAÇÃO')
      expect(l.interdicao?.toLowerCase()).toBe(o.interdicao?.toLowerCase())
      expect([...(l.lados ?? [])].sort()).toEqual([...o.lados].sort())
      expect(l.dias).toEqual([...o.dias])
      const obsSemDias = [o.obs, o.demanda_numero ? `${o.demanda_tipo} ${o.demanda_numero}` : null]
        .filter(Boolean)
        .join(' · ')
      expect(l.obs_texto ?? '').toBe(obsSemDias)
    })
  })

  it('semana sem itens gera a planilha com o aviso', async () => {
    const buf = await gerarPlanilhaProgramacao({
      obra: { codigo: 'X' },
      inicio: '2026-12-07',
      itens: []
    })
    const lida = await lerPlanilhaProgramacao(buf)
    expect(lida.inicio).toBe('2026-12-07')
    expect(lida.secoes).toEqual([])
  })
})
