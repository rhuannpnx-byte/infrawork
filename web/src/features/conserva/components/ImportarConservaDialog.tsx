/**
 * Importação da planilha de produção do contrato, com prévia: cada aba vira uma frente, a BR vira
 * o local, a descrição vira o serviço e o nome da equipe ou do trator vira o cadastro. A prévia mostra cada
 * problema da planilha (km em texto, data só na primeira linha do dia, ano errado, nome fora do padrão, fórmula
 * errada) e os totais da planilha ao lado dos recalculados. Grava por `producao_salvar` com origem importação.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, XCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Select } from '@/components/ui/select'
import { useDesfazerImportacao } from '@/features/acompanhamento/hooks/lancamento'
import { useEquipes } from '@/features/planejamento/hooks/equipes'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { formatNumber } from '@/lib/format'
import { hojeLocalISO } from '@/lib/format/local-date'
import { abrirPlanilhaConserva } from '@/lib/xlsx/conserva/abrir'
import { cadastroDaImportacao, type TrechoBanco } from '@/lib/xlsx/conserva/dados'
import {
  chaveNome,
  chaveServico,
  completarServicos,
  lerPlanilhaConserva,
  montarImportacao,
  normalizar,
  registrosDaImportacao,
  sugerirMapeamento,
  type AbaLida,
  type Mapeamento
} from '@/lib/xlsx/conserva/importar'
import { LAYOUTS } from '@/lib/xlsx/conserva/layouts'
import { contar, rotuloFrenteLayout } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { ObraContrato } from '@/types/conserva'
import { useEquipamentosObra, useFrentes, useImportarConserva, useServicosConserva } from '../hooks'

type Passo = 'arquivo' | 'previa' | 'gravando' | 'resultado'
const MAX_LINHAS = 300
const CAB =
  'sticky top-0 bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function ImportarConservaDialog({
  obraId,
  contrato,
  open,
  onOpenChange
}: {
  obraId: string
  contrato: ObraContrato
  open: boolean
  onOpenChange: (o: boolean) => void
}): ReactNode {
  const frentes = useFrentes(obraId)
  const servicos = useServicosConserva(obraId)
  const { data: trechos = [] } = useObraTrechos(obraId)
  const { data: equipes = [] } = useEquipes(obraId)
  const { data: equipamentos = [] } = useEquipamentosObra(obraId)
  const gravar = useImportarConserva()
  const desfazer = useDesfazerImportacao()
  const [passo, setPasso] = useState<Passo>('arquivo')
  const [arquivo, setArquivo] = useState<string | null>(null)
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [abas, setAbas] = useState<AbaLida[] | null>(null)
  const [mapa, setMapa] = useState<Mapeamento | null>(null)
  const [soProblemas, setSoProblemas] = useState(false)
  const [resultado, setResultado] = useState<{ inseridos: number; importacao_id: string } | null>(
    null
  )
  const input = useRef<HTMLInputElement>(null)

  const frentesDoContrato = useMemo(
    // as frentes do contrato e os tipos de equipe (sem contrato: o contrato vem da equipe)
    () => (frentes.data ?? []).filter((f) => f.contrato_id === contrato.id || f.contrato_id == null),
    [frentes.data, contrato.id]
  )
  const cadastro = useMemo(
    () =>
      cadastroDaImportacao({
        frentes: frentesDoContrato,
        servicos: (servicos.data ?? []).map((s) => ({ ...s })),
        trechos: trechos as unknown as TrechoBanco[],
        equipes,
        equipamentos
      }),
    [frentesDoContrato, servicos.data, trechos, equipes, equipamentos]
  )
  const previa = useMemo(
    () =>
      abas && mapa ? montarImportacao(abas, cadastro, mapa, { hojeISO: hojeLocalISO() }) : null,
    [abas, mapa, cadastro]
  )
  const validos = previa ? registrosDaImportacao(previa, obraId) : []
  const comErro = previa?.lancamentos.filter((l) => l.erros.length && !l.pular).length ?? 0
  const pulados = previa?.lancamentos.filter((l) => l.pular).length ?? 0

  const escolher = async (f: File): Promise<void> => {
    setErro(null)
    setLendo(true)
    setArquivo(f.name)
    try {
      const wb = await abrirPlanilhaConserva(await f.arrayBuffer())
      const lidas = lerPlanilhaConserva(wb)
      if (!lidas.some((a) => a.layout)) {
        setErro(
          'Nenhuma aba do arquivo tem as colunas de uma frente (Data, BR, km, sentido…). Confira o arquivo.'
        )
        return
      }
      setAbas(lidas)
      setMapa(sugerirMapeamento(lidas, cadastro))
      setPasso('previa')
    } catch (e) {
      setErro(
        `Não foi possível ler o arquivo. ${(e as Error).message || 'Confira se é uma planilha .xlsx.'}`
      )
    } finally {
      setLendo(false)
    }
  }

  const importar = async (): Promise<void> => {
    setErro(null)
    setPasso('gravando')
    try {
      const r = await gravar.mutateAsync({ registros: validos })
      setResultado(r)
      setPasso('resultado')
      toast.success(`Importação concluída: ${contar(r.inseridos, 'lançamento', 'lançamentos')}.`)
    } catch (e) {
      setErro(`Nada foi gravado. ${(e as Error).message}`)
      setPasso('previa')
    }
  }

  const fechar = (o: boolean): void => {
    if (!o) {
      setPasso('arquivo')
      setAbas(null)
      setMapa(null)
      setResultado(null)
      setErro(null)
    }
    onOpenChange(o)
  }

  // ── listas da associação
  const brs = mapa ? Object.keys(mapa.locais) : []
  const nomes = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const a of abas ?? [])
      for (const l of a.linhas)
        if (l.executor) {
          const k = chaveNome(l.executor)
          const s = m.get(k) ?? new Set<string>()
          s.add(l.executor.trim())
          m.set(k, s)
        }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR', { numeric: true }))
  }, [abas])
  const descricoes = useMemo(() => {
    const out: { chave: string; frente: string; texto: string; n: number }[] = []
    for (const a of abas ?? []) {
      const f = frentesDoContrato.find((x) => x.id === mapa?.abas[a.nome])
      if (!f) continue
      const conta = new Map<string, { texto: string; n: number }>()
      for (const l of a.linhas) {
        const k = chaveServico(f.id, l.servico)
        const c = conta.get(k) ?? { texto: l.servico ?? '(sem descrição)', n: 0 }
        c.n++
        conta.set(k, c)
      }
      for (const [k, c] of conta)
        if (!out.some((x) => x.chave === k)) out.push({ chave: k, frente: f.nome, ...c })
    }
    return out
  }, [abas, mapa?.abas, frentesDoContrato])

  const setAba = (nome: string, frenteId: string | null): void =>
    setMapa((m) =>
      m && abas
        ? completarServicos(abas, cadastro, { ...m, abas: { ...m.abas, [nome]: frenteId } })
        : m
    )

  const linhasVisiveis = (previa?.lancamentos ?? []).filter(
    (l) => !soProblemas || l.erros.length || l.avisos.length || l.pular
  )

  return (
    <Dialog
      open={open}
      onOpenChange={fechar}
      size={passo === 'arquivo' ? 'md' : 'full'}
      disableDismiss={passo === 'gravando'}
      manterAoClicarFora
    >
      <DialogHeader className="shrink-0">
        <DialogTitle>Importar a planilha de produção · contrato {contrato.numero}</DialogTitle>
        <DialogDescription>
          {passo === 'arquivo'
            ? 'Envie a planilha de produção do contrato (.xlsx): cada aba vira uma frente de serviço.'
            : passo === 'previa'
              ? 'Confira as associações e os problemas de cada linha. Nada é gravado antes de importar.'
              : passo === 'gravando'
                ? 'Gravando, sem fechar a janela.'
                : 'Resultado da importação.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody
        className={cn('space-y-4', passo !== 'arquivo' && 'min-h-0 flex-1 overflow-y-auto')}
      >
        <DialogErrorBanner message={erro} />
        {passo === 'arquivo' ? (
          <div className="space-y-3 rounded border border-border bg-bg-panel p-3">
            <p className="text-sm text-text-muted">
              As abas de memória de quantidades ficam de fora. As frentes do contrato{' '}
              {contrato.numero} são associadas pelo nome da aba; você confirma ou troca na prévia.
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => input.current?.click()}
                disabled={lendo || frentes.isLoading}
              >
                {lendo ? <Loader2 size={12} className="animate-spin" /> : <FileUp size={12} />}
                {lendo ? 'Lendo o arquivo…' : 'Escolher arquivo'}
              </Button>
              {arquivo ? <span className="truncate text-sm text-text-muted">{arquivo}</span> : null}
            </div>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xlsm"
              className="hidden"
              aria-label="Planilha de produção do contrato (.xlsx)"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void escolher(f)
                e.target.value = ''
              }}
            />
          </div>
        ) : null}

        {passo === 'previa' && abas && mapa && previa ? (
          <>
            <FaixaIndicadores rotulo="Resumo da prévia">
              <Indicador
                rotulo="Lançamentos para importar"
                valor={<span className="tabular">{validos.length.toLocaleString('pt-BR')}</span>}
                tom="success"
                tamanho="sm"
              />
              <Indicador
                rotulo="Recusados (com erro)"
                valor={<span className="tabular">{comErro.toLocaleString('pt-BR')}</span>}
                tom={comErro ? 'danger' : 'neutro'}
                tamanho="sm"
              />
              <Indicador
                rotulo="Fora da importação"
                valor={<span className="tabular">{pulados.toLocaleString('pt-BR')}</span>}
                tamanho="sm"
              />
              <Indicador
                rotulo="Avisos"
                valor={
                  <span className="tabular">
                    {previa.lancamentos
                      .reduce((n, l) => n + l.avisos.length, 0)
                      .toLocaleString('pt-BR')}
                  </span>
                }
                tom="warn"
                tamanho="sm"
              />
            </FaixaIndicadores>

            {previa.avisosGerais.length ? (
              <ul className="space-y-1 text-sm text-text">
                {previa.avisosGerais.map((a, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden />{' '}
                    {a}
                  </li>
                ))}
              </ul>
            ) : null}

            <section aria-label="Abas e frentes" className="rounded border border-border">
              <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                Abas e frentes
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className={CAB}>
                      <th className="px-3 py-1.5 text-left">Aba</th>
                      <th className="px-2 py-1.5 text-left">Layout lido</th>
                      <th className="px-2 py-1.5 text-right">Linhas</th>
                      <th className="px-2 py-1.5 text-left">Frente</th>
                      <th className="px-2 py-1.5 text-left">Equipe das linhas sem equipe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {abas.map((a) => (
                      <tr key={a.nome} className="border-t border-border">
                        <td className="px-3 py-1.5 font-medium text-text">{a.nome}</td>
                        <td className="px-2 py-1.5 text-text-muted">
                          {a.layout
                            ? `${rotuloFrenteLayout(a.layout)} (${LAYOUTS[a.layout].exemplo})`
                            : a.ignorada}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular text-text-muted">
                          {a.linhas.length}
                        </td>
                        <td className="px-2 py-1.5">
                          {a.layout ? (
                            <Select
                              value={mapa.abas[a.nome] ?? ''}
                              aria-label={`Frente da aba ${a.nome}`}
                              onChange={(e) => setAba(a.nome, e.target.value || null)}
                              className="h-7 w-64"
                            >
                              <option value="">Não importar esta aba</option>
                              {frentesDoContrato.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.nome}
                                  {f.layout !== a.layout ? ' (outro layout)' : ''}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <span className="text-text-dim">Fica de fora</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          {a.layout && mapa.abas[a.nome] ? (
                            <Select
                              value={mapa.executorPadrao?.[a.nome] ?? ''}
                              aria-label={`Equipe das linhas sem equipe na aba ${a.nome}`}
                              onChange={(e) =>
                                setMapa({
                                  ...mapa,
                                  executorPadrao: {
                                    ...mapa.executorPadrao,
                                    [a.nome]: e.target.value || null
                                  }
                                })
                              }
                              className="h-7 w-56"
                            >
                              <option value="">Sem equipe</option>
                              <OpcoesExecutor equipes={equipes} equipamentos={equipamentos} />
                            </Select>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <section aria-label="Rodovias" className="rounded border border-border">
                <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                  Rodovias (coluna BR)
                </h3>
                <table className="w-full text-sm">
                  <tbody>
                    {brs.map((br) => (
                      <tr key={br} className="border-t border-border first:border-t-0">
                        <td className="w-32 px-3 py-1.5 tabular text-text">BR {br}</td>
                        <td className="px-2 py-1.5">
                          <Select
                            value={mapa.locais[br] ?? ''}
                            aria-label={`Local da BR ${br}`}
                            onChange={(e) =>
                              setMapa({
                                ...mapa,
                                locais: { ...mapa.locais, [br]: e.target.value || null }
                              })
                            }
                            className="h-7 w-64"
                          >
                            <option value="">Sem local (linhas recusadas)</option>
                            {cadastro.locais.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.nome}
                              </option>
                            ))}
                          </Select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section aria-label="Equipes e tratores" className="rounded border border-border">
                <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                  Nomes de equipe e trator
                </h3>
                <div
                  className="max-h-72 overflow-y-auto"
                  tabIndex={0}
                  role="region"
                  aria-label="Lista de nomes de equipe e trator"
                >
                  <table className="w-full text-sm">
                    <tbody>
                      {nomes.map(([k, variantes]) => (
                        <tr key={k} className="border-t border-border first:border-t-0">
                          <td className="px-3 py-1.5 text-text">
                            {[...variantes].join(' · ')}
                            {variantes.size > 1 ? (
                              <span className="ml-1 text-xs text-warn">(grafias diferentes)</span>
                            ) : null}
                          </td>
                          <td className="px-2 py-1.5">
                            <Select
                              value={mapa.executores[k] ?? ''}
                              aria-label={`Cadastro de ${[...variantes][0]}`}
                              onChange={(e) =>
                                setMapa({
                                  ...mapa,
                                  executores: { ...mapa.executores, [k]: e.target.value || null }
                                })
                              }
                              className="h-7 w-56"
                            >
                              <option value="">Sem equipe</option>
                              <OpcoesExecutor equipes={equipes} equipamentos={equipamentos} />
                            </Select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            {descricoes.length ? (
              <section aria-label="Serviços" className="rounded border border-border">
                <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                  Descrições e serviços
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-sm">
                    <thead>
                      <tr className={CAB}>
                        <th className="px-3 py-1.5 text-left">Frente</th>
                        <th className="px-2 py-1.5 text-left">Descrição na planilha</th>
                        <th className="px-2 py-1.5 text-right">Linhas</th>
                        <th className="px-2 py-1.5 text-left">Serviço</th>
                      </tr>
                    </thead>
                    <tbody>
                      {descricoes.map((d) => {
                        const fId = d.chave.split('::')[0]!
                        const f = frentesDoContrato.find((x) => x.id === fId)
                        return (
                          <tr key={d.chave} className="border-t border-border">
                            <td className="px-3 py-1.5 text-text-muted">{d.frente}</td>
                            <td className="px-2 py-1.5 text-text">{d.texto}</td>
                            <td className="px-2 py-1.5 text-right tabular text-text-muted">
                              {d.n}
                            </td>
                            <td className="px-2 py-1.5">
                              <Select
                                value={mapa.servicos[d.chave] ?? ''}
                                aria-label={`Serviço de ${d.texto}`}
                                onChange={(e) =>
                                  setMapa({
                                    ...mapa,
                                    servicos: {
                                      ...mapa.servicos,
                                      [d.chave]: e.target.value || null
                                    }
                                  })
                                }
                                className="h-7 w-72"
                              >
                                <option value="">Não importar estas linhas</option>
                                {(f?.servicos ?? []).map((s) => {
                                  const sv = (servicos.data ?? []).find(
                                    (x) => x.id === s.item_orcamentario_id
                                  )
                                  return (
                                    <option
                                      key={s.item_orcamentario_id}
                                      value={s.item_orcamentario_id}
                                    >
                                      {s.rotulo ?? sv?.descricao ?? '?'}
                                    </option>
                                  )
                                })}
                              </Select>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            <section aria-label="Totais por aba" className="rounded border border-border">
              <h3 className="border-b border-border px-3 py-2 text-md font-semibold text-text">
                Totais: planilha × sistema
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className={CAB}>
                      <th className="px-3 py-1.5 text-left">Aba</th>
                      <th className="px-2 py-1.5 text-right">Total da planilha</th>
                      <th className="px-2 py-1.5 text-right">Linhas recusadas</th>
                      <th className="px-2 py-1.5 text-right">Recalculado (o que entra)</th>
                      <th className="px-2 py-1.5 text-right">Diferença sem as recusadas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previa.totais.map((t) => (
                      <tr key={t.aba} className="border-t border-border">
                        <td className="px-3 py-1.5 text-text">{t.aba}</td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {formatNumber(t.totalPlanilha, 2)} {t.unidade}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular text-text-muted">
                          {t.recusados} ({formatNumber(t.totalRecusado, 2)} {t.unidade})
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {formatNumber(t.totalInfraWork, 2)} {t.unidade}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular text-text-muted">
                          {formatNumber(t.totalInfraWork - (t.totalPlanilha - t.totalRecusado), 2)}{' '}
                          {t.unidade}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section aria-label="Lançamentos da prévia" className="rounded border border-border">
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                <h3 className="text-md font-semibold text-text">Lançamentos</h3>
                <label className="ml-auto flex items-center gap-1.5 text-sm text-text-muted">
                  <input
                    type="checkbox"
                    checked={soProblemas}
                    onChange={(e) => setSoProblemas(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Só com erro ou aviso
                </label>
              </div>
              <div
                className="max-h-[48vh] overflow-auto"
                tabIndex={0}
                role="region"
                aria-label="Prévia dos lançamentos"
              >
                <table className="w-full min-w-[1100px] text-sm" data-sem-ajuste>
                  <thead>
                    <tr className={CAB}>
                      <th className="px-3 py-1.5 text-left">Aba · linha</th>
                      <th className="px-2 py-1.5 text-left">Situação</th>
                      <th className="px-2 py-1.5 text-left">Data</th>
                      <th className="px-2 py-1.5 text-left">Serviço</th>
                      <th className="px-2 py-1.5 text-left">Executor</th>
                      <th className="px-2 py-1.5 text-left">Local · km · lado</th>
                      <th className="px-2 py-1.5 text-left">Medida</th>
                      <th className="px-2 py-1.5 text-right">Quantidade</th>
                      <th className="px-2 py-1.5 text-left">Mensagens</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhasVisiveis.slice(0, MAX_LINHAS).map((l, i) => (
                      <tr
                        key={`${l.aba}-${l.linha}-${l.lado}-${i}`}
                        className={cn(
                          'border-t border-border align-top',
                          l.erros.length && !l.pular && 'bg-danger/5'
                        )}
                      >
                        <td className="whitespace-nowrap px-3 py-1 text-text-muted">
                          {l.aba} · {l.linha}
                        </td>
                        <td className="px-2 py-1">
                          {l.pular ? (
                            <Badge>Não importar</Badge>
                          ) : l.erros.length ? (
                            <Badge variant="danger">Recusada</Badge>
                          ) : (
                            <Badge variant="success">Importar</Badge>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 tabular">
                          {l.data ? l.data.split('-').reverse().join('/') : '—'}
                        </td>
                        <td className="px-2 py-1">{l.servico ?? '—'}</td>
                        <td className="px-2 py-1">{l.executor ?? '—'}</td>
                        <td className="whitespace-nowrap px-2 py-1 tabular">
                          {l.local ?? '—'} · {l.kmIni != null ? formatNumber(l.kmIni, 3) : '—'}
                          {l.kmFim != null ? ` a ${formatNumber(l.kmFim, 3)}` : ''} ·{' '}
                          {l.lado ?? '—'}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 tabular">{l.medida}</td>
                        <td className="whitespace-nowrap px-2 py-1 text-right tabular">
                          {l.quantidade != null
                            ? `${formatNumber(l.quantidade, 4)} ${l.unidade ?? ''}`
                            : '—'}
                        </td>
                        <td className="px-2 py-1 text-sm">
                          {l.erros.map((e, j) => (
                            <div key={`e${j}`} className="flex items-start gap-1 text-danger">
                              <XCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                              <span>
                                <span className="sr-only">Erro: </span>
                                {e}
                              </span>
                            </div>
                          ))}
                          {l.avisos.map((a, j) => (
                            <div key={`a${j}`} className="flex items-start gap-1 text-text">
                              <AlertTriangle
                                size={14}
                                className="mt-0.5 shrink-0 text-warn"
                                aria-hidden
                              />
                              <span>
                                <span className="sr-only">Aviso: </span>
                                {a}
                              </span>
                            </div>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {linhasVisiveis.length > MAX_LINHAS ? (
                  <p className="border-t border-border px-3 py-1.5 text-sm text-text-muted">
                    Mostrando as primeiras {MAX_LINHAS} de{' '}
                    {linhasVisiveis.length.toLocaleString('pt-BR')}. Todos os lançamentos válidos
                    são importados.
                  </p>
                ) : null}
              </div>
            </section>
          </>
        ) : null}

        {passo === 'gravando' ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-10 text-sm text-text-muted"
          >
            <Loader2 size={14} className="animate-spin" aria-hidden /> Gravando{' '}
            {contar(validos.length, 'lançamento', 'lançamentos')}…
          </div>
        ) : null}

        {passo === 'resultado' && resultado ? (
          <div className="space-y-3">
            <p role="status" className="flex items-center gap-2 text-md font-semibold text-text">
              <CheckCircle2 size={16} className="text-success" aria-hidden />
              {contar(resultado.inseridos, 'lançamento importado', 'lançamentos importados')}.
            </p>
            <p className="text-sm text-text-muted">
              Os lançamentos ficam marcados com a importação: se algo não bater, desfaça e importe
              de novo.
            </p>
            <Button
              size="sm"
              variant="secondary"
              disabled={desfazer.isPending}
              onClick={() =>
                desfazer.mutate(
                  { importacao_id: resultado.importacao_id },
                  {
                    onSuccess: (n) => {
                      toast.success(
                        `Importação desfeita: ${contar(n, 'lançamento removido', 'lançamentos removidos')}.`
                      )
                      fechar(false)
                    },
                    onError: (e) => setErro(`Não foi possível desfazer. ${e.message}`)
                  }
                )
              }
            >
              {desfazer.isPending ? 'Desfazendo…' : 'Desfazer esta importação'}
            </Button>
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter className="shrink-0">
        {passo === 'previa' ? (
          <>
            <Button variant="secondary" onClick={() => setPasso('arquivo')}>
              Voltar
            </Button>
            <Button
              onClick={() => void importar()}
              disabled={validos.length === 0}
              title={
                validos.length === 0
                  ? 'Nenhum lançamento válido: confira as associações'
                  : undefined
              }
            >
              Importar {contar(validos.length, 'lançamento', 'lançamentos')}
            </Button>
          </>
        ) : passo === 'resultado' ? (
          <Button onClick={() => fechar(false)}>Fechar</Button>
        ) : (
          <Button variant="secondary" onClick={() => fechar(false)} disabled={passo === 'gravando'}>
            {passo === 'gravando' ? 'Gravando…' : 'Cancelar'}
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  )
}

function OpcoesExecutor({
  equipes,
  equipamentos
}: {
  equipes: { id: string; nome: string }[]
  equipamentos: { id: string; apelido: string; ativo: boolean }[]
}): ReactNode {
  return (
    <>
      {equipamentos.some((e) => e.ativo) ? (
        <optgroup label="Equipamentos">
          {equipamentos
            .filter((e) => e.ativo)
            .map((e) => (
              <option key={e.id} value={`equipamento:${e.id}`}>
                {e.apelido}
              </option>
            ))}
        </optgroup>
      ) : null}
      {equipes.length ? (
        <optgroup label="Equipes">
          {[...equipes]
            .sort((a, b) =>
              normalizar(a.nome).localeCompare(normalizar(b.nome), 'pt-BR', { numeric: true })
            )
            .map((q) => (
              <option key={q.id} value={`equipe:${q.id}`}>
                {q.nome}
              </option>
            ))}
        </optgroup>
      ) : null}
    </>
  )
}
