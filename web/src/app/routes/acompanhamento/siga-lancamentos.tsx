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
  parte_diaria_epp: 'Parte Diária (pequeno porte)'
}
const ESTADO: Record<
  DocumentoSiga['estado'],
  { rotulo: string; variante: 'success' | 'accent' | 'warn'; titulo: string }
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
    titulo: 'Guardado: entra no SIGA quando a Parte Diária do equipamento for lançada'
  }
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
                Nenhum lançamento ainda. As fichas de carreteiro enviadas pelo app de campo aparecem
                aqui, com o número e o valor que o SIGA calculou.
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
                      const valor = typeof r.valorFicha === 'number' ? r.valorFicha : null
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
                                  {d.tipo === 'carreteiro' ? 'as viagens' : 'as linhas'}
                                </button>
                                {aberto === d.id ? <Linhas enviado={d.enviado} /> : null}
                              </>
                            ) : null}
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-2 text-text-muted">
                            {typeof r.numeroFicha === 'string' ? r.numeroFicha : '—'}
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-2 text-right text-text-muted">
                            {valor != null ? formatNumber(valor, 2) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-text-muted">
                            {d.usuario?.nome ?? '—'}
                          </td>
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

interface ViagemEnviada {
  carga: string
  descarga: string
  volume: number | null
  dtCalculado: number | null
  dtPago: number | null
  valor: number | null
}
const numero = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null
const texto = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : ''
const junta = (...partes: string[]): string => partes.filter(Boolean).join(' · ') || '—'

/** As viagens de uma ficha como o conector as gravou (ou gravaria): horário, lugar e o que o SIGA calculou. */
function viagensDe(enviado: Record<string, unknown>): ViagemEnviada[] {
  const lista = Array.isArray(enviado.viagens)
    ? (enviado.viagens as Array<Record<string, unknown>>)
    : []
  return lista.map((v) => {
    const calc = (v.calc ?? {}) as Record<string, unknown>
    const estacaCarga = texto(v.cargaEstacaOrigem)
    const estacaDescarga = texto(v.descargaEstacaDescarga)
    return {
      carga: junta(texto(v.cargaHora), estacaCarga ? `estaca ${estacaCarga}` : ''),
      descarga: junta(
        texto(v.descargaHora),
        estacaDescarga ? `estaca ${estacaDescarga}` : '',
        texto(v.descargaBairro),
        texto(v.descargaRua)
      ),
      volume: numero(v.volume),
      dtCalculado: numero(calc.dtcalc),
      dtPago: numero(calc.dtpg),
      valor: numero(calc.vpgcar)
    }
  })
}

function Linhas({ enviado }: { enviado: Record<string, unknown> }): ReactNode {
  const viagens = viagensDe(enviado)
  const cabecalho = (enviado.cabecalho ?? {}) as Record<string, unknown>
  const chefe = texto(cabecalho.chefeEquipeNome)
  const n = (v: number | null, casas: number): string => (v != null ? formatNumber(v, casas) : '—')
  return (
    <div className="mt-2 max-w-2xl space-y-2">
      {chefe ? <p className="text-xs text-text-muted">Chefe da obra na data: {chefe}</p> : null}
      {viagens.length > 0 ? (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-xs">
            <thead>
              <tr className={CABECALHO}>
                <th className="px-2 py-1.5 text-left">Carga</th>
                <th className="px-2 py-1.5 text-left">Descarga</th>
                <th className="px-2 py-1.5 text-right">Volume</th>
                <th className="px-2 py-1.5 text-right">DT calculado</th>
                <th className="px-2 py-1.5 text-right">DT pago</th>
                <th className="px-2 py-1.5 text-right">Valor (R$)</th>
              </tr>
            </thead>
            <tbody>
              {viagens.map((v, i) => (
                <tr key={i} className="border-b border-border last:border-b-0">
                  <td className="tabular px-2 py-1.5 text-text-muted">{v.carga}</td>
                  <td className="tabular px-2 py-1.5 text-text-muted">{v.descarga}</td>
                  <td className="tabular px-2 py-1.5 text-right text-text-muted">
                    {n(v.volume, 2)}
                  </td>
                  <td className="tabular px-2 py-1.5 text-right text-text-muted">
                    {n(v.dtCalculado, 2)}
                  </td>
                  <td className="tabular px-2 py-1.5 text-right text-text-muted">
                    {n(v.dtPago, 2)}
                  </td>
                  <td className="tabular px-2 py-1.5 text-right text-text-muted">
                    {n(v.valor, 2)}
                  </td>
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
