/**
 * Dividir em partes: cada parte nova sai da tarefa com a quantidade digitada (e, se quiser, o seu início); a tarefa fica
 * com o que sobra, então a soma sempre fecha. A duração de cada parte continua vindo da produção das equipes. Com
 * locais, cada parte leva a mesma fração de cada local; locais "do template" se dividem por estaca.
 */
import { useId, useMemo, useState, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Segmentado } from '@/components/ui/segmentado'
import { numeroParaCampo } from '@/lib/mascara/numero'
import type { CalculoCronograma } from '../hooks/calculo'
import { traduzirErro, useDividirPartes } from '../hooks/edicao'
import { segParaData } from '../motor/tempo'
import type { TarefaEntrada } from '../motor/tipos'
import { fmtData, fmtNum } from '../visoes/formato'
import { partesIguais, partesPorMes, resumoPartes, type ParteNova } from '../visoes/partes'
import { lerNumero } from './campos-util'

const MAX_PARTES = 120

interface Props {
  calc: CalculoCronograma
  tarefaId: string | null
  onFechar: () => void
}

export function DividirPartesDialog({ calc, tarefaId, onFechar }: Props): ReactNode {
  const t = tarefaId ? calc.entrada?.tarefas.find((x) => x.id === tarefaId) : undefined
  return (
    <Dialog open={!!t} onOpenChange={(o) => !o && onFechar()} size="lg">
      {t && calc.entrada ? <Conteudo key={t.id} calc={calc} t={t} onFechar={onFechar} /> : null}
    </Dialog>
  )
}

interface Linha {
  quantidade: string
  inicio: string
}

const paraLinha = (p: ParteNova): Linha => ({
  quantidade: numeroParaCampo(p.quantidade, 4),
  inicio: p.inicio ?? ''
})

/** "AAAA-MM" somando meses */
function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number) as [number, number]
  const k = a * 12 + (m - 1) + n
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
}

function Conteudo({
  calc,
  t,
  onFechar
}: {
  calc: CalculoCronograma
  t: TarefaEntrada
  onFechar: () => void
}): ReactNode {
  const e = calc.entrada!
  const dividir = useDividirPartes()
  const idMotivo = useId()
  const unidade = (t.servico_id && e.servicos.find((s) => s.id === t.servico_id)?.unidade) || ''
  const total = t.locais.length ? t.locais.reduce((s, l) => s + l.quantidade, 0) : t.quantidade
  const doTemplate = t.locais.some((l) => l.qtd_origem !== 'manual' && l.quantidade > 0)
  const res = calc.resultado?.tarefas.get(t.id)
  const mesInicial = (res ? segParaData(res.inicio) : e.plano.inicio).slice(0, 7)
  const mesFinal =
    e.plano.prazo && e.plano.prazo.slice(0, 7) > mesInicial
      ? e.plano.prazo.slice(0, 7)
      : somarMeses(mesInicial, 11)

  const [linhas, setLinhas] = useState<Linha[]>(() => partesIguais(total, 2).map(paraLinha))
  const [inicioTarefa, setInicioTarefa] = useState('')
  const [modo, setModo] = useState<'sequencia' | 'junto'>('sequencia')
  const [nIguais, setNIguais] = useState('2')
  const [mesDe, setMesDe] = useState(mesInicial)
  const [mesAte, setMesAte] = useState(mesFinal)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const quantidades = useMemo(
    () => linhas.map((l) => (l.quantidade.trim() ? lerNumero(l.quantidade) : null)),
    [linhas]
  )
  const resumo = resumoPartes(total, quantidades)
  const motivo = doTemplate
    ? 'Esta tarefa tem local com quantidades da planilha (do template): divida por estaca.'
    : resumo.motivo

  const mudar = (i: number, campo: keyof Linha, v: string): void =>
    setLinhas(linhas.map((l, j) => (j === i ? { ...l, [campo]: v } : l)))

  const preencherIguais = (): void => {
    const n = lerNumero(nIguais)
    const p = n !== null ? partesIguais(total, n) : []
    if (!p.length || p.length > MAX_PARTES)
      return setErro(`Informe de 2 a ${MAX_PARTES + 1} partes.`)
    setErro(null)
    setLinhas(p.map(paraLinha))
  }

  const preencherMeses = (): void => {
    const r = partesPorMes(total, mesDe, mesAte)
    if (!r || r.partes.length > MAX_PARTES)
      return setErro('Escolha um mês final depois do inicial (até 10 anos).')
    setErro(null)
    setInicioTarefa(r.inicioTarefa)
    setLinhas(r.partes.map(paraLinha))
  }

  const executar = async (): Promise<void> => {
    if (motivo) return setErro(motivo)
    setErro(null)
    setSalvando(true)
    try {
      await dividir.mutateAsync({
        planejamentoId: e.plano.id,
        tarefaId: t.id,
        partes: linhas.map((l, i) => ({
          quantidade: quantidades[i]!,
          inicio_em: l.inicio || null
        })),
        inicioEm: inicioTarefa || null,
        emSequencia: modo === 'sequencia'
      })
      onFechar()
    } catch (x) {
      setErro(traduzirErro(x instanceof Error ? x.message : String(x)))
    } finally {
      setSalvando(false)
    }
  }

  const un = unidade ? ` ${unidade}` : ''

  return (
    <>
      <DialogHeader>
        <DialogTitle>Dividir em partes: {t.nome}</DialogTitle>
        <DialogDescription>
          Cada parte nova sai desta tarefa com a quantidade que você digitar, e a tarefa fica com o
          que sobrar. A duração de cada parte continua vindo da produção das equipes.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <DialogErrorBanner message={erro} />
        {t.locais.length > 1 && !doTemplate ? (
          <p className="text-xs text-text-muted">
            A tarefa tem {t.locais.length} locais: cada parte leva a mesma fração de cada um, nas
            mesmas estacas.
          </p>
        ) : null}

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 rounded border border-border bg-bg-elevated px-3 py-2.5">
          <div className="flex items-end gap-2">
            <Campo rotulo="Partes iguais" className="w-24">
              <Input
                mascara="inteiro"
                value={nIguais}
                onChange={(x) => setNIguais(x.target.value)}
                disabled={doTemplate}
                className="h-7 text-xs"
              />
            </Campo>
            <Button size="sm" variant="secondary" onClick={preencherIguais} disabled={doTemplate}>
              Preencher
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <Campo rotulo="Uma por mês, de" className="w-36">
              <Input
                type="month"
                value={mesDe}
                onChange={(x) => setMesDe(x.target.value)}
                disabled={doTemplate}
                className="h-7 text-xs"
              />
            </Campo>
            <Campo rotulo="até" className="w-36">
              <Input
                type="month"
                value={mesAte}
                onChange={(x) => setMesAte(x.target.value)}
                disabled={doTemplate}
                className="h-7 text-xs"
              />
            </Campo>
            <Button size="sm" variant="secondary" onClick={preencherMeses} disabled={doTemplate}>
              Preencher
            </Button>
          </div>
        </div>

        <div className="max-h-[42vh] overflow-y-auto rounded border border-border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-bg-panel text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
              <tr>
                <th className="px-2 py-1.5 text-left">Parte</th>
                <th className="px-2 py-1.5 text-right w-44">Quantidade{un}</th>
                <th className="px-2 py-1.5 text-left w-40">Início</th>
                <th className="w-9">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-border bg-bg-elevated/60">
                <td className="px-2 py-1.5">
                  <span className="font-medium text-text">1 · Esta tarefa</span>
                  {res ? (
                    <span className="block text-text-muted">
                      início atual {fmtData(res.inicio)}
                    </span>
                  ) : null}
                </td>
                <td
                  className={
                    'px-2 py-1.5 text-right tabular-nums ' +
                    (resumo.fica > 0 ? 'text-text' : 'font-medium text-danger')
                  }
                >
                  fica {fmtNum(resumo.fica, 'auto')}
                </td>
                <td className="px-2 py-1">
                  <Input
                    type="date"
                    value={inicioTarefa}
                    onChange={(x) => setInicioTarefa(x.target.value)}
                    disabled={doTemplate}
                    aria-label="Início desta tarefa (vazio = como está)"
                    className="h-7 text-xs"
                  />
                </td>
                <td />
              </tr>
              {linhas.map((l, i) => {
                const q = quantidades[i]
                const invalida = l.quantidade.trim() !== '' && (q === null || !(q > 0))
                return (
                  <tr key={i} className="border-t border-border">
                    <td className="px-2 py-1.5 text-text">{i + 2} · Parte nova</td>
                    <td className="px-2 py-1">
                      <Input
                        mascara="decimal"
                        casas={4}
                        value={l.quantidade}
                        onChange={(x) => mudar(i, 'quantidade', x.target.value)}
                        disabled={doTemplate}
                        aria-label={`Quantidade da parte ${i + 2}`}
                        aria-invalid={invalida || undefined}
                        aria-describedby={invalida ? idMotivo : undefined}
                        className="h-7 px-1.5 text-right text-xs tabular"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <Input
                        type="date"
                        value={l.inicio}
                        onChange={(x) => mudar(i, 'inicio', x.target.value)}
                        disabled={doTemplate}
                        aria-label={`Início da parte ${i + 2} (vazio = ${modo === 'sequencia' ? 'depois da anterior' : 'junto com a tarefa'})`}
                        className="h-7 text-xs"
                      />
                    </td>
                    <td className="px-1 text-center">
                      <IconButton
                        size="sm"
                        variant="danger"
                        aria-label={`Tirar a parte ${i + 2}`}
                        onClick={() => setLinhas(linhas.filter((_, j) => j !== i))}
                      >
                        <Trash2 size={13} />
                      </IconButton>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setLinhas([...linhas, { quantidade: '', inicio: '' }])}
            disabled={doTemplate || linhas.length >= MAX_PARTES}
            title={linhas.length >= MAX_PARTES ? `No máximo ${MAX_PARTES} partes` : undefined}
          >
            <Plus size={13} /> Adicionar parte
          </Button>
          <div className="flex items-center gap-2 text-xs text-text-muted">
            <span>Parte sem início:</span>
            <Segmentado
              rotulo="Parte nova sem início"
              tamanho="sm"
              valor={modo}
              aoMudar={setModo}
              opcoes={[
                { valor: 'sequencia', rotulo: 'depois da anterior' },
                { valor: 'junto', rotulo: 'junto com a tarefa' }
              ]}
            />
          </div>
        </div>
      </DialogBody>
      <DialogFooter className="flex-wrap">
        <p className="mr-auto text-xs tabular-nums text-text-muted">
          Total {fmtNum(total, 'auto')}
          {un} · nas partes novas {fmtNum(resumo.nasNovas, 'auto')} · fica{' '}
          {fmtNum(resumo.fica, 'auto')}
          {motivo ? (
            <span id={idMotivo} role="status" className="block font-medium text-danger">
              {motivo}
            </span>
          ) : null}
        </p>
        <Button variant="ghost" onClick={onFechar} disabled={salvando}>
          Cancelar
        </Button>
        <Button
          onClick={() => void executar()}
          disabled={salvando || !!motivo}
          aria-describedby={motivo ? idMotivo : undefined}
          title={motivo ?? undefined}
        >
          {salvando
            ? 'Dividindo…'
            : linhas.length > 1
              ? `Dividir em ${linhas.length + 1}`
              : 'Dividir'}
        </Button>
      </DialogFooter>
    </>
  )
}
