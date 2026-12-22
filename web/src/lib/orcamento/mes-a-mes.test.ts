import { describe, expect, it } from 'vitest'
import {
  anosDoPlano,
  colunasDaGrade,
  foraDoPlano,
  gradeMesAMes,
  gradePorServico,
  lerMesAMes,
  porItem,
  porServico,
  rotuloDoMes,
  type LinhaGrade
} from './mes-a-mes'
import { valorDasTaxas } from './taxas'

// Obra pequena, montada à mão (taxa de 10% sobre a venda: imposto 6% e fundo de reserva 4%):
//   A  direto, venda 1.000, custo 800; composição ½ Mão de obra, ¼ Agregados e ¼ sem classe; nov/26 30%, jan/27 50%,
//      20% fora do plano
//   B  indireto mês a mês, venda 600, custo 900; nov/26 e dez/26 meio a meio; grupos G2 (ordem 0) e G1 (ordem 1)
//   C  indireto de valor fechado, sem venda (não está em linha da planilha), custo 100 em dez/26
//   D  direto sem composição, venda 200, custo 100, fora do plano
// Planilha: R2 (raiz, ordem 0) ← B; E1 (etapa, ordem 1) › R1 ← A; R3 (raiz, ordem 2, venda 300) ← D (200) e 100 sem
// serviço.
const BRUTO = {
  plano: {
    id: 'p1',
    nome: 'Plano executivo',
    linha_de_base: false,
    inicio: '2026-11-03',
    calculado_em: '2026-12-20T10:00:00Z',
    desatualizado: true
  },
  aliquotas: { venda: 0.1, custo: 0 },
  taxa: {
    nome: 'Taxa da obra',
    componentes: [
      { nome: 'Imposto sobre faturamento', perc: 0.06, base: 'venda' },
      { nome: 'Fundo de reserva', perc: 0.04, base: 'venda' }
    ]
  },
  // Betuminoso sem valor na obra (não vira linha); a ordem da lista manda na ordem das linhas
  lista_classes: [
    { id: 'K1', nome: 'Mão de obra', ordem: 1, ativo: true },
    { id: 'K3', nome: 'Betuminoso', ordem: 2, ativo: true },
    { id: 'K2', nome: 'Agregados', ordem: 3, ativo: false }
  ],
  servicos: [
    {
      id: 'A',
      codigo: 'S01',
      descricao: 'Terraplenagem',
      tipo: 'direto',
      indireto: null,
      venda: 1000,
      custo: 800,
      classes: [
        { c: 'K1', f: 0.5 },
        { c: 'K2', f: 0.25 },
        { c: null, f: 0.25 }
      ]
    },
    {
      id: 'B',
      codigo: 'S02',
      descricao: 'Administração local',
      tipo: 'mes_a_mes',
      indireto: 'Administração local',
      venda: 600,
      custo: 900,
      classes: null
    },
    {
      id: 'C',
      codigo: 'S03',
      descricao: 'Seguro',
      tipo: 'valor_fechado',
      indireto: 'Seguro da obra',
      venda: 0,
      custo: 100,
      classes: null
    },
    {
      id: 'D',
      codigo: 'S04',
      descricao: 'Sinalização',
      tipo: 'direto',
      indireto: null,
      venda: 200,
      custo: 100,
      classes: null
    }
  ],
  meses: [
    { s: 'A', m: '2027-01', v: 500, c: 400 },
    { s: 'A', m: '2026-11', v: 300, c: 240 },
    { s: 'B', m: '2026-11', v: 300, c: 450 },
    { s: 'B', m: '2026-12', v: 300, c: 450 },
    { s: 'C', m: '2026-12', v: 0, c: 100 }
  ],
  grupos_indireto: [
    { s: 'B', grupo: 'G1', ordem: 1, m: '2026-11', c: 300 },
    { s: 'B', grupo: 'G1', ordem: 1, m: '2026-12', c: 300 },
    { s: 'B', grupo: 'G2', ordem: 0, m: '2026-11', c: 150 },
    { s: 'B', grupo: 'G2', ordem: 0, m: '2026-12', c: 150 }
  ],
  itens: [
    {
      id: 'E1',
      parent_id: null,
      codigo: '2',
      descricao: 'Pavimentação',
      tipo: 'etapa',
      ordem: 1,
      venda: 1000,
      custo: 800
    },
    {
      id: 'R1',
      parent_id: 'E1',
      codigo: '2.1',
      descricao: 'Base',
      tipo: 'receita',
      ordem: 0,
      venda: 1000,
      custo: 800
    },
    {
      id: 'R2',
      parent_id: null,
      codigo: '1',
      descricao: 'Administração',
      tipo: 'receita',
      ordem: 0,
      venda: 600,
      custo: 900
    },
    {
      id: 'R3',
      parent_id: null,
      codigo: '3',
      descricao: 'Sinalização',
      tipo: 'receita',
      ordem: 2,
      venda: 300,
      custo: 100
    }
  ],
  alocacoes: [
    { s: 'A', r: 'R1', peso: 1 },
    { s: 'B', r: 'R2', peso: 1 },
    { s: 'D', r: 'R3', peso: 1 }
  ]
}

const dados = lerMesAMes(BRUTO)
const linha = (linhas: LinhaGrade[], chave: string): LinhaGrade => {
  const l = linhas.find((x) => x.chave === chave)
  if (!l) throw new Error(`sem a linha ${chave}`)
  return l
}

describe('lerMesAMes', () => {
  it('lê o plano, os meses em ordem e os anos', () => {
    expect(dados.plano).toMatchObject({
      nome: 'Plano executivo',
      linhaDeBase: false,
      desatualizado: true
    })
    expect(dados.meses).toEqual(['2026-11', '2026-12', '2027-01'])
    expect(anosDoPlano(dados)).toEqual([2026, 2027])
    expect(dados.servicos.find((x) => x.id === 'A')?.meses.get('2027-01')).toEqual({
      venda: 500,
      custo: 400
    })
  })

  it('divide as partes das classes pela soma, para fecharem em 1, somando a mesma classe', () => {
    const d = lerMesAMes({
      servicos: [
        {
          id: 'X',
          tipo: 'direto',
          venda: 1,
          custo: 1,
          classes: [
            { c: 'K1', f: 0.33333333 },
            { c: 'K2', f: 0.33333333 },
            { c: 'K1', f: 0.33333333 },
            { c: 'K3', f: 0 },
            { c: 'K4', f: -0.1 }
          ]
        }
      ]
    })
    const partes = d.servicos[0].classes!
    expect(partes.map((p) => p.classe)).toEqual(['K1', 'K2'])
    expect(partes[0].fracao).toBeCloseTo(2 / 3, 12)
    expect(partes.reduce((a, p) => a + p.fracao, 0)).toBeCloseTo(1, 12)
    expect(
      lerMesAMes({ servicos: [{ id: 'Y', tipo: 'direto', classes: [{ c: 'K1', f: 0 }] }] })
        .servicos[0].classes
    ).toBeNull()
    expect(
      lerMesAMes({ servicos: [{ id: 'Z', tipo: 'mes_a_mes', classes: [{ c: 'K1', f: 1 }] }] })
        .servicos[0].classes
    ).toBeNull()
  })

  it('lê os componentes da taxa e a lista de classes em ordem', () => {
    expect(dados.taxas).toEqual([
      { nome: 'Imposto sobre faturamento', perc: 0.06, base: 'venda' },
      { nome: 'Fundo de reserva', perc: 0.04, base: 'venda' }
    ])
    expect(dados.classes.map((c) => c.id)).toEqual(['K1', 'K3', 'K2'])
    expect(dados.classes[2].ativo).toBe(false)
    // taxa antiga: as colunas fixas viram componentes; sem taxa, nenhum
    expect(lerMesAMes({ taxa: { componentes: [], iss_perc: 0.05 } }).taxas).toEqual([
      { nome: 'ISS', perc: 0.05, base: 'venda' }
    ])
    expect(lerMesAMes({ taxa: null }).taxas).toEqual([])
  })

  it('sem plano e sem dados, volta vazio', () => {
    const d = lerMesAMes({ plano: null })
    expect(d.plano).toBeNull()
    expect(d.meses).toEqual([])
    expect(porItem(d, 'tudo').linhas).toEqual([])
  })

  it('escreve o mês abreviado', () => {
    expect(rotuloDoMes('2026-11')).toBe('nov/26')
    expect(rotuloDoMes('2027-01')).toBe('jan/27')
  })
})

describe('porItem', () => {
  it('orçamento inteiro: os valores gravados, os itens em ordem e o custo sem item da planilha', () => {
    const r = porItem(dados, 'tudo')
    expect(r.linhas.map((l) => l.codigo)).toEqual(['1', '2', '3'])
    expect(r.linhas[1].filhos.map((l) => l.codigo)).toEqual(['2.1'])
    expect(r.linhas[1].filhos[0].nivel).toBe(1)
    expect(r.total.venda).toBe(1900)
    expect(r.total.custo).toBe(1900)
    expect(r.total.taxas).toBeCloseTo(190)
    expect(r.total.lucro).toBeCloseTo(-190)
    expect(r.semItem?.custo).toBe(100)
    expect(r.fora).toEqual({ venda: 0, custo: 0 })
  })

  it('um ano: a parte de cada linha pelos pesos, as etapas somando os filhos e o fora do plano', () => {
    const r = porItem(dados, 2026)
    const [r2, e1, r3] = r.linhas
    expect(r2).toMatchObject({ venda: 600, custo: 900 })
    expect(e1).toMatchObject({ venda: 300, custo: 240 })
    expect(e1.taxas).toBeCloseTo(30)
    expect(e1.lucro).toBeCloseTo(30)
    expect(e1.margem).toBeCloseTo(0.1)
    expect(r3).toMatchObject({ venda: 0, custo: 0, margem: null })
    expect(r.semItem?.custo).toBe(100)
    expect(r.total).toMatchObject({ venda: 900, custo: 1240 })
    // A: 200 de venda e 160 de custo; D: 200 e 100; R3: 100 de venda sem serviço
    expect(r.fora).toEqual({ venda: 500, custo: 260 })
    expect(foraDoPlano(dados)).toEqual({ venda: 500, custo: 260 })
  })

  it('a soma dos anos com o fora do plano fecha com o orçamento inteiro, item a item', () => {
    const tudo = porItem(dados, 'tudo')
    const anos = anosDoPlano(dados).map((a) => porItem(dados, a))
    const venda =
      anos.reduce((a, r) => a + r.total.venda, 0) + tudo.fora.venda + foraDoPlano(dados).venda
    const custo = anos.reduce((a, r) => a + r.total.custo, 0) + foraDoPlano(dados).custo
    expect(venda).toBeCloseTo(tudo.total.venda)
    expect(custo).toBeCloseTo(tudo.total.custo)
    const e1 = anos.reduce((a, r) => a + r.linhas[1].venda, 0)
    expect(e1 + 200).toBeCloseTo(tudo.linhas[1].venda) // 200 de A fora do plano
    const taxas = anos.reduce((a, r) => a + r.total.taxas, 0) + 0.1 * foraDoPlano(dados).venda
    expect(taxas).toBeCloseTo(tudo.total.taxas)
  })
})

describe('gradeMesAMes', () => {
  const g = gradeMesAMes(dados)

  it('colunas: os meses de cada ano com o total do ano, fora do plano e total', () => {
    expect(colunasDaGrade(dados).map((c) => c.chave)).toEqual([
      '2026-11',
      '2026-12',
      'ano:2026',
      '2027-01',
      'ano:2027',
      'fora',
      'total'
    ])
    expect(g.colunas[0].rotulo).toBe('nov/26')
    expect(g.colunas[2].rotulo).toBe('Total 2026')
  })

  it('a ordem dos blocos: indireto com as taxas, direto por classe e o resultado', () => {
    expect(g.linhas.map((l) => l.chave)).toEqual([
      'secao:indireto',
      'grupo:G2',
      'grupo:G1',
      'srv:C',
      'taxa:0',
      'taxa:1',
      'indireto',
      'secao:direto',
      'classe:K1',
      'classe:K2',
      'classe:sem',
      'direto:outros',
      'direto',
      'secao:resultado',
      'receitas',
      'despesas',
      'resultado',
      'margem'
    ])
    expect(g.linhas.map((l) => l.rotulo)).toContain('Imposto sobre faturamento')
    expect(linha(g.linhas, 'classe:sem').rotulo).toBe('Material sem classe')
    expect(linha(g.linhas, 'direto:outros').rotulo).toBe('Outros custos diretos')
  })

  it('receitas por mês, com a venda sem serviço no fora do plano', () => {
    expect(linha(g.linhas, 'receitas').valores).toEqual({
      '2026-11': 600,
      '2026-12': 300,
      'ano:2026': 900,
      '2027-01': 500,
      'ano:2027': 500,
      fora: 500,
      total: 1900
    })
  })

  it('custo direto pela parte de cada classe e o serviço sem composição em "outros"', () => {
    expect(linha(g.linhas, 'classe:K1').valores).toMatchObject({
      '2026-11': 120,
      '2027-01': 200,
      fora: 80,
      total: 400
    })
    expect(linha(g.linhas, 'classe:sem').valores).toMatchObject({
      '2026-11': 60,
      '2027-01': 100,
      fora: 40,
      total: 200
    })
    expect(linha(g.linhas, 'direto:outros').valores).toMatchObject({
      '2026-11': 0,
      fora: 100,
      total: 100
    })
    expect(linha(g.linhas, 'direto').valores).toMatchObject({ 'ano:2026': 240, total: 900 })
    // a soma das classes de cada serviço é o custo dele
    const classes = g.linhas.filter((l) => l.chave.startsWith('classe:'))
    expect(classes.reduce((a, l) => a + (l.valores.total ?? 0), 0)).toBeCloseTo(800)
  })

  it('classe que não está na lista da empresa vai para "Material sem classe"', () => {
    const d = lerMesAMes({
      ...BRUTO,
      servicos: BRUTO.servicos.map((x) =>
        x.id === 'A' ? { ...x, classes: [{ c: 'ZZ', f: 1 }] } : x
      )
    })
    const gg = gradeMesAMes(d)
    expect(gg.linhas.some((l) => l.chave.startsWith('classe:K'))).toBe(false)
    expect(linha(gg.linhas, 'classe:sem').valores.total).toBeCloseTo(800)
  })

  it('custo indireto por grupo, na ordem dos grupos, o valor fechado pelo nome e uma linha por taxa', () => {
    const indiretas = g.linhas
      .slice(
        g.linhas.findIndex((l) => l.chave === 'secao:indireto') + 1,
        g.linhas.findIndex((l) => l.chave === 'indireto')
      )
      .map((l) => l.rotulo)
    expect(indiretas).toEqual([
      'G2',
      'G1',
      'Seguro da obra',
      'Imposto sobre faturamento',
      'Fundo de reserva'
    ])
    expect(linha(g.linhas, 'grupo:G1').valores).toMatchObject({
      '2026-11': 300,
      '2026-12': 300,
      total: 600
    })
    expect(linha(g.linhas, 'srv:C').valores).toMatchObject({ '2026-12': 100, total: 100, fora: 0 })
    expect(linha(g.linhas, 'taxa:0').valores).toMatchObject({ '2026-11': 36, total: 114 })
    expect(linha(g.linhas, 'taxa:1').valores).toMatchObject({ '2026-11': 24, total: 76 })
    // o subtotal do indireto leva as taxas: 1.000 de indireto + 10% de 1.900
    expect(linha(g.linhas, 'indireto').valores).toMatchObject({ 'ano:2026': 1090, total: 1190 })
  })

  it('despesas = indireto + direto; receitas − despesas = lucro da Lucratividade, coluna a coluna', () => {
    const tudo = porItem(dados, 'tudo').total
    const rec = linha(g.linhas, 'receitas').valores
    const desp = linha(g.linhas, 'despesas').valores
    const res = linha(g.linhas, 'resultado').valores
    const ind = linha(g.linhas, 'indireto').valores
    const dir = linha(g.linhas, 'direto').valores
    for (const c of g.colunas) {
      expect(desp[c.chave], c.chave).toBeCloseTo((ind[c.chave] ?? 0) + (dir[c.chave] ?? 0))
      expect(res[c.chave], c.chave).toBeCloseTo((rec[c.chave] ?? 0) - (desp[c.chave] ?? 0))
    }
    expect(desp.total).toBeCloseTo(tudo.custo + tudo.taxas)
    expect(res.total).toBeCloseTo(tudo.lucro)
    expect(linha(g.linhas, 'margem').valores['2026-11']).toBeCloseTo((600 - 690 - 60) / 600)
    // 2026: venda 900, custo 1.240, taxas 90
    expect(res['ano:2026']).toBeCloseTo(900 - 1240 - 90)
  })

  it('as linhas das taxas somam a taxa da obra em cada coluna', () => {
    const taxas = g.linhas.filter((l) => l.chave.startsWith('taxa:'))
    const rec = linha(g.linhas, 'receitas').valores
    for (const c of g.colunas) {
      const soma = taxas.reduce((a, l) => a + (l.valores[c.chave] ?? 0), 0)
      expect(soma, c.chave).toBeCloseTo(valorDasTaxas(rec[c.chave] ?? 0, 0, dados.aliquotas))
    }
  })

  it('taxa sobre o custo, nome repetido nas duas bases e o que não fecha em "Outras taxas"', () => {
    const d = lerMesAMes({
      ...BRUTO,
      aliquotas: { venda: 0.1, custo: 0.02 },
      taxa: {
        componentes: [
          { nome: 'Taxa de ADM', perc: 0.02, base: 'custo' },
          { nome: 'Taxa de ADM', perc: 0.03, base: 'venda' },
          { nome: 'Imposto', perc: 0.05, base: 'venda' }
        ]
      }
    })
    const gg = gradeMesAMes(d)
    const taxas = gg.linhas.filter((l) => l.chave.startsWith('taxa:'))
    expect(taxas.map((l) => l.rotulo)).toEqual([
      'Taxa de ADM (sobre o custo)',
      'Taxa de ADM (sobre a venda)',
      'Imposto',
      'Outras taxas'
    ])
    // sobre o custo da obra (direto + indireto): 2% de 1.900 e, em nov/26, 2% de 690
    expect(taxas[0].valores).toMatchObject({ '2026-11': 13.8, total: 38 })
    // a venda soma 8% nos componentes e a taxa diz 10%: os 2% que faltam
    expect(taxas[3].valores.total).toBeCloseTo(38)
    const tudo = porItem(d, 'tudo').total
    expect(linha(gg.linhas, 'despesas').valores.total).toBeCloseTo(tudo.custo + tudo.taxas)
    expect(linha(gg.linhas, 'resultado').valores.total).toBeCloseTo(tudo.lucro)
  })

  it('sem taxa, sem linhas de taxa e o subtotal do indireto é só o indireto', () => {
    const d = lerMesAMes({ ...BRUTO, aliquotas: { venda: 0, custo: 0 }, taxa: null })
    const gg = gradeMesAMes(d)
    expect(gg.linhas.some((l) => l.chave.startsWith('taxa:'))).toBe(false)
    expect(linha(gg.linhas, 'indireto').valores.total).toBeCloseTo(1000)
  })

  it('em toda linha, os meses mais o fora do plano dão o total', () => {
    const meses = g.colunas.filter((c) => c.tipo === 'mes').map((c) => c.chave)
    for (const l of g.linhas) {
      if (l.tipo === 'secao' || l.tipo === 'pct') continue
      const soma = meses.reduce((a, m) => a + (l.valores[m] ?? 0), 0) + (l.valores.fora ?? 0)
      expect(soma, l.chave).toBeCloseTo(l.valores.total ?? 0)
    }
  })

  it('indireto mês a mês sem nenhuma quantidade fica numa linha só, todo fora do plano', () => {
    const d = lerMesAMes({
      ...BRUTO,
      meses: BRUTO.meses.filter((m) => m.s !== 'B'),
      grupos_indireto: []
    })
    const l = linha(gradeMesAMes(d).linhas, 'srv:B')
    expect(l.rotulo).toBe('Administração local')
    expect(l.valores).toMatchObject({ fora: 900, total: 900, '2026-11': 0 })
  })
})

describe('porServico', () => {
  it('orçamento inteiro: um por serviço, a venda sem serviço e o total igual ao da visão por item', () => {
    const r = porServico(dados, 'tudo')
    expect(r.linhas.map((l) => l.codigo)).toEqual(['S01', 'S02', 'S03', 'S04'])
    expect(r.linhas[0]).toMatchObject({ venda: 1000, custo: 800, foraDoCronograma: false })
    expect(r.linhas[0].lucro).toBeCloseTo(100) // 1.000 − 800 − 10%
    expect(r.linhas[3]).toMatchObject({ codigo: 'S04', foraDoCronograma: true, semCusto: false })
    expect(r.semServico).toMatchObject({ venda: 100, custo: 0 })
    expect(r.semServico?.lucro).toBeCloseTo(90)
    const item = porItem(dados, 'tudo').total
    expect(r.total.venda).toBeCloseTo(item.venda)
    expect(r.total.custo).toBeCloseTo(item.custo)
    expect(r.total.lucro).toBeCloseTo(item.lucro)
    expect(r.fora).toEqual({ venda: 0, custo: 0 })
    expect(r.semCusto).toEqual({ quantidade: 0, venda: 0 })
  })

  it('um ano: só os serviços com valor no ano, o total igual ao da visão por item e o fora do plano', () => {
    const r = porServico(dados, 2026)
    expect(r.linhas.map((l) => l.codigo)).toEqual(['S01', 'S02', 'S03'])
    expect(r.linhas[0]).toMatchObject({ venda: 300, custo: 240 })
    expect(r.semServico).toBeNull()
    expect(r.total).toMatchObject({ venda: 900, custo: 1240 })
    expect(r.total.lucro).toBeCloseTo(porItem(dados, 2026).total.lucro)
    expect(r.fora).toEqual({ venda: 500, custo: 260 })
  })

  it('serviço com venda e sem custo é marcado e contado', () => {
    const d = lerMesAMes({
      ...BRUTO,
      servicos: [
        ...BRUTO.servicos,
        { id: 'E', codigo: 'S05', descricao: 'Gabião', tipo: 'direto', venda: 50, custo: 0 }
      ]
    })
    const r = porServico(d, 'tudo')
    expect(r.linhas.find((l) => l.id === 'E')).toMatchObject({
      semCusto: true,
      foraDoCronograma: true
    })
    expect(r.semCusto).toEqual({ quantidade: 1, venda: 50 })
  })
})

describe('gradePorServico', () => {
  it('faturamento: uma linha por serviço, a venda sem serviço fora do plano e o total igual ao da obra', () => {
    const g = gradePorServico(dados, 'faturamento')
    expect(g.linhas.map((l) => l.chave)).toEqual([
      'srv:A',
      'srv:B',
      'srv:C',
      'srv:D',
      'sem_servico',
      'total'
    ])
    expect(linha(g.linhas, 'srv:A').rotulo).toBe('S01 Terraplenagem')
    expect(linha(g.linhas, 'srv:A').valores).toEqual({
      '2026-11': 300,
      '2026-12': 0,
      'ano:2026': 300,
      '2027-01': 500,
      'ano:2027': 500,
      fora: 200,
      total: 1000
    })
    expect(linha(g.linhas, 'sem_servico').valores).toMatchObject({ fora: 100, total: 100 })
    expect(linha(g.linhas, 'total').valores).toEqual(
      linha(gradeMesAMes(dados).linhas, 'receitas').valores
    )
  })

  it('custo: sem a linha da venda sem serviço; o total por mês é o custo da obra', () => {
    const g = gradePorServico(dados, 'custo')
    expect(g.linhas.some((l) => l.chave === 'sem_servico')).toBe(false)
    expect(linha(g.linhas, 'total').valores).toMatchObject({
      '2026-11': 690,
      '2026-12': 550,
      'ano:2026': 1240,
      '2027-01': 400,
      fora: 260,
      total: 1900
    })
  })

  it('resultado: venda − custo − taxas por coluna; o total fecha com o lucro do mês a mês da obra', () => {
    const g = gradePorServico(dados, 'resultado')
    const obra = gradeMesAMes(dados)
    const lucro = linha(obra.linhas, 'resultado').valores
    const total = linha(g.linhas, 'total').valores
    for (const c of g.colunas) expect(total[c.chave], c.chave).toBeCloseTo(lucro[c.chave] ?? 0)
    // a soma das linhas é o total (as taxas são lineares)
    const linhasValor = g.linhas.filter((l) => l.tipo === 'valor')
    for (const c of g.colunas) {
      const soma = linhasValor.reduce((a, l) => a + (l.valores[c.chave] ?? 0), 0)
      expect(soma, c.chave).toBeCloseTo(total[c.chave] ?? 0)
    }
    expect(linha(g.linhas, 'margem').valores['2026-11']).toBeCloseTo((600 - 690 - 60) / 600)
  })
})
