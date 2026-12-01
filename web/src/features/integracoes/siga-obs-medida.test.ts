import { describe, expect, it } from 'vitest'
import {
  comporObs,
  decimalBr,
  faltaParaMedida,
  quantidadeParaSiga,
  resumoDaMedida,
  separarObs,
  type ProducaoComMedida
} from '../../../supabase/functions/_shared/siga-obs-medida'
import {
  estacaDoLancamento,
  type EixoDoLocal
} from '../../../supabase/functions/_shared/siga-estaca'

// a roçada mecanizada da conserva: lado Sul da BR-060, 4 m de largura, trator TP 03, contrato 10
const rocada: ProducaoComMedida = {
  obs: 'Roçada do acostamento',
  quantidade: 0.096,
  lado: 'LD',
  lado_rotulo: 'Sul',
  comprimento_m: 240,
  largura_m: 4,
  equipamento: { apelido: 'TP 03', prefixo: 'TR-103' },
  contrato: '10'
}
// remendo: C × L × E, faixa F2, sem equipamento
const remendo: ProducaoComMedida = {
  obs: null,
  quantidade: 0.432,
  lado: 'LE',
  lado_rotulo: 'Norte',
  faixa: 'F2',
  comprimento_m: 3,
  largura_m: 1.2,
  espessura_m: 0.05,
  contrato: '11'
}

describe('observação do SIGA: o resumo do que o SIGA não tem', () => {
  it('monta o resumo na ordem lado · faixa · largura (ou C × L × E) · equipamento · contrato', () => {
    expect(resumoDaMedida(rocada)).toBe('Sul · 4,00 m · TP 03 · ctr 10')
    expect(resumoDaMedida(remendo)).toBe('Norte · faixa F2 · 3,00 × 1,20 × 0,05 m · ctr 11')
    expect(resumoDaMedida({ ...remendo, espessura_m: 0.035 })).toBe(
      'Norte · faixa F2 · 3,00 × 1,20 × 0,035 m · ctr 11'
    )
    // sem o nome do lado no local, vai a sigla
    expect(resumoDaMedida({ obs: null, lado: 'CC' })).toBe('CC')
  })
  it('lançamento sem nada disso (a 6.508) vai sem resumo, com a observação de sempre', () => {
    expect(resumoDaMedida({ obs: 'x' })).toBeNull()
    expect(comporObs({ obs: '  texto da 6.508  ' })).toBe('texto da 6.508')
    expect(comporObs({ obs: '   ' })).toBeNull()
    expect(comporObs({ obs: null })).toBeNull()
    expect(comporObs({ obs: '[URGENTE] fechar a pista' })).toBe('[URGENTE] fechar a pista')
  })
  it('põe o resumo entre colchetes no começo; sem texto, só o resumo', () => {
    expect(comporObs(rocada)).toBe('[Sul · 4,00 m · TP 03 · ctr 10] Roçada do acostamento')
    expect(comporObs(remendo)).toBe('[Norte · faixa F2 · 3,00 × 1,20 × 0,05 m · ctr 11]')
    // o que nasceu no SIGA vai sem resumo
    expect(comporObs(rocada, false)).toBe('Roçada do acostamento')
  })
  it('colchete num nome não vira outro resumo', () => {
    expect(
      resumoDaMedida({ obs: null, lado_rotulo: 'Sul [pista]', equipamento: { apelido: 'TP]1' } })
    ).toBe('Sul (pista) · TP)1')
  })
  it('corta o texto do usuário para caber na coluna (bytes e caracteres), nunca o resumo', () => {
    const longo = 'á'.repeat(70000)
    const obs = comporObs({ ...rocada, obs: longo })!
    expect(obs.startsWith('[Sul · 4,00 m · TP 03 · ctr 10] ')).toBe(true)
    expect(new TextEncoder().encode(obs).length).toBeLessThanOrEqual(65535)
    expect(obs.length).toBeLessThanOrEqual(60000)
    // sem resumo, o mesmo corte de sempre em 60.000 caracteres (texto simples)
    expect(comporObs({ obs: 'a'.repeat(61000) })).toBe('a'.repeat(60000))
    // limite pequeno: o resumo fica inteiro e o texto some
    expect(comporObs(rocada, true, { bytes: 20, caracteres: 20 })).toBe(
      '[Sul · 4,00 m · TP 03 · ctr 10]'
    )
  })
  it('separa o resumo do texto, e pôr e tirar não duplica', () => {
    const ida = comporObs(rocada)!
    expect(separarObs(ida)).toEqual({
      resumo: 'Sul · 4,00 m · TP 03 · ctr 10',
      texto: 'Roçada do acostamento'
    })
    // a leitura guarda o texto; o próximo envio põe o resumo de novo, uma vez só
    const volta = { ...rocada, obs: separarObs(ida).texto }
    expect(comporObs(volta)).toBe(ida)
    expect(comporObs({ ...rocada, obs: separarObs(comporObs(volta)).texto })).toBe(ida)
    expect(separarObs('[Norte · faixa F2]')).toEqual({ resumo: 'Norte · faixa F2', texto: null })
    expect(separarObs('linha 1\nlinha 2')).toEqual({ resumo: null, texto: 'linha 1\nlinha 2' })
    expect(separarObs('[a]b')).toEqual({ resumo: null, texto: '[a]b' })
    expect(separarObs(null)).toEqual({ resumo: null, texto: null })
    expect(separarObs('[Sul]\nduas\nlinhas')).toEqual({ resumo: 'Sul', texto: 'duas\nlinhas' })
  })
})

describe('número que vai ao SIGA', () => {
  it('quantidade: a daqui ÷ o fator do de-para, em duas casas (como sempre)', () => {
    expect(
      quantidadeParaSiga('quantidade', { obs: null, quantidade: 10, fator_conversao: 1 }, 0.5)
    ).toBe(20)
    expect(
      quantidadeParaSiga(undefined, { obs: null, quantidade: 12.345, fator_conversao: 1 }, 1)
    ).toBe(12.35)
    expect(
      quantidadeParaSiga('quantidade', { obs: null, quantidade: 10, fator_conversao: null }, null)
    ).toBe(10)
  })
  it('comprimento, área e volume vêm das medidas do lançamento, sem fator', () => {
    expect(quantidadeParaSiga('comprimento', rocada, 7)).toBe(240)
    expect(quantidadeParaSiga('area', rocada, 7)).toBe(960)
    expect(quantidadeParaSiga('area', remendo, 1)).toBe(3.6)
    expect(quantidadeParaSiga('volume', remendo, 1)).toBe(0.18)
  })
  it('sem a coluna da medida, não há número (e diz o que falta)', () => {
    expect(quantidadeParaSiga('volume', rocada, 1)).toBeNull()
    expect(faltaParaMedida('volume', rocada)).toBe('a espessura')
    expect(faltaParaMedida('area', { obs: null })).toBe('o comprimento e a largura')
    expect(faltaParaMedida('quantidade', { obs: null })).toBeNull()
  })
  it('formata números em pt-BR', () => {
    expect(decimalBr(4, 2)).toBe('4,00')
    expect(decimalBr(1200.5, 2)).toBe('1.200,50')
    expect(decimalBr(0.05, 2, 3)).toBe('0,05')
    expect(decimalBr(0.035, 2, 3)).toBe('0,035')
  })
})

describe('estaca do SIGA pela posição do lançamento', () => {
  // a BR-060 da conserva começa no km 190
  const br060: EixoDoLocal = { unidade: 'km', marcador_inicial: 190, sentido: 'natural' }
  it('gera "190+500 - 191+200" com as pontas, como o app antigo', () => {
    expect(estacaDoLancamento(500, 1200, br060)).toEqual({
      estaca: '190+500 - 191+200',
      inicial: '190+500',
      final: '191+200'
    })
    expect(estacaDoLancamento(500, 1200, br060, true)).toEqual({
      estaca: '190+500 - 191+200',
      inicial: '190+500',
      final: '191+200'
    })
  })
  it('com valor inicial quebrado e no sentido invertido, do menor para o maior marcador', () => {
    expect(
      estacaDoLancamento(0, 700, { unidade: 'km', marcador_inicial: 190.5, sentido: 'natural' })
        ?.estaca
    ).toBe('190+500 - 191+200')
    expect(
      estacaDoLancamento(500, 1200, { unidade: 'km', marcador_inicial: 192, sentido: 'invertido' })
    ).toEqual({
      estaca: '190+800 - 191+500',
      inicial: '190+800',
      final: '191+500'
    })
  })
  it('uma posição só: em serviço com forma de medir vai só a inicial; nos demais, como sempre', () => {
    expect(estacaDoLancamento(500, 500, br060, true)).toEqual({
      estaca: '190+500',
      inicial: '190+500',
      final: null
    })
    expect(estacaDoLancamento(500, 500, br060)).toEqual({
      estaca: '190+500 - 190+500',
      inicial: '190+500',
      final: '190+500'
    })
  })
  it('sem posição, ou eixo que não escreve a posição, fica o texto digitado', () => {
    expect(estacaDoLancamento(null, null, br060)).toBeNull()
    expect(
      estacaDoLancamento(500, 1200, { unidade: 'm', marcador_inicial: 0, sentido: 'natural' })
    ).toBeNull()
  })
})
