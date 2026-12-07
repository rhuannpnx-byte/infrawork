import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ctxAtual, fn, rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { eq, gravar, ler, type Filtro } from '../lib/banco'
import {
  gerarRespostaDemandas,
  nomeDaResposta,
  type FotoResposta
} from '@/lib/xlsx/demandas/exportar'
import { itemParaResposta, type ItemParaResposta } from '@/features/conserva/demandas/resposta'

const OBRA = z.string().uuid().describe('id da obra')
const MOMENTO = z
  .string()
  .describe(
    'AAAA-MM-DD (prazo: até o fim do dia; chegada: do começo do dia, -03:00) ou data e hora ISO'
  )

const SITUACAO_ITEM = z.enum(['aberto', 'em_atendimento', 'atendido', 'cancelado'])
const DATA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'AAAA-MM-DD')

const TIPO = z.object({
  id: z
    .string()
    .uuid()
    .optional()
    .describe('sem id, o tipo com o mesmo nome é alterado (ou criado)'),
  nome: z.string().optional().describe('nome curto, único na obra (ex. "TRO")'),
  descricao: z.string().nullable().optional(),
  prazo_horas: z
    .number()
    .int()
    .min(1)
    .max(8760)
    .nullable()
    .optional()
    .describe('prazo padrão em horas, contado da chegada da demanda'),
  ordem: z.number().int().optional(),
  ativo: z.boolean().optional(),
  remover: z.boolean().optional().describe('exclui (tipo com demandas: desative)')
})

const FOTO = z.object({
  storage_key: z
    .string()
    .describe('arquivo já no bucket acompanhamento-fotos: <empresa>/<obra>/demanda/<uuid>.jpg'),
  mime: z.string().nullable().optional(),
  size_bytes: z.number().int().nullable().optional(),
  width: z.number().int().nullable().optional(),
  height: z.number().int().nullable().optional(),
  captured_at: z.string().nullable().optional(),
  obs: z.string().nullable().optional()
})

const ITEM = z.object({
  id: z.string().uuid().optional().describe('item a alterar (sem id, cria)'),
  remover: z
    .boolean()
    .optional()
    .describe('exclui o item (só sem atendimento; com atendimento, cancele)'),
  ordem: z.number().int().optional(),
  grupo: z
    .string()
    .nullable()
    .optional()
    .describe('a quem o pedido foi endereçado, como veio (a aba: "Equipe Roçada")'),
  equipe_id: z.string().uuid().nullable().optional(),
  frente_id: z.string().uuid().nullable().optional(),
  trecho_id: z.string().uuid().nullable().optional().describe('o local (rodovia) da obra'),
  lado: z.enum(['LD', 'CC', 'LE']).nullable().optional().describe('só se o local tem esse lado'),
  posicao_inicio_m: z.number().nullable().optional().describe('metros internos do local'),
  posicao_fim_m: z.number().nullable().optional(),
  km_inicial: z
    .number()
    .nullable()
    .optional()
    .describe('km na unidade do local, no lugar da posição: o banco converte pela numeração'),
  km_final: z.number().nullable().optional(),
  local_texto: z.string().nullable().optional().describe('a rodovia como veio ("BR 452")'),
  lado_texto: z
    .string()
    .nullable()
    .optional()
    .describe('o sentido como veio ("OESTE", "NÃO CONSTA")'),
  km_texto: z
    .string()
    .nullable()
    .optional()
    .describe('o km como veio (sem ele, sai do km_inicial/final)'),
  elemento: z.string().nullable().optional(),
  acao: z.string().nullable().optional(),
  detalhe: z
    .string()
    .nullable()
    .optional()
    .describe('o resto do pedido em texto (tipo, dimensão…)'),
  extras: z.record(z.string(), z.unknown()).nullable().optional(),
  prazo_em: MOMENTO.nullable().optional().describe('prazo próprio do item (sobrepõe o da demanda)'),
  situacao: SITUACAO_ITEM.optional(),
  obs_atendimento: z.string().nullable().optional(),
  evidencias: z.array(FOTO).optional().describe('fotos do pedido já no bucket'),
  correcoes: z
    .array(FOTO)
    .optional()
    .describe('fotos da resposta, quando o pedido já veio respondido')
})

const DEMANDA = z.object({
  id: z.string().uuid().optional().describe('demanda a alterar (sem id, cria)'),
  tipo_id: z.string().uuid().optional(),
  tipo: z.string().optional().describe('o nome curto do tipo, no lugar do tipo_id'),
  numero: z.string().optional().describe('número da demanda, único por tipo na obra'),
  descricao: z.string().nullable().optional(),
  origem: z.string().nullable().optional().describe('quem enviou'),
  recebida_em: MOMENTO.nullable().optional().describe('chegada (padrão: agora)'),
  prazo_em: MOMENTO.nullable().optional(),
  arquivo_nome: z.string().nullable().optional(),
  itens: z.array(ITEM).optional()
})

interface ItemVista {
  id: string
  demanda_id: string
  situacao: string
  [k: string]: unknown
}

/** Sobe a foto (JPEG em base64) para a pasta das demandas da obra. */
async function subirFoto(obraId: string, base64: string) {
  const c = ctxAtual()
  const bytes = Buffer.from(base64.replace(/^data:[^,]*,/, ''), 'base64')
  if (bytes.length > 15 * 1024 * 1024) throw new Error('Foto acima de 15 MB.')
  const [o] = await ler<{ empresa_id: string }>('obras', {
    colunas: 'id, empresa_id',
    filtros: [eq('id', obraId)]
  })
  if (!o) throw new Error('Obra não encontrada.')
  const key = `${o.empresa_id}/${obraId}/demanda/${randomUUID()}.jpg`
  const up = await c.sb.storage
    .from('acompanhamento-fotos')
    .upload(key, bytes, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' })
  if (up.error) throw new Error(up.error.message)
  return { storage_key: key, mime: 'image/jpeg', size_bytes: bytes.length }
}

/** Apaga os arquivos das fotos que ficaram sem item (de 100 em 100, pela Edge Function). */
async function apagarFotos(ids: string[]) {
  let removidas = 0
  for (let i = 0; i < ids.length; i += 100) {
    const r = await fn<{ removidas?: number }>('acompanhamento-foto-delete', {
      foto_ids: ids.slice(i, i + 100)
    })
    removidas += r.removidas ?? 0
  }
  return removidas
}

/** Em lotes de 100 (a lista de ids vai no endereço da consulta). */
async function emLotes<T>(ids: string[], f: (lote: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 100) out.push(...(await f(ids.slice(i, i + 100))))
  return out
}

type ItemDaResposta = ItemParaResposta & { id: string; demanda_id: string }

/** A planilha de resposta (layout do fiscal) das demandas escolhidas, em base64. */
async function respostaXlsx(
  obraId: string,
  o: {
    ids?: string[]
    de?: string
    ate?: string
    situacao?: string
    somentePendentes: boolean
    incluirFotos: boolean
  }
) {
  const daObra: Filtro[] = [eq('obra_id', obraId)]
  let ids = o.ids
  if (!ids) {
    const dems = await ler<{ id: string }>('vw_demanda_resumo', {
      colunas: 'id',
      filtros: [
        ...daObra,
        ...(o.de
          ? [{ coluna: 'recebida_em', op: 'gte' as const, valor: `${o.de}T00:00:00-03:00` }]
          : []),
        ...(o.ate
          ? [{ coluna: 'recebida_em', op: 'lte' as const, valor: `${o.ate}T23:59:59.999-03:00` }]
          : []),
        ...(o.situacao ? [eq('situacao', o.situacao)] : [])
      ],
      limite: 5000
    })
    ids = dems.map((d) => d.id)
  }
  if (!ids.length) throw new Error('Nenhuma demanda para a resposta.')
  const pendentes: Filtro[] = o.somentePendentes
    ? [{ coluna: 'situacao', op: 'in', valor: ['aberto', 'em_atendimento'] }]
    : []
  const itens = (
    await emLotes(ids, (lote) =>
      ler<ItemDaResposta>('vw_demanda_item', {
        filtros: [...daObra, { coluna: 'demanda_id', op: 'in', valor: lote }, ...pendentes],
        limite: 20_000
      })
    )
  ).sort(
    (a, b) =>
      a.tipo_nome.localeCompare(b.tipo_nome, 'pt-BR') ||
      a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }) ||
      a.ordem - b.ordem
  )
  if (!itens.length) throw new Error('Nenhum item para a resposta.')
  const locais = (
    await ler<{
      id: string
      unidade_espaco_padrao: 'km' | 'm' | 'estaca' | 'custom'
      unidade_custom_divisor_m: number | null
      marcador_valor_inicial: number | null
      geometry_sentido: 'natural' | 'invertido' | null
    }>('obra_trecho', {
      colunas:
        'id, unidade_espaco_padrao, unidade_custom_divisor_m, marcador_valor_inicial, geometry_sentido',
      filtros: daObra
    })
  ).map((l) => ({
    ...l,
    unidade_custom_divisor_m:
      l.unidade_custom_divisor_m == null ? null : Number(l.unidade_custom_divisor_m),
    marcador_valor_inicial: Number(l.marcador_valor_inicial ?? 0)
  }))
  const fotos = o.incluirFotos
    ? await emLotes(
        itens.map((i) => i.id),
        (lote) =>
          ler<{
            id: string
            demanda_item_id: string
            papel: string
            storage_key: string
            width: number | null
            height: number | null
          }>('acompanhamento_foto', {
            colunas: 'id, demanda_item_id, papel, storage_key, width, height',
            filtros: [
              { coluna: 'demanda_item_id', op: 'in', valor: lote },
              { coluna: 'excluida_em', op: 'is', valor: null }
            ],
            ordem: [{ coluna: 'created_at' }]
          })
      )
    : []
  const bytes = new Map<string, FotoResposta>()
  const sb = ctxAtual().sb
  for (const f of fotos) {
    const { data, error } = await sb.storage.from('acompanhamento-fotos').download(f.storage_key)
    if (error || !data) continue
    bytes.set(f.id, {
      dados: new Uint8Array(await data.arrayBuffer()),
      largura: f.width,
      altura: f.height
    })
  }
  const daFoto = (itemId: string, papel: string): FotoResposta[] =>
    fotos
      .filter((f) => f.demanda_item_id === itemId && f.papel === papel)
      .map((f) => bytes.get(f.id))
      .filter((x): x is FotoResposta => !!x)
  const [obra] = await ler<{ codigo: string }>('obras', {
    colunas: 'id, codigo',
    filtros: [eq('id', obraId)]
  })
  const buf = await gerarRespostaDemandas(
    itens.map((i) =>
      itemParaResposta(i, locais, {
        evidencias: daFoto(i.id, 'evidencia'),
        correcoes: daFoto(i.id, 'correcao')
      })
    )
  )
  // hoje no horário de Brasília (o nome do arquivo leva a data)
  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
  return {
    arquivo: nomeDaResposta(
      itens.map((i) => ({ tipo: i.tipo_nome, numero: i.numero })),
      obra?.codigo ?? 'obra',
      hoje
    ),
    demandas: new Set(itens.map((i) => i.demanda_id)).size,
    itens: itens.length,
    fotos: bytes.size,
    base64: Buffer.from(new Uint8Array(buf)).toString('base64')
  }
}

export const demandas = ferramenta({
  nome: 'demandas',
  modulo: 'acompanhamento',
  titulo: 'Demandas do cliente: pedidos com prazo e atendimento',
  descricao:
    'Pedidos formais do cliente com prazo (termo de ocorrência do fiscal, levantamento de pontos, pedido do centro ' +
    'de operação), por tipo de demanda da obra. acao: tipos | tipos_salvar (tipos: [{ nome, prazo_horas, ' +
    'descricao }]; sem id, o mesmo nome altera) | listar (as demandas com a situação derivada e os totais; filtros ' +
    'situacao aberta|em_atendimento|atendida|cancelada, tipo, numero, vencendo=true para vencidas e vencendo em 6 h) ' +
    '| itens (os itens da obra; filtros situacao_item, tipo, vencendo, demanda_id, equipe_id) | detalhe (id: a ' +
    'demanda, os itens, as fotos e os lançamentos ligados) | salvar (demanda: cria ou altera com os itens; item com ' +
    'id altera, sem id cria, remover=true exclui) | importar (lote já lido da planilha do cliente: { demandas, ' +
    'arquivo_nome, existentes recusar|ignorar }; sem confirmar devolve a prévia) | desfazer_importacao ' +
    '(importacao_id) | atender (item_id; situacao padrão atendido, obs, producao_id para ligar o lançamento, ' +
    'foto_base64 da correção) | reabrir (item_id) | foto (item_id, papel evidencia|correcao, arquivo_base64) | ' +
    'excluir (id da demanda) | resposta_xlsx (a planilha de resposta no layout do fiscal em base64: uma aba por ' +
    'grupo, as colunas do pedido, a foto de evidência e a de correção sobre as células, SITUAÇÃO e ATENDIDO EM; ' +
    'para id/ids das demandas ou as recebidas entre de e ate, com situacao e somente_pendentes). Posição: ' +
    'km_inicial/km_final na unidade do local (o banco converte) ou posicao_*_m. ' +
    'Prazo do item = o do item, senão o da demanda, senão chegada + prazo_horas do tipo; data sem hora vale até ' +
    '23:59:59 (-03:00).',
  entrada: {
    acao: z.enum([
      'tipos',
      'tipos_salvar',
      'listar',
      'itens',
      'detalhe',
      'salvar',
      'importar',
      'desfazer_importacao',
      'atender',
      'reabrir',
      'foto',
      'excluir',
      'resposta_xlsx'
    ]),
    obra_id: OBRA,
    id: z.string().uuid().optional().describe('detalhe, excluir e resposta_xlsx: a demanda'),
    ids: z.array(z.string().uuid()).optional().describe('resposta_xlsx: as demandas da resposta'),
    de: DATA.optional().describe('resposta_xlsx: recebidas a partir de (sem id/ids)'),
    ate: DATA.optional().describe('resposta_xlsx: recebidas até (sem id/ids)'),
    somente_pendentes: z
      .boolean()
      .optional()
      .describe('resposta_xlsx: só os itens abertos e em atendimento'),
    incluir_fotos: z
      .boolean()
      .optional()
      .describe('resposta_xlsx: embute as fotos de evidência e de correção (padrão true)'),
    tipos: z.array(TIPO).optional(),
    demanda: DEMANDA.optional().describe('salvar'),
    situacao: z
      .enum(['aberta', 'em_atendimento', 'atendida', 'cancelada'])
      .optional()
      .describe('listar e resposta_xlsx: situação da demanda'),
    situacao_item: SITUACAO_ITEM.optional().describe('itens: situação do item'),
    tipo: z.string().optional().describe('listar/itens: nome do tipo'),
    numero: z.string().optional().describe('listar: número da demanda'),
    vencendo: z
      .boolean()
      .optional()
      .describe('listar/itens: só o que está vencido ou vence nas próximas 6 h'),
    demanda_id: z.string().uuid().optional().describe('itens'),
    equipe_id: z.string().uuid().optional().describe('itens'),
    lote: z
      .object({
        arquivo_nome: z.string().optional(),
        existentes: z
          .enum(['recusar', 'ignorar'])
          .optional()
          .describe('a demanda que já existe na obra: recusa o lote (padrão) ou fica de fora'),
        demandas: z.array(DEMANDA.omit({ id: true }))
      })
      .optional()
      .describe('importar'),
    importacao_id: z.string().uuid().optional(),
    item_id: z.string().uuid().optional().describe('atender, reabrir e foto'),
    situacao_atendimento: SITUACAO_ITEM.optional().describe(
      'atender: padrão atendido; cancelado só o editor do Acompanhamento'
    ),
    obs: z.string().nullable().optional().describe('atender: observação do atendimento'),
    atendido_em: z.string().optional().describe('atender: quando foi feito (padrão agora)'),
    producao_id: z.string().uuid().optional().describe('atender: o lançamento feito para atender'),
    desvincular_producao_id: z.string().uuid().optional(),
    foto_base64: z.string().optional().describe('atender: foto de correção (JPEG em base64)'),
    papel: z.enum(['evidencia', 'correcao']).optional().describe('foto: padrão correcao'),
    arquivo_base64: z.string().optional().describe('foto: JPEG em base64'),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['obra_demanda_tipo', 'demanda', 'demanda_item'],
    rpcs: [
      'demanda_tipos_salvar',
      'demanda_salvar',
      'demandas_importar',
      'demandas_importacao_desfazer',
      'demanda_item_atender',
      'demanda_foto_registrar'
    ],
    funcoes: ['acompanhamento-foto-delete']
  },
  async executar(a) {
    const daObra: Filtro[] = [eq('obra_id', a.obra_id)]
    const itemId = () => exigir(a.item_id, 'item_id', a.acao)
    const vencendo: Filtro[] = a.vencendo
      ? [
          {
            coluna: 'prazo_efetivo',
            op: 'lt',
            valor: new Date(Date.now() + 6 * 3600 * 1000).toISOString()
          }
        ]
      : []
    switch (a.acao) {
      case 'tipos':
        return ler('obra_demanda_tipo', {
          filtros: daObra,
          ordem: [{ coluna: 'ordem' }, { coluna: 'nome' }]
        })
      case 'tipos_salvar': {
        const tipos = exigir(a.tipos, 'tipos', a.acao)
        return rpc('demanda_tipos_salvar', { _obra_id: a.obra_id, _tipos: tipos })
      }
      case 'listar':
        return ler('vw_demanda_resumo', {
          filtros: [
            ...daObra,
            ...(a.situacao ? [eq('situacao', a.situacao)] : []),
            ...(a.tipo
              ? [{ coluna: 'tipo_nome', op: 'ilike' as const, valor: a.tipo.trim() }]
              : []),
            ...(a.numero ? [eq('numero', a.numero.trim())] : []),
            ...(a.vencendo
              ? [{ coluna: 'situacao', op: 'in' as const, valor: ['aberta', 'em_atendimento'] }]
              : []),
            ...vencendo
          ],
          ordem: [{ coluna: 'prazo_efetivo' }, { coluna: 'numero' }],
          limite: 5000
        })
      case 'itens':
        return ler('vw_demanda_item', {
          filtros: [
            ...daObra,
            ...(a.situacao_item ? [eq('situacao', a.situacao_item)] : []),
            ...(a.tipo
              ? [{ coluna: 'tipo_nome', op: 'ilike' as const, valor: a.tipo.trim() }]
              : []),
            ...(a.demanda_id ? [eq('demanda_id', a.demanda_id)] : []),
            ...(a.equipe_id ? [eq('equipe_id', a.equipe_id)] : []),
            ...(a.vencendo
              ? [{ coluna: 'situacao', op: 'in' as const, valor: ['aberto', 'em_atendimento'] }]
              : []),
            ...vencendo
          ],
          ordem: [{ coluna: 'prazo_efetivo' }, { coluna: 'numero' }, { coluna: 'ordem' }],
          limite: 10_000
        })
      case 'detalhe': {
        const id = exigir(a.id, 'id', a.acao)
        const [dem] = await ler('vw_demanda_resumo', { filtros: [...daObra, eq('id', id)] })
        if (!dem) throw new Error('Demanda não encontrada nesta obra.')
        const itens = await ler<ItemVista>('vw_demanda_item', {
          filtros: [eq('demanda_id', id)],
          ordem: [{ coluna: 'ordem' }]
        })
        const ids = itens.map((i) => i.id)
        const [fotos, producoes] = ids.length
          ? await Promise.all([
              ler('acompanhamento_foto', {
                colunas: 'id, demanda_item_id, papel, storage_key, captured_at, enviado_por, obs',
                filtros: [
                  { coluna: 'demanda_item_id', op: 'in', valor: ids },
                  { coluna: 'excluida_em', op: 'is', valor: null }
                ],
                ordem: [{ coluna: 'created_at' }]
              }),
              ler('vw_acompanhamento_producao_enriquecida', {
                colunas:
                  'id, demanda_item_id, data, servico_nome, qtd, unidade, equipe_display_nome, trecho_nome, posicao_inicio_m, posicao_fim_m, lado',
                filtros: [{ coluna: 'demanda_item_id', op: 'in', valor: ids }],
                ordem: [{ coluna: 'data' }]
              })
            ])
          : [[], []]
        return { demanda: dem, itens, fotos, producoes }
      }
      case 'salvar': {
        const d = exigir(a.demanda, 'demanda', a.acao)
        const id = await rpc<string>('demanda_salvar', { _obra_id: a.obra_id, _dados: d })
        const [dem] = await ler('vw_demanda_resumo', { filtros: [eq('id', id)] })
        const itens = await ler('vw_demanda_item', {
          colunas:
            'id, ordem, elemento, acao, km_texto, trecho_nome, lado, posicao_inicio_m, posicao_fim_m, prazo_efetivo, prazo_origem, situacao',
          filtros: [eq('demanda_id', id)],
          ordem: [{ coluna: 'ordem' }]
        })
        return { id, demanda: dem, itens }
      }
      case 'importar': {
        const lote = exigir(a.lote, 'lote', a.acao)
        if (!lote.demandas.length) throw new Error('O lote não tem demandas.')
        const tipos = await ler<{ id: string; nome: string; ativo: boolean }>('obra_demanda_tipo', {
          colunas: 'id, nome, ativo',
          filtros: daObra
        })
        const nomeDoTipo = (d: { tipo_id?: string; tipo?: string }) =>
          d.tipo_id
            ? tipos.find((t) => t.id === d.tipo_id)
            : tipos.find((t) => t.nome.toLowerCase() === (d.tipo ?? '').trim().toLowerCase())
        const existentes = await ler<{ id: string; tipo_id: string; numero: string }>('demanda', {
          colunas: 'id, tipo_id, numero',
          filtros: daObra,
          limite: 100_000
        })
        const jaExiste = lote.demandas.filter((d) => {
          const t = nomeDoTipo(d)
          return (
            t && existentes.some((e) => e.tipo_id === t.id && e.numero === (d.numero ?? '').trim())
          )
        })
        const pedido = pedirConfirmacao(a.confirmar, 'importar demandas do cliente', {
          demandas: lote.demandas.length,
          itens: lote.demandas.reduce((s, d) => s + (d.itens?.length ?? 0), 0),
          fotos_de_evidencia: lote.demandas.reduce(
            (s, d) => s + (d.itens ?? []).reduce((x, i) => x + (i.evidencias?.length ?? 0), 0),
            0
          ),
          tipos_nao_cadastrados: [
            ...new Set(lote.demandas.filter((d) => !nomeDoTipo(d)).map((d) => d.tipo ?? d.tipo_id))
          ],
          ja_existem: jaExiste.map((d) => `${nomeDoTipo(d)?.nome} ${d.numero}`),
          com_existentes: lote.existentes ?? 'recusar',
          por_demanda: lote.demandas.slice(0, 200).map((d) => ({
            tipo: nomeDoTipo(d)?.nome ?? d.tipo ?? d.tipo_id,
            numero: d.numero,
            prazo_em: d.prazo_em ?? null,
            itens: d.itens?.length ?? 0
          }))
        })
        if (pedido) return pedido
        return rpc('demandas_importar', { _obra_id: a.obra_id, _lote: lote })
      }
      case 'desfazer_importacao': {
        const imp = exigir(a.importacao_id, 'importacao_id', a.acao)
        const dems = await ler<{
          id: string
          numero: string
          tipo_nome: string
          itens_total: number
        }>('vw_demanda_resumo', {
          colunas: 'id, numero, tipo_nome, itens_total, itens_atendidos',
          filtros: [...daObra, eq('importacao_id', imp)]
        })
        const pedido = pedirConfirmacao(a.confirmar, 'desfazer a importação de demandas', {
          demandas: dems.map((d) => `${d.tipo_nome} ${d.numero}`),
          itens: dems.reduce((s, d) => s + Number(d.itens_total), 0),
          aviso:
            'As fotos dos itens também são apagadas. Item atendido ou alterado depois da importação impede desfazer.'
        })
        if (pedido) return pedido
        const r = await rpc<{ demandas: number; itens: number; fotos: string[] }>(
          'demandas_importacao_desfazer',
          { _obra_id: a.obra_id, _importacao_id: imp }
        )
        const fotos_apagadas = r.fotos.length ? await apagarFotos(r.fotos) : 0
        return { ...r, fotos_apagadas }
      }
      case 'atender': {
        const fotos = a.foto_base64 ? [await subirFoto(a.obra_id, a.foto_base64)] : undefined
        const dados = {
          ...(a.situacao_atendimento ? { situacao: a.situacao_atendimento } : {}),
          ...(a.obs !== undefined ? { obs: a.obs } : {}),
          ...(a.atendido_em ? { atendido_em: a.atendido_em } : {}),
          ...(a.producao_id ? { producao_id: a.producao_id } : {}),
          ...(a.desvincular_producao_id
            ? { desvincular_producao_id: a.desvincular_producao_id }
            : {}),
          ...(fotos ? { fotos } : {})
        }
        return rpc('demanda_item_atender', { _item_id: itemId(), _dados: dados })
      }
      case 'reabrir':
        return rpc('demanda_item_atender', {
          _item_id: itemId(),
          _dados: { situacao: 'aberto', ...(a.obs !== undefined ? { obs: a.obs } : {}) }
        })
      case 'foto': {
        const arq = await subirFoto(a.obra_id, exigir(a.arquivo_base64, 'arquivo_base64', a.acao))
        return rpc('demanda_foto_registrar', {
          _item_id: itemId(),
          _dados: { ...arq, papel: a.papel ?? 'correcao' }
        })
      }
      case 'excluir': {
        const id = exigir(a.id, 'id', a.acao)
        const [dem] = await ler<{
          tipo_nome: string
          numero: string
          itens_total: number
          itens_atendidos: number
        }>('vw_demanda_resumo', { filtros: [...daObra, eq('id', id)] })
        if (!dem) throw new Error('Demanda não encontrada nesta obra.')
        const itens = await ler<{ id: string }>('demanda_item', {
          colunas: 'id',
          filtros: [eq('demanda_id', id)]
        })
        const ids = itens.map((i) => i.id)
        const fotos = ids.length
          ? await ler<{ id: string }>('acompanhamento_foto', {
              colunas: 'id',
              filtros: [
                { coluna: 'demanda_item_id', op: 'in', valor: ids },
                { coluna: 'excluida_em', op: 'is', valor: null }
              ]
            })
          : []
        const producoes = ids.length
          ? await ler<{ id: string }>('vw_acompanhamento_producao_enriquecida', {
              colunas: 'id',
              filtros: [{ coluna: 'demanda_item_id', op: 'in', valor: ids }]
            })
          : []
        const pedido = pedirConfirmacao(a.confirmar, 'excluir demanda', {
          demanda: `${dem.tipo_nome} ${dem.numero}`,
          itens: Number(dem.itens_total),
          atendidos: Number(dem.itens_atendidos),
          fotos_apagadas: fotos.length,
          lancamentos_que_ficam_sem_demanda: producoes.length
        })
        if (pedido) return pedido
        await gravar('demanda', 'delete', null, [eq('id', id), ...daObra])
        const fotos_apagadas = fotos.length ? await apagarFotos(fotos.map((f) => f.id)) : 0
        return { excluida: id, fotos_apagadas }
      }
      case 'resposta_xlsx':
        return respostaXlsx(a.obra_id, {
          ids: a.ids ?? (a.id ? [a.id] : undefined),
          de: a.de,
          ate: a.ate,
          situacao: a.situacao,
          somentePendentes: a.somente_pendentes ?? false,
          incluirFotos: a.incluir_fotos ?? true
        })
    }
  }
})
