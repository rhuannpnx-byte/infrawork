import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PickerField, ReadOnlyRow } from '@/features/common/fields'
import { focarPrimeiroInvalido } from '@/features/common/useFolha'
import { Aviso } from '@/features/carreteiroSiga/Aviso'
import { dataBR } from '@/features/carreteiroSiga/carreteiroRegras'
import { useCarreteiroSigaStore } from '@/features/carreteiroSiga/carreteiroSigaStore'
import type { CaminhaoSiga, ObraSiga } from '@/features/carreteiroSiga/tipos'
import { useCaminhoesCarreteiro } from '@/features/carreteiroSiga/useCaminhoesCarreteiro'
import { useCatalogoCarreteiro } from '@/features/carreteiroSiga/useCatalogoCarreteiro'
import { usePrecheckCarreteiro } from '@/features/carreteiroSiga/usePrecheckCarreteiro'

const nomeDoTipo = (tipo: 'R' | 'U'): string => (tipo === 'R' ? 'rodoviária' : 'urbana')

const rotuloCaminhao = (prefixo: string | null, placa: string | null): string => {
  const p = prefixo ?? '(sem prefixo)'
  return placa ? `${p} · ${placa}` : p
}

/**
 * Passo 1 de 3, a ficha: obra do SIGA, chefe de equipe e caminhão.
 *
 *  - a obra é escolhida entre as do projeto do SIGA ligado à obra do InfraWork; o tipo da ficha (rodoviária ou
 *    urbana) é o da obra. Obra de outro tipo aparece como indisponível;
 *  - o chefe é o do projeto da obra NA DATA (histórico do SIGA), só leitura. Sem chefe na data, bloqueia com a
 *    mensagem do SIGA;
 *  - os caminhões são os que o chefe recebeu por transferência vigente na data: os de terceiro, com contrato de
 *    carreteiro vigente, e os da frota própria (locação e produção no mês), que vêm marcados. As viagens do próprio
 *    entram na parte diária do caminhão no dia; se ela ainda não foi lançada, o servidor guarda a ficha;
 *  - com o caminhão escolhido, confere as regras do SIGA (medição gerada, transferência, retroativo, vigência)
 *    antes de lançar as viagens. Sem rede a conferência vira aviso.
 *
 * A data é a de hoje, só leitura.
 */
export function CarreteiroSigaStep0Route() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const store = useCarreteiroSigaStore()
  const setChefe = useCarreteiroSigaStore((s) => s.setChefe)
  const obraId = session?.obraAtualId ?? null
  const aberta = store.obraId != null && store.obraId === obraId

  const cat = useCatalogoCarreteiro(aberta ? obraId : null)
  const [picker, setPicker] = useState<'obra' | 'mve' | null>(null)
  const [indisponivel, setIndisponivel] = useState<ObraSiga | null>(null)
  const [tentou, setTentou] = useState(false)
  const corpoRef = useRef<HTMLDivElement>(null)

  // A obra da ficha ainda vale? Sem a lista (sem rede e sem nada guardado) vale o que a ficha já tem.
  const obras = cat.catalogo?.obras ?? []
  const naLista =
    store.obraSigaId != null ? obras.find((o) => o.id === store.obraSigaId) : undefined
  const problemaObra =
    store.obraSigaId == null || cat.catalogo == null
      ? null
      : !naLista
        ? 'Esta obra não está mais na lista de obras do SIGA. Escolha outra.'
        : naLista.tipo == null
          ? 'Esta obra não recebe ficha de carreteiro (só obra rodoviária ou urbana). Escolha outra.'
          : naLista.tipo !== store.tipo
            ? 'O tipo desta obra mudou no SIGA. Escolha a obra de novo.'
            : null
  const obraValida = store.obraSigaId != null && problemaObra == null

  const cam = useCaminhoesCarreteiro(obraValida ? obraId : null, store.obraSigaId, store.dt)
  // chefe da ficha: o que o SIGA disse (ou o guardado, sem rede); a ficha guarda para mostrar na revisão
  useEffect(() => {
    if (cam.loading) return
    if (cam.semChefe) setChefe(null, null, null)
    else if (cam.chefe)
      setChefe(cam.chefe.id, cam.chefe.nome, cam.source === 'live' ? 'live' : 'cache')
  }, [cam.loading, cam.semChefe, cam.chefe, cam.source, setChefe])

  const podeEscolherCaminhao = obraValida && !cam.semChefe && !cam.recusa && cam.source != null
  const precheck = usePrecheckCarreteiro(
    podeEscolherCaminhao ? obraId : null,
    store.obraSigaId,
    store.mveId,
    store.dt,
  )

  if (!authed) return <Navigate to="/login" replace />
  if (!aberta) return <Navigate to="/carreteiro-siga" replace />

  const conferindo = store.mveId != null && precheck.status === 'loading'
  const travado =
    problemaObra != null || !!cam.semChefe || !!cam.recusa || precheck.status === 'bloqueado'

  function continuar() {
    if (store.obraSigaId == null || store.mveId == null) {
      flushSync(() => setTentou(true))
      return focarPrimeiroInvalido(corpoRef.current)
    }
    navigate('/carreteiro-siga/step1')
  }

  /** Trocar a obra ou o caminhão recomeça a ficha (serviço e contrato são do caminhão): confirma se há viagens. */
  function podeTrocar(oQue: string): boolean {
    const n = store.viagens.length
    return (
      n === 0 ||
      window.confirm(
        `Trocar ${oQue} apaga ${n === 1 ? 'a viagem lançada' : `as ${n} viagens lançadas`} nesta ficha. Trocar mesmo assim?`,
      )
    )
  }

  function escolherObra(o: ObraSiga) {
    setPicker(null)
    if (o.tipo == null) return setIndisponivel(o)
    setIndisponivel(null)
    if (o.id === store.obraSigaId && o.tipo === store.tipo) return
    if (!podeTrocar('a obra')) return
    store.setObraSiga(o.id, o.nome, o.tipo)
  }

  function escolherCaminhao(m: CaminhaoSiga) {
    setPicker(null)
    if (m.id === store.mveId) return
    if (!podeTrocar('o caminhão')) return
    store.setMve(m.id, m.prefixo, m.placa ? m.placa.toUpperCase().trim() : null, m.proprio === true)
  }

  const semListaDeObras = !cat.loading && cat.catalogo == null
  const caminhaoVazio = cam.loading
    ? 'Buscando os caminhões…'
    : !obraValida
      ? 'Escolha a obra primeiro.'
      : cam.semChefe
        ? cam.semChefe
        : cam.recusa
          ? cam.recusa
          : cam.source == null
            ? 'Sem rede e sem a lista de caminhões desta obra no aparelho. Conecte-se à internet e tente de novo.'
            : `Nenhum caminhão, de terceiro ou da frota própria, ligado ao chefe desta obra com contrato de carreteiro vigente em ${dataBR(store.dt)}.`

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/carreteiro-siga')}
            aria-label="Voltar para as fichas"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Ficha do carreteiro</h1>
            <p className="truncate text-xs text-on-surface-dim">
              Passo 1 de 3 · obra e caminhão · {store.obraCodigo || '—'}
            </p>
          </div>
        </div>
      </header>

      <div ref={corpoRef} className="mx-auto w-full max-w-2xl flex-1 space-y-3 p-4">
        <ReadOnlyRow label="Data" value={dataBR(store.dt)} />

        <PickerField
          label="Obra do SIGA *"
          value={store.obraSigaNome || 'Selecionar…'}
          onClick={() => setPicker('obra')}
          empty={store.obraSigaId == null}
          erro={tentou && store.obraSigaId == null ? 'Escolha a obra para continuar.' : null}
          hint={
            store.obraSigaId != null
              ? `Ficha ${nomeDoTipo(store.tipo)}`
              : cat.loading && cat.catalogo == null
                ? 'Buscando as obras do SIGA…'
                : undefined
          }
        />
        {cat.recusa && (
          <Aviso tom="bad" titulo="O SIGA não liberou o Carreteiro">
            <p>{cat.recusa}</p>
          </Aviso>
        )}
        {!cat.loading && cat.source === 'cache' && !cat.recusa && (
          <p className="text-xs text-warn">Sem rede: a lista de obras é a guardada no aparelho.</p>
        )}
        {semListaDeObras && !cat.recusa && (
          <p className="text-xs text-warn">
            Sem rede e sem a lista de obras do SIGA no aparelho. Conecte-se à internet e tente de
            novo.
          </p>
        )}
        {problemaObra && (
          <Aviso tom="warn">
            <p>{problemaObra}</p>
          </Aviso>
        )}
        {indisponivel && (
          <Aviso tom="warn">
            <p>
              A obra {indisponivel.nome} não recebe ficha de carreteiro
              {indisponivel.tipoNome ? ` (tipo ${indisponivel.tipoNome})` : ' (sem tipo no SIGA)'}:
              só obra rodoviária ou urbana.
            </p>
          </Aviso>
        )}

        {/* Chefe de equipe da ficha: só leitura, vem do SIGA */}
        {obraValida && cam.loading && cam.source == null && (
          <p className="inline-flex items-center gap-2 text-xs text-on-surface-dim">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Buscando o chefe de equipe e os
            caminhões da obra…
          </p>
        )}
        {obraValida && cam.semChefe && (
          <Aviso tom="bad">
            <p>{cam.semChefe}</p>
          </Aviso>
        )}
        {obraValida && cam.recusa && (
          <Aviso tom="bad">
            <p>{cam.recusa}</p>
          </Aviso>
        )}
        {obraValida && !cam.semChefe && !cam.recusa && !(cam.loading && cam.source == null) && (
          <div>
            <ReadOnlyRow
              label="Chefe de equipe"
              value={cam.chefe?.nome ?? store.chefeEquipeNome ?? '—'}
            />
            {!cam.loading && cam.source === 'cache' && (
              <p className="mt-1 text-xs text-warn">
                Sem rede: último chefe conhecido da obra. Será confirmado no envio.
              </p>
            )}
            {!cam.loading && cam.source == null && cam.error && (
              <p className="mt-1 text-xs text-warn">
                Sem rede: o chefe de equipe será definido pelo servidor no envio.
              </p>
            )}
          </div>
        )}

        <PickerField
          label="Caminhão *"
          value={
            store.mveId != null
              ? `${rotuloCaminhao(store.mvePrefixo, store.mvePlaca)}${store.mveProprio ? ' · frota própria' : ''}`
              : 'Selecionar…'
          }
          onClick={() => setPicker('mve')}
          empty={store.mveId == null}
          erro={
            tentou && store.obraSigaId != null && store.mveId == null
              ? 'Escolha o caminhão para continuar.'
              : null
          }
          hint={
            !obraValida
              ? 'Escolha a obra primeiro.'
              : !cam.loading && cam.source === 'cache'
                ? cam.cacheDt
                  ? `Sem rede: lista de caminhões guardada em ${dataBR(cam.cacheDt)}. Vínculo e contrato serão conferidos no envio.`
                  : 'Sem rede: lista de caminhões guardada no aparelho. Vínculo e contrato serão conferidos no envio.'
                : !cam.loading && cam.source == null && cam.error
                  ? 'Sem rede e sem a lista de caminhões desta obra no aparelho. Conecte-se à internet e tente de novo.'
                  : undefined
          }
        />

        {store.mveId != null && store.mveProprio && (
          <Aviso tom="info" titulo="Caminhão da frota própria">
            <p>
              As viagens entram na parte diária deste caminhão no dia. Se ela ainda não foi lançada,
              o servidor guarda a ficha e grava sozinho quando for. O número da ficha é dado pelo
              servidor, como nos caminhões de terceiro.
            </p>
          </Aviso>
        )}

        {/* Conferência das regras do SIGA para o caminhão escolhido */}
        {conferindo && (
          <p className="inline-flex items-center gap-2 text-xs text-on-surface-dim">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Conferindo as regras do SIGA…
          </p>
        )}
        {store.mveId != null && precheck.bloqueios.length > 0 && (
          <Aviso tom="bad" titulo="O SIGA não aceita esta ficha">
            <ul className="list-disc space-y-0.5 pl-5">
              {precheck.bloqueios.map((b) => (
                <li key={b.code}>{b.message}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {store.mveId != null && precheck.avisos.length > 0 && (
          <Aviso tom="warn">
            <ul className="space-y-0.5">
              {precheck.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {store.mveId != null && precheck.message && (
          <p className="text-xs text-warn">{precheck.message}</p>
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
          {conferindo ? 'Conferindo as regras do SIGA…' : 'Continuar para as viagens'}
        </Button>
      </div>

      {picker === 'obra' && (
        <PickerSheet<ObraSiga>
          open
          title="Obra do SIGA"
          // as que recebem ficha primeiro; as outras aparecem como indisponíveis
          items={[...obras.filter((o) => o.tipo != null), ...obras.filter((o) => o.tipo == null)]}
          label={(o) => o.nome}
          sublabel={(o) =>
            [
              o.codigo,
              o.tipo != null
                ? o.tipo === 'R'
                  ? 'Rodoviária'
                  : 'Urbana'
                : `Indisponível para o Carreteiro${o.tipoNome ? ` (${o.tipoNome})` : ''}`,
            ]
              .filter(Boolean)
              .join(' · ')
          }
          onPick={escolherObra}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar obra"
          emptyMessage={
            cat.loading
              ? 'Buscando as obras do SIGA…'
              : cat.recusa
                ? cat.recusa
                : cat.catalogo == null
                  ? 'Sem rede e sem a lista de obras do SIGA no aparelho. Conecte-se à internet e tente de novo.'
                  : 'Nenhuma obra ativa do SIGA liberada para você neste projeto.'
          }
          header={
            !cat.loading && cat.source === 'cache' ? (
              <p className="px-4 pb-2 text-xs text-warn">Sem rede: lista guardada no aparelho.</p>
            ) : null
          }
        />
      )}
      {picker === 'mve' && (
        <PickerSheet<CaminhaoSiga>
          open
          title="Caminhão"
          items={podeEscolherCaminhao ? cam.caminhoes : []}
          label={(m) => rotuloCaminhao(m.prefixo, m.placa)}
          sublabel={(m) =>
            [m.proprio ? 'Frota própria' : null, m.marca, m.modelo].filter(Boolean).join(' · ') ||
            null
          }
          onPick={escolherCaminhao}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar por prefixo ou placa"
          emptyMessage={caminhaoVazio}
          header={
            cam.loading && cam.source != null ? (
              <p className="flex items-center gap-2 px-4 pb-2 text-xs text-on-surface-dim">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Atualizando a lista…
              </p>
            ) : !cam.loading && cam.source === 'cache' ? (
              <p className="px-4 pb-2 text-xs text-warn">
                Sem rede: lista guardada
                {cam.cacheDt ? ` em ${dataBR(cam.cacheDt)}` : ' no aparelho'}. Vínculo e contrato
                serão conferidos no envio.
              </p>
            ) : null
          }
        />
      )}
    </main>
  )
}
