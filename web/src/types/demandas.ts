/**
 * Demandas do cliente (migração 0082): pedidos formais com prazo (o termo de ocorrência do fiscal, o levantamento de
 * pontos a corrigir, o pedido do centro de operação). Cada obra tem os seus tipos de demanda; nada por cliente.
 *
 * Prazo efetivo do item = o do item; sem ele, o da demanda; sem ele, a chegada da demanda + o prazo padrão do tipo.
 * Prazo só com a data vale até o fim do dia (23:59:59 -03:00). Situação da demanda = derivada dos itens.
 */
import type { Lado } from '@/types/conserva'

/** Situação do item (`demanda_item.situacao`). */
export type DemandaItemSituacao = 'aberto' | 'em_atendimento' | 'atendido' | 'cancelado'
export const DEMANDA_ITEM_SITUACOES: readonly DemandaItemSituacao[] = [
  'aberto',
  'em_atendimento',
  'atendido',
  'cancelado'
]
/** Pendente = ainda conta prazo (gera alerta, aparece no app). */
export const DEMANDA_ITEM_PENDENTE: readonly DemandaItemSituacao[] = ['aberto', 'em_atendimento']

/** Situação da demanda, derivada dos itens (`vw_demanda_resumo.situacao`). */
export type DemandaSituacao = 'aberta' | 'em_atendimento' | 'atendida' | 'cancelada'

/** Papel da foto ligada ao item (`acompanhamento_foto.papel`). */
export type DemandaFotoPapel = 'evidencia' | 'correcao'

/** De onde veio o prazo efetivo do item. */
export type DemandaPrazoOrigem = 'item' | 'demanda' | 'tipo'

export interface ObraDemandaTipo {
  id: string
  obra_id: string
  /** nome curto ("TRO"), único na obra sem diferença de maiúsculas */
  nome: string
  descricao: string | null
  /** prazo padrão em horas, contado da chegada da demanda */
  prazo_horas: number | null
  ordem: number
  ativo: boolean
  created_at: string
  updated_at: string
}

export interface Demanda {
  id: string
  obra_id: string
  tipo_id: string
  numero: string
  descricao: string | null
  /** quem enviou */
  origem: string | null
  recebida_em: string
  prazo_em: string | null
  /** lote de importação (desfeito por demandas_importacao_desfazer) */
  importacao_id: string | null
  arquivo_nome: string | null
  criado_por: string | null
  created_at: string
  updated_at: string
}

export interface DemandaItem {
  id: string
  demanda_id: string
  obra_id: string
  ordem: number
  /** a quem foi endereçado, como veio ("Equipe Roçada") */
  grupo: string | null
  equipe_id: string | null
  frente_id: string | null
  trecho_id: string | null
  /** o lado quando o item tem um só (os lados ficam em `lados`) */
  lado: Lado | null
  /** os lados do item: "podar dos dois lados neste ponto" é um item só */
  lados: Lado[]
  /** o serviço que o item pede (do pacote do tipo da equipe) */
  item_orcamentario_id: string | null
  /** metros internos do local; sem a final = um ponto */
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  /** como veio: a rodovia, o sentido e o km */
  local_texto: string | null
  lado_texto: string | null
  km_texto: string | null
  elemento: string | null
  acao: string | null
  detalhe: string | null
  extras: Record<string, unknown> | null
  /** prazo próprio do item (sobrepõe o da demanda) */
  prazo_em: string | null
  situacao: DemandaItemSituacao
  /** atendido/cancelado: quando encerrou */
  atendido_em: string | null
  /** atendido/cancelado: quem encerrou; em atendimento: quem pegou */
  atendido_por: string | null
  obs_atendimento: string | null
  app_uuid: string | null
  created_at: string
  updated_at: string
}

/** `vw_demanda_item`: o item com a demanda, o prazo efetivo e as contagens. */
export interface DemandaItemVista extends DemandaItem {
  tipo_id: string
  tipo_nome: string
  numero: string
  demanda_descricao: string | null
  origem: string | null
  recebida_em: string
  importacao_id: string | null
  equipe_nome: string | null
  frente_nome: string | null
  trecho_nome: string | null
  trecho_tipo: 'eixo' | 'area' | null
  /** os nomes dos lados no local ("Sul", "Sul e Norte") */
  lado_rotulo: string | null
  servico_nome: string | null
  servico_unidade: string | null
  prazo_efetivo: string | null
  prazo_origem: DemandaPrazoOrigem | null
  /** pendente com o prazo antes de agora */
  vencido: boolean | null
  /** pendente com o prazo nas próximas 6 h */
  vencendo: boolean | null
  atendido_fora_do_prazo: boolean | null
  atendido_por_nome: string | null
  fotos_evidencia: number
  fotos_correcao: number
  producoes: number
}

/** `vw_demanda_resumo`: a demanda com os totais por situação e a situação derivada. */
export interface DemandaResumo extends Demanda {
  tipo_nome: string
  itens_total: number
  itens_abertos: number
  itens_em_atendimento: number
  itens_atendidos: number
  itens_cancelados: number
  itens_vencidos: number
  itens_vencendo: number
  itens_atendidos_fora_do_prazo: number
  /** atendidos sem foto de correção */
  itens_atendidos_sem_foto: number
  /** o menor prazo entre os itens pendentes (sem itens: o da demanda ou da chegada + o tipo) */
  prazo_efetivo: string | null
  situacao: DemandaSituacao
  vencida: boolean
  vencendo: boolean
  ultimo_atendimento: string | null
}

// ── Entrada das funções ──────────────────────────────────────────────────────────────────────────────────────

/** Foto já no bucket `acompanhamento-fotos`, em `<empresa>/<obra>/demanda/<uuid>.jpg`. */
export interface DemandaFotoEntrada {
  storage_key: string
  app_uuid?: string | null
  mime?: string | null
  size_bytes?: number | null
  width?: number | null
  height?: number | null
  lat?: number | null
  lng?: number | null
  captured_at?: string | null
  obs?: string | null
}

/** `demanda_tipos_salvar(_obra_id, _tipos)`: sem id, o tipo com o mesmo nome é alterado. */
export interface DemandaTipoEntrada {
  id?: string
  nome?: string
  descricao?: string | null
  prazo_horas?: number | null
  ordem?: number
  ativo?: boolean
  remover?: boolean
}

/** Item em `demanda_salvar` / `demandas_importar` (com id altera; a chave que não vem fica como está). */
export interface DemandaItemEntrada {
  id?: string
  remover?: boolean
  ordem?: number
  grupo?: string | null
  equipe_id?: string | null
  frente_id?: string | null
  trecho_id?: string | null
  /** o formato antigo (um lado); prefira `lados` */
  lado?: Lado | null
  /** códigos (LD, CC, LE) ou os nomes dos lados no local */
  lados?: Lado[] | string | null
  /** o serviço do item; na obra do organograma, obrigatório e do pacote do tipo da equipe */
  item_orcamentario_id?: string | null
  posicao_inicio_m?: number | null
  posicao_fim_m?: number | null
  /** km na unidade do local: o banco converte pela numeração do local (quando não vem a posição) */
  km_inicial?: number | null
  km_final?: number | null
  local_texto?: string | null
  lado_texto?: string | null
  km_texto?: string | null
  elemento?: string | null
  acao?: string | null
  detalhe?: string | null
  extras?: Record<string, unknown> | null
  /** 'AAAA-MM-DD' (fim do dia, -03:00) ou data e hora ISO */
  prazo_em?: string | null
  situacao?: DemandaItemSituacao
  atendido_em?: string | null
  obs_atendimento?: string | null
  evidencias?: DemandaFotoEntrada[]
  correcoes?: DemandaFotoEntrada[]
}

/** `demanda_salvar(_obra_id, _dados)` → uuid da demanda. */
export interface DemandaEntrada {
  id?: string
  tipo_id?: string
  /** o nome curto do tipo, no lugar do tipo_id */
  tipo?: string
  /** vazio na demanda avulsa: o banco dá o número da obra (AAAA-NNNN) */
  numero?: string
  descricao?: string | null
  origem?: string | null
  /** 'AAAA-MM-DD' (começo do dia, -03:00) ou data e hora ISO; padrão agora */
  recebida_em?: string | null
  /** 'AAAA-MM-DD' (fim do dia, -03:00) ou data e hora ISO */
  prazo_em?: string | null
  arquivo_nome?: string | null
  itens?: DemandaItemEntrada[]
}

/** `demandas_importar(_obra_id, _lote)`. */
export interface DemandasLote {
  importacao_id?: string
  arquivo_nome?: string
  /** a demanda que já existe (mesmo tipo e número): recusa o lote (padrão) ou fica de fora */
  existentes?: 'recusar' | 'ignorar'
  demandas: Omit<DemandaEntrada, 'id'>[]
}

export interface DemandasImportacaoResultado {
  importacao_id: string
  demandas: { id: string; tipo: string; numero: string; itens: string[] }[]
  ignoradas: { id: string; tipo: string; numero: string }[]
  itens: number
}

/** `demandas_importacao_desfazer`: as fotos ficam sem item; apague os arquivos por acompanhamento-foto-delete. */
export interface DemandasDesfazerResultado {
  demandas: number
  itens: number
  fotos: string[]
}

/** `demanda_item_atender(_item_id, _dados)` → o item como em `vw_demanda_item`. */
export interface DemandaAtendimentoEntrada {
  /** padrão 'atendido'; 'aberto' reabre; 'cancelado' só quem planeja */
  situacao?: DemandaItemSituacao
  obs?: string | null
  atendido_em?: string | null
  producao_id?: string
  desvincular_producao_id?: string
  /** fotos de correção já no bucket */
  fotos?: DemandaFotoEntrada[]
}

// ── App de campo ─────────────────────────────────────────────────────────────────────────────────────────────

/** Item em `campo_demandas(_obra_id, _versao?)`. */
export interface CampoDemandaItem {
  id: string
  demanda_id: string
  tipo_id: string
  tipo: string
  numero: string
  demanda_descricao: string | null
  origem: string | null
  recebida_em: string
  /** o prazo efetivo */
  prazo_em: string | null
  ordem: number
  grupo: string | null
  equipe_id: string | null
  equipe_nome: string | null
  frente_id: string | null
  frente_nome: string | null
  trecho_id: string | null
  trecho_nome: string | null
  lado: Lado | null
  lado_rotulo: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  local_texto: string | null
  lado_texto: string | null
  km_texto: string | null
  elemento: string | null
  acao: string | null
  detalhe: string | null
  extras: Record<string, unknown> | null
  situacao: DemandaItemSituacao
  atendido_em: string | null
  atendido_por: string | null
  atendido_por_nome: string | null
  obs_atendimento: string | null
  app_uuid: string | null
  evidencias: {
    id: string
    storage_key: string
    mime: string | null
    width: number | null
    height: number | null
  }[]
  correcoes: {
    id: string
    storage_key: string
    app_uuid: string | null
    captured_at: string | null
    enviado_por: string | null
  }[]
  producoes: {
    id: string
    app_uuid: string | null
    data: string
    servico_nome: string
    quantidade: number
    unidade: string | null
  }[]
}

export type CampoDemandas =
  | {
      versao: string
      sem_mudanca: false
      gerado_em: string
      tipos: { id: string; nome: string; descricao: string | null; prazo_horas: number | null }[]
      itens: CampoDemandaItem[]
    }
  | { versao: string; sem_mudanca: true }

/** Registro de `campo_sync_demanda`; a resposta é `{ aceitos: string[], rejeitados: { app_uuid, motivo }[] }`. */
export interface CampoDemandaRegistro {
  app_uuid: string
  item_id: string
  obra_id?: string
  /** padrão 'atendido' (o app não cancela) */
  situacao?: Exclude<DemandaItemSituacao, 'cancelado'>
  /** quando foi feito (o envio pode chegar depois) */
  atendido_em?: string
  obs?: string | null
  /** o lançamento feito para atender (a produção vai antes por campo_sync_producao) */
  producao_app_uuid?: string
  producao_id?: string
}
