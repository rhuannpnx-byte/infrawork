/**
 * Contrato com o InfraWork Web (migração 0034): o que as RPCs `campo_*` devolvem e recebem.
 * Os ids são uuid; as quantidades vêm em número (jsonb).
 */

export type UnidadeEspaco = 'km' | 'm' | 'estaca' | 'custom'

export interface ObraDto {
  id: string
  codigo: string
  nome: string
  empresa_id: string
  status?: string | null
  /** o lançamento pede o encarregado (false = pede só a equipe); ausente no catálogo antigo = pede */
  aponta_encarregado?: boolean
  /** a produção da obra mora em outro sistema da empresa (o SIGA); ausente = mora no InfraWork */
  producao_externa?: 'siga' | null
  /** nessa obra: desligada = a produção é lançada lá; simulacao e ligada = o app lança */
  gravacao_externa?: 'desligada' | 'simulacao' | 'ligada' | null
  /** Carreteiro do outro sistema nesta obra: simulacao e ligada = o app lança a ficha; ausente = catálogo antigo */
  carreteiro_externo?: 'desligada' | 'simulacao' | 'ligada' | null
  /** Parte Diária do outro sistema nesta obra: simulacao e ligada = o app lança; ausente = catálogo antigo */
  parte_diaria_externa?: 'desligada' | 'simulacao' | 'ligada' | null
  /** obra = como sempre; conserva = contrato recorrente, com frentes de serviço (migração 0078). Ausente = obra */
  modalidade?: 'obra' | 'conserva'
  /** a obra é montada pelo organograma: a equipe tem o tipo, o contrato e o encarregado (0104) */
  organograma?: boolean
}

/**
 * Forma de medir do serviço (migração 0079): quantidade (digitada, como sempre), extensão (km inicial e final),
 * extensão × largura, dimensões (comprimento × largura × espessura num km) ou contagem (digitada, num km).
 */
export type ModoMedicao = 'quantidade' | 'extensao' | 'extensao_largura' | 'dimensoes' | 'contagem'

/** Lados do local: direito, canteiro central e esquerdo (o nome de cada um vem em `LocalDto.lado_rotulos`). */
export type LadoChave = 'LD' | 'CC' | 'LE'

export interface MaterialServicoDto {
  id: string
  nome: string
  unidade: string | null
}

/** Serviço (agrupador do orçamento) com a parametrização do Planejamento. */
export interface ServicoDto {
  id: string
  codigo: string
  descricao: string
  unidade: string | null
  modo_lancamento: 'quantidade' | 'viagens'
  controla_material: boolean
  material: MaterialServicoDto | null
  material_obrigatorio: boolean
  /** o material é lançado com a mesma quantidade do serviço: o app mostra e não pede (ausente = digitado) */
  material_pela_quantidade?: boolean
  habilita_obs: boolean
  exige_local: boolean
  /** viagem medida por volume ou por peso (peso exige o ticket); ausente em catálogos antigos = volume */
  medicao_viagem?: 'volume' | 'peso'
  // ── só nos serviços de `servicos_medida` (forma de medir diferente de "quantidade"); ausente = quantidade ──
  modo_medicao?: ModoMedicao
  /** leva a medida em metros, m² ou m³ à unidade do serviço (ha = 0,0001; t = 2,4) */
  medida_fator?: number
  pede_lado?: boolean
  pede_faixa?: boolean
  pede_chuva?: boolean
  /** o lançamento pede a posição do celular ("Usar minha posição"); sem ela o web marca "conferir" */
  pede_gps?: boolean
}

/** Frente de serviço da obra (roçada mecanizada, remendos…): agrupa serviços e diz quem executa. */
export interface FrenteDto {
  id: string
  nome: string
  /** desenho da aba da planilha do cliente e do formulário (area_tres_lados = largura por lado) */
  layout:
    | 'area_lado'
    | 'area_tres_lados'
    | 'extensao'
    | 'extensao_lados'
    | 'dimensoes'
    | 'ponto'
    | 'contagem'
  /** equipe = o apontador escolhe a equipe; equipamento = escolhe o equipamento (a equipe vem dele) */
  executor: 'equipe' | 'equipamento'
  contrato: { id: string; numero: string; nome: string | null } | null
  /** os serviços da frente (item do orçamento), na ordem */
  servicos: string[]
  /** o nome do serviço dentro da frente, quando é outro */
  rotulos: Record<string, string>
}

/**
 * Vaga de equipamento da obra, pelo apelido do campo ("TP 01"), e a equipe dela. O veículo da frota é opcional: o
 * trator da vaga pode mudar, e sem veículo prefixo, tipo e modelo vêm nulos.
 */
export interface EquipamentoDto {
  id: string
  apelido: string
  prefixo: string | null
  tipo: string | null
  modelo: string | null
  equipe_id: string | null
  /** o grupo da equipe do equipamento (0129): a conta do grupo lança com os tratores das equipes dele */
  grupo_id?: string | null
}

export interface NomeDto {
  id: string
  nome: string
  /** em obra de produção externa: tem correspondente no outro sistema (só esses servem à produção) */
  externa?: boolean
}

export interface EncarregadoDto extends NomeDto {
  apelido: string | null
}

export interface EquipeDto extends NomeDto {
  /** Encarregado da equipe (ausente em catálogos antigos). */
  encarregado_id?: string | null
  /** Tipo de equipe (a frente de serviço da conserva), no organograma (0104) */
  frente_id?: string | null
  /** Contrato da equipe, no organograma (0104) */
  contrato?: { id: string; numero: string; nome: string | null } | null
  /** Base da equipe (rodovia ou trecho), no organograma (0104) */
  base?: string | null
  /** Fiscais da equipe e o equipamento que cada um opera (0104) */
  fiscais?: { nome: string; equipamento_id: string | null }[]
  /** O grupo de que a equipe faz parte (0129): o trabalho do grupo aparece também para ela */
  grupo_id?: string | null
  grupo_nome?: string | null
}

/**
 * Quem entrou no app, no organograma da obra (0104): o login de uma equipe vê só ela; o de um encarregado, as
 * equipes dele. Os dois null = o usuário vê a obra inteira.
 */
export interface LoginDaObraDto {
  tipo: 'equipe' | 'encarregado' | null
  equipes: string[] | null
}

/** Local da obra: eixo (com estaqueamento) ou área. */
export interface LocalDto {
  id: string
  nome: string
  /** em obra de produção externa: tem correspondente no outro sistema (só esses servem à produção) */
  externa?: boolean
  tipo: 'eixo' | 'area'
  ordem: number
  comprimento_m: number | null
  geometry_comprimento_m: number | null
  unidade_espaco_padrao: UnidadeEspaco
  unidade_custom_label: string | null
  unidade_custom_divisor_m: number | null
  marcador_valor_inicial: number | null
  geometry_sentido: 'natural' | 'invertido' | null
  /** os lados do local com o nome que a rodovia usa ({ LD: 'Sul', LE: 'Norte' }); null = sem lados */
  lado_rotulos?: Partial<Record<LadoChave, string>> | null
  /** versão do eixo para o app (traçado + marcos de km); null = sem traçado. O eixo vem por `campo_eixos` */
  eixo_versao?: string | null
}

/**
 * `campo_eixos(obra)`: o traçado do local reamostrado a cada `passo_m` metros (`pontos`: [lat, lng, distância no
 * traçado]) e os marcos de km (a distância no traçado de cada marco e a posição dele em metros internos).
 */
export interface EixoDto {
  trecho_id: string
  versao: string
  passo_m: number
  pontos: [number, number, number][]
  comprimento_m: number | null
  geometry_comprimento_m: number | null
  geometry_sentido: 'natural' | 'invertido' | null
  marcos: { km: number; dist_m: number; posicao_m: number }[]
}

export interface VeiculoDto {
  id: string
  prefixo: string
  placa: string | null
  tipo: string
  modelo: string | null
  proprietario: 'proprio' | 'terceiro'
  capacidade_m3: number | null
}

export interface OrigemDestinoDto {
  id: string
  nome: string
  tipo:
    | 'jazida'
    | 'pedreira'
    | 'areal'
    | 'caixa_emprestimo'
    | 'usina'
    | 'central'
    | 'bota_fora'
    | 'deposito'
    | 'pista'
    | 'outro'
  trecho_id: string | null
  /** onde o acesso encontra o eixo (m no trecho); fora da pista */
  estaca_acesso_m?: number | null
  distancia_acesso_km?: number | null
}

export interface RotaDto {
  origem_id: string
  destino_id: string
  dmt_km: number
}

/** `campo_catalogo(obra)` — tudo que o app precisa da obra, sem preços nem custos. */
export interface CatalogoDto {
  versao: string
  obra: ObraDto
  servicos: ServicoDto[]
  equipes: EquipeDto[]
  encarregados: EncarregadoDto[]
  locais: LocalDto[]
  veiculos: VeiculoDto[]
  origens_destinos: OrigemDestinoDto[]
  rotas: RotaDto[]
  /** serviços com forma de medir (0079); ausente no catálogo antigo */
  servicos_medida?: ServicoDto[]
  /** frentes de serviço ativas (0079); ausente no catálogo antigo */
  frentes?: FrenteDto[]
  /** equipamentos ativos da obra, com o apelido (0079); ausente no catálogo antigo */
  equipamentos?: EquipamentoDto[]
  /** o que o login atende no organograma (0104); ausente no catálogo antigo */
  login?: LoginDaObraDto
}

/** Uma leitura do GPS no lançamento: onde o celular estava e a posição que ela dá no eixo. */
export interface GpsPontoDto {
  lat: number
  lng: number
  precisao_m?: number | null
  /** posição em metros internos do local, pelo eixo */
  posicao_m?: number | null
  /** ISO 8601 */
  em?: string | null
}

/** O objeto `medida` de `campo_sync_producao` (0079). */
export interface MedidaDto {
  frente_id: string | null
  equipamento_id: string | null
  lado: LadoChave | null
  faixa: string | null
  comprimento_m: number | null
  largura_m: number | null
  espessura_m: number | null
  chuva: boolean
  gps: { inicio?: GpsPontoDto; fim?: GpsPontoDto } | null
}

/** Registro do lote `campo_sync_producao` (upsert por app_uuid). */
export interface ProducaoRegistroDto {
  app_uuid: string
  obra_id: string
  data: string
  item_orcamentario_id: string
  equipe_id: string | null
  encarregado_id: string | null
  quantidade: number
  trecho_id: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  estaca_inicial: string | null
  estaca_final: string | null
  frente: string | null
  obs: string | null
  material_qtd: number | null
  /** só quando o serviço tem forma de medir ou o lançamento tem frente/equipamento */
  medida?: MedidaDto
  /** o trecho programado em que a equipe lançou (migração 0114); só vai nesses lançamentos */
  programacao_item_id?: string
  excluir?: boolean
}

export interface ProducaoBatchResponse {
  aceitos: string[]
  rejeitados: { app_uuid: string; motivo: string }[]
}

export interface ViagemDto {
  id: string
  item_orcamentario_id: string
  origem_id: string | null
  destino_id: string | null
  hora_carga: string | null
  hora_descarga: string | null
  /** na unidade do serviço, como o apontador lançou */
  quantidade: number
  material_qtd: number | null
  /** só com dmt_manual; senão o banco calcula */
  dmt_km: number | null
  dmt_manual: boolean
  nf_ticket: string | null
  estaca_carga_m: number | null
  estaca_descarga_m: number | null
  obs: string | null
  carregador_id: string | null
}

/** Ficha de viagens do dia (cabeçalho + viagens) — `campo_sync_ficha`, idempotente pelos ids. */
export interface FichaDto {
  id: string
  obra_id: string
  data: string
  veiculo_id: string | null
  motorista: string | null
  encarregado_id: string | null
  equipe_id: string | null
  obs: string | null
  origem: 'campo'
  /** versão do servidor em que a edição se baseou */
  versao?: string | null
  viagens: ViagemDto[]
  excluir?: boolean
}

export interface FotoMetaDto {
  app_uuid: string
  obra_id: string
  producao_app_uuid: string | null
  item_orcamentario_id: string | null
  encarregado_id: string | null
  lat: number | null
  lng: number | null
  captured_at: string
  storage_key: string
  mime: string
  size_bytes: number
  width: number | null
  height: number | null
  obs: string | null
  /** foto da correção de um item de demanda (migração 0082); só vai nessas fotos */
  demanda_item_id?: string
  papel?: 'correcao' | 'jornada'
  /** foto de um trecho programado (migração 0114); só vai nessas fotos */
  programacao_item_id?: string
  /**
   * o local da foto e a posição no eixo, em metros internos (migração 0098); null = sem local. Vão sempre, mesmo
   * null: o banco anterior à 0098 ignora as duas chaves.
   */
  trecho_id: string | null
  posicao_m: number | null
}

// ── Visão estratégica (campo_painel) — só god, adm e engenheiro ─────────────────────────────────────────────────
export type StatusServico =
  | 'sem_plano'
  | 'nao_iniciado'
  | 'concluido'
  | 'em_andamento'
  | 'atrasado'
  | 'em_risco'
  | 'no_prazo'
  | 'adiantado'

export interface PainelServicoDto {
  id: string
  codigo: string
  /** posição na ordem única dos serviços da obra (migração 0118); ausente nos retratos guardados antes dela */
  ordem?: number | null
  descricao: string
  unidade: string | null
  qtd_plan: number | null
  qtd_real: number
  pct_avanco: number | null
  pct_esperado: number | null
  status: StatusServico
  desvio_dias: number | null
  inicio: string | null
  fim: string | null
  ritmo_plan: number | null
  media_7d: number | null
  /** produção dos últimos 14 dias (o último é hoje) */
  dias14: number[]
  valor_executado: number
  valor_previsto: number
  excedente_qtd: number | null
}

export interface PainelServicoEquipeDto {
  id: string
  codigo: string | null
  descricao: string | null
  unidade: string | null
  hoje: number | null
  d7: number | null
  d30: number | null
  dias: number
  aderencia?: number | null
}

export interface PainelEquipeDto {
  id: string | null
  nome: string
  lancou_hoje: boolean
  ativa_semana: boolean
  dias_30d: number
  registros_7d: number
  ultimo: string | null
  servicos: PainelServicoEquipeDto[] | null
}

/** Produção dos últimos 90 dias somada por dia, serviço, equipe e encarregado (mapa de calor). */
export interface PainelProducaoDto {
  desde: string
  dias: { d: string; s: string; e: string | null; n: string | null; q: number }[]
  servicos: Record<
    string,
    {
      codigo: string | null
      descricao: string | null
      unidade: string | null
      /** produção diária da composição, de UMA equipe (ausente nos retratos guardados antes da 0094) */
      meta?: number | null
    }
  >
  equipes: Record<string, string>
  encarregados: Record<string, string>
}

export interface PainelDto {
  versao: string
  gerado_em: string
  hoje: string
  obra: { id: string; codigo: string; nome: string }
  referencia: { nome: string; vigente: boolean } | null
  resumo: {
    avanco: number | null
    esperado: number | null
    registros_hoje: number
    registros_7d: number
    registros_30d: number
    servicos_hoje: number
    servicos_7d: number
    dias_30d: number
    equipes_hoje: number
    equipes_7d: number
    ultimo_lancamento: string | null
  }
  financeiro: {
    contrato: number
    servicos: number
    executado: number
    executado_mes: number
    previsto: number
    servicos_alem_contrato: number
  }
  curva: { s: string; p: number | null; r: number | null }[]
  servicos: PainelServicoDto[]
  equipes: PainelEquipeDto[]
  encarregados: PainelEquipeDto[]
  /** ausente nos retratos guardados antes da 0045 */
  producao?: PainelProducaoDto
  ultimos: {
    data: string
    codigo: string | null
    descricao: string | null
    qtd: number
    unidade: string | null
    equipe: string | null
    encarregado: string | null
    estacas: string | null
    origem: string
    por: string | null
  }[]
}

/** Uma posição do aparelho para `campo_sync_posicoes` (migração 0115). */
export interface PosicaoRegistroDto {
  app_uuid: string
  obra_id: string
  aparelho_id: string
  /** a hora da leitura do GPS, em ms */
  em: number
  lat: number
  lng: number
  precisao_m?: number
  velocidade_ms?: number
  rumo?: number
}

/** `campo_posicao_config`: se a obra registra a posição do aparelho desta conta, e de quanto em quanto. */
export interface PosicaoConfigDto {
  ligado: boolean
  intervalo_s: number
  distancia_m: number
}
