/**
 * Tipos do mapa da rodovia e da medição por contrato (migração 0085): a memória de quantidades por local, a meta
 * diária da frente, o mapa por faixa e lado (conserva_mapa), os preços do contrato e a medição (conserva_medicao,
 * obra_medicao, vw_obra_medicao).
 */
import type { Lado } from '@/types/conserva'

// ── Memória de quantidades e meta ──

/** `obra_frente.meta_diaria`: por lado, na unidade da forma de medir (m² nas frentes de área, m nas de extensão, m³
 * nas de dimensões, a contagem nas de contagem e ponto); `total` em local sem lados. */
export type MetaDiaria = Partial<Record<Lado | 'total', number>>

export type MemoriaOrigem = 'manual' | 'importacao'

/** Faixa da memória de quantidades (`obra_trecho_memoria`): a área de um trecho do local num lado. */
export interface ObraTrechoMemoria {
  id: string
  obra_id: string
  trecho_id: string
  /** serviço com área própria (ex.: cerca a cerca); null = a memória geral do local, a que o mapa usa */
  item_orcamentario_id: string | null
  /** null só em local sem lados */
  lado: Lado | null
  /** metros internos do local, em ordem crescente */
  posicao_inicio_m: number
  posicao_fim_m: number
  area_m2: number
  largura_m: number | null
  /** o nome da coluna na planilha de origem ("Canteiro", "NORTE") */
  rotulo: string | null
  origem: MemoriaOrigem
  created_at: string
  updated_at: string
}

/** Uma linha de `trecho_memoria_salvar(_trecho_id, _linhas, _substituir = true)`. A faixa vem por `km` (do km ao
 * seguinte na numeração do local), por `km_inicial`/`km_final` ou pela posição; a área por `area_m2` ou `largura_m`. */
export interface LinhaMemoriaInput {
  /** LD, CC, LE ou o nome do lado no local ("Sul") */
  lado?: string | null
  km?: number
  km_inicial?: number
  km_final?: number
  posicao_inicio_m?: number
  posicao_fim_m?: number
  /** zero não é gravada */
  area_m2?: number
  largura_m?: number
  item_orcamentario_id?: string | null
  rotulo?: string | null
  origem?: MemoriaOrigem
}

// ── Mapa da rodovia (conserva_mapa) ──

export type PassoMapa = 1000 | 500 | 200

/** `_filtro` de `conserva_mapa(_obra_id, _trecho_id, _filtro)`. */
export interface ConservaMapaFiltro {
  /** juntas: a cobertura é a união (mecanizada + manual = "serviço acabado") */
  frentes?: string[]
  servicos?: string[]
  /** LD, CC, LE ou o nome do lado no local */
  lados?: string[]
  /** 'AAAA-MM-DD' ou 'DD/MM/AAAA' */
  de?: string
  /** padrão: hoje */
  ate?: string
  /** só a última passada: os lançamentos dos últimos N dias até `ate` */
  ciclo_dias?: number
  /** padrão 1000 */
  passo_m?: PassoMapa
  /** recorte do local (os dois juntos) */
  km_inicial?: number
  km_final?: number
  /** a memória deste serviço no lugar da geral do local */
  memoria_servico_id?: string
}

/** Quantidade numa unidade (unidades diferentes nunca se somam). */
export interface QuantidadeUnidade {
  unidade: string | null
  quantidade: number
}

/** Uma faixa num lado do mapa. */
export interface ConservaMapaCelula {
  /** null = sem lado (local sem lados, ou o grupo "Sem lado" dos lançamentos sem lado) */
  lado: Lado | null
  rotulo: string | null
  /** união das faixas lançadas, recortada à faixa (o trecho repetido conta uma vez) */
  extensao_executada_m: number
  percentual_extensao: number
  /** null = faixa sem memória */
  area_memoria_m2: number | null
  /** a área da memória dentro do executado; null sem memória */
  area_coberta_m2: number | null
  /** área coberta ÷ memória; sem memória, extensão executada ÷ extensão da faixa */
  percentual_coberto: number
  /** lançamentos que tocam a faixa (no ciclo, quando há ciclo) */
  lancamentos: number
  /** a última vez que um lançamento tocou a faixa, no período todo (o ciclo não corta) */
  ultima_execucao: string | null
  /** `ate` − última execução */
  dias_desde_ultima: number | null
  /** a quantidade de cada lançamento repartida pela extensão (o ponto vai inteiro para a faixa em que cai) */
  quantidades: QuantidadeUnidade[]
}

export interface ConservaMapaFaixa {
  ordem: number
  posicao_inicio_m: number
  posicao_fim_m: number
  extensao_m: number
  /** na numeração do local */
  km_inicial: number
  km_final: number
  lados: ConservaMapaCelula[]
}

/** Totais de um lado no trecho mapeado. */
export interface ConservaMapaLado {
  lado: Lado | null
  rotulo: string | null
  extensao_m: number
  extensao_executada_m: number
  area_memoria_m2: number | null
  area_coberta_m2: number | null
  percentual_coberto: number | null
  lancamentos: number
  quantidades: QuantidadeUnidade[]
  ultima_execucao: string | null
  /** soma das metas das frentes do filtro no lado (null sem frente no filtro ou sem meta) */
  meta_diaria: number | null
  /** o que falta da memória (frentes de área) ou da extensão (frentes de extensão) ÷ meta */
  dias_para_completar: number | null
}

export interface ConservaMapa {
  trecho: {
    id: string
    nome: string
    comprimento_m: number
    unidade: string
    marcador_valor_inicial: number | null
    geometry_sentido: 'natural' | 'invertido'
    km_inicial: number
    km_final: number
    lados: { lado: Lado; rotulo: string }[]
  }
  filtro: {
    frentes: string[] | null
    servicos: string[] | null
    lados: Lado[] | null
    de: string | null
    ate: string
    ciclo_dias: number | null
    /** o primeiro dia da última passada (com ciclo) */
    ciclo_de: string | null
    passo_m: PassoMapa
    memoria_servico_id: string | null
    posicao_inicio_m: number
    posicao_fim_m: number
  }
  faixas: ConservaMapaFaixa[]
  lados: ConservaMapaLado[]
  totais: {
    /** o trecho mapeado, uma vez */
    extensao_m: number
    /** extensão × lados */
    extensao_lados_m: number
    extensao_executada_m: number
    area_memoria_m2: number | null
    area_coberta_m2: number | null
    percentual_coberto: number | null
    lancamentos: number
    quantidades: QuantidadeUnidade[]
    ultima_execucao: string | null
  }
  servicos: {
    item_orcamentario_id: string
    descricao: string
    unidade: string | null
    lancamentos: number
    quantidade: number
  }[]
  frentes: { id: string; nome: string; layout: string; meta_diaria: MetaDiaria | null }[]
  /** lançamentos do filtro no local sem posição (fora do mapa) */
  sem_posicao: number
}

// ── Preços do contrato ──

/** `obra_contrato_item`. */
export interface ObraContratoItem {
  id: string
  obra_id: string
  contrato_id: string
  item_orcamentario_id: string
  preco_unitario: number
  /** 'AAAA-MM-DD'; null = desde sempre */
  vigencia_inicio: string | null
  ativo: boolean
  created_at: string
  updated_at: string
}

/** Um item de `contrato_precos_salvar(_contrato_id, _itens)`. Sem id, o do mesmo serviço e vigência é alterado (ou
 * criado); com id, só o que vem muda (a vigência também); `remover` exclui. */
export interface PrecoContratoInput {
  id?: string
  item_orcamentario_id?: string
  /** número, ou texto com vírgula ("1500,00") */
  preco_unitario?: number | string
  /** 'AAAA-MM-DD' ou 'DD/MM/AAAA'; vazio = desde sempre */
  vigencia_inicio?: string | null
  ativo?: boolean
  remover?: boolean
}

/** O que `contrato_precos_salvar` devolve: os preços do contrato. */
export interface PrecoContrato {
  id: string
  item_orcamentario_id: string
  codigo: string | null
  descricao: string
  unidade: string | null
  preco_unitario: number
  vigencia_inicio: string | null
  ativo: boolean
}

// ── Medição ──

export type MedicaoSituacao = 'aberta' | 'fechada'
/** sem_preco: nenhum preço ativo; lancamentos_sem_preco: lançamento antes da primeira vigência. */
export type MedicaoAviso = 'sem_preco' | 'lancamentos_sem_preco'

/** Uma faixa de preço usada no período (o lançamento usa o preço vigente na sua data). */
export interface MedicaoFaixaPreco {
  /** null = lançamentos sem preço vigente */
  preco_unitario: number | null
  vigencia_inicio: string | null
  quantidade: number
  lancamentos: number
  /** round(quantidade × preço, 2); 0 sem preço */
  valor: number
  de: string
  ate: string
}

export interface MedicaoItem {
  item_orcamentario_id: string
  codigo: string | null
  descricao: string
  unidade: string | null
  frentes: { id: string; nome: string }[]
  /** o preço vigente no fim do período */
  preco_unitario: number | null
  preco_vigencia_inicio: string | null
  quantidade_periodo: number
  lancamentos_periodo: number
  valor_periodo: number
  quantidade_sem_preco_periodo: number
  lancamentos_sem_preco_periodo: number
  quantidade_anterior: number
  lancamentos_anteriores: number
  valor_anterior: number
  /** anterior + período */
  quantidade_acumulada: number
  valor_acumulado: number
  precos_periodo: MedicaoFaixaPreco[]
  aviso: MedicaoAviso | null
}

/** Só valores (R$) somam entre serviços. */
export interface MedicaoTotais {
  valor_periodo: number
  valor_anterior: number
  valor_acumulado: number
  lancamentos_periodo: number
  lancamentos_sem_preco_periodo: number
  itens: number
  itens_sem_preco: number
}

export interface MedicaoContratoResumo {
  id: string
  numero: string
  nome: string | null
  cliente: string | null
  vigencia_inicio: string | null
  vigencia_fim: string | null
}

/** `conserva_medicao(_obra_id, _contrato_id, _de, _ate)`: a medição calculada na hora (não grava). */
export interface ConservaMedicao {
  obra_id: string
  contrato: MedicaoContratoResumo
  de: string
  ate: string
  itens: MedicaoItem[]
  totais: MedicaoTotais
  /** textos prontos para mostrar (serviço sem preço no período, período fora da vigência do contrato) */
  avisos: string[]
  /** as medições gravadas do contrato que cruzam o período */
  medicoes: {
    id: string
    numero: number
    situacao: MedicaoSituacao
    periodo_inicio: string
    periodo_fim: string
  }[]
  calculado_em: string
}

/** O que a leitura do sistema externo mudou num lançamento do período depois do fechamento. */
export interface MedicaoAlteracao {
  em: string
  op: 'incluido' | 'alterado' | 'excluido'
  lancamento_id: string
  data: string
  item_orcamentario_id: string | null
  quantidade_antes: number | null
  quantidade_depois: number | null
  origem: string
}

/** `obra_medicao.resumo`: o retrato do último fechamento, além dos itens. */
export interface MedicaoResumo {
  contrato: MedicaoContratoResumo
  totais: MedicaoTotais
  avisos: string[]
  calculado_em: string
  fechada_por_nome: string | null
}

/** `obra_medicao`. A situação, o retrato (itens, resumo, total) e as marcas só mudam pelas funções. */
export interface ObraMedicao {
  id: string
  obra_id: string
  contrato_id: string
  /** sequencial por contrato */
  numero: number
  periodo_inicio: string
  periodo_fim: string
  situacao: MedicaoSituacao
  /** o último fechamento (aberta com fechada_em = reaberta) */
  fechada_em: string | null
  fechada_por: string | null
  itens: MedicaoItem[] | null
  resumo: MedicaoResumo | null
  total: number | null
  alterada_em: string | null
  alteracoes: MedicaoAlteracao[]
  obs: string | null
  criado_por: string | null
  created_at: string
  updated_at: string
}

/** `vw_obra_medicao` (o cliente da obra lê só as fechadas; o contrato vem do retrato quando ele não lê o contrato). */
export interface VwObraMedicao extends ObraMedicao {
  contrato_numero: string | null
  contrato_nome: string | null
  fechada_por_nome: string | null
  alterada_depois_do_fechamento: boolean
  alteracoes_qtd: number
  /** é a última fechada do contrato */
  pode_reabrir: boolean
  /** a forma de medir do contrato (do retrato, para quem não lê o contrato) */
  forma_medicao: 'producao' | 'disponibilidade'
  /** dias úteis informados (null = os do calendário) */
  dias_uteis: number | null
  /** rateio por município informado na medição */
  rateio_manual:
    | {
        municipio: string
        rodovia?: string | null
        centro_custo?: string | null
        percentual: number
      }[]
    | null
}

/** `medicao_salvar(_obra_id, _dados)`. Sem `id` cria (contrato_id e periodo_fim; sem periodo_inicio, o dia seguinte ao
 * fim da última medição do contrato); com `id`, só o que vem muda (medição aberta). */
export interface MedicaoInput {
  id?: string
  contrato_id?: string
  /** 'AAAA-MM-DD' ou 'DD/MM/AAAA' */
  periodo_inicio?: string
  periodo_fim?: string
  obs?: string | null
  /** só no contrato por disponibilidade: substitui os dias úteis do calendário; null volta ao calendário */
  dias_uteis?: number | null
}

// ── Medição por disponibilidade (0087) ──

export type ModoItemMedicao = 'disponibilidade' | 'quantidade'
export type TipoDiaContrato = 'util' | 'sabado' | 'domingo' | 'feriado'

/** `contrato_medicao_grupo`: um grupo (equipe) do contrato ou uma equipe extra, cobrada à parte. */
export interface ContratoMedicaoGrupo {
  id: string
  obra_id: string
  contrato_id: string
  nome: string
  extra: boolean
  /** número do grupo no contrato ("1"); null no extra */
  codigo: string | null
  /** a etapa do orçamento do grupo */
  etapa_id: string | null
  /** a equipe que lança a produção do grupo (painel: produção × valor medido) */
  equipe_id: string | null
  /** projeto do rateio ("6.509.01 CON.MAN.01") */
  apropriacao: string | null
  ordem: number
  ativo: boolean
}

/** `contrato_medicao_item`: pessoa, equipamento ou kit do grupo, com o preço exato do contrato. */
export interface ContratoMedicaoItem {
  id: string
  obra_id: string
  contrato_id: string
  grupo_id: string
  /** a receita do orçamento (o contratado segue os aditivos dela); null no extra */
  receita_id: string | null
  /** número no contrato ("1.1"); null no extra */
  codigo: string | null
  descricao: string
  unidade: string
  modo: ModoItemMedicao
  /** quantos estão mobilizados (a equipe completa) */
  mobilizada: number
  /** 6 casas, como a planilha do contrato */
  preco_unitario: number
  /** quantidade do contrato quando não há receita ligada; null no extra */
  quantidade_contratada: number | null
  /** o medido antes do sistema (boletins anteriores) */
  acumulado_inicial: number
  ordem: number
  ativo: boolean
}

/** `contrato_presenca`: quantos do item estavam à disposição no dia. */
export interface ContratoPresenca {
  item_id: string
  dia: string
  quantidade: number
  /** null = o peso do dia (1, sábado, domingo, feriado) */
  peso: number | null
}

/** Uma linha de `contrato_presenca_salvar`: quantidade 0 (ou null) sem peso apaga o dia. */
export interface PresencaInput {
  item_id: string
  dia: string
  quantidade: number | null
  peso?: number | null
}

export interface DiaContrato {
  dia: string
  tipo: TipoDiaContrato
  peso: number
}

export interface MedicaoDispItem {
  item_id: string
  grupo_id: string
  grupo: string
  extra: boolean
  codigo: string | null
  descricao: string
  unidade: string
  modo: ModoItemMedicao
  mobilizada: number
  ativo: boolean
  preco_unitario: number
  quantidade_contratada: number | null
  valor_contratado: number | null
  quantidade_anterior: number
  valor_anterior: number
  quantidade_periodo: number
  valor_periodo: number
  quantidade_acumulada: number
  valor_acumulado: number
  quantidade_saldo: number | null
  valor_saldo: number | null
  percentual: number | null
  /** quantidade do período ÷ mobilizada (1 = a equipe toda, o mês todo) */
  disponibilidade: number | null
  valor_mobilizacao_plena: number | null
  presenca: number
  soma_ponderada: number
  dias_presenca: number
  aviso: 'acima_do_contratado' | null
}

export interface MedicaoDispGrupo {
  grupo_id: string
  nome: string
  codigo: string | null
  extra: boolean
  apropriacao: string | null
  equipe_id: string | null
  equipe_nome: string | null
  itens: number
  valor_contratado: number
  valor_anterior: number
  valor_periodo: number
  valor_acumulado: number
  valor_saldo: number
  percentual: number | null
  valor_mobilizacao_plena: number
  valor_disponibilidade_medido: number
  disponibilidade: number | null
}

export interface MedicaoDispMaterial {
  id: string
  data: string
  descricao: string
  unidade: string | null
  quantidade: number
  custo_unitario: number
  custo_total: number
  /** com o BDI */
  valor: number
  documento: string | null
  fornecedor: string | null
  obs: string | null
}

export interface MedicaoRateioMunicipio {
  municipio: string
  rodovia: string | null
  centro_custo: string | null
  percentual: number | null
  valor: number | null
  origem: 'informado' | 'percentual' | 'producao'
  lancamentos?: number
}

export interface MedicaoDispTotais {
  valor_contratado: number
  valor_anterior: number
  valor_periodo: number
  valor_acumulado: number
  valor_saldo: number
  percentual: number | null
  valor_mobilizacao_plena: number
  valor_disponibilidade_medido: number
  extras_anterior: number
  extras_periodo: number
  extras_acumulado: number
  materiais_custo: number
  materiais_bdi: number
  materiais_periodo: number
  /** extras + materiais com BDI */
  extra_periodo: number
  /** contrato + extra */
  total_periodo: number
  itens: number
  itens_extras: number
  itens_acima_contratado: number
}

/** `conserva_medicao` (e o retrato da fechada) de um contrato por disponibilidade. */
export interface MedicaoDisponibilidade {
  forma: 'disponibilidade'
  contrato: MedicaoContratoResumo & {
    forma_medicao: 'disponibilidade'
    bdi_materiais: number
    peso_sabado: number
    peso_domingo: number
    peso_feriado: number
    rateio_municipio: 'percentual' | 'producao'
  }
  de: string
  ate: string
  dias_uteis: number
  dias_uteis_calendario: number
  dias: DiaContrato[]
  itens: MedicaoDispItem[]
  grupos: MedicaoDispGrupo[]
  materiais: MedicaoDispMaterial[]
  totais: MedicaoDispTotais
  rateio_projetos: { apropriacao: string | null; valor: number }[]
  rateio_municipios: MedicaoRateioMunicipio[]
  avisos: string[]
  medicoes?: ConservaMedicao['medicoes']
  calculado_em: string
  fechada_por_nome?: string | null
}

/** Um material de `contrato_material_salvar`: sem id cria; com id altera; `remover` exclui. */
export interface MaterialInput {
  id?: string
  data?: string
  descricao?: string
  unidade?: string | null
  quantidade?: number | string
  custo_unitario?: number | string
  documento?: string | null
  fornecedor?: string | null
  obs?: string | null
  remover?: boolean
}

/** `obra_contrato_rateio`. */
export interface ContratoRateioLinha {
  id?: string
  municipio: string
  rodovia: string | null
  centro_custo: string | null
  /** 0 a 1 */
  percentual: number | null
  trecho_id: string | null
  km_inicial: number | null
  km_final: number | null
  ordem?: number
}

// ── Painel do contrato (conserva_painel) ──

export interface PainelSerieMedicao {
  rotulo: string
  numero: number | null
  /** inicial = o medido antes do sistema; previa = a medição aberta (ou o mês corrente) calculada */
  situacao: 'inicial' | 'fechada' | 'previa'
  periodo_inicio: string | null
  periodo_fim: string | null
  valor: number
  /** extras + materiais do período; null no inicial */
  extra: number | null
}

export interface PainelContrato {
  contrato: MedicaoDisponibilidade['contrato']
  valor_contratado: number
  valor_inicial: number
  /** inicial + medições fechadas */
  valor_medido: number
  valor_saldo: number
  percentual_medido: number | null
  /** fração da vigência decorrida até a data do painel */
  prazo_decorrido: number | null
  meses_decorridos: number | null
  /** medido ÷ meses decorridos até o fim da última fechada */
  media_mensal: number | null
  meses_restantes: number | null
  /** saldo ÷ média mensal */
  meses_para_saldo: number | null
  medicoes_fechadas: number
  ultima_fechada_fim: string | null
  extras_acumulado: number
  serie: PainelSerieMedicao[]
  previa: {
    medicao_id: string | null
    numero: number | null
    de: string
    ate: string
    dias_uteis: number
    totais: MedicaoDispTotais
    grupos: MedicaoDispGrupo[]
    avisos: string[]
  }
  producao: {
    frente: string | null
    servico: string
    unidade: string | null
    quantidade: number
    lancamentos: number
    dias: number
  }[]
  /** a produção da equipe ligada a cada grupo */
  producao_grupos: {
    grupo_id: string
    servico: string
    unidade: string | null
    quantidade: number
    lancamentos: number
  }[]
  alertas: string[]
}

export interface PainelConserva {
  ate: string
  contratos: PainelContrato[]
  demandas: { abertas: number; vencidas: number; atendidas_mes: number }
  calculado_em: string
}

/** `vw_contrato_resumo`: contratos por disponibilidade, para o Início. */
export interface ContratoResumo {
  contrato_id: string
  obra_id: string
  numero: string
  nome: string | null
  forma_medicao: 'disponibilidade'
  vigencia_inicio: string | null
  vigencia_fim: string | null
  ativo: boolean
  valor_contratado: number
  valor_inicial: number
  valor_medido_fechado: number
  valor_medido: number
  medicoes_fechadas: number
  ultima_fechada_fim: string | null
  abertas_vencidas: number
  primeira_aberta_vencida_fim: string | null
}
