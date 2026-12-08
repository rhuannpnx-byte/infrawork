/**
 * Tipos da análise de um serviço (painel do serviço no web e no app).
 *
 * Os arquivos desta pasta existem em dois lugares, iguais byte a byte: no web
 * (src/features/acompanhamento/lib/analise-servico) e no app de campo (src/features/painel/analise). Por isso não
 * importam nada de fora da pasta e seguem o formato do app. O teste de cada projeto falha se as cópias divergirem.
 */

/** Dia no formato AAAA-MM-DD, sem fuso. */
export type Dia = string

/** Um dia da série: quantidade (na unidade do serviço) e equipes. */
export type Ponto = [dia: Dia, quantidade: number, equipes: number]

/** Um serviço como a função acompanhamento_series devolve. */
export interface SerieServico {
  codigo: string | null
  descricao: string | null
  unidade: string | null
  /** quantidade do serviço na linha de base (nulo fora dela) */
  total: number | null
  /** produção diária da composição, de UMA equipe */
  meta: number | null
  inicio: Dia | null
  fim: Dia | null
  /** a linha de base só tinha o perfil semanal (o diário foi repartido de segunda a sexta) */
  plano_semanal?: boolean
  /** previsto por dia, com as equipes do plano naquele dia (só dias com quantidade) */
  plano: Ponto[]
  /** realizado por dia, com as equipes que produziram (sem equipe conta uma) */
  real: Ponto[]
}

/** O retorno da função acompanhamento_series. */
export interface SeriesObra {
  v: number
  hoje: Dia
  referencia: { id: string; nome: string; vigente: boolean } | null
  /** dias úteis do calendário padrão da obra: um caractere por dia a partir de `de` ('1' útil, '0' não) */
  calendario: { de: Dia; bits: string } | null
  servicos: Record<string, SerieServico>
}

export interface Periodo {
  de: Dia
  ate: Dia
}

/** Produção de UM serviço por dia, equipe e encarregado (web: produção do período; app: producao.dias). */
export interface LinhaDetalhe {
  d: Dia
  e: string | null
  n: string | null
  q: number
}

/** Média dos últimos 15 dias elegíveis. */
export interface Media {
  /** nulo quando não há nenhum dia elegível */
  valor: number | null
  dias: number
  soma: number
  de: Dia | null
  ate: Dia | null
}

export type SituacaoPrazo =
  'sem_plano' | 'nao_iniciado' | 'concluido' | 'projetado' | 'parado' | 'alem_do_horizonte'

export interface Projecao {
  situacao: SituacaoPrazo
  /** dia a partir do qual se projeta */
  ref: Dia
  /** o serviço já teve produção até `ref` */
  iniciado: boolean
  saldo: number | null
  ritmo: number | null
  fimPlano: Dia | null
  fimProjetado: Dia | null
  /** fim projetado − fim do plano, em dias corridos; positivo é atraso */
  atrasoDias: number | null
  media: Media
}

export interface Atraso extends Projecao {
  /** a mesma conta feita 15 dias elegíveis atrás */
  anterior: Projecao | null
  /** atraso de hoje − atraso de 15 dias elegíveis atrás; positivo é piora */
  variacaoDias: number | null
}

export interface Par {
  real: number
  previsto: number | null
}

export interface Pares {
  total: number | null
  acumulado: Par
  periodo: Par
  produtividade: {
    /** realizado ÷ equipes-dia */
    real: number | null
    meta: number | null
    equipesDia: number
    dias: number
  }
}

export type Degrau =
  | 'plano'
  | 'dia_parado'
  | 'ja_concluido'
  | 'dia_a_mais'
  | 'equipe'
  | 'plano_x_meta'
  | 'meta_das_equipes'
  | 'rendimento'
  | 'real'

export interface PassoPonte {
  id: Degrau
  rotulo: string
  /** nível (plano, meta das equipes, real) ou variação com sinal (os demais) */
  valor: number
  tipo: 'nivel' | 'passo' | 'neutro'
  mostrar: boolean
}

export interface Ponte {
  passos: PassoPonte[]
  valores: Record<Degrau, number>
  semMeta: boolean
  /** real − (plano + passos): zero, a menos de arredondamento */
  residuo: number
}

export interface DiaRitmo {
  d: Dia
  plano: number
  equipesPlano: number
  real: number
  equipes: number
  /** meta × equipes que trabalharam (nulo em dia parado ou sem meta) */
  alvo: number | null
  /** média de 15 dias naquele dia */
  media: number | null
}

export interface SemanaRitmo {
  /** segunda-feira da semana */
  d: Dia
  dias: number
  plano: number
  real: number
  alvo: number | null
  media: number | null
}

export interface PontoCurva {
  d: Dia
  acumulado: number
}

export interface Curva {
  plano: PontoCurva[]
  real: PontoCurva[]
  projecao: PontoCurva[]
}

export interface AnaliseServico {
  id: string
  serie: SerieServico
  hoje: Dia
  /** o período pedido, cortado em hoje; hoje só entra depois do lançamento */
  periodo: Periodo
  atraso: Atraso
  pares: Pares
  ponte: Ponte
  ritmo: DiaRitmo[]
}

export interface Perda {
  plano: number
  diaParado: number
  equipe: number
  rendimento: number
  principal: 'dia_parado' | 'equipe' | 'rendimento' | null
}

export interface SinalServico {
  id: string
  codigo: string | null
  descricao: string | null
  unidade: string | null
  atraso: Atraso
  pares: Pares
  perda: Perda
}

export interface RendimentoDono {
  /** equipe ou encarregado; nulo = sem equipe (ou sem encarregado) */
  id: string | null
  produzido: number
  meta: number
  rendimento: number
  dias: number
  /** produzido ÷ dias */
  media: number
  /** média por dia dos últimos 15 dias trabalhados e dos 15 anteriores */
  mediaRecente: number | null
  mediaAnterior: number | null
  ultimo: Dia
}

export interface RendimentoPorDono {
  donos: RendimentoDono[]
  total: number
  /** o rendimento da ponte no mesmo período */
  esperado: number
  /** a soma por dono bate com a ponte (as duas leituras vêm de consultas diferentes) */
  fecha: boolean
  diferenca: number
}
