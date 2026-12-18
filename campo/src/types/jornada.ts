/**
 * Abertura de jornada das equipes (migração 0122 do web): o efetivo do dia e a selfie da equipe, na obra de conserva
 * cuja empresa tem a capacidade `jornada_equipes`. O app lê por `campo_jornada` e envia por `campo_sync_jornada`.
 */

export type CategoriaEfetivo = 'mao_de_obra' | 'equipamento'

/** Uma linha do padrão do tipo de equipe (a composição cadastrada no web). */
export interface LinhaPadraoDto {
  categoria: CategoriaEfetivo
  descricao: string
  quantidade: number
  vinculo: 'propria' | 'terceiros'
}

/** Uma linha do efetivo lançado: a quantidade de hoje e a do padrão (null = a linha não está no padrão). */
export interface LinhaEfetivo {
  categoria: CategoriaEfetivo
  descricao: string
  quantidade: number
  padrao: number | null
  vinculo?: 'propria' | 'terceiros'
}

/**
 * Como a equipe abre a jornada, pelo tipo dela (migração 0127 do web):
 *  - `padrao`: o efetivo vem com a composição do tipo e a equipe ajusta quem faltou;
 *  - `zero`: tudo começa em zero e a equipe informa quem veio (não dá para só confirmar);
 *  - `automatica`: a composição é fixa (um operador e a máquina dele), a equipe só tira a selfie.
 */
export type ModoDaJornada = 'padrao' | 'zero' | 'automatica'

/** A jornada como o servidor guarda. */
export interface JornadaDto {
  id: string
  obra_id: string
  equipe_id: string
  data: string
  aberta_em: string
  /** "07:12", no fuso de Brasília */
  hora: string
  aberta_por: string | null
  efetivo: LinhaEfetivo[]
  foto_app_uuid: string | null
  lat: number | null
  lng: number | null
  trecho_id: string | null
  posicao_m: number | null
  local_texto: string | null
  corrigida_em: string | null
}

/** Uma equipe da conta (a da equipe, ou as do encarregado), com o padrão e a jornada de hoje. */
export interface EquipeJornadaDto {
  equipe_id: string
  nome: string
  tipo: string | null
  encarregado: string | null
  /** ausente em respostas antigas = padrao */
  modo?: ModoDaJornada
  padrao: LinhaPadraoDto[]
  jornada: JornadaDto | null
}

export interface CampoJornadaDto {
  /** a obra pede a abertura de jornada a esta conta */
  ligado: boolean
  /** o dia de hoje no servidor (Brasília) */
  hoje: string
  equipes: EquipeJornadaDto[]
}

/** O que o app envia. */
export interface JornadaRegistroDto {
  id: string
  obra_id: string
  equipe_id: string
  data: string
  aberta_em: string
  efetivo: LinhaEfetivo[]
  foto_app_uuid: string | null
  lat: number | null
  lng: number | null
  trecho_id: string | null
  posicao_m: number | null
  local_texto: string | null
}

export interface JornadaBatchResponse {
  aceitos: JornadaDto[]
  rejeitados: { app_uuid: string; motivo: string }[]
}
