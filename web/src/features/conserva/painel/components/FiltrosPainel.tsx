/**
 * O filtro do dashboard da conserva, num lugar só: o botão "Filtros" abre o painel lateral com o período e os grupos
 * (contrato, encarregado, tipo de equipe, equipe, serviço, tipo de demanda e rodovia); os filtros ativos ficam em
 * etiquetas abaixo do cabeçalho, cada uma com o seu "tirar".
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Filter, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { Sheet, SheetBody, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { dataBR } from '@/lib/format/local-date'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { FiltroPainel } from '../calculo'

export interface OpcaoFiltro {
  valor: string
  rotulo: string
}

export type GrupoFiltro = Exclude<keyof FiltroPainel, 'de' | 'ate'>

export const ROTULO_GRUPO: Record<GrupoFiltro, string> = {
  contratos: 'Contrato',
  encarregados: 'Encarregado',
  tipos: 'Tipo de equipe',
  equipes: 'Equipe',
  servicos: 'Serviço',
  tiposDemanda: 'Tipo de demanda',
  locais: 'Rodovia'
}

const ORDEM: GrupoFiltro[] = [
  'contratos',
  'encarregados',
  'tipos',
  'equipes',
  'servicos',
  'tiposDemanda',
  'locais'
]

export type OpcoesFiltro = Record<GrupoFiltro, OpcaoFiltro[]>

const somarDias = (data: string, dias: number): string => {
  const d = new Date(`${data}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** Os atalhos do período, contados a partir de hoje. */
export function atalhosPeriodo(hoje: string): { rotulo: string; de: string; ate: string }[] {
  const mes = hoje.slice(0, 8) + '01'
  const mesPassadoFim = somarDias(mes, -1)
  return [
    { rotulo: 'Últimas 4 semanas', de: somarDias(hoje, -27), ate: hoje },
    { rotulo: 'Este mês', de: mes, ate: hoje },
    { rotulo: 'Mês passado', de: mesPassadoFim.slice(0, 8) + '01', ate: mesPassadoFim },
    { rotulo: 'Últimos 90 dias', de: somarDias(hoje, -89), ate: hoje }
  ]
}

function GrupoMarcar({
  rotulo,
  opcoes,
  marcados,
  aoMudar
}: {
  rotulo: string
  opcoes: OpcaoFiltro[]
  marcados: string[]
  aoMudar: (v: string[]) => void
}): ReactNode {
  const [busca, setBusca] = useState('')
  const visiveis = useMemo(() => {
    const q = busca.trim().toLocaleLowerCase('pt-BR')
    return q ? opcoes.filter((o) => o.rotulo.toLocaleLowerCase('pt-BR').includes(q)) : opcoes
  }, [opcoes, busca])
  if (!opcoes.length) return null
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className="flex w-full items-center justify-between text-sm font-medium text-text">
        <span>{rotulo}</span>
        {marcados.length ? (
          <button
            type="button"
            className="rounded text-xs font-semibold text-accent hover:underline"
            onClick={() => aoMudar([])}
          >
            Todos
          </button>
        ) : (
          <span className="text-xs text-text-muted">Todos</span>
        )}
      </legend>
      {opcoes.length > 8 ? (
        <div className="flex h-8 items-center gap-2 rounded border border-border-strong px-2">
          <Search size={12} className="shrink-0 text-text-dim" aria-hidden />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label={`Buscar ${rotulo.toLocaleLowerCase('pt-BR')}`}
            placeholder="Buscar"
            className="h-full w-full bg-transparent text-sm text-text outline-none placeholder:text-text-dim"
          />
        </div>
      ) : null}
      <div className="flex max-h-44 flex-col gap-0.5 overflow-y-auto">
        {visiveis.map((o) => (
          <label
            key={o.valor}
            className="flex min-h-7 cursor-pointer items-center gap-2 rounded px-1 text-sm text-text hover:bg-bg-hover"
          >
            <input
              type="checkbox"
              className="h-4 w-4 shrink-0 accent-[var(--accent)]"
              checked={marcados.includes(o.valor)}
              onChange={(e) =>
                aoMudar(
                  e.target.checked ? [...marcados, o.valor] : marcados.filter((x) => x !== o.valor)
                )
              }
            />
            <span className="truncate">{o.rotulo}</span>
          </label>
        ))}
        {!visiveis.length ? (
          <span className="px-1 text-xs text-text-muted">Nada com esse nome.</span>
        ) : null}
      </div>
    </fieldset>
  )
}

/**
 * O botão que abre o filtro e as etiquetas dos ativos. Outra tela da conserva usa o mesmo filtro com os seus atalhos
 * de período, o seu título e a sua regra de período (o erro aparece no campo "De"); grupo sem opção não aparece.
 */
export function FiltrosPainel({
  filtro,
  aoMudar,
  opcoes,
  hoje,
  atalhos: atalhosDaTela,
  titulo = 'Filtros do dashboard',
  erroDoPeriodo,
  chaveLargura = 'painel-conserva-filtros'
}: {
  filtro: FiltroPainel
  aoMudar: (f: FiltroPainel) => void
  opcoes: OpcoesFiltro
  hoje: string
  atalhos?: { rotulo: string; de: string; ate: string }[]
  titulo?: string
  erroDoPeriodo?: string
  chaveLargura?: string
}): ReactNode {
  const [aberto, setAberto] = useState(false)
  const ativos = ORDEM.reduce((n, g) => n + filtro[g].length, 0)
  const atalhos = atalhosDaTela ?? atalhosPeriodo(hoje)
  const atalho = atalhos.find((a) => a.de === filtro.de && a.ate === filtro.ate)
  const periodoTxt = atalho?.rotulo ?? `${dataBR(filtro.de)} a ${dataBR(filtro.ate)}`
  const rotuloDe = (g: GrupoFiltro, v: string): string =>
    opcoes[g].find((o) => o.valor === v)?.rotulo ?? '—'
  const erroPeriodo = filtro.de > filtro.ate ? 'O começo vem antes do fim.' : erroDoPeriodo

  return (
    <>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={titulo}>
        <Button
          size="sm"
          variant={ativos ? 'default' : 'secondary'}
          onClick={() => setAberto(true)}
          aria-haspopup="dialog"
        >
          <Filter size={12} /> Filtros{ativos ? ` (${ativos})` : ''}
        </Button>
        <span className="inline-flex h-7 items-center rounded border border-border bg-bg-panel px-2 text-sm text-text">
          {periodoTxt}
        </span>
        {ORDEM.flatMap((g) =>
          filtro[g].map((v) => (
            <span
              key={`${g}:${v}`}
              className="inline-flex h-7 items-center gap-1 rounded border border-accent-line bg-accent-glow pl-2 text-sm text-text"
            >
              <span className="text-text-muted">{ROTULO_GRUPO[g]}:</span>
              <span className="max-w-[14rem] truncate font-medium">{rotuloDe(g, v)}</span>
              <button
                type="button"
                aria-label={`Tirar o filtro ${ROTULO_GRUPO[g]} ${rotuloDe(g, v)}`}
                onClick={() => aoMudar({ ...filtro, [g]: filtro[g].filter((x) => x !== v) })}
                className="flex h-7 w-6 items-center justify-center rounded text-text-muted hover:text-text"
              >
                <X size={12} />
              </button>
            </span>
          ))
        )}
        {ativos ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => aoMudar({ ...filtro, ...Object.fromEntries(ORDEM.map((g) => [g, []])) })}
          >
            <X size={12} /> Limpar filtros
          </Button>
        ) : null}
      </div>

      <Sheet open={aberto} onOpenChange={setAberto} chaveLargura={chaveLargura}>
        <SheetHeader>
          <SheetTitle>{titulo}</SheetTitle>
        </SheetHeader>
        <SheetBody className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-text">Período</legend>
            <div className="flex flex-wrap gap-1.5">
              {atalhos.map((a) => (
                <button
                  key={a.rotulo}
                  type="button"
                  aria-pressed={atalho?.rotulo === a.rotulo}
                  onClick={() => aoMudar({ ...filtro, de: a.de, ate: a.ate })}
                  className={cn(
                    'h-7 rounded border px-2 text-sm',
                    atalho?.rotulo === a.rotulo
                      ? 'border-accent-line bg-accent-glow font-semibold text-accent'
                      : 'border-border-strong text-text hover:bg-bg-hover'
                  )}
                >
                  {a.rotulo}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Campo rotulo="De" erro={erroPeriodo}>
                <Input
                  type="date"
                  value={filtro.de}
                  max={hoje}
                  onChange={(e) => e.target.value && aoMudar({ ...filtro, de: e.target.value })}
                />
              </Campo>
              <Campo rotulo="Até">
                <Input
                  type="date"
                  value={filtro.ate}
                  onChange={(e) => e.target.value && aoMudar({ ...filtro, ate: e.target.value })}
                />
              </Campo>
            </div>
          </fieldset>
          {ORDEM.map((g) => (
            <GrupoMarcar
              key={g}
              rotulo={ROTULO_GRUPO[g]}
              opcoes={opcoes[g]}
              marcados={filtro[g]}
              aoMudar={(v) => aoMudar({ ...filtro, [g]: v })}
            />
          ))}
        </SheetBody>
        <SheetFooter className="justify-between">
          <span className="text-sm text-text-muted" role="status">
            {ativos
              ? `${contar(ativos, 'filtro ativo', 'filtros ativos')}.`
              : 'Sem filtro: a obra toda.'}
          </span>
          <Button size="sm" onClick={() => setAberto(false)}>
            Ver o resultado
          </Button>
        </SheetFooter>
      </Sheet>
    </>
  )
}
