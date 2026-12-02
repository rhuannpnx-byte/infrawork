import { useEffect, useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Loader2, X } from 'lucide-react'
import { useSession } from '@/core/auth/SessionStore'
import {
  useEixosGuardados,
  useEvidenciasGuardadas,
  useListasDemandasGuardadas,
  useObras,
  useProgramacoesGuardadas,
} from '@/core/db/daos'
import { precisaDaProgramacao, precisaDasDemandas } from '@/core/offline/prontidao'
import { segundaDaSemana, somarDias } from '@/features/programacao/regras'
import { hojeLocal } from '@/lib/datas'
import { contar } from '@/lib/texto'
import { locaisComEixo, precisaDosEixos } from '@/lib/frentes'
import { db } from '@/core/db/dexie'
import type { CatCatalogo } from '@/core/db/entities'
import {
  MODULOS_DE_PACOTE,
  NOME_DO_MODULO,
  quandoGuardado,
  tamanhoLegivel,
  type PacoteEstado,
} from '@/core/offline/pacotes'
import { moduloLigado, sincronizarPacotes, usePacotesAndamento } from '@/core/offline/pacotesSync'
import { useEstadosDosPacotes } from '@/core/offline/usePacotes'
import {
  estadoDoArmazenamento,
  requestPersistentStorage,
  type EstadoDoArmazenamento,
} from '@/core/platform/persistStorage'
import { refreshAllCatalogs } from '@/core/sync/catalogSync'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { Button } from '@/core/ui/Button'
import { cn } from '@/lib/cn'
import { itensDaParteDiaria, itensDoCarreteiro } from './itensDosPacotes'
import { useFolha } from './useFolha'

/**
 * "Dados no aparelho": o que o app tem guardado para lançar sem internet, por obra e por módulo, com a data e a
 * hora de cada parte, o estado do armazenamento do navegador e o botão que manda atualizar tudo agora. Abre pela
 * linha "Funciona sem sinal" da tela inicial.
 */
export function DadosNoAparelhoSheet({ onDismiss }: { onDismiss: () => void }) {
  const folhaRef = useFolha(true, onDismiss)
  const tituloId = useId()
  const session = useSession()
  const obras = useObras()
  const catalogos = useLiveQuery(() => db.cat_catalogo.toArray(), [])
  const eixos = useEixosGuardados()
  const demandas = useListasDemandasGuardadas()
  const evidencias = useEvidenciasGuardadas()
  const programacoes = useProgramacoesGuardadas()
  const estados = useEstadosDosPacotes()
  const andamento = usePacotesAndamento()
  const { online } = useSyncStatus()
  const [armazenamento, setArmazenamento] = useState<EstadoDoArmazenamento | null>(null)
  const [atualizando, setAtualizando] = useState(false)
  const [falha, setFalha] = useState<string | null>(null)

  // ao abrir, pede de novo ao navegador que não apague os dados (ele pode ter negado antes) e lê como ficou;
  // lê de novo quando um download termina (o espaço em uso muda)
  useEffect(() => {
    let vivo = true
    void requestPersistentStorage()
      .then(() => estadoDoArmazenamento())
      .then((e) => {
        if (vivo) setArmazenamento(e)
      })
    return () => {
      vivo = false
    }
  }, [andamento.rodando])

  async function atualizar() {
    setAtualizando(true)
    setFalha(null)
    try {
      // forçado: a tela inicial só renova o catálogo de vez em quando
      await refreshAllCatalogs()
      await sincronizarPacotes({ forcar: true, motivo: 'atualizar agora' })
    } catch {
      setFalha('Não foi possível atualizar agora. Confira a internet e tente de novo.')
    } finally {
      setAtualizando(false)
    }
  }

  const ordem = [...(obras ?? [])].sort((a, b) =>
    a.id === session?.obraAtualId ? -1 : b.id === session?.obraAtualId ? 1 : 0,
  )
  const ocupado = atualizando || andamento.rodando
  const motivoSemAtualizar = !online ? 'Sem internet' : undefined

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={onDismiss}
    >
      <div
        ref={folhaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className="folha-flutuante flex max-h-[90dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-start justify-between border-b border-border px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1 pr-2">
            <h2 id={tituloId} className="text-lg font-semibold text-on-surface">
              Dados no aparelho
            </h2>
            <p className="mt-0.5 text-xs text-on-surface-dim">
              O que está guardado para lançar sem internet. O app atualiza sozinho quando há rede.
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {ordem.length === 0 && (
            <p className="text-sm text-on-surface-dim">Nenhuma obra liberada neste aparelho.</p>
          )}
          {ordem.map((obra) => (
            <ObraGuardada
              key={obra.id}
              codigo={obra.codigo}
              nome={obra.nome}
              atual={obra.id === session?.obraAtualId}
              catalogo={(catalogos ?? []).find((c) => c.obraId === obra.id) ?? null}
              estados={(estados ?? []).filter((e) => e.obraId === obra.id)}
              eixos={(eixos ?? []).filter((e) => e.obraId === obra.id)}
              demandas={(demandas ?? []).find((d) => d.obraId === obra.id) ?? null}
              evidencias={evidencias ? evidencias.filter((e) => e.obraId === obra.id) : null}
              programacao={(programacoes ?? []).find((x) => x.obraId === obra.id) ?? null}
              baixando={(modulo) =>
                andamento.rodando &&
                andamento.fila.some((a) => a.obraId === obra.id && a.modulo === modulo)
              }
            />
          ))}

          <section>
            <h3 className="rotulo text-accent">Armazenamento</h3>
            <dl className="mt-1 space-y-1 text-sm text-on-surface">
              <div>
                <dt className="sr-only">Proteção</dt>
                <dd data-testid="armazenamento-protegido">
                  {armazenamento == null
                    ? 'Lendo…'
                    : armazenamento.persistente === true
                      ? 'Protegido: o navegador não apaga estes dados sozinho.'
                      : armazenamento.persistente === false
                        ? 'Não protegido: o navegador pode apagar estes dados se o aparelho ficar sem espaço. Instale o app na tela inicial do celular para proteger.'
                        : 'Este navegador não informa se protege os dados guardados.'}
                </dd>
              </div>
              {armazenamento?.usado != null && (
                <div className="tabular text-xs text-on-surface-dim">
                  <dt className="sr-only">Espaço</dt>
                  <dd>
                    Em uso: {tamanhoLegivel(armazenamento.usado)}
                    {armazenamento.limite ? ` de ${tamanhoLegivel(armazenamento.limite)}` : ''}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {falha && (
            <p role="alert" className="text-sm text-bad">
              {falha}
            </p>
          )}
        </div>

        <div className="border-t border-border p-4 pb-safe-plus-4">
          <Button
            variant="primary"
            size="lg"
            className="w-full gap-2"
            onClick={() => void atualizar()}
            disabled={ocupado || !online}
            title={motivoSemAtualizar}
          >
            {ocupado && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
            {ocupado ? 'Atualizando…' : 'Atualizar agora'}
          </Button>
          {!online && (
            <p className="mt-2 text-center text-xs text-on-surface-dim">
              Sem internet: o app usa o que está guardado e atualiza quando a rede voltar.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function ObraGuardada({
  codigo,
  nome,
  atual,
  catalogo,
  estados,
  eixos,
  demandas,
  evidencias,
  programacao,
  baixando,
}: {
  codigo: string
  nome: string
  atual: boolean
  catalogo: CatCatalogo | null
  estados: PacoteEstado[]
  eixos: { trechoId: string; fetchedAt: number }[]
  /** a lista de demandas guardada da obra (contagens) */
  demandas: {
    fetchedAt: number
    semSuporte?: boolean
    tipos: number
    itens: number
    pendentes: number
    evidencias: number
  } | null
  /** as fotos de evidência guardadas da obra (null = ainda lendo) */
  evidencias: { bytes: number }[] | null
  /** a programação semanal guardada da obra (contagens por semana) */
  programacao: {
    fetchedAt: number
    semSuporte?: boolean
    itens: number
    semanas: { inicio: string; itens: number }[]
  } | null
  baixando: (modulo: PacoteEstado['modulo']) => boolean
}) {
  const modulos = MODULOS_DE_PACOTE.filter((m) => moduloLigado(catalogo, m))
  // o eixo de cada rodovia (o km pela posição do celular), na obra que usa
  const comEixo = catalogo && precisaDosEixos(catalogo) ? locaisComEixo(catalogo) : []
  const guardados = comEixo.filter((l) => eixos.some((e) => e.trechoId === l.id))
  const eixosDesde = guardados.length
    ? Math.min(...eixos.filter((e) => comEixo.some((l) => l.id === e.trechoId)).map((e) => e.fetchedAt))
    : null
  return (
    <section data-testid="obra-guardada">
      <h3 className="rotulo text-accent">
        {codigo}
        {atual ? ' · obra atual' : ''}
      </h3>
      <p className="truncate text-xs text-on-surface-dim">{nome}</p>
      <dl className="mt-1 divide-y divide-border">
        <Linha
          rotulo="Produção, Viagens e Fotos"
          valor={catalogo ? quandoGuardado(catalogo.fetchedAt) : 'Ainda não baixado'}
          falta={!catalogo}
        />
        {comEixo.length > 0 && (
          <Linha
            rotulo="Km pela posição"
            valor={
              guardados.length === comEixo.length && eixosDesde != null
                ? quandoGuardado(eixosDesde)
                : 'Ainda não baixado'
            }
            apoio={`${guardados.length} de ${comEixo.length} ${comEixo.length === 1 ? 'eixo' : 'eixos'}: ${comEixo.map((l) => l.nome).join(', ')}`}
            falta={guardados.length < comEixo.length}
          />
        )}
        {catalogo &&
          precisaDasDemandas(catalogo, demandas) && (
            <Linha
              rotulo="Demandas do cliente"
              valor={demandas ? quandoGuardado(demandas.fetchedAt) : 'Ainda não baixado'}
              apoio={
                demandas
                  ? [
                      `${demandas.pendentes} ${demandas.pendentes === 1 ? 'item pendente' : 'itens pendentes'}`,
                      demandas.evidencias > 0 && evidencias
                        ? `fotos do pedido: ${evidencias.length} de ${demandas.evidencias}${
                            evidencias.length
                              ? ` (${tamanhoLegivel(evidencias.reduce((s, e) => s + e.bytes, 0))})`
                              : ''
                          }`
                        : null,
                      evidencias && evidencias.length < demandas.evidencias
                        ? 'as que faltam baixam com rede (até o limite de espaço)'
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : null
              }
              falta={!demandas}
            />
          )}
        {catalogo && precisaDaProgramacao(catalogo, programacao) && (
          <Linha
            rotulo="Programação da semana"
            valor={programacao ? quandoGuardado(programacao.fetchedAt) : 'Ainda não baixado'}
            apoio={programacao ? semanasGuardadas(programacao.semanas) : null}
            falta={!programacao}
          />
        )}
        {modulos.map((modulo) => {
          const e = estados.find((x) => x.modulo === modulo) ?? null
          const itens =
            modulo === 'carreteiro' ? itensDoCarreteiro(e?.itens) : itensDaParteDiaria(e?.itens)
          const guardado = e?.baixadoEm != null
          return (
            <Linha
              key={modulo}
              rotulo={NOME_DO_MODULO[modulo]}
              valor={
                guardado
                  ? [quandoGuardado(e.baixadoEm!), e.bytes != null ? tamanhoLegivel(e.bytes) : null]
                      .filter(Boolean)
                      .join(' · ')
                  : baixando(modulo)
                    ? 'Baixando…'
                    : 'Ainda não baixado'
              }
              apoio={
                guardado
                  ? [
                      itens,
                      baixando(modulo) ? 'atualizando…' : null,
                      e.erro?.tipo === 'recusa' ? `o SIGA recusou a atualização: ${e.erro.mensagem}` : null,
                      e.erro?.tipo === 'rede' ? 'a última atualização não chegou ao servidor' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : (e?.erro?.mensagem ?? null)
              }
              falta={!guardado}
            />
          )
        })}
      </dl>
    </section>
  )
}

function Linha({
  rotulo,
  valor,
  apoio,
  falta,
}: {
  rotulo: string
  valor: string
  apoio?: string | null
  falta?: boolean
}) {
  // dt e dd filhos diretos do grupo (o leitor de tela lê o par; o axe cobra): o apoio é mais um dd, na linha de baixo
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
      <dt className="text-sm text-on-surface">{rotulo}</dt>
      <dd
        className={cn('tabular flex-shrink-0 text-sm', falta ? 'text-warn' : 'text-on-surface-dim')}
      >
        {valor}
      </dd>
      {apoio && <dd className="mt-0.5 w-full text-xs text-on-surface-dim">{apoio}</dd>}
    </div>
  )
}

/** "semana atual: 3 trechos · próxima: 2 trechos" (pela data de hoje), ou "nenhum trecho programado". */
function semanasGuardadas(semanas: { inicio: string; itens: number }[]): string {
  const seg = segundaDaSemana(hojeLocal())
  const atual = semanas.find((s) => s.inicio === seg)?.itens ?? 0
  const proxima = semanas.find((s) => s.inicio === somarDias(seg, 7))?.itens ?? 0
  if (!atual && !proxima) return 'nenhum trecho programado na semana atual nem na próxima'
  return [
    `semana atual: ${contar(atual, 'trecho', 'trechos')}`,
    `próxima: ${contar(proxima, 'trecho', 'trechos')}`,
  ].join(' · ')
}
