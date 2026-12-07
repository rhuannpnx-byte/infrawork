/**
 * Conector do sistema externo de diário de obra (Edge Function `diario-obra`; capacidade `diario_obra`). A tela nunca
 * fala com a API de lá: conecta a conta de lá (e-mail e senha, guardados no Vault), lê a situação, as empresas, as
 * obras e os relatórios de lá, liga a obra, mostra a prévia do relatório do dia e pede o envio.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { contar } from '@/lib/rotulos'
import type {
  DiarioEmpresaExterna,
  DiarioExterno,
  DiarioObraExterna,
  DiarioObraStatus,
  DiarioPreviaApp,
  DiarioRelatorioExterno
} from '@/types/diario'

/** Recusa do conector, com o código (`LOGIN_RECUSADO`, `RELATORIO_EXISTENTE`…) e o corpo da resposta. */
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

/** O dia já tem relatório lá feito por outro caminho (o envio pede para escolher: completar ou criar outro). */
export const relatorioExistente = (e: unknown): e is ErroDiarioObra =>
  e instanceof ErroDiarioObra && e.codigo === 'RELATORIO_EXISTENTE'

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

/** As empresas que a conta conectada acessa lá. */
export function useEmpresasDiarioObra(
  obraId: string | null | undefined,
  habilitado: boolean
): ReturnType<typeof useQuery<{ empresas: DiarioEmpresaExterna[]; empresa_login: string | null }>> {
  return useQuery({
    queryKey: [...CHAVE, 'empresas', obraId],
    enabled: habilitado && !!obraId,
    retry: false,
    meta: { silent: true },
    staleTime: 5 * 60_000,
    queryFn: () => chamarDiarioObra({ acao: 'empresas', obra_id: obraId })
  })
}

/** As obras em andamento de uma empresa de lá (com as que já estão ligadas a uma obra daqui). */
export function useObrasDiarioObra(
  obraId: string | null | undefined,
  externoEmpresaId: string | null | undefined,
  habilitado: boolean
): ReturnType<
  typeof useQuery<{
    empresa: DiarioEmpresaExterna
    obras: DiarioObraExterna[]
    vinculo_atual: string | null
  }>
> {
  return useQuery({
    queryKey: [...CHAVE, 'obras', obraId, externoEmpresaId ?? null],
    enabled: habilitado && !!obraId,
    retry: false,
    // a recusa aparece no próprio bloco da tela
    meta: { silent: true },
    queryFn: () =>
      chamarDiarioObra({
        acao: 'obras',
        obra_id: obraId,
        ...(externoEmpresaId ? { externo_empresa_id: externoEmpresaId } : {})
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
    obra_externa: { id: string; nome: string | null; empresa: string | null }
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

/** O relatório do dia como vai ao sistema de diário (do diário salvo ou da proposta dos lançamentos). */
export function usePreviaDiarioObra(
  obraId: string | null | undefined,
  data: string | null,
  habilitado: boolean
): ReturnType<typeof useQuery<DiarioPreviaApp>> {
  return useQuery({
    queryKey: [...CHAVE, 'previa', obraId, data],
    enabled: habilitado && !!obraId && !!data,
    retry: false,
    meta: { silent: true },
    queryFn: () => chamarDiarioObra<DiarioPreviaApp>({ acao: 'previa', obra_id: obraId, data })
  })
}

/** O resumo do diagnóstico (o que o conector leu de lá, sem gravar nada). */
export interface DiagnosticoDiarioObra {
  servidor?: string
  empresas?: DiarioEmpresaExterna[]
  obras?: {
    empresa: string
    total: number
    amostra: Array<{ id: string | null; nome: string | null; modelo: string | null }>
  }
  /** `funcoes` é o nome antigo de `mao_de_obra` (diagnósticos gravados antes da conta por e-mail e senha). */
  cadastros?: { equipamentos?: number; mao_de_obra?: number; funcoes?: number }
  relatorio_exemplo?: {
    obra_externa: string
    encontrados: number
    id: string | null
    esqueleto: unknown
  }
}

export interface IntegracaoDiarioObra {
  id: string
  config: { email?: string | null; empresas?: DiarioEmpresaExterna[]; servidor?: string | null }
  ativa: boolean
  conectado_em: string
}

/** A conexão gravada da empresa (sem a senha, que fica no Vault). */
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
  | { acao: 'conectar'; empresa_id: string; email: string; senha: string }
  | { acao: 'desconectar'; empresa_id: string }
  | { acao: 'diagnostico'; empresa_id: string }
  | { acao: 'vincular'; obra_id: string; externo_empresa_id: string; externo_obra_id: string }
  | { acao: 'desvincular'; obra_id: string }
  | {
      acao: 'enviar'
      obra_id: string
      diario_id?: string
      /** AAAA-MM-DD, quando o dia ainda não tem diário (com aprovar) */
      data?: string
      /** salva a proposta (se o dia não tem diário) e aprova antes de enviar */
      aprovar?: boolean
      /** o dia já tem relatório lá: completar esse ou criar outro */
      existente?: 'usar' | 'novo'
      /** a rodada anterior deixou fotos pendentes: sobe o resto sem refazer atividades e textos */
      continuar?: boolean
    }

export interface RespostaDiarioObra {
  ok: true
  conectada?: boolean
  email?: string
  empresas?: DiarioEmpresaExterna[]
  execucao_id?: string | null
  resumo?: DiagnosticoDiarioObra
  vinculada?: boolean
  vinculo?: {
    externo_empresa_id: string
    externo_empresa_nome: string | null
    externo_obra_id: string
    externo_obra_nome: string | null
  }
  enviado?: boolean
  externo?: DiarioExterno
  cadastros_criados?: { equipamentos: number; maoDeObra: number }
  /** fotos do diário que estão lá depois desta rodada */
  fotos_enviadas?: number
  /** fotos que ainda não subiram (o prazo da rodada acabou): enviar com continuar sobe o resto */
  fotos_pendentes?: number
  /** fotos do diário sem o arquivo no InfraWork */
  fotos_sem_arquivo?: number
}

/** Uma ação do conector. A tela trata a recusa no próprio lugar (sem o aviso global). */
export function useAcaoDiarioObra(): ReturnType<
  typeof useMutation<RespostaDiarioObra, Error, AcaoDiarioObra>
> {
  const qc = useQueryClient()
  const atualizar = (v: AcaoDiarioObra): void => {
    void qc.invalidateQueries({ queryKey: CHAVE })
    // o envio grava a tentativa no diário (externo), com ou sem sucesso, e pode salvar e aprovar o diário do dia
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

/**
 * O que o diagnóstico leu do sistema de diário, em uma frase. O histórico guarda o resumo de versões anteriores do
 * conector, então nenhum campo é garantido: o que não for número fica de fora.
 */
export function resumoDiagnosticoDiario(d: DiagnosticoDiarioObra): string {
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  const partes: string[] = []
  if (Array.isArray(d.empresas) && d.empresas.length)
    partes.push(contar(d.empresas.length, 'empresa', 'empresas'))
  const obras = d.obras?.total
  if (num(obras)) partes.push(contar(obras, 'obra em andamento', 'obras em andamento'))
  const eqp = d.cadastros?.equipamentos
  const mao = d.cadastros?.mao_de_obra ?? d.cadastros?.funcoes
  const cad = [
    num(eqp) ? contar(eqp, 'equipamento', 'equipamentos') : null,
    num(mao) ? contar(mao, 'função', 'funções') : null
  ].filter((p): p is string => p !== null)
  if (cad.length) partes.push(`${cad.join(' e ')} no cadastro`)
  if (d.relatorio_exemplo)
    partes.push(
      d.relatorio_exemplo.id
        ? 'um relatório de exemplo lido'
        : 'nenhum relatório de exemplo na obra lida'
    )
  return partes.length ? `${partes.join(', ')}.` : 'sem dados.'
}
