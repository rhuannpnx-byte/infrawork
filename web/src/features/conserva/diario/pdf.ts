/**
 * O HTML do diário de obra (RDO) para impressão em A4 retrato, auto-contido (as fotos vêm em data URL, já reduzidas),
 * impresso pelo `printHtmlToPdf`. Um diário por página (ou mais, quando ele é longo); o PDF do período ganha um
 * sumário na primeira página, com um link para cada dia.
 *
 * Seções de cada diário: cabeçalho (empresa, obra, contratos, data, dia da semana e o número do diário no mês),
 * clima por período e chuva, expediente, efetivo, equipamentos, atividades por frente (serviço, local, lado, km,
 * quantidade com a unidade de cada uma, executor), demandas atendidas, ocorrências, comentários, fotos em grade de duas
 * colunas com a legenda e os campos de assinatura. Nenhuma linha soma unidades diferentes.
 *
 * Sem variável de tema: o papel impresso é sempre claro (cores fixas em oklch, sem hexadecimal).
 */
import { rotuloDiarioClima, rotuloDiarioPeriodo, rotuloDiarioVinculo } from '@/lib/rotulos'
import type {
  DiarioAtividade,
  DiarioClima,
  DiarioDemandaAtendida,
  DiarioEfetivo,
  DiarioEquipamento,
  DiarioSituacao
} from '@/types/diario'
import { DIARIO_PERIODOS } from '@/types/diario'
import {
  dataBR,
  dataHoraBR,
  diaSemanaIso,
  horaCurta,
  nomeDiaSemana,
  nomeMes,
  mesDoDia
} from './regras'
import { nomeDoSistema } from '@/lib/marca/local'

export interface RdoFotoPdf {
  /** data URL (ou endereço) da imagem já reduzida; null = não foi possível carregar */
  src: string | null
  legenda: string | null
  hora: string | null
}

export interface RdoPdf {
  data: string
  /** o número do diário no mês (null quando ainda não foi salvo) */
  numero: number | null
  situacao: DiarioSituacao
  aprovado_em: string | null
  aprovado_por_nome: string | null
  clima: DiarioClima
  chuva_mm: number | null
  expediente_inicio: string | null
  expediente_fim: string | null
  efetivo: DiarioEfetivo[]
  equipamentos: DiarioEquipamento[]
  atividades: DiarioAtividade[]
  ocorrencias: string | null
  comentarios: string | null
  /** os itens atendidos no dia; null = quem gerou não lê as demandas da obra (a seção não sai) */
  demandas: DiarioDemandaAtendida[] | null
  /** os contratos deste diário (do retrato da aprovação); sem ele, os do cabeçalho */
  contratos?: string[]
  fotos: RdoFotoPdf[]
}

export interface CabecalhoRdo {
  empresa: string | null
  obra: { codigo: string | null; nome: string }
  /** "10 — Rodovia A" (vazio quando quem gera não lê os contratos ou a obra não tem) */
  contratos: string[]
  /** logotipo em data URL (opcional) */
  logo?: string | null
  /** quando o documento foi gerado (ISO) */
  geradoEm: string
}

const C = {
  tinta: 'oklch(24% 0.01 90)',
  texto: 'oklch(34% 0.01 90)',
  apoio: 'oklch(48% 0.01 90)',
  linha: 'oklch(82% 0.006 90)',
  linhaFina: 'oklch(90% 0.005 90)',
  fundo: 'oklch(97% 0.004 90)',
  carimbo: 'oklch(45% 0.13 255)',
  aviso: 'oklch(50% 0.13 60)',
  marca: 'oklch(55% 0.16 30 / 0.12)'
} as const

/** Escapa o texto para HTML. */
export function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Número em pt-BR, sem zeros à direita (até `casas`). */
export function numBR(n: number | null | undefined, casas = 4): string {
  if (n == null || !Number.isFinite(Number(n))) return ''
  return Number(n).toLocaleString('pt-BR', { maximumFractionDigits: casas })
}

/** "1,6 ha" (a quantidade sempre com a sua unidade). */
export function quantidadeComUnidade(
  q: number | null | undefined,
  unidade: string | null | undefined
): string {
  const n = numBR(q, 3)
  if (!n) return '—'
  return unidade ? `${n} ${unidade}` : n
}

const traco = (s: string | null | undefined): string => (s && String(s).trim() ? esc(s) : '—')
const paragrafo = (s: string | null | undefined): string =>
  s && s.trim() ? `<p class="texto">${esc(s.trim())}</p>` : '<p class="vazio">Sem registro.</p>'

/** As atividades agrupadas por frente, na ordem em que vieram. */
export function atividadesPorFrente(
  atividades: readonly DiarioAtividade[]
): Array<{ frente: string; linhas: DiarioAtividade[] }> {
  const grupos: Array<{ frente: string; linhas: DiarioAtividade[] }> = []
  for (const a of atividades) {
    const f = (a.frente ?? '').trim() || 'Sem frente'
    const g = grupos.find((x) => x.frente === f)
    if (g) g.linhas.push(a)
    else grupos.push({ frente: f, linhas: [a] })
  }
  return grupos
}

function blocoClima(r: RdoPdf): string {
  const cab = DIARIO_PERIODOS.map((p) => `<th>${esc(rotuloDiarioPeriodo(p))}</th>`).join('')
  const val = DIARIO_PERIODOS.map((p) => `<td>${esc(rotuloDiarioClima(r.clima?.[p]))}</td>`).join(
    ''
  )
  const chuva = r.chuva_mm == null ? 'Sem medição' : `${numBR(r.chuva_mm, 1)} mm`
  const exp =
    r.expediente_inicio || r.expediente_fim
      ? `${horaCurta(r.expediente_inicio) || '—'} às ${horaCurta(r.expediente_fim) || '—'}`
      : 'Não informado'
  return `<div class="tres">
    <div class="bloco"><h2>Clima</h2><table class="clima"><thead><tr>${cab}</tr></thead><tbody><tr>${val}</tr></tbody></table></div>
    <div class="bloco"><h2>Chuva (pluviômetro)</h2><p class="destaque">${esc(chuva)}</p></div>
    <div class="bloco"><h2>Expediente</h2><p class="destaque">${esc(exp)}</p></div>
  </div>`
}

/**
 * O efetivo do relatório: a mesma função (e vínculo) de várias equipes vira uma linha, somada; zero fica (quem faltou
 * no dia), sem número fica com traço.
 */
export function efetivoDoRelatorio(
  ef: DiarioEfetivo[]
): Array<{ funcao: string; vinculo: 'propria' | 'terceiros'; quantidade: number | null }> {
  const juntas = new Map<
    string,
    { funcao: string; vinculo: 'propria' | 'terceiros'; quantidade: number | null }
  >()
  for (const e of ef) {
    const funcao = (e.funcao ?? '').trim()
    if (!funcao) continue
    const vinculo = e.vinculo === 'terceiros' ? 'terceiros' : 'propria'
    const k = `${funcao
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')}|${vinculo}`
    const q =
      e.quantidade == null || Number.isNaN(Number(e.quantidade)) ? null : Number(e.quantidade)
    const atual = juntas.get(k)
    if (!atual) juntas.set(k, { funcao, vinculo, quantidade: q })
    else if (q != null) atual.quantidade = (atual.quantidade ?? 0) + q
  }
  return [...juntas.values()]
}

function blocoEfetivo(r: RdoPdf): string {
  const ef = efetivoDoRelatorio(r.efetivo)
  if (!ef.length)
    return `<div class="bloco"><h2>Efetivo</h2><p class="vazio">Sem registro.</p></div>`
  const total = ef.reduce((s, e) => s + (e.quantidade ?? 0), 0)
  const comVinculo = ef.some((e) => e.vinculo === 'terceiros')
  const linhas = ef
    .map(
      (e) =>
        `<tr><td>${traco(e.funcao)}</td>${comVinculo ? `<td>${esc(rotuloDiarioVinculo(e.vinculo))}</td>` : ''}<td class="num">${e.quantidade == null ? '—' : esc(numBR(e.quantidade, 0))}</td></tr>`
    )
    .join('')
  return `<div class="bloco"><h2>Efetivo</h2><table><thead><tr><th>Função</th>${comVinculo ? '<th>Vínculo</th>' : ''}<th class="num">Pessoas</th></tr></thead>
    <tbody>${linhas}</tbody><tfoot><tr><td${comVinculo ? ' colspan="2"' : ''}>Total</td><td class="num">${ef.some((e) => e.quantidade != null) ? esc(numBR(total, 0)) : '—'}</td></tr></tfoot></table></div>`
}

function blocoEquipamentos(r: RdoPdf): string {
  if (!r.equipamentos.length)
    return `<div class="bloco"><h2>Equipamentos</h2><p class="vazio">Sem registro.</p></div>`
  const linhas = r.equipamentos
    .map((e) => {
      const nome =
        e.apelido && !e.descricao.includes(e.apelido)
          ? `${e.descricao} · ${e.apelido}`
          : e.descricao
      return `<tr><td>${traco(nome)}</td><td class="num">${esc(numBR(e.quantidade ?? 1, 2))}</td><td class="num">${e.horas == null ? '—' : `${esc(numBR(e.horas, 1))} h`}</td></tr>`
    })
    .join('')
  return `<div class="bloco"><h2>Equipamentos</h2><table><thead><tr><th>Equipamento</th><th class="num">Qtd.</th><th class="num">Horas</th></tr></thead>
    <tbody>${linhas}</tbody></table></div>`
}

function blocoAtividades(r: RdoPdf): string {
  if (!r.atividades.length)
    return `<div class="bloco"><h2>Atividades</h2><p class="vazio">Sem atividades no dia.</p></div>`
  const corpo = atividadesPorFrente(r.atividades)
    .map(
      (g) =>
        `<tr class="grupo"><td colspan="6">${esc(g.frente)}</td></tr>` +
        g.linhas
          .map(
            (a) =>
              `<tr><td>${traco(a.servico)}</td><td class="nowrap">${traco(a.local)}</td><td class="nowrap">${traco(a.lado_rotulo)}</td><td>${traco(a.km_texto)}</td>` +
              `<td class="num nowrap">${esc(quantidadeComUnidade(a.quantidade, a.unidade))}</td><td>${traco(a.executor)}</td></tr>` +
              (a.obs && a.obs.trim()
                ? `<tr class="obs"><td colspan="6">Obs.: ${esc(a.obs.trim())}</td></tr>`
                : '')
          )
          .join('')
    )
    .join('')
  return `<div class="bloco"><h2>Atividades</h2><table class="ativ"><thead><tr><th>Serviço</th><th>Local</th><th>Lado</th><th>km</th><th class="num">Quantidade</th><th>Executor</th></tr></thead>
    <tbody>${corpo}</tbody></table></div>`
}

function blocoDemandas(r: RdoPdf): string {
  if (r.demandas === null) return ''
  if (!r.demandas.length)
    return `<div class="bloco"><h2>Demandas atendidas</h2><p class="vazio">Nenhuma demanda atendida no dia.</p></div>`
  const linhas = r.demandas
    .map((d) => {
      const acao = [d.elemento, d.acao].filter(Boolean).join(' — ')
      const local = [d.local, d.km_texto ? `km ${d.km_texto}` : null].filter(Boolean).join(' ')
      const hora =
        d.hora ||
        (d.atendido_em
          ? new Date(d.atendido_em).toLocaleTimeString('pt-BR', {
              timeZone: 'America/Sao_Paulo',
              hour: '2-digit',
              minute: '2-digit'
            })
          : '')
      return `<tr><td class="nowrap">${esc(`${d.tipo} ${d.numero}`)} · item ${esc(d.item)}</td><td>${traco(acao)}</td><td>${traco(local)}</td><td>${traco(d.lado_rotulo)}</td><td class="nowrap">${esc(hora)}</td><td>${traco(d.obs)}</td></tr>`
    })
    .join('')
  return `<div class="bloco"><h2>Demandas atendidas</h2><table><thead><tr><th>Demanda</th><th>Elemento e ação</th><th>Local</th><th>Lado</th><th>Hora</th><th>Observação</th></tr></thead>
    <tbody>${linhas}</tbody></table></div>`
}

function blocoFotos(r: RdoPdf): string {
  if (!r.fotos.length) return ''
  const figs = r.fotos
    .map((f, i) => {
      const img = f.src
        ? `<img src="${esc(f.src)}" alt="${esc(f.legenda ?? `Foto ${i + 1}`)}"/>`
        : '<div class="sem-foto">Foto indisponível</div>'
      const leg = [
        `${i + 1}.`,
        f.legenda?.trim() || 'Sem legenda',
        f.hora ? `· ${f.hora}` : ''
      ].join(' ')
      return `<figure>${img}<figcaption>${esc(leg)}</figcaption></figure>`
    })
    .join('')
  return `<div class="bloco fotos"><h2>Fotos</h2><div class="grade">${figs}</div></div>`
}

function blocoAssinaturas(): string {
  const ass = (titulo: string): string =>
    `<div class="ass"><div class="linha-ass"></div><div class="ass-t">${esc(titulo)}</div><div class="ass-c">Nome:</div><div class="ass-c">Data:</div></div>`
  return `<div class="assinaturas">${ass('Responsável da executora')}${ass('Fiscalização')}</div>`
}

/** O título do diário no documento ("RDO nº 12"). */
export const tituloRdo = (numero: number | null): string => (numero ? `RDO nº ${numero}` : 'RDO')

function paginaRdo(r: RdoPdf, cab: CabecalhoRdo, primeira: boolean): string {
  const dia = nomeDiaSemana(diaSemanaIso(r.data))
  const obra = [cab.obra.codigo, cab.obra.nome].filter(Boolean).join(' — ')
  const situacao =
    r.situacao === 'aprovado'
      ? `Aprovado${r.aprovado_por_nome ? ` por ${r.aprovado_por_nome}` : ''}${r.aprovado_em ? ` em ${dataHoraBR(r.aprovado_em)}` : ''}`
      : 'Rascunho: ainda não aprovado'
  const contratos = r.contratos ?? cab.contratos
  const ident = [
    ['Obra', obra],
    ...(contratos.length
      ? [[contratos.length > 1 ? 'Contratos' : 'Contrato', contratos.join('; ')]]
      : []),
    ['Situação', situacao]
  ]
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join('')
  const logo = cab.logo ? `<img class="logo" src="${esc(cab.logo)}" alt=""/>` : ''
  return `<section class="rdo${primeira ? '' : ' quebra'}" id="rdo-${esc(r.data)}">
    ${r.situacao !== 'aprovado' ? '<div class="marca-rascunho" aria-hidden="true">RASCUNHO</div>' : ''}
    <header class="cab">
      <div class="cab-esq">${logo}<div><div class="titulo">Relatório diário de obra</div><div class="empresa">${traco(cab.empresa)}</div></div></div>
      <div class="cab-dir"><div class="numero">${esc(tituloRdo(r.numero))}</div><div class="data">${esc(dataBR(r.data))}</div><div class="dia">${esc(dia)}</div></div>
    </header>
    <table class="ident"><tbody>${ident}</tbody></table>
    ${blocoClima(r)}
    <div class="duas">${blocoEfetivo(r)}${blocoEquipamentos(r)}</div>
    ${blocoAtividades(r)}
    ${blocoDemandas(r)}
    <div class="duas"><div class="bloco"><h2>Ocorrências</h2>${paragrafo(r.ocorrencias)}</div><div class="bloco"><h2>Comentários</h2>${paragrafo(r.comentarios)}</div></div>
    ${blocoFotos(r)}
    ${blocoAssinaturas()}
    <footer class="rodape">${esc(`${tituloRdo(r.numero)} de ${nomeMes(mesDoDia(r.data))} · ${obra} · gerado pelo ${nomeDoSistema()} em ${dataHoraBR(cab.geradoEm)}`)}</footer>
  </section>`
}

function sumario(
  rdos: readonly RdoPdf[],
  cab: CabecalhoRdo,
  periodo: { de: string; ate: string }
): string {
  const obra = [cab.obra.codigo, cab.obra.nome].filter(Boolean).join(' — ')
  const linhas = rdos
    .map((r) => {
      const pessoas = r.efetivo.reduce((s, e) => s + (Number(e.quantidade) || 0), 0)
      return (
        `<tr><td><a href="#rdo-${esc(r.data)}">${esc(tituloRdo(r.numero))}</a></td><td>${esc(dataBR(r.data))}</td><td>${esc(nomeDiaSemana(diaSemanaIso(r.data)))}</td>` +
        `<td class="num">${esc(r.atividades.length)}</td><td class="num">${esc(numBR(pessoas, 0))}</td><td class="num">${r.chuva_mm == null ? '—' : `${esc(numBR(r.chuva_mm, 1))} mm`}</td><td class="num">${esc(r.fotos.length)}</td></tr>`
      )
    })
    .join('')
  const logo = cab.logo ? `<img class="logo" src="${esc(cab.logo)}" alt=""/>` : ''
  return `<section class="rdo sumario" id="sumario">
    <header class="cab"><div class="cab-esq">${logo}<div><div class="titulo">Relatórios diários de obra</div><div class="empresa">${traco(cab.empresa)}</div></div></div>
      <div class="cab-dir"><div class="numero">${esc(`${dataBR(periodo.de)} a ${dataBR(periodo.ate)}`)}</div><div class="dia">${esc(rdos.length === 1 ? '1 diário aprovado' : `${rdos.length} diários aprovados`)}</div></div></header>
    <table class="ident"><tbody><tr><th>Obra</th><td>${esc(obra)}</td></tr>${cab.contratos.length ? `<tr><th>${cab.contratos.length > 1 ? 'Contratos' : 'Contrato'}</th><td>${esc(cab.contratos.join('; '))}</td></tr>` : ''}</tbody></table>
    <div class="bloco"><h2>Sumário</h2><table><thead><tr><th>Diário</th><th>Data</th><th>Dia</th><th class="num">Atividades</th><th class="num">Pessoas</th><th class="num">Chuva</th><th class="num">Fotos</th></tr></thead><tbody>${linhas}</tbody></table></div>
    <footer class="rodape">${esc(`Gerado pelo ${nomeDoSistema()} em ${dataHoraBR(cab.geradoEm)}`)}</footer>
  </section>`
}

const CSS = `
  @page { size: A4 portrait; margin: 12mm 12mm 14mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Segoe UI", Arial, system-ui, sans-serif; font-size: 9pt; color: ${C.texto}; background: white;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .rdo { position: relative; }
  .quebra { break-before: page; page-break-before: always; }
  .marca-rascunho { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 72pt; font-weight: 800;
    color: ${C.marca}; transform: rotate(-24deg); pointer-events: none; z-index: 0; }
  .cab { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid ${C.carimbo};
    padding-bottom: 4mm; margin-bottom: 3mm; }
  .cab-esq { display: flex; align-items: center; gap: 4mm; }
  .logo { height: 12mm; width: 12mm; object-fit: contain; }
  .titulo { font-size: 15pt; font-weight: 700; color: ${C.tinta}; letter-spacing: -0.01em; }
  .empresa { font-size: 9.5pt; color: ${C.apoio}; margin-top: 0.5mm; }
  .cab-dir { text-align: right; }
  .numero { font-size: 13pt; font-weight: 700; color: ${C.carimbo}; }
  .data { font-size: 11pt; font-weight: 600; color: ${C.tinta}; }
  .dia { font-size: 9pt; color: ${C.apoio}; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; vertical-align: top; padding: 1.2mm 1.6mm; border-bottom: 1px solid ${C.linhaFina}; }
  thead th { font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.06em; color: ${C.apoio};
    background: ${C.fundo}; border-bottom: 1px solid ${C.linha}; }
  tfoot td { font-weight: 700; color: ${C.tinta}; border-top: 1px solid ${C.linha}; border-bottom: 0; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .nowrap { white-space: nowrap; }
  .ident { margin-bottom: 3mm; }
  .ident th { width: 24mm; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.06em; color: ${C.apoio}; }
  .ident td { color: ${C.tinta}; }
  .bloco { border: 1px solid ${C.linha}; border-radius: 1mm; padding: 2mm 2.5mm 2.5mm; margin-bottom: 3mm; break-inside: avoid; }
  .bloco h2 { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.08em; color: ${C.carimbo}; margin: 0 0 1.5mm; }
  .tres { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 3mm; }
  .duas { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; align-items: start; }
  .clima th, .clima td { text-align: center; }
  .destaque { font-size: 12pt; font-weight: 600; color: ${C.tinta}; margin: 1mm 0 0; }
  .ativ { break-inside: auto; }
  .bloco:has(.ativ) { break-inside: auto; }
  .ativ tr { break-inside: avoid; }
  .grupo td { font-weight: 700; color: ${C.tinta}; background: ${C.fundo}; text-transform: uppercase; font-size: 8pt;
    letter-spacing: 0.04em; }
  .obs td { color: ${C.apoio}; font-style: italic; padding-top: 0; }
  .texto { white-space: pre-wrap; margin: 0; color: ${C.tinta}; }
  .vazio { margin: 0; color: ${C.apoio}; }
  .fotos { break-inside: auto; border: 0; padding: 0; }
  .grade { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
  figure { margin: 0; break-inside: avoid; page-break-inside: avoid; }
  figure img, .sem-foto { display: block; width: 100%; height: 66mm; object-fit: contain; background: ${C.fundo};
    border: 1px solid ${C.linhaFina}; }
  .sem-foto { display: flex; align-items: center; justify-content: center; color: ${C.apoio}; }
  figcaption { font-size: 8pt; color: ${C.tinta}; margin-top: 1mm; }
  .assinaturas { display: grid; grid-template-columns: 1fr 1fr; gap: 12mm; margin-top: 10mm; break-inside: avoid; }
  .linha-ass { border-bottom: 1px solid ${C.tinta}; height: 14mm; }
  .ass-t { font-weight: 700; color: ${C.tinta}; margin-top: 1mm; }
  .ass-c { color: ${C.apoio}; margin-top: 1.5mm; }
  .rodape { margin-top: 5mm; padding-top: 2mm; border-top: 1px solid ${C.linhaFina}; font-size: 7.5pt; color: ${C.apoio}; }
  .sumario a { color: ${C.carimbo}; text-decoration: none; font-weight: 600; }
`

/**
 * O HTML do diário (um) ou do período (vários, com sumário). `periodo` liga o sumário (o PDF do período sai sempre
 * com ele, mesmo com um dia só).
 */
export function montarHtmlRdo(
  rdos: readonly RdoPdf[],
  cab: CabecalhoRdo,
  opcoes: { periodo?: { de: string; ate: string } } = {}
): string {
  const titulo = opcoes.periodo
    ? `Diário de obra ${cab.obra.codigo ?? ''} ${dataBR(opcoes.periodo.de)} a ${dataBR(opcoes.periodo.ate)}`
    : `Diário de obra ${cab.obra.codigo ?? ''} ${rdos[0] ? dataBR(rdos[0].data) : ''}`
  const corpo =
    (opcoes.periodo ? sumario(rdos, cab, opcoes.periodo) : '') +
    rdos.map((r, i) => paginaRdo(r, cab, i === 0 && !opcoes.periodo)).join('')
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${esc(titulo.replace(/\//g, '-').replace(/\s+/g, ' ').trim())}</title><style>${CSS}</style></head><body>${corpo}</body></html>`
}
