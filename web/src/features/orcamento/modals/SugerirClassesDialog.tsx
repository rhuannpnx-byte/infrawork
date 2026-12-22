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
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { contar } from '@/lib/rotulos'
import type { Recurso, RecursoClasse } from '@/types/orcamento'
import { detalheDoErro } from '../lib/erro'
import { pedeSugestao, sugerirClasse } from '../lib/classe-gerencial'
import { useDefinirClasse } from '../hooks/recursos'

/**
 * Classe sugerida pela descrição para os materiais e administrativos sem classe (areia e brita → Agregados, CAP e
 * emulsão → Betuminoso…). Mostra a prévia, cada linha pode trocar de classe ou ficar de fora, e só grava ao confirmar.
 */
interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  obraId: string
  recursos: Recurso[]
  classes: RecursoClasse[]
}

interface Previa {
  comSugestao: Array<{ recurso: Recurso; sugestao: RecursoClasse }>
  semSugestao: number
}

function montarPrevia(recursos: Recurso[], classes: RecursoClasse[]): Previa {
  const candidatos = recursos.filter(pedeSugestao)
  const comSugestao: Previa['comSugestao'] = []
  for (const r of candidatos) {
    const s = sugerirClasse(r.nome, classes)
    if (s) comSugestao.push({ recurso: r, sugestao: s })
  }
  return { comSugestao, semSugestao: candidatos.length - comSugestao.length }
}

export function SugerirClassesDialog(props: Props): ReactNode {
  // montado só aberto: a prévia é tirada ao abrir e não muda enquanto a pessoa ajusta as linhas
  return props.open ? <PreviaDeClasses {...props} /> : null
}

function PreviaDeClasses({ open, onOpenChange, obraId, recursos, classes }: Props): ReactNode {
  const definir = useDefinirClasse()
  const [{ comSugestao, semSugestao }] = useState(() => montarPrevia(recursos, classes))
  const [escolha, setEscolha] = useState<Record<string, string>>(() =>
    Object.fromEntries(comSugestao.map((x) => [x.recurso.id, x.sugestao.id]))
  )
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)

  const aplicar = Object.entries(escolha).filter(([, c]) => !!c)
  const ativas = classes.filter((c) => c.ativo)

  const enviar = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    if (aplicar.length === 0) return
    setErro(null)
    setGravando(true)
    try {
      const porClasse = new Map<string, string[]>()
      for (const [recursoId, classeId] of aplicar)
        porClasse.set(classeId, [...(porClasse.get(classeId) ?? []), recursoId])
      let n = 0
      for (const [classeId, recursoIds] of porClasse)
        n += await definir.mutateAsync({ obraId, recursoIds, classeId })
      toast.success(`Classe definida em ${contar(n, 'recurso', 'recursos')}.`)
      onOpenChange(false)
    } catch (err) {
      setErro(`Não foi possível gravar as classes. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
    } finally {
      setGravando(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      disableDismiss={gravando}
      className="flex max-h-[90vh] flex-col"
    >
      <form onSubmit={enviar} noValidate className="flex min-h-0 flex-1 flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>Sugerir classes pela descrição</DialogTitle>
          <DialogDescription>
            Para os materiais e administrativos sem classe. Confira cada linha: troque a classe ou
            escolha “Não aplicar”. Nada é gravado antes de confirmar.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          {comSugestao.length === 0 ? (
            <p className="text-sm text-text-muted">
              Nenhuma sugestão: não há material ou administrativo sem classe com descrição
              conhecida. Para definir à mão, marque os recursos na lista e use “Definir classe”.
            </p>
          ) : (
            <div className="overflow-hidden rounded border border-border">
              <table className="w-full text-sm">
                <thead className="bg-bg-elevated border-b border-border-strong">
                  <tr>
                    <th
                      scope="col"
                      className="px-3 py-2 text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim"
                    >
                      Recurso
                    </th>
                    <th
                      scope="col"
                      className="w-[45%] px-3 py-2 text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim"
                    >
                      Classe
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comSugestao.map(({ recurso }) => (
                    <tr key={recurso.id} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-1.5">
                        <span className="text-text">{recurso.nome}</span>
                        {recurso.codigo ? (
                          <span className="ml-2 text-xs text-text-dim">{recurso.codigo}</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-1.5">
                        <Select
                          aria-label={`Classe de ${recurso.nome}`}
                          value={escolha[recurso.id] ?? ''}
                          onChange={(e) =>
                            setEscolha((x) => ({ ...x, [recurso.id]: e.target.value }))
                          }
                        >
                          <option value="">Não aplicar</option>
                          {ativas.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nome}
                            </option>
                          ))}
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {semSugestao > 0 ? (
            <p className="text-sm text-text-muted">
              {contar(semSugestao, 'recurso sem classe ficou', 'recursos sem classe ficaram')} sem
              sugestão: marque-os na lista e use “Definir classe”.
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter className="shrink-0">
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={gravando}
          >
            {comSugestao.length === 0 ? 'Fechar' : 'Cancelar'}
          </Button>
          {comSugestao.length > 0 ? (
            <Button
              type="submit"
              disabled={gravando || aplicar.length === 0}
              title={aplicar.length === 0 ? 'Todas as linhas estão em “Não aplicar”.' : undefined}
            >
              {gravando
                ? 'Gravando…'
                : `Aplicar em ${contar(aplicar.length, 'recurso', 'recursos')}`}
            </Button>
          ) : null}
        </DialogFooter>
      </form>
    </Dialog>
  )
}
