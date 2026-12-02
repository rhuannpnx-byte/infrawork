/**
 * Lançamentos da conserva: uma aba por frente do contrato, a grade com as colunas da planilha de produção do contrato,
 * o período (mês), os indicadores por unidade, o selo "conferir" (lançamento do campo sem GPS ou com o km longe da
 * posição do celular) e "alterado no SIGA", o lançamento pelo diálogo da Produção e a planilha (exportar e
 * importar). A coluna Situação vem logo depois da data, para o selo aparecer sem rolar a grade; as demais seguem a
 * ordem da planilha. O lançamento dentro de uma medição fechada do contrato fica travado (selo e editar/excluir
 * desligados, com o motivo do banco). Quem chega pelo mapa da rodovia traz o local, o km e o lado: a grade mostra só
 * os lançamentos que tocam esse trecho, até "Mostrar todos".
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { toast } from 'sonner'
import { ChevronDown, Download, Lock, MoreHorizontal, Pencil, Plus, Trash2, Upload, X } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from '@/components/ui/dropdown'
import { EstadoConsulta } from '@/components/ui/estado'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import {
  LancarProducaoDialog,
  type InicioLancamento
} from '@/features/acompanhamento/components/lancamento/LancarProducao'
import { useDeleteLancamento } from '@/features/acompanhamento/hooks/lancamento'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { downloadBlob } from '@/lib/files/download'
import { formatNumber } from '@/lib/format'
import { hojeLocalISO } from '@/lib/format/local-date'
import { lancamentoDaView, localDoTrecho, type TrechoBanco } from '@/lib/xlsx/conserva/dados'
import {
  gerarPlanilhaConserva,
  largurasDaLinha2,
  linhasDaAba,
  quantidadeContada,
  valorDaColuna,
  type LinhaAba
} from '@/lib/xlsx/conserva/exportar'
import {
  colunasDoLayout,
  posicaoDoKm,
  type ColunaLayout,
  type Lado
} from '@/lib/xlsx/conserva/layouts'
import { contar, rotuloLado } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import {
  carregarLancamentosConserva,
  useContratos,
  useFrentes,
  useLancamentosConserva,
  useServicosConserva,
  type LancamentoConserva
} from '../hooks'
import { useMedicoesFechadas } from '../medicao/hooks'
import { medicaoQueTrava, motivoTrava, type MedicaoFechada } from '../medicao/regras'
import { ImportarConservaDialog } from './ImportarConservaDialog'

/** Desvio entre o km lançado e o km pela posição do celular a partir do qual o lançamento pede conferência. */
export const DESVIO_CONFERIR_M = 300

/** Por que o lançamento pede conferência; null quando não pede. */
export function motivoConferir(
  l: Pick<LancamentoConserva, 'origem' | 'tem_gps' | 'gps_desvio_m'>
): string | null {
  if (l.gps_desvio_m != null && Number(l.gps_desvio_m) > DESVIO_CONFERIR_M)
    return `O km lançado está a ${formatNumber(Number(l.gps_desvio_m), 0)} m da posição do celular`
  if (l.origem === 'campo' && !l.tem_gps) return 'Lançado no campo sem a posição do celular'
  return null
}

const mesAtual = (): string => hojeLocalISO().slice(0, 7)
const limitesDoMes = (mes: string): { de: string; ate: string } => {
  const [a, m] = mes.split('-').map(Number)
  const ultimo = new Date(Date.UTC(a!, m!, 0)).getUTCDate()
  return { de: `${mes}-01`, ate: `${mes}-${String(ultimo).padStart(2, '0')}` }
}

const casasDoFormato = (f?: string): number => {
  if (!f) return 2
  const m = /0\.(0+)/.exec(f)
  return m ? m[1]!.length : 0
}

/** Na ordem do sentido ("SUL/NORTE/CANTEIRO C."). */
const ORDEM_SENTIDO: Lado[] = ['LD', 'LE', 'CC']

/**
 * A largura da linha na tela: a de cada lado lançado. A exportação põe na coluna Largura só a do canteiro (a dos lados
 * vai na linha 2 da aba); a tela mostra a real. Lados com larguras diferentes saem na ordem do sentido.
 */
function larguraNaTela(li: LinhaAba): number[] {
  const ws = ORDEM_SENTIDO.filter((x) => li.lados.includes(x))
    .map((x) => li.porLado[x]?.largura_m)
    .filter((w): w is number => w != null)
    .map(Number)
  return ws.length && ws.every((w) => w === ws[0]) ? [ws[0]!] : ws
}

function celula(v: string | number | null, c: ColunaLayout): ReactNode {
  if (v == null || v === '') return <span className="text-text-faint">—</span>
  if (c.campo === 'data' && typeof v === 'string') return v.split('-').reverse().join('/')
  if (typeof v === 'number')
    return c.campo === 'producao'
      ? `${formatNumber(v, 0)} m`
      : formatNumber(v, casasDoFormato(c.numFmt))
  return v
}

export function LancamentosConserva(): ReactNode {
  const { obraId, obra } = useCurrentScope()
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const ro = role === 'apoio' || role === 'cliente'
  const contratos = useContratos(obraId)
  const frentes = useFrentes(obraId)
  const servicos = useServicosConserva(obraId)
  const { data: trechos = [] } = useObraTrechos(obraId)
  const [contratoEscolhido, setContrato] = useState<string | null>(null)
  const [mes, setMes] = useState(mesAtual)
  const { de, ate } = limitesDoMes(/^\d{4}-\d{2}$/.test(mes) ? mes : mesAtual())
  const lancs = useLancamentosConserva(obraId, de, ate)
  const [frenteEscolhida, setFrente] = useState<string | null>(null)
  const [lancar, setLancar] = useState<InicioLancamento | null>(null)
  const [importar, setImportar] = useState(false)
  const [exportando, setExportando] = useState(false)
  const confirm = useConfirm()
  const excluir = useDeleteLancamento()
  const fechadas = useMedicoesFechadas(obraId)

  // quem chega por um atalho (a programação semanal) traz a frente e o mês no endereço: aplica uma vez e limpa
  const navigate = useNavigate()
  const busca = useSearch({ strict: false }) as {
    frente?: string
    mes?: string
    trecho?: string
    km_de?: string | number
    km_ate?: string | number
    lado?: string
  }
  const pedido =
    busca.frente || busca.mes
      ? [busca.frente, busca.mes, busca.trecho, busca.km_de, busca.km_ate, busca.lado].map((x) => x ?? '').join('|')
      : null
  const [atendido, setAtendido] = useState<string | null>(null)
  // o trecho que veio do mapa da rodovia (o local, os km e o lado)
  const [recorte, setRecorte] = useState<{
    trechoId: string
    kmDe: number
    kmAte: number
    lado: Lado | null
  } | null>(null)
  if (pedido !== atendido) {
    setAtendido(pedido)
    if (busca.mes && /^\d{4}-\d{2}$/.test(busca.mes)) setMes(busca.mes)
    if (busca.frente) {
      setContrato(null)
      setFrente(busca.frente)
    }
    const a = Number(busca.km_de)
    const b = Number(busca.km_ate)
    if (pedido)
      setRecorte(
        busca.trecho && Number.isFinite(a) && Number.isFinite(b) && busca.km_de !== '' && busca.km_ate !== ''
          ? {
              trechoId: busca.trecho,
              kmDe: Math.min(a, b),
              kmAte: Math.max(a, b),
              lado: busca.lado === 'LD' || busca.lado === 'CC' || busca.lado === 'LE' ? busca.lado : null
            }
          : null
      )
  }
  useEffect(() => {
    if (pedido)
      void navigate({ to: '/acompanhamento/conserva', search: {} as never, replace: true })
  }, [pedido, navigate])

  const contratoId =
    contratoEscolhido ??
    frentes.data?.find((f) => f.id === frenteEscolhida)?.contrato_id ??
    contratos.data?.find((c) => c.ativo)?.id ??
    contratos.data?.[0]?.id ??
    null
  const contrato = contratos.data?.find((c) => c.id === contratoId) ?? null
  const frentesDoContrato = useMemo(
    () => (frentes.data ?? []).filter((f) => (contratoId ? f.contrato_id === contratoId : true)),
    [frentes.data, contratoId]
  )
  const frente =
    frentesDoContrato.find((f) => f.id === frenteEscolhida) ?? frentesDoContrato[0] ?? null
  const locais = useMemo(() => (trechos as unknown as TrechoBanco[]).map(localDoTrecho), [trechos])
  const servicosBanco = useMemo(
    () =>
      (servicos.data ?? []).map((s) => ({
        id: s.id,
        descricao: s.descricao,
        unidade: s.unidade,
        modo_medicao: s.modo_medicao,
        medida_fator: s.medida_fator
      })),
    [servicos.data]
  )
  const doContrato = useMemo(
    () => (lancs.data ?? []).filter((l) => frentesDoContrato.some((f) => f.id === l.frente_id)),
    [lancs.data, frentesDoContrato]
  )
  const porId = useMemo(() => new Map(doContrato.map((l) => [l.id, l])), [doContrato])

  // a grade da frente: as linhas e as colunas da aba da planilha
  const grade = useMemo(() => {
    if (!frente) return null
    const localRecorte = recorte ? locais.find((x) => x.id === recorte.trechoId) : null
    const pa = localRecorte && recorte ? posicaoDoKm(recorte.kmDe, localRecorte) : 0
    const pb = localRecorte && recorte ? posicaoDoKm(recorte.kmAte, localRecorte) : 0
    const daFrente = doContrato.filter(
      (l) =>
        l.frente_id === frente.id &&
        (!recorte ||
          (l.trecho_id === recorte.trechoId &&
            (!recorte.lado || l.lado === recorte.lado) &&
            l.posicao_inicio_m != null &&
            Math.max(l.posicao_inicio_m, l.posicao_fim_m ?? l.posicao_inicio_m) >= Math.min(pa, pb) &&
            Math.min(l.posicao_inicio_m, l.posicao_fim_m ?? l.posicao_inicio_m) <= Math.max(pa, pb)))
    )
    const planilha = daFrente.map((l) => lancamentoDaView(l, frentes.data ?? [], servicosBanco))
    const usados = locais.filter((x) => daFrente.some((l) => l.trecho_id === x.id))
    const colunas = colunasDoLayout(
      frente.layout,
      usados.length ? usados : locais.filter((x) => x.lado_rotulos)
    )
    const linhas = linhasDaAba(frente, planilha, locais)
    return {
      colunas,
      linhas,
      ctx: { layout: frente.layout, colunas, larguraLinha2: largurasDaLinha2(linhas) }
    }
  }, [frente, doContrato, frentes.data, servicosBanco, locais, recorte])

  // indicadores: soma por unidade do serviço (nunca unidades diferentes juntas)
  const porUnidade = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of doContrato) {
      const u = (l.unidade_plano ?? l.unidade ?? 'un').trim() || 'un'
      m.set(u, (m.get(u) ?? 0) + Number(l.qtd ?? 0))
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [doContrato])
  const aConferir = doContrato.filter((l) => motivoConferir(l)).length
  const alterados = doContrato.filter((l) => l.alterado_siga).length
  const travados = doContrato.filter((l) => medicaoQueTrava(l, fechadas.data ?? [])).length

  const editar = (l: LancamentoConserva): void => setLancar({ editarId: l.id, data: l.data })
  const apagar = async (l: LancamentoConserva): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir o lançamento?',
      description: `${l.servico_grupo_descricao ?? l.servico_nome}, ${l.data.split('-').reverse().join('/')}${l.lado ? `, ${rotuloLado(l.lado, { [l.lado]: l.lado_rotulo ?? '' })}` : ''}. Sem volta.`,
      confirmLabel: 'Excluir',
      variant: 'danger'
    })
    if (!ok) return
    try {
      await excluir.mutateAsync({ id: l.id })
      toast.success('Lançamento excluído.')
    } catch (e) {
      toast.error(`Não foi possível excluir o lançamento. ${(e as Error).message}`)
    }
  }

  const exportar = async (todo: boolean): Promise<void> => {
    if (!obraId || !contrato) return
    setExportando(true)
    try {
      const fonte = todo
        ? await carregarLancamentosConserva(obraId, '1900-01-01', '2999-12-31')
        : doContrato
      const planilha = fonte
        .filter((l) => frentesDoContrato.some((f) => f.id === l.frente_id))
        .map((l) => lancamentoDaView(l, frentes.data ?? [], servicosBanco))
      const r = await gerarPlanilhaConserva({
        obraCodigo: obra?.codigo ?? 'obra',
        contrato: { numero: contrato.numero, nome: contrato.nome },
        frentes: frentesDoContrato.filter(
          (f) => f.ativa || planilha.some((l) => l.frente_id === f.id)
        ),
        lancamentos: planilha,
        locais
      })
      downloadBlob(r.blob, r.nomeArquivo)
      toast.success(
        `Planilha do contrato ${contrato.numero} gerada: ${contar(planilha.length, 'lançamento', 'lançamentos')}.`
      )
    } catch (e) {
      toast.error(`Não foi possível gerar a planilha. ${(e as Error).message}`)
    } finally {
      setExportando(false)
    }
  }

  const semFrentes = !frentes.isLoading && frentesDoContrato.length === 0
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Lançamentos da conserva"
        subtitle="Produção por frente, nas colunas da planilha de produção do contrato."
        actions={
          <>
            <Dropdown
              align="end"
              trigger={
                <Button size="sm" variant="secondary" disabled={!contrato || exportando}>
                  <Download size={12} /> {exportando ? 'Gerando…' : 'Exportar'}{' '}
                  <ChevronDown size={12} />
                </Button>
              }
            >
              <DropdownLabel>Planilha do contrato {contrato?.numero ?? ''}</DropdownLabel>
              <DropdownItem onClick={() => void exportar(false)}>Só o mês escolhido</DropdownItem>
              <DropdownItem onClick={() => void exportar(true)}>Todo o contrato</DropdownItem>
            </Dropdown>
            <Button
              size="sm"
              variant="secondary"
              disabled={ro || !contrato}
              title={
                ro
                  ? 'Só quem lança produção importa a planilha'
                  : !contrato
                    ? 'Cadastre o contrato antes'
                    : undefined
              }
              onClick={() => setImportar(true)}
            >
              <Upload size={12} /> Importar
            </Button>
            <Button
              size="sm"
              disabled={ro}
              title={ro ? 'Sem permissão para lançar produção' : undefined}
              onClick={() => setLancar({ data: hojeLocalISO() })}
            >
              <Plus size={12} /> Lançar produção
            </Button>
          </>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-5">
        <div className="flex flex-wrap items-end gap-3">
          {(contratos.data ?? []).length > 1 ? (
            <label className="flex flex-col gap-1 text-sm font-medium text-text">
              Contrato
              <Select
                value={contratoId ?? ''}
                onChange={(e) => {
                  setContrato(e.target.value)
                  setFrente(null)
                }}
                className="w-56"
              >
                {(contratos.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.numero}
                    {c.nome ? ` · ${c.nome}` : ''}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Mês
            <Input
              type="month"
              value={mes}
              max={mesAtual()}
              onChange={(e) => setMes(e.target.value || mesAtual())}
              className="w-44"
            />
          </label>
        </div>

        <FaixaIndicadores rotulo="Produção do mês por unidade">
          {porUnidade.length === 0 ? (
            <Indicador rotulo="Produção do mês" valor="—" tamanho="sm" />
          ) : (
            porUnidade.map(([u, v]) => (
              <Indicador
                key={u}
                rotulo={`Total em ${u}`}
                valor={<span className="tabular">{formatNumber(v, 2)}</span>}
                tamanho="sm"
              />
            ))
          )}
          <Indicador
            rotulo="Lançamentos"
            valor={<span className="tabular">{doContrato.length.toLocaleString('pt-BR')}</span>}
            tamanho="sm"
          />
          <Indicador
            rotulo="A conferir"
            valor={<span className="tabular">{aConferir.toLocaleString('pt-BR')}</span>}
            tom={aConferir ? 'warn' : 'neutro'}
            tamanho="sm"
          />
          {travados ? (
            <Indicador
              rotulo="Em medição fechada"
              valor={<span className="tabular">{travados.toLocaleString('pt-BR')}</span>}
              tamanho="sm"
              titulo="Lançamentos dentro de uma medição fechada do contrato: reabra a medição para alterá-los"
            />
          ) : null}
          {alterados ? (
            <Indicador
              rotulo="Alterados no SIGA"
              valor={<span className="tabular">{alterados.toLocaleString('pt-BR')}</span>}
              tom="warn"
              tamanho="sm"
            />
          ) : null}
        </FaixaIndicadores>

        {recorte ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-accent-line bg-accent-glow px-3 py-2 text-sm text-text"
          >
            <span>
              Só os lançamentos que tocam{' '}
              <strong>
                {locais.find((x) => x.id === recorte.trechoId)?.nome ?? 'o local'}, km{' '}
                {formatNumber(recorte.kmDe, 3)} a {formatNumber(recorte.kmAte, 3)}
                {recorte.lado
                  ? `, ${rotuloLado(recorte.lado, locais.find((x) => x.id === recorte.trechoId)?.lado_rotulos ?? null)}`
                  : ''}
              </strong>{' '}
              (vindo do mapa da rodovia).
            </span>
            <Button size="sm" variant="secondary" onClick={() => setRecorte(null)}>
              <X size={12} /> Mostrar todos
            </Button>
          </div>
        ) : null}

        {semFrentes ? (
          <EstadoConsulta
            consulta={frentes}
            vazio
            textoVazio="O contrato não tem frentes de serviço: cadastre-as em Conserva › Cadastro."
          >
            {null}
          </EstadoConsulta>
        ) : (
          <section
            aria-label="Frentes do contrato"
            // no celular a grade não encolhe até sumir sob os indicadores: a página rola e a grade tem altura própria
            className="flex min-h-0 shrink-0 flex-col rounded border border-border bg-bg-panel sm:shrink"
          >
            <div
              role="tablist"
              aria-label="Frentes de serviço"
              className="flex flex-wrap gap-1 border-b border-border px-3"
            >
              {frentesDoContrato.map((f) => {
                const n = doContrato.filter((l) => l.frente_id === f.id).length
                const ativa = f.id === frente?.id
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={ativa}
                    onClick={() => setFrente(f.id)}
                    className={cn(
                      '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                      ativa
                        ? 'border-accent font-semibold text-accent'
                        : 'border-transparent text-text-muted hover:text-text'
                    )}
                  >
                    {f.nome}
                    <span className="tabular text-xs text-text-muted">{n}</span>
                  </button>
                )
              })}
            </div>
            <EstadoConsulta
              consulta={lancs}
              oQue="os lançamentos"
              vazio={!grade || grade.linhas.length === 0}
              textoVazio={`Nenhum lançamento de ${frente?.nome ?? 'frente'} em ${mes.split('-').reverse().join('/')}. Lance pelo app de campo ou pelo botão Lançar produção, ou importe a planilha.`}
              className="p-4"
            >
              {grade ? (
                <div
                  className="max-h-[70vh] min-h-0 overflow-auto sm:max-h-none"
                  tabIndex={0}
                  role="region"
                  aria-label={`Lançamentos de ${frente?.nome}`}
                >
                  <table className="w-full min-w-[960px] border-collapse text-sm">
                    <thead className="sticky top-0 z-10 bg-bg-elevated">
                      <tr className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                        {grade.colunas.map((c, i) => (
                          <Fragment key={i}>
                            <th
                              className={cn(
                                'whitespace-nowrap border-b border-border px-2 py-2 font-semibold',
                                c.numero ? 'text-right' : 'text-left'
                              )}
                            >
                              {c.titulo.trim()}
                            </th>
                            {i === 0 ? (
                              <th className="whitespace-nowrap border-b border-border px-2 py-2 text-left font-semibold">
                                Situação
                              </th>
                            ) : null}
                          </Fragment>
                        ))}
                        <th className="w-20 border-b border-border px-2 py-2" aria-label="Ações" />
                      </tr>
                    </thead>
                    <tbody>
                      {grade.linhas.map((li, k) => (
                        <LinhaGrade
                          key={k}
                          linha={li}
                          colunas={grade.colunas}
                          ctx={grade.ctx}
                          porId={porId}
                          fechadas={fechadas.data ?? []}
                          ro={ro}
                          aoEditar={editar}
                          aoExcluir={(l) => void apagar(l)}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </EstadoConsulta>
          </section>
        )}
      </div>

      {obraId && lancar ? (
        <LancarProducaoDialog
          obraId={obraId}
          open
          onOpenChange={(o) => !o && setLancar(null)}
          inicio={lancar}
        />
      ) : null}
      {obraId && importar && contrato ? (
        <ImportarConservaDialog
          obraId={obraId}
          contrato={contrato}
          open
          onOpenChange={setImportar}
        />
      ) : null}
    </div>
  )
}

function LinhaGrade({
  linha,
  colunas,
  ctx,
  porId,
  fechadas,
  ro,
  aoEditar,
  aoExcluir
}: {
  linha: LinhaAba
  colunas: ColunaLayout[]
  ctx: Parameters<typeof valorDaColuna>[2]
  porId: Map<string, LancamentoConserva>
  fechadas: readonly MedicaoFechada[]
  ro: boolean
  aoEditar: (l: LancamentoConserva) => void
  aoExcluir: (l: LancamentoConserva) => void
}): ReactNode {
  const doBanco = linha.lancamentos
    .map((l) => porId.get(l.id))
    .filter((x): x is LancamentoConserva => !!x)
  const conferir = doBanco.map(motivoConferir).filter((x): x is string => !!x)
  const siga = doBanco.some((l) => l.alterado_siga)
  const trava = (l: LancamentoConserva): MedicaoFechada | null => medicaoQueTrava(l, fechadas)
  const travas = [...new Set(doBanco.map(trava).filter((m): m is MedicaoFechada => !!m))]
  const motivo = (l: LancamentoConserva, acao: 'alterá-lo' | 'excluí-lo'): string | undefined => {
    const m = trava(l)
    return m ? motivoTrava(m, l.data, acao) : undefined
  }
  const rotulo = (l: LancamentoConserva): string =>
    l.lado ? rotuloLado(l.lado, l.lado_rotulo ? { [l.lado]: l.lado_rotulo } : null) : 'lançamento'
  // serviço por contagem numa aba de extensão: a coluna de produção traz a quantidade, na unidade do serviço
  const contada = quantidadeContada(linha, ctx.layout)
  const unidade = (doBanco[0]?.unidade_plano ?? doBanco[0]?.unidade ?? 'un').trim() || 'un'
  const conteudo = (c: ColunaLayout): ReactNode => {
    if (c.campo === 'largura' && ctx.layout === 'area_lado') {
      const ws = larguraNaTela(linha)
      return ws.length ? (
        ws.map((w) => formatNumber(w, casasDoFormato(c.numFmt))).join(' / ')
      ) : (
        <span className="text-text-faint">—</span>
      )
    }
    if (c.campo === 'producao_km' && contada != null)
      return `${formatNumber(contada, casasDoFormato(c.numFmt))} ${unidade}`
    return celula(valorDaColuna(linha, c, ctx), c)
  }
  return (
    <tr className="border-b border-border last:border-b-0 hover:bg-bg-hover">
      {colunas.map((c, i) => (
        <Fragment key={i}>
          <td
            className={cn(
              'whitespace-nowrap px-2 py-1.5',
              c.numero ? 'text-right tabular' : 'text-left',
              c.campo === 'obs' && 'max-w-[18rem] truncate whitespace-normal'
            )}
          >
            {conteudo(c)}
          </td>
          {i === 0 ? (
            <td className="px-2 py-1.5">
              <span className="flex max-w-[9.5rem] flex-wrap gap-1">
                {conferir.length ? (
                  <Badge variant="warn" title={[...new Set(conferir)].join('. ')}>
                    Conferir
                  </Badge>
                ) : null}
                {siga ? (
                  <Badge
                    variant="danger"
                    title="O lançamento foi alterado no SIGA depois de enviado: confira"
                  >
                    Alterado no SIGA
                  </Badge>
                ) : null}
                {travas.map((m) => (
                  <Badge
                    key={m.id}
                    title={`Na medição nº ${m.numero} do contrato ${m.contrato_numero ?? ''}, que está fechada: reabra a medição para alterar`}
                  >
                    <Lock size={10} aria-hidden /> Medição nº {m.numero}
                  </Badge>
                ))}
              </span>
            </td>
          ) : null}
        </Fragment>
      ))}
      <td className="whitespace-nowrap px-2 py-1.5 text-right">
        {ro || doBanco.length === 0 ? null : doBanco.length === 1 ? (
          <>
            <IconButton
              size="sm"
              variant="accent"
              aria-label="Editar o lançamento"
              disabled={!!trava(doBanco[0]!)}
              title={motivo(doBanco[0]!, 'alterá-lo')}
              onClick={() => aoEditar(doBanco[0]!)}
            >
              <Pencil size={14} />
            </IconButton>
            <IconButton
              size="sm"
              variant="danger"
              aria-label="Excluir o lançamento"
              disabled={!!trava(doBanco[0]!)}
              title={motivo(doBanco[0]!, 'excluí-lo')}
              onClick={() => aoExcluir(doBanco[0]!)}
            >
              <Trash2 size={14} />
            </IconButton>
          </>
        ) : (
          <Dropdown
            align="end"
            trigger={
              <IconButton size="sm" aria-label={`Lançamentos desta linha (${doBanco.length})`}>
                <MoreHorizontal size={14} />
              </IconButton>
            }
          >
            <DropdownLabel>
              {contar(doBanco.length, 'lançamento', 'lançamentos')} nesta linha
            </DropdownLabel>
            {doBanco.map((l) => (
              <DropdownItem
                key={`e${l.id}`}
                disabled={!!trava(l)}
                title={motivo(l, 'alterá-lo')}
                onClick={() => aoEditar(l)}
              >
                Editar {rotulo(l)}
              </DropdownItem>
            ))}
            <DropdownSeparator />
            {doBanco.map((l) => (
              <DropdownItem
                key={`x${l.id}`}
                variant="danger"
                disabled={!!trava(l)}
                title={motivo(l, 'excluí-lo')}
                onClick={() => aoExcluir(l)}
              >
                Excluir {rotulo(l)}
              </DropdownItem>
            ))}
          </Dropdown>
        )}
      </td>
    </tr>
  )
}
