import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
  DialogErrorBanner
} from '@/components/ui/dialog'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { useCreateTaxa, useUpdateTaxa } from '../hooks/taxas'
import type { TaxaRegime } from '@/types/orcamento'
import { parseBR } from '@/lib/money'
import { numeroParaCampo } from '@/lib/mascara/numero'
import {
  componentesDaTaxa,
  descreverAliquotas,
  somarComponentes,
  type BaseTaxa,
  type ComponenteTaxa
} from '@/lib/orcamento/taxas'
import { detalheDoErro } from '@/features/orcamento/lib/erro'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  obraId: string
  /** Taxa a editar; sem ela o diálogo cria uma nova. */
  taxa?: TaxaRegime | null
}

/** Uma linha do formulário: o percentual fica como texto do campo (em %, "5,08"). */
interface Linha {
  chave: number
  nome: string
  perc: string
  base: BaseTaxa
}

const MAX_COMPONENTES = 30

/** Chave de cada linha na lista (só precisa ser única enquanto o diálogo vive). */
let proximaChave = 0
const nova = (l: Omit<Linha, 'chave'>): Linha => ({ ...l, chave: proximaChave++ })

/** Ponto de partida de uma taxa nova: impostos usuais de obra pública, todos sobre a venda. */
const PADRAO: Array<Omit<Linha, 'chave'>> = [
  { nome: 'ISS', perc: '5', base: 'venda' },
  { nome: 'PIS', perc: '0,65', base: 'venda' },
  { nome: 'COFINS', perc: '3', base: 'venda' },
  { nome: 'CSLL', perc: '1,08', base: 'venda' },
  { nome: 'IRPJ', perc: '1,2', base: 'venda' },
  { nome: 'CPRB', perc: '4,5', base: 'venda' }
]

/** Texto do campo (em %) para a fração gravada, com 4 casas (2 do percentual). */
function fracaoDoCampo(s: string): number {
  if (!s || s.trim() === '') return 0
  const n = parseBR(s).toNumber()
  return Number.isFinite(n) ? Math.round(n * 100) / 10000 : 0
}

const paraComponentes = (linhas: readonly Linha[]): ComponenteTaxa[] =>
  linhas.map((l) => ({ nome: l.nome.trim(), perc: fracaoDoCampo(l.perc), base: l.base }))

interface ErroLinha {
  campo: 'nome' | 'perc'
  msg: string
}

/** O erro de cada linha (nome vazio, longo ou repetido na mesma base; percentual acima de 100%). */
function errosDasLinhas(linhas: readonly Linha[]): Array<ErroLinha | null> {
  const vistos = new Map<string, number>()
  return linhas.map((l, i) => {
    const nome = l.nome.trim()
    if (!nome) return { campo: 'nome', msg: 'Informe o nome do componente.' }
    if (nome.length > 60) return { campo: 'nome', msg: 'Use até 60 caracteres.' }
    const chave = `${nome.toLocaleLowerCase('pt-BR')}|${l.base}`
    const antes = vistos.get(chave)
    if (antes !== undefined)
      return {
        campo: 'nome',
        msg: `Repete o componente ${antes + 1} sobre ${l.base === 'venda' ? 'a venda' : 'o custo'}.`
      }
    vistos.set(chave, i)
    if (fracaoDoCampo(l.perc) > 1) return { campo: 'perc', msg: 'No máximo 100%.' }
    return null
  })
}

export function NewTaxaRegimeDialog({ open, onOpenChange, obraId, taxa }: Props): ReactNode {
  const create = useCreateTaxa()
  const update = useUpdateTaxa()
  const editando = !!taxa
  const salvando = create.isPending || update.isPending

  const nomeInicial = taxa?.nome ?? 'Padrão'
  const linhasIniciais = (): Linha[] =>
    taxa
      ? componentesDaTaxa(taxa).map((c) =>
          nova({ nome: c.nome, perc: numeroParaCampo(c.perc * 100, 2), base: c.base })
        )
      : PADRAO.map(nova)
  const [nome, setNome] = useState(nomeInicial)
  const [linhas, setLinhas] = useState<Linha[]>(linhasIniciais)
  const [inicial, setInicial] = useState(() => JSON.stringify(paraComponentes(linhas)))
  const [error, setError] = useState<string | null>(null)
  const [tentou, setTentou] = useState(false)
  const listaRef = useRef<HTMLDivElement>(null)

  const reset = (): void => {
    const l = linhasIniciais()
    setNome(nomeInicial)
    setLinhas(l)
    setInicial(JSON.stringify(paraComponentes(l)))
    setError(null)
    setTentou(false)
  }

  const aoMudar = (o: boolean): void => {
    if (!o) reset()
    onOpenChange(o)
  }

  const componentes = useMemo(() => paraComponentes(linhas), [linhas])
  const totais = somarComponentes(componentes)
  const erros = useMemo(() => errosDasLinhas(linhas), [linhas])
  const erroNome = nome.trim().length < 2 ? 'Informe o nome do conjunto de taxas.' : undefined
  const sujo = nome !== nomeInicial || JSON.stringify(componentes) !== inicial

  const mudarLinha = (chave: number, mudanca: Partial<Omit<Linha, 'chave'>>): void =>
    setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, ...mudanca } : l)))

  const incluir = (): void => {
    setLinhas((ls) => [...ls, nova({ nome: '', perc: '', base: 'venda' })])
    requestAnimationFrame(() => {
      const nomes = listaRef.current?.querySelectorAll<HTMLInputElement>('[data-nome-componente]')
      nomes?.[nomes.length - 1]?.focus()
    })
  }

  const remover = (chave: number): void => setLinhas((ls) => ls.filter((l) => l.chave !== chave))

  const onSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    setError(null)
    if (erroNome || erros.some(Boolean)) {
      setTentou(true)
      const form = e.currentTarget
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    try {
      if (taxa) await update.mutateAsync({ id: taxa.id, nome, componentes })
      else await create.mutateAsync({ obra_id: obraId, nome, componentes })
      toast.success(
        `Taxa "${nome.trim()}" ${editando ? 'atualizada' : 'criada'} (${descreverAliquotas(totais)}).`
      )
      reset()
      onOpenChange(false)
    } catch (err) {
      setError(
        `Não foi possível ${editando ? 'salvar' : 'criar'} a taxa. ${detalheDoErro(err) ?? 'Tente de novo.'}`
      )
    }
  }

  const noLimite = linhas.length >= MAX_COMPONENTES

  return (
    <Dialog
      open={open}
      onOpenChange={aoMudar}
      size="lg"
      disableDismiss={salvando}
      sujo={sujo}
      rotuloSujo="a taxa"
    >
      <form onSubmit={onSubmit} noValidate>
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar taxa' : 'Nova taxa'}</DialogTitle>
          <DialogDescription>
            Cada componente incide sobre a venda (impostos como ISS, PIS e COFINS) ou sobre o custo
            (administração central, por exemplo). Lucro = venda − custo − taxas.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={error} />

          <Campo rotulo="Nome" obrigatorio erro={tentou ? erroNome : undefined}>
            <Input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              autoComplete="off"
              data-foco-inicial=""
              placeholder="Ex.: Padrão, Lucro presumido 2027"
            />
          </Campo>

          <fieldset className="space-y-1.5">
            <legend className="mb-1.5 text-sm font-medium text-text">Componentes</legend>
            <div
              className="grid grid-cols-[minmax(0,1fr)_6.5rem_8rem_2rem] gap-x-2 px-0.5 text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim"
              aria-hidden
            >
              <span>Componente</span>
              <span className="text-right">%</span>
              <span>Incide sobre</span>
              <span />
            </div>
            <div ref={listaRef} className="space-y-1.5">
              {linhas.map((l, i) => {
                const erro = tentou ? erros[i] : null
                const idErro = `taxa-componente-erro-${l.chave}`
                const rotulo = l.nome.trim() || `componente ${i + 1}`
                return (
                  <div key={l.chave}>
                    <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_8rem_2rem] items-center gap-x-2">
                      <Input
                        value={l.nome}
                        onChange={(e) => mudarLinha(l.chave, { nome: e.target.value })}
                        autoComplete="off"
                        placeholder="Ex.: ISS"
                        maxLength={60}
                        data-nome-componente=""
                        aria-label={`Nome do componente ${i + 1}`}
                        aria-invalid={erro?.campo === 'nome' ? true : undefined}
                        aria-describedby={erro?.campo === 'nome' ? idErro : undefined}
                      />
                      <Input
                        mascara="decimal"
                        casas={2}
                        casasMin={2}
                        value={l.perc}
                        onChange={(e) => mudarLinha(l.chave, { perc: e.target.value })}
                        autoComplete="off"
                        placeholder="0,00"
                        className="tabular text-right"
                        aria-label={`Percentual de ${rotulo}`}
                        aria-invalid={erro?.campo === 'perc' ? true : undefined}
                        aria-describedby={erro?.campo === 'perc' ? idErro : undefined}
                      />
                      <Select
                        value={l.base}
                        onChange={(e) => mudarLinha(l.chave, { base: e.target.value as BaseTaxa })}
                        aria-label={`Base de ${rotulo}`}
                      >
                        <option value="venda">Venda</option>
                        <option value="custo">Custo</option>
                      </Select>
                      <IconButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => remover(l.chave)}
                        aria-label={`Remover ${rotulo}`}
                        title="Remover"
                      >
                        <Trash2 size={12} aria-hidden />
                      </IconButton>
                    </div>
                    {erro ? (
                      <p id={idErro} className="mt-0.5 text-xs text-danger">
                        {erro.msg}
                      </p>
                    ) : null}
                  </div>
                )
              })}
              {linhas.length === 0 ? (
                <p className="text-sm text-text-muted">
                  Sem componentes, a taxa não desconta nada do lucro.
                </p>
              ) : null}
            </div>
            <div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={incluir}
                disabled={noLimite}
                title={noLimite ? `No máximo ${MAX_COMPONENTES} componentes.` : undefined}
              >
                <Plus size={12} aria-hidden /> Componente
              </Button>
              {noLimite ? (
                <span className="ml-2 text-xs text-text-muted">
                  No máximo {MAX_COMPONENTES} componentes.
                </span>
              ) : null}
            </div>
          </fieldset>

          <div
            className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-2"
            aria-live="polite"
          >
            <span className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
              Total descontado
            </span>
            <span className="tabular text-sm text-text">
              Sobre a venda <strong className="font-semibold">{pct(totais.venda)}</strong>
              <span className="mx-1.5 text-text-dim" aria-hidden>
                ·
              </span>
              Sobre o custo <strong className="font-semibold">{pct(totais.custo)}</strong>
            </span>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => aoMudar(false)}
            disabled={salvando}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={salvando}>
            {salvando ? 'Salvando…' : editando ? 'Salvar alterações' : 'Criar taxa'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

const pct = (f: number): string =>
  `${(f * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
