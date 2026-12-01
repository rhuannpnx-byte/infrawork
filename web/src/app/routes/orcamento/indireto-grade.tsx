import { type ReactNode } from 'react'
import { useParams } from '@tanstack/react-router'
import { RequireObra } from '@/components/layout/RequireObra'
import { GradeIndireto } from '@/features/orcamento/components/indireto/GradeIndireto'

/** Composição mês a mês de um custo indireto analítico (fora do menu: abre pela lista de custos indiretos). */
export function IndiretoGradePage(): ReactNode {
  const { id } = useParams({ from: '/orcamento/obra/indireto/$id' })
  return (
    <RequireObra pageTitle="Composição mês a mês">
      <GradeIndireto key={id} indiretoId={id} />
    </RequireObra>
  )
}
