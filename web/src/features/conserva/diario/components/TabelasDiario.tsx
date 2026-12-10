/**
 * As grades editáveis do diário: efetivo (função × pessoas), equipamentos e atividades. Cada célula tem nome próprio
 * (o que é e a linha), o número usa a máscara e o erro aparece na própria célula. As atividades nunca se somam: cada
 * linha tem a sua quantidade e a sua unidade.
 */
import { useId, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { contar } from '@/lib/rotulos'
import { LEITURA } from './estilos'
import {
  linhaAtividade,
  linhaEfetivo,
  linhaEquipamento,
  numeroDoCampo,
  type LinhaAtividade,
  type LinhaEfetivo,
  type LinhaEquipamento
} from '../regras'

export const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
export const TH = `${CAB} px-1.5 py-1.5 text-left font-semibold`

export interface Trava {
  travado: boolean
  motivo?: string
}

export function Celula({
  rotulo,
  valor,
  erro,
  trava,
  aoMudar,
  maxLength,
  numero,
  placeholder,
  className
}: {
  rotulo: string
  valor: string
  erro?: string
  trava: Trava
  aoMudar: (v: string) => void
  maxLength?: number
  numero?: { casas: number }
  placeholder?: string
  className?: string
}): ReactNode {
  const id = useId()
  const comum = {
    'aria-label': rotulo,
    disabled: trava.travado,
    title: trava.travado ? trava.motivo : undefined,
    'aria-invalid': erro ? true : undefined,
    'aria-describedby': erro ? `${id}-erro` : undefined,
    placeholder,
    className: `h-7 px-2 text-xs ${LEITURA} ${numero ? 'text-right tabular' : ''} ${className ?? ''}`
  }
  return (
    <div className="min-w-0">
      {numero ? (
        <Input
          {...comum}
          mascara={numero.casas ? 'decimal' : 'inteiro'}
          casas={numero.casas || undefined}
          value={valor}
          onChange={(e) => aoMudar(e.target.value)}
        />
      ) : (
        <Input
          {...comum}
          value={valor}
          maxLength={maxLength}
          onChange={(e) => aoMudar(e.target.value)}
        />
      )}
      {erro ? (
        <span
          id={`${id}-erro`}
          role="alert"
          className="mt-0.5 block text-xs font-medium text-danger"
        >
          {erro}
        </span>
      ) : null}
    </div>
  )
}

export function Remover({
  rotulo,
  trava,
  aoRemover
}: {
  rotulo: string
  trava: Trava
  aoRemover: () => void
}): ReactNode {
  if (trava.travado) return null
  return (
    <IconButton size="sm" variant="danger" aria-label={rotulo} onClick={aoRemover}>
      <Trash2 size={13} />
    </IconButton>
  )
}

export function Rolagem({ rotulo, children }: { rotulo: string; children: ReactNode }): ReactNode {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={rotulo}>
      {children}
    </div>
  )
}

export function trocar<T extends { chave: string }>(
  lista: T[],
  chave: string,
  parcial: Partial<T>
): T[] {
  return lista.map((l) => (l.chave === chave ? { ...l, ...parcial } : l))
}

// ── Efetivo ──────────────────────────────────────────────────────────────────────────────────────────────────

export function TabelaEfetivo({
  linhas,
  erros,
  trava,
  aoMudar
}: {
  linhas: LinhaEfetivo[]
  erros: Record<string, string>
  trava: Trava
  aoMudar: (l: LinhaEfetivo[]) => void
}): ReactNode {
  const total = linhas.reduce((s, l) => s + (numeroDoCampo(l.quantidade) ?? 0), 0)
  const semNumero = linhas.filter((l) => !l.quantidade.trim()).length
  return (
    <div className="space-y-2">
      {linhas.length ? (
        <Rolagem rotulo="Efetivo do dia">
          <table className="w-full min-w-[320px] text-sm" data-sem-ajuste>
            <thead className="border-b border-border bg-bg-elevated">
              <tr>
                <th scope="col" className={TH}>
                  Função
                </th>
                <th scope="col" className={`${TH} w-28 text-right`}>
                  Pessoas
                </th>
                <th scope="col" className="w-9" aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.chave} className="border-b border-border align-top last:border-0">
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`Função, linha ${i + 1}`}
                      valor={l.funcao}
                      maxLength={120}
                      erro={erros[`efetivo.${l.chave}.funcao`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(linhas, l.chave, { funcao: v }))}
                    />
                  </td>
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`Pessoas, linha ${i + 1}`}
                      valor={l.quantidade}
                      numero={{ casas: 0 }}
                      placeholder="A informar"
                      erro={erros[`efetivo.${l.chave}.quantidade`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(linhas, l.chave, { quantidade: v }))}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <Remover
                      rotulo={`Tirar a linha ${i + 1} do efetivo`}
                      trava={trava}
                      aoRemover={() => aoMudar(linhas.filter((x) => x.chave !== l.chave))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      ) : (
        <p className="text-sm text-text-muted">Sem efetivo informado.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-text-muted">
          {linhas.length ? (
            <>
              Total:{' '}
              <span className="tabular font-medium text-text">
                {contar(total, 'pessoa', 'pessoas')}
              </span>
              {semNumero
                ? ` · ${contar(semNumero, 'função', 'funções')} sem o número de pessoas`
                : ''}
            </>
          ) : null}
        </span>
        {!trava.travado ? (
          <Button size="sm" variant="ghost" onClick={() => aoMudar([...linhas, linhaEfetivo()])}>
            <Plus size={12} /> Adicionar função
          </Button>
        ) : null}
      </div>
    </div>
  )
}

// ── Equipamentos ─────────────────────────────────────────────────────────────────────────────────────────────

export function TabelaEquipamentos({
  linhas,
  erros,
  trava,
  aoMudar
}: {
  linhas: LinhaEquipamento[]
  erros: Record<string, string>
  trava: Trava
  aoMudar: (l: LinhaEquipamento[]) => void
}): ReactNode {
  return (
    <div className="space-y-2">
      {linhas.length ? (
        <Rolagem rotulo="Equipamentos do dia">
          <table className="w-full min-w-[480px] text-sm" data-sem-ajuste>
            <thead className="border-b border-border bg-bg-elevated">
              <tr>
                <th scope="col" className={TH}>
                  Equipamento
                </th>
                <th scope="col" className={`${TH} w-28`}>
                  Apelido
                </th>
                <th scope="col" className={`${TH} w-20 text-right`}>
                  Qtd.
                </th>
                <th scope="col" className={`${TH} w-20 text-right`}>
                  Horas
                </th>
                <th scope="col" className="w-9" aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.chave} className="border-b border-border align-top last:border-0">
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`Equipamento, linha ${i + 1}`}
                      valor={l.descricao}
                      maxLength={200}
                      erro={erros[`equipamentos.${l.chave}.descricao`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(linhas, l.chave, { descricao: v }))}
                    />
                  </td>
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`Apelido, linha ${i + 1}`}
                      valor={l.apelido}
                      maxLength={60}
                      erro={erros[`equipamentos.${l.chave}.apelido`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(linhas, l.chave, { apelido: v }))}
                    />
                  </td>
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`Quantidade de equipamentos, linha ${i + 1}`}
                      valor={l.quantidade}
                      numero={{ casas: 2 }}
                      erro={erros[`equipamentos.${l.chave}.quantidade`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(linhas, l.chave, { quantidade: v }))}
                    />
                  </td>
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`Horas trabalhadas, linha ${i + 1}`}
                      valor={l.horas}
                      numero={{ casas: 1 }}
                      erro={erros[`equipamentos.${l.chave}.horas`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(linhas, l.chave, { horas: v }))}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <Remover
                      rotulo={`Tirar o equipamento da linha ${i + 1}`}
                      trava={trava}
                      aoRemover={() => aoMudar(linhas.filter((x) => x.chave !== l.chave))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      ) : (
        <p className="text-sm text-text-muted">Sem equipamentos informados.</p>
      )}
      {!trava.travado ? (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => aoMudar([...linhas, linhaEquipamento()])}
          >
            <Plus size={12} /> Adicionar equipamento
          </Button>
        </div>
      ) : null}
    </div>
  )
}

// ── Atividades ───────────────────────────────────────────────────────────────────────────────────────────────

export function TabelaAtividades({
  linhas,
  erros,
  trava,
  aoMudar
}: {
  linhas: LinhaAtividade[]
  erros: Record<string, string>
  trava: Trava
  aoMudar: (l: LinhaAtividade[]) => void
}): ReactNode {
  // o km digitado deixa de ser o das faixas juntadas pela montagem
  const mudarKm = (l: LinhaAtividade, v: string): void => {
    const { faixas: _f, ...extra } = l.extra
    aoMudar(trocar(linhas, l.chave, { km_texto: v, extra }))
  }
  return (
    <div className="space-y-2">
      {linhas.length ? (
        <Rolagem rotulo="Atividades do dia">
          <table className="w-full min-w-[1120px] text-sm" data-sem-ajuste>
            <thead className="border-b border-border bg-bg-elevated">
              <tr>
                <th scope="col" className={`${TH} w-[11%]`}>
                  Frente
                </th>
                <th scope="col" className={`${TH} w-[17%]`}>
                  Serviço
                </th>
                <th scope="col" className={`${TH} w-[9%]`}>
                  Local
                </th>
                <th scope="col" className={`${TH} w-[7%]`}>
                  Lado
                </th>
                <th scope="col" className={`${TH} w-[12%]`}>
                  km
                </th>
                <th scope="col" className={`${TH} w-[9%] text-right`}>
                  Quantidade
                </th>
                <th scope="col" className={`${TH} w-[6%]`}>
                  Unid.
                </th>
                <th scope="col" className={`${TH} w-[11%]`}>
                  Executor
                </th>
                <th scope="col" className={TH}>
                  Observação
                </th>
                <th scope="col" className="w-9" aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => {
                const n = i + 1
                const c = (campo: keyof LinhaAtividade, rotulo: string, max: number): ReactNode => (
                  <Celula
                    rotulo={`${rotulo}, atividade ${n}`}
                    valor={String(l[campo] ?? '')}
                    maxLength={max}
                    erro={erros[`atividades.${l.chave}.${campo}`]}
                    trava={trava}
                    aoMudar={(v) => aoMudar(trocar(linhas, l.chave, { [campo]: v }))}
                  />
                )
                return (
                  <tr key={l.chave} className="border-b border-border align-top last:border-0">
                    <td className="px-1 py-1">{c('frente', 'Frente', 200)}</td>
                    <td className="px-1 py-1">{c('servico', 'Serviço', 300)}</td>
                    <td className="px-1 py-1">{c('local', 'Local', 200)}</td>
                    <td className="px-1 py-1">{c('lado_rotulo', 'Lado', 60)}</td>
                    <td className="px-1 py-1">
                      <Celula
                        rotulo={`km, atividade ${n}`}
                        valor={l.km_texto}
                        maxLength={1000}
                        trava={trava}
                        aoMudar={(v) => mudarKm(l, v)}
                      />
                    </td>
                    <td className="px-1 py-1">
                      <Celula
                        rotulo={`Quantidade, atividade ${n}`}
                        valor={l.quantidade}
                        numero={{ casas: 4 }}
                        trava={trava}
                        aoMudar={(v) => aoMudar(trocar(linhas, l.chave, { quantidade: v }))}
                      />
                    </td>
                    <td className="px-1 py-1">{c('unidade', 'Unidade', 20)}</td>
                    <td className="px-1 py-1">{c('executor', 'Executor', 1000)}</td>
                    <td className="px-1 py-1">{c('obs', 'Observação', 4000)}</td>
                    <td className="px-1 py-1">
                      <Remover
                        rotulo={`Tirar a atividade ${n}`}
                        trava={trava}
                        aoRemover={() => aoMudar(linhas.filter((x) => x.chave !== l.chave))}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Rolagem>
      ) : (
        <p className="text-sm text-text-muted">Sem atividades.</p>
      )}
      {!trava.travado ? (
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" onClick={() => aoMudar([...linhas, linhaAtividade()])}>
            <Plus size={12} /> Adicionar atividade
          </Button>
        </div>
      ) : null}
    </div>
  )
}
