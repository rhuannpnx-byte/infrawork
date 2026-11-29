import { useMemo, useState, type ReactNode } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { Badge } from '@/components/ui/badge'
import { Carregando, ErroConsulta, Vazio } from '@/components/ui/estado'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { formatNumber } from '@/lib/format'
import { contar } from '@/lib/rotulos'
import {
  useCapacidadesDoEscopo,
  useDocumentosSiga,
  useVinculoSiga,
  type DocumentoSiga
} from '@/features/integracoes/hooks'

type Filtro = 'todos' | 'carreteiro' | 'parte_diaria'

const TIPO: Record<DocumentoSiga['tipo'], string> = {
  carreteiro: 'Carreteiro',
  parte_diaria_mve: 'Parte Diária',
  parte_diaria_epp: 'Pequeno porte'
}
const ESTADO: Record<
  DocumentoSiga['estado'],
  { rotulo: string; variante: 'success' | 'accent' | 'warn' | 'danger'; titulo: string }
> = {
  enviado: { rotulo: 'Gravado no SIGA', variante: 'success', titulo: 'Está gravado no SIGA' },
  simulado: {
    rotulo: 'Simulado',
    variante: 'accent',
    titulo: 'Conferido e calculado pelo SIGA, sem gravar (módulo em simulação)'
  },
  aguardando: {
    rotulo: 'Aguardando',
    variante: 'warn',
    titulo:
      'Ficha de caminhão da frota própria, guardada: entra no SIGA sozinha quando a Parte Diária do caminhão no dia for lançada'
  },
  recusado: {
    rotulo: 'Não gravado',
    variante: 'danger',
    titulo:
      'A ficha esperou a Parte Diária e não entrou no SIGA (expirou, ou o SIGA recusou). As viagens precisam ser lançadas de novo'
  }
}

/**
 * O que explica a situação de uma ficha de frota própria: o que falta para entrar (aguardando), por que não entrou
 * (não gravado) ou, em simulação, o que aconteceria com ela. null nos outros lançamentos.
 */
function notaDaSituacao(d: DocumentoSiga): string | null {
  const r = d.resposta ?? {}
  const motivo = typeof r.motivo === 'string' && r.motivo.trim() !== '' ? r.motivo : null
  if (d.estado === 'aguardando') return motivo ? `Falta: ${motivo}` : 'Falta a Parte Diária do dia.'
  if (d.estado === 'recusado') {
    const erro = (r.error ?? {}) as { message?: unknown }
    return typeof erro.message === 'string' ? `Motivo: ${erro.message}` : null
  }
  if (d.estado === 'simulado' && r.proprio === true)
    return r.aguardariaParteDiaria === true
      ? `Se fosse gravada, ficaria aguardando a Parte Diária. ${motivo ?? ''}`.trim()
      : 'Se fosse gravada, entraria na Parte Diária do dia, já lançada.'
  return null
}
const CABECALHO =
  'border-b border-border bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const dataHora = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })

/** O que o app de campo enviou ao SIGA nesta obra: fichas de carreteiro e partes diárias. Só consulta. */
export function AcompanhamentoSigaLancamentosPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio']} pageTitle="Lançamentos no SIGA">
      <RequireObra pageTitle="Lançamentos no SIGA">
        <Inner />
      </RequireObra>
    </RequireRole>
  )
}

function Inner(): ReactNode {
  const obraId = useCurrentScope().obraId!
  const capacidades = useCapacidadesDoEscopo()
  const vinculo = useVinculoSiga(obraId)
  const ativo = !!capacidades?.integracao_siga && !!vinculo.data
  const documentos = useDocumentosSiga(obraId, ativo)
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [aberto, setAberto] = useState<string | null>(null)

  const linhas = useMemo(
    () =>
      (documentos.data ?? []).filter(
        (d) =>
          filtro === 'todos' ||
          (filtro === 'carreteiro' ? d.tipo === 'carreteiro' : d.tipo !== 'carreteiro')
      ),
    [documentos.data, filtro]
  )

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Lançamentos no SIGA"
        subtitle="Fichas de carreteiro e partes diárias que o app de campo enviou ao SIGA nesta obra."
      />
      <div className="flex-1 space-y-5 overflow-auto p-5">
        {capacidades === null || vinculo.isLoading || (ativo && documentos.isLoading) ? (
          <Carregando />
        ) : !capacidades.integracao_siga || !vinculo.data ? (
          <Vazio>
            Esta obra não está ligada ao SIGA. O Carreteiro e a Parte Diária do SIGA são lançados
            pelo app de campo em obras ligadas a um projeto de lá.
          </Vazio>
        ) : documentos.error ? (
          <ErroConsulta
            erro={documentos.error}
            oQue="os lançamentos no SIGA"
            aoTentar={() => void documentos.refetch()}
          />
        ) : (
          <Secao
            titulo="Enviados pelo app de campo"
            nota={
              linhas.length > 0
                ? contar(linhas.length, 'lançamento', 'lançamentos')
                : 'Alterar e excluir depois de enviado é no SIGA.'
            }
            acoes={
              <Segmentado
                rotulo="Tipo de lançamento"
                tamanho="sm"
                valor={filtro}
                opcoes={[
                  { valor: 'todos', rotulo: 'Todos' },
                  { valor: 'carreteiro', rotulo: 'Carreteiro' },
                  { valor: 'parte_diaria', rotulo: 'Parte Diária' }
                ]}
                aoMudar={setFiltro}
              />
            }
          >
            {linhas.length === 0 ? (
              <Vazio>
                Nenhum lançamento ainda. As fichas de carreteiro e as partes diárias enviadas pelo
                app de campo aparecem aqui, com o que o SIGA calculou.
              </Vazio>
            ) : (
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-sm" data-testid="siga-documentos">
                  <thead>
                    <tr className={CABECALHO}>
                      <th className="whitespace-nowrap px-3 py-2 text-left">Enviado em</th>
                      <th className="px-3 py-2 text-left">Tipo</th>
                      <th className="px-3 py-2 text-left">Lançamento</th>
                      <th className="px-3 py-2 text-left">Ficha</th>
                      <th className="whitespace-nowrap px-3 py-2 text-right">Valor (R$)</th>
                      <th className="whitespace-nowrap px-3 py-2 text-left">Quem lançou</th>
                      <th className="px-3 py-2 text-left">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhas.map((d) => {
                      const r = d.resposta ?? {}
                      const nota = notaDaSituacao(d)
                      const valor =
                        typeof r.valorFicha === 'number'
                          ? r.valorFicha
                          : d.tipo === 'parte_diaria_epp' && typeof r.valor === 'number'
                            ? r.valor
                            : null
                      return (
                        <tr key={d.id} className="border-b border-border align-top last:border-b-0">
                          <td className="tabular whitespace-nowrap px-3 py-2 text-text-muted">
                            {dataHora(d.created_at)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-text-muted">
                            {TIPO[d.tipo]}
                          </td>
                          <td className="px-3 py-2 text-text">
                            {d.rotulo ?? '—'}
                            {d.enviado ? (
                              <>
                                {' '}
                                <button
                                  type="button"
                                  className="text-xs text-accent underline-offset-2 hover:underline"
                                  aria-expanded={aberto === d.id}
                                  onClick={() => setAberto(aberto === d.id ? null : d.id)}
                                >
                                  {aberto === d.id ? 'ocultar' : 'ver'}{' '}
                                  {d.tipo === 'carreteiro'
                                    ? 'as viagens'
                                    : d.tipo === 'parte_diaria_epp'
                                      ? 'o período'
                                      : 'as linhas'}
                                </button>
                                {aberto === d.id ? (
                                  <Linhas tipo={d.tipo} enviado={d.enviado} />
                                ) : null}
                              </>
                            ) : null}
                            {nota ? (
                              <p
                                className={`mt-1 max-w-2xl text-xs ${d.estado === 'recusado' ? 'text-danger' : 'text-text-muted'}`}
                              >
                                {nota}
                              </p>
                            ) : null}
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-2 text-text-muted">
                            {typeof r.numeroFicha === 'string' ? r.numeroFicha : '—'}
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-2 text-right text-text-muted">
                            {valor != null ? formatNumber(valor, 2) : '—'}
                          </td>
                          <td className="px-3 py-2 text-text-muted">{d.usuario?.nome ?? '—'}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <Badge
                              variant={ESTADO[d.estado].variante}
                              title={ESTADO[d.estado].titulo}
                            >
                              {ESTADO[d.estado].rotulo}
                            </Badge>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Secao>
        )}
      </div>
    </div>
  )
}

const numero = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null
const texto = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : ''
const junta = (...partes: string[]): string => partes.filter(Boolean).join(' · ') || '—'
const n = (v: unknown, casas: number): string => {
  const x = numero(v)
  return x != null ? formatNumber(x, casas) : '—'
}
const dia = (iso: unknown): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto(iso))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'
}
const lista = (v: unknown): Array<Record<string, unknown>> =>
  Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []

interface Coluna {
  titulo: string
  /** número fica à direita */
  direita?: boolean
}
interface Quadro {
  /** frase acima do quadro: o que vale para o lançamento todo */
  resumo: string
  colunas: Coluna[]
  linhas: string[][]
}

/**
 * O que o conector gravou (ou gravaria) em cada lançamento, em quadro: as viagens da ficha do carreteiro, as linhas
 * do dia da parte diária ou o período do equipamento de pequeno porte, com o que o SIGA calculou.
 */
function quadroDe(tipo: DocumentoSiga['tipo'], enviado: Record<string, unknown>): Quadro {
  const cabecalho = (enviado.cabecalho ?? {}) as Record<string, unknown>
  const chefe = texto(cabecalho.chefeEquipeNome)
  if (tipo === 'carreteiro')
    return {
      resumo: junta(
        chefe ? `Chefe da obra na data: ${chefe}` : '',
        // frota própria: as viagens não têm ficha em mvt_carreteiro; são filhas da linha do dia da Parte Diária
        cabecalho.proprio === true
          ? numero(cabecalho.sigaMveId) != null
            ? `Frota própria: viagens na linha do dia nº ${texto(cabecalho.sigaMveId)} da Parte Diária`
            : 'Frota própria: as viagens entram na linha do dia da Parte Diária'
          : ''
      ),
      colunas: [
        { titulo: 'Carga' },
        { titulo: 'Descarga' },
        { titulo: 'Volume', direita: true },
        { titulo: 'DT calculado', direita: true },
        { titulo: 'DT pago', direita: true },
        { titulo: 'Valor (R$)', direita: true }
      ],
      linhas: lista(enviado.viagens).map((v) => {
        const calc = (v.calc ?? {}) as Record<string, unknown>
        const estacaCarga = texto(v.cargaEstacaOrigem)
        const estacaDescarga = texto(v.descargaEstacaDescarga)
        return [
          junta(texto(v.cargaHora), estacaCarga ? `estaca ${estacaCarga}` : ''),
          junta(
            texto(v.descargaHora),
            estacaDescarga ? `estaca ${estacaDescarga}` : '',
            texto(v.descargaBairro),
            texto(v.descargaRua)
          ),
          n(v.volume, 2),
          n(calc.dtcalc, 2),
          n(calc.dtpg, 2),
          n(calc.vpgcar, 2)
        ]
      })
    }
  if (tipo === 'parte_diaria_mve')
    return {
      resumo: junta(
        chefe ? `Chefe: ${chefe}` : '',
        numero(cabecalho.horimetroInicial) != null
          ? `Medição inicial do dia: ${n(cabecalho.horimetroInicial, 1)}`
          : ''
      ),
      colunas: [
        { titulo: 'Horário' },
        { titulo: 'Medição inicial', direita: true },
        { titulo: 'Medição final', direita: true },
        { titulo: 'Km real', direita: true }
      ],
      linhas: lista(enviado.linhas).map((l) => [
        junta(
          [texto(l.hInicio).slice(0, 5), texto(l.hFim).slice(0, 5)].filter(Boolean).join(' a ')
        ),
        n(l.medicaoInicio, 1),
        n(l.medicaoTermino, 1),
        n(l.kmReal, 1)
      ])
    }
  return {
    resumo: chefe ? `Chefe: ${chefe}` : '',
    colunas: [
      { titulo: 'Período' },
      { titulo: 'Valor (R$)', direita: true },
      { titulo: 'Quantidade (dias)', direita: true }
    ],
    linhas: lista(enviado.linhas).map((l) => [
      `${dia(l.dtInicial)} a ${dia(l.dtFinal)}`,
      n(l.valor, 2),
      n(l.qr, 4)
    ])
  }
}

function Linhas({
  tipo,
  enviado
}: {
  tipo: DocumentoSiga['tipo']
  enviado: Record<string, unknown>
}): ReactNode {
  const quadro = quadroDe(tipo, enviado)
  return (
    <div className="mt-2 max-w-2xl space-y-2">
      {quadro.resumo && quadro.resumo !== '—' ? (
        <p className="text-xs text-text-muted">{quadro.resumo}</p>
      ) : null}
      {quadro.linhas.length > 0 ? (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-xs">
            <thead>
              <tr className={CABECALHO}>
                {quadro.colunas.map((c) => (
                  <th
                    key={c.titulo}
                    className={`px-2 py-1.5 ${c.direita ? 'text-right' : 'text-left'}`}
                  >
                    {c.titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {quadro.linhas.map((linha, i) => (
                <tr key={i} className="border-b border-border last:border-b-0">
                  {linha.map((celula, j) => (
                    <td
                      key={j}
                      className={`tabular px-2 py-1.5 text-text-muted ${quadro.colunas[j]?.direita ? 'text-right' : ''} ${j === 0 && tipo !== 'carreteiro' ? 'whitespace-nowrap' : ''}`}
                    >
                      {celula}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <details className="text-xs text-text-muted">
        <summary className="cursor-pointer text-accent">Linha completa</summary>
        <pre className="mt-1 overflow-x-auto rounded-md border border-border bg-bg-elevated p-2 text-2xs">
          {JSON.stringify(enviado, null, 2)}
        </pre>
      </details>
    </div>
  )
}
