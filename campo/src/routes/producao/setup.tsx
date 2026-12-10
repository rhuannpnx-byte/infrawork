import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Navigate, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useSession, useIsAuthenticated } from '@/core/auth/SessionStore'
import { PickerSheet } from '@/features/common/PickerSheet'
import { focarPrimeiroInvalido } from '@/features/common/useFolha'
import { useCatalogo, useObra, useSessoesDaObra } from '@/core/db/daos'
import { cn } from '@/lib/cn'
import { formatBR, hojeLocal, ontemLocal } from '@/lib/datas'
import { contar } from '@/lib/texto'
import { useProducaoStore } from '@/features/producao/producaoStore'
import { loadSessionItensAsDrafts } from '@/features/producao/producaoRepo'
import {
  apontaEncarregado,
  encarregadoDaEquipe,
  equipamentosDaEquipe,
  equipesDoEncarregado,
  obraComOrganograma,
  resumoDaEquipe,
  temEquipesVinculadas,
  tipoDaEquipe,
  paraProducao,
} from '@/lib/equipes'
import {
  equipamentosDaObra,
  nomeDoContrato,
  nomeDoExecutor,
  obraComFrentes,
  rotuloDoEquipamento,
  servicosLancaveis,
} from '@/lib/frentes'
import type { EncarregadoDto, EquipamentoDto, EquipeDto, FrenteDto } from '@/types/dtos'
import { BannerDaDemanda } from '@/features/demandas/BannerDaDemanda'
import { BannerDaProgramacao } from '@/features/programacao/BannerDaProgramacao'

/**
 * Nova sessão de produção: a obra (escolhida no Home), o dia (hoje ou ontem), o encarregado e depois uma das equipes
 * dele. Encarregado e equipe valem para todos os lançamentos da sessão. Na obra que não aponta o encarregado (opção
 * de Equipes e encarregados, no web) a tela pede só a equipe, e o encarregado vem dela.
 *
 * Obra com frentes de serviço (a conserva): primeiro a frente. Na frente que lança por equipamento, o apontador
 * escolhe o equipamento pelo prefixo da frota (o apelido, "TP 03", vem embaixo) e a equipe vem dele (o encarregado, da equipe; na obra que aponta o
 * encarregado ele aparece preenchido e pode ser trocado). Na frente que lança por equipe, como na obra comum.
 *
 * Obra montada pelo organograma (encarregado ▸ equipes ▸ fiscais): a tela pede só a equipe (o login de uma equipe já
 * entra com ela). O tipo, o contrato e o encarregado vêm da equipe; no tipo que lança por equipamento, o equipamento é
 * um dos da equipe (vem sozinho quando ela tem um). A equipe sem tipo escolhe a frente, como antes.
 */
export function ProducaoSetupRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const store = useProducaoStore()
  const obra = useObra(session?.obraAtualId)
  const catalogo = useCatalogo(store.obraId)
  const sessoes = useSessoesDaObra(store.obraId)

  useEffect(() => {
    if (obra && store.obraId !== obra.id) store.setObra(obra.id, obra.codigo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obra?.id])

  const aponta = apontaEncarregado(catalogo)
  // a obra deixou de apontar o encarregado: o que ficou escolhido antes, sem equipe, sai da sessão
  useEffect(() => {
    if (!aponta && store.encarregadoId && !store.equipeId) store.setEncarregado(null, null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aponta, store.encarregadoId, store.equipeId])

  const [picker, setPicker] = useState<'frente' | 'equipamento' | 'encarregado' | 'equipe' | null>(
    null,
  )

  // organograma: o login de uma só equipe entra com ela
  const organograma = obraComOrganograma(catalogo)
  const equipesDoLogin = organograma ? paraProducao(catalogo, catalogo?.equipes ?? []) : []
  useEffect(() => {
    // (só com a tela montada: a função usa o que é calculado depois das saídas antecipadas)
    if (
      authed &&
      session?.obraAtualId &&
      organograma &&
      equipesDoLogin.length === 1 &&
      !store.equipeId
    )
      escolherEquipeOrganograma(equipesDoLogin[0]!)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organograma, equipesDoLogin.length, store.equipeId])
  const [abrindo, setAbrindo] = useState(false)
  const [tentou, setTentou] = useState(false)
  const corpoRef = useRef<HTMLDivElement>(null)

  if (!authed) return <Navigate to="/login" replace />
  if (!session?.obraAtualId) return <Navigate to="/" replace />

  const comFrentes = obraComFrentes(catalogo)
  const frentes = catalogo?.frentes ?? []
  const frente = frentes.find((f) => f.id === store.frenteId) ?? null
  const porEquipamento = comFrentes && frente?.executor === 'equipamento'
  const equipamentos = equipamentosDaObra(catalogo)
  const equipamento = equipamentos.find((e) => e.id === store.equipamentoId) ?? null
  // a equipe vem do equipamento (quando ele tem uma)
  const equipeDoEquipamento =
    porEquipamento && !!equipamento?.equipe_id && store.equipeId === equipamento.equipe_id

  const encarregados = paraProducao(catalogo, catalogo?.encarregados ?? [])
  const todasEquipes = paraProducao(catalogo, catalogo?.equipes ?? [])
  const exigeEncarregado = aponta && encarregados.length > 0
  const semEncarregado = exigeEncarregado && !store.encarregadoId
  const equipes = aponta ? equipesDoEncarregado(todasEquipes, store.encarregadoId) : todasEquipes
  const semFrente = comFrentes && !frente
  const semEquipamento = porEquipamento && !equipamento
  // organograma: a equipe vem primeiro; o tipo e os equipamentos vêm dela
  const semEquipe = organograma && !store.equipeId
  const tipoOrg = organograma ? tipoDaEquipe(catalogo, store.equipeId) : null
  const equipamentosOrg = organograma
    ? (() => {
        const daEquipe = equipamentosDaEquipe(catalogo, store.equipeId)
        return daEquipe.length ? daEquipe : equipamentos
      })()
    : equipamentos

  function escolherEquipeOrganograma(e: EquipeDto) {
    const tipo = tipoDaEquipe(catalogo, e.id)
    // o tipo da equipe é a frente da sessão (trocar de tipo recomeça o equipamento)
    if (tipo) store.setFrente(tipo.id, tipo.nome)
    store.setEquipe(e.id, e.nome)
    const enc = encarregadoDaEquipe(catalogo, e.id)
    store.setEncarregado(enc?.id ?? null, enc?.nome ?? null)
    const frenteDaSessao = tipo ?? frentes.find((f) => f.id === store.frenteId) ?? null
    if (frenteDaSessao?.executor === 'equipamento') {
      const daEquipe = equipamentosDaEquipe(catalogo, e.id)
      if (daEquipe.length === 1)
        store.setEquipamento(daEquipe[0]!.id, rotuloDoEquipamento(daEquipe[0]!))
      else if (store.equipamentoId && !daEquipe.some((x) => x.id === store.equipamentoId))
        store.setEquipamento(null, null)
    }
  }

  function escolherFrente(f: FrenteDto) {
    store.setFrente(f.id, f.nome)
    // a frente por equipe usa a escolha de sempre; a por equipamento recomeça pelo equipamento
    if (f.executor === 'equipamento') {
      store.setEquipe(null, null)
      if (!aponta) store.setEncarregado(null, null)
    }
  }

  function escolherEquipamento(e: EquipamentoDto) {
    store.setEquipamento(e.id, rotuloDoEquipamento(e))
    const equipe = e.equipe_id ? todasEquipes.find((q) => q.id === e.equipe_id) : null
    // a equipe e o encarregado vêm do equipamento; sem equipe nele, o apontador escolhe a equipe
    store.setEquipe(equipe?.id ?? null, equipe?.nome ?? null)
    const enc = equipe ? encarregadoDaEquipe(catalogo, equipe.id) : null
    if (enc || !aponta) store.setEncarregado(enc?.id ?? null, enc?.nome ?? null)
  }

  function escolherEncarregado(e: EncarregadoDto) {
    const id = e.id || null
    store.setEncarregado(id, id ? e.nome : null)
    // a equipe do equipamento fica: só o encarregado muda
    if (equipeDoEquipamento) return
    const lista = equipesDoEncarregado(todasEquipes, id)
    if (temEquipesVinculadas(todasEquipes, id) && lista.length === 1) {
      store.setEquipe(lista[0]!.id, lista[0]!.nome)
    } else if (store.equipeId && !lista.some((q) => q.id === store.equipeId)) {
      store.setEquipe(null, null)
    }
  }

  const existente =
    store.obraId != null
      ? (sessoes ?? []).find(
          (s) =>
            s.dt === store.dt &&
            (s.frenteId ?? null) === (comFrentes ? store.frenteId : null) &&
            (s.equipamentoId ?? null) === (porEquipamento ? store.equipamentoId : null) &&
            (s.encarregadoId ?? null) === store.encarregadoId &&
            (s.equipeId ?? null) === store.equipeId,
        )
      : undefined

  async function abrirExistente() {
    if (!existente) return
    setAbrindo(true)
    try {
      store.setItens(
        await loadSessionItensAsDrafts({
          obraId: existente.obraId,
          dt: existente.dt,
          encarregadoId: existente.encarregadoId,
          equipeId: existente.equipeId,
          frenteId: existente.frenteId,
          equipamentoId: existente.equipamentoId,
        }),
      )
      navigate('/producao/session')
    } catch (e) {
      window.alert(
        e instanceof Error ? e.message : 'Não foi possível abrir a sessão. Tente de novo.',
      )
    } finally {
      setAbrindo(false)
    }
  }

  function continuar() {
    if (
      organograma
        ? semEquipe || semFrente || semEquipamento
        : semFrente || semEquipamento || semEncarregado
    ) {
      flushSync(() => setTentou(true))
      return focarPrimeiroInvalido(corpoRef.current)
    }
    // obra comum: a sessão não leva frente nem equipamento (um rascunho de outra tela não pode deixar)
    if (!comFrentes && (store.frenteId || store.equipamentoId)) store.setFrente(null, null)
    if (!porEquipamento && store.equipamentoId) store.setEquipamento(null, null)
    navigate('/producao/session')
  }

  const nServicos = (f: FrenteDto) => servicosLancaveis(catalogo, f).length

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() =>
              store.demanda
                ? navigate(`/demandas/${store.demanda.itemId}`)
                : store.programacao
                  ? navigate('/programacao')
                  : navigate('/producao')
            }
            aria-label="Voltar"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-lg font-semibold text-on-surface">Nova sessão de produção</h1>
        </div>
      </header>

      <div ref={corpoRef} className="mx-auto w-full max-w-2xl flex-1 space-y-3 p-4">
        {store.demanda && <BannerDaDemanda demanda={store.demanda} />}
        {!store.demanda && store.programacao && (
          <BannerDaProgramacao programacao={store.programacao} />
        )}
        <InfoRow label="Obra" value={obra ? `${obra.codigo} · ${obra.nome}` : '—'} />
        <div role="group" aria-label="Data">
          <p className="rotulo">Data</p>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {[
              { dt: hojeLocal(), r: 'Hoje' },
              { dt: ontemLocal(), r: 'Ontem' },
            ].map((o) => (
              <button
                key={o.dt}
                type="button"
                aria-pressed={store.dt === o.dt}
                onClick={() => store.setDt(o.dt)}
                className={cn(
                  'min-h-touch rounded-md border px-3 py-2 text-left',
                  store.dt === o.dt
                    ? 'border-accent bg-accent/10 text-on-surface'
                    : 'border-border-strong bg-bg-panel text-on-surface-dim',
                )}
              >
                <span className="block text-sm font-semibold">{o.r}</span>
                <span className="tabular block text-xs">{formatBR(o.dt)}</span>
              </button>
            ))}
          </div>
        </div>

        {organograma && (
          <>
            {equipesDoLogin.length === 1 && store.equipeId === equipesDoLogin[0]!.id ? (
              <InfoRow
                label="Equipe"
                value={[store.equipeNome, resumoDaEquipe(catalogo, store.equipeId)]
                  .filter(Boolean)
                  .join(' · ')}
              />
            ) : (
              <PickerField
                label="Equipe"
                value={store.equipeNome ?? 'Selecionar…'}
                onClick={() => setPicker('equipe')}
                hint={
                  store.equipeId
                    ? resumoDaEquipe(catalogo, store.equipeId) || undefined
                    : equipesDoLogin.length === 0
                      ? 'Nenhuma equipe sua nesta obra'
                      : 'O tipo, o contrato e o encarregado vêm da equipe'
                }
                erro={tentou && semEquipe ? 'Escolha a equipe para continuar.' : null}
              />
            )}
            {store.equipeId && !tipoOrg && (
              <PickerField
                label="Frente de serviço"
                value={frente ? frente.nome : 'Selecionar…'}
                onClick={() => setPicker('frente')}
                hint={
                  frente ? nomeDoExecutor(frente) : 'A equipe não tem tipo no web: escolha a frente'
                }
                erro={tentou && semFrente ? 'Escolha a frente para continuar.' : null}
              />
            )}
            {store.equipeId && porEquipamento && (
              <PickerField
                label="Equipamento"
                value={equipamento ? rotuloDoEquipamento(equipamento) : 'Selecionar…'}
                onClick={() => setPicker('equipamento')}
                hint={
                  equipamento
                    ? [
                        equipamento.apelido !== rotuloDoEquipamento(equipamento)
                          ? equipamento.apelido
                          : null,
                        equipamento.modelo,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : equipamentosOrg.length === 0
                      ? 'A obra não tem equipamentos ativos no web'
                      : undefined
                }
                erro={tentou && semEquipamento ? 'Escolha o equipamento para continuar.' : null}
              />
            )}
          </>
        )}

        {!organograma && comFrentes && (
          <PickerField
            label="Frente de serviço"
            value={frente ? frente.nome : 'Selecionar…'}
            onClick={() => setPicker('frente')}
            hint={
              frente
                ? [nomeDoContrato(frente), nomeDoExecutor(frente)].filter(Boolean).join(' · ')
                : frentes.length === 0
                  ? 'A obra não tem frentes ativas no web'
                  : undefined
            }
            erro={tentou && semFrente ? 'Escolha a frente para continuar.' : null}
          />
        )}

        {!organograma && porEquipamento && (
          <PickerField
            label="Equipamento"
            value={equipamento ? rotuloDoEquipamento(equipamento) : 'Selecionar…'}
            onClick={() => setPicker('equipamento')}
            hint={
              equipamento
                ? [
                    equipamento.apelido !== rotuloDoEquipamento(equipamento)
                      ? equipamento.apelido
                      : null,
                    equipamento.modelo,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : equipamentos.length === 0
                  ? 'A obra não tem equipamentos ativos no web'
                  : 'A equipe vem do equipamento'
            }
            erro={tentou && semEquipamento ? 'Escolha o equipamento para continuar.' : null}
          />
        )}

        {!organograma && (!porEquipamento || equipamento) && (
          <>
            {aponta && (
              <PickerField
                label="Encarregado"
                value={store.encarregadoNome ?? 'Selecionar…'}
                onClick={() => setPicker('encarregado')}
                hint={
                  encarregados.length === 0
                    ? 'Sem encarregados cadastrados na obra'
                    : equipeDoEquipamento && store.encarregadoId
                      ? 'O da equipe do equipamento'
                      : undefined
                }
                erro={tentou && semEncarregado ? 'Escolha o encarregado para continuar.' : null}
              />
            )}
            {equipeDoEquipamento ? (
              <InfoRow label="Equipe (do equipamento)" value={store.equipeNome ?? '—'} />
            ) : (
              <PickerField
                label="Equipe"
                value={store.equipeNome ?? 'Selecionar…'}
                onClick={() => setPicker('equipe')}
                disabled={semEncarregado}
                hint={
                  semEncarregado
                    ? 'Escolha o encarregado primeiro'
                    : todasEquipes.length === 0
                      ? 'Sem equipes cadastradas na obra'
                      : porEquipamento
                        ? 'O equipamento não tem equipe no web: escolha a equipe'
                        : aponta &&
                            store.encarregadoId &&
                            !temEquipesVinculadas(todasEquipes, store.encarregadoId)
                          ? 'Encarregado sem equipes vinculadas: a lista mostra as equipes sem encarregado'
                          : undefined
                }
              />
            )}
          </>
        )}
        {catalogo === null && (
          <div className="rounded-md border border-warn/50 bg-warn/10 p-4 text-sm text-on-surface">
            Os dados desta obra ainda não foram baixados. Conecte-se à internet uma vez para
            trabalhar sem sinal.
          </div>
        )}
        {existente && (
          <div className="flex gap-3 rounded-md border border-warn/50 bg-warn/10 p-4">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-warn" />
            <div className="flex-1">
              <p className="text-sm text-on-surface">
                Já existe sessão deste dia com{' '}
                {porEquipamento
                  ? 'este equipamento'
                  : aponta
                    ? 'este encarregado e equipe'
                    : 'esta equipe'}{' '}
                (<strong>{contar(existente.total, 'lançamento', 'lançamentos')}</strong>). Continuar
                abaixo cria uma sessão separada.
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void abrirExistente()}
                disabled={abrindo}
                className="mt-2"
              >
                {abrindo ? 'Abrindo…' : 'Adicionar à sessão existente'}
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
        <Button
          variant="primary"
          size="lg"
          disabled={store.obraId == null || !catalogo}
          title={
            store.obraId == null || !catalogo
              ? 'Os dados da obra ainda não foram baixados'
              : undefined
          }
          onClick={continuar}
          className="w-full"
        >
          Continuar
        </Button>
      </div>

      {picker === 'frente' && (
        <PickerSheet
          open
          title="Frente de serviço"
          items={frentes}
          label={(f) => f.nome}
          sublabel={(f) =>
            [nomeDoContrato(f), nomeDoExecutor(f), contar(nServicos(f), 'serviço', 'serviços')]
              .filter(Boolean)
              .join(' · ')
          }
          onPick={(f) => {
            escolherFrente(f)
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar frente"
          emptyMessage="A obra não tem frentes ativas"
        />
      )}
      {picker === 'equipamento' && (
        <PickerSheet
          open
          title="Equipamento"
          items={equipamentosOrg}
          label={(e) => rotuloDoEquipamento(e)}
          sublabel={(e) =>
            [
              e.apelido !== rotuloDoEquipamento(e) ? e.apelido : null,
              e.modelo,
              e.equipe_id
                ? (todasEquipes.find((q) => q.id === e.equipe_id)?.nome ?? null)
                : 'sem equipe',
            ]
              .filter(Boolean)
              .join(' · ')
          }
          onPick={(e) => {
            // no organograma a equipe já foi escolhida: o equipamento não a troca
            if (organograma) store.setEquipamento(e.id, rotuloDoEquipamento(e))
            else escolherEquipamento(e)
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar pelo prefixo ou apelido"
          emptyMessage="A obra não tem equipamentos ativos"
        />
      )}
      {picker === 'encarregado' && (
        <PickerSheet
          open
          title="Encarregado"
          items={encarregados}
          label={(e) => (e.apelido ? `${e.nome} (${e.apelido})` : e.nome)}
          onPick={(e) => {
            escolherEncarregado(e)
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar encarregado"
          emptyMessage="Sem encarregados na obra"
        />
      )}
      {picker === 'equipe' && (
        <PickerSheet
          open
          title="Equipe"
          items={organograma ? equipesDoLogin : [{ id: '', nome: 'Sem equipe' }, ...equipes]}
          label={(e) => e.nome}
          sublabel={organograma ? (e) => resumoDaEquipe(catalogo, e.id) : undefined}
          onPick={(e) => {
            if (organograma) {
              escolherEquipeOrganograma(e)
              setPicker(null)
              return
            }
            store.setEquipe(e.id || null, e.id ? e.nome : null)
            if (!aponta) {
              const enc = encarregadoDaEquipe(catalogo, e.id || null)
              store.setEncarregado(enc?.id ?? null, enc?.nome ?? null)
            }
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar equipe"
          emptyMessage={
            store.encarregadoId ? 'Nenhuma equipe deste encarregado' : 'Sem equipes na obra'
          }
        />
      )}
    </main>
  )
}

function PickerField({
  label,
  value,
  onClick,
  disabled,
  hint,
  erro,
}: {
  label: string
  value: string
  onClick: () => void
  disabled?: boolean
  hint?: string
  erro?: string | null
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      aria-haspopup="dialog"
      data-invalido={erro ? 'true' : undefined}
      className={cn(
        'w-full rounded-md border bg-bg-panel px-4 py-3 text-left',
        'flex min-h-touch items-center gap-3',
        erro ? 'border-bad' : 'border-border-strong',
        // desabilitado: fundo de bloco e tinta de apoio (sem opacidade, que derrubaria o contraste da dica)
        disabled ? 'cursor-not-allowed bg-bg-elevated' : 'transition-colors hover:border-accent',
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="rotulo">{label}</p>
        <p
          className={cn(
            'mt-0.5 truncate text-base',
            disabled ? 'text-on-surface-dim' : 'text-on-surface',
          )}
        >
          {value}
        </p>
        {erro ? (
          <p role="alert" className="mt-0.5 text-xs text-bad">
            {erro}
          </p>
        ) : (
          hint && <p className="mt-0.5 text-xs text-on-surface-dim">{hint}</p>
        )}
      </div>
      {!disabled && (
        <ChevronRight className="h-5 w-5 flex-shrink-0 text-on-surface-dim" aria-hidden />
      )}
    </button>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="card-surface-variant px-4 py-3">
      <p className="rotulo">{label}</p>
      <p className="mt-0.5 text-on-surface">{value}</p>
    </div>
  )
}
