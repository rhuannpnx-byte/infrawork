/**
 * O mapa da página Posições: os eixos da obra ao fundo e, por cima, os trechos programados (o previsto tracejado e o
 * que já foi feito pintado), os itens de demanda (alfinete na cor do estado) e os aparelhos (disco da equipe com o
 * rastro). Tudo é desenhado para um instante: ao vivo, o de agora; na linha do tempo, o do cursor.
 *
 * O Leaflet é dirigido à mão: o mapa nasce uma vez, a geometria fixa (eixos, lugar de cada item) é refeita quando os
 * dados mudam, e a cada instante só se mexe no que mudou (posição do disco, rastro, estado do alfinete, trecho feito).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { loadLeaflet } from '@/lib/leaflet/carregar'
import { addBaseMapEsri } from '@/lib/leaflet/tiles'
import {
  COR_TRACADO_FUNDO,
  desenharMarcacao,
  prepararPainelMarcacoes
} from '@/lib/leaflet/marcador-estoque'
import {
  COR_TRECHO_FEITO,
  COR_TRECHO_PREVISTO,
  corDaDemanda,
  htmlAparelho,
  htmlBalao,
  htmlDemanda,
  htmlTrechoPonto
} from '@/lib/leaflet/marcador-posicoes'
import {
  filtrarPorZoom,
  marcadoresDoTrecho,
  posicionarMarcadores
} from '@/features/planejamento/lib/marcadores-mapa'
import { linhaDoTrecho } from '@/features/planejamento/lib/trecho'
import type { ObraTrecho } from '@/types/gerencial'
import {
  SEM_SINAL_S,
  avancoDoTrecho,
  estadoDaDemanda,
  haQuanto,
  horaDoRegistro,
  rotuloCurto,
  trechoVigenteEm,
  trilhaAte,
  type MapaPosicoes as Dados
} from '../calculo'
import { posicaoDoAparelho, textoDaDemanda, textoDoTrecho, tituloDaDemanda } from '../textos'

export interface CamadasPosicoes {
  equipes: boolean
  rastro: boolean
  demandas: boolean
  programacao: boolean
}

export type SelecaoPosicoes = { tipo: 'aparelho' | 'demanda' | 'trecho'; id: string } | null

/** Na linha do tempo, o rastro mostra as últimas duas horas; ao vivo, o caminho do período inteiro. */
const RASTRO_S = 2 * 3600

type L = typeof import('leaflet')
type LatLng = [number, number]

/** Pontos ao longo do eixo, de `a` até `b` (metros do local). */
/**
 * O marcador clicável é um botão para o leitor de tela: leva o nome em `aria-label` (o `alt` do Leaflet só vale para
 * ícone de imagem, e estes são desenhados em HTML).
 */
function comNome<T extends import('leaflet').Marker>(marcador: T, nome: string): T {
  return marcador.on('add', () => marcador.getElement()?.setAttribute('aria-label', nome))
}

function pontosNoEixo(coords: number[][], a: number, b: number): LatLng[] {
  const passos = Math.max(2, Math.min(240, Math.ceil((b - a) / 25)))
  const marcas = Array.from({ length: passos + 1 }, (_, i) => ({
    posicaoM: a + ((b - a) * i) / passos
  }))
  return posicionarMarcadores(coords, marcas).map((p) => [p.lat, p.lng])
}

interface Estado {
  L: L
  mapa: import('leaflet').Map
  eixos: import('leaflet').LayerGroup
  marcacoes: import('leaflet').LayerGroup
  programacao: import('leaflet').LayerGroup
  demandas: import('leaflet').LayerGroup
  rastros: import('leaflet').LayerGroup
  aparelhos: import('leaflet').LayerGroup
  telaDesenho: import('leaflet').Renderer
  /** o que está desenhado, por id, com a "assinatura" do que foi desenhado (para só refazer o que mudou) */
  feitos: Map<string, { camadas: import('leaflet').Layer[]; assinatura: string }>
  /** marcações de km de todos os eixos (`eixo` separa as de cada um, para desbastar pelo passo do eixo) */
  marcas: Array<{ lat: number; lng: number; label: string; posicaoM: number; eixo: number }>
  enquadrado: string
  /** o mapa já foi enquadrado onde as equipes estão (uma vez: depois, quem manda é quem usa) */
  nasEquipes: boolean
}

export function MapaPosicoes({
  trechos,
  dados,
  instante,
  aoVivo,
  camadas,
  cores,
  selecao,
  aoSelecionar,
  foco
}: {
  trechos: ObraTrecho[]
  dados: Dados
  instante: number
  aoVivo: boolean
  camadas: CamadasPosicoes
  cores: Map<string, string>
  selecao: SelecaoPosicoes
  aoSelecionar: (s: SelecaoPosicoes) => void
  /** leva o mapa até um ponto (o item escolhido na lista); `vez` muda a cada pedido */
  foco: { lat: number; lng: number; vez: number } | null
}): ReactNode {
  const ref = useRef<HTMLDivElement | null>(null)
  const estado = useRef<Estado | null>(null)
  const aoSelecionarRef = useRef(aoSelecionar)
  useEffect(() => {
    aoSelecionarRef.current = aoSelecionar
  }, [aoSelecionar])
  // o mapa carrega depois da primeira pintura: os desenhos esperam por ele
  const [pronto, setPronto] = useState(false)

  // o mapa nasce uma vez
  useEffect(() => {
    let cancelado = false
    let observador: ResizeObserver | null = null
    void (async () => {
      const L = await loadLeaflet()
      if (cancelado || !ref.current) return
      const mapa = L.map(ref.current, {
        zoomControl: false,
        attributionControl: false,
        maxZoom: 18
      })
      L.control.zoom({ zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar' }).addTo(mapa)
      addBaseMapEsri(mapa, L)
      prepararPainelMarcacoes(mapa)
      mapa.setView([-15.8, -47.9], 5)
      const e: Estado = {
        L,
        mapa,
        eixos: L.layerGroup().addTo(mapa),
        marcacoes: L.layerGroup().addTo(mapa),
        programacao: L.layerGroup().addTo(mapa),
        demandas: L.layerGroup().addTo(mapa),
        rastros: L.layerGroup().addTo(mapa),
        aparelhos: L.layerGroup().addTo(mapa),
        telaDesenho: L.canvas({ padding: 0.3 }),
        feitos: new Map(),
        marcas: [],
        enquadrado: '',
        nasEquipes: false
      }
      estado.current = e
      const marcar = (): void => {
        e.marcacoes.clearLayers()
        const naTela = mapa.getBounds().pad(0.1)
        // as marcações de cada eixo são desbastadas em separado (o passo é o do eixo)
        const porEixo = new Map<number, typeof e.marcas>()
        for (const m of e.marcas) porEixo.set(m.eixo, [...(porEixo.get(m.eixo) ?? []), m])
        for (const lista of porEixo.values())
          for (const m of filtrarPorZoom(lista, mapa.getZoom(), mapa.getCenter().lat))
            if (naTela.contains([m.lat, m.lng])) desenharMarcacao(L, e.marcacoes, m)
      }
      mapa.on('moveend zoomend', marcar)
      mapa.on('click', () => aoSelecionarRef.current(null))
      observador = new ResizeObserver(() => mapa.invalidateSize())
      observador.observe(ref.current)
      setPronto(true)
    })()
    return () => {
      cancelado = true
      observador?.disconnect()
      estado.current?.mapa.remove()
      estado.current = null
    }
  }, [])

  // eixos e marcações de km
  useEffect(() => {
    const e = estado.current
    if (!e) return
    const { L, mapa } = e
    e.eixos.clearLayers()
    e.marcas = []
    trechos.forEach((t, eixo) => {
      const linha = linhaDoTrecho(t)
      if (!linha) return
      const coords = linha.coordinates as number[][]
      const pontos = coords.map((c) => [c[1]!, c[0]!] as LatLng)
      L.polyline(pontos, {
        color: COR_TRACADO_FUNDO,
        weight: 3,
        opacity: 0.85,
        interactive: false
      }).addTo(e.eixos)
      for (const m of posicionarMarcadores(coords, marcadoresDoTrecho(t)))
        e.marcas.push({ ...m, eixo })
    })
    mapa.fire('moveend')
  }, [trechos, pronto])

  // o instante: aparelhos, demandas e programação
  useEffect(() => {
    const e = estado.current
    if (!e) return
    const { L } = e
    const coordsDe = new Map<string, number[][]>()
    for (const t of trechos) {
      const linha = linhaDoTrecho(t)
      if (linha) coordsDe.set(t.id, linha.coordinates as number[][])
    }
    const vivos = new Set<string>()
    /** Mantém o desenho de um item: só refaz quando a assinatura muda. */
    const manter = (
      id: string,
      assinatura: string,
      fazer: () => import('leaflet').Layer[]
    ): import('leaflet').Layer[] => {
      vivos.add(id)
      const atual = e.feitos.get(id)
      if (atual && atual.assinatura === assinatura) return atual.camadas
      atual?.camadas.forEach((c) => c.remove())
      const camadas = fazer()
      e.feitos.set(id, { camadas, assinatura })
      return camadas
    }
    const sel = (tipo: NonNullable<SelecaoPosicoes>['tipo'], id: string): boolean =>
      selecao?.tipo === tipo && selecao.id === id
    const escolher =
      (tipo: NonNullable<SelecaoPosicoes>['tipo'], id: string) =>
      (ev: { originalEvent?: Event }) => {
        ev.originalEvent?.stopPropagation()
        aoSelecionarRef.current({ tipo, id })
      }
    const icone = (html: string): import('leaflet').DivIcon =>
      L.divIcon({ className: '', iconSize: [0, 0], html })

    // ── programação ──
    if (camadas.programacao)
      for (const p of dados.programacao) {
        if (!trechoVigenteEm(p, instante)) continue
        const coords = p.trecho_id ? coordsDe.get(p.trecho_id) : undefined
        if (!coords || p.pi == null) continue
        const av = avancoDoTrecho(p, instante)
        const lo = Math.min(p.pi, p.pf ?? p.pi)
        const hi = Math.max(p.pi, p.pf ?? p.pi)
        const escolhido = sel('trecho', p.id)
        const titulo = p.servico ?? 'Trecho programado'
        const balao = htmlBalao(titulo, textoDoTrecho(p, av.executado, av.percentual))
        if (hi > lo) {
          manter(
            `prog:${p.id}`,
            `${escolhido}|${av.segmentos.map((s) => s.join('-')).join(',')}|${av.concluido}|${Math.round(av.percentual)}`,
            () => {
              const previsto = L.polyline(pontosNoEixo(coords, lo, hi), {
                color: COR_TRECHO_PREVISTO,
                weight: escolhido ? 9 : 6,
                opacity: 0.9,
                dashArray: av.concluido ? undefined : '2 9',
                lineCap: 'round'
              })
                .bindTooltip(balao, { sticky: true })
                .on('click', escolher('trecho', p.id))
                .addTo(e.programacao)
              const feitos = (av.concluido ? [[lo, hi] as [number, number]] : av.segmentos).map(
                ([a, b]) =>
                  L.polyline(pontosNoEixo(coords, a, b), {
                    color: COR_TRECHO_FEITO,
                    weight: escolhido ? 9 : 6,
                    opacity: 0.95,
                    interactive: false,
                    lineCap: 'round'
                  }).addTo(e.programacao)
              )
              return [previsto, ...feitos]
            }
          )
        } else {
          const [pt] = posicionarMarcadores(coords, [{ posicaoM: lo }])
          if (!pt) continue
          manter(`prog:${p.id}`, `${escolhido}|${Math.round(av.percentual)}`, () => [
            comNome(
              L.marker([pt.lat, pt.lng], {
                icon: icone(htmlTrechoPonto(av.percentual, escolhido)),
                alt: titulo,
                zIndexOffset: 100
              }),
              titulo
            )
              .bindTooltip(balao, { direction: 'top', offset: [0, -14] })
              .on('click', escolher('trecho', p.id))
              .addTo(e.programacao)
          ])
        }
      }

    // ── demandas ──
    if (camadas.demandas)
      for (const d of dados.demandas) {
        const estadoD = estadoDaDemanda(d, instante)
        if (estadoD === 'futura') continue
        const coords = d.trecho_id ? coordsDe.get(d.trecho_id) : undefined
        if (!coords || d.pi == null) continue
        const escolhido = sel('demanda', d.id)
        const titulo = tituloDaDemanda(d)
        manter(`dem:${d.id}`, `${estadoD}|${escolhido}`, () => {
          const lo = Math.min(d.pi!, d.pf ?? d.pi!)
          const hi = Math.max(d.pi!, d.pf ?? d.pi!)
          const out: import('leaflet').Layer[] = []
          if (hi > lo)
            out.push(
              L.polyline(pontosNoEixo(coords, lo, hi), {
                color: corDaDemanda(estadoD),
                weight: escolhido ? 8 : 5,
                opacity: 0.9,
                interactive: false
              }).addTo(e.demandas)
            )
          const [pt] = posicionarMarcadores(coords, [{ posicaoM: d.pi! }])
          if (pt)
            out.push(
              comNome(
                L.marker([pt.lat, pt.lng], {
                  icon: icone(htmlDemanda(estadoD, escolhido)),
                  alt: titulo,
                  zIndexOffset: estadoD === 'atendida' ? 200 : 400
                }),
                titulo
              )
                .bindTooltip(htmlBalao(titulo, textoDaDemanda(d, estadoD)), {
                  direction: 'top',
                  offset: [0, -26]
                })
                .on('click', escolher('demanda', d.id))
                .addTo(e.demandas)
            )
          return out
        })
      }

    // ── aparelhos ──
    if (camadas.equipes)
      dados.aparelhos.forEach((a) => {
        const p = posicaoDoAparelho(a, instante, aoVivo, dados.agora)
        if (!p) return
        const semSinal = p.idade > SEM_SINAL_S
        const escolhido = sel('aparelho', a.id)
        const cor = cores.get(a.id) ?? '#1d4ed8'
        const idade = haQuanto(p.idade)
        // a hora do registro que o marcador mostra: a referência é agora (ao vivo) ou o instante da linha do tempo
        const referencia = aoVivo ? dados.agora : instante
        const quando = horaDoRegistro(referencia - p.idade, referencia)
        const [marcador] = manter(
          `apa:${a.id}`,
          `${semSinal}|${semSinal ? idade : ''}|${quando}|${escolhido}|${cor}`,
          () => [
            L.marker([p.lat, p.lng], {
              icon: icone(
                htmlAparelho({
                  curto: rotuloCurto(a.nome),
                  nome: a.nome,
                  cor,
                  semSinal,
                  idade,
                  quando,
                  selecionado: escolhido
                })
              ),
              title: a.nome,
              alt: a.nome,
              zIndexOffset: 1000
            })
              .on('click', escolher('aparelho', a.id))
              .addTo(e.aparelhos)
          ]
        )
        ;(marcador as import('leaflet').Marker).setLatLng([p.lat, p.lng])
        if (camadas.rastro) {
          const caminho = aoVivo
            ? (a.pontos.map((x) => [x[1], x[2]]) as LatLng[])
            : trilhaAte(a.pontos, instante, instante - RASTRO_S)
          const [linha] = manter(`ras:${a.id}`, `${cor}|${escolhido}`, () => [
            L.polyline([], {
              color: cor,
              weight: escolhido ? 5 : 3,
              opacity: 0.9,
              interactive: false,
              renderer: e.telaDesenho
            }).addTo(e.rastros)
          ])
          ;(linha as import('leaflet').Polyline).setLatLngs(caminho)
        }
      })

    // o que não está mais no instante sai do mapa
    for (const [id, f] of e.feitos)
      if (!vivos.has(id)) {
        f.camadas.forEach((c) => c.remove())
        e.feitos.delete(id)
      }
  }, [trechos, dados, instante, aoVivo, camadas, cores, selecao, pronto])

  // o enquadramento: com aparelho, uma vez onde as equipes estão (o eixo da obra pode ter centenas de km); sem
  // aparelho, o eixo da obra. Num efeito só: o Leaflet ignora o enquadramento pedido no meio da animação de outro
  useEffect(() => {
    const e = estado.current
    if (!e || e.nasEquipes) return
    const pts = dados.aparelhos.map((a) => [a.ultima[1], a.ultima[2]] as LatLng)
    if (pts.length) {
      e.nasEquipes = true
      e.mapa.fitBounds(e.L.latLngBounds(pts), { padding: [80, 80], maxZoom: 15 })
      return
    }
    const linhas = trechos.flatMap((t) => {
      const linha = linhaDoTrecho(t)
      return linha ? [{ id: t.id, coords: linha.coordinates as number[][] }] : []
    })
    const chave = linhas.map((l) => l.id).join(',')
    if (!linhas.length || e.enquadrado === chave) return
    e.enquadrado = chave
    const limites = e.L.latLngBounds(
      linhas.flatMap((l) => l.coords.map((c) => [c[1]!, c[0]!] as LatLng))
    )
    e.mapa.fitBounds(limites, { padding: [30, 30], maxZoom: 14 })
  }, [trechos, dados, pronto])

  useEffect(() => {
    const e = estado.current
    if (!e || !foco) return
    e.mapa.flyTo([foco.lat, foco.lng], Math.max(e.mapa.getZoom(), 15), { duration: 0.6 })
  }, [foco, pronto])

  return (
    <div
      ref={ref}
      role="application"
      aria-label="Mapa das posições das equipes, das demandas e da programação"
      className="h-full w-full bg-bg-elevated"
    />
  )
}
