import { useRef, useState, type ChangeEvent, type ClipboardEvent, type ReactNode } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Campo } from '@/components/ui/campo'
import { Segmentado } from '@/components/ui/segmentado'
import { FiltroChips } from '@/components/ui/filtro-chips'
import { BarraFiltros, Filtro, FiltroMulti, FiltroUnico } from '@/components/ui/filtros'
import { DateRangePopover } from '@/components/ui/DateRangePopover'
import { BarraAvanco, FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { Carregando, ErroConsulta, Vazio } from '@/components/ui/estado'
import { Tooltip } from '@/components/ui/tooltip'
import { TabPill } from '@/components/ui/TabPill'
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from '@/components/ui/dropdown'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Sheet, SheetBody, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { CurvaS, reaisCurto } from '@/components/charts/CurvaS'
import { PonteQuantidade, type DegrauPonte } from '@/components/charts/PonteQuantidade'
import { RitmoDiario, type ColunaRitmo } from '@/components/charts/RitmoDiario'
import { Ajuda } from '@/components/ui/ajuda'
import { CabecalhoPar, LinhaPar } from '@/components/ui/linha-par'
import { CLASSE_ROTULO_GRADE, CelulaNumerica, focarCelula } from '@/components/ui/grade-numerica'
import { ehBloco, linhasDoBloco } from '@/lib/tabelas/colar-bloco'
import { fmtBRL } from '@/lib/money'
import { cn } from '@/lib/utils'

const SERVICOS = [
  { valor: 's1', rotulo: 'S01 Desmatamento e destocamento' },
  { valor: 's2', rotulo: 'S02 Escavação, carga e transporte de 1ª categoria' },
  { valor: 's3', rotulo: 'S03 Compactação de aterro' },
  { valor: 's4', rotulo: 'S05 Sub-base' },
  { valor: 's5', rotulo: 'S06 Base' }
]

const CURVA = Array.from({ length: 30 }, (_, i) => {
  const previsto = 120e6 / (1 + Math.exp(-(i - 14) / 3.2))
  return {
    data: new Date(Date.UTC(2026, 5, 1 + i * 14)).toISOString().slice(0, 10),
    previsto,
    realizado: i <= 12 ? previsto * (0.78 + i * 0.012) : null
  }
})

// a ponte do rascunho: 38,0 de plano, 8,0 de dia parado, 2,0 de equipe a menos, 3,6 de rendimento
const PONTE: DegrauPonte[] = [
  { id: 'plano', rotulo: 'Plano', valor: 38, tipo: 'nivel' },
  {
    id: 'dia_parado',
    rotulo: 'Dia parado',
    valor: -8,
    tipo: 'passo',
    ajuda: 'Dia programado sem produção.'
  },
  { id: 'equipe', rotulo: 'Equipe a menos', valor: -2, tipo: 'passo' },
  { id: 'meta_das_equipes', rotulo: 'Meta das equipes', valor: 28, tipo: 'nivel' },
  { id: 'rendimento', rotulo: 'Rendimento', valor: -3.6, tipo: 'passo' },
  { id: 'real', rotulo: 'Real', valor: 24.4, tipo: 'nivel' }
]

const RITMO: ColunaRitmo[] = Array.from({ length: 14 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 16 + i)).toISOString().slice(0, 10)
  const util = new Date(d + 'T12:00:00Z').getUTCDay() % 6 !== 0
  const equipes = !util ? 0 : i % 5 === 3 ? 1 : 2
  const blocos = Array.from({ length: equipes }, (_, k) => ({
    id: `e${k}`,
    nome: `Equipe ${k + 1}`,
    q: 1.6 + ((i * 7 + k * 3) % 5) * 0.12
  }))
  return {
    d,
    plano: util ? 4 : 0,
    real: blocos.reduce((s, b) => s + b.q, 0),
    alvo: equipes ? equipes * 2 : null,
    media: 2.6 + i * 0.05,
    blocos
  }
})

const TOKENS = [
  'bg',
  'bg-menu',
  'bg-panel',
  'bg-elevated',
  'border',
  'border-strong',
  'text',
  'text-muted',
  'text-dim',
  'accent',
  'success',
  'warn',
  'danger'
]

/**
 * Galeria dos componentes compartilhados, com os seus estados. Só existe no servidor de desenvolvimento
 * (`/galeria`): serve de vitrine, de alvo do axe e de conferência dos dois temas.
 */
/** Um campo de cada máscara, com o valor que o campo entrega ao lado (o que vai para o cálculo). */
function ExemploMascaras(): ReactNode {
  const [v, setV] = useState({
    quantidade: '18416,67',
    valor: '125000',
    equipes: '2',
    atraso: '-3',
    telefone: '',
    cnpj: '',
    placa: ''
  })
  const [horas, setHoras] = useState(8.5)
  const [solto, setSolto] = useState('1234,5')
  const campo = (
    k: keyof typeof v
  ): {
    'data-teste': string
    value: string
    onChange: (e: ChangeEvent<HTMLInputElement>) => void
  } => ({
    'data-teste': k,
    value: v[k],
    onChange: (e) => setV({ ...v, [k]: e.target.value })
  })
  const entrega = (t: string | number): ReactNode => (
    <span className="text-2xs text-text-dim">entrega: {JSON.stringify(t)}</span>
  )
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Campo rotulo="Quantidade (4 casas)">
        <Input
          mascara="decimal"
          casas={4}
          className="tabular text-right"
          {...campo('quantidade')}
        />
        {entrega(v.quantidade)}
      </Campo>
      <Campo rotulo="Valor (R$)">
        <Input
          mascara="decimal"
          casas={2}
          casasMin={2}
          className="tabular text-right"
          {...campo('valor')}
        />
        {entrega(v.valor)}
      </Campo>
      <Campo rotulo="Equipes (inteiro)">
        <Input mascara="inteiro" className="tabular text-right" {...campo('equipes')} />
        {entrega(v.equipes)}
      </Campo>
      <Campo rotulo="Atraso em dias (aceita negativo)">
        <Input mascara="inteiro" negativo className="tabular text-right" {...campo('atraso')} />
        {entrega(v.atraso)}
      </Campo>
      <Campo rotulo="Horas (o valor guardado é número)">
        <Input
          mascara="decimal"
          casas={2}
          data-teste="horas"
          className="tabular text-right"
          value={String(horas).replace('.', ',')}
          onChange={(e) => setHoras(Number(e.target.value.replace(',', '.')) || 0)}
        />
        {entrega(horas)}
      </Campo>
      <Campo rotulo="Grava ao sair do campo">
        <Input
          mascara="decimal"
          casas={3}
          data-teste="solto"
          className="tabular text-right"
          defaultValue="1234,5"
          onBlur={(e) => setSolto(e.target.value)}
        />
        {entrega(solto)}
      </Campo>
      <Campo rotulo="Telefone">
        <Input mascara="telefone" placeholder="(00) 00000-0000" {...campo('telefone')} />
        {entrega(v.telefone)}
      </Campo>
      <Campo rotulo="CNPJ">
        <Input mascara="cnpj" placeholder="00.000.000/0000-00" {...campo('cnpj')} />
        {entrega(v.cnpj)}
      </Campo>
      <Campo rotulo="Placa">
        <Input mascara="placa" placeholder="ABC1D23" {...campo('placa')} />
        {entrega(v.placa)}
      </Campo>
    </div>
  )
}

const INSUMOS_GRADE = [
  { id: 'eng', nome: 'Engenheiro residente', unidade: 'mês', preco: 18500 },
  { id: 'enc', nome: 'Encarregado geral', unidade: 'mês', preco: 9200 },
  { id: 'cam', nome: 'Caminhonete 4×4', unidade: 'mês', preco: 6400 }
]
const MESES_GRADE = 6

/**
 * Grade numérica com as peças de `ui/grade-numerica`: uma linha por insumo, uma coluna por mês. Setas entre as
 * células, Ctrl+R preenche à direita e um bloco copiado de planilha entra a partir da célula em foco.
 */
function ExemploGradeNumerica(): ReactNode {
  const raiz = useRef<HTMLDivElement>(null)
  const [qtd, setQtd] = useState<number[][]>([
    [1, 1, 1, 1, 1, 0.5],
    [2, 2, 3, 3, 2, 1],
    [3, 3, 3, 2, 2, 0]
  ])
  /** Grava `v` da coluna `c` até `ate` (inclusive) na linha `r`. */
  const gravar = (r: number, c: number, ate: number, v: number | null): void =>
    setQtd((m) =>
      m.map((linha, i) =>
        i === r ? linha.map((x, j) => (j >= c && j <= ate ? (v ?? 0) : x)) : linha
      )
    )
  const colar = (r: number, c: number, e: ClipboardEvent<HTMLInputElement>): void => {
    const txt = e.clipboardData.getData('text')
    if (!ehBloco(txt)) return
    e.preventDefault()
    const bloco = linhasDoBloco(txt, r, c, INSUMOS_GRADE.length, MESES_GRADE, {
      linhasVazias: 'manter'
    })
    setQtd((m) => {
      const novo = m.map((linha) => [...linha])
      for (const linha of bloco)
        for (const cel of linha.celulas) novo[linha.r]![cel.c] = Math.max(0, cel.valor ?? 0)
      return novo
    })
  }
  const focar = (r: number, c: number): void => {
    if (r < 0 || r >= INSUMOS_GRADE.length || c < 0 || c >= MESES_GRADE) return
    focarCelula(raiz, r, c)
  }
  const meses = Array.from({ length: MESES_GRADE }, (_, m) => m)
  const totalMes = (m: number): number =>
    INSUMOS_GRADE.reduce((a, ins, r) => a + qtd[r]![m]! * ins.preco, 0)
  const celCab = 'px-2 py-1.5 border-b border-border'
  return (
    <div
      ref={raiz}
      role="region"
      aria-label="Grade de exemplo: quantidade de cada insumo por mês"
      className="overflow-auto rounded border border-border"
    >
      <table className="w-full text-xs border-separate border-spacing-0" data-sem-ajuste>
        <thead className="bg-bg-elevated">
          <tr className={CLASSE_ROTULO_GRADE}>
            <th className={cn(celCab, 'text-left min-w-[200px]')}>Insumo</th>
            <th className={cn(celCab, 'text-left')}>Unidade</th>
            <th className={cn(celCab, 'text-right')}>Custo</th>
            {meses.map((m) => (
              <th key={m} className={cn(celCab, 'text-right w-[88px] min-w-[88px]')}>
                Mês {m + 1}
              </th>
            ))}
            <th className={cn(celCab, 'text-right')}>Total</th>
          </tr>
        </thead>
        <tbody>
          {INSUMOS_GRADE.map((ins, r) => (
            <tr key={ins.id}>
              <th
                scope="row"
                className="px-2 py-0.5 border-b border-border text-left font-normal text-text"
              >
                {ins.nome}
              </th>
              <td className="px-2 py-0.5 border-b border-border text-text-muted">{ins.unidade}</td>
              <td className="px-2 py-0.5 border-b border-border text-right tabular text-text-muted">
                {fmtBRL(ins.preco)}
              </td>
              {meses.map((m) => (
                <td key={m} className="px-1 py-0.5 border-b border-border">
                  <CelulaNumerica
                    r={r}
                    c={m}
                    rotulo={`Quantidade de ${ins.nome}, em ${ins.unidade}, no mês ${m + 1}`}
                    valor={qtd[r]![m]!}
                    editavel
                    onCommit={(v) => gravar(r, m, m, v)}
                    onNav={(dr, dc) => focar(r + dr, m + dc)}
                    onPaste={(e) => colar(r, m, e)}
                    setasLaterais
                    aoPreencherDireita={(v) => gravar(r, m, MESES_GRADE - 1, v)}
                  />
                </td>
              ))}
              <td className="px-2 py-0.5 border-b border-border text-right tabular">
                {fmtBRL(qtd[r]!.reduce((a, x) => a + x * ins.preco, 0))}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-bg-elevated tabular">
          <tr>
            <th scope="row" colSpan={3} className={cn('px-2 py-1 text-left', CLASSE_ROTULO_GRADE)}>
              Total do mês
            </th>
            {meses.map((m) => (
              <td key={m} className="px-2 py-1 text-right font-semibold">
                {reaisCurto(totalMes(m))}
              </td>
            ))}
            <td className="px-2 py-1 text-right font-semibold">
              {fmtBRL(meses.reduce((a, m) => a + totalMes(m), 0))}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function GaleriaPage(): ReactNode {
  const confirmar = useConfirm()
  const [modo, setModo] = useState<'a' | 'b' | 'c'>('a')
  const [chips, setChips] = useState<string[]>(['aberto'])
  const [multi, setMulti] = useState<string[]>([])
  const [unico, setUnico] = useState<string | null>(null)
  const [de, setDe] = useState<string | null>(null)
  const [ate, setAte] = useState<string | null>(null)
  const [aba, setAba] = useState<'um' | 'dois'>('um')
  const [dialogo, setDialogo] = useState(false)
  const [painel, setPainel] = useState(false)

  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title="Galeria de componentes"
        subtitle="Componentes compartilhados e os seus estados, para conferir nos dois temas"
        actions={
          <>
            <Button variant="secondary" size="sm">
              Ação secundária
            </Button>
            <Button size="sm">
              <Plus size={12} /> Ação principal
            </Button>
          </>
        }
      />
      <BarraFiltros
        aoLimpar={
          multi.length || unico || de
            ? () => (setMulti([]), setUnico(null), setDe(null), setAte(null))
            : null
        }
      >
        <Filtro rotulo="Período">
          <DateRangePopover
            from={de}
            to={ate}
            onChange={(d, a) => {
              setDe(d)
              setAte(a)
            }}
            placeholder="Todo o período"
          />
        </Filtro>
        <FiltroMulti rotulo="Serviços" opcoes={SERVICOS} selecionados={multi} aoMudar={setMulti} />
        <FiltroUnico
          rotulo="Serviço"
          todos="Todos os serviços"
          opcoes={SERVICOS}
          valor={unico}
          aoMudar={setUnico}
        />
      </BarraFiltros>

      <div className="flex-1 overflow-auto p-5 flex flex-col gap-5">
        <FaixaIndicadores rotulo="Indicadores">
          <Indicador rotulo="Avanço físico" valor="38,4%">
            <BarraAvanco valor={0.384} marca={0.42} />
            <span>previsto até hoje: 42,0%</span>
          </Indicador>
          <Indicador rotulo="Valor executado" valor="R$ 48,2 mi">
            <span>de R$ 127,2 mi previstos</span>
          </Indicador>
          <Indicador rotulo="Alertas críticos" valor="3" tom="danger">
            <span>7 alertas abertos</span>
          </Indicador>
          <Indicador rotulo="Com clique" valor="24" unidade="serviços" aoClicar={() => undefined}>
            <span>abre a página do número</span>
          </Indicador>
          <Indicador rotulo="Carregando" valor="" carregando />
        </FaixaIndicadores>

        <Secao titulo="Botões e selos" nota="variantes e tamanhos">
          <div className="flex flex-wrap items-center gap-2">
            <Button>Principal</Button>
            <Button variant="secondary">Secundário</Button>
            <Button variant="outline">Contorno</Button>
            <Button variant="ghost">Discreto</Button>
            <Button variant="danger">
              <Trash2 size={12} /> Excluir
            </Button>
            <Button variant="link">Link</Button>
            <Button disabled>Desabilitado</Button>
            <Button size="sm">Pequeno</Button>
            <Button size="lg">Grande</Button>
            <IconButton aria-label="Editar" title="Editar">
              <Pencil size={14} />
            </IconButton>
            <Tooltip content="Dica em portal, ligada por aria-describedby">
              <Button variant="secondary">Com dica</Button>
            </Tooltip>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge>Padrão</Badge>
            <Badge variant="accent">Em andamento</Badge>
            <Badge variant="success">No prazo</Badge>
            <Badge variant="warn">Em risco</Badge>
            <Badge variant="danger">Atrasado</Badge>
            <Badge variant="outline">Não iniciado</Badge>
          </div>
        </Secao>

        <Secao titulo="Campos" nota="rótulo, dica e erro ligados ao controle">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Campo rotulo="Nome" obrigatorio>
              <Input placeholder="Ex.: Frente 1" />
            </Campo>
            <Campo rotulo="Quantidade" dica="Na unidade do serviço">
              <Input mascara="decimal" casas={4} placeholder="0,00" className="tabular" />
            </Campo>
            <Campo rotulo="Estaca inicial" erro="Use o formato 12+300.">
              <Input defaultValue="12/300" />
            </Campo>
            <Campo rotulo="Tipo">
              <Select defaultValue="b">
                <option value="a">Jazida</option>
                <option value="b">Bota-fora</option>
              </Select>
            </Campo>
          </div>
        </Secao>

        <Secao
          titulo="Máscaras"
          nota="formatam enquanto se digita; o campo entrega o número sem ponto de milhar"
        >
          <ExemploMascaras />
        </Secao>

        <Secao
          titulo="Grade numérica"
          nota="grava ao sair; Enter e setas navegam, Ctrl+R preenche à direita, colar entra em bloco"
        >
          <ExemploGradeNumerica />
        </Secao>

        <Secao titulo="Escolhas e abas">
          <div className="flex flex-wrap items-center gap-4">
            <Segmentado
              rotulo="Visão"
              valor={modo}
              aoMudar={setModo}
              opcoes={[
                { valor: 'a', rotulo: '7 dias' },
                { valor: 'b', rotulo: '30 dias' },
                {
                  valor: 'c',
                  rotulo: '90 dias',
                  desabilitado: true,
                  titulo: 'Sem dados de 90 dias'
                }
              ]}
            />
            <FiltroChips
              rotulo="Situação"
              opcoes={[
                { valor: 'aberto', rotulo: 'Abertos' },
                { valor: 'silenciado', rotulo: 'Silenciados' },
                { valor: 'resolvido', rotulo: 'Resolvidos' }
              ]}
              valores={chips}
              aoMudar={setChips}
            />
            <div role="tablist" aria-label="Abas de exemplo" className="flex gap-4">
              <TabPill active={aba === 'um'} onClick={() => setAba('um')}>
                Primeira aba
              </TabPill>
              <TabPill active={aba === 'dois'} onClick={() => setAba('dois')}>
                Segunda aba
              </TabPill>
            </div>
            <Dropdown
              trigger={
                <Button variant="secondary" aria-haspopup="menu">
                  Menu de ações
                </Button>
              }
            >
              <DropdownLabel>Linha</DropdownLabel>
              <DropdownItem>
                <Pencil size={12} /> Editar
              </DropdownItem>
              <DropdownItem disabled title="Motivo de estar desabilitado">
                Mover
              </DropdownItem>
              <DropdownSeparator />
              <DropdownItem variant="danger">
                <Trash2 size={12} /> Excluir
              </DropdownItem>
            </Dropdown>
          </div>
        </Secao>

        <div className="grid gap-5 lg:grid-cols-3">
          <Secao titulo="Carregando">
            <Carregando />
          </Secao>
          <Secao titulo="Erro de consulta">
            <ErroConsulta
              erro={new Error('permission denied for table acompanhamento_producao')}
              oQue="a produção"
              aoTentar={() => undefined}
            />
          </Secao>
          <Secao titulo="Vazio de bloco">
            <Vazio acao={<Button size="sm">Lançar produção</Button>}>
              Nenhuma produção lançada neste período. Lance a produção do dia para ver o avanço.
            </Vazio>
          </Secao>
        </div>

        <Secao titulo="Curva S" nota="previsto em linha tracejada, realizado em azul">
          <CurvaS
            pontos={CURVA}
            formatar={reaisCurto}
            rotuloRealizado="Executado"
            altura={220}
            faixa={{ de: CURVA[10].data, ate: CURVA[12].data }}
          />
        </Secao>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Secao
            titulo="Pares e ajuda"
            nota="real | referência, com o traço da referência na barra"
          >
            <CabecalhoPar>real | previsto</CabecalhoPar>
            <LinhaPar
              rotulo="Acumulado"
              ajuda="Do início do serviço até o fim do período, contra o que a linha de base pedia até lá."
              barra={0.34}
              marca={0.52}
              rotuloMarca="O traço marca o previsto: 52%"
              real="34%"
              referencia="52%"
              apoio="43,9 | 67,1 mil m³"
              tom="warn"
            />
            <LinhaPar
              rotulo="Período"
              barra={0.61}
              marca={0.64}
              real="24,4"
              referencia="38,0"
              apoio="mil m³"
              tom="success"
            />
            <p className="mt-2 flex items-center gap-1 text-sm text-text-muted">
              Botão de ajuda solto
              <Ajuda titulo="Atraso previsto">
                Fim projetado menos o fim do plano, em dias corridos.
              </Ajuda>
            </p>
          </Secao>
          <Secao titulo="Do plano ao real" nota="ponte em quantidade, sempre fecha">
            <PonteQuantidade
              degraus={PONTE}
              formatar={(v) =>
                v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
              }
              rotulo="Do plano ao real, em mil m³"
            />
          </Secao>
        </div>

        <Secao
          titulo="Ritmo"
          nota="contorno = meta das equipes, preenchido = produzido, degrau = plano"
        >
          <RitmoDiario
            colunas={RITMO}
            formatar={(v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
            descricao="Ritmo de exemplo: duas semanas de produção de duas equipes"
            altura={200}
          />
        </Secao>

        <Secao titulo="Camadas" nota="Esc fecha só a de cima; o foco volta ao botão">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setDialogo(true)}>
              Abrir diálogo
            </Button>
            <Button variant="secondary" onClick={() => setPainel(true)}>
              Abrir painel lateral
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void confirmar({
                  title: 'Excluir 3 lançamentos?',
                  description: 'A produção desses dias sai do realizado. Não dá para desfazer.',
                  confirmLabel: 'Excluir',
                  variant: 'danger'
                })
              }
            >
              Pedir confirmação
            </Button>
          </div>
        </Secao>

        <Secao titulo="Vazio de página">
          <EmptyState
            icon="inbox"
            title="Nenhum reajuste"
            description="Crie os grupos de índices, classifique as receitas e aplique na data do reajuste."
            action={<Button>Novo reajuste</Button>}
          />
        </Secao>

        <Secao titulo="Cores" nota="papéis do tema em uso">
          <div className="flex flex-wrap gap-2">
            {TOKENS.map((t) => (
              <div key={t} className="w-28 text-xs text-text-muted">
                <div
                  className="h-10 rounded border border-border-strong"
                  style={{ background: `var(--${t})` }}
                />
                {t}
              </div>
            ))}
          </div>
        </Secao>
      </div>

      <Dialog open={dialogo} onOpenChange={setDialogo}>
        <DialogHeader>
          <DialogTitle>Novo local</DialogTitle>
          <DialogDescription>Jazida, bota-fora ou usina usados nas viagens.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          <Campo rotulo="Nome" obrigatorio erro="Informe o nome do local.">
            <Input autoFocus />
          </Campo>
          <Campo rotulo="Acesso (km)" dica="Distância do local até o eixo">
            <Input mascara="decimal" casas={3} className="tabular" />
          </Campo>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setDialogo(false)}>
            Cancelar
          </Button>
          <Button onClick={() => setDialogo(false)}>Incluir local</Button>
        </DialogFooter>
      </Dialog>

      <Sheet open={painel} onOpenChange={setPainel}>
        <SheetHeader>
          <SheetTitle>Detalhe do lançamento</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <p className="text-sm text-text-muted">Conteúdo do painel lateral.</p>
        </SheetBody>
        <SheetFooter>
          <Button variant="secondary" onClick={() => setPainel(false)}>
            Fechar
          </Button>
        </SheetFooter>
      </Sheet>
    </div>
  )
}
