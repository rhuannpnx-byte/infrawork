import { useId, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useEixos, useObra } from '@/core/db/daos'
import type { OutProducao } from '@/core/db/entities'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { depoisDasFolhas } from '@/features/common/folhaHistorico'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PickerField } from '@/features/common/fields'
import { SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import { VisorDeFoto } from '@/features/demandas/VisorDeFoto'
import { iniciarExecucao } from '@/features/execucao/execucaoRepo'
import { IniciarSheet } from '@/features/execucao/IniciarSheet'
import { useExecucoesDaObra, useRenovarExecucoes } from '@/features/execucao/useExecucao'
import { deleteFoto } from '@/features/fotos/fotoRepo'
import { rascunhoDoRegistro } from '@/features/producao/producaoRepo'
import { FolhaDaTarefa } from '@/features/tarefas/FolhaDaTarefa'
import { FolhaDeLancamento } from '@/features/tarefas/FolhaDeLancamento'
import { equipeDaTarefa, excluirLancamentoSemTarefa, lancarSemTarefa } from '@/features/tarefas/lancar'
import { PassoFotos, type FotoDaTarefa } from '@/features/tarefas/PassoFotos'
import { LinhaDoLancamento, PassoProducao } from '@/features/tarefas/PassoProducao'
import {
  TEXTO_DO_ENVIO,
  envioDaTarefa,
  linhasDaProducao,
  textoDosConcluidos,
  type LinhaDeProducao,
} from '@/features/tarefas/regras'
import { TelaTarefa } from '@/features/tarefas/TelaTarefa'
import { useFotosDosLancamentos, useLancamentos, useLancamentosSemTarefa } from '@/features/tarefas/useTarefa'
import type { ContextoFoto } from '@/routes/fotos/capture'
import { cn } from '@/lib/cn'
import { formatBR, hojeLocal, ontemLocal } from '@/lib/datas'
import { obraComOrganograma, paraProducao } from '@/lib/equipes'
import { nomeDoLado, nomeNaFrente, servicosLancaveis } from '@/lib/frentes'
import { formatarQuantidade } from '@/lib/medida'
import { useOrigem, useVoltar, useVoltarAoInicio, type Origem } from '@/lib/voltar'
import type { LadoChave, ServicoDto } from '@/types/dtos'

/**
 * A produção sem tarefa na obra montada pelo organograma: o serviço que a equipe fez e que não veio de uma demanda nem
 * da programação. Uma tela para escolher o serviço (só os da equipe), a folha do lançamento por cima e, depois de
 * salvar, a tela do que foi lançado, com as fotos. Não há sessão nem "finalizar": salvou, está lançado.
 */

const CHAVE_DA_EQUIPE = 'infrawork-campo:equipe-da-producao:'

function equipeLembrada(obraId: string | null): string | null {
  try {
    return obraId ? localStorage.getItem(CHAVE_DA_EQUIPE + obraId) : null
  } catch {
    return null
  }
}

/** "Hoje", "Ontem" ou o dia. */
function nomeDoDia(dt: string): string {
  return dt === hojeLocal() ? 'Hoje' : dt === ontemLocal() ? 'Ontem' : formatBR(dt)
}

// ----------------------------------------------------------------------------
//  1. O que foi feito?
// ----------------------------------------------------------------------------

export function ProducaoSemTarefaRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const voltar = useVoltar('/')
  // a tela do lançamento sabe se esta veio da entrada, para o "Voltar ao início" dela não deixar telas para trás
  const paraOLancado: Origem = { origem: '/producao', daEntrada: useOrigem() === '/' }
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogo = useCatalogo(obraId)
  const eixos = useEixos(obraId)
  const fila = useLancamentosSemTarefa(obraId)
  const tituloServicos = useId()
  const tituloPendentes = useId()

  const [lembrada, setLembrada] = useState<string | null>(() => equipeLembrada(obraId))
  const [servico, setServico] = useState<ServicoDto | null>(null)
  const [escolhendoEquipe, setEscolhendoEquipe] = useState(false)
  // a obra que registra o tempo de execução: o serviço escolhido é iniciado; o lançamento vem ao longo dele
  const execucoes = useExecucoesDaObra(obraId)
  useRenovarExecucoes(obraId)
  const [iniciando, setIniciando] = useState<ServicoDto | null>(null)

  if (!authed) return <Navigate to="/login" replace />
  if (obraId == null) return <Navigate to="/" replace />

  // as equipes do login: a conta da equipe tem uma só; a do encarregado escolhe entre as dele
  const equipes = paraProducao(catalogo, catalogo?.equipes ?? [])
  const equipeId =
    equipes.length === 1 ? equipes[0]!.id : equipes.some((e) => e.id === lembrada) ? lembrada : null
  const equipe = obra && equipeId ? equipeDaTarefa(obra, catalogo, equipeId) : null
  const servicos = equipe ? servicosLancaveis(catalogo, equipe.frente) : []
  const locais = paraProducao(catalogo, catalogo?.locais ?? [])
  const contador = fila ? textoDosConcluidos(fila.resumo) : null
  const pendentes = fila?.pendentes ?? []

  function escolherEquipe(id: string) {
    setLembrada(id)
    try {
      localStorage.setItem(CHAVE_DA_EQUIPE + obraId, id)
    } catch {
      /* sem espaço: só não lembra a equipe */
    }
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base" data-testid="producao-sem-tarefa">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button variant="ghost" size="icon" onClick={voltar} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Lançar produção</h1>
            <p className="tabular truncate text-xs text-on-surface-dim" data-testid="equipe-da-producao">
              {[obra?.codigo, equipes.length === 1 ? equipe?.quem.equipeNome : null].filter(Boolean).join(' · ')}
            </p>
          </div>
          <SyncStatusIndicator />
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 pb-8">
        {catalogo === undefined ? (
          <p className="text-sm text-on-surface-dim">Lendo…</p>
        ) : equipes.length === 0 ? (
          <p className="text-sm text-on-surface-dim" data-testid="sem-equipe">
            Esta conta não tem equipe nesta obra. Peça ao escritório para conferir o cadastro das equipes.
          </p>
        ) : (
          <>
            {equipes.length > 1 && (
              <PickerField
                label="Equipe"
                value={equipe?.quem.equipeNome ?? 'Escolha a equipe'}
                onClick={() => setEscolhendoEquipe(true)}
                empty={!equipe}
              />
            )}
            {equipe && (
              <section aria-labelledby={tituloServicos}>
                <h2 id={tituloServicos} className="rotulo mb-2 text-on-surface-dim">
                  {execucoes?.ligado ? 'Qual serviço?' : 'O que foi feito?'}
                </h2>
                {servicos.length === 0 ? (
                  <p className="text-sm text-on-surface-dim" data-testid="sem-servicos">
                    Esta equipe ainda não tem serviços para lançar. Peça ao escritório para conferir o tipo da equipe.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {servicos.map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => (execucoes?.ligado ? setIniciando(s) : setServico(s))}
                          data-testid="servico-da-equipe"
                          data-servico={s.id}
                          className="card-surface flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left active:bg-bg-elevated"
                        >
                          <span className="min-w-0 flex-1 font-medium text-on-surface">
                            {nomeNaFrente(s, equipe.frente)}
                          </span>
                          {s.unidade && (
                            <span className="tabular flex-shrink-0 text-sm text-on-surface-dim">{s.unidade}</span>
                          )}
                          <ChevronRight className="h-5 w-5 flex-shrink-0 text-on-surface-dim" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </>
        )}

        {pendentes.length > 0 && (
          <section aria-labelledby={tituloPendentes} data-testid="aguardando-envio">
            <h2 id={tituloPendentes} className="rotulo tabular mb-2 text-on-surface-dim">
              Aguardando envio · {pendentes.length}
            </h2>
            <ul className="space-y-2">
              {pendentes.map((p) => (
                <li key={p.id}>
                  <LancamentoPendente
                    lancamento={p}
                    onClick={() => navigate(`/producao/lancado/${p.id}`, { state: paraOLancado })}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {contador && (
          <p className="tabular border-t border-border pt-3 text-sm text-on-surface-dim" data-testid="enviados-hoje">
            {contador}
          </p>
        )}
      </div>

      {servico && equipe && (
        <FolhaDeLancamento
          servico={servico}
          inicial={null}
          equipe={equipe}
          locais={locais}
          eixos={eixos ?? []}
          rotuloSalvar="Salvar e enviar"
          gravar={lancarSemTarefa}
          onSalvo={(ids) => {
            // a folha fecha antes: navegar com ela aberta deixaria a entrada dela no meio do histórico
            setServico(null)
            depoisDasFolhas(() => navigate(`/producao/lancado/${ids.join(',')}`, { state: paraOLancado }))
          }}
          onFechar={() => setServico(null)}
        />
      )}
      {iniciando && equipe && (
        <IniciarSheet
          titulo={nomeNaFrente(iniciando, equipe.frente)}
          locais={locais}
          eixos={eixos ?? []}
          onIniciar={async (inicio) => {
            const e = await iniciarExecucao({
              obraId,
              equipeId: equipe.quem.equipeId!,
              equipeNome: equipe.quem.equipeNome ?? '',
              equipamentoId: equipe.equipamentos.length === 1 ? equipe.equipamentos[0]!.id : null,
              origem: 'avulsa',
              servicoId: iniciando.id,
              servicoNome: nomeNaFrente(iniciando, equipe.frente),
              rotulo: nomeNaFrente(iniciando, equipe.frente),
              trechoId: inicio.local?.id ?? null,
              posicaoInicioM: inicio.posicaoM,
              localTexto: inicio.localTexto,
              lat: inicio.lat,
              lng: inicio.lng,
            })
            // a folha fecha antes: navegar com ela aberta deixaria a entrada dela no meio do histórico
            setIniciando(null)
            depoisDasFolhas(() => navigate(`/execucao/${e.id}`, { state: paraOLancado }))
          }}
          onLancarDireto={() => {
            const s = iniciando
            setIniciando(null)
            depoisDasFolhas(() => setServico(s))
          }}
          onDismiss={() => setIniciando(null)}
        />
      )}
      {escolhendoEquipe && (
        <PickerSheet
          open
          title="Equipe"
          items={equipes}
          label={(e) => e.nome}
          onPick={(e) => {
            escolherEquipe(e.id)
            setEscolhendoEquipe(false)
          }}
          onDismiss={() => setEscolhendoEquipe(false)}
          searchHint="Buscar equipe"
        />
      )}
    </main>
  )
}

/** Um lançamento que ainda não subiu (ou foi recusado): abre a tela dele, para corrigir ou tirar a foto. */
function LancamentoPendente({ lancamento: p, onClick }: { lancamento: OutProducao; onClick: () => void }) {
  const recusado = p.syncStatus === 'REJEITADA'
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="lancamento-pendente"
      data-envio={recusado ? 'recusado' : 'aguardando'}
      className={cn(
        'card-surface flex w-full items-center gap-3 px-3 py-2 text-left active:bg-bg-elevated',
        recusado && 'border-bad/60',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-on-surface">{p.servicoNome}</span>
        <span className="tabular block truncate text-sm text-on-surface-dim">
          {[nomeDoDia(p.dt), p.equipamentoApelido, p.ladoNome, `${formatarQuantidade(p.quantidade)} ${p.unidade ?? ''}`.trim()]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <span className={cn('selo flex-shrink-0', recusado ? 'bg-bad/15 text-bad' : 'bg-warn/15 text-warn')}>
        {recusado ? 'Recusado' : 'Aguardando'}
      </span>
      <ChevronRight className="h-5 w-5 flex-shrink-0 text-on-surface-dim" aria-hidden />
    </button>
  )
}

// ----------------------------------------------------------------------------
//  2. O que foi lançado (e as fotos)
// ----------------------------------------------------------------------------

type Folha =
  | { tipo: 'lancar'; inicial: OutProducao | null }
  | { tipo: 'lancamentos' }
  | { tipo: 'foto'; foto: FotoDaTarefa }

export function ProducaoLancadaRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const voltar = useVoltar('/producao')
  const voltarAoInicio = useVoltarAoInicio()
  // o endereço acompanha o grupo de lançamentos; a troca leva junto de onde a tela veio
  const deOndeVeio = (useLocation().state ?? null) as Origem | null
  const { ids: idsDoEndereco = '' } = useParams()
  const ids = idsDoEndereco.split(',').filter(Boolean)
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogo = useCatalogo(obraId)
  const eixos = useEixos(obraId)
  const { online } = useSyncStatus()
  const lancamentos = useLancamentos(ids)
  const fotos = useFotosDosLancamentos(ids)
  const [folha, setFolha] = useState<Folha | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [saindo, setSaindo] = useState(false)

  if (!authed) return <Navigate to="/login" replace />
  if (obraId == null) return <Navigate to="/" replace />
  if (lancamentos === undefined || catalogo === undefined || !obra) return null
  // a tela é da obra montada pelo organograma; nas outras, a produção continua em sessões
  if (!obraComOrganograma(catalogo)) return <Navigate to="/producao" replace />

  const primeiro = lancamentos.find((p) => p.obraId === obraId)
  // excluiu o único lançamento: a tela está voltando para a escolha do serviço
  if (!primeiro && saindo) return null
  if (!primeiro) {
    return (
      <main className="flex min-h-svh flex-col bg-bg-base">
        <header className="border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <Button variant="ghost" size="icon" onClick={voltar} aria-label="Voltar">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <h1 className="text-base font-semibold text-on-surface">Produção</h1>
          </div>
        </header>
        <div className="mx-auto w-full max-w-2xl space-y-3 p-4">
          <p className="text-sm text-on-surface-dim" data-testid="lancamento-fora-do-aparelho">
            Este lançamento não está mais no aparelho: já foi enviado ou foi excluído.
          </p>
          <Button variant="outline" className="w-full" onClick={voltar}>
            Voltar
          </Button>
        </div>
      </main>
    )
  }

  const doGrupo = lancamentos.filter((p) => p.obraId === obraId)
  const equipe = equipeDaTarefa(obra, catalogo, primeiro.equipeId, primeiro.frenteId ?? null)
  const servico =
    servicosLancaveis(catalogo, equipe?.frente ?? null).find((s) => s.id === primeiro.servicoId) ??
    rascunhoDoRegistro(primeiro).servico
  const locais = paraProducao(catalogo, catalogo?.locais ?? [])
  const linhas = linhasDaProducao([], doGrupo)
  const porId = new Map(doGrupo.map((p) => [p.id, p]))
  const local = primeiro.localId ? locais.find((l) => l.id === primeiro.localId) : null
  const nomeLado = (lado: LadoChave) => nomeDoLado(local, lado)
  const aguardando =
    linhas.filter((l) => l.envio === 'aguardando').length + fotos.filter((f) => f.syncStatus !== 'SYNCED').length
  const recusados = linhas.filter((l) => l.envio === 'recusado')
  const endereco = `/producao/lancado/${ids.join(',')}`

  function abrirLinha(linha: LinhaDeProducao) {
    const registro = porId.get(linha.id)
    if (registro && linha.editavel) setFolha({ tipo: 'lancar', inicial: registro })
  }

  function fotografar() {
    navigate('/fotos/capture', {
      state: {
        foto: {
          producaoId: primeiro!.id,
          // a foto do lançamento não pergunta nada: o serviço, a equipe e o local são os dele
          direta: true,
          servicoId: primeiro!.servicoId,
          servicoNome: primeiro!.servicoNome,
          encarregadoId: primeiro!.encarregadoId,
          encarregadoNome: primeiro!.encarregadoNome,
          equipeId: primeiro!.equipeId,
          equipeNome: primeiro!.equipeNome,
          localId: local?.tipo === 'eixo' ? local.id : null,
          posicaoM: primeiro!.posicaoInicioM,
          ladoNome: primeiro!.ladoNome ?? null,
        } satisfies ContextoFoto,
        origem: endereco,
      },
    })
  }

  async function excluir(id: string) {
    const herdeiro = doGrupo.find((p) => p.id !== id)?.id ?? null
    await excluirLancamentoSemTarefa(id, herdeiro)
    const restantes = ids.filter((x) => x !== id)
    if (restantes.length === 0) setSaindo(true)
    // o endereço acompanha o grupo; sem nenhum lançamento, volta para a escolha do serviço. Só depois de a folha
    // sair do histórico: a troca feita com ela aberta deixaria o endereço antigo para o voltar do aparelho
    depoisDasFolhas(() => {
      if (restantes.length) navigate(`/producao/lancado/${restantes.join(',')}`, { replace: true, state: deOndeVeio })
      else voltar()
    })
  }

  return (
    <>
      <TelaTarefa
        titulo="Produção lançada"
        onVoltar={voltar}
        avisos={
          <>
            {recusados.map((l) => (
              <p
                key={l.id}
                role="alert"
                className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad"
                data-testid="recusa-do-lancamento"
              >
                O servidor recusou: {l.motivo ?? 'sem o motivo'}. Toque no lançamento para corrigir.
              </p>
            ))}
            {erro && (
              <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
                {erro}
              </p>
            )}
          </>
        }
        resumo={
          <section aria-label="O que foi lançado" data-testid="o-que-foi-lancado">
            <p className="text-base font-semibold leading-snug text-on-surface">
              {nomeNaFrente(servico, equipe?.frente)}
            </p>
            <p className="truncate text-sm text-on-surface-dim">
              {[primeiro.equipeNome, nomeDoDia(primeiro.dt), primeiro.localNome].filter(Boolean).join(' · ')}
            </p>
            <p className="mt-1 text-sm text-on-surface-dim" role="status" data-testid="envio-do-lancamento">
              {TEXTO_DO_ENVIO[envioDaTarefa(aguardando, online)]}
            </p>
          </section>
        }
        rodape={
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              className="min-h-[48px] px-2"
              onClick={voltarAoInicio}
              data-testid="voltar-para-o-inicio"
            >
              Voltar ao início
            </Button>
            <Button
              variant={fotos.length > 0 ? 'primary' : 'outline'}
              className="min-h-[48px] px-2"
              onClick={voltar}
              data-testid="lancar-outro"
            >
              Lançar outro
            </Button>
          </div>
        }
      >
        <PassoProducao
          numero={1}
          atual={false}
          servico={[nomeNaFrente(servico, equipe?.frente), servico.unidade].filter(Boolean).join(' · ')}
          linhas={linhas}
          faltam={[]}
          nomeDoLado={nomeLado}
          onLancar={() => setFolha({ tipo: 'lancar', inicial: null })}
          motivo={equipe ? null : 'A equipe deste lançamento não está mais nesta conta'}
          onAbrir={abrirLinha}
          onVerTodos={() => setFolha({ tipo: 'lancamentos' })}
        />
        <PassoFotos
          numero={2}
          atual={fotos.length === 0}
          fotos={fotos}
          doServidor={0}
          onFoto={fotografar}
          onAbrir={(foto) => setFolha({ tipo: 'foto', foto })}
        />
      </TelaTarefa>

      {folha?.tipo === 'lancamentos' && (
        <FolhaDaTarefa titulo="Lançamentos" onDismiss={() => setFolha(null)} testId="lancamentos-da-tarefa">
          <ul className="divide-y divide-border">
            {linhas.map((l) => (
              <li key={l.id}>
                <LinhaDoLancamento linha={l} nomeDoLado={nomeLado} onAbrir={abrirLinha} />
                {l.motivo && <p className="pb-1 text-xs text-bad">{l.motivo}</p>}
              </li>
            ))}
          </ul>
        </FolhaDaTarefa>
      )}
      {folha?.tipo === 'lancar' && equipe && (
        <FolhaDeLancamento
          servico={servico}
          inicial={folha.inicial}
          equipe={equipe}
          locais={locais}
          eixos={eixos ?? []}
          // o outro lançamento do mesmo serviço começa no mesmo local (o outro lado da pista, o trecho seguinte)
          sugestao={
            folha.inicial
              ? null
              : {
                  localId: primeiro.localId,
                  localNome: primeiro.localNome,
                }
          }
          rotuloSalvar={folha.inicial ? 'Salvar a correção' : 'Salvar e enviar'}
          gravar={lancarSemTarefa}
          excluir={excluir}
          onSalvo={(novos) => {
            setFolha(null)
            const todos = [...ids, ...novos.filter((id) => !ids.includes(id))]
            if (todos.length !== ids.length)
              depoisDasFolhas(() =>
                navigate(`/producao/lancado/${todos.join(',')}`, { replace: true, state: deOndeVeio }),
              )
          }}
          onFechar={() => setFolha(null)}
        />
      )}
      {folha?.tipo === 'foto' && folha.foto.url && (
        <VisorDeFoto
          url={folha.foto.url}
          titulo={`${servico.descricao} · foto`}
          onFechar={() => setFolha(null)}
          acao={
            folha.foto.syncStatus === 'PENDING' || folha.foto.syncStatus === 'FAILED'
              ? {
                  rotulo: 'Excluir esta foto',
                  onClick: () => {
                    const id = folha.foto.id
                    setFolha(null)
                    void deleteFoto(id).catch((e) =>
                      setErro(e instanceof Error ? e.message : 'A foto não pôde ser excluída.'),
                    )
                  },
                }
              : undefined
          }
        />
      )}
    </>
  )
}
