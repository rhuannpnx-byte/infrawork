import { useNavigate } from 'react-router-dom'
import { CheckCircle2, ChevronRight, Clock, Flag, Pencil, Share2, TriangleAlert } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { cn } from '@/lib/cn'
import { modoDaJornada, resumoDasEquipes, resumoDoEfetivo, type JornadaDoDia } from './regras'
import type { ModoDaJornada } from '@/types/jornada'

/** O que o cartão pede, conforme o tipo da equipe abre a jornada. */
const TEXTO_DO_MODO: Record<ModoDaJornada, string> = {
  padrao: 'Confirme o efetivo e tire a selfie da equipe.',
  zero: 'Informe quem veio hoje e tire a selfie da equipe.',
  automatica: 'Tire a selfie para abrir a jornada.',
}

const DA_ENTRADA = { origem: '/' }

/**
 * A abertura de jornada na tela inicial, antes da lista de tarefas. A conta da equipe vê a dela: enquanto não abre, o
 * cartão em destaque com "Abrir a jornada"; aberta, uma linha com a hora, o efetivo, "Compartilhar" e "Corrigir". A
 * conta do encarregado vê quantas equipes dele já abriram e a lista, com as que faltam primeiro. Não trava o resto.
 */
export function CartaoJornada({ lista, online }: { lista: JornadaDoDia[]; online: boolean }) {
  const navigate = useNavigate()
  if (!lista.length) return null
  const abrir = (j: JornadaDoDia, compartilhar = false) =>
    navigate(`/jornada/${j.equipe.equipe_id}`, { state: { ...DA_ENTRADA, compartilhar } })

  if (lista.length === 1) {
    const j = lista[0]!
    if (j.situacao === 'pendente' || j.situacao === 'recusada') {
      const recusada = j.situacao === 'recusada'
      return (
        <section
          aria-labelledby="jornada-titulo"
          className={cn(
            'rounded-md border p-4',
            recusada ? 'border-bad/60 bg-bad/10' : 'border-warn bg-warn/10',
          )}
          data-testid="cartao-jornada"
          data-situacao={j.situacao}
        >
          <div className="flex items-start gap-3">
            {recusada ? (
              <TriangleAlert className="mt-0.5 h-6 w-6 flex-shrink-0 text-bad" aria-hidden />
            ) : (
              <Flag className="mt-0.5 h-6 w-6 flex-shrink-0 text-warn" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <h2 id="jornada-titulo" className="text-sm font-bold uppercase tracking-[0.06em] text-on-surface">
                {recusada ? 'A jornada não foi aceita' : 'Abra a jornada de hoje'}
              </h2>
              <p className="mt-0.5 truncate text-base font-semibold text-on-surface">{j.equipe.nome}</p>
              <p className={cn('mt-0.5 text-sm', recusada ? 'text-bad' : 'text-on-surface-dim')}>
                {recusada ? j.recusa : TEXTO_DO_MODO[modoDaJornada(j.equipe)]}
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="lg"
            className="mt-3 w-full"
            onClick={() => abrir(j)}
            data-testid="abrir-jornada"
          >
            {recusada ? 'Corrigir a jornada' : 'Abrir a jornada'}
          </Button>
        </section>
      )
    }
    return (
      <section
        aria-label="Jornada de hoje"
        className="flex items-center gap-3 rounded-md border border-border bg-bg-panel px-3 py-2"
        data-testid="cartao-jornada"
        data-situacao={j.situacao}
      >
        {j.situacao === 'na_fila' ? (
          <Clock className="h-5 w-5 flex-shrink-0 text-warn" aria-hidden />
        ) : (
          <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-ok" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <p className="tabular truncate text-sm font-semibold text-on-surface">Jornada aberta às {j.hora}</p>
          <p className="tabular truncate text-xs text-on-surface-dim">
            {resumoDoEfetivo(j.efetivo ?? [])}
            {j.situacao === 'na_fila' ? (online ? ' · enviando' : ' · aguardando rede') : ''}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => abrir(j, true)}
          aria-label="Compartilhar a abertura de jornada"
          data-testid="compartilhar-jornada"
        >
          <Share2 className="h-5 w-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => abrir(j)}
          aria-label="Corrigir o efetivo de hoje"
          data-testid="corrigir-jornada"
        >
          <Pencil className="h-5 w-5" />
        </Button>
      </section>
    )
  }

  // a conta do encarregado: as equipes dele, as que faltam primeiro
  const ordem = { recusada: 0, pendente: 1, na_fila: 2, aberta: 3 } as const
  const ordenadas = [...lista].sort(
    (a, b) => ordem[a.situacao] - ordem[b.situacao] || a.equipe.nome.localeCompare(b.equipe.nome, 'pt-BR'),
  )
  const faltam = lista.some((j) => j.situacao === 'pendente' || j.situacao === 'recusada')
  return (
    <section
      aria-labelledby="jornada-titulo"
      className={cn('rounded-md border p-3', faltam ? 'border-warn bg-warn/10' : 'border-border bg-bg-panel')}
      data-testid="cartao-jornada"
      data-situacao={faltam ? 'pendente' : 'aberta'}
    >
      <div className="flex items-center gap-2">
        {faltam ? (
          <Flag className="h-5 w-5 flex-shrink-0 text-warn" aria-hidden />
        ) : (
          <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-ok" aria-hidden />
        )}
        <h2 id="jornada-titulo" className="text-sm font-bold uppercase tracking-[0.06em] text-on-surface">
          Abertura de jornada
        </h2>
        <p className="tabular ml-auto text-xs text-on-surface-dim" data-testid="resumo-jornada">
          {resumoDasEquipes(lista)}
        </p>
      </div>
      <ul className="mt-2 divide-y divide-border rounded-md border border-border bg-bg-base">
        {ordenadas.map((j) => (
          <li key={j.equipe.equipe_id}>
            <button
              type="button"
              onClick={() => abrir(j)}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
              data-testid="equipe-jornada"
              data-situacao={j.situacao}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-on-surface">{j.equipe.nome}</span>
                <span
                  className={cn(
                    'tabular block truncate text-xs',
                    j.situacao === 'recusada'
                      ? 'text-bad'
                      : j.situacao === 'pendente'
                        ? 'text-warn'
                        : 'text-on-surface-dim',
                  )}
                >
                  {j.situacao === 'pendente'
                    ? 'Falta abrir'
                    : j.situacao === 'recusada'
                      ? `Não aceita: ${j.recusa}`
                      : `Aberta às ${j.hora} · ${resumoDoEfetivo(j.efetivo ?? [])}${j.situacao === 'na_fila' ? ' · na fila' : ''}`}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 flex-shrink-0 text-on-surface-dim" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
