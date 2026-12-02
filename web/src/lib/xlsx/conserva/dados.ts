/**
 * Do banco para a planilha: a linha da view da produção (`vw_acompanhamento_producao_enriquecida`), o local
 * (`obra_trecho`) e o cadastro das frentes viram o que `exportar.ts` e `importar.ts` usam. O web e o MCP passam
 * pelo mesmo caminho.
 */
import type { ModoMedicao } from '@/lib/medida/calculo'
import type { FrenteLayout, Lado, LadoRotulos } from '@/types/conserva'
import type { LancamentoPlanilha, LocalExport } from './exportar'
import type { CadastroImportacao, LocalCadastro } from './importar'

/** As colunas da view que a planilha usa. */
export interface LinhaViewConserva {
  id: string
  data: string
  item_orcamentario_id: string | null
  servico_nome: string | null
  servico_grupo_descricao?: string | null
  qtd: number | string
  trecho_id: string | null
  posicao_inicio_m: number | string | null
  posicao_fim_m: number | string | null
  estaca_inicial?: string | null
  estaca_final?: string | null
  frente_id: string | null
  lado: Lado | null
  faixa?: string | null
  comprimento_m?: number | string | null
  largura_m?: number | string | null
  espessura_m?: number | string | null
  chuva?: boolean | null
  obs?: string | null
  equipe_id?: string | null
  equipe_display_nome?: string | null
  equipamento_apelido?: string | null
  /** toneladas do material do lançamento */
  toneladas?: number | null
}

export interface TrechoBanco {
  id: string
  nome: string
  ordem?: number | null
  tipo: 'eixo' | 'area'
  comprimento_m: number | string | null
  unidade_espaco_padrao: 'km' | 'm' | 'estaca' | 'custom'
  unidade_custom_divisor_m?: number | string | null
  marcador_valor_inicial?: number | string | null
  geometry_sentido?: 'natural' | 'invertido' | null
  lado_rotulos?: LadoRotulos | null
}

export interface FrenteBanco {
  id: string
  nome: string
  layout: FrenteLayout
  executor: 'equipe' | 'equipamento'
  ordem?: number | null
  ativa?: boolean
  contrato_id?: string | null
  servicos: { item_orcamentario_id: string; rotulo: string | null }[]
}

export interface ServicoBanco {
  id: string
  descricao: string
  unidade: string | null
  modo_medicao: ModoMedicao
  medida_fator: number
  controla_material?: boolean
  material_recurso_id?: string | null
  material_unidade?: string | null
}

const n = (v: number | string | null | undefined): number | null =>
  v == null || v === '' ? null : Number(v)

export function localDoTrecho(t: TrechoBanco): LocalExport & LocalCadastro {
  return {
    id: t.id,
    nome: t.nome,
    ordem: t.ordem ?? 0,
    tipo: t.tipo,
    comprimento_m: n(t.comprimento_m),
    unidade_espaco_padrao: t.unidade_espaco_padrao,
    unidade_custom_divisor_m: n(t.unidade_custom_divisor_m),
    marcador_valor_inicial: n(t.marcador_valor_inicial) ?? 0,
    geometry_sentido: t.geometry_sentido ?? 'natural',
    lado_rotulos: t.lado_rotulos ?? null
  }
}

/** O nome do serviço na frente: o rótulo, quando a planilha usa outro, ou a descrição. */
export function nomeNaFrente(
  frentes: readonly FrenteBanco[],
  frenteId: string | null,
  itemId: string | null,
  servicos: readonly ServicoBanco[]
): string | null {
  const f = frentes.find((x) => x.id === frenteId)
  const r = f?.servicos.find((s) => s.item_orcamentario_id === itemId)?.rotulo
  return r ?? servicos.find((s) => s.id === itemId)?.descricao ?? null
}

export function lancamentoDaView(
  l: LinhaViewConserva,
  frentes: readonly FrenteBanco[],
  servicos: readonly ServicoBanco[]
): LancamentoPlanilha {
  const servico = servicos.find((s) => s.id === l.item_orcamentario_id)
  const fator = servico?.medida_fator ?? null
  return {
    id: l.id,
    data: l.data,
    frente_id: l.frente_id,
    item_orcamentario_id: l.item_orcamentario_id,
    servico:
      nomeNaFrente(frentes, l.frente_id, l.item_orcamentario_id, servicos) ??
      l.servico_grupo_descricao ??
      l.servico_nome ??
      '',
    qtd: Number(l.qtd ?? 0),
    trecho_id: l.trecho_id,
    posicao_inicio_m: n(l.posicao_inicio_m),
    posicao_fim_m: n(l.posicao_fim_m),
    estaca_inicial: l.estaca_inicial ?? null,
    estaca_final: l.estaca_final ?? null,
    lado: l.lado,
    faixa: l.faixa ?? null,
    comprimento_m: n(l.comprimento_m),
    largura_m: n(l.largura_m),
    espessura_m: n(l.espessura_m),
    chuva: !!l.chuva,
    obs: l.obs ?? null,
    equipe: l.equipe_id ? (l.equipe_display_nome ?? null) : null,
    equipamento: l.equipamento_apelido ?? null,
    toneladas_reais: l.toneladas ?? null,
    medida_fator: fator,
    modo_medicao: servico?.modo_medicao ?? null
  }
}

/** O cadastro que a importação usa (frentes de um contrato, ou todas). */
export function cadastroDaImportacao(e: {
  frentes: readonly FrenteBanco[]
  servicos: readonly ServicoBanco[]
  trechos: readonly TrechoBanco[]
  equipes: readonly { id: string; nome: string }[]
  equipamentos: readonly {
    id: string
    apelido: string
    equipe_id?: string | null
    ativo?: boolean
  }[]
}): CadastroImportacao {
  return {
    frentes: e.frentes.map((f) => ({
      id: f.id,
      nome: f.nome,
      layout: f.layout,
      executor: f.executor,
      servicos: f.servicos.flatMap((fs) => {
        const s = e.servicos.find((x) => x.id === fs.item_orcamentario_id)
        return s
          ? [
              {
                item_orcamentario_id: s.id,
                descricao: s.descricao,
                rotulo: fs.rotulo,
                unidade: s.unidade,
                modo_medicao: s.modo_medicao,
                medida_fator: s.medida_fator,
                controla_material: s.controla_material,
                material_recurso_id: s.material_recurso_id ?? null,
                material_unidade: s.material_unidade ?? null
              }
            ]
          : []
      })
    })),
    locais: e.trechos.filter((t) => t.tipo === 'eixo').map(localDoTrecho),
    equipes: e.equipes.map((x) => ({ id: x.id, nome: x.nome })),
    equipamentos: e.equipamentos
      .filter((x) => x.ativo !== false)
      .map((x) => ({ id: x.id, apelido: x.apelido, equipe_id: x.equipe_id ?? null }))
  }
}
