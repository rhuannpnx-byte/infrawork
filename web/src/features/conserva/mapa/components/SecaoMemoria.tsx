/**
 * Memória de quantidades da conserva (Planejamento › Locais e serviços): por local e lado, a área (m² e ha), o número de
 * faixas e o trecho de km; a importação da planilha; a visão por km (somente leitura) e excluir a memória de um local.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Table2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { EstadoConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Secao } from '@/components/ui/secao'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { formatNumber } from '@/lib/format'
import { contar, rotuloLado, rotuloMemoriaOrigem } from '@/lib/rotulos'
import { kmDaPosicao } from '@/lib/xlsx/conserva/layouts'
import type { LocalMemoria } from '@/lib/xlsx/memoria/ler'
import type { Lado } from '@/types/conserva'
import type { ObraTrechoMemoria } from '@/types/conserva-mapa'
import type { ObraTrecho } from '@/types/gerencial'
import type { ServicoConserva } from '../../hooks'
import { useMemoriaObra, useSalvarMemoria } from '../hooks'
import { ImportarMemoriaDialog } from './ImportarMemoriaDialog'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const ORDEM: Lado[] = ['LD', 'CC', 'LE']

/** O local (eixo) no formato que a leitura da planilha e a visão por km usam. */
export const localMemoria = (t: ObraTrecho): LocalMemoria => ({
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

/** A importação fica no cabeçalho da página (Importar memória…): a seção só mostra a janela que a página controla. */
export function SecaoMemoria({
  obraId,
  servicos,
  podePlanejar,
  importar,
  onImportar
}: {
  obraId: string
  servicos: ServicoConserva[]
  podePlanejar: boolean
  importar: boolean
  onImportar: (aberto: boolean) => void
}): ReactNode {
  const memoria = useMemoriaObra(obraId)
  const { data: trechos = [] } = useObraTrechos(obraId)
  const salvar = useSalvarMemoria()
  const confirm = useConfirm()
  const [porKm, setPorKm] = useState<{ trecho: string; item: string | null } | null>(null)
  const locais = useMemo(
    (): LocalMemoria[] => trechos.filter((t) => t.tipo === 'eixo').map(localMemoria),
    [trechos]
  )
  // por local, serviço e lado: a área, as faixas e o trecho
  const grupos = useMemo(() => {
    const m = new Map<
      string,
      {
        trecho: string
        item: string | null
        lado: Lado | null
        area: number
        faixas: number
        ini: number
        fim: number
        origem: Set<string>
      }
    >()
    for (const x of memoria.data ?? []) {
      const k = `${x.trecho_id}|${x.item_orcamentario_id ?? ''}|${x.lado ?? ''}`
      const g = m.get(k) ?? {
        trecho: x.trecho_id,
        item: x.item_orcamentario_id,
        lado: x.lado,
        area: 0,
        faixas: 0,
        ini: Infinity,
        fim: -Infinity,
        origem: new Set<string>()
      }
      g.area += x.area_m2
      g.faixas++
      g.ini = Math.min(g.ini, x.posicao_inicio_m)
      g.fim = Math.max(g.fim, x.posicao_fim_m)
      g.origem.add(x.origem)
      m.set(k, g)
    }
    const ordemLocal = (id: string): number => trechos.findIndex((t) => t.id === id)
    return [...m.values()].sort(
      (a, b) =>
        ordemLocal(a.trecho) - ordemLocal(b.trecho) ||
        (a.item ?? '').localeCompare(b.item ?? '') ||
        ORDEM.indexOf(a.lado as Lado) - ORDEM.indexOf(b.lado as Lado)
    )
  }, [memoria.data, trechos])
  const nomeServico = (id: string | null): string =>
    id ? (servicos.find((s) => s.id === id)?.descricao ?? 'serviço') : 'Geral (diagrama)'

  const apagar = async (trecho: string, item: string | null): Promise<void> => {
    const local = locais.find((l) => l.id === trecho)
    const n = (memoria.data ?? []).filter(
      (x) => x.trecho_id === trecho && x.item_orcamentario_id === item
    ).length
    const ok = await confirm({
      title: `Excluir a memória de ${local?.nome ?? 'local'}?`,
      description: `${contar(n, 'faixa', 'faixas')} da memória ${item ? `de ${nomeServico(item)}` : 'geral'} saem. O diagrama passa a medir o % coberto pela extensão.`,
      confirmLabel: 'Excluir',
      variant: 'danger'
    })
    if (!ok) return
    try {
      // trocar pela lista com uma faixa de área zero (que não é gravada) apaga só a memória daquele serviço (ou só a
      // geral, sem serviço), e a dos outros serviços do local fica
      await salvar.mutateAsync({
        trecho_id: trecho,
        linhas: [{ posicao_inicio_m: 0, posicao_fim_m: 1, area_m2: 0, item_orcamentario_id: item }],
        substituir: true
      })
      toast.success('Memória excluída.')
    } catch (e) {
      toast.error(`Não foi possível excluir a memória. ${(e as Error).message}`)
    }
  }

  return (
    <Secao
      titulo="Memória de quantidades"
      nota="A área de cada km e lado: a base do % coberto no diagrama da rodovia."
      semRecuo
    >
      <EstadoConsulta
        consulta={memoria}
        oQue="a memória de quantidades"
        vazio={grupos.length === 0}
        textoVazio="Nenhum local com memória. Use Importar memória… com a planilha da área de cada km (canteiro e lados)."
        className="px-4 pb-4"
      >
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Memória de quantidades por local e lado"
        >
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className={CAB}>
                <th className="px-4 py-2 font-semibold">Local</th>
                <th className="px-2 py-2 font-semibold">Memória</th>
                <th className="px-2 py-2 font-semibold">Lado</th>
                <th className="px-2 py-2 text-right font-semibold">Área</th>
                <th className="px-2 py-2 text-right font-semibold">Faixas</th>
                <th className="px-2 py-2 font-semibold">Km</th>
                <th className="px-2 py-2 font-semibold">Origem</th>
                <th className="w-20 px-2 py-2" aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {grupos.map((g, i) => {
                const local = locais.find((l) => l.id === g.trecho)
                const primeiro =
                  i === 0 || grupos[i - 1]!.trecho !== g.trecho || grupos[i - 1]!.item !== g.item
                return (
                  <tr
                    key={`${g.trecho}|${g.item}|${g.lado}`}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-4 py-1.5 font-medium text-text">
                      {primeiro ? local?.nome : ''}
                    </td>
                    <td className="px-2 py-1.5 text-text-muted">
                      {primeiro ? nomeServico(g.item) : ''}
                    </td>
                    <td className="px-2 py-1.5 text-text">
                      {rotuloLado(g.lado, local?.lado_rotulos)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular">
                      {formatNumber(g.area, 0)} m²{' '}
                      <span className="text-text-muted">
                        ({formatNumber(g.area / 10000, 2)} ha)
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular text-text-muted">{g.faixas}</td>
                    <td className="px-2 py-1.5 tabular text-text-muted">
                      {local
                        ? `${formatNumber(kmDaPosicao(g.ini, local), 3)} a ${formatNumber(kmDaPosicao(g.fim, local), 3)}`
                        : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-text-muted">
                      {[...g.origem].map(rotuloMemoriaOrigem).join(', ')}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      {primeiro ? (
                        <>
                          <IconButton
                            size="sm"
                            aria-label={`Ver a memória de ${local?.nome ?? 'local'} por km`}
                            onClick={() => setPorKm({ trecho: g.trecho, item: g.item })}
                          >
                            <Table2 size={14} />
                          </IconButton>
                          {podePlanejar ? (
                            <IconButton
                              size="sm"
                              variant="danger"
                              aria-label={`Excluir a memória de ${local?.nome ?? 'local'}`}
                              disabled={salvar.isPending}
                              onClick={() => void apagar(g.trecho, g.item)}
                            >
                              <Trash2 size={14} />
                            </IconButton>
                          ) : null}
                        </>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </EstadoConsulta>

      {importar ? (
        <ImportarMemoriaDialog
          obraId={obraId}
          locais={locais}
          servicos={servicos}
          memoria={memoria.data ?? []}
          onClose={() => onImportar(false)}
        />
      ) : null}
      {porKm ? (
        <MemoriaPorKmDialog
          local={locais.find((l) => l.id === porKm.trecho)!}
          titulo={nomeServico(porKm.item)}
          faixas={(memoria.data ?? []).filter(
            (x) => x.trecho_id === porKm.trecho && x.item_orcamentario_id === porKm.item
          )}
          onClose={() => setPorKm(null)}
        />
      ) : null}
    </Secao>
  )
}

/** A memória de um local por km e lado (somente leitura). */
export function MemoriaPorKmDialog({
  local,
  titulo,
  faixas,
  onClose
}: {
  local: LocalMemoria
  titulo: string
  faixas: ObraTrechoMemoria[]
  onClose: () => void
}): ReactNode {
  const lados = ORDEM.filter((l) => faixas.some((f) => f.lado === l))
  const semLado = faixas.some((f) => f.lado == null)
  const linhas = useMemo(() => {
    const m = new Map<string, { ini: number; fim: number; por: Map<string, number> }>()
    for (const f of faixas) {
      const k = `${f.posicao_inicio_m}|${f.posicao_fim_m}`
      const g = m.get(k) ?? { ini: f.posicao_inicio_m, fim: f.posicao_fim_m, por: new Map() }
      g.por.set(f.lado ?? '', (g.por.get(f.lado ?? '') ?? 0) + f.area_m2)
      m.set(k, g)
    }
    return [...m.values()].sort((a, b) => a.ini - b.ini)
  }, [faixas])
  const colunas: (Lado | '')[] = [...lados, ...(semLado ? ([''] as const) : [])]
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg">
      <DialogHeader>
        <DialogTitle>Memória de {local.nome} por km</DialogTitle>
        <DialogDescription>
          {titulo}: a área (m²) de cada faixa em cada lado.{' '}
          {contar(linhas.length, 'faixa', 'faixas')}.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div
          className="max-h-[60vh] overflow-auto"
          tabIndex={0}
          role="region"
          aria-label={`Memória de ${local.nome} por km`}
        >
          <table className="w-full text-sm" data-sem-ajuste>
            <thead className="sticky top-0 bg-bg-elevated">
              <tr className="text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                <th className="px-2 py-1.5 font-semibold">Km</th>
                {colunas.map((l) => (
                  <th key={l || 'sem'} className="px-2 py-1.5 text-right font-semibold">
                    {l ? rotuloLado(l, local.lado_rotulos) : 'Sem lado'}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((li) => (
                <tr key={li.ini} className="border-b border-border last:border-b-0">
                  <td className="px-2 py-1 tabular text-text">
                    {formatNumber(kmDaPosicao(li.ini, local), 3)} a{' '}
                    {formatNumber(kmDaPosicao(li.fim, local), 3)}
                  </td>
                  {colunas.map((l) => (
                    <td key={l || 'sem'} className="px-2 py-1 text-right tabular text-text-muted">
                      {li.por.has(l) ? formatNumber(li.por.get(l)!, 2) : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onClose}>Fechar</Button>
      </DialogFooter>
    </Dialog>
  )
}
