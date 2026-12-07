/**
 * Envio ao sistema de diário de obra (capacidade `diario_obra`): o mês com a situação de cada dia e, do dia escolhido,
 * o relatório como vai ficar lá (RelatorioDoApp). Quem planeja a obra confere e aprova: o InfraWork salva e aprova o
 * diário do dia (se ainda não estiver aprovado) e grava o relatório na obra ligada lá. Reenviar atualiza o mesmo
 * relatório; se o dia já tem relatório lá feito por outro caminho, a tela pergunta se completa esse ou cria outro.
 * Foto do dia que não está no diário não vai: a tela avisa e inclui no diário com um clique. Muitas fotos sobem em
 * rodadas (a função tem tempo limitado): a tela continua sozinha até subir todas.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { BookCheck, ImageOff, ImagePlus, NotebookPen, Send } from 'lucide-react'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Carregando, EstadoConsulta, ErroConsulta, Vazio } from '@/components/ui/estado'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import {
  relatorioExistente,
  useAcaoDiarioObra,
  usePreviaDiarioObra,
  useStatusDiarioObra
} from '@/features/integracoes/diario-obra'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import type { DiarioPreviaApp } from '@/types/diario'
import { useAprovacaoDiario, useDiariosDoMes, useLancamentosDoMes, useSalvarDiario } from '../hooks'
import { urlsAssinadas } from '../imagens'
import {
  dataBR,
  diasComSituacao,
  frasePorTentativa,
  hojeLocal,
  LIMITE_FOTOS_DIARIO,
  mesDoDia,
  resumoDoConector,
  somarMes,
  type Dia
} from '../regras'
import { CalendarioMes, LegendaMes, NavegacaoMes } from './CalendarioMes'
import { ConectorDiarioDialog } from './ConectorDiarioDialog'
import { RelatorioDoApp } from './RelatorioDoApp'

/**
 * O dia que a tela abre: o último aprovado e ainda não enviado do mês; sem ele, o último com diário em rascunho ou
 * com lançamento sem diário; sem nenhum, hoje (no mês de hoje).
 */
function diaSugerido(dias: readonly Dia[], hoje: string, mes: string): string | null {
  const ultimo = (f: (d: Dia) => boolean): string | null =>
    dias.filter((d) => !d.futuro && f(d)).at(-1)?.data ?? null
  return (
    ultimo((d) => d.situacao === 'aprovado') ??
    ultimo(
      (d) => d.situacao === 'rascunho' || (d.situacao === 'sem_diario' && d.lancamentos > 0)
    ) ??
    (mesDoDia(hoje) === mes ? hoje : null)
  )
}

export function PaginaEnvioDiario(): ReactNode {
  const { obra } = useCurrentScope()
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const hoje = hojeLocal()
  const [mes, setMes] = useState(() => mesDoDia(hoje))
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const [conectorAberto, setConectorAberto] = useState(false)

  const status = useStatusDiarioObra({ obraId: obra?.id })
  const ligada = !!status.data?.conectada && !!status.data.vinculo?.ativo
  const diarios = useDiariosDoMes(obra?.id, mes)
  const lancamentos = useLancamentosDoMes(obra?.id, mes, true)
  const dias = useMemo(
    () => diasComSituacao(mes, diarios.data ?? [], lancamentos.data ?? new Map(), hoje),
    [mes, diarios.data, lancamentos.data, hoje]
  )
  const dia = escolhido ?? (diarios.isLoading ? null : diaSugerido(dias, hoje, mes))
  const previa = usePreviaDiarioObra(obra?.id, dia, ligada)

  if (!obra) return null
  const conector = resumoDoConector(status.data)
  const prontos = dias.filter((d) => d.situacao === 'aprovado').length
  const enviados = dias.filter((d) => d.situacao === 'enviado').length
  const semEnvio = dias.filter(
    (d) =>
      !d.futuro && (d.situacao === 'rascunho' || (d.situacao === 'sem_diario' && d.lancamentos > 0))
  ).length

  const escolher = (d: string): void => {
    setEscolhido(d)
    if (!window.matchMedia('(min-width: 1280px)').matches)
      requestAnimationFrame(() =>
        document
          .querySelector('[data-envio-dia]')
          ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      )
  }
  const irMes = (n: number): void => {
    const novo = somarMes(mes, n)
    setMes(novo)
    setEscolhido(null)
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Envio ao diário"
        subtitle="O relatório de cada dia como vai ao sistema de diário de obra: confira e aprove para gravar lá."
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => setConectorAberto(true)}>
              <BookCheck size={12} /> Sistema de diário
              <Badge variant={conector.tom} className="ml-1">
                {conector.texto}
              </Badge>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigateActiveTab('/acompanhamento/conserva/diario')}
            >
              <NotebookPen size={12} /> Diário da obra
            </Button>
          </>
        }
      />
      <div className="flex-1 overflow-auto p-5">
        <div className="grid gap-5 xl:grid-cols-[minmax(340px,400px)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3 xl:sticky xl:top-0 xl:self-start">
            <NavegacaoMes mes={mes} hoje={hoje} aoIr={irMes} />
            <FaixaIndicadores rotulo="Envio do mês" className="grid-cols-3">
              <Indicador
                rotulo="Prontos"
                titulo="Diários aprovados que ainda não foram ao sistema de diário"
                valor={<span className="tabular">{prontos}</span>}
                tom={prontos ? 'warn' : 'neutro'}
                tamanho="sm"
                carregando={diarios.isLoading}
              />
              <Indicador
                rotulo="Enviados"
                valor={<span className="tabular">{enviados}</span>}
                tom={enviados ? 'success' : 'neutro'}
                tamanho="sm"
                carregando={diarios.isLoading}
              />
              <Indicador
                rotulo="A aprovar"
                titulo="Dias com lançamento ou diário em rascunho, ainda sem aprovação"
                valor={<span className="tabular">{semEnvio}</span>}
                tamanho="sm"
                carregando={diarios.isLoading || lancamentos.isLoading}
              />
            </FaixaIndicadores>
            <EstadoConsulta
              consulta={{
                isLoading: diarios.isLoading || lancamentos.isLoading,
                error: diarios.error ?? lancamentos.error,
                refetch: () => {
                  void diarios.refetch()
                  void lancamentos.refetch()
                }
              }}
              oQue="os diários do mês"
            >
              <CalendarioMes
                mes={mes}
                dias={dias}
                selecionado={dia}
                comLancamentos
                aoEscolher={escolher}
              />
            </EstadoConsulta>
            <LegendaMes comLancamentos comEnviados={enviados > 0} />
          </div>

          <div className="min-w-0" data-envio-dia>
            {status.isLoading ? (
              <Carregando texto="Conferindo o sistema de diário…" />
            ) : status.error ? (
              <ErroConsulta
                erro={status.error}
                oQue="a situação do sistema de diário"
                aoTentar={() => void status.refetch()}
              />
            ) : !status.data?.conectada ? (
              <Vazio
                className="rounded border border-dashed border-border-strong bg-bg-panel px-4"
                acao={
                  role === 'god' || role === 'adm' ? (
                    <Button size="sm" onClick={() => navigateActiveTab('/gerencial/integracoes')}>
                      Abrir Integrações
                    </Button>
                  ) : null
                }
              >
                A empresa ainda não conectou a conta do sistema de diário de obra. Quem administra a
                empresa conecta em Gerencial › Integrações, com o e-mail e a senha de lá.
              </Vazio>
            ) : !status.data.vinculo?.ativo ? (
              <Vazio
                className="rounded border border-dashed border-border-strong bg-bg-panel px-4"
                acao={
                  <Button size="sm" onClick={() => setConectorAberto(true)}>
                    Ligar a obra
                  </Button>
                }
              >
                Esta obra ainda não está ligada a uma obra do sistema de diário. Escolha a empresa e
                a obra de lá que recebem os relatórios.
              </Vazio>
            ) : !dia ? (
              <Vazio className="rounded border border-dashed border-border-strong bg-bg-panel px-4">
                Escolha um dia do mês para ver o relatório que vai ao sistema de diário.
              </Vazio>
            ) : (
              <EstadoConsulta consulta={previa} oQue="o relatório do dia">
                {previa.data ? (
                  <EnvioDoDia
                    key={dia}
                    obraId={obra.id}
                    previa={previa.data}
                    aoEnviar={setEscolhido}
                  />
                ) : null}
              </EstadoConsulta>
            )}
          </div>
        </div>
      </div>

      {conectorAberto ? (
        <ConectorDiarioDialog
          obraId={obra.id}
          status={status.data}
          carregando={status.isLoading}
          erro={status.error}
          podeAbrirIntegracoes={role === 'god' || role === 'adm'}
          aoTentar={() => void status.refetch()}
          aoFechar={() => setConectorAberto(false)}
        />
      ) : null}
    </div>
  )
}

/** O que impede o envio do dia (ou null). */
function motivoSemEnvio(p: DiarioPreviaApp): string | null {
  if (!p.externo) return 'Não foi possível ler o sistema de diário: veja o aviso acima.'
  if (p.data > hojeLocal()) return 'Dia futuro: o diário ainda não pode ser enviado.'
  const r = p.relatorio
  if (!p.diario && !r.atividades.length)
    return 'O dia não tem lançamento nem diário salvo: faça o diário do dia no Diário da obra antes.'
  const jaCriado =
    p.externo.relatorios_do_dia.some((x) => x.deste_diario) || !!p.diario?.externo?.id
  if (!jaCriado && !p.externo.modelo && !p.externo.relatorios_do_dia.length)
    return 'A obra de lá não tem modelo de relatório: escolha um modelo para ela no sistema de diário.'
  return null
}

function EnvioDoDia({
  obraId,
  previa,
  aoEnviar
}: {
  obraId: string
  previa: DiarioPreviaApp
  /** fixa o dia na tela (o sugerido muda quando a lista do mês recarrega depois do envio) */
  aoEnviar: (dia: string) => void
}): ReactNode {
  const acao = useAcaoDiarioObra()
  const confirm = useConfirm()
  // o servidor recusou porque o dia já tem relatório lá (corrida com quem lançou lá no meio tempo)
  const [recusaExistente, setRecusaExistente] = useState<string | null>(null)
  // as fotos que faltam subir enquanto o envio continua em rodadas
  const [faltam, setFaltam] = useState<number | null>(null)

  const d = previa.diario
  const aprovado = d?.situacao === 'aprovado'
  const jaEnviado = !!d?.externo?.id
  const doDia = previa.externo?.relatorios_do_dia ?? []
  const deste = doDia.find((r) => r.deste_diario)
  const outros = doDia.filter((r) => !r.deste_diario)
  // o dia já tem relatório lá feito por outro caminho e este diário ainda não criou o seu
  const perguntarExistente = (!deste && !jaEnviado && outros.length > 0) || !!recusaExistente
  const motivo = motivoSemEnvio(previa)
  const tentativa = frasePorTentativa(d?.externo)
  const ocupado = acao.isPending

  const enviar = async (existente?: 'usar' | 'novo'): Promise<void> => {
    if (!aprovado) {
      const ok = await confirm({
        title: `Aprovar o diário de ${dataBR(previa.data)} e enviar?`,
        description: d
          ? 'O diário do dia está em rascunho: ele é aprovado como está e gravado no sistema de diário.'
          : 'O dia ainda não tem diário: o relatório que aparece aqui (montado dos lançamentos) é salvo como o diário do dia, aprovado e gravado no sistema de diário.',
        confirmLabel: 'Aprovar e enviar'
      })
      if (!ok) return
    }
    setRecusaExistente(null)
    aoEnviar(previa.data)
    try {
      let r = await acao.mutateAsync({
        acao: 'enviar',
        obra_id: obraId,
        ...(d ? { diario_id: d.id } : { data: previa.data }),
        ...(aprovado ? {} : { aprovar: true }),
        ...(existente ? { existente } : {})
      })
      // muitas fotos sobem em rodadas: continua enquanto a rodada anterior avançou
      for (let rodada = 0; (r.fotos_pendentes ?? 0) > 0 && rodada < 50; rodada++) {
        const antes = r.fotos_pendentes ?? 0
        setFaltam(antes)
        r = await acao.mutateAsync({
          acao: 'enviar',
          obra_id: obraId,
          data: previa.data,
          continuar: true
        })
        if ((r.fotos_pendentes ?? 0) >= antes) break
      }
      setFaltam(null)
      const n = r.externo?.numero
      const relatorio = n != null && n !== '' ? ` (relatório nº ${String(n)})` : ''
      const pendentes = r.fotos_pendentes ?? 0
      if (pendentes > 0)
        toast.warning(
          `Diário de ${dataBR(previa.data)} gravado no sistema de diário${relatorio}, mas ${pendentes === 1 ? 'falta 1 foto' : `faltam ${pendentes} fotos`}: envie de novo para completar.`
        )
      else
        toast.success(
          `Diário de ${dataBR(previa.data)} gravado no sistema de diário${relatorio}${
            r.fotos_enviadas ? `, com ${contar(r.fotos_enviadas, 'foto', 'fotos')}` : ''
          }.`
        )
    } catch (e) {
      setFaltam(null)
      if (relatorioExistente(e)) {
        setRecusaExistente(e.message)
        return
      }
      toast.error(`O envio não foi aceito. ${(e as Error).message}`)
    }
  }

  const rotuloOutros = outros
    .map((r) => (r.numero != null && r.numero !== '' ? `nº ${String(r.numero)}` : 'sem número'))
    .join(', ')
  const rotuloEnvio =
    jaEnviado || deste
      ? 'Enviar de novo'
      : aprovado
        ? 'Enviar ao sistema de diário'
        : 'Aprovar e enviar'

  return (
    <div className="space-y-4">
      <Secao
        titulo={`Envio de ${dataBR(previa.data)}`}
        nota={
          previa.externo
            ? `para ${previa.externo.obra.nome ?? previa.externo.obra.id}${
                previa.externo.empresa.nome ? ` · ${previa.externo.empresa.nome}` : ''
              }`
            : undefined
        }
        acoes={
          perguntarExistente ? null : (
            <Button
              size="sm"
              disabled={ocupado || !!motivo}
              title={motivo ?? undefined}
              onClick={() => void enviar()}
            >
              <Send size={12} />{' '}
              {ocupado ? (faltam ? `Enviando as fotos… faltam ${faltam}` : 'Enviando…') : rotuloEnvio}
            </Button>
          )
        }
      >
        <div className="space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2 text-text-muted">
            <Badge variant={aprovado ? 'success' : d ? 'accent' : 'outline'}>
              {aprovado
                ? jaEnviado
                  ? 'Aprovado e enviado'
                  : 'Aprovado'
                : d
                  ? 'Rascunho'
                  : 'Sem diário salvo'}
            </Badge>
            {previa.origem === 'proposta'
              ? 'O relatório abaixo é a proposta montada dos lançamentos do dia.'
              : aprovado
                ? 'O relatório abaixo é o diário aprovado do dia.'
                : 'O relatório abaixo é o diário do dia em rascunho; o envio aprova antes.'}
          </p>
          {tentativa ? (
            <p
              className={cn(
                tentativa.tom === 'danger'
                  ? 'text-danger'
                  : tentativa.tom === 'warn'
                    ? 'text-warn'
                    : 'text-success'
              )}
            >
              {tentativa.texto}
            </p>
          ) : null}
          {previa.avisos.length ? (
            <ul
              className="space-y-1 rounded border border-warn/40 bg-warn/10 px-3 py-2 text-text"
              aria-label="Avisos"
            >
              {previa.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : null}
          {previa.fotos_fora.length && d ? (
            <FotosForaDoDiario obraId={obraId} previa={previa} diario={d} ocupado={ocupado} />
          ) : null}
          {previa.fora_do_modelo.length ? (
            <p className="rounded border border-warn/40 bg-warn/10 px-3 py-2 text-text">
              O modelo de relatório da obra de lá ({previa.externo?.modelo?.descricao ?? 'sem nome'}
              ) não tem {previa.fora_do_modelo.join(', ')}: o envio grava, mas lá essas seções não
              aparecem no relatório.
            </p>
          ) : null}
          {perguntarExistente ? (
            <div
              className="space-y-2 rounded border border-accent-line bg-accent-glow px-3 py-2"
              role="group"
              aria-label="O dia já tem relatório no sistema de diário"
            >
              <p className="text-text">
                {recusaExistente ??
                  `O dia já tem ${outros.length === 1 ? 'o relatório' : 'os relatórios'} ${rotuloOutros} no sistema de diário, feito${outros.length === 1 ? '' : 's'} por outro caminho.`}{' '}
                Completar grava nele as atividades, as ocorrências, os comentários e as fotos deste
                diário e troca o horário, o clima, a mão de obra e os equipamentos pelos daqui.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={ocupado || !!motivo}
                  title={motivo ?? undefined}
                  onClick={() => void enviar('usar')}
                >
                  <Send size={12} />{' '}
                  {ocupado
                    ? 'Enviando…'
                    : `Completar o relatório ${outros[0]?.numero != null ? `nº ${String(outros[0].numero)}` : 'de lá'}`}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={ocupado || !!motivo}
                  title={motivo ?? undefined}
                  onClick={() => void enviar('novo')}
                >
                  Criar outro relatório no dia
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </Secao>
      <RelatorioDoApp previa={previa} />
    </div>
  )
}

/**
 * As fotos do dia que não estão no diário (tiradas ou sincronizadas depois de salvo, ou tiradas dele): não vão ao
 * sistema de diário. Incluir põe todas no fim do diário com a legenda sugerida; o diário aprovado é reaberto e
 * aprovado de novo (com a sessão de quem pediu: as regras do banco valem).
 */
function FotosForaDoDiario({
  obraId,
  previa,
  diario,
  ocupado
}: {
  obraId: string
  previa: DiarioPreviaApp
  diario: NonNullable<DiarioPreviaApp['diario']>
  /** o envio está em andamento */
  ocupado: boolean
}): ReactNode {
  const qc = useQueryClient()
  const confirm = useConfirm()
  const salvar = useSalvarDiario()
  const aprovacao = useAprovacaoDiario()
  const fora = previa.fotos_fora
  const vao = fora.slice(0, Math.max(0, LIMITE_FOTOS_DIARIO - previa.fotos.length))
  const aprovado = diario.situacao === 'aprovado'
  const trabalhando = salvar.isPending || aprovacao.isPending
  const amostra = fora.slice(0, 8)
  // miniatura que não carregou (o arquivo saiu do armazenamento, ou o redimensionamento falhou): fica o ícone
  const [semMiniatura, setSemMiniatura] = useState<ReadonlySet<string>>(() => new Set())
  const urls = useQuery({
    queryKey: ['diario-obra', 'fotos-fora', amostra.map((f) => f.storage_key ?? '').join(',')],
    staleTime: 30 * 60_000,
    queryFn: () => urlsAssinadas(amostra, 'miniatura')
  })

  const incluir = async (): Promise<void> => {
    if (aprovado) {
      const ok = await confirm({
        title: `Incluir ${contar(vao.length, 'foto', 'fotos')} no diário de ${dataBR(previa.data)}?`,
        description:
          'O diário está aprovado: ele é reaberto, as fotos entram no fim com a legenda sugerida e ele é aprovado de novo. Depois, envie ao sistema de diário.',
        confirmLabel: 'Incluir e aprovar de novo'
      })
      if (!ok) return
    }
    const fotos = [
      ...previa.fotos.map((f) => ({ foto_id: f.foto_id, legenda: f.descricao })),
      ...vao.map((f) => ({ foto_id: f.foto_id, legenda: f.legenda_sugerida }))
    ].map((f, i) => ({ ...f, ordem: i + 1 }))
    try {
      if (aprovado) await aprovacao.mutateAsync({ diarioId: diario.id, acao: 'reabrir' })
      await salvar.mutateAsync({ obraId, dados: { id: diario.id, fotos } })
      if (aprovado) await aprovacao.mutateAsync({ diarioId: diario.id, acao: 'aprovar' })
      toast.success(
        `${vao.length === 1 ? 'Foto incluída' : `${vao.length} fotos incluídas`} no diário de ${dataBR(previa.data)}.`
      )
    } catch (e) {
      toast.error(`Não foi possível incluir as fotos. ${(e as Error).message}`)
    } finally {
      void qc.invalidateQueries({ queryKey: ['diario-obra'] })
    }
  }

  return (
    <div
      className="space-y-2 rounded border border-warn/40 bg-warn/10 px-3 py-2"
      role="group"
      aria-label="Fotos do dia fora do diário"
      data-testid="fotos-fora-do-diario"
    >
      <p className="text-text">
        {fora.length === 1
          ? 'Uma foto do dia não está no diário e não vai ao sistema de diário.'
          : `${fora.length} fotos do dia não estão no diário e não vão ao sistema de diário.`}{' '}
        {vao.length < fora.length
          ? `O diário guarda até ${LIMITE_FOTOS_DIARIO} fotos: cabem mais ${vao.length}.`
          : fora.length === 1
            ? 'Inclua-a no diário para que vá junto.'
            : 'Inclua-as no diário para que vão junto.'}
      </p>
      <ul className="flex flex-wrap items-center gap-2" aria-label="Fotos fora do diário">
        {amostra.map((f, i) => {
          const url =
            f.storage_key && !semMiniatura.has(f.storage_key)
              ? urls.data?.[f.storage_key]
              : undefined
          return (
            <li
              key={f.foto_id}
              className="h-14 w-20 overflow-hidden rounded border border-border bg-bg-elevated"
              title={[f.hora, f.legenda_sugerida].filter(Boolean).join(' · ') || undefined}
            >
              {url ? (
                <img
                  src={url}
                  alt={f.legenda_sugerida ?? `Foto ${i + 1} fora do diário`}
                  loading="lazy"
                  className="h-full w-full object-cover"
                  onError={() =>
                    setSemMiniatura((s) => new Set(s).add(f.storage_key as string))
                  }
                />
              ) : (
                <span className="flex h-full items-center justify-center text-text-dim">
                  {urls.isLoading ? null : <ImageOff size={14} aria-label="Foto sem miniatura" />}
                </span>
              )}
            </li>
          )
        })}
        {fora.length > amostra.length ? (
          <li className="text-xs text-text-muted">e mais {fora.length - amostra.length}</li>
        ) : null}
      </ul>
      {vao.length ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={trabalhando || ocupado}
          title={ocupado ? 'Espere o envio terminar' : undefined}
          onClick={() => void incluir()}
        >
          <ImagePlus size={12} />{' '}
          {trabalhando
            ? 'Incluindo…'
            : `Incluir ${vao.length === 1 ? 'a foto' : `as ${vao.length} fotos`} no diário`}
        </Button>
      ) : null}
    </div>
  )
}
