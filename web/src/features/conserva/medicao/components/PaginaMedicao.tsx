/**
 * Medição (Conserva › Medição): por contrato, a lista das medições (número, período, situação, total, quem fechou e
 * a marca de alteração depois do fechamento) e o boletim da escolhida: o retrato do fechamento, na fechada; a conta da
 * hora, na aberta. Nova medição (período sugerido), mudar o período, fechar (com o retrato e a trava dos
 * lançamentos), reabrir (só a última fechada), excluir a aberta, e o boletim em planilha e em PDF.
 *
 * O cliente da obra lê só as medições fechadas, sem ações de gravação; a planilha dele sai sem as abas de memória
 * (ele não lê o cadastro das frentes, de que a regra do contrato do lançamento depende).
 *
 * Contrato medido por disponibilidade (0087): o boletim sai no desenho do cliente (grupos, extras, materiais e
 * rateios), a medição aberta tem a grade de presença do período e o boletim do cliente pode ser importado.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  ChevronDown,
  Download,
  FileUp,
  History,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Trash2
} from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownItem, DropdownLabel } from '@/components/ui/dropdown'
import { EstadoConsulta } from '@/components/ui/estado'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { dataBR, hojeLocalISO } from '@/lib/format/local-date'
import { fmtBRL } from '@/lib/money'
import { contar, rotuloMedicaoSituacao } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { usePermissao } from '@/hooks/usePermissao'
import { useAuthStore } from '@/stores/auth-store'
import type { MedicaoDisponibilidade, VwObraMedicao } from '@/types/conserva-medicao'
import { BoletimDisponibilidade } from '../../disponibilidade/components/BoletimDisponibilidade'
import { GradePresenca } from '../../disponibilidade/components/GradePresenca'
import { ImportarBmDialog } from '../../disponibilidade/components/ImportarBmDialog'
import { MateriaisPeriodo } from '../../disponibilidade/components/MateriaisPeriodo'
import { exportarBoletimDisponibilidade } from '../../disponibilidade/exportar'
import { useItensMedicao } from '../../disponibilidade/hooks'
import { useContratos, useFrentes } from '../../hooks'
import { baixarBoletimXlsx, imprimirBoletim, montarBoletim } from '../exportar'
import {
  useExcluirMedicao,
  useFecharMedicao,
  useMedicaoCalculada,
  useMedicoes,
  useReabrirMedicao
} from '../hooks'
import { periodoSugerido } from '../regras'
import { AlteracoesDialog, MedicaoDialog } from './DialogosMedicao'
import { TabelaBoletim } from './TabelaBoletim'

const br = (iso: string | null | undefined): string => dataBR(iso)
const dataHora = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'

export function PaginaMedicao(): ReactNode {
  const { obraId, obra } = useCurrentScope()
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const cliente = role === 'cliente'
  const podeGravar = usePermissao('acompanhamento').edita
  const motivoGravar = cliente
    ? 'O cliente da obra lê as medições fechadas'
    : podeGravar
      ? undefined
      : 'Só quem edita o orçamento da obra grava as medições'
  const contratos = useContratos(cliente ? null : obraId)
  const frentes = useFrentes(cliente ? null : obraId)
  const { data: trechos = [] } = useObraTrechos(obraId)
  const medicoes = useMedicoes(obraId)
  const confirm = useConfirm()
  const fechar = useFecharMedicao()
  const reabrir = useReabrirMedicao()
  const excluir = useExcluirMedicao()
  const [contratoEscolhido, setContrato] = useState<string | null>(null)
  const [medicaoEscolhida, setMedicao] = useState<string | null>(null)
  const [dialogo, setDialogo] = useState<'nova' | 'editar' | 'alteracoes' | 'importar' | null>(null)
  const [exportando, setExportando] = useState(false)

  // os contratos: os da obra; o cliente, que não lê o cadastro, vê os das medições fechadas
  const opcoesContrato = useMemo(() => {
    if (!cliente && contratos.data)
      return contratos.data.map((c) => ({
        id: c.id,
        numero: c.numero,
        nome: c.nome,
        cliente: c.cliente,
        vigencia_inicio: c.vigencia_inicio,
        vigencia_fim: c.vigencia_fim,
        ativo: c.ativo,
        forma_medicao: c.forma_medicao
      }))
    const m = new Map<
      string,
      {
        id: string
        numero: string
        nome: string | null
        cliente: string | null
        vigencia_inicio: string | null
        vigencia_fim: string | null
        ativo: boolean
        forma_medicao: 'producao' | 'disponibilidade'
      }
    >()
    for (const x of medicoes.data ?? [])
      if (!m.has(x.contrato_id))
        m.set(x.contrato_id, {
          id: x.contrato_id,
          numero: x.contrato_numero ?? '?',
          nome: x.contrato_nome,
          cliente: x.resumo?.contrato?.cliente ?? null,
          vigencia_inicio: null,
          vigencia_fim: null,
          ativo: true,
          forma_medicao: x.forma_medicao ?? 'producao'
        })
    return [...m.values()].sort((a, b) =>
      a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true })
    )
  }, [cliente, contratos.data, medicoes.data])
  const contrato =
    opcoesContrato.find((c) => c.id === contratoEscolhido) ??
    opcoesContrato.find((c) => c.ativo) ??
    opcoesContrato[0] ??
    null
  const doContrato = useMemo(
    () => (medicoes.data ?? []).filter((m) => m.contrato_id === contrato?.id),
    [medicoes.data, contrato?.id]
  )
  const sel: VwObraMedicao | null =
    doContrato.find((m) => m.id === medicaoEscolhida) ?? doContrato[0] ?? null
  const calculo = useMedicaoCalculada(
    obraId,
    contrato?.id,
    sel && sel.situacao === 'aberta' && !cliente
      ? { de: sel.periodo_inicio, ate: sel.periodo_fim }
      : null
  )
  const disp = contrato?.forma_medicao === 'disponibilidade'
  const itensMedicao = useItensMedicao(disp && !cliente ? contrato?.id : null)
  // a medição por disponibilidade: o retrato (fechada) ou a conta da hora (aberta)
  const medDisp = useMemo<MedicaoDisponibilidade | null>(() => {
    if (!disp || !sel) return null
    if (sel.situacao === 'fechada' && sel.resumo)
      return {
        ...(sel.resumo as unknown as MedicaoDisponibilidade),
        itens: (sel.itens ?? []) as unknown as MedicaoDisponibilidade['itens']
      }
    const c = calculo.data as unknown as MedicaoDisponibilidade | undefined
    return c?.forma === 'disponibilidade' ? c : null
  }, [disp, sel, calculo.data])
  const boletim = useMemo(
    () =>
      sel && !disp
        ? montarBoletim({
            obra: { codigo: obra?.codigo ?? null, nome: obra?.nome ?? 'Obra' },
            contrato,
            medicao: sel,
            calculo: calculo.data ?? null,
            periodo: { de: sel.periodo_inicio, ate: sel.periodo_fim }
          })
        : null,
    [sel, disp, calculo.data, obra?.codigo, obra?.nome, contrato]
  )
  const hoje = hojeLocalISO()
  const sugerido = periodoSugerido(doContrato, contrato?.vigencia_inicio ?? null, hoje)
  const abertaAntes = sel
    ? doContrato.find((m) => m.situacao === 'aberta' && m.periodo_inicio < sel.periodo_inicio)
    : null

  const fecharSel = async (): Promise<void> => {
    if (!sel || (!boletim && !medDisp)) return
    const ok = await confirm({
      title: `Fechar a medição nº ${sel.numero}?`,
      description: medDisp
        ? `Contrato ${contrato?.numero ?? ''}, de ${br(sel.periodo_inicio)} a ${br(sel.periodo_fim)}: ${fmtBRL(medDisp.totais.valor_periodo)} do contrato e ${fmtBRL(medDisp.totais.extra_periodo)} de extras e materiais.\nO retrato dos valores fica gravado. A presença e os materiais do período ficam travados até a medição ser reaberta.`
        : `Contrato ${contrato?.numero ?? ''}, de ${br(sel.periodo_inicio)} a ${br(sel.periodo_fim)}: ${fmtBRL(boletim!.totais.valor_periodo)} em ${contar(boletim!.totais.lancamentos_periodo, 'lançamento', 'lançamentos')}.\nO retrato dos valores fica gravado. Os lançamentos do contrato no período e os preços que a medição usou ficam travados até a medição ser reaberta.${boletim!.totais.itens_sem_preco ? `\n${contar(boletim!.totais.itens_sem_preco, 'serviço está', 'serviços estão')} sem preço: a quantidade entra, o valor não.` : ''}`,
      confirmLabel: 'Fechar a medição',
      variant: 'warn'
    })
    if (!ok) return
    try {
      await fechar.mutateAsync({ id: sel.id })
      toast.success(`Medição nº ${sel.numero} fechada.`)
    } catch (e) {
      toast.error(`Não foi possível fechar a medição. ${(e as Error).message}`)
    }
  }
  const reabrirSel = async (): Promise<void> => {
    if (!sel) return
    const ok = await confirm({
      title: `Reabrir a medição nº ${sel.numero}?`,
      description: disp
        ? 'A presença e os materiais do período voltam a poder ser mudados, e o boletim volta a ser calculado na hora. O retrato do último fechamento fica guardado até o próximo fechamento.'
        : 'Os lançamentos do período e os preços voltam a poder ser mudados, e o boletim volta a ser calculado na hora. O retrato do último fechamento fica guardado até o próximo fechamento.',
      confirmLabel: 'Reabrir',
      variant: 'warn'
    })
    if (!ok) return
    try {
      await reabrir.mutateAsync({ id: sel.id })
      toast.success(`Medição nº ${sel.numero} reaberta.`)
    } catch (e) {
      toast.error(`Não foi possível reabrir a medição. ${(e as Error).message}`)
    }
  }
  const excluirSel = async (): Promise<void> => {
    if (!sel) return
    const ok = await confirm({
      title: `Excluir a medição nº ${sel.numero}?`,
      description:
        'Só a medição sai; os lançamentos não mudam. O número não é reaproveitado se houver medições depois dela.',
      confirmLabel: 'Excluir',
      variant: 'danger'
    })
    if (!ok) return
    try {
      await excluir.mutateAsync({ id: sel.id })
      setMedicao(null)
      toast.success('Medição excluída.')
    } catch (e) {
      toast.error(`Não foi possível excluir a medição. ${(e as Error).message}`)
    }
  }
  const exportar = async (tipo: 'xlsx' | 'pdf'): Promise<void> => {
    if (!contrato || !obraId || !sel) return
    if (medDisp) {
      setExportando(true)
      try {
        const nome = await exportarBoletimDisponibilidade(tipo, {
          obra: { codigo: obra?.codigo ?? null, nome: obra?.nome ?? 'Obra' },
          numero: sel.numero,
          situacao: sel.situacao,
          fechadaEm: sel.fechada_em,
          medicao: medDisp
        })
        if (nome) toast.success(`Boletim gerado: ${nome}`)
      } catch (e) {
        toast.error(`Não foi possível gerar o boletim. ${(e as Error).message}`)
      } finally {
        setExportando(false)
      }
      return
    }
    if (!boletim) return
    setExportando(true)
    try {
      if (tipo === 'pdf') await imprimirBoletim(boletim)
      else {
        const nome = await baixarBoletimXlsx(
          boletim,
          cliente || !frentes.data
            ? null
            : {
                obraId,
                contratoId: contrato.id,
                vigencia: { inicio: contrato.vigencia_inicio, fim: contrato.vigencia_fim },
                frentes: frentes.data,
                locais: trechos.map((t) => ({
                  id: t.id,
                  unidade_espaco_padrao: t.unidade_espaco_padrao,
                  unidade_custom_divisor_m: t.unidade_custom_divisor_m,
                  marcador_valor_inicial: Number(t.marcador_valor_inicial ?? 0),
                  geometry_sentido: t.geometry_sentido,
                  comprimento_m: t.comprimento_m == null ? null : Number(t.comprimento_m)
                }))
              }
        )
        toast.success(`Boletim gerado: ${nome}`)
      }
    } catch (e) {
      toast.error(`Não foi possível gerar o boletim. ${(e as Error).message}`)
    } finally {
      setExportando(false)
    }
  }

  const ocupado = fechar.isPending || reabrir.isPending || excluir.isPending
  const carregandoContratos = cliente ? medicoes.isLoading : contratos.isLoading
  if (!carregandoContratos && !opcoesContrato.length)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Medição" />
        <EmptyState
          icon="receipt-text"
          title={cliente ? 'Nenhuma medição fechada' : 'Nenhum contrato'}
          description={
            cliente
              ? 'As medições aparecem aqui depois de fechadas pela equipe da obra.'
              : 'A medição é por contrato: cadastre os contratos e os preços em Conserva › Cadastro.'
          }
        />
      </div>
    )

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Medição"
        subtitle={
          cliente
            ? 'As medições fechadas do contrato, com o boletim por serviço.'
            : disp
              ? 'Boletim do contrato por período: a presença de cada equipe, o valor do contrato, os extras e os rateios.'
              : 'Boletim do contrato por período: quantidade, preço vigente e valor de cada serviço.'
        }
        actions={
          <>
            <Dropdown
              align="end"
              trigger={
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={(!boletim && !medDisp) || exportando}
                >
                  <Download size={12} /> {exportando ? 'Gerando…' : 'Boletim'}{' '}
                  <ChevronDown size={12} />
                </Button>
              }
            >
              <DropdownLabel>
                {sel ? `Medição nº ${sel.numero} do contrato ${contrato?.numero ?? ''}` : 'Boletim'}
              </DropdownLabel>
              <DropdownItem onClick={() => void exportar('xlsx')}>Planilha (.xlsx)</DropdownItem>
              <DropdownItem onClick={() => void exportar('pdf')}>PDF (imprimir)</DropdownItem>
            </Dropdown>
            {!cliente && disp ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={!podeGravar || !contrato}
                title={motivoGravar}
                onClick={() => setDialogo('importar')}
              >
                <FileUp size={12} /> Importar boletim
              </Button>
            ) : null}
            {!cliente ? (
              <Button
                size="sm"
                disabled={!podeGravar || !contrato}
                title={motivoGravar}
                onClick={() => setDialogo('nova')}
              >
                <Plus size={12} /> Nova medição
              </Button>
            ) : null}
          </>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5">
        {opcoesContrato.length > 1 ? (
          <label className="flex w-fit flex-col gap-1 text-sm font-medium text-text">
            Contrato
            <Select
              value={contrato?.id ?? ''}
              onChange={(e) => {
                setContrato(e.target.value)
                setMedicao(null)
              }}
              className="w-64"
            >
              {opcoesContrato.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.numero}
                  {c.nome ? ` · ${c.nome}` : ''}
                </option>
              ))}
            </Select>
          </label>
        ) : null}

        <Secao
          titulo={`Medições do contrato ${contrato?.numero ?? ''}`}
          nota={cliente ? 'só as fechadas' : undefined}
          semRecuo
        >
          <EstadoConsulta
            consulta={medicoes}
            oQue="as medições"
            vazio={doContrato.length === 0}
            textoVazio={
              cliente
                ? 'Nenhuma medição fechada neste contrato.'
                : 'Nenhuma medição neste contrato. Crie a primeira pelo botão Nova medição.'
            }
            className="px-4 pb-4"
          >
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label="Tabela das medições do contrato"
            >
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                    <th className="px-4 py-2 font-semibold">Nº</th>
                    <th className="px-2 py-2 font-semibold">Período</th>
                    <th className="px-2 py-2 font-semibold">Situação</th>
                    <th className="px-2 py-2 text-right font-semibold">Total</th>
                    <th className="px-2 py-2 font-semibold">Fechamento</th>
                    <th className="px-2 py-2 font-semibold">Observação</th>
                  </tr>
                </thead>
                <tbody>
                  {doContrato.map((m) => {
                    const ativa = m.id === sel?.id
                    return (
                      <tr
                        key={m.id}
                        className={cn(
                          'border-b border-border last:border-b-0',
                          ativa ? 'bg-bg-active' : 'hover:bg-bg-hover'
                        )}
                      >
                        <td className="px-4 py-1.5">
                          <button
                            type="button"
                            aria-pressed={ativa}
                            aria-label={`Ver o boletim da medição nº ${m.numero}`}
                            onClick={() => setMedicao(m.id)}
                            className="whitespace-nowrap rounded font-semibold tabular text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            nº {m.numero}
                          </button>
                        </td>
                        <td className="px-2 py-1.5 tabular">
                          {br(m.periodo_inicio)} a {br(m.periodo_fim)}
                        </td>
                        <td className="px-2 py-1.5">
                          <span className="flex flex-wrap gap-1">
                            <Badge variant={m.situacao === 'fechada' ? 'success' : 'default'}>
                              {rotuloMedicaoSituacao(m.situacao)}
                            </Badge>
                            {m.situacao === 'aberta' && m.fechada_em ? (
                              <Badge variant="warn">Reaberta</Badge>
                            ) : null}
                            {m.alterada_depois_do_fechamento ? (
                              <Badge
                                variant="danger"
                                title="A leitura do sistema externo mudou lançamentos do período depois do fechamento"
                              >
                                Alterada depois do fechamento
                              </Badge>
                            ) : null}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {m.situacao === 'fechada' ? (
                            fmtBRL(m.total ?? 0)
                          ) : (
                            <span className="text-text-muted">calculado ao abrir</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-text-muted">
                          {m.fechada_em
                            ? `${dataHora(m.fechada_em)}${m.fechada_por_nome ? ` · ${m.fechada_por_nome}` : ''}`
                            : '—'}
                        </td>
                        <td
                          className="max-w-[16rem] truncate px-2 py-1.5 text-text-muted"
                          title={m.obs ?? undefined}
                        >
                          {m.obs ?? '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </EstadoConsulta>
        </Secao>

        {sel ? (
          <Secao
            titulo={`Boletim da medição nº ${sel.numero}`}
            nota={`${br(sel.periodo_inicio)} a ${br(sel.periodo_fim)} · ${sel.situacao === 'fechada' ? `fechada em ${dataHora(sel.fechada_em)}${sel.fechada_por_nome ? ` por ${sel.fechada_por_nome}` : ''}` : 'aberta: calculado agora'}`}
            semRecuo
            acoes={
              cliente ? undefined : (
                <div className="flex flex-wrap gap-2">
                  {sel.situacao === 'aberta' ? (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!podeGravar || ocupado}
                        title={motivoGravar}
                        onClick={() => setDialogo('editar')}
                      >
                        <Pencil size={12} /> Período
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!podeGravar || ocupado}
                        title={motivoGravar}
                        onClick={() => void excluirSel()}
                      >
                        <Trash2 size={12} /> Excluir
                      </Button>
                      <Button
                        size="sm"
                        disabled={
                          !podeGravar ||
                          ocupado ||
                          (!boletim && !medDisp) ||
                          sel.periodo_fim > hoje ||
                          !!abertaAntes
                        }
                        title={
                          motivoGravar ??
                          (sel.periodo_fim > hoje
                            ? `A medição vai até ${br(sel.periodo_fim)}: feche-a a partir desse dia`
                            : abertaAntes
                              ? `Feche antes a medição nº ${abertaAntes.numero}, que vem antes desta`
                              : undefined)
                        }
                        onClick={() => void fecharSel()}
                      >
                        <Lock size={12} /> Fechar
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!podeGravar || ocupado || !sel.pode_reabrir}
                      title={
                        motivoGravar ??
                        (!sel.pode_reabrir
                          ? 'Só a última medição fechada do contrato é reaberta'
                          : undefined)
                      }
                      onClick={() => void reabrirSel()}
                    >
                      <LockOpen size={12} /> Reabrir
                    </Button>
                  )}
                </div>
              )
            }
          >
            <div className="space-y-3 px-4 pb-4">
              {sel.alterada_depois_do_fechamento ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
                >
                  <span>
                    A leitura do sistema externo mudou{' '}
                    {contar(sel.alteracoes_qtd, 'lançamento', 'lançamentos')} do período depois do
                    fechamento (a última em {dataHora(sel.alterada_em)}). O boletim é o do
                    fechamento.
                  </span>
                  <Button size="sm" variant="secondary" onClick={() => setDialogo('alteracoes')}>
                    <History size={12} /> Ver as alterações
                  </Button>
                </div>
              ) : null}
              {sel.situacao === 'aberta' && sel.fechada_em ? (
                <p className="text-sm text-warn">
                  Reaberta: o último fechamento foi em {dataHora(sel.fechada_em)}. Os valores abaixo
                  são calculados agora.
                </p>
              ) : null}
              <EstadoConsulta
                consulta={sel.situacao === 'fechada' ? { isLoading: false, error: null } : calculo}
                oQue="o boletim"
                vazio={!boletim && !medDisp}
                textoVazio="O boletim desta medição não está disponível."
              >
                {medDisp ? <BoletimDisponibilidade m={medDisp} /> : null}
                {boletim ? (
                  <div className="space-y-3">
                    <FaixaIndicadores rotulo="Valores da medição">
                      <Indicador
                        rotulo="Valor do período"
                        valor={fmtBRL(boletim.totais.valor_periodo)}
                        tamanho="sm"
                      />
                      <Indicador
                        rotulo="Anterior"
                        valor={fmtBRL(boletim.totais.valor_anterior)}
                        tamanho="sm"
                      />
                      <Indicador
                        rotulo="Acumulado"
                        valor={fmtBRL(boletim.totais.valor_acumulado)}
                        tamanho="sm"
                      />
                      <Indicador
                        rotulo="Lançamentos no período"
                        valor={boletim.totais.lancamentos_periodo.toLocaleString('pt-BR')}
                        tamanho="sm"
                      />
                      <Indicador
                        rotulo="Serviços sem preço"
                        valor={boletim.totais.itens_sem_preco.toLocaleString('pt-BR')}
                        tom={boletim.totais.itens_sem_preco ? 'warn' : 'neutro'}
                        tamanho="sm"
                      />
                    </FaixaIndicadores>
                    <TabelaBoletim itens={boletim.itens} totais={boletim.totais} />
                    {boletim.avisos.length ? (
                      <ul className="space-y-1 text-sm text-warn">
                        {boletim.avisos.map((a, i) => (
                          <li key={i}>{a}</li>
                        ))}
                      </ul>
                    ) : null}
                    <p className="text-xs text-text-muted">
                      Cada lançamento usa o preço vigente na sua data. A quantidade fica na unidade
                      de cada serviço; só os valores (R$) somam entre serviços.{' '}
                      {boletim.calculado_em
                        ? `Calculado em ${dataHora(boletim.calculado_em)}.`
                        : ''}
                    </p>
                  </div>
                ) : null}
              </EstadoConsulta>
            </div>
          </Secao>
        ) : null}

        {sel && disp && !cliente && contrato ? (
          <Secao
            titulo="Presença do período"
            nota={
              sel.situacao === 'fechada'
                ? 'medição fechada: só leitura'
                : 'quantos de cada item estavam à disposição em cada dia'
            }
            semRecuo
          >
            <EstadoConsulta
              consulta={itensMedicao}
              oQue="os itens do contrato"
              vazio={false}
              className="px-4 pb-4"
            >
              <GradePresenca
                contratoId={contrato.id}
                periodo={{ de: sel.periodo_inicio, ate: sel.periodo_fim }}
                dias={medDisp?.dias ?? []}
                diasUteis={medDisp?.dias_uteis ?? 0}
                grupos={itensMedicao.data ?? []}
                editavel={podeGravar && sel.situacao === 'aberta'}
                motivo={
                  motivoGravar ??
                  (sel.situacao === 'fechada'
                    ? 'A medição está fechada: reabra para mudar a presença'
                    : undefined)
                }
              />
            </EstadoConsulta>
          </Secao>
        ) : null}

        {sel && disp && !cliente && contrato && sel.situacao === 'aberta' && medDisp ? (
          <Secao
            titulo="Materiais do período"
            nota="cobrados fora do contrato, pelo custo com o BDI"
            semRecuo
          >
            <MateriaisPeriodo
              contratoId={contrato.id}
              periodo={{ de: sel.periodo_inicio, ate: sel.periodo_fim }}
              materiais={medDisp.materiais}
              bdi={Number(medDisp.contrato.bdi_materiais ?? 0)}
              editavel={podeGravar}
              motivo={motivoGravar}
            />
          </Secao>
        ) : null}
      </div>

      {dialogo === 'nova' && obraId && contrato ? (
        <MedicaoDialog
          obraId={obraId}
          contrato={contrato}
          medicao={null}
          sugerido={sugerido}
          disponibilidade={disp}
          onClose={() => setDialogo(null)}
          aoSalvar={setMedicao}
        />
      ) : null}
      {dialogo === 'editar' && obraId && contrato && sel ? (
        <MedicaoDialog
          obraId={obraId}
          contrato={contrato}
          medicao={sel}
          sugerido={sugerido}
          disponibilidade={disp}
          onClose={() => setDialogo(null)}
          aoSalvar={setMedicao}
        />
      ) : null}
      {dialogo === 'importar' && contrato && obraId ? (
        <ImportarBmDialog
          obraId={obraId}
          contrato={{
            id: contrato.id,
            numero: contrato.numero,
            nome: contrato.nome,
            vigencia_inicio: contrato.vigencia_inicio,
            vigencia_fim: contrato.vigencia_fim
          }}
          temFechadas={doContrato.some((m) => m.situacao === 'fechada')}
          open
          onOpenChange={(v) => !v && setDialogo(null)}
          aoImportar={(id) => id && setMedicao(id)}
        />
      ) : null}
      {dialogo === 'alteracoes' && sel ? (
        <AlteracoesDialog
          medicao={sel}
          itens={boletim?.itens ?? []}
          onClose={() => setDialogo(null)}
        />
      ) : null}
    </div>
  )
}
