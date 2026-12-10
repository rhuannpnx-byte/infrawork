/**
 * Parametrização da obra de conserva (Planejamento › Parametrização), em abas: o organograma (encarregados e equipes,
 * com o tipo, o contrato, a base, os fiscais e o login do app), os tipos de equipe (o pacote de serviços e os
 * recursos), os contratos, os equipamentos da obra com o apelido do campo e os tipos de demanda do cliente. A prontidão
 * da obra diz o que falta. Os serviços (com a meta por dia) e a memória de quantidades ficam em Locais e serviços.
 */
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { FileUp, Pencil, Plus, Route, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EstadoConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Secao } from '@/components/ui/secao'
import { TabPill } from '@/components/ui/TabPill'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { ProntidaoObra } from '@/features/gerencial/components/ProntidaoObra'
import { useEquipes } from '@/features/planejamento/hooks/equipes'
import { useObraPermissoes } from '@/features/gerencial/hooks'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { dataBR } from '@/lib/format/local-date'
import { contar } from '@/lib/rotulos'
import { usePermissao } from '@/hooks/usePermissao'
import type { ObraContrato } from '@/types/conserva'
import { SecaoTiposDemanda } from '../demandas/components/TiposDemanda'
import {
  useContratos,
  useEquipamentosObra,
  useExcluirContrato,
  useExcluirEquipamento,
  useFrentes,
  useServicosConserva,
  useVeiculosDaObra,
  type EquipamentoObra
} from '../hooks'
import { useOrganograma, type EncarregadoOrg, type EquipeOrg } from '../organograma/hooks'
import { Organograma } from '../organograma/components/Organograma'
import { EncarregadoOrgDialog, EquipeDialog } from '../organograma/components/DialogosOrganograma'
import { ImportarOrganogramaDialog } from '../organograma/components/ImportarOrganogramaDialog'
import { SecaoTiposEquipe } from '../organograma/components/TiposEquipe'
import { ContratoDialog, EquipamentoDialog, rotuloVeiculo } from './DialogosCadastro'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

type Dialogo =
  | { tipo: 'contrato'; item: ObraContrato | null }
  | { tipo: 'equipamento'; item: EquipamentoObra | null }
  | { tipo: 'equipe'; item: EquipeOrg | null; encarregado?: string | null }
  | { tipo: 'encarregado'; item: EncarregadoOrg | null }
  | { tipo: 'importar' }

type Aba = 'organograma' | 'tipos' | 'contratos' | 'equipamentos' | 'demandas'

const ABAS: { valor: Aba; rotulo: string }[] = [
  { valor: 'organograma', rotulo: 'Organograma' },
  { valor: 'tipos', rotulo: 'Tipos de equipe' },
  { valor: 'contratos', rotulo: 'Contratos' },
  { valor: 'equipamentos', rotulo: 'Equipamentos' },
  { valor: 'demandas', rotulo: 'Tipos de demanda' }
]

export function CadastroConserva(): ReactNode {
  const { obraId } = useCurrentScope()
  const ro = !usePermissao('acompanhamento').edita
  const contratos = useContratos(obraId)
  const frentes = useFrentes(obraId)
  const servicos = useServicosConserva(obraId)
  const equipamentos = useEquipamentosObra(obraId)
  const veiculos = useVeiculosDaObra(obraId)
  const { data: equipes = [] } = useEquipes(obraId)
  const org = useOrganograma(obraId)
  const logins = useObraPermissoes(obraId ?? undefined)
  const [aba, setAba] = useState<Aba>('organograma')
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const confirm = useConfirm()
  const excluirContrato = useExcluirContrato()
  const excluirEquipamento = useExcluirEquipamento()
  const fechar = (): void => setDialogo(null)
  const motivoRo = ro ? 'Só quem planeja a obra altera a parametrização' : undefined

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

  const usados = new Set((equipamentos.data ?? []).map((e) => e.veiculo_id))

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Parametrização"
        subtitle="O organograma da obra (encarregados e equipes), os tipos de equipe, os contratos, os equipamentos e os tipos de demanda."
        actions={
          <>
            {aba === 'organograma' ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={ro || !org.data}
                  title={motivoRo}
                  onClick={() => setDialogo({ tipo: 'importar' })}
                >
                  <FileUp size={12} /> Importar planilha
                </Button>
                <Button
                  size="sm"
                  disabled={ro}
                  title={motivoRo}
                  onClick={() => setDialogo({ tipo: 'encarregado', item: null })}
                >
                  <Plus size={12} /> Encarregado
                </Button>
              </>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigateActiveTab('/planejamento/trechos')}
            >
              <Route size={12} /> Locais e serviços
            </Button>
          </>
        }
      />
      <div
        role="tablist"
        aria-label="Parametrização"
        className="flex h-9 shrink-0 items-center gap-4 overflow-x-auto border-b border-border px-5"
      >
        {ABAS.map((a) => (
          <TabPill
            key={a.valor}
            active={aba === a.valor}
            onClick={() => setAba(a.valor)}
            className="h-9 shrink-0 py-0 text-sm"
          >
            {a.rotulo}
          </TabPill>
        ))}
      </div>
      <div className="flex-1 overflow-auto">
        <div className="grid grid-cols-1 gap-4 p-5 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-4">
            {aba === 'organograma' ? (
              <EstadoConsulta consulta={org} oQue="o organograma">
                {org.data ? (
                  <Organograma
                    org={org.data}
                    tipos={frentes.data ?? []}
                    contratos={contratos.data ?? []}
                    ro={ro}
                    motivoRo={motivoRo}
                    aoEditarEquipe={(q) => setDialogo({ tipo: 'equipe', item: q })}
                    aoNovaEquipe={(enc) =>
                      setDialogo({ tipo: 'equipe', item: null, encarregado: enc })
                    }
                    aoEditarEncarregado={(e) => setDialogo({ tipo: 'encarregado', item: e })}
                  />
                ) : null}
              </EstadoConsulta>
            ) : null}

            {aba === 'tipos' && obraId ? (
              <SecaoTiposEquipe
                obraId={obraId}
                ro={ro}
                tipos={frentes.data ?? []}
                consulta={frentes}
                org={org.data}
                servicos={servicos.data ?? []}
              />
            ) : null}

            {/* Contratos */}
            {aba === 'contratos' ? (
              <Secao
                titulo="Contratos"
                nota="Cada equipe pertence a um contrato; a planilha de produção sai por contrato."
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
                          <th className="px-2 py-2 text-right font-semibold">Equipes</th>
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
                            <td className="px-2 py-1.5 text-right tabular text-text-muted">
                              {
                                (org.data?.equipes ?? []).filter(
                                  (q) => q.contrato_id === c.id && q.ativo
                                ).length
                              }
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
                                        'As equipes dele ficam sem contrato; os lançamentos não mudam.',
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
            ) : null}

            {/* Equipamentos */}
            {aba === 'equipamentos' ? (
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
            ) : null}

            {/* Tipos de demanda do cliente */}
            {aba === 'demandas' && obraId ? <SecaoTiposDemanda obraId={obraId} ro={ro} /> : null}
          </div>
          <aside className="min-w-0">
            {obraId ? <ProntidaoObra obraId={obraId} titulo="O que falta para lançar" /> : null}
          </aside>
        </div>
      </div>

      {dialogo?.tipo === 'contrato' && obraId ? (
        <ContratoDialog obraId={obraId} contrato={dialogo.item} onClose={fechar} />
      ) : null}
      {dialogo?.tipo === 'equipe' && obraId && org.data ? (
        <EquipeDialog
          obraId={obraId}
          equipe={dialogo.item}
          encarregadoInicial={dialogo.encarregado}
          org={org.data}
          tipos={frentes.data ?? []}
          contratos={contratos.data ?? []}
          equipamentos={equipamentos.data ?? []}
          servicos={servicos.data ?? []}
          logins={logins.data ?? []}
          onClose={fechar}
        />
      ) : null}
      {dialogo?.tipo === 'encarregado' && obraId && org.data ? (
        <EncarregadoOrgDialog
          obraId={obraId}
          encarregado={dialogo.item}
          org={org.data}
          logins={logins.data ?? []}
          onClose={fechar}
        />
      ) : null}
      {dialogo?.tipo === 'importar' && obraId && org.data ? (
        <ImportarOrganogramaDialog
          obraId={obraId}
          org={org.data}
          contratos={contratos.data ?? []}
          tipos={frentes.data ?? []}
          servicos={servicos.data ?? []}
          equipamentos={equipamentos.data ?? []}
          onClose={fechar}
        />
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
