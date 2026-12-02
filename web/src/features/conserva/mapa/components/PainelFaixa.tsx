/**
 * Painel lateral de uma faixa do mapa: o que o mapa diz de cada lado (executado, % coberto, memória, última
 * execução, lançamentos e quantidades por unidade), os serviços e os lançamentos que tocam a faixa no período, com o
 * atalho para os Lançamentos da conserva já filtrados na frente, no mês e no km.
 */
import { useMemo, type ReactNode } from 'react'
import { ExternalLink, ZoomIn } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EstadoConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Sheet, SheetBody, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { formatNumber } from '@/lib/format'
import { dataBR } from '@/lib/format/local-date'
import { kmDaPosicao, type NumeracaoLocal } from '@/lib/xlsx/conserva/layouts'
import { contar } from '@/lib/rotulos'
import type { Lado } from '@/types/conserva'
import type { ConservaMapa, ConservaMapaFaixa } from '@/types/conserva-medicao'
import { textoFaixa, textoQuantidades } from '../escala'
import { useLancamentosDaFaixa, type LancamentoDaFaixa } from '../hooks'

const fmt = (v: number | null | undefined, casas = 0): string =>
  v == null ? '—' : formatNumber(Number(v), casas)

/** "/acompanhamento/conserva?frente=…&mes=…&trecho=…&km_de=…&km_ate=…&lado=…" */
function rotaLancamentosDaFaixa(p: {
  frenteId: string
  data: string
  trechoId: string
  kmDe: number
  kmAte: number
  lado: Lado | null
}): string {
  const q = new URLSearchParams({
    frente: p.frenteId,
    mes: p.data.slice(0, 7),
    trecho: p.trechoId,
    km_de: String(Math.round(p.kmDe * 1000) / 1000),
    km_ate: String(Math.round(p.kmAte * 1000) / 1000)
  })
  if (p.lado) q.set('lado', p.lado)
  return `/acompanhamento/conserva?${q.toString()}`
}

export function PainelFaixa({
  obraId,
  mapa,
  faixa,
  lado,
  local,
  periodo,
  noFiltro,
  podeAproximar,
  aoAproximar,
  onClose
}: {
  obraId: string
  mapa: ConservaMapa
  faixa: ConservaMapaFaixa
  /** o lado escolhido (os lançamentos dele vêm primeiro) */
  lado: Lado | null
  local: NumeracaoLocal & { id: string; nome: string }
  periodo: { de: string | null; ate: string }
  /** o lançamento entra no filtro do mapa (frentes e serviços)? */
  noFiltro: (l: LancamentoDaFaixa) => boolean
  podeAproximar: boolean
  aoAproximar: () => void
  onClose: () => void
}): ReactNode {
  const trecho = useMemo(
    () => ({ inicio_m: Number(faixa.posicao_inicio_m), fim_m: Number(faixa.posicao_fim_m) }),
    [faixa.posicao_inicio_m, faixa.posicao_fim_m]
  )
  const lancs = useLancamentosDaFaixa(obraId, local.id, trecho, periodo)
  const doFiltro = useMemo(
    () =>
      (lancs.data ?? [])
        .filter(noFiltro)
        .sort(
          (a, b) =>
            Number((b.lado ?? null) === lado) - Number((a.lado ?? null) === lado) ||
            b.data.localeCompare(a.data)
        ),
    [lancs.data, noFiltro, lado]
  )
  const porServico = useMemo(() => {
    const m = new Map<string, { nome: string; n: number; q: Map<string, number> }>()
    for (const l of doFiltro) {
      const k = l.item_orcamentario_id ?? l.servico_nome
      const g = m.get(k) ?? {
        nome: l.servico_grupo_descricao ?? l.servico_nome,
        n: 0,
        q: new Map<string, number>()
      }
      g.n++
      const u = (l.unidade_plano ?? l.unidade ?? '').trim()
      g.q.set(u, (g.q.get(u) ?? 0) + Number(l.qtd_convertida ?? 0))
      m.set(k, g)
    }
    return [...m.values()].sort((a, b) => b.n - a.n)
  }, [doFiltro])
  const cicloDe = mapa.filtro.ciclo_de
  const km = (m: number | null): string =>
    m == null ? '—' : formatNumber(kmDaPosicao(Number(m), local), 3)

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} className="w-[560px]">
      <SheetHeader>
        <SheetTitle>{textoFaixa(faixa)}</SheetTitle>
        <p className="mt-1 text-sm text-text-muted">
          {local.nome} · {formatNumber(Number(faixa.extensao_m), 0)} m
        </p>
      </SheetHeader>
      <SheetBody className="space-y-4">
        <section className="space-y-2 border-b border-border pb-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
              Por lado
            </h3>
            {podeAproximar ? (
              <Button size="sm" variant="secondary" onClick={aoAproximar}>
                <ZoomIn size={12} /> Ver em faixas de 200 m
              </Button>
            ) : null}
          </div>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="A faixa por lado">
            <table className="w-full min-w-[500px] text-sm" data-sem-ajuste>
              <thead>
                <tr className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                  <th className="px-2 py-1.5 text-left font-semibold">Lado</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Executado</th>
                  <th className="px-2 py-1.5 text-right font-semibold">% coberto</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Memória (m²)</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Última</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Lanç.</th>
                </tr>
              </thead>
              <tbody>
                {faixa.lados.map((c) => (
                  <tr
                    key={c.lado ?? 'sem'}
                    className={c.lado === lado ? 'bg-accent-glow' : 'border-t border-border'}
                  >
                    <td className="whitespace-nowrap px-2 py-1.5 font-medium text-text">
                      {c.rotulo ?? 'Sem lado'}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular">
                      {fmt(c.extensao_executada_m)} m
                    </td>
                    <td className="px-2 py-1.5 text-right tabular">
                      {fmt(c.percentual_coberto, 1)}%
                    </td>
                    <td className="px-2 py-1.5 text-right tabular text-text-muted">
                      {c.area_memoria_m2 == null
                        ? '—'
                        : `${fmt(c.area_coberta_m2)} de ${fmt(c.area_memoria_m2)}`}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular text-text-muted">
                      {c.ultima_execucao
                        ? `${dataBR(c.ultima_execucao)} (${contar(Number(c.dias_desde_ultima ?? 0), 'dia', 'dias')})`
                        : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular">{c.lancamentos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {faixa.lados.some((c) => c.quantidades.length) ? (
            <ul className="space-y-0.5 text-sm text-text-muted">
              {faixa.lados
                .filter((c) => c.quantidades.length)
                .map((c) => (
                  <li key={c.lado ?? 'sem'}>
                    <span className="font-medium text-text">{c.rotulo ?? 'Sem lado'}:</span>{' '}
                    {textoQuantidades(c)}
                  </li>
                ))}
            </ul>
          ) : null}
          <p className="text-xs text-text-muted">
            {cicloDe
              ? `Executado, % coberto e quantidades: a última passada (desde ${dataBR(cicloDe)}). A última execução olha o período todo.`
              : 'Executado, % coberto e quantidades no período escolhido. A quantidade de cada lançamento é repartida entre as faixas pela extensão.'}
          </p>
        </section>

        <section className="space-y-2 border-b border-border pb-4">
          <h3 className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
            Serviços na faixa
          </h3>
          <EstadoConsulta
            consulta={lancs}
            oQue="os lançamentos da faixa"
            vazio={porServico.length === 0}
            textoVazio="Nenhum lançamento das frentes e serviços do filtro tocou esta faixa no período."
          >
            <ul className="space-y-1 text-sm">
              {porServico.map((s) => (
                <li key={s.nome} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-text" title={s.nome}>
                    {s.nome}
                  </span>
                  <span className="tabular text-text-muted">
                    {contar(s.n, 'lançamento', 'lançamentos')} ·{' '}
                    {[...s.q.entries()]
                      .map(([u, q]) => `${formatNumber(q, 2)} ${u}`.trim())
                      .join('; ')}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-text-muted">
              Aqui vale a quantidade inteira de cada lançamento (o que passa da faixa também).
            </p>
          </EstadoConsulta>
        </section>

        <section className="space-y-2">
          <h3 className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
            Lançamentos ({doFiltro.length})
          </h3>
          {doFiltro.length ? (
            <ul className="divide-y divide-border rounded border border-border text-sm">
              {doFiltro.map((l) => {
                const kmA = Math.min(
                  l.posicao_inicio_m ?? 0,
                  l.posicao_fim_m ?? l.posicao_inicio_m ?? 0
                )
                const kmB = Math.max(
                  l.posicao_inicio_m ?? 0,
                  l.posicao_fim_m ?? l.posicao_inicio_m ?? 0
                )
                const noCiclo = !!cicloDe && l.data >= cicloDe
                const motivo = !l.frente_id
                  ? 'Lançamento sem frente (veio de outro sistema): não aparece nos Lançamentos da conserva'
                  : null
                return (
                  <li key={l.id} className="flex items-start gap-2 px-2 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="tabular text-text">{dataBR(l.data)}</span>
                        <span className="text-text-muted">{l.lado_rotulo ?? 'Sem lado'}</span>
                        <span className="tabular text-text-muted">
                          km {km(kmA)}
                          {kmB > kmA ? ` a ${km(kmB)}` : ''}
                        </span>
                        {noCiclo ? <Badge variant="success">No ciclo</Badge> : null}
                      </span>
                      <span className="block truncate text-xs text-text-muted">
                        {l.servico_grupo_descricao ?? l.servico_nome} ·{' '}
                        {formatNumber(Number(l.qtd_convertida), 2)} {l.unidade_plano ?? l.unidade} ·{' '}
                        {l.frente_nome ?? 'sem frente'}
                        {l.equipamento_apelido ||
                        (l.equipe_display_nome && l.equipe_display_nome !== '—')
                          ? ` · ${l.equipamento_apelido ?? l.equipe_display_nome}`
                          : ''}
                      </span>
                    </span>
                    <IconButton
                      size="sm"
                      aria-label={`Abrir o lançamento de ${dataBR(l.data)} em Lançamentos da conserva`}
                      disabled={!!motivo}
                      title={motivo ?? undefined}
                      onClick={() =>
                        navigateActiveTab(
                          rotaLancamentosDaFaixa({
                            frenteId: l.frente_id!,
                            data: l.data,
                            trechoId: local.id,
                            kmDe: kmDaPosicao(Number(faixa.posicao_inicio_m), local),
                            kmAte: kmDaPosicao(Number(faixa.posicao_fim_m), local),
                            lado: l.lado
                          })
                        )
                      }
                    >
                      <ExternalLink size={14} />
                    </IconButton>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="text-sm text-text-muted">
              {lancs.isLoading ? 'Carregando…' : 'Nenhum lançamento nesta faixa.'}
            </p>
          )}
        </section>
      </SheetBody>
    </Sheet>
  )
}
