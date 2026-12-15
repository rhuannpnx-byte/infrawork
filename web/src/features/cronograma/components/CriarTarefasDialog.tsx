/**
 * Criar tarefas (o "Insert task" do ApeX + a criação de tarefas da importação de quantidades do DynaRoad):
 *  - **Das quantidades por local**: matriz serviços × locais com o que o template ainda tem livre (não coberto por
 *    tarefas "do template"); uma tarefa por sequência contígua (padrão do DynaRoad), uma por local, ou uma por janela
 *    de N metros; os locais ficam "do template" e acompanham a planilha.
 *  - **Manual**: serviço, quantidade e local (eixo com estaca inicial/final, área ou sem local), manual ou do template.
 * Custos indiretos viram tarefas de indireto (a janela vem das diretas). O indireto analítico do orçamento (composição
 * mês a mês) entra com a distribuição mês a mês, uma tarefa só por item, e só receita e taxas para escolher.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { TabPill } from '@/components/ui/TabPill'
import { ListaPesquisavel, type OpcaoLista } from '@/components/ui/lista-pesquisavel'
import { estacaDigitada, opcoesEstaca, type OpcaoEstaca } from '../lib/opcoes-estaca'
import { useTrechosQuantidadeTemplatesAtuais } from '@/features/planejamento/hooks/trechos'
import { useItensSincronizaveis } from '@/features/planejamento/hooks/tarefas'
import { useCriarTarefaIndireta } from '@/features/planejamento/hooks/indireto-config'
import { IndiretoCampos } from './IndiretoCampos'
import {
  configsParaCriar,
  FORM_INDIRETO_ANALITICO,
  FORM_INDIRETO_PADRAO,
  inputDoConfig,
  rotuloParcela,
  type FormIndireto
} from './indireto-form'
import { segmentosDoTemplate } from '@/features/planejamento/lib/trecho'
import {
  faixasDeDivisao,
  faixasLivresDoServico,
  quantidadeNaFaixa,
  type SegmentoValores
} from '@/lib/quantidades/segmentos'
import { cn } from '@/lib/utils'
import { contar } from '@/lib/rotulos'
import type { CalculoCronograma } from '../hooks/calculo'
import { invalidarCronograma } from '../hooks/calculo'
import {
  traduzirErro,
  useCriarDasQuantidades,
  useCriarTarefas,
  type LocalInput,
  type NovaTarefa,
  type OpcoesCriarDasQuantidades
} from '../hooks/edicao'
import type { TrechoEntrada } from '../motor/tipos'
import { fmtEstacaCompacta, fmtNum, lerEstaca, textoEstaca } from '../visoes/formato'
import { Campo } from './campos'
import { lerNumero } from './campos-util'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { casaBusca } from '@/lib/texto/busca'

interface Props {
  calc: CalculoCronograma
  obraId: string
  /** tarefa-resumo de destino (null = raiz); undefined = fechado */
  destino: string | null | undefined
  onFechar: () => void
}

export function CriarTarefasDialog({ calc, obraId, destino, onFechar }: Props): ReactNode {
  return (
    <Dialog
      open={destino !== undefined && !!calc.entrada}
      onOpenChange={(o) => !o && onFechar()}
      size="xl"
      className="max-w-7xl"
    >
      {destino !== undefined && calc.entrada ? (
        <Conteudo calc={calc} obraId={obraId} destino={destino} onFechar={onFechar} />
      ) : null}
    </Dialog>
  )
}

type Aba = 'quantidades' | 'manual'
type Modo = OpcoesCriarDasQuantidades['modo']

interface LinhaManual {
  qtd: string
  trecho: string
  ini: string
  fim: string
  origem: 'manual' | 'trecho'
}

interface Previa {
  nome: string
  trecho: TrechoEntrada
  itemId: string
  faixas: { ini: number; fim: number }[]
  quantidade: number
}

const chaveCel = (trechoId: string, itemId: string): string => `${trechoId}|${itemId}`

function Conteudo({
  calc,
  obraId,
  destino,
  onFechar
}: Omit<Props, 'destino'> & { destino: string | null }): ReactNode {
  const e = calc.entrada!
  const planoId = e.plano.id
  const qc = useQueryClient()
  const itensQ = useItensSincronizaveis(planoId, obraId)
  const templates = useTrechosQuantidadeTemplatesAtuais(e.trechos.map((t) => t.id))
  const criar = useCriarTarefas()
  const criarDasQtd = useCriarDasQuantidades()
  const criarIndireta = useCriarTarefaIndireta()

  const [aba, setAba] = useState<Aba>('quantidades')
  const [pai, setPai] = useState<string>(destino ?? '')
  const [sentido, setSentido] = useState<'crescente' | 'decrescente'>('crescente')
  const [modo, setModo] = useState<Modo>('sequencia')
  const [janela, setJanela] = useState('1000')
  const [celulas, setCelulas] = useState<Set<string>>(new Set())
  const [busca, setBusca] = useState('')
  const [sel, setSel] = useState<Map<string, LinhaManual>>(new Map())
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [formInd, setFormInd] = useState<FormIndireto>(FORM_INDIRETO_PADRAO)
  const [formIndAna, setFormIndAna] = useState<FormIndireto>(FORM_INDIRETO_ANALITICO)

  const itens = itensQ.data ?? []
  const diretos = useMemo(() => itens.filter((i) => !i.indireto_id), [itens])
  const modoSel = (id: string): 'valor' | 'analitico' | null =>
    itens.find((x) => x.id === id)?.indireto_modo ?? null
  const nIndSel = [...sel.keys()].filter((id) => modoSel(id) === 'valor').length
  const nAnaSel = [...sel.keys()].filter((id) => modoSel(id) === 'analitico').length
  // no parcelado cada indireto vira uma tarefa por parcela; o mês a mês é uma tarefa só
  const nCriar =
    sel.size -
    nIndSel +
    nIndSel * (formInd.distribuicao === 'parcelado' ? formInd.parcelas.length : 1)
  const segsPorTrecho = useMemo(() => {
    const m = new Map<string, SegmentoValores[]>()
    for (const t of e.trechos) m.set(t.id, segmentosDoTemplate(templates.get(t.id)))
    return m
  }, [e.trechos, templates])

  const grupos = e.tarefas.filter((t) => t.tipo_no === 'grupo')
  const caminho = (id: string): string => {
    const nomes: string[] = []
    let x: string | null = id
    while (x) {
      const t = e.tarefas.find((y) => y.id === x)
      if (!t) break
      nomes.unshift(t.nome)
      x = t.parent_id
    }
    return nomes.join(' › ')
  }

  // ── das quantidades por local ──────────────────────────────────────────────────────────────────────────────────
  /** locais "do template" já criados do serviço no trecho (cobertura) */
  const cobertos = (itemId: string, trecho: TrechoEntrada): [number, number][] => {
    const out: [number, number][] = []
    for (const t of e.tarefas) {
      if (t.item_orcamentario_id !== itemId) continue
      for (const l of t.locais) {
        if (l.trecho_id !== trecho.id || l.qtd_origem !== 'trecho') continue
        if (trecho.tipo === 'area') out.push([0, 1])
        else if (l.inicio_m !== null && l.fim_m !== null) out.push([l.inicio_m, l.fim_m])
      }
    }
    return out
  }
  const celulasInfo = useMemo(() => {
    const m = new Map<
      string,
      { total: number; livre: number; seqs: { ini: number; fim: number; total: number }[] }
    >()
    for (const t of e.trechos) {
      const segs = segsPorTrecho.get(t.id) ?? []
      for (const it of diretos) {
        const total = segs.reduce((s, x) => s + (x.valores[it.id] ?? 0), 0)
        if (!(total > 0)) continue
        const seqs = faixasLivresDoServico(segs, it.id, cobertos(it.id, t))
        m.set(chaveCel(t.id, it.id), {
          total,
          livre: seqs.reduce((s, x) => s + x.total, 0),
          seqs
        })
      }
    }
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.trechos, e.tarefas, diretos, segsPorTrecho])
  const locaisComTemplate = e.trechos.filter((t) =>
    diretos.some((it) => celulasInfo.has(chaveCel(t.id, it.id)))
  )
  const servicosComTemplate = diretos.filter((it) =>
    e.trechos.some((t) => celulasInfo.has(chaveCel(t.id, it.id)))
  )
  const janelaM = lerNumero(janela) ?? 0

  const previa: Previa[] = useMemo(() => {
    const out: Previa[] = []
    for (const t of locaisComTemplate)
      for (const it of servicosComTemplate) {
        const k = chaveCel(t.id, it.id)
        if (!celulas.has(k)) continue
        const info = celulasInfo.get(k)
        if (!info || info.seqs.length === 0) continue
        const segs = segsPorTrecho.get(t.id) ?? []
        const prefixo = `${it.descricao} ${t.nome}`
        let faixas: { ini: number; fim: number }[][]
        if (t.tipo === 'area' || modo === 'local') faixas = [info.seqs]
        else if (modo === 'janela' && janelaM > 0)
          faixas = info.seqs.flatMap((s) =>
            faixasDeDivisao(s.ini, s.fim, janelaM).map(([ini, fim]) => [{ ini, fim }])
          )
        else faixas = info.seqs.map((s) => [s])
        faixas.forEach((fx, i) =>
          out.push({
            nome: faixas.length > 1 ? `${prefixo} ${i + 1}` : prefixo,
            trecho: t,
            itemId: it.id,
            faixas: fx,
            quantidade:
              t.tipo === 'area'
                ? info.livre
                : fx.reduce((s, f) => s + quantidadeNaFaixa(segs, it.id, f.ini, f.fim), 0)
          })
        )
      }
    return out
  }, [celulas, celulasInfo, locaisComTemplate, servicosComTemplate, segsPorTrecho, modo, janelaM])

  const alternarCel = (k: string): void => {
    const n = new Set(celulas)
    if (n.has(k)) n.delete(k)
    else n.add(k)
    setCelulas(n)
  }
  const alternarVarias = (ks: string[]): void => {
    const livres = ks.filter((k) => (celulasInfo.get(k)?.livre ?? 0) > 0)
    const todas = livres.length > 0 && livres.every((k) => celulas.has(k))
    const n = new Set(celulas)
    for (const k of livres) {
      if (todas) n.delete(k)
      else n.add(k)
    }
    setCelulas(n)
  }

  const criarDasQuantidades = async (): Promise<void> => {
    setErro(null)
    if (modo === 'janela' && !(janelaM > 0))
      return setErro('Informe o tamanho da janela em metros.')
    const porTrecho = new Map<string, string[]>()
    for (const k of celulas) {
      const [trechoId, itemId] = k.split('|') as [string, string]
      if (!(celulasInfo.get(k)?.livre ?? 0)) continue
      porTrecho.set(trechoId, [...(porTrecho.get(trechoId) ?? []), itemId])
    }
    if (porTrecho.size === 0) return setErro('Marque ao menos uma célula com quantidade livre.')
    setSalvando(true)
    try {
      let n = 0
      for (const [trechoId, itensIds] of porTrecho) {
        const ids = await criarDasQtd.mutateAsync({
          planejamentoId: planoId,
          parentId: pai || null,
          trechos: [trechoId],
          itens: itensIds,
          opcoes: { modo, janela_m: modo === 'janela' ? janelaM : null, sentido }
        })
        n += ids.length
      }
      await invalidarCronograma(qc, planoId)
      void qc.invalidateQueries({ queryKey: ['planejamento', 'itens-sincronizaveis'] })
      if (n === 0) return setErro('Nada a criar: as quantidades marcadas já estão em tarefas.')
      onFechar()
    } catch (x) {
      setErro(traduzirErro(x instanceof Error ? x.message : String(x)))
    } finally {
      setSalvando(false)
    }
  }

  // ── manual ────────────────────────────────────────────────────────────────────────────────────────────────────
  const itensFiltrados = useMemo(() => {
    return itens.filter((i) => casaBusca(busca, i.codigo, i.descricao))
  }, [itens, busca])
  const alternar = (id: string, restante: number): void => {
    const m = new Map(sel)
    if (m.has(id)) m.delete(id)
    else
      m.set(id, {
        qtd: restante > 0 ? numeroParaCampo(restante, 6) : '',
        trecho: '',
        ini: '',
        fim: '',
        origem: 'manual'
      })
    setSel(m)
  }
  const mudar = (id: string, x: Partial<LinhaManual>): void => {
    const m = new Map(sel)
    const cur = m.get(id)!
    const prox = { ...cur, ...x }
    if (x.trecho !== undefined && x.trecho !== cur.trecho) {
      const tr = e.trechos.find((t) => t.id === x.trecho)
      prox.ini = tr && tr.tipo === 'eixo' ? textoEstaca(0, tr) : ''
      prox.fim = tr && tr.tipo === 'eixo' ? textoEstaca(tr.comprimento_m ?? 0, tr) : ''
      prox.origem = 'manual'
    }
    m.set(id, prox)
    setSel(m)
  }
  /** quantidade do template na faixa digitada (dica e valor "do template") */
  const noTemplate = (itemId: string, l: LinhaManual): number | null => {
    const tr = e.trechos.find((t) => t.id === l.trecho)
    if (!tr) return null
    const segs = segsPorTrecho.get(tr.id) ?? []
    if (!segs.some((s) => (s.valores[itemId] ?? 0) > 0)) return null
    if (tr.tipo === 'area') return segs.reduce((s, x) => s + (x.valores[itemId] ?? 0), 0)
    const a = lerEstaca(l.ini, tr),
      b = lerEstaca(l.fim, tr)
    if (a === null || b === null || !(b > a)) return null
    return quantidadeNaFaixa(segs, itemId, a, b)
  }

  const criarManual = async (): Promise<void> => {
    setErro(null)
    const irmaos = e.tarefas.filter((t) => (t.parent_id ?? '') === pai)
    let ordem = irmaos.length ? Math.max(...irmaos.map((t) => t.ordem)) + 1 : 0
    const diretas: NovaTarefa[] = []
    const indiretas: string[] = []
    const analiticas: string[] = []
    // na ordem dos serviços (a lista já vem na ordem única), não na ordem em que foram marcados
    for (const it of itens) {
      const l = sel.get(it.id)
      if (!l) continue
      const id = it.id
      if (it.indireto_modo === 'analitico') {
        analiticas.push(id)
        continue
      }
      if (it.indireto_id) {
        indiretas.push(id)
        continue
      }
      const q = lerNumero(l.qtd)
      const tr = l.trecho ? e.trechos.find((t) => t.id === l.trecho) : undefined
      if (l.origem !== 'trecho' && (q === null || q <= 0))
        return setErro(`${it.codigo}: informe a quantidade.`)
      let locais: LocalInput[] | undefined
      if (tr) {
        if (tr.tipo === 'area') {
          locais = [
            {
              trecho_id: tr.id,
              inicio_m: null,
              fim_m: null,
              quantidade: l.origem === 'trecho' ? 0 : (q ?? 0),
              qtd_origem: l.origem
            }
          ]
        } else {
          const a = lerEstaca(l.ini, tr),
            b = lerEstaca(l.fim, tr)
          if (a === null || b === null)
            return setErro(
              `${it.codigo}: estaca fora do trecho ${tr.nome} (${textoEstaca(0, tr)} – ${textoEstaca(tr.comprimento_m ?? 0, tr)}).`
            )
          if (!(b > a))
            return setErro(`${it.codigo}: a estaca final precisa ser maior que a inicial.`)
          if (l.origem === 'trecho' && !(noTemplate(id, l) ?? 0 > 0))
            return setErro(`${it.codigo}: o template de ${tr.nome} não tem quantidade nessa faixa.`)
          locais = [
            {
              trecho_id: tr.id,
              inicio_m: a,
              fim_m: b,
              quantidade: l.origem === 'trecho' ? 0 : (q ?? 0),
              qtd_origem: l.origem
            }
          ]
        }
      }
      diretas.push({
        item_orcamentario_id: id,
        quantidade: l.origem === 'trecho' ? null : q,
        parent_id: pai || null,
        sentido,
        locais
      })
    }
    if (!diretas.length && !indiretas.length && !analiticas.length)
      return setErro('Escolha ao menos um serviço.')
    const cfgsInd = indiretas.length ? configsParaCriar(formInd) : []
    if (typeof cfgsInd === 'string') return setErro(cfgsInd)
    const cfgsAna = analiticas.length ? configsParaCriar(formIndAna) : []
    if (typeof cfgsAna === 'string') return setErro(`Indireto mês a mês: ${cfgsAna}`)
    setSalvando(true)
    try {
      if (diretas.length)
        await criar.mutateAsync({ planejamentoId: planoId, tarefas: diretas, ordemInicial: ordem })
      ordem += diretas.length
      // parcelado: uma tarefa por parcela, com a parcela no nome
      for (const item of indiretas) {
        const desc = itens.find((x) => x.id === item)?.descricao ?? ''
        for (const cfg of cfgsInd) {
          const rot = cfgsInd.length > 1 ? rotuloParcela(cfg) : null
          await criarIndireta.mutateAsync({
            planejamento_id: planoId,
            item_orcamentario_id: item,
            config: inputDoConfig(cfg),
            parent_id: pai || null,
            nome_custom: rot ? `${desc} (${rot})` : null,
            ordem: ordem++
          })
        }
      }
      // mês a mês: uma tarefa por item, com a distribuição mês a mês
      for (const item of analiticas)
        for (const cfg of cfgsAna)
          await criarIndireta.mutateAsync({
            planejamento_id: planoId,
            item_orcamentario_id: item,
            config: inputDoConfig(cfg),
            parent_id: pai || null,
            nome_custom: null,
            ordem: ordem++
          })
      await invalidarCronograma(qc, planoId)
      void qc.invalidateQueries({ queryKey: ['planejamento', 'itens-sincronizaveis'] })
      onFechar()
    } catch (x) {
      setErro(traduzirErro(x instanceof Error ? x.message : String(x)))
    } finally {
      setSalvando(false)
    }
  }

  const faixaTexto = (t: TrechoEntrada, fx: { ini: number; fim: number }[]): string =>
    t.tipo === 'area'
      ? 'área inteira'
      : fx.map((f) => `${fmtEstacaCompacta(f.ini, t)} – ${fmtEstacaCompacta(f.fim, t)}`).join(' · ')

  return (
    <>
      <DialogHeader>
        <DialogTitle>Criar tarefas</DialogTitle>
        <DialogDescription>
          A tarefa nasce do serviço do orçamento e dos seus locais. A quantidade de cada local vem
          da planilha de quantidades (“do template”) ou é digitada.
        </DialogDescription>
        <div
          role="tablist"
          aria-label="Como criar as tarefas"
          className="mt-2 flex gap-4 border-b border-border -mb-3"
        >
          <TabPill active={aba === 'quantidades'} onClick={() => setAba('quantidades')}>
            Das quantidades por local
          </TabPill>
          <TabPill active={aba === 'manual'} onClick={() => setAba('manual')}>
            Manual
          </TabPill>
        </div>
      </DialogHeader>
      <DialogBody className="max-h-[72vh] space-y-3 overflow-y-auto">
        <DialogErrorBanner message={erro} />
        <div className="flex items-end gap-3 flex-wrap">
          <Campo rotulo="Tarefa-resumo de destino" className="w-72">
            <Select value={pai} onChange={(x) => setPai(x.target.value)}>
              <option value="">Raiz do plano</option>
              {grupos.map((g) => (
                <option key={g.id} value={g.id}>
                  {caminho(g.id)}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Sentido" className="w-36">
            <Select
              value={sentido}
              onChange={(x) => setSentido(x.target.value as 'crescente' | 'decrescente')}
            >
              <option value="crescente">Crescente</option>
              <option value="decrescente">Decrescente</option>
            </Select>
          </Campo>
          {aba === 'quantidades' ? (
            <>
              <Campo rotulo="Uma tarefa por" className="w-56">
                <Select value={modo} onChange={(x) => setModo(x.target.value as Modo)}>
                  <option value="sequencia">Sequência contígua</option>
                  <option value="local">Local (todas as faixas juntas)</option>
                  <option value="janela">Janela de N metros</option>
                </Select>
              </Campo>
              {modo === 'janela' ? (
                <Campo rotulo="Janela (m)" className="w-24">
                  <Input
                    mascara="decimal"
                    casas={2}
                    value={janela}
                    onChange={(x) => setJanela(x.target.value)}
                  />
                </Campo>
              ) : null}
            </>
          ) : (
            <div className="relative flex-1 min-w-[200px]">
              <Search
                size={12}
                className="absolute left-2 top-1/2 -translate-y-1/2 text-text-dim"
              />
              <Input
                value={busca}
                onChange={(x) => setBusca(x.target.value)}
                placeholder="Filtrar por código ou descrição"
                aria-label="Filtrar serviços por código ou descrição"
                className="pl-7"
              />
            </div>
          )}
        </div>

        {aba === 'quantidades' ? (
          <>
            {locaisComTemplate.length === 0 ? (
              <div className="rounded border border-dashed border-border px-4 py-6 text-center text-sm text-text-muted">
                Nenhum local tem quantidades por serviço ainda. Informe-as em Planejamento › Locais
                (grade ou importação da planilha), ou use a aba Manual.
              </div>
            ) : (
              <div
                className="max-h-[34vh] overflow-auto rounded border border-border"
                role="region"
                aria-label="Quantidades livres por serviço e local"
              >
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-[1] bg-bg-panel">
                    <tr className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                      <th className="px-2 py-1.5 text-left">
                        <button
                          type="button"
                          className="hover:text-text"
                          onClick={() =>
                            alternarVarias(
                              locaisComTemplate.flatMap((t) =>
                                servicosComTemplate.map((it) => chaveCel(t.id, it.id))
                              )
                            )
                          }
                          title="Marcar/desmarcar tudo com quantidade livre"
                        >
                          Serviço · livre / template
                        </button>
                      </th>
                      {locaisComTemplate.map((t) => (
                        <th key={t.id} className="px-2 py-1.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            className="hover:text-text"
                            onClick={() =>
                              alternarVarias(servicosComTemplate.map((it) => chaveCel(t.id, it.id)))
                            }
                            title="Marcar/desmarcar a coluna"
                          >
                            {t.tipo === 'area' ? `Área ${t.nome}` : t.nome}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {servicosComTemplate.map((it) => (
                      <tr key={it.id} className="border-t border-border">
                        <td className="px-2 py-1">
                          <button
                            type="button"
                            className="flex items-baseline gap-2 text-left hover:text-accent"
                            onClick={() =>
                              alternarVarias(locaisComTemplate.map((t) => chaveCel(t.id, it.id)))
                            }
                            title="Marcar/desmarcar a linha"
                          >
                            <span className="text-xs tabular text-text-dim">{it.codigo}</span>
                            <span className="text-text">{it.descricao}</span>
                            <span className="text-xs text-text-muted">{it.unidade ?? ''}</span>
                          </button>
                        </td>
                        {locaisComTemplate.map((t) => {
                          const k = chaveCel(t.id, it.id)
                          const info = celulasInfo.get(k)
                          if (!info)
                            return (
                              <td key={t.id} className="px-2 py-1 text-right text-text-dim">
                                —
                              </td>
                            )
                          const livre = info.livre > 0.0005
                          return (
                            <td key={t.id} className="px-2 py-1 text-right">
                              <label
                                className={cn(
                                  'inline-flex items-center gap-1.5 tabular-nums',
                                  !livre && 'text-text-dim'
                                )}
                                title={
                                  livre
                                    ? `${fmtNum(info.livre, 'auto')} livres de ${fmtNum(info.total, 'auto')} na planilha`
                                    : 'Toda a quantidade deste local já está em tarefas'
                                }
                              >
                                <span className={livre ? 'text-text' : 'text-text-muted'}>
                                  {fmtNum(info.livre, 'auto')}
                                </span>
                                <span className="text-text-dim">
                                  / {fmtNum(info.total, 'auto')}
                                </span>
                                <input
                                  type="checkbox"
                                  className="accent-[var(--accent)]"
                                  disabled={!livre}
                                  checked={celulas.has(k)}
                                  onChange={() => alternarCel(k)}
                                  aria-label={`${it.codigo} ${it.descricao} em ${t.nome}: ${fmtNum(info.livre, 'auto')} livres de ${fmtNum(info.total, 'auto')}`}
                                />
                              </label>
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="rounded border border-border">
              <div className="px-2 py-1 border-b border-border text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                Prévia: {contar(previa.length, 'tarefa', 'tarefas')}
              </div>
              <div
                className="max-h-[22vh] overflow-auto"
                tabIndex={0}
                role="region"
                aria-label="Prévia das tarefas a criar"
              >
                {previa.length === 0 ? (
                  <div className="px-3 py-3 text-sm text-text-muted">
                    Marque células na matriz: cada marca vira tarefas com locais “do template”.
                  </div>
                ) : (
                  <table className="w-full text-xs">
                    <tbody>
                      {previa.map((p, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="px-2 py-1 text-text">{p.nome}</td>
                          <td className="px-2 py-1 text-text-muted">
                            {p.trecho.tipo === 'area' ? `Área ${p.trecho.nome}` : p.trecho.nome}
                          </td>
                          <td className="px-2 py-1 tabular text-text-muted">
                            {faixaTexto(p.trecho, p.faixas)}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums">
                            {fmtNum(p.quantidade, 'auto')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </>
        ) : (
          <div
            className="max-h-[52vh] overflow-auto rounded border border-border"
            role="region"
            aria-label="Serviços do orçamento"
          >
            <table className="w-full table-fixed text-xs">
              <thead className="sticky top-0 z-[1] bg-bg-panel">
                <tr className="whitespace-nowrap text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                  <th className="w-8 py-1.5" aria-label="Escolher" />
                  <th className="px-2 py-1.5 text-left">Serviço</th>
                  <th className="w-32 px-2 py-1.5 text-right">Orçado</th>
                  <th className="w-32 px-2 py-1.5 text-right">No plano</th>
                  <th className="w-44 px-2 py-1.5 text-left">Local</th>
                  <th className="w-60 px-2 py-1.5 text-left">Estacas</th>
                  <th className="w-28 px-2 py-1.5 text-left">Origem</th>
                  <th className="w-28 px-2 py-1.5 text-right">Quantidade</th>
                </tr>
              </thead>
              <tbody>
                {itensQ.isLoading ? (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-sm text-text-muted">
                      Carregando serviços…
                    </td>
                  </tr>
                ) : null}
                {!itensQ.isLoading && !itensFiltrados.length ? (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-sm text-text-muted">
                      {busca.trim()
                        ? 'Nenhum serviço corresponde ao filtro.'
                        : 'Nenhum serviço com composição no orçamento.'}
                    </td>
                  </tr>
                ) : null}
                {itensFiltrados.map((it) => {
                  const l = sel.get(it.id)
                  const escolhido = !!l
                  // o indireto mês a mês entra uma vez só no plano
                  const jaNoPlano = it.indireto_modo === 'analitico' && it.count > 0 && !escolhido
                  const tr = l?.trecho ? e.trechos.find((t) => t.id === l.trecho) : undefined
                  const tpl = l ? noTemplate(it.id, l) : null
                  const temTemplate =
                    !!tr &&
                    (segsPorTrecho.get(tr.id) ?? []).some((s) => (s.valores[it.id] ?? 0) > 0)
                  return (
                    <tr
                      key={it.id}
                      className={cn('border-t border-border', escolhido && 'bg-accent-glow')}
                    >
                      <td className="py-1 text-center">
                        <input
                          type="checkbox"
                          className="accent-[var(--accent)]"
                          checked={escolhido}
                          disabled={jaNoPlano}
                          title={
                            jaNoPlano
                              ? 'Este indireto mês a mês já tem tarefa no plano: a composição entra uma vez só'
                              : undefined
                          }
                          onChange={() => alternar(it.id, it.restante)}
                          aria-label={`Criar tarefa de ${it.codigo} ${it.descricao}`}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <div className="flex min-w-0 items-baseline gap-2" title={it.descricao}>
                          <span className="shrink-0 text-xs tabular text-text-muted">
                            {it.codigo}
                          </span>
                          <span className="min-w-0 truncate text-text">{it.descricao}</span>
                          {it.indireto_id ? (
                            <span className="shrink-0 rounded bg-bg-elevated px-1 text-xs text-text-muted">
                              {it.indireto_modo === 'analitico' ? 'indireto mês a mês' : 'indireto'}
                            </span>
                          ) : null}
                        </div>
                        {jaNoPlano ? (
                          <div className="text-xs text-text-muted">
                            Já está no plano: o mês a mês entra uma vez só.
                          </div>
                        ) : null}
                      </td>
                      <td className="truncate px-2 py-1 text-right tabular-nums text-text-muted">
                        {fmtNum(it.quantidade_referencia, 'auto')} {it.unidade ?? ''}
                      </td>
                      <td
                        className={cn(
                          'truncate px-2 py-1 text-right tabular-nums',
                          it.alocado > it.quantidade_referencia + 1e-6
                            ? 'text-warn'
                            : 'text-text-muted'
                        )}
                      >
                        {it.count ? `${fmtNum(it.alocado, 'auto')} (${it.count})` : '—'}
                      </td>
                      <td className="px-2 py-1">
                        {escolhido && !it.indireto_id ? (
                          <Select
                            value={l.trecho}
                            onChange={(x) => mudar(it.id, { trecho: x.target.value })}
                            aria-label={`Local de ${it.codigo}`}
                            className="h-7 text-xs"
                          >
                            <option value="">Sem local</option>
                            {e.trechos.filter((t) => t.tipo === 'eixo').length ? (
                              <optgroup label="Eixos">
                                {e.trechos
                                  .filter((t) => t.tipo === 'eixo')
                                  .map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.nome}
                                    </option>
                                  ))}
                              </optgroup>
                            ) : null}
                            {e.trechos.filter((t) => t.tipo === 'area').length ? (
                              <optgroup label="Áreas">
                                {e.trechos
                                  .filter((t) => t.tipo === 'area')
                                  .map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.nome}
                                    </option>
                                  ))}
                              </optgroup>
                            ) : null}
                          </Select>
                        ) : null}
                      </td>
                      <td className="px-2 py-1">
                        {escolhido && !it.indireto_id && tr?.tipo === 'eixo' ? (
                          <EstacasDoLocal
                            tr={tr}
                            segs={segsPorTrecho.get(tr.id) ?? SEM_SEGMENTOS}
                            itemId={it.id}
                            codigo={it.codigo}
                            ini={l.ini}
                            fim={l.fim}
                            aoMudar={(x) => mudar(it.id, x)}
                          />
                        ) : null}
                      </td>
                      <td className="px-2 py-1">
                        {escolhido && !it.indireto_id && tr ? (
                          <Select
                            value={l.origem}
                            onChange={(x) =>
                              mudar(it.id, { origem: x.target.value as 'manual' | 'trecho' })
                            }
                            aria-label={`Origem da quantidade de ${it.codigo}`}
                            className="h-7 text-xs"
                            disabled={!temTemplate}
                            title={
                              temTemplate
                                ? undefined
                                : 'Este local não tem quantidade do serviço na planilha'
                            }
                          >
                            <option value="manual">Manual</option>
                            <option value="trecho">
                              Template{tpl !== null ? ` (${fmtNum(tpl, 'auto')})` : ''}
                            </option>
                          </Select>
                        ) : null}
                      </td>
                      <td className="px-2 py-1">
                        {escolhido && !it.indireto_id ? (
                          l.origem === 'trecho' ? (
                            <span
                              className="block truncate text-right text-xs tabular-nums text-text-muted"
                              title="Quantidade da planilha nesse trecho"
                            >
                              {tpl !== null ? fmtNum(tpl, 'auto') : '—'}
                            </span>
                          ) : (
                            <Input
                              mascara="decimal"
                              casas={6}
                              value={l.qtd}
                              onChange={(x) => mudar(it.id, { qtd: x.target.value })}
                              aria-label={`Quantidade de ${it.codigo}`}
                              title={
                                tpl !== null ? `No template: ${fmtNum(tpl, 'auto')}` : undefined
                              }
                              className="h-7 px-1.5 text-right text-xs tabular"
                            />
                          )
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {aba !== 'quantidades' && nIndSel > 0 ? (
          <div className="rounded border border-border bg-bg-panel p-3">
            <p className="mb-3 text-xs text-text-muted">
              {nIndSel === 1
                ? 'Parâmetros do indireto selecionado'
                : `Parâmetros dos ${nIndSel} indiretos selecionados`}{' '}
              (podem ser mudados depois, na aba Indireto da tarefa).
            </p>
            <IndiretoCampos valor={formInd} onMudar={setFormInd} obraId={obraId} multiplas />
          </div>
        ) : null}
        {aba !== 'quantidades' && nAnaSel > 0 ? (
          <div className="rounded border border-border bg-bg-panel p-3">
            <p className="mb-3 text-xs text-text-muted">
              {nAnaSel === 1
                ? 'Parâmetros do indireto mês a mês selecionado'
                : `Parâmetros dos ${nAnaSel} indiretos mês a mês selecionados`}{' '}
              (podem ser mudados depois, na aba Indireto da tarefa).
            </p>
            <IndiretoCampos valor={formIndAna} onMudar={setFormIndAna} obraId={obraId} />
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <span className="mr-auto text-xs text-text-muted">
          {aba === 'quantidades'
            ? celulas.size
              ? contar(celulas.size, 'célula marcada', 'células marcadas')
              : ''
            : sel.size
              ? contar(sel.size, 'selecionado', 'selecionados')
              : ''}
        </span>
        <Button variant="ghost" onClick={onFechar} disabled={salvando}>
          Cancelar
        </Button>
        {aba === 'quantidades' ? (
          <Button onClick={() => void criarDasQuantidades()} disabled={salvando}>
            {salvando
              ? 'Criando…'
              : previa.length
                ? `Criar ${contar(previa.length, 'tarefa', 'tarefas')}`
                : 'Criar tarefas'}
          </Button>
        ) : (
          <Button onClick={() => void criarManual()} disabled={salvando}>
            {salvando
              ? 'Criando…'
              : sel.size
                ? `Criar ${contar(nCriar, 'tarefa', 'tarefas')}`
                : 'Criar tarefas'}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

const SEM_SEGMENTOS: SegmentoValores[] = []

/**
 * Estaca inicial e final escolhidas em lista com busca: início e fim do local, cada unidade dele e as bordas das
 * faixas da planilha onde o serviço tem quantidade. Uma estaca digitada na busca também vale, se cair no local.
 */
function EstacasDoLocal({
  tr,
  segs,
  itemId,
  codigo,
  ini,
  fim,
  aoMudar
}: {
  tr: TrechoEntrada
  segs: readonly SegmentoValores[]
  itemId: string
  codigo: string
  ini: string
  fim: string
  aoMudar: (x: { ini?: string; fim?: string }) => void
}): ReactNode {
  const opcoes = useMemo(() => opcoesEstaca(tr, segs, itemId), [tr, segs, itemId])
  const a = lerEstaca(ini, tr)
  const b = lerEstaca(fim, tr)
  const antesDoFim = (o: OpcaoEstaca): boolean => b === null || o.m < b - 0.005
  const depoisDoInicio = (o: OpcaoEstaca): boolean => a === null || o.m > a + 0.005
  const comoOpcao = (o: OpcaoEstaca): OpcaoLista => ({ valor: o.rotulo, rotulo: o.rotulo })
  const livre =
    (cabe: (o: OpcaoEstaca) => boolean) =>
    (texto: string): OpcaoLista | null => {
      const o = estacaDigitada(texto, tr)
      return o && cabe(o) ? comoOpcao(o) : null
    }
  const faixa = `${textoEstaca(0, tr)} a ${textoEstaca(tr.comprimento_m ?? 0, tr)}`
  return (
    <div className="flex items-center gap-1">
      <ListaPesquisavel
        rotulo={`Estaca inicial de ${codigo}`}
        title={`Estaca inicial (local de ${faixa})`}
        placeholder="Início"
        valor={ini || null}
        opcoes={opcoes.filter(antesDoFim).map(comoOpcao)}
        livre={livre(antesDoFim)}
        invalido={a === null}
        aoEscolher={(o) => aoMudar({ ini: o.valor })}
        className="h-7 min-w-0 flex-1 text-xs"
      />
      <span className="shrink-0 text-2xs text-text-muted" aria-hidden>
        a
      </span>
      <ListaPesquisavel
        rotulo={`Estaca final de ${codigo}`}
        title={`Estaca final (local de ${faixa})`}
        placeholder="Fim"
        valor={fim || null}
        opcoes={opcoes.filter(depoisDoInicio).map(comoOpcao)}
        livre={livre(depoisDoInicio)}
        invalido={b === null}
        aoEscolher={(o) => aoMudar({ fim: o.valor })}
        className="h-7 min-w-0 flex-1 text-xs"
      />
    </div>
  )
}
