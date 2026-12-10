import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import type { LocalMemoria } from '@/lib/xlsx/memoria/ler'
import type { ObraTrechoMemoria } from '@/types/conserva-mapa'
import {
  ABA_QUANTIDADES,
  ROTULO_GERAL,
  dadosQuantidades,
  gerarModeloQuantidades,
  linhasParaSalvar,
  parseQuantidades,
  specQuantidades
} from './quantidades-local'

const LOCAL: LocalMemoria = {
  id: 'l-060',
  nome: 'BR-060',
  tipo: 'eixo',
  comprimento_m: 230000,
  unidade_espaco_padrao: 'km',
  marcador_valor_inicial: 164,
  geometry_sentido: 'natural',
  lado_rotulos: { LD: 'Sul', CC: 'Canteiro C.', LE: 'Norte' }
}
const SERVICOS = [
  { id: 's-roc', descricao: 'Roçada mecanizada', unidade: 'm²' },
  { id: 's-cer', descricao: 'Roçada cerca a cerca', unidade: 'm²' }
]
const faixa = (
  item: string | null,
  lado: 'LD' | 'CC' | 'LE',
  ini: number,
  area: number
): ObraTrechoMemoria =>
  ({
    id: `${item}-${lado}-${ini}`,
    obra_id: 'o',
    trecho_id: 'l-060',
    item_orcamentario_id: item,
    lado,
    posicao_inicio_m: ini,
    posicao_fim_m: ini + 1000,
    area_m2: area,
    largura_m: null,
    rotulo: null,
    origem: 'importacao',
    created_at: ''
  }) as ObraTrechoMemoria
const MEMORIA = [
  faixa(null, 'LD', 0, 5200),
  faixa(null, 'LE', 0, 4950),
  faixa(null, 'LD', 1000, 5100),
  faixa('s-cer', 'CC', 0, 1800)
]
const CTX = { empresaNome: 'Empresa', obraCodigo: 'OB', obraNome: 'Obra' }

async function lerModelo(blob: Blob): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await blob.arrayBuffer())
  return wb
}

describe('modelo de quantidades do local', () => {
  it('uma coluna por lado do local e a lista de serviços com a geral', () => {
    const spec = specQuantidades(LOCAL, SERVICOS)
    const cols = spec.sheets[0]!.columns
    expect(cols.map((c) => c.header)).toEqual([
      'Serviço',
      'KM inicial',
      'KM final',
      'Sul (m²)',
      'Canteiro C. (m²)',
      'Norte (m²)'
    ])
    expect(cols[0]!.enum!.values).toEqual([
      ROTULO_GERAL,
      'Roçada mecanizada',
      'Roçada cerca a cerca'
    ])
    // local sem lados: uma coluna de área só
    const semLados = specQuantidades({ ...LOCAL, lado_rotulos: null }, SERVICOS)
    expect(semLados.sheets[0]!.columns.map((c) => c.header).slice(3)).toEqual(['Área (m²)'])
  })

  it('vem com as quantidades de hoje, a geral primeiro, uma linha por serviço e faixa', () => {
    expect(dadosQuantidades(LOCAL, MEMORIA, SERVICOS)).toEqual([
      { servico: ROTULO_GERAL, km_inicial: 164, km_final: 165, area_LD: 5200, area_LE: 4950 },
      { servico: ROTULO_GERAL, km_inicial: 165, km_final: 166, area_LD: 5100 },
      { servico: 'Roçada cerca a cerca', km_inicial: 164, km_final: 165, area_CC: 1800 }
    ])
  })

  it('ida e volta: o modelo baixado lido de novo troca o mesmo, nos metros do local', async () => {
    const wb = await lerModelo(await gerarModeloQuantidades(CTX, LOCAL, SERVICOS, MEMORIA))
    expect(wb.getWorksheet(ABA_QUANTIDADES)).toBeDefined()
    const r = parseQuantidades(wb, LOCAL, SERVICOS, MEMORIA)
    expect(r.errosGerais).toEqual([])
    expect(r.rows.map((x) => [x.row, x.acao])).toEqual([
      [2, 'atualizar'],
      [3, 'atualizar'],
      [4, 'atualizar']
    ])
    const linhas = linhasParaSalvar(LOCAL, r.rows)
    expect(linhas).toEqual([
      expect.objectContaining({
        item_orcamentario_id: null,
        lado: 'LD',
        posicao_inicio_m: 0,
        posicao_fim_m: 1000,
        area_m2: 5200,
        rotulo: 'Sul',
        origem: 'importacao'
      }),
      expect.objectContaining({ item_orcamentario_id: null, lado: 'LE', area_m2: 4950 }),
      expect.objectContaining({ lado: 'LD', posicao_inicio_m: 1000, posicao_fim_m: 2000 }),
      expect.objectContaining({ item_orcamentario_id: 's-cer', lado: 'CC', area_m2: 1800 })
    ])
  })

  it('confere km invertido, fora do local, faixa sobreposta e linha sem área', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet(ABA_QUANTIDADES)
    ws.addRow(['Serviço', 'KM inicial', 'KM final', 'Sul (m²)', 'Canteiro C. (m²)', 'Norte (m²)'])
    ws.addRow(['Roçada mecanizada', 170, 171, 100, null, null]) // 2: nova
    ws.addRow(['Roçada mecanizada', 170.5, 172, 100, null, null]) // 3: sobrepõe a 2 no Sul
    ws.addRow(['Roçada mecanizada', 170.5, 172, null, null, 100]) // 4: outro lado, pode
    ws.addRow(['geral', 180, 179, 10, null, null]) // 5: km invertido
    ws.addRow(['Geral (diagrama)', 400, 401, 10, null, null]) // 6: fora (o local vai até o km 394)
    ws.addRow(['Roçada mecanizada', 200, 201, 0, null, null]) // 7: sem área
    const r = parseQuantidades(wb, LOCAL, SERVICOS, MEMORIA)
    expect(r.rows.map((x) => [x.row, x.acao])).toEqual([
      [2, 'criar'],
      [3, 'erro'],
      [4, 'criar'],
      [5, 'erro'],
      [6, 'erro'],
      [7, 'pular']
    ])
    const msg = (row: number): string =>
      r.rows
        .find((x) => x.row === row)!
        .erros.map((e) => e.msg)
        .join()
    expect(msg(3)).toMatch(/sobrepõe à da linha 2/)
    expect(msg(5)).toMatch(/maior que o inicial/)
    expect(msg(6)).toMatch(/fora de BR-060 \(de 164 a 394\)/)
    expect(linhasParaSalvar(LOCAL, r.rows)).toHaveLength(2)
  })

  it('local numerado ao contrário: a faixa vai do menor para o maior metro', () => {
    const inv: LocalMemoria = {
      ...LOCAL,
      geometry_sentido: 'invertido',
      marcador_valor_inicial: 394
    }
    const linhas = linhasParaSalvar(inv, [
      {
        sheet: ABA_QUANTIDADES,
        row: 2,
        acao: 'criar',
        erros: [],
        avisos: [],
        data: {
          row: 2,
          servico_id: null,
          servico: ROTULO_GERAL,
          km_inicial: 393,
          km_final: 394,
          areas: [{ lado: 'LD', area_m2: 10 }]
        }
      }
    ])
    expect(linhas[0]).toMatchObject({ posicao_inicio_m: 0, posicao_fim_m: 1000 })
  })
})
