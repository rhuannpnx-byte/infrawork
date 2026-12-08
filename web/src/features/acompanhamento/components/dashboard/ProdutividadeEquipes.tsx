import { type ReactNode, useMemo } from 'react'
import type { ProducaoEnriquecida } from '@/types/acompanhamento'
import type { SeriesObra } from '@/features/acompanhamento/lib/analise-servico'
import { tomRazao } from '@/features/acompanhamento/lib/analise-servico'
import { CabecalhoPar, LinhaPar } from '@/components/ui/linha-par'
import { Ajuda } from '@/components/ui/ajuda'
import { Vazio } from '@/components/ui/estado'
import { contar } from '@/lib/rotulos'
import { num, TOM_PAR } from '@/features/acompanhamento/components/servico/formato'

interface LinhaEquipe {
  chave: string
  nome: string
  dias: number
  total: number
  /** total ÷ dias trabalhados */
  media: number
}

interface GrupoServico {
  id: string
  titulo: string
  unidade: string | null
  meta: number | null
  equipes: LinhaEquipe[]
  /** a pior distância da meta do grupo, para ordenar */
  pior: number
}

const casas = (v: number): number => (Math.abs(v) < 100 ? 1 : 0)

/**
 * A produtividade de cada equipe no período, por serviço: a média por dia trabalhado contra a meta (a produção da
 * composição de uma equipe). Uma equipe por linha, agrupadas por serviço, porque cada serviço tem a sua unidade.
 */
export function ProdutividadeEquipes({
  linhas,
  series
}: {
  /** a produção do período (todas as equipes; só um serviço quando há filtro) */
  linhas: ProducaoEnriquecida[]
  series: SeriesObra | undefined
}): ReactNode {
  const grupos = useMemo<GrupoServico[]>(() => {
    // serviço → equipe → dia → quantidade
    const mapa = new Map<string, Map<string, { nome: string; dias: Map<string, number> }>>()
    const nomes = new Map<string, { titulo: string; unidade: string | null }>()
    for (const l of linhas) {
      const q = Number(l.qtd_convertida ?? 0)
      if (!(q > 0) || !l.item_orcamentario_id) continue
      const s = l.item_orcamentario_id
      if (!nomes.has(s)) {
        const serie = series?.servicos[s]
        nomes.set(s, {
          titulo:
            [serie?.codigo, serie?.descricao ?? l.servico_display_nome ?? l.servico_nome]
              .filter(Boolean)
              .join(' · ') || 'Serviço',
          unidade: serie?.unidade ?? l.unidade_plano ?? null
        })
      }
      const porEquipe = mapa.get(s) ?? new Map()
      mapa.set(s, porEquipe)
      const e = l.equipe_id ?? ''
      const eq = porEquipe.get(e) ?? {
        nome: l.equipe_id ? l.equipe_display_nome : 'Sem equipe',
        dias: new Map<string, number>()
      }
      porEquipe.set(e, eq)
      eq.dias.set(l.data, (eq.dias.get(l.data) ?? 0) + q)
    }
    const lista: GrupoServico[] = []
    for (const [id, porEquipe] of mapa) {
      const meta = series?.servicos[id]?.meta ?? null
      const equipes: LinhaEquipe[] = [...porEquipe.entries()].map(([chave, eq]) => {
        let total = 0
        for (const q of eq.dias.values()) total += q
        return { chave, nome: eq.nome, dias: eq.dias.size, total, media: total / eq.dias.size }
      })
      const distancia = (m: number): number => (meta ? Math.abs(m / meta - 1) : -1)
      equipes.sort((a, b) => distancia(b.media) - distancia(a.media) || b.total - a.total)
      lista.push({
        id,
        ...nomes.get(id)!,
        meta: meta && meta > 0 ? meta : null,
        equipes,
        pior: Math.max(...equipes.map((e) => distancia(e.media)))
      })
    }
    return lista.sort((a, b) => b.pior - a.pior || a.titulo.localeCompare(b.titulo, 'pt-BR'))
  }, [linhas, series])

  if (grupos.length === 0) return <Vazio>Sem produção lançada no período.</Vazio>

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Produtividade das equipes no período"
      className="max-h-[480px] space-y-5 overflow-auto"
    >
      {grupos.map((g) => {
        const escala = Math.max(g.meta ?? 0, ...g.equipes.map((e) => e.media)) * 1.25 || 1
        const un = g.unidade ? `${g.unidade} por dia` : 'por dia'
        return (
          <div key={g.id}>
            <div className="flex items-baseline justify-between gap-3 border-b border-border pb-1">
              <h3 className="min-w-0 truncate text-md font-semibold text-text" title={g.titulo}>
                {g.titulo}
              </h3>
              <CabecalhoPar>
                {g.meta == null ? 'média, sem meta' : `média | meta, ${un}`}
              </CabecalhoPar>
            </div>
            {g.equipes.map((e) => (
              <LinhaPar
                key={e.chave}
                rotulo={e.nome}
                barra={e.media / escala}
                marca={g.meta == null ? null : g.meta / escala}
                rotuloMarca={g.meta == null ? undefined : `O traço marca a meta: ${num(g.meta)}`}
                real={num(e.media, casas(e.media))}
                referencia={g.meta == null ? null : num(g.meta, casas(g.meta))}
                apoio={`${contar(e.dias, 'dia trabalhado', 'dias trabalhados')}, ${num(e.total, casas(e.total))} ${g.unidade ?? ''}`.trim()}
                tom={TOM_PAR[tomRazao(g.meta ? e.media / g.meta : null, 'meta')]}
              />
            ))}
          </div>
        )
      })}
    </div>
  )
}

/** O (i) do bloco: o que a barra compara. */
export function AjudaProdutividadeEquipes(): ReactNode {
  return (
    <Ajuda titulo="Produtividade das equipes">
      Para cada equipe, o que ela produziu no período dividido pelos dias em que trabalhou no
      serviço. O traço é a meta: a produção diária da composição para uma equipe. Dia sem lançamento
      da equipe não entra na média.
    </Ajuda>
  )
}
