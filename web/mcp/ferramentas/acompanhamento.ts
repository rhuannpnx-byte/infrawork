import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ctxAtual, fn, rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { contar, eq, gravar, ler } from '../lib/banco'
import { ARQUIVO, abrirPlanilha, resumoParse, validas } from '../lib/planilha'
import { parseProducao, producaoToInputs } from '@/lib/xlsx/templates/producao'
import { normalizeTxt } from '@/lib/xlsx/parse-sheet'
import { formatMarcadorCompacto, parseMarcador } from '@/lib/format/posicao'
import { comprimentoEfetivo, ctxObraTrecho } from '@/features/planejamento/lib/trecho'
import type { ObraTrecho } from '@/types/gerencial'

const OBRA = z.string().uuid().describe('id da obra')
const DATA = z.string().describe('AAAA-MM-DD')

const MATERIAL = z.object({
  nome: z.string(),
  quantidade: z.number().nullable(),
  unidade: z.string().nullable(),
  recurso_id: z.string().uuid().nullable().optional()
})

const GPS_PONTO = z
  .object({
    lat: z.number(),
    lng: z.number(),
    precisao_m: z.number().nullable().optional(),
    posicao_m: z.number().nullable().optional().describe('posição no eixo pela posição do celular'),
    em: z.string().nullable().optional()
  })
  .optional()

const LANCAMENTO = z.object({
  data: DATA,
  item_orcamentario_id: z.string().uuid().describe('serviço (agrupador) lançado'),
  quantidade: z
    .number()
    .optional()
    .describe(
      'obrigatória na forma quantidade e na contagem; em serviço medido por extensão, área ou dimensões o banco ' +
        'calcula pelas medidas e ignora este valor'
    ),
  equipe_id: z.string().uuid().nullable().optional(),
  encarregado_id: z.string().uuid().nullable().optional(),
  frente: z.string().nullable().optional(),
  estaca_inicial: z.string().nullable().optional(),
  estaca_final: z.string().nullable().optional(),
  trecho_id: z.string().uuid().nullable().optional(),
  posicao_inicio_m: z.number().nullable().optional(),
  posicao_fim_m: z.number().nullable().optional(),
  obs: z.string().nullable().optional(),
  frente_id: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe('frente de serviço (conserva); sem ela vale a única frente ativa do serviço'),
  equipamento_id: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe('equipamento da obra (conserva.equipamentos); sem equipe, vale a dele'),
  lado: z.enum(['LD', 'CC', 'LE']).nullable().optional().describe('lado do local'),
  faixa: z.string().max(20).nullable().optional(),
  comprimento_m: z
    .number()
    .positive()
    .nullable()
    .optional()
    .describe('dimensoes: comprimento em metros'),
  largura_m: z.number().positive().nullable().optional().describe('metros'),
  espessura_m: z.number().positive().nullable().optional().describe('metros (5 cm = 0.05)'),
  chuva: z.boolean().optional(),
  gps: z.object({ inicio: GPS_PONTO, fim: GPS_PONTO }).nullable().optional(),
  materiais: z.array(MATERIAL).optional()
})
type Lancamento = z.infer<typeof LANCAMENTO>

const CHAVES_MEDIDA = [
  'frente_id',
  'equipamento_id',
  'lado',
  'faixa',
  'comprimento_m',
  'largura_m',
  'espessura_m',
  'chuva',
  'gps'
] as const

function linha(obra: string, l: Lancamento) {
  return {
    obra_id: obra,
    data: l.data,
    item_orcamentario_id: l.item_orcamentario_id,
    equipe_id: l.equipe_id ?? null,
    encarregado_id: l.encarregado_id ?? null,
    quantidade: l.quantidade ?? null,
    frente: l.frente?.trim() || null,
    estaca_inicial: l.estaca_inicial?.trim() || null,
    estaca_final: l.estaca_final?.trim() || null,
    trecho_id: l.trecho_id ?? null,
    posicao_inicio_m: l.trecho_id ? (l.posicao_inicio_m ?? null) : null,
    posicao_fim_m: l.trecho_id ? (l.posicao_fim_m ?? null) : null,
    obs: l.obs?.trim() || null,
    // medida: só o que veio (na edição, a chave que não vai fica como está no banco)
    ...Object.fromEntries(CHAVES_MEDIDA.filter((k) => l[k] !== undefined).map((k) => [k, l[k]]))
  }
}

/** Registro da producao_salvar: produção + materiais numa transação (sem `materiais` na edição = não mexe). */
const registro = (obra: string, l: Lancamento, id?: string) => ({
  ...linha(obra, l),
  ...(id ? { id } : {}),
  ...(l.materiais
    ? {
        materiais: l.materiais
          .filter((m) => m.nome.trim() || m.recurso_id)
          .map((m) => ({
            nome: m.nome.trim(),
            quantidade: m.quantidade,
            unidade: m.unidade?.trim() || null,
            recurso_id: m.recurso_id ?? null
          }))
      }
    : {})
})

const salvar = async (registros: unknown[], origem: 'app' | 'importacao', importacao?: string) =>
  (
    await rpc<{ ids: string[] }>('producao_salvar', {
      _registros: registros,
      _origem: origem,
      _importacao_id: importacao ?? null
    })
  ).ids

export const producao = ferramenta({
  nome: 'producao',
  modulo: 'acompanhamento',
  titulo: 'Produção (lançamentos diários)',
  descricao:
    'Produção executada por dia, serviço, equipe, encarregado e local. acao: listar (período) | lancar | ' +
    'editar | excluir | lote (várias linhas; origem importacao com importacao_id para desfazer) | importar ' +
    '(planilha do modelo; prévia sem confirmar) | desfazer_importacao. Regras do banco: sem data futura; ' +
    'serviço sem composição não recebe produção; serviço lançado por viagens recusa produção manual (use ' +
    'viagens); serviço com exige_local pede trecho e faixa em metros; material controlado pela parametrização. ' +
    'Serviço com forma de medir (parametros_servico.modo_medicao): o banco calcula a quantidade e ignora a ' +
    'enviada — extensao: posicao_inicio_m e posicao_fim_m; extensao_largura: + largura_m; dimensoes: ' +
    'comprimento_m, largura_m, espessura_m e posicao_inicio_m; contagem: quantidade e posição. Serviço que pede ' +
    'lado (LD, CC, LE) só lança em local com esse lado: um lançamento por lado. frente_id é exigida quando o ' +
    'serviço está em mais de uma frente; frente por equipamento exige equipamento_id (no lote com origem ' +
    'importacao, a equipe vale no lugar). listar devolve também ' +
    'frente_nome, contrato_numero, equipamento_apelido, lado, lado_rotulo, faixa, medidas, chuva e gps_desvio_m ' +
    '(diferença entre o km lançado e o km pelo celular), e demanda_tipo/demanda_numero quando o lançamento ' +
    'atendeu um item de demanda do cliente (ligado por demandas.atender).',
  entrada: {
    acao: z.enum([
      'listar',
      'lancar',
      'editar',
      'excluir',
      'lote',
      'importar',
      'desfazer_importacao'
    ]),
    obra_id: OBRA,
    id: z.string().uuid().optional(),
    lancamento: LANCAMENTO.optional(),
    linhas: z.array(LANCAMENTO).optional(),
    de: DATA.optional(),
    ate: DATA.optional(),
    item_orcamentario_id: z.string().uuid().optional().describe('listar: filtra o serviço'),
    importacao_id: z.string().uuid().optional(),
    ...ARQUIVO,
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['acompanhamento_producao', 'acompanhamento_producao_material'],
    rpcs: ['producao_salvar']
  },
  async executar(a) {
    switch (a.acao) {
      case 'listar':
        return ler('vw_acompanhamento_producao_enriquecida', {
          filtros: [
            eq('obra_id', a.obra_id),
            ...(a.de ? [{ coluna: 'data', op: 'gte' as const, valor: a.de }] : []),
            ...(a.ate ? [{ coluna: 'data', op: 'lte' as const, valor: a.ate }] : []),
            ...(a.item_orcamentario_id ? [eq('item_orcamentario_id', a.item_orcamentario_id)] : [])
          ],
          ordem: [{ coluna: 'data' }],
          limite: 20_000
        })
      case 'lancar': {
        const l = exigir(a.lancamento, 'lancamento', a.acao)
        const [id] = await salvar([registro(a.obra_id, l)], 'app')
        return { id }
      }
      case 'editar': {
        const id = exigir(a.id, 'id', a.acao)
        const l = exigir(a.lancamento, 'lancamento', a.acao)
        await salvar([registro(a.obra_id, l, id)], 'app')
        return { id }
      }
      case 'excluir': {
        const id = exigir(a.id, 'id', a.acao)
        const pedido = pedirConfirmacao(a.confirmar, 'excluir lançamento', { id })
        if (pedido) return pedido
        await gravar('acompanhamento_producao', 'delete', null, [eq('id', id)])
        return { excluido: id }
      }
      case 'lote':
      case 'importar': {
        let linhas: Lancamento[]
        let previa: unknown
        if (a.acao === 'importar') {
          const wb = await abrirPlanilha(a)
          if (!wb) throw new Error('Mande arquivo_base64 ou url.')
          const [itens, real, eqs, encs, trechos, pars] = await Promise.all([
            ler<{
              id: string
              codigo: string
              descricao: string
              quantidade_referencia: number | null
              unidade_referencia: string | null
              servico: { codigo: string; nome: string; unidade: string | null } | null
            }>('item_orcamentario', {
              colunas:
                'id, codigo, descricao, quantidade_referencia, unidade_referencia, servico:servico_id(codigo, nome, unidade)',
              filtros: [
                eq('obra_id', a.obra_id),
                eq('tipo', 'servico_grupo'),
                { coluna: 'indireto_id', op: 'is', valor: null }
              ]
            }),
            ler<{ item_orcamentario_id: string; qtd_real: number }>(
              'vw_acompanhamento_previsto_x_realizado',
              { colunas: 'item_orcamentario_id, qtd_real', filtros: [eq('obra_id', a.obra_id)] }
            ),
            ler<{ id: string; nome: string }>('equipe', {
              colunas: 'id, nome',
              filtros: [eq('obra_id', a.obra_id)]
            }),
            ler<{ id: string; nome: string; apelido: string | null }>('encarregado', {
              filtros: [eq('obra_id', a.obra_id)]
            }),
            ler('obra_trecho', { filtros: [eq('obra_id', a.obra_id)] }),
            ler<{ item_orcamentario_id: string; modo_lancamento: string; exige_local: boolean }>(
              'servico_parametro',
              {
                colunas: 'item_orcamentario_id, modo_lancamento, exige_local',
                filtros: [eq('obra_id', a.obra_id)]
              }
            )
          ])
          const parPorItem = new Map(pars.map((p) => [p.item_orcamentario_id, p]))
          const qtdReal = new Map(
            real.map((r) => [r.item_orcamentario_id, Number(r.qtd_real ?? 0)])
          )
          const lancaveis = itens
            .filter((i) => i.servico)
            .map((i) => ({
              id: i.id,
              codigo: i.codigo,
              descricao: i.descricao,
              quantidade_referencia: i.quantidade_referencia,
              unidade_referencia: i.unidade_referencia,
              servico_codigo: i.servico?.codigo ?? null,
              servico_nome: i.servico?.nome ?? null,
              servico_unidade: i.servico?.unidade ?? null,
              qtd_real: qtdReal.get(i.id) ?? 0
            }))
          const p = parseProducao(wb, {
            itens: lancaveis,
            equipes: eqs,
            encarregados: encs as never,
            trechos: trechos as never,
            hojeISO: new Date().toISOString().slice(0, 10),
            parametro: (id) =>
              parPorItem.get(id) ?? { modo_lancamento: 'quantidade', exige_local: false }
          })
          previa = resumoParse(p)
          const idPorNome = new Map<string, string>()
          for (const e of encs) {
            idPorNome.set(normalizeTxt(e.nome), e.id)
            if (e.apelido) idPorNome.set(normalizeTxt(e.apelido), e.id)
          }
          linhas = producaoToInputs(validas(p), a.obra_id, idPorNome) as unknown as Lancamento[]
        } else {
          linhas = exigir(a.linhas, 'linhas', a.acao)
          previa = { linhas: linhas.length }
        }
        const pedido = pedirConfirmacao(a.confirmar, 'lançar produção em lote', previa)
        if (pedido) return pedido
        const importacao_id = randomUUID()
        // tudo ou nada: uma linha recusada desfaz o lote inteiro
        const ids = await salvar(
          linhas.map((l) => registro(a.obra_id, l)),
          'importacao',
          importacao_id
        )
        return { inseridos: ids.length, importacao_id }
      }
      case 'desfazer_importacao': {
        const imp = exigir(a.importacao_id, 'importacao_id', a.acao)
        const n = await contar('acompanhamento_producao', [eq('importacao_id', imp)])
        const pedido = pedirConfirmacao(a.confirmar, 'desfazer importação', { lancamentos: n })
        if (pedido) return pedido
        await gravar('acompanhamento_producao', 'delete', null, [eq('importacao_id', imp)])
        return { removidos: n }
      }
    }
  }
})

export const parametrosServico = ferramenta({
  nome: 'parametros_servico',
  titulo: 'Parametrização dos serviços para o campo',
  descricao:
    'Como cada serviço é lançado no app de campo e no web: modo_lancamento quantidade | viagens (a produção ' +
    'vem das fichas de viagem), controle de material (recurso, unidade, obrigatório), observação e se exige ' +
    'local (trecho + estacas). Nas viagens: medicao_viagem volume | peso (peso exige o ticket da balança); a ' +
    'quantidade da viagem é lançada na unidade do serviço (empolamento e densidade ficam com quem lança). ' +
    'Forma de medir (modo_medicao): quantidade (digitada, o padrão) | extensao (posição final − inicial) | ' +
    'extensao_largura (× largura) | dimensoes (comprimento × largura × espessura) | contagem (digitada, com ' +
    'posição e lado); medida_fator multiplica metros, m² ou m³ para dar a unidade do serviço (ha 0.0001, km ' +
    '0.001, t 2.4). Com medida o banco calcula a quantidade. pede_lado, pede_faixa, pede_chuva e pede_gps dizem o ' +
    'que o formulário pede (só em serviço com forma de medir; lado e faixa são cobrados pelo banco). Extensão e ' +
    'dimensões ligam exige_local sozinhas; viagens não combinam com forma de medir. ' +
    'No cronograma e na medição: sofre_fator_mes (padrão true; false = o fator mensal de produtividade da obra, ' +
    'a chuva, não vale para o serviço) e medicao_perc (0 a 100, padrão 100: quanto do serviço será medido; abate ' +
    'a venda prevista — curva S, cronograma — e a executada — valor agregado, medição, painel do app; a linha de ' +
    'base guarda os dois e avisa em premissas_diff se mudarem). ' +
    'acao: listar | salvar (um serviço por vez).',
  entrada: {
    acao: z.enum(['listar', 'salvar']),
    obra_id: OBRA,
    item_orcamentario_id: z.string().uuid().optional(),
    modo_lancamento: z.enum(['quantidade', 'viagens']).optional(),
    modo_medicao: z
      .enum(['quantidade', 'extensao', 'extensao_largura', 'dimensoes', 'contagem'])
      .optional(),
    medida_fator: z.number().positive().optional(),
    pede_lado: z.boolean().optional(),
    pede_faixa: z.boolean().optional(),
    pede_chuva: z.boolean().optional(),
    pede_gps: z.boolean().optional(),
    controla_material: z.boolean().optional(),
    material_recurso_id: z.string().uuid().nullable().optional(),
    material_unidade: z.string().nullable().optional(),
    material_obrigatorio: z.boolean().optional(),
    material_pela_quantidade: z
      .boolean()
      .optional()
      .describe(
        'o material controlado é lançado com a mesma quantidade do serviço (ninguém digita; o banco grava). Desliga o material_obrigatorio'
      ),
    habilita_obs: z.boolean().optional(),
    exige_local: z.boolean().optional(),
    medicao_viagem: z.enum(['volume', 'peso']).optional(),
    sofre_fator_mes: z.boolean().optional(),
    medicao_perc: z.number().min(0).max(100).optional()
  },
  cobre: { tabelas: ['servico_parametro'] },
  async executar(a) {
    if (a.acao === 'listar')
      return ler('servico_parametro', { filtros: [eq('obra_id', a.obra_id)] })
    const id = exigir(a.item_orcamentario_id, 'item_orcamentario_id', a.acao)
    const [atual] = await ler<Record<string, unknown>>('servico_parametro', {
      filtros: [eq('item_orcamentario_id', id)]
    })
    const p = {
      modo_lancamento: 'quantidade',
      controla_material: false,
      material_recurso_id: null,
      material_unidade: null,
      material_obrigatorio: true,
      material_pela_quantidade: false,
      habilita_obs: true,
      exige_local: false,
      medicao_viagem: 'volume',
      modo_medicao: 'quantidade',
      medida_fator: 1,
      pede_lado: false,
      pede_faixa: false,
      pede_chuva: false,
      pede_gps: false,
      sofre_fator_mes: true,
      medicao_perc: 100,
      ...(atual ?? {}),
      item_orcamentario_id: id,
      obra_id: a.obra_id
    } as Record<string, unknown>
    for (const k of [
      'modo_lancamento',
      'controla_material',
      'material_recurso_id',
      'material_unidade',
      'material_obrigatorio',
      'material_pela_quantidade',
      'habilita_obs',
      'exige_local',
      'medicao_viagem',
      'modo_medicao',
      'medida_fator',
      'pede_lado',
      'pede_faixa',
      'pede_chuva',
      'pede_gps',
      'sofre_fator_mes',
      'medicao_perc'
    ] as const)
      if (a[k] !== undefined) p[k] = a[k]
    if (!p.controla_material) {
      p.material_recurso_id = null
      p.material_unidade = null
    }
    delete p.updated_at
    delete p.updated_by
    return (
      await gravar('servico_parametro', 'upsert', p, [], { onConflict: 'item_orcamentario_id' })
    )[0]
  }
})

export const transporte = ferramenta({
  nome: 'transporte',
  modulo: 'acompanhamento',
  titulo: 'Locais de carga e descarga e distâncias fixas (DMT)',
  descricao:
    'Origens e destinos das viagens (jazida, pedreira, areal, usina, central, bota_fora, deposito, outro, e ' +
    'pista e caixa_emprestimo). DMT da viagem = acesso(origem) + |estaca de carga - estaca de descarga| + ' +
    'acesso(destino), pelo eixo do trecho. pista: só o trecho (eixo ou área); a viagem informa a estaca. ' +
    'caixa_emprestimo (empréstimo): não se cadastra cada caixa; é um local por eixo, só com o trecho (eixo), ' +
    'sem estaca nem distância de acesso, e a viagem informa a estaca de carga (estaca livre; DMT só pela ' +
    'diferença das estacas). Locais fixos (jazida, pedreira, areal, usina…): trecho (eixo) + estaca_acesso_m ' +
    '(onde o acesso encontra o eixo, em metros no trecho) + distancia_acesso_km (do local ao eixo). Par que não ' +
    'se liga pelo eixo (usina distante, outro trecho): ' +
    'distância fixa (acao rota), que prevalece sobre o cálculo. acao: listar | salvar_local (cria sem id, ' +
    'edita com id) | excluir_local | rota (origem_id, destino_id, dmt_km; dmt_km null apaga).',
  entrada: {
    acao: z.enum(['listar', 'salvar_local', 'excluir_local', 'rota']),
    obra_id: OBRA,
    id: z.string().uuid().optional(),
    nome: z.string().optional(),
    tipo: z
      .enum([
        'jazida',
        'pedreira',
        'areal',
        'caixa_emprestimo',
        'usina',
        'central',
        'bota_fora',
        'deposito',
        'pista',
        'outro'
      ])
      .optional(),
    trecho_id: z.string().uuid().nullable().optional(),
    estaca_acesso_m: z
      .number()
      .min(0)
      .nullable()
      .optional()
      .describe(
        'metros no trecho (eixo) onde o acesso encontra o eixo; não vale para pista nem empréstimo'
      ),
    distancia_acesso_km: z.number().min(0).optional().describe('do local até o eixo'),
    lat: z.number().nullable().optional(),
    lng: z.number().nullable().optional(),
    ativo: z.boolean().optional(),
    origem_id: z.string().uuid().optional(),
    destino_id: z.string().uuid().optional(),
    dmt_km: z.number().nullable().optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: { tabelas: ['transporte_local', 'transporte_rota'] },
  async executar(a) {
    switch (a.acao) {
      case 'listar': {
        const [locais, rotas] = await Promise.all([
          ler('transporte_local', {
            filtros: [eq('obra_id', a.obra_id)],
            ordem: [{ coluna: 'nome' }]
          }),
          ler('transporte_rota', { filtros: [eq('obra_id', a.obra_id)] })
        ])
        return { locais, rotas }
      }
      case 'salvar_local': {
        const campos: Record<string, unknown> = {}
        for (const k of [
          'nome',
          'tipo',
          'trecho_id',
          'estaca_acesso_m',
          'distancia_acesso_km',
          'lat',
          'lng',
          'ativo'
        ] as const)
          if (a[k] !== undefined) campos[k] = a[k]
        if (a.id) return (await gravar('transporte_local', 'update', campos, [eq('id', a.id)]))[0]
        return (
          await gravar('transporte_local', 'insert', {
            ...campos,
            obra_id: a.obra_id,
            nome: exigir(a.nome, 'nome', a.acao)
          })
        )[0]
      }
      case 'excluir_local': {
        const id = exigir(a.id, 'id', a.acao)
        const usos =
          (await contar('viagem', [eq('origem_id', id)])) +
          (await contar('viagem', [eq('destino_id', id)]))
        const pedido = pedirConfirmacao(a.confirmar, 'excluir local', {
          id,
          viagens_que_perdem_o_local: usos
        })
        if (pedido) return pedido
        await gravar('transporte_local', 'delete', null, [eq('id', id)])
        return { excluido: id }
      }
      case 'rota': {
        const origem = exigir(a.origem_id, 'origem_id', a.acao)
        const destino = exigir(a.destino_id, 'destino_id', a.acao)
        if (a.dmt_km == null) {
          await gravar('transporte_rota', 'delete', null, [
            eq('origem_id', origem),
            eq('destino_id', destino)
          ])
          return { removida: true }
        }
        return (
          await gravar(
            'transporte_rota',
            'upsert',
            { obra_id: a.obra_id, origem_id: origem, destino_id: destino, dmt_km: a.dmt_km },
            [],
            { onConflict: 'origem_id,destino_id' }
          )
        )[0]
      }
    }
  }
})

const VIAGEM = z.object({
  id: z.string().uuid().optional().describe('viagem existente (mantém)'),
  item_orcamentario_id: z.string().uuid().describe('serviço parametrizado por viagens'),
  origem_id: z.string().uuid().describe('local de carga'),
  destino_id: z.string().uuid().describe('local de descarga'),
  estaca_carga_m: z
    .number()
    .nullable()
    .optional()
    .describe('metros no trecho; obrigatória quando a origem é pista ou empréstimo (eixo)'),
  estaca_descarga_m: z
    .number()
    .nullable()
    .optional()
    .describe('metros no trecho; obrigatória quando o destino é pista ou empréstimo (eixo)'),
  quantidade: z
    .number()
    .positive()
    .describe('na unidade do serviço, já com o empolamento/densidade que o usuário aplica'),
  material_qtd: z.number().nullable().optional(),
  dmt_manual: z
    .boolean()
    .optional()
    .describe('true = usa dmt_km informado (fica marcada como ajustada)'),
  dmt_km: z.number().nullable().optional().describe('só com dmt_manual; senão o banco calcula'),
  hora_carga: z.string().nullable().optional(),
  hora_descarga: z.string().nullable().optional(),
  nf_ticket: z.string().nullable().optional(),
  carregador_id: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe('equipamento de carga (veículo da frota que carregou o caminhão)'),
  obs: z.string().nullable().optional()
})

export const viagens = ferramenta({
  nome: 'viagens',
  modulo: 'acompanhamento',
  titulo: 'Fichas de viagem (transporte)',
  descricao:
    'Ficha diária de um veículo com as viagens. Cada viagem: origem e destino (obrigatórios), estaca de carga ' +
    'e/ou descarga quando a ponta é pista ou empréstimo e a quantidade na unidade do serviço (por peso, o ticket é ' +
    'obrigatório). O banco calcula a DMT (distância fixa do par; senão pelo eixo: acessos + ' +
    'diferença das estacas; dmt_origem rota | geometria | manual) e recusa a viagem sem DMT possível. A ' +
    'produção dos serviços por viagens é recomposta: uma por dia, serviço, local (a ponta na pista), equipe e ' +
    'encarregado (da ficha). acao: listar (período; cada viagem traz o equipamento de carga em "carregador", ' +
    'quando informado) | salvar (cria ou substitui a ficha inteira; id novo = ' +
    'ficha nova) | excluir | veiculos (veículos que a obra enxerga, com a capacidade em m³: os cadastrados à mão ' +
    'e, da FleetHub, só os das obras vinculadas; obra sem vínculo não vê a frota da FleetHub).',
  entrada: {
    acao: z.enum(['listar', 'salvar', 'excluir', 'veiculos']),
    obra_id: OBRA,
    id: z.string().uuid().optional().describe('ficha (salvar: omita para criar)'),
    data: DATA.optional(),
    de: DATA.optional(),
    ate: DATA.optional(),
    veiculo_id: z.string().uuid().nullable().optional(),
    motorista: z.string().nullable().optional(),
    equipe_id: z.string().uuid().nullable().optional(),
    encarregado_id: z.string().uuid().nullable().optional(),
    obs: z.string().nullable().optional(),
    viagens: z.array(VIAGEM).optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['viagem_ficha', 'viagem'],
    rpcs: ['campo_sync_ficha', 'veiculos_da_obra']
  },
  async executar(a) {
    switch (a.acao) {
      case 'listar':
        return ler('viagem_ficha', {
          colunas:
            '*, viagens:viagem(*, carregador:frota_veiculo!viagem_carregador_id_fkey(prefixo, placa, modelo))',
          filtros: [
            eq('obra_id', a.obra_id),
            ...(a.de ? [{ coluna: 'data', op: 'gte' as const, valor: a.de }] : []),
            ...(a.ate ? [{ coluna: 'data', op: 'lte' as const, valor: a.ate }] : [])
          ],
          ordem: [{ coluna: 'data', asc: false }]
        })
      case 'salvar': {
        const id = a.id ?? randomUUID()
        await rpc('campo_sync_ficha', {
          _ficha: {
            id,
            obra_id: a.obra_id,
            data: exigir(a.data, 'data', a.acao),
            veiculo_id: a.veiculo_id ?? null,
            motorista: a.motorista ?? null,
            equipe_id: a.equipe_id ?? null,
            encarregado_id: a.encarregado_id ?? null,
            obs: a.obs ?? null,
            origem: 'web',
            viagens: exigir(a.viagens, 'viagens', a.acao).map((v) => ({
              id: v.id ?? randomUUID(),
              ...v
            }))
          }
        })
        return { id }
      }
      case 'excluir': {
        const id = exigir(a.id, 'id', a.acao)
        const n = await contar('viagem', [eq('ficha_id', id)])
        const pedido = pedirConfirmacao(a.confirmar, 'excluir ficha de viagens', { id, viagens: n })
        if (pedido) return pedido
        await gravar('viagem_ficha', 'delete', null, [eq('id', id)])
        return { excluida: id }
      }
      case 'veiculos':
        return rpc('veiculos_da_obra', { _obra_id: a.obra_id })
    }
  }
})

export const frota = ferramenta({
  nome: 'frota',
  modulo: 'gerencial',
  titulo: 'Frota (veículos) e FleetHub',
  descricao:
    'Veículos da empresa (caminhões, máquinas e tratores; tipo basculante, carreta, betoneira, pipa, caminhao, ' +
    'escavadeira, retroescavadeira, carregadeira, trator ou outro) com capacidade em m³/t; os sincronizados da ' +
    'FleetHub têm os dados de ' +
    'lá só leitura. acao: listar | salvar (manual: cria/edita) | excluir | capacidade_modelo (aplica a capacidade ' +
    'a todos do mesmo modelo, menos os que a FleetHub informa) | obras_fleethub (obras da FleetHub e vínculos da ' +
    'obra) | vincular / desvincular (obra InfraWork ↔ obra FleetHub) | sincronizar (roda a sincronização) | ' +
    'status (última sincronização e se há credencial). A credencial da FleetHub só é cadastrada na tela do web.',
  entrada: {
    acao: z.enum([
      'listar',
      'salvar',
      'excluir',
      'capacidade_modelo',
      'obras_fleethub',
      'vincular',
      'desvincular',
      'sincronizar',
      'status'
    ]),
    empresa_id: z.string().uuid().optional(),
    obra_id: OBRA.optional(),
    id: z.string().uuid().optional(),
    prefixo: z.string().optional(),
    placa: z.string().nullable().optional(),
    tipo: z.string().optional(),
    modelo: z.string().nullable().optional(),
    proprietario: z.string().nullable().optional(),
    fornecedor: z.string().nullable().optional(),
    capacidade_m3: z.number().nullable().optional(),
    capacidade_t: z.number().nullable().optional(),
    ativo: z.boolean().optional(),
    fleet_obra_id: z.string().uuid().optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['frota_veiculo', 'obra_fleet_obra', 'fleet_obra', 'fleet_sync_execucao'],
    funcoes: ['fleethub-sync']
  },
  async executar(a) {
    const empresa = () => exigir(a.empresa_id, 'empresa_id', a.acao)
    switch (a.acao) {
      case 'listar':
        return ler('frota_veiculo', {
          filtros: [eq('empresa_id', empresa())],
          ordem: [{ coluna: 'prefixo' }]
        })
      case 'salvar': {
        const campos: Record<string, unknown> = {}
        for (const k of [
          'prefixo',
          'placa',
          'tipo',
          'modelo',
          'proprietario',
          'fornecedor',
          'capacidade_m3',
          'capacidade_t',
          'ativo'
        ] as const)
          if (a[k] !== undefined) campos[k] = a[k]
        if (a.id) return (await gravar('frota_veiculo', 'update', campos, [eq('id', a.id)]))[0]
        return (
          await gravar('frota_veiculo', 'insert', {
            ...campos,
            empresa_id: empresa(),
            prefixo: exigir(a.prefixo, 'prefixo', a.acao)
          })
        )[0]
      }
      case 'excluir': {
        const id = exigir(a.id, 'id', a.acao)
        const pedido = pedirConfirmacao(a.confirmar, 'excluir veículo', { id })
        if (pedido) return pedido
        await gravar('frota_veiculo', 'delete', null, [eq('id', id)])
        return { excluido: id }
      }
      case 'capacidade_modelo': {
        const r = await gravar(
          'frota_veiculo',
          'update',
          { capacidade_m3: a.capacidade_m3 ?? null },
          [
            eq('empresa_id', empresa()),
            eq('modelo', exigir(a.modelo, 'modelo', a.acao)),
            eq('capacidade_fleethub', false)
          ]
        )
        return { atualizados: r.length }
      }
      case 'obras_fleethub': {
        const obras = await ler('fleet_obra', {
          colunas: 'id, fleet_id, nome',
          filtros: [eq('empresa_id', empresa())],
          ordem: [{ coluna: 'nome' }]
        })
        const vinc = a.obra_id
          ? await ler('obra_fleet_obra', { filtros: [eq('obra_id', a.obra_id)] })
          : []
        return { obras_fleethub: obras, vinculadas_a_obra: vinc }
      }
      case 'vincular':
        return (
          await gravar('obra_fleet_obra', 'insert', {
            obra_id: exigir(a.obra_id, 'obra_id', a.acao),
            fleet_obra_id: exigir(a.fleet_obra_id, 'fleet_obra_id', a.acao)
          })
        )[0]
      case 'desvincular':
        await gravar('obra_fleet_obra', 'delete', null, [
          eq('obra_id', exigir(a.obra_id, 'obra_id', a.acao)),
          eq('fleet_obra_id', exigir(a.fleet_obra_id, 'fleet_obra_id', a.acao))
        ])
        return { ok: true }
      case 'sincronizar': {
        const pedido = pedirConfirmacao(a.confirmar, 'sincronizar a frota com a FleetHub', {
          empresa_id: empresa()
        })
        if (pedido) return pedido
        return fn('fleethub-sync', { acao: 'sincronizar', empresa_id: empresa() })
      }
      case 'status': {
        const [ult] = await ler('fleet_sync_execucao', {
          colunas:
            'iniciado_em, terminado_em, ok, mensagem, novos, atualizados, inativados, capacidades',
          filtros: [eq('empresa_id', empresa())],
          ordem: [{ coluna: 'iniciado_em', asc: false }],
          limite: 1
        })
        return { ultima_sincronizacao: ult ?? null }
      }
    }
  }
})

export const alertas = ferramenta({
  nome: 'alertas',
  modulo: 'acompanhamento',
  titulo: 'Alertas da obra',
  descricao:
    'Alertas automáticos (desvio de quantidade e de prazo, produtividade, sem foto, sem equipe, prazo de demanda do ' +
    'cliente). acao: listar (status aberto|' +
    'silenciado|resolvido; resolvido_automaticamente=true quando a condição sumiu) | silenciar (até uma data) | ' +
    'resolver | reabrir | recalcular (roda as regras agora; também roda de hora em hora). Silenciado ou resolvido ' +
    'à mão não volta a abrir com a mesma chave (tipo + tarefa/serviço/equipe + período).',
  entrada: {
    acao: z.enum(['listar', 'silenciar', 'resolver', 'reabrir', 'recalcular']),
    obra_id: OBRA,
    id: z.string().uuid().optional(),
    status: z.enum(['aberto', 'silenciado', 'resolvido']).optional(),
    ate: z.string().optional().describe('silenciar até (ISO)')
  },
  cobre: {
    tabelas: ['acompanhamento_alerta'],
    rpcs: ['acompanhamento_alertas_sincronizar'],
    funcoes: ['acompanhamento-alertas-recalcular']
  },
  async executar(a) {
    const id = () => exigir(a.id, 'id', a.acao)
    switch (a.acao) {
      case 'listar':
        return ler('acompanhamento_alerta', {
          filtros: [eq('obra_id', a.obra_id), ...(a.status ? [eq('status', a.status)] : [])],
          ordem: [{ coluna: 'criado_em', asc: false }]
        })
      case 'silenciar':
        return (
          await gravar(
            'acompanhamento_alerta',
            'update',
            { status: 'silenciado', silenciado_ate: exigir(a.ate, 'ate', a.acao) },
            [eq('id', id())]
          )
        )[0]
      case 'resolver':
        return (
          await gravar(
            'acompanhamento_alerta',
            'update',
            {
              status: 'resolvido',
              resolvido_em: new Date().toISOString(),
              resolvido_automaticamente: false
            },
            [eq('id', id())]
          )
        )[0]
      case 'reabrir':
        return (
          await gravar(
            'acompanhamento_alerta',
            'update',
            {
              status: 'aberto',
              silenciado_ate: null,
              resolvido_em: null,
              resolvido_automaticamente: false
            },
            [eq('id', id())]
          )
        )[0]
      case 'recalcular':
        return fn('acompanhamento-alertas-recalcular', { obra_id: a.obra_id })
    }
  }
})

/**
 * A posição da foto no eixo do local, pela estaca no padrão dele (a mesma leitura da tela). Área ou sem estaca: sem
 * posição. O banco confere de novo que o local é da obra e que a posição cabe nele.
 */
async function posicaoDaFoto(
  obraId: string,
  trechoId: string | null,
  estaca: string | null
): Promise<number | null> {
  if (!trechoId) {
    if (estaca?.trim()) throw new Error('Informe o local (trecho_id) para dizer a estaca da foto.')
    return null
  }
  const [t] = await ler<ObraTrecho>('obra_trecho', {
    colunas:
      'id, nome, tipo, comprimento_m, geometry_comprimento_m, unidade_espaco_padrao, unidade_custom_label, ' +
      'unidade_custom_divisor_m, marcador_valor_inicial, geometry_sentido',
    filtros: [eq('id', trechoId), eq('obra_id', obraId)]
  })
  if (!t) throw new Error('Local de outra obra.')
  if (t.tipo === 'area' || !estaca?.trim()) return null
  const ctx = ctxObraTrecho(t)
  const r = parseMarcador(estaca.trim(), ctx)
  if (r.metros == null) {
    const fim = comprimentoEfetivo(t)
    throw new Error(
      `Estaca "${estaca}" inválida ou fora do local ${t.nome} (${formatMarcadorCompacto(0, ctx)} a ` +
        `${fim > 0 ? formatMarcadorCompacto(fim, ctx) : '—'}).`
    )
  }
  return r.metros
}

export const fotos = ferramenta({
  nome: 'fotos',
  modulo: 'acompanhamento',
  titulo: 'Fotos da obra',
  descricao:
    'Relatório fotográfico. acao: listar (filtros de data, serviço, equipe, encarregado, local, produção, só com ' +
    'GPS; com links assinados de 1 h; cada foto traz o local: local_nome, local_km na unidade do local e ' +
    'local_unidade) | links (por ids) | enviar (JPEG em base64, ligado a uma produção ou avulso, com GPS opcional ' +
    'e o local: trecho_id e estaca no padrão do local, "388+200", "EST 125+10" ou só o número do marcador) | ' +
    'excluir. A foto de evidência das demandas do cliente fica fora da galeria (veja demandas.detalhe); a de ' +
    'correção aparece aqui.',
  entrada: {
    acao: z.enum(['listar', 'links', 'enviar', 'excluir']),
    obra_id: OBRA,
    data_de: DATA.optional(),
    data_ate: DATA.optional(),
    item_ids: z.array(z.string().uuid()).optional(),
    equipe_ids: z.array(z.string().uuid()).optional(),
    encarregado_ids: z.array(z.string().uuid()).optional(),
    trecho_ids: z.array(z.string().uuid()).optional(),
    producao_id: z.string().uuid().nullable().optional(),
    somente_geo: z.boolean().optional(),
    trecho_id: z.string().uuid().nullable().optional(),
    estaca: z.string().nullable().optional(),
    pagina: z.number().int().min(0).optional(),
    por_pagina: z.number().int().min(1).max(100).optional(),
    foto_ids: z.array(z.string().uuid()).optional(),
    arquivo_base64: z.string().optional(),
    lat: z.number().nullable().optional(),
    lng: z.number().nullable().optional(),
    capturada_em: z.string().nullable().optional(),
    largura: z.number().int().optional(),
    altura: z.number().int().optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['acompanhamento_foto'],
    funcoes: [
      'acompanhamento-fotos-listar',
      'acompanhamento-foto-signed-urls-batch',
      'acompanhamento-foto-delete'
    ]
  },
  async executar(a) {
    switch (a.acao) {
      case 'listar':
        return fn('acompanhamento-fotos-listar', {
          obra_id: a.obra_id,
          filtros: {
            data_de: a.data_de,
            data_ate: a.data_ate,
            item_ids: a.item_ids,
            equipe_ids: a.equipe_ids,
            encarregado_ids: a.encarregado_ids,
            trecho_ids: a.trecho_ids,
            producao_id: a.producao_id ?? undefined,
            somente_geo: a.somente_geo
          },
          page: a.pagina ?? 0,
          page_size: a.por_pagina ?? 30,
          with_urls: true,
          url_transform: { width: 1280, quality: 80, resize: 'contain' }
        })
      case 'links':
        return fn('acompanhamento-foto-signed-urls-batch', {
          foto_ids: exigir(a.foto_ids, 'foto_ids', a.acao)
        })
      case 'enviar': {
        const c = ctxAtual()
        const bytes = Buffer.from(
          exigir(a.arquivo_base64, 'arquivo_base64', a.acao).replace(/^data:[^,]*,/, ''),
          'base64'
        )
        if (bytes.length > 15 * 1024 * 1024) throw new Error('Foto acima de 15 MB.')
        const posicao = await posicaoDaFoto(a.obra_id, a.trecho_id ?? null, a.estaca ?? null)
        const [o] = await ler<{ empresa_id: string }>('obras', {
          colunas: 'empresa_id',
          filtros: [eq('id', a.obra_id)]
        })
        const key = `${o?.empresa_id ?? 'sem-empresa'}/${a.obra_id}/${a.producao_id ?? 'avulsa'}/${randomUUID()}.jpg`
        const up = await c.sb.storage
          .from('acompanhamento-fotos')
          .upload(key, bytes, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' })
        if (up.error) throw new Error(up.error.message)
        return (
          await gravar('acompanhamento_foto', 'insert', {
            obra_id: a.obra_id,
            producao_id: a.producao_id ?? null,
            lat: a.lat ?? null,
            lng: a.lng ?? null,
            captured_at: a.capturada_em ?? null,
            storage_bucket: 'acompanhamento-fotos',
            storage_key: key,
            mime: 'image/jpeg',
            size_bytes: bytes.length,
            width: a.largura ?? null,
            height: a.altura ?? null,
            // só com local: a foto sem local grava igual ao banco de antes da 0098
            ...(a.trecho_id ? { trecho_id: a.trecho_id, posicao_m: posicao } : {})
          })
        )[0]
      }
      case 'excluir': {
        const ids = exigir(a.foto_ids, 'foto_ids', a.acao)
        const pedido = pedirConfirmacao(a.confirmar, 'excluir fotos', { fotos: ids.length })
        if (pedido) return pedido
        return fn('acompanhamento-foto-delete', { foto_ids: ids })
      }
    }
  }
})
