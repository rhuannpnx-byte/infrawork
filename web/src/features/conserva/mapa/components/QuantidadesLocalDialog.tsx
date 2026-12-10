/**
 * As quantidades de um local da conserva (Planejamento › Locais e serviços): a área prevista de cada km e lado, por
 * serviço ("Geral" é a que o diagrama da rodovia usa). Mostra o resumo por serviço e lado, a visão por km do serviço
 * escolhido, e importa pelo modelo do sistema (que já vem com o que o local tem) ou pela planilha do cliente.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Download, FileSpreadsheet, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { IconButton } from '@/components/ui/IconButton'
import { ImportTemplateDialog } from '@/components/import/ImportTemplateDialog'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useEmpresaAtual } from '@/hooks/useEmpresaAtual'
import { downloadBlob } from '@/lib/files/download'
import { formatNumber } from '@/lib/format'
import { contar, rotuloLado, rotuloMemoriaOrigem } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { kmDaPosicao } from '@/lib/xlsx/conserva/layouts'
import type { LocalMemoria } from '@/lib/xlsx/memoria/ler'
import {
  ROTULO_GERAL,
  gerarModeloQuantidades,
  ladosDoLocal,
  linhasParaSalvar,
  parseQuantidades,
  specQuantidades,
  type LinhaQuantidade
} from '@/lib/xlsx/templates/quantidades-local'
import type { Lado } from '@/types/conserva'
import type { ObraTrechoMemoria } from '@/types/conserva-mapa'
import type { ObraTrecho } from '@/types/gerencial'
import type { ServicoConserva } from '../../hooks'
import { useSalvarMemoria } from '../hooks'
import { ImportarMemoriaDialog } from './ImportarMemoriaDialog'

const CAB =
  'sticky top-0 bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

/** O local (eixo) no formato que a leitura das planilhas e a visão por km usam. */
const localMemoria = (t: ObraTrecho): LocalMemoria => ({
  id: t.id,
  nome: t.nome,
  tipo: t.tipo,
  comprimento_m: Number(t.comprimento_m ?? 0),
  unidade_espaco_padrao: t.unidade_espaco_padrao,
  unidade_custom_divisor_m: t.unidade_custom_divisor_m,
  marcador_valor_inicial: Number(t.marcador_valor_inicial ?? 0),
  geometry_sentido: t.geometry_sentido,
  lado_rotulos: t.lado_rotulos ?? null
})

const ha = (m2: number): string => `${formatNumber(m2 / 10000, 2)} ha`

export function QuantidadesLocalDialog({
  obraId,
  trecho,
  memoria,
  servicos,
  podePlanejar,
  onClose
}: {
  obraId: string
  trecho: ObraTrecho
  /** a memória da obra (todas as faixas) */
  memoria: ObraTrechoMemoria[]
  servicos: ServicoConserva[]
  podePlanejar: boolean
  onClose: () => void
}): ReactNode {
  const scope = useCurrentScope()
  const empresa = useEmpresaAtual()
  const salvar = useSalvarMemoria()
  const confirm = useConfirm()
  const local = useMemo(() => localMemoria(trecho), [trecho])
  const [modo, setModo] = useState<'ver' | 'modelo' | 'cliente'>('ver')
  const [baixando, setBaixando] = useState(false)
  const faixas = useMemo(
    () => memoria.filter((m) => m.trecho_id === trecho.id),
    [memoria, trecho.id]
  )
  // no modelo: os serviços medidos em área e os que já têm quantidade neste local
  const servicosModelo = useMemo(
    () =>
      servicos.filter(
        (s) =>
          s.modo_medicao === 'extensao_largura' ||
          faixas.some((f) => f.item_orcamentario_id === s.id)
      ),
    [servicos, faixas]
  )
  const lados = ladosDoLocal(local)
  const nomeServico = (id: string | null): string =>
    id ? (servicos.find((s) => s.id === id)?.descricao ?? 'Serviço') : ROTULO_GERAL

  // por serviço: a área de cada lado, o km e as faixas (a geral primeiro)
  const resumo = useMemo(() => {
    const m = new Map<
      string,
      {
        item: string | null
        porLado: Map<string, number>
        total: number
        ini: number
        fim: number
        faixas: Set<string>
        origem: Set<string>
      }
    >()
    for (const f of faixas) {
      const k = f.item_orcamentario_id ?? ''
      const g = m.get(k) ?? {
        item: f.item_orcamentario_id,
        porLado: new Map<string, number>(),
        total: 0,
        ini: Infinity,
        fim: -Infinity,
        faixas: new Set<string>(),
        origem: new Set<string>()
      }
      g.porLado.set(f.lado ?? '', (g.porLado.get(f.lado ?? '') ?? 0) + f.area_m2)
      g.total += f.area_m2
      g.ini = Math.min(g.ini, f.posicao_inicio_m)
      g.fim = Math.max(g.fim, f.posicao_fim_m)
      g.faixas.add(`${f.posicao_inicio_m}|${f.posicao_fim_m}`)
      g.origem.add(f.origem)
      m.set(k, g)
    }
    return [...m.values()].sort(
      (a, b) =>
        (a.item === null ? 0 : 1) - (b.item === null ? 0 : 1) ||
        nomeServico(a.item).localeCompare(nomeServico(b.item))
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faixas, servicos])
  const [escolhido, setEscolhido] = useState<string | null | undefined>(undefined)
  const atual = escolhido === undefined ? (resumo[0]?.item ?? null) : escolhido
  const temAtual = resumo.some((g) => g.item === atual)

  // a visão por km do serviço escolhido
  const porKm = useMemo(() => {
    const m = new Map<string, { ini: number; fim: number; por: Map<string, number> }>()
    for (const f of faixas) {
      if (f.item_orcamentario_id !== atual) continue
      const k = `${f.posicao_inicio_m}|${f.posicao_fim_m}`
      const g = m.get(k) ?? { ini: f.posicao_inicio_m, fim: f.posicao_fim_m, por: new Map() }
      g.por.set(f.lado ?? '', (g.por.get(f.lado ?? '') ?? 0) + f.area_m2)
      m.set(k, g)
    }
    return [...m.values()].sort((a, b) => a.ini - b.ini)
  }, [faixas, atual])

  const ctx = {
    empresaNome: empresa?.nome ?? '',
    obraCodigo: scope.obra?.codigo ?? '',
    obraNome: scope.obra?.nome ?? ''
  }
  const baixar = async (): Promise<void> => {
    setBaixando(true)
    try {
      const blob = await gerarModeloQuantidades(ctx, local, servicosModelo, faixas)
      downloadBlob(blob, specQuantidades(local, servicosModelo).fileName)
    } catch (e) {
      toast.error(`Não foi possível gerar o modelo. ${(e as Error).message}`)
    } finally {
      setBaixando(false)
    }
  }

  const apagar = async (item: string | null): Promise<void> => {
    const n = new Set(
      faixas
        .filter((x) => x.item_orcamentario_id === item)
        .map((x) => `${x.posicao_inicio_m}|${x.posicao_fim_m}`)
    ).size
    const ok = await confirm({
      title: `Excluir as quantidades de ${nomeServico(item)}?`,
      description: `${contar(n, 'faixa', 'faixas')} de ${trecho.nome} saem.${item ? '' : ' O diagrama passa a medir o % coberto pela extensão.'}`,
      confirmLabel: 'Excluir',
      variant: 'danger'
    })
    if (!ok) return
    try {
      // a lista com uma faixa de área zero (que não é gravada) apaga só as quantidades daquele serviço
      await salvar.mutateAsync({
        trecho_id: trecho.id,
        linhas: [{ posicao_inicio_m: 0, posicao_fim_m: 1, area_m2: 0, item_orcamentario_id: item }],
        substituir: true
      })
      setEscolhido(undefined)
      toast.success('Quantidades excluídas.')
    } catch (e) {
      toast.error(`Não foi possível excluir. ${(e as Error).message}`)
    }
  }

  if (modo === 'modelo')
    return (
      <ImportTemplateDialog<LinhaQuantidade, Record<string, never>>
        open
        onOpenChange={(o) => !o && setModo('ver')}
        titulo={`Importar as quantidades de ${trecho.nome}`}
        entidadeLabel="faixas"
        gerarModelo={() => gerarModeloQuantidades(ctx, local, servicosModelo, faixas)}
        nomeArquivoModelo={specQuantidades(local, servicosModelo).fileName}
        parse={(wb) => parseQuantidades(wb, local, servicosModelo, faixas)}
        previewColumns={[
          { key: 'servico', header: 'Serviço', render: (r) => r.data.servico },
          {
            key: 'km',
            header: 'Km',
            render: (r) =>
              `${formatNumber(r.data.km_inicial, 3)} a ${formatNumber(r.data.km_final, 3)}`,
            width: 150
          },
          ...lados.map((l) => ({
            key: l ?? 'area',
            header: l ? rotuloLado(l, local.lado_rotulos) : 'Área',
            render: (r: { data: LinhaQuantidade }) => {
              const a = r.data.areas.find((x) => x.lado === l)
              return a ? `${formatNumber(a.area_m2, 2)} m²` : '—'
            },
            align: 'right' as const,
            width: 130
          }))
        ]}
        aplicar={async (rows) => {
          const t0 = Date.now()
          const linhas = linhasParaSalvar(local, rows)
          const n = await salvar.mutateAsync({ trecho_id: trecho.id, linhas, substituir: true })
          const servicosTrocados = new Set(
            rows
              .filter((r) => r.acao === 'criar' || r.acao === 'atualizar')
              .map((r) => r.data.servico_id ?? '')
          ).size
          return {
            ok: true,
            stats: { faixas: n, servicos: servicosTrocados },
            erros: [],
            avisos: [],
            duracao_ms: Date.now() - t0
          }
        }}
        resultadoMetrics={(r) => [
          { label: 'Faixas gravadas (por lado)', value: r.stats.faixas ?? 0 },
          { label: 'Serviços com as quantidades trocadas', value: r.stats.servicos ?? 0 }
        ]}
        onAplicado={() => setEscolhido(undefined)}
      />
    )

  if (modo === 'cliente')
    return (
      <ImportarMemoriaDialog
        obraId={obraId}
        locais={[local]}
        servicos={servicos}
        memoria={faixas}
        onClose={() => {
          setEscolhido(undefined)
          setModo('ver')
        }}
      />
    )

  const colunas: (Lado | '')[] = lados.map((l) => l ?? '')
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl">
      <DialogHeader>
        <DialogTitle>Quantidades de {trecho.nome}</DialogTitle>
        <DialogDescription>
          A área prevista de cada km e lado, por serviço. {ROTULO_GERAL} é a área que o diagrama da
          rodovia usa.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={baixando} onClick={() => void baixar()}>
            <Download size={12} /> {baixando ? 'Gerando…' : 'Baixar modelo'}
          </Button>
          {podePlanejar ? (
            <>
              <Button size="sm" onClick={() => setModo('modelo')}>
                <Upload size={12} /> Importar modelo…
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setModo('cliente')}>
                <FileSpreadsheet size={12} /> Planilha do cliente…
              </Button>
            </>
          ) : null}
          <span className="text-xs text-text-muted">
            O modelo já vem com as quantidades de hoje. Ao importar, só os serviços do arquivo são
            trocados.
          </span>
        </div>

        {resumo.length === 0 ? (
          <p className="rounded border border-dashed border-border-strong px-4 py-6 text-center text-sm text-text-muted">
            {trecho.nome} ainda não tem quantidades.{' '}
            {podePlanejar
              ? 'Baixe o modelo, preencha a área de cada km e lado e importe.'
              : 'Quem planeja a obra importa as quantidades.'}
          </p>
        ) : (
          <>
            <div
              className="overflow-x-auto rounded border border-border"
              tabIndex={0}
              role="region"
              aria-label={`Quantidades de ${trecho.nome} por serviço`}
            >
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className={CAB}>
                    <th className="px-3 py-1.5 font-semibold">Serviço</th>
                    {colunas.map((l) => (
                      <th key={l || 'area'} className="px-2 py-1.5 text-right font-semibold">
                        {l ? rotuloLado(l, local.lado_rotulos) : 'Área'}
                      </th>
                    ))}
                    <th className="px-2 py-1.5 text-right font-semibold">Total</th>
                    <th className="px-2 py-1.5 font-semibold">Km</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Faixas</th>
                    <th className="px-2 py-1.5 font-semibold">Origem</th>
                    <th className="w-12 px-2 py-1.5" aria-label="Ações" />
                  </tr>
                </thead>
                <tbody>
                  {resumo.map((g) => {
                    const sel = g.item === atual
                    return (
                      <tr
                        key={g.item ?? 'geral'}
                        className={cn('border-t border-border', sel && 'bg-accent-glow')}
                      >
                        <td className="px-3 py-1.5">
                          <button
                            type="button"
                            onClick={() => setEscolhido(g.item)}
                            aria-pressed={sel}
                            className="text-left font-medium text-text underline-offset-2 hover:text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            title="Ver por km"
                          >
                            {nomeServico(g.item)}
                          </button>
                        </td>
                        {colunas.map((l) => (
                          <td key={l || 'area'} className="px-2 py-1.5 text-right tabular">
                            {g.porLado.has(l) ? ha(g.porLado.get(l)!) : '—'}
                          </td>
                        ))}
                        <td className="px-2 py-1.5 text-right font-medium tabular">
                          {ha(g.total)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 tabular text-text-muted">
                          {formatNumber(
                            Math.min(kmDaPosicao(g.ini, local), kmDaPosicao(g.fim, local)),
                            3
                          )}{' '}
                          a{' '}
                          {formatNumber(
                            Math.max(kmDaPosicao(g.ini, local), kmDaPosicao(g.fim, local)),
                            3
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular text-text-muted">
                          {g.faixas.size}
                        </td>
                        <td className="px-2 py-1.5 text-text-muted">
                          {[...g.origem].map(rotuloMemoriaOrigem).join(', ')}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {podePlanejar ? (
                            <IconButton
                              size="sm"
                              variant="danger"
                              aria-label={`Excluir as quantidades de ${nomeServico(g.item)}`}
                              disabled={salvar.isPending}
                              onClick={() => void apagar(g.item)}
                            >
                              <Trash2 size={14} />
                            </IconButton>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {temAtual ? (
              <section aria-label={`${nomeServico(atual)} por km`} className="space-y-1.5">
                <h3 className="text-sm font-semibold text-text">
                  {nomeServico(atual)} por km{' '}
                  <span className="font-normal text-text-muted">
                    ({contar(porKm.length, 'faixa', 'faixas')}, em m²)
                  </span>
                </h3>
                <div
                  className="max-h-[42vh] overflow-auto rounded border border-border"
                  tabIndex={0}
                  role="region"
                  aria-label={`${nomeServico(atual)} de ${trecho.nome} por km`}
                >
                  <table className="w-full text-sm" data-sem-ajuste>
                    <thead>
                      <tr className={CAB}>
                        <th className="px-3 py-1.5 font-semibold">Km</th>
                        {colunas.map((l) => (
                          <th key={l || 'area'} className="px-2 py-1.5 text-right font-semibold">
                            {l ? rotuloLado(l, local.lado_rotulos) : 'Área'}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {porKm.map((li) => {
                        const a = kmDaPosicao(li.ini, local)
                        const b = kmDaPosicao(li.fim, local)
                        return (
                          <tr key={li.ini} className="border-t border-border">
                            <td className="px-3 py-1 tabular text-text">
                              {formatNumber(Math.min(a, b), 3)} a {formatNumber(Math.max(a, b), 3)}
                            </td>
                            {colunas.map((l) => (
                              <td
                                key={l || 'area'}
                                className="px-2 py-1 text-right tabular text-text-muted"
                              >
                                {li.por.has(l) ? formatNumber(li.por.get(l)!, 2) : '—'}
                              </td>
                            ))}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button onClick={onClose}>Fechar</Button>
      </DialogFooter>
    </Dialog>
  )
}
