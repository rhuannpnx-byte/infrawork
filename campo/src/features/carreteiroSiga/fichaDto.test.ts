import { describe, expect, it } from 'vitest'
import { SEM_CAPACIDADE_DE_CARGA } from './carreteiroRegras'
import {
  cloneViagem,
  dadosDaFicha,
  errosDaViagem,
  errosDoPadrao,
  guessNextNf,
  newViagemFromDefaults,
  normalizarEstado,
  quantidadeDaViagem,
  quantidadeTravada,
  totalValor,
  totalVolume,
  useCarreteiroSigaStore,
  type CarreteiroSigaFichaState,
  type ViagemDraft,
} from './carreteiroSigaStore'
import { montarFichaDto, montarViagemDto } from './fichaDto'
import type { ServicoCarreteiro } from './tipos'

const servico: ServicoCarreteiro = {
  id: 901,
  nome: 'Transporte de material de jazida',
  inativo: false,
  unidade: 'm³xkm',
  material: 'Cascalho',
  contratoItemId: 1001,
  contratoGarantia: 5,
  contratoPreco: 2.5,
  contratoDtInicio: '2026-01-01',
  contratoDtFinal: '2026-12-31',
  contratoItensVigentes: 1,
}

const viagem = (p: Partial<ViagemDraft> = {}): ViagemDraft => ({
  id: '0196f0c0-0000-7000-8000-000000000001',
  servico,
  localCargaId: 301,
  localCargaNome: 'Jazida — J1',
  localCargaOrigem: 'J',
  cargaHora: '07:10',
  cargaEstacaOrigem: '100',
  cargaDtFixo: 2,
  localDescargaId: 401,
  localDescargaNome: 'Pista',
  localDescargaDeposito: 'P',
  descargaHora: '07:40',
  descargaEstacaDescarga: '150',
  descargaBairro: null,
  descargaRua: null,
  descargaLargura: null,
  descargaComprimento: null,
  descargaPosicao: 'LD',
  volume: 10,
  nf: null,
  equipCargaId: null,
  equipCargaNome: null,
  ...p,
})

const ficha = (p: Partial<CarreteiroSigaFichaState> = {}): CarreteiroSigaFichaState =>
  normalizarEstado({
    id: '0196f0c0-0000-7000-8000-0000000000f1',
    obraId: 'obra-infrawork',
    obraCodigo: '6.508',
    obraSigaId: 77,
    obraSigaNome: 'Lote 1',
    tipo: 'R',
    mveId: 501,
    mvePrefixo: 'CB-01',
    mvePlaca: 'ABC1D23',
    dt: '2026-11-29',
    kmInicial: 1200,
    kmFinal: 1290,
    fichaConcreto: 'N',
    viagens: [viagem()],
    ...p,
  })

describe('montarFichaDto', () => {
  it('ficha rodoviária sem NF: o DTO do Monito, com a obra do SIGA e as chapas vazias', () => {
    const dto = montarFichaDto(ficha(), '2026-11-29T10:00:00.000Z')
    expect(dto).toEqual({
      id: '0196f0c0-0000-7000-8000-0000000000f1',
      tipo: 'R',
      mveId: 501,
      obraId: 77,
      dtMovimentacao: '2026-11-29',
      kmInicial: 1200,
      kmFinal: 1290,
      chapaEncarregado: null,
      chapaMotorista: null,
      fichaConcreto: 'N',
      capturedAt: '2026-11-29T10:00:00.000Z',
      viagens: [
        {
          id: '0196f0c0-0000-7000-8000-000000000001',
          servicoExecutadoId: 901,
          servicoExecutadoNome: 'Transporte de material de jazida',
          mveId: 501,
          localCargaId: 301,
          localCargaNome: 'Jazida — J1',
          equipamentoCargaId: null,
          cargaChapaApontador: null,
          cargaHora: '07:10',
          cargaEstacaOrigem: '100',
          cargaDtFixo: 2,
          localDescargaId: 401,
          localDescargaNome: 'Pista',
          descargaChapaApontador: null,
          descargaHora: '07:40',
          descargaEstacaDescarga: '150',
          descargaBairro: null,
          descargaRua: null,
          descargaLargura: null,
          descargaComprimento: null,
          descargaPosicao: 'LD',
          concreto: 'N',
          nf: null,
          volume: 10,
        },
      ],
    })
  })

  it('sem NF: NF, largura e comprimento não vão, mesmo que a viagem os tenha guardado', () => {
    const v = montarViagemDto(
      { tipo: 'R', fichaConcreto: 'N', mveId: 501 },
      viagem({ nf: '123', descargaLargura: 3.5, descargaComprimento: 20 }),
    )
    expect([v.nf, v.descargaLargura, v.descargaComprimento, v.concreto]).toEqual([
      null,
      null,
      null,
      'N',
    ])
  })

  it('com NF: o concreto da ficha vai em cada viagem, com NF e medidas', () => {
    const dto = montarFichaDto(
      ficha({
        fichaConcreto: 'S',
        viagens: [viagem({ nf: '00123', descargaLargura: 3.5, descargaComprimento: 20 })],
      }),
      '2026-11-29T10:00:00.000Z',
    )
    expect(dto.fichaConcreto).toBe('S')
    expect(dto.viagens[0]).toMatchObject({
      concreto: 'S',
      nf: '00123',
      descargaLargura: 3.5,
      descargaComprimento: 20,
    })
  })

  it('posição só com destino que a permite (pista no rodoviário)', () => {
    const v = montarViagemDto(
      { tipo: 'R', fichaConcreto: 'N', mveId: 501 },
      viagem({ localDescargaDeposito: 'CE', descargaPosicao: 'LD' }),
    )
    expect(v.descargaPosicao).toBeNull()
  })

  it('ficha urbana: sem estacas e sem quilometragem; bairro e rua vão; a chapa continua vazia', () => {
    const dto = montarFichaDto(
      ficha({
        tipo: 'U',
        viagens: [
          viagem({
            localDescargaDeposito: 'R',
            cargaDtFixo: 4,
            cargaEstacaOrigem: '100',
            descargaEstacaDescarga: '150',
            descargaBairro: ' Centro ',
            descargaRua: 'Rua das Acácias',
            descargaPosicao: 'PD-LE',
          }),
        ],
      }),
      '2026-11-29T10:00:00.000Z',
    )
    expect([dto.kmInicial, dto.kmFinal]).toEqual([null, null])
    expect(dto.viagens[0]).toMatchObject({
      cargaEstacaOrigem: null,
      descargaEstacaDescarga: null,
      descargaBairro: 'Centro',
      descargaRua: 'Rua das Acácias',
      descargaPosicao: 'PD-LE',
      // nas regras do SIGA o apontador urbano vazio vira '000000'; isso fica com o servidor
      cargaChapaApontador: null,
      descargaChapaApontador: null,
    })
  })

  it('textos cortados no tamanho das colunas do SIGA', () => {
    const v = montarViagemDto(
      { tipo: 'R', fichaConcreto: 'S', mveId: 501 },
      viagem({
        servico: { ...servico, nome: 'S'.repeat(90) },
        nf: '12345678901234',
        cargaHora: '07:10:00',
      }),
    )
    expect(v.servicoExecutadoNome).toHaveLength(75)
    expect(v.nf).toBe('1234567890')
    expect(v.cargaHora).toBe('07:10')
  })

  it('caminhão da frota própria: a ficha vai sem quilometragem e sem marca de "próprio" (quem decide é o SIGA)', () => {
    const dto = montarFichaDto(
      // estado como um rascunho mal formado o deixaria: próprio, mas com a quilometragem guardada
      { ...ficha(), mveId: 601, mveProprio: true, kmInicial: 1200, kmFinal: 1290 },
      '2026-11-29T10:00:00.000Z',
    )
    expect([dto.mveId, dto.kmInicial, dto.kmFinal]).toEqual([601, null, null])
    expect(dto).not.toHaveProperty('proprio')
    expect(dto).not.toHaveProperty('ficha')
    expect(dto.viagens[0]).toMatchObject({ mveId: 601, cargaEstacaOrigem: '100' })
  })

  it('ficha incompleta ou com viagem inválida não vira DTO', () => {
    expect(() => montarFichaDto(ficha({ obraSigaId: null }), 'x')).toThrow(/obra e o caminhão/)
    expect(() => montarFichaDto(ficha({ viagens: [] }), 'x')).toThrow(/não tem viagens/)
    expect(() =>
      montarFichaDto(ficha({ viagens: [viagem(), viagem({ id: 'v2', volume: 0 })] }), 'x'),
    ).toThrow('Viagem 2: Preencha o volume!')
  })
})

describe('ficha em construção', () => {
  it('próxima NF: numérica soma 1 mantendo os zeros; com letra, repete', () => {
    expect(guessNextNf('00129')).toBe('00130')
    expect(guessNextNf('999')).toBe('1000')
    expect(guessNextNf('A-12')).toBe('A-12')
    expect(guessNextNf('  ')).toBeNull()
    expect(guessNextNf(null)).toBeNull()
  })

  it('padrão do dia: aponta o que falta, sem cobrar o que é de cada viagem', () => {
    const vazia = ficha({ viagens: [] })
    expect(errosDoPadrao(vazia).map((e) => e.campo)).toEqual(['servico', 'origem', 'destino'])
    const pista = ficha({
      viagens: [],
      defaults: {
        servico,
        localCargaId: 301,
        localCargaNome: 'Jazida',
        localCargaOrigem: 'J',
        localDescargaId: 401,
        localDescargaNome: 'Pista',
        localDescargaDeposito: 'P',
        cargaEstacaOrigem: null,
        cargaDtFixo: null,
        volume: null,
        equipCargaId: null,
        equipCargaNome: null,
      },
    })
    // destino pista exige a estaca de origem; hora, quantidade e estaca de descarga são da viagem
    expect(errosDoPadrao(pista).map((e) => e.campo)).toEqual(['estacaOrigem'])
  })

  it('viagem nova herda o padrão, e da última viagem o destino, a quantidade e a NF + 1', () => {
    const base = ficha({
      fichaConcreto: 'S',
      viagens: [],
      defaults: {
        servico,
        localCargaId: 301,
        localCargaNome: 'Jazida',
        localCargaOrigem: 'J',
        localDescargaId: 401,
        localDescargaNome: 'Pista',
        localDescargaDeposito: 'P',
        cargaEstacaOrigem: '100',
        cargaDtFixo: 2,
        volume: 8,
        equipCargaId: null,
        equipCargaNome: null,
      },
    })
    const ultima = viagem({
      localDescargaId: 402,
      localDescargaNome: 'Bota-fora',
      localDescargaDeposito: 'BF',
      nf: '0041',
      volume: 12,
    })
    const nova = newViagemFromDefaults(base, ultima)
    expect(nova).toMatchObject({
      servico,
      localCargaId: 301,
      cargaEstacaOrigem: '100',
      cargaDtFixo: 2,
      localDescargaId: 402,
      localDescargaDeposito: 'BF',
      descargaEstacaDescarga: null,
      descargaPosicao: null,
      // com NF a quantidade vem do ticket
      volume: null,
      nf: '0042',
    })
    expect(nova.id).not.toBe(ultima.id)
    expect(nova.cargaHora).toMatch(/^\d{2}:\d{2}$/)
    // sem NF: repete a quantidade da última
    expect(newViagemFromDefaults({ ...base, fichaConcreto: 'N' }, ultima)).toMatchObject({
      volume: 12,
      nf: null,
    })
  })

  it('repetir última: id novo e NF + 1; o resto igual', () => {
    const origem = viagem({ nf: '7', descargaEstacaDescarga: '180' })
    const copia = cloneViagem(origem, 'S')
    expect(copia.id).not.toBe(origem.id)
    expect(copia).toMatchObject({ nf: '8', descargaEstacaDescarga: '180', volume: 10 })
    expect(cloneViagem(origem, 'N').nf).toBeNull()
  })

  it('valor estimado: quantidade × distância paga (garantia do contrato) × preço', () => {
    // DT calculado = |150 − 100| × 0,02 + 2 = 3 km; a garantia paga 5 km; 10 × 5 × 2,5 = 125
    expect(totalValor(ficha())).toBe(125)
    expect(
      totalValor(ficha({ viagens: [viagem({ servico: { ...servico, contratoPreco: null } })] })),
    ).toBeNull()
  })

  it('estado gravado sem os campos novos abre com eles vazios, e viagem sem serviço sai', () => {
    const s = normalizarEstado({
      id: 'f',
      obraId: 'o',
      viagens: [{ id: 'a', servico }, { id: 'sem-servico' }],
    })
    expect(s.viagens.map((v) => v.id)).toEqual(['a'])
    expect(s).toMatchObject({ tipo: 'R', fichaConcreto: 'N', obraSigaId: null, rejeicao: null })
    expect(s.viagens[0]).toMatchObject({ volume: null, cargaHora: null, descargaPosicao: null })
    // ficha gravada antes de existir a frota própria no app: era de terceiro
    expect(s.mveProprio).toBe(false)
  })

  it('frota própria: o estado gravado guarda a marca e abre sem quilometragem', () => {
    const s = normalizarEstado({
      id: 'f',
      obraId: 'o',
      mveId: 601,
      mveProprio: true,
      kmInicial: 10,
    })
    expect([s.mveProprio, s.kmInicial, s.kmFinal]).toEqual([true, null, null])
    expect(dadosDaFicha(s).mveProprio).toBe(true)
  })

  it('escolher o caminhão: o próprio zera a quilometragem; trocar de caminhão ou de obra desfaz a marca', () => {
    const store = useCarreteiroSigaStore
    store.getState().nova('obra-infrawork', '6.508')
    store.getState().setObraSiga(77, 'Lote 1', 'R')
    store.getState().setMve(501, 'CT-01', 'ABC1D23')
    store.getState().setKmInicial(1200)
    expect([store.getState().mveProprio, store.getState().kmInicial]).toEqual([false, 1200])
    store.getState().setMve(601, 'CB-10', 'PRO1P10', true)
    expect(store.getState()).toMatchObject({
      mveId: 601,
      mveProprio: true,
      kmInicial: null,
      kmFinal: null,
      viagens: [],
    })
    store.getState().setMve(502, 'CT-02', null)
    expect(store.getState().mveProprio).toBe(false)
    store.getState().setMve(601, 'CB-10', 'PRO1P10', true)
    store.getState().setObraSiga(78, 'Lote 2', 'R')
    expect([store.getState().mveId, store.getState().mveProprio]).toEqual([null, false])
    store.getState().reset()
  })
})

// Regra do SIGA: em serviço com a cubagem travada, a quantidade da viagem é a capacidade do caminhão.
describe('quantidade travada na capacidade do caminhão', () => {
  const cascalho: ServicoCarreteiro = {
    ...servico,
    id: 904,
    nome: 'Transporte de cascalho',
    contratoItemId: 1007,
    contratoGarantia: 0,
    contratoPreco: 3,
    bloqueioCubagem: true,
    capacidadeCarga: 14,
  }
  const comCascalho = (p: Partial<CarreteiroSigaFichaState> = {}): CarreteiroSigaFichaState =>
    ficha({
      viagens: [],
      defaults: {
        servico: cascalho,
        localCargaId: 301,
        localCargaNome: 'Jazida — J1',
        localCargaOrigem: 'J',
        localDescargaId: 402,
        localDescargaNome: 'Bota-fora',
        localDescargaDeposito: 'BF',
        cargaEstacaOrigem: null,
        cargaDtFixo: 5,
        volume: 9,
        equipCargaId: null,
        equipCargaNome: null,
      },
      ...p,
    })

  it('viagem nova: a quantidade já vem com a capacidade do caminhão, não com a quantidade padrão nem com a da última', () => {
    const f = comCascalho()
    expect(quantidadeTravada(cascalho)).toBe(true)
    expect(newViagemFromDefaults(f, null).volume).toBe(14)
    expect(newViagemFromDefaults(f, viagem({ servico: cascalho, volume: 9 })).volume).toBe(14)
    // com NF também: a quantidade não vem do ticket
    expect(newViagemFromDefaults({ ...f, fichaConcreto: 'S' }, null).volume).toBe(14)
  })

  it('repetir a última e a viagem guardada com outro número: vale sempre a capacidade', () => {
    const guardada = viagem({ servico: cascalho, volume: 9 })
    expect(cloneViagem(guardada, 'N').volume).toBe(14)
    expect(quantidadeDaViagem(guardada)).toBe(14)
    const f = comCascalho({ viagens: [guardada] })
    expect(errosDaViagem(f, guardada)).toEqual([])
    expect(totalVolume(f)).toBe(14)
    // 14 × 3 km (50 estacas + DT fixo 2) × R$ 3,00
    expect(totalValor(f)).toBe(126)
    // o que vai ao servidor é a capacidade
    expect(montarViagemDto({ tipo: 'R', fichaConcreto: 'N', mveId: 501 }, guardada).volume).toBe(14)
  })

  it('trocar para um serviço sem a marca: a quantidade volta a ser a digitada', () => {
    const f = comCascalho()
    const semMarca = { ...f, defaults: { ...f.defaults, servico } }
    expect(quantidadeTravada(servico)).toBe(false)
    expect(newViagemFromDefaults(semMarca, null).volume).toBe(9)
    expect(quantidadeDaViagem(viagem({ volume: 9 }))).toBe(9)
    // lista guardada por versão anterior do app, sem a marca: nada muda (o servidor aplica a regra no envio)
    expect(
      quantidadeDaViagem(viagem({ servico: { ...cascalho, bloqueioCubagem: undefined } })),
    ).toBe(10)
  })

  it('caminhão sem capacidade no cadastro: o padrão do dia já acusa, e a viagem não entra na fila', () => {
    for (const capacidadeCarga of [null, 0, undefined]) {
      const semCapacidade = { ...cascalho, capacidadeCarga }
      const f = comCascalho()
      const padrao = { ...f, defaults: { ...f.defaults, servico: semCapacidade } }
      expect(errosDoPadrao(padrao)).toEqual([
        { campo: 'volume', mensagem: SEM_CAPACIDADE_DE_CARGA },
      ])
      const v = viagem({ servico: semCapacidade, volume: 12 })
      expect(quantidadeDaViagem(v)).toBeNull()
      expect(errosDaViagem(f, v)).toEqual([{ campo: 'volume', mensagem: SEM_CAPACIDADE_DE_CARGA }])
      expect(() => montarFichaDto({ ...f, viagens: [v] }, '2026-11-29T10:00:00.000Z')).toThrow(
        `Viagem 1: ${SEM_CAPACIDADE_DE_CARGA}`,
      )
    }
    // com a capacidade no cadastro o padrão do dia não cobra quantidade
    expect(errosDoPadrao(comCascalho())).toEqual([])
  })

  describe('equipamento de carga', () => {
    const escavadeira = { equipCargaId: 701, equipCargaNome: 'ES-12 · Caterpillar 320' }
    const comPadrao = (p: Partial<CarreteiroSigaFichaState> = {}): CarreteiroSigaFichaState => {
      const f = ficha({ viagens: [], ...p })
      return {
        ...f,
        defaults: {
          ...f.defaults,
          servico,
          localCargaId: 301,
          localCargaNome: 'Jazida — J1',
          localCargaOrigem: 'J',
          localDescargaId: 402,
          localDescargaNome: 'Bota-fora',
          localDescargaDeposito: 'BF',
          volume: 9,
          ...(f.fichaConcreto === 'N' ? escavadeira : {}),
        },
      }
    }

    it('sem NF: o equipamento escolhido vai na viagem; em branco vai nulo', () => {
      const f = ficha({ viagens: [viagem(escavadeira), viagem({ id: '0196f0c0-0000-7000-8000-000000000002' })] })
      const dto = montarFichaDto(f, '2026-11-29T10:00:00.000Z')
      expect(dto.viagens.map((v) => v.equipamentoCargaId)).toEqual([701, null])
    })

    it('com NF o campo não existe: não vai ao servidor nem fica na ficha', () => {
      const comNf = ficha({ fichaConcreto: 'S', viagens: [viagem({ ...escavadeira, nf: '123' })] })
      // o estado lido já tira o que não vale na ficha com NF
      expect(comNf.viagens[0]).toMatchObject({ equipCargaId: null, equipCargaNome: null })
      expect(
        montarViagemDto({ tipo: 'R', fichaConcreto: 'S', mveId: 501 }, viagem({ ...escavadeira, nf: '123' }))
          .equipamentoCargaId,
      ).toBeNull()
    })

    it('viagem nova: a primeira herda o do padrão do dia; as seguintes, o da última viagem', () => {
      const f = comPadrao()
      const primeira = newViagemFromDefaults(f, null)
      expect(primeira).toMatchObject(escavadeira)
      // o operador trocou a máquina na última viagem: a próxima repete a troca
      const trocada = { ...primeira, equipCargaId: 704, equipCargaNome: 'ES-14 · Komatsu PC200' }
      expect(newViagemFromDefaults(f, trocada)).toMatchObject({ equipCargaId: 704 })
      // e deixou em branco: a próxima vem em branco
      expect(newViagemFromDefaults(f, { ...primeira, equipCargaId: null, equipCargaNome: null })).toMatchObject({
        equipCargaId: null,
      })
      // ficha com NF: viagem nova nunca leva equipamento
      const comNf = comPadrao({ fichaConcreto: 'S' })
      expect(newViagemFromDefaults(comNf, null)).toMatchObject({ equipCargaId: null, equipCargaNome: null })
    })

    it('repetir a última copia o equipamento de carga (só na ficha sem NF)', () => {
      const v = viagem(escavadeira)
      expect(cloneViagem(v, 'N')).toMatchObject(escavadeira)
      expect(cloneViagem(v, 'S')).toMatchObject({ equipCargaId: null, equipCargaNome: null })
    })

    it('passar a ficha para "com NF" tira o equipamento das viagens e do padrão; voltar não o inventa', () => {
      const store = useCarreteiroSigaStore.getState()
      store.loadFromState({ ...comPadrao(), viagens: [viagem(escavadeira)] })
      useCarreteiroSigaStore.getState().setFichaConcreto('S')
      let s = useCarreteiroSigaStore.getState()
      expect(s.viagens[0]).toMatchObject({ equipCargaId: null, equipCargaNome: null })
      expect(s.defaults).toMatchObject({ equipCargaId: null, equipCargaNome: null })
      useCarreteiroSigaStore.getState().setFichaConcreto('N')
      s = useCarreteiroSigaStore.getState()
      expect(s.viagens[0]?.equipCargaId).toBeNull()
      useCarreteiroSigaStore.getState().reset()
    })

    it('ficha guardada por uma versão anterior do app, sem o campo: abre sem equipamento', () => {
      const antiga = normalizarEstado({
        ...dadosDaFicha(ficha()),
        viagens: [{ ...viagem(), equipCargaId: undefined, equipCargaNome: undefined }],
        defaults: { servico },
      })
      expect(antiga.viagens[0]).toMatchObject({ equipCargaId: null, equipCargaNome: null })
      expect(antiga.defaults).toMatchObject({ equipCargaId: null, equipCargaNome: null })
      expect(montarFichaDto(antiga, '2026-11-29T10:00:00.000Z').viagens[0]?.equipamentoCargaId).toBeNull()
    })
  })
})
