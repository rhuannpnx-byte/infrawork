/**
 * Gera no navegador a planilha de resposta das demandas: lê os itens e as fotos, baixa cada foto, reduz para o
 * tamanho da célula (lado maior até 1024 px) e monta o arquivo no layout do fiscal.
 */
import { downloadBlob, XLSX_MIME } from '@/lib/files/download'
import { hojeLocalISO } from '@/lib/format/local-date'
import {
  gerarRespostaDemandas,
  nomeDaResposta,
  type FotoResposta
} from '@/lib/xlsx/demandas/exportar'
import type { DemandaItemVista } from '@/types/demandas'
import { baixarFoto, emParalelo, paraJpeg } from './fotos'
import { carregarFotos, carregarItens } from './hooks'
import { itemParaResposta, type NumeracaoDoLocal } from './resposta'

export interface ExportacaoResposta {
  obraId: string
  obraCodigo: string
  /** as demandas da resposta */
  demandaIds: string[]
  /** só os itens pendentes (aberto e em atendimento) */
  somentePendentes?: boolean
  locais: readonly NumeracaoDoLocal[]
  aoAvancar?: (texto: string) => void
}

const ordenar = (a: DemandaItemVista, b: DemandaItemVista): number =>
  a.tipo_nome.localeCompare(b.tipo_nome, 'pt-BR') ||
  a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }) ||
  a.ordem - b.ordem

/** Monta e baixa a planilha. Devolve quantos itens e fotos foram. */
export async function exportarResposta(
  e: ExportacaoResposta
): Promise<{ itens: number; fotos: number; arquivo: string }> {
  e.aoAvancar?.('Lendo os itens…')
  let itens = (await carregarItens(e.obraId, { demandaIds: e.demandaIds })).sort(ordenar)
  if (e.somentePendentes)
    itens = itens.filter((i) => i.situacao === 'aberto' || i.situacao === 'em_atendimento')
  if (!itens.length) throw new Error('Nenhum item para a resposta.')
  const fotos = await carregarFotos(itens.map((i) => i.id))
  let feitas = 0
  const bytes = new Map<string, FotoResposta | null>()
  await emParalelo(fotos, 4, async (f) => {
    try {
      const blob = await baixarFoto(f.storage_key)
      const j = await paraJpeg(blob, { maxLado: 1024, qualidade: 0.8 })
      bytes.set(f.id, {
        dados: new Uint8Array(await j.blob.arrayBuffer()),
        largura: j.width,
        altura: j.height
      })
    } catch {
      bytes.set(f.id, null)
    }
    feitas++
    e.aoAvancar?.(`Baixando as fotos: ${feitas} de ${fotos.length}…`)
  })
  const daFoto = (itemId: string, papel: 'evidencia' | 'correcao'): FotoResposta[] =>
    fotos
      .filter((f) => f.demanda_item_id === itemId && f.papel === papel)
      .map((f) => bytes.get(f.id))
      .filter((x): x is FotoResposta => !!x)
  e.aoAvancar?.('Montando a planilha…')
  const buf = await gerarRespostaDemandas(
    itens.map((i) =>
      itemParaResposta(i, e.locais, {
        evidencias: daFoto(i.id, 'evidencia'),
        correcoes: daFoto(i.id, 'correcao')
      })
    )
  )
  const arquivo = nomeDaResposta(
    itens.map((i) => ({ tipo: i.tipo_nome, numero: i.numero })),
    e.obraCodigo,
    hojeLocalISO()
  )
  downloadBlob(new Blob([buf], { type: XLSX_MIME }), arquivo)
  return { itens: itens.length, fotos: [...bytes.values()].filter(Boolean).length, arquivo }
}
