/**
 * Planilha de demandas do cliente: colunas pelo cabeçalho, sentido → lado, datas e números, as fotos dentro da célula
 * (cadeia metadata → richData do Excel) e as flutuantes, a prévia (agrupamento pelo número, local, lado, km, prazo,
 * demanda que já existe, item já respondido) e a resposta exportada lida de volta (ida e volta).
 *
 * A planilha real do fiscal entra só com DEMANDAS_XLSX_REAL=<caminho do .xlsx> (não fica no repositório).
 */
import { existsSync, readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  campoDoTitulo,
  dataDoSerial,
  ladoDoSentido,
  momentoDaCelula,
  numeroDaCelula,
  textoDoKmDemanda
} from './colunas'
import {
  colunasDaResposta,
  gerarRespostaDemandas,
  nomeDaResposta,
  type ItemResposta
} from './exportar'
import { lerPlanilhaDemandas, tamanhoDaImagem, type PlanilhaDemandas } from './ler'
import {
  OBS_ATENDIDO_ANTES,
  distribuirPelaBase,
  fotosParaEnviar,
  loteDaPrevia,
  montarPrevia,
  servicosDoItem,
  sugerirMapa,
  sugerirServico,
  trocarEquipe,
  type CadastroDemandas
} from './montar'

// ── Imagens de teste ───────────────────────────────────────────────────────────────────────────────────────

/** PNG mínimo com o tamanho no cabeçalho (o conteúdo não importa para o leitor nem para a exportação). */
function png(largura: number, altura: number, marca = 0): Uint8Array {
  const b = new Uint8Array(8 + 25 + 12 + 1)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  const dv = new DataView(b.buffer)
  dv.setUint32(8, 13)
  b.set([0x49, 0x48, 0x44, 0x52], 12)
  dv.setUint32(16, largura)
  dv.setUint32(20, altura)
  b.set([8, 6, 0, 0, 0], 24)
  dv.setUint32(33, 0)
  b.set([0x49, 0x45, 0x4e, 0x44], 37)
  b[45] = marca
  return b
}

const JPEG_1X1 = Uint8Array.from(
  Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
    'base64'
  )
)

// ── Planilha montada à mão, com as fotos dentro da célula (como o Excel 365 grava) ─────────────────────────

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

interface CelulaTeste {
  ref: string
  v?: string | number
  /** índice da foto (0-based em `imagens`), gravada dentro da célula */
  img?: number
}

async function planilhaComFotosNaCelula(
  abas: { nome: string; celulas: CelulaTeste[] }[],
  imagens: Uint8Array[]
): Promise<Uint8Array> {
  const zip = new JSZip()
  const textos: string[] = []
  const idTexto = (s: string): number => {
    const i = textos.indexOf(s)
    if (i >= 0) return i
    textos.push(s)
    return textos.length - 1
  }
  // cada célula com foto ganha um vm (1-based) → bk → rv → rel → imagem
  const vms: number[] = []
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="xml" ContentType="application/xml"/></Types>'
  )
  abas.forEach((a, i) => {
    const porLinha = new Map<number, CelulaTeste[]>()
    for (const c of a.celulas) {
      const n = Number(/\d+/.exec(c.ref)![0])
      porLinha.set(n, [...(porLinha.get(n) ?? []), c])
    }
    const linhas = [...porLinha.entries()]
      .sort((x, y) => x[0] - y[0])
      .map(([n, cs]) => {
        const cels = cs
          .map((c) => {
            if (c.img != null) {
              vms.push(c.img)
              return `<c r="${c.ref}" t="e" vm="${vms.length}"><v>#VALUE!</v></c>`
            }
            if (typeof c.v === 'number') return `<c r="${c.ref}"><v>${c.v}</v></c>`
            return `<c r="${c.ref}" t="s"><v>${idTexto(c.v ?? '')}</v></c>`
          })
          .join('')
        return `<row r="${n}">${cels}</row>`
      })
      .join('')
    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${linhas}</sheetData></worksheet>`
    )
  })
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${abas
      .map((a, i) => `<sheet name="${esc(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join('')}</sheets></workbook>`
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join(
        ''
      )}<Relationship Id="rId90" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`
  )
  zip.file(
    'xl/sharedStrings.xml',
    `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${textos
      .map((t) => `<si><t>${esc(t)}</t></si>`)
      .join('')}</sst>`
  )
  // metadata: um bk por vm (rc v = índice do bk em futureMetadata), cada bk futuro aponta o rv de mesmo índice
  zip.file(
    'xl/metadata.xml',
    `<?xml version="1.0"?><metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xlrd="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata"><metadataTypes count="1"><metadataType name="XLRICHVALUE"/></metadataTypes><futureMetadata name="XLRICHVALUE" count="${vms.length}">${vms
      .map((_, i) => `<bk><extLst><ext uri="{x}"><xlrd:rvb i="${i}"/></ext></extLst></bk>`)
      .join('')}</futureMetadata><valueMetadata count="${vms.length}">${vms
      .map((_, i) => `<bk><rc t="1" v="${i}"/></bk>`)
      .join('')}</valueMetadata></metadata>`
  )
  // a estrutura põe o identificador da imagem na SEGUNDA posição (o leitor não pode supor a primeira)
  zip.file(
    'xl/richData/rdrichvaluestructure.xml',
    '<?xml version="1.0"?><rvStructures xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="1"><s t="_localImage"><k n="CalcOrigin" t="i"/><k n="_rvRel:LocalImageIdentifier" t="i"/></s></rvStructures>'
  )
  zip.file(
    'xl/richData/rdrichvalue.xml',
    `<?xml version="1.0"?><rvData xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="${vms.length}">${vms
      .map((img) => `<rv s="0"><v>5</v><v>${img}</v></rv>`)
      .join('')}</rvData>`
  )
  zip.file(
    'xl/richData/richValueRel.xml',
    `<?xml version="1.0"?><richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${imagens
      .map((_, i) => `<rel r:id="rId${i + 1}"/>`)
      .join('')}</richValueRels>`
  )
  zip.file(
    'xl/richData/_rels/richValueRel.xml.rels',
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${imagens
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${i + 1}.png"/>`
      )
      .join('')}</Relationships>`
  )
  imagens.forEach((b, i) => zip.file(`xl/media/image${i + 1}.png`, b))
  return zip.generateAsync({ type: 'uint8array' })
}

/** Duas abas no formato do fiscal: a de placas (TIPO e DIMENSÃO, sem km final) e a de roçada (km final). */
async function planilhaDoFiscal(): Promise<{ arquivo: Uint8Array; imagens: Uint8Array[] }> {
  const imagens = [
    png(295, 417, 1),
    png(1920, 1080, 2),
    png(300, 400, 3),
    png(640, 480, 4),
    png(10, 10, 5)
  ]
  const arquivo = await planilhaComFotosNaCelula(
    [
      {
        nome: 'Equipe EPS',
        celulas: [
          ...[
            'RODOVIA',
            'SENTIDO',
            'KM INICIAL',
            'ELEMENTO',
            'AÇÃO',
            'EVIDÊNCIA',
            'TIPO',
            'DIMENSÃO',
            'CORREÇÃO',
            'Nº TRO',
            'DATA LIMITE'
          ].map((v, i) => ({ ref: `${'ABCDEFGHIJK'[i]}1`, v })),
          { ref: 'A2', v: 'BR 452' },
          { ref: 'B2', v: 'OESTE' },
          { ref: 'C2', v: 187.9 },
          { ref: 'D2', v: 'PLACA' },
          { ref: 'E2', v: 'REMOVER' },
          { ref: 'F2', img: 0 },
          { ref: 'I2', img: 1 },
          { ref: 'J2', v: 23112026 },
          { ref: 'K2', v: 46325 },
          { ref: 'A3', v: 'BR 452' },
          { ref: 'B3', v: 'CC' },
          { ref: 'C3', v: 184.65 },
          { ref: 'D3', v: 'PLACA' },
          { ref: 'E3', v: 'SUBSTITUIÇÃO' },
          { ref: 'F3', img: 2 },
          { ref: 'G3', v: 'PARE' },
          { ref: 'H3', v: '0,60 m' },
          { ref: 'J3', v: 22702026 },
          { ref: 'K3', v: 46346 },
          // linha com o sentido que não consta e a rodovia sem local
          { ref: 'A4', v: 'BR 999' },
          { ref: 'B4', v: 'NÃO CONSTA' },
          { ref: 'C4', v: 82 },
          { ref: 'D4', v: 'DEPRESSÃO' },
          { ref: 'J4', v: 22702026 },
          { ref: 'K4', v: 46346 }
        ]
      },
      {
        nome: 'Equipe Roçada',
        celulas: [
          ...[
            'RODOVIA',
            'SENTIDO',
            'KM INICIAL',
            'KM FINAL',
            'ELEMENTO',
            'AÇÃO',
            'EVIDÊNCIA',
            'CORREÇÃO',
            'Nº TRO',
            'DATA LIMITE'
          ].map((v, i) => ({ ref: `${'ABCDEFGHIJ'[i]}1`, v })),
          { ref: 'A2', v: 'BR 452' },
          { ref: 'B2', v: 'LESTE' },
          { ref: 'C2', v: 196 },
          { ref: 'D2', v: 197 },
          { ref: 'E2', v: 'VEGETAÇÃO ALTA' },
          { ref: 'F2', v: 'ROÇAR' },
          { ref: 'G2', img: 3 },
          // a mesma mídia em duas células (o Excel reaproveita a foto repetida)
          { ref: 'H2', img: 1 },
          { ref: 'I2', v: 23112026 },
          { ref: 'J2', v: '11/11/2026' },
          // linha sem número: recusada
          { ref: 'A3', v: 'BR 452' },
          { ref: 'B3', v: 'SUL' },
          { ref: 'C3', v: 40.1 },
          { ref: 'E3', v: 'VEGETAÇÃO ALTA' },
          { ref: 'G3', img: 4 }
        ]
      }
    ],
    imagens
  )
  return { arquivo, imagens }
}

const CADASTRO: CadastroDemandas = {
  tipos: [
    { id: 't-tro', nome: 'TRO', ativo: true },
    { id: 't-rta', nome: 'RTA', ativo: true }
  ],
  locais: [
    {
      id: 'l-452',
      nome: 'BR-452',
      tipo: 'eixo',
      comprimento_m: 197000,
      unidade_espaco_padrao: 'km',
      marcador_valor_inicial: 0,
      geometry_sentido: 'natural',
      lado_rotulos: { LD: 'Leste', LE: 'Oeste', CC: 'Canteiro C.' }
    },
    {
      id: 'l-060',
      nome: 'BR-060',
      tipo: 'eixo',
      comprimento_m: 230000,
      unidade_espaco_padrao: 'km',
      marcador_valor_inicial: 164,
      geometry_sentido: 'natural',
      lado_rotulos: { LD: 'Sul', LE: 'Norte' }
    }
  ],
  equipes: [
    { id: 'e-eps', nome: 'Equipe EPS' },
    { id: 'e-roc', nome: 'Roçada' }
  ],
  frentes: [{ id: 'f-roc', nome: 'Roçada mecanizada' }],
  existentes: [{ id: 'd-velha', tipo_id: 't-tro', numero: '22702026' }]
}

// ── Testes ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('colunas e valores da planilha de demandas', () => {
  it('reconhece as colunas pelo cabeçalho (com e sem acento, Nº de qualquer tipo)', () => {
    expect(campoDoTitulo('RODOVIA')).toBe('rodovia')
    expect(campoDoTitulo('KM INICIAL')).toBe('km_inicial')
    expect(campoDoTitulo('Km final')).toBe('km_final')
    expect(campoDoTitulo('AÇÃO')).toBe('acao')
    expect(campoDoTitulo('EVIDÊNCIA')).toBe('evidencia')
    expect(campoDoTitulo('CORREÇÃO')).toBe('correcao')
    expect(campoDoTitulo('Nº TRO')).toBe('numero')
    expect(campoDoTitulo('N° RTA')).toBe('numero')
    expect(campoDoTitulo('Número')).toBe('numero')
    expect(campoDoTitulo('DATA LIMITE')).toBe('prazo')
    expect(campoDoTitulo('TIPO')).toBe('extra')
    expect(campoDoTitulo('DIMENSÃO')).toBe('extra')
    expect(campoDoTitulo('TIPO DE DEMANDA')).toBe('tipo_demanda')
    expect(campoDoTitulo('  ')).toBeNull()
  })

  it('sentido → lado: LESTE/SUL = LD, OESTE/NORTE = LE, CC/C. CENTRAL/CANTEIRO = CC, "não consta" = sem lado', () => {
    const lado = (t: string | null, r?: Parameters<typeof ladoDoSentido>[1]): unknown => {
      const x = ladoDoSentido(t, r)
      return x.lado ?? x.situacao
    }
    expect(lado('LESTE')).toBe('LD')
    expect(lado('Sul')).toBe('LD')
    expect(lado('OESTE')).toBe('LE')
    expect(lado('NORTE')).toBe('LE')
    expect(lado('CC')).toBe('CC')
    expect(lado('C. CENTRAL')).toBe('CC')
    expect(lado('CANTEIRO')).toBe('CC')
    expect(lado('Canteiro central')).toBe('CC')
    expect(lado('NÃO CONSTA')).toBe('sem_lado')
    expect(lado('não informado')).toBe('sem_lado')
    expect(lado('-')).toBe('sem_lado')
    expect(lado('')).toBe('vazio')
    expect(lado(null)).toBe('vazio')
    expect(lado('NORTE/SUL')).toBe('varios')
    expect(lado('PISTA X')).toBe('desconhecido')
    // o nome do lado no local vale primeiro
    expect(lado('Pista de cima', { LD: 'Pista de cima', LE: 'Pista de baixo' })).toBe('LD')
  })

  it('data limite: número de série do Excel, DD/MM/AAAA, com hora e inválida', () => {
    expect(dataDoSerial(46325)).toEqual({ dia: '2026-10-30', hora: null })
    expect(momentoDaCelula(46325)).toEqual({ valor: '2026-10-30', invalido: false })
    expect(momentoDaCelula(46325.5)).toEqual({
      valor: '2026-10-30T12:00:00-03:00',
      invalido: false
    })
    expect(momentoDaCelula('30/10/2026')).toEqual({ valor: '2026-10-30', invalido: false })
    expect(momentoDaCelula('30/10/26 14:30')).toEqual({
      valor: '2026-10-30T14:30:00-03:00',
      invalido: false
    })
    expect(momentoDaCelula('2026-11-20')).toEqual({ valor: '2026-11-20', invalido: false })
    expect(momentoDaCelula('31/02/2026').invalido).toBe(true)
    expect(momentoDaCelula(null)).toEqual({ valor: null, invalido: false })
  })

  it('número da demanda e texto do km', () => {
    expect(numeroDaCelula(23112026)).toBe('23112026')
    expect(numeroDaCelula(' TRO-12 ')).toBe('TRO-12')
    expect(numeroDaCelula(null)).toBeNull()
    expect(textoDoKmDemanda(187.9, null)).toBe('187,9')
    expect(textoDoKmDemanda(196, 197)).toBe('196 a 197')
    expect(textoDoKmDemanda(null, null)).toBeNull()
  })

  it('tamanho da imagem pelo cabeçalho (PNG e JPEG)', () => {
    expect(tamanhoDaImagem(png(295, 417))).toEqual({ largura: 295, altura: 417 })
    expect(tamanhoDaImagem(JPEG_1X1)).toEqual({ largura: 1, altura: 1 })
  })
})

describe('leitor da planilha do fiscal (fotos dentro da célula)', () => {
  it('liga cada foto à célula pela cadeia metadata → richData, nas colunas EVIDÊNCIA e CORREÇÃO', async () => {
    const { arquivo, imagens } = await planilhaDoFiscal()
    const p = await lerPlanilhaDemandas(arquivo)
    expect(p.abas.map((a) => [a.nome, a.cabecalho, a.linhas.length])).toEqual([
      ['Equipe EPS', 1, 3],
      ['Equipe Roçada', 1, 2]
    ])
    const [eps, roc] = p.abas
    expect(eps!.colunas.map((c) => c.campo)).toEqual([
      'rodovia',
      'sentido',
      'km_inicial',
      'elemento',
      'acao',
      'evidencia',
      'extra',
      'extra',
      'correcao',
      'numero',
      'prazo'
    ])
    const l2 = eps!.linhas[0]!
    expect(l2.linha).toBe(2)
    expect(l2.valores).toMatchObject({
      rodovia: 'BR 452',
      sentido: 'OESTE',
      km_inicial: 187.9,
      numero: 23112026,
      prazo: 46325
    })
    expect(l2.evidencias.map((f) => f.caminho)).toEqual(['xl/media/image1.png'])
    expect(l2.correcoes.map((f) => f.caminho)).toEqual(['xl/media/image2.png'])
    expect(eps!.linhas[1]!.extras).toEqual([
      { titulo: 'TIPO', valor: 'PARE' },
      { titulo: 'DIMENSÃO', valor: '0,60 m' }
    ])
    expect(eps!.linhas[1]!.correcoes).toEqual([])
    // a mesma mídia em duas células
    expect(roc!.linhas[0]!.correcoes.map((f) => f.caminho)).toEqual(['xl/media/image2.png'])
    expect(roc!.linhas[0]!.evidencias.map((f) => f.caminho)).toEqual(['xl/media/image4.png'])
    // os bytes são os da mídia
    expect(await p.lerFoto('xl/media/image3.png')).toEqual(imagens[2])
  })

  it('aba sem as colunas de demanda fica de fora', async () => {
    const arquivo = await planilhaComFotosNaCelula(
      [
        {
          nome: 'Resumo',
          celulas: [
            { ref: 'A1', v: 'Total' },
            { ref: 'B1', v: 3 }
          ]
        }
      ],
      []
    )
    const p = await lerPlanilhaDemandas(arquivo)
    expect(p.abas[0]!.cabecalho).toBeNull()
  })
})

describe('prévia e lote da importação', () => {
  it('agrupa pelo número entre abas, associa local e grupo, lê lado, km e prazo; a que já existe fica de fora', async () => {
    const { arquivo } = await planilhaDoFiscal()
    const p = await lerPlanilhaDemandas(arquivo)
    const mapa = sugerirMapa(p, CADASTRO, '2026-10-27T08:00')
    expect(mapa.tipoId).toBe('t-tro')
    expect(mapa.locais).toEqual({ 'br 452': 'l-452', 'br 999': null })
    // a aba sugere a equipe de cada item; sem organograma, o serviço sai do texto (aqui, nenhum casa)
    expect(mapa.itens['Equipe EPS!2']).toMatchObject({ equipe_id: 'e-eps', frente_id: null })
    expect(mapa.itens['Equipe Roçada!2']).toMatchObject({ equipe_id: 'e-roc', frente_id: null })
    mapa.origem = 'Fiscal'

    const pr = montarPrevia(p, CADASTRO, mapa)
    expect(pr.demandas.map((d) => [d.numero, d.itens.length, d.existente])).toEqual([
      ['23112026', 2, null],
      ['22702026', 2, 'd-velha']
    ])
    expect(pr.recusados.map((r) => [r.aba, r.linha, r.erros])).toEqual([
      ['Equipe Roçada', 3, ['Sem o número da demanda']]
    ])
    const [d1] = pr.demandas
    const [i1, i2] = d1!.itens
    expect(i1).toMatchObject({
      grupo: 'Equipe EPS',
      trecho_id: 'l-452',
      lados: ['LE'],
      lado_texto: 'OESTE',
      km_inicial: 187.9,
      km_final: null,
      km_texto: '187,9',
      prazo_em: '2026-10-30',
      equipe_id: 'e-eps'
    })
    expect(i2).toMatchObject({
      grupo: 'Equipe Roçada',
      lados: ['LD'],
      km_texto: '196 a 197',
      prazo_em: '2026-11-11',
      equipe_id: 'e-roc'
    })
    expect(d1!.prazo).toBe('2026-10-30')
    // TIPO e DIMENSÃO viram extras e detalhe
    const placa = pr.demandas[1]!.itens[0]!
    expect(placa.extras).toEqual({ TIPO: 'PARE', DIMENSÃO: '0,60 m' })
    expect(placa.detalhe).toBe('Tipo: PARE · Dimensão: 0,60 m')
    expect(placa.lados).toEqual(['CC'])
    // rodovia sem local: sem lado nem posição, com o texto
    const semLocal = pr.demandas[1]!.itens[1]!
    expect(semLocal).toMatchObject({
      trecho_id: null,
      lados: [],
      lado_texto: 'NÃO CONSTA',
      km_texto: '82'
    })
    expect(semLocal.avisos.join()).toMatch(/BR 999.*sem local/)

    // só as fotos das demandas novas sobem; o item com correção entra atendido na chegada
    const envio = fotosParaEnviar(pr)
    expect(envio.map((f) => [f.chave, f.foto.caminho])).toEqual([
      ['Equipe EPS!2!evidencia!0', 'xl/media/image1.png'],
      ['Equipe EPS!2!correcao!0', 'xl/media/image2.png'],
      ['Equipe Roçada!2!evidencia!0', 'xl/media/image4.png'],
      ['Equipe Roçada!2!correcao!0', 'xl/media/image2.png']
    ])
    const enviadas = new Map(
      envio.map((f, i) => [f.chave, { storage_key: `e/o/demanda/${i}.jpg` }])
    )
    const lote = loteDaPrevia(pr, mapa, 'TRO 27-10.xlsx', enviadas)
    expect(lote.existentes).toBe('ignorar')
    expect(lote.demandas).toHaveLength(1)
    const [dl] = lote.demandas
    expect(dl).toMatchObject({
      tipo_id: 't-tro',
      numero: '23112026',
      origem: 'Fiscal',
      recebida_em: '2026-10-27T08:00:00-03:00'
    })
    expect(dl!.itens![0]).toMatchObject({
      situacao: 'atendido',
      atendido_em: '2026-10-27T08:00:00-03:00',
      obs_atendimento: OBS_ATENDIDO_ANTES,
      evidencias: [{ storage_key: 'e/o/demanda/0.jpg' }],
      correcoes: [{ storage_key: 'e/o/demanda/1.jpg' }],
      km_inicial: 187.9,
      trecho_id: 'l-452',
      lados: ['LE'],
      item_orcamentario_id: null
    })
  })

  it('km fora do local e lado que o local não tem ficam de fora do item, com aviso', async () => {
    const arquivo = await planilhaComFotosNaCelula(
      [
        {
          nome: 'Equipe X',
          celulas: [
            ...['RODOVIA', 'SENTIDO', 'KM INICIAL', 'ELEMENTO', 'Nº TRO'].map((v, i) => ({
              ref: `${'ABCDE'[i]}1`,
              v
            })),
            { ref: 'A2', v: 'BR-060' },
            { ref: 'B2', v: 'CANTEIRO' },
            { ref: 'C2', v: 500 },
            { ref: 'D2', v: 'BURACO' },
            { ref: 'E2', v: 'T1' }
          ]
        }
      ],
      []
    )
    const p = await lerPlanilhaDemandas(arquivo)
    const pr = montarPrevia(p, CADASTRO, sugerirMapa(p, CADASTRO, '2026-10-27T08:00'))
    const it = pr.demandas[0]!.itens[0]!
    expect(it).toMatchObject({ trecho_id: 'l-060', lados: [], km_inicial: null, km_texto: '500' })
    expect(it.avisos.join(' | ')).toMatch(/não tem o lado CC.*fora do local/)
  })

  it('um item com mais de um lado é um item só; o lado que o local não tem sai, com aviso', async () => {
    const arquivo = await planilhaComFotosNaCelula(
      [
        {
          nome: 'Equipe X',
          celulas: [
            ...['RODOVIA', 'SENTIDO', 'KM INICIAL', 'ELEMENTO', 'Nº TRO'].map((v, i) => ({
              ref: `${'ABCDE'[i]}1`,
              v
            })),
            { ref: 'A2', v: 'BR-060' },
            { ref: 'B2', v: 'SUL/NORTE' },
            { ref: 'C2', v: 200 },
            { ref: 'D2', v: 'ÁRVORE' },
            { ref: 'E2', v: 'T2' },
            { ref: 'A3', v: 'BR-060' },
            { ref: 'B3', v: 'SUL/CANTEIRO' },
            { ref: 'C3', v: 201 },
            { ref: 'D3', v: 'ÁRVORE' },
            { ref: 'E3', v: 'T2' }
          ]
        }
      ],
      []
    )
    const p = await lerPlanilhaDemandas(arquivo)
    const mapa = sugerirMapa(p, CADASTRO, '2026-10-27T08:00')
    const pr = montarPrevia(p, CADASTRO, mapa)
    const [a, b] = pr.demandas[0]!.itens
    expect(a!.lados).toEqual(['LD', 'LE'])
    expect(a!.avisos).toEqual([])
    expect(b!.lados).toEqual(['LD'])
    expect(b!.avisos.join()).toMatch(/não tem o lado CC: fica de fora do item/)
    const lote = loteDaPrevia(pr, mapa, 'x.xlsx', new Map())
    expect(lote.demandas[0]!.itens!.map((i) => i.lados)).toEqual([['LD', 'LE'], ['LD']])
  })
})

describe('a quem vai cada item: equipe e serviço', () => {
  const servicos = [
    { id: 's-poda', descricao: 'Poda de árvores', unidade: 'un' },
    { id: 's-roc', descricao: 'Roçada manual', unidade: 'm²' },
    { id: 's-placa', descricao: 'Recuperação de placas', unidade: 'un' },
    { id: 's-def', descricao: 'Recuperação de defensas', unidade: 'm' }
  ]
  const frentes = [
    {
      id: 'f-man',
      nome: 'ROÇADA MANUAL',
      servicos: [
        { item_orcamentario_id: 's-roc', rotulo: null },
        { item_orcamentario_id: 's-poda', rotulo: 'Poda' }
      ]
    },
    { id: 'f-civ', nome: 'CIVIL', servicos: [{ item_orcamentario_id: 's-placa', rotulo: null }] },
    {
      id: 'f-mul',
      nome: 'MULTIFUNCIONAL',
      servicos: [
        { item_orcamentario_id: 's-placa', rotulo: null },
        { item_orcamentario_id: 's-def', rotulo: null }
      ]
    }
  ]
  const equipes = [
    { id: 'm1', nome: 'ROÇADA MANUAL 01', frente_id: 'f-man', base: 'BR-060' },
    { id: 'm2', nome: 'ROÇADA MANUAL 02', frente_id: 'f-man', base: 'BR-452' },
    { id: 'c1', nome: 'CIVIL 01', frente_id: 'f-civ', base: null },
    { id: 'u1', nome: 'MULTIFUNCIONAL 01', frente_id: 'f-mul', base: null }
  ]
  const cad: CadastroDemandas = { ...CADASTRO, equipes, frentes, servicos, existentes: [] }

  it('as opções de serviço são as do pacote do tipo da equipe (com o rótulo do pacote)', () => {
    expect(servicosDoItem('m1', equipes, frentes, servicos)).toEqual([
      { id: 's-roc', rotulo: 'Roçada manual (m²)' },
      { id: 's-poda', rotulo: 'Poda (un)' }
    ])
    expect(servicosDoItem(null, equipes, frentes, servicos)).toHaveLength(4)
  })

  it('sugere o serviço: a única opção, ou o que divide mais palavras com o texto (sem empate)', () => {
    const op = servicosDoItem('u1', equipes, frentes, servicos)
    expect(sugerirServico('DEFENSA METÁLICA AMASSADA', op)).toBe('s-def')
    expect(sugerirServico('PLACAS SUJAS', op)).toBe('s-placa')
    expect(sugerirServico('BURACO', op)).toBeNull()
    expect(sugerirServico('RECUPERAÇÃO', op)).toBeNull()
    expect(sugerirServico('qualquer coisa', servicosDoItem('c1', equipes, frentes, servicos))).toBe(
      's-placa'
    )
  })

  it('trocar a equipe leva o tipo dela; o serviço fica se estiver no pacote novo, senão é sugerido de novo', () => {
    const a = { equipe_id: 'm1', frente_id: 'f-man', servico_id: 's-poda', pela_base: true }
    expect(trocarEquipe(a, 'm2', cad)).toEqual({
      equipe_id: 'm2',
      frente_id: 'f-man',
      servico_id: 's-poda',
      pela_base: false
    })
    expect(trocarEquipe(a, 'c1', cad)).toMatchObject({ frente_id: 'f-civ', servico_id: 's-placa' })
    expect(trocarEquipe(a, 'u1', cad, 'defensa caída')).toMatchObject({ servico_id: 's-def' })
    expect(trocarEquipe(a, null, cad)).toMatchObject({ equipe_id: null, servico_id: null })
  })

  it('aba com o nome do tipo reparte os itens pela base da equipe e já sugere o serviço; o lote leva o serviço', async () => {
    const arquivo = await planilhaComFotosNaCelula(
      [
        {
          nome: 'ROÇADA MANUAL',
          celulas: [
            ...['RODOVIA', 'SENTIDO', 'KM INICIAL', 'ELEMENTO', 'AÇÃO', 'Nº TRO'].map((v, i) => ({
              ref: `${'ABCDEF'[i]}1`,
              v
            })),
            { ref: 'A2', v: 'BR-060' },
            { ref: 'B2', v: 'SUL' },
            { ref: 'C2', v: 200 },
            { ref: 'D2', v: 'ÁRVORE' },
            { ref: 'E2', v: 'PODAR' },
            { ref: 'F2', v: 'T9' },
            { ref: 'A3', v: 'BR 452' },
            { ref: 'B3', v: 'LESTE' },
            { ref: 'C3', v: 10 },
            { ref: 'D3', v: 'MATO ALTO' },
            { ref: 'E3', v: 'ROÇAR' },
            { ref: 'F3', v: 'T9' }
          ]
        }
      ],
      []
    )
    const p = await lerPlanilhaDemandas(arquivo)
    const mapa = sugerirMapa(p, cad, '2026-10-27T08:00')
    expect(mapa.itens['ROÇADA MANUAL!2']).toEqual({
      equipe_id: 'm1',
      frente_id: 'f-man',
      servico_id: 's-poda',
      pela_base: true
    })
    expect(mapa.itens['ROÇADA MANUAL!3']).toMatchObject({ equipe_id: 'm2', servico_id: 's-roc' })
    const pr = montarPrevia(p, cad, mapa)
    expect(pr.demandas[0]!.itens.map((i) => [i.equipe_id, i.servico_id, i.equipePelaBase])).toEqual(
      [
        ['m1', 's-poda', true],
        ['m2', 's-roc', true]
      ]
    )
    const lote = loteDaPrevia(pr, mapa, 'x.xlsx', new Map())
    expect(lote.demandas[0]!.itens!.map((i) => [i.equipe_id, i.item_orcamentario_id])).toEqual([
      ['m1', 's-poda'],
      ['m2', 's-roc']
    ])
  })
})

describe('resposta no layout do fiscal (ida e volta)', () => {
  const base = (x: Partial<ItemResposta>): ItemResposta => ({
    grupo: 'Equipe EPS',
    tipo: 'TRO',
    numero: '23112026',
    ordem: 1,
    rodovia: 'BR 452',
    sentido: 'OESTE',
    km_inicial: 187.9,
    km_final: null,
    km_texto: '187,9',
    elemento: 'PLACA',
    acao: 'REMOVER',
    extras: null,
    detalhe: null,
    prazo: '2026-10-31T02:59:59+00:00',
    situacao: 'aberto',
    atendido_em: null,
    evidencias: [],
    correcoes: [],
    ...x
  })

  it('uma aba por grupo, as colunas do pedido, as fotos sobre EVIDÊNCIA e CORREÇÃO e a situação no fim', async () => {
    const ev1 = png(295, 417, 11)
    const co1 = png(1920, 1080, 12)
    const ev2 = png(300, 400, 13)
    const co2a = JPEG_1X1
    const co2b = png(640, 480, 14)
    const itens = [
      base({
        evidencias: [{ dados: ev1 }],
        correcoes: [{ dados: co1 }],
        situacao: 'atendido',
        atendido_em: '2026-10-29T13:30:00+00:00'
      }),
      base({
        numero: '22702026',
        ordem: 2,
        sentido: 'CC',
        km_inicial: 184.65,
        acao: 'SUBSTITUIÇÃO',
        extras: { TIPO: 'PARE', DIMENSÃO: '0,60 m' },
        detalhe: 'Tipo: PARE · Dimensão: 0,60 m',
        evidencias: [{ dados: ev2, largura: 300, altura: 400 }],
        correcoes: [{ dados: co2a }, { dados: co2b }],
        situacao: 'em_atendimento'
      }),
      base({
        grupo: 'Equipe Roçada',
        numero: '22712026',
        sentido: 'LESTE',
        km_inicial: 196,
        km_final: 197,
        elemento: 'VEGETAÇÃO ALTA',
        acao: 'ROÇAR',
        prazo: '2026-11-11T13:00:00+00:00'
      })
    ]
    const cols = colunasDaResposta(itens.slice(0, 2)).map((c) => c.titulo)
    expect(cols).toEqual([
      'RODOVIA',
      'SENTIDO',
      'KM INICIAL',
      'ELEMENTO',
      'AÇÃO',
      'EVIDÊNCIA',
      'TIPO',
      'DIMENSÃO',
      'CORREÇÃO',
      'Nº TRO',
      'DATA LIMITE',
      'SITUAÇÃO',
      'ATENDIDO EM'
    ])
    const buf = await gerarRespostaDemandas(itens)
    // o visual da planilha do fiscal: Aptos Narrow, cabeçalho branco no verde, linhas em negrito, zoom de 70%
    const visual = new ExcelJS.Workbook()
    await visual.xlsx.load(buf)
    const wsEps = visual.getWorksheet('Equipe EPS')!
    expect(wsEps.getCell('A1').font).toMatchObject({
      name: 'Aptos Narrow',
      size: 13,
      bold: true,
      color: { argb: 'FFFFFFFF' }
    })
    expect(wsEps.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF4EA72E' } })
    expect(wsEps.getCell('C2').font).toMatchObject({ name: 'Aptos Narrow', size: 11, bold: true })
    expect(wsEps.getCell('C2').numFmt).toBe('0.000')
    expect(wsEps.getCell('K2').numFmt).toBe('mm-dd-yy')
    expect(wsEps.views[0]).toMatchObject({ zoomScale: 70 })
    expect(wsEps.views[0]?.state).not.toBe('frozen')
    const volta = await lerPlanilhaDemandas(new Uint8Array(buf))
    expect(volta.abas.map((a) => [a.nome, a.linhas.length])).toEqual([
      ['Equipe EPS', 2],
      ['Equipe Roçada', 1]
    ])
    const [eps, roc] = volta.abas
    expect(roc!.colunas.map((c) => c.titulo)).toContain('KM FINAL')
    expect(eps!.colunas.map((c) => c.titulo)).not.toContain('KM FINAL')
    const l2 = eps!.linhas[0]!
    expect(l2.valores).toMatchObject({
      rodovia: 'BR 452',
      sentido: 'OESTE',
      km_inicial: 187.9,
      numero: 23112026,
      situacao: 'Atendido'
    })
    expect(momentoDaCelula(l2.valores.prazo ?? null).valor).toBe('2026-10-30')
    expect(momentoDaCelula(l2.valores.atendido_em ?? null).valor).toBe('2026-10-29T10:30:00-03:00')
    // as fotos voltam nas células certas, com os mesmos bytes
    const bytes = async (fs: { caminho: string }[]): Promise<Uint8Array[]> =>
      Promise.all(fs.map((f) => volta.lerFoto(f.caminho)))
    expect(await bytes(l2.evidencias)).toEqual([ev1])
    expect(await bytes(l2.correcoes)).toEqual([co1])
    const l3 = eps!.linhas[1]!
    expect(l3.extras).toEqual([
      { titulo: 'TIPO', valor: 'PARE' },
      { titulo: 'DIMENSÃO', valor: '0,60 m' }
    ])
    expect(await bytes(l3.evidencias)).toEqual([ev2])
    expect(await bytes(l3.correcoes)).toEqual([co2a, co2b])
    expect(l3.valores.situacao).toBe('Em atendimento')
    expect(l3.valores.atendido_em).toBeUndefined()
    const r2 = roc!.linhas[0]!
    expect(r2.valores).toMatchObject({ km_inicial: 196, km_final: 197 })
    expect(momentoDaCelula(r2.valores.prazo ?? null).valor).toBe('2026-11-11T10:00:00-03:00')
    expect(r2.evidencias).toEqual([])

    // a resposta relida entra de novo na prévia: o item com correção volta atendido
    const pr = montarPrevia(
      volta,
      { ...CADASTRO, existentes: [] },
      sugerirMapa(volta, CADASTRO, '2026-10-27T08:00')
    )
    expect(pr.demandas.map((d) => [d.numero, d.itens.length])).toEqual([
      ['23112026', 1],
      ['22702026', 1],
      ['22712026', 1]
    ])
  })

  it('tipos diferentes na mesma aba: TIPO DE DEMANDA e Nº DEMANDA; nome do arquivo', async () => {
    const cols = colunasDaResposta([base({}), base({ tipo: 'RTA', numero: 'RTA-4' })]).map(
      (c) => c.titulo
    )
    expect(cols.slice(-5)).toEqual([
      'TIPO DE DEMANDA',
      'Nº DEMANDA',
      'DATA LIMITE',
      'SITUAÇÃO',
      'ATENDIDO EM'
    ])
    expect(nomeDaResposta([{ tipo: 'TRO', numero: '23112026' }], 'CO.081', '2026-12-01')).toBe(
      'TRO 23112026.xlsx'
    )
    expect(
      nomeDaResposta(
        [
          { tipo: 'TRO', numero: '1' },
          { tipo: 'TRO', numero: '2' }
        ],
        'CO.081',
        '2026-12-01'
      )
    ).toBe('Demandas CO.081 01-12-2026.xlsx')
  })
})

const REAL = process.env.DEMANDAS_XLSX_REAL
describe.skipIf(!REAL || !existsSync(REAL))('planilha real do fiscal (DEMANDAS_XLSX_REAL)', () => {
  let p: PlanilhaDemandas
  it('4 abas, 64 itens, 83 fotos ligadas às células', async () => {
    p = await lerPlanilhaDemandas(readFileSync(REAL!))
    expect(p.abas.map((a) => [a.nome, a.linhas.length])).toEqual([
      ['Equipe EPS', 39],
      ['Equipe Roçada', 11],
      ['Equipe Multifuncional', 5],
      ['Equipe Pavimento', 9]
    ])
    const fotos = p.abas.flatMap((a) => a.linhas.flatMap((l) => [...l.evidencias, ...l.correcoes]))
    expect(fotos).toHaveLength(83)
    expect(p.abas.every((a) => a.fotosSoltas === 0)).toBe(true)
    const [eps, , , pav] = p.abas
    expect(eps!.linhas[0]!.evidencias[0]!.caminho).toBe('xl/media/image1.png')
    expect(eps!.linhas[0]!.correcoes[0]!.caminho).toBe('xl/media/image2.png')
    // a correção repetida nas linhas 3 e 5 da aba de pavimento é a mesma mídia
    expect(pav!.linhas[1]!.correcoes[0]!.caminho).toBe('xl/media/image70.png')
    expect(pav!.linhas[3]!.correcoes[0]!.caminho).toBe('xl/media/image70.png')
    const pr = montarPrevia(
      p,
      { ...CADASTRO, existentes: [] },
      sugerirMapa(p, CADASTRO, '2026-10-27T08:00')
    )
    expect(pr.demandas.map((d) => d.numero).sort()).toEqual([
      '22692026',
      '22702026',
      '22712026',
      '22732026',
      '22762026',
      '23112026',
      '23382026',
      '23392026'
    ])
    expect(pr.demandas.reduce((s, d) => s + d.itens.length, 0)).toBe(64)
    expect(pr.recusados).toEqual([])
  })
})

describe('organograma: a TRO distribuída pelo tipo de equipe', () => {
  const equipes = [
    { id: 'm1', nome: 'Roçada manual 01', frente_id: 'f-man', base: 'BR-060' },
    { id: 'm2', nome: 'Roçada manual 02', frente_id: 'f-man', base: 'BR-452' },
    { id: 'm3', nome: 'Roçada manual 03', frente_id: 'f-man', base: 'BR-452' },
    { id: 'c1', nome: 'Civil 01', frente_id: 'f-civ', base: null }
  ]
  type Item = Parameters<typeof distribuirPelaBase>[0][number]
  const item = (
    trecho_id: string | null,
    frente_id: string | null,
    equipe_id: string | null = null
  ): Item => ({ trecho_id, frente_id, equipe_id, equipePelaBase: false }) as Item

  it('vai para a equipe do tipo com base na rodovia do item, a menos carregada; sem base ali, para qualquer uma do tipo', () => {
    const itens = [
      item('l-452', 'f-man'),
      item('l-452', 'f-man'),
      item('l-452', 'f-man'),
      item('l-060', 'f-man'),
      item('l-060', 'f-civ'),
      item(null, 'f-man')
    ]
    distribuirPelaBase(itens, { equipes, locais: CADASTRO.locais })
    expect(itens.map((i) => i.equipe_id)).toEqual(['m2', 'm3', 'm2', 'm1', 'c1', 'm1'])
    expect(itens.map((i) => i.equipePelaBase)).toEqual([true, true, true, true, false, false])
  })

  it('não mexe no item que já tem equipe nem no que não tem tipo', () => {
    const itens = [item('l-452', 'f-man', 'm1'), item('l-452', null)]
    distribuirPelaBase(itens, { equipes, locais: CADASTRO.locais })
    expect(itens.map((i) => i.equipe_id)).toEqual(['m1', null])
  })
})
