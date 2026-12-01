/**
 * Os campos de medida do lançamento, para serviço com forma de medir (Parametrização): a frente de serviço, o
 * equipamento, o lado, a faixa, as medidas (largura, comprimento × largura × espessura) e a chuva, com a quantidade
 * calculada como o banco calcula (`lib/medida/calculo`). Serviço sem forma de medir não passa por aqui.
 */
import type { ReactNode } from 'react'
import { InputMascara } from '@/components/ui/input-mascara'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { formatNumber } from '@/lib/format'
import { CAMPOS_DA_MEDIDA, type ModoMedicao, type ResultadoMedida } from '@/lib/medida/calculo'
import { rotuloLado } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { Lado, LadoRotulos } from '@/types/conserva'

export interface ValoresMedida {
  frenteId: string
  equipamentoId: string
  lado: string
  faixa: string
  largura: string
  comprimento: string
  espessura: string
  chuva: boolean
}

export interface ErrosMedida {
  frente?: string
  equipamento?: string
  lado?: string
  faixa?: string
  largura?: string
  comprimento?: string
  espessura?: string
}

interface Props {
  modo: ModoMedicao
  fator: number
  unidade: string | null
  pede: { lado: boolean; faixa: boolean; chuva: boolean }
  valores: ValoresMedida
  aoMudar: (v: Partial<ValoresMedida>) => void
  /** frentes que têm o serviço */
  frentes: { id: string; nome: string; executor: 'equipe' | 'equipamento' }[]
  equipamentos: { id: string; apelido: string }[]
  /** lados do local escolhido */
  lados: LadoRotulos | null
  resultado: ResultadoMedida
  erros: ErrosMedida
  compacto?: boolean
  campo: string
}

function Erro({ texto }: { texto?: string }): ReactNode {
  return texto ? (
    <p role="alert" className="mt-1 text-xs font-medium text-danger">
      {texto}
    </p>
  ) : null
}

export function MedidaCampos({
  modo,
  fator,
  unidade,
  pede,
  valores,
  aoMudar,
  frentes,
  equipamentos,
  lados,
  resultado,
  erros,
  compacto,
  campo
}: Props): ReactNode {
  const c = CAMPOS_DA_MEDIDA[modo]
  const frente =
    frentes.find((f) => f.id === valores.frenteId) ?? (frentes.length === 1 ? frentes[0] : null)
  const ladosDoLocal = (['LD', 'CC', 'LE'] as Lado[]).filter((l) => lados?.[l])
  const grade = cn('grid gap-3', compacto ? 'grid-cols-1' : 'grid-cols-2')
  const conta =
    modo === 'extensao' && resultado.comprimento_m != null
      ? `${formatNumber(resultado.comprimento_m, 3)} m × ${formatNumber(fator, 6)}`
      : modo === 'extensao_largura' && resultado.area_m2 != null
        ? `${formatNumber(resultado.comprimento_m ?? 0, 3)} m × ${formatNumber(Number(valores.largura.replace(',', '.')) || 0, 3)} m × ${formatNumber(fator, 6)}`
        : modo === 'dimensoes' && resultado.volume_m3 != null
          ? `${formatNumber(resultado.volume_m3, 4)} m³ × ${formatNumber(fator, 4)}`
          : null
  return (
    <div
      className="space-y-3 rounded border border-border bg-bg-elevated/40 p-3"
      data-campo="medida"
    >
      <p className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
        Medida do serviço
      </p>
      {frentes.length > 0 ? (
        <div className={grade}>
          <div data-campo="frente">
            <Label htmlFor="lc-frente-servico">Frente de serviço</Label>
            <Select
              id="lc-frente-servico"
              value={frente?.id ?? ''}
              onChange={(e) => aoMudar({ frenteId: e.target.value })}
              aria-invalid={erros.frente ? true : undefined}
              className="h-10 text-md"
            >
              {frentes.length > 1 ? <option value="">Escolha a frente</option> : null}
              {frentes.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </Select>
            <Erro texto={erros.frente} />
          </div>
          <div data-campo="equipamento">
            <Label htmlFor="lc-equipamento">
              Equipamento{frente?.executor === 'equipamento' ? '' : ' (opcional)'}
            </Label>
            <Select
              id="lc-equipamento"
              value={valores.equipamentoId}
              onChange={(e) => aoMudar({ equipamentoId: e.target.value })}
              aria-invalid={erros.equipamento ? true : undefined}
              className="h-10 text-md"
            >
              <option value="">Sem equipamento</option>
              {equipamentos.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.apelido}
                </option>
              ))}
            </Select>
            <Erro texto={erros.equipamento} />
          </div>
        </div>
      ) : null}
      <div className={grade}>
        <div data-campo="lado">
          <Label htmlFor="lc-lado">Lado{pede.lado ? '' : ' (opcional)'}</Label>
          <Select
            id="lc-lado"
            value={valores.lado}
            onChange={(e) => aoMudar({ lado: e.target.value })}
            disabled={ladosDoLocal.length === 0}
            title={
              ladosDoLocal.length === 0
                ? 'O local escolhido não tem lados: cadastre em Planejamento › Locais'
                : undefined
            }
            aria-invalid={erros.lado ? true : undefined}
            className="h-10 text-md"
          >
            <option value="">{ladosDoLocal.length ? 'Escolha o lado' : 'Local sem lados'}</option>
            {ladosDoLocal.map((l) => (
              <option key={l} value={l}>
                {rotuloLado(l, lados)} ({l})
              </option>
            ))}
          </Select>
          <Erro texto={erros.lado} />
        </div>
        {pede.faixa || valores.faixa ? (
          <div data-campo="faixa">
            <Label htmlFor="lc-faixa">Faixa{pede.faixa ? '' : ' (opcional)'}</Label>
            <input
              id="lc-faixa"
              value={valores.faixa}
              maxLength={20}
              onChange={(e) => aoMudar({ faixa: e.target.value })}
              placeholder="Ex.: 2ª faixa"
              aria-invalid={erros.faixa ? true : undefined}
              className={campo}
            />
            <Erro texto={erros.faixa} />
          </div>
        ) : null}
      </div>
      {c.comprimento || c.largura || c.espessura ? (
        <div className={cn('grid gap-3', compacto ? 'grid-cols-1' : 'grid-cols-3')}>
          {c.comprimento ? (
            <NumeroMedida
              id="lc-comprimento"
              rotulo="Comprimento (m)"
              valor={valores.comprimento}
              casas={3}
              erro={erros.comprimento}
              aoMudar={(v) => aoMudar({ comprimento: v })}
              campo={campo}
            />
          ) : null}
          {c.largura ? (
            <NumeroMedida
              id="lc-largura"
              rotulo="Largura (m)"
              valor={valores.largura}
              casas={3}
              erro={erros.largura}
              aoMudar={(v) => aoMudar({ largura: v })}
              campo={campo}
            />
          ) : null}
          {c.espessura ? (
            <NumeroMedida
              id="lc-espessura"
              rotulo="Espessura (m)"
              valor={valores.espessura}
              casas={4}
              erro={erros.espessura}
              aoMudar={(v) => aoMudar({ espessura: v })}
              campo={campo}
            />
          ) : null}
        </div>
      ) : null}
      {pede.chuva ? (
        <label className="flex items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            checked={valores.chuva}
            onChange={(e) => aoMudar({ chuva: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          Choveu no serviço
        </label>
      ) : null}
      {!c.quantidade ? (
        <div
          className="rounded border border-border bg-bg-panel px-3 py-2"
          role="status"
          aria-live="polite"
        >
          <span className="text-sm text-text-muted">Quantidade calculada: </span>
          <span className="font-semibold tabular text-text">
            {resultado.quantidade != null
              ? `${formatNumber(resultado.quantidade, 4)} ${unidade ?? ''}`
              : '—'}
          </span>
          {conta ? <span className="ml-2 text-xs tabular text-text-muted">({conta})</span> : null}
          {resultado.quantidade == null ? (
            <span className="ml-2 text-xs text-text-muted">Informe as medidas para calcular.</span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function NumeroMedida({
  id,
  rotulo,
  valor,
  casas,
  erro,
  aoMudar,
  campo
}: {
  id: string
  rotulo: string
  valor: string
  casas: number
  erro?: string
  aoMudar: (v: string) => void
  campo: string
}): ReactNode {
  return (
    <div data-campo={id.replace('lc-', '')}>
      <Label htmlFor={id}>{rotulo}</Label>
      <InputMascara
        mascara="decimal"
        casas={casas}
        id={id}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        placeholder="0,00"
        aria-invalid={erro ? true : undefined}
        className={cn(campo, 'tabular')}
      />
      <Erro texto={erro} />
    </div>
  )
}
