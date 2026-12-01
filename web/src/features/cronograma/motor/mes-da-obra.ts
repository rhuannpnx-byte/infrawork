/**
 * Mês da obra do indireto analítico (composição mês a mês): o Mês 1 é o mês do calendário da data de início do plano
 * (`planejamento.data_referencia_inicio`); se o início muda, o Mês 1 muda junto. É a única âncora do motor: o cálculo,
 * a projeção do atraso e os rótulos das telas do cronograma passam por aqui.
 */
import { isoParaSeg } from './tempo'

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** Primeiro instante (dia 1, 00:00, em segundos) do mês `k` da obra (k = 1 é o mês do início do plano). */
export function inicioDoMesDaObra(inicioPlano: string, k: number): number {
  const d = new Date(isoParaSeg(inicioPlano) * 1000)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k - 1, 1) / 1000
}

/** Mês da obra que contém o instante (segundos): 1 no mês do início; 0 ou menos antes dele. */
export function mesDaObraDe(inicioPlano: string, s: number): number {
  const a = new Date(isoParaSeg(inicioPlano) * 1000)
  const b = new Date(s * 1000)
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth()) + 1
}

/** "AAAA-MM-01" do mês `k` da obra. */
export function mesDaObraIso(inicioPlano: string, k: number): string {
  return new Date(inicioDoMesDaObra(inicioPlano, k) * 1000).toISOString().slice(0, 10)
}

/** "nov/26" de uma data "AAAA-MM-…". */
export function mesAbreviado(iso: string): string {
  return `${MESES[Number(iso.slice(5, 7)) - 1] ?? '?'}/${iso.slice(2, 4)}`
}

/** "Mês 3 · jan/27" */
export function rotuloMesDaObra(inicioPlano: string, k: number): string {
  return `Mês ${k} · ${mesAbreviado(mesDaObraIso(inicioPlano, k))}`
}
