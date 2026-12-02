/**
 * Os itens da semana (a view com o executado) no formato da planilha do centro de operação, e o arquivo baixado no
 * navegador. O MCP usa `itensParaPlanilha` com o mesmo caminho.
 */
import { XLSX_MIME, downloadBlob } from '@/lib/files/download'
import {
  gerarPlanilhaProgramacao,
  nomeDaProgramacao,
  type ItemPlanilhaProgramacao
} from '@/lib/xlsx/programacao/planilha'
import type { LadoRotulos } from '@/types/conserva'
import type { ProgramacaoItemExecucao } from '@/types/programacao'

export type ItemDaView = Pick<
  ProgramacaoItemExecucao,
  | 'frente_id'
  | 'frente_nome'
  | 'frente_ordem'
  | 'ordem'
  | 'executor_nome'
  | 'trecho_id'
  | 'trecho_nome'
  | 'lados'
  | 'km_inicial'
  | 'km_final'
  | 'dias'
  | 'area'
  | 'interdicao'
  | 'obs'
  | 'demanda_tipo'
  | 'demanda_numero'
>

/** Os itens da view para a planilha, com os nomes dos lados do local. */
export function itensParaPlanilha(
  itens: readonly ItemDaView[],
  locais: readonly { id: string; lado_rotulos: LadoRotulos | null }[]
): ItemPlanilhaProgramacao[] {
  return itens.map((i) => ({
    frente_id: i.frente_id,
    frente_nome: i.frente_nome,
    frente_ordem: i.frente_ordem,
    ordem: i.ordem,
    executor_nome: i.executor_nome,
    trecho_nome: i.trecho_nome,
    lado_rotulos: locais.find((l) => l.id === i.trecho_id)?.lado_rotulos ?? null,
    lados: i.lados,
    km_inicial: i.km_inicial == null ? null : Number(i.km_inicial),
    km_final: i.km_final == null ? null : Number(i.km_final),
    dias: i.dias,
    area: i.area,
    interdicao: i.interdicao,
    obs: i.obs,
    demanda_tipo: i.demanda_tipo,
    demanda_numero: i.demanda_numero
  }))
}

/** Monta e baixa a planilha da semana. Devolve o nome do arquivo. */
export async function baixarPlanilhaProgramacao(e: {
  obra: { codigo: string; nome?: string | null }
  inicio: string
  itens: readonly ItemDaView[]
  locais: readonly { id: string; lado_rotulos: LadoRotulos | null }[]
  situacao?: string | null
}): Promise<string> {
  const agora = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  const bytes = await gerarPlanilhaProgramacao({
    obra: e.obra,
    inicio: e.inicio,
    itens: itensParaPlanilha(e.itens, e.locais),
    situacao: e.situacao,
    geradaEm: `${p(agora.getDate())}/${p(agora.getMonth() + 1)}/${agora.getFullYear()} ${p(agora.getHours())}:${p(agora.getMinutes())}`
  })
  const arquivo = nomeDaProgramacao(e.obra.codigo, e.inicio)
  downloadBlob(new Blob([bytes as BlobPart], { type: XLSX_MIME }), arquivo)
  return arquivo
}
