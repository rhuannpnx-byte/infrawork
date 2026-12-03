/**
 * Painel do contrato: o Dashboard da obra de conserva cujos contratos medem por disponibilidade. Por contrato, o
 * contratado, o medido (com o que veio antes do sistema), o prazo decorrido e o ritmo (o saldo dura quantos meses na
 * média), a curva do medido acumulado contra a linear do contrato, o mês aberto (a prévia com a mobilização), a
 * disponibilidade por grupo, as medições, os extras e a produção das equipes ligadas aos grupos; no topo, as demandas
 * do cliente e os alertas (acima do contratado, vigência encerrada).
 */
import { useMemo, type ReactNode } from 'react'
import { AlertTriangle, ClipboardCheck } from 'lucide-react'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { CurvaS, reaisCurto, type PontoCurvaS } from '@/components/charts/CurvaS'
import { Button } from '@/components/ui/button'
import { BarraAvanco, FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { formatNumber } from '@/lib/format'
import { dataBR } from '@/lib/format/local-date'
import { fmtBRL, fmtPct2 } from '@/lib/money'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { PainelConserva, PainelContrato as Painel } from '@/types/conserva-medicao'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

const ROTA_MEDICAO = '/acompanhamento/conserva/medicao'

export function PainelContratos({ painel }: { painel: PainelConserva }): ReactNode {
  const d = painel.demandas
  return (
    <div className="space-y-4">
      <FaixaIndicadores rotulo="Demandas do cliente">
        <Indicador
          rotulo="Demandas abertas"
          valor={formatNumber(d.abertas, 0)}
          tamanho="sm"
          aoClicar={() => navigateActiveTab('/acompanhamento/conserva/demandas')}
        />
        <Indicador
          rotulo="Vencidas"
          valor={formatNumber(d.vencidas, 0)}
          tom={d.vencidas > 0 ? 'danger' : 'neutro'}
          tamanho="sm"
        />
        <Indicador
          rotulo="Atendidas no mês"
          valor={formatNumber(d.atendidas_mes, 0)}
          tamanho="sm"
        />
      </FaixaIndicadores>
      {painel.contratos.map((c) => (
        <BlocoContrato key={c.contrato.id} c={c} />
      ))}
      <p className="text-xs text-text-muted">
        Calculado em {new Date(painel.calculado_em).toLocaleString('pt-BR')}. Valores em R$; o
        medido soma o que veio antes do sistema e as medições fechadas.
      </p>
    </div>
  )
}

function BlocoContrato({ c }: { c: Painel }): ReactNode {
  const ct = c.contrato
  const prev = c.previa
  const t = prev.totais
  const disponibilidade =
    t.valor_mobilizacao_plena > 0
      ? t.valor_disponibilidade_medido / t.valor_mobilizacao_plena
      : null
  const pontos = useMemo(() => curva(c), [c])
  const gruposMes = prev.grupos.filter((g) => !g.extra && g.valor_mobilizacao_plena > 0)
  const extrasMes = prev.grupos.filter(
    (g) => g.extra && (g.valor_periodo > 0 || g.valor_acumulado > 0)
  )
  const saldo = Number(c.valor_saldo ?? 0)
  const restantes = c.meses_restantes == null ? null : Math.max(c.meses_restantes, 0)
  const ritmo =
    saldo <= 0
      ? `O saldo do contrato acabou: o medido passou do contratado em ${fmtBRL(-saldo)}.${restantes === 0 ? ' A vigência também terminou.' : ''}`
      : c.meses_para_saldo != null && restantes != null
        ? restantes === 0
          ? `A vigência terminou com ${fmtBRL(saldo)} de saldo.`
          : `No ritmo atual o saldo dura ${formatNumber(c.meses_para_saldo, 0)} meses; faltam ${formatNumber(restantes, 0)} de vigência.`
        : null
  const producao = c.producao_grupos.length
    ? prev.grupos
        .filter((g) => !g.extra)
        .flatMap((g) =>
          c.producao_grupos.filter((p) => p.grupo_id === g.grupo_id).map((p) => ({ grupo: g, p }))
        )
    : []

  return (
    <Secao
      titulo={ct.nome ?? `Contrato ${ct.numero}`}
      nota={[
        ct.cliente,
        ct.vigencia_inicio
          ? `vigência ${dataBR(ct.vigencia_inicio)} a ${dataBR(ct.vigencia_fim)}`
          : null,
        contar(c.medicoes_fechadas, 'medição fechada', 'medições fechadas')
      ]
        .filter(Boolean)
        .join(' · ')}
      acoes={
        <Button size="sm" variant="secondary" onClick={() => navigateActiveTab(ROTA_MEDICAO)}>
          <ClipboardCheck size={12} /> Medição
        </Button>
      }
      corpoClassName="space-y-4"
    >
      {c.alertas.length ? (
        <ul className="space-y-1 rounded border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-text">
          {c.alertas.map((a) => (
            <li key={a} className="flex items-start gap-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden />
              {a}
            </li>
          ))}
        </ul>
      ) : null}

      <FaixaIndicadores rotulo={`Indicadores do contrato ${ct.numero}`}>
        <Indicador
          rotulo="Contratado"
          valor={reaisCurto(c.valor_contratado)}
          titulo={fmtBRL(c.valor_contratado)}
        >
          <span>{fmtBRL(c.valor_contratado)}</span>
        </Indicador>
        <Indicador
          rotulo="Medido"
          valor={reaisCurto(c.valor_medido)}
          titulo={fmtBRL(c.valor_medido)}
          tom={(c.percentual_medido ?? 0) > 1 ? 'danger' : 'neutro'}
        >
          <span>
            {c.percentual_medido != null ? `${fmtPct2(c.percentual_medido)} do contrato` : '—'}
          </span>
          <BarraAvanco
            valor={Math.min(c.percentual_medido ?? 0, 1)}
            marca={c.prazo_decorrido}
            rotuloMarca="Prazo decorrido"
            tom={(c.percentual_medido ?? 0) > 1 ? 'danger' : 'accent'}
          />
        </Indicador>
        <Indicador
          rotulo="Prazo decorrido"
          valor={c.prazo_decorrido != null ? fmtPct2(Math.min(c.prazo_decorrido, 1)) : '—'}
          tom={(c.prazo_decorrido ?? 0) >= 1 ? 'warn' : 'neutro'}
        >
          <span>
            {c.meses_decorridos != null
              ? `${formatNumber(c.meses_decorridos, 1)} meses`
              : 'Sem vigência'}
          </span>
        </Indicador>
        <Indicador
          rotulo="Saldo"
          valor={reaisCurto(c.valor_saldo)}
          titulo={fmtBRL(c.valor_saldo)}
          tom={c.valor_saldo < 0 ? 'danger' : 'neutro'}
        >
          <span>
            {c.media_mensal != null
              ? `Média ${reaisCurto(c.media_mensal)}/mês`
              : 'Sem medição fechada'}
          </span>
        </Indicador>
        <Indicador
          rotulo="Extras e materiais"
          valor={reaisCurto(c.extras_acumulado)}
          titulo={fmtBRL(c.extras_acumulado)}
        >
          <span>
            {c.valor_contratado > 0
              ? `${fmtPct2(c.extras_acumulado / c.valor_contratado)} sobre o contrato`
              : '—'}
          </span>
        </Indicador>
      </FaixaIndicadores>
      {ritmo ? <p className="text-sm text-text-muted">{ritmo}</p> : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <h3 className="mb-1 text-sm font-semibold text-text">
            Medido acumulado e a linear do contrato
          </h3>
          {pontos.length > 1 ? (
            <CurvaS
              pontos={pontos}
              formatar={fmtBRL}
              formatarEixo={reaisCurto}
              altura={240}
              rotuloPrevisto="Linear do contrato"
              rotuloRealizado="Medido acumulado"
            />
          ) : (
            <p className="text-sm text-text-muted">
              Informe a vigência do contrato para ver a curva.
            </p>
          )}
          {c.valor_inicial > 0 ? (
            <p className="mt-1 text-xs text-text-muted">
              Antes da primeira medição no sistema, o medido ({reaisCurto(c.valor_inicial)}) aparece
              distribuído por igual entre os meses.
            </p>
          ) : null}
        </div>
        <div className="rounded border border-border">
          <h3 className="border-b border-border bg-bg-elevated px-3 py-2 text-sm font-semibold text-text">
            {prev.numero != null ? `Medição nº ${prev.numero} (aberta)` : 'Mês em curso (prévia)'}
          </h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 px-3 py-2 text-sm">
            <dt className="text-text-muted">Período</dt>
            <dd className="text-right tabular text-text">
              {dataBR(prev.de)} a {dataBR(prev.ate)}
            </dd>
            <dt className="text-text-muted">Dias úteis</dt>
            <dd className="text-right tabular text-text">{formatNumber(prev.dias_uteis, 0)}</dd>
            <dt className="text-text-muted">Com a equipe completa</dt>
            <dd className="text-right tabular text-text">{fmtBRL(t.valor_mobilizacao_plena)}</dd>
            <dt className="text-text-muted">Medido até agora</dt>
            <dd className="text-right tabular font-medium text-text">{fmtBRL(t.valor_periodo)}</dd>
            <dt className="text-text-muted">Disponibilidade</dt>
            <dd className="text-right tabular text-text">
              {disponibilidade != null ? fmtPct2(disponibilidade) : '—'}
            </dd>
            <dt className="text-text-muted">Extras e materiais</dt>
            <dd className="text-right tabular text-text">{fmtBRL(t.extra_periodo)}</dd>
            <dt className="border-t border-border pt-1.5 font-medium text-text">
              Total do período
            </dt>
            <dd className="border-t border-border pt-1.5 text-right tabular font-semibold text-text">
              {fmtBRL(t.total_periodo)}
            </dd>
          </dl>
          {prev.avisos.length ? (
            <ul className="border-t border-border px-3 py-2 text-xs text-warn">
              {prev.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>

      {gruposMes.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <caption className="mb-1 text-left text-sm font-semibold text-text">
              Mobilização do mês por grupo
            </caption>
            <thead>
              <tr className={CAB}>
                <th scope="col" className="px-3 py-1.5">
                  Grupo
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Disponibilidade
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Medido
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Equipe completa
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Não medido
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  % do grupo no contrato
                </th>
              </tr>
            </thead>
            <tbody>
              {gruposMes.map((g) => {
                const disp =
                  g.valor_mobilizacao_plena > 0
                    ? g.valor_disponibilidade_medido / g.valor_mobilizacao_plena
                    : null
                return (
                  <tr key={g.grupo_id} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-1 text-text">
                      <span className="tabular text-text-dim">
                        {g.codigo ? `${g.codigo} ` : ''}
                      </span>
                      {g.nome}
                    </td>
                    <td
                      className={cn(
                        'px-2 py-1 text-right tabular',
                        disp != null && disp < 0.95 ? 'font-medium text-warn' : 'text-text'
                      )}
                    >
                      {disp != null ? fmtPct2(disp) : '—'}
                    </td>
                    <td className="px-2 py-1 text-right tabular text-text">
                      {fmtBRL(g.valor_periodo)}
                    </td>
                    <td className="px-2 py-1 text-right tabular text-text-muted">
                      {fmtBRL(g.valor_mobilizacao_plena)}
                    </td>
                    <td className="px-2 py-1 text-right tabular text-text-muted">
                      {fmtBRL(
                        Math.max(g.valor_mobilizacao_plena - g.valor_disponibilidade_medido, 0)
                      )}
                    </td>
                    <td className="px-2 py-1 text-right tabular text-text-muted">
                      {g.percentual != null ? fmtPct2(g.percentual) : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-text-muted">
            Disponibilidade = o medido nos dias úteis ÷ o que a equipe completa mediria no mês.
            Sábado, domingo e feriado com presença somam ao medido, mas não à disponibilidade.
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="mb-1 text-left text-sm font-semibold text-text">Medições</caption>
            <thead>
              <tr className={CAB}>
                <th scope="col" className="px-3 py-1.5">
                  Medição
                </th>
                <th scope="col" className="px-2 py-1.5">
                  Período
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Contrato
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Extras
                </th>
              </tr>
            </thead>
            <tbody>
              {c.serie.map((s) => (
                <tr
                  key={`${s.situacao}${s.numero ?? ''}${s.periodo_inicio ?? ''}`}
                  className="border-b border-border last:border-b-0"
                >
                  <td
                    className={cn(
                      'px-3 py-1',
                      s.situacao === 'previa' ? 'text-text-muted' : 'text-text'
                    )}
                  >
                    {s.rotulo}
                  </td>
                  <td className="px-2 py-1 tabular text-text-muted">
                    {s.periodo_inicio
                      ? `${dataBR(s.periodo_inicio)} a ${dataBR(s.periodo_fim)}`
                      : '—'}
                  </td>
                  <td className="px-2 py-1 text-right tabular text-text">{fmtBRL(s.valor)}</td>
                  <td className="px-2 py-1 text-right tabular text-text-muted">
                    {s.extra != null ? fmtBRL(s.extra) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="mb-1 text-left text-sm font-semibold text-text">
              Equipes extras no mês
            </caption>
            <thead>
              <tr className={CAB}>
                <th scope="col" className="px-3 py-1.5">
                  Equipe
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  No mês
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Acumulado
                </th>
              </tr>
            </thead>
            <tbody>
              {extrasMes.map((g) => (
                <tr key={g.grupo_id} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-1 text-text">{g.nome}</td>
                  <td className="px-2 py-1 text-right tabular text-text">
                    {fmtBRL(g.valor_periodo)}
                  </td>
                  <td className="px-2 py-1 text-right tabular text-text-muted">
                    {fmtBRL(g.valor_acumulado)}
                  </td>
                </tr>
              ))}
              <tr className="border-b border-border last:border-b-0">
                <td className="px-3 py-1 text-text">Materiais (com o BDI)</td>
                <td className="px-2 py-1 text-right tabular text-text">
                  {fmtBRL(t.materiais_periodo)}
                </td>
                <td className="px-2 py-1 text-right tabular text-text-muted">—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {producao.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="mb-1 text-left text-sm font-semibold text-text">
              Produção das equipes no mês
            </caption>
            <thead>
              <tr className={CAB}>
                <th scope="col" className="px-3 py-1.5">
                  Grupo
                </th>
                <th scope="col" className="px-2 py-1.5">
                  Serviço
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Produção
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  Medido do grupo
                </th>
                <th scope="col" className="px-2 py-1.5 text-right">
                  R$ por unidade
                </th>
              </tr>
            </thead>
            <tbody>
              {producao.map(({ grupo, p }) => (
                <tr
                  key={`${grupo.grupo_id}${p.servico}`}
                  className="border-b border-border last:border-b-0"
                >
                  <td className="px-3 py-1 text-text">{grupo.nome}</td>
                  <td className="px-2 py-1 text-text">{p.servico}</td>
                  <td className="px-2 py-1 text-right tabular text-text">
                    {formatNumber(p.quantidade, 2)} {p.unidade ?? ''}
                  </td>
                  <td className="px-2 py-1 text-right tabular text-text-muted">
                    {fmtBRL(grupo.valor_periodo)}
                  </td>
                  <td className="px-2 py-1 text-right tabular text-text-muted">
                    {p.quantidade > 0 ? fmtBRL(grupo.valor_periodo / p.quantidade) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-text-muted">
            Cada serviço na unidade dele; o R$ por unidade divide o medido do grupo pela produção da
            equipe ligada a ele.
          </p>
        </div>
      ) : (
        <p className="text-xs text-text-muted">
          Para ver a produção ao lado do valor medido, ligue cada grupo à equipe que lança a
          produção em Conserva › Cadastro › Itens da medição.
        </p>
      )}
    </Secao>
  )
}

const fimDoMes = (ano: number, mes0: number): string => {
  const d = new Date(Date.UTC(ano, mes0 + 1, 0))
  return d.toISOString().slice(0, 10)
}
const dias = (a: string, b: string): number =>
  (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000

/** Os pontos da curva: fim de cada mês da vigência (ou até a última medição, se passar), a linear do contrato e o
 * medido acumulado. O "antes do sistema" se espalha por igual entre o início da vigência e o fim dele. */
function curva(c: Painel): PontoCurvaS[] {
  const ini = c.contrato.vigencia_inicio
  const fim = c.contrato.vigencia_fim
  if (!ini || !fim || fim <= ini) return []
  const marcos = c.serie
    .filter((s) => s.periodo_fim && (s.situacao !== 'previa' || s.valor > 0))
    .map((s) => ({ fim: s.periodo_fim!, valor: s.valor, inicial: s.situacao === 'inicial' }))
    .sort((a, b) => a.fim.localeCompare(b.fim))
  const ultimo = marcos.length ? marcos[marcos.length - 1].fim : ini
  const ate = ultimo > fim ? ultimo : fim
  const total = dias(ini, fim)
  const datas: string[] = [ini]
  let ano = Number(ini.slice(0, 4))
  let mes = Number(ini.slice(5, 7)) - 1
  for (;;) {
    const d = fimDoMes(ano, mes)
    if (d > ini) datas.push(d > ate ? ate : d)
    if (d >= ate) break
    mes += 1
    if (mes === 12) {
      mes = 0
      ano += 1
    }
  }
  // medido acumulado em cada marco
  const acumulado: { fim: string; valor: number; inicial: boolean }[] = []
  let soma = 0
  for (const m of marcos) {
    soma += m.valor
    acumulado.push({ fim: m.fim, valor: soma, inicial: m.inicial })
  }
  const ultimoMarco = acumulado.length ? acumulado[acumulado.length - 1].fim : null
  const medidoEm = (d: string): number | null => {
    if (!ultimoMarco || d > ultimoMarco) return null
    const prox = acumulado.find((a) => a.fim >= d)!
    if (prox.fim === d) return prox.valor
    const idx = acumulado.indexOf(prox)
    // antes do primeiro marco "inicial": por igual desde o início da vigência
    if (idx === 0 && prox.inicial) {
      const span = dias(ini, prox.fim)
      return span > 0 ? (prox.valor * Math.max(dias(ini, d), 0)) / span : prox.valor
    }
    // entre marcos (mês sem medição): o acumulado do marco anterior
    return idx > 0 ? acumulado[idx - 1].valor : 0
  }
  return datas.map((d) => ({
    data: d,
    previsto: Math.min(
      (c.valor_contratado * Math.max(dias(ini, d), 0)) / total,
      c.valor_contratado
    ),
    realizado: medidoEm(d)
  }))
}
