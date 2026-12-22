import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Campo } from '@/components/ui/campo'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { contar } from '@/lib/rotulos'
import type { Recurso, RecursoClasse } from '@/types/orcamento'
import { detalheDoErro } from '../lib/erro'
import { useDefinirClasse } from '../hooks/recursos'

/** Põe a mesma classe gerencial nos recursos marcados na lista (ou tira, voltando à do grupo). */
interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  obraId: string
  recursos: Recurso[]
  classes: RecursoClasse[]
  aoConcluir: () => void
}

export function DefinirClasseDialog(props: Props): ReactNode {
  // montado só aberto: cada abertura começa em branco
  return props.open ? <DefinirClasse {...props} /> : null
}

function DefinirClasse({
  open,
  onOpenChange,
  obraId,
  recursos,
  classes,
  aoConcluir
}: Props): ReactNode {
  const definir = useDefinirClasse()
  const [classeId, setClasseId] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  const enviar = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    setErro(null)
    try {
      const n = await definir.mutateAsync({
        obraId,
        recursoIds: recursos.map((r) => r.id),
        classeId: classeId || null
      })
      toast.success(
        n === 0
          ? 'Nada mudou: os recursos já estavam assim.'
          : classeId
            ? `Classe definida em ${contar(n, 'recurso', 'recursos')}.`
            : `Classe tirada de ${contar(n, 'recurso', 'recursos')}: vale a do grupo.`
      )
      aoConcluir()
      onOpenChange(false)
    } catch (err) {
      setErro(`Não foi possível definir a classe. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="md" disableDismiss={definir.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>Definir classe gerencial</DialogTitle>
          <DialogDescription>
            {contar(recursos.length, 'recurso marcado', 'recursos marcados')}. A classe não muda
            nenhum valor: vale mesmo com o orçamento travado pela linha de base.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <Campo
            rotulo="Classe gerencial"
            dica="Em branco, mão de obra, equipamento e combustível vão pela classe do grupo; material e administrativo ficam sem classe."
          >
            <Select
              value={classeId}
              onChange={(e) => setClasseId(e.target.value)}
              data-foco-inicial=""
            >
              <option value="">Tirar a classe (vale a do grupo)</option>
              {classes
                .filter((c) => c.ativo)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
            </Select>
          </Campo>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={definir.isPending}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={definir.isPending}>
            {definir.isPending ? 'Salvando…' : 'Definir classe'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
