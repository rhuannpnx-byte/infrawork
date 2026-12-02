/**
 * Regras da medição na tela (as mesmas do banco, migração 0085):
 *  - o contrato de um lançamento: o da frente; sem frente, o das frentes que têm o serviço, quando todas são do
 *    mesmo contrato (fn_producao_contrato);
 *  - o lançamento dentro de uma medição fechada do contrato fica travado (fn_acomp_prod_trava_medicao), com a
 *    mesma mensagem do banco;
 *  - o preço de um lançamento é o da faixa de preço do período em que a data cai (precos_periodo);
 *  - o período sugerido para a medição nova: o dia seguinte ao fim da última do contrato até o fim desse mês.
 */
import { addDiasISO } from '@/lib/format/local-date'
import type { VwObraMedicao } from '@/types/conserva-medicao'

export {
  contratoDoLancamento,
  type FrenteDoContrato
} from '@/lib/xlsx/medicao-conserva/lancamentos'

export type MedicaoFechada = Pick<
  VwObraMedicao,
  'id' | 'contrato_id' | 'contrato_numero' | 'numero' | 'periodo_inicio' | 'periodo_fim'
>

/** A medição fechada do contrato em que a data cai (null = livre). */
export function medicaoQueTrava(
  l: { data: string; contrato_id: string | null },
  fechadas: readonly MedicaoFechada[]
): MedicaoFechada | null {
  if (!l.contrato_id) return null
  return (
    fechadas.find(
      (m) =>
        m.contrato_id === l.contrato_id && l.data >= m.periodo_inicio && l.data <= m.periodo_fim
    ) ?? null
  )
}

const br = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('/')

/** A mensagem do banco para o lançamento travado. */
export function motivoTrava(
  m: MedicaoFechada,
  data: string,
  acao: 'alterá-lo' | 'excluí-lo' = 'alterá-lo'
): string {
  return `O lançamento de ${br(data)} cai na medição nº ${m.numero} do contrato ${m.contrato_numero ?? ''} (${br(m.periodo_inicio)} a ${br(m.periodo_fim)}), que está fechada: reabra a medição para ${acao}`
}

/** O preço unitário do lançamento pela faixa de preço do período (null = sem preço vigente). */
export { precoDoLancamento as precoNaData } from '@/lib/xlsx/medicao-conserva/boletim'

const ultimoDiaDoMes = (iso: string): string => {
  const [a, m] = iso.split('-').map(Number)
  const d = new Date(Date.UTC(a!, m!, 0)).getUTCDate()
  return `${iso.slice(0, 7)}-${String(d).padStart(2, '0')}`
}

/**
 * O período sugerido da medição nova: começa no dia seguinte ao fim da última do contrato (sem ela, no início da
 * vigência ou no primeiro dia do mês de hoje) e termina no fim desse mês.
 */
export function periodoSugerido(
  medicoes: readonly Pick<VwObraMedicao, 'periodo_fim'>[],
  vigenciaInicio: string | null,
  hoje: string
): { de: string; ate: string } {
  const ultima = medicoes
    .map((m) => m.periodo_fim)
    .sort()
    .at(-1)
  const de = ultima ? addDiasISO(ultima, 1) : (vigenciaInicio ?? `${hoje.slice(0, 7)}-01`)
  return { de, ate: ultimoDiaDoMes(de) }
}
