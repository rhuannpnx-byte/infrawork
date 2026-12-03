/**
 * O boletim de medição em HTML para impressão (A4 paisagem), impresso pelo `printHtmlToPdf` ("Salvar como PDF"):
 * cabeçalho (obra, contrato, número, período, situação), a tabela por serviço (unidade, preço vigente, quantidade e
 * valor do período, anterior e acumulado, com o detalhe quando o preço troca no período), o total em R$, os avisos e
 * os campos de assinatura. Sem variável de tema: o papel é sempre claro (cores fixas em oklch).
 */
import {
  lancamentos,
  textoFaixasPreco,
  type BoletimMedicao
} from '@/lib/xlsx/medicao-conserva/boletim'

export const C = {
  tinta: 'oklch(24% 0.01 90)',
  apoio: 'oklch(46% 0.01 90)',
  linha: 'oklch(82% 0.006 90)',
  linhaFina: 'oklch(90% 0.005 90)',
  fundo: 'oklch(96% 0.004 90)',
  carimbo: 'oklch(45% 0.13 255)',
  aviso: 'oklch(48% 0.13 60)'
}

export const esc = (s: string | null | undefined): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
export const br = (iso: string | null | undefined): string =>
  iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—'
export const brHora = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '—'
export const qtd = (v: number | null | undefined): string =>
  Number(v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
export const moeda = (v: number | null | undefined): string =>
  Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const preco = (v: number | null | undefined): string =>
  v == null
    ? '—'
    : Number(v).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
        minimumFractionDigits: 2,
        maximumFractionDigits: 4
      })

/** O estilo do boletim impresso (A4 paisagem, papel claro). */
export const CSS_BOLETIM = `  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: Archivo, 'Segoe UI', Arial, sans-serif; color: ${C.tinta}; font-size: 9.5pt; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
           border-bottom: 2px solid ${C.tinta}; padding-bottom: 8px; margin-bottom: 10px; }
  header img { height: 34px; }
  h1 { font-size: 15pt; margin: 0 0 4px; }
  h2 { font-size: 10.5pt; margin: 12px 0 4px; }
  .meta { color: ${C.apoio}; line-height: 1.45; }
  .carimbo { border: 1.5px solid ${C.carimbo}; color: ${C.carimbo}; padding: 6px 10px; text-align: right; min-width: 200px; }
  .carimbo b { display: block; font-size: 13pt; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${C.fundo}; text-align: left; font-size: 8pt; text-transform: uppercase; letter-spacing: .04em;
       color: ${C.apoio}; border-top: 1px solid ${C.linha}; border-bottom: 1px solid ${C.linha}; padding: 5px 6px; }
  td { border-bottom: 1px solid ${C.linhaFina}; padding: 4px 6px; vertical-align: top; }
  td.n, th.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  td.c { text-align: center; }
  td.cod { color: ${C.apoio}; white-space: nowrap; }
  tr { page-break-inside: avoid; }
  tfoot td { font-weight: 700; border-top: 1.5px solid ${C.tinta}; border-bottom: 0; }
  .det { color: ${C.apoio}; font-size: 8pt; margin-top: 2px; }
  .av { color: ${C.aviso}; font-size: 8pt; margin-top: 2px; }
  .alerta { border: 1px solid ${C.aviso}; color: ${C.aviso}; padding: 6px 8px; margin: 0 0 8px; }
  .avisos ul { margin: 0; padding-left: 18px; }
  .nota { color: ${C.apoio}; font-size: 8pt; margin-top: 8px; }
  .assin { display: flex; justify-content: space-around; margin-top: 42px; page-break-inside: avoid; }
  .assin div { border-top: 1px solid ${C.tinta}; width: 34%; text-align: center; padding-top: 4px; }
`

/** O título do documento (o nome sugerido do PDF). */
export function tituloBoletim(b: BoletimMedicao): string {
  return `Boletim de medição ${b.obra.codigo ?? ''} contrato ${b.contrato.numero} ${b.numero != null ? `nº ${b.numero}` : 'prévia'}`
    .replace(/\s+/g, ' ')
    .trim()
}

export function montarHtmlBoletim(
  b: BoletimMedicao,
  opts: { logo?: string | null; geradoEm?: string; empresa?: string | null } = {}
): string {
  const situacao =
    b.numero == null
      ? 'Prévia (medição não gravada)'
      : b.situacao === 'fechada'
        ? `Fechada em ${brHora(b.fechada_em)}${b.fechada_por_nome ? ` por ${esc(b.fechada_por_nome)}` : ''}`
        : 'Aberta: valores calculados agora, sujeitos a mudança até o fechamento'
  const linhas = b.itens
    .map((it) => {
      const precos = it.precos_periodo.filter((p) => p.preco_unitario != null).length
      const detalhe =
        precos > 1 || (it.precos_periodo.length > 1 && it.lancamentos_sem_preco_periodo > 0)
          ? `<div class="det">${textoFaixasPreco(it).map(esc).join('<br>')}</div>`
          : ''
      const aviso =
        it.aviso === 'sem_preco'
          ? '<div class="av">Sem preço no contrato: a quantidade entra, o valor não.</div>'
          : it.aviso === 'lancamentos_sem_preco'
            ? `<div class="av">${lancamentos(it.lancamentos_sem_preco_periodo)} antes do primeiro preço vigente, fora do valor.</div>`
            : ''
      return `<tr>
        <td class="cod">${esc(it.codigo)}</td>
        <td>${esc(it.descricao)}${detalhe}${aviso}</td>
        <td class="c">${esc(it.unidade)}</td>
        <td class="n">${preco(it.preco_unitario)}</td>
        <td class="n">${qtd(it.quantidade_periodo)}</td>
        <td class="n">${moeda(it.valor_periodo)}</td>
        <td class="n">${qtd(it.quantidade_anterior)}</td>
        <td class="n">${moeda(it.valor_anterior)}</td>
        <td class="n">${qtd(it.quantidade_acumulada)}</td>
        <td class="n">${moeda(it.valor_acumulado)}</td>
      </tr>`
    })
    .join('')
  const avisos = b.avisos.length
    ? `<section class="avisos"><h2>Avisos</h2><ul>${b.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>`
    : ''
  const alterada = b.alterada_em
    ? `<p class="alerta">A leitura do sistema externo alterou lançamentos do período em ${brHora(b.alterada_em)}, depois do fechamento. Os valores abaixo são os do fechamento.</p>`
    : ''
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(tituloBoletim(b))}</title>
<style>
${CSS_BOLETIM}</style></head><body>
<header>
  <div>
    ${opts.logo ? `<img src="${opts.logo}" alt="">` : ''}
    <h1>Boletim de medição${b.numero != null ? ` nº ${b.numero}` : ' (prévia)'}</h1>
    <div class="meta">
      ${opts.empresa ? `${esc(opts.empresa)}<br>` : ''}
      Obra: ${esc(b.obra.codigo ? `${b.obra.codigo} · ${b.obra.nome}` : b.obra.nome)}<br>
      Contrato: ${esc(b.contrato.numero)}${b.contrato.nome ? ` · ${esc(b.contrato.nome)}` : ''}${b.contrato.cliente ? ` · ${esc(b.contrato.cliente)}` : ''}<br>
      ${situacao}
    </div>
  </div>
  <div class="carimbo">Período<b>${br(b.periodo_inicio)} a ${br(b.periodo_fim)}</b>Valor do período<b>${moeda(b.totais.valor_periodo)}</b></div>
</header>
${alterada}
<table>
  <thead><tr>
    <th>Código</th><th>Serviço</th><th>Unid.</th><th class="n">Preço unitário</th>
    <th class="n">Qtd do período</th><th class="n">Valor do período</th>
    <th class="n">Qtd anterior</th><th class="n">Valor anterior</th>
    <th class="n">Qtd acumulada</th><th class="n">Valor acumulado</th>
  </tr></thead>
  <tbody>${linhas || '<tr><td colspan="10">Nenhum serviço no contrato.</td></tr>'}</tbody>
  <tfoot><tr>
    <td colspan="5" class="n">Total (R$)</td>
    <td class="n">${moeda(b.totais.valor_periodo)}</td><td></td>
    <td class="n">${moeda(b.totais.valor_anterior)}</td><td></td>
    <td class="n">${moeda(b.totais.valor_acumulado)}</td>
  </tr></tfoot>
</table>
${avisos}
<p class="nota">Quantidade na unidade de cada serviço; cada lançamento usa o preço vigente na sua data; só os valores (R$) somam entre serviços. ${lancamentos(b.totais.lancamentos_periodo)} no período. Calculado em ${brHora(b.calculado_em)}${opts.geradoEm ? `; gerado em ${brHora(opts.geradoEm)}` : ''}.</p>
<div class="assin"><div>Contratada</div><div>Fiscalização</div></div>
</body></html>`
}
