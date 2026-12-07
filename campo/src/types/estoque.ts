/**
 * Estoque na Visão estratégica do app: os tanques e depósitos da obra (`vw_estoque_saldo`, a mesma view do web) e o
 * consumo do período (`consumo_materiais`, migração 0091). Só leitura.
 */

export type StatusEstoque = 'normal' | 'baixo' | 'zerado' | 'negativo' | 'sem_saldo'

/** Um tanque ou depósito, com saldo, nível, status, última leitura e autonomia (colunas de `vw_estoque_saldo`). */
export interface AtivoEstoqueDto {
  id: string
  tipo: 'tanque' | 'deposito'
  nome: string
  material: string
  unidade: string
  capacidade: number
  estoque_minimo: number
  /** null = ainda sem leitura nem movimento */
  saldo: number | null
  /** saldo ÷ capacidade */
  nivel: number | null
  ultimo_momento: string | null
  leitura_momento: string | null
  leitura_diferenca: number | null
  saidas_14d: number
  autonomia_dias: number | null
  status: StatusEstoque
}

export interface ConsumoAtivoDto {
  id: string
  nome: string
  tipo: 'tanque' | 'deposito'
  unidade: string
  saida: number
  convertido: number
  sem_conversao: number
}

export interface ConsumoServicoMaterialDto {
  item_orcamentario_id: string
  codigo: string | null
  descricao: string | null
  unidade: string | null
  controla: boolean
  produzido: number
  producoes: number
  producoes_sem_material: number
  composicao: number | null
  lancado: number
  lancado_sem_conversao: { unidade: string; quantidade: number }[]
}

export interface ConsumoMaterialDto {
  recurso_id: string
  codigo: string | null
  nome: string
  unidade: string
  composicao: number | null
  lancado: number
  estoque: number | null
  tem_estoque: boolean
  servicos: ConsumoServicoMaterialDto[]
  outros: { composicao: number; servicos: number }
  ativos: ConsumoAtivoDto[]
}

export interface ConsumoServicoCombustivelDto {
  item_orcamentario_id: string | null
  codigo: string | null
  descricao: string | null
  unidade: string | null
  produzido: number
  composicao: number
}

export interface ConsumoCombustivelDto {
  recurso_id: string
  codigo: string | null
  nome: string
  unidade: string
  composicao: number
  estoque: number | null
  tem_estoque: boolean
  servicos: ConsumoServicoCombustivelDto[]
  ativos: ConsumoAtivoDto[]
}

export interface ConsumoDto {
  de: string
  ate: string
  materiais: ConsumoMaterialDto[]
  combustiveis: ConsumoCombustivelDto[]
}
