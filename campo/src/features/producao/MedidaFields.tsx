import { useId, useState } from 'react'
import { CloudRain } from 'lucide-react'
import { PickerSheet } from '@/features/common/PickerSheet'
import { LabeledInput, NumericField, PickerField, ReadOnlyRow } from '@/features/common/fields'
import type { CatEixo } from '@/core/db/entities'
import { cn } from '@/lib/cn'
import {
  estacaFinalTexto,
  estacaInicialTexto,
  estacaParaMetros,
  kmParaLer,
  nomePosicao,
  rotuloLocal,
  tecladoPosicao,
} from '@/lib/estaca'
import { FAIXAS, ladosDoLocal, nomeDoLado } from '@/lib/frentes'
import { formatarQuantidade, type ResultadoMedida } from '@/lib/medida'
import { parseNum } from '@/lib/numero'
import type { LadoChave, LocalDto, ServicoDto } from '@/types/dtos'
import { PosicaoGps } from './PosicaoGps'
import type { FormularioMedida } from './useFormularioMedida'

/**
 * Os campos do lançamento por medida (serviço com forma de medir, migração 0079), conforme a forma e o que o serviço
 * pede:
 *  - extensão e extensão × largura: km inicial e final (cada um com "Usar minha posição"), lado, largura;
 *  - dimensões (remendo): km, lado, faixa, comprimento × largura × espessura;
 *  - contagem: km, lado, a quantidade (a única digitada);
 *  - chuva quando o serviço pede.
 * A quantidade é calculada ao vivo pela mesma conta do banco (`lib/medida.ts`) e não se edita. Na frente de layout
 * "área em três lados" (roçada manual), o lançamento novo pede a largura de cada lado na mesma passada e vira um
 * lançamento por lado preenchido; reaberto, cada um é um lançamento de um lado só.
 */

export function MedidaFields({
  f,
  servico,
  eixos,
}: {
  f: FormularioMedida
  servico: ServicoDto
  eixos: CatEixo[]
}) {
  const [picker, setPicker] = useState(false)
  const { local, campos, erros } = f
  const posicao = local ? nomePosicao(local) : 'Km'
  const unidade = servico.unidade ?? ''

  return (
    <>
      <PickerField
        label={`Local${f.exigeLocal ? ' *' : ''}`}
        value={local ? rotuloLocal(local) : f.exigeLocal ? 'Selecionar…' : 'Sem local'}
        onClick={() => setPicker(true)}
        empty={f.exigeLocal && !local}
        opcional={!f.exigeLocal && !local}
        erro={erros.local}
        hint={
          f.elegiveis.length === 0
            ? 'A obra não tem local com eixo para este serviço'
            : !local
              ? 'Ou toque em "Usar minha posição": o app escolhe a rodovia mais perto'
              : undefined
        }
      />

      {(!local || local.tipo === 'eixo') && (campos.faixa || campos.ponto) && (
        <div className={cn('grid gap-3', campos.faixa && 'sm:grid-cols-2')}>
          <div>
            <LabeledInput
              label={campos.faixa ? `${posicao} inicial *` : `${posicao} *`}
              value={f.kmIni}
              onChange={(v) => {
                f.setKmIni(v)
                f.limpar('kmIni', 'km')
              }}
              placeholder={local ? estacaInicialTexto(local) : undefined}
              inputMode={local ? tecladoPosicao(local) : 'tel'}
              erro={campos.faixa ? erros.kmIni : erros.km}
            />
            <PosicaoGps
              rotulo={campos.faixa ? `${posicao.toLowerCase()} inicial` : posicao.toLowerCase()}
              local={local}
              locais={f.elegiveis}
              eixos={eixos}
              ponto={f.gpsIni}
              onPosicao={(r) => {
                if (r.local.id !== local?.id) f.setLocalId(r.local.id)
                f.setKmIni(r.texto)
                f.setGpsIni(r.ponto)
                f.limpar('kmIni', 'km', 'local')
              }}
            />
          </div>
          {campos.faixa && (
            <div>
              <LabeledInput
                label={`${posicao} final *`}
                value={f.kmFim}
                onChange={(v) => {
                  f.setKmFim(v)
                  f.limpar('kmFim')
                }}
                placeholder={local ? estacaFinalTexto(local) : undefined}
                inputMode={local ? tecladoPosicao(local) : 'tel'}
                erro={erros.kmFim}
              />
              <PosicaoGps
                rotulo={`${posicao.toLowerCase()} final`}
                local={local}
                locais={f.elegiveis}
                eixos={eixos}
                ponto={f.gpsFim}
                onPosicao={(r) => {
                  // o km final pela posição: trocar de rodovia aqui apagaria o km inicial, então vale o local escolhido
                  if (local && r.local.id !== local.id) return
                  if (!local) f.setLocalId(r.local.id)
                  f.setKmFim(r.texto)
                  f.setGpsFim(r.ponto)
                  f.limpar('kmFim', 'local')
                }}
              />
            </div>
          )}
        </div>
      )}

      {f.tresLados ? (
        <fieldset>
          <legend className="rotulo">
            Largura roçada em cada lado <span className="normal-case">(m)</span>
          </legend>
          <div className="mt-1 grid gap-3 sm:grid-cols-3">
            {f.lados.map((l) => (
              <NumericField
                key={l.chave}
                label={`${l.nome} (m)`}
                value={f.larguras[l.chave] ?? ''}
                onChange={(v) => {
                  f.setLarguras((x) => ({ ...x, [l.chave]: v }))
                  f.limpar('larguras')
                }}
              />
            ))}
          </div>
          <p
            className={cn('mt-1 text-xs', erros.larguras ? 'text-bad' : 'text-on-surface-dim')}
            role={erros.larguras ? 'alert' : undefined}
            data-invalido={erros.larguras ? 'true' : undefined}
            tabIndex={erros.larguras ? -1 : undefined}
          >
            {erros.larguras ?? 'Cada lado preenchido vira um lançamento.'}
          </p>
        </fieldset>
      ) : (
        servico.pede_lado && (
          <Escolha
            rotulo="Lado *"
            opcoes={f.lados.map((l) => ({
              valor: l.chave,
              nome: f.ladosFeitos.includes(l.chave) ? `${l.nome} · feito` : l.nome,
            }))}
            valor={f.lado}
            onChange={(v) => f.escolherLado(v as LadoChave)}
            erro={erros.lado}
            vazio={local ? `O local ${local.nome} não tem lados cadastrados.` : 'Escolha o local primeiro.'}
          />
        )
      )}

      {servico.pede_faixa && (
        <Escolha
          rotulo="Faixa *"
          opcoes={FAIXAS.map((x) => ({ valor: x.valor, nome: x.nome }))}
          valor={f.faixa}
          onChange={(v) => {
            f.setFaixa(v)
            f.limpar('faixa')
          }}
          erro={erros.faixa}
        />
      )}

      {campos.comprimento && (
        <NumericField
          label="Comprimento (m) *"
          value={f.comprimento}
          onChange={(v) => {
            f.setComprimento(v)
            f.limpar('comprimento')
          }}
          erro={erros.comprimento}
        />
      )}
      {campos.largura && !f.tresLados && (
        <NumericField
          label="Largura (m) *"
          value={f.largura}
          onChange={(v) => {
            f.setLargura(v)
            f.limpar('largura')
          }}
          erro={erros.largura}
        />
      )}
      {campos.espessura && (
        <NumericField
          label="Espessura (m) *"
          value={f.espessura}
          onChange={(v) => {
            f.setEspessura(v)
            f.limpar('espessura')
          }}
          erro={erros.espessura}
          hint="Em metros: 5 cm = 0,05"
        />
      )}
      {campos.quantidade && (
        <NumericField
          label={`Quantidade (${unidade || '—'}) *`}
          value={f.qtd}
          onChange={(v) => {
            f.setQtd(v)
            f.limpar('qtd')
          }}
          erro={erros.qtd}
        />
      )}

      {servico.pede_chuva && <Chuva valor={f.chuva} onChange={f.setChuva} />}

      {f.mat && (
        <>
          <ReadOnlyRow
            label="Material"
            value={`${f.mat.nome}${f.mat.unidade ? ` (${f.mat.unidade})` : ''}`}
          />
          {servico.material_pela_quantidade ? (
            <MaterialCalculado
              unidade={f.mat.unidade}
              quantidade={
                f.campos.quantidade
                  ? parseNum(f.qtd)
                  : f.porLado.every((x) => x.r.quantidade != null)
                    ? f.porLado.reduce((s, x) => s + (x.r.quantidade ?? 0), 0)
                    : null
              }
            />
          ) : (
            <NumericField
              label={`Quantidade de material${f.mat.unidade ? ` (${f.mat.unidade})` : ''}${servico.material_obrigatorio ? ' *' : ''}`}
              value={f.materialQtd}
              onChange={(v) => {
                f.setMaterialQtd(v)
                f.limpar('material')
              }}
              erro={erros.material}
            />
          )}
        </>
      )}
      {servico.habilita_obs && (
        <LabeledInput label="Observação" value={f.obs} onChange={f.setObs} placeholder="Opcional" />
      )}

      {picker && (
        <PickerSheet<LocalDto | null>
          open
          title="Local"
          items={f.exigeLocal ? f.elegiveis : [null, ...f.elegiveis]}
          label={(l) => (l ? rotuloLocal(l) : 'Sem local')}
          sublabel={(l) =>
            !l
              ? null
              : [
              l.tipo === 'area' ? 'Área' : 'Eixo',
              ladosDoLocal(l).map((x) => x.nome).join(' · ') || null,
                  eixos.some((e) => e.trechoId === l.id) ? 'km pela posição' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
          }
          onPick={(l) => {
            f.setLocalId(l?.id ?? null)
            setPicker(false)
          }}
          onDismiss={() => setPicker(false)}
          emptyMessage="A obra não tem local com eixo para este serviço."
        />
      )}
    </>
  )
}

/**
 * A quantidade de material quando ela é a do serviço (serviço medido na unidade do material): o app mostra o número
 * que vai ser registrado e não deixa digitar.
 */
export function MaterialCalculado({
  unidade,
  quantidade,
}: {
  unidade: string | null
  quantidade: number | null
}) {
  return (
    <div data-testid="material-calculado" data-quantidade={quantidade ?? ''}>
      <ReadOnlyRow
        label={`Quantidade de material${unidade ? ` (${unidade})` : ''}`}
        value={quantidade != null ? formatarQuantidade(quantidade) : '—'}
        hint="Calculada: é a mesma quantidade do serviço"
      />
    </div>
  )
}

/** A quantidade calculada, ao vivo e sem edição (fica no rodapé do formulário). */
export function QuantidadeCalculada({ f, servico }: { f: FormularioMedida; servico: ServicoDto }) {
  const unidade = servico.unidade ?? ''
  const linhas = f.porLado
  const total = linhas.every((x) => x.r.quantidade != null)
    ? linhas.reduce((s, x) => s + (x.r.quantidade ?? 0), 0)
    : null
  const memoria = (r: ResultadoMedida, larguraM: number | null): string | null => {
    const m = (v: number | null, casas = 3) =>
      v == null ? '' : v.toLocaleString('pt-BR', { maximumFractionDigits: casas })
    if (f.modo === 'extensao') return r.comprimento_m != null ? `${m(r.comprimento_m)} m` : null
    if (f.modo === 'extensao_largura')
      return r.area_m2 != null ? `${m(r.comprimento_m)} m × ${m(larguraM)} m = ${m(r.area_m2)} m²` : null
    if (f.modo === 'dimensoes')
      return r.volume_m3 != null ? `${m(r.comprimento_m)} × ${m(parseNum(f.largura))} × ${m(parseNum(f.espessura), 4)} = ${m(r.volume_m3, 4)} m³` : null
    return null
  }
  if (f.campos.quantidade) return null
  return (
    <div className="mb-3" data-testid="quantidade-calculada" aria-live="polite">
      <p className="rotulo">Quantidade calculada</p>
      {total == null || linhas.length === 0 ? (
        <p className="mt-0.5 text-sm text-on-surface-dim">
          {f.tresLados
            ? 'Preencha o km inicial, o final e a largura de algum lado.'
            : 'Preencha as medidas para ver a quantidade.'}
        </p>
      ) : (
        <>
          <p className="tabular mt-0.5 text-lg font-semibold text-accent" data-quantidade={total}>
            {formatarQuantidade(total)} {unidade}
          </p>
          <ul className="tabular text-xs text-on-surface-dim">
            {linhas.map((x) => (
              <li key={x.lado ?? '-'}>
                {[
                  linhas.length > 1 && x.lado && f.local ? nomeDoLado(f.local, x.lado) : null,
                  memoria(x.r, x.larguraM),
                  linhas.length > 1 && x.r.quantidade != null
                    ? `${formatarQuantidade(x.r.quantidade)} ${unidade}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </li>
            ))}
            {f.local && f.campos.ponto && f.kmIni.trim() && (
              <li>{kmParaLer(f.local, estacaParaMetros(f.local, f.kmIni))}</li>
            )}
          </ul>
        </>
      )}
    </div>
  )
}

/** Escolha de uma opção em botões (lado, faixa, dia, trator): um grupo de rádio que cabe no polegar. */
export function Escolha({
  rotulo,
  opcoes,
  valor,
  onChange,
  erro,
  vazio,
}: {
  rotulo: string
  opcoes: { valor: string; nome: string }[]
  valor: string | null
  onChange: (v: string) => void
  erro?: string | null
  vazio?: string
}) {
  const id = useId()
  return (
    <div>
      <p id={`${id}-rotulo`} className="rotulo">
        {rotulo}
      </p>
      {opcoes.length === 0 ? (
        <p className="mt-1 text-sm text-on-surface-dim">{vazio}</p>
      ) : (
        <div
          role="radiogroup"
          aria-labelledby={`${id}-rotulo`}
          aria-describedby={erro ? `${id}-erro` : undefined}
          className="mt-1 grid gap-2"
          style={{ gridTemplateColumns: `repeat(${Math.min(opcoes.length, 3)}, minmax(0, 1fr))` }}
        >
          {opcoes.map((o, i) => (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={valor === o.valor}
              // o primeiro com erro recebe o foco ao tentar salvar
              data-invalido={erro && i === 0 ? 'true' : undefined}
              onClick={() => onChange(o.valor)}
              className={cn(
                'min-h-touch rounded-md border px-2 py-2 text-sm font-medium',
                'transition-colors',
                valor === o.valor
                  ? 'border-accent bg-accent/10 text-on-surface'
                  : erro
                    ? 'border-bad bg-bg-panel text-on-surface'
                    : 'border-border-strong bg-bg-panel text-on-surface-dim hover:border-accent',
              )}
            >
              {o.nome}
            </button>
          ))}
        </div>
      )}
      {erro && (
        <p id={`${id}-erro`} role="alert" className="mt-1 text-xs text-bad">
          {erro}
        </p>
      )}
    </div>
  )
}

/** "Choveu": liga e desliga (o SIGA recebe a chuva do lançamento). */
function Chuva({ valor, onChange }: { valor: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={valor}
      onClick={() => onChange(!valor)}
      className={cn(
        'flex min-h-touch w-full items-center gap-3 rounded-md border px-3 py-2 text-left',
        valor ? 'border-accent bg-accent/10' : 'border-border-strong bg-bg-panel',
      )}
    >
      <CloudRain className={cn('h-5 w-5', valor ? 'text-accent' : 'text-on-surface-dim')} aria-hidden />
      <span className="flex-1 text-base text-on-surface">Choveu durante o serviço</span>
      <span
        aria-hidden
        className={cn(
          'relative h-6 w-11 flex-shrink-0 rounded-full border transition-colors',
          valor ? 'border-accent bg-accent' : 'border-border-strong bg-bg-elevated',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-4 w-4 rounded-full transition-all',
            valor ? 'left-5 bg-accent-fg' : 'left-0.5 bg-on-surface-dim',
          )}
        />
      </span>
    </button>
  )
}
