/**
 * A página Posições da obra de conserva: o mapa com os aparelhos das equipes, os itens de demanda e os trechos
 * programados. "Agora" mostra a última posição de cada aparelho e se renova a cada minuto; "Linha do tempo" reproduz
 * o período escolhido, com as equipes andando, as demandas sendo atendidas e a programação sendo cumprida.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EstadoConsulta } from '@/components/ui/estado'
import { FiltroChips } from '@/components/ui/filtro-chips'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Segmentado } from '@/components/ui/segmentado'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { hojeLocalISO } from '@/lib/format/local-date'
import { corDaEquipe } from '@/lib/leaflet/marcador-posicoes'
import { contar } from '@/lib/rotulos'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { posicionarMarcadores } from '@/features/planejamento/lib/marcadores-mapa'
import { linhaDoTrecho } from '@/features/planejamento/lib/trecho'
import { useOrganograma } from '../../organograma/hooks'
import { filtroVazio, type FiltroPainel } from '../../painel/calculo'
import { FiltrosPainel, type OpcoesFiltro } from '../../painel/components/FiltrosPainel'
import {
  MAX_DIAS_PERIODO,
  atalhosPosicoes,
  avancarLinhaDoTempo,
  diasDoPeriodo,
  filtrarPosicoes,
  inicioDaLinhaDoTempo,
  instantesDosEventos,
  opcoesDoFiltro,
  resumoDoInstante,
  type MapaPosicoes as Dados
} from '../calculo'
import { useCamadasPosicoes } from '../camadas-store'
import { usePosicoesMapa } from '../hooks'
import { BarraDoTempo } from './BarraDoTempo'
import { ListaPosicoes, type AbaLista } from './ListaPosicoes'
import { posicaoDoAparelho } from '../textos'
import { MapaPosicoes, type CamadasPosicoes, type SelecaoPosicoes } from './MapaPosicoes'

type Modo = 'agora' | 'tempo'
type Camada = keyof CamadasPosicoes

const CAMADAS: { valor: Camada; rotulo: string }[] = [
  { valor: 'equipes', rotulo: 'Equipes' },
  { valor: 'rastro', rotulo: 'Rastro' },
  { valor: 'demandas', rotulo: 'Demandas' },
  { valor: 'programacao', rotulo: 'Programação' }
]

const ABA_DA_SELECAO: Record<NonNullable<SelecaoPosicoes>['tipo'], AbaLista> = {
  aparelho: 'equipes',
  demanda: 'demandas',
  trecho: 'programacao'
}

/** Quantas vezes por segundo a reprodução anda. */
const QUADROS_POR_SEGUNDO = 10

const SEM_DADOS: Dados = {
  de: 0,
  ate: 0,
  agora: 0,
  passo_s: 0,
  aparelhos: [],
  demandas: [],
  programacao: []
}

export function PaginaPosicoes(): ReactNode {
  const { obraId } = useCurrentScope()
  const [hoje] = useState(hojeLocalISO)
  const [modo, setModo] = useState<Modo>('agora')
  const [filtro, setFiltro] = useState<FiltroPainel>(() => filtroVazio(hoje, hoje))
  // as camadas ligadas são de cada pessoa e ficam guardadas; o rastro vem desligado
  const ligadas = useCamadasPosicoes((x) => x.ligadas)
  const setLigadas = useCamadasPosicoes((x) => x.definir)
  const [selecao, setSelecao] = useState<SelecaoPosicoes>(null)
  const [aba, setAba] = useState<AbaLista>('equipes')
  const [foco, setFoco] = useState<{ lat: number; lng: number; vez: number } | null>(null)
  // o instante da linha do tempo e se ela está tocando valem para um período e um modo (`chave`): outro período ou
  // outro modo, e ela volta ao começo, parada
  const [linha, setLinha] = useState<{ chave: string; cursor: number | null; tocando: boolean }>({
    chave: '',
    cursor: null,
    tocando: false
  })
  const [velocidade, setVelocidade] = useState(300)

  // "Agora" é sempre o dia de hoje; o período escolhido vale para a linha do tempo
  const visto = useMemo(
    () => (modo === 'agora' ? { ...filtro, de: hoje, ate: hoje } : filtro),
    [modo, filtro, hoje]
  )
  const erroDoPeriodo =
    visto.de <= visto.ate && diasDoPeriodo(visto.de, visto.ate) > MAX_DIAS_PERIODO
      ? `O período vai até ${MAX_DIAS_PERIODO} dias.`
      : undefined
  const consulta = usePosicoesMapa(obraId, visto.de, visto.ate, modo === 'agora', !erroDoPeriodo)
  const trechosQ = useObraTrechos(obraId)
  const organograma = useOrganograma(obraId)
  const bruto = consulta.data ?? SEM_DADOS
  const trechos = useMemo(() => trechosQ.data ?? [], [trechosQ.data])

  const dados = useMemo(
    () =>
      filtrarPosicoes(bruto, {
        encarregados: filtro.encarregados,
        equipes: filtro.equipes,
        servicos: filtro.servicos,
        tiposDemanda: filtro.tiposDemanda,
        locais: filtro.locais
      }),
    [
      bruto,
      filtro.encarregados,
      filtro.equipes,
      filtro.servicos,
      filtro.tiposDemanda,
      filtro.locais
    ]
  )

  const opcoes = useMemo((): OpcoesFiltro => {
    const usados = new Set<string>()
    for (const x of [...bruto.aparelhos, ...bruto.demandas, ...bruto.programacao])
      if (x.encarregado_id) usados.add(x.encarregado_id)
    return {
      contratos: [],
      tipos: [],
      encarregados: (organograma.data?.encarregados ?? [])
        .filter((e) => usados.has(e.id))
        .map((e) => ({ valor: e.id, rotulo: e.nome })),
      ...opcoesDoFiltro(bruto)
    }
  }, [bruto, organograma.data])

  // a cor é da equipe (ou do encarregado), não do aparelho, e não muda com o filtro
  const cores = useMemo(() => {
    const grupo = (a: Dados['aparelhos'][number]): string => a.equipe_id ?? a.encarregado_id ?? a.id
    const grupos = [...new Set(bruto.aparelhos.map(grupo))]
    return new Map(bruto.aparelhos.map((a) => [a.id, corDaEquipe(grupos.indexOf(grupo(a)))]))
  }, [bruto.aparelhos])

  const eventos = useMemo(() => instantesDosEventos(dados), [dados])
  const inicio = useMemo(() => inicioDaLinhaDoTempo(dados, eventos), [dados, eventos])
  const aoVivo = modo === 'agora'
  const chave = `${bruto.de}|${bruto.ate}|${modo}`
  const daLinha = linha.chave === chave
  const cursor = daLinha ? linha.cursor : null
  const instante = aoVivo ? dados.agora : Math.max(dados.de, Math.min(dados.ate, cursor ?? inicio))
  // no fim do período a reprodução para sozinha
  const tocando = daLinha && linha.tocando && !aoVivo && instante < dados.ate
  const setCursor = useCallback(
    (t: number) => setLinha((l) => ({ chave, cursor: t, tocando: l.chave === chave && l.tocando })),
    [chave]
  )
  const setTocando = useCallback(
    (v: boolean) =>
      setLinha((l) => ({ chave, cursor: l.chave === chave ? l.cursor : null, tocando: v })),
    [chave]
  )

  useEffect(() => {
    if (!tocando) return
    const id = window.setInterval(() => {
      setLinha((l) =>
        l.chave !== chave
          ? l
          : {
              ...l,
              cursor: avancarLinhaDoTempo(
                dados,
                eventos,
                l.cursor ?? inicio,
                velocidade / QUADROS_POR_SEGUNDO
              )
            }
      )
    }, 1000 / QUADROS_POR_SEGUNDO)
    return () => window.clearInterval(id)
  }, [tocando, chave, dados, eventos, inicio, velocidade])

  const camadas = useMemo(
    (): CamadasPosicoes => ({
      equipes: ligadas.includes('equipes'),
      rastro: ligadas.includes('rastro'),
      demandas: ligadas.includes('demandas'),
      programacao: ligadas.includes('programacao')
    }),
    [ligadas]
  )

  const mudarFiltro = (f: FiltroPainel): void => {
    // escolher um período é pedir a linha do tempo dele
    if (f.de !== visto.de || f.ate !== visto.ate) setModo('tempo')
    setFiltro(f)
  }

  /** O ponto do mapa de um item que mora num local (demanda ou trecho programado). */
  const lugarNoLocal = useCallback(
    (
      trechoId: string | null,
      pi: number | null,
      pf: number | null
    ): { lat: number; lng: number } | null => {
      const t = trechos.find((x) => x.id === trechoId)
      const linha = t ? linhaDoTrecho(t) : null
      if (!linha || pi == null) return null
      const [p] = posicionarMarcadores(linha.coordinates as number[][], [
        { posicaoM: (pi + (pf ?? pi)) / 2 }
      ])
      return p ? { lat: p.lat, lng: p.lng } : null
    },
    [trechos]
  )

  // escolher no mapa traz a aba do item; escolher na lista leva o mapa até ele
  const selecionarNoMapa = useCallback((s: SelecaoPosicoes): void => {
    setSelecao(s)
    if (s) setAba(ABA_DA_SELECAO[s.tipo])
  }, [])
  const selecionarNaLista = (s: NonNullable<SelecaoPosicoes>): void => {
    setSelecao(s)
    let lugar: { lat: number; lng: number } | null = null
    if (s.tipo === 'aparelho') {
      const a = dados.aparelhos.find((x) => x.id === s.id)
      lugar = a ? posicaoDoAparelho(a, instante, aoVivo, dados.agora) : null
    } else if (s.tipo === 'demanda') {
      const d = dados.demandas.find((x) => x.id === s.id)
      lugar = d ? lugarNoLocal(d.trecho_id, d.pi, d.pf) : null
    } else {
      const p = dados.programacao.find((x) => x.id === s.id)
      lugar = p ? lugarNoLocal(p.trecho_id, p.pi, p.pf) : null
    }
    if (lugar) setFoco((f) => ({ lat: lugar.lat, lng: lugar.lng, vez: (f?.vez ?? 0) + 1 }))
  }

  const resumo = useMemo(() => resumoDoInstante(dados, instante), [dados, instante])
  const comSinal = aoVivo
    ? dados.aparelhos.filter((a) => dados.agora - a.ultima[0] <= 300).length
    : resumo.comSinal
  const emAberto = resumo.demandas.aberta + resumo.demandas.vencida + resumo.demandas.em_atendimento

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Posições"
        subtitle="Onde as equipes estão, as demandas em aberto e a programação da semana, agora ou ao longo do período."
      />
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-bg-panel px-5 py-2">
        <Segmentado
          rotulo="O que mostrar"
          tamanho="sm"
          valor={modo}
          aoMudar={setModo}
          opcoes={[
            {
              valor: 'agora',
              rotulo: 'Agora',
              titulo: 'A última posição de cada aparelho, renovada a cada minuto'
            },
            {
              valor: 'tempo',
              rotulo: 'Linha do tempo',
              titulo: 'Reproduz o período escolhido no filtro'
            }
          ]}
        />
        <FiltrosPainel
          filtro={visto}
          aoMudar={mudarFiltro}
          opcoes={opcoes}
          hoje={hoje}
          atalhos={atalhosPosicoes(hoje)}
          titulo="Filtros das posições"
          erroDoPeriodo={erroDoPeriodo}
          chaveLargura="posicoes-conserva-filtros"
        />
        <FiltroChips
          rotulo="No mapa"
          className="lg:ml-auto"
          opcoes={CAMADAS}
          valores={ligadas}
          aoMudar={setLigadas}
        />
      </div>

      <EstadoConsulta
        consulta={
          erroDoPeriodo
            ? {
                isLoading: false,
                error: new Error(`${erroDoPeriodo} Escolha um período menor no filtro.`)
              }
            : consulta
        }
        oQue="as posições"
        className="m-5"
      >
        <FaixaIndicadores
          rotulo="Resumo do instante"
          className="rounded-none border-x-0 border-t-0"
        >
          <Indicador
            tamanho="sm"
            rotulo="Aparelhos com sinal"
            valor={`${comSinal} de ${dados.aparelhos.length}`}
            tom={dados.aparelhos.length && !comSinal ? 'warn' : 'neutro'}
            titulo="Com posição nos últimos 5 minutos"
          />
          <Indicador
            tamanho="sm"
            rotulo="Demandas em aberto"
            valor={emAberto}
            tom={resumo.demandas.vencida ? 'danger' : 'neutro'}
          >
            {resumo.demandas.vencida
              ? contar(resumo.demandas.vencida, 'vencida', 'vencidas')
              : 'Nenhuma vencida'}
          </Indicador>
          <Indicador
            tamanho="sm"
            rotulo="Demandas atendidas"
            valor={resumo.demandas.atendida}
            tom={resumo.demandas.atendida ? 'success' : 'neutro'}
          >
            {aoVivo ? 'Hoje' : 'No período, até o instante'}
          </Indicador>
          <Indicador
            tamanho="sm"
            rotulo="Programação da semana"
            valor={resumo.avancoMedio == null ? '—' : `${Math.round(resumo.avancoMedio)}%`}
          >
            {resumo.trechos
              ? `${resumo.trechosConcluidos} de ${contar(resumo.trechos, 'trecho concluído', 'trechos concluídos')}`
              : 'Sem trecho programado'}
          </Indicador>
        </FaixaIndicadores>

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="relative min-h-[16rem] min-w-0 flex-1">
            <MapaPosicoes
              trechos={trechos}
              dados={dados}
              instante={instante}
              aoVivo={aoVivo}
              camadas={camadas}
              cores={cores}
              selecao={selecao}
              aoSelecionar={selecionarNoMapa}
              foco={foco}
            />
          </div>
          <ListaPosicoes
            dados={dados}
            instante={instante}
            aoVivo={aoVivo}
            cores={cores}
            selecao={selecao}
            aoSelecionar={selecionarNaLista}
            aba={aba}
            aoMudarAba={setAba}
          />
        </div>

        {aoVivo ? null : (
          <BarraDoTempo
            de={dados.de}
            ate={dados.ate}
            instante={instante}
            tocando={tocando}
            aoTocar={setTocando}
            aoMudar={setCursor}
            velocidade={velocidade}
            aoMudarVelocidade={setVelocidade}
          />
        )}
      </EstadoConsulta>
    </div>
  )
}
