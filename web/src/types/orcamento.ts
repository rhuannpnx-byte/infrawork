/**
 * Tipos do módulo Orçamento — catálogos vedados 100% por obra.
 *
 * Mapeiam 1:1 as tabelas Postgres em snake_case. Recursos, Serviços, CPUs
 * e Encargos são por obra (`obra_id`). Importação cross-obra fica para
 * iteração futura como "importar de outra obra" (cria cópia local).
 */

export type RecursoGrupo = 'MO' | 'MVE' | 'COMBUSTIVEL' | 'MATERIAL' | 'ADM'

export type CpuItemGrupo = 'EQUIPAMENTO' | 'COMBUSTIVEL' | 'MO' | 'MATERIAL'

export interface Recurso {
  id: string
  obra_id: string
  codigo: string | null
  grupo: RecursoGrupo
  nome: string
  unidade: string
  ativo: boolean
  fonte: string | null
  observacao: string | null
  created_at: string
  updated_at: string
  /** Preenchido por hooks que fazem join com recurso_preco — preço vigente em current_date. */
  preco_vigente?: number | null
  /** Equipamento (MVE): a mão de obra que vai junto na composição — operador ou motorista (0117). */
  operador_recurso_id?: string | null
  /** Quantos operadores por equipamento (padrão 1). */
  operador_quantidade?: number | null
  /** Classe gerencial (0133): a linha do custo direto no mês a mês. Sem ela, a classe padrão do grupo. */
  classe_id?: string | null
}

/** Classe gerencial da empresa (0133): Agregados, Betuminoso, Material de desgaste, Serviços de usinagem… */
export interface RecursoClasse {
  id: string
  empresa_id: string
  nome: string
  ordem: number
  ativo: boolean
  /** A classe dos recursos sem classe deste grupo (Mão de obra, Locação…, Combustível e lubrificante). */
  grupo_padrao: Extract<RecursoGrupo, 'MO' | 'MVE' | 'COMBUSTIVEL'> | null
}

export interface RecursoPreco {
  id: string
  recurso_id: string
  custo_unitario: number
  vigencia_inicio: string
  vigencia_fim: string | null
  /** Preço atualmente em vigor — marcado explicitamente pelo usuário. */
  is_vigente: boolean
  origem: string | null
  documento_url: string | null
  observacao: string | null
  criado_por: string | null
  created_at: string
  /** Como o preço foi calculado (0117): pelo salário e horas extras da mão de obra, para reabrir e ajustar. */
  memoria?: import('@/features/orcamento/lib/salario').MemoriaSalario | null
}

export interface Servico {
  id: string
  obra_id: string
  codigo: string
  nome: string
  parent_id: string | null
  nivel: number
  unidade: string | null
  ativo: boolean
  descricao: string | null
  referencia_externa: string | null
  /** Produção diária do servico-agregador (NULL = herda da 1ª CPU vinculada). */
  producao_diaria_qtde: number | null
  producao_diaria_unidade: string | null
  created_at: string
}

export interface ServicoTreeNode extends Servico {
  children: ServicoTreeNode[]
}

export type ServicoCpuOperacao = 'dividir' | 'multiplicar'

/** Vínculo N:N entre servico-agregador e CPU. */
export interface ServicoCpuLink {
  id: string
  servico_id: string
  cpu_id: string
  /** Fator de conversão aplicado conforme `operacao`.
   *  - operacao='dividir':     custo_link = cpu.custo_unit / fator
   *  - operacao='multiplicar': custo_link = cpu.custo_unit * fator */
  fator: number
  operacao: ServicoCpuOperacao
  ordem: number
  observacao: string | null
  created_at: string
  updated_at: string
}

/**
 * Conjunto de taxas descontado no cálculo do lucro. Antes chamado "Encargos Sociais"; mantém o nome de tabela
 * `encargos_sociais_regime` por compatibilidade de FKs.
 *
 * Os componentes são livres, cada um sobre a venda ou sobre o custo (0119). total_perc_calc soma os de venda e
 * total_custo_perc_calc os de custo. Lucro = Venda − Custo − (Venda × total_perc_calc + Custo ×
 * total_custo_perc_calc), a conta de `lib/orcamento/taxas` e de `public.taxas_valor`.
 */
export interface TaxaRegime {
  id: string
  obra_id: string
  nome: string
  /** Componentes livres [{nome, perc (fração), base: venda|custo}] (0119); as colunas *_perc são da versão antiga. */
  componentes: { nome: string; perc: number; base: 'venda' | 'custo' }[] | null
  /** Soma dos componentes sobre o custo (fração). */
  total_custo_perc_calc: number
  iss_perc: number
  pis_perc: number
  cofins_perc: number
  csll_perc: number
  irpj_perc: number
  cprb_perc: number
  outros_perc: number
  total_perc_calc: number
  vigencia_inicio: string | null
  vigencia_fim: string | null
  ativo: boolean
  created_at: string
}

export interface Cpu {
  id: string
  obra_id: string
  /** Servico-dono da CPU. NULL quando a CPU é "órfã" (importada sem servico ou
   *  teve servico apagado depois). Pode ser promovida em servico via UI. */
  servico_id: string | null
  /** Nome próprio da CPU, independente do servico-dono. Backfill copia de
   *  servico.nome ou extrai de notas pra CPUs antigas. NULL = sem nome
   *  explícito; frontend usa fallback. */
  nome: string | null
  versao: number
  producao_diaria_qtde: number
  producao_diaria_unidade: string
  encargos_sociais_id: string | null
  notas: string | null
  custo_eq_dia_calc: number
  custo_comb_dia_calc: number
  custo_mo_dia_calc: number
  custo_mat_dia_calc: number
  custo_unit_calc: number
  is_vigente: boolean
  criado_por: string | null
  created_at: string
}

export interface CpuComServico extends Cpu {
  servico?: {
    id: string
    codigo: string
    nome: string
    unidade: string | null
    /** posição na lista de Composições com a ordem manual (0125) */
    ordem?: number | null
  }
}

export interface CpuItem {
  id: string
  cpu_id: string
  grupo: CpuItemGrupo
  recurso_id: string
  quantidade: number
  horas_dia: number | null
  consumo_combustivel_lh: number | null
  indice_produtividade: number
  consumo_material_por_unid: number | null
  ordem: number
  custo_total_calc: number
  created_at: string
  updated_at: string
}

export interface CpuItemComRecurso extends CpuItem {
  recurso?: {
    id: string
    nome: string
    unidade: string
    grupo: RecursoGrupo
    /** Preço vigente em current_date (vem por join no hook). */
    preco_vigente?: number | null
  }
}

export interface CpuDetalhado extends Cpu {
  itens: CpuItemComRecurso[]
  servico?: { id: string; codigo: string; nome: string; unidade: string | null }
}

export const RECURSO_GRUPO_LABEL: Record<RecursoGrupo, string> = {
  MO: 'Mão de obra',
  MVE: 'Equipamento',
  COMBUSTIVEL: 'Combustível',
  MATERIAL: 'Material',
  ADM: 'Administrativo'
}

export const CPU_ITEM_GRUPO_LABEL: Record<CpuItemGrupo, string> = {
  EQUIPAMENTO: 'Equipamento',
  COMBUSTIVEL: 'Combustível',
  MO: 'Mão de obra',
  MATERIAL: 'Material'
}

/** Mapeamento de qual `RecursoGrupo` é elegível para cada `CpuItemGrupo`. */
export const CPU_ITEM_GRUPO_TO_RECURSO_GRUPOS: Record<CpuItemGrupo, RecursoGrupo[]> = {
  EQUIPAMENTO: ['MVE'],
  COMBUSTIVEL: ['COMBUSTIVEL'],
  MO: ['MO'],
  MATERIAL: ['MATERIAL']
}

// ─── Planilha Orçamentária (revisão maior) ───────────────────────────────
// Três tipos de item:
//   - 'etapa'         → estrutural/EAP, agrupa filhos; sem CPU.
//   - 'servico_grupo' → bloco com serviço + CPU; tem quantidade_referencia
//                       que multiplica a CPU para gerar o custo; venda é
//                       soma das receitas filhas.
//   - 'receita'       → tarefa cobrada do cliente; tem unidade+qtd+venda_unit;
//                       NÃO tem CPU. Só compõe a venda.

export type ItemTipo = 'etapa' | 'servico_grupo' | 'receita'

export type QtdRefModo = 'manual' | 'heranca' | 'soma_filhos'

export type IndiretoTipo = 'mobilizacao' | 'desmob' | 'admin_local' | 'outros'

export interface ItemOrcamentario {
  id: string
  obra_id: string
  parent_id: string | null
  nivel: number
  codigo: string
  /** Código do serviço na tabela do órgão (SICRO, SINAPI, tabela estadual), além do número do item (0117). */
  codigo_referencia?: string | null
  descricao: string
  tipo: ItemTipo
  /** Receita: NOT NULL. servico_grupo/etapa: NULL. */
  unidade: string | null
  /** Receita: NOT NULL. servico_grupo/etapa: NULL. */
  quantidade: number | null
  /** Receita: NOT NULL. servico_grupo/etapa: NULL. */
  venda_unitaria: number | null
  /** Receita/etapa criada por aditivo (escopo do aditivo). */
  aditivo_id?: string | null
  /** servico_grupo: NOT NULL (livre). receita/etapa: NULL. */
  servico_id: string | null
  /** servico_grupo: alternativa a servico_id — linka a um indireto_item.
   * Mutuamente exclusivo com servico_id. */
  indireto_id: string | null
  /** servico_grupo: NOT NULL. Multiplica a CPU para gerar o custo. */
  quantidade_referencia: number | null
  /** servico_grupo: NOT NULL. Unidade da CPU (espelhada para display). */
  unidade_referencia: string | null
  /** servico_grupo: NOT NULL. Origem da qtd_ref. */
  qtd_ref_modo: QtdRefModo | null
  /** servico_grupo: usado por heranca/soma_filhos. */
  qtd_ref_filhos: string[] | null
  ordem: number
  custo_unitario_calc: number | null
  custo_total_calc: number
  venda_total_calc: number
  lucratividade_perc_calc: number | null
  created_at: string
  updated_at: string
}

export interface ItemTreeNode extends ItemOrcamentario {
  children: ItemTreeNode[]
  depth: number
}

/** Critério de rateio de uma receita entre serviços. */
export type CriterioRateio = 'percentual' | 'peso' | 'venda'

/** Alocação de uma receita (planilha de venda) a um serviço, com fração. */
export interface ItemAlocacao {
  id: string
  obra_id: string
  grupo_id: string
  receita_id: string
  criterio: CriterioRateio
  /** percentual: % do serviço; peso: quantidade física; venda: null. */
  valor: number | null
  bases: string[] | null
  compoe_qtd: boolean
  /** Fração efetiva (0–1), calculada pelo recálculo do orçamento. */
  fracao: number
}

/** Situação de alocação de uma receita (ou agregada numa etapa). */
export type AlocStatus = 'sem' | 'saldo' | 'unico' | 'rateado'

export const ALOC_STATUS_LABEL: Record<AlocStatus, string> = {
  sem: 'Sem agrupamento',
  saldo: 'Com saldo',
  rateado: 'Rateado',
  unico: '100% em um serviço'
}

export interface AlocDestino {
  servico: ItemOrcamentario
  alocacao: ItemAlocacao
}

export interface AlocInfo {
  status: AlocStatus
  /** Fração total alocada (0–1). Em etapas: ponderada pela venda das receitas. */
  fracao: number
  /** Só receitas: destinos (serviços) com a alocação. */
  destinos: AlocDestino[]
}

export interface ItemDetalhe extends ItemOrcamentario {
  servico?: { id: string; codigo: string; nome: string; unidade: string | null } | null
}

/** `valor` = valor fechado (digitado); `analitico` = composição de insumos mês a mês (total = soma da grade). */
export type IndiretoModo = 'valor' | 'analitico'

export interface Indireto {
  id: string
  obra_id: string
  parent_id: string | null
  codigo: string
  descricao: string
  tipo: IndiretoTipo
  /** No analítico, calculado pelo banco: a soma da grade (não se edita). */
  valor_total: number
  distribuicao_perc: number
  ordem: number
  created_at: string
  modo: IndiretoModo
  /** Só no analítico: quantos meses a grade tem (Mês 1 = mês do início do plano). */
  meses: number | null
  /** Versão da grade: `indireto_grade_salvar` recusa gravar sobre uma versão antiga. */
  grade_rev: number
}

export const INDIRETO_TIPO_LABEL: Record<IndiretoTipo, string> = {
  mobilizacao: 'Mobilização',
  desmob: 'Desmobilização',
  admin_local: 'Administração local',
  outros: 'Outros'
}

export interface LucratividadeResumo {
  venda_total: number
  /** Custo dos serviços sem o indireto ligado a eles (que está em custo_indireto). */
  custo_direto: number
  /** Indireto que entra no custo: o ligado a um serviço da planilha (= custo_indireto_vinculado). */
  custo_indireto: number
  /** Indireto lançado no catálogo sem ligação com a planilha: só informativo, não entra no custo nem no lucro. */
  custo_indireto_standalone: number
  custo_indireto_vinculado: number
  /** Alíquota da taxa vigente sobre a venda (fração). */
  aliquota_total_perc: number
  /** Alíquota da taxa vigente sobre o custo (fração). */
  aliquota_custo_perc: number
  /** Taxas: venda × alíquota sobre a venda + custo × alíquota sobre o custo. */
  impostos: number
  lucro_liquido: number
  margem_perc: number | null
  /** Venda a preços iniciais (PI): quantidade × preço de antes do primeiro reajuste aplicado. */
  venda_pi: number
  /** Parcela do reajuste (PR): venda_total − venda_pi. */
  venda_pr: number
}

// ─── Fase 3: Comentários + Memória + Anexos ───────────────────

export interface ComentarioItem {
  id: string
  item_id: string
  obra_id: string
  autor_id: string | null
  texto: string
  resolvido: boolean
  resolvido_por: string | null
  resolvido_em: string | null
  created_at: string
  updated_at: string
  autor?: { id: string; nome: string } | null
}

export interface MemoriaCalculoItem {
  id: string
  item_id: string
  obra_id: string
  body_md: string
  estaca_inicio: string | null
  estaca_fim: string | null
  autor_id: string | null
  created_at: string
  updated_at: string
}

export type AnexoEscopo = 'obra' | 'item' | 'revisao'

export interface Anexo {
  id: string
  obra_id: string
  escopo: AnexoEscopo
  escopo_id: string
  nome: string
  storage_path: string
  mime: string | null
  tamanho_bytes: number | null
  autor_id: string | null
  created_at: string
}
