/**
 * Diário de obra (relatório diário, "RDO"; migração 0084): o relatório de cada dia da obra — clima, expediente,
 * efetivo, equipamentos, atividades, ocorrências, comentários e as fotos escolhidas com legenda —, montado a partir dos
 * lançamentos do dia (`diario_montar`, não grava), salvo em rascunho (`diario_salvar`) e aprovado por quem planeja a
 * obra (`diario_aprovar`; travado até `diario_reabrir`). Vale para qualquer obra.
 *
 * Leitura: quem lança produção na obra lê todos; o cliente da obra lê só os aprovados (e as fotos deles). Montar: a
 * equipe interna (god, adm, engenheiro, apoio). Gravar, aprovar e reabrir: quem planeja a obra.
 *
 * O envio ao sistema externo de diário de obra (diariodeobra.app) é da Edge Function `diario-obra` (capacidade
 * `diario_obra`), que entra lá com a conta da empresa (e-mail e senha no Vault); a tela nunca fala com a API de lá.
 */
import type { Lado } from '@/types/conserva'

/** Situação do diário (`obra_diario.situacao`). */
export type DiarioSituacao = 'rascunho' | 'aprovado'

/** Condição do tempo num período. */
export type DiarioClimaCondicao = 'bom' | 'nublado' | 'chuva' | 'impraticavel'
export const DIARIO_CLIMA_CONDICOES: readonly DiarioClimaCondicao[] = [
  'bom',
  'nublado',
  'chuva',
  'impraticavel'
]

/** Período do dia no clima. */
export type DiarioPeriodo = 'manha' | 'tarde' | 'noite'
export const DIARIO_PERIODOS: readonly DiarioPeriodo[] = ['manha', 'tarde', 'noite']

export type DiarioClima = Record<DiarioPeriodo, DiarioClimaCondicao | null>

/** Vínculo de quem trabalha no dia: mão de obra própria ou de terceiros (o relatório separa as duas). */
export type DiarioVinculo = 'propria' | 'terceiros'
export const DIARIO_VINCULOS: readonly DiarioVinculo[] = ['propria', 'terceiros']

/**
 * De onde a linha do efetivo ou do equipamento vem na composição do dia: a administração da obra (a estrutura que
 * entra em todo diário) ou uma equipe de campo (os recursos do tipo, editados no dia). Sem grupo: linha avulsa.
 */
export type DiarioGrupo = 'administracao' | 'equipe'

/** Uma linha do efetivo: a função e o número de pessoas (inteiro; null = a informar). */
export interface DiarioEfetivo {
  funcao: string
  quantidade: number | null
  /** padrão: própria */
  vinculo?: DiarioVinculo | null
  grupo?: DiarioGrupo | null
  /** a equipe de onde a linha veio */
  equipe_id?: string | null
  equipe_nome?: string | null
}

/** Um equipamento do dia. `equipamento_id`, quando vem, é um obra_equipamento da obra. */
export interface DiarioEquipamento {
  descricao: string
  apelido?: string | null
  equipamento_id?: string | null
  /** padrão 1 */
  quantidade: number
  horas?: number | null
  /** na proposta: quantos lançamentos e em quais frentes */
  lancamentos?: number
  frentes?: string[]
  grupo?: DiarioGrupo | null
  equipe_id?: string | null
  equipe_nome?: string | null
}

/** Uma faixa de km (na numeração do local; km_inicial ≤ km_final). */
export interface DiarioFaixa {
  km_inicial: number
  km_final: number
}

/**
 * Uma atividade do dia: um grupo de lançamentos da mesma frente, serviço, local, lado e unidade (unidades diferentes
 * nunca se somam). Ao salvar, basta ter serviço, frente ou observação; os ids, as faixas e as contagens que
 * `diario_montar` devolve podem seguir junto.
 */
export interface DiarioAtividade {
  frente?: string | null
  frente_id?: string | null
  servico?: string | null
  item_orcamentario_id?: string | null
  local?: string | null
  trecho_id?: string | null
  lado?: Lado | null
  lado_rotulo?: string | null
  faixas?: DiarioFaixa[]
  /** "190,4 a 190,9; 195 a 196" (ou o texto das estacas, em obra sem posição no eixo) */
  km_texto?: string | null
  /** na unidade do serviço */
  quantidade?: number | null
  unidade?: string | null
  /** apelidos dos equipamentos ou nomes das equipes, separados por vírgula */
  executor?: string | null
  lancamentos?: number
  chuva?: boolean
  obs?: string | null
  /** a equipe que executou (a do lançamento ou a do equipamento) */
  equipe_id?: string | null
  equipe_nome?: string | null
  /** a produção atendeu um item da programação da semana */
  programado?: boolean
  /** o parágrafo padrão do serviço no relatório (cadastro do serviço) */
  texto_diario?: string | null
}

/** O estado do diário no sistema externo (só o conector grava). */
export interface DiarioExterno {
  /** o relatório lá */
  id?: string | null
  numero?: unknown
  situacao?: string | null
  enviado_em?: string | null
  obra_externa?: string | null
  empresa_externa?: string | null
  /** o que o envio criou lá (o próximo envio atualiza em vez de duplicar) */
  itens?: {
    atividades: string[]
    ocorrencias: string[]
    comentarios: string[]
    fotos: Record<string, string>
  }
  /** fotos que ainda não subiram (o prazo da rodada acabou): enviar de novo completa */
  fotos_pendentes?: number
  /** fotos do diário sem o arquivo no InfraWork (não têm o que subir) */
  fotos_sem_arquivo?: number
  ultima_tentativa?: {
    em: string
    ok: boolean
    /** LOGIN_RECUSADO, SESSAO_RECUSADA, RELATORIO_EXISTENTE, SEM_CONEXAO, ERRO_EXTERNO… */
    codigo?: string
    erro?: string
    execucao_id?: string | null
  }
}

/** A linha de `obra_diario`. */
export interface ObraDiario {
  id: string
  obra_id: string
  /** AAAA-MM-DD */
  data: string
  situacao: DiarioSituacao
  clima: DiarioClima
  /** índice do pluviômetro (mm) */
  chuva_mm: number | null
  /** 'HH:MM:SS' */
  expediente_inicio: string | null
  expediente_fim: string | null
  efetivo: DiarioEfetivo[]
  equipamentos: DiarioEquipamento[]
  atividades: DiarioAtividade[]
  ocorrencias: string | null
  comentarios: string | null
  /** última aprovação (o banco grava); em rascunho com aprovado_em = reaberto depois de aprovado */
  aprovado_em: string | null
  aprovado_por: string | null
  externo: DiarioExterno | null
  /** gravado pelo banco na aprovação (o PDF do aprovado sai dele); fica com a última aprovação até a próxima */
  retrato: DiarioRetrato | null
  criado_por: string | null
  atualizado_por: string | null
  created_at: string
  updated_at: string
}

/** Um contrato no retrato do diário. */
export interface DiarioRetratoContrato {
  id: string
  numero: string
  nome: string | null
  cliente: string | null
}

/**
 * `obra_diario.retrato`: o que o PDF do diário aprovado precisa e o cliente da obra não lê, gravado pelo banco no
 * momento da aprovação (o mesmo PDF para todos os papéis, e igual depois).
 */
export interface DiarioRetrato {
  versao: 1
  obra: { id: string; codigo: string | null; nome: string; empresa: string | null }
  contratos: DiarioRetratoContrato[]
  /**
   * frentes = os contratos das frentes com atividade no dia; ativos = sem como saber, os ativos da obra (nenhum ativo:
   * todos); null = a obra não tem contrato
   */
  contratos_origem: 'frentes' | 'ativos' | null
  demandas: DiarioDemandaAtendida[]
  aprovado_em: string
  aprovado_por: string | null
  aprovado_por_nome: string | null
}

/** `vw_obra_diario`: o diário com os totais e os nomes. */
export interface ObraDiarioResumo extends ObraDiario {
  /** 1 = segunda … 7 = domingo */
  dia_semana: number
  atividades_total: number
  efetivo_total: number
  equipamentos_total: number
  fotos_total: number
  aprovado_por_nome: string | null
  externo_id: string | null
  externo_situacao: string | null
  criado_por_nome: string | null
  atualizado_por_nome: string | null
}

/** Papel da foto no diário: de produção (ou avulsa da obra) ou de correção de demanda. */
export type DiarioFotoPapel = 'producao' | 'correcao' | 'jornada'

/** `vw_obra_diario_foto`: uma foto escolhida, com o arquivo (o PDF e a tela assinam a URL pelo storage_key). */
export interface ObraDiarioFoto {
  diario_id: string
  obra_id: string
  data: string
  diario_situacao: DiarioSituacao
  foto_id: string
  legenda: string | null
  ordem: number
  storage_bucket: string | null
  storage_key: string | null
  mime: string | null
  width: number | null
  height: number | null
  captured_at: string | null
  lat: number | null
  lng: number | null
  papel: DiarioFotoPapel
  producao_id: string | null
  demanda_item_id: string | null
  servico_nome: string | null
  /** a foto foi excluída da galeria depois de escolhida (o arquivo não existe mais) */
  excluida: boolean
}

/** Uma foto candidata do dia (`diario_montar.fotos`). */
export interface DiarioFotoCandidata {
  foto_id: string
  storage_bucket: string
  storage_key: string
  mime: string | null
  width: number | null
  height: number | null
  captured_at: string | null
  /** 'HH:MM' no fuso da obra */
  hora: string | null
  lat: number | null
  lng: number | null
  papel: DiarioFotoPapel
  producao_id: string | null
  demanda_item_id: string | null
  servico: string | null
  frente: string | null
  local: string | null
  km_texto: string | null
  lado_rotulo: string | null
  executor: string | null
  /** "TRO 22712026", na foto de correção */
  demanda: string | null
  legenda_sugerida: string | null
  /** já está no diário salvo do dia (com a legenda de lá) */
  no_diario: boolean
  legenda: string | null
}

/** Um item de demanda atendido no dia (`diario_montar.demandas` e `retrato.demandas`). */
export interface DiarioDemandaAtendida {
  demanda_item_id: string
  demanda_id: string
  tipo: string
  numero: string
  item: number
  grupo: string | null
  elemento: string | null
  acao: string | null
  detalhe: string | null
  local: string | null
  km_texto: string | null
  lado: Lado | null
  lado_rotulo: string | null
  atendido_em: string
  /** 'HH:MM' no fuso da obra */
  hora?: string | null
  atendido_por_nome: string | null
  obs: string | null
  fotos_correcao: number
  lancamentos: number
}

/** De onde veio a proposta do efetivo ou do expediente. */
export interface DiarioOrigem {
  /** composicao: a administração da obra e as equipes do dia (com os recursos do tipo) */
  tipo: 'ultimo_diario' | 'equipes' | 'calendario' | 'composicao'
  /** composicao: quantas equipes foram sugeridas */
  equipes?: number
  /** ultimo_diario: o dia do diário copiado */
  data?: string
  /** calendario: as horas do dia no calendário padrão */
  horas?: number
}

/** Um item da administração da obra (`obra_diario_administracao`): entra em todo diário. */
export interface DiarioAdministracaoItem {
  categoria: 'mao_de_obra' | 'equipamento'
  descricao: string
  quantidade: number
  /** só na mão de obra */
  vinculo: DiarioVinculo | null
}

/** Um recurso do tipo de equipe, como a equipe leva ao diário. */
export interface DiarioRecursoEquipe {
  categoria: 'mao_de_obra' | 'equipamento'
  descricao: string
  quantidade: number
  vinculo: DiarioVinculo
}

/** Uma equipe da obra na montagem do dia: o que fez no dia e os recursos do tipo. */
export interface DiarioEquipeDaObra {
  equipe_id: string
  nome: string
  tipo: string | null
  frente_id: string | null
  encarregado_id: string | null
  encarregado: string | null
  contrato_id: string | null
  lancamentos: number
  demandas: number
  programacao: number
  /** lançou, atendeu demanda ou abriu a jornada no dia */
  sugerida: boolean
  /** a abertura de jornada do dia (obra com a capacidade): os recursos vêm do efetivo lançado pela equipe */
  jornada?: DiarioJornadaDaEquipe | null
  /** obra com a capacidade e a equipe não abriu a jornada no dia: os recursos são o padrão do tipo */
  sem_jornada?: boolean
  recursos: DiarioRecursoEquipe[]
}

/** A abertura de jornada da equipe no dia, como o diário a mostra. */
export interface DiarioJornadaDaEquipe {
  id: string
  aberta_em: string
  /** 'HH:MM' no fuso da obra */
  hora: string
  corrigida_em: string | null
  local_texto: string | null
}

/** Um item da programação marcado para o dia. */
export interface DiarioProgramacaoDoDia {
  item_id: string
  equipe_id: string | null
  executor: string | null
  frente: string
  local: string
  km_inicial: number | null
  km_final: number | null
  lados: string | null
  demanda: string | null
  percentual_semana: number | null
  lancamentos_semana: number
  lancamentos_no_dia: number
  obs: string | null
}

/** A proposta do dia (`diario_montar`, não grava). */
export interface DiarioProposta {
  obra: { id: string; nome: string; codigo: string | null; modalidade: string }
  data: string
  dia_semana: number
  /** o diário já salvo do dia */
  diario: { id: string; situacao: DiarioSituacao; aprovado_em: string | null; fotos: number } | null
  lancamentos: number
  clima: DiarioClima
  chuva: { lancamentos: number; frentes: string[]; locais: string[] }
  chuva_mm: number | null
  /** 'HH:MM' */
  expediente_inicio: string | null
  expediente_fim: string | null
  expediente_origem: DiarioOrigem | null
  efetivo: DiarioEfetivo[]
  efetivo_origem: DiarioOrigem | null
  equipes: Array<{ equipe_id: string; nome: string; tipo: string; lancamentos: number }>
  /** a administração da obra (a estrutura padrão do diário) */
  administracao: DiarioAdministracaoItem[]
  /** as equipes ativas da obra, com o que fizeram no dia e os recursos do tipo */
  equipes_da_obra: DiarioEquipeDaObra[]
  /** a programação da semana marcada para o dia */
  programacao: DiarioProgramacaoDoDia[]
  equipamentos: DiarioEquipamento[]
  atividades: DiarioAtividade[]
  demandas: DiarioDemandaAtendida[]
  /** candidatas (até 500, na ordem da hora) */
  fotos: DiarioFotoCandidata[]
  fotos_total: number
  avisos: string[]
}

/** O que `diario_salvar` recebe. Chave que não vem fica como está; nula limpa. `fotos` troca a lista inteira. */
export interface DiarioSalvar {
  id?: string
  /** AAAA-MM-DD ou DD/MM/AAAA (obrigatória sem id) */
  data?: string
  clima?: Partial<DiarioClima> | null
  chuva_mm?: number | null
  /** 'HH:MM' */
  expediente_inicio?: string | null
  expediente_fim?: string | null
  efetivo?: DiarioEfetivo[] | null
  equipamentos?: DiarioEquipamento[] | null
  atividades?: DiarioAtividade[] | null
  ocorrencias?: string | null
  comentarios?: string | null
  /** até 300; a ordem padrão é a da lista */
  fotos?: Array<{ foto_id: string; legenda?: string | null; ordem?: number }> | null
}

// ── Conector do sistema de diário de obra (Edge Function diario-obra) ──────────────────────────────────────────

/** `diario_obra_vinculo`: a obra ligada à obra de lá, na empresa de lá (só o servidor grava). */
export interface DiarioObraVinculo {
  obra_id: string
  integracao_id: string
  externo_empresa_id: string | null
  externo_empresa_nome: string | null
  externo_obra_id: string
  externo_obra_nome: string | null
  ativo: boolean
  vinculado_por: string | null
  created_at: string
  updated_at: string
}

/** Uma empresa que a conta conectada acessa no sistema de diário. */
export interface DiarioEmpresaExterna {
  id: string
  nome: string | null
}

/** Resposta de `diario-obra` { acao: 'status' }. */
export interface DiarioObraStatus {
  ok: true
  habilitada: boolean
  conectada: boolean
  /** o servidor da API (host), para saber se é o oficial */
  servidor: string
  conexao: {
    /** a conta de lá (a senha fica só no servidor) */
    email: string | null
    empresas: DiarioEmpresaExterna[]
    conectado_em: string
  } | null
  vinculo: Pick<
    DiarioObraVinculo,
    | 'externo_empresa_id'
    | 'externo_empresa_nome'
    | 'externo_obra_id'
    | 'externo_obra_nome'
    | 'ativo'
    | 'updated_at'
  > | null
  execucoes: Array<{
    id: string
    acao: 'diagnostico' | 'envio'
    ok: boolean | null
    erro: string | null
    obra_id: string | null
    iniciado_em: string
    terminado_em: string | null
  }>
}

/** Uma obra de lá (`obras`). */
export interface DiarioObraExterna {
  id: string | null
  nome: string | null
  situacao: string | null
  /** o modelo de relatório principal da obra lá */
  modelo?: string | null
  /** a obra do InfraWork já ligada a ela */
  vinculada_a: { id: string; codigo?: string | null; nome?: string } | null
}

/** Um relatório de lá (`relatorios`). */
export interface DiarioRelatorioExterno {
  id: string | null
  /** AAAA-MM-DD */
  data: string | null
  numero: unknown
  situacao: string | null
}

/** O tempo de um período no relatório de lá. */
export interface DiarioClimaDoApp {
  clima: 'Claro' | 'Nublado' | 'Chuvoso'
  condicao: 'Praticável' | 'Impraticável'
  ativo: boolean
}

/** Uma linha de mão de obra ou de equipamento lá; `cadastro` null = o envio cria no cadastro de lá. */
export interface DiarioLinhaDoApp {
  descricao: string
  quantidade: number
  horas: number | null
  /** só mão de obra: própria ou de terceiros */
  vinculo: DiarioVinculo | null
  cadastro: { _id: string; descricao: string } | null
  /** mão de obra nova: a categoria de lá com que o envio cria o item */
  categoria: { _id: string | null; descricao: string | null } | null
}

/** O relatório como vai ao sistema de diário (`_shared/diario-app.ts`, montarRelatorioDoApp). */
export interface DiarioRelatorioDoApp {
  /** DD/MM/AAAA */
  data: string
  horarioDeTrabalho: {
    expedienteInicio: string | null
    expedienteFim: string | null
    intervaloInicio: null
    intervaloFim: null
    horasTrabalhadas: string | null
  }
  clima: {
    indicePluviometrico: number | null
    manha: DiarioClimaDoApp
    tarde: DiarioClimaDoApp
    noite: DiarioClimaDoApp
  }
  maoDeObra: DiarioLinhaDoApp[]
  equipamentos: DiarioLinhaDoApp[]
  atividades: Array<{
    descricao: string
    observacao: string | null
    realizado: number | null
    unidade: string | null
    /** 2 = Em andamento; 3 = Concluída */
    status: 2 | 3
  }>
  ocorrencias: string[]
  comentarios: string[]
  fotos: Array<{ foto_id: string; descricao: string | null }>
}

/** Resposta de `diario-obra` { acao: 'previa' }: o relatório do dia como vai lá. */
export interface DiarioPreviaApp {
  ok: true
  /** AAAA-MM-DD */
  data: string
  /** diario = o diário salvo do dia; proposta = ainda não salvo (montado dos lançamentos) */
  origem: 'diario' | 'proposta'
  diario: {
    id: string
    situacao: DiarioSituacao
    aprovado_em: string | null
    externo: DiarioExterno | null
  } | null
  vinculada: boolean
  /** o lado de lá (null = obra não ligada ou não deu para ler) */
  externo: {
    empresa: { id: string; nome: string | null }
    obra: { id: string; nome: string | null }
    modelo: { id: string; descricao: string | null } | null
    /** os relatórios que já existem lá no dia (deste_diario = o que este diário criou) */
    relatorios_do_dia: Array<DiarioRelatorioExterno & { deste_diario: boolean }>
  } | null
  relatorio: DiarioRelatorioDoApp
  fotos: Array<{
    foto_id: string
    descricao: string | null
    storage_bucket: string | null
    storage_key: string | null
  }>
  /** as fotos do dia que não estão no diário salvo: não vão (a tela oferece incluir no diário) */
  fotos_fora: Array<{
    foto_id: string
    legenda_sugerida: string | null
    storage_bucket: string | null
    storage_key: string | null
    hora: string | null
  }>
  /** seções com conteúdo que o modelo de relatório de lá não tem */
  fora_do_modelo: string[]
  avisos: string[]
}

/** Códigos de erro do conector (campo `codigo` da resposta). */
export type DiarioObraCodigoErro =
  | 'LOGIN_RECUSADO'
  | 'SESSAO_RECUSADA'
  | 'RELATORIO_EXISTENTE'
  | 'SEM_MODELO'
  | 'NAO_ENCONTRADO'
  | 'LIMITE'
  | 'SEM_CONEXAO'
  | 'ERRO_EXTERNO'
  | 'FOTO'
  | 'DIARIO'
