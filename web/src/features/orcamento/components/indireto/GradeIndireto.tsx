/**
 * Composição mês a mês de um custo indireto (indireto analítico), no formato das planilhas de planejamento: grupos e
 * subgrupos com subtotal, uma linha por item e uma coluna por mês da obra (a célula é a quantidade do mês).
 *
 * A linha é do cadastro de recursos (mão de obra, equipamento, combustível…: preço vigente do recurso) ou avulsa
 * (aluguel, água, refeição…: descrição, unidade e preço da própria linha). O total do mês é a soma de quantidade ×
 * preço arredondada em centavos (a mesma regra do banco, em `lib/indireto/grade`); o total do item é a soma dos
 * meses. O subtotal do grupo soma as linhas e arredonda no fim.
 *
 * Grava sozinha (`useEdicaoGradeIndireto`): cada mudança vai ao banco depois de uma pausa curta, com a versão lida.
 *
 * Linha calculada pelo efetivo (refeição, alojamento, ônibus, EPI…): a quantidade de cada mês sai do efetivo do mês
 * (diretos do plano + linhas de pessoas), calculada pelo banco; a célula não é digitada. Quando o efetivo muda, a
 * grade avisa e "Atualizar" refaz as linhas calculadas.
 */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calculator,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Download,
  FileUp,
  FolderPlus,
  Ellipsis,
  ListPlus,
  Minus,
  Plus,
  RefreshCw,
  Split,
  Trash2,
  Users
} from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { Select } from '@/components/ui/select'
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from '@/components/ui/dropdown'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Carregando, ErroConsulta, EstadoGravacao } from '@/components/ui/estado'
import { ListaPesquisavel, type OpcaoLista } from '@/components/ui/lista-pesquisavel'
import {
  CLASSE_CAMPO_GRADE,
  CLASSE_ROTULO_GRADE,
  CelulaNumerica,
  LinhaEspaco,
  focarCelula,
  useLinhasVirtuais
} from '@/components/ui/grade-numerica'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { CadeiaTravaBanner } from '@/features/orcamento/components/CadeiaTravaBanner'
import { useCadeiaTrava } from '@/features/planejamento/hooks/planejamentos'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useEmpresaAtual } from '@/hooks/useEmpresaAtual'
import { usePermissao } from '@/hooks/usePermissao'
import {
  GRUPOS_SUGERIDOS,
  custoDoInsumo,
  custoPorMes,
  estruturaDaGrade,
  gruposDe,
  insumosDoGrupo,
  qtdDoInsumo,
  subtotalDoGrupo,
  totalDaGrade,
  type GradeIndireto as GradeIndiretoTipo,
  type GrupoIndireto,
  type InsumoIndireto,
  type LinhaEstrutura
} from '@/lib/indireto/grade'
import { MAX_MESES, calendarioDoMes, rotuloMes, type AncoraMeses } from '@/lib/indireto/meses'
import {
  REFEICOES_SUGERIDAS,
  descreverRegra,
  quantidadesDaRegra,
  type EfetivoDoMes,
  type EfetivoMesDetalhe
} from '@/lib/indireto/efetivo'
import { formatDateTimeShort } from '@/lib/format/date'
import { ehBloco, linhasDoBloco } from '@/lib/tabelas/colar-bloco'
import { formatNumber } from '@/lib/format'
import { fmtBRL } from '@/lib/money'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { downloadBlob } from '@/lib/xlsx/download'
import { exportarGradeIndireto } from '@/lib/xlsx/templates/indireto-grade'
import { RECURSO_GRUPO_LABEL, type Indireto, type RecursoGrupo } from '@/types/orcamento'
import { useRecursos } from '../../hooks/recursos'
import {
  useAplicarEfetivo,
  useDefinirModoIndireto,
  useEfetivoIndireto,
  usePlanoDosMeses
} from '../../hooks/indireto'
import {
  useEdicaoGradeIndireto,
  type EdicaoLinha,
  type MudancaCelula
} from '../../hooks/indireto-grade'
import { NewRecursoDialog } from '../../modals/NewRecursoDialog'
import { ImportGradeIndiretoDialog } from '../../modals/ImportGradeIndiretoDialog'
import { detalheDoErro } from '../../lib/erro'
import { RepartirQuantidadeDialog } from './RepartirQuantidadeDialog'
import { RegraLinhaDialog } from './RegraLinhaDialog'
import { EfetivoDialog } from './EfetivoDialog'

/** Ordem dos grupos do cadastro na escolha do recurso: o administrativo, que é o comum no indireto, primeiro. */
const ORDEM_GRUPOS_INDIRETO: RecursoGrupo[] = ['ADM', 'MO', 'MVE', 'COMBUSTIVEL', 'MATERIAL']

// colunas fixas: item, descrição, unidade e preço unitário (larguras em px; o deslocamento das fixas sai daqui)
const L_ITEM = 72
const L_DESC = 288
const L_UNIDADE = 64
const L_CUSTO = 112
const L_MES = 104
const L_TOTAL_QTD = 104
const L_TOTAL_RS = 136
/** efetivo de um mês como as linhas calculadas usam (só todos e os que comem) */
const soContas = (m: Record<string, EfetivoMesDetalhe>): Record<string, EfetivoDoMes> =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { todos: v.todos, comem: v.comem }]))
const ESQ_DESC = L_ITEM
const ESQ_UNIDADE = L_ITEM + L_DESC
const ESQ_CUSTO = L_ITEM + L_DESC + L_UNIDADE
/** colunas antes e depois dos meses (para o colSpan) */
const COLUNAS_FIXAS = 4
const COLUNAS_FIM = 2

const ROTULO = CLASSE_ROTULO_GRADE
const CUSTO_UNIT = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4
})
/** id do campo de busca do cadastro (o menu do grupo leva o foco para ele) */
const ID_BUSCA_RECURSO = 'grade-indireto-busca-recurso'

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
  const podeOrcamento = usePermissao('orcamento').edita
  const { data: trava, isLoading: travaCarregando } = useCadeiaTrava(item.obra_id)
  const definir = useDefinirModoIndireto()
  const pode = podeOrcamento && !travaCarregando && !trava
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

/** Depois de criar, o foco vai para a descrição da linha nova (ou o 1º mês, na do cadastro) ou o nome do grupo. */
type PedidoFoco = { tipo: 'linha' | 'grupo'; id: string; n: number } | null

/** Grupo na ordem da tela, para o destino das linhas novas e o "mover para". */
interface OpcaoGrupo {
  id: string
  nome: string
  numero: string
  nivel: 0 | 1
}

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
  const podeOrcamento = usePermissao('orcamento').edita
  const empresa = useEmpresaAtual()
  const scope = useCurrentScope()
  const obraId = item.obra_id
  const { data: trava, isLoading: travaCarregando } = useCadeiaTrava(obraId)
  const podeEditar = podeOrcamento && !travaCarregando && !trava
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
  const [repartirLinha, setRepartirLinha] = useState<InsumoIndireto | null>(null)
  const [regraLinha, setRegraLinha] = useState<InsumoIndireto | null>(null)
  const [verEfetivo, setVerEfetivo] = useState(false)
  const { data: efetivo } = useEfetivoIndireto(item.id)
  const aplicarEfetivo = useAplicarEfetivo()
  // o efetivo das linhas calculadas: o guardado no item (o que elas usam) ou, antes da primeira, o de agora
  const efetivoAgora = useMemo(() => soContas(efetivo?.meses ?? {}), [efetivo])
  const efetivoBase = efetivo?.usado?.meses ?? efetivoAgora
  const [recolhidos, setRecolhidos] = useState<Set<string>>(() => new Set())
  // destino das linhas novas: `undefined` = o primeiro grupo; '' = sem grupo
  const [destino, setDestino] = useState<string | undefined>(undefined)
  const [foco, setFoco] = useState<PedidoFoco>(null)

  const meses = grade.meses
  const grupos = gruposDe(grade)
  const estrutura = useMemo(() => estruturaDaGrade(grade), [grade])
  const custos = useMemo(() => custoPorMes(grade), [grade])
  const total = useMemo(() => totalDaGrade(grade), [grade])
  const maior = custos.reduce((m, v, i) => (v > (custos[m] ?? 0) ? i : m), 0)
  const semPreco = grade.insumos.filter((i) => i.preco === null).length
  const avulsas = grade.insumos.filter((i) => i.recurso_id === null).length
  const calculadas = grade.insumos.filter((i) => i.regra).length

  // só muda quando os grupos (ou a numeração deles) mudam: as linhas da grade não redesenham a cada célula
  const chaveGrupos = estrutura
    .flatMap((l) =>
      l.tipo === 'grupo' ? [`${l.grupo.id}:${l.numero}:${l.nivel}:${l.grupo.nome}`] : []
    )
    .join('|')
  const opcoesGrupo = useMemo<OpcaoGrupo[]>(
    () =>
      chaveGrupos
        ? chaveGrupos.split('|').map((s) => {
            const [id, numero, nivel, ...nome] = s.split(':')
            return { id: id!, numero: numero!, nivel: nivel === '1' ? 1 : 0, nome: nome.join(':') }
          })
        : [],
    [chaveGrupos]
  )
  const destinoEfetivo =
    destino === ''
      ? null
      : destino && opcoesGrupo.some((o) => o.id === destino)
        ? destino
        : (opcoesGrupo[0]?.id ?? null)

  // recursos do cadastro, o administrativo primeiro (o mesmo recurso pode entrar em mais de um grupo)
  const opcoes = useMemo<OpcaoLista[]>(() => {
    const naGrade = new Set(grade.insumos.map((i) => i.recurso_id).filter(Boolean))
    return recursos
      .filter((r) => r.ativo)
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
        }${naGrade.has(r.id) ? ' · já na composição' : ''}`
      }))
  }, [recursos, grade.insumos])

  const expandir = (id: string | null): void => {
    if (!id) return
    const pai = grupos.find((g) => g.id === id)?.parent_id ?? null
    setRecolhidos((s) => {
      if (!s.has(id) && !(pai && s.has(pai))) return s
      const n = new Set(s)
      n.delete(id)
      if (pai) n.delete(pai)
      return n
    })
  }

  const adicionarRecurso = (
    r: { id: string; codigo: string | null; nome: string; grupo: string; unidade: string },
    preco: number | null,
    grupoId: string | null = destinoEfetivo
  ): void => {
    expandir(grupoId)
    const id = ed.adicionar({
      recurso_id: r.id,
      codigo: r.codigo,
      nome: r.nome,
      grupo: r.grupo,
      unidade: r.unidade,
      preco,
      grupo_id: grupoId
    })
    if (id) setFoco({ tipo: 'linha', id, n: Date.now() })
  }

  const linhaAvulsa = (grupoId: string | null = destinoEfetivo): void => {
    expandir(grupoId)
    const id = ed.adicionar({
      recurso_id: null,
      codigo: null,
      nome: 'Nova linha',
      grupo: null,
      unidade: 'mês',
      preco: null,
      grupo_id: grupoId
    })
    if (id) setFoco({ tipo: 'linha', id, n: Date.now() })
  }

  const novoGrupo = (parentId: string | null = null): void => {
    expandir(parentId)
    const id = ed.criarGrupo({
      nome: parentId ? 'Novo subgrupo' : 'Novo grupo',
      parent_id: parentId
    })
    if (!id) return
    setDestino(id)
    setFoco({ tipo: 'grupo', id, n: Date.now() })
  }

  const gruposSugeridos = (): void => {
    let alimentacao = ''
    for (const nome of GRUPOS_SUGERIDOS) {
      const id = ed.criarGrupo({ nome })
      if (nome === 'Alimentação') alimentacao = id
    }
    // o grupo Alimentação já vem com café, almoço e jantar pelo efetivo (preço em branco)
    if (alimentacao)
      for (const r of REFEICOES_SUGERIDAS)
        ed.adicionar({
          recurso_id: null,
          codigo: null,
          nome: r.descricao,
          grupo: null,
          unidade: r.unidade,
          preco: null,
          grupo_id: alimentacao,
          regra: r.regra,
          regra_param: r.regra_param,
          qtd: quantidadesDaRegra(r.regra, r.regra_param, efetivoBase, meses)
        })
    setDestino(undefined)
    toast.success(
      `${contar(GRUPOS_SUGERIDOS.length, 'grupo criado', 'grupos criados')}, com café, almoço e jantar pelo efetivo em Alimentação (falta o preço). Renomeie, exclua ou acrescente o que precisar.`
    )
  }

  const atualizarEfetivo = async (): Promise<void> => {
    try {
      const rev = await ed.gravarAgora()
      const r = await aplicarEfetivo.mutateAsync({ id: item.id, rev })
      if (!r.ok) {
        toast.error(
          'A grade foi alterada em outra tela ou por outra pessoa e foi recarregada. Confira e use Atualizar de novo.'
        )
      } else {
        toast.success(
          `Linhas calculadas refeitas com o efetivo de agora. Total do item: ${fmtBRL(r.valor_total)}.`
        )
      }
      await ed.recarregar()
    } catch (e) {
      toast.error(
        `Não foi possível atualizar as linhas calculadas. ${detalheDoErro(e) ?? 'Tente de novo.'}`
      )
    }
  }

  const raizes = opcoesGrupo.filter((o) => o.nivel === 0).map((o) => o.id)
  const todosRecolhidos = raizes.length > 0 && raizes.every((id) => recolhidos.has(id))
  const alternarTodos = (): void => setRecolhidos(todosRecolhidos ? new Set() : new Set(raizes))

  const removerGrupo = async (g: GrupoIndireto): Promise<void> => {
    const linhas = insumosDoGrupo(grade, g.id)
    const subs = grupos.filter((x) => x.parent_id === g.id).length
    if (linhas.length > 0 || subs > 0) {
      const partes = [
        linhas.length
          ? `${contar(linhas.length, 'linha sai', 'linhas saem')} da composição (${fmtBRL(subtotalDoGrupo(grade, g.id).total)}).`
          : null,
        subs ? `${contar(subs, 'subgrupo sai', 'subgrupos saem')} junto.` : null,
        'Os recursos continuam no cadastro.'
      ]
      const ok = await confirm({
        title: `Excluir o grupo "${g.nome}"?`,
        description: partes.filter(Boolean).join(' '),
        confirmLabel: 'Excluir o grupo',
        variant: 'danger'
      })
      if (!ok) return
    }
    ed.removerGrupo(g.id)
  }

  const ordemGrupo = (g: GrupoIndireto, dir: -1 | 1): void => {
    const irmaos = grupos
      .filter((x) => (x.parent_id ?? null) === (g.parent_id ?? null))
      .sort((a, b) => a.ordem - b.ordem)
    const i = irmaos.findIndex((x) => x.id === g.id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= irmaos.length) return
    const ids = irmaos.map((x) => x.id)
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
    ed.ordenarGrupos(ids)
  }

  const ordemLinha = (ins: InsumoIndireto, dir: -1 | 1): void => {
    const ids = idsDasIrmas(estrutura, ins.insumo_id)
    const i = ids.indexOf(ins.insumo_id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
    ed.ordenarLinhas(ids)
  }

  const removerLinha = async (ins: InsumoIndireto): Promise<void> => {
    const q = Object.keys(ins.qtd).length
    if (q > 0) {
      const ok = await confirm({
        title: `Tirar "${ins.nome}" da composição?`,
        description: `As quantidades de ${contar(q, 'mês', 'meses')} (${fmtBRL(custoDoInsumo(ins, meses))}) saem da grade.${ins.recurso_id ? ' O recurso continua no cadastro.' : ''}`,
        confirmLabel: 'Tirar da composição',
        variant: 'danger'
      })
      if (!ok) return
    }
    ed.remover(ins.insumo_id)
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
        description: `${contar(fora.insumos, 'linha tem', 'linhas têm')} quantidade nesse mês (${fmtBRL(custos[meses - 1] ?? 0)}). As quantidades saem da grade.`,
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

  const externas: AcoesExternas = {
    setCelulas: ed.setCelulas,
    editar: ed.editarLinha,
    mover: (insumoId, grupoId) => {
      expandir(grupoId)
      ed.moverLinha(insumoId, grupoId)
    },
    ordemLinha,
    repartir: setRepartirLinha,
    regra: setRegraLinha,
    removerLinha: (i) => void removerLinha(i),
    alternar: (id) =>
      setRecolhidos((s) => {
        const n = new Set(s)
        if (n.has(id)) n.delete(id)
        else n.add(id)
        return n
      }),
    renomear: ed.renomearGrupo,
    subgrupo: (id) => novoGrupo(id),
    linhaAvulsa: (id) => linhaAvulsa(id),
    doCadastro: (id) => {
      setDestino(id)
      requestAnimationFrame(() => document.getElementById(ID_BUSCA_RECURSO)?.focus())
    },
    ordemGrupo,
    removerGrupo: (g) => void removerGrupo(g)
  }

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
            <span>soma dos meses</span>
          </Indicador>
          <Indicador rotulo="Meses" valor={String(meses)} tamanho="sm">
            <span>
              {ancora
                ? `${calendarioDoMes(1, ancora)} a ${calendarioDoMes(meses, ancora)}`
                : 'sem plano com data de início'}
            </span>
          </Indicador>
          <Indicador rotulo="Linhas" valor={String(grade.insumos.length)} tamanho="sm">
            {semPreco > 0 ? (
              <span className="text-warn">
                {contar(semPreco, 'sem preço', 'sem preço')}: conta zero
              </span>
            ) : (
              <span>
                {grupos.length
                  ? `em ${contar(grupos.filter((g) => !g.parent_id).length, 'grupo', 'grupos')}`
                  : 'sem grupos'}
                {avulsas ? ` · ${contar(avulsas, 'avulsa', 'avulsas')}` : ''}
                {calculadas ? ` · ${calculadas} pelo efetivo` : ''}
              </span>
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
            <label className="flex items-center gap-1.5 text-xs text-text-muted">
              Novas linhas em
              <span className="w-52">
                <Select
                  value={destinoEfetivo ?? ''}
                  onChange={(e) => setDestino(e.target.value)}
                  disabled={!podeEditar}
                  title={motivo}
                >
                  <option value="">Sem grupo</option>
                  {opcoesGrupo.map((o) => (
                    <option key={o.id} value={o.id}>
                      {`${o.nivel ? '\u00a0\u00a0\u00a0' : ''}${o.numero} ${o.nome}`}
                    </option>
                  ))}
                </Select>
              </span>
            </label>
            {podeEditar ? (
              <ListaPesquisavel
                id={ID_BUSCA_RECURSO}
                opcoes={opcoes}
                valor={null}
                aoEscolher={(o) => {
                  const r = recursos.find((x) => x.id === o.valor)
                  if (r)
                    adicionarRecurso(r, r.preco_vigente == null ? null : Number(r.preco_vigente))
                }}
                rotulo="Adicionar do cadastro de recursos"
                placeholder="Adicionar do cadastro…"
                className="w-64"
              />
            ) : (
              <Button variant="secondary" size="sm" disabled title={motivo}>
                <Plus size={12} aria-hidden /> Adicionar do cadastro
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => linhaAvulsa()}
              disabled={!podeEditar}
              title={
                motivo ?? 'Linha com descrição, unidade e preço próprios (aluguel, água, refeição…)'
              }
            >
              <ListPlus size={12} aria-hidden /> Linha avulsa
            </Button>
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
              onClick={() => novoGrupo()}
              disabled={!podeEditar}
              title={motivo ?? 'Grupo com subtotal, como na planilha de planejamento'}
            >
              <FolderPlus size={12} aria-hidden /> Novo grupo
            </Button>
            {grupos.length === 0 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={gruposSugeridos}
                disabled={!podeEditar}
                title={motivo ?? `Cria os grupos usuais: ${GRUPOS_SUGERIDOS.join(', ')}`}
              >
                Grupos sugeridos
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={alternarTodos}>
                {todosRecolhidos ? 'Expandir todos' : 'Recolher todos'}
              </Button>
            )}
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
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setVerEfetivo(true)}
              title="Pessoas de cada mês (diretos do plano e linhas de pessoas) e quem come na obra"
            >
              <Users size={12} aria-hidden /> Efetivo…
            </Button>
          </div>
          <span className="h-5 w-px bg-border" aria-hidden />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setImportar(true)}
              disabled={!podeEditar}
              title={
                motivo ??
                'Importar a grade de uma planilha: o modelo do sistema ou a aba do indireto da planilha de planejamento'
              }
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

        {efetivo?.mudou && calculadas > 0 ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text"
          >
            <span>
              <Badge variant="warn" className="mr-2">
                Efetivo
              </Badge>
              O efetivo mudou desde a última conta das linhas calculadas
              {efetivo.plano?.calculado_em
                ? ` (plano recalculado em ${formatDateTimeShort(efetivo.plano.calculado_em)})`
                : ''}
              .
            </span>
            {podeEditar ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void atualizarEfetivo()}
                disabled={aplicarEfetivo.isPending}
              >
                <RefreshCw size={12} aria-hidden />{' '}
                {aplicarEfetivo.isPending ? 'Atualizando…' : 'Atualizar'}
              </Button>
            ) : (
              <span className="text-text-muted">{motivo}</span>
            )}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-hidden rounded border border-border bg-bg-panel">
          <TabelaGrade
            grade={grade}
            estrutura={estrutura}
            custos={custos}
            total={total}
            ancora={ancora}
            editavel={podeEditar}
            motivo={motivo}
            recolhidos={recolhidos}
            foco={foco}
            opcoesGrupo={opcoesGrupo}
            externas={externas}
            aoGruposSugeridos={gruposSugeridos}
            efetivo={efetivo?.meses ?? null}
            efetivoUsado={efetivo?.usado?.meses ?? null}
          />
        </div>
      </div>

      <NewRecursoDialog
        open={novoRecurso}
        onOpenChange={setNovoRecurso}
        obraId={obraId}
        grupoInicial="ADM"
        aoCriar={(r) => adicionarRecurso(r, r.preco)}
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
      <RepartirQuantidadeDialog
        insumo={repartirLinha}
        meses={meses}
        ancora={ancora}
        onOpenChange={(o) => {
          if (!o) setRepartirLinha(null)
        }}
        aoAplicar={ed.setCelulas}
      />
      <RegraLinhaDialog
        insumo={regraLinha}
        meses={meses}
        ancora={ancora}
        efetivo={efetivoBase}
        efetivoUsado={!!efetivo?.usado}
        onOpenChange={(o) => {
          if (!o) setRegraLinha(null)
        }}
        aoAplicar={(a) => ed.definirRegra(a.insumoId, a.regra, a.param, a.qtd)}
      />
      <EfetivoDialog
        open={verEfetivo}
        onOpenChange={setVerEfetivo}
        indiretoId={item.id}
        obraId={obraId}
        meses={meses}
        ancora={ancora}
        podeEditar={podeEditar}
        motivo={motivo}
      />
    </div>
  )
}

/** Ids das linhas do mesmo grupo da linha, na ordem da tela (as linhas de um grupo vêm juntas, no mesmo nível). */
function idsDasIrmas(estrutura: LinhaEstrutura[], insumoId: string): string[] {
  let bloco: string[] = []
  let nivel = -1
  let achou = false
  for (const l of estrutura) {
    if (l.tipo === 'grupo' || l.nivel !== nivel) {
      if (achou) break
      bloco = []
      nivel = l.tipo === 'insumo' ? l.nivel : -1
    }
    if (l.tipo === 'insumo') {
      bloco.push(l.insumo.insumo_id)
      if (l.insumo.insumo_id === insumoId) achou = true
    }
  }
  return achou ? bloco : []
}

/** O que a tabela pede ao editor (muda a cada desenho; a tabela lê sempre a mais recente). */
interface AcoesExternas {
  setCelulas: (m: MudancaCelula[]) => void
  editar: (insumoId: string, e: EdicaoLinha) => void
  mover: (insumoId: string, grupoId: string | null) => void
  ordemLinha: (insumo: InsumoIndireto, dir: -1 | 1) => void
  repartir: (insumo: InsumoIndireto) => void
  /** abre "Calcular pelo efetivo" */
  regra: (insumo: InsumoIndireto) => void
  removerLinha: (insumo: InsumoIndireto) => void
  alternar: (grupoId: string) => void
  renomear: (grupoId: string, nome: string) => void
  subgrupo: (grupoId: string) => void
  linhaAvulsa: (grupoId: string) => void
  doCadastro: (grupoId: string) => void
  ordemGrupo: (g: GrupoIndireto, dir: -1 | 1) => void
  removerGrupo: (g: GrupoIndireto) => void
}

/** As mesmas ações, estáveis (as linhas são memorizadas), mais a navegação entre células. */
interface Acoes extends AcoesExternas {
  /** `dr` = direção do movimento: a linha calculada (só leitura) é pulada */
  focar: (r: number, c: number, dr?: number) => void
  setCelula: (insumoId: string, mes: number, v: number | null) => void
  preencherDireita: (insumoId: string, mes: number, v: number | null) => void
  colar: (r: number, c: number, e: ClipboardEvent<HTMLInputElement>) => void
}

interface PropsTabela {
  grade: GradeIndiretoTipo
  estrutura: LinhaEstrutura[]
  custos: number[]
  total: number
  ancora: AncoraMeses | null
  editavel: boolean
  motivo?: string
  recolhidos: Set<string>
  foco: PedidoFoco
  opcoesGrupo: OpcaoGrupo[]
  externas: AcoesExternas
  aoGruposSugeridos: () => void
  /** efetivo de agora por mês ("k"); `null` antes de ler */
  efetivo: Record<string, EfetivoMesDetalhe> | null
  /** o efetivo que as linhas calculadas usam; `null` antes da primeira */
  efetivoUsado: Record<string, EfetivoDoMes> | null
}

function TabelaGrade({
  grade,
  estrutura,
  custos,
  total,
  ancora,
  editavel,
  motivo,
  recolhidos,
  foco,
  opcoesGrupo,
  externas,
  aoGruposSugeridos,
  efetivo,
  efetivoUsado
}: PropsTabela): ReactNode {
  const raiz = useRef<HTMLDivElement>(null)
  const meses = grade.meses

  // linhas na tela: o grupo recolhido esconde as linhas e os subgrupos dele
  const linhas = useMemo(() => {
    const out: LinhaEstrutura[] = []
    let corte: number | null = null
    for (const l of estrutura) {
      if (l.tipo === 'grupo' && corte !== null && l.nivel <= corte) corte = null
      if (corte !== null && l.nivel > corte) continue
      out.push(l)
      if (l.tipo === 'grupo' && recolhidos.has(l.grupo.id)) corte = l.nivel
    }
    return out
  }, [estrutura, recolhidos])

  // número da linha editável (r) de cada linha de insumo, e a posição dela na tela
  const { rDe, indiceDoR, insumosNaTela } = useMemo(() => {
    const rDe = new Map<string, number>()
    const indiceDoR: number[] = []
    const insumosNaTela: InsumoIndireto[] = []
    linhas.forEach((l, i) => {
      if (l.tipo !== 'insumo') return
      rDe.set(l.insumo.insumo_id, insumosNaTela.length)
      indiceDoR.push(i)
      insumosNaTela.push(l.insumo)
    })
    return { rDe, indiceDoR, insumosNaTela }
  }, [linhas])

  // primeira e última entre as irmãs (para subir e descer)
  const posicao = useMemo(() => {
    const p = new Map<string, { primeiro: boolean; ultimo: boolean }>()
    const marcar = (ids: string[]): void =>
      ids.forEach((id, i) => p.set(id, { primeiro: i === 0, ultimo: i === ids.length - 1 }))
    const grupos = gruposDe(grade)
    const porPai = new Map<string | null, GrupoIndireto[]>()
    for (const g of grupos)
      porPai.set(g.parent_id ?? null, [...(porPai.get(g.parent_id ?? null) ?? []), g])
    for (const irmaos of porPai.values())
      marcar(irmaos.sort((a, b) => a.ordem - b.ordem).map((g) => g.id))
    let bloco: string[] = []
    let nivelBloco = -1
    for (const l of estrutura) {
      if (l.tipo === 'grupo' || l.nivel !== nivelBloco) {
        marcar(bloco)
        bloco = []
        nivelBloco = l.tipo === 'insumo' ? l.nivel : -1
      }
      if (l.tipo === 'insumo') bloco.push(l.insumo.insumo_id)
    }
    marcar(bloco)
    return p
  }, [grade, estrutura])

  const subtotais = useMemo(() => {
    const m = new Map<string, { porMes: number[]; total: number; linhas: number }>()
    for (const g of gruposDe(grade))
      m.set(g.id, { ...subtotalDoGrupo(grade, g.id), linhas: insumosDoGrupo(grade, g.id).length })
    return m
  }, [grade])

  const { virt, visiveis, antes, depois } = useLinhasVirtuais(linhas.length, raiz)

  // as ações das linhas não mudam a cada desenho: leem os dados mais recentes daqui
  const atual = useRef({ insumosNaTela, indiceDoR, meses, externas, virt })
  useLayoutEffect(() => {
    atual.current = { insumosNaTela, indiceDoR, meses, externas, virt }
  })
  const acoes = useMemo<Acoes>(() => {
    const ext = (): AcoesExternas => atual.current.externas
    return {
      focar(r, c, dr = 0) {
        const { insumosNaTela: ls, meses: n, indiceDoR: idx, virt: v } = atual.current
        // a célula do mês da linha calculada não é digitada: segue na mesma direção
        while (dr !== 0 && c >= 0 && r >= 0 && r < ls.length && ls[r]!.regra) r += dr
        if (r < 0 || r >= ls.length || c < -1 || c >= n) return
        if (c >= 0 && ls[r]!.regra) return
        if (c === -1 && ls[r]!.recurso_id !== null) return
        focarCelula(raiz, r, c, (rr) => v.scrollToIndex(idx[rr] ?? 0, { align: 'auto' }))
      },
      setCelula(insumoId, mes, v) {
        ext().setCelulas([{ insumoId, mes, valor: v }])
      },
      preencherDireita(insumoId, mes, v) {
        const n = atual.current.meses
        const m: MudancaCelula[] = []
        for (let k = mes; k <= n; k++) m.push({ insumoId, mes: k, valor: v })
        ext().setCelulas(m)
      },
      colar(r, c, e) {
        const txt = e.clipboardData.getData('text')
        if (!ehBloco(txt) || c < 0) return
        e.preventDefault()
        const { insumosNaTela: ls, meses: n } = atual.current
        const m: MudancaCelula[] = []
        let ruins = 0
        for (const l of linhasDoBloco(txt, r, c, ls.length, n, { linhasVazias: 'manter' })) {
          const ins = ls[l.r]!
          for (const cel of l.celulas) {
            if (cel.texto.trim() !== '' && (cel.valor === null || cel.valor < 0)) {
              ruins++
              continue
            }
            m.push({ insumoId: ins.insumo_id, mes: cel.c + 1, valor: cel.valor })
          }
        }
        ext().setCelulas(m)
        if (ruins > 0)
          toast.warning(
            ruins === 1
              ? '1 célula colada não era um número e ficou como estava.'
              : `${ruins.toLocaleString('pt-BR')} células coladas não eram números e ficaram como estavam.`
          )
      },
      setCelulas: (m) => ext().setCelulas(m),
      editar: (id, e) => ext().editar(id, e),
      mover: (id, g) => ext().mover(id, g),
      ordemLinha: (i, d) => ext().ordemLinha(i, d),
      repartir: (i) => ext().repartir(i),
      regra: (i) => ext().regra(i),
      removerLinha: (i) => ext().removerLinha(i),
      alternar: (id) => ext().alternar(id),
      renomear: (id, nome) => ext().renomear(id, nome),
      subgrupo: (id) => ext().subgrupo(id),
      linhaAvulsa: (id) => ext().linhaAvulsa(id),
      doCadastro: (id) => ext().doCadastro(id),
      ordemGrupo: (g, d) => ext().ordemGrupo(g, d),
      removerGrupo: (g) => ext().removerGrupo(g)
    }
  }, [])

  // foco pedido pelo editor (linha ou grupo recém-criado): rola até ela e foca o campo
  useEffect(() => {
    if (!foco) return
    const i = linhas.findIndex((l) =>
      l.tipo === 'grupo'
        ? foco.tipo === 'grupo' && l.grupo.id === foco.id
        : foco.tipo === 'linha' && l.insumo.insumo_id === foco.id
    )
    if (i < 0) return
    const l = linhas[i]!
    const seletor =
      l.tipo === 'grupo'
        ? `input[data-grupo="${l.grupo.id}"]`
        : l.insumo.recurso_id === null
          ? `input[data-desc="${l.insumo.insumo_id}"]`
          : `input[data-r="${rDe.get(l.insumo.insumo_id)}"][data-c="0"]`
    virt.scrollToIndex(i, { align: 'auto' })
    const id = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = raiz.current?.querySelector<HTMLInputElement>(seletor)
        el?.focus()
        el?.select()
      })
    )
    return () => cancelAnimationFrame(id)
    // só quando chega um pedido novo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco])

  const colunasMes = useMemo(() => Array.from({ length: meses }, (_, i) => i + 1), [meses])
  const temEfetivo =
    !!efetivo && (Object.keys(efetivo).length > 0 || grade.insumos.some((i) => i.regra))
  const efetivoTotal = colunasMes.reduce((s, k) => s + (efetivo?.[String(k)]?.todos ?? 0), 0)
  const totalColunas = COLUNAS_FIXAS + meses + COLUNAS_FIM
  const largura = L_ITEM + L_DESC + L_UNIDADE + L_CUSTO + meses * L_MES + L_TOTAL_QTD + L_TOTAL_RS
  const th = 'sticky z-20 border-b border-border bg-bg-elevated px-2 py-1.5 align-bottom'

  return (
    <div
      ref={raiz}
      role="region"
      aria-label="Grade da composição mês a mês"
      tabIndex={editavel && insumosNaTela.length > 0 ? undefined : 0}
      className="h-full overflow-auto"
    >
      <table
        data-sem-ajuste=""
        aria-label="Quantidade de cada linha por mês da obra, com o subtotal de cada grupo, o custo de cada mês e o total do item"
        className="border-separate border-spacing-0 text-xs"
        style={{ width: largura, minWidth: '100%' }}
      >
        <thead className="sticky top-0 z-10 bg-bg-elevated">
          <tr className={ROTULO}>
            <th
              scope="col"
              className={cn(th, 'left-0 text-left')}
              style={{ width: L_ITEM, minWidth: L_ITEM }}
            >
              Item
            </th>
            <th
              scope="col"
              className={cn(th, 'text-left')}
              style={{ left: ESQ_DESC, width: L_DESC, minWidth: L_DESC }}
            >
              Descrição
            </th>
            <th
              scope="col"
              className={cn(th, 'text-left')}
              style={{ left: ESQ_UNIDADE, width: L_UNIDADE, minWidth: L_UNIDADE }}
            >
              Und
            </th>
            <th
              scope="col"
              className={cn(th, 'border-r text-right')}
              style={{ left: ESQ_CUSTO, width: L_CUSTO, minWidth: L_CUSTO }}
              title="Linha do cadastro: preço vigente do recurso. Linha avulsa: preço da própria linha."
            >
              Preço unit. (R$)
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
          {temEfetivo ? (
            <tr className="text-text">
              <th
                scope="row"
                colSpan={COLUNAS_FIXAS}
                className="sticky left-0 z-20 border-b border-r border-border bg-bg-elevated px-2 py-1 text-left font-normal"
                title="Média de pessoas do mês: mão de obra das equipes no plano mais as linhas de pessoas do indireto. É a base das linhas calculadas pelo efetivo."
              >
                <span className="flex items-center gap-1.5">
                  <Users size={12} aria-hidden className="text-text-muted" />
                  <span className={ROTULO}>Efetivo do mês (pessoas)</span>
                </span>
              </th>
              {colunasMes.map((k) => {
                const m = efetivo?.[String(k)]
                const u = efetivoUsado?.[String(k)]
                const difere =
                  efetivoUsado != null && Math.abs((u?.todos ?? 0) - (m?.todos ?? 0)) > 5e-7
                const dica = m
                  ? `${rotuloMes(k, ancora)}: ${formatNumber(m.diretos, 2)} diretos + ${formatNumber(m.indiretos, 2)} indiretos = ${formatNumber(m.todos, 2)} pessoas; ${formatNumber(m.comem, 2)} comem na obra`
                  : `${rotuloMes(k, ancora)}: sem efetivo`
                return (
                  <td
                    key={k}
                    className={cn(
                      'border-b border-border px-2 py-1 text-right tabular',
                      difere ? 'text-warn' : 'text-text'
                    )}
                    title={
                      difere
                        ? `${dica}. As linhas calculadas usam ${formatNumber(u?.todos ?? 0, 2)}: use Atualizar.`
                        : dica
                    }
                  >
                    {m?.todos ? formatNumber(m.todos, 2) : '—'}
                  </td>
                )
              })}
              <td
                className="border-b border-l border-border px-2 py-1 text-right tabular text-text-muted"
                title="Pessoas × mês: soma das médias dos meses da grade"
              >
                {formatNumber(efetivoTotal, 2)}
              </td>
              <td className="border-b border-border" />
            </tr>
          ) : null}
        </thead>
        <tbody>
          {antes > 0 ? <LinhaEspaco altura={antes} colunas={totalColunas} /> : null}
          {visiveis.map((v) => {
            const l = linhas[v.index]!
            if (l.tipo === 'grupo') {
              const s = subtotais.get(l.grupo.id)
              const p = posicao.get(l.grupo.id)
              return (
                <LinhaGrupo
                  key={l.grupo.id}
                  grupo={l.grupo}
                  numero={l.numero}
                  nivel={l.nivel}
                  porMes={s?.porMes ?? []}
                  subtotal={s?.total ?? 0}
                  nLinhas={s?.linhas ?? 0}
                  recolhido={recolhidos.has(l.grupo.id)}
                  primeiro={p?.primeiro ?? true}
                  ultimo={p?.ultimo ?? true}
                  meses={meses}
                  editavel={editavel}
                  acoes={acoes}
                />
              )
            }
            const p = posicao.get(l.insumo.insumo_id)
            return (
              <LinhaInsumo
                key={l.insumo.insumo_id}
                r={rDe.get(l.insumo.insumo_id) ?? 0}
                insumo={l.insumo}
                numero={l.numero}
                nivel={l.nivel}
                primeiro={p?.primeiro ?? true}
                ultimo={p?.ultimo ?? true}
                meses={meses}
                colunasMes={colunasMes}
                ancora={ancora}
                editavel={editavel}
                motivo={motivo}
                opcoesGrupo={opcoesGrupo}
                acoes={acoes}
              />
            )
          })}
          {depois > 0 ? <LinhaEspaco altura={depois} colunas={totalColunas} /> : null}
          {estrutura.length === 0 ? (
            <tr>
              <td colSpan={totalColunas} className="px-3 py-8 text-left text-sm text-text-muted">
                {editavel ? (
                  <div className="flex flex-col items-start gap-3">
                    <span>
                      A composição ainda não tem linhas. Monte como na planilha de planejamento:
                      crie os grupos (mão de obra indireta, aluguéis, alimentação…), ponha em cada
                      um as linhas do cadastro de recursos ou avulsas e preencha a quantidade de
                      cada mês. Ou importe a planilha.
                    </span>
                    <Button size="sm" variant="secondary" onClick={aoGruposSugeridos}>
                      <FolderPlus size={12} aria-hidden /> Começar com os grupos sugeridos
                    </Button>
                  </div>
                ) : (
                  'A composição ainda não tem linhas.'
                )}
              </td>
            </tr>
          ) : null}
        </tbody>
        <tfoot className="sticky bottom-0 z-10 bg-bg-elevated tabular">
          <tr className="text-text">
            <th
              scope="row"
              colSpan={COLUNAS_FIXAS}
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

/** Linha de título do grupo (ou subgrupo): nome, quantas linhas, subtotal de cada mês e do grupo. */
const LinhaGrupo = memo(function LinhaGrupo({
  grupo,
  numero,
  nivel,
  porMes,
  subtotal,
  nLinhas,
  recolhido,
  primeiro,
  ultimo,
  meses,
  editavel,
  acoes
}: {
  grupo: GrupoIndireto
  numero: string
  nivel: 0 | 1
  porMes: number[]
  subtotal: number
  nLinhas: number
  recolhido: boolean
  primeiro: boolean
  ultimo: boolean
  meses: number
  editavel: boolean
  acoes: Acoes
}): ReactNode {
  const fundo = nivel === 0 ? 'bg-bg-elevated' : 'bg-bg-panel'
  const fixa = cn('sticky z-[5] border-b border-border py-0', fundo)
  const renomear = (el: HTMLInputElement): void => {
    if (!el.value.trim()) el.value = grupo.nome
    else acoes.renomear(grupo.id, el.value)
  }
  const teclas = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') e.currentTarget.blur()
    else if (e.key === 'Escape') {
      e.currentTarget.value = grupo.nome
      e.currentTarget.blur()
    }
  }
  return (
    <tr className={cn('text-text', fundo)}>
      <th
        scope="row"
        className={cn(fixa, 'left-0 px-0.5 text-left')}
        style={{ width: L_ITEM, minWidth: L_ITEM }}
      >
        <span className="flex items-center">
          <IconButton
            size="sm"
            aria-label={`${recolhido ? 'Expandir' : 'Recolher'} o grupo ${numero} ${grupo.nome}`}
            aria-expanded={!recolhido}
            onClick={() => acoes.alternar(grupo.id)}
          >
            {recolhido ? (
              <ChevronRight size={14} aria-hidden />
            ) : (
              <ChevronDown size={14} aria-hidden />
            )}
          </IconButton>
          <span className="tabular font-semibold">{numero}</span>
        </span>
      </th>
      <td
        colSpan={3}
        className={cn(fixa, 'border-r px-1')}
        style={{
          left: ESQ_DESC,
          width: L_DESC + L_UNIDADE + L_CUSTO,
          minWidth: L_DESC + L_UNIDADE + L_CUSTO,
          maxWidth: L_DESC + L_UNIDADE + L_CUSTO
        }}
      >
        <div className="flex items-center gap-1" style={{ paddingLeft: nivel * 12 }}>
          {editavel ? (
            <input
              key={grupo.nome}
              data-grupo={grupo.id}
              defaultValue={grupo.nome}
              aria-label={`Nome do ${nivel ? 'subgrupo' : 'grupo'} ${numero}`}
              maxLength={200}
              autoComplete="off"
              onBlur={(e) => renomear(e.currentTarget)}
              onKeyDown={teclas}
              className={cn(CLASSE_CAMPO_GRADE, 'min-w-0 flex-1 font-semibold text-text')}
            />
          ) : (
            <span className="min-w-0 flex-1 truncate px-1 font-semibold" title={grupo.nome}>
              {grupo.nome}
            </span>
          )}
          <span className="shrink-0 text-text-muted">{contar(nLinhas, 'linha', 'linhas')}</span>
          {editavel ? (
            <Dropdown
              align="end"
              trigger={
                <IconButton
                  size="sm"
                  aria-label={`Ações do grupo ${numero} ${grupo.nome}`}
                  aria-haspopup="menu"
                >
                  <Ellipsis size={14} aria-hidden />
                </IconButton>
              }
            >
              <DropdownItem onClick={() => acoes.doCadastro(grupo.id)}>
                <Plus size={12} aria-hidden /> Adicionar do cadastro aqui
              </DropdownItem>
              <DropdownItem onClick={() => acoes.linhaAvulsa(grupo.id)}>
                <ListPlus size={12} aria-hidden /> Linha avulsa aqui
              </DropdownItem>
              {nivel === 0 ? (
                <DropdownItem onClick={() => acoes.subgrupo(grupo.id)}>
                  <FolderPlus size={12} aria-hidden /> Novo subgrupo
                </DropdownItem>
              ) : null}
              <DropdownSeparator />
              <DropdownItem
                onClick={() => acoes.ordemGrupo(grupo, -1)}
                disabled={primeiro}
                title={primeiro ? 'Já é o primeiro.' : undefined}
              >
                <ArrowUp size={12} aria-hidden /> Subir
              </DropdownItem>
              <DropdownItem
                onClick={() => acoes.ordemGrupo(grupo, 1)}
                disabled={ultimo}
                title={ultimo ? 'Já é o último.' : undefined}
              >
                <ArrowDown size={12} aria-hidden /> Descer
              </DropdownItem>
              <DropdownSeparator />
              <DropdownItem variant="danger" onClick={() => acoes.removerGrupo(grupo)}>
                <Trash2 size={12} aria-hidden /> Excluir o {nivel ? 'subgrupo' : 'grupo'}
              </DropdownItem>
            </Dropdown>
          ) : null}
        </div>
      </td>
      {Array.from({ length: meses }, (_, i) => (
        <td key={i} className="border-b border-border px-2 py-0 text-right tabular font-semibold">
          {porMes[i] ? formatNumber(porMes[i]!, 2) : ''}
        </td>
      ))}
      <td className="border-b border-l border-border" />
      <td className="border-b border-border px-2 py-0 text-right tabular font-semibold">
        {fmtBRL(subtotal)}
      </td>
    </tr>
  )
})

/** Uma linha da grade. Memorizada: só redesenha quando a própria linha muda. */
const LinhaInsumo = memo(function LinhaInsumo({
  r,
  insumo: ins,
  numero,
  nivel,
  primeiro,
  ultimo,
  meses,
  colunasMes,
  ancora,
  editavel,
  motivo,
  opcoesGrupo,
  acoes
}: {
  r: number
  insumo: InsumoIndireto
  numero: string
  nivel: 0 | 1 | 2
  primeiro: boolean
  ultimo: boolean
  meses: number
  colunasMes: number[]
  ancora: AncoraMeses | null
  editavel: boolean
  motivo?: string
  opcoesGrupo: OpcaoGrupo[]
  acoes: Acoes
}): ReactNode {
  const avulsa = ins.recurso_id === null
  const nome = ins.codigo ? `${ins.codigo} ${ins.nome}` : ins.nome
  const conta = ins.regra ? descreverRegra(ins.regra, ins.regra_param) : null
  const totalQtd = qtdDoInsumo(ins, meses)
  const totalRs = custoDoInsumo(ins, meses)
  const commit = useCallback(
    (mes: number) => (v: number | null) => acoes.setCelula(ins.insumo_id, mes, v),
    [acoes, ins.insumo_id]
  )
  const fixa = 'sticky z-[5] bg-bg-panel group-hover:bg-bg-elevated border-b border-border py-0'
  const texto = (
    campo: 'nome' | 'unidade',
    valor: string
  ): {
    defaultValue: string
    autoComplete: string
    onBlur: (e: { currentTarget: HTMLInputElement }) => void
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  } => ({
    defaultValue: valor,
    autoComplete: 'off',
    onBlur: (e: { currentTarget: HTMLInputElement }) => {
      const v = e.currentTarget.value.trim()
      if (!v) e.currentTarget.value = valor
      else if (v !== valor) acoes.editar(ins.insumo_id, { [campo]: v })
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') e.currentTarget.blur()
      else if (e.key === 'Escape') {
        e.currentTarget.value = valor
        e.currentTarget.blur()
      }
    }
  })
  return (
    <tr className="group hover:bg-bg-hover/40">
      <th
        scope="row"
        className={cn(fixa, 'left-0 px-2 text-left font-normal tabular text-text-muted')}
        style={{ width: L_ITEM, minWidth: L_ITEM }}
      >
        {numero}
      </th>
      <td
        className={cn(fixa, 'px-1')}
        style={{ left: ESQ_DESC, width: L_DESC, minWidth: L_DESC, maxWidth: L_DESC }}
      >
        <div className="flex items-center gap-1" style={{ paddingLeft: nivel * 12 }}>
          {avulsa && editavel ? (
            <input
              key={`d${ins.nome}`}
              data-desc={ins.insumo_id}
              aria-label={`Descrição da linha ${numero}`}
              maxLength={300}
              {...texto('nome', ins.nome)}
              className={cn(CLASSE_CAMPO_GRADE, 'min-w-0 flex-1 text-text')}
            />
          ) : (
            <span
              className="min-w-0 flex-1 truncate px-1 text-text"
              title={
                (ins.observacao ? `${nome}: ${ins.observacao}` : nome) +
                (avulsa ? '' : ' (do cadastro de recursos, ao preço vigente)')
              }
            >
              {ins.codigo ? <span className="tabular text-text-muted">{ins.codigo} </span> : null}
              {ins.nome}
            </span>
          )}
          {conta ? (
            <span
              role="img"
              aria-label={`Calculada pelo efetivo: ${conta}`}
              title={`Calculada pelo efetivo: ${conta}`}
              className="shrink-0 text-accent"
            >
              <Calculator size={12} aria-hidden />
            </span>
          ) : null}
          {editavel ? (
            <Dropdown
              align="end"
              className="max-h-80 overflow-y-auto"
              trigger={
                <IconButton
                  size="sm"
                  aria-label={`Ações da linha ${numero} ${ins.nome}`}
                  aria-haspopup="menu"
                >
                  <Ellipsis size={14} aria-hidden />
                </IconButton>
              }
            >
              <DropdownItem onClick={() => acoes.regra(ins)}>
                <Calculator size={12} aria-hidden />{' '}
                {ins.regra ? 'Mudar a conta pelo efetivo…' : 'Calcular pelo efetivo…'}
              </DropdownItem>
              <DropdownItem
                onClick={() => acoes.repartir(ins)}
                disabled={!!ins.regra}
                title={
                  ins.regra
                    ? 'A linha é calculada pelo efetivo. Para digitar, use "Mudar a conta pelo efetivo…" e "Voltar a digitar".'
                    : undefined
                }
              >
                <Split size={12} aria-hidden /> Repartir a quantidade…
              </DropdownItem>
              <DropdownItem
                onClick={() => acoes.ordemLinha(ins, -1)}
                disabled={primeiro}
                title={primeiro ? 'Já é a primeira linha do grupo.' : undefined}
              >
                <ArrowUp size={12} aria-hidden /> Subir
              </DropdownItem>
              <DropdownItem
                onClick={() => acoes.ordemLinha(ins, 1)}
                disabled={ultimo}
                title={ultimo ? 'Já é a última linha do grupo.' : undefined}
              >
                <ArrowDown size={12} aria-hidden /> Descer
              </DropdownItem>
              {opcoesGrupo.length > 0 ? (
                <>
                  <DropdownSeparator />
                  <DropdownLabel>Mover para</DropdownLabel>
                  {ins.grupo_id ? (
                    <DropdownItem onClick={() => acoes.mover(ins.insumo_id, null)}>
                      Sem grupo
                    </DropdownItem>
                  ) : null}
                  {opcoesGrupo
                    .filter((o) => o.id !== ins.grupo_id)
                    .map((o) => (
                      <DropdownItem key={o.id} onClick={() => acoes.mover(ins.insumo_id, o.id)}>
                        <span
                          style={{ paddingLeft: o.nivel * 12 }}
                          className="tabular text-text-muted"
                        >
                          {o.numero}
                        </span>
                        {o.nome}
                      </DropdownItem>
                    ))}
                </>
              ) : null}
              <DropdownSeparator />
              <DropdownItem variant="danger" onClick={() => acoes.removerLinha(ins)}>
                <Trash2 size={12} aria-hidden /> Tirar da composição
              </DropdownItem>
            </Dropdown>
          ) : null}
        </div>
      </td>
      <td
        className={cn(fixa, 'px-1 text-text-muted')}
        style={{ left: ESQ_UNIDADE, width: L_UNIDADE, minWidth: L_UNIDADE, maxWidth: L_UNIDADE }}
      >
        {avulsa && editavel ? (
          <input
            key={`u${ins.unidade}`}
            aria-label={`Unidade da linha ${numero}`}
            maxLength={30}
            {...texto('unidade', ins.unidade)}
            className={cn(CLASSE_CAMPO_GRADE, 'text-text')}
          />
        ) : (
          <span className="block truncate px-1" title={ins.unidade}>
            {ins.unidade}
          </span>
        )}
      </td>
      <td
        className={cn(fixa, 'border-r px-1 text-right tabular')}
        style={{ left: ESQ_CUSTO, width: L_CUSTO, minWidth: L_CUSTO }}
      >
        {avulsa ? (
          <CelulaNumerica
            r={r}
            c={-1}
            rotulo={`Preço unitário da linha ${numero}, ${ins.nome}, em reais por ${ins.unidade}`}
            valor={ins.preco ?? 0}
            editavel={editavel}
            casas={4}
            onCommit={(v) => acoes.editar(ins.insumo_id, { preco: v })}
            onNav={(dr, dc) => acoes.focar(r + dr, -1 + dc)}
            setasLaterais
            title={motivo ?? 'Preço da linha avulsa; em branco, sem preço (conta zero)'}
          />
        ) : ins.preco === null ? (
          <Badge
            variant="warn"
            title="O recurso está sem preço vigente e conta zero. Cadastre o preço em Orçamento › Recursos."
          >
            sem preço
          </Badge>
        ) : (
          <span className="px-1" title="Preço vigente do recurso no cadastro">
            {CUSTO_UNIT.format(ins.preco)}
          </span>
        )}
      </td>
      {colunasMes.map((k) =>
        conta ? (
          <td
            key={k}
            className="border-b border-border bg-accent-glow px-2 py-0 text-right tabular text-text"
            title={`${rotuloMes(k, ancora)}: ${conta}`}
          >
            {ins.qtd[String(k)] ? formatNumber(ins.qtd[String(k)]!, 2) : ''}
          </td>
        ) : (
          <td key={k} className="border-b border-border px-1 py-0 text-right">
            <CelulaNumerica
              r={r}
              c={k - 1}
              rotulo={`Quantidade de ${nome}, em ${ins.unidade}, ${rotuloMes(k, ancora)}`}
              valor={ins.qtd[String(k)] ?? 0}
              editavel={editavel}
              casas={6}
              onCommit={commit(k)}
              onNav={(dr, dc) => acoes.focar(r + dr, k - 1 + dc, dr)}
              onPaste={(e) => acoes.colar(r, k - 1, e)}
              setasLaterais
              aoPreencherDireita={(v) => acoes.preencherDireita(ins.insumo_id, k, v)}
              title={motivo}
            />
          </td>
        )
      )}
      <td className="border-b border-l border-border px-2 py-0 text-right tabular text-text-muted">
        {totalQtd ? formatNumber(totalQtd, 4) : '—'}
      </td>
      <td className="border-b border-border px-2 py-0 text-right tabular text-text">
        {totalRs ? formatNumber(totalRs, 2) : '—'}
      </td>
    </tr>
  )
})
