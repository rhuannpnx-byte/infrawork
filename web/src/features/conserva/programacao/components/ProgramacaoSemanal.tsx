/**
 * Programação semanal da conserva: o que cada frente vai fazer na semana, o cronograma que vai ao centro de operação
 * do cliente (para ele avisar a sinalização), ligado ao executado pelos lançamentos.
 *
 * Aba Semana: o seletor (abre na próxima semana de quinta a domingo e na atual de segunda a quarta), a situação
 * (rascunho ou enviada, com quem e quando), os indicadores, a grade por frente e as ajudas de montagem (sugerir a
 * partir de onde cada um parou, copiar a semana anterior, programar as demandas pendentes), o envio, a reabertura e
 * a planilha. Aba Programado × executado: a semana passada item a item, com os lançamentos que caíram em cada um.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ChevronDown, Download, History, Lock, Plus, Send, Unlock, Wand2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownItem, DropdownLabel } from '@/components/ui/dropdown'
import { EstadoConsulta } from '@/components/ui/estado'
import { BarraAvanco, FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { TabPill } from '@/components/ui/TabPill'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { dataHoraBR } from '@/features/conserva/demandas/prazo'
import {
  useEquipamentosObra,
  useFrentes,
  useLancamentosConserva,
  useServicosConserva
} from '@/features/conserva/hooks'
import { useEquipes } from '@/features/planejamento/hooks/equipes'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { diaMesBR, hojeLocalISO } from '@/lib/format/local-date'
import { contar, rotuloProgramacaoSituacao } from '@/lib/rotulos'
import { usePermissao } from '@/hooks/usePermissao'
import type { ProgramacaoItemExecucao } from '@/types/programacao'
import { avancoTexto, comLigacoes } from '../execucao'
import { baixarPlanilhaProgramacao } from '../exportar'
import {
  useCopiarProgramacao,
  useDemandasPendentes,
  useEnviarProgramacao,
  useFaltouDaAnterior,
  useItensSemana,
  useLigadosAosTrechos,
  useSalvarProgramacao,
  useSemanaProgramacao,
  useTrazerFaltou
} from '../hooks'
import { opcoesInterdicao, reordenar, temOrganograma, type Cadastro, type LocalCad } from '../itens'
import { momentoDaSemana, rotuloSemana, semanaPadrao, somarDias } from '../semana'
import { DemandasSemanaDialog } from './DemandasSemanaDialog'
import { descricaoDoItem, LancamentosDoItemPainel } from './Execucao'
import { GradeProgramacao, type GrupoFrente } from './GradeProgramacao'
import { ItemProgramacaoDialog } from './ItemProgramacaoDialog'
import { ProgramadoExecutado } from './ProgramadoExecutado'
import { SeletorSemana } from './SeletorSemana'
import { SugestoesDialog } from './SugestoesDialog'

type Dialogo =
  | { tipo: 'item'; item: ProgramacaoItemExecucao | null; frente?: string | null }
  | { tipo: 'sugestoes' }
  | { tipo: 'demandas' }

export function ProgramacaoSemanal(): ReactNode {
  const { obraId, obra } = useCurrentScope()
  const podePlanejar = usePermissao('acompanhamento').edita
  const [hoje] = useState(hojeLocalISO)
  const [aba, setAba] = useState<'semana' | 'executado'>('semana')
  const [inicio, setInicio] = useState(() => semanaPadrao(hoje))
  const fim = somarDias(inicio, 6)
  const momento = momentoDaSemana(inicio, hoje)
  const futura = momento === 'futura' ? diaMesBR(inicio) : null

  const semana = useSemanaProgramacao(obraId, inicio)
  const anterior = useSemanaProgramacao(obraId, somarDias(inicio, -7))
  const itensQ = useItensSemana(semana.data?.id)
  const frentesQ = useFrentes(obraId)
  const servicosQ = useServicosConserva(obraId)
  const equipamentosQ = useEquipamentosObra(obraId)
  const equipesQ = useEquipes(obraId, { incluirInativas: true })
  const trechosQ = useObraTrechos(obraId)
  const demandasQ = useDemandasPendentes(obraId)
  const [verItem, setVerItem] = useState<ProgramacaoItemExecucao | null>(null)
  const lancs = useLancamentosConserva(obraId, verItem ? inicio : '', verItem ? fim : '')
  const ligadosQ = useLigadosAosTrechos(obraId, verItem ? inicio : '', verItem ? fim : '')
  const lancamentosDaSemana = useMemo(
    () => comLigacoes(lancs.data ?? [], ligadosQ.data),
    [lancs.data, ligadosQ.data]
  )
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const [exportando, setExportando] = useState(false)
  const salvar = useSalvarProgramacao()
  const enviar = useEnviarProgramacao()
  const copiar = useCopiarProgramacao()
  const confirm = useConfirm()

  const locais: LocalCad[] = useMemo(
    () =>
      (trechosQ.data ?? []).map((t) => ({
        id: t.id,
        nome: t.nome,
        tipo: t.tipo,
        comprimento_m: t.comprimento_m == null ? null : Number(t.comprimento_m),
        unidade_espaco_padrao: t.unidade_espaco_padrao,
        unidade_custom_divisor_m:
          t.unidade_custom_divisor_m == null ? null : Number(t.unidade_custom_divisor_m),
        marcador_valor_inicial: Number(t.marcador_valor_inicial ?? 0),
        geometry_sentido: t.geometry_sentido,
        lado_rotulos: t.lado_rotulos ?? null
      })),
    [trechosQ.data]
  )
  const cad: Cadastro = useMemo(
    () => ({
      frentes: (frentesQ.data ?? []).map((f) => ({
        id: f.id,
        nome: f.nome,
        executor: f.executor,
        ativa: f.ativa,
        servicos: f.servicos
      })),
      equipamentos: (equipamentosQ.data ?? []).map((e) => ({
        id: e.id,
        apelido: e.apelido,
        equipe_id: e.equipe_id,
        ativo: e.ativo
      })),
      equipes: (equipesQ.data ?? []).map((q) => ({
        id: q.id,
        nome: q.nome,
        ativo: q.ativo,
        frente_id: q.frente_id ?? null
      })),
      locais,
      servicos: (servicosQ.data ?? []).map((x) => ({
        id: x.id,
        descricao: x.descricao,
        unidade: x.unidade
      }))
    }),
    [frentesQ.data, equipamentosQ.data, equipesQ.data, locais, servicosQ.data]
  )
  const organograma = temOrganograma(cad)

  const s = semana.data ?? null
  const itens = useMemo(() => (s ? (itensQ.data ?? []) : []), [s, itensQ.data])
  const enviada = s?.situacao === 'enviada'
  const editavel = podePlanejar && !enviada
  const motivoTravado = !podePlanejar
    ? 'Só quem planeja a obra altera a programação'
    : enviada
      ? 'A semana foi enviada: reabra para alterar'
      : undefined
  const ref = { id: s?.id ?? null, inicio }
  const interdicoes = useMemo(() => opcoesInterdicao(itens.map((i) => i.interdicao)), [itens])
  const jaLigados = useMemo(
    () => new Set(itens.map((i) => i.demanda_item_id).filter((x): x is string => !!x)),
    [itens]
  )
  const semFrentes = !frentesQ.isLoading && cad.frentes.filter((f) => f.ativa).length === 0
  const motivoMontar =
    motivoTravado ??
    (semFrentes ? 'Cadastre as frentes em Planejamento › Parametrização' : undefined)
  const itensAnterior = anterior.data?.itens ?? 0
  // o que a semana anterior não executou entra nesta (cada semana é medida sozinha)
  const podeTrazer = editavel && momento !== 'passada' && itensAnterior > 0
  const faltouQ = useFaltouDaAnterior(obraId, inicio, podeTrazer)
  const faltou = podeTrazer ? (faltouQ.data ?? 0) : 0
  const trazer = useTrazerFaltou()

  // ── ações ──
  const excluirItem = async (i: ProgramacaoItemExecucao): Promise<void> => {
    if (!s) return
    if (
      !(await confirm({
        title: 'Excluir o item?',
        description: `${i.frente_nome}: ${descricaoDoItem(i)}.`,
        confirmLabel: 'Excluir',
        variant: 'danger'
      }))
    )
      return
    try {
      await salvar.mutateAsync({
        obra_id: obraId!,
        dados: { id: s.id, itens: [{ id: i.id, remover: true }] }
      })
      toast.success('Item excluído.')
    } catch (e) {
      toast.error(`Não foi possível excluir o item. ${(e as Error).message}`)
    }
  }

  const mover = async (g: GrupoFrente, de: number, para: number): Promise<void> => {
    if (!s) return
    const mudancas = reordenar(
      g.itens.map((i) => ({ id: i.id, ordem: i.ordem })),
      de,
      para
    )
    if (!mudancas.length) return
    try {
      await salvar.mutateAsync({ obra_id: obraId!, dados: { id: s.id, itens: mudancas } })
    } catch (e) {
      toast.error(`Não foi possível mudar a ordem. ${(e as Error).message}`)
    }
  }

  const copiarAnterior = async (): Promise<void> => {
    const de = somarDias(inicio, -7)
    const substituir = (s?.itens ?? 0) > 0
    if (
      substituir &&
      !(await confirm({
        title: 'Substituir os itens da semana?',
        description: `A semana de ${rotuloSemana(inicio)} já tem ${contar(s!.itens, 'item', 'itens')}. Eles saem e entram os ${contar(itensAnterior, 'item', 'itens')} da semana de ${rotuloSemana(de)}.`,
        confirmLabel: 'Substituir',
        variant: 'danger'
      }))
    )
      return
    try {
      await copiar.mutateAsync({ obra_id: obraId!, de, para: inicio, substituir })
      const r = await semana.refetch()
      const n = r.data?.itens ?? 0
      const fora = itensAnterior - n
      toast.success(
        `Semana anterior copiada: ${contar(n, 'item', 'itens')}.${fora > 0 ? ` ${contar(fora, 'item ficou', 'itens ficaram')} de fora (frente, equipamento ou equipe inativos).` : ''}`
      )
    } catch (e) {
      toast.error(`Não foi possível copiar a semana anterior. ${(e as Error).message}`)
    }
  }

  const textoTrazido = (n: number): string =>
    n > 0
      ? `${contar(n, 'item veio', 'itens vieram')} da semana de ${rotuloSemana(somarDias(inicio, -7))}.`
      : n < 0
        ? `${contar(-n, 'item saiu', 'itens saíram')}: a semana anterior executou depois.`
        : 'O que faltou da semana anterior já está nesta.'

  const trazerFaltou = async (): Promise<void> => {
    try {
      const n = await trazer.mutateAsync({ obra_id: obraId!, inicio })
      toast.success(textoTrazido(n))
    } catch (e) {
      toast.error(`Não foi possível trazer o que faltou. ${(e as Error).message}`)
    }
  }

  const alternarEnvio = async (): Promise<void> => {
    if (!s) return
    const reabrir = enviada
    if (
      !(await confirm(
        reabrir
          ? {
              title: 'Reabrir a semana?',
              description:
                'Ela volta a rascunho e os itens podem ser alterados. O registro do último envio (quem e quando) fica.',
              confirmLabel: 'Reabrir',
              variant: 'warn'
            }
          : {
              title: `Marcar a semana de ${rotuloSemana(inicio)} como enviada?`,
              description: `${
                podeTrazer
                  ? 'Antes, o que a semana anterior não executou (até agora) entra nesta. '
                  : ''
              }A semana fica travada: os itens só mudam depois de reabrir. O sistema registra quem marcou e quando. Exporte a planilha e mande ao centro de operação pelo canal de sempre.`,
              confirmLabel: 'Marcar como enviada',
              variant: 'info'
            }
      ))
    )
      return
    try {
      // a semana leva o que a anterior não fez: refaz o que veio com o executado de agora antes de travar
      const trazido =
        !reabrir && podeTrazer ? await trazer.mutateAsync({ obra_id: obraId!, inicio }) : 0
      await enviar.mutateAsync({ semana_id: s.id, reabrir })
      toast.success(
        reabrir
          ? 'Semana reaberta.'
          : `Semana marcada como enviada.${trazido ? ` ${textoTrazido(trazido)}` : ''}`
      )
    } catch (e) {
      toast.error(
        `Não foi possível ${reabrir ? 'reabrir' : 'marcar como enviada'}. ${(e as Error).message}`
      )
    }
  }

  const exportar = async (): Promise<void> => {
    if (!s || !itens.length) return
    setExportando(true)
    try {
      const arquivo = await baixarPlanilhaProgramacao({
        obra: { codigo: obra?.codigo ?? 'obra', nome: obra?.nome ?? null },
        inicio,
        itens,
        locais,
        situacao: rotuloProgramacaoSituacao(s.situacao)
      })
      toast.success(`${arquivo}: ${contar(itens.length, 'item', 'itens')}.`)
    } catch (e) {
      toast.error(`Não foi possível gerar a planilha. ${(e as Error).message}`)
    } finally {
      setExportando(false)
    }
  }

  const carregando = semana.isLoading || (!!s && itensQ.isLoading)
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Programação semanal"
        subtitle="O que cada frente faz na semana, para o centro de operação avisar a sinalização."
        actions={
          aba === 'semana' ? (
            <>
              <Dropdown
                align="end"
                trigger={
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!!motivoMontar}
                    title={motivoMontar}
                  >
                    <Wand2 size={12} /> Montar a semana <ChevronDown size={12} />
                  </Button>
                }
              >
                <DropdownLabel>Semana de {rotuloSemana(inicio)}</DropdownLabel>
                <DropdownItem onClick={() => setDialogo({ tipo: 'sugestoes' })}>
                  Sugerir a partir de onde cada um parou
                </DropdownItem>
                <DropdownItem
                  disabled={itensAnterior === 0}
                  title={itensAnterior === 0 ? 'A semana anterior não tem programação' : undefined}
                  onClick={() => void copiarAnterior()}
                >
                  Copiar a semana anterior ({contar(itensAnterior, 'item', 'itens')})
                </DropdownItem>
                <DropdownItem onClick={() => setDialogo({ tipo: 'demandas' })}>
                  Programar as demandas pendentes
                </DropdownItem>
                <DropdownItem
                  disabled={!podeTrazer || trazer.isPending}
                  title={
                    !podeTrazer
                      ? momento === 'passada'
                        ? 'A semana já passou'
                        : 'A semana anterior não tem programação'
                      : undefined
                  }
                  onClick={() => void trazerFaltou()}
                >
                  Trazer o que faltou da semana anterior
                  {faltou ? ` (${contar(faltou, 'item', 'itens')})` : ''}
                </DropdownItem>
              </Dropdown>
              <Button
                size="sm"
                variant="secondary"
                disabled={!itens.length || exportando}
                title={!itens.length ? 'A semana não tem itens' : undefined}
                onClick={() => void exportar()}
              >
                <Download size={12} /> {exportando ? 'Gerando…' : 'Exportar planilha'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!podePlanejar || !s || (!enviada && !itens.length) || enviar.isPending}
                title={
                  !podePlanejar
                    ? 'Só quem planeja a obra envia a programação'
                    : !s || !itens.length
                      ? 'A semana não tem itens para enviar'
                      : undefined
                }
                onClick={() => void alternarEnvio()}
              >
                {enviada ? <Unlock size={12} /> : <Send size={12} />}
                {enviada ? 'Reabrir' : 'Marcar como enviada'}
              </Button>
              <Button
                size="sm"
                disabled={!!motivoMontar}
                title={motivoMontar}
                onClick={() => setDialogo({ tipo: 'item', item: null })}
              >
                <Plus size={12} /> Novo item
              </Button>
            </>
          ) : undefined
        }
      />
      <div
        role="tablist"
        aria-label="Programação"
        className="flex gap-5 border-b border-border bg-bg-panel px-5"
      >
        <TabPill active={aba === 'semana'} onClick={() => setAba('semana')}>
          Semana
        </TabPill>
        <TabPill active={aba === 'executado'} onClick={() => setAba('executado')}>
          Programado × executado
        </TabPill>
      </div>

      {aba === 'executado' && obraId ? (
        <ProgramadoExecutado obraId={obraId} locais={locais} hoje={hoje} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SeletorSemana
              inicio={inicio}
              hoje={hoje}
              aoMudar={setInicio}
              ajuda="De quinta a domingo a tela abre na próxima semana; de segunda a quarta, na atual."
            />
            <Situacao semana={s} carregando={semana.isLoading} />
          </div>

          {faltou > 0 ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-text"
            >
              <span className="flex items-center gap-2">
                <History size={14} className="shrink-0 text-warn" aria-hidden />
                <span>
                  A semana de {rotuloSemana(somarDias(inicio, -7))} deixou{' '}
                  <strong className="tabular">{contar(faltou, 'trecho', 'trechos')}</strong> sem
                  execução. Eles entram nesta semana (e entram sozinhos ao marcar como enviada).
                </span>
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={trazer.isPending}
                onClick={() => void trazerFaltou()}
              >
                {trazer.isPending ? 'Trazendo…' : 'Trazer agora'}
              </Button>
            </div>
          ) : null}

          <FaixaIndicadores rotulo="Resumo da semana">
            <Indicador
              rotulo="Trechos programados"
              valor={<span className="tabular">{(s?.itens ?? 0).toLocaleString('pt-BR')}</span>}
              tamanho="sm"
              carregando={carregando}
            >
              {s?.frentes.length ? (
                <span className="text-xs">{contar(s.frentes.length, 'frente', 'frentes')}</span>
              ) : null}
            </Indicador>
            <Indicador
              rotulo="Avanço da semana"
              valor={futura || !s?.itens ? '—' : avancoTexto(s.avanco_percentual)}
              tamanho="sm"
              carregando={carregando}
              titulo="Média do avanço dos trechos: a quantidade lançada sobre a prevista de cada um (sem quantidade, o trecho coberto ou ter lançamento)"
            >
              {futura ? (
                <span className="text-xs">A semana começa em {futura}</span>
              ) : s?.itens ? (
                <>
                  <BarraAvanco
                    valor={Number(s.avanco_percentual ?? 0) / 100}
                    tom={s.itens_concluidos === s.itens ? 'success' : 'accent'}
                  />
                  <span className="text-xs tabular">
                    {s.itens_concluidos.toLocaleString('pt-BR')} de{' '}
                    {contar(s.itens, 'trecho concluído', 'trechos concluídos')}
                  </span>
                </>
              ) : (
                <span className="text-xs">Sem trecho programado</span>
              )}
            </Indicador>
            <Indicador
              rotulo="Trechos com execução"
              valor={
                <span className="tabular">
                  {futura ? '—' : (s?.itens_com_execucao ?? 0).toLocaleString('pt-BR')}
                </span>
              }
              tamanho="sm"
              carregando={carregando}
            >
              {s && !futura ? (
                <span className="text-xs">
                  de {s.itens.toLocaleString('pt-BR')};{' '}
                  {contar(s.itens_concluidos, 'concluído', 'concluídos')}
                </span>
              ) : null}
            </Indicador>
            <Indicador
              rotulo="Lançamentos nos itens"
              valor={
                <span className="tabular">
                  {futura ? '—' : (s?.lancamentos ?? 0).toLocaleString('pt-BR')}
                </span>
              }
              tamanho="sm"
              carregando={carregando}
              titulo="Um lançamento que cai em dois itens conta nos dois"
            />
            <Indicador
              rotulo="Ligados a demandas"
              valor={<span className="tabular">{jaLigados.size.toLocaleString('pt-BR')}</span>}
              tamanho="sm"
              carregando={carregando}
            />
          </FaixaIndicadores>

          <section
            aria-label="Programação por frente"
            className="rounded border border-border bg-bg-panel"
          >
            <EstadoConsulta
              consulta={{
                isLoading: carregando || frentesQ.isLoading,
                error: semana.error ?? itensQ.error ?? frentesQ.error,
                refetch: () => {
                  void semana.refetch()
                  void itensQ.refetch()
                  void frentesQ.refetch()
                }
              }}
              oQue="a programação"
              vazio={itens.length === 0}
              textoVazio={
                semFrentes
                  ? 'A obra não tem frentes de serviço ativas: cadastre-as em Planejamento › Parametrização.'
                  : `Nada programado na semana de ${rotuloSemana(inicio)}. Comece pela sugestão de onde cada um parou, copie a semana anterior ou acrescente os itens.`
              }
              acaoVazio={
                editavel && !semFrentes ? (
                  <span className="flex flex-wrap justify-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setDialogo({ tipo: 'sugestoes' })}
                    >
                      <Wand2 size={12} /> Sugerir a partir de onde cada um parou
                    </Button>
                    {itensAnterior ? (
                      <Button size="sm" variant="secondary" onClick={() => void copiarAnterior()}>
                        Copiar a semana anterior
                      </Button>
                    ) : null}
                    <Button size="sm" onClick={() => setDialogo({ tipo: 'item', item: null })}>
                      <Plus size={12} /> Novo item
                    </Button>
                  </span>
                ) : undefined
              }
              className="p-4"
            >
              <GradeProgramacao
                itens={itens}
                frentes={s?.frentes ?? []}
                inicio={inicio}
                hoje={hoje}
                futura={futura}
                editavel={editavel}
                motivoTravado={motivoTravado}
                organograma={organograma}
                aoNovo={(frente) => setDialogo({ tipo: 'item', item: null, frente })}
                aoEditar={(item) => setDialogo({ tipo: 'item', item })}
                aoExcluir={(i) => void excluirItem(i)}
                aoMover={(g, de, para) => void mover(g, de, para)}
                aoVerExecucao={setVerItem}
              />
            </EstadoConsulta>
          </section>
          {s?.obs ? <p className="text-sm text-text-muted">Observação da semana: {s.obs}</p> : null}
        </div>
      )}

      {dialogo?.tipo === 'item' && obraId ? (
        <ItemProgramacaoDialog
          obraId={obraId}
          semana={ref}
          item={dialogo.item}
          frenteInicial={dialogo.frente}
          cad={cad}
          demandas={demandasQ.data ?? []}
          interdicoes={interdicoes}
          onClose={() => setDialogo(null)}
        />
      ) : null}
      {dialogo?.tipo === 'sugestoes' && obraId ? (
        <SugestoesDialog obraId={obraId} semana={ref} onClose={() => setDialogo(null)} />
      ) : null}
      {dialogo?.tipo === 'demandas' && obraId ? (
        <DemandasSemanaDialog
          obraId={obraId}
          semana={ref}
          demandas={demandasQ.data ?? []}
          consulta={demandasQ}
          jaLigados={jaLigados}
          cad={cad}
          onClose={() => setDialogo(null)}
        />
      ) : null}
      {verItem ? (
        <LancamentosDoItemPainel
          item={itens.find((i) => i.id === verItem.id) ?? verItem}
          lancamentos={lancamentosDaSemana}
          consulta={lancs}
          locais={locais}
          podeReabrir={podePlanejar}
          onClose={() => setVerItem(null)}
        />
      ) : null}
    </div>
  )
}

/** A situação da semana: rascunho ou enviada, com quem e quando (e o último envio de uma semana reaberta). */
function Situacao({
  semana: s,
  carregando
}: {
  semana: { situacao: string; enviada_em: string | null; enviada_por_nome: string | null } | null
  carregando: boolean
}): ReactNode {
  if (carregando) return null
  if (!s)
    return (
      <p className="text-sm text-text-muted">
        <Badge variant="outline" className="mr-2">
          Sem programação
        </Badge>
        A semana é criada no primeiro item.
      </p>
    )
  const quem = s.enviada_por_nome ? ` por ${s.enviada_por_nome}` : ''
  const quando = s.enviada_em ? ` em ${dataHoraBR(s.enviada_em)}` : ''
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-text-muted" role="status">
      <Badge variant={s.situacao === 'enviada' ? 'success' : 'default'}>
        {s.situacao === 'enviada' ? <Lock size={10} aria-hidden /> : null}
        {rotuloProgramacaoSituacao(s.situacao)}
      </Badge>
      {s.situacao === 'enviada'
        ? `Enviada${quem}${quando}.`
        : s.enviada_em
          ? `Reaberta; o último envio foi${quem}${quando}.`
          : 'Ainda não enviada ao centro de operação.'}
    </p>
  )
}
