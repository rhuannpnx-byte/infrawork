/**
 * O boletim da medição por disponibilidade em HTML para impressão (A4 paisagem, "Salvar como PDF"): cabeçalho (obra,
 * contrato, número, período, dias úteis, situação); a planilha do contrato por grupo (contratado, anterior, período,
 * acumulado, saldo e %); as equipes extras; os materiais com o BDI; o resumo (contrato + extra); os rateios por projeto
 * e por município; os avisos e as assinaturas. O estilo é o do boletim de produção (papel claro, cores fixas).
 */
import type { MedicaoDispItem, MedicaoDisponibilidade } from '@/types/conserva-medicao'
import { br, brHora, CSS_BOLETIM, esc, moeda, preco, qtd } from '../medicao/pdf'

export interface CabecalhoPdfDisp {
  obra: { codigo: string | null; nome: string }
  numero: number | null
  situacao: 'aberta' | 'fechada'
  fechadaEm?: string | null
}

const pct = (v: number | null | undefined): string =>
  v == null
    ? '—'
    : (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      '%'

/** O título do documento (o nome sugerido do PDF). */
export function tituloBoletimDisp(m: MedicaoDisponibilidade, cab: CabecalhoPdfDisp): string {
  return `Boletim de medição ${cab.obra.codigo ?? ''} contrato ${m.contrato.numero} ${cab.numero != null ? `nº ${cab.numero}` : 'prévia'}`
    .replace(/\s+/g, ' ')
    .trim()
}

function linhaItem(it: MedicaoDispItem): string {
  return `<tr>
    <td class="cod">${esc(it.codigo)}</td>
    <td>${esc(it.descricao)}${it.modo === 'quantidade' ? '<div class="det">por quantidade</div>' : ''}</td>
    <td class="c">${esc(it.unidade)}</td>
    <td class="n">${preco(it.preco_unitario)}</td>
    <td class="n">${it.valor_contratado == null ? '—' : moeda(it.valor_contratado)}</td>
    <td class="n">${moeda(it.valor_anterior)}</td>
    <td class="n">${qtd(it.quantidade_periodo)}</td>
    <td class="n">${moeda(it.valor_periodo)}</td>
    <td class="n">${moeda(it.valor_acumulado)}</td>
    <td class="n">${it.valor_saldo == null ? '—' : moeda(it.valor_saldo)}</td>
    <td class="n">${pct(it.percentual)}</td>
  </tr>`
}

export function montarHtmlBoletimDisp(
  m: MedicaoDisponibilidade,
  cab: CabecalhoPdfDisp,
  opts: { logo?: string | null; geradoEm?: string; empresa?: string | null } = {}
): string {
  const t = m.totais
  const situacao =
    cab.numero == null
      ? 'Prévia (medição não gravada)'
      : cab.situacao === 'fechada'
        ? `Fechada${cab.fechadaEm ? ` em ${brHora(cab.fechadaEm)}` : ''}${m.fechada_por_nome ? ` por ${esc(m.fechada_por_nome)}` : ''}`
        : 'Aberta: valores calculados agora, sujeitos a mudança até o fechamento'

  const doContrato = m.grupos.filter((g) => !g.extra)
  const extras = m.grupos.filter((g) => g.extra)
  const corpoContrato = doContrato
    .map((g) => {
      const itens = m.itens.filter((i) => i.grupo_id === g.grupo_id && !i.extra)
      return `<tr class="grupo">
        <td class="cod">${esc(g.codigo)}</td><td colspan="3">${esc(g.nome)}${g.apropriacao ? `<div class="det">${esc(g.apropriacao)}</div>` : ''}</td>
        <td class="n">${moeda(g.valor_contratado)}</td><td class="n">${moeda(g.valor_anterior)}</td><td></td>
        <td class="n">${moeda(g.valor_periodo)}</td><td class="n">${moeda(g.valor_acumulado)}</td>
        <td class="n">${moeda(g.valor_saldo)}</td><td class="n">${pct(g.percentual)}</td>
      </tr>${itens.map(linhaItem).join('')}`
    })
    .join('')

  const corpoExtras = extras
    .map((g) => {
      const itens = m.itens.filter((i) => i.grupo_id === g.grupo_id)
      return `<tr class="grupo"><td colspan="5">${esc(g.nome)}</td>
        <td class="n">${moeda(g.valor_periodo)}</td><td class="n">${moeda(g.valor_acumulado)}</td></tr>
        ${itens
          .map(
            (it) => `<tr>
          <td>${esc(it.descricao)}</td><td class="c">${esc(it.unidade)}</td><td class="n">${preco(it.preco_unitario)}</td>
          <td class="n">${qtd(it.mobilizada)}</td><td class="n">${qtd(it.quantidade_periodo)}</td>
          <td class="n">${moeda(it.valor_periodo)}</td><td class="n">${moeda(it.valor_acumulado)}</td></tr>`
          )
          .join('')}`
    })
    .join('')
  const tabelaExtras = extras.length
    ? `<h2>Equipes extras</h2>
<table>
  <thead><tr><th>Item</th><th>Unid.</th><th class="n">Preço unitário</th><th class="n">Mobilizado</th>
    <th class="n">Qtd do período</th><th class="n">Valor do período</th><th class="n">Acumulado</th></tr></thead>
  <tbody>${corpoExtras}</tbody>
  <tfoot><tr><td colspan="5" class="n">Total das equipes extras (R$)</td>
    <td class="n">${moeda(t.extras_periodo)}</td><td class="n">${moeda(t.extras_acumulado)}</td></tr></tfoot>
</table>`
    : ''

  const tabelaMateriais = m.materiais.length
    ? `<h2>Materiais</h2>
<table>
  <thead><tr><th>Data</th><th>Material</th><th class="n">Qtd</th><th>Unid.</th><th class="n">Custo unitário</th>
    <th class="n">Custo</th><th>Documento</th><th>Fornecedor</th></tr></thead>
  <tbody>${m.materiais
    .map(
      (
        x
      ) => `<tr><td>${br(x.data)}</td><td>${esc(x.descricao)}</td><td class="n">${qtd(x.quantidade)}</td>
      <td>${esc(x.unidade)}</td><td class="n">${preco(x.custo_unitario)}</td><td class="n">${moeda(x.custo_total)}</td>
      <td>${esc(x.documento)}</td><td>${esc(x.fornecedor)}</td></tr>`
    )
    .join('')}</tbody>
  <tfoot>
    <tr><td colspan="5" class="n">Custo</td><td class="n">${moeda(t.materiais_custo)}</td><td colspan="2"></td></tr>
    <tr><td colspan="5" class="n">BDI ${pct(t.materiais_bdi)}</td><td class="n">${moeda(t.materiais_periodo - t.materiais_custo)}</td><td colspan="2"></td></tr>
    <tr><td colspan="5" class="n">Total dos materiais (R$)</td><td class="n">${moeda(t.materiais_periodo)}</td><td colspan="2"></td></tr>
  </tfoot>
</table>`
    : ''

  const rateioProjetos = m.rateio_projetos.length
    ? `<div><h2>Rateio por projeto</h2><table>
  <thead><tr><th>Apropriação</th><th class="n">Valor</th><th class="n">%</th></tr></thead>
  <tbody>${m.rateio_projetos
    .map(
      (r) =>
        `<tr><td>${esc(r.apropriacao ?? 'Sem apropriação')}</td><td class="n">${moeda(r.valor)}</td><td class="n">${pct(t.valor_periodo ? r.valor / t.valor_periodo : null)}</td></tr>`
    )
    .join('')}</tbody></table></div>`
    : ''
  const rateioMunicipios = m.rateio_municipios.length
    ? `<div><h2>Rateio por município</h2><table>
  <thead><tr><th>Município</th><th>Rodovia</th><th>Centro de custo</th><th class="n">%</th><th class="n">Valor</th></tr></thead>
  <tbody>${m.rateio_municipios
    .map(
      (r) =>
        `<tr><td>${esc(r.municipio)}</td><td>${esc(r.rodovia)}</td><td>${esc(r.centro_custo)}</td><td class="n">${pct(r.percentual)}</td><td class="n">${r.valor == null ? '—' : moeda(r.valor)}</td></tr>`
    )
    .join('')}</tbody></table></div>`
    : ''

  const avisos = m.avisos.length
    ? `<section class="avisos"><h2>Avisos</h2><ul>${m.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>`
    : ''

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(tituloBoletimDisp(m, cab))}</title>
<style>
${CSS_BOLETIM}
  tr.grupo td { background: oklch(96% 0.004 90); font-weight: 600; }
  .resumo { margin-top: 10px; width: 50%; margin-left: auto; }
  .resumo td { padding: 3px 6px; }
  .rateios { display: flex; gap: 16px; align-items: flex-start; }
  .rateios > div { flex: 1; }
</style></head><body>
<header>
  <div>
    ${opts.logo ? `<img src="${opts.logo}" alt="">` : ''}
    <h1>Boletim de medição${cab.numero != null ? ` nº ${cab.numero}` : ' (prévia)'}</h1>
    <div class="meta">
      ${opts.empresa ? `${esc(opts.empresa)}<br>` : ''}
      Obra: ${esc(cab.obra.codigo ? `${cab.obra.codigo} · ${cab.obra.nome}` : cab.obra.nome)}<br>
      Contrato: ${esc(m.contrato.numero)}${m.contrato.nome ? ` · ${esc(m.contrato.nome)}` : ''}${m.contrato.cliente ? ` · ${esc(m.contrato.cliente)}` : ''}${m.contrato.vigencia_inicio ? ` · vigência ${br(m.contrato.vigencia_inicio)} a ${br(m.contrato.vigencia_fim)}` : ''}<br>
      Medição por disponibilidade · ${m.dias_uteis.toLocaleString('pt-BR')} dias úteis no período<br>
      ${situacao}
    </div>
  </div>
  <div class="carimbo">Período<b>${br(m.de)} a ${br(m.ate)}</b>Total do período<b>${moeda(t.total_periodo)}</b></div>
</header>
<table>
  <thead><tr>
    <th>Item</th><th>Descrição</th><th>Unid.</th><th class="n">Preço unitário</th><th class="n">Contratado</th>
    <th class="n">Anterior</th><th class="n">Qtd do período</th><th class="n">Valor do período</th>
    <th class="n">Acumulado</th><th class="n">Saldo</th><th class="n">% acum.</th>
  </tr></thead>
  <tbody>${corpoContrato || '<tr><td colspan="11">Nenhum item no contrato.</td></tr>'}</tbody>
  <tfoot><tr>
    <td colspan="4" class="n">Total do contrato (R$)</td>
    <td class="n">${moeda(t.valor_contratado)}</td><td class="n">${moeda(t.valor_anterior)}</td><td></td>
    <td class="n">${moeda(t.valor_periodo)}</td><td class="n">${moeda(t.valor_acumulado)}</td>
    <td class="n">${moeda(t.valor_saldo)}</td><td class="n">${pct(t.percentual)}</td>
  </tr></tfoot>
</table>
${tabelaExtras}
${tabelaMateriais}
<table class="resumo">
  <tr><td>Valor do contrato no período</td><td class="n">${moeda(t.valor_periodo)}</td></tr>
  <tr><td>Equipes extras</td><td class="n">${moeda(t.extras_periodo)}</td></tr>
  <tr><td>Materiais com BDI</td><td class="n">${moeda(t.materiais_periodo)}</td></tr>
  <tr><td><b>Total do período</b></td><td class="n"><b>${moeda(t.total_periodo)}</b></td></tr>
</table>
${rateioProjetos || rateioMunicipios ? `<div class="rateios">${rateioProjetos}${rateioMunicipios}</div>` : ''}
${avisos}
<p class="nota">Quantidade do período = soma da presença ponderada (sábado, domingo e feriado com o peso do contrato) ÷ dias úteis; valor = quantidade × preço unitário. Itens por quantidade (km, un) somam a quantidade do período. Calculado em ${brHora(m.calculado_em)}${opts.geradoEm ? `; gerado em ${brHora(opts.geradoEm)}` : ''}.</p>
<div class="assin"><div>Contratada</div><div>Fiscalização</div></div>
</body></html>`
}
