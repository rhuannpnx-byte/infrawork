/**
 * Modelo de importação das quantidades de um local (a memória por km e lado da conserva): uma linha por faixa de km e
 * serviço, com a área prevista de cada lado do local em m². "Geral (diagrama)" é a área que o diagrama da rodovia usa;
 * um serviço é a área prevista só para ele. O modelo baixado já vem com as quantidades que o local tem; ao importar,
 * as de cada serviço que aparece no arquivo são trocadas pelas do arquivo e as dos outros serviços ficam.
 */
import type ExcelJS from 'exceljs'
import { kmDaPosicao, posicaoDoKm } from '@/lib/xlsx/conserva/layouts'
import type { LocalMemoria } from '@/lib/xlsx/memoria/ler'
import type { Lado } from '@/types/conserva'
import type { ObraTrechoMemoria } from '@/types/conserva-mapa'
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
import { getSheet, normalizeTxt, parseSheet } from '../parse-sheet'

export const ABA_QUANTIDADES = 'Quantidades'
/** o rótulo da memória geral (sem serviço) na coluna Serviço */
export const ROTULO_GERAL = 'Geral (diagrama)'
const GERAL = '__geral'
const ORDEM: Lado[] = ['LD', 'CC', 'LE']

export interface ServicoQuantidade {
  id: string
  descricao: string
  unidade: string | null
}

export interface LinhaQuantidade {
  row: number
  /** null = a memória geral do local */
  servico_id: string | null
  servico: string
  km_inicial: number
  km_final: number
  areas: { lado: Lado | null; area_m2: number }[]
}

/** Os lados do local, na ordem LD, CC, LE (local sem lados: um só, sem lado). */
export const ladosDoLocal = (l: Pick<LocalMemoria, 'lado_rotulos'>): (Lado | null)[] => {
  const lados = ORDEM.filter((x) => !!l.lado_rotulos?.[x])
  return lados.length ? lados : [null]
}

const chaveLado = (l: Lado | null): string => `area_${l ?? 'unica'}`
const rotuloDoLado = (l: Lado | null, local: Pick<LocalMemoria, 'lado_rotulos'>): string =>
  l ? (local.lado_rotulos?.[l] ?? l) : 'Área'

/** O nome de cada serviço na lista (a descrição; repetida, com a unidade). */
export function nomesDosServicos(servicos: readonly ServicoQuantidade[]): Map<string, string> {
  const vezes = new Map<string, number>()
  for (const s of servicos)
    vezes.set(normalizeTxt(s.descricao), (vezes.get(normalizeTxt(s.descricao)) ?? 0) + 1)
  return new Map(
    servicos.map((s) => [
      s.id,
      (vezes.get(normalizeTxt(s.descricao)) ?? 0) > 1 && s.unidade
        ? `${s.descricao} (${s.unidade})`
        : s.descricao
    ])
  )
}

/** Os km das pontas do local (o menor e o maior), na numeração dele. */
export function kmDoLocal(local: LocalMemoria): { min: number; max: number } {
  const a = kmDaPosicao(0, local)
  const b = kmDaPosicao(Number(local.comprimento_m ?? 0), local)
  return { min: Math.min(a, b), max: Math.max(a, b) }
}

const fmtKm = (k: number): string =>
  k.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })

export function specQuantidades(
  local: LocalMemoria,
  servicos: readonly ServicoQuantidade[]
): TemplateSpec {
  const nomes = nomesDosServicos(servicos)
  const { min, max } = kmDoLocal(local)
  const lados = ladosDoLocal(local)
  const map: Record<string, string> = { [normalizeTxt(ROTULO_GERAL)]: GERAL }
  for (const [id, nome] of nomes) map[normalizeTxt(nome)] = id
  const colunasLados: ColumnSpec[] = lados.map((l) => ({
    key: chaveLado(l),
    header: `${rotuloDoLado(l, local)} (m²)`,
    tipo: 'number',
    min: 0,
    width: 16,
    numFmt: '#,##0.00',
    help: l
      ? `Área prevista no lado ${rotuloDoLado(l, local)}, em m². Em branco: sem área neste lado.`
      : 'Área prevista na faixa, em m².'
  }))
  return {
    fileName: `quantidades-${normalizeTxt(local.nome).replace(/[^a-z0-9]+/g, '-')}.xlsx`,
    titulo: `Modelo de importação — Quantidades de ${local.nome}`,
    versao: 'quantidades v1',
    sheets: [
      {
        name: ABA_QUANTIDADES,
        columns: [
          {
            key: 'servico',
            header: 'Serviço',
            required: true,
            tipo: 'enum',
            enum: {
              values: [ROTULO_GERAL, ...nomes.values()],
              map,
              synonyms: { geral: GERAL, diagrama: GERAL }
            },
            width: 36,
            help: `"${ROTULO_GERAL}" é a área que o diagrama da rodovia usa. Um serviço é a área prevista só para ele.`
          },
          {
            key: 'km_inicial',
            header: 'KM inicial',
            required: true,
            tipo: 'number',
            width: 12,
            numFmt: '0.000',
            help: `Km onde a faixa começa, na numeração de ${local.nome} (de ${fmtKm(min)} a ${fmtKm(max)}).`
          },
          {
            key: 'km_final',
            header: 'KM final',
            required: true,
            tipo: 'number',
            width: 12,
            numFmt: '0.000',
            help: 'Km onde a faixa termina.'
          },
          ...colunasLados
        ]
      }
    ],
    instrucoes: {
      passos: [
        'Preencha a aba "Quantidades": uma linha por faixa de km e serviço, com a área prevista de cada lado em m². Não altere a linha de cabeçalho.',
        `Os km seguem a numeração de ${local.nome}: de ${fmtKm(min)} a ${fmtKm(max)}.`,
        'Salve e importe em Planejamento › Locais e serviços › Quantidades do local › Importar modelo. A prévia mostra o que entra antes de gravar.'
      ],
      regras: [
        'Ao importar, as quantidades de cada serviço que aparece no arquivo são trocadas pelas do arquivo. As dos serviços que não aparecem ficam como estão.',
        'O modelo baixado já vem com as quantidades que o local tem hoje: altere, acrescente ou apague linhas.',
        'As faixas do mesmo serviço não podem se sobrepor no mesmo lado.',
        'Digite números nas colunas de km e de área (não texto).'
      ]
    },
    exemplo: [
      {
        sheet: ABA_QUANTIDADES,
        rows: [0, 1].map((i) => ({
          servico: ROTULO_GERAL,
          km_inicial: min + i,
          km_final: min + i + 1,
          ...Object.fromEntries(colunasLados.map((c, j) => [c.key, [5200, 1800, 4950][j] ?? 0]))
        }))
      }
    ]
  }
}

/** As quantidades que o local tem hoje, no formato do modelo (uma linha por serviço e faixa). */
export function dadosQuantidades(
  local: LocalMemoria,
  memoria: readonly ObraTrechoMemoria[],
  servicos: readonly ServicoQuantidade[]
): Record<string, unknown>[] {
  const nomes = nomesDosServicos(servicos)
  const linhas = new Map<
    string,
    { item: string | null; ini: number; fim: number; areas: Map<string, number> }
  >()
  for (const f of memoria) {
    if (f.trecho_id !== local.id) continue
    const k = `${f.item_orcamentario_id ?? ''}|${f.posicao_inicio_m}|${f.posicao_fim_m}`
    const g = linhas.get(k) ?? {
      item: f.item_orcamentario_id,
      ini: f.posicao_inicio_m,
      fim: f.posicao_fim_m,
      areas: new Map<string, number>()
    }
    g.areas.set(chaveLado(f.lado), (g.areas.get(chaveLado(f.lado)) ?? 0) + f.area_m2)
    linhas.set(k, g)
  }
  return [...linhas.values()]
    .sort(
      (a, b) =>
        (a.item === null ? 0 : 1) - (b.item === null ? 0 : 1) ||
        (nomes.get(a.item ?? '') ?? '').localeCompare(nomes.get(b.item ?? '') ?? '') ||
        a.ini - b.ini
    )
    .map((g) => {
      const k1 = kmDaPosicao(g.ini, local)
      const k2 = kmDaPosicao(g.fim, local)
      return {
        servico: g.item ? (nomes.get(g.item) ?? '') : ROTULO_GERAL,
        km_inicial: Math.min(k1, k2),
        km_final: Math.max(k1, k2),
        ...Object.fromEntries(g.areas)
      }
    })
}

export function gerarModeloQuantidades(
  ctx: TemplateCtx,
  local: LocalMemoria,
  servicos: readonly ServicoQuantidade[],
  memoria: readonly ObraTrechoMemoria[]
): Promise<Blob> {
  return buildTemplateWorkbook(specQuantidades(local, servicos), ctx, {
    dados: { [ABA_QUANTIDADES]: dadosQuantidades(local, memoria, servicos) }
  })
}

export function parseQuantidades(
  wb: ExcelJS.Workbook,
  local: LocalMemoria,
  servicos: readonly ServicoQuantidade[],
  memoria: readonly ObraTrechoMemoria[]
): ParseResult<LinhaQuantidade> {
  const spec = specQuantidades(local, servicos).sheets[0]!
  const parsed = parseSheet<Record<string, unknown>>(getSheet(wb, spec.name), spec)
  const nomes = nomesDosServicos(servicos)
  const lados = ladosDoLocal(local)
  const { min, max } = kmDoLocal(local)
  const comMemoria = new Set(
    memoria.filter((m) => m.trecho_id === local.id).map((m) => m.item_orcamentario_id ?? GERAL)
  )
  const erro = (row: number, code: string, msg: string, col?: string): RowError => ({
    sheet: spec.name,
    row,
    col,
    code,
    msg,
    nivel: 'erro'
  })

  const rows: ParsedRow<LinhaQuantidade>[] = parsed.rows.map((pr) => {
    const d = pr.data
    const sv = (d.servico as string | null) ?? null
    const servico_id = sv && sv !== GERAL ? sv : null
    const kmI = d.km_inicial as number | null | undefined
    const kmF = d.km_final as number | null | undefined
    const areas = lados.flatMap((l) => {
      const v = d[chaveLado(l)] as number | null | undefined
      return v != null && v > 0 ? [{ lado: l, area_m2: v }] : []
    })
    const data: LinhaQuantidade = {
      row: pr.row,
      servico_id,
      servico: servico_id ? (nomes.get(servico_id) ?? '') : ROTULO_GERAL,
      km_inicial: kmI ?? 0,
      km_final: kmF ?? 0,
      areas
    }
    const erros = [...pr.erros]
    if (kmI != null && kmF != null) {
      if (kmF <= kmI)
        erros.push(
          erro(pr.row, 'KM_INVERTIDO', 'O km final precisa ser maior que o inicial.', 'km_final')
        )
      else if (kmI < min - 0.0005 || kmF > max + 0.0005)
        erros.push(
          erro(
            pr.row,
            'KM_FORA_DO_LOCAL',
            `Faixa fora de ${local.nome} (de ${fmtKm(min)} a ${fmtKm(max)}).`,
            'km_inicial'
          )
        )
    }
    const acao: ParsedRow<LinhaQuantidade>['acao'] = erros.length
      ? 'erro'
      : areas.length === 0
        ? 'pular'
        : comMemoria.has(servico_id ?? GERAL)
          ? 'atualizar'
          : 'criar'
    return {
      sheet: spec.name,
      row: pr.row,
      data,
      acao,
      motivo:
        acao === 'pular'
          ? 'sem área'
          : acao === 'atualizar'
            ? 'troca a quantidade atual do serviço'
            : undefined,
      erros,
      avisos: [...pr.avisos]
    }
  })

  // faixas do mesmo serviço e lado não se sobrepõem
  const porChave = new Map<string, ParsedRow<LinhaQuantidade>[]>()
  for (const r of rows) {
    if (r.acao === 'erro' || r.acao === 'pular') continue
    for (const a of r.data.areas) {
      const k = `${r.data.servico_id ?? GERAL}|${a.lado ?? ''}`
      porChave.set(k, [...(porChave.get(k) ?? []), r])
    }
  }
  for (const lista of porChave.values()) {
    lista.sort((a, b) => a.data.km_inicial - b.data.km_inicial)
    for (let i = 1; i < lista.length; i++) {
      const ant = lista[i - 1]!
      const r = lista[i]!
      if (r.data.km_inicial < ant.data.km_final - 0.0005 && r.acao !== 'erro') {
        r.erros.push(
          erro(
            r.row,
            'FAIXA_SOBREPOSTA',
            `A faixa se sobrepõe à da linha ${ant.row} (mesmo serviço e lado).`
          )
        )
        r.acao = 'erro'
      }
    }
  }
  return { rows, errosGerais: parsed.errosGerais, resumo: resumoDe(rows) }
}

/** As faixas para `trecho_memoria_salvar` (em metros do local, do menor para o maior). */
export function linhasParaSalvar(
  local: LocalMemoria,
  rows: readonly ParsedRow<LinhaQuantidade>[]
): Record<string, unknown>[] {
  return rows
    .filter((r) => r.acao === 'criar' || r.acao === 'atualizar')
    .flatMap((r) => {
      const a = posicaoDoKm(r.data.km_inicial, local)
      const b = posicaoDoKm(r.data.km_final, local)
      return r.data.areas.map((x) => ({
        item_orcamentario_id: r.data.servico_id,
        lado: x.lado,
        posicao_inicio_m: Math.min(a, b),
        posicao_fim_m: Math.max(a, b),
        area_m2: x.area_m2,
        rotulo: x.lado ? (local.lado_rotulos?.[x.lado] ?? x.lado) : null,
        origem: 'importacao'
      }))
    })
}
