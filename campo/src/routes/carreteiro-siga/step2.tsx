import { useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { Aviso, AvisoSimulacao } from '@/features/carreteiroSiga/Aviso'
import { dataBR } from '@/features/carreteiroSiga/carreteiroRegras'
import { salvarFichaCarreteiroSiga } from '@/features/carreteiroSiga/carreteiroSigaRepo'
import {
  dadosDaFicha,
  errosDaFicha,
  quantidadeDaViagem,
  totalProducao,
  totalValor,
  totalVolume,
  useCarreteiroSigaStore,
  viagemProducao,
} from '@/features/carreteiroSiga/carreteiroSigaStore'
import { useModoCarreteiro } from '@/features/carreteiroSiga/useCatalogoCarreteiro'
import { usePrecheckCarreteiro } from '@/features/carreteiroSiga/usePrecheckCarreteiro'
import { cn } from '@/lib/cn'
import { formatNumero } from '@/lib/datas'
import { contar } from '@/lib/texto'

/**
 * Passo 3 de 3: revisar e salvar.
 *  - todas as viagens passam pelas regras do SIGA; com erro, a tela lista por viagem e não salva;
 *  - com rede, repete a conferência do cabeçalho (medição, transferência, retroativo, vigência): a situação pode
 *    ter mudado desde o passo 1. Sem rede, ou com o sinal fraco, vira aviso com o que o aparelho sabe, e a ficha
 *    pode ser salva: o servidor confere no envio;
 *  - salvar grava na fila e tenta enviar na hora. Depois de enviada, a ficha só muda no SIGA;
 *  - caminhão da frota própria: a conferência avisa se a parte diária do dia já foi lançada (as viagens entram
 *    nela) ou não (o servidor guarda a ficha até lá).
 */
export function CarreteiroSigaStep2Route() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const store = useCarreteiroSigaStore()
  const obraId = session?.obraAtualId ?? null
  const aberta = store.obraId != null && store.obraId === obraId
  const modo = useModoCarreteiro(aberta ? obraId : null)
  const precheck = usePrecheckCarreteiro(
    aberta ? obraId : null,
    store.obraSigaId,
    store.mveId,
    store.dt,
  )
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  // Depois de salvar a ficha é fechada ANTES de a navegação para a tela final acontecer: sem esta trava, os
  // desvios abaixo veriam a ficha vazia e mandariam o operador de volta à lista, como se nada tivesse sido salvo.
  const salvou = useRef(false)

  if (!authed) return <Navigate to="/login" replace />
  if (salvou.current) return null
  if (!aberta) return <Navigate to="/carreteiro-siga" replace />
  if (store.viagens.length === 0) return <Navigate to="/carreteiro-siga/step1" replace />

  const errosFicha = errosDaFicha(store)
  const bloqueado = precheck.status === 'bloqueado'
  const valor = totalValor(store)
  const motivoSemSalvar = bloqueado
    ? 'O SIGA não aceita esta ficha'
    : errosFicha.length > 0
      ? 'Corrija as viagens com erro antes de salvar'
      : undefined

  async function salvar() {
    if (errosFicha.length > 0 || bloqueado) return
    setSalvando(true)
    setErro(null)
    try {
      const ficha = dadosDaFicha(store)
      const { pushResult } = await salvarFichaCarreteiroSiga(ficha)
      salvou.current = true
      navigate('/carreteiro-siga/success', {
        replace: true,
        state: { fichaId: ficha.id, viagens: ficha.viagens.length, pushResult },
      })
      store.reset()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar a ficha. Tente de novo.')
    } finally {
      setSalvando(false)
    }
  }

  const d = store.defaults
  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/carreteiro-siga/step1')}
            aria-label="Voltar para as viagens"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Revisar ficha</h1>
            <p className="truncate text-xs text-on-surface-dim">Passo 3 de 3 · conferir e salvar</p>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-3 p-4">
        {modo === 'simulacao' && <AvisoSimulacao />}

        {/* Bloqueios e erros primeiro: são o motivo de não poder salvar */}
        {precheck.status === 'loading' && (
          <p className="inline-flex items-center gap-2 text-xs text-on-surface-dim">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Conferindo as regras do SIGA…
          </p>
        )}
        {precheck.bloqueios.length > 0 && (
          <Aviso tom="bad" titulo="O SIGA não aceita esta ficha">
            <ul className="list-disc space-y-0.5 pl-5">
              {precheck.bloqueios.map((b) => (
                <li key={b.code}>{b.message}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {errosFicha.length > 0 && (
          <Aviso tom="bad" titulo="Corrija antes de salvar">
            <ul className="list-disc space-y-0.5 pl-5">
              {errosFicha.flatMap((f) =>
                f.erros.map((e) => (
                  <li key={`${f.viagemId}-${e.campo}-${e.mensagem}`}>
                    Viagem {f.indice + 1}: {e.mensagem}
                  </li>
                )),
              )}
            </ul>
          </Aviso>
        )}
        {precheck.avisos.length > 0 && (
          <Aviso tom="warn" titulo="Avisos">
            <ul className="space-y-0.5">
              {precheck.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {precheck.message && <p className="text-xs text-warn">{precheck.message}</p>}

        <dl className="card-surface-variant grid grid-cols-2 gap-3 px-4 py-3 text-center">
          <Total rotulo="Viagens" valor={String(store.viagens.length)} />
          <Total rotulo="Quantidade" valor={formatNumero(totalVolume(store), 2)} />
          <Total rotulo="Produção" valor={formatNumero(totalProducao(store), 2)} />
          <Total
            rotulo="Valor estimado"
            valor={
              valor == null
                ? '—'
                : valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
            }
          />
        </dl>

        <section className="card-surface px-4 py-3">
          <h2 className="rotulo text-accent">Ficha</h2>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-on-surface">
            <Linha rotulo="Tipo" valor={store.tipo === 'R' ? 'Rodoviária' : 'Urbana'} />
            <Linha rotulo="Data" valor={dataBR(store.dt)} />
            <Linha rotulo="Obra" valor={store.obraSigaNome} />
            <Linha
              rotulo="Chefe de equipe"
              valor={store.chefeEquipeNome ?? 'definido pelo servidor no envio'}
            />
            <Linha
              rotulo="Caminhão"
              valor={[store.mvePrefixo, store.mvePlaca].filter(Boolean).join(' · ')}
            />
            {store.mveProprio ? (
              <>
                <Linha rotulo="Frota" valor="Própria: as viagens entram na parte diária do dia" />
                <Linha rotulo="Nº da ficha" valor="Dado pelo servidor" />
              </>
            ) : (
              store.tipo === 'R' &&
              (store.kmInicial != null || store.kmFinal != null) && (
                <Linha
                  rotulo="KM inicial → final"
                  valor={`${store.kmInicial ?? '—'} → ${store.kmFinal ?? '—'}`}
                />
              )
            )}
          </dl>
        </section>

        {/* O que vale para todas as viagens */}
        <section className="card-surface px-4 py-3">
          <h2 className="rotulo text-accent">Padrão do dia</h2>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-on-surface">
            <Linha rotulo="Serviço" valor={d.servico?.nome ?? ''} />
            {d.servico?.material && (
              <Linha
                rotulo="Material"
                valor={`${d.servico.material}${d.servico.unidade ? ` (${d.servico.unidade})` : ''}`}
              />
            )}
            <Linha rotulo="Origem" valor={d.localCargaNome ?? ''} />
            <Linha rotulo="Destino padrão" valor={d.localDescargaNome ?? ''} />
            {d.cargaDtFixo != null && (
              <Linha rotulo="DT fixo (km)" valor={formatNumero(d.cargaDtFixo, 4)} />
            )}
            {store.tipo === 'R' && d.cargaEstacaOrigem && (
              <Linha rotulo="Estaca de origem" valor={d.cargaEstacaOrigem} />
            )}
            <Linha
              rotulo="Com NF"
              valor={store.fichaConcreto === 'S' ? 'Sim (todas as viagens)' : 'Não'}
            />
            {store.fichaConcreto === 'N' && d.equipCargaNome && (
              <Linha rotulo="Equipamento de carga" valor={d.equipCargaNome} />
            )}
          </dl>
        </section>

        <section>
          <h2 className="rotulo mb-2">Viagens</h2>
          <ul className="space-y-2">
            {store.viagens.map((v, i) => {
              const comErro = errosFicha.some((f) => f.viagemId === v.id)
              const quantidade = quantidadeDaViagem(v)
              return (
                <li
                  key={v.id}
                  className={cn(
                    'card-surface-variant flex items-center gap-3 px-4 py-3',
                    comErro && 'border-bad/60',
                  )}
                >
                  {comErro ? (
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
                    <p className="tabular truncate text-sm text-on-surface">
                      #{i + 1} · {v.cargaHora ?? '—'} → {v.descargaHora ?? '—'}
                      {store.tipo === 'R' && v.descargaEstacaDescarga
                        ? ` · est. ${v.descargaEstacaDescarga}`
                        : ''}
                    </p>
                    <p className="tabular mt-0.5 truncate text-xs text-on-surface-dim">
                      {quantidade != null ? `${formatNumero(quantidade, 2)} · ` : ''}
                      produção {formatNumero(viagemProducao(store, v), 2)}
                      {v.nf ? ` · NF ${v.nf}` : ''}
                      {v.equipCargaId != null
                        ? ` · carga: ${v.equipCargaNome ?? `equipamento ${v.equipCargaId}`}`
                        : ''}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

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
          disabled={salvando || errosFicha.length > 0 || bloqueado}
          title={motivoSemSalvar}
          onClick={() => void salvar()}
          className="w-full"
        >
          {salvando
            ? 'Salvando…'
            : `Salvar ficha (${contar(store.viagens.length, 'viagem', 'viagens')})`}
        </Button>
      </div>
    </main>
  )
}

function Total({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <dt className="rotulo">{rotulo}</dt>
      <dd className="tabular mt-0.5 text-xl font-semibold text-accent">{valor}</dd>
    </div>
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
