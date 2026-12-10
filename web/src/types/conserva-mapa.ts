/**
 * Tipos do diagrama da rodovia (migração 0085): a memória de quantidades por local, a meta diária da frente e o mapa por
 * faixa e lado (conserva_mapa).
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

// ── Diagrama da rodovia (conserva_mapa) ──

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
