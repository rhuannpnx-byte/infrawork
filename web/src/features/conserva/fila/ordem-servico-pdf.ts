/**
 * O PDF das ordens de serviço (Fila das equipes › Exportar): uma folha A4 em pé por equipe, com as tarefas na ordem
 * da fila, o que fazer em destaque, onde (local, km e lado), o prazo em dia e hora (o vencido marcado), a caixa de
 * "Feito" e espaço para a observação à mão; no fim, o recebimento. Lista longa continua na folha seguinte com o
 * cabeçalho da tabela. Na identidade da empresa dona da obra (logo, nome e cor). Abre pela impressão do navegador
 * (`printHtmlToPdf`).
 */
import { nomeDoSistema } from '@/lib/marca/local'
import { esc } from '../diario/pdf'
import {
  emitidaTexto,
  obraTexto,
  resumoDaOrdem,
  semanaTexto,
  type CabecalhoOrdens,
  type LinhaOrdem,
  type OrdemDaEquipe
} from './ordem-servico'

/** As cores do papel (não seguem o tema da tela): as mesmas do PDF do diário; o destaque é o da empresa. */
const C = {
  tinta: 'oklch(24% 0.01 90)',
  texto: 'oklch(34% 0.01 90)',
  apoio: 'oklch(48% 0.01 90)',
  linha: 'oklch(82% 0.006 90)',
  linhaFina: 'oklch(90% 0.005 90)',
  fundo: 'oklch(97% 0.004 90)',
  carimbo: 'oklch(45% 0.13 255)',
  vencida: 'oklch(48% 0.17 25)'
} as const

const css = (destaque: string): string => `
  @page { size: A4 portrait; margin: 10mm 10mm 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Segoe UI", Arial, system-ui, sans-serif; font-size: 9pt; color: ${C.texto}; background: white;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .quebra { break-before: page; page-break-before: always; }
  .cab { display: flex; justify-content: space-between; align-items: flex-end; gap: 6mm;
    border-bottom: 2px solid ${destaque}; padding-bottom: 3mm; margin-bottom: 2.5mm; }
  .cab-esq { display: flex; align-items: center; gap: 3.5mm; min-width: 0; }
  .logo { max-height: 12mm; max-width: 44mm; object-fit: contain; display: block; }
  .icone { height: 11mm; width: 11mm; object-fit: contain; display: block; }
  .empresa { font-size: 10.5pt; font-weight: 700; color: ${C.tinta}; max-width: 40mm; }
  .marca { display: flex; align-items: center; gap: 2mm; padding-right: 3.5mm; border-right: 1px solid ${C.linha}; }
  .rotulo { font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: ${destaque}; }
  .equipe { font-size: 16pt; font-weight: 700; color: ${C.tinta}; letter-spacing: -0.01em; line-height: 1.15; }
  .sub { font-size: 8.5pt; color: ${C.apoio}; margin-top: 0.4mm; }
  .cab-dir { text-align: right; flex-shrink: 0; }
  .obra { font-size: 9.5pt; font-weight: 600; color: ${C.tinta}; }
  .resumo { display: flex; justify-content: space-between; gap: 4mm; font-size: 8.5pt; color: ${C.apoio};
    margin-bottom: 2mm; }
  .resumo b { color: ${C.tinta}; }
  .resumo .aviso { color: ${C.vencida}; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  thead th { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: ${C.apoio};
    background: ${C.fundo}; border-top: 1px solid ${C.linha}; border-bottom: 1px solid ${C.linha};
    text-align: left; padding: 1.2mm 1.6mm; }
  td { vertical-align: top; padding: 1.8mm 1.6mm; border-bottom: 1px solid ${C.linhaFina}; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  .n { width: 8mm; text-align: right; font-size: 12pt; font-weight: 700; color: ${C.tinta};
    font-variant-numeric: tabular-nums; }
  .o-que { font-size: 10pt; font-weight: 700; color: ${C.tinta}; }
  .tarefa { font-size: 7.5pt; color: ${C.apoio}; margin-top: 0.4mm; text-transform: uppercase; letter-spacing: 0.04em; }
  .detalhe { font-size: 8pt; color: ${C.texto}; margin-top: 0.8mm; display: -webkit-box; -webkit-line-clamp: 2;
    -webkit-box-orient: vertical; overflow: hidden; }
  .qtd { font-size: 8pt; color: ${C.texto}; margin-top: 0.8mm; }
  .onde { width: 46mm; }
  .local { font-weight: 600; color: ${C.tinta}; }
  .km { font-size: 10pt; font-weight: 700; color: ${C.tinta}; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .prazo { width: 25mm; white-space: nowrap; color: ${C.tinta}; font-variant-numeric: tabular-nums; }
  .prazo .dias { white-space: normal; font-size: 7.5pt; color: ${C.apoio}; margin-top: 0.4mm; }
  .vencida { color: ${C.vencida}; font-weight: 700; }
  .selo { display: inline-block; margin-top: 0.6mm; font-size: 6.5pt; font-weight: 700; letter-spacing: 0.08em;
    border: 1px solid ${C.vencida}; color: ${C.vencida}; border-radius: 0.6mm; padding: 0 1mm; }
  .feito { width: 12mm; text-align: center; }
  .caixa { display: inline-block; width: 5mm; height: 5mm; border: 1.3px solid ${C.tinta}; border-radius: 0.6mm;
    margin-top: 0.4mm; }
  .obs { width: 38mm; }
  .recebido { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 8mm; margin-top: 8mm; break-inside: avoid; }
  .linha-ass { border-bottom: 1px solid ${C.tinta}; height: 9mm; }
  .ass-t { font-size: 8pt; color: ${C.apoio}; margin-top: 1mm; }
  .rodape { margin-top: 4mm; padding-top: 1.5mm; border-top: 1px solid ${C.linhaFina}; font-size: 7pt; color: ${C.apoio}; }
`

function linha(l: LinhaOrdem): string {
  const detalhe = l.detalhe ? `<div class="detalhe">${esc(l.detalhe)}</div>` : ''
  const qtd = l.quantidade ? `<div class="qtd">${esc(l.quantidade)}</div>` : ''
  const local = l.local ? `<div class="local">${esc(l.local)}</div>` : ''
  const km = l.km ? `<div class="km">${esc(l.km)}</div>` : ''
  const lado = l.lado ? `<div>${esc(l.lado)}</div>` : ''
  const prazo = l.prazoTexto
    ? `<div class="${l.vencida ? 'vencida' : ''}">${esc(l.prazoTexto)}</div>${l.vencida ? '<span class="selo">VENCIDA</span>' : ''}`
    : '<div class="sub">sem prazo</div>'
  const dias = l.dias ? `<div class="dias">${esc(l.dias)}</div>` : ''
  return `<tr>
    <td class="n">${l.posicao}</td>
    <td><div class="o-que">${esc(l.servico)}</div><div class="tarefa">${esc(l.tarefa)}</div>${qtd}${detalhe}</td>
    <td class="onde">${local || km || lado ? `${local}${km}${lado}` : '<div class="sub">—</div>'}</td>
    <td class="prazo">${prazo}${dias}</td>
    <td class="feito"><span class="caixa" role="img" aria-label="Feito"></span></td>
    <td class="obs"></td>
  </tr>`
}

function folha(o: OrdemDaEquipe, cab: CabecalhoOrdens, primeira: boolean): string {
  const m = cab.marca
  const marca = !m
    ? ''
    : m.logo
      ? `<div class="marca"><img class="logo" src="${esc(m.logo)}" alt="${esc(m.nome)}"/></div>`
      : `<div class="marca">${m.icone ? `<img class="icone" src="${esc(m.icone)}" alt=""/>` : ''}<div class="empresa">${esc(m.nome)}</div></div>`
  const quem = [o.tipoEquipe, o.encarregado ? `Encarregado: ${o.encarregado}` : null]
    .filter(Boolean)
    .join(' · ')
  const semana = semanaTexto(cab)
  const resumo = resumoDaOrdem(o)
    .split(' · ')
    .map((p, i) =>
      i === 0
        ? `<b>${esc(p)}</b>`
        : /vencida/.test(p)
          ? `<span class="aviso">${esc(p)}</span>`
          : esc(p)
    )
    .join(' · ')
  return `<section class="${primeira ? '' : 'quebra'}">
    <header class="cab">
      <div class="cab-esq">${marca}<div>
        <div class="rotulo">Ordem de serviço</div>
        <div class="equipe">${esc(o.equipe)}</div>
        ${quem ? `<div class="sub">${esc(quem)}</div>` : ''}
      </div></div>
      <div class="cab-dir">
        <div class="obra">${esc(obraTexto(cab))}</div>
        <div class="sub">Emitida ${esc(emitidaTexto(cab.emitidaEm))}</div>
        ${semana ? `<div class="sub">${esc(semana)}</div>` : ''}
      </div>
    </header>
    <div class="resumo"><span>${resumo}</span><span>Faça na ordem: é a mesma do app.</span></div>
    <table>
      <thead><tr><th class="n">#</th><th>O que fazer</th><th class="onde">Onde</th><th class="prazo">Prazo</th><th class="feito">Feito</th><th class="obs">Observação</th></tr></thead>
      <tbody>${o.linhas.map(linha).join('')}</tbody>
    </table>
    <div class="recebido">
      <div><div class="linha-ass"></div><div class="ass-t">Recebido por (encarregado)</div></div>
      <div><div class="linha-ass"></div><div class="ass-t">Data</div></div>
      <div><div class="linha-ass"></div><div class="ass-t">Devolvido em</div></div>
    </div>
    <footer class="rodape">${esc(`${o.equipe} · ${obraTexto(cab)} · ordem da Fila das equipes · ${cab.marca?.nome ?? nomeDoSistema()} · emitida ${emitidaTexto(cab.emitidaEm)}`)}</footer>
  </section>`
}

/** O HTML das ordens (uma folha por equipe). */
export function montarHtmlOrdens(
  ordens: readonly OrdemDaEquipe[],
  cab: CabecalhoOrdens,
  titulo: string
): string {
  const corpo = ordens.map((o, i) => folha(o, cab, i === 0)).join('')
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${esc(titulo)}</title><style>${css(cab.marca?.acento ?? C.carimbo)}</style></head><body>${corpo}</body></html>`
}
