/**
 * Efetivo direto do plano por mês: a média de pessoas de cada função de mão de obra das equipes em cada mês do
 * calendário, como as planilhas de planejamento contam (pessoas-dia ÷ dias úteis).
 *
 * Sai do uso dos recursos que o motor calculou (`resultado.recursos`: unidades simultâneas no tempo, já com
 * nivelamento e calendário), o mesmo do histograma: Σ unidades × horas de trabalho no mês ÷ horas de trabalho do
 * mês no calendário padrão do plano. Vai junto com o cálculo para o banco (`planejamento_gravar_calculo`, chave
 * "efetivo") e alimenta as linhas do indireto calculadas pelo efetivo (`lib/indireto/efetivo.ts`).
 */
import type { Calendar } from '@apex/calendar'
import type { ResultadoCalculo } from '../motor/calculo'
import type { PlanoEntrada } from '../motor/tipos'

export interface EfetivoRecursoMes {
  recurso_id: string
  /** primeiro dia do mês: "AAAA-MM-01" */
  mes: string
  /** média de pessoas da função no mês (6 casas) */
  pessoas: number
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** Início do mês (segundos, na escala de `Date.UTC`) que contém o instante. */
function inicioDoMes(s: number): number {
  const d = new Date(s * 1000)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000
}

function proximoMes(s: number): number {
  const d = new Date(s * 1000)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000
}

function chaveDoMes(s: number): string {
  const d = new Date(s * 1000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`
}

/** Média de pessoas de cada função de mão de obra (grupo MO) em cada mês com trabalho. */
export function efetivoPorMes(
  e: Pick<PlanoEntrada, 'equipes'>,
  r: Pick<ResultadoCalculo, 'recursos'>,
  calendario: Pick<Calendar, 'AS2WS'>
): EfetivoRecursoMes[] {
  const maoDeObra = new Set<string>()
  for (const q of e.equipes)
    for (const x of q.recursos) if (x.grupo === 'MO') maoDeObra.add(x.recurso_id)

  const horasDoMes = new Map<number, number>()
  const trabalhoDoMes = (m: number): number => {
    let s = horasDoMes.get(m)
    if (s === undefined) {
      s = calendario.AS2WS(proximoMes(m)) - calendario.AS2WS(m)
      horasDoMes.set(m, s)
    }
    return s
  }

  const out: EfetivoRecursoMes[] = []
  for (const u of r.recursos) {
    if (!maoDeObra.has(u.recurso_id)) continue
    const porMes = new Map<number, number>()
    for (const [a, b, unid] of u.spans) {
      if (!(unid > 0) || !(b > a)) continue
      for (let m = inicioDoMes(a); m < b; m = proximoMes(m)) {
        const lo = Math.max(a, m),
          hi = Math.min(b, proximoMes(m))
        const trabalho = calendario.AS2WS(hi) - calendario.AS2WS(lo)
        if (trabalho > 1e-6) porMes.set(m, (porMes.get(m) ?? 0) + unid * trabalho)
      }
    }
    for (const [m, soma] of [...porMes].sort((x, y) => x[0] - y[0])) {
      const total = trabalhoDoMes(m)
      if (!(total > 0)) continue
      const pessoas = Math.round((soma / total) * 1e6) / 1e6
      if (pessoas > 0) out.push({ recurso_id: u.recurso_id, mes: chaveDoMes(m), pessoas })
    }
  }
  return out
}
