import { useMemo, useRef, useState } from 'react'
import { Button } from '@/core/ui/Button'
import type { CatEixo, OutProducao } from '@/core/db/entities'
import { Escolha } from '@/features/producao/MedidaFields'
import { rascunhoDoRegistro, type QuemLanca } from '@/features/producao/producaoRepo'
import type { ApontamentoDraft } from '@/features/producao/producaoStore'
import { ServicoFormSheet, type SugestaoDoLancamento } from '@/features/producao/ServicoFormSheet'
import { formatBR, hojeLocal, ontemLocal } from '@/lib/datas'
import { rotuloDoEquipamento } from '@/lib/frentes'
import type { LadoChave, LocalDto, ServicoDto } from '@/types/dtos'
import { FolhaDaTarefa } from './FolhaDaTarefa'
import { procurarRepetido, quemLanca, type EquipeDaTarefa } from './lancar'

const CHAVE_ULTIMO_EQUIPAMENTO = 'infrawork-campo:ultimo-equipamento:'

function ultimoEquipamento(equipeId: string | null): string | null {
  try {
    return equipeId ? localStorage.getItem(CHAVE_ULTIMO_EQUIPAMENTO + equipeId) : null
  } catch {
    return null
  }
}

/** "hoje às 07:35", ou "em 11/12 às 16:20" quando foi gravado em outro dia. */
function quandoFoiLancado(capturedAt: string): string {
  const d = new Date(capturedAt)
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const dia = hojeLocal(d)
  return dia === hojeLocal() ? `hoje às ${hora}` : `em ${formatBR(dia).slice(0, 5)} às ${hora}`
}

/**
 * O formulário do serviço na obra montada pelo organograma, aberto por cima da tela (a tarefa, ou a produção sem
 * tarefa): o serviço e a equipe já vêm escolhidos; em cima, o dia (hoje, a não ser que a pessoa diga ontem) e, na
 * equipe que lança por equipamento, o trator. Salvar grava direto na fila (`gravar`) e fecha a folha. Se o mesmo
 * lançamento já foi feito no dia, pergunta antes de gravar de novo. O lançamento reaberto pode ser excluído.
 */
export function FolhaDeLancamento({
  servico,
  inicial,
  equipe,
  locais,
  eixos,
  sugestao,
  ladosPermitidos,
  ladosFeitos,
  rotuloSalvar,
  gravar,
  excluir,
  onSalvo,
  onFechar,
}: {
  servico: ServicoDto
  /** o lançamento ainda não enviado, reaberto para corrigir */
  inicial: OutProducao | null
  equipe: EquipeDaTarefa
  locais: LocalDto[]
  eixos: CatEixo[]
  /** o que o lançamento novo já traz preenchido (o local, o km e o lado da tarefa) */
  sugestao?: SugestaoDoLancamento | null
  ladosPermitidos?: readonly LadoChave[] | null
  ladosFeitos?: readonly LadoChave[] | null
  rotuloSalvar: string
  /** grava na fila e devolve os ids dos lançamentos */
  gravar: (quem: QuemLanca, drafts: ApontamentoDraft[]) => Promise<string[]>
  excluir?: (producaoId: string) => Promise<void>
  onSalvo: (ids: string[]) => void
  onFechar: () => void
}) {
  const hoje = hojeLocal()
  const ontem = ontemLocal()
  const [dia, setDia] = useState(inicial?.dt ?? hoje)
  const equipamentos = equipe.equipamentos
  const [equipamentoId, setEquipamentoId] = useState<string | null>(() => {
    const ids = new Set(equipamentos.map((e) => e.id))
    const candidato =
      inicial?.equipamentoId ?? (equipamentos.length === 1 ? equipamentos[0]!.id : ultimoEquipamento(equipe.quem.equipeId))
    return candidato && ids.has(candidato) ? candidato : null
  })
  const [erro, setErro] = useState<string | null>(null)
  const [erroEquipamento, setErroEquipamento] = useState<string | null>(null)
  // o mesmo lançamento já existe no dia: a folha pergunta antes de gravar de novo
  const [repetido, setRepetido] = useState<{ drafts: ApontamentoDraft[]; quando: string } | null>(null)
  const salvando = useRef(false)
  // o rascunho do lançamento reaberto é montado uma vez (a folha guarda o que a pessoa mexe)
  const rascunho = useMemo(() => (inicial ? rascunhoDoRegistro(inicial, servico) : null), [inicial, servico])
  // a sugestão vale para a folha que abriu
  const [sugestaoDaFolha] = useState(sugestao ?? null)
  const dias = [
    { valor: hoje, nome: 'Hoje' },
    { valor: ontem, nome: `Ontem (${formatBR(ontem).slice(0, 5)})` },
    ...(dia !== hoje && dia !== ontem ? [{ valor: dia, nome: formatBR(dia) }] : []),
  ]
  const soTratores = equipamentos.length > 0 && equipamentos.every((e) => e.tipo === 'trator')

  async function salvar(drafts: ApontamentoDraft[], deNovo = false) {
    if (salvando.current) return
    setErro(null)
    const equipamento = equipamentos.find((e) => e.id === equipamentoId) ?? null
    if (equipamentos.length > 0 && !equipamento) {
      setErroEquipamento(soTratores ? 'Escolha o trator.' : 'Escolha o equipamento.')
      return
    }
    salvando.current = true
    try {
      const quem = quemLanca(equipe, dia, equipamento)
      if (!deNovo) {
        const existente = await procurarRepetido(quem, drafts)
        if (existente) {
          setRepetido({ drafts, quando: quandoFoiLancado(existente.capturedAt) })
          return
        }
      }
      const ids = await gravar(quem, drafts)
      if (equipamento && equipe.quem.equipeId) {
        try {
          localStorage.setItem(CHAVE_ULTIMO_EQUIPAMENTO + equipe.quem.equipeId, equipamento.id)
        } catch {
          /* sem espaço: só não lembra o trator */
        }
      }
      setRepetido(null)
      onSalvo(ids)
    } catch (e) {
      setRepetido(null)
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.')
    } finally {
      salvando.current = false
    }
  }

  async function apagar() {
    if (!inicial || !excluir || !window.confirm('Excluir este lançamento?')) return
    try {
      await excluir(inicial.id)
      onFechar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'O lançamento não pôde ser excluído.')
    }
  }

  return (
    <>
      <ServicoFormSheet
        servico={servico}
        locais={locais}
        initial={rascunho}
        frente={equipe.frente}
        eixos={eixos}
        sugestao={sugestaoDaFolha}
        rotuloSalvar={rotuloSalvar}
        onExcluir={inicial && excluir ? () => void apagar() : undefined}
        ladosPermitidos={ladosPermitidos}
        ladosFeitos={ladosFeitos}
        onSave={(drafts) => void salvar(drafts)}
        onDismiss={onFechar}
        topo={
          <>
            {inicial?.syncStatus === 'REJEITADA' && (
              <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
                O servidor recusou: {inicial.failureReason ?? 'sem o motivo'}. Corrija e salve de novo.
              </p>
            )}
            {erro && (
              <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
                {erro}
              </p>
            )}
            <Escolha rotulo="Dia" opcoes={dias} valor={dia} onChange={setDia} />
            {equipamentos.length > 1 && (
              <Escolha
                rotulo={soTratores ? 'Trator *' : 'Equipamento *'}
                opcoes={equipamentos.map((e) => ({ valor: e.id, nome: rotuloDoEquipamento(e) }))}
                valor={equipamentoId}
                onChange={(v) => {
                  setEquipamentoId(v)
                  setErroEquipamento(null)
                }}
                erro={erroEquipamento}
              />
            )}
          </>
        }
      />
      {repetido && (
        <FolhaDaTarefa titulo="Lançar de novo?" onDismiss={() => setRepetido(null)} testId="lancamento-repetido">
          <p className="text-base text-on-surface" data-testid="aviso-de-repetido">
            Este lançamento já foi feito {repetido.quando}.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => setRepetido(null)} data-testid="nao-lancar-de-novo">
              Não
            </Button>
            <Button
              size="lg"
              variant="outline"
              onClick={() => void salvar(repetido.drafts, true)}
              data-testid="lancar-de-novo"
            >
              Lançar de novo
            </Button>
          </div>
        </FolhaDaTarefa>
      )}
    </>
  )
}
