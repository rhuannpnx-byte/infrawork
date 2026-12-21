/**
 * Organograma da obra de conserva: uma coluna por encarregado com os cartões das equipes dele. Clicar no encarregado
 * ou no cartão abre a ficha; "+ Equipe" cria a equipe já ligada ao encarregado da coluna.
 */
import { useState, type ReactNode } from 'react'
import { Plus, Smartphone, UserRound } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { ObraContrato } from '@/types/conserva'
import type { FrenteComServicos } from '../../hooks'
import type { EncarregadoOrg, EquipeOrg, Organograma as Org } from '../hooks'

interface Props {
  org: Org
  tipos: FrenteComServicos[]
  contratos: ObraContrato[]
  ro: boolean
  motivoRo?: string
  aoEditarEquipe: (q: EquipeOrg) => void
  aoNovaEquipe: (encarregadoId: string | null) => void
  aoEditarEncarregado: (e: EncarregadoOrg) => void
}

export function Organograma({
  org,
  tipos,
  contratos,
  ro,
  motivoRo,
  aoEditarEquipe,
  aoNovaEquipe,
  aoEditarEncarregado
}: Props): ReactNode {
  const [inativas, setInativas] = useState(false)
  const equipes = org.equipes.filter((q) => inativas || q.ativo)
  const colunas: { enc: EncarregadoOrg | null; equipes: EquipeOrg[] }[] = org.encarregados
    .filter((e) => e.ativo || equipes.some((q) => q.encarregado_id === e.id))
    .map((e) => ({ enc: e, equipes: equipes.filter((q) => q.encarregado_id === e.id) }))
    .sort((a, b) => b.equipes.length - a.equipes.length || a.enc!.nome.localeCompare(b.enc!.nome))
  const soltas = equipes.filter(
    (q) => !q.encarregado_id || !org.encarregados.some((e) => e.id === q.encarregado_id)
  )
  if (soltas.length) colunas.push({ enc: null, equipes: soltas })
  const tipoDe = (id: string | null): string => tipos.find((t) => t.id === id)?.nome ?? ''
  const contratoDe = (id: string | null): ObraContrato | undefined =>
    contratos.find((c) => c.id === id)
  // equipes em grupo: "No grupo Roçada mecanizada 01" ou "Grupo de 3 equipes"
  const grupoDe = (q: EquipeOrg): string | null => {
    const grupo = q.grupo_id ? org.equipes.find((g) => g.id === q.grupo_id) : null
    if (grupo) return `No grupo ${grupo.nome}`
    const n = org.equipes.filter((m) => m.grupo_id === q.id).length
    return n ? `Grupo de ${contar(n, 'equipe', 'equipes')}` : null
  }
  const nAtivas = org.equipes.filter((q) => q.ativo).length
  const nInativas = org.equipes.length - nAtivas

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-muted">
        <span>
          {contar(org.encarregados.filter((e) => e.ativo).length, 'encarregado', 'encarregados')} ·{' '}
          {contar(nAtivas, 'equipe ativa', 'equipes ativas')} ·{' '}
          {contar(contratos.filter((c) => c.ativo).length, 'contrato', 'contratos')}
        </span>
        {nInativas ? (
          <label className="flex items-center gap-2 text-text">
            <input
              type="checkbox"
              checked={inativas}
              onChange={(e) => setInativas(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Mostrar as {nInativas} inativas
          </label>
        ) : null}
      </div>
      <div className="flex items-start gap-3 overflow-x-auto pb-2">
        {colunas.map(({ enc, equipes: eqs }) => {
          const ctrs = [
            ...new Set(eqs.map((q) => contratoDe(q.contrato_id)?.numero).filter(Boolean))
          ]
          return (
            <section
              key={enc?.id ?? 'sem'}
              aria-label={enc ? `Encarregado ${enc.nome}` : 'Equipes sem encarregado'}
              className="flex w-64 shrink-0 flex-col rounded border border-border bg-bg-panel"
            >
              {enc ? (
                <button
                  type="button"
                  onClick={() => aoEditarEncarregado(enc)}
                  disabled={ro}
                  title={motivoRo}
                  aria-label={`Editar o encarregado ${enc.nome}`}
                  className="flex flex-col gap-0.5 rounded-t border-b border-border bg-bg-elevated px-3 py-2 text-left hover:bg-bg-hover disabled:cursor-default"
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-[0.04em] text-text">
                    <UserRound size={14} className="shrink-0 text-text-muted" aria-hidden />
                    <span className="truncate">{enc.nome}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
                    {contar(eqs.length, 'equipe', 'equipes')}
                    {ctrs.length ? ` · ${ctrs.join(', ')}` : ''}
                    {enc.user_id ? (
                      <span className="inline-flex items-center gap-0.5 text-success">
                        <Smartphone size={11} aria-hidden /> login
                      </span>
                    ) : (
                      <span className="text-text-dim">sem login</span>
                    )}
                    {!enc.ativo ? <Badge variant="warn">Inativo</Badge> : null}
                  </span>
                </button>
              ) : (
                <div className="rounded-t border-b border-border bg-warn/10 px-3 py-2">
                  <span className="text-sm font-semibold uppercase tracking-[0.04em] text-warn">
                    Sem encarregado
                  </span>
                  <span className="block text-xs text-text-muted">
                    Abra a equipe e escolha o encarregado.
                  </span>
                </div>
              )}
              <ul className="flex flex-col gap-2 p-2">
                {eqs.map((q) => {
                  const fiscais = org.fiscais.filter((f) => f.equipe_id === q.id)
                  const ct = contratoDe(q.contrato_id)
                  const falta = [!q.frente_id && 'tipo', !q.contrato_id && 'contrato'].filter(
                    Boolean
                  )
                  return (
                    <li key={q.id}>
                      <button
                        type="button"
                        onClick={() => aoEditarEquipe(q)}
                        aria-label={`Editar a equipe ${q.nome}`}
                        className={cn(
                          'flex w-full flex-col gap-0.5 rounded border border-border bg-bg px-2.5 py-2 text-left hover:border-accent/60 hover:bg-bg-hover',
                          !q.ativo && 'opacity-60'
                        )}
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="text-sm font-medium leading-tight text-text">
                            {q.nome}
                          </span>
                          {ct ? (
                            <Badge variant="outline" className="shrink-0 tabular">
                              {ct.numero}
                            </Badge>
                          ) : null}
                        </span>
                        {q.frente_id ? (
                          <span className="text-xs text-text-muted">{tipoDe(q.frente_id)}</span>
                        ) : null}
                        <span className="text-xs text-text-muted">
                          {fiscais.length === 0
                            ? 'Sem fiscal'
                            : fiscais.length === 1
                              ? `Fiscal ${fiscais[0].nome}`
                              : `${fiscais.length} fiscais`}
                          {q.base ? ` · ${q.base}` : ''}
                        </span>
                        {grupoDe(q) ? (
                          <span className="text-xs text-text-muted">{grupoDe(q)}</span>
                        ) : null}
                        <span className="flex flex-wrap items-center gap-1.5 text-xs">
                          {q.user_id ? (
                            <span className="inline-flex items-center gap-0.5 text-success">
                              <Smartphone size={11} aria-hidden /> login
                            </span>
                          ) : (
                            <span className="text-text-dim">sem login</span>
                          )}
                          {falta.length ? (
                            <span className="text-warn">sem {falta.join(' e ')}</span>
                          ) : null}
                          {!q.ativo ? <Badge variant="warn">Inativa</Badge> : null}
                        </span>
                      </button>
                    </li>
                  )
                })}
                {eqs.length === 0 ? (
                  <li className="px-1 py-2 text-xs text-text-muted">Nenhuma equipe ainda.</li>
                ) : null}
              </ul>
              {!ro ? (
                <div className="mt-auto border-t border-border p-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-center"
                    onClick={() => aoNovaEquipe(enc?.id ?? null)}
                    aria-label={enc ? `Nova equipe de ${enc.nome}` : 'Nova equipe'}
                  >
                    <Plus size={12} /> Equipe
                  </Button>
                </div>
              ) : null}
            </section>
          )
        })}
      </div>
    </div>
  )
}
