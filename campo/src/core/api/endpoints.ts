import { BUCKET_FOTOS, SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '@/core/supabase'
import type {
  PainelDto,
  CatalogoDto,
  EixoDto,
  FichaDto,
  FotoMetaDto,
  ObraDto,
  PosicaoConfigDto,
  PosicaoRegistroDto,
  ProducaoBatchResponse,
  ProducaoRegistroDto,
} from '@/types/dtos'
import type { CampoDemandasDto, DemandaRegistroDto } from '@/types/demandas'
import type { CampoProgramacaoDto, ProgramacaoRegistroDto } from '@/types/programacao'
import type { CampoJornadaDto, JornadaBatchResponse, JornadaRegistroDto } from '@/types/jornada'
import type { CampoExecucoesDto, ExecucaoBatchResponse, ExecucaoRegistroDto } from '@/types/execucao'
import type { AtivoEstoqueDto, ConsumoDto } from '@/types/estoque'
import { lerAtivoEstoque, lerConsumo } from '@/features/estoque/lib'
import type {
  EnvioCarreteiroResposta,
  FichaCarreteiroSigaDto,
  FichasPropriasNoServidor,
  PrecheckCarreteiro,
} from '@/features/carreteiroSiga/tipos'
import { lerErroSigaCampo } from '@/features/carreteiroSiga/recusa'
import {
  lerPacoteCarreteiro,
  type PacoteCarreteiroLido,
} from '@/features/carreteiroSiga/pacoteCarreteiro'
import {
  VERSAO_DO_PACOTE_PD,
  lerPacotePd,
  type PacotePdLido,
} from '@/features/parteDiariaSiga/pacoteParteDiaria'
import { lerContexto } from '@/features/parteDiariaSiga/leitura'
import type {
  ContextoParteDiaria,
  EnvioParteDiariaResposta,
  LancamentoEppDto,
  LancamentoMveDto,
} from '@/features/parteDiariaSiga/tipos'
import { ApiError, comPrazo, paraApiError } from './fetchClient'

/**
 * Camada de API do app de campo: o InfraWork Web (Supabase) no lugar do backend Fastify/SIGA do Monito.
 * Leituras com prazo curto (sinal fraco = "offline" e a tela usa o cache local); envios com prazo folgado
 * (abortar cedo um envio que o servidor gravou só gera reenvio — que é idempotente, mas desperdiça dados).
 */
const PRAZO_LEITURA = 20_000
const PRAZO_ENVIO = 90_000
const PRAZO_UPLOAD = 5 * 60_000
/** os pacotes do Carreteiro e da Parte Diária juntam várias consultas ao SIGA numa resposta só */
const PRAZO_PACOTE = 60_000
/**
 * Conferência de melhor esforço (a tela já tem o que precisa no aparelho): com sinal fraco desiste logo, e o
 * lançamento segue com o que está guardado. O servidor confere tudo no envio.
 */
export const PRAZO_CONFERENCIA = 8_000
/** prazo para o cliente entregar a sessão: com o token vencido ele tenta renovar, e sem rota isso demora */
const PRAZO_SESSAO = 8_000

/**
 * Antes de qualquer chamada: sem rede o aparelho nem tenta (a chamada vira "offline" na hora, e o lançamento segue
 * para a fila), e a sessão é pedida ao cliente com prazo curto. O token de acesso vence em uma hora; sem isso, quem
 * estava sem sinal havia mais tempo esperava o cliente do Supabase insistir na renovação por dezenas de segundos
 * antes de cada chamada, e gravar um lançamento ficava parado em "Salvando…".
 */
async function sessaoParaChamar(): Promise<Awaited<ReturnType<typeof supabase.auth.getSession>>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(0, 'Sem conexão com o servidor')
  }
  return comPrazo(supabase.auth.getSession(), PRAZO_SESSAO)
}

async function rpc<T>(nome: string, args: Record<string, unknown>, prazo: number): Promise<T> {
  try {
    await sessaoParaChamar()
    const { data, error } = await comPrazo(supabase.rpc(nome, args), prazo)
    if (error) throw error
    return data as T
  } catch (e) {
    throw paraApiError(e)
  }
}

export interface LoginResultado {
  userId: string
  email: string
  nome: string
  role: string
  empresaId: string | null
  /** Senha provisória (dada por quem criou ou redefiniu): define a dele antes de lançar. */
  trocarSenha: boolean
  accessToken: string
  expiresAtEpochMs: number
}

/**
 * Entrada com o usuário do sistema da empresa (o SIGA): a função `siga-login` confere a senha lá e devolve uma
 * sessão normal do InfraWork, que passa a valer neste aparelho.
 */
async function entrarPeloSistemaDaEmpresa(usuario: string, senha: string) {
  let resposta: Response
  try {
    resposta = await comPrazo(
      fetch(`${SUPABASE_URL}/functions/v1/siga-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ usuario, senha }),
      }),
      PRAZO_LEITURA,
    )
  } catch (e) {
    throw paraApiError(e)
  }
  const corpo = (await resposta.json().catch(() => null)) as {
    access_token?: string
    refresh_token?: string
    error?: string
  } | null
  if (!resposta.ok || !corpo?.access_token || !corpo.refresh_token) {
    // 401 e 403 aparecem na tela como vieram; o resto vira "tente de novo"
    const recusa = [400, 401, 403, 404, 429].includes(resposta.status)
    throw new ApiError(
      recusa ? (resposta.status === 401 ? 401 : 403) : resposta.status || 500,
      corpo?.error ?? 'Não foi possível entrar agora. Tente de novo.',
    )
  }
  const { data, error } = await supabase.auth.setSession({
    access_token: corpo.access_token,
    refresh_token: corpo.refresh_token,
  })
  if (error || !data.session) throw paraApiError(error ?? new Error('Falha no login'))
  return data.session
}

export const authEndpoints = {
  /** `identificador`: o e-mail do InfraWork ou, sem "@", o usuário do sistema da empresa. */
  async login(identificador: string, senha: string): Promise<LoginResultado> {
    const peloSistemaDaEmpresa = !identificador.includes('@')
    const email = identificador
    let s
    if (peloSistemaDaEmpresa) s = await entrarPeloSistemaDaEmpresa(identificador, senha)
    else {
      let res
      try {
        res = await comPrazo(
          supabase.auth.signInWithPassword({ email, password: senha }),
          PRAZO_LEITURA,
        )
      } catch (e) {
        throw paraApiError(e)
      }
      if (res.error || !res.data.session) {
        const m = res.error?.message ?? ''
        if (/invalid login|invalid credentials/i.test(m))
          throw new ApiError(401, 'E-mail ou senha inválidos')
        throw paraApiError(res.error ?? new Error('Falha no login'))
      }
      s = res.data.session
    }
    const { data: perfil, error } = await supabase
      .from('profiles')
      .select('nome, role, empresa_id, ativo, trocar_senha')
      .eq('id', s.user.id)
      .single()
    if (error || !perfil) throw paraApiError(error ?? new Error('Perfil não encontrado'))
    if (!perfil.ativo) {
      await supabase.auth.signOut()
      throw new ApiError(403, 'Usuário inativo')
    }
    if (perfil.role === 'cliente') {
      await supabase.auth.signOut()
      throw new ApiError(403, 'Este usuário não lança produção')
    }
    return {
      userId: s.user.id,
      // quem entra com o usuário da empresa vê esse usuário na tela, não o endereço interno da conta
      email: peloSistemaDaEmpresa ? identificador : (s.user.email ?? email),
      nome: (perfil.nome as string) || email,
      role: perfil.role as string,
      empresaId: (perfil.empresa_id as string | null) ?? null,
      // quem entra pelo sistema da empresa não tem senha no InfraWork
      trocarSenha: !peloSistemaDaEmpresa && perfil.trocar_senha === true,
      accessToken: s.access_token,
      expiresAtEpochMs: (s.expires_at ?? 0) * 1000,
    }
  },
  async logout(): Promise<void> {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined)
  },
  /**
   * Define ou troca a senha de quem está no aparelho (Edge Function trocar-senha). Sem `senhaAtual` só vale com a
   * senha provisória; o servidor confere. O erro traz o código para pôr a mensagem no campo certo. A troca encerra
   * as sessões da pessoa nos outros aparelhos; este entra de novo com a senha nova.
   */
  async trocarSenha(senhaNova: string, senhaAtual?: string): Promise<void> {
    const token = await tokenDaSessao()
    const email = (await sessaoParaChamar()).data.session?.user.email
    if (!email) throw new ApiError(401, 'Sua sessão terminou. Entre de novo.')
    let resposta: Response
    try {
      resposta = await comPrazo(
        fetch(`${SUPABASE_URL}/functions/v1/trocar-senha`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ senha_nova: senhaNova, ...(senhaAtual ? { senha_atual: senhaAtual } : {}) }),
        }),
        PRAZO_LEITURA,
      )
    } catch (e) {
      throw e instanceof ApiError ? e : new ApiError(0, 'Sem conexão com o servidor')
    }
    if (resposta.ok) {
      // trocar a senha encerra as sessões da pessoa em todos os aparelhos: este entra de novo com a nova (o token
      // novo chega à sessão do app pelo SIGNED_IN, em authBridge)
      const { error } = await supabase.auth.signInWithPassword({ email, password: senhaNova })
      if (error) throw new ApiError(401, 'Senha trocada. Entre de novo com a nova senha.', 'entrar_de_novo')
      return
    }
    const corpo = (await resposta.json().catch(() => null)) as { error?: string; code?: string } | null
    throw new ApiError(
      resposta.status,
      corpo?.error ?? 'Não foi possível trocar a senha. Tente de novo.',
      corpo?.code ?? 'falha',
    )
  },
}

export const catalogEndpoints = {
  /** Obras em que o usuário pode lançar. */
  obras: () => rpc<ObraDto[]>('campo_obras', {}, PRAZO_LEITURA),
  /** Catálogo da obra (serviços parametrizados, equipes, encarregados, locais, frota, origens/destinos, rotas). */
  catalogo: (obraId: string) =>
    rpc<CatalogoDto>('campo_catalogo', { _obra_id: obraId }, PRAZO_LEITURA),
  /**
   * Os eixos dos locais com traçado (pontos a cada 50 m e marcos de km), para o km pela posição do celular. O
   * catálogo só traz a versão de cada eixo; o app busca aqui quando ela muda.
   */
  eixos: (obraId: string) => rpc<EixoDto[]>('campo_eixos', { _obra_id: obraId }, PRAZO_LEITURA),
  /** Visão estratégica da obra (só god, adm e engenheiro — o servidor confere). */
  painel: (obraId: string) => rpc<PainelDto>('campo_painel', { _obra_id: obraId }, PRAZO_LEITURA),
  /**
   * Tanques e depósitos em uso na obra, com saldo, nível, status e autonomia (`vw_estoque_saldo`, a mesma view do
   * web; a regra de acesso do banco deixa a equipe da obra ler).
   */
  async estoque(obraId: string): Promise<AtivoEstoqueDto[]> {
    try {
      await sessaoParaChamar()
      const { data, error } = await comPrazo(
        supabase
          .from('vw_estoque_saldo')
          .select(
            'id,tipo,nome,material,unidade,capacidade,estoque_minimo,saldo,nivel,ultimo_momento,leitura_momento,leitura_diferenca,saidas_14d,autonomia_dias,status',
          )
          .eq('obra_id', obraId)
          .eq('ativo', true)
          .order('nome')
          .order('id'),
        PRAZO_LEITURA,
      )
      if (error) throw error
      return ((data ?? []) as Array<Record<string, unknown>>).map(lerAtivoEstoque)
    } catch (e) {
      throw paraApiError(e)
    }
  },
  /** Consumo de materiais e combustível no período (pela composição × lançado × saída do estoque; migração 0091). */
  consumo: async (obraId: string, de: string, ate: string): Promise<ConsumoDto> =>
    lerConsumo(
      await rpc<unknown>('consumo_materiais', { _obra_id: obraId, _de: de, _ate: ate }, PRAZO_LEITURA),
    ),
  /**
   * Demandas do cliente na obra (migração 0082): os tipos e os itens pendentes e encerrados nos últimos 7 dias. Com a
   * versão guardada, o servidor responde só `sem_mudanca` quando nada mudou.
   */
  demandas: (obraId: string, versao: string | null) =>
    rpc<CampoDemandasDto>(
      'campo_demandas',
      { _obra_id: obraId, _versao: versao },
      PRAZO_LEITURA,
    ),
  /**
   * Programação semanal da obra (migração 0083): a semana atual e a próxima, com o executado de cada item. Com a
   * versão guardada, o servidor responde só `sem_mudanca` quando nada mudou.
   */
  programacao: (obraId: string, versao: string | null) =>
    rpc<CampoProgramacaoDto>(
      'campo_programacao',
      { _obra_id: obraId, _versao: versao },
      PRAZO_LEITURA,
    ),
  /** Se a obra registra a posição do aparelho desta conta, e com que intervalo e distância (migração 0115). */
  posicaoConfig: (obraId: string) =>
    rpc<PosicaoConfigDto>('campo_posicao_config', { _obra_id: obraId }, PRAZO_LEITURA),
  /** A abertura de jornada (migração 0122): as equipes da conta, o padrão de cada uma e a jornada de hoje. */
  jornada: (obraId: string) =>
    rpc<CampoJornadaDto>('campo_jornada', { _obra_id: obraId }, PRAZO_LEITURA),
  /** As tarefas em andamento das equipes da conta (migração 0128), e se a obra registra o tempo de execução. */
  execucoes: (obraId: string) =>
    rpc<CampoExecucoesDto>('campo_execucoes', { _obra_id: obraId }, PRAZO_LEITURA),
}

export const syncEndpoints = {
  producao: (registros: ProducaoRegistroDto[]) =>
    rpc<ProducaoBatchResponse>('campo_sync_producao', { _registros: registros }, PRAZO_ENVIO),

  ficha: (ficha: FichaDto) =>
    rpc<{ ficha_id: string; viagens: number; versao?: string }>(
      'campo_sync_ficha',
      { _ficha: ficha },
      PRAZO_ENVIO,
    ),

  /** Upload direto ao bucket (a política de storage confere a obra) + registro idempotente da foto. */
  async foto(meta: FotoMetaDto, arquivo: Blob): Promise<{ id: string; duplicada: boolean }> {
    try {
      await sessaoParaChamar()
      const up = await comPrazo(
        supabase.storage.from(BUCKET_FOTOS).upload(meta.storage_key, arquivo, {
          contentType: meta.mime,
          // sem upsert: o apontador só insere (não lê nem sobrescreve o bucket); reenvio cai em "já existe" = ok
          upsert: false,
        }),
        PRAZO_UPLOAD,
      )
      if (up.error && !/already exists|duplicate/i.test(up.error.message)) throw up.error
    } catch (e) {
      throw paraApiError(e)
    }
    return rpc('campo_registrar_foto', { _meta: meta }, PRAZO_ENVIO)
  },

  /** Atendimentos dos itens de demanda (idempotente pelo app_uuid; a produção ligada vai antes). */
  demandas: (registros: DemandaRegistroDto[]) =>
    rpc<ProducaoBatchResponse>('campo_sync_demanda', { _registros: registros }, PRAZO_ENVIO),

  /** O "concluir" dos trechos programados (idempotente pelo app_uuid; a produção e as fotos do trecho vão antes). */
  trechosConcluidos: (registros: ProgramacaoRegistroDto[]) =>
    rpc<ProducaoBatchResponse>('campo_sync_programacao', { _registros: registros }, PRAZO_ENVIO),

  /** As jornadas abertas ou corrigidas (uma por equipe e dia; lote de até 50; a recusa de uma não segura as outras). */
  jornadas: (registros: JornadaRegistroDto[]) =>
    rpc<JornadaBatchResponse>('campo_sync_jornada', { _jornadas: registros }, PRAZO_ENVIO),

  /** O início, as pausas e a finalização das tarefas (uma por tarefa; lote de até 50; a recusa de uma não segura as outras). */
  execucoes: (registros: ExecucaoRegistroDto[]) =>
    rpc<ExecucaoBatchResponse>('campo_sync_execucao', { _execucoes: registros }, PRAZO_ENVIO),

  /** As posições do aparelho (idempotente pelo app_uuid; lote de até 500). */
  posicoes: (registros: PosicaoRegistroDto[]) =>
    rpc<ProducaoBatchResponse>('campo_sync_posicoes', { _registros: registros }, PRAZO_ENVIO),

  /**
   * O arquivo de uma foto do bucket (a evidência que o cliente mandou, guardada para abrir sem sinal; a correção de
   * outro colega, para compartilhar). Quem lança na obra lê a pasta `demanda/` (migração 0082).
   */
  async baixarFoto(storageKey: string): Promise<Blob> {
    try {
      await sessaoParaChamar()
      const { data, error } = await comPrazo(
        supabase.storage.from(BUCKET_FOTOS).download(storageKey),
        PRAZO_PACOTE,
      )
      if (error || !data) throw error ?? new Error('Foto sem conteúdo')
      return data
    } catch (e) {
      throw paraApiError(e)
    }
  },

  /** URL assinada (15 min) de uma foto já enviada — quando o blob local foi descartado pelo navegador. */
  async fotoSignedUrl(storageKey: string): Promise<string> {
    try {
      await sessaoParaChamar()
      const { data, error } = await comPrazo(
        supabase.storage.from(BUCKET_FOTOS).createSignedUrl(storageKey, 15 * 60),
        PRAZO_LEITURA,
      )
      if (error || !data) throw error ?? new Error('sem URL')
      return data.signedUrl
    } catch (e) {
      throw paraApiError(e)
    }
  },
}

// ─── Módulos do SIGA (função `siga-campo`) ────────────────────────────────────────────────────────────────────

/**
 * Token da sessão do Supabase para chamar uma Edge Function. O cliente renova o token sozinho quando há rede; sem
 * rede (ou com o prazo estourado) vira "offline", e sem sessão vira 401 — nunca um erro que recuse uma ficha.
 */
async function tokenDaSessao(): Promise<string> {
  let lida: Awaited<ReturnType<typeof supabase.auth.getSession>>
  try {
    lida = await sessaoParaChamar()
  } catch (e) {
    const erro = paraApiError(e)
    throw erro.isOffline ? erro : new ApiError(0, 'Sem conexão com o servidor')
  }
  const token = lida.data.session?.access_token
  if (token) return token
  if (lida.error && paraApiError(lida.error).isOffline) {
    throw new ApiError(0, 'Sem conexão com o servidor')
  }
  throw new ApiError(401, 'Sessão expirada. Entre de novo.')
}

/**
 * Chamada à função `siga-campo`: o app fala só com ela, e ela fala com o SIGA. Toda ação leva a obra do InfraWork.
 * Recusa (4xx/5xx) vira `ApiError` com o código do servidor e, em `details`, o erro lido (viagem e campo apontados).
 */
async function sigaCampo<T>(
  acao: string,
  obraId: string,
  extra: Record<string, unknown>,
  prazo: number,
): Promise<T> {
  return (await sigaCampoComTamanho<T>(acao, obraId, extra, prazo)).corpo
}

/** A mesma chamada, com o tamanho da resposta em bytes (os pacotes guardam quanto pesam). */
async function sigaCampoComTamanho<T>(
  acao: string,
  obraId: string,
  extra: Record<string, unknown>,
  prazo: number,
): Promise<{ corpo: T; bytes: number }> {
  const token = await tokenDaSessao()
  let resposta: Response
  let texto: string
  try {
    // o prazo cobre a resposta inteira: com sinal fraco o corpo de um pacote pode demorar mais que o cabeçalho
    ;[resposta, texto] = await comPrazo(
      fetch(`${SUPABASE_URL}/functions/v1/siga-campo`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ acao, obra_id: obraId, ...extra }),
      }).then(async (r) => [r, await r.text()] as [Response, string]),
      prazo,
    )
  } catch (e) {
    // a chamada nem chegou a ter resposta: sem rede ou prazo estourado
    throw e instanceof ApiError ? e : new ApiError(0, 'Sem conexão com o servidor')
  }
  let corpo: unknown = null
  try {
    corpo = JSON.parse(texto)
  } catch {
    /* corpo que não é JSON: tratado abaixo como resposta inesperada */
  }
  if (!resposta.ok) {
    const erro = lerErroSigaCampo(resposta.status, corpo)
    throw new ApiError(resposta.status, erro.message, erro.code, erro)
  }
  // toda resposta boa da função traz `ok` (true ou, na conferência, false): sem ele não foi ela que respondeu.
  // Vira erro de servidor (5xx), que as leituras tratam como falha passageira e o envio tenta de novo.
  if (typeof (corpo as { ok?: unknown } | null)?.ok !== 'boolean') {
    throw new ApiError(502, 'O servidor respondeu de um jeito inesperado. Tente de novo.')
  }
  return { corpo: corpo as T, bytes: new Blob([texto]).size }
}

const lista = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

/**
 * Módulos do SIGA no app: o Carreteiro (caminhão de terceiro e da frota própria) e a Parte Diária. `dt` ausente =
 * hoje, no fuso de São Paulo (o servidor decide).
 */
export const sigaCampoEndpoints = {
  /**
   * Pacote do Carreteiro para uso sem sinal: as obras do SIGA, o chefe e os caminhões de cada obra, os serviços de
   * cada caminhão com a vigência do contrato, os locais de carga, os destinos e os equipamentos de carga, numa
   * chamada (e numa conexão com o SIGA). É o que o aparelho guarda (`core/offline`).
   */
  async carreteiroPacote(
    obraId: string,
    dt?: string,
  ): Promise<{ pacote: PacoteCarreteiroLido; bytes: number }> {
    const r = await sigaCampoComTamanho<unknown>('carreteiro_pacote', obraId, { dt }, PRAZO_PACOTE)
    return { pacote: lerPacoteCarreteiro(r.corpo), bytes: r.bytes }
  },

  /** Regras de cabeçalho (medição, transferência, contrato, retroativo) sem gravar. */
  async carreteiroPrecheck(
    obraId: string,
    obraSigaId: number,
    mveId: number,
    dt: string,
    prazo: number = PRAZO_LEITURA,
  ): Promise<PrecheckCarreteiro> {
    const r = await sigaCampo<Partial<PrecheckCarreteiro>>(
      'carreteiro_precheck',
      obraId,
      { obra_siga_id: obraSigaId, mve_id: mveId, dt },
      prazo,
    )
    return {
      ok: r.ok === true,
      proprio: r.proprio === true,
      chefe: r.chefe ?? null,
      transferenciaId: r.transferenciaId ?? null,
      bloqueios: lista(r.bloqueios),
      avisos: lista(r.avisos),
    }
  },

  /**
   * Grava a ficha no SIGA (ou só confere, na obra em simulação). Só vale como gravada com `ok: true` na resposta;
   * qualquer outra coisa é tentada de novo, sem risco: reenviar o mesmo id não duplica (o servidor devolve o que
   * respondeu da primeira vez). Caminhão de frota própria sem a parte diária do dia: o servidor aceita e guarda a
   * ficha (`aguardandoParteDiaria`).
   */
  async carreteiroEnviar(
    obraId: string,
    ficha: FichaCarreteiroSigaDto,
  ): Promise<EnvioCarreteiroResposta> {
    const r = await sigaCampo<EnvioCarreteiroResposta>(
      'carreteiro_enviar',
      obraId,
      { ficha },
      PRAZO_ENVIO,
    )
    if (r.ok !== true) {
      throw new ApiError(502, 'O servidor respondeu sem confirmar a gravação da ficha.')
    }
    return r
  },

  /**
   * Fichas de frota própria do usuário no servidor: as que esperam a parte diária do dia e as que ele não conseguiu
   * gravar. `ids` são as que o aparelho tem como "aguardando a parte diária": das que já entraram volta a resposta.
   */
  async carreteiroPendentes(obraId: string, ids: string[]): Promise<FichasPropriasNoServidor> {
    const r = await sigaCampo<Partial<FichasPropriasNoServidor>>(
      'carreteiro_pendentes',
      obraId,
      { ids },
      PRAZO_LEITURA,
    )
    return {
      pendentes: lista(r.pendentes),
      recusadas: lista(r.recusadas),
      gravadas: lista(r.gravadas),
    }
  },

  // ─── Parte Diária (máquina e veículo por horímetro; equipamento de pequeno porte por período) ───────────────
  // `dt` ausente = hoje, no fuso de São Paulo (o servidor decide). Toda leitura traz o modo do módulo na obra.

  /**
   * Tudo que o lançamento do equipamento precisa na data: contrato, obras, linhas do mês, o dia (novo, frações ou
   * bloqueado), o horímetro inicial e os bloqueios do SIGA. É a conferência do módulo, sem gravar.
   */
  async parteDiariaContexto(
    obraId: string,
    mveId: number,
    dt?: string,
    prazo: number = PRAZO_LEITURA,
  ): Promise<ContextoParteDiaria> {
    const contexto = lerContexto(
      await sigaCampo<unknown>('parte_diaria_contexto', obraId, { mve_id: mveId, dt }, prazo),
    )
    if (!contexto) {
      throw new ApiError(502, 'O servidor respondeu de um jeito inesperado. Tente de novo.')
    }
    return contexto
  },

  /**
   * Pacote da Parte Diária para uso sem sinal: equipamentos, obras, equipes, serviços e, por equipamento, o que
   * monta o contexto no aparelho (contratos, transferências, últimas linhas), numa chamada.
   */
  async parteDiariaPacote(
    obraId: string,
    dt?: string,
  ): Promise<{ pacote: PacotePdLido; bytes: number }> {
    const r = await sigaCampoComTamanho<unknown>(
      'parte_diaria_pacote',
      obraId,
      // a versão 2 do pacote traz o detalhe por equipamento; servidor antigo ignora e manda só as listas
      { dt, versao: VERSAO_DO_PACOTE_PD },
      PRAZO_PACOTE,
    )
    return { pacote: lerPacotePd(r.corpo), bytes: r.bytes }
  },

  /**
   * Grava o dia do equipamento no SIGA (ou só confere, na obra em simulação). Só vale como gravado com `ok: true`;
   * qualquer outra coisa é tentada de novo, sem risco: o servidor reconhece o lançamento que já entrou.
   */
  async parteDiariaEnviarMve(
    obraId: string,
    lancamento: LancamentoMveDto,
  ): Promise<EnvioParteDiariaResposta> {
    const r = await sigaCampo<EnvioParteDiariaResposta>(
      'parte_diaria_enviar_mve',
      obraId,
      { lancamento },
      PRAZO_ENVIO,
    )
    if (r.ok !== true) {
      throw new ApiError(502, 'O servidor respondeu sem confirmar a gravação da parte diária.')
    }
    return r
  },

  /** Grava o período do equipamento de pequeno porte no SIGA (ou só confere, na obra em simulação). */
  async parteDiariaEnviarEpp(
    obraId: string,
    lancamento: LancamentoEppDto,
  ): Promise<EnvioParteDiariaResposta> {
    const r = await sigaCampo<EnvioParteDiariaResposta>(
      'parte_diaria_enviar_epp',
      obraId,
      { lancamento },
      PRAZO_ENVIO,
    )
    if (r.ok !== true) {
      throw new ApiError(502, 'O servidor respondeu sem confirmar a gravação da parte diária.')
    }
    return r
  },
}
