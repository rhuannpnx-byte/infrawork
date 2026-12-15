/**
 * O diário de um dia: montar a partir dos lançamentos (`diario_montar`), editar (clima, chuva, expediente, efetivo,
 * equipamentos, atividades, ocorrências, comentários e fotos), salvar em rascunho, aprovar (trava) e reabrir, o PDF
 * e o envio ao sistema de diário (quando a empresa tem o conector). Quem não planeja a obra só lê; o cliente lê o
 * aprovado e baixa o PDF.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  ChevronDown,
  FileDown,
  Lock,
  RotateCcw,
  Save,
  Send,
  StickyNote,
  Unlock,
  WandSparkles
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Dropdown, DropdownItem, DropdownSeparator } from '@/components/ui/dropdown'
import { Carregando, ErroConsulta } from '@/components/ui/estado'
import { Input } from '@/components/ui/input'
import { Secao } from '@/components/ui/secao'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { AREA_TEXTO } from '@/features/conserva/demandas/components/AtenderDialog'
import { relatorioExistente, useAcaoDiarioObra } from '@/features/integracoes/diario-obra'
import { contar, rotuloDiarioClima, rotuloDiarioOrigem, rotuloDiarioPeriodo } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import {
  DIARIO_CLIMA_CONDICOES,
  DIARIO_PERIODOS,
  type DiarioClimaCondicao,
  type DiarioObraStatus,
  type DiarioOrigem
} from '@/types/diario'
import { imprimirDia } from '../gerar-pdf'
import {
  useAprovacaoDiario,
  useDiarioDoDia,
  useExcluirDiario,
  useFotosDoDiario,
  useMontarDiario,
  useSalvarDiario
} from '../hooks'
import { tituloRdo } from '../pdf'
import {
  aplicarMontagem,
  assinatura,
  candidatasForaDoDiario,
  dataBR,
  dataHoraBR,
  diaSemanaIso,
  errosDoDiario,
  formDaProposta,
  formDoDiario,
  formVazio,
  frasePorTentativa,
  hojeLocal,
  nomeDiaSemana,
  numeroNoMes,
  paraSalvar,
  rotuloDaSituacao,
  temComposicao,
  textoDaProgramacao,
  type FormDiario
} from '../regras'
import { AdministracaoDialog } from './AdministracaoObra'
import { ComposicaoDiario } from './ComposicaoDiario'
import { LEITURA } from './estilos'
import { FotosDiario } from './FotosDiario'
import { TabelaAtividades, TabelaEfetivo, TabelaEquipamentos } from './TabelasDiario'
import { useAlteracaoNaoSalva } from '@/hooks/useAlteracaoNaoSalva'

export interface ObraDoDiario {
  id: string
  codigo: string | null
  nome: string
}

export interface Papeis {
  /** salvar, aprovar, reabrir e excluir (god, adm, engenheiro) */
  podePlanejar: boolean
  /** a proposta do dia e as demandas atendidas (equipe interna: god, adm, engenheiro, apoio) */
  podeMontar: boolean
}

export interface ConectorDoDiario {
  /** a empresa tem o conector e quem está na tela planeja a obra */
  habilitado: boolean
  status: DiarioObraStatus | undefined
}

const origemTexto = (o: DiarioOrigem | null | undefined): string | null =>
  o ? `${rotuloDiarioOrigem(o.tipo)}${o.data ? ` (${dataBR(o.data)})` : ''}` : null

const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

export function EditorDiario({
  obra,
  data,
  empresaNome,
  contratos,
  datasAprovadasDoMes,
  papeis,
  conector,
  aoSujo
}: {
  obra: ObraDoDiario
  data: string
  empresaNome: string | null
  contratos: string[]
  /** as datas dos diários aprovados do mês (o número do diário) */
  datasAprovadasDoMes: string[]
  papeis: Papeis
  conector: ConectorDoDiario
  aoSujo: (sujo: boolean) => void
}): ReactNode {
  const { podePlanejar, podeMontar } = papeis
  const futuro = data > hojeLocal()
  const diario = useDiarioDoDia(obra.id, data)
  const d = diario.data ?? null
  const fotosGravadas = useFotosDoDiario(d?.id)
  const proposta = useMontarDiario(obra.id, data, podeMontar && !futuro)
  const salvar = useSalvarDiario()
  const aprovacao = useAprovacaoDiario()
  const excluir = useExcluirDiario()
  const acaoConector = useAcaoDiarioObra()
  const confirm = useConfirm()

  const [form, setForm] = useState<FormDiario | null>(null)
  const [base, setBase] = useState<string | null>(null)
  const [tentou, setTentou] = useState<false | 'salvar' | 'aprovar'>(false)
  const [gerando, setGerando] = useState<string | null>(null)
  const [aplicada, setAplicada] = useState<string | null>(null)
  const [editandoAdm, setEditandoAdm] = useState(false)

  // o formulário segue o diário gravado: na abertura do dia e depois de cada gravação (não apaga o que está sendo
  // digitado numa releitura qualquer: só quando o diário ou as fotos mudaram no banco). Estado derivado na própria
  // renderização (o padrão do React para "guardar o que veio da renderização anterior").
  const pronto = diario.isSuccess && (!d || fotosGravadas.isSuccess)
  const chave = pronto
    ? [
        d?.id ?? 'novo',
        d?.updated_at ?? '',
        d?.situacao ?? '',
        (fotosGravadas.data ?? [])
          .map((f) => `${f.foto_id}:${f.ordem}:${f.legenda ?? ''}`)
          .join(',')
      ].join('|')
    : null
  if (chave && chave !== aplicada) {
    setAplicada(chave)
    if (d) {
      const f = formDoDiario(d, fotosGravadas.data ?? [], proposta.data?.fotos ?? [])
      setForm(f)
      setBase(assinatura(f))
    } else {
      setForm(null)
      setBase(null)
    }
  }

  const aprovado = d?.situacao === 'aprovado'
  const editavel = podePlanejar && !aprovado && !futuro
  const motivoTravado = aprovado
    ? 'Aprovado: reabra o diário para alterar'
    : 'Só quem planeja a obra altera o diário'
  const trava = { travado: !editavel, motivo: motivoTravado }
  const sujo = !!form && editavel && (base === null || assinatura(form) !== base)
  useEffect(() => aoSujo(sujo), [sujo, aoSujo])
  useAlteracaoNaoSalva(sujo, 'o diário')
  const erros = form && tentou ? errosDoDiario(form, { aprovar: tentou === 'aprovar' }) : {}
  const numero = aprovado ? numeroNoMes(data, datasAprovadasDoMes) : null
  const candidatas =
    form && editavel && proposta.data ? candidatasForaDoDiario(proposta.data.fotos, form.fotos) : []
  const ocupado =
    salvar.isPending ||
    aprovacao.isPending ||
    excluir.isPending ||
    acaoConector.isPending ||
    !!gerando
  const p = proposta.data
  // o aprovado mostra e imprime o retrato da aprovação (para todos os papéis); o rascunho, a montagem de agora
  const retrato = aprovado ? (d?.retrato ?? null) : null
  const demandasDoDia = retrato ? retrato.demandas : podeMontar ? (p?.demandas ?? null) : null

  const mudar = (parcial: Partial<FormDiario>): void =>
    setForm((f) => (f ? { ...f, ...parcial } : f))
  const usarComposicao =
    !!form &&
    (temComposicao(form) ||
      (!aprovado &&
        !!p &&
        (p.efetivo_origem?.tipo === 'composicao' ||
          p.administracao.length > 0 ||
          p.equipes_da_obra.some((e) => e.recursos.length > 0))))

  const focarErro = (): void => {
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>('[data-diario-editor] [aria-invalid="true"]')
      el?.focus()
    }, 50)
  }

  const gravar = async (): Promise<string | null> => {
    if (!form) return null
    setTentou('salvar')
    if (Object.keys(errosDoDiario(form)).length) {
      toast.error('Confira os campos marcados antes de salvar.')
      focarErro()
      return null
    }
    try {
      const id = await salvar.mutateAsync({
        obraId: obra.id,
        dados: paraSalvar(form, d ? { id: d.id } : { data })
      })
      setBase(assinatura(form))
      setTentou(false)
      return id
    } catch (e) {
      toast.error(`Não foi possível salvar o diário. ${(e as Error).message}`)
      return null
    }
  }

  const aoSalvar = async (): Promise<void> => {
    if (await gravar()) toast.success(`Diário de ${dataBR(data)} salvo em rascunho.`)
  }

  const aprovar = async (): Promise<void> => {
    if (!form) return
    setTentou('aprovar')
    if (Object.keys(errosDoDiario(form, { aprovar: true })).length) {
      toast.error('Antes de aprovar, confira os campos marcados.')
      focarErro()
      return
    }
    const ok = await confirm({
      title: `Aprovar o diário de ${dataBR(data)}?`,
      description:
        'Aprovado, o conteúdo e as fotos ficam travados até alguém reabrir, e o cliente da obra passa a ver o diário.',
      confirmLabel: 'Aprovar'
    })
    if (!ok) return
    let id = d?.id ?? null
    if (sujo || !id) {
      id = await gravar()
      if (!id) return
    }
    try {
      await aprovacao.mutateAsync({ diarioId: id, acao: 'aprovar' })
      setTentou(false)
      toast.success(`Diário de ${dataBR(data)} aprovado.`)
    } catch (e) {
      toast.error(`Não foi possível aprovar. ${(e as Error).message}`)
    }
  }

  const reabrir = async (): Promise<void> => {
    if (!d) return
    const ok = await confirm({
      title: `Reabrir o diário de ${dataBR(data)}?`,
      description: `Ele volta a rascunho e sai da vista do cliente até ser aprovado de novo.${d.externo_id ? ' O que já foi enviado ao sistema de diário não é desfeito.' : ''}`,
      confirmLabel: 'Reabrir'
    })
    if (!ok) return
    try {
      await aprovacao.mutateAsync({ diarioId: d.id, acao: 'reabrir' })
      toast.success(`Diário de ${dataBR(data)} reaberto: voltou a rascunho.`)
    } catch (e) {
      toast.error(`Não foi possível reabrir. ${(e as Error).message}`)
    }
  }

  const excluirRascunho = async (): Promise<void> => {
    if (!d) return
    const ok = await confirm({
      title: `Excluir o rascunho de ${dataBR(data)}?`,
      description: 'O diário do dia sai; as fotos continuam na galeria da obra. Sem volta.',
      confirmLabel: 'Excluir',
      variant: 'danger'
    })
    if (!ok) return
    try {
      await excluir.mutateAsync({ diarioId: d.id })
      toast.success('Rascunho excluído.')
    } catch (e) {
      toast.error(`Não foi possível excluir. ${(e as Error).message}`)
    }
  }

  const montar = async (): Promise<void> => {
    const r = await proposta.refetch()
    if (!r.data) {
      toast.error(`Não foi possível montar o diário. ${r.error?.message ?? ''}`.trim())
      return
    }
    if (!form) {
      setForm(formDaProposta(r.data))
      return
    }
    const composicao = r.data.efetivo_origem?.tipo === 'composicao' || temComposicao(form)
    const ok = await confirm({
      title: 'Montar de novo a partir dos lançamentos?',
      description: composicao
        ? 'O clima e as atividades passam a ser os dos lançamentos do dia. O efetivo e os equipamentos (a administração e as equipes), o índice de chuva, o expediente, as ocorrências, os comentários e as fotos escolhidas ficam como estão: para pôr as equipes que trabalharam, use o botão da composição.'
        : 'O clima, os equipamentos e as atividades passam a ser os dos lançamentos do dia. O índice de chuva, o efetivo, o expediente, as ocorrências, os comentários e as fotos escolhidas ficam como estão.',
      confirmLabel: 'Montar de novo'
    })
    if (ok) setForm(aplicarMontagem(form, r.data))
  }

  const descartar = (): void => {
    setTentou(false)
    if (d) {
      const f = formDoDiario(d, fotosGravadas.data ?? [], p?.fotos ?? [])
      setForm(f)
      setBase(assinatura(f))
    } else {
      setForm(null)
      setBase(null)
    }
  }

  const gerarPdf = async (): Promise<void> => {
    if (!form) return
    setGerando('Preparando…')
    try {
      await imprimirDia({
        cab: { empresa: empresaNome, obra, contratos },
        data,
        form,
        situacao: aprovado ? 'aprovado' : 'rascunho',
        numero,
        aprovado_em: aprovado ? (d?.aprovado_em ?? null) : null,
        aprovado_por_nome: aprovado ? (d?.aprovado_por_nome ?? null) : null,
        demandas: podeMontar ? (p?.demandas ?? []) : null,
        retrato,
        aoAvancar: setGerando
      })
      toast.success('PDF aberto para impressão: escolha "Salvar como PDF".')
    } catch (e) {
      toast.error(`Não foi possível gerar o PDF. ${(e as Error).message}`)
    } finally {
      setGerando(null)
    }
  }

  const enviar = async (existente?: 'usar'): Promise<void> => {
    if (!d) return
    try {
      const r = await acaoConector.mutateAsync({
        acao: 'enviar',
        obra_id: obra.id,
        diario_id: d.id,
        ...(existente ? { existente } : {})
      })
      toast.success(
        `Diário gravado no sistema de diário${r.externo?.numero != null ? ` (relatório nº ${String(r.externo.numero)})` : ''}.`
      )
    } catch (e) {
      if (relatorioExistente(e)) {
        const ok = await confirm({
          title: 'O dia já tem relatório no sistema de diário',
          description: `${e.message} Completar grava nele as atividades, as ocorrências, os comentários e as fotos deste diário e troca o horário, o clima, a mão de obra e os equipamentos pelos daqui. Para criar outro relatório no dia, use a aba Envio ao diário.`,
          confirmLabel: 'Completar o relatório de lá'
        })
        if (ok) await enviar('usar')
        return
      }
      toast.error(`O envio não foi aceito. ${(e as Error).message}`)
    }
  }

  // ── cabeçalho ──
  const titulo = `${maiuscula(nomeDiaSemana(diaSemanaIso(data)))}, ${dataBR(data)}`
  const meta: string[] = []
  if (podeMontar && p) meta.push(contar(p.lancamentos, 'lançamento no dia', 'lançamentos no dia'))
  // quem aprovou: o nome do retrato (o cliente não lê o perfil de quem aprovou)
  const aprovadoPor = retrato?.aprovado_por_nome ?? d?.aprovado_por_nome
  if (d?.situacao === 'aprovado' && d.aprovado_em)
    meta.push(`aprovado${aprovadoPor ? ` por ${aprovadoPor}` : ''} em ${dataHoraBR(d.aprovado_em)}`)
  else if (d)
    meta.push(
      `salvo${d.atualizado_por_nome ? ` por ${d.atualizado_por_nome}` : ''} em ${dataHoraBR(d.updated_at)}`
    )
  // o envio ao sistema de diário é assunto de quem planeja a obra (o cliente não vê)
  const tentativa = aprovado && podePlanejar ? frasePorTentativa(d?.externo) : null

  const motivoEnvio = !conector.status
    ? 'Lendo a situação do sistema de diário…'
    : !conector.status.conectada
      ? 'Conecte o sistema de diário em Gerencial › Integrações'
      : !conector.status.vinculo?.ativo
        ? 'Ligue esta obra a uma obra do sistema de diário (botão "Sistema de diário", no alto)'
        : undefined
  const motivoPdf =
    podeMontar && !retrato && proposta.isLoading ? 'Lendo as demandas atendidas no dia…' : undefined

  const acoes: ReactNode = (() => {
    if (futuro) return null
    if (!form) {
      if (!podeMontar) return null
      return (
        <>
          <Button
            size="sm"
            onClick={() => void montar()}
            disabled={proposta.isFetching}
            title={proposta.isFetching ? 'Lendo os lançamentos do dia…' : undefined}
          >
            <WandSparkles size={12} /> Montar a partir dos lançamentos
          </Button>
          {podePlanejar ? (
            <Button size="sm" variant="secondary" onClick={() => setForm(formVazio())}>
              Começar em branco
            </Button>
          ) : null}
        </>
      )
    }
    if (aprovado)
      return (
        <>
          <Button
            size="sm"
            onClick={() => void gerarPdf()}
            disabled={ocupado || !!motivoPdf}
            title={motivoPdf}
          >
            <FileDown size={12} /> {gerando ? 'Gerando…' : 'Baixar PDF'}
          </Button>
          {podePlanejar ? (
            <Button size="sm" variant="secondary" onClick={() => void reabrir()} disabled={ocupado}>
              <Unlock size={12} /> Reabrir
            </Button>
          ) : null}
          {conector.habilitado ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void enviar()}
              disabled={ocupado || !!motivoEnvio}
              title={motivoEnvio}
            >
              <Send size={12} />{' '}
              {acaoConector.isPending
                ? 'Enviando…'
                : d?.externo_id
                  ? 'Enviar de novo ao sistema de diário'
                  : 'Enviar ao sistema de diário'}
            </Button>
          ) : null}
        </>
      )
    return (
      <>
        {editavel ? (
          <>
            <Button
              size="sm"
              onClick={() => void aoSalvar()}
              disabled={ocupado || !sujo}
              title={!sujo ? 'Nada a salvar' : undefined}
            >
              <Save size={12} /> {salvar.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void aprovar()} disabled={ocupado}>
              <Lock size={12} /> Aprovar
            </Button>
          </>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void gerarPdf()}
          disabled={ocupado || !!motivoPdf}
          title={motivoPdf}
        >
          <FileDown size={12} /> {gerando ? 'Gerando…' : 'Prévia do PDF'}
        </Button>
        {editavel ? (
          <Dropdown
            align="end"
            trigger={
              <Button size="sm" variant="ghost" disabled={ocupado}>
                Mais <ChevronDown size={12} />
              </Button>
            }
          >
            <DropdownItem
              onClick={() => void montar()}
              disabled={!podeMontar}
              title={!podeMontar ? 'Só a equipe da obra monta o diário' : undefined}
            >
              <WandSparkles size={12} /> Montar de novo a partir dos lançamentos
            </DropdownItem>
            <DropdownItem
              onClick={descartar}
              disabled={!sujo}
              title={!sujo ? 'Nada a descartar' : undefined}
            >
              <RotateCcw size={12} /> Descartar as alterações
            </DropdownItem>
            {d ? (
              <>
                <DropdownSeparator />
                <DropdownItem variant="danger" onClick={() => void excluirRascunho()}>
                  Excluir o rascunho
                </DropdownItem>
              </>
            ) : null}
          </Dropdown>
        ) : null}
      </>
    )
  })()

  return (
    <section aria-labelledby="diario-dia-titulo" className="space-y-4" data-diario-editor>
      <div className="flex flex-wrap items-start justify-between gap-3 rounded border border-border bg-bg-panel px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="diario-dia-titulo" className="text-lg font-semibold text-text">
              {titulo}
            </h2>
            {d ? (
              <Badge variant={aprovado ? 'success' : 'accent'}>
                {rotuloDaSituacao(d.situacao, d.aprovado_em, d.externo_id)}
              </Badge>
            ) : form ? (
              <Badge variant="warn">Ainda não salvo</Badge>
            ) : (
              <Badge variant="outline">Sem diário</Badge>
            )}
            {numero ? <Badge>{tituloRdo(numero)}</Badge> : null}
          </div>
          {meta.length ? (
            <p className="mt-0.5 text-sm text-text-muted">{maiuscula(meta.join(' · '))}.</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sujo ? (
            <span role="status" className="text-sm text-warn">
              {d ? 'Alterações não salvas' : 'Diário ainda não salvo'}
            </span>
          ) : null}
          {acoes}
        </div>
      </div>

      {gerando ? (
        <p role="status" className="text-sm text-text-muted">
          {gerando}
        </p>
      ) : null}
      {aprovado && podePlanejar ? (
        <p className="flex items-center gap-1.5 text-sm text-text-muted">
          <Lock size={13} aria-hidden /> Aprovado: o conteúdo e as fotos estão travados. Para
          alterar, reabra o diário.
        </p>
      ) : null}
      {tentativa ? (
        <p
          role="status"
          className={cn(
            'rounded border px-3 py-2 text-sm',
            tentativa.tom === 'success' && 'border-success/40 bg-success/10 text-text',
            tentativa.tom === 'warn' && 'border-warn/40 bg-warn/10 text-text',
            tentativa.tom === 'danger' && 'border-danger/40 bg-danger/10 text-text'
          )}
          data-testid="diario-tentativa-envio"
        >
          {tentativa.texto}
        </p>
      ) : null}
      {p?.avisos?.length ? (
        <ul className="space-y-1 text-sm text-warn">
          {p.avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}

      {diario.isLoading || (d && fotosGravadas.isLoading) ? (
        <Carregando texto="Lendo o diário do dia…" />
      ) : diario.error || fotosGravadas.error ? (
        <ErroConsulta
          erro={diario.error ?? fotosGravadas.error}
          oQue="o diário do dia"
          aoTentar={() => {
            void diario.refetch()
            void fotosGravadas.refetch()
          }}
        />
      ) : !form ? (
        <SemDiario
          futuro={futuro}
          podeMontar={podeMontar}
          proposta={
            p
              ? {
                  lancamentos: p.lancamentos,
                  atividades: p.atividades.length,
                  equipamentos: p.equipamentos.length,
                  fotos: p.fotos_total
                }
              : null
          }
          carregando={proposta.isLoading}
          erro={proposta.error}
          aoTentar={() => void proposta.refetch()}
        />
      ) : (
        <>
          <Secao
            titulo="Clima e expediente"
            nota={
              p && p.chuva.lancamentos > 0
                ? `${contar(p.chuva.lancamentos, 'lançamento marcou', 'lançamentos marcaram')} chuva${p.chuva.frentes.length ? ` (${p.chuva.frentes.join(', ')})` : ''}`
                : undefined
            }
          >
            <div className="grid gap-3 sm:grid-cols-3">
              {DIARIO_PERIODOS.map((per) => (
                <Campo key={per} rotulo={rotuloDiarioPeriodo(per)}>
                  <Select
                    value={form.clima[per] ?? ''}
                    disabled={!editavel}
                    title={!editavel ? motivoTravado : undefined}
                    className={LEITURA}
                    onChange={(e) =>
                      mudar({
                        clima: {
                          ...form.clima,
                          [per]: (e.target.value || null) as DiarioClimaCondicao | null
                        }
                      })
                    }
                  >
                    <option value="">Não informado</option>
                    {DIARIO_CLIMA_CONDICOES.map((c) => (
                      <option key={c} value={c}>
                        {rotuloDiarioClima(c)}
                      </option>
                    ))}
                  </Select>
                </Campo>
              ))}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Campo
                rotulo="Chuva (mm)"
                dica="Índice do pluviômetro, quando houver."
                erro={erros.chuva_mm}
              >
                <Input
                  mascara="decimal"
                  casas={1}
                  value={form.chuva_mm}
                  disabled={!editavel}
                  title={!editavel ? motivoTravado : undefined}
                  className={LEITURA}
                  onChange={(e) => mudar({ chuva_mm: e.target.value })}
                />
              </Campo>
              <Campo
                rotulo="Início do expediente"
                dica={origemTexto(!d ? p?.expediente_origem : null) ?? undefined}
                erro={erros.expediente_inicio}
              >
                <Input
                  type="time"
                  value={form.expediente_inicio}
                  disabled={!editavel}
                  title={!editavel ? motivoTravado : undefined}
                  className={LEITURA}
                  onChange={(e) => mudar({ expediente_inicio: e.target.value })}
                />
              </Campo>
              <Campo rotulo="Fim do expediente" erro={erros.expediente_fim}>
                <Input
                  type="time"
                  value={form.expediente_fim}
                  disabled={!editavel}
                  title={!editavel ? motivoTravado : undefined}
                  className={LEITURA}
                  onChange={(e) => mudar({ expediente_fim: e.target.value })}
                />
              </Campo>
            </div>
          </Secao>

          {usarComposicao ? (
            <Secao
              titulo="Efetivo e equipamentos"
              nota={
                origemTexto(!d ? p?.efetivo_origem : null) ??
                'A administração da obra e as equipes de campo do dia.'
              }
            >
              <ComposicaoDiario
                form={form}
                equipes={p?.equipes_da_obra ?? []}
                administracao={p?.administracao ?? []}
                erros={erros}
                trava={trava}
                podeEditarEstrutura={podePlanejar}
                aoMudar={(partes) => mudar(partes)}
                aoEditarEstrutura={() => setEditandoAdm(true)}
              />
            </Secao>
          ) : (
            <div className="grid gap-4 2xl:grid-cols-2">
              <Secao
                titulo="Efetivo"
                nota={origemTexto(!d ? p?.efetivo_origem : null) ?? undefined}
              >
                <TabelaEfetivo
                  linhas={form.efetivo}
                  erros={erros}
                  trava={trava}
                  aoMudar={(efetivo) => mudar({ efetivo })}
                />
              </Secao>
              <Secao titulo="Equipamentos">
                <TabelaEquipamentos
                  linhas={form.equipamentos}
                  erros={erros}
                  trava={trava}
                  aoMudar={(equipamentos) => mudar({ equipamentos })}
                />
              </Secao>
            </div>
          )}

          <Secao
            titulo="Atividades"
            nota="Por frente, serviço, local e lado; cada linha na unidade do serviço."
          >
            <TabelaAtividades
              linhas={form.atividades}
              erros={erros}
              trava={trava}
              aoMudar={(atividades) => mudar({ atividades })}
            />
          </Secao>

          {!retrato && podeMontar && p?.programacao.length ? (
            <Secao
              titulo="Programação do dia"
              nota="Os itens da programação da semana marcados para este dia e o que foi lançado neles."
            >
              <ul className="divide-y divide-border">
                {p.programacao.map((it) => {
                  const feito = it.lancamentos_no_dia > 0
                  const linha = textoDaProgramacao(it)
                  return (
                    <li
                      key={it.item_id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="text-text">{linha}</span>
                        <span className="block text-text-muted">
                          {[
                            it.frente,
                            feito
                              ? contar(
                                  it.lancamentos_no_dia,
                                  'lançamento no dia',
                                  'lançamentos no dia'
                                )
                              : 'sem lançamento no dia',
                            it.percentual_semana != null
                              ? `${String(it.percentual_semana).replace('.', ',')}% da semana`
                              : null
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Badge variant={feito ? 'success' : 'warn'}>
                          {feito ? 'Atendida no dia' : 'Não atendida no dia'}
                        </Badge>
                        {!feito && editavel ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              mudar({
                                ocorrencias: [
                                  form.ocorrencias.trim(),
                                  `Programado e não executado: ${linha}.`
                                ]
                                  .filter(Boolean)
                                  .join('\n\n')
                              })
                            }
                          >
                            <StickyNote size={12} /> Anotar em ocorrências
                          </Button>
                        ) : null}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </Secao>
          ) : null}

          {retrato || podeMontar ? (
            <Secao
              titulo="Demandas atendidas no dia"
              nota={
                retrato
                  ? 'Como estavam na aprovação (é o que o PDF mostra).'
                  : 'Vêm do atendimento das demandas do cliente.'
              }
            >
              {!retrato && proposta.isLoading ? (
                <Carregando texto="Lendo as demandas…" />
              ) : !demandasDoDia?.length ? (
                <p className="text-sm text-text-muted">Nenhuma demanda atendida neste dia.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {demandasDoDia.map((dm) => (
                    <li key={dm.demanda_item_id} className="py-2 text-sm">
                      <span className="font-medium text-text">
                        {dm.tipo} {dm.numero} · item {dm.item}
                      </span>{' '}
                      <span className="text-text">
                        {[dm.elemento, dm.acao].filter(Boolean).join(' — ')}
                      </span>
                      <span className="block text-text-muted">
                        {[
                          [dm.local, dm.km_texto ? `km ${dm.km_texto}` : null]
                            .filter(Boolean)
                            .join(' '),
                          dm.lado_rotulo,
                          dm.atendido_em ? `atendido em ${dataHoraBR(dm.atendido_em)}` : null,
                          dm.atendido_por_nome ? `por ${dm.atendido_por_nome}` : null,
                          contar(dm.fotos_correcao, 'foto de correção', 'fotos de correção')
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {dm.obs ? <span className="block text-text-muted">{dm.obs}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Secao>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <Secao titulo="Ocorrências">
              <textarea
                aria-label="Ocorrências do dia"
                value={form.ocorrencias}
                rows={4}
                maxLength={20000}
                disabled={!editavel}
                title={!editavel ? motivoTravado : undefined}
                placeholder={editavel ? 'Ex.: paralisação por chuva das 13h às 15h' : undefined}
                onChange={(e) => mudar({ ocorrencias: e.target.value })}
                className={`${AREA_TEXTO} ${LEITURA}`}
              />
            </Secao>
            <Secao titulo="Comentários">
              <textarea
                aria-label="Comentários do dia"
                value={form.comentarios}
                rows={4}
                maxLength={20000}
                disabled={!editavel}
                title={!editavel ? motivoTravado : undefined}
                onChange={(e) => mudar({ comentarios: e.target.value })}
                className={`${AREA_TEXTO} ${LEITURA}`}
              />
            </Secao>
          </div>

          <Secao
            titulo="Fotos"
            nota={editavel ? 'Escolha as fotos do relatório, a ordem e a legenda.' : undefined}
          >
            <FotosDiario
              escolhidas={form.fotos}
              candidatas={candidatas}
              editavel={editavel}
              motivoTravado={motivoTravado}
              erros={erros}
              aoMudar={(fotos) => mudar({ fotos })}
            />
          </Secao>
        </>
      )}
      {editandoAdm ? (
        <AdministracaoDialog
          obraId={obra.id}
          itens={p?.administracao ?? []}
          onClose={() => setEditandoAdm(false)}
        />
      ) : null}
    </section>
  )
}

function SemDiario({
  futuro,
  podeMontar,
  proposta,
  carregando,
  erro,
  aoTentar
}: {
  futuro: boolean
  podeMontar: boolean
  proposta: { lancamentos: number; atividades: number; equipamentos: number; fotos: number } | null
  carregando: boolean
  erro: unknown
  aoTentar: () => void
}): ReactNode {
  let texto: ReactNode
  if (futuro) texto = 'Dia futuro: o diário ainda não pode ser feito.'
  else if (!podeMontar) texto = 'Sem diário aprovado neste dia.'
  else if (carregando) return <Carregando texto="Lendo os lançamentos do dia…" />
  else if (erro)
    return <ErroConsulta erro={erro} oQue="os lançamentos do dia" aoTentar={aoTentar} />
  else if (proposta)
    texto = proposta.lancamentos
      ? `Nenhum diário neste dia. Os lançamentos dão ${contar(proposta.atividades, 'atividade', 'atividades')}, ${contar(proposta.equipamentos, 'equipamento', 'equipamentos')} e ${contar(proposta.fotos, 'foto', 'fotos')} para o relatório: use "Montar a partir dos lançamentos".`
      : 'Nenhum diário e nenhum lançamento neste dia. Monte assim mesmo (o efetivo e o expediente vêm do último diário) ou comece em branco.'
  else texto = 'Nenhum diário neste dia.'
  return (
    <div className="rounded border border-dashed border-border-strong bg-bg-panel px-4 py-6 text-sm text-text-muted">
      {texto}
    </div>
  )
}
