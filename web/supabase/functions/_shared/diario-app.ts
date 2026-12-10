// O relatório do sistema de diário de obra (diariodeobra.app) montado a partir do diário do InfraWork. Lógica pura
// (sem rede nem Deno): a Edge Function diario-obra usa na prévia e no envio, e o vitest testa
// (src/features/conserva/diario/diario-app.test.ts).
//
// O formato é o da API do app web de lá (https://api.diariodeobra.app/v2), lido do próprio app em 03/12/2026:
//   - o relatório nasce com POST /obras/{obra}/relatorios { modeloDeRelatorioId, data: 'DD/MM/AAAA', … } e é salvo
//     inteiro com PUT /obras/{obra}/relatorios/{id}; nele vão o horário de trabalho, o clima (manhã, tarde e noite:
//     Claro | Nublado | Chuvoso e Praticável | Impraticável), a mão de obra e os equipamentos (itens do cadastro da
//     empresa lá, pelo _id);
//   - atividades, ocorrências e comentários têm rota própria (POST …/atividade, …/ocorrencia, …/comentario), com o id
//     escolhido por quem cria (tarefaId e _id: UUID);
//   - as fotos sobem uma a uma (multipart, campo "arquivo") em https://upload.diariodeobra.app/v2, com a legenda na
//     consulta (descricao=…); a resposta traz o "arquivo" com que a foto ficou lá (conferido no app web de lá em
//     07/12/2026: GaleriaFotos → fotoRelatorio, e PUT|DELETE …/fotos/{arquivo} para a legenda e a exclusão).

export type Json = Record<string, unknown>

type Condicao = 'bom' | 'nublado' | 'chuva' | 'impraticavel'

/** O que o envio lê do diário do InfraWork (obra_diario, ou a proposta do dia ainda não salva). */
export interface DiarioDoDia {
  id: string | null
  /** AAAA-MM-DD */
  data: string
  clima: Partial<Record<'manha' | 'tarde' | 'noite', Condicao | string | null>> | null
  chuva_mm: number | null
  /** 'HH:MM' ou 'HH:MM:SS' */
  expediente_inicio: string | null
  expediente_fim: string | null
  efetivo: Array<{ funcao?: unknown; quantidade?: unknown; vinculo?: unknown }>
  equipamentos: Array<{ descricao?: unknown; apelido?: unknown; quantidade?: unknown; horas?: unknown }>
  atividades: Json[]
  ocorrencias: string | null
  comentarios: string | null
  /** demandas atendidas no dia (retrato do aprovado ou proposta) */
  demandas?: Json[]
}

/** Uma foto escolhida no diário. */
export interface FotoDoDiario {
  foto_id: string
  legenda: string | null
  ordem?: number | null
}

/** Um item do cadastro da empresa lá (equipamento ou mão de obra). */
export interface ItemDoCadastro {
  _id: string
  descricao: string
  categoria?: Json | null
}

export type Vinculo = 'propria' | 'terceiros'

/** Uma linha de mão de obra ou de equipamento, com o item do cadastro de lá que ela usa (null = será criado). */
export interface LinhaDoCadastro {
  /** a descrição como vai lá (e a chave de comparação com o cadastro) */
  descricao: string
  quantidade: number
  /** só equipamentos: horas no dia (todas as unidades juntas) */
  horas: number | null
  /** só mão de obra: própria ou de terceiros (null nos equipamentos) */
  vinculo: Vinculo | null
  /** o item do cadastro de lá com a mesma descrição; null = o envio cria no cadastro */
  cadastro: ItemDoCadastro | null
  /** mão de obra que o envio cria: a categoria de lá que combina com o vínculo (null = o cadastro de lá não tem) */
  categoria: Json | null
}

export interface AtividadeDoApp {
  descricao: string
  observacao: string | null
  /** quantidade executada no dia (vai no "controle de produção" de lá) */
  realizado: number | null
  unidade: string | null
  /** 2 = Em andamento (serviço do dia); 3 = Concluída (demanda atendida) */
  status: 2 | 3
}

export type ClimaDoApp = { clima: 'Claro' | 'Nublado' | 'Chuvoso'; condicao: 'Praticável' | 'Impraticável'; ativo: boolean }

/** O relatório que vai, já no vocabulário de lá. */
export interface RelatorioDoApp {
  /** DD/MM/AAAA */
  data: string
  horarioDeTrabalho: {
    expedienteInicio: string | null
    expedienteFim: string | null
    intervaloInicio: null
    intervaloFim: null
    horasTrabalhadas: string | null
  }
  clima: { indicePluviometrico: number | null; manha: ClimaDoApp; tarde: ClimaDoApp; noite: ClimaDoApp }
  maoDeObra: LinhaDoCadastro[]
  equipamentos: LinhaDoCadastro[]
  atividades: AtividadeDoApp[]
  ocorrencias: string[]
  comentarios: string[]
  fotos: Array<{ foto_id: string; descricao: string | null }>
}

// ── Formatos ────────────────────────────────────────────────────────────────────────────────────────────────────

/** AAAA-MM-DD → DD/MM/AAAA (a data dos relatórios lá). */
export function dataDoApp(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) throw new Error(`Data inválida: ${iso}`)
  return `${m[3]}/${m[2]}/${m[1]}`
}

/** DD/MM/AAAA (ou AAAA-MM-DD) → AAAA-MM-DD. */
export function dataIso(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v)
  if (br) return `${br[3]}-${br[2]}-${br[1]}`
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v)
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null
}

/** 'HH:MM:SS' ou 'H:MM' → 'HH:MM' (o app só aceita cinco caracteres). */
export function hora(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = /^(\d{1,2}):(\d{2})/.exec(v.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${m[2]}`
}

/** Minutos entre duas horas 'HH:MM' (fim depois do início; senão null). */
function minutosEntre(ini: string | null, fim: string | null): number | null {
  if (!ini || !fim) return null
  const a = Number(ini.slice(0, 2)) * 60 + Number(ini.slice(3, 5))
  const b = Number(fim.slice(0, 2)) * 60 + Number(fim.slice(3, 5))
  return b > a ? b - a : null
}

/** Minutos → 'HH:MM'. */
export function hhmm(minutos: number): string {
  const m = Math.max(0, Math.round(minutos))
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** 'HH:MM' → "8h", "8h e 30min", "30min" (como o app escreve). */
export function descricaoDaHora(v: string | null): string | null {
  if (!v) return null
  const [h, m] = v.split(':').map((x) => Number(x) || 0)
  if (!m) return `${h}h`
  if (!h) return `${String(m).padStart(2, '0')}min`
  return `${h}h e ${String(m).padStart(2, '0')}min`
}

/** A chave de comparação de descrições: sem acento, sem caixa, espaços simples. */
export function chave(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const numero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const fmt = (n: number): string => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 })

// ── Clima ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A condição do InfraWork no par de lá (tempo e praticabilidade). Período sem condição vai desligado. */
export function climaDoApp(c: unknown): ClimaDoApp {
  switch (c) {
    case 'bom':
      return { clima: 'Claro', condicao: 'Praticável', ativo: true }
    case 'nublado':
      return { clima: 'Nublado', condicao: 'Praticável', ativo: true }
    case 'chuva':
      return { clima: 'Chuvoso', condicao: 'Praticável', ativo: true }
    case 'impraticavel':
      return { clima: 'Chuvoso', condicao: 'Impraticável', ativo: true }
    default:
      return { clima: 'Claro', condicao: 'Praticável', ativo: false }
  }
}

// ── Atividades ──────────────────────────────────────────────────────────────────────────────────────────────────

/** km com 3 casas, como nos diários de lá: 208 → "208,000". */
export function kmDoDiario(n: number): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false })
}

const kmCurto = (n: number): string => n.toLocaleString('pt-BR', { maximumFractionDigits: 3, useGrouping: false })

/**
 * Os km de uma atividade: "km 208,000 ao km 210,000" por faixa. Quando o km foi mudado à mão no diário (não bate
 * mais com as faixas dos lançamentos), vale o texto do diário.
 */
function kmsDaAtividade(a: Json): string | null {
  const faixas = (Array.isArray(a.faixas) ? (a.faixas as unknown[]) : []).flatMap((f) => {
    const o = f && typeof f === 'object' ? (f as Json) : {}
    const i = numero(o.km_inicial)
    const fim = numero(o.km_final)
    return i == null ? [] : [{ i, fim: fim != null && fim > i ? fim : null }]
  })
  const km = texto(a.km_texto)
  const doLancamento = faixas.map((f) => kmCurto(f.i) + (f.fim != null ? ` a ${kmCurto(f.fim)}` : '')).join('; ')
  if (faixas.length && (!km || km === doLancamento))
    return faixas
      .map((f) => (f.fim != null ? `km ${kmDoDiario(f.i)} ao km ${kmDoDiario(f.fim)}` : `km ${kmDoDiario(f.i)}`))
      .join('; ')
  return km ? `km ${km}` : null
}

/** A linha do trecho de um lançamento: "Trecho: BR-060 km 208,000 ao km 210,000 Sul (Roçada manual 01)". */
export function linhaDoTrecho(a: Json): string | null {
  const onde = [texto(a.local), kmsDaAtividade(a), texto(a.lado_rotulo)].filter(Boolean).join(' ')
  if (!onde) return null
  const quem = texto(a.equipe_nome) ?? texto(a.executor)
  return `Trecho: ${onde}${quem ? ` (${quem})` : ''}`
}

/** Os textos sem repetir (a comparação ignora acento, caixa e espaço), na ordem em que aparecem. */
function unicos(xs: Array<string | null>): string[] {
  const vistos = new Map<string, string>()
  for (const x of xs) if (x && !vistos.has(chave(x))) vistos.set(chave(x), x)
  return [...vistos.values()]
}

/** O nome do serviço de uma atividade do diário. */
const nomeDoServico = (a: Json): string => texto(a.servico) ?? texto(a.frente) ?? texto(a.obs) ?? 'Atividade'

/**
 * As atividades do dia, uma por serviço, no formato dos diários de lá:
 *
 *   Serviço Executado: Roçada manual – BR-060 (Sul - Norte)
 *
 *   <o texto do serviço no diário>
 *
 *   Trecho: BR-060 km 208,000 ao km 210,000 Sul (Roçada manual 01)
 *   Trecho: BR-060 km 352,600 ao km 351,700 Norte (Roçada manual 02)
 *
 * A produção do dia vai somada quando os lançamentos do serviço têm a mesma unidade.
 */
export function atividadesPorServico(atividades: Json[]): AtividadeDoApp[] {
  const grupos = new Map<string, Json[]>()
  for (const a of atividades) {
    const k = texto(a.item_orcamentario_id) ?? chave(nomeDoServico(a))
    const g = grupos.get(k)
    if (g) g.push(a)
    else grupos.set(k, [a])
  }
  return [...grupos.values()].map((g) => {
    const nome = nomeDoServico(g[0]!)
    const locais = unicos(g.map((a) => texto(a.local)))
    const lados = unicos(g.map((a) => texto(a.lado_rotulo)))
    const cabeca =
      `Serviço Executado: ${nome}` +
      (locais.length ? ` – ${locais.join(' / ')}` : '') +
      (lados.length ? ` (${lados.join(' - ')})` : '')
    const padrao = g.map((a) => texto(a.texto_diario)).find(Boolean) ?? null
    const trechos = unicos(g.map(linhaDoTrecho))
    const descricao = [cabeca, padrao, trechos.length ? trechos.join('\n') : null].filter(Boolean).join('\n\n')
    const obs = unicos(
      g.flatMap((a) => {
        const o = texto(a.obs)
        return [a.chuva === true ? 'Com chuva.' : null, o && chave(o) !== chave(nome) ? o : null]
      })
    )
    const comQtd = g.filter((a) => (numero(a.quantidade) ?? 0) > 0)
    const unidades = unicos(comQtd.map((a) => texto(a.unidade)))
    const soma = comQtd.reduce((t, a) => t + (numero(a.quantidade) ?? 0), 0)
    const comProducao = soma > 0 && unidades.length === 1 && comQtd.every((a) => !!texto(a.unidade))
    return {
      descricao,
      observacao: obs.length ? obs.join(' ') : null,
      realizado: comProducao ? Math.round(soma * 100) / 100 : null,
      unidade: comProducao ? unidades[0]! : null,
      status: 2 as const
    }
  })
}

/** Uma demanda atendida no dia vira atividade concluída: "Atendimento TRO 22712026 item 1 — Sarjeta: limpeza". */
function atividadeDaDemanda(d: Json): AtividadeDoApp {
  const ident = [texto(d.tipo), texto(d.numero)].filter(Boolean).join(' ')
  const item = numero(d.item)
  const oQue = [texto(d.elemento) ?? texto(d.grupo), texto(d.acao)].filter(Boolean).join(': ')
  const onde = [texto(d.local), texto(d.km_texto) ? `km ${texto(d.km_texto)}` : null].filter(Boolean).join(' ')
  const lado = texto(d.lado_rotulo) ? ` (${texto(d.lado_rotulo)})` : ''
  const descricao = [
    `Atendimento ${ident}${item != null ? ` item ${item}` : ''}`.trim(),
    oQue || null,
    onde ? `${onde}${lado}` : null
  ]
    .filter(Boolean)
    .join(' — ')
  const obs = [
    texto(d.hora) ? `Atendido às ${texto(d.hora)}` : null,
    texto(d.atendido_por_nome) ? `por ${texto(d.atendido_por_nome)}` : null,
    texto(d.obs)
  ]
    .filter(Boolean)
    .join(' ')
  return { descricao, observacao: obs ? `${obs}.`.replace(/\.\.$/, '.') : null, realizado: null, unidade: null, status: 3 }
}

/** Parágrafos (separados por linha em branco) viram itens: uma ocorrência ou um comentário cada. */
export function paragrafos(t: string | null | undefined): string[] {
  return (t ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
}

// ── Mão de obra e equipamentos ─────────────────────────────────────────────────────────────────────────────────

/** A chave de uma linha: a descrição; na mão de obra de terceiros, a descrição e o vínculo. */
export function chaveDaLinha(l: { descricao: string; vinculo?: Vinculo | null }): string {
  return chave(l.descricao) + (l.vinculo === 'terceiros' ? '|terceiros' : '')
}

/**
 * A categoria de lá para a mão de obra que o envio cria: a que tem "terceir" no nome para terceiros, a de "própria"
 * para a própria; sem ela, a mais usada no cadastro (lá a categoria é obrigatória). Cadastro sem categoria: null.
 */
export function categoriaDoVinculo(cadastro: ItemDoCadastro[], vinculo: Vinculo): Json | null {
  const cats = new Map<string, { cat: Json; n: number }>()
  for (const c of cadastro) {
    const cat = c.categoria
    const id = cat ? texto(cat._id) : null
    if (!cat || !id) continue
    const atual = cats.get(id)
    if (atual) atual.n++
    else cats.set(id, { cat, n: 1 })
  }
  const todas = [...cats.values()].sort((a, b) => b.n - a.n)
  const nome = (x: { cat: Json }): string => chave(texto(x.cat.descricao) ?? '')
  const achou =
    vinculo === 'terceiros'
      ? todas.find((x) => nome(x).includes('terceir'))
      : todas.find((x) => nome(x).includes('propri')) ?? todas.find((x) => !nome(x).includes('terceir'))
  const cat = (achou ?? todas[0])?.cat
  return cat ? { _id: texto(cat._id), descricao: texto(cat.descricao) } : null
}

/**
 * Junta as linhas de mesma descrição (e vínculo), somando quantidade e horas, e liga cada uma ao item do cadastro de
 * lá com a mesma descrição. A linha sem item leva a categoria que o envio usa para criá-lo.
 */
function linhasDoCadastro(
  linhas: Array<{ descricao: string; quantidade: number; horas: number | null; vinculo: Vinculo | null }>,
  cadastro: ItemDoCadastro[]
): LinhaDoCadastro[] {
  const porChave = new Map<string, ItemDoCadastro>()
  for (const c of cadastro) if (c?._id && texto(c.descricao) && !porChave.has(chave(c.descricao))) porChave.set(chave(c.descricao), c)
  const juntas = new Map<string, LinhaDoCadastro>()
  for (const l of linhas) {
    const k = chaveDaLinha(l)
    const atual = juntas.get(k)
    if (atual) {
      atual.quantidade += l.quantidade
      atual.horas = atual.horas == null && l.horas == null ? null : (atual.horas ?? 0) + (l.horas ?? 0)
    } else {
      const item = porChave.get(chave(l.descricao)) ?? null
      juntas.set(k, {
        descricao: l.descricao,
        quantidade: l.quantidade,
        horas: l.horas,
        vinculo: l.vinculo,
        cadastro: item,
        categoria: !item && l.vinculo ? categoriaDoVinculo(cadastro, l.vinculo) : null
      })
    }
  }
  return [...juntas.values()]
}

/** A descrição do equipamento lá: a do InfraWork ("MF 4292 (MVE.8580)"); sem ela, o apelido. */
function descricaoDoEquipamento(e: { descricao?: unknown; apelido?: unknown }): string | null {
  return texto(e.descricao) ?? texto(e.apelido)
}

// ── Montagem ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * O relatório que vai para o sistema de diário, a partir do diário do dia, das fotos escolhidas e dos cadastros de
 * mão de obra e de equipamentos da empresa lá (para dizer o que já existe e o que o envio vai criar).
 */
export function montarRelatorioDoApp(
  d: DiarioDoDia,
  fotos: FotoDoDiario[],
  cadastros: { maoDeObra: ItemDoCadastro[]; equipamentos: ItemDoCadastro[] }
): RelatorioDoApp {
  const ini = hora(d.expediente_inicio)
  const fim = hora(d.expediente_fim)
  const trabalhadas = minutosEntre(ini, fim)
  // a linha com zero vai como zero (os diários de lá listam a estrutura toda, com 0 em quem faltou no dia)
  const maoDeObra = linhasDoCadastro(
    (d.efetivo ?? []).flatMap((e) => {
      const descricao = texto(e.funcao)
      const q = numero(e.quantidade)
      if (!descricao || q == null || q < 0) return []
      const vinculo: Vinculo = e.vinculo === 'terceiros' ? 'terceiros' : 'propria'
      return [{ descricao, quantidade: Math.round(q), horas: null, vinculo }]
    }),
    cadastros.maoDeObra
  )
  const equipamentos = linhasDoCadastro(
    (d.equipamentos ?? []).flatMap((e) => {
      const descricao = descricaoDoEquipamento(e)
      if (!descricao) return []
      const q = numero(e.quantidade)
      return [{ descricao, quantidade: q == null ? 1 : Math.max(0, Math.round(q)), horas: numero(e.horas), vinculo: null }]
    }),
    cadastros.equipamentos
  )
  const atividades: AtividadeDoApp[] = [
    ...atividadesPorServico(d.atividades ?? []),
    ...(d.demandas ?? []).map(atividadeDaDemanda)
  ]
  return {
    data: dataDoApp(d.data),
    horarioDeTrabalho: {
      expedienteInicio: ini,
      expedienteFim: fim,
      intervaloInicio: null,
      intervaloFim: null,
      horasTrabalhadas: trabalhadas != null ? hhmm(trabalhadas) : null
    },
    clima: {
      indicePluviometrico: numero(d.chuva_mm),
      manha: climaDoApp(d.clima?.manha),
      tarde: climaDoApp(d.clima?.tarde),
      noite: climaDoApp(d.clima?.noite)
    },
    maoDeObra,
    equipamentos,
    atividades,
    ocorrencias: paragrafos(d.ocorrencias),
    comentarios: paragrafos(d.comentarios),
    fotos: [...fotos]
      .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
      .map((f) => ({ foto_id: f.foto_id, descricao: texto(f.legenda) }))
  }
}

// ── Corpos das chamadas ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * Quantas fotos da proposta vão quando o diário do dia nasce no envio: todas as do dia, na ordem da hora, até o limite
 * de fotos de um diário (o mesmo de diario_salvar).
 */
export const FOTOS_DA_PROPOSTA = 300

const HORARIO_VAZIO = { inicio: null, fim: null, total: null, segundos: null, descricao: null }

const inteiro = (v: unknown): number => {
  const n = Number.parseInt(String(v ?? 0), 10)
  return Number.isFinite(n) ? n : 0
}

/**
 * O relatório inteiro como o app de lá prepara antes de salvar (PUT): modelo com descrição, mão de obra com a opção
 * e quantidades inteiras, equipamentos com quantidade inteira, prazo sem vazio e só as atividades com id ou
 * descrição.
 */
export function prepararParaSalvar(rel: Json): Json {
  const e = JSON.parse(JSON.stringify(rel)) as Json
  const modelo = (e.modeloDeRelatorio && typeof e.modeloDeRelatorio === 'object' ? e.modeloDeRelatorio : null) as Json | null
  if (modelo) {
    const d = typeof modelo.descricao === 'string' ? modelo.descricao.replace(/( )+/g, ' ') : null
    modelo.descricao = d && d !== ' ' ? d : 'Relatório Diário de Obra (RDO)'
  }
  const mao = (e.maoDeObra && typeof e.maoDeObra === 'object' ? e.maoDeObra : null) as Json | null
  if (mao) {
    mao.opcaoSelecionada = mao.opcaoSelecionada || 'padrao'
    if (Array.isArray(mao.padrao)) for (const l of mao.padrao as Json[]) l.quantidade = inteiro(l.quantidade)
  }
  if (Array.isArray(e.equipamentos)) for (const l of e.equipamentos as Json[]) l.quantidade = inteiro(l.quantidade)
  const prazo = (e.prazo && typeof e.prazo === 'object' ? e.prazo : null) as Json | null
  if (prazo) {
    prazo.aVencer = prazo.aVencer || 0
    prazo.contratual = prazo.contratual || 0
    prazo.decorrido = prazo.decorrido || 0
  }
  if (Array.isArray(e.atividades)) e.atividades = (e.atividades as Json[]).filter((a) => a?.tarefaId || a?.descricao)
  return e
}

/** O corpo de criação do relatório (sem copiar nada do relatório anterior de lá). */
export function corpoDaCriacao(r: RelatorioDoApp, modeloId: string): Json {
  return {
    modeloDeRelatorioId: modeloId,
    data: r.data,
    dataFim: null,
    copiarInformacoes: false,
    copiarInformacoesEspecifico: false,
    copiarInformacoesData: null,
    copiar: {
      clima: false,
      maoDeObra: false,
      equipamentos: false,
      atividades: false,
      ocorrencias: false,
      controleDeMaterial: false,
      comentarios: false
    }
  }
}

/** A linha de equipamento lá, com as horas do dia (total e descrição no formato do app). */
function equipamentoNoRelatorio(l: LinhaDoCadastro, item: ItemDoCadastro): Json {
  const minutos = l.horas != null && l.horas > 0 ? Math.round(l.horas * 60) : null
  const total = minutos != null ? hhmm(minutos) : null
  return {
    _id: item._id,
    descricao: item.descricao,
    quantidade: l.quantidade,
    ativo: true,
    horario: { inicio: null, fim: null, total, segundos: minutos != null ? minutos * 60 : 0, descricao: descricaoDaHora(total) }
  }
}

/**
 * O relatório de lá com o que o InfraWork preenche: horário, clima, mão de obra e equipamentos (cada linha com o item
 * do cadastro de lá, já existente ou recém-criado). O resto do relatório (atividades, fotos, assinaturas, campos que
 * o InfraWork não conhece) segue como veio de lá.
 */
export function relatorioAtualizado(
  existente: Json,
  r: RelatorioDoApp,
  itens: { maoDeObra: Map<string, ItemDoCadastro>; equipamentos: Map<string, ItemDoCadastro> }
): Json {
  const atualMao = (existente.maoDeObra && typeof existente.maoDeObra === 'object' ? existente.maoDeObra : {}) as Json
  const climaAtual = (existente.clima && typeof existente.clima === 'object' ? existente.clima : {}) as Json
  const horarioAtual = (existente.horarioDeTrabalho && typeof existente.horarioDeTrabalho === 'object'
    ? existente.horarioDeTrabalho
    : {}) as Json
  // duas linhas no mesmo item de lá (a mesma função própria e de terceiros) viram uma, somada
  const mao: Json[] = []
  const porId = new Map<string, Json>()
  for (const l of r.maoDeObra) {
    const item = itens.maoDeObra.get(chaveDaLinha(l))
    if (!item) continue
    const ja = porId.get(item._id)
    if (ja) {
      ja.quantidade = (ja.quantidade as number) + l.quantidade
      continue
    }
    const linha: Json = {
      _id: item._id,
      descricao: item.descricao,
      quantidade: l.quantidade,
      ativo: true,
      categoria: item.categoria ?? { _id: null, descricao: null }
    }
    porId.set(item._id, linha)
    mao.push(linha)
  }
  const eqp = r.equipamentos.flatMap((l) => {
    const item = itens.equipamentos.get(chaveDaLinha(l))
    return item ? [equipamentoNoRelatorio(l, item)] : []
  })
  return {
    ...existente,
    horarioDeTrabalho: { ...horarioAtual, ...r.horarioDeTrabalho },
    clima: { ...climaAtual, ...r.clima },
    maoDeObra: { ...atualMao, opcaoSelecionada: 'padrao', padrao: mao },
    equipamentos: eqp
  }
}

/** O corpo de uma atividade lá (POST …/atividade). `tarefaId` é escolhido por quem cria. */
export function corpoDaAtividade(a: AtividadeDoApp, tarefaId: string): Json {
  const comProducao = a.realizado != null && !!a.unidade
  return {
    cronograma: false,
    maisOpcoes: comProducao,
    tarefaId,
    item: null,
    descricao: a.descricao,
    observacao: a.observacao,
    porcentagem: null,
    porcentagemAnterior: null,
    horario: { ...HORARIO_VAZIO },
    controleDeProducao: {
      ativo: comProducao,
      unidade: comProducao ? a.unidade : null,
      quantidade: null,
      realizado: comProducao ? a.realizado : null,
      realizadoAnterior: null,
      acumulado: null
    },
    etapa: { _id: null, item: null, descricao: null },
    status: a.status === 3 ? { id: 3, descricao: 'Concluída' } : { id: 2, descricao: 'Em Andamento' },
    maoDeObra: [],
    ocorrencias: [],
    fotos: [],
    videos: [],
    camposPersonalizados: []
  }
}

/** O corpo de uma ocorrência lá (POST …/ocorrencia). */
export function corpoDaOcorrencia(descricao: string, id: string): Json {
  return {
    _id: id,
    descricao,
    maisOpcoes: false,
    horario: { ...HORARIO_VAZIO },
    tarefa: { _id: null, descricao: null },
    tags: [],
    fotos: [],
    videos: [],
    camposPersonalizados: []
  }
}

/** O corpo de um comentário lá (POST …/comentario). */
export function corpoDoComentario(descricao: string): Json {
  return { _id: null, descricao, camposPersonalizados: [] }
}

/**
 * O corpo de um item novo no cadastro de lá (POST /equipamentos ou /mao-de-obra-padrao). A mão de obra vai com a
 * categoria (lá ela é obrigatória: sem ela o sistema responde com erro).
 */
export function corpoDoCadastro(tipo: 'equipamento' | 'maoDeObra', descricao: string, categoria?: Json | null): Json {
  return tipo === 'equipamento'
    ? { _id: null, descricao, quantidade: 1, ativo: true, horario: { inicio: null, fim: null, total: null, segundos: 0, descricao: null } }
    : { _id: null, descricao, quantidade: 1, ativo: true, categoria: categoria ?? { _id: null, descricao: null } }
}

// ── Leitura das respostas de lá ─────────────────────────────────────────────────────────────────────────────────

/** Os itens de um cadastro de lá (lista direta, ou dentro de "padrao"/"data"), com _id e descrição. */
export function itensDoCadastro(corpo: unknown, campo?: string): ItemDoCadastro[] {
  let lista: unknown = corpo
  if (campo && corpo && typeof corpo === 'object' && !Array.isArray(corpo)) lista = (corpo as Json)[campo]
  if (!Array.isArray(lista) && lista && typeof lista === 'object') {
    const o = lista as Json
    lista = Array.isArray(o.data) ? o.data : Array.isArray(o.dados) ? o.dados : []
  }
  if (!Array.isArray(lista)) return []
  return lista.flatMap((x) => {
    if (!x || typeof x !== 'object') return []
    const o = x as Json
    const id = texto(o._id) ?? texto(o.id)
    const descricao = texto(o.descricao) ?? texto(o.nome)
    if (!id || !descricao) return []
    return [{ _id: id, descricao, categoria: o.categoria && typeof o.categoria === 'object' ? (o.categoria as Json) : null }]
  })
}

/** O resumo do relatório de lá: id, número, data (AAAA-MM-DD) e situação. */
export function resumoDoRelatorio(o: Json): { id: string | null; numero: unknown; data: string | null; situacao: string | null } {
  const st = o.status
  const situacao =
    st && typeof st === 'object' ? texto((st as Json).descricao) : texto(st) ?? texto(o.situacao)
  return { id: texto(o._id) ?? texto(o.id), numero: o.numero ?? null, data: dataIso(o.data), situacao }
}

/** As seções que o modelo de relatório da obra lá liga (null = não se sabe: todas). */
export interface SecoesDoModelo {
  horarioDeTrabalho: boolean
  condicaoClimatica: boolean
  maoDeObra: boolean
  equipamento: boolean
  atividade: boolean
  ocorrencia: boolean
  comentario: boolean
  galeriaDeFoto: boolean
}

export function secoesDoModelo(modelo: unknown): SecoesDoModelo | null {
  if (!modelo || typeof modelo !== 'object') return null
  const itens = (modelo as Json).itens
  if (!itens || typeof itens !== 'object') return null
  const i = itens as Json
  const lig = (k: string) => i[k] !== false
  return {
    horarioDeTrabalho: lig('horarioDeTrabalho'),
    condicaoClimatica: lig('condicaoClimatica'),
    maoDeObra: lig('maoDeObra'),
    equipamento: lig('equipamento'),
    atividade: lig('atividade'),
    ocorrencia: lig('ocorrencia'),
    comentario: lig('comentario'),
    galeriaDeFoto: lig('galeriaDeFoto')
  }
}

/** O que do diário não cabe no modelo de lá (a seção está desligada no modelo, mas o diário tem conteúdo). */
export function foraDoModelo(r: RelatorioDoApp, s: SecoesDoModelo | null): string[] {
  if (!s) return []
  const fora: string[] = []
  if (!s.horarioDeTrabalho && (r.horarioDeTrabalho.expedienteInicio || r.horarioDeTrabalho.expedienteFim))
    fora.push('Horário de trabalho')
  if (!s.condicaoClimatica && (r.clima.manha.ativo || r.clima.tarde.ativo || r.clima.noite.ativo)) fora.push('Condição climática')
  if (!s.maoDeObra && r.maoDeObra.length) fora.push('Mão de obra')
  if (!s.equipamento && r.equipamentos.length) fora.push('Equipamentos')
  if (!s.atividade && r.atividades.length) fora.push('Atividades')
  if (!s.ocorrencia && r.ocorrencias.length) fora.push('Ocorrências')
  if (!s.comentario && r.comentarios.length) fora.push('Comentários')
  if (!s.galeriaDeFoto && r.fotos.length) fora.push('Galeria de fotos')
  return fora
}

/** Quantidade com a unidade, para a prévia: "0,48 ha". */
export const quantidadeComUnidade = (q: number | null, u: string | null): string | null =>
  q == null ? null : `${fmt(q)}${u ? ` ${u}` : ''}`
