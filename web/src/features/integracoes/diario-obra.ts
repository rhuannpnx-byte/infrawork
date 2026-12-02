/**
 * Conector do sistema externo de diário de obra (Edge Function `diario-obra`; capacidade `diario_obra`). A tela nunca
 * fala com a API de lá: conecta o token (guardado no Vault), lê a situação, as obras e os relatórios de lá, liga a
 * obra e pede o envio do diário aprovado. Enquanto a gravação lá não for confirmada, o envio responde 501
 * GRAVACAO_NAO_CONFIRMADA: a tela mostra isso como situação do conector, não como falha do sistema.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { contar } from '@/lib/rotulos'
import type {
  DiarioExterno,
  DiarioObraExterna,
  DiarioObraStatus,
  DiarioRelatorioExterno
} from '@/types/diario'

/** Recusa do conector, com o código (`GRAVACAO_NAO_CONFIRMADA`, `TOKEN_RECUSADO`…) e o corpo da resposta. */
export class ErroDiarioObra extends Error {
  constructor(
    message: string,
    readonly codigo: string | null,
    readonly status: number | null,
    readonly corpo: Record<string, unknown> | null
  ) {
    super(message)
    this.name = 'ErroDiarioObra'
  }
}

/** A gravação no sistema de diário ainda não foi confirmada (resposta prevista, não é falha). */
export const gravacaoNaoConfirmada = (e: unknown): boolean =>
  e instanceof ErroDiarioObra && e.codigo === 'GRAVACAO_NAO_CONFIRMADA'

/** Chama o conector e devolve o corpo; a recusa vem com a mensagem pronta para a tela e o código. */
export async function chamarDiarioObra<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('diario-obra', { body })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const corpo =
      ctx && typeof ctx.json === 'function'
        ? ((await ctx.json().catch(() => null)) as Record<string, unknown> | null)
        : null
    throw new ErroDiarioObra(
      typeof corpo?.error === 'string' ? corpo.error : error.message,
      typeof corpo?.codigo === 'string' ? corpo.codigo : null,
      ctx?.status ?? null,
      corpo
    )
  }
  const d = data as Record<string, unknown> | null
  if (!d?.ok)
    throw new ErroDiarioObra(
      typeof d?.error === 'string' ? d.error : 'Falha no conector do sistema de diário',
      typeof d?.codigo === 'string' ? d.codigo : null,
      null,
      d
    )
  return d as T
}

const CHAVE = ['diario-obra'] as const

/** A situação do conector: da empresa (Gerencial) ou da obra (com o vínculo e as últimas execuções dela). */
export function useStatusDiarioObra(
  alvo: { empresaId?: string | null; obraId?: string | null },
  habilitado = true
): ReturnType<typeof useQuery<DiarioObraStatus>> {
  const { empresaId, obraId } = alvo
  return useQuery({
    queryKey: [...CHAVE, 'status', obraId ? `obra:${obraId}` : `empresa:${empresaId}`],
    enabled: habilitado && !!(obraId || empresaId),
    retry: false,
    // a recusa aparece no próprio bloco da tela
    meta: { silent: true },
    queryFn: () =>
      chamarDiarioObra<DiarioObraStatus>(
        obraId ? { acao: 'status', obra_id: obraId } : { acao: 'status', empresa_id: empresaId }
      )
  })
}

/** As obras de lá (com as que já estão ligadas a uma obra daqui). */
export function useObrasDiarioObra(
  obraId: string | null | undefined,
  habilitado: boolean
): ReturnType<typeof useQuery<{ obras: DiarioObraExterna[]; vinculo_atual: string | null }>> {
  return useQuery({
    queryKey: [...CHAVE, 'obras', obraId],
    enabled: habilitado && !!obraId,
    retry: false,
    // a recusa aparece no próprio bloco da tela
    meta: { silent: true },
    queryFn: () =>
      chamarDiarioObra<{ obras: DiarioObraExterna[]; vinculo_atual: string | null }>({
        acao: 'obras',
        obra_id: obraId
      })
  })
}

/** Os relatórios de lá da obra ligada (os mais recentes), para conferir. */
export function useRelatoriosDiarioObra(
  obraId: string | null | undefined,
  habilitado: boolean,
  limite = 15
): ReturnType<
  typeof useQuery<{
    obra_externa: { id: string; nome: string | null }
    relatorios: DiarioRelatorioExterno[]
  }>
> {
  return useQuery({
    queryKey: [...CHAVE, 'relatorios', obraId, limite],
    enabled: habilitado && !!obraId,
    retry: false,
    // a recusa aparece no próprio bloco da tela
    meta: { silent: true },
    queryFn: () => chamarDiarioObra({ acao: 'relatorios', obra_id: obraId, limite, ordem: 'desc' })
  })
}

/** O resumo do diagnóstico (o que o conector leu de lá, sem gravar nada). */
export interface DiagnosticoDiarioObra {
  servidor?: string
  empresa?: { id: string | null; nome: string | null; campos: string[] }
  cadastros?: Record<string, unknown>
  obras?: {
    total: number
    amostra: Array<{ id: string | null; nome: string | null }>
    campos: string[]
  }
  relatorio_exemplo?: {
    obra_externa: string
    encontrados: number
    id: string | null
    esqueleto_da_lista: unknown
    esqueleto: unknown
  }
}

export interface IntegracaoDiarioObra {
  id: string
  config: { empresa?: string | null; empresa_id_externo?: string | null; servidor?: string | null }
  ativa: boolean
  conectado_em: string
}

/** A conexão gravada da empresa (sem o token, que fica no Vault). */
export function useIntegracaoDiarioObra(
  empresaId: string | null | undefined
): ReturnType<typeof useQuery<IntegracaoDiarioObra | null>> {
  return useQuery({
    queryKey: [...CHAVE, 'integracao', empresaId],
    enabled: !!empresaId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao')
        .select('id, config, ativa, conectado_em')
        .eq('empresa_id', empresaId!)
        .eq('tipo', 'diario_obra')
        .maybeSingle()
      if (error) throw error
      return (data as IntegracaoDiarioObra | null) ?? null
    }
  })
}

export interface ExecucaoDiarioObra {
  id: string
  acao: string
  iniciado_em: string
  terminado_em: string | null
  ok: boolean | null
  erro: string | null
  resumo: DiagnosticoDiarioObra | null
}

/** O último diagnóstico da conexão. */
export function useUltimoDiagnosticoDiarioObra(
  integracaoId: string | null | undefined
): ReturnType<typeof useQuery<ExecucaoDiarioObra | null>> {
  return useQuery({
    queryKey: [...CHAVE, 'diagnostico', integracaoId],
    enabled: !!integracaoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao_execucao')
        .select('id, acao, iniciado_em, terminado_em, ok, erro, resumo')
        .eq('integracao_id', integracaoId!)
        .eq('acao', 'diagnostico')
        .order('iniciado_em', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return (data as ExecucaoDiarioObra | null) ?? null
    }
  })
}

type AcaoDiarioObra =
  | { acao: 'conectar'; empresa_id: string; token: string }
  | { acao: 'desconectar'; empresa_id: string }
  | { acao: 'diagnostico'; empresa_id: string }
  | { acao: 'vincular'; obra_id: string; externo_obra_id: string }
  | { acao: 'desvincular'; obra_id: string }
  | { acao: 'enviar'; obra_id: string; diario_id: string }

export interface RespostaDiarioObra {
  ok: true
  conectada?: boolean
  empresa?: { id: string | null; nome: string | null }
  execucao_id?: string | null
  resumo?: DiagnosticoDiarioObra
  vinculada?: boolean
  vinculo?: { externo_obra_id: string; externo_obra_nome: string | null }
  enviado?: boolean
  externo?: DiarioExterno
}

/** Uma ação do conector. A tela trata a recusa no próprio lugar (sem o aviso global). */
export function useAcaoDiarioObra(): ReturnType<
  typeof useMutation<RespostaDiarioObra, Error, AcaoDiarioObra>
> {
  const qc = useQueryClient()
  const atualizar = (v: AcaoDiarioObra): void => {
    void qc.invalidateQueries({ queryKey: CHAVE })
    // o envio grava a tentativa no diário (externo), com ou sem sucesso
    if (v.acao === 'enviar') void qc.invalidateQueries({ queryKey: ['conserva', 'diario'] })
    if (v.acao === 'conectar' || v.acao === 'desconectar')
      void qc.invalidateQueries({ queryKey: ['integracao', v.empresa_id] })
  }
  return useMutation({
    mutationFn: (body) => chamarDiarioObra<RespostaDiarioObra>(body),
    onError: (_e, v) => atualizar(v),
    onSuccess: (_r, v) => atualizar(v)
  })
}

/** O que o diagnóstico leu do sistema de diário, em uma frase. */
export function resumoDiagnosticoDiario(d: DiagnosticoDiarioObra): string {
  const partes: string[] = []
  if (d.empresa?.nome) partes.push(`empresa ${d.empresa.nome}`)
  if (d.obras) partes.push(contar(d.obras.total, 'obra', 'obras'))
  if (d.cadastros) partes.push(contar(Object.keys(d.cadastros).length, 'cadastro', 'cadastros'))
  if (d.relatorio_exemplo)
    partes.push(
      d.relatorio_exemplo.id
        ? 'um relatório de exemplo lido'
        : 'nenhum relatório de exemplo na obra lida'
    )
  return partes.length ? `${partes.join(', ')}.` : 'sem dados.'
}
