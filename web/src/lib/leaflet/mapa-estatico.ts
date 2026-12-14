/**
 * Mapa em imagem para documento impresso (PDF): o satélite e as rodovias da Esri (os mesmos ladrilhos do mapa da
 * tela, que liberam a leitura por outro site), o traçado do local, o trecho do pedido, o alfinete no km por onde ele
 * começa, as marcações de km, a escala e o norte. Desenhado num canvas com o dobro da resolução e devolvido em JPEG.
 *
 * Sem rede (ou com ladrilho recusado), o desenho sai sobre fundo liso: o traçado, o alfinete e a escala continuam.
 */
import { COR_TRACADO_FUNDO, corDoStatus } from './marcador-estoque'

export interface PontoMapa {
  lat: number
  lng: number
}

export interface MarcacaoMapa extends PontoMapa {
  /** posição em metros ao longo do local (desbaste pelo zoom) */
  posicaoM: number
  /** "km 249" */
  label: string
}

export interface PedidoMapaEstatico {
  /** o traçado do local, em [lng, lat] (GeoJSON) */
  tracado: readonly (readonly number[])[]
  /** pontos do trecho do pedido (do km inicial ao final); vazio quando é um ponto */
  trecho: readonly PontoMapa[]
  alfinete: PontoMapa | null
  marcacoes: readonly MarcacaoMapa[]
  /** tamanho em pixels de tela (a imagem sai com o dobro) */
  largura?: number
  altura?: number
}

export interface MapaEstatico {
  /** data URL JPEG */
  src: string
  /** os ladrilhos do satélite vieram (sem eles, fundo liso) */
  comSatelite: boolean
  largura: number
  altura: number
}

const ESRI = 'https://{s}.arcgisonline.com/ArcGIS/rest/services'
// sem imagem no lugar, a Esri devolve 404 (e não o ladrilho "Map data not yet available"): aí vale o zoom de baixo
const IMAGEM = `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false`
const RODOVIAS = `${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`
const LUGARES = `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`
const SUBDOMINIOS = ['server', 'services']
const LADO_LADRILHO = 256
/**
 * O zoom mais próximo da vista (o satélite vai um acima): mostra uns 1,7 km de largura, com as marcações de km por
 * perto. No interior a Esri muitas vezes não tem o 18.
 */
const ZOOM_MAXIMO_VISTA = 16
const ZOOM_DO_PONTO = 16
/** quantos zooms abaixo procurar o satélite onde ele falta */
const RECUO_SATELITE = 3
const MARGEM = 44
const ESCALA = 2
const TEMPO_LADRILHO_MS = 12_000

const COR_ALFINETE = '#1d4ed8'
const FOLHA = '#ffffff'
const TINTA = '#111827'
const FUNDO_SEM_SATELITE = '#e7e5e0'

// ── Conta (pura) ─────────────────────────────────────────────────────────────────────────────────────────────

/** Posição em pixels do mundo (Web Mercator) no zoom dado. */
export function pixelDoMundo(p: PontoMapa, zoom: number): { x: number; y: number } {
  const lado = LADO_LADRILHO * 2 ** zoom
  const lat = Math.max(-85.05112878, Math.min(85.05112878, p.lat))
  const s = Math.sin((lat * Math.PI) / 180)
  return {
    x: ((p.lng + 180) / 360) * lado,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * lado
  }
}

/** Metros por pixel no zoom e na latitude. */
export function metrosPorPixel(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom
}

/** O maior zoom (até `maximo`) em que os pontos cabem na área, com a margem. */
export function zoomQueCabe(
  pontos: readonly PontoMapa[],
  largura: number,
  altura: number,
  margem: number,
  maximo: number
): number {
  for (let z = maximo; z > 1; z--) {
    const px = pontos.map((p) => pixelDoMundo(p, z))
    const w = Math.max(...px.map((p) => p.x)) - Math.min(...px.map((p) => p.x))
    const h = Math.max(...px.map((p) => p.y)) - Math.min(...px.map((p) => p.y))
    if (w <= largura - 2 * margem && h <= altura - 2 * margem) return z
  }
  return 1
}

const PASSOS_ESCALA = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000]

/** A barra de escala: o maior comprimento "redondo" que cabe em `maxPx`. */
export function barraDeEscala(
  mPorPx: number,
  maxPx: number
): { metros: number; px: number; texto: string } {
  let metros = PASSOS_ESCALA[0]!
  for (const m of PASSOS_ESCALA) if (m / mPorPx <= maxPx) metros = m
  return {
    metros,
    px: metros / mPorPx,
    texto: metros >= 1000 ? `${metros / 1000} km` : `${metros} m`
  }
}

/** Centro e zoom da vista: o trecho inteiro com margem; ponto sozinho, zoom de rua. */
export function vistaDoMapa(
  trecho: readonly PontoMapa[],
  alfinete: PontoMapa | null,
  largura: number,
  altura: number
): { centro: PontoMapa; zoom: number } | null {
  const pontos = trecho.length > 1 ? [...trecho, ...(alfinete ? [alfinete] : [])] : []
  if (pontos.length > 1) {
    const zoom = zoomQueCabe(pontos, largura, altura, MARGEM, ZOOM_MAXIMO_VISTA)
    const lats = pontos.map((p) => p.lat)
    const lngs = pontos.map((p) => p.lng)
    // o centro em pixels (a projeção não é linear na latitude)
    const a = pixelDoMundo({ lat: Math.max(...lats), lng: Math.min(...lngs) }, zoom)
    const b = pixelDoMundo({ lat: Math.min(...lats), lng: Math.max(...lngs) }, zoom)
    return { centro: pontoDoPixel({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, zoom), zoom }
  }
  return alfinete ? { centro: alfinete, zoom: ZOOM_DO_PONTO } : null
}

function pontoDoPixel(p: { x: number; y: number }, zoom: number): PontoMapa {
  const lado = LADO_LADRILHO * 2 ** zoom
  const n = Math.PI - (2 * Math.PI * p.y) / lado
  return {
    lng: (p.x / lado) * 360 - 180,
    lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
  }
}

/** Desbaste das marcações: pelo menos `minPx` entre duas visíveis. */
export function marcacoesVisiveis<T extends { posicaoM: number }>(
  todas: readonly T[],
  mPorPx: number,
  minPx = 70
): T[] {
  if (todas.length <= 2) return [...todas]
  const passoM = Math.abs(todas[1]!.posicaoM - todas[0]!.posicaoM)
  if (!(passoM > 0)) return [...todas]
  const salto = Math.max(1, Math.ceil(minPx / (passoM / mPorPx)))
  return todas.filter((_, i) => i % salto === 0)
}

// ── Desenho (navegador) ──────────────────────────────────────────────────────────────────────────────────────

function carregarLadrilho(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    const fim = setTimeout(() => resolve(null), TEMPO_LADRILHO_MS)
    img.onload = () => {
      clearTimeout(fim)
      resolve(img)
    }
    img.onerror = () => {
      clearTimeout(fim)
      resolve(null)
    }
    img.src = url
  })
}

/**
 * Desenha uma camada de ladrilhos. `zoomLadrilho` pode ser menor que o zoom do canvas (rótulos maiores): cada
 * ladrilho ocupa então 256 × 2^(zoomCanvas − zoomLadrilho) pixels. Com `recuo`, o ladrilho que falta sai do zoom de
 * baixo (o pedaço dele que cobre o lugar, ampliado), até `recuo` níveis.
 */
async function desenharCamada(
  ctx: CanvasRenderingContext2D,
  modelo: string,
  zoomCanvas: number,
  zoomLadrilho: number,
  origem: { x: number; y: number },
  w: number,
  h: number,
  recuo = 0
): Promise<number> {
  const passo = LADO_LADRILHO * 2 ** (zoomCanvas - zoomLadrilho)
  const x0 = Math.floor(origem.x / passo)
  const y0 = Math.floor(origem.y / passo)
  const x1 = Math.floor((origem.x + w) / passo)
  const y1 = Math.floor((origem.y + h) / passo)
  // o mesmo ladrilho de baixo serve a vários vizinhos: um pedido só
  const pedidos = new Map<string, Promise<HTMLImageElement | null>>()
  const buscar = (z: number, x: number, y: number): Promise<HTMLImageElement | null> => {
    const n = 2 ** z
    const xx = ((x % n) + n) % n
    const url = modelo
      .replace('{s}', SUBDOMINIOS[(xx + y) % SUBDOMINIOS.length]!)
      .replace('{z}', String(z))
      .replace('{y}', String(y))
      .replace('{x}', String(xx))
    if (!pedidos.has(url)) pedidos.set(url, carregarLadrilho(url))
    return pedidos.get(url)!
  }
  const ladrilhos: Promise<boolean>[] = []
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= 2 ** zoomLadrilho) continue
      ladrilhos.push(
        (async () => {
          for (let d = 0; d <= recuo && zoomLadrilho - d >= 0; d++) {
            const img = await buscar(zoomLadrilho - d, x >> d, y >> d)
            if (!img) continue
            const lado = LADO_LADRILHO / 2 ** d
            const sx = (x - ((x >> d) << d)) * lado
            const sy = (y - ((y >> d) << d)) * lado
            ctx.drawImage(
              img,
              sx,
              sy,
              lado,
              lado,
              x * passo - origem.x,
              y * passo - origem.y,
              passo,
              passo
            )
            return true
          }
          return false
        })()
      )
    }
  return (await Promise.all(ladrilhos)).filter(Boolean).length
}

function linha(
  ctx: CanvasRenderingContext2D,
  pts: readonly { x: number; y: number }[],
  cor: string,
  largura: number,
  opacidade = 1
): void {
  if (pts.length < 2) return
  ctx.save()
  ctx.globalAlpha = opacidade
  ctx.strokeStyle = cor
  ctx.lineWidth = largura
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(pts[0]!.x, pts[0]!.y)
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y)
  ctx.stroke()
  ctx.restore()
}

function textoComHalo(
  ctx: CanvasRenderingContext2D,
  texto: string,
  x: number,
  y: number,
  tamanho: number,
  alinhar: CanvasTextAlign = 'center'
): void {
  ctx.save()
  ctx.font = `700 ${tamanho}px "Segoe UI", Arial, sans-serif`
  ctx.textAlign = alinhar
  ctx.textBaseline = 'bottom'
  ctx.lineJoin = 'round'
  ctx.lineWidth = tamanho * 0.32
  ctx.strokeStyle = 'rgba(17, 24, 39, 0.85)'
  ctx.strokeText(texto, x, y)
  ctx.fillStyle = FOLHA
  ctx.fillText(texto, x, y)
  ctx.restore()
}

/** O alfinete com a ponta no ponto: gota azul de borda branca, com o miolo branco. */
function alfinete(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  const r = 11 * s
  const cy = y - r * 1.9
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
  ctx.shadowBlur = 6 * s
  ctx.shadowOffsetY = 2 * s
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.bezierCurveTo(x - r * 0.35, cy + r * 0.9, x - r, cy + r * 0.45, x - r, cy)
  ctx.arc(x, cy, r, Math.PI, 0)
  ctx.bezierCurveTo(x + r, cy + r * 0.45, x + r * 0.35, cy + r * 0.9, x, y)
  ctx.closePath()
  ctx.fillStyle = COR_ALFINETE
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.lineWidth = 2 * s
  ctx.strokeStyle = FOLHA
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x, cy, r * 0.36, 0, Math.PI * 2)
  ctx.fillStyle = FOLHA
  ctx.fill()
  ctx.restore()
}

function caixa(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)'
  ctx.strokeStyle = 'rgba(17, 24, 39, 0.25)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 4)
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

function escalaENorte(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mPorPxCanvas: number,
  s: number
): void {
  const barra = barraDeEscala(mPorPxCanvas, 110 * s)
  const bx = 12 * s
  const by = h - 12 * s
  caixa(ctx, bx - 6 * s, by - 26 * s, barra.px + 12 * s, 32 * s)
  ctx.save()
  ctx.strokeStyle = TINTA
  ctx.lineWidth = 2 * s
  ctx.beginPath()
  ctx.moveTo(bx, by - 8 * s)
  ctx.lineTo(bx, by - 2 * s)
  ctx.lineTo(bx + barra.px, by - 2 * s)
  ctx.lineTo(bx + barra.px, by - 8 * s)
  ctx.stroke()
  ctx.fillStyle = TINTA
  ctx.font = `600 ${11 * s}px "Segoe UI", Arial, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'bottom'
  ctx.fillText(barra.texto, bx, by - 10 * s)
  ctx.restore()

  // norte: a vista é sempre com o norte para cima
  const nx = w - 24 * s
  const ny = 12 * s
  caixa(ctx, nx - 14 * s, ny, 28 * s, 36 * s)
  ctx.save()
  ctx.fillStyle = TINTA
  ctx.beginPath()
  ctx.moveTo(nx, ny + 5 * s)
  ctx.lineTo(nx + 6 * s, ny + 19 * s)
  ctx.lineTo(nx, ny + 16 * s)
  ctx.lineTo(nx - 6 * s, ny + 19 * s)
  ctx.closePath()
  ctx.fill()
  ctx.font = `700 ${10 * s}px "Segoe UI", Arial, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.fillText('N', nx, ny + 33 * s)
  ctx.restore()
}

/** O mapa do pedido em imagem; null quando não há o que mostrar (sem trecho e sem alfinete). */
export async function mapaEstatico(p: PedidoMapaEstatico): Promise<MapaEstatico | null> {
  const largura = p.largura ?? 760
  const altura = p.altura ?? 320
  const vista = vistaDoMapa(p.trecho, p.alfinete, largura, altura)
  if (!vista) return null
  const s = ESCALA
  const w = largura * s
  const h = altura * s
  // o canvas tem o dobro de pixels: um zoom acima no satélite (nítido) e os rótulos no zoom da vista (legíveis)
  const zoomCanvas = vista.zoom + 1
  const c = pixelDoMundo(vista.centro, zoomCanvas)
  const origem = { x: c.x - w / 2, y: c.y - h / 2 }
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = FUNDO_SEM_SATELITE
  ctx.fillRect(0, 0, w, h)

  const satelite = await desenharCamada(
    ctx,
    IMAGEM,
    zoomCanvas,
    zoomCanvas,
    origem,
    w,
    h,
    RECUO_SATELITE
  )
  await desenharCamada(ctx, LUGARES, zoomCanvas, vista.zoom, origem, w, h)
  await desenharCamada(ctx, RODOVIAS, zoomCanvas, vista.zoom, origem, w, h)

  const proj = (q: PontoMapa): { x: number; y: number } => {
    const m = pixelDoMundo(q, zoomCanvas)
    return { x: m.x - origem.x, y: m.y - origem.y }
  }
  const tracado = p.tracado.map((q) => proj({ lng: q[0]!, lat: q[1]! }))
  linha(ctx, tracado, 'rgba(17, 24, 39, 0.55)', 6 * s)
  linha(ctx, tracado, COR_TRACADO_FUNDO, 3.5 * s, 0.95)

  const trecho = p.trecho.map(proj)
  if (trecho.length > 1) {
    linha(ctx, trecho, FOLHA, 11 * s, 0.9)
    linha(ctx, trecho, corDoStatus('baixo'), 7 * s)
  }

  const mPorPx = metrosPorPixel(vista.centro.lat, zoomCanvas)
  for (const m of marcacoesVisiveis(p.marcacoes, mPorPx, 80 * s)) {
    const q = proj(m)
    if (q.x < 0 || q.y < 0 || q.x > w || q.y > h) continue
    ctx.save()
    ctx.beginPath()
    ctx.arc(q.x, q.y, 4.5 * s, 0, Math.PI * 2)
    ctx.fillStyle = COR_TRACADO_FUNDO
    ctx.fill()
    ctx.lineWidth = 1.5 * s
    ctx.strokeStyle = FOLHA
    ctx.stroke()
    ctx.restore()
    textoComHalo(ctx, m.label, q.x, q.y - 7 * s, 11 * s)
  }

  if (p.alfinete) {
    const q = proj(p.alfinete)
    alfinete(ctx, q.x, q.y, s)
  }

  escalaENorte(ctx, w, h, mPorPx, s)

  try {
    return { src: canvas.toDataURL('image/jpeg', 0.86), comSatelite: satelite > 0, largura, altura }
  } catch {
    return null
  }
}
