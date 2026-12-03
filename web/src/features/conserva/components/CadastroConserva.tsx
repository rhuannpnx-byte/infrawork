/**
 * Cadastro da obra de conserva: contratos, frentes de serviço (com o layout da aba e os serviços), serviços com a
 * forma de medir, os equipamentos da obra com o apelido do campo, os preços do contrato (a medição), a memória de
 * quantidades e a meta por dia das frentes (o mapa da rodovia) e os tipos de demanda do cliente. A prontidão da obra
 * diz o que falta.
 */
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Pencil, Plus, Route, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EstadoConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Secao } from '@/components/ui/secao'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { ProntidaoObra } from '@/features/gerencial/components/ProntidaoObra'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'
import { useEquipes } from '@/features/planejamento/hooks/equipes'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { formatNumber } from '@/lib/format'
import { dataBR } from '@/lib/format/local-date'
import { LAYOUTS } from '@/lib/xlsx/conserva/layouts'
import { contar, rotuloFrenteExecutor, rotuloFrenteLayout, rotuloModoMedicao } from '@/lib/rotulos'
import { useAuthStore } from '@/stores/auth-store'
import type { ObraContrato } from '@/types/conserva'
import { SecaoTiposDemanda } from '../demandas/components/TiposDemanda'
import { SecaoItensMedicao } from '../disponibilidade/components/ItensMedicao'
import { SecaoMemoria } from '../mapa/components/SecaoMemoria'
import { SecaoPrecosContrato } from '../medicao/components/PrecosContrato'
import {
  useContratos,
  useEquipamentosObra,
  useExcluirContrato,
  useExcluirEquipamento,
  useExcluirFrente,
  useFrentes,
  useServicosConserva,
  useVeiculosDaObra,
  type EquipamentoObra,
  type FrenteComServicos,
  type ServicoConserva
} from '../hooks'
import {
  ContratoDialog,
  EquipamentoDialog,
  FrenteDialog,
  ServicoDialog,
  rotuloVeiculo
} from './DialogosCadastro'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

type Dialogo =
  | { tipo: 'contrato'; item: ObraContrato | null }
  | { tipo: 'frente'; item: FrenteComServicos | null }
  | { tipo: 'servico'; item: ServicoConserva | null }
  | { tipo: 'equipamento'; item: EquipamentoObra | null }

export function CadastroConserva(): ReactNode {
  const { obraId } = useCurrentScope()
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const ro = role === 'apoio' || role === 'cliente'
  const contratos = useContratos(obraId)
  // a medição por disponibilidade é uma capacidade da empresa: sem ela, o cadastro fica como sempre foi
  const comDisp = useCapacidadesDoEscopo()?.conserva_disponibilidade === true
  const frentes = useFrentes(obraId)
  const servicos = useServicosConserva(obraId)
  const equipamentos = useEquipamentosObra(obraId)
  const veiculos = useVeiculosDaObra(obraId)
  const { data: equipes = [] } = useEquipes(obraId)
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const confirm = useConfirm()
  const excluirContrato = useExcluirContrato()
  const excluirFrente = useExcluirFrente()
  const excluirEquipamento = useExcluirEquipamento()
  const fechar = (): void => setDialogo(null)
  const motivoRo = ro ? 'Só quem planeja a obra altera o cadastro' : undefined

  const excluir = async (
    titulo: string,
    descricao: string,
    acao: () => Promise<void>,
    ok: string
  ): Promise<void> => {
    if (
      !(await confirm({
        title: titulo,
        description: descricao,
        confirmLabel: 'Excluir',
        variant: 'danger'
      }))
    )
      return
    try {
      await acao()
      toast.success(ok)
    } catch (e) {
      toast.error(`Não foi possível excluir. ${(e as Error).message}`)
    }
  }

  const contratoDe = (id: string | null): string =>
    (contratos.data ?? []).find((c) => c.id === id)?.numero ?? '—'
  const servicoDe = (id: string): ServicoConserva | undefined =>
    (servicos.data ?? []).find((s) => s.id === id)
  const frentesDoServico = (id: string): string[] =>
    (frentes.data ?? [])
      .filter((f) => f.servicos.some((s) => s.item_orcamentario_id === id))
      .map((f) => f.nome)
  const usados = new Set((equipamentos.data ?? []).map((e) => e.veiculo_id))

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Cadastro da conserva"
        subtitle="Contratos e preços, frentes de serviço, serviços, equipamentos, memória de quantidades e tipos de demanda."
        actions={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigateActiveTab('/planejamento/trechos')}
          >
            <Route size={12} /> Locais (rodovias, lados e marcos)
          </Button>
        }
      />
      <div className="flex-1 overflow-auto">
        <div className="grid grid-cols-1 gap-4 p-5 2xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0 space-y-4">
            {/* Contratos */}
            <Secao
              titulo="Contratos"
              nota={
                comDisp
                  ? 'A planilha de produção e a medição saem por contrato.'
                  : 'A planilha de produção sai por contrato.'
              }
              semRecuo
              acoes={
                <Button
                  size="sm"
                  disabled={ro}
                  title={motivoRo}
                  onClick={() => setDialogo({ tipo: 'contrato', item: null })}
                >
                  <Plus size={12} /> Novo contrato
                </Button>
              }
            >
              <EstadoConsulta
                consulta={contratos}
                oQue="os contratos"
                vazio={(contratos.data ?? []).length === 0}
                textoVazio="Nenhum contrato ainda. Cadastre os contratos da obra (ex.: 010-26 conserva, 011-26 emergencial)."
                className="px-4 pb-4"
              >
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className={CAB}>
                        <th className="px-4 py-2 font-semibold">Número</th>
                        <th className="px-2 py-2 font-semibold">Nome</th>
                        <th className="px-2 py-2 font-semibold">Cliente</th>
                        <th className="px-2 py-2 font-semibold">Vigência</th>
                        {comDisp ? <th className="px-2 py-2 font-semibold">Medição</th> : null}
                        <th className="px-2 py-2 font-semibold">Frentes</th>
                        <th className="w-24 px-2 py-2" aria-label="Ações" />
                      </tr>
                    </thead>
                    <tbody>
                      {(contratos.data ?? []).map((c) => (
                        <tr key={c.id} className="border-b border-border last:border-b-0">
                          <td className="px-4 py-1.5 font-medium text-text tabular">
                            {c.numero} {!c.ativo ? <Badge variant="warn">Inativo</Badge> : null}
                          </td>
                          <td className="px-2 py-1.5 text-text">{c.nome ?? '—'}</td>
                          <td className="px-2 py-1.5 text-text-muted">{c.cliente ?? '—'}</td>
                          <td className="px-2 py-1.5 tabular text-text-muted">
                            {c.vigencia_inicio || c.vigencia_fim
                              ? `${dataBR(c.vigencia_inicio)} a ${dataBR(c.vigencia_fim)}`
                              : '—'}
                          </td>
                          {comDisp ? (
                            <td className="px-2 py-1.5 text-text-muted">
                              {c.forma_medicao === 'disponibilidade'
                                ? 'Por disponibilidade'
                                : 'Por produção'}
                            </td>
                          ) : null}
                          <td className="px-2 py-1.5 tabular text-text-muted">
                            {(frentes.data ?? []).filter((f) => f.contrato_id === c.id).length}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right">
                            {!ro ? (
                              <>
                                <IconButton
                                  size="sm"
                                  variant="accent"
                                  aria-label={`Editar o contrato ${c.numero}`}
                                  onClick={() => setDialogo({ tipo: 'contrato', item: c })}
                                >
                                  <Pencil size={14} />
                                </IconButton>
                                <IconButton
                                  size="sm"
                                  variant="danger"
                                  aria-label={`Excluir o contrato ${c.numero}`}
                                  onClick={() =>
                                    void excluir(
                                      `Excluir o contrato ${c.numero}?`,
                                      'As frentes dele ficam sem contrato; os lançamentos não mudam.',
                                      () => excluirContrato.mutateAsync({ id: c.id }),
                                      'Contrato excluído.'
                                    )
                                  }
                                >
                                  <Trash2 size={14} />
                                </IconButton>
                              </>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </EstadoConsulta>
            </Secao>

            {/* Preços do contrato (a medição por produção; some só quando todos medem por disponibilidade) */}
            {!(
              (contratos.data ?? []).length &&
              (contratos.data ?? []).every((c) => c.forma_medicao === 'disponibilidade')
            ) ? (
              <SecaoPrecosContrato
                contratos={(contratos.data ?? []).filter(
                  (c) => c.forma_medicao !== 'disponibilidade'
                )}
                servicos={servicos.data ?? []}
                podeGravar={role === 'god' || role === 'adm' || role === 'engenheiro'}
              />
            ) : null}

            {/* Itens da medição por disponibilidade */}
            {obraId && comDisp ? (
              <SecaoItensMedicao
                obraId={obraId}
                contratos={contratos.data ?? []}
                podeGravar={role === 'god' || role === 'adm' || role === 'engenheiro'}
              />
            ) : null}

            {/* Frentes */}
            <Secao
              titulo="Frentes de serviço"
              nota="Cada frente é uma aba da planilha de produção do contrato."
              semRecuo
              acoes={
                <Button
                  size="sm"
                  disabled={ro}
                  title={motivoRo}
                  onClick={() => setDialogo({ tipo: 'frente', item: null })}
                >
                  <Plus size={12} /> Nova frente
                </Button>
              }
            >
              <EstadoConsulta
                consulta={frentes}
                oQue="as frentes"
                vazio={(frentes.data ?? []).length === 0}
                textoVazio="Nenhuma frente ainda. Crie uma por aba da planilha (roçada mecanizada, roçada manual, limpeza de drenagem…)."
                className="px-4 pb-4"
              >
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-sm">
                    <thead>
                      <tr className={CAB}>
                        <th className="w-16 px-4 py-2 text-right font-semibold">Ordem</th>
                        <th className="px-2 py-2 font-semibold">Nome</th>
                        <th className="px-2 py-2 font-semibold">Contrato</th>
                        <th className="px-2 py-2 font-semibold">Layout da aba</th>
                        <th className="px-2 py-2 font-semibold">Lança por</th>
                        <th className="px-2 py-2 font-semibold">Serviços</th>
                        <th className="w-24 px-2 py-2" aria-label="Ações" />
                      </tr>
                    </thead>
                    <tbody>
                      {(frentes.data ?? []).map((f) => (
                        <tr key={f.id} className="border-b border-border align-top last:border-b-0">
                          <td className="px-4 py-1.5 text-right tabular text-text-muted">
                            {f.ordem}
                          </td>
                          <td className="px-2 py-1.5 font-medium text-text">
                            {f.nome} {!f.ativa ? <Badge variant="warn">Inativa</Badge> : null}
                          </td>
                          <td className="px-2 py-1.5 tabular text-text-muted">
                            {contratoDe(f.contrato_id)}
                          </td>
                          <td
                            className="px-2 py-1.5 text-text-muted"
                            title={`Uso típico: ${LAYOUTS[f.layout].exemplo}`}
                          >
                            {rotuloFrenteLayout(f.layout)}
                          </td>
                          <td className="px-2 py-1.5 text-text-muted">
                            {rotuloFrenteExecutor(f.executor)}
                          </td>
                          <td className="px-2 py-1.5 text-text">
                            {f.servicos.length === 0 ? (
                              <span className="text-warn">
                                Sem serviço: não aparece no lançamento
                              </span>
                            ) : (
                              f.servicos
                                .map(
                                  (s) =>
                                    s.rotulo ?? servicoDe(s.item_orcamentario_id)?.descricao ?? '?'
                                )
                                .join(', ')
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right">
                            {!ro ? (
                              <>
                                <IconButton
                                  size="sm"
                                  variant="accent"
                                  aria-label={`Editar a frente ${f.nome}`}
                                  onClick={() => setDialogo({ tipo: 'frente', item: f })}
                                >
                                  <Pencil size={14} />
                                </IconButton>
                                <IconButton
                                  size="sm"
                                  variant="danger"
                                  aria-label={`Excluir a frente ${f.nome}`}
                                  onClick={() =>
                                    void excluir(
                                      `Excluir a frente ${f.nome}?`,
                                      'Os lançamentos dela ficam sem frente (e fora da planilha). Para parar de lançar, desative a frente.',
                                      () => excluirFrente.mutateAsync({ id: f.id }),
                                      'Frente excluída.'
                                    )
                                  }
                                >
                                  <Trash2 size={14} />
                                </IconButton>
                              </>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </EstadoConsulta>
            </Secao>

            {/* Serviços */}
            <Secao
              titulo="Serviços"
              nota="O que se lança, com a unidade e a forma de medir. O banco calcula a quantidade pelas medidas."
              semRecuo
              acoes={
                <Button
                  size="sm"
                  disabled={ro}
                  title={motivoRo}
                  onClick={() => setDialogo({ tipo: 'servico', item: null })}
                >
                  <Plus size={12} /> Novo serviço
                </Button>
              }
            >
              <EstadoConsulta
                consulta={servicos}
                oQue="os serviços"
                vazio={(servicos.data ?? []).length === 0}
                textoVazio="Nenhum serviço ainda. Cadastre cada serviço do contrato com a unidade e a forma de medir."
                className="px-4 pb-4"
              >
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-sm">
                    <thead>
                      <tr className={CAB}>
                        <th className="px-4 py-2 font-semibold">Código</th>
                        <th className="px-2 py-2 font-semibold">Descrição</th>
                        <th className="px-2 py-2 font-semibold">Unidade</th>
                        <th className="px-2 py-2 font-semibold">Forma de medir</th>
                        <th className="px-2 py-2 text-right font-semibold">Fator</th>
                        <th className="px-2 py-2 font-semibold">Pede</th>
                        <th className="px-2 py-2 font-semibold">Frentes</th>
                        <th className="w-14 px-2 py-2" aria-label="Ações" />
                      </tr>
                    </thead>
                    <tbody>
                      {(servicos.data ?? []).map((s) => {
                        const fs = frentesDoServico(s.id)
                        return (
                          <tr key={s.id} className="border-b border-border last:border-b-0">
                            <td className="px-4 py-1.5 tabular text-text-dim">
                              {s.servico_codigo ?? s.codigo}
                            </td>
                            <td className="px-2 py-1.5 text-text">{s.descricao}</td>
                            <td className="px-2 py-1.5 text-text-muted">{s.unidade ?? '—'}</td>
                            <td className="px-2 py-1.5 text-text-muted">
                              {rotuloModoMedicao(s.modo_medicao)}
                            </td>
                            <td className="px-2 py-1.5 text-right tabular text-text-muted">
                              {s.modo_medicao === 'quantidade' || s.modo_medicao === 'contagem'
                                ? '—'
                                : formatNumber(s.medida_fator, 4)}
                            </td>
                            <td className="px-2 py-1.5 text-text-muted">
                              {[
                                s.pede_lado && 'lado',
                                s.pede_faixa && 'faixa',
                                s.pede_chuva && 'chuva',
                                s.pede_gps && 'GPS'
                              ]
                                .filter(Boolean)
                                .join(', ') || '—'}
                            </td>
                            <td className="px-2 py-1.5 text-text-muted">
                              {fs.length ? (
                                fs.join(', ')
                              ) : (
                                <span className="text-warn">Fora das frentes</span>
                              )}
                            </td>
                            <td className="px-2 py-1.5 text-right">
                              {!ro ? (
                                <IconButton
                                  size="sm"
                                  variant="accent"
                                  aria-label={`Editar o serviço ${s.descricao}`}
                                  onClick={() => setDialogo({ tipo: 'servico', item: s })}
                                >
                                  <Pencil size={14} />
                                </IconButton>
                              ) : null}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </EstadoConsulta>
            </Secao>

            {/* Equipamentos */}
            <Secao
              titulo="Equipamentos da obra"
              nota="Veículo da frota com o apelido do campo (TP 01) e a equipe dele."
              semRecuo
              acoes={
                <Button
                  size="sm"
                  disabled={ro || (veiculos.data ?? []).length === 0}
                  title={
                    motivoRo ??
                    ((veiculos.data ?? []).length === 0
                      ? 'Cadastre os veículos em Gerencial › Frota antes'
                      : undefined)
                  }
                  onClick={() => setDialogo({ tipo: 'equipamento', item: null })}
                >
                  <Plus size={12} /> Novo equipamento
                </Button>
              }
            >
              <EstadoConsulta
                consulta={equipamentos}
                oQue="os equipamentos"
                vazio={(equipamentos.data ?? []).length === 0}
                textoVazio={
                  (veiculos.data ?? []).length === 0
                    ? 'A frota da obra está vazia: cadastre os tratores em Gerencial › Frota e volte aqui para dar o apelido.'
                    : 'Nenhum equipamento ainda. Inclua os tratores com o apelido usado no campo.'
                }
                acaoVazio={
                  (veiculos.data ?? []).length === 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigateActiveTab('/gerencial/frota')}
                    >
                      Abrir Gerencial › Frota
                    </Button>
                  ) : undefined
                }
                className="px-4 pb-4"
              >
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className={CAB}>
                        <th className="px-4 py-2 font-semibold">Apelido</th>
                        <th className="px-2 py-2 font-semibold">Veículo</th>
                        <th className="px-2 py-2 font-semibold">Equipe</th>
                        <th className="w-24 px-2 py-2" aria-label="Ações" />
                      </tr>
                    </thead>
                    <tbody>
                      {(equipamentos.data ?? []).map((e) => (
                        <tr key={e.id} className="border-b border-border last:border-b-0">
                          <td className="px-4 py-1.5 font-medium text-text">
                            {e.apelido} {!e.ativo ? <Badge variant="warn">Inativo</Badge> : null}
                          </td>
                          <td className="px-2 py-1.5 text-text-muted">
                            {rotuloVeiculo(e.veiculo)}
                          </td>
                          <td className="px-2 py-1.5 text-text-muted">
                            {equipes.find((q) => q.id === e.equipe_id)?.nome ?? (
                              <span className="text-warn">Sem equipe</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right">
                            {!ro ? (
                              <>
                                <IconButton
                                  size="sm"
                                  variant="accent"
                                  aria-label={`Editar o equipamento ${e.apelido}`}
                                  onClick={() => setDialogo({ tipo: 'equipamento', item: e })}
                                >
                                  <Pencil size={14} />
                                </IconButton>
                                <IconButton
                                  size="sm"
                                  variant="danger"
                                  aria-label={`Excluir o equipamento ${e.apelido}`}
                                  onClick={() =>
                                    void excluir(
                                      `Tirar ${e.apelido} da obra?`,
                                      'Os lançamentos dele ficam sem equipamento. Para parar de lançar, desative o equipamento.',
                                      () => excluirEquipamento.mutateAsync({ id: e.id }),
                                      'Equipamento retirado da obra.'
                                    )
                                  }
                                >
                                  <Trash2 size={14} />
                                </IconButton>
                              </>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {(equipamentos.data ?? []).length ? (
                  <p className="px-4 py-2 text-sm text-text-muted">
                    {contar(
                      (equipamentos.data ?? []).filter((e) => e.ativo).length,
                      'equipamento ativo',
                      'equipamentos ativos'
                    )}
                    .
                  </p>
                ) : null}
              </EstadoConsulta>
            </Secao>

            {/* Memória de quantidades e meta por dia das frentes (o mapa da rodovia) */}
            {obraId ? (
              <SecaoMemoria
                obraId={obraId}
                frentes={frentes.data ?? []}
                servicos={servicos.data ?? []}
                podePlanejar={!ro}
              />
            ) : null}

            {/* Tipos de demanda do cliente */}
            {obraId ? <SecaoTiposDemanda obraId={obraId} ro={ro} /> : null}
          </div>
          <aside className="min-w-0">
            {obraId ? <ProntidaoObra obraId={obraId} titulo="O que falta para lançar" /> : null}
          </aside>
        </div>
      </div>

      {dialogo?.tipo === 'contrato' && obraId ? (
        <ContratoDialog obraId={obraId} contrato={dialogo.item} onClose={fechar} />
      ) : null}
      {dialogo?.tipo === 'frente' && obraId ? (
        <FrenteDialog
          obraId={obraId}
          frente={dialogo.item}
          contratos={contratos.data ?? []}
          servicos={servicos.data ?? []}
          proximaOrdem={Math.max(0, ...(frentes.data ?? []).map((f) => f.ordem)) + 1}
          onClose={fechar}
        />
      ) : null}
      {dialogo?.tipo === 'servico' && obraId ? (
        <ServicoDialog obraId={obraId} servico={dialogo.item} onClose={fechar} />
      ) : null}
      {dialogo?.tipo === 'equipamento' && obraId ? (
        <EquipamentoDialog
          obraId={obraId}
          equipamento={dialogo.item}
          veiculos={veiculos.data ?? []}
          usados={usados}
          equipes={equipes}
          onClose={fechar}
        />
      ) : null}
    </div>
  )
}
