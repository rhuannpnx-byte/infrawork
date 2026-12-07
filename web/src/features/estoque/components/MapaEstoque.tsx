// Mapas do estoque: o da página (um marcador por ativo, com o status) e o de escolher o ponto no cadastro.
// Leaflet carregado sob demanda, no mesmo fundo de satélite dos outros mapas, com o traçado da obra como referência.

import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { loadLeaflet } from '@/lib/leaflet/carregar'
import { addBaseMapEsri } from '@/lib/leaflet/tiles'
import { posicionarCartoes, type CartaoNoMapa } from '@/lib/leaflet/cartoes-afastados'
import {
  COR_TRACADO_FUNDO,
  desenharMarcacao,
  htmlAlfinete,
  htmlMarcadorEstoque,
  medirCartao,
  posicionarCartao,
  prepararPainelMarcacoes
} from '@/lib/leaflet/marcador-estoque'
import { cn } from '@/lib/utils'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { linhaDoTrecho, poligonoDoTrecho } from '@/features/planejamento/lib/trecho'
import {
  filtrarPorZoom,
  marcadoresDoTrecho,
  posicionarMarcadores
} from '@/features/planejamento/lib/marcadores-mapa'
import type { ObraTrecho } from '@/types/gerencial'
import { desenhoNoMapa, type DesenhoArame } from '../lib/arame3d'
import { camposDoTanque } from '../lib/formulario-tanque'
import { situacaoDoEstoque } from '../lib/situacao'
import type { AtivoEstoque } from '../tipos'

type Mapa = import('leaflet').Map
type Leaflet = typeof import('leaflet')
type Ponto = [number, number]

const BRASIL: { centro: Ponto; zoom: number } = { centro: [-15.78, -47.93], zoom: 4 }

/** Linhas e contornos da obra em [lat, lng], para desenhar ao fundo e enquadrar o mapa. */
function tracadosDaObra(trechos: ObraTrecho[]): Ponto[][] {
  const out: Ponto[][] = []
  for (const t of trechos) {
    const linha = linhaDoTrecho(t)
    if (linha && linha.coordinates.length >= 2)
      out.push(linha.coordinates.map((c) => [c[1], c[0]] as Ponto))
    const anel = poligonoDoTrecho(t)?.coordinates[0]
    if (anel && anel.length >= 3) out.push(anel.map((c) => [c[1], c[0]] as Ponto))
  }
  return out
}

function criarMapa(L: Leaflet, el: HTMLElement): Mapa {
  const map = L.map(el, { zoomControl: false, attributionControl: false, maxZoom: 18 })
  L.control.zoom({ zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar' }).addTo(map)
  addBaseMapEsri(map, L)
  prepararPainelMarcacoes(map)
  return map
}

type Marcacao = { posicaoM: number; label: string; lat: number; lng: number }

/** Abaixo deste zoom a obra inteira cabe na tela e os rótulos de km ou estaca só poluem. */
const ZOOM_MIN_MARCACOES = 11

/** As marcações de cada eixo (km, estaca ou a unidade própria, como definidas no local), já sobre a linha. */
function marcacoesDaObra(trechos: ObraTrecho[]): Marcacao[][] {
  const out: Marcacao[][] = []
  for (const t of trechos) {
    const linha = linhaDoTrecho(t)
    if (!linha || linha.coordinates.length < 2) continue
    const pontos = posicionarMarcadores(linha.coordinates, marcadoresDoTrecho(t))
    if (pontos.length > 0) out.push(pontos)
  }
  return out
}

/**
 * Desenha as marcações do traçado no mapa e as refaz a cada zoom ou arrasto: só as que estão na tela, desbastadas
 * para os rótulos não se empilharem (o mesmo critério do mapa de Fotos).
 */
function useMarcacoesDoTracado(
  pronto: boolean,
  mapRef: RefObject<Mapa | null>,
  LRef: RefObject<Leaflet | null>,
  trechos: ObraTrecho[] | undefined
): void {
  const marcacoes = useMemo(() => marcacoesDaObra(trechos ?? []), [trechos])
  useEffect(() => {
    const L = LRef.current
    const map = mapRef.current
    if (!pronto || !L || !map || marcacoes.length === 0) return
    const camada = L.layerGroup().addTo(map)
    const desenhar = (): void => {
      camada.clearLayers()
      const zoom = map.getZoom()
      if (zoom < ZOOM_MIN_MARCACOES) return
      const naTela = map.getBounds().pad(0.1)
      const lat = map.getCenter().lat
      for (const pontos of marcacoes)
        for (const m of filtrarPorZoom(pontos, zoom, lat))
          if (naTela.contains([m.lat, m.lng])) desenharMarcacao(L, camada, m)
    }
    desenhar()
    map.on('moveend zoomend', desenhar)
    return () => {
      map.off('moveend zoomend', desenhar)
      camada.remove()
    }
  }, [pronto, marcacoes, mapRef, LRef])
}

/** Folga do enquadramento quando os pontos levam cartão em cima: espaço para o cartão acima e dos lados. */
const FOLGA_DOS_CARTOES = {
  paddingTopLeft: [110, 140] as Ponto,
  paddingBottomRight: [110, 40] as Ponto
}

function enquadrar(L: Leaflet, map: Mapa, pontos: Ponto[], comCartoes = false): void {
  // sem animação: logo depois o mapa da página mede os cartões no zoom novo
  if (pontos.length === 0) map.setView(BRASIL.centro, BRASIL.zoom, { animate: false })
  else if (pontos.length === 1) map.setView(pontos[0], 16, { animate: false })
  else
    map.fitBounds(L.latLngBounds(pontos), {
      ...(comCartoes ? FOLGA_DOS_CARTOES : { padding: [36, 36] as Ponto }),
      maxZoom: 17,
      animate: false
    })
}

/** Texto do nível no marcador: "61%", ou vazio quando o ativo ainda não tem saldo. */
const textoNivel = (a: AtivoEstoque): string =>
  a.nivel == null ? '' : `${Math.round(a.nivel * 100)}%`

/** O desenho do marcador: o tanque no formato e com o tampo do cadastro, ou o monte, cheio até o nível do estoque. */
function desenhoDoAtivo(a: AtivoEstoque): DesenhoArame {
  const campos = camposDoTanque(a.dimensoes)
  return desenhoNoMapa(
    { tipo: a.tipo, forma: a.forma, tampo: campos.tampo, fundo: campos.fundo },
    a.nivel
  )
}

/** Um marcador desenhado na página, com o ponto do ativo. */
interface MarcadorDoAtivo {
  id: string
  lat: number
  lng: number
  marcador: import('leaflet').Marker
}

/** Folga entre os cartões e a borda do mapa (px). */
const MARGEM_CARTOES = 12

/**
 * Afasta os cartões que se cobririam: mede cada cartão, calcula as posições no zoom atual (cada fileira de um grupo
 * cabe na largura do mapa) e leva cada um, com a sua linha-guia, para o lugar. Com o mapa ainda sem tamanho não faz
 * nada; o evento resize chama de novo.
 */
function afastarCartoes(map: Mapa, marcadores: MarcadorDoAtivo[]): void {
  const cartoes: CartaoNoMapa[] = []
  for (const m of marcadores) {
    const medida = medirCartao(m.marcador.getElement())
    if (!medida) return
    const p = map.latLngToLayerPoint([m.lat, m.lng])
    cartoes.push({ id: m.id, x: p.x, y: p.y, ...medida })
  }
  const larguraMax = map.getSize().x - 2 * MARGEM_CARTOES
  const posicoes = posicionarCartoes(cartoes, larguraMax > 0 ? larguraMax : Infinity)
  for (const m of marcadores) {
    const p = posicoes.get(m.id)
    if (p) posicionarCartao(m.marcador.getElement(), p)
  }
}

/** Caixa, em px da tela, que junta os cartões e os pontos desenhados; null se não há nada medido. */
function caixaDosCartoes(
  marcadores: MarcadorDoAtivo[]
): { x0: number; y0: number; x1: number; y1: number } | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const m of marcadores)
    for (const el of m.marcador.getElement()?.querySelectorAll('[data-cartao], [data-ponto]') ??
      []) {
      const r = el.getBoundingClientRect()
      if (r.width === 0) continue
      x0 = Math.min(x0, r.left)
      y0 = Math.min(y0, r.top)
      x1 = Math.max(x1, r.right)
      y1 = Math.max(y1, r.bottom)
    }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null
}

/** Quanto deslocar o mapa num eixo para a faixa [a0, a1] caber em [t0, t1] (centra se não couber). */
function deslocamento(a0: number, a1: number, t0: number, t1: number): number {
  if (a1 - a0 + 2 * MARGEM_CARTOES > t1 - t0) return (a0 + a1) / 2 - (t0 + t1) / 2
  if (a0 - MARGEM_CARTOES < t0) return a0 - MARGEM_CARTOES - t0
  if (a1 + MARGEM_CARTOES > t1) return a1 + MARGEM_CARTOES - t1
  return 0
}

/**
 * O enquadramento olha os pontos, mas um grupo de cartões afastados ocupa mais que eles: depois de enquadrar,
 * desloca o mapa para os cartões aparecerem inteiros (afastar o zoom não ajuda: junta mais pontos no mesmo grupo).
 */
function mostrarCartoesInteiros(map: Mapa, marcadores: MarcadorDoAtivo[]): void {
  const c = caixaDosCartoes(marcadores)
  const tela = map.getContainer().getBoundingClientRect()
  if (!c || tela.width === 0) return
  const dx = deslocamento(c.x0, c.x1, tela.left, tela.right)
  const dy = deslocamento(c.y0, c.y1, tela.top, tela.bottom)
  if (dx !== 0 || dy !== 0) map.panBy([dx, dy], { animate: false })
}

interface MapaEstoqueProps {
  obraId: string
  ativos: AtivoEstoque[]
  selecionadoId: string | null
  aoSelecionar: (id: string) => void
  className?: string
}

/**
 * Mapa da página: cada tanque e depósito no seu ponto, com o nome, o nível e o status. Cartões que se cobririam
 * (ativos vizinhos) se afastam em volta dos pontos, ligados a eles por uma linha-guia; aproximando, voltam para cima
 * do ponto.
 */
export function MapaEstoque({
  obraId,
  ativos,
  selecionadoId,
  aoSelecionar,
  className
}: MapaEstoqueProps): ReactNode {
  const ref = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<Mapa | null>(null)
  const LRef = useRef<Leaflet | null>(null)
  const camadaRef = useRef<import('leaflet').LayerGroup | null>(null)
  const marcadoresRef = useRef<MarcadorDoAtivo[]>([])
  const enquadradoRef = useRef<string>('')
  const selecionarRef = useRef(aoSelecionar)
  useEffect(() => {
    selecionarRef.current = aoSelecionar
  })
  // o mapa carrega depois dos dados ou antes: `pronto` dispara o desenho quando ele passa a existir
  const [pronto, setPronto] = useState(false)
  const { data: trechos } = useObraTrechos(obraId)
  const tracados = useMemo(() => tracadosDaObra(trechos ?? []), [trechos])
  useMarcacoesDoTracado(pronto, mapRef, LRef, trechos)

  // cria o mapa uma vez; as camadas são redesenhadas sem recriá-lo
  useEffect(() => {
    let cancelado = false
    let observador: ResizeObserver | null = null
    void (async () => {
      const L = await loadLeaflet()
      if (cancelado || !ref.current) return
      const map = criarMapa(L, ref.current)
      map.setView(BRASIL.centro, BRASIL.zoom)
      LRef.current = L
      mapRef.current = map
      camadaRef.current = L.layerGroup().addTo(map)
      // o mapa nasce às vezes com a caixa ainda sem tamanho (aba escondida): acerta quando ela ganha tamanho
      observador = new ResizeObserver(() => map.invalidateSize())
      observador.observe(ref.current)
      setPronto(true)
    })()
    return () => {
      cancelado = true
      observador?.disconnect()
      mapRef.current?.remove()
      mapRef.current = null
      camadaRef.current = null
    }
  }, [])

  // a cada zoom os pontos se aproximam ou se afastam na tela: refaz a posição dos cartões
  useEffect(() => {
    const map = mapRef.current
    if (!pronto || !map) return
    const refazer = (): void => afastarCartoes(map, marcadoresRef.current)
    map.on('zoomend resize', refazer)
    return () => {
      map.off('zoomend resize', refazer)
    }
  }, [pronto])

  function desenhar(): void {
    const L = LRef.current
    const map = mapRef.current
    const camada = camadaRef.current
    if (!L || !map || !camada) return
    camada.clearLayers()
    for (const t of tracados)
      L.polyline(t, {
        color: COR_TRACADO_FUNDO,
        weight: 3,
        opacity: 0.85,
        interactive: false
      }).addTo(camada)
    const marcadores: MarcadorDoAtivo[] = []
    for (const a of ativos) {
      const marcador = L.marker([a.lat, a.lng], {
        icon: L.divIcon({
          className: '',
          iconSize: [0, 0],
          html: htmlMarcadorEstoque({
            nome: a.nome,
            status: situacaoDoEstoque(a),
            nivel: textoNivel(a),
            selecionado: a.id === selecionadoId,
            desenho: desenhoDoAtivo(a)
          })
        }),
        keyboard: true,
        title: a.nome,
        alt: `${a.nome}, ${textoNivel(a) || 'sem saldo'}`,
        zIndexOffset: a.id === selecionadoId ? 1000 : 0
      })
      marcador.on('click', () => selecionarRef.current(a.id))
      marcador.addTo(camada)
      marcadores.push({ id: a.id, lat: a.lat, lng: a.lng, marcador })
    }
    marcadoresRef.current = marcadores
    // enquadra de novo só quando muda o conjunto de ativos ou o traçado (clicar num ativo não mexe no mapa)
    const chave = `${ativos.map((a) => `${a.id}:${a.lat}:${a.lng}`).join('|')}#${tracados.length}`
    const enquadrarAgora = chave !== enquadradoRef.current
    if (enquadrarAgora) {
      enquadradoRef.current = chave
      const pontos = ativos.map((a) => [a.lat, a.lng] as Ponto)
      enquadrar(L, map, pontos.length > 0 ? pontos : tracados.flat(), pontos.length > 0)
    }
    afastarCartoes(map, marcadores)
    if (enquadrarAgora) mostrarCartoesInteiros(map, marcadores)
  }

  useEffect(() => {
    desenhar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, ativos, tracados, selecionadoId])

  return (
    <div
      ref={ref}
      role="application"
      aria-label="Mapa dos tanques e depósitos da obra"
      className={cn('h-full min-h-[320px] w-full', className)}
    />
  )
}

interface MapaEscolherPontoProps {
  obraId: string
  valor: { lat: number; lng: number } | null
  aoMudar: (ponto: { lat: number; lng: number }) => void
  altura?: number
}

/** Mapa do cadastro: clique para marcar onde o ativo fica; o alfinete também pode ser arrastado. */
export function MapaEscolherPonto({
  obraId,
  valor,
  aoMudar,
  altura = 300
}: MapaEscolherPontoProps): ReactNode {
  const ref = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<Mapa | null>(null)
  const LRef = useRef<Leaflet | null>(null)
  const alfineteRef = useRef<import('leaflet').Marker | null>(null)
  const fundoRef = useRef<import('leaflet').LayerGroup | null>(null)
  const enquadradoRef = useRef(false)
  const mudarRef = useRef(aoMudar)
  useEffect(() => {
    mudarRef.current = aoMudar
  })
  const [pronto, setPronto] = useState(false)
  const { data: trechos } = useObraTrechos(obraId)
  const tracados = useMemo(() => tracadosDaObra(trechos ?? []), [trechos])
  useMarcacoesDoTracado(pronto, mapRef, LRef, trechos)
  const seis = (v: number): number => Math.round(v * 1e6) / 1e6

  useEffect(() => {
    let cancelado = false
    let observador: ResizeObserver | null = null
    void (async () => {
      const L = await loadLeaflet()
      if (cancelado || !ref.current) return
      const map = criarMapa(L, ref.current)
      map.setView(BRASIL.centro, BRASIL.zoom)
      LRef.current = L
      mapRef.current = map
      fundoRef.current = L.layerGroup().addTo(map)
      map.on('click', (e) => mudarRef.current({ lat: seis(e.latlng.lat), lng: seis(e.latlng.lng) }))
      observador = new ResizeObserver(() => map.invalidateSize())
      observador.observe(ref.current)
      setPronto(true)
    })()
    return () => {
      cancelado = true
      observador?.disconnect()
      mapRef.current?.remove()
      mapRef.current = null
      alfineteRef.current = null
      fundoRef.current = null
    }
  }, [])

  function atualizar(): void {
    const L = LRef.current
    const map = mapRef.current
    const fundo = fundoRef.current
    if (!L || !map || !fundo) return
    fundo.clearLayers()
    for (const t of tracados)
      L.polyline(t, {
        color: COR_TRACADO_FUNDO,
        weight: 3,
        opacity: 0.85,
        interactive: false
      }).addTo(fundo)
    if (valor) {
      if (!alfineteRef.current) {
        const alfinete = L.marker([valor.lat, valor.lng], {
          draggable: true,
          keyboard: false,
          icon: L.divIcon({ className: '', iconSize: [0, 0], html: htmlAlfinete() })
        }).addTo(map)
        alfinete.on('dragend', () => {
          const p = alfinete.getLatLng()
          mudarRef.current({ lat: seis(p.lat), lng: seis(p.lng) })
        })
        alfineteRef.current = alfinete
      } else alfineteRef.current.setLatLng([valor.lat, valor.lng])
    } else if (alfineteRef.current) {
      alfineteRef.current.remove()
      alfineteRef.current = null
    }
    // enquadra uma vez: no ponto já marcado, ou na obra; depois o usuário manda no mapa
    if (!enquadradoRef.current && (valor || tracados.length > 0)) {
      enquadradoRef.current = true
      enquadrar(L, map, valor ? [[valor.lat, valor.lng]] : tracados.flat())
    }
  }

  useEffect(() => {
    atualizar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, valor?.lat, valor?.lng, tracados])

  return (
    <div
      ref={ref}
      role="application"
      aria-label="Mapa para marcar o local: clique no ponto ou arraste o alfinete"
      style={{ height: altura }}
      className="w-full overflow-hidden rounded border border-border"
    />
  )
}
