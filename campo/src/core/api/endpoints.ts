import { BUCKET_FOTOS, SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '@/core/supabase'
import type {
  PainelDto,
  CatalogoDto,
  FichaDto,
  FotoMetaDto,
  ObraDto,
  ProducaoBatchResponse,
  ProducaoRegistroDto,
} from '@/types/dtos'
import type {
  CaminhoesCarreteiro,
  CatalogoCarreteiro,
  EnvioCarreteiroResposta,
  FichaCarreteiroSigaDto,
  FichasPropriasNoServidor,
  PrecheckCarreteiro,
  ServicoCarreteiro,
} from '@/features/carreteiroSiga/tipos'
import { lerErroSigaCampo } from '@/features/carreteiroSiga/recusa'
import {
  lerContexto,
  lerEquipe,
  lerItens,
  lerMves,
  lerObra,
  lerPacote,
  lerServico,
} from '@/features/parteDiariaSiga/leitura'
import type {
  ContextoParteDiaria,
  EnvioParteDiariaResposta,
  EquipeParte,
  LancamentoEppDto,
  LancamentoMveDto,
  MvesParteDiaria,
  ObraParte,
  PacoteParteDiaria,
  ServicoParteDto,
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
/** o pacote da Parte Diária junta várias consultas ao SIGA numa resposta só */
const PRAZO_PACOTE = 60_000

async function rpc<T>(nome: string, args: Record<string, unknown>, prazo: number): Promise<T> {
  try {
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
      .select('nome, role, empresa_id, ativo')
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
      accessToken: s.access_token,
      expiresAtEpochMs: (s.expires_at ?? 0) * 1000,
    }
  },
  async logout(): Promise<void> {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined)
  },
}

export const catalogEndpoints = {
  /** Obras em que o usuário pode lançar. */
  obras: () => rpc<ObraDto[]>('campo_obras', {}, PRAZO_LEITURA),
  /** Catálogo da obra (serviços parametrizados, equipes, encarregados, locais, frota, origens/destinos, rotas). */
  catalogo: (obraId: string) =>
    rpc<CatalogoDto>('campo_catalogo', { _obra_id: obraId }, PRAZO_LEITURA),
  /** Visão estratégica da obra (só god, adm e engenheiro — o servidor confere). */
  painel: (obraId: string) => rpc<PainelDto>('campo_painel', { _obra_id: obraId }, PRAZO_LEITURA),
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

  /** URL assinada (15 min) de uma foto já enviada — quando o blob local foi descartado pelo navegador. */
  async fotoSignedUrl(storageKey: string): Promise<string> {
    try {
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
    lida = await comPrazo(supabase.auth.getSession(), PRAZO_LEITURA)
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
  const token = await tokenDaSessao()
  let resposta: Response
  try {
    resposta = await comPrazo(
      fetch(`${SUPABASE_URL}/functions/v1/siga-campo`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ acao, obra_id: obraId, ...extra }),
      }),
      prazo,
    )
  } catch (e) {
    // a chamada nem chegou a ter resposta: sem rede ou prazo estourado
    throw e instanceof ApiError ? e : new ApiError(0, 'Sem conexão com o servidor')
  }
  const corpo = (await resposta.json().catch(() => null)) as unknown
  if (!resposta.ok) {
    const erro = lerErroSigaCampo(resposta.status, corpo)
    throw new ApiError(resposta.status, erro.message, erro.code, erro)
  }
  // toda resposta boa da função traz `ok` (true ou, na conferência, false): sem ele não foi ela que respondeu.
  // Vira erro de servidor (5xx), que as leituras tratam como falha passageira e o envio tenta de novo.
  if (typeof (corpo as { ok?: unknown } | null)?.ok !== 'boolean') {
    throw new ApiError(502, 'O servidor respondeu de um jeito inesperado. Tente de novo.')
  }
  return corpo as T
}

const lista = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

/**
 * Módulos do SIGA no app: o Carreteiro (caminhão de terceiro e da frota própria) e a Parte Diária. `dt` ausente =
 * hoje, no fuso de São Paulo (o servidor decide).
 */
export const sigaCampoEndpoints = {
  /** Obras do projeto do SIGA ligado à obra, locais de carga, destinos e o modo do módulo. */
  async carreteiroCatalogo(obraId: string, dt?: string): Promise<CatalogoCarreteiro> {
    const r = await sigaCampo<Partial<CatalogoCarreteiro>>(
      'carreteiro_catalogo',
      obraId,
      { dt },
      PRAZO_LEITURA,
    )
    return {
      projeto_id: Number(r.projeto_id ?? 0),
      modo: r.modo ?? 'desligada',
      hoje: r.hoje ?? '',
      obras: lista(r.obras),
      locais_carga: lista(r.locais_carga),
      destinos_rodoviario: lista(r.destinos_rodoviario),
      destinos_urbana: lista(r.destinos_urbana),
    }
  },

  /** Chefe da obra do SIGA na data e os caminhões dele. Obra sem chefe na data: 422 `OBRA_SEM_CHEFE`. */
  async carreteiroCaminhoes(
    obraId: string,
    obraSigaId: number,
    dt: string,
  ): Promise<CaminhoesCarreteiro> {
    const r = await sigaCampo<Partial<CaminhoesCarreteiro>>(
      'carreteiro_caminhoes',
      obraId,
      { obra_siga_id: obraSigaId, dt },
      PRAZO_LEITURA,
    )
    if (!r.chefe) throw new ApiError(502, 'O servidor não informou o chefe de equipe da obra.')
    return { dt: r.dt ?? dt, chefe: r.chefe, caminhoes: lista(r.caminhoes) }
  },

  /** Serviços que o caminhão pode lançar na data (itens de contrato de carreteiro vigentes). */
  async carreteiroServicos(
    obraId: string,
    mveId: number,
    dt: string,
  ): Promise<ServicoCarreteiro[]> {
    const r = await sigaCampo<{ servicos?: unknown }>(
      'carreteiro_servicos',
      obraId,
      { mve_id: mveId, dt },
      PRAZO_LEITURA,
    )
    return lista<ServicoCarreteiro>(r.servicos)
  },

  /** Regras de cabeçalho (medição, transferência, contrato, retroativo) sem gravar. */
  async carreteiroPrecheck(
    obraId: string,
    obraSigaId: number,
    mveId: number,
    dt: string,
  ): Promise<PrecheckCarreteiro> {
    const r = await sigaCampo<Partial<PrecheckCarreteiro>>(
      'carreteiro_precheck',
      obraId,
      { obra_siga_id: obraSigaId, mve_id: mveId, dt },
      PRAZO_LEITURA,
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

  /** Equipamentos do mês de `dt` que o usuário pode lançar, com a situação de cada um. */
  async parteDiariaMves(obraId: string, dt?: string): Promise<MvesParteDiaria> {
    return lerMves(await sigaCampo<unknown>('parte_diaria_mves', obraId, { dt }, PRAZO_LEITURA))
  },

  /**
   * Tudo que o lançamento do equipamento precisa na data: contrato, obras, linhas do mês, o dia (novo, frações ou
   * bloqueado), o horímetro inicial e os bloqueios do SIGA. É a conferência do módulo, sem gravar.
   */
  async parteDiariaContexto(
    obraId: string,
    mveId: number,
    dt?: string,
  ): Promise<ContextoParteDiaria> {
    const contexto = lerContexto(
      await sigaCampo<unknown>(
        'parte_diaria_contexto',
        obraId,
        { mve_id: mveId, dt },
        PRAZO_LEITURA,
      ),
    )
    if (!contexto) {
      throw new ApiError(502, 'O servidor respondeu de um jeito inesperado. Tente de novo.')
    }
    return contexto
  },

  /** Obras do SIGA em que dá para lançar (só as do projeto ligado à obra). */
  async parteDiariaObras(obraId: string, mveId?: number): Promise<ObraParte[]> {
    const r = await sigaCampo<unknown>(
      'parte_diaria_obras',
      obraId,
      { mve_id: mveId },
      PRAZO_LEITURA,
    )
    return lerItens(r, lerObra)
  },

  /** Serviços que o equipamento pode lançar na obra do SIGA. */
  async parteDiariaServicos(
    obraId: string,
    mveId: number,
    obraSigaId: number,
  ): Promise<ServicoParteDto[]> {
    const r = await sigaCampo<unknown>(
      'parte_diaria_servicos',
      obraId,
      { mve_id: mveId, obra_siga_id: obraSigaId },
      PRAZO_LEITURA,
    )
    return lerItens(r, lerServico)
  },

  /** Equipes do projeto da obra do SIGA, com o encarregado de cada uma. */
  async parteDiariaEquipes(obraId: string, obraSigaId: number): Promise<EquipeParte[]> {
    const r = await sigaCampo<unknown>(
      'parte_diaria_equipes',
      obraId,
      { obra_siga_id: obraSigaId },
      PRAZO_LEITURA,
    )
    return lerItens(r, lerEquipe)
  },

  /** Pacote para uso sem sinal: equipamentos, obras, equipes, serviços e o resumo do dia, numa chamada. */
  async parteDiariaPacote(obraId: string, dt?: string): Promise<PacoteParteDiaria> {
    return lerPacote(await sigaCampo<unknown>('parte_diaria_pacote', obraId, { dt }, PRAZO_PACOTE))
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
