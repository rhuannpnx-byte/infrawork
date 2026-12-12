/**
 * A grade da semana por frente, no formato do centro de operação (executor, rodovia, km de → até, lados, dias, área,
 * interdição, observação), com o serviço do trecho, a demanda ligada, a execução (barra e "x de y" na unidade do
 * serviço, "x de y km" ou "n lançamentos") e o selo "hoje".
 * Cada frente tem a linha de título com o resumo dela e o atalho para acrescentar um item.
 */
import { Fragment, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Dropdown, DropdownItem, DropdownSeparator } from '@/components/ui/dropdown'
import { IconButton } from '@/components/ui/IconButton'
import { contar, rotuloDemandaItemSituacao } from '@/lib/rotulos'
import type { ProgramacaoFrenteResumo, ProgramacaoItemExecucao } from '@/types/programacao'
import { avancoTexto } from '../execucao'
import { programadoHoje, textoDosDias } from '../semana'
import { CelulaExecucao, descricaoDoItem, faixaDoItem } from './Execucao'

const CAB = 'whitespace-nowrap px-2 py-2 text-left font-semibold'

export interface GrupoFrente {
  frente_id: string
  frente_nome: string
  itens: ProgramacaoItemExecucao[]
}

/** Os itens agrupados por frente, na ordem da frente e do item. */
export function gruposPorFrente(itens: readonly ProgramacaoItemExecucao[]): GrupoFrente[] {
  const out: GrupoFrente[] = []
  const m = new Map<string, GrupoFrente>()
  for (const i of [...itens].sort(
    (a, b) =>
      a.frente_ordem - b.frente_ordem ||
      a.frente_nome.localeCompare(b.frente_nome, 'pt-BR') ||
      a.ordem - b.ordem ||
      a.created_at.localeCompare(b.created_at)
  )) {
    let g = m.get(i.frente_id)
    if (!g) {
      g = { frente_id: i.frente_id, frente_nome: i.frente_nome, itens: [] }
      m.set(i.frente_id, g)
      out.push(g)
    }
    g.itens.push(i)
  }
  return out
}

/** "42% · 1 de 3 concluídos · 7 lançamentos" (o avanço médio dos trechos da frente). */
export function resumoDaFrente(f: ProgramacaoFrenteResumo | undefined): string | null {
  if (!f) return null
  const partes: string[] = []
  if (f.avanco_percentual != null) partes.push(avancoTexto(f.avanco_percentual))
  if (f.itens) partes.push(`${f.itens_concluidos} de ${contar(f.itens, 'concluído', 'concluídos')}`)
  partes.push(contar(f.lancamentos, 'lançamento', 'lançamentos'))
  return partes.join(' · ')
}

export function GradeProgramacao({
  itens,
  frentes,
  inicio,
  hoje,
  futura,
  editavel,
  motivoTravado,
  organograma,
  aoNovo,
  aoEditar,
  aoExcluir,
  aoMover,
  aoVerExecucao
}: {
  itens: readonly ProgramacaoItemExecucao[]
  frentes: readonly ProgramacaoFrenteResumo[]
  inicio: string
  hoje: string
  /** "07/12" quando a semana ainda não começou */
  futura: string | null
  editavel: boolean
  /** por que não dá para editar (semana enviada, sem permissão) */
  motivoTravado?: string
  /** a obra distribui o trabalho pelo organograma: o item sem serviço fica marcado */
  organograma?: boolean
  aoNovo: (frenteId: string) => void
  aoEditar: (i: ProgramacaoItemExecucao) => void
  aoExcluir: (i: ProgramacaoItemExecucao) => void
  aoMover: (grupo: GrupoFrente, de: number, para: number) => void
  aoVerExecucao: (i: ProgramacaoItemExecucao) => void
}): ReactNode {
  const grupos = gruposPorFrente(itens)
  return (
    <div
      className="overflow-x-auto"
      tabIndex={0}
      role="region"
      aria-label="Programação da semana por frente"
    >
      <table className="w-full min-w-[1320px] border-collapse text-sm" data-sem-ajuste>
        <thead className="border-b border-border bg-bg-elevated">
          <tr className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
            <th className={CAB}>Executor</th>
            <th className={CAB}>Serviço</th>
            <th className={CAB}>Rodovia</th>
            <th className={CAB}>Km</th>
            <th className={CAB}>Lados</th>
            <th className={CAB}>Dias</th>
            <th className={CAB}>Área</th>
            <th className={CAB}>Interdição</th>
            <th className={CAB}>Obs.</th>
            <th className={CAB}>Demanda</th>
            <th className={CAB}>Execução</th>
            <th className="w-20 px-2 py-2" aria-label="Ações" />
          </tr>
        </thead>
        <tbody>
          {grupos.map((g) => {
            const resumo = resumoDaFrente(frentes.find((f) => f.frente_id === g.frente_id))
            return (
              <Fragment key={g.frente_id}>
                <tr className="border-b border-border bg-bg-elevated">
                  <th scope="colgroup" colSpan={11} className="px-2 py-1.5 text-left font-normal">
                    <span className="text-sm font-semibold uppercase tracking-[0.04em] text-text">
                      {g.frente_nome}
                    </span>
                    <span className="ml-2 text-xs text-text-muted tabular">
                      {contar(g.itens.length, 'trecho', 'trechos')}
                      {resumo && !futura ? ` · ${resumo}` : ''}
                    </span>
                  </th>
                  <td className="px-2 py-1 text-right">
                    <IconButton
                      size="sm"
                      variant="accent"
                      aria-label={`Acrescentar item em ${g.frente_nome}`}
                      disabled={!editavel}
                      title={editavel ? undefined : motivoTravado}
                      onClick={() => aoNovo(g.frente_id)}
                    >
                      <Plus size={14} />
                    </IconButton>
                  </td>
                </tr>
                {g.itens.map((i, k) => {
                  const hojeSim = programadoHoje(i, inicio, hoje)
                  const rot = descricaoDoItem(i)
                  return (
                    <tr key={i.id} className="border-b border-border align-top hover:bg-bg-hover">
                      <td className="px-2 py-1.5">
                        <span className="font-medium text-text">
                          {i.executor_nome ?? 'Frente toda'}
                        </span>
                        {i.equipamento_apelido && i.equipe_nome ? (
                          <span className="block text-xs text-text-muted">{i.equipe_nome}</span>
                        ) : null}
                        {i.absorvido_de ? (
                          <Badge
                            variant="warn"
                            className="mt-0.5 flex w-fit"
                            title="A semana anterior não executou este trecho: ele veio para esta"
                          >
                            Da semana anterior
                          </Badge>
                        ) : null}
                      </td>
                      <td className="max-w-[14rem] px-2 py-1.5">
                        {i.servico_nome ? (
                          <span className="line-clamp-2" title={i.servico_nome}>
                            {i.servico_nome}
                          </span>
                        ) : organograma ? (
                          <Badge
                            variant="warn"
                            title="Item anterior à programação por serviço: edite e escolha o serviço que a equipe lança no trecho"
                          >
                            Sem serviço
                          </Badge>
                        ) : (
                          <span className="text-text-dim">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5">{i.trecho_nome}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 tabular">{faixaDoItem(i)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{i.lados_texto ?? '—'}</td>
                      <td className="px-2 py-1.5">
                        <span className="flex flex-wrap items-center gap-1">
                          <span className="whitespace-nowrap">{textoDosDias(i.dias)}</span>
                          {hojeSim ? (
                            <Badge variant="accent" title="Programado para hoje">
                              Hoje
                            </Badge>
                          ) : null}
                        </span>
                      </td>
                      <td className="px-2 py-1.5">{i.area}</td>
                      <td className="px-2 py-1.5">
                        {i.interdicao ?? <span className="text-text-dim">—</span>}
                      </td>
                      <td className="max-w-[14rem] px-2 py-1.5">
                        <span className="line-clamp-2" title={i.obs ?? undefined}>
                          {i.obs ?? <span className="text-text-dim">—</span>}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5">
                        {i.demanda_item_id ? (
                          <>
                            <span className="text-text">
                              {i.demanda_tipo} {i.demanda_numero}
                            </span>
                            {i.demanda_situacao ? (
                              <span className="block text-xs text-text-muted">
                                {rotuloDemandaItemSituacao(i.demanda_situacao)}
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-text-dim">—</span>
                        )}
                      </td>
                      <td className="px-2 py-1">
                        <CelulaExecucao
                          item={i}
                          futura={futura}
                          aoAbrir={futura ? undefined : () => aoVerExecucao(i)}
                        />
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 text-right">
                        <IconButton
                          size="sm"
                          variant="accent"
                          aria-label={`Editar ${rot}`}
                          disabled={!editavel}
                          title={editavel ? undefined : motivoTravado}
                          onClick={() => aoEditar(i)}
                        >
                          <Pencil size={14} />
                        </IconButton>
                        <Dropdown
                          align="end"
                          trigger={
                            <IconButton size="sm" aria-label={`Mais ações de ${rot}`}>
                              <MoreHorizontal size={14} />
                            </IconButton>
                          }
                        >
                          <DropdownItem
                            disabled={!editavel || k === 0}
                            title={
                              !editavel
                                ? motivoTravado
                                : k === 0
                                  ? 'Já é o primeiro da frente'
                                  : undefined
                            }
                            onClick={() => aoMover(g, k, k - 1)}
                          >
                            <ArrowUp size={14} aria-hidden /> Subir
                          </DropdownItem>
                          <DropdownItem
                            disabled={!editavel || k === g.itens.length - 1}
                            title={
                              !editavel
                                ? motivoTravado
                                : k === g.itens.length - 1
                                  ? 'Já é o último da frente'
                                  : undefined
                            }
                            onClick={() => aoMover(g, k, k + 1)}
                          >
                            <ArrowDown size={14} aria-hidden /> Descer
                          </DropdownItem>
                          {futura ? null : (
                            <DropdownItem onClick={() => aoVerExecucao(i)}>
                              Ver os lançamentos
                            </DropdownItem>
                          )}
                          <DropdownSeparator />
                          <DropdownItem
                            variant="danger"
                            disabled={!editavel}
                            title={editavel ? undefined : motivoTravado}
                            onClick={() => aoExcluir(i)}
                          >
                            <Trash2 size={14} aria-hidden /> Excluir o item
                          </DropdownItem>
                        </Dropdown>
                      </td>
                    </tr>
                  )
                })}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
