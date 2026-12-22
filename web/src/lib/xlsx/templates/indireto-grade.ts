/**
 * Planilha da composição mês a mês de um indireto analítico. O modelo para preencher e a exportação da grade são o
 * mesmo arquivo (a exportação é o modelo com os dados), para exportar, editar e importar fecharem o ciclo.
 *
 * A aba "Indireto" segue o formato das planilhas de planejamento: linhas de título para os grupos (e subgrupos), com
 * o subtotal, e uma linha por item: Item, Descrição, Origem (cadastro ou avulsa), Código e grupo do recurso, Und,
 * Quant. (soma dos meses), Preço unitário, Total e uma coluna por mês da obra ("Mês 1 (nov/26)"…) com a quantidade
 * do mês. A leitura descarta o que está entre parênteses no cabeçalho: o arquivo continua valendo se o plano mudar de
 * data. Depois dos meses vêm as colunas da linha calculada pelo efetivo (Conta pelo efetivo, Dias por mês, % do
 * efetivo, Pessoas por unidade, Mínimo) e as marcas de pessoas (Conta no efetivo, Come na obra): a linha calculada
 * tem as quantidades dos meses só para conferência (o sistema calcula).
 *
 * A importação também lê:
 *  - o modelo anterior (uma linha por recurso, sem grupos: Grupo, Código, Insumo, Unidade, Custo unitário, meses);
 *  - a aba do indireto de uma planilha de planejamento (ITEM, DESCRIÇÃO, UND, QUANT., VALOR UNITÁRIO, TOTAL e uma
 *    coluna por mês do calendário com a distribuição): título com total = grupo, título sem total = subgrupo; a
 *    distribuição em fração (soma 1) reparte a quantidade; o primeiro mês com valor vira o Mês 1; total, taxa de
 *    administração, impostos e fundo de reserva ficam de fora (estão na tela de Taxas). A linha do grupo de mão de
 *    obra lida como pessoas (sem preço unitário: quantidade de pessoas × meses) entra marcada como pessoas do
 *    efetivo.
 */
import type ExcelJS from 'exceljs'
import {
  estruturaDaGrade,
  type GradeIndireto,
  type GrupoIndireto,
  type InsumoIndireto,
  type LinhaEstrutura
} from '@/lib/indireto/grade'
import { MAX_MESES, rotuloMesPlanilha, type AncoraMeses } from '@/lib/indireto/meses'
import {
  PARAM_PADRAO,
  erroDoParam,
  paramCompleto,
  type ParamRegra,
  type RegraIndireto
} from '@/lib/indireto/efetivo'
import { RECURSO_GRUPO_LABEL, type Recurso, type RecursoGrupo } from '@/types/orcamento'
import type {
  ColumnSpec,
  EnumSpec,
  ParseResult,
  ParsedRow,
  RowError,
  TemplateCtx,
  TemplateSpec
} from '../types'
import { resumoDe } from '../types'
import { buildTemplateWorkbook } from '../template-builder'
import {
  cellText,
  getSheet,
  headerKey,
  normalizeTxt,
  parseNumeroCell,
  parseSheet,
  rawValue
} from '../parse-sheet'
import { GRUPO_RECURSO_ENUM } from './recursos'

export const ABA_INDIRETO = 'Indireto'

/** De onde veio o arquivo lido. */
export type FormatoGradeIndireto = 'modelo' | 'modelo-anterior' | 'planejamento'

/** Uma linha lida: título de grupo (ou subgrupo) ou item da composição. */
export interface LinhaGradeIndireto {
  row: number
  tipo: 'grupo' | 'linha'
  /** número na planilha (4, 4.1…), quando tem */
  item: string | null
  /** grupo onde a linha fica; no título, o próprio grupo (ou o de cima, no subgrupo) */
  grupo: string | null
  /** subgrupo onde a linha fica; no título de subgrupo, o próprio */
  subgrupo: string | null
  /** descrição da linha avulsa, nome do recurso ou nome do grupo */
  descricao: string
  /** linha avulsa: descrição, unidade e preço da própria linha */
  avulsa: boolean
  /** código do recurso (linha do cadastro) */
  codigo: string | null
  /** grupo do recurso (para criar o recurso que falta) */
  grupoRecurso: RecursoGrupo | null
  unidade: string
  /** preço da linha avulsa; na linha do cadastro, o preço da planilha (só usado para criar o recurso) */
  preco: number | null
  /** quantidade por mês da grade (só os meses com quantidade) */
  qtd: Record<string, number>
  /** recurso do cadastro achado; `null` na avulsa e no recurso novo */
  recurso_id: string | null
  /**
   * Planilha de planejamento: o recurso de mão de obra ou equipamento do cadastro com o mesmo nome. Com a opção de
   * ligar ao cadastro, a linha entra como linha do cadastro (preço do cadastro) em vez de avulsa.
   */
  sugerido?: { id: string; rotulo: string; preco: number | null; unidade: string } | null
  /** linha calculada pelo efetivo (`null` = digitada); sem a coluna no arquivo, `undefined` (não mexe) */
  regra?: RegraIndireto | null
  regra_param?: ParamRegra | null
  /** a linha é de pessoas e entra no efetivo; `null` = automático; `undefined` = não mexe */
  conta_efetivo?: boolean | null
  /** falso = as pessoas da linha não comem na obra; `undefined` = não mexe */
  come_na_obra?: boolean
}

/** Contexto da leitura: os meses da grade, o cadastro de recursos e a grade atual (para dizer o que muda). */
export interface ContextoGradeIndireto {
  meses: number
  recursos: Pick<Recurso, 'id' | 'codigo' | 'grupo' | 'nome' | 'unidade' | 'preco_vigente'>[]
  grade?: GradeIndireto
}

export interface ResultadoGradeIndireto extends ParseResult<LinhaGradeIndireto> {
  formato: FormatoGradeIndireto
  /** meses que a grade precisa ter para caber o arquivo (na planilha de planejamento, pode passar da grade atual) */
  meses: number
}

const chaveMes = (k: number): string => `mes_${k}`
const QTD_MAX = 10_000_000_000
const seis = (v: number): number => Math.round(v * 1_000_000) / 1_000_000

const REGRA_ENUM: EnumSpec = {
  values: ['Refeição', 'Por unidade'],
  map: { refeicao: 'refeicao', 'por unidade': 'por_unidade' },
  synonyms: {
    refeicoes: 'refeicao',
    alimentacao: 'refeicao',
    unidade: 'por_unidade',
    por_unidade: 'por_unidade',
    fator: 'por_unidade',
    'por fator': 'por_unidade'
  }
}

const SIM_NAO_ENUM: EnumSpec = {
  values: ['Sim', 'Não'],
  map: { sim: 'sim', nao: 'nao' },
  synonyms: { s: 'sim', n: 'nao', x: 'sim', verdadeiro: 'sim', falso: 'nao' }
}

/** Cabeçalho da coluna da regra: o arquivo sem ela (modelo antigo, planejamento) não mexe na regra das linhas. */
const CAB_REGRA = 'conta pelo efetivo'
const CAB_CONTA = 'conta no efetivo'
const CAB_COME = 'come na obra'

const ORIGEM_ENUM: EnumSpec = {
  values: ['Cadastro', 'Avulsa'],
  map: { cadastro: 'cadastro', avulsa: 'avulsa' },
  synonyms: { recurso: 'cadastro', 'do cadastro': 'cadastro', livre: 'avulsa', propria: 'avulsa' }
}

function colLetra(n: number): string {
  let s = ''
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26))
    s = String.fromCharCode(65 + ((x - 1) % 26)) + s
  return s
}

// colunas fixas: A Item, B Descrição, C Origem, D Código, E Grupo do recurso, F Und, G Quant., H Preço, I Total
const COL_QUANT = 7
const COL_PRECO = 8
const COL_TOTAL = 9
const PRIMEIRO_MES = 10

/**
 * Especificação da planilha para uma grade de `meses` meses. Com `estrutura` (a exportação), as linhas de título
 * ganham o subtotal do grupo e o arquivo termina com a linha de total.
 */
export function specGradeIndireto(
  meses: number,
  ancora: AncoraMeses | null,
  item?: { codigo: string; descricao: string },
  estrutura?: LinhaEstrutura[]
): TemplateSpec {
  const ultimoMes = PRIMEIRO_MES + meses - 1
  const L = colLetra
  const faixaMeses = (r: number): string => `${L(PRIMEIRO_MES)}${r}:${L(ultimoMes)}${r}`
  const colunasMes: ColumnSpec[] = Array.from({ length: meses }, (_, i) => ({
    key: chaveMes(i + 1),
    header: rotuloMesPlanilha(i + 1, ancora),
    tipo: 'number',
    min: 0,
    width: 12,
    numFmt: '#,##0.######',
    help: `Quantidade do item no mês ${i + 1} da obra, na unidade da linha (mês, h, L, un…). Em branco ou zero = sem quantidade. Na linha de título, o subtotal do grupo no mês, em R$ (a importação ignora).`
  }))
  return {
    fileName: item
      ? `indireto-${item.codigo.replace(/[^\w.-]+/g, '_')}-mes-a-mes.xlsx`
      : 'modelo-indireto-mes-a-mes.xlsx',
    titulo: item
      ? `Indireto mês a mês: ${item.codigo} ${item.descricao}`
      : 'Modelo de importação: indireto mês a mês',
    versao: 'indireto-grade v3',
    sheets: [
      {
        name: ABA_INDIRETO,
        blankRows: 100,
        columns: [
          {
            key: 'item',
            header: 'Item',
            tipo: 'code',
            width: 9,
            help: 'Número na composição: 4 para o grupo, 4.1 para o subgrupo ou a linha. Na linha de título, a quantidade de números diz se é grupo (4) ou subgrupo (4.1).'
          },
          {
            key: 'descricao',
            header: 'Descrição',
            required: true,
            tipo: 'text',
            width: 44,
            help: 'Linha de título (sem Und e sem código): o nome do grupo ou do subgrupo. Linha avulsa: a descrição. Linha do cadastro: o nome do recurso.'
          },
          {
            key: 'origem',
            header: 'Origem',
            tipo: 'enum',
            enum: ORIGEM_ENUM,
            width: 11,
            help: 'Cadastro: recurso do cadastro da obra, ao preço vigente (pelo código; sem código, pelo nome). Avulsa: descrição, unidade e preço da própria linha. Em branco: Cadastro se tiver código; Avulsa se não tiver.'
          },
          {
            key: 'codigo',
            header: 'Código do recurso',
            tipo: 'code',
            width: 14,
            help: 'Código do recurso no cadastro da obra (linha do cadastro).'
          },
          {
            key: 'grupo_recurso',
            header: 'Grupo do recurso',
            tipo: 'enum',
            enum: GRUPO_RECURSO_ENUM,
            width: 16,
            help: 'Só para a linha do cadastro: acha o recurso pelo nome dentro do grupo e cria o recurso que falta (com a opção "Criar os recursos que faltam").'
          },
          {
            key: 'unidade',
            header: 'Und',
            tipo: 'text',
            width: 8,
            help: 'Unidade da linha avulsa (mês, vb, un, L…). Na linha do cadastro, vale a do recurso. A linha sem Und e sem código é título de grupo.'
          },
          {
            key: 'quant',
            header: 'Quant.',
            tipo: 'number',
            width: 12,
            numFmt: '#,##0.####',
            help: 'Soma das quantidades dos meses (fórmula; a importação ignora).',
            calculada: (r) => `IF(COUNT(${faixaMeses(r)})=0,"",SUM(${faixaMeses(r)}))`
          },
          {
            key: 'preco',
            header: 'Preço unitário (R$)',
            tipo: 'number',
            min: 0,
            width: 15,
            numFmt: '#,##0.00##',
            help: 'Linha avulsa: o preço da linha (em branco, sem preço). Linha do cadastro: vale o preço vigente do recurso; o daqui só é usado para criar o recurso que falta.'
          },
          {
            key: 'total',
            header: 'Total (R$)',
            tipo: 'number',
            width: 16,
            numFmt: '#,##0.00',
            help: 'Quant. × preço unitário; na linha de título, o subtotal do grupo (fórmula; a importação ignora). O total do item é calculado pelo sistema, mês a mês, em centavos.',
            calculada: (r) =>
              `IF(OR(${L(COL_QUANT)}${r}="",${L(COL_PRECO)}${r}=""),"",${L(COL_QUANT)}${r}*${L(COL_PRECO)}${r})`
          },
          ...colunasMes,
          {
            key: 'regra',
            header: 'Conta pelo efetivo',
            tipo: 'enum',
            enum: REGRA_ENUM,
            width: 14,
            help: 'Linha calculada pelo efetivo do mês (média de pessoas: equipes do plano + linhas de pessoas). Refeição: pessoas que comem na obra × dias por mês × %. Por unidade: 1 a cada N pessoas, arredondado para cima (alojamento, ônibus, EPI…). Em branco: a quantidade dos meses é digitada. Na linha calculada, os meses são só conferência.'
          },
          {
            key: 'dias_mes',
            header: 'Dias por mês',
            tipo: 'number',
            min: 0,
            width: 10,
            numFmt: '#,##0.##',
            help: `Refeição: dias de refeição por mês (padrão ${PARAM_PADRAO.refeicao.dias_mes}).`
          },
          {
            key: 'percentual',
            header: '% do efetivo',
            tipo: 'number',
            min: 0,
            width: 10,
            numFmt: '#,##0.##',
            help: 'Percentual do efetivo que entra na conta (padrão 100). Ex.: jantar 80; alojamento para 60% da equipe, 60.'
          },
          {
            key: 'pessoas_por_unidade',
            header: 'Pessoas por unidade',
            tipo: 'number',
            min: 0,
            width: 11,
            numFmt: '#,##0.##',
            help: `Por unidade: quantas pessoas cabem em uma unidade (padrão ${PARAM_PADRAO.por_unidade.pessoas_por_unidade}). 47 pessoas a 10 por unidade = 5.`
          },
          {
            key: 'minimo',
            header: 'Mínimo',
            tipo: 'number',
            min: 0,
            width: 9,
            numFmt: '#,##0',
            help: 'Por unidade: mínimo de unidades nos meses com gente (padrão 0).'
          },
          {
            key: 'conta_efetivo',
            header: 'Conta no efetivo',
            tipo: 'enum',
            enum: SIM_NAO_ENUM,
            width: 11,
            help: 'Sim: a linha é de pessoas e soma no efetivo do mês (unidade mês ou un; em horas, ÷ 220). Não: não soma. Em branco: automático (soma a linha do cadastro de mão de obra).'
          },
          {
            key: 'come_na_obra',
            header: 'Come na obra',
            tipo: 'enum',
            enum: SIM_NAO_ENUM,
            width: 10,
            help: 'Não: as pessoas da linha ficam fora da conta da refeição. Em branco: Sim.'
          }
        ]
      }
    ],
    instrucoes: {
      passos: [
        'Preencha a aba "Indireto" de cima para baixo, como na planilha de planejamento: a linha de título do grupo (só o Item e a Descrição) e, abaixo dela, as linhas do grupo. Não altere a linha de cabeçalho.',
        'Para um subgrupo, ponha o título com o número do grupo e um ponto (4.1) e as linhas dele logo abaixo.',
        `Em cada mês da obra (Mês 1 a Mês ${meses}), informe a quantidade da linha naquele mês. O Mês 1 é o mês do início do plano.`,
        'Importe na tela do indireto (Orçamento › Indireto › composição mês a mês › Importar). A prévia mostra o que entra e os erros por linha antes de gravar.'
      ],
      regras: [
        'Linha do cadastro (mão de obra, equipamento, combustível…): o código do recurso, ou a Origem "Cadastro" com o nome. O preço é o vigente no cadastro.',
        'Linha avulsa (aluguel, água, refeição…): a descrição, a Und e o preço unitário da própria linha.',
        'O mesmo recurso pode aparecer em mais de um grupo.',
        'Digite números nas colunas de mês (não texto). Em branco ou zero = sem quantidade naquele mês.',
        `A grade tem ${meses} meses: quantidade em mês além do último é recusada. Para mais meses, aumente a grade antes de importar.`,
        'Quant., Total, o subtotal das linhas de título e a linha de TOTAL são fórmulas de conferência e não são importados.',
        'Linha calculada pelo efetivo (Conta pelo efetivo = Refeição ou Por unidade): as quantidades dos meses são calculadas pelo sistema com o efetivo do mês; as do arquivo são ignoradas.',
        'Conta no efetivo e Come na obra marcam as linhas de pessoas: elas formam o efetivo do mês com a mão de obra das equipes do plano.',
        'Taxa de administração, impostos e fundo de reserva não entram aqui: ficam na tela de Taxas.'
      ]
    },
    exemplo: [
      {
        sheet: ABA_INDIRETO,
        rows: [
          { item: '1', descricao: 'Mão de obra indireta' },
          {
            item: '1.1',
            descricao: 'Engenheiro residente',
            origem: 'Cadastro',
            codigo: 'ADM-001',
            ...mesesExemplo(meses, [1, 1, 1, 1, 1, 1])
          },
          {
            item: '1.2',
            descricao: 'Encarregado geral',
            origem: 'Cadastro',
            codigo: 'MO-010',
            ...mesesExemplo(meses, [1, 2, 2, 2, 2, 1])
          },
          { item: '2', descricao: 'Aluguéis' },
          {
            item: '2.1',
            descricao: 'Canteiro e escritório',
            origem: 'Avulsa',
            unidade: 'mês',
            preco: 6500,
            ...mesesExemplo(meses, [1, 1, 1, 1, 1, 1])
          },
          {
            item: '2.2',
            descricao: 'Alojamento',
            origem: 'Avulsa',
            unidade: 'mês',
            preco: 1200,
            regra: 'Por unidade',
            pessoas_por_unidade: 10,
            percentual: 100,
            minimo: 1
          },
          { item: '3', descricao: 'Alimentação' },
          {
            item: '3.1',
            descricao: 'Almoço',
            origem: 'Avulsa',
            unidade: 'refeição',
            preco: 22,
            regra: 'Refeição',
            dias_mes: 26,
            percentual: 100
          },
          {
            item: '3.2',
            descricao: 'Jantar',
            origem: 'Avulsa',
            unidade: 'refeição',
            preco: 22,
            regra: 'Refeição',
            dias_mes: 26,
            percentual: 80
          }
        ]
      }
    ],
    extras: estrutura ? (wb) => marcarTitulos(wb, estrutura, meses) : undefined
  }
}

function mesesExemplo(meses: number, valores: number[]): Record<string, number> {
  const out: Record<string, number> = {}
  valores.slice(0, meses).forEach((v, i) => (out[chaveMes(i + 1)] = v))
  return out
}

/** Faixas contíguas de linhas da planilha ("J5:J7"), para as fórmulas do subtotal. */
function faixas(linhas: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const r of [...linhas].sort((a, b) => a - b)) {
    const u = out[out.length - 1]
    if (u && r === u[1] + 1) u[1] = r
    else out.push([r, r])
  }
  return out
}

/**
 * Exportação: as linhas de título ficam em negrito, com o subtotal do grupo no total e em cada mês (R$), e o arquivo
 * termina com a linha de TOTAL. Tudo em fórmula: quem edita a quantidade vê o subtotal mudar.
 */
function marcarTitulos(wb: ExcelJS.Workbook, estrutura: LinhaEstrutura[], meses: number): void {
  const ws = wb.getWorksheet(ABA_INDIRETO)
  if (!ws) return
  const L = colLetra
  // linha da planilha de cada linha da estrutura (os dados começam na 2)
  const linhasDoGrupo = new Map<string, number[]>()
  const todas: number[] = []
  let grupoAtual: string | null = null
  let subAtual: string | null = null
  estrutura.forEach((l, i) => {
    const r = i + 2
    if (l.tipo === 'grupo') {
      if (l.nivel === 0) {
        grupoAtual = l.grupo.id
        subAtual = null
      } else subAtual = l.grupo.id
      linhasDoGrupo.set(l.grupo.id, [])
      return
    }
    todas.push(r)
    if (l.nivel >= 1 && grupoAtual) linhasDoGrupo.get(grupoAtual)!.push(r)
    if (l.nivel === 2 && subAtual) linhasDoGrupo.get(subAtual)!.push(r)
  })
  const somaTotal = (rs: number[]): string =>
    rs.length
      ? `SUM(${faixas(rs)
          .map(([a, b]) => `${L(COL_TOTAL)}${a}:${L(COL_TOTAL)}${b}`)
          .join(',')})`
      : '0'
  const somaMes = (rs: number[], c: number): string =>
    rs.length
      ? faixas(rs)
          .map(
            ([a, b]) =>
              `SUMPRODUCT(${L(c)}${a}:${L(c)}${b},${L(COL_PRECO)}${a}:${L(COL_PRECO)}${b})`
          )
          .join('+')
      : '0'
  const negrito = (row: ExcelJS.Row, fundo: string): void => {
    for (let c = 1; c < PRIMEIRO_MES + meses; c++) {
      const cell = row.getCell(c)
      cell.font = { ...(cell.font ?? {}), bold: true, italic: false, color: { argb: 'FF1F2937' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fundo } }
    }
  }
  const titulo = (r: number, rs: number[], fundo: string): void => {
    const row = ws.getRow(r)
    row.getCell(COL_QUANT).value = null
    row.getCell(COL_TOTAL).value = { formula: somaTotal(rs) } as ExcelJS.CellFormulaValue
    for (let k = 1; k <= meses; k++) {
      const c = PRIMEIRO_MES + k - 1
      const cell = row.getCell(c)
      cell.value = { formula: somaMes(rs, c) } as ExcelJS.CellFormulaValue
      cell.numFmt = '#,##0.00'
    }
    negrito(row, fundo)
  }
  estrutura.forEach((l, i) => {
    if (l.tipo === 'grupo')
      titulo(i + 2, linhasDoGrupo.get(l.grupo.id) ?? [], l.nivel === 0 ? 'FFE5E7EB' : 'FFF3F4F6')
  })
  const rTotal = estrutura.length + 2
  ws.getRow(rTotal).getCell(2).value = 'TOTAL'
  titulo(rTotal, todas, 'FFD1D5DB')
}

/** Linhas da aba a partir da grade (exportação), na ordem da tela. */
export function linhasDaGrade(grade: GradeIndireto): Record<string, unknown>[] {
  return estruturaDaGrade(grade).map((l) => {
    if (l.tipo === 'grupo') return { item: l.numero, descricao: l.grupo.nome }
    const i = l.insumo
    const avulsa = i.recurso_id === null
    const row: Record<string, unknown> = {
      item: l.numero,
      descricao: i.nome,
      origem: avulsa ? 'Avulsa' : 'Cadastro',
      codigo: avulsa ? null : i.codigo,
      grupo_recurso: avulsa ? null : (RECURSO_GRUPO_LABEL[i.grupo as RecursoGrupo] ?? null),
      unidade: i.unidade,
      preco: i.preco
    }
    for (const [k, v] of Object.entries(i.qtd))
      if (Number(k) >= 1 && Number(k) <= grade.meses && v) row[chaveMes(Number(k))] = v
    if (i.regra === 'refeicao') {
      const p = paramCompleto('refeicao', i.regra_param)
      Object.assign(row, { regra: 'Refeição', dias_mes: p.dias_mes, percentual: p.percentual })
    } else if (i.regra === 'por_unidade') {
      const p = paramCompleto('por_unidade', i.regra_param)
      Object.assign(row, {
        regra: 'Por unidade',
        pessoas_por_unidade: p.pessoas_por_unidade,
        percentual: p.percentual,
        minimo: p.minimo
      })
    }
    if (i.conta_efetivo != null) row.conta_efetivo = i.conta_efetivo ? 'Sim' : 'Não'
    if (i.come_na_obra === false) row.come_na_obra = 'Não'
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

/** A grade exportada: o mesmo arquivo do modelo, já preenchido, com os subtotais dos grupos. */
export function exportarGradeIndireto(
  ctx: TemplateCtx,
  grade: GradeIndireto,
  ancora: AncoraMeses | null,
  item: { codigo: string; descricao: string }
): Promise<Blob> {
  const estrutura = estruturaDaGrade(grade)
  return buildTemplateWorkbook(specGradeIndireto(grade.meses, ancora, item, estrutura), ctx, {
    dados: { [ABA_INDIRETO]: linhasDaGrade(grade) }
  })
}

// ─── leitura ────────────────────────────────────────────────────────────────

type RecursoCtx = ContextoGradeIndireto['recursos'][number]

/** Total, subtotal e o que fica na tela de Taxas não são linhas da composição. */
const ehTotal = (d: string): boolean => /^(sub[\s-]?)?total\b/.test(normalizeTxt(d))
const ehTaxa = (d: string): boolean =>
  /\b(taxa de adm|taxa de administracao|impostos?|fundo de reserva|bdi)\b/.test(normalizeTxt(d))

interface Indices {
  porCodigo: Map<string, RecursoCtx>
  porNome: Map<string, RecursoCtx[]>
}
function indices(recursos: RecursoCtx[]): Indices {
  const porCodigo = new Map<string, RecursoCtx>()
  const porNome = new Map<string, RecursoCtx[]>()
  for (const r of recursos) {
    if (r.codigo) porCodigo.set(normalizeTxt(r.codigo), r)
    const k = normalizeTxt(r.nome)
    porNome.set(k, [...(porNome.get(k) ?? []), r])
  }
  return { porCodigo, porNome }
}

const fmtPreco = (v: number): string =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 })

/** Avisos da linha do cadastro: preço e unidade da planilha diferentes do cadastro (vale o cadastro). */
function avisosDoCadastro(
  base: { sheet: string; row: number },
  rec: RecursoCtx,
  linha: LinhaGradeIndireto,
  colPreco: string,
  colUnidade: string
): RowError[] {
  const avisos: RowError[] = []
  const precoCad = rec.preco_vigente == null ? null : Number(rec.preco_vigente)
  if (linha.preco != null && (precoCad == null || Math.abs(precoCad - linha.preco) > 0.00005))
    avisos.push({
      ...base,
      col: colPreco,
      code: 'PRECO_DIFERENTE',
      msg:
        precoCad == null
          ? 'O recurso está sem preço no cadastro e conta zero: o preço da planilha não é usado. Cadastre o preço em Recursos.'
          : `Vale o preço do cadastro (${fmtPreco(precoCad)}), não o da planilha.`,
      nivel: 'aviso'
    })
  if (linha.unidade && normalizeTxt(linha.unidade) !== normalizeTxt(rec.unidade))
    avisos.push({
      ...base,
      col: colUnidade,
      code: 'UNIDADE_DIFERENTE',
      msg: `A unidade do recurso no cadastro é "${rec.unidade}": as quantidades valem nela.`,
      nivel: 'aviso'
    })
  return avisos
}

/** Chaves de comparação com a grade atual, para dizer o que entra e o que muda. */
function chavesDaGrade(grade: GradeIndireto | undefined): {
  grupos: Set<string>
  linhas: Set<string>
} {
  const grupos = new Set<string>()
  const linhas = new Set<string>()
  if (!grade) return { grupos, linhas }
  const caminho = caminhosDosGrupos(grade.grupos ?? [])
  for (const g of grade.grupos ?? []) grupos.add(caminho.get(g.id)!)
  for (const i of grade.insumos) linhas.add(chaveLinha(caminho.get(i.grupo_id ?? '') ?? '', i))
  return { grupos, linhas }
}

/** "grupo" ou "grupo › subgrupo", normalizado, de cada grupo da grade. */
function caminhosDosGrupos(grupos: GrupoIndireto[]): Map<string, string> {
  const nome = new Map(grupos.map((g) => [g.id, normalizeTxt(g.nome)]))
  return new Map(
    grupos.map((g) => [
      g.id,
      g.parent_id && nome.has(g.parent_id)
        ? `${nome.get(g.parent_id)} › ${nome.get(g.id)}`
        : nome.get(g.id)!
    ])
  )
}
const caminhoDe = (grupo: string | null, sub: string | null): string =>
  grupo ? (sub ? `${normalizeTxt(grupo)} › ${normalizeTxt(sub)}` : normalizeTxt(grupo)) : ''
const chaveLinha = (
  caminho: string,
  l: { recurso_id: string | null; nome?: string; descricao?: string }
): string =>
  `${caminho}|${l.recurso_id ? `r:${l.recurso_id}` : `d:${normalizeTxt(l.nome ?? l.descricao ?? '')}`}`

/**
 * Lê a planilha: o modelo do sistema, o modelo anterior ou a aba do indireto de uma planilha de planejamento.
 *
 * A ação de cada linha: `criar` (entra na grade), `atualizar` (já está na grade), `pular` (linha zerada) ou `erro`.
 * O recurso que não existe no cadastro fica com `recurso_id: null` e `avulsa: false` (motivo "recurso novo").
 */
export function parseGradeIndireto(
  wb: ExcelJS.Workbook,
  ctx: ContextoGradeIndireto
): ResultadoGradeIndireto {
  const ws = getSheet(wb, ABA_INDIRETO)
  if (ws) {
    const cab = cabecalhos(ws, 10)
    if (cab.has('codigo do recurso') || cab.has('origem')) return lerModelo(wb, ctx)
    if (cab.has('insumo') && cab.has('grupo')) return lerModeloAnterior(wb, ctx)
  }
  const plan = acharPlanejamento(wb)
  if (plan) return lerPlanejamento(plan, ctx)
  if (ws) return lerModelo(wb, ctx)
  return {
    rows: [],
    errosGerais: [
      {
        sheet: ABA_INDIRETO,
        row: 0,
        code: 'ABA_AUSENTE',
        msg: 'Não achei a aba "Indireto" do modelo nem uma aba com as colunas ITEM, DESCRIÇÃO e UND de uma planilha de planejamento.',
        nivel: 'erro'
      }
    ],
    resumo: resumoDe([]),
    formato: 'modelo',
    meses: ctx.meses
  }
}

/** Os textos de cabeçalho (normalizados) das primeiras linhas da aba. */
function cabecalhos(ws: ExcelJS.Worksheet, ate: number): Set<string> {
  const s = new Set<string>()
  for (let r = 1; r <= Math.min(ws.rowCount, ate); r++) {
    const row = ws.getRow(r)
    for (let c = 1; c <= Math.min(row.cellCount, 60); c++) {
      const k = headerKey(cellText(row.getCell(c)))
      if (k) s.add(k)
    }
  }
  return s
}

/** Colunas "Mês k" além do último mês da grade (o arquivo pode ter mais meses que a grade). */
function mesesAlem(
  ws: ExcelJS.Worksheet,
  rowIdx: number,
  meses: number
): Array<{ k: number; col: number }> {
  const alem: Array<{ k: number; col: number }> = []
  const cab = ws.getRow(rowIdx)
  for (let c = 1; c <= cab.cellCount; c++) {
    const m = /^mes (\d+)$/.exec(headerKey(cellText(cab.getCell(c))))
    if (m && Number(m[1]) > meses) alem.push({ k: Number(m[1]), col: c })
  }
  return alem
}

function lerQtd(
  d: Record<string, unknown>,
  meses: number,
  base: { sheet: string; row: number },
  erros: RowError[]
): Record<string, number> {
  const qtd: Record<string, number> = {}
  for (let k = 1; k <= meses; k++) {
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
    else qtd[String(k)] = seis(v)
  }
  return qtd
}

/** O modelo do sistema (com grupos e linhas avulsas). */
function lerModelo(wb: ExcelJS.Workbook, ctx: ContextoGradeIndireto): ResultadoGradeIndireto {
  const spec = specGradeIndireto(ctx.meses, null).sheets[0]!
  const ws = getSheet(wb, spec.name)
  const parsed = parseSheet<Record<string, unknown>>(ws, spec)
  const errosGerais: RowError[] = [...parsed.errosGerais]
  const alem = ws && parsed.header ? mesesAlem(ws, parsed.header.rowIdx, ctx.meses) : []
  const cab = ws ? cabecalhos(ws, 10) : new Set<string>()
  const temRegra = cab.has(CAB_REGRA)
  const temConta = cab.has(CAB_CONTA)
  const temCome = cab.has(CAB_COME)
  const idx = indices(ctx.recursos)
  const naGrade = chavesDaGrade(ctx.grade)
  const lidas = new Set(parsed.rows.map((r) => r.row))
  let grupo: string | null = null
  let subgrupo: string | null = null
  const rows: ParsedRow<LinhaGradeIndireto>[] = []

  for (const pr of parsed.rows) {
    const d = pr.data
    const base = { sheet: spec.name, row: pr.row }
    const descricao = ((d.descricao as string | null) ?? '').trim()
    if (descricao && ehTotal(descricao)) continue
    const erros = [...pr.erros]
    const avisos = [...pr.avisos]
    const item = ((d.item as string | null) ?? '').trim() || null
    const codigo = ((d.codigo as string | null) ?? '').trim() || null
    const unidade = ((d.unidade as string | null) ?? '').trim()
    const origem = (d.origem as 'cadastro' | 'avulsa' | null) ?? null
    const titulo = !unidade && !codigo && origem === null

    if (titulo) {
      for (const lista of [erros, avisos])
        lista.splice(
          0,
          lista.length,
          ...lista.filter((e) => e.col === 'Descrição' || e.col === 'Item')
        )
      const nivel = item ? item.split('.').filter(Boolean).length - 1 : 0
      if (nivel >= 1 && grupo) subgrupo = descricao
      else {
        grupo = descricao
        subgrupo = null
      }
      const caminho = caminhoDe(grupo, subgrupo)
      rows.push({
        ...base,
        data: {
          row: pr.row,
          tipo: 'grupo',
          item,
          grupo,
          subgrupo,
          descricao,
          avulsa: false,
          codigo: null,
          grupoRecurso: null,
          unidade: '',
          preco: null,
          qtd: {},
          recurso_id: null
        },
        acao: erros.length ? 'erro' : naGrade.grupos.has(caminho) ? 'atualizar' : 'criar',
        erros,
        avisos
      })
      continue
    }

    const regra = temRegra ? ((d.regra as RegraIndireto | null) ?? null) : undefined
    // a linha calculada pelo efetivo tem os meses só para conferência: o sistema calcula
    const qtd = regra ? {} : lerQtd(d, ctx.meses, base, erros)
    if (ws && !regra)
      for (const a of alem)
        if (cellText(ws.getRow(pr.row).getCell(a.col)) !== '')
          erros.push({
            ...base,
            col: `Mês ${a.k}`,
            code: 'MES_ALEM_DO_LIMITE',
            msg: `Mês ${a.k} passa do último mês da grade (Mês ${ctx.meses}). Aumente a grade antes de importar ou apague o valor.`,
            nivel: 'erro'
          })
    const avulsa = origem === 'avulsa' || (origem === null && !codigo)
    const linha: LinhaGradeIndireto = {
      row: pr.row,
      tipo: 'linha',
      item,
      grupo,
      subgrupo,
      descricao,
      avulsa,
      codigo: avulsa ? null : codigo,
      grupoRecurso: (d.grupo_recurso as RecursoGrupo | null) ?? null,
      unidade,
      preco: (d.preco as number | null) ?? null,
      qtd,
      recurso_id: null
    }
    if (regra !== undefined) {
      linha.regra = regra
      linha.regra_param = null
      if (regra) {
        const bruto: ParamRegra =
          regra === 'refeicao'
            ? {
                dias_mes: (d.dias_mes as number | null) ?? undefined,
                percentual: (d.percentual as number | null) ?? undefined
              }
            : {
                pessoas_por_unidade: (d.pessoas_por_unidade as number | null) ?? undefined,
                percentual: (d.percentual as number | null) ?? undefined,
                minimo: (d.minimo as number | null) ?? undefined
              }
        const erro = erroDoParam(regra, bruto)
        if (erro)
          erros.push({
            ...base,
            col: 'Conta pelo efetivo',
            code: 'REGRA_INVALIDA',
            msg: erro,
            nivel: 'erro'
          })
        linha.regra_param = paramCompleto(regra, bruto)
      }
    }
    if (temConta) linha.conta_efetivo = d.conta_efetivo == null ? null : d.conta_efetivo === 'sim'
    if (temCome) linha.come_na_obra = d.come_na_obra !== 'nao'
    let motivo: string | undefined
    if (avulsa) {
      if (!unidade)
        erros.push({
          ...base,
          col: 'Und',
          code: 'CAMPO_OBRIGATORIO',
          msg: 'A linha avulsa precisa da unidade.',
          nivel: 'erro'
        })
      if (linha.preco == null)
        avisos.push({
          ...base,
          col: 'Preço unitário (R$)',
          code: 'SEM_PRECO',
          msg: 'Linha avulsa sem preço: conta zero até o preço ser informado.',
          nivel: 'aviso'
        })
    } else {
      let rec = codigo ? idx.porCodigo.get(normalizeTxt(codigo)) : undefined
      if (!rec && descricao) {
        const mesmos = (idx.porNome.get(normalizeTxt(descricao)) ?? []).filter(
          (r) => !linha.grupoRecurso || r.grupo === linha.grupoRecurso
        )
        if (mesmos.length > 1)
          erros.push({
            ...base,
            col: 'Descrição',
            code: 'RECURSO_AMBIGUO',
            msg: `Há ${mesmos.length} recursos "${descricao}" no cadastro: informe o código ou o grupo do recurso.`,
            nivel: 'erro'
          })
        else rec = mesmos[0]
        if (rec && codigo && rec.codigo && normalizeTxt(rec.codigo) !== normalizeTxt(codigo))
          avisos.push({
            ...base,
            col: 'Código do recurso',
            code: 'CODIGO_DIFERENTE',
            msg: `Código "${codigo}" não está no cadastro; achado pelo nome, com o código ${rec.codigo}.`,
            nivel: 'aviso'
          })
      }
      if (rec) {
        linha.recurso_id = rec.id
        avisos.push(...avisosDoCadastro(base, rec, linha, 'Preço unitário (R$)', 'Und'))
      } else motivo = 'recurso novo no cadastro'
    }
    const acao =
      erros.length > 0
        ? 'erro'
        : naGrade.linhas.has(chaveLinha(caminhoDe(grupo, subgrupo), linha))
          ? 'atualizar'
          : 'criar'
    rows.push({
      ...base,
      data: linha,
      acao,
      motivo: erros.length ? undefined : motivo,
      erros,
      avisos
    })
  }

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
          msg: `Linha ${r}: quantidade no Mês ${cheio[0]!.k}, além do último mês da grade (Mês ${ctx.meses}), numa linha sem descrição.`,
          nivel: 'erro'
        })
    }

  return { rows, errosGerais, resumo: resumoDe(rows), formato: 'modelo', meses: ctx.meses }
}

/** Colunas do modelo anterior (uma linha por recurso, sem grupos). */
function specAnterior(meses: number): { name: string; columns: ColumnSpec[] } {
  return {
    name: ABA_INDIRETO,
    columns: [
      {
        key: 'grupo',
        header: 'Grupo',
        required: true,
        tipo: 'enum',
        enum: GRUPO_RECURSO_ENUM,
        help: ''
      },
      { key: 'codigo', header: 'Código', tipo: 'code', help: '' },
      { key: 'nome', header: 'Insumo', required: true, tipo: 'text', help: '' },
      { key: 'unidade', header: 'Unidade', required: true, tipo: 'text', help: '' },
      { key: 'preco', header: 'Custo unitário (R$)', tipo: 'number', min: 0, help: '' },
      ...Array.from({ length: meses }, (_, i): ColumnSpec => ({
        key: chaveMes(i + 1),
        header: `Mês ${i + 1}`,
        tipo: 'number',
        min: 0,
        help: ''
      }))
    ]
  }
}

/** O modelo anterior: cada linha é um recurso do cadastro (pelo código ou pelo grupo + nome), sem grupos. */
function lerModeloAnterior(
  wb: ExcelJS.Workbook,
  ctx: ContextoGradeIndireto
): ResultadoGradeIndireto {
  const spec = specAnterior(ctx.meses)
  const ws = getSheet(wb, spec.name)
  const parsed = parseSheet<Record<string, unknown>>(ws, spec)
  const errosGerais: RowError[] = [...parsed.errosGerais]
  const alem = ws && parsed.header ? mesesAlem(ws, parsed.header.rowIdx, ctx.meses) : []
  const idx = indices(ctx.recursos)
  const naGrade = chavesDaGrade(ctx.grade)
  const vistos = new Map<string, number>()
  const rows: ParsedRow<LinhaGradeIndireto>[] = parsed.rows.map((pr) => {
    const d = pr.data
    const base = { sheet: spec.name, row: pr.row }
    const erros = [...pr.erros]
    const avisos = [...pr.avisos]
    const qtd = lerQtd(d, ctx.meses, base, erros)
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
    const grupoRecurso = (d.grupo as RecursoGrupo | null) ?? 'ADM'
    const linha: LinhaGradeIndireto = {
      row: pr.row,
      tipo: 'linha',
      item: null,
      grupo: null,
      subgrupo: null,
      descricao: ((d.nome as string | null) ?? '').trim(),
      avulsa: false,
      codigo: ((d.codigo as string | null) ?? '').trim() || null,
      grupoRecurso,
      unidade: ((d.unidade as string | null) ?? '').trim(),
      preco: (d.preco as number | null) ?? null,
      qtd,
      recurso_id: null
    }
    let rec = linha.codigo ? idx.porCodigo.get(normalizeTxt(linha.codigo)) : undefined
    if (!rec && linha.descricao) {
      const mesmos = (idx.porNome.get(normalizeTxt(linha.descricao)) ?? []).filter(
        (r) => r.grupo === grupoRecurso
      )
      if (mesmos.length > 1)
        erros.push({
          ...base,
          col: 'Insumo',
          code: 'RECURSO_AMBIGUO',
          msg: `Há ${mesmos.length} recursos "${linha.descricao}" no grupo ${RECURSO_GRUPO_LABEL[grupoRecurso]}: informe o código.`,
          nivel: 'erro'
        })
      else rec = mesmos[0]
    }
    const chave = rec ? `r:${rec.id}` : `n:${grupoRecurso}|${normalizeTxt(linha.descricao)}`
    const dup = vistos.get(chave)
    if (dup)
      erros.push({
        ...base,
        code: 'LINHA_REPETIDA',
        msg: `Insumo repetido: já está na linha ${dup}.`,
        nivel: 'erro'
      })
    else vistos.set(chave, pr.row)
    if (rec) {
      linha.recurso_id = rec.id
      avisos.push(...avisosDoCadastro(base, rec, linha, 'Custo unitário (R$)', 'Unidade'))
    }
    const acao = erros.length
      ? 'erro'
      : naGrade.linhas.has(chaveLinha('', linha))
        ? 'atualizar'
        : 'criar'
    return {
      ...base,
      data: linha,
      acao,
      motivo: erros.length || rec ? undefined : 'recurso novo no cadastro',
      erros,
      avisos
    }
  })
  return { rows, errosGerais, resumo: resumoDe(rows), formato: 'modelo-anterior', meses: ctx.meses }
}

// ─── planilha de planejamento ───────────────────────────────────────────────

interface Planejamento {
  ws: ExcelJS.Worksheet
  /** primeira linha de dados (depois do cabeçalho) */
  inicio: number
  item: number | null
  desc: number
  und: number
  quant: number | null
  unit: number | null
  total: number | null
  /** soma da distribuição da linha (a coluna "Total" depois do total): só a linha de item tem */
  dist: number | null
  /** colunas de mês do calendário, em ordem */
  meses: Array<{ col: number; indice: number }>
}

/** Mês do calendário de uma célula de data (ou número de série do Excel formatado como data). */
function mesDaCelula(cell: ExcelJS.Cell): number | null {
  const v = rawValue(cell)
  let d: Date | null = null
  if (v instanceof Date) d = v
  else if (
    typeof v === 'number' &&
    v > 20000 &&
    v < 80000 &&
    /[dmy]/i.test(String(cell.numFmt ?? ''))
  )
    d = new Date(Date.UTC(1899, 11, 30) + v * 86_400_000)
  if (!d || Number.isNaN(d.getTime())) return null
  return d.getUTCFullYear() * 12 + d.getUTCMonth()
}

/**
 * Acha a aba de planejamento: um cabeçalho com ITEM (ou QUANT.), DESCRIÇÃO e UND e, na linha de baixo (ou nela), os
 * meses em data. No cabeçalho em duas linhas, "VALOR" fica em cima de "UNITÁRIO" e "TOTAL", e a coluna "Total"
 * seguinte é a soma da distribuição.
 */
function acharPlanejamento(wb: ExcelJS.Workbook): Planejamento | null {
  const abas = [...wb.worksheets].sort(
    (a, b) => Number(/indireto/i.test(b.name)) - Number(/indireto/i.test(a.name))
  )
  for (const ws of abas) {
    for (let r = 1; r <= Math.min(ws.rowCount, 60); r++) {
      const row = ws.getRow(r)
      const col: Record<string, number> = {}
      for (let c = 1; c <= Math.min(row.cellCount, 120); c++) {
        const k = headerKey(cellText(row.getCell(c))).replace(/[.:]/g, '')
        if (!k) continue
        if (k === 'item' && !col.item) col.item = c
        else if ((k === 'descricao' || k === 'discriminacao') && !col.desc) col.desc = c
        else if ((k === 'und' || k === 'un' || k === 'unid' || k === 'unidade') && !col.und)
          col.und = c
        else if (k.startsWith('quant') && !col.quant) col.quant = c
        else if (k.startsWith('valor') && !col.unit) col.unit = c
        else if (k === 'total') col.total ? (col.dist ??= c) : (col.total = c)
      }
      if (!col.desc || !col.und || (!col.item && !col.quant)) continue
      let meses: Array<{ col: number; indice: number }> = []
      let linhaMeses = r
      for (const rr of [r + 1, r]) {
        const linha = ws.getRow(rr)
        const achados: Array<{ col: number; indice: number }> = []
        for (let c = col.desc + 1; c <= Math.min(linha.cellCount, 400); c++) {
          const m = mesDaCelula(linha.getCell(c))
          if (m !== null) achados.push({ col: c, indice: m })
        }
        if (achados.length) {
          meses = achados
          linhaMeses = rr
          break
        }
      }
      if (meses.length === 0) continue
      const primeiroMes = meses[0]!.col
      // cabeçalho em duas linhas: UNITÁRIO, TOTAL e Total (distribuição) embaixo
      if (linhaMeses === r + 1) {
        const baixo = ws.getRow(r + 1)
        const totais: number[] = []
        for (let c = col.desc + 1; c < primeiroMes; c++) {
          const k = headerKey(cellText(baixo.getCell(c)))
          if (k.startsWith('unit')) col.unit = c
          if (k === 'total') totais.push(c)
        }
        if (totais.length) {
          col.total = totais[0]!
          if (totais[1]) col.dist = totais[1]
        }
      }
      return {
        ws,
        inicio: linhaMeses + 1,
        item: col.item ?? null,
        desc: col.desc,
        und: col.und,
        quant: col.quant ?? null,
        unit: col.unit ?? null,
        total: col.total && col.total < primeiroMes ? col.total : null,
        dist: col.dist && col.dist < primeiroMes ? col.dist : null,
        meses: meses.sort((a, b) => a.col - b.col)
      }
    }
  }
  return null
}

/**
 * Lê a aba do indireto de uma planilha de planejamento. Cada linha de item vira uma linha avulsa que reproduz o
 * custo de cada mês da planilha (total × fração do mês):
 *  - com valor unitário: o preço é o unitário e a quantidade do mês é a fração × a quantidade;
 *  - sem valor unitário (mão de obra, locação, combustível: só o total do período), o preço é o do mês, total ÷
 *    (quantidade × meses com valor), e a quantidade do mês é a fração × meses × quantidade (1 pessoa = 1 por mês).
 */
function lerPlanejamento(p: Planejamento, ctx: ContextoGradeIndireto): ResultadoGradeIndireto {
  const { ws } = p
  const sheet = ws.name
  const errosGerais: RowError[] = []
  const naGrade = chavesDaGrade(ctx.grade)
  const doCadastro = indices(ctx.recursos.filter((r) => r.grupo === 'MO' || r.grupo === 'MVE'))
  const num = (r: ExcelJS.Row, c: number | null): number | null =>
    c ? parseNumeroCell(r.getCell(c)).value : null
  // linha de item: tem unidade, quantidade, preço ou a soma da distribuição; o título só tem o total
  const ehLinhaDeItem = (row: ExcelJS.Row): boolean =>
    cellText(row.getCell(p.und)) !== '' ||
    num(row, p.quant) !== null ||
    num(row, p.unit) !== null ||
    num(row, p.dist) !== null

  // Mês 1 = o primeiro mês com valor numa linha de item
  let primeiro: number | null = null
  for (let r = p.inicio; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    if (!cellText(row.getCell(p.desc)) || !ehLinhaDeItem(row)) continue
    for (const m of p.meses) {
      const v = num(row, m.col)
      if (v && v > 0 && (primeiro === null || m.indice < primeiro)) primeiro = m.indice
    }
  }
  const mesDe = (indice: number): number => indice - (primeiro ?? indice) + 1

  let grupo: string | null = null
  let subgrupo: string | null = null
  let taxas = 0
  let maiorMes = 0
  const rows: ParsedRow<LinhaGradeIndireto>[] = []
  for (let r = p.inicio; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const descricao = cellText(row.getCell(p.desc))
    if (!descricao || ehTotal(descricao)) continue
    if (ehTaxa(descricao)) {
      taxas++
      continue
    }
    const base = { sheet, row: r }
    const item = p.item ? cellText(row.getCell(p.item)) || null : null
    const erros: RowError[] = []
    const avisos: RowError[] = []

    if (!ehLinhaDeItem(row)) {
      // título: com total = grupo; sem total = subgrupo
      if (num(row, p.total) === null && grupo) subgrupo = descricao
      else {
        grupo = descricao
        subgrupo = null
      }
      rows.push({
        ...base,
        data: {
          row: r,
          tipo: 'grupo',
          item,
          grupo,
          subgrupo,
          descricao,
          avulsa: false,
          codigo: null,
          grupoRecurso: null,
          unidade: '',
          preco: null,
          qtd: {},
          recurso_id: null
        },
        acao: naGrade.grupos.has(caminhoDe(grupo, subgrupo)) ? 'atualizar' : 'criar',
        erros,
        avisos
      })
      continue
    }

    // a quantidade às vezes vem na coluna da unidade (número no lugar da unidade)
    const undBruta = num(row, p.und)
    const undTexto = cellText(row.getCell(p.und))
    const unidadePlanilha = undBruta !== null ? '' : undTexto
    const quant = num(row, p.quant) ?? undBruta
    const unit = num(row, p.unit)
    const total = num(row, p.total)
    const dist = p.meses
      .map((m) => ({ k: mesDe(m.indice), v: num(row, m.col) ?? 0 }))
      .filter((x) => x.v > 0)
    const soma = dist.reduce((s, x) => s + x.v, 0)
    const qtd: Record<string, number> = {}
    const somar = (k: number, v: number): void => {
      const q = seis((qtd[String(k)] ?? 0) + v)
      if (q > 0) qtd[String(k)] = q
    }
    let preco: number | null = null
    let unidade = unidadePlanilha
    // sem preço unitário: a quantidade é de pessoas (ou equipamentos) por mês
    let porPessoa = false
    const custoTotal = total ?? (unit !== null && quant !== null ? unit * quant : null)
    if (custoTotal && custoTotal > 0 && dist.length > 0) {
      // fração de cada mês (a distribuição pode não somar 1)
      const frac = (v: number): number => (Math.abs(soma - 1) < 0.002 ? v : v / soma)
      if (Math.abs(soma - 1) >= 0.002 && soma > 0)
        avisos.push({
          ...base,
          code: 'DISTRIBUICAO_INCOMPLETA',
          msg: `A distribuição soma ${(soma * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%: o total da linha foi repartido na mesma proporção.`,
          nivel: 'aviso'
        })
      let alvo: number
      if (unit !== null && unit > 0) {
        preco = unit
        alvo = custoTotal / unit
      } else {
        const n = dist.length
        porPessoa = true
        const pessoas = quant && quant > 0 ? quant : 1
        preco = custoTotal / (pessoas * n)
        alvo = n * pessoas
        unidade = unidade || 'mês'
      }
      for (const x of dist) somar(x.k, frac(x.v) * alvo)
      // o último mês recebe a sobra do arredondamento: a soma dos meses é a quantidade da linha
      const ultimo = String(dist[dist.length - 1]!.k)
      const sobra = seis(alvo) - Object.values(qtd).reduce((a, v) => a + v, 0)
      if (qtd[ultimo] !== undefined && Math.abs(sobra) > 1e-9) somar(Number(ultimo), sobra)
    } else if (custoTotal && custoTotal > 0) {
      preco = custoTotal
      qtd['1'] = 1
      unidade = unidade || 'vb'
      avisos.push({
        ...base,
        code: 'SEM_DISTRIBUICAO',
        msg: 'A linha não tem distribuição mês a mês: o total foi para o Mês 1.',
        nivel: 'aviso'
      })
    }
    for (const k of Object.keys(qtd)) maiorMes = Math.max(maiorMes, Number(k))

    const linha: LinhaGradeIndireto = {
      row: r,
      tipo: 'linha',
      item,
      grupo,
      subgrupo,
      descricao,
      avulsa: true,
      codigo: null,
      grupoRecurso: null,
      unidade: unidade || 'un',
      preco: preco === null ? null : Math.round(preco * 10_000) / 10_000,
      qtd,
      recurso_id: null
    }
    // linha do grupo de mão de obra lida como pessoas: entra no efetivo do mês (refeição, alojamento…)
    if (porPessoa && /\bmao de obra\b/.test(normalizeTxt(`${grupo ?? ''} ${subgrupo ?? ''}`)))
      linha.conta_efetivo = true
    const mesmos = doCadastro.porNome.get(normalizeTxt(descricao)) ?? []
    if (mesmos.length === 1) {
      const rec = mesmos[0]!
      linha.sugerido = {
        id: rec.id,
        rotulo: rec.codigo ? `${rec.codigo} ${rec.nome}` : rec.nome,
        preco: rec.preco_vigente == null ? null : Number(rec.preco_vigente),
        unidade: rec.unidade
      }
      if (
        !/^(mes|un|und|unid|unidade|pessoa|pessoas)$/.test(
          normalizeTxt(rec.unidade).replace(/[.]/g, '')
        )
      )
        avisos.push({
          ...base,
          col: 'Und',
          code: 'UNIDADE_DIFERENTE',
          msg: `O recurso ${linha.sugerido.rotulo} do cadastro é em "${rec.unidade}": ligado ao cadastro, a quantidade do mês (pessoas ou equipamentos) vale nessa unidade. Confira antes de ligar.`,
          nivel: 'aviso'
        })
    }
    if (Object.keys(qtd).length === 0) {
      rows.push({ ...base, data: linha, acao: 'pular', motivo: 'linha zerada', erros, avisos })
      continue
    }
    const acao = naGrade.linhas.has(chaveLinha(caminhoDe(grupo, subgrupo), linha))
      ? 'atualizar'
      : 'criar'
    rows.push({ ...base, data: linha, acao, erros, avisos })
  }
  if (taxas > 0)
    errosGerais.push({
      sheet,
      row: 0,
      code: 'TAXAS_FORA',
      msg: 'Taxa de administração, impostos e fundo de reserva ficaram de fora: cadastre na tela de Taxas.',
      nivel: 'aviso'
    })
  const meses = Math.max(ctx.meses, maiorMes)
  if (maiorMes > MAX_MESES)
    errosGerais.push({
      sheet,
      row: 0,
      code: 'MES_ALEM_DO_LIMITE',
      msg: `A planilha tem ${maiorMes} meses e a grade vai até ${MAX_MESES}.`,
      nivel: 'erro'
    })
  else if (maiorMes > ctx.meses)
    errosGerais.push({
      sheet,
      row: 0,
      code: 'GRADE_AUMENTA',
      msg: `A planilha tem ${maiorMes} meses: a grade passa de ${ctx.meses} para ${maiorMes} meses.`,
      nivel: 'aviso'
    })
  return { rows, errosGerais, resumo: resumoDe(rows), formato: 'planejamento', meses }
}

// ─── envio ──────────────────────────────────────────────────────────────────

export interface EnvioImportacao {
  grupos: Array<{ id: string; parent_id: string | null; nome: string; ordem: number }>
  insumos: Array<{
    insumo_id: string
    recurso_id?: string
    recurso?: {
      grupo: string
      codigo: string | null
      nome: string
      unidade: string
      preco: number | null
    }
    descricao?: string
    unidade?: string
    preco?: number | null
    grupo_id: string | null
    ordem: number
    qtd: Record<string, number | null>
    regra?: RegraIndireto | null
    regra_param?: ParamRegra | null
    conta_efetivo?: boolean | null
    come_na_obra?: boolean
  }>
  /** linhas da grade atual que o arquivo não traz (saem no "substituir") */
  ficamDeFora: InsumoIndireto[]
}

/**
 * Linhas válidas → grupos e linhas de `indireto_grade_salvar`. O grupo do arquivo que já existe na grade (mesmo nome,
 * debaixo do mesmo grupo) mantém o id; a linha que já existe (mesmo grupo e mesmo recurso, ou a mesma descrição)
 * também. Cada linha leva todos os meses (vazio = `null`), para ficar igual ao arquivo também no modo "mesclar".
 * Recurso novo vai pelo grupo, código, nome, unidade e preço. Com `ligarCadastro`, a linha da planilha de
 * planejamento que tem recurso de mesmo nome no cadastro entra como linha do cadastro.
 */
export function gradeIndiretoParaEnvio(
  rows: ParsedRow<LinhaGradeIndireto>[],
  meses: number,
  grade?: GradeIndireto,
  opcoes: { ligarCadastro?: boolean; novoId?: () => string } = {}
): EnvioImportacao {
  const novoId = opcoes.novoId ?? (() => crypto.randomUUID())
  const gruposAtuais = grade?.grupos ?? []
  const caminhoAtual = caminhosDosGrupos(gruposAtuais)
  const idPorCaminho = new Map<string, string>()
  for (const g of gruposAtuais) idPorCaminho.set(caminhoAtual.get(g.id)!, g.id)
  const linhasAtuais = new Map<string, InsumoIndireto[]>()
  for (const i of grade?.insumos ?? []) {
    const k = chaveLinha(caminhoAtual.get(i.grupo_id ?? '') ?? '', i)
    linhasAtuais.set(k, [...(linhasAtuais.get(k) ?? []), i])
  }

  const grupos: EnvioImportacao['grupos'] = []
  const usados = new Set<string>()
  const grupoDe = (grupo: string | null, sub: string | null): string | null => {
    if (!grupo) return null
    const kg = caminhoDe(grupo, null)
    let idG = grupos.find((g) => g.parent_id === null && normalizeTxt(g.nome) === kg)?.id
    if (!idG) {
      idG = idPorCaminho.get(kg) ?? novoId()
      grupos.push({ id: idG, parent_id: null, nome: grupo, ordem: grupos.length })
    }
    if (!sub) return idG
    const ks = caminhoDe(grupo, sub)
    let idS = grupos.find(
      (g) => g.parent_id === idG && normalizeTxt(g.nome) === normalizeTxt(sub)
    )?.id
    if (!idS) {
      const atual = idPorCaminho.get(ks)
      idS = atual && gruposAtuais.find((g) => g.id === atual)?.parent_id === idG ? atual : novoId()
      grupos.push({ id: idS, parent_id: idG, nome: sub, ordem: grupos.length })
    }
    return idS
  }

  const insumos: EnvioImportacao['insumos'] = []
  for (const r of rows) {
    const d =
      opcoes.ligarCadastro && r.data.avulsa && r.data.sugerido
        ? { ...r.data, avulsa: false, recurso_id: r.data.sugerido.id }
        : r.data
    const grupoId = grupoDe(d.grupo, d.subgrupo)
    if (d.tipo === 'grupo') continue
    const caminho = caminhoDe(d.grupo, d.subgrupo)
    const atual = (linhasAtuais.get(chaveLinha(caminho, d)) ?? []).find(
      (i) => !usados.has(i.insumo_id)
    )
    if (atual) usados.add(atual.insumo_id)
    const qtd: Record<string, number | null> = {}
    for (let k = 1; k <= meses; k++) qtd[String(k)] = d.qtd[String(k)] ?? null
    const comum = {
      insumo_id: atual?.insumo_id ?? novoId(),
      grupo_id: grupoId,
      ordem: insumos.length,
      // a linha calculada pelo efetivo não leva quantidade: o banco calcula
      qtd: d.regra ? {} : qtd,
      ...(d.regra !== undefined
        ? { regra: d.regra, regra_param: d.regra ? (d.regra_param ?? {}) : null }
        : {}),
      ...(d.conta_efetivo !== undefined ? { conta_efetivo: d.conta_efetivo } : {}),
      ...(d.come_na_obra !== undefined ? { come_na_obra: d.come_na_obra } : {})
    }
    if (d.avulsa)
      insumos.push({ ...comum, descricao: d.descricao, unidade: d.unidade, preco: d.preco })
    else if (d.recurso_id) insumos.push({ ...comum, recurso_id: d.recurso_id })
    else
      insumos.push({
        ...comum,
        recurso: {
          grupo: d.grupoRecurso ?? 'ADM',
          codigo: d.codigo,
          nome: d.descricao,
          unidade: d.unidade || 'mês',
          preco: d.preco
        }
      })
  }
  const ficamDeFora = (grade?.insumos ?? []).filter((i) => !usados.has(i.insumo_id))
  return { grupos, insumos, ficamDeFora }
}
