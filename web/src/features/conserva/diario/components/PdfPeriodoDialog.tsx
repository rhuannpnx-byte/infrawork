/** O PDF do período: os diários aprovados entre duas datas, um por página, com o sumário. */
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { FileDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { contar } from '@/lib/rotulos'
import { imprimirPeriodo, type CabecalhoEntrada } from '../gerar-pdf'
import { dataBR } from '../regras'

export function PdfPeriodoDialog({
  cab,
  inicial,
  aprovadosNoMes,
  lerDemandas,
  aoFechar
}: {
  cab: CabecalhoEntrada
  inicial: { de: string; ate: string }
  /** quantos aprovados o mês da tela tem (só para orientar) */
  aprovadosNoMes: number
  lerDemandas: boolean
  aoFechar: () => void
}): ReactNode {
  const [de, setDe] = useState(inicial.de)
  const [ate, setAte] = useState(inicial.ate)
  const [comFotos, setComFotos] = useState(true)
  const [tentou, setTentou] = useState(false)
  const [progresso, setProgresso] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const erros = {
    de: !de ? 'Informe o primeiro dia.' : null,
    ate: !ate
      ? 'Informe o último dia.'
      : de && ate < de
        ? 'O último dia vem depois do primeiro.'
        : null
  }

  const gerar = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    setTentou(true)
    if (erros.de || erros.ate) return
    setErro(null)
    setProgresso('Preparando…')
    try {
      const n = await imprimirPeriodo({
        cab,
        de,
        ate,
        comFotos,
        lerDemandas,
        aoAvancar: setProgresso
      })
      if (!n) {
        setErro(`Nenhum diário aprovado de ${dataBR(de)} a ${dataBR(ate)}.`)
        return
      }
      toast.success(`${contar(n, 'diário', 'diários')} no PDF: escolha "Salvar como PDF".`)
      aoFechar()
    } catch (x) {
      setErro(`Não foi possível gerar o PDF. ${(x as Error).message}`)
    } finally {
      setProgresso(null)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && aoFechar()} size="md" disableDismiss={!!progresso}>
      <form onSubmit={(e) => void gerar(e)} noValidate>
        <DialogHeader>
          <DialogTitle>PDF do período</DialogTitle>
          <DialogDescription>
            Os diários aprovados no período, um por página, com o sumário na primeira.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-2 gap-3">
            <Campo rotulo="De" obrigatorio erro={tentou ? erros.de : null}>
              <Input type="date" value={de} onChange={(e) => setDe(e.target.value)} />
            </Campo>
            <Campo rotulo="Até" obrigatorio erro={tentou ? erros.ate : null}>
              <Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
            </Campo>
          </div>
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--accent)]"
              checked={comFotos}
              onChange={(e) => setComFotos(e.target.checked)}
            />
            Com as fotos (o arquivo fica maior)
          </label>
          <p className="text-sm text-text-muted">
            O mês na tela tem {contar(aprovadosNoMes, 'diário aprovado', 'diários aprovados')}.
            Rascunhos não entram.
          </p>
          {progresso ? (
            <p role="status" className="text-sm text-text-muted">
              {progresso}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={aoFechar} disabled={!!progresso}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!!progresso}>
            <FileDown size={12} /> {progresso ? 'Gerando…' : 'Gerar PDF'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
