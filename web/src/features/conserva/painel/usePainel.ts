/**
 * Junta o que o dashboard da conserva lê (lançamentos, demandas, programação e os cadastros) com as contas de
 * `calculo.ts`, já filtrado. As abas só desenham.
 */
import { useMemo, useState } from 'react'
import { useEncarregados } from '@/features/acompanhamento/hooks/lancamento'
import { useContratos, useFrentes, useServicosConserva } from '@/features/conserva/hooks'
import { useTiposDemanda } from '@/features/conserva/demandas/hooks'
import { useEquipes } from '@/features/planejamento/hooks/equipes'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { formatNumber } from '@/lib/format'
import { kmDaPosicao } from '@/lib/xlsx/conserva/layouts'
import { DEMANDA_ITEM_PENDENTE } from '@/types/demandas'
import type { ObraTrecho } from '@/types/gerencial'
import {
  atendidasNoPeriodo,
  atendimentoFechado,
  dataLocal,
  diasDeAtendimento,
  diasDeEquipe,
  distanciaAoVizinho,
  filtrarDemandas,
  filtrarItensProgramacao,
  filtrarLancamentos,
  impactoDoDeslocamento,
  programacaoPorEquipe,
  resumoDasEquipes,
  semanasProgramacao,
  servicoDasDemandas,
  visitasJuntaveis,
  type DemandaPainel,
  type DiaDeEquipe,
  type EquipePainel,
  type FaixaDeslocamento,
  type FiltroPainel,
  type ItemProgPainel,
  type LancPainel,
  type MetaServico,
  type ResumoEquipe,
  type SemanaPainel
} from './calculo'
import { useDemandasPainel, useLancamentosPainel, useProgramacaoPainel } from './hooks'
import type { OpcoesFiltro } from './components/FiltrosPainel'

export interface Nomes {
  equipe: (id: string | null) => string
  tipo: (id: string | null) => string
  encarregado: (id: string | null) => string
  servico: (id: string | null) => string
  local: (id: string | null) => string
  /** "BR-060 km 164,000 a 165,000" (ou só o nome, sem posição) */
  trecho: (id: string | null, de: number | null, ate?: number | null) => string
  equipeCadastro: (id: string) => EquipePainel | undefined
}

export interface DadosPainel {
  consultas: { isLoading: boolean; error: unknown; refetch: () => void }
  lancamentos: LancPainel[]
  demandas: DemandaPainel[]
  itens: ItemProgPainel[]
  semanas: SemanaPainel[]
  fechado: { atendimento: number | null; itens: number; cumpridos: number }
  semanaAtual: SemanaPainel | null
  recebidas: DemandaPainel[]
  atendidas: DemandaPainel[]
  pendentes: DemandaPainel[]
  vencidas: DemandaPainel[]
  tempoMedio: number | null
  tempoMediana: number | null
  noPrazo: { sim: number; comPrazo: number }
  servicoDaDemanda: Map<string, string>
  dias: DiaDeEquipe[]
  kmPorDia: number | null
  rendimento: { medio: number | null; dias: number }
  impacto: FaixaDeslocamento[]
  vizinho: { mediaKm: number | null; medianaKm: number | null; demandas: number }
  juntaveis: ReturnType<typeof visitasJuntaveis>
  equipes: ResumoEquipe[]
  opcoes: OpcoesFiltro
  nomes: Nomes
}

const media = (v: number[]): number | null =>
  v.length ? v.reduce((a, b) => a + b, 0) / v.length : null

const mediana = (v: number[]): number | null => {
  if (!v.length) return null
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

const porNome = (a: { rotulo: string }, b: { rotulo: string }): number =>
  a.rotulo.localeCompare(b.rotulo, 'pt-BR', { numeric: true })

export function usePainelConserva(
  obraId: string | null | undefined,
  filtro: FiltroPainel,
  hoje: string,
  janelaDias: number
): DadosPainel {
  const { de, ate } = filtro
  // o prazo vencido é contado de quando a tela abriu
  const [agora] = useState(() => Date.now())
  const lanc = useLancamentosPainel(obraId, de, ate)
  const dem = useDemandasPainel(obraId, de, ate)
  const prog = useProgramacaoPainel(obraId, de, ate)
  const equipesQ = useEquipes(obraId, { incluirInativas: true })
  const encarregados = useEncarregados(obraId, true)
  const contratos = useContratos(obraId)
  const frentes = useFrentes(obraId)
  const servicos = useServicosConserva(obraId)
  const tiposDemanda = useTiposDemanda(obraId)
  const trechos = useObraTrechos(obraId)

  const cad = useMemo(() => {
    // a equipe de fora do organograma leva o tipo, o encarregado e o contrato que mais aparecem nos lançamentos dela
    const doLancamento = new Map<string, Map<string, number>>()
    for (const l of lanc.data ?? []) {
      if (!l.equipe_id) continue
      for (const [campo, v] of [
        ['tipo', l.frente_id],
        ['enc', l.encarregado_id],
        ['contrato', l.contrato_id]
      ] as const) {
        if (!v) continue
        const k = `${l.equipe_id}|${campo}`
        const m = doLancamento.get(k) ?? new Map<string, number>()
        m.set(v, (m.get(v) ?? 0) + 1)
        doLancamento.set(k, m)
      }
    }
    const maisUsado = (equipe: string, campo: string): string | null => {
      const m = doLancamento.get(`${equipe}|${campo}`)
      return m ? [...m.entries()].sort((a, b) => b[1] - a[1])[0]![0] : null
    }
    const equipes: EquipePainel[] = (equipesQ.data ?? [])
      .filter((e) => !e.is_sistema)
      .map((e) => ({
        id: e.id,
        nome: e.nome,
        frente_id: e.frente_id ?? maisUsado(e.id, 'tipo'),
        encarregado_id: e.encarregado_id ?? maisUsado(e.id, 'enc'),
        contrato_id: e.contrato_id ?? maisUsado(e.id, 'contrato')
      }))
    const metas = new Map<string, MetaServico>()
    for (const s of servicos.data ?? []) if (s.meta_diaria) metas.set(s.id, s.meta_diaria)
    const mapa = <T extends { id: string }>(l: readonly T[] | undefined): Map<string, T> =>
      new Map((l ?? []).map((x) => [x.id, x]))
    const eq = mapa(equipes)
    const enc = mapa(encarregados.data)
    const tip = mapa(frentes.data)
    const srv = mapa(servicos.data)
    const loc = mapa(trechos.data)
    const kmTxt = (t: ObraTrecho, m: number): string => formatNumber(kmDaPosicao(m, t), 3)
    const nomes: Nomes = {
      equipe: (id) => (id ? (eq.get(id)?.nome ?? 'Equipe excluída') : 'Sem equipe'),
      tipo: (id) => (id ? (tip.get(id)?.nome ?? '—') : '—'),
      encarregado: (id) => {
        const e = id ? enc.get(id) : undefined
        return e ? e.apelido || e.nome : '—'
      },
      servico: (id) => (id ? (srv.get(id)?.descricao ?? 'Serviço fora do cadastro') : '—'),
      local: (id) => (id ? (loc.get(id)?.nome ?? '—') : '—'),
      trecho: (id, a, b) => {
        const t = id ? loc.get(id) : undefined
        if (!t) return '—'
        if (a == null || t.tipo !== 'eixo') return t.nome
        const ka = kmTxt(t, a)
        const kb = b == null || b === a ? null : kmTxt(t, b)
        return kb ? `${t.nome} km ${ka} a ${kb}` : `${t.nome} km ${ka}`
      },
      equipeCadastro: (id) => eq.get(id)
    }
    const opcoes: OpcoesFiltro = {
      contratos: (contratos.data ?? [])
        .map((c) => ({ valor: c.id, rotulo: c.nome ? `${c.numero} · ${c.nome}` : c.numero }))
        .sort(porNome),
      encarregados: (encarregados.data ?? [])
        .map((e) => ({ valor: e.id, rotulo: e.apelido || e.nome }))
        .sort(porNome),
      tipos: (frentes.data ?? [])
        .filter((f) => f.ativa)
        .map((f) => ({ valor: f.id, rotulo: f.nome }))
        .sort(porNome),
      equipes: equipes.map((e) => ({ valor: e.id, rotulo: e.nome })).sort(porNome),
      servicos: (servicos.data ?? [])
        .map((s) => ({ valor: s.id, rotulo: s.descricao }))
        .sort(porNome),
      tiposDemanda: (tiposDemanda.data ?? [])
        .map((t) => ({ valor: t.id, rotulo: t.nome }))
        .sort(porNome),
      locais: (trechos.data ?? [])
        .filter((t) => t.tipo === 'eixo')
        .map((t) => ({ valor: t.id, rotulo: t.nome }))
    }
    return { equipes, metas, nomes, opcoes }
  }, [
    lanc.data,
    equipesQ.data,
    encarregados.data,
    contratos.data,
    frentes.data,
    servicos.data,
    tiposDemanda.data,
    trechos.data
  ])

  const calc = useMemo(() => {
    const todosL = lanc.data ?? []
    const servicoDaDemanda = servicoDasDemandas(todosL)
    const lancamentos = filtrarLancamentos(todosL, filtro, cad.equipes)
    const demandas = filtrarDemandas(dem.data ?? [], filtro, cad.equipes, servicoDaDemanda)
    const itens = filtrarItensProgramacao(prog.data ?? [], filtro, cad.equipes)
    const semanas = semanasProgramacao(itens, de, ate, hoje)
    const recebidas = demandas.filter(
      (d) => dataLocal(d.recebida_em) >= de && dataLocal(d.recebida_em) <= ate
    )
    const atendidas = atendidasNoPeriodo(demandas, de, ate)
    const pendentes = demandas.filter((d) =>
      (DEMANDA_ITEM_PENDENTE as readonly string[]).includes(d.situacao)
    )
    const vencidas = pendentes.filter(
      (d) => d.prazo_efetivo != null && Date.parse(d.prazo_efetivo) < agora
    )
    const tempos = atendidas.map(diasDeAtendimento).filter((x): x is number => x != null)
    const comPrazo = atendidas.filter((d) => d.atendido_fora_do_prazo != null)
    const dias = diasDeEquipe(lancamentos, cad.metas)
    const comMeta = dias.filter((d) => d.rendimento != null).map((d) => d.rendimento!)
    return {
      lancamentos,
      demandas,
      itens,
      semanas,
      fechado: atendimentoFechado(semanas),
      semanaAtual: semanas.find((s) => s.momento === 'em_andamento') ?? null,
      recebidas,
      atendidas,
      pendentes,
      vencidas,
      tempoMedio: media(tempos),
      tempoMediana: mediana(tempos),
      noPrazo: {
        sim: comPrazo.filter((d) => d.atendido_fora_do_prazo === false).length,
        comPrazo: comPrazo.length
      },
      servicoDaDemanda,
      dias,
      kmPorDia: media(dias.map((d) => d.km)),
      rendimento: { medio: media(comMeta), dias: comMeta.length },
      impacto: impactoDoDeslocamento(dias),
      vizinho: distanciaAoVizinho(recebidas),
      equipes: resumoDasEquipes(lancamentos, dias, atendidas, programacaoPorEquipe(itens, hoje))
    }
  }, [lanc.data, dem.data, prog.data, filtro, cad, de, ate, hoje, agora])

  const juntaveis = useMemo(
    () => visitasJuntaveis(calc.lancamentos, janelaDias),
    [calc.lancamentos, janelaDias]
  )

  const consultas = [lanc, dem, prog, equipesQ, servicos, trechos]
  return {
    consultas: {
      isLoading: consultas.some((c) => c.isLoading),
      error: consultas.find((c) => c.error)?.error ?? null,
      refetch: () => consultas.forEach((c) => void c.refetch())
    },
    ...calc,
    juntaveis,
    opcoes: cad.opcoes,
    nomes: cad.nomes
  }
}
