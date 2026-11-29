import type { CatalogoDto, ObraDto, PainelDto } from '@/types/dtos'
import type {
  EnvioCarreteiroResposta,
  FichaCarreteiroSigaDto,
} from '@/features/carreteiroSiga/tipos'
import type {
  EnvioParteDiariaResposta,
  LancamentoEppDto,
  LancamentoMveDto,
} from '@/features/parteDiariaSiga/tipos'

/**
 * Entidades do banco local (IndexedDB via Dexie).
 *  - cat_obra       obras liberadas ao usuário (`campo_obras`)
 *  - cat_catalogo   um snapshot por obra (`campo_catalogo`): serviços parametrizados, equipes, encarregados, locais,
 *                   frota, origens/destinos e rotas — renovado quando a `versao` muda
 *  - out_producao   lançamentos de produção (um por serviço), idempotentes pelo id (= app_uuid no servidor)
 *  - out_ficha      fichas de viagens do dia com as viagens embutidas (um envio = uma ficha)
 *  - out_foto       fotos com o JPEG (marca d'água já queimada)
 *  - draft_ficha    fichas em andamento (várias em paralelo; sobrevivem a recarregar o app)
 *  - cat_painel     último retrato da visão estratégica por obra (`campo_painel`; só god/adm/engenheiro)
 *  - draft_carreteiro_siga  fichas do Carreteiro do SIGA em andamento (obra ligada ao SIGA)
 *  - out_carreteiro_siga    fichas do Carreteiro do SIGA na fila de envio (a ficha com as viagens dentro)
 *  - cache_siga             últimas listas lidas do SIGA (obras, caminhões, serviços), para lançar sem sinal; as da
 *                           Parte Diária ficam aqui também, com a chave começando por `pd:`
 *  - draft_parte_diaria_siga  partes diárias do SIGA em andamento (o dia de uma máquina ou o período de um EPP)
 *  - out_parte_diaria_siga    partes diárias do SIGA na fila de envio (um envio = um dia ou um período)
 */

export type SyncStatus = 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'

export type CatObra = ObraDto

export interface CatPainel extends PainelDto {
  obraId: string
  fetchedAt: number
}

export interface CatCatalogo extends CatalogoDto {
  obraId: string
  fetchedAt: number
}

export interface OutProducao {
  id: string // uuid (vira app_uuid)
  obraId: string
  obraCodigo: string
  dt: string // YYYY-MM-DD
  servicoId: string
  servicoCodigo: string
  servicoNome: string
  unidade: string | null
  quantidade: number
  equipeId: string | null
  equipeNome: string | null
  encarregadoId: string | null
  encarregadoNome: string | null
  localId: string | null
  localNome: string | null
  /** estacas como digitadas (texto) e a faixa em metros internos do eixo */
  estacaInicial: string | null
  estacaFinal: string | null
  posicaoInicioM: number | null
  posicaoFimM: number | null
  materialNome: string | null
  materialUnidade: string | null
  materialQtd: number | null
  obs: string | null
  capturedAt: string
  cadastradorNome: string
  /** exclusão pedida pelo operador (vai como `excluir` no próximo envio) */
  excluir?: boolean
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
}

export interface ViagemLocal {
  id: string
  servicoId: string
  servicoNome: string
  unidade: string | null
  origemId: string | null
  origemNome: string | null
  destinoId: string | null
  destinoNome: string | null
  horaCarga: string | null
  horaDescarga: string | null
  /** na unidade do serviço, como o apontador lançou */
  quantidade: number
  materialQtd: number | null
  /** DMT efetiva mostrada no app (calculada, ou a ajustada quando dmtManual) */
  dmtKm: number | null
  dmtManual?: boolean
  dmtVia?: 'rota' | 'geometria' | 'manual' | null
  nfTicket: string | null
  /** estacas das pontas na pista (texto digitado e metros no trecho) */
  estacaCarga?: string | null
  estacaCargaM?: number | null
  estacaDescarga?: string | null
  estacaDescargaM?: number | null
  /** legado (antes da DMT pelo eixo): uma estaca só, a da ponta na pista */
  trechoId?: string | null
  estaca?: string | null
  posicaoM?: number | null
  obs: string | null
  /** máquina que carregou (escavadeira/carregadeira) */
  carregadorId?: string | null
  carregadorNome?: string | null
}

export interface FichaCabecalho {
  id: string
  obraId: string
  obraCodigo: string
  dt: string
  veiculoId: string | null
  veiculoNome: string | null
  motorista: string | null
  encarregadoId: string | null
  encarregadoNome: string | null
  equipeId: string | null
  equipeNome: string | null
  obs: string | null
}

export interface OutFicha extends FichaCabecalho {
  viagens: ViagemLocal[]
  /** versão que o servidor devolveu no último envio aceito (o reenvio confere que ninguém mudou a ficha depois) */
  versaoServidor?: string | null
  capturedAt: string
  cadastradorNome: string
  excluir?: boolean
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
}

export interface DraftFicha extends FichaCabecalho {
  viagens: ViagemLocal[]
  lastUpdatedAt: number
}

export interface OutFoto {
  id: string // uuid (vira app_uuid)
  obraId: string
  obraCodigo: string
  empresaId: string
  /** lançamento do app a que a foto pertence (app_uuid da produção), se houver */
  producaoId: string | null
  servicoId: string | null
  servicoNome: string | null
  encarregadoId: string | null
  encarregadoNome: string | null
  equipeId: string | null
  equipeNome: string | null
  lat: number | null
  lng: number | null
  accuracy: number | null
  capturedAt: string
  /** JPEG em bytes. O Chrome do Android às vezes não grava Blob no IndexedDB ("Error preparing Blob/File data"). */
  fileData?: ArrayBuffer | null
  /** fotos gravadas antes de `fileData` */
  fileBlob?: Blob | null
  mime: string
  sizeBytes: number
  width: number | null
  height: number | null
  obs: string | null
  cadastradorNome: string
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
}

// ─── Carreteiro do SIGA (obra ligada ao SIGA) ─────────────────────────────────────────────────────────────────

/** Motivo de uma recusa do servidor, guardado para mostrar na lista e destacar o campo ao reabrir a ficha. */
export interface RejeicaoCarreteiroSiga {
  code: string
  message: string
  viagemId: string | null
  campo: string | null
  /** false: editar a ficha não resolve (medição gerada, módulo desligado…); só resta descartar */
  corrigivel: boolean
}

/**
 * Ficha do Carreteiro em andamento. `state` é o estado completo (JSON); os outros campos existem para a lista
 * mostrar o rascunho sem abrir o JSON.
 */
export interface DraftCarreteiroSiga {
  id: string // uuid = o id da ficha (o mesmo que vai ao servidor)
  /** obra do InfraWork */
  obraId: string
  obraSigaId: number | null
  obraSigaNome: string
  mveId: number | null
  mvePrefixo: string | null
  mvePlaca: string | null
  /** caminhão da frota própria (rascunho antigo não tem o campo: era de terceiro) */
  mveProprio?: boolean
  dt: string
  tipo: 'R' | 'U'
  viagensCount: number
  lastUpdatedAt: number
  state: string
}

/** Ficha do Carreteiro na fila de envio: um envio = uma ficha com as viagens dentro. */
export interface OutCarreteiroSiga {
  id: string
  /** obra do InfraWork (é com ela que a função `siga-campo` é chamada) */
  obraId: string
  obraSigaId: number
  obraSigaNome: string
  tipo: 'R' | 'U'
  mveId: number
  mvePrefixo: string | null
  mvePlaca: string | null
  /** caminhão da frota própria: as viagens entram na linha do dia da Parte Diária (ficha antiga não tem o campo) */
  proprio?: boolean
  dt: string
  /** o que vai ao servidor, já conferido e normalizado ao gravar */
  ficha: FichaCarreteiroSigaDto
  /** estado completo da ficha (JSON): reabre como rascunho se o servidor recusar */
  draftState: string
  capturedAt: string
  cadastradorNome: string
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
  rejeicao?: RejeicaoCarreteiroSiga | null
  /**
   * O que o servidor respondeu ao aceitar (número e valor da ficha; `simulado` = conferida, não gravada no SIGA;
   * `aguardandoParteDiaria` = frota própria guardada no servidor até a parte diária do dia existir). Na ficha que
   * espera, é atualizado quando o app pergunta ao servidor como ela está.
   */
  resposta?: EnvioCarreteiroResposta | null
}

// ─── Parte Diária do SIGA (obra ligada ao SIGA) ───────────────────────────────────────────────────────────────

/** Motivo de uma recusa do servidor, guardado para mostrar na lista e destacar o campo ao reabrir o lançamento. */
export interface RejeicaoParteDiariaSiga {
  code: string
  message: string
  /** linha do dia que o servidor apontou (máquina ou veículo) */
  linhaId: string | null
  campo: string | null
  /** false: editar não resolve (medição gerada, dia bloqueado, módulo desligado…); só resta descartar */
  corrigivel: boolean
}

/**
 * Parte diária em andamento. `state` é o estado completo (JSON); os outros campos existem para a lista mostrar o
 * rascunho sem abrir o JSON.
 */
export interface DraftParteDiariaSiga {
  id: string // uuid = o id do lançamento (o mesmo que vai ao servidor)
  /** obra do InfraWork */
  obraId: string
  modulo: 'MVE' | 'EPP' | null
  mveId: number | null
  mvePrefixo: string | null
  mveDescricao: string | null
  dt: string
  /** linhas do dia (máquina) ou 1 quando o período do EPP já tem data */
  linhasCount: number
  lastUpdatedAt: number
  state: string
}

/** Parte diária na fila de envio: o dia de uma máquina (principal e frações) ou um período de EPP. */
export interface OutParteDiariaSiga {
  id: string
  /** obra do InfraWork (é com ela que a função `siga-campo` é chamada) */
  obraId: string
  modulo: 'MVE' | 'EPP'
  mveId: number
  mvePrefixo: string | null
  mveDescricao: string | null
  /** dia do lançamento (máquina) ou o dia em que o período foi gravado (EPP) */
  dt: string
  /** o que vai ao servidor, já conferido ao gravar: um dos dois, conforme o módulo */
  mve: LancamentoMveDto | null
  epp: LancamentoEppDto | null
  /** estado completo do lançamento (JSON): reabre como rascunho se o servidor recusar */
  draftState: string
  capturedAt: string
  cadastradorNome: string
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
  rejeicao?: RejeicaoParteDiariaSiga | null
  /** o que o servidor respondeu ao aceitar (`simulado` = conferido, não gravado no SIGA) */
  resposta?: EnvioParteDiariaResposta | null
}

/**
 * Cache chave/valor das listas do SIGA. Carreteiro: `catalogo:<obra>`, `caminhoes:<obra>:<obraSiga>:<dia>`,
 * `servicos:<caminhão>:<dia>`. Parte Diária: chaves `pd:…` (ver `parteDiariaSiga/parteDiariaCache.ts`).
 */
export interface CacheSiga {
  key: string
  value: unknown
  fetchedAt: number
}
