/**
 * Painel lateral de um item de demanda: situação e prazo, onde (local, km, lado e o mapa), o quê, a quem foi
 * atribuído, as fotos de evidência e de correção, os lançamentos que atenderam e as ações (iniciar, atender,
 * cancelar, reabrir, editar, gerar o PDF do atendimento, excluir).
 */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { FileDown, Link2Off, MoreHorizontal, Pencil, Play, Upload } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownItem, DropdownSeparator } from '@/components/ui/dropdown'
import { IconButton } from '@/components/ui/IconButton'
import { Select } from '@/components/ui/select'
import { Sheet, SheetBody, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { linhaDoTrecho } from '@/features/planejamento/lib/trecho'
import { formatNumber } from '@/lib/format'
import { contar, rotuloDemandaPrazoOrigem } from '@/lib/rotulos'
import type { ObraTrecho } from '@/types/gerencial'
import type { DemandaItemVista } from '@/types/demandas'
import { obraTemOrganograma, opcoesDeEquipe, type EquipeDaObra } from '../equipes-da-obra'
import { paraJpeg, subirFotoDemanda } from '../fotos'
import {
  useApagarFotoItem,
  useAtenderItem,
  useExcluirItem,
  useFotosItem,
  useLancamentosDoItem,
  useRegistrarFotoItem,
  useSalvarDemanda
} from '../hooks'
import { dataHoraBR, pendente } from '../prazo'
import { kmDoItem, ladoDoItem, type NumeracaoDoLocal } from '../resposta'
import { AtenderDialog } from './AtenderDialog'
import { servicosDoItem } from '@/lib/xlsx/demandas/montar'
import type { ServicoDoForm, TipoDoForm } from './DemandaDialog'
import { FotosDoItem } from './FotosDoItem'
import { MapaItemDemanda } from './MapaItemDemanda'
import { Prazo, SeloItem } from './Selos'

function Bloco({
  titulo,
  children,
  acoes
}: {
  titulo: string
  children: ReactNode
  acoes?: ReactNode
}): ReactNode {
  return (
    <section className="space-y-2 border-b border-border pb-4 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
          {titulo}
        </h3>
        {acoes}
      </div>
      {children}
    </section>
  )
}

export function ItemDemandaPainel({
  item,
  obra,
  trechos,
  locais,
  equipes,
  frentes,
  servicos,
  podePlanejar,
  agora,
  aoEditarDemanda,
  onClose
}: {
  item: DemandaItemVista
  obra: { id: string; empresa_id: string; codigo: string; nome: string }
  trechos: ObraTrecho[]
  locais: NumeracaoDoLocal[]
  equipes: EquipeDaObra[]
  frentes: TipoDoForm[]
  servicos: ServicoDoForm[]
  podePlanejar: boolean
  agora: number
  aoEditarDemanda: (demandaId: string) => void
  onClose: () => void
}): ReactNode {
  const fotos = useFotosItem(item.id)
  const lancs = useLancamentosDoItem(item.id)
  const atender = useAtenderItem()
  const salvar = useSalvarDemanda()
  const registrar = useRegistrarFotoItem()
  const apagarFoto = useApagarFotoItem()
  const excluir = useExcluirItem()
  const confirm = useConfirm()
  const [dialogo, setDialogo] = useState<'atender' | 'cancelar' | null>(null)
  const [equipeId, setEquipeId] = useState(item.equipe_id ?? '')
  const [frenteId, setFrenteId] = useState(item.frente_id ?? '')
  const [servicoId, setServicoId] = useState(item.item_orcamentario_id ?? '')
  const organograma = obraTemOrganograma(equipes)
  const opcoesServico = useMemo(
    () => servicosDoItem(equipeId, equipes, frentes, servicos),
    [equipeId, equipes, frentes, servicos]
  )
  const trocarEquipe = (id: string): void => {
    const doTipo = servicosDoItem(id, equipes, frentes, servicos)
    setEquipeId(id)
    setServicoId((s) =>
      doTipo.some((x) => x.id === s) ? s : doTipo.length === 1 ? doTipo[0]!.id : ''
    )
  }
  const opcoesEquipe = useMemo(() => opcoesDeEquipe(equipes, frentes), [equipes, frentes])
  const [subindo, setSubindo] = useState(false)
  const inputEvidencia = useRef<HTMLInputElement>(null)

  const rotulo = `${item.tipo_nome} ${item.numero} · item ${item.ordem}`
  const km = kmDoItem(item, locais)
  const lado = ladoDoItem(item)
  const trecho = item.trecho_id ? trechos.find((t) => t.id === item.trecho_id) : null
  const evidencias = (fotos.data ?? []).filter((f) => f.papel === 'evidencia')
  const correcoes = (fotos.data ?? []).filter((f) => f.papel === 'correcao')
  const ehPendente = pendente(item.situacao)
  const motivoPlanejar = podePlanejar ? undefined : 'Só quem cadastra as demandas faz isso'
  const ocupado = atender.isPending || salvar.isPending || excluir.isPending || subindo

  // sem aviso de sucesso: o selo do cabeçalho muda (e é anunciado), e o aviso cobriria o rodapé do painel
  const mudarSituacao = async (situacao: 'em_atendimento' | 'aberto'): Promise<void> => {
    try {
      await atender.mutateAsync({ item_id: item.id, dados: { situacao } })
    } catch (e) {
      toast.error(`Não foi possível mudar a situação. ${(e as Error).message}`)
    }
  }

  // o documento do atendimento, na identidade visual da empresa da obra
  const [gerando, setGerando] = useState<string | null>(null)
  const gerarPdf = async (): Promise<void> => {
    setGerando('Preparando…')
    try {
      const { gerarPdfAtendimento } = await import('../gerar-atendimento')
      await gerarPdfAtendimento({ obra, itens: [item], trechos, locais, aoAvancar: setGerando })
    } catch (e) {
      toast.error(`Não foi possível gerar o PDF. ${(e as Error).message}`)
    } finally {
      setGerando(null)
    }
  }

  const salvarAtribuicao = async (): Promise<void> => {
    try {
      await salvar.mutateAsync({
        obra_id: obra.id,
        dados: {
          id: item.demanda_id,
          itens: [
            {
              id: item.id,
              equipe_id: equipeId || null,
              ...(organograma ? {} : { frente_id: frenteId || null }),
              item_orcamentario_id: servicoId || null
            }
          ]
        }
      })
      toast.success('Atribuição salva.')
    } catch (e) {
      toast.error(`Não foi possível salvar a atribuição. ${(e as Error).message}`)
    }
  }

  const anexarEvidencia = async (arquivos: File[]): Promise<void> => {
    setSubindo(true)
    try {
      for (const a of arquivos) {
        const f = await subirFotoDemanda(obra, await paraJpeg(a))
        await registrar.mutateAsync({ item_id: item.id, foto: f, papel: 'evidencia' })
      }
      toast.success(
        contar(arquivos.length, 'foto de evidência anexada', 'fotos de evidência anexadas')
      )
    } catch (e) {
      toast.error(`Não foi possível anexar a foto. ${(e as Error).message}`)
    } finally {
      setSubindo(false)
    }
  }

  const excluirFoto = async (fotoId: string): Promise<void> => {
    if (
      !(await confirm({
        title: 'Excluir a foto?',
        description: 'O arquivo sai do armazenamento. Sem volta.',
        confirmLabel: 'Excluir',
        variant: 'danger'
      }))
    )
      return
    try {
      await apagarFoto.mutateAsync({ foto_id: fotoId })
      toast.success('Foto excluída.')
    } catch (e) {
      toast.error(`Não foi possível excluir a foto. ${(e as Error).message}`)
    }
  }

  const desvincular = async (producaoId: string): Promise<void> => {
    try {
      await atender.mutateAsync({
        item_id: item.id,
        dados: { situacao: item.situacao, desvincular_producao_id: producaoId }
      })
      toast.success('Lançamento desligado do item.')
    } catch (e) {
      toast.error(`Não foi possível desligar o lançamento. ${(e as Error).message}`)
    }
  }

  const excluirItem = async (): Promise<void> => {
    if (
      !(await confirm({
        title: `Excluir ${rotulo}?`,
        description:
          'O item e as fotos dele saem da demanda. Item com atendimento não é excluído: cancele-o.',
        confirmLabel: 'Excluir',
        variant: 'danger'
      }))
    )
      return
    try {
      const r = await excluir.mutateAsync({
        obra_id: obra.id,
        demanda_id: item.demanda_id,
        item_id: item.id
      })
      toast.success(
        r.fotos_apagadas
          ? `Item excluído com ${contar(r.fotos_apagadas, 'foto', 'fotos')}.`
          : 'Item excluído.'
      )
      onClose()
    } catch (e) {
      toast.error(`Não foi possível excluir o item. ${(e as Error).message}`)
    }
  }

  const atribuicaoMudou =
    (equipeId || null) !== item.equipe_id ||
    (!organograma && (frenteId || null) !== item.frente_id) ||
    (servicoId || null) !== item.item_orcamentario_id
  // com equipe, o serviço é obrigatório; sem equipe, o item aguarda a atribuição e não aparece no app
  const atribuicaoIncompleta = organograma && !!equipeId && !servicoId
  const emAtendimento = organograma && item.situacao === 'em_atendimento' && !!item.equipe_id
  const nomeFoto = `${item.tipo_nome} ${item.numero} item ${item.ordem}`

  return (
    <>
      <Sheet open onOpenChange={(o) => !o && onClose()} className="w-[560px]">
        <SheetHeader>
          <SheetTitle>{rotulo}</SheetTitle>
          <div
            className="mt-1 flex flex-wrap items-center gap-2 text-sm text-text-muted"
            aria-live="polite"
          >
            <SeloItem situacao={item.situacao} />
            {item.demanda_descricao ? (
              <span className="truncate">{item.demanda_descricao}</span>
            ) : null}
          </div>
        </SheetHeader>
        <SheetBody className="space-y-4">
          <Bloco titulo="Prazo">
            <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
              <Prazo item={item} agora={agora} />
              <span className="text-text-muted">
                {item.prazo_origem ? rotuloDemandaPrazoOrigem(item.prazo_origem) : 'Sem prazo'} ·
                recebida em {dataHoraBR(item.recebida_em)}
                {item.origem ? ` · ${item.origem}` : ''}
              </span>
            </div>
          </Bloco>

          <Bloco titulo="Onde">
            <p className="text-sm text-text">
              {item.trecho_nome ?? item.local_texto ?? 'Sem local'}
              {km.texto ? ` · km ${km.texto}` : ''}
              {lado ? ` · ${lado}` : ''}
            </p>
            {item.trecho_id && (item.local_texto || item.lado_texto || item.km_texto) ? (
              <p className="text-xs text-text-muted">
                Como veio:{' '}
                {[item.local_texto, item.lado_texto, item.km_texto ? `km ${item.km_texto}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            {trecho && linhaDoTrecho(trecho) && item.posicao_inicio_m != null ? (
              <MapaItemDemanda
                trecho={trecho}
                // o alfinete no km por onde o pedido começa
                inicioM={
                  km.invertido && item.posicao_fim_m != null
                    ? item.posicao_fim_m
                    : item.posicao_inicio_m
                }
                fimM={km.invertido ? item.posicao_inicio_m : item.posicao_fim_m}
                rotulo={`${item.trecho_nome} km ${km.texto ?? ''}${lado ? ` ${lado}` : ''}`}
              />
            ) : (
              <p className="text-xs text-text-muted">
                {item.trecho_id
                  ? 'O local não tem traçado ou o item não tem km: sem mapa.'
                  : 'Item sem local: sem mapa.'}
              </p>
            )}
          </Bloco>

          <Bloco titulo="O quê">
            <p className="text-sm font-medium text-text">
              {[item.elemento, item.acao].filter(Boolean).join(' — ') || '—'}
            </p>
            {item.detalhe ? <p className="text-sm text-text-muted">{item.detalhe}</p> : null}
          </Bloco>

          <Bloco titulo="A quem">
            {item.grupo ? (
              <p className="text-sm text-text-muted">Aba da planilha: {item.grupo}</p>
            ) : null}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-medium text-text">
                Equipe
                <Select
                  value={equipeId}
                  onChange={(e) => trocarEquipe(e.target.value)}
                  disabled={!podePlanejar || ocupado}
                  title={motivoPlanejar}
                >
                  <option value="" disabled={emAtendimento}>
                    {organograma
                      ? emAtendimento
                        ? 'Sem equipe (o item está em atendimento)'
                        : 'Sem equipe (atribuir depois)'
                      : 'Sem equipe'}
                  </option>
                  {opcoesEquipe.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.rotulo}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium text-text">
                Serviço
                <Select
                  value={servicoId}
                  onChange={(e) => setServicoId(e.target.value)}
                  disabled={!podePlanejar || ocupado || (organograma && !equipeId)}
                  title={
                    motivoPlanejar ??
                    (organograma && !equipeId ? 'Escolha a equipe antes' : undefined)
                  }
                >
                  <option value="">{organograma ? 'Escolha o serviço' : 'Sem serviço'}</option>
                  {opcoesServico.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.rotulo}
                    </option>
                  ))}
                </Select>
              </label>
              {organograma ? null : (
                <label className="flex flex-col gap-1 text-sm font-medium text-text">
                  Frente
                  <Select
                    value={frenteId}
                    onChange={(e) => setFrenteId(e.target.value)}
                    disabled={!podePlanejar || ocupado}
                    title={motivoPlanejar}
                  >
                    <option value="">Sem frente</option>
                    {frentes.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
            </div>
            {organograma && !equipeId ? (
              <p className="text-sm text-text-muted">
                Sem equipe: o item aguarda a atribuição e não aparece no app.
              </p>
            ) : null}
            {podePlanejar && atribuicaoMudou ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={ocupado || atribuicaoIncompleta}
                title={
                  atribuicaoIncompleta ? 'Escolha o serviço que a equipe vai lançar' : undefined
                }
                onClick={() => void salvarAtribuicao()}
              >
                Salvar a atribuição
              </Button>
            ) : null}
          </Bloco>

          <Bloco
            titulo={`Evidência (${evidencias.length})`}
            acoes={
              podePlanejar ? (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={ocupado}
                    onClick={() => inputEvidencia.current?.click()}
                  >
                    <Upload size={12} /> {subindo ? 'Enviando…' : 'Anexar'}
                  </Button>
                  <input
                    ref={inputEvidencia}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    aria-label="Foto de evidência"
                    onChange={(e) => {
                      const fs = [...(e.target.files ?? [])]
                      if (fs.length) void anexarEvidencia(fs)
                      e.target.value = ''
                    }}
                  />
                </>
              ) : null
            }
          >
            <FotosDoItem
              fotos={evidencias}
              titulo={rotulo}
              nomeArquivo={`${nomeFoto} evidencia`}
              aoExcluir={podePlanejar ? (f) => void excluirFoto(f.id) : undefined}
              vazio="O pedido veio sem foto."
            />
          </Bloco>

          <Bloco titulo={`Correção (${correcoes.length})`}>
            <FotosDoItem
              fotos={correcoes}
              titulo={rotulo}
              nomeArquivo={`${nomeFoto} correcao`}
              aoExcluir={podePlanejar ? (f) => void excluirFoto(f.id) : undefined}
              vazio={
                item.situacao === 'atendido'
                  ? 'Atendido sem foto de correção.'
                  : 'Ainda sem foto de correção: ela entra pelo app de campo ou em Atender.'
              }
            />
          </Bloco>

          <Bloco titulo={`Lançamentos ligados (${lancs.data?.length ?? 0})`}>
            {(lancs.data ?? []).length === 0 ? (
              <p className="text-sm text-text-muted">Nenhum lançamento atendeu este item.</p>
            ) : (
              <ul className="divide-y divide-border rounded border border-border text-sm">
                {(lancs.data ?? []).map((l) => (
                  <li key={l.id} className="flex items-center gap-2 px-2 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="tabular text-text">
                        {l.data.split('-').reverse().join('/')}
                      </span>{' '}
                      · {l.servico_display_nome} ·{' '}
                      <span className="tabular">
                        {formatNumber(l.qtd, 2)} {l.unidade ?? ''}
                      </span>
                      <span className="block truncate text-xs text-text-muted">
                        {l.equipe_display_nome}
                        {l.criado_por_nome ? ` · ${l.criado_por_nome}` : ''}
                      </span>
                    </span>
                    <IconButton
                      size="sm"
                      variant="danger"
                      aria-label={`Desligar o lançamento de ${l.data.split('-').reverse().join('/')}`}
                      disabled={ocupado}
                      onClick={() => void desvincular(l.id)}
                    >
                      <Link2Off size={13} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </Bloco>

          <Bloco titulo="Atendimento">
            <dl className="grid grid-cols-[8rem_1fr] gap-x-2 gap-y-1 text-sm">
              <dt className="text-text-muted">Situação</dt>
              <dd className="text-text">
                <SeloItem situacao={item.situacao} />
                {item.situacao === 'atendido' && item.atendido_fora_do_prazo ? (
                  <Badge variant="warn" className="ml-1">
                    Fora do prazo
                  </Badge>
                ) : null}
              </dd>
              {item.atendido_em ? (
                <>
                  <dt className="text-text-muted">
                    {item.situacao === 'cancelado' ? 'Cancelado em' : 'Atendido em'}
                  </dt>
                  <dd className="tabular text-text">{dataHoraBR(item.atendido_em)}</dd>
                </>
              ) : null}
              {item.atendido_por_nome ? (
                <>
                  <dt className="text-text-muted">
                    {item.situacao === 'em_atendimento' ? 'Pego por' : 'Por'}
                  </dt>
                  <dd className="text-text">{item.atendido_por_nome}</dd>
                </>
              ) : null}
              {item.obs_atendimento ? (
                <>
                  <dt className="text-text-muted">Observação</dt>
                  <dd className="text-text">{item.obs_atendimento}</dd>
                </>
              ) : null}
            </dl>
          </Bloco>
        </SheetBody>
        <SheetFooter className="flex-wrap justify-between">
          <Button
            size="sm"
            variant="secondary"
            disabled={!!gerando}
            title={gerando ? 'O PDF está sendo preparado' : undefined}
            onClick={() => void gerarPdf()}
          >
            <FileDown size={12} /> {gerando ?? 'PDF do atendimento'}
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {item.situacao === 'aberto' ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={ocupado}
                onClick={() => void mudarSituacao('em_atendimento')}
              >
                <Play size={12} /> Iniciar
              </Button>
            ) : null}
            {ehPendente ? (
              <Button size="sm" disabled={ocupado} onClick={() => setDialogo('atender')}>
                Atender…
              </Button>
            ) : null}
            <Dropdown
              align="end"
              trigger={
                <IconButton size="sm" aria-label="Mais ações do item" disabled={ocupado}>
                  <MoreHorizontal size={14} />
                </IconButton>
              }
            >
              <DropdownItem
                disabled={
                  item.situacao === 'aberto' || (item.situacao === 'cancelado' && !podePlanejar)
                }
                title={
                  item.situacao === 'aberto'
                    ? 'O item já está aberto'
                    : item.situacao === 'cancelado' && !podePlanejar
                      ? 'Só quem cadastra as demandas reabre um item cancelado'
                      : undefined
                }
                onClick={() => void mudarSituacao('aberto')}
              >
                Reabrir
              </DropdownItem>
              <DropdownItem
                disabled={!podePlanejar || item.situacao === 'cancelado'}
                title={
                  motivoPlanejar ??
                  (item.situacao === 'cancelado' ? 'O item já está cancelado' : undefined)
                }
                onClick={() => setDialogo('cancelar')}
              >
                Cancelar o item…
              </DropdownItem>
              <DropdownItem
                disabled={!podePlanejar}
                title={motivoPlanejar}
                onClick={() => aoEditarDemanda(item.demanda_id)}
              >
                <Pencil size={12} /> Editar a demanda
              </DropdownItem>
              <DropdownSeparator />
              <DropdownItem
                variant="danger"
                disabled={!podePlanejar || item.situacao !== 'aberto' || item.producoes > 0}
                title={
                  motivoPlanejar ??
                  (item.situacao !== 'aberto' || item.producoes > 0
                    ? 'Item com atendimento não é excluído: cancele-o'
                    : undefined)
                }
                onClick={() => void excluirItem()}
              >
                Excluir o item
              </DropdownItem>
            </Dropdown>
          </div>
        </SheetFooter>
      </Sheet>
      {dialogo ? (
        <AtenderDialog obra={obra} item={item} modo={dialogo} onClose={() => setDialogo(null)} />
      ) : null}
    </>
  )
}
