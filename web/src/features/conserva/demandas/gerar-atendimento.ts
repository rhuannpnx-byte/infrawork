/**
 * Gera o PDF do atendimento (um item ou a demanda inteira): busca a marca da empresa da obra, as fotos, os
 * lançamentos ligados e desenha o mapa de cada item; monta o documento (`pdf-atendimento.ts`) e abre a impressão do
 * navegador, que salva em PDF.
 */
import { mapaEstatico } from '@/lib/leaflet/mapa-estatico'
import { marcaDoDocumento } from '@/lib/marca/empresa-documento'
import { printHtmlToPdf } from '@/lib/print/print-html'
import { supabase } from '@/lib/supabase/client'
import type { ObraTrecho } from '@/types/gerencial'
import type { DemandaItemVista } from '@/types/demandas'
import { fotoParaImpressao } from '../diario/imagens'
import { emParalelo } from './fotos'
import { carregarFotos, type FotoDoItem } from './hooks'
import { mapaDoItem } from './mapa-do-item'
import {
  itemDoAtendimento,
  lancamentoDoAtendimento,
  montarHtmlAtendimento,
  tituloDoAtendimento,
  type DocumentoAtendimento,
  type FotoDoAtendimento,
  type LancamentoLido,
  type MapaDoAtendimento
} from './pdf-atendimento'
import { dataHoraBR } from './prazo'
import type { NumeracaoDoLocal } from './resposta'

const COLS_LANC =
  'demanda_item_id, data, servico_display_nome, qtd, unidade, equipe_display_nome, trecho_id, trecho_nome, posicao_inicio_m, posicao_fim_m, lado_rotulo, criado_por_nome'

async function lancamentosDosItens(
  ids: string[]
): Promise<Map<string, (LancamentoLido & { demanda_item_id: string })[]>> {
  const { data, error } = await supabase
    .from('vw_acompanhamento_producao_enriquecida')
    .select(COLS_LANC)
    .in('demanda_item_id', ids)
    .order('data')
    .order('created_at')
  if (error) throw new Error(error.message)
  const out = new Map<string, (LancamentoLido & { demanda_item_id: string })[]>()
  for (const l of (data ?? []) as unknown as (LancamentoLido & { demanda_item_id: string })[]) {
    const lista = out.get(l.demanda_item_id) ?? []
    lista.push({ ...l, qtd: Number(l.qtd) })
    out.set(l.demanda_item_id, lista)
  }
  return out
}

export async function gerarPdfAtendimento(a: {
  obra: { empresa_id: string; codigo: string; nome: string }
  /** um item, ou os itens da demanda (todos da mesma demanda) */
  itens: readonly DemandaItemVista[]
  trechos: readonly ObraTrecho[]
  locais: readonly NumeracaoDoLocal[]
  aoAvancar?: (texto: string) => void
}): Promise<string> {
  const itens = [...a.itens].sort((x, y) => x.ordem - y.ordem)
  const primeiro = itens[0]
  if (!primeiro) throw new Error('Nenhum item para o documento.')
  const ids = itens.map((i) => i.id)
  a.aoAvancar?.('Lendo as fotos…')
  const [marca, fotos, lancs] = await Promise.all([
    marcaDoDocumento(a.obra.empresa_id),
    carregarFotos(ids),
    lancamentosDosItens(ids)
  ])
  const imagens = await emParalelo(fotos, 4, (f) =>
    fotoParaImpressao({ storage_bucket: null, storage_key: f.storage_key }, { maxLado: 1000 })
  )
  const imagemDe = new Map(fotos.map((f, n) => [f.id, imagens[n] ?? null]))
  const paraDoc = (f: FotoDoItem): FotoDoAtendimento => ({
    src: imagemDe.get(f.id) ?? null,
    quando: dataHoraBR(f.captured_at ?? f.created_at),
    obs: f.obs
  })

  a.aoAvancar?.(itens.length > 1 ? 'Desenhando os mapas…' : 'Desenhando o mapa…')
  const mapas = await emParalelo(itens, 2, async (i): Promise<MapaDoAtendimento | null> => {
    const m = mapaDoItem(i, a.trechos, a.locais)
    if (!m) return null
    const img = await mapaEstatico(m.pedido).catch(() => null)
    return img ? { src: img.src, legenda: m.legenda, comSatelite: img.comSatelite } : null
  })

  const doc: DocumentoAtendimento = {
    marca,
    obra: { codigo: a.obra.codigo, nome: a.obra.nome },
    demanda: {
      tipo: primeiro.tipo_nome,
      numero: primeiro.numero,
      descricao: primeiro.demanda_descricao,
      origem: primeiro.origem,
      recebida: dataHoraBR(primeiro.recebida_em)
    },
    itens: itens.map((i, n) => {
      const doItem = fotos.filter((f) => f.demanda_item_id === i.id)
      return itemDoAtendimento(i, {
        locais: a.locais,
        mapa: mapas[n] ?? null,
        evidencias: doItem.filter((f) => f.papel === 'evidencia').map(paraDoc),
        correcoes: doItem.filter((f) => f.papel === 'correcao').map(paraDoc),
        lancamentos: (lancs.get(i.id) ?? []).map((l) => lancamentoDoAtendimento(l, a.locais))
      })
    }),
    emitidoEm: Date.now()
  }
  a.aoAvancar?.('Abrindo a impressão…')
  const titulo = tituloDoAtendimento(doc)
  await printHtmlToPdf(montarHtmlAtendimento(doc), titulo)
  return titulo
}
