/**
 * A lista ao lado do mapa da página Posições, em três abas: os aparelhos (com há quanto tempo cada um deu sinal), os
 * itens de demanda (pelo estado no instante) e os trechos programados da semana (com o avanço no instante). Escolher
 * uma linha leva o mapa até o item; escolher no mapa traz a linha para a vista.
 */
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Vazio } from '@/components/ui/estado'
import { BarraAvanco } from '@/components/ui/indicador'
import { Segmentado } from '@/components/ui/segmentado'
import {
  COR_TRECHO_FEITO,
  COR_TRECHO_PREVISTO,
  corDaDemanda,
  type EstadoDemandaMapa
} from '@/lib/leaflet/marcador-posicoes'
import { cn } from '@/lib/utils'
import {
  SEM_SINAL_S,
  avancoDoTrecho,
  dataHoraDoInstante,
  estadoDaDemanda,
  haQuanto,
  kmTexto,
  trechoVigenteEm,
  type MapaPosicoes as Dados
} from '../calculo'
import { posicaoDoAparelho, rotuloDoEstado, textoDoTrecho, tituloDaDemanda } from '../textos'
import type { SelecaoPosicoes } from './MapaPosicoes'

export type AbaLista = 'equipes' | 'demandas' | 'programacao'

const ORDEM_ESTADO: EstadoDemandaMapa[] = ['vencida', 'aberta', 'em_atendimento', 'atendida']

const VARIANTE: Record<EstadoDemandaMapa, 'danger' | 'warn' | 'accent' | 'success'> = {
  vencida: 'danger',
  aberta: 'warn',
  em_atendimento: 'accent',
  atendida: 'success'
}

function Linha({
  escolhida,
  aoEscolher,
  desbotada,
  children
}: {
  escolhida: boolean
  aoEscolher: () => void
  desbotada?: boolean
  children: ReactNode
}): ReactNode {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (escolhida) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [escolhida])
  return (
    <li>
      <button
        ref={ref}
        type="button"
        aria-current={escolhida ? 'true' : undefined}
        onClick={aoEscolher}
        className={cn(
          'flex w-full min-w-0 flex-col gap-0.5 border-b border-border px-3 py-2 text-left text-sm',
          'hover:bg-bg-hover focus-visible:bg-bg-hover focus-visible:outline-none',
          escolhida && 'bg-bg-active shadow-[inset_0_0_0_1px_var(--accent-line)]',
          desbotada && 'text-text-muted'
        )}
      >
        {children}
      </button>
    </li>
  )
}

export function ListaPosicoes({
  dados,
  instante,
  aoVivo,
  cores,
  selecao,
  aoSelecionar,
  aba,
  aoMudarAba
}: {
  dados: Dados
  instante: number
  aoVivo: boolean
  cores: Map<string, string>
  selecao: SelecaoPosicoes
  aoSelecionar: (s: NonNullable<SelecaoPosicoes>) => void
  aba: AbaLista
  aoMudarAba: (a: AbaLista) => void
}): ReactNode {
  const demandas = useMemo(
    () =>
      dados.demandas
        .map((d) => ({ d, estado: estadoDaDemanda(d, instante) }))
        .filter(
          (x): x is { d: (typeof x)['d']; estado: EstadoDemandaMapa } => x.estado !== 'futura'
        )
        .sort(
          (a, b) =>
            ORDEM_ESTADO.indexOf(a.estado) - ORDEM_ESTADO.indexOf(b.estado) ||
            (a.d.prazo ?? Infinity) - (b.d.prazo ?? Infinity)
        ),
    [dados.demandas, instante]
  )
  const trechos = useMemo(
    () =>
      dados.programacao
        .filter((p) => trechoVigenteEm(p, instante))
        .map((p) => ({ p, av: avancoDoTrecho(p, instante) })),
    [dados.programacao, instante]
  )
  const escolhida = (tipo: NonNullable<SelecaoPosicoes>['tipo'], id: string): boolean =>
    selecao?.tipo === tipo && selecao.id === id

  return (
    <aside
      aria-label="Equipes, demandas e programação"
      className="flex max-h-[45%] min-h-0 shrink-0 flex-col border-t border-border bg-bg-panel lg:max-h-none lg:w-[22rem] lg:border-l lg:border-t-0"
    >
      <div className="shrink-0 border-b border-border p-2">
        <Segmentado
          rotulo="O que listar"
          tamanho="sm"
          className="flex w-full [&>button]:flex-1"
          valor={aba}
          aoMudar={aoMudarAba}
          opcoes={[
            { valor: 'equipes', rotulo: `Equipes · ${dados.aparelhos.length}` },
            { valor: 'demandas', rotulo: `Demandas · ${demandas.length}` },
            { valor: 'programacao', rotulo: `Programação · ${trechos.length}` }
          ]}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {aba === 'equipes' ? (
          dados.aparelhos.length ? (
            <ul>
              {dados.aparelhos.map((a) => {
                const p = posicaoDoAparelho(a, instante, aoVivo, dados.agora)
                const semSinal = !p || p.idade > SEM_SINAL_S
                return (
                  <Linha
                    key={a.id}
                    escolhida={escolhida('aparelho', a.id)}
                    aoEscolher={() => aoSelecionar({ tipo: 'aparelho', id: a.id })}
                    desbotada={!p}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className={cn('h-3 w-3 shrink-0 rounded-full', semSinal && 'opacity-40')}
                        style={{ background: cores.get(a.id) }}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium text-text">
                        {a.nome}
                      </span>
                      <span
                        className={cn('shrink-0 text-xs', semSinal ? 'text-warn' : 'text-success')}
                      >
                        {!p
                          ? 'sem posição'
                          : semSinal
                            ? `sem sinal ${haQuanto(p.idade)}`
                            : haQuanto(p.idade)}
                      </span>
                    </span>
                    <span className="pl-5 text-xs text-text-muted">
                      {a.tipo === 'equipe'
                        ? 'Equipe'
                        : a.tipo === 'encarregado'
                          ? 'Encarregado'
                          : 'Usuário'}
                      {p
                        ? ` · ${dataHoraDoInstante((aoVivo ? dados.agora : instante) - p.idade)}`
                        : ''}
                    </span>
                  </Linha>
                )
              })}
            </ul>
          ) : (
            <Vazio className="m-3">
              Nenhum aparelho enviou posição neste período. O app registra a posição enquanto está
              aberto na tela.
            </Vazio>
          )
        ) : aba === 'demandas' ? (
          demandas.length ? (
            <ul>
              {demandas.map(({ d, estado }) => (
                <Linha
                  key={d.id}
                  escolhida={escolhida('demanda', d.id)}
                  aoEscolher={() => aoSelecionar({ tipo: 'demanda', id: d.id })}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium text-text">
                      {tituloDaDemanda(d)}
                    </span>
                    <Badge variant={VARIANTE[estado]}>{rotuloDoEstado(estado)}</Badge>
                  </span>
                  <span className="truncate text-text">
                    {d.titulo ?? d.servico ?? 'Sem descrição'}
                  </span>
                  <span className="truncate text-xs text-text-muted">
                    {[d.trecho, kmTexto(d.km_ini, d.km_fim), d.lados].filter(Boolean).join(' · ') ||
                      'Sem lugar no mapa'}
                  </span>
                  <span className="truncate text-xs text-text-muted">
                    {d.equipe ?? 'Sem equipe'}
                    {estado === 'atendida' && d.atendido != null
                      ? ` · atendida ${dataHoraDoInstante(d.atendido)}`
                      : d.prazo != null
                        ? ` · prazo ${dataHoraDoInstante(d.prazo)}`
                        : ''}
                  </span>
                </Linha>
              ))}
            </ul>
          ) : (
            <Vazio className="m-3">Nenhuma demanda em aberto ou atendida neste período.</Vazio>
          )
        ) : trechos.length ? (
          <ul>
            {trechos.map(({ p, av }) => {
              const [onde, quem, quanto] = textoDoTrecho(p, av.executado, av.percentual)
              return (
                <Linha
                  key={p.id}
                  escolhida={escolhida('trecho', p.id)}
                  aoEscolher={() => aoSelecionar({ tipo: 'trecho', id: p.id })}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium text-text">
                      {p.servico ?? 'Sem serviço'}
                    </span>
                    {av.concluido ? <Badge variant="success">Concluído</Badge> : null}
                  </span>
                  <span className="truncate text-xs text-text-muted">{onde}</span>
                  <span className="truncate text-xs text-text-muted">{quem}</span>
                  <span className="flex items-center gap-2">
                    <BarraAvanco
                      valor={av.percentual / 100}
                      tom={av.concluido ? 'success' : 'accent'}
                      className="min-w-0 flex-1"
                    />
                    <span className="shrink-0 text-xs tabular-nums text-text">{quanto}</span>
                  </span>
                </Linha>
              )
            })}
          </ul>
        ) : (
          <Vazio className="m-3">
            Nenhum trecho programado nesta semana. Só a programação enviada às equipes aparece aqui.
          </Vazio>
        )}
      </div>

      <ul
        aria-label="Legenda do mapa"
        className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-xs text-text-muted"
      >
        {ORDEM_ESTADO.map((e) => (
          <li key={e} className="flex items-center gap-1">
            <span
              aria-hidden
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: corDaDemanda(e) }}
            />
            {rotuloDoEstado(e)}
          </li>
        ))}
        <li className="flex items-center gap-1">
          <span
            aria-hidden
            className="h-1 w-4 rounded"
            style={{ background: COR_TRECHO_PREVISTO }}
          />
          Programado
        </li>
        <li className="flex items-center gap-1">
          <span aria-hidden className="h-1 w-4 rounded" style={{ background: COR_TRECHO_FEITO }} />
          Feito
        </li>
      </ul>
    </aside>
  )
}
