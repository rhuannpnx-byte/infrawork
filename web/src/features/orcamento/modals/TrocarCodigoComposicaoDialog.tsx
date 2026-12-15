import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogBody,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { CODIGO_COMPOSICAO_RE, useTrocarCodigoComposicao } from '../hooks/biblioteca'
import { detalheDoErro } from '../lib/erro'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  servicoId: string
  codigoAtual: string
  /** Códigos já usados na obra (serviços e grupos), para avisar antes de gravar. */
  codigosDaObra: readonly string[]
  aoTrocar: (novo: string) => void
}

/**
 * Trocar o código da composição (0117) sem criar outra: as versões, a planilha orçamentária e o cronograma continuam
 * ligados a ela. O grupo do código novo é criado se faltar; o grupo antigo que ficar vazio sai.
 */
export function TrocarCodigoComposicaoDialog({
  open,
  onOpenChange,
  servicoId,
  codigoAtual,
  codigosDaObra,
  aoTrocar
}: Props): ReactNode {
  const trocar = useTrocarCodigoComposicao()
  // montado só aberto (o editor cuida disso): o estado nasce do código atual
  const [codigo, setCodigo] = useState(codigoAtual)
  const [tentou, setTentou] = useState(false)
  const [erroGeral, setErroGeral] = useState<string | null>(null)

  const c = codigo.trim()
  let erroCodigo: string | undefined
  if (!c) erroCodigo = 'Informe o código novo.'
  else if (c === codigoAtual) erroCodigo = 'É o código atual. Digite o novo.'
  else if (!CODIGO_COMPOSICAO_RE.test(c))
    erroCodigo = 'Use algarismos e pontos, de 1 a 3 por nível (ex.: 02.03.05), ou IMP- e o número.'
  else if (codigosDaObra.includes(c)) erroCodigo = 'Este código já existe nesta obra.'

  const onSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    setErroGeral(null)
    if (erroCodigo) {
      setTentou(true)
      return
    }
    try {
      const r = await trocar.mutateAsync({ servico_id: servicoId, codigo: c })
      aoTrocar(r.codigo)
      toast.success(`Código trocado de ${r.codigo_antigo} para ${r.codigo}.`)
      onOpenChange(false)
    } catch (err) {
      setErroGeral(`Não foi possível trocar o código. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      disableDismiss={trocar.isPending}
      sujo={c !== codigoAtual}
    >
      <form onSubmit={onSubmit} noValidate>
        <DialogHeader>
          <DialogTitle>Trocar o código</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erroGeral} />
          <Campo
            rotulo="Código novo"
            obrigatorio
            erro={tentou ? erroCodigo : undefined}
            dica={`Hoje: ${codigoAtual}.`}
          >
            <Input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              autoComplete="off"
              className="tabular"
              data-foco-inicial=""
            />
          </Campo>
          <p className="text-sm text-text-muted">
            Não cria outra composição: as versões, a planilha orçamentária e o cronograma continuam
            ligados a esta. O histórico de produtividade entre obras compara pelo código, então o
            código novo passa a ser comparado com as obras que usam o mesmo.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={trocar.isPending}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={trocar.isPending}>
            {trocar.isPending ? 'Trocando…' : 'Trocar o código'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
