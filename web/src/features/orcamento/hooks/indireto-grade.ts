/**
 * Edição da grade do indireto analítico com gravação automática: liga a fila de gravação
 * (`lib/fila-grade-indireto`) à consulta da grade e à tela.
 */
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { detalheDoErro } from '@/features/orcamento/lib/erro'
import type { GradeIndireto } from '@/lib/indireto/grade'
import { criarFilaGrade, type InsumoNovo, type MudancaCelula } from '../lib/fila-grade-indireto'
import { useGradeIndireto, useSalvarGradeIndireto } from './indireto'

export type { InsumoNovo, MudancaCelula }

export function useEdicaoGradeIndireto(id: string): {
  consulta: ReturnType<typeof useGradeIndireto>
  /** a grade como está na tela; `null` antes da primeira leitura ou em item de valor fechado */
  grade: GradeIndireto | null
  setCelulas: (mudancas: MudancaCelula[]) => void
  adicionar: (insumo: InsumoNovo) => void
  remover: (recursoId: string) => void
  setMeses: (n: number) => void
  /** Grava o que está na fila e espera a gravação terminar; devolve a versão atual da grade. */
  gravarAgora: () => Promise<number>
  /** Descarta a fila e relê a grade do banco. */
  recarregar: () => Promise<void>
  /** Para `EstadoGravacao`: há mudança na fila ou a caminho, e a falha da última gravação. */
  estado: { isPending: boolean; error: Error | null }
} {
  const consulta = useGradeIndireto(id)
  const salvar = useSalvarGradeIndireto()
  const [grade, setGrade] = useState<GradeIndireto | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<Error | null>(null)
  const obraId = consulta.data?.item.obra_id ?? ''

  const [fila] = useState(() => criarFilaGrade())
  // o que a fila usa para gravar e reler muda com o item; os avisos e o estado vão para a tela
  const { mutateAsync } = salvar
  const { refetch } = consulta
  useEffect(() => {
    fila.ligar({
      salvar: (dados) => mutateAsync({ id, obra_id: obraId, ...dados }),
      reler: async () => {
        const r = await refetch()
        return r.data?.grade ? { grade: r.data.grade, rev: r.data.item.grade_rev } : null
      },
      publicar: (g) => setGrade(g),
      ocupado: (sim) => setOcupado(sim),
      aviso: (a) => {
        if (a === null) return setErro(null)
        if ('desatualizado' in a) {
          toast.error(
            'A grade foi alterada em outra tela ou por outra pessoa e foi recarregada. Confira e refaça a última alteração.'
          )
          return
        }
        const detalhe = detalheDoErro(a.erro) ?? 'Tente de novo.'
        setErro(new Error(detalhe))
        toast.error(
          `Não foi possível gravar a grade. ${detalhe} A grade voltou ao que está gravado.`
        )
      }
    })
  }, [fila, mutateAsync, refetch, id, obraId])

  // grade do banco → tela (a fila só aceita com nada por gravar e se não for mais velha que a da tela)
  const lida = consulta.data
  useEffect(() => {
    if (lida?.grade) fila.receber(lida.grade, lida.item.grade_rev)
  }, [fila, lida])

  // sair da tela com mudança na fila: grava já; fechar o navegador avisa
  useEffect(() => {
    const aviso = (e: BeforeUnloadEvent): void => {
      if (fila.ocupada()) e.preventDefault()
    }
    window.addEventListener('beforeunload', aviso)
    return () => {
      window.removeEventListener('beforeunload', aviso)
      if (fila.ocupada()) void fila.gravar()
    }
  }, [fila])

  return {
    consulta,
    grade,
    setCelulas: fila.setCelulas,
    adicionar: fila.adicionar,
    remover: fila.remover,
    setMeses: fila.setMeses,
    gravarAgora: fila.gravarAgora,
    recarregar: fila.recarregar,
    estado: { isPending: ocupado, error: erro }
  }
}
