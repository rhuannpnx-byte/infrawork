/**
 * Os textos e a posição que o mapa e a lista da página Posições mostram de cada aparelho, demanda e trecho.
 */
import { kmTexto, posicaoEm, type Aparelho, type DemandaMapa, type TrechoMapa } from './calculo'

/** Onde o aparelho está: ao vivo, a última posição conhecida; na linha do tempo, a do instante. */
export function posicaoDoAparelho(
  a: Aparelho,
  instante: number,
  aoVivo: boolean,
  agora: number
): { lat: number; lng: number; idade: number } | null {
  if (aoVivo) {
    const [t, lat, lng] = a.ultima
    return Number.isFinite(lat) && Number.isFinite(lng)
      ? { lat, lng, idade: Math.max(0, agora - t) }
      : null
  }
  return posicaoEm(a.pontos, instante)
}

export function tituloDaDemanda(d: DemandaMapa): string {
  const cab = [d.tipo, d.numero].filter(Boolean).join(' ')
  return `${cab || 'Demanda'} · item ${d.ordem}`
}

const ROTULO_ESTADO: Record<string, string> = {
  aberta: 'Aberta',
  vencida: 'Vencida',
  em_atendimento: 'Em atendimento',
  atendida: 'Atendida'
}

export const rotuloDoEstado = (e: string): string => ROTULO_ESTADO[e] ?? e

export function textoDaDemanda(d: DemandaMapa, estadoD: string): string[] {
  return [
    rotuloDoEstado(estadoD),
    d.titulo ?? d.servico ?? '',
    [d.trecho, kmTexto(d.km_ini, d.km_fim), d.lados].filter(Boolean).join(' · '),
    d.equipe ?? 'Sem equipe'
  ].filter(Boolean)
}

const qtd = (v: number): string =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

export function textoDoTrecho(p: TrechoMapa, executado: number, percentual: number): string[] {
  const un = p.unidade ? ` ${p.unidade}` : ''
  return [
    [p.trecho, kmTexto(p.km_ini, p.km_fim), p.lados].filter(Boolean).join(' · '),
    p.executor ?? 'Sem equipe',
    p.previsto != null && p.previsto > 0
      ? `${qtd(executado)} de ${qtd(p.previsto)}${un} · ${Math.round(percentual)}%`
      : `${Math.round(percentual)}%`
  ].filter(Boolean)
}
