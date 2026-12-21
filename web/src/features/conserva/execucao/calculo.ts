/**
 * O tempo de execução das tarefas da conserva: o que `execucoes_do_periodo` devolve, os resumos por equipe e serviço
 * e o formulário com que o escritório acerta os horários de uma tarefa. Regras puras, sem banco nem tela.
 */

export interface PausaExecucao {
  de: string
  ate: string | null
  /** 'fim_expediente' = a pausa automática do fim do expediente */
  motivo?: string | null
}

export type OrigemExecucao = 'demanda' | 'programacao' | 'avulsa'
export type SituacaoExecucao = 'andamento' | 'pausada' | 'finalizada'

export interface ExecucaoDoPeriodo {
  id: string
  equipe_id: string
  equipe_nome: string | null
  tipo_id: string | null
  tipo_nome: string | null
  encarregado_nome: string | null
  equipamento_nome: string | null
  origem: OrigemExecucao
  /** "TRO 2271 · item 1", "Trecho programado", "Sem tarefa" */
  tarefa: string
  item_orcamentario_id: string | null
  servico_nome: string | null
  servico_unidade: string | null
  local_texto: string | null
  /** o dia (no fuso da obra) em que a tarefa começou */
  data: string
  iniciada_em: string
  finalizada_em: string | null
  pausas: PausaExecucao[]
  tempo_efetivo_s: number
  tempo_parado_s: number
  n_pausas: number
  /** a tarefa em andamento: os tempos corridos até a hora da consulta */
  corrido: { efetivo_s: number; parado_s: number } | null
  /** a produção lançada na tarefa (na unidade do serviço) */
  quantidade: number | null
  lancamentos: number
  iniciada_por_nome: string | null
  ajustada_em: string | null
  ajustada_por_nome: string | null
}

export interface ExecucoesDoPeriodo {
  agora: string
  fim_expediente: string
  pode_ajustar: boolean
  execucoes: ExecucaoDoPeriodo[]
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const numero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

function lerPausas(v: unknown): PausaExecucao[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((p) => {
    const de = texto((p as Record<string, unknown>)?.de)
    if (!de) return []
    return [
      {
        de,
        ate: texto((p as Record<string, unknown>).ate),
        motivo: texto((p as Record<string, unknown>).motivo)
      }
    ]
  })
}

/** Lê a resposta de `execucoes_do_periodo` (o que não vier no formato esperado fica de fora). */
export function lerExecucoes(bruto: unknown): ExecucoesDoPeriodo {
  const r = (bruto ?? {}) as Record<string, unknown>
  const lista = Array.isArray(r.execucoes) ? (r.execucoes as Record<string, unknown>[]) : []
  return {
    agora: texto(r.agora) ?? new Date().toISOString(),
    fim_expediente: texto(r.fim_expediente) ?? '18:00',
    pode_ajustar: r.pode_ajustar === true,
    execucoes: lista.flatMap((e) => {
      const id = texto(e.id)
      const equipe = texto(e.equipe_id)
      const inicio = texto(e.iniciada_em)
      if (!id || !equipe || !inicio) return []
      const corrido = e.corrido as Record<string, unknown> | null | undefined
      const origem = texto(e.origem)
      return [
        {
          id,
          equipe_id: equipe,
          equipe_nome: texto(e.equipe_nome),
          tipo_id: texto(e.tipo_id),
          tipo_nome: texto(e.tipo_nome),
          encarregado_nome: texto(e.encarregado_nome),
          equipamento_nome: texto(e.equipamento_nome),
          origem: origem === 'demanda' || origem === 'programacao' ? origem : 'avulsa',
          tarefa: texto(e.tarefa) ?? 'Sem tarefa',
          item_orcamentario_id: texto(e.item_orcamentario_id),
          servico_nome: texto(e.servico_nome),
          servico_unidade: texto(e.servico_unidade),
          local_texto: texto(e.local_texto),
          data: texto(e.data) ?? inicio.slice(0, 10),
          iniciada_em: inicio,
          finalizada_em: texto(e.finalizada_em),
          pausas: lerPausas(e.pausas),
          tempo_efetivo_s: numero(e.tempo_efetivo_s),
          tempo_parado_s: numero(e.tempo_parado_s),
          n_pausas: numero(e.n_pausas),
          corrido: corrido
            ? { efetivo_s: numero(corrido.efetivo_s), parado_s: numero(corrido.parado_s) }
            : null,
          quantidade: e.quantidade == null ? null : numero(e.quantidade),
          lancamentos: numero(e.lancamentos),
          iniciada_por_nome: texto(e.iniciada_por_nome),
          ajustada_em: texto(e.ajustada_em),
          ajustada_por_nome: texto(e.ajustada_por_nome)
        }
      ]
    })
  }
}

// ─── a situação e os tempos ──────────────────────────────────────────

export function situacao(e: Pick<ExecucaoDoPeriodo, 'finalizada_em' | 'pausas'>): SituacaoExecucao {
  if (e.finalizada_em) return 'finalizada'
  const ultima = e.pausas[e.pausas.length - 1]
  return ultima && !ultima.ate ? 'pausada' : 'andamento'
}

export const ROTULO_SITUACAO: Record<SituacaoExecucao, string> = {
  andamento: 'Em andamento',
  pausada: 'Pausada',
  finalizada: 'Finalizada'
}

/** O tempo efetivo da tarefa: o gravado ao finalizar, ou o corrido até a consulta enquanto está aberta. */
export const efetivoS = (
  e: Pick<ExecucaoDoPeriodo, 'finalizada_em' | 'tempo_efetivo_s' | 'corrido'>
): number => (e.finalizada_em ? e.tempo_efetivo_s : (e.corrido?.efetivo_s ?? e.tempo_efetivo_s))

export const paradoS = (
  e: Pick<ExecucaoDoPeriodo, 'finalizada_em' | 'tempo_parado_s' | 'corrido'>
): number => (e.finalizada_em ? e.tempo_parado_s : (e.corrido?.parado_s ?? e.tempo_parado_s))

/** "2 h 15 min", "45 min", "0 min". */
export function duracao(segundos: number): string {
  const min = Math.max(0, Math.round(segundos / 60))
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')} min`
}

/** A produção por hora efetiva (na unidade do serviço). Sem produção, ou com menos de 1 min, não há o que dizer. */
export function produtividade(quantidade: number | null, segundos: number): number | null {
  if (quantidade == null || quantidade <= 0 || segundos < 60) return null
  return quantidade / (segundos / 3600)
}

/** A produtividade por hora, com as casas que o tamanho do número pede ("12,4", "0,61", "0,093"). */
export function produtividadeTexto(valor: number, unidade: string | null | undefined): string {
  const casas = valor >= 10 ? 1 : valor >= 1 ? 2 : valor >= 0.1 ? 2 : 3
  const numero = valor.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: casas
  })
  return `${numero} ${unidade ? `${unidade}/h` : 'por hora'}`
}

// ─── filtros ─────────────────────────────────────────────────────────

export interface FiltroExecucoes {
  tipo: string | null
  equipe: string | null
  servico: string | null
  situacao: SituacaoExecucao | null
}

export const FILTRO_VAZIO: FiltroExecucoes = {
  tipo: null,
  equipe: null,
  servico: null,
  situacao: null
}
export const SEM_SERVICO = 'sem-servico'
export const SEM_TIPO = 'sem-tipo'

export const OPCOES_SITUACAO: { valor: SituacaoExecucao; rotulo: string }[] = [
  { valor: 'andamento', rotulo: 'Em andamento' },
  { valor: 'pausada', rotulo: 'Pausada' },
  { valor: 'finalizada', rotulo: 'Finalizada' }
]

interface Opcao {
  valor: string
  rotulo: string
}

const unicas = (pares: [string, string][]): Opcao[] =>
  [...new Map(pares).entries()]
    .map(([valor, rotulo]) => ({ valor, rotulo }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR', { numeric: true }))

export function opcoesDosFiltros(lista: readonly ExecucaoDoPeriodo[]): {
  tipos: Opcao[]
  equipes: Opcao[]
  servicos: Opcao[]
} {
  return {
    tipos: unicas(lista.map((e) => [e.tipo_id ?? SEM_TIPO, e.tipo_nome ?? 'Sem tipo'])),
    equipes: unicas(lista.map((e) => [e.equipe_id, e.equipe_nome ?? 'Equipe'])),
    servicos: unicas(
      lista.map((e) => [
        e.item_orcamentario_id ?? SEM_SERVICO,
        e.servico_nome ?? 'Sem serviço definido'
      ])
    )
  }
}

export function filtrar(
  lista: readonly ExecucaoDoPeriodo[],
  f: FiltroExecucoes
): ExecucaoDoPeriodo[] {
  return lista.filter(
    (e) =>
      (!f.tipo || (e.tipo_id ?? SEM_TIPO) === f.tipo) &&
      (!f.equipe || e.equipe_id === f.equipe) &&
      (!f.servico || (e.item_orcamentario_id ?? SEM_SERVICO) === f.servico) &&
      (!f.situacao || situacao(e) === f.situacao)
  )
}

// ─── resumos ─────────────────────────────────────────────────────────

export interface ResumoDoPeriodo {
  tarefas: number
  emAndamento: number
  pausadas: number
  efetivoS: number
  paradoS: number
  pausas: number
  ajustadas: number
}

export function resumoDoPeriodo(lista: readonly ExecucaoDoPeriodo[]): ResumoDoPeriodo {
  const r: ResumoDoPeriodo = {
    tarefas: lista.length,
    emAndamento: 0,
    pausadas: 0,
    efetivoS: 0,
    paradoS: 0,
    pausas: 0,
    ajustadas: 0
  }
  for (const e of lista) {
    const s = situacao(e)
    if (s === 'andamento') r.emAndamento++
    if (s === 'pausada') r.pausadas++
    r.efetivoS += efetivoS(e)
    r.paradoS += paradoS(e)
    r.pausas += e.n_pausas
    if (e.ajustada_em) r.ajustadas++
  }
  return r
}

/** Uma linha do resumo: a equipe num serviço (a produção de serviços diferentes não se soma). */
export interface LinhaPorEquipe {
  chave: string
  tipo: string
  equipe: string
  servico: string
  unidade: string | null
  tarefas: number
  efetivoS: number
  paradoS: number
  pausas: number
  /** null = nenhuma produção ligada às tarefas */
  quantidade: number | null
  produtividade: number | null
}

export function porEquipeEServico(lista: readonly ExecucaoDoPeriodo[]): LinhaPorEquipe[] {
  const m = new Map<string, LinhaPorEquipe>()
  for (const e of lista) {
    const chave = `${e.equipe_id}|${e.item_orcamentario_id ?? SEM_SERVICO}`
    const l =
      m.get(chave) ??
      ({
        chave,
        tipo: e.tipo_nome ?? 'Sem tipo',
        equipe: e.equipe_nome ?? 'Equipe',
        servico: e.servico_nome ?? 'Sem serviço definido',
        unidade: e.servico_unidade,
        tarefas: 0,
        efetivoS: 0,
        paradoS: 0,
        pausas: 0,
        quantidade: null,
        produtividade: null
      } satisfies LinhaPorEquipe)
    l.tarefas++
    l.efetivoS += efetivoS(e)
    l.paradoS += paradoS(e)
    l.pausas += e.n_pausas
    if (e.quantidade != null) l.quantidade = (l.quantidade ?? 0) + e.quantidade
    m.set(chave, l)
  }
  const cmp = (a: string, b: string): number => a.localeCompare(b, 'pt-BR', { numeric: true })
  return [...m.values()]
    .map((l) => ({ ...l, produtividade: produtividade(l.quantidade, l.efetivoS) }))
    .sort((a, b) => cmp(a.tipo, b.tipo) || cmp(a.equipe, b.equipe) || cmp(a.servico, b.servico))
}

// ─── o ajuste pelo escritório ────────────────────────────────────────

export interface PausaForm {
  chave: string
  de: string
  ate: string
}

/** Os horários no formato do campo de data e hora ("2026-12-18T07:30"), na hora local de quem edita. */
export interface FormAjuste {
  inicio: string
  fim: string
  pausas: PausaForm[]
}

const dois = (n: number): string => String(n).padStart(2, '0')

/** Um instante → o texto do campo de data e hora, na hora local. */
export function paraCampo(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}`
}

/** O texto do campo de data e hora → o instante (null = vazio ou inválido). */
export function doCampo(valor: string): string | null {
  if (!valor.trim()) return null
  const d = new Date(valor)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

let seq = 0
export const novaPausa = (de = '', ate = ''): PausaForm => ({ chave: `p${++seq}`, de, ate })

export function formDoAjuste(
  e: Pick<ExecucaoDoPeriodo, 'iniciada_em' | 'finalizada_em' | 'pausas'>
): FormAjuste {
  return {
    inicio: paraCampo(e.iniciada_em),
    fim: paraCampo(e.finalizada_em),
    pausas: e.pausas.map((p) => novaPausa(paraCampo(p.de), paraCampo(p.ate)))
  }
}

export function ajusteMudou(a: FormAjuste, b: FormAjuste): boolean {
  const pausas = (f: FormAjuste): string => f.pausas.map((p) => `${p.de}>${p.ate}`).join('|')
  return a.inicio !== b.inicio || a.fim !== b.fim || pausas(a) !== pausas(b)
}

/** Confere os horários; devolve o erro de cada campo (`inicio`, `fim`, `pausa:<chave>`). */
export function validarAjuste(f: FormAjuste, agora: Date = new Date()): Record<string, string> {
  const erros: Record<string, string> = {}
  const inicio = doCampo(f.inicio)
  const fim = doCampo(f.fim)
  const t = (iso: string): number => new Date(iso).getTime()
  if (!inicio) erros.inicio = 'Informe a data e a hora do início'
  else if (t(inicio) > agora.getTime()) erros.inicio = 'O início não pode ser no futuro'
  if (f.fim.trim() && !fim) erros.fim = 'Data e hora inválidas'
  else if (fim && t(fim) > agora.getTime()) erros.fim = 'O fim não pode ser no futuro'
  else if (fim && inicio && t(fim) < t(inicio)) erros.fim = 'O fim não pode ser antes do início'
  let anterior: number | null = null
  for (const p of f.pausas) {
    const de = doCampo(p.de)
    const ate = doCampo(p.ate)
    const k = `pausa:${p.chave}`
    if (!de) erros[k] = 'Informe quando a pausa começou'
    else if (p.ate.trim() && !ate) erros[k] = 'Data e hora inválidas'
    else if (!ate && fim) erros[k] = 'Na tarefa finalizada, a pausa precisa da hora em que terminou'
    else if (ate && t(ate) < t(de)) erros[k] = 'A pausa não pode terminar antes de começar'
    else if (inicio && t(de) < t(inicio))
      erros[k] = 'A pausa não pode começar antes do início da tarefa'
    else if (fim && ate && t(ate) > t(fim)) erros[k] = 'A pausa não pode passar do fim da tarefa'
    else if (anterior != null && t(de) < anterior) erros[k] = 'As pausas não podem se sobrepor'
    if (de) anterior = Math.max(anterior ?? 0, t(ate ?? de))
  }
  return erros
}

/** O que `execucao_ajustar` recebe. */
export function paraEnvio(f: FormAjuste): {
  iniciada_em: string
  finalizada_em: string | null
  pausas: { de: string; ate: string | null }[]
} {
  return {
    iniciada_em: doCampo(f.inicio)!,
    finalizada_em: doCampo(f.fim),
    pausas: f.pausas
      .map((p) => ({ de: doCampo(p.de)!, ate: doCampo(p.ate) }))
      .sort((a, b) => a.de.localeCompare(b.de))
  }
}

/** "07:30" na hora local; com `comDia`, "18/12 07:30". */
export function horaLocal(iso: string | null | undefined, comDia = false): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const hora = `${dois(d.getHours())}:${dois(d.getMinutes())}`
  return comDia ? `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${hora}` : hora
}

/** "18/12/2026" a partir de "2026-12-18". */
export const diaBR = (iso: string): string => {
  const [a, m, d] = iso.split('-')
  return a && m && d ? `${d}/${m}/${a}` : iso
}
