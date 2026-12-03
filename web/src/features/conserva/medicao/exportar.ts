/**
 * O boletim da medição para a tela e para os arquivos: o retrato do fechamento (medição fechada) ou a conta da hora
 * (aberta ou prévia), com os lançamentos do contrato no período para as abas de memória da planilha.
 */
import infraworkIcon from '@/assets/infrawork-icon.png'
import { downloadBlob } from '@/lib/files/download'
import { printHtmlToPdf } from '@/lib/print/print-html'
import {
  gerarBoletimXlsx,
  nomeArquivoBoletim,
  type BoletimMedicao
} from '@/lib/xlsx/medicao-conserva/boletim'
import type { NumeracaoLocal } from '@/lib/xlsx/conserva/layouts'
import type { ConservaMedicao, VwObraMedicao } from '@/types/conserva-medicao'
import { carregarLancamentosBoletim } from './hooks'
import { montarHtmlBoletim, tituloBoletim } from './pdf'
import type { FrenteDoContrato } from './regras'

export type BoletimTela = Omit<BoletimMedicao, 'lancamentos'>

/** O boletim da medição gravada (o retrato, se fechada; a conta da hora, se aberta) ou da prévia de um período. */
export function montarBoletim(p: {
  obra: { codigo: string | null; nome: string }
  contrato: { numero: string; nome: string | null; cliente: string | null } | null
  medicao: VwObraMedicao | null
  calculo: ConservaMedicao | null
  periodo: { de: string; ate: string }
}): BoletimTela | null {
  const m = p.medicao
  if (m && m.situacao === 'fechada') {
    if (!m.itens || !m.resumo) return null
    const c = m.resumo.contrato
    return {
      obra: p.obra,
      contrato: {
        numero: c?.numero ?? m.contrato_numero ?? p.contrato?.numero ?? '',
        nome: c?.nome ?? m.contrato_nome ?? p.contrato?.nome ?? null,
        cliente: c?.cliente ?? p.contrato?.cliente ?? null
      },
      numero: m.numero,
      situacao: 'fechada',
      periodo_inicio: m.periodo_inicio,
      periodo_fim: m.periodo_fim,
      fechada_em: m.fechada_em,
      fechada_por_nome: m.fechada_por_nome ?? m.resumo.fechada_por_nome ?? null,
      calculado_em: m.resumo.calculado_em ?? m.fechada_em,
      alterada_em: m.alterada_em,
      itens: m.itens,
      totais: m.resumo.totais,
      avisos: m.resumo.avisos ?? []
    }
  }
  const k = p.calculo
  if (!k) return null
  return {
    obra: p.obra,
    contrato: {
      numero: k.contrato.numero,
      nome: k.contrato.nome,
      cliente: k.contrato.cliente
    },
    numero: m?.numero ?? null,
    situacao: 'aberta',
    periodo_inicio: m?.periodo_inicio ?? p.periodo.de,
    periodo_fim: m?.periodo_fim ?? p.periodo.ate,
    fechada_em: null,
    fechada_por_nome: null,
    calculado_em: k.calculado_em,
    alterada_em: null,
    itens: k.itens,
    totais: k.totais,
    avisos: k.avisos ?? []
  }
}

let logo: Promise<string | null> | null = null
export function logoEmDataUrl(): Promise<string | null> {
  logo ??= fetch(infraworkIcon)
    .then((r) => r.blob())
    .then(
      (b) =>
        new Promise<string | null>((ok) => {
          const fr = new FileReader()
          fr.onload = () => ok(String(fr.result))
          fr.onerror = () => ok(null)
          fr.readAsDataURL(b)
        })
    )
    .catch(() => null)
  return logo
}

/** A planilha do boletim (aba Boletim e a memória por serviço, quando quem gera lê os lançamentos do contrato). */
export async function baixarBoletimXlsx(
  b: BoletimTela,
  memoria: {
    obraId: string
    contratoId: string
    vigencia: { inicio: string | null; fim: string | null }
    frentes: readonly FrenteDoContrato[]
    locais: readonly (NumeracaoLocal & { id: string })[]
  } | null
): Promise<string> {
  const lancamentos = memoria
    ? await carregarLancamentosBoletim({
        ...memoria,
        de: b.periodo_inicio,
        ate: b.periodo_fim,
        itens: b.itens.filter((i) => i.lancamentos_periodo > 0).map((i) => i.item_orcamentario_id)
      })
    : null
  const blob = await gerarBoletimXlsx({ ...b, lancamentos })
  const nome = nomeArquivoBoletim(b.obra.codigo, b.contrato.numero, b.numero, {
    de: b.periodo_inicio,
    ate: b.periodo_fim
  })
  downloadBlob(blob, nome)
  return nome
}

/** O boletim em PDF (a impressão do navegador, "Salvar como PDF"). */
export async function imprimirBoletim(b: BoletimTela, empresa?: string | null): Promise<void> {
  const html = montarHtmlBoletim(
    { ...b, lancamentos: null },
    { logo: await logoEmDataUrl(), geradoEm: new Date().toISOString(), empresa }
  )
  await printHtmlToPdf(html, tituloBoletim({ ...b, lancamentos: null }))
}
