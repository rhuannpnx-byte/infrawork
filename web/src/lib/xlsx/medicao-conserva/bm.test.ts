import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lerBoletimBm, payloadImportacao, type BoletimBm } from './bm-importar'

const centavos = (v: number): number => Math.round(v * 100) / 100
const contrato = (b: BoletimBm): BoletimBm['grupos'] => b.grupos.filter((g) => !g.extra)
const extras = (b: BoletimBm): BoletimBm['grupos'] => b.grupos.filter((g) => g.extra)

// os boletins reais do cliente (não vão para o Git): pelo caminho na variável ou na raiz do repositório
const RAIZ = resolve(__dirname, '../../../../..')
const CONSERVA = process.env.BM_CONSERVA_XLSX ?? resolve(RAIZ, 'BM 07 - Conserva (1).xlsx')
const CERCA = process.env.BM_CERCA_XLSX ?? resolve(RAIZ, 'BM 07 - Cerca a Cerca (1).xlsx')

describe.skipIf(!existsSync(CONSERVA))('boletim real da conserva (BM 07)', () => {
  it('lê grupos, itens, presença, extras, materiais e rateio com os totais do boletim', async () => {
    const b = await lerBoletimBm(readFileSync(CONSERVA))
    expect(b.contrato).toMatchObject({
      numero: '010/2026',
      vigencia_inicio: '2026-05-18',
      vigencia_fim: '2031-05-17',
      centro_custo: '6509',
      bdi_materiais: 0.6523
    })
    expect(b.periodo).toMatchObject({
      inicio: '2026-11-01',
      fim: '2026-11-30',
      numero: 7,
      dias_uteis: 19
    })
    expect(contrato(b).map((g) => g.codigo)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])
    expect(contrato(b).reduce((s, g) => s + g.itens.length, 0)).toBe(81)
    expect(contrato(b).map((g) => g.apropriacao)).toEqual([
      '6.509.01 CON.MAN.01',
      '6.509.01 CON.MAN.01',
      '6.509.01 CON.MAN.01',
      '6.509.01 CON.MLT.01',
      '6.509.01 CON.MLT.01',
      '6.509.01 CON.REP.01',
      '6.509.01 CON.EPS.01',
      '6.509.01 CON.MEC.01',
      null
    ])
    const i11 = contrato(b)[0].itens[0]
    expect(i11).toMatchObject({
      codigo: '1.1',
      unidade: 'vb/mês',
      quantidade_contratada: 60,
      mobilizada: 1,
      modo: 'disponibilidade'
    })
    expect(i11.preco_unitario).toBeCloseTo(23224.132911, 6)
    expect(i11.acumulado_anterior).toBeCloseTo(11.238095, 6)
    // 20/11 (feriado) com peso 2; 02/11 sem ninguém
    expect(i11.presenca.find((p) => p.dia === '2026-11-20')).toEqual({
      dia: '2026-11-20',
      quantidade: 1,
      peso: 2
    })
    expect(i11.presenca.find((p) => p.dia === '2026-11-02')).toBeUndefined()
    expect(i11.periodo).toBeCloseTo(21 / 19, 9)

    expect(extras(b).map((g) => g.nome)).toContain('LIMPA RODAS')
    expect(b.materiais).toHaveLength(9)
    expect(b.materiais[1]).toMatchObject({
      descricao: 'TUBO REDONDO 1 1/2" #14',
      documento: '16246',
      data: '2026-11-10',
      fornecedor: 'GOFER ABADIADIA'
    })
    expect(b.rateio?.modo).toBe('percentual')
    expect(b.rateio?.linhas).toHaveLength(27)
    expect(b.rateio?.linhas.reduce((s, l) => s + (l.percentual ?? 0), 0)).toBeCloseTo(1, 9)
    expect(b.rateio_medicao).toEqual([])

    expect(centavos(b.totais.contratado)).toBe(81466875.29)
    expect(centavos(b.totais.periodo)).toBe(1481336.18)
    expect(centavos(b.totais.acumulado)).toBe(8663688.17)
    expect(centavos(b.totais.extras_equipes)).toBe(1472828.56)
    expect(centavos(b.totais.materiais_total)).toBe(24010.83)
    expect(centavos(b.totais.extra)).toBe(1496839.39)
    expect(b.avisos).toEqual([
      'Item 4.9 (Kit de sinalização para interdição de faixa e siga pare) sem unidade na planilha; ficou "vb/mês", como o grupo'
    ])

    const p = payloadImportacao(b, { acumuladoInicial: true }) as {
      grupos: { itens: { acumulado_inicial?: number }[] }[]
    }
    expect(p.grupos[0].itens[0].acumulado_inicial).toBeCloseTo(11.238095, 6)
  })
})

describe.skipIf(!existsSync(CERCA))('boletim real do cerca a cerca (BM 07)', () => {
  it('lê a carreta por km, o rateio do boletim e os extras', async () => {
    const b = await lerBoletimBm(readFileSync(CERCA))
    expect(b.contrato).toMatchObject({
      numero: '011/2026',
      vigencia_inicio: '2026-05-13',
      vigencia_fim: '2026-10-12'
    })
    expect(b.periodo).toMatchObject({
      inicio: '2026-11-01',
      fim: '2026-11-30',
      numero: 7,
      dias_uteis: 19
    })
    expect(contrato(b).reduce((s, g) => s + g.itens.length, 0)).toBe(24)
    expect(contrato(b).map((g) => g.apropriacao)).toEqual([
      '6.509.01 CON.DIV.01',
      '6.509.01 CON.DIV.01'
    ])
    const prancha = contrato(b)[0].itens.find((i) => i.codigo === '1.3')!
    expect(prancha).toMatchObject({
      unidade: 'km',
      modo: 'quantidade',
      mobilizada: null,
      periodo: 3744
    })
    expect(prancha.quantidade_contratada).toBeCloseTo(15346.85, 6)
    expect(prancha.presenca.every((p) => p.peso === null)).toBe(true)

    expect(b.rateio?.modo).toBe('producao')
    expect(b.rateio?.linhas.find((l) => l.municipio === 'ITUMBIARA')).toMatchObject({
      rodovia: 'BR-452',
      km_inicial: 153.836,
      km_final: 196.6
    })
    expect(b.rateio_medicao).toHaveLength(7)
    expect(b.rateio_medicao.find((l) => l.municipio === 'ITUMBIARA')).toMatchObject({
      centro_custo: '0601001000107'
    })
    expect(b.rateio_medicao.find((l) => l.municipio === 'ITUMBIARA')!.percentual).toBeCloseTo(
      36 / 42,
      9
    )

    expect(centavos(b.totais.contratado)).toBe(4906710.6)
    expect(centavos(b.totais.periodo)).toBe(1189134.85)
    expect(centavos(b.totais.acumulado)).toBe(5044407.01)
    expect(centavos(b.totais.extras_equipes)).toBe(246174.34)
    expect(b.materiais).toEqual([])
    expect(b.avisos).toEqual([])
  })
})

// ── ida e volta: o boletim gerado pelo sistema é lido de volta igual ──

import { gerarBmBuffer } from './bm-exportar'
import type {
  ContratoPresenca,
  DiaContrato,
  MedicaoDispGrupo,
  MedicaoDispItem,
  MedicaoDisponibilidade
} from '@/types/conserva-medicao'

function fixtura(): { m: MedicaoDisponibilidade; presenca: ContratoPresenca[] } {
  // novembro/2026: 02 e 20 feriados → 19 dias úteis
  const dias: DiaContrato[] = []
  for (let d = 1; d <= 30; d++) {
    const dia = `2026-11-${String(d).padStart(2, '0')}`
    const dow = new Date(`${dia}T12:00:00Z`).getUTCDay()
    const tipo =
      dow === 6 ? 'sabado' : dow === 0 ? 'domingo' : d === 2 || d === 20 ? 'feriado' : 'util'
    dias.push({ dia, tipo, peso: tipo === 'util' ? 1 : tipo === 'sabado' ? 1.5 : 2 })
  }
  const du = dias.filter((d) => d.tipo === 'util').length
  type Base = Pick<
    MedicaoDispItem,
    | 'item_id'
    | 'grupo_id'
    | 'grupo'
    | 'extra'
    | 'codigo'
    | 'descricao'
    | 'unidade'
    | 'modo'
    | 'mobilizada'
    | 'preco_unitario'
    | 'quantidade_contratada'
    | 'quantidade_anterior'
  >
  const base: Base[] = [
    {
      item_id: 'i1',
      grupo_id: 'g1',
      grupo: 'EQUIPE A',
      extra: false,
      codigo: '1.1',
      descricao: 'Encarregado',
      unidade: 'vb/mês',
      modo: 'disponibilidade',
      mobilizada: 1,
      preco_unitario: 13768.8257,
      quantidade_contratada: 60,
      quantidade_anterior: 11.201329
    },
    {
      item_id: 'i2',
      grupo_id: 'g1',
      grupo: 'EQUIPE A',
      extra: false,
      codigo: '1.2',
      descricao: 'Roçadores',
      unidade: 'vb/mês',
      modo: 'disponibilidade',
      mobilizada: 6,
      preco_unitario: 9281.239767,
      quantidade_contratada: 360,
      quantidade_anterior: 68.190476
    },
    {
      item_id: 'i3',
      grupo_id: 'g2',
      grupo: 'ACIONAMENTO',
      extra: false,
      codigo: '2.1',
      descricao: 'Carreta prancha',
      unidade: 'km',
      modo: 'quantidade',
      mobilizada: 1,
      preco_unitario: 20.06,
      quantidade_contratada: 15346.85,
      quantidade_anterior: 12069
    },
    {
      item_id: 'e1',
      grupo_id: 'x1',
      grupo: 'LIMPA RODAS',
      extra: true,
      codigo: null,
      descricao: 'Pá carregadeira',
      unidade: 'vb/mês',
      modo: 'disponibilidade',
      mobilizada: 2,
      preco_unitario: 46902.53,
      quantidade_contratada: null,
      quantidade_anterior: 0
    }
  ]
  const presenca: ContratoPresenca[] = []
  for (const it of base) {
    for (const d of dias) {
      if (it.modo === 'quantidade') {
        if (d.dia.endsWith('05') || d.dia.endsWith('17'))
          presenca.push({ item_id: it.item_id, dia: d.dia, quantidade: 410, peso: null })
        continue
      }
      if (d.tipo === 'util')
        presenca.push({ item_id: it.item_id, dia: d.dia, quantidade: it.mobilizada, peso: null })
    }
  }
  presenca.push({ item_id: 'i1', dia: '2026-11-20', quantidade: 1, peso: null }) // feriado ×2
  presenca.push({ item_id: 'i2', dia: '2026-11-07', quantidade: 3, peso: null }) // sábado ×1,5
  presenca.push({ item_id: 'i2', dia: '2026-11-14', quantidade: 2, peso: 1.54 }) // peso próprio
  presenca.push({ item_id: 'e1', dia: '2026-11-29', quantidade: 0.83525, peso: 1 }) // fração no domingo, peso 1
  const pesoDia = new Map(dias.map((d) => [d.dia, d.peso]))
  const itens: MedicaoDispItem[] = base.map((b) => {
    const ps = presenca.filter((p) => p.item_id === b.item_id)
    const soma = ps.reduce(
      (s, p) => s + p.quantidade * (b.modo === 'quantidade' ? 1 : (p.peso ?? pesoDia.get(p.dia)!)),
      0
    )
    const q = b.modo === 'quantidade' ? soma : soma / du
    const qc = b.quantidade_contratada
    return {
      ...b,
      ativo: true,
      valor_contratado: qc == null ? null : qc * b.preco_unitario,
      valor_anterior: b.quantidade_anterior * b.preco_unitario,
      quantidade_periodo: q,
      valor_periodo: q * b.preco_unitario,
      quantidade_acumulada: b.quantidade_anterior + q,
      valor_acumulado: (b.quantidade_anterior + q) * b.preco_unitario,
      quantidade_saldo: qc == null ? null : qc - b.quantidade_anterior - q,
      valor_saldo: qc == null ? null : (qc - b.quantidade_anterior - q) * b.preco_unitario,
      percentual: qc ? (b.quantidade_anterior + q) / qc : null,
      disponibilidade: null,
      valor_mobilizacao_plena: null,
      presenca: ps.reduce((s, p) => s + p.quantidade, 0),
      soma_ponderada: soma,
      dias_presenca: ps.length,
      aviso: null
    }
  })
  const soma = (
    xs: MedicaoDispItem[],
    k: 'valor_contratado' | 'valor_anterior' | 'valor_periodo' | 'valor_acumulado' | 'valor_saldo'
  ): number => xs.reduce((s, x) => s + (x[k] ?? 0), 0)
  const grupos: MedicaoDispGrupo[] = [
    ['g1', 'EQUIPE A', '1', false, '6.509.01 CON.MAN.01'],
    ['g2', 'ACIONAMENTO', '2', false, '6.509.01 CON.DIV.01'],
    ['x1', 'LIMPA RODAS', null, true, null]
  ].map(([id, nome, codigo, extra, apropriacao]) => {
    const xs = itens.filter((i) => i.grupo_id === id)
    return {
      grupo_id: id as string,
      nome: nome as string,
      codigo: codigo as string | null,
      extra: extra as boolean,
      apropriacao: apropriacao as string | null,
      equipe_id: null,
      equipe_nome: null,
      itens: xs.length,
      valor_contratado: soma(xs, 'valor_contratado'),
      valor_anterior: soma(xs, 'valor_anterior'),
      valor_periodo: soma(xs, 'valor_periodo'),
      valor_acumulado: soma(xs, 'valor_acumulado'),
      valor_saldo: soma(xs, 'valor_saldo'),
      percentual: null,
      valor_mobilizacao_plena: 0,
      valor_disponibilidade_medido: 0,
      disponibilidade: null
    }
  })
  const doContrato = itens.filter((i) => !i.extra)
  const extras = itens.filter((i) => i.extra)
  const matCusto = 4 * 126.35 + 1 * 8500
  const bdi = 0.6523
  const vPer = soma(doContrato, 'valor_periodo')
  const m: MedicaoDisponibilidade = {
    forma: 'disponibilidade',
    contrato: {
      id: 'c1',
      numero: '10',
      nome: '010/2026 Conserva',
      cliente: 'Cliente (teste)',
      vigencia_inicio: '2026-05-18',
      vigencia_fim: '2031-05-17',
      forma_medicao: 'disponibilidade',
      bdi_materiais: bdi,
      peso_sabado: 1.5,
      peso_domingo: 2,
      peso_feriado: 2,
      rateio_municipio: 'percentual'
    },
    de: '2026-11-01',
    ate: '2026-11-30',
    dias_uteis: du,
    dias_uteis_calendario: du,
    dias,
    itens,
    grupos,
    materiais: [
      {
        id: 'm1',
        data: '2026-11-10',
        descricao: 'TUBO REDONDO 2"',
        unidade: null,
        quantidade: 4,
        custo_unitario: 126.35,
        custo_total: 505.4,
        valor: 505.4 * (1 + bdi),
        documento: '16246',
        fornecedor: 'GOFER',
        obs: null
      },
      {
        id: 'm2',
        data: '2026-11-16',
        descricao: 'PULVERIZADOR',
        unidade: 'un',
        quantidade: 1,
        custo_unitario: 8500,
        custo_total: 8500,
        valor: 8500 * (1 + bdi),
        documento: '4652',
        fornecedor: 'WP',
        obs: null
      }
    ],
    totais: {
      valor_contratado: soma(doContrato, 'valor_contratado'),
      valor_anterior: soma(doContrato, 'valor_anterior'),
      valor_periodo: vPer,
      valor_acumulado: soma(doContrato, 'valor_acumulado'),
      valor_saldo: soma(doContrato, 'valor_saldo'),
      percentual: null,
      valor_mobilizacao_plena: 0,
      valor_disponibilidade_medido: 0,
      extras_anterior: 0,
      extras_periodo: soma(extras, 'valor_periodo'),
      extras_acumulado: soma(extras, 'valor_periodo'),
      materiais_custo: matCusto,
      materiais_bdi: bdi,
      materiais_periodo: matCusto * (1 + bdi),
      extra_periodo: soma(extras, 'valor_periodo') + matCusto * (1 + bdi),
      total_periodo: vPer + soma(extras, 'valor_periodo') + matCusto * (1 + bdi),
      itens: doContrato.length,
      itens_extras: extras.length,
      itens_acima_contratado: 0
    },
    rateio_projetos: [
      { apropriacao: '6.509.01 CON.DIV.01', valor: grupos[1].valor_periodo },
      { apropriacao: '6.509.01 CON.MAN.01', valor: grupos[0].valor_periodo }
    ],
    rateio_municipios: [
      {
        municipio: 'Goiania',
        rodovia: 'BR060',
        centro_custo: '0602003000102',
        percentual: 0.6,
        valor: 0.6 * vPer,
        origem: 'percentual'
      },
      {
        municipio: 'Itumbiara',
        rodovia: 'BR452',
        centro_custo: '0702003000102',
        percentual: 0.4,
        valor: 0.4 * vPer,
        origem: 'percentual'
      }
    ],
    avisos: [],
    calculado_em: '2026-12-01T12:00:00Z'
  }
  return { m, presenca }
}

describe('boletim por disponibilidade: gerar e ler de volta', () => {
  it('a leitura devolve os itens, a presença com os pesos, os extras, os materiais, o rateio e os totais', async () => {
    const { m, presenca } = fixtura()
    const buf = await gerarBmBuffer(
      m,
      {
        obra: { codigo: '6.509', nome: 'Conserva' },
        numero: 7,
        situacao: 'fechada',
        emissao: '2026-12-01'
      },
      { presenca }
    )
    const b = await lerBoletimBm(buf)
    expect(b.avisos).toEqual([])
    expect(b.periodo).toMatchObject({
      inicio: '2026-11-01',
      fim: '2026-11-30',
      numero: 7,
      dias_uteis: 19
    })
    expect(b.contrato).toMatchObject({
      vigencia_inicio: '2026-05-18',
      vigencia_fim: '2031-05-17',
      bdi_materiais: 0.6523
    })
    expect(
      contrato(b).map((g) => [g.codigo, g.nome, g.apropriacao, g.itens.map((i) => i.codigo)])
    ).toEqual([
      ['1', 'EQUIPE A', '6.509.01 CON.MAN.01', ['1.1', '1.2']],
      ['2', 'ACIONAMENTO', '6.509.01 CON.DIV.01', ['2.1']]
    ])
    const [i1, i2] = contrato(b)[0].itens
    expect(i1.presenca.find((p) => p.dia === '2026-11-20')).toEqual({
      dia: '2026-11-20',
      quantidade: 1,
      peso: 2
    })
    expect(i2.presenca.find((p) => p.dia === '2026-11-07')).toEqual({
      dia: '2026-11-07',
      quantidade: 3,
      peso: 1.5
    })
    expect(i2.presenca.find((p) => p.dia === '2026-11-14')).toEqual({
      dia: '2026-11-14',
      quantidade: 2,
      peso: 1.54
    })
    expect(contrato(b)[1].itens[0]).toMatchObject({
      modo: 'quantidade',
      unidade: 'km',
      periodo: 820
    })
    expect(extras(b)).toHaveLength(1)
    expect(extras(b)[0].itens[0].presenca.find((p) => p.dia === '2026-11-29')).toEqual({
      dia: '2026-11-29',
      quantidade: 0.83525,
      peso: 1
    })
    expect(
      b.materiais.map((x) => [x.descricao, x.quantidade, x.documento, x.data, x.unidade])
    ).toEqual([
      ['TUBO REDONDO 2"', 4, '16246', '2026-11-10', null],
      ['PULVERIZADOR', 1, '4652', '2026-11-16', 'un']
    ])
    expect(b.rateio?.modo).toBe('percentual')
    expect(b.rateio?.linhas.map((l) => [l.municipio, l.centro_custo, l.percentual])).toEqual([
      ['Goiania', '0602003000102', 0.6],
      ['Itumbiara', '0702003000102', 0.4]
    ])
    expect(b.rateio_medicao).toEqual([])
    expect(centavos(b.totais.periodo)).toBe(centavos(m.totais.valor_periodo))
    expect(centavos(b.totais.contratado)).toBe(centavos(m.totais.valor_contratado))
    expect(centavos(b.totais.acumulado)).toBe(centavos(m.totais.valor_acumulado))
    expect(centavos(b.totais.extras_equipes)).toBe(centavos(m.totais.extras_periodo))
    expect(centavos(b.totais.materiais_total)).toBe(centavos(m.totais.materiais_periodo))
  })
})
