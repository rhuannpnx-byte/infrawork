import { z } from 'zod'
import { fn, rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { eq, gravar, ler, type Filtro } from '../lib/banco'

const OBRA = z.string().uuid().describe('id da obra')
const DIA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use AAAA-MM-DD')
const CLIMA = z.enum(['bom', 'nublado', 'chuva', 'impraticavel']).nullable().optional()

const DIARIO = z
  .object({
    id: z
      .string()
      .uuid()
      .optional()
      .describe('o diário a alterar (sem id, usa o do dia ou cria em rascunho)'),
    data: z.string().optional().describe('o dia (AAAA-MM-DD ou DD/MM/AAAA); obrigatório sem id'),
    clima: z
      .object({ manha: CLIMA, tarde: CLIMA, noite: CLIMA })
      .nullable()
      .optional()
      .describe('bom | nublado | chuva | impraticavel por período (null = não informado)'),
    chuva_mm: z
      .number()
      .min(0)
      .max(1000)
      .nullable()
      .optional()
      .describe('índice do pluviômetro, em mm'),
    expediente_inicio: z.string().nullable().optional().describe('HH:MM'),
    expediente_fim: z.string().nullable().optional().describe('HH:MM'),
    efetivo: z
      .array(
        z.looseObject({
          funcao: z.string(),
          quantidade: z.number().int().min(0).nullable().optional()
        })
      )
      .nullable()
      .optional()
      .describe('pessoas por função: [{ funcao, quantidade }]'),
    equipamentos: z
      .array(
        z.looseObject({
          descricao: z.string().optional(),
          apelido: z.string().nullable().optional(),
          equipamento_id: z
            .string()
            .uuid()
            .nullable()
            .optional()
            .describe('equipamento da obra (vem de montar)'),
          quantidade: z.number().min(0).optional().describe('padrão 1'),
          horas: z.number().min(0).nullable().optional()
        })
      )
      .nullable()
      .optional(),
    atividades: z
      .array(z.record(z.string(), z.unknown()))
      .nullable()
      .optional()
      .describe(
        'as atividades do dia: em geral as de montar, revisadas ({ frente, servico, local, km_texto, lado_rotulo, ' +
          'quantidade, unidade, executor, obs }); cada uma com serviço, frente ou observação'
      ),
    ocorrencias: z.string().nullable().optional(),
    comentarios: z.string().nullable().optional(),
    fotos: z
      .array(
        z.object({
          foto_id: z.string().uuid().describe('id da foto (vem de montar.fotos)'),
          legenda: z.string().nullable().optional(),
          ordem: z.number().int().optional()
        })
      )
      .nullable()
      .optional()
      .describe('as fotos escolhidas, na ordem do relatório: troca a lista inteira (até 300)')
  })
  .describe('salvar')

const COLUNAS_LISTA =
  'id, data, dia_semana, situacao, clima, chuva_mm, expediente_inicio, expediente_fim, atividades_total, efetivo_total, equipamentos_total, fotos_total, aprovado_em, aprovado_por_nome, externo_id, externo_situacao, updated_at'

interface DiarioLinha {
  id: string
  data: string
  situacao: string
  fotos_total: number
  externo: { id?: string } | null
  [k: string]: unknown
}

export const diario = ferramenta({
  nome: 'diario',
  titulo: 'Diário de obra (relatório diário, RDO)',
  descricao:
    'Diário de obra: o relatório de cada dia (clima por período, expediente, efetivo, equipamentos, atividades por ' +
    'frente/serviço/local/lado com a faixa de km, demandas atendidas, ocorrências, comentários e as fotos com ' +
    'legenda). Um por obra e dia; rascunho → aprovado (travado até reabrir). Vale para qualquer obra. ' +
    'acao: montar (data: a proposta do dia a partir dos lançamentos, da chuva marcada neles, dos equipamentos e ' +
    'equipes, das demandas atendidas e das fotos do dia, com a legenda sugerida; NÃO grava — mostre ao usuário, ' +
    'ajuste com ele e passe em salvar) | listar (de, ate, situacao) | detalhe (diario_id ou data: o diário, com o ' +
    'retrato da última aprovação, e as fotos) | salvar (diario: { data ou id, clima, chuva_mm, ' +
    'expediente_inicio/fim, efetivo, equipamentos, atividades, ocorrencias, comentarios, fotos: [{ foto_id, ' +
    'legenda }] }; chave que não vem fica, nula limpa; fotos troca a lista) | aprovar (diario_id; o banco grava o ' +
    'retrato: obra, contratos, demandas atendidas e quem aprovou) | reabrir (diario_id; o retrato fica até a ' +
    'próxima aprovação) | excluir (diario_id; só rascunho). ' +
    'Sistema externo de diário de obra (diariodeobra.app; capacidade diario_obra da empresa; o token é posto só ' +
    'na tela Gerencial › Integrações): status (conexão, vínculo da obra, últimas execuções) | obras (as obras de ' +
    'lá) | vincular (externo_obra_id) | desvincular | relatorios (limite, ordem asc/desc, relatorio_id: os ' +
    'relatórios de lá, para conferir) | enviar (diario_id aprovado; enquanto a gravação lá não for confirmada, ' +
    'responde enviado=false com o motivo e o relatório que iria, e a tentativa fica registrada).',
  entrada: {
    acao: z.enum([
      'montar',
      'listar',
      'detalhe',
      'salvar',
      'aprovar',
      'reabrir',
      'excluir',
      'status',
      'obras',
      'vincular',
      'desvincular',
      'relatorios',
      'enviar'
    ]),
    obra_id: OBRA,
    data: DIA.optional().describe('montar e detalhe: o dia (AAAA-MM-DD)'),
    diario_id: z.string().uuid().optional().describe('detalhe, aprovar, reabrir, excluir e enviar'),
    de: DIA.optional().describe('listar: a partir do dia'),
    ate: DIA.optional().describe('listar: até o dia'),
    situacao: z.enum(['rascunho', 'aprovado']).optional().describe('listar'),
    diario: DIARIO.optional(),
    externo_obra_id: z
      .string()
      .optional()
      .describe('vincular: o id da obra no sistema de diário (vem de obras)'),
    limite: z.number().int().min(1).max(100).optional().describe('relatorios (padrão 10)'),
    ordem: z
      .enum(['asc', 'desc'])
      .optional()
      .describe('relatorios (padrão desc: os mais novos primeiro)'),
    relatorio_id: z.string().optional().describe('relatorios: um relatório de lá, com o conteúdo'),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['obra_diario', 'obra_diario_foto', 'diario_obra_vinculo'],
    rpcs: ['diario_montar', 'diario_salvar', 'diario_aprovar', 'diario_reabrir'],
    funcoes: ['diario-obra']
  },
  async executar(a) {
    const daObra: Filtro[] = [eq('obra_id', a.obra_id)]
    /** O diário pelo id ou pelo dia. */
    const doDia = async (): Promise<DiarioLinha> => {
      if (!a.diario_id && !a.data)
        throw new Error(`A ação "${a.acao}" precisa do campo "diario_id" ou "data".`)
      const [d] = await ler<DiarioLinha>('vw_obra_diario', {
        filtros: [...daObra, a.diario_id ? eq('id', a.diario_id) : eq('data', a.data)]
      })
      if (!d) throw new Error('Diário não encontrado nesta obra.')
      return d
    }
    const fotosDo = (id: string) =>
      ler('vw_obra_diario_foto', {
        colunas:
          'foto_id, legenda, ordem, papel, storage_bucket, storage_key, captured_at, servico_nome, producao_id, demanda_item_id, excluida',
        filtros: [eq('diario_id', id)],
        ordem: [{ coluna: 'ordem' }]
      })
    switch (a.acao) {
      case 'montar':
        return rpc('diario_montar', { _obra_id: a.obra_id, _data: exigir(a.data, 'data', a.acao) })
      case 'listar':
        return ler('vw_obra_diario', {
          colunas: COLUNAS_LISTA,
          filtros: [
            ...daObra,
            ...(a.de ? [{ coluna: 'data', op: 'gte' as const, valor: a.de }] : []),
            ...(a.ate ? [{ coluna: 'data', op: 'lte' as const, valor: a.ate }] : []),
            ...(a.situacao ? [eq('situacao', a.situacao)] : [])
          ],
          ordem: [{ coluna: 'data', asc: false }],
          limite: 400
        })
      case 'detalhe': {
        const d = await doDia()
        return { diario: d, fotos: await fotosDo(d.id) }
      }
      case 'salvar': {
        const id = await rpc<string>('diario_salvar', {
          _obra_id: a.obra_id,
          _dados: exigir(a.diario, 'diario', a.acao)
        })
        const [d] = await ler('vw_obra_diario', { filtros: [eq('id', id)] })
        return { id, diario: d, fotos: await fotosDo(id) }
      }
      case 'aprovar':
        return rpc('diario_aprovar', { _diario_id: exigir(a.diario_id, 'diario_id', a.acao) })
      case 'reabrir':
        return rpc('diario_reabrir', { _diario_id: exigir(a.diario_id, 'diario_id', a.acao) })
      case 'excluir': {
        const d = await doDia()
        const pedido = pedirConfirmacao(a.confirmar, 'excluir o diário de obra', {
          dia: d.data,
          situacao: d.situacao,
          fotos_escolhidas: d.fotos_total,
          aviso:
            d.situacao === 'aprovado'
              ? 'O diário está aprovado: reabra-o antes de excluir (o banco recusa).'
              : 'As fotos continuam na galeria; só a escolha delas para o diário sai.'
        })
        if (pedido) return pedido
        await gravar('obra_diario', 'delete', null, [eq('id', d.id), ...daObra])
        return { excluido: d.id, dia: d.data }
      }
      case 'status':
        return fn('diario-obra', { acao: 'status', obra_id: a.obra_id })
      case 'obras':
        return fn('diario-obra', { acao: 'obras', obra_id: a.obra_id })
      case 'vincular': {
        const ext = exigir(a.externo_obra_id, 'externo_obra_id', a.acao)
        const [atual] = await ler<{ externo_obra_id: string; ativo: boolean }>(
          'diario_obra_vinculo',
          {
            colunas: 'externo_obra_id, ativo',
            filtros: daObra
          }
        )
        if (atual?.ativo && atual.externo_obra_id !== ext) {
          const pedido = pedirConfirmacao(
            a.confirmar,
            'trocar a obra do sistema de diário ligada a esta obra',
            {
              atual: atual.externo_obra_id,
              nova: ext,
              efeito:
                'os próximos envios vão para a obra nova; o que já foi enviado continua na anterior'
            }
          )
          if (pedido) return pedido
        }
        return fn('diario-obra', { acao: 'vincular', obra_id: a.obra_id, externo_obra_id: ext })
      }
      case 'desvincular':
        return fn('diario-obra', { acao: 'desvincular', obra_id: a.obra_id })
      case 'relatorios':
        return fn('diario-obra', {
          acao: 'relatorios',
          obra_id: a.obra_id,
          limite: a.limite,
          ordem: a.ordem,
          relatorio_id: a.relatorio_id
        })
      case 'enviar': {
        const id = exigir(a.diario_id, 'diario_id', a.acao)
        try {
          return await fn('diario-obra', { acao: 'enviar', obra_id: a.obra_id, diario_id: id })
        } catch (e) {
          // a recusa esperada enquanto a gravação lá não for confirmada vira resposta, não erro
          const msg = e instanceof Error ? e.message : String(e)
          if (/não foi confirmada/.test(msg))
            return {
              enviado: false,
              codigo: 'GRAVACAO_NAO_CONFIRMADA',
              motivo: msg.replace(/^diario-obra: /, ''),
              orientacao:
                'O diário continua aprovado no InfraWork (o PDF sai daqui). A tentativa ficou registrada no histórico da integração.'
            }
          throw e
        }
      }
    }
  }
})
