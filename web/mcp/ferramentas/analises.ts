import { z } from 'zod'
import { fn, rpc } from '../contexto'
import { exigir, ferramenta } from '../ferramenta'
import { eq, ler } from '../lib/banco'
import { ordemDosServicos } from '../lib/ordem-servicos'
import { compararPorMapa } from '@/lib/orcamento/ordem-servicos'
import {
  carregarCurvaSDia,
  carregarEapGrupos,
  carregarHistoricoPrecos
} from '@/features/acompanhamento/hooks/valor-agregado'
import {
  criarValorizacao,
  montarComparativoPorServico,
  montarCurvaValorAgregado,
  montarMedicao,
  montarResultadoPeriodo
} from '@/features/acompanhamento/lib/valor-agregado-calc'
import {
  carregarFotosExport,
  carregarMateriaisProducao,
  carregarViagensExport,
  montarMemoriasFilhos
} from '@/features/acompanhamento/lib/valor-agregado-export'
import { gerarMedicaoXlsx } from '@/lib/excel/medicao-xlsx'
import {
  anosDoPlano,
  gradeMesAMes,
  gradePorServico,
  lerMesAMes,
  porItem,
  porServico,
  type GradeMesAMes,
  type LinhaPorItem,
  type ResultadoValores
} from '@/lib/orcamento/mes-a-mes'
import type { PlanejamentoTarefaCompleta } from '@/types/planejamento'
import type { ProducaoEnriquecida } from '@/types/acompanhamento'

const OBRA = z.string().uuid().describe('id da obra')
const DATA = z.string().describe('AAAA-MM-DD')

const hoje = () => new Date().toISOString().slice(0, 10)
const inicioDoMes = () => `${hoje().slice(0, 8)}01`
const br = (iso: string) => iso.split('-').reverse().join('/')
const reais = (v: number) => Math.round(v * 100) / 100

/** Venda, custo, taxas e lucro em reais e a margem em %. */
function valoresMcp(v: ResultadoValores): Record<string, number | null> {
  return {
    venda: reais(v.venda),
    custo: reais(v.custo),
    taxas: reais(v.taxas),
    lucro: reais(v.lucro),
    margem_perc: v.margem == null ? null : Math.round(v.margem * 1e4) / 100
  }
}

/** A grade mês a mês em números arredondados (reais; percentual em %), sem as linhas de título. */
function gradeMcp(g: GradeMesAMes) {
  return {
    colunas: g.colunas.map((c) => ({ chave: c.chave, rotulo: c.rotulo })),
    linhas: g.linhas
      .filter((l) => l.tipo !== 'secao')
      .map((l) => ({
        rotulo: l.rotulo,
        tipo: l.tipo,
        valores: Object.fromEntries(
          Object.entries(l.valores).map(([k, v]) => [
            k,
            v === null ? null : l.tipo === 'pct' ? Math.round(v * 1e4) / 100 : reais(v)
          ])
        )
      }))
  }
}

/** Valor medido a preços iniciais (PI) e parcela do reajuste (PR) do período. */
function totaisPiPr(medicao: { medicao_valor: number; valor_pi: number }[]) {
  const total = medicao.reduce((s, x) => s + x.medicao_valor, 0)
  const pi = medicao.reduce((s, x) => s + x.valor_pi, 0)
  return { total_pi: reais(pi), total_pr: reais(total - pi) }
}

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
    tarefas,
    valorizacao,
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
    'planejado, realizado, % avanço, status e desvio) | curva_s (dia a dia, planejado × realizado por serviço) | ' +
    'valor_agregado (medição do período, comparativo por serviço e curva de receita/custo projetados; a ' +
    'referência é a linha de base vigente) | medicao_xlsx (a planilha de medição do período em base64: aba ' +
    'Medição, memória por serviço — QDM de viagens nos serviços por viagens — e fotos; total_pi = valor medido a ' +
    'preços iniciais, antes dos reajustes aplicados, e total_pr = a parcela do reajuste) | resultado_periodo ' +
    '(de, ate: venda, custo direto, custo indireto, taxas, lucro e margem do período, previsto pela linha de base ' +
    'vigente × executado pela produção lançada até hoje, com a taxa vigente; é a seção "Resultado por período" da ' +
    'Lucratividade) | performance (produção ' +
    'por equipe/encarregado e histórico de produtividade de outras obras para os códigos de serviço) | painel ' +
    '(retrato da visão estratégica do app, engenheiro/adm/god; producao.servicos[id].meta = produção diária ' +
    'da composição de uma equipe) | cliente (visões do papel cliente) | ' +
    'consumo_materiais (de, ate: por material dos serviços com controle de material, o que o produzido pede pela ' +
    'composição × o lançado na produção × o que saiu do estoque, com os serviços, "outros serviços" que consomem ' +
    'o material pela composição sem controlá-lo e os tanques/depósitos; por combustível, o que as composições dos ' +
    'serviços produzidos pedem × o que saiu dos tanques; tudo na unidade do recurso) | lucratividade_ano (ano, por: ' +
    'a tabela de resultado da Lucratividade no recorte do ano, ou do orçamento inteiro sem ano: venda, custo, ' +
    'taxas, lucro e margem; por=servico (padrão) = um por serviço do orçamento, os mesmos do cronograma, com a ' +
    'venda ligada ao serviço contra o custo dele, sem_custo = venda sem composição (margem cheia), ' +
    'fora_do_cronograma, e a venda sem serviço; por=item = cada item da planilha até nivel_max (padrão 1), com o ' +
    'custo dos serviços rateado pela venda alocada, e os custos sem item da planilha; o total e o que fica fora ' +
    'do plano; anos = os anos com meses no plano. Para avaliar a margem real use por=servico: na visão por item ' +
    'um serviço que recebe venda de vários itens tem o custo espalhado entre eles) | mes_a_mes_servico (medida: ' +
    'faturamento | custo | resultado — a aba "Mês a mês por serviço": uma linha por serviço por mês, total do ' +
    'ano, fora do plano e total; resultado = venda − custo − taxas, com a linha Resultado (%)) | mes_a_mes (a aba "Mês a ' +
    'mês" da Lucratividade, no formato do painel gerencial: Custo indireto = um por grupo da composição mês a mês, ' +
    'um por indireto sem grupos e uma linha por componente da taxa vigente (sobre a venda ou sobre o custo), com o ' +
    'Subtotal custo indireto já com as taxas; Custo direto = uma linha por classe gerencial dos recursos, na ordem da ' +
    'lista da empresa (a parte de cada classe no custo da composição de cada serviço; "Material sem classe" = ' +
    'material e ADM sem classe; "Outros custos diretos" = serviço sem composição), com o Subtotal custo direto; ' +
    'Resultado = Receitas, Despesas (indireto com as taxas + direto), Resultado (R$) e Resultado (%); por mês, ' +
    'total do ano, fora do plano e total). As duas distribuem pelo plano em edição (sem ele, a linha de base), aos preços de hoje do ' +
    'orçamento: direto pela quantidade do plano em cada mês, indireto mês a mês pela composição, valor fechado ' +
    'por igual na barra da tarefa; o que não cai em mês nenhum é "fora do plano", e a soma dos anos com ele fecha ' +
    'com a Lucratividade. plano.desatualizado = o plano mudou depois do último cálculo (abrir o cronograma ' +
    'recalcula). Período padrão: mês atual.',
  entrada: {
    acao: z.enum([
      'resumo',
      'previsto_realizado',
      'curva_s',
      'valor_agregado',
      'medicao_xlsx',
      'resultado_periodo',
      'performance',
      'painel',
      'cliente',
      'consumo_materiais',
      'lucratividade_ano',
      'mes_a_mes',
      'mes_a_mes_servico'
    ]),
    obra_id: OBRA,
    de: DATA.optional(),
    ate: DATA.optional(),
    servico_id: z.string().uuid().nullable().optional().describe('agrupador (item_orcamentario)'),
    codigos_servico: z.array(z.string()).optional().describe('performance: códigos da composição'),
    incluir_fotos: z.boolean().optional().describe('medicao_xlsx: embute as fotos (padrão true)'),
    ano: z
      .number()
      .int()
      .optional()
      .describe('lucratividade_ano: ano do calendário (sem ano, o orçamento inteiro)'),
    nivel_max: z
      .number()
      .int()
      .min(0)
      .max(10)
      .optional()
      .describe(
        'lucratividade_ano: até que nível da planilha listar (0 = só o primeiro; padrão 1)'
      ),
    por: z
      .enum(['servico', 'item'])
      .optional()
      .describe(
        'lucratividade_ano: por serviço do orçamento/cronograma (padrão) ou por item da planilha'
      ),
    medida: z
      .enum(['faturamento', 'custo', 'resultado'])
      .optional()
      .describe('mes_a_mes_servico: o valor de cada célula (padrão faturamento)')
  },
  leitura: true,
  cobre: {
    rpcs: [
      'acompanhamento_perf_historico',
      'campo_painel',
      'cliente_producao',
      'cliente_curva_s',
      'cliente_previsto_realizado',
      'consumo_materiais',
      'orcamento_mes_a_mes'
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
      case 'previsto_realizado': {
        const [linhas, ordem] = await Promise.all([
          ler<{ item_orcamentario_id: string; codigo: string }>(
            'vw_acompanhamento_previsto_x_realizado',
            {
              filtros: [
                eq('obra_id', a.obra_id),
                ...(a.servico_id ? [eq('item_orcamentario_id', a.servico_id)] : [])
              ]
            }
          ),
          ordemDosServicos(a.obra_id)
        ])
        // na ordem única dos serviços, a mesma das telas
        return linhas.sort(
          compararPorMapa(
            ordem.porItem,
            (l) => l.item_orcamentario_id,
            (l) => l.codigo
          )
        )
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
          ...totaisPiPr(r.medicao),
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
          ...totaisPiPr(r.medicao),
          base64: Buffer.from(await blob.arrayBuffer()).toString('base64')
        }
      }
      case 'resultado_periodo': {
        const r = await valorAgregado(a.obra_id, de, ate, null)
        if (!r.lb) throw new Error('Sem linha de base vigente: trave um plano e torne-o vigente.')
        const [c] = await ler<{
          aliquota_total_perc: number | null
          aliquota_custo_perc: number | null
        }>('vw_orcamento_consolidado', {
          colunas: 'aliquota_total_perc, aliquota_custo_perc',
          filtros: [eq('obra_id', a.obra_id)]
        })
        const res = montarResultadoPeriodo({
          tarefas: r.tarefas,
          curvaSRows: r.curvaSRows,
          valorizacao: r.valorizacao,
          de,
          ate,
          hoje: hoje(),
          aliquotas: {
            venda: Number(c?.aliquota_total_perc ?? 0),
            custo: Number(c?.aliquota_custo_perc ?? 0)
          }
        })
        const fmt = (v: typeof res.previsto) => ({
          venda: reais(v.venda),
          custo_direto: reais(v.custo_direto),
          custo_indireto: reais(v.custo_indireto),
          taxas: reais(v.taxas),
          lucro: reais(v.lucro),
          margem_perc: v.margem == null ? null : Math.round(v.margem * 1e4) / 100
        })
        return {
          periodo: { de, ate },
          referencia: r.lb,
          executado_ate: res.executado_ate,
          previsto: fmt(res.previsto),
          executado: fmt(res.executado)
        }
      }
      case 'performance': {
        const prod = await ler('vw_acompanhamento_produtividade_equipe', {
          filtros: [eq('obra_id', a.obra_id)]
        })
        const historico = a.codigos_servico?.length
          ? await rpc('acompanhamento_perf_historico', {
              p_servico_codigos: a.codigos_servico,
              p_obra_atual: a.obra_id
            })
          : null
        return { produtividade_por_equipe: prod, historico_outras_obras: historico }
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
      case 'lucratividade_ano': {
        const d = lerMesAMes(await rpc('orcamento_mes_a_mes', { _obra_id: a.obra_id }))
        const anos = anosDoPlano(d)
        if (a.ano !== undefined && !anos.includes(a.ano))
          throw new Error(
            `O plano não tem meses em ${a.ano}. Anos com meses: ${anos.join(', ') || 'nenhum'}.`
          )
        if (a.por !== 'item') {
          const rs = porServico(d, a.ano ?? 'tudo')
          return {
            recorte: a.ano ?? 'orcamento_inteiro',
            por: 'servico',
            anos,
            plano: d.plano,
            servicos: rs.linhas.map((l) => ({
              codigo: l.codigo,
              descricao: l.descricao,
              tipo: l.tipo,
              sem_custo: l.semCusto,
              fora_do_cronograma: l.foraDoCronograma,
              ...valoresMcp(l)
            })),
            venda_sem_servico: rs.semServico ? valoresMcp(rs.semServico) : null,
            servicos_sem_custo: {
              quantidade: rs.semCusto.quantidade,
              venda: reais(rs.semCusto.venda)
            },
            total: valoresMcp(rs.total),
            fora_do_plano:
              a.ano === undefined
                ? null
                : { venda: reais(rs.fora.venda), custo: reais(rs.fora.custo) }
          }
        }
        const r = porItem(d, a.ano ?? 'tudo')
        const nivelMax = a.nivel_max ?? 1
        const itens: Record<string, unknown>[] = []
        const listar = (ls: LinhaPorItem[]): void => {
          for (const l of ls) {
            itens.push({
              codigo: l.codigo,
              descricao: l.descricao,
              nivel: l.nivel,
              ...valoresMcp(l)
            })
            if (l.nivel < nivelMax) listar(l.filhos)
          }
        }
        listar(r.linhas)
        return {
          recorte: a.ano ?? 'orcamento_inteiro',
          por: 'item',
          anos,
          plano: d.plano,
          itens,
          custos_sem_item_da_planilha: r.semItem ? valoresMcp(r.semItem) : null,
          total: valoresMcp(r.total),
          fora_do_plano:
            a.ano === undefined ? null : { venda: reais(r.fora.venda), custo: reais(r.fora.custo) }
        }
      }
      case 'mes_a_mes': {
        const d = lerMesAMes(await rpc('orcamento_mes_a_mes', { _obra_id: a.obra_id }))
        return { plano: d.plano, aliquotas: d.aliquotas, ...gradeMcp(gradeMesAMes(d)) }
      }
      case 'mes_a_mes_servico': {
        const d = lerMesAMes(await rpc('orcamento_mes_a_mes', { _obra_id: a.obra_id }))
        const medida = a.medida ?? 'faturamento'
        return { plano: d.plano, medida, ...gradeMcp(gradePorServico(d, medida)) }
      }
    }
    return exigir(null, 'acao', 'desconhecida')
  }
})
