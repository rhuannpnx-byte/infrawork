/**
 * Importação da planilha de demandas do cliente, com prévia: cada aba vira o grupo (associado a uma equipe ou
 * frente), o número agrupa os itens em demandas, a rodovia vira o local e o sentido, o lado. As fotos de dentro das
 * células sobem convertidas para JPEG; o item que já veio com a foto de correção entra atendido. As demandas que já
 * existem ficam de fora. Grava por `demandas_importar` (um lote, com desfazer).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, XCircle } from 'lucide-react'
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
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { contar, rotuloLado } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { lerPlanilhaDemandas, tipoDaImagem, type PlanilhaDemandas } from '@/lib/xlsx/demandas/ler'
import {
  OBS_ATENDIDO_ANTES,
  fotosParaEnviar,
  loteDaPrevia,
  montarPrevia,
  sugerirMapa,
  type CadastroDemandas,
  type EquipeDemanda,
  type ItemPrevia,
  type LocalDemanda,
  type MapaDemandas
} from '@/lib/xlsx/demandas/montar'
import type { DemandaFotoEntrada, DemandasImportacaoResultado } from '@/types/demandas'
import { descartarArquivos, emParalelo, paraJpeg, subirFotoDemanda } from '../fotos'
import {
  carregarExistentes,
  useDesfazerImportacaoDemandas,
  useImportarDemandas,
  type TipoDemandaComUso
} from '../hooks'
import { agoraCampoDataHora, prazoBR } from '../prazo'

type Passo = 'arquivo' | 'previa' | 'gravando' | 'resultado'
const MAX_LINHAS = 300
const CAB =
  'sticky top-0 bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

const MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp'
}

/** Miniatura de uma foto da planilha (lida do arquivo, sem subir nada). */
function Miniatura({
  planilha,
  caminho,
  rotulo
}: {
  planilha: PlanilhaDemandas
  caminho: string
  rotulo: string
}): ReactNode {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let u: string | null = null
    let vivo = true
    void planilha
      .lerFoto(caminho)
      .then((b) => {
        if (!vivo) return
        u = URL.createObjectURL(
          new Blob([new Uint8Array(b)], { type: MIME[tipoDaImagem(b) ?? 'png'] ?? 'image/png' })
        )
        setUrl(u)
      })
      .catch(() => undefined)
    return () => {
      vivo = false
      if (u) URL.revokeObjectURL(u)
    }
  }, [planilha, caminho])
  return url ? (
    <img
      src={url}
      alt={rotulo}
      loading="lazy"
      className="h-12 w-16 rounded-sm border border-border object-cover"
    />
  ) : (
    <span className="inline-block h-12 w-16 rounded-sm border border-border bg-bg-elevated" />
  )
}

export function ImportarDemandasDialog({
  obra,
  tipos,
  locais,
  equipes,
  frentes,
  open,
  onOpenChange
}: {
  obra: { id: string; empresa_id: string }
  tipos: TipoDemandaComUso[]
  locais: LocalDemanda[]
  equipes: EquipeDemanda[]
  frentes: { id: string; nome: string }[]
  open: boolean
  onOpenChange: (o: boolean) => void
}): ReactNode {
  // organograma: a aba vai para uma equipe ou para um tipo (a equipe sai da base dela na rodovia de cada item)
  const organograma = equipes.some((e) => !!e.frente_id)
  const importar = useImportarDemandas()
  const desfazer = useDesfazerImportacaoDemandas()
  const existentes = useQuery({
    queryKey: ['conserva', 'demandas', 'existentes', obra.id],
    enabled: open,
    queryFn: () => carregarExistentes(obra.id)
  })
  const [passo, setPasso] = useState<Passo>('arquivo')
  const [arquivo, setArquivo] = useState<string | null>(null)
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [planilha, setPlanilha] = useState<PlanilhaDemandas | null>(null)
  const [mapa, setMapa] = useState<MapaDemandas | null>(null)
  const [soProblemas, setSoProblemas] = useState(false)
  const [progresso, setProgresso] = useState('')
  const [tentou, setTentou] = useState(false)
  const [resultado, setResultado] = useState<
    (DemandasImportacaoResultado & { fotos: number; falhas: number; atendidos: number }) | null
  >(null)
  const input = useRef<HTMLInputElement>(null)

  const cadastro: CadastroDemandas = useMemo(
    () => ({
      tipos: tipos.map((t) => ({ id: t.id, nome: t.nome, ativo: t.ativo })),
      locais,
      equipes,
      frentes,
      existentes: existentes.data ?? []
    }),
    [tipos, locais, equipes, frentes, existentes.data]
  )
  const previa = useMemo(
    () => (planilha && mapa ? montarPrevia(planilha, cadastro, mapa) : null),
    [planilha, mapa, cadastro]
  )
  const novas = previa?.demandas.filter((d) => !d.existente) ?? []
  /** "Manual 01 (5) · Manual 02 (7)": como os itens novos da aba foram distribuídos às equipes */
  const distribuicao = (aba: string): string | null => {
    if (!organograma) return null
    const n = new Map<string, number>()
    for (const it of novas.flatMap((d) => d.itens))
      if (it.aba === aba && it.equipe_id) n.set(it.equipe_id, (n.get(it.equipe_id) ?? 0) + 1)
    if (n.size < 1 || mapa?.grupos[aba]?.equipe_id) return null
    return [...n.entries()]
      .map(([id, k]) => `${equipes.find((e) => e.id === id)?.nome ?? '?'} (${k})`)
      .join(' · ')
  }
  const jaExistem = previa?.demandas.filter((d) => d.existente) ?? []
  const itensNovos = novas.flatMap((d) => d.itens)
  const envio = previa ? fotosParaEnviar(previa) : []
  const atendidos = itensNovos.filter((i) => i.correcoes.length > 0).length
  // os itens na ordem da planilha (aba, linha), com os recusados no lugar deles
  const abaOrdem = new Map((planilha?.abas ?? []).map((a, i) => [a.nome, i]))
  const ordenados = (
    previa ? [...previa.demandas.flatMap((d) => d.itens), ...previa.recusados] : []
  ).sort((a, b) => (abaOrdem.get(a.aba) ?? 0) - (abaOrdem.get(b.aba) ?? 0) || a.linha - b.linha)
  const visiveis = ordenados.filter((i) => !soProblemas || i.erros.length || i.avisos.length)
  const agora = agoraCampoDataHora()
  const avisosPrevia = previa
    ? [
        ...previa.avisosGerais,
        ...(previa.abasIgnoradas.length
          ? [`Abas sem as colunas de demanda ficam de fora: ${previa.abasIgnoradas.join(', ')}`]
          : []),
        ...jaExistem.map(
          (d) =>
            `${d.tipoNome} ${d.numero} já existe nesta obra: fica de fora (${contar(d.itens.length, 'item', 'itens')})`
        )
      ]
    : []
  const erroRecebida =
    tentou && mapa && (!mapa.recebidaEm || mapa.recebidaEm > agora)
      ? 'Informe quando a planilha chegou (não pode ser no futuro).'
      : undefined
  const erroTipo = tentou && mapa && !mapa.tipoId ? 'Escolha o tipo das demandas.' : undefined

  const escolher = async (f: File): Promise<void> => {
    setErro(null)
    setLendo(true)
    setArquivo(f.name)
    try {
      const p = await lerPlanilhaDemandas(await f.arrayBuffer())
      if (!p.abas.some((a) => a.cabecalho != null)) {
        setErro(
          'Nenhuma aba tem as colunas de uma planilha de demandas (RODOVIA, SENTIDO, KM, ELEMENTO, Nº…). Confira o arquivo.'
        )
        return
      }
      setPlanilha(p)
      setMapa(sugerirMapa(p, cadastro, agoraCampoDataHora()))
      setTentou(false)
      setPasso('previa')
    } catch (e) {
      setErro(
        `Não foi possível ler o arquivo. ${(e as Error).message || 'Confira se é uma planilha .xlsx.'}`
      )
    } finally {
      setLendo(false)
    }
  }

  const gravar = async (): Promise<void> => {
    setTentou(true)
    if (
      !previa ||
      !mapa ||
      !planilha ||
      !mapa.tipoId ||
      !mapa.recebidaEm ||
      mapa.recebidaEm > agoraCampoDataHora()
    )
      return
    setErro(null)
    setPasso('gravando')
    const enviadas = new Map<string, DemandaFotoEntrada>()
    const jpegs = new Map<string, Promise<{ blob: Blob; width: number; height: number }>>()
    let feitas = 0
    let falhas = 0
    try {
      setProgresso(`Enviando as fotos: 0 de ${envio.length}`)
      await emParalelo(envio, 3, async (f) => {
        try {
          let j = jpegs.get(f.foto.caminho)
          if (!j) {
            j = planilha.lerFoto(f.foto.caminho).then((b) =>
              paraJpeg(
                new Blob([new Uint8Array(b)], {
                  type: MIME[tipoDaImagem(b) ?? 'png'] ?? 'image/png'
                })
              )
            )
            jpegs.set(f.foto.caminho, j)
          }
          enviadas.set(f.chave, await subirFotoDemanda(obra, await j))
        } catch {
          falhas++
        }
        feitas++
        setProgresso(`Enviando as fotos: ${feitas} de ${envio.length}`)
      })
      setProgresso('Gravando as demandas…')
      const lote = loteDaPrevia(previa, mapa, arquivo ?? 'planilha.xlsx', enviadas)
      const r = await importar.mutateAsync({ obra_id: obra.id, lote })
      setResultado({ ...r, fotos: enviadas.size, falhas, atendidos })
      setPasso('resultado')
      toast.success(
        `Importação concluída: ${contar(r.demandas.length, 'demanda', 'demandas')}, ${contar(r.itens, 'item', 'itens')}.`
      )
    } catch (e) {
      await descartarArquivos([...enviadas.values()].map((x) => x.storage_key))
      setErro(`Nada foi gravado. ${(e as Error).message}`)
      setPasso('previa')
    } finally {
      setProgresso('')
    }
  }

  const fechar = (o: boolean): void => {
    if (!o) {
      setPasso('arquivo')
      setPlanilha(null)
      setMapa(null)
      setResultado(null)
      setErro(null)
      setArquivo(null)
    }
    onOpenChange(o)
  }

  const setGrupo = (aba: string, p: Partial<MapaDemandas['grupos'][string]>): void =>
    setMapa((m) => (m ? { ...m, grupos: { ...m.grupos, [aba]: { ...m.grupos[aba]!, ...p } } } : m))

  const localDoItem = (i: ItemPrevia): string => {
    const local = locais.find((l) => l.id === i.trecho_id)
    return [
      i.trecho_nome ?? i.rodovia ?? '—',
      i.km_texto ? `km ${i.km_texto}` : null,
      i.lado ? rotuloLado(i.lado, local?.lado_rotulos) : i.lado_texto ? `(${i.lado_texto})` : null
    ]
      .filter(Boolean)
      .join(' · ')
  }

  return (
    <Dialog
      open={open}
      onOpenChange={fechar}
      size={passo === 'arquivo' ? 'md' : 'full'}
      disableDismiss={passo === 'gravando'}
      manterAoClicarFora
    >
      <DialogHeader className="shrink-0">
        <DialogTitle>Importar a planilha de demandas</DialogTitle>
        <DialogDescription>
          {passo === 'arquivo'
            ? 'Envie a planilha do cliente (.xlsx): uma aba por equipe, uma linha por item, com as fotos nas células.'
            : passo === 'previa'
              ? 'Confira as associações e cada item. Nada é gravado antes de importar.'
              : passo === 'gravando'
                ? 'Gravando, sem fechar a janela.'
                : 'Resultado da importação.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody
        className={cn('space-y-4', passo !== 'arquivo' && 'min-h-0 flex-1 overflow-y-auto')}
      >
        <DialogErrorBanner message={erro} />
        {passo === 'arquivo' ? (
          <div className="space-y-3 rounded border border-border bg-bg-panel p-3">
            <p className="text-sm text-text-muted">
              As colunas são lidas pelo cabeçalho (RODOVIA, SENTIDO, KM INICIAL, KM FINAL, ELEMENTO,
              AÇÃO, EVIDÊNCIA, CORREÇÃO, Nº, DATA LIMITE); as outras (TIPO, DIMENSÃO…) ficam no
              detalhe do item. Linhas com o mesmo número viram uma demanda.
            </p>
            {tipos.filter((t) => t.ativo).length === 0 ? (
              <p className="text-sm text-warn">
                A obra não tem tipo de demanda ativo: cadastre um em Planejamento › Parametrização
                antes de importar.
              </p>
            ) : null}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => input.current?.click()}
                disabled={lendo || existentes.isLoading}
              >
                {lendo ? <Loader2 size={12} className="animate-spin" /> : <FileUp size={12} />}
                {lendo ? 'Lendo o arquivo…' : 'Escolher arquivo'}
              </Button>
              {arquivo ? <span className="truncate text-sm text-text-muted">{arquivo}</span> : null}
            </div>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xlsm"
              className="hidden"
              aria-label="Planilha de demandas do cliente (.xlsx)"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void escolher(f)
                e.target.value = ''
              }}
            />
          </div>
        ) : null}

        {passo === 'previa' && planilha && mapa && previa ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Campo rotulo="Tipo das demandas" obrigatorio erro={erroTipo}>
                <Select
                  value={mapa.tipoId ?? ''}
                  onChange={(e) => setMapa({ ...mapa, tipoId: e.target.value || null })}
                >
                  <option value="">Escolha o tipo</option>
                  {tipos
                    .filter((t) => t.ativo)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nome}
                        {t.prazo_horas ? ` (${t.prazo_horas} h)` : ''}
                      </option>
                    ))}
                </Select>
              </Campo>
              <Campo rotulo="Quem mandou">
                <Input
                  value={mapa.origem}
                  onChange={(e) => setMapa({ ...mapa, origem: e.target.value })}
                  placeholder="Ex.: fiscal"
                />
              </Campo>
              <Campo
                rotulo="Recebida em"
                obrigatorio
                erro={erroRecebida}
                dica="Também é quando contam como atendidos os itens que já vieram com a foto de correção."
              >
                <Input
                  type="datetime-local"
                  value={mapa.recebidaEm}
                  max={agora}
                  onChange={(e) => setMapa({ ...mapa, recebidaEm: e.target.value })}
                />
              </Campo>
            </div>

            <FaixaIndicadores rotulo="Resumo da prévia">
              <Indicador
                rotulo="Demandas novas"
                valor={<span className="tabular">{novas.length.toLocaleString('pt-BR')}</span>}
                tom="success"
                tamanho="sm"
              />
              <Indicador
                rotulo="Itens para importar"
                valor={<span className="tabular">{itensNovos.length.toLocaleString('pt-BR')}</span>}
                tamanho="sm"
              />
              <Indicador
                rotulo="Fotos para enviar"
                valor={<span className="tabular">{envio.length.toLocaleString('pt-BR')}</span>}
                tamanho="sm"
              />
              <Indicador
                rotulo="Itens já atendidos"
                titulo={`Vieram com a foto de correção: entram atendidos (${OBS_ATENDIDO_ANTES.toLowerCase()})`}
                valor={<span className="tabular">{atendidos.toLocaleString('pt-BR')}</span>}
                tamanho="sm"
              />
              <Indicador
                rotulo="Já existem (ficam de fora)"
                valor={<span className="tabular">{jaExistem.length.toLocaleString('pt-BR')}</span>}
                tom={jaExistem.length ? 'warn' : 'neutro'}
                tamanho="sm"
              />
              <Indicador
                rotulo="Linhas recusadas"
                valor={
                  <span className="tabular">{previa.recusados.length.toLocaleString('pt-BR')}</span>
                }
                tom={previa.recusados.length ? 'danger' : 'neutro'}
                tamanho="sm"
              />
            </FaixaIndicadores>

            {avisosPrevia.length ? (
              <ul className="space-y-1 text-sm text-text">
                {avisosPrevia.map((a, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden />{' '}
                    {a}
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <section aria-label="Abas e grupos" className="rounded border border-border">
                <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                  Abas (grupos) e a quem atribuir
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className={CAB}>
                        <th className="px-3 py-1.5 text-left">Aba</th>
                        <th className="px-2 py-1.5 text-right">Linhas</th>
                        <th className="px-2 py-1.5 text-right">Fotos</th>
                        <th className="px-2 py-1.5 text-left">
                          {organograma ? 'Distribuir para' : 'Equipe'}
                        </th>
                        {!organograma && <th className="px-2 py-1.5 text-left">Frente</th>}
                        <th className="px-2 py-1.5 text-left">Importar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {planilha.abas
                        .filter((a) => a.cabecalho != null)
                        .map((a) => {
                          const g = mapa.grupos[a.nome]!
                          return (
                            <tr key={a.nome} className="border-t border-border">
                              <td className="px-3 py-1.5 font-medium text-text">{a.nome}</td>
                              <td className="px-2 py-1.5 text-right tabular text-text-muted">
                                {a.linhas.length}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular text-text-muted">
                                {a.linhas.reduce(
                                  (s, l) => s + l.evidencias.length + l.correcoes.length,
                                  0
                                )}
                              </td>
                              {organograma ? (
                                <td className="px-2 py-1.5">
                                  <div className="w-56">
                                    <Select
                                      value={
                                        g.equipe_id
                                          ? `equipe:${g.equipe_id}`
                                          : g.frente_id
                                            ? `tipo:${g.frente_id}`
                                            : ''
                                      }
                                      aria-label={`Para quem vão os itens da aba ${a.nome}`}
                                      onChange={(e) => {
                                        const [qual, id] = e.target.value.split(':')
                                        setGrupo(a.nome, {
                                          equipe_id: qual === 'equipe' ? (id ?? null) : null,
                                          frente_id: qual === 'tipo' ? (id ?? null) : null
                                        })
                                      }}
                                      className="h-7"
                                    >
                                      <option value="">Sem equipe</option>
                                      <optgroup label="Tipo de equipe (pela base na rodovia)">
                                        {frentes.map((f) => (
                                          <option key={f.id} value={`tipo:${f.id}`}>
                                            {f.nome}
                                          </option>
                                        ))}
                                      </optgroup>
                                      <optgroup label="Equipe">
                                        {equipes.map((q) => (
                                          <option key={q.id} value={`equipe:${q.id}`}>
                                            {q.nome}
                                          </option>
                                        ))}
                                      </optgroup>
                                    </Select>
                                  </div>
                                  {distribuicao(a.nome) && (
                                    <p className="mt-1 text-xs text-text-muted">
                                      {distribuicao(a.nome)}
                                    </p>
                                  )}
                                </td>
                              ) : (
                                <>
                                <td className="px-2 py-1.5">
                                  <div className="w-48">
                                    <Select
                                      value={g.equipe_id ?? ''}
                                      aria-label={`Equipe da aba ${a.nome}`}
                                      onChange={(e) =>
                                        setGrupo(a.nome, { equipe_id: e.target.value || null })
                                      }
                                      className="h-7"
                                    >
                                      <option value="">Sem equipe</option>
                                      {equipes.map((q) => (
                                        <option key={q.id} value={q.id}>
                                          {q.nome}
                                        </option>
                                      ))}
                                    </Select>
                                  </div>
                                </td>
                                <td className="px-2 py-1.5">
                                  <div className="w-48">
                                    <Select
                                      value={g.frente_id ?? ''}
                                      aria-label={`Frente da aba ${a.nome}`}
                                      onChange={(e) =>
                                        setGrupo(a.nome, { frente_id: e.target.value || null })
                                      }
                                      className="h-7"
                                    >
                                      <option value="">Sem frente</option>
                                      {frentes.map((f) => (
                                        <option key={f.id} value={f.id}>
                                          {f.nome}
                                        </option>
                                      ))}
                                    </Select>
                                  </div>
                                </td>
                                </>
                              )}
                              <td className="px-2 py-1.5">
                                <label className="flex items-center gap-1.5 text-sm text-text">
                                  <input
                                    type="checkbox"
                                    checked={g.importar}
                                    onChange={(e) =>
                                      setGrupo(a.nome, { importar: e.target.checked })
                                    }
                                    className="h-4 w-4 accent-[var(--accent)]"
                                  />
                                  {g.importar ? 'Sim' : 'Não'}
                                </label>
                              </td>
                            </tr>
                          )
                        })}
                    </tbody>
                  </table>
                </div>
              </section>
              <section aria-label="Rodovias" className="rounded border border-border">
                <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                  Rodovias (coluna RODOVIA)
                </h3>
                <table className="w-full text-sm">
                  <tbody>
                    {previa.rodovias.map((r) => (
                      <tr key={r.chave} className="border-t border-border first:border-t-0">
                        <td className="px-3 py-1.5 text-text">
                          {r.texto}{' '}
                          <span className="text-xs text-text-muted">
                            ({contar(r.itens, 'item', 'itens')})
                          </span>
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="w-48">
                            <Select
                              value={mapa.locais[r.chave] ?? ''}
                              aria-label={`Local da rodovia ${r.texto}`}
                              onChange={(e) =>
                                setMapa({
                                  ...mapa,
                                  locais: { ...mapa.locais, [r.chave]: e.target.value || null }
                                })
                              }
                              className="h-7"
                            >
                              <option value="">Sem local (fica o texto)</option>
                              {locais
                                .filter((l) => l.tipo === 'eixo')
                                .map((l) => (
                                  <option key={l.id} value={l.id}>
                                    {l.nome}
                                  </option>
                                ))}
                            </Select>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>

            <section aria-label="Demandas da planilha" className="rounded border border-border">
              <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                Demandas
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className={CAB}>
                      <th className="px-3 py-1.5 text-left">Demanda</th>
                      <th className="px-2 py-1.5 text-right">Itens</th>
                      <th className="px-2 py-1.5 text-right">Fotos</th>
                      <th className="px-2 py-1.5 text-left">Grupos</th>
                      <th className="px-2 py-1.5 text-left">Menor prazo</th>
                      <th className="px-2 py-1.5 text-left">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previa.demandas.map((d) => (
                      <tr key={d.chave} className="border-t border-border">
                        <td className="px-3 py-1.5 font-medium text-text tabular">
                          {d.tipoNome} {d.numero}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">{d.itens.length}</td>
                        <td className="px-2 py-1.5 text-right tabular text-text-muted">
                          {d.itens.reduce(
                            (s, i) => s + i.evidencias.length + i.correcoes.length,
                            0
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-text-muted">
                          {[...new Set(d.itens.map((i) => i.grupo))].join(', ')}
                        </td>
                        <td className="px-2 py-1.5 tabular">
                          {d.prazo
                            ? prazoBR(/T/.test(d.prazo) ? d.prazo : `${d.prazo}T23:59:59-03:00`)
                            : '—'}
                        </td>
                        <td className="px-2 py-1.5">
                          {d.existente ? (
                            <Badge variant="warn">Já existe: fica de fora</Badge>
                          ) : (
                            <Badge variant="success">Nova</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section aria-label="Itens da prévia" className="rounded border border-border">
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                <h3 className="text-md font-semibold text-text">Itens</h3>
                <label className="ml-auto flex items-center gap-1.5 text-sm text-text-muted">
                  <input
                    type="checkbox"
                    checked={soProblemas}
                    onChange={(e) => setSoProblemas(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Só com erro ou aviso
                </label>
              </div>
              <div
                className="max-h-[56vh] overflow-auto"
                tabIndex={0}
                role="region"
                aria-label="Prévia dos itens"
              >
                <table className="w-full min-w-[1100px] text-sm" data-sem-ajuste>
                  <thead>
                    <tr className={CAB}>
                      <th className="px-3 py-1.5 text-left">Evidência</th>
                      <th className="px-2 py-1.5 text-left">Aba · linha</th>
                      <th className="px-2 py-1.5 text-left">Nº</th>
                      <th className="px-2 py-1.5 text-left">Local · km · lado</th>
                      <th className="px-2 py-1.5 text-left">Elemento — ação</th>
                      <th className="px-2 py-1.5 text-left">Data limite</th>
                      <th className="px-2 py-1.5 text-left">Situação</th>
                      <th className="px-2 py-1.5 text-left">Mensagens</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.slice(0, MAX_LINHAS).map((i) => {
                      const existe = previa.demandas.find((d) => d.itens.includes(i))?.existente
                      return (
                        <tr
                          key={`${i.aba}-${i.linha}`}
                          className={cn(
                            'border-t border-border align-top',
                            i.erros.length && 'bg-danger/5'
                          )}
                        >
                          <td className="px-3 py-1">
                            {i.evidencias[0] ? (
                              <Miniatura
                                planilha={planilha}
                                caminho={i.evidencias[0].caminho}
                                rotulo={`Evidência da linha ${i.linha} da aba ${i.aba}`}
                              />
                            ) : (
                              <span className="text-text-dim">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1 text-text-muted">
                            {i.aba} · {i.linha}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1 tabular">{i.numero ?? '—'}</td>
                          <td className="px-2 py-1">{localDoItem(i)}</td>
                          <td className="px-2 py-1">
                            {[i.elemento, i.acao].filter(Boolean).join(' — ') || '—'}
                            {i.detalhe ? (
                              <span className="block text-xs text-text-muted">{i.detalhe}</span>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1 tabular">
                            {i.prazo_em
                              ? prazoBR(
                                  /T/.test(i.prazo_em) ? i.prazo_em : `${i.prazo_em}T23:59:59-03:00`
                                )
                              : '—'}
                          </td>
                          <td className="px-2 py-1">
                            {i.erros.length ? (
                              <Badge variant="danger">Recusado</Badge>
                            ) : existe ? (
                              <Badge variant="warn">Fica de fora</Badge>
                            ) : i.correcoes.length ? (
                              <Badge variant="success">Já atendido</Badge>
                            ) : (
                              <Badge>Aberto</Badge>
                            )}
                            <span className="mt-0.5 block text-xs text-text-muted">
                              {contar(i.evidencias.length + i.correcoes.length, 'foto', 'fotos')}
                            </span>
                          </td>
                          <td className="px-2 py-1 text-sm">
                            {i.erros.map((e, j) => (
                              <div key={`e${j}`} className="flex items-start gap-1 text-danger">
                                <XCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                                <span>
                                  <span className="sr-only">Erro: </span>
                                  {e}
                                </span>
                              </div>
                            ))}
                            {i.avisos.map((a, j) => (
                              <div key={`a${j}`} className="flex items-start gap-1 text-text">
                                <AlertTriangle
                                  size={14}
                                  className="mt-0.5 shrink-0 text-warn"
                                  aria-hidden
                                />
                                <span>
                                  <span className="sr-only">Aviso: </span>
                                  {a}
                                </span>
                              </div>
                            ))}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {visiveis.length > MAX_LINHAS ? (
                  <p className="border-t border-border px-3 py-1.5 text-sm text-text-muted">
                    Mostrando os primeiros {MAX_LINHAS} de {visiveis.length.toLocaleString('pt-BR')}
                    . Todos os itens válidos são importados.
                  </p>
                ) : null}
              </div>
            </section>
          </>
        ) : null}

        {passo === 'gravando' ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-10 text-sm text-text-muted"
          >
            <Loader2 size={14} className="animate-spin" aria-hidden /> {progresso || 'Preparando…'}
          </div>
        ) : null}

        {passo === 'resultado' && resultado ? (
          <div className="space-y-3">
            <p role="status" className="flex items-center gap-2 text-md font-semibold text-text">
              <CheckCircle2 size={16} className="text-success" aria-hidden />
              {contar(resultado.demandas.length, 'demanda importada', 'demandas importadas')},{' '}
              {contar(resultado.itens, 'item', 'itens')} e{' '}
              {contar(resultado.fotos, 'foto', 'fotos')}.
            </p>
            <ul className="space-y-1 text-sm text-text-muted">
              {resultado.atendidos ? (
                <li>
                  {contar(resultado.atendidos, 'item entrou atendido', 'itens entraram atendidos')}{' '}
                  (vieram com a foto de correção).
                </li>
              ) : null}
              {resultado.ignoradas.length ? (
                <li>
                  {contar(
                    resultado.ignoradas.length,
                    'demanda já existia e ficou',
                    'demandas já existiam e ficaram'
                  )}{' '}
                  de fora: {resultado.ignoradas.map((d) => `${d.tipo} ${d.numero}`).join(', ')}.
                </li>
              ) : null}
              {resultado.falhas ? (
                <li className="text-warn">
                  {contar(
                    resultado.falhas,
                    'foto não pôde ser convertida e ficou',
                    'fotos não puderam ser convertidas e ficaram'
                  )}{' '}
                  de fora.
                </li>
              ) : null}
              <li>
                As demandas ficam marcadas com a importação: se algo não bater, desfaça e importe de
                novo.
              </li>
            </ul>
            <Button
              size="sm"
              variant="secondary"
              disabled={desfazer.isPending}
              onClick={() =>
                desfazer.mutate(
                  { obra_id: obra.id, importacao_id: resultado.importacao_id },
                  {
                    onSuccess: (r) => {
                      toast.success(
                        `Importação desfeita: ${contar(r.demandas, 'demanda removida', 'demandas removidas')}, ${contar(r.fotos_apagadas, 'foto apagada', 'fotos apagadas')}.`
                      )
                      fechar(false)
                    },
                    onError: (e) => setErro(`Não foi possível desfazer. ${e.message}`)
                  }
                )
              }
            >
              {desfazer.isPending ? 'Desfazendo…' : 'Desfazer esta importação'}
            </Button>
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter className="shrink-0">
        {passo === 'previa' ? (
          <>
            <Button variant="secondary" onClick={() => setPasso('arquivo')}>
              Voltar
            </Button>
            <Button
              onClick={() => void gravar()}
              disabled={novas.length === 0}
              title={
                novas.length === 0
                  ? 'Nenhuma demanda nova: confira as associações e o tipo'
                  : undefined
              }
            >
              Importar {contar(novas.length, 'demanda', 'demandas')}
            </Button>
          </>
        ) : passo === 'resultado' ? (
          <Button onClick={() => fechar(false)}>Fechar</Button>
        ) : (
          <Button variant="secondary" onClick={() => fechar(false)} disabled={passo === 'gravando'}>
            {passo === 'gravando' ? 'Gravando…' : 'Cancelar'}
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  )
}
