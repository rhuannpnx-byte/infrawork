import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronDown, ChevronRight, Copy, Loader2, Plus, X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { PickerSheet } from '@/features/common/PickerSheet'
import { LabeledInput, NumericField, PickerField, ReadOnlyRow } from '@/features/common/fields'
import { quandoGuardado } from '@/core/offline/pacotes'
import { Aviso } from '@/features/carreteiroSiga/Aviso'
import { dataBR, type ErroViagem } from '@/features/carreteiroSiga/carreteiroRegras'
import { EquipamentoDeCargaField } from '@/features/carreteiroSiga/EquipamentoDeCargaField'
import {
  MOTIVO_QUANTIDADE_TRAVADA,
  capacidadeDoCaminhao,
  cloneViagem,
  errosDaViagem,
  errosDoPadrao,
  newViagemFromDefaults,
  quantidadeDaViagem,
  quantidadeTravada,
  totalProducao,
  totalValor,
  totalVolume,
  useCarreteiroSigaStore,
  viagemProducao,
  type CarreteiroSigaFichaState,
  type ViagemDraft,
} from '@/features/carreteiroSiga/carreteiroSigaStore'
import type {
  DestinoSiga,
  LocalCargaSiga,
  ServicoCarreteiro,
} from '@/features/carreteiroSiga/tipos'
import { useCatalogoCarreteiro } from '@/features/carreteiroSiga/useCatalogoCarreteiro'
import { useServicosCarreteiro } from '@/features/carreteiroSiga/useServicosCarreteiro'
import { ViagemFormSheet } from '@/features/carreteiroSiga/ViagemFormSheet'
import { ViagemQuickSheet } from '@/features/carreteiroSiga/ViagemQuickSheet'
import { cn } from '@/lib/cn'
import { formatNumero } from '@/lib/datas'
import { parseNum } from '@/lib/numero'
import { contar } from '@/lib/texto'

const reais = (n: number): string =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * Passo 2 de 3: o "Padrão do dia" e as viagens.
 *
 * O padrão do dia guarda o que não muda de uma viagem para a outra (serviço, origem, destino, DT fixo, estaca de
 * origem, com ou sem NF e, sem NF, o equipamento de carga). As viagens entram pela folha rápida (hora, estaca,
 * quantidade, NF); a exceção vai pelo formulário completo. "Repetir última" copia a viagem anterior com a hora de
 * agora. Em serviço que trava a quantidade (regra do SIGA) ela é a capacidade do caminhão: aparece preenchida e sem
 * edição.
 *
 * Serviços, origens, destinos e equipamentos de carga vêm do pacote guardado no aparelho (`core/offline`): a tela
 * abre igual com rede e sem ela, e diz de quando são as listas quando não são de hoje.
 *
 * As regras são as do SIGA (`carreteiroRegras`): só dá para adicionar viagem com o padrão do dia válido, e a
 * viagem com erro fica marcada.
 */
export function CarreteiroSigaStep1Route() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const store = useCarreteiroSigaStore()
  const obraId = session?.obraAtualId ?? null
  const aberta = store.obraId != null && store.obraId === obraId
  const cat = useCatalogoCarreteiro(aberta ? obraId : null)

  const [rapida, setRapida] = useState<ViagemDraft | null>(null)
  const [editando, setEditando] = useState<ViagemDraft | null>(null)

  // Recusa do servidor apontando uma viagem: abre direto nela (uma vez).
  const abriuRejeicao = useRef(false)
  useEffect(() => {
    if (abriuRejeicao.current) return
    const alvo = store.rejeicao?.viagemId
    if (!alvo) return
    const v = store.viagens.find((x) => x.id === alvo)
    if (v) {
      abriuRejeicao.current = true
      setEditando(v)
    }
  }, [store.rejeicao, store.viagens])

  if (!authed) return <Navigate to="/login" replace />
  if (!aberta) return <Navigate to="/carreteiro-siga" replace />
  if (store.obraSigaId == null || store.mveId == null) {
    return <Navigate to="/carreteiro-siga/step0" replace />
  }

  const locaisCarga = cat.catalogo?.locais_carga ?? []
  const destinos =
    (store.tipo === 'R' ? cat.catalogo?.destinos_rodoviario : cat.catalogo?.destinos_urbana) ?? []
  const errosPadrao = errosDoPadrao(store)
  const padraoOk = errosPadrao.length === 0
  const temViagens = store.viagens.length > 0
  const ultima = temViagens ? store.viagens[store.viagens.length - 1]! : null

  function adicionar() {
    if (!padraoOk) return
    setRapida(newViagemFromDefaults(store, ultima))
  }

  function repetirUltima() {
    if (ultima) store.addOrUpdateViagem(cloneViagem(ultima, store.fichaConcreto))
  }

  const destaque =
    store.rejeicao && editando && store.rejeicao.viagemId === editando.id
      ? { campo: store.rejeicao.campo, mensagem: store.rejeicao.message }
      : null

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/carreteiro-siga/step0')}
            aria-label="Voltar para a ficha"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold text-on-surface">Viagens</h1>
            <p className="truncate text-xs text-on-surface-dim">
              Passo 2 de 3 ·{' '}
              {[
                store.mvePrefixo,
                store.mvePlaca,
                store.tipo === 'R' ? 'rodoviária' : 'urbana',
                store.obraSigaNome,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-4 p-4 pb-44">
          {store.rejeicao && (
            <div className="flex items-start gap-1">
              <Aviso tom="bad" titulo="Recusada pelo servidor" className="min-w-0 flex-1">
                <p>{store.rejeicao.message}</p>
                <p className="mt-1 text-xs text-on-surface-dim">Corrija e salve a ficha de novo.</p>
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

          <PadraoDoDia
            // sem viagens o padrão começa aberto; reabrir a tela com viagens começa fechado
            inicialAberto={!temViagens}
            erros={errosPadrao}
            locaisCarga={locaisCarga}
            destinos={destinos}
            listasDe={cat.listas.tem && !cat.listas.deHoje ? cat.listas.guardadoEm : null}
            semListas={!cat.loading && cat.catalogo == null}
          />

          {/* Quilometragem: só na ficha rodoviária do caminhão de terceiro, opcional (o SIGA web não pede). No da
              frota própria o hodômetro é o da parte diária. */}
          {store.tipo === 'R' && !store.mveProprio && <Quilometragem />}

          {temViagens && <Totais ficha={store} />}

          {temViagens ? (
            <ul className="space-y-2">
              {store.viagens.map((v, i) => (
                <li key={v.id}>
                  <ViagemCard
                    numero={i + 1}
                    viagem={v}
                    ficha={store}
                    onClick={() => setEditando(v)}
                    onDelete={() =>
                      window.confirm(`Excluir a viagem #${i + 1}?`) && store.removeViagem(v.id)
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            padraoOk && (
              <p className="card-surface-variant px-4 py-5 text-center text-sm text-on-surface-dim">
                Tudo pronto. Toque em "Adicionar viagem" a cada carga entregue.
              </p>
            )
          )}
        </div>
      </div>

      {/* Repetir e adicionar: empilhados no canto, acima da barra de baixo */}
      <div className="fixed bottom-28 right-4 z-20 flex flex-col items-end gap-2">
        {temViagens && (
          <button
            type="button"
            onClick={repetirUltima}
            disabled={!padraoOk}
            title={!padraoOk ? 'Preencha o padrão do dia primeiro' : undefined}
            className="inline-flex min-h-touch items-center gap-2 rounded-md border border-border-strong bg-bg-panel px-4 font-semibold text-on-surface shadow-flutuante hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Copy className="h-5 w-5" />
            Repetir última
          </button>
        )}
        <button
          type="button"
          onClick={adicionar}
          disabled={!padraoOk}
          title={!padraoOk ? 'Preencha o padrão do dia para adicionar viagens' : undefined}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-accent px-5 font-semibold text-accent-fg shadow-flutuante hover:bg-accent-dark active:bg-accent-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-5 w-5" />
          Adicionar viagem
        </button>
      </div>

      <div className="sticky bottom-0 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
        <Button
          variant="primary"
          size="lg"
          disabled={!temViagens}
          title={!temViagens ? 'Adicione ao menos uma viagem' : undefined}
          onClick={() => navigate('/carreteiro-siga/step2')}
          className="w-full"
        >
          Revisar e salvar ({contar(store.viagens.length, 'viagem', 'viagens')})
        </Button>
      </div>

      {rapida && (
        <ViagemQuickSheet
          ficha={store}
          draft={rapida}
          destinos={destinos}
          onSave={(v) => {
            store.addOrUpdateViagem(v)
            setRapida(null)
          }}
          onAdvanced={(v) => {
            // da folha rápida para o formulário completo, com o que já foi digitado
            setRapida(null)
            setEditando(v)
          }}
          onDismiss={() => setRapida(null)}
        />
      )}

      {editando && (
        <ViagemFormSheet
          ficha={store}
          initial={editando}
          destaque={destaque}
          locaisCarga={locaisCarga}
          destinos={destinos}
          onSave={(v) => {
            store.addOrUpdateViagem(v)
            setEditando(null)
          }}
          onDismiss={() => setEditando(null)}
        />
      )}
    </main>
  )
}

// ============================================================================
//  Padrão do dia
// ============================================================================

function PadraoDoDia({
  inicialAberto,
  erros,
  locaisCarga,
  destinos,
  listasDe,
  semListas,
}: {
  inicialAberto: boolean
  erros: ErroViagem[]
  locaisCarga: LocalCargaSiga[]
  destinos: DestinoSiga[]
  /** quando as listas guardadas não são de hoje: de quando são */
  listasDe: number | null
  /** não há listas do SIGA guardadas no aparelho */
  semListas: boolean
}) {
  const store = useCarreteiroSigaStore()
  const session = useSession()
  const [aberto, setAberto] = useState(inicialAberto)
  const [picker, setPicker] = useState<'servico' | 'origem' | 'destino' | null>(null)
  const servicos = useServicosCarreteiro(session?.obraAtualId, store.mveId, store.dt)
  // A primeira viagem entrou: o padrão se fecha para a lista de viagens aparecer (dá para abrir de novo).
  // Ajuste feito durante o desenho, não num efeito, para a tela não piscar aberta antes de fechar.
  const nViagens = store.viagens.length
  const [viagensAntes, setViagensAntes] = useState(nViagens)
  if (viagensAntes !== nViagens) {
    setViagensAntes(nViagens)
    if (viagensAntes === 0 && nViagens > 0) setAberto(false)
  }

  const d = store.defaults
  const completo = erros.length === 0
  const comNf = store.fichaConcreto === 'S'
  const rodoviaria = store.tipo === 'R'
  // regra do SIGA: o serviço trava a quantidade na capacidade do caminhão (não há quantidade padrão a digitar)
  const travada = quantidadeTravada(d.servico)
  const capacidade = capacidadeDoCaminhao(d.servico)
  const servicoKm = d.servico?.nome.toLowerCase().includes('km') ?? false
  const dtFixoObrigatorio = !rodoviaria || servicoKm
  const estacaOrigemObrigatoria =
    rodoviaria && (d.localCargaOrigem === 'P' || d.localDescargaDeposito === 'P')
  const erroDe = (campo: ErroViagem['campo']): string | null =>
    erros.find((e) => e.campo === campo)?.mensagem ?? null
  const semLista = 'Conecte-se à internet para baixá-las.'
  const listasGuardadas =
    listasDe != null ? `Listas do SIGA guardadas em ${quandoGuardado(listasDe)}.` : null

  function trocarNf(novo: 'S' | 'N') {
    if (novo === store.fichaConcreto) return
    if (
      store.viagens.length > 0 &&
      !window.confirm(
        `Todas as viagens passarão a ser ${novo === 'S' ? 'com NF' : 'sem NF'}. Continuar?`,
      )
    )
      return
    store.setFichaConcreto(novo)
  }

  return (
    <section className="card-surface overflow-hidden">
      <button
        type="button"
        onClick={() => setAberto(!aberto)}
        aria-expanded={aberto}
        className="flex min-h-touch w-full items-center gap-3 px-4 py-3 text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="rotulo text-accent">Padrão do dia</h2>
            <span className={cn('selo', completo ? 'bg-ok/15 text-ok' : 'bg-warn/15 text-warn')}>
              {completo ? 'Configurado' : 'Preencher'}
            </span>
          </div>
          {completo && !aberto && (
            <p className="mt-1 truncate text-xs text-on-surface-dim">
              {d.servico?.nome} · {d.localCargaNome} → {d.localDescargaNome}
              {comNf ? ' · com NF' : ''}
              {!comNf && d.equipCargaNome ? ` · carga: ${d.equipCargaNome}` : ''}
            </p>
          )}
        </div>
        {aberto ? (
          <ChevronDown className="h-5 w-5 flex-shrink-0 text-on-surface-dim" aria-hidden />
        ) : (
          <ChevronRight className="h-5 w-5 flex-shrink-0 text-on-surface-dim" aria-hidden />
        )}
      </button>

      {aberto && (
        <div className="space-y-3 border-t border-border px-4 pb-4 pt-4">
          {listasGuardadas && (
            <p className="text-xs text-warn">{listasGuardadas} O SIGA confere tudo no envio.</p>
          )}
          {semListas && (
            <p className="text-xs text-warn">
              As listas do SIGA desta obra ainda não estão no aparelho. {semLista}
            </p>
          )}

          <PickerField
            label="Serviço *"
            value={d.servico?.nome ?? 'Selecionar…'}
            onClick={() => setPicker('servico')}
            empty={d.servico == null}
            erro={d.servico != null ? erroDe('servico') : null}
            hint={
              d.servico?.material
                ? `${d.servico.material}${d.servico.unidade ? ` (${d.servico.unidade})` : ''}`
                : undefined
            }
          />
          {(d.servico?.contratoItensVigentes ?? 0) > 1 && (
            <p className="text-xs text-warn">
              Existe mais de um item de contrato ativo para o serviço {d.servico?.nome}. O mais
              recente será usado.
            </p>
          )}
          {servicos.loading && (
            <p className="inline-flex items-center gap-2 text-xs text-on-surface-dim">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo os serviços com
              contrato…
            </p>
          )}

          <PickerField
            label="Origem *"
            value={d.localCargaNome ?? 'Selecionar…'}
            onClick={() => setPicker('origem')}
            empty={d.localCargaId == null}
          />
          <PickerField
            label="Destino padrão *"
            value={d.localDescargaNome ?? 'Selecionar…'}
            onClick={() => setPicker('destino')}
            empty={d.localDescargaId == null}
          />
          {/* Equipamento de carga: só na ficha sem NF, como no SIGA web; opcional */}
          {!comNf && (
            <EquipamentoDeCargaField
              obraId={store.obraId}
              id={d.equipCargaId}
              nome={d.equipCargaNome}
              onChange={(id, nome) => store.setDefaults({ equipCargaId: id, equipCargaNome: nome })}
              hint="Opcional: a máquina que carrega o caminhão. Já vem preenchido em cada viagem nova."
            />
          )}

          <div className={rodoviaria ? 'grid grid-cols-2 gap-3' : undefined}>
            <NumeroDoPadrao
              key={`dt-${store.id}`}
              label={dtFixoObrigatorio ? 'DT fixo (km) *' : 'DT fixo (km)'}
              valor={d.cargaDtFixo}
              onChange={(n) => store.setDefaults({ cargaDtFixo: n })}
              erro={d.cargaDtFixo != null ? erroDe('dtFixo') : null}
            />
            {rodoviaria && (
              <LabeledInput
                label={estacaOrigemObrigatoria ? 'Estaca de origem *' : 'Estaca de origem'}
                value={d.cargaEstacaOrigem ?? ''}
                onChange={(s) => store.setDefaults({ cargaEstacaOrigem: s.trim() || null })}
                placeholder={estacaOrigemObrigatoria ? 'ex.: 00001' : 'Opcional'}
                inputMode="numeric"
                maxLength={6}
                erro={d.cargaEstacaOrigem != null ? erroDe('estacaOrigem') : null}
              />
            )}
          </div>

          <div role="group" aria-label="NF ou ticket">
            <p className="rotulo">NF / ticket</p>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {(
                [
                  // em serviço que trava a quantidade ela não é digitada, com nota ou sem
                  {
                    valor: 'N',
                    titulo: 'Sem NF',
                    apoio: travada ? 'Viagens sem nota' : 'Quantidade padrão',
                  },
                  {
                    valor: 'S',
                    titulo: 'Com NF',
                    apoio: travada ? 'NF em cada viagem' : 'NF e quantidade por viagem',
                  },
                ] as const
              ).map((o) => (
                <button
                  key={o.valor}
                  type="button"
                  aria-pressed={store.fichaConcreto === o.valor}
                  onClick={() => trocarNf(o.valor)}
                  className={cn(
                    'min-h-touch rounded-md border px-3 py-2 text-left',
                    store.fichaConcreto === o.valor
                      ? 'border-accent bg-accent/10 text-on-surface'
                      : 'border-border-strong bg-bg-panel text-on-surface-dim',
                  )}
                >
                  <span className="block text-sm font-semibold">{o.titulo}</span>
                  <span className="block text-xs">{o.apoio}</span>
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-on-surface-dim">
              Vale para todas as viagens da ficha (CBUQ, asfalto, concreto…).
            </p>
          </div>

          {/* Quantidade padrão só sem NF: com NF ela vem do ticket de cada viagem. Em serviço que trava a
              quantidade ela é a capacidade do caminhão, com ou sem NF, e não se digita. */}
          {travada ? (
            <ReadOnlyRow
              label="Quantidade de cada viagem (m³/t)"
              value={capacidade != null ? formatNumero(capacidade, 2) : '—'}
              hint={MOTIVO_QUANTIDADE_TRAVADA}
              erro={erroDe('volume')}
            />
          ) : (
            !comNf && (
              <NumeroDoPadrao
                key={`qtd-${store.id}`}
                label="Quantidade padrão (m³/t)"
                valor={d.volume}
                onChange={(n) => store.setDefaults({ volume: n })}
                hint="Opcional: já vem preenchida em cada viagem nova"
              />
            )
          )}

          {!completo && (
            <p className="text-xs text-warn">
              Falta: {[...new Set(erros.map((e) => e.mensagem))].join(' · ')}
            </p>
          )}
        </div>
      )}

      {picker === 'servico' && (
        <PickerSheet<ServicoCarreteiro>
          open
          title="Serviço do caminhão"
          items={servicos.servicos}
          label={(s) => s.nome}
          sublabel={(s) =>
            [
              s.material,
              s.unidade,
              (s.contratoItensVigentes ?? 0) > 1 ? 'mais de um item de contrato' : null,
            ]
              .filter(Boolean)
              .join(' · ') || null
          }
          onPick={(s) => {
            store.setDefaults({ servico: s })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar serviço"
          emptyMessage={
            servicos.loading
              ? 'Lendo os serviços…'
              : !servicos.tem
                ? `Os serviços deste caminhão não estão no aparelho. ${semLista}`
                : `Nenhum serviço com contrato de carreteiro vigente para este caminhão em ${dataBR(store.dt)}.`
          }
          header={
            listasGuardadas ? (
              <p className="px-4 pb-2 text-xs text-warn">
                {listasGuardadas} O contrato será conferido no envio.
              </p>
            ) : null
          }
        />
      )}
      {picker === 'origem' && (
        <PickerSheet<LocalCargaSiga>
          open
          title="Origem (local de carga)"
          items={locaisCarga}
          label={(l) => l.nome}
          onPick={(l) => {
            store.setDefaults({
              localCargaId: l.id,
              localCargaNome: l.nome,
              localCargaOrigem: l.origem,
            })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar origem"
          emptyMessage={
            semListas
              ? `As origens desta obra não estão no aparelho. ${semLista}`
              : 'Nenhuma origem cadastrada no SIGA para este projeto.'
          }
        />
      )}
      {picker === 'destino' && (
        <PickerSheet<DestinoSiga>
          open
          title="Destino"
          items={destinos}
          label={(l) => l.nome}
          sublabel={(l) => (rodoviaria ? null : (l.bairro ?? null))}
          onPick={(l) => {
            store.setDefaults({
              localDescargaId: l.id,
              localDescargaNome: l.nome,
              localDescargaDeposito: l.deposito,
            })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar destino"
          emptyMessage={
            semListas
              ? `Os destinos desta obra não estão no aparelho. ${semLista}`
              : 'Nenhum destino cadastrado no SIGA para este projeto.'
          }
        />
      )}
    </section>
  )
}

/**
 * Número do padrão do dia. O texto digitado fica aqui (a ficha guarda só o número): sem isso "2," voltaria a ser
 * "2" a cada tecla e não daria para digitar a vírgula.
 */
function NumeroDoPadrao({
  label,
  valor,
  onChange,
  erro,
  hint,
}: {
  label: string
  valor: number | null
  onChange: (n: number | null) => void
  erro?: string | null
  hint?: string
}) {
  const [texto, setTexto] = useState(valor != null ? String(valor) : '')
  return (
    <NumericField
      label={label}
      value={texto}
      onChange={(s) => {
        setTexto(s)
        onChange(parseNum(s))
      }}
      erro={erro}
      hint={hint}
    />
  )
}

// ============================================================================
//  Quilometragem (rodoviária)
// ============================================================================

function Quilometragem() {
  const store = useCarreteiroSigaStore()
  const paraKm = (s: string): number | null => {
    const digitos = s.replace(/\D/g, '').slice(0, 9)
    return digitos === '' ? null : parseInt(digitos, 10)
  }
  return (
    <section className="card-surface-variant px-4 py-3">
      <div className="flex items-baseline justify-between">
        <h2 className="rotulo text-accent">Quilometragem</h2>
        <span className="text-xs text-on-surface-dim">Opcional</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <LabeledInput
          label="KM inicial"
          value={store.kmInicial != null ? String(store.kmInicial) : ''}
          onChange={(s) => store.setKmInicial(paraKm(s))}
          inputMode="numeric"
        />
        <LabeledInput
          label="KM final"
          value={store.kmFinal != null ? String(store.kmFinal) : ''}
          onChange={(s) => store.setKmFinal(paraKm(s))}
          inputMode="numeric"
        />
      </div>
    </section>
  )
}

// ============================================================================
//  Totais e cartão da viagem
// ============================================================================

function Totais({ ficha }: { ficha: CarreteiroSigaFichaState }) {
  const unidade = ficha.defaults.servico?.unidade ?? ''
  const valor = totalValor(ficha)
  return (
    <dl className="card-surface-variant grid grid-cols-2 gap-3 px-4 py-3 text-center">
      <Total rotulo="Viagens" valor={String(ficha.viagens.length)} />
      <Total rotulo="Quantidade" valor={formatNumero(totalVolume(ficha), 2)} />
      <Total rotulo="Produção" unidade={unidade} valor={formatNumero(totalProducao(ficha), 2)} />
      <Total rotulo="Valor estimado" valor={valor == null ? '—' : reais(valor)} />
    </dl>
  )
}

function Total({ rotulo, unidade, valor }: { rotulo: string; unidade?: string; valor: string }) {
  return (
    <div>
      <dt className="rotulo">
        {rotulo}
        {/* a unidade fica como foi escrita (m³, t), fora da caixa alta do rótulo */}
        {unidade && <span className="normal-case"> ({unidade})</span>}
      </dt>
      <dd className="tabular mt-0.5 text-xl font-semibold text-accent">{valor}</dd>
    </div>
  )
}

function ViagemCard({
  numero,
  viagem,
  ficha,
  onClick,
  onDelete,
}: {
  numero: number
  viagem: ViagemDraft
  ficha: CarreteiroSigaFichaState
  onClick: () => void
  onDelete: () => void
}) {
  const erros = errosDaViagem(ficha, viagem)
  const recusada = ficha.rejeicao?.viagemId === viagem.id
  const unidade = viagem.servico.unidade ?? ''
  const quantidade = quantidadeDaViagem(viagem)
  return (
    <div
      className={cn(
        'card-surface flex items-stretch overflow-hidden',
        (erros.length > 0 || recusada) && 'border-bad/60',
      )}
    >
      <button type="button" onClick={onClick} className="min-w-0 flex-1 p-3 text-left">
        <p className="tabular text-xs text-on-surface-dim">
          #{numero} · {viagem.cargaHora ?? '—'} → {viagem.descargaHora ?? '—'}
          {viagem.nf ? ` · NF ${viagem.nf}` : ''}
        </p>
        <p className="truncate font-medium text-on-surface">{viagem.servico.nome}</p>
        <p className="truncate text-xs text-on-surface-dim">
          {(viagem.localCargaNome ?? '—') +
            (viagem.cargaEstacaOrigem ? ` (est. ${viagem.cargaEstacaOrigem})` : '') +
            ' → ' +
            (viagem.localDescargaNome ?? '—') +
            (viagem.descargaEstacaDescarga ? ` (est. ${viagem.descargaEstacaDescarga})` : '')}
        </p>
        {viagem.equipCargaId != null && (
          <p className="truncate text-xs text-on-surface-dim">
            Carga: {viagem.equipCargaNome ?? `equipamento ${viagem.equipCargaId}`}
          </p>
        )}
        <p className="tabular mt-0.5 font-semibold text-accent">
          {quantidade != null ? formatNumero(quantidade, 2) : '—'}
          <span className="text-xs font-normal text-on-surface-dim">
            {' '}
            · produção {formatNumero(viagemProducao(ficha, viagem), 2)}
            {unidade ? ` ${unidade}` : ''}
          </span>
        </p>
        {erros[0] ? (
          <p className="mt-0.5 text-xs text-bad">{erros[0].mensagem}</p>
        ) : recusada ? (
          <p className="mt-0.5 text-xs text-bad">Recusada pelo servidor. Toque para corrigir.</p>
        ) : null}
      </button>
      <button
        type="button"
        aria-label={`Excluir a viagem #${numero}`}
        onClick={onDelete}
        className="flex w-12 flex-shrink-0 items-center justify-center border-l border-border text-bad hover:bg-bad/10"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  )
}
