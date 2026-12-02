import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { contar, eq, gravar, ler } from '../lib/banco'
import { ARQUIVO, blobBase64 } from '../lib/planilha'
import { abrirPlanilhaConserva } from '@/lib/xlsx/conserva/abrir'
import {
  cadastroDaImportacao,
  lancamentoDaView,
  localDoTrecho,
  type FrenteBanco,
  type LinhaViewConserva,
  type ServicoBanco,
  type TrechoBanco
} from '@/lib/xlsx/conserva/dados'
import { gerarPlanilhaConserva } from '@/lib/xlsx/conserva/exportar'
import {
  completarServicos,
  lerPlanilhaConserva,
  montarImportacao,
  registrosDaImportacao,
  sugerirMapeamento,
  type Mapeamento
} from '@/lib/xlsx/conserva/importar'

const OBRA = z.string().uuid().describe('id da obra')
const DATA = z.string().describe('AAAA-MM-DD')

const MODO_MEDICAO = z.enum(['quantidade', 'extensao', 'extensao_largura', 'dimensoes', 'contagem'])
const LAYOUT = z.enum([
  'area_lado',
  'area_tres_lados',
  'extensao',
  'extensao_lados',
  'dimensoes',
  'ponto',
  'contagem'
])

// estrito: chave que a função do banco não conhece (preço de venda, por exemplo) é recusada, não descartada
const SERVICO = z
  .object({
    id: z
      .string()
      .uuid()
      .optional()
      .describe('item do orçamento (agrupador) a alterar; sem ele, cria o serviço'),
    descricao: z.string().optional(),
    unidade: z.string().optional().describe('unidade do serviço: ha, m², m, km, t, m³, un…'),
    codigo: z.string().optional().describe('código do serviço de custo; sem ele, CS001, CS002…'),
    quantidade: z.number().min(0).optional().describe('quantidade de referência (a do contrato)'),
    modo_medicao: MODO_MEDICAO.optional(),
    medida_fator: z
      .number()
      .positive()
      .optional()
      .describe('multiplica metros, m² ou m³ para dar a unidade: ha 0.0001, km 0.001, t 2.4'),
    pede_lado: z.boolean().optional(),
    pede_faixa: z.boolean().optional(),
    pede_chuva: z.boolean().optional(),
    pede_gps: z.boolean().optional(),
    exige_local: z.boolean().optional(),
    habilita_obs: z.boolean().optional(),
    controla_material: z.boolean().optional(),
    material_recurso_id: z.string().uuid().nullable().optional(),
    material_unidade: z.string().nullable().optional(),
    material_obrigatorio: z.boolean().optional()
  })
  .strict()

const SERVICO_DA_FRENTE = z.union([
  z.string().uuid(),
  z.object({
    item_orcamentario_id: z.string().uuid(),
    rotulo: z.string().nullable().optional().describe('nome do serviço dentro da frente'),
    ordem: z.number().int().optional()
  })
])

/** Só as chaves que vieram (a que não vem fica como está na edição). */
function campos<T extends Record<string, unknown>>(a: T, chaves: readonly (keyof T)[]) {
  const p: Record<string, unknown> = {}
  for (const k of chaves) if (a[k] !== undefined) p[k as string] = a[k]
  return p
}

export const conserva = ferramenta({
  nome: 'conserva',
  titulo: 'Obra de conserva: contratos, frentes, serviços e equipamentos',
  descricao:
    'Cadastro da obra de conserva (obras.definir_modalidade "conserva"; a empresa precisa da capacidade conserva). ' +
    'acao: contratos | contrato_salvar (sem id cria: numero) | contrato_excluir | frentes (com os serviços de cada ' +
    'uma) | frente_salvar (sem id cria: nome, layout, executor equipe|equipamento) | frente_excluir | ' +
    'frente_servicos (id da frente + servicos: troca a lista de serviços da frente) | servicos (os serviços com a ' +
    'forma de medir e as frentes) | servico_salvar (servico: cria ou altera o serviço lançável sem passar pelo ' +
    'orçamento: descricao, unidade e a forma de medir; preço de venda não entra aqui) | equipamentos | ' +
    'equipamento_salvar (sem id cria: veiculo_id da frota + apelido do campo, ex. "TP 01", e a equipe) | ' +
    'equipamento_excluir | planilha_exportar (a planilha de produção do contrato, "Produção diária <obra> ' +
    'contrato <número>.xlsx" em base64: uma aba por frente, com as colunas, fórmulas e totais do layout de cada ' +
    'frente; contrato pelo id ou pelo numero; de/ate opcionais) | planilha_importar (a planilha de produção do ' +
    'contrato em arquivo_base64 ou url: sem confirmar devolve a prévia, com as associações ' +
    'sugeridas aba → frente, BR → local, descrição → serviço e nome → equipe/equipamento, os totais da planilha ao ' +
    'lado dos recalculados e os problemas de cada linha; corrija as associações em mapeamento e confirme; grava ' +
    'por producao_salvar com origem importacao e devolve importacao_id, que producao.desfazer_importacao desfaz). ' +
    'Forma de medir (modo_medicao): quantidade (digitada), extensao (posição final − ' +
    'inicial), extensao_largura (× largura), dimensoes (comprimento × largura × espessura), contagem (digitada, ' +
    'com posição e lado); medida_fator leva metros, m² ou m³ à unidade do serviço (ha 0.0001, km 0.001, t 2.4). ' +
    'layout é o desenho da aba na planilha de produção; serviço por contagem numa aba de extensão leva a ' +
    'quantidade na coluna de produção (sem ela, a importação conta 1 por linha). O lançamento é em producao.',
  entrada: {
    acao: z.enum([
      'contratos',
      'contrato_salvar',
      'contrato_excluir',
      'frentes',
      'frente_salvar',
      'frente_excluir',
      'frente_servicos',
      'servicos',
      'servico_salvar',
      'equipamentos',
      'equipamento_salvar',
      'equipamento_excluir',
      'planilha_exportar',
      'planilha_importar'
    ]),
    obra_id: OBRA,
    id: z
      .string()
      .uuid()
      .optional()
      .describe(
        'contrato, frente ou equipamento, conforme a ação (sem id, salvar cria); nas ações planilha_*, o contrato'
      ),
    numero: z
      .string()
      .optional()
      .describe('contrato: número, único na obra (nas ações planilha_*, serve no lugar do id)'),
    nome: z.string().nullable().optional().describe('contrato ou frente'),
    cliente: z.string().nullable().optional(),
    vigencia_inicio: DATA.nullable().optional(),
    vigencia_fim: DATA.nullable().optional(),
    ativo: z.boolean().optional().describe('contrato ou equipamento'),
    ordem: z.number().int().optional(),
    contrato_id: z.string().uuid().nullable().optional().describe('frente: o contrato dela'),
    layout: LAYOUT.optional(),
    executor: z
      .enum(['equipe', 'equipamento'])
      .optional()
      .describe('frente: o lançamento escolhe a equipe ou o equipamento (a equipe vem dele)'),
    ativa: z.boolean().optional().describe('frente'),
    servicos: z
      .array(SERVICO_DA_FRENTE)
      .optional()
      .describe(
        'frente_servicos: ids dos serviços (item do orçamento), na ordem, ou objetos com rotulo'
      ),
    servico: SERVICO.optional(),
    veiculo_id: z.string().uuid().optional().describe('equipamento: veículo da frota da empresa'),
    apelido: z.string().optional().describe('equipamento: como o campo o chama nesta obra'),
    equipe_id: z.string().uuid().nullable().optional().describe('equipamento: a equipe dele'),
    de: DATA.optional().describe('planilha_exportar: primeiro dia (sem ele, desde o começo)'),
    ate: DATA.optional().describe('planilha_exportar: último dia'),
    ...ARQUIVO,
    mapeamento: z
      .object({
        abas: z
          .record(z.string(), z.string().uuid().nullable())
          .optional()
          .describe('nome da aba → frente_id (null = a aba fica de fora)'),
        locais: z
          .record(z.string(), z.string().uuid().nullable())
          .optional()
          .describe('texto da BR → trecho_id'),
        servicos: z
          .record(z.string(), z.string().uuid().nullable())
          .optional()
          .describe(
            'chave "frente_id::descrição" (vem na prévia) → item_orcamentario_id (null = fora)'
          ),
        executores: z
          .record(z.string(), z.string().nullable())
          .optional()
          .describe(
            'chave do nome (vem na prévia) → "equipe:<id>" ou "equipamento:<id>" (null = sem equipe)'
          ),
        executor_padrao: z
          .record(z.string(), z.string().nullable())
          .optional()
          .describe('nome da aba → "equipe:<id>" ou "equipamento:<id>" das linhas sem equipe')
      })
      .optional()
      .describe('planilha_importar: correções das associações sugeridas na prévia'),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['obra_contrato', 'obra_frente', 'obra_frente_servico', 'obra_equipamento'],
    rpcs: ['conserva_frente_servicos_salvar', 'conserva_servico_salvar', 'producao_salvar']
  },
  async executar(a) {
    const id = () => exigir(a.id, 'id', a.acao)
    const daObra = [eq('obra_id', a.obra_id)]
    switch (a.acao) {
      // ── contratos ──
      case 'contratos':
        return ler('obra_contrato', {
          filtros: daObra,
          ordem: [{ coluna: 'ordem' }, { coluna: 'numero' }]
        })
      case 'contrato_salvar': {
        const p = campos(a, [
          'numero',
          'nome',
          'cliente',
          'vigencia_inicio',
          'vigencia_fim',
          'ativo',
          'ordem'
        ])
        if (a.id)
          return (await gravar('obra_contrato', 'update', p, [eq('id', a.id), ...daObra]))[0]
        return (
          await gravar('obra_contrato', 'insert', {
            ...p,
            obra_id: a.obra_id,
            numero: exigir(a.numero, 'numero', a.acao).trim()
          })
        )[0]
      }
      case 'contrato_excluir': {
        const pedido = pedirConfirmacao(a.confirmar, 'excluir contrato', {
          id: id(),
          frentes_que_ficam_sem_contrato: await contar('obra_frente', [eq('contrato_id', id())])
        })
        if (pedido) return pedido
        await gravar('obra_contrato', 'delete', null, [eq('id', id()), ...daObra])
        return { excluido: id() }
      }

      // ── frentes ──
      case 'frentes': {
        const [frentes, servicos] = await Promise.all([
          ler<{ id: string }>('obra_frente', {
            filtros: daObra,
            ordem: [{ coluna: 'ordem' }, { coluna: 'nome' }]
          }),
          ler<{ frente_id: string; item_orcamentario_id: string; rotulo: string | null }>(
            'obra_frente_servico',
            {
              colunas: 'frente_id, item_orcamentario_id, rotulo, ordem',
              filtros: daObra,
              ordem: [{ coluna: 'ordem' }, { coluna: 'item_orcamentario_id' }]
            }
          )
        ])
        return frentes.map((f) => ({
          ...f,
          servicos: servicos
            .filter((s) => s.frente_id === f.id)
            .map((s) => ({ item_orcamentario_id: s.item_orcamentario_id, rotulo: s.rotulo }))
        }))
      }
      case 'frente_salvar': {
        const p = campos(a, ['nome', 'contrato_id', 'layout', 'executor', 'ordem', 'ativa'])
        if (a.id) return (await gravar('obra_frente', 'update', p, [eq('id', a.id), ...daObra]))[0]
        return (
          await gravar('obra_frente', 'insert', {
            ...p,
            obra_id: a.obra_id,
            nome: exigir(a.nome, 'nome', a.acao).trim(),
            layout: exigir(a.layout, 'layout', a.acao)
          })
        )[0]
      }
      case 'frente_excluir': {
        const pedido = pedirConfirmacao(a.confirmar, 'excluir frente de serviço', {
          id: id(),
          servicos_na_frente: await contar('obra_frente_servico', [eq('frente_id', id())]),
          lancamentos_que_ficam_sem_frente: await contar('acompanhamento_producao', [
            eq('frente_id', id())
          ])
        })
        if (pedido) return pedido
        await gravar('obra_frente', 'delete', null, [eq('id', id()), ...daObra])
        return { excluido: id() }
      }
      case 'frente_servicos': {
        const lista = exigir(a.servicos, 'servicos', a.acao)
        const gravados = await rpc<number>('conserva_frente_servicos_salvar', {
          _frente_id: id(),
          _servicos: lista
        })
        return { frente_id: id(), servicos: gravados }
      }

      // ── serviços ──
      case 'servicos': {
        const [itens, pars, naFrente] = await Promise.all([
          ler<{ id: string }>('item_orcamentario', {
            colunas:
              'id, codigo, descricao, unidade_referencia, quantidade_referencia, servico:servico_id(codigo, unidade)',
            filtros: [
              ...daObra,
              eq('tipo', 'servico_grupo'),
              { coluna: 'indireto_id', op: 'is', valor: null },
              { coluna: 'servico_id', op: 'not_is', valor: null }
            ],
            ordem: [{ coluna: 'ordem' }, { coluna: 'codigo' }]
          }),
          ler<{ item_orcamentario_id: string }>('servico_parametro', { filtros: daObra }),
          ler<{ frente_id: string; item_orcamentario_id: string }>('obra_frente_servico', {
            colunas: 'frente_id, item_orcamentario_id',
            filtros: daObra,
            ordem: [{ coluna: 'frente_id' }]
          })
        ])
        const parDe = new Map(pars.map((p) => [p.item_orcamentario_id, p]))
        return itens.map((i) => ({
          ...i,
          parametro: parDe.get(i.id) ?? null,
          frentes: naFrente.filter((f) => f.item_orcamentario_id === i.id).map((f) => f.frente_id)
        }))
      }
      case 'servico_salvar': {
        const servico = exigir(a.servico, 'servico', a.acao)
        const item = await rpc<string>('conserva_servico_salvar', {
          _obra_id: a.obra_id,
          _servico: servico
        })
        return { id: item }
      }

      // ── equipamentos ──
      case 'equipamentos':
        return ler('obra_equipamento', {
          colunas:
            'id, apelido, ativo, equipe_id, veiculo_id, veiculo:veiculo_id(prefixo, placa, tipo, modelo), equipe:equipe_id(nome)',
          filtros: daObra,
          ordem: [{ coluna: 'apelido' }]
        })
      case 'equipamento_salvar': {
        const p = campos(a, ['veiculo_id', 'apelido', 'equipe_id', 'ativo'])
        if (a.id)
          return (await gravar('obra_equipamento', 'update', p, [eq('id', a.id), ...daObra]))[0]
        return (
          await gravar('obra_equipamento', 'insert', {
            ...p,
            obra_id: a.obra_id,
            veiculo_id: exigir(a.veiculo_id, 'veiculo_id', a.acao),
            apelido: exigir(a.apelido, 'apelido', a.acao).trim()
          })
        )[0]
      }
      case 'equipamento_excluir': {
        const pedido = pedirConfirmacao(a.confirmar, 'excluir equipamento da obra', {
          id: id(),
          lancamentos_que_ficam_sem_equipamento: await contar('acompanhamento_producao', [
            eq('equipamento_id', id())
          ])
        })
        if (pedido) return pedido
        await gravar('obra_equipamento', 'delete', null, [eq('id', id()), ...daObra])
        return { excluido: id() }
      }

      // ── planilha de produção do contrato ──
      case 'planilha_exportar': {
        const c = await dadosDoContrato(a.obra_id, a.id, a.numero)
        const linhas = c.frentes.length
          ? await ler<LinhaViewConserva>('vw_acompanhamento_producao_enriquecida', {
              colunas: COLUNAS_VIEW,
              filtros: [
                ...daObra,
                { coluna: 'frente_id', op: 'in', valor: c.frentes.map((f) => f.id) },
                ...(a.de ? [{ coluna: 'data', op: 'gte' as const, valor: a.de }] : []),
                ...(a.ate ? [{ coluna: 'data', op: 'lte' as const, valor: a.ate }] : [])
              ],
              ordem: [{ coluna: 'data' }],
              limite: 100_000
            })
          : []
        const toneladas = await toneladasDosLancamentos(linhas.map((l) => l.id))
        const r = await gerarPlanilhaConserva({
          obraCodigo: c.obraCodigo,
          contrato: { numero: c.contrato.numero, nome: c.contrato.nome },
          frentes: c.frentes.filter(
            (f) => f.ativa !== false || linhas.some((l) => l.frente_id === f.id)
          ),
          lancamentos: linhas.map((l) =>
            lancamentoDaView(
              { ...l, toneladas: toneladas.get(l.id) ?? null },
              c.frentes,
              c.servicos
            )
          ),
          locais: c.trechos.map(localDoTrecho)
        })
        return {
          arquivo: r.nomeArquivo,
          abas: r.abas.map((x) => ({ aba: x.nome, linhas: x.linhas.length })),
          lancamentos: linhas.length,
          base64: await blobBase64(r.blob)
        }
      }
      case 'planilha_importar': {
        let buf: Uint8Array
        if (a.arquivo_base64)
          buf = Buffer.from(a.arquivo_base64.replace(/^data:[^,]*,/, ''), 'base64')
        else if (a.url) {
          const resp = await fetch(a.url)
          if (!resp.ok) throw new Error(`Não consegui baixar a planilha (${resp.status}).`)
          buf = new Uint8Array(await resp.arrayBuffer())
        } else throw new Error('Mande arquivo_base64 ou url.')
        const c = await dadosDoContrato(a.obra_id, a.id, a.numero)
        const [equipes, equipamentos] = await Promise.all([
          ler<{ id: string; nome: string }>('equipe', {
            colunas: 'id, nome',
            filtros: [...daObra, eq('ativo', true), eq('is_sistema', false)]
          }),
          ler<{ id: string; apelido: string; equipe_id: string | null; ativo: boolean }>(
            'obra_equipamento',
            { colunas: 'id, apelido, equipe_id, ativo', filtros: daObra }
          )
        ])
        const cadastro = cadastroDaImportacao({
          frentes: c.frentes,
          servicos: c.servicos,
          trechos: c.trechos,
          equipes,
          equipamentos
        })
        const abas = lerPlanilhaConserva(await abrirPlanilhaConserva(buf))
        const sugerido = sugerirMapeamento(abas, cadastro)
        const m = a.mapeamento
        const mapa: Mapeamento = completarServicos(abas, cadastro, {
          abas: { ...sugerido.abas, ...(m?.abas ?? {}) },
          locais: { ...sugerido.locais, ...(m?.locais ?? {}) },
          servicos: { ...sugerido.servicos, ...(m?.servicos ?? {}) },
          executores: { ...sugerido.executores, ...(m?.executores ?? {}) },
          executorPadrao: m?.executor_padrao ?? {}
        })
        const r = montarImportacao(abas, cadastro, mapa, {
          hojeISO: new Date().toISOString().slice(0, 10)
        })
        const registros = registrosDaImportacao(r, a.obra_id)
        const problemas = (tipo: 'erros' | 'avisos'): string[] =>
          r.lancamentos
            .filter((l) => l[tipo].length && (tipo === 'avisos' || !l.pular))
            .map(
              (l) =>
                `${l.aba} linha ${l.linha}${l.lado ? ` (${l.lado})` : ''}: ${l[tipo].join(' ')}`
            )
        const pedido = pedirConfirmacao(
          a.confirmar,
          'importar a planilha de produção da conserva',
          {
            contrato: c.contrato.numero,
            lancamentos_para_gravar: registros.length,
            recusados: r.lancamentos.filter((l) => l.erros.length && !l.pular).length,
            fora_da_importacao: r.lancamentos.filter((l) => l.pular).length,
            abas: abas.map((x) => ({
              aba: x.nome,
              layout: x.layout,
              linhas: x.linhas.length,
              fora: x.ignorada
            })),
            totais: r.totais,
            avisos_gerais: r.avisosGerais,
            mapeamento: mapa,
            erros: problemas('erros').slice(0, 200),
            avisos: problemas('avisos').slice(0, 200)
          }
        )
        if (pedido) return pedido
        if (!registros.length)
          throw new Error('Nenhum lançamento válido para gravar: confira a prévia.')
        const importacao_id = randomUUID()
        let inseridos = 0
        try {
          for (let i = 0; i < registros.length; i += 500) {
            const x = await rpc<{ ids: string[] }>('producao_salvar', {
              _registros: registros.slice(i, i + 500),
              _origem: 'importacao',
              _importacao_id: importacao_id
            })
            inseridos += x.ids.length
          }
        } catch (e) {
          // tudo ou nada: o que entrou nos lotes anteriores sai
          if (inseridos)
            await gravar('acompanhamento_producao', 'delete', null, [
              eq('importacao_id', importacao_id)
            ])
          throw e
        }
        return { inseridos, importacao_id, totais: r.totais }
      }
    }
  }
})

const COLUNAS_VIEW =
  'id, data, item_orcamentario_id, servico_nome, servico_grupo_descricao, qtd, trecho_id, posicao_inicio_m, ' +
  'posicao_fim_m, estaca_inicial, estaca_final, frente_id, lado, faixa, comprimento_m, largura_m, espessura_m, ' +
  'chuva, obs, equipe_id, equipe_display_nome, equipamento_apelido'

/** O contrato (pelo id ou pelo número), as frentes dele com os serviços, os serviços da obra e os locais. */
async function dadosDoContrato(
  obraId: string,
  contratoId: string | undefined,
  numero: string | undefined
): Promise<{
  obraCodigo: string
  contrato: { id: string; numero: string; nome: string | null }
  frentes: FrenteBanco[]
  servicos: ServicoBanco[]
  trechos: TrechoBanco[]
}> {
  const daObra = [eq('obra_id', obraId)]
  const [contratos, obra, frentes, fs, itens, pars, trechos] = await Promise.all([
    ler<{ id: string; numero: string; nome: string | null }>('obra_contrato', {
      colunas: 'id, numero, nome',
      filtros: daObra
    }),
    ler<{ codigo: string }>('obras', { colunas: 'id, codigo', filtros: [eq('id', obraId)] }),
    ler<FrenteBanco & { contrato_id: string | null }>('obra_frente', {
      filtros: daObra,
      ordem: [{ coluna: 'ordem' }, { coluna: 'nome' }]
    }),
    ler<{ frente_id: string; item_orcamentario_id: string; rotulo: string | null }>(
      'obra_frente_servico',
      {
        colunas: 'frente_id, item_orcamentario_id, rotulo, ordem',
        filtros: daObra,
        ordem: [{ coluna: 'ordem' }, { coluna: 'item_orcamentario_id' }]
      }
    ),
    ler<{
      id: string
      descricao: string
      unidade_referencia: string | null
      servico: { unidade: string | null } | null
    }>('item_orcamentario', {
      colunas: 'id, descricao, unidade_referencia, servico:servico_id(unidade)',
      filtros: [
        ...daObra,
        eq('tipo', 'servico_grupo'),
        { coluna: 'servico_id', op: 'not_is', valor: null }
      ]
    }),
    ler<{
      item_orcamentario_id: string
      modo_medicao: ServicoBanco['modo_medicao']
      medida_fator: number
      controla_material: boolean
      material_recurso_id: string | null
      material_unidade: string | null
    }>('servico_parametro', {
      colunas:
        'item_orcamentario_id, modo_medicao, medida_fator, controla_material, material_recurso_id, material_unidade',
      filtros: daObra
    }),
    ler<TrechoBanco>('obra_trecho', { filtros: daObra })
  ])
  const contrato = contratos.find((x) =>
    contratoId ? x.id === contratoId : numero ? x.numero === numero.trim() : false
  )
  if (!contrato)
    throw new Error(
      `Informe o contrato (id ou numero). Contratos da obra: ${contratos.map((x) => x.numero).join(', ') || 'nenhum'}.`
    )
  const par = new Map(pars.map((p) => [p.item_orcamentario_id, p]))
  return {
    obraCodigo: obra[0]?.codigo ?? 'obra',
    contrato,
    frentes: frentes
      .filter((f) => f.contrato_id === contrato.id)
      .map((f) => ({
        ...f,
        servicos: fs
          .filter((x) => x.frente_id === f.id)
          .map(({ item_orcamentario_id, rotulo }) => ({ item_orcamentario_id, rotulo }))
      })),
    servicos: itens.map((i) => {
      const p = par.get(i.id)
      return {
        id: i.id,
        descricao: i.descricao,
        unidade: i.servico?.unidade ?? i.unidade_referencia,
        modo_medicao: p?.modo_medicao ?? 'quantidade',
        medida_fator: Number(p?.medida_fator ?? 1),
        controla_material: !!p?.controla_material,
        material_recurso_id: p?.material_recurso_id ?? null,
        material_unidade: p?.material_unidade ?? null
      }
    }),
    trechos
  }
}

/** Toneladas do material de cada lançamento (o "Toneladas real" da correção de patologias). */
async function toneladasDosLancamentos(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (let i = 0; i < ids.length; i += 100) {
    const ms = await ler<{
      producao_id: string
      quantidade: number | null
      unidade: string | null
    }>('acompanhamento_producao_material', {
      colunas: 'id, producao_id, quantidade, unidade',
      filtros: [{ coluna: 'producao_id', op: 'in', valor: ids.slice(i, i + 100) }]
    })
    for (const m of ms)
      if (m.quantidade != null && /^(t|ton|tonelada)s?$/i.test((m.unidade ?? '').trim()))
        out.set(m.producao_id, (out.get(m.producao_id) ?? 0) + Number(m.quantidade))
  }
  return out
}
