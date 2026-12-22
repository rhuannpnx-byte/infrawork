/**
 * Calcular a quantidade de uma linha da composição mês a mês pelo efetivo do mês:
 *   Refeição     pessoas que comem na obra × dias por mês × percentual (almoço 100%, jantar 80%…)
 *   Por unidade  1 a cada N pessoas, arredondado para cima, nunca abaixo do mínimo nos meses com gente
 *                (alojamento, ônibus, EPI, uniforme, exames)
 *
 * A prévia usa a mesma conta do banco (`lib/indireto/efetivo`) com o efetivo que as linhas calculadas do item usam
 * (sem nenhuma ainda, o de agora). Quem grava as quantidades é o banco.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { Segmentado } from '@/components/ui/segmentado'
import { Button } from '@/components/ui/button'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { parseNumero } from '@/lib/format/number'
import { formatNumber } from '@/lib/format'
import { fmtBRL } from '@/lib/money'
import { custoDoInsumo, qtdDoInsumo, type InsumoIndireto } from '@/lib/indireto/grade'
import {
  descreverRegra,
  erroDoParam,
  paramCompleto,
  quantidadesDaRegra,
  type EfetivoDoMes,
  type ParamRegra,
  type RegraIndireto
} from '@/lib/indireto/efetivo'
import { rotuloMes, type AncoraMeses } from '@/lib/indireto/meses'

export interface AplicarRegra {
  insumoId: string
  regra: RegraIndireto | null
  param: ParamRegra | null
  /** as quantidades que o banco vai calcular (para a tela mostrar na hora) */
  qtd?: Record<string, number>
}

export function RegraLinhaDialog({
  insumo,
  meses,
  ancora,
  efetivo,
  efetivoUsado,
  onOpenChange,
  aoAplicar
}: {
  /** a linha; `null` fecha o diálogo */
  insumo: InsumoIndireto | null
  meses: number
  ancora: AncoraMeses | null
  /** o efetivo com que a linha vai ser calculada ("k" → todos e os que comem) */
  efetivo: Record<string, EfetivoDoMes>
  /** o efetivo vem das outras linhas calculadas do item (e não do de agora) */
  efetivoUsado: boolean
  onOpenChange: (open: boolean) => void
  aoAplicar: (a: AplicarRegra) => void
}): ReactNode {
  return (
    <Dialog open={!!insumo} onOpenChange={onOpenChange} size="md">
      {insumo ? (
        <Formulario
          key={insumo.insumo_id}
          insumo={insumo}
          meses={meses}
          ancora={ancora}
          efetivo={efetivo}
          efetivoUsado={efetivoUsado}
          fechar={() => onOpenChange(false)}
          aoAplicar={aoAplicar}
        />
      ) : null}
    </Dialog>
  )
}

function Formulario({
  insumo,
  meses,
  ancora,
  efetivo,
  efetivoUsado,
  fechar,
  aoAplicar
}: {
  insumo: InsumoIndireto
  meses: number
  ancora: AncoraMeses | null
  efetivo: Record<string, EfetivoDoMes>
  efetivoUsado: boolean
  fechar: () => void
  aoAplicar: (a: AplicarRegra) => void
}): ReactNode {
  const inicial =
    insumo.regra ??
    (/refei|almo|jant|caf[eé]|lanche/i.test(insumo.nome) ? 'refeicao' : 'por_unidade')
  const [regra, setRegra] = useState<RegraIndireto>(inicial)
  const ref = paramCompleto('refeicao', insumo.regra === 'refeicao' ? insumo.regra_param : null)
  const uni = paramCompleto(
    'por_unidade',
    insumo.regra === 'por_unidade' ? insumo.regra_param : null
  )
  const [dias, setDias] = useState(numeroParaCampo(ref.dias_mes, 2))
  const [pctRef, setPctRef] = useState(numeroParaCampo(ref.percentual, 2))
  const [porUnidade, setPorUnidade] = useState(numeroParaCampo(uni.pessoas_por_unidade, 2))
  const [pctUni, setPctUni] = useState(numeroParaCampo(uni.percentual, 2))
  const [minimo, setMinimo] = useState(numeroParaCampo(uni.minimo, 0))
  const [tentou, setTentou] = useState(false)

  const num = (s: string): number | undefined => {
    const v = parseNumero(s)
    return v === null ? undefined : v
  }
  const vazio = (s: string): boolean => s.trim() === ''
  const param: ParamRegra =
    regra === 'refeicao'
      ? { dias_mes: num(dias) ?? NaN, percentual: num(pctRef) ?? NaN }
      : {
          pessoas_por_unidade: num(porUnidade) ?? NaN,
          percentual: num(pctUni) ?? NaN,
          minimo: vazio(minimo) ? 0 : (num(minimo) ?? NaN)
        }
  // cada campo mostra o próprio erro
  const erroDias =
    regra === 'refeicao' && !(param.dias_mes! > 0 && param.dias_mes! <= 31)
      ? 'Os dias por mês ficam entre 1 e 31.'
      : null
  const erroPct = !(param.percentual! >= 0 && param.percentual! <= 1000)
    ? 'O percentual do efetivo fica entre 0 e 1000.'
    : null
  const erroUnidade =
    regra === 'por_unidade' &&
    !(param.pessoas_por_unidade! > 0 && param.pessoas_por_unidade! <= 100000)
      ? 'Informe quantas pessoas cabem em uma unidade (maior que zero).'
      : null
  const erroMinimo =
    regra === 'por_unidade' &&
    !(param.minimo! >= 0 && param.minimo! <= 100000 && Number.isInteger(param.minimo))
      ? 'O mínimo de unidades é um número inteiro, zero ou mais.'
      : null
  const valido = !erroDoParam(regra, param) && !erroDias && !erroPct && !erroUnidade && !erroMinimo

  const qtd = valido ? quantidadesDaRegra(regra, param, efetivo, meses) : {}
  const previa: InsumoIndireto = { ...insumo, qtd }
  const totalQtd = qtdDoInsumo(previa, meses)
  const totalRs = custoDoInsumo(previa, meses)
  const comGente = Array.from({ length: meses }, (_, i) => i + 1).filter(
    (k) => (efetivo[String(k)]?.todos ?? 0) > 0
  )
  const semEfetivo = comGente.length === 0
  const pessoasMes = comGente.reduce((soma, k) => {
    const m = efetivo[String(k)]
    return soma + (regra === 'refeicao' ? (m?.comem ?? 0) : (m?.todos ?? 0))
  }, 0)

  const enviar = (e: FormEvent): void => {
    e.preventDefault()
    setTentou(true)
    if (!valido) return
    aoAplicar({ insumoId: insumo.insumo_id, regra, param: paramCompleto(regra, param), qtd })
    fechar()
  }

  const voltarADigitar = (): void => {
    aoAplicar({ insumoId: insumo.insumo_id, regra: null, param: null })
    fechar()
  }

  const pctRotulo = regra === 'refeicao' ? '% de quem come na obra' : '% do efetivo'
  return (
    <form onSubmit={enviar} noValidate>
      <DialogHeader>
        <DialogTitle>Calcular pelo efetivo</DialogTitle>
        <p className="text-sm text-text-muted">
          {insumo.nome}, em {insumo.unidade}. A quantidade de cada mês sai do efetivo do mês (média
          de pessoas: mão de obra das equipes no plano mais as linhas de pessoas do indireto) e não
          é mais digitada.
        </p>
      </DialogHeader>
      <DialogBody className="max-h-[65vh] space-y-3 overflow-y-auto">
        <Segmentado<RegraIndireto>
          rotulo="Conta da linha"
          valor={regra}
          aoMudar={setRegra}
          opcoes={[
            {
              valor: 'refeicao',
              rotulo: 'Refeição',
              titulo: 'Pessoas que comem na obra × dias por mês × percentual'
            },
            {
              valor: 'por_unidade',
              rotulo: 'Por unidade',
              titulo: '1 a cada N pessoas, arredondado para cima (alojamento, ônibus, EPI…)'
            }
          ]}
        />
        {regra === 'refeicao' ? (
          <div className="grid grid-cols-2 gap-3">
            <Campo rotulo="Dias por mês" obrigatorio erro={tentou ? erroDias : null}>
              <Input
                mascara="decimal"
                casas={2}
                value={dias}
                onChange={(e) => setDias(e.target.value)}
                autoComplete="off"
                className="tabular text-right"
                data-foco-inicial=""
              />
            </Campo>
            <Campo
              rotulo={pctRotulo}
              obrigatorio
              erro={tentou ? erroPct : null}
              dica="Almoço e café 100%; jantar 80%, por exemplo"
            >
              <Input
                mascara="decimal"
                casas={2}
                value={pctRef}
                onChange={(e) => setPctRef(e.target.value)}
                autoComplete="off"
                className="tabular text-right"
              />
            </Campo>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <Campo rotulo="Pessoas por unidade" obrigatorio erro={tentou ? erroUnidade : null}>
              <Input
                mascara="decimal"
                casas={2}
                value={porUnidade}
                onChange={(e) => setPorUnidade(e.target.value)}
                autoComplete="off"
                className="tabular text-right"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo={pctRotulo} obrigatorio erro={tentou ? erroPct : null}>
              <Input
                mascara="decimal"
                casas={2}
                value={pctUni}
                onChange={(e) => setPctUni(e.target.value)}
                autoComplete="off"
                className="tabular text-right"
              />
            </Campo>
            <Campo
              rotulo="Mínimo de unidades"
              erro={tentou ? erroMinimo : null}
              dica="Só nos meses com gente"
            >
              <Input
                mascara="inteiro"
                value={minimo}
                onChange={(e) => setMinimo(e.target.value)}
                autoComplete="off"
                className="tabular text-right"
              />
            </Campo>
          </div>
        )}
        <p className="text-sm text-text" role="status">
          {valido ? descreverRegra(regra, param) + '.' : ' '}
        </p>

        {semEfetivo ? (
          <p className="rounded border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-text">
            Ainda não há efetivo em nenhum mês: a linha fica zerada até o plano ter mão de obra
            calculada ou o indireto ter linhas de pessoas. Calcule o plano no cronograma ou confira
            em &quot;Efetivo…&quot; quem entra na conta.
          </p>
        ) : (
          <div className="overflow-hidden rounded border border-border">
            <table className="w-full text-xs">
              <caption className="sr-only">Prévia da quantidade de cada mês</caption>
              <thead className="bg-bg-elevated text-text-muted">
                <tr>
                  <th scope="col" className="px-2 py-1 text-left font-medium">
                    Mês
                  </th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">
                    {regra === 'refeicao' ? 'Comem na obra' : 'Efetivo'}
                  </th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">
                    Quantidade ({insumo.unidade})
                  </th>
                </tr>
              </thead>
              <tbody className="tabular">
                {comGente.map((k) => {
                  const m = efetivo[String(k)]
                  return (
                    <tr key={k} className="border-t border-border">
                      <th scope="row" className="px-2 py-1 text-left font-normal text-text">
                        {rotuloMes(k, ancora)}
                      </th>
                      <td className="px-2 py-1 text-right text-text-muted">
                        {formatNumber(regra === 'refeicao' ? (m?.comem ?? 0) : (m?.todos ?? 0), 2)}
                      </td>
                      <td className="px-2 py-1 text-right text-text">
                        {qtd[String(k)] ? formatNumber(qtd[String(k)]!, 2) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="bg-bg-elevated tabular">
                <tr className="border-t border-border text-text">
                  <th scope="row" className="px-2 py-1 text-left font-medium">
                    Total
                  </th>
                  <td
                    className="px-2 py-1 text-right text-text-muted"
                    title="Soma das médias dos meses (pessoas × mês)"
                  >
                    {formatNumber(pessoasMes, 2)}
                  </td>
                  <td className="px-2 py-1 text-right font-medium">
                    {totalQtd ? formatNumber(totalQtd, 2) : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {semEfetivo ? null : (
          <p className="text-sm text-text">
            {insumo.preco === null
              ? 'Custo da linha: sem preço (conta zero até a linha ter preço).'
              : `Custo da linha: ${fmtBRL(totalRs)} (${formatNumber(totalQtd, 2)} ${insumo.unidade} × ${fmtBRL(insumo.preco)}).`}
          </p>
        )}
        <p className="text-xs text-text-muted">
          {efetivoUsado
            ? 'A prévia usa o mesmo efetivo das outras linhas calculadas deste custo. Quando o efetivo mudar, a grade avisa e o botão Atualizar refaz todas juntas.'
            : 'A prévia usa o efetivo de agora. Quando ele mudar (plano recalculado, linhas de pessoas alteradas), a grade avisa e o botão Atualizar refaz as linhas calculadas.'}
        </p>
      </DialogBody>
      <DialogFooter>
        {insumo.regra ? (
          <Button
            type="button"
            variant="ghost"
            onClick={voltarADigitar}
            className="mr-auto"
            title="As quantidades de agora ficam na linha e passam a ser digitadas"
          >
            Voltar a digitar
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={fechar}>
          Cancelar
        </Button>
        <Button type="submit">{insumo.regra ? 'Aplicar' : 'Calcular pelo efetivo'}</Button>
      </DialogFooter>
    </form>
  )
}
