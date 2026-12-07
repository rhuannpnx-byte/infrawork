// Capacidades da empresa e conectores com sistemas externos (o SIGA é o primeiro).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { capacidadeLigada, CHAVES_CAPACIDADE, type Capacidade } from '@/config/capacidades'

/** O que está ligado para a empresa, já com o padrão do catálogo para o que não tem linha. */
export function useCapacidades(
  empresaId: string | null | undefined
): ReturnType<typeof useQuery<Record<Capacidade, boolean>>> {
  return useQuery({
    queryKey: ['capacidades', empresaId],
    enabled: !!empresaId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('empresa_capacidade')
        .select('chave, valor')
        .eq('empresa_id', empresaId!)
      if (error) throw error
      const gravadas = new Map((data ?? []).map((l) => [l.chave as string, l.valor as unknown]))
      return Object.fromEntries(
        CHAVES_CAPACIDADE.map((c) => [c, capacidadeLigada(c, gravadas.get(c))])
      ) as Record<Capacidade, boolean>
    }
  })
}

/** Liga ou desliga uma capacidade da empresa (só o god: é o que foi contratado). */
export function useDefinirCapacidade(): ReturnType<
  typeof useMutation<void, Error, { empresa_id: string; chave: Capacidade; ligada: boolean }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ empresa_id, chave, ligada }) => {
      const { error } = await supabase
        .from('empresa_capacidade')
        .upsert({ empresa_id, chave, valor: ligada }, { onConflict: 'empresa_id,chave' })
      if (error) throw error
    },
    onSuccess: (_r, v) => {
      // a tela mostra o novo valor na hora; a releitura confirma
      qc.setQueryData<Record<Capacidade, boolean>>(['capacidades', v.empresa_id], (antes) =>
        antes ? { ...antes, [v.chave]: v.ligada } : antes
      )
      void qc.invalidateQueries({ queryKey: ['capacidades', v.empresa_id] })
    }
  })
}

export interface Integracao {
  id: string
  empresa_id: string
  tipo: 'siga'
  config: { host?: string; porta?: number; banco?: string; usuario?: string }
  ativa: boolean
  conectado_em: string
}

export function useIntegracao(
  empresaId: string | null | undefined,
  tipo: Integracao['tipo']
): ReturnType<typeof useQuery<Integracao | null>> {
  return useQuery({
    queryKey: ['integracao', empresaId, tipo],
    enabled: !!empresaId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao')
        .select('id, empresa_id, tipo, config, ativa, conectado_em')
        .eq('empresa_id', empresaId!)
        .eq('tipo', tipo)
        .maybeSingle()
      if (error) throw error
      return (data as Integracao | null) ?? null
    }
  })
}

/** O que o diagnóstico do SIGA devolve: a estrutura das tabelas e como elas estão preenchidas. */
export interface DiagnosticoSiga {
  banco: string
  versao: string
  usuario: string
  permissoes: string[]
  tabelas: Array<{ tabela: string; linhas: string | null }>
  tabelas_detalhadas: string[]
  colunas: Array<{ tabela: string; coluna: string; tipo: string; nulo: string; chave: string }>
  chaves_estrangeiras: Array<{ tabela: string; coluna: string; ref_tabela: string }>
  gatilhos: unknown[]
  uso: Record<string, { linhas_lidas: number } | undefined>
  tem_producao: boolean
  tem_foto: boolean
}

export interface ExecucaoIntegracao {
  id: string
  acao: string
  iniciado_em: string
  terminado_em: string | null
  ok: boolean | null
  erro: string | null
  resumo: DiagnosticoSiga | null
}

/** A última execução de uma ação do conector (hoje, o diagnóstico). */
export function useUltimaExecucao(
  integracaoId: string | null | undefined,
  acao: string
): ReturnType<typeof useQuery<ExecucaoIntegracao | null>> {
  return useQuery({
    queryKey: ['integracao-execucao', integracaoId, acao],
    enabled: !!integracaoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao_execucao')
        .select('id, acao, iniciado_em, terminado_em, ok, erro, resumo')
        .eq('integracao_id', integracaoId!)
        .eq('acao', acao)
        .order('iniciado_em', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return (data as ExecucaoIntegracao | null) ?? null
    }
  })
}

export interface CredencialSigaForm {
  host: string
  porta: number | null
  banco: string
  usuario: string
  senha: string
}

type AcaoSiga =
  | ({ acao: 'conectar'; empresa_id: string } & CredencialSigaForm)
  | { acao: 'desconectar'; empresa_id: string }
  | { acao: 'diagnostico'; empresa_id: string }

/** Chama o conector do SIGA no servidor. O erro vem com a mensagem pronta para a tela. */
export function useSiga(): ReturnType<
  typeof useMutation<{ ok: true; resumo?: DiagnosticoSiga }, Error, AcaoSiga>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body) => {
      const { data, error } = await supabase.functions.invoke('siga', { body })
      if (error) {
        const ctx = (error as { context?: Response }).context
        const corpo = ctx
          ? ((await ctx.json().catch(() => null)) as { error?: string } | null)
          : null
        throw new Error(corpo?.error ?? error.message)
      }
      if (!data?.ok) throw new Error(data?.error ?? 'Falha no conector do SIGA')
      return data
    },
    // cada tela mostra o erro no próprio lugar (sem o aviso global repetido)
    onError: () => undefined,
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: ['integracao', v.empresa_id] })
      void qc.invalidateQueries({ queryKey: ['integracao-execucao'] })
    }
  })
}

// ── Capacidades do escopo atual (o menu esconde o que a empresa não tem) ──────────────────────────────────────

/** As capacidades da empresa em uso (a do usuário, ou a que o god escolheu). `null` enquanto carrega. */
export function useCapacidadesDoEscopo(): Record<Capacidade, boolean> | null {
  const { empresaId } = useCurrentScope()
  return useCapacidades(empresaId).data ?? null
}

// ── Vínculo da obra com o SIGA e de-para ───────────────────────────────────────────────────────────────────

/** Chama o conector e devolve o corpo; o erro vem com a mensagem pronta para a tela. */
async function chamarSiga<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('siga', { body })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const corpo = ctx ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null
    throw new Error(corpo?.error ?? error.message)
  }
  if (!data?.ok) throw new Error(data?.error ?? 'Falha no conector do SIGA')
  return data as T
}

export interface ResumoSyncSiga {
  lidos: number
  novos: number
  alterados: number
  iguais: number
  removidos: number
  erros: Array<{ externo_id: number; erro: string }>
}

export interface VinculoSiga {
  obra_id: string
  externo_projeto_id: number
  externo_projeto_codigo: string | null
  data_corte: string | null
  gravacao: 'desligada' | 'simulacao' | 'ligada'
  /** Carreteiro do SIGA no app de campo (cada módulo tem o seu modo). */
  gravacao_carreteiro: 'desligada' | 'simulacao' | 'ligada'
  /** Parte Diária do SIGA no app de campo. */
  gravacao_parte_diaria: 'desligada' | 'simulacao' | 'ligada'
  ultimo_sync_em: string | null
  ultimo_sync_ok: boolean | null
  ultimo_sync_resumo: ResumoSyncSiga | null
  ultimo_sync_erro: string | null
}

/** O vínculo da obra com um projeto do SIGA, ou null se a produção dela é lançada aqui. */
export function useVinculoSiga(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<VinculoSiga | null>> {
  return useQuery({
    queryKey: ['siga', 'vinculo', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao_obra')
        .select(
          'obra_id, externo_projeto_id, externo_projeto_codigo, data_corte, gravacao, gravacao_carreteiro, gravacao_parte_diaria, ultimo_sync_em, ultimo_sync_ok, ultimo_sync_resumo, ultimo_sync_erro'
        )
        .eq('obra_id', obraId!)
        .maybeSingle()
      if (error) throw error
      return (data as VinculoSiga | null) ?? null
    }
  })
}

export type TipoDePara = 'servico' | 'equipe' | 'encarregado' | 'local'

/**
 * O número que vai ao SIGA de um serviço: a quantidade daqui ÷ fator (como sempre) ou, em serviço com forma de
 * medir, o comprimento (m), a área (m²) ou o volume (m³) do lançamento.
 */
export type MedidaSiga = 'quantidade' | 'comprimento' | 'area' | 'volume'

export const MEDIDAS_SIGA: Array<{ valor: MedidaSiga; rotulo: string; unidade: string | null }> = [
  { valor: 'quantidade', rotulo: 'Quantidade', unidade: null },
  { valor: 'comprimento', rotulo: 'Extensão (m)', unidade: 'm' },
  { valor: 'area', rotulo: 'Área (m²)', unidade: 'm²' },
  { valor: 'volume', rotulo: 'Volume (m³)', unidade: 'm³' }
]

/** As medidas que a forma de medir do serviço daqui dá (área precisa da largura; volume, das dimensões). */
export function medidasDaForma(modo: string | null | undefined): MedidaSiga[] {
  if (modo === 'dimensoes') return ['quantidade', 'comprimento', 'area', 'volume']
  if (modo === 'extensao_largura') return ['quantidade', 'comprimento', 'area']
  if (modo === 'extensao') return ['quantidade', 'comprimento']
  return ['quantidade']
}

/**
 * A unidade do serviço no SIGA não é a da medida escolhida (o nome lá é texto livre: "m2", "M²", "m²"…)? Devolve
 * o aviso, ou null. A mesma conta do banco (siga_de_para_salvar), que só avisa e não recusa.
 */
export function avisoDeUnidade(
  medida: MedidaSiga,
  unidade: string | null | undefined
): string | null {
  if (medida === 'quantidade') return null
  const u = (unidade ?? '')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/[\s.]/g, '')
    .toLowerCase()
  const esperadas: Record<Exclude<MedidaSiga, 'quantidade'>, string[]> = {
    comprimento: ['m', 'ml', 'metro', 'metros', 'metrolinear'],
    area: ['m2', 'mq', 'metroquadrado', 'metrosquadrados'],
    volume: ['m3', 'metrocubico', 'metroscubicos']
  }
  if (esperadas[medida].includes(u)) return null
  const vai = MEDIDAS_SIGA.find((m) => m.valor === medida)!.unidade
  return unidade
    ? `No SIGA o serviço está em "${unidade}", e vai receber ${vai}: confira a unidade de lá.`
    : `A unidade do serviço no SIGA não veio, e ele vai receber ${vai}: confira a unidade de lá.`
}

export interface DeParaSiga {
  tipo: TipoDePara
  externo_id: number
  externo_nome: string
  externo_unidade: string | null
  interno_id: string | null
  fator_conversao: number
  /** serviço: o número que vai ao SIGA */
  medida: MedidaSiga
  principal: boolean
  ignorado: boolean
  /** serviço: o trecho do SIGA em que este vínculo vale (regra por local); nulo = o vínculo geral */
  externo_local_id: number | null
  externo_local_nome: string | null
}

export function useDeParaSiga(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<DeParaSiga[]>> {
  return useQuery({
    queryKey: ['siga', 'de-para', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao_de_para')
        .select(
          'tipo, externo_id, externo_nome, externo_unidade, interno_id, fator_conversao, medida, principal, ignorado, externo_local_id, externo_local_nome'
        )
        .eq('obra_id', obraId!)
        .order('externo_nome')
        .limit(2000)
      if (error) throw error
      return (data ?? []).map((d) => ({
        ...d,
        externo_id: Number(d.externo_id),
        externo_local_id: d.externo_local_id == null ? null : Number(d.externo_local_id),
        fator_conversao: Number(d.fator_conversao),
        medida: (d.medida ?? 'quantidade') as MedidaSiga
      })) as DeParaSiga[]
    }
  })
}

export interface CadastroSiga {
  id: number
  nome: string
  lancamentos: number
  ultimo: string | null
  unidade?: string | null
  material?: string | null
  encarregado_id?: number | null
  encarregado?: string | null
  /** Serviço do Carreteiro (viagens), e não da Produção: `lancamentos` conta as viagens. */
  carreteiro?: boolean
  /** Serviço: os trechos do SIGA em que foi lançado, do mais usado ao menos (para o vínculo por local). */
  locais?: Array<{ id: number; lancamentos: number }>
}
export interface CadastrosSiga {
  servicos: CadastroSiga[]
  equipes: CadastroSiga[]
  encarregados: CadastroSiga[]
  locais: CadastroSiga[]
}

/** O que o projeto usa no SIGA (lido de lá na hora). */
export function useCadastrosSiga(
  obraId: string | null | undefined,
  ativo: boolean
): ReturnType<typeof useQuery<CadastrosSiga>> {
  return useQuery({
    queryKey: ['siga', 'cadastros', obraId],
    enabled: !!obraId && ativo,
    staleTime: 5 * 60_000,
    queryFn: () => chamarSiga<CadastrosSiga>({ acao: 'cadastros', obra_id: obraId })
  })
}

export interface ProjetoSiga {
  id: number
  codigo: string
  obras: string | null
}

export function useProjetosSiga(
  obraId: string | null | undefined,
  ativo: boolean
): ReturnType<typeof useQuery<ProjetoSiga[]>> {
  return useQuery({
    queryKey: ['siga', 'projetos', obraId],
    enabled: !!obraId && ativo,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      (await chamarSiga<{ projetos: ProjetoSiga[] }>({ acao: 'projetos', obra_id: obraId }))
        .projetos
  })
}

export interface OpcaoInterna {
  id: string
  nome: string
  /** Serviço do orçamento parametrizado como "lançado por viagens" (recebe as viagens do carreteiro como produção). */
  porViagens?: boolean
  /** Serviço: a forma de medir (quantidade, extensao, extensao_largura, dimensoes, contagem). */
  modoMedicao?: string
}

/** Os cadastros do InfraWork que recebem o vínculo: serviços do orçamento com composição, equipes, encarregados e locais. */
export function useInternosDaObra(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<Record<TipoDePara, OpcaoInterna[]>>> {
  return useQuery({
    queryKey: ['siga', 'internos', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const [servicos, equipes, encarregados, locais] = await Promise.all([
        supabase
          .from('item_orcamentario')
          .select('id, descricao, unidade_referencia')
          .eq('obra_id', obraId!)
          .eq('tipo', 'servico_grupo')
          .not('servico_id', 'is', null)
          .order('descricao'),
        supabase.from('equipe').select('id, nome').eq('obra_id', obraId!).order('nome'),
        supabase.from('encarregado').select('id, nome').eq('obra_id', obraId!).order('nome'),
        supabase.from('obra_trecho').select('id, nome').eq('obra_id', obraId!).order('ordem')
      ])
      for (const r of [servicos, equipes, encarregados, locais]) if (r.error) throw r.error
      const parametros = await supabase
        .from('servico_parametro')
        .select('item_orcamentario_id, modo_lancamento, modo_medicao')
        .eq('obra_id', obraId!)
      if (parametros.error) throw parametros.error
      const parametro = new Map(
        (parametros.data ?? []).map((p) => [
          p.item_orcamentario_id as string,
          p as { modo_lancamento: string; modo_medicao: string | null }
        ])
      )
      return {
        servico: (servicos.data ?? []).map((s) => ({
          id: s.id as string,
          nome: `${s.descricao}${s.unidade_referencia ? ` (${s.unidade_referencia})` : ''}`,
          porViagens: parametro.get(s.id as string)?.modo_lancamento === 'viagens',
          modoMedicao: parametro.get(s.id as string)?.modo_medicao ?? 'quantidade'
        })),
        equipe: (equipes.data ?? []) as OpcaoInterna[],
        encarregado: (encarregados.data ?? []) as OpcaoInterna[],
        local: (locais.data ?? []) as OpcaoInterna[]
      }
    }
  })
}

export type AcaoVinculoSiga =
  | {
      acao: 'vincular'
      obra_id: string
      projeto_id: number
      projeto_codigo: string
      data_corte: string | null
    }
  | { acao: 'desvincular'; obra_id: string }
  | { acao: 'sincronizar'; obra_id: string }
  | { acao: 'de_para'; obra_id: string; linhas: Array<Record<string, unknown>> }

export interface RetornoVinculoSiga {
  resumo?: ResumoSyncSiga
  criados?: number
  gravados?: number
  /** de-para: o que vale conferir (a unidade do serviço no SIGA que não é a da medida escolhida) */
  avisos?: string[]
}

/** As gravações do vínculo. Tudo que muda aqui muda a produção da obra: as telas de produção são relidas. */
export function useVinculoSigaAcao(): ReturnType<
  typeof useMutation<RetornoVinculoSiga, Error, AcaoVinculoSiga>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (a) => {
      if (a.acao === 'sincronizar')
        return chamarSiga<RetornoVinculoSiga>({ acao: 'sincronizar', obra_id: a.obra_id })
      const chamada =
        a.acao === 'vincular'
          ? supabase.rpc('siga_vincular_obra', {
              _obra_id: a.obra_id,
              _projeto_id: a.projeto_id,
              _projeto_codigo: a.projeto_codigo,
              _data_corte: a.data_corte
            })
          : a.acao === 'desvincular'
            ? supabase.rpc('siga_desvincular_obra', { _obra_id: a.obra_id })
            : supabase.rpc('siga_de_para_salvar', { _obra_id: a.obra_id, _linhas: a.linhas })
      const { data, error } = await chamada
      if (error) throw new Error(error.message)
      return (data ?? {}) as RetornoVinculoSiga
    },
    // cada tela mostra o erro no próprio lugar
    onError: () => undefined,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['siga'] })
      void qc.invalidateQueries({ queryKey: ['acompanhamento'] })
      void qc.invalidateQueries({ queryKey: ['prontidao'] })
    }
  })
}

// ── Usuários do SIGA ───────────────────────────────────────────────────────────────────────────────────────

export interface UsuarioSiga {
  id: number
  login: string
  nome: string
}

export interface VinculoUsuarioSiga {
  user_id: string
  externo_id: number
  externo_login: string
  externo_nome: string
  /** `login`: entra no app de campo com o usuário do SIGA; `vinculo`: conta do InfraWork ligada pelo administrador. */
  origem: 'login' | 'vinculo'
  /** Continua ativo no SIGA (conferido na entrada e a cada rodada automática). */
  ativo: boolean
}

/** Quem do InfraWork está ligado a um usuário do SIGA (lido do nosso banco). */
export function useVinculosUsuarioSiga(
  ativo: boolean
): ReturnType<typeof useQuery<VinculoUsuarioSiga[]>> {
  return useQuery({
    queryKey: ['siga', 'usuarios-vinculos'],
    enabled: ativo,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao_usuario')
        .select('user_id, externo_id, externo_login, externo_nome, origem, ativo')
      if (error) throw error
      return (data ?? []) as VinculoUsuarioSiga[]
    }
  })
}

/** Os usuários ativos do SIGA da empresa (lidos de lá na hora). */
export function useUsuariosSiga(
  empresaId: string | null | undefined,
  ativo: boolean
): ReturnType<typeof useQuery<UsuarioSiga[]>> {
  return useQuery({
    queryKey: ['siga', 'usuarios', empresaId],
    enabled: !!empresaId && ativo,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      (await chamarSiga<{ usuarios: UsuarioSiga[] }>({ acao: 'usuarios', empresa_id: empresaId }))
        .usuarios
  })
}

/** Liga um usuário do InfraWork a um usuário do SIGA (`externo_id` nulo desfaz). O nome gravado é o do SIGA. */
export function useVincularUsuarioSiga(): ReturnType<
  typeof useMutation<
    unknown,
    Error,
    { empresa_id: string; user_id: string; externo_id: number | null }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v) => chamarSiga({ acao: 'vincular_usuario', ...v }),
    // o diálogo mostra o erro no próprio lugar
    onError: () => undefined,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['siga', 'usuarios-vinculos'] })
    }
  })
}

// ── Gravação no SIGA: modo da obra e fila de envios ────────────────────────────────────────────────────────

export type ModoGravacaoSiga = VinculoSiga['gravacao']
/** O que grava no SIGA: a Produção (web e app) e os dois módulos do app de campo. */
export type ModuloSiga = 'producao' | 'carreteiro' | 'parte_diaria'

export interface EnvioSiga {
  id: number
  /** o lançamento do InfraWork */
  registro_id: string
  operacao: 'gravar' | 'excluir'
  estado: 'pendente' | 'enviado' | 'simulado' | 'erro' | 'descartado'
  simulacao: boolean
  tentativas: number
  erro: string | null
  /** O que foi (ou, em simulação, seria) gravado no SIGA. */
  enviado: Record<string, unknown> | null
  rotulo: string | null
  created_at: string
  processado_em: string | null
}

/** Os últimos envios da obra ao SIGA: o que está para ir, o que falhou e o que foi (ou seria) gravado. */
export function useFilaSiga(
  obraId: string | null | undefined,
  ativo: boolean
): ReturnType<typeof useQuery<EnvioSiga[]>> {
  return useQuery({
    queryKey: ['siga', 'fila', obraId],
    enabled: !!obraId && ativo,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao_saida')
        .select(
          'id, registro_id, operacao, estado, simulacao, tentativas, erro, enviado, rotulo, created_at, processado_em'
        )
        .eq('obra_id', obraId!)
        .neq('estado', 'descartado')
        .order('id', { ascending: false })
        .limit(60)
      if (error) throw error
      return (data ?? []) as EnvioSiga[]
    }
  })
}

/**
 * Lançamento feito aqui, de serviço com forma de medir, que alguém alterou no SIGA web: a leitura não reescreve a
 * quantidade nem as medidas daqui e deixa a marca. `qtd` é o número lá; `enviado`, o que foi daqui.
 */
export interface DivergenciaSiga {
  em: string | null
  qtd: number | null
  enviado: number | null
  /** o serviço de lá, quando foi trocado no SIGA */
  servico?: string | null
  /** o trecho de lá, quando foi trocado no SIGA */
  trecho?: string | null
}

/** Os lançamentos da obra com a marca "alterado no SIGA", pelo id do lançamento. */
export function useDivergenciasSiga(
  obraId: string | null | undefined,
  ativo: boolean
): ReturnType<typeof useQuery<Map<string, DivergenciaSiga>>> {
  return useQuery({
    queryKey: ['siga', 'divergencias', obraId],
    enabled: !!obraId && ativo,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vw_acompanhamento_producao_enriquecida')
        .select('id, divergente_siga')
        .eq('obra_id', obraId!)
        .not('divergente_siga', 'is', null)
        .order('id')
        .limit(500)
      if (error) throw error
      return new Map(
        (data ?? []).map((d) => [d.id as string, d.divergente_siga as DivergenciaSiga])
      )
    }
  })
}

/** "Alterado no SIGA": o que a marca diz, numa frase. */
export function textoDaDivergencia(d: DivergenciaSiga, unidade?: string | null): string {
  const n = (v: number | null): string =>
    v == null
      ? '—'
      : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const partes = [
    `no SIGA está ${n(d.qtd)}${unidade ? ` ${unidade}` : ''}; daqui foi ${n(d.enviado)}`,
    d.servico ? `serviço lá: ${d.servico}` : null,
    d.trecho ? `trecho lá: ${d.trecho}` : null
  ].filter(Boolean)
  const desde = d.em ? ` (desde ${new Date(d.em).toLocaleDateString('pt-BR')})` : ''
  return `Alterado no SIGA web${desde}: ${partes.join('; ')}. A quantidade e as medidas daqui não mudaram; altere o lançamento aqui para reenviar, ou corrija lá.`
}

export type AcaoGravacaoSiga =
  | { acao: 'modo'; obra_id: string; modo: ModoGravacaoSiga; modulo?: ModuloSiga }
  | { acao: 'enviar'; obra_id: string }
  | { acao: 'reenviar'; obra_id: string; id?: number }
  | { acao: 'descartar'; obra_id: string; id: number }

/** Liga, simula ou desliga a gravação; pede o envio da fila; tenta de novo ou desiste de um envio que falhou. */
export function useGravacaoSigaAcao(): ReturnType<
  typeof useMutation<{ resumo?: ResumoEnvioSiga }, Error, AcaoGravacaoSiga>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (a) => {
      if (a.acao === 'enviar')
        return chamarSiga<{ resumo: ResumoEnvioSiga }>({ acao: 'enviar', obra_id: a.obra_id })
      const { error } =
        a.acao === 'modo'
          ? await supabase.rpc('siga_gravacao_definir', {
              _obra_id: a.obra_id,
              _modo: a.modo,
              _modulo: a.modulo ?? 'producao'
            })
          : a.acao === 'reenviar'
            ? await supabase.rpc('siga_saida_reenviar', { _obra_id: a.obra_id, _id: a.id ?? null })
            : await supabase.rpc('siga_saida_descartar', { _obra_id: a.obra_id, _id: a.id })
      if (error) throw new Error(error.message)
      if (a.acao === 'reenviar')
        return chamarSiga<{ resumo: ResumoEnvioSiga }>({ acao: 'enviar', obra_id: a.obra_id })
      return {}
    },
    // a tela mostra o erro no próprio lugar
    onError: () => undefined,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['siga'] })
      void qc.invalidateQueries({ queryKey: ['acompanhamento'] })
    }
  })
}

export interface ResumoEnvioSiga {
  enviados: number
  simulados: number
  erros: number
  falhas: Array<{ id: number; erro: string }>
}

// ── Carreteiro e Parte Diária: o que o app de campo enviou ao SIGA ─────────────────────────────────────────

export interface DocumentoSiga {
  id: string
  tipo: 'carreteiro' | 'parte_diaria_mve' | 'parte_diaria_epp'
  data: string | null
  /**
   * enviado (gravado no SIGA), simulado (conferido, sem gravar), aguardando (ficha de carreteiro de frota própria
   * guardada até a parte diária do dia existir) ou recusado (a espera terminou sem gravar: expirou, ou o SIGA
   * recusou na hora de anexar).
   */
  estado: 'enviado' | 'simulado' | 'aguardando' | 'recusado'
  rotulo: string | null
  /**
   * O que foi respondido ao app: número e valor da ficha, números no SIGA. Na ficha que espera, `motivo` (o que
   * falta); na recusada, `error` (código e mensagem).
   */
  resposta: Record<string, unknown> | null
  /** As linhas gravadas (ou, em simulação e na espera, as que seriam). */
  enviado: Record<string, unknown> | null
  created_at: string
  usuario: { nome: string } | null
}

/** As fichas de carreteiro e partes diárias que o app de campo enviou para a obra. */
export function useDocumentosSiga(
  obraId: string | null | undefined,
  ativo: boolean
): ReturnType<typeof useQuery<DocumentoSiga[]>> {
  return useQuery({
    queryKey: ['siga', 'documentos', obraId],
    enabled: !!obraId && ativo,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('integracao_documento')
        .select(
          'id, tipo, data, estado, rotulo, resposta, enviado, created_at, usuario:usuario_id ( nome )'
        )
        .eq('obra_id', obraId!)
        .order('created_at', { ascending: false })
        .limit(300)
      if (error) throw error
      return (data ?? []) as unknown as DocumentoSiga[]
    }
  })
}
