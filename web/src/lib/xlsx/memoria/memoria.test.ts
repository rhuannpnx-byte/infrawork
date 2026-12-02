import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ladoDaColuna,
  lerAbaMemoria,
  lerPlanilhaMemoria,
  montarMemoria,
  sugerirLocal,
  type LocalMemoria
} from './ler'

const BR060: LocalMemoria = {
  id: 't060',
  nome: 'BR-060',
  tipo: 'eixo',
  comprimento_m: 230000,
  unidade_espaco_padrao: 'km',
  marcador_valor_inicial: 164,
  geometry_sentido: 'natural',
  lado_rotulos: { LD: 'Sul', CC: 'Canteiro C.', LE: 'Norte' }
}
const BR452: LocalMemoria = {
  id: 't452',
  nome: 'BR-452',
  tipo: 'eixo',
  comprimento_m: 197000,
  unidade_espaco_padrao: 'km',
  marcador_valor_inicial: 0,
  geometry_sentido: 'natural',
  lado_rotulos: { LD: 'Leste', CC: 'Canteiro C.', LE: 'Oeste' }
}

/** Uma aba no desenho da memória: ID, títulos, unidade, cor, quantidade, meta e um km por linha. */
const ABA = [
  ['ID', 1, 2, 3],
  ['Tarefa', 'Canteiro', 'NORTE', 'SUL', null, 'outra'],
  ['Unidade', 'm²', 'm²', 'm²'],
  ['Cor', null, null, null],
  ['Quantidade', 300, 50, 20, null, null, 0.037],
  ['Meta/Dia', 5694, 1248, 960, null, 'Canteiro'],
  [392, 100, null, 10],
  [393, 100, 50, null],
  [394, 100, null, 10],
  [null, null, null, null],
  ['Observação', 'texto qualquer']
]

describe('leitura da aba de memória de quantidades', () => {
  it('acha os títulos, os rótulos e as linhas de km pela estrutura (não pelo nome)', () => {
    const a = lerAbaMemoria('Memória 060', ABA)!
    expect(a.colunas.map((c) => [c.rotulo, c.unidade, c.quantidade, c.meta])).toEqual([
      ['Canteiro', 'm²', 300, 5694],
      ['NORTE', 'm²', 50, 1248],
      ['SUL', 'm²', 20, 960]
    ])
    expect(a.passo).toBe(1)
    expect(a.linhas.map((l) => [l.km, l.kmFinal, l.linha])).toEqual([
      [392, 393, 7],
      [393, 394, 8],
      [394, 395, 9]
    ])
    expect(a.linhas[0]!.valores).toEqual([100, null, 10])
  })

  it('aba sem o desenho não é memória', () => {
    expect(
      lerAbaMemoria('ROC. MEC.', [
        ['Data', 'Equipe'],
        ['2026-11-01', 'TP 01']
      ])
    ).toBeNull()
    expect(lerAbaMemoria('vazia', [])).toBeNull()
  })

  it('o lado da coluna pelo nome no local; sem ele, pela palavra genérica', () => {
    expect(ladoDaColuna('NORTE', BR060.lado_rotulos)).toBe('LE')
    expect(ladoDaColuna('SUL', BR060.lado_rotulos)).toBe('LD')
    expect(ladoDaColuna('Canteiro', BR060.lado_rotulos)).toBe('CC')
    expect(ladoDaColuna('Esquerda', BR452.lado_rotulos)).toBe('LE')
    expect(ladoDaColuna('Direita', BR452.lado_rotulos)).toBe('LD')
    expect(ladoDaColuna('Oeste', BR452.lado_rotulos)).toBe('LE')
    // lado que o local não tem não é associado
    expect(ladoDaColuna('Canteiro', { LD: 'Sul', LE: 'Norte' })).toBeNull()
    expect(ladoDaColuna('Acostamento', BR060.lado_rotulos)).toBeNull()
  })

  it('o local da aba pelo número do nome', () => {
    const locais = [BR060, BR452]
    expect(sugerirLocal('MemRoc060', locais)).toBe('t060')
    expect(sugerirLocal('Memória 452', locais)).toBe('t452')
    expect(sugerirLocal('Planilha', locais)).toBeNull()
    expect(sugerirLocal('Planilha', [BR060])).toBe('t060')
  })

  it('as faixas dentro do local, a linha fora dele de fora e a meta por lado', () => {
    const a = lerAbaMemoria('Memória 060', ABA)!
    const r = montarMemoria(a, BR060, {
      trecho_id: 't060',
      lados: ['CC', 'LE', 'LD'],
      item_orcamentario_id: null
    })
    // o local vai do km 164 ao 394: a linha do km 394 (394 a 395) fica de fora
    expect(r.kmLocal).toEqual([164, 394])
    expect(r.fora).toEqual([394])
    expect(r.linhas).toEqual([
      {
        lado: 'CC',
        km_inicial: 392,
        km_final: 393,
        area_m2: 100,
        rotulo: 'Canteiro',
        origem: 'importacao',
        item_orcamentario_id: null
      },
      {
        lado: 'LD',
        km_inicial: 392,
        km_final: 393,
        area_m2: 10,
        rotulo: 'SUL',
        origem: 'importacao',
        item_orcamentario_id: null
      },
      {
        lado: 'CC',
        km_inicial: 393,
        km_final: 394,
        area_m2: 100,
        rotulo: 'Canteiro',
        origem: 'importacao',
        item_orcamentario_id: null
      },
      {
        lado: 'LE',
        km_inicial: 393,
        km_final: 394,
        area_m2: 50,
        rotulo: 'NORTE',
        origem: 'importacao',
        item_orcamentario_id: null
      }
    ])
    expect(r.porLado).toEqual({
      CC: { area_m2: 200, faixas: 2, rotulo: 'Canteiro' },
      LD: { area_m2: 10, faixas: 1, rotulo: 'SUL' },
      LE: { area_m2: 50, faixas: 1, rotulo: 'NORTE' }
    })
    expect(r.area_total_m2).toBe(260)
    expect(r.meta).toEqual({ CC: 5694, LE: 1248, LD: 960 })
  })

  it('linha que passa do fim do local é cortada com a área proporcional; coluna sem lado não entra', () => {
    const curto = { ...BR060, comprimento_m: 229500 } // até o km 393,5
    const a = lerAbaMemoria('m', ABA)!
    const r = montarMemoria(a, curto, {
      trecho_id: 't',
      lados: ['CC', null, null],
      item_orcamentario_id: 'srv'
    })
    expect(r.cortadas).toEqual([393])
    expect(
      r.linhas.map((l) => [l.km_inicial, l.km_final, l.area_m2, l.item_orcamentario_id])
    ).toEqual([
      [392, 393, 100, 'srv'],
      [393, 393.5, 50, 'srv']
    ])
    expect(r.meta).toEqual({ CC: 5694 })
  })

  it('duas colunas no mesmo lado são acusadas', () => {
    const a = lerAbaMemoria('m', ABA)!
    const r = montarMemoria(a, BR060, {
      trecho_id: 't',
      lados: ['CC', 'LD', 'LD'],
      item_orcamentario_id: null
    })
    expect(r.ladosRepetidos).toEqual(['LD'])
  })
})

// planilha real do cliente (abas de memória de quantidades), lida só quando o caminho vem na variável
const REAL = process.env.MEMORIA_XLSX_REAL
describe.skipIf(!REAL || !existsSync(REAL))(
  'planilha real com a memória de quantidades (MEMORIA_XLSX_REAL)',
  () => {
    it('as duas abas de memória, com os totais da planilha e a meta por dia', async () => {
      const p = await lerPlanilhaMemoria(readFileSync(REAL!))
      expect(p.abas.map((a) => [a.nome, a.linhas.length, a.colunas.map((c) => c.rotulo)])).toEqual([
        ['MemRoc060', 231, ['Canteiro', 'NORTE', 'SUL']],
        ['MemRoc452', 231, ['Canteiro', 'Esquerda', 'Direita']]
      ])
      for (const a of p.abas) {
        expect(a.colunas.map((c) => c.meta)).toEqual([5694, 1248, 960])
        // a soma das linhas bate com a linha "Quantidade" da planilha
        a.colunas.forEach((c, i) => {
          const soma = a.linhas.reduce((s, l) => s + (l.valores[i] ?? 0), 0)
          expect(soma).toBeCloseTo(c.quantidade!, 2)
        })
      }
      const [m060, m452] = p.abas
      expect(m060!.linhas[0]).toMatchObject({ km: 164, kmFinal: 165 })
      expect(m452!.linhas[0]).toMatchObject({ km: 0, kmFinal: 1 })

      // BR-060 (km 164 a 394): a linha do km 394 passa do fim do local; a soma volta aos ~458 ha da planilha
      const lados060 = m060!.colunas.map((c) => ladoDaColuna(c.rotulo, BR060.lado_rotulos))
      expect(lados060).toEqual(['CC', 'LE', 'LD'])
      const r060 = montarMemoria(m060!, BR060, {
        trecho_id: 't060',
        lados: lados060,
        item_orcamentario_id: null
      })
      expect(r060.fora).toEqual([394])
      expect(r060.cortadas).toEqual([])
      expect(r060.meta).toEqual({ CC: 5694, LE: 1248, LD: 960 })
      const ultima = m060!.linhas.at(-1)!
      const fora394 = ultima.valores.reduce<number>((s, v) => s + (v ?? 0), 0)
      const total060 = m060!.colunas.reduce((s, c) => s + c.quantidade!, 0)
      expect(r060.area_total_m2).toBeCloseTo(total060 - fora394, 0)
      expect(r060.area_total_m2 / 10000).toBeGreaterThan(450)

      // BR-452 (km 0 a 197): Esquerda = Oeste (LE), Direita = Leste (LD); as linhas depois do km 196 não têm área
      const lados452 = m452!.colunas.map((c) => ladoDaColuna(c.rotulo, BR452.lado_rotulos))
      expect(lados452).toEqual(['CC', 'LE', 'LD'])
      const r452 = montarMemoria(m452!, BR452, {
        trecho_id: 't452',
        lados: lados452,
        item_orcamentario_id: null
      })
      const total452 = m452!.colunas.reduce((s, c) => s + c.quantidade!, 0)
      const dentro452 = m452!.linhas
        .filter((l) => l.km < 197)
        .reduce((s, l) => s + l.valores.reduce<number>((x, v) => x + (v ?? 0), 0), 0)
      expect(r452.area_total_m2).toBeCloseTo(dentro452, 0)
      expect(r452.area_total_m2).toBeLessThanOrEqual(total452 + 0.01)
      expect(r452.linhas.every((l) => l.km_final! <= 197)).toBe(true)
    })
  }
)
