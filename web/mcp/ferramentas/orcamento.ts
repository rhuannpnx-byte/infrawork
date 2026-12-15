import { z } from 'zod'
import { fn, rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { contar, eq, gravar, ler } from '../lib/banco'
import { ARQUIVO, abrirPlanilha, blobBase64, resumoParse, validas } from '../lib/planilha'
import {
  gerarModeloOrcamento,
  orcamentoToPayload,
  parseOrcamento
} from '@/lib/xlsx/templates/orcamento'
import { compararCodigo } from '@/lib/ordenar-codigo'
import { compararServicos } from '@/lib/orcamento/ordem-servicos'
import { receitasDentro, type NoPlanilha } from '@/features/orcamento/lib/selecao-grupo'
import { REGRA_LUCRO, marcarVinculo, reais, servicosComIndireto } from '../lib/indireto-planilha'

const OBRA = z.string().uuid().describe('id da obra (veja quem_sou)')

/** Linha da vw_orcamento_consolidado (migração 0090). */
interface Consolidado {
  venda_total: number | null
  custo_direto_calc: number | null
  custo_direto_real: number | null
  custo_indireto_vinculado: number | null
  custo_indireto_standalone: number | null
  aliquota_total_perc: number | null
  /** 0119: parte da taxa vigente sobre o custo */
  aliquota_custo_perc: number | null
  impostos: number | null
  lucro_liquido: number | null
  lucratividade_perc: number | null
  /** 0121: venda a preços iniciais (antes dos reajustes aplicados) e a parcela do reajuste */
  venda_pi: number | null
  venda_pr: number | null
}

interface ItemIndiretoLido {
  id: string
  codigo: string | null
  descricao: string | null
  valor_total: number | null
  distribuicao_perc: number | null
}
const ITEM_COLS =
  'id, parent_id, nivel, codigo, codigo_referencia, descricao, tipo, unidade, quantidade, venda_unitaria, ' +
  'venda_total_calc, ' +
  'servico_id, indireto_id, quantidade_referencia, unidade_referencia, qtd_ref_modo, ordem, ' +
  'custo_unitario_calc, custo_total_calc, lucratividade_perc_calc, aditivo_id'
type ItemLido = Record<string, unknown> & { codigo: string; ordem?: number | null; tipo?: string }

async function obraTemplate(obraId: string) {
  const [o] = await ler<{ codigo: string; nome: string; empresa_id: string }>('obras', {
    colunas: 'codigo, nome, empresa_id',
    filtros: [eq('id', obraId)]
  })
  if (!o) throw new Error('Obra não encontrada ou sem acesso.')
  const [e] = await ler<{ nome: string }>('empresas', {
    colunas: 'nome',
    filtros: [eq('id', o.empresa_id)]
  })
  return { empresaNome: e?.nome ?? '', obraCodigo: o.codigo, obraNome: o.nome }
}

export const orcamentoImportar = ferramenta({
  nome: 'orcamento_importar',
  modulo: 'orcamento',
  titulo: 'Importar planilha orçamentária',
  descricao:
    'Sobe a planilha de venda da obra (etapas, receitas e o agrupamento das receitas em serviços com rateio), ' +
    'no modelo do InfraWork. acao "modelo" devolve o .xlsx do modelo em base64 (abas Orçamento/Agrupamentos). ' +
    'acao "importar": mande o .xlsx (base64 ou url) ou as linhas em JSON (itens/alocacoes/servicos no formato ' +
    'da RPC importar_orcamento). Sem confirmar=true devolve só a prévia (linhas válidas e erros); com ' +
    'confirmar=true grava tudo ou nada. existentes: "pular" mantém o que já existe, "atualizar" sobrescreve ' +
    'descrição, quantidade, preço e serviços. Regras: com linha de base vigente o orçamento fica travado; depois ' +
    'do 1º aditivo a planilha de venda só muda por aditivo.',
  entrada: {
    acao: z.enum(['modelo', 'importar']),
    obra_id: OBRA,
    ...ARQUIVO,
    itens: z
      .array(z.record(z.string(), z.any()))
      .optional()
      .describe(
        '[{row, codigo, descricao, unidade, quantidade, venda_unitaria, codigo_referencia}] — sem unidade = ' +
          'etapa; codigo_referencia = código do órgão (SICRO, SINAPI), opcional'
      ),
    alocacoes: z
      .array(z.record(z.string(), z.any()))
      .optional()
      .describe(
        '[{row, codigo (da receita), criterio: percentual|peso|venda, compoe, destinos:[{servico, valor}]}]'
      ),
    servicos: z
      .array(z.record(z.string(), z.any()))
      .optional()
      .describe('quantidade/unidade manual de serviços: [{servico, quantidade, unidade}]'),
    existentes: z.enum(['pular', 'atualizar']).optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    funcoes: ['import-orcamento'],
    rpcs: ['importar_orcamento'],
    tabelas: ['item_orcamentario']
  },
  async executar(a) {
    if (a.acao === 'modelo')
      return {
        arquivo: 'modelo-orcamento.xlsx',
        base64: await blobBase64(gerarModeloOrcamento(await obraTemplate(a.obra_id)))
      }
    let payload: { itens: unknown[]; alocacoes: unknown[]; servicos: unknown[] }
    let previa: unknown
    const wb = await abrirPlanilha(a)
    if (wb) {
      const itens = await ler<{ codigo: string; tipo: string; descricao: string }>(
        'item_orcamentario',
        { colunas: 'codigo, tipo, descricao', filtros: [eq('obra_id', a.obra_id)] }
      )
      const p = parseOrcamento(wb, { itens: itens as never })
      previa = resumoParse(p)
      payload = orcamentoToPayload(validas(p))
    } else {
      payload = {
        itens: exigir(a.itens, 'itens (ou arquivo_base64/url)', a.acao),
        alocacoes: a.alocacoes ?? [],
        servicos: a.servicos ?? []
      }
      previa = {
        itens: payload.itens.length,
        alocacoes: payload.alocacoes.length,
        servicos: payload.servicos.length
      }
    }
    const pedido = pedirConfirmacao(a.confirmar, 'importar orçamento', {
      ...(previa as object),
      existentes: a.existentes ?? 'pular'
    })
    if (pedido) return pedido
    return fn('import-orcamento', {
      obra_id: a.obra_id,
      ...payload,
      opcoes: { existentes: a.existentes ?? 'pular', tudo_ou_nada: true }
    })
  }
})

const TIPO_ITEM = z.enum(['etapa', 'receita'])

export const orcamentoItens = ferramenta({
  nome: 'orcamento_itens',
  modulo: 'orcamento',
  titulo: 'Planilha de venda (itens do orçamento)',
  descricao:
    'Itens da planilha de venda: etapas (agrupam) e receitas (têm unidade, quantidade e preço de venda). ' +
    'acao: listar | criar | editar | excluir | mover. Os serviços (agrupadores de custo) ficam na ferramenta ' +
    'agrupadores. Totais e custos são recalculados no banco. Receita agrupada não pode ser excluída (remova a ' +
    'alocação antes). codigo é o número do item (01.02.03); codigo_referencia é o código do serviço na tabela do ' +
    'órgão (SICRO, SINAPI, tabela estadual) e pode ser editado mesmo com a planilha travada (não muda valor).',
  entrada: {
    acao: z.enum(['listar', 'criar', 'editar', 'excluir', 'mover']),
    obra_id: OBRA.optional(),
    id: z.string().uuid().optional(),
    tipo: TIPO_ITEM.optional(),
    codigo: z.string().optional().describe('ex.: 01.02.03 (vazio = gerado)'),
    codigo_referencia: z
      .string()
      .max(40)
      .nullable()
      .optional()
      .describe('código do órgão (SICRO, SINAPI…), até 40 caracteres; null apaga'),
    descricao: z.string().optional(),
    unidade: z.string().nullable().optional(),
    quantidade: z.number().nullable().optional(),
    venda_unitaria: z.number().nullable().optional(),
    parent_id: z.string().uuid().nullable().optional().describe('etapa pai (null = raiz)'),
    ordem: z.number().int().optional(),
    incluir_servicos: z.boolean().optional().describe('listar: incluir os agrupadores'),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: { tabelas: ['item_orcamentario'] },
  async executar(a) {
    switch (a.acao) {
      case 'listar': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        const itens = await ler<ItemLido>('item_orcamentario', {
          colunas: ITEM_COLS,
          filtros: [
            eq('obra_id', obra),
            ...(a.incluir_servicos
              ? []
              : [{ coluna: 'tipo', op: 'neq' as const, valor: 'servico_grupo' }])
          ],
          ordem: [{ coluna: 'codigo' }]
        })
        // a mesma ordem da planilha na tela: código em ordem natural (1.2 antes de 1.10); os serviços depois,
        // na ordem única dos serviços (EAP ou manual)
        itens.sort((x, y) => {
          const sx = x.tipo === 'servico_grupo'
          const sy = y.tipo === 'servico_grupo'
          if (sx !== sy) return sx ? 1 : -1
          return sx ? compararServicos(x, y) : compararCodigo(x.codigo, y.codigo)
        })
        return { n: itens.length, itens }
      }
      case 'criar': {
        const [r] = await gravar('item_orcamentario', 'insert', {
          obra_id: exigir(a.obra_id, 'obra_id', a.acao),
          tipo: exigir(a.tipo, 'tipo', a.acao),
          codigo: a.codigo ?? null,
          codigo_referencia: a.codigo_referencia?.trim() || null,
          descricao: exigir(a.descricao, 'descricao', a.acao),
          unidade: a.unidade ?? null,
          quantidade: a.quantidade ?? null,
          venda_unitaria: a.venda_unitaria ?? null,
          parent_id: a.parent_id ?? null,
          ordem: a.ordem ?? 0
        })
        return r
      }
      case 'editar': {
        const id = exigir(a.id, 'id', a.acao)
        const patch: Record<string, unknown> = {}
        for (const k of ['codigo', 'descricao', 'unidade', 'quantidade', 'venda_unitaria'] as const)
          if (a[k] !== undefined) patch[k] = a[k]
        if (a.codigo_referencia !== undefined)
          patch.codigo_referencia = a.codigo_referencia?.trim() || null
        if (Object.keys(patch).length === 0) throw new Error('Nada para editar.')
        return (await gravar('item_orcamentario', 'update', patch, [eq('id', id)]))[0]
      }
      case 'mover': {
        const id = exigir(a.id, 'id', a.acao)
        const patch: Record<string, unknown> = { parent_id: a.parent_id ?? null }
        if (a.ordem !== undefined) patch.ordem = a.ordem
        return (await gravar('item_orcamentario', 'update', patch, [eq('id', id)]))[0]
      }
      case 'excluir': {
        const id = exigir(a.id, 'id', a.acao)
        const [item] = await ler('item_orcamentario', {
          colunas: 'id, codigo, descricao, tipo',
          filtros: [eq('id', id)]
        })
        if (!item) throw new Error('Item não encontrado.')
        const filhos = await contar('item_orcamentario', [eq('parent_id', id)])
        const pedido = pedirConfirmacao(a.confirmar, 'excluir item', {
          item,
          filhos_que_saem_junto: filhos
        })
        if (pedido) return pedido
        await gravar('item_orcamentario', 'delete', null, [eq('id', id)])
        return { excluido: item }
      }
    }
  }
})

export const agrupadores = ferramenta({
  nome: 'agrupadores',
  modulo: 'orcamento',
  titulo: 'Serviços (agrupadores) e rateio das receitas',
  descricao:
    'Serviços (servico_grupo) agrupam receitas da planilha de venda e ligam o custo a uma composição. ' +
    'acao: listar | criar | editar (descrição, composição servico_id ou indireto_id, unidade e modo da ' +
    'quantidade de referência: soma_filhos|heranca|manual) | excluir | alocar (receitas 100% ou o saldo ao ' +
    'serviço; receita_ids e/ou etapa_ids, que levam todas as receitas dentro da etapa) | rateio (substitui o rateio de uma receita entre serviços: criterio percentual|peso|venda) | ' +
    'remover_alocacoes | compoe (a alocação compõe ou não a quantidade do serviço) | reordenar (ids na ordem ' +
    'desejada; os não informados vêm depois; liga a ordem manual da obra) | ordem_eap (volta a ordenar pela EAP). ' +
    'listar devolve os serviços na ordem única da obra (a mesma de todas as telas, do cronograma e do app de ' +
    'campo): por padrão a EAP da planilha de venda (posição da primeira receita alocada), ou a ordem manual. ' +
    'Reordenar não muda valor e vale com a planilha travada. Serviço sem composição ' +
    'não alimenta custo, planejamento nem produção.',
  entrada: {
    acao: z.enum([
      'listar',
      'criar',
      'editar',
      'excluir',
      'alocar',
      'rateio',
      'remover_alocacoes',
      'compoe',
      'reordenar',
      'ordem_eap'
    ]),
    obra_id: OBRA.optional(),
    id: z.string().uuid().optional().describe('serviço (agrupador)'),
    descricao: z.string().optional(),
    servico_id: z.string().uuid().nullable().optional().describe('composição (tabela servico)'),
    indireto_id: z.string().uuid().nullable().optional(),
    unidade_referencia: z.string().nullable().optional(),
    qtd_ref_modo: z.enum(['manual', 'heranca', 'soma_filhos']).optional(),
    quantidade_referencia: z.number().optional().describe('só no modo manual'),
    receita_ids: z.array(z.string().uuid()).optional(),
    etapa_ids: z
      .array(z.string().uuid())
      .optional()
      .describe(
        'alocar: etapas da planilha de venda; entram todas as receitas dentro delas, em qualquer nível'
      ),
    receita_id: z.string().uuid().optional(),
    criterio: z.enum(['percentual', 'peso', 'venda']).optional(),
    destinos: z
      .array(
        z.object({
          grupo_id: z.string().uuid(),
          valor: z.number().nullable(),
          compoe_qtd: z.boolean()
        })
      )
      .optional()
      .describe('rateio: percentual em %, peso em quantidade física, venda = null'),
    alocacao_ids: z.array(z.string().uuid()).optional(),
    ids: z
      .array(z.string().uuid())
      .optional()
      .describe('reordenar: serviços (agrupadores) na ordem desejada'),
    alocacao_id: z.string().uuid().optional(),
    compoe: z.boolean().optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['item_orcamentario', 'item_orc_alocacao', 'obras'],
    rpcs: [
      'alocar_receitas',
      'salvar_rateio_receita',
      'remover_alocacoes',
      'set_alocacao_compoe',
      'servicos_reordenar',
      'servicos_ordem_eap'
    ]
  },
  async executar(a) {
    switch (a.acao) {
      case 'listar': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        const [servicos, aloc, obras] = await Promise.all([
          ler<ItemLido>('item_orcamentario', {
            colunas: ITEM_COLS,
            filtros: [eq('obra_id', obra), eq('tipo', 'servico_grupo')],
            ordem: [{ coluna: 'codigo' }]
          }).then((l) => l.sort(compararServicos)),
          ler('item_orc_alocacao', {
            colunas: 'id, grupo_id, receita_id, criterio, valor, compoe_qtd, fracao',
            filtros: [eq('obra_id', obra)]
          }),
          ler<{ servicos_ordem_manual: boolean }>('obras', {
            colunas: 'servicos_ordem_manual',
            filtros: [eq('id', obra)]
          })
        ])
        return {
          ordem: obras[0]?.servicos_ordem_manual ? 'manual' : 'eap',
          servicos,
          alocacoes: aloc
        }
      }
      case 'criar': {
        const [r] = await gravar('item_orcamentario', 'insert', {
          obra_id: exigir(a.obra_id, 'obra_id', a.acao),
          tipo: 'servico_grupo',
          descricao: exigir(a.descricao, 'descricao', a.acao).trim(),
          qtd_ref_modo: a.qtd_ref_modo ?? 'soma_filhos',
          quantidade_referencia: a.quantidade_referencia ?? 0,
          unidade_referencia: a.unidade_referencia ?? null,
          servico_id: a.servico_id ?? null
        })
        return r
      }
      case 'editar': {
        const id = exigir(a.id, 'id', a.acao)
        const patch: Record<string, unknown> = {}
        for (const k of [
          'descricao',
          'servico_id',
          'indireto_id',
          'unidade_referencia',
          'qtd_ref_modo',
          'quantidade_referencia'
        ] as const)
          if (a[k] !== undefined) patch[k] = a[k]
        if (Object.keys(patch).length === 0) throw new Error('Nada para editar.')
        return (await gravar('item_orcamentario', 'update', patch, [eq('id', id)]))[0]
      }
      case 'excluir': {
        const id = exigir(a.id, 'id', a.acao)
        const n = await contar('item_orc_alocacao', [eq('grupo_id', id)])
        const pedido = pedirConfirmacao(a.confirmar, 'excluir serviço', {
          id,
          receitas_que_ficam_sem_agrupamento: n
        })
        if (pedido) return pedido
        await gravar('item_orcamentario', 'delete', null, [eq('id', id)])
        return { excluido: id }
      }
      case 'alocar': {
        const grupoId = exigir(a.id, 'id', a.acao)
        const ids = new Set(a.receita_ids ?? [])
        if (a.etapa_ids?.length) {
          // como marcar o grupo na tela: todas as receitas dentro das etapas, em qualquer nível
          const [grupo] = await ler<{ obra_id: string }>('item_orcamentario', {
            colunas: 'obra_id',
            filtros: [eq('id', grupoId)]
          })
          if (!grupo) throw new Error('Serviço não encontrado ou sem acesso.')
          const planilha = await ler<NoPlanilha>('item_orcamentario', {
            colunas: 'id, parent_id, tipo',
            filtros: [
              eq('obra_id', grupo.obra_id),
              { coluna: 'tipo', op: 'neq', valor: 'servico_grupo' }
            ]
          })
          const achadas = receitasDentro(planilha, a.etapa_ids)
          if (achadas.length === 0)
            throw new Error('As etapas informadas não têm receitas (ou não são desta obra).')
          for (const id of achadas) ids.add(id)
        }
        if (ids.size === 0) throw new Error('alocar: informe receita_ids ou etapa_ids.')
        return rpc('alocar_receitas', { _grupo_id: grupoId, _receita_ids: [...ids] })
      }
      case 'rateio':
        await rpc('salvar_rateio_receita', {
          _receita_id: exigir(a.receita_id, 'receita_id', a.acao),
          _criterio: exigir(a.criterio, 'criterio', a.acao),
          _destinos: exigir(a.destinos, 'destinos', a.acao)
        })
        return { ok: true }
      case 'remover_alocacoes':
        return {
          removidas: await rpc('remover_alocacoes', {
            _ids: exigir(a.alocacao_ids, 'alocacao_ids', a.acao)
          })
        }
      case 'compoe':
        await rpc('set_alocacao_compoe', {
          _id: exigir(a.alocacao_id, 'alocacao_id', a.acao),
          _compoe: exigir(a.compoe, 'compoe', a.acao)
        })
        return { ok: true }
      case 'reordenar':
        return {
          ordem: 'manual',
          reposicionados: await rpc('servicos_reordenar', {
            _obra: exigir(a.obra_id, 'obra_id', a.acao),
            _ids: exigir(a.ids, 'ids', a.acao)
          })
        }
      case 'ordem_eap':
        return {
          ordem: 'eap',
          reposicionados: await rpc('servicos_ordem_eap', {
            _obra: exigir(a.obra_id, 'obra_id', a.acao)
          })
        }
    }
  }
})

export const orcamentoResumo = ferramenta({
  nome: 'orcamento_resumo',
  modulo: 'orcamento',
  titulo: 'Resumo do orçamento (venda, custo e lucro)',
  descricao:
    'Resultado da obra, o mesmo da página Lucratividade e do rodapé da planilha orçamentária. Use esta ' +
    'ferramenta para lucro e margem, sem refazer a conta. acao: ler | recalcular (força o recálculo de custos do ' +
    'orçamento). ler devolve: venda; custo_da_planilha (custo dos serviços, já com o indireto ligado a um ' +
    'serviço), separado em custo_direto e indireto_ligado_a_planilha; impostos = as taxas da taxa vigente ' +
    '(venda × aliquota_impostos_perc + custo_da_planilha × aliquota_sobre_custo_perc); lucro = venda − ' +
    'custo_da_planilha − impostos; margem_perc; e indireto_sem_ligacao, o indireto lançado sem ligação com a ' +
    'planilha, que NÃO entra no custo nem no lucro (só aviso: não some nem subtraia). venda_pi = venda a ' +
    'preços iniciais (o preço de cada item antes do primeiro reajuste aplicado) e venda_pr = venda − venda_pi, ' +
    'a parcela que veio dos reajustes; por item, consulte vw_receita_preco_inicial.',
  entrada: { acao: z.enum(['ler', 'recalcular']).optional(), obra_id: OBRA },
  cobre: { tabelas: ['indireto_item', 'item_orcamentario'], rpcs: ['recalcular_orcamento'] },
  async executar(a) {
    if (a.acao === 'recalcular') return rpc('recalcular_orcamento', { _obra_id: a.obra_id })
    const [[c], itens, servicos] = await Promise.all([
      ler<Consolidado>('vw_orcamento_consolidado', { filtros: [eq('obra_id', a.obra_id)] }),
      ler<ItemIndiretoLido>('indireto_item', {
        colunas: 'id, codigo, descricao, valor_total, distribuicao_perc',
        filtros: [eq('obra_id', a.obra_id)]
      }),
      servicosComIndireto(a.obra_id)
    ])
    if (!c) throw new Error('Obra não encontrada ou sem acesso.')
    const vinculo = marcarVinculo(itens, servicos)
    return {
      regra: REGRA_LUCRO,
      venda: reais(c.venda_total),
      venda_pi: reais(c.venda_pi ?? c.venda_total),
      venda_pr: reais(c.venda_pr ?? 0),
      custo_da_planilha: reais(c.custo_direto_calc),
      custo_direto: reais(c.custo_direto_real),
      indireto_ligado_a_planilha: reais(c.custo_indireto_vinculado),
      aliquota_impostos_perc: Math.round(Number(c.aliquota_total_perc ?? 0) * 1e6) / 1e4,
      aliquota_sobre_custo_perc: Math.round(Number(c.aliquota_custo_perc ?? 0) * 1e6) / 1e4,
      impostos: reais(c.impostos),
      lucro: reais(c.lucro_liquido),
      margem_perc:
        c.lucratividade_perc == null ? null : Math.round(Number(c.lucratividade_perc) * 1e4) / 100,
      indireto_sem_ligacao: {
        valor: reais(c.custo_indireto_standalone),
        entra_no_lucro: false,
        itens: vinculo.itens
          .filter((i) => !i.ligado_a_planilha)
          .map((i) => ({
            codigo: i.codigo,
            descricao: i.descricao,
            valor_na_obra: i.valor_na_obra
          }))
      }
    }
  }
})
