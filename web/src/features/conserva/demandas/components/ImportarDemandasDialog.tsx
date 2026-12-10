/**
 * Importação da planilha de demandas do cliente, com prévia em árvore (demanda › aba › item): o número agrupa os
 * itens em demandas, a rodovia vira o local e o sentido, os lados; cada item vai para uma equipe e um serviço, ou entra
 * sem equipe e aguarda a atribuição (só aparece no app depois dela). As
 * fotos de dentro das células sobem convertidas para JPEG; o item que já veio com a foto de correção entra atendido.
 * As demandas que já existem ficam de fora. Grava por `demandas_importar` (um lote, com desfazer).
 */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, XCircle } from 'lucide-react'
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
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { lerPlanilhaDemandas, tipoDaImagem, type PlanilhaDemandas } from '@/lib/xlsx/demandas/ler'
import {
  fotosParaEnviar,
  loteDaPrevia,
  montarPrevia,
  sugerirMapa,
  type CadastroDemandas,
  type EquipeDemanda,
  type LocalDemanda,
  type MapaDemandas,
  type ServicoDemanda,
  type TipoEquipeDemanda
} from '@/lib/xlsx/demandas/montar'
import type { DemandaFotoEntrada, DemandasImportacaoResultado } from '@/types/demandas'
import { descartarArquivos, emParalelo, paraJpeg, subirFotoDemanda } from '../fotos'
import {
  carregarExistentes,
  useDesfazerImportacaoDemandas,
  useImportarDemandas,
  type TipoDemandaComUso
} from '../hooks'
import { agoraCampoDataHora } from '../prazo'
import { ArvoreImportacao } from './ArvoreImportacao'

type Passo = 'arquivo' | 'previa' | 'gravando' | 'resultado'

const MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp'
}

export function ImportarDemandasDialog({
  obra,
  tipos,
  locais,
  equipes,
  frentes,
  servicos,
  open,
  onOpenChange
}: {
  obra: { id: string; empresa_id: string }
  tipos: TipoDemandaComUso[]
  locais: LocalDemanda[]
  equipes: EquipeDemanda[]
  frentes: TipoEquipeDemanda[]
  servicos: ServicoDemanda[]
  open: boolean
  onOpenChange: (o: boolean) => void
}): ReactNode {
  // organograma: cada item vai para uma equipe e um serviço do pacote do tipo dela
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
  const [progresso, setProgresso] = useState('')
  const [tentou, setTentou] = useState(false)
  const [resultado, setResultado] = useState<
    | (DemandasImportacaoResultado & {
        fotos: number
        falhas: number
        atendidos: number
        semEquipe: number
      })
    | null
  >(null)
  const input = useRef<HTMLInputElement>(null)

  const cadastro: CadastroDemandas = useMemo(
    () => ({
      tipos: tipos.map((t) => ({ id: t.id, nome: t.nome, ativo: t.ativo })),
      locais,
      equipes,
      frentes,
      servicos,
      existentes: existentes.data ?? []
    }),
    [tipos, locais, equipes, frentes, servicos, existentes.data]
  )
  const previa = useMemo(
    () => (planilha && mapa ? montarPrevia(planilha, cadastro, mapa) : null),
    [planilha, mapa, cadastro]
  )
  const novas = previa?.demandas.filter((d) => !d.existente) ?? []
  const itensNovos = novas.flatMap((d) => d.itens)
  const envio = previa ? fotosParaEnviar(previa) : []
  const atendidos = itensNovos.filter((i) => i.correcoes.length > 0).length
  // no organograma, o item com equipe precisa do serviço (o banco também confere); sem equipe, aguarda a atribuição
  const semAtribuicao = organograma
    ? itensNovos.filter((i) => !!i.equipe_id && !i.servico_id).length
    : 0
  const semEquipe = organograma ? itensNovos.filter((i) => !i.equipe_id).length : 0
  const agora = agoraCampoDataHora()
  const avisosPrevia = previa
    ? [
        ...previa.avisosGerais,
        ...(previa.abasIgnoradas.length
          ? [`Abas sem as colunas de demanda ficam de fora: ${previa.abasIgnoradas.join(', ')}`]
          : [])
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
      mapa.recebidaEm > agoraCampoDataHora() ||
      semAtribuicao > 0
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
      setResultado({ ...r, fotos: enviadas.size, falhas, atendidos, semEquipe })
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
              ? 'Confira cada item e a quem ele vai (equipe e serviço). Pode deixar sem equipe e atribuir depois. Nada é gravado antes de importar.'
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

            {previa.rodovias.length ? (
              <section
                aria-label="Rodovias"
                className="flex flex-wrap items-center gap-x-4 gap-y-2"
              >
                <h3 className="text-sm font-semibold text-text">Rodovias da planilha</h3>
                {previa.rodovias.map((r) => (
                  <div key={r.chave} className="flex items-center gap-2 text-sm">
                    <span className="text-text">
                      {r.texto}{' '}
                      <span className="text-xs text-text-muted">
                        ({contar(r.itens, 'item', 'itens')})
                      </span>
                    </span>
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
                  </div>
                ))}
              </section>
            ) : null}

            <ArvoreImportacao
              planilha={planilha}
              previa={previa}
              mapa={mapa}
              onMapa={setMapa}
              cadastro={cadastro}
              organograma={organograma}
              tentou={tentou}
            />

            {previa.recusados.length ? (
              <section aria-label="Linhas que não entram" className="rounded border border-border">
                <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                  {contar(previa.recusados.length, 'linha não entra', 'linhas não entram')}
                </h3>
                <ul className="divide-y divide-border text-sm">
                  {previa.recusados.map((i) => (
                    <li
                      key={i.chave}
                      className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-1.5"
                    >
                      <span className="whitespace-nowrap text-text-muted">
                        {i.aba} · linha {i.linha}
                      </span>
                      <span className="text-text">
                        {[i.elemento, i.acao].filter(Boolean).join(' · ') || '—'}
                      </span>
                      {i.erros.map((e, j) => (
                        <span key={j} className="flex items-start gap-1 text-danger">
                          <XCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                          <span>
                            <span className="sr-only">Erro: </span>
                            {e}
                          </span>
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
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
              {resultado.semEquipe ? (
                <li>
                  {contar(resultado.semEquipe, 'item ficou sem equipe', 'itens ficaram sem equipe')}
                  : atribua na lista de demandas (filtro “Sem equipe”) para que apareçam no app.
                </li>
              ) : null}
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
            <span className="mr-auto text-sm text-text-muted">
              {contar(itensNovos.length, 'item', 'itens')} · {contar(envio.length, 'foto', 'fotos')}
              {atendidos ? ` · ${contar(atendidos, 'já atendido', 'já atendidos')}` : ''}
              {semEquipe ? ` · ${contar(semEquipe, 'sem equipe', 'sem equipe')}` : ''}
            </span>
            <Button
              onClick={() => void gravar()}
              disabled={novas.length === 0 || semAtribuicao > 0}
              title={
                novas.length === 0
                  ? 'Nenhuma demanda nova: confira o tipo e as rodovias'
                  : semAtribuicao > 0
                    ? `Escolha o serviço de ${contar(semAtribuicao, 'item com equipe', 'itens com equipe')}`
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
