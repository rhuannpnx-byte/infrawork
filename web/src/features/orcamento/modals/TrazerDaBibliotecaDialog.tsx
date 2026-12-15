import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { LibraryBig, Search } from 'lucide-react'
import {
  Dialog,
  DialogBody,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Carregando, ErroConsulta } from '@/components/ui/estado'
import { EmptyState } from '@/components/layout/EmptyState'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { casaBusca } from '@/lib/texto/busca'
import { compararCodigo } from '@/lib/ordenar-codigo'
import { formatNumber } from '@/lib/format/number'
import { fmtBRL } from '@/lib/money'
import { contar } from '@/lib/rotulos'
import { useCpus } from '../hooks/cpus'
import { useServicos } from '../hooks/servicos'
import {
  CODIGO_COMPOSICAO_RE,
  useBibliotecaId,
  useCopiarComposicao,
  usePodeEditarBiblioteca
} from '../hooks/biblioteca'
import { nomeDaCpu } from '../lib/nomeDaCpu'
import { proximoCodigoLivre } from '../lib/codigo-livre'
import { detalheDoErro } from '../lib/erro'
import type { CpuComServico } from '@/types/orcamento'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  obraId: string
}

const custoDia = (c: CpuComServico): number =>
  Number(c.custo_eq_dia_calc ?? 0) +
  Number(c.custo_comb_dia_calc ?? 0) +
  Number(c.custo_mo_dia_calc ?? 0) +
  Number(c.custo_mat_dia_calc ?? 0)

/**
 * Trazer da biblioteca (0117): a pessoa marca as equipes padrão da empresa e elas entram nas Composições da obra,
 * cada uma com o código livre na obra. O recurso que a obra já tem (pelo código) fica com o preço da obra.
 */
export function TrazerDaBibliotecaDialog({ open, onOpenChange, obraId }: Props): ReactNode {
  const biblioteca = useBibliotecaId()
  const podeEditarBiblioteca = usePodeEditarBiblioteca()
  const cpusQ = useCpus(open ? biblioteca.id : null, null)
  const { data: servicosObra = [] } = useServicos(open ? obraId : null)
  const copiar = useCopiarComposicao()

  const [busca, setBusca] = useState('')
  // composição marcada → código que ela terá na obra
  const [marcadas, setMarcadas] = useState<Map<string, string>>(new Map())
  const [trazendo, setTrazendo] = useState(false)
  const [erroGeral, setErroGeral] = useState<string | null>(null)

  const codigosObra = useMemo(() => new Set(servicosObra.map((s) => s.codigo)), [servicosObra])
  const lista = useMemo(
    () =>
      (cpusQ.data ?? [])
        .filter((c) => !!c.servico_id && !!c.servico?.codigo)
        .sort((a, b) => compararCodigo(a.servico?.codigo, b.servico?.codigo)),
    [cpusQ.data]
  )
  const visiveis = useMemo(
    () => lista.filter((c) => casaBusca(busca, c.servico?.codigo, nomeDaCpu(c), c.servico?.nome)),
    [lista, busca]
  )

  // códigos já tomados: os da obra mais os escolhidos para as outras marcadas
  const sugerir = (codigo: string, atuais: Map<string, string>): string => {
    const tomados = new Set(codigosObra)
    for (const v of atuais.values()) tomados.add(v)
    return proximoCodigoLivre(codigo, tomados) ?? codigo
  }

  const alternar = (c: CpuComServico): void => {
    setMarcadas((prev) => {
      const next = new Map(prev)
      if (next.has(c.id)) next.delete(c.id)
      else next.set(c.id, sugerir(c.servico!.codigo, prev))
      return next
    })
  }

  const erroDoCodigo = (cpuId: string, codigo: string): string | null => {
    const c = codigo.trim()
    if (!c) return 'Informe o código.'
    if (!CODIGO_COMPOSICAO_RE.test(c)) return 'Código fora do padrão.'
    if (codigosObra.has(c)) return 'Já existe na obra.'
    for (const [id, v] of marcadas) if (id !== cpuId && v.trim() === c) return 'Repetido.'
    return null
  }
  const algumErro = [...marcadas].some(([id, v]) => erroDoCodigo(id, v))

  const trazer = async (): Promise<void> => {
    setErroGeral(null)
    if (marcadas.size === 0 || algumErro) return
    setTrazendo(true)
    let feitas = 0
    let recursosNovos = 0
    const falhas: string[] = []
    for (const c of lista) {
      const codigo = marcadas.get(c.id)
      if (codigo === undefined) continue
      try {
        const r = await copiar.mutateAsync({
          servico_id: c.servico_id!,
          obra_destino: obraId,
          codigo: codigo.trim()
        })
        feitas++
        recursosNovos += r.recursos_criados
        setMarcadas((prev) => {
          const next = new Map(prev)
          next.delete(c.id)
          return next
        })
      } catch (err) {
        falhas.push(`${c.servico?.codigo}: ${detalheDoErro(err) ?? 'erro desconhecido'}`)
      }
    }
    setTrazendo(false)
    if (feitas > 0) {
      const extra =
        recursosNovos > 0
          ? ` ${contar(recursosNovos, 'recurso novo entrou', 'recursos novos entraram')} com o preço da biblioteca.`
          : ''
      toast.success(
        `${contar(feitas, 'composição trazida', 'composições trazidas')} da biblioteca.${extra}`
      )
    }
    if (falhas.length > 0) {
      setErroGeral(`Não foi possível trazer: ${falhas.join('; ')}`)
      return
    }
    onOpenChange(false)
  }

  const sujo = marcadas.size > 0

  let corpo: ReactNode
  if (biblioteca.carregando || (biblioteca.id && cpusQ.isLoading)) {
    corpo = <Carregando />
  } else if (cpusQ.error) {
    corpo = (
      <ErroConsulta
        erro={cpusQ.error}
        oQue="a biblioteca"
        aoTentar={() => void cpusQ.refetch()}
        compacto
      />
    )
  } else if (!biblioteca.id || lista.length === 0) {
    corpo = (
      <EmptyState
        icon="library-big"
        title={
          biblioteca.id
            ? 'A biblioteca ainda não tem equipes'
            : 'A empresa ainda não tem biblioteca de equipes'
        }
        description={
          podeEditarBiblioteca
            ? 'Monte as equipes padrão na biblioteca, ou envie para lá uma composição pronta desta obra pelo editor.'
            : 'O administrador da empresa monta a biblioteca com as equipes padrão.'
        }
        action={
          podeEditarBiblioteca ? (
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false)
                navigateActiveTab('/orcamento/biblioteca')
              }}
            >
              <LibraryBig size={14} aria-hidden /> Ir para a biblioteca
            </Button>
          ) : undefined
        }
      />
    )
  } else {
    corpo = (
      <div className="space-y-2">
        <div className="relative">
          <Search
            size={14}
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-dim"
          />
          <Input
            aria-label="Buscar equipe na biblioteca"
            placeholder="Buscar por código ou nome…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="pl-8"
            data-foco-inicial=""
          />
        </div>
        <div className="max-h-[50vh] overflow-auto rounded border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-bg-panel text-xs text-text-muted">
              <tr className="border-b border-border">
                <th scope="col" className="w-8 px-2 py-1.5">
                  <span className="sr-only">Marcar</span>
                </th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  Equipe (composição)
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Produção/dia
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Custo/dia
                </th>
                <th scope="col" className="w-36 px-2 py-1.5 text-left font-medium">
                  Código na obra
                </th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((c) => {
                const codigo = marcadas.get(c.id)
                const marcada = codigo !== undefined
                const erroCod = marcada ? erroDoCodigo(c.id, codigo) : null
                const idCheck = `trazer-${c.id}`
                return (
                  <tr
                    key={c.id}
                    className="border-b border-border last:border-b-0 hover:bg-bg-hover"
                  >
                    <td className="px-2 py-1.5 align-top">
                      <input
                        id={idCheck}
                        type="checkbox"
                        checked={marcada}
                        onChange={() => alternar(c)}
                        disabled={trazendo}
                        className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                      />
                    </td>
                    <td className="px-2 py-1.5 align-top">
                      <label htmlFor={idCheck} className="cursor-pointer">
                        <span className="tabular text-text-dim">{c.servico?.codigo}</span>{' '}
                        <span className="text-text">{nomeDaCpu(c)}</span>
                      </label>
                    </td>
                    <td className="px-2 py-1.5 text-right align-top tabular text-text-muted whitespace-nowrap">
                      {formatNumber(Number(c.producao_diaria_qtde ?? 0), 2)}{' '}
                      {c.producao_diaria_unidade}
                    </td>
                    <td className="px-2 py-1.5 text-right align-top tabular text-text-muted whitespace-nowrap">
                      {fmtBRL(custoDia(c))}
                    </td>
                    <td className="px-2 py-1 align-top">
                      {marcada ? (
                        <>
                          <Input
                            aria-label={`Código na obra de ${c.servico?.codigo}`}
                            value={codigo}
                            onChange={(e) =>
                              setMarcadas((prev) => new Map(prev).set(c.id, e.target.value))
                            }
                            aria-invalid={erroCod ? true : undefined}
                            aria-describedby={erroCod ? `${idCheck}-erro` : undefined}
                            disabled={trazendo}
                            className="h-7 tabular"
                          />
                          {erroCod ? (
                            <span id={`${idCheck}-erro`} className="text-xs text-danger">
                              {erroCod}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-text-dim">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
              {visiveis.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-2 py-4 text-center text-text-muted">
                    Nenhuma equipe encontrada com essa busca.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-text-muted">
          O recurso que a obra já tem, pelo código, fica com o preço da obra; o que faltar entra com
          o preço da biblioteca. Depois de trazida, a equipe é da obra e pode ser ajustada à
          vontade.
        </p>
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="lg" disableDismiss={trazendo} sujo={sujo}>
      <DialogHeader>
        <DialogTitle>Trazer da biblioteca</DialogTitle>
      </DialogHeader>
      <DialogBody className="space-y-3">
        <DialogErrorBanner message={erroGeral} />
        {corpo}
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={trazendo}>
          Cancelar
        </Button>
        <Button
          onClick={() => void trazer()}
          disabled={trazendo || marcadas.size === 0 || algumErro}
          title={
            marcadas.size === 0
              ? 'Marque ao menos uma equipe.'
              : algumErro
                ? 'Confira os códigos marcados em vermelho.'
                : undefined
          }
        >
          <LibraryBig size={14} aria-hidden />
          {trazendo
            ? 'Trazendo…'
            : marcadas.size > 0
              ? `Trazer ${contar(marcadas.size, 'equipe', 'equipes')}`
              : 'Trazer'}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
