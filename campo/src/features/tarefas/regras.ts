/**
 * Regras da tarefa do app na obra montada pelo organograma: cada item de demanda (e cada trecho programado) se
 * resolve em três passos — produção, fotos, concluir. Aqui fica o que não depende de tela.
 */

export interface FeitoNaTarefa {
  /** lançamentos de produção ligados à tarefa (os do servidor e os do aparelho) */
  producoes: number
  /** fotos da tarefa (as do servidor e as do aparelho) */
  fotos: number
  /** a produção desta obra é lançada pelo app? (na obra lançada em outro sistema a tarefa não pede a produção) */
  lancaProducao: boolean
}

/**
 * O que falta para concluir a tarefa: pelo menos uma produção lançada e uma foto. Devolve o texto que acompanha o
 * botão desabilitado, ou null quando já pode concluir.
 */
export function oQueFaltaParaConcluir(f: FeitoNaTarefa): string | null {
  const faltaProducao = f.lancaProducao && f.producoes === 0
  const faltaFoto = f.fotos === 0
  if (faltaProducao && faltaFoto) return 'Falta lançar a produção e tirar a foto'
  if (faltaProducao) return 'Falta lançar a produção'
  if (faltaFoto) return 'Falta tirar a foto'
  return null
}

/** Como o que foi gravado está em relação ao servidor, para a tela "Concluído". */
export type EnvioDaTarefa = 'enviado' | 'enviando' | 'guardado'

export function envioDaTarefa(aguardando: number, online: boolean): EnvioDaTarefa {
  if (aguardando === 0) return 'enviado'
  return online ? 'enviando' : 'guardado'
}

export const TEXTO_DO_ENVIO: Record<EnvioDaTarefa, string> = {
  enviado: 'Enviado.',
  enviando: 'Enviando agora.',
  guardado: 'Guardado no aparelho. Vai sozinho quando tiver internet.',
}

// ─── os passos ────────────────────────────────────────────────────────────────

/** O passo em que a tarefa está: o próximo a fazer fica em destaque na tela. */
export type PassoDaTarefa = 'producao' | 'fotos' | 'concluir'

export function passoAtual(f: FeitoNaTarefa): PassoDaTarefa {
  if (f.lancaProducao && f.producoes === 0) return 'producao'
  if (f.fotos === 0) return 'fotos'
  return 'concluir'
}

// ─── a produção da tarefa ─────────────────────────────────────────────────────

type Lado = 'LD' | 'CC' | 'LE'

/** O lançamento como o servidor devolve na tarefa. */
export interface ProducaoDoServidor {
  id: string
  app_uuid: string | null
  data: string
  quantidade: number | null
  unidade: string | null
  lado?: Lado | null
  /** o trator (lançado de outro aparelho, a linha mostra o nome que o servidor manda) */
  equipamento?: string | null
}

/** O lançamento como está na fila do aparelho (o que a linha mostra). */
export interface ProducaoDoAparelho {
  id: string
  dt: string
  quantidade: number
  unidade: string | null
  lado?: Lado | null
  equipamentoApelido?: string | null
  capturedAt: string
  syncStatus: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'
  failureReason?: string | null
  excluir?: boolean
}

export type EnvioDaLinha = 'enviado' | 'aguardando' | 'recusado'

/** Uma linha do passo "Produção": um lançamento ligado à tarefa. */
export interface LinhaDeProducao {
  /** o id do lançamento no aparelho (app_uuid); o que só existe no servidor usa o id de lá */
  id: string
  lado: Lado | null
  dia: string
  quantidade: number | null
  unidade: string | null
  equipamento: string | null
  envio: EnvioDaLinha
  /** por que o servidor recusou */
  motivo: string | null
  /** ainda dá para abrir e corrigir (ou excluir) no aparelho: só o que não foi enviado */
  editavel: boolean
}

/**
 * Os lançamentos da tarefa, do mais antigo para o mais novo: os que o servidor já tem e os que estão na fila do
 * aparelho (cada um uma vez; o do aparelho que o servidor já devolveu conta como enviado).
 */
export function linhasDaProducao(
  doServidor: ProducaoDoServidor[],
  doAparelho: ProducaoDoAparelho[],
): LinhaDeProducao[] {
  const noAparelho = new Map(doAparelho.filter((p) => !p.excluir).map((p) => [p.id, p]))
  const linhas: (LinhaDeProducao & { ordem: string })[] = []
  for (const s of doServidor) {
    const a = s.app_uuid ? noAparelho.get(s.app_uuid) : undefined
    if (a) noAparelho.delete(a.id)
    linhas.push({
      id: s.app_uuid ?? s.id,
      lado: s.lado ?? a?.lado ?? null,
      dia: s.data,
      quantidade: s.quantidade,
      unidade: s.unidade,
      equipamento: a?.equipamentoApelido ?? s.equipamento ?? null,
      envio: 'enviado',
      motivo: null,
      editavel: false,
      ordem: `0|${s.data}|${a?.capturedAt ?? ''}|${s.id}`,
    })
  }
  for (const a of noAparelho.values()) {
    const recusado = a.syncStatus === 'REJEITADA'
    const enviado = a.syncStatus === 'SYNCED'
    linhas.push({
      id: a.id,
      lado: a.lado ?? null,
      dia: a.dt,
      quantidade: a.quantidade,
      unidade: a.unidade,
      equipamento: a.equipamentoApelido ?? null,
      envio: enviado ? 'enviado' : recusado ? 'recusado' : 'aguardando',
      motivo: recusado ? (a.failureReason ?? 'Recusado pelo servidor') : null,
      editavel: !enviado && a.syncStatus !== 'SYNCING',
      ordem: `1|${a.capturedAt}|${a.id}`,
    })
  }
  return linhas.sort((x, y) => x.ordem.localeCompare(y.ordem)).map(({ ordem: _ordem, ...l }) => l)
}

/**
 * Os lados da tarefa que ainda não têm lançamento (a tarefa que pede o serviço nos dois lados da pista é uma só). O
 * lançamento recusado não conta como feito. Sem lados na tarefa, nada falta.
 */
export function ladosQueFaltam<L extends Lado>(
  ladosDaTarefa: readonly L[] | null | undefined,
  linhas: Pick<LinhaDeProducao, 'lado' | 'envio'>[],
): L[] {
  if (!ladosDaTarefa || ladosDaTarefa.length < 2) return []
  const feitos = new Set(linhas.filter((l) => l.envio !== 'recusado').map((l) => l.lado))
  return ladosDaTarefa.filter((l) => !feitos.has(l))
}

/** A soma das quantidades lançadas (o recusado fica de fora); null quando nenhuma linha tem quantidade. */
export function totalLancado(linhas: Pick<LinhaDeProducao, 'quantidade' | 'envio'>[]): number | null {
  const validas = linhas.filter((l) => l.envio !== 'recusado' && l.quantidade != null)
  return validas.length ? validas.reduce((s, l) => s + (l.quantidade ?? 0), 0) : null
}

/** Quantas linhas cabem no passo sem a tela rolar; acima disso, o passo mostra o resumo e a última. */
export const LINHAS_NO_PASSO = 3

// ─── o trecho programado ──────────────────────────────────────────────────────

/** O que o servidor diz do trecho programado, para o avanço. */
export interface TrechoMedido {
  /** na unidade do serviço; null = o escritório não informou */
  quantidade_prevista?: number | null
  /** o que o servidor já conta como lançado no trecho */
  quantidade_executada?: number | null
  servico?: { unidade: string | null } | null
  /** os lançamentos ligados ao trecho que o servidor já tem */
  producoes?: { id: string; app_uuid: string | null }[]
}

export interface AvancoDoTrecho {
  /** null = o trecho não tem quantidade prevista (contagem, volume, serviço sem cadastro) */
  previsto: number | null
  executado: number
  unidade: string | null
  /** 0 a 100; null sem a prevista */
  percentual: number | null
}

/**
 * O avanço do trecho pela quantidade: o que o servidor já conta mais o que este aparelho lançou e o servidor ainda não
 * devolveu (o que está na fila, ou subiu depois da última leitura da programação). O recusado não conta. Assim a barra
 * anda na hora em que a equipe salva, com ou sem internet.
 */
export function avancoDoTrecho(
  trecho: TrechoMedido,
  linhas: readonly Pick<LinhaDeProducao, 'id' | 'quantidade' | 'envio'>[],
): AvancoDoTrecho {
  const noServidor = new Set((trecho.producoes ?? []).map((p) => p.app_uuid ?? p.id))
  const doAparelho = linhas
    .filter((l) => !noServidor.has(l.id) && l.envio !== 'recusado')
    .reduce((s, l) => s + (l.quantidade ?? 0), 0)
  const executado = Math.round(((trecho.quantidade_executada ?? 0) + doAparelho) * 10_000) / 10_000
  const previsto =
    trecho.quantidade_prevista != null && trecho.quantidade_prevista > 0
      ? trecho.quantidade_prevista
      : null
  return {
    previsto,
    executado,
    unidade: trecho.servico?.unidade ?? null,
    percentual: previsto != null ? Math.max(0, Math.min(100, (executado / previsto) * 100)) : null,
  }
}

/** O "concluir" de um trecho gravado no aparelho, para saber o que sai da lista. */
export interface TrechoConcluidoNoAparelho {
  itemId: string
  syncStatus: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'
}

/**
 * Os trechos que ainda estão por fazer: os que o servidor não deu como concluídos e que a equipe não concluiu neste
 * aparelho (a conclusão que o servidor recusou não conta: o trecho volta para a lista).
 */
export function trechosPorFazer<T extends { id: string; concluido?: boolean }>(
  itens: readonly T[],
  concluidos: readonly TrechoConcluidoNoAparelho[],
): T[] {
  const feitos = new Set(
    concluidos.filter((c) => c.syncStatus !== 'REJEITADA').map((c) => c.itemId),
  )
  return itens.filter((i) => !i.concluido && !feitos.has(i.id))
}

// ─── o que já saiu da lista ───────────────────────────────────────────────────

/** Um "concluir" gravado no aparelho. */
export interface ConclusaoNoAparelho {
  itemId: string
  situacao: string
  capturedAt: string
  syncStatus: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'
}

/**
 * O contador que fica no lugar das tarefas concluídas (elas saem da lista): quantas foram enviadas hoje e quantas
 * ainda esperam a internet. Conta tarefas, não envios (a mesma tarefa tem vários registros).
 */
export function resumoDosConcluidos(
  registros: ConclusaoNoAparelho[],
  inicioDeHoje: string,
): { enviadosHoje: number; aguardando: number } {
  const enviados = new Set<string>()
  const aguardando = new Set<string>()
  for (const r of registros) {
    if (r.situacao !== 'atendido' || r.syncStatus === 'REJEITADA') continue
    if (r.syncStatus === 'SYNCED') {
      if (r.capturedAt >= inicioDeHoje) enviados.add(r.itemId)
    } else aguardando.add(r.itemId)
  }
  for (const id of aguardando) enviados.delete(id)
  return { enviadosHoje: enviados.size, aguardando: aguardando.size }
}

/** "Enviados hoje: 5 · 1 aguardando envio" (null quando não há o que dizer). */
export function textoDosConcluidos(r: { enviadosHoje: number; aguardando: number }): string | null {
  const partes = [
    r.enviadosHoje > 0 ? `Enviados hoje: ${r.enviadosHoje}` : null,
    r.aguardando > 0 ? `${r.aguardando} aguardando envio` : null,
  ].filter((x): x is string => !!x)
  return partes.length ? partes.join(' · ') : null
}

// ─── limpeza do aparelho ──────────────────────────────────────────────────────

export interface EnviadoNoAparelho {
  id: string
  capturedAt: string
  syncStatus: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'
  lastSyncAttempt?: number | null
}

/**
 * O que já pode sair do aparelho: foi enviado, é de antes de hoje (o de hoje ainda conta no "Enviados hoje") e a lista
 * guardada foi pedida depois do envio (ela já mostra o que o servidor gravou). O que ainda espera a internet, ou foi
 * recusado, nunca sai.
 */
export function enviadosQuePodemSair<T extends EnviadoNoAparelho>(
  linhas: T[],
  inicioDeHoje: string,
  listaPedidaEm: number,
): T[] {
  return linhas.filter(
    (l) =>
      l.syncStatus === 'SYNCED' &&
      l.capturedAt < inicioDeHoje &&
      l.lastSyncAttempt != null &&
      l.lastSyncAttempt < listaPedidaEm,
  )
}

/** O começo do dia de hoje no fuso do aparelho, como texto ISO (para comparar com `capturedAt`). */
export function inicioDoDia(agora: Date = new Date()): string {
  return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).toISOString()
}

// ─── produção sem tarefa ──────────────────────────────────────────────────────

/** O que diz onde e o que um lançamento mediu (para achar o repetido). */
export interface LancamentoComparavel {
  id: string
  dt: string
  servicoId: string
  equipeId: string | null
  equipamentoId?: string | null
  localId: string | null
  lado?: Lado | null
  posicaoInicioM: number | null
  posicaoFimM: number | null
  capturedAt: string
  syncStatus?: string
  excluir?: boolean
}

const mesmoMetro = (a: number | null, b: number | null): boolean =>
  a == null || b == null ? a == null && b == null : Math.round(a) === Math.round(b)

/**
 * O lançamento que repete este: o mesmo dia, serviço, equipe, equipamento, local, lado e trecho (ao metro). A
 * quantidade não entra: lançar de novo o mesmo lugar no mesmo dia é o engano que acontece. O recusado e o excluído não
 * contam, nem o próprio lançamento reaberto para corrigir. Devolve o mais recente.
 */
export function lancamentoRepetido<T extends LancamentoComparavel>(
  novo: LancamentoComparavel,
  existentes: readonly T[],
): T | null {
  const iguais = existentes.filter(
    (e) =>
      e.id !== novo.id &&
      !e.excluir &&
      e.syncStatus !== 'REJEITADA' &&
      e.dt === novo.dt &&
      e.servicoId === novo.servicoId &&
      (e.equipeId ?? null) === (novo.equipeId ?? null) &&
      (e.equipamentoId ?? null) === (novo.equipamentoId ?? null) &&
      (e.localId ?? null) === (novo.localId ?? null) &&
      (e.lado ?? null) === (novo.lado ?? null) &&
      mesmoMetro(e.posicaoInicioM, novo.posicaoInicioM) &&
      mesmoMetro(e.posicaoFimM, novo.posicaoFimM),
  )
  if (!iguais.length) return null
  return iguais.reduce((a, b) => (b.capturedAt > a.capturedAt ? b : a))
}

/**
 * Os lançamentos que não vieram de uma tarefa: nem ligados a um item de demanda (`daDemanda`, os ids ligados pelos
 * atendimentos), nem gravados pela tarefa de um trecho programado. Esses aparecem na tarefa deles.
 */
export function lancamentosSemTarefa<
  T extends { id: string; programacaoItemId?: string | null; execucaoId?: string | null },
>(lancamentos: readonly T[], daDemanda: ReadonlySet<string>): T[] {
  // o lançamento de uma tarefa em andamento (iniciada pelo "Iniciar") aparece na tela dela
  return lancamentos.filter((p) => !daDemanda.has(p.id) && !p.programacaoItemId && !p.execucaoId)
}

/** Um lançamento de produção na fila do aparelho, para o contador. */
export interface LancamentoNoAparelho {
  capturedAt: string
  syncStatus: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'
  excluir?: boolean
}

/**
 * O contador da produção sem tarefa (o que foi enviado não fica em lista): quantos lançamentos subiram hoje e quantos
 * ainda esperam a internet. O recusado não entra em nenhum dos dois: ele aparece na lista, para corrigir.
 */
export function resumoDosLancamentos(
  lancamentos: readonly LancamentoNoAparelho[],
  inicioDeHoje: string,
): { enviadosHoje: number; aguardando: number } {
  let enviadosHoje = 0
  let aguardando = 0
  for (const l of lancamentos) {
    if (l.excluir || l.syncStatus === 'REJEITADA') continue
    if (l.syncStatus === 'SYNCED') {
      if (l.capturedAt >= inicioDeHoje) enviadosHoje++
    } else aguardando++
  }
  return { enviadosHoje, aguardando }
}

/** Por quantos dias o lançamento enviado fica no aparelho (a programação da semana e o aviso de repetido leem dele). */
export const DIAS_DA_PRODUCAO_ENVIADA = 14

/** Um lançamento de produção enviado, para decidir se sai do aparelho. */
export interface ProducaoEnviada {
  id: string
  dt: string
  capturedAt: string
  syncStatus: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'
  excluir?: boolean
}

/**
 * Os lançamentos de produção que podem sair do aparelho: enviados, com o dia e a gravação mais antigos que o limite, e
 * sem nada que ainda dependa deles (`seguros`: os que têm foto ou ligação com uma demanda ainda por enviar).
 */
export function producaoQuePodeSair<T extends ProducaoEnviada>(
  linhas: readonly T[],
  limiteDt: string,
  limiteIso: string,
  seguros: ReadonlySet<string>,
): T[] {
  return linhas.filter(
    (l) =>
      l.syncStatus === 'SYNCED' &&
      !l.excluir &&
      l.dt < limiteDt &&
      l.capturedAt < limiteIso &&
      !seguros.has(l.id),
  )
}
