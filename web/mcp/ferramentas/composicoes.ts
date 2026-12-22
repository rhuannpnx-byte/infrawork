import { z } from 'zod'
import { ctxAtual, rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { contar, eq, gravar, ler } from '../lib/banco'
import {
  precoPeloSalario,
  unidadeDoSalario,
  type MemoriaSalario
} from '@/features/orcamento/lib/salario'
import { ARQUIVO, abrirPlanilha, blobBase64, resumoParse, validas } from '../lib/planilha'
import { ordemDosServicos } from '../lib/ordem-servicos'
import { ordenarComposicoes } from '@/features/orcamento/lib/ordem-composicoes'
import { pedeSugestao, sugerirClasse } from '@/features/orcamento/lib/classe-gerencial'
import type { Recurso, RecursoClasse } from '@/types/orcamento'
import {
  gerarModeloRecursos,
  linhaRecursoComSalario,
  parseRecursos,
  recursosToPayload
} from '@/lib/xlsx/templates/recursos'
import {
  composicoesToPayload,
  gerarModeloComposicoes,
  parseComposicoes
} from '@/lib/xlsx/templates/composicoes'

const OBRA = z.string().uuid().describe('id da obra')
const GRUPO_RECURSO = z.enum(['MO', 'MVE', 'COMBUSTIVEL', 'MATERIAL', 'ADM'])
const GRUPO_ITEM = z.enum(['EQUIPAMENTO', 'COMBUSTIVEL', 'MO', 'MATERIAL'])

async function ctxTemplate(obraId: string) {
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

async function empresaDaObra(obraId: string): Promise<string> {
  const [o] = await ler<{ empresa_id: string }>('obras', {
    colunas: 'empresa_id',
    filtros: [eq('id', obraId)]
  })
  if (!o) throw new Error('Obra não encontrada ou sem acesso.')
  return o.empresa_id
}

function classesDaEmpresa(empresaId: string): Promise<RecursoClasse[]> {
  return ler<RecursoClasse>('recurso_classe', {
    colunas: 'id, empresa_id, nome, ordem, ativo, grupo_padrao',
    filtros: [eq('empresa_id', empresaId)],
    ordem: [{ coluna: 'ordem' }]
  })
}

export const recursos = ferramenta({
  nome: 'recursos',
  modulo: 'orcamento',
  titulo: 'Recursos (insumos) e preços',
  descricao:
    'Insumos da obra: mão de obra (MO), máquinas e veículos (MVE), combustível, material e administração (ADM), ' +
    'com histórico de preços. acao: listar | criar | editar | excluir | preco (novo preço; vigente por padrão) | ' +
    'vigente (marca um preço existente como vigente) | modelo (xlsx do modelo) | importar (xlsx ou JSON; sem ' +
    'confirmar=true devolve a prévia). Mudar preço recalcula composições e orçamento no banco. Equipamento (MVE) ' +
    'pode ter operador_recurso_id (uma MO da mesma obra) e operador_quantidade (padrão 1): ao incluir o ' +
    'equipamento numa composição pela tela, o operador entra junto. Mão de obra por hora ou por mês: em preco, ' +
    'mande salario {salario, horas_normais, he50, he100, encargos_perc} em vez de custo_unitario e o preço sai ' +
    'da conta (hora normal = salário ÷ horas; custo mensal = (salário + HE50×hora×1,5 + HE100×hora×2) × ' +
    '(1 + encargos); valor/hora = custo mensal ÷ horas pagas), guardada no preço (memoria). Na importação, as ' +
    'colunas Salário, Horas normais, Horas extras a 50% e a 100% e Encargos da planilha (ou salario na linha em ' +
    'JSON) fazem a mesma conta e guardam a memória. Classe gerencial (classe_id): a linha do custo direto no mês ' +
    'a mês da Lucratividade (Agregados, Betuminoso…); a lista é da empresa. Recurso sem classe: MO, MVE e ' +
    'combustível vão pela classe padrão do grupo (grupo_padrao); material e ADM ficam "sem classe". classes: ' +
    'lista a da empresa da obra; com classes=[{id?, nome, ativo?}] salva a lista inteira na ordem dada (a que ' +
    'sai e tem recurso fica desativada; a padrão do grupo não sai nem desativa; sem confirmar=true devolve a ' +
    'prévia). definir_classe: ids + classe_id (null tira) em lote; vale com o orçamento travado, porque não ' +
    'muda valor. sugerir_classes: sugestão pela descrição para material e ADM sem classe (só leitura; grave ' +
    'com definir_classe).',
  entrada: {
    acao: z.enum([
      'listar',
      'criar',
      'editar',
      'excluir',
      'preco',
      'vigente',
      'modelo',
      'importar',
      'classes',
      'definir_classe',
      'sugerir_classes'
    ]),
    obra_id: OBRA.optional(),
    id: z.string().uuid().optional().describe('recurso'),
    grupo: GRUPO_RECURSO.optional(),
    codigo: z.string().nullable().optional(),
    nome: z.string().optional(),
    unidade: z.string().optional(),
    ativo: z.boolean().optional(),
    fonte: z.string().nullable().optional(),
    observacao: z.string().nullable().optional(),
    custo_unitario: z.number().optional().describe('preço / preço inicial'),
    vigencia_inicio: z.string().optional().describe('AAAA-MM-DD (padrão hoje)'),
    marcar_vigente: z.boolean().optional(),
    preco_id: z.string().uuid().optional(),
    operador_recurso_id: z
      .string()
      .uuid()
      .nullable()
      .optional()
      .describe('equipamento (MVE): a mão de obra que vai junto (null tira)'),
    operador_quantidade: z
      .number()
      .positive()
      .max(99)
      .optional()
      .describe('operadores por equipamento'),
    salario: z
      .object({
        salario: z.number().positive(),
        horas_normais: z.number().positive().max(744),
        he50: z.number().min(0).optional(),
        he100: z.number().min(0).optional(),
        encargos_perc: z.number().min(0).max(500)
      })
      .optional()
      .describe(
        'preco de mão de obra por hora ou mês: calcula o preço pelo salário e horas extras'
      ),
    classe_id: z
      .string()
      .uuid()
      .nullable()
      .optional()
      .describe('classe gerencial (criar, editar, definir_classe; null tira)'),
    ids: z.array(z.string().uuid()).optional().describe('definir_classe: recursos da obra'),
    classes: z
      .array(
        z.object({
          id: z.string().uuid().optional().describe('classe existente (sem id cria)'),
          nome: z.string().min(1).max(80),
          ativo: z.boolean().optional()
        })
      )
      .optional()
      .describe('classes: a lista inteira, na ordem do mês a mês'),
    busca: z.string().optional().describe('listar: filtra por nome (ilike)'),
    ...ARQUIVO,
    linhas: z
      .array(z.record(z.string(), z.any()))
      .optional()
      .describe(
        'importar em JSON: [{row, grupo, codigo, nome, unidade, preco, observacao, operador_codigo, ' +
          'operador_quantidade, classe (nome; o que falta entra na lista), salario}] (operador só em Equipamento; pode vir numa linha abaixo; salario ' +
          '{salario, horas_normais (padrão 220), he50, he100, encargos_perc} só em MO por hora ou mês: o preço ' +
          'sai da conta)'
      ),
    atualizar_existentes: z.boolean().optional(),
    atualizar_precos: z.boolean().optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['recurso', 'recurso_preco', 'recurso_classe'],
    rpcs: [
      'set_recurso_preco_vigente',
      'importar_recursos',
      'recurso_classe_salvar',
      'recurso_definir_classe'
    ]
  },
  async executar(a) {
    const hoje = new Date().toISOString().slice(0, 10)
    switch (a.acao) {
      case 'listar':
        return ler('vw_recurso_com_preco', {
          filtros: [
            eq('obra_id', exigir(a.obra_id, 'obra_id', a.acao)),
            ...(a.busca ? [{ coluna: 'nome', op: 'ilike' as const, valor: `%${a.busca}%` }] : [])
          ],
          ordem: [{ coluna: 'grupo' }, { coluna: 'nome' }]
        })
      case 'criar': {
        const [r] = await gravar<{ id: string }>('recurso', 'insert', {
          obra_id: exigir(a.obra_id, 'obra_id', a.acao),
          codigo: a.codigo?.trim() || null,
          grupo: exigir(a.grupo, 'grupo', a.acao),
          nome: exigir(a.nome, 'nome', a.acao).trim(),
          unidade: exigir(a.unidade, 'unidade', a.acao).trim(),
          fonte: a.fonte?.trim() || null,
          observacao: a.observacao?.trim() || null,
          classe_id: a.classe_id ?? null,
          ...(a.grupo === 'MVE' && a.operador_recurso_id
            ? {
                operador_recurso_id: a.operador_recurso_id,
                operador_quantidade: a.operador_quantidade ?? 1
              }
            : {})
        })
        if (a.custo_unitario != null)
          await gravar('recurso_preco', 'insert', {
            recurso_id: r!.id,
            custo_unitario: a.custo_unitario,
            vigencia_inicio: a.vigencia_inicio ?? hoje,
            is_vigente: true
          })
        return r
      }
      case 'editar': {
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
        for (const k of [
          'codigo',
          'grupo',
          'nome',
          'unidade',
          'ativo',
          'fonte',
          'observacao',
          'operador_recurso_id',
          'operador_quantidade',
          'classe_id'
        ] as const)
          if (a[k] !== undefined) patch[k] = a[k]
        return (await gravar('recurso', 'update', patch, [eq('id', exigir(a.id, 'id', a.acao))]))[0]
      }
      case 'excluir': {
        const id = exigir(a.id, 'id', a.acao)
        const usos = await contar('cpu_item', [eq('recurso_id', id)])
        const pedido = pedirConfirmacao(a.confirmar, 'excluir recurso', {
          id,
          usado_em_itens_de_composicao: usos
        })
        if (pedido) return pedido
        await gravar('recurso', 'delete', null, [eq('id', id)])
        return { excluido: id }
      }
      case 'preco': {
        const recursoId = exigir(a.id, 'id', a.acao)
        let custo = a.custo_unitario
        let memoria: MemoriaSalario | null = null
        if (a.salario) {
          // mão de obra pelo salário: a mesma conta da tela (lib/salario.ts)
          const [r] = await ler<{ grupo: string; unidade: string }>('recurso', {
            colunas: 'grupo, unidade',
            filtros: [eq('id', recursoId)]
          })
          if (!r) throw new Error('Recurso não encontrado.')
          if (r.grupo !== 'MO' || !unidadeDoSalario(r.unidade))
            throw new Error('O cálculo pelo salário vale para mão de obra por hora ou por mês.')
          memoria = { tipo: 'salario', he50: 0, he100: 0, ...a.salario }
          custo = precoPeloSalario(memoria, r.unidade) ?? undefined
        }
        const [p] = await gravar<{ id: string }>('recurso_preco', 'insert', {
          recurso_id: recursoId,
          custo_unitario: exigir(custo, 'custo_unitario (ou salario)', a.acao),
          vigencia_inicio: a.vigencia_inicio ?? hoje,
          observacao: a.observacao ?? null,
          origem: memoria ? 'Calculado pelo salário' : null,
          memoria
        })
        if (a.marcar_vigente !== false) await rpc('set_recurso_preco_vigente', { _preco_id: p!.id })
        return { ...p, custo_unitario: custo, memoria }
      }
      case 'vigente':
        await rpc('set_recurso_preco_vigente', {
          _preco_id: exigir(a.preco_id, 'preco_id', a.acao)
        })
        return { ok: true }
      case 'modelo':
        return {
          arquivo: 'modelo-recursos.xlsx',
          base64: await blobBase64(
            gerarModeloRecursos(await ctxTemplate(exigir(a.obra_id, 'obra_id', a.acao)))
          )
        }
      case 'importar': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        const wb = await abrirPlanilha(a)
        let linhas: Record<string, unknown>[]
        let previa: unknown
        if (wb) {
          const existentes = await ler('recurso', { filtros: [eq('obra_id', obra)] })
          const classes = await classesDaEmpresa(await empresaDaObra(obra))
          const p = parseRecursos(wb, { recursos: existentes as never, classes })
          previa = resumoParse(p)
          linhas = recursosToPayload(validas(p))
        } else {
          linhas = exigir(a.linhas, 'linhas (ou arquivo_base64/url)', a.acao).map(
            linhaRecursoComSalario
          )
          previa = { linhas: linhas.length }
        }
        const pedido = pedirConfirmacao(a.confirmar, 'importar recursos', previa)
        if (pedido) return pedido
        return rpc('importar_recursos', {
          _obra_id: obra,
          _linhas: linhas,
          _opcoes: {
            atualizar_existentes: a.atualizar_existentes ?? false,
            atualizar_precos: a.atualizar_precos ?? false,
            tudo_ou_nada: true
          }
        })
      }
      case 'classes': {
        const empresa = await empresaDaObra(exigir(a.obra_id, 'obra_id', a.acao))
        const atuais = await classesDaEmpresa(empresa)
        if (!a.classes) return atuais
        const ficam = new Set(a.classes.map((c) => c.id).filter(Boolean))
        const pedido = pedirConfirmacao(a.confirmar, 'salvar a lista de classes gerenciais', {
          novas: a.classes.filter((c) => !c.id).map((c) => c.nome),
          renomeadas: a.classes
            .filter((c) => c.id && atuais.find((x) => x.id === c.id)?.nome !== c.nome.trim())
            .map((c) => ({ de: atuais.find((x) => x.id === c.id)?.nome ?? c.id, para: c.nome })),
          saem_ou_desativam: atuais.filter((x) => !ficam.has(x.id)).map((x) => x.nome)
        })
        if (pedido) return pedido
        return rpc('recurso_classe_salvar', { _empresa_id: empresa, _classes: a.classes })
      }
      case 'definir_classe':
        return {
          alterados: await rpc('recurso_definir_classe', {
            _obra_id: exigir(a.obra_id, 'obra_id', a.acao),
            _recurso_ids: exigir(a.ids, 'ids', a.acao),
            _classe_id: a.classe_id ?? null
          })
        }
      case 'sugerir_classes': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        const [lista, classes] = await Promise.all([
          ler<Recurso>('recurso', {
            colunas: 'id, codigo, grupo, nome, classe_id',
            filtros: [eq('obra_id', obra)]
          }),
          classesDaEmpresa(await empresaDaObra(obra))
        ])
        const candidatos = lista.filter(pedeSugestao)
        const sugestoes = candidatos.flatMap((r) => {
          const c = sugerirClasse(r.nome, classes)
          return c ? [{ recurso_id: r.id, nome: r.nome, classe_id: c.id, classe: c.nome }] : []
        })
        return {
          sugestoes,
          sem_sugestao: candidatos
            .filter((r) => !sugestoes.some((s) => s.recurso_id === r.id))
            .map((r) => ({ recurso_id: r.id, nome: r.nome }))
        }
      }
    }
  }
})

const ITEM_COMPOSICAO = z.object({
  grupo: GRUPO_ITEM,
  recurso_id: z.string().uuid(),
  quantidade: z.number().nullable(),
  horas_dia: z.number().nullable().optional(),
  consumo_combustivel_lh: z.number().nullable().optional(),
  indice_produtividade: z.number().nullable().optional(),
  consumo_material_por_unid: z.number().nullable().optional()
})

export const composicoes = ferramenta({
  nome: 'composicoes',
  modulo: 'orcamento',
  titulo: 'Composições de custo (CPU)',
  descricao:
    'Composições (serviço de custo + CPU vigente + insumos). acao: listar | detalhe (insumos e custo ao vivo) | ' +
    'salvar (cria ou edita uma composição em JSON: codigo, nome, unidade, producao_qtde por dia e itens ' +
    '[{grupo EQUIPAMENTO|COMBUSTIVEL|MO|MATERIAL, recurso_id, quantidade, horas_dia, consumo_combustivel_lh, ' +
    'indice_produtividade, consumo_material_por_unid}]; modo: erro=nova, substituir_itens=editar, ' +
    'nova_versao) | excluir | modelo | importar (xlsx ou JSON no formato da RPC importar_composicoes; prévia ' +
    'sem confirmar; item com recurso_ref em código leva o nome em recurso_nome, senão o recurso fica só com o ' +
    'código). Para ligar a composição ao orçamento use agrupadores.editar com servico_id. ' +
    'copiar: duplica a composição vigente (servico_id) na mesma obra com outro codigo, em outra obra ' +
    '(obra_destino) ou na biblioteca de equipes da empresa (para_biblioteca=true); os insumos vão junto, o ' +
    'recurso com o mesmo código no destino fica com o preço de lá e o que falta é criado com o preço da origem. ' +
    'trocar_codigo: muda o código (servico_id + codigo) sem criar outra composição. biblioteca: devolve o ' +
    'obra_id da biblioteca de equipes da empresa (criar=true cria, só administrador); use listar/detalhe com ' +
    'esse obra_id para ver as equipes padrão e copiar com obra_destino = obra da pessoa para trazer uma. ' +
    'listar vem na ordem da tela de Composições (a escolhida à mão ou a ordem dos serviços). reordenar: servico_ids na ordem desejada (as demais vão depois) liga a ordem manual; ' +
    'ordem_servicos volta a seguir a ordem dos serviços. Mudar a ordem não muda valor e vale com o ' +
    'orçamento travado.',
  entrada: {
    acao: z.enum([
      'listar',
      'detalhe',
      'salvar',
      'excluir',
      'modelo',
      'importar',
      'copiar',
      'trocar_codigo',
      'biblioteca',
      'reordenar',
      'ordem_servicos'
    ]),
    obra_id: OBRA.optional(),
    servico_id: z.string().uuid().optional().describe('composição (tabela servico)'),
    servico_ids: z
      .array(z.string().uuid())
      .optional()
      .describe('reordenar: composições (tabela servico) na ordem desejada'),
    codigo: z.string().optional(),
    nome: z.string().optional(),
    unidade: z.string().optional(),
    producao_qtde: z
      .number()
      .optional()
      .describe('produção da equipe por dia, na unidade do serviço'),
    observacao: z.string().nullable().optional(),
    itens: z.array(ITEM_COMPOSICAO).optional(),
    modo: z.enum(['erro', 'substituir_itens', 'nova_versao']).optional(),
    ...ARQUIVO,
    composicoes: z.array(z.record(z.string(), z.any())).optional(),
    modo_existente: z.enum(['substituir_itens', 'nova_versao', 'pular', 'erro']).optional(),
    criar_recursos_faltantes: z.boolean().optional(),
    busca: z.string().optional(),
    obra_destino: z
      .string()
      .uuid()
      .optional()
      .describe('copiar: obra que recebe a cópia (padrão: a mesma)'),
    para_biblioteca: z
      .boolean()
      .optional()
      .describe('copiar: enviar para a biblioteca de equipes da empresa'),
    empresa_id: z
      .string()
      .uuid()
      .optional()
      .describe('biblioteca: empresa (padrão: a da obra_id ou a do perfil)'),
    criar: z.boolean().optional().describe('biblioteca: cria se ainda não existir (administrador)'),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['servico', 'cpu', 'cpu_item'],
    rpcs: [
      'importar_composicoes',
      'composicao_copiar',
      'composicao_trocar_codigo',
      'biblioteca_da_empresa',
      'composicoes_reordenar',
      'composicoes_ordem_servicos'
    ]
  },
  async executar(a) {
    switch (a.acao) {
      case 'listar': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        const [servs, vivos, obraRow, mapa] = await Promise.all([
          ler<{ id: string; codigo: string; ordem: number | null }>('servico', {
            colunas:
              'id, codigo, nome, unidade, parent_id, nivel, ativo, producao_diaria_qtde, producao_diaria_unidade, ordem',
            filtros: [
              eq('obra_id', obra),
              ...(a.busca ? [{ coluna: 'nome', op: 'ilike' as const, valor: `%${a.busca}%` }] : [])
            ],
            ordem: [{ coluna: 'codigo' }]
          }),
          ler<{ servico_id: string }>('vw_servico_vivo', {
            colunas:
              'servico_id, cpu_id, custo_unit, producao_diaria_qtde, producao_diaria_unidade, modo',
            filtros: [eq('obra_id', obra)]
          }),
          ler<{ composicoes_ordem_manual: boolean }>('obras', {
            colunas: 'composicoes_ordem_manual',
            filtros: [eq('id', obra)]
          }),
          ordemDosServicos(obra)
        ])
        const viva = new Map(vivos.map((v) => [v.servico_id, v]))
        const manual = !!obraRow[0]?.composicoes_ordem_manual
        // a mesma ordem da tela de Composições
        const ordenados = ordenarComposicoes(
          servs.map((x) => ({
            ...x,
            servico_id: x.id,
            servico: { codigo: x.codigo, ordem: x.ordem }
          })),
          manual,
          mapa.porComposicao
        )
        return ordenados.map(({ servico_id: _s, servico: _sv, ...x }) => ({
          ...x,
          custo_ao_vivo: viva.get(x.id) ?? null
        }))
      }
      case 'detalhe': {
        const id = exigir(a.servico_id, 'servico_id', a.acao)
        const [servico] = await ler('servico', { filtros: [eq('id', id)] })
        const [vivo] = await ler('vw_servico_vivo', { filtros: [eq('servico_id', id)] })
        const cpus = await ler<{ id: string }>('cpu', {
          filtros: [eq('servico_id', id)],
          ordem: [{ coluna: 'versao', asc: false }]
        })
        const itens = cpus.length
          ? await ler('cpu_item', {
              filtros: [{ coluna: 'cpu_id', op: 'in', valor: cpus.map((c) => c.id) }],
              ordem: [{ coluna: 'ordem' }]
            })
          : []
        const links = await ler('servico_cpu_link', { filtros: [eq('servico_id', id)] })
        return { servico, custo_ao_vivo: vivo ?? null, cpus, itens, links }
      }
      case 'salvar': {
        const r = await rpc<{ ok: boolean; resultados: unknown[]; erros: { msg: string }[] }>(
          'importar_composicoes',
          {
            _obra_id: exigir(a.obra_id, 'obra_id', a.acao),
            _composicoes: [
              {
                row: 1,
                codigo: exigir(a.codigo, 'codigo', a.acao),
                nome: exigir(a.nome, 'nome', a.acao),
                unidade: exigir(a.unidade, 'unidade', a.acao),
                producao_qtde: exigir(a.producao_qtde, 'producao_qtde', a.acao),
                observacao: a.observacao ?? null,
                itens: exigir(a.itens, 'itens', a.acao).map((i, n) => ({
                  row: n + 1,
                  horas_dia: null,
                  consumo_combustivel_lh: null,
                  indice_produtividade: null,
                  consumo_material_por_unid: null,
                  ...i
                }))
              }
            ],
            _opcoes: {
              modo_existente: a.modo ?? 'erro',
              criar_recursos_faltantes: false,
              combustivel_padrao_recurso_id: null,
              tudo_ou_nada: true
            }
          }
        )
        if (!r.ok) throw new Error(r.erros?.[0]?.msg ?? 'Falha ao salvar a composição.')
        return r.resultados[0]
      }
      case 'excluir': {
        const id = exigir(a.servico_id, 'servico_id', a.acao)
        const usos = await contar('item_orcamentario', [eq('servico_id', id)])
        const pedido = pedirConfirmacao(a.confirmar, 'excluir composição', {
          id,
          servicos_do_orcamento_que_usam: usos
        })
        if (pedido) return pedido
        // as versões (cpu) saem junto: sem o serviço, ficariam soltas na lista de Composições, sem código
        await gravar('cpu', 'delete', null, [eq('servico_id', id)])
        await gravar('servico', 'delete', null, [eq('id', id)])
        return { excluido: id }
      }
      case 'modelo':
        return {
          arquivo: 'modelo-composicoes.xlsx',
          base64: await blobBase64(
            gerarModeloComposicoes(await ctxTemplate(exigir(a.obra_id, 'obra_id', a.acao)))
          )
        }
      case 'importar': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        const wb = await abrirPlanilha(a)
        let lista: Record<string, unknown>[]
        let previa: unknown
        if (wb) {
          const [rec, serv] = await Promise.all([
            ler('recurso', { filtros: [eq('obra_id', obra)] }),
            ler('servico', { filtros: [eq('obra_id', obra)] })
          ])
          const p = parseComposicoes(wb, { recursos: rec as never, servicos: serv as never })
          previa = resumoParse(p)
          lista = composicoesToPayload(validas(p))
        } else {
          lista = exigir(a.composicoes, 'composicoes (ou arquivo_base64/url)', a.acao)
          previa = { composicoes: lista.length }
        }
        const pedido = pedirConfirmacao(a.confirmar, 'importar composições', previa)
        if (pedido) return pedido
        return rpc('importar_composicoes', {
          _obra_id: obra,
          _composicoes: lista,
          _opcoes: {
            modo_existente: a.modo_existente ?? 'substituir_itens',
            criar_recursos_faltantes: a.criar_recursos_faltantes ?? true,
            combustivel_padrao_recurso_id: null,
            tudo_ou_nada: true
          }
        })
      }
      case 'reordenar': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        const ids = exigir(a.servico_ids, 'servico_ids', a.acao)
        const n = await rpc<number>('composicoes_reordenar', { _obra: obra, _ids: ids })
        return { ok: true, ordem_manual: true, renumeradas: n }
      }
      case 'ordem_servicos': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        await rpc<boolean>('composicoes_ordem_servicos', { _obra: obra })
        return { ok: true, ordem_manual: false }
      }
      case 'biblioteca': {
        const empresa = await empresaDe(a.empresa_id, a.obra_id)
        const id = await rpc<string | null>('biblioteca_da_empresa', {
          _empresa_id: empresa,
          _criar: a.criar ?? false
        })
        if (!id)
          return {
            obra_id: null,
            aviso:
              'A empresa ainda não tem biblioteca de equipes. O administrador cria com criar=true.'
          }
        const n = await contar('cpu', [
          eq('obra_id', id),
          eq('is_vigente', true),
          { coluna: 'servico_id', op: 'not_is', valor: null }
        ])
        return { obra_id: id, nome: 'Biblioteca de equipes', composicoes_vigentes: n }
      }
      case 'copiar': {
        const servico = exigir(a.servico_id, 'servico_id', a.acao)
        let destino = a.obra_destino ?? null
        if (a.para_biblioteca) {
          const [s] = await ler<{ obra_id: string }>('servico', {
            colunas: 'obra_id',
            filtros: [eq('id', servico)]
          })
          if (!s) throw new Error('Composição não encontrada ou sem acesso.')
          destino = await rpc<string | null>('biblioteca_da_empresa', {
            _empresa_id: await empresaDe(undefined, s.obra_id),
            _criar: true
          })
          if (!destino) throw new Error('A empresa ainda não tem biblioteca de equipes.')
        }
        if (!destino) {
          const [s] = await ler<{ obra_id: string }>('servico', {
            colunas: 'obra_id',
            filtros: [eq('id', servico)]
          })
          if (!s) throw new Error('Composição não encontrada ou sem acesso.')
          destino = s.obra_id
        }
        return rpc('composicao_copiar', {
          _servico_id: servico,
          _obra_destino: destino,
          _codigo: a.codigo?.trim() || null,
          _nome: a.nome?.trim() || null
        })
      }
      case 'trocar_codigo':
        return rpc('composicao_trocar_codigo', {
          _servico_id: exigir(a.servico_id, 'servico_id', a.acao),
          _codigo: exigir(a.codigo, 'codigo', a.acao).trim()
        })
    }
  }
})

/** Empresa da biblioteca: a informada, a da obra ou a do perfil de quem chama. */
async function empresaDe(
  empresaId: string | undefined,
  obraId: string | undefined
): Promise<string> {
  if (empresaId) return empresaId
  if (obraId) {
    const [o] = await ler<{ empresa_id: string }>('obras', {
      colunas: 'empresa_id',
      filtros: [eq('id', obraId)]
    })
    if (o) return o.empresa_id
  }
  const doPerfil = ctxAtual().perfil.empresa_id
  if (!doPerfil) throw new Error('Informe empresa_id ou obra_id.')
  return doPerfil
}

export const servicosCatalogo = ferramenta({
  nome: 'servicos_catalogo',
  modulo: 'orcamento',
  titulo: 'Catálogo de serviços de custo e vínculos de CPU',
  descricao:
    'Ajustes finos do catálogo de composições: editar um serviço de custo (nome, unidade, produção diária, ' +
    'ativo), juntar várias CPUs num serviço (servico_cpu_link com fator e operação dividir|multiplicar), editar ' +
    'itens de uma CPU ou publicar uma versão. acao: editar_servico | criar_servico (com cpu_id cria já vinculado ' +
    'à CPU, numa transação) | vincular_cpu | ' +
    'editar_vinculo | remover_vinculo | item_cpu (cria/edita insumo de uma CPU) | remover_item_cpu | ' +
    'publicar_cpu (marca a versão como vigente).',
  entrada: {
    acao: z.enum([
      'editar_servico',
      'criar_servico',
      'vincular_cpu',
      'editar_vinculo',
      'remover_vinculo',
      'item_cpu',
      'remover_item_cpu',
      'publicar_cpu'
    ]),
    obra_id: OBRA.optional(),
    servico_id: z.string().uuid().optional(),
    codigo: z.string().optional(),
    nome: z.string().optional(),
    unidade: z.string().nullable().optional(),
    ativo: z.boolean().optional(),
    producao_diaria_qtde: z.number().nullable().optional(),
    producao_diaria_unidade: z.string().nullable().optional(),
    cpu_id: z.string().uuid().optional(),
    vinculo_id: z.string().uuid().optional(),
    fator: z.number().optional(),
    operacao: z.enum(['dividir', 'multiplicar']).optional(),
    item_id: z.string().uuid().optional(),
    item: ITEM_COMPOSICAO.extend({ ordem: z.number().int().optional() }).optional()
  },
  cobre: {
    tabelas: ['servico', 'servico_cpu_link', 'cpu', 'cpu_item'],
    rpcs: ['servico_criar_da_cpu']
  },
  async executar(a) {
    switch (a.acao) {
      case 'criar_servico':
        // com cpu_id: cria, vincula e torna o serviço dono da CPU numa transação
        if (a.cpu_id)
          return {
            id: await rpc<string>('servico_criar_da_cpu', {
              _obra_id: exigir(a.obra_id, 'obra_id', a.acao),
              _codigo: exigir(a.codigo, 'codigo', a.acao).trim(),
              _nome: exigir(a.nome, 'nome', a.acao).trim(),
              _unidade: a.unidade ?? null,
              _cpu_id: a.cpu_id,
              _fator: a.fator ?? 1,
              _operacao: a.operacao ?? 'dividir'
            })
          }
        return (
          await gravar('servico', 'insert', {
            obra_id: exigir(a.obra_id, 'obra_id', a.acao),
            codigo: exigir(a.codigo, 'codigo', a.acao).trim(),
            nome: exigir(a.nome, 'nome', a.acao).trim(),
            unidade: a.unidade ?? null
          })
        )[0]
      case 'editar_servico': {
        const patch: Record<string, unknown> = {}
        for (const k of [
          'codigo',
          'nome',
          'unidade',
          'ativo',
          'producao_diaria_qtde',
          'producao_diaria_unidade'
        ] as const)
          if (a[k] !== undefined) patch[k] = a[k]
        return (
          await gravar('servico', 'update', patch, [
            eq('id', exigir(a.servico_id, 'servico_id', a.acao))
          ])
        )[0]
      }
      case 'vincular_cpu':
        return (
          await gravar('servico_cpu_link', 'insert', {
            servico_id: exigir(a.servico_id, 'servico_id', a.acao),
            cpu_id: exigir(a.cpu_id, 'cpu_id', a.acao),
            fator: a.fator ?? 1,
            operacao: a.operacao ?? 'dividir'
          })
        )[0]
      case 'editar_vinculo': {
        const patch: Record<string, unknown> = {}
        if (a.fator !== undefined) patch.fator = a.fator
        if (a.operacao !== undefined) patch.operacao = a.operacao
        return (
          await gravar('servico_cpu_link', 'update', patch, [
            eq('id', exigir(a.vinculo_id, 'vinculo_id', a.acao))
          ])
        )[0]
      }
      case 'remover_vinculo':
        await gravar('servico_cpu_link', 'delete', null, [
          eq('id', exigir(a.vinculo_id, 'vinculo_id', a.acao))
        ])
        return { ok: true }
      case 'item_cpu': {
        const i = exigir(a.item, 'item', a.acao)
        const payload = {
          grupo: i.grupo,
          recurso_id: i.recurso_id,
          quantidade: i.quantidade,
          horas_dia: i.horas_dia ?? null,
          consumo_combustivel_lh: i.consumo_combustivel_lh ?? null,
          indice_produtividade: i.indice_produtividade ?? 1,
          consumo_material_por_unid: i.consumo_material_por_unid ?? null,
          ordem: i.ordem ?? 0
        }
        if (a.item_id)
          return (await gravar('cpu_item', 'update', payload, [eq('id', a.item_id)]))[0]
        return (
          await gravar('cpu_item', 'insert', {
            ...payload,
            cpu_id: exigir(a.cpu_id, 'cpu_id', a.acao)
          })
        )[0]
      }
      case 'remover_item_cpu':
        await gravar('cpu_item', 'delete', null, [eq('id', exigir(a.item_id, 'item_id', a.acao))])
        return { ok: true }
      case 'publicar_cpu':
        await gravar('cpu', 'update', { is_vigente: true }, [
          eq('id', exigir(a.cpu_id, 'cpu_id', a.acao))
        ])
        return { ok: true }
    }
  }
})
