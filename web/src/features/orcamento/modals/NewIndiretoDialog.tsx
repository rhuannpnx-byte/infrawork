import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogBody,
  DialogFooter,
  DialogErrorBanner
} from '@/components/ui/dialog'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Segmentado } from '@/components/ui/segmentado'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { fmtBRL, parseBR } from '@/lib/money'
import { MAX_MESES } from '@/lib/indireto/meses'
import { contar, ROTULO_INDIRETO_MODO } from '@/lib/rotulos'
import { useDefinirModoIndireto, usePlanoDosMeses, useUpsertIndireto } from '../hooks/indireto'
import {
  INDIRETO_TIPO_LABEL,
  type Indireto,
  type IndiretoModo,
  type IndiretoTipo
} from '@/types/orcamento'
import { detalheDoErro } from '@/features/orcamento/lib/erro'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  obraId: string
  /** Item a editar; sem ele o diálogo cria um novo. */
  item?: Indireto | null
}

const TIPOS: IndiretoTipo[] = ['mobilizacao', 'desmob', 'admin_local', 'outros']
const MODOS: IndiretoModo[] = ['valor', 'analitico']

/** Só algarismos, ponto e vírgula: o que o `parseBR` entende como número. */
const NUMERO = /^\d[\d.,]*$/

type CampoComErro = 'codigo' | 'descricao' | 'valor' | 'distribuicao' | 'meses'

/** Número no formato do campo (vírgula decimal, sem milhar). */
const paraCampo = (n: number, casas: number): string =>
  String(Math.round(Number(n) * 10 ** casas) / 10 ** casas).replace('.', ',')

export function NewIndiretoDialog({ open, onOpenChange, obraId, item }: Props): ReactNode {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const upsert = useUpsertIndireto()
  const definirModo = useDefinirModoIndireto()
  const editando = !!item
  const inicial = {
    codigo: item?.codigo ?? '',
    descricao: item?.descricao ?? '',
    tipo: item?.tipo ?? ('admin_local' as IndiretoTipo),
    valor: item ? paraCampo(item.valor_total, 2) : '',
    distribuicao: item ? paraCampo(Number(item.distribuicao_perc) * 100, 4) : '100',
    modo: item?.modo ?? ('valor' as IndiretoModo)
  }
  const [codigo, setCodigo] = useState(inicial.codigo)
  const [descricao, setDescricao] = useState(inicial.descricao)
  const [tipo, setTipo] = useState<IndiretoTipo>(inicial.tipo)
  const [valor, setValor] = useState(inicial.valor)
  const [distribuicao, setDistribuicao] = useState(inicial.distribuicao)
  const [modo, setModo] = useState<IndiretoModo>(inicial.modo)
  const [meses, setMeses] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [tentou, setTentou] = useState(false)
  const { data: plano } = usePlanoDosMeses(open ? obraId : null)
  const salvando = upsert.isPending || definirModo.isPending

  const reset = (): void => {
    setCodigo(inicial.codigo)
    setDescricao(inicial.descricao)
    setTipo(inicial.tipo)
    setValor(inicial.valor)
    setDistribuicao(inicial.distribuicao)
    setModo(inicial.modo)
    setMeses('')
    setError(null)
    setTentou(false)
  }

  const aoMudar = (o: boolean): void => {
    if (!o) reset()
    onOpenChange(o)
  }

  const analitico = modo === 'analitico'
  const mudouModo = editando && modo !== item!.modo
  // o número de meses só se escolhe quando o item passa a ser (ou nasce) analítico; depois, muda na grade
  const pedeMeses = analitico && (!editando || mudouModo)
  const mesesPlano = plano?.meses ?? null

  // parseBR: remove separador de milhar (.) ANTES de trocar a vírgula.
  const v = parseBR(valor).toNumber()
  const d = parseBR(distribuicao).toNumber()
  const m = meses.trim() ? Number(meses.replace(/\D/g, '')) : null

  const erros: Partial<Record<CampoComErro, string>> = {}
  if (!codigo.trim()) erros.codigo = 'Informe o código.'
  if (descricao.trim().length < 2) erros.descricao = 'Informe a descrição do custo.'
  if (!analitico) {
    if (!valor.trim()) erros.valor = 'Informe o valor total.'
    else if (!NUMERO.test(valor.trim()) || isNaN(v) || v < 0)
      erros.valor = 'Digite o valor como um número, por exemplo 125.000,00.'
  }
  if (pedeMeses && m !== null && (!Number.isInteger(m) || m < 1 || m > MAX_MESES))
    erros.meses = `O número de meses deve ficar entre 1 e ${MAX_MESES}.`
  if ((distribuicao.trim() && !NUMERO.test(distribuicao.trim())) || isNaN(d) || d < 0 || d > 100)
    erros.distribuicao = 'A distribuição deve ficar entre 0 e 100%.'
  const erro = (c: CampoComErro): string | undefined => (tentou ? erros[c] : undefined)

  const abrirGrade = (id: string): void =>
    void navigate({ to: '/orcamento/obra/indireto/$id', params: { id } })

  /** Muda o modo do item existente; `false` quando quem usa a tela desistiu ou o banco recusou. */
  const trocarModo = async (): Promise<boolean> => {
    const base = { id: item!.id, obra_id: obraId, modo, meses: analitico ? m : null }
    let r = await definirModo.mutateAsync(base)
    if (!r.ok && r.motivo === 'apagar_composicao') {
      const ok = await confirm({
        title: 'Apagar a composição mês a mês?',
        description: `Voltar a valor fechado apaga ${(r.insumos ?? 0) === 1 ? 'o insumo' : `os ${contar(r.insumos ?? 0, 'insumo', 'insumos')}`} da composição e as quantidades de todos os meses. O total de agora (${fmtBRL(r.valor_total)}) fica como o valor fechado, que você pode ajustar no campo "Valor total".`,
        confirmLabel: 'Apagar e voltar a valor fechado',
        variant: 'danger'
      })
      if (!ok) return false
      r = await definirModo.mutateAsync({ ...base, apagar_composicao: true })
    }
    return r.ok
  }

  const onSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    setError(null)
    if (Object.keys(erros).length > 0) {
      setTentou(true)
      const form = e.currentTarget
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    const campos = {
      parent_id: item?.parent_id ?? null,
      ordem: item?.ordem ?? 0,
      obra_id: obraId,
      codigo: codigo.trim(),
      descricao: descricao.trim(),
      tipo,
      distribuicao_perc: d / 100,
      // no analítico o total é a soma da grade: não vai no envio
      ...(analitico ? {} : { valor_total: v })
    }
    if (mudouModo) {
      try {
        if (!(await trocarModo())) return
      } catch (err) {
        setError(`Não foi possível mudar o modo. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
        return
      }
    }
    try {
      const r = await upsert.mutateAsync(
        editando
          ? { id: item!.id, ...campos }
          : { ...campos, ...(analitico ? { modo: 'analitico' as const, meses: m } : {}) }
      )
      reset()
      onOpenChange(false)
      if (analitico && (!editando || mudouModo)) {
        toast.success(
          editando
            ? 'O custo indireto passou a ser uma composição mês a mês. Preencha a grade.'
            : 'Custo indireto criado. Preencha a composição mês a mês.'
        )
        abrirGrade(r.id)
      } else toast.success(editando ? 'Custo indireto atualizado.' : 'Custo indireto criado.')
    } catch (err) {
      setError(
        `Não foi possível ${editando ? 'salvar' : 'criar'} o custo indireto. ${detalheDoErro(err) ?? 'Tente de novo.'}`
      )
    }
  }

  const dicaModo = !editando
    ? analitico
      ? 'O total é a soma da grade: a quantidade de cada insumo em cada mês × o preço do cadastro de recursos. A grade abre depois de criar.'
      : 'O valor é informado aqui.'
    : mudouModo
      ? analitico
        ? 'O valor deixa de ser informado e passa a ser a soma da grade, que começa vazia: o total fica zero até a grade ser preenchida.'
        : 'A composição mês a mês é apagada e o total dela fica como o valor fechado.'
      : undefined

  return (
    <Dialog open={open} onOpenChange={aoMudar} size="md" disableDismiss={salvando}>
      <form onSubmit={onSubmit} noValidate>
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar custo indireto' : 'Novo custo indireto'}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={error} />
          <div className="grid grid-cols-2 gap-3">
            <Campo rotulo="Código" obrigatorio erro={erro('codigo')}>
              <Input
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                placeholder="Ex.: IND.01"
                autoComplete="off"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Tipo" obrigatorio>
              <Select value={tipo} onChange={(e) => setTipo(e.target.value as IndiretoTipo)}>
                {TIPOS.map((t) => (
                  <option key={t} value={t}>
                    {INDIRETO_TIPO_LABEL[t]}
                  </option>
                ))}
              </Select>
            </Campo>
          </div>
          <Campo rotulo="Descrição" obrigatorio erro={erro('descricao')}>
            <Input
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              autoComplete="off"
              placeholder="Ex.: Mobilização inicial da equipe"
            />
          </Campo>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-text">Como o custo é informado</span>
            <Segmentado
              rotulo="Como o custo é informado"
              className="self-start"
              valor={modo}
              aoMudar={setModo}
              opcoes={MODOS.map((x) => ({ valor: x, rotulo: ROTULO_INDIRETO_MODO[x] }))}
            />
            {dicaModo ? (
              <p
                className={mudouModo ? 'text-xs font-medium text-warn' : 'text-xs text-text-muted'}
              >
                {dicaModo}
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {!analitico ? (
              <Campo rotulo="Valor total (R$)" obrigatorio erro={erro('valor')}>
                <Input
                  mascara="decimal"
                  casas={2}
                  casasMin={2}
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  autoComplete="off"
                  placeholder="Ex.: 125.000,00"
                  className="tabular text-right"
                />
              </Campo>
            ) : pedeMeses ? (
              <Campo
                rotulo="Meses da grade"
                erro={erro('meses')}
                dica={
                  mesesPlano
                    ? `Em branco, os ${mesesPlano} meses do plano.`
                    : 'Em branco, 12 meses (a obra ainda não tem plano com datas).'
                }
              >
                <Input
                  mascara="inteiro"
                  value={meses}
                  onChange={(e) => setMeses(e.target.value)}
                  autoComplete="off"
                  placeholder={String(mesesPlano ?? 12)}
                  className="tabular text-right"
                />
              </Campo>
            ) : (
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-text">Total (soma da grade)</span>
                <span className="tabular text-sm text-text">{fmtBRL(item!.valor_total)}</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto self-start px-0"
                  onClick={() => {
                    aoMudar(false)
                    abrirGrade(item!.id)
                  }}
                >
                  Abrir a composição ({contar(item!.meses ?? 0, 'mês', 'meses')})
                </Button>
              </div>
            )}
            <Campo
              rotulo="Distribuição (%)"
              dica="Quanto do valor entra no cálculo do lucro. 100 é o valor todo."
              erro={erro('distribuicao')}
            >
              <Input
                mascara="decimal"
                casas={2}
                value={distribuicao}
                onChange={(e) => setDistribuicao(e.target.value)}
                autoComplete="off"
                className="tabular text-right"
              />
            </Campo>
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
            {salvando
              ? 'Salvando…'
              : editando
                ? 'Salvar alterações'
                : analitico
                  ? 'Criar e abrir a grade'
                  : 'Criar custo indireto'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
