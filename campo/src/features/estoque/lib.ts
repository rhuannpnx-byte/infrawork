import type {
  AtivoEstoqueDto,
  ConsumoAtivoDto,
  ConsumoDto,
  ConsumoMaterialDto,
  StatusEstoque,
} from '@/types/estoque'
import type { Tom } from '@/features/painel/lib'

/**
 * Regras de exibição do estoque no app (funções puras, testadas em lib.test.ts). As mesmas do web
 * (`web/src/features/estoque/lib/situacao.ts` e `acompanhamento/lib/consumo.ts`): o banco diz o status; a faixa de
 * atenção e o tom da diferença são só de exibição.
 */

const n = (v: unknown): number => Number(v ?? 0) || 0
const nOuNulo = (v: unknown): number | null =>
  v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)

export type SituacaoEstoque = StatusEstoque | 'atencao'

/** Quanto acima do mínimo ainda pede atenção (0,2 = até 20% acima). */
export const FOLGA_DE_ATENCAO = 0.2

/**
 * Vermelho no mínimo ou abaixo dele (`baixo`, `zerado`, `negativo`), amarelo até 20% acima do mínimo (`atencao`) e
 * verde daí para cima. Sem mínimo cadastrado não há faixa de atenção.
 */
export function situacaoDoEstoque(
  a: Pick<AtivoEstoqueDto, 'status' | 'saldo' | 'estoque_minimo'>,
): SituacaoEstoque {
  if (
    a.status === 'normal' &&
    a.saldo != null &&
    a.estoque_minimo > 0 &&
    a.saldo <= a.estoque_minimo * (1 + FOLGA_DE_ATENCAO)
  )
    return 'atencao'
  return a.status
}

export const SITUACAO_INFO: Record<SituacaoEstoque, { label: string; tom: Tom; ordem: number }> = {
  negativo: { label: 'Negativo', tom: 'bad', ordem: 0 },
  zerado: { label: 'Zerado', tom: 'bad', ordem: 1 },
  baixo: { label: 'Abaixo do mínimo', tom: 'bad', ordem: 2 },
  atencao: { label: 'Perto do mínimo', tom: 'warn', ordem: 3 },
  normal: { label: 'Normal', tom: 'ok', ordem: 4 },
  sem_saldo: { label: 'Sem saldo', tom: 'muted', ordem: 5 },
}

/** Pior situação primeiro; na mesma situação, a menor autonomia; depois o nome. */
export function ordenarAtivos(ativos: readonly AtivoEstoqueDto[]): AtivoEstoqueDto[] {
  const aut = (a: AtivoEstoqueDto) => a.autonomia_dias ?? Number.POSITIVE_INFINITY
  return [...ativos].sort(
    (a, b) =>
      SITUACAO_INFO[situacaoDoEstoque(a)].ordem - SITUACAO_INFO[situacaoDoEstoque(b)].ordem ||
      aut(a) - aut(b) ||
      a.nome.localeCompare(b.nome, 'pt-BR'),
  )
}

/** Saída média por dia que dá a autonomia (saldo ÷ autonomia); null sem saída recente ou sem saldo. */
export function saidaPorDia(a: Pick<AtivoEstoqueDto, 'saldo' | 'autonomia_dias'>): number | null {
  if (a.saldo == null || !(a.saldo > 0) || a.autonomia_dias == null || !(a.autonomia_dias > 0))
    return null
  return a.saldo / a.autonomia_dias
}

/** "≈ 14 dias"; abaixo de um dia, "menos de 1 dia" (em vez de "≈ 0 dias"). */
export function textoAutonomia(dias: number): string {
  if (dias < 1) return 'menos de 1 dia'
  const n = Math.round(dias)
  return `≈ ${n} ${n === 1 ? 'dia' : 'dias'}`
}

/** Material sem nada no período: nenhum serviço produziu, nada lançado e nada saiu do estoque. */
export function materialParado(
  m: Pick<ConsumoMaterialDto, 'composicao' | 'servicos' | 'lancado' | 'estoque' | 'outros'>,
): boolean {
  return (
    m.composicao === null &&
    m.servicos.length === 0 &&
    m.lancado === 0 &&
    !(m.estoque ?? 0) &&
    !(m.outros.composicao > 0)
  )
}

/** As colunas numéricas chegam como texto do PostgREST: vira número aqui, uma vez. */
export function lerAtivoEstoque(l: Record<string, unknown>): AtivoEstoqueDto {
  return {
    id: String(l.id),
    tipo: l.tipo === 'deposito' ? 'deposito' : 'tanque',
    nome: String(l.nome ?? ''),
    material: String(l.material ?? ''),
    unidade: String(l.unidade ?? ''),
    capacidade: n(l.capacidade),
    estoque_minimo: n(l.estoque_minimo),
    saldo: nOuNulo(l.saldo),
    nivel: nOuNulo(l.nivel),
    ultimo_momento: (l.ultimo_momento as string | null) ?? null,
    leitura_momento: (l.leitura_momento as string | null) ?? null,
    leitura_diferenca: nOuNulo(l.leitura_diferenca),
    saidas_14d: n(l.saidas_14d),
    autonomia_dias: nOuNulo(l.autonomia_dias),
    status: (['normal', 'baixo', 'zerado', 'negativo', 'sem_saldo'] as const).includes(
      l.status as StatusEstoque,
    )
      ? (l.status as StatusEstoque)
      : 'sem_saldo',
  }
}

type Bruto = Record<string, unknown>
const lista = <T>(v: unknown, f: (x: Bruto) => T): T[] =>
  Array.isArray(v) ? (v as Bruto[]).map(f) : []

const lerAtivoConsumo = (a: Bruto): ConsumoAtivoDto => ({
  id: String(a.id),
  nome: String(a.nome ?? ''),
  tipo: a.tipo === 'deposito' ? 'deposito' : 'tanque',
  unidade: String(a.unidade ?? ''),
  saida: n(a.saida),
  convertido: n(a.convertido),
  sem_conversao: n(a.sem_conversao),
})

/** A resposta de `consumo_materiais`, com os números convertidos e as listas sempre presentes. */
export function lerConsumo(bruto: unknown): ConsumoDto {
  const r = (bruto ?? {}) as Bruto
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
        codigo: (s.codigo as string | null) ?? null,
        descricao: (s.descricao as string | null) ?? null,
        unidade: (s.unidade as string | null) ?? null,
        controla: s.controla === true,
        produzido: n(s.produzido),
        producoes: n(s.producoes),
        producoes_sem_material: n(s.producoes_sem_material),
        composicao: nOuNulo(s.composicao),
        lancado: n(s.lancado),
        lancado_sem_conversao: lista(s.lancado_sem_conversao, (x) => ({
          unidade: String(x.unidade ?? ''),
          quantidade: n(x.quantidade),
        })),
      })),
      outros: {
        composicao: n((m.outros as Bruto | undefined)?.composicao),
        servicos: n((m.outros as Bruto | undefined)?.servicos),
      },
      ativos: lista(m.ativos, lerAtivoConsumo),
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
        composicao: n(s.composicao),
      })),
      ativos: lista(c.ativos, lerAtivoConsumo),
    })),
  }
}

/** Diferença em % sobre o que a composição pede (null quando não há base para comparar). */
export function diferencaPct(valor: number | null, composicao: number | null): number | null {
  if (valor === null || composicao === null || !(composicao > 0)) return null
  return ((valor - composicao) / composicao) * 100
}

/** Até 5% neutro; acima de 5% atenção; acima de 10% alerta (para mais ou para menos). */
export function tomDiferenca(pct: number | null): Tom {
  if (pct === null) return 'muted'
  const a = Math.abs(pct)
  return a > 10 ? 'bad' : a > 5 ? 'warn' : 'muted'
}

/** "+5,6%" / "−12,0%". */
export function textoDiferenca(pct: number | null): string | null {
  if (pct === null) return null
  const s = Math.abs(pct).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${s}%`
}
