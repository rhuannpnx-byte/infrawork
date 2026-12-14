/**
 * O documento do atendimento de uma demanda (gaveta do item › PDF do atendimento, ou a demanda inteira pelo menu da
 * linha): na identidade visual da empresa dona da obra, uma folha por item com a situação em destaque (atendido em,
 * por quem, no prazo ou fora), o que, onde, a equipe e o serviço, o mapa com o alfinete no km, as fotos da evidência
 * e da correção e os lançamentos ligados. Com mais de um item, a primeira folha resume a demanda.
 *
 * Aqui só a montagem (pura, testada); quem busca fotos, mapa e marca é `gerar-atendimento.ts`.
 */
import { kmDaPosicao } from '@/lib/xlsx/conserva/layouts'
import { textoDoKmDemanda } from '@/lib/xlsx/demandas/colunas'
import { formatNumber } from '@/lib/format'
import type { MarcaDoDocumento } from '@/lib/marca/empresa-documento'
import { contar, rotuloDemandaItemSituacao, rotuloDemandaPrazoOrigem } from '@/lib/rotulos'
import type { DemandaItemSituacao, DemandaItemVista } from '@/types/demandas'
import { esc } from '../diario/pdf'
import { dataHoraBR, prazoBR } from './prazo'
import { kmDoItem, ladoDoItem, type NumeracaoDoLocal } from './resposta'

export interface FotoDoAtendimento {
  /** data URL; null quando o arquivo não pôde ser lido */
  src: string | null
  quando: string | null
  obs: string | null
}

export interface LancamentoDoAtendimento {
  data: string
  servico: string
  quantidade: string
  onde: string | null
  equipe: string
  por: string | null
}

export interface MapaDoAtendimento {
  src: string
  legenda: string
  comSatelite: boolean
}

export interface ItemDoAtendimento {
  /** "TRO 2532 · item 5" */
  titulo: string
  ordem: number
  situacao: DemandaItemSituacao
  /** atendido: no prazo ou fora; os demais, null */
  noPrazo: boolean | null
  oQue: string
  detalhe: string | null
  onde: string
  comoVeio: string | null
  equipe: string | null
  servico: string | null
  recebida: string
  prazo: string | null
  quando: { rotulo: string; valor: string } | null
  por: { rotulo: string; valor: string } | null
  obs: string | null
  mapa: MapaDoAtendimento | null
  /** por que não há mapa */
  semMapa: string
  evidencias: FotoDoAtendimento[]
  correcoes: FotoDoAtendimento[]
  lancamentos: LancamentoDoAtendimento[]
}

export interface DocumentoAtendimento {
  marca: MarcaDoDocumento
  obra: { codigo: string; nome: string }
  demanda: {
    tipo: string
    numero: string
    descricao: string | null
    origem: string | null
    recebida: string
  }
  itens: ItemDoAtendimento[]
  emitidoEm: number
}

/** O lançamento como vem da view enriquecida (o que o documento usa). */
export interface LancamentoLido {
  data: string
  servico_display_nome: string
  qtd: number
  unidade: string | null
  equipe_display_nome: string
  trecho_id: string | null
  trecho_nome: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  lado_rotulo: string | null
  criado_por_nome: string | null
}

const dataBR = (d: string): string => d.split('-').reverse().join('/')

/** "BR-060 · km 249,7 a 250,2 · Sul" do lançamento (o km pela numeração do local). */
export function ondeDoLancamento(
  l: LancamentoLido,
  locais: readonly NumeracaoDoLocal[]
): string | null {
  const local = l.trecho_id ? locais.find((x) => x.id === l.trecho_id) : null
  let km: string | null = null
  if (local && l.posicao_inicio_m != null) {
    const ini = kmDaPosicao(Number(l.posicao_inicio_m), local)
    const fim = l.posicao_fim_m != null ? kmDaPosicao(Number(l.posicao_fim_m), local) : null
    km = textoDoKmDemanda(ini, fim)
  }
  const partes = [l.trecho_nome, km ? `km ${km}` : null, l.lado_rotulo].filter(Boolean)
  return partes.length ? partes.join(' · ') : null
}

export function lancamentoDoAtendimento(
  l: LancamentoLido,
  locais: readonly NumeracaoDoLocal[]
): LancamentoDoAtendimento {
  return {
    data: dataBR(l.data),
    servico: l.servico_display_nome,
    quantidade: `${formatNumber(Number(l.qtd), 2)}${l.unidade ? ` ${l.unidade}` : ''}`,
    onde: ondeDoLancamento(l, locais),
    equipe: l.equipe_display_nome,
    por: l.criado_por_nome
  }
}

/** "BR-060 · km 249,7 a 250,2 · LD e LE" do item. */
export function ondeDoItem(item: DemandaItemVista, locais: readonly NumeracaoDoLocal[]): string {
  const km = kmDoItem(item, locais).texto
  const lado = ladoDoItem(item)
  return (
    [item.trecho_nome ?? item.local_texto, km ? `km ${km}` : null, lado]
      .filter(Boolean)
      .join(' · ') || 'Sem local'
  )
}

export function itemDoAtendimento(
  item: DemandaItemVista,
  extra: {
    locais: readonly NumeracaoDoLocal[]
    mapa: MapaDoAtendimento | null
    evidencias: FotoDoAtendimento[]
    correcoes: FotoDoAtendimento[]
    lancamentos: LancamentoDoAtendimento[]
  }
): ItemDoAtendimento {
  const comoVeio =
    item.trecho_id && (item.local_texto || item.lado_texto || item.km_texto)
      ? [item.local_texto, item.lado_texto, item.km_texto ? `km ${item.km_texto}` : null]
          .filter(Boolean)
          .join(' · ')
      : null
  const servico = item.servico_nome
    ? `${item.servico_nome}${item.servico_unidade ? ` (${item.servico_unidade})` : ''}`
    : null
  const recebida = [dataHoraBR(item.recebida_em), item.origem].filter(Boolean).join(' · ')
  const prazo = item.prazo_efetivo
    ? [
        prazoBR(item.prazo_efetivo),
        item.prazo_origem ? rotuloDemandaPrazoOrigem(item.prazo_origem) : null
      ]
        .filter(Boolean)
        .join(' · ')
    : null
  const semMapa = !item.trecho_id
    ? 'Item sem local: sem mapa.'
    : 'O local não tem traçado ou o item não tem km: sem mapa.'
  return {
    titulo: `${item.tipo_nome} ${item.numero} · item ${item.ordem}`,
    ordem: item.ordem,
    situacao: item.situacao,
    noPrazo: item.situacao === 'atendido' ? !item.atendido_fora_do_prazo : null,
    oQue: [item.elemento, item.acao].filter(Boolean).join(' — ') || '—',
    detalhe: item.detalhe,
    onde: ondeDoItem(item, extra.locais),
    comoVeio,
    equipe: item.equipe_nome ?? item.frente_nome,
    servico,
    recebida,
    prazo,
    quando: item.atendido_em
      ? {
          rotulo: item.situacao === 'cancelado' ? 'Cancelado em' : 'Atendido em',
          valor: dataHoraBR(item.atendido_em)
        }
      : null,
    por: item.atendido_por_nome
      ? {
          rotulo: item.situacao === 'em_atendimento' ? 'Pego por' : 'Por',
          valor: item.atendido_por_nome
        }
      : null,
    obs: item.obs_atendimento,
    mapa: extra.mapa,
    semMapa,
    evidencias: extra.evidencias,
    correcoes: extra.correcoes,
    lancamentos: extra.lancamentos
  }
}

/** "Atendimento TRO 2532 item 5" ou, com a demanda inteira, "Atendimento TRO 2532". */
export function tituloDoAtendimento(doc: DocumentoAtendimento): string {
  const base = `Atendimento ${doc.demanda.tipo} ${doc.demanda.numero}`
  return doc.itens.length === 1 ? `${base} item ${doc.itens[0]!.ordem}` : base
}

/** "Atendido · 14/12/2026 10:32" para o resumo da demanda. */
export function situacaoCurta(i: ItemDoAtendimento): string {
  const s = rotuloDemandaItemSituacao(i.situacao)
  return i.quando ? `${s} · ${i.quando.valor}` : s
}

// ── HTML ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** As cores do papel (não seguem o tema da tela): as do PDF do diário; o destaque é o da empresa. */
const C = {
  tinta: 'oklch(24% 0.01 90)',
  texto: 'oklch(34% 0.01 90)',
  apoio: 'oklch(48% 0.01 90)',
  linha: 'oklch(82% 0.006 90)',
  linhaFina: 'oklch(90% 0.005 90)',
  fundo: 'oklch(97% 0.004 90)',
  ok: 'oklch(42% 0.11 150)',
  okFundo: 'oklch(96% 0.03 150)',
  aviso: 'oklch(47% 0.12 60)',
  avisoFundo: 'oklch(96% 0.04 80)',
  pendente: 'oklch(42% 0.12 255)',
  pendenteFundo: 'oklch(96% 0.02 255)'
} as const

function css(acento: string): string {
  return `
  @page { size: A4 portrait; margin: 11mm 11mm 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Segoe UI", Arial, system-ui, sans-serif; font-size: 9pt; line-height: 1.35; color: ${C.texto};
    background: white; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .quebra { break-before: page; page-break-before: always; }
  .cab { display: flex; justify-content: space-between; align-items: flex-end; gap: 6mm;
    border-bottom: 2px solid ${acento}; padding-bottom: 3mm; margin-bottom: 3.5mm; }
  .marca { display: flex; align-items: center; gap: 3mm; min-width: 0; }
  .logo { max-height: 15mm; max-width: 62mm; object-fit: contain; display: block; }
  .icone { height: 12mm; width: 12mm; object-fit: contain; display: block; }
  .empresa { font-size: 12pt; font-weight: 700; color: ${C.tinta}; letter-spacing: -0.01em; }
  .cab-dir { text-align: right; min-width: 0; }
  .rotulo { font-size: 7.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: ${acento}; }
  .titulo { font-size: 15pt; font-weight: 700; color: ${C.tinta}; letter-spacing: -0.01em; line-height: 1.15; }
  .sub { font-size: 8.5pt; color: ${C.apoio}; margin-top: 0.4mm; }
  .faixa { display: flex; align-items: center; gap: 3mm; flex-wrap: wrap; border: 1px solid; border-radius: 1.2mm;
    padding: 2.2mm 3mm; margin-bottom: 3.5mm; font-size: 9.5pt; color: ${C.tinta}; }
  .faixa b { font-weight: 700; }
  .faixa .selo { font-size: 8pt; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; }
  .faixa .fim { margin-left: auto; font-size: 8pt; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
  .s-atendido { border-color: ${C.ok}; background: ${C.okFundo}; }
  .s-atendido .selo { color: ${C.ok}; }
  .s-fora { border-color: ${C.aviso}; background: ${C.avisoFundo}; }
  .s-fora .selo, .s-fora .fim { color: ${C.aviso}; }
  .s-pendente { border-color: ${C.pendente}; background: ${C.pendenteFundo}; }
  .s-pendente .selo { color: ${C.pendente}; }
  .s-cancelado { border-color: ${C.linha}; background: ${C.fundo}; }
  .s-cancelado .selo { color: ${C.apoio}; }
  .fatos { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2.2mm 5mm; margin: 0 0 3mm; }
  .fato { min-width: 0; }
  .fato.largo { grid-column: 1 / -1; }
  .fato dt { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: ${C.apoio}; }
  .fato dd { margin: 0.4mm 0 0; color: ${C.tinta}; }
  .fato .forte { font-size: 11pt; font-weight: 700; }
  .fato .det { color: ${C.texto}; font-size: 8.5pt; margin-top: 0.5mm; }
  h3 { font-size: 7.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: ${acento};
    margin: 3.5mm 0 1.6mm; break-after: avoid; page-break-after: avoid; }
  h3 span { color: ${C.apoio}; font-weight: 600; letter-spacing: 0.04em; text-transform: none; }
  .mapa { margin: 0; break-inside: avoid; page-break-inside: avoid; }
  .mapa img { width: 100%; display: block; border: 1px solid ${C.linha}; border-radius: 1mm; }
  figcaption { font-size: 7.5pt; color: ${C.apoio}; margin-top: 1mm; }
  .vazio { font-size: 8.5pt; color: ${C.apoio}; margin: 0; }
  .antes-depois { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; align-items: start; }
  .antes-depois h3 { margin-top: 3mm; }
  .fotos { display: grid; gap: 2.5mm; }
  .fotos.c1 { grid-template-columns: 1fr; }
  .fotos.c2 { grid-template-columns: 1fr 1fr; }
  .foto { margin: 0; break-inside: avoid; page-break-inside: avoid; }
  .foto .quadro { background: ${C.fundo}; border: 1px solid ${C.linha}; border-radius: 1mm; display: flex;
    align-items: center; justify-content: center; overflow: hidden; }
  .c1 .quadro { height: 56mm; }
  .c2 .quadro { height: 36mm; }
  .foto img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
  .foto .falta { font-size: 8pt; color: ${C.apoio}; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: ${C.apoio};
    background: ${C.fundo}; border-top: 1px solid ${C.linha}; border-bottom: 1px solid ${C.linha}; text-align: left;
    padding: 1.2mm 1.6mm; }
  td { vertical-align: top; padding: 1.5mm 1.6mm; border-bottom: 1px solid ${C.linhaFina}; color: ${C.tinta}; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .data { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .apoio { color: ${C.apoio}; }
  .rodape { margin-top: 3.5mm; padding-top: 1.5mm; border-top: 1px solid ${C.linhaFina}; font-size: 7pt; color: ${C.apoio};
    display: flex; justify-content: space-between; gap: 4mm; }
`
}

function cabecalho(doc: DocumentoAtendimento, titulo: string): string {
  const m = doc.marca
  const marca = m.logo
    ? `<img class="logo" src="${esc(m.logo)}" alt="${esc(m.nome)}"/>`
    : `${m.icone ? `<img class="icone" src="${esc(m.icone)}" alt=""/>` : ''}<div class="empresa">${esc(m.nome)}</div>`
  return `<header class="cab">
    <div class="marca">${marca}</div>
    <div class="cab-dir">
      <div class="rotulo">Atendimento de demanda</div>
      <div class="titulo">${esc(titulo)}</div>
      <div class="sub">${esc(obraTexto(doc))}</div>
    </div>
  </header>`
}

const obraTexto = (doc: DocumentoAtendimento): string =>
  [doc.obra.codigo, doc.obra.nome].filter(Boolean).join(' · ')

function rodape(doc: DocumentoAtendimento, titulo: string): string {
  return `<footer class="rodape"><span>${esc(`${doc.marca.nome} · ${obraTexto(doc)}`)}</span><span>${esc(
    `${titulo} · emitido em ${dataHoraBR(new Date(doc.emitidoEm).toISOString())}`
  )}</span></footer>`
}

function faixa(i: ItemDoAtendimento): string {
  const classe =
    i.situacao === 'atendido'
      ? i.noPrazo === false
        ? 's-fora'
        : 's-atendido'
      : i.situacao === 'cancelado'
        ? 's-cancelado'
        : 's-pendente'
  const partes: string[] = []
  if (i.quando)
    partes.push(`${esc(i.quando.rotulo.replace(/^\S+ /, ''))} <b>${esc(i.quando.valor)}</b>`)
  if (i.por)
    partes.push(`${i.por.rotulo === 'Por' ? 'por' : 'pego por'} <b>${esc(i.por.valor)}</b>`)
  if (!i.quando && i.prazo && i.situacao !== 'cancelado')
    partes.push(`prazo <b>${esc(i.prazo)}</b>`)
  const fim = i.noPrazo === true ? 'No prazo' : i.noPrazo === false ? 'Fora do prazo' : ''
  return `<div class="faixa ${classe}"><span class="selo">${esc(
    rotuloDemandaItemSituacao(i.situacao)
  )}</span><span>${partes.join(' ')}</span>${fim ? `<span class="fim">${fim}</span>` : ''}</div>`
}

function fato(
  rotulo: string,
  valor: string,
  extra: { largo?: boolean; forte?: boolean; det?: string | null } = {}
): string {
  return `<div class="fato${extra.largo ? ' largo' : ''}"><dt>${esc(rotulo)}</dt><dd><div class="${
    extra.forte ? 'forte' : ''
  }">${esc(valor)}</div>${extra.det ? `<div class="det">${esc(extra.det)}</div>` : ''}</dd></div>`
}

function fotos(
  titulo: string,
  apoio: string,
  lista: readonly FotoDoAtendimento[],
  vazio: string
): string {
  const cab = `<h3>${esc(titulo)} <span>· ${esc(apoio)}${lista.length ? ` · ${esc(contar(lista.length, 'foto', 'fotos'))}` : ''}</span></h3>`
  if (!lista.length) return `${cab}<p class="vazio">${esc(vazio)}</p>`
  // uma foto ocupa a coluna; duas ou mais, duas por linha
  const figuras = lista
    .map((f, n) => {
      const legenda = [`Foto ${n + 1}`, f.quando, f.obs].filter(Boolean).join(' · ')
      const img = f.src
        ? `<img src="${esc(f.src)}" alt="${esc(`${titulo}, foto ${n + 1}`)}"/>`
        : '<span class="falta">Foto indisponível</span>'
      return `<figure class="foto"><div class="quadro">${img}</div><figcaption>${esc(legenda)}</figcaption></figure>`
    })
    .join('')
  return `${cab}<div class="fotos ${lista.length === 1 ? 'c1' : 'c2'}">${figuras}</div>`
}

function lancamentos(lista: readonly LancamentoDoAtendimento[]): string {
  const cab = `<h3>Lançamentos ligados <span>· ${esc(
    lista.length ? contar(lista.length, 'lançamento', 'lançamentos') : 'nenhum'
  )}</span></h3>`
  if (!lista.length)
    return `${cab}<p class="vazio">Nenhum lançamento de produção atendeu este item.</p>`
  const linhas = lista
    .map(
      (l) =>
        `<tr><td class="data">${esc(l.data)}</td><td>${esc(l.servico)}</td><td class="num">${esc(
          l.quantidade
        )}</td><td>${l.onde ? esc(l.onde) : '<span class="apoio">—</span>'}</td><td>${esc(l.equipe)}</td><td>${
          l.por ? esc(l.por) : '<span class="apoio">—</span>'
        }</td></tr>`
    )
    .join('')
  return `${cab}<table><thead><tr><th>Data</th><th>Serviço</th><th class="num">Quantidade</th><th>Onde</th><th>Equipe</th><th>Lançado por</th></tr></thead><tbody>${linhas}</tbody></table>`
}

function folhaDoItem(doc: DocumentoAtendimento, i: ItemDoAtendimento, quebra: boolean): string {
  const fatos = [
    fato('O que', i.oQue, { largo: true, forte: true, det: i.detalhe }),
    fato('Onde', i.onde, { largo: true, det: i.comoVeio ? `Como veio: ${i.comoVeio}` : null }),
    fato('Equipe', i.equipe ?? 'Sem equipe'),
    fato('Serviço', i.servico ?? 'Sem serviço'),
    fato('Recebida', i.recebida),
    fato('Prazo', i.prazo ?? 'Sem prazo'),
    ...(i.obs ? [fato('Observação do atendimento', i.obs, { largo: true })] : [])
  ].join('')
  const mapa = i.mapa
    ? `<figure class="mapa"><img src="${esc(i.mapa.src)}" alt="${esc(`Mapa: ${i.mapa.legenda}`)}"/><figcaption>${esc(
        `${i.mapa.legenda} · o alfinete marca o km onde o pedido começa${
          i.mapa.comSatelite
            ? ' · imagem de satélite: Esri'
            : ' · sem a imagem de satélite (sem internet)'
        }`
      )}</figcaption></figure>`
    : `<p class="vazio">${esc(i.semMapa)}</p>`
  return `<section class="${quebra ? 'quebra' : ''}">
    ${cabecalho(doc, i.titulo)}
    ${faixa(i)}
    <dl class="fatos">${fatos}</dl>
    <h3>Localização</h3>
    ${mapa}
    <div class="antes-depois">
      <div>${fotos('Evidência', 'como estava', i.evidencias, 'O pedido veio sem foto.')}</div>
      <div>${fotos(
        'Correção',
        'como ficou',
        i.correcoes,
        i.situacao === 'atendido' ? 'Atendido sem foto de correção.' : 'Ainda sem foto de correção.'
      )}</div>
    </div>
    ${lancamentos(i.lancamentos)}
    ${rodape(doc, i.titulo)}
  </section>`
}

function resumoDaDemanda(doc: DocumentoAtendimento): string {
  const d = doc.demanda
  const titulo = `${d.tipo} ${d.numero}`
  const atendidos = doc.itens.filter((i) => i.situacao === 'atendido').length
  const validos = doc.itens.filter((i) => i.situacao !== 'cancelado').length
  const fatos = [
    ...(d.descricao ? [fato('Demanda', d.descricao, { largo: true, forte: true })] : []),
    fato('Recebida', [d.recebida, d.origem].filter(Boolean).join(' · ')),
    fato('Itens', `${atendidos} de ${validos} atendidos`)
  ].join('')
  const linhas = doc.itens
    .map(
      (i) =>
        `<tr><td class="num">${i.ordem}</td><td>${esc(i.oQue)}</td><td>${esc(i.onde)}</td><td>${esc(
          i.equipe ?? '—'
        )}</td><td>${esc(situacaoCurta(i))}${i.noPrazo === false ? ' <b>(fora do prazo)</b>' : ''}</td></tr>`
    )
    .join('')
  return `<section>
    ${cabecalho(doc, titulo)}
    <dl class="fatos">${fatos}</dl>
    <h3>Itens <span>· ${esc(contar(doc.itens.length, 'item', 'itens'))}, um por folha a seguir</span></h3>
    <table><thead><tr><th class="num">Item</th><th>O que</th><th>Onde</th><th>Equipe</th><th>Situação</th></tr></thead><tbody>${linhas}</tbody></table>
    ${rodape(doc, titulo)}
  </section>`
}

/** O HTML do documento (A4 em pé), pronto para `printHtmlToPdf`. */
export function montarHtmlAtendimento(doc: DocumentoAtendimento): string {
  const titulo = tituloDoAtendimento(doc)
  const resumo = doc.itens.length > 1 ? resumoDaDemanda(doc) : ''
  const folhas = doc.itens.map((i, n) => folhaDoItem(doc, i, n > 0 || !!resumo)).join('')
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${esc(titulo)}</title><style>${css(
    doc.marca.acento
  )}</style></head><body>${resumo}${folhas}</body></html>`
}
