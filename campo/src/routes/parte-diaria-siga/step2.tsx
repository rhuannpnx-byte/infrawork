import { useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { Aviso } from '@/features/carreteiroSiga/Aviso'
import { AvisoSimulacaoPD } from '@/features/parteDiariaSiga/avisos'
import { dataBR, diasInclusivos } from '@/features/parteDiariaSiga/parteDiariaRegras'
import { salvarParteDiariaSiga } from '@/features/parteDiariaSiga/parteDiariaSigaRepo'
import {
  bloqueiosDoContexto,
  dadosDoLancamento,
  diferencaLinha,
  errosDoLancamentoMve,
  errosEpp,
  formularioMedicao,
  horimetroInicial,
  iniciosDasLinhas,
  modoDia,
  papelDaLinha,
  previaValorEpp,
  rotuloMve,
  useParteDiariaSigaStore,
} from '@/features/parteDiariaSiga/parteDiariaSigaStore'
import {
  useContextoDoLancamento,
  useModoParteDiaria,
} from '@/features/parteDiariaSiga/useParteDiariaSiga'
import { cn } from '@/lib/cn'
import { formatNumero } from '@/lib/datas'
import { contar } from '@/lib/texto'

const reais = (n: number): string =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// O aviso de simulação do servidor repete o que as telas do módulo já dizem.
const AVISO_DE_SIMULACAO = /^obra em simula/i

/**
 * Passo 3 de 3: revisar e salvar.
 *  - com rede, busca o contexto de novo: o dia pode ter sido lançado no SIGA ou o horímetro pode ter mudado desde o
 *    passo anterior. Se mudou, a tela avisa e as linhas são conferidas com o que vale agora. Sem rede, ou com o
 *    sinal fraco, vale o contexto montado no aparelho, com aviso (a conferência espera alguns segundos, não mais);
 *  - as linhas (ou o período) passam pelas regras do SIGA; com erro, a tela lista e não salva;
 *  - salvar grava na fila e tenta enviar na hora. Depois de enviada, a parte diária só muda no SIGA.
 */
export function ParteDiariaSigaStep2Route() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const store = useParteDiariaSigaStore()
  const obraId = session?.obraAtualId ?? null
  const aberta = store.obraId != null && store.obraId === obraId
  const modo = useModoParteDiaria(aberta ? obraId : null)
  // o que o operador viu ao chegar aqui, para avisar se o SIGA disser outra coisa
  const [antes] = useState(() => ({ inicio: horimetroInicial(store), modo: modoDia(store) }))
  const ctx = useContextoDoLancamento(aberta && store.mveId != null)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  // Depois de salvar o lançamento é fechado ANTES de a navegação para a tela final acontecer: sem esta trava, os
  // desvios abaixo veriam o lançamento vazio e mandariam o operador de volta à lista, como se nada tivesse sido salvo.
  const salvou = useRef(false)

  if (!authed) return <Navigate to="/login" replace />
  if (salvou.current) return null
  if (!aberta) return <Navigate to="/parte-diaria-siga" replace />
  if (store.mveId == null || store.modulo == null) {
    return <Navigate to="/parte-diaria-siga/step0" replace />
  }
  const mve = store.modulo === 'MVE'
  if (mve && store.linhas.length === 0) return <Navigate to="/parte-diaria-siga/step1" replace />

  // espera a conferência no servidor antes de salvar (ela tem prazo curto: sem resposta, segue com o do aparelho)
  const conferindo = ctx.status === 'loading' || ctx.conferindo
  const errosLinhas = mve ? errosDoLancamentoMve(store) : []
  const errosPeriodo = mve ? [] : errosEpp(store)
  const bloqueios = conferindo ? [] : bloqueiosDoContexto(store)
  const bloqueado = bloqueios.length > 0 || ctx.recusa != null
  const comErro = errosLinhas.length > 0 || errosPeriodo.length > 0
  const avisos = (store.contexto?.avisos ?? []).filter((a) => !AVISO_DE_SIMULACAO.test(a))
  const producao = formularioMedicao(store) === 'P'
  const casas = producao ? 2 : 0
  const inicios = iniciosDasLinhas(store)
  const previa = previaValorEpp(store)
  const confirmado = ctx.status === 'live'
  const mudouModo = mve && confirmado && antes.modo !== modoDia(store)
  const mudouInicio =
    mve && confirmado && antes.inicio != null && horimetroInicial(store) !== antes.inicio
  const motivoSemSalvar = conferindo
    ? 'Conferindo as regras do SIGA'
    : bloqueado
      ? 'O SIGA não aceita este lançamento'
      : comErro
        ? mve
          ? 'Corrija as linhas com erro antes de salvar'
          : 'Corrija o período antes de salvar'
        : undefined

  async function salvar() {
    if (comErro || bloqueado || conferindo) return
    setSalvando(true)
    setErro(null)
    try {
      const lancamento = dadosDoLancamento(store)
      const { pushResult } = await salvarParteDiariaSiga(lancamento)
      salvou.current = true
      navigate('/parte-diaria-siga/success', {
        replace: true,
        state: { id: lancamento.id, modulo: lancamento.modulo, pushResult },
      })
      store.reset()
    } catch (e) {
      setErro(
        e instanceof Error ? e.message : 'Não foi possível salvar a parte diária. Tente de novo.',
      )
    } finally {
      setSalvando(false)
    }
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/parte-diaria-siga/step1')}
            aria-label={mve ? 'Voltar para as linhas' : 'Voltar para o período'}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Revisar parte diária</h1>
            <p className="truncate text-xs text-on-surface-dim">Passo 3 de 3 · conferir e salvar</p>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-3 p-4">
        {modo === 'simulacao' && <AvisoSimulacaoPD />}

        {/* Bloqueios e erros primeiro: são o motivo de não poder salvar */}
        {conferindo && (
          <p className="inline-flex items-center gap-2 text-xs text-on-surface-dim">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Conferindo as regras do SIGA…
          </p>
        )}
        {ctx.recusa && (
          <Aviso tom="bad" titulo="O SIGA não aceita este lançamento">
            <p>{ctx.recusa.message}</p>
          </Aviso>
        )}
        {bloqueios.length > 0 && (
          <Aviso tom="bad" titulo="O SIGA não aceita este lançamento">
            <ul className={cn('space-y-0.5', bloqueios.length > 1 && 'list-disc pl-5')}>
              {bloqueios.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {(mudouModo || mudouInicio) && (
          <Aviso tom="warn" titulo="O dia mudou no SIGA">
            {mudouModo && (
              <p>
                {modoDia(store) === 'FRACOES'
                  ? 'Este dia já tem lançamento no SIGA: as linhas agora entram como frações.'
                  : 'Este dia não tem mais lançamento no SIGA: a primeira linha agora é a principal.'}
              </p>
            )}
            {mudouInicio && (
              <p>
                O início passou de {formatNumero(antes.inicio ?? 0, 0)} para{' '}
                {formatNumero(horimetroInicial(store) ?? 0, 0)}.
              </p>
            )}
            <p className="mt-1 text-xs text-on-surface-dim">Confira as linhas antes de salvar.</p>
          </Aviso>
        )}
        {errosLinhas.length > 0 && (
          <Aviso tom="bad" titulo="Corrija antes de salvar">
            <ul className="list-disc space-y-0.5 pl-5">
              {errosLinhas.map((f) => (
                <li key={f.linhaId}>
                  Linha {f.indice + 1}: {[...new Set(f.erros.map((e) => e.mensagem))].join(' · ')}
                </li>
              ))}
            </ul>
          </Aviso>
        )}
        {errosPeriodo.length > 0 && (
          <Aviso tom="bad" titulo="Corrija antes de salvar">
            <ul className="list-disc space-y-0.5 pl-5">
              {errosPeriodo.map((e) => (
                <li key={`${e.campo}-${e.mensagem}`}>{e.mensagem}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {!conferindo && avisos.length > 0 && (
          <Aviso tom="warn" titulo="Avisos">
            <ul className="space-y-0.5">
              {avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {ctx.message && !ctx.recusa && (
          <div className="space-y-2">
            <p className="text-xs text-warn">{ctx.message}</p>
            <Button variant="outline" size="sm" onClick={ctx.recarregar}>
              Tentar de novo
            </Button>
          </div>
        )}

        <section className="card-surface px-4 py-3">
          <h2 className="rotulo text-accent">Equipamento</h2>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-on-surface">
            <Linha rotulo="Equipamento" valor={rotuloMve(store)} />
            <Linha
              rotulo="Lançamento"
              valor={
                mve
                  ? 'Por dia, com horímetro ou odômetro'
                  : 'Por período (equipamento de pequeno porte)'
              }
            />
            {mve && <Linha rotulo="Data" valor={dataBR(store.dt)} />}
            {mve && (
              <Linha
                rotulo="Dia"
                valor={
                  modoDia(store) === 'DIA_NOVO'
                    ? 'Dia novo: a primeira linha é a principal'
                    : 'Frações de um dia que já tem lançamento'
                }
              />
            )}
            <Linha
              rotulo="Chefe de equipe"
              valor="Definido pelo SIGA (o do projeto da obra na data)"
            />
          </dl>
        </section>

        {mve ? (
          <section>
            <h2 className="rotulo mb-2">Linhas ({store.linhas.length})</h2>
            <ul className="space-y-2">
              {store.linhas.map((l, i) => {
                const errada = errosLinhas.some((f) => f.linhaId === l.id)
                const dif = diferencaLinha(store, i)
                return (
                  <li
                    key={l.id}
                    className={cn(
                      'card-surface-variant flex items-center gap-3 px-4 py-3',
                      errada && 'border-bad/60',
                    )}
                  >
                    {errada ? (
                      <AlertTriangle
                        className="h-5 w-5 flex-shrink-0 text-bad"
                        aria-label="Com erro"
                      />
                    ) : (
                      <CheckCircle2
                        className="h-5 w-5 flex-shrink-0 text-ok"
                        aria-label="Conferida"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      {/* a revisão mostra tudo: as frases quebram a linha em vez de cortar */}
                      <p className="break-words text-sm text-on-surface">
                        {papelDaLinha(store, i) === 'PRINCIPAL' ? 'Principal' : `Fração ${i + 1}`} ·{' '}
                        {l.servico?.nome ?? '—'}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-on-surface-dim">
                        {[l.obraNome, l.equipeNome, l.chapa ? `chapa ${l.chapa}` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {l.observacao && (
                        <p className="mt-0.5 break-words text-xs text-on-surface-dim">
                          Observação: {l.observacao}
                        </p>
                      )}
                      <p className="tabular mt-0.5 text-xs text-on-surface">
                        {producao
                          ? ''
                          : `${inicios[i] != null ? formatNumero(inicios[i]!, 0) : '?'} → `}
                        {l.medicaoTermino != null ? formatNumero(l.medicaoTermino, casas) : '—'}
                        {dif != null ? ` (diferença ${formatNumero(dif, casas)})` : ''} ·{' '}
                        {l.hInicio ?? '—'} → {l.hFim ?? '—'}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : (
          <section className="card-surface px-4 py-3">
            <h2 className="rotulo text-accent">Período</h2>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-on-surface">
              <Linha rotulo="Obra" valor={store.epp.obraNome} />
              <Linha rotulo="Serviço" valor={store.epp.servico?.nome ?? ''} />
              <Linha rotulo="De" valor={store.epp.dtInicial ? dataBR(store.epp.dtInicial) : ''} />
              <Linha rotulo="Até" valor={store.epp.dtFinal ? dataBR(store.epp.dtFinal) : ''} />
              {store.epp.dtInicial &&
                store.epp.dtFinal &&
                store.epp.dtInicial <= store.epp.dtFinal && (
                  <Linha
                    rotulo="Dias"
                    valor={String(diasInclusivos(store.epp.dtInicial, store.epp.dtFinal))}
                  />
                )}
              <Linha rotulo="Valor estimado" valor={previa ? reais(previa.valor) : ''} />
              {store.epp.observacao && <Linha rotulo="Observação" valor={store.epp.observacao} />}
            </dl>
          </section>
        )}

        {erro && (
          <p role="alert" className="text-sm text-bad">
            {erro}
          </p>
        )}
      </div>

      <div className="sticky bottom-0 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
        <Button
          variant="primary"
          size="lg"
          disabled={salvando || conferindo || comErro || bloqueado}
          title={motivoSemSalvar}
          onClick={() => void salvar()}
          className="w-full"
        >
          {salvando
            ? 'Salvando…'
            : conferindo
              ? 'Conferindo as regras do SIGA…'
              : mve
                ? `Salvar o dia (${contar(store.linhas.length, 'linha', 'linhas')})`
                : 'Salvar o período'}
        </Button>
      </div>
    </main>
  )
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <>
      <dt className="text-on-surface-dim">{rotulo}</dt>
      <dd className="min-w-0 break-words">{valor || '—'}</dd>
    </>
  )
}
