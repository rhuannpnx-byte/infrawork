import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { abrirPlanilhaConserva } from './abrir'
import {
  gerarPlanilhaConserva,
  linhasDaAba,
  type LancamentoPlanilha,
  type LocalExport
} from './exportar'
import {
  chaveNome,
  lerPlanilhaConserva,
  montarImportacao,
  registrosDaImportacao,
  sugerirMapeamento,
  type CadastroImportacao,
  type FrenteCadastro
} from './importar'
import {
  colunasDoLayout,
  kmDoTexto,
  ladosDoSentido,
  posicaoDoKm,
  sentidoDosLados,
  textoDoKm,
  type FrenteLayout
} from './layouts'

const BR060: LocalExport & { tipo: 'eixo'; comprimento_m: number } = {
  id: 'br060',
  nome: 'BR-060',
  ordem: 0,
  tipo: 'eixo',
  comprimento_m: 230000,
  unidade_espaco_padrao: 'km',
  marcador_valor_inicial: 164,
  geometry_sentido: 'natural',
  lado_rotulos: { LD: 'Sul', CC: 'Canteiro central', LE: 'Norte' }
}
const BR452: LocalExport & { tipo: 'eixo'; comprimento_m: number } = {
  id: 'br452',
  nome: 'BR-452',
  ordem: 1,
  tipo: 'eixo',
  comprimento_m: 231000,
  unidade_espaco_padrao: 'km',
  marcador_valor_inicial: 0,
  geometry_sentido: 'natural',
  lado_rotulos: { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' }
}

describe('layouts', () => {
  it('sentido vira lado pelos nomes do local e pela regra Sul/Leste = LD, Norte/Oeste = LE', () => {
    expect(ladosDoSentido('NORTE/SUL')).toEqual(['LD', 'LE'])
    expect(ladosDoSentido('LESTE/OESTE C.C')).toEqual(['LD', 'CC', 'LE'])
    expect(ladosDoSentido('Canteiro C.')).toEqual(['CC'])
    expect(ladosDoSentido('C. CENTRAL')).toEqual(['CC'])
    expect(ladosDoSentido('OESTE', BR452.lado_rotulos)).toEqual(['LE'])
    expect(ladosDoSentido('3° FAIXA')).toBeNull()
    expect(sentidoDosLados(['LE', 'LD'], BR060.lado_rotulos)).toBe('SUL/NORTE')
  })

  it('as colunas de lado saem dos nomes dos lados dos locais', () => {
    const t = colunasDoLayout('area_lado', [BR060, BR452]).map((c) => c.titulo)
    expect(t).toContain('SUL / LESTE - LD')
    expect(t).toContain('NORTE / OESTE - LE')
    const cerca = colunasDoLayout('extensao_lados', [BR060, BR452])
      .filter((c) => c.campo === 'extensao_lado')
      .map((c) => c.titulo)
    expect(cerca).toEqual(['SUL', 'NORTE', 'LESTE', 'OESTE'])
  })

  it('km ↔ texto da estaca e posição no local', () => {
    expect(textoDoKm(257.3)).toBe('257+300,00')
    expect(kmDoTexto('257+300,00')).toBeCloseTo(257.3, 6)
    expect(kmDoTexto('257,5')).toBe(257.5)
    expect(posicaoDoKm(190, BR060)).toBe(26000)
  })

  it('nomes de equipe sem padrão casam', () => {
    expect(chaveNome('EQ. 05')).toBe(chaveNome('EQ.05'))
    expect(chaveNome('TP03')).toBe(chaveNome('TP 03'))
    expect(chaveNome('ROÇADA MEC. 01')).toBe('rocada mec 1')
    expect(chaveNome('EQ.04 05')).not.toBe(chaveNome('EQ.04'))
  })
})

// ── ida e volta: exporta, lê e monta de novo ─────────────────────────────────────────────────────────────────

const frente = (
  id: string,
  nome: string,
  layout: FrenteLayout,
  modo: 'extensao_largura' | 'extensao' | 'dimensoes' | 'contagem',
  fator: number,
  executor: 'equipe' | 'equipamento' = 'equipe'
): FrenteCadastro => ({
  id,
  nome,
  layout,
  executor,
  servicos: [
    {
      item_orcamentario_id: `s-${id}`,
      descricao: `Serviço ${nome}`,
      unidade: 'x',
      modo_medicao: modo,
      medida_fator: fator
    }
  ]
})

/** Serviço por contagem numa frente de extensão (a poda na limpeza de drenagem). */
const contado = (id: string, descricao: string): FrenteCadastro['servicos'][number] => ({
  item_orcamentario_id: id,
  descricao,
  unidade: 'un',
  modo_medicao: 'contagem',
  medida_fator: 1
})
const LIMPEZA = frente('f3', 'LIMPEZA DE DRENAGEM', 'extensao', 'extensao', 0.001)
LIMPEZA.servicos.push(contado('s-poda', 'Poda de árvores'))

const CAD: CadastroImportacao = {
  frentes: [
    frente('f1', 'ROC. MEC.', 'area_lado', 'extensao_largura', 0.0001, 'equipamento'),
    frente('f2', 'ROÇADA MANUAL', 'area_tres_lados', 'extensao_largura', 0.0001),
    LIMPEZA,
    frente('f4', 'CORREÇÃO DE PATOLOGIAS', 'dimensoes', 'dimensoes', 2.4),
    frente('f5', 'RECUP. DRENAG. SUPERFICIAL', 'ponto', 'contagem', 1),
    frente('f6', 'APROPRIAÇÃO CERCA A CERCA', 'extensao_lados', 'extensao', 1),
    frente('f7', 'LIMPA RODAS', 'contagem', 'contagem', 1)
  ],
  locais: [BR060, BR452],
  equipes: [
    { id: 'e1', nome: 'EQ.01' },
    { id: 'e5', nome: 'EQ.05' }
  ],
  equipamentos: [{ id: 't3', apelido: 'TP 03', equipe_id: 'e1' }]
}

let seq = 0
const lanc = (p: Partial<LancamentoPlanilha> & { frente_id: string }): LancamentoPlanilha => ({
  id: `l${++seq}`,
  data: '2026-11-20',
  item_orcamentario_id: `s-${p.frente_id}`,
  servico: `Serviço ${CAD.frentes.find((f) => f.id === p.frente_id)!.nome}`,
  qtd: 0,
  trecho_id: 'br060',
  posicao_inicio_m: null,
  posicao_fim_m: null,
  lado: 'LD',
  ...p
})

const LANCS: LancamentoPlanilha[] = [
  // roçada mecanizada: um trator nos dois lados (linha 2 = 4 m) e o canteiro com 12,5 m
  lanc({
    frente_id: 'f1',
    equipamento: 'TP 03',
    posicao_inicio_m: 26000,
    posicao_fim_m: 29000,
    lado: 'LD',
    largura_m: 4,
    estaca_inicial: '193+000,00',
    estaca_final: '190+000,00'
  }),
  lanc({
    frente_id: 'f1',
    equipamento: 'TP 03',
    posicao_inicio_m: 26000,
    posicao_fim_m: 29000,
    lado: 'LE',
    largura_m: 4,
    estaca_inicial: '193+000,00',
    estaca_final: '190+000,00'
  }),
  lanc({
    frente_id: 'f1',
    equipamento: 'TP 03',
    posicao_inicio_m: 30000,
    posicao_fim_m: 31500,
    lado: 'CC',
    largura_m: 12.5
  }),
  // roçada manual nos três lados com larguras diferentes: uma linha
  lanc({
    frente_id: 'f2',
    equipe: 'EQ.01',
    trecho_id: 'br452',
    posicao_inicio_m: 100000,
    posicao_fim_m: 101200,
    lado: 'LD',
    largura_m: 4
  }),
  lanc({
    frente_id: 'f2',
    equipe: 'EQ.01',
    trecho_id: 'br452',
    posicao_inicio_m: 100000,
    posicao_fim_m: 101200,
    lado: 'CC',
    largura_m: 8
  }),
  lanc({
    frente_id: 'f2',
    equipe: 'EQ.01',
    trecho_id: 'br452',
    posicao_inicio_m: 100000,
    posicao_fim_m: 101200,
    lado: 'LE',
    largura_m: 6
  }),
  // limpeza de drenagem
  lanc({
    frente_id: 'f3',
    equipe: 'EQ.05',
    posicao_inicio_m: 5600,
    posicao_fim_m: 6000,
    lado: 'CC',
    chuva: true
  }),
  // poda (serviço por contagem na aba de extensão): 3 árvores nos dois lados no mesmo km (uma linha só, a mesma
  // quantidade em cada lado) e 2 no canteiro, num trecho de 600 m
  ...(['LD', 'LE'] as const).map((lado) =>
    lanc({
      frente_id: 'f3',
      item_orcamentario_id: 's-poda',
      servico: 'Poda de árvores',
      modo_medicao: 'contagem',
      data: '2026-11-21',
      equipe: 'EQ.05',
      posicao_inicio_m: 8000,
      posicao_fim_m: 8000,
      lado,
      qtd: 3
    })
  ),
  lanc({
    frente_id: 'f3',
    item_orcamentario_id: 's-poda',
    servico: 'Poda de árvores',
    modo_medicao: 'contagem',
    data: '2026-11-22',
    equipe: 'EQ.05',
    posicao_inicio_m: 9000,
    posicao_fim_m: 9600,
    lado: 'CC',
    qtd: 2
  }),
  // remendo com toneladas reais
  lanc({
    frente_id: 'f4',
    posicao_inicio_m: 11600,
    posicao_fim_m: 11604.2,
    lado: 'LE',
    comprimento_m: 4.2,
    largura_m: 1.9,
    espessura_m: 0.05,
    faixa: '3° FAIXA',
    toneladas_reais: 14.82,
    medida_fator: 2.4
  }),
  // recuperação de drenagem: um ponto com 80 m
  lanc({
    frente_id: 'f5',
    trecho_id: 'br452',
    posicao_inicio_m: 20000,
    posicao_fim_m: 20050,
    lado: 'LE',
    qtd: 1,
    comprimento_m: 80
  }),
  // cerca a cerca: uma linha por lado
  lanc({ frente_id: 'f6', posicao_inicio_m: 90730, posicao_fim_m: 92140, lado: 'LD' }),
  lanc({
    frente_id: 'f6',
    trecho_id: 'br452',
    posicao_inicio_m: 71620,
    posicao_fim_m: 77400,
    lado: 'LE'
  }),
  // limpa rodas
  lanc({
    frente_id: 'f7',
    trecho_id: 'br452',
    posicao_inicio_m: 74100,
    posicao_fim_m: 74100,
    lado: 'LE',
    qtd: 4
  })
]

async function exportar(): Promise<ExcelJS.Workbook> {
  const r = await gerarPlanilhaConserva({
    obraCodigo: 'DEMO',
    contrato: { numero: '010-26' },
    frentes: CAD.frentes.map((f, i) => ({ id: f.id, nome: f.nome, layout: f.layout, ordem: i })),
    lancamentos: LANCS,
    locais: [BR060, BR452]
  })
  expect(r.nomeArquivo).toBe('Produção diária DEMO contrato 010-26.xlsx')
  const bytes = new Uint8Array(await r.blob.arrayBuffer())
  return abrirPlanilhaConserva(bytes)
}

describe('exportar', () => {
  it('sai com o visual da planilha do cliente', async () => {
    const wb = await exportar()
    const azul = { fgColor: { argb: 'FFB4C6E7' } }
    const verde = { fgColor: { argb: 'FFE2EFDA' } }
    const mec = wb.getWorksheet('ROC. MEC.')!
    expect(mec.getCell('A1').font).toMatchObject({ name: 'Calibri Light', size: 12, bold: true })
    expect(mec.getCell('A1').fill).toMatchObject(azul)
    expect(mec.getCell('I2').fill).toMatchObject(azul)
    expect(mec.getCell('D3').font).toMatchObject({ name: 'Calibri Light', size: 12 })
    expect(mec.getCell('D3').border?.top?.style).toBe('thin')
    expect(mec.getCell('D3').alignment).toMatchObject({ horizontal: 'center', vertical: 'middle' })
    expect(mec.getCell('M3').alignment).toEqual({ vertical: 'middle' })
    // roçada manual: áreas, total e observação em verde; a área em vermelho; o total do dia azul e maior
    const man = wb.getWorksheet('ROÇADA MANUAL')!
    expect(man.getCell('I1').fill).toMatchObject(azul)
    expect(man.getCell('J1').fill).toMatchObject(verde)
    expect(man.getCell('N3').fill).toMatchObject(verde)
    expect(man.getCell('J3').font).toMatchObject({ color: { argb: 'FFFF0000' } })
    expect(man.getCell('M2').font).toMatchObject({
      size: 14,
      bold: true,
      color: { argb: 'FF00B0F0' }
    })
    expect(man.views[0]).toMatchObject({ state: 'frozen', zoomScale: 85 })
    expect(man.getRow(2).height).toBe(18)
    // limpeza de drenagem: descrição à esquerda, total solto acima do cabeçalho, linhas de 15,6
    const limp = wb.getWorksheet('LIMPEZA DE DRENAGEM')!
    expect(limp.getCell('C3').alignment).toMatchObject({ horizontal: 'left' })
    expect(limp.getCell('H1').font).toMatchObject({ name: 'Calibri', size: 11 })
    expect((limp.getCell('H1').fill as ExcelJS.FillPattern | undefined)?.pattern).not.toBe('solid')
    expect(limp.getRow(3).height).toBe(15.6)
    // cerca a cerca: só o sentido e os lados centralizam o título
    const cerca = wb.getWorksheet('APROPRIAÇÃO CERCA A CERCA')!
    expect(cerca.getCell('A1').alignment).toEqual({ vertical: 'middle' })
    expect(cerca.getCell('G1').alignment).toMatchObject({ horizontal: 'center' })
    // limpa rodas: título em 14, linha alta, data em Calibri
    const rodas = wb.getWorksheet('LIMPA RODAS')!
    expect(rodas.getCell('A1').font).toMatchObject({ size: 14, bold: true })
    expect(rodas.getRow(1).height).toBe(38.4)
    expect(rodas.getCell('A3').font).toMatchObject({ name: 'Calibri', size: 12 })
  })

  it('reagrupa os lados numa linha e escreve fórmulas com o valor calculado', async () => {
    const linhas = linhasDaAba(
      { id: 'f2', nome: 'ROÇADA MANUAL', layout: 'area_tres_lados' },
      LANCS.filter((l) => l.frente_id === 'f2'),
      [BR060, BR452]
    )
    expect(linhas).toHaveLength(1)
    expect(linhas[0]!.lados).toEqual(['LD', 'CC', 'LE'])

    const wb = await exportar()
    expect(wb.worksheets.map((w) => w.name)).toEqual(CAD.frentes.map((f) => f.nome))
    const mec = wb.getWorksheet('ROC. MEC.')!
    expect(mec.getCell('I2').value).toBe(4)
    expect(mec.getCell('I1').value).toBe('SUL - LD')
    // km digitado decrescente (193 → 190) fica como foi digitado
    expect(mec.getCell('D3').value).toBe(193)
    expect(mec.getCell('E3').value).toBe(190)
    expect(mec.getCell('F3').formula).toBe('(D3-E3)*1000')
    expect(mec.getCell('I3').formula).toBe('(F3*I$2)/10000')
    expect((mec.getCell('L3').value as { result: number }).result).toBeCloseTo(2.4, 6)
    expect(mec.getCell('H3').value).toBe('SUL/NORTE')
    expect(mec.views[0]).toMatchObject({ state: 'frozen', ySplit: 2 })
    const man = wb.getWorksheet('ROÇADA MANUAL')!
    expect((man.getCell('M2').value as { formula: string }).formula).toBe('SUM(M3:M3)')
    expect((man.getCell('M3').value as { result: number }).result).toBeCloseTo(
      (1200 * 18) / 10000,
      6
    )
    const pat = wb.getWorksheet('CORREÇÃO DE PATOLOGIAS')!
    expect(pat.getCell('L3').formula).toBe('K3*2.4')
    expect(pat.getCell('M3').value).toBe(14.82)
    const limp = wb.getWorksheet('LIMPEZA DE DRENAGEM')!
    expect(limp.getCell('J3').value).toBe('CHUVA')
    expect(limp.getCell('H3').formula).toBe('G3-F3')
    // poda: a quantidade digitada na coluna de produção, sem fórmula; os dois lados numa linha
    expect(limp.getCell('C4').value).toBe('Poda de árvores')
    expect(limp.getCell('H4').value).toBe(3)
    expect(limp.getCell('H4').formula).toBeUndefined()
    expect(limp.getCell('I4').value).toBe('SUL/NORTE')
    expect(limp.getCell('H5').value).toBe(2)
    // o total da aba continua em km: a soma das extensões, sem as contagens
    const tot = limp.getCell('H1').value as { formula: string; result: number }
    expect(tot.formula).toBe('SUMPRODUCT(ABS(G3:G5-F3:F5))')
    expect(tot.result).toBeCloseTo(0.4 + 0.6, 6)
  })

  it('a aba de extensão sem serviço por contagem soma a coluna de produção', async () => {
    const r = await gerarPlanilhaConserva({
      obraCodigo: 'DEMO',
      contrato: { numero: '010-26' },
      frentes: [{ id: 'f3', nome: 'LIMPEZA DE DRENAGEM', layout: 'extensao' }],
      lancamentos: LANCS.filter((l) => l.frente_id === 'f3' && !l.modo_medicao),
      locais: [BR060, BR452]
    })
    const wb = await abrirPlanilhaConserva(new Uint8Array(await r.blob.arrayBuffer()))
    const tot = wb.getWorksheet('LIMPEZA DE DRENAGEM')!.getCell('H1').value as { formula: string }
    expect(tot.formula).toBe('SUM(H3:H3)')
  })

  it('ida e volta: o arquivo exportado importa os mesmos lançamentos', async () => {
    const wb = await exportar()
    const abas = lerPlanilhaConserva(wb)
    expect(abas.filter((a) => a.layout).map((a) => a.layout)).toEqual(
      CAD.frentes.map((f) => f.layout)
    )
    const mapa = sugerirMapeamento(abas, CAD)
    const r = montarImportacao(abas, CAD, mapa, { hojeISO: '2026-12-01' })
    const erros = r.lancamentos.flatMap((l) => l.erros.map((e) => `${l.aba} ${l.linha}: ${e}`))
    expect(erros).toEqual([])
    const regs = registrosDaImportacao(r, 'obra')
    expect(regs).toHaveLength(LANCS.length)
    for (const o of LANCS) {
      const achado = regs.find(
        (x) =>
          x.frente_id === o.frente_id &&
          x.lado === o.lado &&
          x.trecho_id === o.trecho_id &&
          Math.abs(
            Math.min(Number(x.posicao_inicio_m), Number(x.posicao_fim_m ?? x.posicao_inicio_m)) -
              Number(o.posicao_inicio_m)
          ) < 0.01
      )
      expect(achado, `${o.frente_id} ${o.lado}`).toBeTruthy()
      if (o.largura_m) expect(Number(achado!.largura_m)).toBeCloseTo(o.largura_m, 6)
      if (o.equipamento) expect(achado!.equipamento_id).toBe('t3')
      if (o.equipe) expect(achado!.equipe_id).toBe(o.equipe === 'EQ.01' ? 'e1' : 'e5')
    }
    const remendo = regs.find((x) => x.frente_id === 'f4')!
    expect(remendo).toMatchObject({
      comprimento_m: 4.2,
      largura_m: 1.9,
      espessura_m: 0.05,
      faixa: '3° FAIXA',
      lado: 'LE'
    })
    expect((remendo.materiais as { quantidade: number }[])[0]!.quantidade).toBe(14.82)
    expect(regs.find((x) => x.frente_id === 'f3' && x.lado === 'CC')!.chuva).toBe(true)
    // poda: a quantidade volta da coluna de produção (3 em cada lado, 2 no canteiro), sem o aviso de 1 un
    expect(
      regs
        .filter((x) => x.item_orcamentario_id === 's-poda')
        .map((x) => [x.lado, x.quantidade, x.posicao_inicio_m, x.posicao_fim_m])
    ).toEqual([
      ['LD', 3, 8000, 8000],
      ['LE', 3, 8000, 8000],
      ['CC', 2, 9000, 9600]
    ])
    const podas = r.lancamentos.filter((l) => l.servico === 'Poda de árvores')
    expect(podas.flatMap((l) => l.avisos).join(' ')).not.toMatch(/uma ocorrência por linha/)
    expect(podas[0]!.medida).toBe('3 un')
    expect(regs.find((x) => x.frente_id === 'f7')!.quantidade).toBe(4)
    expect(regs.find((x) => x.frente_id === 'f5')).toMatchObject({
      quantidade: 1,
      comprimento_m: 80
    })
    // os totais da planilha exportada batem com o recalculado
    for (const t of r.totais) expect(t.totalInfraWork, t.aba).toBeCloseTo(t.totalPlanilha, 4)
  })
})

// ── problemas da planilha de produção ────────────────────────────────────────────────────────────────────────

async function planilhaCliente(): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  const mec = wb.addWorksheet('ROC. MEC.')
  mec.addRow([
    'Data',
    'DESCRIÇÃO',
    'BR',
    'KM INICIAL',
    'KM FINAL',
    'Metragem',
    'Largura',
    'SENTIDO',
    'SUL - LD ',
    'CANTEIRO C.',
    'NORTE - LE',
    'TOTAL DE ROÇADA',
    'OBS'
  ])
  mec.addRow([null, null, null, null, null, null, null, null, 4, null, 4])
  mec.addRow([
    new Date(Date.UTC(2026, 4, 20)),
    'ROÇADA MEC.',
    60,
    '257,000',
    '265,000',
    { formula: '(E3-D3)*1000', result: 8000 },
    9.8,
    'SUL',
    { formula: '(F3*I2)/10000', result: 3.2 },
    null,
    null,
    { formula: 'SUM(I3:K3)', result: 3.2 }
  ])
  // data só na primeira linha do dia; dois lados na mesma linha; fórmula do lado norte apontando para célula vazia
  mec.addRow([
    null,
    'EQ. 05',
    60,
    246,
    251,
    { formula: '(E4-D4)*1000', result: 5000 },
    null,
    'NORTE/SUL',
    { formula: '(F4*I2)/10000', result: 2 },
    null,
    { formula: '(F4*K9)/10000', result: 0 },
    { formula: 'SUM(I4:K4)', result: 2 }
  ])
  // ano digitado errado
  mec.addRow([new Date(Date.UTC(2002, 8, 14)), 'TP 03', 60, 200, 201, null, null, 'NORTE'])
  const eq4 = wb.addWorksheet('ROC. MAN EQ.04')
  eq4.getCell('B2').value = 'Data'
  eq4.getCell('C2').value = 'Localização'
  eq4.mergeCells('C2:G2')
  eq4.getCell('H2').value = 'Pista'
  eq4.getCell('I2').value = 'SUL'
  eq4.getCell('J2').value = 'C. CENTRAL'
  eq4.getCell('K2').value = 'NORTE'
  eq4.getCell('L2').value = 'AREA'
  eq4.getCell('M2').value = 'Observação'
  eq4.getCell('C3').value = 'Equipe'
  eq4.getCell('D3').value = 'Rodovia'
  eq4.getCell('E3').value = 'Sentido'
  eq4.getCell('F3').value = 'Km'
  eq4.getCell('G3').value = 'Km'
  eq4.getCell('H3').value = 'Km Total'
  eq4.getCell('F4').value = 'Inicial'
  eq4.getCell('G4').value = 'Final'
  const r5 = eq4.getRow(5)
  r5.values = [
    null,
    new Date(Date.UTC(2026, 10, 3)),
    'EQ.01',
    60,
    'NORTE',
    337,
    338.1,
    { formula: 'G5-F5', result: 1.1 },
    null,
    null,
    10,
    { formula: '(H5*K5)/10000', result: 0.0011 },
    'CHUVA'
  ]
  const buf = await wb.xlsx.writeBuffer()
  return abrirPlanilhaConserva(new Uint8Array(buf as ArrayBuffer))
}

describe('importar a planilha de produção', () => {
  it('mostra cada problema conhecido na prévia', async () => {
    const wb = await planilhaCliente()
    const abas = lerPlanilhaConserva(wb)
    const mec = abas.find((a) => a.nome === 'ROC. MEC.')!
    expect(mec.layout).toBe('area_lado')
    expect(mec.larguraLinha2).toEqual({ LD: 4, LE: 4 })
    expect(mec.avisos.join(' ')).toMatch(/Linha 2: larguras dos lados/)
    const eq4 = abas.find((a) => a.nome === 'ROC. MAN EQ.04')!
    expect(eq4.layout).toBe('area_tres_lados')
    expect(eq4.cabecalhoEmLinhas).toBe(3)

    const cad: CadastroImportacao = {
      ...CAD,
      frentes: [CAD.frentes[0]!, { ...CAD.frentes[1]!, id: 'f8', nome: 'ROC. MAN EQ.04' }]
    }
    const mapa = sugerirMapeamento(abas, cad)
    expect(mapa.abas).toEqual({ 'ROC. MEC.': 'f1', 'ROC. MAN EQ.04': 'f8' })
    const r = montarImportacao(abas, cad, mapa, { hojeISO: '2026-12-01' })
    const da = (linha: number, aba = 'ROC. MEC.'): typeof r.lancamentos =>
      r.lancamentos.filter((l) => l.aba === aba && l.linha === linha)
    // km em texto e largura da coluna que não entra no lado
    expect(da(3)[0]!.avisos.join(' ')).toMatch(/Km em texto \("257,000"\): lido como 257/)
    expect(da(3)[0]!.avisos.join(' ')).toMatch(/Largura 9,8 m na coluna Largura não entra no lado/)
    // "ROÇADA MEC." não é equipe cadastrada: a frente por equipamento recusa sem trator nem equipe
    expect(da(3)[0]!.erros.join(' ')).toMatch(
      /lança por equipamento: a linha não tem trator nem equipe/
    )
    // data preenchida para baixo, dois lados, nome fora do padrão, fórmula errada da planilha
    const l4 = da(4)
    expect(l4.map((x) => x.lado)).toEqual(['LD', 'LE'])
    expect(l4[0]!.avisos.join(' ')).toMatch(
      /Data em branco: vale a da linha de cima \(20\/05\/2026\)/
    )
    expect(l4[0]!.avisos.join(' ')).toMatch(/"EQ\. 05" lido como "EQ\.05"/)
    expect(l4[1]!.avisos.join(' ')).toMatch(/A planilha dá 0 ha; o sistema calcula 2 ha/)
    expect(l4[0]!.registro).toMatchObject({
      equipe_id: 'e5',
      equipamento_id: null,
      data: '2026-05-20'
    })
    // ano errado
    expect(da(5)[0]!.erros.join(' ')).toMatch(/Ano 2002 diferente do resto da aba \(2026\)/)
    // a área da aba EQ.04 não converte km em metros: o InfraWork recalcula
    const e = da(5, 'ROC. MAN EQ.04')
    expect(e).toHaveLength(1)
    expect(e[0]!.lado).toBe('LE')
    expect(e[0]!.quantidadeAba).toBeCloseTo(1.1, 6)
    expect(e[0]!.avisos.join(' ')).toMatch(/usa o km sem converter em metros/)
    expect(e[0]!.registro!.chuva).toBe(true)
    expect(r.avisosGerais.join(' ')).toMatch(
      /o nome fala em EQ\.04, mas os lançamentos são de EQ\.01/
    )
  })
})

describe('serviço por contagem na aba de extensão', () => {
  it('sem a quantidade digitada (a coluna de produção com a fórmula do km), uma ocorrência por linha', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('LIMPEZA DE DRENAGEM')
    ws.getCell('H1').value = { formula: 'SUM(H3:H4)', result: 0.6 }
    ws.getRow(2).values = [
      null,
      'Data',
      'DESCRIÇÃO',
      'EQUIPE',
      'BR',
      'KM INICIAL',
      'KM FINAL',
      'PRODUÇÃO KM',
      'SENTIDO',
      'OBS:'
    ]
    ws.getRow(3).values = [
      null,
      new Date(Date.UTC(2026, 9, 6)),
      'Reparo na drenagem',
      'EQ.05',
      60,
      179.5,
      180.1,
      { formula: 'G3-F3', result: 0.6 },
      'SUL',
      'TRO'
    ]
    ws.getRow(4).values = [
      null,
      new Date(Date.UTC(2026, 9, 7)),
      'Poda de árvores',
      'EQ.05',
      60,
      201,
      201,
      { formula: 'G4-F4', result: 0 },
      'SUL/NORTE'
    ]
    const buf = await wb.xlsx.writeBuffer()
    const abas = lerPlanilhaConserva(
      await abrirPlanilhaConserva(new Uint8Array(buf as ArrayBuffer))
    )
    expect(abas[0]!.linhas.map((l) => l.producaoDigitada)).toEqual([null, null])
    const f3: FrenteCadastro = {
      ...LIMPEZA,
      servicos: [...LIMPEZA.servicos, contado('s-reparo', 'Reparo na drenagem')]
    }
    const cad: CadastroImportacao = { ...CAD, frentes: [f3] }
    const r = montarImportacao(abas, cad, sugerirMapeamento(abas, cad), { hojeISO: '2026-12-01' })
    expect(r.lancamentos.flatMap((l) => l.erros)).toEqual([])
    const reparo = r.lancamentos.filter((l) => l.linha === 3)
    expect(reparo.map((l) => l.registro!.quantidade)).toEqual([1])
    expect(reparo[0]!.avisos.join(' ')).toMatch(/uma ocorrência por linha \(1 un\)/)
    const poda = r.lancamentos.filter((l) => l.linha === 4)
    expect(poda.map((l) => [l.lado, l.registro!.quantidade])).toEqual([
      ['LD', 1],
      ['LE', 1]
    ])
    // o total da aba é o da planilha (a extensão dos km), não muda pela contagem
    expect(r.totais[0]).toMatchObject({ totalPlanilha: 0.6, totalInfraWork: 0.6 })
  })
})
