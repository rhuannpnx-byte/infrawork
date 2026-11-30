import { useParteDoPacote } from '@/core/offline/usePacotes'
import { PARTE_EQUIPAMENTOS, type EquipamentoDeCarga } from './pacoteCarreteiro'

/**
 * Equipamentos de carga (a máquina que carregou o caminhão) na viagem da ficha sem NF, guardados no pacote do
 * Carreteiro: os equipamentos da obra, isto é, os que estão com um chefe de equipe do projeto (o SIGA web oferece o
 * cadastro inteiro; o servidor aceita qualquer equipamento ativo no envio). Só é lida do aparelho quando o seletor
 * abre (`ativo`).
 */
export function useEquipamentosDeCarga(
  obraId: string | null | undefined,
  ativo: boolean,
): { itens: EquipamentoDeCarga[]; loading: boolean } {
  const lista = useParteDoPacote<EquipamentoDeCarga[]>(
    obraId,
    'carreteiro',
    PARTE_EQUIPAMENTOS,
    ativo,
  )
  return { itens: lista ?? [], loading: ativo && lista === undefined }
}

/** Como o equipamento aparece no campo e na revisão: o prefixo e, se houver, marca e modelo. */
export const rotuloDoEquipamento = (
  e: Pick<EquipamentoDeCarga, 'prefixo' | 'descricao'>,
): string => (e.descricao ? `${e.prefixo} · ${e.descricao}` : e.prefixo)
