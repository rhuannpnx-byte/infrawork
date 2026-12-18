/**
 * Tipos da obra de conserva (migrações 0078 e 0079): contratos, frentes de serviço, equipamentos com apelido, lados
 * e eixo do local, e o que o app de campo recebe.
 */
import type { ModoMedicao } from '@/lib/medida/calculo'

export type { ModoMedicao }

/** `biblioteca`: a biblioteca de equipes da empresa (0117), só com Recursos, Serviços e Composições. */
export type ObraModalidade = 'obra' | 'conserva' | 'biblioteca'

/** Lado do local: direito, canteiro central, esquerdo. */
export type Lado = 'LD' | 'CC' | 'LE'
export const LADOS: readonly Lado[] = ['LD', 'CC', 'LE']
/** O nome de cada lado na rodovia: `{ LD: 'Sul', LE: 'Norte' }`. Só as chaves que o local tem. */
export type LadoRotulos = Partial<Record<Lado, string>>

export interface ObraContrato {
  id: string
  obra_id: string
  numero: string
  nome: string | null
  cliente: string | null
  /** 'YYYY-MM-DD' */
  vigencia_inicio: string | null
  vigencia_fim: string | null
  ativo: boolean
  ordem: number
  created_at: string
  updated_at: string
}

/** O desenho da aba na planilha de produção (e do formulário do lançamento). */
export type FrenteLayout =
  | 'area_lado'
  | 'area_tres_lados'
  | 'extensao'
  | 'extensao_lados'
  | 'dimensoes'
  | 'ponto'
  | 'contagem'
export const FRENTE_LAYOUTS: readonly FrenteLayout[] = [
  'area_lado',
  'area_tres_lados',
  'extensao',
  'extensao_lados',
  'dimensoes',
  'ponto',
  'contagem'
]

/** Quem o lançamento da frente escolhe: a equipe ou o equipamento (a equipe vem dele). */
export type FrenteExecutor = 'equipe' | 'equipamento'

/**
 * Como a equipe do tipo abre a jornada no app: com a composição já preenchida (`padrao`), informando tudo a partir
 * do zero (`zero`) ou só com a selfie, na equipe de composição fixa (`automatica`).
 */
export type JornadaModo = 'padrao' | 'zero' | 'automatica'
export const JORNADA_MODOS: readonly JornadaModo[] = ['padrao', 'zero', 'automatica']

export interface ObraFrente {
  id: string
  obra_id: string
  contrato_id: string | null
  nome: string
  layout: FrenteLayout
  executor: FrenteExecutor
  jornada_modo: JornadaModo
  ordem: number
  ativa: boolean
  created_at: string
  updated_at: string
}

export interface ObraFrenteServico {
  frente_id: string
  item_orcamentario_id: string
  obra_id: string
  /** o nome do serviço dentro da frente, quando a planilha de produção usa outro */
  rotulo: string | null
  ordem: number
}

export interface ObraEquipamento {
  id: string
  obra_id: string
  /** `frota_veiculo` da empresa da obra que ocupa a vaga; nulo quando o trator da vaga muda */
  veiculo_id: string | null
  /** como o campo chama o equipamento nesta obra ("TP 01") */
  apelido: string
  equipe_id: string | null
  ativo: boolean
  created_at: string
  updated_at: string
}

/** `obra_trecho.geometry_campo`: o traçado reamostrado para o app (mantido pelo banco). */
export interface EixoCampo {
  versao: string
  passo_m: number
  /** [lat, lng, distância acumulada no traçado original em metros] */
  pontos: [number, number, number][]
}

export interface ObraTrechoMarco {
  id: string
  trecho_id: string
  obra_id: string
  /** o valor do marcador na unidade do local (km 190 → 190) */
  km: number
  /** metros internos do local para esse marcador (calculado pelo banco) */
  posicao_m: number
  lat: number
  lng: number
  /** distância, no traçado, do ponto do eixo mais perto do marco (calculada pelo banco) */
  dist_m: number
}

/** O que `conserva_servico_salvar` recebe. Na alteração (com `id`), o que não vem fica como está. */
export interface ServicoConservaInput {
  /** o item do orçamento (agrupador); sem ele, cria */
  id?: string
  descricao?: string
  unidade?: string
  /** código do serviço de custo; sem ele, CS001, CS002… */
  codigo?: string
  /** quantidade de referência (a do contrato, quando houver) */
  quantidade?: number
  modo_medicao?: ModoMedicao
  medida_fator?: number
  pede_lado?: boolean
  pede_faixa?: boolean
  pede_chuva?: boolean
  pede_gps?: boolean
  exige_local?: boolean
  habilita_obs?: boolean
  controla_material?: boolean
  material_recurso_id?: string | null
  material_unidade?: string | null
  material_obrigatorio?: boolean
  /** o material é lançado com a mesma quantidade do serviço (0127) */
  material_pela_quantidade?: boolean
  /** meta por dia de trabalho, por lado ou total, na unidade da forma de medir (0102); null apaga */
  meta_diaria?: Partial<Record<Lado | 'total', number>> | null
  /** parágrafo padrão do serviço no diário de obra (0109); null ou vazio apaga */
  texto_diario?: string | null
}

/** Uma ponta do lançamento pela posição do celular. */
export interface GpsPonto {
  lat: number
  lng: number
  precisao_m?: number | null
  /** a posição no eixo calculada pelo app (metros internos): é com ela que o banco calcula `gps_desvio_m` */
  posicao_m?: number | null
  /** quando foi lida (ISO) */
  em?: string | null
}
/** `acompanhamento_producao.gps`. */
export interface GpsLancamento {
  inicio?: GpsPonto
  fim?: GpsPonto
}

/** As chaves de medida do lançamento (`producao_salvar` no nível do registro; `campo_sync_producao` em `medida`). */
export interface MedidaLancamento {
  frente_id?: string | null
  equipamento_id?: string | null
  lado?: Lado | null
  faixa?: string | null
  comprimento_m?: number | null
  largura_m?: number | null
  espessura_m?: number | null
  chuva?: boolean
  gps?: GpsLancamento | null
}

/** Um eixo de `campo_eixos(_obra_id)`. */
export interface EixoDoCampo {
  trecho_id: string
  /** muda com o traçado e com os marcos; é a `eixo_versao` do local no catálogo */
  versao: string
  passo_m: number
  pontos: [number, number, number][]
  comprimento_m: number
  geometry_comprimento_m: number | null
  geometry_sentido: 'natural' | 'invertido'
  /** em ordem de `dist_m` */
  marcos: { km: number; dist_m: number; posicao_m: number }[]
}
