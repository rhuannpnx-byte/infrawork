import { z } from 'zod'
import { fn, rpc } from '../contexto'
import { exigir, ferramenta } from '../ferramenta'
import { eq, ler } from '../lib/banco'
import {
  carregarCurvaSDia,
  carregarEapGrupos,
  carregarHistoricoPrecos
} from '@/features/acompanhamento/hooks/valor-agregado'
import {
  criarValorizacao,
  montarComparativoPorServico,
  montarCurvaValorAgregado,
  montarMedicao
} from '@/features/acompanhamento/lib/valor-agregado-calc'
import {
  carregarFotosExport,
  carregarMateriaisProducao,
  carregarViagensExport,
  montarMemoriasFilhos
} from '@/features/acompanhamento/lib/valor-agregado-export'
import {
  analisarServico,
  leituraPrazo,
  prepararDaObra,
  rendimentoPorDono,
  ritmoPorSemana,
  sinaisDaObra,
  type Atraso,
  type LinhaDetalhe,
  type Pares,
  type SeriesObra
} from '@/features/acompanhamento/lib/analise-servico'
import { gerarMedicaoXlsx } from '@/lib/excel/medicao-xlsx'
import type { PlanejamentoTarefaCompleta } from '@/types/planejamento'
import type { ProducaoEnriquecida } from '@/types/acompanhamento'

const OBRA = z.string().uuid().describe('id da obra')
const DATA = z.string().describe('AAAA-MM-DD')

const hoje = () => new Date().toISOString().slice(0, 10)
const inicioDoMes = () => `${hoje().slice(0, 8)}01`
const br = (iso: string) => iso.split('-').reverse().join('/')

/** Linha de base de referência do previsto (a vigente; sem vigente, a última que foi vigente). */
async function baseline(obraId: string) {
  const [p] = await ler<{ id: string; travada_em: string | null; vigente: boolean }>(
    'planejamento',
    {
      colunas: 'id, nome, travada_em, vigente, vigente_em',
      filtros: [
        eq('obra_id', obraId),
        eq('is_baseline', true),
        { coluna: 'vigente_em', op: 'not_is', valor: null }
      ],
      ordem: [
        { coluna: 'vigente', asc: false },
        { coluna: 'vigente_em', asc: false }
      ]
    }
  )
  return p ?? null
}

/** Séries da obra para o módulo de análise do serviço (o mesmo do web e do app). */
const series = (obraId: string) => rpc<SeriesObra>('acompanhamento_series', { _obra_id: obraId })

const prazo = (a: Atraso) => ({
  leitura: leituraPrazo(a).texto,
  situacao: a.situacao,
  atraso_previsto_dias: a.atrasoDias,
  variacao_15_dias: a.variacaoDias,
  fim_plano: a.fimPlano,
  fim_projetado: a.fimProjetado,
  saldo: a.saldo,
  media_15_dias: {
    valor: a.media.valor,
    dias_elegiveis: a.media.dias,
    de: a.media.de,
    ate: a.media.ate
  }
})

const paresSaida = (p: Pares) => ({
  total: p.total,
  acumulado: p.acumulado,
  do_periodo: p.periodo,
  produtividade: {
    real: p.produtividade.real,
    meta: p.produtividade.meta,
    equipes_dia: p.produtividade.equipesDia,
    dias_com_producao: p.produtividade.dias
  }
})

const SEM_SERIE = 'Serviço sem linha de base e sem produção (ou não é um serviço desta obra).'

async function valorAgregado(obraId: string, de: string, ate: string, servico: string | null) {
  const lb = await baseline(obraId)
  const [tarefas, curvaSRows, grupos, hist] = await Promise.all([
    lb
      ? ler<PlanejamentoTarefaCompleta>('vw_planejamento_tarefa_completa', {
          filtros: [eq('planejamento_id', lb.id)],
          ordem: [{ coluna: 'ordem' }]
        })
      : Promise.resolve([] as PlanejamentoTarefaCompleta[]),
    carregarCurvaSDia(obraId),
    carregarEapGrupos(obraId),
    carregarHistoricoPrecos(obraId)
  ])
  const valorizacao = criarValorizacao(grupos, hist, lb?.travada_em?.slice(0, 10) ?? null)
  const tarefasF = servico
    ? tarefas.filter((t) => t.is_indireto || t.item_orcamentario_id === servico)
    : tarefas
  const curvaSF = servico
    ? curvaSRows.filter((r) => r.item_orcamentario_id === servico)
    : curvaSRows
  const gruposF = servico ? grupos.filter((g) => g.id === servico) : grupos
  return {
    lb,
    grupos,
    curvaSRows,
    curva: montarCurvaValorAgregado({
      tarefas: tarefasF,
      curvaSRows: curvaSF,
      hoje: hoje(),
      valorizacao
    }),
    comparativo: montarComparativoPorServico({
      tarefas: tarefasF,
      curvaSRows: curvaSF,
      de,
      ate,
      valorizacao
    }),
    medicao: montarMedicao({
      grupos: gruposF,
      tarefas: tarefasF,
      curvaSRows: curvaSF,
      de,
      ate,
      incluirIndireto: !servico,
      hist
    })
  }
}

export const analises = ferramenta({
  nome: 'analises',
  titulo: 'Análises e relatórios da obra',
  descricao:
    'Leituras consolidadas. acao: resumo (resumo da obra e do dashboard) | previsto_realizado (por serviço: ' +
    'planejado, realizado, % avanço e status; o prazo projetado está em servicos) | curva_s (dia a dia, planejado × realizado por serviço) | ' +
    'servicos (painel do serviço no período de..ate: sem servico_id, a lista de todos os serviços com o prazo — ' +
    'atraso previsto e variação contra 15 dias elegíveis atrás —, os pares real | previsto de Acumulado e Período, a ' +
    'Produtividade contra a meta e a perda do período (dia parado, equipe a menos, rendimento); com servico_id, a ' +
    'análise completa: os mesmos sinais, a ponte "Do plano ao real" e o ritmo dia a dia) | ' +
    'valor_agregado (medição do período, comparativo por serviço e curva de receita/custo projetados; a ' +
    'referência é a linha de base vigente) | medicao_xlsx (a planilha de medição do período em base64: aba ' +
    'Medição, memória por serviço — QDM de viagens nos serviços por viagens — e fotos) | performance (exige ' +
    'servico_id: a Produtividade do serviço no período e o degrau Rendimento da ponte aberto por equipe ou por ' +
    'encarregado, com a meta de cada um, os dias trabalhados e a média dos últimos 15 dias trabalhados) | painel ' +
    '(retrato da visão estratégica do app, engenheiro/adm/god; producao.servicos[id].meta = produção diária ' +
    'da composição de uma equipe) | cliente (visões do papel cliente) | ' +
    'consumo_materiais (de, ate: por material dos serviços com controle de material, o que o produzido pede pela ' +
    'composição × o lançado na produção × o que saiu do estoque, com os serviços, "outros serviços" que consomem ' +
    'o material pela composição sem controlá-lo e os tanques/depósitos; por combustível, o que as composições dos ' +
    'serviços produzidos pedem × o que saiu dos tanques; tudo na unidade do recurso). Período padrão: mês atual.',
  entrada: {
    acao: z.enum([
      'resumo',
      'previsto_realizado',
      'servicos',
      'curva_s',
      'valor_agregado',
      'medicao_xlsx',
      'performance',
      'painel',
      'cliente',
      'consumo_materiais'
    ]),
    obra_id: OBRA,
    de: DATA.optional(),
    ate: DATA.optional(),
    servico_id: z.string().uuid().nullable().optional().describe('agrupador (item_orcamentario)'),
    por: z
      .enum(['equipe', 'encarregado'])
      .optional()
      .describe('performance: abre o rendimento por equipe (padrão) ou por encarregado'),
    incluir_fotos: z.boolean().optional().describe('medicao_xlsx: embute as fotos (padrão true)')
  },
  leitura: true,
  cobre: {
    rpcs: [
      'acompanhamento_series',
      'campo_painel',
      'cliente_producao',
      'cliente_curva_s',
      'cliente_previsto_realizado',
      'consumo_materiais'
    ],
    funcoes: ['acompanhamento-dashboard-resumo']
  },
  async executar(a) {
    const de = a.de ?? inicioDoMes()
    const ate = a.ate ?? hoje()
    switch (a.acao) {
      case 'resumo': {
        const [resumo] = await ler('vw_acompanhamento_obra_resumo', {
          filtros: [eq('obra_id', a.obra_id)]
        })
        const dashboard = await fn('acompanhamento-dashboard-resumo', {
          obra_id: a.obra_id,
          periodo_dias: 30
        }).catch((e) => ({ erro: String(e) }))
        return { resumo, dashboard }
      }
      case 'previsto_realizado':
        return ler('vw_acompanhamento_previsto_x_realizado', {
          colunas:
            'item_orcamentario_id, codigo, descricao, unidade, qtd_plan, qtd_real, pct_avanco, data_inicio_plan, ' +
            'data_fim_plan, dias_plan, dias_real, data_primeira_realizacao, data_ultima_realizacao, ' +
            'pct_esperado_hoje, status, qtd_plan_periodo, producao_diaria_plan',
          filtros: [
            eq('obra_id', a.obra_id),
            ...(a.servico_id ? [eq('item_orcamentario_id', a.servico_id)] : [])
          ]
        })
      case 'servicos': {
        const s = await series(a.obra_id)
        const periodo = { de, ate }
        const referencia = s.referencia
        if (!a.servico_id) {
          return {
            hoje: s.hoje,
            periodo,
            referencia,
            servicos: sinaisDaObra(s, periodo).map((x) => ({
              id: x.id,
              codigo: x.codigo,
              descricao: x.descricao,
              unidade: x.unidade,
              prazo: prazo(x.atraso),
              ...paresSaida(x.pares),
              perda_do_periodo: {
                plano: x.perda.plano,
                dia_parado: x.perda.diaParado,
                equipe_a_menos: x.perda.equipe,
                rendimento: x.perda.rendimento,
                principal: x.perda.principal
              }
            }))
          }
        }
        const an = analisarServico(s, a.servico_id, periodo)
        if (!an) return { hoje: s.hoje, referencia, aviso: SEM_SERIE }
        return {
          hoje: an.hoje,
          periodo: an.periodo,
          referencia,
          servico: {
            id: an.id,
            codigo: an.serie.codigo,
            descricao: an.serie.descricao,
            unidade: an.serie.unidade,
            meta_por_equipe: an.serie.meta,
            inicio_plano: an.serie.inicio,
            fim_plano: an.serie.fim
          },
          prazo: {
            ...prazo(an.atraso),
            ha_15_dias: an.atraso.anterior
              ? {
                  ref: an.atraso.anterior.ref,
                  atraso_previsto_dias: an.atraso.anterior.atrasoDias,
                  fim_projetado: an.atraso.anterior.fimProjetado
                }
              : null
          },
          ...paresSaida(an.pares),
          do_plano_ao_real: {
            sem_meta: an.ponte.semMeta,
            passos: an.ponte.passos
              .filter((p) => p.mostrar || Math.abs(p.valor) > 1e-9)
              .map((p) => ({ degrau: p.id, rotulo: p.rotulo, valor: p.valor, tipo: p.tipo }))
          },
          ritmo:
            an.ritmo.length > 60
              ? { por: 'semana', semanas: ritmoPorSemana(an.ritmo) }
              : { por: 'dia', dias: an.ritmo }
        }
      }
      case 'curva_s':
        return ler('vw_acompanhamento_curva_s', {
          colunas: 'item_orcamentario_id, data, planejado_dia, realizado_dia',
          filtros: [
            eq('obra_id', a.obra_id),
            { coluna: 'data', op: 'gte', valor: de },
            { coluna: 'data', op: 'lte', valor: ate },
            ...(a.servico_id ? [eq('item_orcamentario_id', a.servico_id)] : [])
          ],
          ordem: [{ coluna: 'data' }]
        })
      case 'valor_agregado': {
        const r = await valorAgregado(a.obra_id, de, ate, a.servico_id ?? null)
        return {
          periodo: { de, ate },
          referencia: r.lb,
          medicao: r.medicao,
          total_medido: r.medicao.reduce((s, x) => s + x.medicao_valor, 0),
          comparativo: r.comparativo,
          curva: r.curva
        }
      }
      case 'medicao_xlsx': {
        const r = await valorAgregado(a.obra_id, de, ate, a.servico_id ?? null)
        if (r.medicao.length === 0) throw new Error('Sem medição no período.')
        const [producao, materiais, viagens, fotos, obra] = await Promise.all([
          ler<ProducaoEnriquecida>('vw_acompanhamento_producao_enriquecida', {
            filtros: [
              eq('obra_id', a.obra_id),
              { coluna: 'data', op: 'gte', valor: de },
              { coluna: 'data', op: 'lte', valor: ate }
            ]
          }),
          carregarMateriaisProducao(a.obra_id, de, ate),
          carregarViagensExport(a.obra_id, de, ate),
          a.incluir_fotos === false ? Promise.resolve([]) : carregarFotosExport(a.obra_id, de, ate),
          ler<{ nome: string }>('obras', { colunas: 'nome', filtros: [eq('id', a.obra_id)] })
        ])
        const memorias = montarMemoriasFilhos(
          r.grupos,
          r.curvaSRows,
          producao,
          materiais,
          a.servico_id ?? null,
          de,
          ate,
          viagens
        )
        const nome = obra[0]?.nome ?? 'Obra'
        const dmy = (s: string) => s.split('-').reverse().join('.')
        const blob = await gerarMedicaoXlsx({
          obraNome: nome,
          periodoLabel: `${br(de)} a ${br(ate)}`,
          periodoArquivo: `${dmy(de)} - ${dmy(ate)}`,
          medicao: r.medicao,
          memorias,
          fotos
        })
        return {
          arquivo: `Medição ${nome} ${dmy(de)} - ${dmy(ate)}.xlsx`,
          total_medido: r.medicao.reduce((s, x) => s + x.medicao_valor, 0),
          base64: Buffer.from(await blob.arrayBuffer()).toString('base64')
        }
      }
      case 'performance': {
        const servicoId = exigir(a.servico_id, 'servico_id', 'performance')
        const por = a.por ?? 'equipe'
        const [s, producao, equipes, encarregados] = await Promise.all([
          series(a.obra_id),
          ler<{
            data: string
            equipe_id: string | null
            encarregado_id: string | null
            quantidade: number
            fator_conversao: number | null
          }>('acompanhamento_producao', {
            colunas: 'id, data, equipe_id, encarregado_id, quantidade, fator_conversao',
            filtros: [
              eq('obra_id', a.obra_id),
              eq('item_orcamentario_id', servicoId),
              { coluna: 'data', op: 'gte', valor: de },
              { coluna: 'data', op: 'lte', valor: ate }
            ]
          }),
          ler<{ id: string; nome: string }>('equipe', {
            colunas: 'id, nome',
            filtros: [eq('obra_id', a.obra_id)]
          }),
          ler<{ id: string; nome: string }>('encarregado', {
            colunas: 'id, nome',
            filtros: [eq('obra_id', a.obra_id)]
          })
        ])
        const p = prepararDaObra(s, servicoId)
        const an = analisarServico(s, servicoId, { de, ate })
        if (!p || !an) return { aviso: SEM_SERIE }
        const linhas: LinhaDetalhe[] = producao.map((l) => ({
          d: l.data,
          e: l.equipe_id,
          n: l.encarregado_id,
          q: Number(l.quantidade) * Number(l.fator_conversao ?? 1)
        }))
        const r = rendimentoPorDono(p, { de, ate }, linhas, por)
        const nomes = new Map([...equipes, ...encarregados].map((x) => [x.id, x.nome]))
        const semDono = por === 'equipe' ? 'Sem equipe' : 'Sem encarregado'
        return {
          servico: {
            id: servicoId,
            codigo: p.serie.codigo,
            descricao: p.serie.descricao,
            unidade: p.serie.unidade,
            meta_por_equipe: p.serie.meta
          },
          periodo: an.periodo,
          produtividade: paresSaida(an.pares).produtividade,
          por,
          rendimento: {
            total: r.total,
            esperado_pela_ponte: r.esperado,
            fecha: r.fecha,
            diferenca: r.diferenca
          },
          donos: r.donos.map((d) => ({
            id: d.id,
            nome: d.id ? (nomes.get(d.id) ?? null) : semDono,
            produzido: d.produzido,
            meta: d.meta,
            rendimento: d.rendimento,
            dias_trabalhados: d.dias,
            media_por_dia: d.media,
            media_ultimos_15_dias: d.mediaRecente,
            media_15_dias_anteriores: d.mediaAnterior,
            ultimo_dia: d.ultimo
          }))
        }
      }
      case 'painel':
        return rpc('campo_painel', { _obra_id: a.obra_id })
      case 'cliente': {
        const [producao, curva, pxr] = await Promise.all([
          rpc('cliente_producao', { _obra_id: a.obra_id }),
          rpc('cliente_curva_s', { _obra_id: a.obra_id }),
          rpc('cliente_previsto_realizado', { _obra_id: a.obra_id })
        ])
        return { producao, curva_s: curva, previsto_realizado: pxr }
      }
      case 'consumo_materiais':
        return rpc('consumo_materiais', { _obra_id: a.obra_id, _de: de, _ate: ate })
    }
    return exigir(null, 'acao', 'desconhecida')
  }
})
