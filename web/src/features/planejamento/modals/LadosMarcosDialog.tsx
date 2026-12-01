/**
 * Lados e marcos de km de um eixo. Os lados (LD, CC, LE) levam o nome que a rodovia usa ("Sul", "Norte"): é com eles
 * que o lançamento por lado e a planilha da conserva se escrevem. Os marcos ligam o km ao ponto do traçado: o app de
 * campo calcula o km pela posição do celular com eles. Os marcos vêm dos pontos de um KMZ (nome "KM=164+000",
 * "km 164"…): a prévia fica com os pontos perto do eixo, um por km, e diz quantos descartou antes de gravar.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { FileUp, Loader2 } from 'lucide-react'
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
import { Carregando } from '@/components/ui/estado'
import { Input } from '@/components/ui/input'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { useMarcosTrecho, useSalvarMarcos } from '@/features/conserva/hooks'
import { formatNumber } from '@/lib/format'
import { marcosDoEixo, ROTULO_DESCARTE, type MotivoDescarte } from '@/lib/kml/marcos'
import { parsePontosKmzOrKml, type PontoKml } from '@/lib/kml/parse'
import { contar, ROTULO_LADO } from '@/lib/rotulos'
import type { ObraTrecho } from '@/types/gerencial'
import type { Lado, LadoRotulos } from '@/types/conserva'
import { MapaTrecho, type MapaTrechoMarcador } from '../components/MapaTrecho'
import { useUpdateTrecho } from '../hooks/trechos'
import { linhaDoTrecho } from '../lib/trecho'

const ATALHOS_LADOS: { rotulo: string; lados: LadoRotulos }[] = [
  { rotulo: 'Sul / Norte', lados: { LD: 'Sul', CC: 'Canteiro central', LE: 'Norte' } },
  { rotulo: 'Leste / Oeste', lados: { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' } },
  { rotulo: 'Direito / Esquerdo', lados: { LD: 'Direito', LE: 'Esquerdo' } }
]

export function LadosMarcosDialog({
  open,
  onOpenChange,
  trecho,
  readOnly
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  trecho: ObraTrecho
  readOnly: boolean
}): ReactNode {
  const upd = useUpdateTrecho()
  const marcos = useMarcosTrecho(open ? trecho.id : null)
  const salvarMarcos = useSalvarMarcos()
  const confirm = useConfirm()
  const [lados, setLados] = useState<Record<Lado, string>>({
    LD: trecho.lado_rotulos?.LD ?? '',
    CC: trecho.lado_rotulos?.CC ?? '',
    LE: trecho.lado_rotulos?.LE ?? ''
  })
  const [erro, setErro] = useState<string | null>(null)
  const [pontos, setPontos] = useState<PontoKml[] | null>(null)
  const [arquivo, setArquivo] = useState<string | null>(null)
  const [lendo, setLendo] = useState(false)
  const [soInteiros, setSoInteiros] = useState(true)
  const input = useRef<HTMLInputElement>(null)
  const linha = linhaDoTrecho(trecho)

  const previa = useMemo(
    () =>
      pontos && linha
        ? marcosDoEixo(
            pontos,
            linha,
            {
              unidade_espaco_padrao: trecho.unidade_espaco_padrao,
              unidade_custom_divisor_m: trecho.unidade_custom_divisor_m,
              marcador_valor_inicial: Number(trecho.marcador_valor_inicial ?? 0),
              geometry_sentido: trecho.geometry_sentido,
              comprimento_m: Number(trecho.comprimento_m ?? trecho.geometry_comprimento_m ?? 0)
            },
            { soInteiros, maxAfastamentoM: 150 }
          )
        : null,
    [pontos, linha, trecho, soInteiros]
  )
  const marcadores = useMemo<MapaTrechoMarcador[]>(
    () =>
      (previa ? previa.aceitos : (marcos.data ?? [])).map((m) => ({
        posicaoM: Number(m.dist_m),
        label: `km ${formatNumber(m.km, 3)}`
      })),
    [previa, marcos.data]
  )

  const salvarLados = (): void => {
    setErro(null)
    const r: LadoRotulos = {}
    for (const k of ['LD', 'CC', 'LE'] as Lado[]) if (lados[k].trim()) r[k] = lados[k].trim()
    upd.mutate(
      { id: trecho.id, obra_id: trecho.obra_id, lado_rotulos: Object.keys(r).length ? r : null },
      {
        onSuccess: () => toast.success(`Lados de ${trecho.nome} salvos.`),
        onError: (e) => setErro(`Não foi possível salvar os lados. ${e.message}`)
      }
    )
  }

  const lerArquivo = async (f: File): Promise<void> => {
    setErro(null)
    setLendo(true)
    setArquivo(f.name)
    try {
      setPontos(await parsePontosKmzOrKml(f))
    } catch (e) {
      setPontos(null)
      setErro(`Não foi possível ler os pontos do arquivo. ${(e as Error).message}`)
    } finally {
      setLendo(false)
    }
  }

  const gravar = async (lista: { km: number; lat: number; lng: number }[]): Promise<void> => {
    setErro(null)
    if (lista.length === 0) {
      const ok = await confirm({
        title: `Apagar os marcos de ${trecho.nome}?`,
        description: 'O app de campo deixa de calcular o km pela posição do celular neste eixo.',
        confirmLabel: 'Apagar os marcos',
        variant: 'danger'
      })
      if (!ok) return
    }
    salvarMarcos.mutate(
      { trecho_id: trecho.id, marcos: lista },
      {
        onSuccess: (n) => {
          toast.success(
            n
              ? `${contar(n, 'marco gravado', 'marcos gravados')} em ${trecho.nome}.`
              : 'Marcos apagados.'
          )
          setPontos(null)
          setArquivo(null)
        },
        onError: (e) => setErro(`Os marcos não foram gravados. ${e.message}`)
      }
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      disableDismiss={salvarMarcos.isPending}
    >
      <DialogHeader>
        <DialogTitle>Lados e marcos de km · {trecho.nome}</DialogTitle>
        <DialogDescription>
          O nome de cada lado na rodovia e os marcos que ligam o km ao traçado (o app calcula o km
          pela posição).
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="max-h-[75vh] space-y-4 overflow-y-auto">
        <DialogErrorBanner message={erro} />
        <section aria-label="Lados" className="space-y-2 rounded border border-border p-3">
          <h3 className="text-md font-semibold text-text">Lados</h3>
          <p className="text-sm text-text-muted">
            Deixe em branco o lado que o local não tem. O lançamento por lado só aceita os lados com
            nome.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(['LD', 'CC', 'LE'] as Lado[]).map((k) => (
              <Campo key={k} rotulo={`${ROTULO_LADO[k]} (${k})`}>
                <Input
                  value={lados[k]}
                  disabled={readOnly}
                  maxLength={30}
                  onChange={(e) => setLados({ ...lados, [k]: e.target.value })}
                  placeholder={
                    k === 'LD' ? 'Ex.: Sul' : k === 'LE' ? 'Ex.: Norte' : 'Ex.: Canteiro central'
                  }
                />
              </Campo>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-text-muted">Atalhos:</span>
            {ATALHOS_LADOS.map((a) => (
              <Button
                key={a.rotulo}
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                onClick={() =>
                  setLados({ LD: a.lados.LD ?? '', CC: a.lados.CC ?? '', LE: a.lados.LE ?? '' })
                }
              >
                {a.rotulo}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              className="ml-auto"
              disabled={readOnly || upd.isPending}
              title={readOnly ? 'Sem permissão para alterar o local' : undefined}
              onClick={salvarLados}
            >
              {upd.isPending ? 'Salvando…' : 'Salvar os lados'}
            </Button>
          </div>
        </section>

        <section aria-label="Marcos de km" className="space-y-2 rounded border border-border p-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="text-md font-semibold text-text">Marcos de km</h3>
            <span className="text-sm text-text-muted">
              {marcos.isLoading
                ? 'Carregando…'
                : contar(marcos.data?.length ?? 0, 'marco gravado', 'marcos gravados')}
            </span>
          </div>
          {!linha ? (
            <p className="text-sm text-warn">
              O eixo não tem o traçado (mapa): vincule o mapa do eixo antes de importar os marcos.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={readOnly || lendo}
                  onClick={() => input.current?.click()}
                >
                  {lendo ? <Loader2 size={12} className="animate-spin" /> : <FileUp size={12} />}
                  {lendo ? 'Lendo os pontos…' : 'Importar marcos do KMZ'}
                </Button>
                {arquivo ? (
                  <span className="truncate text-sm text-text-muted">{arquivo}</span>
                ) : null}
                <label className="flex items-center gap-1.5 text-sm text-text">
                  <input
                    type="checkbox"
                    checked={soInteiros}
                    onChange={(e) => setSoInteiros(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Só km inteiros
                </label>
                {(marcos.data?.length ?? 0) > 0 && !previa ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto hover:text-danger"
                    disabled={readOnly || salvarMarcos.isPending}
                    onClick={() => void gravar([])}
                  >
                    Apagar os marcos
                  </Button>
                ) : null}
                <input
                  ref={input}
                  type="file"
                  accept=".kmz,.kml"
                  className="hidden"
                  aria-label="Arquivo KMZ ou KML com os pontos de km"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void lerArquivo(f)
                    e.target.value = ''
                  }}
                />
              </div>
              {previa ? (
                <div
                  className="space-y-2 rounded border border-accent/40 bg-accent-glow p-2.5"
                  role="status"
                >
                  <p className="text-sm text-text">
                    <strong>{contar(previa.aceitos.length, 'marco', 'marcos')}</strong> a menos de
                    150 m do traçado de {trecho.nome}
                    {previa.aceitos.length
                      ? ` (km ${formatNumber(previa.aceitos[0]!.km, 3)} a ${formatNumber(previa.aceitos[previa.aceitos.length - 1]!.km, 3)})`
                      : ''}
                    ;{' '}
                    {contar(
                      pontos!.length - previa.aceitos.length,
                      'ponto descartado',
                      'pontos descartados'
                    )}
                    {Object.keys(previa.porMotivo).length
                      ? `: ${(Object.entries(previa.porMotivo) as [MotivoDescarte, number][])
                          .map(([m, n]) => `${n.toLocaleString('pt-BR')} ${ROTULO_DESCARTE[m]}`)
                          .join(', ')}`
                      : ''}
                    .
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={readOnly || salvarMarcos.isPending || previa.aceitos.length === 0}
                      title={
                        previa.aceitos.length === 0
                          ? 'Nenhum ponto de km perto do traçado deste eixo'
                          : undefined
                      }
                      onClick={() =>
                        void gravar(previa.aceitos.map(({ km, lat, lng }) => ({ km, lat, lng })))
                      }
                    >
                      {salvarMarcos.isPending
                        ? 'Gravando…'
                        : `Gravar ${contar(previa.aceitos.length, 'marco', 'marcos')}`}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setPontos(null)
                        setArquivo(null)
                      }}
                    >
                      Descartar a prévia
                    </Button>
                  </div>
                </div>
              ) : null}
              <MapaTrecho
                geometry={linha}
                cor={trecho.cor}
                marcadores={marcadores}
                interactive
                altura={320}
              />
              <ListaMarcos
                titulo={previa ? 'Marcos da prévia' : 'Marcos gravados'}
                itens={previa ? previa.aceitos : (marcos.data ?? [])}
                carregando={!previa && marcos.isLoading}
              />
            </>
          )}
        </section>
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Fechar
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

function ListaMarcos({
  titulo,
  itens,
  carregando
}: {
  titulo: string
  itens: { km: number; lat: number; lng: number; dist_m: number; afast_m?: number }[]
  carregando: boolean
}): ReactNode {
  if (carregando) return <Carregando texto="Carregando os marcos…" />
  if (!itens.length) return <p className="text-sm text-text-muted">Nenhum marco ainda.</p>
  return (
    <div
      className="max-h-60 overflow-auto rounded border border-border"
      tabIndex={0}
      role="region"
      aria-label={titulo}
    >
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
          <tr>
            <th className="px-3 py-1.5 text-right">Km</th>
            <th className="px-2 py-1.5 text-right">No traçado</th>
            {itens.some((x) => x.afast_m != null) ? (
              <th className="px-2 py-1.5 text-right">Do eixo</th>
            ) : null}
            <th className="px-2 py-1.5 text-right">Latitude</th>
            <th className="px-2 py-1.5 text-right">Longitude</th>
          </tr>
        </thead>
        <tbody>
          {itens.slice(0, 1000).map((m) => (
            <tr key={m.km} className="border-t border-border tabular">
              <td className="px-3 py-1 text-right">{formatNumber(m.km, 3)}</td>
              <td className="px-2 py-1 text-right text-text-muted">
                {formatNumber(m.dist_m / 1000, 3)} km
              </td>
              {m.afast_m != null ? (
                <td className="px-2 py-1 text-right text-text-muted">
                  {formatNumber(m.afast_m, 0)} m
                </td>
              ) : null}
              <td className="px-2 py-1 text-right text-text-muted">{formatNumber(m.lat, 6)}</td>
              <td className="px-2 py-1 text-right text-text-muted">{formatNumber(m.lng, 6)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
