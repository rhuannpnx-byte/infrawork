/**
 * A semana da programação: começa na segunda-feira e vai até o domingo (como no banco, `programacao_semana.inicio`).
 *
 * Semana que a tela abre (`semanaPadrao`): de quinta a domingo, a próxima; de segunda a quarta, a atual. Na quinta a
 * programação da semana seguinte vai ao centro de operação; dali até o domingo a semana atual está no fim e o
 * trabalho é montar ou ajustar a seguinte. De segunda a quarta o planejador acompanha a semana em curso. O
 * comparativo de programado × executado abre na semana passada (a última que terminou).
 *
 * Datas em texto AAAA-MM-DD, sem fuso (as contas são de calendário).
 */
import type { DiaSemana } from '@/types/programacao'

const partes = (iso: string): [number, number, number] => {
  const [a, m, d] = iso.split('-').map(Number)
  return [a!, m!, d!]
}
const utc = (iso: string): Date => {
  const [a, m, d] = partes(iso)
  return new Date(Date.UTC(a, m - 1, d))
}
const iso = (d: Date): string => d.toISOString().slice(0, 10)

/** Soma dias a uma data AAAA-MM-DD. */
export function somarDias(data: string, n: number): string {
  const d = utc(data)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}

/** Dia da semana ISO: 1 = segunda … 7 = domingo. */
export function diaDaSemana(data: string): DiaSemana {
  return (((utc(data).getUTCDay() + 6) % 7) + 1) as DiaSemana
}

/** A segunda-feira da semana da data. */
export function segundaDe(data: string): string {
  return somarDias(data, 1 - diaDaSemana(data))
}

/** A semana que a tela de programação abre (regra no cabeçalho do arquivo). */
export function semanaPadrao(hoje: string): string {
  const seg = segundaDe(hoje)
  return diaDaSemana(hoje) >= 4 ? somarDias(seg, 7) : seg
}

/** A semana que o comparativo abre: a passada (a última que terminou). */
export function semanaPassada(hoje: string): string {
  return somarDias(segundaDe(hoje), -7)
}

export type MomentoSemana = 'passada' | 'atual' | 'futura'

/** A semana em relação a hoje. */
export function momentoDaSemana(inicio: string, hoje: string): MomentoSemana {
  const seg = segundaDe(hoje)
  return inicio < seg ? 'passada' : inicio === seg ? 'atual' : 'futura'
}

const dm = (data: string): string => `${data.slice(8, 10)}/${data.slice(5, 7)}`
const dma = (data: string): string => `${dm(data)}/${data.slice(0, 4)}`

/** "30/11 a 06/12/2026" (ou "07/12/2026 a 13/12/2026" quando muda o ano). */
export function rotuloSemana(inicio: string): string {
  const fim = somarDias(inicio, 6)
  return inicio.slice(0, 4) === fim.slice(0, 4)
    ? `${dm(inicio)} a ${dma(fim)}`
    : `${dma(inicio)} a ${dma(fim)}`
}

/** "dd-mm-aaaa" (para o nome do arquivo). */
export function dataNoNome(data: string): string {
  return `${data.slice(8, 10)}-${data.slice(5, 7)}-${data.slice(0, 4)}`
}

/** As datas da semana, de segunda a domingo. */
export function datasDaSemana(inicio: string): string[] {
  return Array.from({ length: 7 }, (_, i) => somarDias(inicio, i))
}

/** O item está programado para hoje (semana de hoje e o dia dentro dos dias do item; vazio = a semana toda). */
export function programadoHoje(
  item: { dias: readonly number[] },
  inicio: string,
  hoje: string
): boolean {
  if (segundaDe(hoje) !== inicio) return false
  return item.dias.length === 0 || item.dias.includes(diaDaSemana(hoje))
}

/** Os dias em texto ("Seg a Qua") e o caminho de volta: os mesmos da planilha. */
export { diasDoTexto, textoDosDias } from '@/lib/xlsx/programacao/dias'
