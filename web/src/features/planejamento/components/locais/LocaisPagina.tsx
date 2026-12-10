/**
 * Locais da obra (as "locations" do DynaRoad): eixos com estaqueamento (mapa opcional) e áreas sem estacas, cada um
 * com a sua planilha de quantidades por serviço. É daqui que as tarefas tiram posição e quantidade.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  ClipboardList,
  Download,
  Map as MapIcon,
  MapPinned,
  Pencil,
  Plus,
  Signpost,
  Trash2,
  Upload
} from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { Button } from '@/components/ui/button'
import { Carregando, ErroConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Popover } from '@/components/ui/popover'
import { Secao } from '@/components/ui/secao'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { CadeiaTravaBanner } from '@/features/orcamento/components/CadeiaTravaBanner'
import { useObra } from '@/features/gerencial/hooks'
import { useModalidadeObra, useServicosConserva } from '@/features/conserva/hooks'
import { SecaoServicos } from '@/features/conserva/components/SecaoServicos'
import { useMemoriaObra } from '@/features/conserva/mapa/hooks'
import {
  MemoriaPorKmDialog,
  SecaoMemoria,
  localMemoria
} from '@/features/conserva/mapa/components/SecaoMemoria'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { usePermissao } from '@/hooks/usePermissao'
import { downloadBlob, nomeComStamp } from '@/lib/files/download'
import { formatNumber } from '@/lib/format'
import { gerarPlanilhaQuantidades } from '@/lib/quantidades/boq-xlsx'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { TRECHO_CORES_PADRAO, type ObraTrecho } from '@/types/gerencial'
import {
  fetchTemplateAtual,
  useDeleteTrecho,
  useObraTrechos,
  useUpdateTrecho
} from '../../hooks/trechos'
import {
  useAgrupadoresTrecho,
  useExcluirQuantidadesTrechos,
  useQuantidadesNasTarefas,
  useQuantidadesResumo
} from '../../hooks/quantidades'
import type { ResumoQuantidadesLocal } from '../../lib/quantidades-leitura'
import { useCadeiaTrava } from '../../hooks/planejamentos'
import { QuantidadesPorLocal } from './QuantidadesPorLocal'
import { usePlanejamentoAtivo } from '../../hooks/planejamentos'
import {
  comprimentoEfetivo,
  estacaFinalTexto,
  estacaInicialTexto,
  rotuloUnidadeTrecho,
  segmentosDoTemplate,
  temGeometria
} from '../../lib/trecho'
import { EixoDialog } from '../../modals/EixoDialog'
import { ImportarKmlTrechoDialog } from '../../modals/ImportarKmlTrechoDialog'
import { VisualizarMapaTrechoDialog } from '../../modals/VisualizarMapaTrechoDialog'
import { QuantidadesTrechoDialog } from '../../modals/QuantidadesTrechoDialog'
import { QuantidadesNasTarefasDialog } from '../../modals/QuantidadesNasTarefasDialog'
import { ImportarQuantidadesDialog } from '../../modals/ImportarQuantidadesDialog'
import { MapaAreaDialog } from '../../modals/MapaAreaDialog'
import { LadosMarcosDialog } from '../../modals/LadosMarcosDialog'

const CABECALHO =
  'border-y border-border bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
// botão de célula: abre a edição das estacas, do mapa ou das quantidades
const BOTAO_CELULA =
  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded border px-2 text-xs text-text transition-colors hover:border-border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50'

export function LocaisPagina(): ReactNode {
  const scope = useCurrentScope()
  const obraId = scope.obraId!
  const readOnly = !usePermissao('planejamento').edita
  // obra de conserva: "Locais e serviços", com a memória de quantidades no lugar das quantidades por serviço e o
  // cadastro único dos serviços
  const modalidade = useModalidadeObra(obraId)
  const conserva = modalidade.data === 'conserva'
  const memoria = useMemoriaObra(conserva ? obraId : null)
  const servicosConserva = useServicosConserva(conserva ? obraId : null)
  const [importarMemoria, setImportarMemoria] = useState(false)
  const [memoriaDe, setMemoriaDe] = useState<ObraTrecho | null>(null)
  // por local: a área da memória (a geral, a do diagrama; sem ela, a do primeiro serviço) e qual delas abrir por km
  const memoriaPorLocal = useMemo(() => {
    const escolha = new Map<string, string | null>()
    for (const x of memoria.data ?? [])
      if (!escolha.has(x.trecho_id) || x.item_orcamentario_id === null)
        escolha.set(x.trecho_id, x.item_orcamentario_id)
    const m = new Map<string, { item: string | null; area: number }>()
    for (const x of memoria.data ?? []) {
      const item = escolha.get(x.trecho_id) ?? null
      if (x.item_orcamentario_id !== item) continue
      const g = m.get(x.trecho_id) ?? { item, area: 0 }
      g.area += x.area_m2
      m.set(x.trecho_id, g)
    }
    return m
  }, [memoria.data])
  const { data: trechos = [], isPending, error, refetch } = useObraTrechos(obraId)
  const { data: obra } = useObra(obraId)
  const { data: agrupadores = [] } = useAgrupadoresTrecho(obraId)
  // versão, contagens e total por serviço de cada local; as faixas só vêm ao abrir um local ou exportar
  const { data: resumo, isPending: resumoPendente } = useQuantidadesResumo(obraId)
  const totaisPorLocal = useMemo(
    () => new Map([...(resumo ?? [])].map(([id, r]) => [id, r.totais])),
    [resumo]
  )
  const qc = useQueryClient()
  // local sem grade: a quantidade pode estar só nas tarefas do plano (cronograma importado ou digitado)
  const { data: plano } = usePlanejamentoAtivo(obraId)
  const { data: nasTarefas } = useQuantidadesNasTarefas(plano?.id)
  const [tarefasDe, setTarefasDe] = useState<ObraTrecho | null>(null)
  const confirm = useConfirm()
  const [novo, setNovo] = useState<null | 'eixo' | 'area'>(null)
  const [editar, setEditar] = useState<ObraTrecho | null>(null)
  const [importar, setImportar] = useState(false)
  const [quantidadesDe, setQuantidadesDe] = useState<ObraTrecho | null>(null)
  const [exportando, setExportando] = useState(false)
  const { data: trava } = useCadeiaTrava(obraId)
  const excluirQtd = useExcluirQuantidadesTrechos()
  const comQuantidades = trechos.filter((t) => (resumo?.get(t.id)?.faixas ?? 0) > 0)

  const excluirQuantidades = async (): Promise<void> => {
    const ok = await confirm({
      title: `Excluir as quantidades de ${contar(comQuantidades.length, 'local', 'locais')}?`,
      description:
        `${comQuantidades.map((t) => t.nome).join(', ')}. ` +
        'Sem volta. Saem as quantidades e todas as versões guardadas. As tarefas do plano em edição que tiram a ' +
        'quantidade destes locais ficam com zero até você importar de novo.',
      confirmLabel: 'Excluir quantidades',
      variant: 'danger'
    })
    if (!ok) return
    try {
      const r = await excluirQtd.mutateAsync({ trecho_ids: comQuantidades.map((t) => t.id) })
      toast.success(
        `Quantidades excluídas de ${contar(r.locais, 'local', 'locais')}. Já pode importar de novo.`
      )
    } catch (e) {
      toast.error(`Não foi possível excluir as quantidades. ${(e as Error).message}`)
    }
  }

  const eixos = trechos.filter((t) => t.tipo === 'eixo')
  const areas = trechos.filter((t) => t.tipo === 'area')
  const proxOrdem = trechos.length ? Math.max(...trechos.map((t) => t.ordem)) + 1 : 0
  const obraNome = obra?.nome ?? scope.obra?.nome ?? ''

  const exportar = async (): Promise<void> => {
    if (agrupadores.length === 0) {
      toast.error('O orçamento ainda não tem serviços para levar à planilha.')
      return
    }
    if (trechos.length === 0) {
      toast.error('Crie ao menos um local antes de exportar.')
      return
    }
    setExportando(true)
    try {
      // as faixas e os valores de cada local com quantidades (uma chamada por local)
      const templates = new Map(
        await Promise.all(
          comQuantidades.map(
            async (t) =>
              [
                t.id,
                await qc.fetchQuery({
                  queryKey: ['quantidades', 'template-atual', t.id],
                  queryFn: () => fetchTemplateAtual(t.id)
                })
              ] as const
          )
        )
      )
      const usados = new Set<string>()
      templates.forEach((tpl) => tpl?.colunas.forEach((c) => usados.add(c.item_orcamentario_id)))
      const servicos = (
        usados.size ? agrupadores.filter((a) => usados.has(a.id)) : agrupadores
      ).map((a) => ({ id: a.id, codigo: a.codigo, descricao: a.descricao, unidade: a.unidade }))
      const blob = await gerarPlanilhaQuantidades({
        obraNome,
        servicos,
        locais: trechos.map((t) => ({
          nome: t.nome,
          tipo: t.tipo,
          segmentos: segmentosDoTemplate(templates.get(t.id))
        }))
      })
      downloadBlob(blob, nomeComStamp(`quantidades-${obra?.codigo ?? 'obra'}`, 'xlsx'))
    } catch (e) {
      toast.error(`Não foi possível gerar a planilha de quantidades. ${(e as Error).message}`)
    } finally {
      setExportando(false)
    }
  }

  if (modalidade.isPending) return <Carregando texto="Carregando os locais…" />

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={conserva ? 'Locais e serviços' : 'Locais'}
        subtitle={
          conserva
            ? 'Rodovias e áreas da obra, a memória de quantidades e os serviços (um cadastro só, para todos os locais).'
            : 'Eixos e áreas da obra, com as quantidades por serviço.'
        }
        actions={
          conserva ? (
            !readOnly ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!eixos.length}
                  title={!eixos.length ? 'Crie o eixo (a rodovia) antes' : undefined}
                  onClick={() => setImportarMemoria(true)}
                >
                  <Upload size={12} /> Importar memória…
                </Button>
                <Button size="sm" variant="outline" onClick={() => setNovo('area')}>
                  <Plus size={12} /> Nova área
                </Button>
                <Button size="sm" onClick={() => setNovo('eixo')}>
                  <Plus size={12} /> Novo eixo
                </Button>
              </>
            ) : null
          ) : (
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={exportando}
                onClick={() => void exportar()}
              >
                <Download size={12} /> {exportando ? 'Exportando…' : 'Exportar planilha'}
              </Button>
              {!readOnly ? (
                <>
                  {comQuantidades.length > 0 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="hover:text-danger"
                      disabled={!!trava || excluirQtd.isPending}
                      onClick={() => void excluirQuantidades()}
                      title={
                        trava
                          ? `Não dá para excluir: ${trava}`
                          : 'Apaga as quantidades de todos os locais, para importar a planilha de novo'
                      }
                    >
                      <Trash2 size={12} />{' '}
                      {excluirQtd.isPending ? 'Excluindo…' : 'Excluir quantidades…'}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="secondary" onClick={() => setImportar(true)}>
                    <Upload size={12} /> Importar quantidades…
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setNovo('area')}>
                    <Plus size={12} /> Nova área
                  </Button>
                  <Button size="sm" onClick={() => setNovo('eixo')}>
                    <Plus size={12} /> Novo eixo
                  </Button>
                </>
              ) : null}
            </>
          )
        }
      />
      <CadeiaTravaBanner obraId={obraId} modulo="planejamento" />
      <div className="flex-1 overflow-auto">
        <div className="space-y-4 p-5">
          <p className="max-w-[75ch] text-sm text-text-muted">
            {conserva
              ? 'Um eixo é a rodovia, com estacas, lados e marcos de km; uma área não tem estacas. A memória de quantidades dá a área de cada km e lado, a base do % coberto no diagrama da rodovia.'
              : 'Um eixo tem estaqueamento; uma área não tem estacas. As tarefas do cronograma tiram a posição e a quantidade destes locais.'}
          </p>
          {isPending ? (
            <Carregando texto="Carregando os locais…" />
          ) : error ? (
            <ErroConsulta erro={error} oQue="os locais" aoTentar={() => void refetch()} />
          ) : trechos.length === 0 ? (
            <EmptyState
              icon="route"
              title="Nenhum local ainda"
              description={
                conserva
                  ? 'Crie o eixo da rodovia (nome, estaca inicial e estaca final; o mapa é opcional) ou uma área. Depois importe a memória de quantidades.'
                  : 'Crie um eixo (nome, estaca inicial e estaca final; o mapa é opcional) ou uma área. Depois informe as quantidades por serviço, na grade ou importando a planilha, e crie as tarefas a partir delas.'
              }
              action={
                conserva && !readOnly ? (
                  <Button size="sm" onClick={() => setNovo('eixo')}>
                    <Plus size={12} /> Novo eixo
                  </Button>
                ) : !readOnly ? (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setNovo('eixo')}>
                      <Plus size={12} /> Novo eixo
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setImportar(true)}>
                      <Upload size={12} /> Importar quantidades…
                    </Button>
                  </div>
                ) : undefined
              }
            />
          ) : null}

          {eixos.length > 0 ? (
            <Secao
              titulo="Eixos"
              nota={`${contar(eixos.length, 'eixo', 'eixos')}, cada um com o seu estaqueamento. Clique nas estacas para editar; o mapa é opcional.`}
              semRecuo
            >
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1220px] text-sm">
                  <thead>
                    <tr className={CABECALHO}>
                      <th className="w-14 px-4 py-2 text-left font-semibold">Cor</th>
                      <th className="w-20 px-2 py-2 text-left font-semibold">Ordem</th>
                      <th className="w-full px-2 py-2 text-left font-semibold">Nome</th>
                      <th className="w-[210px] px-2 py-2 text-left font-semibold">Estacas</th>
                      <th className="w-[120px] px-2 py-2 text-right font-semibold">Comprimento</th>
                      <th className="w-[110px] px-2 py-2 text-left font-semibold">Numeração</th>
                      <th className="w-[140px] px-2 py-2 text-left font-semibold">Mapa</th>
                      <th className="w-[180px] px-2 py-2 text-left font-semibold">
                        Lados e marcos
                      </th>
                      <th className="w-[190px] px-2 py-2 text-left font-semibold">
                        {conserva ? 'Memória' : 'Quantidades'}
                      </th>
                      <th className="w-24 px-2 py-2" aria-label="Ações" />
                    </tr>
                  </thead>
                  <tbody>
                    {eixos.map((t) => (
                      <LinhaLocal
                        key={t.id}
                        trecho={t}
                        obraId={obraId}
                        readOnly={readOnly}
                        resumo={resumo?.get(t.id) ?? null}
                        resumoPendente={resumoPendente}
                        nTarefas={nasTarefas?.get(t.id)?.length ?? 0}
                        onEditar={() => setEditar(t)}
                        onQuantidades={() => setQuantidadesDe(t)}
                        onNasTarefas={() => setTarefasDe(t)}
                        confirm={confirm}
                        memoria={
                          conserva
                            ? {
                                pendente: memoria.isPending,
                                area: memoriaPorLocal.get(t.id)?.area ?? 0,
                                abrir: () =>
                                  memoriaPorLocal.has(t.id)
                                    ? setMemoriaDe(t)
                                    : !readOnly && setImportarMemoria(true)
                              }
                            : undefined
                        }
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </Secao>
          ) : null}

          {areas.length > 0 ? (
            <Secao
              titulo="Áreas"
              nota={`${contar(areas.length, 'área', 'áreas')} sem estacas (OAE, jazida, canteiro…). A tarefa ocupa a área inteira; o contorno do mapa é opcional e aparece no mapa das fotos.`}
              semRecuo
            >
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className={CABECALHO}>
                      <th className="w-14 px-4 py-2 text-left font-semibold">Cor</th>
                      <th className="w-20 px-2 py-2 text-left font-semibold">Ordem</th>
                      <th className="w-full px-2 py-2 text-left font-semibold">Nome</th>
                      <th className="w-[140px] px-2 py-2 text-left font-semibold">Mapa</th>
                      {!conserva ? (
                        <th className="w-[190px] px-2 py-2 text-left font-semibold">Quantidades</th>
                      ) : null}
                      <th className="w-24 px-2 py-2" aria-label="Ações" />
                    </tr>
                  </thead>
                  <tbody>
                    {areas.map((t) => (
                      <LinhaLocal
                        key={t.id}
                        trecho={t}
                        obraId={obraId}
                        readOnly={readOnly}
                        resumo={resumo?.get(t.id) ?? null}
                        resumoPendente={resumoPendente}
                        nTarefas={nasTarefas?.get(t.id)?.length ?? 0}
                        onEditar={() => setEditar(t)}
                        onQuantidades={() => setQuantidadesDe(t)}
                        onNasTarefas={() => setTarefasDe(t)}
                        confirm={confirm}
                        memoria={
                          conserva
                            ? {
                                pendente: memoria.isPending,
                                area: memoriaPorLocal.get(t.id)?.area ?? 0,
                                abrir: () =>
                                  memoriaPorLocal.has(t.id)
                                    ? setMemoriaDe(t)
                                    : !readOnly && setImportarMemoria(true)
                              }
                            : undefined
                        }
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </Secao>
          ) : null}

          {conserva ? (
            <>
              <SecaoMemoria
                obraId={obraId}
                servicos={servicosConserva.data ?? []}
                podePlanejar={!readOnly}
                importar={importarMemoria}
                onImportar={setImportarMemoria}
              />
              <SecaoServicos obraId={obraId} />
            </>
          ) : trechos.length > 0 ? (
            <QuantidadesPorLocal
              trechos={trechos}
              totais={totaisPorLocal}
              agrupadores={agrupadores}
              onAbrirLocal={setQuantidadesDe}
            />
          ) : null}
        </div>
      </div>

      <EixoDialog
        open={novo !== null || editar !== null}
        onOpenChange={(o) => {
          if (!o) {
            setNovo(null)
            setEditar(null)
          }
        }}
        obraId={obraId}
        trecho={editar}
        tipoNovo={novo ?? 'eixo'}
        proxOrdem={proxOrdem}
      />
      <ImportarQuantidadesDialog open={importar} onOpenChange={setImportar} obraId={obraId} />
      {quantidadesDe ? (
        <QuantidadesTrechoDialog
          open
          onOpenChange={(o) => {
            if (!o) setQuantidadesDe(null)
          }}
          trecho={trechos.find((t) => t.id === quantidadesDe.id) ?? quantidadesDe}
          obraNome={obraNome}
        />
      ) : null}
      {memoriaDe && memoriaPorLocal.has(memoriaDe.id) ? (
        <MemoriaPorKmDialog
          local={localMemoria(memoriaDe)}
          titulo={
            memoriaPorLocal.get(memoriaDe.id)!.item
              ? (servicosConserva.data?.find(
                  (s) => s.id === memoriaPorLocal.get(memoriaDe.id)!.item
                )?.descricao ?? 'Serviço')
              : 'Geral (diagrama)'
          }
          faixas={(memoria.data ?? []).filter(
            (x) =>
              x.trecho_id === memoriaDe.id &&
              x.item_orcamentario_id === memoriaPorLocal.get(memoriaDe.id)!.item
          )}
          onClose={() => setMemoriaDe(null)}
        />
      ) : null}
      {tarefasDe ? (
        <QuantidadesNasTarefasDialog
          open
          onOpenChange={(o) => {
            if (!o) setTarefasDe(null)
          }}
          trecho={tarefasDe}
          servicos={nasTarefas?.get(tarefasDe.id) ?? []}
          planoNome={plano?.nome ?? ''}
        />
      ) : null}
    </div>
  )
}

function LinhaLocal({
  trecho,
  obraId,
  readOnly,
  resumo,
  resumoPendente,
  nTarefas,
  onEditar,
  onQuantidades,
  onNasTarefas,
  confirm,
  memoria
}: {
  trecho: ObraTrecho
  obraId: string
  readOnly: boolean
  /** Versão atual das quantidades do local; `null` = local sem quantidades. */
  resumo: ResumoQuantidadesLocal | null
  resumoPendente: boolean
  /** Serviços com quantidade nas tarefas do plano neste local (usado quando o local não tem grade). */
  nTarefas: number
  onEditar: () => void
  onQuantidades: () => void
  onNasTarefas: () => void
  confirm: ReturnType<typeof useConfirm>
  /** obra de conserva: a coluna mostra a memória de quantidades do eixo (as áreas não têm memória) */
  memoria?: { pendente: boolean; area: number; abrir: () => void }
}): ReactNode {
  const updTrecho = useUpdateTrecho()
  const delTrecho = useDeleteTrecho()
  const [nomeDraft, setNomeDraft] = useState(trecho.nome)
  const [ordemDraft, setOrdemDraft] = useState(trecho.ordem)
  const [corOpen, setCorOpen] = useState(false)
  const [mapaDialog, setMapaDialog] = useState<null | 'visualizar' | 'novo' | 'trocar' | 'editar'>(
    null
  )
  const [ladosAberto, setLadosAberto] = useState(false)
  const nomesLados = (['LD', 'CC', 'LE'] as const)
    .map((k) => trecho.lado_rotulos?.[k])
    .filter(Boolean)
    .join(' · ')
  const ehEixo = trecho.tipo === 'eixo'
  const oLocal = ehEixo ? 'o eixo' : 'a área'
  const comMapa = temGeometria(trecho)
  const comp = comprimentoEfetivo(trecho)
  const nServ = resumo?.servicos ?? 0
  const ocupado = updTrecho.isPending || delTrecho.isPending

  const remover = async (): Promise<void> => {
    const ok = await confirm({
      title: `Remover ${oLocal} "${trecho.nome}"?`,
      description:
        'As quantidades deste local são apagadas. Locais usados por tarefas não podem ser removidos.',
      confirmLabel: ehEixo ? 'Remover eixo' : 'Remover área',
      variant: 'danger'
    })
    if (!ok) return
    try {
      await delTrecho.mutateAsync({ id: trecho.id, obra_id: obraId })
      toast.success('Local removido.')
    } catch (e) {
      const msg = (e as Error).message
      toast.error(
        msg.includes('23503') || msg.includes('foreign key') || msg.includes('violates')
          ? `Não foi possível remover ${oLocal} "${trecho.nome}": há tarefas do cronograma neste local. Mude o local dessas tarefas antes de remover.`
          : `Não foi possível remover ${oLocal} "${trecho.nome}". ${msg}`
      )
    }
  }

  return (
    <>
      <tr aria-busy={ocupado || undefined} className="border-b border-border last:border-b-0">
        <td className="px-4 py-1.5">
          <Popover
            open={corOpen}
            onOpenChange={setCorOpen}
            align="start"
            trigger={
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setCorOpen((v) => !v)}
                aria-label={`Mudar a cor de ${trecho.nome}`}
                title="Mudar a cor"
                className="block h-5 w-5 rounded-full border border-border-strong hover:ring-2 hover:ring-text-dim disabled:cursor-not-allowed"
                style={{ background: trecho.cor }}
              />
            }
          >
            <div className="grid grid-cols-4 gap-1.5 p-1.5">
              {TRECHO_CORES_PADRAO.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={c === trecho.cor}
                  onClick={async () => {
                    setCorOpen(false)
                    if (c !== trecho.cor)
                      await updTrecho
                        .mutateAsync({ id: trecho.id, obra_id: obraId, cor: c })
                        .catch((e: Error) =>
                          toast.error(
                            `Não foi possível mudar a cor de "${trecho.nome}". ${e.message}`
                          )
                        )
                  }}
                  className={cn(
                    'h-6 w-6 rounded-full border-2 transition-transform hover:scale-110',
                    c === trecho.cor ? 'border-text' : 'border-border'
                  )}
                  style={{ background: c }}
                  aria-label={`Cor ${c}`}
                />
              ))}
            </div>
          </Popover>
        </td>
        <td className="px-2 py-1.5">
          <Input
            mascara="inteiro"
            value={ordemDraft}
            disabled={readOnly}
            aria-label={`Ordem de ${trecho.nome}`}
            onChange={(e) => setOrdemDraft(Number(e.target.value))}
            onBlur={async () => {
              if (ordemDraft === trecho.ordem) return
              try {
                await updTrecho.mutateAsync({ id: trecho.id, obra_id: obraId, ordem: ordemDraft })
              } catch (e) {
                toast.error(
                  `Não foi possível mudar a ordem de "${trecho.nome}". ${(e as Error).message}`
                )
                setOrdemDraft(trecho.ordem)
              }
            }}
            className="h-7 w-16 text-right tabular"
          />
        </td>
        <td className="px-2 py-1.5">
          <Input
            value={nomeDraft}
            disabled={readOnly}
            aria-label={`Nome d${oLocal} ${trecho.nome}`}
            onChange={(e) => setNomeDraft(e.target.value)}
            onBlur={async () => {
              const n = nomeDraft.trim()
              if (!n) return setNomeDraft(trecho.nome)
              if (n === trecho.nome) return
              try {
                await updTrecho.mutateAsync({ id: trecho.id, obra_id: obraId, nome: n })
              } catch (e) {
                toast.error(
                  `Não foi possível renomear ${oLocal} "${trecho.nome}". ${(e as Error).message}`
                )
                setNomeDraft(trecho.nome)
              }
            }}
            className="h-7 min-w-[12rem]"
          />
        </td>
        {ehEixo ? (
          <>
            <td className="px-2 py-1.5">
              <button
                type="button"
                onClick={onEditar}
                className={cn(BOTAO_CELULA, 'border-border-strong tabular')}
                title="Editar a estaca inicial, a final e a unidade"
                aria-label={
                  comp > 0
                    ? `Estacas de ${trecho.nome}: ${estacaInicialTexto(trecho)} até ${estacaFinalTexto(trecho)}. Editar`
                    : `Definir estacas de ${trecho.nome}`
                }
              >
                {comp > 0 ? (
                  <>
                    {estacaInicialTexto(trecho)}{' '}
                    <span className="text-text-dim" aria-hidden>
                      →
                    </span>{' '}
                    {estacaFinalTexto(trecho)}
                  </>
                ) : (
                  <span className="text-warn">Definir estacas</span>
                )}
              </button>
            </td>
            <td className="px-2 py-1.5 text-right tabular text-text-muted">
              {comp > 0 ? `${formatNumber(comp, 0)} m` : '—'}
            </td>
            <td className="px-2 py-1.5 text-text-muted">
              <span
                title={`Unidade: ${rotuloUnidadeTrecho(trecho.unidade_espaco_padrao, trecho.unidade_custom_label)}`}
              >
                {trecho.geometry_sentido === 'invertido' ? 'Decrescente' : 'Crescente'}
              </span>
            </td>
            <td className="px-2 py-1.5">
              <button
                type="button"
                disabled={readOnly && !comMapa}
                onClick={() => setMapaDialog(comMapa ? 'visualizar' : 'novo')}
                className={cn(
                  BOTAO_CELULA,
                  'tabular',
                  !comMapa && 'border-dashed border-border-strong text-text-muted'
                )}
                style={comMapa ? { borderColor: trecho.cor } : undefined}
                title={
                  comMapa
                    ? 'Ver o mapa do eixo'
                    : 'Vincular a polilinha de um arquivo KML ou KMZ (opcional)'
                }
              >
                {comMapa ? (
                  <>
                    <MapPinned size={12} />{' '}
                    {(Number(trecho.geometry_comprimento_m) / 1000).toFixed(1).replace('.', ',')} km
                  </>
                ) : (
                  <>
                    <MapIcon size={12} /> Vincular mapa
                  </>
                )}
              </button>
            </td>
            <td className="px-2 py-1.5">
              <button
                type="button"
                onClick={() => setLadosAberto(true)}
                className={cn(
                  BOTAO_CELULA,
                  !nomesLados && 'border-dashed border-border-strong text-text-muted'
                )}
                title="Os lados da rodovia (LD, CC, LE) e os marcos de km do traçado"
                aria-label={`Lados e marcos de km de ${trecho.nome}`}
              >
                <Signpost size={12} /> {nomesLados || 'Sem lados'}
              </button>
            </td>
          </>
        ) : (
          <td className="px-2 py-1.5">
            <button
              type="button"
              disabled={readOnly && !comMapa}
              onClick={() => setMapaDialog('visualizar')}
              aria-label={
                comMapa ? `Contorno da área ${trecho.nome}` : `Vincular mapa da área ${trecho.nome}`
              }
              className={cn(
                BOTAO_CELULA,
                !comMapa && 'border-dashed border-border-strong text-text-muted'
              )}
              style={comMapa ? { borderColor: trecho.cor } : undefined}
              title={
                comMapa
                  ? 'Ver o contorno da área no mapa'
                  : 'Vincular o contorno de um arquivo KML ou KMZ (opcional)'
              }
            >
              {comMapa ? (
                <>
                  <MapPinned size={12} /> Contorno
                </>
              ) : (
                <>
                  <MapIcon size={12} /> Vincular mapa
                </>
              )}
            </button>
          </td>
        )}
        {memoria ? (
          ehEixo ? (
            <td className="px-2 py-1.5">
              {memoria.pendente ? (
                <span role="status" className="text-xs text-text-muted">
                  Carregando…
                </span>
              ) : (
                <button
                  type="button"
                  disabled={readOnly && memoria.area <= 0}
                  onClick={memoria.abrir}
                  className={cn(
                    BOTAO_CELULA,
                    memoria.area <= 0 && 'border-dashed border-border-strong text-text-muted'
                  )}
                  style={memoria.area > 0 ? { borderColor: trecho.cor } : undefined}
                  title={
                    memoria.area > 0
                      ? 'Ver a memória por km e lado'
                      : 'Importar a planilha com a área de cada km e lado'
                  }
                  aria-label={
                    memoria.area > 0
                      ? `Memória de ${trecho.nome}: ${formatNumber(memoria.area / 10000, 2)} ha. Ver por km`
                      : `Importar a memória de ${trecho.nome}`
                  }
                >
                  <ClipboardList size={12} />
                  {memoria.area > 0 ? `${formatNumber(memoria.area / 10000, 2)} ha` : 'Sem memória'}
                </button>
              )}
            </td>
          ) : null
        ) : (
          <td className="px-2 py-1.5">
            {resumoPendente ? (
              <span role="status" className="text-xs text-text-muted">
                Carregando…
              </span>
            ) : nServ === 0 && nTarefas > 0 ? (
              // sem grade, mas com quantidade nas tarefas do plano (cronograma importado ou digitado)
              <button
                type="button"
                onClick={onNasTarefas}
                className={BOTAO_CELULA}
                style={{ borderColor: trecho.cor }}
                title={`${contar(nTarefas, 'serviço', 'serviços')} com quantidade nas tarefas do plano, sem grade neste local`}
              >
                <ClipboardList size={12} />
                {contar(nTarefas, 'serviço', 'serviços')} nas tarefas
              </button>
            ) : (
              <button
                type="button"
                disabled={ehEixo && comp <= 0}
                onClick={onQuantidades}
                className={cn(
                  BOTAO_CELULA,
                  nServ === 0 && 'border-dashed border-border-strong text-text-muted'
                )}
                style={nServ > 0 ? { borderColor: trecho.cor } : undefined}
                title={
                  ehEixo && comp <= 0
                    ? 'Defina as estacas do eixo antes'
                    : nServ === 0
                      ? 'Informar as quantidades por serviço'
                      : `Versão ${resumo!.numero}: ${contar(nServ, 'serviço', 'serviços')} em ${contar(resumo!.faixas, 'faixa', 'faixas')}`
                }
              >
                <ClipboardList size={12} />
                {ehEixo && comp <= 0
                  ? 'Sem estacas'
                  : nServ === 0
                    ? 'Sem quantidades'
                    : `${contar(nServ, 'serviço', 'serviços')}, versão ${resumo!.numero}`}
              </button>
            )}
          </td>
        )}
        <td className="whitespace-nowrap px-2 py-1.5 text-right">
          {ocupado ? (
            <span role="status" className="text-xs text-text-muted">
              {delTrecho.isPending ? 'Removendo…' : 'Salvando…'}
            </span>
          ) : !readOnly ? (
            <>
              <IconButton
                size="sm"
                variant="accent"
                aria-label={`Editar ${oLocal} ${trecho.nome}`}
                title={`Editar ${oLocal}`}
                onClick={onEditar}
              >
                <Pencil size={14} />
              </IconButton>
              <IconButton
                size="sm"
                variant="danger"
                aria-label={`Remover ${oLocal} ${trecho.nome}`}
                title={`Remover ${oLocal}`}
                onClick={() => void remover()}
              >
                <Trash2 size={14} />
              </IconButton>
            </>
          ) : null}
        </td>
      </tr>
      {ehEixo ? (
        <>
          <VisualizarMapaTrechoDialog
            open={mapaDialog === 'visualizar'}
            onOpenChange={(o) => {
              if (!o) setMapaDialog(null)
            }}
            trecho={trecho}
            onEditar={() => setMapaDialog('editar')}
            onTrocar={() => setMapaDialog('trocar')}
          />
          {ladosAberto ? (
            <LadosMarcosDialog
              open
              onOpenChange={setLadosAberto}
              trecho={trecho}
              readOnly={readOnly}
            />
          ) : null}
          <ImportarKmlTrechoDialog
            open={mapaDialog === 'novo' || mapaDialog === 'trocar' || mapaDialog === 'editar'}
            onOpenChange={(o) => {
              if (!o) setMapaDialog(null)
            }}
            trecho={trecho}
            modo={mapaDialog === 'editar' ? 'editar' : mapaDialog === 'trocar' ? 'trocar' : 'novo'}
          />
        </>
      ) : (
        <MapaAreaDialog
          open={mapaDialog === 'visualizar'}
          onOpenChange={(o) => {
            if (!o) setMapaDialog(null)
          }}
          trecho={trecho}
          readOnly={readOnly}
        />
      )}
    </>
  )
}
