import { useId, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { PickerSheet } from '@/features/common/PickerSheet'
import { LabeledInput, NumericField, PickerField, ReadOnlyRow } from '@/features/common/fields'
import { focarPrimeiroInvalido, useFolha } from '@/features/common/useFolha'
import type { CatEixo } from '@/core/db/entities'
import { parseNum } from '@/lib/numero'
import {
  estacaFinalTexto,
  estacaInicialTexto,
  nomePosicao,
  resolverLocal,
  rotuloLocal,
  tecladoPosicao,
} from '@/lib/estaca'
import { nomeNaFrente, temFormaDeMedir } from '@/lib/frentes'
import type { FrenteDto, LadoChave, LocalDto, ModoMedicao, ServicoDto } from '@/types/dtos'
import { novoApontamento, type ApontamentoDraft } from './producaoStore'
import { MaterialCalculado, MedidaFields, QuantidadeCalculada } from './MedidaFields'
import { useFormularioMedida } from './useFormularioMedida'

interface Props {
  servico: ServicoDto
  locais: LocalDto[]
  initial: ApontamentoDraft | null
  /** frente da sessão (obra com frentes): o nome do serviço nela e o desenho do formulário */
  frente?: FrenteDto | null
  /** os eixos guardados da obra ("Usar minha posição") */
  eixos?: CatEixo[]
  /**
   * o lançamento novo já vem com isto preenchido (o local, o km e o lado do item de demanda que a sessão atende, ou o
   * local, o lado e o km onde a execução parou no item da programação); o operador confere e muda o que precisar. Não
   * vale para o lançamento reaberto (`initial`).
   */
  sugestao?: SugestaoDoLancamento | null
  /** um lançamento, ou um por lado (roçada manual em três lados) */
  onSave: (drafts: ApontamentoDraft[]) => void
  onDismiss: () => void
  // ── a folha aberta pela tela da tarefa (obra montada pelo organograma) ──
  /** o texto do botão de gravar ("Salvar produção"); sem ele, "Adicionar lançamento" ou "Atualizar lançamento" */
  rotuloSalvar?: string
  /** o que vem antes dos campos (o dia e o trator do lançamento, o motivo da recusa) */
  topo?: ReactNode
  /** o lançamento reaberto pode ser excluído por aqui */
  onExcluir?: () => void
  /** só estes lados são oferecidos (os da tarefa) */
  ladosPermitidos?: readonly LadoChave[] | null
  /** os lados que já têm lançamento na tarefa (a opção ganha "feito") */
  ladosFeitos?: readonly LadoChave[] | null
}

type Erros = Partial<Record<'qtd' | 'material' | 'local' | 'estIni' | 'estFim', string>>

const CAMPOS_DA_SUGESTAO = ['localId', 'localNome', 'estacaInicial', 'estacaFinal', 'lado', 'ladoNome'] as const

/** O que o lançamento novo pode trazer preenchido. */
export type SugestaoDoLancamento = Partial<Pick<ApontamentoDraft, (typeof CAMPOS_DA_SUGESTAO)[number]>> & {
  /**
   * o km inicial sugerido em cada lado (o item da programação com mais de um lado): trocar o lado no formulário troca
   * o km, enquanto o operador não mexeu nele
   */
  kmPorLado?: Partial<Record<LadoChave, string>>
}

/** O lançamento novo do serviço, com a sugestão (sem ela, vazio como sempre). */
const novoComSugestao = (servico: ServicoDto, sugestao?: SugestaoDoLancamento | null): ApontamentoDraft => {
  const novo = novoApontamento(servico)
  if (!sugestao) return novo
  return {
    ...novo,
    ...Object.fromEntries(
      CAMPOS_DA_SUGESTAO.filter((k) => sugestao[k] !== undefined).map((k) => [k, sugestao[k]]),
    ),
  }
}

const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

const NOME_DA_FORMA: Record<ModoMedicao, string> = {
  quantidade: 'quantidade do dia',
  extensao: 'medido pela extensão (km inicial e final)',
  extensao_largura: 'medido pela área (extensão × largura)',
  dimensoes: 'medido pelas dimensões (comprimento × largura × espessura)',
  contagem: 'contagem num km',
}

/**
 * Lançamento de um serviço. Os campos seguem a parametrização do serviço (Planejamento › Parametrização do
 * InfraWork Web). Serviço de quantidade: quantidade sempre; material (fixo, só a quantidade) quando o serviço controla
 * material; local e estacas (obrigatórios quando o serviço exige); observação quando habilitada. Serviço com forma de
 * medir (migração 0079): os campos da medida (`MedidaFields`), com a quantidade calculada e sem edição.
 */
export function ServicoFormSheet(props: Props) {
  return temFormaDeMedir(props.servico) ? <FormularioMedida {...props} /> : <FormularioQuantidade {...props} />
}

/** A folha do formulário: cabeçalho com o serviço, corpo que rola e rodapé com o botão de gravar. */
function Folha({
  servico,
  frente,
  descricao,
  editando,
  onDismiss,
  onSubmit,
  rodape,
  children,
  folhaRef,
  rotuloSalvar,
  topo,
  onExcluir,
}: {
  servico: ServicoDto
  frente?: FrenteDto | null
  descricao: string
  editando: boolean
  onDismiss: () => void
  onSubmit: () => void
  rodape?: ReactNode
  children: ReactNode
  folhaRef: React.RefObject<HTMLFormElement>
  rotuloSalvar?: string
  topo?: ReactNode
  onExcluir?: () => void
}) {
  const tituloId = useId()
  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={onDismiss}
    >
      {/* formulário: o Enter (ou o "Ir" do teclado do celular) num campo grava */}
      <form
        ref={folhaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit()
        }}
        className="folha-flutuante flex max-h-[90dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-start justify-between border-b border-border px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1 pr-2">
            <p className="rotulo">
              Serviço · {servico.codigo}
              {/* a frente, quando o nome dela não é o do serviço */}
              {frente && frente.nome !== nomeNaFrente(servico, frente) ? ` · ${frente.nome}` : ''}
            </p>
            <h2 id={tituloId} className="mt-1 text-lg font-semibold text-on-surface">
              {nomeNaFrente(servico, frente)}
            </h2>
            <p className="mt-0.5 text-xs text-on-surface-dim">{maiuscula(descricao)}</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {topo}
          {children}
        </div>

        <div className="border-t border-border p-4 pb-safe-plus-4">
          {rodape}
          <Button type="submit" variant="primary" size="lg" className="w-full" data-testid="salvar-lancamento">
            {rotuloSalvar ?? (editando ? 'Atualizar lançamento' : 'Adicionar lançamento')}
          </Button>
          {editando && onExcluir && (
            <Button type="button" variant="ghost" className="mt-2 w-full text-bad" onClick={onExcluir}>
              Excluir lançamento
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}

function FormularioMedida({
  servico,
  locais,
  initial,
  frente,
  eixos,
  sugestao,
  onSave,
  onDismiss,
  rotuloSalvar,
  topo,
  onExcluir,
  ladosPermitidos,
  ladosFeitos,
}: Props) {
  const [base] = useState(() => initial ?? novoComSugestao(servico, sugestao))
  const f = useFormularioMedida({
    servico,
    locais,
    frente: frente ?? null,
    initial,
    base,
    kmPorLado: initial ? null : (sugestao?.kmPorLado ?? null),
    ladosPermitidos: ladosPermitidos ?? null,
    ladosFeitos: ladosFeitos ?? null,
  })
  const folhaRef = useFolha<HTMLFormElement>(true, onDismiss)

  function salvar() {
    let drafts: ApontamentoDraft[] | null = null
    flushSync(() => {
      drafts = f.validar()
    })
    if (!drafts) return focarPrimeiroInvalido(folhaRef.current)
    onSave(drafts)
  }

  return (
    <Folha
      servico={servico}
      frente={frente}
      descricao={[
        NOME_DA_FORMA[f.modo],
        servico.unidade ? `em ${servico.unidade}` : null,
        f.tresLados ? 'um lançamento por lado' : null,
      ]
        .filter(Boolean)
        .join(' · ')}
      editando={!!initial}
      onDismiss={onDismiss}
      onSubmit={salvar}
      folhaRef={folhaRef}
      rodape={<QuantidadeCalculada f={f} servico={servico} />}
      rotuloSalvar={rotuloSalvar}
      topo={topo}
      onExcluir={onExcluir}
    >
      <MedidaFields f={f} servico={servico} eixos={eixos ?? []} />
    </Folha>
  )
}

function FormularioQuantidade({
  servico,
  locais,
  initial,
  frente,
  sugestao,
  onSave,
  onDismiss,
  rotuloSalvar,
  topo,
  onExcluir,
}: Props) {
  const base = initial ?? novoComSugestao(servico, sugestao)
  const [qtd, setQtd] = useState(base.qtd != null ? String(base.qtd) : '')
  const [materialQtd, setMaterialQtd] = useState(
    base.materialQtd != null ? String(base.materialQtd) : '',
  )
  const [localId, setLocalId] = useState<string | null>(base.localId)
  const [estIni, setEstIni] = useState(base.estacaInicial)
  const [estFim, setEstFim] = useState(base.estacaFinal)
  const [obs, setObs] = useState(base.obs ?? '')
  const [picker, setPicker] = useState(false)
  // erro de cada campo, mostrado embaixo dele depois de tentar salvar; some quando o campo muda
  const [erros, setErros] = useState<Erros>({})
  const limpar = (campo: keyof Erros) =>
    setErros((e) => (e[campo] ? { ...e, [campo]: undefined } : e))
  const folhaRef = useFolha<HTMLFormElement>(true, onDismiss)
  const local = locais.find((l) => l.id === localId) ?? null
  const mat = servico.controla_material ? servico.material : null

  function salvar() {
    const q = parseNum(qtd)
    const m = parseNum(materialQtd)
    const r = resolverLocal(local, estIni, estFim)
    const novos: Erros = {}
    if (q == null || q < 0) novos.qtd = 'Informe a quantidade executada.'
    if (mat && !servico.material_pela_quantidade && servico.material_obrigatorio && m == null)
      novos.material = `Informe a quantidade de ${mat.nome}.`
    if (servico.exige_local && !local) novos.local = 'Escolha o local: este serviço exige.'
    if (!r.ok) {
      novos.estIni = r.campos.inicial
      novos.estFim = r.campos.final
    }
    flushSync(() => setErros(novos))
    if (q == null || q < 0 || novos.material || novos.local || !r.ok)
      return focarPrimeiroInvalido(folhaRef.current)
    onSave([
      {
        ...base,
        servico,
        qtd: q,
        materialQtd: mat ? (servico.material_pela_quantidade ? q : m) : null,
        localId: local?.id ?? null,
        localNome: local ? rotuloLocal(local) : null,
        estacaInicial: local?.tipo === 'eixo' ? estIni.trim() : '',
        estacaFinal: local?.tipo === 'eixo' ? estFim.trim() : '',
        posicaoInicioM: r.inicioM,
        posicaoFimM: r.fimM,
        obs: servico.habilita_obs ? obs.trim() || null : null,
      },
    ])
  }

  const itensPicker: (LocalDto | null)[] = servico.exige_local ? locais : [null, ...locais]

  return (
    <>
      <Folha
        servico={servico}
        frente={frente}
        descricao={
          [
            mat ? `material: ${mat.nome}` : null,
            servico.exige_local ? 'local obrigatório' : null,
            servico.habilita_obs ? null : 'sem observação',
          ]
            .filter(Boolean)
            .join(' · ') || 'quantidade do dia'
        }
        editando={!!initial}
        onDismiss={onDismiss}
        onSubmit={salvar}
        folhaRef={folhaRef}
        rotuloSalvar={rotuloSalvar}
        topo={topo}
        onExcluir={onExcluir}
      >
        <NumericField
          label={`Quantidade executada (${servico.unidade ?? '—'}) *`}
          value={qtd}
          onChange={(v) => {
            setQtd(v)
            limpar('qtd')
          }}
          erro={erros.qtd}
        />
        {mat && (
          <>
            <ReadOnlyRow
              label="Material"
              value={`${mat.nome}${mat.unidade ? ` (${mat.unidade})` : ''}`}
            />
            {servico.material_pela_quantidade ? (
              <MaterialCalculado unidade={mat.unidade} quantidade={parseNum(qtd)} />
            ) : (
              <NumericField
                label={`Quantidade de material${mat.unidade ? ` (${mat.unidade})` : ''}${servico.material_obrigatorio ? ' *' : ''}`}
                value={materialQtd}
                onChange={(v) => {
                  setMaterialQtd(v)
                  limpar('material')
                }}
                erro={erros.material}
              />
            )}
          </>
        )}
        <PickerField
          label={`Local${servico.exige_local ? ' *' : ''}`}
          value={local ? rotuloLocal(local) : servico.exige_local ? 'Selecionar…' : 'Sem local'}
          onClick={() => setPicker(true)}
          empty={servico.exige_local && !local}
          erro={erros.local}
          hint={
            locais.length === 0
              ? 'A obra não tem locais cadastrados'
              : !local
                ? 'Com o local, a produção cai na tarefa certa do cronograma'
                : undefined
          }
        />
        {local?.tipo === 'eixo' && (
          <div className="grid grid-cols-2 gap-3">
            <LabeledInput
              label={`${nomePosicao(local)} inicial *`}
              value={estIni}
              onChange={(v) => {
                setEstIni(v)
                limpar('estIni')
              }}
              placeholder={estacaInicialTexto(local)}
              inputMode={tecladoPosicao(local)}
              erro={erros.estIni}
            />
            <LabeledInput
              label={`${nomePosicao(local)} final *`}
              value={estFim}
              onChange={(v) => {
                setEstFim(v)
                limpar('estFim')
              }}
              placeholder={estacaFinalTexto(local)}
              inputMode={tecladoPosicao(local)}
              erro={erros.estFim}
            />
          </div>
        )}
        {servico.habilita_obs && (
          <LabeledInput label="Observação" value={obs} onChange={setObs} placeholder="Opcional" />
        )}
      </Folha>

      {picker && (
        <PickerSheet
          open
          title="Local"
          items={itensPicker}
          label={(l) => (l ? rotuloLocal(l) : 'Sem local')}
          sublabel={(l) => (l ? (l.tipo === 'area' ? 'Área' : 'Eixo') : null)}
          onPick={(l) => {
            setLocalId(l?.id ?? null)
            if (!l || l.tipo === 'area') {
              setEstIni('')
              setEstFim('')
            }
            setErros((e) => ({ ...e, local: undefined, estIni: undefined, estFim: undefined }))
            setPicker(false)
          }}
          onDismiss={() => setPicker(false)}
          emptyMessage="A obra não tem locais cadastrados."
        />
      )}
    </>
  )
}
