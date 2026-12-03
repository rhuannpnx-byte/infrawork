/**
 * Os arquivos da medição por disponibilidade: a planilha no desenho do boletim do cliente (Planilha, Memoria com a
 * presença do período, extras, materiais e rateios; `bm-exportar`) e o PDF (`pdf.ts`). A presença e as linhas do rateio
 * por município são lidas na hora; sem acesso à presença, a planilha sai sem a memória dia a dia.
 */
import { downloadBlob } from '@/lib/files/download'
import { printHtmlToPdf } from '@/lib/print/print-html'
import { gerarBmXlsx, nomeArquivoBm } from '@/lib/xlsx/medicao-conserva/bm-exportar'
import type {
  ContratoPresenca,
  ContratoRateioLinha,
  MedicaoDisponibilidade
} from '@/types/conserva-medicao'
import { logoEmDataUrl } from '../medicao/exportar'
import { lerPresenca, lerRateio } from './hooks'
import { montarHtmlBoletimDisp, tituloBoletimDisp } from './pdf'

export interface BoletimDispArquivo {
  obra: { codigo: string | null; nome: string }
  numero: number | null
  situacao: 'aberta' | 'fechada'
  fechadaEm?: string | null
  medicao: MedicaoDisponibilidade
}

/** Gera e baixa a planilha (devolve o nome do arquivo) ou abre a impressão do PDF (devolve null). */
export async function exportarBoletimDisponibilidade(
  tipo: 'xlsx' | 'pdf',
  b: BoletimDispArquivo
): Promise<string | null> {
  const m = b.medicao
  if (tipo === 'pdf') {
    const cab = {
      obra: b.obra,
      numero: b.numero,
      situacao: b.situacao,
      fechadaEm: b.fechadaEm ?? null
    }
    const html = montarHtmlBoletimDisp(m, cab, {
      logo: await logoEmDataUrl(),
      geradoEm: new Date().toISOString()
    })
    await printHtmlToPdf(html, tituloBoletimDisp(m, cab))
    return null
  }
  let presenca: ContratoPresenca[] | null = null
  try {
    presenca = await lerPresenca(m.contrato.id, { de: m.de, ate: m.ate })
  } catch {
    presenca = null
  }
  let rateio: ContratoRateioLinha[] | null = null
  if (m.contrato.rateio_municipio === 'producao') {
    try {
      rateio = await lerRateio(m.contrato.id)
    } catch {
      rateio = null
    }
  }
  const blob = await gerarBmXlsx(
    m,
    { obra: b.obra, numero: b.numero, situacao: b.situacao },
    { presenca: presenca?.length ? presenca : null, rateio }
  )
  const nome = nomeArquivoBm(m, b.numero)
  downloadBlob(blob, nome)
  return nome
}
