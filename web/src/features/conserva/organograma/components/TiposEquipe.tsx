/**
 * Tipos de equipe da conserva (a frente de serviço): o pacote de serviços, os recursos da equipe (a estrutura padrão:
 * mão de obra, equipamentos e materiais) e o desenho do lançamento.
 */
import { Fragment, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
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
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { formatNumber, parseNumero } from '@/lib/format/number'
import { numeroParaCampo } from '@/lib/mascara/numero'
import {
  ROTULO_FRENTE_EXECUTOR,
  rotuloFrenteExecutor,
  rotuloDiarioVinculo,
  rotuloFrenteLayout,
  rotuloModoMedicao
} from '@/lib/rotulos'
import { LAYOUTS } from '@/lib/xlsx/conserva/layouts'
import {
  FRENTE_LAYOUTS,
  JORNADA_MODOS,
  type FrenteExecutor,
  type FrenteLayout,
  type JornadaModo
} from '@/types/conserva'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'
import { DIARIO_VINCULOS, type DiarioVinculo } from '@/types/diario'
import { useExcluirFrente, type FrenteComServicos, type ServicoConserva } from '../../hooks'
import {
  CATEGORIAS_RECURSO,
  rotuloCategoria,
  useSalvarTipoEquipe,
  type CategoriaRecurso,
  type Organograma,
  type RecursoTipo
} from '../hooks'
import {
  BotaoListaTipo,
  ListaRecursosTipo,
  ListaServicosTipo,
  type ListaDoTipo
} from './ComposicaoTipo'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function SecaoTiposEquipe({
  obraId,
  ro,
  tipos,
  consulta,
  org,
  servicos
}: {
  obraId: string
  ro: boolean
  tipos: FrenteComServicos[]
  consulta: Parameters<typeof EstadoConsulta>[0]['consulta']
  org: Organograma | undefined
  servicos: ServicoConserva[]
}): ReactNode {
  const [dialogo, setDialogo] = useState<{ item: FrenteComServicos | null } | null>(null)
  const confirm = useConfirm()
  const excluir = useExcluirFrente()
  const [aberto, setAberto] = useState<{ id: string; lista: ListaDoTipo } | null>(null)
  const base = useId()
  const alternar = (id: string, lista: ListaDoTipo): void =>
    setAberto((x) => (x?.id === id && x.lista === lista ? null : { id, lista }))
  const motivoRo = ro ? 'Só quem planeja a obra altera a parametrização' : undefined

  return (
    <Secao
      titulo="Tipos de equipe"
      nota="O pacote de serviços e os recursos que toda equipe do tipo leva."
      semRecuo
      acoes={
        <Button size="sm" disabled={ro} title={motivoRo} onClick={() => setDialogo({ item: null })}>
          <Plus size={12} /> Novo tipo
        </Button>
      }
    >
      <EstadoConsulta
        consulta={consulta}
        oQue="os tipos de equipe"
        vazio={tipos.length === 0}
        textoVazio="Nenhum tipo de equipe ainda. Crie um por tipo (roçada mecanizada, capina química, multifuncional…)."
        className="px-4 pb-4"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className={CAB}>
                <th className="px-4 py-2 font-semibold">Tipo</th>
                <th className="px-2 py-2 font-semibold">Serviços e recursos</th>
                <th className="px-2 py-2 font-semibold">Lança por</th>
                <th className="px-2 py-2 text-right font-semibold">Equipes</th>
                <th className="w-24 px-2 py-2" aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {tipos.map((t) => {
                const rs = (org?.recursos ?? []).filter((r) => r.frente_id === t.id)
                const nEq = (org?.equipes ?? []).filter(
                  (q) => q.frente_id === t.id && q.ativo
                ).length
                const idLista = `${base}-${t.id}`
                const lista = aberto?.id === t.id ? aberto.lista : null
                return (
                  <Fragment key={t.id}>
                    <tr className="border-b border-border align-top last:border-b-0">
                      <td className="px-4 py-1.5 font-medium text-text">
                        {t.nome} {!t.ativa ? <Badge variant="warn">Inativo</Badge> : null}
                        <div
                          className="text-xs font-normal text-text-muted"
                          title={`Uso típico: ${LAYOUTS[t.layout].exemplo}`}
                        >
                          Planilha: {rotuloFrenteLayout(t.layout)}
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <BotaoListaTipo
                            rotulo="Serviços"
                            vazio="Nenhum serviço no pacote do tipo"
                            n={t.servicos.length}
                            aberta={lista === 'servicos'}
                            controla={`${idLista}-servicos`}
                            aoClicar={() => alternar(t.id, 'servicos')}
                          />
                          <BotaoListaTipo
                            rotulo="Recursos"
                            vazio="Nenhum recurso no tipo"
                            n={rs.length}
                            aberta={lista === 'recursos'}
                            controla={`${idLista}-recursos`}
                            aoClicar={() => alternar(t.id, 'recursos')}
                          />
                          {t.servicos.length === 0 ? (
                            <span className="text-xs text-warn">
                              Sem serviço: não aparece no lançamento
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-text-muted">
                        {rotuloFrenteExecutor(t.executor)}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular text-text-muted">{nEq}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right">
                        {!ro ? (
                          <>
                            <IconButton
                              size="sm"
                              variant="accent"
                              aria-label={`Editar o tipo ${t.nome}`}
                              onClick={() => setDialogo({ item: t })}
                            >
                              <Pencil size={14} />
                            </IconButton>
                            <IconButton
                              size="sm"
                              variant="danger"
                              aria-label={`Excluir o tipo ${t.nome}`}
                              onClick={() =>
                                void (async () => {
                                  if (
                                    !(await confirm({
                                      title: `Excluir o tipo ${t.nome}?`,
                                      description:
                                        'As equipes dele ficam sem tipo e os lançamentos dele ficam fora da planilha. Para parar de usar, desative o tipo.',
                                      confirmLabel: 'Excluir',
                                      variant: 'danger'
                                    }))
                                  )
                                    return
                                  try {
                                    await excluir.mutateAsync({ id: t.id })
                                    toast.success('Tipo de equipe excluído.')
                                  } catch (e) {
                                    toast.error(`Não foi possível excluir. ${(e as Error).message}`)
                                  }
                                })()
                              }
                            >
                              <Trash2 size={14} />
                            </IconButton>
                          </>
                        ) : null}
                      </td>
                    </tr>
                    {lista ? (
                      <tr className="border-b border-border bg-bg-elevated last:border-b-0">
                        <td colSpan={5} className="px-4 py-2.5">
                          {/* largura de leitura: a unidade fica perto do nome */}
                          <div className="max-w-3xl">
                            {lista === 'servicos' ? (
                              <ListaServicosTipo
                                tipo={t}
                                servicos={servicos}
                                id={`${idLista}-servicos`}
                              />
                            ) : (
                              <ListaRecursosTipo
                                tipo={t}
                                recursos={rs}
                                id={`${idLista}-recursos`}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </EstadoConsulta>
      {dialogo ? (
        <TipoEquipeDialog
          obraId={obraId}
          tipo={dialogo.item}
          recursos={(org?.recursos ?? []).filter((r) => r.frente_id === dialogo.item?.id)}
          servicos={servicos}
          proximaOrdem={Math.max(0, ...tipos.map((f) => f.ordem)) + 1}
          onClose={() => setDialogo(null)}
        />
      ) : null}
    </Secao>
  )
}

interface RecursoForm {
  categoria: CategoriaRecurso
  descricao: string
  quantidade: string
  vinculo: DiarioVinculo
}

const ROTULO_JORNADA_MODO: Record<JornadaModo, string> = {
  padrao: 'Vem com a composição (a equipe ajusta quem faltou)',
  zero: 'Começa em zero (a equipe informa quem veio)',
  automatica: 'Só a selfie (composição fixa)'
}
const DICA_JORNADA_MODO: Record<JornadaModo, string> = {
  padrao: 'Se ninguém faltou, a equipe só tira a selfie e salva.',
  zero: 'Nenhuma quantidade vem sugerida: a equipe conta e informa cada função e equipamento.',
  automatica:
    'Para a equipe de um operador com a máquina dele: o efetivo é sempre a composição abaixo, sem digitar nada.'
}

export function TipoEquipeDialog({
  obraId,
  tipo,
  recursos,
  servicos,
  proximaOrdem,
  onClose
}: {
  obraId: string
  tipo: FrenteComServicos | null
  recursos: RecursoTipo[]
  servicos: ServicoConserva[]
  proximaOrdem: number
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarTipoEquipe()
  const [nome, setNome] = useState(tipo?.nome ?? '')
  const [layout, setLayout] = useState<FrenteLayout>(tipo?.layout ?? 'contagem')
  const [executor, setExecutor] = useState<FrenteExecutor>(tipo?.executor ?? 'equipe')
  // a abertura de jornada é de quem tem a capacidade: sem ela o campo não aparece e nada é enviado
  const temJornada = !!useCapacidadesDoEscopo()?.jornada_equipes
  const [jornadaModo, setJornadaModo] = useState<JornadaModo>(tipo?.jornada_modo ?? 'padrao')
  const [ordem, setOrdem] = useState(String(tipo?.ordem ?? proximaOrdem))
  const [ativa, setAtiva] = useState(tipo?.ativa ?? true)
  const [escolhidos, setEscolhidos] = useState<{ item_orcamentario_id: string; rotulo: string }[]>(
    () =>
      tipo?.servicos.map((s) => ({
        item_orcamentario_id: s.item_orcamentario_id,
        rotulo: s.rotulo ?? ''
      })) ?? []
  )
  const [rec, setRec] = useState<RecursoForm[]>(() =>
    recursos.map((r) => ({
      categoria: r.categoria,
      descricao: r.descricao,
      quantidade: numeroParaCampo(r.quantidade, 3),
      vinculo: r.vinculo
    }))
  )
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  // o pacote que o tipo já tinha vem primeiro (a ordem fica a da abertura: marcar não faz a linha pular)
  const [noPacote] = useState(
    () => new Set(tipo?.servicos.map((s) => s.item_orcamentario_id) ?? [])
  )
  const listaServicos = useMemo(
    () => [
      ...servicos.filter((s) => noPacote.has(s.id)),
      ...servicos.filter((s) => !noPacote.has(s.id))
    ],
    [servicos, noPacote]
  )
  const marcado = (id: string): boolean => escolhidos.some((s) => s.item_orcamentario_id === id)
  const alternar = (id: string): void =>
    setEscolhidos((l) =>
      marcado(id)
        ? l.filter((s) => s.item_orcamentario_id !== id)
        : [...l, { item_orcamentario_id: id, rotulo: '' }]
    )

  const erros: Record<string, string> = {}
  if (!nome.trim()) erros.nome = 'Informe o nome do tipo de equipe.'
  rec.forEach((r, i) => {
    if (!r.descricao.trim()) erros[`rd_${i}`] = 'Informe o recurso.'
    const q = parseNumero(r.quantidade)
    if (q == null) erros[`rq_${i}`] = 'Informe a quantidade (zero vale).'
    else if (q < 0) erros[`rq_${i}`] = 'Não pode ser negativa.'
  })
  const e = (k: string): string | undefined => (tentou ? erros[k] : undefined)

  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        obra_id: obraId,
        tipo: {
          id: tipo?.id,
          nome: nome.trim(),
          layout,
          executor,
          ordem: Number(ordem) || 0,
          ativa,
          ...(temJornada ? { jornada_modo: jornadaModo } : {}),
          servicos: escolhidos.map((s) => ({
            item_orcamentario_id: s.item_orcamentario_id,
            rotulo: s.rotulo.trim() || null
          })),
          recursos: rec.map((r) => ({
            categoria: r.categoria,
            descricao: r.descricao.trim(),
            quantidade: parseNumero(r.quantidade) ?? 0,
            vinculo: r.categoria === 'mao_de_obra' ? r.vinculo : 'propria'
          }))
        }
      },
      {
        onSuccess: () => {
          toast.success(tipo ? 'Tipo de equipe salvo.' : 'Tipo de equipe criado.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o tipo de equipe. ${er.message}`)
      }
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate className="flex max-h-[88vh] flex-col">
        <DialogHeader>
          <DialogTitle>{tipo ? `Tipo de equipe ${tipo.nome}` : 'Novo tipo de equipe'}</DialogTitle>
          <DialogDescription>
            Toda equipe do tipo lança os serviços do pacote e leva os recursos da lista.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_6rem]">
            <Campo
              rotulo="Nome"
              obrigatorio
              erro={e('nome')}
              dica="Também é o nome da aba na planilha de produção."
            >
              <Input
                value={nome}
                onChange={(x) => setNome(x.target.value)}
                placeholder="Ex.: Roçada mecanizada"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Ordem">
              <Input
                mascara="inteiro"
                value={ordem}
                onChange={(x) => setOrdem(x.target.value)}
                className="text-right tabular"
              />
            </Campo>
          </div>

          <fieldset className="rounded border border-border">
            <legend className="px-2 text-sm font-medium text-text">Recursos da equipe</legend>
            <p className="px-3 pb-2 text-xs text-text-muted">
              {rec.length === 0
                ? 'A estrutura padrão da equipe: quantas pessoas de cada função, os equipamentos e os materiais.'
                : 'Quantidade zero é o item que a equipe usa só às vezes (a retroescavadeira no lugar da minicarregadeira, por exemplo): aparece na abertura de jornada para lançar no dia e não entra no diário enquanto ficar em zero.'}
            </p>
            {rec.length === 0 ? null : (
              <ul className="divide-y divide-border">
                {rec.map((r, i) => (
                  <li
                    key={i}
                    className="grid grid-cols-1 items-start gap-2 px-3 py-2 sm:grid-cols-[9rem_1fr_8rem_7rem_auto]"
                  >
                    <Campo rotulo="Categoria">
                      <Select
                        value={r.categoria}
                        onChange={(x) =>
                          setRec((l) =>
                            l.map((y, j) =>
                              j === i ? { ...y, categoria: x.target.value as CategoriaRecurso } : y
                            )
                          )
                        }
                      >
                        {CATEGORIAS_RECURSO.map((c) => (
                          <option key={c.valor} value={c.valor}>
                            {c.rotulo}
                          </option>
                        ))}
                      </Select>
                    </Campo>
                    <Campo rotulo={`Recurso ${i + 1}`} obrigatorio erro={e(`rd_${i}`)}>
                      <Input
                        value={r.descricao}
                        onChange={(x) =>
                          setRec((l) =>
                            l.map((y, j) => (j === i ? { ...y, descricao: x.target.value } : y))
                          )
                        }
                        placeholder={
                          r.categoria === 'mao_de_obra'
                            ? 'Ex.: Roçador'
                            : r.categoria === 'equipamento'
                              ? 'Ex.: Caminhão de apoio'
                              : 'Ex.: Herbicida'
                        }
                      />
                    </Campo>
                    {r.categoria === 'mao_de_obra' ? (
                      <Campo rotulo="Vínculo">
                        <Select
                          value={r.vinculo}
                          onChange={(x) =>
                            setRec((l) =>
                              l.map((y, j) =>
                                j === i ? { ...y, vinculo: x.target.value as DiarioVinculo } : y
                              )
                            )
                          }
                        >
                          {DIARIO_VINCULOS.map((v) => (
                            <option key={v} value={v}>
                              {rotuloDiarioVinculo(v)}
                            </option>
                          ))}
                        </Select>
                      </Campo>
                    ) : (
                      <span aria-hidden className="hidden sm:block" />
                    )}
                    <Campo rotulo="Quantidade" obrigatorio erro={e(`rq_${i}`)}>
                      <Input
                        mascara="decimal"
                        casas={3}
                        value={r.quantidade}
                        onChange={(x) =>
                          setRec((l) =>
                            l.map((y, j) => (j === i ? { ...y, quantidade: x.target.value } : y))
                          )
                        }
                        className="text-right tabular"
                      />
                    </Campo>
                    <IconButton
                      size="sm"
                      variant="danger"
                      aria-label={`Tirar o recurso ${r.descricao || i + 1}`}
                      className="mt-6"
                      onClick={() => setRec((l) => l.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
            <div className="px-3 pb-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setRec((l) => [
                    ...l,
                    {
                      categoria: l.at(-1)?.categoria ?? 'mao_de_obra',
                      descricao: '',
                      quantidade: '1',
                      vinculo: 'propria'
                    }
                  ])
                }
              >
                <Plus size={12} /> Recurso
              </Button>
            </div>
          </fieldset>

          <fieldset className="rounded border border-border">
            <legend className="px-2 text-sm font-medium text-text">Pacote de serviços</legend>
            {servicos.length === 0 ? (
              <p className="px-3 pb-3 text-sm text-text-muted">
                Cadastre os serviços antes, em Planejamento › Locais e serviços.
              </p>
            ) : (
              <ul className="max-h-64 divide-y divide-border overflow-y-auto">
                {listaServicos.map((s) => {
                  const esc = escolhidos.find((x) => x.item_orcamentario_id === s.id)
                  return (
                    <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-text">
                        <input
                          type="checkbox"
                          checked={!!esc}
                          onChange={() => alternar(s.id)}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                        <span className="truncate">{s.descricao}</span>
                        <span className="shrink-0 text-text-muted">
                          {s.unidade ?? ''} · {rotuloModoMedicao(s.modo_medicao)}
                        </span>
                      </label>
                      {esc ? (
                        <Input
                          value={esc.rotulo}
                          onChange={(x) =>
                            setEscolhidos((l) =>
                              l.map((y) =>
                                y.item_orcamentario_id === s.id
                                  ? { ...y, rotulo: x.target.value }
                                  : y
                              )
                            )
                          }
                          aria-label={`Nome de ${s.descricao} na planilha`}
                          placeholder="Nome na planilha (opcional)"
                          className="h-7 w-56"
                        />
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </fieldset>

          <Campo
            rotulo="Planilha de produção"
            dica={`As colunas da aba deste tipo na planilha. Uso típico: ${LAYOUTS[layout].exemplo}.`}
          >
            <Select value={layout} onChange={(x) => setLayout(x.target.value as FrenteLayout)}>
              {FRENTE_LAYOUTS.map((l) => (
                <option key={l} value={l}>
                  {rotuloFrenteLayout(l)} ({LAYOUTS[l].exemplo})
                </option>
              ))}
            </Select>
          </Campo>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium text-text">O lançamento escolhe</span>
              <Segmentado
                rotulo="O lançamento escolhe"
                valor={executor}
                aoMudar={setExecutor}
                opcoes={(['equipe', 'equipamento'] as FrenteExecutor[]).map((v) => ({
                  valor: v,
                  rotulo: ROTULO_FRENTE_EXECUTOR[v]
                }))}
              />
            </div>
            <label className="flex items-center gap-2 pb-1.5 text-sm text-text">
              <input
                type="checkbox"
                checked={ativa}
                onChange={(x) => setAtiva(x.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Tipo ativo
            </label>
          </div>
          {temJornada && (
            <Campo rotulo="Abertura de jornada no app" dica={DICA_JORNADA_MODO[jornadaModo]}>
              <Select
                value={jornadaModo}
                onChange={(x) => setJornadaModo(x.target.value as JornadaModo)}
                data-testid="tipo-jornada-modo"
              >
                {JORNADA_MODOS.map((m) => (
                  <option key={m} value={m}>
                    {ROTULO_JORNADA_MODO[m]}
                  </option>
                ))}
              </Select>
            </Campo>
          )}
          {rec.length ? (
            <p className="text-xs text-text-muted">
              {CATEGORIAS_RECURSO.map((c) => {
                const n = rec
                  .filter((r) => r.categoria === c.valor)
                  .reduce((s, r) => s + (parseNumero(r.quantidade) ?? 0), 0)
                return n ? `${rotuloCategoria(c.valor)}: ${formatNumber(n)}` : null
              })
                .filter(Boolean)
                .join(' · ')}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar tipo de equipe'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
