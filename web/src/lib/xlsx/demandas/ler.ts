/**
 * Leitor da planilha de demandas do cliente (o .xlsx do fiscal: uma aba por equipe, uma linha por ponto, a foto do
 * pedido e a da correção DENTRO da célula). O ExcelJS não lê a foto dentro da célula; aqui o pacote é lido direto
 * (JSZip + as partes XML), e cada foto é ligada à célula pela cadeia do Excel:
 *
 *   <c vm="N"> → xl/metadata.xml valueMetadata[N-1] → rc v → futureMetadata XLRICHVALUE bk[v] → <xlrd:rvb i>
 *   → xl/richData/rdrichvalue.xml rv[i] (o valor da chave _rvRel:LocalImageIdentifier da estrutura do rv)
 *   → xl/richData/richValueRel.xml rel[k] → _rels/richValueRel.xml.rels → xl/media/imageX.png
 *
 * Por segurança, também as fotos flutuantes (xl/drawings) entram, ligadas à célula do canto de cima à esquerda (é o
 * que a resposta exportada pelo InfraWork usa, e o que versões antigas do Excel gravam).
 */
import JSZip from 'jszip'
import { CAMPOS_DO_CABECALHO, campoDoTitulo, type CampoDemanda, type ValorCelula } from './colunas'
import {
  atributos,
  idRelacao,
  lerParte,
  letraDaColuna,
  referencia,
  relacoes,
  textoXml
} from './xml'

/** Uma foto da planilha, pelo caminho da mídia no pacote. */
export interface FotoNaPlanilha {
  /** `xl/media/image1.png` */
  caminho: string
  /** dentro da célula (Excel 365) ou flutuante, ancorada na célula */
  origem: 'celula' | 'desenho'
}

export interface ColunaLida {
  /** índice da coluna (0 = A) */
  indice: number
  letra: string
  titulo: string
  campo: CampoDemanda
}

export interface LinhaLida {
  /** linha do Excel (1 = a primeira) */
  linha: number
  /** valores por campo (o primeiro de cada campo; extras à parte) */
  valores: Partial<Record<Exclude<CampoDemanda, 'extra'>, ValorCelula>>
  /** colunas sem lugar no item, como vieram (título original e texto) */
  extras: { titulo: string; valor: ValorCelula }[]
  evidencias: FotoNaPlanilha[]
  correcoes: FotoNaPlanilha[]
  /** fotos em colunas que não são EVIDÊNCIA nem CORREÇÃO (a prévia avisa) */
  outrasFotos: { coluna: string; foto: FotoNaPlanilha }[]
}

export interface AbaLida {
  nome: string
  /** linha do cabeçalho; null = a aba não tem as colunas de uma planilha de demandas */
  cabecalho: number | null
  colunas: ColunaLida[]
  linhas: LinhaLida[]
  /** fotos da aba fora das linhas lidas (no cabeçalho, em linha vazia) */
  fotosSoltas: number
  oculta: boolean
}

export interface PlanilhaDemandas {
  abas: AbaLida[]
  /** os bytes de uma foto do pacote (a mesma mídia pode estar em duas células) */
  lerFoto(caminho: string): Promise<Uint8Array>
}

/** Célula lida: o valor e, se houver, a foto dentro dela. */
interface CelulaCrua {
  coluna: number
  linha: number
  valor: ValorCelula
  vm: number | null
}

// ── Partes do pacote ───────────────────────────────────────────────────────────────────────────────────────

async function textosCompartilhados(zip: JSZip, caminho: string | null): Promise<string[]> {
  const xml = caminho ? await lerParte(zip, caminho) : null
  if (!xml) return []
  const out: string[] = []
  for (const m of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)) {
    const corpo = (m[1] ?? '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
    let t = ''
    for (const x of corpo.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g))
      t += textoXml(x[1] ?? '')
    out.push(t)
  }
  return out
}

/** As células de uma aba (valor e vm), sem DOM. */
function celulasDaAba(xml: string, compartilhados: string[]): CelulaCrua[] {
  const out: CelulaCrua[] = []
  const dados = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml)?.[1] ?? ''
  for (const m of dados.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const a = atributos(m[1]!)
    const ref = a.r ? referencia(a.r) : null
    if (!ref) continue
    const corpo = m[2] ?? ''
    const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(corpo)?.[1]
    let valor: ValorCelula = null
    switch (a.t) {
      case 's':
        valor = v != null ? (compartilhados[Number(v)] ?? null) : null
        break
      case 'inlineStr': {
        let t = ''
        for (const x of corpo.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) t += textoXml(x[1] ?? '')
        valor = t
        break
      }
      case 'str':
        valor = v != null ? textoXml(v) : null
        break
      case 'b':
        valor = v === '1'
        break
      case 'e':
        // #VALUE!, #REF!… (a célula com foto dentro guarda #VALUE! para versões antigas)
        valor = null
        break
      case 'd':
        valor = v != null ? textoXml(v) : null
        break
      default:
        valor = v != null && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null
    }
    if (typeof valor === 'string' && valor.trim() === '') valor = null
    out.push({
      coluna: ref.coluna,
      linha: ref.linha,
      valor,
      vm: a.vm ? Number(a.vm) : null
    })
  }
  return out
}

/** vm (1, 2, …) → caminho da mídia, pela cadeia metadata → richData. Vazio quando o pacote não tem fotos na célula. */
async function fotosDasCelulas(zip: JSZip): Promise<(vm: number) => string | null> {
  const nada = (): null => null
  const meta = await lerParte(zip, 'xl/metadata.xml')
  if (!meta) return nada
  // tipos de metadado (rc t é 1-based); só o XLRICHVALUE interessa
  const tipos = [...meta.matchAll(/<metadataType\b([^>]*?)\/?>/g)].map((m) => atributos(m[1]!).name)
  // futureMetadata XLRICHVALUE: cada bk aponta o rv (rvb i)
  const futuros = new Map<string, number[]>()
  for (const m of meta.matchAll(/<futureMetadata\b([^>]*)>([\s\S]*?)<\/futureMetadata>/g)) {
    const nome = atributos(m[1]!).name ?? ''
    const lista = [...m[2]!.matchAll(/<bk\b[^>]*>([\s\S]*?)<\/bk>/g)].map((b) => {
      const i = /<[\w:]*rvb\b([^>]*?)\/?>/.exec(b[1]!)
      return i ? Number(atributos(i[1]!).i) : -1
    })
    futuros.set(nome, lista)
  }
  // valueMetadata: vm N → bk N-1 → rc { t, v }
  const valores = /<valueMetadata\b[^>]*>([\s\S]*?)<\/valueMetadata>/.exec(meta)?.[1] ?? ''
  const vms = [...valores.matchAll(/<bk\b[^>]*>([\s\S]*?)<\/bk>/g)].map((b) => {
    const rc = /<rc\b([^>]*?)\/?>/.exec(b[1]!)
    const a = rc ? atributos(rc[1]!) : {}
    return { t: Number(a.t ?? 1), v: Number(a.v ?? -1) }
  })

  const rvXml =
    (await lerParte(zip, 'xl/richData/rdrichvalue.xml')) ??
    (await lerParte(zip, 'xl/richData/richValue.xml'))
  const estXml = await lerParte(zip, 'xl/richData/rdrichvaluestructure.xml')
  const relXml = await lerParte(zip, 'xl/richData/richValueRel.xml')
  if (!rvXml || !relXml) return nada
  // estrutura: a posição da chave do identificador da imagem em cada estrutura
  const posImagem = estXml
    ? [...estXml.matchAll(/<s\b[^>]*>([\s\S]*?)<\/s>/g)].map((s) => {
        const chaves = [...s[1]!.matchAll(/<k\b([^>]*?)\/?>/g)].map((k) => atributos(k[1]!).n ?? '')
        return chaves.findIndex((n) => n === '_rvRel:LocalImageIdentifier')
      })
    : []
  const rvs = [...rvXml.matchAll(/<rv\b([^>]*)>([\s\S]*?)<\/rv>/g)].map((m) => {
    const s = Number(atributos(m[1]!).s ?? 0)
    const vals = [...m[2]!.matchAll(/<v\b[^>]*>([\s\S]*?)<\/v>/g)].map((v) => v[1]!.trim())
    const pos = posImagem[s] ?? 0
    const k = Number(vals[pos < 0 ? -1 : pos])
    return Number.isFinite(k) ? k : -1
  })
  const relIds = [...relXml.matchAll(/<rel\b([^>]*?)\/?>/g)].map((m) => idRelacao(atributos(m[1]!)))
  const alvos = await relacoes(zip, 'xl/richData/richValueRel.xml')
  return (vm: number) => {
    const md = vms[vm - 1]
    if (!md) return null
    const tipo = tipos[md.t - 1] ?? 'XLRICHVALUE'
    if (tipo !== 'XLRICHVALUE') return null
    const rv = futuros.get('XLRICHVALUE')?.[md.v]
    if (rv == null || rv < 0) return null
    const k = rvs[rv]
    if (k == null || k < 0) return null
    const id = relIds[k]
    return id ? (alvos.get(id)?.alvo ?? null) : null
  }
}

/** Fotos flutuantes da aba (xl/drawings), ligadas à célula do canto de cima à esquerda. */
async function fotosDoDesenho(
  zip: JSZip,
  parteAba: string,
  xmlAba: string
): Promise<{ coluna: number; linha: number; caminho: string }[]> {
  const ids = [...xmlAba.matchAll(/<drawing\b([^>]*?)\/?>/g)]
    .map((m) => idRelacao(atributos(m[1]!)))
    .filter((x): x is string => !!x)
  if (!ids.length) return []
  const rels = await relacoes(zip, parteAba)
  const out: { coluna: number; linha: number; caminho: string }[] = []
  for (const id of ids) {
    const parte = rels.get(id)?.alvo
    if (!parte) continue
    const xml = await lerParte(zip, parte)
    if (!xml) continue
    const relsDesenho = await relacoes(zip, parte)
    for (const m of xml.matchAll(
      /<(?:\w+:)?(oneCellAnchor|twoCellAnchor)\b[^>]*>([\s\S]*?)<\/(?:\w+:)?\1>/g
    )) {
      const corpo = m[2]!
      const de = /<(?:\w+:)?from\b[^>]*>([\s\S]*?)<\/(?:\w+:)?from>/.exec(corpo)?.[1]
      if (!de) continue
      const col = Number(/<(?:\w+:)?col\b[^>]*>(\d+)</.exec(de)?.[1])
      const lin = Number(/<(?:\w+:)?row\b[^>]*>(\d+)</.exec(de)?.[1])
      const blip = /<(?:\w+:)?blip\b([^>]*?)\/?>/.exec(corpo)
      const rid = blip ? idRelacao(atributos(blip[1]!), 'embed') : null
      const caminho = rid ? relsDesenho.get(rid)?.alvo : null
      if (!Number.isFinite(col) || !Number.isFinite(lin) || !caminho) continue
      out.push({ coluna: col, linha: lin + 1, caminho })
    }
  }
  return out
}

// ── Aba ────────────────────────────────────────────────────────────────────────────────────────────────────

const MAX_LINHA_CABECALHO = 15

function montarAba(
  nome: string,
  oculta: boolean,
  celulas: CelulaCrua[],
  fotoDoVm: (vm: number) => string | null,
  flutuantes: { coluna: number; linha: number; caminho: string }[]
): AbaLida {
  const porLinha = new Map<number, CelulaCrua[]>()
  for (const c of celulas) {
    const l = porLinha.get(c.linha) ?? []
    l.push(c)
    porLinha.set(c.linha, l)
  }
  // cabeçalho: a primeira das primeiras linhas com ao menos três campos conhecidos
  let cabecalho: number | null = null
  for (const n of [...porLinha.keys()].sort((a, b) => a - b)) {
    if (n > MAX_LINHA_CABECALHO) break
    const campos = new Set(
      (porLinha.get(n) ?? [])
        .map((c) => (typeof c.valor === 'string' ? campoDoTitulo(c.valor) : null))
        .filter((x): x is CampoDemanda => !!x && CAMPOS_DO_CABECALHO.includes(x))
    )
    if (campos.size >= 3) {
      cabecalho = n
      break
    }
  }
  const fotosTotais =
    celulas.filter((c) => c.vm != null && fotoDoVm(c.vm)).length + flutuantes.length
  if (cabecalho == null)
    return { nome, cabecalho: null, colunas: [], linhas: [], fotosSoltas: fotosTotais, oculta }

  const colunas: ColunaLida[] = (porLinha.get(cabecalho) ?? [])
    .filter((c) => c.valor != null && String(c.valor).trim() !== '')
    .map((c) => ({
      indice: c.coluna,
      letra: letraDaColuna(c.coluna),
      titulo: String(c.valor).replace(/\s+/g, ' ').trim(),
      campo: campoDoTitulo(String(c.valor)) ?? 'extra'
    }))
    .sort((a, b) => a.indice - b.indice)
  const colunaDe = new Map(colunas.map((c) => [c.indice, c]))

  // fotos por célula (dentro e flutuantes)
  const fotosPorCelula = new Map<string, FotoNaPlanilha[]>()
  const pendurar = (col: number, lin: number, f: FotoNaPlanilha): void => {
    const k = `${col}:${lin}`
    const l = fotosPorCelula.get(k) ?? []
    l.push(f)
    fotosPorCelula.set(k, l)
  }
  for (const c of celulas)
    if (c.vm != null) {
      const caminho = fotoDoVm(c.vm)
      if (caminho) pendurar(c.coluna, c.linha, { caminho, origem: 'celula' })
    }
  for (const f of flutuantes) pendurar(f.coluna, f.linha, { caminho: f.caminho, origem: 'desenho' })

  const linhasComDados = new Set<number>()
  for (const c of celulas) if (c.linha > cabecalho && c.valor != null) linhasComDados.add(c.linha)
  for (const k of fotosPorCelula.keys()) {
    const lin = Number(k.split(':')[1])
    if (lin > cabecalho) linhasComDados.add(lin)
  }

  const linhas: LinhaLida[] = []
  let usadas = 0
  for (const n of [...linhasComDados].sort((a, b) => a - b)) {
    const linha: LinhaLida = {
      linha: n,
      valores: {},
      extras: [],
      evidencias: [],
      correcoes: [],
      outrasFotos: []
    }
    let temValor = false
    for (const c of porLinha.get(n) ?? []) {
      const col = colunaDe.get(c.coluna)
      if (!col || c.valor == null) continue
      temValor = true
      if (col.campo === 'extra') linha.extras.push({ titulo: col.titulo, valor: c.valor })
      else if (
        col.campo !== 'evidencia' &&
        col.campo !== 'correcao' &&
        !(col.campo in linha.valores)
      )
        linha.valores[col.campo] = c.valor
    }
    for (const [k, fotos] of fotosPorCelula) {
      const [col, lin] = k.split(':').map(Number)
      if (lin !== n) continue
      const c = colunaDe.get(col!)
      usadas += fotos.length
      if (c?.campo === 'evidencia') linha.evidencias.push(...fotos)
      else if (c?.campo === 'correcao') linha.correcoes.push(...fotos)
      else
        for (const foto of fotos)
          linha.outrasFotos.push({ coluna: c?.titulo ?? letraDaColuna(col!), foto })
    }
    if (temValor || linha.evidencias.length || linha.correcoes.length || linha.outrasFotos.length)
      linhas.push(linha)
  }
  return { nome, cabecalho, colunas, linhas, fotosSoltas: fotosTotais - usadas, oculta }
}

/** Lê a planilha de demandas: as abas com as linhas e as fotos de cada célula. */
export async function lerPlanilhaDemandas(
  dados: ArrayBuffer | Uint8Array
): Promise<PlanilhaDemandas> {
  const zip = await JSZip.loadAsync(dados)
  const wb = await lerParte(zip, 'xl/workbook.xml')
  if (!wb) throw new Error('O arquivo não é uma planilha do Excel (.xlsx).')
  const relsWb = await relacoes(zip, 'xl/workbook.xml')
  const sstParte =
    [...relsWb.values()].find((r) => /\/sharedStrings$/.test(r.tipo))?.alvo ??
    'xl/sharedStrings.xml'
  const compartilhados = await textosCompartilhados(zip, sstParte)
  const fotoDoVm = await fotosDasCelulas(zip)

  const abas: AbaLida[] = []
  for (const m of wb.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const a = atributos(m[1]!)
    const id = idRelacao(a)
    const parte = id ? relsWb.get(id)?.alvo : null
    if (!parte || !a.name) continue
    const xml = await lerParte(zip, parte)
    if (!xml) continue
    const celulas = celulasDaAba(xml, compartilhados)
    const flutuantes = await fotosDoDesenho(zip, parte, xml)
    abas.push(
      montarAba(
        a.name,
        a.state === 'hidden' || a.state === 'veryHidden',
        celulas,
        fotoDoVm,
        flutuantes
      )
    )
  }
  const cache = new Map<string, Promise<Uint8Array>>()
  return {
    abas,
    lerFoto(caminho) {
      let p = cache.get(caminho)
      if (!p) {
        const f = zip.file(caminho)
        if (!f) return Promise.reject(new Error(`Foto ${caminho} não está no arquivo`))
        p = f.async('uint8array')
        cache.set(caminho, p)
      }
      return p
    }
  }
}

/** Tipo da imagem pelos primeiros bytes (PNG, JPEG, GIF, BMP, WebP); null se não for imagem conhecida. */
export function tipoDaImagem(b: Uint8Array): 'png' | 'jpeg' | 'gif' | 'bmp' | 'webp' | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return 'png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif'
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return 'bmp'
  if (b.length >= 12 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return 'webp'
  return null
}

/** Largura e altura (px) de um PNG ou JPEG pelo cabeçalho; null quando não dá para saber. */
export function tamanhoDaImagem(b: Uint8Array): { largura: number; altura: number } | null {
  const tipo = tipoDaImagem(b)
  if (tipo === 'png' && b.length >= 24) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    return { largura: dv.getUint32(16), altura: dv.getUint32(20) }
  }
  if (tipo === 'jpeg') {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++
        continue
      }
      const marca = b[i + 1]!
      // SOF0..SOF15, menos DHT (C4), JPG (C8) e DAC (CC)
      if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc)
        return { altura: (b[i + 5]! << 8) | b[i + 6]!, largura: (b[i + 7]! << 8) | b[i + 8]! }
      if (marca === 0xd8 || marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) {
        i += 2
        continue
      }
      i += 2 + ((b[i + 2]! << 8) | b[i + 3]!)
    }
  }
  return null
}
