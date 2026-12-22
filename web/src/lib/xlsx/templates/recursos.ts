import type ExcelJS from 'exceljs'
import type { Recurso, RecursoClasse, RecursoGrupo } from '@/types/orcamento'
import type { ParseResult, ParsedRow, TemplateCtx, TemplateSpec } from '../types'
import { resumoDe } from '../types'
import { buildTemplateWorkbook } from '../template-builder'
import { getSheet, normalizeTxt, parseSheet } from '../parse-sheet'
import {
  errosDaMemoria,
  precoPeloSalario,
  unidadeDoSalario,
  type MemoriaSalario
} from '@/features/orcamento/lib/salario'

export const GRUPO_RECURSO_ENUM = {
  values: ['Mão de obra', 'Equipamento', 'Combustível', 'Material', 'Administrativo'],
  map: {
    'mao de obra': 'MO',
    equipamento: 'MVE',
    combustivel: 'COMBUSTIVEL',
    material: 'MATERIAL',
    administrativo: 'ADM'
  },
  synonyms: {
    mo: 'MO',
    'mao-de-obra': 'MO',
    mve: 'MVE',
    eq: 'MVE',
    equip: 'MVE',
    equipamentos: 'MVE',
    comb: 'COMBUSTIVEL',
    combustiveis: 'COMBUSTIVEL',
    mat: 'MATERIAL',
    materiais: 'MATERIAL',
    adm: 'ADM',
    administracao: 'ADM'
  }
}

export interface RecursoLinha {
  row: number
  grupo: RecursoGrupo
  codigo: string | null
  nome: string
  unidade: string
  preco: number | null
  observacao: string | null
  /** Equipamento: código do operador ou motorista (mão de obra) que vai junto na composição. */
  operador_codigo: string | null
  operador_quantidade: number | null
  /** Nome da classe gerencial (casa pelo nome na lista da empresa; nome novo cria a classe). */
  classe: string | null
  /** Mão de obra pelo salário: a conta que deu o preço (fica guardada com ele). */
  memoria: MemoriaSalario | null
}

/** Horas normais do mês quando a coluna fica em branco. */
export const HORAS_NORMAIS_PADRAO = 220

export const RECURSOS_SPEC: TemplateSpec = {
  fileName: 'modelo-recursos.xlsx',
  titulo: 'Modelo de importação — Recursos (insumos)',
  versao: 'recursos v1',
  sheets: [
    {
      name: 'Recursos',
      columns: [
        {
          key: 'grupo',
          header: 'Grupo',
          required: true,
          tipo: 'enum',
          enum: GRUPO_RECURSO_ENUM,
          width: 18,
          help: 'Tipo do insumo. Mão de obra e Equipamento são cobrados por hora; Material e Combustível por unidade consumida.'
        },
        {
          key: 'codigo',
          header: 'Código',
          tipo: 'code',
          width: 14,
          help: 'Código próprio ou de referência (ex.: SINAPI 88316). Opcional, mas único na obra. Se informado, é a chave de atualização.'
        },
        {
          key: 'nome',
          header: 'Nome',
          required: true,
          tipo: 'text',
          width: 44,
          help: 'Nome do recurso. Único dentro do grupo (sem diferenciar acentos/maiúsculas).'
        },
        {
          key: 'unidade',
          header: 'Unidade',
          required: true,
          tipo: 'text',
          width: 10,
          help: 'Unidade de compra/uso: h, L, m³, kg, t, un…'
        },
        {
          key: 'preco',
          header: 'Preço unitário',
          tipo: 'number',
          min: 0,
          width: 16,
          numFmt: '#,##0.00',
          help: 'R$ por unidade. Vira o preço vigente do recurso. Deixe em branco para manter o preço atual.'
        },
        {
          key: 'observacao',
          header: 'Observação',
          tipo: 'text',
          width: 36,
          help: 'Fonte da cotação, fornecedor, contexto.'
        },
        {
          key: 'classe',
          header: 'Classe gerencial',
          tipo: 'text',
          width: 26,
          aliases: ['Classe'],
          help: 'Opcional: a linha do custo direto no mês a mês da Lucratividade (Agregados, Betuminoso, Material complementar…). Use o nome de uma classe da lista da empresa (Orçamento → Recursos → Classes gerenciais); um nome novo cria a classe. Em branco, mão de obra, equipamento e combustível vão pela classe do grupo e a classe atual do recurso é mantida.'
        },
        {
          key: 'operador_codigo',
          header: 'Operador (código)',
          tipo: 'code',
          width: 16,
          help: 'Só para Equipamento, opcional: o código da mão de obra que opera ou dirige o equipamento. Ao incluir o equipamento numa composição, o operador entra junto. Pode ser uma linha mais abaixo no mesmo arquivo.'
        },
        {
          key: 'operador_quantidade',
          header: 'Operadores por equipamento',
          tipo: 'number',
          min: 0,
          width: 14,
          numFmt: '#,##0.00',
          help: 'Quantos operadores por equipamento (em branco, 1).'
        },
        {
          key: 'salario',
          header: 'Salário (R$/mês)',
          tipo: 'number',
          min: 0,
          width: 16,
          numFmt: '#,##0.00',
          help: 'Só para Mão de obra, opcional: com o salário, o preço é calculado como em "Calcular pelo salário" (hora ou mês, conforme a unidade) e substitui o Preço unitário.'
        },
        {
          key: 'horas_normais',
          header: 'Horas normais por mês',
          tipo: 'number',
          min: 0,
          width: 14,
          numFmt: '#,##0.00',
          help: `Horas normais pagas no mês (em branco, ${HORAS_NORMAIS_PADRAO}).`
        },
        {
          key: 'he50',
          header: 'Horas extras a 50% por mês',
          tipo: 'number',
          min: 0,
          width: 14,
          numFmt: '#,##0.00',
          help: 'Horas extras pagas com 50% no mês (em branco, 0).'
        },
        {
          key: 'he100',
          header: 'Horas extras a 100% por mês',
          tipo: 'number',
          min: 0,
          width: 14,
          numFmt: '#,##0.00',
          help: 'Horas extras pagas com 100% no mês (em branco, 0).'
        },
        {
          key: 'encargos_perc',
          header: 'Encargos (%)',
          tipo: 'number',
          min: 0,
          width: 12,
          numFmt: '#,##0.00',
          help: 'Encargos sobre a remuneração, em % (ex.: 85). Obrigatório quando houver salário.'
        }
      ]
    }
  ],
  instrucoes: {
    passos: [
      'Preencha a aba "Recursos", uma linha por insumo. Não altere a linha de cabeçalho.',
      'Use a lista suspensa da coluna Grupo. Mão de obra e Equipamento devem ter preço por HORA.',
      'Salve o arquivo e importe em Orçamento → Recursos → Importar modelo. Você verá uma prévia com o que será criado ou atualizado antes de confirmar.'
    ],
    regras: [
      'Digite números nas colunas numéricas (não texto). "1.500" como texto é ambíguo.',
      'Recursos já existentes (mesmo código, ou mesmo grupo + nome) são atualizados; o preço informado passa a ser o vigente.',
      'Operador (código) só vale para Equipamento e precisa ser o código de uma Mão de obra da obra ou do mesmo arquivo.',
      'Classe gerencial casa pelo nome, sem diferenciar acentos e maiúsculas. Em branco não muda a classe de um recurso que já existe.',
      'Mão de obra pelo salário: preencha Salário e Encargos (e, se houver, as horas normais e as extras). O preço é calculado por hora ou por mês, conforme a unidade, e a conta fica guardada no histórico de preços.',
      'Reimportar o mesmo arquivo não cria duplicados.'
    ]
  },
  exemplo: [
    {
      sheet: 'Recursos',
      rows: [
        {
          grupo: 'Mão de obra',
          codigo: 'MO-001',
          nome: 'Servente',
          unidade: 'h',
          preco: 12.5,
          observacao: 'Convenção coletiva 2026'
        },
        {
          grupo: 'Mão de obra',
          codigo: 'MO-002',
          nome: 'Operador de rolo',
          unidade: 'h',
          preco: 18
        },
        {
          grupo: 'Equipamento',
          codigo: 'EQ-001',
          nome: 'Rolo compactador pé de carneiro',
          unidade: 'h',
          preco: 95,
          observacao: 'Locação com operador excluído',
          operador_codigo: 'MO-002',
          operador_quantidade: 1
        },
        {
          grupo: 'Mão de obra',
          codigo: 'MO-003',
          nome: 'Pedreiro',
          unidade: 'h',
          observacao: 'Preço calculado pelo salário',
          salario: 2800,
          horas_normais: 220,
          he50: 20,
          he100: 8,
          encargos_perc: 85
        },
        {
          grupo: 'Equipamento',
          codigo: 'EQ-002',
          nome: 'Motoniveladora',
          unidade: 'h',
          preco: 180
        },
        { grupo: 'Combustível', codigo: 'CB-001', nome: 'Diesel S10', unidade: 'L', preco: 6.2 },
        {
          grupo: 'Material',
          codigo: 'MT-001',
          nome: 'Brita graduada',
          unidade: 'm³',
          preco: 85,
          classe: 'Agregados'
        },
        {
          grupo: 'Material',
          codigo: 'MT-003',
          nome: 'Emulsão asfáltica RR-1C',
          unidade: 't',
          preco: 3900,
          classe: 'Betuminoso'
        },
        {
          grupo: 'Material',
          codigo: 'MT-002',
          nome: 'Água',
          unidade: 'm³',
          preco: 15,
          classe: 'Material complementar'
        }
      ]
    }
  ]
}

export function gerarModeloRecursos(ctx: TemplateCtx): Promise<Blob> {
  return buildTemplateWorkbook(RECURSOS_SPEC, ctx)
}

export function parseRecursos(
  wb: ExcelJS.Workbook,
  contexto: { recursos: Recurso[]; classes?: RecursoClasse[] }
): ParseResult<RecursoLinha> {
  const spec = RECURSOS_SPEC.sheets[0]
  const parsed = parseSheet<RecursoLinha>(getSheet(wb, spec.name), spec)
  const porCodigo = new Map<string, Recurso>()
  const porNome = new Map<string, Recurso>()
  for (const r of contexto.recursos) {
    if (r.codigo) porCodigo.set(normalizeTxt(r.codigo), r)
    porNome.set(`${r.grupo}|${normalizeTxt(r.nome)}`, r)
  }
  const classePorNome = new Map((contexto.classes ?? []).map((c) => [normalizeTxt(c.nome), c]))
  const vistos = new Map<string, number>()

  const rows: ParsedRow<RecursoLinha>[] = parsed.rows.map((pr) => {
    const d = pr.data
    const data: RecursoLinha = {
      row: pr.row,
      grupo: (d.grupo as RecursoGrupo) ?? 'MATERIAL',
      codigo: (d.codigo as string | null) ?? null,
      nome: (d.nome as string) ?? '',
      unidade: (d.unidade as string) ?? '',
      preco: (d.preco as number | null) ?? null,
      observacao: (d.observacao as string | null) ?? null,
      operador_codigo: (d.operador_codigo as string | null) ?? null,
      operador_quantidade: (d.operador_quantidade as number | null) ?? null,
      classe: ((d.classe as string | null) ?? '').trim() || null,
      memoria: null
    }
    const erros = [...pr.erros]
    const avisos = [...pr.avisos]
    const erro = (code: string, msg: string): void => {
      erros.push({ sheet: spec.name, row: pr.row, code, msg, nivel: 'erro' })
    }

    // mão de obra pelo salário: a mesma conta da tela; o preço calculado substitui o digitado
    const bruto = pr.data as Record<string, unknown>
    const num = (k: string): number | undefined =>
      bruto[k] == null ? undefined : (bruto[k] as number)
    const salarioCampos = ['salario', 'horas_normais', 'he50', 'he100', 'encargos_perc']
    if (salarioCampos.some((k) => bruto[k] != null)) {
      if (data.grupo !== 'MO') {
        erro('SALARIO_SO_MO', 'Salário e encargos só valem para Mão de obra.')
      } else if (!unidadeDoSalario(data.unidade)) {
        erro('SALARIO_UNIDADE', 'Com o salário, a unidade precisa ser hora (h) ou mês.')
      } else {
        const m = {
          salario: num('salario'),
          horas_normais: num('horas_normais') ?? HORAS_NORMAIS_PADRAO,
          he50: num('he50') ?? 0,
          he100: num('he100') ?? 0,
          encargos_perc: num('encargos_perc')
        }
        const e = errosDaMemoria(m)
        for (const msg of Object.values(e)) erro('SALARIO_INVALIDO', msg)
        if (Object.keys(e).length === 0) {
          const memoria: MemoriaSalario = {
            tipo: 'salario',
            ...(m as Omit<MemoriaSalario, 'tipo'>)
          }
          const preco = precoPeloSalario(memoria, data.unidade)!
          if (data.preco != null && Math.abs(data.preco - preco) >= 0.00005) {
            avisos.push({
              sheet: spec.name,
              row: pr.row,
              code: 'PRECO_PELO_SALARIO',
              msg: 'O preço unitário foi trocado pelo calculado pelo salário.',
              nivel: 'aviso'
            })
          }
          if (bruto.horas_normais == null) {
            avisos.push({
              sheet: spec.name,
              row: pr.row,
              code: 'HORAS_NORMAIS_PADRAO',
              msg: `Horas normais em branco: ${HORAS_NORMAIS_PADRAO} por mês.`,
              nivel: 'aviso'
            })
          }
          data.preco = preco
          data.memoria = memoria
        }
      }
    }
    if (data.classe && data.classe.length > 80) {
      erro('CLASSE_LONGA', 'Classe gerencial: até 80 letras.')
    } else if (data.classe && contexto.classes) {
      const c = classePorNome.get(normalizeTxt(data.classe))
      if (!c) {
        avisos.push({
          sheet: spec.name,
          row: pr.row,
          code: 'CLASSE_NOVA',
          msg: `A classe "${data.classe}" não está na lista da empresa e será criada.`,
          nivel: 'aviso'
        })
      } else {
        if (!c.ativo) {
          avisos.push({
            sheet: spec.name,
            row: pr.row,
            code: 'CLASSE_REATIVADA',
            msg: `A classe "${c.nome}" está desativada e volta a ficar ativa.`,
            nivel: 'aviso'
          })
        }
        data.classe = c.nome
      }
    }
    const chave = data.codigo
      ? `c:${normalizeTxt(data.codigo)}`
      : `n:${data.grupo}|${normalizeTxt(data.nome)}`
    const dup = vistos.get(chave)
    if (dup) {
      erros.push({
        sheet: spec.name,
        row: pr.row,
        code: 'CODIGO_DUPLICADO_NO_ARQUIVO',
        msg: `Repetido na linha ${dup}.`,
        nivel: 'erro'
      })
    } else vistos.set(chave, pr.row)
    if (data.operador_codigo && data.grupo !== 'MVE') {
      erros.push({
        sheet: spec.name,
        row: pr.row,
        code: 'OPERADOR_SO_EQUIPAMENTO',
        msg: 'Operador (código) só vale para Equipamento.',
        nivel: 'erro'
      })
    }
    if (
      data.operador_quantidade != null &&
      (data.operador_quantidade <= 0 || data.operador_quantidade > 99)
    ) {
      erros.push({
        sheet: spec.name,
        row: pr.row,
        code: 'OPERADOR_QUANTIDADE',
        msg: 'Operadores por equipamento: maior que zero e até 99.',
        nivel: 'erro'
      })
    }

    // também o recurso que a importação de composições criou só com o código, guardado no nome
    const existente =
      (data.codigo &&
        (porCodigo.get(normalizeTxt(data.codigo)) ??
          contexto.recursos.find(
            (r) => !r.codigo && r.grupo === data.grupo && r.nome === data.codigo
          ))) ||
      porNome.get(`${data.grupo}|${normalizeTxt(data.nome)}`)
    const acao = erros.length > 0 ? 'erro' : existente ? 'atualizar' : 'criar'
    return {
      sheet: spec.name,
      row: pr.row,
      data,
      acao,
      motivo: existente ? `já existe: ${existente.nome}` : undefined,
      erros,
      avisos
    }
  })
  return { rows, errosGerais: parsed.errosGerais, resumo: resumoDe(rows) }
}

export function recursosToPayload(rows: ParsedRow<RecursoLinha>[]): Record<string, unknown>[] {
  return rows.map((r) => ({ ...r.data }))
}

/**
 * Linha em JSON (MCP) com `salario: {salario, horas_normais?, he50?, he100?, encargos_perc}`: calcula o preço pela
 * mesma conta da tela e põe a memória. Linha sem salário volta como veio.
 */
export function linhaRecursoComSalario(l: Record<string, unknown>): Record<string, unknown> {
  const s = l.salario
  if (s == null) return l
  if (typeof s !== 'object') throw new Error(`linha ${l.row ?? '?'}: salario deve ser um objeto`)
  const grupo = String(l.grupo ?? '').toUpperCase()
  if (grupo !== 'MO')
    throw new Error(`linha ${l.row ?? '?'}: salário só vale para Mão de obra (grupo MO)`)
  const unidade = String(l.unidade ?? '')
  if (!unidadeDoSalario(unidade))
    throw new Error(`linha ${l.row ?? '?'}: com o salário, a unidade precisa ser hora (h) ou mês`)
  const v = s as Record<string, number | undefined>
  const m = {
    salario: v.salario,
    horas_normais: v.horas_normais ?? HORAS_NORMAIS_PADRAO,
    he50: v.he50 ?? 0,
    he100: v.he100 ?? 0,
    encargos_perc: v.encargos_perc
  }
  const e = Object.values(errosDaMemoria(m))
  if (e.length > 0) throw new Error(`linha ${l.row ?? '?'}: ${e.join(' ')}`)
  const memoria: MemoriaSalario = { tipo: 'salario', ...(m as Omit<MemoriaSalario, 'tipo'>) }
  const resto = { ...l }
  delete resto.salario
  return { ...resto, preco: precoPeloSalario(memoria, unidade), memoria }
}
