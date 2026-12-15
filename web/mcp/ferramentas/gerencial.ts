import { z } from 'zod'
import { ctxAtual, fn, rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { contar, eq, gravar, ler } from '../lib/banco'
import { geometriaDeArea, geometriaDeCoordenadas, geometriaDeKml } from '../lib/geo'
import { recalcularEmEdicao } from './planejamento-extra'

const OBRA = z.string().uuid().describe('id da obra')
const PAPEL = z.enum(['god', 'adm', 'engenheiro', 'apoio', 'cliente', 'apontador'])

export const obras = ferramenta({
  nome: 'obras',
  titulo: 'Obras e empresas',
  descricao:
    'acao: listar | detalhe | prontidao (o que falta para a obra ter previsto e realizado: etapa, situação, resumo e ' +
    'itens pendentes) | criar (nome, codigo; cria o calendário padrão — os locais vêm em trechos.criar) | editar ' +
    '(nome, código, status, rodovia, trecho, extensão, data-base do orçamento, datas planejadas) | ativar ' +
    '(ativa true/false: some da seleção, nada é apagado) | excluir (apaga a obra e tudo dela) | criar_empresa ' +
    '(só god) | definir_modalidade (modalidade obra | conserva: a conserva é o contrato recorrente, com frentes de ' +
    'serviço e lançamento por medida, sem cronograma; exige a capacidade conserva da empresa; só god e adm). ' +
    'Criar/excluir obra: god ou adm da empresa.',
  entrada: {
    acao: z.enum([
      'listar',
      'detalhe',
      'prontidao',
      'criar',
      'editar',
      'ativar',
      'excluir',
      'criar_empresa',
      'definir_modalidade'
    ]),
    obra_id: OBRA.optional(),
    empresa_id: z.string().uuid().optional(),
    modalidade: z.enum(['obra', 'conserva']).optional(),
    nome: z.string().optional(),
    codigo: z.string().optional(),
    status: z.string().optional(),
    rodovia: z.string().nullable().optional(),
    trecho: z.string().nullable().optional(),
    extensao_km: z.number().nullable().optional(),
    data_base_orcamento: z.string().nullable().optional(),
    data_inicio_planejada: z.string().nullable().optional(),
    data_fim_planejada: z.string().nullable().optional(),
    ativa: z.boolean().optional(),
    cnpj: z.string().optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['obras', 'empresas'],
    funcoes: ['create-obra', 'set-obra-ativa', 'delete-obra', 'create-empresa'],
    rpcs: ['excluir_obra', 'obra_prontidao', 'obra_definir_modalidade']
  },
  async executar(a) {
    const obra = () => exigir(a.obra_id, 'obra_id', a.acao)
    switch (a.acao) {
      case 'prontidao':
        return rpc('obra_prontidao', { _obra_id: obra() })
      case 'listar':
        // a biblioteca de equipes (0117) é da empresa, não uma obra: fica de fora
        return ler('obras', {
          filtros: [{ coluna: 'modalidade', op: 'neq', valor: 'biblioteca' }],
          ordem: [{ coluna: 'codigo' }]
        })
      case 'detalhe': {
        const [o] = await ler('obras', { filtros: [eq('id', obra())] })
        const [trechos, planos, resumo] = await Promise.all([
          ler('obra_trecho', {
            colunas:
              'id, nome, tipo, comprimento_m, unidade_espaco_padrao, marcador_valor_inicial, geometry_sentido, lado_rotulos',
            filtros: [eq('obra_id', obra())],
            ordem: [{ coluna: 'ordem' }]
          }),
          ler('planejamento', {
            colunas: 'id, nome, is_baseline, vigente, status',
            filtros: [eq('obra_id', obra())]
          }),
          ler('vw_acompanhamento_obra_resumo', { filtros: [eq('obra_id', obra())] })
        ])
        return { obra: o, trechos, planos, resumo: resumo[0] ?? null }
      }
      case 'criar':
        return fn('create-obra', {
          nome: exigir(a.nome, 'nome', a.acao),
          codigo: exigir(a.codigo, 'codigo', a.acao),
          status: a.status,
          empresa_id: a.empresa_id ?? ctxAtual().perfil.empresa_id ?? undefined
        })
      case 'editar': {
        const patch: Record<string, unknown> = {}
        for (const k of [
          'nome',
          'codigo',
          'status',
          'rodovia',
          'trecho',
          'extensao_km',
          'data_base_orcamento',
          'data_inicio_planejada',
          'data_fim_planejada'
        ] as const)
          if (a[k] !== undefined) patch[k] = a[k]
        return (await gravar('obras', 'update', patch, [eq('id', obra())]))[0]
      }
      case 'ativar':
        return fn('set-obra-ativa', { obra_id: obra(), ativa: exigir(a.ativa, 'ativa', a.acao) })
      case 'excluir': {
        const [o] = await ler('obras', { colunas: 'id, codigo, nome', filtros: [eq('id', obra())] })
        if (!o) throw new Error('Obra não encontrada.')
        const impacto = {
          obra: o,
          itens_orcamento: await contar('item_orcamentario', [eq('obra_id', obra())]),
          planos: await contar('planejamento', [eq('obra_id', obra())]),
          lancamentos_producao: await contar('acompanhamento_producao', [eq('obra_id', obra())]),
          fotos: await contar('acompanhamento_foto', [eq('obra_id', obra())])
        }
        const pedido = pedirConfirmacao(
          a.confirmar,
          'EXCLUIR A OBRA E TUDO DELA (irreversível)',
          impacto
        )
        if (pedido) return pedido
        return fn('delete-obra', { obra_id: obra() })
      }
      case 'criar_empresa':
        return fn('create-empresa', { nome: exigir(a.nome, 'nome', a.acao), cnpj: a.cnpj })
      case 'definir_modalidade': {
        const modalidade = await rpc<string>('obra_definir_modalidade', {
          _obra_id: obra(),
          _modalidade: exigir(a.modalidade, 'modalidade', a.acao)
        })
        return { obra_id: obra(), modalidade }
      }
    }
  }
})

export const usuarios = ferramenta({
  nome: 'usuarios',
  titulo: 'Usuários e acesso às obras',
  descricao:
    'Usuários (só god e adm). Papéis: god, adm (empresa), engenheiro (obras liberadas), apoio (do engenheiro), ' +
    'cliente (só leitura), apontador (só o app de campo). acao: listar | criar (email, nome, papel, senha ≥ 10, ' +
    'provisória: no 1º acesso a pessoa cria a dela) | editar (nome, papel, vínculos, ativo, nova senha provisória) | ' +
    'excluir | ' +
    'obras_do_usuario | conceder (libera a obra ao usuário) | revogar | permissoes (a matriz da empresa: o nível ' +
    'do engenheiro e do apoio em cada módulo, com o padrão; só god e adm da empresa) | permissoes_definir ' +
    '(celulas [{ perfil engenheiro|apoio, modulo orcamento|planejamento|acompanhamento|gerencial, nivel }]: ' +
    'orçamento e planejamento nenhum|ver|editar, acompanhamento nenhum|ver|lancar|editar, gerencial nenhum|equipe ' +
    '(só o engenheiro); o nível igual ao padrão volta a seguir o padrão; a 1ª chamada mostra o que muda, grava ' +
    'com confirmar=true). Administrador fica no máximo; cliente e apontador não se configuram.',
  entrada: {
    acao: z.enum([
      'listar',
      'criar',
      'editar',
      'excluir',
      'obras_do_usuario',
      'conceder',
      'revogar',
      'permissoes',
      'permissoes_definir'
    ]),
    id: z.string().uuid().optional().describe('usuário'),
    email: z.string().email().optional(),
    nome: z.string().optional(),
    role: PAPEL.optional(),
    empresa_id: z.string().uuid().nullable().optional(),
    engenheiro_id: z.string().uuid().nullable().optional(),
    whatsapp: z.string().nullable().optional().describe('número de contato com DDI e DDD'),
    senha: z.string().min(10).optional(),
    ativo: z.boolean().optional(),
    obra_id: OBRA.optional(),
    celulas: z
      .array(
        z.object({
          perfil: z.enum(['engenheiro', 'apoio']),
          modulo: z.enum(['orcamento', 'planejamento', 'acompanhamento', 'gerencial']),
          nivel: z.enum(['nenhum', 'ver', 'lancar', 'editar', 'equipe'])
        })
      )
      .optional()
      .describe('permissoes_definir: as células que mudam'),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  modulo: 'gerencial',
  cobre: {
    tabelas: ['profiles', 'obra_permissoes', 'empresa_permissao'],
    rpcs: ['permissoes_empresa', 'permissoes_salvar'],
    funcoes: [
      'create-usuario',
      'update-usuario',
      'delete-usuario',
      'grant-obra-permissao',
      'revoke-obra-permissao'
    ]
  },
  async executar(a) {
    const id = () => exigir(a.id, 'id', a.acao)
    switch (a.acao) {
      case 'listar':
        return ler('profiles', {
          colunas:
            'id, email, nome, role, empresa_id, engenheiro_id, ativo, trocar_senha, whatsapp, created_at, last_access_at',
          ordem: [{ coluna: 'nome' }]
        })
      case 'criar':
        return fn('create-usuario', {
          email: exigir(a.email, 'email', a.acao),
          nome: exigir(a.nome, 'nome', a.acao),
          role: exigir(a.role, 'role', a.acao),
          empresa_id: a.empresa_id ?? null,
          engenheiro_id: a.engenheiro_id ?? null,
          whatsapp: a.whatsapp ?? null,
          password: exigir(a.senha, 'senha', a.acao)
        })
      case 'editar': {
        const body: Record<string, unknown> = { id: id() }
        for (const k of [
          'nome',
          'role',
          'empresa_id',
          'engenheiro_id',
          'whatsapp',
          'ativo',
          'senha'
        ] as const)
          if (a[k] !== undefined) body[k] = a[k]
        return fn('update-usuario', body)
      }
      case 'excluir': {
        const [u] = await ler('profiles', {
          colunas: 'id, nome, email, role',
          filtros: [eq('id', id())]
        })
        const pedido = pedirConfirmacao(a.confirmar, 'excluir usuário', { usuario: u })
        if (pedido) return pedido
        return fn('delete-usuario', { id: id() })
      }
      case 'obras_do_usuario':
        return ler('obra_permissoes', { filtros: [eq('user_id', id())] })
      case 'conceder':
        return fn('grant-obra-permissao', {
          obra_id: exigir(a.obra_id, 'obra_id', a.acao),
          user_id: id()
        })
      case 'revogar':
        return fn('revoke-obra-permissao', {
          obra_id: exigir(a.obra_id, 'obra_id', a.acao),
          user_id: id()
        })
      case 'permissoes':
        return rpc('permissoes_empresa', { _empresa_id: empresaDaMatriz(a.empresa_id) })
      case 'permissoes_definir': {
        const empresa = empresaDaMatriz(a.empresa_id)
        const celulas = exigir(a.celulas, 'celulas', a.acao)
        const atual = await rpc<{
          celulas: Array<{ perfil: string; modulo: string; nivel: string; padrao: string }>
        }>('permissoes_empresa', { _empresa_id: empresa })
        const mudancas = celulas
          .map((c) => {
            const de = atual.celulas.find((x) => x.perfil === c.perfil && x.modulo === c.modulo)
            return {
              perfil: c.perfil,
              modulo: c.modulo,
              de: de?.nivel ?? null,
              para: c.nivel,
              padrao: de?.padrao ?? null
            }
          })
          .filter((m) => m.de !== m.para)
        if (mudancas.length === 0) return { nada_mudou: true, matriz: atual }
        const pedido = pedirConfirmacao(a.confirmar, 'mudar as permissões por perfil da empresa', {
          mudancas,
          aviso:
            'Vale na hora para todos os usuários desses perfis na empresa: o módulo em "nenhum" some do menu e ' +
            'recusa gravação; em "ver" só consulta.'
        })
        if (pedido) return pedido
        return rpc('permissoes_salvar', { _empresa_id: empresa, _celulas: celulas })
      }
    }
  }
})

/** A empresa da matriz de permissões: a informada (god) ou a do usuário. */
function empresaDaMatriz(informada: string | null | undefined): string {
  const e = informada ?? ctxAtual().perfil.empresa_id
  if (!e) throw new Error('Informe empresa_id (o administrador geral não tem empresa própria).')
  return e
}

export const trechos = ferramenta({
  nome: 'trechos',
  modulo: 'planejamento',
  titulo: 'Locais da obra (eixos e áreas)',
  descricao:
    'Locais da obra: eixos (com estaqueamento; posições em metros internos a partir do início) e áreas (OAE, ' +
    'pátio…). Unidade de exibição km | m | estaca | custom (rótulo e divisor em metros). geometry_sentido ' +
    'natural|invertido (numeração contra o desenho). acao: listar | criar | editar | excluir | geometria (KML/KMZ ' +
    'em base64 ou coordenadas [[lng,lat],…]; eixo: a polilinha, calcula comprimento e limites; área: o contorno ' +
    '(polígono), que aparece no mapa das fotos) | sincronizar_tarefas (reaplica os ' +
    'locais nas tarefas depois de mudar comprimento/estaqueamento) | marcos (lista os marcos de km do eixo) | ' +
    'marcos_salvar (marcos [{km, lat, lng}]: troca todos os marcos do eixo; o banco calcula a posição pela ' +
    'numeração e a distância no traçado, e o app de campo usa os marcos para dar o km pela posição do celular; ' +
    'exige o traçado). lado_rotulos: os lados do local com o nome da rodovia, ex. {"LD":"Sul","LE":"Norte"} (só ' +
    'LD, CC, LE; null tira os lados); serviço que pede lado só lança em local com o lado.',
  entrada: {
    acao: z.enum([
      'listar',
      'criar',
      'editar',
      'excluir',
      'geometria',
      'sincronizar_tarefas',
      'marcos',
      'marcos_salvar'
    ]),
    obra_id: OBRA,
    id: z.string().uuid().optional(),
    nome: z.string().optional(),
    tipo: z.enum(['eixo', 'area']).optional(),
    ordem: z.number().int().optional(),
    unidade_espaco_padrao: z.enum(['km', 'm', 'estaca', 'custom']).optional(),
    unidade_custom_label: z.string().nullable().optional(),
    unidade_custom_divisor_m: z.number().nullable().optional(),
    comprimento_m: z
      .number()
      .nullable()
      .optional()
      .describe('eixo sem geometria: comprimento em metros'),
    marcador_valor_inicial: z
      .number()
      .optional()
      .describe('valor do marcador no início (ex.: km 12 → 12)'),
    geometry_sentido: z.enum(['natural', 'invertido']).optional(),
    cor: z.string().optional(),
    lado_rotulos: z
      .object({ LD: z.string().optional(), CC: z.string().optional(), LE: z.string().optional() })
      .strict()
      .nullable()
      .optional()
      .describe('nome de cada lado do local (direito, canteiro central, esquerdo)'),
    marcos: z
      .array(z.object({ km: z.number(), lat: z.number(), lng: z.number() }))
      .optional()
      .describe('marcos_salvar: km é o valor do marcador na unidade do local'),
    kml_base64: z.string().optional(),
    coordenadas: z.array(z.array(z.number())).optional(),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: ['obra_trecho', 'obra_trecho_marco'],
    rpcs: ['trecho_sync_tarefas', 'trecho_marcos_salvar']
  },
  async executar(a) {
    const id = () => exigir(a.id, 'id', a.acao)
    const campos = () => {
      const p: Record<string, unknown> = {}
      for (const k of [
        'nome',
        'tipo',
        'ordem',
        'unidade_espaco_padrao',
        'unidade_custom_label',
        'unidade_custom_divisor_m',
        'comprimento_m',
        'marcador_valor_inicial',
        'geometry_sentido',
        'cor',
        'lado_rotulos'
      ] as const)
        if (a[k] !== undefined) p[k] = a[k]
      return p
    }
    switch (a.acao) {
      case 'listar':
        return ler('obra_trecho', {
          colunas:
            'id, nome, tipo, ordem, cor, unidade_espaco_padrao, unidade_custom_label, unidade_custom_divisor_m, ' +
            'marcador_valor_inicial, comprimento_m, geometry_comprimento_m, geometry_sentido, geometry_bounds, ' +
            'lado_rotulos, eixo_versao:geometry_campo->>versao',
          filtros: [eq('obra_id', a.obra_id)],
          ordem: [{ coluna: 'ordem' }]
        })
      case 'criar': {
        const tipo = a.tipo ?? 'eixo'
        return (
          await gravar('obra_trecho', 'insert', {
            unidade_espaco_padrao: 'km',
            ordem: 0,
            ...campos(),
            obra_id: a.obra_id,
            nome: exigir(a.nome, 'nome', a.acao).trim(),
            tipo,
            comprimento_m: tipo === 'area' ? null : (a.comprimento_m ?? null)
          })
        )[0]
      }
      case 'editar': {
        await gravar('obra_trecho', 'update', campos(), [eq('id', id())])
        return { ok: true, calculo: await recalcularEmEdicao(a.obra_id) }
      }
      case 'excluir': {
        const usos = await contar('planejamento_tarefa_local', [eq('trecho_id', id())])
        const pedido = pedirConfirmacao(a.confirmar, 'excluir local', {
          id: id(),
          locais_de_tarefas: usos
        })
        if (pedido) return pedido
        await gravar('obra_trecho', 'delete', null, [eq('id', id())])
        return { excluido: id() }
      }
      case 'geometria': {
        const [loc] = await ler<{ tipo: string }>('obra_trecho', {
          colunas: 'tipo',
          filtros: [eq('id', id())]
        })
        if (loc?.tipo === 'area') {
          if (!a.kml_base64 && !a.coordenadas)
            throw new Error('Informe kml_base64 ou coordenadas do contorno da área.')
          const ga = await geometriaDeArea(a.kml_base64, a.coordenadas)
          await gravar('obra_trecho', 'update', { ...ga }, [eq('id', id())])
          return {
            contorno: ga.geometry_geojson.coordinates[0].length,
            limites: ga.geometry_bounds
          }
        }
        const g = a.kml_base64
          ? await geometriaDeKml(a.kml_base64)
          : geometriaDeCoordenadas(exigir(a.coordenadas, 'coordenadas (ou kml_base64)', a.acao))
        await gravar(
          'obra_trecho',
          'update',
          { ...g, ...(a.geometry_sentido ? { geometry_sentido: a.geometry_sentido } : {}) },
          [eq('id', id())]
        )
        return { comprimento_m: g.geometry_comprimento_m, limites: g.geometry_bounds }
      }
      case 'sincronizar_tarefas':
        return {
          resultado: await rpc('trecho_sync_tarefas', { _obra_id: a.obra_id }),
          calculo: await recalcularEmEdicao(a.obra_id)
        }
      case 'marcos':
        return ler('obra_trecho_marco', {
          colunas: 'id, km, posicao_m, lat, lng, dist_m',
          filtros: [eq('trecho_id', id())],
          ordem: [{ coluna: 'km' }]
        })
      case 'marcos_salvar': {
        const marcos = exigir(a.marcos, 'marcos', a.acao)
        const pedido = pedirConfirmacao(a.confirmar, 'trocar os marcos de km do local', {
          id: id(),
          marcos_atuais: await contar('obra_trecho_marco', [eq('trecho_id', id())]),
          marcos_novos: marcos.length
        })
        if (pedido) return pedido
        const gravados = await rpc<number>('trecho_marcos_salvar', {
          _trecho_id: id(),
          _marcos: marcos
        })
        return { trecho_id: id(), marcos: gravados }
      }
    }
  }
})
