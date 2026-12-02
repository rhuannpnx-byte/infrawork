/**
 * Diário de obra (RDO): o mês em calendário ou lista (situação de cada dia, lançamentos, chuva e os dias pendentes,
 * como o alerta diario_pendente), o diário do dia escolhido e o PDF do período. Com a capacidade `diario_obra`, quem
 * planeja a obra vê também o sistema de diário de obra (vínculo, relatórios de lá e o envio).
 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookCheck, ChevronLeft, ChevronRight, FileDown } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EstadoConsulta } from '@/components/ui/estado'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { IconButton } from '@/components/ui/IconButton'
import { Segmentado } from '@/components/ui/segmentado'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'
import { useStatusDiarioObra } from '@/features/integracoes/diario-obra'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useEmpresaAtual } from '@/hooks/useEmpresaAtual'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import { useContratos } from '../../hooks'
import { rotulosDosContratos } from '../gerar-pdf'
import { useDiariosDoMes, useLancamentosDoMes } from '../hooks'
import {
  dataBR,
  diasComSituacao,
  hojeLocal,
  limitesDoMes,
  mesDoDia,
  nomeMes,
  resumoDoConector,
  resumoDoMes,
  somarMes
} from '../regras'
import { CalendarioMes, LegendaMes, ListaMes } from './CalendarioMes'
import { ConectorDiarioDialog } from './ConectorDiarioDialog'
import { EditorDiario } from './EditorDiario'
import { PdfPeriodoDialog } from './PdfPeriodoDialog'

type Vista = 'calendario' | 'lista'

const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

const VISTA_CHAVE = 'infrawork.diario.vista'
function vistaGuardada(): Vista {
  try {
    return localStorage.getItem(VISTA_CHAVE) === 'lista' ? 'lista' : 'calendario'
  } catch {
    return 'calendario'
  }
}

export function PaginaDiario(): ReactNode {
  const { obra } = useCurrentScope()
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const podePlanejar = role === 'god' || role === 'adm' || role === 'engenheiro'
  const podeMontar = podePlanejar || role === 'apoio'
  const capacidades = useCapacidadesDoEscopo()
  const comConector = !!capacidades?.diario_obra && podePlanejar
  const empresa = useEmpresaAtual()
  const confirm = useConfirm()

  const hoje = hojeLocal()
  const [mes, setMes] = useState(() => mesDoDia(hoje))
  const [dia, setDia] = useState<string | null>(hoje)
  const [vista, setVista] = useState<Vista>(vistaGuardada)
  const [dialogo, setDialogo] = useState<'conector' | 'periodo' | null>(null)
  const sujo = useRef(false)
  const aoSujo = useCallback((s: boolean) => {
    sujo.current = s
  }, [])

  const diarios = useDiariosDoMes(obra?.id, mes)
  const lancamentos = useLancamentosDoMes(obra?.id, mes, podeMontar)
  const contratosQ = useContratos(podeMontar ? obra?.id : null)
  const status = useStatusDiarioObra({ obraId: obra?.id }, comConector)

  const dias = useMemo(
    () => diasComSituacao(mes, diarios.data ?? [], lancamentos.data ?? new Map(), hoje),
    [mes, diarios.data, lancamentos.data, hoje]
  )
  const resumo = useMemo(() => resumoDoMes(dias), [dias])
  const datasAprovadas = useMemo(
    () => (diarios.data ?? []).filter((d) => d.situacao === 'aprovado').map((d) => d.data),
    [diarios.data]
  )
  const contratos = useMemo(() => rotulosDosContratos(contratosQ.data ?? []), [contratosQ.data])

  if (!obra) return null
  const obraDoDiario = { id: obra.id, codigo: obra.codigo, nome: obra.nome }

  /** Troca o dia (ou o mês) perguntando antes se há alteração por salvar. */
  const podeSair = async (): Promise<boolean> => {
    if (!sujo.current) return true
    return confirm({
      title: `Descartar as alterações de ${dia ? dataBR(dia) : 'hoje'}?`,
      description: 'O diário do dia tem alterações que ainda não foram salvas.',
      confirmLabel: 'Descartar',
      variant: 'danger'
    })
  }
  const escolher = async (d: string): Promise<void> => {
    if (d === dia) return
    if (!(await podeSair())) return
    sujo.current = false
    setDia(d)
    // na tela estreita o dia fica abaixo do mês: leva até ele
    if (!window.matchMedia('(min-width: 1280px)').matches)
      requestAnimationFrame(() =>
        document
          .querySelector('[data-diario-editor]')
          ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      )
  }
  const irMes = async (n: number): Promise<void> => {
    if (!(await podeSair())) return
    sujo.current = false
    const novo = somarMes(mes, n)
    setMes(novo)
    setDia(novo === mesDoDia(hoje) ? hoje : null)
  }
  const mudarVista = (v: Vista): void => {
    setVista(v)
    try {
      localStorage.setItem(VISTA_CHAVE, v)
    } catch {
      /* sem armazenamento: vale só nesta visita */
    }
  }

  const conector = resumoDoConector(status.data)
  const { de, ate } = limitesDoMes(mes)
  const mesFuturo = mes > mesDoDia(hoje)

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Diário de obra"
        subtitle="O relatório de cada dia: montado dos lançamentos, aprovado e impresso em PDF."
        actions={
          <>
            {comConector ? (
              <Button size="sm" variant="secondary" onClick={() => setDialogo('conector')}>
                <BookCheck size={12} /> Sistema de diário
                <Badge variant={conector.tom} className="ml-1">
                  {conector.texto}
                </Badge>
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" onClick={() => setDialogo('periodo')}>
              <FileDown size={12} /> PDF do período
            </Button>
          </>
        }
      />
      <div className="flex-1 overflow-auto p-5">
        <div className="grid gap-5 xl:grid-cols-[minmax(340px,400px)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3 xl:sticky xl:top-0 xl:self-start">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <IconButton aria-label="Mês anterior" onClick={() => void irMes(-1)}>
                  <ChevronLeft size={16} />
                </IconButton>
                <h2
                  className="min-w-[10.5rem] text-center text-base font-semibold text-text"
                  aria-live="polite"
                >
                  {maiuscula(nomeMes(mes))}
                </h2>
                <IconButton
                  aria-label="Próximo mês"
                  onClick={() => void irMes(1)}
                  disabled={mesFuturo || mes === mesDoDia(hoje)}
                  title={
                    mes === mesDoDia(hoje) ? 'Os próximos meses ainda não têm diário' : undefined
                  }
                >
                  <ChevronRight size={16} />
                </IconButton>
              </div>
              <Segmentado
                rotulo="Ver o mês em"
                tamanho="sm"
                valor={vista}
                aoMudar={mudarVista}
                opcoes={[
                  { valor: 'calendario', rotulo: 'Calendário' },
                  { valor: 'lista', rotulo: 'Lista' }
                ]}
              />
            </div>
            <FaixaIndicadores rotulo="Diários do mês" className="grid-cols-2">
              <Indicador
                rotulo="Aprovados"
                valor={<span className="tabular">{resumo.aprovados}</span>}
                tom={resumo.aprovados ? 'success' : 'neutro'}
                tamanho="sm"
                carregando={diarios.isLoading}
              />
              {podeMontar ? (
                <Indicador
                  rotulo="Em rascunho"
                  valor={<span className="tabular">{resumo.rascunhos}</span>}
                  tamanho="sm"
                  carregando={diarios.isLoading}
                />
              ) : null}
              {podeMontar ? (
                <>
                  <Indicador
                    rotulo="Pendentes"
                    titulo="Dias com lançamento e sem diário aprovado (antes de hoje)"
                    valor={<span className="tabular">{resumo.pendentes}</span>}
                    tom={resumo.pendentes ? 'warn' : 'neutro'}
                    tamanho="sm"
                    carregando={diarios.isLoading || lancamentos.isLoading}
                  />
                  <Indicador
                    rotulo="Dias com lançamento"
                    valor={<span className="tabular">{resumo.comLancamento}</span>}
                    tamanho="sm"
                    carregando={lancamentos.isLoading}
                  />
                </>
              ) : null}
            </FaixaIndicadores>
            <EstadoConsulta
              consulta={{
                isLoading: diarios.isLoading || (podeMontar && lancamentos.isLoading),
                error: diarios.error ?? lancamentos.error,
                refetch: () => {
                  void diarios.refetch()
                  void lancamentos.refetch()
                }
              }}
              oQue="os diários do mês"
            >
              {vista === 'calendario' ? (
                <CalendarioMes
                  mes={mes}
                  dias={dias}
                  selecionado={dia}
                  comLancamentos={podeMontar}
                  aoEscolher={(d) => void escolher(d)}
                />
              ) : (
                <ListaMes
                  dias={dias}
                  selecionado={dia}
                  comLancamentos={podeMontar}
                  aoEscolher={(d) => void escolher(d)}
                />
              )}
            </EstadoConsulta>
            <LegendaMes
              comLancamentos={podeMontar}
              comEnviados={dias.some((x) => x.situacao === 'enviado')}
            />
          </div>

          <div className={cn('min-w-0', !dia && 'flex items-start')}>
            {dia ? (
              <EditorDiario
                key={dia}
                obra={obraDoDiario}
                data={dia}
                empresaNome={empresa?.nome ?? null}
                contratos={contratos}
                datasAprovadasDoMes={mesDoDia(dia) === mes ? datasAprovadas : []}
                papeis={{ podePlanejar, podeMontar }}
                conector={{ habilitado: comConector, status: status.data }}
                aoSujo={aoSujo}
              />
            ) : (
              <p className="w-full rounded border border-dashed border-border-strong bg-bg-panel px-4 py-6 text-sm text-text-muted">
                Escolha um dia do mês para ver ou fazer o diário.
              </p>
            )}
          </div>
        </div>
      </div>

      {dialogo === 'conector' ? (
        <ConectorDiarioDialog
          obraId={obra.id}
          status={status.data}
          carregando={status.isLoading}
          erro={status.error}
          podeAbrirIntegracoes={role === 'god' || role === 'adm'}
          aoTentar={() => void status.refetch()}
          aoFechar={() => setDialogo(null)}
        />
      ) : null}
      {dialogo === 'periodo' ? (
        <PdfPeriodoDialog
          cab={{ empresa: empresa?.nome ?? null, obra: obraDoDiario, contratos }}
          inicial={{ de, ate: ate > hoje ? hoje : ate }}
          aprovadosNoMes={resumo.aprovados}
          lerDemandas={podeMontar}
          aoFechar={() => setDialogo(null)}
        />
      ) : null}
    </div>
  )
}
