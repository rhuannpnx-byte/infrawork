/**
 * O que um tipo de equipe leva, em lista: o pacote de serviços (com a unidade) e os recursos por categoria. Os
 * botões abrem a lista no lugar, sem trocar de tela nem abrir outra janela.
 */
import { useId, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format/number'
import { cn } from '@/lib/utils'
import type { FrenteComServicos, ServicoConserva } from '../../hooks'
import { CATEGORIAS_RECURSO, type RecursoTipo } from '../hooks'

export type ListaDoTipo = 'servicos' | 'recursos'

interface Linha {
  id: string
  nome: string
  unidade: string | null
}

function linhasDoPacote(tipo: FrenteComServicos, servicos: ServicoConserva[]): Linha[] {
  return tipo.servicos.map((s) => {
    const sv = servicos.find((x) => x.id === s.item_orcamentario_id)
    return {
      id: s.item_orcamentario_id,
      nome: s.rotulo ?? sv?.descricao ?? '?',
      unidade: sv?.unidade ?? null
    }
  })
}

/** O botão que abre e fecha uma das listas: rótulo, quantidade e a seta. Sem item, fica desabilitado e diz o motivo. */
export function BotaoListaTipo({
  rotulo,
  n,
  aberta,
  controla,
  aoClicar,
  vazio
}: {
  rotulo: string
  n: number
  aberta: boolean
  controla: string
  aoClicar: () => void
  /** O motivo, quando não há item. */
  vazio: string
}): ReactNode {
  return (
    <Button
      type="button"
      size="sm"
      variant={aberta ? 'secondary' : 'outline'}
      aria-expanded={aberta}
      aria-controls={controla}
      disabled={n === 0}
      title={n === 0 ? vazio : undefined}
      onClick={aoClicar}
    >
      {rotulo}
      <span className="tabular text-text-muted">{n}</span>
      <ChevronDown
        size={12}
        aria-hidden
        className={cn('transition-transform', aberta ? 'rotate-180' : undefined)}
      />
    </Button>
  )
}

/** O pacote de serviços, numerado, com a unidade de cada um. */
export function ListaServicosTipo({
  tipo,
  servicos,
  id
}: {
  tipo: FrenteComServicos
  servicos: ServicoConserva[]
  id?: string
}): ReactNode {
  const linhas = useMemo(() => linhasDoPacote(tipo, servicos), [tipo, servicos])
  if (linhas.length === 0)
    return (
      <p id={id} className="text-sm text-warn">
        Nenhum serviço no pacote: a equipe deste tipo não tem o que lançar.
      </p>
    )
  return (
    <ol
      id={id}
      aria-label={`Serviços do tipo ${tipo.nome}`}
      className="gap-x-8 text-sm sm:columns-2"
    >
      {linhas.map((s, i) => (
        <li key={s.id} className="flex break-inside-avoid items-baseline gap-2 py-0.5">
          <span className="w-5 shrink-0 text-right text-xs tabular text-text-dim">{i + 1}</span>
          <span className="min-w-0 flex-1 text-text">{s.nome}</span>
          {s.unidade ? <span className="shrink-0 text-xs text-text-muted">{s.unidade}</span> : null}
        </li>
      ))}
    </ol>
  )
}

/** Os recursos do tipo, por categoria, com a quantidade na frente. */
export function ListaRecursosTipo({
  tipo,
  recursos,
  id
}: {
  tipo: FrenteComServicos
  recursos: RecursoTipo[]
  id?: string
}): ReactNode {
  const grupos = useMemo(
    () =>
      CATEGORIAS_RECURSO.map((c) => {
        const itens = recursos
          .filter((r) => r.categoria === c.valor)
          .sort((a, b) => a.ordem - b.ordem)
        return { ...c, itens, total: itens.reduce((s, r) => s + r.quantidade, 0) }
      }).filter((g) => g.itens.length > 0),
    [recursos]
  )
  if (grupos.length === 0)
    return (
      <p id={id} className="text-sm text-text-muted">
        Nenhum recurso no tipo {tipo.nome}.
      </p>
    )
  return (
    <div id={id} className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {grupos.map((g) => (
        <div key={g.valor}>
          <p className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
            {g.rotulo} <span className="tabular">· {formatNumber(g.total)}</span>
          </p>
          <ul aria-label={`${g.rotulo} do tipo ${tipo.nome}`} className="mt-1 text-sm">
            {g.itens.map((r) => (
              <li key={r.id} className="flex items-baseline gap-2 py-0.5">
                <span
                  className={cn(
                    'w-7 shrink-0 text-right font-medium tabular',
                    r.quantidade === 0 ? 'text-text-muted' : 'text-text'
                  )}
                >
                  {formatNumber(r.quantidade)}
                </span>
                <span
                  className={cn(
                    'min-w-0 flex-1',
                    r.quantidade === 0 ? 'text-text-muted' : 'text-text'
                  )}
                >
                  {r.descricao}
                  {r.quantidade === 0 ? <span className="text-xs"> · quando usar</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** A caixa do tipo na ficha da equipe: o nome e os dois botões; a lista escolhida abre logo abaixo. */
export function ComposicaoTipo({
  tipo,
  recursos,
  servicos,
  className
}: {
  tipo: FrenteComServicos
  recursos: RecursoTipo[]
  servicos: ServicoConserva[]
  className?: string
}): ReactNode {
  const [aberta, setAberta] = useState<ListaDoTipo | null>(null)
  const base = useId()
  const alternar = (l: ListaDoTipo): void => setAberta((x) => (x === l ? null : l))
  return (
    <div className={cn('rounded border border-border bg-bg-elevated', className)}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <p className="mr-auto text-sm font-medium text-text">
          Do tipo {tipo.nome}
          {tipo.servicos.length === 0 ? (
            <span className="ml-2 text-xs font-normal text-warn">
              sem serviço no pacote: a equipe não tem o que lançar
            </span>
          ) : null}
        </p>
        <BotaoListaTipo
          rotulo="Serviços"
          vazio="Nenhum serviço no pacote do tipo"
          n={tipo.servicos.length}
          aberta={aberta === 'servicos'}
          controla={`${base}-servicos`}
          aoClicar={() => alternar('servicos')}
        />
        <BotaoListaTipo
          rotulo="Recursos"
          vazio="Nenhum recurso no tipo"
          n={recursos.length}
          aberta={aberta === 'recursos'}
          controla={`${base}-recursos`}
          aoClicar={() => alternar('recursos')}
        />
      </div>
      {aberta ? (
        <div className="border-t border-border px-3 py-2.5">
          {aberta === 'servicos' ? (
            <ListaServicosTipo tipo={tipo} servicos={servicos} id={`${base}-servicos`} />
          ) : (
            <ListaRecursosTipo tipo={tipo} recursos={recursos} id={`${base}-recursos`} />
          )}
        </div>
      ) : null}
    </div>
  )
}
