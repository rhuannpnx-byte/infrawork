/**
 * O boletim de um contrato medido por disponibilidade, no desenho do cliente: por grupo do contrato, cada item com o
 * contratado, o preço exato, o anterior, o período, o acumulado e o saldo; à parte, as equipes extras e os materiais
 * (com o BDI), e os rateios por projeto e por município. Os valores (R$) somam; a quantidade é "meses à disposição"
 * (ou km, un, no item por quantidade).
 */
import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { IconButton } from '@/components/ui/IconButton'
import { formatNumber } from '@/lib/format'
import { dataBR } from '@/lib/format/local-date'
import { fmtBRL, fmtPct2 } from '@/lib/money'
import { cn } from '@/lib/utils'
import type { MedicaoDispItem, MedicaoDisponibilidade } from '@/types/conserva-medicao'

const qtd = (v: number | null | undefined, casas = 4): string =>
  v == null ? '—' : formatNumber(Number(v), casas)
const precoExato = (v: number): string =>
  Number(v).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 6
  })
const pct = (v: number | null | undefined): string => (v == null ? '—' : fmtPct2(v))

const TH = 'px-2 py-2 font-semibold'
const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function IndicadoresDisponibilidade({ m }: { m: MedicaoDisponibilidade }): ReactNode {
  const t = m.totais
  const disp =
    t.valor_mobilizacao_plena > 0
      ? t.valor_disponibilidade_medido / t.valor_mobilizacao_plena
      : null
  return (
    <FaixaIndicadores
      rotulo="Valores da medição"
      className="grid-cols-2 lg:grid-cols-3 min-[1700px]:grid-cols-6"
    >
      <Indicador rotulo="Contrato no período" valor={fmtBRL(t.valor_periodo)} tamanho="sm">
        <span>{m.dias_uteis.toLocaleString('pt-BR')} dias úteis</span>
      </Indicador>
      <Indicador
        rotulo="Acumulado"
        valor={fmtBRL(t.valor_acumulado)}
        tom={t.percentual != null && t.percentual > 1 ? 'danger' : 'neutro'}
        tamanho="sm"
      >
        <span>{pct(t.percentual)} do contrato</span>
      </Indicador>
      <Indicador
        rotulo="Saldo do contrato"
        valor={fmtBRL(t.valor_saldo)}
        tom={t.valor_saldo < 0 ? 'danger' : 'neutro'}
        tamanho="sm"
      >
        <span>de {fmtBRL(t.valor_contratado)}</span>
      </Indicador>
      <Indicador rotulo="Extras e materiais" valor={fmtBRL(t.extra_periodo)} tamanho="sm">
        <span>
          equipes {fmtBRL(t.extras_periodo)} · materiais {fmtBRL(t.materiais_periodo)}
        </span>
      </Indicador>
      <Indicador rotulo="Total a faturar" valor={fmtBRL(t.total_periodo)} tamanho="sm" />
      <Indicador
        rotulo="Disponibilidade"
        valor={disp == null ? '—' : pct(disp)}
        tom={disp != null && disp < 0.9 ? 'warn' : 'neutro'}
        titulo="Valor medido dos itens por disponibilidade ÷ o valor com a equipe completa no mês"
        tamanho="sm"
      >
        <span>do valor com a equipe completa</span>
      </Indicador>
    </FaixaIndicadores>
  )
}

/** Os itens do contrato por grupo, com a linha do grupo somando os valores. */
export function TabelaContratoDisponibilidade({ m }: { m: MedicaoDisponibilidade }): ReactNode {
  const [fechados, setFechados] = useState<Set<string>>(new Set())
  const grupos = useMemo(() => {
    const itens = new Map<string, MedicaoDispItem[]>()
    for (const it of m.itens)
      if (!it.extra) itens.set(it.grupo_id, [...(itens.get(it.grupo_id) ?? []), it])
    return m.grupos.filter((g) => !g.extra).map((g) => ({ g, itens: itens.get(g.grupo_id) ?? [] }))
  }, [m])
  const alternar = (id: string): void =>
    setFechados((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const t = m.totais
  return (
    <div
      className="overflow-x-auto"
      tabIndex={0}
      role="region"
      aria-label="Boletim do contrato por item"
    >
      <table className="w-full min-w-[1120px] text-sm">
        <thead>
          <tr className={CAB}>
            <th className="w-8 px-2 py-2" aria-label="Abrir ou fechar o grupo" />
            <th className={`${TH} min-w-[240px]`}>Item</th>
            <th className={`${TH} text-right`}>Contratado</th>
            <th className={`${TH} text-right`}>Preço unitário</th>
            <th className={`${TH} text-right`}>Anterior</th>
            <th className={`${TH} text-right`}>Período</th>
            <th className={`${TH} text-right`}>Valor do período</th>
            <th className={`${TH} text-right`}>Acumulado</th>
            <th className={`${TH} text-right`}>Valor acumulado</th>
            <th className={`${TH} text-right`}>%</th>
            <th className={`${TH} text-right`}>Saldo (R$)</th>
          </tr>
        </thead>
        <tbody>
          {grupos.map(({ g, itens }) => {
            const aberto = !fechados.has(g.grupo_id)
            return (
              <Fragment key={g.grupo_id}>
                <tr className="border-b border-border bg-bg-elevated/60 font-medium">
                  <td className="px-2 py-1.5">
                    <IconButton
                      size="sm"
                      aria-expanded={aberto}
                      aria-label={`${aberto ? 'Fechar' : 'Abrir'} o grupo ${g.nome}`}
                      onClick={() => alternar(g.grupo_id)}
                    >
                      {aberto ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </IconButton>
                  </td>
                  <td className="px-2 py-1.5 text-text" colSpan={5}>
                    <span className="tabular text-text-dim">{g.codigo}</span> {g.nome}
                    {g.apropriacao ? (
                      <span className="ml-2 text-xs font-normal text-text-muted">
                        {g.apropriacao}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular">{fmtBRL(g.valor_periodo)}</td>
                  <td />
                  <td className="px-2 py-1.5 text-right tabular">{fmtBRL(g.valor_acumulado)}</td>
                  <td className="px-2 py-1.5 text-right tabular">{pct(g.percentual)}</td>
                  <td
                    className={cn(
                      'px-2 py-1.5 text-right tabular',
                      g.valor_saldo < 0 && 'text-danger'
                    )}
                  >
                    {fmtBRL(g.valor_saldo)}
                  </td>
                </tr>
                {aberto
                  ? itens.map((it) => (
                      <tr key={it.item_id} className="border-b border-border align-top">
                        <td />
                        <td className="px-2 py-1.5 text-text">
                          <span className="flex items-baseline gap-2">
                            <span className="shrink-0 tabular text-text-dim">{it.codigo}</span>
                            <span className="min-w-0">
                              {it.descricao}
                              {it.aviso === 'acima_do_contratado' ? (
                                <Badge
                                  variant="danger"
                                  title="O acumulado passou da quantidade contratada"
                                  className="ml-2"
                                >
                                  Acima do contratado
                                </Badge>
                              ) : null}
                              {!it.ativo ? <Badge className="ml-2">Desativado</Badge> : null}
                            </span>
                          </span>
                          {it.modo === 'disponibilidade' ? (
                            <span className="block text-xs text-text-muted">
                              {it.unidade} · {qtd(it.mobilizada, 2)} mobilizado
                              {it.mobilizada === 1 ? '' : 's'} · {qtd(it.soma_ponderada, 2)}{' '}
                              presenças ponderadas
                            </span>
                          ) : (
                            <span className="block text-xs text-text-muted">
                              pago por quantidade ({it.unidade})
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {qtd(it.quantidade_contratada, 2)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {precoExato(it.preco_unitario)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {qtd(it.quantidade_anterior)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {qtd(it.quantidade_periodo)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular font-medium">
                          {fmtBRL(it.valor_periodo)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {qtd(it.quantidade_acumulada)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular">
                          {fmtBRL(it.valor_acumulado)}
                        </td>
                        <td
                          className={cn(
                            'px-2 py-1.5 text-right tabular',
                            it.percentual != null && it.percentual > 1 && 'text-danger'
                          )}
                        >
                          {pct(it.percentual)}
                        </td>
                        <td
                          className={cn(
                            'px-2 py-1.5 text-right tabular',
                            (it.valor_saldo ?? 0) < 0 && 'text-danger'
                          )}
                        >
                          {it.valor_saldo == null ? '—' : fmtBRL(it.valor_saldo)}
                        </td>
                      </tr>
                    ))
                  : null}
              </Fragment>
            )
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border font-semibold">
            <td />
            <td className="px-2 py-2 text-text">Total do contrato</td>
            <td className="px-2 py-2 text-right tabular" colSpan={2}>
              {fmtBRL(t.valor_contratado)}
            </td>
            <td className="px-2 py-2 text-right tabular">{fmtBRL(t.valor_anterior)}</td>
            <td />
            <td className="px-2 py-2 text-right tabular">{fmtBRL(t.valor_periodo)}</td>
            <td />
            <td className="px-2 py-2 text-right tabular">{fmtBRL(t.valor_acumulado)}</td>
            <td className="px-2 py-2 text-right tabular">{pct(t.percentual)}</td>
            <td className={cn('px-2 py-2 text-right tabular', t.valor_saldo < 0 && 'text-danger')}>
              {fmtBRL(t.valor_saldo)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/** As equipes extras: cada item com a mobilização, o preço, a presença ponderada, a quantidade e o valor. */
export function TabelaExtras({ m }: { m: MedicaoDisponibilidade }): ReactNode {
  const grupos = m.grupos.filter((g) => g.extra)
  if (!grupos.length) return null
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Equipes extras">
      <table className="w-full min-w-[820px] text-sm">
        <thead>
          <tr className={CAB}>
            <th className={`${TH} min-w-[260px]`}>Equipe e item</th>
            <th className={`${TH} text-right`}>Mobilizado</th>
            <th className={`${TH} text-right`}>Preço unitário</th>
            <th className={`${TH} text-right`}>Presenças ponderadas</th>
            <th className={`${TH} text-right`}>Período</th>
            <th className={`${TH} text-right`}>Valor</th>
          </tr>
        </thead>
        <tbody>
          {grupos.map((g) => (
            <Fragment key={g.grupo_id}>
              <tr className="border-b border-border bg-bg-elevated/60 font-medium">
                <td className="px-2 py-1.5 text-text" colSpan={5}>
                  {g.nome}
                </td>
                <td className="px-2 py-1.5 text-right tabular">{fmtBRL(g.valor_periodo)}</td>
              </tr>
              {m.itens
                .filter((it) => it.grupo_id === g.grupo_id)
                .map((it) => (
                  <tr key={it.item_id} className="border-b border-border">
                    <td className="px-2 py-1.5 pl-6 text-text">{it.descricao}</td>
                    <td className="px-2 py-1.5 text-right tabular">{qtd(it.mobilizada, 2)}</td>
                    <td className="px-2 py-1.5 text-right tabular">
                      {precoExato(it.preco_unitario)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular">{qtd(it.soma_ponderada, 2)}</td>
                    <td className="px-2 py-1.5 text-right tabular">{qtd(it.quantidade_periodo)}</td>
                    <td className="px-2 py-1.5 text-right tabular font-medium">
                      {fmtBRL(it.valor_periodo)}
                    </td>
                  </tr>
                ))}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border font-semibold">
            <td className="px-2 py-2 text-text" colSpan={5}>
              Total das equipes extras
            </td>
            <td className="px-2 py-2 text-right tabular">{fmtBRL(m.totais.extras_periodo)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function TabelaMateriais({ m }: { m: MedicaoDisponibilidade }): ReactNode {
  if (!m.materiais.length) return null
  const t = m.totais
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Materiais fornecidos">
      <table className="w-full min-w-[820px] text-sm">
        <thead>
          <tr className={CAB}>
            <th className={TH}>Data</th>
            <th className={`${TH} min-w-[220px]`}>Material</th>
            <th className={`${TH} text-right`}>Quantidade</th>
            <th className={`${TH} text-right`}>Custo unitário</th>
            <th className={`${TH} text-right`}>Custo</th>
            <th className={TH}>Nota fiscal</th>
            <th className={TH}>Fornecedor</th>
          </tr>
        </thead>
        <tbody>
          {m.materiais.map((x) => (
            <tr key={x.id} className="border-b border-border">
              <td className="px-2 py-1.5 tabular">{dataBR(x.data)}</td>
              <td className="px-2 py-1.5 text-text">{x.descricao}</td>
              <td className="px-2 py-1.5 text-right tabular">
                {qtd(x.quantidade, 2)} {x.unidade ?? ''}
              </td>
              <td className="px-2 py-1.5 text-right tabular">{fmtBRL(x.custo_unitario)}</td>
              <td className="px-2 py-1.5 text-right tabular">{fmtBRL(x.custo_total)}</td>
              <td className="px-2 py-1.5 text-text-muted">{x.documento ?? '—'}</td>
              <td className="px-2 py-1.5 text-text-muted">{x.fornecedor ?? '—'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border">
            <td className="px-2 py-1.5 text-text-muted" colSpan={4}>
              Custo dos materiais
            </td>
            <td className="px-2 py-1.5 text-right tabular">{fmtBRL(t.materiais_custo)}</td>
            <td colSpan={2} />
          </tr>
          <tr className="font-semibold">
            <td className="px-2 py-1.5 text-text" colSpan={4}>
              Com o BDI de {pct(t.materiais_bdi)}
            </td>
            <td className="px-2 py-1.5 text-right tabular">{fmtBRL(t.materiais_periodo)}</td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function TabelasRateio({ m }: { m: MedicaoDisponibilidade }): ReactNode {
  const projetos = m.rateio_projetos.filter((r) => r.valor !== 0 || r.apropriacao)
  const municipios = m.rateio_municipios
  if (!projetos.length && !municipios.length) return null
  const origem = municipios[0]?.origem
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      {projetos.length ? (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Rateio por projeto">
          <table className="w-full text-sm">
            <thead>
              <tr className={CAB}>
                <th className={TH}>Projeto</th>
                <th className={`${TH} text-right`}>Valor do período</th>
              </tr>
            </thead>
            <tbody>
              {projetos.map((r) => (
                <tr key={r.apropriacao ?? '—'} className="border-b border-border">
                  <td className="px-2 py-1.5 text-text">
                    {r.apropriacao ?? <span className="text-text-muted">Sem projeto</span>}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular">{fmtBRL(r.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {municipios.length ? (
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Rateio por município"
        >
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className={CAB}>
                <th className={TH}>Município</th>
                <th className={TH}>Centro de custo</th>
                <th className={`${TH} text-right`}>
                  {origem === 'producao' ? 'Lançamentos' : '%'}
                </th>
                <th className={`${TH} text-right`}>Valor</th>
              </tr>
            </thead>
            <tbody>
              {municipios.map((r, i) => (
                <tr key={i} className="border-b border-border">
                  <td className="px-2 py-1.5 text-text">
                    {r.municipio}
                    {r.rodovia ? (
                      <span className="ml-1 text-xs text-text-muted">{r.rodovia}</span>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 tabular text-text-muted">{r.centro_custo ?? '—'}</td>
                  <td className="px-2 py-1.5 text-right tabular">
                    {origem === 'producao'
                      ? `${r.lancamentos ?? 0} · ${pct(r.percentual)}`
                      : pct(r.percentual)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular">
                    {r.valor == null ? '—' : fmtBRL(r.valor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-2 pt-1 text-xs text-text-muted">
            {origem === 'informado'
              ? 'Rateio informado nesta medição (do boletim importado).'
              : origem === 'producao'
                ? 'Pelos lançamentos do contrato no período em cada faixa de km.'
                : 'Pelos percentuais fixos do contrato.'}
          </p>
        </div>
      ) : null}
    </div>
  )
}

/** O boletim inteiro (as quatro partes), na ordem do boletim do cliente. */
export function BoletimDisponibilidade({ m }: { m: MedicaoDisponibilidade }): ReactNode {
  const temExtras = m.grupos.some((g) => g.extra) || m.materiais.length > 0
  return (
    <div className="space-y-4">
      <IndicadoresDisponibilidade m={m} />
      {m.avisos.length ? (
        <ul className="space-y-1 text-sm text-warn" aria-label="Avisos da medição">
          {m.avisos.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      ) : null}
      <TabelaContratoDisponibilidade m={m} />
      {temExtras ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-text">Fora do contrato (extra)</h3>
          <TabelaExtras m={m} />
          <TabelaMateriais m={m} />
        </div>
      ) : null}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-text">Rateio do valor do contrato</h3>
        <TabelasRateio m={m} />
      </div>
      <p className="text-xs text-text-muted">
        Quantidade do período = presenças ponderadas ÷ {m.dias_uteis.toLocaleString('pt-BR')} dias
        úteis (sábado ×{formatNumber(m.contrato.peso_sabado, 2)}, domingo ×
        {formatNumber(m.contrato.peso_domingo, 2)}, feriado ×
        {formatNumber(m.contrato.peso_feriado, 2)}). Valor = quantidade × preço do contrato; os
        totais saem com 2 casas.
        {m.calculado_em
          ? ` Calculado em ${new Date(m.calculado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`
          : ''}
      </p>
    </div>
  )
}
