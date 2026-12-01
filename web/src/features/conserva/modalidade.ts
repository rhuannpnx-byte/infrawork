/** A modalidade da obra em uso, para o menu (os itens da conserva só aparecem em obra de conserva). */
import { useCurrentScope } from '@/hooks/useCurrentScope'
import type { ObraModalidade } from '@/types/conserva'
import { useModalidadeObra } from './hooks'

export function useModalidadeDoEscopo(): ObraModalidade | null {
  const { obraId } = useCurrentScope()
  return useModalidadeObra(obraId).data ?? null
}
