import type { OutDemanda, OutFoto } from '@/core/db/entities'
import type { DemandaItemDto, SituacaoItemDemanda } from '@/types/demandas'

/**
 * Regras das demandas no aparelho, sem tela nem banco (testadas em `regras.test.ts`):
 *  - a situação de cada item juntando o que o servidor disse (`campo_demandas`) com o que foi feito no aparelho e
 *    ainda não chegou lá (a fila `out_demanda` e as fotos da correção);
 *  - o prazo em contagem regressiva ("vence em 3 h", "vencido há 2 h"), com a mesma régua do banco: vencido = prazo
 *    antes de agora; vencendo = nas próximas 6 h (só item pendente);
 *  - a ordem da lista (vencido em cima, pelo prazo), o resumo do cartão da tela inicial e os filtros;
 *  - o texto de compartilhar e a linha da marca d'água.
 */

/** Prazo nas próximas 6 h = vencendo (a régua do banco, `vw_demanda_item`). */
export const VENCENDO_MS = 6 * 3_600_000

export const pendente = (s: SituacaoItemDemanda): boolean => s === 'aberto' || s === 'em_atendimento'

export const NOME_DA_SITUACAO: Record<SituacaoItemDemanda, string> = {
  aberto: 'Aberto',
  em_atendimento: 'Em atendimento',
  atendido: 'Atendido',
  cancelado: 'Cancelado pelo escritório',
}

/** "TRO 22712026 · item 1" (também a linha da marca d'água da foto da correção). */
export const rotuloDoItem = (i: Pick<DemandaItemDto, 'tipo' | 'numero' | 'ordem'>): string =>
  `${i.tipo} ${i.numero} · item ${i.ordem}`

/** "VEGETAÇÃO ALTA — ROÇAR"; sem elemento nem ação, o detalhe; sem nada, null. */
export function oQueFazer(i: Pick<DemandaItemDto, 'elemento' | 'acao' | 'detalhe'>): string | null {
  const partes = [i.elemento, i.acao].map((x) => x?.trim()).filter((x): x is string => !!x)
  return partes.length ? partes.join(' — ') : i.detalhe?.trim() || null
}

/** O lado como o cliente escreveu, menos o "não consta" (que não diz lado nenhum). */
function ladoDoItem(i: Pick<DemandaItemDto, 'lado_rotulo' | 'lado_texto'>): string | null {
  const t = (i.lado_rotulo ?? i.lado_texto)?.trim()
  return t && !/^n[ãa]o consta$/i.test(t) ? t : null
}

/** O km como veio no pedido ("km 196 a 197"); sem ele, o km calculado pela posição no local ("km 196,000"). */
function kmDoItem(i: Pick<DemandaItemDto, 'km_texto'>, kmCalculado?: string | null): string | null {
  const t = i.km_texto?.trim()
  if (t) return /^km\b/i.test(t) ? t : `km ${t}`
  return kmCalculado?.trim() || null
}

/** "BR-452 · km 196 a 197 · Leste" (a rodovia, o km e o lado; o que faltar fica de fora). */
export function ondeFica(
  i: Pick<DemandaItemDto, 'trecho_nome' | 'local_texto' | 'km_texto' | 'lado_rotulo' | 'lado_texto'>,
  kmCalculado?: string | null,
): string | null {
  const partes = [i.trecho_nome ?? i.local_texto, kmDoItem(i, kmCalculado), ladoDoItem(i)].filter(
    (x): x is string => !!x?.trim(),
  )
  return partes.length ? partes.join(' · ') : null
}

/** A quem o item foi endereçado: a equipe cadastrada ou, sem ela, o grupo como veio ("Equipe Roçada"). */
export const grupoDoItem = (i: Pick<DemandaItemDto, 'equipe_nome' | 'grupo'>): string | null =>
  i.equipe_nome?.trim() || i.grupo?.trim() || null

/** "01/12/2026 14:32" no fuso do aparelho (montado à mão: o `toLocaleString` põe vírgula conforme o navegador). */
export function dataHora(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

// ─── prazo ────────────────────────────────────────────────────────────────────

export type TomDoPrazo = 'vencido' | 'vencendo' | 'no_prazo' | 'sem_prazo'

export interface PrazoRelativo {
  tom: TomDoPrazo
  /** "vence em 3 h", "vencido há 2 h", "sem prazo" */
  texto: string
  /** quanto falta (negativo = passou), em ms; null sem prazo */
  ms: number | null
}

/** "45 min", "3 h", "2 dias": a maior unidade inteira (o tempo é contado para baixo). */
function duracao(ms: number): string {
  const min = Math.floor(ms / 60_000)
  if (min < 1) return 'menos de 1 min'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 48) return `${h} h`
  const dias = Math.floor(h / 24)
  return `${dias} dias`
}

/** O prazo em contagem regressiva, com o tom (vencido, vencendo nas próximas 6 h, no prazo). */
export function prazoRelativo(prazo: string | null | undefined, agora: number): PrazoRelativo {
  if (!prazo) return { tom: 'sem_prazo', texto: 'sem prazo', ms: null }
  const t = new Date(prazo).getTime()
  if (Number.isNaN(t)) return { tom: 'sem_prazo', texto: 'sem prazo', ms: null }
  const ms = t - agora
  if (ms < 0) return { tom: 'vencido', texto: `vencido há ${duracao(-ms)}`, ms }
  return { tom: ms < VENCENDO_MS ? 'vencendo' : 'no_prazo', texto: `vence em ${duracao(ms)}`, ms }
}

// ─── o item no aparelho ───────────────────────────────────────────────────────

export interface ItemNoAparelho {
  item: DemandaItemDto
  /** a situação que vale na tela: a do servidor, ou a do atendimento gravado no aparelho que ele ainda não viu */
  situacao: SituacaoItemDemanda
  atendidoEm: string | null
  obs: string | null
  /** a situação veio do aparelho (o servidor ainda não sabe) */
  doAparelho: boolean
  /** atendimentos gravados no aparelho que ainda não chegaram ao servidor */
  aguardandoEnvio: number
  /** a última recusa do servidor para este item (o operador descarta ou tenta de novo) */
  recusa: OutDemanda | null
  fotosCorrecao: { aparelho: number; servidor: number; total: number; aguardandoEnvio: number }
  /** lançamentos ligados (os do servidor e os ligados no aparelho que ele ainda não viu) */
  producoesLigadas: number
  /** quem atendeu, quando é outra pessoa no servidor */
  atendidoPorNome: string | null
}

type FotoDoItem = Pick<OutFoto, 'id' | 'syncStatus' | 'demandaItemId'>

/**
 * Junta o item do servidor com o que o aparelho fez:
 *  - o atendimento mais novo do aparelho vale enquanto o servidor não o viu (o `app_uuid` do item é outro e a lista
 *    guardada foi pedida antes do envio); depois disso vale o servidor (o escritório pode ter reaberto o item);
 *  - item cancelado pelo escritório fica cancelado (o envio dele vai ser recusado com o motivo);
 *  - foto da correção no aparelho num item aberto: o servidor o põe em atendimento quando a foto chegar.
 */
export function itemNoAparelho(
  item: DemandaItemDto,
  registros: OutDemanda[],
  fotos: FotoDoItem[],
  listaPedidaEm: number,
): ItemNoAparelho {
  const meus = registros
    .filter((r) => r.itemId === item.id)
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
  const validos = meus.filter((r) => r.syncStatus !== 'REJEITADA')
  const ultimo = validos[validos.length - 1] ?? null
  const recusas = meus.filter((r) => r.syncStatus === 'REJEITADA')
  const recusa = recusas[recusas.length - 1] ?? null

  let situacao = item.situacao
  let atendidoEm = item.atendido_em
  let obs = item.obs_atendimento
  let doAparelho = false
  if (ultimo && item.situacao !== 'cancelado') {
    const visto =
      item.app_uuid === ultimo.id ||
      (ultimo.syncStatus === 'SYNCED' && listaPedidaEm > (ultimo.lastSyncAttempt ?? Infinity))
    if (!visto) {
      situacao = ultimo.situacao
      doAparelho = true
      if (ultimo.situacao === 'atendido') {
        atendidoEm = ultimo.atendidoEm ?? atendidoEm
        obs = ultimo.obs ?? obs
      }
    }
  }

  const doServidor = new Set(item.correcoes.map((c) => c.app_uuid).filter(Boolean))
  const fotosDoItem = fotos.filter((f) => f.demandaItemId === item.id)
  const soNoAparelho = fotosDoItem.filter((f) => !doServidor.has(f.id))
  if (situacao === 'aberto' && soNoAparelho.length > 0) {
    situacao = 'em_atendimento'
    doAparelho = true
  }

  const ligadasNoServidor = new Set(item.producoes.map((p) => p.app_uuid).filter(Boolean))
  const ligadasNoAparelho = new Set(
    validos
      .map((r) => r.producaoAppUuid)
      .filter((p): p is string => !!p && !ligadasNoServidor.has(p)),
  )

  return {
    item,
    situacao,
    atendidoEm,
    obs,
    doAparelho,
    aguardandoEnvio: meus.filter((r) => r.syncStatus !== 'SYNCED' && r.syncStatus !== 'REJEITADA')
      .length,
    // a recusa só conta enquanto nada mais novo foi gravado para o item
    recusa: recusa && (!ultimo || recusa.capturedAt > ultimo.capturedAt) ? recusa : null,
    fotosCorrecao: {
      aparelho: fotosDoItem.length,
      servidor: item.correcoes.length,
      total: item.correcoes.length + soNoAparelho.length,
      aguardandoEnvio: fotosDoItem.filter((f) => f.syncStatus !== 'SYNCED').length,
    },
    producoesLigadas: item.producoes.length + ligadasNoAparelho.size,
    atendidoPorNome: doAparelho ? null : item.atendido_por_nome,
  }
}

/** Pendentes pelo prazo (vencido em cima; sem prazo no fim), depois pelo número e pela ordem do item. */
export function ordenarPorPrazo<T extends { item: DemandaItemDto }>(itens: T[]): T[] {
  const chave = (x: T) => (x.item.prazo_em ? new Date(x.item.prazo_em).getTime() : Infinity)
  return [...itens].sort(
    (a, b) =>
      chave(a) - chave(b) ||
      a.item.numero.localeCompare(b.item.numero, 'pt-BR', { numeric: true }) ||
      a.item.ordem - b.item.ordem,
  )
}

/** Encerrados (atendidos e cancelados): o mais recente primeiro. */
export function ordenarEncerrados<T extends { item: DemandaItemDto; atendidoEm: string | null }>(
  itens: T[],
): T[] {
  return [...itens].sort((a, b) => (b.atendidoEm ?? '').localeCompare(a.atendidoEm ?? ''))
}

/** A recusa mais recente de cada item, entre os envios recusados pelo servidor. */
export function ultimaRecusaPorItem<R extends Pick<OutDemanda, 'itemId' | 'syncStatus' | 'capturedAt'>>(
  registros: readonly R[],
): R[] {
  const por = new Map<string, R>()
  for (const r of registros)
    if (r.syncStatus === 'REJEITADA' && (!por.has(r.itemId) || r.capturedAt > por.get(r.itemId)!.capturedAt))
      por.set(r.itemId, r)
  return [...por.values()]
}

export interface ResumoDasDemandas {
  pendentes: number
  vencidos: number
  vencendo: number
}

/** O cartão da tela inicial: pendentes e, entre eles, vencidos e vencendo (nas próximas 6 h). */
export function resumoDasDemandas(
  itens: Pick<ItemNoAparelho, 'item' | 'situacao'>[],
  agora: number,
): ResumoDasDemandas {
  let pendentes = 0
  let vencidos = 0
  let vencendo = 0
  for (const x of itens) {
    if (!pendente(x.situacao)) continue
    pendentes++
    const p = prazoRelativo(x.item.prazo_em, agora)
    if (p.tom === 'vencido') vencidos++
    else if (p.tom === 'vencendo') vencendo++
  }
  return { pendentes, vencidos, vencendo }
}

// ─── filtros ──────────────────────────────────────────────────────────────────

export interface Filtros {
  /** grupo/equipe (o texto de `grupoDoItem`); SEM_GRUPO = os itens sem grupo; null = todos */
  grupo: string | null
  /** id do tipo de demanda; null = todos */
  tipo: string | null
}

export const SEM_GRUPO = '\u0000sem-grupo'

export function passaNoFiltro(i: DemandaItemDto, f: Filtros): boolean {
  if (f.tipo && i.tipo_id !== f.tipo) return false
  if (f.grupo) {
    const g = grupoDoItem(i)
    if (f.grupo === SEM_GRUPO ? g != null : g !== f.grupo) return false
  }
  return true
}

/** As opções do filtro de grupo/equipe: os grupos dos itens, em ordem, e "Sem grupo" quando há item sem. */
export function gruposDosItens(itens: DemandaItemDto[]): { valor: string; nome: string; n: number }[] {
  const conta = new Map<string, number>()
  for (const i of itens) {
    const g = grupoDoItem(i) ?? SEM_GRUPO
    conta.set(g, (conta.get(g) ?? 0) + 1)
  }
  return [...conta.entries()]
    .map(([valor, n]) => ({ valor, nome: valor === SEM_GRUPO ? 'Sem grupo' : valor, n }))
    .sort((a, b) =>
      a.valor === SEM_GRUPO ? 1 : b.valor === SEM_GRUPO ? -1 : a.nome.localeCompare(b.nome, 'pt-BR'),
    )
}

// ─── compartilhar ─────────────────────────────────────────────────────────────

/**
 * O texto que vai com a foto da correção para o cliente (hoje pelo WhatsApp):
 * "TRO 22712026 · item 1 · BR-452 km 196 a 197 Leste · VEGETAÇÃO ALTA — ROÇAR · atendido em 01/12/2026 14:32".
 */
export function textoParaCompartilhar(
  i: Pick<
    DemandaItemDto,
    | 'tipo'
    | 'numero'
    | 'ordem'
    | 'trecho_nome'
    | 'local_texto'
    | 'km_texto'
    | 'lado_rotulo'
    | 'lado_texto'
    | 'elemento'
    | 'acao'
    | 'detalhe'
  >,
  atendidoEm: string | null,
  kmCalculado?: string | null,
): string {
  const onde = [i.trecho_nome ?? i.local_texto, kmDoItem(i, kmCalculado), ladoDoItem(i)]
    .filter((x): x is string => !!x?.trim())
    .join(' ')
  return [
    rotuloDoItem(i),
    onde || null,
    oQueFazer(i),
    atendidoEm ? `atendido em ${dataHora(atendidoEm)}` : null,
  ]
    .filter((x): x is string => !!x)
    .join(' · ')
}

/** Como compartilhar neste aparelho: com o arquivo, só o texto ou nada (o operador copia o texto e baixa a foto). */
export function comoCompartilhar(
  nav: Pick<Navigator, 'share' | 'canShare'> | undefined,
  arquivos: File[],
): 'arquivos' | 'texto' | 'nenhum' {
  if (!nav || typeof nav.share !== 'function') return 'nenhum'
  if (arquivos.length && typeof nav.canShare === 'function') {
    try {
      if (nav.canShare({ files: arquivos })) return 'arquivos'
    } catch {
      /* canShare que lança = não aceita arquivos */
    }
  }
  return 'texto'
}

/** Nome do arquivo da foto compartilhada: "TRO-22712026-item-1.jpg" (e -2, -3… quando há mais de uma). */
export function nomeDoArquivo(
  i: Pick<DemandaItemDto, 'tipo' | 'numero' | 'ordem'>,
  indice: number,
  total: number,
): string {
  const base = `${i.tipo}-${i.numero}-item-${i.ordem}`.replace(/[^\p{L}\p{N}-]+/gu, '-')
  return `${base}${total > 1 ? `-${indice + 1}` : ''}.jpg`
}
