/**
 * "Sugerir a partir de onde cada um parou": a sugestão do banco (`programacao_sugerir`, não grava) por executor, com
 * onde parou, o sentido, a média diária das 2 semanas antes e a proposta do próximo trecho. O usuário marca as que
 * quer e elas entram como itens da semana; as sem proposta dizem o motivo.
 */
import { Fragment, useMemo, useState, type ReactNode } from 'react'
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
import { dataBR, diaMesBR } from '@/lib/format/local-date'
import { contar, rotuloSentidoAvanco, rotuloSentidoOrigem } from '@/lib/rotulos'
import type { ProgramacaoSugestao } from '@/types/programacao'
import { useSalvarProgramacao, useSugestoes } from '../hooks'
import { entradaDaSugestao, explicarMotivo, marcadasDeInicio } from '../itens'
import { km } from '../execucao'
import { rotuloSemana, textoDosDias } from '../semana'
import { kmTexto } from './Execucao'

const CAB = 'px-2 py-1.5 text-left font-semibold'

export function SugestoesDialog({
  obraId,
  semana,
  onClose
}: {
  obraId: string
  semana: { id: string | null; inicio: string }
  onClose: () => void
}): ReactNode {
  const sug = useSugestoes(obraId, semana.inicio, true)
  const salvar = useSalvarProgramacao()
  const [marcadas, setMarcadas] = useState<Set<number> | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const lista = useMemo(() => sug.data?.sugestoes ?? [], [sug.data])
  const sel = marcadas ?? marcadasDeInicio(lista)
  const porFrente = useMemo(() => {
    const m = new Map<string, { nome: string; itens: { s: ProgramacaoSugestao; k: number }[] }>()
    lista.forEach((s, k) => {
      const g = m.get(s.frente_id) ?? { nome: s.frente_nome, itens: [] }
      g.itens.push({ s, k })
      m.set(s.frente_id, g)
    })
    return [...m.values()]
  }, [lista])
  const marcar = (k: number): void =>
    setMarcadas(() => {
      const n = new Set(sel)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })
  const comProposta = lista.filter((s) => s.proposta).length

  const programar = async (): Promise<void> => {
    setErro(null)
    const itens = [...sel]
      .sort((a, b) => a - b)
      .map((k) => entradaDaSugestao(lista[k]!))
      .filter((x) => !!x)
    if (!itens.length) return
    try {
      await salvar.mutateAsync({
        obra_id: obraId,
        dados: { ...(semana.id ? { id: semana.id } : { inicio: semana.inicio }), itens }
      })
      toast.success(`${contar(itens.length, 'item acrescentado', 'itens acrescentados')} à semana.`)
      onClose()
    } catch (x) {
      setErro(`Não foi possível programar as sugestões. ${(x as Error).message}`)
    }
  }

  const d = sug.data
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" disableDismiss={salvar.isPending}>
      <div className="flex max-h-[90vh] flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>Sugerir a partir de onde cada um parou</DialogTitle>
          <DialogDescription>
            Semana de {rotuloSemana(semana.inicio)}. Para cada executor que lançou na frente nos
            últimos 60 dias: onde parou, o sentido em que vinha e a média diária
            {d
              ? ` de ${dataBR(d.janela.de)} a ${dataBR(d.janela.ate)}`
              : ' das 2 semanas anteriores'}
            . A proposta segue de onde parou, no mesmo sentido, com a média vezes os dias de
            trabalho da semana
            {d ? ` (${textoDosDias(d.dias_uteis).toLowerCase()}, pelo calendário da obra)` : ''}.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          <EstadoConsulta
            consulta={sug}
            oQue="a sugestão"
            vazio={lista.length === 0}
            textoVazio="Nenhum executor lançou produção com km nas frentes ativas nos últimos 60 dias: não há de onde partir."
          >
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label="Sugestões por executor"
            >
              <table className="w-full min-w-[860px] text-sm" data-sem-ajuste>
                <thead className="border-b border-border bg-bg-elevated">
                  <tr className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                    <th className="w-9 px-2 py-1.5" aria-label="Programar" />
                    <th className={CAB}>Executor</th>
                    <th className={CAB}>Local e lados</th>
                    <th className={CAB}>Onde parou</th>
                    <th className={CAB}>Sentido</th>
                    <th className={CAB}>Média diária</th>
                    <th className={CAB}>Proposta</th>
                  </tr>
                </thead>
                <tbody>
                  {porFrente.map((g) => (
                    <Fragment key={g.nome}>
                      <tr className="border-b border-border">
                        <th
                          colSpan={7}
                          scope="colgroup"
                          className="bg-bg-elevated px-2 py-1.5 text-left text-sm font-semibold text-text"
                        >
                          {g.nome}
                        </th>
                      </tr>
                      {g.itens.map(({ s, k }) => {
                        const ex = s.equipamento_apelido ?? s.equipe_nome ?? '—'
                        const p = s.proposta
                        return (
                          <tr key={k} className="border-b border-border align-top last:border-b-0">
                            <td className="px-2 py-1.5">
                              {p ? (
                                <input
                                  type="checkbox"
                                  checked={sel.has(k)}
                                  onChange={() => marcar(k)}
                                  aria-label={`Programar ${ex} em ${s.trecho_nome} ${s.lados_texto ?? ''}`.trim()}
                                  className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                                />
                              ) : null}
                            </td>
                            <td className="px-2 py-1.5">
                              <span className="font-medium text-text">{ex}</span>
                              {s.equipamento_apelido && s.equipe_nome ? (
                                <span className="block text-xs text-text-muted">
                                  {s.equipe_nome}
                                </span>
                              ) : null}
                            </td>
                            <td className="px-2 py-1.5">
                              {s.trecho_nome}
                              <span className="block text-xs text-text-muted">
                                {s.lados_texto ?? 'Sem lado'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-2 py-1.5 tabular">
                              km {kmTexto(s.onde_parou.km)}
                              <span className="block text-xs text-text-muted">
                                em {diaMesBR(s.onde_parou.data)}
                              </span>
                            </td>
                            <td className="px-2 py-1.5">
                              {rotuloSentidoAvanco(s.sentido)}
                              <span className="block text-xs text-text-muted">
                                {rotuloSentidoOrigem(s.sentido_origem)}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-2 py-1.5 tabular">
                              {s.media_diaria_m != null ? `${km(s.media_diaria_m)} km/dia` : '—'}
                              <span className="block text-xs text-text-muted">
                                {contar(
                                  s.dias_trabalhados ?? 0,
                                  'dia trabalhado',
                                  'dias trabalhados'
                                )}
                              </span>
                            </td>
                            <td className="max-w-[18rem] px-2 py-1.5">
                              {p ? (
                                <>
                                  <span className="tabular text-text">
                                    km {kmTexto(p.km_inicial)} → {kmTexto(p.km_final)} (
                                    {km(p.extensao_m)} km)
                                  </span>
                                  <span className="flex flex-wrap items-center gap-1 pt-0.5 text-xs text-text-muted">
                                    {textoDosDias(p.dias)}
                                    {p.limitado_pelo_fim ? (
                                      <Badge
                                        variant="warn"
                                        title="A média vezes os dias passaria do fim do local"
                                      >
                                        Até o fim do local
                                      </Badge>
                                    ) : null}
                                    {s.ja_programado ? (
                                      <Badge
                                        variant="outline"
                                        title="A semana já tem item desta frente, executor e local"
                                      >
                                        Já na semana
                                      </Badge>
                                    ) : null}
                                  </span>
                                </>
                              ) : (
                                <span className="text-xs text-text-muted">
                                  {d ? explicarMotivo(s, d.janela) : null}
                                </span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </EstadoConsulta>
        </DialogBody>
        <DialogFooter className="shrink-0 flex-wrap justify-between">
          <span className="text-sm text-text-muted" role="status">
            {lista.length
              ? `${contar(comProposta, 'sugestão com proposta', 'sugestões com proposta')} de ${lista.length}; ${contar(sel.size, 'marcada', 'marcadas')}.`
              : ' '}
          </span>
          <span className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={salvar.isPending || sel.size === 0}
              title={sel.size === 0 ? 'Marque as sugestões que entram na semana' : undefined}
              onClick={() => void programar()}
            >
              {salvar.isPending
                ? 'Programando…'
                : `Programar ${contar(sel.size, 'sugestão', 'sugestões')}`}
            </Button>
          </span>
        </DialogFooter>
      </div>
    </Dialog>
  )
}
