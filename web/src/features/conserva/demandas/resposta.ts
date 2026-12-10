/**
 * A resposta de um item: o texto para colar na mensagem ao cliente e o item no formato da planilha de resposta
 * (km pela numeração do local, o sentido como veio, as fotos em bytes).
 */
import { kmDaPosicao, type NumeracaoLocal } from '@/lib/xlsx/conserva/layouts'
import { textoDoKmDemanda } from '@/lib/xlsx/demandas/colunas'
import type { FotoResposta, ItemResposta } from '@/lib/xlsx/demandas/exportar'
import { rotuloDemandaItemSituacao, rotuloLado } from '@/lib/rotulos'
import type { DemandaItemVista } from '@/types/demandas'
import { dataHoraBR } from './prazo'

export type ItemParaResposta = Pick<
  DemandaItemVista,
  | 'tipo_nome'
  | 'numero'
  | 'ordem'
  | 'grupo'
  | 'equipe_nome'
  | 'frente_nome'
  | 'trecho_id'
  | 'trecho_nome'
  | 'local_texto'
  | 'lado'
  | 'lado_rotulo'
  | 'lado_texto'
  | 'posicao_inicio_m'
  | 'posicao_fim_m'
  | 'km_texto'
  | 'elemento'
  | 'acao'
  | 'detalhe'
  | 'extras'
  | 'prazo_efetivo'
  | 'situacao'
  | 'atendido_em'
> &
  Partial<Pick<DemandaItemVista, 'lados'>>

export type NumeracaoDoLocal = NumeracaoLocal & { id: string }

/** O km do item: pela posição na numeração do local; sem ela, o texto como veio. */
export function kmDoItem(
  i: Pick<ItemParaResposta, 'trecho_id' | 'posicao_inicio_m' | 'posicao_fim_m' | 'km_texto'>,
  locais: readonly NumeracaoDoLocal[]
): {
  ini: number | null
  fim: number | null
  texto: string | null
  /** o pedido veio do km maior para o menor (a posição do banco é crescente) */
  invertido?: boolean
} {
  const l = i.trecho_id ? locais.find((x) => x.id === i.trecho_id) : null
  if (l && i.posicao_inicio_m != null) {
    const ini = kmDaPosicao(Number(i.posicao_inicio_m), l)
    const fim = i.posicao_fim_m != null ? kmDaPosicao(Number(i.posicao_fim_m), l) : null
    // o banco guarda a posição em ordem crescente; o pedido pode ter vindo do km maior para o menor ("187,9 a 187,8")
    const veio = /^\s*([\d.,]+)\s+a\s+([\d.,]+)\s*$/.exec(i.km_texto ?? '')
    const n = (t: string): number => Number(t.replace(/\./g, '').replace(',', '.'))
    if (
      veio &&
      fim != null &&
      Math.abs(n(veio[1]!) - fim) < 0.0005 &&
      Math.abs(n(veio[2]!) - ini) < 0.0005
    )
      return { ini: fim, fim: ini, texto: textoDoKmDemanda(fim, ini), invertido: true }
    return { ini, fim, texto: textoDoKmDemanda(ini, fim) }
  }
  return { ini: null, fim: null, texto: i.km_texto }
}

/** O lado como a tela mostra: o nome no local ("Oeste"), o texto do pedido ou o rótulo padrão. */
export function ladoDoItem(
  i: Pick<ItemParaResposta, 'lado' | 'lados' | 'lado_rotulo' | 'lado_texto'>
): string | null {
  // o nome dos lados no local ("Sul e Norte") vem do banco; sem ele, o código do lado ou como veio no pedido
  const temLado = !!i.lado || (i.lados?.length ?? 0) > 0
  if (temLado && i.lado_rotulo) return i.lado_rotulo
  if (i.lado) return rotuloLado(i.lado)
  return i.lado_texto
}

/**
 * "TRO 23112026 · item 1 · BR-452 km 187,9 Oeste · PLACA — REMOVER · atendido em 29/10/2026 10:30" (o que falta
 * sai; pendente diz a situação).
 */
export function textoResposta(i: ItemParaResposta, locais: readonly NumeracaoDoLocal[]): string {
  const km = kmDoItem(i, locais).texto
  const onde = [i.trecho_nome ?? i.local_texto, km ? `km ${km}` : null, ladoDoItem(i)]
    .filter(Boolean)
    .join(' ')
  const oque = [i.elemento, i.acao].filter(Boolean).join(' — ')
  const situacao =
    i.situacao === 'atendido'
      ? `atendido em ${dataHoraBR(i.atendido_em)}`
      : rotuloDemandaItemSituacao(i.situacao).toLowerCase()
  return [`${i.tipo_nome} ${i.numero}`, `item ${i.ordem}`, onde || null, oque || null, situacao]
    .filter(Boolean)
    .join(' · ')
}

/** O item no formato da planilha de resposta. */
export function itemParaResposta(
  i: ItemParaResposta,
  locais: readonly NumeracaoDoLocal[],
  fotos: { evidencias: FotoResposta[]; correcoes: FotoResposta[] }
): ItemResposta {
  const km = kmDoItem(i, locais)
  return {
    grupo: i.grupo ?? i.equipe_nome ?? i.frente_nome ?? 'Itens',
    tipo: i.tipo_nome,
    numero: i.numero,
    ordem: i.ordem,
    rodovia: i.local_texto ?? i.trecho_nome,
    sentido: i.lado_texto ?? (i.lado ? (ladoDoItem(i)?.toUpperCase() ?? null) : null),
    km_inicial: km.ini,
    km_final: km.fim,
    km_texto: km.texto,
    elemento: i.elemento,
    acao: i.acao,
    extras: i.extras,
    detalhe: i.detalhe,
    prazo: i.prazo_efetivo,
    situacao: i.situacao,
    atendido_em: i.atendido_em,
    evidencias: fotos.evidencias,
    correcoes: fotos.correcoes
  }
}
