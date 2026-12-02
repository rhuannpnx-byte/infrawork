import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import {
  gerarBoletimXlsx,
  nomeArquivoBoletim,
  precoDoLancamento,
  type BoletimMedicao
} from '@/lib/xlsx/medicao-conserva/boletim'
import type { MedicaoItem } from '@/types/conserva-medicao'
import { montarHtmlBoletim, tituloBoletim } from './pdf'
import {
  contratoDoLancamento,
  medicaoQueTrava,
  motivoTrava,
  periodoSugerido,
  type MedicaoFechada
} from './regras'

const ROCADA: MedicaoItem = {
  item_orcamentario_id: 'roc',
  codigo: 'CS001',
  descricao: 'Roçada mecanizada',
  unidade: 'ha',
  frentes: [{ id: 'f1', nome: 'ROC. MEC.' }],
  preco_unitario: 1200,
  preco_vigencia_inicio: '2026-11-16',
  quantidade_periodo: 30,
  lancamentos_periodo: 3,
  valor_periodo: 34000,
  quantidade_sem_preco_periodo: 0,
  lancamentos_sem_preco_periodo: 0,
  quantidade_anterior: 10,
  lancamentos_anteriores: 1,
  valor_anterior: 10000,
  quantidade_acumulada: 40,
  valor_acumulado: 44000,
  precos_periodo: [
    {
      preco_unitario: 1000,
      vigencia_inicio: null,
      quantidade: 10,
      lancamentos: 1,
      valor: 10000,
      de: '2026-11-03',
      ate: '2026-11-03'
    },
    {
      preco_unitario: 1200,
      vigencia_inicio: '2026-11-16',
      quantidade: 20,
      lancamentos: 2,
      valor: 24000,
      de: '2026-11-18',
      ate: '2026-11-20'
    }
  ],
  aviso: null
}
const LIMPA: MedicaoItem = {
  ...ROCADA,
  item_orcamentario_id: 'lr',
  codigo: 'CS002',
  descricao: 'Limpa rodas',
  unidade: 'un',
  preco_unitario: null,
  preco_vigencia_inicio: null,
  quantidade_periodo: 4,
  lancamentos_periodo: 2,
  valor_periodo: 0,
  quantidade_anterior: 0,
  valor_anterior: 0,
  quantidade_acumulada: 4,
  valor_acumulado: 0,
  precos_periodo: [
    {
      preco_unitario: null,
      vigencia_inicio: null,
      quantidade: 4,
      lancamentos: 2,
      valor: 0,
      de: '2026-11-05',
      ate: '2026-11-06'
    }
  ],
  aviso: 'sem_preco'
}

const BOLETIM: BoletimMedicao = {
  obra: { codigo: '6.509', nome: 'Conserva teste' },
  contrato: { numero: '010-26', nome: 'Conserva rotineira', cliente: 'Concessionária' },
  numero: 2,
  situacao: 'fechada',
  periodo_inicio: '2026-11-01',
  periodo_fim: '2026-11-30',
  fechada_em: '2026-12-01T13:00:00Z',
  fechada_por_nome: 'Engenheiro',
  calculado_em: '2026-12-01T13:00:00Z',
  alterada_em: null,
  itens: [ROCADA, LIMPA],
  totais: {
    valor_periodo: 34000,
    valor_anterior: 10000,
    valor_acumulado: 44000,
    lancamentos_periodo: 5,
    lancamentos_sem_preco_periodo: 2,
    itens: 2,
    itens_sem_preco: 1
  },
  avisos: [
    '"Limpa rodas": 2 lançamento(s) do período sem preço vigente no contrato — 4 un ficam fora do valor'
  ],
  lancamentos: {
    roc: [
      {
        id: 'a',
        data: '2026-11-03',
        frente: 'ROC. MEC.',
        executor: 'TP 01',
        local: 'BR-060',
        lado: 'Sul',
        km_inicial: 190,
        km_final: 192,
        comprimento_m: 2000,
        largura_m: 5,
        espessura_m: null,
        quantidade: 10,
        obs: null
      },
      {
        id: 'c',
        data: '2026-11-20',
        frente: 'ROC. MEC.',
        executor: 'TP 02',
        local: 'BR-060',
        lado: 'Norte',
        km_inicial: 200,
        km_final: 210,
        comprimento_m: 10000,
        largura_m: 10,
        espessura_m: null,
        quantidade: 10,
        obs: 'fim do trecho'
      },
      {
        id: 'b',
        data: '2026-11-18',
        frente: 'ROC. MEC.',
        executor: 'TP 01',
        local: 'BR-060',
        lado: 'Sul',
        km_inicial: 192,
        km_final: 202,
        comprimento_m: 10000,
        largura_m: 10,
        espessura_m: null,
        quantidade: 10,
        obs: null
      }
    ],
    lr: []
  }
}

describe('boletim de medição', () => {
  it('o nome do arquivo tem a obra, o contrato e o número', () => {
    expect(nomeArquivoBoletim('6.509', '010-26', 2)).toBe(
      'Boletim de medição 6.509 contrato 010-26 nº 2.xlsx'
    )
    expect(
      nomeArquivoBoletim('6.509', '10/26', null, { de: '2026-11-01', ate: '2026-11-30' })
    ).toBe('Boletim de medição 6.509 contrato 10-26 prévia 01-11-2026 a 30-11-2026.xlsx')
  })

  it('o preço do lançamento é o da faixa do período em que a data cai', () => {
    expect(precoDoLancamento(ROCADA, '2026-11-03')).toBe(1000)
    expect(precoDoLancamento(ROCADA, '2026-11-19')).toBe(1200)
    expect(precoDoLancamento(LIMPA, '2026-11-05')).toBeNull()
  })

  it('xlsx: aba Boletim com o total em R$ e uma aba de memória por serviço', async () => {
    const blob = await gerarBoletimXlsx(BOLETIM)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Boletim',
      'CS001 Roçada mecanizada',
      'CS002 Limpa rodas'
    ])
    const bol = wb.getWorksheet('Boletim')!
    const textos: string[] = []
    bol.eachRow((r) => r.eachCell((c) => textos.push(String(c.value))))
    expect(textos).toContain('Boletim de medição nº 2')
    expect(textos).toContain('Roçada mecanizada')
    // a troca de preço no período sai em duas linhas de detalhe
    expect(textos.filter((t) => /Preço (desde 16\/11\/2026|sem vigência)/.test(t))).toHaveLength(2)
    expect(textos.some((t) => t.includes('Sem preço no contrato'))).toBe(true)
    let total: unknown = null
    bol.eachRow((r) => {
      if (r.getCell(1).value === 'Total (R$)') total = r.getCell(6).value
    })
    expect(total).toBe(34000)
    // memória: em ordem de data, com o preço da data e o valor
    const mem = wb.getWorksheet('CS001 Roçada mecanizada')!
    const linhas: unknown[][] = []
    mem.eachRow((r) =>
      linhas.push([
        r.getCell(1).value,
        r.getCell(11).value,
        r.getCell(12).value,
        r.getCell(13).value
      ])
    )
    const dados = linhas.filter(
      (l) => typeof l[0] === 'string' && /^\d\d\/\d\d\/\d{4}$/.test(l[0] as string)
    )
    expect(dados).toEqual([
      ['03/11/2026', 10, 1000, 10000],
      ['18/11/2026', 10, 1200, 12000],
      ['20/11/2026', 10, 1200, 12000]
    ])
    const tot = linhas.find((l) => String(l[0]).startsWith('Total ('))!
    expect(tot).toEqual(['Total (3 lançamentos)', 30, null, 34000])
  })

  it('PDF: o HTML traz o período, os serviços, o total e as assinaturas', () => {
    const html = montarHtmlBoletim(BOLETIM, { geradoEm: '2026-12-02T10:00:00Z' })
    expect(tituloBoletim(BOLETIM)).toBe('Boletim de medição 6.509 contrato 010-26 nº 2')
    expect(html).toContain('<title>Boletim de medição 6.509 contrato 010-26 nº 2</title>')
    expect(html).toContain('01/11/2026 a 30/11/2026')
    expect(html).toContain('Roçada mecanizada')
    expect(html).toMatch(/R\$\s34\.000,00/)
    expect(html).toContain('Fiscalização')
    expect(html).toContain('Sem preço no contrato')
    // sem cor em hexadecimal: o papel impresso usa oklch
    expect(html).not.toMatch(/#[0-9a-fA-F]{6}\b/)
  })
})

describe('regras da medição na tela', () => {
  const frentes = [
    { id: 'f1', contrato_id: 'c10', servicos: [{ item_orcamentario_id: 'roc' }] },
    {
      id: 'f2',
      contrato_id: 'c10',
      servicos: [{ item_orcamentario_id: 'roc' }, { item_orcamentario_id: 'dren' }]
    },
    { id: 'f3', contrato_id: 'c11', servicos: [{ item_orcamentario_id: 'dren' }] }
  ]
  it('o contrato do lançamento: o da frente; sem frente, o único das frentes do serviço', () => {
    expect(contratoDoLancamento({ frente_id: 'f3', item_orcamentario_id: 'roc' }, frentes)).toBe(
      'c11'
    )
    expect(contratoDoLancamento({ frente_id: null, item_orcamentario_id: 'roc' }, frentes)).toBe(
      'c10'
    )
    expect(
      contratoDoLancamento({ frente_id: null, item_orcamentario_id: 'dren' }, frentes)
    ).toBeNull()
    expect(
      contratoDoLancamento({ frente_id: null, item_orcamentario_id: 'outro' }, frentes)
    ).toBeNull()
  })

  it('a trava: lançamento do contrato dentro de medição fechada, com a mensagem do banco', () => {
    const fechadas: MedicaoFechada[] = [
      {
        id: 'm2',
        contrato_id: 'c10',
        contrato_numero: '10',
        numero: 2,
        periodo_inicio: '2026-11-01',
        periodo_fim: '2026-11-30'
      }
    ]
    expect(medicaoQueTrava({ data: '2026-11-10', contrato_id: 'c10' }, fechadas)?.id).toBe('m2')
    expect(medicaoQueTrava({ data: '2026-11-30', contrato_id: 'c10' }, fechadas)?.id).toBe('m2')
    expect(medicaoQueTrava({ data: '2026-12-01', contrato_id: 'c10' }, fechadas)).toBeNull()
    expect(medicaoQueTrava({ data: '2026-11-10', contrato_id: 'c11' }, fechadas)).toBeNull()
    expect(medicaoQueTrava({ data: '2026-11-10', contrato_id: null }, fechadas)).toBeNull()
    expect(motivoTrava(fechadas[0]!, '2026-11-10')).toBe(
      'O lançamento de 10/11/2026 cai na medição nº 2 do contrato 10 (01/11/2026 a 30/11/2026), que está fechada: reabra a medição para alterá-lo'
    )
  })

  it('o período sugerido: o dia seguinte à última medição até o fim do mês', () => {
    expect(
      periodoSugerido(
        [{ periodo_fim: '2026-10-31' }, { periodo_fim: '2026-11-30' }],
        null,
        '2026-12-02'
      )
    ).toEqual({
      de: '2026-12-01',
      ate: '2026-12-31'
    })
    expect(periodoSugerido([], '2026-05-13', '2026-12-02')).toEqual({
      de: '2026-05-13',
      ate: '2026-05-31'
    })
    expect(periodoSugerido([], null, '2026-12-02')).toEqual({ de: '2026-12-01', ate: '2026-12-31' })
  })
})
