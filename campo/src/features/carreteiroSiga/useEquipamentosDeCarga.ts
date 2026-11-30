import { useParteDoPacote } from '@/core/offline/usePacotes'
import { PARTE_EQUIPAMENTOS, type EquipamentoDeCarga } from './pacoteCarreteiro'

/**
 * Equipamentos de carga (a máquina que carregou o caminhão): a lista que o SIGA web oferece na viagem da ficha sem
 * NF, guardada no pacote do Carreteiro. É o cadastro inteiro de equipamentos ativos da empresa, então só é lida do
 * aparelho quando o seletor abre (`ativo`).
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
