import { useState } from 'react'
import {
  erroPosicaoFora,
  erroPosicaoVazia,
  estacaParaMetros,
  resolverLocal,
  rotuloLocal,
} from '@/lib/estaca'
import { ladosDoLocal, modoDoServico, nomeDoLado } from '@/lib/frentes'
import {
  CAMPOS_DA_MEDIDA,
  calcularMedida,
  medidaNoEixo,
  type ResultadoMedida,
} from '@/lib/medida'
import { parseNum } from '@/lib/numero'
import type { FrenteDto, GpsPontoDto, LadoChave, LocalDto, ServicoDto } from '@/types/dtos'
import { uuidv7 } from '@/lib/uuidv7'
import type { ApontamentoDraft } from './producaoStore'

/**
 * O estado, a conta ao vivo e a validação do lançamento por medida (os campos estão em `MedidaFields.tsx`). Validar
 * devolve os lançamentos prontos: um, ou um por lado preenchido na roçada em três lados.
 */
export type ErrosMedida = Partial<
  Record<
    | 'local'
    | 'kmIni'
    | 'kmFim'
    | 'km'
    | 'lado'
    | 'faixa'
    | 'largura'
    | 'comprimento'
    | 'espessura'
    | 'qtd'
    | 'material'
    | 'larguras',
    string
  >
>

const textoNumero = (v: number | null | undefined): string => (v == null ? '' : String(v))

export function useFormularioMedida({
  servico,
  locais,
  frente,
  initial,
  base,
  kmPorLado = null,
  ladosPermitidos = null,
  ladosFeitos = null,
}: {
  servico: ServicoDto
  locais: LocalDto[]
  frente: FrenteDto | null
  initial: ApontamentoDraft | null
  base: ApontamentoDraft
  /** o km inicial sugerido em cada lado (item da programação com mais de um lado) */
  kmPorLado?: Partial<Record<LadoChave, string>> | null
  /** só estes lados são oferecidos (os da tarefa); o local que não tem nenhum deles oferece todos os seus */
  ladosPermitidos?: readonly LadoChave[] | null
  /** os lados que já têm lançamento na tarefa */
  ladosFeitos?: readonly LadoChave[] | null
}) {
  const modo = modoDoServico(servico)
  const campos = CAMPOS_DA_MEDIDA[modo]
  // o local é obrigatório quando o serviço exige, é medido no eixo ou pede o lado (o lado é do local)
  const exigeLocal = servico.exige_local || medidaNoEixo(modo) || !!servico.pede_lado
  // extensão e dimensões são medidas no eixo: só os locais com estaqueamento servem
  const elegiveis = medidaNoEixo(modo) ? locais.filter((l) => l.tipo === 'eixo') : locais
  const [localId, setLocalIdBruto] = useState<string | null>(
    base.localId ?? (elegiveis.length === 1 ? elegiveis[0]!.id : null),
  )
  const local = elegiveis.find((l) => l.id === localId) ?? null
  const [kmIni, setKmIni] = useState(base.estacaInicial)
  const [kmFim, setKmFim] = useState(base.estacaFinal)
  const [gpsIni, setGpsIni] = useState<GpsPontoDto | null>(base.gps?.inicio ?? null)
  const [gpsFim, setGpsFim] = useState<GpsPontoDto | null>(base.gps?.fim ?? null)
  const [lado, setLado] = useState<LadoChave | null>(base.lado ?? null)
  const [faixa, setFaixa] = useState<string | null>(base.faixa ?? null)
  const [largura, setLargura] = useState(textoNumero(base.larguraM))
  const [comprimento, setComprimento] = useState(textoNumero(base.comprimentoM))
  const [espessura, setEspessura] = useState(textoNumero(base.espessuraM))
  const [larguras, setLarguras] = useState<Partial<Record<LadoChave, string>>>({})
  const [chuva, setChuva] = useState(base.chuva ?? false)
  const [qtd, setQtd] = useState(campos.quantidade && base.qtd != null ? String(base.qtd) : '')
  const [materialQtd, setMaterialQtd] = useState(textoNumero(base.materialQtd))
  const [obs, setObs] = useState(base.obs ?? '')
  const [erros, setErros] = useState<ErrosMedida>({})
  const limpar = (...k: (keyof ErrosMedida)[]) =>
    setErros((e) => (k.some((x) => e[x]) ? { ...e, ...Object.fromEntries(k.map((x) => [x, undefined])) } : e))

  const lados = ladosOferecidos(ladosDoLocal(local), ladosPermitidos)
  // roçada manual: largura de cada lado na mesma passada (só no lançamento novo e com o local que tem lados)
  const tresLados =
    !initial && frente?.layout === 'area_tres_lados' && modo === 'extensao_largura' && lados.length > 0
  const mat = servico.controla_material ? servico.material : null

  /**
   * Escolher o lado. Com o km sugerido por lado (item da programação), o km inicial acompanha o lado enquanto ainda é o
   * sugerido para o lado anterior (o que o operador digitou ou pegou pela posição fica).
   */
  function escolherLado(novo: LadoChave) {
    const sugeridoAntes = lado ? kmPorLado?.[lado] : undefined
    const sugeridoAgora = kmPorLado?.[novo]
    if (sugeridoAgora != null && sugeridoAntes != null && kmIni === sugeridoAntes && !gpsIni) {
      setKmIni(sugeridoAgora)
      limpar('kmIni', 'km')
    }
    setLado(novo)
    limpar('lado')
  }

  /** Trocar de local apaga o que era do outro (km, lado, posição do celular). */
  function setLocalId(id: string | null) {
    if (id === localId) return
    setLocalIdBruto(id)
    setKmIni('')
    setKmFim('')
    setGpsIni(null)
    setGpsFim(null)
    const novo = elegiveis.find((l) => l.id === id)
    if (lado && !ladosOferecidos(ladosDoLocal(novo), ladosPermitidos).some((x) => x.chave === lado))
      setLado(null)
    setLarguras({})
    limpar('local', 'kmIni', 'kmFim', 'km', 'lado')
  }

  // posições (metros internos do eixo) como o banco vai gravar
  const posicoes = (() => {
    if (!local || local.tipo !== 'eixo') return { ini: null, fim: null }
    if (campos.faixa) {
      const r = resolverLocal(local, kmIni, kmFim)
      return r.ok ? { ini: r.inicioM, fim: r.fimM } : { ini: null, fim: null }
    }
    const m = kmIni.trim() ? estacaParaMetros(local, kmIni) : null
    return { ini: m == null ? null : Math.round(m * 1000) / 1000, fim: null }
  })()

  const calcular = (larguraM: number | null): ResultadoMedida =>
    calcularMedida({
      modo,
      fator: servico.medida_fator,
      posicao_inicio_m: posicoes.ini,
      posicao_fim_m: posicoes.fim,
      largura_m: larguraM,
      comprimento_m: parseNum(comprimento),
      espessura_m: parseNum(espessura),
      quantidade: parseNum(qtd),
    })

  /** Um lançamento por lado preenchido (três lados) ou o lançamento único. */
  const porLado: { lado: LadoChave | null; larguraM: number | null; r: ResultadoMedida }[] = tresLados
    ? lados
        .filter((l) => (parseNum(larguras[l.chave] ?? '') ?? 0) > 0)
        .map((l) => {
          const lm = parseNum(larguras[l.chave] ?? '')
          return { lado: l.chave, larguraM: lm, r: calcular(lm) }
        })
    : [{ lado, larguraM: campos.largura ? parseNum(largura) : null, r: calcular(campos.largura ? parseNum(largura) : null) }]

  function validar(): ApontamentoDraft[] | null {
    const e: ErrosMedida = {}
    if (exigeLocal && !local) e.local = 'Escolha o local: este serviço é medido no eixo.'
    if (local?.tipo === 'eixo') {
      if (campos.faixa) {
        const r = resolverLocal(local, kmIni, kmFim)
        if (!r.ok) {
          e.kmIni = r.campos.inicial
          e.kmFim = r.campos.final
        }
      } else if (campos.ponto) {
        if (!kmIni.trim()) e.km = erroPosicaoVazia(local)
        else if (estacaParaMetros(local, kmIni) == null) e.km = erroPosicaoFora(local)
      }
    }
    if (servico.pede_lado && local && lados.length === 0)
      e.lado = `O local ${local.nome} não tem os lados cadastrados no web.`
    else if (tresLados) {
      if (porLado.length === 0) e.larguras = 'Informe a largura de pelo menos um lado.'
    } else if (servico.pede_lado && !lado) e.lado = 'Escolha o lado.'
    if (servico.pede_faixa && !faixa) e.faixa = 'Escolha a faixa.'
    const pos = (s: string) => {
      const n = parseNum(s)
      return n != null && n > 0
    }
    if (campos.largura && !tresLados && !pos(largura)) e.largura = 'Informe a largura (maior que zero).'
    if (campos.comprimento && !pos(comprimento)) e.comprimento = 'Informe o comprimento (maior que zero).'
    if (campos.espessura && !pos(espessura)) e.espessura = 'Informe a espessura (maior que zero).'
    if (campos.quantidade) {
      const q = parseNum(qtd)
      if (q == null || q < 0) e.qtd = 'Informe a quantidade.'
    }
    const m = parseNum(materialQtd)
    if (mat && !servico.material_pela_quantidade && servico.material_obrigatorio && m == null)
      e.material = `Informe a quantidade de ${mat.nome}.`
    // tudo preenchido e a conta ainda sem número (não deveria acontecer): avisa no km
    if (!Object.values(e).some(Boolean) && porLado.some((x) => x.r.quantidade == null))
      e[campos.faixa ? 'kmFim' : 'km'] = 'Confira as medidas: a quantidade não pôde ser calculada.'
    setErros(e)
    if (Object.values(e).some(Boolean)) return null

    const gps = gpsIni || gpsFim ? { ...(gpsIni ? { inicio: gpsIni } : {}), ...(gpsFim ? { fim: gpsFim } : {}) } : null
    return porLado.map((x, i) => ({
      ...base,
      id: i === 0 ? base.id : uuidv7(),
      servico,
      qtd: x.r.quantidade,
      localId: local?.id ?? null,
      localNome: local ? rotuloLocal(local) : null,
      estacaInicial: local?.tipo === 'eixo' ? kmIni.trim() : '',
      estacaFinal: local?.tipo === 'eixo' && campos.faixa ? kmFim.trim() : '',
      posicaoInicioM: posicoes.ini,
      posicaoFimM: posicoes.fim,
      // material igual à quantidade do serviço: vai a calculada (o banco confere e grava a mesma)
      materialQtd: mat ? (servico.material_pela_quantidade ? x.r.quantidade : m) : null,
      obs: servico.habilita_obs ? obs.trim() || null : null,
      lado: x.lado,
      ladoNome: x.lado ? nomeDoLado(local, x.lado) : null,
      faixa: servico.pede_faixa ? faixa : null,
      comprimentoM: campos.comprimento ? parseNum(comprimento) : null,
      larguraM: x.larguraM,
      espessuraM: campos.espessura ? parseNum(espessura) : null,
      chuva: servico.pede_chuva ? chuva : false,
      gps,
    }))
  }

  return {
    modo,
    campos,
    exigeLocal,
    elegiveis,
    local,
    setLocalId,
    kmIni,
    setKmIni,
    kmFim,
    setKmFim,
    gpsIni,
    setGpsIni,
    gpsFim,
    setGpsFim,
    lado,
    setLado,
    escolherLado,
    lados,
    ladosFeitos: ladosFeitos ?? [],
    faixa,
    setFaixa,
    largura,
    setLargura,
    comprimento,
    setComprimento,
    espessura,
    setEspessura,
    larguras,
    setLarguras,
    tresLados,
    chuva,
    setChuva,
    qtd,
    setQtd,
    mat,
    materialQtd,
    setMaterialQtd,
    obs,
    setObs,
    erros,
    limpar,
    porLado,
    validar,
  }
}

export type FormularioMedida = ReturnType<typeof useFormularioMedida>

/** Os lados do local que a folha oferece: os da tarefa, quando o local tem algum deles; senão, todos os do local. */
export function ladosOferecidos<T extends { chave: LadoChave }>(
  doLocal: T[],
  permitidos: readonly LadoChave[] | null | undefined,
): T[] {
  if (!permitidos?.length) return doLocal
  const so = doLocal.filter((l) => permitidos.includes(l.chave))
  return so.length ? so : doLocal
}
