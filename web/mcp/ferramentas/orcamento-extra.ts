import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ctxAtual, rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { eq, gravar, ler } from '../lib/banco'
import { ARQUIVO, abrirPlanilha, blobBase64, resumoParse } from '../lib/planilha'
import {
  custoDoInsumo,
  custoPorMes,
  estruturaDaGrade,
  subtotalDoGrupo,
  totalDaGrade,
  type GradeIndireto
} from '@/lib/indireto/grade'
import { ancoraDoPlano, planoDosMeses, type PlanoDosMeses } from '@/lib/indireto/meses'
import { descreverRegra } from '@/lib/indireto/efetivo'
import {
  exportarGradeIndireto,
  gradeIndiretoParaEnvio,
  parseGradeIndireto,
  type ContextoGradeIndireto
} from '@/lib/xlsx/templates/indireto-grade'
import { marcarVinculo, servicosComIndireto } from '../lib/indireto-planilha'
import {
  aliquotasDaTaxa,
  componentesDaTaxa,
  erroDosComponentes,
  type ComponenteTaxa,
  type TaxaParaConta
} from '@/lib/orcamento/taxas'

const OBRA = z.string().uuid().describe('id da obra')

function patchDe<T extends Record<string, unknown>>(a: T, campos: (keyof T)[]) {
  const p: Record<string, unknown> = {}
  for (const k of campos) if (a[k] !== undefined) p[k as string] = a[k]
  return p
}

interface ItemIndireto {
  id: string
  obra_id: string
  codigo: string
  descricao: string
  modo: 'valor' | 'analitico'
  meses: number | null
  grade_rev: number
  valor_total: number
}
interface RespostaModo {
  ok: boolean
  motivo?: string
  insumos?: number
  modo: string
  meses: number | null
  rev: number
  valor_total: number
}
interface RespostaGrade {
  ok: boolean
  motivo?: string
  rev: number
}

async function lerItemIndireto(id: string): Promise<ItemIndireto> {
  const [item] = await ler<ItemIndireto>('indireto_item', {
    colunas: 'id, obra_id, codigo, descricao, modo, meses, grade_rev, valor_total',
    filtros: [eq('id', id)]
  })
  if (!item) throw new Error('Custo indireto não encontrado.')
  return item
}

/** Item analítico e a grade dele (a planilha só existe para a composição mês a mês). */
async function lerGradeAnalitica(
  id: string
): Promise<{ item: ItemIndireto; grade: GradeIndireto }> {
  const item = await lerItemIndireto(id)
  if (item.modo !== 'analitico')
    throw new Error(
      'Item de valor fechado: não tem composição mês a mês. Use definir_modo com modo "analitico" antes.'
    )
  const grade = await rpc<GradeIndireto | null>('indireto_analitico_json', {
    _indireto_id: item.id
  })
  return { item, grade: grade ?? { meses: item.meses ?? 1, insumos: [] } }
}

/** Mês do calendário do Mês 1: o do início do plano em edição (sem ele, da linha de base de referência). */
async function ancoraDaObra(obraId: string) {
  const planos = await ler<PlanoDosMeses>('planejamento', {
    colunas: 'id, is_baseline, vigente, vigente_em, created_at, data_referencia_inicio',
    filtros: [eq('obra_id', obraId)]
  })
  return ancoraDoPlano(planoDosMeses(planos))
}

async function ctxPlanilha(obraId: string) {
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

const nomeArquivoGrade = (codigo: string): string =>
  `indireto-${codigo.replace(/[^\w.-]+/g, '_')}-mes-a-mes.xlsx`

export const indiretos = ferramenta({
  nome: 'indiretos',
  modulo: 'orcamento',
  titulo: 'Custos indiretos',
  descricao:
    'Itens de custo indireto da obra (mobilização, desmobilização, administração local, outros). Só entra no ' +
    'custo e no lucro da obra o item ligado a um serviço da planilha (agrupador com indireto_id); o item sem ' +
    'ligação é só cadastro e não entra no lucro. listar devolve a regra, os itens (cada um com ' +
    'ligado_a_planilha, entra_no_lucro, servicos_da_planilha, custo_na_planilha e valor_na_obra) e os totais ' +
    'ligado_a_planilha e sem_ligacao_fora_do_lucro; para lucro e margem use orcamento_resumo. Cada item tem ' +
    'um modo. Valor fechado (modo "valor", padrão): valor_total é informado; no cronograma é o valor por período ' +
    'do indireto contínuo e o total do pontual e do parcelado. Composição mês a mês (modo "analitico"): grupos ' +
    'e subgrupos (um nível, ex.: "Mão de obra indireta" › "Topografia") com linhas; cada linha é do cadastro de ' +
    'recursos (recurso_id, ao preço vigente; o mesmo recurso pode estar em vários grupos) ou avulsa (descricao, ' +
    'unidade e preco próprios: aluguel, água, refeição), com a quantidade de cada mês da obra (Mês 1 = mês do ' +
    'início do plano); o valor_total é calculado pelo banco (soma dos meses, cada mês = Σ quantidade × preço, em ' +
    'centavos) e não se informa. acao: listar | salvar (cria sem id, edita com id; modo "analitico" na criação já ' +
    'nasce com a grade vazia) | excluir | grade (lê a composição na ordem da planilha: grupos com número e ' +
    'subtotal, linhas com insumo_id, grupo_id, preço, quantidade por mês e custo, custo de cada mês, total e a ' +
    'versão rev) | grade_salvar (envie o rev lido; grupos cria/renomeia/reordena pelo id e remover leva o grupo ' +
    'com subgrupos e linhas; cada linha pelo insumo_id (gere um uuid para linha nova), com recurso_id/recurso ou ' +
    'descricao+unidade+preco, e grupo_id (ou grupo/subgrupo pelo nome, criado se não existe); modo_grade ' +
    '"mesclar" muda só o que foi enviado, quantidade 0 apaga a célula e remover tira a linha; "substituir" troca ' +
    'a grade inteira e pede confirmar; criar_recursos cria no cadastro o recurso que faltar; meses muda o tamanho ' +
    'da grade) | definir_modo (modo valor ou analitico: virar analitico zera o total até a grade ser preenchida; ' +
    'voltar a valor mantém o total como valor fechado, apaga a composição e pede confirmar; recusado se o item tem ' +
    'tarefa no plano em edição) | modelo (a planilha .xlsx da grade em base64, no formato da planilha de ' +
    'planejamento: linhas de título dos grupos com subtotal e colunas Item, Descrição, Origem, Código do recurso, ' +
    'Grupo do recurso, Und, Quant., Preço unitário, Total e Mês 1..N com o mês do calendário; já vem com a grade ' +
    'atual, então serve também de exportação) | importar (lê em arquivo_base64 ou url o modelo, o modelo anterior ' +
    'sem grupos ou a aba do indireto de uma planilha de planejamento (ITEM, DESCRIÇÃO, UND, QUANT., VALOR ' +
    'UNITÁRIO, TOTAL e os meses em data: título com total = grupo, sem total = subgrupo, a distribuição em fração ' +
    'reparte o total, o 1º mês com valor vira o Mês 1, taxa de administração, impostos e fundo de reserva ficam ' +
    'de fora); a 1ª chamada devolve a prévia com erros por linha, os grupos e o que entra e sai, e só grava com ' +
    'confirmar; modo_grade padrão "substituir" (a grade fica igual ao arquivo; recusado se houver linha com erro) ' +
    'ou "mesclar"; criar_recursos cria o recurso que faltar com o grupo, a unidade e o preço da planilha; na ' +
    'planilha de planejamento as linhas entram avulsas com o valor da planilha, e ligar_cadastro liga ao recurso ' +
    'a mão de obra e o equipamento que têm o mesmo nome no cadastro (preço do cadastro); a linha do grupo de mão ' +
    'de obra lida como pessoas entra com conta_efetivo) | efetivo | efetivo_atualizar | efetivo_marcar. Linha ' +
    'calculada pelo efetivo do mês: regra "refeicao" (quantidade = pessoas que comem na obra × dias_mes × ' +
    'percentual/100; padrão 26 dias e 100%; jantar costuma ser 80%) ou "por_unidade" (quantidade = ↑(pessoas × ' +
    'percentual/100 ÷ pessoas_por_unidade), nunca abaixo de minimo nos meses com gente; padrão 10 por unidade, ' +
    '100%, mínimo 0: alojamento, ônibus, EPI, uniforme, exames). Efetivo do mês = média de pessoas do mês: os ' +
    'diretos (mão de obra das equipes do plano em edição, sem ele a linha de base, gravada quando o plano é ' +
    'calculado) mais os indiretos (linhas sem regra que contam no efetivo das composições mês a mês da obra: por ' +
    'padrão as do cadastro de mão de obra; conta_efetivo true/false força; em horas, ÷ 220). Em grade_salvar, ' +
    'regra + regra_param põem a regra (a linha não recebe qtd: o banco calcula com o efetivo que o item já usa ou, ' +
    'na primeira, o de agora) e regra null volta a digitar (as quantidades ficam). Quando o efetivo muda (plano ' +
    'recalculado, linha de pessoas alterada), as linhas calculadas NÃO mudam sozinhas: efetivo mostra mudou=true ' +
    'e efetivo_atualizar (com rev, pede confirmar) refaz todas e muda o custo. efetivo devolve o plano, o efetivo ' +
    'de cada mês (diretos, indiretos, todos, comem), o efetivo usado, as funções diretas e as linhas de pessoas; ' +
    'efetivo_marcar grava come_na_obra das funções (recursos: [{id, come_na_obra}], vale para a obra) e ' +
    'conta_efetivo/come_na_obra das linhas (linhas: [{insumo_id, conta_efetivo, come_na_obra}]). Para o indireto ' +
    'entrar no orçamento, crie um agrupador com indireto_id (o item analítico aceita um só, e o custo dele é o ' +
    'total da composição).',
  entrada: {
    acao: z.enum([
      'listar',
      'salvar',
      'excluir',
      'grade',
      'grade_salvar',
      'definir_modo',
      'modelo',
      'importar',
      'efetivo',
      'efetivo_atualizar',
      'efetivo_marcar'
    ]),
    obra_id: OBRA.optional(),
    id: z.string().uuid().optional().describe('item de indireto'),
    parent_id: z.string().uuid().nullable().optional(),
    codigo: z.string().optional(),
    descricao: z.string().optional(),
    tipo: z.enum(['mobilizacao', 'desmob', 'admin_local', 'outros']).optional(),
    valor_total: z.number().optional().describe('só no modo valor'),
    distribuicao_perc: z.number().optional(),
    ordem: z.number().int().optional(),
    modo: z
      .enum(['valor', 'analitico'])
      .optional()
      .describe('salvar (só na criação) e definir_modo: valor fechado ou composição mês a mês'),
    meses: z
      .number()
      .int()
      .min(1)
      .max(120)
      .optional()
      .describe('meses da grade (sem informar, os meses do plano; sem plano, 12)'),
    rev: z
      .number()
      .int()
      .optional()
      .describe('grade_salvar e efetivo_atualizar: versão devolvida por grade'),
    modo_grade: z
      .enum(['mesclar', 'substituir'])
      .optional()
      .describe('grade_salvar: padrão mesclar; importar: padrão substituir'),
    criar_recursos: z.boolean().optional(),
    ligar_cadastro: z
      .boolean()
      .optional()
      .describe(
        'importar a planilha de planejamento: mão de obra e equipamento com o mesmo nome no cadastro entram ao preço do cadastro'
      ),
    grupos: z
      .array(
        z.object({
          id: z.string().uuid().describe('gere um uuid para grupo novo'),
          parent_id: z.string().uuid().nullable().optional().describe('subgrupo: o grupo de cima'),
          nome: z.string().optional(),
          ordem: z.number().int().optional(),
          remover: z.boolean().optional().describe('leva os subgrupos e as linhas do grupo')
        })
      )
      .optional()
      .describe('grade_salvar: grupos e subgrupos (um nível)'),
    insumos: z
      .array(
        z.object({
          insumo_id: z
            .string()
            .uuid()
            .optional()
            .describe('a linha (de grade); gere um uuid para linha nova'),
          recurso_id: z.string().uuid().optional().describe('linha do cadastro'),
          recurso: z
            .object({
              grupo: z.enum(['MO', 'MVE', 'COMBUSTIVEL', 'MATERIAL', 'ADM']).optional(),
              codigo: z.string().optional(),
              nome: z.string().optional(),
              unidade: z.string().optional(),
              preco: z.number().optional()
            })
            .optional()
            .describe('sem recurso_id: acha pelo código ou pelo nome; com criar_recursos, cria'),
          descricao: z.string().optional().describe('linha avulsa: a descrição'),
          unidade: z.string().optional().describe('linha avulsa: a unidade (mês, vb, un, L…)'),
          preco: z.number().nullable().optional().describe('linha avulsa: o preço unitário'),
          grupo_id: z
            .string()
            .uuid()
            .nullable()
            .optional()
            .describe('grupo da linha; null = sem grupo'),
          grupo: z
            .string()
            .nullable()
            .optional()
            .describe('ou o grupo pelo nome (criado se não existe)'),
          subgrupo: z.string().nullable().optional().describe('com grupo: o subgrupo pelo nome'),
          ordem: z.number().int().optional(),
          observacao: z.string().nullable().optional(),
          qtd: z
            .record(z.string(), z.number().nullable())
            .optional()
            .describe('quantidade por mês, na unidade da linha (até 6 casas): {"1": 2, "3": 1.5}'),
          regra: z
            .enum(['refeicao', 'por_unidade'])
            .nullable()
            .optional()
            .describe('linha calculada pelo efetivo (sem qtd); null volta a digitar'),
          regra_param: z
            .object({
              dias_mes: z
                .number()
                .optional()
                .describe('refeicao: dias por mês (1 a 31, padrão 26)'),
              percentual: z
                .number()
                .optional()
                .describe('% do efetivo (0 a 1000, padrão 100; jantar 80)'),
              pessoas_por_unidade: z
                .number()
                .optional()
                .describe('por_unidade: pessoas por unidade (padrão 10)'),
              minimo: z
                .number()
                .int()
                .optional()
                .describe('por_unidade: mínimo de unidades nos meses com gente (padrão 0)')
            })
            .nullable()
            .optional(),
          conta_efetivo: z
            .boolean()
            .nullable()
            .optional()
            .describe(
              'a linha é de pessoas e soma no efetivo; null = automático (cadastro de mão de obra)'
            ),
          come_na_obra: z.boolean().optional().describe('false = fora da conta da refeição'),
          remover: z.boolean().optional()
        })
      )
      .optional(),
    recursos: z
      .array(z.object({ id: z.string().uuid(), come_na_obra: z.boolean() }))
      .optional()
      .describe(
        'efetivo_marcar: funções de mão de obra (recursos da obra) que comem ou não na obra'
      ),
    linhas: z
      .array(
        z.object({
          insumo_id: z.string().uuid(),
          conta_efetivo: z.boolean().nullable().optional(),
          come_na_obra: z.boolean().optional()
        })
      )
      .optional()
      .describe('efetivo_marcar: linhas das composições mês a mês da obra'),
    ...ARQUIVO,
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: [
      'indireto_item',
      'indireto_grupo',
      'indireto_insumo',
      'indireto_insumo_mes',
      'item_orcamentario'
    ],
    rpcs: [
      'indireto_analitico_json',
      'indireto_grade_salvar',
      'indireto_definir_modo',
      'indireto_efetivo_json',
      'indireto_efetivo_aplicar',
      'indireto_efetivo_marcar'
    ]
  },
  async executar(a) {
    if (a.acao === 'listar') {
      const obra = exigir(a.obra_id, 'obra_id', a.acao)
      const [itens, servicos] = await Promise.all([
        ler<ItemIndireto & { distribuicao_perc: number | null }>('indireto_item', {
          filtros: [eq('obra_id', obra)],
          ordem: [{ coluna: 'codigo' }]
        }),
        servicosComIndireto(obra)
      ])
      return marcarVinculo(itens, servicos)
    }
    if (a.acao === 'excluir') {
      const id = exigir(a.id, 'id', a.acao)
      const pedido = pedirConfirmacao(a.confirmar, 'excluir indireto', { id })
      if (pedido) return pedido
      await gravar('indireto_item', 'delete', null, [eq('id', id)])
      return { excluido: id }
    }
    if (a.acao === 'grade') {
      const item = await lerItemIndireto(exigir(a.id, 'id', a.acao))
      if (item.modo !== 'analitico')
        return {
          ...item,
          aviso:
            'Item de valor fechado: não tem composição. Para planejar mês a mês, use definir_modo com modo "analitico".'
        }
      const grade = await rpc<GradeIndireto | null>('indireto_analitico_json', {
        _indireto_id: item.id
      })
      if (!grade) throw new Error('Composição do indireto não encontrada.')
      const estrutura = estruturaDaGrade(grade)
      return {
        id: item.id,
        codigo: item.codigo,
        descricao: item.descricao,
        modo: item.modo,
        meses: grade.meses,
        rev: item.grade_rev,
        valor_total: item.valor_total,
        grupos: estrutura.flatMap((l) =>
          l.tipo === 'grupo'
            ? [
                {
                  ...l.grupo,
                  numero: l.numero,
                  subtotal: subtotalDoGrupo(grade, l.grupo.id).total
                }
              ]
            : []
        ),
        insumos: estrutura.flatMap((l) =>
          l.tipo === 'insumo'
            ? [
                {
                  numero: l.numero,
                  ...l.insumo,
                  ...(l.insumo.regra
                    ? { conta: descreverRegra(l.insumo.regra, l.insumo.regra_param) }
                    : {}),
                  custo: custoDoInsumo(l.insumo, grade.meses)
                }
              ]
            : []
        ),
        custo_por_mes: custoPorMes(grade).map((custo, i) => ({ mes: i + 1, custo })),
        total: totalDaGrade(grade)
      }
    }
    if (a.acao === 'grade_salvar') {
      const id = exigir(a.id, 'id', a.acao)
      const substituir = a.modo_grade === 'substituir'
      const dados = {
        rev: exigir(a.rev, 'rev', a.acao),
        meses: a.meses,
        modo: a.modo_grade ?? 'mesclar',
        criar_recursos: a.criar_recursos ?? false,
        ...(a.grupos ? { grupos: a.grupos } : {}),
        insumos: substituir ? exigir(a.insumos, 'insumos', a.acao) : (a.insumos ?? [])
      }
      if (substituir) {
        const atual = await rpc<GradeIndireto | null>('indireto_analitico_json', {
          _indireto_id: id
        })
        if (atual && atual.insumos.length > 0) {
          const pedido = pedirConfirmacao(a.confirmar, 'substituir a grade inteira do indireto', {
            id,
            grupos_na_grade: atual.grupos?.length ?? 0,
            insumos_na_grade: atual.insumos.length,
            insumos_enviados: dados.insumos.length,
            total_atual: totalDaGrade(atual)
          })
          if (pedido) return pedido
        }
      }
      const r = await rpc<RespostaGrade>('indireto_grade_salvar', {
        _indireto_id: id,
        _dados: dados
      })
      if (!r.ok && r.motivo === 'desatualizado')
        return {
          ...r,
          instrucao:
            'A grade mudou depois da leitura e nada foi gravado. Leia de novo (acao "grade") e reenvie com o rev atual.'
        }
      return r
    }
    if (a.acao === 'modelo') {
      const { item, grade } = await lerGradeAnalitica(exigir(a.id, 'id', a.acao))
      const ancora = await ancoraDaObra(item.obra_id)
      return {
        arquivo: nomeArquivoGrade(item.codigo),
        meses: grade.meses,
        grupos: grade.grupos?.length ?? 0,
        insumos: grade.insumos.length,
        base64: await blobBase64(
          exportarGradeIndireto(await ctxPlanilha(item.obra_id), grade, ancora, item)
        )
      }
    }
    if (a.acao === 'importar') {
      const id = exigir(a.id, 'id', a.acao)
      const { item, grade } = await lerGradeAnalitica(id)
      const wb = await abrirPlanilha(a)
      if (!wb)
        throw new Error(
          'Envie a planilha em arquivo_base64 ou url (peça o modelo com acao "modelo").'
        )
      const recursos = await ler<ContextoGradeIndireto['recursos'][number]>(
        'vw_recurso_com_preco',
        {
          colunas: 'id, codigo, grupo, nome, unidade, preco_vigente',
          filtros: [eq('obra_id', item.obra_id)]
        }
      )
      const p = parseGradeIndireto(wb, { meses: grade.meses, recursos, grade })
      const substituir = (a.modo_grade ?? 'substituir') === 'substituir'
      const criar = a.criar_recursos ?? false
      const ligar = a.ligar_cadastro ?? false
      const novo = (r: (typeof p.rows)[number]): boolean =>
        r.data.tipo === 'linha' && !r.data.avulsa && !r.data.recurso_id
      const validas = p.rows.filter((r) => r.acao !== 'erro')
      const enviar = validas.filter(
        (r) => r.data.tipo === 'grupo' || (r.motivo !== 'linha zerada' && (!novo(r) || criar))
      )
      const linhas = enviar.filter((r) => r.data.tipo === 'linha')
      const novos = validas.filter(novo)
      const meses = Math.max(grade.meses, p.meses)
      const envio = gradeIndiretoParaEnvio(enviar, meses, grade, {
        ligarCadastro: ligar,
        novoId: randomUUID
      })
      const nome = (x: { codigo: string | null; nome: string }) =>
        x.codigo ? `${x.codigo} ${x.nome}` : x.nome
      const sugeridos = validas.filter((r) => r.data.avulsa && r.data.sugerido)
      const previa = {
        ...resumoParse(p),
        formato: p.formato,
        meses_da_grade: grade.meses,
        meses_depois: meses,
        modo_grade: substituir ? 'substituir' : 'mesclar',
        grupos: envio.grupos.map((g) => (g.parent_id ? `  ${g.nome}` : g.nome)),
        linhas_que_entram: linhas.length,
        linhas_zeradas_ignoradas: validas.filter((r) => r.motivo === 'linha zerada').length,
        recursos_novos: novos.map((r) => r.data.descricao),
        recursos_novos_ignorados: criar ? 0 : novos.length,
        ligaveis_ao_cadastro: sugeridos.map(
          (r) => `${r.data.descricao} → ${r.data.sugerido!.rotulo}`
        ),
        ligar_cadastro: ligar,
        linhas_que_saem: substituir ? envio.ficamDeFora.map(nome) : [],
        total_atual: totalDaGrade(grade)
      }
      const comErro =
        p.rows.some((r) => r.acao === 'erro') || p.errosGerais.some((e) => e.nivel === 'erro')
      if (substituir && comErro)
        return {
          ...previa,
          recusado:
            'O arquivo tem linhas com erro: para substituir a grade inteira, corrija o arquivo (senão as linhas com erro sairiam da grade), ou use modo_grade "mesclar" para gravar só as linhas válidas.'
        }
      if (linhas.length === 0)
        return {
          ...previa,
          recusado:
            'Nenhuma linha para gravar: corrija o arquivo ou use criar_recursos para os recursos que não estão no cadastro.'
        }
      const pedido = pedirConfirmacao(a.confirmar, 'importar a grade do indireto', previa)
      if (pedido) return pedido
      const r = await rpc<RespostaGrade>('indireto_grade_salvar', {
        _indireto_id: id,
        _dados: {
          rev: item.grade_rev,
          ...(meses > grade.meses ? { meses } : {}),
          modo: substituir ? 'substituir' : 'mesclar',
          criar_recursos: criar,
          grupos: envio.grupos,
          insumos: envio.insumos
        }
      })
      if (!r.ok && r.motivo === 'desatualizado')
        return {
          ...r,
          instrucao:
            'A grade mudou depois da leitura e nada foi gravado. Chame importar de novo (a prévia é refeita sobre a grade atual).'
        }
      return r
    }
    if (a.acao === 'efetivo') {
      const r = await rpc<Record<string, unknown>>('indireto_efetivo_json', {
        _indireto_id: exigir(a.id, 'id', a.acao)
      })
      return {
        ...r,
        ...(r.mudou
          ? {
              aviso:
                'O efetivo mudou desde a última conta das linhas calculadas: use efetivo_atualizar para refazê-las (muda o custo).'
            }
          : {})
      }
    }
    if (a.acao === 'efetivo_atualizar') {
      const id = exigir(a.id, 'id', a.acao)
      const item = await lerItemIndireto(id)
      const ef = await rpc<{ mudou: boolean; tem_regras: boolean }>('indireto_efetivo_json', {
        _indireto_id: id
      })
      const pedido = pedirConfirmacao(
        a.confirmar,
        'refazer as linhas calculadas pelo efetivo com o efetivo de agora',
        { id, total_atual: item.valor_total, efetivo_mudou: ef.mudou, tem_regras: ef.tem_regras }
      )
      if (pedido) return pedido
      const r = await rpc<{ ok: boolean; motivo?: string }>('indireto_efetivo_aplicar', {
        _indireto_id: id,
        _rev: a.rev ?? item.grade_rev
      })
      if (!r.ok && r.motivo === 'desatualizado')
        return {
          ...r,
          instrucao:
            'A grade mudou depois da leitura e nada foi gravado. Leia de novo (acao "grade") e reenvie com o rev atual.'
        }
      return r
    }
    if (a.acao === 'efetivo_marcar') {
      const obra = exigir(a.obra_id, 'obra_id', a.acao)
      if (!a.recursos?.length && !a.linhas?.length)
        throw new Error('Envie recursos (come_na_obra) ou linhas (conta_efetivo, come_na_obra).')
      return await rpc('indireto_efetivo_marcar', {
        _obra_id: obra,
        _dados: { recursos: a.recursos ?? [], linhas: a.linhas ?? [] }
      })
    }
    if (a.acao === 'definir_modo') {
      const id = exigir(a.id, 'id', a.acao)
      const modo = exigir(a.modo, 'modo', a.acao)
      const r = await rpc<RespostaModo>('indireto_definir_modo', {
        _indireto_id: id,
        _modo: modo,
        _meses: a.meses ?? null,
        _apagar_composicao: modo === 'valor' && a.confirmar === true
      })
      if (!r.ok && r.motivo === 'apagar_composicao')
        return pedirConfirmacao(
          undefined,
          'voltar o indireto a valor fechado (apaga a composição mês a mês)',
          { id, insumos_apagados: r.insumos, valor_que_fica: r.valor_total }
        )
      return r
    }
    if (a.id) {
      if (a.modo !== undefined)
        throw new Error('O modo de um indireto que já existe muda pela ação "definir_modo".')
      return (
        await gravar(
          'indireto_item',
          'update',
          patchDe(a, [
            'parent_id',
            'codigo',
            'descricao',
            'tipo',
            'valor_total',
            'distribuicao_perc',
            'ordem'
          ]),
          [eq('id', a.id)]
        )
      )[0]
    }
    const analitico = a.modo === 'analitico'
    return (
      await gravar('indireto_item', 'insert', {
        obra_id: exigir(a.obra_id, 'obra_id', a.acao),
        parent_id: a.parent_id ?? null,
        codigo: exigir(a.codigo, 'codigo', a.acao).trim(),
        descricao: exigir(a.descricao, 'descricao', a.acao).trim(),
        tipo: exigir(a.tipo, 'tipo', a.acao),
        // no analítico o total é a soma da grade: nasce zero
        valor_total: analitico ? 0 : exigir(a.valor_total, 'valor_total', a.acao),
        distribuicao_perc: a.distribuicao_perc ?? 1,
        ordem: a.ordem ?? 0,
        ...(analitico ? { modo: 'analitico', meses: a.meses ?? null } : {})
      })
    )[0]
  }
})

export const notasItem = ferramenta({
  nome: 'notas_item',
  modulo: 'orcamento',
  titulo: 'Memória de cálculo, comentários e anexos de um item',
  descricao:
    'Documentação de um item do orçamento. acao: memoria (lê) | memoria_salvar (texto markdown e faixa de ' +
    'estacas) | memoria_excluir | comentarios | comentar | resolver (marca/desmarca comentário resolvido) | ' +
    'excluir_comentario | anexos (lista com links de 1 h) | anexar (arquivo em base64) | excluir_anexo.',
  entrada: {
    acao: z.enum([
      'memoria',
      'memoria_salvar',
      'memoria_excluir',
      'comentarios',
      'comentar',
      'resolver',
      'excluir_comentario',
      'anexos',
      'anexar',
      'excluir_anexo'
    ]),
    item_id: z.string().uuid().optional().describe('item do orçamento'),
    obra_id: OBRA.optional().describe('anexar: obra do item'),
    body_md: z.string().optional(),
    estaca_inicio: z.string().nullable().optional(),
    estaca_fim: z.string().nullable().optional(),
    texto: z.string().optional(),
    comentario_id: z.string().uuid().optional(),
    resolvido: z.boolean().optional(),
    anexo_id: z.string().uuid().optional(),
    nome_arquivo: z.string().optional(),
    mime: z.string().optional(),
    arquivo_base64: z.string().optional()
  },
  cobre: { tabelas: ['memoria_calculo_item', 'comentario_item', 'anexo'] },
  async executar(a) {
    const c = ctxAtual()
    const item = () => exigir(a.item_id, 'item_id', a.acao)
    switch (a.acao) {
      case 'memoria':
        return (await ler('memoria_calculo_item', { filtros: [eq('item_id', item())] }))[0] ?? null
      case 'memoria_salvar': {
        const corpo = {
          body_md: exigir(a.body_md, 'body_md', a.acao),
          estaca_inicio: a.estaca_inicio ?? null,
          estaca_fim: a.estaca_fim ?? null
        }
        const [ex] = await ler<{ id: string }>('memoria_calculo_item', {
          colunas: 'id',
          filtros: [eq('item_id', item())]
        })
        if (ex) return (await gravar('memoria_calculo_item', 'update', corpo, [eq('id', ex.id)]))[0]
        return (
          await gravar('memoria_calculo_item', 'insert', {
            ...corpo,
            item_id: item(),
            autor_id: c.perfil.id
          })
        )[0]
      }
      case 'memoria_excluir':
        await gravar('memoria_calculo_item', 'delete', null, [eq('item_id', item())])
        return { ok: true }
      case 'comentarios':
        return ler('comentario_item', {
          filtros: [eq('item_id', item())],
          ordem: [{ coluna: 'created_at' }]
        })
      case 'comentar':
        return (
          await gravar('comentario_item', 'insert', {
            item_id: item(),
            texto: exigir(a.texto, 'texto', a.acao).trim(),
            autor_id: c.perfil.id
          })
        )[0]
      case 'resolver': {
        const r = exigir(a.resolvido, 'resolvido', a.acao)
        return (
          await gravar(
            'comentario_item',
            'update',
            {
              resolvido: r,
              resolvido_por: r ? c.perfil.id : null,
              resolvido_em: r ? new Date().toISOString() : null
            },
            [eq('id', exigir(a.comentario_id, 'comentario_id', a.acao))]
          )
        )[0]
      }
      case 'excluir_comentario':
        await gravar('comentario_item', 'delete', null, [
          eq('id', exigir(a.comentario_id, 'comentario_id', a.acao))
        ])
        return { ok: true }
      case 'anexos': {
        const lista = await ler<{ storage_path: string }>('anexo', {
          filtros: [eq('escopo', 'item'), eq('escopo_id', item())]
        })
        return Promise.all(
          lista.map(async (x) => ({
            ...x,
            url:
              (await c.sb.storage.from('orcamento').createSignedUrl(x.storage_path, 3600)).data
                ?.signedUrl ?? null
          }))
        )
      }
      case 'anexar': {
        const obra = exigir(a.obra_id, 'obra_id', a.acao)
        const nome = exigir(a.nome_arquivo, 'nome_arquivo', a.acao)
        const bytes = Buffer.from(exigir(a.arquivo_base64, 'arquivo_base64', a.acao), 'base64')
        const path = `${obra}/item/${item()}/${randomUUID()}-${nome.replace(/[^\w.-]+/g, '_')}`
        const up = await c.sb.storage
          .from('orcamento')
          .upload(path, bytes, { contentType: a.mime ?? 'application/octet-stream' })
        if (up.error) throw new Error(up.error.message)
        try {
          return (
            await gravar('anexo', 'insert', {
              obra_id: obra,
              escopo: 'item',
              escopo_id: item(),
              nome,
              storage_path: path,
              mime: a.mime ?? null,
              tamanho_bytes: bytes.length,
              autor_id: c.perfil.id
            })
          )[0]
        } catch (e) {
          await c.sb.storage.from('orcamento').remove([path])
          throw e
        }
      }
      case 'excluir_anexo': {
        const id = exigir(a.anexo_id, 'anexo_id', a.acao)
        const [x] = await ler<{ storage_path: string }>('anexo', {
          colunas: 'storage_path',
          filtros: [eq('id', id)]
        })
        if (!x) throw new Error('Anexo não encontrado.')
        await gravar('anexo', 'delete', null, [eq('id', id)])
        await c.sb.storage.from('orcamento').remove([x.storage_path])
        return { ok: true }
      }
    }
  }
})

export const aditivos = ferramenta({
  nome: 'aditivos',
  modulo: 'orcamento',
  titulo: 'Aditivos contratuais',
  descricao:
    'Aditivos do contrato: depois do 1º aditivo, a planilha de venda só muda por aditivo. acao: listar | criar ' +
    '(data, descrição) | editar | excluir (rascunho) | itens | salvar_item (tipo quantidade: receita_id + ' +
    'quantidade_nova; tipo novo: codigo, descricao, unidade, quantidade_nova, venda_unitaria e opcionalmente ' +
    'codigo_referencia (código do órgão, até 40 caracteres, que vai para o item da planilha) e alocacao do novo ' +
    'item a serviços) | excluir_item | aplicar (efetiva no orçamento; a planilha inicial fica ' +
    'arquivada; supressão abaixo do executado é recusada).',
  entrada: {
    acao: z.enum([
      'listar',
      'criar',
      'editar',
      'excluir',
      'itens',
      'salvar_item',
      'excluir_item',
      'aplicar'
    ]),
    obra_id: OBRA.optional(),
    id: z.string().uuid().optional().describe('aditivo'),
    data: z.string().optional().describe('AAAA-MM-DD'),
    descricao: z.string().nullable().optional(),
    item_id: z.string().uuid().optional(),
    tipo: z.enum(['quantidade', 'novo']).optional(),
    receita_id: z.string().uuid().nullable().optional(),
    codigo: z.string().optional(),
    unidade: z.string().nullable().optional(),
    quantidade_antes: z.number().nullable().optional(),
    quantidade_nova: z.number().nullable().optional(),
    venda_unitaria: z.number().nullable().optional(),
    codigo_referencia: z
      .string()
      .max(40)
      .nullable()
      .optional()
      .describe('item novo: código do serviço na tabela do órgão (SICRO, SINAPI…)'),
    alocacao: z.record(z.string(), z.any()).nullable().optional(),
    ordem: z.number().int().optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    // aplicar_aditivo arquiva a planilha inicial em orcamento_planilha_inicial
    tabelas: ['orcamento_aditivo', 'orcamento_aditivo_item', 'orcamento_planilha_inicial'],
    rpcs: ['aplicar_aditivo']
  },
  async executar(a) {
    const id = () => exigir(a.id, 'id', a.acao)
    switch (a.acao) {
      case 'listar':
        return ler('orcamento_aditivo', {
          filtros: [eq('obra_id', exigir(a.obra_id, 'obra_id', a.acao))],
          ordem: [{ coluna: 'data' }]
        })
      case 'criar':
        return (
          await gravar('orcamento_aditivo', 'insert', {
            obra_id: exigir(a.obra_id, 'obra_id', a.acao),
            data: exigir(a.data, 'data', a.acao),
            descricao: a.descricao?.trim() || null
          })
        )[0]
      case 'editar':
        return (
          await gravar('orcamento_aditivo', 'update', patchDe(a, ['data', 'descricao']), [
            eq('id', id())
          ])
        )[0]
      case 'excluir': {
        const pedido = pedirConfirmacao(a.confirmar, 'excluir aditivo', { id: id() })
        if (pedido) return pedido
        await gravar('orcamento_aditivo', 'delete', null, [eq('id', id())])
        return { excluido: id() }
      }
      case 'itens':
        return ler('orcamento_aditivo_item', {
          filtros: [eq('aditivo_id', id())],
          ordem: [{ coluna: 'ordem' }]
        })
      case 'salvar_item': {
        const corpo = patchDe(a, [
          'tipo',
          'receita_id',
          'codigo',
          'descricao',
          'unidade',
          'quantidade_antes',
          'quantidade_nova',
          'venda_unitaria',
          'codigo_referencia',
          'alocacao',
          'ordem'
        ])
        if (a.item_id)
          return (await gravar('orcamento_aditivo_item', 'update', corpo, [eq('id', a.item_id)]))[0]
        exigir(a.tipo, 'tipo', a.acao)
        exigir(a.codigo, 'codigo', a.acao)
        return (await gravar('orcamento_aditivo_item', 'insert', { ...corpo, aditivo_id: id() }))[0]
      }
      case 'excluir_item':
        await gravar('orcamento_aditivo_item', 'delete', null, [
          eq('id', exigir(a.item_id, 'item_id', a.acao))
        ])
        return { ok: true }
      case 'aplicar': {
        const itens = await ler('orcamento_aditivo_item', { filtros: [eq('aditivo_id', id())] })
        const pedido = pedirConfirmacao(a.confirmar, 'aplicar aditivo (irreversível)', {
          aditivo: id(),
          itens: itens.length
        })
        if (pedido) return pedido
        return rpc('aplicar_aditivo', { _aditivo_id: id() })
      }
    }
  }
})

export const reajustes = ferramenta({
  nome: 'reajustes',
  modulo: 'orcamento',
  titulo: 'Reajustes de preço e data-base',
  descricao:
    'Reajuste da venda por índices. acao: data_base (define a data-base do orçamento) | listar | criar (data, ' +
    'descrição; copiar_de traz grupos e classificação de outro reajuste) | editar | excluir | detalhe (grupos e ' +
    'receitas classificadas) | salvar_grupo (nome, ordem, indice_anterior, indice_atual) | excluir_grupo | ' +
    'classificar (receita_ids num grupo; grupo_id null retira) | aplicar. Regras: 12 meses depois da data-base ' +
    'e 12 meses entre reajustes; o preço novo vale a partir da data do reajuste. preco_em: preço de venda de ' +
    'uma receita numa data.',
  entrada: {
    acao: z.enum([
      'data_base',
      'listar',
      'criar',
      'editar',
      'excluir',
      'detalhe',
      'salvar_grupo',
      'excluir_grupo',
      'classificar',
      'aplicar',
      'preco_em'
    ]),
    obra_id: OBRA.optional(),
    id: z.string().uuid().optional().describe('reajuste'),
    receita_id: z.string().uuid().optional().describe('preco_em: receita'),
    data: z.string().optional().describe('AAAA-MM-DD'),
    descricao: z.string().nullable().optional(),
    copiar_de: z.string().uuid().nullable().optional(),
    grupo_id: z.string().uuid().nullable().optional(),
    nome: z.string().optional(),
    ordem: z.number().int().optional(),
    indice_anterior: z.number().optional(),
    indice_atual: z.number().optional(),
    receita_ids: z.array(z.string().uuid()).optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['orcamento_reajuste', 'orcamento_reajuste_grupo', 'orcamento_reajuste_item'],
    rpcs: ['definir_data_base', 'aplicar_reajuste', 'receita_preco_em', 'reajuste_criar']
  },
  async executar(a) {
    const id = () => exigir(a.id, 'id', a.acao)
    switch (a.acao) {
      case 'data_base':
        await rpc('definir_data_base', {
          _obra_id: exigir(a.obra_id, 'obra_id', a.acao),
          _data: exigir(a.data, 'data', a.acao)
        })
        return { ok: true }
      case 'listar':
        return ler('orcamento_reajuste', {
          filtros: [eq('obra_id', exigir(a.obra_id, 'obra_id', a.acao))],
          ordem: [{ coluna: 'data' }]
        })
      case 'criar':
        // rascunho + grupos e classificação copiados, numa transação
        return {
          id: await rpc<string>('reajuste_criar', {
            _obra_id: exigir(a.obra_id, 'obra_id', a.acao),
            _data: exigir(a.data, 'data', a.acao),
            _descricao: a.descricao ?? null,
            _copiar_de: a.copiar_de ?? null
          })
        }
      case 'editar':
        return (
          await gravar('orcamento_reajuste', 'update', patchDe(a, ['data', 'descricao']), [
            eq('id', id())
          ])
        )[0]
      case 'excluir': {
        const pedido = pedirConfirmacao(a.confirmar, 'excluir reajuste', { id: id() })
        if (pedido) return pedido
        await gravar('orcamento_reajuste', 'delete', null, [eq('id', id())])
        return { excluido: id() }
      }
      case 'detalhe': {
        const [grupos, itens] = await Promise.all([
          ler('orcamento_reajuste_grupo', {
            filtros: [eq('reajuste_id', id())],
            ordem: [{ coluna: 'ordem' }]
          }),
          ler('orcamento_reajuste_item', { filtros: [eq('reajuste_id', id())] })
        ])
        return { grupos, itens }
      }
      case 'salvar_grupo': {
        const corpo = patchDe(a, ['nome', 'ordem', 'indice_anterior', 'indice_atual'])
        if (a.grupo_id)
          return (
            await gravar('orcamento_reajuste_grupo', 'update', corpo, [eq('id', a.grupo_id)])
          )[0]
        return (
          await gravar('orcamento_reajuste_grupo', 'insert', { ...corpo, reajuste_id: id() })
        )[0]
      }
      case 'excluir_grupo':
        await gravar('orcamento_reajuste_grupo', 'delete', null, [
          eq('id', exigir(a.grupo_id, 'grupo_id', a.acao))
        ])
        return { ok: true }
      case 'classificar': {
        const ids = exigir(a.receita_ids, 'receita_ids', a.acao)
        if (a.grupo_id == null) {
          await gravar('orcamento_reajuste_item', 'delete', null, [
            eq('reajuste_id', id()),
            { coluna: 'receita_id', op: 'in', valor: ids }
          ])
          return { retiradas: ids.length }
        }
        await gravar(
          'orcamento_reajuste_item',
          'upsert',
          ids.map((receita_id) => ({ reajuste_id: id(), receita_id, grupo_id: a.grupo_id })),
          [],
          { onConflict: 'reajuste_id,receita_id' }
        )
        return { classificadas: ids.length }
      }
      case 'preco_em':
        return {
          preco: await rpc('receita_preco_em', {
            _receita_id: exigir(a.receita_id, 'receita_id', a.acao),
            _data: exigir(a.data, 'data', a.acao)
          })
        }
      case 'aplicar': {
        const pedido = pedirConfirmacao(a.confirmar, 'aplicar reajuste (irreversível)', {
          id: id()
        })
        if (pedido) return pedido
        return rpc('aplicar_reajuste', { _reajuste_id: id() })
      }
    }
  }
})

/** Componente como a IA manda: percentual em % (5 = 5%). */
const COMPONENTE_TAXA = z.object({
  nome: z.string().describe('nome do componente, ex.: ISS, PIS, Administração central'),
  perc: z.number().min(0).max(100).describe('percentual em % (5 = 5%), até 2 casas'),
  base: z
    .enum(['venda', 'custo'])
    .describe('venda = sobre o faturamento (impostos); custo = sobre o custo da planilha')
})

/** Lista da IA (em %) para a gravada (fração, 4 casas), conferida pela mesma regra da tela. */
function componentesParaGravar(lista: z.infer<typeof COMPONENTE_TAXA>[]): ComponenteTaxa[] {
  const out = lista.map((c) => ({
    nome: c.nome.trim(),
    perc: Math.round(c.perc * 100) / 10000,
    base: c.base
  }))
  const erro = erroDosComponentes(out)
  if (erro) throw new Error(erro)
  return out
}

/** Taxa lida, com os componentes e os totais em %. */
function taxaParaIa(t: Record<string, unknown>) {
  const pct = (f: number) => Math.round(f * 1e6) / 1e4
  const a = aliquotasDaTaxa(t as TaxaParaConta)
  return {
    id: t.id,
    nome: t.nome,
    ativo: t.ativo,
    vigencia_inicio: t.vigencia_inicio,
    vigencia_fim: t.vigencia_fim,
    componentes: componentesDaTaxa(t as TaxaParaConta).map((c) => ({
      nome: c.nome,
      perc: pct(c.perc),
      base: c.base
    })),
    total_sobre_venda_perc: pct(a.venda),
    total_sobre_custo_perc: pct(a.custo)
  }
}

export const taxas = ferramenta({
  nome: 'taxas',
  modulo: 'orcamento',
  titulo: 'Taxas da obra (componentes sobre a venda ou sobre o custo)',
  descricao:
    'Taxas descontadas no lucro do orçamento. Cada taxa tem componentes livres: nome, perc em % (5 = 5%) e base ' +
    '"venda" (impostos sobre o faturamento: ISS, PIS, COFINS…) ou "custo" (sobre o custo da planilha, ex.: ' +
    'administração central). taxas = venda × Σ% sobre a venda + custo × Σ% sobre o custo; lucro = venda − custo − ' +
    'taxas (vale a taxa vigente: ativa, vigência inclui hoje, início mais recente). acao: listar | vigente (a taxa ' +
    'que vale na data, padrão hoje) | criar (nome, componentes, vigencia_inicio) | editar (nome, vigencia_inicio; ' +
    'componentes substitui a lista inteira) | ativar (ativo true/false).',
  entrada: {
    acao: z.enum(['listar', 'vigente', 'criar', 'editar', 'ativar']),
    obra_id: OBRA.optional(),
    id: z.string().uuid().optional(),
    nome: z.string().optional(),
    componentes: z.array(COMPONENTE_TAXA).max(30).optional(),
    vigencia_inicio: z.string().nullable().optional(),
    data: z.string().optional().describe('vigente: data aaaa-mm-dd (padrão hoje)'),
    ativo: z.boolean().optional()
  },
  cobre: { tabelas: ['encargos_sociais_regime'], rpcs: ['taxa_vigente'] },
  async executar(a) {
    switch (a.acao) {
      case 'listar': {
        const linhas = await ler<Record<string, unknown>>('encargos_sociais_regime', {
          filtros: [eq('obra_id', exigir(a.obra_id, 'obra_id', a.acao))]
        })
        return linhas.map(taxaParaIa)
      }
      case 'vigente': {
        const [v] = (await rpc('taxa_vigente', {
          _obra_id: exigir(a.obra_id, 'obra_id', a.acao),
          _data: a.data ?? null
        })) as Array<{ id: string; nome: string; aliquota_venda: number; aliquota_custo: number }>
        if (!v)
          return { vigente: null, aviso: 'Nenhuma taxa vale nessa data: o lucro sai sem taxas.' }
        return {
          id: v.id,
          nome: v.nome,
          total_sobre_venda_perc: Math.round(Number(v.aliquota_venda) * 1e6) / 1e4,
          total_sobre_custo_perc: Math.round(Number(v.aliquota_custo) * 1e6) / 1e4
        }
      }
      case 'criar': {
        const [linha] = await gravar<Record<string, unknown>>('encargos_sociais_regime', 'insert', {
          obra_id: exigir(a.obra_id, 'obra_id', a.acao),
          nome: exigir(a.nome, 'nome', a.acao).trim(),
          componentes: componentesParaGravar(exigir(a.componentes, 'componentes', a.acao)),
          vigencia_inicio: a.vigencia_inicio ?? null,
          ativo: true
        })
        return taxaParaIa(linha)
      }
      case 'editar': {
        const patch: Record<string, unknown> = {}
        if (a.nome !== undefined) patch.nome = a.nome.trim()
        if (a.vigencia_inicio !== undefined) patch.vigencia_inicio = a.vigencia_inicio
        if (a.componentes !== undefined) patch.componentes = componentesParaGravar(a.componentes)
        if (Object.keys(patch).length === 0)
          throw new Error('editar: informe nome, vigencia_inicio ou componentes.')
        const [linha] = await gravar<Record<string, unknown>>(
          'encargos_sociais_regime',
          'update',
          patch,
          [eq('id', exigir(a.id, 'id', a.acao))]
        )
        return taxaParaIa(linha)
      }
      case 'ativar': {
        const [linha] = await gravar<Record<string, unknown>>(
          'encargos_sociais_regime',
          'update',
          { ativo: exigir(a.ativo, 'ativo', a.acao) },
          [eq('id', exigir(a.id, 'id', a.acao))]
        )
        return taxaParaIa(linha)
      }
    }
  }
})
