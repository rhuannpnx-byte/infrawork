/**
 * A prévia da importação em árvore: demanda (TRO) › aba (grupo) › item. Cada item vai para uma equipe e um serviço; a
 * escolha feita na demanda ou na aba vale para todos os itens dela. O item pode entrar sem equipe: fica aguardando a
 * atribuição e só aparece no app depois dela. Com equipe, ele precisa do serviço. A demanda que já existe na obra fica
 * de fora.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { contar, rotuloLados } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { tipoDaImagem, type PlanilhaDemandas } from '@/lib/xlsx/demandas/ler'
import {
  servicosDoItem,
  trocarEquipe,
  type AtribuicaoItem,
  type CadastroDemandas,
  type DemandaPrevia,
  type ItemPrevia,
  type MapaDemandas,
  type PreviaDemandas
} from '@/lib/xlsx/demandas/montar'
import { prazoBR } from '../prazo'

const CAB =
  'sticky top-0 z-10 bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const VARIOS = '__varios'
/** acima disso, as demandas abrem fechadas */
const ABERTAS_ATE = 120

const MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp'
}

/** Miniatura de uma foto da planilha (lida do arquivo, sem subir nada). */
function Miniatura({
  planilha,
  caminho,
  rotulo
}: {
  planilha: PlanilhaDemandas
  caminho: string
  rotulo: string
}): ReactNode {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let u: string | null = null
    let vivo = true
    void planilha
      .lerFoto(caminho)
      .then((b) => {
        if (!vivo) return
        u = URL.createObjectURL(
          new Blob([new Uint8Array(b)], { type: MIME[tipoDaImagem(b) ?? 'png'] ?? 'image/png' })
        )
        setUrl(u)
      })
      .catch(() => undefined)
    return () => {
      vivo = false
      if (u) URL.revokeObjectURL(u)
    }
  }, [planilha, caminho])
  return url ? (
    <img
      src={url}
      alt={rotulo}
      loading="lazy"
      className="h-10 w-14 shrink-0 rounded-sm border border-border object-cover"
    />
  ) : (
    <span className="inline-block h-10 w-14 shrink-0 rounded-sm border border-border bg-bg-elevated" />
  )
}

const dataBR = (v: string | null): string =>
  v ? prazoBR(/T/.test(v) ? v : `${v}T23:59:59-03:00`) : '—'

/** O texto do item que ajuda a sugerir o serviço quando a equipe muda. */
const textoDoItem = (i: ItemPrevia): string =>
  [i.elemento, i.acao, i.detalhe].filter(Boolean).join(' ')

/** O valor comum de uma lista (ou "vários"). */
function comum(valores: (string | null)[]): string | null | typeof VARIOS {
  const s = new Set(valores)
  return s.size === 1 ? valores[0]! : VARIOS
}

export function ArvoreImportacao({
  planilha,
  previa,
  mapa,
  onMapa,
  cadastro,
  organograma,
  tentou
}: {
  planilha: PlanilhaDemandas
  previa: PreviaDemandas
  mapa: MapaDemandas
  onMapa: (m: MapaDemandas) => void
  cadastro: CadastroDemandas
  organograma: boolean
  /** já tentou importar: marca o que falta */
  tentou: boolean
}): ReactNode {
  const totalItens = previa.demandas.reduce((s, d) => s + d.itens.length, 0)
  const [fechados, setFechados] = useState<Set<string>>(
    () => new Set(totalItens > ABERTAS_ATE ? previa.demandas.map((d) => d.chave) : ([] as string[]))
  )
  const [soPendentes, setSoPendentes] = useState(false)
  const servicos = cadastro.servicos ?? []
  const opcoesDe = (equipeId: string | null): { id: string; rotulo: string }[] =>
    equipeId || !organograma
      ? servicosDoItem(equipeId, cadastro.equipes, cadastro.frentes, servicos)
      : []
  // com equipe, o serviço é obrigatório; sem equipe, o item só aguarda a atribuição (não impede importar)
  const falta = (i: ItemPrevia): string | null =>
    organograma && i.equipe_id && !i.servico_id ? 'Falta o serviço' : null
  const aguarda = (i: ItemPrevia): boolean => organograma && !i.equipe_id
  const pendente = (i: ItemPrevia): boolean => !!falta(i) || aguarda(i) || i.avisos.length > 0

  const alternar = (k: string): void =>
    setFechados((s) => {
      const n = new Set(s)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  /** aplica uma mudança de atribuição a um conjunto de itens */
  const aplicar = (
    itens: ItemPrevia[],
    f: (a: AtribuicaoItem, i: ItemPrevia) => AtribuicaoItem
  ): void => {
    const novos = { ...mapa.itens }
    for (const i of itens) {
      const a: AtribuicaoItem = novos[i.chave] ?? {
        equipe_id: null,
        frente_id: null,
        servico_id: null
      }
      novos[i.chave] = f(a, i)
    }
    onMapa({ ...mapa, itens: novos })
  }
  const porEquipe = (itens: ItemPrevia[], equipeId: string | null): void =>
    aplicar(itens, (a, i) => trocarEquipe(a, equipeId, cadastro, textoDoItem(i)))
  const porServico = (itens: ItemPrevia[], servicoId: string | null): void =>
    aplicar(itens, (a) => ({ ...a, servico_id: servicoId }))
  const porTipo = (itens: ItemPrevia[], frenteId: string | null): void =>
    aplicar(itens, (a) => ({ ...a, frente_id: frenteId }))

  const localDe = (i: ItemPrevia): string => {
    const local = cadastro.locais.find((l) => l.id === i.trecho_id)
    return [
      i.trecho_nome ?? i.rodovia ?? '—',
      i.km_texto ? `km ${i.km_texto}` : null,
      i.lados.length
        ? rotuloLados(i.lados, local?.lado_rotulos)
        : i.lado_texto
          ? `(${i.lado_texto})`
          : null
    ]
      .filter(Boolean)
      .join(' · ')
  }

  /** os selects de equipe, tipo (sem organograma) e serviço de um conjunto de itens */
  const selecoes = (itens: ItemPrevia[], nome: string, item?: ItemPrevia): ReactNode => {
    const eq = comum(itens.map((i) => i.equipe_id))
    const sv = comum(itens.map((i) => i.servico_id))
    const tp = comum(itens.map((i) => i.frente_id))
    // as opções de serviço: as que servem a todos os itens (pela equipe de cada um)
    const listas = itens.map((i) => opcoesDe(i.equipe_id))
    const opcoes = listas.length
      ? listas[0]!.filter((o) => listas.every((l) => l.some((x) => x.id === o.id)))
      : []
    const semEquipe = organograma && itens.some((i) => !i.equipe_id)
    const motivoServico = semEquipe
      ? 'Escolha a equipe antes do serviço'
      : opcoes.length === 0
        ? itens.length > 1
          ? 'As equipes destes itens lançam serviços diferentes: escolha item a item'
          : 'O tipo desta equipe não tem serviço no pacote'
        : undefined
    const invalidoSv = !!item && tentou && organograma && !!item.equipe_id && !item.servico_id
    return (
      <>
        <td className="px-2 py-1">
          <Select
            value={eq ?? ''}
            aria-label={`Equipe ${nome}`}
            onChange={(e) => porEquipe(itens, e.target.value || null)}
            className="h-7"
          >
            {eq === VARIOS && (
              <option value={VARIOS} disabled>
                Várias equipes
              </option>
            )}
            <option value="">{organograma ? 'Sem equipe (atribuir depois)' : 'Sem equipe'}</option>
            {cadastro.equipes.map((q) => (
              <option key={q.id} value={q.id}>
                {q.nome}
              </option>
            ))}
          </Select>
          {item?.equipePelaBase && (
            <span className="mt-0.5 block text-2xs text-text-muted">pela base na rodovia</span>
          )}
        </td>
        {!organograma && (
          <td className="px-2 py-1">
            <Select
              value={tp ?? ''}
              aria-label={`Tipo de equipe ${nome}`}
              onChange={(e) => porTipo(itens, e.target.value || null)}
              className="h-7"
            >
              {tp === VARIOS && (
                <option value={VARIOS} disabled>
                  Vários tipos
                </option>
              )}
              <option value="">Sem tipo</option>
              {cadastro.frentes.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </Select>
          </td>
        )}
        <td className="px-2 py-1">
          <Select
            value={sv === VARIOS ? VARIOS : (sv ?? '')}
            aria-label={`Serviço ${nome}`}
            aria-invalid={invalidoSv || undefined}
            disabled={!!motivoServico}
            title={motivoServico}
            onChange={(e) => porServico(itens, e.target.value || null)}
            className="h-7"
          >
            {sv === VARIOS && (
              <option value={VARIOS} disabled>
                Vários serviços
              </option>
            )}
            <option value="">{organograma ? 'Escolha o serviço' : 'Sem serviço'}</option>
            {opcoes.map((o) => (
              <option key={o.id} value={o.id}>
                {o.rotulo}
              </option>
            ))}
          </Select>
        </td>
      </>
    )
  }

  const abaOrdem = useMemo(() => new Map(planilha.abas.map((a, i) => [a.nome, i])), [planilha.abas])
  const gruposDe = (d: DemandaPrevia): { aba: string; itens: ItemPrevia[] }[] => {
    const m = new Map<string, ItemPrevia[]>()
    for (const i of d.itens) m.set(i.aba, [...(m.get(i.aba) ?? []), i])
    return [...m.entries()]
      .sort((a, b) => (abaOrdem.get(a[0]) ?? 0) - (abaOrdem.get(b[0]) ?? 0))
      .map(([aba, itens]) => ({ aba, itens: itens.sort((a, b) => a.linha - b.linha) }))
  }
  const colunas = organograma ? 6 : 7
  const seta = (chave: string, rotulo: string): ReactNode => {
    const aberto = !fechados.has(chave)
    return (
      <button
        type="button"
        onClick={() => alternar(chave)}
        aria-expanded={aberto}
        aria-label={`${aberto ? 'Recolher' : 'Abrir'} ${rotulo}`}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted hover:bg-bg-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {aberto ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
      </button>
    )
  }
  const itensNovos = previa.demandas.filter((d) => !d.existente).flatMap((d) => d.itens)
  const pendentes = itensNovos.filter((i) => falta(i)).length
  const aguardando = itensNovos.filter(aguarda).length

  return (
    <section aria-label="Itens da prévia" className="rounded border border-border">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <h3 className="text-md font-semibold text-text">Demandas e itens</h3>
        {pendentes > 0 && (
          <span className="text-sm text-warn">
            {contar(pendentes, 'item com equipe e sem serviço', 'itens com equipe e sem serviço')}
          </span>
        )}
        {aguardando > 0 && (
          <span className="text-sm text-text-muted">
            {contar(aguardando, 'item sem equipe', 'itens sem equipe')}: só aparecem no app depois
            de atribuídos
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-sm text-text-muted">
            <input
              type="checkbox"
              checked={soPendentes}
              onChange={(e) => setSoPendentes(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Só sem equipe, com pendência ou aviso
          </label>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setFechados(fechados.size ? new Set() : new Set(previa.demandas.map((d) => d.chave)))
            }
          >
            {fechados.size ? 'Abrir tudo' : 'Recolher tudo'}
          </Button>
        </div>
      </div>
      <div
        className="max-h-[60vh] overflow-auto"
        tabIndex={0}
        role="region"
        aria-label="Árvore das demandas, abas e itens"
      >
        <table className="w-full min-w-[1080px] text-sm" data-sem-ajuste>
          <colgroup>
            <col />
            <col className="w-[200px]" />
            <col className="w-[120px]" />
            <col className="w-[200px]" />
            {!organograma && <col className="w-[180px]" />}
            <col className="w-[240px]" />
            <col className="w-[96px]" />
          </colgroup>
          <thead>
            <tr className={CAB}>
              <th className="px-3 py-1.5 text-left">Demanda › aba › item</th>
              <th className="px-2 py-1.5 text-left">Local · km · lados</th>
              <th className="px-2 py-1.5 text-left">Data limite</th>
              <th className="px-2 py-1.5 text-left">Equipe</th>
              {!organograma && <th className="px-2 py-1.5 text-left">Tipo de equipe</th>}
              <th className="px-2 py-1.5 text-left">Serviço</th>
              <th className="px-2 py-1.5 text-left">Situação</th>
            </tr>
          </thead>
          <tbody>
            {previa.demandas.map((d) => {
              const nomeD = `${d.tipoNome ?? ''} ${d.numero}`.trim()
              const fotos = d.itens.reduce(
                (s, i) => s + i.evidencias.length + i.correcoes.length,
                0
              )
              if (d.existente)
                return (
                  <tr
                    key={d.chave}
                    className="border-t border-border bg-bg-elevated text-text-muted"
                  >
                    <td className="px-3 py-1.5">
                      <span className="ml-7 font-semibold tabular">{nomeD}</span>{' '}
                      <span className="text-xs">({contar(d.itens.length, 'item', 'itens')})</span>
                    </td>
                    <td colSpan={colunas - 1} className="px-2 py-1.5">
                      <Badge variant="warn">Já existe na obra: fica de fora</Badge>
                    </td>
                  </tr>
                )
              const grupos = gruposDe(d)
                .map((g) => ({
                  ...g,
                  visiveis: g.itens.filter((i) => !soPendentes || pendente(i))
                }))
                .filter((g) => g.visiveis.length)
              if (soPendentes && grupos.length === 0) return null
              const abertoD = !fechados.has(d.chave)
              return [
                <tr key={d.chave} className="border-t border-border bg-bg-elevated">
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-1">
                      {seta(d.chave, nomeD)}
                      <span className="font-semibold text-text tabular">{nomeD}</span>
                      <span className="text-xs text-text-muted">
                        {contar(d.itens.length, 'item', 'itens')} · {contar(fotos, 'foto', 'fotos')}
                      </span>
                    </div>
                  </td>
                  <td className="px-2 py-1.5 text-text-muted">
                    {contar(grupos.length, 'aba', 'abas')}
                  </td>
                  <td className="px-2 py-1.5 tabular">{dataBR(d.prazo)}</td>
                  {selecoes(d.itens, `de todos os itens de ${nomeD}`)}
                  <td className="px-2 py-1.5">
                    <Badge variant="success">Nova</Badge>
                  </td>
                </tr>,
                ...(abertoD
                  ? grupos.flatMap((g) => {
                      const kG = `${d.chave}|${g.aba}`
                      const abertoG = !fechados.has(kG)
                      return [
                        <tr key={kG} className="border-t border-border">
                          <td className="py-1 pl-9 pr-3">
                            <div className="flex items-center gap-1">
                              {seta(kG, `a aba ${g.aba} de ${nomeD}`)}
                              <span className="font-medium text-text">{g.aba}</span>
                              <span className="text-xs text-text-muted">
                                {contar(g.itens.length, 'item', 'itens')}
                              </span>
                            </div>
                          </td>
                          <td className="px-2 py-1" />
                          <td className="px-2 py-1" />
                          {selecoes(g.itens, `dos itens da aba ${g.aba} de ${nomeD}`)}
                          <td className="px-2 py-1" />
                        </tr>,
                        ...(abertoG
                          ? g.visiveis.map((i) => {
                              const f = falta(i)
                              return (
                                <tr key={i.chave} className="border-t border-border align-top">
                                  <td className="py-1.5 pl-[4.5rem] pr-3">
                                    <div className="flex items-start gap-2">
                                      {i.evidencias[0] ? (
                                        <Miniatura
                                          planilha={planilha}
                                          caminho={i.evidencias[0].caminho}
                                          rotulo={`Evidência da linha ${i.linha} da aba ${i.aba}`}
                                        />
                                      ) : null}
                                      <div className="min-w-0">
                                        <span className="text-xs text-text-muted tabular">
                                          Linha {i.linha}
                                        </span>{' '}
                                        <span className="text-text">
                                          {[i.elemento, i.acao].filter(Boolean).join(' · ') || '—'}
                                        </span>
                                        {i.detalhe ? (
                                          <span className="block text-xs text-text-muted">
                                            {i.detalhe}
                                          </span>
                                        ) : null}
                                        {i.avisos.map((a, j) => (
                                          <span
                                            key={j}
                                            className="mt-0.5 flex items-start gap-1 text-xs text-text"
                                          >
                                            <AlertTriangle
                                              size={12}
                                              className="mt-0.5 shrink-0 text-warn"
                                              aria-hidden
                                            />
                                            <span>
                                              <span className="sr-only">Aviso: </span>
                                              {a}
                                            </span>
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-2 py-1.5">{localDe(i)}</td>
                                  <td className="whitespace-nowrap px-2 py-1.5 tabular">
                                    {dataBR(i.prazo_em)}
                                  </td>
                                  {selecoes([i], `do item da linha ${i.linha} da aba ${i.aba}`, i)}
                                  <td className="px-2 py-1.5">
                                    {i.correcoes.length ? (
                                      <Badge variant="success">Já atendido</Badge>
                                    ) : f ? (
                                      <span
                                        className={cn(
                                          'text-xs',
                                          tentou ? 'text-danger' : 'text-warn'
                                        )}
                                      >
                                        {f}
                                      </span>
                                    ) : aguarda(i) ? (
                                      <span className="text-xs text-text-muted">
                                        Aguarda equipe
                                      </span>
                                    ) : (
                                      <Badge>Aberto</Badge>
                                    )}
                                  </td>
                                </tr>
                              )
                            })
                          : [])
                      ]
                    })
                  : [])
              ]
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
