/**
 * Prévia da importação da planilha de demandas: cada aba vira o `grupo` dos itens (associado a uma equipe ou frente),
 * cada linha vira um item, o "Nº" agrupa os itens numa demanda (mesmo número em abas diferentes = a mesma demanda),
 * a rodovia vira o local (associado na prévia), o sentido vira o lado e a data limite, o prazo do item. A demanda que
 * já existe na obra fica de fora (com aviso). Sai o lote de `demandas_importar`, sem as fotos: quem chama sobe as
 * fotos e põe as chaves no lote (`loteDaPrevia`).
 */
import type { Lado, LadoRotulos } from '@/types/conserva'
import type { DemandaFotoEntrada, DemandaItemEntrada, DemandasLote } from '@/types/demandas'
import { brDoLocal, posicaoDoKm, type NumeracaoLocal } from '@/lib/xlsx/conserva/layouts'
import {
  kmDaCelula,
  ladoDoSentido,
  momentoDaCelula,
  normalizarTitulo,
  numeroDaCelula,
  textoDaCelula,
  textoDoKmDemanda,
  tituloLegivel
} from './colunas'
import type { AbaLida, FotoNaPlanilha, LinhaLida, PlanilhaDemandas } from './ler'

/** Observação dos itens que vieram com a foto de correção. */
export const OBS_ATENDIDO_ANTES = 'Atendido antes da importação'

export interface LocalDemanda extends NumeracaoLocal {
  id: string
  nome: string
  tipo: 'eixo' | 'area'
  lado_rotulos?: LadoRotulos | null
}

/** Equipe da obra; no organograma, com o tipo (a frente) e a base (a rodovia onde ela fica). */
export interface EquipeDemanda {
  id: string
  nome: string
  frente_id?: string | null
  base?: string | null
}

export interface CadastroDemandas {
  tipos: { id: string; nome: string; ativo: boolean }[]
  locais: LocalDemanda[]
  equipes: EquipeDemanda[]
  frentes: { id: string; nome: string }[]
  /** demandas da obra (tipo e número) */
  existentes: { id: string; tipo_id: string; numero: string }[]
}

export interface GrupoMapa {
  importar: boolean
  equipe_id: string | null
  frente_id: string | null
}

export interface MapaDemandas {
  /** o tipo das demandas da planilha (a coluna "Tipo de demanda", quando há, vale por linha) */
  tipoId: string | null
  origem: string
  /** 'AAAA-MM-DDTHH:MM' (hora local, -03:00) ou ISO */
  recebidaEm: string
  /** rodovia normalizada → local (null = sem local: fica o texto) */
  locais: Record<string, string | null>
  /** aba → equipe/frente e se entra */
  grupos: Record<string, GrupoMapa>
}

export interface ItemPrevia {
  aba: string
  linha: number
  numero: string | null
  tipoId: string | null
  grupo: string
  rodovia: string | null
  trecho_id: string | null
  trecho_nome: string | null
  lado: Lado | null
  lado_texto: string | null
  km_inicial: number | null
  km_final: number | null
  km_texto: string | null
  elemento: string | null
  acao: string | null
  detalhe: string | null
  extras: Record<string, string> | null
  prazo_em: string | null
  equipe_id: string | null
  frente_id: string | null
  /** organograma: a equipe foi escolhida pela base dela na rodovia do item */
  equipePelaBase: boolean
  evidencias: FotoNaPlanilha[]
  correcoes: FotoNaPlanilha[]
  /** a linha não entra (sem número, aba fora…) */
  erros: string[]
  avisos: string[]
}

export interface DemandaPrevia {
  chave: string
  tipoId: string | null
  tipoNome: string | null
  numero: string
  itens: ItemPrevia[]
  /** id da demanda que já existe na obra (fica de fora) */
  existente: string | null
  /** o menor prazo dos itens ('AAAA-MM-DD' ou ISO) */
  prazo: string | null
}

export interface PreviaDemandas {
  demandas: DemandaPrevia[]
  /** itens que não entram (com erro), na ordem da planilha */
  recusados: ItemPrevia[]
  /** abas lidas sem as colunas de uma planilha de demandas */
  abasIgnoradas: string[]
  /** rodovias da planilha (normalizada → como veio) */
  rodovias: { chave: string; texto: string; itens: number }[]
  avisosGerais: string[]
}

/** A chave de uma rodovia da planilha ("BR 452" e "BR-452" → "br 452"). */
export const chaveRodovia = (s: string): string => normalizarTitulo(s)

/** O local com o mesmo número de rodovia (BR 452 ↔ BR-452) ou o mesmo nome. */
export function sugerirLocal(rodovia: string, locais: readonly LocalDemanda[]): string | null {
  const eixos = locais.filter((l) => l.tipo === 'eixo')
  const n = normalizarTitulo(rodovia)
  const porNome = eixos.find((l) => normalizarTitulo(l.nome) === n)
  if (porNome) return porNome.id
  const num = brDoLocal(rodovia)
  if (typeof num !== 'number') return null
  const porNumero = eixos.filter((l) => brDoLocal(l.nome) === num)
  return porNumero.length === 1 ? porNumero[0]!.id : null
}

/** A equipe ou frente com o nome da aba ("Equipe Roçada" ↔ equipe "Equipe Roçada" ou "Roçada"). */
export function sugerirGrupo(aba: string, c: CadastroDemandas): GrupoMapa {
  const n = normalizarTitulo(aba)
  const sem = n.replace(/^(equipe|eq|frente)\s+/, '')
  const casa = (nome: string): boolean => {
    const x = normalizarTitulo(nome)
    return x === n || x === sem || x.replace(/^(equipe|eq|frente)\s+/, '') === sem
  }
  return {
    importar: true,
    equipe_id: c.equipes.find((e) => casa(e.nome))?.id ?? null,
    frente_id: c.frentes.find((f) => casa(f.nome))?.id ?? null
  }
}

/** Associações iniciais: o primeiro tipo ativo, os locais pelo número da rodovia e os grupos pelo nome da aba. */
export function sugerirMapa(
  planilha: Pick<PlanilhaDemandas, 'abas'>,
  c: CadastroDemandas,
  agora: string
): MapaDemandas {
  const locais: Record<string, string | null> = {}
  const grupos: Record<string, GrupoMapa> = {}
  for (const a of planilha.abas) {
    if (a.cabecalho == null) continue
    grupos[a.nome] = sugerirGrupo(a.nome, c)
    for (const l of a.linhas) {
      const r = textoDaCelula(l.valores.rodovia ?? null)
      if (r && !(chaveRodovia(r) in locais)) locais[chaveRodovia(r)] = sugerirLocal(r, c.locais)
    }
  }
  return {
    tipoId: c.tipos.find((t) => t.ativo)?.id ?? null,
    origem: '',
    recebidaEm: agora,
    locais,
    grupos
  }
}

function itemDaLinha(
  aba: AbaLida,
  l: LinhaLida,
  c: CadastroDemandas,
  mapa: MapaDemandas
): ItemPrevia {
  const erros: string[] = []
  const avisos: string[] = []
  const grupoMapa = mapa.grupos[aba.nome]
  const numero = numeroDaCelula(l.valores.numero ?? null)
  if (!numero) erros.push('Sem o número da demanda')

  // tipo: a coluna "Tipo de demanda" (quando o nome é de um tipo da obra) ou o escolhido na prévia
  let tipoId = mapa.tipoId
  const tipoTexto = textoDaCelula(l.valores.tipo_demanda ?? null)
  if (tipoTexto) {
    const t = c.tipos.find((x) => normalizarTitulo(x.nome) === normalizarTitulo(tipoTexto))
    if (t) tipoId = t.id
    else avisos.push(`Tipo "${tipoTexto}" não cadastrado: entra como o tipo escolhido`)
  }
  if (!tipoId) erros.push('Escolha o tipo das demandas')

  // local
  const rodovia = textoDaCelula(l.valores.rodovia ?? null)
  const trechoId = rodovia ? (mapa.locais[chaveRodovia(rodovia)] ?? null) : null
  const local = trechoId ? (c.locais.find((x) => x.id === trechoId) ?? null) : null
  if (rodovia && !local) avisos.push(`Rodovia "${rodovia}" sem local: o item guarda o texto`)

  // lado
  const sentido = textoDaCelula(l.valores.sentido ?? null)
  const ld = ladoDoSentido(sentido, local?.lado_rotulos)
  let lado: Lado | null = ld.lado
  if (ld.situacao === 'varios')
    avisos.push(`Sentido "${sentido}" com mais de um lado: o item fica sem lado`)
  else if (ld.situacao === 'desconhecido')
    avisos.push(`Sentido "${sentido}" não reconhecido: o item fica sem lado`)
  if (lado && !local) lado = null
  else if (lado && local && !(local.lado_rotulos && lado in local.lado_rotulos)) {
    avisos.push(`O local ${local.nome} não tem o lado ${lado}: o item fica sem lado`)
    lado = null
  }

  // km
  const ki = kmDaCelula(l.valores.km_inicial ?? null)
  const kf = kmDaCelula(l.valores.km_final ?? null)
  if (ki.invalido)
    avisos.push(`KM inicial "${textoDaCelula(l.valores.km_inicial ?? null)}" não é número`)
  if (kf.invalido)
    avisos.push(`KM final "${textoDaCelula(l.valores.km_final ?? null)}" não é número`)
  let kmIni = ki.km ?? kf.km
  let kmFim = ki.km != null ? kf.km : null
  const kmTexto = textoDoKmDemanda(kmIni, kmFim)
  if (local && local.tipo === 'eixo' && kmIni != null) {
    const comp = Number(local.comprimento_m ?? 0)
    const fora = [kmIni, kmFim]
      .filter((k): k is number => k != null)
      .some((k) => {
        const p = posicaoDoKm(k, local)
        return p < -0.005 || (comp > 0 && p > comp + 0.005)
      })
    if (fora) {
      avisos.push(`km ${kmTexto} fora do local ${local.nome}: o item guarda o km em texto`)
      kmIni = null
      kmFim = null
    }
  }

  // prazo do item
  const pz = momentoDaCelula(l.valores.prazo ?? null)
  if (pz.invalido)
    avisos.push(
      `Data limite "${textoDaCelula(l.valores.prazo ?? null)}" inválida: vale o prazo da demanda`
    )

  // extras (TIPO, DIMENSÃO…) e detalhe
  const extras: Record<string, string> = {}
  for (const e of l.extras) {
    const v = textoDaCelula(e.valor)
    if (v) extras[e.titulo] = v
  }
  const detalheCol = textoDaCelula(l.valores.detalhe ?? null)
  const detalhe =
    [detalheCol, ...Object.entries(extras).map(([k, v]) => `${tituloLegivel(k)}: ${v}`)]
      .filter(Boolean)
      .join(' · ') || null

  for (const o of l.outrasFotos)
    avisos.push(`Foto na coluna ${o.coluna} (fora de EVIDÊNCIA e CORREÇÃO) fica de fora`)
  if (grupoMapa && !grupoMapa.importar) erros.push('Aba fora da importação')

  return {
    aba: aba.nome,
    linha: l.linha,
    numero,
    tipoId,
    grupo: aba.nome,
    rodovia,
    trecho_id: local?.id ?? null,
    trecho_nome: local?.nome ?? null,
    lado,
    lado_texto: sentido,
    km_inicial: kmIni,
    km_final: kmFim,
    km_texto: kmTexto,
    elemento: textoDaCelula(l.valores.elemento ?? null),
    acao: textoDaCelula(l.valores.acao ?? null),
    detalhe,
    extras: Object.keys(extras).length ? extras : null,
    prazo_em: pz.valor,
    equipe_id: grupoMapa?.equipe_id ?? null,
    frente_id: grupoMapa?.frente_id ?? null,
    equipePelaBase: false,
    evidencias: l.evidencias,
    correcoes: l.correcoes,
    erros,
    avisos
  }
}

/**
 * Organograma: o item da aba atribuída a um tipo de equipe (sem equipe) vai para uma equipe desse tipo. Serve a que tem
 * a base na rodovia do item; entre as que servem (ou todas do tipo, quando nenhuma tem a base ali), a que recebeu menos
 * itens até agora, na ordem da planilha.
 */
export function distribuirPelaBase(itens: ItemPrevia[], c: Pick<CadastroDemandas, 'equipes' | 'locais'>): void {
  const localDaBase = new Map(
    c.equipes.map((e) => [e.id, e.base ? sugerirLocal(e.base, c.locais) : null])
  )
  const carga = new Map<string, number>()
  for (const it of itens) {
    if (it.equipe_id || !it.frente_id) continue
    const doTipo = c.equipes.filter((e) => e.frente_id === it.frente_id)
    if (!doTipo.length) continue
    const naBase = it.trecho_id ? doTipo.filter((e) => localDaBase.get(e.id) === it.trecho_id) : []
    const candidatas = naBase.length ? naBase : doTipo
    const escolhida = candidatas.reduce((a, b) =>
      (carga.get(b.id) ?? 0) < (carga.get(a.id) ?? 0) ? b : a
    )
    it.equipe_id = escolhida.id
    it.equipePelaBase = naBase.length > 0
    carga.set(escolhida.id, (carga.get(escolhida.id) ?? 0) + 1)
  }
}

/** Monta a prévia: os itens por demanda, as recusas e os avisos. */
export function montarPrevia(
  planilha: Pick<PlanilhaDemandas, 'abas'>,
  c: CadastroDemandas,
  mapa: MapaDemandas
): PreviaDemandas {
  const porChave = new Map<string, DemandaPrevia>()
  const recusados: ItemPrevia[] = []
  const rodovias = new Map<string, { texto: string; itens: number }>()
  for (const aba of planilha.abas) {
    if (aba.cabecalho == null) continue
    for (const l of aba.linhas) {
      const it = itemDaLinha(aba, l, c, mapa)
      if (it.rodovia) {
        const k = chaveRodovia(it.rodovia)
        const r = rodovias.get(k) ?? { texto: it.rodovia, itens: 0 }
        r.itens++
        rodovias.set(k, r)
      }
      if (it.erros.length || !it.numero || !it.tipoId) {
        recusados.push(it)
        continue
      }
      const chave = `${it.tipoId}|${it.numero}`
      let d = porChave.get(chave)
      if (!d) {
        const tipo = c.tipos.find((t) => t.id === it.tipoId)
        d = {
          chave,
          tipoId: it.tipoId,
          tipoNome: tipo?.nome ?? null,
          numero: it.numero,
          itens: [],
          existente:
            c.existentes.find((e) => e.tipo_id === it.tipoId && e.numero === it.numero)?.id ?? null,
          prazo: null
        }
        porChave.set(chave, d)
      }
      d.itens.push(it)
      if (it.prazo_em && (!d.prazo || it.prazo_em < d.prazo)) d.prazo = it.prazo_em
    }
  }
  distribuirPelaBase(
    [...porChave.values()].flatMap((d) => d.itens),
    c
  )
  const avisosGerais: string[] = []
  const abasIgnoradas = planilha.abas.filter((a) => a.cabecalho == null).map((a) => a.nome)
  for (const a of planilha.abas)
    if (a.fotosSoltas > 0)
      avisosGerais.push(
        `Aba ${a.nome}: ${a.fotosSoltas === 1 ? '1 foto fora das linhas fica' : `${a.fotosSoltas} fotos fora das linhas ficam`} de fora`
      )
  const tipoInativo = c.tipos.find((t) => t.id === mapa.tipoId && !t.ativo)
  if (tipoInativo)
    avisosGerais.push(`O tipo ${tipoInativo.nome} está desativado: ative-o no cadastro`)
  return {
    demandas: [...porChave.values()],
    recusados,
    abasIgnoradas,
    rodovias: [...rodovias.entries()].map(([chave, r]) => ({ chave, ...r })),
    avisosGerais
  }
}

/** As demandas que entram (as que já existem ficam de fora). */
export const demandasNovas = (p: PreviaDemandas): DemandaPrevia[] =>
  p.demandas.filter((d) => !d.existente)

/** Chave de uma foto de um item na planilha (para casar o arquivo enviado). */
export const chaveFoto = (
  it: Pick<ItemPrevia, 'aba' | 'linha'>,
  papel: 'evidencia' | 'correcao',
  i: number
): string => `${it.aba}!${it.linha}!${papel}!${i}`

/** As fotos que vão para o servidor (evidências e correções das demandas novas). */
export function fotosParaEnviar(
  p: PreviaDemandas
): { chave: string; foto: FotoNaPlanilha; papel: 'evidencia' | 'correcao' }[] {
  const out: { chave: string; foto: FotoNaPlanilha; papel: 'evidencia' | 'correcao' }[] = []
  for (const d of demandasNovas(p))
    for (const it of d.itens) {
      it.evidencias.forEach((foto, i) =>
        out.push({ chave: chaveFoto(it, 'evidencia', i), foto, papel: 'evidencia' })
      )
      it.correcoes.forEach((foto, i) =>
        out.push({ chave: chaveFoto(it, 'correcao', i), foto, papel: 'correcao' })
      )
    }
  return out
}

/** 'AAAA-MM-DDTHH:MM' do campo de data e hora → ISO com o fuso -03:00 (o resto passa como veio). */
export function momentoLocal(v: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00-03:00` : v
}

/**
 * O lote de `demandas_importar`: as demandas novas com os itens, as fotos já enviadas (pela chave) e, no item com a
 * foto de correção, atendido na chegada da demanda com a observação "Atendido antes da importação".
 */
export function loteDaPrevia(
  p: PreviaDemandas,
  mapa: MapaDemandas,
  arquivo: string,
  enviadas: ReadonlyMap<string, DemandaFotoEntrada>
): DemandasLote {
  const recebida = momentoLocal(mapa.recebidaEm)
  return {
    arquivo_nome: arquivo,
    existentes: 'ignorar',
    demandas: demandasNovas(p).map((d) => ({
      tipo_id: d.tipoId!,
      numero: d.numero,
      origem: mapa.origem.trim() || null,
      recebida_em: recebida,
      itens: d.itens.map((it): DemandaItemEntrada => {
        const evidencias = it.evidencias
          .map((_, i) => enviadas.get(chaveFoto(it, 'evidencia', i)))
          .filter((x): x is DemandaFotoEntrada => !!x)
        const correcoes = it.correcoes
          .map((_, i) => enviadas.get(chaveFoto(it, 'correcao', i)))
          .filter((x): x is DemandaFotoEntrada => !!x)
        return {
          grupo: it.grupo.slice(0, 120),
          equipe_id: it.equipe_id,
          frente_id: it.frente_id,
          trecho_id: it.trecho_id,
          lado: it.lado,
          km_inicial: it.trecho_id ? it.km_inicial : null,
          km_final: it.trecho_id ? it.km_final : null,
          local_texto: it.rodovia,
          lado_texto: it.lado_texto,
          km_texto: it.km_texto,
          elemento: it.elemento,
          acao: it.acao,
          detalhe: it.detalhe,
          extras: it.extras,
          prazo_em: it.prazo_em,
          ...(evidencias.length ? { evidencias } : {}),
          ...(correcoes.length
            ? {
                correcoes,
                situacao: 'atendido' as const,
                atendido_em: recebida,
                obs_atendimento: OBS_ATENDIDO_ANTES
              }
            : {})
        }
      })
    }))
  }
}
