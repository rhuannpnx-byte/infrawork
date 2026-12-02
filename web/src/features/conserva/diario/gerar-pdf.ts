/**
 * Gera o PDF do diário (um dia ou um período): junta o diário, as fotos (reduzidas para impressão a partir do link
 * assinado), o cabeçalho, os contratos e as demandas atendidas, monta o HTML (`pdf.ts`) e abre a impressão do
 * navegador (`printHtmlToPdf`, "Salvar como PDF"). O diário aprovado usa o retrato gravado na aprovação (o mesmo PDF
 * para todos os papéis, e igual depois); o rascunho, a proposta do dia e os contratos lidos agora (`fonteDoPdf`).
 */
import infraworkIcon from '@/assets/infrawork-icon.png'
import { printHtmlToPdf } from '@/lib/print/print-html'
import { emParalelo } from '@/features/conserva/demandas/fotos'
import type { ObraContrato } from '@/types/conserva'
import type {
  DiarioDemandaAtendida,
  DiarioRetrato,
  ObraDiarioFoto,
  ObraDiarioResumo
} from '@/types/diario'
import {
  carregarDiariosDoPeriodo,
  carregarFotosDoDiario,
  datasDosDiariosDoMes,
  montarDiario
} from './hooks'
import { fotoParaImpressao, type ArquivoFoto } from './imagens'
import { montarHtmlRdo, type CabecalhoRdo, type RdoFotoPdf, type RdoPdf } from './pdf'
import {
  fonteDoPdf,
  numeroNoMes,
  paraSalvar,
  rotuloContrato,
  type FontePdf,
  type FormDiario
} from './regras'

let logo: Promise<string | null> | null = null

/** O logotipo em data URL (carregado uma vez). */
function logoEmDataUrl(): Promise<string | null> {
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

/** "10 — Rodovia A (DNIT)" dos contratos da obra (os ativos; sem ativo, todos). */
export function rotulosDosContratos(contratos: readonly ObraContrato[]): string[] {
  const ativos = contratos.filter((c) => c.ativo)
  return (ativos.length ? ativos : contratos).map(rotuloContrato)
}

type FotoParaPdf = ArquivoFoto & { legenda: string | null; hora: string | null; excluida?: boolean }

/** As fotos reduzidas para impressão (quatro de cada vez). */
async function fotosParaPdf(
  fotos: readonly FotoParaPdf[],
  maxLado: number,
  aoAvancar?: (feitas: number, total: number) => void
): Promise<RdoFotoPdf[]> {
  let feitas = 0
  return emParalelo(fotos, 4, async (f) => {
    const src = f.excluida ? null : await fotoParaImpressao(f, { maxLado })
    aoAvancar?.(++feitas, fotos.length)
    return { src, legenda: f.legenda, hora: f.hora }
  })
}

const horaDe = (iso: string | null): string | null =>
  iso
    ? new Date(iso).toLocaleTimeString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit'
      })
    : null

export interface CabecalhoEntrada {
  empresa: string | null
  obra: { id: string; codigo: string | null; nome: string }
  contratos: string[]
}

async function cabecalho(c: CabecalhoEntrada): Promise<CabecalhoRdo> {
  return {
    empresa: c.empresa,
    obra: { codigo: c.obra.codigo, nome: c.obra.nome },
    contratos: c.contratos,
    logo: await logoEmDataUrl(),
    geradoEm: new Date().toISOString()
  }
}

/**
 * O PDF de um dia a partir do formulário da tela (o que está nela, salvo ou não: a prévia do rascunho sai com a
 * marca "RASCUNHO"). Aprovado com `retrato`: cabeçalho, contratos, demandas e aprovação saem dele.
 */
export async function imprimirDia(p: {
  cab: CabecalhoEntrada
  data: string
  form: FormDiario
  situacao: 'rascunho' | 'aprovado'
  numero: number | null
  aprovado_em: string | null
  aprovado_por_nome: string | null
  demandas: DiarioDemandaAtendida[] | null
  retrato?: DiarioRetrato | null
  aoAvancar?: (texto: string) => void
}): Promise<void> {
  const fonte = fonteDoPdf(
    { situacao: p.situacao, retrato: p.retrato },
    {
      empresa: p.cab.empresa,
      obra: p.cab.obra,
      contratos: p.cab.contratos,
      demandas: p.demandas,
      aprovado_em: p.aprovado_em,
      aprovado_por_nome: p.aprovado_por_nome
    }
  )
  const dados = paraSalvar(p.form, { data: p.data })
  p.aoAvancar?.('Preparando as fotos…')
  const fotos = await fotosParaPdf(
    p.form.fotos.map((f) => ({
      storage_bucket: f.storage_bucket,
      storage_key: f.storage_key,
      legenda: f.legenda.trim() || null,
      hora: f.hora,
      excluida: f.excluida
    })),
    1100,
    (n, t) => p.aoAvancar?.(`Preparando as fotos (${n} de ${t})…`)
  )
  const rdo: RdoPdf = {
    data: p.data,
    numero: p.numero,
    situacao: p.situacao,
    aprovado_em: fonte.aprovado_em,
    aprovado_por_nome: fonte.aprovado_por_nome,
    clima: p.form.clima,
    chuva_mm: dados.chuva_mm ?? null,
    expediente_inicio: dados.expediente_inicio ?? null,
    expediente_fim: dados.expediente_fim ?? null,
    efetivo: dados.efetivo ?? [],
    equipamentos: dados.equipamentos ?? [],
    atividades: dados.atividades ?? [],
    ocorrencias: dados.ocorrencias ?? null,
    comentarios: dados.comentarios ?? null,
    demandas: fonte.demandas,
    fotos
  }
  const html = montarHtmlRdo(
    [rdo],
    await cabecalho({
      empresa: fonte.empresa,
      obra: { ...p.cab.obra, ...fonte.obra },
      contratos: fonte.contratos
    })
  )
  p.aoAvancar?.('Abrindo a impressão…')
  await printHtmlToPdf(html, `Diário de obra ${p.cab.obra.codigo ?? ''} ${p.data}`)
}

/** O diário gravado, no formato do PDF (sem as fotos ainda), com a aprovação, as demandas e os contratos da fonte. */
function rdoDoDiario(
  d: ObraDiarioResumo,
  numero: number | null,
  fonte: FontePdf
): Omit<RdoPdf, 'fotos'> {
  return {
    data: d.data,
    numero,
    situacao: d.situacao,
    aprovado_em: fonte.aprovado_em,
    aprovado_por_nome: fonte.aprovado_por_nome,
    clima: d.clima,
    chuva_mm: d.chuva_mm,
    expediente_inicio: d.expediente_inicio,
    expediente_fim: d.expediente_fim,
    efetivo: d.efetivo ?? [],
    equipamentos: d.equipamentos ?? [],
    atividades: d.atividades ?? [],
    ocorrencias: d.ocorrencias,
    comentarios: d.comentarios,
    demandas: fonte.demandas,
    contratos: fonte.contratos
  }
}

/**
 * O PDF do período: os diários APROVADOS entre `de` e `ate`, um por página, com o sumário; cada um com o retrato da
 * sua aprovação. `comFotos` = false tira as fotos (documento leve); `lerDemandas` = para o aprovado sem retrato
 * (anterior a ele), a proposta do dia é lida para as demandas atendidas (só a equipe interna pode montar). Devolve
 * quantos diários entraram (0 = nada a imprimir; a impressão não abre).
 */
export async function imprimirPeriodo(p: {
  cab: CabecalhoEntrada
  de: string
  ate: string
  comFotos: boolean
  lerDemandas: boolean
  aoAvancar?: (texto: string) => void
}): Promise<number> {
  p.aoAvancar?.('Lendo os diários…')
  const todos = await carregarDiariosDoPeriodo(p.cab.obra.id, p.de, p.ate)
  const aprovados = todos.filter((d) => d.situacao === 'aprovado')
  if (!aprovados.length) return 0

  // o número de cada diário conta os aprovados do mês inteiro (o período pode cortar um mês no meio)
  const meses = [...new Set(aprovados.map((d) => d.data.slice(0, 7)))]
  const datasPorMes = new Map<string, string[]>()
  for (const m of meses) {
    const doMes = aprovados.filter((d) => d.data.startsWith(m)).map((d) => d.data)
    const inteiro = p.de <= `${m}-01` && p.ate >= `${m}-31`
    datasPorMes.set(m, inteiro ? doMes : await datasDosDiariosDoMes(p.cab.obra.id, m))
  }

  // o aprovado tem as demandas no retrato; só o que foi aprovado antes dele lê a proposta do dia
  let demandas = new Map<string, DiarioDemandaAtendida[]>()
  const semRetrato = aprovados.filter((d) => !d.retrato)
  if (p.lerDemandas && semRetrato.length) {
    let n = 0
    const props = await emParalelo(semRetrato, 3, async (d) => {
      p.aoAvancar?.(`Lendo as demandas atendidas (${++n} de ${semRetrato.length})…`)
      return montarDiario(p.cab.obra.id, d.data)
        .then((x) => x.demandas)
        .catch(() => [] as DiarioDemandaAtendida[])
    })
    demandas = new Map(semRetrato.map((d, i) => [d.data, props[i] ?? []]))
  }
  const fontes = new Map(
    aprovados.map((d) => [
      d.id,
      fonteDoPdf(d, {
        empresa: p.cab.empresa,
        obra: p.cab.obra,
        contratos: p.cab.contratos,
        demandas: p.lerDemandas ? (demandas.get(d.data) ?? []) : null,
        aprovado_em: d.aprovado_em,
        aprovado_por_nome: d.aprovado_por_nome
      })
    ])
  )

  let fotosPorDiario = new Map<string, ObraDiarioFoto[]>()
  if (p.comFotos) {
    const fotos = await carregarFotosDoDiario(aprovados.map((d) => d.id))
    fotosPorDiario = fotos.reduce(
      (m, f) => m.set(f.diario_id, [...(m.get(f.diario_id) ?? []), f]),
      new Map<string, ObraDiarioFoto[]>()
    )
  }
  const totalFotos = [...fotosPorDiario.values()].reduce((s, l) => s + l.length, 0)
  let feitas = 0
  const rdos: RdoPdf[] = []
  for (const d of aprovados) {
    const lista = (fotosPorDiario.get(d.id) ?? []).sort((a, b) => a.ordem - b.ordem)
    const fotos = await fotosParaPdf(
      lista.map((f) => ({
        storage_bucket: f.storage_bucket,
        storage_key: f.storage_key,
        legenda: f.legenda,
        hora: horaDe(f.captured_at),
        excluida: f.excluida
      })),
      // o período pode ter centenas de fotos: um pouco menores
      totalFotos > 120 ? 800 : 1000,
      () => p.aoAvancar?.(`Preparando as fotos (${++feitas} de ${totalFotos})…`)
    )
    rdos.push({
      ...rdoDoDiario(
        d,
        numeroNoMes(d.data, datasPorMes.get(d.data.slice(0, 7)) ?? []),
        fontes.get(d.id)!
      ),
      fotos
    })
  }
  // o sumário: a empresa do retrato e os contratos de todos os diários do período
  const lista = [...fontes.values()]
  const cab = await cabecalho({
    empresa: lista.find((f) => f.empresa)?.empresa ?? p.cab.empresa,
    obra: p.cab.obra,
    contratos: [...new Set(lista.flatMap((f) => f.contratos))]
  })
  const html = montarHtmlRdo(rdos, cab, { periodo: { de: p.de, ate: p.ate } })
  p.aoAvancar?.('Abrindo a impressão…')
  await printHtmlToPdf(html, `Diários de obra ${p.cab.obra.codigo ?? ''} ${p.de} a ${p.ate}`)
  return rdos.length
}
