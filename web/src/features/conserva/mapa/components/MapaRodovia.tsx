/**
 * Diagrama da rodovia (Conserva › Diagrama da rodovia): o local em faixas de km × lados, com o que foi executado, há quantos
 * dias, quanto da memória de quantidades foi coberto e onde o serviço se repete.
 *
 *  - filtros: local, frentes (várias juntas = "serviço acabado": a mecanizada e a manual cobrem o mesmo trecho uma
 *    vez só), serviços, período, ciclo em dias (a última passada), faixa de 1 km, 500 m ou 200 m e o recorte de km
 *    (obrigatório nas faixas menores em local longo: a resposta de 200 m da rodovia inteira passa de 1 MB);
 *  - "Ver por": dias desde a última execução, % coberto, lançamentos ou quantidade numa unidade;
 *  - totais por lado (executado, % coberto, memória, meta por dia e dias para completar);
 *  - pontos com mais repetição e pontos de demanda pendentes agrupados pela distância.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Upload } from 'lucide-react'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DateRangePopover } from '@/components/ui/DateRangePopover'
import { EstadoConsulta } from '@/components/ui/estado'
import { BarraFiltros, Filtro, FiltroMulti } from '@/components/ui/filtros'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Input } from '@/components/ui/input'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { Select } from '@/components/ui/select'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { formatNumber } from '@/lib/format'
import { dataBR, hojeLocalISO } from '@/lib/format/local-date'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { contar, rotuloLado } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { kmDaPosicao, posicaoDoKm } from '@/lib/xlsx/conserva/layouts'
import type { LocalMemoria } from '@/lib/xlsx/memoria/ler'
import { usePermissao } from '@/hooks/usePermissao'
import type { ConservaMapaFiltro, PassoMapa } from '@/types/conserva-mapa'
import { useFrentes, useServicosConserva } from '../../hooks'
import { agruparDemandas, faixaDaPosicao, pontosMaisRepetidos } from '../agrupar'
import {
  ESTILO_HACHURADO,
  ROTULO_VER_POR,
  classeDaCelula,
  classesDaEscala,
  cortesQuintis,
  quantidadeNaUnidade,
  textoFaixa,
  type VerPor
} from '../escala'
import {
  useConservaMapa,
  useDemandasPendentesDoLocal,
  useMemoriaObra,
  type LancamentoDaFaixa
} from '../hooks'
import { DiagramaRodovia, type Selecao } from './DiagramaRodovia'
import { ImportarMemoriaDialog } from './ImportarMemoriaDialog'
import { PainelFaixa } from './PainelFaixa'

/** O maior recorte (em metros) que cada faixa aceita em local longo. */
const LIMITE_RECORTE_M: Record<PassoMapa, number> = { 1000: Infinity, 500: 100_000, 200: 40_000 }
const CICLO_PADRAO = 60

function useAtrasado<T>(v: T, ms = 500): T {
  const [x, setX] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setX(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return x
}

const numCampo = (s: string): number | null => {
  const t = s.trim()
  if (!t) return null
  const n = Number(t.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

export function MapaRodovia(): ReactNode {
  const { obraId } = useCurrentScope()
  const podePlanejar = usePermissao('acompanhamento').edita
  const trechos = useObraTrechos(obraId)
  const frentes = useFrentes(obraId)
  const servicos = useServicosConserva(obraId)
  const memoria = useMemoriaObra(obraId)

  const eixos = useMemo(
    () => (trechos.data ?? []).filter((t) => t.tipo === 'eixo' && Number(t.comprimento_m ?? 0) > 0),
    [trechos.data]
  )
  const [trechoEscolhido, setTrecho] = useState<string | null>(null)
  const trecho = eixos.find((t) => t.id === trechoEscolhido) ?? eixos[0] ?? null
  const local = useMemo(
    () =>
      trecho
        ? {
            id: trecho.id,
            nome: trecho.nome,
            tipo: trecho.tipo,
            comprimento_m: Number(trecho.comprimento_m),
            unidade_espaco_padrao: trecho.unidade_espaco_padrao,
            unidade_custom_divisor_m: trecho.unidade_custom_divisor_m,
            marcador_valor_inicial: Number(trecho.marcador_valor_inicial ?? 0),
            geometry_sentido: trecho.geometry_sentido,
            lado_rotulos: trecho.lado_rotulos ?? null
          }
        : null,
    [trecho]
  )

  // frentes: o padrão são as de área (a roçada), juntas
  const frentesArea = useMemo(
    () =>
      (frentes.data ?? [])
        .filter((f) => f.layout === 'area_lado' || f.layout === 'area_tres_lados')
        .map((f) => f.id),
    [frentes.data]
  )
  const [frentesSel, setFrentesSel] = useState<string[] | null>(null)
  const frentesEf = frentesSel ?? frentesArea
  const [servicosSel, setServicosSel] = useState<string[]>([])
  const [periodo, setPeriodo] = useState<{ de: string | null; ate: string | null }>({
    de: null,
    ate: null
  })
  const [cicloTxt, setCicloTxt] = useState(String(CICLO_PADRAO))
  const cicloNum = numCampo(cicloTxt)
  const cicloValido =
    cicloNum != null && Number.isInteger(cicloNum) && cicloNum >= 6 && cicloNum <= 3660
  const ciclo = useAtrasado(cicloValido ? cicloNum : CICLO_PADRAO)
  const [passo, setPasso] = useState<PassoMapa>(1000)
  const [kmDeTxt, setKmDe] = useState('')
  const [kmAteTxt, setKmAte] = useState('')
  const kmDe = useAtrasado(numCampo(kmDeTxt), 600)
  const kmAte = useAtrasado(numCampo(kmAteTxt), 600)
  const [ver, setVer] = useState<VerPor>('ciclo')
  const [unidadeQ, setUnidadeQ] = useState<string | null>(null)
  const [selecao, setSelecao] = useState<Selecao | null>(null)
  const [importar, setImportar] = useState(false)
  const [distancia, setDistancia] = useState<'1000' | '2000' | '5000'>('2000')
  const [criterio, setCriterio] = useState<'lancamentos' | 'quantidade'>('lancamentos')

  // o recorte de km
  const kmLocal = local
    ? ([kmDaPosicao(0, local), kmDaPosicao(local.comprimento_m, local)] as const)
    : ([0, 0] as const)
  const kmMin = Math.min(kmLocal[0], kmLocal[1])
  const kmMax = Math.max(kmLocal[0], kmLocal[1])
  const temRecorte = kmDe != null && kmAte != null
  const recorteM =
    temRecorte && local ? Math.abs(posicaoDoKm(kmAte, local) - posicaoDoKm(kmDe, local)) : null
  const limite = LIMITE_RECORTE_M[passo]
  const erroRecorte = ((): string | null => {
    if ((kmDeTxt.trim() && kmDe == null) || (kmAteTxt.trim() && kmAte == null))
      return 'Informe o km em número.'
    if ((kmDe == null) !== (kmAte == null)) return 'Informe o km de início e o de fim.'
    if (temRecorte && Math.max(kmDe, kmAte) <= kmMin)
      return `O local começa no km ${formatNumber(kmMin, 3)}.`
    if (temRecorte && Math.min(kmDe, kmAte) >= kmMax)
      return `O local termina no km ${formatNumber(kmMax, 3)}.`
    if (temRecorte && kmDe === kmAte) return 'O recorte precisa de dois km diferentes.'
    if (local && local.comprimento_m > limite && (!temRecorte || (recorteM ?? 0) > limite))
      return `Com faixas de ${passo} m, recorte até ${formatNumber(limite / 1000, 0)} km.`
    return null
  })()

  /** Muda a faixa; nas menores, em local longo sem recorte, recorta em volta da faixa escolhida (ou no começo). */
  const mudarPasso = (p: PassoMapa, centroKm?: number): void => {
    setPasso(p)
    const lim = LIMITE_RECORTE_M[p]
    if (!local || local.comprimento_m <= lim) return
    if (centroKm == null && temRecorte && (recorteM ?? 0) <= lim) return
    const meia = Math.min(lim / 2000, 5)
    const c = centroKm ?? kmMin + meia
    const a = Math.max(kmMin, c - meia)
    const b = Math.min(kmMax, a + 2 * meia)
    setKmDe(numeroParaCampo(Math.round(a * 1000) / 1000))
    setKmAte(numeroParaCampo(Math.round(b * 1000) / 1000))
  }

  const usaCiclo = ver === 'ciclo' || ver === 'cobertura'
  const filtro = useMemo((): ConservaMapaFiltro => {
    const f: ConservaMapaFiltro = { passo_m: passo }
    if (frentesEf.length) f.frentes = [...frentesEf].sort()
    if (servicosSel.length) f.servicos = [...servicosSel].sort()
    if (periodo.de) f.de = periodo.de
    if (periodo.ate) f.ate = periodo.ate
    if (usaCiclo) f.ciclo_dias = ciclo
    if (kmDe != null && kmAte != null) {
      f.km_inicial = Math.min(kmDe, kmAte)
      f.km_final = Math.max(kmDe, kmAte)
    }
    return f
  }, [frentesEf, servicosSel, periodo, usaCiclo, ciclo, passo, kmDe, kmAte])
  const mapa = useConservaMapa(obraId, trecho?.id, filtro, !erroRecorte && !frentes.isLoading)
  const m = mapa.data && mapa.data.trecho.id === trecho?.id ? mapa.data : null
  const demandas = useDemandasPendentesDoLocal(obraId, trecho?.id)

  // escala
  const unidades = useMemo(
    () =>
      (m?.totais.quantidades ?? [])
        .filter((q) => Number(q.quantidade) > 0)
        .map((q) => q.unidade ?? ''),
    [m]
  )
  const unidade = unidadeQ != null && unidades.includes(unidadeQ) ? unidadeQ : (unidades[0] ?? null)
  const ctx = useMemo(() => {
    const valores =
      unidade != null && m
        ? m.faixas.flatMap((f) => f.lados.map((c) => quantidadeNaUnidade(c, unidade)))
        : []
    return { ciclo, unidade, cortes: cortesQuintis(valores) }
  }, [ciclo, unidade, m])
  const classes = classesDaEscala(ver, ctx)
  const contagem = useMemo(() => {
    const c = new Map<string, number>()
    if (m)
      for (const f of m.faixas)
        for (const x of f.lados) {
          const k = classeDaCelula(x, ver, ctx).chave
          c.set(k, (c.get(k) ?? 0) + 1)
        }
    return c
  }, [m, ver, ctx])

  // o lançamento entra no filtro do mapa? (a frente do lançamento sem frente é a única que tem o serviço)
  const unicaFrente = useMemo(() => {
    const conta = new Map<string, string[]>()
    for (const f of frentes.data ?? [])
      for (const s of f.servicos)
        conta.set(s.item_orcamentario_id, [...(conta.get(s.item_orcamentario_id) ?? []), f.id])
    return new Map(
      [...conta.entries()].filter(([, v]) => v.length === 1).map(([k, v]) => [k, v[0]!])
    )
  }, [frentes.data])
  const noFiltro = useCallback(
    (l: LancamentoDaFaixa): boolean => {
      const fr =
        l.frente_id ??
        (l.item_orcamentario_id ? unicaFrente.get(l.item_orcamentario_id) : undefined)
      if (filtro.frentes && !(fr && filtro.frentes.includes(fr))) return false
      if (
        filtro.servicos &&
        !(l.item_orcamentario_id && filtro.servicos.includes(l.item_orcamentario_id))
      )
        return false
      return true
    },
    [filtro.frentes, filtro.servicos, unicaFrente]
  )

  const repetidos = useMemo(
    () =>
      m
        ? pontosMaisRepetidos(
            m,
            criterio === 'quantidade' && unidade != null ? 'quantidade' : 'lancamentos',
            unidade,
            10
          )
        : [],
    [m, criterio, unidade]
  )
  const grupos = useMemo(() => {
    if (!m) return []
    const lo = Number(m.filtro.posicao_inicio_m)
    const hi = Number(m.filtro.posicao_fim_m)
    const itens = (demandas.data ?? []).filter(
      (i) =>
        Math.max(i.posicao_inicio_m, i.posicao_fim_m ?? i.posicao_inicio_m) >= lo &&
        Math.min(i.posicao_inicio_m, i.posicao_fim_m ?? i.posicao_inicio_m) <= hi
    )
    return agruparDemandas(itens, Number(distancia))
  }, [m, demandas.data, distancia])

  const faixaSel = selecao && m ? (m.faixas.find((f) => f.ordem === selecao.ordem) ?? null) : null
  const kmTxt = (metros: number): string =>
    local ? formatNumber(kmDaPosicao(metros, local), 3) : '—'
  // a meta é dos serviços: os do filtro ou, sem eles, os das frentes do filtro (a mesma regra do banco)
  const servicosDaMeta = filtro.servicos?.length
    ? filtro.servicos
    : filtro.frentes?.length
      ? (frentes.data ?? [])
          .filter((f) => filtro.frentes!.includes(f.id))
          .flatMap((f) => f.servicos.map((s) => s.item_orcamentario_id))
      : []
  const metaUnidade = (() => {
    const modos = new Set(
      (servicos.data ?? []).filter((s) => servicosDaMeta.includes(s.id)).map((s) => s.modo_medicao)
    )
    if (!modos.size) return null
    if ([...modos].every((x) => x === 'extensao_largura')) return 'm²'
    if ([...modos].every((x) => x === 'extensao')) return 'm'
    return null
  })()

  const opcoesFrentes = (frentes.data ?? []).map((f) => ({ valor: f.id, rotulo: f.nome }))
  const opcoesServicos = (servicos.data ?? []).map((s) => ({
    valor: s.id,
    rotulo: `${s.descricao}${s.unidade ? ` (${s.unidade})` : ''}`
  }))
  const limpar =
    frentesSel !== null ||
    servicosSel.length ||
    periodo.de ||
    periodo.ate ||
    kmDeTxt ||
    kmAteTxt ||
    cicloTxt !== String(CICLO_PADRAO)
      ? () => {
          setFrentesSel(null)
          setServicosSel([])
          setPeriodo({ de: null, ate: null })
          setKmDe('')
          setKmAte('')
          setCicloTxt(String(CICLO_PADRAO))
          setPasso(1000)
        }
      : null

  if (!trechos.isLoading && !eixos.length)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Diagrama da rodovia" />
        <EmptyState
          icon="map"
          title="Nenhum local com eixo"
          description="O diagrama divide o eixo do local em faixas de km. Cadastre a rodovia (eixo, lados e marcos) em Planejamento › Locais."
        />
      </div>
    )

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Diagrama da rodovia"
        subtitle="Onde o serviço passou, há quantos dias, quanto da área foi coberto e onde ele se repete."
        actions={
          <Button
            size="sm"
            variant="secondary"
            disabled={!podePlanejar}
            title={
              podePlanejar ? undefined : 'Só quem planeja a obra importa a memória de quantidades'
            }
            onClick={() => setImportar(true)}
          >
            <Upload size={12} /> Importar memória
          </Button>
        }
      />
      <BarraFiltros aoLimpar={limpar}>
        <Filtro rotulo="Local">
          <Select
            value={trecho?.id ?? ''}
            onChange={(e) => {
              setTrecho(e.target.value)
              setSelecao(null)
              setKmDe('')
              setKmAte('')
              setPasso(1000)
            }}
            className="h-7 w-36"
          >
            {eixos.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </Select>
        </Filtro>
        <FiltroMulti
          rotulo="Frentes"
          opcoes={opcoesFrentes}
          selecionados={frentesEf}
          aoMudar={setFrentesSel}
          todos="Todas"
        />
        <FiltroMulti
          rotulo="Serviços"
          opcoes={opcoesServicos}
          selecionados={servicosSel}
          aoMudar={setServicosSel}
          todos="Todos"
        />
        <Filtro rotulo="Período">
          <DateRangePopover
            from={periodo.de}
            to={periodo.ate}
            onChange={(de, ate) => setPeriodo({ de, ate })}
            placeholder={`Até hoje (${dataBR(hojeLocalISO())})`}
          />
        </Filtro>
        <Filtro rotulo="Ciclo (dias)">
          <Input
            mascara="inteiro"
            value={cicloTxt}
            onChange={(e) => setCicloTxt(e.target.value)}
            aria-invalid={!cicloValido || undefined}
            title={
              !usaCiclo
                ? 'O ciclo vale para "Dias desde a última" e "% coberto"'
                : cicloValido
                  ? 'A última passada: os lançamentos dos últimos dias até o fim do período'
                  : 'Informe de 6 a 3.660 dias'
            }
            className="h-7 w-16 text-right tabular"
          />
        </Filtro>
        <Segmentado
          rotulo="Tamanho da faixa"
          tamanho="sm"
          valor={String(passo) as '1000' | '500' | '200'}
          opcoes={[
            { valor: '1000', rotulo: '1 km' },
            { valor: '500', rotulo: '500 m' },
            { valor: '200', rotulo: '200 m' }
          ]}
          aoMudar={(v) => mudarPasso(Number(v) as PassoMapa)}
        />
        <div className="flex items-center gap-2 text-sm text-text-muted">
          <span>Do km</span>
          <Input
            mascara="decimal"
            casas={3}
            aria-label="Recorte: km de início"
            value={kmDeTxt}
            onChange={(e) => setKmDe(e.target.value)}
            aria-invalid={!!erroRecorte || undefined}
            aria-describedby={erroRecorte ? 'erro-recorte' : undefined}
            placeholder={formatNumber(kmMin, 0)}
            className="h-7 w-20 text-right tabular"
          />
          <span>ao</span>
          <Input
            mascara="decimal"
            casas={3}
            aria-label="Recorte: km de fim"
            value={kmAteTxt}
            onChange={(e) => setKmAte(e.target.value)}
            aria-invalid={!!erroRecorte || undefined}
            aria-describedby={erroRecorte ? 'erro-recorte' : undefined}
            placeholder={formatNumber(kmMax, 0)}
            className="h-7 w-20 text-right tabular"
          />
        </div>
        {erroRecorte ? (
          <span id="erro-recorte" role="alert" className="text-sm text-danger">
            {erroRecorte}
          </span>
        ) : null}
      </BarraFiltros>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-sm text-text-muted">Ver por</span>
          <Segmentado
            rotulo="Ver por"
            tamanho="sm"
            className="max-w-full overflow-x-auto"
            valor={ver}
            opcoes={(Object.keys(ROTULO_VER_POR) as VerPor[]).map((v) => ({
              valor: v,
              rotulo: ROTULO_VER_POR[v],
              desabilitado: v === 'quantidade' && !unidades.length,
              titulo:
                v === 'quantidade' && !unidades.length
                  ? 'Sem quantidade no filtro'
                  : v === 'ciclo'
                    ? 'Há quantos dias o serviço passou em cada faixa (cores pelo ciclo)'
                    : v === 'cobertura'
                      ? 'A parte da área da memória (ou da extensão) coberta na última passada'
                      : v === 'lancamentos'
                        ? 'A reincidência: quantos lançamentos tocaram a faixa no período'
                        : 'A quantidade lançada em cada faixa, numa unidade'
            }))}
            aoMudar={setVer}
          />
          {ver === 'quantidade' && unidades.length > 1 ? (
            <Filtro rotulo="Unidade">
              <Select
                value={unidade ?? ''}
                onChange={(e) => setUnidadeQ(e.target.value)}
                className="h-7 w-24"
              >
                {unidades.map((u) => (
                  <option key={u} value={u}>
                    {u || 'sem unidade'}
                  </option>
                ))}
              </Select>
            </Filtro>
          ) : null}
          {mapa.isFetching && m ? (
            <span role="status" className="text-sm text-text-muted">
              Atualizando…
            </span>
          ) : null}
        </div>

        {m ? (
          <FaixaIndicadores rotulo="Totais do trecho mapeado">
            <Indicador
              rotulo="% coberto"
              valor={
                m.totais.percentual_coberto == null
                  ? '—'
                  : `${formatNumber(Number(m.totais.percentual_coberto), 1)}%`
              }
              tamanho="sm"
              titulo={
                m.totais.area_memoria_m2
                  ? 'A área da memória dentro do executado, sobre a área da memória'
                  : 'Sem memória de quantidades: a extensão executada sobre a extensão dos lados'
              }
            >
              <span className="text-xs">
                {m.totais.area_memoria_m2
                  ? `${formatNumber(Number(m.totais.area_coberta_m2 ?? 0) / 10000, 2)} de ${formatNumber(Number(m.totais.area_memoria_m2) / 10000, 2)} ha da memória`
                  : 'sem memória: pela extensão'}
              </span>
            </Indicador>
            <Indicador
              rotulo="Executado"
              valor={`${formatNumber(Number(m.totais.extensao_executada_m) / 1000, 1)} km`}
              tamanho="sm"
            >
              <span className="text-xs">
                de {formatNumber(Number(m.totais.extensao_lados_m) / 1000, 1)} km de lados (
                {formatNumber(Number(m.totais.extensao_m) / 1000, 1)} km de rodovia)
              </span>
            </Indicador>
            <Indicador
              rotulo="Lançamentos"
              valor={formatNumber(m.totais.lancamentos, 0)}
              tamanho="sm"
            >
              <span className="text-xs">
                {m.filtro.ciclo_de ? `desde ${dataBR(m.filtro.ciclo_de)}` : 'no período'}
              </span>
            </Indicador>
            <Indicador
              rotulo="Última execução"
              valor={m.totais.ultima_execucao ? dataBR(m.totais.ultima_execucao) : '—'}
              tamanho="sm"
            />
            {m.sem_posicao ? (
              <Indicador
                rotulo="Fora do diagrama"
                valor={formatNumber(m.sem_posicao, 0)}
                tom="warn"
                tamanho="sm"
                titulo="Lançamentos do filtro neste local sem o km: não entram no diagrama"
              >
                <span className="text-xs">sem o km</span>
              </Indicador>
            ) : null}
          </FaixaIndicadores>
        ) : null}

        <Secao
          titulo={`Diagrama ${trecho ? `de ${trecho.nome}` : ''}`}
          nota={
            m
              ? `${textoFaixa({ km_inicial: kmDaPosicao(Number(m.filtro.posicao_inicio_m), local!), km_final: kmDaPosicao(Number(m.filtro.posicao_fim_m), local!) })} em faixas de ${formatNumber(m.filtro.passo_m, 0)} m${m.filtro.ciclo_de ? `; última passada desde ${dataBR(m.filtro.ciclo_de)}` : ''}`
              : undefined
          }
        >
          {erroRecorte ? (
            <p className="py-6 text-sm text-text-muted">
              {erroRecorte} Escolha o trecho nos campos “Do km” e “ao” ou volte para faixas de 1 km.
            </p>
          ) : (
            <EstadoConsulta
              consulta={mapa}
              oQue="o diagrama"
              vazio={!!m && m.faixas.length === 0}
              textoVazio="O trecho escolhido não tem faixas."
            >
              {m ? (
                <div className="space-y-3">
                  <Legenda
                    classes={classes}
                    contagem={contagem}
                    titulo={
                      ROTULO_VER_POR[ver] +
                      (ver === 'quantidade' && unidade ? ` (${unidade || 'sem unidade'})` : '')
                    }
                  />
                  <DiagramaRodovia
                    mapa={m}
                    ver={ver}
                    ctx={ctx}
                    selecao={selecao}
                    aoEscolher={setSelecao}
                  />
                  {!m.faixas.some((f) => f.lados.some((c) => c.area_memoria_m2 != null)) ? (
                    <p className="text-xs text-text-muted">
                      O local não tem memória de quantidades
                      {podePlanejar ? ' (importe pelo botão Importar memória)' : ''}: o % coberto é
                      a extensão executada de cada faixa.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </EstadoConsulta>
          )}
        </Secao>

        {m ? (
          <Secao
            titulo="Por lado"
            nota="A união das frentes do filtro: o trecho lançado duas vezes conta uma."
            semRecuo
          >
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label="Totais por lado"
            >
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                    <th className="px-4 py-2 font-semibold">Lado</th>
                    <th className="px-2 py-2 text-right font-semibold">Executado</th>
                    <th className="px-2 py-2 text-right font-semibold">% coberto</th>
                    <th className="px-2 py-2 text-right font-semibold">Memória</th>
                    <th className="px-2 py-2 text-right font-semibold">Coberto</th>
                    <th className="px-2 py-2 text-right font-semibold">Meta por dia</th>
                    <th className="px-2 py-2 text-right font-semibold">Dias para completar</th>
                    <th className="px-2 py-2 text-right font-semibold">Lançamentos</th>
                    <th className="px-2 py-2 font-semibold">Última execução</th>
                  </tr>
                </thead>
                <tbody>
                  {m.lados.map((l) => (
                    <tr key={l.lado ?? 'sem'} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-1.5 font-medium text-text">
                        {l.rotulo ?? 'Sem lado'}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular">
                        {formatNumber(Number(l.extensao_executada_m) / 1000, 2)} de{' '}
                        {formatNumber(Number(l.extensao_m) / 1000, 1)} km
                      </td>
                      <td className="px-2 py-1.5 text-right tabular">
                        {l.percentual_coberto == null
                          ? '—'
                          : `${formatNumber(Number(l.percentual_coberto), 1)}%`}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular text-text-muted">
                        {l.area_memoria_m2 == null
                          ? '—'
                          : `${formatNumber(Number(l.area_memoria_m2), 0)} m²`}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular text-text-muted">
                        {l.area_coberta_m2 == null
                          ? '—'
                          : `${formatNumber(Number(l.area_coberta_m2), 0)} m²`}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular">
                        {l.meta_diaria == null
                          ? '—'
                          : `${formatNumber(Number(l.meta_diaria), 0)}${metaUnidade ? ` ${metaUnidade}` : ''}`}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular">
                        {l.dias_para_completar == null
                          ? '—'
                          : contar(Number(l.dias_para_completar), 'dia', 'dias')}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular">
                        {formatNumber(l.lancamentos, 0)}
                      </td>
                      <td className="px-2 py-1.5 tabular text-text-muted">
                        {dataBR(l.ultima_execucao)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-2 text-xs text-text-muted">
              {servicosDaMeta.length
                ? metaUnidade
                  ? `Dias para completar: o que falta ${metaUnidade === 'm²' ? 'da memória' : 'da extensão'} na última passada, dividido pela soma das metas por dia dos serviços no lado (a meta fica no cadastro do serviço, em Planejamento › Locais e serviços).`
                  : 'Dias para completar: escolha serviços medidos do mesmo jeito (todos por área ou todos por extensão).'
                : 'Escolha as frentes ou os serviços para ver a meta por dia e os dias para completar.'}
            </p>
          </Secao>
        ) : null}

        {m ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Secao
              titulo="Pontos com mais repetição"
              nota={m.filtro.ciclo_de ? `desde ${dataBR(m.filtro.ciclo_de)}` : 'no período'}
              semRecuo
              acoes={
                unidade != null ? (
                  <Segmentado
                    rotulo="Ordenar os pontos por"
                    tamanho="sm"
                    valor={criterio}
                    opcoes={[
                      { valor: 'lancamentos', rotulo: 'Lançamentos' },
                      { valor: 'quantidade', rotulo: `Quantidade (${unidade || '—'})` }
                    ]}
                    aoMudar={setCriterio}
                  />
                ) : undefined
              }
            >
              {repetidos.length ? (
                <div
                  className="overflow-x-auto"
                  tabIndex={0}
                  role="region"
                  aria-label="Tabela dos pontos com mais repetição"
                >
                  <table className="w-full min-w-[480px] text-sm" data-sem-ajuste>
                    <thead>
                      <tr className="border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                        <th className="px-4 py-2 font-semibold">Faixa</th>
                        <th className="px-2 py-2 font-semibold">Lado</th>
                        <th className="px-2 py-2 text-right font-semibold">Lançamentos</th>
                        <th className="px-2 py-2 text-right font-semibold">Quantidade</th>
                        <th className="px-2 py-2 font-semibold">Última</th>
                      </tr>
                    </thead>
                    <tbody>
                      {repetidos.map((p) => (
                        <tr
                          key={`${p.faixa.ordem}|${p.celula.lado}`}
                          className="border-b border-border last:border-b-0 hover:bg-bg-hover"
                        >
                          <td className="px-4 py-1.5">
                            <button
                              type="button"
                              className="tabular text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                              onClick={() =>
                                setSelecao({ ordem: p.faixa.ordem, lado: p.celula.lado })
                              }
                            >
                              {textoFaixa(p.faixa)}
                            </button>
                          </td>
                          <td className="px-2 py-1.5 text-text-muted">
                            {p.celula.rotulo ?? 'Sem lado'}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular">{p.lancamentos}</td>
                          <td className="px-2 py-1.5 text-right tabular text-text-muted">
                            {p.celula.quantidades
                              .filter((q) => Number(q.quantidade) > 0)
                              .map(
                                (q) => `${formatNumber(Number(q.quantidade), 2)} ${q.unidade ?? ''}`
                              )
                              .join('; ') || '—'}
                          </td>
                          <td className="px-2 py-1.5 tabular text-text-muted">
                            {dataBR(p.celula.ultima_execucao)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="px-4 pb-4 text-sm text-text-muted">Nenhum lançamento no filtro.</p>
              )}
            </Secao>

            <Secao
              titulo="Pontos de demanda agrupados"
              nota="itens pendentes do local, juntos pela distância"
              semRecuo
              acoes={
                <Segmentado
                  rotulo="Distância máxima entre itens do grupo"
                  tamanho="sm"
                  valor={distancia}
                  opcoes={[
                    { valor: '1000', rotulo: '1 km' },
                    { valor: '2000', rotulo: '2 km' },
                    { valor: '5000', rotulo: '5 km' }
                  ]}
                  aoMudar={setDistancia}
                />
              }
            >
              <EstadoConsulta
                consulta={demandas}
                oQue="as demandas"
                vazio={grupos.length === 0}
                textoVazio="Nenhum item de demanda pendente com o km neste trecho do local."
                className="px-4 pb-4"
              >
                <ul className="divide-y divide-border border-t border-border text-sm">
                  {grupos.slice(0, 15).map((g) => {
                    const fx = faixaDaPosicao(m.faixas, g.inicio_m)
                    return (
                      <li
                        key={`${g.inicio_m}-${g.itens[0]!.id}`}
                        className="flex flex-wrap items-start justify-between gap-2 px-4 py-2"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-medium tabular text-text">
                              km {kmTxt(g.inicio_m)}
                              {g.fim_m > g.inicio_m ? ` a ${kmTxt(g.fim_m)}` : ''}
                            </span>
                            <span className="text-text-muted">
                              {contar(g.itens.length, 'item', 'itens')}
                            </span>
                            {g.vencidos ? (
                              <Badge variant="danger">
                                {contar(g.vencidos, 'vencido', 'vencidos')}
                              </Badge>
                            ) : null}
                          </span>
                          <span className="block text-xs text-text-muted">
                            {[
                              g.lados.map((l) => rotuloLado(l, local?.lado_rotulos)).join(', '),
                              g.oQue
                                .slice(0, 3)
                                .map(([t, n]) => (n > 1 ? `${t} (${n})` : t))
                                .join(', '),
                              g.prazo ? `prazo mais curto ${dataBR(g.prazo)}` : '',
                              g.demandas.slice(0, 3).join(', ') + (g.demandas.length > 3 ? '…' : '')
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!fx}
                          title={fx ? undefined : 'Fora do trecho mapeado'}
                          onClick={() =>
                            fx && setSelecao({ ordem: fx.ordem, lado: g.lados[0] ?? null })
                          }
                        >
                          Ver no diagrama
                        </Button>
                      </li>
                    )
                  })}
                </ul>
                {grupos.length > 15 ? (
                  <p className="px-4 py-2 text-xs text-text-muted">
                    Mais {contar(grupos.length - 15, 'grupo', 'grupos')} com menos itens.
                  </p>
                ) : null}
              </EstadoConsulta>
            </Secao>
          </div>
        ) : null}
      </div>

      {obraId && m && faixaSel && local ? (
        <PainelFaixa
          obraId={obraId}
          mapa={m}
          faixa={faixaSel}
          lado={selecao?.lado ?? null}
          local={local}
          periodo={{ de: m.filtro.de, ate: m.filtro.ate }}
          noFiltro={noFiltro}
          podeAproximar={passo !== 200}
          aoAproximar={() => {
            const c =
              (kmDaPosicao(Number(faixaSel.posicao_inicio_m), local) +
                kmDaPosicao(Number(faixaSel.posicao_fim_m), local)) /
              2
            setSelecao(null)
            mudarPasso(200, c)
          }}
          onClose={() => setSelecao(null)}
        />
      ) : null}
      {importar && local ? (
        <ImportarMemoriaDialog
          locais={eixos.map((t): LocalMemoria => ({
            id: t.id,
            nome: t.nome,
            tipo: t.tipo,
            comprimento_m: Number(t.comprimento_m),
            unidade_espaco_padrao: t.unidade_espaco_padrao,
            unidade_custom_divisor_m: t.unidade_custom_divisor_m,
            marcador_valor_inicial: Number(t.marcador_valor_inicial ?? 0),
            geometry_sentido: t.geometry_sentido,
            lado_rotulos: t.lado_rotulos ?? null
          }))}
          obraId={obraId!}
          servicos={servicos.data ?? []}
          memoria={memoria.data ?? []}
          onClose={() => setImportar(false)}
        />
      ) : null}
    </div>
  )
}

function Legenda({
  classes,
  contagem,
  titulo
}: {
  classes: ReturnType<typeof classesDaEscala>
  contagem: Map<string, number>
  titulo: string
}): ReactNode {
  return (
    <div
      role="group"
      aria-label={`Legenda: ${titulo}`}
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
    >
      <span className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
        {titulo}
      </span>
      {classes.map((c) => (
        <span key={c.chave} className="inline-flex items-center gap-1.5 text-xs text-text-muted">
          <span
            aria-hidden
            style={c.hachurado ? ESTILO_HACHURADO : undefined}
            className={cn('inline-block h-3.5 w-5 border border-border-strong', c.fundo)}
          />
          {c.rotulo}
          <span className="tabular text-text-dim">({contagem.get(c.chave) ?? 0})</span>
        </span>
      ))}
    </div>
  )
}
