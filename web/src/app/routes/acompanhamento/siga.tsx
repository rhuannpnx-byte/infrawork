import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Link2,
  RefreshCw,
  Unlink,
  UsersRound
} from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequirePermissao } from '@/components/layout/RequireRole'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Carregando, ErroConsulta, Vazio } from '@/components/ui/estado'
import { Input } from '@/components/ui/input'
import { InputMascara } from '@/components/ui/input-mascara'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { GravacaoSiga } from '@/features/integracoes/GravacaoSiga'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { parseNumero } from '@/lib/format/number'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import {
  avisoDeUnidade,
  MEDIDAS_SIGA,
  medidasDaForma,
  useCadastrosSiga,
  useCapacidadesDoEscopo,
  useDeParaSiga,
  useInternosDaObra,
  useProjetosSiga,
  useVinculoSiga,
  useVinculoSigaAcao,
  type CadastroSiga,
  type DeParaSiga,
  type MedidaSiga,
  type OpcaoInterna,
  type TipoDePara,
  type VinculoSiga
} from '@/features/integracoes/hooks'

/**
 * Vínculo da obra com o SIGA: de qual projeto vem a produção e a que serviço, equipe, encarregado e local do
 * InfraWork corresponde cada cadastro de lá. O que fica sem vínculo entra com o nome do SIGA e aparece aqui.
 */
export function AcompanhamentoSigaPage(): ReactNode {
  return (
    <RequirePermissao modulo="acompanhamento" nivel="editar" pageTitle="Vínculo com o SIGA">
      <RequireObra pageTitle="Vínculo com o SIGA">
        <Inner />
      </RequireObra>
    </RequirePermissao>
  )
}

const dataHora = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
const dia = (iso: string): string => new Date(`${iso}T00:00:00`).toLocaleDateString('pt-BR')
const CABECALHO =
  'border-b border-border bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

const ABAS: Array<{ tipo: TipoDePara; rotulo: string; lista: keyof ListasSiga; destino: string }> =
  [
    { tipo: 'servico', rotulo: 'Serviços', lista: 'servicos', destino: 'Serviço do orçamento' },
    { tipo: 'equipe', rotulo: 'Equipes', lista: 'equipes', destino: 'Equipe' },
    { tipo: 'encarregado', rotulo: 'Encarregados', lista: 'encarregados', destino: 'Encarregado' },
    { tipo: 'local', rotulo: 'Locais', lista: 'locais', destino: 'Local' }
  ]
interface ListasSiga {
  servicos: CadastroSiga[]
  equipes: CadastroSiga[]
  encarregados: CadastroSiga[]
  locais: CadastroSiga[]
}

function Inner(): ReactNode {
  const scope = useCurrentScope()
  const obraId = scope.obraId!
  const capacidades = useCapacidadesDoEscopo()
  const vinculo = useVinculoSiga(obraId)

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Vínculo com o SIGA"
        subtitle="De qual projeto do SIGA vem a produção desta obra e como os cadastros de lá se ligam aos daqui."
      />
      <div className="flex-1 space-y-5 overflow-auto p-5">
        {capacidades === null || vinculo.isLoading ? (
          <Carregando />
        ) : !capacidades.integracao_siga ? (
          <Vazio>
            A integração com o SIGA não está habilitada para esta empresa. A produção desta obra é
            lançada no InfraWork.
          </Vazio>
        ) : vinculo.error ? (
          <ErroConsulta
            erro={vinculo.error}
            oQue="o vínculo com o SIGA"
            aoTentar={() => void vinculo.refetch()}
          />
        ) : (
          <>
            <Projeto obraId={obraId} vinculo={vinculo.data ?? null} />
            {vinculo.data ? <GravacaoSiga obraId={obraId} vinculo={vinculo.data} /> : null}
            {vinculo.data ? <DePara obraId={obraId} /> : null}
          </>
        )}
      </div>
    </div>
  )
}

function resumoSync(v: VinculoSiga): string {
  const r = v.ultimo_sync_resumo
  if (!r) return ''
  const partes = [
    contar(r.lidos, 'lançamento lido', 'lançamentos lidos'),
    r.novos > 0 ? contar(r.novos, 'novo', 'novos') : null,
    r.alterados > 0 ? contar(r.alterados, 'alterado', 'alterados') : null,
    r.removidos > 0 ? contar(r.removidos, 'removido', 'removidos') : null,
    r.erros.length > 0 ? contar(r.erros.length, 'com erro', 'com erro') : null
  ].filter(Boolean)
  return partes.join(', ')
}

/** O projeto do SIGA ligado à obra: escolher, trocar, desfazer e sincronizar. */
function Projeto({ obraId, vinculo }: { obraId: string; vinculo: VinculoSiga | null }): ReactNode {
  const acao = useVinculoSigaAcao()
  const confirm = useConfirm()
  const [escolhendo, setEscolhendo] = useState(false)
  const [projeto, setProjeto] = useState('')
  const [corte, setCorte] = useState(vinculo?.data_corte ?? '')
  const [tentou, setTentou] = useState(false)
  const abrir = !vinculo || escolhendo
  const projetos = useProjetosSiga(obraId, abrir)
  const fazendo = acao.isPending ? acao.variables?.acao : null

  const vincular = async (): Promise<void> => {
    setTentou(true)
    const p = (projetos.data ?? []).find((x) => String(x.id) === projeto)
    if (!p) return
    if (vinculo && vinculo.externo_projeto_id !== p.id) {
      const ok = await confirm({
        title: 'Trocar o projeto do SIGA?',
        description:
          'A produção trazida do projeto atual e os vínculos de serviço, equipe, encarregado e local saem desta obra. Os lançamentos continuam no SIGA.',
        confirmLabel: 'Trocar o projeto',
        variant: 'danger'
      })
      if (!ok) return
    }
    acao.mutate(
      {
        acao: 'vincular',
        obra_id: obraId,
        projeto_id: p.id,
        projeto_codigo: p.codigo,
        data_corte: corte || null
      },
      {
        onSuccess: () => {
          toast.success(`Obra ligada ao projeto ${p.codigo} do SIGA.`)
          setEscolhendo(false)
        },
        onError: (e) => void toast.error(`Não foi possível vincular. ${e.message}`)
      }
    )
  }
  const desvincular = async (): Promise<void> => {
    const ok = await confirm({
      title: 'Desfazer o vínculo com o SIGA?',
      description:
        'A produção que veio do SIGA e os vínculos de serviço, equipe, encarregado e local saem desta obra. Os lançamentos continuam no SIGA, e a obra volta a ser lançada no InfraWork.',
      confirmLabel: 'Desfazer o vínculo',
      variant: 'danger'
    })
    if (!ok) return
    acao.mutate(
      { acao: 'desvincular', obra_id: obraId },
      {
        onSuccess: () => void toast.success('Vínculo com o SIGA desfeito.'),
        onError: (e) => void toast.error(`Não foi possível desfazer o vínculo. ${e.message}`)
      }
    )
  }
  const sincronizar = (): void =>
    acao.mutate(
      { acao: 'sincronizar', obra_id: obraId },
      {
        onSuccess: (r) =>
          void toast.success(
            r.resumo
              ? `SIGA lido: ${contar(r.resumo.novos, 'lançamento novo', 'lançamentos novos')}, ${contar(r.resumo.alterados, 'alterado', 'alterados')}, ${contar(r.resumo.removidos, 'removido', 'removidos')}.`
              : 'SIGA lido.'
          ),
        onError: (e) => void toast.error(`Não foi possível ler o SIGA. ${e.message}`)
      }
    )

  return (
    <Secao titulo="Projeto do SIGA">
      {vinculo && !escolhendo ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-lg font-semibold text-text">
                {vinculo.externo_projeto_codigo ?? `Projeto ${vinculo.externo_projeto_id}`}
              </p>
              <Badge variant="success">Vinculada</Badge>
            </div>
            <p className="mt-0.5 max-w-[75ch] text-sm text-text-muted">
              {vinculo.data_corte
                ? `Traz os lançamentos a partir de ${dia(vinculo.data_corte)}.`
                : 'Traz todos os lançamentos do projeto.'}
            </p>
            <p
              className={cn(
                'mt-0.5 max-w-[75ch] text-sm',
                vinculo.ultimo_sync_ok === false ? 'text-danger' : 'text-text-muted'
              )}
              data-testid="siga-ultima-sync"
            >
              {vinculo.ultimo_sync_em
                ? vinculo.ultimo_sync_ok === false
                  ? `A leitura de ${dataHora(vinculo.ultimo_sync_em)} falhou: ${vinculo.ultimo_sync_erro ?? 'sem mensagem do servidor'}`
                  : `Lido em ${dataHora(vinculo.ultimo_sync_em)}: ${resumoSync(vinculo)}.`
                : 'Ainda não foi lido. A leitura automática roda a cada 10 minutos.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={acao.isPending} onClick={sincronizar}>
              <RefreshCw size={12} className={cn(fazendo === 'sincronizar' && 'animate-spin')} />
              {fazendo === 'sincronizar' ? 'Lendo o SIGA…' : 'Atualizar agora'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={acao.isPending}
              onClick={() => {
                setProjeto(String(vinculo.externo_projeto_id))
                setCorte(vinculo.data_corte ?? '')
                setEscolhendo(true)
              }}
            >
              Trocar projeto
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-danger hover:text-danger"
              disabled={acao.isPending}
              onClick={() => void desvincular()}
            >
              <Unlink size={12} /> Desfazer o vínculo
            </Button>
          </div>
        </div>
      ) : projetos.isLoading ? (
        <Carregando texto="Lendo os projetos do SIGA…" />
      ) : projetos.error ? (
        <ErroConsulta
          erro={projetos.error}
          oQue="os projetos do SIGA"
          aoTentar={() => void projetos.refetch()}
          compacto
        />
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <Campo
            rotulo="Projeto"
            obrigatorio
            erro={tentou && !projeto ? 'Escolha o projeto do SIGA.' : null}
            className="min-w-[280px] flex-1"
          >
            <Select value={projeto} onChange={(e) => setProjeto(e.target.value)}>
              <option value="">Escolha o projeto</option>
              {(projetos.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo}
                  {p.obras ? ` · ${p.obras}` : ''}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo
            rotulo="Trazer a partir de"
            dica="Em branco, traz todos os lançamentos do projeto."
          >
            <Input type="date" value={corte} onChange={(e) => setCorte(e.target.value)} />
          </Campo>
          <div className="flex items-center gap-2 pb-0.5">
            <Button disabled={acao.isPending} onClick={() => void vincular()}>
              <Link2 size={13} /> {fazendo === 'vincular' ? 'Vinculando…' : 'Vincular'}
            </Button>
            {escolhendo ? (
              <Button
                variant="ghost"
                onClick={() => setEscolhendo(false)}
                disabled={acao.isPending}
              >
                Cancelar
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </Secao>
  )
}

interface LinhaDePara {
  externo: CadastroSiga
  /** o vínculo geral (em serviço, o que vale nos locais sem regra própria) */
  atual: DeParaSiga | null
  /** serviço: as regras por local, pelo código do trecho no SIGA */
  regras: Map<number, DeParaSiga>
}

/** Lançamentos do serviço que não caem em regra de local (os que o vínculo geral recebe). */
function semRegra(l: LinhaDePara): number {
  const comRegra = (l.externo.locais ?? [])
    .filter((x) => l.regras.has(x.id))
    .reduce((s, x) => s + x.lancamentos, 0)
  return Math.max(0, l.externo.lancamentos - comRegra)
}

/** Os trechos do SIGA de um serviço: os que têm lançamento e os que têm regra (mesmo sem lançamento agora). */
function locaisDoServico(l: LinhaDePara): Array<{ id: number; lancamentos: number }> {
  const lista = [...(l.externo.locais ?? [])]
  for (const id of l.regras.keys())
    if (!lista.some((x) => x.id === id)) lista.push({ id, lancamentos: 0 })
  return lista
}

/** Os cadastros do SIGA usados pelo projeto e o registro do InfraWork ligado a cada um. */
function DePara({ obraId }: { obraId: string }): ReactNode {
  const [aba, setAba] = useState<TipoDePara>('servico')
  // serviços abertos por local (os que já têm regra ficam sempre abertos)
  const [abertos, setAbertos] = useState<Set<number>>(() => new Set())
  const cadastros = useCadastrosSiga(obraId, true)
  const dePara = useDeParaSiga(obraId)
  const internos = useInternosDaObra(obraId)
  const acao = useVinculoSigaAcao()
  const info = ABAS.find((a) => a.tipo === aba)!

  const porAba = useMemo(() => {
    const out = {} as Record<TipoDePara, LinhaDePara[]>
    for (const a of ABAS) {
      const doTipo = (dePara.data ?? []).filter((d) => d.tipo === a.tipo)
      const gravados = new Map(
        doTipo.filter((d) => d.externo_local_id == null).map((d) => [d.externo_id, d])
      )
      const regras = new Map<number, Map<number, DeParaSiga>>()
      for (const d of doTipo) {
        if (d.externo_local_id == null) continue
        const doServico = regras.get(d.externo_id) ?? new Map<number, DeParaSiga>()
        doServico.set(d.externo_local_id, d)
        regras.set(d.externo_id, doServico)
      }
      out[a.tipo] = (cadastros.data?.[a.lista] ?? []).map((externo) => ({
        externo,
        atual: gravados.get(externo.id) ?? null,
        regras: regras.get(externo.id) ?? new Map<number, DeParaSiga>()
      }))
    }
    return out
  }, [cadastros.data, dePara.data])
  const faltam = (tipo: TipoDePara): number =>
    (porAba[tipo] ?? []).filter(
      (l) => semRegra(l) > 0 && !l.atual?.interno_id && !l.atual?.ignorado && !l.externo.carreteiro
    ).length

  if (cadastros.isLoading || dePara.isLoading || internos.isLoading)
    return (
      <Secao titulo="Cadastros">
        <Carregando texto="Lendo os cadastros do projeto no SIGA…" />
      </Secao>
    )
  const erro = cadastros.error ?? dePara.error ?? internos.error
  if (erro || !cadastros.data || !internos.data)
    return (
      <Secao titulo="Cadastros">
        <ErroConsulta
          erro={erro}
          oQue="os cadastros do SIGA"
          aoTentar={() => {
            void cadastros.refetch()
            void dePara.refetch()
            void internos.refetch()
          }}
          compacto
        />
      </Secao>
    )

  const gravar = (linhas: Array<Record<string, unknown>>, ok: string): void =>
    acao.mutate(
      { acao: 'de_para', obra_id: obraId, linhas },
      {
        onSuccess: (r) => {
          toast.success(ok)
          // a unidade do serviço no SIGA que não é a da medida escolhida: o banco grava e avisa
          for (const aviso of r.avisos ?? []) toast.warning(aviso)
        },
        onError: (e) => void toast.error(`Não foi possível gravar o vínculo. ${e.message}`)
      }
    )
  const linhaDe = (
    l: LinhaDePara,
    mudanca: Record<string, unknown>,
    extra: Record<string, unknown> = {}
  ): Record<string, unknown> => ({
    tipo: aba,
    externo_id: l.externo.id,
    externo_nome: l.externo.nome,
    externo_unidade: l.externo.unidade ?? null,
    interno_id: l.atual?.interno_id ?? null,
    fator_conversao: l.atual?.fator_conversao ?? 1,
    ...(aba === 'servico' ? { medida: l.atual?.medida ?? 'quantidade' } : {}),
    principal: l.atual?.principal ?? true,
    ignorado: l.atual?.ignorado ?? false,
    ...(aba === 'equipe' && l.externo.encarregado_id
      ? { dados: { encarregado_id: l.externo.encarregado_id } }
      : {}),
    ...mudanca,
    ...extra
  })
  // a regra do serviço num trecho do SIGA: sem lançamento próprio de equipe ou de encarregado, só serviço
  const regraDe = (
    l: LinhaDePara,
    local: number,
    nomeLocal: string,
    mudanca: Record<string, unknown>
  ): Record<string, unknown> => {
    const regra = l.regras.get(local) ?? null
    return {
      tipo: 'servico',
      externo_id: l.externo.id,
      externo_nome: l.externo.nome,
      externo_unidade: l.externo.unidade ?? null,
      externo_local_id: local,
      externo_local_nome: nomeLocal,
      interno_id: regra?.interno_id ?? null,
      fator_conversao: regra?.fator_conversao ?? l.atual?.fator_conversao ?? 1,
      medida: regra?.medida ?? 'quantidade',
      // o vínculo geral segue sendo o de gravação do serviço daqui que ele também recebe
      principal: regra?.principal ?? false,
      ignorado: regra?.ignorado ?? false,
      ...mudanca
    }
  }
  // equipes e encarregados do SIGA que ainda não existem aqui: cria todos de uma vez, já vinculados
  const trazer = (): void => {
    const novas = (tipo: TipoDePara, lista: keyof ListasSiga): Array<Record<string, unknown>> =>
      (porAba[tipo] ?? [])
        .filter((l) => !l.atual?.interno_id)
        .map((l) => ({
          tipo,
          externo_id: l.externo.id,
          externo_nome: l.externo.nome,
          criar: true,
          principal: true,
          ...(lista === 'equipes' && l.externo.encarregado_id
            ? { dados: { encarregado_id: l.externo.encarregado_id } }
            : {})
        }))
    const linhas = [...novas('encarregado', 'encarregados'), ...novas('equipe', 'equipes')]
    if (linhas.length === 0) {
      toast.info('Todas as equipes e encarregados do SIGA já estão vinculados.')
      return
    }
    gravar(linhas, 'Equipes e encarregados do SIGA trazidos e vinculados.')
  }
  const linhas = porAba[aba] ?? []
  const opcoes = internos.data[aba]
  const nomesLocais = new Map(cadastros.data.locais.map((x) => [x.id, x.nome]))
  // a medida que vai ao SIGA só fica se o serviço novo também a der
  const medidaQueFica = (destino: string, atual: MedidaSiga | undefined): MedidaSiga =>
    destino &&
    destino !== '__fora' &&
    medidasDaForma(opcoes.find((o) => o.id === destino)?.modoMedicao).includes(
      atual ?? 'quantidade'
    )
      ? (atual ?? 'quantidade')
      : 'quantidade'
  const totalFaltam = ABAS.reduce((s, a) => s + faltam(a.tipo), 0)

  return (
    <Secao
      titulo="Cadastros"
      nota={
        totalFaltam > 0
          ? `${contar(totalFaltam, 'cadastro com lançamento está sem vínculo', 'cadastros com lançamento estão sem vínculo')}.`
          : 'Tudo que tem lançamento está vinculado.'
      }
      acoes={
        <Button
          size="sm"
          variant="secondary"
          disabled={acao.isPending}
          onClick={trazer}
          title="Cria no InfraWork as equipes e os encarregados do SIGA que ainda não existem, já vinculados"
        >
          <UsersRound size={12} /> Trazer equipes e encarregados do SIGA
        </Button>
      }
    >
      <Segmentado<TipoDePara>
        rotulo="Tipo de cadastro"
        valor={aba}
        aoMudar={setAba}
        tamanho="sm"
        opcoes={ABAS.map((a) => ({
          valor: a.tipo,
          rotulo: faltam(a.tipo) > 0 ? `${a.rotulo} (${faltam(a.tipo)})` : a.rotulo,
          titulo:
            faltam(a.tipo) > 0
              ? `${contar(faltam(a.tipo), 'sem vínculo', 'sem vínculo')}`
              : undefined
        }))}
      />
      {linhas.length === 0 ? (
        <Vazio className="mt-3">O projeto não tem {info.rotulo.toLowerCase()} no SIGA.</Vazio>
      ) : (
        <div className="mt-3 overflow-x-auto rounded border border-border">
          <table
            className={cn('w-full text-sm', aba === 'servico' ? 'min-w-[900px]' : 'min-w-[720px]')}
            data-testid={`siga-de-para-${aba}`}
          >
            <thead>
              <tr className={CABECALHO}>
                <th className="min-w-[230px] px-4 py-2 text-left font-semibold">No SIGA</th>
                <th className="px-2 py-2 text-right font-semibold">Lançamentos</th>
                <th className="w-[38%] px-2 py-2 text-left font-semibold">{info.destino}</th>
                {aba === 'servico' ? (
                  <th
                    className="px-2 py-2 text-right font-semibold"
                    title="Quantidade no InfraWork = quantidade do SIGA × fator"
                  >
                    Fator
                  </th>
                ) : null}
                {aba === 'servico' ? (
                  <th
                    className="px-2 py-2 text-left font-semibold"
                    title="Em serviço com forma de medir: o número que vai ao SIGA (a quantidade ÷ fator, ou a extensão, a área ou o volume do lançamento)"
                  >
                    O que vai ao SIGA
                  </th>
                ) : null}
                <th className="px-4 py-2 text-left font-semibold">Situação</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => {
                const nome = `${l.externo.nome}${l.externo.unidade ? ` (${l.externo.unidade})` : ''}`
                const ligado = !!l.atual?.interno_id
                // serviço do carreteiro: as viagens só viram produção se o serviço daqui for lançado por viagens
                const porViagens =
                  ligado && opcoes.some((o) => o.id === l.atual?.interno_id && o.porViagens)
                // serviço lançado em trechos do SIGA: pode ter um vínculo por local
                const temLocais =
                  aba === 'servico' && !l.externo.carreteiro && locaisDoServico(l).length > 0
                const porLocal = temLocais && (l.regras.size > 0 || abertos.has(l.externo.id))
                return (
                  <Fragment key={l.externo.id}>
                    <tr className="border-b border-border last:border-b-0">
                      <td className="px-4 py-2">
                        <span className="font-medium text-text">{nome}</span>
                        {l.externo.carreteiro ? (
                          <Badge
                            variant="outline"
                            className="ml-2 align-middle"
                            title="Serviço do Carreteiro: o número ao lado conta viagens. Ligado a um serviço do orçamento lançado por viagens, as viagens viram produção."
                          >
                            Carreteiro
                          </Badge>
                        ) : null}
                        {l.externo.encarregado ? (
                          <span className="block text-xs text-text-muted">
                            Encarregado: {l.externo.encarregado}
                          </span>
                        ) : null}
                        {l.regras.size > 0 ? (
                          <span className="block text-xs text-text-muted">
                            Vínculo geral: locais sem regra e lançamento sem local.
                          </span>
                        ) : temLocais ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="-ml-2.5 mt-0.5"
                            aria-expanded={porLocal}
                            onClick={() =>
                              setAbertos((atual) => {
                                const novo = new Set(atual)
                                if (novo.has(l.externo.id)) novo.delete(l.externo.id)
                                else novo.add(l.externo.id)
                                return novo
                              })
                            }
                            title="Quando o mesmo serviço do SIGA vai para serviços diferentes do orçamento conforme o local do lançamento"
                          >
                            {porLocal ? <ChevronDown size={12} /> : <ChevronRight size={12} />}{' '}
                            Vincular por local
                          </Button>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right tabular text-text-muted">
                        {l.externo.lancamentos > 0
                          ? l.externo.lancamentos.toLocaleString('pt-BR')
                          : '—'}
                      </td>
                      <td className="px-2 py-1.5">
                        <Select
                          aria-label={`${info.destino} de ${l.externo.nome}`}
                          value={l.atual?.ignorado ? '__fora' : (l.atual?.interno_id ?? '')}
                          disabled={acao.isPending}
                          title={acao.isPending ? 'Gravando…' : undefined}
                          onChange={(e) => {
                            const v = e.target.value
                            const medida = medidaQueFica(v, l.atual?.medida)
                            gravar(
                              [
                                linhaDe(
                                  l,
                                  v === '__fora'
                                    ? { interno_id: null, ignorado: true }
                                    : { interno_id: v || null, ignorado: false },
                                  aba === 'servico'
                                    ? { medida: v === '__fora' ? 'quantidade' : medida }
                                    : {}
                                )
                              ],
                              v === '__fora'
                                ? `${l.externo.nome} fica fora do orçamento.`
                                : v
                                  ? `${l.externo.nome} vinculado.`
                                  : `Vínculo de ${l.externo.nome} desfeito.`
                            )
                          }}
                          className="h-8 w-full"
                        >
                          <option value="">Sem vínculo</option>
                          {opcoes.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.nome}
                            </option>
                          ))}
                          {aba === 'servico' ? (
                            <option value="__fora">Fora do orçamento (não é pendência)</option>
                          ) : null}
                        </Select>
                      </td>
                      {aba === 'servico' ? (
                        <td className="px-2 py-1.5 text-right">
                          <Fator
                            key={`${l.externo.id}:${l.atual?.fator_conversao ?? 1}`}
                            nome={l.externo.nome}
                            valor={l.atual?.fator_conversao ?? 1}
                            desabilitado={!ligado || acao.isPending}
                            aoMudar={(f) =>
                              gravar(
                                [linhaDe(l, { fator_conversao: f })],
                                `Fator de ${l.externo.nome} alterado.`
                              )
                            }
                          />
                        </td>
                      ) : null}
                      {aba === 'servico' ? (
                        <td className="px-2 py-1.5">
                          <MedidaDoSiga
                            nome={l.externo.nome}
                            unidadeNoSiga={l.externo.unidade ?? l.atual?.externo_unidade ?? null}
                            servico={
                              ligado && !l.atual?.ignorado
                                ? (opcoes.find((o) => o.id === l.atual?.interno_id) ?? null)
                                : null
                            }
                            valor={l.atual?.medida ?? 'quantidade'}
                            gravando={acao.isPending}
                            aoMudar={(medida) =>
                              gravar(
                                [linhaDe(l, { medida })],
                                `${l.externo.nome}: vai ao SIGA ${MEDIDAS_SIGA.find((m) => m.valor === medida)!.rotulo.toLowerCase()}.`
                              )
                            }
                          />
                        </td>
                      ) : null}
                      <td className="whitespace-nowrap px-4 py-2">
                        {l.atual?.ignorado ? (
                          <Badge variant="outline">Fora do orçamento</Badge>
                        ) : l.externo.carreteiro && ligado ? (
                          porViagens ? (
                            <Badge variant="success">Vira produção</Badge>
                          ) : (
                            <Badge
                              variant="warn"
                              title="Para as viagens virarem produção, marque o serviço do orçamento como lançado por viagens em Planejamento › Parametrização."
                            >
                              Não vira produção
                            </Badge>
                          )
                        ) : l.externo.carreteiro ? (
                          <span className="text-text-muted">Só no SIGA</span>
                        ) : ligado ? (
                          <Badge variant="success">Vinculado</Badge>
                        ) : semRegra(l) > 0 ? (
                          <Badge variant="warn">Sem vínculo</Badge>
                        ) : l.regras.size > 0 ? (
                          <span className="text-text-muted">Por local</span>
                        ) : (
                          <span className="text-text-muted">Sem uso</span>
                        )}
                      </td>
                    </tr>
                    {porLocal
                      ? locaisDoServico(l).map((x) => {
                          const regra = l.regras.get(x.id) ?? null
                          const nomeLocal =
                            nomesLocais.get(x.id) ?? regra?.externo_local_nome ?? `Trecho ${x.id}`
                          const rotulo = `${l.externo.nome} no local ${nomeLocal}`
                          const ligadoAqui = !!regra?.interno_id && !regra.ignorado
                          return (
                            <tr
                              key={`${l.externo.id}@${x.id}`}
                              className="border-b border-border bg-bg-elevated/40 last:border-b-0"
                              data-testid="siga-de-para-local"
                            >
                              <td className="py-1.5 pl-8 pr-4">
                                <span className="inline-flex items-start gap-1.5 text-text">
                                  <CornerDownRight
                                    size={12}
                                    aria-hidden
                                    className="mt-1 shrink-0 text-text-muted"
                                  />
                                  <span>
                                    <span className="sr-only">no local </span>
                                    {nomeLocal}
                                  </span>
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5 text-right tabular text-text-muted">
                                {x.lancamentos > 0 ? x.lancamentos.toLocaleString('pt-BR') : '—'}
                              </td>
                              <td className="px-2 py-1.5">
                                <Select
                                  aria-label={`${info.destino} de ${rotulo}`}
                                  value={regra?.ignorado ? '__fora' : (regra?.interno_id ?? '')}
                                  disabled={acao.isPending}
                                  title={acao.isPending ? 'Gravando…' : undefined}
                                  onChange={(e) => {
                                    const v = e.target.value
                                    if (!v) {
                                      if (regra)
                                        gravar(
                                          [
                                            {
                                              tipo: 'servico',
                                              externo_id: l.externo.id,
                                              externo_local_id: x.id,
                                              remover: true
                                            }
                                          ],
                                          `${rotulo}: segue o vínculo geral.`
                                        )
                                      return
                                    }
                                    gravar(
                                      [
                                        regraDe(
                                          l,
                                          x.id,
                                          nomeLocal,
                                          v === '__fora'
                                            ? {
                                                interno_id: null,
                                                ignorado: true,
                                                medida: 'quantidade'
                                              }
                                            : {
                                                interno_id: v,
                                                ignorado: false,
                                                medida: medidaQueFica(v, regra?.medida)
                                              }
                                        )
                                      ],
                                      v === '__fora'
                                        ? `${rotulo} fica fora do orçamento.`
                                        : `${rotulo} vinculado.`
                                    )
                                  }}
                                  className="h-8 w-full"
                                >
                                  <option value="">Como o vínculo geral</option>
                                  {opcoes.map((o) => (
                                    <option key={o.id} value={o.id}>
                                      {o.nome}
                                    </option>
                                  ))}
                                  <option value="__fora">
                                    Fora do orçamento (não é pendência)
                                  </option>
                                </Select>
                              </td>
                              <td className="px-2 py-1.5 text-right">
                                <Fator
                                  key={`${l.externo.id}@${x.id}:${regra?.fator_conversao ?? 1}`}
                                  nome={rotulo}
                                  valor={regra?.fator_conversao ?? 1}
                                  desabilitado={!ligadoAqui || acao.isPending}
                                  aoMudar={(f) =>
                                    gravar(
                                      [regraDe(l, x.id, nomeLocal, { fator_conversao: f })],
                                      `Fator de ${rotulo} alterado.`
                                    )
                                  }
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <MedidaDoSiga
                                  nome={rotulo}
                                  unidadeNoSiga={
                                    l.externo.unidade ?? regra?.externo_unidade ?? null
                                  }
                                  servico={
                                    ligadoAqui
                                      ? (opcoes.find((o) => o.id === regra?.interno_id) ?? null)
                                      : null
                                  }
                                  valor={regra?.medida ?? 'quantidade'}
                                  gravando={acao.isPending}
                                  aoMudar={(medida) =>
                                    gravar(
                                      [regraDe(l, x.id, nomeLocal, { medida })],
                                      `${rotulo}: vai ao SIGA ${MEDIDAS_SIGA.find((m) => m.valor === medida)!.rotulo.toLowerCase()}.`
                                    )
                                  }
                                />
                              </td>
                              <td className="whitespace-nowrap px-4 py-1.5">
                                {regra?.ignorado ? (
                                  <Badge variant="outline">Fora do orçamento</Badge>
                                ) : ligadoAqui ? (
                                  <Badge variant="success">Vinculado</Badge>
                                ) : (
                                  <span className="text-text-muted">Segue o geral</span>
                                )}
                              </td>
                            </tr>
                          )
                        })
                      : null}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Secao>
  )
}

/**
 * O número que vai ao SIGA de um serviço com forma de medir: a quantidade (÷ fator, como sempre) ou a extensão, a área
 * ou o volume do lançamento, conforme o que a forma de medir dá. Avisa quando a unidade do serviço no SIGA não é a da
 * medida escolhida. Serviço sem forma de medir leva a quantidade, sem escolha.
 */
function MedidaDoSiga({
  nome,
  unidadeNoSiga,
  servico,
  valor,
  gravando,
  aoMudar
}: {
  nome: string
  unidadeNoSiga: string | null
  servico: OpcaoInterna | null
  valor: MedidaSiga
  gravando: boolean
  aoMudar: (medida: MedidaSiga) => void
}): ReactNode {
  if (!servico) return <span className="text-text-muted">—</span>
  const medidas = medidasDaForma(servico.modoMedicao)
  if (medidas.length < 2) return <span className="text-text-muted">Quantidade</span>
  const aviso = avisoDeUnidade(valor, unidadeNoSiga)
  return (
    <div className="min-w-[150px]">
      <Select
        aria-label={`O que vai ao SIGA de ${nome}`}
        value={medidas.includes(valor) ? valor : 'quantidade'}
        disabled={gravando}
        title={gravando ? 'Gravando…' : undefined}
        onChange={(e) => aoMudar(e.target.value as MedidaSiga)}
        className="h-8 w-full"
      >
        {MEDIDAS_SIGA.filter((m) => medidas.includes(m.valor)).map((m) => (
          <option key={m.valor} value={m.valor}>
            {m.rotulo}
          </option>
        ))}
      </Select>
      {aviso ? (
        <p className="mt-1 max-w-[220px] text-2xs text-warn" data-testid="siga-medida-aviso">
          {aviso}
        </p>
      ) : null}
    </div>
  )
}

/** Fator de conversão do serviço: grava ao sair do campo, se mudou. */
function Fator({
  nome,
  valor,
  desabilitado,
  aoMudar
}: {
  nome: string
  valor: number
  desabilitado: boolean
  aoMudar: (fator: number) => void
}): ReactNode {
  const [texto, setTexto] = useState(numeroParaCampo(valor, 6))
  return (
    <InputMascara
      mascara="decimal"
      casas={6}
      aria-label={`Fator de conversão de ${nome}`}
      value={texto}
      disabled={desabilitado}
      title={desabilitado ? 'Vincule o serviço para informar o fator' : undefined}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => {
        const n = parseNumero(texto)
        if (n == null || n <= 0) {
          setTexto(numeroParaCampo(valor, 6))
          return
        }
        if (Math.abs(n - valor) > 1e-9) aoMudar(n)
      }}
      className="h-8 w-28 text-right"
    />
  )
}
