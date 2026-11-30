import type {
  FormularioMedicao,
  ItemContratoRegra,
  MotivoBloqueio,
  MveTp,
  TipoParte,
} from './parteDiariaRegras'

/**
 * Contrato da Parte Diária do SIGA com a função `siga-campo` do InfraWork Web (o app fala só com ela, e ela fala com
 * o SIGA). Toda chamada leva a obra do InfraWork (`obra_id`); as obras do SIGA oferecidas são só as do projeto ligado
 * a essa obra. Os corpos são os das rotas `/parte-diaria/*` do Monito Mobile, com `ok` e, nas leituras, `modo`.
 *
 * Aqui só os campos que o app lê: campo novo no servidor não quebra o app em campo.
 */

export type ModoParteDiaria = 'desligada' | 'simulacao' | 'ligada'

/** Quem o SIGA reconheceu na sessão (o usuário do InfraWork ligado ao usuário de lá). */
export interface SessaoParte {
  usuarioId: number | null
  perfil: string | null
  /** administrador do SIGA: não tem as travas de chefe de equipe (período do EPP antes da transferência…) */
  admin: boolean
  chefeSessaoId: number | null
}

/** Equipamento do mês: máquina ou veículo por horímetro (M, M+C) ou equipamento de pequeno porte (E). */
export interface MveParte {
  id: number
  prefixo: string | null
  marca: string | null
  modelo: string | null
  subgrupo: string | null
  tipo: TipoParte
  mveTp: MveTp | null
  medicaoGerada: boolean
  qtdMovimentacao: number
}

/** `parte_diaria_mves` */
export interface MvesParteDiaria {
  modo: ModoParteDiaria
  hoje: string
  dt: string
  mes: string
  sessao: SessaoParte
  items: MveParte[]
}

export interface ContratoMes {
  contratoItemId: number | null
  garantia: number | null
  /** preço unitário produtivo (o valor do período de EPP sai dele) */
  pup: number | null
  formularioMedicao: FormularioMedicao
  unidade: string | null
  dtInicio: string | null
  dtFinal: string | null
}

/**
 * Item de contrato do equipamento no mês, com o projeto dele. O equipamento que trabalha em obras de projetos
 * diferentes tem um item por projeto: o lançamento leva o do projeto da obra escolhida (o servidor decide).
 */
export interface ContratoDoMes extends ItemContratoRegra {
  /** preço unitário produtivo do item */
  pup: number | null
}

export interface ObraParte {
  id: number
  codigo: string
  nome: string | null
  projetoId: number | null
  /** projeto CMVE: não tem a consistência de horas da linha */
  projetoCmve: boolean
}

export interface ServicoParteDto {
  id: number
  nome: string
  /** parada mecânica: não paga */
  isento: boolean
  grupoId: number | null
  grupoNome: string | null
  inativo: boolean
}

export interface EquipeParte {
  id: number
  nome: string
  encarregadoId: number | null
  encarregadoNome: string | null
}

export interface ConfigParteDiariaDto {
  difKm: number | null
  difHora: number | null
  horaInicioFim: number | null
  diasRetroativo: number | null
}

/** Linha de máquina já lançada no SIGA (do mês ou do dia). */
export interface LinhaMveSiga {
  sigaMveId: number
  dt: string
  obraId: number | null
  obraCodigo: string | null
  servicoId: number | null
  servicoNome: string | null
  servicoGrupoId: number | null
  inicio: number
  termino: number
  chapa: string | null
  equipeId: number | null
  hInicio: string | null
  hFim: string | null
}

export type ModoDiaSiga = 'DIA_NOVO' | 'FRACOES' | 'BLOQUEADO'

export interface DiaMve {
  modo: ModoDiaSiga
  motivo: MotivoBloqueio | null
  message: string | null
  linhasHoje: LinhaMveSiga[]
  horimetroSugerido: number | null
  contratoDia: ContratoMes | null
  hodometroTransferenciaNoDia: number | null
  hodometroTransferenciaDiaSeguinte: number | null
}

interface ContextoBase {
  modo: ModoParteDiaria
  hoje: string
  dt: string
  mes: string
  diasNoMes: number
  sessao: SessaoParte
  mve: MveParte
  contratoMes: ContratoMes | null
  /**
   * Os itens de contrato do mês, com o projeto de cada um. Ausente em contexto guardado por uma versão anterior do
   * app: aí a prévia usa o preço de `contratoMes`.
   */
  contratos?: ContratoDoMes[]
  /** última transferência do equipamento (o período do EPP não começa antes da data dela) */
  transferencia: { id: number | null; dt: string } | null
  obras: ObraParte[]
  avisos: string[]
  bloqueios: { code: string; message: string }[]
}

/** `parte_diaria_contexto` de máquina ou veículo: o dia (novo, frações ou bloqueado) e o horímetro inicial. */
export interface ContextoMve extends ContextoBase {
  tipo: 'MVE'
  configs: ConfigParteDiariaDto
  linhasMes: LinhaMveSiga[]
  dia: DiaMve
}

/** Período de equipamento de pequeno porte já lançado no mês. */
export interface LinhaEppSiga {
  sigaEppId: number
  obraId: number | null
  obraCodigo: string | null
  servicoId: number | null
  servicoNome: string | null
  dtInicial: string
  dtFinal: string
  valor: number
  isento: boolean
  pup: number | null
}

/** `parte_diaria_contexto` de equipamento de pequeno porte: os períodos do mês e se dá para inserir. */
export interface ContextoEpp extends ContextoBase {
  tipo: 'EPP'
  linhasMes: LinhaEppSiga[]
  valorRealizadoMes: number
  podeInserir: boolean
  motivo: MotivoBloqueio | null
  message: string | null
  ultimaDtFinalOutroChefe: string | null
}

export type ContextoParteDiaria = ContextoMve | ContextoEpp

export interface ResumoDiaMve {
  horimetroSugerido: number | null
  formularioMedicao: FormularioMedicao | null
  linhasHoje: number
}

/** `parte_diaria_pacote`: tudo para montar as listas de qualquer equipamento e obra sem sinal. */
export interface PacoteParteDiaria {
  modo: ModoParteDiaria
  hoje: string
  dt: string
  mes: string
  mves: MveParte[]
  obras: ObraParte[]
  servicos: ServicoParteDto[]
  /** serviços que valem para qualquer equipamento e obra */
  universais: number[]
  servicosPorSubgrupo: Record<string, number[]>
  servicosPorObra: Record<string, number[]>
  subgrupoPorMve: Record<string, number | null>
  equipesPorProjeto: Record<string, EquipeParte[]>
  /** por equipamento: horímetro inicial e situação do dia */
  resumoDia: Record<string, ResumoDiaMve> | null
  /** o mesmo resumo para o dia anterior (o app lança ontem e hoje) */
  resumoOntem: { dt: string; porMve: Record<string, ResumoDiaMve> } | null
}

// ─── envio ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Linha do dia, como vai ao servidor (o mesmo DTO do Monito). `obraId` é a obra do SIGA. */
export interface LinhaMveDto {
  id: string
  obraId: number
  servicoExecutadoId: number
  /** obrigatória em toda linha, principal ou fração (o SIGA exige ao salvar a grade do mês) */
  equipeId: number
  /**
   * Número da ficha de papel do caminhão com viagens (frota própria). O app não manda: a ficha é lançada no
   * Carreteiro e o servidor numera ao pendurar as viagens na linha. O servidor ainda aceita o campo (app antigo).
   */
  ficha: null
  /** informativo: o servidor recalcula o início */
  medicaoInicio: number | null
  medicaoTermino: number
  chapa: string
  hInicio: string
  hFim: string
  observacao: string | null
}

/** `parte_diaria_enviar_mve { lancamento }`: o dia do equipamento, com a linha principal e as frações. */
export interface LancamentoMveDto {
  id: string
  mveId: number
  dtMovimentacao: string
  capturedAt: string
  modo: 'DIA_NOVO' | 'FRACOES'
  /** o início que o operador viu; se o SIGA tiver outro, recusa para ele rever o término */
  horimetroInicialEsperado: number | null
  linhas: LinhaMveDto[]
}

/** `parte_diaria_enviar_epp { lancamento }`: um período do equipamento de pequeno porte. */
export interface LancamentoEppDto {
  id: string
  mveId: number
  obraId: number
  servicoExecutadoId: number
  dtInicial: string
  dtFinal: string
  observacao: string | null
  capturedAt: string
}

/** O que o servidor responde ao aceitar. Em simulação (`simulado`) nada é gravado no SIGA. */
export interface EnvioParteDiariaResposta {
  ok?: boolean
  appUuid?: string
  simulado?: boolean
  jaGravado?: boolean
  syncedAt?: string
  chefeEquipeNome?: string | null
  /** o contrato usado é de outro projeto (o equipamento não tem item de contrato no projeto da obra) */
  avisos?: string[]
  /** máquina ou veículo */
  sigaMveIds?: number[]
  horimetroInicial?: number | null
  /** equipamento de pequeno porte */
  sigaEppId?: number | null
  valor?: number | null
  valorRealizadoMes?: number | null
}
