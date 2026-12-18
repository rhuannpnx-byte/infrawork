// Marcadores do mapa de Posições. Ficam sobre a foto de satélite, que não muda com o tema: as cores são fixas (como
// as dos outros mapas desta pasta) e o estado nunca depende só da cor — o rótulo e a forma dizem o que é.

const FOLHA = '#ffffff'
const TINTA = '#111827'
const SOMBRA = '0 1px 4px rgba(0,0,0,.55)'

const escapar = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Cores das equipes: tons bem separados, legíveis sobre o satélite com o contorno branco. */
const CORES_EQUIPE = [
  '#1d4ed8',
  '#b91c1c',
  '#15803d',
  '#7c3aed',
  '#c2410c',
  '#0e7490',
  '#be185d',
  '#4d7c0f',
  '#6d28d9',
  '#0f766e',
  '#a16207',
  '#1e40af'
]

/** A cor de uma equipe, fixa pela posição dela na lista. */
export const corDaEquipe = (indice: number): string =>
  CORES_EQUIPE[((indice % CORES_EQUIPE.length) + CORES_EQUIPE.length) % CORES_EQUIPE.length]!

/** Cinza do aparelho sem sinal. */
export const COR_SEM_SINAL = '#4b5563'

/**
 * O aparelho no mapa: um disco com o rótulo curto da equipe e, embaixo, o nome e a hora do último registro. Sem
 * sinal, o disco fica cinza e tracejado, com o tempo desde a última posição.
 */
export function htmlAparelho(a: {
  curto: string
  nome: string
  cor: string
  semSinal: boolean
  /** "há 12 min", quando sem sinal */
  idade?: string
  /** a hora do último registro ("14:35", ou "09/12 14:35" quando foi em outro dia) */
  quando?: string
  selecionado: boolean
}): string {
  const cor = a.semSinal ? COR_SEM_SINAL : a.cor
  const borda = a.semSinal ? `2px dashed ${FOLHA}` : `2px solid ${FOLHA}`
  const anel = a.selecionado ? `;outline:3px solid ${TINTA};outline-offset:1px` : ''
  const legenda = [a.nome, a.quando, a.semSinal ? a.idade : null]
    .filter((x): x is string => !!x)
    .map(escapar)
    .join(' · ')
  return (
    `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;pointer-events:auto">` +
    `<div style="min-width:30px;height:30px;padding:0 6px;box-sizing:border-box;border-radius:15px;background:${cor};border:${borda};box-shadow:${SOMBRA};color:${FOLHA};font:700 11px/26px system-ui,sans-serif;text-align:center;white-space:nowrap${anel}">${escapar(a.curto)}</div>` +
    `<div style="margin-top:2px;padding:0 4px;border-radius:3px;background:${FOLHA};color:${TINTA};font:600 10px/14px system-ui,sans-serif;white-space:nowrap;box-shadow:${SOMBRA}">${legenda}</div>` +
    `</div>`
  )
}

export type EstadoDemandaMapa = 'aberta' | 'vencida' | 'em_atendimento' | 'atendida'

const COR_DEMANDA: Record<EstadoDemandaMapa, string> = {
  aberta: '#1d4ed8',
  vencida: '#b91c1c',
  em_atendimento: '#ca8a04',
  atendida: '#15803d'
}
const SINAL_DEMANDA: Record<EstadoDemandaMapa, string> = {
  aberta: '',
  vencida: '!',
  em_atendimento: '…',
  atendida: '✓'
}

export const corDaDemanda = (e: EstadoDemandaMapa): string => COR_DEMANDA[e]

/** O item de demanda: um alfinete na cor do estado, com o sinal dentro (! vencida, … em atendimento, ✓ atendida). */
export function htmlDemanda(e: EstadoDemandaMapa, selecionado: boolean): string {
  const cor = COR_DEMANDA[e]
  const anel = selecionado ? `;outline:3px solid ${TINTA};outline-offset:1px` : ''
  return (
    `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center">` +
    `<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${cor};border:2px solid ${FOLHA};box-shadow:${SOMBRA}${anel}"></div>` +
    `<div style="margin-top:-19px;margin-bottom:5px;width:22px;text-align:center;color:${FOLHA};font:700 12px/14px system-ui,sans-serif">${SINAL_DEMANDA[e]}</div>` +
    `</div>`
  )
}

/** O trecho programado: a programar (azul tracejado), feito (verde cheio). */
export const COR_TRECHO_PREVISTO = '#93c5fd'
export const COR_TRECHO_FEITO = '#16a34a'

/** O trecho programado sem extensão (um ponto): um quadrado com o percentual. */
export function htmlTrechoPonto(percentual: number, selecionado: boolean): string {
  const feito = percentual >= 99.95
  const cor = feito ? COR_TRECHO_FEITO : '#2563eb'
  const anel = selecionado ? `;outline:3px solid ${TINTA};outline-offset:1px` : ''
  const texto = feito ? '✓' : `${Math.round(percentual)}%`
  return `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);min-width:26px;height:20px;padding:0 4px;box-sizing:border-box;border-radius:4px;background:${cor};border:2px solid ${FOLHA};box-shadow:${SOMBRA};color:${FOLHA};font:700 10px/16px system-ui,sans-serif;text-align:center;white-space:nowrap${anel}">${texto}</div>`
}

/** Texto do balão (popup) do mapa: título em negrito e as linhas de apoio. */
export function htmlBalao(titulo: string, linhas: Array<string | null | undefined>): string {
  const corpo = linhas
    .filter((l): l is string => !!l)
    .map((l) => `<div>${escapar(l)}</div>`)
    .join('')
  return `<div style="font:13px/1.35 system-ui,sans-serif;color:${TINTA};min-width:160px"><div style="font-weight:700;margin-bottom:2px">${escapar(titulo)}</div>${corpo}</div>`
}
