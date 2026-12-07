/**
 * Consumo de materiais e combustível do período (função do banco `consumo_materiais`, migração 0091).
 *
 * Material dos serviços que controlam material: pela composição (o que o produzido deveria ter consumido) × lançado
 * na produção × saiu do estoque. Combustível: pelas composições de todos os serviços produzidos × saiu do estoque.
 * Tudo na unidade do recurso; a comparação com o estoque é por material, porque a saída não diz o serviço.
 */

export interface ConsumoNaoConvertido {
  unidade: string
  quantidade: number
}

export interface ConsumoAtivo {
  id: string
  nome: string
  tipo: 'tanque' | 'deposito'
  /** unidade do ativo (tanque: L) */
  unidade: string
  /** saídas do período, na unidade do ativo */
  saida: number
  /** saídas convertidas para a unidade do recurso */
  convertido: number
  /** saídas que não deu para converter (tanque de material em massa sem densidade), na unidade do ativo */
  sem_conversao: number
}

export interface ConsumoServicoMaterial {
  item_orcamentario_id: string
  codigo: string
  descricao: string
  unidade: string | null
  /** o serviço controla este material (false = só lançou) */
  controla: boolean
  produzido: number
  producoes: number
  /** lançamentos do serviço controlado sem a quantidade do material */
  producoes_sem_material: number
  /** null = a composição do serviço não tem este material */
  composicao: number | null
  lancado: number
  lancado_sem_conversao: ConsumoNaoConvertido[]
}

export interface ConsumoMaterial {
  recurso_id: string
  codigo: string | null
  nome: string
  unidade: string
  /** null = nenhuma composição produzida no período tem este material */
  composicao: number | null
  lancado: number
  /** null = sem tanque ou depósito deste material */
  estoque: number | null
  tem_estoque: boolean
  servicos: ConsumoServicoMaterial[]
  /** serviços que não controlam o material mas o consomem pela composição */
  outros: { composicao: number; servicos: number }
  ativos: ConsumoAtivo[]
}

export interface ConsumoServicoCombustivel {
  item_orcamentario_id: string | null
  codigo: string | null
  descricao: string | null
  unidade: string | null
  produzido: number
  composicao: number
}

export interface ConsumoCombustivel {
  recurso_id: string
  codigo: string | null
  nome: string
  unidade: string
  composicao: number
  estoque: number | null
  tem_estoque: boolean
  servicos: ConsumoServicoCombustivel[]
  ativos: ConsumoAtivo[]
}

export interface ConsumoMateriais {
  de: string
  ate: string
  materiais: ConsumoMaterial[]
  combustiveis: ConsumoCombustivel[]
}

const n = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v))
const nOuNulo = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : Number(v)
const lista = <T>(v: unknown, f: (x: Record<string, unknown>) => T): T[] =>
  Array.isArray(v) ? v.map((x) => f((x ?? {}) as Record<string, unknown>)) : []

function lerAtivo(a: Record<string, unknown>): ConsumoAtivo {
  return {
    id: String(a.id),
    nome: String(a.nome ?? ''),
    tipo: a.tipo === 'deposito' ? 'deposito' : 'tanque',
    unidade: String(a.unidade ?? ''),
    saida: n(a.saida),
    convertido: n(a.convertido),
    sem_conversao: n(a.sem_conversao)
  }
}

/** Lê a resposta do banco (números chegam como número ou texto; o que faltar vira zero ou vazio). */
export function lerConsumo(bruto: unknown): ConsumoMateriais {
  const r = (bruto ?? {}) as Record<string, unknown>
  return {
    de: String(r.de ?? ''),
    ate: String(r.ate ?? ''),
    materiais: lista(r.materiais, (m) => ({
      recurso_id: String(m.recurso_id),
      codigo: (m.codigo as string | null) ?? null,
      nome: String(m.nome ?? ''),
      unidade: String(m.unidade ?? ''),
      composicao: nOuNulo(m.composicao),
      lancado: n(m.lancado),
      estoque: nOuNulo(m.estoque),
      tem_estoque: m.tem_estoque === true,
      servicos: lista(m.servicos, (s) => ({
        item_orcamentario_id: String(s.item_orcamentario_id),
        codigo: String(s.codigo ?? ''),
        descricao: String(s.descricao ?? ''),
        unidade: (s.unidade as string | null) ?? null,
        controla: s.controla === true,
        produzido: n(s.produzido),
        producoes: n(s.producoes),
        producoes_sem_material: n(s.producoes_sem_material),
        composicao: nOuNulo(s.composicao),
        lancado: n(s.lancado),
        lancado_sem_conversao: lista(s.lancado_sem_conversao, (x) => ({
          unidade: String(x.unidade ?? ''),
          quantidade: n(x.quantidade)
        }))
      })),
      outros: {
        composicao: n((m.outros as Record<string, unknown> | undefined)?.composicao),
        servicos: n((m.outros as Record<string, unknown> | undefined)?.servicos)
      },
      ativos: lista(m.ativos, lerAtivo)
    })),
    combustiveis: lista(r.combustiveis, (c) => ({
      recurso_id: String(c.recurso_id),
      codigo: (c.codigo as string | null) ?? null,
      nome: String(c.nome ?? ''),
      unidade: String(c.unidade ?? ''),
      composicao: n(c.composicao),
      estoque: nOuNulo(c.estoque),
      tem_estoque: c.tem_estoque === true,
      servicos: lista(c.servicos, (s) => ({
        item_orcamentario_id: (s.item_orcamentario_id as string | null) ?? null,
        codigo: (s.codigo as string | null) ?? null,
        descricao: (s.descricao as string | null) ?? null,
        unidade: (s.unidade as string | null) ?? null,
        produzido: n(s.produzido),
        composicao: n(s.composicao)
      })),
      ativos: lista(c.ativos, lerAtivo)
    }))
  }
}

/** Diferença em % sobre o que a composição pede (null quando não há base para comparar). */
export function diferencaPct(valor: number | null, composicao: number | null): number | null {
  if (valor === null || composicao === null || !(composicao > 0)) return null
  return ((valor - composicao) / composicao) * 100
}

/** Até 5% fica neutro; acima de 5% pede atenção; acima de 10% é alerta (para mais ou para menos). */
export function tomDiferenca(pct: number | null): 'neutro' | 'atencao' | 'alerta' {
  if (pct === null) return 'neutro'
  const a = Math.abs(pct)
  return a > 10 ? 'alerta' : a > 5 ? 'atencao' : 'neutro'
}
