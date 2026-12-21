import type {
  CatalogoDto,
  EixoDto,
  GpsPontoDto,
  LadoChave,
  ModoMedicao,
  ObraDto,
  PainelDto,
} from '@/types/dtos'
import type {
  EnvioCarreteiroResposta,
  FichaCarreteiroSigaDto,
} from '@/features/carreteiroSiga/tipos'
import type {
  EnvioParteDiariaResposta,
  LancamentoEppDto,
  LancamentoMveDto,
} from '@/features/parteDiariaSiga/tipos'
import type { DemandaItemDto, SituacaoAtendimento, TipoDemandaDto } from '@/types/demandas'
import type { SemanaProgramadaDto } from '@/types/programacao'
import type { AtivoEstoqueDto, ConsumoDto } from '@/types/estoque'
import type { EquipeJornadaDto, LinhaEfetivo } from '@/types/jornada'
import type { ExecucaoDto, OrigemDaExecucao, Pausa } from '@/types/execucao'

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
 *  - pacote_siga            o que o Carreteiro e a Parte Diária leem do SIGA, guardado por obra e módulo para lançar
 *                           sem sinal (um pacote por módulo, em partes); fica até um download mais novo dar certo
 *  - pacote_estado          de quando é cada pacote e como terminou a última tentativa de baixá-lo
 *  - draft_parte_diaria_siga  partes diárias do SIGA em andamento (o dia de uma máquina ou o período de um EPP)
 *  - out_parte_diaria_siga    partes diárias do SIGA na fila de envio (um envio = um dia ou um período)
 *  - cat_eixo       o eixo de cada local com traçado (`campo_eixos`): pontos a cada 50 m e marcos de km, para dar o km
 *                   pela posição do celular sem internet. Sem prazo: trocado quando a versão muda no catálogo
 *  - cat_demandas   a lista de demandas do cliente por obra (`campo_demandas`): tipos e itens pendentes e encerrados
 *                   nos últimos 7 dias. Sem prazo: trocada quando a versão muda
 *  - cat_demanda_foto  as fotos de evidência dos itens pendentes (a foto que o cliente mandou), para abrir sem sinal;
 *                   com limite de espaço, e apagadas quando o item sai da lista ou deixa de estar pendente
 *  - out_demanda    atendimentos dos itens de demanda (iniciar, atender, ligar o lançamento), idempotentes pelo id
 *                   (= app_uuid no servidor); vão depois da produção e das fotos
 *  - cat_programacao  a programação semanal por obra (`campo_programacao`): a semana atual e a próxima, com o
 *                   executado de cada item. Sem prazo: trocada quando a versão muda (o executado muda a versão)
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

/** O eixo de um local guardado no aparelho (chave: obra + local). */
export interface CatEixo extends EixoDto {
  obraId: string
  trechoId: string
  fetchedAt: number
}

/** Posição do celular no lançamento (início e fim da faixa, ou o ponto). */
export type GpsLancamento = { inicio?: GpsPontoDto; fim?: GpsPontoDto }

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
  // ── medida, frente e equipamento (0079). Ausentes nas linhas gravadas antes: valem como "quantidade" sem frente ──
  /** forma de medir do serviço no momento do lançamento */
  modoMedicao?: ModoMedicao | null
  /** fator da medida no momento do lançamento (para remontar o serviço se ele sair do catálogo) */
  medidaFator?: number | null
  frenteId?: string | null
  frenteNome?: string | null
  equipamentoId?: string | null
  equipamentoApelido?: string | null
  lado?: LadoChave | null
  /** o nome do lado no local ("Sul") */
  ladoNome?: string | null
  faixa?: string | null
  comprimentoM?: number | null
  larguraM?: number | null
  espessuraM?: number | null
  chuva?: boolean
  gps?: GpsLancamento | null
  /** o trecho programado em que a equipe lançou (tarefa da programação). Ausente nos demais lançamentos */
  programacaoItemId?: string | null
  /** a tarefa em andamento sem demanda nem trecho em que a equipe lançou (migração 0128). Ausente nos demais */
  execucaoId?: string | null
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
  /**
   * foto da correção de um item de demanda (vai com `demanda_item_id` e `papel: 'correcao'`, na pasta `demanda/`).
   * Ausente nas fotos gravadas antes da versão 7 do banco.
   */
  demandaItemId?: string | null
  /** "TRO 22712026 · item 1": o item da foto, para as listas */
  demandaRotulo?: string | null
  /** foto de um trecho programado (vai com `programacao_item_id`, na pasta `programacao/`). Ausente nas demais */
  programacaoItemId?: string | null
  /**
   * a selfie da abertura de jornada (migração 0122): o id da jornada no aparelho. Vai com o papel `jornada`, na pasta
   * `jornada/`; a jornada aponta a foto pelo app_uuid. Ausente nas demais
   */
  jornadaId?: string | null
  /**
   * foto de uma tarefa em andamento sem demanda nem trecho (a produção sem tarefa iniciada, migração 0128): o id da
   * execução. A foto fica no aparelho, para compartilhar, enquanto a tarefa está aberta. Ausente nas demais
   */
  execucaoId?: string | null
  /** o local da foto (obra_trecho) e a posição no eixo, em metros internos; ausentes nas fotos de antes */
  trechoId?: string | null
  posicaoM?: number | null
  /** "BR-060 km 388,200 Sul": a linha do local na marca d'água, para a lista */
  localRotulo?: string | null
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

// ─── Demandas do cliente (migração 0082) ─────────────────────────────────────────────────────────────────────

/** A lista de demandas de uma obra, como `campo_demandas` devolveu. */
export interface CatDemandas {
  obraId: string
  /** md5 do conteúdo (null = o servidor não tem as demandas) */
  versao: string | null
  tipos: TipoDemandaDto[]
  itens: DemandaItemDto[]
  /** quando o servidor montou a lista (relógio do servidor) */
  geradoEm: string | null
  /**
   * quando o aparelho pediu a lista guardada (relógio do aparelho): um atendimento enviado antes disso já está nela,
   * e a situação que o servidor diz vale sobre a do aparelho
   */
  pedidoEm: number
  /** quando a lista foi conferida por último (com ou sem mudança) */
  fetchedAt: number
  /** o servidor ainda não tem as demandas (anterior à migração 0082): sem cartão e fora da prontidão */
  semSuporte?: boolean
}

/**
 * O estoque de uma obra na Visão estratégica: os tanques e depósitos e o consumo do último período pedido, como o
 * servidor devolveu na última vez com rede (abre sem sinal com a data do retrato).
 */
export interface CatEstoque {
  obraId: string
  ativos: AtivoEstoqueDto[]
  /** o consumo do último período pedido (null antes da primeira leitura) */
  consumo: ConsumoDto | null
  fetchedAt: number
}

/** A programação semanal de uma obra (a semana atual e a próxima), como `campo_programacao` devolveu. */
export interface CatProgramacao {
  obraId: string
  /** md5 do conteúdo (null = o servidor não tem a programação) */
  versao: string | null
  semanas: SemanaProgramadaDto[]
  /** quando o servidor montou a resposta (relógio do servidor) */
  geradoEm: string | null
  /** quando foi conferida por último (com ou sem mudança) */
  fetchedAt: number
  /** o servidor ainda não tem a programação (anterior à migração 0083): sem cartão e fora da prontidão */
  semSuporte?: boolean
}

/** Foto de evidência de um item pendente, guardada para abrir sem sinal (o arquivo em bytes, como em `OutFoto`). */
export interface CatDemandaFoto {
  /** o id da foto no servidor */
  id: string
  obraId: string
  itemId: string
  storageKey: string
  mime: string
  bytes: number
  fileData: ArrayBuffer
  fetchedAt: number
}

/**
 * Um atendimento de item de demanda na fila de envio (`campo_sync_demanda`). Cada toque grava um registro novo (o
 * banco guarda o último app_uuid aplicado e reconhece o reenvio). O registro que só liga um lançamento ao item repete
 * a situação que o item tem no aparelho (nunca volta um atendido para "em atendimento").
 */
export interface OutDemanda {
  id: string // uuid (vira app_uuid)
  obraId: string
  itemId: string
  situacao: SituacaoAtendimento
  /** quando o item foi atendido no aparelho (só no atendido) */
  atendidoEm: string | null
  /** a observação (vai só quando há texto: sem ela o banco guarda a que já tinha) */
  obs: string | null
  /** atendido sem foto da correção (o motivo está na observação) */
  semFoto?: boolean
  /** o lançamento do app ligado ao item (app_uuid da produção) */
  producaoAppUuid: string | null
  /** "TRO 22712026 · item 1" e o que fazer: para mostrar a recusa mesmo depois que o item sair da lista */
  rotulo: string
  resumo: string | null
  capturedAt: string
  cadastradorNome: string
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
}

/**
 * O "concluir" de um trecho programado, gravado no aparelho e enviado por `campo_sync_programacao` depois dos
 * lançamentos e das fotos do trecho. Guarda o rótulo e o texto do trecho: ele sai da lista assim que o servidor
 * recebe, e a tela "Concluído" (e a recusa, se houver) ainda precisa dizer qual era.
 */
export interface OutProgramacao {
  id: string // uuid (vira app_uuid)
  obraId: string
  itemId: string
  /** quando a equipe concluiu no aparelho */
  concluidoEm: string
  /** "Roçada manual · BR-060 km 393,6 → 385" */
  rotulo: string
  /** o texto que acompanha as fotos ao compartilhar */
  texto: string | null
  capturedAt: string
  cadastradorNome: string
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
}

// ─── Abertura de jornada (obra que pede a jornada das equipes) ────────────────────────────────────────────────

/** O que `campo_jornada` devolveu para a obra: as equipes da conta, o padrão e a jornada de hoje no servidor. */
export interface CatJornada {
  obraId: string
  ligado: boolean
  /** o dia de hoje no servidor quando a lista veio */
  hoje: string
  equipes: EquipeJornadaDto[]
  fetchedAt: number
  /** o servidor ainda não tem a jornada (anterior à migração 0122): sem cartão */
  semSuporte?: boolean
}

/**
 * Uma jornada esperando o envio (`campo_sync_jornada`). Uma por jornada (a chave é o id dela): corrigir no aparelho
 * regrava o mesmo registro, que volta para a fila. A enviada fica, para a tela inicial e para compartilhar de novo.
 */
export interface OutJornada {
  id: string // uuid (o id da jornada no servidor)
  obraId: string
  equipeId: string
  equipeNome: string
  encarregadoNome: string | null
  data: string
  abertaEm: string
  efetivo: LinhaEfetivo[]
  /** a selfie (app_uuid da foto); null = vale a que o servidor já tem */
  fotoId: string | null
  lat: number | null
  lng: number | null
  trechoId: string | null
  posicaoM: number | null
  /** "BR-452 km 196,4": o local na hora de abrir */
  localTexto: string | null
  capturedAt: string
  cadastradorNome: string
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
}

// ─── Tarefa em andamento (obra que registra o tempo de execução, migração 0128) ───────────────────────────────

/** O que `campo_execucoes` devolveu para a obra: se a conta inicia tarefas e as que estão abertas no servidor. */
export interface CatExecucao {
  obraId: string
  ligado: boolean
  /** "18:00": a hora da pausa automática de quem esqueceu de pausar */
  fimExpediente: string
  abertas: ExecucaoDto[]
  fetchedAt: number
  /** o servidor ainda não tem a função (anterior à migração 0128): nada muda no app */
  semSuporte?: boolean
}

/**
 * Uma tarefa iniciada neste aparelho (ou aberta em outro e continuada aqui). É o estado da tarefa e a fila de envio ao
 * mesmo tempo: cada mudança (pausar, retomar, finalizar) regrava o registro, que volta para a fila
 * (`campo_sync_execucao`). A finalizada e enviada sai do aparelho depois de alguns dias.
 */
export interface OutExecucao {
  id: string // uuid (o id da execução no servidor)
  obraId: string
  equipeId: string
  equipeNome: string
  equipamentoId: string | null
  origem: OrigemDaExecucao
  demandaItemId: string | null
  programacaoItemId: string | null
  servicoId: string | null
  servicoNome: string | null
  /** "TRO 2271 · item 1", "Trecho programado", o nome do serviço: o título da tarefa nas listas */
  rotulo: string
  trechoId: string | null
  posicaoInicioM: number | null
  /** "BR-452 km 196,4": o local em que a tarefa começou */
  localTexto: string | null
  lat: number | null
  lng: number | null
  iniciadaEm: string
  pausas: Pausa[]
  finalizadaEm: string | null
  canceladaEm: string | null
  /** a hora, no aparelho, da última mudança (o envio mais antigo não desfaz o mais novo) */
  atualizadaEm: string
  capturedAt: string
  cadastradorNome: string
  syncStatus: SyncStatus
  lastSyncAttempt?: number | null
  failureReason?: string | null
  retryCount?: number
  /** quantos lançamentos e fotos o último envio aceito levou (lançou ou fotografou depois → vai de novo) */
  vinculosEnviados?: number
}

// ─── Posição do aparelho (obra que registra a posição dos aparelhos) ──────────────────────────────────────────

/**
 * Uma posição do aparelho esperando o envio (`campo_sync_posicoes`). Sai da fila assim que o servidor responde,
 * aceita ou recusada (ninguém corrige uma posição): a tabela só tem o que ainda não subiu.
 */
export interface OutPosicao {
  id: string // uuid (vira app_uuid)
  userId: string
  obraId: string
  aparelhoId: string
  /** a hora da leitura do GPS, em ms */
  em: number
  lat: number
  lng: number
  precisaoM: number | null
  velocidadeMs: number | null
  rumo: number | null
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

// ─── Pacotes do SIGA guardados no aparelho (ver `core/offline/pacotes.ts`) ─────────────────────────────────────

/** Os módulos do app que leem as listas do SIGA. */
export type ModuloPacote = 'carreteiro' | 'parte_diaria'

/**
 * Uma parte de um pacote. O pacote de um módulo numa obra é guardado em partes para a tela ler só o que usa (a
 * lista de equipamentos de carga, o detalhe de um equipamento…), e é trocado inteiro, numa transação, quando um
 * download mais novo dá certo.
 */
export interface PacoteSigaParte {
  /** obra do InfraWork */
  obraId: string
  modulo: ModuloPacote
  /** nome da parte: `base`, `caminhoes`, `equip_carga`, `mves`, `resumo`, `d:<equipamento>`… */
  parte: string
  valor: unknown
}

/** Situação do pacote de um módulo numa obra: o que está guardado e como foi a última tentativa de baixar. */
export interface PacoteEstado {
  obraId: string
  modulo: ModuloPacote
  /** quem baixou (o pacote é do usuário: as listas dependem do perfil dele no SIGA) */
  usuarioId: string
  /** quando o pacote guardado terminou de baixar (epoch ms); null = ainda não há pacote */
  baixadoEm: number | null
  /** a data a que o pacote guardado se refere (o dia do servidor quando foi montado), YYYY-MM-DD */
  dataRef: string | null
  /** tamanho do pacote guardado, como veio do servidor */
  bytes: number | null
  /** modo do módulo na obra, como o servidor disse por último */
  modo: 'desligada' | 'simulacao' | 'ligada' | null
  /** contagens do pacote guardado, para a tela (obras, caminhões, equipamentos…) */
  itens: Record<string, number> | null
  /** quando foi a última tentativa de baixar, com ou sem sucesso */
  tentativaEm: number | null
  /** tentativas seguidas que não deram certo (zera quando uma dá) */
  falhas: number
  /** por que a última tentativa não deu certo: falta de rede (ou servidor fora) ou recusa do servidor */
  erro: { tipo: 'rede' | 'recusa'; mensagem: string; code?: string | null } | null
}
