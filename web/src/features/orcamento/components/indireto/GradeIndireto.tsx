/**
 * Composição mês a mês de um custo indireto (indireto analítico): uma linha por insumo (recurso do cadastro, de
 * qualquer grupo e unidade), uma coluna por mês da obra, a célula é a quantidade do mês. O custo vem do preço
 * vigente do recurso; o total do mês é a soma de quantidade × preço arredondada em centavos (a mesma regra do
 * banco, em `lib/indireto/grade`), e o total do item é a soma dos meses.
 *
 * Grava sozinha (`useEdicaoGradeIndireto`): cada mudança vai ao banco depois de uma pausa curta, com a versão lida.
 */
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type ReactNode
} from 'react'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { ArrowLeft, CalendarRange, Download, FileUp, Minus, Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Carregando, ErroConsulta, EstadoGravacao } from '@/components/ui/estado'
import { ListaPesquisavel, type OpcaoLista } from '@/components/ui/lista-pesquisavel'
import { CLASSE_ROTULO_GRADE, CelulaNumerica, focarCelula } from '@/components/ui/grade-numerica'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { CadeiaTravaBanner } from '@/features/orcamento/components/CadeiaTravaBanner'
import { useCadeiaTrava } from '@/features/planejamento/hooks/planejamentos'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useEmpresaAtual } from '@/hooks/useEmpresaAtual'
import { useAuthStore } from '@/stores/auth-store'
import {
  custoDoInsumo,
  custoPorMes,
  totalDaGrade,
  type GradeIndireto as GradeIndiretoTipo,
  type InsumoIndireto
} from '@/lib/indireto/grade'
import { MAX_MESES, calendarioDoMes, rotuloMes, type AncoraMeses } from '@/lib/indireto/meses'
import { ehBloco, linhasDoBloco } from '@/lib/tabelas/colar-bloco'
import { formatNumber } from '@/lib/format'
import { fmtBRL } from '@/lib/money'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { downloadBlob } from '@/lib/xlsx/download'
import { exportarGradeIndireto } from '@/lib/xlsx/templates/indireto-grade'
import { RECURSO_GRUPO_LABEL, type Indireto, type RecursoGrupo } from '@/types/orcamento'
import { useRecursos } from '../../hooks/recursos'
import { useDefinirModoIndireto, usePlanoDosMeses } from '../../hooks/indireto'
import { useEdicaoGradeIndireto, type MudancaCelula } from '../../hooks/indireto-grade'
import { NewRecursoDialog } from '../../modals/NewRecursoDialog'
import { ImportGradeIndiretoDialog } from '../../modals/ImportGradeIndiretoDialog'
import { detalheDoErro } from '../../lib/erro'

/** Ordem dos grupos na grade e na escolha do insumo: o administrativo, que é o comum no indireto, primeiro. */
const ORDEM_GRUPOS_INDIRETO: RecursoGrupo[] = ['ADM', 'MO', 'MVE', 'COMBUSTIVEL', 'MATERIAL']

// colunas fixas: insumo, unidade e custo unitário (larguras em px; o deslocamento das fixas sai daqui)
const L_INSUMO = 248
const L_UNIDADE = 64
const L_CUSTO = 112
const L_MES = 104
const L_TOTAL_QTD = 104
const L_TOTAL_RS = 136
const ESQ_UNIDADE = L_INSUMO
const ESQ_CUSTO = L_INSUMO + L_UNIDADE

const ROTULO = CLASSE_ROTULO_GRADE
const CUSTO_UNIT = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4
})
const somaQtd = (i: InsumoIndireto, meses: number): number =>
  Math.round(
    Object.entries(i.qtd).reduce((s, [k, v]) => (Number(k) <= meses ? s + v : s), 0) * 10_000
  ) / 10_000

export function GradeIndireto({ indiretoId }: { indiretoId: string }): ReactNode {
  const navigate = useNavigate()
  const ed = useEdicaoGradeIndireto(indiretoId)
  const { consulta } = ed
  const voltar = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void navigate({ to: '/orcamento/obra/indireto' })}
    >
      <ArrowLeft size={12} aria-hidden /> Voltar para os custos indiretos
    </Button>
  )

  if (consulta.isLoading)
    return (
      <Moldura titulo="Composição mês a mês" acoes={voltar}>
        <Carregando texto="Carregando a composição…" className="px-5 py-4" />
      </Moldura>
    )
  if (consulta.error)
    return (
      <Moldura titulo="Composição mês a mês" acoes={voltar}>
        <div className="p-5">
          <ErroConsulta
            erro={consulta.error}
            oQue="a composição do indireto"
            aoTentar={() => void consulta.refetch()}
          />
        </div>
      </Moldura>
    )
  const lida = consulta.data
  if (!lida)
    return (
      <Moldura titulo="Composição mês a mês" acoes={voltar}>
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon="briefcase"
            title="Custo indireto não encontrado"
            description="Ele pode ter sido excluído. Volte para a lista e escolha outro custo indireto."
            action={
              <Button size="sm" onClick={() => void navigate({ to: '/orcamento/obra/indireto' })}>
                Abrir a lista de custos indiretos
              </Button>
            }
          />
        </div>
      </Moldura>
    )
  if (!lida.grade)
    return (
      <ItemValorFechado
        item={lida.item}
        voltar={voltar}
        aoConverter={() => void consulta.refetch()}
      />
    )
  if (!ed.grade)
    return (
      <Moldura titulo={`${lida.item.codigo} ${lida.item.descricao}`} acoes={voltar}>
        <Carregando texto="Carregando a composição…" className="px-5 py-4" />
      </Moldura>
    )
  return <Editor ed={ed} grade={ed.grade} item={lida.item} voltar={voltar} />
}

function Moldura({
  titulo,
  subtitulo,
  acoes,
  children
}: {
  titulo: string
  subtitulo?: string
  acoes?: ReactNode
  children: ReactNode
}): ReactNode {
  return (
    <div className="flex h-full flex-col">
      <PageHeader title={titulo} subtitle={subtitulo} actions={acoes} />
      {children}
    </div>
  )
}

/** Item de valor fechado aberto pela rota da grade: explica e oferece a conversão. */
function ItemValorFechado({
  item,
  voltar,
  aoConverter
}: {
  item: Indireto
  voltar: ReactNode
  aoConverter: () => void
}): ReactNode {
  const role = useAuthStore((s) => s.profile?.role)
  const { data: trava, isLoading: travaCarregando } = useCadeiaTrava(item.obra_id)
  const definir = useDefinirModoIndireto()
  const pode =
    (role === 'god' || role === 'adm' || role === 'engenheiro') && !travaCarregando && !trava
  const converter = async (): Promise<void> => {
    try {
      await definir.mutateAsync({ id: item.id, obra_id: item.obra_id, modo: 'analitico' })
      toast.success('O custo indireto passou a ser uma composição mês a mês.')
      aoConverter()
    } catch (e) {
      toast.error(`Não foi possível mudar o modo. ${detalheDoErro(e) ?? 'Tente de novo.'}`)
    }
  }
  return (
    <Moldura titulo={`${item.codigo} ${item.descricao}`} subtitulo="Custo indireto" acoes={voltar}>
      <CadeiaTravaBanner obraId={item.obra_id} />
      <div className="flex flex-1 items-center justify-center">
        <EmptyState
          icon="briefcase"
          title="Este custo indireto é de valor fechado"
          description={`O valor (${fmtBRL(item.valor_total)}) é informado no cadastro do item. Para planejar a quantidade de cada insumo mês a mês, mude o item para composição mês a mês: o total passa a ser a soma da grade e fica zero até ela ser preenchida.`}
          action={
            <Button
              size="sm"
              onClick={() => void converter()}
              disabled={!pode || definir.isPending}
              title={
                pode
                  ? undefined
                  : trava
                    ? 'O orçamento está travado por uma linha de base.'
                    : 'Seu perfil não permite editar o orçamento.'
              }
            >
              {definir.isPending ? 'Mudando…' : 'Mudar para composição mês a mês'}
            </Button>
          }
        />
      </div>
    </Moldura>
  )
}

type Edicao = ReturnType<typeof useEdicaoGradeIndireto>

function Editor({
  ed,
  grade,
  item,
  voltar
}: {
  ed: Edicao
  grade: GradeIndiretoTipo
  item: Indireto
  voltar: ReactNode
}): ReactNode {
  const confirm = useConfirm()
  const role = useAuthStore((s) => s.profile?.role)
  const empresa = useEmpresaAtual()
  const scope = useCurrentScope()
  const obraId = item.obra_id
  const { data: trava, isLoading: travaCarregando } = useCadeiaTrava(obraId)
  const podeEditar =
    (role === 'god' || role === 'adm' || role === 'engenheiro') && !travaCarregando && !trava
  const motivo = podeEditar
    ? undefined
    : travaCarregando
      ? 'Conferindo se o orçamento está travado…'
      : trava
        ? `Somente leitura: ${trava.replace(/\s+[—–]\s+/g, ', ').replace(/\.$/, '')}.`
        : 'Seu perfil não permite editar o orçamento.'
  const { data: plano } = usePlanoDosMeses(obraId)
  const ancora = plano?.ancora ?? null
  const { data: recursos = [] } = useRecursos(obraId)
  const [novoRecurso, setNovoRecurso] = useState(false)
  const [importar, setImportar] = useState(false)
  const [exportando, setExportando] = useState(false)

  const meses = grade.meses
  const custos = useMemo(() => custoPorMes(grade), [grade])
  const total = useMemo(() => totalDaGrade(grade), [grade])
  const maior = custos.reduce((m, v, i) => (v > (custos[m] ?? 0) ? i : m), 0)
  const semPreco = grade.insumos.filter((i) => i.preco === null).length

  // recursos que ainda não estão na grade, o administrativo primeiro
  const opcoes = useMemo<OpcaoLista[]>(() => {
    const naGrade = new Set(grade.insumos.map((i) => i.recurso_id))
    return recursos
      .filter((r) => r.ativo && !naGrade.has(r.id))
      .sort(
        (a, b) =>
          ORDEM_GRUPOS_INDIRETO.indexOf(a.grupo) - ORDEM_GRUPOS_INDIRETO.indexOf(b.grupo) ||
          a.nome.localeCompare(b.nome, 'pt-BR')
      )
      .map((r) => ({
        valor: r.id,
        rotulo: r.codigo ? `${r.codigo} ${r.nome}` : r.nome,
        dica: `${RECURSO_GRUPO_LABEL[r.grupo]} · ${r.unidade}${
          r.preco_vigente == null
            ? ' · sem preço'
            : ` · R$ ${CUSTO_UNIT.format(Number(r.preco_vigente))}`
        }`
      }))
  }, [recursos, grade.insumos])

  const adicionarRecurso = (id: string): void => {
    const r = recursos.find((x) => x.id === id)
    if (!r) return
    ed.adicionar({
      recurso_id: r.id,
      codigo: r.codigo,
      nome: r.nome,
      grupo: r.grupo,
      unidade: r.unidade,
      preco: r.preco_vigente == null ? null : Number(r.preco_vigente)
    })
  }

  const comQuantidadeAlem = (n: number): { celulas: number; insumos: number } => {
    let celulas = 0
    let insumos = 0
    for (const i of grade.insumos) {
      const c = Object.keys(i.qtd).filter((k) => Number(k) > n).length
      celulas += c
      if (c) insumos++
    }
    return { celulas, insumos }
  }

  const removerUltimoMes = async (): Promise<void> => {
    const fora = comQuantidadeAlem(meses - 1)
    if (fora.celulas > 0) {
      const ok = await confirm({
        title: `Remover o ${rotuloMes(meses, ancora)}?`,
        description: `${contar(fora.insumos, 'insumo tem', 'insumos têm')} quantidade nesse mês (${fmtBRL(custos[meses - 1] ?? 0)}). As quantidades saem da grade.`,
        confirmLabel: 'Remover o mês',
        variant: 'danger'
      })
      if (!ok) return
    }
    ed.setMeses(meses - 1)
  }

  const ajustarAoPlano = async (): Promise<void> => {
    const alvo = plano?.meses
    if (!alvo || alvo === meses) return
    if (alvo < meses) {
      const fora = comQuantidadeAlem(alvo)
      if (fora.celulas > 0) {
        const corte = custos.slice(alvo).reduce((s, v) => s + v, 0)
        const ok = await confirm({
          title: `Ajustar a grade a ${contar(alvo, 'mês', 'meses')}?`,
          description: `Do Mês ${alvo + 1} ao Mês ${meses} há ${contar(fora.celulas, 'quantidade', 'quantidades')} (${fmtBRL(corte)}) que saem da grade.`,
          confirmLabel: 'Ajustar e apagar',
          variant: 'danger'
        })
        if (!ok) return
      }
    }
    ed.setMeses(alvo)
  }

  const exportar = async (): Promise<void> => {
    setExportando(true)
    try {
      const blob = await exportarGradeIndireto(
        {
          empresaNome: empresa?.nome ?? '',
          obraCodigo: scope.obraId === item.obra_id ? (scope.obra?.codigo ?? '') : '',
          obraNome: scope.obraId === item.obra_id ? (scope.obra?.nome ?? '') : ''
        },
        grade,
        ancora,
        item
      )
      downloadBlob(blob, `indireto-${item.codigo.replace(/[^\w.-]+/g, '_')}-mes-a-mes.xlsx`)
    } catch (e) {
      toast.error(`Não foi possível exportar a grade. ${detalheDoErro(e) ?? ''}`.trim())
    } finally {
      setExportando(false)
    }
  }

  const tituloPlano = plano?.plano
    ? plano.plano.is_baseline
      ? `a linha de base "${plano.plano.nome}"`
      : `o plano em edição "${plano.plano.nome}"`
    : null
  const difere = plano?.meses != null && plano.meses !== meses
  const motivoAjustar = !podeEditar
    ? motivo
    : !plano?.plano
      ? 'A obra não tem plano: crie o plano no cronograma.'
      : plano.meses == null
        ? 'O plano ainda não tem tarefas nem prazo para dar o número de meses.'
        : !difere
          ? `A grade já tem os ${contar(meses, 'mês', 'meses')} do plano.`
          : `Iguala a grade aos ${contar(plano.meses, 'mês', 'meses')} do plano`

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={`${item.codigo} ${item.descricao}`}
        subtitle="Custo indireto em composição mês a mês"
        actions={
          <>
            <EstadoGravacao gravacoes={[ed.estado]} />
            {voltar}
          </>
        }
      />
      <CadeiaTravaBanner obraId={obraId} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-5">
        <FaixaIndicadores rotulo="Resumo da composição">
          <Indicador rotulo="Total do item" valor={fmtBRL(total)} tamanho="sm">
            <span>soma dos meses, ao preço vigente</span>
          </Indicador>
          <Indicador rotulo="Meses" valor={String(meses)} tamanho="sm">
            <span>
              {ancora
                ? `${calendarioDoMes(1, ancora)} a ${calendarioDoMes(meses, ancora)}`
                : 'sem plano com data de início'}
            </span>
          </Indicador>
          <Indicador rotulo="Insumos" valor={String(grade.insumos.length)} tamanho="sm">
            {semPreco > 0 ? (
              <span className="text-warn">
                {contar(semPreco, 'sem preço', 'sem preço')}: conta zero
              </span>
            ) : (
              <span>do cadastro de recursos</span>
            )}
          </Indicador>
          <Indicador rotulo="Maior mês" valor={fmtBRL(custos[maior] ?? 0)} tamanho="sm">
            <span>{total > 0 ? rotuloMes(maior + 1, ancora) : 'sem custo planejado'}</span>
          </Indicador>
        </FaixaIndicadores>

        <div
          role="toolbar"
          aria-label="Ações da composição"
          className="flex flex-wrap items-center gap-x-4 gap-y-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            {podeEditar ? (
              <ListaPesquisavel
                opcoes={opcoes}
                valor={null}
                aoEscolher={(o) => adicionarRecurso(o.valor)}
                rotulo="Adicionar insumo à composição"
                placeholder="Adicionar insumo…"
                className="w-64"
              />
            ) : (
              <Button variant="secondary" size="sm" disabled title={motivo}>
                <Plus size={12} aria-hidden /> Adicionar insumo
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setNovoRecurso(true)}
              disabled={!podeEditar}
              title={motivo ?? 'Cadastrar um recurso que ainda não existe e pôr na composição'}
            >
              <Plus size={12} aria-hidden /> Novo recurso
            </Button>
          </div>
          <span className="h-5 w-px bg-border" aria-hidden />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => ed.setMeses(meses + 1)}
              disabled={!podeEditar || meses >= MAX_MESES}
              title={
                motivo ??
                (meses >= MAX_MESES
                  ? `A grade vai até ${MAX_MESES} meses.`
                  : `Acrescenta o ${rotuloMes(meses + 1, ancora)}`)
              }
            >
              <Plus size={12} aria-hidden /> Mês
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void removerUltimoMes()}
              disabled={!podeEditar || meses <= 1}
              title={
                motivo ??
                (meses <= 1
                  ? 'A grade precisa de ao menos um mês.'
                  : `Tira o ${rotuloMes(meses, ancora)}`)
              }
            >
              <Minus size={12} aria-hidden /> Remover o último mês
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void ajustarAoPlano()}
              disabled={!podeEditar || !difere}
              title={motivoAjustar}
            >
              <CalendarRange size={12} aria-hidden /> Ajustar ao plano
            </Button>
          </div>
          <span className="h-5 w-px bg-border" aria-hidden />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setImportar(true)}
              disabled={!podeEditar}
              title={motivo ?? 'Importar a grade de uma planilha no modelo do InfraWork'}
            >
              <FileUp size={12} aria-hidden /> Importar
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void exportar()}
              disabled={exportando}
              title="Baixar a grade na planilha do modelo (dá para editar e importar de volta)"
            >
              <Download size={12} aria-hidden /> {exportando ? 'Exportando…' : 'Exportar'}
            </Button>
          </div>
        </div>

        {difere && tituloPlano ? (
          <p role="status" className="text-sm text-text">
            <Badge variant="warn" className="mr-2">
              Meses
            </Badge>
            A grade tem {contar(meses, 'mês', 'meses')} e {tituloPlano} tem{' '}
            {contar(plano!.meses!, 'mês', 'meses')}
            {ancora
              ? ` (${calendarioDoMes(1, ancora)} a ${calendarioDoMes(plano!.meses!, ancora)})`
              : ''}
            . Use &quot;Ajustar ao plano&quot; para igualar.
          </p>
        ) : !plano?.plano && plano ? (
          <p className="text-sm text-text-muted">
            A obra ainda não tem plano: os meses aparecem sem o mês do calendário.
          </p>
        ) : null}

        <div className="min-h-0 flex-1 overflow-hidden rounded border border-border bg-bg-panel">
          <TabelaGrade
            insumos={grade.insumos}
            meses={meses}
            custos={custos}
            total={total}
            ancora={ancora}
            editavel={podeEditar}
            motivo={motivo}
            setCelulas={ed.setCelulas}
            aoRemover={async (ins) => {
              const q = Object.keys(ins.qtd).length
              if (q > 0) {
                const ok = await confirm({
                  title: `Tirar "${ins.nome}" da composição?`,
                  description: `As quantidades de ${contar(q, 'mês', 'meses')} (${fmtBRL(custoDoInsumo(ins, meses))}) saem da grade. O recurso continua no cadastro.`,
                  confirmLabel: 'Tirar da composição',
                  variant: 'danger'
                })
                if (!ok) return
              }
              ed.remover(ins.recurso_id)
            }}
          />
        </div>
      </div>

      <NewRecursoDialog
        open={novoRecurso}
        onOpenChange={setNovoRecurso}
        obraId={obraId}
        grupoInicial="ADM"
        aoCriar={(r) =>
          ed.adicionar({
            recurso_id: r.id,
            codigo: r.codigo,
            nome: r.nome,
            grupo: r.grupo,
            unidade: r.unidade,
            preco: r.preco
          })
        }
      />
      <ImportGradeIndiretoDialog
        open={importar}
        onOpenChange={setImportar}
        item={item}
        grade={grade}
        ancora={ancora}
        recursos={recursos}
        antesDeGravar={ed.gravarAgora}
        aoImportar={() => void ed.recarregar()}
      />
    </div>
  )
}

interface PropsTabela {
  insumos: InsumoIndireto[]
  meses: number
  custos: number[]
  total: number
  ancora: AncoraMeses | null
  editavel: boolean
  motivo?: string
  setCelulas: (m: MudancaCelula[]) => void
  aoRemover: (insumo: InsumoIndireto) => void
}

interface AcoesLinha {
  focar: (r: number, c: number) => void
  setCelula: (recursoId: string, mes: number, v: number | null) => void
  preencherDireita: (recursoId: string, mes: number, v: number | null) => void
  colar: (r: number, c: number, e: ClipboardEvent<HTMLInputElement>) => void
  remover: (insumo: InsumoIndireto) => void
}

function TabelaGrade({
  insumos,
  meses,
  custos,
  total,
  ancora,
  editavel,
  motivo,
  setCelulas,
  aoRemover
}: PropsTabela): ReactNode {
  const raiz = useRef<HTMLDivElement>(null)
  // grupos na ordem da grade; dentro do grupo, a ordem do insumo e o nome
  const grupos = useMemo(() => {
    const por = new Map<string, InsumoIndireto[]>()
    for (const i of insumos) por.set(i.grupo, [...(por.get(i.grupo) ?? []), i])
    const ordem = [
      ...ORDEM_GRUPOS_INDIRETO.filter((g) => por.has(g)),
      ...[...por.keys()].filter((g) => !ORDEM_GRUPOS_INDIRETO.includes(g as RecursoGrupo))
    ]
    return ordem.map((g) => ({
      grupo: g,
      insumos: por
        .get(g)!
        .slice()
        .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'))
    }))
  }, [insumos])
  const linhas = useMemo(() => grupos.flatMap((g) => g.insumos), [grupos])

  // as ações das linhas não mudam a cada desenho (as linhas são memorizadas): leem os dados mais recentes daqui
  const atual = useRef({ linhas, meses, setCelulas, aoRemover })
  useLayoutEffect(() => {
    atual.current = { linhas, meses, setCelulas, aoRemover }
  })
  const acoes = useMemo<AcoesLinha>(
    () => ({
      focar(r, c) {
        const { linhas: ls, meses: n } = atual.current
        if (r < 0 || r >= ls.length || c < 0 || c >= n) return
        focarCelula(raiz, r, c)
      },
      setCelula(recursoId, mes, v) {
        atual.current.setCelulas([{ recursoId, mes, valor: v }])
      },
      preencherDireita(recursoId, mes, v) {
        const { meses: n, setCelulas: mudar } = atual.current
        const m: MudancaCelula[] = []
        for (let k = mes; k <= n; k++) m.push({ recursoId, mes: k, valor: v })
        mudar(m)
      },
      colar(r, c, e) {
        const txt = e.clipboardData.getData('text')
        if (!ehBloco(txt)) return
        e.preventDefault()
        const { linhas: ls, meses: n, setCelulas: mudar } = atual.current
        const m: MudancaCelula[] = []
        let ruins = 0
        for (const l of linhasDoBloco(txt, r, c, ls.length, n, { linhasVazias: 'manter' })) {
          const ins = ls[l.r]!
          for (const cel of l.celulas) {
            if (cel.texto.trim() !== '' && (cel.valor === null || cel.valor < 0)) {
              ruins++
              continue
            }
            m.push({ recursoId: ins.recurso_id, mes: cel.c + 1, valor: cel.valor })
          }
        }
        mudar(m)
        if (ruins > 0)
          toast.warning(
            ruins === 1
              ? '1 célula colada não era um número e ficou como estava.'
              : `${ruins.toLocaleString('pt-BR')} células coladas não eram números e ficaram como estavam.`
          )
      },
      remover(insumo) {
        atual.current.aoRemover(insumo)
      }
    }),
    []
  )

  const colunasMes = useMemo(() => Array.from({ length: meses }, (_, i) => i + 1), [meses])
  const largura = L_INSUMO + L_UNIDADE + L_CUSTO + meses * L_MES + L_TOTAL_QTD + L_TOTAL_RS
  const fixa = 'sticky z-[5] bg-bg-panel group-hover:bg-bg-elevated'
  let r = -1

  return (
    <div
      ref={raiz}
      role="region"
      aria-label="Grade da composição mês a mês"
      tabIndex={editavel && linhas.length > 0 ? undefined : 0}
      className="h-full overflow-auto"
    >
      <table
        data-sem-ajuste=""
        aria-label="Quantidade de cada insumo por mês da obra, com o custo de cada mês e o total do item"
        className="border-separate border-spacing-0 text-xs"
        style={{ width: largura, minWidth: '100%' }}
      >
        <thead className="sticky top-0 z-10 bg-bg-elevated">
          <tr className={ROTULO}>
            <th
              scope="col"
              className="sticky left-0 z-20 border-b border-r border-border bg-bg-elevated px-2 py-1.5 text-left align-bottom"
              style={{ width: L_INSUMO, minWidth: L_INSUMO }}
            >
              Insumo
            </th>
            <th
              scope="col"
              className="sticky z-20 border-b border-border bg-bg-elevated px-2 py-1.5 text-left align-bottom"
              style={{ left: ESQ_UNIDADE, width: L_UNIDADE, minWidth: L_UNIDADE }}
            >
              Unidade
            </th>
            <th
              scope="col"
              className="sticky z-20 border-b border-r border-border bg-bg-elevated px-2 py-1.5 text-right align-bottom"
              style={{ left: ESQ_CUSTO, width: L_CUSTO, minWidth: L_CUSTO }}
              title="Preço vigente do recurso no cadastro"
            >
              Custo unit. (R$)
            </th>
            {colunasMes.map((k) => (
              <th
                key={k}
                scope="col"
                className="border-b border-border px-2 py-1.5 text-right align-bottom"
                style={{ width: L_MES, minWidth: L_MES }}
              >
                <div className="text-text">Mês {k}</div>
                {ancora ? (
                  <div className="font-normal normal-case tracking-normal">
                    {calendarioDoMes(k, ancora)}
                  </div>
                ) : null}
              </th>
            ))}
            <th
              scope="col"
              className="border-b border-l border-border px-2 py-1.5 text-right align-bottom"
              style={{ width: L_TOTAL_QTD, minWidth: L_TOTAL_QTD }}
            >
              Total (qtd)
            </th>
            <th
              scope="col"
              className="border-b border-border px-2 py-1.5 text-right align-bottom"
              style={{ width: L_TOTAL_RS, minWidth: L_TOTAL_RS }}
            >
              Total (R$)
            </th>
          </tr>
        </thead>
        {grupos.map((g) => {
          const totalGrupo = g.insumos.reduce((s, i) => s + custoDoInsumo(i, meses), 0)
          return (
            <tbody key={g.grupo}>
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={3}
                  className={cn(
                    'sticky left-0 z-[5] border-b border-r border-border bg-bg-elevated px-2 py-1 text-left',
                    ROTULO
                  )}
                >
                  {RECURSO_GRUPO_LABEL[g.grupo as RecursoGrupo] ?? g.grupo}
                  <span className="ml-1 font-normal normal-case tracking-normal">
                    · {contar(g.insumos.length, 'insumo', 'insumos')}
                  </span>
                </th>
                <td colSpan={meses + 1} className="border-b border-border bg-bg-elevated" />
                <td className="border-b border-border bg-bg-elevated px-2 py-1 text-right tabular text-text-muted">
                  {formatNumber(totalGrupo, 2)}
                </td>
              </tr>
              {g.insumos.map((ins) => {
                r++
                return (
                  <LinhaInsumo
                    key={ins.recurso_id}
                    r={r}
                    insumo={ins}
                    meses={meses}
                    colunasMes={colunasMes}
                    ancora={ancora}
                    editavel={editavel}
                    motivo={motivo}
                    acoes={acoes}
                    classeFixa={fixa}
                  />
                )
              })}
            </tbody>
          )
        })}
        {linhas.length === 0 ? (
          <tbody>
            <tr>
              <td colSpan={meses + 5} className="px-3 py-8 text-left text-sm text-text-muted">
                {editavel
                  ? 'A composição ainda não tem insumos. Use "Adicionar insumo" para escolher do cadastro de recursos (engenheiro, encarregado, caminhonete, diesel…) ou importe uma planilha.'
                  : 'A composição ainda não tem insumos.'}
              </td>
            </tr>
          </tbody>
        ) : null}
        <tfoot className="sticky bottom-0 z-10 bg-bg-elevated tabular">
          <tr className="text-text">
            <th
              scope="row"
              colSpan={3}
              className={cn(
                'sticky left-0 z-20 border-t border-r border-border bg-bg-elevated px-2 py-1.5 text-left',
                ROTULO
              )}
            >
              Custo do mês (R$)
            </th>
            {custos.map((v, i) => (
              <td
                key={i}
                className="border-t border-border px-2 py-1.5 text-right font-semibold"
                title={rotuloMes(i + 1, ancora)}
              >
                {v ? formatNumber(v, 2) : '—'}
              </td>
            ))}
            <td className="border-l border-t border-border" />
            <td className="border-t border-border px-2 py-1.5 text-right font-semibold">
              {fmtBRL(total)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/** Uma linha da grade. Memorizada: só redesenha quando o próprio insumo muda. */
const LinhaInsumo = memo(function LinhaInsumo({
  r,
  insumo: ins,
  meses,
  colunasMes,
  ancora,
  editavel,
  motivo,
  acoes,
  classeFixa
}: {
  r: number
  insumo: InsumoIndireto
  meses: number
  colunasMes: number[]
  ancora: AncoraMeses | null
  editavel: boolean
  motivo?: string
  acoes: AcoesLinha
  classeFixa: string
}): ReactNode {
  const nome = ins.codigo ? `${ins.codigo} ${ins.nome}` : ins.nome
  const totalQtd = somaQtd(ins, meses)
  const totalRs = custoDoInsumo(ins, meses)
  const commit = useCallback(
    (mes: number) => (v: number | null) => acoes.setCelula(ins.recurso_id, mes, v),
    [acoes, ins.recurso_id]
  )
  return (
    <tr className="group hover:bg-bg-hover/40">
      <th
        scope="row"
        className={cn(
          classeFixa,
          'left-0 border-b border-r border-border px-2 py-0.5 text-left font-normal'
        )}
        style={{ width: L_INSUMO, minWidth: L_INSUMO, maxWidth: L_INSUMO }}
      >
        <div className="flex items-center gap-1">
          <span
            className="min-w-0 flex-1 truncate text-text"
            title={ins.observacao ? `${nome}: ${ins.observacao}` : nome}
          >
            {ins.codigo ? <span className="tabular text-text-muted">{ins.codigo} </span> : null}
            {ins.nome}
          </span>
          {editavel ? (
            <IconButton
              size="sm"
              variant="danger"
              aria-label={`Tirar ${ins.nome} da composição`}
              onClick={() => acoes.remover(ins)}
              className="shrink-0"
            >
              <Trash2 size={12} aria-hidden />
            </IconButton>
          ) : null}
        </div>
      </th>
      <td
        className={cn(classeFixa, 'border-b border-border px-2 py-0.5 text-text-muted')}
        style={{ left: ESQ_UNIDADE, width: L_UNIDADE, minWidth: L_UNIDADE }}
      >
        <span className="block truncate" title={ins.unidade}>
          {ins.unidade}
        </span>
      </td>
      <td
        className={cn(classeFixa, 'border-b border-r border-border px-2 py-0.5 text-right tabular')}
        style={{ left: ESQ_CUSTO, width: L_CUSTO, minWidth: L_CUSTO }}
      >
        {ins.preco === null ? (
          <Badge
            variant="warn"
            title="O recurso está sem preço vigente e conta zero. Cadastre o preço em Orçamento › Recursos."
          >
            sem preço
          </Badge>
        ) : (
          CUSTO_UNIT.format(ins.preco)
        )}
      </td>
      {colunasMes.map((k) => (
        <td key={k} className="border-b border-border px-1 py-0.5 text-right">
          <CelulaNumerica
            r={r}
            c={k - 1}
            rotulo={`Quantidade de ${nome}, em ${ins.unidade}, ${rotuloMes(k, ancora)}`}
            valor={ins.qtd[String(k)] ?? 0}
            editavel={editavel}
            casas={4}
            onCommit={commit(k)}
            onNav={(dr, dc) => acoes.focar(r + dr, k - 1 + dc)}
            onPaste={(e) => acoes.colar(r, k - 1, e)}
            setasLaterais
            aoPreencherDireita={(v) => acoes.preencherDireita(ins.recurso_id, k, v)}
            title={motivo}
          />
        </td>
      ))}
      <td className="border-b border-l border-border px-2 py-0.5 text-right tabular text-text-muted">
        {totalQtd ? formatNumber(totalQtd, 4) : '—'}
      </td>
      <td className="border-b border-border px-2 py-0.5 text-right tabular text-text">
        {totalRs ? formatNumber(totalRs, 2) : '—'}
      </td>
    </tr>
  )
})
