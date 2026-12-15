/**
 * O efetivo e os equipamentos do dia montados pela composição: a administração da obra (a estrutura que entra em todo
 * diário e não é equipe de campo) e as equipes de campo do dia, cada uma com os recursos do tipo, editáveis no dia
 * (o desfalque: uma pessoa a menos, um equipamento parado). As linhas sem grupo (diário antigo, linha avulsa) ficam em
 * "Outros". O relatório soma as linhas de mesma função e vínculo.
 */
import { useMemo, type ReactNode } from 'react'
import { Plus, RotateCcw, Settings2, UsersRound, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { contar, rotuloDiarioVinculo } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import {
  DIARIO_VINCULOS,
  type DiarioAdministracaoItem,
  type DiarioEquipeDaObra,
  type DiarioVinculo
} from '@/types/diario'
import {
  adicionarEquipe,
  equipesNoDiario,
  gruposDaComposicao,
  linhaEfetivo,
  linhaEquipamento,
  novaLinhaNoGrupo,
  restaurarAdministracao,
  sugeridasForaDoDiario,
  tirarEquipe,
  totaisDaComposicao,
  type FormDiario,
  type GrupoComposicao,
  type LinhaEfetivo,
  type LinhaEquipamento
} from '../regras'
import { LEITURA } from './estilos'
import { Celula, Remover, Rolagem, TH, trocar, type Trava } from './TabelasDiario'

type Partes = Pick<FormDiario, 'efetivo' | 'equipamentos'>

function metaDaEquipe(eq: DiarioEquipeDaObra | undefined): string | null {
  if (!eq) return null
  const partes = [
    eq.tipo,
    eq.encarregado ? `Enc. ${eq.encarregado}` : null,
    eq.lancamentos ? contar(eq.lancamentos, 'lançamento', 'lançamentos') : null,
    eq.demandas ? contar(eq.demandas, 'demanda atendida', 'demandas atendidas') : null,
    eq.programacao ? contar(eq.programacao, 'item programado', 'itens programados') : null
  ].filter(Boolean)
  return partes.length ? partes.join(' · ') : null
}

export function ComposicaoDiario({
  form,
  equipes,
  administracao,
  erros,
  trava,
  podeEditarEstrutura,
  aoMudar,
  aoEditarEstrutura
}: {
  form: FormDiario
  /** as equipes ativas da obra (da montagem do dia); vazio enquanto a montagem não chega */
  equipes: DiarioEquipeDaObra[]
  /** a estrutura padrão da administração */
  administracao: DiarioAdministracaoItem[]
  erros: Record<string, string>
  trava: Trava
  /** quem planeja a obra altera a estrutura padrão */
  podeEditarEstrutura: boolean
  aoMudar: (p: Partes) => void
  aoEditarEstrutura: () => void
}): ReactNode {
  const grupos = gruposDaComposicao(form)
  const totais = totaisDaComposicao(form)
  const porId = useMemo(() => new Map(equipes.map((e) => [e.equipe_id, e])), [equipes])
  const noDiario = equipesNoDiario(form)
  const fora = equipes.filter((e) => !noDiario.has(e.equipe_id))
  const sugeridas = sugeridasForaDoDiario(form, equipes)
  const porEncarregado = useMemo(() => {
    const m = new Map<string, DiarioEquipeDaObra[]>()
    for (const e of fora) {
      const k = e.encarregado ?? 'Sem encarregado'
      m.set(k, [...(m.get(k) ?? []), e])
    }
    return [...m.entries()]
  }, [fora])
  const editavel = !trava.travado

  const pessoas: ReactNode = (
    <span className="tabular font-medium text-text">
      {contar(totais.pessoas, 'pessoa', 'pessoas')}
    </span>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-muted" data-testid="diario-composicao-total">
          Total do dia: {pessoas}
          {totais.pessoas
            ? ` (${totais.proprias} ${totais.proprias === 1 ? 'própria' : 'próprias'}, ${totais.terceiros} de terceiros)`
            : ''}{' '}
          ·{' '}
          <span className="tabular font-medium text-text">
            {contar(totais.equipamentos, 'equipamento', 'equipamentos')}
          </span>
          {totais.aInformar ? (
            <span className="text-warn">
              {' '}
              · {contar(totais.aInformar, 'linha sem quantidade', 'linhas sem quantidade')}
            </span>
          ) : null}
        </p>
        {editavel ? (
          <div className="flex flex-wrap items-center gap-2">
            {sugeridas.length ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  let f: FormDiario = form
                  for (const e of sugeridas) f = adicionarEquipe(f, e)
                  aoMudar({ efetivo: f.efetivo, equipamentos: f.equipamentos })
                }}
                title={sugeridas.map((e) => e.nome).join(', ')}
              >
                <UsersRound size={12} /> Pôr{' '}
                {contar(sugeridas.length, 'equipe que trabalhou', 'equipes que trabalharam')}
              </Button>
            ) : null}
            <div className="w-64">
              <Select
                aria-label="Adicionar equipe ao diário"
                value=""
                disabled={!fora.length}
                title={!fora.length ? 'Todas as equipes da obra já estão no diário' : undefined}
                onChange={(ev) => {
                  const eq = porId.get(ev.target.value)
                  if (!eq) return
                  const f = adicionarEquipe(form, eq)
                  aoMudar({ efetivo: f.efetivo, equipamentos: f.equipamentos })
                }}
                className="h-7 text-xs"
              >
                <option value="">Adicionar equipe…</option>
                {porEncarregado.map(([enc, lista]) => (
                  <optgroup key={enc} label={enc}>
                    {lista.map((e) => (
                      <option key={e.equipe_id} value={e.equipe_id}>
                        {e.nome}
                        {e.jornada
                          ? ` · abriu a jornada às ${e.jornada.hora}`
                          : e.sugerida
                            ? ' · trabalhou no dia'
                            : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </div>
          </div>
        ) : null}
      </div>

      <ul className="divide-y divide-border rounded border border-border">
        {grupos.map((g) => (
          <li key={g.chave} className="px-3 py-2.5" data-grupo={g.chave}>
            <BlocoDoGrupo
              grupo={g}
              equipe={g.equipe_id ? porId.get(g.equipe_id) : undefined}
              form={form}
              erros={erros}
              trava={trava}
              administracao={administracao}
              podeEditarEstrutura={podeEditarEstrutura}
              aoMudar={aoMudar}
              aoEditarEstrutura={aoEditarEstrutura}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

function BlocoDoGrupo({
  grupo: g,
  equipe,
  form,
  erros,
  trava,
  administracao,
  podeEditarEstrutura,
  aoMudar,
  aoEditarEstrutura
}: {
  grupo: GrupoComposicao
  equipe: DiarioEquipeDaObra | undefined
  form: FormDiario
  erros: Record<string, string>
  trava: Trava
  administracao: DiarioAdministracaoItem[]
  podeEditarEstrutura: boolean
  aoMudar: (p: Partes) => void
  aoEditarEstrutura: () => void
}): ReactNode {
  const editavel = !trava.travado
  const meta =
    g.tipo === 'administracao'
      ? 'Entra em todo diário; não é equipe de campo.'
      : g.tipo === 'avulsas'
        ? 'Linhas sem equipe.'
        : metaDaEquipe(equipe)
  const mudarEfetivo = (efetivo: LinhaEfetivo[]): void =>
    aoMudar({ efetivo, equipamentos: form.equipamentos })
  const mudarEquipamentos = (equipamentos: LinhaEquipamento[]): void =>
    aoMudar({ efetivo: form.efetivo, equipamentos })

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-text">
            {g.titulo}
            {equipe?.sugerida ? <Badge variant="accent">trabalhou no dia</Badge> : null}
            {equipe?.jornada ? (
              <Badge variant="success">abriu a jornada às {equipe.jornada.hora}</Badge>
            ) : equipe?.sem_jornada && equipe.sugerida ? (
              <Badge variant="warn">sem abertura de jornada: efetivo padrão</Badge>
            ) : null}
          </h4>
          {meta ? <p className="text-xs text-text-muted">{meta}</p> : null}
        </div>
        {editavel ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {g.tipo === 'administracao' ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!administracao.length}
                  title={
                    !administracao.length
                      ? 'A obra ainda não tem a estrutura padrão da administração'
                      : 'Troca as linhas da administração pela estrutura padrão'
                  }
                  onClick={() => {
                    const f = restaurarAdministracao(form, administracao)
                    aoMudar({ efetivo: f.efetivo, equipamentos: f.equipamentos })
                  }}
                >
                  <RotateCcw size={12} /> Usar a estrutura padrão
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!podeEditarEstrutura}
                  title={
                    !podeEditarEstrutura ? 'Só quem planeja a obra altera a estrutura' : undefined
                  }
                  onClick={aoEditarEstrutura}
                >
                  <Settings2 size={12} /> Estrutura padrão…
                </Button>
              </>
            ) : g.tipo === 'equipe' && g.equipe_id ? (
              <>
                {equipe?.jornada ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Troca as linhas da equipe pelo efetivo que ela lançou na abertura de jornada"
                    onClick={() => {
                      const f = adicionarEquipe(tirarEquipe(form, g.equipe_id!), equipe)
                      aoMudar({ efetivo: f.efetivo, equipamentos: f.equipamentos })
                    }}
                  >
                    <RotateCcw size={12} /> Usar o efetivo da jornada
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const f = tirarEquipe(form, g.equipe_id!)
                    aoMudar({ efetivo: f.efetivo, equipamentos: f.equipamentos })
                  }}
                >
                  <X size={12} /> Tirar a equipe
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid gap-3 2xl:grid-cols-2">
        <TabelaPessoas
          grupo={g}
          todas={form.efetivo}
          erros={erros}
          trava={trava}
          aoMudar={mudarEfetivo}
        />
        <TabelaMaquinas
          grupo={g}
          todas={form.equipamentos}
          erros={erros}
          trava={trava}
          aoMudar={mudarEquipamentos}
        />
      </div>
    </div>
  )
}

function TabelaPessoas({
  grupo: g,
  todas,
  erros,
  trava,
  aoMudar
}: {
  grupo: GrupoComposicao
  todas: LinhaEfetivo[]
  erros: Record<string, string>
  trava: Trava
  aoMudar: (l: LinhaEfetivo[]) => void
}): ReactNode {
  const linhas = g.efetivo
  const nome = `${g.titulo}: pessoas`
  return (
    <div className="space-y-1.5">
      {linhas.length ? (
        <Rolagem rotulo={nome}>
          <table className="w-full min-w-[360px] text-sm" data-sem-ajuste>
            <thead className="border-b border-border bg-bg-elevated">
              <tr>
                <th scope="col" className={TH}>
                  Função
                </th>
                <th scope="col" className={`${TH} w-28`}>
                  Vínculo
                </th>
                <th scope="col" className={`${TH} w-20 text-right`}>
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
                      rotulo={`${g.titulo}: função, linha ${i + 1}`}
                      valor={l.funcao}
                      maxLength={120}
                      erro={erros[`efetivo.${l.chave}.funcao`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(todas, l.chave, { funcao: v }))}
                    />
                  </td>
                  <td className="px-1.5 py-1">
                    <Select
                      aria-label={`${g.titulo}: vínculo, linha ${i + 1}`}
                      value={l.vinculo}
                      disabled={trava.travado}
                      title={trava.travado ? trava.motivo : undefined}
                      onChange={(e) =>
                        aoMudar(
                          trocar(todas, l.chave, { vinculo: e.target.value as DiarioVinculo })
                        )
                      }
                      className={cn('h-7 text-xs', LEITURA)}
                    >
                      {DIARIO_VINCULOS.map((v) => (
                        <option key={v} value={v}>
                          {rotuloDiarioVinculo(v)}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`${g.titulo}: pessoas, linha ${i + 1}`}
                      valor={l.quantidade}
                      numero={{ casas: 0 }}
                      placeholder="A informar"
                      erro={erros[`efetivo.${l.chave}.quantidade`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(todas, l.chave, { quantidade: v }))}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <Remover
                      rotulo={`Tirar ${l.funcao || `a linha ${i + 1}`} de ${g.titulo}`}
                      trava={trava}
                      aoRemover={() => aoMudar(todas.filter((x) => x.chave !== l.chave))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      ) : (
        <p className="text-xs text-text-muted">Sem pessoas.</p>
      )}
      {!trava.travado ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => aoMudar(novaLinhaNoGrupo(todas, g, linhaEfetivo({ funcao: '' })))}
        >
          <Plus size={12} /> Pessoa
        </Button>
      ) : null}
    </div>
  )
}

function TabelaMaquinas({
  grupo: g,
  todas,
  erros,
  trava,
  aoMudar
}: {
  grupo: GrupoComposicao
  todas: LinhaEquipamento[]
  erros: Record<string, string>
  trava: Trava
  aoMudar: (l: LinhaEquipamento[]) => void
}): ReactNode {
  const linhas = g.equipamentos
  return (
    <div className="space-y-1.5">
      {linhas.length ? (
        <Rolagem rotulo={`${g.titulo}: equipamentos`}>
          <table className="w-full min-w-[300px] text-sm" data-sem-ajuste>
            <thead className="border-b border-border bg-bg-elevated">
              <tr>
                <th scope="col" className={TH}>
                  Equipamento
                </th>
                <th scope="col" className={`${TH} w-20 text-right`}>
                  Qtd.
                </th>
                <th scope="col" className="w-9" aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.chave} className="border-b border-border align-top last:border-0">
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`${g.titulo}: equipamento, linha ${i + 1}`}
                      valor={l.descricao || l.apelido}
                      maxLength={200}
                      erro={erros[`equipamentos.${l.chave}.descricao`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(todas, l.chave, { descricao: v }))}
                    />
                  </td>
                  <td className="px-1.5 py-1">
                    <Celula
                      rotulo={`${g.titulo}: quantidade do equipamento, linha ${i + 1}`}
                      valor={l.quantidade}
                      numero={{ casas: 0 }}
                      erro={erros[`equipamentos.${l.chave}.quantidade`]}
                      trava={trava}
                      aoMudar={(v) => aoMudar(trocar(todas, l.chave, { quantidade: v }))}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <Remover
                      rotulo={`Tirar ${l.descricao || `o equipamento ${i + 1}`} de ${g.titulo}`}
                      trava={trava}
                      aoRemover={() => aoMudar(todas.filter((x) => x.chave !== l.chave))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      ) : (
        <p className="text-xs text-text-muted">Sem equipamentos.</p>
      )}
      {!trava.travado ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            aoMudar(novaLinhaNoGrupo(todas, g, linhaEquipamento({ descricao: '', quantidade: 1 })))
          }
        >
          <Plus size={12} /> Equipamento
        </Button>
      ) : null}
    </div>
  )
}
