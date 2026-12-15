import { useState, type FormEvent, type ReactNode } from 'react'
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
import { Button } from '@/components/ui/button'
import { Segmentado } from '@/components/ui/segmentado'
import { fmtBRL, fmtBRL4, parseBR } from '@/lib/money'
import { numeroParaCampo } from '@/lib/mascara/numero'
import type { RecursoGrupo } from '@/types/orcamento'
import {
  calcularSalario,
  errosDaMemoria,
  precoPeloSalario,
  unidadeDoSalario,
  type MemoriaSalario
} from '../lib/salario'
import { hojeLocalISO } from '@/lib/format/local-date'
import { useAddRecursoPreco } from '../hooks/recursos'
import { detalheDoErro } from '@/features/orcamento/lib/erro'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  recursoId: string
  recursoNome: string
  /** Grupo e unidade do recurso: a mão de obra por hora ou por mês pode ter o preço calculado pelo salário. */
  grupo?: RecursoGrupo
  unidade?: string
  /** Conta do último preço calculado pelo salário, para abrir já preenchida. */
  memoriaInicial?: MemoriaSalario | null
}

type Modo = 'salario' | 'digitar'
type CampoSalario = 'salario' | 'horas_normais' | 'he50' | 'he100' | 'encargos_perc'

/** Só algarismos, ponto e vírgula: o que o `parseBR` entende como número. */
const NUMERO = /^\d[\d.,]*$/

type CampoComErro = 'custo' | 'vigencia' | CampoSalario

const numCampo = (t: string): number | undefined => (t.trim() ? parseBR(t).toNumber() : undefined)

export function NewRecursoPrecoDialog({
  open,
  onOpenChange,
  recursoId,
  recursoNome,
  grupo,
  unidade,
  memoriaInicial
}: Props): ReactNode {
  const add = useAddRecursoPreco()
  const today = hojeLocalISO()
  // mão de obra por hora ou por mês: o preço pode sair do salário e das horas extras (lib/salario.ts)
  const tipoSalario = grupo === 'MO' ? unidadeDoSalario(unidade) : null
  // montado só aberto (o histórico de preços cuida disso): a conta nasce do último preço calculado pelo salário
  const m0 = memoriaInicial
  const [modo, setModo] = useState<Modo>(tipoSalario ? 'salario' : 'digitar')
  const [salario, setSalario] = useState(m0 ? numeroParaCampo(m0.salario, 2) : '')
  const [horasNormais, setHorasNormais] = useState(
    m0 ? numeroParaCampo(m0.horas_normais, 2) : '220'
  )
  const [he50, setHe50] = useState(m0?.he50 ? numeroParaCampo(m0.he50, 2) : '')
  const [he100, setHe100] = useState(m0?.he100 ? numeroParaCampo(m0.he100, 2) : '')
  const [encargos, setEncargos] = useState(m0 ? numeroParaCampo(m0.encargos_perc, 2) : '')
  const [custo, setCusto] = useState('')
  const [vigenciaInicio, setVigenciaInicio] = useState(today)
  const [origem, setOrigem] = useState('')
  const [observacao, setObservacao] = useState('')
  const [marcarVigente, setMarcarVigente] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tentou, setTentou] = useState(false)

  const preencherSalario = (): void => {
    const m = memoriaInicial
    setModo(tipoSalario ? 'salario' : 'digitar')
    setSalario(m ? numeroParaCampo(m.salario, 2) : '')
    setHorasNormais(m ? numeroParaCampo(m.horas_normais, 2) : '220')
    setHe50(m && m.he50 ? numeroParaCampo(m.he50, 2) : '')
    setHe100(m && m.he100 ? numeroParaCampo(m.he100, 2) : '')
    setEncargos(m ? numeroParaCampo(m.encargos_perc, 2) : '')
  }

  const reset = (): void => {
    preencherSalario()
    setCusto('')
    setVigenciaInicio(today)
    setOrigem('')
    setObservacao('')
    setMarcarVigente(true)
    setError(null)
    setTentou(false)
  }

  const aoMudar = (o: boolean): void => {
    if (!o) reset()
    onOpenChange(o)
  }

  const pelaConta = modo === 'salario' && !!tipoSalario
  const memoriaParcial = {
    salario: numCampo(salario),
    horas_normais: numCampo(horasNormais),
    he50: numCampo(he50) ?? 0,
    he100: numCampo(he100) ?? 0,
    encargos_perc: numCampo(encargos)
  }
  const errosSalario = pelaConta ? errosDaMemoria(memoriaParcial) : {}
  const memoria: MemoriaSalario | null =
    pelaConta && Object.keys(errosSalario).length === 0
      ? {
          tipo: 'salario',
          salario: memoriaParcial.salario!,
          horas_normais: memoriaParcial.horas_normais!,
          he50: memoriaParcial.he50,
          he100: memoriaParcial.he100,
          encargos_perc: memoriaParcial.encargos_perc!
        }
      : null
  const conta = memoria ? calcularSalario(memoria) : null

  // parseBR: remove separador de milhar (.) ANTES de trocar a vírgula.
  const valor = pelaConta
    ? memoria
      ? (precoPeloSalario(memoria, unidade) ?? NaN)
      : NaN
    : parseBR(custo).toNumber()

  const erros: Partial<Record<CampoComErro, string>> = { ...errosSalario }
  if (!pelaConta) {
    if (!custo.trim()) erros.custo = 'Informe o custo unitário.'
    else if (!NUMERO.test(custo.trim()) || isNaN(valor) || valor < 0)
      erros.custo = 'Digite o custo como um número, por exemplo 1.250,50.'
  }
  if (!vigenciaInicio) erros.vigencia = 'Informe a data em que o preço começa a valer.'
  const erro = (c: CampoComErro): string | undefined => (tentou ? erros[c] : undefined)

  const onSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    setError(null)
    if (Object.keys(erros).length > 0) {
      setTentou(true)
      const form = e.currentTarget
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    try {
      await add.mutateAsync({
        recurso_id: recursoId,
        custo_unitario: valor,
        vigencia_inicio: vigenciaInicio,
        origem: origem.trim() || (pelaConta ? 'Calculado pelo salário' : undefined),
        observacao: observacao.trim() || undefined,
        memoria: pelaConta ? memoria : null,
        marcar_vigente: marcarVigente
      })
      toast.success('Preço registrado.')
      reset()
      onOpenChange(false)
    } catch (err) {
      setError(`Não foi possível registrar o preço. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
    }
  }

  return (
    <Dialog open={open} onOpenChange={aoMudar} size="md" disableDismiss={add.isPending}>
      <form onSubmit={onSubmit} noValidate>
        <DialogHeader>
          <DialogTitle>Novo preço</DialogTitle>
          <DialogDescription>{recursoNome}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={error} />
          {tipoSalario ? (
            <Segmentado
              rotulo="Como informar o preço"
              valor={modo}
              aoMudar={(m) => {
                setModo(m)
                setTentou(false)
              }}
              opcoes={[
                { valor: 'salario', rotulo: 'Calcular pelo salário' },
                { valor: 'digitar', rotulo: 'Digitar o valor' }
              ]}
            />
          ) : null}
          {pelaConta ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Campo rotulo="Salário mensal (R$)" obrigatorio erro={erro('salario')}>
                  <Input
                    mascara="decimal"
                    casas={2}
                    value={salario}
                    onChange={(e) => setSalario(e.target.value)}
                    autoComplete="off"
                    data-foco-inicial=""
                    placeholder="Ex.: 2.800,00"
                    className="tabular text-right"
                  />
                </Campo>
                <Campo rotulo="Horas normais por mês" obrigatorio erro={erro('horas_normais')}>
                  <Input
                    mascara="decimal"
                    casas={2}
                    value={horasNormais}
                    onChange={(e) => setHorasNormais(e.target.value)}
                    autoComplete="off"
                    className="tabular text-right"
                  />
                </Campo>
                <Campo rotulo="Horas extras a 50% por mês" erro={erro('he50')}>
                  <Input
                    mascara="decimal"
                    casas={2}
                    value={he50}
                    onChange={(e) => setHe50(e.target.value)}
                    autoComplete="off"
                    placeholder="0"
                    className="tabular text-right"
                  />
                </Campo>
                <Campo rotulo="Horas extras a 100% por mês" erro={erro('he100')}>
                  <Input
                    mascara="decimal"
                    casas={2}
                    value={he100}
                    onChange={(e) => setHe100(e.target.value)}
                    autoComplete="off"
                    placeholder="0"
                    className="tabular text-right"
                  />
                </Campo>
                <Campo
                  rotulo="Encargos (%)"
                  obrigatorio
                  erro={erro('encargos_perc')}
                  dica="Sobre o salário e as horas extras."
                >
                  <Input
                    mascara="decimal"
                    casas={2}
                    value={encargos}
                    onChange={(e) => setEncargos(e.target.value)}
                    autoComplete="off"
                    placeholder="Ex.: 85,00"
                    className="tabular text-right"
                  />
                </Campo>
                <Campo rotulo="Vale a partir de" obrigatorio erro={erro('vigencia')}>
                  <Input
                    type="date"
                    value={vigenciaInicio}
                    onChange={(e) => setVigenciaInicio(e.target.value)}
                  />
                </Campo>
              </div>
              <div
                role="status"
                className="rounded border border-border bg-bg-elevated px-3 py-2 text-sm text-text"
              >
                {conta ? (
                  <>
                    <span>
                      Custo mensal{' '}
                      <strong className="font-semibold tabular">{fmtBRL(conta.custoMensal)}</strong>
                    </span>
                    <span className="text-text-muted"> · </span>
                    <span>
                      Valor por hora{' '}
                      <strong className="font-semibold tabular">{fmtBRL4(conta.valorHora)}</strong>
                    </span>
                    <span className="block text-xs text-text-muted">
                      {tipoSalario === 'hora'
                        ? `Grava o valor por hora (${conta.horasPagas.toLocaleString('pt-BR')} horas pagas no mês).`
                        : 'O recurso é por mês: grava o custo mensal.'}
                    </span>
                  </>
                ) : (
                  <span className="text-text-muted">
                    Preencha salário, horas e encargos para ver o custo mensal e o valor por hora.
                  </span>
                )}
              </div>
            </div>
          ) : null}
          {pelaConta ? null : (
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Custo unitário (R$ por unidade)" obrigatorio erro={erro('custo')}>
                <Input
                  mascara="decimal"
                  casas={4}
                  casasMin={2}
                  value={custo}
                  onChange={(e) => setCusto(e.target.value)}
                  autoComplete="off"
                  data-foco-inicial=""
                  placeholder="Ex.: 6,40"
                  className="tabular text-right"
                />
              </Campo>
              <Campo rotulo="Vale a partir de" obrigatorio erro={erro('vigencia')}>
                <Input
                  type="date"
                  value={vigenciaInicio}
                  onChange={(e) => setVigenciaInicio(e.target.value)}
                />
              </Campo>
            </div>
          )}
          <Campo rotulo="Origem" dica="Opcional. De onde veio o preço.">
            <Input
              value={origem}
              onChange={(e) => setOrigem(e.target.value)}
              autoComplete="off"
              placeholder="Ex.: cotação do fornecedor, contrato, SINAPI 04/2026"
            />
          </Campo>
          <Campo rotulo="Observação" dica="Opcional.">
            <Input
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              autoComplete="off"
            />
          </Campo>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={marcarVigente}
              onChange={(e) => setMarcarVigente(e.target.checked)}
              className="h-4 w-4 cursor-pointer accent-[color:var(--accent)]"
            />
            Usar este preço como o vigente
          </label>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => aoMudar(false)}
            disabled={add.isPending}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={add.isPending}>
            {add.isPending ? 'Registrando…' : 'Registrar preço'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
