import { describe, expect, it } from 'vitest'
import {
  avancarPosicao,
  estacaParaMetros,
  kmParaLer,
  linhaDoKm,
  posicaoNaFoto,
  resolverLocal,
  textoDaPosicao,
} from './estaca'
import type { LocalDto } from '@/types/dtos'

const eixo = (u: LocalDto['unidade_espaco_padrao']): LocalDto => ({
  id: 'e1',
  nome: 'Eixo',
  tipo: 'eixo',
  ordem: 0,
  comprimento_m: 2000,
  geometry_comprimento_m: null,
  unidade_espaco_padrao: u,
  unidade_custom_label: null,
  unidade_custom_divisor_m: null,
  marcador_valor_inicial: 0,
  geometry_sentido: 'natural',
})

describe('resolverLocal', () => {
  it('estacas de 20 m viram a faixa em metros (inicial e final em qualquer ordem)', () => {
    expect(resolverLocal(eixo('estaca'), 'EST 15', 'EST 10')).toEqual({
      ok: true,
      trechoId: 'e1',
      inicioM: 200,
      fimM: 300,
    })
  })
  it('fora do eixo é recusado', () => {
    const r = resolverLocal(eixo('estaca'), 'EST 10', 'EST 500')
    expect(r.ok).toBe(false)
  })
  it('diz em que campo está o erro (inicial, final ou os dois)', () => {
    const fora = resolverLocal(eixo('estaca'), 'EST 10', 'EST 500')
    expect(fora.ok ? null : fora.campos).toEqual({
      final: 'Valor inválido ou fora do eixo (EST 0 a EST 100).',
    })
    const vazio = resolverLocal(eixo('estaca'), '', '')
    expect(vazio.ok ? null : Object.keys(vazio.campos).sort()).toEqual(['final', 'inicial'])
    const iguais = resolverLocal(eixo('km'), '1+500', '1,5')
    expect(iguais.ok ? null : iguais.campos).toEqual({
      final: 'Informe um valor diferente do inicial.',
    })
  })
  it('área não pede estacas; sem local passa', () => {
    expect(resolverLocal({ ...eixo('m'), tipo: 'area' }, '', '')).toEqual({
      ok: true,
      trechoId: 'e1',
      inicioM: null,
      fimM: null,
    })
    expect(resolverLocal(null, '', '')).toEqual({
      ok: true,
      trechoId: null,
      inicioM: null,
      fimM: null,
    })
  })
})

describe('avancarPosicao', () => {
  it('anda uma estaca para frente e para trás, no texto que o campo aceita', () => {
    expect(avancarPosicao(eixo('estaca'), '50', 1)).toBe('51')
    expect(avancarPosicao(eixo('estaca'), 'EST 50', 1)).toBe('51')
    expect(avancarPosicao(eixo('estaca'), '50', -1)).toBe('49')
    expect(avancarPosicao(eixo('estaca'), '50+10', 1)).toBe('51+10')
    expect(estacaParaMetros(eixo('estaca'), '51+10')).toBe(1030)
  })
  it('não sai do eixo nem anda a partir de um texto inválido', () => {
    expect(avancarPosicao(eixo('estaca'), '0', -1)).toBeNull()
    expect(avancarPosicao(eixo('estaca'), '100', 1)).toBeNull()
    expect(avancarPosicao(eixo('estaca'), '99', 1)).toBe('100')
    expect(avancarPosicao(eixo('estaca'), '', 1)).toBeNull()
    expect(avancarPosicao(eixo('estaca'), 'abc', 1)).toBeNull()
  })
  it('em km e em metros o passo também é de 20 m', () => {
    expect(avancarPosicao(eixo('km'), '1+500', 1)).toBe('1+520')
    expect(avancarPosicao(eixo('km'), '1,5', 1)).toBe('1+520')
    expect(avancarPosicao(eixo('km'), '0+980', 1)).toBe('1+000')
    expect(estacaParaMetros(eixo('km'), '1+020')).toBe(1020)
    expect(avancarPosicao(eixo('m'), '100', 1)).toBe('120')
    expect(avancarPosicao(eixo('m'), '10', -1)).toBeNull()
  })
  it('em eixo de sentido invertido anda no valor que o usuário lê', () => {
    const inv = {
      ...eixo('estaca'),
      marcador_valor_inicial: 100,
      geometry_sentido: 'invertido' as const,
    }
    expect(avancarPosicao(inv, '50', 1)).toBe('51')
    expect(estacaParaMetros(inv, '51')).toBe(980)
    expect(avancarPosicao(inv, '100', 1)).toBeNull()
  })
})

describe('o km pela posição do celular, no campo e na foto', () => {
  const br060: LocalDto = {
    ...eixo('km'),
    nome: 'BR-060',
    comprimento_m: 229044.79,
    marcador_valor_inicial: 164,
    lado_rotulos: { LD: 'Sul', CC: 'Canteiro central', LE: 'Norte' },
  }
  const invertido: LocalDto = { ...eixo('km'), nome: 'BR-999', marcador_valor_inicial: 12, geometry_sentido: 'invertido' }

  it('textoDaPosicao: o texto que o campo aceita e que volta à mesma posição', () => {
    expect(textoDaPosicao(br060, 224031)).toBe('388+031')
    expect(estacaParaMetros(br060, '388+031')).toBe(224031)
    expect(textoDaPosicao(br060, 0)).toBe('164+000')
    // sentido invertido: a posição 1.250 m é o km 10,750
    expect(textoDaPosicao(invertido, 1250)).toBe('10+750')
    expect(estacaParaMetros(invertido, '10+750')).toBe(1250)
    expect(textoDaPosicao(eixo('estaca'), 256.4)).toBe('12+16,4')
    expect(textoDaPosicao(eixo('m'), 256.4)).toBe('256,4')
  })

  it('kmParaLer e linhaDoKm: "BR-060 km 388,200 Sul", como a câmera do campo carimba', () => {
    expect(kmParaLer(br060, 224200)).toBe('km 388,200')
    expect(linhaDoKm(br060, 224200, 'Sul')).toBe('BR-060 km 388,200 Sul')
    expect(linhaDoKm(br060, 224200)).toBe('BR-060 km 388,200')
    expect(linhaDoKm(br060, null, 'Sul')).toBeNull()
    expect(kmParaLer(eixo('estaca'), 256.4)).toBe('EST 12+16,40')
  })

  it('posicaoNaFoto: o km e o lado, para a linha embaixo do nome do local', () => {
    expect(posicaoNaFoto(br060, 224200, 'Sul')).toBe('km 388,200 · Sul')
    expect(posicaoNaFoto(br060, 224200, '  ')).toBe('km 388,200')
    expect(posicaoNaFoto(eixo('estaca'), 256.4)).toBe('EST 12+16,40')
    expect(posicaoNaFoto(br060, null, 'Sul')).toBeNull()
  })
})

