import { useMemo, useState, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { EstadoConsulta } from '@/components/ui/estado'
import { anosDoPlano, type MesAMesDados, type Recorte } from '@/lib/orcamento/mes-a-mes'
import { AvisoPlanoMesAMes } from './AvisoPlanoMesAMes'
import { TabelaPorItem } from './TabelaPorItem'
import { TabelaPorServico } from './TabelaPorServico'

type Visao = 'servicos' | 'itens'

const VISOES: { valor: Visao; rotulo: string }[] = [
  { valor: 'servicos', rotulo: 'Serviços' },
  { valor: 'itens', rotulo: 'Itens da planilha' }
]

/**
 * O resultado da obra numa tabela, por serviço (os do cronograma; abre aqui) ou por item da planilha orçamentária,
 * no orçamento inteiro ou no recorte de um ano do plano.
 */
export function ResultadoLucratividade({
  consulta,
  comPr,
  piPorReceita
}: {
  consulta: UseQueryResult<MesAMesDados>
  comPr: boolean
  piPorReceita: Map<string, number> | undefined
}): ReactNode {
  const dados = consulta.data
  const anos = useMemo(() => (dados ? anosDoPlano(dados) : []), [dados])
  const [visao, setVisao] = useState<Visao>('servicos')
  const [escolha, setEscolha] = useState<string>('tudo')
  const recorte: Recorte =
    escolha !== 'tudo' && anos.includes(Number(escolha)) ? Number(escolha) : 'tudo'

  const nota =
    recorte !== 'tudo'
      ? `Venda e custo dos meses de ${recorte} no plano`
      : visao === 'servicos'
        ? 'Os serviços do cronograma: a venda ligada a cada um contra o custo dele'
        : 'Itens da planilha orçamentária; o custo de cada serviço vai aos itens pela venda alocada'

  return (
    <Secao
      titulo={visao === 'servicos' ? 'Resultado por serviço' : 'Resultado por item'}
      nota={nota}
      semRecuo
      acoes={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Segmentado
            rotulo="Visão do resultado"
            tamanho="sm"
            valor={visao}
            aoMudar={setVisao}
            opcoes={VISOES}
          />
          {anos.length ? (
            <Segmentado
              rotulo="Período do resultado"
              tamanho="sm"
              valor={recorte === 'tudo' ? 'tudo' : String(recorte)}
              aoMudar={setEscolha}
              opcoes={[
                { valor: 'tudo', rotulo: 'Orçamento inteiro' },
                ...anos.map((a) => ({ valor: String(a), rotulo: String(a) }))
              ]}
            />
          ) : null}
        </div>
      }
    >
      <EstadoConsulta
        consulta={consulta}
        oQue="o resultado"
        vazio={!dados || (dados.servicos.length === 0 && dados.itens.length === 0)}
        textoVazio="Ainda não há orçamento. Monte a planilha orçamentária e os serviços para ver o resultado."
        className="px-4"
      >
        {dados ? (
          <>
            {recorte !== 'tudo' ? (
              <div className="px-4 pb-2.5">
                <AvisoPlanoMesAMes plano={dados.plano} />
              </div>
            ) : null}
            {visao === 'servicos' ? (
              <TabelaPorServico dados={dados} recorte={recorte} />
            ) : (
              <TabelaPorItem
                dados={dados}
                recorte={recorte}
                comPr={comPr}
                piPorReceita={piPorReceita}
              />
            )}
          </>
        ) : null}
      </EstadoConsulta>
    </Secao>
  )
}
