import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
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
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { contar } from '@/lib/rotulos'
import { normalizar } from '@/lib/texto/busca'
import { RECURSO_GRUPO_LABEL, type RecursoClasse } from '@/types/orcamento'
import { detalheDoErro } from '../lib/erro'
import { useSalvarClasses } from '../hooks/recursos'

interface Linha {
  chave: string
  id?: string
  nome: string
  ativo: boolean
  grupoPadrao: RecursoClasse['grupo_padrao']
}

const MOTIVO_PADRAO =
  'É a classe dos recursos sem classe do grupo: não sai nem desativa (só muda de nome).'

/**
 * A lista de classes gerenciais da empresa: nome, ordem (a do mês a mês), desativar, tirar e criar. Tirar uma classe
 * com recurso a deixa desativada; a classe padrão de um grupo só muda de nome.
 */
interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  empresaId: string
  classes: RecursoClasse[]
}

export function ClassesGerenciaisDialog(props: Props): ReactNode {
  // montado só aberto: cada abertura começa da lista atual, sem efeito para reiniciar o estado
  return props.open ? <ListaDeClasses {...props} /> : null
}

function ListaDeClasses({ open, onOpenChange, empresaId, classes }: Props): ReactNode {
  const salvar = useSalvarClasses()
  const [linhas, setLinhas] = useState<Linha[]>(() =>
    classes.map((c) => ({
      chave: c.id,
      id: c.id,
      nome: c.nome,
      ativo: c.ativo,
      grupoPadrao: c.grupo_padrao
    }))
  )
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const focar = useRef<string | null>(null)
  const lista = useRef<HTMLOListElement>(null)
  const novas = useRef(0)

  // depois de criar uma linha, o foco vai para o nome dela
  useEffect(() => {
    if (!focar.current) return
    lista.current
      ?.querySelector<HTMLInputElement>(`[data-chave="${focar.current}"] input[type="text"]`)
      ?.focus()
    focar.current = null
  })

  const original = new Map(classes.map((c) => [c.id, c]))
  const sujo =
    linhas.length !== classes.length ||
    linhas.some((l, i) => {
      const o = l.id ? original.get(l.id) : undefined
      return !o || o.nome !== l.nome || o.ativo !== l.ativo || classes[i]?.id !== l.id
    })

  // erros por linha: nome vazio, longo demais ou repetido (sem acento e maiúscula)
  const vistos = new Map<string, number>()
  const erros = linhas.map((l, i) => {
    const nome = l.nome.trim()
    if (!nome) return 'Informe o nome da classe.'
    if (nome.length > 80) return 'Até 80 letras.'
    const k = normalizar(nome)
    const antes = vistos.get(k)
    if (antes !== undefined) return `Repetido: igual à linha ${antes + 1}.`
    vistos.set(k, i)
    return null
  })
  const temErro = erros.some(Boolean)

  const mover = (i: number, passo: -1 | 1): void => {
    setLinhas((ls) => {
      const j = i + passo
      if (j < 0 || j >= ls.length) return ls
      const nova = [...ls]
      ;[nova[i], nova[j]] = [nova[j]!, nova[i]!]
      return nova
    })
  }
  const mudar = (chave: string, patch: Partial<Linha>): void =>
    setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, ...patch } : l)))
  const nova = (): void => {
    novas.current += 1
    const chave = `nova-${novas.current}`
    setLinhas((ls) => [...ls, { chave, nome: '', ativo: true, grupoPadrao: null }])
    focar.current = chave
  }

  const enviar = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    setErro(null)
    if (temErro) {
      setTentou(true)
      // a linha já existe: o foco vai direto, depois que o erro aparecer
      const chave = linhas[erros.findIndex(Boolean)]?.chave
      requestAnimationFrame(() =>
        lista.current
          ?.querySelector<HTMLInputElement>(`[data-chave="${chave}"] input[type="text"]`)
          ?.focus()
      )
      return
    }
    try {
      const r = await salvar.mutateAsync({
        empresaId,
        classes: linhas.map((l) => ({ id: l.id, nome: l.nome.trim(), ativo: l.ativo }))
      })
      toast.success(
        r.desativadas > 0
          ? `Lista salva. ${contar(r.desativadas, 'classe com recurso ficou desativada', 'classes com recurso ficaram desativadas')} em vez de sair.`
          : 'Lista de classes salva.'
      )
      onOpenChange(false)
    } catch (err) {
      setErro(`Não foi possível salvar a lista. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      sujo={sujo}
      rotuloSujo="a lista de classes"
      disableDismiss={salvar.isPending}
      className="flex max-h-[90vh] flex-col"
    >
      <form onSubmit={enviar} noValidate className="flex min-h-0 flex-1 flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>Classes gerenciais</DialogTitle>
          <DialogDescription>
            As linhas do custo direto no mês a mês da Lucratividade, nesta ordem. A lista vale para
            todas as obras da empresa.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 flex-1 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          <ol ref={lista} className="divide-y divide-border rounded border border-border">
            {linhas.map((l, i) => {
              const msg = tentou ? erros[i] : null
              const idErro = `classe-erro-${l.chave}`
              return (
                <li key={l.chave} data-chave={l.chave} className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 shrink-0 text-right text-xs text-text-dim tabular-nums">
                      {i + 1}
                    </span>
                    <Input
                      type="text"
                      value={l.nome}
                      onChange={(e) => mudar(l.chave, { nome: e.target.value })}
                      aria-label={`Nome da classe ${i + 1}`}
                      aria-invalid={msg ? true : undefined}
                      aria-describedby={msg ? idErro : undefined}
                      autoComplete="off"
                      className={l.ativo ? undefined : 'text-text-muted'}
                    />
                    <label
                      className="flex shrink-0 items-center gap-1.5 text-sm text-text-muted"
                      title={l.grupoPadrao ? MOTIVO_PADRAO : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={l.ativo}
                        disabled={!!l.grupoPadrao}
                        onChange={(e) => mudar(l.chave, { ativo: e.target.checked })}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      Ativa
                    </label>
                    <IconButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Subir ${l.nome || `a classe ${i + 1}`}`}
                      title={i === 0 ? 'Já é a primeira' : 'Subir'}
                      disabled={i === 0}
                      onClick={() => mover(i, -1)}
                    >
                      <ArrowUp size={12} aria-hidden />
                    </IconButton>
                    <IconButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Descer ${l.nome || `a classe ${i + 1}`}`}
                      title={i === linhas.length - 1 ? 'Já é a última' : 'Descer'}
                      disabled={i === linhas.length - 1}
                      onClick={() => mover(i, 1)}
                    >
                      <ArrowDown size={12} aria-hidden />
                    </IconButton>
                    <IconButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Tirar ${l.nome || `a classe ${i + 1}`}`}
                      title={l.grupoPadrao ? MOTIVO_PADRAO : 'Tirar da lista'}
                      disabled={!!l.grupoPadrao}
                      onClick={() => setLinhas((ls) => ls.filter((x) => x.chave !== l.chave))}
                    >
                      <Trash2 size={12} aria-hidden />
                    </IconButton>
                  </div>
                  {l.grupoPadrao ? (
                    <p className="mt-1 pl-8 text-xs text-text-muted">
                      Recursos de {RECURSO_GRUPO_LABEL[l.grupoPadrao].toLowerCase()} sem classe
                      entram aqui.
                    </p>
                  ) : null}
                  {msg ? (
                    <p
                      id={idErro}
                      role="alert"
                      className="mt-1 pl-8 text-xs font-medium text-danger"
                    >
                      {msg}
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ol>
          <p className="mt-2 text-xs text-text-muted">
            Tirar uma classe que algum recurso usa a deixa desativada, no fim da lista: ela some das
            escolhas, mas os recursos continuam nela até você trocar.
          </p>
        </DialogBody>
        <DialogFooter className="shrink-0 justify-between">
          <Button type="button" variant="secondary" onClick={nova} disabled={salvar.isPending}>
            <Plus size={12} aria-hidden /> Nova classe
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={salvar.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={salvar.isPending || !sujo}
              title={!sujo ? 'Nada mudou na lista.' : undefined}
            >
              {salvar.isPending ? 'Salvando…' : 'Salvar lista'}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
