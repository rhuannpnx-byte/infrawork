/**
 * Prazo e situação dos itens de demanda na tela: contagem regressiva, o tom do selo e os indicadores do painel.
 * As contas usam o relógio da tela (a página atualiza a cada minuto), com as mesmas regras da vw_demanda_item:
 * vencido = pendente com o prazo antes de agora; vencendo = pendente com o prazo nas próximas 6 h.
 */
import type { DemandaItemSituacao, DemandaItemVista } from '@/types/demandas'

export const JANELA_VENCENDO_MS = 6 * 3600 * 1000

const PENDENTE: readonly DemandaItemSituacao[] = ['aberto', 'em_atendimento']
export const pendente = (s: DemandaItemSituacao): boolean => PENDENTE.includes(s)

type ItemPrazo = Pick<
  DemandaItemVista,
  'situacao' | 'prazo_efetivo' | 'atendido_em' | 'fotos_correcao'
>

export type EstadoPrazo =
  | 'vencido'
  | 'vencendo'
  | 'no_prazo'
  | 'sem_prazo'
  | 'atendido_no_prazo'
  | 'atendido_fora'
  | 'cancelado'

export function estadoPrazo(i: ItemPrazo, agora: number): EstadoPrazo {
  const prazo = i.prazo_efetivo ? new Date(i.prazo_efetivo).getTime() : null
  if (i.situacao === 'cancelado') return 'cancelado'
  if (i.situacao === 'atendido') {
    const em = i.atendido_em ? new Date(i.atendido_em).getTime() : null
    return prazo != null && em != null && em > prazo ? 'atendido_fora' : 'atendido_no_prazo'
  }
  if (prazo == null) return 'sem_prazo'
  if (prazo < agora) return 'vencido'
  if (prazo < agora + JANELA_VENCENDO_MS) return 'vencendo'
  return 'no_prazo'
}

/** "3 d 4 h", "5 h 20 min", "12 min". */
export function duracao(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000))
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  if (d > 0) return h ? `${d} d ${h} h` : `${d} d`
  if (h > 0) return m ? `${h} h ${m} min` : `${h} h`
  return `${m} min`
}

/** Contagem regressiva do item pendente ("vence em 5 h 20 min", "vencido há 2 d"); null fora disso. */
export function contagemRegressiva(prazoIso: string | null, agora: number): string | null {
  if (!prazoIso) return null
  const p = new Date(prazoIso).getTime()
  if (!Number.isFinite(p)) return null
  return p >= agora ? `vence em ${duracao(p - agora)}` : `vencido há ${duracao(agora - p)}`
}

export interface IndicadoresDemandas {
  pendentes: number
  vencidos: number
  vencendo: number
  atendidosNoPrazo: number
  atendidosForaDoPrazo: number
  atendidosSemFoto: number
}

export function indicadores(itens: readonly ItemPrazo[], agora: number): IndicadoresDemandas {
  const r: IndicadoresDemandas = {
    pendentes: 0,
    vencidos: 0,
    vencendo: 0,
    atendidosNoPrazo: 0,
    atendidosForaDoPrazo: 0,
    atendidosSemFoto: 0
  }
  for (const i of itens) {
    const e = estadoPrazo(i, agora)
    if (pendente(i.situacao)) r.pendentes++
    if (e === 'vencido') r.vencidos++
    if (e === 'vencendo') r.vencendo++
    if (e === 'atendido_no_prazo') r.atendidosNoPrazo++
    if (e === 'atendido_fora') r.atendidosForaDoPrazo++
    if (i.situacao === 'atendido' && Number(i.fotos_correcao) === 0) r.atendidosSemFoto++
  }
  return r
}

const FMT_DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

/** "30/10/2026 14:30" no horário de Brasília. */
export function dataHoraBR(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return '—'
  return FMT_DATA_HORA.format(d).replace(',', '')
}

/** O prazo como o fiscal escreve: "30/10/2026" quando vale o dia todo (23:59), senão com a hora. */
export function prazoBR(iso: string | null | undefined): string {
  const t = dataHoraBR(iso)
  return t.endsWith(' 23:59') ? t.slice(0, -6) : t
}

/** 'AAAA-MM-DDTHH:MM' (campo de data e hora) de um momento, no horário de Brasília. */
export function paraCampoDataHora(iso: string | null | undefined): string {
  if (!iso) return ''
  const t = dataHoraBR(iso)
  const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(t)
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}` : ''
}

/**
 * Se o momento do atendimento cai no período de dias 'AAAA-MM-DD' (inclusive, no horário de Brasília). Ponta vazia não
 * limita; sem momento, não cai.
 */
export function atendidoNoPeriodo(
  atendidoEm: string | null | undefined,
  de: string | null,
  ate: string | null
): boolean {
  const dia = paraCampoDataHora(atendidoEm).slice(0, 10)
  if (!dia) return false
  return (!de || dia >= de) && (!ate || dia <= ate)
}

/** 'AAAA-MM-DDTHH:MM' agora, no horário de Brasília. */
export const agoraCampoDataHora = (): string => paraCampoDataHora(new Date().toISOString())
