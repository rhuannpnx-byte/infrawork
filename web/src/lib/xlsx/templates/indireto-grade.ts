/**
 * Planilha da composição mês a mês de um indireto analítico: o modelo para preencher e a exportação da grade são o
 * mesmo arquivo (a exportação é o modelo com os dados), para exportar, editar e importar fecharem o ciclo.
 *
 * A aba "Indireto" tem uma linha por insumo: Grupo, Código, Insumo, Unidade, Custo unitário e uma coluna por mês
 * da obra ("Mês 1 (nov/26)"…). O cabeçalho é montado na hora para os meses da grade; a leitura descarta o que está
 * entre parênteses, então o arquivo continua valendo se o plano mudar de data.
 */
import type ExcelJS from 'exceljs'
import type { GradeIndireto, InsumoIndireto } from '@/lib/indireto/grade'
import { rotuloMesPlanilha, type AncoraMeses } from '@/lib/indireto/meses'
import { RECURSO_GRUPO_LABEL, type Recurso, type RecursoGrupo } from '@/types/orcamento'
import type {
  ColumnSpec,
  ParseResult,
  ParsedRow,
  RowError,
  TemplateCtx,
  TemplateSpec
} from '../types'
import { resumoDe } from '../types'
import { buildTemplateWorkbook } from '../template-builder'
import { cellText, getSheet, headerKey, normalizeTxt, parseSheet } from '../parse-sheet'
import { GRUPO_RECURSO_ENUM } from './recursos'

export const ABA_INDIRETO = 'Indireto'

/** Uma linha da planilha (um insumo da grade). */
export interface LinhaGradeIndireto {
  row: number
  grupo: RecursoGrupo
  codigo: string | null
  nome: string
  unidade: string
  /** custo unitário da planilha: só vale para recurso novo (o existente usa o preço do cadastro) */
  preco: number | null
  /** quantidade por mês da obra (só os meses com quantidade) */
  qtd: Record<string, number>
  /** recurso do cadastro achado pelo código ou pelo grupo + nome; `null` = recurso novo */
  recurso_id: string | null
}

/** Contexto da leitura: os meses da grade, o cadastro de recursos e a grade atual (para dizer o que muda). */
export interface ContextoGradeIndireto {
  meses: number
  recursos: Pick<Recurso, 'id' | 'codigo' | 'grupo' | 'nome' | 'unidade' | 'preco_vigente'>[]
  insumosNaGrade?: Pick<InsumoIndireto, 'recurso_id'>[]
}

const chaveMes = (k: number): string => `mes_${k}`

function colLetra(n: number): string {
  let s = ''
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26))
    s = String.fromCharCode(65 + ((x - 1) % 26)) + s
  return s
}

/** Especificação da planilha para uma grade de `meses` meses. */
export function specGradeIndireto(
  meses: number,
  ancora: AncoraMeses | null,
  item?: { codigo: string; descricao: string }
): TemplateSpec {
  // colunas fixas: A Grupo, B Código, C Insumo, D Unidade, E Custo unitário; meses a partir da F
  const primeiroMes = 6
  const ultimoMes = primeiroMes + meses - 1
  const faixaMeses = (r: number): string =>
    `${colLetra(primeiroMes)}${r}:${colLetra(ultimoMes)}${r}`
  const colQtd = colLetra(ultimoMes + 1)
  const colunasMes: ColumnSpec[] = Array.from({ length: meses }, (_, i) => ({
    key: chaveMes(i + 1),
    header: rotuloMesPlanilha(i + 1, ancora),
    tipo: 'number',
    min: 0,
    width: 12,
    numFmt: '#,##0.####',
    help: `Quantidade do insumo no mês ${i + 1} da obra, na unidade do recurso (mês, h, L…). Em branco ou zero = sem quantidade.`
  }))
  return {
    fileName: item
      ? `indireto-${item.codigo.replace(/[^\w.-]+/g, '_')}-mes-a-mes.xlsx`
      : 'modelo-indireto-mes-a-mes.xlsx',
    titulo: item
      ? `Indireto mês a mês: ${item.codigo} ${item.descricao}`
      : 'Modelo de importação: indireto mês a mês',
    versao: 'indireto-grade v1',
    sheets: [
      {
        name: ABA_INDIRETO,
        blankRows: 100,
        columns: [
          {
            key: 'grupo',
            header: 'Grupo',
            required: true,
            tipo: 'enum',
            enum: GRUPO_RECURSO_ENUM,
            width: 18,
            help: 'Grupo do recurso: Administrativo, Mão de obra, Equipamento, Combustível ou Material.'
          },
          {
            key: 'codigo',
            header: 'Código',
            tipo: 'code',
            width: 14,
            help: 'Código do recurso no cadastro da obra. Com ele, a linha acha o recurso; sem ele, vale o grupo + o nome.'
          },
          {
            key: 'nome',
            header: 'Insumo',
            required: true,
            tipo: 'text',
            width: 40,
            help: 'Nome do recurso, como no cadastro (sem diferenciar acentos e maiúsculas).'
          },
          {
            key: 'unidade',
            header: 'Unidade',
            required: true,
            tipo: 'text',
            width: 10,
            help: 'Unidade do recurso: mês, h, L, un… A quantidade de cada mês está nesta unidade.'
          },
          {
            key: 'preco',
            header: 'Custo unitário (R$)',
            tipo: 'number',
            min: 0,
            width: 16,
            numFmt: '#,##0.00##',
            help: 'Só vale para recurso novo (criado pela importação). O recurso que já existe usa o preço vigente do cadastro; se o valor daqui for outro, a importação avisa.'
          },
          ...colunasMes,
          {
            key: 'total_qtd',
            header: 'Total (qtd)',
            tipo: 'number',
            width: 13,
            numFmt: '#,##0.####',
            help: 'Soma das quantidades dos meses (fórmula; a importação ignora).',
            calculada: (r) => `IF(COUNT(${faixaMeses(r)})=0,"",SUM(${faixaMeses(r)}))`
          },
          {
            key: 'total_rs',
            header: 'Total (R$)',
            tipo: 'number',
            width: 16,
            numFmt: '#,##0.00',
            help: 'Quantidade total × custo unitário (fórmula; a importação ignora). O total do item é calculado pelo sistema, mês a mês, arredondado em centavos.',
            calculada: (r) => `IF(OR(${colQtd}${r}="",E${r}=""),"",${colQtd}${r}*E${r})`
          }
        ]
      }
    ],
    instrucoes: {
      passos: [
        'Preencha a aba "Indireto", uma linha por insumo (recurso do cadastro). Não altere a linha de cabeçalho.',
        `Em cada mês da obra (Mês 1 a Mês ${meses}), informe a quantidade do insumo naquele mês, na unidade do recurso. O Mês 1 é o mês do início do plano.`,
        'Importe na tela do indireto (Orçamento › Indireto › composição mês a mês › Importar). A prévia mostra o que entra e os erros por linha antes de gravar.'
      ],
      regras: [
        'Digite números nas colunas de mês (não texto). Em branco ou zero = sem quantidade naquele mês.',
        'O custo de cada insumo vem do cadastro de recursos (preço vigente). O "Custo unitário" daqui só é usado para criar um recurso que não existe, com a opção "Criar os recursos que faltam".',
        'Cada insumo aparece uma vez: a chave da linha é o código; sem código, o grupo + o nome.',
        `A grade tem ${meses} meses: quantidade em mês além do último é recusada. Para mais meses, aumente a grade antes de importar.`,
        'As colunas Total (qtd) e Total (R$) são fórmulas de conferência e não são importadas.'
      ]
    },
    exemplo: [
      {
        sheet: ABA_INDIRETO,
        rows: [
          {
            grupo: 'Administrativo',
            codigo: 'ADM-001',
            nome: 'Engenheiro residente',
            unidade: 'mês',
            preco: 28000,
            ...mesesExemplo(meses, [1, 1, 1, 1, 1, 1])
          },
          {
            grupo: 'Mão de obra',
            codigo: 'MO-010',
            nome: 'Encarregado geral',
            unidade: 'mês',
            preco: 9800,
            ...mesesExemplo(meses, [1, 2, 2, 2, 2, 1])
          },
          {
            grupo: 'Equipamento',
            codigo: 'EQ-020',
            nome: 'Caminhonete 4x4',
            unidade: 'mês',
            preco: 9500,
            ...mesesExemplo(meses, [2, 3, 3, 3, 2, 1])
          },
          {
            grupo: 'Combustível',
            codigo: 'CB-001',
            nome: 'Óleo diesel S10',
            unidade: 'L',
            preco: 6.4,
            ...mesesExemplo(meses, [800, 1200, 1200, 1200, 800, 400])
          }
        ]
      }
    ]
  }
}

function mesesExemplo(meses: number, valores: number[]): Record<string, number> {
  const out: Record<string, number> = {}
  valores.slice(0, meses).forEach((v, i) => (out[chaveMes(i + 1)] = v))
  return out
}

/** Linhas da aba a partir da grade (exportação). */
export function linhasDaGrade(grade: GradeIndireto): Record<string, unknown>[] {
  return grade.insumos.map((i) => {
    const row: Record<string, unknown> = {
      grupo: RECURSO_GRUPO_LABEL[i.grupo as RecursoGrupo] ?? i.grupo,
      codigo: i.codigo,
      nome: i.nome,
      unidade: i.unidade,
      preco: i.preco
    }
    for (const [k, v] of Object.entries(i.qtd))
      if (Number(k) >= 1 && Number(k) <= grade.meses && v) row[chaveMes(Number(k))] = v
    return row
  })
}

/** O modelo em branco para os meses da grade. */
export function gerarModeloGradeIndireto(
  ctx: TemplateCtx,
  meses: number,
  ancora: AncoraMeses | null,
  item?: { codigo: string; descricao: string }
): Promise<Blob> {
  return buildTemplateWorkbook(specGradeIndireto(meses, ancora, item), ctx)
}

/** A grade exportada: o mesmo arquivo do modelo, já preenchido. */
export function exportarGradeIndireto(
  ctx: TemplateCtx,
  grade: GradeIndireto,
  ancora: AncoraMeses | null,
  item: { codigo: string; descricao: string }
): Promise<Blob> {
  return buildTemplateWorkbook(specGradeIndireto(grade.meses, ancora, item), ctx, {
    dados: { [ABA_INDIRETO]: linhasDaGrade(grade) }
  })
}

const QTD_MAX = 10_000_000_000

/**
 * Lê a aba "Indireto". Erros de linha: obrigatório em branco, grupo fora da lista, número inválido ou negativo,
 * quantidade em mês além do último da grade, linha repetida (mesmo código, ou mesmo grupo + nome) e nome que acha
 * mais de um recurso. Avisos: custo unitário, unidade ou grupo diferentes do cadastro (vale o cadastro).
 *
 * A ação de cada linha: `criar` (insumo que entra na grade), `atualizar` (insumo que já está na grade) ou `erro`.
 * Recurso que não existe no cadastro fica com `recurso_id: null` (motivo "recurso novo").
 */
export function parseGradeIndireto(
  wb: ExcelJS.Workbook,
  ctx: ContextoGradeIndireto
): ParseResult<LinhaGradeIndireto> {
  const spec = specGradeIndireto(ctx.meses, null).sheets[0]!
  const ws = getSheet(wb, spec.name)
  const parsed = parseSheet<Record<string, unknown>>(ws, spec)
  const errosGerais: RowError[] = [...parsed.errosGerais]

  // colunas "Mês k" além do último mês da grade (o arquivo pode ter mais meses que a grade)
  const alem: Array<{ k: number; col: number }> = []
  if (ws && parsed.header) {
    const cab = ws.getRow(parsed.header.rowIdx)
    for (let c = 1; c <= cab.cellCount; c++) {
      const m = /^mes (\d+)$/.exec(headerKey(cellText(cab.getCell(c))))
      if (m && Number(m[1]) > ctx.meses) alem.push({ k: Number(m[1]), col: c })
    }
  }

  const porCodigo = new Map<string, ContextoGradeIndireto['recursos'][number]>()
  const porNome = new Map<string, ContextoGradeIndireto['recursos']>()
  for (const r of ctx.recursos) {
    if (r.codigo) porCodigo.set(normalizeTxt(r.codigo), r)
    const k = `${r.grupo}|${normalizeTxt(r.nome)}`
    porNome.set(k, [...(porNome.get(k) ?? []), r])
  }
  const naGrade = new Set((ctx.insumosNaGrade ?? []).map((i) => i.recurso_id))
  const vistos = new Map<string, number>()
  const recursosVistos = new Map<string, number>()
  const lidas = new Set(parsed.rows.map((r) => r.row))

  const rows: ParsedRow<LinhaGradeIndireto>[] = parsed.rows.map((pr) => {
    const d = pr.data
    const base = { sheet: spec.name, row: pr.row }
    const erros = [...pr.erros]
    const avisos = [...pr.avisos]
    const qtd: Record<string, number> = {}
    for (let k = 1; k <= ctx.meses; k++) {
      const v = d[chaveMes(k)] as number | null | undefined
      if (v == null || v === 0) continue
      if (v >= QTD_MAX)
        erros.push({
          ...base,
          col: `Mês ${k}`,
          code: 'NUMERO_INVALIDO',
          msg: `A quantidade do Mês ${k} é grande demais.`,
          nivel: 'erro'
        })
      else qtd[String(k)] = Math.round(v * 10_000) / 10_000
    }
    if (ws)
      for (const a of alem)
        if (cellText(ws.getRow(pr.row).getCell(a.col)) !== '')
          erros.push({
            ...base,
            col: `Mês ${a.k}`,
            code: 'MES_ALEM_DO_LIMITE',
            msg: `Mês ${a.k} passa do último mês da grade (Mês ${ctx.meses}). Aumente a grade antes de importar ou apague o valor.`,
            nivel: 'erro'
          })

    const linha: LinhaGradeIndireto = {
      row: pr.row,
      grupo: (d.grupo as RecursoGrupo | null) ?? 'ADM',
      codigo: (d.codigo as string | null) ?? null,
      nome: ((d.nome as string | null) ?? '').trim(),
      unidade: ((d.unidade as string | null) ?? '').trim(),
      preco: (d.preco as number | null) ?? null,
      qtd,
      recurso_id: null
    }

    const chave = linha.codigo
      ? `c:${normalizeTxt(linha.codigo)}`
      : `n:${linha.grupo}|${normalizeTxt(linha.nome)}`
    const dup = vistos.get(chave)
    if (dup)
      erros.push({
        ...base,
        code: 'LINHA_REPETIDA',
        msg: `Insumo repetido: já está na linha ${dup}.`,
        nivel: 'erro'
      })
    else vistos.set(chave, pr.row)

    // recurso do cadastro: pelo código; sem ele (ou sem achar), pelo grupo + nome
    let rec = linha.codigo ? porCodigo.get(normalizeTxt(linha.codigo)) : undefined
    if (!rec && linha.nome) {
      const mesmos = porNome.get(`${linha.grupo}|${normalizeTxt(linha.nome)}`) ?? []
      if (mesmos.length > 1)
        erros.push({
          ...base,
          col: 'Insumo',
          code: 'RECURSO_AMBIGUO',
          msg: `Há ${mesmos.length} recursos "${linha.nome}" no grupo ${RECURSO_GRUPO_LABEL[linha.grupo]}: informe o código.`,
          nivel: 'erro'
        })
      else rec = mesmos[0]
      if (
        rec &&
        linha.codigo &&
        rec.codigo &&
        normalizeTxt(rec.codigo) !== normalizeTxt(linha.codigo)
      )
        avisos.push({
          ...base,
          col: 'Código',
          code: 'CODIGO_DIFERENTE',
          msg: `Código "${linha.codigo}" não está no cadastro; achado pelo nome, com o código ${rec.codigo}.`,
          nivel: 'aviso'
        })
    }
    if (rec) {
      linha.recurso_id = rec.id
      const outra = recursosVistos.get(rec.id)
      if (outra && !dup)
        erros.push({
          ...base,
          code: 'LINHA_REPETIDA',
          msg: `O recurso desta linha já está na linha ${outra}.`,
          nivel: 'erro'
        })
      else recursosVistos.set(rec.id, pr.row)
      const precoCad = rec.preco_vigente == null ? null : Number(rec.preco_vigente)
      if (linha.preco != null && (precoCad == null || Math.abs(precoCad - linha.preco) > 0.00005))
        avisos.push({
          ...base,
          col: 'Custo unitário (R$)',
          code: 'PRECO_DIFERENTE',
          msg:
            precoCad == null
              ? 'O recurso está sem preço no cadastro e conta zero: o custo da planilha não é usado. Cadastre o preço em Recursos.'
              : `Vale o preço do cadastro (${precoCad.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 })}), não o da planilha.`,
          nivel: 'aviso'
        })
      if (linha.unidade && normalizeTxt(linha.unidade) !== normalizeTxt(rec.unidade))
        avisos.push({
          ...base,
          col: 'Unidade',
          code: 'UNIDADE_DIFERENTE',
          msg: `A unidade do recurso no cadastro é "${rec.unidade}": as quantidades valem nela.`,
          nivel: 'aviso'
        })
      if (rec.grupo !== linha.grupo)
        avisos.push({
          ...base,
          col: 'Grupo',
          code: 'GRUPO_DIFERENTE',
          msg: `No cadastro o recurso é do grupo ${RECURSO_GRUPO_LABEL[rec.grupo]}.`,
          nivel: 'aviso'
        })
    }

    const acao = erros.length > 0 ? 'erro' : rec && naGrade.has(rec.id) ? 'atualizar' : 'criar'
    return {
      ...base,
      data: linha,
      acao,
      motivo: erros.length > 0 ? undefined : rec ? undefined : 'recurso novo no cadastro',
      erros,
      avisos
    }
  })

  // linha que só tem quantidade em mês além do último não é lida como linha: vira erro geral
  if (ws && parsed.header && alem.length > 0)
    for (let r = parsed.header.rowIdx + 1; r <= ws.rowCount; r++) {
      if (lidas.has(r)) continue
      const cheio = alem.filter((a) => cellText(ws.getRow(r).getCell(a.col)) !== '')
      if (cheio.length > 0)
        errosGerais.push({
          sheet: spec.name,
          row: r,
          code: 'MES_ALEM_DO_LIMITE',
          msg: `Linha ${r}: quantidade no Mês ${cheio[0]!.k}, além do último mês da grade (Mês ${ctx.meses}), numa linha sem insumo.`,
          nivel: 'erro'
        })
    }

  return { rows, errosGerais, resumo: resumoDe(rows) }
}

/**
 * Linhas válidas → insumos de `indireto_grade_salvar`. Cada linha leva todos os meses (vazio = `null`), para o
 * insumo ficar igual ao arquivo também no modo "mesclar". Recurso novo vai pelo grupo, código, nome, unidade e preço.
 */
export function gradeIndiretoParaEnvio(
  rows: ParsedRow<LinhaGradeIndireto>[],
  meses: number
): Array<{
  recurso_id?: string
  recurso?: {
    grupo: string
    codigo: string | null
    nome: string
    unidade: string
    preco: number | null
  }
  qtd: Record<string, number | null>
}> {
  return rows.map((r) => {
    const d = r.data
    const qtd: Record<string, number | null> = {}
    for (let k = 1; k <= meses; k++) qtd[String(k)] = d.qtd[String(k)] ?? null
    return d.recurso_id
      ? { recurso_id: d.recurso_id, qtd }
      : {
          recurso: {
            grupo: d.grupo,
            codigo: d.codigo,
            nome: d.nome,
            unidade: d.unidade,
            preco: d.preco
          },
          qtd
        }
  })
}
