import { type ReactNode } from 'react'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { fmtBRL, fmtPct2 } from '@/lib/money'
import { descreverAliquotas } from '@/lib/orcamento/taxas'
import { temReajuste } from '@/features/orcamento/lib/pi-pr'
import type { LucratividadeResumo } from '@/types/orcamento'

interface Props {
  data: LucratividadeResumo
}

export function LucratividadeCards({ data }: Props): ReactNode {
  const tomLucro = data.lucro_liquido < 0 ? 'danger' : data.lucro_liquido > 0 ? 'success' : 'neutro'
  return (
    <FaixaIndicadores rotulo="Resumo da lucratividade">
      <Indicador rotulo="Venda total" valor={fmtBRL(data.venda_total)} tamanho="sm">
        <span>
          {temReajuste(data.venda_pr)
            ? `${fmtBRL(data.venda_pi)} a preços iniciais (PI) + ${fmtBRL(data.venda_pr)} de reajuste (PR)`
            : 'Planilha orçamentária'}
        </span>
      </Indicador>
      <Indicador rotulo="Custo direto" valor={fmtBRL(data.custo_direto)} tamanho="sm">
        <span>Serviços, sem os indiretos</span>
      </Indicador>
      <Indicador rotulo="Custo indireto" valor={fmtBRL(data.custo_indireto)} tamanho="sm">
        <span>
          Ligado a serviços da planilha
          {data.custo_indireto_standalone > 0
            ? `; ${fmtBRL(data.custo_indireto_standalone)} lançados no Indireto sem ligação com a planilha não entram`
            : ''}
        </span>
      </Indicador>
      <Indicador rotulo="Taxas" valor={fmtBRL(data.impostos)} tamanho="sm">
        <span>
          {descreverAliquotas({ venda: data.aliquota_total_perc, custo: data.aliquota_custo_perc })}
        </span>
      </Indicador>
      <Indicador
        rotulo="Lucro líquido"
        valor={fmtBRL(data.lucro_liquido)}
        tamanho="sm"
        tom={tomLucro}
      >
        <span>
          {data.margem_perc !== null
            ? `Margem de ${fmtPct2(data.margem_perc)}`
            : 'Sem venda para calcular a margem'}
        </span>
      </Indicador>
    </FaixaIndicadores>
  )
}
