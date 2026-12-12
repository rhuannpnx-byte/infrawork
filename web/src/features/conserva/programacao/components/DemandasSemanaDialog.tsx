/**
 * "Programar as demandas pendentes": os itens de demanda pendentes com prazo até o domingo da semana (os vencidos
 * também) que ainda não estão na semana. Cada um vira um item com o local, o km e o lado da demanda (o banco copia) e
 * a frente escolhida (a da demanda, quando ela tem).
 */
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { EstadoConsulta } from '@/components/ui/estado'
import { Select } from '@/components/ui/select'
import { kmDoItem } from '@/features/conserva/demandas/resposta'
import { prazoBR } from '@/features/conserva/demandas/prazo'
import { cn } from '@/lib/utils'
import { contar } from '@/lib/rotulos'
import type { DemandaItemVista } from '@/types/demandas'
import { useSalvarProgramacao } from '../hooks'
import {
  demandasDaSemana,
  entradaDaDemanda,
  servicoDaDemandaNaFrente,
  servicosDaFrente,
  rotuloDemanda,
  rotuloEquipe,
  temOrganograma,
  type Cadastro
} from '../itens'
import { rotuloSemana, somarDias } from '../semana'

const CAB = 'px-2 py-1.5 text-left font-semibold'

export function DemandasSemanaDialog({
  obraId,
  semana,
  demandas,
  consulta,
  jaLigados,
  cad,
  onClose
}: {
  obraId: string
  semana: { id: string | null; inicio: string }
  demandas: readonly DemandaItemVista[]
  consulta: { isLoading: boolean; error: unknown; refetch?: () => unknown }
  /** os itens de demanda que já estão na semana */
  jaLigados: ReadonlySet<string>
  cad: Cadastro
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarProgramacao()
  const [agora] = useState(() => Date.now())
  const lista = useMemo(
    () => demandasDaSemana(demandas, somarDias(semana.inicio, 6), jaLigados, cad.locais, agora),
    [demandas, semana.inicio, jaLigados, cad.locais, agora]
  )
  const frentesAtivas = cad.frentes.filter((f) => f.ativa)
  // no organograma escolhe-se a equipe (o tipo sai dela); fora dele, a frente
  const org = temOrganograma(cad)
  const equipesOrg = cad.equipes.filter((q) => q.ativo !== false && !!q.frente_id)
  const [frente, setFrente] = useState<Record<string, string>>({})
  const [equipe, setEquipe] = useState<Record<string, string>>({})
  const equipeDe = (d: DemandaItemVista): string =>
    equipe[d.id] ?? (d.equipe_id && equipesOrg.some((q) => q.id === d.equipe_id) ? d.equipe_id : '')
  const [marcadas, setMarcadas] = useState<Set<string> | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const frenteDe = (d: DemandaItemVista): string =>
    org
      ? (equipesOrg.find((q) => q.id === equipeDe(d))?.frente_id ?? '')
      : (frente[d.id] ??
        (d.frente_id && frentesAtivas.some((f) => f.id === d.frente_id) ? d.frente_id : ''))
  // o serviço do item: o da demanda quando é do tipo da equipe; se não, o planejador escolhe
  const [servico, setServico] = useState<Record<string, string>>({})
  const temServicos = (cad.servicos?.length ?? 0) > 0
  const servicoDe = (d: DemandaItemVista): string => {
    const fr = frenteDe(d)
    const escolhido = servico[d.id]
    if (escolhido != null && servicosDaFrente(fr, cad).some((o) => o.id === escolhido))
      return escolhido
    return servicoDaDemandaNaFrente(d, fr, cad)
  }
  const podem = lista.filter((x) => !x.bloqueio)
  const sel = marcadas ?? new Set(podem.filter((x) => frenteDe(x.item)).map((x) => x.item.id))
  const marcar = (id: string): void =>
    setMarcadas(() => {
      const n = new Set(sel)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const semFrente = podem.filter((x) => sel.has(x.item.id) && !frenteDe(x.item))
  // no organograma o item da programação pede o serviço (o avanço do trecho é pela quantidade dele)
  const semServico = org
    ? podem.filter((x) => sel.has(x.item.id) && frenteDe(x.item) && !servicoDe(x.item))
    : []

  const programar = async (): Promise<void> => {
    setErro(null)
    if (semFrente.length) {
      setErro(
        `Escolha a ${org ? 'equipe' : 'frente'} de ${semFrente.map((x) => rotuloDemanda(x.item)).join(', ')}.`
      )
      return
    }
    if (semServico.length) {
      setErro(`Escolha o serviço de ${semServico.map((x) => rotuloDemanda(x.item)).join(', ')}.`)
      return
    }
    const itens = podem
      .filter((x) => sel.has(x.item.id))
      .map((x) =>
        entradaDaDemanda(
          x.item,
          frenteDe(x.item),
          cad.locais,
          org ? equipeDe(x.item) : undefined,
          servicoDe(x.item) || undefined
        )
      )
    if (!itens.length) return
    try {
      await salvar.mutateAsync({
        obra_id: obraId,
        dados: { ...(semana.id ? { id: semana.id } : { inicio: semana.inicio }), itens }
      })
      toast.success(`${contar(itens.length, 'demanda programada', 'demandas programadas')}.`)
      onClose()
    } catch (x) {
      setErro(`Não foi possível programar as demandas. ${(x as Error).message}`)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" disableDismiss={salvar.isPending}>
      <div className="flex max-h-[90vh] flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>Programar as demandas pendentes</DialogTitle>
          <DialogDescription>
            Itens de demanda abertos ou em atendimento com prazo até o domingo da semana de{' '}
            {rotuloSemana(semana.inicio)} (os vencidos também) que ainda não estão na programação. O
            item entra com o local, o km e o lado da demanda.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          <EstadoConsulta
            consulta={consulta}
            oQue="as demandas"
            vazio={lista.length === 0}
            textoVazio="Nenhum item de demanda pendente com prazo até o fim da semana fora da programação."
          >
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label="Demandas pendentes da semana"
            >
              <table
                className={cn('w-full text-sm', temServicos ? 'min-w-[980px]' : 'min-w-[760px]')}
                data-sem-ajuste
              >
                <thead className="border-b border-border bg-bg-elevated">
                  <tr className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                    <th className="w-9 px-2 py-1.5" aria-label="Programar" />
                    <th className={CAB}>Demanda</th>
                    <th className={CAB}>Onde</th>
                    <th className={CAB}>O quê</th>
                    <th className={CAB}>Prazo</th>
                    <th className={CAB}>{org ? 'Equipe' : 'Frente'}</th>
                    {temServicos ? <th className={CAB}>Serviço</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {lista.map(({ item: d, bloqueio, vencido }) => {
                    const k = kmDoItem(d, cad.locais).texto
                    const rot = rotuloDemanda(d)
                    return (
                      <tr key={d.id} className="border-b border-border align-top last:border-b-0">
                        <td className="px-2 py-1.5">
                          {bloqueio ? null : (
                            <input
                              type="checkbox"
                              checked={sel.has(d.id)}
                              onChange={() => marcar(d.id)}
                              aria-label={`Programar ${rot}`}
                              className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                            />
                          )}
                        </td>
                        <td className="px-2 py-1.5 font-medium text-text">{rot}</td>
                        <td className="px-2 py-1.5">
                          {d.trecho_nome ?? d.local_texto ?? '—'}
                          <span className="block text-xs text-text-muted tabular">
                            {[k ? `km ${k}` : null, d.lado_rotulo ?? d.lado_texto]
                              .filter(Boolean)
                              .join(' · ') || ' '}
                          </span>
                          {bloqueio ? (
                            <span className="block text-xs font-medium text-warn">{bloqueio}</span>
                          ) : null}
                        </td>
                        <td className="max-w-[16rem] px-2 py-1.5">
                          {[d.elemento, d.acao].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 tabular">
                          {prazoBR(d.prazo_efetivo)}
                          {vencido ? (
                            <Badge variant="danger" className="ml-1">
                              Vencido
                            </Badge>
                          ) : null}
                        </td>
                        <td className="px-2 py-1.5">
                          {org ? (
                            <Select
                              aria-label={`Equipe de ${rot}`}
                              value={equipeDe(d)}
                              disabled={!!bloqueio}
                              title={bloqueio ?? undefined}
                              aria-invalid={sel.has(d.id) && !frenteDe(d) ? true : undefined}
                              onChange={(e) => setEquipe((m) => ({ ...m, [d.id]: e.target.value }))}
                              className="h-7 min-w-[15rem]"
                            >
                              <option value="">Escolha a equipe</option>
                              {equipesOrg.map((q) => (
                                <option key={q.id} value={q.id}>
                                  {rotuloEquipe(q, cad)}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <Select
                              aria-label={`Frente de ${rot}`}
                              value={frenteDe(d)}
                              disabled={!!bloqueio}
                              title={bloqueio ?? undefined}
                              aria-invalid={sel.has(d.id) && !frenteDe(d) ? true : undefined}
                              onChange={(e) => setFrente((m) => ({ ...m, [d.id]: e.target.value }))}
                              className="h-7 min-w-[10rem]"
                            >
                              <option value="">Escolha a frente</option>
                              {frentesAtivas.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.nome}
                                </option>
                              ))}
                            </Select>
                          )}
                        </td>
                        {temServicos ? (
                          <td className="px-2 py-1.5">
                            <Select
                              aria-label={`Serviço de ${rot}`}
                              value={servicoDe(d)}
                              disabled={!!bloqueio || !frenteDe(d)}
                              title={
                                bloqueio ??
                                (frenteDe(d)
                                  ? undefined
                                  : `Escolha a ${org ? 'equipe' : 'frente'} antes`)
                              }
                              aria-invalid={
                                org && sel.has(d.id) && !!frenteDe(d) && !servicoDe(d)
                                  ? true
                                  : undefined
                              }
                              onChange={(e) =>
                                setServico((m) => ({ ...m, [d.id]: e.target.value }))
                              }
                              className="h-7 min-w-[13rem]"
                            >
                              <option value="">{org ? 'Escolha o serviço' : 'Sem serviço'}</option>
                              {servicosDaFrente(frenteDe(d), cad).map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.rotulo}
                                </option>
                              ))}
                            </Select>
                          </td>
                        ) : null}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </EstadoConsulta>
        </DialogBody>
        <DialogFooter className="shrink-0 flex-wrap justify-between">
          <span className="text-sm text-text-muted" role="status">
            {lista.length ? `${contar(sel.size, 'marcada', 'marcadas')} de ${lista.length}.` : ' '}
          </span>
          <span className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={salvar.isPending || sel.size === 0}
              title={sel.size === 0 ? 'Marque as demandas que entram na semana' : undefined}
              onClick={() => void programar()}
            >
              {salvar.isPending
                ? 'Programando…'
                : `Programar ${contar(sel.size, 'demanda', 'demandas')}`}
            </Button>
          </span>
        </DialogFooter>
      </div>
    </Dialog>
  )
}
