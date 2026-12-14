/**
 * O que o mapa em imagem do documento precisa de um item: o traçado do local, os pontos do trecho do pedido, o
 * alfinete no km por onde ele começa (o pedido pode vir do km maior para o menor) e as marcações de km. A mesma
 * conta do mapa da gaveta (`MapaItemDemanda`).
 */
import {
  marcadoresDoTrecho,
  posicionarMarcadores
} from '@/features/planejamento/lib/marcadores-mapa'
import { linhaDoTrecho } from '@/features/planejamento/lib/trecho'
import type { PedidoMapaEstatico, PontoMapa } from '@/lib/leaflet/mapa-estatico'
import type { ObraTrecho } from '@/types/gerencial'
import type { DemandaItemVista } from '@/types/demandas'
import { kmDoItem, ladoDoItem, type NumeracaoDoLocal } from './resposta'

/** Pontos ao longo da linha, de `ini` a `fim` (metros), um a cada 25 m (até 200). */
export function pontosDoTrecho(coords: number[][], ini: number, fim: number): PontoMapa[] {
  const passos = Math.max(2, Math.min(200, Math.ceil((fim - ini) / 25)))
  const marcas = Array.from({ length: passos + 1 }, (_, i) => ({
    posicaoM: ini + ((fim - ini) * i) / passos
  }))
  return posicionarMarcadores(coords, marcas).map((p) => ({ lat: p.lat, lng: p.lng }))
}

export function mapaDoItem(
  item: Pick<
    DemandaItemVista,
    | 'trecho_id'
    | 'trecho_nome'
    | 'posicao_inicio_m'
    | 'posicao_fim_m'
    | 'km_texto'
    | 'lado'
    | 'lados'
    | 'lado_rotulo'
    | 'lado_texto'
  >,
  trechos: readonly ObraTrecho[],
  locais: readonly NumeracaoDoLocal[]
): { pedido: PedidoMapaEstatico; legenda: string } | null {
  const trecho = item.trecho_id ? trechos.find((t) => t.id === item.trecho_id) : null
  const linha = trecho ? linhaDoTrecho(trecho) : null
  if (!trecho || !linha || item.posicao_inicio_m == null) return null
  const coords = linha.coordinates as number[][]
  const km = kmDoItem(item, locais)
  const posIni = Number(item.posicao_inicio_m)
  const posFim = item.posicao_fim_m != null ? Number(item.posicao_fim_m) : null
  // o alfinete no km por onde o pedido começa
  const inicioM = km.invertido && posFim != null ? posFim : posIni
  const [a, b] =
    posFim != null ? [Math.min(posIni, posFim), Math.max(posIni, posFim)] : [posIni, posIni]
  const [alfinete] = posicionarMarcadores(coords, [{ posicaoM: inicioM }])
  const lado = ladoDoItem(item)
  return {
    pedido: {
      tracado: coords,
      trecho: b > a ? pontosDoTrecho(coords, a, b) : [],
      alfinete: alfinete ? { lat: alfinete.lat, lng: alfinete.lng } : null,
      marcacoes: posicionarMarcadores(coords, marcadoresDoTrecho(trecho)),
      // a largura da folha (190 mm) por 70 mm de altura
      largura: 760,
      altura: 280
    },
    legenda: [trecho.nome, km.texto ? `km ${km.texto}` : null, lado].filter(Boolean).join(' · ')
  }
}
