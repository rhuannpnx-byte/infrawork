import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { lerOrigemArquivo, type OrigemArquivo } from '@/lib/exifArquivo'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Camera as CameraIcon,
  ChevronRight,
  Loader2,
  RotateCcw,
  RotateCw,
  SwitchCamera,
  Upload,
  X,
} from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import {
  captureFrameFromVideo,
  openCamera,
  type CameraStream,
  type LadoDaCamera,
} from '@/core/camera/cameraStream'
import { cameraProvider } from '@/core/camera'
import {
  giroDaFoto,
  giroDoIcone,
  girarFoto,
  useOrientacaoDoAparelho,
} from '@/core/camera/orientacao'
import {
  GPS_ACCURACY_MAX_METERS,
  GPS_ACCURACY_THRESHOLD_METERS,
  isAccurateEnough,
  isUsablePosition,
  watchCurrentPosition,
  type FixedPosition,
  type GeoResult,
} from '@/core/location/GeolocationProvider'
import { releaseWakeLock, requestScreenWakeLock } from '@/core/platform/wakeLock'
import { servicosLancaveis, useCatalogo, useEixos, useObra } from '@/core/db/daos'
import { longeDaRodovia, projetarNoEixo } from '@/lib/eixoGps'
import {
  erroPosicaoFora,
  estacaInicialTexto,
  estacaParaMetros,
  linhaDoKm,
  nomePosicao,
  posicaoNaFoto,
  rotuloLocal,
  tecladoPosicao,
  textoDaPosicao,
} from '@/lib/estaca'
import { LabeledInput } from '@/features/common/fields'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PosicaoGps } from '@/features/producao/PosicaoGps'
import { cn } from '@/lib/cn'
import {
  apontaEncarregado,
  encarregadoDaEquipe,
  equipesDoEncarregado,
  obraComOrganograma,
  temEquipesVinculadas,
  tipoDaEquipe,
} from '@/lib/equipes'
import { saveFoto } from '@/features/fotos/fotoRepo'

/**
 * FotosCaptureRoute — fluxo de foto numa ÚNICA tela com 2 modos:
 *
 *   1. 'live':  câmera ao vivo + botão shutter.
 *   2. 'form':  preview da foto JÁ COM watermark queimado + pickers (serviço,
 *               encarregado, equipe, local) + estaca + obs + GPS + botões "Refazer" / "Salvar".
 *
 * O blob fica em useState local — sem Zustand atravessando rotas, sem state
 * volátil sobrevivendo a navegação acidental.
 *
 * O watermark re-renderiza sempre que os metadados mudam (debounced 300ms).
 * O usuário vê em tempo real exatamente o que vai gravar.
 */
type Mode = 'live' | 'form'

/**
 * Foto de um lançamento da sessão de produção: já sabe serviço, encarregado e equipe e fica ligada a ele. Com o
 * local (eixo), o km e o lado, a marca d'água ganha a linha "BR-060 km 388,200 Sul", como a câmera do campo carimba.
 * Foto da correção de um item de demanda (`demanda`): a marca d'água ganha também a linha "TRO 22712026 · item 1" e
 * a foto vai com o item e o papel `correcao`, na pasta `demanda/` do bucket.
 */
export interface ContextoFoto {
  producaoId: string | null
  servicoId: string | null
  servicoNome: string | null
  encarregadoId: string | null
  encarregadoNome: string | null
  equipeId: string | null
  equipeNome: string | null
  /** o eixo do lançamento (sem ele, a foto não tem a linha do km) */
  localId?: string | null
  /** o km do lançamento (o inicial), em metros internos do local */
  posicaoM?: number | null
  /** o nome do lado ("Sul") */
  ladoNome?: string | null
  /** o item de demanda que a foto responde e a linha dele na marca d'água */
  demanda?: { itemId: string; linha: string } | null
  /** o trecho programado da foto e a linha dele na marca d'água ("Programação 07/12 a 13/12") */
  programacao?: { itemId: string; linha: string } | null
  /**
   * a selfie da abertura de jornada: o id da jornada e a linha dela na marca d'água ("Abertura de jornada · Roçada
   * 02"). A câmera abre na da frente, com o botão de virar; a foto vai com o papel `jornada`, na pasta `jornada/`
   */
  jornada?: { id: string; linha: string } | null
  /** a tarefa em andamento da foto (a produção sem tarefa iniciada): a foto fica com ela até finalizar */
  execucaoId?: string | null
  /**
   * A foto de uma tarefa: o serviço, a equipe e o local são os da tarefa, então a conferência não pergunta nada —
   * mostra a foto com a marca d'água e só "Refazer" ou "Usar foto".
   */
  direta?: boolean
}

export function FotosCaptureRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const obra = useObra(session?.obraAtualId)
  const contexto = (useLocation().state as { foto?: ContextoFoto } | null)?.foto ?? null
  // a foto aberta por outra tela (o item de demanda, o lançamento da sessão) volta para ela; a solta, para a lista
  const voltar = () => (contexto ? navigate(-1) : navigate('/fotos'))

  const [mode, setMode] = useState<Mode>('live')
  const [rawBlob, setRawBlob] = useState<Blob | null>(null)
  const [position, setPosition] = useState<FixedPosition | null>(null)
  const [geo, setGeo] = useState<GeoResult>({ status: 'pending' })
  // foto da galeria: data/GPS do próprio arquivo (não a hora e o lugar de agora)
  const [origem, setOrigem] = useState<OrigemArquivo | null>(null)
  // sem fix bom em 20 s (ou GPS negado/indisponível) a foto pode sair sem coordenadas
  const [semGps, setSemGps] = useState(false)

  // -------------------------------------------------------------------------
  //  Provider: native (Capacitor Camera plugin com correctOrientation=true)
  //  vs web (getUserMedia + frame capture do <video>). Native resolve
  //  orientação na fonte; web precisa fallback.
  // -------------------------------------------------------------------------
  const provider = cameraProvider()
  const isNativeCamera = provider.kind === 'native'

  // -------------------------------------------------------------------------
  //  MODE 'live' — câmera ao vivo (só pra provider=web)
  // -------------------------------------------------------------------------
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [stream, setStream] = useState<CameraStream | null>(null)
  const streamRef = useRef<CameraStream | null>(null)
  // a selfie da jornada abre na câmera da frente; as outras fotos, na de trás (sem o botão de virar)
  const [lado, setLado] = useState<LadoDaCamera>(contexto?.jornada ? 'user' : 'environment')
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [shooting, setShooting] = useState(false)
  // a foto segue a posição do celular: deitado, sai em paisagem (o app instalado não gira a tela)
  const orientacao = useOrientacaoDoAparelho(authed && mode === 'live' && !isNativeCamera)
  const giroIcone = giroDoIcone(orientacao.aparelho, orientacao.tela)

  // GPS sempre ativo em mode=live (qualquer provider) — gate do botão shutter.
  useEffect(() => {
    if (!authed || mode !== 'live') return
    let cancelled = false

    const stopWatch = watchCurrentPosition((r) => {
      if (cancelled) return
      setGeo(r)
      if (r.status === 'ok' && r.position) setPosition(r.position)
    })

    // Pre-warm do chunk do WatermarkRenderer enquanto operador alinha a foto.
    void import('@/core/camera/WatermarkRenderer').catch(() => {})

    return () => {
      cancelled = true
      stopWatch()
    }
  }, [authed, mode])

  // Stream do <video> + wake lock — APENAS pro provider web (getUserMedia).
  // No native, a câmera é aberta sob demanda pelo Capacitor plugin; sem stream
  // contínuo, sem <video>, sem necessidade de wake lock (UI nativa cuida).
  useEffect(() => {
    if (!authed || mode !== 'live' || isNativeCamera) return
    let cancelled = false
    let wakeLock: Awaited<ReturnType<typeof requestScreenWakeLock>> = null

    void requestScreenWakeLock().then((w) => {
      if (cancelled) void releaseWakeLock(w)
      else wakeLock = w
    })

    openCamera(lado)
      .then((s) => {
        if (cancelled) {
          s.stop()
          return
        }
        streamRef.current = s
        setStream(s)
        if (videoRef.current) videoRef.current.srcObject = s.stream
      })
      .catch((e) => {
        if (cancelled) return
        setCameraError(e instanceof Error ? e.message : 'Câmera indisponível')
      })

    return () => {
      cancelled = true
      void releaseWakeLock(wakeLock)
      // sair da tela (ou do modo câmera) desliga a câmera — antes ela ficava ligada em segundo plano
      streamRef.current?.stop()
      streamRef.current = null
    }
  }, [authed, mode, isNativeCamera, lado])

  useEffect(() => {
    if (mode !== 'live') return
    if (geo.status === 'denied' || geo.status === 'unavailable') {
      setSemGps(true)
      return
    }
    const t = setTimeout(() => setSemGps(true), 20_000)
    return () => clearTimeout(t)
  }, [mode, geo.status])
  const podeFotografar = isUsablePosition(position) || semGps

  // Limpa stream quando sai do mode 'live'
  useEffect(() => {
    if (mode !== 'live') {
      stream?.stop()
      setStream(null)
    }
    return () => {
      stream?.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // a obra vem da sessão (síncrona); o registro da obra no Dexie pode estar carregando — não redirecionar por ele.
  if (!authed) return <Navigate to="/login" replace />
  if (session?.obraAtualId == null) return <Navigate to="/" replace />

  async function handleCapture() {
    if (!videoRef.current) return
    setShooting(true)
    try {
      const blob = await captureFrameFromVideo(
        videoRef.current,
        0.92,
        giroDaFoto(orientacao.aparelho, orientacao.tela, lado),
      )
      stream?.stop()
      setStream(null)
      setRawBlob(blob)
      setMode('form')
    } catch (e) {
      setCameraError(e instanceof Error ? e.message : 'Falha ao capturar')
    } finally {
      setShooting(false)
    }
  }

  // Captura via plugin nativo Capacitor Camera (Android). Abre UI nativa do
  // sistema — autofocus, flash, zoom, e orientação tudo corrigido na fonte
  // (correctOrientation=true em nativeCameraProvider.ts). Sem stream contínuo
  // no <video>, sem rotação manual, sem dor.
  async function handleNativeCapture() {
    if (provider.kind !== 'native') return
    setShooting(true)
    try {
      const photo = await provider.capture()
      setRawBlob(photo.blob)
      setMode('form')
    } catch (e) {
      // User pode ter cancelado a UI nativa — não tratar como erro fatal.
      const msg = e instanceof Error ? e.message : String(e)
      if (!/cancel/i.test(msg)) {
        setCameraError(msg)
      }
    } finally {
      setShooting(false)
    }
  }

  async function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const o = await lerOrigemArquivo(file)
    stream?.stop()
    setStream(null)
    setOrigem(o)
    setRawBlob(file)
    setMode('form')
  }

  function handleRetake() {
    setOrigem(null)
    setRawBlob(null)
    setMode('live')
  }

  /** "Girar" na conferência: a foto vira 90° de cada vez (para quando o aparelho não disse de que lado estava). */
  async function handleGirar() {
    if (!rawBlob) return
    setRawBlob(await girarFoto(rawBlob))
  }

  // ─────────────────────────────────────────────────────────────────────────
  // MODE 'live' — branch entre provider nativo (UI Android sistema) vs web
  // (stream getUserMedia + <video> + canvas).
  if (mode === 'live' && isNativeCamera) {
    return (
      <main className="grid h-svh grid-rows-[auto_1fr_auto] overflow-hidden bg-bg-base">
        <header className="flex items-center justify-between border-b border-border pb-2 pt-safe-plus-2 px-safe-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={voltar}
            aria-label="Voltar"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-base font-semibold text-on-surface">Tirar foto</h1>
          <GeoBadge geo={geo} />
        </header>

        {/* Tela central de instrução — UI nativa abre sob demanda. */}
        <div className="flex flex-col items-center justify-center gap-6 p-6 text-center">
          <CameraIcon className="h-24 w-24 text-on-surface-dim" />
          <div>
            <p className="text-lg font-medium text-on-surface">Pronto para tirar a foto</p>
            <p className="mt-1 text-sm text-on-surface-dim">
              A câmera do aparelho abre ao tocar no botão abaixo.
            </p>
          </div>
          {cameraError && (
            <p role="alert" className="text-sm text-bad">
              {cameraError}
            </p>
          )}
          <GpsGateMessage geo={geo} position={position} semGps={semGps} />
        </div>

        <div className="border-t border-border pt-3 pb-safe-plus-3 px-safe-4">
          <Button
            variant="primary"
            size="lg"
            onClick={handleNativeCapture}
            // mesma regra do caminho com a câmera na tela: sem GPS em 20 s (ou negado) a foto sai sem coordenadas
            disabled={!podeFotografar || shooting}
            className="w-full"
          >
            <CameraIcon className="h-5 w-5" />
            <span>{shooting ? 'Abrindo câmera…' : 'Tirar foto'}</span>
          </Button>
        </div>
      </main>
    )
  }

  if (mode === 'live') {
    return (
      // Grid 3-rows com `h-svh` (altura fixa do viewport) e overflow-hidden:
      // garante header + preview + footer sempre encaixados sem scroll. Antes
      // era `min-h-svh flex flex-col` com header absolute — em viewports curtas
      // o footer com shutter saía pra fora e o operador precisava scrollar.
      <main className="grid h-svh grid-rows-[auto_1fr_auto] overflow-hidden bg-black">
        <header className="relative z-10 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent pb-3 pt-safe-plus-3 px-safe-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={voltar}
            aria-label="Voltar"
            className="text-white hover:bg-white/10"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="sr-only">Tirar foto</h1>
          {orientacao.autorizar && (
            <button
              type="button"
              onClick={() => void orientacao.autorizar?.()}
              className="rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white"
              data-testid="autorizar-orientacao"
            >
              Ativar foto deitada
            </button>
          )}
          <GeoBadge geo={geo} />
        </header>

        <div className="flex items-center justify-center overflow-hidden bg-black">
          {cameraError ? (
            <div className="p-6 text-center text-white">
              <p className="font-medium">Câmera indisponível</p>
              <p className="mt-2 text-sm opacity-80">{cameraError}</p>
              <p className="mt-3 text-xs opacity-80">
                Use o botão da esquerda, abaixo, para escolher uma foto da galeria.
              </p>
            </div>
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              // a câmera da frente aparece como espelho (a foto sai do jeito certo)
              className={cn('h-full w-full object-contain', lado === 'user' && '-scale-x-100')}
              data-testid="camera-ao-vivo"
              data-lado={lado}
            />
          )}
        </div>

        <div className="flex flex-col items-center gap-2 bg-black/90 pt-3 pb-safe-plus-3 px-safe-4">
          {/* GATE: shutter só libera com GPS abaixo de N metros de precisão.
              Operador vê motivo claro pra espera + accuracy em tempo real. */}
          <GpsGateMessage geo={geo} position={position} semGps={semGps} sobreCamera />
          <div className="flex w-full items-center justify-center gap-8">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-30"
              aria-label="Enviar foto da galeria"
            >
              {/* os ícones giram com o aparelho: é o sinal de que a foto vai sair deitada */}
              <Upload
                className="h-5 w-5 transition-transform duration-200"
                style={{ transform: `rotate(${giroIcone}deg)` }}
              />
            </button>

            <button
              type="button"
              onClick={handleCapture}
              disabled={!stream || shooting || !podeFotografar}
              className="relative h-16 w-16 rounded-full border-4 border-white disabled:cursor-not-allowed disabled:opacity-30"
              aria-label={podeFotografar ? 'Tirar foto' : 'Aguarde GPS'}
              data-testid="disparar-foto"
              data-giro={giroIcone}
            >
              <span className="absolute inset-2 flex items-center justify-center rounded-full bg-white">
                <CameraIcon
                  className="h-6 w-6 text-black/70 transition-transform duration-200"
                  style={{ transform: `rotate(${giroIcone}deg)` }}
                  aria-hidden
                />
              </span>
            </button>

            {contexto?.jornada ? (
              <button
                type="button"
                onClick={() => {
                  setStream(null)
                  setLado((l) => (l === 'user' ? 'environment' : 'user'))
                }}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                aria-label={lado === 'user' ? 'Usar a câmera de trás' : 'Usar a câmera da frente'}
                data-testid="virar-camera"
              >
                <SwitchCamera
                  className="h-5 w-5 transition-transform duration-200"
                  style={{ transform: `rotate(${giroIcone}deg)` }}
                />
              </button>
            ) : (
              <div className="h-12 w-12" />
            )}
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => void handleFileInput(e)}
          className="hidden"
        />
      </main>
    )
  }

  // ─────────────────────────────────────────────────────────────────────────
  // MODE 'form' — preview com watermark + metadata
  return (
    <FormMode
      rawBlob={rawBlob!}
      position={
        origem
          ? origem.lat != null && origem.lng != null
            ? { lat: origem.lat, lng: origem.lng, accuracy: 0, capturedAt: origem.data.getTime() }
            : null
          : semGps && !isUsablePosition(position)
            ? null
            : position
      }
      dataFoto={origem?.data ?? null}
      obraId={session!.obraAtualId!}
      obraCodigo={obra?.codigo ?? '—'}
      contexto={contexto}
      onRetake={handleRetake}
      onGirar={handleGirar}
      onSaved={() => (contexto ? navigate(-1) : navigate('/fotos', { replace: true }))}
    />
  )
}

// ============================================================================
//  Sub-componente FormMode — separado pra ter ciclo de vida limpo (montado só
//  quando entra em 'form'; useEffects do watermark não correm em 'live')
// ============================================================================

interface FormModeProps {
  rawBlob: Blob
  position: FixedPosition | null
  /** data em que a foto foi tirada (galeria); sem valor = agora */
  dataFoto: Date | null
  obraId: string
  obraCodigo: string
  contexto: ContextoFoto | null
  onRetake: () => void
  /** gira a foto 90° no sentido horário */
  onGirar: () => Promise<void>
  onSaved: () => void
}

function FormMode({
  rawBlob,
  position,
  dataFoto,
  obraId,
  obraCodigo,
  contexto,
  onRetake,
  onGirar,
  onSaved,
}: FormModeProps) {
  const [girando, setGirando] = useState(false)
  const [quando] = useState(() => dataFoto ?? new Date())
  const catalogo = useCatalogo(obraId)
  const eixos = useEixos(obraId)
  const encarregados = catalogo?.encarregados ?? []
  const todasEquipes = catalogo?.equipes ?? []

  const [servicoId, setServicoId] = useState<string | null>(contexto?.servicoId ?? null)
  const [servicoNome, setServicoNome] = useState<string | null>(contexto?.servicoNome ?? null)
  const [encarregadoId, setEncarregadoId] = useState<string | null>(contexto?.encarregadoId ?? null)
  const [encarregadoNome, setEncarregadoNome] = useState<string | null>(
    contexto?.encarregadoNome ?? null,
  )
  const [equipeId, setEquipeId] = useState<string | null>(contexto?.equipeId ?? null)
  const [equipeNome, setEquipeNome] = useState<string | null>(contexto?.equipeNome ?? null)
  // obra que não aponta o encarregado: a foto pede só a equipe, e o encarregado vem dela
  const aponta = apontaEncarregado(catalogo)
  const equipes = aponta ? equipesDoEncarregado(todasEquipes, encarregadoId) : todasEquipes
  // Obra montada pelo organograma: a lista de serviços é o pacote do tipo da equipe da foto (o que ela lança), não
  // todos os serviços da obra. A conta de uma equipe só já entra com ela.
  const organograma = obraComOrganograma(catalogo)
  const equipeUnica = organograma && todasEquipes.length === 1 ? todasEquipes[0]! : null
  useEffect(() => {
    if (!equipeUnica || equipeId) return
    setEquipeId(equipeUnica.id)
    setEquipeNome(equipeUnica.nome)
    if (!encarregadoId) {
      const enc = encarregadoDaEquipe(catalogo, equipeUnica.id)
      setEncarregadoId(enc?.id ?? null)
      setEncarregadoNome(enc?.nome ?? null)
    }
    // só ao receber o catálogo: depois disso a equipe é a que a pessoa escolher
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipeUnica?.id])
  const servicos = servicosLancaveis(catalogo, organograma ? tipoDaEquipe(catalogo, equipeId) : null)
  const [obs, setObs] = useState('')

  const [picker, setPicker] = useState<'servico' | 'encarregado' | 'equipe' | 'local' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Preview state — APENAS useState (sem ref). Reset acontece no onRetake do pai
  // que desmonta FormMode, então não há bug de "stamped zerado durante render".
  const [stampedBlob, setStampedBlob] = useState<Blob | null>(null)
  const [stampedUrl, setStampedUrl] = useState<string | null>(null)
  const [dims, setDims] = useState<{ width: number; height: number } | null>(null)
  const [rendering, setRendering] = useState(false)
  const [erroAoSalvar, setErroAoSalvar] = useState(false)
  const renderSeqRef = useRef(0)

  // a linha da tarefa na marca d'água: o item de demanda (foto da correção) ou o trecho programado
  const linhaDemanda =
    contexto?.demanda?.linha ?? contexto?.programacao?.linha ?? contexto?.jornada?.linha ?? null

  // Local e estaca da foto (migração 0098): o seletor do local, a estaca digitada e "Usar a posição da foto", como no
  // lançamento da conserva. A foto de um lançamento começa no local dele, com a estaca pela posição do celular no
  // eixo (o que a câmera do campo carimba) ou, sem GPS perto do eixo, a do lançamento.
  const locais = useMemo(() => catalogo?.locais ?? [], [catalogo])
  const [localId, setLocalId] = useState<string | null>(contexto?.localId ?? null)
  const local = localId ? (locais.find((l) => l.id === localId) ?? null) : null
  const kmDoLancamento = useMemo(() => {
    const l = contexto?.localId ? locais.find((x) => x.id === contexto.localId) : null
    if (!l || l.tipo !== 'eixo') return ''
    const eixo = (eixos ?? []).find((e) => e.trechoId === l.id)
    const p = eixo && position ? projetarNoEixo(eixo, position.lat, position.lng) : null
    const m = p && !longeDaRodovia(p) ? Math.round(p.posicao_m) : (contexto?.posicaoM ?? null)
    return m == null ? '' : (textoDaPosicao(l, m) ?? '')
  }, [locais, eixos, position, contexto?.localId, contexto?.posicaoM])
  // o que foi digitado ou veio da posição; null = ainda o do lançamento
  const [kmEditado, setKmEditado] = useState<string | null>(null)
  const kmTexto = kmEditado ?? (localId === (contexto?.localId ?? null) ? kmDoLancamento : '')
  const metros =
    local && local.tipo === 'eixo' && kmTexto.trim() ? estacaParaMetros(local, kmTexto) : null
  const erroKm =
    local && local.tipo === 'eixo' && kmTexto.trim() && metros === null
      ? erroPosicaoFora(local)
      : null
  const ladoNome = localId && localId === contexto?.localId ? (contexto?.ladoNome ?? null) : null
  // o local e o km numa linha, para a tela e a lista ("BR-060 km 388,200 Sul"); área, ou eixo ainda sem km, só o
  // nome do local
  const linhaLocal = local
    ? ((metros != null ? linhaDoKm(local, metros, ladoNome) : null) ?? local.nome)
    : null
  // na marca d'água, o nome do local numa linha e o km embaixo ("km 388,200 · Sul")
  const nomeLocal = local?.nome ?? null
  const posicaoLocal = local && metros != null ? posicaoNaFoto(local, metros, ladoNome) : null

  // Re-renderiza watermark sempre que metadados mudam (debounced)
  useEffect(() => {
    const seq = ++renderSeqRef.current
    setRendering(true)
    setError(null)

    const handle = setTimeout(async () => {
      try {
        const { applyWatermark } = await import('@/core/camera/WatermarkRenderer')
        const stamped = await applyWatermark({
          blob: rawBlob,
          data: formatBR(quando),
          quando,
          demanda: linhaDemanda,
          local: nomeLocal,
          posicao: posicaoLocal,
          servico: servicoNome,
          encarregado: encarregadoNome,
          equipe: equipeNome,
          lat: position?.lat ?? null,
          lng: position?.lng ?? null,
          accuracy: position?.accuracy ?? null,
        })
        if (seq !== renderSeqRef.current) return // outdated
        setStampedBlob((prev) => prev ?? stamped.blob) // marca primeiro sucesso
        setStampedBlob(stamped.blob)
        setDims({ width: stamped.width, height: stamped.height })
        setStampedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev)
          return URL.createObjectURL(stamped.blob)
        })
      } catch (e) {
        if (seq !== renderSeqRef.current) return
        console.error('[FormMode] watermark falhou:', e)
        const msg = e instanceof Error ? e.message : ''
        // o código da marca d'água não veio (app aberto pela primeira vez sem rede): frase que o operador entende
        setError(
          /dynamically imported module|importing a module script|module script failed/i.test(msg)
            ? 'Esta parte do app ainda não foi baixada. Conecte-se à internet uma vez e tente de novo.'
            : msg || 'Não foi possível preparar a imagem. Tente de novo.',
        )
      } finally {
        if (seq === renderSeqRef.current) setRendering(false)
      }
    }, 300)

    return () => clearTimeout(handle)
  }, [rawBlob, servicoNome, encarregadoNome, equipeNome, position, quando, nomeLocal, posicaoLocal, linhaDemanda])

  // Cleanup do URL ao desmontar
  useEffect(() => {
    return () => {
      if (stampedUrl) URL.revokeObjectURL(stampedUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const direta = contexto?.direta === true
  const canSave = stampedBlob != null && !saving && !rendering && (direta || !erroKm)

  async function handleSave() {
    if (!stampedBlob || !dims) return
    setSaving(true)
    setError(null)
    setErroAoSalvar(false)
    try {
      await saveFoto({
        obraId,
        obraCodigo,
        producaoId: contexto?.producaoId ?? null,
        demandaItemId: contexto?.demanda?.itemId ?? null,
        demandaRotulo: contexto?.demanda ? linhaDemanda : null,
        programacaoItemId: contexto?.programacao?.itemId ?? null,
        jornadaId: contexto?.jornada?.id ?? null,
        execucaoId: contexto?.execucaoId ?? null,
        servicoId,
        servicoNome,
        encarregadoId,
        encarregadoNome,
        equipeId,
        equipeNome,
        lat: position?.lat ?? null,
        lng: position?.lng ?? null,
        accuracy: position?.accuracy || null,
        capturedAt: quando.toISOString(),
        fileBlob: stampedBlob,
        width: dims.width,
        height: dims.height,
        obs: obs.trim() || null,
        trechoId: local?.id ?? null,
        posicaoM: metros,
        localRotulo: linhaLocal,
      })
      onSaved()
    } catch (e) {
      setErroAoSalvar(true)
      setError(
        e instanceof Error ? e.message : 'A foto não foi gravada no aparelho. Tente de novo.',
      )
    } finally {
      setSaving(false)
    }
  }

  // A foto de uma tarefa: nada a preencher. A foto com a marca d'água ocupa a tela e embaixo ficam as duas saídas.
  if (direta) {
    return (
      <main className="grid h-svh grid-rows-[auto_1fr_auto] overflow-hidden bg-bg-base" data-testid="foto-direta">
        <header className="border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
          <div className="px-4 py-3">
            <h1 className="text-lg font-semibold text-on-surface">Ficou boa?</h1>
            {(linhaDemanda ?? contexto?.servicoNome) && (
              <p className="tabular truncate text-xs text-on-surface-dim" data-testid="linha-demanda">
                {linhaDemanda ?? contexto?.servicoNome}
              </p>
            )}
          </div>
        </header>
        <div className="relative flex min-h-0 items-center justify-center overflow-hidden bg-black">
          {stampedUrl ? (
            <img src={stampedUrl} alt="Foto com marca d'água" className="h-full w-full object-contain" />
          ) : error && !rendering ? (
            <p className="px-6 text-center text-sm text-white">Foto sem marca d'água</p>
          ) : (
            <div className="flex flex-col items-center gap-2 text-sm text-white">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
              <span>Preparando a foto…</span>
            </div>
          )}
        </div>
        <div className="border-t border-border bg-bg-base pt-3 pb-safe-plus-3 px-safe-4">
          {error && (
            <p role="alert" className="mb-2 break-words text-sm text-bad">
              {erroAoSalvar ? 'A foto não foi salva' : 'A foto não pôde ser preparada'}: {error}
            </p>
          )}
          <div className="flex gap-3">
            <Button variant="outline" size="lg" onClick={onRetake} className="flex-1 gap-2">
              <RotateCcw className="h-5 w-5" aria-hidden />
              Refazer
            </Button>
            <Button
              variant="primary"
              size="lg"
              disabled={!canSave}
              onClick={handleSave}
              className="flex-1"
              data-testid="usar-foto"
            >
              {saving ? 'Salvando…' : rendering ? 'Preparando…' : 'Usar foto'}
            </Button>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button variant="ghost" size="icon" onClick={onRetake} aria-label="Refazer">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-lg font-semibold text-on-surface">
            {linhaDemanda ? 'Foto da correção' : 'Conferir a foto'}
          </h1>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* PREVIEW — foto JÁ COM watermark aplicado */}
        <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-black">
          {stampedUrl ? (
            <img
              src={stampedUrl}
              alt="Foto com marca d'água"
              className="h-full w-full object-contain"
            />
          ) : error && !rendering ? (
            <p className="px-6 text-center text-sm text-white">Foto sem marca d'água</p>
          ) : (
            <div className="flex flex-col items-center gap-2 text-sm text-white">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
              <span>Aplicando marca d'água…</span>
            </div>
          )}
          {rendering && stampedUrl && (
            <div className="absolute right-2 top-2 flex items-center gap-1.5 rounded bg-black/60 px-2 py-1 text-xs text-white">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
              Atualizando…
            </div>
          )}
          {/* a foto saiu virada (o aparelho não disse de que lado estava): gira 90° de cada vez */}
          <button
            type="button"
            onClick={() => {
              setGirando(true)
              void onGirar().finally(() => setGirando(false))
            }}
            disabled={girando || rendering || saving}
            className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            data-testid="girar-foto"
          >
            <RotateCw className="h-4 w-4" aria-hidden />
            Girar
          </button>
        </div>

        <div className="mx-auto max-w-2xl space-y-3 p-4">
          {error && (
            <div role="alert" className="rounded-md border border-bad/40 bg-bad/10 p-3 text-sm">
              <p className="font-semibold text-bad">
                {erroAoSalvar
                  ? 'Não foi possível salvar a foto'
                  : "Não foi possível aplicar a marca d'água"}
              </p>
              <p className="mt-1 break-words text-xs text-on-surface">{error}</p>
              <Button variant="outline" size="sm" onClick={onRetake} className="mt-2">
                <RotateCcw className="mr-1 h-4 w-4" />
                Refazer foto
              </Button>
            </div>
          )}

          <p className="text-xs text-on-surface-dim">
            A foto será gravada como aparece acima. Os campos abaixo mudam a marca d'água.
          </p>

          <PickerField
            label="Serviço"
            value={servicoNome ?? 'Selecionar…'}
            onClick={() => setPicker('servico')}
          />

          {aponta && (
            <PickerField
              label="Encarregado"
              value={encarregadoNome ?? 'Selecionar…'}
              onClick={() => setPicker('encarregado')}
            />
          )}

          <PickerField
            label="Equipe"
            value={equipes.length === 0 ? 'Sem equipes na obra' : (equipeNome ?? 'Selecionar…')}
            onClick={() => setPicker('equipe')}
            disabled={equipes.length === 0}
            onClear={
              equipeId != null
                ? () => {
                    setEquipeId(null)
                    setEquipeNome(null)
                    if (!aponta) {
                      setEncarregadoId(null)
                      setEncarregadoNome(null)
                    }
                  }
                : undefined
            }
          />

          <PickerField
            label="Local"
            value={
              locais.length === 0 ? 'Sem locais na obra' : local ? rotuloLocal(local) : 'Sem local'
            }
            onClick={() => setPicker('local')}
            disabled={locais.length === 0}
            onClear={
              local
                ? () => {
                    setLocalId(null)
                    setKmEditado('')
                  }
                : undefined
            }
          />

          {(!local || local.tipo === 'eixo') && locais.some((l) => l.tipo === 'eixo') && (
            <div>
              {local && (
                <LabeledInput
                  label={nomePosicao(local)}
                  value={kmTexto}
                  onChange={setKmEditado}
                  placeholder={estacaInicialTexto(local)}
                  inputMode={tecladoPosicao(local)}
                  erro={erroKm}
                />
              )}
              <PosicaoGps
                rotulo={local ? nomePosicao(local).toLowerCase() : 'km'}
                local={local}
                locais={locais}
                eixos={eixos ?? []}
                ponto={null}
                posicaoDaFoto={position}
                onPosicao={(r) => {
                  setLocalId(r.local.id)
                  setKmEditado(r.texto)
                }}
              />
            </div>
          )}

          <div>
            <label className="rotulo" htmlFor="foto-obs">
              Observações
            </label>
            <textarea
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              rows={3}
              id="foto-obs"
              className={cn(
                'mt-1 block w-full rounded-md border border-border-strong bg-bg-panel px-3 py-2 text-base',
                'text-on-surface placeholder:text-on-surface-muted',
                'focus-visible:border-accent focus-visible:outline-none focus-visible:ring-0',
              )}
              placeholder="Descreva a foto…"
            />
          </div>

          {linhaDemanda && (
            <p className="tabular text-xs text-on-surface-dim" data-testid="linha-demanda">
              {linhaDemanda}
            </p>
          )}
          {linhaLocal && (
            <p className="tabular text-xs text-on-surface-dim" data-testid="linha-km">
              {linhaLocal}
            </p>
          )}
          {position ? (
            <p className="tabular text-xs text-on-surface-dim">
              GPS: {position.lat.toFixed(5)}, {position.lng.toFixed(5)} · ±
              {Math.round(position.accuracy)} m
            </p>
          ) : (
            <p className="text-xs text-warn">Sem GPS: a foto será enviada sem coordenadas.</p>
          )}
        </div>
      </div>

      <div className="sticky bottom-0 flex gap-3 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
        <Button variant="outline" size="lg" onClick={onRetake} className="flex-1">
          Refazer
        </Button>
        <Button
          variant="primary"
          size="lg"
          disabled={!canSave}
          onClick={handleSave}
          className="flex-1"
        >
          {saving ? 'Salvando…' : rendering ? 'Preparando…' : 'Salvar foto'}
        </Button>
      </div>

      {picker === 'servico' && (
        <PickerSheet
          open
          title="Selecionar serviço"
          items={servicos}
          label={(s) => `${s.codigo} ${s.descricao}`}
          sublabel={(s) => s.unidade ?? '—'}
          onPick={(s) => {
            setServicoId(s.id)
            setServicoNome(s.descricao)
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar serviço"
          emptyMessage="Sem serviços na obra"
        />
      )}

      {picker === 'local' && (
        <PickerSheet
          open
          title="Selecionar local"
          items={locais}
          label={(l) => rotuloLocal(l)}
          sublabel={(l) =>
            (eixos ?? []).some((e) => e.trechoId === l.id) ? 'km pela posição da foto' : null
          }
          onPick={(l) => {
            if (l.id !== localId) {
              setLocalId(l.id)
              setKmEditado('')
            }
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar local"
          emptyMessage="Sem locais na obra"
        />
      )}

      {picker === 'encarregado' && (
        <PickerSheet
          open
          title="Selecionar encarregado"
          items={encarregados}
          label={(e) => (e.apelido ? `${e.nome} (${e.apelido})` : e.nome)}
          onPick={(e) => {
            setEncarregadoId(e.id)
            setEncarregadoNome(e.nome)
            const lista = equipesDoEncarregado(todasEquipes, e.id)
            if (temEquipesVinculadas(todasEquipes, e.id) && lista.length === 1) {
              setEquipeId(lista[0]!.id)
              setEquipeNome(lista[0]!.nome)
            } else if (equipeId && !lista.some((q) => q.id === equipeId)) {
              setEquipeId(null)
              setEquipeNome(null)
            }
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar encarregado"
          emptyMessage="Sem encarregados na obra"
        />
      )}

      {picker === 'equipe' && (
        <PickerSheet
          open
          title="Selecionar equipe"
          items={equipes}
          label={(e) => e.nome}
          onPick={(e) => {
            setEquipeId(e.id)
            setEquipeNome(e.nome)
            // o serviço escolhido que a equipe nova não lança sai da foto
            const tipo = organograma ? tipoDaEquipe(catalogo, e.id) : null
            if (tipo && servicoId && !tipo.servicos.includes(servicoId)) {
              setServicoId(null)
              setServicoNome(null)
            }
            if (!aponta) {
              const enc = encarregadoDaEquipe(catalogo, e.id)
              setEncarregadoId(enc?.id ?? null)
              setEncarregadoNome(enc?.nome ?? null)
            }
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar equipe"
          emptyMessage="Sem equipes na obra"
        />
      )}
    </main>
  )
}

// ============================================================================
//  Primitivos
// ============================================================================

function GeoBadge({ geo }: { geo: GeoResult }) {
  const acc = geo.position?.accuracy
  const isStaleOk = geo.status === 'ok' && geo.stale
  const accurate = acc != null && acc <= GPS_ACCURACY_THRESHOLD_METERS
  const label = isStaleOk
    ? `GPS anterior ±${Math.round(acc!)} m`
    : geo.status === 'ok'
      ? `GPS ±${Math.round(acc!)} m${accurate ? ' ✓' : ''}`
      : geo.status === 'pending'
        ? 'Buscando GPS…'
        : geo.status === 'denied'
          ? 'GPS negado'
          : 'Sem GPS'
  // fundo cheio com texto em --on-status: legível sobre a câmera e sobre o papel, nos dois temas
  const tone = accurate
    ? 'bg-ok text-on-status'
    : geo.status === 'ok'
      ? 'bg-warn text-on-status'
      : geo.status === 'pending'
        ? 'bg-black/60 text-white'
        : 'bg-bad text-on-status'

  return (
    <span
      className={`tabular inline-flex items-center rounded px-3 py-1 text-xs font-semibold ${tone}`}
    >
      {label}
    </span>
  )
}

/**
 * Mensagem acima do shutter conforme estado do GPS:
 *  - Sem fix ou erro → bloqueia + mensagem amarela
 *  - 50-150m → libera + aviso "precisão reduzida ±Xm"
 *  - ≤ 50m → some (operador pronto)
 * `sobreCamera`: a mensagem fica na faixa preta da câmera, então usa âmbar fixo em vez do token do tema.
 */
function GpsGateMessage({
  geo,
  position,
  semGps,
  sobreCamera,
}: {
  geo: GeoResult
  position: FixedPosition | null
  semGps: boolean
  sobreCamera?: boolean
}) {
  const cls = cn('max-w-xs text-center text-xs', sobreCamera ? 'text-amber-300' : 'text-warn')
  if (isAccurateEnough(position)) return null
  if (semGps && !isUsablePosition(position)) {
    return (
      <p className={cls}>
        {geo.status === 'denied'
          ? 'GPS negado: a foto sai sem coordenadas (habilite a localização nas permissões).'
          : 'Sem sinal de GPS: a foto sai sem coordenadas.'}
      </p>
    )
  }

  // Tem fix utilizável (50-150m): aviso amarelo + libera shutter.
  if (isUsablePosition(position)) {
    return (
      <p className={cls}>
        Precisão reduzida: ±{Math.round(position!.accuracy)} m (ideal até{' '}
        {GPS_ACCURACY_THRESHOLD_METERS} m)
      </p>
    )
  }

  let label: string
  if (geo.status === 'denied') {
    label = 'GPS negado. Habilite a localização nas permissões do app.'
  } else if (geo.status === 'unavailable') {
    label = 'GPS indisponível neste dispositivo.'
  } else if (position == null) {
    label = 'Aguardando GPS… vá para uma área aberta para acelerar.'
  } else {
    label = `Aguardando GPS: agora ±${Math.round(position.accuracy)} m, máximo ${GPS_ACCURACY_MAX_METERS} m`
  }
  return <p className={cls}>{label}</p>
}

function PickerField({
  label,
  value,
  onClick,
  onClear,
  required,
  disabled,
}: {
  label: string
  value: string
  onClick: () => void
  onClear?: () => void
  required?: boolean
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div>
      <p id={`${id}-rotulo`} className="rotulo">
        {label}
      </p>
      <div className="mt-1 flex items-stretch gap-2">
        <button
          type="button"
          onClick={disabled ? undefined : onClick}
          disabled={disabled}
          aria-labelledby={`${id}-rotulo ${id}-valor`}
          aria-haspopup="dialog"
          className={cn(
            'min-w-0 flex-1 rounded-md border bg-bg-panel px-3 text-left text-base',
            'flex min-h-touch items-center justify-between gap-2 transition-colors',
            disabled
              ? 'cursor-not-allowed border-border opacity-50'
              : required
                ? 'border-warn hover:border-warn'
                : 'border-border-strong hover:border-accent',
          )}
        >
          <span id={`${id}-valor`} className="truncate text-on-surface">
            {value}
          </span>
          {!disabled && (
            <ChevronRight className="h-4 w-4 flex-shrink-0 text-on-surface-dim" aria-hidden />
          )}
        </button>
        {onClear && !disabled && (
          <Button variant="ghost" size="icon" onClick={onClear} aria-label={`Limpar ${label}`}>
            <X className="h-5 w-5" aria-hidden />
          </Button>
        )}
      </div>
    </div>
  )
}

function formatBR(d: Date): string {
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
