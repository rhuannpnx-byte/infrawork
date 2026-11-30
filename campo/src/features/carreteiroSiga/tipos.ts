import type { POSICOES_R, SN, TipoFicha } from './carreteiroRegras'

/**
 * Contrato do Carreteiro do SIGA com a função `siga-campo` do InfraWork Web (uma Edge Function: o app fala só com
 * ela, e ela fala com o SIGA). Toda chamada leva a obra do InfraWork (`obra_id`); a "obra do SIGA" é escolhida na
 * ficha, dentro do projeto do SIGA ligado a essa obra.
 */

export type ModoCarreteiro = 'desligada' | 'simulacao' | 'ligada'

/** Obra do SIGA dentro do projeto. `tipo: null` = tipo de obra que o Carreteiro não atende. */
export interface ObraSiga {
  id: number
  codigo: string | null
  nome: string
  tipo: TipoFicha | null
  tipoNome: string | null
}

/** Local de carga. `origem` é a sigla que as regras leem ('P' = pista, 'U' = usina…). */
export interface LocalCargaSiga {
  id: number
  origem: string | null
  nome: string
}

/** Destino (local de descarga). `deposito` é a sigla das regras ('P' pista no R; 'A'/'R' avenida/rua no U). */
export interface DestinoSiga {
  id: number
  nome: string
  deposito: string | null
  bairro?: string | null
  rua?: string | null
}

/** `carreteiro_catalogo` */
export interface CatalogoCarreteiro {
  projeto_id: number
  modo: ModoCarreteiro
  hoje: string
  obras: ObraSiga[]
  locais_carga: LocalCargaSiga[]
  destinos_rodoviario: DestinoSiga[]
  destinos_urbana: DestinoSiga[]
}

export interface ChefeSiga {
  id: number
  nome: string
}

export interface CaminhaoSiga {
  id: number
  prefixo: string | null
  placa: string | null
  marca: string | null
  modelo: string | null
  /**
   * Caminhão da frota própria (no SIGA, "M+C": contrato de locação e de produção no mês). As viagens dele não viram
   * ficha de carreteiro: entram na linha do dia da Parte Diária. Quem decide é o cadastro do SIGA; a marca aqui é
   * só para a tela.
   */
  proprio: boolean
  /** Capacidade de carga do cadastro do SIGA. Ausente em lista guardada por uma versão anterior do app. */
  capacidadeCarga?: number | null
}

/** `carreteiro_caminhoes`: o chefe da obra na data e os caminhões dele (de terceiro e da frota própria). */
export interface CaminhoesCarreteiro {
  dt: string
  chefe: ChefeSiga
  caminhoes: CaminhaoSiga[]
}

/** Serviço que o caminhão pode lançar na data, com o item de contrato (a prévia de produção e valor usa isto). */
export interface ServicoCarreteiro {
  id: number
  nome: string
  inativo: boolean
  unidade: string | null
  material: string | null
  contratoItemId: number | null
  contratoGarantia: number | null
  contratoPreco: number | null
  contratoDtInicio: string | null
  contratoDtFinal: string | null
  /** mais de um item de contrato vigente para o serviço: o SIGA usa o mais recente e avisa */
  contratoItensVigentes: number | null
  /**
   * O serviço trava a quantidade da viagem na capacidade do caminhão (regra do SIGA): ela não é digitada. Ausente em
   * lista guardada por uma versão anterior do app; nesse caso o servidor aplica a regra no envio.
   */
  bloqueioCubagem?: boolean | null
  /**
   * Capacidade de carga do caminhão a que a lista pertence. Vem em cada serviço para o retrato guardado na viagem
   * bastar sem sinal. Vazia ou zero em serviço que trava a quantidade: a viagem não pode ser lançada.
   */
  capacidadeCarga?: number | null
}

/** `carreteiro_precheck`: as regras de cabeçalho, sem gravar. */
export interface PrecheckCarreteiro {
  ok: boolean
  proprio?: boolean
  chefe: ChefeSiga | null
  transferenciaId: number | null
  bloqueios: { code: string; message: string }[]
  avisos: string[]
}

export type PosicaoDescarga = (typeof POSICOES_R)[number]

/** Viagem da ficha, como vai ao servidor (o mesmo DTO do Monito; as chapas vão vazias: aqui o usuário não tem). */
export interface ViagemCarreteiroSigaDto {
  id: string
  servicoExecutadoId: number
  servicoExecutadoNome: string
  mveId: number
  localCargaId: number | null
  localCargaNome: string | null
  /** equipamento de carga (a máquina que carregou o caminhão): só na ficha sem NF, e opcional */
  equipamentoCargaId: number | null
  cargaChapaApontador: null
  cargaHora: string | null
  cargaEstacaOrigem: string | null
  cargaDtFixo: number | null
  localDescargaId: number | null
  localDescargaNome: string | null
  descargaChapaApontador: null
  descargaHora: string | null
  descargaEstacaDescarga: string | null
  descargaBairro: string | null
  descargaRua: string | null
  descargaLargura: number | null
  descargaComprimento: number | null
  descargaPosicao: string | null
  concreto: SN
  nf: string | null
  volume: number | null
}

/** Ficha com as viagens dentro (`carreteiro_enviar`). `obraId` é a obra do SIGA. */
export interface FichaCarreteiroSigaDto {
  id: string
  tipo: TipoFicha
  mveId: number
  obraId: number
  dtMovimentacao: string
  kmInicial: number | null
  kmFinal: number | null
  chapaEncarregado: null
  chapaMotorista: null
  fichaConcreto: SN
  capturedAt: string
  viagens: ViagemCarreteiroSigaDto[]
}

/**
 * Resposta de `carreteiro_enviar` quando o servidor aceita. Em simulação nada é gravado no SIGA.
 *
 * Caminhão de frota própria (`proprio`): as viagens entram na linha do dia da Parte Diária (`sigaMveId`). Se ela
 * ainda não existe, o servidor GUARDA a ficha (`aguardandoParteDiaria`, com o `motivo`) e grava sozinho depois: para
 * o aparelho o envio terminou, não é recusa nem volta para a fila.
 */
export interface EnvioCarreteiroResposta {
  ok?: boolean
  appUuid?: string
  tipo?: TipoFicha
  fichaConcreto?: SN
  chefeEquipeId?: number
  chefeEquipeNome?: string
  transferenciaId?: number | null
  valorFicha?: number
  carreteiroId?: number | null
  viagensInseridas?: number
  numeroFicha?: string | null
  syncedAt?: string
  simulado?: boolean
  jaGravado?: boolean
  /** caminhão de frota própria */
  proprio?: boolean
  /** linha do dia da Parte Diária que recebeu (ou, em simulação, receberia) as viagens */
  sigaMveId?: number | null
  /** o servidor está guardando a ficha até a parte diária do dia existir */
  aguardandoParteDiaria?: boolean
  /** em simulação: se fosse gravada, a ficha ficaria esperando a parte diária */
  aguardariaParteDiaria?: boolean
  /** o que falta para a ficha entrar (ou, em simulação, o que faltaria) */
  motivo?: string | null
  /** a espera terminou sem gravar (expirou, ou o SIGA recusou na hora de anexar): o motivo, para a tela */
  naoGravada?: string | null
}

/** Ficha de frota própria que está no servidor: guardada à espera da parte diária, ou encerrada sem gravar. */
export interface FichaPropriaNoServidor {
  id: string
  dtMovimentacao: string
  mveId: number
  obraId: number
  ficha: string | null
  viagens: number
  recebidaEm: string
  /** o que falta para entrar */
  motivo: string | null
  /** por que não foi gravada (só nas encerradas) */
  resultado?: string
  /** "29/11/2026 · CB-10 (frota própria) · 2 viagens" */
  rotulo: string | null
}

/**
 * `carreteiro_pendentes`: as fichas de frota própria do usuário que o servidor guarda (`pendentes`), as que ele não
 * conseguiu gravar nos últimos 30 dias (`recusadas`) e, das que o aparelho perguntou, as que já entraram no SIGA
 * (`gravadas`, com a resposta que o envio teria recebido).
 */
export interface FichasPropriasNoServidor {
  pendentes: FichaPropriaNoServidor[]
  recusadas: FichaPropriaNoServidor[]
  gravadas: { id: string; resposta: EnvioCarreteiroResposta }[]
}
