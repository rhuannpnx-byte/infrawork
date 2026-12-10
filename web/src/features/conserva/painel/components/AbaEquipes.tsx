/**
 * As equipes a fundo: o que cada uma fez no período, onde, em quantos dias, com que rendimento e deslocamento; a linha
 * abre o detalhe por dia.
 */
import { useState, type ReactNode } from 'react'
import { Sheet, SheetBody, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Secao } from '@/components/ui/secao'
import { formatNumber } from '@/lib/format'
import { dataBR } from '@/lib/format/local-date'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { ResumoEquipe } from '../calculo'
import type { DadosPainel } from '../usePainel'
import { CAB, CAB_NUM, CABECALHO, CEL, CEL_NUM, LINHA, Tabela, fmtDias, fmtKm, pct } from './pecas'

type Ordem = 'dias' | 'rendimento' | 'km' | 'demandas'

function Detalhe({ d, e }: { d: DadosPainel; e: ResumoEquipe }): ReactNode {
  const cad = d.nomes.equipeCadastro(e.equipe_id)
  const dias = d.dias
    .filter((x) => x.equipe_id === e.equipe_id)
    .sort((a, b) => b.data.localeCompare(a.data))
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="text-text-muted">Tipo</dt>
          <dd>{d.nomes.tipo(cad?.frente_id ?? null)}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Encarregado</dt>
          <dd>{d.nomes.encarregado(cad?.encarregado_id ?? null)}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Dias trabalhados</dt>
          <dd className="tabular">{formatNumber(e.diasTrabalhados, 0)}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Rendimento</dt>
          <dd className="tabular">{e.rendimento == null ? '—' : `${pct(e.rendimento)} da meta`}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Deslocamento por dia</dt>
          <dd className="tabular">{fmtKm(e.kmPorDia)}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Demandas atendidas</dt>
          <dd className="tabular">
            {formatNumber(e.demandasAtendidas, 0)}
            {e.demandasAtendidas ? `, em ${fmtDias(e.tempoMedioDias)} na média` : ''}
          </dd>
        </div>
      </dl>

      <section aria-label="Produção por serviço">
        <h3 className="mb-1.5 text-sm font-semibold text-text">Produção por serviço</h3>
        {e.producao.length ? (
          <ul className="divide-y divide-border rounded border border-border text-sm">
            {e.producao.map((p) => (
              <li
                key={`${p.servico}|${p.unidade}`}
                className="flex justify-between gap-3 px-3 py-1.5"
              >
                <span className="min-w-0 truncate">{p.servico}</span>
                <span className="shrink-0 tabular">
                  {formatNumber(p.qtd, 2)} {p.unidade ?? ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">Sem lançamento no período.</p>
        )}
      </section>

      <section aria-label="Onde trabalhou">
        <h3 className="mb-1.5 text-sm font-semibold text-text">Onde trabalhou</h3>
        {e.onde.length ? (
          <ul className="divide-y divide-border rounded border border-border text-sm">
            {e.onde.map((o) => (
              <li key={o.trecho_id} className="flex justify-between gap-3 px-3 py-1.5">
                <span className="min-w-0">{d.nomes.trecho(o.trecho_id, o.de, o.ate)}</span>
                <span className="shrink-0 text-text-muted">
                  {contar(o.lancamentos, 'lançamento', 'lançamentos')}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">Sem posição nos lançamentos.</p>
        )}
      </section>

      <section aria-label="Dia a dia">
        <h3 className="mb-1.5 text-sm font-semibold text-text">Dia a dia</h3>
        {dias.length ? (
          <ul className="divide-y divide-border rounded border border-border text-sm">
            {dias.map((x) => (
              <li key={x.data} className="px-3 py-1.5">
                <div className="flex flex-wrap items-baseline gap-x-3 tabular">
                  <span className="font-semibold">{dataBR(x.data)}</span>
                  <span>{fmtKm(x.km)}</span>
                  {x.rendimento != null ? <span>{pct(x.rendimento)} da meta</span> : null}
                  {x.demandas ? <span>{contar(x.demandas, 'demanda', 'demandas')}</span> : null}
                </div>
                <div className="text-text-muted">{x.servicos.join(', ')}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">Sem dia trabalhado no período.</p>
        )}
      </section>
    </div>
  )
}

const CABS: { ordem?: Ordem; rotulo: string; num?: boolean }[] = [
  { rotulo: 'Equipe' },
  { rotulo: 'Tipo' },
  { rotulo: 'Encarregado' },
  { ordem: 'dias', rotulo: 'Dias', num: true },
  { rotulo: 'Lançamentos', num: true },
  { ordem: 'rendimento', rotulo: 'Rendimento', num: true },
  { ordem: 'km', rotulo: 'Km por dia', num: true },
  { ordem: 'demandas', rotulo: 'Demandas', num: true },
  { rotulo: 'Tempo médio', num: true },
  { rotulo: 'Programação', num: true }
]

export function AbaEquipes({ d }: { d: DadosPainel }): ReactNode {
  const [ordem, setOrdem] = useState<Ordem>('dias')
  const [aberta, setAberta] = useState<string | null>(null)
  const valor = (e: ResumoEquipe): number =>
    ordem === 'dias'
      ? e.diasTrabalhados
      : ordem === 'rendimento'
        ? (e.rendimento ?? -1)
        : ordem === 'km'
          ? (e.kmPorDia ?? -1)
          : e.demandasAtendidas
  const linhas = [...d.equipes].sort((a, b) => valor(b) - valor(a))
  const sel = aberta ? d.equipes.find((e) => e.equipe_id === aberta) : undefined

  return (
    <>
      <Secao
        titulo="Equipes"
        nota="a linha abre o dia a dia; o rendimento é a produção do dia sobre a meta por dia do serviço"
        semRecuo
      >
        {linhas.length ? (
          <Tabela rotulo="Equipes no período" minimo="min-w-[1080px]">
            <thead className={CABECALHO}>
              <tr>
                {CABS.map((c) => (
                  <th
                    key={c.rotulo}
                    className={c.num ? CAB_NUM : CAB}
                    aria-sort={c.ordem && c.ordem === ordem ? 'descending' : undefined}
                  >
                    {c.ordem ? (
                      <button
                        type="button"
                        onClick={() => setOrdem(c.ordem!)}
                        className={cn(
                          'rounded uppercase hover:text-text',
                          c.ordem === ordem && 'text-accent'
                        )}
                      >
                        {c.rotulo}
                        {c.ordem === ordem ? ' ↓' : ''}
                      </button>
                    ) : (
                      c.rotulo
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((e) => {
                const cad = d.nomes.equipeCadastro(e.equipe_id)
                return (
                  <tr key={e.equipe_id} className={cn(LINHA, 'hover:bg-bg-hover')}>
                    <td className={CEL}>
                      <button
                        type="button"
                        onClick={() => setAberta(e.equipe_id)}
                        aria-label={`Ver o dia a dia de ${d.nomes.equipe(e.equipe_id)}`}
                        className="whitespace-nowrap rounded text-left font-semibold text-accent hover:underline"
                      >
                        {d.nomes.equipe(e.equipe_id)}
                      </button>
                    </td>
                    <td className={CEL}>{d.nomes.tipo(cad?.frente_id ?? null)}</td>
                    <td className={CEL}>{d.nomes.encarregado(cad?.encarregado_id ?? null)}</td>
                    <td className={CEL_NUM}>{formatNumber(e.diasTrabalhados, 0)}</td>
                    <td className={CEL_NUM}>{formatNumber(e.lancamentos, 0)}</td>
                    <td className={CEL_NUM}>{pct(e.rendimento)}</td>
                    <td className={CEL_NUM}>{fmtKm(e.kmPorDia)}</td>
                    <td className={CEL_NUM}>{formatNumber(e.demandasAtendidas, 0)}</td>
                    <td className={CEL_NUM}>{fmtDias(e.tempoMedioDias)}</td>
                    <td className={CEL_NUM}>{pct(e.programacao?.atendimento)}</td>
                  </tr>
                )
              })}
            </tbody>
          </Tabela>
        ) : (
          <p className="px-4 pb-4 text-sm text-text-muted">Nenhuma equipe lançou no período.</p>
        )}
      </Secao>

      <Sheet
        open={!!sel}
        onOpenChange={(v) => !v && setAberta(null)}
        chaveLargura="painel-conserva-equipe"
      >
        <SheetHeader>
          <SheetTitle>{sel ? d.nomes.equipe(sel.equipe_id) : 'Equipe'}</SheetTitle>
        </SheetHeader>
        <SheetBody tabIndex={0} role="region" aria-label="Dia a dia da equipe">
          {sel ? <Detalhe d={d} e={sel} /> : null}
        </SheetBody>
      </Sheet>
    </>
  )
}
