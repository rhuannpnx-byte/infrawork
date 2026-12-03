/**
 * O sistema externo de diário de obra, visto da obra: a conexão da empresa, o vínculo desta obra com uma obra de lá
 * (a empresa e a obra de lá: escolher, ligar, desligar), os relatórios de lá (para conferir) e as últimas tentativas.
 * Só com a capacidade `diario_obra` e para quem planeja a obra; a conta de lá é posta em Gerencial › Integrações.
 */
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Link2, RefreshCw, Unlink } from 'lucide-react'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Campo } from '@/components/ui/campo'
import { Carregando, ErroConsulta } from '@/components/ui/estado'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import {
  useAcaoDiarioObra,
  useObrasDiarioObra,
  useRelatoriosDiarioObra
} from '@/features/integracoes/diario-obra'
import type { DiarioObraStatus } from '@/types/diario'
import { dataBR, dataHoraBR } from '../regras'

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const ROTULO_ACAO: Record<string, string> = { envio: 'Envio', diagnostico: 'Diagnóstico' }

export function ConectorDiarioDialog({
  obraId,
  status,
  carregando,
  erro,
  podeAbrirIntegracoes,
  aoTentar,
  aoFechar
}: {
  obraId: string
  status: DiarioObraStatus | undefined
  carregando: boolean
  erro: unknown
  /** god e adm abrem Gerencial › Integrações */
  podeAbrirIntegracoes: boolean
  aoTentar: () => void
  aoFechar: () => void
}): ReactNode {
  const conectada = !!status?.conectada
  const ligada = !!status?.vinculo?.ativo
  const [escolhendo, setEscolhendo] = useState(false)
  const empresas = status?.conexao?.empresas ?? []
  const [empresaExt, setEmpresaExt] = useState<string | null>(
    () => status?.vinculo?.externo_empresa_id ?? empresas[0]?.id ?? null
  )
  const empresaEscolhida =
    empresaExt ?? status?.vinculo?.externo_empresa_id ?? empresas[0]?.id ?? null
  const obras = useObrasDiarioObra(obraId, empresaEscolhida, conectada && (escolhendo || !ligada))
  const relatorios = useRelatoriosDiarioObra(obraId, conectada && ligada)
  const acao = useAcaoDiarioObra()
  const confirm = useConfirm()

  const vincular = async (id: string, nome: string | null): Promise<void> => {
    try {
      if (!empresaEscolhida) return
      await acao.mutateAsync({
        acao: 'vincular',
        obra_id: obraId,
        externo_empresa_id: empresaEscolhida,
        externo_obra_id: id
      })
      toast.success(`Obra ligada a ${nome ?? id} no sistema de diário.`)
      setEscolhendo(false)
    } catch (e) {
      toast.error(`Não foi possível ligar a obra. ${(e as Error).message}`)
    }
  }
  const desvincular = async (): Promise<void> => {
    const ok = await confirm({
      title: 'Desligar a obra do sistema de diário?',
      description:
        'Os diários continuam no InfraWork; só o envio para lá deixa de estar disponível até ligar de novo.',
      confirmLabel: 'Desligar',
      variant: 'danger'
    })
    if (!ok) return
    try {
      await acao.mutateAsync({ acao: 'desvincular', obra_id: obraId })
      toast.success('Obra desligada do sistema de diário.')
    } catch (e) {
      toast.error(`Não foi possível desligar. ${(e as Error).message}`)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && aoFechar()} size="lg" disableDismiss={acao.isPending}>
      <DialogHeader>
        <DialogTitle>Sistema de diário de obra</DialogTitle>
        <DialogDescription>
          O diário aprovado no InfraWork é gravado no sistema de diário que a empresa usa, na obra
          ligada aqui.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="max-h-[calc(100dvh-11rem)] space-y-4 overflow-y-auto">
        {carregando ? (
          <Carregando texto="Lendo a situação do conector…" />
        ) : erro || !status ? (
          <ErroConsulta
            erro={erro}
            oQue="a situação do sistema de diário"
            aoTentar={aoTentar}
            compacto
          />
        ) : (
          <>
            <section aria-labelledby="conector-conexao" className="space-y-1">
              <h3 id="conector-conexao" className={CAB}>
                Conexão da empresa
              </h3>
              {conectada ? (
                <p className="text-sm text-text">
                  Conectado com a conta {status.conexao?.email ?? '—'} em {status.servidor}
                  {status.conexao?.conectado_em
                    ? `, desde ${dataHoraBR(status.conexao.conectado_em)}`
                    : ''}
                  .
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm text-text-muted">
                    Não conectado. A conta do sistema de diário é posta em Gerencial › Integrações
                    {podeAbrirIntegracoes ? '.' : ', pelo administrador da empresa.'}
                  </p>
                  {podeAbrirIntegracoes ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        aoFechar()
                        navigateActiveTab('/gerencial/integracoes')
                      }}
                    >
                      Abrir Gerencial › Integrações
                    </Button>
                  ) : null}
                </div>
              )}
            </section>

            {conectada ? (
              <section aria-labelledby="conector-vinculo" className="space-y-2">
                <h3 id="conector-vinculo" className={CAB}>
                  Obra no sistema de diário
                </h3>
                {ligada ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm text-text" data-testid="diario-vinculo">
                      Ligada a{' '}
                      <span className="font-medium">
                        {status.vinculo?.externo_obra_nome ?? status.vinculo?.externo_obra_id}
                      </span>
                      {status.vinculo?.externo_empresa_nome
                        ? `, na empresa ${status.vinculo.externo_empresa_nome}`
                        : ''}
                      .
                    </p>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEscolhendo((x) => !x)}
                      disabled={acao.isPending}
                    >
                      {escolhendo ? 'Fechar a lista' : 'Trocar a obra'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger hover:text-danger"
                      onClick={() => void desvincular()}
                      disabled={acao.isPending}
                    >
                      <Unlink size={12} /> Desligar
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-text-muted">
                    Esta obra ainda não está ligada. Escolha abaixo a obra correspondente no sistema
                    de diário.
                  </p>
                )}
                {(!ligada || escolhendo) && empresas.length > 1 ? (
                  <Campo rotulo="Empresa no sistema de diário" className="max-w-sm">
                    <Select
                      id="diario-obra-empresa"
                      value={empresaEscolhida ?? ''}
                      onChange={(e) => setEmpresaExt(e.target.value)}
                      disabled={acao.isPending}
                    >
                      {empresas.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.nome ?? e.id}
                        </option>
                      ))}
                    </Select>
                  </Campo>
                ) : null}
                {!ligada || escolhendo ? (
                  obras.isLoading ? (
                    <Carregando texto="Lendo as obras do sistema de diário…" />
                  ) : obras.error ? (
                    <ErroConsulta
                      erro={obras.error}
                      oQue="as obras do sistema de diário"
                      aoTentar={() => void obras.refetch()}
                      compacto
                    />
                  ) : !obras.data?.obras.length ? (
                    <p className="text-sm text-text-muted">
                      Esta empresa não tem obras em andamento no sistema de diário.
                    </p>
                  ) : (
                    <div
                      className="overflow-x-auto rounded border border-border"
                      tabIndex={0}
                      role="region"
                      aria-label="Obras do sistema de diário"
                    >
                      <table className="w-full min-w-[460px] text-sm" data-sem-ajuste>
                        <thead className="border-b border-border bg-bg-elevated">
                          <tr className={CAB}>
                            <th className="px-2 py-1.5 text-left font-semibold">Obra</th>
                            <th className="px-2 py-1.5 text-left font-semibold">
                              Modelo de relatório
                            </th>
                            <th className="px-2 py-1.5 text-left font-semibold">Ligada a</th>
                            <th className="px-2 py-1.5" aria-label="Ações" />
                          </tr>
                        </thead>
                        <tbody>
                          {obras.data.obras.map((o) => {
                            const daqui = o.vinculada_a?.id === obraId
                            const outra = !!o.vinculada_a && !daqui
                            return (
                              <tr
                                key={o.id ?? o.nome}
                                className="border-b border-border last:border-0"
                              >
                                <td className="px-2 py-1.5 text-text">{o.nome ?? o.id ?? '—'}</td>
                                <td className="px-2 py-1.5 text-text-muted">{o.modelo ?? '—'}</td>
                                <td className="px-2 py-1.5 text-text-muted">
                                  {daqui
                                    ? 'Esta obra'
                                    : o.vinculada_a
                                      ? [o.vinculada_a.codigo, o.vinculada_a.nome]
                                          .filter(Boolean)
                                          .join(' — ')
                                      : '—'}
                                </td>
                                <td className="px-2 py-1.5 text-right">
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={!o.id || daqui || outra || acao.isPending}
                                    title={
                                      daqui
                                        ? 'Já ligada a esta obra'
                                        : outra
                                          ? 'Já ligada a outra obra do InfraWork'
                                          : undefined
                                    }
                                    onClick={() => void vincular(o.id!, o.nome)}
                                    aria-label={`Ligar a ${o.nome ?? o.id}`}
                                  >
                                    <Link2 size={12} /> Ligar
                                  </Button>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : null}
              </section>
            ) : null}

            {conectada && ligada ? (
              <section aria-labelledby="conector-relatorios" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="conector-relatorios" className={CAB}>
                    Relatórios no sistema de diário (os mais recentes)
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void relatorios.refetch()}
                    disabled={relatorios.isFetching}
                  >
                    <RefreshCw size={12} /> Atualizar
                  </Button>
                </div>
                {relatorios.isLoading ? (
                  <Carregando texto="Lendo os relatórios…" />
                ) : relatorios.error ? (
                  <ErroConsulta
                    erro={relatorios.error}
                    oQue="os relatórios do sistema de diário"
                    aoTentar={() => void relatorios.refetch()}
                    compacto
                  />
                ) : !relatorios.data?.relatorios.length ? (
                  <p className="text-sm text-text-muted">Nenhum relatório lá para esta obra.</p>
                ) : (
                  <ul
                    className="divide-y divide-border rounded border border-border"
                    data-testid="diario-relatorios-externos"
                  >
                    {relatorios.data.relatorios.map((r, i) => (
                      <li
                        key={r.id ?? i}
                        className="flex flex-wrap items-center gap-x-3 px-3 py-1.5 text-sm"
                      >
                        <span className="tabular font-medium text-text">
                          {r.data ? dataBR(r.data) : '—'}
                        </span>
                        <span className="text-text-muted">
                          {r.numero != null ? `nº ${String(r.numero)}` : 'sem número'}
                        </span>
                        {r.situacao ? <Badge variant="outline">{r.situacao}</Badge> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}

            {status.execucoes.length ? (
              <section aria-labelledby="conector-execucoes" className="space-y-1">
                <h3 id="conector-execucoes" className={CAB}>
                  Últimas tentativas desta obra
                </h3>
                <ul className="space-y-1 text-sm">
                  {status.execucoes.map((x) => (
                    <li key={x.id} className="text-text-muted">
                      <span className="text-text">{ROTULO_ACAO[x.acao] ?? x.acao}</span> em{' '}
                      {dataHoraBR(x.iniciado_em)}:{' '}
                      {x.ok
                        ? 'gravado lá.'
                        : x.ok === null
                          ? 'em andamento.'
                          : (x.erro ?? 'não aceito.')}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button onClick={aoFechar}>Fechar</Button>
      </DialogFooter>
    </Dialog>
  )
}
