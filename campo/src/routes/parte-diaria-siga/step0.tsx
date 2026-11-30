import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PickerField } from '@/features/common/fields'
import { focarPrimeiroInvalido } from '@/features/common/useFolha'
import { quandoGuardado } from '@/core/offline/pacotes'
import { Aviso } from '@/features/carreteiroSiga/Aviso'
import { dataBR, datasPermitidas, hojeSP } from '@/features/parteDiariaSiga/parteDiariaRegras'
import {
  bloqueiosDoContexto,
  contextoEpp,
  contextoMve,
  formularioMedicao,
  horimetroInicial,
  modoDia,
  rotuloMve,
  useParteDiariaSigaStore,
} from '@/features/parteDiariaSiga/parteDiariaSigaStore'
import type { MveParte } from '@/features/parteDiariaSiga/tipos'
import {
  useContextoDoLancamento,
  useMvesParteDiaria,
} from '@/features/parteDiariaSiga/useParteDiariaSiga'
import { cn } from '@/lib/cn'
import { formatNumero } from '@/lib/datas'
import { contar } from '@/lib/texto'

const reais = (n: number): string =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// O aviso de simulação do servidor repete o que as telas do módulo já dizem.
const AVISO_DE_SIMULACAO = /^obra em simula/i

const ORDEM_DO_TIPO = { 'M+C': 0, M: 1, E: 2 } as const

function situacaoNoMes(m: MveParte): string {
  if (m.medicaoGerada) return 'medição do mês gerada'
  return m.qtdMovimentacao > 0
    ? `${contar(m.qtdMovimentacao, 'lançamento', 'lançamentos')} no mês`
    : 'sem lançamento no mês'
}

/**
 * Passo 1 de 3: a data e o equipamento.
 *
 *  - a data é a de hoje ou a de ontem (o app lança os dois dias); o período de equipamento de pequeno porte tem
 *    sempre o dia de hoje como referência;
 *  - os equipamentos são os que o SIGA libera para o usuário: máquina e veículo, lançados por dia com horímetro ou
 *    odômetro, e equipamento de pequeno porte, lançado por período. A lista é a do pacote guardado no aparelho
 *    (`core/offline`): abre igual com rede e sem ela, hoje e na virada do mês;
 *  - com o equipamento escolhido, o contexto (contrato, transferência, medição gerada, situação do dia, horímetro
 *    inicial) é montado no aparelho e, com rede, conferido no servidor. Bloqueio do SIGA trava aqui, com a
 *    mensagem de lá. Sem rede vale o do aparelho, com aviso: o servidor confere no envio.
 */
export function ParteDiariaSigaStep0Route() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const store = useParteDiariaSigaStore()
  const setDt = useParteDiariaSigaStore((s) => s.setDt)
  const obraId = session?.obraAtualId ?? null
  const aberta = store.obraId != null && store.obraId === obraId

  const [picker, setPicker] = useState(false)
  const [tentou, setTentou] = useState(false)
  const corpoRef = useRef<HTMLDivElement>(null)

  // Data que não vale mais (rascunho de dias atrás) volta para hoje; o EPP é por período: a referência é hoje.
  const hoje = hojeSP()
  useEffect(() => {
    if (!aberta) return
    const vale =
      store.modulo === 'EPP' ? store.dt === hoje : datasPermitidas(hoje).includes(store.dt)
    if (!vale) setDt(hoje)
  }, [aberta, store.modulo, store.dt, hoje, setDt])

  const mves = useMvesParteDiaria(aberta ? obraId : null)
  const ctx = useContextoDoLancamento(aberta)

  const itens = useMemo(
    () =>
      [...mves.items].sort(
        (a, b) =>
          ORDEM_DO_TIPO[a.tipo] - ORDEM_DO_TIPO[b.tipo] ||
          (a.prefixo ?? '').localeCompare(b.prefixo ?? ''),
      ),
    [mves.items],
  )

  if (!authed) return <Navigate to="/login" replace />
  if (!aberta) return <Navigate to="/parte-diaria-siga" replace />

  const epp = store.modulo === 'EPP'
  const cMve = contextoMve(store)
  const cEpp = contextoEpp(store)
  const conferindo = store.mveId != null && ctx.status === 'loading'
  // bloqueios só do contexto que acabou de chegar (ou do guardado): enquanto confere, a tela espera
  const bloqueios = conferindo ? [] : bloqueiosDoContexto(store)
  const avisos = (store.contexto?.avisos ?? []).filter((a) => !AVISO_DE_SIMULACAO.test(a))
  const travado = bloqueios.length > 0 || ctx.recusa != null || mves.recusa != null
  const temLancado = store.linhas.length > 0

  /** Trocar a data ou o equipamento recomeça as linhas (o horímetro e o dia são deles): confirma se há linhas. */
  function podeTrocar(oQue: string): boolean {
    const n = store.linhas.length
    return (
      !temLancado ||
      window.confirm(
        `Trocar ${oQue} apaga ${n === 1 ? 'a linha lançada' : `as ${n} linhas lançadas`}. Trocar mesmo assim?`,
      )
    )
  }

  function escolherData(d: string) {
    if (d === store.dt || !podeTrocar('a data')) return
    setDt(d)
  }

  function escolherEquipamento(m: MveParte) {
    setPicker(false)
    if (m.id === store.mveId) return
    if (!podeTrocar('o equipamento')) return
    store.setMve(m)
  }

  function continuar() {
    if (store.mveId == null) {
      flushSync(() => setTentou(true))
      return focarPrimeiroInvalido(corpoRef.current)
    }
    navigate('/parte-diaria-siga/step1')
  }

  const semLista = !mves.loading && !mves.tem
  const semAsListas = mves.listas.baixando
    ? 'Baixando as listas do SIGA…'
    : 'As listas do SIGA desta obra ainda não estão no aparelho. Conecte-se à internet para baixá-las.'
  // lista de outro dia: a tela diz de quando é (o SIGA confere no envio)
  const listaDe =
    mves.tem && !mves.listas.deHoje && mves.listas.guardadoEm != null
      ? `Lista de equipamentos guardada em ${quandoGuardado(mves.listas.guardadoEm)}.`
      : null
  // quem vê a empresa inteira no SIGA (administrador): a lista traz só o que tem obra a lançar nesta obra
  const foraDaLista =
    mves.foraDoProjeto > 0
      ? `${contar(mves.foraDoProjeto, 'equipamento do SIGA não aparece', 'equipamentos do SIGA não aparecem')} aqui: ${mves.foraDoProjeto === 1 ? 'está' : 'estão'} com chefe de equipe que não tem o projeto desta obra.`
      : null
  const inicio = horimetroInicial(store)

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/parte-diaria-siga')}
            aria-label="Voltar para as partes diárias"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Parte diária</h1>
            <p className="truncate text-xs text-on-surface-dim">
              Passo 1 de 3 · data e equipamento · {store.obraCodigo || '—'}
            </p>
          </div>
        </div>
      </header>

      <div ref={corpoRef} className="mx-auto w-full max-w-2xl flex-1 space-y-3 p-4">
        {store.rejeicao && (
          <Aviso tom="bad" titulo="Recusada pelo servidor">
            <p>{store.rejeicao.message}</p>
            <p className="mt-1 text-xs text-on-surface-dim">Corrija e salve de novo.</p>
          </Aviso>
        )}

        <div role="group" aria-label="Data do lançamento">
          <p className="rotulo">Data do lançamento</p>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {[hoje, datasPermitidas(hoje)[0]!].map((d) => {
              const ativa = store.dt === d
              const soHoje = epp && d !== hoje
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={ativa}
                  disabled={soHoje}
                  title={soHoje ? 'Equipamento de pequeno porte é lançado por período' : undefined}
                  onClick={() => escolherData(d)}
                  className={cn(
                    'min-h-touch rounded-md border px-3 py-2 text-left',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                    ativa
                      ? 'border-accent bg-accent/10 text-on-surface'
                      : 'border-border-strong bg-bg-panel text-on-surface-dim',
                  )}
                >
                  <span className="block text-sm font-semibold">
                    {d === hoje ? 'Hoje' : 'Ontem'}
                  </span>
                  <span className="tabular block text-xs">{dataBR(d)}</span>
                </button>
              )
            })}
          </div>
          <p className="mt-1 text-xs text-on-surface-dim">
            {epp
              ? 'Equipamento de pequeno porte é lançado por período: as datas são escolhidas no próximo passo.'
              : 'O app lança o dia de hoje e o dia anterior.'}
          </p>
        </div>

        <PickerField
          label="Equipamento *"
          value={store.mveId != null ? rotuloMve(store) : 'Selecionar…'}
          onClick={() => setPicker(true)}
          empty={store.mveId == null}
          erro={tentou && store.mveId == null ? 'Escolha o equipamento para continuar.' : null}
          hint={
            store.mveId != null
              ? epp
                ? 'Equipamento de pequeno porte: lançado por período'
                : 'Máquina ou veículo: lançado por dia, com horímetro ou odômetro'
              : mves.loading
                ? 'Lendo os equipamentos…'
                : undefined
          }
        />
        {mves.recusa && (
          <Aviso tom="bad" titulo="O SIGA não liberou a Parte Diária">
            <p>{mves.recusa}</p>
          </Aviso>
        )}
        {listaDe && !mves.recusa && (
          <p className="text-xs text-warn">{listaDe} O SIGA confere tudo no envio.</p>
        )}
        {semLista && !mves.recusa && <p className="text-xs text-warn">{semAsListas}</p>}

        {/* Conferência do SIGA para o equipamento escolhido, na data */}
        {conferindo && (
          <p className="inline-flex items-center gap-2 text-xs text-on-surface-dim">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Conferindo as regras do SIGA…
          </p>
        )}
        {store.mveId != null && ctx.recusa && (
          <Aviso tom="bad" titulo="O SIGA não aceita este lançamento">
            <p>{ctx.recusa.message}</p>
          </Aviso>
        )}
        {store.mveId != null && bloqueios.length > 0 && (
          <Aviso tom="bad" titulo="O SIGA não aceita este lançamento">
            <ul className={cn('space-y-0.5', bloqueios.length > 1 && 'list-disc pl-5')}>
              {bloqueios.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {store.mveId != null && !conferindo && avisos.length > 0 && (
          <Aviso tom="warn">
            <ul className="space-y-0.5">
              {avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {store.mveId != null && !conferindo && ctx.conferindo && (
          <p className="inline-flex items-center gap-2 text-xs text-on-surface-dim">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Conferindo com o SIGA…
          </p>
        )}
        {store.mveId != null && ctx.message && !ctx.recusa && (
          <div className="space-y-2">
            <p className="text-xs text-warn">{ctx.message}</p>
            <Button variant="outline" size="sm" onClick={ctx.recarregar}>
              Tentar de novo
            </Button>
          </div>
        )}

        {/* Máquina ou veículo: a situação do dia */}
        {!epp && store.mveId != null && !conferindo && bloqueios.length === 0 && !ctx.recusa && (
          <section className="card-surface px-4 py-3">
            <h2 className="rotulo text-accent">Situação do dia</h2>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-on-surface">
              <dt className="text-on-surface-dim">Dia</dt>
              <dd>
                {modoDia(store) === 'DIA_NOVO'
                  ? 'Ainda sem lançamento: a primeira linha é a principal'
                  : cMve && cMve.dia.linhasHoje.length > 0
                    ? `Já tem ${contar(cMve.dia.linhasHoje.length, 'linha', 'linhas')} no SIGA: as novas entram como frações`
                    : 'Já tem lançamento: as novas linhas entram como frações'}
              </dd>
              <dt className="text-on-surface-dim">
                {formularioMedicao(store) === 'P' ? 'Medição' : 'Início'}
              </dt>
              <dd className="tabular">
                {formularioMedicao(store) === 'P'
                  ? 'Contrato por produção'
                  : inicio != null
                    ? formatNumero(inicio, 0)
                    : 'O SIGA define no envio'}
              </dd>
            </dl>
          </section>
        )}

        {/* Pequeno porte: os períodos que o mês já tem */}
        {cEpp && !conferindo && (
          <section className="card-surface px-4 py-3">
            <h2 className="rotulo text-accent">Períodos do mês</h2>
            {cEpp.linhasMes.length === 0 ? (
              <p className="mt-2 text-sm text-on-surface-dim">Nenhum período lançado neste mês.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {cEpp.linhasMes.map((l) => (
                  <li key={l.sigaEppId} className="flex justify-between gap-3">
                    <span className="tabular text-on-surface">
                      {dataBR(l.dtInicial)} a {dataBR(l.dtFinal)}
                    </span>
                    <span className="tabular truncate text-on-surface-dim">
                      {[l.obraCodigo, reais(l.valor)].filter(Boolean).join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="tabular mt-2 flex justify-between gap-3 border-t border-border pt-2 text-sm">
              <span className="text-on-surface-dim">Valor realizado no mês</span>
              <span className="text-on-surface">{reais(cEpp.valorRealizadoMes)}</span>
            </p>
          </section>
        )}
      </div>

      <div className="sticky bottom-0 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
        <Button
          variant="primary"
          size="lg"
          onClick={continuar}
          disabled={travado || conferindo}
          title={travado ? 'Resolva o aviso acima para continuar' : undefined}
          className="w-full"
        >
          {conferindo
            ? 'Conferindo as regras do SIGA…'
            : epp
              ? 'Continuar para o período'
              : 'Continuar para as linhas do dia'}
        </Button>
      </div>

      {picker && (
        <PickerSheet<MveParte>
          open
          title="Equipamento do mês"
          items={itens}
          label={(m) => m.prefixo ?? '(sem prefixo)'}
          sublabel={(m) =>
            [
              m.tipo === 'E' ? 'Pequeno porte (por período)' : 'Por horímetro',
              [m.marca, m.modelo].filter(Boolean).join(' '),
              situacaoNoMes(m),
            ]
              .filter(Boolean)
              .join(' · ')
          }
          onPick={escolherEquipamento}
          onDismiss={() => setPicker(false)}
          searchHint="Buscar por prefixo, marca ou modelo"
          emptyMessage={
            mves.loading
              ? 'Lendo os equipamentos…'
              : mves.recusa
                ? mves.recusa
                : !mves.tem
                  ? semAsListas
                  : (foraDaLista ??
                    'Nenhum equipamento com contrato vigente liberado para você neste mês.')
          }
          header={
            listaDe || foraDaLista ? (
              <div className="space-y-1 px-4 pb-2 text-xs">
                {listaDe && (
                  <p className="text-warn">
                    {listaDe} Contrato e bloqueios serão conferidos no envio.
                  </p>
                )}
                {foraDaLista && <p className="text-on-surface-dim">{foraDaLista}</p>}
              </div>
            ) : null
          }
        />
      )}
    </main>
  )
}
