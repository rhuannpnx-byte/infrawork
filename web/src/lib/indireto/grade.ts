/**
 * Composição mês a mês de um indireto analítico, como o banco devolve em `indireto_analitico_json`, e o custo dela.
 *
 * A regra dos centavos é a do banco (`fn_indireto_recalc`): o custo de cada mês é a soma de quantidade × preço das
 * linhas, arredondada em centavos (meio para cima); o total do item é a soma dos meses. Arredondar só o total, ou
 * célula a célula, dá outro número.
 *
 * A composição pode ter grupos e subgrupos (um nível) e dois tipos de linha: a do cadastro (recurso, ao preço
 * vigente) e a avulsa (descrição, unidade e preço próprios). O subtotal de um grupo soma as linhas sem arredondar
 * no meio e só arredonda no fim: é o número que bate com a planilha de quem montou o indireto.
 */
import Decimal from 'decimal.js'
import type { ParamRegra, RegraIndireto } from './efetivo'

export interface GrupoIndireto {
  id: string
  /** grupo de cima, quando é subgrupo (um nível só) */
  parent_id: string | null
  nome: string
  ordem: number
}

export interface InsumoIndireto {
  insumo_id: string
  /** recurso do cadastro; `null` na linha avulsa */
  recurso_id: string | null
  /** grupo da composição onde a linha fica; `null` = sem grupo */
  grupo_id?: string | null
  /** linha avulsa: descrição, unidade e preço da própria linha */
  avulsa?: boolean
  codigo: string | null
  /** nome do recurso ou a descrição da linha avulsa */
  nome: string
  /** grupo do recurso (MO, MVE, COMBUSTIVEL, MATERIAL ou ADM); `null` na linha avulsa */
  grupo: string | null
  unidade: string
  /** preço vigente do recurso ou o preço da linha avulsa; `null` = sem preço (conta zero) */
  preco: number | null
  ordem: number
  observacao: string | null
  /** linha calculada pelo efetivo do mês (`lib/indireto/efetivo.ts`); ausente ou `null` = quantidade digitada */
  regra?: RegraIndireto | null
  /** parâmetros da regra, já completos com os padrões pelo banco */
  regra_param?: ParamRegra | null
  /** a linha é de pessoas e entra no efetivo; `null` = automático (linha do cadastro de mão de obra) */
  conta_efetivo?: boolean | null
  /** falso = as pessoas da linha não comem na obra (ficam fora das refeições) */
  come_na_obra?: boolean
  /** quantidade por mês da obra: a chave é o número do mês (1..meses); mês sem chave = zero */
  qtd: Record<string, number>
}

export interface GradeIndireto {
  /** quantos meses a grade tem (Mês 1 = mês do início do plano) */
  meses: number
  /** grupos e subgrupos da composição (ausente nas grades guardadas antes dos grupos) */
  grupos?: GrupoIndireto[]
  insumos: InsumoIndireto[]
}

const centavos = (v: Decimal): number => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()

/** Custo exato (sem arredondar) de cada mês das linhas, índice 0 = Mês 1. */
function somaExataPorMes(insumos: InsumoIndireto[], meses: number): Decimal[] {
  const soma = Array.from({ length: Math.max(0, meses) }, () => new Decimal(0))
  for (const ins of insumos) {
    if (ins.preco === null) continue
    for (const [mes, qtd] of Object.entries(ins.qtd)) {
      const i = Number(mes) - 1
      if (!Number.isInteger(i) || i < 0 || i >= soma.length) continue
      soma[i] = soma[i]!.plus(new Decimal(qtd).times(ins.preco))
    }
  }
  return soma
}

/** Custo de cada mês em reais (índice 0 = Mês 1), já arredondado em centavos. */
export function custoPorMes(grade: GradeIndireto): number[] {
  return somaExataPorMes(grade.insumos, grade.meses).map(centavos)
}

/** Total do item: a soma dos meses (cada um já em centavos). É o `valor_total` que o banco grava. */
export function totalDaGrade(grade: GradeIndireto): number {
  return custoPorMes(grade)
    .reduce((a, v) => a.plus(v), new Decimal(0))
    .toNumber()
}

/**
 * Custo de um insumo em todos os meses (quantidade total × preço), em centavos. Serve para a linha da grade; a soma
 * das linhas pode diferir do total do item em centavos, porque o total é arredondado por mês.
 */
export function custoDoInsumo(insumo: InsumoIndireto, meses: number): number {
  if (insumo.preco === null) return 0
  let qtd = new Decimal(0)
  for (const [mes, q] of Object.entries(insumo.qtd)) {
    const i = Number(mes)
    if (Number.isInteger(i) && i >= 1 && i <= meses) qtd = qtd.plus(q)
  }
  return centavos(qtd.times(insumo.preco))
}

/** Quantidade total da linha nos meses da grade. */
export function qtdDoInsumo(insumo: InsumoIndireto, meses: number): number {
  let qtd = new Decimal(0)
  for (const [mes, q] of Object.entries(insumo.qtd)) {
    const i = Number(mes)
    if (Number.isInteger(i) && i >= 1 && i <= meses) qtd = qtd.plus(q)
  }
  return qtd.toNumber()
}

export const gruposDe = (g: GradeIndireto): GrupoIndireto[] => g.grupos ?? []

/** Grupos usuais de um indireto de obra rodoviária, para começar a composição (cada um pode ser renomeado). */
export const GRUPOS_SUGERIDOS: readonly string[] = [
  'Mão de obra indireta',
  'Locação de veículos e equipamentos',
  'Combustível e lubrificantes',
  'Material de obra',
  'Aluguéis',
  'Taxas, seguros e licenças',
  'Água, energia, telefone e internet',
  'Viagens e transporte',
  'Serviços de terceiros',
  'Alimentação',
  'Controle tecnológico',
  'Segurança do trabalho',
  'Cursos e treinamentos',
  'Mobilização e desmobilização'
]

/** Ids do grupo e dos subgrupos dele. */
export function idsDoGrupo(grade: GradeIndireto, grupoId: string): Set<string> {
  const ids = new Set([grupoId])
  for (const g of gruposDe(grade)) if (g.parent_id === grupoId) ids.add(g.id)
  return ids
}

/** Linhas do grupo, incluindo as dos subgrupos. */
export function insumosDoGrupo(grade: GradeIndireto, grupoId: string): InsumoIndireto[] {
  const ids = idsDoGrupo(grade, grupoId)
  return grade.insumos.filter((i) => i.grupo_id != null && ids.has(i.grupo_id))
}

/**
 * Subtotal do grupo (com os subgrupos): por mês e no total. Soma as linhas sem arredondar e arredonda no fim; o
 * subtotal do mês é arredondado só para mostrar.
 */
export function subtotalDoGrupo(
  grade: GradeIndireto,
  grupoId: string
): { porMes: number[]; total: number } {
  const exato = somaExataPorMes(insumosDoGrupo(grade, grupoId), grade.meses)
  return {
    porMes: exato.map(centavos),
    total: centavos(exato.reduce((a, v) => a.plus(v), new Decimal(0)))
  }
}

/** Uma linha da grade na ordem da tela: título de grupo ou subgrupo, ou linha de insumo. */
export type LinhaEstrutura =
  | {
      tipo: 'grupo'
      /** número na planilha: 4 (grupo) ou 4.1 (subgrupo) */
      numero: string
      nivel: 0 | 1
      grupo: GrupoIndireto
    }
  | {
      tipo: 'insumo'
      numero: string
      /** 0 = sem grupo; 1 = no grupo; 2 = no subgrupo */
      nivel: 0 | 1 | 2
      insumo: InsumoIndireto
    }

const porOrdem = <T extends { ordem: number }>(a: T, b: T): number => a.ordem - b.ordem
const linhasPorOrdem = (a: InsumoIndireto, b: InsumoIndireto): number =>
  a.ordem - b.ordem ||
  a.nome.localeCompare(b.nome, 'pt-BR') ||
  a.insumo_id.localeCompare(b.insumo_id)

/**
 * A grade na ordem da tela e da planilha: primeiro as linhas sem grupo, depois cada grupo com as linhas dele e os
 * subgrupos (com as linhas deles). Numeração como nas planilhas de planejamento: grupo 4, linha 4.1; com subgrupo,
 * subgrupo 4.1 e linha 4.1.1 (as linhas diretas do grupo vêm antes dos subgrupos na contagem).
 */
export function estruturaDaGrade(grade: GradeIndireto): LinhaEstrutura[] {
  const grupos = gruposDe(grade)
  const ids = new Set(grupos.map((g) => g.id))
  const porGrupo = new Map<string | null, InsumoIndireto[]>()
  for (const ins of grade.insumos) {
    // linha num grupo que não veio (grade antiga ou grupo apagado) entra como sem grupo
    const k = ins.grupo_id && ids.has(ins.grupo_id) ? ins.grupo_id : null
    porGrupo.set(k, [...(porGrupo.get(k) ?? []), ins])
  }
  const out: LinhaEstrutura[] = []
  const soltas = (porGrupo.get(null) ?? []).slice().sort(linhasPorOrdem)
  soltas.forEach((insumo, i) =>
    out.push({ tipo: 'insumo', numero: String(i + 1), nivel: 0, insumo })
  )
  const raizes = grupos.filter((g) => !g.parent_id || !ids.has(g.parent_id)).sort(porOrdem)
  raizes.forEach((g, gi) => {
    const ng = String(gi + 1)
    out.push({ tipo: 'grupo', numero: ng, nivel: 0, grupo: g })
    const diretas = (porGrupo.get(g.id) ?? []).slice().sort(linhasPorOrdem)
    diretas.forEach((insumo, i) =>
      out.push({ tipo: 'insumo', numero: `${ng}.${i + 1}`, nivel: 1, insumo })
    )
    const subs = grupos.filter((s) => s.parent_id === g.id).sort(porOrdem)
    subs.forEach((s, si) => {
      const ns = `${ng}.${diretas.length + si + 1}`
      out.push({ tipo: 'grupo', numero: ns, nivel: 1, grupo: s })
      ;(porGrupo.get(s.id) ?? [])
        .slice()
        .sort(linhasPorOrdem)
        .forEach((insumo, i) =>
          out.push({ tipo: 'insumo', numero: `${ns}.${i + 1}`, nivel: 2, insumo })
        )
    })
  })
  return out
}
