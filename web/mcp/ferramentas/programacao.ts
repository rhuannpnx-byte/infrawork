import { z } from 'zod'
import { rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { eq, gravar, ler, type Filtro } from '../lib/banco'
import { itensParaPlanilha, type ItemDaView } from '@/features/conserva/programacao/exportar'
import { gerarPlanilhaProgramacao, nomeDaProgramacao } from '@/lib/xlsx/programacao/planilha'
import type { LadoRotulos } from '@/types/conserva'

const OBRA = z.string().uuid().describe('id da obra')
const SEGUNDA = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'use AAAA-MM-DD')
  .describe('a segunda-feira da semana (AAAA-MM-DD)')

const ITEM = z.object({
  id: z.string().uuid().optional().describe('item a alterar (sem id, cria)'),
  remover: z.boolean().optional().describe('exclui o item'),
  frente_id: z
    .string()
    .uuid()
    .optional()
    .describe('a frente de serviço (obrigatória no item novo)'),
  equipamento_id: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe('executor na frente por equipamento (a equipe vem dele)'),
  equipe_id: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe('executor na frente por equipe; sem executor = a frente toda'),
  trecho_id: z.string().uuid().optional().describe('o local (rodovia) da obra'),
  lados: z
    .union([z.array(z.string()), z.string()])
    .optional()
    .describe(
      'LD, CC, LE ou o nome do lado no local ("Sul", "Norte"); ao menos um quando o local tem lados'
    ),
  posicao_inicio_m: z
    .number()
    .nullable()
    .optional()
    .describe('metros internos do local, na ordem do trabalho (início → fim)'),
  posicao_fim_m: z.number().nullable().optional().describe('sem a final = um ponto'),
  km_inicial: z
    .number()
    .nullable()
    .optional()
    .describe('km na unidade do local, no lugar da posição: o banco converte pela numeração'),
  km_final: z.number().nullable().optional(),
  dias: z
    .array(z.number().int().min(1).max(7))
    .optional()
    .describe('1 = segunda … 7 = domingo; vazio = a semana toda'),
  area: z.string().nullable().optional().describe('padrão "Conservação"'),
  interdicao: z
    .string()
    .nullable()
    .optional()
    .describe('"Sem interdição", "Acostamento", "Faixa"… (texto livre)'),
  obs: z.string().nullable().optional(),
  ordem: z.number().int().optional(),
  demanda_item_id: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe(
      'item de demanda que este item atende (sem local, o banco copia dele local, km e lado)'
    )
})

interface SemanaResumo {
  id: string
  inicio: string
  situacao: string
  itens: number
  [k: string]: unknown
}

const COLUNAS_EXECUCAO =
  'id, ordem, frente_id, frente_nome, executor_nome, trecho_nome, lados, lados_texto, km_inicial, km_final, medida, extensao_programada_m, extensao_executada_m, percentual_executado, lancamentos, ultimo_lancamento'

export const programacao = ferramenta({
  nome: 'programacao',
  modulo: 'acompanhamento',
  titulo: 'Programação semanal das frentes de serviço',
  descricao:
    'Programação da semana (o cronograma que vai ao centro de operação do cliente), por frente, executor, local, ' +
    'lados e km, e o programado × executado pelos lançamentos. A semana começa na segunda-feira; rascunho ou ' +
    'enviada (travada até reabrir). acao: semanas (as semanas da obra com os totais; de/ate filtram o início) | ' +
    'detalhe (semana_id ou inicio: a semana e os itens com nomes, km do local e o executado) | salvar (programacao: ' +
    '{ inicio ou id, obs, itens }; item com id altera só o que vem, sem id cria, remover=true exclui; sem id a ' +
    'semana com o mesmo início é usada) | enviar (semana_id) | reabrir (semana_id) | copiar (de, para; substituir ' +
    'para trocar os itens do destino) | sugerir (inicio: por executor, onde parou, o sentido, a média diária das 2 ' +
    'semanas antes e a proposta do próximo trecho; não grava — passe as propostas que o usuário aceitar em ' +
    'salvar.itens) | execucao (semana_id ou inicio: só o executado por item e por frente) | excluir (semana_id; ' +
    'rascunho) | planilha_xlsx (semana_id ou inicio: a planilha no formato do centro de operação, em base64: ' +
    'título com a semana, uma seção por frente com RODOVIA, KM INICIAL, KM FINAL, SENTIDO, ÁREA, INTERDIÇÃO e OBS. ' +
    '(a observação leva a demanda e os dias quando não é a semana toda) e o executor na coluna da esquerda). Item: frente_id, equipamento_id (frente por equipamento) ou equipe_id (frente por equipe), ' +
    'trecho_id, lados, km_inicial/km_final na unidade do local (ou posicao_*_m), dias, area, interdicao, obs.',
  entrada: {
    acao: z.enum([
      'semanas',
      'detalhe',
      'salvar',
      'enviar',
      'reabrir',
      'copiar',
      'sugerir',
      'execucao',
      'excluir',
      'planilha_xlsx'
    ]),
    obra_id: OBRA,
    semana_id: z
      .string()
      .uuid()
      .optional()
      .describe('detalhe, execucao, enviar, reabrir, excluir e planilha_xlsx'),
    inicio: SEGUNDA.optional().describe(
      'detalhe, execucao, sugerir e planilha_xlsx: a segunda-feira da semana'
    ),
    de: SEGUNDA.optional().describe('semanas: início a partir de; copiar: a semana de origem'),
    ate: SEGUNDA.optional().describe('semanas: início até'),
    para: SEGUNDA.optional().describe('copiar: a semana de destino'),
    substituir: z
      .boolean()
      .optional()
      .describe('copiar: troca os itens do destino (sem ele, destino com itens é recusado)'),
    programacao: z
      .object({
        id: z.string().uuid().optional(),
        inicio: z.string().optional().describe('a segunda-feira (AAAA-MM-DD ou DD/MM/AAAA)'),
        obs: z.string().nullable().optional(),
        itens: z.array(ITEM).optional()
      })
      .optional()
      .describe('salvar'),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['programacao_semana', 'programacao_item'],
    rpcs: [
      'programacao_salvar',
      'programacao_enviar',
      'programacao_reabrir',
      'programacao_copiar',
      'programacao_sugerir'
    ]
  },
  async executar(a) {
    const daObra: Filtro[] = [eq('obra_id', a.obra_id)]
    /** A semana pelo id ou pelo início. */
    const semana = async (): Promise<SemanaResumo> => {
      if (!a.semana_id && !a.inicio)
        throw new Error(`A ação "${a.acao}" precisa do campo "semana_id" ou "inicio".`)
      const [s] = await ler<SemanaResumo>('vw_programacao_semana_resumo', {
        filtros: [...daObra, a.semana_id ? eq('id', a.semana_id) : eq('inicio', a.inicio)]
      })
      if (!s) throw new Error('Programação da semana não encontrada nesta obra.')
      return s
    }
    const itensDa = (semanaId: string, colunas?: string) =>
      ler('vw_programacao_item_execucao', {
        ...(colunas ? { colunas } : {}),
        filtros: [eq('semana_id', semanaId)],
        ordem: [{ coluna: 'frente_ordem' }, { coluna: 'ordem' }]
      })
    switch (a.acao) {
      case 'semanas':
        return ler('vw_programacao_semana_resumo', {
          filtros: [
            ...daObra,
            ...(a.de ? [{ coluna: 'inicio', op: 'gte' as const, valor: a.de }] : []),
            ...(a.ate ? [{ coluna: 'inicio', op: 'lte' as const, valor: a.ate }] : [])
          ],
          ordem: [{ coluna: 'inicio', asc: false }],
          limite: 500
        })
      case 'detalhe': {
        const s = await semana()
        return { semana: s, itens: await itensDa(s.id) }
      }
      case 'execucao': {
        const s = await semana()
        return {
          semana: {
            id: s.id,
            inicio: s.inicio,
            situacao: s.situacao,
            itens: s.itens,
            itens_com_execucao: s.itens_com_execucao,
            itens_concluidos: s.itens_concluidos,
            extensao_programada_m: s.extensao_programada_m,
            extensao_executada_m: s.extensao_executada_m,
            percentual_executado: s.percentual_executado
          },
          frentes: s.frentes,
          itens: await itensDa(s.id, COLUNAS_EXECUCAO)
        }
      }
      case 'salvar': {
        const p = exigir(a.programacao, 'programacao', a.acao)
        const id = await rpc<string>('programacao_salvar', { _obra_id: a.obra_id, _dados: p })
        const [s] = await ler('vw_programacao_semana_resumo', { filtros: [eq('id', id)] })
        return { id, semana: s, itens: await itensDa(id) }
      }
      case 'enviar':
        return rpc('programacao_enviar', {
          _semana_id: exigir(a.semana_id, 'semana_id', a.acao)
        })
      case 'reabrir':
        return rpc('programacao_reabrir', {
          _semana_id: exigir(a.semana_id, 'semana_id', a.acao)
        })
      case 'copiar': {
        const de = exigir(a.de, 'de', a.acao)
        const para = exigir(a.para, 'para', a.acao)
        const id = await rpc<string>('programacao_copiar', {
          _obra_id: a.obra_id,
          _de: de,
          _para: para,
          _substituir: a.substituir ?? false
        })
        const [origem] = await ler<SemanaResumo>('vw_programacao_semana_resumo', {
          colunas: 'id, itens',
          filtros: [...daObra, eq('inicio', de)]
        })
        const [s] = await ler<SemanaResumo>('vw_programacao_semana_resumo', {
          filtros: [eq('id', id)]
        })
        return {
          id,
          semana: s,
          copiados: s?.itens ?? 0,
          fora_da_copia: Number(origem?.itens ?? 0) - Number(s?.itens ?? 0),
          aviso:
            'Itens de frente, equipamento ou equipe inativos ficam fora da cópia; o item de demanda só segue se ainda estiver pendente.'
        }
      }
      case 'sugerir':
        return rpc('programacao_sugerir', {
          _obra_id: a.obra_id,
          _inicio: exigir(a.inicio, 'inicio', a.acao)
        })
      case 'excluir': {
        const s = await semana()
        const pedido = pedirConfirmacao(a.confirmar, 'excluir a programação da semana', {
          semana: s.inicio,
          situacao: s.situacao,
          itens: s.itens,
          aviso:
            s.situacao === 'enviada'
              ? 'A semana foi enviada: reabra-a antes de excluir (o banco recusa).'
              : undefined
        })
        if (pedido) return pedido
        await gravar('programacao_semana', 'delete', null, [eq('id', s.id), ...daObra])
        return { excluida: s.id, inicio: s.inicio, itens: s.itens }
      }
      case 'planilha_xlsx': {
        const s = await semana()
        const itens = (await itensDa(s.id)) as ItemDaView[]
        const locais = await ler<{ id: string; lado_rotulos: LadoRotulos | null }>('obra_trecho', {
          colunas: 'id, lado_rotulos',
          filtros: daObra
        })
        const [obra] = await ler<{ codigo: string; nome: string | null }>('obras', {
          colunas: 'id, codigo, nome',
          filtros: [eq('id', a.obra_id)]
        })
        const codigo = obra?.codigo ?? 'obra'
        const agora = new Date(Date.now() - 3 * 3600 * 1000).toISOString()
        const bytes = await gerarPlanilhaProgramacao({
          obra: { codigo, nome: obra?.nome ?? null },
          inicio: s.inicio,
          itens: itensParaPlanilha(itens, locais),
          situacao: s.situacao === 'enviada' ? 'Enviada' : 'Rascunho',
          geradaEm: `${agora.slice(8, 10)}/${agora.slice(5, 7)}/${agora.slice(0, 4)} ${agora.slice(11, 16)}`
        })
        return {
          arquivo: nomeDaProgramacao(codigo, s.inicio),
          semana: s.inicio,
          situacao: s.situacao,
          itens: itens.length,
          frentes: new Set(itens.map((i) => i.frente_id)).size,
          base64: Buffer.from(bytes).toString('base64')
        }
      }
    }
  }
})
