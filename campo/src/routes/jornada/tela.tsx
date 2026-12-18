import { useEffect, useId, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Camera, Check, Clock, MapPin } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useEixos } from '@/core/db/daos'
import {
  isUsablePosition,
  watchCurrentPosition,
  type FixedPosition,
} from '@/core/location/GeolocationProvider'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { ContadorInteiro } from '@/features/common/ContadorInteiro'
import { CompartilharSheet } from '@/features/demandas/CompartilharSheet'
import {
  arquivoDaSelfie,
  salvarJornada,
  useJornadaDaObra,
  useRenovarJornada,
  useSelfies,
} from '@/features/jornada/useJornada'
import {
  efetivoInicial,
  efetivoVazio,
  faltas,
  horaDe,
  modoDaJornada,
  quantidadeValida,
  resumoDoEfetivo,
  textoDaJornada,
  totais,
} from '@/features/jornada/regras'
import { Concluido } from '@/features/tarefas/Concluido'
import { Passo, TelaTarefa } from '@/features/tarefas/TelaTarefa'
import { envioDaTarefa } from '@/features/tarefas/regras'
import type { ContextoFoto } from '@/routes/fotos/capture'
import type { OutJornada } from '@/core/db/entities'
import { eixoMaisPerto, longeDaRodovia } from '@/lib/eixoGps'
import { linhaDoKm } from '@/lib/estaca'
import { formatBR } from '@/lib/datas'
import { contar } from '@/lib/texto'
import { uuidv7 } from '@/lib/uuidv7'
import { useVoltar } from '@/lib/voltar'
import { cn } from '@/lib/cn'
import type { LinhaEfetivo } from '@/types/jornada'

/** O rascunho da tela (o id da jornada e o efetivo) sobrevive à ida até a câmera e à volta. */
interface Rascunho {
  id: string
  efetivo: LinhaEfetivo[]
}
const chaveDoRascunho = (obraId: string, equipeId: string, dia: string) => `campo.jornada.${obraId}.${equipeId}.${dia}`

function lerRascunho(chave: string): Rascunho | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(chave) ?? 'null') as Rascunho | null
    return r && typeof r.id === 'string' && Array.isArray(r.efetivo) ? r : null
  } catch {
    return null
  }
}

/**
 * Abrir a jornada de uma equipe (migração 0122 do web): dois passos numerados, como a tela da tarefa. 1 Efetivo de
 * hoje — cada função e equipamento do padrão do tipo de equipe, com − e +; se ninguém faltou, nada a mexer. 2 Selfie
 * da equipe — a câmera abre na da frente. "Abrir a jornada" grava no aparelho (vai sozinho quando tiver internet) e
 * abre a tela de compartilhar (a selfie e o efetivo, pelo WhatsApp). No mesmo dia, a tela reabre com o que foi lançado
 * para corrigir; a selfie anterior vale se não tirar outra.
 */
export function JornadaRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const { equipeId } = useParams<{ equipeId: string }>()
  const estado = useLocation().state as { compartilhar?: boolean } | null
  const obraId = session?.obraAtualId ?? null
  const dados = useJornadaDaObra(obraId)
  useRenovarJornada(obraId)
  const catalogo = useCatalogo(obraId)
  const eixos = useEixos(obraId)
  const { online } = useSyncStatus()
  const voltar = useVoltar('/')
  const faltaId = useId()
  const [posicao, setPosicao] = useState<FixedPosition | null>(null)
  const [rascunho, setRascunho] = useState<Rascunho | null>(null)
  const [salva, setSalva] = useState<OutJornada | null>(null)
  const [compartilhar, setCompartilhar] = useState(estado?.compartilhar === true)
  const [semCompartilhar, setSemCompartilhar] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)

  const j = dados?.lista.find((x) => x.equipe.equipe_id === equipeId) ?? null
  const hoje = dados?.hoje ?? ''
  const chave = obraId && equipeId && hoje ? chaveDoRascunho(obraId, equipeId, hoje) : null

  // o rascunho: o guardado nesta aba (voltou da câmera), senão o que foi lançado hoje ou o padrão da equipe
  useEffect(() => {
    if (rascunho || !j || !chave) return
    setRascunho(
      lerRascunho(chave) ?? {
        id: j.id ?? uuidv7(),
        efetivo: efetivoInicial(j.equipe.padrao, j.efetivo, modoDaJornada(j.equipe)),
      },
    )
  }, [rascunho, j, chave])
  useEffect(() => {
    if (rascunho && chave) sessionStorage.setItem(chave, JSON.stringify(rascunho))
  }, [rascunho, chave])

  // a posição de agora, para o local da jornada (o km no eixo mais perto)
  useEffect(() => {
    if (!authed) return
    return watchCurrentPosition((r) => {
      if (r.status === 'ok' && r.position) setPosicao(r.position)
    })
  }, [authed])

  const local = useMemo(() => {
    if (!posicao || !isUsablePosition(posicao) || !eixos?.length) return null
    const perto = eixoMaisPerto(eixos, posicao.lat, posicao.lng)
    if (!perto || longeDaRodovia(perto.projecao)) return null
    const l = catalogo?.locais.find((x) => x.id === perto.eixo.trechoId) ?? null
    if (!l) return null
    const metros = Math.round(perto.projecao.posicao_m)
    return { trechoId: l.id, posicaoM: metros, texto: linhaDoKm(l, metros) ?? l.nome }
  }, [posicao, eixos, catalogo])

  const { fotos: selfies, miniaturas } = useSelfies(rascunho?.id)

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />
  if (dados && !j) return <Navigate to="/" replace />
  if (!j || !rascunho) return <main className="min-h-svh bg-bg-base" aria-busy="true" />

  const equipe = j.equipe
  const selfieNova = selfies?.length ? selfies[selfies.length - 1]! : null
  const miniatura = selfieNova ? (miniaturas.find((m) => m.id === selfieNova.id) ?? null) : null
  const fotoId = selfieNova?.id ?? j.fotoId
  const correcao = j.situacao !== 'pendente'
  // como o tipo da equipe abre a jornada: com o padrão, do zero, ou só a selfie (composição fixa)
  const modo = modoDaJornada(equipe)
  const fixa = modo === 'automatica'
  // a composição fixa é sempre a do cadastro, mesmo que o rascunho guardado seja de antes
  const efetivo = fixa ? efetivoInicial(equipe.padrao, null, 'automatica') : rascunho.efetivo
  const t = totais(efetivo)
  const invalidas = efetivo.filter((l) => !quantidadeValida(l.quantidade))
  const falta = !efetivo.length
    ? 'O tipo desta equipe não tem efetivo padrão. Peça ao escritório para cadastrar'
    : invalidas.length
      ? 'Corrija as quantidades'
      : efetivoVazio(efetivo)
        ? fixa
          ? 'A composição desta equipe está zerada. Peça ao escritório para cadastrar'
          : 'Informe quem veio hoje: todas as quantidades estão em zero'
        : !fotoId
          ? 'Tire a selfie da equipe'
          : null

  // aberta agora (ou para compartilhar de novo pela tela inicial): a tela que fecha
  const fechada: { hora: string; efetivo: LinhaEfetivo[]; localTexto: string | null; fotoId: string | null } | null =
    salva
      ? { hora: horaDe(salva.abertaEm), efetivo: salva.efetivo, localTexto: salva.localTexto, fotoId: salva.fotoId ?? j.fotoId }
      : compartilhar && j.situacao !== 'pendente' && j.efetivo
        ? { hora: j.hora ?? '', efetivo: j.efetivo, localTexto: j.localTexto, fotoId: j.fotoId }
        : null
  if (fechada) {
    const texto = textoDaJornada({
      data: hoje,
      hora: fechada.hora,
      equipe: equipe.nome,
      encarregado: equipe.encarregado,
      local: fechada.localTexto,
      efetivo: fechada.efetivo,
    })
    // a jornada e a selfie que ainda estão na fila do aparelho
    const aguardando =
      (j.situacao === 'na_fila' ? 1 : 0) + (selfieNova && selfieNova.syncStatus !== 'SYNCED' ? 1 : 0)
    return (
      <main className="min-h-svh bg-bg-base">
        <Concluido
          titulo="Jornada aberta"
          rotulo={`${equipe.nome} · ${fechada.hora} · ${resumoDoEfetivo(fechada.efetivo)}`}
          envio={envioDaTarefa(aguardando, online)}
          recusa={j.situacao === 'recusada' ? j.recusa : null}
          texto={texto}
          carregarArquivos={() => arquivoDaSelfie(fechada.fotoId, equipe.nome)}
          onSemCompartilhar={() => setSemCompartilhar(true)}
          onVoltar={() => {
            if (chave) sessionStorage.removeItem(chave)
            voltar()
          }}
          voltarRotulo="Voltar ao início"
          onFechar={() => {
            setSalva(null)
            setCompartilhar(false)
          }}
        />
        {semCompartilhar && (
          <CompartilharSheet
            titulo="Compartilhar a abertura de jornada"
            descricao="A selfie e o efetivo da equipe."
            texto={texto}
            carregarArquivos={() => arquivoDaSelfie(fechada.fotoId, equipe.nome)}
            semCopiar
            onDismiss={() => setSemCompartilhar(false)}
          />
        )}
      </main>
    )
  }

  const mudar = (i: number, quantidade: number) =>
    setRascunho((r) => (r ? { ...r, efetivo: r.efetivo.map((l, k) => (k === i ? { ...l, quantidade } : l)) } : r))

  function tirarSelfie() {
    navigate('/fotos/capture', {
      state: {
        foto: {
          producaoId: null,
          direta: true,
          servicoId: null,
          servicoNome: null,
          encarregadoId: null,
          encarregadoNome: equipe.encarregado,
          equipeId: equipe.equipe_id,
          equipeNome: equipe.nome,
          localId: local?.trechoId ?? null,
          posicaoM: local?.posicaoM ?? null,
          jornada: { id: rascunho!.id, linha: 'Abertura de jornada' },
        } satisfies ContextoFoto,
        origem: `/jornada/${equipe.equipe_id}`,
      },
    })
  }

  async function abrir() {
    if (falta || gravando || !obraId) return
    setErro(null)
    setGravando(true)
    try {
      const registro = await salvarJornada({
        id: rascunho!.id,
        obraId,
        equipeId: equipe.equipe_id,
        equipeNome: equipe.nome,
        encarregadoNome: equipe.encarregado,
        data: hoje,
        abertaEm: new Date().toISOString(),
        efetivo,
        fotoId: selfieNova?.id ?? null,
        lat: posicao?.lat ?? selfieNova?.lat ?? null,
        lng: posicao?.lng ?? selfieNova?.lng ?? null,
        trechoId: local?.trechoId ?? null,
        posicaoM: local?.posicaoM ?? null,
        localTexto: local?.texto ?? j!.localTexto ?? null,
      })
      if (chave) sessionStorage.removeItem(chave)
      setSalva(registro)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.')
    } finally {
      setGravando(false)
    }
  }

  const grupos: { titulo: string; linhas: { l: LinhaEfetivo; i: number }[] }[] = [
    { titulo: 'Pessoas', linhas: efetivo.map((l, i) => ({ l, i })).filter((x) => x.l.categoria === 'mao_de_obra') },
    { titulo: 'Equipamentos', linhas: efetivo.map((l, i) => ({ l, i })).filter((x) => x.l.categoria === 'equipamento') },
  ].filter((g) => g.linhas.length)
  // na equipe que começa em zero não há "falta" na tela: ela informa quem veio, sem número sugerido
  const nFaltas = modo === 'padrao' ? faltas(efetivo).length : 0

  return (
    <TelaTarefa
      titulo={correcao ? 'Corrigir a jornada' : 'Abrir a jornada'}
      onVoltar={voltar}
      avisos={
        j.situacao === 'recusada' && (
          <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad" data-testid="recusa-jornada">
            O servidor não aceitou: {j.recusa}
          </p>
        )
      }
      resumo={
        <section aria-label="A equipe" className="space-y-0.5">
          <p className="truncate text-lg font-semibold text-on-surface">{equipe.nome}</p>
          <p className="tabular truncate text-sm text-on-surface-dim">
            {[equipe.tipo, equipe.encarregado ? `Encarregado ${equipe.encarregado}` : null, formatBR(hoje)]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="tabular flex items-center gap-1 truncate text-sm text-on-surface-dim" data-testid="local-jornada">
            <MapPin className="h-4 w-4 flex-shrink-0" aria-hidden />
            {local?.texto ?? (posicao ? 'Longe da rodovia: a jornada abre sem o km' : 'Procurando o GPS…')}
          </p>
        </section>
      }
      rodape={
        <>
          {erro && (
            <p role="alert" className="mb-2 text-center text-sm text-bad">
              {erro}
            </p>
          )}
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => void abrir()}
            disabled={!!falta || gravando}
            aria-describedby={falta ? faltaId : undefined}
            data-testid="salvar-jornada"
          >
            {gravando ? 'Gravando…' : correcao ? 'Salvar a correção' : 'Abrir a jornada'}
          </Button>
          {falta && (
            <p id={faltaId} className="mt-1 text-center text-sm text-on-surface-dim" data-testid="falta-jornada">
              {falta}.
            </p>
          )}
        </>
      }
    >
      <Passo
        numero={1}
        titulo="Efetivo de hoje"
        detalhe={`${contar(t.pessoas, 'pessoa', 'pessoas')}${nFaltas ? ` · ${contar(nFaltas, 'falta', 'faltas')}` : ''}`}
        feito={efetivo.length > 0 && !invalidas.length && !efetivoVazio(efetivo)}
        atual={modo === 'zero' && efetivoVazio(efetivo)}
        testId="passo-efetivo"
      >
        {modo === 'zero' && efetivo.length > 0 && (
          <p className="mb-2 text-sm text-on-surface-dim" data-testid="aviso-efetivo-zero">
            Informe quantas pessoas e quantos equipamentos vieram hoje.
          </p>
        )}
        {fixa && efetivo.length > 0 && (
          <p className="mb-2 text-sm text-on-surface-dim" data-testid="aviso-efetivo-fixo">
            A composição desta equipe é fixa: só tire a selfie.
          </p>
        )}
        {efetivo.length === 0 ? (
          <p className="text-sm text-on-surface-dim">
            O tipo desta equipe ainda não tem as funções e os equipamentos cadastrados no escritório.
          </p>
        ) : (
          <div className="space-y-3">
            {grupos.map((g) => (
              <div key={g.titulo}>
                <h3 className="rotulo">{g.titulo}</h3>
                <ul className="mt-1 divide-y divide-border">
                  {g.linhas.map(({ l, i }) => {
                    const mudou = modo === 'padrao' && l.padrao != null && l.quantidade !== l.padrao
                    return (
                      <li key={`${l.categoria}-${l.descricao}-${i}`} className="flex items-center gap-2 py-1.5" data-testid="linha-efetivo">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-on-surface">{l.descricao}</span>
                          {mudou && (
                            <span className="tabular block text-xs text-warn" data-testid="padrao-da-linha">
                              padrão {l.padrao}
                            </span>
                          )}
                        </span>
                        {fixa ? (
                          <span
                            className="tabular w-10 flex-shrink-0 text-right text-base font-semibold text-on-surface"
                            data-testid="quantidade-fixa"
                          >
                            {l.quantidade}
                          </span>
                        ) : (
                          <ContadorInteiro
                            id={`efetivo-${i}`}
                            rotulo={l.descricao}
                            valor={l.quantidade}
                            destaque={mudou}
                            onChange={(v) => mudar(i, v)}
                          />
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Passo>
      <Passo
        numero={2}
        titulo="Selfie da equipe"
        detalhe={selfieNova ? 'tirada agora' : j.fotoId ? 'a de hoje vale' : null}
        feito={!!fotoId}
        atual={!fotoId && efetivo.length > 0 && !efetivoVazio(efetivo)}
        testId="passo-selfie"
      >
        <div className="flex items-center gap-3">
          {miniatura?.url ? (
            <span className="relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-md border border-border bg-bg-elevated">
              <img src={miniatura.url} alt="A selfie da equipe" className="h-full w-full object-cover" data-testid="miniatura-selfie" />
              {selfieNova?.syncStatus !== 'SYNCED' && (
                <span className="absolute bottom-0.5 right-0.5 rounded bg-black/65 p-0.5 text-white" aria-hidden>
                  <Clock className="h-3 w-3" />
                </span>
              )}
            </span>
          ) : j.fotoId ? (
            <span
              className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-md border border-border bg-ok/15 text-ok"
              aria-label="Selfie de hoje já registrada"
            >
              <Check className="h-6 w-6" />
            </span>
          ) : null}
          <Button
            variant={fotoId ? 'outline' : 'primary'}
            className={cn('h-12 min-w-0 flex-1 px-2')}
            onClick={tirarSelfie}
            data-testid="tirar-selfie"
          >
            <Camera className="h-5 w-5 flex-shrink-0" aria-hidden />
            <span className="truncate">{fotoId ? 'Tirar outra selfie' : 'Tirar a selfie'}</span>
          </Button>
        </div>
      </Passo>
    </TelaTarefa>
  )
}
