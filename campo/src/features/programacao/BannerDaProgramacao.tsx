import { CalendarRange } from 'lucide-react'
import type { ProgramacaoDaSessao } from '@/features/producao/producaoStore'

/** Na sessão de produção aberta pelo "Lançar aqui" de um item da programação: qual item ela executa. */
export function BannerDaProgramacao({
  programacao,
}: {
  programacao: Pick<ProgramacaoDaSessao, 'rotulo' | 'resumo'>
}) {
  return (
    <div
      className="flex items-start gap-3 rounded-md border border-accent-line bg-accent/10 px-3 py-2"
      data-testid="sessao-da-programacao"
    >
      <CalendarRange className="mt-0.5 h-5 w-5 flex-shrink-0 text-accent" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="rotulo text-accent">Lançamento da programação</p>
        <p className="text-sm font-semibold text-on-surface">{programacao.rotulo}</p>
        <p className="tabular text-xs text-on-surface-dim">{programacao.resumo}</p>
        <p className="mt-0.5 text-xs text-on-surface-dim">
          O lançamento já vem com o local, o lado e o km onde a execução parou.
        </p>
      </div>
    </div>
  )
}
