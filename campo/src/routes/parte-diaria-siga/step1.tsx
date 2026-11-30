import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, Loader2, Plus, X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { PickerSheet } from '@/features/common/PickerSheet'
import { DateField, LabeledInput, PickerField } from '@/features/common/fields'
import { focarPrimeiroInvalido } from '@/features/common/useFolha'
import { quandoGuardado } from '@/core/offline/pacotes'
import { useSituacaoDasListas } from '@/core/offline/usePacotes'
import { Aviso } from '@/features/carreteiroSiga/Aviso'
import { MAX_OBSERVACAO } from '@/features/parteDiariaSiga/lancamentoDto'
import { LinhaMveFormSheet } from '@/features/parteDiariaSiga/LinhaMveFormSheet'
import { dataBR, diasInclusivos, type CampoEpp } from '@/features/parteDiariaSiga/parteDiariaRegras'
import {
  MAX_LINHAS_DO_DIA,
  bloqueiosDoContexto,
  contextoEpp,
  diferencaLinha,
  errosDaLinha,
  errosEpp,
  formularioMedicao,
  horimetroInicial,
  iniciosDasLinhas,
  novaLinhaComBase,
  papelDaLinha,
  previaValorEpp,
  rotuloMve,
  rotuloObra,
  useParteDiariaSigaStore,
  type LinhaMveDraft,
  type ParteDiariaSigaState,
} from '@/features/parteDiariaSiga/parteDiariaSigaStore'
import type { ObraParte, ServicoParteDto } from '@/features/parteDiariaSiga/tipos'
import {
  FRESCO_MS,
  useContextoDoLancamento,
  useObrasParteDiaria,
  useServicosParteDiaria,
} from '@/features/parteDiariaSiga/useParteDiariaSiga'
import { cn } from '@/lib/cn'
import { formatNumero } from '@/lib/datas'
import { contar } from '@/lib/texto'

const reais = (n: number): string =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * Passo 2 de 3: o lançamento.
 *  - máquina ou veículo: as linhas do dia. A primeira de um dia novo é a principal; as outras são frações do mesmo
 *    dia, cada uma partindo do término da anterior;
 *  - equipamento de pequeno porte: um período do mês (obra, serviço, data inicial e final).
 *
 * As regras são as do SIGA (`parteDiariaRegras`): a linha com erro fica marcada e o período mostra o erro no campo.
 * Obras, serviços e equipes vêm do pacote guardado no aparelho; o contexto do equipamento é o do servidor quando
 * há rede e, sem ela, o montado no aparelho.
 */
export function ParteDiariaSigaStep1Route() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const store = useParteDiariaSigaStore()
  const obraId = session?.obraAtualId ?? null
  const aberta = store.obraId != null && store.obraId === obraId
  const corpoRef = useRef<HTMLDivElement>(null)
  const [tentou, setTentou] = useState(false)

  // Quem acabou de conferir no passo 1 não confere de novo; rascunho antigo e lançamento recusado (o motivo pode
  // ser justamente o que mudou no SIGA) buscam o contexto de novo.
  const [frescoMs] = useState(() => (store.rejeicao ? 0 : FRESCO_MS))
  const ctx = useContextoDoLancamento(aberta && store.mveId != null, frescoMs)

  if (!authed) return <Navigate to="/login" replace />
  if (!aberta) return <Navigate to="/parte-diaria-siga" replace />
  if (store.mveId == null || store.modulo == null) {
    return <Navigate to="/parte-diaria-siga/step0" replace />
  }

  const mve = store.modulo === 'MVE'
  const conferindo = ctx.status === 'loading'
  const bloqueios = conferindo ? [] : bloqueiosDoContexto(store)
  const inicio = horimetroInicial(store)
  const pendentes = store.apoio?.pendentesHoje ?? 0
  const errosDoPeriodo = mve ? [] : errosEpp(store)

  function revisar() {
    if (!mve && errosDoPeriodo.length > 0) {
      flushSync(() => setTentou(true))
      return focarPrimeiroInvalido(corpoRef.current)
    }
    navigate('/parte-diaria-siga/step2')
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/parte-diaria-siga/step0')}
            aria-label="Voltar para o equipamento"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold text-on-surface">
              {mve ? 'Linhas do dia' : 'Período'}
            </h1>
            <p className="truncate text-xs text-on-surface-dim">
              Passo 2 de 3 · {rotuloMve(store)}
              {mve ? ` · ${dataBR(store.dt)}` : ''}
            </p>
          </div>
        </div>
      </header>

      <div ref={corpoRef} className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-4 p-4 pb-28">
          {store.rejeicao && (
            <div className="flex items-start gap-1">
              <Aviso tom="bad" titulo="Recusada pelo servidor" className="min-w-0 flex-1">
                <p>{store.rejeicao.message}</p>
                <p className="mt-1 text-xs text-on-surface-dim">Corrija e salve de novo.</p>
              </Aviso>
              <Button
                variant="ghost"
                size="icon"
                onClick={store.limparRejeicao}
                aria-label="Dispensar o aviso de recusa"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
          )}

          {(conferindo || ctx.conferindo) && (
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

          {/* Sem o contexto do SIGA: de onde vem o início das linhas */}
          {mve && !conferindo && store.contexto == null && !ctx.recusa && (
            <Aviso tom="warn">
              <p>
                {formularioMedicao(store) === 'P'
                  ? 'Sem rede: as regras do SIGA serão conferidas no envio.'
                  : inicio != null
                    ? `Sem rede: o início (${formatNumero(inicio, 0)}) é o último conhecido${
                        store.apoio?.referencia ? `, de ${dataBR(store.apoio.referencia)}` : ''
                      }. O SIGA confere no envio.`
                    : 'Sem rede e sem o horímetro deste equipamento no aparelho. O início será definido pelo SIGA no envio.'}
              </p>
            </Aviso>
          )}
          {!conferindo && store.contexto != null && ctx.message && !ctx.recusa && (
            <p className="text-xs text-warn">{ctx.message}</p>
          )}
          {mve && pendentes > 0 && (
            <Aviso tom="info">
              <p>
                Este equipamento já tem{' '}
                {contar(pendentes, 'linha deste dia aguardando', 'linhas deste dia aguardando')} o
                envio neste aparelho: as novas entram como frações, a partir delas.
              </p>
            </Aviso>
          )}

          {mve ? <LinhasDoDia /> : <PeriodoEpp tentou={tentou} />}
        </div>
      </div>

      <div className="sticky bottom-0 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
        <Button
          variant="primary"
          size="lg"
          disabled={mve && store.linhas.length === 0}
          title={mve && store.linhas.length === 0 ? 'Adicione ao menos uma linha' : undefined}
          onClick={revisar}
          className="w-full"
        >
          {mve
            ? `Revisar e salvar (${contar(store.linhas.length, 'linha', 'linhas')})`
            : 'Revisar e salvar'}
        </Button>
      </div>
    </main>
  )
}

// ============================================================================
//  Máquina ou veículo: as linhas do dia
// ============================================================================

function LinhasDoDia() {
  const store = useParteDiariaSigaStore()
  const [editando, setEditando] = useState<LinhaMveDraft | null>(null)
  const temLinhas = store.linhas.length > 0
  const ultima = store.linhas.length - 1
  const ultimaOk = !temLinhas || errosDaLinha(store, ultima).length === 0
  const cheio = store.linhas.length >= MAX_LINHAS_DO_DIA
  const motivoSemNova = cheio
    ? `Um envio leva no máximo ${MAX_LINHAS_DO_DIA} linhas do mesmo dia. Salve estas e lance as outras em seguida.`
    : !ultimaOk
      ? 'Corrija a última linha para fracionar o dia: a fração parte do término dela.'
      : null

  // Recusa do servidor apontando uma linha: abre direto nela (uma vez).
  const abriuRejeicao = useRef(false)
  useEffect(() => {
    if (abriuRejeicao.current) return
    const alvo = store.rejeicao?.linhaId
    if (!alvo) return
    const l = store.linhas.find((x) => x.id === alvo)
    if (l) {
      abriuRejeicao.current = true
      setEditando(l)
    }
  }, [store.rejeicao, store.linhas])

  const destaque =
    store.rejeicao && editando && store.rejeicao.linhaId === editando.id
      ? { campo: store.rejeicao.campo, mensagem: store.rejeicao.message }
      : null

  return (
    <>
      {temLinhas ? (
        <ul className="space-y-2">
          {store.linhas.map((l, i) => (
            <li key={l.id}>
              <LinhaCard
                indice={i}
                linha={l}
                lancamento={store}
                onClick={() => setEditando(l)}
                onDelete={() =>
                  window.confirm(
                    i < ultima
                      ? `Excluir a linha ${i + 1}? As linhas seguintes passam a partir do término da anterior.`
                      : `Excluir a linha ${i + 1}?`,
                  ) && store.removeLinha(l.id)
                }
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="card-surface-variant px-4 py-5 text-center text-sm text-on-surface-dim">
          Nenhuma linha neste dia. Toque em "Adicionar linha" para lançar a obra, o serviço, o
          término e as horas.
        </p>
      )}

      <Button
        variant="outline"
        size="lg"
        onClick={() => setEditando(novaLinhaComBase(store))}
        disabled={motivoSemNova != null}
        title={motivoSemNova ?? undefined}
        className="w-full gap-2"
      >
        <Plus className="h-5 w-5" />
        {temLinhas ? 'Adicionar fração do dia' : 'Adicionar linha'}
      </Button>
      {motivoSemNova && <p className="text-center text-xs text-on-surface-dim">{motivoSemNova}</p>}

      {editando && (
        <LinhaMveFormSheet
          key={editando.id}
          state={store}
          initial={editando}
          destaque={destaque}
          onSave={(l) => {
            store.addOrUpdateLinha(l)
            // a linha recusada foi corrigida: o aviso de recusa não vale mais
            if (store.rejeicao?.linhaId === l.id) store.limparRejeicao()
            setEditando(null)
          }}
          onDismiss={() => setEditando(null)}
        />
      )}
    </>
  )
}

function LinhaCard({
  indice,
  linha,
  lancamento,
  onClick,
  onDelete,
}: {
  indice: number
  linha: LinhaMveDraft
  lancamento: ParteDiariaSigaState
  onClick: () => void
  onDelete: () => void
}) {
  const erros = errosDaLinha(lancamento, indice)
  const recusada = lancamento.rejeicao?.linhaId === linha.id
  const producao = formularioMedicao(lancamento) === 'P'
  const casas = producao ? 2 : 0
  const inicio = iniciosDasLinhas(lancamento)[indice]
  const dif = diferencaLinha(lancamento, indice)
  const principal = papelDaLinha(lancamento, indice) === 'PRINCIPAL'
  return (
    <div
      className={cn(
        'card-surface flex items-stretch overflow-hidden',
        (erros.length > 0 || recusada) && 'border-bad/60',
      )}
    >
      <button type="button" onClick={onClick} className="min-w-0 flex-1 p-3 text-left">
        <p className="tabular text-xs text-on-surface-dim">
          {principal ? 'Principal' : `Fração ${indice + 1}`} · {linha.hInicio ?? '—'} →{' '}
          {linha.hFim ?? '—'}
        </p>
        <p className="truncate font-medium text-on-surface">
          {linha.servico?.nome ?? 'Sem serviço'}
        </p>
        <p className="truncate text-xs text-on-surface-dim">
          {linha.obraNome || 'Sem obra'}
          {linha.equipeNome ? ` · ${linha.equipeNome}` : ''}
        </p>
        <p className="tabular mt-0.5 font-semibold text-accent">
          {producao ? '' : `${inicio != null ? formatNumero(inicio, 0) : '?'} → `}
          {linha.medicaoTermino != null ? formatNumero(linha.medicaoTermino, casas) : '—'}
          {dif != null && (
            <span className="text-xs font-normal text-on-surface-dim">
              {' '}
              · diferença {formatNumero(dif, casas)}
            </span>
          )}
        </p>
        {erros[0] ? (
          <p className="mt-0.5 text-xs text-bad">{erros[0].mensagem}</p>
        ) : recusada ? (
          <p className="mt-0.5 text-xs text-bad">Recusada pelo servidor. Toque para corrigir.</p>
        ) : null}
      </button>
      <button
        type="button"
        aria-label={`Excluir a linha ${indice + 1}`}
        onClick={onDelete}
        className="flex w-12 flex-shrink-0 items-center justify-center border-l border-border text-bad hover:bg-bad/10"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  )
}

// ============================================================================
//  Equipamento de pequeno porte: o período
// ============================================================================

// O que falta em cada campo (obrigatório só aparece depois de tentar seguir; o resto, assim que o valor entra).
const SO_DEPOIS_DE_TENTAR = 'CAMPOS_OBRIGATORIOS'

function PeriodoEpp({ tentou }: { tentou: boolean }) {
  const store = useParteDiariaSigaStore()
  const ctx = contextoEpp(store)
  const [picker, setPicker] = useState<'obra' | 'servico' | null>(null)
  const obrasGuardadas = useObrasParteDiaria(store.obraId, !ctx)
  const obras: ObraParte[] = ctx?.obras ?? obrasGuardadas.items
  const listas = useSituacaoDasListas(store.obraId, 'parte_diaria')
  // listas de outro dia: o seletor diz de quando são (o SIGA confere no envio)
  const listasDe =
    listas.tem && !listas.deHoje && listas.guardadoEm != null ? (
      <p className="px-4 pb-2 text-xs text-warn">
        Lista do SIGA guardada em {quandoGuardado(listas.guardadoEm)}. Será conferida no envio.
      </p>
    ) : null
  const servicos = useServicosParteDiaria(store.obraId, store.mveId, store.epp.obraId)
  const erros = errosEpp(store)
  const rejeicao = store.rejeicao
  const erroDe = (campo: CampoEpp): string | null => {
    const daRegra = erros.find(
      (e) => e.campo === campo && (tentou || e.code !== SO_DEPOIS_DE_TENTAR),
    )
    // a recusa do servidor fica no campo até o operador mexer no período (qualquer mudança limpa o aviso)
    return daRegra?.mensagem ?? (rejeicao?.campo === campo ? rejeicao.message : null)
  }
  const previa = previaValorEpp(store)
  const mes = store.dt.slice(0, 7)
  const { dtInicial, dtFinal } = store.epp
  const dias =
    dtInicial && dtFinal && dtInicial <= dtFinal ? diasInclusivos(dtInicial, dtFinal) : null
  const semObra = store.epp.obraId == null
  const semLista = 'Conecte-se à internet para baixá-las.'

  /** Mexer no período dispensa a recusa do servidor: ela era sobre o que foi enviado. */
  function mudar(patch: Parameters<typeof store.setEpp>[0]) {
    store.setEpp(patch)
    if (rejeicao) store.limparRejeicao()
  }

  return (
    <>
      <section className="space-y-3">
        <h2 className="rotulo text-accent">Período</h2>
        <PickerField
          label="Obra *"
          value={store.epp.obraNome || 'Selecionar…'}
          onClick={() => setPicker('obra')}
          empty={semObra}
          erro={erroDe('obra')}
        />
        <PickerField
          label="Serviço *"
          value={store.epp.servico?.nome ?? 'Selecionar…'}
          onClick={() => setPicker('servico')}
          empty={store.epp.servico == null}
          erro={erroDe('servico')}
          hint={
            semObra
              ? 'Escolha a obra primeiro.'
              : store.epp.servico?.isento
                ? 'Isento (parada: não paga)'
                : undefined
          }
        />
        <div className="grid grid-cols-2 gap-3">
          <DateField
            label="Data inicial *"
            value={dtInicial ?? ''}
            onChange={(v) => mudar({ dtInicial: v || null })}
            min={`${mes}-01`}
            max={store.dt}
            erro={erroDe('dtInicial')}
          />
          <DateField
            label="Data final *"
            value={dtFinal ?? ''}
            onChange={(v) => mudar({ dtFinal: v || null })}
            min={`${mes}-01`}
            max={store.dt}
            erro={erroDe('dtFinal')}
          />
        </div>
        <LabeledInput
          label="Observação"
          value={store.epp.observacao ?? ''}
          onChange={(v) => mudar({ observacao: v || null })}
          placeholder="Opcional"
          maxLength={MAX_OBSERVACAO}
        />
      </section>

      {/* alinhados por baixo: os rótulos têm alturas diferentes e os valores ficam na mesma linha */}
      <dl className="card-surface-variant grid grid-cols-3 items-end gap-3 px-4 py-3 text-center">
        <Total rotulo="Dias" valor={dias != null ? String(dias) : '—'} />
        <Total rotulo="Valor estimado" valor={previa ? reais(previa.valor) : '—'} />
        <Total rotulo="Mês estimado" valor={previa ? reais(previa.valorMes) : '—'} />
      </dl>
      <p className="text-xs text-on-surface-dim">
        Prévia com o preço do contrato guardado no aparelho. O valor oficial é o que o SIGA calcula
        ao gravar.
      </p>

      {ctx && ctx.linhasMes.length > 0 && (
        <section>
          <h2 className="rotulo mb-2">Já lançados no mês</h2>
          <ul className="space-y-2">
            {ctx.linhasMes.map((l) => (
              <li
                key={l.sigaEppId}
                className="card-surface-variant flex justify-between gap-3 px-4 py-2 text-sm"
              >
                <span className="tabular text-on-surface">
                  {dataBR(l.dtInicial)} a {dataBR(l.dtFinal)}
                </span>
                <span className="truncate text-on-surface-dim">{l.servicoNome ?? ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {picker === 'obra' && (
        <PickerSheet<ObraParte>
          open
          title="Obra do SIGA"
          items={obras}
          label={(o) => o.codigo}
          sublabel={(o) => o.nome}
          onPick={(o) => {
            setPicker(null)
            if (o.id === store.epp.obraId) return
            // o serviço é da obra
            mudar({ obraId: o.id, obraNome: rotuloObra(o), servico: null })
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar obra"
          emptyMessage={
            obrasGuardadas.loading
              ? 'Lendo as obras do SIGA…'
              : !ctx && !obrasGuardadas.tem
                ? `As obras do SIGA não estão no aparelho. ${semLista}`
                : 'Nenhuma obra do SIGA liberada para você neste projeto.'
          }
          header={listasDe}
        />
      )}
      {picker === 'servico' && (
        <PickerSheet<ServicoParteDto>
          open
          title="Serviço executado"
          items={semObra ? [] : servicos.items.filter((s) => !s.inativo)}
          label={(s) => s.nome}
          sublabel={(s) =>
            [s.grupoNome, s.isento ? 'isento' : null].filter(Boolean).join(' · ') || null
          }
          onPick={(s) => {
            mudar({ servico: s })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar serviço"
          emptyMessage={
            semObra
              ? 'Escolha a obra primeiro.'
              : servicos.loading
                ? 'Lendo os serviços…'
                : !servicos.tem
                  ? `Os serviços deste equipamento não estão no aparelho. ${semLista}`
                  : 'Nenhum serviço para este equipamento nesta obra.'
          }
          header={listasDe}
        />
      )}
    </>
  )
}

function Total({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="rotulo">{rotulo}</dt>
      <dd className="tabular mt-0.5 truncate text-lg font-semibold text-accent">{valor}</dd>
    </div>
  )
}
