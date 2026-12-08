import { type ReactNode, useMemo } from 'react'
import { reaisCurto, type PontoCurvaS } from '@/components/charts/CurvaS'
import { CabecalhoPar, LinhaPar } from '@/components/ui/linha-par'
import { tomRazao } from '@/features/acompanhamento/lib/analise-servico'
import { ajudaDe, pct, TOM_PAR } from '@/features/acompanhamento/components/servico/formato'

interface Acumulados {
  previsto: number
  realizado: number
}

/** O previsto e o executado acumulados em R$ até a data (curva S semanal em valor). */
function ate(pontos: PontoCurvaS[], limite: string, inclusive: boolean): Acumulados {
  let previsto = 0
  let realizado = 0
  for (const p of pontos) {
    if (inclusive ? p.data > limite : p.data >= limite) break
    previsto = p.previsto ?? previsto
    if (p.realizado != null) realizado = p.realizado
  }
  return { previsto, realizado }
}

/**
 * A obra inteira em valor (todos os serviços, sem somar unidades): Acumulado até o fim do período e Período, real |
 * previsto, em percentual do valor total da linha de base.
 */
export function PrevistoRealizadoPainel({
  valor,
  de,
  ate: dataAte
}: {
  /** curva S da obra em R$ */
  valor: PontoCurvaS[]
  de: string
  ate: string
}): ReactNode {
  const r = useMemo(() => {
    const total = valor.reduce((m, p) => Math.max(m, p.previsto ?? 0), 0)
    const fim = ate(valor, dataAte, true)
    const ini = ate(valor, de, false)
    return {
      total,
      acumulado: fim,
      periodo: {
        previsto: Math.max(0, fim.previsto - ini.previsto),
        realizado: Math.max(0, fim.realizado - ini.realizado)
      }
    }
  }, [valor, de, dataAte])

  const linha = (rotulo: string, a: Acumulados, c: 'acumulado' | 'periodo'): ReactNode => (
    <LinhaPar
      rotulo={rotulo}
      ajuda={ajudaDe(c)}
      barra={r.total ? a.realizado / r.total : 0}
      marca={r.total ? a.previsto / r.total : null}
      rotuloMarca={`O traço marca o previsto: ${reaisCurto(a.previsto)}`}
      real={r.total ? pct(a.realizado / r.total) : reaisCurto(a.realizado)}
      referencia={r.total ? pct(a.previsto / r.total) : reaisCurto(a.previsto)}
      apoio={`${reaisCurto(a.realizado)} | ${reaisCurto(a.previsto)}`}
      tom={TOM_PAR[tomRazao(a.previsto ? a.realizado / a.previsto : null, 'previsto')]}
    />
  )

  return (
    <div>
      <CabecalhoPar>executado | previsto</CabecalhoPar>
      {linha('Acumulado', r.acumulado, 'acumulado')}
      {linha('Período', r.periodo, 'periodo')}
    </div>
  )
}
