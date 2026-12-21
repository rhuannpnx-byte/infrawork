/**
 * Repartir a quantidade de uma linha da composição mês a mês: o total digitado é dividido por igual entre os meses
 * escolhidos (o último mês leva a sobra do arredondamento, para a soma bater com o total). Os outros meses ficam
 * como estão.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { parseNumero } from '@/lib/format/number'
import { qtdDoInsumo, type InsumoIndireto } from '@/lib/indireto/grade'
import { rotuloMes, type AncoraMeses } from '@/lib/indireto/meses'
import { contar } from '@/lib/rotulos'
import type { MudancaCelula } from '../../hooks/indireto-grade'

const seis = (v: number): number => Math.round(v * 1_000_000) / 1_000_000

/** As mudanças que repartem `total` entre os meses `de`..`ate` (inclusive). */
export function repartir(
  insumoId: string,
  total: number,
  de: number,
  ate: number
): MudancaCelula[] {
  const n = ate - de + 1
  if (n < 1 || !(total >= 0)) return []
  const parte = seis(total / n)
  const out: MudancaCelula[] = []
  let soma = 0
  for (let k = de; k <= ate; k++) {
    const v = k === ate ? seis(total - soma) : parte
    soma = seis(soma + v)
    out.push({ insumoId, mes: k, valor: v > 0 ? v : null })
  }
  return out
}

export function RepartirQuantidadeDialog({
  insumo,
  meses,
  ancora,
  onOpenChange,
  aoAplicar
}: {
  /** a linha; `null` fecha o diálogo */
  insumo: InsumoIndireto | null
  meses: number
  ancora: AncoraMeses | null
  onOpenChange: (open: boolean) => void
  aoAplicar: (mudancas: MudancaCelula[]) => void
}): ReactNode {
  return (
    <Dialog open={!!insumo} onOpenChange={onOpenChange} size="sm">
      {insumo ? (
        <Formulario
          key={insumo.insumo_id}
          insumo={insumo}
          meses={meses}
          ancora={ancora}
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
  fechar,
  aoAplicar
}: {
  insumo: InsumoIndireto
  meses: number
  ancora: AncoraMeses | null
  fechar: () => void
  aoAplicar: (mudancas: MudancaCelula[]) => void
}): ReactNode {
  const atual = qtdDoInsumo(insumo, meses)
  const [total, setTotal] = useState(atual ? numeroParaCampo(atual, 6) : '')
  const [de, setDe] = useState(1)
  const [ate, setAte] = useState(meses)
  const [tentou, setTentou] = useState(false)
  const v = parseNumero(total)
  const n = ate - de + 1
  const erroTotal = !total.trim()
    ? 'Informe a quantidade total.'
    : v === null || v < 0
      ? 'Digite a quantidade como um número, por exemplo 12 ou 0,5.'
      : null
  const erroMeses = n < 1 ? 'O último mês vem depois do primeiro.' : null
  const opcoesMes = Array.from({ length: meses }, (_, i) => i + 1)

  const enviar = (e: FormEvent): void => {
    e.preventDefault()
    setTentou(true)
    if (erroTotal || erroMeses || v === null) return
    aoAplicar(repartir(insumo.insumo_id, v, de, ate))
    fechar()
  }

  return (
    <form onSubmit={enviar} noValidate>
      <DialogHeader>
        <DialogTitle>Repartir a quantidade</DialogTitle>
        <p className="text-sm text-text-muted">
          {insumo.nome}, em {insumo.unidade}. A quantidade total é dividida por igual entre os meses
          escolhidos; os outros meses ficam como estão.
        </p>
      </DialogHeader>
      <DialogBody className="space-y-3">
        <Campo
          rotulo={`Quantidade total (${insumo.unidade})`}
          obrigatorio
          erro={tentou ? erroTotal : null}
        >
          <Input
            mascara="decimal"
            casas={6}
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            autoComplete="off"
            className="tabular text-right"
            data-foco-inicial=""
          />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Do mês">
            <Select value={de} onChange={(e) => setDe(Number(e.target.value))}>
              {opcoesMes.map((k) => (
                <option key={k} value={k}>
                  {rotuloMes(k, ancora)}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Até o mês" erro={tentou ? erroMeses : null}>
            <Select value={ate} onChange={(e) => setAte(Number(e.target.value))}>
              {opcoesMes.map((k) => (
                <option key={k} value={k}>
                  {rotuloMes(k, ancora)}
                </option>
              ))}
            </Select>
          </Campo>
        </div>
        <p className="text-sm text-text-muted" role="status">
          {n >= 1 && v !== null && v >= 0
            ? `${contar(n, 'mês', 'meses')} de ${numeroParaCampo(seis(v / n), 6)} ${insumo.unidade}.`
            : ' '}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={fechar}>
          Cancelar
        </Button>
        <Button type="submit">Repartir</Button>
      </DialogFooter>
    </form>
  )
}
