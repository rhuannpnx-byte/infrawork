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
  modulo: 'acompanhamento',
  titulo: 'Diário de obra (relatório diário, RDO)',
  descricao:
    'Diário de obra: o relatório de cada dia (clima por período, expediente, efetivo, equipamentos, atividades por ' +
    'frente/serviço/local/lado com a faixa de km, demandas atendidas, ocorrências, comentários e as fotos com ' +
    'legenda). Um por obra e dia; rascunho → aprovado (travado até reabrir). Vale para qualquer obra. ' +
    'acao: montar (data: a proposta do dia a partir dos lançamentos, da chuva marcada neles, dos equipamentos e ' +
    'equipes, das demandas atendidas e das fotos do dia, com a legenda sugerida; NÃO grava — mostre ao usuário, ' +
    'ajuste com ele e passe em salvar, com TODAS as fotos do dia em fotos, salvo as que o usuário tirar) | listar (de, ate, situacao) | detalhe (diario_id ou data: o diário, com o ' +
    'retrato da última aprovação, e as fotos) | salvar (diario: { data ou id, clima, chuva_mm, ' +
    'expediente_inicio/fim, efetivo, equipamentos, atividades, ocorrencias, comentarios, fotos: [{ foto_id, ' +
    'legenda }] }; chave que não vem fica, nula limpa; fotos troca a lista) | aprovar (diario_id; o banco grava o ' +
    'retrato: obra, contratos, demandas atendidas e quem aprovou) | reabrir (diario_id; o retrato fica até a ' +
    'próxima aprovação) | excluir (diario_id; só rascunho). ' +
    'Sistema externo de diário de obra (diariodeobra.app; capacidade diario_obra da empresa; a conta de lá — ' +
    'e-mail e senha — é conectada só na tela Gerencial › Integrações): status (conexão, vínculo da obra, últimas ' +
    'execuções) | empresas (as empresas que a conta acessa lá) | obras (externo_empresa_id opcional: as obras em ' +
    'andamento de lá) | vincular (externo_empresa_id + externo_obra_id) | desvincular | relatorios (limite, ordem ' +
    'asc/desc, relatorio_id: os relatórios de lá, para conferir) | previa (data ou diario_id: o relatório do dia ' +
    'como vai lá — horário, clima, mão de obra, equipamentos, atividades, ocorrências, comentários e fotos —, o ' +
    'que falta no cadastro de lá, o relatório que já existe lá no dia, os avisos e fotos_fora: as fotos do dia ' +
    'que não estão no diário salvo e NÃO vão — mostre ao usuário e, se ele quiser, inclua com salvar (fotos = as ' +
    'do diário + estas; o aprovado precisa de reabrir antes e aprovar depois); NÃO grava) | enviar (diario_id ' +
    'ou data; grava o relatório na obra ligada lá; sem confirmar devolve a prévia e não grava; aprovar: true ' +
    'salva a proposta do dia (com todas as fotos do dia), se ainda não há diário, e aprova antes de enviar; ' +
    'reenviar atualiza o mesmo relatório; muitas fotos sobem em rodadas e a ferramenta continua sozinha até ' +
    'subir todas (fotos_enviadas, fotos_pendentes, fotos_sem_arquivo na resposta); se o dia já tem relatório lá ' +
    'feito por outro caminho, responde enviado=false com codigo RELATORIO_EXISTENTE: pergunte ao usuário e repita ' +
    'com existente "usar" (completa esse) ou "novo" (cria outro no dia)).',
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
      'empresas',
      'obras',
      'vincular',
      'desvincular',
      'relatorios',
      'previa',
      'enviar'
    ]),
    obra_id: OBRA,
    data: DIA.optional().describe('montar, detalhe, previa e enviar: o dia (AAAA-MM-DD)'),
    diario_id: z
      .string()
      .uuid()
      .optional()
      .describe('detalhe, aprovar, reabrir, excluir, previa e enviar'),
    de: DIA.optional().describe('listar: a partir do dia'),
    ate: DIA.optional().describe('listar: até o dia'),
    situacao: z.enum(['rascunho', 'aprovado']).optional().describe('listar'),
    diario: DIARIO.optional(),
    externo_empresa_id: z
      .string()
      .optional()
      .describe('obras e vincular: o id da empresa no sistema de diário (vem de empresas)'),
    externo_obra_id: z
      .string()
      .optional()
      .describe('vincular: o id da obra no sistema de diário (vem de obras)'),
    aprovar: z
      .boolean()
      .optional()
      .describe(
        'enviar: salva a proposta (se o dia não tem diário) e aprova o diário antes de enviar'
      ),
    existente: z
      .enum(['usar', 'novo'])
      .optional()
      .describe(
        'enviar, quando o dia já tem relatório lá feito por outro caminho: usar = completa esse; novo = cria outro'
      ),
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
      case 'empresas':
        return fn('diario-obra', { acao: 'empresas', obra_id: a.obra_id })
      case 'obras':
        return fn('diario-obra', {
          acao: 'obras',
          obra_id: a.obra_id,
          ...(a.externo_empresa_id ? { externo_empresa_id: a.externo_empresa_id } : {})
        })
      case 'vincular': {
        const emp = exigir(a.externo_empresa_id, 'externo_empresa_id', a.acao)
        const ext = exigir(a.externo_obra_id, 'externo_obra_id', a.acao)
        const [atual] = await ler<{
          externo_obra_id: string
          externo_empresa_id: string | null
          ativo: boolean
        }>('diario_obra_vinculo', {
          colunas: 'externo_obra_id, externo_empresa_id, ativo',
          filtros: daObra
        })
        if (
          atual?.ativo &&
          (atual.externo_obra_id !== ext || (atual.externo_empresa_id ?? emp) !== emp)
        ) {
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
        return fn('diario-obra', {
          acao: 'vincular',
          obra_id: a.obra_id,
          externo_empresa_id: emp,
          externo_obra_id: ext
        })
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
      case 'previa':
      case 'enviar': {
        if (!a.diario_id && !a.data)
          throw new Error(`A ação "${a.acao}" precisa do campo "diario_id" ou "data".`)
        const dia = a.diario_id ? { diario_id: a.diario_id } : { data: a.data }
        if (a.acao === 'previa')
          return fn('diario-obra', { acao: 'previa', obra_id: a.obra_id, ...dia })
        // gravar lá é para fora do InfraWork: sem confirmar, devolve a prévia (o que vai) e não grava nada
        if (a.confirmar !== true) {
          const p = await fn<Record<string, unknown>>('diario-obra', {
            acao: 'previa',
            obra_id: a.obra_id,
            ...dia
          })
          return pedirConfirmacao(
            a.confirmar,
            'gravar o relatório do dia no sistema de diário de obra',
            {
              dia: p.data,
              destino: p.externo,
              diario: p.diario,
              aprova_antes: !!a.aprovar,
              existente: a.existente ?? null,
              relatorio: p.relatorio,
              fotos_fora_do_diario: p.fotos_fora,
              fora_do_modelo: p.fora_do_modelo,
              avisos: p.avisos
            }
          )
        }
        try {
          let r = await fn<Record<string, unknown>>('diario-obra', {
            acao: 'enviar',
            obra_id: a.obra_id,
            ...dia,
            ...(a.aprovar ? { aprovar: true } : {}),
            ...(a.existente ? { existente: a.existente } : {})
          })
          // muitas fotos sobem em rodadas (a função tem tempo limitado): continua enquanto a rodada avança
          const pendentes = (x: Record<string, unknown>): number => Number(x.fotos_pendentes ?? 0)
          for (let rodada = 0; pendentes(r) > 0 && rodada < 50; rodada++) {
            const antes = pendentes(r)
            // o diário já existe e está aprovado: o mesmo dia (diario_id ou data) acha o envio em andamento
            r = await fn<Record<string, unknown>>('diario-obra', {
              acao: 'enviar',
              obra_id: a.obra_id,
              ...dia,
              continuar: true
            })
            if (pendentes(r) >= antes) break
          }
          return r
        } catch (e) {
          // o dia já tem relatório lá feito por outro caminho: é uma escolha do usuário, não um erro
          const msg = e instanceof Error ? e.message : String(e)
          if (/já tem relatório no sistema de diário/.test(msg))
            return {
              enviado: false,
              codigo: 'RELATORIO_EXISTENTE',
              motivo: msg.replace(/^diario-obra: /, ''),
              orientacao:
                'Pergunte ao usuário: existente "usar" completa o relatório de lá (atividades, ocorrências, comentários ' +
                'e fotos entram nele; horário, clima, mão de obra e equipamentos são trocados pelos daqui) e ' +
                'existente "novo" cria outro relatório no mesmo dia.'
            }
          throw e
        }
      }
    }
  }
})
