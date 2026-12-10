/**
 * A programação semanal a fundo: cada semana medida sozinha (o que não fez vai para a seguinte, e conta lá), por
 * semana e por equipe.
 */
import type { ReactNode } from 'react'
import { CalendarRange } from 'lucide-react'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { formatNumber } from '@/lib/format'
import { dataBR } from '@/lib/format/local-date'
import { contar } from '@/lib/rotulos'
import { programacaoPorEquipe } from '../calculo'
import type { DadosPainel } from '../usePainel'
import {
  CAB,
  CAB_NUM,
  CABECALHO,
  CEL,
  CEL_NUM,
  GraficoSemanas,
  LINHA,
  Tabela,
  fmtKm,
  pct,
  tomDe
} from './pecas'

const MOMENTO: Record<string, string> = {
  fechada: 'Fechada',
  em_andamento: 'Em andamento',
  futura: 'Futura'
}

export function AbaProgramacao({ d, hoje }: { d: DadosPainel; hoje: string }): ReactNode {
  const fechadas = d.semanas.filter((s) => s.momento === 'fechada')
  const trazidos = fechadas.reduce((a, s) => a + s.trazidos, 0)
  const naoCumpridos = fechadas.reduce((a, s) => a + s.naoCumpridos, 0)
  const porEquipe = [...programacaoPorEquipe(d.itens, hoje).entries()]
    .map(([id, r]) => ({ id, ...r }))
    .sort((a, b) => (a.atendimento ?? 0) - (b.atendimento ?? 0))
  const semEquipe = d.itens.filter((i) => !i.equipe_id).length

  return (
    <div className="space-y-4">
      <FaixaIndicadores rotulo="Resumo da programação">
        <Indicador
          rotulo="Cumprido nas semanas fechadas"
          valor={pct(d.fechado.atendimento)}
          tom={tomDe(d.fechado.atendimento)}
        >
          <span>
            {formatNumber(d.fechado.cumpridos, 0)} de {contar(d.fechado.itens, 'item', 'itens')} por
            inteiro
          </span>
        </Indicador>
        <Indicador
          rotulo="Semana atual"
          valor={d.semanaAtual ? pct(d.semanaAtual.atendimento) : '—'}
        >
          <span>
            {d.semanaAtual
              ? `${formatNumber(d.semanaAtual.cumpridos, 0)} de ${contar(d.semanaAtual.itens, 'item', 'itens')} até agora`
              : 'Sem programação nesta semana'}
          </span>
        </Indicador>
        <Indicador rotulo="Vieram da semana anterior" valor={formatNumber(trazidos, 0)}>
          <span>itens nas semanas fechadas</span>
        </Indicador>
        <Indicador
          rotulo="Não cumpridos"
          valor={formatNumber(naoCumpridos, 0)}
          tom={naoCumpridos ? 'warn' : 'neutro'}
        >
          <span>passam para a semana seguinte</span>
        </Indicador>
      </FaixaIndicadores>

      <Secao
        titulo="Cumprido por semana"
        nota="cada semana conta o que programou, inclusive o que veio da anterior"
        acoes={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigateActiveTab('/planejamento/rotinas/programacao')}
          >
            <CalendarRange size={12} /> Abrir a programação
          </Button>
        }
      >
        <GraficoSemanas semanas={d.semanas} altura={240} />
      </Secao>

      <Secao titulo="Semanas" semRecuo>
        {d.semanas.length ? (
          <Tabela rotulo="Programação por semana" minimo="min-w-[860px]">
            <thead className={CABECALHO}>
              <tr>
                <th className={CAB}>Semana</th>
                <th className={CAB}>Situação</th>
                <th className={CAB_NUM}>Itens</th>
                <th className={CAB_NUM}>Cumpridos</th>
                <th className={CAB_NUM}>Cumprido</th>
                <th className={CAB_NUM}>Vieram da anterior</th>
                <th className={CAB_NUM}>Não cumpridos</th>
                <th className={CAB_NUM}>Extensão feita</th>
              </tr>
            </thead>
            <tbody>
              {[...d.semanas].reverse().map((s) => (
                <tr key={s.inicio} className={LINHA}>
                  <td className={CEL}>{dataBR(s.inicio)}</td>
                  <td className={CEL}>
                    <Badge variant={s.momento === 'em_andamento' ? 'accent' : 'outline'}>
                      {MOMENTO[s.momento]}
                    </Badge>
                  </td>
                  <td className={CEL_NUM}>{formatNumber(s.itens, 0)}</td>
                  <td className={CEL_NUM}>{formatNumber(s.cumpridos, 0)}</td>
                  <td className={CEL_NUM}>{pct(s.atendimento)}</td>
                  <td className={CEL_NUM}>{formatNumber(s.trazidos, 0)}</td>
                  <td className={CEL_NUM}>
                    {s.momento === 'fechada' ? formatNumber(s.naoCumpridos, 0) : '—'}
                  </td>
                  <td className={CEL_NUM}>
                    {s.extensaoProgramadaM
                      ? `${fmtKm(s.extensaoExecutadaM / 1000, 2)} de ${fmtKm(s.extensaoProgramadaM / 1000, 2)}`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        ) : (
          <p className="px-4 pb-4 text-sm text-text-muted">Sem programação no período.</p>
        )}
      </Secao>

      <Secao
        titulo="Por equipe"
        nota={`semanas fechadas, da que menos cumpriu para a que mais cumpriu${semEquipe ? `; ${contar(semEquipe, 'item sem equipe fica', 'itens sem equipe ficam')} de fora` : ''}`}
        semRecuo
      >
        {porEquipe.length ? (
          <Tabela rotulo="Programação por equipe" minimo="min-w-[640px]">
            <thead className={CABECALHO}>
              <tr>
                <th className={CAB}>Equipe</th>
                <th className={CAB}>Tipo</th>
                <th className={CAB_NUM}>Itens</th>
                <th className={CAB_NUM}>Cumpridos</th>
                <th className={CAB_NUM}>Cumprido</th>
                <th className={CAB_NUM}>Vieram da anterior</th>
              </tr>
            </thead>
            <tbody>
              {porEquipe.map((e) => (
                <tr key={e.id} className={LINHA}>
                  <td className={CEL}>{d.nomes.equipe(e.id)}</td>
                  <td className={CEL}>
                    {d.nomes.tipo(d.nomes.equipeCadastro(e.id)?.frente_id ?? null)}
                  </td>
                  <td className={CEL_NUM}>{formatNumber(e.itens, 0)}</td>
                  <td className={CEL_NUM}>{formatNumber(e.cumpridos, 0)}</td>
                  <td className={CEL_NUM}>{pct(e.atendimento)}</td>
                  <td className={CEL_NUM}>{formatNumber(e.trazidos, 0)}</td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        ) : (
          <p className="px-4 pb-4 text-sm text-text-muted">
            Nenhuma semana fechada com item de equipe.
          </p>
        )}
      </Secao>
    </div>
  )
}
