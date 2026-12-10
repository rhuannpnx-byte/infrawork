/**
 * Prévia da importação da planilha de demandas: cada aba vira o `grupo` dos itens, cada linha vira um item, o "Nº"
 * agrupa os itens numa demanda (mesmo número em abas diferentes = a mesma demanda), a rodovia vira o local (associado
 * na prévia), o sentido vira os lados (um item pode pedir mais de um) e a data limite, o prazo do item. Cada item vai
 * para uma equipe e um serviço (sugeridos pelo nome da aba, pela base da equipe e pelo texto do item; a prévia
 * troca um a um). A demanda que já existe na obra fica de fora (com aviso). Sai o lote de `demandas_importar`, sem as
 * fotos: quem chama sobe as fotos e põe as chaves no lote (`loteDaPrevia`).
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

/** Tipo de equipe (frente), com o pacote de serviços que as equipes dele lançam. */
export interface TipoEquipeDemanda {
  id: string
  nome: string
  servicos?: { item_orcamentario_id: string; rotulo: string | null }[]
}

/** Serviço da obra (o que o item pede e a equipe lança no app). */
export interface ServicoDemanda {
  id: string
  descricao: string
  unidade: string | null
}

export interface CadastroDemandas {
  tipos: { id: string; nome: string; ativo: boolean }[]
  locais: LocalDemanda[]
  equipes: EquipeDemanda[]
  frentes: TipoEquipeDemanda[]
  /** serviços da obra; no organograma, o item escolhe um do pacote do tipo da equipe */
  servicos?: ServicoDemanda[]
  /** demandas da obra (tipo e número) */
  existentes: { id: string; tipo_id: string; numero: string }[]
}

/** A equipe ou o tipo que o nome de uma aba sugere. */
export interface GrupoMapa {
  equipe_id: string | null
  frente_id: string | null
}

/** A quem vai um item: a equipe, o tipo (obra sem organograma) e o serviço. */
export interface AtribuicaoItem {
  equipe_id: string | null
  frente_id: string | null
  servico_id: string | null
  /** a equipe saiu da base dela na rodovia do item (sugestão) */
  pela_base?: boolean
}

export interface MapaDemandas {
  /** o tipo das demandas da planilha (a coluna "Tipo de demanda", quando há, vale por linha) */
  tipoId: string | null
  origem: string
  /** 'AAAA-MM-DDTHH:MM' (hora local, -03:00) ou ISO */
  recebidaEm: string
  /** rodovia normalizada → local (null = sem local: fica o texto) */
  locais: Record<string, string | null>
  /** item (`chaveItem`: aba!linha) → equipe, tipo e serviço */
  itens: Record<string, AtribuicaoItem>
}

export interface ItemPrevia {
  /** aba!linha (a chave da atribuição no mapa) */
  chave: string
  aba: string
  linha: number
  numero: string | null
  tipoId: string | null
  grupo: string
  rodovia: string | null
  trecho_id: string | null
  trecho_nome: string | null
  lados: Lado[]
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
  servico_id: string | null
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

/** A chave de um item da planilha (a aba e a linha). */
export const chaveItem = (aba: string, linha: number): string => `${aba}!${linha}`

/** Os serviços que o item pode pedir: os do pacote do tipo da equipe; sem tipo (ou sem pacote), os da obra. */
export function servicosDoItem(
  equipeId: string | null | undefined,
  equipes: readonly { id: string; frente_id?: string | null }[],
  frentes: readonly TipoEquipeDemanda[],
  servicos: readonly ServicoDemanda[]
): { id: string; rotulo: string }[] {
  const tipo = equipeId
    ? frentes.find((f) => f.id === equipes.find((e) => e.id === equipeId)?.frente_id)
    : undefined
  const rotulo = (s: ServicoDemanda, r?: string | null): string =>
    `${r || s.descricao}${s.unidade ? ` (${s.unidade})` : ''}`
  if (tipo?.servicos?.length)
    return tipo.servicos.flatMap((p) => {
      const s = servicos.find((x) => x.id === p.item_orcamentario_id)
      return s ? [{ id: s.id, rotulo: rotulo(s, p.rotulo) }] : []
    })
  return servicos.map((s) => ({ id: s.id, rotulo: rotulo(s) }))
}

const PALAVRAS_VAZIAS = new Set([
  'para',
  'com',
  'sem',
  'das',
  'dos',
  'nas',
  'nos',
  'pela',
  'pelo',
  'de',
  'da',
  'do'
])

/** As raízes das palavras de um texto (4 letras: "placas" casa com "placa" e "podar", com "poda"). */
function raizes(texto: string): Set<string> {
  return new Set(
    normalizarTitulo(texto.replace(/\([^)]*\)/g, ' '))
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !PALAVRAS_VAZIAS.has(w))
      .map((w) => w.slice(0, 4))
  )
}

/**
 * O serviço que o texto do item sugere entre as opções: a única opção; ou a que divide mais palavras com o texto
 * (sem empate). Sem palavra em comum, nenhum.
 */
export function sugerirServico(
  texto: string,
  opcoes: readonly { id: string; rotulo: string }[]
): string | null {
  if (opcoes.length === 1) return opcoes[0]!.id
  const alvo = raizes(texto)
  let melhor: string | null = null
  let nota = 0
  let empate = false
  for (const o of opcoes) {
    let n = 0
    for (const w of raizes(o.rotulo)) if (alvo.has(w)) n++
    if (n > nota) {
      melhor = o.id
      nota = n
      empate = false
    } else if (n === nota && n > 0) empate = true
  }
  return nota > 0 && !empate ? melhor : null
}

/**
 * Troca a equipe de uma atribuição: o tipo vem da equipe e o serviço fica quando está no pacote do tipo novo; senão,
 * a única opção (ou o que o texto do item sugere).
 */
export function trocarEquipe(
  a: AtribuicaoItem,
  equipeId: string | null,
  c: Pick<CadastroDemandas, 'equipes' | 'frentes' | 'servicos'>,
  texto = ''
): AtribuicaoItem {
  const eq = equipeId ? c.equipes.find((e) => e.id === equipeId) : undefined
  const opcoes = equipeId ? servicosDoItem(equipeId, c.equipes, c.frentes, c.servicos ?? []) : []
  const servico =
    a.servico_id && opcoes.some((o) => o.id === a.servico_id)
      ? a.servico_id
      : equipeId
        ? sugerirServico(texto, opcoes)
        : null
  return {
    equipe_id: equipeId,
    frente_id: eq?.frente_id ?? (equipeId ? null : a.frente_id),
    servico_id: servico,
    pela_base: false
  }
}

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
    equipe_id: c.equipes.find((e) => casa(e.nome))?.id ?? null,
    frente_id: c.frentes.find((f) => casa(f.nome))?.id ?? null
  }
}

/** O texto de uma linha que ajuda a achar o serviço: o elemento, a ação e o detalhe (a aba é a equipe, não o pedido). */
function textoDaLinha(l: LinhaLida): string {
  return [
    textoDaCelula(l.valores.elemento ?? null),
    textoDaCelula(l.valores.acao ?? null),
    textoDaCelula(l.valores.detalhe ?? null)
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * Associações iniciais: o primeiro tipo ativo, os locais pelo número da rodovia e, em cada item, a equipe (pelo nome
 * da aba; aba com o nome de um tipo reparte entre as equipes dele pela base na rodovia) e o serviço (a única opção do
 * pacote, ou o que o texto do item sugere).
 */
export function sugerirMapa(
  planilha: Pick<PlanilhaDemandas, 'abas'>,
  c: CadastroDemandas,
  agora: string
): MapaDemandas {
  const locais: Record<string, string | null> = {}
  const linhas: {
    chave: string
    texto: string
    atr: AtribuicaoItem & { trecho_id: string | null }
  }[] = []
  for (const a of planilha.abas) {
    if (a.cabecalho == null) continue
    const g = sugerirGrupo(a.nome, c)
    for (const l of a.linhas) {
      const r = textoDaCelula(l.valores.rodovia ?? null)
      if (r && !(chaveRodovia(r) in locais)) locais[chaveRodovia(r)] = sugerirLocal(r, c.locais)
      const eq = g.equipe_id ? c.equipes.find((e) => e.id === g.equipe_id) : undefined
      linhas.push({
        chave: chaveItem(a.nome, l.linha),
        texto: textoDaLinha(l),
        atr: {
          equipe_id: g.equipe_id,
          frente_id: eq?.frente_id ?? g.frente_id,
          servico_id: null,
          pela_base: false,
          trecho_id: r ? (locais[chaveRodovia(r)] ?? null) : null
        }
      })
    }
  }
  distribuirPelaBase(
    linhas.map((x) => x.atr),
    c
  )
  const itens: Record<string, AtribuicaoItem> = {}
  for (const x of linhas) {
    const opcoes =
      x.atr.equipe_id || !c.equipes.some((e) => e.frente_id)
        ? servicosDoItem(x.atr.equipe_id, c.equipes, c.frentes, c.servicos ?? [])
        : []
    itens[x.chave] = {
      equipe_id: x.atr.equipe_id,
      frente_id: x.atr.frente_id,
      servico_id: sugerirServico(x.texto, opcoes),
      pela_base: !!x.atr.pela_base
    }
  }
  return {
    tipoId: c.tipos.find((t) => t.ativo)?.id ?? null,
    origem: '',
    recebidaEm: agora,
    locais,
    itens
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
  const chave = chaveItem(aba.nome, l.linha)
  const atr = mapa.itens[chave]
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

  // lados (um item pode pedir mais de um: "SUL/NORTE")
  const sentido = textoDaCelula(l.valores.sentido ?? null)
  const ld = ladoDoSentido(sentido, local?.lado_rotulos)
  let lados: Lado[] = ld.lados
  if (ld.situacao === 'desconhecido')
    avisos.push(`Sentido "${sentido}" não reconhecido: o item fica sem lado`)
  if (lados.length && !local) lados = []
  else if (lados.length && local) {
    const fora = lados.filter((x) => !(local.lado_rotulos && x in local.lado_rotulos))
    if (fora.length) {
      avisos.push(
        `O local ${local.nome} não tem o lado ${fora.join(' e ')}: ${fora.length === lados.length ? 'o item fica sem lado' : 'fica de fora do item'}`
      )
      lados = lados.filter((x) => !fora.includes(x))
    }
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

  const equipe = atr?.equipe_id ? c.equipes.find((e) => e.id === atr.equipe_id) : undefined
  return {
    chave,
    aba: aba.nome,
    linha: l.linha,
    numero,
    tipoId,
    grupo: aba.nome,
    rodovia,
    trecho_id: local?.id ?? null,
    trecho_nome: local?.nome ?? null,
    lados,
    lado_texto: sentido,
    km_inicial: kmIni,
    km_final: kmFim,
    km_texto: kmTexto,
    elemento: textoDaCelula(l.valores.elemento ?? null),
    acao: textoDaCelula(l.valores.acao ?? null),
    detalhe,
    extras: Object.keys(extras).length ? extras : null,
    prazo_em: pz.valor,
    equipe_id: equipe?.id ?? null,
    frente_id: equipe?.frente_id ?? atr?.frente_id ?? null,
    servico_id: atr?.servico_id ?? null,
    equipePelaBase: !!(equipe && atr?.pela_base),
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
export function distribuirPelaBase(
  itens: {
    equipe_id: string | null
    frente_id: string | null
    trecho_id: string | null
    equipePelaBase?: boolean
    pela_base?: boolean
  }[],
  c: Pick<CadastroDemandas, 'equipes' | 'locais'>
): void {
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
    if ('pela_base' in it) it.pela_base = naBase.length > 0
    else it.equipePelaBase = naBase.length > 0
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
          item_orcamentario_id: it.servico_id,
          trecho_id: it.trecho_id,
          lados: it.lados,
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
